// Conexión con Supabase (sesión, tablas y archivos) y funciones del servidor
import { createClient } from "@supabase/supabase-js";
import { avisar } from "./avisos.js";
import { uid } from "./formato.js";
import { extArchivo } from "./materiales.js";
import { mkStations } from "./produccion.js";
import { TANDA_INICIAL } from "./tandas.js";

// ─── SUPABASE CONFIG ──────────────────────────────────────────────────────────
// MaderoGest Supabase (Entregas)
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || "";
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_KEY || "";

// Supabase Auth: la sesión (token) se guarda y se renueva sola. Todas las consultas
// viajan con el token del usuario logueado; sin sesión la base no devuelve nada.
export const supabase = createClient(SUPABASE_URL.trim(), SUPABASE_KEY.trim());
let accessToken = null;
supabase.auth.onAuthStateChange((_evento, session) => { accessToken = session?.access_token || null; });
function authHeader() { return `Bearer ${accessToken || SUPABASE_KEY}`; }

// Llamadas a las funciones del servidor (/api/*) con la sesión del usuario
export async function apiFetch(path, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: { "Authorization": authHeader(), ...(options.body ? { "Content-Type": "application/json" } : {}), ...options.headers },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
}

// Single DB — all avance_obras data now lives in MaderoGest's Supabase
// You need to create the table "avance_obras" in your Supabase with:
// id (uuid, default gen_random_uuid()), name (text), client (text), start_date (date),
// due_date (date), description (text), stations (jsonb), history (jsonb),
// clarifications (jsonb), created_at (timestamptz, default now())

// La base devuelve los errores como JSON ({"message": ...}); se muestra el mensaje, y uno claro si venció la sesión
function mensajeDeError(texto, status) {
  if (status === 401) return "Tu sesión venció. Recargá la página para volver a ingresar.";
  try { const j = JSON.parse(texto); return j.message || j.error_description || j.error || texto; } catch { return texto || `Error ${status}`; }
}

// ─── SUPABASE FETCH (MaderoGest) ──────────────────────────────────────────────
export async function sbFetch(path, options = {}) {
  const separator = path.includes("?") ? "&" : "?";
  const url = `${SUPABASE_URL}/rest/v1/${path}${separator}apikey=${SUPABASE_KEY}`;
  const isWrite = options.method && options.method !== "GET";
  const res = await fetch(url, {
    method: options.method || "GET",
    headers: {
      "apikey": SUPABASE_KEY,
      "Authorization": authHeader(),
      ...(isWrite ? { "Content-Type": "application/json" } : {}),
      "Prefer": "return=representation",
      ...options.headers,
    },
    ...(options.body ? { body: options.body } : {}),
  });
  if (!res.ok) throw new Error(mensajeDeError(await res.text(), res.status));
  const text = await res.text();
  return text ? JSON.parse(text) : [];
}

// ─── AVANCE API (same Supabase, table: avance_obras) ──────────────────────────
// Solo lo necesario para calcular el riesgo de las entregas
export async function getProduccionResumen() { return sbFetch("avance_obras?select=id,obra_id,name,stations,tanda,muebles"); }
export async function getAixaObras() { return sbFetch("avance_obras?select=*&order=created_at.desc"); }
export async function insertAixaObra(obra) { return sbFetch("avance_obras", { method: "POST", body: JSON.stringify(obra) }); }
export async function deleteAixaObraApi(id) { return sbFetch(`avance_obras?id=eq.${id}`, { method: "DELETE" }); }

// Trae la fila tal como está ahora en la base, le aplica el cambio y la guarda. Las listas
// (estaciones, historial, ítems, adicionales) se arman así sobre lo último guardado y no
// sobre lo que la pantalla cargó al abrirse, para no pisar lo que guardó otra persona.
export async function modificarFila(tabla, id, cambio) {
  const [actual] = await sbFetch(`${tabla}?id=eq.${id}&select=*`);
  if (!actual) throw new Error("El registro ya no existe. Recargá la página.");
  const datos = cambio(JSON.parse(JSON.stringify(actual)));
  if (!datos) return actual;
  const [guardada] = await sbFetch(`${tabla}?id=eq.${id}`, { method: "PATCH", body: JSON.stringify(datos) });
  return guardada;
}
// Users for avance also come from the same "usuarios" table
export async function getAixaUsers() { return getUsuarios(); }

// ═══════════════════════════════════════════════════════════════════════════════
// ENTREGAS MODULE (MaderoGest)
// ═══════════════════════════════════════════════════════════════════════════════

// ─── OBRAS API ────────────────────────────────────────────────────────────────
export async function getObras() { return sbFetch("obras?order=fecha.asc", { method: "GET" }); }
export async function upsertObra(obra) {
  return sbFetch("obras", { method: "POST", headers: { "Prefer": "resolution=merge-duplicates,return=representation" }, body: JSON.stringify(obra) });
}
async function deleteObra(id) { return sbFetch(`obras?id=eq.${id}`, { method: "DELETE" }); }
export async function patchEntregas(filtro, data) { return sbFetch(`obras?${filtro}`, { method: "PATCH", body: JSON.stringify(data) }); }

