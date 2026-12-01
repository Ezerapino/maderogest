// Tandas de producción (obras nuevas). Sin imports, para poder usarlo también desde el servidor (/api).
//
// En las obras nuevas, Avance de Producción no tiene una tarjeta por entrega sino tandas ("Obra completa",
// "Muebles estándar", "Muebles especiales"...): filas de avance_obras con obra_id = id de la obra (proyecto)
// y "tanda" = su nombre. Cada tanda tiene sus estaciones, sus muebles y su lista en Materiales
// (materiales.obra_id = id de la tanda). Cada mueble de una tanda se reparte entre las entregas de la obra
// (ej: 5 muebles de guardado → 3 a la 1ª y 2 a la 2ª), y cada entrega muestra su parte junto con los
// muebles que se cargaron en ella misma.

export const TANDA_INICIAL = "Obra completa";
export const esTanda = o => !!o?.tanda;
export const nombreTanda = t => `${t.name || ""} · ${t.tanda}`;
export const tandasDeObra = (tandas = [], proyectoId) => tandas.filter(t => t.tanda && t.obra_id === proyectoId);

// Muebles de una tanda. Cada uno: { id, nombre, cantidad, reparto: [{ entrega_id, cantidad }], medidas_pendientes }.
// Los cargados antes del reparto tienen entrega_id (todo el mueble a esa entrega).
export const mueblesDeTanda = t => (t?.muebles || []).filter(m => m && m.nombre);
export const cantidadDe = m => Math.max(1, Number(m?.cantidad) || 1);

// Reparto de un mueble entre entregas: [{ entrega_id, cantidad }] (solo partes con cantidad)
export function repartoDe(m) {
  if (Array.isArray(m?.reparto)) return m.reparto.filter(r => r?.entrega_id && Number(r.cantidad) > 0).map(r => ({ entrega_id: r.entrega_id, cantidad: Number(r.cantidad) }));
  return m?.entrega_id ? [{ entrega_id: m.entrega_id, cantidad: cantidadDe(m) }] : [];
}
// Cuántos van a una entrega y cuántos quedan sin asignar (validas: ids de entregas que existen; las borradas no cuentan)
export const cantidadPara = (m, entregaId) => repartoDe(m).filter(r => r.entrega_id === entregaId).reduce((n, r) => n + r.cantidad, 0);
export function sinAsignarDe(m, validas = null) {
  const asignado = repartoDe(m).filter(r => !validas || validas.has(r.entrega_id)).reduce((n, r) => n + r.cantidad, 0);
  return Math.max(0, cantidadDe(m) - asignado);
}
// Mueble con un reparto nuevo (se guarda siempre como reparto; entrega_id queda solo en los viejos sin tocar)
export function conReparto(m, reparto) {
  const limpio = reparto.filter(r => r.entrega_id && Number(r.cantidad) > 0).map(r => ({ entrega_id: r.entrega_id, cantidad: Math.floor(Number(r.cantidad)) }));
  const nuevo = { ...m, reparto: limpio };
  delete nuevo.entrega_id;
  return nuevo;
}
const entregasConMuebles = (t, entregas) => new Set(mueblesDeTanda(t).flatMap(m => repartoDe(m).map(r => r.entrega_id)).filter(id => entregas.some(e => e.id === id)));

// Entrega con la que va una tanda (su fecha, sus avisos de materiales y su riesgo): la más próxima sin
// entregar entre las entregas que tienen muebles de la tanda; si no tiene muebles asignados, la próxima de la obra.
export function entregaDeTanda(t, entregas = []) {
  const asignadas = entregasConMuebles(t, entregas);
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
  const asignadas = entregasConMuebles(t, entregas);
  return entregas.some(e => e.proyecto_id === t.obra_id && e.estado === "terminado" && (!asignadas.size || asignadas.has(e.id)));
}

// Muebles que van en una entrega: los cargados en la entrega y su parte de los de las tandas
// (total: cuántos hay en la tanda, para mostrar "3 de 5")
export function mueblesDeEntrega(e, tandas = []) {
  const propios = (e.muebles || []).map(m => typeof m === "string" ? { nombre: m, cantidad: 1 } : m);
  const deTandas = tandasDeObra(tandas, e.proyecto_id).flatMap(t => mueblesDeTanda(t)
    .map(m => ({ m, cant: cantidadPara(m, e.id) })).filter(x => x.cant > 0)
    .map(({ m, cant }) => ({ ...m, cantidad: cant, total: cantidadDe(m), tanda: t.tanda, tandaId: t.id })));
  return [...propios, ...deTandas];
}
