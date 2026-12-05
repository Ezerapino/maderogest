// Estaciones de producción y estado de cada entrega
import { calcDurMinAixa, diasRestantes, fmtDurAixa, getStatus, hoyLocal, sinAcentos } from "./formato.js";

export const ESTADO_LABELS = { pendiente: "Pendiente", en_proceso: "En proceso", terminado: "Terminado" };
export const STATUS_META = {
  urgent:  { color: "#e05555", bg: "rgba(224,85,85,0.13)", label: "URGENTE" },
  warning: { color: "#d4783a", bg: "rgba(212,120,58,0.13)", label: "PRÓXIMA" },
  ok:      { color: "#4a9a6a", bg: "rgba(74,154,106,0.12)", label: "A TIEMPO" },
  done:    { color: "#6a8a9a", bg: "rgba(106,138,154,0.1)", label: "ENTREGADA" },
  vencida: { color: "#c84040", bg: "rgba(200,64,64,0.18)", label: "VENCIDA" },
};

export function normalizarMuebles(muebles) {
  if (!muebles) return [];
  return muebles.map(m => typeof m === "string" ? { nombre: m, cantidad: 1 } : m);
}

// ─── AIXAOBRA UTILS ───────────────────────────────────────────────────────────
const STATION_NAMES = ['Programa','Corte','Enchapado','Agujereado','Armado y embalado','Listo para entregar'];
export function mkStations() { return STATION_NAMES.map((n,i)=>({id:i,codigo:i,name:n,status:'pending',start_date:null,end_date:null,note:''})); }

// Número fijo de cada estación para los códigos de barras: no cambia al reordenar, agregar o borrar
// estaciones, así las etiquetas ya impresas siguen sirviendo. Las estaciones de antes no lo tienen
// guardado: su número es su posición, y se guarda antes de cualquier cambio de orden.
export const codigoDeEstacion = (s, i) => s?.codigo ?? i;
export function fijarCodigos(stations) { stations.forEach((s, i) => { if (s.codigo == null) s.codigo = i; }); }
export const nuevoCodigo = stations => Math.max(stations.length - 1, ...stations.map(codigoDeEstacion)) + 1;
export function reindexar(stations) { stations.forEach((s, i) => { s.id = i; }); }

// ─── PAUSAS DE UNA ESTACIÓN ───────────────────────────────────────────────────
// Se pausa con el código de PAUSA (ej. termina la jornada) y se reanuda con el de INICIO.
// pausas: [{ desde_fecha, desde_hora, hasta_fecha, hasta_hora }]; la que no tiene "hasta" sigue abierta.
// El tiempo de la estación es de INICIO a FIN, sin el tiempo en pausa.
export const pausasDe = s => Array.isArray(s?.pausas) ? s.pausas : [];
export const pausaAbierta = s => pausasDe(s).find(p => p.desde_hora && !p.hasta_hora) || null;
export const enPausa = s => s?.status === "active" && !!pausaAbierta(s);
// null si le falta el fin o si termina antes de empezar
export function minutosPausa(p) {
  if (!p?.desde_hora || !p?.hasta_hora || !p.desde_fecha) return null;
  const min = Math.round((new Date(`${p.hasta_fecha || p.desde_fecha}T${p.hasta_hora}`) - new Date(`${p.desde_fecha}T${p.desde_hora}`)) / 60000);
  return min >= 0 ? min : null;
}
export const minutosEnPausa = s => pausasDe(s).reduce((t, p) => t + (minutosPausa(p) || 0), 0);
// Minutos trabajados entre el inicio y el fin (o hasta "fecha"/"hora" si se pasan), sin las pausas
export function duracionEstacion(s, fecha, hora) {
  const total = calcDurMinAixa(s.start_date, fecha || s.end_date, s.start_time, hora || s.end_time);
  return total == null ? null : Math.max(0, total - minutosEnPausa(s));
}
// Limpia las pausas que vienen del formulario: descarta las vacías y avisa si alguna está mal cargada
function pausasDelFormulario(lista, s) {
  return (Array.isArray(lista) ? lista : []).filter(p => p && (p.desde_hora || p.hasta_hora)).map((p, i) => {
    if (!p.desde_hora) throw new Error(`A la pausa ${i + 1} le falta la hora en que empezó.`);
    const q = { desde_fecha: p.desde_fecha || s.start_date || hoyLocal(), desde_hora: p.desde_hora, hasta_fecha: p.hasta_hora ? (p.hasta_fecha || p.desde_fecha || s.start_date || hoyLocal()) : null, hasta_hora: p.hasta_hora || null };
    if (q.hasta_hora && minutosPausa(q) == null) throw new Error(`La pausa ${i + 1} termina antes de empezar.`);
    return q;
  }).sort((a, b) => `${a.desde_fecha}T${a.desde_hora}`.localeCompare(`${b.desde_fecha}T${b.desde_hora}`));
}

