// Pestaña Materiales
import { useState, useEffect, useRef } from "react";
import { BotonFicha, ModalElegirEntrega, SelectorVista, TablaOrdenable, UltimoAviso } from "../components/comunes.jsx";
import { avisar, confirmar } from "../lib/avisos.js";
import { apiFetch, borrarCarpetaStorage, contrastarConPanol, deleteFileAvance, deleteMaterialById, enviarAvisoAhora, getMateriales, getObrasAceptadas, getProductosPanol, insertMaterial, modificarFila, sbFetch, sincronizarPanol, subirArchivo, uploadArchivoImportacion, vinculoEntregas } from "../lib/datos.js";
import { esImagenAceptada as esImagen, formatFileSizeAceptada as fmtTam } from "../lib/aceptadas.js";
import { VisorFotos } from "../components/VisorFotos.jsx";
import { diasHastaFecha, fmtDateAixa, sinAcentos, textoDiasEntrega, uid } from "../lib/formato.js";
import { CAMPOS_BUSQUEDA_MAT, DIAS_ALERTA_MAT, ESTADOS_MAT, ESTADOS_MAT_PEDIR, ESTADO_MAT_COLORS, EXT_IMPORTABLES, esFaltaPedir, CAMPOS_ESPECIFICOS_MAT, ETIQUETAS_CAMPO_MAT, GRUPOS_TIPO_MAT, TIPOS_MATERIAL, UNIDADES, detalleMedidas, perfilMaterial, alertasMateriales, detalleFaltante, entregaDeLista, esListaGeneral, extArchivo, listaEntregada, normNombreObra, resumenMateriales } from "../lib/materiales.js";
import { proximasPorObra } from "../lib/riesgo.js";
import { entregaDeTanda, tandasDeObra } from "../lib/tandas.js";
import { generarPDFMateriales } from "../lib/pdf.js";
import { CerrarConAtras } from "../lib/atras.js";
import { Icono } from "../components/Icono.jsx";
import { useVista } from "../lib/vista.js";

