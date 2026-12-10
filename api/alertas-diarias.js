// Avisos por email (los disparan los cron de Vercel, ver vercel.json):
//  - tipo=entregas: lunes y jueves, obras con entrega en los próximos 10 días y vencidas sin marcar.
//  - tipo=materiales: todos los días, obras con entrega en 10 días o menos con materiales sin pedir o sin recibir.
// Un admin también puede llamarlo desde la app: ?preview=1 devuelve el resumen sin mandarlo.
//
// Variables en Vercel: CRON_SECRET y las del envío de mails (ver _email.js).
import { adminClient, getCaller, sendError } from "./_lib.js";
import { APP_URL, enviarEmail, esc, linkFicha } from "./_email.js";
import { datosDeEntrega, evaluarRiesgo, proximasPorObra } from "../src/lib/riesgo.js";   // la misma regla que muestra la app
import { conciliar, stockClient, stockConfigurado } from "./_stock.js";

const DIAS_ALERTA = 10;

function hoyArgentina() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date()); // YYYY-MM-DD
}
function diasEntre(desde, hasta) {
  const [a, b] = [desde, hasta].map(s => { const [y, m, d] = s.split("T")[0].split("-").map(Number); return Date.UTC(y, m - 1, d); });
  return Math.round((b - a) / 86400000);
}
function fmtFecha(f) { const [y, m, d] = f.split("T")[0].split("-"); return `${d}/${m}/${y}`; }
function norm(s) { return (s || "").trim().toLowerCase().replace(/\s+/g, " "); }
function detalle(it) {
  const cant = [it.cantidad, it.unidad].filter(Boolean).join(" ");
  const gral = it.general ? " [general de la obra]" : it.tanda ? ` [${it.tanda}]` : "";
  if (it.estado === "parcial") return `${it.nombre}${it.cantidad_recibida ? ` (llegaron ${it.cantidad_recibida} de ${cant || "?"})` : " (llegó incompleto)"}${gral}`;
  return `${it.nombre}${cant ? ` (${cant})` : ""}${gral}`;
}
function textoDias(d) { return d < 0 ? `vencida hace ${-d} día${d === -1 ? "" : "s"}` : d === 0 ? "entrega HOY" : `faltan ${d} día${d === 1 ? "" : "s"}`; }

export async function armarResumen(db) {
  const [{ data: todas, error: e1 }, { data: todasLasListas, error: e2 }, { data: proyectos, error: e3 }, { data: produccion, error: e4 }] = await Promise.all([
    db.from("obras").select("id, nombre, lugar, fecha, estado, archivada, proyecto_id"),
    db.from("materiales").select("obra_id, obra_nombre, items"),
    db.from("proyectos").select("id, nombre"),
    db.from("avance_obras").select("id, obra_id, stations, tanda, muebles"),
  ]);
  if (e4) throw e4;
  if (e1) throw e1;
  if (e2) throw e2;
  if (e3) throw e3;
  // Lo archivado no se avisa
  const archivadas = new Set(todas.filter(o => o.archivada).map(o => o.id));
  const obras = todas.filter(o => !o.archivada);
  const listas = todasLasListas.filter(l => !archivadas.has(l.obra_id));
  const hoy = hoyArgentina();
  const proximas = proximasPorObra(obras);

  // Obras sin entregar con fecha dentro de los próximos DIAS_ALERTA días o ya vencida
  const enVentana = [];
  for (const o of obras) {
    if (o.estado === "terminado" || !o.fecha) continue;
    const dias = diasEntre(hoy, o.fecha);
    if (dias > DIAS_ALERTA) continue;
    // Su lista, los generales de la obra (si es la próxima a entregar) y lo de las tandas que van con ella.
    // Si no tiene lista por id, se busca por nombre (listas creadas por separado)
    const conNombre = listas.some(l => l.obra_id === o.id) ? listas : [...listas, ...listas.filter(l => norm(l.obra_nombre) === norm(o.nombre) && !proyectos.some(p => p.id === l.obra_id) && !(produccion || []).some(t => t.id === l.obra_id)).slice(0, 1).map(l => ({ ...l, obra_id: o.id }))];
    const d = datosDeEntrega(o, { entregas: obras, produccion: produccion || [], materiales: conNombre, proximas });
    const items = d.items;
    const faltaPedir = items.filter(i => !i.estado || i.estado === "pendiente" || i.estado === "pedir_compras");
    const faltaRecibir = items.filter(i => i.estado === "pedido" || i.estado === "parcial");
    const link = linkFicha(proyectos.find(p => p.id === o.proyecto_id));
    const riesgo = evaluarRiesgo({ dias, estado: o.estado, produccion: d.produccion, faltaPedir: faltaPedir.length, faltaRecibir: faltaRecibir.length });
    enVentana.push({ obra: o, dias, items, tieneLista: d.tieneLista, faltaPedir, faltaRecibir, link, riesgo });
  }
  enVentana.sort((a, b) => a.dias - b.dias);
  return {
    hoy,
    proximas: enVentana.filter(x => x.dias >= 0),
    vencidas: enVentana.filter(x => x.dias < 0),
    conFaltantes: enVentana.filter(x => x.faltaPedir.length || x.faltaRecibir.length),
    enRiesgo: enVentana.filter(x => x.riesgo),
  };
}

