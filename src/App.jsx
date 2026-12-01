import { useState, useEffect, useRef } from "react";
import { Avisos } from "./components/Avisos.jsx";
import { EscanerTaller } from "./components/EscanerTaller.jsx";
import { Icono } from "./components/Icono.jsx";
import { Login } from "./components/Login.jsx";
import { cerrarSesion, getMantenimientoPendientes, getMateriales, getProduccionResumen, getObras, getProyectos, getSesion, patchEntregas, sincronizarPanol, supabase, upsertProyecto, vinculoEntregas } from "./lib/datos.js";
import { LOGO_AIXA, diasRestantes, uid } from "./lib/formato.js";
import { EMAIL_HISTORIAL } from "./lib/historial.js";
import { DIAS_ALERTA_MANTENIMIENTO, puedeVerMantenimiento, tareaAtrasada } from "./lib/mantenimiento.js";
import { alertasMateriales } from "./lib/materiales.js";
import { riesgosDeEntregas } from "./lib/riesgo.js";
import { RUTAS_PESTANAS, navegar, useRuta } from "./lib/rutas.js";
import { ObrasAceptadasModule } from "./modulos/Aceptadas.jsx";
import { ConfigWhatsApp, GestionUsuarios } from "./modulos/Administracion.jsx";
import { AvanceObraModule } from "./modulos/AvanceObra.jsx";
import { EntregasModule } from "./modulos/Entregas.jsx";
import { HistorialModule } from "./modulos/Historial.jsx";
import { MantenimientoModule } from "./modulos/Mantenimiento.jsx";
import { MaterialesModule } from "./modulos/Materiales.jsx";
import { AvanceModule } from "./modulos/Produccion.jsx";

// ═══════════════════════════════════════════════════════════════════════════════
export default function App() {
  return <><Aplicacion /><Avisos /></>;
}