function ImportarMaterialesIA({ lista, onClose, onAgregar }) {
  const [adjuntos, setAdjuntos] = useState([]);
  const [paso, setPaso] = useState("elegir"); // elegir | leyendo | revisar
  const [error, setError] = useState("");
  const [items, setItems] = useState([]);
  const [observaciones, setObservaciones] = useState("");
  const [archivoNombre, setArchivoNombre] = useState("");
  const [guardando, setGuardando] = useState(false);
  const fileRef = useRef(null);

  // Adjuntos de Obras Aceptadas que se pueden leer (primero los de la obra con el mismo nombre)
  useEffect(() => {
    getObrasAceptadas().then(obs => {
      const n = normNombreObra(lista.obra_nombre);
      const archivos = (obs || []).flatMap(o => (o.archivos || [])
        .filter(f => f.path && EXT_IMPORTABLES.includes(extArchivo(f.name || f.path)))
        .map(f => ({ ...f, obra: o.nombre, coincide: normNombreObra(o.nombre) === n })));
      archivos.sort((a, b) => (b.coincide - a.coincide) || (a.obra || "").localeCompare(b.obra || ""));
      setAdjuntos(archivos);
    }).catch(() => {});
  }, [lista.obra_nombre]);

  async function leer(path, nombre) {
    setError(""); setArchivoNombre(nombre); setPaso("leyendo");
    try {
      const r = await apiFetch("/api/extraer-materiales", { method: "POST", body: JSON.stringify({ path, nombre }) });
      if (!r.items.length) { setError("Claude no encontró materiales en ese documento." + (r.observaciones ? ` ${r.observaciones}` : "")); setPaso("elegir"); return; }
      setItems(r.items.map(it => ({ ...it, id: uid(), incluir: true, estado: "pendiente" })));
      setObservaciones(r.observaciones || "");
      setPaso("revisar");
    } catch (e) { setError(e.message); setPaso("elegir"); }
  }

  async function subirYLeer(file) {
    if (!file) return;
    if (!EXT_IMPORTABLES.includes(extArchivo(file.name))) { setError("Formato no soportado. Usá PDF, Excel, CSV o una imagen."); return; }
    setError(""); setArchivoNombre(file.name); setPaso("leyendo");
    try { await leer(await uploadArchivoImportacion(file, lista.id), file.name); }
    catch (e) { setError(e.message); setPaso("elegir"); }
  }

  function setItem(id, campo, valor) { setItems(xs => xs.map(x => x.id === id ? { ...x, [campo]: valor } : x)); }

  async function agregar() {
    const elegidos = items.filter(i => i.incluir && i.nombre.trim()).map(i => ({ ...i, incluir: undefined })).map(it => ({ ...it, nombre: it.nombre.trim(), notas: [it.notas, `Importado de ${archivoNombre}`].filter(Boolean).join(" · ") }));
    if (!elegidos.length) return;
    setGuardando(true);
    try { await onAgregar(elegidos); onClose(); } catch { setGuardando(false); }
  }

  const inp = { width:"100%", padding:"6px 8px", background:"var(--mg-surface)", border:"1px solid var(--mg-line)", borderRadius:6, color:"var(--mg-text)", fontSize:12, outline:"none", boxSizing:"border-box", fontFamily:"'Inter', sans-serif" };
  const incluidos = items.filter(i => i.incluir).length;

  return (
    <div onClick={e => e.target === e.currentTarget && paso !== "leyendo" && onClose()} className="modal-fondo"
      style={{ position:"fixed", inset:0, background:"rgba(15,23,42,0.65)", zIndex:320, display:"flex", alignItems:"center", justifyContent:"center", padding:16 }}>
      <CerrarConAtras onClose={() => { if (paso === "leyendo") return false; onClose(); }} />
      <div className="modal-caja" style={{ background:"var(--mg-surface)", borderRadius:14, width:"100%", maxWidth: paso === "revisar" ? 980 : 560, maxHeight:"92vh", overflowY:"auto", padding:24, boxShadow:"0 24px 60px rgba(15,23,42,0.2)" }}>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:6 }}>
          <h3 style={{ fontFamily:"'Sora', sans-serif", fontSize:16, fontWeight:700, color:"var(--mg-text)", margin:0 }}><Icono n="ia" /> Cargar materiales con Claude</h3>
          {paso !== "leyendo" && <button onClick={onClose} style={{ background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:8, width:32, height:32, cursor:"pointer", color:"var(--mg-text-3)" }}><Icono n="cerrar" /></button>}
        </div>
        <div style={{ fontSize:12, color:"var(--mg-text-3)", marginBottom:16 }}>{lista.obra_nombre} · Claude lee el presupuesto, plano o planilla y arma la lista. Revisala antes de agregarla.</div>

        {error && <div style={{ padding:"10px 14px", background:"var(--mg-bad-soft)", border:"1px solid var(--mg-bad-line)", borderRadius:8, color:"var(--mg-bad)", fontSize:13, marginBottom:14 }}>{error}</div>}

        {paso === "elegir" && (
          <>
            <div onClick={() => fileRef.current?.click()}
              style={{ border:"2px dashed var(--mg-line-strong)", borderRadius:10, padding:"22px 16px", textAlign:"center", cursor:"pointer", marginBottom:16, background:"var(--mg-surface-2)" }}>
              <div style={{ fontSize:26 }}><Icono n="documento" /></div>
              <div style={{ fontSize:13, fontWeight:600, color:"var(--mg-text)", marginTop:4 }}>Subir un archivo</div>
              <div style={{ fontSize:11, color:"var(--mg-text-4)" }}>PDF, Excel (xlsx/xls), CSV o foto (JPG/PNG)</div>
              <input ref={fileRef} type="file" accept=".pdf,.xlsx,.xls,.xlsm,.ods,.csv,.jpg,.jpeg,.png,.webp" style={{ display:"none" }}
                onChange={e => { subirYLeer(e.target.files?.[0]); e.target.value = ""; }} />
            </div>
            <div style={{ fontSize:12, fontWeight:600, color:"var(--mg-text-2)", marginBottom:8 }}>O elegí un adjunto de Obras Aceptadas</div>
            {adjuntos.length === 0 ? <div style={{ fontSize:12, color:"var(--mg-text-4)" }}>No hay adjuntos PDF/Excel en Obras Aceptadas.</div> : (
              <div style={{ border:"1px solid var(--mg-line)", borderRadius:10, maxHeight:260, overflowY:"auto" }}>
                {adjuntos.map((f, i) => (
                  <div key={f.path} onClick={() => leer(f.path, f.name)}
                    style={{ display:"flex", alignItems:"center", gap:10, padding:"10px 12px", cursor:"pointer", borderBottom: i < adjuntos.length - 1 ? "1px solid var(--mg-surface-3)" : "none", background: f.coincide ? "var(--mg-ok-soft)" : "var(--mg-surface)" }}>
                    <Icono n={extArchivo(f.name) === "pdf" ? "documento" : ["jpg","jpeg","png","webp"].includes(extArchivo(f.name)) ? "imagen" : "grafico"} tam={18} color="#64748B" />
                    <div style={{ flex:1, minWidth:0 }}>
                      <div style={{ fontSize:13, color:"var(--mg-text)", fontWeight:500, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{f.name}</div>
                      <div style={{ fontSize:11, color:"var(--mg-text-4)" }}>{f.obra}{f.coincide ? " · esta obra" : ""}</div>
                    </div>
                    <span style={{ fontSize:12, color:"var(--mg-ok)", fontWeight:600 }}>Leer <Icono n="flechaDer" /></span>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {paso === "leyendo" && (
          <div style={{ textAlign:"center", padding:"40px 10px" }}>
            <div style={{ fontSize:30, marginBottom:10 }}><Icono n="reloj_arena" /></div>
            <div style={{ fontSize:14, fontWeight:600, color:"var(--mg-text)" }}>Claude está leyendo "{archivoNombre}"…</div>
            <div style={{ fontSize:12, color:"var(--mg-text-4)", marginTop:6 }}>Según el tamaño del documento puede tardar entre 20 segundos y un par de minutos. No cierres esta ventana.</div>
          </div>
        )}

        {paso === "revisar" && (
          <>
            {observaciones && <div style={{ padding:"10px 14px", background:"var(--mg-warn-soft)", border:"1px solid var(--mg-warn-line)", borderRadius:8, color:"var(--mg-warn-strong)", fontSize:12, marginBottom:12 }}><Icono n="mensaje" /> {observaciones}</div>}
            <div style={{ fontSize:12, color:"var(--mg-text-3)", marginBottom:8 }}>{items.length} materiales encontrados en "{archivoNombre}". Corregí lo que haga falta y destildá lo que no va. Se cargan todos como "Falta pedir LEO"; lo que esté en el pañol se marca "En stock" y Leo pasa a "Falta pedir MARCELO" lo que ya le pidió a compras.</div>
            <div style={{ overflowX:"auto", border:"1px solid var(--mg-line)", borderRadius:10 }}>
              <table style={{ width:"100%", borderCollapse:"collapse", fontSize:12 }}>
                <thead><tr style={{ background:"var(--mg-surface-2)", color:"var(--mg-text-2)", textAlign:"left" }}>
                  {["","Descripción","Cant.","Unidad","Tipo","Medidas (L × An × Esp)","Color"].map(h => <th key={h} style={{ padding:"8px 6px", fontWeight:600, borderBottom:"1px solid var(--mg-line)", whiteSpace:"nowrap" }}>{h}</th>)}
                </tr></thead>
                <tbody>
                  {items.map(it => (
                    <tr key={it.id} style={{ opacity: it.incluir ? 1 : 0.45, borderBottom:"1px solid var(--mg-surface-3)" }}>
                      <td style={{ padding:"6px" }}><input type="checkbox" checked={it.incluir} onChange={e => setItem(it.id, "incluir", e.target.checked)} /></td>
                      <td style={{ padding:"6px", minWidth:200 }}><input style={inp} value={it.nombre} onChange={e => setItem(it.id, "nombre", e.target.value)} />{it.notas && <div style={{ fontSize:10, color:"var(--mg-text-4)", marginTop:2 }}>{it.notas}</div>}</td>
                      <td style={{ padding:"6px", width:60 }}><input style={inp} value={it.cantidad} onChange={e => setItem(it.id, "cantidad", e.target.value)} /></td>
                      <td style={{ padding:"6px", width:90 }}><input style={inp} list="mat-opts-unidad-ia" value={it.unidad} onChange={e => setItem(it.id, "unidad", e.target.value)} /></td>
                      <td style={{ padding:"6px", width:120 }}><input style={inp} list="mat-opts-tipo-ia" value={it.tipo} onChange={e => setItem(it.id, "tipo", e.target.value)} /></td>
                      <td style={{ padding:"6px", width:170 }}>
                        <div style={{ display:"flex", gap:3 }}>
                          {["largo","ancho","espesor"].map(k => <input key={k} style={{ ...inp, padding:"6px 4px" }} placeholder={k[0].toUpperCase()} value={it[k]} onChange={e => setItem(it.id, k, e.target.value)} />)}
                        </div>
                      </td>
                      <td style={{ padding:"6px", width:110 }}><input style={inp} value={it.color} onChange={e => setItem(it.id, "color", e.target.value)} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <datalist id="mat-opts-unidad-ia">{UNIDADES.map(o => <option key={o} value={o} />)}</datalist>
              <datalist id="mat-opts-tipo-ia">{TIPOS_MATERIAL.map(o => <option key={o} value={o} />)}</datalist>
            </div>
            <div style={{ display:"flex", gap:10, marginTop:16 }}>
              <button onClick={() => { setPaso("elegir"); setItems([]); }} style={{ padding:"10px 16px", border:"1px solid var(--mg-line)", borderRadius:8, background:"var(--mg-surface-2)", color:"var(--mg-text-3)", cursor:"pointer", fontSize:13 }}><Icono n="flechaIzq" /> Otro archivo</button>
              <div style={{ flex:1 }} />
              <button onClick={agregar} disabled={guardando || !incluidos}
                style={{ padding:"10px 20px", border:"none", borderRadius:8, background: guardando || !incluidos ? "var(--mg-text-4)" : "var(--mg-ok)", color:"var(--mg-on-ink)", cursor: guardando || !incluidos ? "not-allowed" : "pointer", fontSize:13, fontWeight:600 }}>
                {guardando ? "Agregando..." : `Agregar ${incluidos} material${incluidos !== 1 ? "es" : ""} a la obra`}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function MaterialesModule({ sesion, entregas = [], proyectos = [], tandas = [] }) {
  const [listasTodas, setListas] = useState([]);
  const { activas: obras, archivadas, existentes } = vinculoEntregas(entregas);
  // Lo de entregas u obras archivadas no se muestra
  const obrasArchivadas = new Set(proyectos.filter(p => p.archivada).map(p => p.id));
  const listas = listasTodas.filter(l => !archivadas.has(l.obra_id) && !obrasArchivadas.has(l.obra_id));
  const proximas = proximasPorObra(obras);
  const [cargando, setCargando] = useState(true);
  const [selected, setSelected] = useState(null);
  const [showItemModal, setShowItemModal] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [itemData, setItemData] = useState({});
  const [saving, setSaving] = useState(false);
  const [showNuevaObra, setShowNuevaObra] = useState(false);
  const [showNotasModal, setShowNotasModal] = useState(false);
  const [notasEdit, setNotasEdit] = useState("");
  const [showImportarIA, setShowImportarIA] = useState(false);
  const [enviandoResumen, setEnviandoResumen] = useState(false);
  const [search, setSearch] = useState("");
  const [vista, setVista] = useVista("materiales");
  // Archivos de un material: se suben al elegirlos; los que se quitan se borran recién al guardar
  const [subiendoArch, setSubiendoArch] = useState(false);
  const subidosModal = useRef(new Set());   // subidos en esta edición y todavía no guardados
  const quitadosModal = useRef([]);         // ya guardados que se quitaron en esta edición
  const archRef = useRef(null);
  const [abierto, setAbierto] = useState(null); // material desplegado (muestra sus archivos)
  const [visor, setVisor] = useState(null);
  const [contrastando, setContrastando] = useState(false);
  const [grupoKey, setGrupoKey] = useState(null);     // obra abierta (sus secciones son las solapas del detalle)
  const [creandoSec, setCreandoSec] = useState(null);
  const isAdmin = sesion.rol === "admin";
  const puedeImportar = isAdmin || sesion.rol === "operario";

  async function recargar() {
    // "cargando" arranca en true: las recargas después de guardar no vuelven a tapar la pantalla
    try {
      const d = await getMateriales();
      const lista = d || [];
      setListas(lista);
      if (selected) {
        const upd = lista.find(x => x.id === selected.id);
        if (upd) setSelected(upd);
      }
    } catch (e) { console.error("Error cargando materiales:", e); }
    setCargando(false);
  }

  // Carga inicial al abrir el módulo
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { recargar(); }, []);

  // datos puede ser un objeto o una función que recibe la lista recién leída de la base
  async function guardarLista(id, datos) {
    setSaving(true);
    try {
      await modificarFila("materiales", id, fila => ({ ...(typeof datos === "function" ? datos(fila) : datos), updated_at: new Date().toISOString() }));
      const d = await getMateriales();
      const lista = d || [];
      setListas(lista);
      const upd = lista.find(x => x.id === id);
      if (upd) setSelected(upd);
      setSaving(false);
      sincronizarPanol();   // reservas del pañol al día (estado, cantidad o producto cambiados, material quitado)
      return true;
    } catch (e) { avisar(`Error al guardar. ${e.message || ""}`, { tipo: "error" }); }
    setSaving(false);
    return false;
  }

  function abrirItemModal(item = null) {
    setEditingItem(item ? item.id : null);
    setItemData(item ? { ...item, estado: item.estado || "pendiente", archivos: item.archivos || [] } : { nombre:"", tipo:"", cantidad:"", unidad:"Unidades", modelo:"", material:"", largo:"", ancho:"", espesor:"", color:"", terminacion:"", marca:"", proveedor:"", orden_pedido:"", numero_remito:"", cantidad_recibida:"", notas:"", estado:"pendiente", archivos:[] });
    subidosModal.current = new Set();
    quitadosModal.current = [];
    setShowItemModal(true);
  }

  // Cerrar sin guardar: se borran los archivos que se subieron en esta edición
  function cerrarItemModal() {
    if (subiendoArch) return false;
    for (const p of subidosModal.current) deleteFileAvance(p).catch(() => {});
    subidosModal.current = new Set();
    quitadosModal.current = [];
    setShowItemModal(false);
    setEditingItem(null);
  }

  async function subirArchivosItem(files) {
    if (!files?.length) return;
    setSubiendoArch(true);
    for (const file of files) {
      try {
        const f = await subirArchivo(file, `materiales/${selected.id}`);
        subidosModal.current.add(f.path);
        setItemData(d => ({ ...d, archivos: [...(d.archivos || []), f] }));
      } catch (e) { avisar(`No se pudo subir "${file.name}". ${e.message || ""}`, { tipo: "error" }); }
    }
    setSubiendoArch(false);
  }

  function quitarArchivoItem(path) {
    setItemData(d => ({ ...d, archivos: (d.archivos || []).filter(f => f.path !== path) }));
    if (subidosModal.current.has(path)) { subidosModal.current.delete(path); deleteFileAvance(path).catch(() => {}); }
    else quitadosModal.current.push(path);
  }

  async function guardarItem() {
    if (!itemData.nombre?.trim()) { avisar("Ingresá una descripción.", { tipo: "aviso" }); return; }
    const nuevoId = editingItem ? null : uid();
    const datos = { ...itemData };
    const destino = editingItem && datos._destino && datos._destino !== seccionActual?.key ? seccionesMover.find(x => x.key === datos._destino) : null;
    delete datos._destino;
    if (!datos.stock_ref) delete datos.stock_ref;
    // En stock, el aviso de búsqueda ya no corre
    if (datos.estado === "stock") delete datos.stock_aviso;
    const ok = destino ? await moverItem(editingItem, datos, destino) : await guardarLista(selected.id, l => {
      const items = l.items || [];
      if (editingItem) {
        const idx = items.findIndex(i => i.id === editingItem);
        if (idx >= 0) {
          items[idx] = { ...items[idx], ...datos };
          if (!datos.stock_ref) delete items[idx].stock_ref;
          if (!datos.stock_aviso) delete items[idx].stock_aviso;
        }
      } else {
        items.push({ id: nuevoId, ...datos, estado: datos.stock_ref && datos.estado === "stock" ? "stock" : "pendiente" });
      }
      return { items };
    });
    // Si no se pudo guardar, la ventana queda abierta con lo escrito
    if (!ok) return;
    for (const p of quitadosModal.current) deleteFileAvance(p).catch(() => {});
    subidosModal.current = new Set();
    quitadosModal.current = [];
    setShowItemModal(false);
    setEditingItem(null);
    // Material nuevo sin producto elegido: se busca solo en el pañol
    if (nuevoId && !datos.stock_ref) contrastar([nuevoId], false);
  }

  // Pasa un material (con los cambios del formulario) a otra sección de la misma obra: primero se agrega
  // en la de destino y después se quita de la actual. Sus archivos quedan donde están; la reserva del
  // pañol pasa a la otra lista al sincronizar.
  async function moverItem(itemId, datos, destino) {
    setSaving(true);
    try {
      const destinoLista = await asegurarLista(grupoSel, destino);
      const original = (selected.items || []).find(i => i.id === itemId);
      if (!original) throw new Error("El material ya no está en esta lista. Recargá la página.");
      const movido = { ...original, ...datos };
      if (!datos.stock_ref) delete movido.stock_ref;
      if (!datos.stock_aviso) delete movido.stock_aviso;
      const ahora = new Date().toISOString();
      await modificarFila("materiales", destinoLista.id, l => ({ items: [...(l.items || []).filter(i => i.id !== itemId), movido], updated_at: ahora }));
      await modificarFila("materiales", selected.id, l => ({ items: (l.items || []).filter(i => i.id !== itemId), updated_at: ahora }));
      await recargarLista(selected.id);
      sincronizarPanol();
      avisar(`"${movido.nombre}" pasó a ${destino.label}.`, { tipo: "ok" });
      setSaving(false);
      return true;
    } catch (e) { avisar(`No se pudo pasar el material. ${e.message || ""}`, { tipo: "error" }); }
    setSaving(false);
    return false;
  }

  // Busca en el pañol (StockScanner) y reserva lo que alcanza. itemIds null = todos los "Falta pedir" sin vincular
  async function contrastar(itemIds = null, avisarSiempre = true) {
    const listaId = selected.id;
    if (avisarSiempre) setContrastando(true);
    try {
      const r = await contrastarConPanol(listaId, itemIds);
      if (!r.configurado) { if (avisarSiempre) avisar("El vínculo con el pañol (StockScanner) todavía no está configurado.", { tipo: "aviso" }); return; }
      await recargarLista(listaId);
      if (r.reservados) avisar(`${r.reservados} material${r.reservados !== 1 ? "es" : ""} en stock: quedó reservado en el pañol para esta obra.`, { tipo: "ok" });
      else if (avisarSiempre) avisar(r.revisados ? `Nada para reservar.${r.avisos ? " Fijate los avisos en cada material." : ""}` : "No hay materiales para pedir sin revisar.", { tipo: "info" });
    } catch (e) { avisar(`No se pudo revisar el pañol: ${e.message}`, { tipo: "error" }); }
    finally { if (avisarSiempre) setContrastando(false); }
  }
  async function recargarLista(id) {
    const lista = (await getMateriales()) || [];
    setListas(lista);
    setSelected(sel => sel?.id === id ? (lista.find(x => x.id === id) || sel) : sel);
  }

  async function eliminarItem(itemId) {
    const item = (selected.items || []).find(i => i.id === itemId);
    const nArch = item?.archivos?.length || 0;
    if (!await confirmar(`¿Eliminar este material?${nArch ? ` También se borra${nArch !== 1 ? "n" : ""} su${nArch !== 1 ? "s" : ""} ${nArch} archivo${nArch !== 1 ? "s" : ""}.` : ""}`)) return;
    if (await guardarLista(selected.id, l => ({ items: (l.items || []).filter(i => i.id !== itemId) })))
      for (const f of (item?.archivos || [])) if (f.path) deleteFileAvance(f.path).catch(() => {});
  }

  async function cambiarEstadoItem(itemId, nuevoEstado) {
    await guardarLista(selected.id, l => ({ items: (l.items || []).map(i => i.id === itemId ? { ...i, estado: nuevoEstado } : i) }));
  }

  async function eliminarMaterial(id) {
    if (!await confirmar("¿Eliminar esta obra de Materiales? Esta acción no se puede deshacer.")) return;
    try {
      await deleteMaterialById(id);
      borrarCarpetaStorage(`materiales/${id}`).catch(() => {});
      sincronizarPanol();   // lo reservado para esta obra se libera en el pañol
      setSelected(null);
      await recargar();
    } catch { avisar("Error al eliminar.", { tipo: "error" }); }
  }

  async function crearListaEntrega(e) {
    await insertMaterial({ obra_id: e.id, obra_nombre: e.nombre, obra_lugar: e.lugar, items: [], notas: "" });
    await recargar();
  }

  async function agregarItemsImportados(nuevos) {
    if (!await guardarLista(selected.id, l => ({ items: [...(l.items || []), ...nuevos] }))) throw new Error("No se pudo guardar");
    contrastar(nuevos.map(n => n.id), false);
  }

  async function enviarResumenAhora() {
    setEnviandoResumen(true);
    await enviarAvisoAhora("materiales");
    setEnviandoResumen(false);
  }

  async function vincularEntrega(listaId, obraId) {
    if (!obras.some(o => o.id === obraId)) return;
    await guardarLista(listaId, { obra_id: obraId });
  }

  // Una tarjeta por obra, como en Entregas: adentro, los materiales generales de la obra y los de cada entrega
  // (obras de antes) o los de cada tanda de producción (obras nuevas).
  // Una lista que no es de ninguna obra de Entregas queda sola en su tarjeta (se puede vincular).
  const proyectosVivos = proyectos.filter(p => !p.archivada);
  const proyectoDeLista = l => {
    const e = obras.find(o => o.id === l.obra_id);
    const t = !e && tandas.find(x => x.id === l.obra_id);
    return proyectosVivos.find(p => p.id === (e ? e.proyecto_id : t ? t.obra_id : l.obra_id)) || null;
  };
  const grupos = [];
  const porProyecto = new Map();
  for (const l of listas) {
    const p = proyectoDeLista(l);
    if (p) { porProyecto.set(p.id, [...(porProyecto.get(p.id) || []), l]); continue; }
    const e = entregaDeLista(l, obras, proyectos, tandas);
    grupos.push({ key: `l:${l.id}`, p: null, titulo: l.obra_nombre, lugar: l.obra_lugar, entrega: e, ultimaFecha: e?.fecha || "", todasEntregadas: e?.estado === "terminado",
      secciones: [{ key: l.id, label: l.obra_nombre, e, lista: l }] });
  }
  for (const [pid, ls] of porProyecto) {
    const p = proyectosVivos.find(x => x.id === pid);
    const ents = obras.filter(e => e.proyecto_id === pid).sort((a, b) => (a.fecha || "9999").localeCompare(b.fecha || "9999"));
    grupos.push({ key: `p:${pid}`, p, titulo: p.nombre, lugar: p.lugar, entrega: proximas.get(pid) || null,
      ultimaFecha: ents.reduce((m, e) => (e.fecha || "") > m ? e.fecha : m, ""),
      todasEntregadas: ents.length > 0 && ents.every(e => e.estado === "terminado"),
      secciones: [
        { key: "general", label: "General de la obra", general: true, lista: ls.find(l => l.obra_id === pid) || null },
        ...tandasDeObra(tandas, pid).map(t => ({ key: t.id, label: t.tanda, tanda: t, e: entregaDeTanda(t, obras), lista: ls.find(l => l.obra_id === t.id) || null })),
        // En las obras por tandas, las entregas solo aparecen si ya tenían su lista
        ...ents.filter(e => !tandasDeObra(tandas, pid).length || ls.some(l => l.obra_id === e.id))
          .map(e => ({ key: e.id, label: e.etiqueta || "Entrega", e, lista: ls.find(l => l.obra_id === e.id) || null })),
      ] });
  }
  for (const g of grupos) {
    g.listas = g.secciones.map(x => x.lista).filter(Boolean);
    g.r = resumenMateriales(g.listas.flatMap(l => l.items || []));
  }
  const grupoDeLista = l => grupos.find(g => g.listas.some(x => x.id === l.id));

  const totalCompletas = grupos.filter(g => g.r.completo).length;
  const totalFaltaPedir = grupos.reduce((s, g) => s + g.r.faltaPedir.length, 0);
  const totalFaltaRecibir = grupos.reduce((s, g) => s + g.r.faltaRecibir.length, 0);
  const alertas = alertasMateriales(listas, obras, proyectos, tandas);
  const urgenteGrupo = g => alertas.some(a => g.listas.some(l => l.id === a.lista.id));
  const nombreLista = l => esListaGeneral(l, proyectos, obras) ? `${l.obra_nombre} · General de la obra` : l.obra_nombre;

  // Buscador: por obra (nombre, lugar, notas) o por material (descripción, color, marca, proveedor, N° de pedido o remito...)
  const q = sinAcentos(search.trim());
  const coincide = v => !!v && sinAcentos(v).includes(q);
  const itemCoincide = it => q && CAMPOS_BUSQUEDA_MAT.some(k => coincide(it[k]));
  // Orden: en curso por la próxima entrega (la más cercana arriba), después las sin fecha y al final las ya entregadas
  const grupoOrden = g => g.todasEntregadas ? 2 : g.entrega?.fecha ? 0 : 1;
  const ordenGrupo = (a, b) => {
    const ga = grupoOrden(a.g), gb = grupoOrden(b.g);
    if (ga !== gb) return ga - gb;
    if (ga === 0) return a.g.entrega.fecha.localeCompare(b.g.entrega.fecha);
    if (ga === 2) return b.g.ultimaFecha.localeCompare(a.g.ultimaFecha);
    return (a.g.titulo || "").localeCompare(b.g.titulo || "");
  };
  const visibles = grupos.map(g => ({ g, itemsCoinc: q ? g.secciones.flatMap(x => (x.lista?.items || []).filter(itemCoincide).map(it => ({ it, seccion: g.p ? x.label : "" }))) : [] }))
    .filter(v => !q || coincide(v.g.titulo) || coincide(v.g.lugar) || v.g.listas.some(l => coincide(l.notas) || coincide(l.obra_nombre)) || v.itemsCoinc.length)
    .sort(ordenGrupo);

  // Abrir una obra: en la sección tocada, o en la de la próxima entrega (si no, la primera con materiales)
  function abrirGrupo(g) {
    const sec = g.secciones.find(x => x.lista && x.e && x.e.id === g.entrega?.id) || g.secciones.find(x => x.lista?.items?.length) || g.secciones.find(x => x.lista);
    if (sec) abrirSeccion(g, sec);
  }
  function abrirLista(l) { setGrupoKey(grupoDeLista(l)?.key || null); setSelected(l); }
  // La lista general de la obra (o la de una entrega vieja que no la tenga) se crea la primera vez que se abre
  async function asegurarLista(g, sec) {
    if (sec.lista) return sec.lista;
    const obraId = sec.general ? g.p.id : sec.tanda ? sec.tanda.id : sec.e.id;
    let [fila] = (await sbFetch(`materiales?obra_id=eq.${encodeURIComponent(obraId)}&select=*&limit=1`)) || [];
    if (!fila) [fila] = await insertMaterial(sec.general
      ? { obra_id: obraId, obra_nombre: g.p.nombre, obra_lugar: g.p.lugar || "", items: [], notas: "" }
      : sec.tanda ? { obra_id: obraId, obra_nombre: `${g.p.nombre} · ${sec.tanda.tanda}`, obra_lugar: g.p.lugar || "", items: [], notas: "" }
      : { obra_id: obraId, obra_nombre: sec.e.nombre, obra_lugar: sec.e.lugar, items: [], notas: "" });
    const todas = (await getMateriales()) || [];
    setListas(todas);
    return todas.find(x => x.id === fila.id) || fila;
  }
  async function abrirSeccion(g, sec) {
    setGrupoKey(g.key);
    if (sec.lista) { setSelected(sec.lista); return; }
    setCreandoSec(sec.key);
    try { setSelected(await asegurarLista(g, sec)); }
    catch (e) { avisar(`No se pudo abrir "${sec.label}". ${e.message || ""}`, { tipo: "error" }); }
    setCreandoSec(null);
  }

  const si = { width:"100%", padding:"10px 13px", background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:8, color:"var(--mg-text)", fontFamily:"'Inter', sans-serif", fontSize:13, outline:"none", boxSizing:"border-box" };
  const siSm = { ...si, padding:"8px 10px", fontSize:12 };

  // Secciones de la obra abierta, para pasar un material de una a otra
  const grupoSel = selected ? (grupos.find(x => x.key === grupoKey && x.listas.some(l => l.id === selected.id)) || grupoDeLista(selected)) : null;
  const seccionesMover = grupoSel?.p ? grupoSel.secciones : [];
  const seccionActual = seccionesMover.find(x => x.lista?.id === selected?.id);

  // Datos propios del tipo de material: solo los que corresponden (melamina: medidas de placa, color...;
  // tapacanto: ancho, espesor, metros por rollo; estructura: perfil, material, espesor de pared...).
  // Si un material ya tiene cargado algún otro dato, se muestra igual para no esconderlo.
  const perfil = perfilMaterial(itemData.tipo);
  const camposPerfil = perfil?.campos || {};
  const CAMPOS_TIPO = [...Object.keys(camposPerfil), ...CAMPOS_ESPECIFICOS_MAT.filter(k => !camposPerfil[k] && String(itemData[k] ?? "").trim())]
    .map(k => { const c = camposPerfil[k] || ETIQUETAS_CAMPO_MAT[k]; return { key:k, label:c.label, type: c.opts ? "combo" : "text", opts:c.opts, ph:c.ph }; });
  const CAMPOS_PEDIDO = [
    { key:"proveedor",   label:"Proveedor",            type:"text",   ph:"Ej: Maderería Centro", soloPedir:true },
    { key:"estado",      label:"Estado del pedido",    type:"select", opts:ESTADOS_MAT_PEDIR.map(v=>({v,l:ESTADOS_MAT[v]})), isObj:true, soloPedir:true, soloEditar:true },
    { key:"cantidad_recibida", label:"Cantidad que llegó", type:"text", ph:"Ej: 3", soloParcial:true },
    { key:"orden_pedido",  label:"N° de pedido",       type:"text",   ph:"Ej: OP-0051", soloPedir:true },
    { key:"numero_remito", label:"N° de remito",       type:"text",   ph:"Ej: R-0001234", soloPedir:true },
    { key:"notas",       label:"Notas adicionales",    type:"text",   ph:"Observaciones...", full:true },
  ].filter(f => (!f.soloPedir || itemData.estado !== "stock") && (!f.soloParcial || itemData.estado === "parcial") && (!f.soloEditar || editingItem));
  // Unidades: primero las que se usan para este tipo
  const unidadesSugeridas = perfil?.id !== "general" && perfil ? perfil.unidades : [];
  const unidadesOtras = UNIDADES.filter(u => !unidadesSugeridas.includes(u));
  const unidadPropia = itemData.unidad && !UNIDADES.includes(itemData.unidad) ? itemData.unidad : "";

  // Al cambiar el tipo: se borran los datos que el tipo nuevo no usa y se pone su unidad habitual
  // (si la unidad estaba sin tocar)
  function cambiarTipo(tipo) {
    setItemData(d => {
      const antes = perfilMaterial(d.tipo), ahora = perfilMaterial(tipo);
      const n = { ...d, tipo };
      if (ahora && ahora.id !== "general") for (const k of CAMPOS_ESPECIFICOS_MAT) if (!ahora.campos[k]) n[k] = "";
      if (ahora && (!d.unidad || d.unidad === "Unidades" || d.unidad === antes?.unidades?.[0])) n.unidad = ahora.unidades[0];
      return n;
    });
  }

  const lblCampo = { display:"block", fontSize:12, fontWeight:600, color:"var(--mg-text-2)", marginBottom:5 };
  function renderCampo(f) {
    return (
      <div key={f.key} style={{ gridColumn: f.full ? "1 / -1" : "auto" }}>
        <label style={lblCampo}>{f.label}</label>
        {f.type === "combo" ? (
          <>
            <input list={`mat-opts-${f.key}`} value={itemData[f.key]||""} onChange={e => setItemData(d=>({...d,[f.key]:e.target.value}))} style={siSm} placeholder={f.ph||""} />
            <datalist id={`mat-opts-${f.key}`}>{f.opts.map(o => <option key={o} value={o} />)}</datalist>
          </>
        ) : f.type === "select" ? (
          <select value={itemData[f.key]||""} onChange={e => setItemData(d=>({...d,[f.key]:e.target.value}))} style={siSm}>
            <option value="">— Seleccionar —</option>
            {f.isObj ? f.opts.map(o=><option key={o.v} value={o.v}>{o.l}</option>) : f.opts.map(o=><option key={o} value={o}>{o}</option>)}
          </select>
        ) : (
          <input type={f.type} value={itemData[f.key]||""} style={siSm} placeholder={f.ph||""}
            onChange={e => { const v = e.target.value; setItemData(d => ({ ...d, [f.key]: v })); }} />
        )}
      </div>
    );
  }

  return (
    <div>
      {/* STATS */}
      <div className="grid-numeros" style={{ display:"grid", gridTemplateColumns:"repeat(4,1fr)", gap:14, marginBottom:32 }}>
        {[
          { num:grupos.length,     label:"Total obras",                   color:"var(--mg-ok)", border:"var(--mg-ok-line)" },
          { num:totalCompletas,    label:"Obras con materiales completos", color:"var(--mg-ok)", border:"var(--mg-ok-line)" },
          { num:totalFaltaPedir,   label:"Materiales que falta pedir",    color:"var(--mg-warn)", border:"var(--mg-warn-line)" },
          { num:totalFaltaRecibir, label:"Materiales que falta recibir",  color:"var(--mg-accent)", border:"var(--mg-accent-soft)" },
        ].map((s,i) => (
          <div key={i} style={{ background:"var(--mg-surface)", border:`1px solid ${s.border}`, borderRadius:12, padding:"20px 20px 18px", animation:`fadeUp 0.35s ease ${i*0.06}s both` }}>
            <div style={{ fontFamily:"'Sora', sans-serif", fontSize:32, fontWeight:800, color:s.color, lineHeight:1 }}>{s.num}</div>
            <div style={{ fontSize:12, color:"var(--mg-text-3)", fontWeight:500, marginTop:6 }}>{s.label}</div>
          </div>
        ))}
      </div>

      {/* ALERTAS: entrega próxima con materiales faltantes */}
      {alertas.length > 0 && (
        <div style={{ background:"var(--mg-bad-soft)", border:"1px solid var(--mg-bad-line)", borderRadius:12, padding:"14px 18px", marginBottom:24 }}>
          <div style={{ fontFamily:"'Sora', sans-serif", fontSize:14, fontWeight:700, color:"var(--mg-bad)", marginBottom:8 }}>
            <Icono n="alerta" /> {alertas.length} obra{alertas.length!==1?"s":""} con entrega en {DIAS_ALERTA_MAT} días o menos y materiales faltantes
          </div>
          {alertas.map(a => (
            <div key={a.lista.id} onClick={() => abrirLista(a.lista)}
              style={{ padding:"8px 0", borderTop:"1px solid var(--mg-bad-soft)", cursor:"pointer", fontSize:12, color:"var(--mg-bad-strong)" }}>
              <strong style={{ fontSize:13 }}>{nombreLista(a.lista)}</strong>
              <span style={{ marginLeft:8, fontWeight:700, color:"var(--mg-bad)" }}><Icono n="calendario" /> {fmtDateAixa(a.entrega.fecha)} · {textoDiasEntrega(a.dias)}</span>
              {a.faltaPedir.length > 0 && <div style={{ marginTop:3 }}><Icono n="carrito" /> <strong>Falta pedir:</strong> {a.faltaPedir.map(detalleFaltante).join(" · ")}</div>}
              {a.faltaRecibir.length > 0 && <div style={{ marginTop:2 }}><Icono n="camion" /> <strong>Falta recibir:</strong> {a.faltaRecibir.map(detalleFaltante).join(" · ")}</div>}
            </div>
          ))}
        </div>
      )}

      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:20, flexWrap:"wrap", gap:10 }}>
        <h2 style={{ fontFamily:"'Sora', sans-serif", fontSize:18, fontWeight:700, color:"var(--mg-text)", margin:0 }}>Materiales por obra</h2>
        <div style={{ flex:1 }} />
        {isAdmin && (
          <button onClick={enviarResumenAhora} disabled={enviandoResumen} title="El aviso de materiales faltantes sale solo todos los días a las 8:00 cuando hay algo para avisar. Este botón lo manda ahora."
            style={{ padding:"9px 14px", marginRight:8, background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:8, color:"var(--mg-text-2)", fontSize:12, fontWeight:600, cursor: enviandoResumen ? "not-allowed" : "pointer" }}>
            {enviandoResumen ? "Enviando..." : <><Icono n="mail" /> Enviar aviso de materiales ahora</>}
          </button>
        )}
        {isAdmin && <UltimoAviso tipo="materiales" />}
        <button onClick={() => setShowNuevaObra(true)} title="Para entregas que todavía no están acá. Las nuevas se agregan solas al crearlas en Entregas."
          style={{ padding:"9px 18px", background:"var(--mg-text)", border:"none", borderRadius:8, color:"var(--mg-on-ink)", fontSize:13, fontWeight:600, cursor:"pointer" }}>
          <Icono n="link" /> Vincular entrega
        </button>
      </div>

      {listas.length > 0 && (
        <div style={{ display:"flex", gap:10, marginBottom:20, flexWrap:"wrap", alignItems:"center" }}>
          <div style={{ position:"relative", flex:"1 1 260px", maxWidth:420 }}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ color:"var(--mg-text-4)",  position:"absolute", left:12, top:"50%", transform:"translateY(-50%)" }}><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar obra, material, color, proveedor, N° de pedido..."
              style={{ width:"100%", padding:"9px 32px 9px 36px", background:"var(--mg-surface)", border:"1px solid var(--mg-line)", borderRadius:8, color:"var(--mg-text)", fontFamily:"'Inter', sans-serif", fontSize:13, outline:"none", boxSizing:"border-box" }} />
            {search && <button onClick={() => setSearch("")} style={{ position:"absolute", right:8, top:"50%", transform:"translateY(-50%)", background:"none", border:"none", color:"var(--mg-text-4)", cursor:"pointer", fontSize:14, padding:2 }}><Icono n="cerrar" /></button>}
          </div>
          {q && <span style={{ fontSize:12, color:"var(--mg-text-4)" }}>{visibles.length} obra{visibles.length !== 1 ? "s" : ""}</span>}
          <div style={{ marginLeft:"auto" }}><SelectorVista vista={vista} onCambio={setVista} /></div>
        </div>
      )}

      {cargando ? (
        <div style={{ textAlign:"center", padding:60, color:"var(--mg-text-4)", fontSize:13 }}>Cargando...</div>
      ) : listas.length === 0 ? (
        <div style={{ textAlign:"center", padding:"80px 20px", background:"var(--mg-surface)", borderRadius:16, border:"1px solid var(--mg-line)" }}>
          <div style={{ fontSize:32, marginBottom:12 }}><Icono n="madera" /></div>
          <div style={{ fontSize:13, color:"var(--mg-text-4)" }}>Sin obras. Se crean automáticamente al crear obras en Entregas.</div>
        </div>
      ) : visibles.length === 0 ? (
        <div style={{ textAlign:"center", padding:"60px 20px", background:"var(--mg-surface)", borderRadius:16, border:"1px solid var(--mg-line)" }}>
          <div style={{ fontSize:28, marginBottom:10 }}><Icono n="buscar" /></div>
          <div style={{ fontSize:13, color:"var(--mg-text-4)" }}>Ninguna obra ni material coincide con "{search.trim()}".</div>
        </div>
      ) : vista === "tabla" ? (
        <TablaOrdenable filas={visibles.map(v => ({ ...v, id: v.g.key }))} onFila={v => abrirGrupo(v.g)}
          ordenInicial={{ clave: "orden", asc: true }}
          columnas={[
            { clave: "orden", titulo: "Próxima entrega", valor: v => visibles.findIndex(x => x.g.key === v.g.key), celda: v => v.g.entrega?.fecha && !v.g.todasEntregadas ? <>{fmtDateAixa(v.g.entrega.fecha)}{v.g.p && <div style={{ fontSize:11, color:"var(--mg-text-4)" }}>{v.g.entrega.etiqueta || "Entrega"}</div>}</> : v.g.todasEntregadas ? <span style={{ color:"var(--mg-text-4)" }}>Entregada</span> : <span style={{ color:"var(--mg-text-4)" }}>Sin fecha</span> },
            { clave: "obra", titulo: "Obra", valor: v => v.g.titulo, celda: v => <><b>{v.g.titulo}</b>{v.g.p && <div style={{ fontSize:11, color:"var(--mg-text-4)" }}>{v.g.secciones.length - 1} entrega{v.g.secciones.length !== 2 ? "s" : ""}</div>}</> },
            { clave: "items", titulo: "Ítems", alinear: "right", valor: v => v.g.listas.reduce((n, l) => n + (l.items || []).length, 0) },
            { clave: "pedir", titulo: "Falta pedir", alinear: "right", valor: v => v.g.r.faltaPedir.length, celda: v => v.g.r.faltaPedir.length ? <span style={{ color:"var(--mg-warn)", fontWeight:700 }}>{v.g.r.faltaPedir.length}</span> : "—" },
            { clave: "recibir", titulo: "Falta recibir", alinear: "right", valor: v => v.g.r.faltaRecibir.length, celda: v => v.g.r.faltaRecibir.length ? <span style={{ color:"var(--mg-accent)", fontWeight:700 }}>{v.g.r.faltaRecibir.length}</span> : "—" },
            { clave: "estado", titulo: "Estado", valor: v => urgenteGrupo(v.g) ? 0 : v.g.r.completo ? 2 : 1,
              celda: v => urgenteGrupo(v.g) ? <span style={{ color:"var(--mg-bad)", fontWeight:600 }}><Icono n="alerta" /> Faltan y la entrega está cerca</span>
                : v.g.r.completo ? <span style={{ color:"var(--mg-ok)", fontWeight:600 }}><Icono n="check" /> Completo</span>
                : !v.g.listas.some(l => (l.items || []).length) ? <span style={{ color:"var(--mg-text-4)" }}>Sin materiales cargados</span> : "En curso" },
          ]} />
      ) : (
        <div className="grid-tarjetas" style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill, minmax(300px, 1fr))", gap:16 }}>
          {visibles.map(({ g, itemsCoinc }, pos) => {
            const r = g.r;
            const nItems = g.listas.reduce((n, l) => n + (l.items || []).length, 0);
            const pct = nItems ? Math.round((r.stock + r.recibidos)/nItems*100) : 0;
            const urgente = urgenteGrupo(g);
            const entrega = g.entrega;
            return (
              <div key={g.key} onClick={() => abrirGrupo(g)}
                style={{ background:"var(--mg-surface)", border:`1px solid ${urgente?"var(--mg-bad-line)":r.completo?"var(--mg-ok-line)":"var(--mg-line)"}`, borderRadius:14, overflow:"hidden", cursor:"pointer", animation:`fadeUp 0.35s ease ${pos*0.04}s both`, boxShadow:"0 1px 4px rgba(26,43,74,0.05)" }}>
                <div style={{ height:4, background: urgente?"var(--mg-bad)":r.completo?"var(--mg-ok)":pct>0?"var(--mg-warn)":"var(--mg-line-strong)" }} />
                <div style={{ padding:"18px 18px 16px" }}>
                  <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", marginBottom:8 }}>
                    <div style={{ fontFamily:"'Sora', sans-serif", fontSize:15, fontWeight:700, color:"var(--mg-text)", flex:1, lineHeight:1.35, paddingRight:8 }}>{g.titulo}</div>
                    <div style={{ fontSize:11, fontWeight:700, padding:"3px 9px", borderRadius:6, background:"var(--mg-ok-soft)", color:"var(--mg-ok)", border:"1px solid var(--mg-ok-line)", whiteSpace:"nowrap" }}>{nItems} ítem{nItems!==1?"s":""}</div>
                  </div>
                  {g.lugar && <div style={{ fontSize:12, color:"var(--mg-text-3)", marginBottom:6 }}><Icono n="ubicacion" /> {g.lugar}</div>}
                  {entrega?.fecha && entrega.estado !== "terminado" && (
                    <div style={{ fontSize:12, color: urgente?"var(--mg-bad)":"var(--mg-text-3)", fontWeight: urgente?700:400, marginBottom:8 }}><Icono n="calendario" /> {g.p ? `Próxima: ${entrega.etiqueta || "entrega"}` : "Entrega"} {fmtDateAixa(entrega.fecha)} · {textoDiasEntrega(diasHastaFecha(entrega.fecha))}</div>
                  )}
                  {nItems === 0 ? (
                    <div style={{ fontSize:12, color:"var(--mg-text-4)" }}>Sin materiales cargados</div>
                  ) : (
                    <>
                      <div style={{ display:"flex", gap:5, flexWrap:"wrap", marginBottom:8 }}>
                        {r.completo
                          ? <div style={{ fontSize:11, fontWeight:700, padding:"2px 8px", borderRadius:5, background:"var(--mg-ok-soft)", color:"var(--mg-ok)", border:"1px solid var(--mg-ok-line)" }}><Icono n="checkCirculo" /> Todos los materiales disponibles</div>
                          : <>
                              {r.faltaPedir.length>0&&<div style={{ fontSize:11, fontWeight:600, padding:"2px 8px", borderRadius:5, background:"var(--mg-warn-soft)", color:"var(--mg-warn)", border:"1px solid var(--mg-warn-line)" }}><Icono n="carrito" /> Falta pedir {r.faltaPedir.length}</div>}
                              {r.faltaRecibir.length>0&&<div style={{ fontSize:11, fontWeight:600, padding:"2px 8px", borderRadius:5, background:"var(--mg-accent-soft)", color:"var(--mg-accent)", border:"1px solid var(--mg-accent-line)" }}><Icono n="camion" /> Falta recibir {r.faltaRecibir.length}</div>}
                            </>}
                        {r.stock>0&&<div style={{ fontSize:11, padding:"2px 8px", borderRadius:5, background:"var(--mg-violeta-soft)", color:"var(--mg-violeta)", border:"1px solid var(--mg-violeta-line)" }}>{r.stock} en stock</div>}
                      </div>
                      <div style={{ height:6, background:"var(--mg-surface-3)", borderRadius:99, overflow:"hidden" }}>
                        <div style={{ height:"100%", width:`${pct}%`, background: pct===100?"var(--mg-ok)":"var(--mg-ok)", borderRadius:99, transition:"width 0.4s" }} />
                      </div>
                      <div style={{ fontSize:11, color:"var(--mg-text-4)", marginTop:4, textAlign:"right" }}>{pct}% disponible</div>
                    </>
                  )}
                  {/* General de la obra y cada entrega: tocando una se abre directo en esa */}
                  {g.p && (
                    <div style={{ marginTop:10, borderTop:"1px solid var(--mg-surface-3)" }}>
                      {g.secciones.map(sec => {
                        const its = sec.lista?.items || [];
                        const rs = resumenMateriales(its);
                        const entregada = sec.e?.estado === "terminado";
                        return (
                          <div key={sec.key} onClick={e => { e.stopPropagation(); abrirSeccion(g, sec); }} title={`Ver los materiales de "${sec.label}"`}
                            style={{ display:"flex", alignItems:"center", gap:8, padding:"7px 4px", borderBottom:"1px solid var(--mg-surface-2)", fontSize:12, opacity: entregada ? 0.6 : 1 }}
                            onMouseEnter={e => e.currentTarget.style.background = "var(--mg-surface-2)"} onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
                            <span style={{ flex:1, minWidth:0, fontWeight: sec.general ? 700 : 600, color:"var(--mg-text)", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>
                              {sec.label}{sec.e && <span style={{ fontWeight:400, color:"var(--mg-text-4)" }}> · {entregada ? "entregada" : sec.e.fecha ? fmtDateAixa(sec.e.fecha) : "sin fecha"}</span>}
                            </span>
                            <span style={{ flexShrink:0, color: !its.length ? "var(--mg-line-strong)" : rs.completo ? "var(--mg-ok)" : "var(--mg-warn)", fontWeight:600 }}>
                              {creandoSec === sec.key ? "Abriendo..." : !its.length ? "—" : rs.completo ? <><Icono n="check" /> {its.length}</> : [rs.faltaPedir.length && `${rs.faltaPedir.length} pedir`, rs.faltaRecibir.length && `${rs.faltaRecibir.length} recibir`].filter(Boolean).join(" · ") || `${its.length}`}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {itemsCoinc.length > 0 && (
                    <div style={{ marginTop:10, padding:"8px 10px", background:"var(--mg-warn-soft)", border:"1px solid var(--mg-warn-line)", borderRadius:8, fontSize:12, color:"var(--mg-warn-strong)" }}>
                      <div style={{ fontWeight:700, marginBottom:4 }}><Icono n="buscar" /> {itemsCoinc.length} material{itemsCoinc.length !== 1 ? "es" : ""} coincide{itemsCoinc.length !== 1 ? "n" : ""}:</div>
                      {itemsCoinc.slice(0, 4).map(({ it, seccion }) => (
                        <div key={it.id} style={{ display:"flex", justifyContent:"space-between", gap:8, padding:"2px 0" }}>
                          <span style={{ overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{[it.nombre, it.color, it.proveedor, seccion].filter(Boolean).join(" · ")}</span>
                          <span style={{ flexShrink:0, fontWeight:600, color:(ESTADO_MAT_COLORS[it.estado] || ESTADO_MAT_COLORS.pendiente).text }}>{ESTADOS_MAT[it.estado || "pendiente"]}</span>
                        </div>
                      ))}
                      {itemsCoinc.length > 4 && <div style={{ color:"var(--mg-warn-strong)", marginTop:2 }}>y {itemsCoinc.length - 4} más…</div>}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* DETALLE */}
      {selected && (() => {
        const items = selected.items || [];
        const r = resumenMateriales(items);
        const pct = items.length ? Math.round((r.stock + r.recibidos)/items.length*100) : 0;
        const entrega = entregaDeLista(selected, obras, proyectos, tandas);
        const esGeneral = esListaGeneral(selected, proyectos, obras);
        const tandaSel = tandas.find(t => t.id === selected.obra_id);
        const entregada = listaEntregada(selected, entregas, tandas);
        const g = grupos.find(x => x.key === grupoKey && x.listas.some(l => l.id === selected.id)) || grupoDeLista(selected);
        const diasEntrega = entrega?.fecha ? diasHastaFecha(entrega.fecha) : null;
        const urgente = diasEntrega !== null && entrega.estado !== "terminado" && diasEntrega <= DIAS_ALERTA_MAT && !r.completo && items.length > 0;
        const obrasVinculables = obras.filter(o => o.estado !== "terminado").sort((a,b) => (a.nombre||"").localeCompare(b.nombre||""));
        return (
          <div onClick={e => e.target===e.currentTarget&&setSelected(null)} className="modal-fondo"
            style={{ position:"fixed", inset:0, background:"rgba(15,23,42,0.6)", backdropFilter:"blur(4px)", zIndex:200, display:"flex", alignItems:"center", justifyContent:"center", padding:16 }}>
            <CerrarConAtras onClose={() => setSelected(null)} />
            <div className="modal-caja" style={{ background:"var(--mg-surface)", borderRadius:14, width:"100%", maxWidth:860, maxHeight:"92vh", overflowY:"auto", boxShadow:"0 24px 60px rgba(15,23,42,0.2)", display:"flex", flexDirection:"column" }}>
              {/* Header */}
              <div style={{ padding:"18px 24px", borderBottom:"1px solid var(--mg-surface-3)", position:"sticky", top:0, background:"var(--mg-surface)", zIndex:10 }}>
                <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start" }}>
                  <div>
                    <h2 style={{ fontFamily:"'Sora', sans-serif", fontSize:17, fontWeight:700, color:"var(--mg-text)", margin:0 }}>{g?.p ? g.p.nombre : selected.obra_nombre}</h2>
                    {(g?.p ? g.p.lugar : selected.obra_lugar) && <div style={{ fontSize:12, color:"var(--mg-text-4)", marginTop:2 }}><Icono n="ubicacion" /> {g?.p ? g.p.lugar : selected.obra_lugar}</div>}
                  </div>
                  <div style={{ display:"flex", gap:8, alignItems:"center", flexWrap:"wrap", justifyContent:"flex-end" }}>
                    <button onClick={() => { setNotasEdit(selected.notas||""); setShowNotasModal(true); }}
                      style={{ padding:"7px 12px", background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:8, color:"var(--mg-text-3)", fontSize:12, cursor:"pointer" }}><Icono n="nota" /> Notas</button>
                    <button onClick={() => generarPDFMateriales(esGeneral ? { ...selected, obra_nombre: `${selected.obra_nombre} — General de la obra` } : selected, entrega)}
                      style={{ padding:"7px 14px", background:"var(--mg-ok)", border:"none", borderRadius:8, color:"var(--mg-on-ink)", fontSize:12, fontWeight:600, cursor:"pointer" }}><Icono n="descargar" /> PDF</button>
                    {puedeImportar && <button onClick={() => setShowImportarIA(true)}
                      style={{ padding:"7px 14px", background:"var(--mg-violeta-soft)", border:"1px solid var(--mg-violeta-line)", borderRadius:8, color:"var(--mg-violeta)", fontSize:12, fontWeight:600, cursor:"pointer" }}><Icono n="ia" /> Cargar con Claude</button>}
                    <button onClick={() => contrastar()} disabled={contrastando} title="Busca en el inventario del pañol (StockScanner) los materiales que figuran como Falta pedir y reserva para esta obra los que hay"
                      style={{ padding:"7px 12px", background:"var(--mg-violeta-soft)", border:"1px solid var(--mg-violeta-line)", borderRadius:8, color:"var(--mg-violeta)", fontSize:12, fontWeight:600, cursor: contrastando ? "wait" : "pointer" }}>
                      {contrastando ? "Revisando..." : <><Icono n="paquete" /> Revisar en pañol</>}
                    </button>
                    <button onClick={() => abrirItemModal()}
                      style={{ padding:"7px 14px", background:"var(--mg-text)", border:"none", borderRadius:8, color:"var(--mg-on-ink)", fontSize:12, fontWeight:600, cursor:"pointer" }}>+ Agregar</button>
                    {/* Los materiales de una entrega se archivan o eliminan desde Entregas */}
                    {!existentes.has(selected.obra_id) && !esGeneral && <button onClick={() => eliminarMaterial(selected.id)}
                      style={{ padding:"7px 12px", background:"var(--mg-bad-soft)", border:"1px solid var(--mg-bad-line)", borderRadius:8, color:"var(--mg-bad)", fontSize:12, fontWeight:600, cursor:"pointer" }}
                      onMouseEnter={e=>e.currentTarget.style.background="var(--mg-bad-soft)"} onMouseLeave={e=>e.currentTarget.style.background="var(--mg-bad-soft)"}>
                      <Icono n="basura" /> Eliminar
                    </button>}
                    <BotonFicha entrega={g?.p ? { proyecto_id: g.p.id, nombre: g.p.nombre } : entrega} />
                    <button onClick={() => setSelected(null)} style={{ background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:8, width:34, height:34, display:"flex", alignItems:"center", justifyContent:"center", cursor:"pointer", color:"var(--mg-text-3)", fontSize:16 }}><Icono n="cerrar" /></button>
                  </div>
                </div>
                {/* Secciones de la obra: los materiales generales y los de cada entrega */}
                {g?.p && (
                  <div role="tablist" style={{ display:"flex", gap:6, marginTop:12, flexWrap:"wrap" }}>
                    {g.secciones.map(sec => {
                      const activo = sec.lista?.id === selected.id;
                      const its = sec.lista?.items || [];
                      const rs = resumenMateriales(its);
                      const faltan = rs.faltaPedir.length + rs.faltaRecibir.length;
                      return (
                        <button key={sec.key} role="tab" aria-selected={activo} onClick={() => !activo && abrirSeccion(g, sec)} disabled={!!creandoSec}
                          title={sec.general ? "Materiales de la obra en general, que no son de una entrega en particular" : `Materiales de ${sec.label}`}
                          style={{ padding:"6px 11px", borderRadius:8, border:`1px solid ${activo ? "var(--mg-text)" : "var(--mg-line)"}`, background: activo ? "var(--mg-text)" : "var(--mg-surface-2)", color: activo ? "var(--mg-on-ink)" : "var(--mg-text-2)", fontSize:12, fontWeight:600, cursor: creandoSec ? "wait" : "pointer", display:"inline-flex", alignItems:"center", gap:6, fontFamily:"'Inter', sans-serif" }}>
                          {sec.label}
                          {sec.e && <span style={{ fontWeight:400, opacity:0.75 }}>{sec.e.estado === "terminado" ? "entregada" : sec.e.fecha ? fmtDateAixa(sec.e.fecha).slice(0, 5) : "sin fecha"}</span>}
                          {creandoSec === sec.key ? <span>…</span> : its.length > 0 && (
                            <span style={{ fontSize:10, fontWeight:700, padding:"1px 6px", borderRadius:99, background: faltan ? "var(--mg-warn-soft)" : "var(--mg-ok-soft)", color: faltan ? "var(--mg-warn)" : "var(--mg-ok-strong)" }}>{faltan ? `faltan ${faltan}` : <Icono n="check" />}</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
                {/* Entrega (desde Entregas) */}
                <div style={{ display:"flex", alignItems:"center", gap:8, marginTop:10, fontSize:12, color:"var(--mg-text-3)", flexWrap:"wrap" }}>
                  {tandaSel ? (
                    <span style={{ color: urgente?"var(--mg-bad)":"var(--mg-text-3)", fontWeight: urgente?700:500 }}>
                      <Icono n="fabrica" /> Tanda de producción "{tandaSel.tanda}" · <Icono n="calendario" /> {entrega
                        ? <>va con {entrega.etiqueta || "la entrega"} del {fmtDateAixa(entrega.fecha)} · {textoDiasEntrega(diasEntrega)}</>
                        : "sin entregas pendientes con fecha: no se avisa por fecha"}
                      {entregada && <span style={{ fontWeight:400 }}> · lo reservado en el pañol ya se descontó</span>}
                    </span>
                  ) : esGeneral ? (
                    <span style={{ color: urgente?"var(--mg-bad)":"var(--mg-text-3)", fontWeight: urgente?700:500 }}>
                      <Icono n="calendario" /> {entrega
                        ? <>Avisa con la próxima entrega: {entrega.etiqueta || "entrega"} el {fmtDateAixa(entrega.fecha)} · {textoDiasEntrega(diasEntrega)}</>
                        : "No hay entregas pendientes con fecha: no se avisa por fecha"}
                      {entregada && <span style={{ fontWeight:400 }}> · lo reservado en el pañol se descontó con la primera entrega</span>}
                    </span>
                  ) : entrega ? (
                    <span style={{ color: urgente?"var(--mg-bad)":"var(--mg-text-3)", fontWeight: urgente?700:500 }}>
                      <Icono n="calendario" /> Entrega: {entrega.fecha ? `${fmtDateAixa(entrega.fecha)}${entrega.estado !== "terminado" ? ` · ${textoDiasEntrega(diasEntrega)}` : " · entregada"}` : "sin fecha cargada en Entregas"}
                    </span>
                  ) : (
                    <>
                      <span><Icono n="calendario" /> Sin vincular a una obra de Entregas (no se puede alertar por fecha):</span>
                      <select value="" onChange={e => e.target.value && vincularEntrega(selected.id, e.target.value)} disabled={saving}
                        style={{ padding:"4px 8px", borderRadius:6, border:"1px solid var(--mg-line)", background:"var(--mg-surface-2)", color:"var(--mg-text)", fontSize:12, outline:"none" }}>
                        <option value="">— Vincular con… —</option>
                        {obrasVinculables.map(o => <option key={o.id} value={o.id}>{o.nombre}{o.fecha ? ` (${fmtDateAixa(o.fecha)})` : ""}</option>)}
                      </select>
                    </>
                  )}
                </div>
              </div>

              {/* Control general */}
              {items.length > 0 && (
                <div style={{ margin:"14px 24px 0", padding:"12px 16px", borderRadius:10,
                  background: r.completo?"var(--mg-ok-soft)":urgente?"var(--mg-bad-soft)":"var(--mg-warn-soft)",
                  border:`1px solid ${r.completo?"var(--mg-ok-line)":urgente?"var(--mg-bad-line)":"var(--mg-warn-line)"}` }}>
                  {r.completo ? (
                    <div style={{ fontSize:13, fontWeight:700, color:"var(--mg-ok)" }}><Icono n="checkCirculo" /> Están todos los materiales {esGeneral ? "generales de la obra" : tandaSel ? "de esta tanda" : g?.p ? "de esta entrega" : "para esta obra"} <span style={{ fontWeight:400 }}>({r.stock} en stock, {r.recibidos} recibidos)</span></div>
                  ) : (
                    <>
                      <div style={{ fontSize:13, fontWeight:700, color: urgente?"var(--mg-bad)":"var(--mg-warn)", marginBottom:6 }}>
                        <Icono n="alerta" /> {urgente ? `Faltan materiales y la entrega es en ${diasEntrega <= 0 ? "0" : diasEntrega} día${diasEntrega===1?"":"s"}${diasEntrega < 0 ? " (vencida)" : ""}` : "Faltan materiales"}
                      </div>
                      {r.faltaPedir.length > 0 && <div style={{ fontSize:12, color:"var(--mg-warn-strong)", marginBottom:3 }}><Icono n="carrito" /> <strong>Falta pedir ({r.faltaPedir.length}):</strong> {r.faltaPedir.map(detalleFaltante).join(" · ")}</div>}
                      {r.faltaRecibir.length > 0 && <div style={{ fontSize:12, color:"var(--mg-accent-strong)" }}><Icono n="camion" /> <strong>Falta recibir ({r.faltaRecibir.length}):</strong> {r.faltaRecibir.map(it => `${detalleFaltante(it)}${it.proveedor ? ` — ${it.proveedor}` : ""}${it.orden_pedido ? ` (ped. ${it.orden_pedido})` : ""}`).join(" · ")}</div>}
                    </>
                  )}
                </div>
              )}

              {/* Progress bar */}
              {items.length > 0 && (
                <div style={{ padding:"10px 24px 0", background:"var(--mg-surface)" }}>
                  <div style={{ display:"flex", justifyContent:"space-between", fontSize:11, color:"var(--mg-text-4)", marginBottom:4 }}>
                    <span>{items.length} ítem{items.length!==1?"s":""} cargados</span>
                    <span>{pct}% disponible (en stock o recibido)</span>
                  </div>
                  <div style={{ height:6, background:"var(--mg-surface-3)", borderRadius:99, overflow:"hidden", marginBottom:12 }}>
                    <div style={{ height:"100%", width:`${pct}%`, background: pct===100?"var(--mg-ok)":"var(--mg-ok)", borderRadius:99, transition:"width 0.4s" }} />
                  </div>
                </div>
              )}

              {/* Items list */}
              <div style={{ padding:"12px 24px 24px", flex:1 }}>
                {items.length === 0 ? (
                  <div style={{ textAlign:"center", padding:"48px 20px", color:"var(--mg-text-4)", fontSize:13 }}>
                    <div style={{ fontSize:28, marginBottom:10 }}><Icono n="madera" /></div>
                    Sin materiales cargados. Hacé clic en "+ Agregar" para empezar.
                  </div>
                ) : (
                  <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
                    {items.map(it => {
                      const ec = ESTADO_MAT_COLORS[it.estado] || ESTADO_MAT_COLORS.pendiente;
                      const medidas = detalleMedidas(it);
                      const ok = it.estado==="recibido" || it.estado==="stock";
                      const buscado = itemCoincide(it);
                      const archivos = it.archivos || [];
                      const desplegado = abierto === it.id;
                      return (
                        <div key={it.id} onClick={() => setAbierto(desplegado ? null : it.id)} title={desplegado ? "Tocá para cerrar" : "Tocá para ver los archivos"}
                          style={{ background: ok?"var(--mg-ok-soft)":"var(--mg-surface-2)", border:`1px solid ${buscado?"var(--mg-warn)":desplegado?"var(--mg-text-4)":ok?"var(--mg-ok-line)":"var(--mg-line)"}`, boxShadow: buscado?"0 0 0 2px var(--mg-warn-line)":"none", borderRadius:10, padding:"14px 16px", cursor:"pointer" }}>
                          <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", gap:10 }}>
                            <div style={{ flex:1 }}>
                              <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:6 }}>
                                <div style={{ fontFamily:"'Sora', sans-serif", fontSize:14, fontWeight:700, color:"var(--mg-text)" }}>{it.nombre}</div>
                                {it.tipo && <div style={{ fontSize:11, padding:"2px 8px", borderRadius:5, background:"var(--mg-surface-3)", color:"var(--mg-text-2)", border:"1px solid var(--mg-line)" }}>{it.tipo}</div>}
                              </div>
                              <div style={{ display:"flex", flexWrap:"wrap", gap:12, fontSize:12, color:"var(--mg-text-3)" }}>
                                {(it.cantidad||it.unidad) && <span><Icono n="paquete" /> {it.cantidad} {it.unidad}</span>}
                                {medidas && <span><Icono n="regla" /> {medidas}</span>}
                                {it.color && <span><Icono n="paleta" /> {it.color}</span>}
                                {it.terminacion && <span><Icono n="ia" /> {it.terminacion}</span>}
                                {it.marca && <span><Icono n="etiqueta" /> {it.marca}</span>}
                                {it.proveedor && <span><Icono n="tienda" /> {it.proveedor}</span>}
                                {it.orden_pedido && <span><Icono n="lista" /> Pedido {it.orden_pedido}</span>}
                                {it.numero_remito && <span><Icono n="recibo" /> Remito {it.numero_remito}</span>}
                                {it.estado === "parcial" && <span style={{ color:"var(--mg-bad)", fontWeight:600 }}><Icono n="alerta" /> {it.cantidad_recibida ? `Llegaron ${it.cantidad_recibida} de ${it.cantidad || "?"}` : "Llegó incompleto"}</span>}
                                {archivos.length > 0 && <span style={{ color:"var(--mg-ok)", fontWeight:600 }}><Icono n="clip" /> {archivos.length} archivo{archivos.length !== 1 ? "s" : ""}</span>}
                              </div>
                              {it.notas && <div style={{ marginTop:6, fontSize:12, color:"var(--mg-text-4)", fontStyle:"italic" }}>"{it.notas}"</div>}
                              {it.estado === "stock" && it.stock_ref?.codigo && (
                                <div style={{ marginTop:6, fontSize:12, color: entregada ? "var(--mg-ok)" : "var(--mg-violeta)", fontWeight:600 }}>
                                  <Icono n={entregada ? "checkCirculo" : "bloqueado"} /> {entregada ? "Descontado del pañol" : "Reservado en el pañol"}: {it.stock_ref.cantidad} {it.stock_ref.unidad || ""} · {it.stock_ref.nombre}
                                  {it.stock_ref.auto && <span style={{ fontWeight:400, color:"var(--mg-text-4)" }}> (automático)</span>}
                                </div>
                              )}
                              {it.stock_aviso && esFaltaPedir(it.estado) && (
                                <div style={{ marginTop:6, fontSize:12, color:"var(--mg-warn-strong)", background:"var(--mg-warn-soft)", border:"1px solid var(--mg-warn-line)", borderRadius:6, padding:"4px 8px" }}><Icono n="paquete" /> {it.stock_aviso}</div>
                              )}
                            </div>
                            <div onClick={e => e.stopPropagation()} style={{ display:"flex", flexDirection:"column", gap:6, alignItems:"flex-end", flexShrink:0, cursor:"default" }}>
                              <select value={it.estado||"pendiente"} onChange={e => cambiarEstadoItem(it.id, e.target.value)}
                                style={{ padding:"4px 8px", borderRadius:6, border:`1px solid ${ec.border}`, background:ec.bg, color:ec.text, fontSize:11, fontWeight:700, cursor:"pointer", outline:"none" }}>
                                <option value="stock">En stock (no se pide)</option>
                                <optgroup label="A pedir">
                                  {ESTADOS_MAT_PEDIR.map(v => <option key={v} value={v}>{ESTADOS_MAT[v]}</option>)}
                                </optgroup>
                              </select>
                              <div style={{ display:"flex", gap:6 }}>
                                <button onClick={() => abrirItemModal(it)}
                                  style={{ padding:"4px 10px", background:"var(--mg-surface)", border:"1px solid var(--mg-line)", borderRadius:6, color:"var(--mg-text-3)", fontSize:11, cursor:"pointer" }}>Editar</button>
                                <button onClick={() => eliminarItem(it.id)}
                                  style={{ padding:"4px 8px", background:"var(--mg-bad-soft)", border:"1px solid var(--mg-bad-line)", borderRadius:6, color:"var(--mg-bad)", fontSize:11, cursor:"pointer" }}><Icono n="cerrar" /></button>
                              </div>
                            </div>
                          </div>
                          {desplegado && (
                            <div onClick={e => e.stopPropagation()} style={{ marginTop:12, paddingTop:12, borderTop:"1px solid var(--mg-line)", cursor:"default" }}>
                              <div style={{ fontSize:12, fontWeight:600, color:"var(--mg-text-2)", marginBottom:8 }}><Icono n="clip" /> Archivos</div>
                              {archivos.length === 0 ? (
                                <div style={{ fontSize:12, color:"var(--mg-text-4)" }}>Este material no tiene archivos. Tocá "Editar" para agregar.</div>
                              ) : <ListaArchivos archivos={archivos} onFoto={f => { const fotos = archivos.filter(esImagen); setVisor({ fotos, inicio: fotos.indexOf(f) }); }} />}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {showImportarIA && selected && (
        <ImportarMaterialesIA lista={selected} onClose={() => setShowImportarIA(false)} onAgregar={agregarItemsImportados} />
      )}

      {/* MODAL: AGREGAR / EDITAR ITEM */}
      {showItemModal && (
        <div onClick={e => e.target===e.currentTarget&&cerrarItemModal()} className="modal-fondo"
          style={{ position:"fixed", inset:0, background:"rgba(15,23,42,0.65)", zIndex:300, display:"flex", alignItems:"center", justifyContent:"center", padding:16 }}>
          <CerrarConAtras onClose={cerrarItemModal} />
          <div className="modal-caja" style={{ background:"var(--mg-surface)", borderRadius:14, width:"100%", maxWidth:560, maxHeight:"90vh", overflowY:"auto", padding:24, boxShadow:"0 24px 60px rgba(15,23,42,0.2)" }}>
            <h3 style={{ fontFamily:"'Sora', sans-serif", fontSize:16, fontWeight:700, color:"var(--mg-text)", margin:"0 0 14px" }}>{editingItem ? "Editar material" : "Agregar material"}</h3>
            {/* Un material nuevo siempre entra como "Falta pedir LEO": quien controla el stock del pañol lo marca después como "En stock" si ya está */}
            {!editingItem && (
              <div style={{ padding:"9px 12px", borderRadius:8, background:"var(--mg-warn-soft)", border:"1px solid var(--mg-warn-line)", color:"var(--mg-warn-strong)", fontSize:12, marginBottom:16, display:"flex", alignItems:"center", gap:6 }}>
                <Icono n="carrito" /> Se carga como <b>Falta pedir LEO</b>. Si está en el pañol queda "En stock"; cuando Leo se lo pida a compras, lo pasa a "Falta pedir MARCELO".
              </div>
            )}
            {editingItem && <div style={{ display:"flex", gap:8, marginBottom:16 }}>
              {[{ stock:false, label:"Hay que pedirlo", icono:"carrito" }, { stock:true, label:"Lo tenemos en stock", icono:"paquete" }].map(op => {
                const activo = (itemData.estado === "stock") === op.stock;
                return (
                  <button key={op.label} type="button"
                    onClick={() => setItemData(d => ({ ...d, estado: op.stock ? "stock" : (d.estado === "stock" ? "pendiente" : d.estado) }))}
                    style={{ flex:1, padding:"10px", borderRadius:8, fontSize:13, fontWeight:600, cursor:"pointer",
                      border:`1.5px solid ${activo ? (op.stock?"var(--mg-violeta)":"var(--mg-warn)") : "var(--mg-line)"}`,
                      background: activo ? (op.stock?"var(--mg-violeta-soft)":"var(--mg-warn-soft)") : "var(--mg-surface-2)",
                      color: activo ? (op.stock?"var(--mg-violeta)":"var(--mg-warn)") : "var(--mg-text-3)", display:"flex", alignItems:"center", justifyContent:"center", gap:6 }}><Icono n={op.icono} />{op.label}</button>
                );
              })}
            </div>}
            {editingItem && seccionesMover.length > 1 && (
              <div style={{ marginBottom:14 }}>
                <label style={{ display:"block", fontSize:12, fontWeight:600, color:"var(--mg-text-2)", marginBottom:5 }}>Va en</label>
                <select value={itemData._destino || seccionActual?.key || ""} onChange={e => setItemData(d => ({ ...d, _destino: e.target.value }))} style={siSm}>
                  {seccionesMover.map(sec => <option key={sec.key} value={sec.key}>{sec.label}{sec.e ? ` (${sec.e.estado === "terminado" ? "entregada" : sec.e.fecha ? fmtDateAixa(sec.e.fecha) : "sin fecha"})` : ""}</option>)}
                </select>
                {itemData._destino && itemData._destino !== seccionActual?.key && <div style={{ fontSize:11, color:"var(--mg-text-3)", marginTop:4 }}>Al guardar, el material (con sus archivos y su reserva del pañol) pasa a esa sección.</div>}
              </div>
            )}
            <div className="grid-form" style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
              {renderCampo({ key:"nombre", label:"Descripción *", type:"text", ph:"Ej: Panel lateral izquierdo", full:true })}
              <div>
                <label style={lblCampo}>Tipo de material</label>
                <select value={itemData.tipo || ""} onChange={e => cambiarTipo(e.target.value)} style={siSm}>
                  <option value="">— Elegí el tipo —</option>
                  {itemData.tipo && !TIPOS_MATERIAL.includes(itemData.tipo) && <option value={itemData.tipo}>{itemData.tipo}</option>}
                  {GRUPOS_TIPO_MAT.map(g => <optgroup key={g.grupo} label={g.grupo}>{g.tipos.map(t => <option key={t} value={t}>{t}</option>)}</optgroup>)}
                </select>
              </div>
              <div>
                <label style={lblCampo}>Cantidad</label>
                <div style={{ display:"flex", gap:6 }}>
                  <input value={itemData.cantidad||""} placeholder="Ej: 3" style={{ ...siSm, flex:"0 0 38%", minWidth:0 }}
                    onChange={e => { const v = e.target.value; setItemData(d => {
                      const n = { ...d, cantidad: v };
                      // La cantidad a reservar sigue a la cantidad del material
                      const cant = cantidadEntera(v);
                      if (cant > 0 && d.stock_ref) n.stock_ref = { ...d.stock_ref, cantidad: cant };
                      return n;
                    }); }} />
                  <select value={itemData.unidad || ""} onChange={e => setItemData(d => ({ ...d, unidad: e.target.value }))} style={{ ...siSm, flex:1, minWidth:0 }} title="Unidad">
                    {!itemData.unidad && <option value="">Unidad</option>}
                    {unidadPropia && <option value={unidadPropia}>{unidadPropia}</option>}
                    {unidadesSugeridas.length > 0 ? (
                      <>
                        <optgroup label={`Para ${itemData.tipo}`}>{unidadesSugeridas.map(u => <option key={u} value={u}>{u}</option>)}</optgroup>
                        <optgroup label="Otras">{unidadesOtras.map(u => <option key={u} value={u}>{u}</option>)}</optgroup>
                      </>
                    ) : UNIDADES.map(u => <option key={u} value={u}>{u}</option>)}
                  </select>
                </div>
              </div>
            </div>
            {perfil ? (
              <div style={{ marginTop:16, padding:"12px 14px 14px", background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:10 }}>
                <div style={{ fontSize:11, fontWeight:700, letterSpacing:0.4, textTransform:"uppercase", color:"var(--mg-text-3)", marginBottom:10 }}>
                  {perfil.de ? `Datos de ${perfil.de}` : "Medidas y detalles"}
                </div>
                <div className="grid-form" style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
                  {CAMPOS_TIPO.map(renderCampo)}
                </div>
              </div>
            ) : (
              <div style={{ marginTop:12, fontSize:12, color:"var(--mg-text-4)" }}>Elegí el tipo de material para cargar sus medidas y datos (cada tipo pide solo lo que corresponde).</div>
            )}
            <div className="grid-form" style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12, marginTop:16 }}>
              {CAMPOS_PEDIDO.map(renderCampo)}
            </div>
            <PanolMaterial itemData={itemData} setItemData={setItemData} nuevo={!editingItem} entregada={listaEntregada(selected, entregas, tandas)} />
            {/* Archivos del material (PDF, fotos, planos, planillas...) */}
            <div style={{ marginTop:16 }}>
              <label style={{ display:"block", fontSize:12, fontWeight:600, color:"var(--mg-text-2)", marginBottom:5 }}>Archivos</label>
              <div onClick={() => !subiendoArch && archRef.current?.click()}
                onDragOver={e => e.preventDefault()}
                onDrop={e => { e.preventDefault(); if (!subiendoArch) subirArchivosItem([...e.dataTransfer.files]); }}
                style={{ border:"2px dashed var(--mg-line-strong)", borderRadius:10, padding:"14px 12px", textAlign:"center", cursor: subiendoArch ? "wait" : "pointer", background:"var(--mg-surface-2)" }}>
                <div style={{ fontSize:13, fontWeight:600, color:"var(--mg-text)" }}>{subiendoArch ? <><Icono n="reloj_arena" /> Subiendo...</> : <><Icono n="clip" /> Adjuntar archivos</>}</div>
                <div style={{ fontSize:11, color:"var(--mg-text-4)", marginTop:2 }}>PDF, fotos (JPG/PNG), planos, Excel... Podés elegir varios.</div>
                <input ref={archRef} type="file" multiple style={{ display:"none" }}
                  onChange={e => { subirArchivosItem([...(e.target.files || [])]); e.target.value = ""; }} />
              </div>
              {(itemData.archivos || []).length > 0 && (
                <div style={{ marginTop:8 }}><ListaArchivos archivos={itemData.archivos} onQuitar={quitarArchivoItem} /></div>
              )}
            </div>
            <div style={{ display:"flex", gap:10, marginTop:20 }}>
              <button onClick={cerrarItemModal} disabled={subiendoArch} style={{ flex:1, padding:"10px", border:"1px solid var(--mg-line)", borderRadius:8, background:"var(--mg-surface-2)", color:"var(--mg-text-3)", cursor: subiendoArch ? "not-allowed" : "pointer", fontSize:13 }}>Cancelar</button>
              <button onClick={guardarItem} disabled={saving || subiendoArch}
                style={{ flex:1, padding:"10px", border:"none", borderRadius:8, background: saving || subiendoArch?"var(--mg-text-4)":"var(--mg-text)", color:"var(--mg-on-ink)", cursor: saving || subiendoArch?"not-allowed":"pointer", fontSize:13, fontWeight:600 }}>{saving?"Guardando...":subiendoArch?"Subiendo archivos...":editingItem?"Actualizar":"Agregar"}</button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: NOTAS */}
      {showNotasModal && (
        <div onClick={e => e.target===e.currentTarget&&setShowNotasModal(false)} className="modal-fondo"
          style={{ position:"fixed", inset:0, background:"rgba(15,23,42,0.65)", zIndex:300, display:"flex", alignItems:"center", justifyContent:"center", padding:16 }}>
          <CerrarConAtras onClose={() => setShowNotasModal(false)} />
          <div className="modal-caja" style={{ background:"var(--mg-surface)", borderRadius:14, width:"100%", maxWidth:400, padding:24, boxShadow:"0 24px 60px rgba(15,23,42,0.2)" }}>
            <h3 style={{ fontFamily:"'Sora', sans-serif", fontSize:16, fontWeight:700, color:"var(--mg-text)", margin:"0 0 14px" }}>Notas de la obra</h3>
            <textarea value={notasEdit} onChange={e=>setNotasEdit(e.target.value)} rows={5}
              style={{ ...si, resize:"vertical", lineHeight:1.5 }} placeholder="Aclaraciones generales sobre los materiales..." />
            <div style={{ display:"flex", gap:10, marginTop:16 }}>
              <button onClick={() => setShowNotasModal(false)} style={{ flex:1, padding:"10px", border:"1px solid var(--mg-line)", borderRadius:8, background:"var(--mg-surface-2)", color:"var(--mg-text-3)", cursor:"pointer", fontSize:13 }}>Cancelar</button>
              <button onClick={async () => { if (await guardarLista(selected.id, { notas: notasEdit })) setShowNotasModal(false); }} disabled={saving}
                style={{ flex:1, padding:"10px", border:"none", borderRadius:8, background:"var(--mg-text)", color:"var(--mg-on-ink)", cursor:"pointer", fontSize:13, fontWeight:600 }}>Guardar</button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: AGREGAR ENTREGA */}
      {showNuevaObra && <ModalElegirEntrega titulo="Vincular una entrega a Materiales" color="#0F766E"
        entregas={obras.filter(e => !listasTodas.some(l => l.obra_id === e.id) && !tandasDeObra(tandas, e.proyecto_id).length)}
        onClose={() => setShowNuevaObra(false)} onElegir={crearListaEntrega} />}

      {visor && <VisorFotos fotos={visor.fotos} inicio={visor.inicio} onCerrar={() => setVisor(null)} />}
    </div>
  );
}

// Lista de archivos de un material: fotos en miniatura (se abren en grande) y el resto con "Ver" y "Descargar".
// Con onQuitar (en el formulario) cada uno tiene una cruz para sacarlo.
function ListaArchivos({ archivos, onFoto, onQuitar }) {
  // Las URLs públicas de Supabase aceptan ?download= para bajar el archivo con su nombre
  const urlDescarga = f => `${f.url}?download=${encodeURIComponent(f.name || "archivo")}`;
  const link = { fontSize:11, color:"var(--mg-accent)", textDecoration:"none", fontWeight:600, whiteSpace:"nowrap" };
  return (
    <div style={{ border:"1px solid var(--mg-line)", borderRadius:10, overflow:"hidden", background:"var(--mg-surface)" }}>
      {archivos.map((f, i) => {
        const img = esImagen(f);
        return (
          <div key={f.path || f.url} style={{ display:"flex", alignItems:"center", gap:10, padding:"8px 10px", borderBottom: i < archivos.length - 1 ? "1px solid var(--mg-surface-3)" : "none" }}>
            {img ? (
              <img src={f.url} alt={f.name} onClick={() => onFoto ? onFoto(f) : window.open(f.url, "_blank", "noopener")}
                style={{ width:44, height:44, objectFit:"cover", borderRadius:6, border:"1px solid var(--mg-line)", cursor:"pointer", flexShrink:0 }} />
            ) : (
              <div style={{ width:44, height:44, borderRadius:6, background:"var(--mg-surface-3)", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
                <Icono n={extArchivo(f.name) === "pdf" ? "documento" : ["xls","xlsx","xlsm","csv","ods"].includes(extArchivo(f.name)) ? "grafico" : "archivo"} tam={20} color="#64748B" />
              </div>
            )}
            <div style={{ flex:1, minWidth:0 }}>
              <div style={{ fontSize:13, fontWeight:500, color:"var(--mg-text)", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{f.name}</div>
              {f.size ? <div style={{ fontSize:11, color:"var(--mg-text-4)" }}>{fmtTam(f.size)}</div> : null}
            </div>
            {img && onFoto
              ? <button onClick={() => onFoto(f)} style={{ ...link, background:"none", border:"none", cursor:"pointer", padding:0 }}>Ver</button>
              : <a href={f.url} target="_blank" rel="noreferrer" style={link}>Ver</a>}
            <a href={urlDescarga(f)} download={f.name} style={link}>Descargar</a>
            {onQuitar && <button onClick={() => onQuitar(f.path)} title="Quitar" style={{ background:"none", border:"none", color:"var(--mg-line-strong)", cursor:"pointer", fontSize:16, padding:"0 2px" }}
              onMouseEnter={e => e.currentTarget.style.color="var(--mg-bad)"} onMouseLeave={e => e.currentTarget.style.color="var(--mg-line-strong)"}><Icono n="cerrar" /></button>}
          </div>
        );
      })}
    </div>
  );
}

// "3", "2,5 m" → 3; vacío o sin número → 0
function cantidadEntera(texto) {
  const m = String(texto ?? "").replace(",", ".").match(/\d+(\.\d+)?/);
  return m ? Math.ceil(Number(m[0])) : 0;
}

// Producto del pañol (StockScanner) vinculado al material: se reserva mientras esté "En stock"
// y se descuenta del pañol cuando la entrega se marca entregada. Se puede elegir, cambiar o quitar a mano.
function PanolMaterial({ itemData, setItemData, nuevo, entregada }) {
  const [productos, setProductos] = useState(null);   // null = cargando
  const [config, setConfig] = useState(true);
  const [error, setError] = useState("");
  const [eligiendo, setEligiendo] = useState(false);
  const [q, setQ] = useState("");
  useEffect(() => {
    getProductosPanol().then(r => { setConfig(r.configurado); setProductos(r.productos || []); })
      .catch(e => { setError(e.message); setProductos([]); });
  }, []);
  if (!config) return null;
  const ref = itemData.stock_ref;
  const enStock = itemData.estado === "stock";
  const cantMaterial = cantidadEntera(itemData.cantidad);
  // Lo ya reservado para este mismo material no cuenta como ocupado
  const disp = p => p.disponible + (ref?.codigo === p.codigo && enStock ? Number(ref.cantidad) || 0 : 0);
  const palabrasQ = sinAcentos(q.trim()).split(/\s+/).filter(Boolean);
  const filtrados = (productos || []).filter(p => palabrasQ.every(w => sinAcentos(`${p.nombre} ${p.codigo} ${p.marca} ${p.categoria}`).includes(w))).slice(0, 30);
  // Elegir el producto lo vincula; solo queda "En stock" (y se reserva) si alcanza lo disponible
  function elegir(p) {
    setItemData(d => {
      const cant = cantMaterial || Number(d.stock_ref?.cantidad) || 1;
      const hay = p.disponible + (d.stock_ref?.codigo === p.codigo && d.estado === "stock" ? Number(d.stock_ref.cantidad) || 0 : 0);
      const ref = { codigo: p.codigo, nombre: p.nombre, unidad: p.unidad || "", cantidad: cant, auto: false, fecha: new Date().toISOString() };
      if (hay >= cant) return { ...d, estado: "stock", stock_ref: ref, stock_aviso: undefined };
      return { ...d, estado: d.estado === "stock" || !d.estado ? "pendiente" : d.estado, stock_ref: ref,
        stock_aviso: hay > 0 ? `En el pañol hay ${hay} de "${p.nombre}" disponibles (hacen falta ${cant}).` : `"${p.nombre}" no tiene stock disponible en el pañol${p.stock > 0 ? " (lo que hay está reservado para otras obras)" : ""}.` };
    });
    setEligiendo(false); setQ("");
  }
  function quitar() { setItemData(d => ({ ...d, stock_ref: null, estado: d.estado === "stock" ? "pendiente" : d.estado })); }
  const prodActual = ref && (productos || []).find(p => p.codigo === ref.codigo);
  const btn = { padding:"5px 10px", borderRadius:6, border:"1px solid var(--mg-violeta-line)", background:"var(--mg-surface)", color:"var(--mg-violeta)", fontSize:12, fontWeight:600, cursor:"pointer" };
  return (
    <div style={{ marginTop:16, padding:"12px 14px", borderRadius:10, border:"1px solid var(--mg-violeta-line)", background:"var(--mg-violeta-soft)" }}>
      <div style={{ fontSize:12, fontWeight:700, color:"var(--mg-violeta)", marginBottom:6 }}><Icono n="paquete" /> Pañol (StockScanner)</div>
      {error && <div style={{ fontSize:12, color:"var(--mg-bad)", marginBottom:6 }}>No se pudo leer el pañol: {error}</div>}
      {entregada && ref && <div style={{ fontSize:11, color:"var(--mg-text-3)", marginBottom:6 }}>La entrega ya figura entregada: lo reservado ya se descontó del pañol y cambiarlo acá no lo vuelve a mover.</div>}
      {ref ? (
        <div style={{ display:"flex", alignItems:"center", gap:8, flexWrap:"wrap" }}>
          <div style={{ flex:"1 1 200px", minWidth:0 }}>
            <div style={{ fontSize:13, fontWeight:600, color:"var(--mg-text)" }}>{ref.nombre} <span style={{ fontWeight:400, color:"var(--mg-text-4)", fontSize:11 }}>{ref.codigo}</span></div>
            <div style={{ fontSize:11, color:"var(--mg-text-3)" }}>
              {enStock ? (ref.auto ? "Reservado automáticamente" : "Reservado a mano") : "Vinculado, sin reservar (el material no está \"En stock\")"}
              {prodActual ? ` · en el pañol: ${prodActual.stock} (disponible ${disp(prodActual)})` : productos ? " · ya no está en el inventario" : ""}
            </div>
          </div>
          <label style={{ fontSize:12, color:"var(--mg-text-2)", display:"flex", alignItems:"center", gap:6 }}>Reservar
            <input type="number" min="1" step="1" value={ref.cantidad ?? ""} onChange={e => setItemData(d => ({ ...d, stock_ref: { ...d.stock_ref, cantidad: e.target.value === "" ? "" : Math.max(1, Math.ceil(Number(e.target.value) || 1)) } }))}
              style={{ width:70, padding:"5px 8px", borderRadius:6, border:"1px solid var(--mg-violeta-line)", fontSize:12 }} />
            {ref.unidad || ""}
          </label>
          <button type="button" style={btn} onClick={() => setEligiendo(v => !v)}>Cambiar</button>
          {!enStock && itemData.stock_aviso && <div style={{ flexBasis:"100%", fontSize:12, color:"var(--mg-warn-strong)" }}>{itemData.stock_aviso} Queda para pedir; se reserva solo cuando haya (botón "Revisar en pañol").</div>}
          {enStock && prodActual && disp(prodActual) < (Number(ref.cantidad) || 0) && (
            <div style={{ flexBasis:"100%", fontSize:12, color:"var(--mg-bad)" }}>Ojo: en el pañol hay solo {Math.max(0, disp(prodActual))} disponibles. Si lo dejás "En stock" se reserva igual y el pañol queda en negativo; si no está, marcá "Hay que pedirlo".</div>
          )}
          <button type="button" style={{ ...btn, color:"var(--mg-bad)", borderColor:"var(--mg-bad-line)" }} onClick={quitar}>Quitar</button>
        </div>
      ) : (
        <div style={{ display:"flex", alignItems:"center", gap:8, flexWrap:"wrap" }}>
          <div style={{ flex:1, fontSize:12, color:"var(--mg-text-3)" }}>
            {itemData.stock_aviso || (nuevo ? "Al guardar se busca solo en el pañol; también podés elegir el producto ahora." : "Sin producto del pañol vinculado. Elegilo para reservarlo, o usá \"Revisar en pañol\" en la obra.")}
          </div>
          <button type="button" style={btn} onClick={() => setEligiendo(v => !v)}>Elegir producto</button>
        </div>
      )}
      {eligiendo && (
        <div style={{ marginTop:10 }}>
          <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar en el inventario (nombre, código, marca)..."
            style={{ width:"100%", padding:"8px 10px", borderRadius:8, border:"1px solid var(--mg-violeta-line)", fontSize:12, boxSizing:"border-box", outline:"none" }} />
          <div style={{ maxHeight:220, overflowY:"auto", marginTop:6, border:"1px solid var(--mg-violeta-soft)", borderRadius:8, background:"var(--mg-surface)" }}>
            {productos === null ? <div style={{ padding:10, fontSize:12, color:"var(--mg-text-4)" }}>Cargando inventario...</div>
              : !filtrados.length ? <div style={{ padding:10, fontSize:12, color:"var(--mg-text-4)" }}>Ningún producto coincide.</div>
              : filtrados.map(p => {
                const d = disp(p);
                return (
                  <div key={p.codigo} onClick={() => elegir(p)} style={{ display:"flex", gap:8, alignItems:"center", padding:"7px 10px", cursor:"pointer", borderBottom:"1px solid var(--mg-violeta-soft)" }}
                    onMouseEnter={e => e.currentTarget.style.background = "var(--mg-violeta-soft)"} onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
                    <div style={{ flex:1, minWidth:0 }}>
                      <div style={{ fontSize:12, color:"var(--mg-text)", fontWeight:500, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{p.nombre}</div>
                      <div style={{ fontSize:11, color:"var(--mg-text-4)" }}>{p.codigo}{p.marca ? ` · ${p.marca}` : ""}{p.reservado ? ` · ${p.reservado} reservado para otras obras` : ""}</div>
                    </div>
                    <span style={{ fontSize:12, fontWeight:700, color: d >= (cantMaterial || 1) ? "var(--mg-ok)" : d > 0 ? "var(--mg-warn)" : "var(--mg-bad)", whiteSpace:"nowrap" }}>{d} {p.unidad || ""} disp.</span>
                  </div>
                );
              })}
          </div>
        </div>
      )}
    </div>
  );
}
