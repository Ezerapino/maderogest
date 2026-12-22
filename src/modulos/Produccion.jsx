// Pestaña Avance de Producción
import { useState, useEffect } from "react";
import { BotonFicha, EnviarPorMail, ModalElegirEntrega, ModalSimple, SelectorVista, TablaOrdenable } from "../components/comunes.jsx";
import { avisar, confirmar } from "../lib/avisos.js";
import { apiFetch, crearTanda, deleteAixaObraApi, eliminarTanda, getAixaObras, getAixaUsers, insertAixaObra, modificarFila, sbFetch, sincronizarPanol, vinculoEntregas } from "../lib/datos.js";
import { fmtDateAixa, fmtDateTimeAixa, fmtDurAixa, uid } from "../lib/formato.js";
import { cantidadDe, cantidadPara, conReparto, entregaDeTanda, mueblesDeTanda, repartoDe, sinAsignarDe } from "../lib/tandas.js";
import { generarInformeCierre, ofrecerInformeCierre } from "../lib/pdf.js";
import { cambioEstacion, camposEstacion, daysDelayedAixa, enPausa, etapaActual, fijarCodigos, isDelayedAixa, minutosEnPausa, mkStations, nuevoCodigo, obraProgressAixa, pausaAbierta, pausasDe, reindexar } from "../lib/produccion.js";
import { CerrarConAtras } from "../lib/atras.js";
import { ModalEtiquetas } from "../components/ModalEtiquetas.jsx";
import { Icono } from "../components/Icono.jsx";
import { useVista } from "../lib/vista.js";

