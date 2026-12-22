// Pestaña Colocación: la ficha diaria de los colocadores en cada entrega (trabajo, pendientes, fotos y videos).
// Las entregas salen solas de la pestaña Entregas ("Los Tilos - 1ª entrega"): no hay que vincular nada.
import { useEffect, useMemo, useRef, useState } from "react";
import { VisorFotos } from "../components/VisorFotos.jsx";
import { EtiquetaConDictado, hayDictado } from "../components/Dictado.jsx";
import { Icono } from "../components/Icono.jsx";
import { avisar, confirmar } from "../lib/avisos.js";
import { CerrarConAtras } from "../lib/atras.js";
import { MAX_MB_ARCHIVO, authUid, b64ToBlob, deleteColocacionDia, deleteFileAvance, getColocacionDias, getColocacionResumen, insertColocacionDia, modificarFila, reabrirColocacionDia, subirArchivoColocacion, updateColocacionDia } from "../lib/datos.js";
import { fmtDateTimeAixa, formatDate, hoyLocal, sinAcentos } from "../lib/formato.js";
import { ModalFirma } from "./InformeFinal.jsx";

const CARGOS_COLOCACION = ["Cliente", "Encargado de obra", "Arquitecto"];
const DIAS_ENTREGADA_VISIBLE = 60;   // una entrega ya entregada (y archivada) sigue en la lista estos días, para la colocación
const esImagen = f => (f.type || "").startsWith("image/") || /\.(jpe?g|png|gif|webp|heic)$/i.test(f.name || "");
const esVideo = f => (f.type || "").startsWith("video/") || /\.(mp4|mov|webm|3gp|m4v)$/i.test(f.name || "");
const diaSemana = f => f ? new Date(`${f}T12:00:00`).toLocaleDateString("es-AR", { weekday: "long" }) : "";
const btn = { display:"inline-flex", alignItems:"center", justifyContent:"center", gap:6, padding:"9px 14px", borderRadius:8, fontSize:13, fontWeight:600, cursor:"pointer", fontFamily:"'Inter', sans-serif", border:"1px solid var(--mg-line)", background:"var(--mg-surface-2)", color:"var(--mg-text-2)" };

