// Pestaña Mantenimiento planta: tareas para hacer en la planta (quién la hace, quién la supervisa)
import { useState, useEffect } from "react";
import { avisar, confirmar } from "../lib/avisos.js";
import { deleteMantenimiento, getMantenimiento, getUsuarios, insertMantenimiento, updateMantenimiento } from "../lib/datos.js";
import { formatDate, sinAcentos, uid } from "../lib/formato.js";
import { DIAS_ALERTA_MANTENIMIENTO, diasDesdeSolicitud, hoyLocal, tareaAtrasada } from "../lib/mantenimiento.js";
import { CerrarConAtras } from "../lib/atras.js";
import { Icono } from "../components/Icono.jsx";

const COLOR = "var(--mg-warn)";
const textoHace = d => d < 0 ? (d === -1 ? "mañana" : `dentro de ${-d} días`) : d === 0 ? "hoy" : d === 1 ? "hace 1 día" : `hace ${d} días`;
// "programada": tarea repetida (o cargada a futuro) que todavía no llegó a su fecha
const estadoTarea = t => !t.realizada ? (t.fecha_solicitud > hoyLocal() ? "programada" : "hacer") : t.supervisada ? "terminada" : "supervisar";

const PRIORIDADES = {
  urgente: { label: "Urgente / máquina parada", corto: "Urgente", bg: "var(--mg-bad-soft)", color: "var(--mg-bad)", borde: "var(--mg-bad-line)" },
  normal: { label: "Normal", corto: "Normal", bg: "var(--mg-surface-2)", color: "var(--mg-text-2)", borde: "var(--mg-line)" },
  mejora: { label: "Mejora (cuando se pueda)", corto: "Mejora", bg: "var(--mg-violeta-soft)", color: "var(--mg-violeta)", borde: "var(--mg-violeta-line)" },
};
const ORDEN_PRIORIDAD = { urgente: 0, normal: 1, mejora: 2 };
// Lista de ítems para tildar (ej. la herramienta de cada valija): [{ id, nombre, ok }]
const listaDe = t => Array.isArray(t?.checklist) ? t.checklist : [];
const mismosNombres = (a, b) => JSON.stringify(a.map(i => [i.id, i.nombre, i.cant || null])) === JSON.stringify(b.map(i => [i.id, i.nombre, i.cant || null]));
// Cantidad opcional de cada ítem (ej. 3 destornilladores): número entero mayor a 0, o nada
const cantDe = v => { const n = parseInt(v, 10); return n > 0 ? n : null; };
const textoItem = i => i.cant ? `${i.nombre} (${i.cant})` : i.nombre;

const FILTROS = [
  { key: "hacer", label: "Para hacer" },
  { key: "programada", label: "Programadas" },
  { key: "supervisar", label: "Por supervisar" },
  { key: "terminada", label: "Terminadas" },
  { key: "todas", label: "Todas" },
];

