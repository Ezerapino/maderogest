// Pistola de códigos de barras del taller: hoja de ruta con un código de INICIO, uno de PAUSA y uno
// de FIN por estación. La pistola "tipea" el código como un teclado; al leerlo se registra la fecha y
// la hora en la estación de la obra (Avance de Producción). INICIO en una estación pausada la reanuda.
import JsBarcode from "jsbarcode";
import { modificarFila, sbFetch } from "./datos.js";
import { fmtDateAixa, fmtDurAixa, sinAcentos } from "./formato.js";
import { codigoDeEstacion, completarListoParaEntregar, duracionEstacion, minutosPausa, pausaAbierta, pausasDe } from "./produccion.js";

// Operario que se carga al escanear, si la estación de esa obra no tiene uno asignado
export const OPERARIO_POR_ESTACION = { corte: "Vaca", enchapado: "Delio", agujereado: "Joel / Ivo" };
export const operarioDeEstacion = s => s?.operario || OPERARIO_POR_ESTACION[sinAcentos(s?.name || "").trim()] || "";

// Código (solo números, así entra en una etiqueta de 62 mm con barras gruesas):
// 990 + 10 cifras que identifican la obra + N° de estación (2 cifras, desde 0) + 1 (inicio), 2 (fin) o 3 (pausa)
function clave(id) {
  const t = String(id).replace(/[^0-9a-z]/gi, "");
  let n;
  if (/^[0-9a-f]{8}/i.test(t)) n = parseInt(t.slice(0, 8), 16);   // los id de la base (uuid)
  else { n = 2166136261; for (const c of String(id)) n = Math.imul(n ^ c.charCodeAt(0), 16777619) >>> 0; }
  return String(n).padStart(10, "0");
}
const CIFRA_ACCION = { I: 1, F: 2, P: 3 };
export const codigoEstacion = (obraId, idx, accion) => `990${clave(obraId)}${String(idx).padStart(2, "0")}${CIFRA_ACCION[accion]}`;
export function leerCodigo(texto) {
  const m = /^990(\d{10})(\d{2})([123])$/.exec(String(texto).trim());
  return m && { clave: m[1], idx: Number(m[2]), accion: { 1: "I", 2: "F", 3: "P" }[m[3]] };
}
// Lo que hizo cada escaneo (R = INICIO sobre una estación en pausa: la reanuda)
export const TEXTO_ACCION = { I: "iniciada", R: "reanudada", P: "pausada", F: "terminada" };
export const NOMBRE_ACCION = { I: "inicio", R: "reanudación", P: "pausa", F: "fin" };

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