function Aplicacion() {
  const [sesion, setSesion] = useState(null);
  const [obras, setObras] = useState([]); // entregas (incluidas las archivadas)
  const [proyectos, setProyectos] = useState([]); // obras que agrupan entregas
  const [cargando, setCargando] = useState(true);
  const ruta = useRuta();
  const [showUsuarios, setShowUsuarios] = useState(false);
  const [showWA, setShowWA] = useState(false);
  const [abrirProduccion, setAbrirProduccion] = useState(null);   // obra a abrir en Producción (pistola del taller)

  async function recargarObras() {
    try {
      let [ob, pr] = await Promise.all([getObras(), getProyectos()]);
      ob = ob || []; pr = pr || [];
      // Entregas sin obra (por ejemplo, cargadas antes de este cambio): se les crea su obra
      const sueltas = ob.filter(o => !o.proyecto_id || !pr.some(p => p.id === o.proyecto_id));
      if (sueltas.length) {
        for (const o of sueltas) {
          const p = { id: uid(), nombre: o.nombre, lugar: o.lugar || "", creado_por: o.creado_por || null, creado_en: o.creado_en || new Date().toISOString(), archivada: !!o.archivada };
          await upsertProyecto(p);
          await patchEntregas(`id=eq.${o.id}`, { proyecto_id: p.id });
        }
        [ob, pr] = await Promise.all([getObras(), getProyectos()]);
      }
      setObras(ob || []); setProyectos(pr || []);
    } catch (e) { console.error("Error cargando obras:", e); }
  }

  useEffect(() => {
    (async () => {
      try {
        const s = await getSesion();
        if (s) { setSesion(s); await recargarObras(); }
      } catch (e) { console.error("Error iniciando la sesión:", e); }
      setCargando(false);
    })();
    // Si la sesión vence o se cierra en otra pestaña, volver al login
    const { data: sub } = supabase.auth.onAuthStateChange((evento) => { if (evento === "SIGNED_OUT") setSesion(null); });
    return () => sub.subscription.unsubscribe();
  }, []);

  // Pañol (StockScanner): cuando una entrega cambia de estado, se archiva, se restaura o se elimina,
  // se ponen al día sus reservas (al marcarla entregada, lo reservado se descuenta del stock)
  const firmaEntregas = useRef(null);
  useEffect(() => {
    if (!sesion || (!obras.length && firmaEntregas.current === null)) return;   // la primera carga solo toma la referencia
    const firma = obras.map(o => `${o.id}:${o.estado}:${o.archivada ? 1 : 0}:${o.nombre}`).sort().join("|");
    if (firmaEntregas.current !== null && firmaEntregas.current !== firma) sincronizarPanol();
    firmaEntregas.current = firma;
  }, [sesion, obras]);

  const [matAlertCount, setMatAlertCount] = useState(0);
  const [riesgos, setRiesgos] = useState({});   // { idEntrega: { texto, motivos } } entregas en riesgo
  const [tandas, setTandas] = useState([]);     // tandas de producción de las obras nuevas (muebles asignados a cada entrega)
  // Al entrar y al cambiar de pestaña: contador de alertas de materiales y entregas en riesgo
  useEffect(() => {
    if (!sesion) return;
    let vigente = true;
    const { activas, archivadas } = vinculoEntregas(obras);
    Promise.all([getMateriales(), getProduccionResumen()]).then(([ls, prod]) => {
      if (!vigente) return;
      const obrasArchivadas = new Set(proyectos.filter(p => p.archivada).map(p => p.id));
      const listas = (ls || []).filter(l => !archivadas.has(l.obra_id) && !obrasArchivadas.has(l.obra_id));
      if (sesion.rol !== "arquitecto" && sesion.rol !== "finanzas") setMatAlertCount(alertasMateriales(listas, activas, proyectos, (prod || []).filter(t => t.tanda)).length);
      setRiesgos(riesgosDeEntregas(activas, prod || [], listas, diasRestantes));
      setTandas((prod || []).filter(t => t.tanda && !obrasArchivadas.has(t.obra_id)));
    }).catch(() => {});
    return () => { vigente = false; };
  }, [sesion, obras, proyectos, ruta.pestana]);

  // Tareas de mantenimiento atrasadas (número rojo en la pestaña). Se lee al cambiar de pestaña;
  // estando en Mantenimiento lo actualiza la propia pestaña con el evento "mantenimiento-actualizado"
  const [mantAlertCount, setMantAlertCount] = useState(0);
  useEffect(() => {
    if (!sesion || !puedeVerMantenimiento(sesion.rol) || ruta.pestana === "mantenimiento") return;
    let vigente = true;
    getMantenimientoPendientes().then(ts => { if (vigente) setMantAlertCount((ts || []).filter(tareaAtrasada).length); }).catch(() => {});
    return () => { vigente = false; };
  }, [sesion, ruta.pestana]);
  useEffect(() => {
    const alCambiar = e => setMantAlertCount(e.detail);
    window.addEventListener("mantenimiento-actualizado", alCambiar);
    return () => window.removeEventListener("mantenimiento-actualizado", alCambiar);
  }, []);

  function handleLogin(u) { setSesion(u); recargarObras(); }
  async function handleLogout() { await cerrarSesion(); setSesion(null); setObras([]); setProyectos([]); }
  const entregasActivas = obras.filter(o => !o.archivada);

  const isAdmin = sesion?.rol === "admin";
  const isFinanzas = sesion?.rol === "finanzas";
  const isArquitecto = sesion?.rol === "arquitecto";
  const canSeeAvanceProduccion = !isArquitecto && !isFinanzas;
  const canSeeAvanceObra = !isFinanzas;
  const canSeeMateriales = !isArquitecto && !isFinanzas;
  const canSeeMantenimiento = puedeVerMantenimiento(sesion?.rol);
  const canSeeHistorial = sesion?.email?.toLowerCase() === EMAIL_HISTORIAL;

  // La pestaña sale de la dirección; si el rol no la puede ver (o la dirección es "/"), va a su pantalla de inicio
  const puedeVer = { entregas: true, aceptadas: true, avance: canSeeAvanceProduccion, avance_obra: canSeeAvanceObra, materiales: canSeeMateriales, mantenimiento: canSeeMantenimiento, historial: canSeeHistorial };
  const activeTab = ruta.pestana && puedeVer[ruta.pestana] ? ruta.pestana : "entregas";
  const setActiveTab = t => navegar(`/${RUTAS_PESTANAS[t]}`);
  useEffect(() => {
    if (!sesion) return;
    if (!ruta.fichaId && ruta.pestana !== activeTab) navegar(`/${RUTAS_PESTANAS[activeTab]}`, { reemplazar: true });
    if (!ruta.fichaId) document.title = activeTab === "entregas" ? "MaderoGest" : `${{ aceptadas: "Obras Aceptadas", avance: "Producción", avance_obra: "Avance de Obra", materiales: "Materiales", mantenimiento: "Mantenimiento planta", historial: "Historial" }[activeTab]} · MaderoGest`;
  }, [sesion, ruta, activeTab]);
  const activas = entregasActivas.filter(o => o.estado !== "terminado");
  const urgentes = activas.filter(o => { const d = diasRestantes(o.fecha); return d >= 0 && d <= 7; });
  const proximas = activas.filter(o => { const d = diasRestantes(o.fecha); return d > 7 && d <= 21; });
  const alertCount = urgentes.length + proximas.length;

  if (cargando) return (
    <div style={{ minHeight:"100vh", background:"#F4F6F9", display:"flex", alignItems:"center", justifyContent:"center", flexDirection:"column", gap:12 }}>
      <img src={LOGO_AIXA} alt="Aixa" style={{ height:56, borderRadius:6, opacity:0.7 }} />
      <div style={{ fontFamily:"'Inter', sans-serif", color:"#94A3B8", fontSize:13 }}>Cargando...</div>
    </div>
  );
  if (!sesion) return <Login onLogin={handleLogin} />;

  return (
    <div style={{ minHeight:"100vh", background:"#F4F6F9", fontFamily:"'Inter', sans-serif", color:"#1A2B4A" }}>

      {/* HEADER */}
      <header className="app-encabezado" style={{ position:"sticky", top:0, zIndex:100, background:"#ffffff", borderBottom:"1px solid #E8ECF0", padding:"0 24px", height:60, display:"flex", alignItems:"center", justifyContent:"space-between" }}>
        <div style={{ display:"flex", alignItems:"center", gap:16 }}>
          <img src={LOGO_AIXA} alt="Obras Grupo Aixa S.A." style={{ height:40, borderRadius:6 }} />

          {/* TABS (en el celular pasan a una barra fija abajo, ver index.css) */}
          <nav className="app-tabs" style={{ display:"flex", gap:2, background:"#F1F5F9", borderRadius:10, padding:3 }}>
            {[
              { id:"entregas",    icono:"camion", nombre:"Entregas",             corto:"Entregas",   ver:true },
              { id:"aceptadas",   icono:"carpeta", nombre:"Obras Aceptadas",      corto:"Aceptadas",  ver:true },
              { id:"avance",      icono:"fabrica", nombre:"Avance de Producción", corto:"Producción", ver:canSeeAvanceProduccion },
              { id:"avance_obra", icono:"casa", nombre:"Avance de Obra",       corto:"Obra",       ver:canSeeAvanceObra },
              { id:"materiales",  icono:"madera", nombre:"Materiales",           corto:"Materiales", ver:canSeeMateriales, color:"#0F766E", alertas:matAlertCount, alertaTitulo:`${matAlertCount} obra(s) con entrega próxima y materiales faltantes` },
              { id:"mantenimiento", icono:"llave", nombre:"Mantenimiento planta", corto:"Planta", ver:canSeeMantenimiento, color:"#B45309", alertas:mantAlertCount, alertaTitulo:`${mantAlertCount} tarea(s) de mantenimiento con más de ${DIAS_ALERTA_MANTENIMIENTO} días sin hacer` },
            ].filter(t => t.ver).map(t => {
              const activa = activeTab === t.id;
              return (
                <button key={t.id} onClick={() => setActiveTab(t.id)} className={activa ? "app-tab activa" : "app-tab"} aria-current={activa ? "page" : undefined}
                  style={{ "--tab-color": t.color || "#1A2B4A", position:"relative", display:"inline-flex", alignItems:"center", gap:6, padding:"7px 18px", borderRadius:8, border:"none", background: activa ? (t.color || "#1A2B4A") : "transparent", color: activa ? "#ffffff" : "#64748B", fontFamily:"'Sora', sans-serif", fontSize:12, fontWeight: activa ? 700 : 500, cursor:"pointer", transition:"all 0.15s", letterSpacing:0.3 }}>
                  <span className="app-tab-icono"><Icono n={t.icono} tam={15} /></span><span className="app-tab-nombre">{t.nombre}</span><span className="app-tab-corto">{t.corto}</span>
                  {t.alertas > 0 && (
                    <span className="app-tab-alerta" title={t.alertaTitulo}
                      style={{ marginLeft:6, background:"#DC2626", color:"#fff", borderRadius:99, padding:"1px 7px", fontSize:10, fontWeight:700 }}>{t.alertas}</span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div style={{ display:"flex", alignItems:"center", gap:6 }}>
          {canSeeHistorial && (
            <button onClick={() => setActiveTab("historial")} className="btn-icon" title="Historial de modificaciones"
              style={{ background: activeTab === "historial" ? "#1A2B4A" : "transparent", border:"1px solid #E8ECF0", borderRadius:8, width:38, height:38, display:"flex", alignItems:"center", justifyContent:"center", cursor:"pointer", color: activeTab === "historial" ? "#ffffff" : "#475569" }}><Icono n="historial" tam={17} /></button>
          )}

          {/* WhatsApp */}
          <button onClick={() => setShowWA(true)} className="btn-icon" title="WhatsApp"
            style={{ position:"relative", background:"transparent", border:"1px solid #E8ECF0", borderRadius:8, width:38, height:38, display:"flex", alignItems:"center", justifyContent:"center", cursor:"pointer" }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#25D366" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>
            {alertCount > 0 && <div style={{ position:"absolute", top:6, right:6, background:"#22C55E", borderRadius:"50%", width:7, height:7 }} />}
          </button>

          <div style={{ width:1, height:24, background:"#E8ECF0", margin:"0 4px" }} />

          {/* User */}
          <div onClick={isAdmin ? () => setShowUsuarios(true) : undefined}
            style={{ display:"flex", alignItems:"center", gap:8, padding:"6px 12px 6px 8px", background:"#F8FAFC", border:"1px solid #E8ECF0", borderRadius:8, cursor: isAdmin ? "pointer" : "default" }}>
            <div style={{ width:26, height:26, borderRadius:6, background: isAdmin ? "#1A2B4A" : isFinanzas ? "#7C3AED" : isArquitecto ? "#B45309" : "#0F766E", display:"flex", alignItems:"center", justifyContent:"center" }}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#ffffff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
            </div>
            <span className="solo-escritorio" style={{ fontSize:13, color:"#1A2B4A", fontWeight:500 }}>{sesion.nombre.split(" ")[0]}</span>
            {isAdmin && <span className="solo-escritorio" style={{ fontSize:10, color:"#1A2B4A", background:"#EFF6FF", border:"1px solid #DBEAFE", borderRadius:4, padding:"1px 6px", fontWeight:600 }}>ADMIN</span>}
            {isFinanzas && <span className="solo-escritorio" style={{ fontSize:10, color:"#7C3AED", background:"#F5F3FF", border:"1px solid #DDD6FE", borderRadius:4, padding:"1px 6px", fontWeight:600 }}>FINANZAS</span>}
            {isArquitecto && <span className="solo-escritorio" style={{ fontSize:10, color:"#92400E", background:"#FEF3C7", border:"1px solid #FDE68A", borderRadius:4, padding:"1px 6px", fontWeight:600 }}>ARQUITECTO</span>}
          </div>

          <button onClick={handleLogout} title="Cerrar sesión" aria-label="Cerrar sesión" className="boton-salir"
            style={{ display:"flex", alignItems:"center", gap:6, background:"transparent", border:"1px solid #E8ECF0", borderRadius:8, padding:"7px 14px", color:"#64748B", fontSize:13, fontWeight:500, cursor:"pointer", fontFamily:"'Inter', sans-serif" }}>
            <Icono n="salir" tam={15} /><span className="solo-escritorio">Salir</span>
          </button>
        </div>
      </header>

      {/* MAIN CONTENT */}
      <main className="app-main" style={{ maxWidth:1200, margin:"0 auto", padding:"28px 24px 100px" }}>
        {activeTab === "entregas" && <EntregasModule sesion={sesion} riesgos={riesgos} obras={obras} proyectos={proyectos} tandas={tandas} recargarObras={recargarObras} />}
        {activeTab === "aceptadas" && <ObrasAceptadasModule sesion={sesion} proyectos={proyectos} recargarObras={recargarObras} />}
        {activeTab === "avance" && canSeeAvanceProduccion && <AvanceModule sesion={sesion} entregas={obras} proyectos={proyectos} riesgos={riesgos} abrir={abrirProduccion} />}
        {activeTab === "avance_obra" && canSeeAvanceObra && <AvanceObraModule sesion={sesion} entregas={obras} />}
        {activeTab === "materiales" && canSeeMateriales && <MaterialesModule sesion={sesion} entregas={obras} proyectos={proyectos} tandas={tandas} />}
        {activeTab === "mantenimiento" && canSeeMantenimiento && <MantenimientoModule sesion={sesion} />}
        {activeTab === "historial" && canSeeHistorial && <HistorialModule />}
      </main>

      {/* Pistola de códigos de barras: registra la estación y abre la obra en Producción */}
      {canSeeAvanceProduccion && <EscanerTaller sesion={sesion} onAbrir={id => { setAbrirProduccion({ id, vez: Date.now() }); setActiveTab("avance"); }} />}

      {/* MODALES GLOBALES */}
      {showUsuarios && isAdmin && <GestionUsuarios onClose={() => setShowUsuarios(false)} />}
      {showWA && <ConfigWhatsApp obras={entregasActivas} onClose={() => setShowWA(false)} />}
    </div>
  );
}
