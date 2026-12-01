// Pistola de códigos de barras del taller: hoja de ruta con un código de INICIO y otro de FIN por
// estación. La pistola "tipea" el código como un teclado; al leerlo se registra la fecha y la hora
// en la estación de la obra (Avance de Producción).
import JsBarcode from "jsbarcode";
import { modificarFila, sbFetch } from "./datos.js";
import { calcDurMinAixa, fmtDateAixa, fmtDurAixa, sinAcentos } from "./formato.js";
import { codigoDeEstacion, completarListoParaEntregar } from "./produccion.js";

// Operario que se carga al escanear, si la estación de esa obra no tiene uno asignado
export const OPERARIO_POR_ESTACION = { corte: "Vaca", enchapado: "Delio", agujereado: "Joel / Ivo" };
export const operarioDeEstacion = s => s?.operario || OPERARIO_POR_ESTACION[sinAcentos(s?.name || "").trim()] || "";

// Código (solo números, así entra en una etiqueta de 62 mm con barras gruesas):
// 990 + 10 cifras que identifican la obra + N° de estación (2 cifras, desde 0) + 1 (inicio) o 2 (fin)
function clave(id) {
  const t = String(id).replace(/[^0-9a-z]/gi, "");
  let n;
  if (/^[0-9a-f]{8}/i.test(t)) n = parseInt(t.slice(0, 8), 16);   // los id de la base (uuid)
  else { n = 2166136261; for (const c of String(id)) n = Math.imul(n ^ c.charCodeAt(0), 16777619) >>> 0; }
  return String(n).padStart(10, "0");
}
export const codigoEstacion = (obraId, idx, accion) => `990${clave(obraId)}${String(idx).padStart(2, "0")}${accion === "I" ? 1 : 2}`;
export function leerCodigo(texto) {
  const m = /^990(\d{10})(\d{2})([12])$/.exec(String(texto).trim());
  return m && { clave: m[1], idx: Number(m[2]), accion: m[3] === "1" ? "I" : "F" };
}

// Errores del escaneo en sí (código desconocido, estación borrada): no se reintentan
export class ErrorEscaneo extends Error {}
// Sin internet el escaneo se guarda en la PC y se manda después
export const esErrorDeRed = e => e instanceof TypeError;

const dosCifras = n => String(n).padStart(2, "0");
const fechaLocal = d => `${d.getFullYear()}-${dosCifras(d.getMonth() + 1)}-${dosCifras(d.getDate())}`;
const horaLocal = d => `${dosCifras(d.getHours())}:${dosCifras(d.getMinutes())}`;

async function buscarObra(c) {
  const filas = (await sbFetch("avance_obras?select=id")) || [];
  const encontradas = filas.filter(f => clave(f.id) === c);
  if (!encontradas.length) throw new ErrorEscaneo("Este código no corresponde a ninguna obra de Avance de Producción (¿se eliminó la obra?).");
  if (encontradas.length > 1) throw new ErrorEscaneo("Hay más de una obra con este código. Cargá la estación a mano.");
  return encontradas[0].id;
}