// ─── Armado de los mails ─────────────────────────────────────────────────────
function lugar(obra) { return obra.lugar && obra.lugar !== "-" ? obra.lugar : ""; }
// Nombre de la obra con link a su ficha en la app
const nombreConLink = x => `<a href="${esc(x.link)}" style="color:#1A2B4A;text-decoration:underline;text-decoration-color:#CBD5E1">${esc(x.obra.nombre)}</a>`;
const botonFicha = x => `<a href="${esc(x.link)}" style="color:#2563EB;font-size:12px;font-weight:600;text-decoration:none;white-space:nowrap">Ver ficha →</a>`;
function estadoMateriales({ items, tieneLista, faltaPedir, faltaRecibir }) {
  if (!tieneLista || !items.length) return "sin materiales cargados";
  if (!faltaPedir.length && !faltaRecibir.length) return "materiales completos";
  return [faltaPedir.length && `falta pedir ${faltaPedir.length}`, faltaRecibir.length && `falta recibir ${faltaRecibir.length}`].filter(Boolean).join(", ");
}

function marco(titulo, cuerpo) {
  return `<div style="font-family:Segoe UI,Arial,sans-serif;max-width:640px;margin:0 auto;color:#1E293B">
    <div style="background:#1A2B4A;color:#fff;padding:18px 22px;border-radius:10px 10px 0 0">
      <div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;opacity:.7">Obras Grupo Aixa S.A. · MaderoGest</div>
      <div style="font-size:20px;font-weight:800;margin-top:4px">${titulo}</div>
    </div>
    <div style="padding:18px 22px;border:1px solid #E2E8F0;border-top:none;border-radius:0 0 10px 10px">
      ${cuerpo}
      <p style="margin:22px 0 0"><a href="${APP_URL}" style="background:#0F766E;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;font-size:13px;font-weight:600">Abrir MaderoGest</a></p>
    </div></div>`;
}