// ─── OBRAS (tabla proyectos): agrupan una o varias entregas (tabla obras) ─────
export async function getProyectos() { return sbFetch("proyectos?select=*&order=creado_en.desc"); }
export async function upsertProyecto(p) {
  return sbFetch("proyectos", { method: "POST", headers: { "Prefer": "resolution=merge-duplicates,return=representation" }, body: JSON.stringify(p) });
}
export async function patchProyecto(id, data) { return sbFetch(`proyectos?id=eq.${id}`, { method: "PATCH", body: JSON.stringify(data) }); }
async function deleteProyecto(id) { return sbFetch(`proyectos?id=eq.${id}`, { method: "DELETE" }); }

export function nombreEntrega(proyecto, etiqueta) { return etiqueta?.trim() ? `${proyecto.nombre} - ${etiqueta.trim()}` : proyecto.nombre; }

// Qué entregas están activas y cuáles archivadas: lo que pertenece a una entrega archivada
// no se muestra en ninguna pestaña; lo que no tiene entrega se muestra como "sin vincular".
export function vinculoEntregas(entregas = []) {
  return {
    activas: entregas.filter(e => !e.archivada),
    archivadas: new Set(entregas.filter(e => e.archivada).map(e => e.id)),
    existentes: new Set(entregas.map(e => e.id)),
  };
}

// Si la obra se produce por tandas (obras nuevas): sus entregas no tienen tarjeta propia en Producción ni lista en Materiales
export async function obraPorTandas(proyectoId) {
  if (!proyectoId) return false;
  return ((await sbFetch(`avance_obras?obra_id=eq.${encodeURIComponent(proyectoId)}&tanda=not.is.null&select=id&limit=1`)) || []).length > 0;
}

// Tanda de producción nueva de una obra, con su lista en Materiales
export async function crearTanda(proyecto, nombre, sesion = null) {
  const tanda = nombre.trim();
  const [t] = await insertAixaObra({ obra_id: proyecto.id, tanda, name: proyecto.nombre, client: proyecto.lugar || "", start_date: null, due_date: null, description: "", stations: mkStations(), muebles: [],
    history: sesion ? [{ user: sesion.nombre, role: sesion.rol, action: `Tanda creada: "${tanda}"`, time: new Date().toISOString() }] : [], clarifications: [] });
  try { await insertMaterial({ obra_id: t.id, obra_nombre: `${proyecto.nombre} · ${tanda}`, obra_lugar: proyecto.lugar || "", items: [], notas: "" }); }
  catch (err) { console.error("Error creando la lista de materiales de la tanda:", err); }
  return t;
}
// Borra una tanda con su lista de materiales (y los archivos de esos materiales)
export async function eliminarTanda(id) {
  await eliminarListasMateriales(id);
  await deleteAixaObraApi(id);
}

// Registros que acompañan a cada entrega nueva en Materiales y Avance de Producción.
// En las obras por tandas la entrega solo existe en Entregas (y en Avance de Obra, que se carga a mano).
export async function crearRegistrosEntrega(e) {
  try { if (await obraPorTandas(e.proyecto_id)) return; }
  catch (err) { console.error("No se pudo ver si la obra va por tandas:", err); }
  try { await insertMaterial({ obra_id: e.id, obra_nombre: e.nombre, obra_lugar: e.lugar, items: [], notas: "" }); }
  catch (err) { console.error("Error creando la lista de materiales de la entrega:", err); }
  try { await insertAixaObra({ obra_id: e.id, name: e.nombre, client: e.lugar, start_date: null, due_date: e.fecha || null, description: e.notas || "", stations: mkStations(), history: [], clarifications: [] }); }
  catch (err) { console.error("Error creando la entrega en Avance de Producción:", err); avisar("La entrega se guardó, pero no se pudo crear en Avance de Producción.", { tipo: "error" }); }
}

// Copia nombre, dirección y fecha de la entrega a las otras pestañas
export async function sincronizarEntrega(e) {
  const patch = (tabla, datos) => sbFetch(`${tabla}?obra_id=eq.${e.id}`, { method: "PATCH", body: JSON.stringify(datos) });
  const r = await Promise.allSettled([
    patch("materiales", { obra_nombre: e.nombre, obra_lugar: e.lugar }),
    patch("avance_obras", { name: e.nombre, client: e.lugar, due_date: e.fecha || null }),
    patch("obras_avance", { nombre: e.nombre, direccion: e.lugar, fecha_entrega: e.fecha || null }),
  ]);
  r.filter(x => x.status === "rejected").forEach(x => console.error("Error sincronizando la entrega:", x.reason));
}

