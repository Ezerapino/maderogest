// Elegir de qué estaciones imprimir la etiqueta (62 x 100 mm, Brother QL-800) con sus códigos de INICIO, PAUSA y FIN
import { useState } from "react";
import { avisar } from "../lib/avisos.js";
import { CerrarConAtras } from "../lib/atras.js";
import { imprimirEtiquetas, llevaEtiqueta, operarioDeEstacion } from "../lib/escaneo.js";
import { Icono } from "./Icono.jsx";

export function ModalEtiquetas({ obra, onClose }) {
  const stations = obra.stations || [];
  const [elegidas, setElegidas] = useState(() => new Set(stations.map((s, i) => llevaEtiqueta(s) ? i : null).filter(i => i !== null)));
  const cambiar = i => setElegidas(prev => { const n = new Set(prev); if (n.has(i)) n.delete(i); else n.add(i); return n; });
  const imprimir = indices => imprimirEtiquetas(obra, indices).catch(e => avisar(e.message || "No se pudieron armar las etiquetas.", { tipo: "error" }));
  const btn = { padding: "6px 12px", borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: "pointer", fontFamily: "'Inter', sans-serif", border: "1px solid var(--mg-line)", background: "var(--mg-surface-2)", color: "var(--mg-text)", whiteSpace: "nowrap" };

  return (
    <div onClick={e => e.target === e.currentTarget && onClose()} className="modal-fondo" style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.6)", backdropFilter: "blur(4px)", zIndex: 600, display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "24px 16px", overflowY: "auto" }}>
      <CerrarConAtras onClose={onClose} />
      <div className="modal-caja" style={{ background: "var(--mg-surface)", borderRadius: 14, width: "100%", maxWidth: 520, boxShadow: "0 24px 60px rgba(15,23,42,0.2)", fontFamily: "'Inter', sans-serif" }}>
        <div style={{ padding: "18px 22px", borderBottom: "1px solid var(--mg-surface-3)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <div>
            <h2 style={{ fontFamily: "'Sora', sans-serif", fontSize: 17, fontWeight: 700, color: "var(--mg-text)", margin: 0 }}>Etiquetas de estaciones</h2>
            <div style={{ fontSize: 12, color: "var(--mg-text-3)", marginTop: 3 }}>{obra.name} · una etiqueta de 62 × 100 mm por estación, con INICIO, PAUSA y FIN</div>
          </div>
          <button onClick={onClose} aria-label="Cerrar" style={{ background: "var(--mg-surface-2)", border: "1px solid var(--mg-line)", borderRadius: 8, width: 34, height: 34, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", color: "var(--mg-text-3)", flexShrink: 0 }}><Icono n="cerrar" /></button>
        </div>
        <div style={{ padding: "14px 22px" }}>
          {stations.map((s, i) => {
            const op = operarioDeEstacion(s);
            return (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: 10, padding: "9px 0", borderBottom: "1px solid var(--mg-surface-3)" }}>
                <label style={{ display: "flex", alignItems: "center", gap: 10, flex: 1, cursor: "pointer", minWidth: 0 }}>
                  <input type="checkbox" checked={elegidas.has(i)} onChange={() => cambiar(i)} style={{ width: 17, height: 17 }} />
                  <span style={{ minWidth: 0 }}>
                    <span style={{ fontSize: 14, fontWeight: 700, color: "var(--mg-text)" }}>{i + 1}. {s.name}</span>
                    {op && <span style={{ fontSize: 12, color: "var(--mg-text-3)" }}> · {op}</span>}
                    {!llevaEtiqueta(s) && <span style={{ display: "block", fontSize: 11, color: "var(--mg-text-4)" }}>Se completa sola al terminar Armado y embalado</span>}
                  </span>
                </label>
                <button onClick={() => imprimir([i])} style={btn} title={`Imprimir solo la etiqueta de ${s.name}`}><Icono n="imprimir" /> Solo esta</button>
              </div>
            );
          })}
          <div style={{ fontSize: 12, color: "var(--mg-text-3)", margin: "14px 0 4px", lineHeight: 1.5 }}>
            En la ventana de impresión elegí la <b>Brother QL-800</b>, papel <b>62 × 100 mm</b>, márgenes <b>Ninguno</b> y escala <b>100 %</b>.
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 12 }}>
            <button onClick={onClose} style={btn}>Cerrar</button>
            <button disabled={!elegidas.size} onClick={() => imprimir([...elegidas].sort((a, b) => a - b))}
              style={{ ...btn, background: elegidas.size ? "var(--mg-text)" : "var(--mg-line-strong)", border: "none", color: "var(--mg-on-ink)", cursor: elegidas.size ? "pointer" : "not-allowed" }}>
              <Icono n="imprimir" /> Imprimir {elegidas.size} etiqueta{elegidas.size === 1 ? "" : "s"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
