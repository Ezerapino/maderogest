// Entregas en riesgo: una sola regla para la app (Entregas, Producción, ficha) y el mail de avisos.
// Solo importa archivos sin imports, para poder usarla también desde las funciones del servidor (/api).
import { entregaDeTanda } from "./tandas.js";
//
// Una entrega está en riesgo si no está entregada, faltan DIAS_RIESGO días o menos (o ya venció) y:
//  - la producción va por debajo de PROD_MINIMA_RIESGO %, o
//  - hay materiales sin pedir o sin recibir.
export const DIAS_RIESGO = 7;
export const PROD_MINIMA_RIESGO = 50;

const plural = (n, s, p) => `${n} ${n === 1 ? s : p}`;

// dias: días hasta la entrega (negativo si venció). produccion: % (null si no tiene registro de producción).
export function evaluarRiesgo({ dias, estado, produccion, faltaPedir = 0, faltaRecibir = 0 }) {
  if (estado === "terminado" || dias == null || dias > DIAS_RIESGO) return null;
  const motivos = [];
  if (produccion != null && produccion < PROD_MINIMA_RIESGO) motivos.push(`producción al ${produccion}%`);
  if (faltaPedir) motivos.push(`${plural(faltaPedir, "material", "materiales")} sin pedir`);
  if (faltaRecibir) motivos.push(`${plural(faltaRecibir, "material", "materiales")} sin recibir`);
  if (!motivos.length) return null;
  const cuando = dias < 0 ? `vencida hace ${plural(-dias, "día", "días")}` : dias === 0 ? "se entrega hoy" : `faltan ${plural(dias, "día", "días")}`;
  return { dias, motivos, texto: `${cuando}: ${motivos.join(", ")}` };
}

// Porcentaje de producción a partir de las estaciones (igual que en la pestaña Producción)
export function porcentajeProduccion(stations) {
  const st = stations || [];
  return st.length ? Math.round(st.filter(s => s.status === "done").length / st.length * 100) : 0;
}

// Cuenta de materiales que faltan pedir / recibir de una lista
export function faltantesMateriales(items) {
  const it = items || [];
  return {
    faltaPedir: it.filter(i => !i.estado || i.estado === "pendiente" || i.estado === "pedir_compras").length,
    faltaRecibir: it.filter(i => i.estado === "pedido" || i.estado === "parcial").length,
  };
}

// Próxima entrega pendiente (sin entregar, no archivada, con fecha) de cada obra: { idObra → entrega }.
// Los materiales generales de una obra (lista de Materiales con obra_id = id de la obra) avisan y
// cuentan para el riesgo con esa entrega.
export function proximasPorObra(entregas = []) {
  const m = new Map();
  for (const e of entregas) {
    if (!e.proyecto_id || e.archivada || e.estado === "terminado" || !e.fecha) continue;
    const actual = m.get(e.proyecto_id);
    if (!actual || e.fecha < actual.fecha) m.set(e.proyecto_id, e);
  }
  return m;
}

// Lo que corresponde a una entrega, para el riesgo y los avisos:
//  - producción: su tarjeta de Avance de Producción (obras de antes) o el promedio de las tandas que van con
//    ella (obras por tandas: ver entregaDeTanda); null si no tiene nada en producción.
//  - materiales: los de su lista, los generales de la obra si es la próxima a entregar y los de las tandas que van con ella.
// produccion: filas de avance_obras con obra_id y stations (y tanda y muebles en las tandas).
export function datosDeEntrega(e, { entregas = [], produccion = [], materiales = [], proximas = proximasPorObra(entregas) } = {}) {
  const propia = produccion.find(p => !p.tanda && p.obra_id === e.id);
  const tandas = produccion.filter(t => t.tanda && t.obra_id === e.proyecto_id && entregaDeTanda(t, entregas)?.id === e.id);
  const pct = propia ? porcentajeProduccion(propia.stations)
    : tandas.length ? Math.round(tandas.reduce((s, t) => s + porcentajeProduccion(t.stations), 0) / tandas.length) : null;
  const lista = materiales.find(m => m.obra_id === e.id);
  const general = e.proyecto_id && proximas.get(e.proyecto_id)?.id === e.id ? materiales.find(m => m.obra_id === e.proyecto_id) : null;
  const deTandas = tandas.map(t => ({ t, lista: materiales.find(m => m.obra_id === t.id) })).filter(x => x.lista);
  const items = [
    ...(lista?.items || []),
    ...(general?.items || []).map(it => ({ ...it, general: true })),
    ...deTandas.flatMap(({ t, lista: l }) => (l.items || []).map(it => ({ ...it, tanda: t.tanda }))),
  ];
  return { produccion: pct, items, tieneLista: !!(lista || general || deTandas.length) };
}

// { idEntrega: riesgo } para un conjunto de entregas. diasHasta(fecha) lo pasa quien llama (la app y el servidor
// calculan "hoy" distinto: el servidor usa la hora de Argentina).
export function riesgosDeEntregas(entregas, produccion = [], materiales = [], diasHasta) {
  const r = {};
  const proximas = proximasPorObra(entregas);
  for (const e of entregas) {
    if (e.archivada || e.estado === "terminado" || !e.fecha) continue;
    const d = datosDeEntrega(e, { entregas, produccion, materiales, proximas });
    const riesgo = evaluarRiesgo({ dias: diasHasta(e.fecha), estado: e.estado, produccion: d.produccion, ...faltantesMateriales(d.items) });
    if (riesgo) r[e.id] = riesgo;
  }
  return r;
}