// Cambia el nombre (y la dirección, si se pasa) de una obra en todos lados: la obra, sus entregas,
// las otras pestañas y las obras aceptadas vinculadas. Es el único lugar donde se renombra una obra.
export async function renombrarObra(proyectoId, { nombre, lugar, orden_trabajo }) {
  const [p] = await sbFetch(`proyectos?id=eq.${proyectoId}&select=*`);
  if (!p) throw new Error("La obra ya no existe. Recargá la página.");
  const datos = { nombre: nombre.trim(), ...(lugar !== undefined ? { lugar: lugar.trim() } : {}), ...(orden_trabajo !== undefined && (orden_trabajo.trim() || p.orden_trabajo) ? { orden_trabajo: orden_trabajo.trim() || null } : {}) };
  await patchProyecto(proyectoId, datos);
  const obra = { ...p, ...datos };
  for (const e of (await sbFetch(`obras?proyecto_id=eq.${proyectoId}&select=*`)) || []) {
    const upd = { ...e, nombre: nombreEntrega(obra, e.etiqueta), lugar: obra.lugar };
    await patchEntregas(`id=eq.${e.id}`, { nombre: upd.nombre, lugar: upd.lugar });
    await sincronizarEntrega(upd);
  }
  await sbFetch(`obras_aceptadas?proyecto_id=eq.${proyectoId}`, { method: "PATCH", body: JSON.stringify({ nombre: obra.nombre, updated_at: new Date().toISOString() }) });
  // Materiales generales de la obra y tandas de producción (con sus listas de materiales)
  await sbFetch(`materiales?obra_id=eq.${proyectoId}`, { method: "PATCH", body: JSON.stringify({ obra_nombre: obra.nombre, obra_lugar: obra.lugar }) });
  for (const t of (await sbFetch(`avance_obras?obra_id=eq.${proyectoId}&tanda=not.is.null&select=id,tanda`)) || []) {
    await sbFetch(`avance_obras?id=eq.${t.id}`, { method: "PATCH", body: JSON.stringify({ name: obra.nombre, client: obra.lugar }) });
    await sbFetch(`materiales?obra_id=eq.${t.id}`, { method: "PATCH", body: JSON.stringify({ obra_nombre: `${obra.nombre} · ${t.tanda}`, obra_lugar: obra.lugar }) });
  }
  return obra;
}

// Crea una obra con su primera entrega (y los registros de las otras pestañas)
export async function crearObraConEntrega({ nombre, lugar, orden_trabajo, entrega, sesion }) {
  const ahora = new Date().toISOString();
  const proyecto = { id: uid(), nombre: nombre.trim(), lugar: (lugar || "").trim(), ...(orden_trabajo?.trim() ? { orden_trabajo: orden_trabajo.trim() } : {}), creado_por: sesion.id, creado_en: ahora, archivada: false };
  await upsertProyecto(proyecto);
  const etiqueta = entrega.etiqueta?.trim() || null;
  const e = {
    id: uid(), proyecto_id: proyecto.id, etiqueta, nombre: nombreEntrega(proyecto, etiqueta), lugar: proyecto.lugar,
    fecha: entrega.fecha || null, fecha_inicio: entrega.fecha_inicio || null, estado: entrega.estado || "pendiente",
    muebles: entrega.muebles || [], notas: entrega.notas || "", archivada: false,
    creado_por: sesion.id, creado_en: ahora, editado_por: null, editado_en: null,
  };
  await upsertObra(e);
  await agregarHistorial({ obra_id: e.id, obra_nombre: e.nombre, usuario_id: sesion.id, usuario_nombre: sesion.nombre, accion: "creó", detalle: "Obra creada" });
  // Las obras nuevas se producen por tandas: arranca con una, "Obra completa" (se renombra o se agregan más en Producción)
  try { await crearTanda(proyecto, TANDA_INICIAL, sesion); }
  catch (err) { console.error("Error creando la tanda de producción:", err); avisar("La obra se guardó, pero no se pudo crear en Avance de Producción.", { tipo: "error" }); }
  return { proyecto, entrega: e };
}

// Borra todos los archivos de una carpeta del bucket
export async function borrarCarpetaStorage(prefijo) {
  const r = await fetch(`${SUPABASE_URL}/storage/v1/object/list/${AVANCE_BUCKET}`, {
    method: "POST", headers: { Authorization: authHeader(), apikey: SUPABASE_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ prefix: prefijo, limit: 1000 }),
  });
  if (!r.ok) return;
  const archivos = (await r.json()).filter(f => f.id).map(f => `${prefijo}/${f.name}`);
  if (!archivos.length) return;
  await fetch(`${SUPABASE_URL}/storage/v1/object/${AVANCE_BUCKET}`, {
    method: "DELETE", headers: { Authorization: authHeader(), apikey: SUPABASE_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ prefixes: archivos }),
  });
}
async function borrarArchivos(lista) {
  for (const f of (lista || [])) { if (f.path) { try { await deleteFileAvance(f.path); } catch { /* si el archivo ya no existe se sigue igual */ } } }
}

