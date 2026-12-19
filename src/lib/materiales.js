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
// Tipos de material, agrupados para elegir en la carga manual
export const GRUPOS_TIPO_MAT = [
  { grupo: "Placas y maderas", tipos: ["Melamina", "MDF", "Aglomerado", "Terciado / Multilaminado", "Madera maciza"] },
  { grupo: "Cantos",           tipos: ["Tapacanto / Filo ABS"] },
  { grupo: "Metal",            tipos: ["Estructura metálica", "Chapa"] },
  { grupo: "Vidrios",          tipos: ["Vidrio", "Espejo"] },
  { grupo: "Herrajes",         tipos: ["Bisagra", "Corredera", "Manija / Tirador", "Herraje"] },
  { grupo: "Otros",            tipos: ["Moldura / Perfil", "Pintura / Laca", "Tela / Cuero", "Adhesivo / Insumo", "Otro"] },
];
export const TIPOS_MATERIAL = GRUPOS_TIPO_MAT.flatMap(g => g.tipos);
export const UNIDADES = ["Unidades","Placas","m²","ml","Rollos","Barras","Tiras","Tablas","Pares","Juegos","Cajas","kg","Litros"];
export const TERMINACIONES = ["Mate","Brillante","Texturado","Natural","Pintado","Barnizado","Laqueado","Cromo","Negro mate","Blanco mate","Otro"];