export function ColocacionModule({ sesion, entregas = [], proyectos = [] }) {
  const [resumen, setResumen] = useState(new Map());   // entrega → { n, ultima }
  const [busqueda, setBusqueda] = useState("");
  const [selId, setSelId] = useState(null);
  const [miUid, setMiUid] = useState(null);
  const [ahora] = useState(() => Date.now());
  const esAdmin = sesion.rol === "admin";
  const puedeCargar = esAdmin || sesion.rol === "colocador";

  async function cargarResumen() {
    try {
      const m = new Map();
      for (const d of (await getColocacionResumen()) || []) {
        const r = m.get(d.obra_id) || { n: 0, ultima: "" };
        r.n++; if (d.fecha > r.ultima) r.ultima = d.fecha;
        m.set(d.obra_id, r);
      }
      setResumen(m);
    } catch (e) { console.error("Error cargando colocación:", e); }
  }
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { cargarResumen(); authUid().then(setMiUid); }, []);

  const proyectoDe = useMemo(() => new Map(proyectos.map(p => [p.id, p])), [proyectos]);
  const grupos = useMemo(() => {
    const desde = new Date(ahora - DIAS_ENTREGADA_VISIBLE * 864e5).toISOString();
    const hace15 = new Date(ahora - 15 * 864e5).toISOString().slice(0, 10);
    const q = sinAcentos(busqueda.trim());
    const lista = entregas.filter(e => {
      const p = proyectoDe.get(e.proyecto_id);
      // Buscando, se encuentran todas (también las viejas); si no, las activas y las entregadas hace poco
      if (q) return [e.nombre, e.etiqueta, e.lugar, p?.nombre, p?.lugar, p?.orden_trabajo].some(t => sinAcentos(t).includes(q));
      return !e.archivada || (e.estado === "terminado" && (e.archivada_en || "") >= desde) || (resumen.get(e.id)?.ultima || "") >= hace15;
    });
    const porObra = new Map();
    for (const e of lista) {
      const k = e.proyecto_id || e.id;
      if (!porObra.has(k)) porObra.set(k, { p: proyectoDe.get(e.proyecto_id) || { id: k, nombre: e.nombre, lugar: e.lugar }, entregas: [] });
      porObra.get(k).entregas.push(e);
    }
    // Arriba las obras con colocación reciente o ya entregadas (donde se está colocando); después, por fecha de entrega
    const actividad = g => g.entregas.reduce((m, e) => { const a = [resumen.get(e.id)?.ultima, e.estado === "terminado" ? e.fecha : null].filter(Boolean).sort().pop() || ""; return a > m ? a : m; }, "");
    const proxima = g => g.entregas.map(e => e.fecha || "9999").sort()[0];
    return [...porObra.values()]
      .map(g => ({ ...g, entregas: g.entregas.sort((a, b) => (a.fecha || "9999").localeCompare(b.fecha || "9999")) }))
      .sort((a, b) => actividad(b).localeCompare(actividad(a)) || proxima(a).localeCompare(proxima(b)));
  }, [entregas, proyectoDe, resumen, busqueda, ahora]);

  const sel = selId ? entregas.find(e => e.id === selId) : null;
  if (sel) return <DetalleColocacion entrega={sel} proyecto={proyectoDe.get(sel.proyecto_id)} sesion={sesion} miUid={miUid} esAdmin={esAdmin} puedeCargar={puedeCargar}
    onVolver={() => { setSelId(null); cargarResumen(); }} />;

  return (
    <div>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", gap:12, flexWrap:"wrap", marginBottom:18 }}>
        <div>
          <h2 style={{ fontFamily:"'Sora', sans-serif", fontSize:18, fontWeight:700, color:"var(--mg-text)", margin:0 }}>Colocación — ficha diaria</h2>
          <div style={{ fontSize:12, color:"var(--mg-text-4)", marginTop:3 }}>Elegí la entrega donde estás trabajando para cargar la ficha del día.</div>
        </div>
        <input type="search" value={busqueda} onChange={e => setBusqueda(e.target.value)} placeholder="Buscar obra..."
          style={{ flex:"1 1 200px", maxWidth:320, padding:"10px 13px", background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:8, color:"var(--mg-text)", fontFamily:"'Inter', sans-serif", fontSize:14, outline:"none" }} />
      </div>

      {grupos.length === 0 ? (
        <div style={{ textAlign:"center", padding:"60px 20px", background:"var(--mg-surface)", borderRadius:14, border:"1px solid var(--mg-line)", fontSize:13, color:"var(--mg-text-4)" }}>
          {busqueda ? "No hay obras con ese nombre." : "No hay entregas activas."}
        </div>
      ) : (
        <div className="grid-tarjetas" style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill, minmax(300px, 1fr))", gap:14 }}>
          {grupos.map(({ p, entregas: es }) => (
            <div key={p.id} style={{ background:"var(--mg-surface)", border:"1px solid var(--mg-line)", borderRadius:14, padding:16 }}>
              <div style={{ fontFamily:"'Sora', sans-serif", fontSize:15, fontWeight:700, color:"var(--mg-text)", textTransform:"uppercase" }}>{p.nombre}</div>
              {p.lugar && <div style={{ fontSize:12, color:"var(--mg-text-4)", marginTop:2 }}><Icono n="ubicacion" /> {p.lugar}</div>}
              {es.map(e => {
                const r = resumen.get(e.id);
                return (
                  <button key={e.id} onClick={() => setSelId(e.id)} title={`Abrir la ficha diaria de ${e.nombre}`}
                    style={{ display:"flex", width:"100%", alignItems:"center", gap:10, marginTop:10, padding:"12px 12px", borderRadius:10, border:"1px solid var(--mg-line)", background:"var(--mg-surface-2)", cursor:"pointer", textAlign:"left", fontFamily:"'Inter', sans-serif" }}>
                    <span style={{ flex:1, minWidth:0 }}>
                      <span style={{ display:"block", fontSize:14, fontWeight:700, color:"var(--mg-text)" }}>{e.etiqueta || "Entrega"}</span>
                      <span style={{ display:"flex", gap:8, flexWrap:"wrap", fontSize:11, color:"var(--mg-text-3)", marginTop:3 }}>
                        {e.estado === "terminado" ? <span style={{ color:"var(--mg-ok)", fontWeight:600 }}><Icono n="check" /> Entregada{e.fecha ? ` ${formatDate(e.fecha)}` : ""}</span>
                          : e.fecha ? <span><Icono n="calendario" /> Entrega {formatDate(e.fecha)}</span> : <span>Sin fecha</span>}
                        {r ? <span><Icono n="documento" /> {r.n} ficha{r.n === 1 ? "" : "s"} · última {formatDate(r.ultima)}</span> : <span>Sin fichas</span>}
                      </span>
                    </span>
                    <Icono n="chevronDer" tam={18} />
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Fichas de una entrega ──────────────────────────────────────────────────
function DetalleColocacion({ entrega, proyecto, sesion, miUid, esAdmin, puedeCargar, onVolver }) {
  const [dias, setDias] = useState(null);
  const [modal, setModal] = useState(null);      // { dia } (dia null = nueva)
  const [visor, setVisor] = useState(null);
  const [subiendo, setSubiendo] = useState({});  // dia.id → texto de avance
  const puedeEditar = d => esAdmin || (sesion.rol === "colocador" && d.autor && d.autor === miUid);

  async function cargar() {
    try { setDias((await getColocacionDias(entrega.id)) || []); }
    catch (e) { setDias([]); avisar(`No se pudieron leer las fichas: ${e.message}`, { tipo: "error" }); }
  }
  // eslint-disable-next-line react-hooks/set-state-in-effect, react-hooks/exhaustive-deps
  useEffect(() => { cargar(); }, [entrega.id]);

  async function borrarDia(d) {
    if (!await confirmar(`¿Eliminar la ficha del ${formatDate(d.fecha)} con sus fotos y videos?`)) return;
    try { await deleteColocacionDia(d); await cargar(); } catch (e) { avisar(`No se pudo eliminar: ${e.message}`, { tipo: "error" }); }
  }
  async function reabrir(d) {
    if (!await confirmar(`¿Reabrir la ficha del ${formatDate(d.fecha)}? Se borra la firma de ${d.firma?.nombre || "conformidad"} y hay que volver a hacerla firmar.`, { boton: "Reabrir" })) return;
    try { await reabrirColocacionDia(d); await cargar(); avisar("Ficha reabierta: ya se puede editar."); }
    catch (e) { avisar(`No se pudo reabrir: ${e.message}`, { tipo: "error" }); }
  }
  async function borrarArchivo(d, a) {
    if (!await confirmar(`¿Eliminar ${esVideo(a) ? "este video" : "esta foto"}?`)) return;
    try {
      await modificarFila("colocacion_dias", d.id, x => ({ archivos: (x.archivos || []).filter(f => f.path !== a.path) }));
      if (a.path) await deleteFileAvance(a.path);
      await cargar();
    } catch (e) { avisar(`No se pudo eliminar: ${e.message}`, { tipo: "error" }); }
  }
  async function agregarArchivos(d, files) {
    const res = await subirVarios(files, entrega.id, t => setSubiendo(s => ({ ...s, [d.id]: t })));
    try { if (res.subidos.length) await modificarFila("colocacion_dias", d.id, x => ({ archivos: [...(x.archivos || []), ...res.subidos] })); }
    catch (e) { avisar(`No se pudieron guardar los archivos: ${e.message}`, { tipo: "error" }); }
    setSubiendo(s => ({ ...s, [d.id]: null }));
    await cargar();
  }

  return (
    <div>
      <CerrarConAtras onClose={onVolver} />
      <button onClick={onVolver} style={{ ...btn, padding:"6px 14px", marginBottom:16 }}><Icono n="flechaIzq" /> Volver a las obras</button>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", gap:12, flexWrap:"wrap", marginBottom:18 }}>
        <div>
          <h2 style={{ fontFamily:"'Sora', sans-serif", fontSize:19, fontWeight:700, color:"var(--mg-text)", margin:0 }}>
            {proyecto?.nombre || entrega.nombre}<span style={{ color:"var(--mg-accent)" }}>{entrega.etiqueta ? ` · ${entrega.etiqueta}` : ""}</span>
          </h2>
          {(entrega.lugar || proyecto?.lugar) && <div style={{ fontSize:12, color:"var(--mg-text-3)", marginTop:3 }}><Icono n="ubicacion" /> {entrega.lugar || proyecto?.lugar}</div>}
          <div style={{ fontSize:12, color:"var(--mg-text-3)", marginTop:2 }}>
            {entrega.estado === "terminado" ? <><Icono n="check" /> Entregada{entrega.fecha ? ` el ${formatDate(entrega.fecha)}` : ""}</> : entrega.fecha ? <><Icono n="calendario" /> Entrega {formatDate(entrega.fecha)}</> : "Entrega sin fecha"}
          </div>
        </div>
        {puedeCargar && <button onClick={() => setModal({ dia: null })} style={{ ...btn, padding:"12px 20px", background:"var(--mg-text)", border:"none", color:"var(--mg-on-ink)", fontSize:14 }}>+ Ficha de hoy</button>}
      </div>

      {dias === null ? <div style={{ textAlign:"center", padding:"40px 0", color:"var(--mg-text-4)", fontSize:13 }}>Cargando...</div>
        : dias.length === 0 ? (
          <div style={{ textAlign:"center", padding:"50px 20px", background:"var(--mg-surface)", borderRadius:14, border:"1px solid var(--mg-line)", fontSize:13, color:"var(--mg-text-4)" }}>
            Todavía no hay fichas de colocación.{puedeCargar ? " Tocá «Ficha de hoy» para cargar la primera." : ""}
          </div>
        ) : (
          <div style={{ display:"flex", flexDirection:"column", gap:14 }}>
            {dias.map(d => {
              const archivos = d.archivos || [];
              const fotos = archivos.filter(esImagen), videos = archivos.filter(esVideo), otros = archivos.filter(a => !esImagen(a) && !esVideo(a));
              // Firmada: no se edita ni se le quitan fotos (sí se pueden sumar). El admin la puede reabrir o borrar
              const propia = puedeEditar(d), edita = propia && !d.firma;
              return (
                <div key={d.id} style={{ background:"var(--mg-surface)", border:"1px solid var(--mg-line)", borderRadius:12, overflow:"hidden" }}>
                  <div style={{ padding:"12px 16px", background:"var(--mg-surface-2)", borderBottom:"1px solid var(--mg-line)", display:"flex", justifyContent:"space-between", alignItems:"center", gap:8, flexWrap:"wrap" }}>
                    <div>
                      <div style={{ fontSize:14, fontWeight:700, color:"var(--mg-text)" }}>{formatDate(d.fecha)} <span style={{ fontWeight:500, color:"var(--mg-text-4)", textTransform:"capitalize" }}>{diaSemana(d.fecha)}</span></div>
                      <div style={{ display:"flex", gap:10, flexWrap:"wrap", fontSize:12, color:"var(--mg-text-3)", marginTop:2 }}>
                        {d.colocadores && <span><Icono n="casco" /> {d.colocadores}</span>}
                        {(d.hora_llegada || d.hora_salida) && <span><Icono n="reloj" /> {d.hora_llegada || "?"} a {d.hora_salida || "?"}</span>}
                        {d.creado_por && <span style={{ color:"var(--mg-text-4)" }}>Cargó: {d.creado_por}</span>}
                      </div>
                    </div>
                    {(edita || esAdmin) && <div style={{ display:"flex", gap:6 }}>
                      {edita ? <button onClick={() => setModal({ dia: d })} style={{ ...btn, padding:"5px 12px", fontSize:12 }}><Icono n="editar" /> {puedeFirmarse(d) ? "Editar / firmar" : "Editar"}</button>
                        : <button onClick={() => reabrir(d)} title="Borra la firma para poder corregir la ficha" style={{ ...btn, padding:"5px 12px", fontSize:12 }}><Icono n="editar" /> Reabrir</button>}
                      <button onClick={() => borrarDia(d)} title="Eliminar la ficha" style={{ ...btn, padding:"5px 9px", fontSize:12, background:"var(--mg-bad-soft)", border:"1px solid var(--mg-bad-line)", color:"var(--mg-bad)" }}><Icono n="basura" /></button>
                    </div>}
                  </div>
                  <div style={{ padding:"14px 16px" }}>
                    {d.trabajo && <Bloque titulo="Trabajo realizado">{d.trabajo}</Bloque>}
                    {d.pendientes && <Bloque titulo="Pendientes / faltantes / problemas" color="var(--mg-warn-strong)">{d.pendientes}</Bloque>}
                    {fotos.length > 0 && (
                      <Bloque titulo={`Fotos (${fotos.length})`}>
                        <div style={{ display:"flex", flexWrap:"wrap", gap:8 }}>
                          {fotos.map((f, i) => (
                            <div key={f.path || i} style={{ position:"relative" }}>
                              <img src={f.url} alt={f.name} loading="lazy" onClick={() => setVisor({ fotos, inicio: i })} title="Ver en grande"
                                style={{ width:96, height:96, objectFit:"cover", borderRadius:8, border:"1px solid var(--mg-line)", display:"block", cursor:"zoom-in" }} />
                              {edita && <BotonQuitar onClick={() => borrarArchivo(d, f)} />}
                            </div>
                          ))}
                        </div>
                      </Bloque>
                    )}
                    {videos.length > 0 && (
                      <Bloque titulo={`Videos (${videos.length})`}>
                        <div style={{ display:"flex", flexWrap:"wrap", gap:8 }}>
                          {videos.map((v, i) => (
                            <div key={v.path || i} style={{ position:"relative" }}>
                              <video src={v.url} controls playsInline preload="metadata" style={{ width:220, maxWidth:"100%", height:150, background:"#000", borderRadius:8, display:"block" }} />
                              {edita && <BotonQuitar onClick={() => borrarArchivo(d, v)} />}
                            </div>
                          ))}
                        </div>
                      </Bloque>
                    )}
                    {otros.map((f, i) => <div key={f.path || i} style={{ fontSize:12, marginBottom:6 }}><a href={f.url} target="_blank" rel="noreferrer" style={{ color:"var(--mg-accent)" }}><Icono n="clip" /> {f.name}</a></div>)}
                    {!d.trabajo && !d.pendientes && !archivos.length && <div style={{ fontSize:12, color:"var(--mg-text-4)", marginBottom:8 }}>Ficha sin datos.</div>}
                    {propia && (subiendo[d.id]
                      ? <div style={{ fontSize:12, fontWeight:600, color:"var(--mg-accent)" }}>{subiendo[d.id]}</div>
                      : <SelectorArchivos compacto onArchivos={fs => agregarArchivos(d, fs)} />)}
                    {d.firma && <Conformidad firma={d.firma} />}
                  </div>
                </div>
              );
            })}
          </div>
        )}

      {modal && <ModalFicha dia={modal.dia} entrega={entrega} sesion={sesion} onClose={() => setModal(null)} onGuardada={cargar} />}
      {visor && <VisorFotos fotos={visor.fotos} inicio={visor.inicio} onCerrar={() => setVisor(null)} />}
    </div>
  );
}

function Bloque({ titulo, color = "var(--mg-text-4)", children }) {
  return (
    <div style={{ marginBottom:12 }}>
      <div style={{ fontSize:11, color, fontWeight:600, textTransform:"uppercase", letterSpacing:0.5, marginBottom:5 }}>{titulo}</div>
      {typeof children === "string" ? <div style={{ fontSize:14, color:"var(--mg-text)", lineHeight:1.55, whiteSpace:"pre-line" }}>{children}</div> : children}
    </div>
  );
}
const puedeFirmarse = d => !d.firma && !!d.trabajo;
// La firma de conformidad y la aclaración, al pie de la ficha
function Conformidad({ firma }) {
  return (
    <div style={{ display:"flex", alignItems:"center", gap:12, flexWrap:"wrap", marginTop:14, padding:12, borderRadius:10, border:"1px solid var(--mg-line)", background:"var(--mg-surface-2)" }}>
      {firma.imagen?.url && <img src={firma.imagen.url} alt={`Firma de ${firma.nombre}`} style={{ height:64, maxWidth:180, objectFit:"contain", background:"#fff", border:"1px solid var(--mg-line)", borderRadius:8, padding:4 }} />}
      <div style={{ flex:"1 1 180px", minWidth:0, fontSize:12, color:"var(--mg-text-3)", lineHeight:1.5 }}>
        <div style={{ fontSize:11, fontWeight:600, textTransform:"uppercase", letterSpacing:0.5, color:"var(--mg-ok)" }}><Icono n="check" /> Firmado en conformidad</div>
        <div style={{ fontSize:14, fontWeight:700, color:"var(--mg-text)" }}>{firma.nombre}{firma.cargo ? <span style={{ fontWeight:500 }}> ({firma.cargo})</span> : null}</div>
        {fmtDateTimeAixa(firma.fecha)}{firma.tomada_por ? ` · registró ${firma.tomada_por}` : ""}
      </div>
    </div>
  );
}
function BotonQuitar({ onClick }) {
  return <button onClick={onClick} title="Eliminar" aria-label="Eliminar" style={{ position:"absolute", top:4, right:4, width:24, height:24, background:"rgba(220,38,38,0.9)", border:"none", borderRadius:"50%", color:"#fff", cursor:"pointer", display:"flex", alignItems:"center", justifyContent:"center", padding:0 }}><Icono n="cerrar" tam={13} /></button>;
}

// Sacar foto / grabar video con la cámara del celular, o elegir de la galería
function SelectorArchivos({ onArchivos, compacto = false }) {
  const entrada = (accept, capture, multiple) => (
    <input type="file" accept={accept} {...(capture ? { capture: "environment" } : {})} multiple={multiple} style={{ display:"none" }}
      onChange={e => { const fs = Array.from(e.target.files || []); e.target.value = ""; if (fs.length) onArchivos(fs); }} />
  );
  const estilo = { ...btn, flex: compacto ? "0 1 auto" : "1 1 120px", padding: compacto ? "7px 12px" : "12px 10px", fontSize: compacto ? 12 : 13, borderStyle:"dashed", borderColor:"var(--mg-line-strong)" };
  return (
    <div style={{ display:"flex", gap:8, flexWrap:"wrap" }}>
      <label style={estilo}><Icono n="camara" /> Sacar foto{entrada("image/*", true, false)}</label>
      <label style={estilo}><Icono n="video" /> Grabar video{entrada("video/*", true, false)}</label>
      <label style={estilo}><Icono n="imagen" /> Galería{entrada("image/*,video/*", false, true)}</label>
    </div>
  );
}

// Sube los archivos de a uno; devuelve los que subieron y avisa los que no
async function subirVarios(files, entregaId, onTexto) {
  const subidos = [], fallas = [];
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const pre = files.length > 1 ? `Subiendo ${i + 1} de ${files.length}` : "Subiendo";
    onTexto(`${pre}...`);
    try { subidos.push(await subirArchivoColocacion(f, entregaId, p => onTexto(`${pre} · ${Math.round(p * 100)}%`))); }
    catch (e) { fallas.push(f); avisar(`No se pudo subir ${f.name}: ${e.message}`, { tipo: "error" }); }
  }
  return { subidos, fallas };
}

// ─── Cargar / editar la ficha del día ───────────────────────────────────────
function ModalFicha({ dia, entrega, sesion, onClose, onGuardada }) {
  const [form, setForm] = useState({
    fecha: dia?.fecha || hoyLocal(),
    colocadores: dia ? (dia.colocadores || "") : (sesion.rol === "colocador" ? sesion.nombre : ""),
    hora_llegada: dia?.hora_llegada || "", hora_salida: dia?.hora_salida || "",
    trabajo: dia?.trabajo || "", pendientes: dia?.pendientes || "",
  });
  const [guardada, setGuardada] = useState(dia);   // la fila ya guardada (al subir archivos que fallan, se reintenta sobre ella)
  const [cola, setCola] = useState([]);            // archivos elegidos que se suben al guardar: { f, url } (url = vista previa)
  const [estado, setEstado] = useState("");        // texto mientras guarda / sube
  const colaActual = useRef(cola);
  useEffect(() => { colaActual.current = cola; }, [cola]);
  const [firmando, setFirmando] = useState(false); // pantalla de la firma de conformidad abierta
  const ocupado = !!estado;
  const firmada = !!guardada?.firma;               // ya firmada: solo falta terminar de subir archivos
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const si = { width:"100%", padding:"11px 13px", background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:8, color:"var(--mg-text)", fontFamily:"'Inter', sans-serif", fontSize:15, outline:"none", boxSizing:"border-box" };
  const lab = { display:"block", fontSize:12, fontWeight:600, color:"var(--mg-text-2)", marginBottom:6 };

  const agregar = fs => setCola(c => [...c, ...fs.map(f => ({ f, url: URL.createObjectURL(f) }))]);
  const quitar = item => { URL.revokeObjectURL(item.url); setCola(c => c.filter(x => x !== item)); };
  useEffect(() => () => { for (const x of colaActual.current) URL.revokeObjectURL(x.url); }, []);
  const muyGrande = f => esVideo(f) && f.size > MAX_MB_ARCHIVO * 1024 * 1024;

  function cerrar() { if (ocupado) return false; onClose(); }

  function abrirFirma() {
    if (!form.fecha) { avisar("Poné la fecha.", { tipo: "error" }); return; }
    if (!form.trabajo.trim()) { avisar("Cargá el trabajo realizado antes de hacer firmar.", { tipo: "error" }); return; }
    setFirmando(true);
  }

  // Con datosFirma ({ nombre, cargo, imagenData }) guarda la ficha ya firmada; sin eso, solo la guarda
  async function guardar(datosFirma = null) {
    if (!form.fecha) { avisar("Poné la fecha.", { tipo: "error" }); return; }
    const datos = { fecha: form.fecha, colocadores: form.colocadores.trim(), hora_llegada: form.hora_llegada || null, hora_salida: form.hora_salida || null, trabajo: form.trabajo.trim(), pendientes: form.pendientes.trim() };
    let fila = guardada, imagen = null;
    try {
      if (datosFirma) {
        setEstado("Guardando la firma...");
        imagen = await subirArchivoColocacion(new File([b64ToBlob(datosFirma.imagenData, "image/png")], "firma.png", { type: "image/png" }), entrega.id);
        datos.firma = { nombre: datosFirma.nombre, cargo: datosFirma.cargo, fecha: new Date().toISOString(), tomada_por: sesion.nombre || "", imagen: { url: imagen.url, path: imagen.path } };
      }
      setEstado("Guardando...");
      if (firmada) { /* los datos ya se firmaron: solo se reintentan los archivos */ }
      else if (fila) [fila] = await updateColocacionDia(fila.id, datos);
      else [fila] = await insertColocacionDia({ ...datos, obra_id: entrega.id, archivos: [], creado_por: sesion.nombre });
      if (!fila) throw new Error("la ficha ya no existe o no tenés permiso para cambiarla.");
      setGuardada(fila);
    } catch (e) {
      if (imagen) deleteFileAvance(imagen.path).catch(() => {});
      setEstado(""); avisar(`No se pudo guardar la ficha: ${e.message}`, { tipo: "error" }); return;
    }
    setFirmando(false);

    if (cola.length) {
      const { subidos, fallas } = await subirVarios(cola.map(x => x.f), entrega.id, setEstado);
      try { if (subidos.length) await modificarFila("colocacion_dias", fila.id, x => ({ archivos: [...(x.archivos || []), ...subidos] })); }
      catch (e) { avisar(`No se pudieron guardar los archivos en la ficha: ${e.message}`, { tipo: "error" }); setEstado(""); onGuardada(); return; }
      if (fallas.length) {
        // La ficha quedó guardada; los que no subieron quedan en la lista para volver a intentar
        for (const x of cola) if (!fallas.includes(x.f)) URL.revokeObjectURL(x.url);
        setCola(cola.filter(x => fallas.includes(x.f))); setEstado(""); onGuardada();
        avisar("La ficha se guardó, pero algunos archivos no subieron. Tocá «Guardar» para reintentarlos o quitalos.", { tipo: "error" });
        return;
      }
    }
    setEstado("");
    avisar(datosFirma ? "Ficha firmada en conformidad." : dia ? "Ficha actualizada." : "Ficha guardada.", { tipo: "ok" });
    onGuardada();
    onClose();
  }

  return (<>
    <div onClick={e => e.target === e.currentTarget && cerrar()} className="modal-fondo" style={{ position:"fixed", inset:0, background:"rgba(15,23,42,0.6)", backdropFilter:"blur(4px)", zIndex:500, display:"flex", alignItems:"center", justifyContent:"center", padding:16 }}>
      <CerrarConAtras onClose={cerrar} />
      <div className="modal-caja" style={{ background:"var(--mg-surface)", borderRadius:14, width:"100%", maxWidth:560, maxHeight:"92vh", overflowY:"auto", boxShadow:"0 24px 60px rgba(15,23,42,0.2)" }}>
        <div style={{ padding:"16px 20px", borderBottom:"1px solid var(--mg-surface-3)", display:"flex", justifyContent:"space-between", alignItems:"center", position:"sticky", top:0, background:"var(--mg-surface)", zIndex:2 }}>
          <div>
            <h2 style={{ fontFamily:"'Sora', sans-serif", fontSize:17, fontWeight:700, color:"var(--mg-text)", margin:0 }}>{dia ? "Editar ficha" : "Ficha del día"}</h2>
            <div style={{ fontSize:12, color:"var(--mg-text-4)" }}>{entrega.nombre}</div>
          </div>
          <button onClick={cerrar} disabled={ocupado} aria-label="Cerrar" style={{ ...btn, width:36, height:36, padding:0 }}><Icono n="cerrar" /></button>
        </div>
        <div style={{ padding:20 }}>
          <fieldset disabled={firmada} style={{ border:"none", padding:0, margin:0, minWidth:0 }}>
          <div className="grid-form" style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:10, marginBottom:14 }}>
            <div><label style={lab}>Fecha</label><input type="date" value={form.fecha} onChange={e => set("fecha", e.target.value)} style={si} /></div>
            <div><label style={lab}>Llegada</label><input type="time" value={form.hora_llegada} onChange={e => set("hora_llegada", e.target.value)} style={si} /></div>
            <div><label style={lab}>Salida</label><input type="time" value={form.hora_salida} onChange={e => set("hora_salida", e.target.value)} style={si} /></div>
          </div>
          <div style={{ marginBottom:14 }}>
            <label style={lab}>Colocadores</label>
            <input value={form.colocadores} onChange={e => set("colocadores", e.target.value)} placeholder="Ej: Juan, Pedro" style={si} />
          </div>
          <div style={{ marginBottom:14 }}>
            <EtiquetaConDictado texto="Trabajo realizado" campo="trabajo" valor={form.trabajo} onCambio={v => set("trabajo", v)} />
            <textarea value={form.trabajo} onChange={e => set("trabajo", e.target.value)} rows={4} placeholder="Qué se colocó o se hizo hoy..." style={{ ...si, resize:"vertical" }} />
          </div>
          <div style={{ marginBottom:16 }}>
            <EtiquetaConDictado texto="Pendientes, faltantes o problemas" campo="pendientes" valor={form.pendientes} onCambio={v => set("pendientes", v)} />
            <textarea value={form.pendientes} onChange={e => set("pendientes", e.target.value)} rows={3} placeholder="Lo que quedó por hacer, lo que falta o salió mal..." style={{ ...si, resize:"vertical" }} />
          </div>
          {hayDictado && <div style={{ fontSize:11, color:"var(--mg-text-4)", margin:"-8px 0 16px" }}>Con «Dictar» hablás y se escribe solo. Después, «Ordenar con IA» corrige lo que entendió mal y lo deja prolijo.</div>}
          </fieldset>

          <label style={lab}>Fotos y videos</label>
          <SelectorArchivos onArchivos={agregar} />
          {cola.length > 0 && (
            <div style={{ display:"flex", flexWrap:"wrap", gap:8, marginTop:10 }}>
              {cola.map((item, i) => { const f = item.f; return (
                <div key={i} style={{ position:"relative", width:84 }}>
                  {esVideo(f) ? <video src={item.url} muted playsInline preload="metadata" style={{ width:84, height:84, objectFit:"cover", borderRadius:8, background:"#000", display:"block" }} />
                    : esImagen(f) ? <img src={item.url} alt={f.name} style={{ width:84, height:84, objectFit:"cover", borderRadius:8, display:"block", border:"1px solid var(--mg-line)" }} />
                    : <div style={{ width:84, height:84, borderRadius:8, background:"var(--mg-surface-2)", fontSize:10, padding:4, overflow:"hidden" }}>{f.name}</div>}
                  {esVideo(f) && <span style={{ position:"absolute", left:4, bottom:4, fontSize:10, fontWeight:700, color:"#fff", background:"rgba(0,0,0,0.6)", borderRadius:4, padding:"1px 4px" }}>{Math.round(f.size / 1048576)} MB</span>}
                  {muyGrande(f) && <div style={{ fontSize:10, color:"var(--mg-bad)", fontWeight:600, marginTop:2 }}>Muy pesado (máx. {MAX_MB_ARCHIVO} MB)</div>}
                  {!ocupado && <BotonQuitar onClick={() => quitar(item)} />}
                </div>
              ); })}
            </div>
          )}
          <div style={{ fontSize:11, color:"var(--mg-text-4)", marginTop:8 }}>Los videos pueden pesar hasta {MAX_MB_ARCHIVO} MB (más o menos 30 a 60 segundos). Con wifi suben más rápido.</div>

          <div style={{ marginTop:20, paddingTop:16, borderTop:"1px solid var(--mg-line)" }}>
            <label style={lab}>Conformidad</label>
            {firmada ? <Conformidad firma={guardada.firma} /> : <>
              <button onClick={abrirFirma} disabled={ocupado} style={{ ...btn, width:"100%", padding:12, border:"1px solid var(--mg-accent-line)", background:"var(--mg-accent-soft)", color:"var(--mg-accent-strong)" }}><Icono n="editar" /> Firma y aclaración</button>
              <div style={{ fontSize:11, color:"var(--mg-text-4)", marginTop:6 }}>Opcional. Al firmar, la ficha se guarda y ya no se puede cambiar (sí sumar fotos y videos). Si todavía no hay quien firme, guardala y hacela firmar después desde «Editar / firmar».</div>
            </>}
          </div>

          <div style={{ display:"flex", gap:10, marginTop:20 }}>
            <button onClick={cerrar} disabled={ocupado} style={{ ...btn, flex:1, padding:12 }}>Cancelar</button>
            <button onClick={() => guardar()} disabled={ocupado} style={{ ...btn, flex:2, padding:12, border:"none", background: ocupado ? "var(--mg-text-4)" : "var(--mg-text)", color:"var(--mg-on-ink)", cursor: ocupado ? "wait" : "pointer" }}>
              {estado || (cola.length ? `Guardar y subir ${cola.length} archivo${cola.length === 1 ? "" : "s"}` : "Guardar")}
            </button>
          </div>
        </div>
      </div>
    </div>
    {firmando && <ModalFirma titulo={entrega.nombre} etiqueta={`Conformidad de colocación · ${formatDate(form.fecha)}`} cargos={CARGOS_COLOCACION} conEmail={false} textoBoton="Firmar conformidad"
      declaracion={<>
        <b>Recibo conforme los trabajos de colocación de este día:</b>
        <div style={{ whiteSpace:"pre-line", marginTop:6 }}>{form.trabajo.trim()}</div>
        {form.pendientes.trim() && <div style={{ marginTop:10, color:"var(--mg-warn-strong)" }}><b>Pendientes, faltantes o problemas:</b><div style={{ whiteSpace:"pre-line" }}>{form.pendientes.trim()}</div></div>}
      </>}
      nota="Al firmar, la ficha queda cerrada y no se puede cambiar. Es una firma electrónica de conformidad, no una firma digital con certificado."
      ocupado={ocupado} paso={estado} onClose={() => setFirmando(false)} onFirmar={guardar} />}
  </>);
}
