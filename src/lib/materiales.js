// Materiales: estados, resúmenes y alertas
import { diasHastaFecha } from "./formato.js";
import { proximasPorObra } from "./riesgo.js";
import { entregaDeTanda, tandaEntregada } from "./tandas.js";

export const MATERIAL_ESTADOS = [
  { id: "pendiente",     label: "Falta pedir LEO",     color: "var(--mg-bad)" },
  { id: "pedir_compras", label: "Falta pedir MARCELO", color: "var(--mg-bad)" },
  { id: "pedido",    label: "Pedido",        color: "var(--mg-warn)" },
  { id: "parcial",   label: "Llegó parcial", color: "var(--mg-warn)" },
  { id: "recibido",  label: "Recibido",      color: "var(--mg-ok)" },
  { id: "stock",     label: "En stock",      color: "var(--mg-accent)" },
];

// ═══════════════════════════════════════════════════════════════════════════════
// APP PRINCIPAL — UNIFIED
// ═══════════════════════════════════════════════════════════════════════════════
// MATERIALES MODULE
// ═══════════════════════════════════════════════════════════════════════════════
export const TIPOS_MATERIAL = ["MDF","Melamina","Madera maciza","Terciado / Multilaminado","Vidrio","Espejo","Herraje","Bisagra","Corredera","Manija / Tirador","Tapacanto","Moldura / Perfil","Chapa","Pintura / Laca","Tela / Cuero","Otro"];
export const UNIDADES = ["Unidades","m²","ml","Planchas","Tablas","Tiras","Cajas","Pares","Sets","kg","Litros","Metros"];
export const TERMINACIONES = ["Mate","Brillante","Texturado","Natural","Pintado","Barnizado","Laqueado","Cromo","Negro mate","Blanco mate","Otro"];
// "stock" = ya lo tenemos, no hay que pedirlo. El resto son estados de un material a pedir.
// Cadena del pedido: "pendiente" (Falta pedir LEO: el pañol todavía no se lo pidió a compras) →
// "pedir_compras" (Falta pedir MARCELO: ya se lo pidieron a compras) → "pedido" (compras lo pidió al proveedor)
export const ESTADOS_MAT = { stock:"En stock", pendiente:"Falta pedir LEO", pedir_compras:"Falta pedir MARCELO", pedido:"Pedido – falta recibir", parcial:"Llegó incompleto", recibido:"Recibido" };
export const ESTADOS_MAT_PEDIR = ["pendiente","pedir_compras","pedido","parcial","recibido"];
// Sin pedir todavía al proveedor (sin estado = "pendiente")
export const esFaltaPedir = estado => !estado || estado === "pendiente" || estado === "pedir_compras";
export const ESTADO_MAT_COLORS = { stock:{bg:"var(--mg-violeta-soft)",text:"var(--mg-violeta)",border:"var(--mg-violeta-line)"}, pendiente:{bg:"var(--mg-warn-soft)",text:"var(--mg-warn)",border:"var(--mg-warn-line)"}, pedir_compras:{bg:"var(--mg-warn-soft)",text:"var(--mg-warn-strong)",border:"var(--mg-warn-line)"}, pedido:{bg:"var(--mg-accent-soft)",text:"var(--mg-accent)",border:"var(--mg-accent-line)"}, parcial:{bg:"var(--mg-bad-soft)",text:"var(--mg-bad)",border:"var(--mg-bad-line)"}, recibido:{bg:"var(--mg-ok-soft)",text:"var(--mg-ok)",border:"var(--mg-ok-line)"} };
export const DIAS_ALERTA_MAT = 10;
export const CAMPOS_BUSQUEDA_MAT = ["nombre","tipo","color","terminacion","marca","proveedor","orden_pedido","numero_remito","notas"];

export function resumenMateriales(items = []) {
  const faltaPedir = items.filter(i => esFaltaPedir(i.estado));
  const faltaRecibir = items.filter(i => i.estado === "pedido" || i.estado === "parcial");
  return { faltaPedir, faltaRecibir, stock: items.filter(i => i.estado === "stock").length, recibidos: items.filter(i => i.estado === "recibido").length, completo: items.length > 0 && faltaPedir.length === 0 && faltaRecibir.length === 0 };
}
export function normNombreObra(s) { return (s || "").trim().toLowerCase().replace(/\s+/g, " "); }
// Cada entrega tiene su lista de materiales (obra_id = id de la entrega). Además cada obra puede tener
// una lista "general" (obra_id = id de la obra, tabla proyectos) con lo que no es de una entrega en particular.
export function esListaGeneral(lista, proyectos = [], obras = []) {
  if (!lista?.obra_id) return false;
  return proyectos.some(p => p.id === lista.obra_id) || (!obras.some(o => o.id === lista.obra_id) && obras.some(o => o.proyecto_id === lista.obra_id));
}
// Entrega de Entregas asociada a una lista de materiales: por id, o por nombre si se creó por separado.
// Para la lista general de una obra: su próxima entrega pendiente (con esa fecha avisa).
// Para la lista de una tanda de producción: la entrega con la que va la tanda (ver entregaDeTanda).
export function entregaDeLista(lista, obras = [], proyectos = [], tandas = []) {
  const propia = obras.find(o => o.id === lista.obra_id);
  if (propia) return propia;
  const tanda = tandas.find(t => t.id === lista.obra_id);
  if (tanda) return entregaDeTanda(tanda, obras);
  if (esListaGeneral(lista, proyectos, obras)) return proximasPorObra(obras).get(lista.obra_id) || null;
  return obras.find(o => normNombreObra(o.nombre) === normNombreObra(lista.obra_nombre)) || null;
}
// Si lo reservado en el pañol para la lista ya se descontó: su entrega está entregada; la lista general,
// cuando se entregó cualquier entrega de la obra
export function listaEntregada(lista, entregas = [], tandas = []) {
  const propia = entregas.find(o => o.id === lista.obra_id);
  if (propia) return propia.estado === "terminado";
  const tanda = tandas.find(t => t.id === lista.obra_id);
  if (tanda) return tandaEntregada(tanda, entregas);
  return entregas.some(o => o.proyecto_id === lista.obra_id && o.estado === "terminado");
}
// Obras con entrega en ≤ DIAS_ALERTA_MAT días (o vencida) a las que les falta algún material
export function alertasMateriales(listas = [], obras = [], proyectos = [], tandas = []) {
  return listas.map(l => {
    const entrega = entregaDeLista(l, obras, proyectos, tandas);
    if (!entrega || entrega.estado === "terminado" || !entrega.fecha) return null;
    const dias = diasHastaFecha(entrega.fecha);
    const r = resumenMateriales(l.items || []);
    if (dias > DIAS_ALERTA_MAT || r.faltaPedir.length + r.faltaRecibir.length === 0) return null;
    return { lista: l, entrega, dias, ...r };
  }).filter(Boolean).sort((a, b) => a.dias - b.dias);
}
export function detalleFaltante(it) {
  const cant = [it.cantidad, it.unidad].filter(Boolean).join(" ");
  if (it.estado === "parcial") return `${it.nombre}${it.cantidad_recibida ? ` (llegaron ${it.cantidad_recibida} de ${cant || "?"})` : " (llegó incompleto)"}`;
  return `${it.nombre}${cant ? ` (${cant})` : ""}`;
}

// ─── CARGA DE MATERIALES CON CLAUDE ──────────────────────────────────────────
export const EXT_IMPORTABLES = ["pdf","xlsx","xls","xlsm","ods","csv","jpg","jpeg","png","webp"];
export function extArchivo(nombre) { return (nombre || "").split(".").pop().toLowerCase(); }