// Campos del formulario de una estación (Avance de Producción y ficha de obra)
export function camposEstacion(s) {
  return [
    { key:"status", label:"Estado", type:"select", options:[{v:"pending",l:"Pendiente"},{v:"active",l:"En progreso"},{v:"done",l:"Completado"},{v:"blocked",l:"Bloqueado"}], initial:s.status },
    { key:"operario", label:"Operario a cargo", type:"text", initial:s.operario||"" },
    { key:"start_date", label:"Fecha inicio", type:"date", initial:s.start_date?.split('T')[0]||"" },
    { key:"start_time", label:"Hora inicio", type:"time", initial:s.start_time||"" },
    { key:"end_date", label:"Fecha fin", type:"date", initial:s.end_date?.split('T')[0]||"" },
    { key:"end_time", label:"Hora fin", type:"time", initial:s.end_time||"" },
    { key:"pausas", label:"Pausas (el tiempo en pausa no se cuenta)", type:"pausas", initial:pausasDe(s).map(p => ({ ...p })) },
    { key:"duration_min", label:"Tiempo empleado (minutos) — si lo dejás vacío se calcula con las horas, sin las pausas", type:"number", initial:s.duration_manual && s.duration_min != null ? String(s.duration_min) : "" },
    { key:"note", label:"Observación", type:"textarea", initial:s.note||"" },
  ];
}

// Al terminar "Armado y embalado", "Listo para entregar" queda completada sola (con la misma fecha y hora).
// Devuelve cómo estaba "Listo para entregar" antes (para poder deshacerlo), o null si no cambió nada.
const nombreEs = (s, nombre) => sinAcentos(s?.name || "").trim() === nombre;
export function completarListoParaEntregar(stations, s, fecha, hora) {
  if (!nombreEs(s, "armado y embalado") || s.status !== "done") return null;
  const listo = stations.find(x => nombreEs(x, "listo para entregar"));
  if (!listo || listo.status === "done") return null;
  const antes = JSON.parse(JSON.stringify(listo));
  listo.status = "done"; listo.end_date = fecha || null; listo.end_time = hora || null;
  return antes;
}

// Aplica el cambio de una estación sobre la fila recién leída de avance_obras
export function cambioEstacion(o, nombre, idx, { status, start_date, end_date, start_time, end_time, duration_min, operario, note, pausas }, sesion) {
  const stations = o.stations || [];
  // Se busca por nombre por si otra persona agregó o borró estaciones mientras tanto
  const s = stations.find(x => x.name === nombre) || stations[idx];
  if (!s) throw new Error(`La estación "${nombre}" ya no existe.`);
  const old = s.status;
  s.status = status; s.start_date = start_date || null; s.end_date = end_date || null; s.note = note;
  s.start_time = start_time || null; s.end_time = end_time || null; s.operario = operario?.trim() || null;
  if (pausas !== undefined) {
    let lista = pausasDelFormulario(pausas, s);
    // Sin empezar no hay pausas; terminada, la pausa que seguía abierta se cierra con el fin (o se quita si no hay hora de fin)
    if (status === "pending") lista = [];
    else if (status === "done") lista = lista.flatMap(p => p.hasta_hora ? [p] : s.end_time ? [{ ...p, hasta_fecha: s.end_date || p.desde_fecha, hasta_hora: s.end_time }] : []);
    if (lista.length) s.pausas = lista; else delete s.pausas;
  }
  // Manual duration wins; otherwise derive it from the start/end times, minus the pauses
  s.duration_manual = duration_min !== "" && duration_min != null;
  s.duration_min = s.duration_manual ? Math.max(0, Math.round(Number(duration_min))) : duracionEstacion(s);
  const np = pausasDe(s).length;
  const hist = o.history || [];
  if (old !== "done" && completarListoParaEntregar(stations, s, s.end_date || hoyLocal(), s.end_time))
    hist.unshift({ user: sesion.nombre, role: sesion.rol, action: `Estación "Listo para entregar" completada sola al terminar "${s.name}"`, time: new Date().toISOString() });
  hist.unshift({ user: sesion.nombre, role: sesion.rol, action: `Estación "${s.name}": "${old}" → "${status}"${s.operario ? ' · Operario: '+s.operario : ''}${s.duration_min != null ? ' · '+fmtDurAixa(s.duration_min) : ''}${np ? ` · ${np} pausa${np === 1 ? '' : 's'}` : ''}${note ? ' — '+note : ''}`, time: new Date().toISOString() });
  return { stations, history: hist };
}
export function obraProgressAixa(o) { const st=o.stations||[]; return st.length ? Math.round(st.filter(s=>s.status==='done').length/st.length*100) : 0; }
export function isDelayedAixa(o) { if(!o.due_date||obraProgressAixa(o)===100) return false; const t=new Date(); t.setHours(0,0,0,0); return t>new Date(o.due_date); }
export function daysDelayedAixa(o) { if(!o.due_date)return 0; const t=new Date();t.setHours(0,0,0,0); return Math.floor((t-new Date(o.due_date))/86400000); }

