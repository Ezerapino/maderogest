// Pestaña Entregas
import { useState, useEffect } from "react";
import { avisar, confirmar } from "../lib/avisos.js";
import { agregarHistorial, crearObraConEntrega, crearRegistrosEntrega, eliminarEntregaDefinitiva, eliminarObraDefinitiva, enviarAvisoAhora, getAgregados, insertAgregado, nombreEntrega, patchEntregas, patchProyecto, renombrarObra, sincronizarEntrega, sincronizarPanol, upsertObra } from "../lib/datos.js";
import { buscarParecidos, diasRestantes, formatDate, getStatus, uid } from "../lib/formato.js";
import { generarPDF } from "../lib/pdf.js";
import { mueblesDeEntrega } from "../lib/tandas.js";
import { imprimirTableroGeneral } from "../lib/tablero.js";
import { ESTADO_LABELS, PRIORIDAD_ESTADO, SC_ENTREGA, STATUS_META, estadoEntrega, normalizarMuebles } from "../lib/produccion.js";
import { linkFicha, navegar, useRuta, volver } from "../lib/rutas.js";
import { DIAS_RIESGO, PROD_MINIMA_RIESGO } from "../lib/riesgo.js";
import { FichaObra } from "./FichaObra.jsx";
import { FiltroMes, ListaRemito, MenuMas, ModalEntregar, UltimoAviso } from "../components/comunes.jsx";
import { ModalInformeIA } from "./Produccion.jsx";
import { CerrarConAtras } from "../lib/atras.js";
import { Icono } from "../components/Icono.jsx";