export function MantenimientoModule({ sesion }) {
  const [tareas, setTareas] = useState(null);
  const [error, setError] = useState(null);
  const [filtro, setFiltro] = useState("hacer");
  const [busqueda, setBusqueda] = useState("");
  const [modal, setModal] = useState(null);       // { tarea } (tarea null = nueva)
  const [supervisar, setSupervisar] = useState(null);
  const [verAviso, setVerAviso] = useState(false);
  const [nombres, setNombres] = useState([]);
  const [ocupadas, setOcupadas] = useState(() => new Set());   // ids de las tareas que se están guardando
  const marcarOcupada = (id, si) => setOcupadas(s => { const n = new Set(s); if (si) n.add(id); else n.delete(id); return n; });

  async function cargar({ conAviso = false } = {}) {
    try {
      const ls = await getMantenimiento();
      setTareas(ls || []); setError(null);
      // Avisa a la barra de pestañas para que el número rojo se actualice sin cambiar de pestaña
      window.dispatchEvent(new CustomEvent("mantenimiento-actualizado", { detail: (ls || []).filter(tareaAtrasada).length }));
      if (conAviso && (ls || []).some(t => !t.realizada)) setVerAviso(true);
    } catch (e) { setError(e.message || "Error al leer las tareas"); setTareas(t => t || []); }
  }
  useEffect(() => {
    cargar({ conAviso: true });
    getUsuarios().then(us => setNombres((us || []).map(u => u.nombre).filter(Boolean))).catch(() => {});
  }, []);

  // Nombres para sugerir en "Quién la realiza / supervisa": usuarios y los que ya se usaron
  const sectores = [...new Set((tareas || []).map(t => t.sector).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const sugeridos = [...new Set([...nombres, ...(tareas || []).flatMap(t => [t.responsable, t.supervisor])].filter(Boolean))].sort((a, b) => a.localeCompare(b));

  async function cambiar(t, cambio, { deshacer } = {}) {
    marcarOcupada(t.id, true);
    try {
      await updateMantenimiento(t.id, cambio);
      await cargar();
      if (deshacer) avisar(deshacer.texto, { tipo: "ok", deshacer: async () => {
        marcarOcupada(t.id, true);
        try { await updateMantenimiento(t.id, deshacer.volver); await cargar(); }
        catch (e) { avisar(`No se pudo deshacer: ${e.message}`, { tipo: "error" }); }
        finally { marcarOcupada(t.id, false); }
      } });
      return true;
    } catch (e) { avisar(`No se pudo guardar: ${e.message}`, { tipo: "error" }); return false; }
    finally { marcarOcupada(t.id, false); }
  }

  // Tarea que se repite: al hacerla, se programa la siguiente para dentro de N días (si no estaba ya programada)
  async function programarSiguiente(t) {
    if (!t.repetir_cada_dias || (tareas || []).some(x => x.anterior_id === t.id)) return null;
    const d = new Date(); d.setDate(d.getDate() + Number(t.repetir_cada_dias));
    const fecha = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const nueva = { id: uid(), tarea: t.tarea, detalle: t.detalle, responsable: t.responsable, supervisor: t.supervisor, prioridad: t.prioridad || "normal", sector: t.sector,
      repetir_cada_dias: t.repetir_cada_dias, anterior_id: t.id, fecha_solicitud: fecha, solicitado_por: "Repetición automática", realizada: false, supervisada: false };
    // La lista de ítems pasa a la próxima, sin tildar
    if (listaDe(t).length) nueva.checklist = listaDe(t).map(i => ({ id: i.id, nombre: i.nombre, cant: i.cant || null, ok: false }));
    await insertMantenimiento(nueva);
    return nueva;
  }

  async function tildar(t) {
    if (!t.realizada) {
      marcarOcupada(t.id, true);
      try {
        await updateMantenimiento(t.id, { realizada: true, realizada_en: hoyLocal() });
        let siguiente = null;
        try { siguiente = await programarSiguiente(t); }
        catch (e) { avisar(`Se marcó como hecha, pero no se pudo programar la próxima: ${e.message}`, { tipo: "error" }); }
        await cargar();
        avisar(`"${t.tarea}" marcada como hecha.${siguiente ? ` La próxima quedó programada para el ${formatDate(siguiente.fecha_solicitud)}.` : ""}`, { tipo: "ok", deshacer: async () => {
          marcarOcupada(t.id, true);
          try {
            await updateMantenimiento(t.id, { realizada: false, realizada_en: null, supervisada: false, supervisada_en: null, supervisada_por: null });
            if (siguiente) await deleteMantenimiento(siguiente.id);
            await cargar();
          } catch (e) { avisar(`No se pudo deshacer: ${e.message}`, { tipo: "error" }); }
          finally { marcarOcupada(t.id, false); }
        } });
      } catch (e) { avisar(`No se pudo guardar: ${e.message}`, { tipo: "error" }); }
      finally { marcarOcupada(t.id, false); }
      return;
    }
    if (!await confirmar(`¿Marcar "${t.tarea}" como NO hecha?${t.supervisada ? "\nTambién se le saca la supervisión." : ""}`, { boton: "Desmarcar", peligro: false })) return;
    cambiar(t, { realizada: false, realizada_en: null, supervisada: false, supervisada_en: null, supervisada_por: null });
  }

  async function eliminar(t) {
    if (!await confirmar(`¿Eliminar la tarea "${t.tarea}"?\nNo se puede deshacer.`)) return;
    try { await deleteMantenimiento(t.id); await cargar(); avisar("Tarea eliminada.", { tipo: "ok" }); }
    catch (e) { avisar(`No se pudo eliminar: ${e.message}`, { tipo: "error" }); }
  }

  // Tildar / destildar un ítem de la lista (se ve al instante y se guarda atrás)
  async function tildarItem(t, itemId) {
    const lista = listaDe(t).map(i => i.id === itemId ? { ...i, ok: !i.ok } : i);
    setTareas(ts => ts.map(x => x.id === t.id ? { ...x, checklist: lista } : x));
    try { await updateMantenimiento(t.id, { checklist: lista }); }
    catch (e) { avisar(`No se pudo guardar: ${e.message}`, { tipo: "error" }); cargar(); }
  }

  async function guardarTarea(form) {
    const orig = modal.tarea;
    const lista = form.checklist.map(i => ({ id: i.id, nombre: i.nombre.trim(), cant: cantDe(i.cant), ok: !!i.ok })).filter(i => i.nombre);
    const datos = {
      tarea: form.tarea.trim(), detalle: form.detalle.trim() || null, responsable: form.responsable.trim() || null, supervisor: form.supervisor.trim() || null,
      prioridad: form.prioridad || "normal", sector: form.sector.trim() || null,
      repetir_cada_dias: form.repetir && Number(form.repetir_cada_dias) > 0 ? Number(form.repetir_cada_dias) : null,
      // Si se borra la fecha, se mantiene la que tenía (no se reinicia la antigüedad de la tarea)
      fecha_solicitud: form.fecha_solicitud || orig?.fecha_solicitud || hoyLocal(),
    };
    try {
      if (orig) {
        if (orig.realizada) datos.realizada_en = form.realizada_en || orig.realizada_en;
        if (orig.supervisada) datos.supervisada_en = form.supervisada_en || orig.supervisada_en;
        // Solo se guarda lo que se cambió en el formulario, para no pisar lo que otro haya guardado mientras tanto
        const cambio = Object.fromEntries(Object.entries(datos).filter(([k, v]) => (v ?? null) !== (orig[k] ?? null)));
        const cambioLista = !mismosNombres(lista, listaDe(orig));
        if (cambioLista) cambio.checklist = lista;
        if (Object.keys(cambio).length) await updateMantenimiento(orig.id, cambio);
        // Si ya está programada la próxima repetición, también se le actualiza la lista (lo tildado se mantiene)
        const proxima = cambioLista && (tareas || []).find(x => x.anterior_id === orig.id && !x.realizada);
        if (proxima) {
          const okDe = new Map(listaDe(proxima).map(i => [i.id, i.ok]));
          await updateMantenimiento(proxima.id, { checklist: lista.map(i => ({ ...i, ok: !!okDe.get(i.id) })) });
        }
      } else {
        await insertMantenimiento({ id: uid(), ...datos, ...(lista.length ? { checklist: lista } : {}), solicitado_por: sesion.nombre, realizada: false, supervisada: false });
      }
      await cargar();
      setModal(null);
    } catch (e) { avisar(`No se pudo guardar: ${e.message}`, { tipo: "error" }); }
  }

  if (tareas === null) return <div style={{ padding:60, textAlign:"center", color:"var(--mg-text-4)", fontSize:13 }}>Cargando tareas...</div>;

  const pendientes = tareas.filter(t => estadoTarea(t) === "hacer");
  const programadas = tareas.filter(t => estadoTarea(t) === "programada");
  const atrasadas = pendientes.filter(tareaAtrasada);
  const porSupervisar = tareas.filter(t => t.realizada && !t.supervisada);
  const terminadas = tareas.filter(t => t.realizada && t.supervisada);
  const q = sinAcentos(busqueda.trim());
  const visibles = tareas
    .filter(t => filtro === "todas" || (filtro === "atrasadas" ? tareaAtrasada(t) : estadoTarea(t) === filtro))
    .filter(t => !q || [t.tarea, t.detalle, t.responsable, t.supervisor, t.supervisada_por, t.solicitado_por, t.sector, ...listaDe(t).map(i => i.nombre)].some(x => sinAcentos(x).includes(q)))
    .sort((a, b) => {
      // Lo que falta hacer: primero lo urgente, y de lo más viejo a lo más nuevo; lo programado, por fecha; lo hecho, lo último arriba
      const grupo = t => ({ hacer: 0, programada: 1 }[estadoTarea(t)] ?? 2);
      const ea = grupo(a), eb = grupo(b);
      if (ea !== eb) return ea - eb;
      if (ea === 0) return (ORDEN_PRIORIDAD[a.prioridad] ?? 1) - (ORDEN_PRIORIDAD[b.prioridad] ?? 1) || (a.fecha_solicitud || "").localeCompare(b.fecha_solicitud || "");
      if (ea === 1) return (a.fecha_solicitud || "").localeCompare(b.fecha_solicitud || "");
      return (b.realizada_en || "").localeCompare(a.realizada_en || "");
    });

  return (
    <div>
      {/* NÚMEROS */}
      <div className="grid-numeros" style={{ display:"grid", gridTemplateColumns:"repeat(4,1fr)", gap:14, marginBottom:28 }}>
        {[
          { num: pendientes.length, label: "Para hacer", color: "var(--mg-text)", border: "var(--mg-line)", f: "hacer" },
          { num: atrasadas.length, label: `Atrasadas (+${DIAS_ALERTA_MANTENIMIENTO} días)`, color: "var(--mg-bad)", border: atrasadas.length ? "var(--mg-bad-line)" : "var(--mg-line)", f: "atrasadas" },
          { num: porSupervisar.length, label: "Hechas, falta supervisar", color: "var(--mg-warn)", border: "var(--mg-line)", f: "supervisar" },
          { num: terminadas.length, label: "Terminadas y supervisadas", color: "var(--mg-ok)", border: "var(--mg-line)", f: "terminada" },
        ].map((s, i) => (
          <button key={i} onClick={() => setFiltro(s.f)} title="Ver estas tareas"
            style={{ background:"var(--mg-surface)", border:`1px solid ${s.border}`, borderRadius:12, padding:"20px 20px 18px", textAlign:"left", cursor:"pointer", fontFamily:"'Inter', sans-serif" }}>
            <div style={{ fontFamily:"'Sora', sans-serif", fontSize:32, fontWeight:800, color:s.color, lineHeight:1 }}>{s.num}</div>
            <div style={{ fontSize:12, color:"var(--mg-text-3)", fontWeight:500, marginTop:6 }}>{s.label}</div>
          </button>
        ))}
      </div>

      {/* TÍTULO + FILTROS */}
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:12, flexWrap:"wrap", gap:12 }}>
        <div style={{ display:"flex", alignItems:"center", gap:10, flexWrap:"wrap" }}>
          <h2 style={{ fontFamily:"'Sora', sans-serif", fontSize:18, fontWeight:700, color:"var(--mg-text)", margin:0 }}>Mantenimiento de planta</h2>
          {pendientes.length > 0 && (
            <button onClick={() => setVerAviso(true)} style={{ padding:"6px 12px", background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:8, color:"var(--mg-text-2)", fontSize:12, fontWeight:600, cursor:"pointer" }}>
              <Icono n="lista" /> Ver lo pendiente
            </button>
          )}
        </div>
        <div className="barra-filtros" style={{ display:"flex", gap:4, background:"var(--mg-surface)", border:"1px solid var(--mg-line)", borderRadius:10, padding:4 }}>
          {FILTROS.filter(f => f.key !== "programada" || programadas.length || filtro === "programada").map(f => (
            <button key={f.key} onClick={() => setFiltro(f.key)} className="filter-btn"
              style={{ padding:"6px 14px", borderRadius:7, border:"none", background: filtro === f.key ? COLOR : "transparent", color: filtro === f.key ? "var(--mg-on-ink)" : "var(--mg-text-3)", fontFamily:"'Inter', sans-serif", fontSize:12, fontWeight: filtro === f.key ? 600 : 400, cursor:"pointer" }}>
              {f.label}{f.key === "programada" ? ` (${programadas.length})` : ""}
            </button>
          ))}
        </div>
      </div>
      <div style={{ display:"flex", gap:10, marginBottom:20, flexWrap:"wrap", alignItems:"center" }}>
        <div style={{ position:"relative", flex:"1 1 200px", maxWidth:320 }}>
          <input value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Buscar tarea o persona..."
            style={{ width:"100%", padding:"9px 32px 9px 12px", background:"var(--mg-surface)", border:"1px solid var(--mg-line)", borderRadius:8, color:"var(--mg-text)", fontFamily:"'Inter', sans-serif", fontSize:13, outline:"none", boxSizing:"border-box" }} />
          {busqueda && <button onClick={() => setBusqueda("")} aria-label="Borrar búsqueda" style={{ position:"absolute", right:8, top:"50%", transform:"translateY(-50%)", background:"none", border:"none", color:"var(--mg-text-4)", cursor:"pointer", fontSize:14, padding:2 }}><Icono n="cerrar" /></button>}
        </div>
        <span style={{ fontSize:12, color:"var(--mg-text-4)" }}>{visibles.length} tarea{visibles.length !== 1 ? "s" : ""}</span>
        {filtro === "atrasadas" && (
          <button onClick={() => setFiltro("hacer")} title="Ver todas las tareas para hacer"
            style={{ padding:"4px 10px", borderRadius:99, background:"var(--mg-bad-soft)", border:"1px solid var(--mg-bad-line)", color:"var(--mg-bad)", fontSize:12, fontWeight:600, cursor:"pointer" }}>
            Solo atrasadas <Icono n="cerrar" />
          </button>
        )}
      </div>

      {error && <div style={{ marginBottom:16, padding:"10px 14px", borderRadius:8, background:"var(--mg-bad-soft)", border:"1px solid var(--mg-bad-line)", color:"var(--mg-bad)", fontSize:13 }}>No se pudieron leer las tareas: {error}</div>}

      {/* LISTA */}
      {visibles.length === 0 ? (
        <div style={{ textAlign:"center", padding:"70px 20px", background:"var(--mg-surface)", borderRadius:16, border:"1px solid var(--mg-line)" }}>
          <div style={{ marginBottom:10, color: (filtro === "hacer" || filtro === "atrasadas") && !q ? "var(--mg-ok)" : "var(--mg-line-strong)" }}><Icono n={(filtro === "hacer" || filtro === "atrasadas") && !q ? "checkCirculo" : "llave"} tam={34} grosor={1.6} /></div>
          <div style={{ fontSize:13, color:"var(--mg-text-4)" }}>{q ? "Ninguna tarea coincide con la búsqueda" : filtro === "hacer" ? "No hay tareas pendientes" : filtro === "atrasadas" ? "No hay tareas atrasadas" : "No hay tareas acá"}</div>
          {!tareas.length && <div style={{ fontSize:12, color:"var(--mg-text-4)", marginTop:6 }}>Cargá la primera con "+ Nueva tarea".</div>}
        </div>
      ) : (
        <div className="grid-tarjetas" style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill, minmax(320px, 1fr))", gap:14, alignItems:"start" }}>
          {visibles.map(t => <TarjetaTarea key={t.id} t={t} ocupado={ocupadas.has(t.id)}
            onTildar={() => tildar(t)} onTildarItem={id => tildarItem(t, id)} onEditar={() => setModal({ tarea: t })} onSupervisar={() => setSupervisar(t)} onEliminar={() => eliminar(t)} />)}
        </div>
      )}

      <button onClick={() => setModal({ tarea: null })} className="boton-flotante"
        style={{ position:"fixed", bottom:28, right:24, height:48, padding:"0 22px", borderRadius:12, background:COLOR, border:"none", fontSize:13, fontWeight:600, color:"var(--mg-on-ink)", boxShadow:"0 4px 20px rgba(180,83,9,0.35)", cursor:"pointer", zIndex:200, fontFamily:"'Inter', sans-serif" }}>
        + Nueva tarea
      </button>

      {modal && <ModalTarea tarea={modal.tarea} sugeridos={sugeridos} sectores={sectores} onClose={() => setModal(null)} onSave={guardarTarea} />}
      {supervisar && <ModalSupervisar tarea={supervisar} sugeridos={sugeridos} sesion={sesion} onClose={() => setSupervisar(null)}
        onSave={async (nombre, fecha) => { if (await cambiar(supervisar, { supervisada: true, supervisada_en: fecha, supervisada_por: nombre })) setSupervisar(null); }} />}
      {verAviso && <AvisoPendientes pendientes={pendientes} onClose={() => setVerAviso(false)} onVer={() => { setFiltro("hacer"); setBusqueda(""); setVerAviso(false); }} />}
    </div>
  );
}

