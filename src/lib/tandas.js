// Tandas de producción (obras nuevas). Sin imports, para poder usarlo también desde el servidor (/api).
//
// En las obras nuevas, Avance de Producción no tiene una tarjeta por entrega sino tandas ("Obra completa",
// "Muebles estándar", "Muebles especiales"...): filas de avance_obras con obra_id = id de la obra (proyecto)
// y "tanda" = su nombre. Cada tanda tiene sus estaciones, sus muebles y su lista en Materiales
// (materiales.obra_id = id de la tanda). Cada mueble de una tanda se asigna a una entrega (entrega_id),
// y la entrega lo muestra junto con los muebles que se cargaron en ella misma.

export const TANDA_INICIAL = "Obra completa";
export const esTanda = o => !!o?.tanda;
export const nombreTanda = t => `${t.name || ""} · ${t.tanda}`;
export const tandasDeObra = (tandas = [], proyectoId) => tandas.filter(t => t.tanda && t.obra_id === proyectoId);

// Muebles de una tanda (cada uno: { id, nombre, cantidad, entrega_id, medidas_pendientes })
export const mueblesDeTanda = t => (t?.muebles || []).filter(m => m && m.nombre);

// Entrega con la que va una tanda (su fecha, sus avisos de materiales y su riesgo): la más próxima sin
// entregar entre las entregas que tienen muebles de la tanda; si no tiene muebles asignados, la próxima de la obra.
export function entregaDeTanda(t, entregas = []) {
  const asignadas = new Set(mueblesDeTanda(t).map(m => m.entrega_id).filter(id => entregas.some(e => e.id === id)));
  let mejor = null;
  for (const e of entregas) {
    if (e.proyecto_id !== t.obra_id || e.archivada || e.estado === "terminado" || !e.fecha) continue;
    if (asignadas.size && !asignadas.has(e.id)) continue;
    if (!mejor || e.fecha < mejor.fecha) mejor = e;
  }
  return mejor;
}

// Lo reservado en el pañol para la tanda se descuenta con la primera de sus entregas que se marca entregada
// (si no tiene muebles asignados, con la primera entrega de la obra)
export function tandaEntregada(t, entregas = []) {
  const asignadas = new Set(mueblesDeTanda(t).map(m => m.entrega_id).filter(id => entregas.some(e => e.id === id)));
  return entregas.some(e => e.proyecto_id === t.obra_id && e.estado === "terminado" && (!asignadas.size || asignadas.has(e.id)));
}

// Muebles que van en una entrega: los cargados en la entrega y los de las tandas asignados a ella
export function mueblesDeEntrega(e, tandas = []) {
  const propios = (e.muebles || []).map(m => typeof m === "string" ? { nombre: m, cantidad: 1 } : m);
  const deTandas = tandasDeObra(tandas, e.proyecto_id).flatMap(t => mueblesDeTanda(t)
    .filter(m => m.entrega_id === e.id)
    .map(m => ({ ...m, cantidad: Number(m.cantidad) || 1, tanda: t.tanda, tandaId: t.id })));
  return [...propios, ...deTandas];
}