// Registra el inicio, la pausa, la reanudación o el fin de la estación. Devuelve { tipo: "ok" | "aviso", ... } para mostrar en pantalla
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
    const abierta = pausaAbierta(s);
    const accion = p.accion === "I" && s.status === "active" && abierta ? "R" : p.accion;
    const base = { obraId: o.id, obraNombre: o.tanda ? `${o.name} · ${o.tanda}` : o.name, estacion: s.name, accion, hora };
    const sinCambio = detalle => { r = { ...base, tipo: "aviso", cambio: false, detalle }; return null; };
    const desde = q => `el ${fmtDateAixa(q.desde_fecha)} a las ${q.desde_hora}`;
    if (accion === "I") {
      if (s.status === "done") return sinCambio("Esta estación ya estaba terminada. No se cambió nada.");
      if (s.status === "active" && s.start_time) return sinCambio(`Ya estaba iniciada el ${fmtDateAixa(s.start_date)} a las ${s.start_time}. No se cambió nada.`);
    } else if (accion === "P") {
      if (s.status === "done") return sinCambio("Esta estación ya estaba terminada: no se puede pausar. No se cambió nada.");
      if (s.status !== "active" || !s.start_time) return sinCambio("Esta estación no estaba iniciada: escaneá primero el código de INICIO. No se cambió nada.");
      if (abierta) return sinCambio(`Ya estaba en pausa desde ${desde(abierta)}. Para seguir, escaneá el código de INICIO. No se cambió nada.`);
    } else if (accion === "F" && s.status === "done" && s.end_time) {
      return sinCambio(`Ya estaba terminada el ${fmtDateAixa(s.end_date)} a las ${s.end_time}. No se cambió nada.`);
    }
    const antes = JSON.parse(JSON.stringify(s));
    let resumen = "", pausaCerrada = null;
    if (accion === "I") { s.status = "active"; s.start_date = fecha; s.start_time = hora; delete s.pausas; }
    else if (accion === "R") {
      abierta.hasta_fecha = fecha; abierta.hasta_hora = hora;
      resumen = `pausa de ${fmtDurAixa(minutosPausa(abierta)) || "0 min"}`;
    } else if (accion === "P") {
      s.pausas = [...pausasDe(s), { desde_fecha: fecha, desde_hora: hora, hasta_fecha: null, hasta_hora: null }];
      const trabajado = duracionEstacion(s, fecha, hora);
      if (trabajado != null) resumen = `${fmtDurAixa(trabajado) || "0 min"} trabajados hasta ahora`;
    } else {
      // Si estaba en pausa (se olvidaron de reanudar), la pausa termina con el FIN y no se cuenta
      if (abierta) { pausaCerrada = { ...abierta }; abierta.hasta_fecha = fecha; abierta.hasta_hora = hora; }
      s.status = "done"; s.end_date = fecha; s.end_time = hora;
    }
    s.operario = operarioDeEstacion(s) || null;
    if (!s.duration_manual) s.duration_min = duracionEstacion(s);
    const faltaInicio = accion === "F" && !s.start_time;
    const np = pausasDe(s).length;
    if (accion === "F" && s.duration_min != null) resumen = fmtDurAixa(s.duration_min) + (np ? ` (sin ${np} pausa${np === 1 ? "" : "s"})` : "");
    const hist = o.history || [];
    const cambios = [{ nombre: s.name, antes }];
    const antesListo = accion === "F" ? completarListoParaEntregar(stations, s, fecha, hora) : null;
    if (antesListo) {
      cambios.push({ nombre: antesListo.name, antes: antesListo });
      hist.unshift({ user: sesion.nombre, role: sesion.rol, action: `Escaneo: estación "${antesListo.name}" completada sola al terminar "${s.name}"`, time: cuando.toISOString() });
    }
    hist.unshift({ user: sesion.nombre, role: sesion.rol, action: `Escaneo: estación "${s.name}" ${TEXTO_ACCION[accion]} a las ${hora}${s.operario ? " · Operario: " + s.operario : ""}${resumen ? " · " + resumen : ""}`, time: cuando.toISOString() });
    const detalle = faltaInicio ? "No se había escaneado el INICIO: cargá la hora de inicio a mano en la estación."
      : pausaCerrada ? `Estaba en pausa desde ${desde(pausaCerrada)}: el tiempo de la pausa no se cuenta. Si trabajaron sin escanear INICIO para reanudar, corregí la pausa a mano en la estación.`
      : accion === "P" ? "Para seguir, escaneá el código de INICIO de esta estación." : "";
    r = { ...base, tipo: faltaInicio || pausaCerrada ? "aviso" : "ok", cambio: true, cambios, listo: !!antesListo, operario: s.operario, resumen, detalle };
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
    hist.unshift({ user: sesion.nombre, role: sesion.rol, action: `Escaneo deshecho: estación "${r.estacion}" (${NOMBRE_ACCION[r.accion] || "escaneo"} de las ${r.hora})`, time: new Date().toISOString() });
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
// Una etiqueta por estación, con su código de INICIO, de PAUSA y de FIN, para pegar en la carpeta de la estación
const esc = t => String(t ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
function svgCodigo(texto) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  // Barras de 0,4 mm (1,5 px): el código entero mide unos 35 mm de ancho; 9,5 mm de alto, para que entren los tres
  JsBarcode(svg, texto, { format: "CODE128C", width: 1.5, height: 36, margin: 0, fontSize: 10, textMargin: 1, font: "monospace" });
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
      <div class="cod"><div class="tit pau">❚❚ PAUSA</div>${svgCodigo(codigoEstacion(obra.id, codigoDeEstacion(s, i), "P"))}</div>
      <div class="cod"><div class="tit fin">■ FIN</div>${svgCodigo(codigoEstacion(obra.id, codigoDeEstacion(s, i), "F"))}</div>
      <div class="nota">Para seguir después de una pausa: INICIO</div>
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
      .est { width: 100%; background: #000; color: #fff; font-size: 14pt; font-weight: 900; text-transform: uppercase; line-height: 1.1; padding: 1mm; border-radius: 1.5mm; }
      .etq > * { flex-shrink: 0; }
      .op { font-size: 10pt; font-weight: 700; margin-top: 1mm; }
      .obra { font-size: 10.5pt; font-weight: 800; text-transform: uppercase; margin-top: 1mm; line-height: 1.15; max-height: 2.4em; overflow: hidden; }
      .datos { font-size: 8.5pt; margin-top: 0.5mm; }
      .cod { margin-top: auto; padding-top: 1mm; }
      .cod + .cod { margin-top: 1.2mm; }
      .tit { display: inline-block; font-size: 10.5pt; font-weight: 900; letter-spacing: 1px; margin-bottom: 0.6mm; padding: 0 3mm; border-radius: 1mm; }
      .pau { border: 0.6mm dashed #000; }
      .nota { font-size: 7pt; margin-top: 0.6mm; }
      .ini { background: #000; color: #fff; }
      .fin { border: 0.6mm solid #000; }
      svg { display: block; margin: 0 auto; }
      @media screen { body { background: #e2e8f0; padding: 10px; } .etq { background: #fff; margin: 0 auto 10px; box-shadow: 0 1px 4px rgba(0,0,0,.25); } }
    </style></head><body>${etiquetas}</body></html>`);
  win.document.close();
  setTimeout(() => win.print(), 400);
}