// ─── TARJETA ──────────────────────────────────────────────────────────────────
function TarjetaTarea({ t, ocupado, onTildar, onTildarItem, onEditar, onSupervisar, onEliminar }) {
  const lista = listaDe(t);
  const estan = lista.filter(i => i.ok).length;
  const atrasada = tareaAtrasada(t);
  const dias = diasDesdeSolicitud(t);
  const est = estadoTarea(t);
  const borde = atrasada ? "var(--mg-bad)" : est === "hacer" && t.prioridad === "urgente" ? "var(--mg-bad-line)" : est === "supervisar" ? "var(--mg-warn-line)" : est === "terminada" ? "var(--mg-ok-line)" : "var(--mg-line)";
  const btn = { padding:"7px 12px", background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:7, color:"var(--mg-text-2)", fontSize:12, fontWeight:500, cursor:"pointer", fontFamily:"'Inter', sans-serif" };
  return (
    <div style={{ background: atrasada ? "var(--mg-bad-soft)" : "var(--mg-surface)", border:`${atrasada ? 2 : 1}px solid ${borde}`, borderRadius:14, overflow:"hidden", boxShadow: atrasada ? "0 0 0 3px rgba(220,38,38,0.10)" : "0 1px 4px rgba(26,43,74,0.05)", opacity: ocupado ? 0.6 : 1 }}>
      {atrasada && <div style={{ background:"var(--mg-bad)", color:"var(--mg-on-ink)", fontSize:12, fontWeight:700, padding:"5px 14px" }}><Icono n="alerta" /> {dias} días sin hacer</div>}
      <div style={{ padding:"14px 14px 12px", display:"flex", gap:12 }}>
        <button onClick={onTildar} disabled={ocupado} aria-label={t.realizada ? "Marcar como no hecha" : "Marcar como hecha"} title={t.realizada ? "Hecha (tocá para desmarcar)" : "Marcar como hecha"}
          style={{ flexShrink:0, width:34, height:34, borderRadius:8, border:`2.5px solid ${t.realizada ? "var(--mg-ok)" : atrasada ? "var(--mg-bad)" : "var(--mg-text-4)"}`, background: t.realizada ? "var(--mg-ok)" : "var(--mg-surface)", color:"var(--mg-on-ink)", fontSize:20, fontWeight:900, lineHeight:1, cursor: ocupado ? "wait" : "pointer", display:"flex", alignItems:"center", justifyContent:"center", padding:0 }}>
          {t.realizada ? <Icono n="check" tam={20} grosor={3} /> : ""}
        </button>
        <div style={{ flex:1, minWidth:0 }}>
          {(t.prioridad && t.prioridad !== "normal" || t.sector || t.repetir_cada_dias || est === "programada") && (
            <div style={{ display:"flex", flexWrap:"wrap", gap:5, marginBottom:6 }}>
              {t.prioridad && t.prioridad !== "normal" && PRIORIDADES[t.prioridad] && (
                <span style={{ padding:"2px 8px", borderRadius:6, fontSize:11, fontWeight:700, background:PRIORIDADES[t.prioridad].bg, color:PRIORIDADES[t.prioridad].color, border:`1px solid ${PRIORIDADES[t.prioridad].borde}` }}>{PRIORIDADES[t.prioridad].corto}</span>
              )}
              {t.sector && <span style={{ padding:"2px 8px", borderRadius:6, fontSize:11, fontWeight:600, background:"var(--mg-surface-3)", color:"var(--mg-text-2)" }}><Icono n="ajustes" /> {t.sector}</span>}
              {t.repetir_cada_dias && <span title="Al hacerla, se programa la siguiente sola" style={{ padding:"2px 8px", borderRadius:6, fontSize:11, fontWeight:600, background:"var(--mg-accent-soft)", color:"var(--mg-accent-strong)" }}><Icono n="recargar" /> Cada {t.repetir_cada_dias} días</span>}
              {est === "programada" && <span style={{ padding:"2px 8px", borderRadius:6, fontSize:11, fontWeight:600, background:"var(--mg-surface-2)", color:"var(--mg-text-3)", border:"1px solid var(--mg-line)" }}>Programada para el {formatDate(t.fecha_solicitud)}</span>}
            </div>
          )}
          <div style={{ fontFamily:"'Sora', sans-serif", fontSize:15, fontWeight:700, color:"var(--mg-text)", lineHeight:1.35, textDecoration: t.realizada ? "line-through" : "none", textDecorationColor:"var(--mg-text-4)", wordBreak:"break-word" }}>{t.tarea}</div>
          {t.detalle && <div style={{ fontSize:13, color:"var(--mg-text-2)", marginTop:4, lineHeight:1.45, whiteSpace:"pre-wrap", wordBreak:"break-word" }}>{t.detalle}</div>}
          <div style={{ display:"flex", flexDirection:"column", gap:4, marginTop:10, fontSize:12, color:"var(--mg-text-3)" }}>
            <span><Icono n="calendario" /> Solicitada el <b style={{ color:"var(--mg-text)" }}>{formatDate(t.fecha_solicitud)}</b>{!t.realizada && <> ({textoHace(dias)})</>}{t.solicitado_por ? ` por ${t.solicitado_por}` : ""}</span>
            <span><Icono n="casco" /> Realiza: <b style={{ color: t.responsable ? "var(--mg-text)" : "var(--mg-text-4)", fontWeight: t.responsable ? 600 : 400 }}>{t.responsable || "sin asignar"}</b></span>
            <span><Icono n="supervisar" /> Supervisa: <b style={{ color: t.supervisor ? "var(--mg-text)" : "var(--mg-text-4)", fontWeight: t.supervisor ? 600 : 400 }}>{t.supervisor || "sin asignar"}</b></span>
          </div>
          {lista.length > 0 && (
            <div style={{ marginTop:10, border:"1px solid var(--mg-line)", borderRadius:8, background:"var(--mg-surface-2)", padding:"8px 10px" }}>
              <div style={{ display:"flex", justifyContent:"space-between", gap:8, fontSize:12, fontWeight:600, color:"var(--mg-text-2)", marginBottom:4 }}>
                <span><Icono n="lista" /> Tildá lo que está</span>
                <span style={{ color: estan === lista.length ? "var(--mg-ok)" : "var(--mg-text-3)" }}>{estan} de {lista.length} están</span>
              </div>
              {lista.map(i => (
                <label key={i.id} style={{ display:"flex", alignItems:"center", gap:8, padding:"5px 0", fontSize:13, color:"var(--mg-text)", cursor:"pointer", borderTop:"1px solid var(--mg-line)" }}>
                  <input type="checkbox" checked={!!i.ok} onChange={() => onTildarItem(i.id)} style={{ width:18, height:18, flexShrink:0, accentColor:"var(--mg-ok)", cursor:"pointer" }} />
                  {i.cant && <b style={{ flexShrink:0, minWidth:28, fontVariantNumeric:"tabular-nums", color:"var(--mg-text-2)" }}>{i.cant} ×</b>}
                  <span style={{ flex:1, wordBreak:"break-word" }}>{i.nombre}</span>
                  {!i.ok && t.realizada && <span style={{ fontSize:11, fontWeight:700, color:"var(--mg-bad)" }}>Falta</span>}
                </label>
              ))}
            </div>
          )}
          {t.realizada && (
            <div style={{ display:"flex", flexWrap:"wrap", gap:6, marginTop:10 }}>
              <span style={{ padding:"3px 9px", borderRadius:6, background:"var(--mg-ok-soft)", color:"var(--mg-ok)", border:"1px solid var(--mg-ok-line)", fontSize:12, fontWeight:600 }}><Icono n="checkCirculo" /> Hecha el {formatDate(t.realizada_en)}</span>
              {t.supervisada
                ? <span style={{ padding:"3px 9px", borderRadius:6, background:"var(--mg-ok-soft)", color:"var(--mg-ok-strong)", border:"1px solid var(--mg-ok-line)", fontSize:12, fontWeight:600 }}><Icono n="supervisar" /> Supervisada el {formatDate(t.supervisada_en)}{t.supervisada_por ? ` por ${t.supervisada_por}` : ""}</span>
                : <span style={{ padding:"3px 9px", borderRadius:6, background:"var(--mg-warn-soft)", color:"var(--mg-warn)", border:"1px solid var(--mg-warn-line)", fontSize:12, fontWeight:600 }}>Falta supervisar</span>}
            </div>
          )}
        </div>
      </div>
      <div style={{ display:"flex", gap:6, padding:"0 14px 12px", flexWrap:"wrap" }}>
        {t.realizada && !t.supervisada && <button onClick={onSupervisar} disabled={ocupado} style={{ ...btn, background:"var(--mg-ok-soft)", border:"1px solid var(--mg-ok-line)", color:"var(--mg-ok-strong)", fontWeight:600 }}><Icono n="supervisar" /> Marcar supervisada</button>}
        <button onClick={onEditar} disabled={ocupado} style={btn}><Icono n="editar" /> Editar</button>
        <button onClick={onEliminar} disabled={ocupado} title="Eliminar tarea" aria-label="Eliminar tarea" style={{ ...btn, background:"var(--mg-bad-soft)", border:"1px solid var(--mg-bad-line)", color:"var(--mg-bad)", marginLeft:"auto" }}><Icono n="basura" /></button>
      </div>
    </div>
  );
}