// Registra el inicio o el fin de la estación. Devuelve { tipo: "ok" | "aviso", ... } para mostrar en pantalla
export async function registrarEscaneo(codigo, cuando, sesion) {
  const p = leerCodigo(codigo);
  if (!p) throw new ErrorEscaneo("Código no reconocido.");
  const id = await buscarObra(p.clave);
  const fecha = fechaLocal(cuando), hora = horaLocal(cuando);
  let r = null;
  await modificarFila("avance_obras", id, o => {
    const stations = o.stations || [];
    const s = stations.find((x, i) => codigoDeEstacion(x, i) === p.idx);
    if (!s) throw new ErrorEscaneo(`Esta etiqueta es de una estación que ya no existe en la obra "${o.name}".`);
    const base = { obraId: o.id, obraNombre: o.tanda ? `${o.name} · ${o.tanda}` : o.name, estacion: s.name, accion: p.accion, hora };
    if (p.accion === "I") {
      if (s.status === "done") { r = { ...base, tipo: "aviso", cambio: false, detalle: "Esta estación ya estaba terminada. No se cambió nada." }; return null; }
      if (s.status === "active" && s.start_time) { r = { ...base, tipo: "aviso", cambio: false, detalle: `Ya estaba iniciada el ${fmtDateAixa(s.start_date)} a las ${s.start_time}. No se cambió nada.` }; return null; }
    } else if (s.status === "done" && s.end_time) {
      r = { ...base, tipo: "aviso", cambio: false, detalle: `Ya estaba terminada el ${fmtDateAixa(s.end_date)} a las ${s.end_time}. No se cambió nada.` }; return null;
    }
    const antes = JSON.parse(JSON.stringify(s));
    if (p.accion === "I") { s.status = "active"; s.start_date = fecha; s.start_time = hora; }
    else { s.status = "done"; s.end_date = fecha; s.end_time = hora; }
    s.operario = operarioDeEstacion(s) || null;
    if (!s.duration_manual) s.duration_min = calcDurMinAixa(s.start_date, s.end_date, s.start_time, s.end_time);
    const faltaInicio = p.accion === "F" && !s.start_time;
    const hist = o.history || [];
    const cambios = [{ nombre: s.name, antes }];
    const antesListo = p.accion === "F" ? completarListoParaEntregar(stations, s, fecha, hora) : null;
    if (antesListo) {
      cambios.push({ nombre: antesListo.name, antes: antesListo });
      hist.unshift({ user: sesion.nombre, role: sesion.rol, action: `Escaneo: estación "${antesListo.name}" completada sola al terminar "${s.name}"`, time: cuando.toISOString() });
    }
    hist.unshift({ user: sesion.nombre, role: sesion.rol, action: `Escaneo: estación "${s.name}" ${p.accion === "I" ? "iniciada" : "terminada"} a las ${hora}${s.operario ? " · Operario: " + s.operario : ""}${p.accion === "F" && s.duration_min != null ? " · " + fmtDurAixa(s.duration_min) : ""}`, time: cuando.toISOString() });
    r = { ...base, tipo: faltaInicio ? "aviso" : "ok", cambio: true, cambios, listo: !!antesListo, operario: s.operario, duracion: p.accion === "F" ? s.duration_min : null,
      detalle: faltaInicio ? "No se había escaneado el INICIO: cargá la hora de inicio a mano en la estación." : "" };
    return { stations, history: hist };
  });
  return r;
}

// Deja las estaciones como estaban antes del escaneo
export async function deshacerEscaneo(r, sesion) {
  await modificarFila("avance_obras", r.obraId, o => {
    const stations = o.stations || [];
    let alguna = false;
    for (const { nombre, antes } of r.cambios) {
      const i = stations.findIndex(s => s.name === nombre);
      if (i >= 0) { stations[i] = { ...antes, id: stations[i].id }; alguna = true; }
    }
    if (!alguna) return null;
    const hist = o.history || [];
    hist.unshift({ user: sesion.nombre, role: sesion.rol, action: `Escaneo deshecho: estación "${r.estacion}" (${r.accion === "I" ? "inicio" : "fin"} de las ${r.hora})`, time: new Date().toISOString() });
    return { stations, history: hist };
  });
}

// ─── ESCANEOS SIN ENVIAR (sin internet) ───────────────────────────────────────
const CLAVE_PENDIENTES = "maderogest-escaneos-pendientes";
export function escaneosPendientes() {
  try { return JSON.parse(localStorage.getItem(CLAVE_PENDIENTES) || "[]"); } catch { return []; }
}
function guardarPendientes(lista) { try { localStorage.setItem(CLAVE_PENDIENTES, JSON.stringify(lista)); } catch { /* sin almacenamiento */ } }
export function encolarEscaneo(codigo, cuando) { guardarPendientes([...escaneosPendientes(), { codigo, cuando: cuando.toISOString() }]); }
// Manda los escaneos guardados, en orden; si sigue sin internet, se detiene y quedan para la próxima
export async function enviarPendientes(sesion) {
  const lista = escaneosPendientes();
  const enviados = [];
  while (lista.length) {
    const { codigo, cuando } = lista[0];
    try { enviados.push(await registrarEscaneo(codigo, new Date(cuando), sesion)); }
    catch (e) { if (esErrorDeRed(e)) break; console.error("Escaneo pendiente descartado:", codigo, e); }
    lista.shift();
    guardarPendientes(lista);
  }
  return enviados;
}

// ─── ETIQUETAS (Brother QL-800, 62 x 100 mm) ──────────────────────────────────
// Una etiqueta por estación, con su código de INICIO y de FIN, para pegar en la carpeta de la estación
const esc = t => String(t ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
function svgCodigo(texto) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  // Barras de 0,4 mm (1,5 px): el código entero mide unos 35 mm de ancho
  JsBarcode(svg, texto, { format: "CODE128C", width: 1.5, height: 60, margin: 0, fontSize: 12, textMargin: 1, font: "monospace" });
  return svg.outerHTML;
}