// Eliminación definitiva de una entrega y de todo lo suyo en las otras pestañas (fotos y archivos incluidos)
export async function eliminarEntregaDefinitiva(id) {
  for (const a of (await sbFetch(`obras_avance?obra_id=eq.${id}&select=id`)) || []) {
    for (const d of (await getDiasAvance(a.id)) || []) await borrarArchivos(d.archivos);
    await sbFetch(`avance_dias?obra_id=eq.${a.id}`, { method: "DELETE" });
    for (const inf of (await sbFetch(`informes_finales?obra_id=eq.${a.id}`)) || []) await borrarArchivos(inf.archivos);
    await sbFetch(`informes_finales?obra_id=eq.${a.id}`, { method: "DELETE" });
    for (const f of (await sbFetch(`fichas_tecnicas?obra_id=eq.${a.id}`).catch(() => [])) || []) await borrarArchivos([...(f.archivos || []), f.firma?.imagen, f.pdf].filter(Boolean));
    await sbFetch(`fichas_tecnicas?obra_id=eq.${a.id}`, { method: "DELETE" }).catch(() => {});
    await deleteObraAvanceById(a.id);
  }
  await eliminarListasMateriales(id);
  // Fichas de colocación de la entrega, con sus fotos y videos
  for (const d of (await sbFetch(`colocacion_dias?obra_id=eq.${encodeURIComponent(id)}`).catch(() => [])) || []) await borrarArchivos([...(d.archivos || []), d.firma?.imagen].filter(Boolean));
  await sbFetch(`colocacion_dias?obra_id=eq.${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => {});
  await sbFetch(`cobros?obra_id=eq.${id}`, { method: "DELETE" });
  await sbFetch(`avance_obras?obra_id=eq.${id}`, { method: "DELETE" });
  await sbFetch(`agregados?obra_id=eq.${id}`, { method: "DELETE" });
  await deleteObra(id);
}

// Borra las listas de materiales con ese obra_id (de una entrega, o la general de una obra) y sus archivos.
// Se borran los archivos de sus materiales y no la carpeta entera: un material que se pasó a otra
// lista de la obra conserva sus archivos en la carpeta de la lista donde se cargó.
export async function eliminarListasMateriales(obraId) {
  for (const m of (await sbFetch(`materiales?obra_id=eq.${obraId}&select=id,items`)) || []) {
    await borrarCarpetaStorage(`materiales-import/${m.id}`);
    for (const it of m.items || []) await borrarArchivos(it.archivos);
  }
  await sbFetch(`materiales?obra_id=eq.${obraId}`, { method: "DELETE" });
}

// Eliminación definitiva de una obra: sus entregas, sus materiales generales, sus obras aceptadas vinculadas y la obra
export async function eliminarObraDefinitiva(proyectoId, entregaIds) {
  for (const id of entregaIds) await eliminarEntregaDefinitiva(id);
  await eliminarListasMateriales(proyectoId);
  for (const t of (await sbFetch(`avance_obras?obra_id=eq.${proyectoId}&select=id`)) || []) await eliminarTanda(t.id);
  for (const a of (await sbFetch(`obras_aceptadas?proyecto_id=eq.${proyectoId}`)) || []) {
    await borrarArchivos(a.archivos);
    await deleteObraAceptadaById(a.id);
  }
  await deleteProyecto(proyectoId);
}

export async function getUsuarios() { return sbFetch("usuarios?select=id,nombre,email,rol&order=nombre.asc", { method: "GET" }); }
// Altas y bajas pasan por el servidor: crean/borran también el usuario de Supabase Auth
export async function crearUsuario(usuario) { return apiFetch("/api/usuarios", { method: "POST", body: JSON.stringify(usuario) }); }
export async function deleteUsuario(id) { return apiFetch(`/api/usuarios?id=${encodeURIComponent(id)}`, { method: "DELETE" }); }

export async function agregarHistorial(entrada) { return sbFetch("historial", { method: "POST", body: JSON.stringify(entrada) }); }

export async function getAgregados(obraId) { return sbFetch(`agregados?obra_id=eq.${obraId}&order=fecha.desc`, { method: "GET" }); }
export async function insertAgregado(agregado) {
  return sbFetch("agregados", { method: "POST", headers: { "Prefer": "return=representation" }, body: JSON.stringify(agregado) });
}


// ─── MATERIALES API ───────────────────────────────────────────────────────────
// You need to create the table "materiales" in your Supabase with:
// id (uuid, default gen_random_uuid()), obra_id (text not null), obra_nombre (text),
// obra_lugar (text), items (jsonb default '[]'::jsonb), notas (text),
// created_at (timestamptz default now()), updated_at (timestamptz default now())
export async function getMateriales() { return sbFetch("materiales?select=*&order=created_at.desc"); }
export async function insertMaterial(m) { return sbFetch("materiales", { method: "POST", body: JSON.stringify(m) }); }
export async function deleteMaterialById(id) { return sbFetch(`materiales?id=eq.${id}`, { method: "DELETE" }); }

// ─── AVANCE DE OBRA API (tabla: obras_avance + avance_dias) ───────────────────
const AVANCE_BUCKET = "avance-obra-fotos";
export async function getObrasAvance() { return sbFetch("obras_avance?select=*&order=created_at.desc"); }
export async function insertObraAvance(obra) { return sbFetch("obras_avance", { method: "POST", body: JSON.stringify(obra) }); }
export async function updateObraAvance(id, data) { return sbFetch(`obras_avance?id=eq.${id}`, { method: "PATCH", body: JSON.stringify(data) }); }
export async function deleteObraAvanceById(id) { return sbFetch(`obras_avance?id=eq.${id}`, { method: "DELETE" }); }
export async function getDiasAvance(obraId) { return sbFetch(`avance_dias?obra_id=eq.${obraId}&order=fecha.asc,created_at.asc`); }
export async function insertDiaAvance(dia) { return sbFetch("avance_dias", { method: "POST", body: JSON.stringify(dia) }); }
export async function updateDiaAvance(id, data) { return sbFetch(`avance_dias?id=eq.${id}`, { method: "PATCH", body: JSON.stringify(data) }); }
export async function deleteDiaAvanceById(id) { return sbFetch(`avance_dias?id=eq.${id}`, { method: "DELETE" }); }

// ─── INFORMES FINALES API ─────────────────────────────────────────────────────
export async function getInformesFinalesObraIds() {
  return (await sbFetch("informes_finales?select=obra_id,firmado_en")) || [];
}
export async function getInformeFinal(obraId) {
  const r = await sbFetch(`informes_finales?obra_id=eq.${obraId}&limit=1`);
  return r?.[0] || null;
}
export async function upsertInformeFinal(obraId, datos, archivos, existingId, pendientes = []) {
  if (existingId) {
    return sbFetch(`informes_finales?id=eq.${existingId}`, {
      method: "PATCH",
      body: JSON.stringify({ datos, archivos, pendientes, updated_at: new Date().toISOString() })
    });
  }
  return sbFetch("informes_finales", {
    method: "POST",
    body: JSON.stringify({ obra_id: obraId, datos, archivos, pendientes })
  });
}
// Un informe firmado solo acepta cambios en los pendientes (marcarlos resueltos); lo controla la base (supabase/10)
export async function guardarPendientesInforme(id, pendientes) {
  return sbFetch(`informes_finales?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ pendientes, updated_at: new Date().toISOString() }) });
}
export async function firmarInformeFinal(id, firma, pdf) {
  return sbFetch(`informes_finales?id=eq.${id}&firmado_en=is.null`, { method: "PATCH", body: JSON.stringify({ firma, pdf, firmado_en: firma.fecha, updated_at: new Date().toISOString() }) });
}
// Solo admin (la base lo rechaza a los demás). Los archivos de la firma anterior se borran.
export async function reabrirInformeFinal(informe) {
  await sbFetch(`informes_finales?id=eq.${informe.id}`, { method: "PATCH", body: JSON.stringify({ firma: null, pdf: null, firmado_en: null, updated_at: new Date().toISOString() }) });
  for (const p of [informe.firma?.imagen?.path, informe.pdf?.path].filter(Boolean)) await deleteFileAvance(p).catch(() => {});
}