// ─── VENTANAS ─────────────────────────────────────────────────────────────────
const inp = { width:"100%", padding:"10px 13px", background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:8, color:"var(--mg-text)", fontFamily:"'Inter', sans-serif", fontSize:13, outline:"none", boxSizing:"border-box" };
const lbl = { display:"block", fontSize:12, fontWeight:600, color:"var(--mg-text-2)", marginBottom:5 };
function Ventana({ titulo, onClose, children, ancho = 480 }) {
  return (
    <div onClick={e => e.target === e.currentTarget && onClose()} className="modal-fondo" style={{ position:"fixed", inset:0, background:"rgba(15,23,42,0.6)", zIndex:500, display:"flex", alignItems:"center", justifyContent:"center", padding:16 }}>
      <CerrarConAtras onClose={() => onClose()} />
      <div className="modal-caja" role="dialog" aria-label={titulo} style={{ background:"var(--mg-surface)", borderRadius:14, width:"100%", maxWidth:ancho, maxHeight:"calc(100dvh - 32px)", display:"flex", flexDirection:"column", boxShadow:"0 24px 60px rgba(15,23,42,0.2)" }}>
        <div style={{ padding:"18px 20px", borderBottom:"1px solid var(--mg-surface-3)", display:"flex", justifyContent:"space-between", alignItems:"center", gap:12, flexShrink:0 }}>
          <h2 style={{ fontFamily:"'Sora', sans-serif", fontSize:17, fontWeight:700, color:"var(--mg-text)", margin:0 }}>{titulo}</h2>
          <button onClick={onClose} aria-label="Cerrar" style={{ background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:8, width:34, height:34, flexShrink:0, cursor:"pointer", color:"var(--mg-text-3)", fontSize:16 }}><Icono n="cerrar" /></button>
        </div>
        <div style={{ padding:"18px 20px", overflowY:"auto" }}>{children}</div>
      </div>
    </div>
  );
}
function Botones({ onClose, onSave, guardando, texto = "Guardar" }) {
  return (
    <div style={{ display:"flex", gap:10, marginTop:20 }}>
      <button onClick={onClose} style={{ flex:1, padding:"11px", border:"1px solid var(--mg-line)", borderRadius:8, background:"var(--mg-surface-2)", color:"var(--mg-text-3)", cursor:"pointer", fontSize:13 }}>Cancelar</button>
      <button onClick={onSave} disabled={guardando} style={{ flex:1, padding:"11px", border:"none", borderRadius:8, background: guardando ? "var(--mg-text-4)" : COLOR, color:"var(--mg-on-ink)", cursor: guardando ? "not-allowed" : "pointer", fontSize:13, fontWeight:600 }}>{guardando ? "Guardando..." : texto}</button>
    </div>
  );
}