// Estado de una entrega para las tarjetas (las entregas sin fecha no muestran días)
export function estadoEntrega(e) {
  if (e.estado === "terminado") return { status: "done", label: "Entregada" };
  if (!e.fecha) return { status: "ok", label: "Sin fecha" };
  const d = diasRestantes(e.fecha);
  return { status: getStatus(d, e.estado), label: d < 0 ? `Vencida hace ${-d} d` : d === 0 ? "Hoy" : `${d} día${d !== 1 ? "s" : ""}` };
}
export const SC_ENTREGA = {
  urgent: { bg: "var(--mg-bad-soft)", text: "var(--mg-bad)", border: "var(--mg-bad-line)" }, vencida: { bg: "var(--mg-bad-soft)", text: "var(--mg-bad)", border: "var(--mg-bad-line)" },
  warning: { bg: "var(--mg-warn-soft)", text: "var(--mg-warn)", border: "var(--mg-warn-line)" }, ok: { bg: "var(--mg-ok-soft)", text: "var(--mg-ok)", border: "var(--mg-ok-line)" },
  done: { bg: "var(--mg-surface-2)", text: "var(--mg-text-3)", border: "var(--mg-line)" },
};
// En qué etapa está una obra de producción, para mostrarlo en la tarjeta sin abrirla
export function etapaActual(o) {
  const st = o.stations || [];
  if (!st.length) return null;
  const activas = st.filter(s => s.status === "active").map(s => enPausa(s) ? `${s.name} (en pausa)` : s.name);
  if (activas.length) return { texto: activas.join(" · "), tipo: "activa" };
  const bloqueadas = st.filter(s => s.status === "blocked").map(s => s.name);
  if (bloqueadas.length) return { texto: bloqueadas.join(" · "), tipo: "bloqueada" };
  if (st.every(s => s.status === "done")) return null;
  const siguiente = st.find(s => s.status !== "done");
  return { texto: siguiente.name, tipo: st.some(s => s.status === "done") ? "sigue" : "sinEmpezar" };
}
export const PRIORIDAD_ESTADO = { vencida: 0, urgent: 1, warning: 2, ok: 3, done: 4 };

// ─── FICHA DE OBRA (todo lo de una obra en una página, y se edita desde acá) ──
export const ESTACION_COLORES = {
  done:    { bg: "var(--mg-ok-soft)", text: "var(--mg-ok)", border: "var(--mg-ok-line)", label: "Completada" },
  active:  { bg: "var(--mg-warn-soft)", text: "var(--mg-warn)", border: "var(--mg-warn-line)", label: "En progreso" },
  paused:  { bg: "var(--mg-surface-2)", text: "var(--mg-warn)", border: "var(--mg-warn-line)", label: "En pausa" },
  blocked: { bg: "var(--mg-bad-soft)", text: "var(--mg-bad)", border: "var(--mg-bad-line)", label: "Bloqueada" },
  pending: { bg: "var(--mg-surface-2)", text: "var(--mg-text-4)", border: "var(--mg-line)", label: "Pendiente" },
};
