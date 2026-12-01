// Avisos abajo de la pantalla y ventana de confirmación
import { useState, useEffect } from "react";
import { registrarAvisos } from "../lib/avisos.js";
import { CerrarConAtras } from "../lib/atras.js";
import { Icono } from "./Icono.jsx";

const AVISO_COLORES = {
  ok:    { fondo: "var(--mg-ok-soft)", borde: "var(--mg-ok-line)", texto: "var(--mg-ok-strong)", icono: "checkCirculo" },
  error: { fondo: "var(--mg-bad-soft)", borde: "var(--mg-bad-line)", texto: "var(--mg-bad-strong)", icono: "alertaCirculo" },
  aviso: { fondo: "var(--mg-warn-soft)", borde: "var(--mg-warn-line)", texto: "var(--mg-warn-strong)", icono: "alerta" },
  info:  { fondo: "var(--mg-accent-soft)", borde: "var(--mg-accent-line)", texto: "var(--mg-accent-strong)", icono: "alertaCirculo" },
};

export function Avisos() {
  const [avisos, setAvisos] = useState([]);
  const [pregunta, setPregunta] = useState(null);

  useEffect(() => {
    registrarAvisos(a => {
      setAvisos(prev => [...prev.slice(-3), a]);
      // Los errores y los que se pueden deshacer quedan más tiempo a la vista
      const ms = a.deshacer ? 8000 : a.tipo === "error" ? 7000 : 4000;
      setTimeout(() => setAvisos(prev => prev.filter(x => x.id !== a.id)), ms);
    }, setPregunta);
    return () => registrarAvisos(null, null);
  }, []);

  function cerrar(id) { setAvisos(prev => prev.filter(x => x.id !== id)); }
  function responder(si) { pregunta?.resolver(si); setPregunta(null); }

  // "Atrás" y Escape cancelan (CerrarConAtras); Enter activa el botón que tiene el foco (de entrada, el de confirmar)

  const fuente = "'Inter', sans-serif";
  return (
    <>
      <div className="avisos-pila" style={{ position:"fixed", bottom:16, left:16, right:16, zIndex:2000, display:"flex", flexDirection:"column", alignItems:"center", gap:8, pointerEvents:"none" }}>
        {avisos.map(a => {
          const c = AVISO_COLORES[a.tipo] || AVISO_COLORES.info;
          return (
            <div key={a.id} role={a.tipo === "error" ? "alert" : "status"} style={{ pointerEvents:"auto", width:"100%", maxWidth:440, display:"flex", alignItems:"center", gap:10, padding:"11px 12px 11px 14px", background:c.fondo, border:`1px solid ${c.borde}`, borderRadius:10, boxShadow:"0 6px 20px rgba(15,23,42,0.12)", fontFamily:fuente, color:c.texto, fontSize:13, lineHeight:1.4 }}>
              <Icono n={c.icono} tam={18} />
              <span style={{ flex:1, whiteSpace:"pre-line" }}>{a.texto}</span>
              {a.deshacer && (
                <button onClick={() => { cerrar(a.id); a.deshacer(); }} style={{ flexShrink:0, padding:"5px 10px", background:"transparent", border:`1px solid ${c.texto}`, borderRadius:6, color:c.texto, fontSize:12, fontWeight:600, cursor:"pointer", fontFamily:fuente }}>Deshacer</button>
              )}
              <button onClick={() => cerrar(a.id)} aria-label="Cerrar aviso" style={{ flexShrink:0, background:"none", border:"none", color:c.texto, cursor:"pointer", padding:2, opacity:0.6, display:"flex" }}><Icono n="cerrar" tam={16} /></button>
            </div>
          );
        })}
      </div>

      {pregunta && (
        <div onClick={() => responder(false)} className="modal-fondo modal-centrado" style={{ position:"fixed", inset:0, zIndex:2100, background:"rgba(15,23,42,0.45)", display:"flex", alignItems:"center", justifyContent:"center", padding:16 }}>
          <CerrarConAtras onClose={() => responder(false)} />
          <div onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" style={{ width:"100%", maxWidth:420, background:"var(--mg-surface)", borderRadius:14, padding:22, boxShadow:"0 20px 50px rgba(15,23,42,0.25)", fontFamily:fuente, color:"var(--mg-text)" }}>
            <div style={{ fontSize:14, lineHeight:1.55, whiteSpace:"pre-line" }}>{pregunta.texto}</div>
            {pregunta.opciones ? (
              <div style={{ display:"flex", flexDirection:"column", gap:8, marginTop:18 }}>
                {pregunta.opciones.map((o, i) => (
                  <button key={o.valor} autoFocus={i === 0} onClick={() => { pregunta.resolver(o.valor); setPregunta(null); }}
                    style={{ padding:"10px 14px", background: i === 0 ? "var(--mg-text)" : "var(--mg-surface)", border:"1px solid var(--mg-text)", borderRadius:8, color: i === 0 ? "var(--mg-on-ink)" : "var(--mg-text)", fontSize:13, fontWeight:600, cursor:"pointer", fontFamily:fuente, textAlign:"left" }}>{o.texto}</button>
                ))}
                <button onClick={() => responder(false)} style={{ padding:"9px 14px", background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:8, color:"var(--mg-text-2)", fontSize:13, cursor:"pointer", fontFamily:fuente }}>Cancelar</button>
              </div>
            ) : (
            <div style={{ display:"flex", justifyContent:"flex-end", gap:8, marginTop:20 }}>
              <button onClick={() => responder(false)} style={{ padding:"9px 16px", background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:8, color:"var(--mg-text-2)", fontSize:13, fontWeight:500, cursor:"pointer", fontFamily:fuente }}>Cancelar</button>
              <button autoFocus onClick={() => responder(true)} style={{ padding:"9px 16px", background:pregunta.peligro ? "var(--mg-bad)" : "var(--mg-text)", border:"none", borderRadius:8, color:"var(--mg-on-ink)", fontSize:13, fontWeight:600, cursor:"pointer", fontFamily:fuente }}>{pregunta.boton}</button>
            </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