// "Listo para entregar" no lleva etiqueta: se completa sola al terminar "Armado y embalado"
export const llevaEtiqueta = s => sinAcentos(s?.name || "").trim() !== "listo para entregar";

// Número de OT de la obra (está en la obra que agrupa las entregas; las tandas ya tienen el id de la obra)
async function leerOT(obra) {
  try {
    const [e] = obra.obra_id && !obra.tanda ? await sbFetch(`obras?id=eq.${encodeURIComponent(obra.obra_id)}&select=proyecto_id`) : [];
    const proyectoId = obra.tanda ? obra.obra_id : e?.proyecto_id;
    const [p] = proyectoId ? await sbFetch(`proyectos?id=eq.${encodeURIComponent(proyectoId)}&select=orden_trabajo`) : [];
    return p?.orden_trabajo || "";
  } catch (err) { console.error("No se pudo leer la OT para las etiquetas:", err); return ""; }
}

// indices: N° de las estaciones a imprimir (una etiqueta cada una)
export async function imprimirEtiquetas(obra, indices) {
  const win = window.open("", "_blank");   // se abre ya (si no, el navegador lo bloquea) y se completa después
  if (!win) throw new Error("El navegador bloqueó la ventana. Permití las ventanas emergentes para MaderoGest.");
  win.document.write("<p style='font-family:sans-serif'>Preparando las etiquetas...</p>");
  const ot = await leerOT(obra);
  const stations = obra.stations || [];
  const etiquetas = indices.filter(i => stations[i]).map(i => {
    const s = stations[i], op = operarioDeEstacion(s);
    return `<div class="etq">
      <div class="est">${esc(s.name)}</div>
      ${op ? `<div class="op">Operario: ${esc(op)}</div>` : ""}
      <div class="obra">${esc(obra.name)}</div>
      <div class="datos">${[ot && `OT ${esc(ot)}`, obra.due_date && `Entrega ${fmtDateAixa(obra.due_date)}`].filter(Boolean).join(" · ")}</div>
      <div class="cod"><div class="tit ini">▶ INICIO</div>${svgCodigo(codigoEstacion(obra.id, codigoDeEstacion(s, i), "I"))}</div>
      <div class="cod"><div class="tit fin">■ FIN</div>${svgCodigo(codigoEstacion(obra.id, codigoDeEstacion(s, i), "F"))}</div>
    </div>`;
  }).join("");

  win.document.open();
  win.document.write(`<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><title>Etiquetas – ${esc(obra.name)}</title>
    <style>
      @page { size: 62mm 100mm; margin: 0; }
      * { box-sizing: border-box; }
      html, body { margin: 0; padding: 0; }
      body { font-family: Arial, Helvetica, sans-serif; color: #000; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      .etq { width: 62mm; height: 100mm; padding: 3mm 3mm 2.5mm; overflow: hidden; display: flex; flex-direction: column; align-items: center; text-align: center; page-break-after: always; break-after: page; }
      .etq:last-child { page-break-after: auto; break-after: auto; }
      .est { width: 100%; background: #000; color: #fff; font-size: 17pt; font-weight: 900; text-transform: uppercase; line-height: 1.15; padding: 1mm; border-radius: 1.5mm; }
      .op { font-size: 10pt; font-weight: 700; margin-top: 1mm; }
      .obra { font-size: 11pt; font-weight: 800; text-transform: uppercase; margin-top: 1.5mm; line-height: 1.15; max-height: 2.4em; overflow: hidden; }
      .datos { font-size: 8.5pt; margin-top: 0.5mm; }
      .cod { margin-top: auto; padding-top: 1.5mm; }
      .cod + .cod { margin-top: 2.5mm; }
      .tit { display: inline-block; font-size: 12pt; font-weight: 900; letter-spacing: 1px; margin-bottom: 0.8mm; padding: 0 3mm; border-radius: 1mm; }
      .ini { background: #000; color: #fff; }
      .fin { border: 0.6mm solid #000; }
      svg { display: block; margin: 0 auto; }
      @media screen { body { background: #e2e8f0; padding: 10px; } .etq { background: #fff; margin: 0 auto 10px; box-shadow: 0 1px 4px rgba(0,0,0,.25); } }
    </style></head><body>${etiquetas}</body></html>`);
  win.document.close();
  setTimeout(() => win.print(), 400);
}