// ─── FICHAS TÉCNICAS DE MOBILIARIO (tabla: fichas_tecnicas, ver supabase/11) ──
// Resumen para las tarjetas de Avance de Obra
export async function getFichasResumen() {
  return (await sbFetch("fichas_tecnicas?select=obra_id,numero,revision,firmado_en")) || [];
}
export async function getFichasObra(obraId) {
  return (await sbFetch(`fichas_tecnicas?obra_id=eq.${obraId}&order=numero.asc,revision.desc`)) || [];
}
export async function getFicha(id) {
  return (await sbFetch(`fichas_tecnicas?id=eq.${id}&limit=1`))?.[0] || null;
}
// Marcas y colores ya usados en otras fichas (para sugerirlos al escribir)
export async function getFichasDatos() {
  return (await sbFetch("fichas_tecnicas?select=datos&order=updated_at.desc&limit=200")) || [];
}
export async function crearFicha(fila) {
  return (await sbFetch("fichas_tecnicas", { method: "POST", body: JSON.stringify(fila) }))?.[0] || null;
}
export async function guardarFicha(id, datos, archivos) {
  return (await sbFetch(`fichas_tecnicas?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ datos, archivos, updated_at: new Date().toISOString() }) }))?.[0] || null;
}
export async function firmarFicha(id, firma, pdf) {
  return sbFetch(`fichas_tecnicas?id=eq.${id}&firmado_en=is.null`, { method: "PATCH", body: JSON.stringify({ firma, pdf, firmado_en: firma.fecha, updated_at: new Date().toISOString() }) });
}
// Las versiones y las copias comparten fotos: un archivo se borra solo si ninguna otra ficha de la obra lo usa
export async function borrarArchivosFichaSinUso(obraId, paths, exceptoId) {
  if (!paths.length) return;
  const otras = (await sbFetch(`fichas_tecnicas?obra_id=eq.${obraId}&select=id,archivos,firma,pdf`)) || [];
  const usados = new Set(otras.filter(f => f.id !== exceptoId).flatMap(f => [...(f.archivos || []).map(a => a.path), f.firma?.imagen?.path, f.pdf?.path]).filter(Boolean));
  for (const p of paths) if (!usados.has(p)) await deleteFileAvance(p).catch(() => {});
}
export async function borrarFicha(ficha) {
  await sbFetch(`fichas_tecnicas?id=eq.${ficha.id}`, { method: "DELETE" });
  await borrarArchivosFichaSinUso(ficha.obra_id, [...(ficha.archivos || []).map(a => a.path), ficha.firma?.imagen?.path, ficha.pdf?.path].filter(Boolean), ficha.id);
}

// ─── MANTENIMIENTO PLANTA API (tabla: mantenimiento, ver supabase/05-mantenimiento.sql) ──
// Solo lo necesario para el número rojo de la pestaña (tareas sin hacer)
export async function getMantenimientoPendientes() { return sbFetch("mantenimiento?select=id,realizada,fecha_solicitud&realizada=eq.false"); }
export async function getMantenimiento() { return sbFetch("mantenimiento?select=*&order=fecha_solicitud.asc,creado_en.asc"); }
export async function insertMantenimiento(t) { return sbFetch("mantenimiento", { method: "POST", body: JSON.stringify(t) }); }
export async function updateMantenimiento(id, data) { return sbFetch(`mantenimiento?id=eq.${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ ...data, editado_en: new Date().toISOString() }) }); }
export async function deleteMantenimiento(id) { return sbFetch(`mantenimiento?id=eq.${encodeURIComponent(id)}`, { method: "DELETE" }); }