function ModalTarea({ tarea, sugeridos, sectores = [], onClose, onSave }) {
  const [form, setForm] = useState({
    tarea: tarea?.tarea || "", detalle: tarea?.detalle || "", responsable: tarea?.responsable || "", supervisor: tarea?.supervisor || "",
    prioridad: tarea?.prioridad || "normal", sector: tarea?.sector || "",
    repetir: !!tarea?.repetir_cada_dias, repetir_cada_dias: tarea?.repetir_cada_dias || 30,
    checklist: listaDe(tarea),
    fecha_solicitud: tarea?.fecha_solicitud || hoyLocal(), realizada_en: tarea?.realizada_en || "", supervisada_en: tarea?.supervisada_en || "",
  });
  const [guardando, setGuardando] = useState(false);
  const [nuevoItem, setNuevoItem] = useState("");
  const [nuevaCant, setNuevaCant] = useState("");
  const set = k => e => setForm(f => ({ ...f, [k]: e.target.value }));
  function agregarItem() {
    const nombre = nuevoItem.trim();
    if (!nombre) return;
    setForm(f => ({ ...f, checklist: [...f.checklist, { id: uid(), nombre, cant: cantDe(nuevaCant), ok: false }] }));
    setNuevoItem(""); setNuevaCant("");
  }
  const setItem = (id, cambio) => setForm(f => ({ ...f, checklist: f.checklist.map(i => i.id === id ? { ...i, ...cambio } : i) }));
  const quitarItem = id => setForm(f => ({ ...f, checklist: f.checklist.filter(i => i.id !== id) }));
  async function guardar() {
    if (!form.tarea.trim()) { avisar("Escribí qué hay que hacer.", { tipo: "aviso" }); return; }
    // Lo que quedó escrito sin tocar "Agregar" también entra
    const datos = nuevoItem.trim() ? { ...form, checklist: [...form.checklist, { id: uid(), nombre: nuevoItem.trim(), cant: cantDe(nuevaCant), ok: false }] } : form;
    setGuardando(true); await onSave(datos); setGuardando(false);
  }
  return (
    <Ventana titulo={tarea ? "Editar tarea" : "Nueva tarea de mantenimiento"} onClose={onClose}>
      <datalist id="mant-nombres">{sugeridos.map(n => <option key={n} value={n} />)}</datalist>
      <div style={{ marginBottom:14 }}>
        <label style={lbl}>¿Qué hay que hacer? *</label>
        <input value={form.tarea} onChange={set("tarea")} placeholder='Ej: "Limpiar las canaletas"' autoFocus style={inp} />
      </div>
      <div style={{ marginBottom:14 }}>
        <label style={lbl}>Detalle (opcional)</label>
        <textarea value={form.detalle} onChange={set("detalle")} rows={3} placeholder="Dónde, con qué, cualquier aclaración..." style={{ ...inp, resize:"vertical" }} />
      </div>
      <div className="grid-form" style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12, marginBottom:14 }}>
        <div><label style={lbl}>Prioridad</label>
          <select value={form.prioridad} onChange={set("prioridad")} style={inp}>
            {Object.entries(PRIORIDADES).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}
          </select>
        </div>
        <div><label style={lbl}><Icono n="ajustes" /> Máquina o sector</label>
          <datalist id="mant-sectores">{sectores.map(n => <option key={n} value={n} />)}</datalist>
          <input value={form.sector} onChange={set("sector")} list="mant-sectores" placeholder="Ej: Cabina de lustre" style={inp} />
        </div>
      </div>
      <div className="grid-form" style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12, marginBottom:14 }}>
        <div><label style={lbl}><Icono n="casco" /> Quién la realiza</label><input value={form.responsable} onChange={set("responsable")} list="mant-nombres" placeholder="Nombre" style={inp} /></div>
        <div><label style={lbl}><Icono n="supervisar" /> Quién la supervisa</label><input value={form.supervisor} onChange={set("supervisor")} list="mant-nombres" placeholder="Nombre" style={inp} /></div>
      </div>
      <div className="grid-form" style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
        <div><label style={lbl}><Icono n="calendario" /> Fecha de solicitud</label><input type="date" value={form.fecha_solicitud} onChange={set("fecha_solicitud")} style={inp} /></div>
        {tarea?.realizada && <div><label style={lbl}><Icono n="checkCirculo" /> Hecha el</label><input type="date" value={form.realizada_en} onChange={set("realizada_en")} style={inp} /></div>}
        {tarea?.supervisada && <div><label style={lbl}><Icono n="supervisar" /> Supervisada el</label><input type="date" value={form.supervisada_en} onChange={set("supervisada_en")} style={inp} /></div>}
      </div>
      <div style={{ marginTop:14, padding:"10px 12px", background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:8 }}>
        <label style={{ display:"flex", alignItems:"center", gap:8, fontSize:13, color:"var(--mg-text)", fontWeight:600, cursor:"pointer" }}>
          <input type="checkbox" checked={form.repetir} onChange={e => setForm(f => ({ ...f, repetir: e.target.checked }))} style={{ width:16, height:16, accentColor:COLOR }} />
          <Icono n="recargar" /> Se repite (mantenimiento preventivo)
        </label>
        {form.repetir && (
          <div style={{ display:"flex", alignItems:"center", gap:8, marginTop:8, fontSize:13, color:"var(--mg-text-2)", flexWrap:"wrap" }}>
            Cada <input type="number" min="1" value={form.repetir_cada_dias} onChange={set("repetir_cada_dias")} style={{ ...inp, width:80 }} /> días.
            <span style={{ fontSize:12, color:"var(--mg-text-4)" }}>Al marcarla como hecha, se programa la siguiente sola.</span>
          </div>
        )}
      </div>
      <div style={{ marginTop:14, padding:"10px 12px", background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:8 }}>
        <div style={{ fontSize:13, color:"var(--mg-text)", fontWeight:600 }}><Icono n="lista" /> Lista para tildar (opcional)</div>
        <div style={{ fontSize:12, color:"var(--mg-text-4)", margin:"2px 0 8px" }}>Ej: la herramienta que tiene que haber en la valija, con la cantidad de cada una (opcional). Se tilda en la tarjeta lo que está{form.repetir ? "; la lista queda en cada repetición" : ""}.</div>
        {form.checklist.map(i => (
          <div key={i.id} style={{ display:"flex", gap:6, marginBottom:6 }}>
            <input value={i.nombre} onChange={e => setItem(i.id, { nombre: e.target.value })} style={{ ...inp, padding:"7px 10px" }} />
            <input type="number" min="1" inputMode="numeric" value={i.cant ?? ""} onChange={e => setItem(i.id, { cant: e.target.value })} placeholder="Cant." aria-label={`Cantidad de ${i.nombre}`} title="Cantidad" style={{ ...inp, padding:"7px 8px", width:70, flexShrink:0 }} />
            <button type="button" onClick={() => quitarItem(i.id)} aria-label={`Quitar ${i.nombre}`} title="Quitar" style={{ flexShrink:0, width:34, background:"var(--mg-surface)", border:"1px solid var(--mg-line)", borderRadius:7, color:"var(--mg-text-3)", cursor:"pointer" }}><Icono n="cerrar" /></button>
          </div>
        ))}
        <div style={{ display:"flex", gap:6 }}>
          <input value={nuevoItem} onChange={e => setNuevoItem(e.target.value)} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); agregarItem(); } }}
            placeholder={form.checklist.length ? "Otro ítem..." : 'Ej: "Martillo"'} style={{ ...inp, padding:"7px 10px", background:"var(--mg-surface)" }} />
          <input type="number" min="1" inputMode="numeric" value={nuevaCant} onChange={e => setNuevaCant(e.target.value)} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); agregarItem(); } }}
            placeholder="Cant." aria-label="Cantidad" title="Cantidad (opcional)" style={{ ...inp, padding:"7px 8px", width:70, flexShrink:0, background:"var(--mg-surface)" }} />
          <button type="button" onClick={agregarItem} style={{ flexShrink:0, padding:"0 12px", background:COLOR, border:"none", borderRadius:7, color:"var(--mg-on-ink)", fontSize:12, fontWeight:600, cursor:"pointer" }}><Icono n="mas" /> Agregar</button>
        </div>
      </div>
      {!tarea && <p style={{ fontSize:12, color:"var(--mg-text-4)", margin:"12px 0 0", lineHeight:1.5 }}>Si pasan más de {DIAS_ALERTA_MANTENIMIENTO} días desde la solicitud sin hacerse, la tarea se marca en rojo.</p>}
      <Botones onClose={onClose} onSave={guardar} guardando={guardando} texto={tarea ? "Guardar" : "Cargar tarea"} />
    </Ventana>
  );
}

