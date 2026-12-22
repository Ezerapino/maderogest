// Pañol (StockScanner) desde MaderoGest. Ver _stock.js.
//   GET  /api/stock?accion=productos                       → inventario con reservado y disponible
//   POST /api/stock { accion: "contrastar", lista_id, item_ids? }
//        Busca en el pañol los materiales "Falta pedir" (o los item_ids indicados),
//        marca "En stock" y reserva los que alcanzan; a los demás les deja un aviso. Después concilia.
//   POST /api/stock { accion: "conciliar" }                → manda reservas y entregas al pañol
import { adminClient, getCaller, httpError, readJson, sendError } from "./_lib.js";
import { conciliar, decidir, leerPanol, stockClient, stockConfigurado } from "./_stock.js";

export default async function handler(req, res) {
  try {
    await getCaller(req, ["admin", "operario", "finanzas", "arquitecto"]);   // todos menos el colocador
    if (!stockConfigurado()) return res.status(200).json({ configurado: false });
    const st = stockClient();

    if (req.method === "GET") {
      if (req.query?.accion !== "productos") throw httpError(400, "Acción desconocida.");
      const productos = await leerPanol(st);
      productos.sort((a, b) => a.nombre.localeCompare(b.nombre));
      return res.status(200).json({ configurado: true, productos });
    }

    const body = await readJson(req);
    const db = adminClient();

    if (body.accion === "conciliar") {
      return res.status(200).json({ configurado: true, ...(await conciliar(db, st)) });
    }

    if (body.accion === "contrastar") {
      if (!body.lista_id) throw httpError(400, "Falta la lista.");
      const pedidos = Array.isArray(body.item_ids) ? new Set(body.item_ids.map(String)) : null;
      // "Falta pedir" LEO o MARCELO (vinculados o no): los vinculados se revisan contra su producto
      const elegible = it => (!it.estado || it.estado === "pendiente" || it.estado === "pedir_compras") && (!pedidos || pedidos.has(String(it.id)));

      const { data: lista, error } = await db.from("materiales").select("id, items").eq("id", body.lista_id).single();
      if (error || !lista) throw httpError(404, "La lista de materiales ya no existe.");
      const productos = await leerPanol(st);
      const disponibles = new Map(productos.map(p => [p.codigo, p.disponible]));
      const cambios = new Map();
      for (const it of lista.items || []) if (elegible(it)) cambios.set(String(it.id), decidir(it, productos, disponibles));

      let reservados = 0, avisos = 0;
      if (cambios.size) {
        // Se vuelve a leer justo antes de guardar y solo se tocan los que siguen igual
        const { data: fresca, error: e2 } = await db.from("materiales").select("items").eq("id", body.lista_id).single();
        if (e2) throw new Error(e2.message);
        const items = (fresca.items || []).map(it => {
          const c = cambios.get(String(it.id));
          if (!c || !elegible(it)) return it;
          if (c.estado === "stock") reservados++; else if (c.stock_aviso) avisos++;
          const nuevo = { ...it, ...c };
          if (!nuevo.stock_ref) delete nuevo.stock_ref;
          if (!nuevo.stock_aviso) delete nuevo.stock_aviso;
          return nuevo;
        });
        const { error: e3 } = await db.from("materiales").update({ items, updated_at: new Date().toISOString() }).eq("id", body.lista_id);
        if (e3) throw new Error(e3.message);
      }
      const resultado = await conciliar(db, st);
      return res.status(200).json({ configurado: true, revisados: cambios.size, reservados, avisos, ...resultado });
    }

    throw httpError(400, "Acción desconocida.");
  } catch (e) { sendError(res, e); }
}