// Datos propios de cada tipo de material: qué campos se piden (con su nombre y ejemplo) y qué unidades
// se usan (la primera es la que se pone sola al elegir el tipo). Lo que no está en la lista no se muestra.
const PLACA = (marca, variante) => ({
  largo:   { label: "Largo de placa (mm)", ph: "Ej: 2750" },
  ancho:   { label: "Ancho de placa (mm)", ph: "Ej: 1830" },
  espesor: { label: "Espesor (mm)", ph: "Ej: 18" },
  ...(variante ? { terminacion: variante } : {}),
  marca:   { label: "Marca", ph: marca },
});
const PERFILES_MAT = [
  { id: "melamina", alias: ["melamina", "melaminico", "faplac", "egger"], de: "la melamina", unidades: ["Placas", "m²", "Unidades"],
    campos: { color: { label: "Color / diseño", ph: "Ej: Blanco, Roble Kendall" }, ...PLACA("Ej: Egger, Faplac, Masisa"),
      terminacion: { label: "Textura", opts: ["Mate", "Supermate", "Texturado", "Brillante", "Soft"], ph: "Elegí o escribí" } } },
  { id: "mdf", alias: ["mdf", "fibrofacil", "fibroplus"], de: "el MDF", unidades: ["Placas", "m²", "Unidades"],
    campos: PLACA("Ej: Masisa, Faplac", { label: "Variante", opts: ["Crudo", "Hidrófugo", "Enchapado", "Ranurado"], ph: "Ej: Crudo" }) },
  { id: "aglomerado", alias: ["aglomerado", "aglo"], de: "el aglomerado", unidades: ["Placas", "m²", "Unidades"],
    campos: PLACA("Ej: Faplac", { label: "Variante", opts: ["Crudo", "Hidrófugo"], ph: "Ej: Crudo" }) },
  { id: "terciado", alias: ["terciado", "multilaminado", "fenolico", "multiplaca", "compensado"], de: "el terciado", unidades: ["Placas", "m²", "Unidades"],
    campos: PLACA("Ej: Arauco", { label: "Variante", opts: ["Fenólico", "Pino", "Guatambú", "Eucalipto", "Marino"], ph: "Ej: Fenólico" }) },
  { id: "maciza", alias: ["madera", "maciza", "pino", "eucalipto", "paraiso", "cedro", "roble", "tabla", "liston", "tirante"], de: "la madera", unidades: ["Tablas", "ml", "m²", "Unidades"],
    campos: { material: { label: "Especie", opts: ["Pino", "Eucalipto", "Paraíso", "Cedro", "Roble", "Guatambú", "Lenga"], ph: "Elegí o escribí" },
      largo: { label: "Largo (mm)", ph: "Ej: 3050" }, ancho: { label: "Ancho (mm)", ph: "Ej: 150" }, espesor: { label: "Espesor (mm)", ph: "Ej: 25" },
      terminacion: { label: "Estado", opts: ["Cepillada", "En bruto", "Seca", "Barnizada"], ph: "Ej: Cepillada" } } },
  { id: "tapacanto", alias: ["tapacanto", "filo", "abs", "canto", "cubrecanto", "pvc"], de: "el tapacanto", unidades: ["Rollos", "ml"],
    campos: { color: { label: "Color / diseño", ph: "Ej: Blanco, Roble Kendall" }, ancho: { label: "Ancho (mm)", ph: "Ej: 22" },
      espesor: { label: "Espesor (mm)", ph: "Ej: 0,45 o 2" }, largo: { label: "Metros por rollo", ph: "Ej: 100" },
      terminacion: { label: "Textura", opts: ["Mate", "Supermate", "Texturado", "Brillante"], ph: "Elegí o escribí" }, marca: { label: "Marca", ph: "Ej: Rehau, Egger" } } },
  { id: "estructura", alias: ["estructura", "metal", "hierro", "caño", "cano", "perfil", "angulo", "planchuela", "tubo", "aluminio"], de: "la estructura", unidades: ["Barras", "ml", "Unidades", "kg"],
    campos: { modelo: { label: "Perfil / sección", ph: "Ej: Caño 40×40, Ángulo 1½\", Planchuela" },
      material: { label: "Material", opts: ["Hierro", "Aluminio", "Acero inoxidable", "Hierro galvanizado"], ph: "Elegí o escribí" },
      espesor: { label: "Espesor de pared (mm)", ph: "Ej: 1,6" }, largo: { label: "Largo de barra (m)", ph: "Ej: 6" },
      terminacion: { label: "Terminación", opts: ["Crudo", "Pintura epoxi", "Pintura horneada", "Galvanizado", "Cromado", "Anodizado"], ph: "Elegí o escribí" },
      color: { label: "Color", ph: "Ej: Negro" } } },
  { id: "chapa", alias: ["chapa"], de: "la chapa", unidades: ["Placas", "Unidades", "kg", "m²"],
    campos: { material: { label: "Material", opts: ["Hierro", "Galvanizada", "Aluminio", "Acero inoxidable"], ph: "Elegí o escribí" },
      espesor: { label: "Espesor / calibre", ph: "Ej: 1,25 mm o BWG 18" }, largo: { label: "Largo (mm)", ph: "Ej: 2440" }, ancho: { label: "Ancho (mm)", ph: "Ej: 1220" },
      terminacion: { label: "Terminación", opts: ["Cruda", "Pintura epoxi", "Pintura horneada", "Perforada", "Semilla de melón"], ph: "Elegí o escribí" }, color: { label: "Color", ph: "Ej: Negro" } } },
  { id: "vidrio", alias: ["vidrio", "espejo", "cristal", "templado", "laminado"], de: "el vidrio", unidades: ["Unidades", "m²"],
    campos: { modelo: { label: "Tipo", ph: "Ej: Float, templado, laminado 3+3" }, largo: { label: "Alto (mm)", ph: "Ej: 1200" }, ancho: { label: "Ancho (mm)", ph: "Ej: 600" },
      espesor: { label: "Espesor (mm)", ph: "Ej: 4" }, color: { label: "Color", ph: "Ej: Incoloro, gris, bronce" },
      terminacion: { label: "Canto", opts: ["Pulido", "Biselado", "Crudo", "Arenado"], ph: "Elegí o escribí" } } },
  { id: "bisagra", alias: ["bisagra"], de: "la bisagra", unidades: ["Unidades", "Pares", "Juegos"],
    campos: { modelo: { label: "Modelo / apertura", ph: "Ej: Cazoleta 35 mm, recta, cierre suave" }, marca: { label: "Marca", ph: "Ej: Häfele, Blum, Hettich" },
      terminacion: { label: "Terminación", opts: ["Niquelado", "Negro", "Blanco"], ph: "Elegí o escribí" } } },
  { id: "corredera", alias: ["corredera", "guia", "telescopica"], de: "la corredera", unidades: ["Pares", "Juegos", "Unidades"],
    campos: { largo: { label: "Largo (mm)", ph: "Ej: 450" }, modelo: { label: "Modelo", ph: "Ej: Telescópica cierre suave, push, oculta" }, marca: { label: "Marca", ph: "Ej: Häfele, Blum" } } },
  { id: "manija", alias: ["manija", "tirador", "pomo", "barral", "uñero", "unero"], de: "la manija", unidades: ["Unidades"],
    campos: { modelo: { label: "Modelo / medida", ph: "Ej: Barral 128 mm entre centros" }, terminacion: { label: "Terminación", opts: TERMINACIONES, ph: "Elegí o escribí" },
      color: { label: "Color", ph: "Ej: Negro, acero" }, marca: { label: "Marca", ph: "Ej: Häfele" } } },
  { id: "herraje", alias: ["herraje", "pistón", "piston", "cerradura", "pata", "regaton", "soporte", "ménsula", "mensula"], de: "el herraje", unidades: ["Unidades", "Pares", "Juegos", "Cajas"],
    campos: { modelo: { label: "Modelo / medida", ph: "Ej: Pistón 100 N, pata regulable 100 mm" }, terminacion: { label: "Terminación", opts: TERMINACIONES, ph: "Elegí o escribí" },
      marca: { label: "Marca", ph: "Ej: Häfele" } } },
  { id: "moldura", alias: ["moldura", "zocalo", "contramarco", "guardacanto"], de: "la moldura", unidades: ["Barras", "Tiras", "ml"],
    campos: { modelo: { label: "Perfil / medida", ph: "Ej: Zócalo 70 mm, perfil J" }, material: { label: "Material", opts: ["Aluminio", "MDF", "Madera", "PVC"], ph: "Elegí o escribí" },
      largo: { label: "Largo (mm)", ph: "Ej: 3000" }, color: { label: "Color", ph: "Ej: Blanco" }, terminacion: { label: "Terminación", opts: TERMINACIONES, ph: "Elegí o escribí" } } },
  { id: "pintura", alias: ["pintura", "laca", "barniz", "fondo", "sellador", "esmalte", "tinte"], de: "la pintura", unidades: ["Litros", "Unidades", "kg"],
    campos: { modelo: { label: "Producto", ph: "Ej: Laca poliuretánica, fondo blanco" }, color: { label: "Color", ph: "Ej: Blanco" },
      terminacion: { label: "Brillo", opts: ["Mate", "Semimate", "Satinado", "Brillante"], ph: "Elegí o escribí" }, marca: { label: "Marca", ph: "Ej: Sherwin, Alba" } } },
  { id: "tela", alias: ["tela", "cuero", "ecocuero", "tapiz", "pana", "goma espuma"], de: "la tela", unidades: ["ml", "m²", "Unidades"],
    campos: { modelo: { label: "Tela / producto", ph: "Ej: Pana, ecocuero, lino" }, color: { label: "Color", ph: "Ej: Gris topo" }, marca: { label: "Marca / línea", ph: "" } } },
  { id: "insumo", alias: ["adhesivo", "insumo", "cola", "tornillo", "clavo", "silicona", "lija", "tarugo", "cinta"], de: "el insumo", unidades: ["Unidades", "Cajas", "kg", "Litros"],
    campos: { modelo: { label: "Producto / medida", ph: "Ej: Tornillo 4×40, cola vinílica" }, marca: { label: "Marca", ph: "" } } },
];
// Para "Otro" o un tipo que no se reconoce: los datos de siempre
const CAMPOS_GENERALES = {
  largo: { label: "Largo (mm)", ph: "Ej: 2400" }, ancho: { label: "Ancho (mm)", ph: "Ej: 600" }, espesor: { label: "Espesor (mm)", ph: "Ej: 18" },
  modelo: { label: "Modelo / medida", ph: "" }, color: { label: "Color / Tono", ph: "Ej: Blanco roto, Roble natural" },
  terminacion: { label: "Terminación", opts: TERMINACIONES, ph: "Elegí o escribí" }, marca: { label: "Marca", ph: "Ej: Masisa, Arauco" },
};
// Nombre de cada dato cuando el tipo no lo trae (material ya cargado con otro tipo)
export const ETIQUETAS_CAMPO_MAT = { ...CAMPOS_GENERALES, material: { label: "Material", ph: "" } };
// Todos los datos propios que puede tener un material (los que dependen del tipo)
export const CAMPOS_ESPECIFICOS_MAT = ["modelo", "material", "largo", "ancho", "espesor", "color", "terminacion", "marca"];
const PERFIL_GENERAL = { id: "general", de: "", unidades: UNIDADES, campos: CAMPOS_GENERALES };
const normTipo = s => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9ñ ]/g, " ");
const PERFIL_DE_TIPO = Object.fromEntries(Object.entries({ "Melamina":"melamina", "MDF":"mdf", "Aglomerado":"aglomerado", "Terciado / Multilaminado":"terciado", "Madera maciza":"maciza",
  "Tapacanto / Filo ABS":"tapacanto", "Tapacanto":"tapacanto", "Estructura metálica":"estructura", "Chapa":"chapa", "Vidrio":"vidrio", "Espejo":"vidrio", "Bisagra":"bisagra",
  "Corredera":"corredera", "Manija / Tirador":"manija", "Herraje":"herraje", "Moldura / Perfil":"moldura", "Pintura / Laca":"pintura", "Tela / Cuero":"tela",
  "Adhesivo / Insumo":"insumo", "Otro":"general" }).map(([k, v]) => [normTipo(k).trim(), v]));
