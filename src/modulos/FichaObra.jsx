// Ficha de obra: todo lo de una obra en una página, y se edita desde acá
import { useState, useEffect } from "react";
import { ListaRemito, ModalSimple } from "../components/comunes.jsx";
import { avisar, confirmar } from "../lib/avisos.js";
import { insertAixaObra, insertDiaAvance, insertMaterial, modificarFila, sbFetch, updateDiaAvance } from "../lib/datos.js";
import { formatDate, uid } from "../lib/formato.js";
import { ESTADOS_MAT, MATERIAL_ESTADOS, UNIDADES, detalleFaltante, resumenMateriales } from "../lib/materiales.js";
import { generarPDF, ofrecerInformeCierre } from "../lib/pdf.js";
import { ESTACION_COLORES, SC_ENTREGA, cambioEstacion, camposEstacion, enPausa, estadoEntrega, mkStations, obraProgressAixa } from "../lib/produccion.js";
import { ModalDiaAvance } from "./AvanceObra.jsx";
import { ModalEtiquetas } from "../components/ModalEtiquetas.jsx";
import { Icono } from "../components/Icono.jsx";
import { VisorFotos } from "../components/VisorFotos.jsx";
import { esImagenAceptada, getFileIconAceptada } from "../lib/aceptadas.js";
import { datosDeEntrega } from "../lib/riesgo.js";
import { entregaDeTanda, mueblesDeEntrega, mueblesDeTanda } from "../lib/tandas.js";