// ─── OBRAS ACEPTADAS API (tabla: obras_aceptadas) ─────────────────────────────
// You need to create the table "obras_aceptadas" in your Supabase with:
// id (uuid, default gen_random_uuid()), nombre (text not null), direccion (text),
// cliente (text), fecha_aceptacion (date), fecha_entrega_aprox (date), descripcion (text),
// archivos (jsonb default '[]'::jsonb), creado_por (text), creado_por_nombre (text),
// created_at (timestamptz default now()), updated_at (timestamptz default now())
export async function getObrasAceptadas() { return sbFetch("obras_aceptadas?select=*&order=fecha_aceptacion.desc.nullslast,created_at.desc"); }
export async function insertObraAceptada(obra) { return sbFetch("obras_aceptadas", { method: "POST", body: JSON.stringify(obra) }); }
export async function updateObraAceptada(id, data) { return sbFetch(`obras_aceptadas?id=eq.${id}`, { method: "PATCH", body: JSON.stringify(data) }); }
export async function deleteObraAceptadaById(id) { return sbFetch(`obras_aceptadas?id=eq.${id}`, { method: "DELETE" }); }
export async function uploadFileObraAceptada(original, obraId) {
  const file = await comprimirImagen(original);
  const ext = file.name.split(".").pop().toLowerCase();
  const path = `aceptadas/${obraId}/${Date.now()}_${Math.random().toString(36).slice(2, 6)}.${ext}`;
  const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${AVANCE_BUCKET}/${path}`, {
    method: "POST",
    headers: { Authorization: authHeader(), apikey: SUPABASE_KEY, "Content-Type": file.type, "x-upsert": "true" },
    body: file,
  });
  if (!res.ok) { const t = await res.text(); throw new Error(t); }
  return { url: `${SUPABASE_URL}/storage/v1/object/public/${AVANCE_BUCKET}/${path}`, path, name: file.name, type: file.type, size: file.size };
}

// Las fotos del celular (3-8 MB) se achican antes de subirlas: lado mayor 2560 px, JPG calidad 0.82.
// Si algo falla o no achica, se sube el archivo original.
const LADO_MAX_FOTO = 2560;
async function comprimirImagen(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 400 * 1024) return file;
  try {
    const img = await createImageBitmap(file, { imageOrientation: "from-image" });
    const escala = Math.min(1, LADO_MAX_FOTO / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * escala);
    canvas.height = Math.round(img.height * escala);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff"; // las partes transparentes de un PNG quedan blancas, no negras
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    img.close?.();
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", 0.82));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch (e) {
    console.warn("No se pudo comprimir la foto, se sube como está:", e);
    return file;
  }
}

// Sube un archivo (las fotos se achican antes) a una carpeta del bucket y devuelve { url, path, name, type, size }
export async function subirArchivo(original, carpeta) {
  const file = await comprimirImagen(original);
  const path = `${carpeta}/${Date.now()}_${Math.random().toString(36).slice(2, 6)}.${extArchivo(file.name) || "bin"}`;
  const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${AVANCE_BUCKET}/${path}`, {
    method: "POST",
    headers: { Authorization: authHeader(), apikey: SUPABASE_KEY, "Content-Type": file.type || "application/octet-stream", "x-upsert": "true" },
    body: file,
  });
  if (!res.ok) throw new Error(mensajeDeError(await res.text(), res.status));
  return { url: `${SUPABASE_URL}/storage/v1/object/public/${AVANCE_BUCKET}/${path}`, path, name: file.name, type: file.type, size: file.size };
}