// ═══════════════════════════════════════════════════════════════════════════════
// AVANCE DE OBRA MODULE (Aixaobra)
// ═══════════════════════════════════════════════════════════════════════════════
export function AvanceModule({ sesion, entregas = [], proyectos = [], riesgos = {}, abrir = null }) {
  const [aixaObrasTodas, setAixaObras] = useState([]);
  const [showElegirEntrega, setShowElegirEntrega] = useState(false);
  const { activas, archivadas, existentes } = vinculoEntregas(entregas);
  // Obras nuevas: tandas de producción (obra_id = id de la obra). Su fecha es la de la entrega con la que van.
  // Lo de entregas u obras archivadas no se muestra.
  const proyectoDe = id => proyectos.find(p => p.id === id);
  const aixaObras = aixaObrasTodas
    .filter(o => o.tanda ? proyectoDe(o.obra_id) && !proyectoDe(o.obra_id).archivada : !archivadas.has(o.obra_id))
    .map(o => o.tanda ? { ...o, due_date: entregaDeTanda(o, activas)?.fecha || null } : o);
  const titulo = o => o.tanda ? `${o.name} · ${o.tanda}` : o.name;
  const riesgoDe = o => riesgos[o.tanda ? entregaDeTanda(o, activas)?.id : o.obra_id];
  const [modalTanda, setModalTanda] = useState(null);   // { proyecto } nueva | { tanda } renombrar
  const [modalMueble, setModalMueble] = useState(null); // mueble que se edita
  const [repartiendo, setRepartiendo] = useState(null);   // mueble que se reparte entre las entregas
  const [nuevoMueble, setNuevoMueble] = useState({ nombre: "", cantidad: "1", entrega_id: "", medidas_pendientes: false });
  const [aixaUsers, setAixaUsers] = useState([]);
  const [loading, setLoading] = useState(true);       // solo la carga inicial
  const [guardando, setGuardando] = useState(false);  // guardados: no tapan la pantalla
  const [selectedObra, setSelectedObra] = useState(null);
  const [section, setSection] = useState("overview");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [showObraModal, setShowObraModal] = useState(false);
  const [editingObra, setEditingObra] = useState(null);
  const [showStationModal, setShowStationModal] = useState(false);
  const [editingStation, setEditingStation] = useState(null);
  const [showClarifModal, setShowClarifModal] = useState(false);
  const [editingClarif, setEditingClarif] = useState(null);
  const [newStationName, setNewStationName] = useState("");
  const [newStationAntesDe, setNewStationAntesDe] = useState("");   // nombre de la estación antes de la que va la nueva ("" = al final)
  const [vista, setVista] = useVista("produccion");
  const [etiquetasDe, setEtiquetasDe] = useState(null);   // obra de la que se imprimen las etiquetas

  const isAdmin = sesion.rol === "admin";
  const canManageStations = isAdmin || sesion.rol === "operario";
  const soloLectura = sesion.rol === "finanzas"; // mira el avance, no toca estaciones ni aclaraciones

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        const [obs, users] = await Promise.all([getAixaObras(), getAixaUsers()]);
        setAixaObras(obs || []);
        setAixaUsers(users || []);
      } catch (e) { console.error("Error cargando Avance de Producción:", e); avisar("No se pudieron cargar las obras de Avance de Producción.", { tipo: "error" }); }
      setLoading(false);
    })();
  }, []);

  async function recargar() {
    try { const obs = await getAixaObras(); setAixaObras(obs || []); }
    catch (e) { console.error("Error recargando Avance de Producción:", e); avisar("No se pudieron recargar las obras de Avance de Producción.", { tipo: "error" }); }
  }

  // Escaneo con la pistola del taller: se abre esa obra en sus estaciones, ya actualizada
  const [abrirVisto, setAbrirVisto] = useState(null);
  if (abrir && abrir !== abrirVisto) {
    setAbrirVisto(abrir);
    setShowStationModal(false); setShowObraModal(false); setShowClarifModal(false);
    setSelectedObra(abrir.id); setSection("stations");
  }
  useEffect(() => {
    if (!abrir) return;
    getAixaObras().then(obs => setAixaObras(obs || [])).catch(e => console.error("Error recargando Avance de Producción:", e));
  }, [abrir]);


  const obra = selectedObra ? aixaObras.find(o => o.id === selectedObra) : null;

  // Filtered obras
  const filtered = aixaObras.filter(o => {
    const q = search.toLowerCase();
    if (q && !titulo(o).toLowerCase().includes(q) && !(o.client||'').toLowerCase().includes(q)) return false;
    if (filter === "active") return obraProgressAixa(o) < 100 && !isDelayedAixa(o);
    if (filter === "done") return obraProgressAixa(o) === 100;
    if (filter === "delayed") return isDelayedAixa(o);
    return true;
  });

  // Obras por tandas: una tarjeta por obra con sus tandas adentro (solo las que pasan el filtro)
  const gruposTandas = [...new Set(filtered.filter(o => o.tanda).map(o => o.obra_id))]
    .map(id => ({ p: proyectoDe(id), tandas: filtered.filter(o => o.tanda && o.obra_id === id) }))
    .sort((a, b) => {
      const fa = a.tandas.map(t => t.due_date || "9999").sort()[0], fb = b.tandas.map(t => t.due_date || "9999").sort()[0];
      return fa.localeCompare(fb) || a.p.nombre.localeCompare(b.p.nombre);
    });

  // Stats
  const total = aixaObras.length;
  const done = aixaObras.filter(o => obraProgressAixa(o) === 100).length;
  const delayed = aixaObras.filter(o => isDelayedAixa(o)).length;

  // Nombre, cliente y fecha de entrega vienen de la pestaña Entregas; acá se edita el inicio y la descripción
  async function saveObra({ name, client, start_date, due_date, description }) {
    setGuardando(true);
    try {
      await modificarFila("avance_obras", editingObra, o => {
        const hist = o.history || [];
        hist.unshift({ user: sesion.nombre, role: sesion.rol, action: `Obra editada`, time: new Date().toISOString() });
        const datos = existentes.has(o.obra_id) || o.tanda
          ? { start_date: start_date||null, description }
          : { name, client, start_date: start_date||null, due_date: due_date||null, description };
        return { ...datos, history: hist };
      });
      await recargar();
    } catch { avisar("Error al guardar", { tipo: "error" }); }
    setGuardando(false); setShowObraModal(false); setEditingObra(null);
  }

  async function agregarEntrega(e) {
    await insertAixaObra({ obra_id: e.id, name: e.nombre, client: e.lugar, start_date: null, due_date: e.fecha || null, description: e.notas || "", stations: mkStations(), history: [], clarifications: [] });
    await recargar();
  }

  async function delObra(id) {
    if (!await confirmar("¿Eliminar esta obra?")) return;
    setGuardando(true);
    try { await deleteAixaObraApi(id); if (selectedObra === id) setSelectedObra(null); await recargar(); } catch (e) { avisar(`No se pudo eliminar la obra. ${e.message || ""}`, { tipo: "error" }); }
    setGuardando(false);
  }

  async function saveStation(stationIdx, datos) {
    if (!obra) return;
    const nombre = obra.stations?.[stationIdx]?.name;
    setGuardando(true);
    let guardada = null;
    try {
      guardada = await modificarFila("avance_obras", selectedObra, o => cambioEstacion(o, nombre, stationIdx, datos, sesion));
      setShowStationModal(false);
      await recargar();
    } catch (e) { avisar(`No se pudo guardar la estación. ${e.message || ""}`, { tipo: "error" }); }
    setGuardando(false);
    ofrecerInformeCierre(guardada);
  }

  async function addStation(name) {
    if (!obra || !name.trim()) return;
    setGuardando(true);
    try {
      await modificarFila("avance_obras", selectedObra, o => {
        const stations = o.stations || [];
        fijarCodigos(stations);
        // Se ubica por nombre por si otra persona cambió el orden mientras tanto
        const pos = newStationAntesDe ? stations.findIndex(s => s.name === newStationAntesDe) : -1;
        stations.splice(pos < 0 ? stations.length : pos, 0, { id: 0, codigo: nuevoCodigo(stations), name: name.trim(), status: 'pending', start_date: null, end_date: null, note: '' });
        reindexar(stations);
        const hist = o.history || [];
        hist.unshift({ user: sesion.nombre, role: sesion.rol, action: `Nueva estación agregada: "${name.trim()}"${pos >= 0 ? ` (antes de "${newStationAntesDe}")` : ""}`, time: new Date().toISOString() });
        return { stations, history: hist };
      });
      await recargar(); setNewStationName(""); setNewStationAntesDe("");
    } catch (e) { avisar(`No se pudo agregar la estación. ${e.message || ""}`, { tipo: "error" }); }
    setGuardando(false);
  }

  async function deleteStation(idx) {
    if (!obra) return;
    const nombre = obra.stations?.[idx]?.name;
    if (!await confirmar(`¿Eliminar la estación "${nombre}"?`)) return;
    setGuardando(true);
    try {
      await modificarFila("avance_obras", selectedObra, o => {
        fijarCodigos(o.stations || []);
        const stations = (o.stations || []).filter(s => s.name !== nombre);
        if (stations.length === (o.stations || []).length) return null; // ya la borró otra persona
        reindexar(stations);
        const hist = o.history || [];
        hist.unshift({ user: sesion.nombre, role: sesion.rol, action: `Estación eliminada: "${nombre}"`, time: new Date().toISOString() });
        return { stations, history: hist };
      });
      await recargar();
    } catch (e) { avisar(`No se pudo eliminar la estación. ${e.message || ""}`, { tipo: "error" }); }
    setGuardando(false);
  }

  // Mueve una estación un lugar antes (-1) o después (+1)
  async function moverEstacion(idx, paso) {
    if (!obra) return;
    const nombre = obra.stations?.[idx]?.name;
    setGuardando(true);
    try {
      await modificarFila("avance_obras", selectedObra, o => {
        const stations = o.stations || [];
        const i = stations.findIndex(s => s.name === nombre), j = i + paso;
        if (i < 0 || j < 0 || j >= stations.length) return null;
        fijarCodigos(stations);
        [stations[i], stations[j]] = [stations[j], stations[i]];
        reindexar(stations);
        const hist = o.history || [];
        hist.unshift({ user: sesion.nombre, role: sesion.rol, action: `Estación "${nombre}" movida ${paso < 0 ? "antes" : "después"} de "${stations[i].name}"`, time: new Date().toISOString() });
        return { stations, history: hist };
      });
      await recargar();
    } catch (e) { avisar(`No se pudo cambiar el orden. ${e.message || ""}`, { tipo: "error" }); }
    setGuardando(false);
  }

  async function saveClarif(title, station, responsible, detail) {
    if (!obra) return;
    // Las aclaraciones se identifican por su fecha de creación, que no cambia aunque otra persona agregue o borre
    const creada = editingClarif !== null ? obra.clarifications?.[editingClarif]?.time : null;
    setGuardando(true);
    try {
      await modificarFila("avance_obras", selectedObra, o => {
        const clarifications = o.clarifications || [];
        const hist = o.history || [];
        if (editingClarif !== null) {
          const i = clarifications.findIndex(c => c.time === creada);
          if (i < 0) throw new Error("Otra persona eliminó esta aclaración.");
          clarifications[i] = { ...clarifications[i], title, station, responsible, detail, edited: true, edited_at: new Date().toISOString() };
          hist.unshift({ user: sesion.nombre, role: sesion.rol, action: `Aclaración editada: "${title}"`, time: new Date().toISOString() });
        } else {
          clarifications.unshift({ title, station, responsible, detail, author: sesion.nombre, time: new Date().toISOString() });
          hist.unshift({ user: sesion.nombre, role: sesion.rol, action: `Nueva aclaración: "${title}"`, time: new Date().toISOString() });
        }
        return { clarifications, history: hist };
      });
      await recargar();
    } catch (e) { avisar(`No se pudo guardar la aclaración. ${e.message || ""}`, { tipo: "error" }); }
    setGuardando(false); setShowClarifModal(false); setEditingClarif(null);
  }

  async function deleteClarif(idx) {
    if (!await confirmar("¿Eliminar esta aclaración?")) return;
    if (!obra) return;
    const { time: creada, title } = obra.clarifications?.[idx] || {};
    setGuardando(true);
    try {
      await modificarFila("avance_obras", selectedObra, o => {
        const clarifications = (o.clarifications || []).filter(c => c.time !== creada);
        if (clarifications.length === (o.clarifications || []).length) return null; // ya la borró otra persona
        const hist = o.history || [];
        hist.unshift({ user: sesion.nombre, role: sesion.rol, action: `Aclaración eliminada: "${title}"`, time: new Date().toISOString() });
        return { clarifications, history: hist };
      });
      await recargar();
    } catch (e) { avisar(`No se pudo eliminar la aclaración. ${e.message || ""}`, { tipo: "error" }); }
    setGuardando(false);
  }

  // ── Tandas de producción (obras nuevas) ──
  async function guardarTanda({ nombre }) {
    const n = (nombre || "").trim();
    if (!n) return;
    setGuardando(true);
    try {
      if (modalTanda.proyecto) {
        await crearTanda(modalTanda.proyecto, n, sesion);
        avisar(`Tanda "${n}" creada, con su lista en Materiales.`, { tipo: "ok" });
      } else {
        const t = modalTanda.tanda;
        await modificarFila("avance_obras", t.id, o => {
          const hist = o.history || [];
          hist.unshift({ user: sesion.nombre, role: sesion.rol, action: `Tanda renombrada: "${o.tanda}" → "${n}"`, time: new Date().toISOString() });
          return { tanda: n, history: hist };
        });
        await sbFetch(`materiales?obra_id=eq.${t.id}`, { method: "PATCH", body: JSON.stringify({ obra_nombre: `${t.name} · ${n}` }) });
      }
      await recargar();
      setModalTanda(null);
    } catch (e) { avisar(`No se pudo guardar la tanda. ${e.message || ""}`, { tipo: "error" }); }
    setGuardando(false);
  }

  async function borrarTanda(t) {
    const n = mueblesDeTanda(t).length;
    if (!await confirmar(`¿Eliminar la tanda "${t.tanda}" de ${t.name}?\n\nSe borran sus estaciones${n ? `, sus ${n} mueble${n !== 1 ? "s" : ""}` : ""} y su lista de materiales (lo reservado en el pañol se libera).\n\nNo se puede deshacer.`, { boton: "Eliminar tanda" })) return;
    setGuardando(true);
    try {
      await eliminarTanda(t.id);
      sincronizarPanol();
      setSelectedObra(null); setSection("overview");
      await recargar();
    } catch (e) { avisar(`No se pudo eliminar la tanda. ${e.message || ""}`, { tipo: "error" }); }
    setGuardando(false);
  }

  // Cambia la lista de muebles de la tanda abierta (sobre lo último guardado) y lo anota en el historial
  async function cambiarMuebles(cambio, accion) {
    setGuardando(true);
    let ok = false;
    try {
      await modificarFila("avance_obras", selectedObra, o => {
        const muebles = cambio(o.muebles || []);
        if (!muebles) return null;
        const hist = o.history || [];
        hist.unshift({ user: sesion.nombre, role: sesion.rol, action: accion, time: new Date().toISOString() });
        return { muebles, history: hist };
      });
      await recargar();
      ok = true;
    } catch (e) { avisar(`No se pudo guardar el mueble. ${e.message || ""}`, { tipo: "error" }); }
    setGuardando(false);
    return ok;
  }
  const nombreEntregaDe = id => { const e = activas.find(x => x.id === id); return e ? (e.etiqueta || "Entrega") : "sin asignar"; };
  async function agregarMueble() {
    const nombre = nuevoMueble.nombre.trim();
    if (!nombre) return;
    const cantidad = Math.max(1, parseInt(nuevoMueble.cantidad) || 1);
    const m = { id: uid(), nombre, cantidad, reparto: nuevoMueble.entrega_id ? [{ entrega_id: nuevoMueble.entrega_id, cantidad }] : [], medidas_pendientes: !!nuevoMueble.medidas_pendientes };
    if (await cambiarMuebles(ms => [...ms, m], `Mueble agregado: "${nombre}" ×${cantidad} (${nuevoMueble.entrega_id ? `todos a ${nombreEntregaDe(nuevoMueble.entrega_id)}` : "sin asignar"})${m.medidas_pendientes ? " · medidas pendientes" : ""}`))
      setNuevoMueble(f => ({ ...f, nombre: "", cantidad: "1", medidas_pendientes: false }));
  }
  function cambiarMueble(m, datos, accion) {
    return cambiarMuebles(ms => ms.some(x => x.id === m.id) ? ms.map(x => x.id === m.id ? { ...x, ...datos } : x) : null, accion);
  }
  // Guarda el reparto de un mueble entre las entregas (ej: 3 a la 1ª y 2 a la 2ª)
  async function guardarReparto(m, reparto) {
    const texto = reparto.filter(r => r.cantidad > 0).map(r => `${r.cantidad} a ${nombreEntregaDe(r.entrega_id)}`).join(", ") || "sin asignar";
    if (await cambiarMuebles(ms => ms.some(x => x.id === m.id) ? ms.map(x => x.id === m.id ? conReparto(x, reparto) : x) : null, `"${m.nombre}" ×${cantidadDe(m)} repartido: ${texto}`))
      setRepartiendo(null);
  }
  async function quitarMueble(m) {
    if (!await confirmar(`¿Quitar "${m.nombre}" de la tanda?`)) return;
    cambiarMuebles(ms => ms.filter(x => x.id !== m.id), `Mueble quitado: "${m.nombre}"`);
  }

  if (loading) return <div style={{ textAlign:"center", padding:"60px 0", color:"var(--mg-text-4)", fontSize:13 }}>Cargando avance de obras...</div>;
  // Aviso chico mientras se guarda (en vez de tapar la pantalla con "Cargando")
  const indicadorGuardando = guardando && (
    <div role="status" style={{ position:"fixed", top:70, left:"50%", transform:"translateX(-50%)", zIndex:250, padding:"6px 14px", borderRadius:99, background:"var(--mg-text)", color:"var(--mg-on-ink)", fontSize:12, fontWeight:600, boxShadow:"0 4px 14px rgba(15,23,42,0.2)" }}>Guardando...</div>
  );

  // DETAIL VIEW
  if (obra) {
    const pct = obraProgressAixa(obra);
    const st = obra.stations || [];
    const barColor = pct === 100 ? "var(--mg-ok)" : pct > 50 ? "var(--mg-warn)" : "var(--mg-accent)";

    return (
      <div>
        {/* "Atrás" del celular o del navegador vuelve a la lista de obras */}
        <CerrarConAtras onClose={() => { setSelectedObra(null); setSection("overview"); }} />
        {indicadorGuardando}
        <button onClick={() => { setSelectedObra(null); setSection("overview"); }}
          style={{ display:"flex", alignItems:"center", gap:6, padding:"6px 14px", background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:8, color:"var(--mg-text-3)", fontSize:13, cursor:"pointer", fontFamily:"'Inter', sans-serif", marginBottom:20 }}>
          <Icono n="flechaIzq" /> Volver a obras
        </button>

        {/* Obra title & tabs */}
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:20, flexWrap:"wrap", gap:10 }}>
          <div style={{ display:"flex", alignItems:"center", gap:12, flexWrap:"wrap" }}>
            <h2 style={{ fontFamily:"'Sora', sans-serif", fontSize:20, fontWeight:700, color:"var(--mg-text)", margin:0 }}>{obra.name}{obra.tanda && <span style={{ fontWeight:600, color:"var(--mg-accent)" }}> · {obra.tanda}</span>}</h2>
            <BotonFicha entrega={obra.tanda ? { proyecto_id: obra.obra_id, nombre: obra.name } : entregas.find(e => e.id === obra.obra_id)} />
            {obra.tanda && canManageStations && <>
              <button onClick={() => setModalTanda({ tanda: obra })} title="Cambiar el nombre de la tanda"
                style={{ padding:"6px 12px", background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:8, color:"var(--mg-text)", fontSize:12, fontWeight:600, cursor:"pointer", fontFamily:"'Inter', sans-serif" }}><Icono n="editar" /> Renombrar tanda</button>
              <button onClick={() => borrarTanda(obra)} title="Eliminar la tanda"
                style={{ padding:"6px 12px", background:"var(--mg-bad-soft)", border:"1px solid var(--mg-bad-line)", borderRadius:8, color:"var(--mg-bad)", fontSize:12, fontWeight:600, cursor:"pointer", fontFamily:"'Inter', sans-serif" }}><Icono n="basura" /> Eliminar tanda</button>
            </>}
            <button onClick={() => setEtiquetasDe({ ...obra, name: titulo(obra) })} title="Etiquetas de 62 × 100 mm con los códigos de barras de INICIO, PAUSA y FIN de cada estación, para la pistola del taller"
              style={{ padding:"6px 14px", background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:8, color:"var(--mg-text)", fontSize:12, fontWeight:600, cursor:"pointer", fontFamily:"'Inter', sans-serif", display:"flex", alignItems:"center", gap:4 }}>
              <Icono n="imprimir" /> Etiquetas (códigos)
            </button>
            {pct === 100 && (
              <button onClick={() => generarInformeCierre(obra)}
                style={{ padding:"6px 16px", background:"var(--mg-accent)", border:"none", borderRadius:8, color:"var(--mg-on-ink)", fontSize:12, fontWeight:600, cursor:"pointer", fontFamily:"'Inter', sans-serif", display:"flex", alignItems:"center", gap:4 }}>
                <Icono n="documento" /> Informe de cierre
              </button>
            )}
          </div>
          <div className="barra-filtros" style={{ display:"flex", gap:4, background:"var(--mg-surface)", border:"1px solid var(--mg-line)", borderRadius:10, padding:4 }}>
            {["overview", ...(obra.tanda ? ["muebles"] : []), "stations","history","clarifications"].map(s => {
              const labels = { overview:"Resumen", muebles:`Muebles (${mueblesDeTanda(obra).length})`, stations:"Estaciones", history:"Historial", clarifications:"Aclaraciones" };
              return (
                <button key={s} onClick={() => setSection(s)} style={{ padding:"6px 14px", borderRadius:7, border:"none", background: section===s ? "var(--mg-text)" : "transparent", color: section===s ? "var(--mg-on-ink)" : "var(--mg-text-3)", fontFamily:"'Inter', sans-serif", fontSize:12, fontWeight: section===s ? 600 : 400, cursor:"pointer" }}>
                  {labels[s]}
                </button>
              );
            })}
          </div>
        </div>

        {/* OVERVIEW */}
        {section === "overview" && (
          <div>
            <div style={{ background:"var(--mg-surface)", border:"1px solid var(--mg-line)", borderRadius:12, padding:20, marginBottom:18 }}>
              <div style={{ fontSize:11, fontWeight:600, color:"var(--mg-text-4)", textTransform:"uppercase", letterSpacing:1, marginBottom:14 }}>Fechas y estado</div>
              <div style={{ display:"flex", gap:24, flexWrap:"wrap", marginBottom:16 }}>
                <div><div style={{ fontSize:11, color:"var(--mg-text-4)" }}>Cliente</div><div style={{ fontSize:15, fontWeight:700, color:"var(--mg-text)" }}>{obra.client || "—"}</div></div>
                <div><div style={{ fontSize:11, color:"var(--mg-text-4)" }}>Inicio</div><div style={{ fontSize:15, fontWeight:700, color:"var(--mg-text)" }}>{fmtDateAixa(obra.start_date)}</div></div>
                <div><div style={{ fontSize:11, color:"var(--mg-text-4)" }}>{obra.tanda ? "Va con" : "Entrega"}</div><div style={{ fontSize:15, fontWeight:700, color:"var(--mg-text)" }}>{obra.tanda ? (() => { const e = entregaDeTanda(obra, activas); return e ? `${e.etiqueta || "Entrega"} · ${fmtDateAixa(e.fecha)}` : "Sin entregas pendientes con fecha"; })() : fmtDateAixa(obra.due_date)}</div></div>
                {obra.due_date && (() => {
                  const dd = daysDelayedAixa(obra);
                  if (dd > 0 && pct < 100) return <div style={{ padding:"5px 12px", borderRadius:7, background:"var(--mg-bad-soft)", border:"1px solid var(--mg-bad-line)", color:"var(--mg-bad)", fontWeight:700, fontSize:13 }}><Icono n="alerta" /> {dd} días de retraso</div>;
                  if (dd === 0) return <div style={{ padding:"5px 12px", borderRadius:7, background:"var(--mg-ok-soft)", border:"1px solid var(--mg-ok-line)", color:"var(--mg-ok)", fontWeight:700, fontSize:13 }}>Entrega hoy</div>;
                  return <div style={{ padding:"5px 12px", borderRadius:7, background:"var(--mg-ok-soft)", border:"1px solid var(--mg-ok-line)", color:"var(--mg-ok)", fontWeight:700, fontSize:13 }}>Faltan {Math.abs(dd)} días</div>;
                })()}
              </div>
              <div style={{ display:"flex", justifyContent:"space-between", fontSize:12, marginBottom:6 }}>
                <span style={{ color:"var(--mg-text-4)" }}>Progreso total</span>
                <span style={{ fontWeight:700, color:barColor }}>{pct}%</span>
              </div>
              <div style={{ background:"var(--mg-line)", borderRadius:99, height:7 }}>
                <div style={{ height:7, borderRadius:99, width:`${pct}%`, background:barColor, transition:"width 0.4s" }} />
              </div>
            </div>

            {/* Pipeline */}
            <div style={{ background:"var(--mg-surface)", border:"1px solid var(--mg-line)", borderRadius:12, padding:20, marginBottom:18 }}>
              <div style={{ fontSize:11, fontWeight:600, color:"var(--mg-text-4)", textTransform:"uppercase", letterSpacing:1, marginBottom:14 }}>Flujo de estaciones</div>
              <div style={{ display:"flex", alignItems:"center", overflowX:"auto", gap:4 }}>
                {st.map((s, i) => {
                  const colors = { done:{bg:"var(--mg-ok-soft)",text:"var(--mg-ok)",border:"var(--mg-ok-line)"}, active:{bg:"var(--mg-warn-soft)",text:"var(--mg-warn)",border:"var(--mg-warn-line)"}, blocked:{bg:"var(--mg-bad-soft)",text:"var(--mg-bad)",border:"var(--mg-bad-line)"}, pending:{bg:"var(--mg-surface-2)",text:"var(--mg-text-4)",border:"var(--mg-line)"} };
                  const c = colors[s.status] || colors.pending;
                  const icon = s.status==='done'?'<Icono n="check" /> ':s.status==='active'?'▶ ':s.status==='blocked'?'<Icono n="cerrar" /> ':'';
                  return (
                    <div key={i} style={{ display:"flex", alignItems:"center", flexShrink:0 }}>
                      <div style={{ padding:"6px 12px", borderRadius:6, background:c.bg, color:c.text, border:`1px solid ${c.border}`, fontSize:11, fontWeight:700, whiteSpace:"nowrap" }}>{icon}{s.name}</div>
                      {i < st.length - 1 && <span style={{ color:"var(--mg-line)", padding:"0 2px", fontSize:14 }}>›</span>}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* MUEBLES de la tanda: cada uno se asigna a una entrega de la obra */}
        {section === "muebles" && obra.tanda && (() => {
          const muebles = mueblesDeTanda(obra);
          const entregasObra = activas.filter(e => e.proyecto_id === obra.obra_id).sort((a, b) => (a.fecha || "9999").localeCompare(b.fecha || "9999"));
          const textoEntrega = e => `${e.etiqueta || "Entrega"}${e.estado === "terminado" ? " (entregada)" : e.fecha ? ` (${fmtDateAixa(e.fecha)})` : " (sin fecha)"}`;
          const validas = new Set(entregasObra.map(e => e.id));
          const sinAsignar = muebles.filter(m => sinAsignarDe(m, validas) > 0);
          const totalSinAsignar = sinAsignar.reduce((n, m) => n + sinAsignarDe(m, validas), 0);
          const pendientes = muebles.filter(m => m.medidas_pendientes);
          const inp = { padding:"8px 10px", background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:8, color:"var(--mg-text)", fontFamily:"'Inter', sans-serif", fontSize:13, outline:"none" };
          return (
            <div>
              <div style={{ display:"flex", gap:8, flexWrap:"wrap", marginBottom:14 }}>
                {entregasObra.map(e => { const n = muebles.reduce((t, m) => t + cantidadPara(m, e.id), 0); return n ? <span key={e.id} style={{ padding:"4px 10px", borderRadius:99, background:"var(--mg-accent-soft)", border:"1px solid var(--mg-accent-line)", color:"var(--mg-accent-strong)", fontSize:12, fontWeight:600 }}>{textoEntrega(e)}: {n} u.</span> : null; })}
                {totalSinAsignar > 0 && <span style={{ padding:"4px 10px", borderRadius:99, background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", color:"var(--mg-text-3)", fontSize:12, fontWeight:600 }}>Sin asignar: {totalSinAsignar} u.</span>}
                {pendientes.length > 0 && <span style={{ padding:"4px 10px", borderRadius:99, background:"var(--mg-warn-soft)", border:"1px solid var(--mg-warn-line)", color:"var(--mg-warn-strong)", fontSize:12, fontWeight:600 }}><Icono n="regla" /> {pendientes.length} con medidas pendientes</span>}
              </div>
              {sinAsignar.length > 0 && entregasObra.length > 0 && canManageStations && (
                <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:12, fontSize:12, color:"var(--mg-text-3)", flexWrap:"wrap" }}>
                  Asignar las {totalSinAsignar} unidades sin asignar a:
                  <select value="" disabled={guardando} onChange={ev => { const id = ev.target.value; if (id) cambiarMuebles(ms => ms.map(m => {
                      const resto = sinAsignarDe(m, validas);
                      if (!resto) return m;
                      const rep = repartoDe(m).filter(r => validas.has(r.entrega_id));
                      const i = rep.findIndex(r => r.entrega_id === id);
                      if (i >= 0) rep[i] = { ...rep[i], cantidad: rep[i].cantidad + resto }; else rep.push({ entrega_id: id, cantidad: resto });
                      return conReparto(m, rep);
                    }), `${totalSinAsignar} unidad(es) sin asignar → ${nombreEntregaDe(id)}`); }} style={{ ...inp, padding:"5px 8px", fontSize:12 }}>
                    <option value="">— Elegí la entrega —</option>
                    {entregasObra.map(e => <option key={e.id} value={e.id}>{textoEntrega(e)}</option>)}
                  </select>
                </div>
              )}
              <div style={{ background:"var(--mg-surface)", border:"1px solid var(--mg-line)", borderRadius:12, overflow:"hidden", marginBottom:14 }}>
                {muebles.length === 0 ? <div style={{ padding:24, textAlign:"center", color:"var(--mg-text-4)", fontSize:13 }}>Sin muebles cargados en esta tanda.</div>
                  : muebles.map((m, i) => (
                  <div key={m.id || i} style={{ display:"flex", alignItems:"center", gap:10, padding:"10px 14px", borderTop: i ? "1px solid var(--mg-surface-3)" : "none", flexWrap:"wrap" }}>
                    <div style={{ flex:"1 1 180px", minWidth:0 }}>
                      <div style={{ fontSize:14, fontWeight:600, color:"var(--mg-text)" }}>{m.nombre} <span style={{ color:"var(--mg-accent)" }}>×{cantidadDe(m)}</span></div>
                      {/* Reparto: cuántos van a cada entrega */}
                      <div style={{ display:"flex", gap:5, flexWrap:"wrap", marginTop:4 }}>
                        {entregasObra.map(e => { const n = cantidadPara(m, e.id); return n ? <span key={e.id} style={{ padding:"1px 8px", borderRadius:99, background:"var(--mg-accent-soft)", border:"1px solid var(--mg-accent-line)", color:"var(--mg-accent-strong)", fontSize:11, fontWeight:600 }}>{e.etiqueta || "Entrega"}: {n}</span> : null; })}
                        {sinAsignarDe(m, validas) > 0 && <span style={{ padding:"1px 8px", borderRadius:99, background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", color:"var(--mg-text-3)", fontSize:11, fontWeight:600 }}>Sin asignar: {sinAsignarDe(m, validas)}</span>}
                      </div>
                    </div>
                    {canManageStations && entregasObra.length > 0 && (
                      <button disabled={guardando} onClick={() => setRepartiendo(m)} title="Elegir cuántos van a cada entrega"
                        style={{ padding:"5px 10px", borderRadius:7, fontSize:12, fontWeight:600, cursor:"pointer", border:"1px solid var(--mg-accent-line)", background:"var(--mg-accent-soft)", color:"var(--mg-accent-strong)", fontFamily:"'Inter', sans-serif" }}>
                        <Icono n="paquete" /> Repartir
                      </button>
                    )}
                    <button disabled={guardando || !canManageStations} title="Marcar si todavía faltan las medidas de obra"
                      onClick={() => cambiarMueble(m, { medidas_pendientes: !m.medidas_pendientes }, `"${m.nombre}": ${m.medidas_pendientes ? "medidas confirmadas" : "medidas pendientes"}`)}
                      style={{ padding:"5px 10px", borderRadius:99, fontSize:11, fontWeight:700, cursor:"pointer", border:`1px solid ${m.medidas_pendientes ? "var(--mg-warn-line)" : "var(--mg-ok-line)"}`, background: m.medidas_pendientes ? "var(--mg-warn-soft)" : "var(--mg-ok-soft)", color: m.medidas_pendientes ? "var(--mg-warn-strong)" : "var(--mg-ok)" }}>
                      <Icono n="regla" /> {m.medidas_pendientes ? "Medidas pendientes" : "Medidas OK"}
                    </button>
                    {canManageStations && <>
                      <button disabled={guardando} onClick={() => setModalMueble(m)} title="Editar" style={{ padding:"4px 8px", fontSize:11, border:"1px solid var(--mg-line)", borderRadius:5, background:"var(--mg-surface-2)", color:"var(--mg-text-3)", cursor:"pointer" }}><Icono n="editar" /></button>
                      <button disabled={guardando} onClick={() => quitarMueble(m)} title="Quitar" style={{ padding:"4px 8px", fontSize:11, border:"1px solid var(--mg-bad-line)", borderRadius:5, background:"var(--mg-bad-soft)", color:"var(--mg-bad)", cursor:"pointer" }}><Icono n="cerrar" /></button>
                    </>}
                  </div>
                ))}
              </div>
              {canManageStations && (
                <div style={{ background:"var(--mg-surface)", border:"1.5px dashed var(--mg-line-strong)", borderRadius:12, padding:"14px 16px", display:"flex", flexWrap:"wrap", gap:8, alignItems:"center" }}>
                  <input value={nuevoMueble.nombre} onChange={e => setNuevoMueble(f => ({ ...f, nombre: e.target.value }))} placeholder="Mueble (ej: Banco 1,80 m)"
                    onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); agregarMueble(); } }} style={{ ...inp, flex:"2 1 180px" }} />
                  <input type="number" min="1" value={nuevoMueble.cantidad} onChange={e => setNuevoMueble(f => ({ ...f, cantidad: e.target.value }))} title="Cantidad" style={{ ...inp, width:70 }} />
                  <select value={nuevoMueble.entrega_id} onChange={e => setNuevoMueble(f => ({ ...f, entrega_id: e.target.value }))} title="Si van todos a la misma entrega. Para repartirlos entre varias, usá Repartir después de agregarlo." style={{ ...inp, flex:"1 1 150px" }}>
                    <option value="">Sin asignar (repartir después)</option>
                    {entregasObra.map(e => <option key={e.id} value={e.id}>Todos a {textoEntrega(e)}</option>)}
                  </select>
                  <label style={{ display:"flex", alignItems:"center", gap:5, fontSize:12, color:"var(--mg-text-2)", cursor:"pointer" }}>
                    <input type="checkbox" checked={nuevoMueble.medidas_pendientes} onChange={e => setNuevoMueble(f => ({ ...f, medidas_pendientes: e.target.checked }))} /> Medidas pendientes
                  </label>
                  <button onClick={agregarMueble} disabled={!nuevoMueble.nombre.trim() || guardando}
                    style={{ padding:"9px 18px", background: nuevoMueble.nombre.trim() ? "var(--mg-text)" : "var(--mg-line-strong)", border:"none", borderRadius:8, color:"var(--mg-on-ink)", fontSize:13, fontWeight:600, cursor: nuevoMueble.nombre.trim() ? "pointer" : "not-allowed", fontFamily:"'Inter', sans-serif" }}>Agregar mueble</button>
                </div>
              )}
              <div style={{ fontSize:12, color:"var(--mg-text-4)", marginTop:10 }}>Con "Repartir" elegís cuántos de cada mueble van a cada entrega. Cada entrega muestra en Entregas su parte, junto con los muebles que se cargan en la entrega misma.</div>
              {repartiendo && <ModalReparto mueble={repartiendo} entregas={entregasObra} textoEntrega={textoEntrega} guardando={guardando}
                onClose={() => setRepartiendo(null)} onSave={r => guardarReparto(repartiendo, r)} />}
            </div>
          );
        })()}

        {/* STATIONS */}
        {section === "stations" && (
          <div>
            <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill, minmax(260px, 1fr))", gap:14, marginBottom:20 }}>
              {st.map((s, i) => {
                const labels = { pending:"Pendiente", active:"En progreso", done:"Completado", blocked:"Bloqueado" };
                const colors = { done:{bg:"var(--mg-ok-soft)",text:"var(--mg-ok)",border:"var(--mg-ok-line)"}, active:{bg:"var(--mg-warn-soft)",text:"var(--mg-warn)",border:"var(--mg-warn-line)"}, blocked:{bg:"var(--mg-bad-soft)",text:"var(--mg-bad)",border:"var(--mg-bad-line)"}, pending:{bg:"var(--mg-surface-2)",text:"var(--mg-text-4)",border:"var(--mg-line)"} };
                const pausada = enPausa(s), abierta = pausaAbierta(s);
                const cerradas = pausasDe(s).filter(p => p.hasta_hora).length, minPausa = minutosEnPausa(s);
                const c = pausada ? { bg:"var(--mg-surface-2)", text:"var(--mg-warn)", border:"var(--mg-warn-line)" } : colors[s.status] || colors.pending;
                let days = "";
                if (s.start_date && s.end_date) { const d = Math.max(0, Math.floor((new Date(s.end_date)-new Date(s.start_date))/86400000)); days = `${d} días en esta etapa`; }
                else if (s.start_date) { const d = Math.max(0, Math.floor((new Date()-new Date(s.start_date))/86400000)); days = `${d} días transcurridos`; }
                return (
                  <div key={i} onClick={soloLectura ? undefined : () => { setEditingStation(i); setShowStationModal(true); }}
                    style={{ background:"var(--mg-surface)", border:`1.5px solid ${c.border}`, borderRadius:12, padding:"16px", cursor: soloLectura ? "default" : "pointer", transition:"all 0.18s", position:"relative" }}>
                    <div style={{ position:"absolute", right:14, top:10, fontFamily:"'Sora', sans-serif", fontSize:28, fontWeight:800, color:"var(--mg-line)" }}>{i+1}</div>
                    {canManageStations && (
                      <button onClick={(e) => { e.stopPropagation(); deleteStation(i); }} title="Eliminar estación"
                        style={{ position:"absolute", right:12, bottom:12, padding:"3px 7px", fontSize:11, border:"1px solid var(--mg-bad-line)", borderRadius:5, background:"var(--mg-bad-soft)", color:"var(--mg-bad)", cursor:"pointer", opacity:0.6, transition:"opacity 0.15s" }}
                        onMouseEnter={e => e.currentTarget.style.opacity="1"} onMouseLeave={e => e.currentTarget.style.opacity="0.6"}><Icono n="cerrar" /></button>
                    )}
                    {canManageStations && st.length > 1 && (
                      <div onClick={e => e.stopPropagation()} style={{ position:"absolute", right:48, bottom:12, display:"flex", gap:4 }}>
                        {[[-1, "chevronIzq", "Mover antes"], [1, "chevronDer", "Mover después"]].map(([paso, icono, titulo]) => {
                          const puede = i + paso >= 0 && i + paso < st.length;
                          return <button key={paso} disabled={!puede || guardando} onClick={() => moverEstacion(i, paso)} title={titulo} aria-label={`${titulo}: ${s.name}`}
                            style={{ padding:"3px 7px", fontSize:11, border:"1px solid var(--mg-line)", borderRadius:5, background:"var(--mg-surface-2)", color:"var(--mg-text-2)", cursor: puede ? "pointer" : "default", opacity: puede ? 1 : 0.3 }}><Icono n={icono} /></button>;
                        })}
                      </div>
                    )}
                    <div style={{ fontFamily:"'Sora', sans-serif", fontSize:14, fontWeight:700, color:"var(--mg-text)", textTransform:"uppercase", marginBottom:6 }}>{s.name}</div>
                    <span style={{ display:"inline-block", padding:"3px 10px", borderRadius:99, background:c.bg, color:c.text, border:`1px solid ${c.border}`, fontSize:11, fontWeight:600 }}>{pausada ? "❚❚ En pausa" : labels[s.status]}</span>
                    {pausada && <div style={{ fontSize:12, color:"var(--mg-warn)", fontWeight:600, marginTop:6 }}>Pausada desde el {fmtDateAixa(abierta.desde_fecha)} a las {abierta.desde_hora}</div>}
                    {days && <div style={{ fontSize:12, color:"var(--mg-text-4)", marginTop:8 }}>{days}</div>}
                    {s.operario && <div style={{ fontSize:12, color:"var(--mg-text-2)", marginTop:6 }}><Icono n="casco" /> {s.operario}</div>}
                    {(s.start_time || s.end_time || s.duration_min != null) && (
                      <div style={{ fontSize:12, color:"var(--mg-text-2)", marginTop:4 }}>
                        <Icono n="cronometro" /> {s.start_time || "—"} <Icono n="flechaDer" /> {s.end_time || "—"}{s.duration_min != null && <strong style={{ color:"var(--mg-accent)" }}> · {fmtDurAixa(s.duration_min)}</strong>}
                      </div>
                    )}
                    {cerradas > 0 && <div style={{ fontSize:11, color:"var(--mg-text-3)", marginTop:3 }}>❚❚ {cerradas} pausa{cerradas === 1 ? "" : "s"} · {fmtDurAixa(minPausa) || "0 min"} sin contar</div>}
                    {s.note && <div style={{ fontSize:12, color:"var(--mg-text-4)", marginTop:6, borderTop:"1px solid var(--mg-surface-3)", paddingTop:6 }}>{s.note}</div>}
                    {s.start_date && <div style={{ fontSize:11, color:"var(--mg-line-strong)", marginTop:4 }}>Inicio: {fmtDateAixa(s.start_date)}</div>}
                    {s.end_date && <div style={{ fontSize:11, color:"var(--mg-line-strong)" }}>Fin: {fmtDateAixa(s.end_date)}</div>}
                  </div>
                );
              })}
            </div>
            {/* ADD STATION */}
            {canManageStations && (
              <div style={{ background:"var(--mg-surface)", border:"1.5px dashed var(--mg-line-strong)", borderRadius:12, padding:"16px 20px", display:"flex", flexWrap:"wrap", gap:10, alignItems:"center" }}>
                <svg style={{ color:"var(--mg-text-4)" }} width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                <input value={newStationName} onChange={e => setNewStationName(e.target.value)} placeholder="Nombre de la nueva estación..."
                  onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); addStation(newStationName); }}}
                  style={{ flex:"1 1 180px", padding:"9px 13px", background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:8, color:"var(--mg-text)", fontFamily:"'Inter', sans-serif", fontSize:13, outline:"none" }} />
                <select value={newStationAntesDe} onChange={e => setNewStationAntesDe(e.target.value)} title="Dónde va la nueva estación"
                  style={{ padding:"9px 10px", background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:8, color:"var(--mg-text)", fontFamily:"'Inter', sans-serif", fontSize:13, outline:"none", maxWidth:220 }}>
                  <option value="">Al final</option>
                  {st.map((s, i) => <option key={i} value={s.name}>Antes de {i + 1}. {s.name}</option>)}
                </select>
                <button onClick={() => addStation(newStationName)} disabled={!newStationName.trim()}
                  style={{ padding:"9px 20px", background: newStationName.trim() ? "var(--mg-text)" : "var(--mg-line-strong)", border:"none", borderRadius:8, color:"var(--mg-on-ink)", fontSize:13, fontWeight:600, cursor: newStationName.trim() ? "pointer" : "not-allowed", fontFamily:"'Inter', sans-serif", whiteSpace:"nowrap" }}>
                  Agregar estación
                </button>
              </div>
            )}
          </div>
        )}

        {/* HISTORY */}
        {section === "history" && (
          <div style={{ background:"var(--mg-surface)", border:"1px solid var(--mg-line)", borderRadius:12, padding:20 }}>
            {(obra.history||[]).length === 0 ? <div style={{ color:"var(--mg-text-4)", textAlign:"center", padding:20 }}>Sin cambios registrados</div>
              : (obra.history||[]).map((h, i) => (
                <div key={i} style={{ borderLeft:"2px solid var(--mg-line)", padding:"10px 0 10px 16px", marginLeft:6, position:"relative" }}>
                  <div style={{ width:9, height:9, borderRadius:"50%", background:"var(--mg-accent)", position:"absolute", left:-5, top:14, border:"2px solid var(--mg-bg)" }} />
                  <div style={{ fontSize:12, color:"var(--mg-text-4)" }}><strong style={{ color:"var(--mg-text)" }}>{h.user}</strong> <span style={{ fontSize:10, color:"var(--mg-text-4)", background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:4, padding:"1px 6px" }}>{h.role}</span></div>
                  <div style={{ fontSize:13, color:"var(--mg-text)", margin:"3px 0" }}>{h.action}</div>
                  <div style={{ fontSize:11, color:"var(--mg-line-strong)" }}>{fmtDateTimeAixa(h.time)}</div>
                </div>
              ))}
          </div>
        )}

        {/* CLARIFICATIONS — admin can edit/delete */}
        {section === "clarifications" && (
          <div>
            <div style={{ display: soloLectura ? "none" : "flex", justifyContent:"flex-end", marginBottom:14 }}>
              <button onClick={() => { setEditingClarif(null); setShowClarifModal(true); }} style={{ padding:"8px 18px", background:"var(--mg-text)", border:"none", borderRadius:8, color:"var(--mg-on-ink)", fontSize:13, fontWeight:600, cursor:"pointer", fontFamily:"'Inter', sans-serif" }}>+ Nueva aclaración</button>
            </div>
            {(obra.clarifications||[]).length === 0 ? <div style={{ background:"var(--mg-surface)", border:"1px solid var(--mg-line)", borderRadius:12, padding:30, textAlign:"center", color:"var(--mg-text-4)" }}>Sin aclaraciones</div>
              : (obra.clarifications||[]).map((c, i) => (
                <div key={i} style={{ background:"var(--mg-surface)", border:"1px solid var(--mg-line)", borderLeft:"3px solid var(--mg-warn)", borderRadius:"0 12px 12px 0", padding:16, marginBottom:10 }}>
                  <div style={{ display:"flex", justifyContent:"space-between", marginBottom:6 }}>
                    <div>
                      <div style={{ fontWeight:600, fontSize:14, color:"var(--mg-text)" }}>{c.title}</div>
                      {c.station && <span style={{ fontSize:12, color:"var(--mg-accent)" }}><Icono n="ubicacion" /> {c.station}</span>}
                    </div>
                    <div style={{ display:"flex", alignItems:"flex-start", gap:8 }}>
                      <div style={{ textAlign:"right" }}>
                        <div style={{ fontSize:12, color:"var(--mg-text-4)" }}>Por: <strong style={{ color:"var(--mg-text)" }}>{c.author}</strong></div>
                        <div style={{ fontSize:11, color:"var(--mg-line-strong)" }}>{fmtDateTimeAixa(c.time)}{c.edited ? " (editada)" : ""}</div>
                      </div>
                      {isAdmin && (
                        <div style={{ display:"flex", gap:4, flexShrink:0 }}>
                          <button onClick={() => { setEditingClarif(i); setShowClarifModal(true); }} title="Editar" style={{ padding:"3px 8px", fontSize:11, border:"1px solid var(--mg-line)", borderRadius:5, background:"var(--mg-surface-2)", color:"var(--mg-text-3)", cursor:"pointer" }}><Icono n="editar" /></button>
                          <button onClick={() => deleteClarif(i)} title="Eliminar" style={{ padding:"3px 8px", fontSize:11, border:"1px solid var(--mg-bad-line)", borderRadius:5, background:"var(--mg-bad-soft)", color:"var(--mg-bad)", cursor:"pointer" }}><Icono n="cerrar" /></button>
                        </div>
                      )}
                    </div>
                  </div>
                  {c.responsible && <div style={{ fontSize:12, color:"var(--mg-warn)", marginBottom:4 }}><Icono n="alerta" /> Responsable: <strong>{c.responsible}</strong></div>}
                  <div style={{ fontSize:13, color:"var(--mg-text-3)" }}>{c.detail}</div>
                </div>
              ))}
          </div>
        )}

        {etiquetasDe && <ModalEtiquetas obra={etiquetasDe} onClose={() => setEtiquetasDe(null)} />}
        {modalTanda && <ModalSimple title="Renombrar tanda" onClose={() => setModalTanda(null)} onSave={guardarTanda}
          fields={[{ key:"nombre", label:"Nombre de la tanda", type:"text", required:true, initial: modalTanda.tanda?.tanda || "" }]} />}
        {modalMueble && <ModalSimple title="Editar mueble" onClose={() => setModalMueble(null)}
          onSave={async d => {
            const cantidad = Math.max(1, parseInt(d.cantidad) || 1);
            // Si baja la cantidad y ya estaba repartido de más, se saca desde la última entrega
            let sobra = repartoDe(modalMueble).reduce((n, r) => n + r.cantidad, 0) - cantidad;
            const reparto = repartoDe(modalMueble).reverse().map(r => { const saca = Math.min(Math.max(sobra, 0), r.cantidad); sobra -= saca; return { ...r, cantidad: r.cantidad - saca }; }).reverse();
            const datos = conReparto({ ...modalMueble, nombre: d.nombre.trim(), cantidad }, reparto);
            if (await cambiarMuebles(ms => ms.some(x => x.id === modalMueble.id) ? ms.map(x => x.id === modalMueble.id ? { ...datos, medidas_pendientes: x.medidas_pendientes } : x) : null, `Mueble editado: "${datos.nombre}" ×${cantidad}`)) setModalMueble(null);
          }}
          fields={[
            { key:"nombre", label:"Mueble", type:"text", required:true, initial: modalMueble.nombre },
            { key:"cantidad", label:"Cantidad", type:"number", initial: String(modalMueble.cantidad || 1) },
          ]} />}

        {/* Station Modal */}
        {showStationModal && editingStation !== null && (() => {
          const s = st[editingStation];
          return <ModalSimple title={`Estación ${editingStation+1}: ${s.name}`} onClose={() => setShowStationModal(false)}
            onSave={(data) => saveStation(editingStation, data)}
            fields={camposEstacion(s)} />;
        })()}

        {/* Clarif Modal — supports edit */}
        {showClarifModal && (() => {
          const existing = editingClarif !== null ? (obra.clarifications||[])[editingClarif] : null;
          return <ModalSimple title={existing ? "Editar aclaración" : "Nueva aclaración"} onClose={() => { setShowClarifModal(false); setEditingClarif(null); }}
            onSave={(data) => saveClarif(data.title, data.station, data.responsible, data.detail)}
            fields={[
              { key:"title", label:"Título / Problema", type:"text", required:true, initial: existing?.title || "" },
              { key:"station", label:"Estación", type:"select", options:[{v:"",l:"— Sin estación —"}, ...st.map(s => ({v:s.name,l:s.name}))], initial: existing?.station || "" },
              { key:"responsible", label:"Responsable", type:"select", options:[{v:"",l:"— Sin responsable —"}, ...aixaUsers.map(u => ({v:u.name||u.nombre,l:u.name||u.nombre}))], initial: existing?.responsible || "" },
              { key:"detail", label:"Detalle", type:"textarea", initial: existing?.detail || "" },
            ]} />;
        })()}
      </div>
    );
  }

  // OBRAS LIST VIEW
  return (
    <div>
      {indicadorGuardando}
      {/* Stats */}
      {total > 0 && (
        <div className="grid-numeros" style={{ display:"grid", gridTemplateColumns:"repeat(4,1fr)", gap:14, marginBottom:24 }}>
          {[
            { num: total, label:"Total obras", color:"var(--mg-accent)", border:"var(--mg-accent-soft)" },
            { num: total - done - delayed, label:"En progreso", color:"var(--mg-warn)", border:"var(--mg-warn-line)" },
            { num: done, label:"Completadas", color:"var(--mg-ok)", border:"var(--mg-ok-line)" },
            { num: delayed, label:"Con demora", color:"var(--mg-bad)", border:"var(--mg-bad-line)" },
          ].map((s, i) => (
            <div key={i} style={{ background:"var(--mg-surface)", border:`1px solid ${s.border}`, borderRadius:12, padding:"20px 20px 18px", animation:`fadeUp 0.35s ease ${i*0.06}s both` }}>
              <div style={{ fontFamily:"'Sora', sans-serif", fontSize:32, fontWeight:800, color:s.color, lineHeight:1 }}>{s.num}</div>
              <div style={{ fontSize:12, color:"var(--mg-text-3)", fontWeight:500, marginTop:6 }}>{s.label}</div>
            </div>
          ))}
        </div>
      )}

      {/* Title + filters */}
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:20, flexWrap:"wrap", gap:12 }}>
        <h2 style={{ fontFamily:"'Sora', sans-serif", fontSize:18, fontWeight:700, color:"var(--mg-text)", margin:0 }}>Obras — Avance de producción</h2>
        <div style={{ display:"flex", gap:8, alignItems:"center", flexWrap:"wrap" }}>
          <input type="text" value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar..."
            style={{ width:160, flex:"1 1 140px", padding:"8px 12px", background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:8, color:"var(--mg-text)", fontFamily:"'Inter', sans-serif", fontSize:13, outline:"none" }} />
          <select value={filter} onChange={e => setFilter(e.target.value)}
            style={{ padding:"8px 12px", background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:8, color:"var(--mg-text)", fontFamily:"'Inter', sans-serif", fontSize:13, outline:"none" }}>
            <option value="all">Todas</option>
            <option value="active">En progreso</option>
            <option value="done">Completadas</option>
            <option value="delayed">Con demora</option>
          </select>
          <SelectorVista vista={vista} onCambio={setVista} />
          {(isAdmin || sesion.rol === "operario") && <button onClick={() => setShowElegirEntrega(true)} title="Para entregas que todavía no están acá. Las nuevas se agregan solas al crearlas en Entregas." style={{ display:"inline-flex", alignItems:"center", gap:6, padding:"8px 18px", background:"var(--mg-text)", border:"none", borderRadius:8, color:"var(--mg-on-ink)", fontSize:13, fontWeight:600, cursor:"pointer", fontFamily:"'Inter', sans-serif" }}><Icono n="link" /> Vincular entrega</button>}
        </div>
      </div>

      {/* Grid */}
      {filtered.length === 0 ? (
        <div style={{ textAlign:"center", padding:"80px 20px", background:"var(--mg-surface)", borderRadius:16, border:"1px solid var(--mg-line)" }}>
          <div style={{ fontSize:32, marginBottom:8 }}><Icono n="fabrica" /></div>
          <div style={{ fontSize:13, color:"var(--mg-text-4)" }}>No hay obras registradas</div>
        </div>
      ) : vista === "tabla" ? (
        <TablaOrdenable filas={filtered} onFila={o => { setSelectedObra(o.id); setSection("overview"); }} ordenInicial={{ clave: "entrega", asc: true }}
          columnas={[
            { clave: "obra", titulo: "Obra", valor: o => titulo(o), celda: o => <><b>{o.name}</b>{o.tanda && <span style={{ color:"var(--mg-accent)", fontWeight:600 }}> · {o.tanda}</span>}{o.client ? <div style={{ fontSize:12, color:"var(--mg-text-4)" }}>{o.client}</div> : null}</> },
            { clave: "entrega", titulo: "Entrega", valor: o => o.due_date || "", celda: o => o.due_date ? fmtDateAixa(o.due_date) : "—" },
            { clave: "avance", titulo: "Avance", alinear: "right", valor: o => obraProgressAixa(o), celda: o => `${obraProgressAixa(o)}%` },
            { clave: "etapa", titulo: "Etapa", valor: o => etapaActual(o)?.texto || "", celda: o => { const et = etapaActual(o); return !et ? (obraProgressAixa(o) === 100 ? "Completada" : "—") : et.tipo === "sinEmpezar" ? <span style={{ color:"var(--mg-text-4)" }}>Sin empezar</span> : et.tipo === "bloqueada" ? <span style={{ color:"var(--mg-bad)" }}>Bloqueada: {et.texto}</span> : et.texto; } },
            { clave: "demora", titulo: "Demora / riesgo", valor: o => (riesgoDe(o) ? 1000 : 0) + (isDelayedAixa(o) ? daysDelayedAixa(o) : 0), celda: o => <span style={{ color:"var(--mg-bad)", fontWeight:600 }}>{isDelayedAixa(o) ? `${daysDelayedAixa(o)}d demora` : ""}{isDelayedAixa(o) && riesgoDe(o) ? " · " : ""}{riesgoDe(o) ? "En riesgo" : ""}</span> },
          ]} />
      ) : (
        <div className="grid-tarjetas" style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill, minmax(300px, 1fr))", gap:14 }}>
          {gruposTandas.map(({ p, tandas }, idx) => (
            <div key={p.id} className="obra-card" style={{ background:"var(--mg-surface)", border:`1px solid ${tandas.some(isDelayedAixa)?"var(--mg-bad-line)":"var(--mg-line)"}`, borderRadius:14, padding:18, animation:`fadeUp 0.35s ease ${idx*0.04}s both` }}>
              <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", gap:8 }}>
                <div style={{ minWidth:0 }}>
                  <div style={{ fontFamily:"'Sora', sans-serif", fontSize:15, fontWeight:700, color:"var(--mg-text)", textTransform:"uppercase", marginBottom:3 }}>{p.nombre}</div>
                  <div style={{ fontSize:12, color:"var(--mg-text-4)", marginBottom:10 }}>{[p.orden_trabajo && `OT ${p.orden_trabajo}`, p.lugar].filter(Boolean).join(" · ") || "Sin dirección"}</div>
                </div>
                {canManageStations && <button onClick={() => setModalTanda({ proyecto: p })} title="Agregar una tanda de producción (por ejemplo: Muebles especiales)"
                  style={{ padding:"5px 10px", fontSize:12, fontWeight:600, border:"1px dashed var(--mg-line-strong)", borderRadius:7, background:"var(--mg-surface)", color:"var(--mg-accent)", cursor:"pointer", whiteSpace:"nowrap", fontFamily:"'Inter', sans-serif" }}>+ Tanda</button>}
              </div>
              {tandas.map(o => {
                const pct = obraProgressAixa(o), del = isDelayedAixa(o), et = etapaActual(o), ms = mueblesDeTanda(o);
                const pend = ms.filter(m => m.medidas_pendientes).length, riesgo = riesgoDe(o), e = entregaDeTanda(o, activas);
                return (
                  <div key={o.id} onClick={() => { setSelectedObra(o.id); setSection("overview"); }} title={`Abrir la tanda "${o.tanda}"`}
                    style={{ border:`1px solid ${del ? "var(--mg-bad-line)" : "var(--mg-line)"}`, borderRadius:10, padding:"10px 12px", marginTop:8, cursor:"pointer", background:"var(--mg-surface-2)" }}>
                    <div style={{ display:"flex", justifyContent:"space-between", gap:8, alignItems:"baseline" }}>
                      <span style={{ fontSize:13, fontWeight:700, color:"var(--mg-text)" }}>{o.tanda}</span>
                      <span style={{ fontSize:12, fontWeight:700, color: pct === 100 ? "var(--mg-ok)" : del ? "var(--mg-bad)" : "var(--mg-warn)" }}>{pct}%</span>
                    </div>
                    <div style={{ height:4, background:"var(--mg-line)", borderRadius:99, margin:"6px 0" }}><div style={{ height:4, borderRadius:99, width:`${pct}%`, background: pct === 100 ? "var(--mg-ok)" : del ? "var(--mg-bad)" : "var(--mg-warn)" }} /></div>
                    <div style={{ display:"flex", gap:8, flexWrap:"wrap", fontSize:11, color:"var(--mg-text-3)" }}>
                      {et && <span style={{ color: et.tipo === "bloqueada" ? "var(--mg-bad)" : "var(--mg-text-2)", fontWeight:600 }}>{et.tipo === "sinEmpezar" ? "Sin empezar" : `${et.tipo === "bloqueada" ? "Bloqueada: " : et.tipo === "sigue" ? "Próxima: " : "En: "}${et.texto}`}</span>}
                      <span><Icono n="paquete" /> {ms.length} mueble{ms.length !== 1 ? "s" : ""}</span>
                      {pend > 0 && <span style={{ color:"var(--mg-warn-strong)", fontWeight:600 }}><Icono n="regla" /> {pend} sin medidas</span>}
                      {e && <span><Icono n="calendario" /> {e.etiqueta || "Entrega"} {fmtDateAixa(e.fecha)}</span>}
                      {del && <span style={{ color:"var(--mg-bad)", fontWeight:700 }}>{daysDelayedAixa(o)}d demora</span>}
                    </div>
                    {riesgo && <div title={riesgo.texto} style={{ marginTop:4, fontSize:11, color:"var(--mg-bad)", fontWeight:600 }}><Icono n="alerta" /> Entrega en riesgo: {riesgo.texto}</div>}
                  </div>
                );
              })}
            </div>
          ))}
          {filtered.filter(o => !o.tanda).map((o, idx) => {
            const pct = obraProgressAixa(o);
            const del = isDelayedAixa(o);
            const barColor = pct === 100 ? "var(--mg-ok)" : del ? "var(--mg-bad)" : "var(--mg-warn)";
            const st = o.stations || [];
            const ac = st.filter(s => s.status === 'active').length;
            const bl = st.filter(s => s.status === 'blocked').length;
            return (
              <div key={o.id} className="obra-card" onClick={() => { setSelectedObra(o.id); setSection("overview"); }}
                style={{ background:"var(--mg-surface)", border:`1px solid ${del?"var(--mg-bad-line)":"var(--mg-line)"}`, borderRadius:14, padding:18, cursor:"pointer", animation:`fadeUp 0.35s ease ${idx*0.04}s both`, position:"relative" }}>
                {(isAdmin || sesion.rol === "operario") && (
                  <div onClick={e => e.stopPropagation()} style={{ position:"absolute", top:10, right:10, display:"flex", gap:4 }}>
                    <button onClick={() => { setEditingObra(o.id); setShowObraModal(true); }} style={{ padding:"4px 8px", fontSize:11, border:"1px solid var(--mg-line)", borderRadius:5, background:"var(--mg-surface-2)", color:"var(--mg-text-3)", cursor:"pointer" }}><Icono n="editar" /></button>
                    {/* Las obras vinculadas se archivan o eliminan desde Entregas */}
                    {!existentes.has(o.obra_id) && <button onClick={() => delObra(o.id)} style={{ padding:"4px 8px", fontSize:11, border:"1px solid var(--mg-bad-line)", borderRadius:5, background:"var(--mg-bad-soft)", color:"var(--mg-bad)", cursor:"pointer" }}><Icono n="cerrar" /></button>}
                  </div>
                )}
                <div style={{ fontFamily:"'Sora', sans-serif", fontSize:15, fontWeight:700, color:"var(--mg-text)", textTransform:"uppercase", marginBottom:3, paddingRight:60 }}>{o.name}</div>
                <div style={{ fontSize:12, color:"var(--mg-text-4)", marginBottom:10 }}>{o.client || "Sin cliente"}</div>
                {(() => {
                  const et = etapaActual(o);
                  if (!et) return null;
                  const c = { activa: ["var(--mg-warn-soft)", "var(--mg-warn)", "En: "], bloqueada: ["var(--mg-bad-soft)", "var(--mg-bad)", "Bloqueada en: "], sigue: ["var(--mg-surface-2)", "var(--mg-text-2)", "Próxima: "], sinEmpezar: ["var(--mg-surface-2)", "var(--mg-text-4)", "Sin empezar"] }[et.tipo];
                  return <div style={{ display:"inline-block", maxWidth:"100%", marginBottom:10, padding:"3px 9px", borderRadius:6, background:c[0], color:c[1], fontSize:12, fontWeight:600, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{c[2]}{et.tipo === "sinEmpezar" ? "" : et.texto}</div>;
                })()}
                {riesgoDe(o) && (
                  <div title={riesgoDe(o).texto} style={{ marginBottom:8, fontSize:12, color:"var(--mg-bad)", fontWeight:600, lineHeight:1.4 }}>
                    <Icono n="alerta" /> Entrega en riesgo: {riesgoDe(o).texto}
                  </div>
                )}
                <div style={{ height:4, background:"var(--mg-line)", borderRadius:99, marginBottom:10 }}>
                  <div style={{ height:4, borderRadius:99, width:`${pct}%`, background:barColor }} />
                </div>
                <div style={{ display:"flex", gap:8, flexWrap:"wrap", fontSize:11, color:"var(--mg-text-4)" }}>
                  <span>{pct}% completado</span>
                  {o.due_date && <span><Icono n="calendario" /> {fmtDateAixa(o.due_date)}</span>}
                  {del && <span style={{ color:"var(--mg-bad)", fontWeight:700 }}><Icono n="alerta" /> {daysDelayedAixa(o)}d demora</span>}
                  {ac > 0 && <span style={{ color:"var(--mg-warn)" }}>▶ {ac} activa{ac>1?"s":""}</span>}
                  {bl > 0 && <span style={{ color:"var(--mg-bad)" }}><Icono n="cerrar" /> {bl} bloqueada{bl>1?"s":""}</span>}
                  {pct === 100 && <span style={{ color:"var(--mg-ok)" }}><Icono n="check" /> Completada</span>}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Obra modal */}
      {showObraModal && editingObra && (() => {
        const o = aixaObras.find(x => x.id === editingObra);
        if (!o) return null;
        const vinculada = existentes.has(o.obra_id) || !!o.tanda;
        return <ModalSimple title={vinculada ? `Editar — ${titulo(o)}` : "Editar Obra"} onClose={() => { setShowObraModal(false); setEditingObra(null); }}
          onSave={saveObra}
          fields={[
            ...(vinculada ? [] : [
              { key:"name", label:"Nombre de la obra", type:"text", required:true, initial: o.name },
              { key:"client", label:"Cliente", type:"text", initial: o.client },
            ]),
            { key:"start_date", label:"Fecha inicio", type:"date", initial: (o.start_date||"").split('T')[0] },
            ...(vinculada ? [] : [{ key:"due_date", label:"Fecha entrega", type:"date", initial: (o.due_date||"").split('T')[0] }]),
            { key:"description", label:"Descripción", type:"textarea", initial: o.description },
          ]} />;
      })()}

      {modalTanda && <ModalSimple title={modalTanda.proyecto ? `Nueva tanda — ${modalTanda.proyecto.nombre}` : "Renombrar tanda"} onClose={() => setModalTanda(null)} onSave={guardarTanda}
        fields={[{ key:"nombre", label:"Nombre de la tanda (ej: Muebles estándar, Muebles especiales)", type:"text", required:true, initial: modalTanda.tanda?.tanda || "" }]} />}
      {showElegirEntrega && <ModalElegirEntrega titulo="Vincular una entrega a Avance de Producción"
        entregas={activas.filter(e => !aixaObrasTodas.some(a => a.obra_id === e.id || (a.tanda && a.obra_id === e.proyecto_id)))}
        onClose={() => setShowElegirEntrega(false)} onElegir={agregarEntrega} />}
    </div>
  );
}

// Informe general de una obra hecho con Claude (desde Entregas): se puede regenerar, imprimir y mandar por mail
export function ModalInformeIA({ proyecto, onClose }) {
  const [resultado, setResultado] = useState(null);
  const [error, setError] = useState("");
  const [cargando, setCargando] = useState(true);

  async function generar() {
    try {
      const r = await apiFetch("/api/informe-obra", { method: "POST", body: JSON.stringify({ proyectoId: proyecto.id, accion: "generar" }) });
      setResultado(r);
    } catch (e) { setError(e.message); }
    setCargando(false);
  }
  function regenerar() { setCargando(true); setError(""); setResultado(null); generar(); }

  // Se genera al abrir
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { generar(); }, []);

  function imprimir() {
    const win = window.open("", "_blank");
    if (!win) return;
    win.document.write(`<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><title>Informe de obra – ${proyecto.nombre}</title>
      <style>body{font-family:'Segoe UI',Arial,sans-serif;color:#1E293B;max-width:860px;margin:0 auto;padding:28px}@media print{body{padding:0}}</style></head><body>
      <div style="background:#1A2B4A;color:#fff;padding:20px 24px;border-radius:10px;margin-bottom:18px"><div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;opacity:.7">Obras Grupo Aixa S.A.</div>
      <div style="font-size:22px;font-weight:800;margin-top:4px">Informe de obra — ${proyecto.nombre.replace(/</g, "&lt;")}</div>${proyecto.lugar ? `<div style="font-size:13px;opacity:.8">${proyecto.lugar.replace(/</g, "&lt;")}</div>` : ""}</div>
      ${resultado.html}</body></html>`);
    win.document.close();
    setTimeout(() => win.print(), 500);
  }

  const btn = { padding:"9px 16px", borderRadius:8, fontSize:13, fontWeight:600, fontFamily:"'Inter', sans-serif", border:"1px solid var(--mg-line)", background:"var(--mg-surface-2)", color:"var(--mg-text-2)", cursor:"pointer" };
  return (
    <div onClick={e => e.target === e.currentTarget && onClose()} className="modal-fondo" style={{ position:"fixed", inset:0, background:"rgba(15,23,42,0.6)", backdropFilter:"blur(4px)", zIndex:600, display:"flex", alignItems:"flex-start", justifyContent:"center", padding:"24px 16px", overflowY:"auto" }}>
      <CerrarConAtras onClose={() => onClose()} />
      <div className="modal-caja" style={{ background:"var(--mg-surface)", borderRadius:14, width:"100%", maxWidth:820, boxShadow:"0 24px 60px rgba(15,23,42,0.2)" }}>
        <div style={{ padding:"18px 24px", borderBottom:"1px solid var(--mg-surface-3)", display:"flex", justifyContent:"space-between", alignItems:"center", gap:12, position:"sticky", top:0, background:"var(--mg-surface)", borderRadius:"14px 14px 0 0", zIndex:1 }}>
          <div>
            <h2 style={{ fontFamily:"'Sora', sans-serif", fontSize:17, fontWeight:700, color:"var(--mg-text)", margin:0 }}><Icono n="ia" /> Informe de obra — {proyecto.nombre}</h2>
            <div style={{ fontSize:12, color:"var(--mg-text-3)", marginTop:3 }}>Hecho por Claude con todo lo cargado en las pestañas{resultado?.generado ? ` · ${resultado.generado}` : ""}</div>
          </div>
          <button onClick={onClose} style={{ background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:8, width:34, height:34, display:"flex", alignItems:"center", justifyContent:"center", cursor:"pointer", color:"var(--mg-text-3)", fontSize:16, flexShrink:0 }}><Icono n="cerrar" /></button>
        </div>
        <div style={{ padding:"20px 24px" }}>
          {cargando && <div style={{ textAlign:"center", padding:"60px 0", color:"var(--mg-text-3)", fontSize:14 }}><Icono n="ia" /> Claude está revisando la obra y armando el informe...<div style={{ fontSize:12, color:"var(--mg-text-4)", marginTop:6 }}>Puede tardar hasta un minuto.</div></div>}
          {error && <div style={{ padding:"12px 14px", background:"var(--mg-bad-soft)", border:"1px solid var(--mg-bad-line)", borderRadius:8, color:"var(--mg-bad)", fontSize:13 }}>{error}</div>}
          {/* El informe viene armado con sus colores (como el mail): se muestra siempre sobre hoja blanca, también en modo oscuro */}
          {resultado && <div className="hoja-clara" dangerouslySetInnerHTML={{ __html: resultado.html }} />}
          <div style={{ display:"flex", gap:8, justifyContent:"flex-end", flexWrap:"wrap", marginTop:20, paddingTop:16, borderTop:"1px solid var(--mg-surface-3)" }}>
            <button onClick={regenerar} disabled={cargando} style={{ ...btn, cursor: cargando ? "not-allowed" : "pointer" }}><Icono n="recargar" /> Volver a generar</button>
            <button onClick={imprimir} disabled={!resultado} style={{ ...btn, opacity: resultado ? 1 : 0.5 }}><Icono n="imprimir" /> PDF</button>
            <EnviarPorMail deshabilitado={!resultado} motivo="Esperá a que termine el informe"
              estiloBoton={{ ...btn, background:"var(--mg-ok)", border:"none", color:"var(--mg-on-ink)" }}
              enviar={para => apiFetch("/api/informe-obra", { method: "POST", body: JSON.stringify({ proyectoId: proyecto.id, accion: "enviar", informe: resultado.informe, generado: resultado.generado, para }) })} />
          </div>
        </div>
      </div>
    </div>
  );
}

// Reparto de un mueble de una tanda entre las entregas de la obra: cuántos van a cada una
function ModalReparto({ mueble, entregas, textoEntrega, guardando, onClose, onSave }) {
  const total = cantidadDe(mueble);
  const [cant, setCant] = useState(() => Object.fromEntries(entregas.map(e => [e.id, cantidadPara(mueble, e.id)])));
  const asignado = entregas.reduce((n, e) => n + (Number(cant[e.id]) || 0), 0);
  const resto = total - asignado;
  const poner = (id, v) => setCant(c => ({ ...c, [id]: Math.max(0, Math.floor(Number(v) || 0)) }));
  const btn = { width:30, height:30, borderRadius:7, border:"1px solid var(--mg-line)", background:"var(--mg-surface-2)", color:"var(--mg-text)", fontSize:16, fontWeight:700, cursor:"pointer" };
  return (
    <div onClick={e => e.target === e.currentTarget && onClose()} className="modal-fondo" style={{ position:"fixed", inset:0, background:"rgba(15,23,42,0.6)", zIndex:300, display:"flex", alignItems:"center", justifyContent:"center", padding:16 }}>
      <CerrarConAtras onClose={onClose} />
      <div className="modal-caja" style={{ background:"var(--mg-surface)", borderRadius:14, width:"100%", maxWidth:440, padding:22, boxShadow:"0 24px 60px rgba(15,23,42,0.2)" }}>
        <h3 style={{ fontFamily:"'Sora', sans-serif", fontSize:16, fontWeight:700, color:"var(--mg-text)", margin:"0 0 4px" }}>Repartir: {mueble.nombre}</h3>
        <div style={{ fontSize:12, color:"var(--mg-text-3)", marginBottom:16 }}>Hay {total} en la tanda. Elegí cuántos van a cada entrega.</div>
        {entregas.map(e => (
          <div key={e.id} style={{ display:"flex", alignItems:"center", gap:8, padding:"8px 0", borderTop:"1px solid var(--mg-surface-3)" }}>
            <span style={{ flex:1, fontSize:13, color:"var(--mg-text)", fontWeight:500 }}>{textoEntrega(e)}</span>
            <button type="button" style={btn} onClick={() => poner(e.id, (cant[e.id] || 0) - 1)} aria-label={`Uno menos a ${e.etiqueta || "la entrega"}`}>−</button>
            <input type="number" min="0" value={cant[e.id] ?? 0} onChange={ev => poner(e.id, ev.target.value)} onFocus={ev => ev.target.select()}
              style={{ width:56, padding:"6px 4px", textAlign:"center", border:"1px solid var(--mg-line)", borderRadius:7, fontSize:14, fontWeight:700, color:"var(--mg-accent)" }} />
            <button type="button" style={btn} onClick={() => poner(e.id, (cant[e.id] || 0) + 1)} aria-label={`Uno más a ${e.etiqueta || "la entrega"}`}>+</button>
            <button type="button" onClick={() => poner(e.id, (cant[e.id] || 0) + Math.max(resto, 0))} disabled={resto <= 0} title="Sumarle todos los que quedan sin asignar"
              style={{ padding:"5px 8px", borderRadius:7, border:"1px solid var(--mg-accent-line)", background:"var(--mg-accent-soft)", color:"var(--mg-accent-strong)", fontSize:11, fontWeight:600, cursor: resto > 0 ? "pointer" : "default", opacity: resto > 0 ? 1 : 0.4 }}>Resto</button>
          </div>
        ))}
        <div style={{ marginTop:12, padding:"8px 12px", borderRadius:8, fontSize:13, fontWeight:600,
          background: resto < 0 ? "var(--mg-bad-soft)" : resto ? "var(--mg-surface-2)" : "var(--mg-ok-soft)", color: resto < 0 ? "var(--mg-bad)" : resto ? "var(--mg-text-3)" : "var(--mg-ok)" }}>
          {resto < 0 ? `Te pasaste por ${-resto}: hay ${total} en total.` : resto ? `Quedan ${resto} sin asignar.` : "Están todos asignados."}
        </div>
        <div style={{ display:"flex", gap:10, marginTop:16 }}>
          <button onClick={onClose} style={{ flex:1, padding:"10px", border:"1px solid var(--mg-line)", borderRadius:8, background:"var(--mg-surface-2)", color:"var(--mg-text-3)", cursor:"pointer", fontSize:13 }}>Cancelar</button>
          <button onClick={() => onSave(entregas.map(e => ({ entrega_id: e.id, cantidad: Number(cant[e.id]) || 0 })))} disabled={resto < 0 || guardando}
            style={{ flex:1, padding:"10px", border:"none", borderRadius:8, background: resto < 0 || guardando ? "var(--mg-text-4)" : "var(--mg-text)", color:"var(--mg-on-ink)", cursor: resto < 0 || guardando ? "not-allowed" : "pointer", fontSize:13, fontWeight:600 }}>{guardando ? "Guardando..." : "Guardar reparto"}</button>
        </div>
      </div>
    </div>
  );
}
