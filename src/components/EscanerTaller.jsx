// Escucha la pistola de códigos de barras en cualquier pantalla: registra el inicio o el fin de la
// estación, abre la obra en Avance de Producción y muestra un cartel grande con sonido.
import { useEffect, useRef, useState } from "react";
import { ErrorEscaneo, deshacerEscaneo, encolarEscaneo, enviarPendientes, esErrorDeRed, escaneosPendientes, leerCodigo, registrarEscaneo } from "../lib/escaneo.js";
import { fmtDurAixa } from "../lib/formato.js";
import { Icono } from "./Icono.jsx";

// La pistola tipea muy rápido: si entre letra y letra pasan más de 60 ms es una persona
const MAX_ENTRE_TECLAS = 60;

function sonar(tipo) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const notas = tipo === "ok" ? [[1046, 0, 0.18]] : tipo === "aviso" ? [[660, 0, 0.15], [660, 0.22, 0.15]] : [[220, 0, 0.25], [180, 0.32, 0.35]];
    for (const [f, desde, dura] of notas) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = tipo === "error" ? "square" : "sine"; o.frequency.value = f;
      g.gain.setValueAtTime(0.25, ctx.currentTime + desde);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + desde + dura);
      o.connect(g); g.connect(ctx.destination);
      o.start(ctx.currentTime + desde); o.stop(ctx.currentTime + desde + dura + 0.05);
    }
    setTimeout(() => ctx.close(), 1500);
  } catch { /* sin sonido */ }
}