// Cada rol edita en la ficha lo mismo que puede ver (igual que en las pestañas de siempre)
export function FichaObra({ proyecto: p, entregas, sesion, riesgos = {}, onVolver, onModal, onEntregar }) {
  const rol = sesion.rol;
  const ve = {
    produccion: rol !== "arquitecto" && rol !== "finanzas",
    materiales: rol !== "arquitecto" && rol !== "finanzas",
    obra: rol !== "finanzas",
  };
  const [solapa, setSolapa] = useState("resumen");
  const [datos, setDatos] = useState(null);
  useEffect(() => { document.title = `${p.nombre} · MaderoGest`; }, [p.nombre]);
  const [recarga, setRecarga] = useState(0);
  const [editando, setEditando] = useState(null); // { tipo: "estacion" | "item" | "dia", ... }
  const [ocupado, setOcupado] = useState(false);
  const [visor, setVisor] = useState(null);   // { fotos, inicio }
  const [etiquetasDe, setEtiquetasDe] = useState(null);   // registro de producción del que se imprimen las etiquetas
  const ids = entregas.map(e => e.id);
  // Si cambia la fecha o el estado de una entrega, las otras pestañas también cambian: se vuelve a leer
  const clave = entregas.map(e => `${e.id}:${e.editado_en || ""}:${e.estado}`).join(",");

  // Guarda un cambio y vuelve a leer la ficha; devuelve lo que devolvió el guardado
  async function guardar(fn, error) {
    setOcupado(true);
    try {
      const r = await fn();
      setEditando(null);
      setRecarga(n => n + 1);
      return r;
    } catch (e) { avisar(`${error}. ${e.message || ""}`, { tipo: "error" }); }
    finally { setOcupado(false); }
  }

  const cambiarItems = (lista, cambio) => guardar(() => modificarFila("materiales", lista.id, fila => ({ items: cambio(fila.items || []), updated_at: new Date().toISOString() })), "No se pudo guardar el material");

  async function guardarEstacion({ prod, idx }, form) {
    const nombre = prod.stations?.[idx]?.name;
    ofrecerInformeCierre(await guardar(() => modificarFila("avance_obras", prod.id, o => cambioEstacion(o, nombre, idx, form, sesion)), "No se pudo guardar la estación"));
  }

  function guardarItem({ lista, item }, form) {
    const datosItem = { ...form, nombre: form.nombre.trim() };
    return cambiarItems(lista, items => item
      ? items.map(i => i.id === item.id ? { ...i, ...datosItem } : i)
      : [...items, { id: uid(), tipo: "", largo: "", ancho: "", espesor: "", color: "", terminacion: "", marca: "", orden_pedido: "", numero_remito: "", cantidad_recibida: "", ...datosItem }]);
  }

  async function eliminarItem(lista, item) {
    if (!await confirmar(`¿Eliminar "${item.nombre}" de la lista de materiales?`)) return;
    cambiarItems(lista, items => items.filter(i => i.id !== item.id));
  }

  function guardarDia({ oa, dia }, form) {
    return guardar(() => dia ? updateDiaAvance(dia.id, form) : insertDiaAvance({ ...form, obra_id: oa.id, archivos: [] }), "No se pudo guardar el día");
  }

  // Materiales generales de la obra (no son de una entrega en particular): la lista se crea al agregar el primero
  async function agregarMaterialGeneral(general) {
    let lista = general;
    if (!lista) {
      setOcupado(true);
      try { [lista] = await insertMaterial({ obra_id: p.id, obra_nombre: p.nombre, obra_lugar: p.lugar || "", items: [], notas: "" }); setRecarga(n => n + 1); }
      catch (e) { avisar(`No se pudo crear la lista. ${e.message || ""}`, { tipo: "error" }); return; }
      finally { setOcupado(false); }
    }
    setEditando({ tipo: "item", lista, item: null });
  }

  // Para entregas viejas a las que les falta el registro en otra pestaña
  function crearRegistro(tipo, e) {
    const base = { obra_id: e.id, obra_nombre: e.nombre, obra_lugar: e.lugar };
    if (tipo === "produccion") return guardar(() => insertAixaObra({ obra_id: e.id, name: e.nombre, client: e.lugar, start_date: null, due_date: e.fecha || null, description: e.notas || "", stations: mkStations(), history: [], clarifications: [] }), "No se pudo crear");
    if (tipo === "materiales") return guardar(() => insertMaterial({ ...base, items: [], notas: "" }), "No se pudo crear");
  }

  useEffect(() => {
    let vivo = true;
    const lista = `in.(${ids.map(id => `"${id}"`).join(",")})`;
    const pedir = (ok, ruta) => ok && ids.length ? sbFetch(ruta).catch(e => { console.error("Ficha:", e); return []; }) : Promise.resolve([]);
    (async () => {
      const [produccion, materiales, obrasAvance, aceptadas] = await Promise.all([
        pedir(ve.produccion, `avance_obras?obra_id=in.(${[...ids, p.id].map(id => `"${id}"`).join(",")})`),
        pedir(ve.materiales, `materiales?obra_id=in.(${[...ids, p.id].map(id => `"${id}"`).join(",")})`),
        pedir(ve.obra, `obras_avance?obra_id=${lista}`),
        sbFetch(`obras_aceptadas?proyecto_id=eq.${encodeURIComponent(p.id)}&select=id,nombre,archivos`).catch(() => []),
      ]);
      const dias = obrasAvance.length
        ? await sbFetch(`avance_dias?obra_id=in.(${obrasAvance.map(o => `"${o.id}"`).join(",")})&order=fecha.desc`).catch(() => [])
        : [];
      if (vivo) setDatos({ produccion, materiales, obrasAvance, dias, aceptadas });
    })();
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave, recarga]);

  const de = (lista, e) => (lista || []).find(x => x.obra_id === e.id);
  // Obras nuevas: tandas de producción (con sus muebles asignados a cada entrega)
  const tandas = (datos?.produccion || []).filter(t => t.tanda);
  const porTandas = tandas.length > 0;
  const datosEntrega = e => datosDeEntrega(e, { entregas, produccion: datos?.produccion || [], materiales: datos?.materiales || [] });
  const ordenadas = [...entregas].sort((a, b) => (a.fecha || "9999").localeCompare(b.fecha || "9999"));
  const pendientes = ordenadas.filter(e => e.estado !== "terminado");
  const proxima = pendientes.find(e => e.fecha);

  const general = datos ? (datos.materiales || []).find(m => m.obra_id === p.id) || null : null;
  // Totales de la obra para los números de arriba
  const tot = { pct: null, faltan: 0, items: 0, ultimoDia: null };
  if (datos) {
    const prods = [...ordenadas.map(e => de(datos.produccion, e)).filter(Boolean), ...tandas];
    if (prods.length) tot.pct = Math.round(prods.reduce((s, o) => s + obraProgressAixa(o), 0) / prods.length);
    [...ordenadas, { id: p.id }, ...tandas].forEach(e => {
      const items = de(datos.materiales, e)?.items || [];
      const r = resumenMateriales(items);
      tot.faltan += r.faltaPedir.length + r.faltaRecibir.length;
      tot.items += items.length;
    });
    tot.ultimoDia = datos.dias[0]?.fecha || null;
  }

  const numeros = [
    { label: "Entregadas", valor: `${ordenadas.length - pendientes.length} de ${ordenadas.length}`, color: "var(--mg-accent)" },
    ve.produccion && { label: "Producción", valor: datos ? (tot.pct == null ? "—" : `${tot.pct}%`) : "…", color: "var(--mg-warn)" },
    ve.materiales && { label: "Materiales que faltan", valor: datos ? (tot.items ? String(tot.faltan) : "Sin cargar") : "…", color: !tot.items ? "var(--mg-text-4)" : tot.faltan ? "var(--mg-bad)" : "var(--mg-ok)" },
    ve.obra && { label: "Último avance de obra", valor: datos ? (tot.ultimoDia ? formatDate(tot.ultimoDia) : "—") : "…", color: "var(--mg-warn)" },
  ].filter(Boolean);

  const solapas = [
    { id: "resumen", label: "Resumen" },
    { id: "entregas", label: `Entregas (${ordenadas.length})` },
    ve.produccion && { id: "produccion", label: "Producción" },
    ve.materiales && { id: "materiales", label: "Materiales" },
    ve.obra && { id: "obra", label: "Avance de obra" },
    { id: "archivos", label: "Archivos" },
  ].filter(Boolean);

  const tarjeta = { background: "var(--mg-surface)", border: "1px solid var(--mg-line)", borderRadius: 14, padding: 18, marginBottom: 14 };
  const subtitulo = { fontFamily: "'Sora', sans-serif", fontSize: 14, fontWeight: 700, color: "var(--mg-text)", margin: "0 0 12px" };
  const chip = (c, texto) => <span style={{ padding: "2px 8px", borderRadius: 6, background: c.bg, color: c.text, fontSize: 11, fontWeight: 700, border: `1px solid ${c.border}`, whiteSpace: "nowrap" }}>{texto}</span>;
  const vacio = texto => <div style={{ fontSize: 13, color: "var(--mg-text-4)" }}>{texto}</div>;
  const cargando = !datos && vacio("Cargando…");
  const boton = { padding: "5px 11px", background: "var(--mg-surface-2)", border: "1px solid var(--mg-line)", borderRadius: 7, color: "var(--mg-text-2)", fontSize: 12, fontWeight: 600, cursor: ocupado ? "wait" : "pointer", fontFamily: "'Inter', sans-serif", whiteSpace: "nowrap" };
  const botonAgregar = { ...boton, background: "var(--mg-surface)", border: "1px dashed var(--mg-line-strong)", color: "var(--mg-accent)" };
  const botonCrear = (tipo, e, texto) => <button disabled={ocupado} onClick={() => crearRegistro(tipo, e)} style={{ ...botonAgregar, marginTop: 8 }}>{texto}</button>;
  const encabezadoEntrega = (e, acciones) => {
    const est = estadoEntrega(e);
    return (
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
        <h3 style={{ ...subtitulo, margin: 0 }}>{e.etiqueta || "Entrega"} <span style={{ fontWeight: 500, color: "var(--mg-text-3)", fontSize: 12 }}>· <Icono n="calendario" /> {e.fecha ? formatDate(e.fecha) : "Sin fecha"}</span></h3>
        <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>{acciones}{chip(SC_ENTREGA[est.status], est.label)}</div>
      </div>
    );
  };

  // Materiales de una lista agrupados por estado, con el estado editable y para eliminar
  const itemsMateriales = lista => MATERIAL_ESTADOS.map(est => {
    const grupo = (lista.items || []).filter(it => (it.estado || "pendiente") === est.id);
    if (!grupo.length) return null;
    return (
      <div key={est.id} style={{ marginBottom: 10 }}>
        <div style={{ fontSize: 11, fontWeight: 700, color: est.color, letterSpacing: 0.4, marginBottom: 4 }}>{est.label.toUpperCase()} ({grupo.length})</div>
        {grupo.map(it => (
          <div key={it.id} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--mg-text-2)", padding: "4px 0", borderTop: "1px solid var(--mg-surface-2)" }}>
            <span onClick={() => setEditando({ tipo: "item", lista, item: it })} title="Editar este material" style={{ flex: 1, minWidth: 0, cursor: "pointer" }}>
              {detalleFaltante(it)}{it.proveedor ? <span style={{ color: "var(--mg-text-4)" }}> — {it.proveedor}</span> : ""}
            </span>
            <select value={it.estado || "pendiente"} disabled={ocupado} title="Cambiar estado"
              onChange={ev => { const estado = ev.target.value; cambiarItems(lista, its => its.map(i => i.id === it.id ? { ...i, estado } : i)); }}
              style={{ padding: "4px 6px", border: "1px solid var(--mg-line)", borderRadius: 6, background: "var(--mg-surface)", color: "var(--mg-text-2)", fontSize: 12, maxWidth: 150 }}>
              {Object.entries(ESTADOS_MAT).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <button disabled={ocupado} onClick={() => eliminarItem(lista, it)} title="Eliminar" style={{ background: "none", border: "none", color: "var(--mg-line-strong)", cursor: "pointer", fontSize: 14, padding: 2 }}><Icono n="cerrar" /></button>
          </div>
        ))}
      </div>
    );
  });

  return (
    <div>
      <button onClick={onVolver} style={{ padding: "7px 14px", background: "var(--mg-surface)", border: "1px solid var(--mg-line)", borderRadius: 8, color: "var(--mg-text-2)", fontSize: 13, fontWeight: 500, cursor: "pointer", marginBottom: 16, fontFamily: "'Inter', sans-serif" }}><Icono n="flechaIzq" /> Volver a Entregas</button>

      <div style={{ marginBottom: 18 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <h1 style={{ fontFamily: "'Sora', sans-serif", fontSize: 24, fontWeight: 800, color: "var(--mg-text)", margin: 0 }}>{p.nombre}</h1>
          <button title="Cambiar nombre, dirección u orden de trabajo de la obra" onClick={() => onModal({ modo: "editar-obra", proyecto: p })} style={boton}><Icono n="editar" /> Editar obra</button>
        </div>
        <div style={{ fontSize: 13, color: "var(--mg-text-3)", marginTop: 6, display: "flex", gap: 14, flexWrap: "wrap" }}>
          {p.orden_trabajo && <span style={{ fontWeight: 600, color: "var(--mg-text-2)" }}>OT {p.orden_trabajo}</span>}
          {p.lugar && <span><Icono n="ubicacion" /> {p.lugar}</span>}
          <span><Icono n="paquete" /> {ordenadas.length} entrega{ordenadas.length !== 1 ? "s" : ""}</span>
          {proxima && <span><Icono n="saltar" /> Próxima: {proxima.etiqueta || "entrega"} el {formatDate(proxima.fecha)} ({estadoEntrega(proxima).label.toLowerCase()})</span>}
        </div>
      </div>

      {ordenadas.some(e => riesgos[e.id]) && (
        <div role="status" style={{ marginBottom: 16, padding: "10px 14px", borderRadius: 10, background: "var(--mg-bad-soft)", border: "1px solid var(--mg-bad-line)", color: "var(--mg-bad-strong)", fontSize: 13, lineHeight: 1.5 }}>
          {ordenadas.filter(e => riesgos[e.id]).map(e => (
            <div key={e.id}><Icono n="alerta" /> <b>{e.etiqueta || "Entrega"} en riesgo</b>: {riesgos[e.id].texto}</div>
          ))}
        </div>
      )}

      <div className="grid-numeros" style={{ display: "grid", gridTemplateColumns: `repeat(${numeros.length},1fr)`, gap: 12, marginBottom: 20 }}>
        {numeros.map(n => (
          <div key={n.label} style={{ background: "var(--mg-surface)", border: "1px solid var(--mg-line)", borderRadius: 12, padding: "14px 16px" }}>
            <div style={{ fontFamily: "'Sora', sans-serif", fontSize: 22, fontWeight: 800, color: n.color, lineHeight: 1.1 }}>{n.valor}</div>
            <div style={{ fontSize: 12, color: "var(--mg-text-3)", marginTop: 4 }}>{n.label}</div>
          </div>
        ))}
      </div>

      <div className="barra-filtros" style={{ display: "flex", gap: 4, background: "var(--mg-surface)", border: "1px solid var(--mg-line)", borderRadius: 10, padding: 4, marginBottom: 16, width: "fit-content" }}>
        {solapas.map(s => (
          <button key={s.id} onClick={() => setSolapa(s.id)}
            style={{ padding: "7px 14px", borderRadius: 7, border: "none", background: solapa === s.id ? "var(--mg-text)" : "transparent", color: solapa === s.id ? "var(--mg-on-ink)" : "var(--mg-text-3)", fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "'Inter', sans-serif" }}>{s.label}</button>
        ))}
      </div>

      {solapa === "resumen" && (
        <div style={tarjeta}>
          <h2 style={subtitulo}>Cada entrega, de un vistazo</h2>
          {cargando || (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, minWidth: 560 }}>
                <thead>
                  <tr style={{ textAlign: "left", color: "var(--mg-text-4)", fontSize: 11, letterSpacing: 0.4 }}>
                    <th style={{ padding: "6px 8px" }}>ENTREGA</th><th style={{ padding: "6px 8px" }}>FECHA</th>
                    {ve.produccion && <th style={{ padding: "6px 8px" }}>PRODUCCIÓN</th>}
                    {ve.materiales && <th style={{ padding: "6px 8px" }}>MATERIALES</th>}
                  </tr>
                </thead>
                <tbody>
                  {ordenadas.map(e => {
                    const est = estadoEntrega(e);
                    const prod = de(datos.produccion, e);
                    const d = datosEntrega(e);
                    const pct = d.produccion;
                    const enCurso = prod && (prod.stations || []).find(s => s.status !== "done");
                    const mat = resumenMateriales(d.items);
                    const nItems = d.items.length;
                    return (
                      <tr key={e.id} style={{ borderTop: "1px solid var(--mg-surface-3)" }}>
                        <td style={{ padding: "10px 8px", fontWeight: 600, color: "var(--mg-text)" }}>{e.etiqueta || "Entrega"}</td>
                        <td style={{ padding: "10px 8px", whiteSpace: "nowrap" }}>{e.fecha ? formatDate(e.fecha) : "—"} <span style={{ marginLeft: 4 }}>{chip(SC_ENTREGA[est.status], est.label)}</span></td>
                        {ve.produccion && <td style={{ padding: "10px 8px", minWidth: 150 }}>
                          {pct == null ? "—" : <>
                            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                              <div style={{ flex: 1, height: 6, background: "var(--mg-surface-3)", borderRadius: 99 }}><div style={{ width: `${pct}%`, height: 6, borderRadius: 99, background: pct === 100 ? "var(--mg-ok)" : "var(--mg-warn)" }} /></div>
                              <span style={{ fontSize: 12, fontWeight: 600 }}>{pct}%</span>
                            </div>
                            {enCurso && <div style={{ fontSize: 11, color: "var(--mg-text-3)", marginTop: 3 }}>en "{enCurso.name}"</div>}
                          </>}
                        </td>}
                        {ve.materiales && <td style={{ padding: "10px 8px", fontSize: 12 }}>
                          {!nItems ? <span style={{ color: "var(--mg-text-4)" }}>Sin cargar</span>
                            : mat.completo ? <span style={{ color: "var(--mg-ok)", fontWeight: 600 }}><Icono n="check" /> Completos</span>
                            : <span style={{ color: "var(--mg-bad)", fontWeight: 600 }}>{[mat.faltaPedir.length && `${mat.faltaPedir.length} sin pedir`, mat.faltaRecibir.length && `${mat.faltaRecibir.length} sin recibir`].filter(Boolean).join(" · ")}</span>}
                        </td>}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {ve.materiales && (general?.items || []).length > 0 && (() => {
                const mat = resumenMateriales(general.items);
                return <div style={{ fontSize: 12, color: "var(--mg-text-3)", marginTop: 10, paddingTop: 10, borderTop: "1px solid var(--mg-surface-3)" }}>
                  <b style={{ color: "var(--mg-text)" }}>Materiales generales de la obra</b> ({general.items.length}):{" "}
                  {mat.completo ? <span style={{ color: "var(--mg-ok)", fontWeight: 600 }}><Icono n="check" /> Completos</span>
                    : <span style={{ color: "var(--mg-bad)", fontWeight: 600 }}>{[mat.faltaPedir.length && `${mat.faltaPedir.length} sin pedir`, mat.faltaRecibir.length && `${mat.faltaRecibir.length} sin recibir`].filter(Boolean).join(" · ")}</span>}
                  <span> · cuentan para la próxima entrega</span>
                </div>;
              })()}
            </div>
          )}
        </div>
      )}

      {solapa === "entregas" && <>
        {ordenadas.map(e => {
        const muebles = mueblesDeEntrega(e, tandas);
        return (
          <div key={e.id} style={tarjeta}>
            {encabezadoEntrega(e, <>
              <button onClick={() => onModal({ modo: "editar-entrega", proyecto: p, entrega: e })} style={boton}>Editar</button>
              <button onClick={() => generarPDF({ ...e, muebles })} style={boton}>PDF</button>
              {e.estado !== "terminado" && <button onClick={() => onEntregar(e)} style={{ ...boton, background: "var(--mg-ok-soft)", border: "1px solid var(--mg-ok-line)", color: "var(--mg-ok)" }}>Entregar</button>}
            </>)}
            {e.fecha_inicio && <div style={{ fontSize: 12, color: "var(--mg-text-3)", marginBottom: 8 }}><Icono n="martillo" /> Inicio: {formatDate(e.fecha_inicio)}</div>}
            {muebles.length ? (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {muebles.map((m, i) => <div key={i} style={{ background: "var(--mg-surface-2)", border: "1px solid var(--mg-line)", borderRadius: 6, padding: "4px 10px", fontSize: 12, color: "var(--mg-text-2)" }}>{m.nombre}{m.cantidad > 1 ? ` ×${m.cantidad}` : ""}</div>)}
              </div>
            ) : vacio("Sin muebles cargados.")}
            {e.notas && <div style={{ fontSize: 12, color: "var(--mg-text-3)", marginTop: 10, whiteSpace: "pre-line" }}><Icono n="nota" /> {e.notas}</div>}
            {(e.remito || []).length > 0 && <div style={{ marginTop: 12 }}><div style={{ fontSize: 12, fontWeight: 600, color: "var(--mg-text-2)", marginBottom: 6 }}>Remito / foto de la entrega</div><ListaRemito archivos={e.remito} /></div>}
          </div>
        );
        })}
        <button onClick={() => onModal({ modo: "nueva-entrega", proyecto: p, etiquetaSugerida: ordenadas.length ? `${ordenadas.length + 1}ª entrega` : "" })} style={{ ...botonAgregar, width: "100%", padding: "9px 0" }}>+ Agregar entrega</button>
      </>}

      {solapa === "produccion" && (cargando || <>
        <div style={{ fontSize: 12, color: "var(--mg-text-3)", marginBottom: 10 }}>Tocá una estación para cambiar su estado, el operario o las fechas.{porTandas ? " Las tandas, sus muebles y a qué entrega va cada uno se manejan en Avance de Producción." : ""}</div>
        {tandas.map(t => {
          const e = entregaDeTanda(t, entregas), ms = mueblesDeTanda(t), pend = ms.filter(m => m.medidas_pendientes).length;
          return (
            <div key={t.id} style={tarjeta}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
                <h3 style={{ ...subtitulo, margin: 0 }}>{t.tanda} <span style={{ fontWeight: 500, color: "var(--mg-text-3)", fontSize: 12 }}>· {obraProgressAixa(t)}% · {ms.length} mueble{ms.length !== 1 ? "s" : ""}{pend ? ` (${pend} sin medidas)` : ""}{e ? ` · va con ${e.etiqueta || "la entrega"} (${formatDate(e.fecha)})` : ""}</span></h3>
                <button onClick={() => setEtiquetasDe({ ...t, name: `${t.name} · ${t.tanda}`, due_date: e?.fecha || null })} title="Etiquetas de 62 × 100 mm con los códigos de barras de INICIO, PAUSA y FIN de cada estación, para la pistola del taller" style={botonAgregar}><Icono n="imprimir" /> Etiquetas</button>
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {(t.stations || []).map((s, i) => {
                  const c = ESTACION_COLORES[enPausa(s) ? "paused" : s.status] || ESTACION_COLORES.pending;
                  return (
                    <div key={i} onClick={() => setEditando({ tipo: "estacion", e: { etiqueta: t.tanda }, prod: t, idx: i })} title="Cambiar esta estación"
                      style={{ flex: "1 1 150px", border: `1px solid ${c.border}`, background: c.bg, borderRadius: 10, padding: "9px 11px", cursor: "pointer" }}>
                      <div style={{ fontSize: 12, fontWeight: 700, color: "var(--mg-text)" }}>{i + 1}. {s.name}</div>
                      <div style={{ fontSize: 11, color: c.text, fontWeight: 600, marginTop: 2 }}>{c.label}</div>
                      {(s.operario || s.end_date) && <div style={{ fontSize: 11, color: "var(--mg-text-3)", marginTop: 2 }}>{[s.operario, s.end_date && formatDate(s.end_date)].filter(Boolean).join(" · ")}</div>}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
        {ordenadas.filter(e => !porTandas || de(datos.produccion, e)).map(e => {
        const prod = de(datos.produccion, e);
        return (
          <div key={e.id} style={tarjeta}>
            {encabezadoEntrega(e, prod && <button onClick={() => setEtiquetasDe(prod)} title="Etiquetas de 62 × 100 mm con los códigos de barras de INICIO, PAUSA y FIN de cada estación, para la pistola del taller" style={botonAgregar}><Icono n="imprimir" /> Etiquetas</button>)}
            {!prod ? <>{vacio("Sin registro en Avance de Producción.")}{botonCrear("produccion", e, "+ Agregar a Avance de Producción")}</> : (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {(prod.stations || []).map((s, i) => {
                  const c = ESTACION_COLORES[enPausa(s) ? "paused" : s.status] || ESTACION_COLORES.pending;
                  return (
                    <div key={i} onClick={() => setEditando({ tipo: "estacion", e, prod, idx: i })} title="Cambiar esta estación"
                      style={{ flex: "1 1 150px", border: `1px solid ${c.border}`, background: c.bg, borderRadius: 10, padding: "9px 11px", cursor: "pointer" }}>
                      <div style={{ fontSize: 12, fontWeight: 700, color: "var(--mg-text)" }}>{i + 1}. {s.name}</div>
                      <div style={{ fontSize: 11, color: c.text, fontWeight: 600, marginTop: 2 }}>{c.label}</div>
                      {(s.operario || s.end_date) && <div style={{ fontSize: 11, color: "var(--mg-text-3)", marginTop: 2 }}>{[s.operario, s.end_date && formatDate(s.end_date)].filter(Boolean).join(" · ")}</div>}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
        })}
      </>)}

      {solapa === "materiales" && (cargando || <>
        <div style={tarjeta}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
            <h3 style={{ ...subtitulo, margin: 0 }}>General de la obra <span style={{ fontWeight: 500, color: "var(--mg-text-3)", fontSize: 12 }}>· lo que no es de una entrega en particular{proxima ? `; avisa con la próxima entrega (${formatDate(proxima.fecha)})` : ""}</span></h3>
            <button disabled={ocupado} onClick={() => agregarMaterialGeneral(general)} style={botonAgregar}>+ Agregar material</button>
          </div>
          {!(general?.items || []).length ? vacio("Sin materiales generales cargados.") : itemsMateriales(general)}
        </div>
        {tandas.map(t => {
          const lista = (datos.materiales || []).find(m => m.obra_id === t.id);
          return (
            <div key={t.id} style={tarjeta}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
                <h3 style={{ ...subtitulo, margin: 0 }}>{t.tanda} <span style={{ fontWeight: 500, color: "var(--mg-text-3)", fontSize: 12 }}>· tanda de producción</span></h3>
                {lista && <button disabled={ocupado} onClick={() => setEditando({ tipo: "item", lista, item: null })} style={botonAgregar}>+ Agregar material</button>}
              </div>
              {!lista ? vacio("Sin lista en Materiales.") : !(lista.items || []).length ? vacio("Sin materiales cargados.") : itemsMateriales(lista)}
            </div>
          );
        })}
        {ordenadas.filter(e => !porTandas || de(datos.materiales, e)).map(e => {
          const lista = de(datos.materiales, e);
          return (
            <div key={e.id} style={tarjeta}>
              {encabezadoEntrega(e, lista && <button disabled={ocupado} onClick={() => setEditando({ tipo: "item", lista, item: null })} style={botonAgregar}>+ Agregar material</button>)}
              {!lista ? <>{vacio("Sin lista en Materiales.")}{botonCrear("materiales", e, "+ Crear lista de materiales")}</>
                : !(lista.items || []).length ? vacio("Sin materiales cargados.") : itemsMateriales(lista)}
            </div>
          );
        })}
      </>)}

      {solapa === "obra" && (cargando || ordenadas.map(e => {
        const oa = de(datos.obrasAvance, e);
        const dias = oa ? datos.dias.filter(d => d.obra_id === oa.id) : [];
        return (
          <div key={e.id} style={tarjeta}>
            {encabezadoEntrega(e, oa && <button disabled={ocupado} onClick={() => setEditando({ tipo: "dia", oa, dia: null })} style={botonAgregar}>+ Registrar día</button>)}
            {!oa ? vacio("Sin registro en Avance de Obra.") : !dias.length ? vacio("Todavía no hay días registrados.") : <>
              {oa.finalizada && <div style={{ fontSize: 12, color: "var(--mg-ok)", fontWeight: 600, marginBottom: 8 }}><Icono n="checkCirculo" /> Obra finalizada</div>}
              {dias.slice(0, 5).map(d => (
                <div key={d.id} style={{ padding: "8px 0", borderTop: "1px solid var(--mg-surface-3)", display: "flex", gap: 10, alignItems: "flex-start" }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12, fontWeight: 700, color: "var(--mg-text)" }}>{formatDate(d.fecha)}{d.operarios ? <span style={{ fontWeight: 500, color: "var(--mg-text-3)" }}> · {d.operarios}</span> : ""}{(d.archivos || []).length ? <span style={{ fontWeight: 500, color: "var(--mg-text-3)" }}> · <Icono n="camara" /> {(d.archivos || []).length}</span> : ""}</div>
                    {d.detalle && <div style={{ fontSize: 13, color: "var(--mg-text-2)", marginTop: 2, whiteSpace: "pre-line" }}>{d.detalle}</div>}
                  </div>
                  <button disabled={ocupado} onClick={() => setEditando({ tipo: "dia", oa, dia: d })} style={boton}>Editar</button>
                </div>
              ))}
              {dias.length > 5 && <div style={{ fontSize: 12, color: "var(--mg-text-4)", marginTop: 6 }}>y {dias.length - 5} días más en la pestaña Avance de Obra</div>}
              <div style={{ fontSize: 12, color: "var(--mg-text-4)", marginTop: 6 }}>Las fotos se suben desde la pestaña Avance de Obra.</div>
            </>}
          </div>
        );
      }))}

      {editando?.tipo === "estacion" && (() => {
        const s = editando.prod.stations[editando.idx];
        return <ModalSimple title={`${editando.e.etiqueta || "Entrega"} · Estación ${editando.idx + 1}: ${s.name}`} onClose={() => setEditando(null)}
          onSave={form => guardarEstacion(editando, form)} fields={camposEstacion(s)} />;
      })()}

      {editando?.tipo === "item" && (() => {
        const it = editando.item;
        const unidades = it?.unidad && !UNIDADES.includes(it.unidad) ? [it.unidad, ...UNIDADES] : UNIDADES;
        return <ModalSimple title={it ? "Editar material" : "Agregar material"} onClose={() => setEditando(null)}
          onSave={form => guardarItem(editando, form)}
          fields={[
            { key: "nombre", label: "Descripción", type: "text", required: true, initial: it?.nombre || "" },
            { key: "cantidad", label: "Cantidad", type: "text", initial: it?.cantidad != null ? String(it.cantidad) : "" },
            { key: "unidad", label: "Unidad", type: "select", options: unidades.map(u => ({ v: u, l: u })), initial: it?.unidad || "Unidades" },
            { key: "proveedor", label: "Proveedor", type: "text", initial: it?.proveedor || "" },
            { key: "estado", label: "Estado", type: "select", options: Object.entries(ESTADOS_MAT).map(([v, l]) => ({ v, l })), initial: it?.estado || "pendiente" },
            { key: "notas", label: "Notas", type: "textarea", initial: it?.notas || "" },
          ]} />;
      })()}

      {solapa === "archivos" && (cargando || (() => {
        // Planos, presupuestos y fotos cargados en Obras Aceptadas (vinculadas a esta obra)
        const archivos = (datos.aceptadas || []).flatMap(a => (a.archivos || []).map(f => ({ ...f, origen: a.nombre })));
        const fotos = archivos.filter(esImagenAceptada);
        const docs = archivos.filter(f => !esImagenAceptada(f));
        if (!archivos.length) return <div style={{ ...tarjeta, color: "var(--mg-text-4)", fontSize: 13 }}>No hay archivos. Se cargan en Obras Aceptadas (planos, presupuestos, fotos) y aparecen acá cuando la obra aceptada está vinculada a esta obra.</div>;
        return <>
          {docs.length > 0 && (
            <div style={tarjeta}>
              <h2 style={subtitulo}>Documentos ({docs.length})</h2>
              {docs.map(f => (
                <a key={f.path || f.url} href={f.url} target="_blank" rel="noreferrer"
                  style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 10px", borderRadius: 8, border: "1px solid var(--mg-surface-3)", marginBottom: 6, color: "var(--mg-text)", textDecoration: "none", fontSize: 13 }}>
                  <Icono n={getFileIconAceptada(f.type)} tam={18} color="#64748B" />
                  <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.name}</span>
                  <Icono n="externo" color="#94A3B8" />
                </a>
              ))}
            </div>
          )}
          {fotos.length > 0 && (
            <div style={tarjeta}>
              <h2 style={subtitulo}>Imágenes ({fotos.length})</h2>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {fotos.map((f, i) => (
                  <img key={f.path || f.url} src={f.url} alt={f.name} loading="lazy" title="Ver en grande" onClick={() => setVisor({ fotos, inicio: i })}
                    style={{ width: 110, height: 110, objectFit: "cover", borderRadius: 8, border: "1px solid var(--mg-line)", cursor: "zoom-in" }} />
                ))}
              </div>
            </div>
          )}
        </>;
      })())}

      {visor && <VisorFotos fotos={visor.fotos} inicio={visor.inicio} onCerrar={() => setVisor(null)} />}
      {etiquetasDe && <ModalEtiquetas obra={etiquetasDe} onClose={() => setEtiquetasDe(null)} />}

      {editando?.tipo === "dia" && <ModalDiaAvance dia={editando.dia} onClose={() => setEditando(null)} onSave={form => guardarDia(editando, form)} />}
    </div>
  );
}