export function EntregasModule({ sesion, obras, proyectos, tandas = [], recargarObras, riesgos = {} }) {
  const [enviandoAviso, setEnviandoAviso] = useState(false);
  const [filter, setFilter] = useState("todas");
  const [search, setSearch] = useState("");
  const [mesFilter, setMesFilter] = useState("");
  const [modal, setModal] = useState(null); // { modo: "nueva-obra" | "editar-obra" | "nueva-entrega" | "editar-entrega", proyecto, entrega }
  const [detalleId, setDetalleId] = useState(null);
  const [verArchivo, setVerArchivo] = useState(false);
  const [entregando, setEntregando] = useState(null);   // entrega que se está por marcar como entregada
  const [guardando, setGuardando] = useState(false);
  const [informeIA, setInformeIA] = useState(null);
  const { fichaId } = useRuta();

  const isAdmin = sesion.rol === "admin";
  const puedeArchivar = isAdmin || sesion.rol === "operario";
  const puedeInformeIA = ["admin", "operario", "finanzas"].includes(sesion.rol);
  const entregas = obras.filter(o => !o.archivada);
  const activas = entregas.filter(o => o.estado !== "terminado");
  const urgentes = activas.filter(o => { if (!o.fecha) return false; const d = diasRestantes(o.fecha); return d >= 0 && d <= 7; });
  const proximas = activas.filter(o => { if (!o.fecha) return false; const d = diasRestantes(o.fecha); return d > 7 && d <= 21; });
  const terminadas = entregas.filter(o => o.estado === "terminado");
  const proyectoDe = e => proyectos.find(p => p.id === e.proyecto_id);
  const enArchivo = proyectos.filter(p => p.archivada).length + obras.filter(o => o.archivada && !proyectoDe(o)?.archivada).length;

  const hayFiltro = !!(search || mesFilter || filter !== "todas");
  function coincide(o, p) {
    if (search) {
      const q = search.toLowerCase();
      if (![p.nombre, p.lugar, p.orden_trabajo, o.nombre, o.etiqueta, o.notas].some(t => (t || "").toLowerCase().includes(q))) return false;
    }
    if (mesFilter && !(o.fecha || "").startsWith(mesFilter) && !(o.fecha_inicio || "").startsWith(mesFilter)) return false;
    if (filter === "todas") return true;
    if (filter === "riesgo") return !!riesgos[o.id];
    const s = estadoEntrega(o).status;
    return filter === "urgent" ? (s === "urgent" || s === "vencida") : s === filter;
  }
  const porFecha = (a, b) => (a.fecha || "9999").localeCompare(b.fecha || "9999");
  const grupos = proyectos.filter(p => !p.archivada).map(p => {
    const todas = entregas.filter(e => e.proyecto_id === p.id).sort(porFecha);
    const visibles = todas.filter(e => coincide(e, p));
    const peor = visibles.map(e => estadoEntrega(e).status).sort((a, b) => PRIORIDAD_ESTADO[a] - PRIORIDAD_ESTADO[b])[0] || "ok";
    const proxima = visibles.filter(e => e.estado !== "terminado").map(e => e.fecha || "9999").sort()[0];
    const ultima = todas.map(e => e.fecha || "").sort().pop() || "";
    return { p, todas, visibles, peor, proxima, ultima };
  }).filter(g => g.visibles.length || (!hayFiltro && !g.todas.length))
    .sort((a, b) => {
      if (a.proxima && !b.proxima) return -1;
      if (!a.proxima && b.proxima) return 1;
      return a.proxima ? a.proxima.localeCompare(b.proxima) : b.ultima.localeCompare(a.ultima);
    });
  const entregasVisibles = grupos.reduce((s, g) => s + g.visibles.length, 0);

  async function guardar({ obraForm, entregaForm }) {
    const ahora = new Date().toISOString();
    setGuardando(true);
    try {
      if (modal.modo === "nueva-obra") {
        await crearObraConEntrega({ nombre: obraForm.nombre, lugar: obraForm.lugar, orden_trabajo: obraForm.orden_trabajo, entrega: entregaForm, sesion });
      } else if (modal.modo === "editar-obra") {
        await renombrarObra(modal.proyecto.id, { nombre: obraForm.nombre, lugar: obraForm.lugar, orden_trabajo: obraForm.orden_trabajo });
      } else {
        const p = modal.proyecto, existente = modal.entrega;
        const etiqueta = entregaForm.etiqueta.trim() || null;
        const e = {
          ...(existente || {}), id: existente?.id || uid(), proyecto_id: p.id, etiqueta, nombre: nombreEntrega(p, etiqueta), lugar: p.lugar,
          fecha: entregaForm.fecha || null, fecha_inicio: entregaForm.fecha_inicio || null, estado: entregaForm.estado,
          muebles: entregaForm.muebles, notas: entregaForm.notas, archivada: existente?.archivada || false,
          creado_por: existente ? existente.creado_por : sesion.id, creado_en: existente ? existente.creado_en : ahora,
          editado_por: existente ? sesion.id : null, editado_en: existente ? ahora : null,
        };
        if (!existente) {
          // Si la obra tenía una sola entrega sin etiqueta, pasa a ser la "1ª entrega"
          const hermanas = entregas.filter(x => x.proyecto_id === p.id);
          if (hermanas.length === 1 && !hermanas[0].etiqueta) {
            const primera = { ...hermanas[0], etiqueta: "1ª entrega", nombre: nombreEntrega(p, "1ª entrega") };
            await patchEntregas(`id=eq.${primera.id}`, { etiqueta: primera.etiqueta, nombre: primera.nombre });
            await sincronizarEntrega(primera);
          }
        }
        await upsertObra(e);
        await agregarHistorial({ obra_id: e.id, obra_nombre: e.nombre, usuario_id: sesion.id, usuario_nombre: sesion.nombre, accion: existente ? "editó" : "creó", detalle: existente ? "Entrega actualizada" : "Entrega agregada" });
        if (existente) await sincronizarEntrega(e);
        else await crearRegistrosEntrega(e);
        // Pasó a "Terminado" desde el formulario: se archiva igual que con "Entregar"
        if (e.estado === "terminado" && (existente?.estado || "pendiente") !== "terminado") {
          try {
            const r = await archivarEntregada(e, new Date().toISOString());
            avisar(r.obraArchivada ? `"${e.nombre}" entregada. Era la última: la obra pasó a "Archivo".` : `"${e.nombre}" entregada y archivada (queda en "Archivo").`, { tipo: "ok" });
          } catch (err) { avisar(`Se guardó como entregada, pero no se pudo archivar: ${err.message}`, { tipo: "error" }); }
        }
      }
      await recargarObras();
      setModal(null);
    } catch (err) { avisar(`Error al guardar: ${err.message}`, { tipo: "error" }); }
    setGuardando(false);
  }

  // Al entregarse, la entrega se archiva sola (y con ella su tarjeta de Producción y su lista de Materiales;
  // la de Avance de Obra sigue a la vista hasta que se marque "Obra finalizada"). Si a la obra ya no le quedan
  // entregas sin entregar, se archiva la obra entera (con sus tandas y materiales generales).
  // Devuelve cómo deshacerlo: { obraArchivada, deshacer() }.
  async function archivarEntregada(e, ahora) {
    const p = proyectoDe(e);
    const quedan = p ? entregas.filter(x => x.proyecto_id === p.id && x.id !== e.id && x.estado !== "terminado") : [];
    const obraArchivada = !!p && !quedan.length;
    if (obraArchivada) {
      await patchEntregas(`proyecto_id=eq.${p.id}&archivada=is.false`, { archivada: true, archivada_en: ahora });
      await patchProyecto(p.id, { archivada: true, archivada_en: ahora });
    } else {
      await patchEntregas(`id=eq.${e.id}`, { archivada: true, archivada_en: ahora });
    }
    await agregarHistorial({ obra_id: e.id, obra_nombre: e.nombre, usuario_id: sesion.id, usuario_nombre: sesion.nombre, accion: "archivó", detalle: obraArchivada ? "Entregada: obra archivada sola (no le quedan entregas)" : "Entregada: archivada sola" }).catch(() => {});
    return {
      obraArchivada,
      async deshacer() {
        if (obraArchivada) {
          await patchEntregas(`proyecto_id=eq.${p.id}&archivada_en=eq.${encodeURIComponent(ahora)}`, { archivada: false, archivada_en: null });
          await patchProyecto(p.id, { archivada: false, archivada_en: null });
        } else {
          await patchEntregas(`id=eq.${e.id}`, { archivada: false, archivada_en: null });
        }
      },
    };
  }

  // Solo cambia el estado (no reescribe la entrega entera, para no pisar lo que otro haya editado), la archiva y se puede deshacer
  async function marcarEntregada(e, remito = []) {
    const antes = e.estado || "pendiente";
    const remitoAntes = e.remito || [];
    const ahora = new Date().toISOString();
    let archivo = null;
    try {
      await patchEntregas(`id=eq.${e.id}`, { estado: "terminado", ...(remito.length ? { remito: [...remitoAntes, ...remito] } : {}), editado_por: sesion.id, editado_en: ahora });
      try { archivo = await archivarEntregada(e, ahora); }
      catch (err) { avisar(`Se marcó como entregada, pero no se pudo archivar: ${err.message}`, { tipo: "error" }); }
      await recargarObras();
    } catch (err) { avisar(`No se pudo marcar como entregada: ${err.message}`, { tipo: "error" }); return; }
    setDetalleId(null);
    const texto = !archivo ? `"${e.nombre}" marcada como entregada.`
      : archivo.obraArchivada ? `"${e.nombre}" entregada. Era la última: la obra pasó a "Archivo".`
      : `"${e.nombre}" entregada y archivada (queda en "Archivo").`;
    avisar(texto, { tipo: "ok", deshacer: async () => {
      try {
        if (archivo) await archivo.deshacer();
        await patchEntregas(`id=eq.${e.id}`, { estado: antes, ...(remito.length ? { remito: remitoAntes } : {}) });
        await recargarObras();
      }
      catch (err) { avisar(`No se pudo deshacer: ${err.message}`, { tipo: "error" }); }
    } });
  }

  // Eliminar sin pasar por el archivo (solo admin; pide confirmación y no se puede deshacer)
  async function eliminarObra(p) {
    const suyas = obras.filter(e => e.proyecto_id === p.id);
    if (!await confirmar(`¿Eliminar DEFINITIVAMENTE la obra "${p.nombre}"?\n\nSe borran sus ${suyas.length} entrega(s) y todo lo vinculado en las otras pestañas: materiales, avance de producción (con sus tandas), avance de obra (con fotos e informes) y obras aceptadas.\n\nNo se puede deshacer.`, { boton: "Eliminar definitivamente" })) return;
    setGuardando(true);
    try { await eliminarObraDefinitiva(p.id, suyas.map(e => e.id)); sincronizarPanol(); await recargarObras(); avisar(`Obra "${p.nombre}" eliminada.`, { tipo: "ok" }); }
    catch (err) { avisar(`No se pudo eliminar: ${err.message}`, { tipo: "error" }); await recargarObras(); }
    setGuardando(false);
  }
  async function eliminarEntrega(e) {
    const p = proyectoDe(e);
    // Si es la única entrega de la obra, se elimina la obra entera
    if (p && obras.filter(x => x.proyecto_id === p.id).length <= 1) return eliminarObra(p);
    if (!await confirmar(`¿Eliminar DEFINITIVAMENTE la entrega "${e.nombre}"?\n\nSe borran también sus materiales, su avance de producción y su avance de obra (con fotos e informes).\n\nNo se puede deshacer.`, { boton: "Eliminar definitivamente" })) return;
    setGuardando(true);
    try { await eliminarEntregaDefinitiva(e.id); sincronizarPanol(); await recargarObras(); avisar(`Entrega "${e.nombre}" eliminada.`, { tipo: "ok" }); }
    catch (err) { avisar(`No se pudo eliminar: ${err.message}`, { tipo: "error" }); await recargarObras(); }
    setGuardando(false);
  }

  async function archivarObra(p) {
    const suyas = entregas.filter(e => e.proyecto_id === p.id);
    const ahora = new Date().toISOString();
    try {
      await patchEntregas(`proyecto_id=eq.${p.id}&archivada=is.false`, { archivada: true, archivada_en: ahora });
      await patchProyecto(p.id, { archivada: true, archivada_en: ahora });
      await Promise.allSettled(suyas.map(e => agregarHistorial({ obra_id: e.id, obra_nombre: e.nombre, usuario_id: sesion.id, usuario_nombre: sesion.nombre, accion: "archivó", detalle: "Obra archivada" })));
      await recargarObras();
    } catch (err) { avisar(`No se pudo archivar: ${err.message}`, { tipo: "error" }); return; }
    setDetalleId(null);
    // Deshacer devuelve solo las entregas que se archivaron recién (las que ya estaban archivadas siguen así)
    avisar(`Obra "${p.nombre}" archivada. Queda en "Archivo".`, { tipo: "ok", deshacer: async () => {
      try {
        await patchEntregas(`proyecto_id=eq.${p.id}&archivada_en=eq.${encodeURIComponent(ahora)}`, { archivada: false, archivada_en: null });
        await patchProyecto(p.id, { archivada: false, archivada_en: null });
        await recargarObras();
        avisar(`Obra "${p.nombre}" restaurada.`, { tipo: "ok" });
      } catch (err) { avisar(`No se pudo deshacer: ${err.message}. Restaurala desde "Archivo".`, { tipo: "error" }); }
    } });
  }

  async function archivarEntrega(e) {
    const p = proyectoDe(e);
    if (p && entregas.filter(x => x.proyecto_id === p.id).length <= 1) return archivarObra(p);
    try {
      await patchEntregas(`id=eq.${e.id}`, { archivada: true, archivada_en: new Date().toISOString() });
      await agregarHistorial({ obra_id: e.id, obra_nombre: e.nombre, usuario_id: sesion.id, usuario_nombre: sesion.nombre, accion: "archivó", detalle: "Entrega archivada" });
      await recargarObras();
    } catch (err) { avisar(`No se pudo archivar: ${err.message}`, { tipo: "error" }); return; }
    setDetalleId(null);
    avisar(`Entrega "${e.nombre}" archivada. Queda en "Archivo".`, { tipo: "ok", deshacer: async () => {
      try {
        await patchEntregas(`id=eq.${e.id}`, { archivada: false, archivada_en: null });
        await recargarObras();
        avisar(`Entrega "${e.nombre}" restaurada.`, { tipo: "ok" });
      } catch (err) { avisar(`No se pudo deshacer: ${err.message}. Restaurala desde "Archivo".`, { tipo: "error" }); }
    } });
  }

  const ficha = fichaId ? proyectos.find(p => p.id === fichaId) : null;
  // Link a una obra que ya no existe: avisar y volver a la lista (si las obras ya cargaron)
  const fichaPerdida = !!fichaId && proyectos.length > 0 && !ficha;
  useEffect(() => {
    if (!fichaPerdida) return;
    avisar("Esa obra ya no existe. Te muestro la lista de obras.", { tipo: "aviso" });
    navegar("/entregas", { reemplazar: true });
  }, [fichaPerdida]);
  if (ficha) return <>
    <FichaObra proyecto={ficha} entregas={entregas.filter(e => e.proyecto_id === ficha.id)} sesion={sesion} riesgos={riesgos}
      onVolver={() => volver("/entregas")} onModal={setModal} onEntregar={setEntregando} />
    {entregando && <ModalEntregar entrega={entregando} onClose={() => setEntregando(null)} onConfirmar={r => marcarEntregada(entregando, r)} />}
    {modal && <ModalObraEntrega {...modal} proyectos={proyectos} guardando={guardando} onClose={() => setModal(null)} onSave={guardar} />}
  </>;

  const detalle = detalleId ? obras.find(o => o.id === detalleId) : null;
  const btnSm = { flex:1, padding:"6px 0", background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:7, color:"var(--mg-text-2)", fontSize:11, fontWeight:500, cursor:"pointer", fontFamily:"'Inter', sans-serif" };
  const btnIcono = { padding:"4px 8px", fontSize:12, border:"1px solid var(--mg-line)", borderRadius:6, background:"var(--mg-surface-2)", color:"var(--mg-text-3)", cursor:"pointer" };

  return (
    <div>
      {/* STATS */}
      <div className="grid-numeros" style={{ display:"grid", gridTemplateColumns:"repeat(4,1fr)", gap:14, marginBottom:32 }}>
        {[
          { num: activas.length, label:"Entregas en curso", color:"var(--mg-accent)", border:"var(--mg-accent-soft)", f:"todas" },
          { num: urgentes.length, label:"Urgentes", color:"var(--mg-bad)", border:"var(--mg-bad-line)", f:"urgent" },
          { num: proximas.length, label:"Próximas", color:"var(--mg-warn)", border:"var(--mg-warn-line)", f:"warning" },
          { num: terminadas.length, label:"Entregadas", color:"var(--mg-ok)", border:"var(--mg-ok-line)", f:"done" },
        ].map((s, i) => (
          <button key={i} onClick={() => setFilter(s.f)} title="Ver estas entregas" aria-pressed={filter === s.f}
            style={{ background:"var(--mg-surface)", border:`${filter === s.f && s.f !== "todas" ? 2 : 1}px solid ${s.border}`, borderRadius:12, padding:"20px 20px 18px", textAlign:"left", cursor:"pointer", fontFamily:"'Inter', sans-serif", animation:`fadeUp 0.35s ease ${i*0.06}s both` }}>
            <div style={{ fontFamily:"'Sora', sans-serif", fontSize:32, fontWeight:800, color:s.color, lineHeight:1 }}>{s.num}</div>
            <div style={{ fontSize:12, color:"var(--mg-text-3)", fontWeight:500, marginTop:6 }}>{s.label}</div>
          </button>
        ))}
      </div>

      {/* FILTROS + BÚSQUEDA */}
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:12, flexWrap:"wrap", gap:12 }}>
        <div style={{ display:"flex", alignItems:"center", gap:10, flexWrap:"wrap" }}>
          <h2 style={{ fontFamily:"'Sora', sans-serif", fontSize:18, fontWeight:700, color:"var(--mg-text)", margin:0 }}>Obras — Entregas</h2>
          {isAdmin && (
            <button disabled={enviandoAviso} title="El aviso sale solo los lunes y jueves a las 8:00. Este botón lo manda ahora."
              onClick={async () => { setEnviandoAviso(true); await enviarAvisoAhora("entregas"); setEnviandoAviso(false); }}
              style={{ padding:"6px 12px", background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:8, color:"var(--mg-text-2)", fontSize:12, fontWeight:600, cursor: enviandoAviso ? "not-allowed" : "pointer" }}>
              {enviandoAviso ? "Enviando..." : <><Icono n="mail" /> Enviar aviso de entregas ahora</>}
            </button>
          )}
        {isAdmin && <UltimoAviso tipo="entregas" />}
          <button onClick={() => setVerArchivo(true)} title="Obras y entregas archivadas"
            style={{ padding:"6px 12px", background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:8, color:"var(--mg-text-2)", fontSize:12, fontWeight:600, cursor:"pointer" }}>
            <Icono n="archivo" /> Archivo{enArchivo ? ` (${enArchivo})` : ""}
          </button>
          <button onClick={() => imprimirTableroGeneral(grupos.flatMap(g => g.visibles).filter(e => e.estado !== "terminado"))}
            title="Una hoja con todas las entregas en curso (respeta la búsqueda y los filtros) y casilleros por estación para tildar a mano, para pegar en la pizarra del taller"
            style={{ padding:"6px 12px", background:"var(--mg-accent-soft)", border:"1px solid var(--mg-accent-line)", borderRadius:8, color:"var(--mg-accent-strong)", fontSize:12, fontWeight:600, cursor:"pointer" }}>
            <Icono n="lista" /> Tablero del taller
          </button>
        </div>
        <div className="barra-filtros" style={{ display:"flex", gap:4, background:"var(--mg-surface)", border:"1px solid var(--mg-line)", borderRadius:10, padding:4 }}>
          {[
            { key:"todas", label:"Todas" }, { key:"urgent", label:"Urgentes" }, { key:"warning", label:"Próximas" }, { key:"ok", label:"A tiempo" }, { key:"done", label:"Entregadas" },
          ].map(f => (
            <button key={f.key} onClick={() => setFilter(f.key)} className="filter-btn"
              style={{ padding:"6px 14px", borderRadius:7, border:"none", background: filter===f.key ? "var(--mg-text)" : "transparent", color: filter===f.key ? "var(--mg-on-ink)" : "var(--mg-text-3)", fontFamily:"'Inter', sans-serif", fontSize:12, fontWeight: filter===f.key ? 600 : 400, cursor:"pointer", transition:"all 0.15s" }}>
              {f.label}
            </button>
          ))}
        </div>
      </div>
      <div style={{ display:"flex", gap:10, marginBottom:20, flexWrap:"wrap", alignItems:"center" }}>
        <div style={{ position:"relative", flex:"1 1 200px", maxWidth:320 }}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ color:"var(--mg-text-4)",  position:"absolute", left:12, top:"50%", transform:"translateY(-50%)" }}><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar obra, dirección, notas..."
            style={{ width:"100%", padding:"9px 12px 9px 36px", background:"var(--mg-surface)", border:"1px solid var(--mg-line)", borderRadius:8, color:"var(--mg-text)", fontFamily:"'Inter', sans-serif", fontSize:13, outline:"none", boxSizing:"border-box" }} />
          {search && <button onClick={() => setSearch("")} style={{ position:"absolute", right:8, top:"50%", transform:"translateY(-50%)", background:"none", border:"none", color:"var(--mg-text-4)", cursor:"pointer", fontSize:14, padding:2 }}><Icono n="cerrar" /></button>}
        </div>
        <FiltroMes valor={mesFilter} onCambio={setMesFilter} />
        {mesFilter && <button onClick={() => setMesFilter("")} style={{ padding:"6px 12px", background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:8, color:"var(--mg-text-3)", fontSize:12, cursor:"pointer", fontFamily:"'Inter', sans-serif" }}>Quitar filtro de mes</button>}
        {hayFiltro && <span style={{ fontSize:12, color:"var(--mg-text-4)" }}>{grupos.length} obra{grupos.length !== 1 ? "s" : ""} · {entregasVisibles} entrega{entregasVisibles !== 1 ? "s" : ""}</span>}
      </div>

      {/* ENTREGAS EN RIESGO (ver lib/riesgo.js) */}
      {(() => {
        const n = entregas.filter(e => riesgos[e.id]).length;
        if (!n && filter !== "riesgo") return null;
        return (
          <div role="status" style={{ display:"flex", alignItems:"center", gap:10, flexWrap:"wrap", marginBottom:16, padding:"10px 14px", borderRadius:10, background:"var(--mg-bad-soft)", border:"1px solid var(--mg-bad-line)", color:"var(--mg-bad-strong)", fontSize:13 }}>
            <Icono n="alerta" tam={18} />
            <span style={{ flex:1, minWidth:200 }}>
              <b>{n} entrega{n !== 1 ? "s" : ""} en riesgo</b>: faltan {DIAS_RIESGO} días o menos (o ya venció) y la producción va por debajo del {PROD_MINIMA_RIESGO}% o faltan materiales.
            </span>
            {filter === "riesgo"
              ? <button onClick={() => setFilter("todas")} style={{ padding:"6px 12px", borderRadius:8, border:"1px solid var(--mg-bad)", background:"var(--mg-surface)", color:"var(--mg-bad)", fontSize:12, fontWeight:600, cursor:"pointer" }}>Ver todas</button>
              : <button onClick={() => setFilter("riesgo")} style={{ padding:"6px 12px", borderRadius:8, border:"none", background:"var(--mg-bad)", color:"var(--mg-on-ink)", fontSize:12, fontWeight:600, cursor:"pointer" }}>Ver solo estas</button>}
          </div>
        );
      })()}

      {/* GRID DE OBRAS */}
      {grupos.length === 0 ? (
        <div style={{ textAlign:"center", padding:"80px 20px", background:"var(--mg-surface)", borderRadius:16, border:"1px solid var(--mg-line)" }}>
          <div style={{ fontSize:13, color:"var(--mg-text-4)" }}>No hay obras en esta categoría</div>
        </div>
      ) : (
        <div className="grid-tarjetas" style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill, minmax(320px, 1fr))", gap:16, alignItems:"start" }}>
          {grupos.map(({ p, todas, visibles, peor }, idx) => (
            <div key={p.id} className="obra-card"
              style={{ background:"var(--mg-surface)", border:"1px solid var(--mg-line)", borderRadius:14, animation:`fadeUp 0.35s ease ${idx*0.04}s both`, boxShadow:"0 1px 4px rgba(26,43,74,0.05)" }}>
              {/* Color solo cuando hay algo que mirar (vencida, urgente o próxima); el resto, neutro */}
              <div style={{ height:4, borderRadius:"14px 14px 0 0", background: ["vencida", "urgent", "warning"].includes(peor) ? STATUS_META[peor].color : "var(--mg-line)" }} />
              <div style={{ padding:"16px 16px 14px" }}>
                <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", gap:10, marginBottom:4 }}>
                  <a href={linkFicha(p)} onClick={ev => { if (ev.ctrlKey || ev.metaKey || ev.shiftKey) return; ev.preventDefault(); navegar(linkFicha(p)); }} title="Ver la ficha de la obra"
                    style={{ fontFamily:"'Sora', sans-serif", fontSize:15, fontWeight:700, color:"var(--mg-text)", lineHeight:1.35, cursor:"pointer", textDecoration:"underline", textDecorationColor:"var(--mg-line-strong)", textUnderlineOffset:3, display:"block" }}>{p.nombre}</a>
                  <div style={{ display:"flex", gap:4, flexShrink:0 }}>
                    {puedeInformeIA && <button title="Informe de la obra con IA" onClick={() => setInformeIA(p)} style={{ ...btnIcono, border:"1px solid var(--mg-violeta-line)", background:"var(--mg-violeta-soft)", color:"var(--mg-violeta)" }}><Icono n="ia" /></button>}
                    <button title="Editar obra" onClick={() => setModal({ modo:"editar-obra", proyecto:p })} style={btnIcono}><Icono n="editar" /></button>
                    {puedeArchivar && <MenuMas estiloBoton={btnIcono} titulo="Más acciones de la obra" opciones={[
                      { texto: "Archivar obra", icono: "archivo", onClick: () => archivarObra(p) },
                      ...(isAdmin ? [
                        ...(todas.length > 1 ? todas.map(e => ({ texto: `Eliminar ${e.etiqueta || "entrega"}`, icono: "cerrar", peligro: true, onClick: () => eliminarEntrega(e) })) : []),
                        { texto: "Eliminar obra", icono: "basura", peligro: true, onClick: () => eliminarObra(p) },
                      ] : []),
                    ]} />}
                  </div>
                </div>
                {(p.lugar || p.orden_trabajo) && (
                  <div style={{ fontSize:12, color:"var(--mg-text-3)", marginBottom:10, display:"flex", gap:12, flexWrap:"wrap" }}>
                    {p.orden_trabajo && <span style={{ fontWeight:600, color:"var(--mg-text-2)" }}>OT {p.orden_trabajo}</span>}
                    {p.lugar && <span><Icono n="ubicacion" /> {p.lugar}</span>}
                  </div>
                )}
                <div style={{ fontSize:11, color:"var(--mg-text-4)", fontWeight:600, letterSpacing:0.4, marginBottom:6 }}>
                  {todas.length} ENTREGA{todas.length !== 1 ? "S" : ""}{hayFiltro && visibles.length < todas.length ? ` · MOSTRANDO ${visibles.length}` : ""}
                </div>
                <div style={{ display:"flex", flexDirection:"column", gap:6 }}>
                  {visibles.map(e => {
                    const est = estadoEntrega(e);
                    const sc = SC_ENTREGA[est.status];
                    // Los cargados en la entrega y los de las tandas de producción asignados a ella
                    const muebles = mueblesDeEntrega(e, tandas);
                    return (
                      <div key={e.id} onClick={() => setDetalleId(e.id)}
                        style={{ border:`1px solid ${est.status === "ok" || est.status === "done" ? "var(--mg-line)" : sc.border}`, background:"var(--mg-surface-2)", borderRadius:10, padding:"9px 11px", cursor:"pointer" }}>
                        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", gap:8 }}>
                          <div style={{ fontSize:13, fontWeight:600, color:"var(--mg-text)" }}>{e.etiqueta || "Entrega"}</div>
                          <span style={{ padding:"2px 8px", borderRadius:6, background:sc.bg, color:sc.text, fontSize:11, fontWeight:700, border:`1px solid ${sc.border}`, whiteSpace:"nowrap" }}>{est.label}</span>
                        </div>
                        {riesgos[e.id] && (
                          <div title={riesgos[e.id].texto} style={{ marginTop:5, fontSize:12, color:"var(--mg-bad)", fontWeight:600, lineHeight:1.4 }}>
                            <Icono n="alerta" /> En riesgo: {riesgos[e.id].motivos.join(", ")}
                          </div>
                        )}
                        <div style={{ fontSize:12, color:"var(--mg-text-3)", marginTop:3, display:"flex", gap:10, flexWrap:"wrap" }}>
                          {e.fecha_inicio && <span><Icono n="martillo" /> {formatDate(e.fecha_inicio)}</span>}
                          <span><Icono n="calendario" /> {e.fecha ? formatDate(e.fecha) : "Sin fecha"}</span>
                        </div>
                        {muebles.length > 0 && (
                          <div style={{ display:"flex", flexWrap:"wrap", gap:4, marginTop:6 }}>
                            {muebles.slice(0, 3).map((m, i) => (
                              <div key={i} style={{ background:"var(--mg-surface)", border:"1px solid var(--mg-line)", borderRadius:4, padding:"2px 8px", fontSize:11, color:"var(--mg-text-2)" }}>{m.nombre}{m.cantidad > 1 ? ` ×${m.cantidad}` : ""}</div>
                            ))}
                            {muebles.length > 3 && <div style={{ background:"var(--mg-surface)", border:"1px solid var(--mg-line)", borderRadius:4, padding:"2px 8px", fontSize:11, color:"var(--mg-text-4)" }}>+{muebles.length - 3}</div>}
                          </div>
                        )}
                        <div onClick={ev => ev.stopPropagation()} style={{ display:"flex", gap:5, marginTop:8 }}>
                          <button onClick={() => setModal({ modo:"editar-entrega", proyecto:p, entrega:e })} style={btnSm}>Editar</button>
                          <button onClick={() => generarPDF({ ...e, muebles: mueblesDeEntrega(e, tandas) })} style={btnSm}>PDF</button>
                          {e.estado !== "terminado" && <button onClick={() => setEntregando(e)} style={{ ...btnSm, background:"var(--mg-ok-soft)", border:"1px solid var(--mg-ok-line)", color:"var(--mg-ok)" }}>Entregar</button>}
                          {puedeArchivar && <button title="Archivar entrega" onClick={() => archivarEntrega(e)} style={{ ...btnSm, flex:"0 0 auto", padding:"6px 9px", background:"var(--mg-bad-soft)", border:"1px solid var(--mg-bad-line)", color:"var(--mg-bad)" }}><Icono n="archivo" /></button>}
                        </div>
                      </div>
                    );
                  })}
                  {!todas.length && <div style={{ fontSize:12, color:"var(--mg-text-4)" }}>Sin entregas activas</div>}
                </div>
                <button onClick={() => setModal({ modo:"nueva-entrega", proyecto:p, etiquetaSugerida: todas.length ? `${todas.length + 1}ª entrega` : "" })}
                  style={{ width:"100%", marginTop:10, padding:"8px 0", background:"var(--mg-surface)", border:"1px dashed var(--mg-line-strong)", borderRadius:8, color:"var(--mg-accent)", fontSize:12, fontWeight:600, cursor:"pointer", fontFamily:"'Inter', sans-serif" }}>
                  + Agregar entrega
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* FAB */}
      <button onClick={() => setModal({ modo:"nueva-obra" })} className="boton-flotante"
        style={{ position:"fixed", bottom:28, right:24, height:48, padding:"0 22px", borderRadius:12, background:"var(--mg-text)", border:"none", fontSize:13, fontWeight:600, color:"var(--mg-on-ink)", boxShadow:"0 4px 20px rgba(26,43,74,0.35)", cursor:"pointer", zIndex:200, display:"flex", alignItems:"center", gap:8, fontFamily:"'Inter', sans-serif" }}
        onMouseEnter={e => { e.currentTarget.style.background="var(--mg-accent)"; }}
        onMouseLeave={e => { e.currentTarget.style.background="var(--mg-text)"; }}>
        + Nueva obra
      </button>

      {modal && <ModalObraEntrega {...modal} proyectos={proyectos} guardando={guardando} onClose={() => setModal(null)} onSave={guardar} />}

      {detalle && <DetalleObraEntrega obra={detalle} muebles={mueblesDeEntrega(detalle, tandas)} sesion={sesion} rol={sesion.rol}
        onClose={() => setDetalleId(null)}
        onEdit={() => { setModal({ modo:"editar-entrega", proyecto: proyectoDe(detalle), entrega: detalle }); setDetalleId(null); }}
        onDelete={() => archivarEntrega(detalle)} onEntregada={() => setEntregando(detalle)} />}

      {entregando && <ModalEntregar entrega={entregando} onClose={() => setEntregando(null)} onConfirmar={r => marcarEntregada(entregando, r)} />}


      {verArchivo && <ArchivoObras obras={obras} proyectos={proyectos} sesion={sesion} onClose={() => setVerArchivo(false)} onCambio={recargarObras} />}

      {informeIA && <ModalInformeIA proyecto={informeIA} onClose={() => setInformeIA(null)} />}
    </div>
  );
}

// ─── MODAL OBRA / ENTREGA (Entregas) ──────────────────────────────────────────
// nueva-obra: datos de la obra + su primera entrega · editar-obra: solo la obra · nueva/editar-entrega: solo la entrega
function ModalObraEntrega({ modo, proyecto, entrega, etiquetaSugerida = "", proyectos = [], guardando, onClose, onSave }) {
  const conObra = modo === "nueva-obra" || modo === "editar-obra";
  const conEntrega = modo !== "editar-obra";
  const [obraForm, setObraForm] = useState({ nombre: proyecto?.nombre || "", lugar: proyecto?.lugar || "", orden_trabajo: proyecto?.orden_trabajo || "" });
  const [form, setForm] = useState({
    etiqueta: entrega ? (entrega.etiqueta || "") : etiquetaSugerida, fecha_inicio: entrega?.fecha_inicio || "", fecha: entrega?.fecha || "",
    estado: entrega?.estado || "pendiente", muebles: normalizarMuebles(entrega?.muebles), notas: entrega?.notas || "",
  });
  const [muebleInput, setMuebleInput] = useState("");
  const [cantInput, setCantInput] = useState("1");
  const [errors, setErrors] = useState({});

  function addMueble() { const v = muebleInput.trim(); if (!v) return; const cant = Math.max(1, parseInt(cantInput) || 1); setForm(f => ({ ...f, muebles: [...f.muebles, { nombre: v, cantidad: cant }] })); setMuebleInput(""); setCantInput("1"); }
  function rmMueble(i) { setForm(f => ({ ...f, muebles: f.muebles.filter((_,x) => x !== i) })); }

  function handleSave() {
    const e = {};
    if (conObra && !obraForm.nombre.trim()) e.nombre = "Requerido";
    if (conObra && !obraForm.lugar.trim()) e.lugar = "Requerido";
    setErrors(e);
    if (Object.keys(e).length > 0) return;
    onSave({ obraForm: conObra ? obraForm : null, entregaForm: conEntrega ? form : null });
  }

  const campoInput = { width:"100%", padding:"10px 13px", background:"var(--mg-surface-2)", borderRadius:8, color:"var(--mg-text)", fontFamily:"'Inter', sans-serif", fontSize:14, outline:"none", boxSizing:"border-box" };
  const label = { display:"block", fontSize:12, fontWeight:600, color:"var(--mg-text-2)", marginBottom:6 };
  const inpObra = (texto, key, ph) => (
    <div style={{ marginBottom:16 }}>
      <label style={label}>{texto}</label>
      <input value={obraForm[key]} placeholder={ph}
        onChange={e => { setObraForm(f => ({...f, [key]: e.target.value})); setErrors(er => ({...er,[key]:""})); }}
        style={{ ...campoInput, border:`1px solid ${errors[key] ? "var(--mg-bad-line)" : "var(--mg-line)"}` }} />
      {errors[key] && <div style={{ color:"var(--mg-bad)", fontSize:11, marginTop:4 }}>{errors[key]}</div>}
    </div>
  );
  const inpEntrega = (texto, key, type="text", ph="") => (
    <div style={{ marginBottom:16 }}>
      <label style={label}>{texto}</label>
      <input type={type} value={form[key]} placeholder={ph} onChange={e => setForm(f => ({...f, [key]: e.target.value}))} style={{ ...campoInput, border:"1px solid var(--mg-line)" }} />
    </div>
  );
  const modalInp = { padding:"10px 13px", background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:8, color:"var(--mg-text)", fontFamily:"'Inter', sans-serif", fontSize:13, outline:"none" };
  const titulo = { "nueva-obra":"Nueva obra", "editar-obra":"Editar obra", "nueva-entrega":"Nueva entrega", "editar-entrega":"Editar entrega" }[modo];

  return (
    <div onClick={e => e.target === e.currentTarget && onClose()} className="modal-fondo" style={{ position:"fixed", inset:0, background:"rgba(15,23,42,0.6)", backdropFilter:"blur(4px)", zIndex:500, display:"flex", alignItems:"center", justifyContent:"center", padding:16 }}>
      <CerrarConAtras onClose={() => onClose()} />
      <div className="modal-caja" style={{ background:"var(--mg-surface)", borderRadius:14, width:"100%", maxWidth:540, maxHeight:"90vh", overflowY:"auto", boxShadow:"0 24px 60px rgba(15,23,42,0.2)" }}>
        <div style={{ padding:"20px 24px", borderBottom:"1px solid var(--mg-surface-3)", display:"flex", justifyContent:"space-between", alignItems:"center", position:"sticky", top:0, background:"var(--mg-surface)", borderRadius:"14px 14px 0 0", zIndex:1 }}>
          <div>
            <h2 style={{ fontFamily:"'Sora', sans-serif", fontSize:17, fontWeight:700, color:"var(--mg-text)", margin:0 }}>{titulo}</h2>
            {!conObra && proyecto && <div style={{ fontSize:12, color:"var(--mg-text-3)", marginTop:3 }}>Obra: {proyecto.nombre}</div>}
          </div>
          <button onClick={onClose} style={{ background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:8, width:34, height:34, display:"flex", alignItems:"center", justifyContent:"center", cursor:"pointer", color:"var(--mg-text-3)", fontSize:16 }}><Icono n="cerrar" /></button>
        </div>
        <div style={{ padding:"24px" }}>
          {conObra && (<>
            {inpObra("Nombre de la obra", "nombre", "Ej: BBVA Flores")}
            {(() => {
              // Aviso si ya existe una obra con nombre parecido (para no cargarla dos veces con otra letra)
              const parecidas = buscarParecidos(obraForm.nombre, proyectos, proyecto?.nombre).slice(0, 3);
              if (!parecidas.length) return null;
              return (
                <div style={{ margin:"-6px 0 14px", padding:"9px 12px", borderRadius:8, background:"var(--mg-warn-soft)", border:"1px solid var(--mg-warn-line)", fontSize:12, color:"var(--mg-warn-strong)", lineHeight:1.5 }}>
                  <div style={{ fontWeight:600, marginBottom:4 }}><Icono n="alerta" /> Ya hay {parecidas.length === 1 ? "una obra" : "obras"} con nombre parecido:</div>
                  {parecidas.map(p => (
                    <div key={p.id} style={{ display:"flex", alignItems:"center", justifyContent:"space-between", gap:8, marginTop:4 }}>
                      <span><b>{p.nombre}</b>{p.archivada ? " (en Archivo)" : ""}</span>
                      {modo === "nueva-obra" && !p.archivada && (
                        <button type="button" onClick={() => { onClose(); navegar(linkFicha(p)); }}
                          style={{ padding:"4px 10px", borderRadius:6, border:"1px solid var(--mg-warn)", background:"var(--mg-surface)", color:"var(--mg-warn-strong)", fontSize:12, fontWeight:600, cursor:"pointer", whiteSpace:"nowrap" }}>Es la misma: ir a esa obra</button>
                      )}
                    </div>
                  ))}
                  {modo === "nueva-obra" && <div style={{ marginTop:6, color:"var(--mg-warn)" }}>Si es la misma, agregale una entrega desde su ficha en vez de crear otra obra.</div>}
                </div>
              );
            })()}
            {inpObra("Dirección", "lugar", "Calle, número, barrio...")}
            {inpObra("N° de orden de trabajo (opcional)", "orden_trabajo", "Ej: 1234")}
            {modo === "editar-obra" && <div style={{ fontSize:12, color:"var(--mg-text-3)", marginBottom:20 }}>El nombre, la dirección y la orden de trabajo se actualizan en todas las entregas y pestañas de esta obra.</div>}
          </>)}
          {modo === "nueva-obra" && <div style={{ fontSize:11, fontWeight:700, color:"var(--mg-text-4)", letterSpacing:0.5, margin:"4px 0 12px", paddingTop:14, borderTop:"1px solid var(--mg-surface-3)" }}>PRIMERA ENTREGA</div>}
          {conEntrega && (<>
            {inpEntrega("Nombre de la entrega (opcional)", "etiqueta", "text", "Ej: 1ª entrega, Planta baja, Mobiliario de cajas...")}
            <div className="grid-form" style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
              {inpEntrega("Fecha de inicio / pedido", "fecha_inicio", "date")}
              {inpEntrega("Fecha de entrega", "fecha", "date")}
            </div>
            <div style={{ marginBottom:16 }}>
              <label style={label}>Estado</label>
              <select value={form.estado} onChange={e => setForm(f => ({...f, estado: e.target.value}))} style={{ ...modalInp, width:"100%" }}>
                <option value="pendiente">Pendiente</option>
                <option value="en_proceso">En proceso</option>
                <option value="terminado">Terminado</option>
              </select>
            </div>
            <div style={{ marginBottom:16 }}>
              <label style={{ ...label, marginBottom:4 }}>Muebles de esta entrega</label>
              <div style={{ fontSize:11, color:"var(--mg-text-4)", marginBottom:10 }}>Los que no pasan por producción o no van por tandas. Los muebles de las tandas se cargan y asignan en Avance de Producción, y se suman solos a la entrega.</div>
              <div style={{ display:"flex", gap:8, marginBottom:8 }}>
                <input value={muebleInput} placeholder="Nombre del mueble" onChange={e => setMuebleInput(e.target.value)}
                  onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); addMueble(); }}} style={{ ...modalInp, flex:1 }} />
                <input value={cantInput} type="number" min="1" placeholder="Cant." onChange={e => setCantInput(e.target.value)}
                  onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); addMueble(); }}} style={{ ...modalInp, width:70, textAlign:"center", fontWeight:600, color:"var(--mg-accent)" }} />
                <button onClick={addMueble} style={{ padding:"10px 16px", background:"var(--mg-text)", border:"none", borderRadius:8, color:"var(--mg-on-ink)", fontSize:16, cursor:"pointer", fontWeight:600 }}>+</button>
              </div>
              {form.muebles.length > 0 && (
                <div style={{ border:"1px solid var(--mg-line)", borderRadius:10, overflow:"hidden" }}>
                  {form.muebles.map((m, i) => (
                    <div key={i} style={{ display:"flex", alignItems:"center", gap:8, padding:"10px 12px", borderBottom: i < form.muebles.length-1 ? "1px solid var(--mg-surface-3)" : "none", background:"var(--mg-surface-2)" }}>
                      <span style={{ flex:1, fontSize:13, color:"var(--mg-text)" }}>{m.nombre}</span>
                      <span style={{ fontSize:13, fontWeight:700, color:"var(--mg-accent)" }}>×{m.cantidad}</span>
                      <button onClick={() => rmMueble(i)} style={{ background:"none", border:"none", color:"var(--mg-line-strong)", cursor:"pointer", fontSize:16, padding:"0 2px" }}
                        onMouseEnter={e => e.currentTarget.style.color="var(--mg-bad)"} onMouseLeave={e => e.currentTarget.style.color="var(--mg-line-strong)"}><Icono n="cerrar" /></button>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div style={{ marginBottom:24 }}>
              <label style={label}>Notas</label>
              <textarea value={form.notas} rows={3} placeholder="Observaciones..." onChange={e => setForm(f => ({...f, notas: e.target.value}))}
                style={{ ...campoInput, border:"1px solid var(--mg-line)", resize:"vertical" }} />
            </div>
          </>)}
          <button onClick={handleSave} disabled={guardando} style={{ width:"100%", padding:"12px", background: guardando ? "var(--mg-text-4)" : "var(--mg-text)", border:"none", borderRadius:8, fontFamily:"'Inter', sans-serif", fontSize:14, fontWeight:600, color:"var(--mg-on-ink)", cursor: guardando ? "not-allowed" : "pointer" }}>
            {guardando ? "Guardando..." : modo === "editar-obra" ? "Guardar obra" : modo === "nueva-obra" ? "Crear obra" : "Guardar entrega"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── ARCHIVO (obras y entregas archivadas) ────────────────────────────────────
function ArchivoObras({ obras, proyectos, sesion, onClose, onCambio }) {
  const [trabajando, setTrabajando] = useState(null);
  const isAdmin = sesion.rol === "admin";
  const obrasArchivadas = proyectos.filter(p => p.archivada)
    .map(p => ({ p, entregas: obras.filter(e => e.proyecto_id === p.id) }))
    .sort((a, b) => (b.p.archivada_en || "").localeCompare(a.p.archivada_en || ""));
  const entregasArchivadas = obras.filter(e => e.archivada && !proyectos.find(p => p.id === e.proyecto_id)?.archivada)
    .sort((a, b) => (b.archivada_en || "").localeCompare(a.archivada_en || ""));
  const fechaArch = iso => iso ? new Date(iso).toLocaleDateString("es-AR") : "";

  async function hacer(id, accion) {
    setTrabajando(id);
    try { await accion(); await onCambio(); }
    catch (e) { avisar(`No se pudo completar: ${e.message}`, { tipo: "error" }); }
    setTrabajando(null);
  }
  const restaurarObra = ({ p }) => hacer(p.id, async () => {
    await patchEntregas(`proyecto_id=eq.${p.id}`, { archivada: false, archivada_en: null });
    await patchProyecto(p.id, { archivada: false, archivada_en: null });
  });
  const restaurarEntrega = e => hacer(e.id, () => patchEntregas(`id=eq.${e.id}`, { archivada: false, archivada_en: null }));
  async function eliminarObra({ p, entregas }) {
    if (!await confirmar(`¿Eliminar DEFINITIVAMENTE la obra "${p.nombre}"?\n\nSe borran sus ${entregas.length} entrega(s) y todo lo vinculado en las otras pestañas: materiales, avance de producción, avance de obra (con fotos e informes) y obras aceptadas.\n\nNo se puede deshacer.`, { boton: "Eliminar definitivamente" })) return;
    hacer(p.id, () => eliminarObraDefinitiva(p.id, entregas.map(e => e.id)));
  }
  async function eliminarEntrega(e) {
    if (!await confirmar(`¿Eliminar DEFINITIVAMENTE la entrega "${e.nombre}"?\n\nSe borran también sus materiales, su avance de producción y su avance de obra (con fotos e informes).\n\nNo se puede deshacer.`, { boton: "Eliminar definitivamente" })) return;
    hacer(e.id, () => eliminarEntregaDefinitiva(e.id));
  }

  const fila = { display:"flex", justifyContent:"space-between", alignItems:"center", gap:10, padding:"12px 14px", border:"1px solid var(--mg-line)", borderRadius:10, marginBottom:8, background:"var(--mg-surface-2)" };
  const btn = { padding:"6px 12px", borderRadius:7, fontSize:12, fontWeight:600, cursor:"pointer", fontFamily:"'Inter', sans-serif", whiteSpace:"nowrap" };
  const botones = (id, restaurar, eliminar) => (
    <div style={{ display:"flex", gap:6, flexShrink:0 }}>
      {trabajando === id ? <span style={{ fontSize:12, color:"var(--mg-text-4)" }}>Procesando...</span> : (<>
        <button onClick={restaurar} disabled={!!trabajando} style={{ ...btn, background:"var(--mg-ok-soft)", border:"1px solid var(--mg-ok-line)", color:"var(--mg-ok)" }}><Icono n="deshacer" /> Restaurar</button>
        {isAdmin && <button onClick={eliminar} disabled={!!trabajando} style={{ ...btn, background:"var(--mg-bad-soft)", border:"1px solid var(--mg-bad-line)", color:"var(--mg-bad)" }}>Eliminar definitivamente</button>}
      </>)}
    </div>
  );

  return (
    <div onClick={e => e.target === e.currentTarget && !trabajando && onClose()} className="modal-fondo" style={{ position:"fixed", inset:0, background:"rgba(15,23,42,0.6)", backdropFilter:"blur(4px)", zIndex:500, display:"flex", alignItems:"center", justifyContent:"center", padding:16 }}>
      <CerrarConAtras onClose={() => { if (trabajando) return false; onClose(); }} />
      <div className="modal-caja" style={{ background:"var(--mg-surface)", borderRadius:14, width:"100%", maxWidth:640, maxHeight:"90vh", overflowY:"auto", boxShadow:"0 24px 60px rgba(15,23,42,0.2)" }}>
        <div style={{ padding:"20px 24px", borderBottom:"1px solid var(--mg-surface-3)", display:"flex", justifyContent:"space-between", alignItems:"center", position:"sticky", top:0, background:"var(--mg-surface)", zIndex:1 }}>
          <div>
            <h2 style={{ fontFamily:"'Sora', sans-serif", fontSize:17, fontWeight:700, color:"var(--mg-text)", margin:0 }}><Icono n="archivo" /> Archivo</h2>
            <div style={{ fontSize:12, color:"var(--mg-text-3)", marginTop:3 }}>Lo archivado no se ve en ninguna pestaña. Restaurarlo lo vuelve a mostrar en todas.</div>
          </div>
          <button onClick={onClose} disabled={!!trabajando} style={{ background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:8, width:34, height:34, display:"flex", alignItems:"center", justifyContent:"center", cursor:"pointer", color:"var(--mg-text-3)", fontSize:16 }}><Icono n="cerrar" /></button>
        </div>
        <div style={{ padding:"20px 24px" }}>
          <div style={{ fontSize:11, fontWeight:700, color:"var(--mg-text-4)", letterSpacing:0.5, marginBottom:10 }}>OBRAS ARCHIVADAS ({obrasArchivadas.length})</div>
          {obrasArchivadas.length === 0 && <div style={{ fontSize:13, color:"var(--mg-text-4)", marginBottom:16 }}>No hay obras archivadas.</div>}
          {obrasArchivadas.map(g => (
            <div key={g.p.id} style={fila}>
              <div style={{ minWidth:0 }}>
                <div style={{ fontSize:14, fontWeight:600, color:"var(--mg-text)" }}>{g.p.nombre}</div>
                <div style={{ fontSize:12, color:"var(--mg-text-3)" }}>
                  {g.p.lugar ? <><Icono n="ubicacion" /> {g.p.lugar} · </> : ""}{g.entregas.length} entrega{g.entregas.length !== 1 ? "s" : ""}{g.p.archivada_en ? ` · archivada el ${fechaArch(g.p.archivada_en)}` : ""}
                </div>
              </div>
              {botones(g.p.id, () => restaurarObra(g), () => eliminarObra(g))}
            </div>
          ))}
          <div style={{ fontSize:11, fontWeight:700, color:"var(--mg-text-4)", letterSpacing:0.5, margin:"20px 0 10px" }}>ENTREGAS ARCHIVADAS DE OBRAS ACTIVAS ({entregasArchivadas.length})</div>
          {entregasArchivadas.length === 0 && <div style={{ fontSize:13, color:"var(--mg-text-4)" }}>No hay entregas archivadas sueltas.</div>}
          {entregasArchivadas.map(e => (
            <div key={e.id} style={fila}>
              <div style={{ minWidth:0 }}>
                <div style={{ fontSize:14, fontWeight:600, color:"var(--mg-text)" }}>{e.nombre}</div>
                <div style={{ fontSize:12, color:"var(--mg-text-3)" }}><Icono n="calendario" /> {e.fecha ? formatDate(e.fecha) : "Sin fecha"}{e.archivada_en ? ` · archivada el ${fechaArch(e.archivada_en)}` : ""}</div>
              </div>
              {botones(e.id, () => restaurarEntrega(e), () => eliminarEntrega(e))}
            </div>
          ))}
          {!isAdmin && <div style={{ fontSize:12, color:"var(--mg-text-4)", marginTop:16 }}>Solo un administrador puede eliminar definitivamente.</div>}
        </div>
      </div>
    </div>
  );
}

// ─── DETALLE OBRA (Entregas) ──────────────────────────────────────────────────
function DetalleObraEntrega({ obra, muebles = normalizarMuebles(obra.muebles || []), onClose, onEdit, onDelete, onEntregada, rol, sesion }) {
  const dias = obra.fecha ? diasRestantes(obra.fecha) : null;
  const status = obra.fecha ? getStatus(dias, obra.estado) : (obra.estado === "terminado" ? "done" : "ok");
  const sc = { urgent:{bg:"var(--mg-bad-soft)",text:"var(--mg-bad)",border:"var(--mg-bad-line)",label:"Urgente"}, vencida:{bg:"var(--mg-bad-soft)",text:"var(--mg-bad)",border:"var(--mg-bad-line)",label:"Vencida"}, warning:{bg:"var(--mg-warn-soft)",text:"var(--mg-warn)",border:"var(--mg-warn-line)",label:"Próxima"}, ok:{bg:"var(--mg-ok-soft)",text:"var(--mg-ok)",border:"var(--mg-ok-line)",label:"A tiempo"}, done:{bg:"var(--mg-surface-2)",text:"var(--mg-text-3)",border:"var(--mg-line)",label:"Entregada"} }[status] || {bg:"var(--mg-ok-soft)",text:"var(--mg-ok)",border:"var(--mg-ok-line)",label:"OK"};
  const diasLabel = obra.estado === "terminado" ? "Entregada" : dias == null ? "Sin fecha de entrega" : dias < 0 ? `Vencida hace ${Math.abs(dias)} días` : dias === 0 ? "Entrega hoy" : `${dias} días para entrega`;

  const [agregados, setAgregados] = useState([]);
  const [showAddAgr, setShowAddAgr] = useState(false);
  const [agrForm, setAgrForm] = useState({ articulo:"", cantidad:"1", unidad:"" });
  const [guardandoAgr, setGuardandoAgr] = useState(false);
  useEffect(() => { getAgregados(obra.id).then(a => setAgregados(a || [])).catch(() => {}); }, [obra.id]);

  async function agregarItem() {
    if (!agrForm.articulo.trim()) return;
    setGuardandoAgr(true);
    try {
      const nuevo = { id: uid(), obra_id: obra.id, articulo: agrForm.articulo.trim(), cantidad: parseFloat(agrForm.cantidad) || 1, unidad: agrForm.unidad.trim(), agregado_por: sesion.id, agregado_por_nombre: sesion.nombre, fecha: new Date().toISOString() };
      await insertAgregado(nuevo);
      setAgregados(a => [nuevo, ...a]);
      setAgrForm({ articulo:"", cantidad:"1", unidad:"" });
      setShowAddAgr(false);
    } catch { avisar("Error al guardar.", { tipo: "error" }); }
    setGuardandoAgr(false);
  }

  const agrInp = { padding:"9px 12px", background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:8, color:"var(--mg-text)", fontFamily:"'Inter', sans-serif", fontSize:13, outline:"none" };

  return (
    <div onClick={e => e.target === e.currentTarget && onClose()} className="modal-fondo" style={{ position:"fixed", inset:0, background:"rgba(15,23,42,0.55)", backdropFilter:"blur(4px)", zIndex:400, display:"flex", alignItems:"flex-end", justifyContent:"center" }}>
      <CerrarConAtras onClose={() => onClose()} />
      <div className="modal-caja" style={{ background:"var(--mg-surface)", borderRadius:"16px 16px 0 0", width:"100%", maxWidth:620, maxHeight:"92vh", overflowY:"auto", boxShadow:"0 -8px 40px rgba(15,23,42,0.15)" }}>
        <div style={{ display:"flex", justifyContent:"center", padding:"12px 0 0" }}><div style={{ width:36, height:4, background:"var(--mg-line)", borderRadius:2 }} /></div>
        <div style={{ padding:"16px 24px 0", display:"flex", justifyContent:"space-between", alignItems:"flex-start", marginBottom:6 }}>
          <div style={{ flex:1, paddingRight:12 }}>
            <h2 style={{ fontFamily:"'Sora', sans-serif", fontSize:19, fontWeight:700, color:"var(--mg-text)", margin:"0 0 8px" }}>{obra.nombre}</h2>
            <span style={{ display:"inline-block", padding:"4px 12px", borderRadius:6, background:sc.bg, color:sc.text, fontSize:11, fontWeight:700, border:`1px solid ${sc.border}` }}>{sc.label} — {diasLabel}</span>
          </div>
          <button onClick={onClose} style={{ background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:8, width:34, height:34, display:"flex", alignItems:"center", justifyContent:"center", cursor:"pointer", color:"var(--mg-text-3)", fontSize:16 }}><Icono n="cerrar" /></button>
        </div>
        <div style={{ padding:"20px 24px 36px" }}>
          <div className="grid-form" style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10, marginBottom:20 }}>
            {[{ label:"Lugar", val: obra.lugar }, { label:"Inicio", val: obra.fecha_inicio ? formatDate(obra.fecha_inicio) : "—" }, { label:"Entrega", val: obra.fecha ? formatDate(obra.fecha) : "Sin fecha" }, { label:"Estado", val: ESTADO_LABELS[obra.estado] }, { label:"Muebles", val: `${muebles.reduce((a,m)=>a+(m.cantidad||1),0)} unidades` }].map(d => (
              <div key={d.label} style={{ background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:10, padding:"12px 14px" }}>
                <div style={{ fontSize:11, color:"var(--mg-text-4)", fontWeight:600, marginBottom:4 }}>{d.label.toUpperCase()}</div>
                <div style={{ fontSize:13, color:"var(--mg-text)", fontWeight:500 }}>{d.val}</div>
              </div>
            ))}
          </div>
          {obra.notas && <div style={{ background:"var(--mg-surface-2)", borderLeft:"3px solid var(--mg-accent)", padding:"12px 16px", borderRadius:"0 8px 8px 0", marginBottom:20, fontSize:13, color:"var(--mg-text-2)", lineHeight:1.7 }}>{obra.notas}</div>}
          {(obra.remito || []).length > 0 && (
            <div style={{ marginBottom:20 }}>
              <span style={{ fontSize:11, fontWeight:600, color:"var(--mg-text-4)", letterSpacing:1, display:"block", marginBottom:8 }}>REMITO / FOTO DE LA ENTREGA</span>
              <ListaRemito archivos={obra.remito} />
            </div>
          )}

          {/* Muebles */}
          <div style={{ marginBottom:24 }}>
            <span style={{ fontSize:12, fontWeight:600, color:"var(--mg-text-2)" }}>MUEBLES</span>
            {muebles.length === 0 ? <div style={{ color:"var(--mg-text-4)", fontSize:13, marginTop:8 }}>Sin muebles</div>
              : <div style={{ border:"1px solid var(--mg-line)", borderRadius:10, overflow:"hidden", marginTop:8 }}>
                {muebles.map((m, i) => (
                  <div key={i} style={{ display:"flex", alignItems:"center", gap:8, padding:"11px 14px", borderBottom: i < muebles.length-1 ? "1px solid var(--mg-surface-3)" : "none" }}>
                    <span style={{ flex:1, fontSize:14, color:"var(--mg-text)" }}>{m.nombre}
                      {m.tanda && <span style={{ fontSize:11, color:"var(--mg-text-3)" }}> · tanda {m.tanda}{m.total > m.cantidad ? ` (${m.cantidad} de ${m.total})` : ""}</span>}
                      {m.medidas_pendientes && <span style={{ fontSize:11, color:"var(--mg-warn-strong)", fontWeight:600 }}> · medidas pendientes</span>}
                    </span>
                    <span style={{ fontSize:13, fontWeight:700, color:"var(--mg-accent)", background:"var(--mg-accent-soft)", border:"1px solid var(--mg-accent-soft)", borderRadius:6, padding:"2px 10px" }}>×{m.cantidad || 1}</span>
                  </div>
                ))}
              </div>}
          </div>

          {/* Agregados */}
          <div style={{ paddingTop:20, borderTop:"1px solid var(--mg-surface-3)" }}>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:12 }}>
              <span style={{ fontSize:12, fontWeight:600, color:"var(--mg-text-2)" }}>AGREGADOS</span>
              <button onClick={() => setShowAddAgr(!showAddAgr)} style={{ padding:"5px 14px", background: showAddAgr ? "var(--mg-surface-2)" : "var(--mg-text)", border:`1px solid ${showAddAgr ? "var(--mg-line)" : "var(--mg-text)"}`, borderRadius:7, color: showAddAgr ? "var(--mg-text-3)" : "var(--mg-on-ink)", fontSize:12, fontWeight:600, cursor:"pointer" }}>
                {showAddAgr ? "Cancelar" : "+ Agregar"}
              </button>
            </div>
            {showAddAgr && (
              <div style={{ background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:10, padding:"14px", marginBottom:12 }}>
                <input placeholder="Artículo" value={agrForm.articulo} onChange={e => setAgrForm(f => ({...f, articulo: e.target.value}))} style={{ ...agrInp, width:"100%", marginBottom:8 }} />
                <div style={{ display:"flex", gap:8 }}>
                  <input type="number" placeholder="Cant." value={agrForm.cantidad} onChange={e => setAgrForm(f => ({...f, cantidad: e.target.value}))} style={{ ...agrInp, width:90, textAlign:"center", fontWeight:600, color:"var(--mg-accent)" }} />
                  <input placeholder="Unidad" value={agrForm.unidad} onChange={e => setAgrForm(f => ({...f, unidad: e.target.value}))} style={{ ...agrInp, flex:1 }} />
                  <button onClick={agregarItem} disabled={guardandoAgr} style={{ padding:"9px 16px", background:"var(--mg-text)", border:"none", borderRadius:8, color:"var(--mg-on-ink)", fontSize:13, fontWeight:600, cursor:"pointer" }}>
                    {guardandoAgr ? "..." : "OK"}
                  </button>
                </div>
              </div>
            )}
            {agregados.length === 0 ? <div style={{ color:"var(--mg-text-4)", fontSize:13, textAlign:"center", padding:"16px 0" }}>Sin agregados</div>
              : <div style={{ border:"1px solid var(--mg-line)", borderRadius:10, overflow:"hidden" }}>
                {agregados.map((a, i) => (
                  <div key={a.id} style={{ display:"flex", alignItems:"center", padding:"11px 14px", borderBottom: i < agregados.length-1 ? "1px solid var(--mg-surface-3)" : "none" }}>
                    <div style={{ flex:1 }}>
                      <div style={{ fontSize:14, color:"var(--mg-text)", fontWeight:500 }}>{a.articulo}</div>
                      <div style={{ fontSize:11, color:"var(--mg-text-4)", marginTop:2 }}>{a.agregado_por_nombre}</div>
                    </div>
                    <span style={{ fontSize:13, fontWeight:700, color:"var(--mg-accent)", background:"var(--mg-accent-soft)", border:"1px solid var(--mg-accent-soft)", borderRadius:6, padding:"2px 10px" }}>{a.cantidad}{a.unidad ? ` ${a.unidad}` : ""}</span>
                  </div>
                ))}
              </div>}
          </div>

          <div style={{ display:"flex", gap:8, marginTop:24, flexWrap:"wrap" }}>
            <button onClick={onEdit} style={{ padding:"9px 18px", background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:8, color:"var(--mg-text-2)", fontSize:13, fontWeight:500, cursor:"pointer", fontFamily:"'Inter', sans-serif" }}>Editar</button>
            <button onClick={() => generarPDF({ ...obra, muebles })} style={{ padding:"9px 18px", background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:8, color:"var(--mg-text-2)", fontSize:13, fontWeight:500, cursor:"pointer", fontFamily:"'Inter', sans-serif" }}>PDF</button>
            {obra.estado !== "terminado" && <button onClick={onEntregada} style={{ padding:"9px 18px", background:"var(--mg-ok-soft)", border:"1px solid var(--mg-ok-line)", borderRadius:8, color:"var(--mg-ok)", fontSize:13, fontWeight:600, cursor:"pointer", fontFamily:"'Inter', sans-serif" }}>Entregada</button>}
            {(rol === "admin" || rol === "operario") && <button onClick={onDelete} style={{ padding:"9px 18px", background:"var(--mg-bad-soft)", border:"1px solid var(--mg-bad-line)", borderRadius:8, color:"var(--mg-bad)", fontSize:13, fontWeight:500, cursor:"pointer", fontFamily:"'Inter', sans-serif" }}><Icono n="archivo" /> Archivar</button>}
          </div>
        </div>
      </div>
    </div>
  );
}