// Lunes y jueves: entregas de los próximos días (y vencidas sin marcar)
function mailEntregas({ hoy, proximas, vencidas, enRiesgo = [] }) {
  const fila = x => {
    const est = estadoMateriales(x);
    const colorEst = est === "materiales completos" ? "#059669" : est === "sin materiales cargados" ? "#94A3B8" : "#DC2626";
    return `<tr>
      <td style="padding:9px 10px;border-bottom:1px solid #E2E8F0;font-size:13px"><b>${nombreConLink(x)}</b>${lugar(x.obra) ? `<div style="color:#64748B;font-size:12px">${esc(lugar(x.obra))}</div>` : ""}<div style="margin-top:3px">${botonFicha(x)}</div></td>
      <td style="padding:9px 10px;border-bottom:1px solid #E2E8F0;font-size:13px;white-space:nowrap">${fmtFecha(x.obra.fecha)}</td>
      <td style="padding:9px 10px;border-bottom:1px solid #E2E8F0;font-size:13px;white-space:nowrap;font-weight:700;color:${x.dias <= 3 ? "#DC2626" : "#B45309"}">${textoDias(x.dias)}</td>
      <td style="padding:9px 10px;border-bottom:1px solid #E2E8F0;font-size:12px;color:${colorEst}">${est}</td>
    </tr>`;
  };
  const tabla = filas => `<table style="width:100%;border-collapse:collapse;margin-bottom:8px">
      <tr style="background:#F8FAFC;text-align:left;font-size:11px;color:#64748B;text-transform:uppercase">
        <th style="padding:8px 10px">Obra</th><th style="padding:8px 10px">Entrega</th><th style="padding:8px 10px">Plazo</th><th style="padding:8px 10px">Materiales</th>
      </tr>${filas.map(fila).join("")}</table>`;
  const riesgoHtml = enRiesgo.length ? `
    <div style="border:1px solid #FECACA;border-left:4px solid #DC2626;border-radius:8px;padding:12px 14px;margin-bottom:18px;background:#FEF2F2">
      <div style="font-size:15px;font-weight:700;color:#DC2626;margin-bottom:6px">En riesgo (${enRiesgo.length})</div>
      ${enRiesgo.map(x => `<div style="font-size:13px;color:#1A2B4A;margin-bottom:4px">${nombreConLink(x)}: ${esc(x.riesgo.texto)} &nbsp;${botonFicha(x)}</div>`).join("")}
    </div>` : "";
  const cuerpo = `${riesgoHtml}
    ${proximas.length ? `<h3 style="font-size:15px;color:#1A2B4A;margin:0 0 10px">Entregas de los próximos ${DIAS_ALERTA} días (${proximas.length})</h3>${tabla(proximas)}` : `<p style="font-size:13px;color:#64748B">No hay entregas en los próximos ${DIAS_ALERTA} días.</p>`}
    ${vencidas.length ? `<h3 style="font-size:15px;color:#DC2626;margin:20px 0 10px">Vencidas sin marcar como entregadas (${vencidas.length})</h3>${tabla(vencidas)}` : ""}`;
  const texto = [
    `Obras Grupo Aixa S.A. - MaderoGest`, `Entregas próximas - ${fmtFecha(hoy)}`, "",
    ...(enRiesgo.length ? [`EN RIESGO (${enRiesgo.length})`, ...enRiesgo.map(x => `- ${x.obra.nombre}: ${x.riesgo.texto}
  ${x.link}`), ""] : []),
    ...(proximas.length
      ? [`ENTREGAS DE LOS PROXIMOS ${DIAS_ALERTA} DIAS (${proximas.length})`, ...proximas.map(x => `- ${x.obra.nombre}${lugar(x.obra) ? ` (${lugar(x.obra)})` : ""}: ${fmtFecha(x.obra.fecha)}, ${textoDias(x.dias)} - ${estadoMateriales(x)}\n  ${x.link}`), ""]
      : [`No hay entregas en los próximos ${DIAS_ALERTA} días.`, ""]),
    ...(vencidas.length ? [`VENCIDAS SIN MARCAR COMO ENTREGADAS (${vencidas.length})`, ...vencidas.map(x => `- ${x.obra.nombre}: ${fmtFecha(x.obra.fecha)}, ${textoDias(x.dias)}\n  ${x.link}`), ""] : []),
    `Abrir MaderoGest: ${APP_URL}`,
  ].join("\n");
  const n = proximas.length;
  return {
    total: proximas.length + vencidas.length,
    asunto: `MaderoGest: ${n} entrega${n !== 1 ? "s" : ""} en los próximos ${DIAS_ALERTA} días${vencidas.length ? ` y ${vencidas.length} vencida${vencidas.length !== 1 ? "s" : ""}` : ""}${enRiesgo.length ? ` · ${enRiesgo.length} en riesgo` : ""}`,
    html: marco(`Entregas próximas — ${fmtFecha(hoy)}`, cuerpo),
    texto,
  };
}