const ORDEN_BUSQUEDA = ["tapacanto","bisagra","corredera","manija","herraje","pintura","insumo","tela","vidrio","chapa","moldura","estructura","melamina","mdf","aglomerado","terciado","maciza"];
// Perfil del tipo de material (por el nombre exacto, o por una palabra conocida: "Filo ABS blanco" → tapacanto)
export function perfilMaterial(tipo) {
  const t = normTipo(tipo).trim();
  if (!t) return null;
  const exacto = PERFIL_DE_TIPO[t];
  if (exacto) return PERFILES_MAT.find(p => p.id === exacto) || PERFIL_GENERAL;
  const palabras = t.split(/\s+/);
  // Primero los más específicos: "Filo ABS madera" es tapacanto, no madera
  const p = ORDEN_BUSQUEDA.map(id => PERFILES_MAT.find(p => p.id === id)).find(p => p.alias.some(a => { const n = normTipo(a).trim(); return n.includes(" ") ? t.includes(n) : palabras.includes(n); }));
  return p || PERFIL_GENERAL;
}
// Lo que tiene cargado un material en sus datos propios, para mostrar en la tarjeta / PDF
export function detalleMedidas(it) {
  return [it.modelo, it.material, it.largo && `L ${it.largo}`, it.ancho && `An ${it.ancho}`, it.espesor && `Esp ${it.espesor}`].filter(Boolean).join(" · ");
}
// "stock" = ya lo tenemos, no hay que pedirlo. El resto son estados de un material a pedir.
// Cadena del pedido: "pendiente" (Falta pedir LEO: el pañol todavía no se lo pidió a compras) →
// "pedir_compras" (Falta pedir MARCELO: ya se lo pidieron a compras) → "pedido" (compras lo pidió al proveedor)
export const ESTADOS_MAT = { stock:"En stock", pendiente:"Falta pedir LEO", pedir_compras:"Falta pedir MARCELO", pedido:"Pedido – falta recibir", parcial:"Llegó incompleto", recibido:"Recibido" };
export const ESTADOS_MAT_PEDIR = ["pendiente","pedir_compras","pedido","parcial","recibido"];
// Sin pedir todavía al proveedor (sin estado = "pendiente")
export const esFaltaPedir = estado => !estado || estado === "pendiente" || estado === "pedir_compras";
export const ESTADO_MAT_COLORS = { stock:{bg:"var(--mg-violeta-soft)",text:"var(--mg-violeta)",border:"var(--mg-violeta-line)"}, pendiente:{bg:"var(--mg-warn-soft)",text:"var(--mg-warn)",border:"var(--mg-warn-line)"}, pedir_compras:{bg:"var(--mg-warn-soft)",text:"var(--mg-warn-strong)",border:"var(--mg-warn-line)"}, pedido:{bg:"var(--mg-accent-soft)",text:"var(--mg-accent)",border:"var(--mg-accent-line)"}, parcial:{bg:"var(--mg-bad-soft)",text:"var(--mg-bad)",border:"var(--mg-bad-line)"}, recibido:{bg:"var(--mg-ok-soft)",text:"var(--mg-ok)",border:"var(--mg-ok-line)"} };
export const DIAS_ALERTA_MAT = 10;
export const CAMPOS_BUSQUEDA_MAT = ["nombre","tipo","color","terminacion","marca","modelo","material","proveedor","orden_pedido","numero_remito","notas"];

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