export async function uploadFileAvance(original, obraId) {
  const file = await comprimirImagen(original);
  const ext = file.name.split('.').pop().toLowerCase();
  const path = `${obraId}/${Date.now()}_${Math.random().toString(36).slice(2,6)}.${ext}`;
  const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${AVANCE_BUCKET}/${path}`, {
    method: 'POST',
    headers: { 'Authorization': authHeader(), 'apikey': SUPABASE_KEY, 'Content-Type': file.type, 'x-upsert': 'true' },
    body: file
  });
  if (!res.ok) { const t = await res.text(); throw new Error(t); }
  return { url: `${SUPABASE_URL}/storage/v1/object/public/${AVANCE_BUCKET}/${path}`, path, name: file.name };
}

export async function deleteFileAvance(filePath) {
  await fetch(`${SUPABASE_URL}/storage/v1/object/${AVANCE_BUCKET}/${filePath}`, {
    method: 'DELETE',
    headers: { 'Authorization': authHeader(), 'apikey': SUPABASE_KEY }
  });
}

// ─── COLOCACIÓN (fichas diarias de los colocadores, por entrega) ──────────────
export async function getColocacionResumen() { return sbFetch("colocacion_dias?select=obra_id,fecha"); }
export async function getColocacionDias(entregaId) { return sbFetch(`colocacion_dias?obra_id=eq.${encodeURIComponent(entregaId)}&order=fecha.desc,created_at.desc`); }
export async function insertColocacionDia(dia) { return sbFetch("colocacion_dias", { method: "POST", body: JSON.stringify(dia) }); }
export async function updateColocacionDia(id, data) { return sbFetch(`colocacion_dias?id=eq.${id}`, { method: "PATCH", body: JSON.stringify({ ...data, editado_en: new Date().toISOString() }) }); }
export async function deleteColocacionDia(dia) {
  await borrarArchivos([...(dia.archivos || []), dia.firma?.imagen].filter(Boolean));
  await sbFetch(`colocacion_dias?id=eq.${dia.id}`, { method: "DELETE" });
}
// Quita la firma para poder corregir la ficha. Solo admin (la base lo rechaza a los demás, supabase/16)
export async function reabrirColocacionDia(dia) {
  await updateColocacionDia(dia.id, { firma: null });
  if (dia.firma?.imagen?.path) await deleteFileAvance(dia.firma.imagen.path).catch(() => {});
}
// Tope por archivo del almacenamiento de Supabase (plan gratuito: 50 MB)
export const MAX_MB_ARCHIVO = 50;
// Sube una foto (achicada antes) o un video a colocacion/<entrega>/ mostrando el avance (0 a 1)
export async function subirArchivoColocacion(original, entregaId, onAvance = () => {}) {
  const file = await comprimirImagen(original);
  if (file.size > MAX_MB_ARCHIVO * 1024 * 1024) throw new Error(`pesa ${Math.round(file.size / 1048576)} MB y el máximo es ${MAX_MB_ARCHIVO} MB. Grabá un video más corto o en menor calidad.`);
  const path = `colocacion/${entregaId}/${Date.now()}_${Math.random().toString(36).slice(2, 6)}.${extArchivo(file.name) || (file.type.startsWith("video/") ? "mp4" : "jpg")}`;
  await new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${SUPABASE_URL}/storage/v1/object/${AVANCE_BUCKET}/${path}`);
    xhr.setRequestHeader("Authorization", authHeader());
    xhr.setRequestHeader("apikey", SUPABASE_KEY);
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    xhr.upload.onprogress = e => { if (e.lengthComputable) onAvance(e.loaded / e.total); };
    xhr.onload = () => xhr.status < 300 ? resolve() : reject(new Error(mensajeDeError(xhr.responseText, xhr.status)));
    xhr.onerror = () => reject(new Error("se cortó la conexión. Probá de nuevo con mejor señal."));
    xhr.send(file);
  });
  return { url: `${SUPABASE_URL}/storage/v1/object/public/${AVANCE_BUCKET}/${path}`, path, name: file.name, type: file.type, size: file.size };
}