export function EscanerTaller({ sesion, onAbrir }) {
  const [cartel, setCartel] = useState(null);   // { tipo, titulo, obra, detalle, resultado }
  const [pendientes, setPendientes] = useState(() => escaneosPendientes().length);
  const cola = useRef(Promise.resolve());       // un escaneo detrás del otro
  const cierre = useRef(null);
  const ref = useRef({ sesion, onAbrir });
  useEffect(() => { ref.current = { sesion, onAbrir }; }, [sesion, onAbrir]);

  function mostrar(c, segundos = 8) {
    clearTimeout(cierre.current);
    setCartel(c); sonar(c.tipo);
    cierre.current = setTimeout(() => setCartel(null), segundos * 1000);
  }

  async function procesar(codigo) {
    const cuando = new Date();
    const { sesion, onAbrir } = ref.current;
    try {
      const r = await registrarEscaneo(codigo, cuando, sesion);
      const accion = r.accion === "I" ? "INICIADA" : "TERMINADA";
      mostrar({ tipo: r.tipo, titulo: r.cambio ? `${r.estacion} — ${accion}` : r.estacion, obra: r.obraNombre,
        linea: r.cambio ? [r.hora, r.operario, r.duracion != null && fmtDurAixa(r.duracion)].filter(Boolean).join(" · ") : "",
        detalle: [r.detalle, r.listo && "LISTO PARA ENTREGAR también quedó completada."].filter(Boolean).join(" "), resultado: r.cambio ? r : null });
      onAbrir(r.obraId);
    } catch (e) {
      if (esErrorDeRed(e)) {
        encolarEscaneo(codigo, cuando); setPendientes(escaneosPendientes().length);
        mostrar({ tipo: "aviso", titulo: "SIN CONEXIÓN", detalle: "El escaneo quedó guardado en esta PC con su hora y se va a registrar solo cuando vuelva internet." });
      } else {
        mostrar({ tipo: "error", titulo: "NO SE REGISTRÓ", detalle: e instanceof ErrorEscaneo ? e.message : `Error: ${e.message || e}` }, 15);
      }
    }
  }

  // Lectura de la pistola (funciona como un teclado que tipea el código y aprieta Enter)
  useEffect(() => {
    let buf = "", primero = 0, ultimo = 0, timer = null;
    const esEscaneo = () => buf.length >= 12 && (ultimo - primero) / (buf.length - 1) < MAX_ENTRE_TECLAS && leerCodigo(buf);
    const tomar = () => {
      const codigo = buf; buf = "";
      // Si había un campo de texto con el foco, el código se tipeó ahí: se saca el foco
      const a = document.activeElement;
      if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) a.blur();
      cola.current = cola.current.then(() => procesar(codigo));
    };
    const alTeclear = e => {
      const ahora = performance.now();
      if (e.key === "Enter" || e.key === "Tab") {
        clearTimeout(timer);
        if (esEscaneo()) { e.preventDefault(); e.stopPropagation(); tomar(); }
        buf = "";
        return;
      }
      if (e.key.length !== 1 || e.ctrlKey || e.altKey || e.metaKey) return;
      if (ahora - ultimo > MAX_ENTRE_TECLAS * 2) { buf = ""; primero = ahora; }
      buf += e.key; ultimo = ahora;
      // Por si la pistola no manda Enter al final
      clearTimeout(timer);
      timer = setTimeout(() => { if (esEscaneo()) tomar(); else buf = ""; }, 150);
    };
    window.addEventListener("keydown", alTeclear, true);
    return () => { window.removeEventListener("keydown", alTeclear, true); clearTimeout(timer); };
    // procesar solo usa refs y funciones de estado, que no cambian
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Escaneos guardados sin internet: se mandan al volver la conexión (y cada 30 s por las dudas)
  useEffect(() => {
    const enviar = () => {
      if (!escaneosPendientes().length) return;
      cola.current = cola.current.then(async () => {
        const hechos = await enviarPendientes(ref.current.sesion);
        setPendientes(escaneosPendientes().length);
        if (hechos.length) ref.current.onAbrir(hechos[hechos.length - 1].obraId);
      });
    };
    enviar();
    window.addEventListener("online", enviar);
    const intervalo = setInterval(enviar, 30000);
    return () => { window.removeEventListener("online", enviar); clearInterval(intervalo); };
  }, []);

  useEffect(() => () => clearTimeout(cierre.current), []);

  async function deshacer() {
    const r = cartel?.resultado;
    if (!r) return;
    try {
      await deshacerEscaneo(r, ref.current.sesion);
      mostrar({ tipo: "aviso", titulo: "ESCANEO DESHECHO", obra: r.obraNombre, detalle: r.cambios.length > 1 ? `${r.cambios.map(c => c.nombre).join(" y ")} quedaron como estaban antes.` : `La estación ${r.estacion} quedó como estaba antes.` }, 5);
      ref.current.onAbrir(r.obraId);
    } catch (e) { mostrar({ tipo: "error", titulo: "NO SE PUDO DESHACER", detalle: e.message || String(e) }, 10); }
  }

  const colores = { ok: ["var(--mg-ok)", "var(--mg-ok-soft)"], aviso: ["var(--mg-warn)", "var(--mg-warn-soft)"], error: ["var(--mg-bad)", "var(--mg-bad-soft)"] };
  const [color, fondo] = colores[cartel?.tipo] || colores.ok;
  const btn = { padding: "12px 22px", borderRadius: 10, fontSize: 15, fontWeight: 700, cursor: "pointer", fontFamily: "'Inter', sans-serif" };

  return <>
    {pendientes > 0 && (
      <div role="status" style={{ position: "fixed", left: 16, bottom: 16, zIndex: 900, padding: "8px 14px", borderRadius: 99, background: "var(--mg-warn)", color: "var(--mg-on-ink)", fontSize: 13, fontWeight: 700, boxShadow: "0 4px 14px rgba(15,23,42,0.25)" }}>
        <Icono n="alerta" /> {pendientes} escaneo{pendientes === 1 ? "" : "s"} sin enviar (falta internet)
      </div>
    )}
    {cartel && (
      <div onClick={() => setCartel(null)} style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(15,23,42,0.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
        <div role="alert" onClick={e => e.stopPropagation()} style={{ background: fondo, border: `4px solid ${color}`, borderRadius: 18, padding: "28px 32px", width: "100%", maxWidth: 640, textAlign: "center", boxShadow: "0 24px 60px rgba(15,23,42,0.35)", fontFamily: "'Inter', sans-serif" }}>
          <div style={{ fontSize: 56, color, lineHeight: 1 }}><Icono n={cartel.tipo === "ok" ? "checkCirculo" : cartel.tipo === "aviso" ? "alertaCirculo" : "cerrar"} tam={56} /></div>
          <div style={{ fontFamily: "'Sora', sans-serif", fontSize: 34, fontWeight: 800, color, textTransform: "uppercase", marginTop: 10, lineHeight: 1.15 }}>{cartel.titulo}</div>
          {cartel.obra && <div style={{ fontSize: 24, fontWeight: 700, color: "var(--mg-text)", marginTop: 10, textTransform: "uppercase" }}>{cartel.obra}</div>}
          {cartel.linea && <div style={{ fontSize: 22, color: "var(--mg-text-2)", marginTop: 6 }}>{cartel.linea}</div>}
          {cartel.detalle && <div style={{ fontSize: 17, color: "var(--mg-text-2)", marginTop: 12 }}>{cartel.detalle}</div>}
          <div style={{ display: "flex", gap: 10, justifyContent: "center", marginTop: 22, flexWrap: "wrap" }}>
            {cartel.resultado && <button onClick={deshacer} style={{ ...btn, background: "var(--mg-surface)", border: "1px solid var(--mg-line-strong)", color: "var(--mg-text-2)" }}><Icono n="deshacer" /> Deshacer (fue un error)</button>}
            <button onClick={() => setCartel(null)} style={{ ...btn, background: color, border: "none", color: "var(--mg-on-ink)" }}>OK</button>
          </div>
        </div>
      </div>
    )}
  </>;
}