function ModalSupervisar({ tarea, sugeridos, sesion, onClose, onSave }) {
  const [nombre, setNombre] = useState(sesion.nombre || tarea.supervisor || "");
  const [fecha, setFecha] = useState(hoyLocal());
  const [guardando, setGuardando] = useState(false);
  async function guardar() {
    if (!nombre.trim()) { avisar("Escribí quién supervisó.", { tipo: "aviso" }); return; }
    setGuardando(true); await onSave(nombre.trim(), fecha || hoyLocal()); setGuardando(false);
  }
  return (
    <Ventana titulo="Marcar como supervisada" onClose={onClose} ancho={420}>
      <p style={{ fontSize:13, color:"var(--mg-text-2)", margin:"0 0 14px", lineHeight:1.5 }}>Confirmá que <b>"{tarea.tarea}"</b> está hecha y bien hecha.</p>
      {listaDe(tarea).some(i => !i.ok) && (
        <div style={{ marginBottom:14, padding:"9px 12px", borderRadius:8, background:"var(--mg-bad-soft)", border:"1px solid var(--mg-bad-line)", color:"var(--mg-bad)", fontSize:13 }}>
          <b>Faltan:</b> {listaDe(tarea).filter(i => !i.ok).map(textoItem).join(", ")}
        </div>
      )}
      <datalist id="mant-nombres-sup">{sugeridos.map(n => <option key={n} value={n} />)}</datalist>
      <div className="grid-form" style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:12 }}>
        <div><label style={lbl}>Quién supervisó</label><input value={nombre} onChange={e => setNombre(e.target.value)} list="mant-nombres-sup" style={inp} /></div>
        <div><label style={lbl}>Fecha</label><input type="date" value={fecha} onChange={e => setFecha(e.target.value)} style={inp} /></div>
      </div>
      <Botones onClose={onClose} onSave={guardar} guardando={guardando} texto="Marcar supervisada" />
    </Ventana>
  );
}

