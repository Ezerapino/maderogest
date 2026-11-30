// Vínculo con el pañol (StockScanner, otro proyecto de Supabase).
//  - Contraste: busca cada material en el inventario (tolera plurales y errores de tipeo) y,
//    si alcanza lo disponible (stock menos lo reservado para otras obras), lo deja "En stock"
//    con la reserva hecha.
//  - Conciliación: manda a StockScanner las reservas que corresponden según MaderoGest. Cuando una
//    entrega se marca entregada, lo reservado se descuenta del stock (movimiento de salida).
// Variables en Vercel: STOCK_SUPABASE_URL y STOCK_SUPABASE_SERVICE_KEY. Sin ellas, todo esto se saltea.
import { createClient } from "@supabase/supabase-js";

const STOCK_URL = (process.env.STOCK_SUPABASE_URL || "").trim();
const STOCK_KEY = (process.env.STOCK_SUPABASE_SERVICE_KEY || "").trim();

export const stockConfigurado = () => !!(STOCK_URL && STOCK_KEY);
export function stockClient() {
  return createClient(STOCK_URL, STOCK_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
}

// ─── Lectura del pañol ────────────────────────────────────────────────────────
// Productos visibles con lo reservado (reservas activas) y lo disponible.
// excluirLista: no cuenta las reservas de esa lista (para recontrastar sus propios materiales).
export async function leerPanol(st, excluirMaterialIds = new Set()) {
  const [{ data: productos, error: e1 }, { data: reservas, error: e2 }] = await Promise.all([
    st.from("productos").select("*"),
    st.from("reservas").select("material_id, codigo, cantidad, obra_nombre, estado").eq("estado", "activa"),
  ]);
  if (e1) throw new Error(`No se pudo leer el inventario del pañol: ${e1.message}`);
  if (e2) throw new Error(`No se pudieron leer las reservas del pañol (¿falta correr v6_reservas_maderogest.sql en StockScanner?): ${e2.message}`);
  const reservado = new Map();
  for (const r of reservas || []) {
    if (excluirMaterialIds.has(r.material_id)) continue;
    reservado.set(r.codigo, (reservado.get(r.codigo) || 0) + r.cantidad);
  }
  return (productos || []).filter(p => !p.oculto).map(p => {
    const res = reservado.get(p.codigo) || 0;
    return { codigo: p.codigo, nombre: p.nombre, marca: p.marca || "", categoria: p.categoria || "", unidad: p.unidad || "", stock: p.stock || 0, reservado: res, disponible: (p.stock || 0) - res };
  });
}

// ─── Comparación de nombres ───────────────────────────────────────────────────
const VACIAS = new Set(["de","del","la","el","las","los","para","con","sin","en","y","o","por","a","al","un","una","unos","unas","x","mm","cm","mts","mt","m","u","un","unid","unidad","unidades","tipo","color","marca"]);
export function normalizar(s) {
  return String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/(\d)[.,](\d)/g, "$1_$2").replace(/(\d)\s*(mm|cm|mts|mt|m)\b/g, "$1 ").replace(/[^a-z0-9_ñ]+/g, " ").trim();
}
// Singular aproximado: "bisagras" → "bisagra", "rieles" → "riel", "placas" → "placa"
function raiz(w) {
  if (/^\d/.test(w) || w.length <= 3) return w;
  if (/[^aeiou]es$/.test(w) && w.length > 5) return w.slice(0, -2);
  if (w.endsWith("s")) return w.slice(0, -1);
  return w;
}
export function palabras(s) {
  return normalizar(s).split(" ").filter(w => w && !VACIAS.has(w)).map(raiz);
}
function distancia(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const v = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = v[0]; v[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = v[j];
      v[j] = Math.min(v[j] + 1, v[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return v[b.length];
}
const esNumero = w => /^\d/.test(w);
// Dos palabras "son la misma": iguales, con un error de tipeo (dos si son largas) o una abreviatura de la otra
function parecidas(a, b) {
  if (a === b) return true;
  if (esNumero(a) || esNumero(b)) return false;
  const corta = Math.min(a.length, b.length);
  if (corta >= 4 && (a.startsWith(b) || b.startsWith(a))) return true;
  if (corta < 4) return false;
  return distancia(a, b) <= (corta >= 7 ? 2 : 1);
}

// Puntaje 0..1 entre un material y un producto del pañol
export function puntaje(material, producto) {
  const base = palabras(material.nombre);
  const extra = palabras([material.color, material.marca, material.espesor].filter(Boolean).join(" ")).filter(w => !base.includes(w));
  const prod = palabras(`${producto.nombre} ${producto.marca || ""}`);
  if (!base.length || !prod.length) return 0;
  // Medidas: si los dos tienen números y no coinciden (ej: melamina 18 vs 15), no es el mismo producto
  const numM = [...base, ...extra].filter(esNumero), numP = prod.filter(esNumero);
  if (numM.length && numP.length && !numM.some(n => numP.includes(n))) return 0;
  const usadas = new Set();
  let hitsBase = 0, hitsExtra = 0, hayPalabra = false;
  for (const w of base) {
    const j = prod.findIndex((p, k) => !usadas.has(k) && parecidas(w, p));
    if (j >= 0) { usadas.add(j); hitsBase++; if (!esNumero(w) && w.length >= 4) hayPalabra = true; }
  }
  if (!hayPalabra) return 0;
  for (const w of extra) {
    const j = prod.findIndex((p, k) => !usadas.has(k) && parecidas(w, p));
    if (j >= 0) { usadas.add(j); hitsExtra++; }
  }
  const cubreMaterial = hitsBase / base.length;
  const cubreProducto = usadas.size / prod.length;
  const bonus = extra.length ? 0.1 * (hitsExtra / extra.length) : 0;
  return Math.min(1, 0.55 * cubreMaterial + 0.45 * cubreProducto + bonus);
}

export const UMBRAL_SEGURO = 0.75;    // a partir de acá se toma solo
const UMBRAL_SUGERIR = 0.4;           // a partir de acá se ofrece como posible
const MARGEN = 0.12;                  // el segundo mejor tiene que quedar bastante atrás

export function buscarEnPanol(material, productos) {
  const candidatos = productos.map(p => ({ p, s: puntaje(material, p) })).filter(x => x.s >= UMBRAL_SUGERIR).sort((a, b) => b.s - a.s);
  const [mejor, segundo] = candidatos;
  const seguro = !!mejor && mejor.s >= UMBRAL_SEGURO && (!segundo || mejor.s - segundo.s >= MARGEN);
  return { seguro, mejor: mejor?.p || null, candidatos: candidatos.slice(0, 4).map(x => x.p) };
}

// "3", "2,5", "10 u." → número; vacío o sin número → null
export function cantidadDe(texto) {
  const m = String(texto ?? "").replace(",", ".").match(/\d+(\.\d+)?/);
  const n = m ? Number(m[0]) : NaN;
  return n > 0 ? n : null;
}
const UNIDADES = { u: ["unidad","unidades","u","un","unid","uni","pieza","piezas","pza"], placa: ["placa","placas","plancha","planchas","hoja","hojas"], m2: ["m2","m²","metro cuadrado","metros cuadrados"], ml: ["ml","metro lineal","metros lineales","metro","metros","mts","mt","m"], par: ["par","pares"], set: ["set","sets","juego","juegos","kit"], caja: ["caja","cajas"], kg: ["kg","kilo","kilos"], l: ["l","lt","lts","litro","litros"], tira: ["tira","tiras","barra","barras"] };
function unidadNorm(u) {
  const s = String(u || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\.$/, "").trim();
  if (!s) return "";
  for (const [k, vs] of Object.entries(UNIDADES)) if (vs.includes(s)) return k;
  return s;
}
export function unidadesCompatibles(a, b) {
  const x = unidadNorm(a), y = unidadNorm(b);
  return !x || !y || x === y;
}
const fmt = n => Number.isInteger(n) ? String(n) : String(n).replace(".", ",");

// Decide qué hacer con un material. disponibles: Map codigo → disponible (se va descontando).
// Devuelve los campos a cambiar en el material.
export function decidir(material, productos, disponibles) {
  const { seguro, mejor, candidatos } = buscarEnPanol(material, productos);
  const sinRef = { stock_ref: null };
  if (!mejor) return { ...sinRef, stock_aviso: null };
  const listar = cs => cs.map(p => `${p.nombre} (${fmt(Math.max(0, disponibles.get(p.codigo) ?? p.disponible))} disp.)`).join(" · ");
  if (!seguro) return { ...sinRef, stock_aviso: `¿Es alguno de estos del pañol? ${listar(candidatos)}. Elegilo en "Editar" para reservarlo.` };
  const disp = disponibles.get(mejor.codigo) ?? mejor.disponible;
  if (!unidadesCompatibles(material.unidad, mejor.unidad))
    return { ...sinRef, stock_aviso: `En el pañol está "${mejor.nombre}" (${fmt(Math.max(0, disp))} ${mejor.unidad || ""} disp.), pero en otra unidad. Si corresponde, vinculalo en "Editar".` };
  const cant = cantidadDe(material.cantidad);
  if (!cant) return { ...sinRef, stock_aviso: `En el pañol hay "${mejor.nombre}" (${fmt(Math.max(0, disp))} disp.). Cargá la cantidad para que se reserve.` };
  const necesita = Math.ceil(cant);
  if (disp < necesita) return { ...sinRef, stock_aviso: disp > 0 ? `En el pañol hay ${fmt(disp)} de "${mejor.nombre}" disponibles (hacen falta ${fmt(necesita)}).` : `"${mejor.nombre}" está en el pañol pero sin stock disponible (lo que hay está reservado para otras obras o se terminó).` };
  disponibles.set(mejor.codigo, disp - necesita);
  return { estado: "stock", stock_ref: { codigo: mejor.codigo, nombre: mejor.nombre, unidad: mejor.unidad || "", cantidad: necesita, auto: true, fecha: new Date().toISOString() }, stock_aviso: null };
}

// ─── Conciliación MaderoGest → StockScanner ───────────────────────────────────
export async function conciliar(db, st) {
  const [{ data: listas, error: e1 }, { data: entregas, error: e2 }, { data: proyectos, error: e3 }] = await Promise.all([
    db.from("materiales").select("id, obra_id, obra_nombre, items"),
    db.from("obras").select("id, nombre, estado, archivada, proyecto_id"),
    db.from("proyectos").select("id, orden_trabajo"),
  ]);
  if (e1 || e2 || e3) throw new Error((e1 || e2 || e3).message);
  const entregaPorId = new Map(entregas.map(e => [e.id, e]));
  const otPorProyecto = new Map(proyectos.map(p => [p.id, p.orden_trabajo]));
  const deseadas = [], vivas = [], terminadas = [];
  for (const l of listas) {
    const listaId = String(l.id);
    vivas.push(listaId);
    const e = l.obra_id ? entregaPorId.get(l.obra_id) : null;
    const terminada = e?.estado === "terminado";
    if (terminada) terminadas.push(listaId);
    if (e?.archivada && !terminada) continue;     // archivada sin entregar: se libera lo reservado
    const ot = e ? otPorProyecto.get(e.proyecto_id) : null;
    const obraNombre = `${e?.nombre || l.obra_nombre || "Obra"}${ot ? ` (OT ${ot})` : ""}`;
    for (const it of l.items || []) {
      const ref = it.stock_ref;
      if (it.estado !== "stock" || !ref?.codigo) continue;
      const cantidad = Math.ceil(Number(ref.cantidad) || 0);
      if (cantidad <= 0) continue;
      deseadas.push({ material_id: `${listaId}:${it.id}`, lista_id: listaId, obra_id: l.obra_id || null, obra_nombre: obraNombre,
        codigo: ref.codigo, producto_nombre: ref.nombre || "", cantidad, estado: terminada ? "consumida" : "activa" });
    }
  }
  const { data, error } = await st.rpc("maderogest_conciliar", { deseadas, listas_vivas: vivas, listas_terminadas: terminadas });
  if (error) throw new Error(`No se pudo actualizar el pañol: ${error.message}`);
  return data;
}