// Diario: obras próximas a entregar con materiales sin pedir o sin recibir
function mailMateriales({ hoy, conFaltantes }) {
  const bloque = x => { const { obra, dias, faltaPedir, faltaRecibir } = x; return `
    <div style="border:1px solid #FECACA;border-left:4px solid #DC2626;border-radius:8px;padding:12px 14px;margin-bottom:10px;background:#FEF2F2">
      <div style="font-size:15px;font-weight:700;color:#1A2B4A">${nombreConLink(x)}${lugar(obra) ? ` <span style="font-weight:400;color:#64748B">— ${esc(lugar(obra))}</span>` : ""} &nbsp;${botonFicha(x)}</div>
      <div style="font-size:13px;font-weight:700;color:#DC2626;margin:4px 0 8px">${fmtFecha(obra.fecha)} · ${textoDias(dias)}</div>
      ${faltaPedir.length ? `<div style="font-size:13px;color:#92400E;margin-bottom:4px"><b>Falta pedir (${faltaPedir.length}):</b> ${faltaPedir.map(i => esc(detalle(i))).join(" · ")}</div>` : ""}
      ${faltaRecibir.length ? `<div style="font-size:13px;color:#1E40AF"><b>Falta recibir (${faltaRecibir.length}):</b> ${faltaRecibir.map(i => esc(detalle(i) + (i.proveedor ? ` — ${i.proveedor}` : ""))).join(" · ")}</div>` : ""}
    </div>`; };
  const cuerpo = `<h3 style="font-size:15px;color:#DC2626;margin:0 0 12px">Obras con entrega en ${DIAS_ALERTA} días o menos y materiales faltantes (${conFaltantes.length})</h3>${conFaltantes.map(bloque).join("")}`;
  const texto = [
    `Obras Grupo Aixa S.A. - MaderoGest`, `Materiales faltantes - ${fmtFecha(hoy)}`, "",
    ...conFaltantes.flatMap(({ obra, dias, faltaPedir, faltaRecibir, link }) => [
      `- ${obra.nombre}${lugar(obra) ? ` (${lugar(obra)})` : ""}: entrega ${fmtFecha(obra.fecha)}, ${textoDias(dias)}`,
      `  Ver ficha: ${link}`,
      ...(faltaPedir.length ? [`  Falta pedir: ${faltaPedir.map(detalle).join("; ")}`] : []),
      ...(faltaRecibir.length ? [`  Falta recibir: ${faltaRecibir.map(i => detalle(i) + (i.proveedor ? ` - ${i.proveedor}` : "")).join("; ")}`] : []),
      "",
    ]),
    `Abrir MaderoGest: ${APP_URL}`,
  ].join("\n");
  const n = conFaltantes.length;
  return {
    total: n,
    asunto: `MaderoGest: ${n} obra${n !== 1 ? "s" : ""} con entrega próxima y materiales faltantes`,
    html: marco(`Materiales faltantes — ${fmtFecha(hoy)}`, cuerpo),
    texto,
  };
}

// ?tipo=entregas (cron lunes y jueves) | ?tipo=materiales (cron diario, por defecto)
export default async function handler(req, res) {
  try {
    const secreto = (process.env.CRON_SECRET || "").trim();
    const esCron = secreto && req.headers.authorization === `Bearer ${secreto}`;
    const caller = esCron ? null : await getCaller(req, ["admin"]);

    const tipo = req.query?.tipo === "entregas" ? "entregas" : "materiales";
    const db = adminClient();
    // Respaldo diario del vínculo con el pañol: reservas al día y lo entregado descontado
    if (esCron && stockConfigurado()) {
      try { console.log("Pañol conciliado:", await conciliar(db, stockClient())); }
      catch (e) { console.error("No se pudo conciliar con el pañol:", e.message); }
    }
    const resumen = await armarResumen(db);
    const mail = tipo === "entregas" ? mailEntregas(resumen) : mailMateriales(resumen);

    if (req.query?.preview === "1") return res.status(200).json({ tipo, total: mail.total, asunto: mail.asunto, html: mail.html });
    if (!mail.total) return res.status(200).json({ tipo, enviado: false, motivo: tipo === "entregas" ? `No hay entregas en los próximos ${DIAS_ALERTA} días.` : "Ninguna obra próxima a entregar tiene materiales faltantes." });
    const envio = await enviarEmail({ asunto: mail.asunto, html: mail.html, text: mail.texto });
    // Se anota cuándo salió, para mostrar "último aviso" en la app (si falla, el mail ya salió igual)
    const { error: eReg } = await db.from("avisos_enviados").insert({ tipo, destinos: envio?.destinos ?? null, por: caller ? caller.nombre : "automático" });
    if (eReg) console.error("No se pudo anotar el aviso enviado:", eReg.message);
    res.status(200).json({ tipo, enviado: true, total: mail.total, ...envio });
  } catch (e) { sendError(res, e); }
}