// Se abre al entrar a la pestaña si hay tareas sin hacer (las atrasadas primero)
function AvisoPendientes({ pendientes, onClose, onVer }) {
  const lista = [...pendientes].sort((a, b) => (a.fecha_solicitud || "").localeCompare(b.fecha_solicitud || ""));
  const atrasadas = lista.filter(tareaAtrasada).length;
  return (
    <Ventana titulo={`${lista.length} tarea${lista.length !== 1 ? "s" : ""} sin realizar`} onClose={onClose} ancho={520}>
      {atrasadas > 0 && <div style={{ marginBottom:12, padding:"9px 12px", borderRadius:8, background:"var(--mg-bad-soft)", border:"1px solid var(--mg-bad-line)", color:"var(--mg-bad)", fontSize:13, fontWeight:600 }}><Icono n="alerta" /> {atrasadas} con más de {DIAS_ALERTA_MANTENIMIENTO} días sin hacer</div>}
      <div style={{ display:"flex", flexDirection:"column", gap:8 }}>
        {lista.map(t => {
          const atr = tareaAtrasada(t), d = diasDesdeSolicitud(t);
          return (
            <div key={t.id} style={{ border:`${atr ? 2 : 1}px solid ${atr ? "var(--mg-bad)" : "var(--mg-line)"}`, background: atr ? "var(--mg-bad-soft)" : "var(--mg-surface-2)", borderRadius:10, padding:"9px 12px" }}>
              <div style={{ display:"flex", justifyContent:"space-between", gap:10, alignItems:"baseline" }}>
                <div style={{ fontSize:14, fontWeight:600, color:"var(--mg-text)", wordBreak:"break-word" }}>{t.tarea}</div>
                <div style={{ fontSize:12, fontWeight:700, color: atr ? "var(--mg-bad)" : "var(--mg-text-3)", whiteSpace:"nowrap" }}>{textoHace(d)}</div>
              </div>
              <div style={{ fontSize:12, color:"var(--mg-text-3)", marginTop:2 }}><Icono n="casco" /> {t.responsable || "sin asignar"} · solicitada el {formatDate(t.fecha_solicitud)}</div>
            </div>
          );
        })}
      </div>
      <div style={{ display:"flex", gap:10, marginTop:18 }}>
        <button onClick={onClose} style={{ flex:1, padding:"11px", border:"1px solid var(--mg-line)", borderRadius:8, background:"var(--mg-surface-2)", color:"var(--mg-text-3)", cursor:"pointer", fontSize:13 }}>Cerrar</button>
        <button onClick={onVer} autoFocus style={{ flex:1, padding:"11px", border:"none", borderRadius:8, background:COLOR, color:"var(--mg-on-ink)", cursor:"pointer", fontSize:13, fontWeight:600 }}>Ver tareas para hacer</button>
      </div>
    </Ventana>
  );
}