export async function imgToBase64(url) {
  try {
    const res = await fetch(url);
    const blob = await res.blob();
    return await new Promise(resolve => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch { return null; }
}

export function b64ToBlob(b64, type) {
  const byteStr = atob(b64.split(",")[1]);
  const arr = new Uint8Array(byteStr.length);
  for (let i = 0; i < byteStr.length; i++) arr[i] = byteStr.charCodeAt(i);
  return new Blob([arr], { type });
}

export async function uploadFileInforme(original, obraId) {
  const file = await comprimirImagen(original);
  const ext = file.name.split(".").pop().toLowerCase();
  const path = `informes/${obraId}/${Date.now()}_${Math.random().toString(36).slice(2, 6)}.${ext}`;
  const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${AVANCE_BUCKET}/${path}`, {
    method: "POST",
    headers: { Authorization: authHeader(), apikey: SUPABASE_KEY, "Content-Type": file.type, "x-upsert": "true" },
    body: file,
  });
  if (!res.ok) { const t = await res.text(); throw new Error(t); }
  return { url: `${SUPABASE_URL}/storage/v1/object/public/${AVANCE_BUCKET}/${path}`, path, name: file.name, type: file.type, size: file.size };
}

// Old separate API functions removed — now using unified functions above

// ─── SESSION ──────────────────────────────────────────────────────────────────
// Perfil del usuario logueado (tabla usuarios), a partir de la sesión de Supabase Auth
export async function perfilDeSesion(session) {
  if (!session) return null;
  accessToken = session.access_token;
  const u = session.user;
  const filas = await sbFetch(`usuarios?select=id,nombre,email,rol&auth_id=eq.${u.id}`);
  const p = filas?.[0];
  if (p) return p;
  // Respaldo por si la fila todavía no tiene auth_id
  return { id: u.app_metadata?.usuario_id || u.id, nombre: u.user_metadata?.nombre || u.email, email: u.email, rol: u.app_metadata?.rol || "operario" };
}
// Id de Supabase Auth del usuario logueado (el que la base guarda como autor de lo que carga)
export async function authUid() { const { data } = await supabase.auth.getSession(); return data.session?.user?.id || null; }
export async function getSesion() {
  const { data } = await supabase.auth.getSession();
  return perfilDeSesion(data.session);
}
export async function cerrarSesion() { await supabase.auth.signOut(); accessToken = null; localStorage.removeItem("mg_sesion"); }


// ═══════════════════════════════════════════════════════════════════════════════
// ENTREGAS MODULE (MaderoGest) — Simplified inline component
// ═══════════════════════════════════════════════════════════════════════════════
// Último aviso por mail de un tipo ("entregas" o "materiales"), o null
export async function getUltimoAviso(tipo) {
  const r = await sbFetch(`avisos_enviados?tipo=eq.${tipo}&order=enviado_en.desc&limit=1`);
  return r?.[0] || null;
}
// Manda ahora el aviso por email ("entregas" o "materiales") que también sale automáticamente
export async function enviarAvisoAhora(tipo) {
  try {
    const r = await apiFetch(`/api/alertas-diarias?tipo=${tipo}`);
    avisar(r.enviado ? `Aviso enviado a ${r.destinos} destinatario(s).` : (r.motivo || "No había nada para avisar."), { tipo: r.enviado ? "ok" : "info" });
    if (r.enviado) window.dispatchEvent(new CustomEvent("aviso-enviado", { detail: tipo }));
  } catch (e) { avisar(`No se pudo enviar: ${e.message}`, { tipo: "error" }); }
}

export async function uploadArchivoImportacion(file, listaId) {
  const path = `materiales-import/${listaId}/${Date.now()}_${Math.random().toString(36).slice(2, 6)}.${extArchivo(file.name)}`;
  const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${AVANCE_BUCKET}/${path}`, {
    method: "POST",
    headers: { Authorization: authHeader(), apikey: SUPABASE_KEY, "Content-Type": file.type || "application/octet-stream", "x-upsert": "true" },
    body: file,
  });
  if (!res.ok) throw new Error(await res.text());
  return path;
}

// ─── PAÑOL (StockScanner) ─────────────────────────────────────────────────────
// Inventario del pañol con reservado y disponible. { configurado, productos }
export async function getProductosPanol() { return apiFetch("/api/stock?accion=productos"); }
// Busca en el pañol los materiales "Falta pedir" de una lista (o solo item_ids) y reserva los que alcanzan
export async function contrastarConPanol(listaId, itemIds = null) {
  return apiFetch("/api/stock", { method: "POST", body: JSON.stringify({ accion: "contrastar", lista_id: listaId, ...(itemIds ? { item_ids: itemIds } : {}) }) });
}
// Pone al día las reservas del pañol (y descuenta lo entregado). Se agrupan los pedidos seguidos.
let timerPanol = null;
export function sincronizarPanol() {
  clearTimeout(timerPanol);
  timerPanol = setTimeout(() => {
    apiFetch("/api/stock", { method: "POST", body: JSON.stringify({ accion: "conciliar" }) })
      .catch(e => console.warn("No se pudo actualizar el pañol:", e.message));
  }, 1500);
}
