// Pestaña Materiales
import { useState, useEffect, useRef } from "react";
import { BotonFicha, ModalElegirEntrega, SelectorVista, TablaOrdenable, UltimoAviso } from "../components/comunes.jsx";
import { avisar, confirmar } from "../lib/avisos.js";
import { apiFetch, borrarCarpetaStorage, contrastarConPanol, deleteFileAvance, deleteMaterialById, enviarAvisoAhora, getMateriales, getObrasAceptadas, getProductosPanol, insertMaterial, modificarFila, sincronizarPanol, subirArchivo, uploadArchivoImportacion, vinculoEntregas } from "../lib/datos.js";
import { esImagenAceptada as esImagen, formatFileSizeAceptada as fmtTam } from "../lib/aceptadas.js";
import { VisorFotos } from "../components/VisorFotos.jsx";
import { diasHastaFecha, fmtDateAixa, sinAcentos, textoDiasEntrega, uid } from "../lib/formato.js";
import { CAMPOS_BUSQUEDA_MAT, DIAS_ALERTA_MAT, ESTADOS_MAT, ESTADOS_MAT_PEDIR, ESTADO_MAT_COLORS, EXT_IMPORTABLES, TERMINACIONES, TIPOS_MATERIAL, UNIDADES, alertasMateriales, detalleFaltante, entregaDeLista, extArchivo, normNombreObra, resumenMateriales } from "../lib/materiales.js";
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

  const inp = { width:"100%", padding:"6px 8px", background:"#fff", border:"1px solid #E2E8F0", borderRadius:6, color:"#1A2B4A", fontSize:12, outline:"none", boxSizing:"border-box", fontFamily:"'Inter', sans-serif" };
  const incluidos = items.filter(i => i.incluir).length;

  return (
    <div onClick={e => e.target === e.currentTarget && paso !== "leyendo" && onClose()} className="modal-fondo"
      style={{ position:"fixed", inset:0, background:"rgba(15,23,42,0.65)", zIndex:320, display:"flex", alignItems:"center", justifyContent:"center", padding:16 }}>
      <CerrarConAtras onClose={() => { if (paso === "leyendo") return false; onClose(); }} />
      <div className="modal-caja" style={{ background:"#fff", borderRadius:14, width:"100%", maxWidth: paso === "revisar" ? 980 : 560, maxHeight:"92vh", overflowY:"auto", padding:24, boxShadow:"0 24px 60px rgba(15,23,42,0.2)" }}>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:6 }}>
          <h3 style={{ fontFamily:"'Sora', sans-serif", fontSize:16, fontWeight:700, color:"#1A2B4A", margin:0 }}><Icono n="ia" /> Cargar materiales con Claude</h3>
          {paso !== "leyendo" && <button onClick={onClose} style={{ background:"#F8FAFC", border:"1px solid #E2E8F0", borderRadius:8, width:32, height:32, cursor:"pointer", color:"#64748B" }}><Icono n="cerrar" /></button>}
        </div>
        <div style={{ fontSize:12, color:"#64748B", marginBottom:16 }}>{lista.obra_nombre} · Claude lee el presupuesto, plano o planilla y arma la lista. Revisala antes de agregarla.</div>

        {error && <div style={{ padding:"10px 14px", background:"#FEF2F2", border:"1px solid #FECACA", borderRadius:8, color:"#DC2626", fontSize:13, marginBottom:14 }}>{error}</div>}

        {paso === "elegir" && (
          <>
            <div onClick={() => fileRef.current?.click()}
              style={{ border:"2px dashed #CBD5E1", borderRadius:10, padding:"22px 16px", textAlign:"center", cursor:"pointer", marginBottom:16, background:"#F8FAFC" }}>
              <div style={{ fontSize:26 }}><Icono n="documento" /></div>
              <div style={{ fontSize:13, fontWeight:600, color:"#1A2B4A", marginTop:4 }}>Subir un archivo</div>
              <div style={{ fontSize:11, color:"#94A3B8" }}>PDF, Excel (xlsx/xls), CSV o foto (JPG/PNG)</div>
              <input ref={fileRef} type="file" accept=".pdf,.xlsx,.xls,.xlsm,.ods,.csv,.jpg,.jpeg,.png,.webp" style={{ display:"none" }}
                onChange={e => { subirYLeer(e.target.files?.[0]); e.target.value = ""; }} />
            </div>
            <div style={{ fontSize:12, fontWeight:600, color:"#475569", marginBottom:8 }}>O elegí un adjunto de Obras Aceptadas</div>
            {adjuntos.length === 0 ? <div style={{ fontSize:12, color:"#94A3B8" }}>No hay adjuntos PDF/Excel en Obras Aceptadas.</div> : (
              <div style={{ border:"1px solid #E2E8F0", borderRadius:10, maxHeight:260, overflowY:"auto" }}>
                {adjuntos.map((f, i) => (
                  <div key={f.path} onClick={() => leer(f.path, f.name)}
                    style={{ display:"flex", alignItems:"center", gap:10, padding:"10px 12px", cursor:"pointer", borderBottom: i < adjuntos.length - 1 ? "1px solid #F1F5F9" : "none", background: f.coincide ? "#F0FDF4" : "#fff" }}>
                    <Icono n={extArchivo(f.name) === "pdf" ? "documento" : ["jpg","jpeg","png","webp"].includes(extArchivo(f.name)) ? "imagen" : "grafico"} tam={18} color="#64748B" />
                    <div style={{ flex:1, minWidth:0 }}>
                      <div style={{ fontSize:13, color:"#1A2B4A", fontWeight:500, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{f.name}</div>
                      <div style={{ fontSize:11, color:"#94A3B8" }}>{f.obra}{f.coincide ? " · esta obra" : ""}</div>
                    </div>
                    <span style={{ fontSize:12, color:"#0F766E", fontWeight:600 }}>Leer <Icono n="flechaDer" /></span>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {paso === "leyendo" && (
          <div style={{ textAlign:"center", padding:"40px 10px" }}>
            <div style={{ fontSize:30, marginBottom:10 }}><Icono n="reloj_arena" /></div>
            <div style={{ fontSize:14, fontWeight:600, color:"#1A2B4A" }}>Claude está leyendo "{archivoNombre}"…</div>
            <div style={{ fontSize:12, color:"#94A3B8", marginTop:6 }}>Según el tamaño del documento puede tardar entre 20 segundos y un par de minutos. No cierres esta ventana.</div>
          </div>
        )}

        {paso === "revisar" && (
          <>
            {observaciones && <div style={{ padding:"10px 14px", background:"#FFFBEB", border:"1px solid #FDE68A", borderRadius:8, color:"#92400E", fontSize:12, marginBottom:12 }}><Icono n="mensaje" /> {observaciones}</div>}
            <div style={{ fontSize:12, color:"#64748B", marginBottom:8 }}>{items.length} materiales encontrados en "{archivoNombre}". Corregí lo que haga falta y destildá lo que no va. Se cargan todos como "Falta pedir"; quien controla el pañol marca después lo que ya está en stock.</div>
            <div style={{ overflowX:"auto", border:"1px solid #E2E8F0", borderRadius:10 }}>
              <table style={{ width:"100%", borderCollapse:"collapse", fontSize:12 }}>
                <thead><tr style={{ background:"#F8FAFC", color:"#475569", textAlign:"left" }}>
                  {["","Descripción","Cant.","Unidad","Tipo","Medidas (L × An × Esp)","Color"].map(h => <th key={h} style={{ padding:"8px 6px", fontWeight:600, borderBottom:"1px solid #E2E8F0", whiteSpace:"nowrap" }}>{h}</th>)}
                </tr></thead>
                <tbody>
                  {items.map(it => (
                    <tr key={it.id} style={{ opacity: it.incluir ? 1 : 0.45, borderBottom:"1px solid #F1F5F9" }}>
                      <td style={{ padding:"6px" }}><input type="checkbox" checked={it.incluir} onChange={e => setItem(it.id, "incluir", e.target.checked)} /></td>
                      <td style={{ padding:"6px", minWidth:200 }}><input style={inp} value={it.nombre} onChange={e => setItem(it.id, "nombre", e.target.value)} />{it.notas && <div style={{ fontSize:10, color:"#94A3B8", marginTop:2 }}>{it.notas}</div>}</td>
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
              <button onClick={() => { setPaso("elegir"); setItems([]); }} style={{ padding:"10px 16px", border:"1px solid #E2E8F0", borderRadius:8, background:"#F8FAFC", color:"#64748B", cursor:"pointer", fontSize:13 }}><Icono n="flechaIzq" /> Otro archivo</button>
              <div style={{ flex:1 }} />
              <button onClick={agregar} disabled={guardando || !incluidos}
                style={{ padding:"10px 20px", border:"none", borderRadius:8, background: guardando || !incluidos ? "#94A3B8" : "#0F766E", color:"#fff", cursor: guardando || !incluidos ? "not-allowed" : "pointer", fontSize:13, fontWeight:600 }}>
                {guardando ? "Agregando..." : `Agregar ${incluidos} material${incluidos !== 1 ? "es" : ""} a la obra`}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function MaterialesModule({ sesion, entregas = [] }) {
  const [listasTodas, setListas] = useState([]);
  const { activas: obras, archivadas, existentes } = vinculoEntregas(entregas);
  // Lo de entregas archivadas no se muestra
  const listas = listasTodas.filter(l => !archivadas.has(l.obra_id));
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
    setItemData(item ? { ...item, estado: item.estado || "pendiente", archivos: item.archivos || [] } : { nombre:"", tipo:"", cantidad:"", unidad:"Unidades", largo:"", ancho:"", espesor:"", color:"", terminacion:"", marca:"", proveedor:"", orden_pedido:"", numero_remito:"", cantidad_recibida:"", notas:"", estado:"pendiente", archivos:[] });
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
    if (!datos.stock_ref) delete datos.stock_ref;
    // En stock, el aviso de búsqueda ya no corre
    if (datos.estado === "stock") delete datos.stock_aviso;
    const ok = await guardarLista(selected.id, l => {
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

  // Busca en el pañol (StockScanner) y reserva lo que alcanza. itemIds null = todos los "Falta pedir" sin vincular
  async function contrastar(itemIds = null, avisarSiempre = true) {
    const listaId = selected.id;
    if (avisarSiempre) setContrastando(true);
    try {
      const r = await contrastarConPanol(listaId, itemIds);
      if (!r.configurado) { if (avisarSiempre) avisar("El vínculo con el pañol (StockScanner) todavía no está configurado.", { tipo: "aviso" }); return; }
      await recargarLista(listaId);
      if (r.reservados) avisar(`${r.reservados} material${r.reservados !== 1 ? "es" : ""} en stock: quedó reservado en el pañol para esta obra.`, { tipo: "ok" });
      else if (avisarSiempre) avisar(r.revisados ? `Nada para reservar.${r.avisos ? " Fijate los avisos en cada material." : ""}` : "No hay materiales \"Falta pedir\" sin revisar.", { tipo: "info" });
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

  const resumenes = listas.map(l => resumenMateriales(l.items || []));
  const totalCompletas = resumenes.filter(r => r.completo).length;
  const totalFaltaPedir = resumenes.reduce((s, r) => s + r.faltaPedir.length, 0);
  const totalFaltaRecibir = resumenes.reduce((s, r) => s + r.faltaRecibir.length, 0);
  const alertas = alertasMateriales(listas, obras);

  // Buscador: por obra (nombre, lugar, notas) o por material (descripción, color, marca, proveedor, N° de pedido o remito...)
  const q = sinAcentos(search.trim());
  const coincide = v => !!v && sinAcentos(v).includes(q);
  const itemCoincide = it => q && CAMPOS_BUSQUEDA_MAT.some(k => coincide(it[k]));
  // Orden: en curso por fecha de entrega (la más próxima arriba), después las sin fecha y al final las ya entregadas
  const grupoOrden = e => !e || e.estado === "terminado" ? (e ? 2 : 1) : e.fecha ? 0 : 1;
  const ordenLista = (a, b) => {
    const ea = entregaDeLista(a.l, obras), eb = entregaDeLista(b.l, obras);
    const ga = grupoOrden(ea), gb = grupoOrden(eb);
    if (ga !== gb) return ga - gb;
    if (ga === 0) return ea.fecha.localeCompare(eb.fecha);
    if (ga === 2) return (eb.fecha || "").localeCompare(ea.fecha || "");
    return (a.l.obra_nombre || "").localeCompare(b.l.obra_nombre || "");
  };
  const visibles = listas.map((l, idx) => ({ l, idx, itemsCoinc: q ? (l.items || []).filter(itemCoincide) : [] }))
    .filter(v => !q || coincide(v.l.obra_nombre) || coincide(v.l.obra_lugar) || coincide(v.l.notas) || v.itemsCoinc.length)
    .sort(ordenLista);

  const si = { width:"100%", padding:"10px 13px", background:"#F8FAFC", border:"1px solid #E2E8F0", borderRadius:8, color:"#1A2B4A", fontFamily:"'Inter', sans-serif", fontSize:13, outline:"none", boxSizing:"border-box" };
  const siSm = { ...si, padding:"8px 10px", fontSize:12 };

  const CAMPOS_ITEM = [
    { key:"nombre",      label:"Descripción *",       type:"text",   ph:"Ej: Panel lateral izquierdo", full:true },
    { key:"tipo",        label:"Tipo de material",     type:"combo",  opts:TIPOS_MATERIAL, ph:"Elegí o escribí" },
    { key:"cantidad",    label:"Cantidad",             type:"text",   ph:"Ej: 1, 2.5" },
    { key:"unidad",      label:"Unidad",               type:"combo",  opts:UNIDADES, ph:"Elegí o escribí (ej: tiras)" },
    { key:"largo",       label:"Largo (mm/cm)",        type:"text",   ph:"Ej: 2400" },
    { key:"ancho",       label:"Ancho (mm/cm)",        type:"text",   ph:"Ej: 600" },
    { key:"espesor",     label:"Espesor (mm)",         type:"text",   ph:"Ej: 18" },
    { key:"color",       label:"Color / Tono",         type:"text",   ph:"Ej: Blanco roto, Roble natural" },
    { key:"terminacion", label:"Terminación",          type:"combo",  opts:TERMINACIONES, ph:"Elegí o escribí" },
    { key:"marca",       label:"Marca",                type:"text",   ph:"Ej: Masisa, Arauco" },
    { key:"proveedor",   label:"Proveedor",            type:"text",   ph:"Ej: Maderería Centro", soloPedir:true },
    { key:"estado",      label:"Estado del pedido",    type:"select", opts:ESTADOS_MAT_PEDIR.map(v=>({v,l:ESTADOS_MAT[v]})), isObj:true, soloPedir:true, soloEditar:true },
    { key:"cantidad_recibida", label:"Cantidad que llegó", type:"text", ph:"Ej: 3", soloParcial:true },
    { key:"orden_pedido",  label:"N° de pedido",       type:"text",   ph:"Ej: OP-0051", soloPedir:true },
    { key:"numero_remito", label:"N° de remito",       type:"text",   ph:"Ej: R-0001234", soloPedir:true },
    { key:"notas",       label:"Notas adicionales",    type:"text",   ph:"Observaciones...", full:true },
  ].filter(f => (!f.soloPedir || itemData.estado !== "stock") && (!f.soloParcial || itemData.estado === "parcial") && (!f.soloEditar || editingItem));

  return (
    <div>
      {/* STATS */}
      <div className="grid-numeros" style={{ display:"grid", gridTemplateColumns:"repeat(4,1fr)", gap:14, marginBottom:32 }}>
        {[
          { num:listas.length,     label:"Total obras",                   color:"#0F766E", border:"#99F6E4" },
          { num:totalCompletas,    label:"Obras con materiales completos", color:"#059669", border:"#A7F3D0" },
          { num:totalFaltaPedir,   label:"Materiales que falta pedir",    color:"#D97706", border:"#FDE68A" },
          { num:totalFaltaRecibir, label:"Materiales que falta recibir",  color:"#2563EB", border:"#DBEAFE" },
        ].map((s,i) => (
          <div key={i} style={{ background:"#ffffff", border:`1px solid ${s.border}`, borderRadius:12, padding:"20px 20px 18px", animation:`fadeUp 0.35s ease ${i*0.06}s both` }}>
            <div style={{ fontFamily:"'Sora', sans-serif", fontSize:32, fontWeight:800, color:s.color, lineHeight:1 }}>{s.num}</div>
            <div style={{ fontSize:12, color:"#64748B", fontWeight:500, marginTop:6 }}>{s.label}</div>
          </div>
        ))}
      </div>

      {/* ALERTAS: entrega próxima con materiales faltantes */}
      {alertas.length > 0 && (
        <div style={{ background:"#FEF2F2", border:"1px solid #FECACA", borderRadius:12, padding:"14px 18px", marginBottom:24 }}>
          <div style={{ fontFamily:"'Sora', sans-serif", fontSize:14, fontWeight:700, color:"#DC2626", marginBottom:8 }}>
            <Icono n="alerta" /> {alertas.length} obra{alertas.length!==1?"s":""} con entrega en {DIAS_ALERTA_MAT} días o menos y materiales faltantes
          </div>
          {alertas.map(a => (
            <div key={a.lista.id} onClick={() => setSelected(a.lista)}
              style={{ padding:"8px 0", borderTop:"1px solid #FEE2E2", cursor:"pointer", fontSize:12, color:"#7F1D1D" }}>
              <strong style={{ fontSize:13 }}>{a.lista.obra_nombre}</strong>
              <span style={{ marginLeft:8, fontWeight:700, color:"#DC2626" }}><Icono n="calendario" /> {fmtDateAixa(a.entrega.fecha)} · {textoDiasEntrega(a.dias)}</span>
              {a.faltaPedir.length > 0 && <div style={{ marginTop:3 }}><Icono n="carrito" /> <strong>Falta pedir:</strong> {a.faltaPedir.map(detalleFaltante).join(" · ")}</div>}
              {a.faltaRecibir.length > 0 && <div style={{ marginTop:2 }}><Icono n="camion" /> <strong>Falta recibir:</strong> {a.faltaRecibir.map(detalleFaltante).join(" · ")}</div>}
            </div>
          ))}
        </div>
      )}

      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:20, flexWrap:"wrap", gap:10 }}>
        <h2 style={{ fontFamily:"'Sora', sans-serif", fontSize:18, fontWeight:700, color:"#1A2B4A", margin:0 }}>Materiales por obra</h2>
        <div style={{ flex:1 }} />
        {isAdmin && (
          <button onClick={enviarResumenAhora} disabled={enviandoResumen} title="El aviso de materiales faltantes sale solo todos los días a las 8:00 cuando hay algo para avisar. Este botón lo manda ahora."
            style={{ padding:"9px 14px", marginRight:8, background:"#F8FAFC", border:"1px solid #E2E8F0", borderRadius:8, color:"#475569", fontSize:12, fontWeight:600, cursor: enviandoResumen ? "not-allowed" : "pointer" }}>
            {enviandoResumen ? "Enviando..." : <><Icono n="mail" /> Enviar aviso de materiales ahora</>}
          </button>
        )}
        {isAdmin && <UltimoAviso tipo="materiales" />}
        <button onClick={() => setShowNuevaObra(true)} title="Para entregas que todavía no están acá. Las nuevas se agregan solas al crearlas en Entregas."
          style={{ padding:"9px 18px", background:"#0F766E", border:"none", borderRadius:8, color:"#fff", fontSize:13, fontWeight:600, cursor:"pointer" }}>
          <Icono n="link" /> Vincular entrega
        </button>
      </div>

      {listas.length > 0 && (
        <div style={{ display:"flex", gap:10, marginBottom:20, flexWrap:"wrap", alignItems:"center" }}>
          <div style={{ position:"relative", flex:"1 1 260px", maxWidth:420 }}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#94A3B8" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ position:"absolute", left:12, top:"50%", transform:"translateY(-50%)" }}><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar obra, material, color, proveedor, N° de pedido..."
              style={{ width:"100%", padding:"9px 32px 9px 36px", background:"#ffffff", border:"1px solid #E2E8F0", borderRadius:8, color:"#1A2B4A", fontFamily:"'Inter', sans-serif", fontSize:13, outline:"none", boxSizing:"border-box" }} />
            {search && <button onClick={() => setSearch("")} style={{ position:"absolute", right:8, top:"50%", transform:"translateY(-50%)", background:"none", border:"none", color:"#94A3B8", cursor:"pointer", fontSize:14, padding:2 }}><Icono n="cerrar" /></button>}
          </div>
          {q && <span style={{ fontSize:12, color:"#94A3B8" }}>{visibles.length} obra{visibles.length !== 1 ? "s" : ""}</span>}
          <div style={{ marginLeft:"auto" }}><SelectorVista vista={vista} onCambio={setVista} /></div>
        </div>
      )}

      {cargando ? (
        <div style={{ textAlign:"center", padding:60, color:"#94A3B8", fontSize:13 }}>Cargando...</div>
      ) : listas.length === 0 ? (
        <div style={{ textAlign:"center", padding:"80px 20px", background:"#ffffff", borderRadius:16, border:"1px solid #E8ECF0" }}>
          <div style={{ fontSize:32, marginBottom:12 }}><Icono n="madera" /></div>
          <div style={{ fontSize:13, color:"#94A3B8" }}>Sin obras. Se crean automáticamente al crear obras en Entregas.</div>
        </div>
      ) : visibles.length === 0 ? (
        <div style={{ textAlign:"center", padding:"60px 20px", background:"#ffffff", borderRadius:16, border:"1px solid #E8ECF0" }}>
          <div style={{ fontSize:28, marginBottom:10 }}><Icono n="buscar" /></div>
          <div style={{ fontSize:13, color:"#94A3B8" }}>Ninguna obra ni material coincide con "{search.trim()}".</div>
        </div>
      ) : vista === "tabla" ? (
        <TablaOrdenable filas={visibles.map(v => ({ ...v, id: v.l.id, entrega: entregaDeLista(v.l, obras), r: resumenes[v.idx] }))} onFila={v => setSelected(v.l)}
          ordenInicial={{ clave: "orden", asc: true }}
          columnas={[
            { clave: "orden", titulo: "Entrega", valor: v => visibles.findIndex(x => x.l.id === v.l.id), celda: v => v.entrega?.fecha ? <>{fmtDateAixa(v.entrega.fecha)}{v.entrega.estado === "terminado" ? <div style={{ fontSize:11, color:"#94A3B8" }}>Entregada</div> : null}</> : <span style={{ color:"#94A3B8" }}>Sin fecha</span> },
            { clave: "obra", titulo: "Obra", valor: v => v.l.obra_nombre, celda: v => <b>{v.l.obra_nombre}</b> },
            { clave: "items", titulo: "Ítems", alinear: "right", valor: v => (v.l.items || []).length },
            { clave: "pedir", titulo: "Falta pedir", alinear: "right", valor: v => v.r.faltaPedir.length, celda: v => v.r.faltaPedir.length ? <span style={{ color:"#D97706", fontWeight:700 }}>{v.r.faltaPedir.length}</span> : "—" },
            { clave: "recibir", titulo: "Falta recibir", alinear: "right", valor: v => v.r.faltaRecibir.length, celda: v => v.r.faltaRecibir.length ? <span style={{ color:"#2563EB", fontWeight:700 }}>{v.r.faltaRecibir.length}</span> : "—" },
            { clave: "estado", titulo: "Estado", valor: v => alertas.some(a => a.lista.id === v.l.id) ? 0 : v.r.completo ? 2 : 1,
              celda: v => alertas.some(a => a.lista.id === v.l.id) ? <span style={{ color:"#DC2626", fontWeight:600 }}><Icono n="alerta" /> Faltan y la entrega está cerca</span>
                : v.r.completo ? <span style={{ color:"#059669", fontWeight:600 }}><Icono n="check" /> Completo</span>
                : !(v.l.items || []).length ? <span style={{ color:"#94A3B8" }}>Sin materiales cargados</span> : "En curso" },
          ]} />
      ) : (
        <div className="grid-tarjetas" style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill, minmax(300px, 1fr))", gap:16 }}>
          {visibles.map(({ l, idx, itemsCoinc }, pos) => {
            const items = l.items || [];
            const r = resumenes[idx];
            const disponibles = r.stock + r.recibidos;
            const pct = items.length ? Math.round(disponibles/items.length*100) : 0;
            const urgente = alertas.find(a => a.lista.id === l.id);
            const entrega = entregaDeLista(l, obras);
            return (
              <div key={l.id} onClick={() => setSelected(l)}
                style={{ background:"#ffffff", border:`1px solid ${urgente?"#FCA5A5":r.completo?"#A7F3D0":"#E8ECF0"}`, borderRadius:14, overflow:"hidden", cursor:"pointer", animation:`fadeUp 0.35s ease ${pos*0.04}s both`, boxShadow:"0 1px 4px rgba(26,43,74,0.05)" }}>
                <div style={{ height:4, background: urgente?"#DC2626":r.completo?"#059669":pct>0?"#D97706":"#CBD5E1" }} />
                <div style={{ padding:"18px 18px 16px" }}>
                  <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", marginBottom:8 }}>
                    <div style={{ fontFamily:"'Sora', sans-serif", fontSize:15, fontWeight:700, color:"#1A2B4A", flex:1, lineHeight:1.35, paddingRight:8 }}>{l.obra_nombre}</div>
                    <div style={{ fontSize:11, fontWeight:700, padding:"3px 9px", borderRadius:6, background:"#F0FDF4", color:"#059669", border:"1px solid #A7F3D0", whiteSpace:"nowrap" }}>{items.length} ítem{items.length!==1?"s":""}</div>
                  </div>
                  {l.obra_lugar && <div style={{ fontSize:12, color:"#64748B", marginBottom:6 }}><Icono n="ubicacion" /> {l.obra_lugar}</div>}
                  {entrega?.fecha && entrega.estado !== "terminado" && (
                    <div style={{ fontSize:12, color: urgente?"#DC2626":"#64748B", fontWeight: urgente?700:400, marginBottom:8 }}><Icono n="calendario" /> Entrega {fmtDateAixa(entrega.fecha)} · {textoDiasEntrega(diasHastaFecha(entrega.fecha))}</div>
                  )}
                  {items.length === 0 ? (
                    <div style={{ fontSize:12, color:"#94A3B8" }}>Sin materiales cargados</div>
                  ) : (
                    <>
                      <div style={{ display:"flex", gap:5, flexWrap:"wrap", marginBottom:8 }}>
                        {r.completo
                          ? <div style={{ fontSize:11, fontWeight:700, padding:"2px 8px", borderRadius:5, background:"#ECFDF5", color:"#059669", border:"1px solid #A7F3D0" }}><Icono n="checkCirculo" /> Todos los materiales disponibles</div>
                          : <>
                              {r.faltaPedir.length>0&&<div style={{ fontSize:11, fontWeight:600, padding:"2px 8px", borderRadius:5, background:"#FFF7ED", color:"#D97706", border:"1px solid #FDE68A" }}><Icono n="carrito" /> Falta pedir {r.faltaPedir.length}</div>}
                              {r.faltaRecibir.length>0&&<div style={{ fontSize:11, fontWeight:600, padding:"2px 8px", borderRadius:5, background:"#EFF6FF", color:"#2563EB", border:"1px solid #BFDBFE" }}><Icono n="camion" /> Falta recibir {r.faltaRecibir.length}</div>}
                            </>}
                        {r.stock>0&&<div style={{ fontSize:11, padding:"2px 8px", borderRadius:5, background:"#F5F3FF", color:"#7C3AED", border:"1px solid #DDD6FE" }}>{r.stock} en stock</div>}
                      </div>
                      <div style={{ height:6, background:"#F1F5F9", borderRadius:99, overflow:"hidden" }}>
                        <div style={{ height:"100%", width:`${pct}%`, background: pct===100?"#059669":"#0F766E", borderRadius:99, transition:"width 0.4s" }} />
                      </div>
                      <div style={{ fontSize:11, color:"#94A3B8", marginTop:4, textAlign:"right" }}>{pct}% disponible</div>
                    </>
                  )}
                  {itemsCoinc.length > 0 && (
                    <div style={{ marginTop:10, padding:"8px 10px", background:"#FEFCE8", border:"1px solid #FDE68A", borderRadius:8, fontSize:12, color:"#713F12" }}>
                      <div style={{ fontWeight:700, marginBottom:4 }}><Icono n="buscar" /> {itemsCoinc.length} material{itemsCoinc.length !== 1 ? "es" : ""} coincide{itemsCoinc.length !== 1 ? "n" : ""}:</div>
                      {itemsCoinc.slice(0, 4).map(it => (
                        <div key={it.id} style={{ display:"flex", justifyContent:"space-between", gap:8, padding:"2px 0" }}>
                          <span style={{ overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{[it.nombre, it.color, it.proveedor].filter(Boolean).join(" · ")}</span>
                          <span style={{ flexShrink:0, fontWeight:600, color:(ESTADO_MAT_COLORS[it.estado] || ESTADO_MAT_COLORS.pendiente).text }}>{ESTADOS_MAT[it.estado || "pendiente"]}</span>
                        </div>
                      ))}
                      {itemsCoinc.length > 4 && <div style={{ color:"#A16207", marginTop:2 }}>y {itemsCoinc.length - 4} más…</div>}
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
        const entrega = entregaDeLista(selected, obras);
        const diasEntrega = entrega?.fecha ? diasHastaFecha(entrega.fecha) : null;
        const urgente = diasEntrega !== null && entrega.estado !== "terminado" && diasEntrega <= DIAS_ALERTA_MAT && !r.completo && items.length > 0;
        const obrasVinculables = obras.filter(o => o.estado !== "terminado").sort((a,b) => (a.nombre||"").localeCompare(b.nombre||""));
        return (
          <div onClick={e => e.target===e.currentTarget&&setSelected(null)} className="modal-fondo"
            style={{ position:"fixed", inset:0, background:"rgba(15,23,42,0.6)", backdropFilter:"blur(4px)", zIndex:200, display:"flex", alignItems:"center", justifyContent:"center", padding:16 }}>
            <CerrarConAtras onClose={() => setSelected(null)} />
            <div className="modal-caja" style={{ background:"#ffffff", borderRadius:14, width:"100%", maxWidth:860, maxHeight:"92vh", overflowY:"auto", boxShadow:"0 24px 60px rgba(15,23,42,0.2)", display:"flex", flexDirection:"column" }}>
              {/* Header */}
              <div style={{ padding:"18px 24px", borderBottom:"1px solid #F1F5F9", position:"sticky", top:0, background:"#fff", zIndex:10 }}>
                <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start" }}>
                  <div>
                    <h2 style={{ fontFamily:"'Sora', sans-serif", fontSize:17, fontWeight:700, color:"#1A2B4A", margin:0 }}>{selected.obra_nombre}</h2>
                    {selected.obra_lugar && <div style={{ fontSize:12, color:"#94A3B8", marginTop:2 }}><Icono n="ubicacion" /> {selected.obra_lugar}</div>}
                  </div>
                  <div style={{ display:"flex", gap:8, alignItems:"center", flexWrap:"wrap", justifyContent:"flex-end" }}>
                    <button onClick={() => { setNotasEdit(selected.notas||""); setShowNotasModal(true); }}
                      style={{ padding:"7px 12px", background:"#F8FAFC", border:"1px solid #E2E8F0", borderRadius:8, color:"#64748B", fontSize:12, cursor:"pointer" }}><Icono n="nota" /> Notas</button>
                    <button onClick={() => generarPDFMateriales(selected, entrega)}
                      style={{ padding:"7px 14px", background:"#0F766E", border:"none", borderRadius:8, color:"#fff", fontSize:12, fontWeight:600, cursor:"pointer" }}><Icono n="descargar" /> PDF</button>
                    {puedeImportar && <button onClick={() => setShowImportarIA(true)}
                      style={{ padding:"7px 14px", background:"#F5F3FF", border:"1px solid #DDD6FE", borderRadius:8, color:"#7C3AED", fontSize:12, fontWeight:600, cursor:"pointer" }}><Icono n="ia" /> Cargar con Claude</button>}
                    <button onClick={() => contrastar()} disabled={contrastando} title="Busca en el inventario del pañol (StockScanner) los materiales que figuran como Falta pedir y reserva para esta obra los que hay"
                      style={{ padding:"7px 12px", background:"#F5F3FF", border:"1px solid #DDD6FE", borderRadius:8, color:"#7C3AED", fontSize:12, fontWeight:600, cursor: contrastando ? "wait" : "pointer" }}>
                      {contrastando ? "Revisando..." : <><Icono n="paquete" /> Revisar en pañol</>}
                    </button>
                    <button onClick={() => abrirItemModal()}
                      style={{ padding:"7px 14px", background:"#1A2B4A", border:"none", borderRadius:8, color:"#fff", fontSize:12, fontWeight:600, cursor:"pointer" }}>+ Agregar</button>
                    {/* Los materiales de una entrega se archivan o eliminan desde Entregas */}
                    {!existentes.has(selected.obra_id) && <button onClick={() => eliminarMaterial(selected.id)}
                      style={{ padding:"7px 12px", background:"#FEF2F2", border:"1px solid #FECACA", borderRadius:8, color:"#DC2626", fontSize:12, fontWeight:600, cursor:"pointer" }}
                      onMouseEnter={e=>e.currentTarget.style.background="#FEE2E2"} onMouseLeave={e=>e.currentTarget.style.background="#FEF2F2"}>
                      <Icono n="basura" /> Eliminar
                    </button>}
                    <BotonFicha entrega={entrega} />
                    <button onClick={() => setSelected(null)} style={{ background:"#F8FAFC", border:"1px solid #E2E8F0", borderRadius:8, width:34, height:34, display:"flex", alignItems:"center", justifyContent:"center", cursor:"pointer", color:"#64748B", fontSize:16 }}><Icono n="cerrar" /></button>
                  </div>
                </div>
                {/* Entrega (desde Entregas) */}
                <div style={{ display:"flex", alignItems:"center", gap:8, marginTop:10, fontSize:12, color:"#64748B", flexWrap:"wrap" }}>
                  {entrega ? (
                    <span style={{ color: urgente?"#DC2626":"#64748B", fontWeight: urgente?700:500 }}>
                      <Icono n="calendario" /> Entrega: {entrega.fecha ? `${fmtDateAixa(entrega.fecha)}${entrega.estado !== "terminado" ? ` · ${textoDiasEntrega(diasEntrega)}` : " · entregada"}` : "sin fecha cargada en Entregas"}
                    </span>
                  ) : (
                    <>
                      <span><Icono n="calendario" /> Sin vincular a una obra de Entregas (no se puede alertar por fecha):</span>
                      <select value="" onChange={e => e.target.value && vincularEntrega(selected.id, e.target.value)} disabled={saving}
                        style={{ padding:"4px 8px", borderRadius:6, border:"1px solid #E2E8F0", background:"#F8FAFC", color:"#1A2B4A", fontSize:12, outline:"none" }}>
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
                  background: r.completo?"#ECFDF5":urgente?"#FEF2F2":"#FFFBEB",
                  border:`1px solid ${r.completo?"#A7F3D0":urgente?"#FECACA":"#FDE68A"}` }}>
                  {r.completo ? (
                    <div style={{ fontSize:13, fontWeight:700, color:"#059669" }}><Icono n="checkCirculo" /> Están todos los materiales para esta obra <span style={{ fontWeight:400 }}>({r.stock} en stock, {r.recibidos} recibidos)</span></div>
                  ) : (
                    <>
                      <div style={{ fontSize:13, fontWeight:700, color: urgente?"#DC2626":"#B45309", marginBottom:6 }}>
                        <Icono n="alerta" /> {urgente ? `Faltan materiales y la entrega es en ${diasEntrega <= 0 ? "0" : diasEntrega} día${diasEntrega===1?"":"s"}${diasEntrega < 0 ? " (vencida)" : ""}` : "Faltan materiales"}
                      </div>
                      {r.faltaPedir.length > 0 && <div style={{ fontSize:12, color:"#92400E", marginBottom:3 }}><Icono n="carrito" /> <strong>Falta pedir ({r.faltaPedir.length}):</strong> {r.faltaPedir.map(detalleFaltante).join(" · ")}</div>}
                      {r.faltaRecibir.length > 0 && <div style={{ fontSize:12, color:"#1E40AF" }}><Icono n="camion" /> <strong>Falta recibir ({r.faltaRecibir.length}):</strong> {r.faltaRecibir.map(it => `${detalleFaltante(it)}${it.proveedor ? ` — ${it.proveedor}` : ""}${it.orden_pedido ? ` (ped. ${it.orden_pedido})` : ""}`).join(" · ")}</div>}
                    </>
                  )}
                </div>
              )}

              {/* Progress bar */}
              {items.length > 0 && (
                <div style={{ padding:"10px 24px 0", background:"#fff" }}>
                  <div style={{ display:"flex", justifyContent:"space-between", fontSize:11, color:"#94A3B8", marginBottom:4 }}>
                    <span>{items.length} ítem{items.length!==1?"s":""} cargados</span>
                    <span>{pct}% disponible (en stock o recibido)</span>
                  </div>
                  <div style={{ height:6, background:"#F1F5F9", borderRadius:99, overflow:"hidden", marginBottom:12 }}>
                    <div style={{ height:"100%", width:`${pct}%`, background: pct===100?"#059669":"#0F766E", borderRadius:99, transition:"width 0.4s" }} />
                  </div>
                </div>
              )}

              {/* Items list */}
              <div style={{ padding:"12px 24px 24px", flex:1 }}>
                {items.length === 0 ? (
                  <div style={{ textAlign:"center", padding:"48px 20px", color:"#94A3B8", fontSize:13 }}>
                    <div style={{ fontSize:28, marginBottom:10 }}><Icono n="madera" /></div>
                    Sin materiales cargados. Hacé clic en "+ Agregar" para empezar.
                  </div>
                ) : (
                  <div style={{ display:"flex", flexDirection:"column", gap:10 }}>
                    {items.map(it => {
                      const ec = ESTADO_MAT_COLORS[it.estado] || ESTADO_MAT_COLORS.pendiente;
                      const medidas = [it.largo&&`L: ${it.largo}`, it.ancho&&`An: ${it.ancho}`, it.espesor&&`Esp: ${it.espesor}`].filter(Boolean).join("  ·  ");
                      const ok = it.estado==="recibido" || it.estado==="stock";
                      const buscado = itemCoincide(it);
                      const archivos = it.archivos || [];
                      const desplegado = abierto === it.id;
                      return (
                        <div key={it.id} onClick={() => setAbierto(desplegado ? null : it.id)} title={desplegado ? "Tocá para cerrar" : "Tocá para ver los archivos"}
                          style={{ background: ok?"#F0FDF4":"#F8FAFC", border:`1px solid ${buscado?"#EAB308":desplegado?"#94A3B8":ok?"#A7F3D0":"#E2E8F0"}`, boxShadow: buscado?"0 0 0 2px #FEF08A":"none", borderRadius:10, padding:"14px 16px", cursor:"pointer" }}>
                          <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", gap:10 }}>
                            <div style={{ flex:1 }}>
                              <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:6 }}>
                                <div style={{ fontFamily:"'Sora', sans-serif", fontSize:14, fontWeight:700, color:"#1A2B4A" }}>{it.nombre}</div>
                                {it.tipo && <div style={{ fontSize:11, padding:"2px 8px", borderRadius:5, background:"#F1F5F9", color:"#475569", border:"1px solid #E2E8F0" }}>{it.tipo}</div>}
                              </div>
                              <div style={{ display:"flex", flexWrap:"wrap", gap:12, fontSize:12, color:"#64748B" }}>
                                {(it.cantidad||it.unidad) && <span><Icono n="paquete" /> {it.cantidad} {it.unidad}</span>}
                                {medidas && <span><Icono n="regla" /> {medidas}</span>}
                                {it.color && <span><Icono n="paleta" /> {it.color}</span>}
                                {it.terminacion && <span><Icono n="ia" /> {it.terminacion}</span>}
                                {it.marca && <span><Icono n="etiqueta" /> {it.marca}</span>}
                                {it.proveedor && <span><Icono n="tienda" /> {it.proveedor}</span>}
                                {it.orden_pedido && <span><Icono n="lista" /> Pedido {it.orden_pedido}</span>}
                                {it.numero_remito && <span><Icono n="recibo" /> Remito {it.numero_remito}</span>}
                                {it.estado === "parcial" && <span style={{ color:"#DC2626", fontWeight:600 }}><Icono n="alerta" /> {it.cantidad_recibida ? `Llegaron ${it.cantidad_recibida} de ${it.cantidad || "?"}` : "Llegó incompleto"}</span>}
                                {archivos.length > 0 && <span style={{ color:"#0F766E", fontWeight:600 }}><Icono n="clip" /> {archivos.length} archivo{archivos.length !== 1 ? "s" : ""}</span>}
                              </div>
                              {it.notas && <div style={{ marginTop:6, fontSize:12, color:"#94A3B8", fontStyle:"italic" }}>"{it.notas}"</div>}
                              {it.estado === "stock" && it.stock_ref?.codigo && (
                                <div style={{ marginTop:6, fontSize:12, color: entrega?.estado === "terminado" ? "#059669" : "#7C3AED", fontWeight:600 }}>
                                  <Icono n={entrega?.estado === "terminado" ? "checkCirculo" : "bloqueado"} /> {entrega?.estado === "terminado" ? "Descontado del pañol" : "Reservado en el pañol"}: {it.stock_ref.cantidad} {it.stock_ref.unidad || ""} · {it.stock_ref.nombre}
                                  {it.stock_ref.auto && <span style={{ fontWeight:400, color:"#94A3B8" }}> (automático)</span>}
                                </div>
                              )}
                              {it.stock_aviso && (!it.estado || it.estado === "pendiente") && (
                                <div style={{ marginTop:6, fontSize:12, color:"#92400E", background:"#FFFBEB", border:"1px solid #FDE68A", borderRadius:6, padding:"4px 8px" }}><Icono n="paquete" /> {it.stock_aviso}</div>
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
                                  style={{ padding:"4px 10px", background:"#fff", border:"1px solid #E2E8F0", borderRadius:6, color:"#64748B", fontSize:11, cursor:"pointer" }}>Editar</button>
                                <button onClick={() => eliminarItem(it.id)}
                                  style={{ padding:"4px 8px", background:"#FEF2F2", border:"1px solid #FECACA", borderRadius:6, color:"#DC2626", fontSize:11, cursor:"pointer" }}><Icono n="cerrar" /></button>
                              </div>
                            </div>
                          </div>
                          {desplegado && (
                            <div onClick={e => e.stopPropagation()} style={{ marginTop:12, paddingTop:12, borderTop:"1px solid #E2E8F0", cursor:"default" }}>
                              <div style={{ fontSize:12, fontWeight:600, color:"#475569", marginBottom:8 }}><Icono n="clip" /> Archivos</div>
                              {archivos.length === 0 ? (
                                <div style={{ fontSize:12, color:"#94A3B8" }}>Este material no tiene archivos. Tocá "Editar" para agregar.</div>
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
          <div className="modal-caja" style={{ background:"#fff", borderRadius:14, width:"100%", maxWidth:560, maxHeight:"90vh", overflowY:"auto", padding:24, boxShadow:"0 24px 60px rgba(15,23,42,0.2)" }}>
            <h3 style={{ fontFamily:"'Sora', sans-serif", fontSize:16, fontWeight:700, color:"#1A2B4A", margin:"0 0 14px" }}>{editingItem ? "Editar material" : "Agregar material"}</h3>
            {/* Un material nuevo siempre entra como "Falta pedir": quien controla el stock del pañol lo marca después como "En stock" si ya está */}
            {!editingItem && (
              <div style={{ padding:"9px 12px", borderRadius:8, background:"#FFF7ED", border:"1px solid #FDE68A", color:"#92400E", fontSize:12, marginBottom:16, display:"flex", alignItems:"center", gap:6 }}>
                <Icono n="carrito" /> Se carga como <b>Falta pedir</b>. Quien controla el pañol lo marca como "En stock" si ya está.
              </div>
            )}
            {editingItem && <div style={{ display:"flex", gap:8, marginBottom:16 }}>
              {[{ stock:false, label:"Hay que pedirlo", icono:"carrito" }, { stock:true, label:"Lo tenemos en stock", icono:"paquete" }].map(op => {
                const activo = (itemData.estado === "stock") === op.stock;
                return (
                  <button key={op.label} type="button"
                    onClick={() => setItemData(d => ({ ...d, estado: op.stock ? "stock" : (d.estado === "stock" ? "pendiente" : d.estado) }))}
                    style={{ flex:1, padding:"10px", borderRadius:8, fontSize:13, fontWeight:600, cursor:"pointer",
                      border:`1.5px solid ${activo ? (op.stock?"#7C3AED":"#D97706") : "#E2E8F0"}`,
                      background: activo ? (op.stock?"#F5F3FF":"#FFF7ED") : "#F8FAFC",
                      color: activo ? (op.stock?"#7C3AED":"#D97706") : "#64748B", display:"flex", alignItems:"center", justifyContent:"center", gap:6 }}><Icono n={op.icono} />{op.label}</button>
                );
              })}
            </div>}
            <div className="grid-form" style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
              {CAMPOS_ITEM.map(f => (
                <div key={f.key} style={{ gridColumn: f.full ? "1 / -1" : "auto" }}>
                  <label style={{ display:"block", fontSize:12, fontWeight:600, color:"#475569", marginBottom:5 }}>{f.label}</label>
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
                      onChange={e => { const v = e.target.value; setItemData(d => {
                        const n = { ...d, [f.key]: v };
                        // La cantidad a reservar sigue a la cantidad del material
                        const cant = f.key === "cantidad" ? cantidadEntera(v) : 0;
                        if (cant > 0 && d.stock_ref) n.stock_ref = { ...d.stock_ref, cantidad: cant };
                        return n;
                      }); }} />
                  )}
                </div>
              ))}
            </div>
            <PanolMaterial itemData={itemData} setItemData={setItemData} nuevo={!editingItem} entregada={entregaDeLista(selected, obras)?.estado === "terminado"} />
            {/* Archivos del material (PDF, fotos, planos, planillas...) */}
            <div style={{ marginTop:16 }}>
              <label style={{ display:"block", fontSize:12, fontWeight:600, color:"#475569", marginBottom:5 }}>Archivos</label>
              <div onClick={() => !subiendoArch && archRef.current?.click()}
                onDragOver={e => e.preventDefault()}
                onDrop={e => { e.preventDefault(); if (!subiendoArch) subirArchivosItem([...e.dataTransfer.files]); }}
                style={{ border:"2px dashed #CBD5E1", borderRadius:10, padding:"14px 12px", textAlign:"center", cursor: subiendoArch ? "wait" : "pointer", background:"#F8FAFC" }}>
                <div style={{ fontSize:13, fontWeight:600, color:"#1A2B4A" }}>{subiendoArch ? <><Icono n="reloj_arena" /> Subiendo...</> : <><Icono n="clip" /> Adjuntar archivos</>}</div>
                <div style={{ fontSize:11, color:"#94A3B8", marginTop:2 }}>PDF, fotos (JPG/PNG), planos, Excel... Podés elegir varios.</div>
                <input ref={archRef} type="file" multiple style={{ display:"none" }}
                  onChange={e => { subirArchivosItem([...(e.target.files || [])]); e.target.value = ""; }} />
              </div>
              {(itemData.archivos || []).length > 0 && (
                <div style={{ marginTop:8 }}><ListaArchivos archivos={itemData.archivos} onQuitar={quitarArchivoItem} /></div>
              )}
            </div>
            <div style={{ display:"flex", gap:10, marginTop:20 }}>
              <button onClick={cerrarItemModal} disabled={subiendoArch} style={{ flex:1, padding:"10px", border:"1px solid #E2E8F0", borderRadius:8, background:"#F8FAFC", color:"#64748B", cursor: subiendoArch ? "not-allowed" : "pointer", fontSize:13 }}>Cancelar</button>
              <button onClick={guardarItem} disabled={saving || subiendoArch}
                style={{ flex:1, padding:"10px", border:"none", borderRadius:8, background: saving || subiendoArch?"#94A3B8":"#1A2B4A", color:"#fff", cursor: saving || subiendoArch?"not-allowed":"pointer", fontSize:13, fontWeight:600 }}>{saving?"Guardando...":subiendoArch?"Subiendo archivos...":editingItem?"Actualizar":"Agregar"}</button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: NOTAS */}
      {showNotasModal && (
        <div onClick={e => e.target===e.currentTarget&&setShowNotasModal(false)} className="modal-fondo"
          style={{ position:"fixed", inset:0, background:"rgba(15,23,42,0.65)", zIndex:300, display:"flex", alignItems:"center", justifyContent:"center", padding:16 }}>
          <CerrarConAtras onClose={() => setShowNotasModal(false)} />
          <div className="modal-caja" style={{ background:"#fff", borderRadius:14, width:"100%", maxWidth:400, padding:24, boxShadow:"0 24px 60px rgba(15,23,42,0.2)" }}>
            <h3 style={{ fontFamily:"'Sora', sans-serif", fontSize:16, fontWeight:700, color:"#1A2B4A", margin:"0 0 14px" }}>Notas de la obra</h3>
            <textarea value={notasEdit} onChange={e=>setNotasEdit(e.target.value)} rows={5}
              style={{ ...si, resize:"vertical", lineHeight:1.5 }} placeholder="Aclaraciones generales sobre los materiales..." />
            <div style={{ display:"flex", gap:10, marginTop:16 }}>
              <button onClick={() => setShowNotasModal(false)} style={{ flex:1, padding:"10px", border:"1px solid #E2E8F0", borderRadius:8, background:"#F8FAFC", color:"#64748B", cursor:"pointer", fontSize:13 }}>Cancelar</button>
              <button onClick={async () => { if (await guardarLista(selected.id, { notas: notasEdit })) setShowNotasModal(false); }} disabled={saving}
                style={{ flex:1, padding:"10px", border:"none", borderRadius:8, background:"#1A2B4A", color:"#fff", cursor:"pointer", fontSize:13, fontWeight:600 }}>Guardar</button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: AGREGAR ENTREGA */}
      {showNuevaObra && <ModalElegirEntrega titulo="Vincular una entrega a Materiales" color="#0F766E"
        entregas={obras.filter(e => !listasTodas.some(l => l.obra_id === e.id))}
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
  const link = { fontSize:11, color:"#2563EB", textDecoration:"none", fontWeight:600, whiteSpace:"nowrap" };
  return (
    <div style={{ border:"1px solid #E2E8F0", borderRadius:10, overflow:"hidden", background:"#fff" }}>
      {archivos.map((f, i) => {
        const img = esImagen(f);
        return (
          <div key={f.path || f.url} style={{ display:"flex", alignItems:"center", gap:10, padding:"8px 10px", borderBottom: i < archivos.length - 1 ? "1px solid #F1F5F9" : "none" }}>
            {img ? (
              <img src={f.url} alt={f.name} onClick={() => onFoto ? onFoto(f) : window.open(f.url, "_blank", "noopener")}
                style={{ width:44, height:44, objectFit:"cover", borderRadius:6, border:"1px solid #E2E8F0", cursor:"pointer", flexShrink:0 }} />
            ) : (
              <div style={{ width:44, height:44, borderRadius:6, background:"#F1F5F9", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
                <Icono n={extArchivo(f.name) === "pdf" ? "documento" : ["xls","xlsx","xlsm","csv","ods"].includes(extArchivo(f.name)) ? "grafico" : "archivo"} tam={20} color="#64748B" />
              </div>
            )}
            <div style={{ flex:1, minWidth:0 }}>
              <div style={{ fontSize:13, fontWeight:500, color:"#1A2B4A", overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{f.name}</div>
              {f.size ? <div style={{ fontSize:11, color:"#94A3B8" }}>{fmtTam(f.size)}</div> : null}
            </div>
            {img && onFoto
              ? <button onClick={() => onFoto(f)} style={{ ...link, background:"none", border:"none", cursor:"pointer", padding:0 }}>Ver</button>
              : <a href={f.url} target="_blank" rel="noreferrer" style={link}>Ver</a>}
            <a href={urlDescarga(f)} download={f.name} style={link}>Descargar</a>
            {onQuitar && <button onClick={() => onQuitar(f.path)} title="Quitar" style={{ background:"none", border:"none", color:"#CBD5E1", cursor:"pointer", fontSize:16, padding:"0 2px" }}
              onMouseEnter={e => e.currentTarget.style.color="#EF4444"} onMouseLeave={e => e.currentTarget.style.color="#CBD5E1"}><Icono n="cerrar" /></button>}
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
  const btn = { padding:"5px 10px", borderRadius:6, border:"1px solid #DDD6FE", background:"#fff", color:"#7C3AED", fontSize:12, fontWeight:600, cursor:"pointer" };
  return (
    <div style={{ marginTop:16, padding:"12px 14px", borderRadius:10, border:"1px solid #DDD6FE", background:"#FAF5FF" }}>
      <div style={{ fontSize:12, fontWeight:700, color:"#6D28D9", marginBottom:6 }}><Icono n="paquete" /> Pañol (StockScanner)</div>
      {error && <div style={{ fontSize:12, color:"#DC2626", marginBottom:6 }}>No se pudo leer el pañol: {error}</div>}
      {entregada && ref && <div style={{ fontSize:11, color:"#64748B", marginBottom:6 }}>La entrega ya figura entregada: lo reservado ya se descontó del pañol y cambiarlo acá no lo vuelve a mover.</div>}
      {ref ? (
        <div style={{ display:"flex", alignItems:"center", gap:8, flexWrap:"wrap" }}>
          <div style={{ flex:"1 1 200px", minWidth:0 }}>
            <div style={{ fontSize:13, fontWeight:600, color:"#1A2B4A" }}>{ref.nombre} <span style={{ fontWeight:400, color:"#94A3B8", fontSize:11 }}>{ref.codigo}</span></div>
            <div style={{ fontSize:11, color:"#64748B" }}>
              {enStock ? (ref.auto ? "Reservado automáticamente" : "Reservado a mano") : "Vinculado, sin reservar (el material no está \"En stock\")"}
              {prodActual ? ` · en el pañol: ${prodActual.stock} (disponible ${disp(prodActual)})` : productos ? " · ya no está en el inventario" : ""}
            </div>
          </div>
          <label style={{ fontSize:12, color:"#475569", display:"flex", alignItems:"center", gap:6 }}>Reservar
            <input type="number" min="1" step="1" value={ref.cantidad ?? ""} onChange={e => setItemData(d => ({ ...d, stock_ref: { ...d.stock_ref, cantidad: e.target.value === "" ? "" : Math.max(1, Math.ceil(Number(e.target.value) || 1)) } }))}
              style={{ width:70, padding:"5px 8px", borderRadius:6, border:"1px solid #DDD6FE", fontSize:12 }} />
            {ref.unidad || ""}
          </label>
          <button type="button" style={btn} onClick={() => setEligiendo(v => !v)}>Cambiar</button>
          {!enStock && itemData.stock_aviso && <div style={{ flexBasis:"100%", fontSize:12, color:"#92400E" }}>{itemData.stock_aviso} Queda en "Falta pedir"; se reserva solo cuando haya (botón "Revisar en pañol").</div>}
          {enStock && prodActual && disp(prodActual) < (Number(ref.cantidad) || 0) && (
            <div style={{ flexBasis:"100%", fontSize:12, color:"#DC2626" }}>Ojo: en el pañol hay solo {Math.max(0, disp(prodActual))} disponibles. Si lo dejás "En stock" se reserva igual y el pañol queda en negativo; si no está, marcá "Hay que pedirlo".</div>
          )}
          <button type="button" style={{ ...btn, color:"#DC2626", borderColor:"#FECACA" }} onClick={quitar}>Quitar</button>
        </div>
      ) : (
        <div style={{ display:"flex", alignItems:"center", gap:8, flexWrap:"wrap" }}>
          <div style={{ flex:1, fontSize:12, color:"#64748B" }}>
            {itemData.stock_aviso || (nuevo ? "Al guardar se busca solo en el pañol; también podés elegir el producto ahora." : "Sin producto del pañol vinculado. Elegilo para reservarlo, o usá \"Revisar en pañol\" en la obra.")}
          </div>
          <button type="button" style={btn} onClick={() => setEligiendo(v => !v)}>Elegir producto</button>
        </div>
      )}
      {eligiendo && (
        <div style={{ marginTop:10 }}>
          <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar en el inventario (nombre, código, marca)..."
            style={{ width:"100%", padding:"8px 10px", borderRadius:8, border:"1px solid #DDD6FE", fontSize:12, boxSizing:"border-box", outline:"none" }} />
          <div style={{ maxHeight:220, overflowY:"auto", marginTop:6, border:"1px solid #EDE9FE", borderRadius:8, background:"#fff" }}>
            {productos === null ? <div style={{ padding:10, fontSize:12, color:"#94A3B8" }}>Cargando inventario...</div>
              : !filtrados.length ? <div style={{ padding:10, fontSize:12, color:"#94A3B8" }}>Ningún producto coincide.</div>
              : filtrados.map(p => {
                const d = disp(p);
                return (
                  <div key={p.codigo} onClick={() => elegir(p)} style={{ display:"flex", gap:8, alignItems:"center", padding:"7px 10px", cursor:"pointer", borderBottom:"1px solid #F5F3FF" }}
                    onMouseEnter={e => e.currentTarget.style.background = "#F5F3FF"} onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
                    <div style={{ flex:1, minWidth:0 }}>
                      <div style={{ fontSize:12, color:"#1A2B4A", fontWeight:500, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{p.nombre}</div>
                      <div style={{ fontSize:11, color:"#94A3B8" }}>{p.codigo}{p.marca ? ` · ${p.marca}` : ""}{p.reservado ? ` · ${p.reservado} reservado para otras obras` : ""}</div>
                    </div>
                    <span style={{ fontSize:12, fontWeight:700, color: d >= (cantMaterial || 1) ? "#059669" : d > 0 ? "#D97706" : "#DC2626", whiteSpace:"nowrap" }}>{d} {p.unidad || ""} disp.</span>
                  </div>
                );
              })}
          </div>
        </div>
      )}
    </div>
  );
}
