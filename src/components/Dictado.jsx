// Dictado por voz: un botón de micrófono al lado de un campo de texto. Lo que se dice se va escribiendo
// en el campo (después de lo que ya había). Usa el reconocimiento de voz del navegador (Chrome en
// Android y en la compu, Safari en iPhone); si el navegador no lo tiene, el botón no aparece y queda
// el micrófono del teclado del celular, que hace lo mismo.
import { useEffect, useRef, useState } from "react";
import { avisar } from "../lib/avisos.js";
import { apiFetch } from "../lib/datos.js";
import { Icono } from "./Icono.jsx";

const Reconocedor = typeof window !== "undefined" ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
export const hayDictado = !!Reconocedor;

// "coma", "punto seguido", "punto y aparte" y "nueva línea" se convierten en signos
function signos(t) {
  return t
    .replace(/\s*\bpunto y aparte\b\s*/gi, ".\n")
    .replace(/\s*\b(nueva línea|nueva linea|renglón nuevo|renglon nuevo)\b\s*/gi, "\n")
    .replace(/\s*\bpunto seguido\b\s*/gi, ". ")
    .replace(/\s*\bcoma\b\s*/gi, ", ")
    .replace(/(^|[.\n]\s*)([a-záéíóúñ])/g, (_, a, b) => a + b.toUpperCase());
}
// Lo dictado va después de lo escrito, con un espacio (o con mayúscula si arranca una oración)
function unir(previo, dicho) {
  const d = signos(dicho.trim());
  if (!d) return previo;
  if (!previo.trim()) return d.charAt(0).toUpperCase() + d.slice(1);
  const fin = previo.replace(/\s+$/, "");
  const nuevaOracion = /[.!?\n]$/.test(fin);
  return `${fin}${previo.endsWith("\n") ? "" : " "}${nuevaOracion ? d.charAt(0).toUpperCase() + d.slice(1) : d}`;
}

export function BotonDictado({ valor, onCambio, titulo = "Dictar por voz" }) {
  const [escuchando, setEscuchando] = useState(false);
  const rec = useRef(null);
  const sigue = useRef(false);     // el usuario no lo apagó: si el navegador corta por un silencio, se vuelve a prender
  const ultimo = useRef(valor);    // el texto del campo (incluido lo ya dictado)
  useEffect(() => { ultimo.current = valor; }, [valor]);
  useEffect(() => () => { sigue.current = false; rec.current?.abort(); }, []);

  function arrancar() {
    const r = new Reconocedor();
    r.lang = "es-AR";
    r.interimResults = true;
    r.continuous = false;   // en Android el modo continuo repite frases: se escucha de a una y se vuelve a prender
    const base = ultimo.current || "";
    r.onresult = e => {
      const dicho = Array.from(e.results).map(x => x[0].transcript).join(" ");
      const texto = unir(base, dicho);
      ultimo.current = texto;
      onCambio(texto);
    };
    r.onerror = e => {
      if (e.error === "no-speech" || e.error === "aborted") return;
      sigue.current = false;
      if (e.error === "not-allowed" || e.error === "service-not-allowed") avisar("El navegador no tiene permiso para usar el micrófono. Habilitalo en los permisos del sitio y probá de nuevo.", { tipo: "error" });
      else if (e.error === "network") avisar("El dictado necesita internet. Probá de nuevo con señal, o usá el micrófono del teclado.", { tipo: "error" });
      else avisar(`No se pudo usar el dictado (${e.error}).`, { tipo: "error" });
    };
    r.onend = () => {
      if (sigue.current) { try { arrancar(); return; } catch { /* si no se puede volver a prender, se apaga */ } }
      sigue.current = false;
      setEscuchando(false);
    };
    rec.current = r;
    r.start();
  }

  function alternar() {
    if (escuchando) { sigue.current = false; rec.current?.stop(); setEscuchando(false); return; }
    try { sigue.current = true; arrancar(); setEscuchando(true); }
    catch { sigue.current = false; avisar("No se pudo prender el micrófono.", { tipo: "error" }); }
  }

  if (!hayDictado) return null;
  return (
    <button type="button" onClick={alternar} title={escuchando ? "Dejar de dictar" : `${titulo}. Decí «coma», «punto seguido» o «punto y aparte» para los signos.`}
      aria-label={escuchando ? "Dejar de dictar" : titulo} aria-pressed={escuchando}
      style={{ display:"inline-flex", alignItems:"center", gap:6, padding:"6px 12px", borderRadius:99, cursor:"pointer", fontSize:12, fontWeight:600, fontFamily:"'Inter', sans-serif",
        border:`1px solid ${escuchando ? "var(--mg-bad-line)" : "var(--mg-line)"}`, background: escuchando ? "var(--mg-bad-soft)" : "var(--mg-surface-2)", color: escuchando ? "var(--mg-bad)" : "var(--mg-text-2)" }}>
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="9" y="2" width="6" height="12" rx="3" /><path d="M19 10v1a7 7 0 0 1-14 0v-1" /><path d="M12 18v4" />
      </svg>
      {escuchando ? <><span style={{ width:7, height:7, borderRadius:"50%", background:"var(--mg-bad)", animation:"pulso 1s ease-in-out infinite" }} /> Escuchando… tocá para terminar</> : "Dictar"}
    </button>
  );
}

// "Ordenar con IA": corrige lo que el dictado entendió mal, pone puntuación y arma una lista si hay varias tareas.
// No inventa ni saca datos; el texto anterior se recupera con "Deshacer".
export function BotonOrdenarIA({ valor, onCambio, campo }) {
  const [ordenando, setOrdenando] = useState(false);
  const corto = (valor || "").trim().length < 15;
  async function ordenar() {
    const previo = valor;
    setOrdenando(true);
    try {
      const { texto } = await apiFetch("/api/ordenar-texto", { method: "POST", body: JSON.stringify({ texto: previo, campo }) });
      if (texto && texto !== previo) { onCambio(texto); avisar("Texto ordenado. Revisalo antes de guardar.", { tipo: "ok", deshacer: () => onCambio(previo) }); }
    } catch (e) { avisar(`No se pudo ordenar el texto: ${e.message}`, { tipo: "error" }); }
    setOrdenando(false);
  }
  return (
    <button type="button" onClick={ordenar} disabled={ordenando || corto} title={corto ? "Escribí o dictá algo primero" : "Corrige el dictado, pone puntuación y lo deja prolijo, sin inventar nada"}
      style={{ display:"inline-flex", alignItems:"center", gap:6, padding:"6px 12px", borderRadius:99, fontSize:12, fontWeight:600, fontFamily:"'Inter', sans-serif",
        border:"1px solid var(--mg-violeta-line)", background:"var(--mg-violeta-soft)", color:"var(--mg-violeta)", cursor: ordenando ? "wait" : corto ? "not-allowed" : "pointer", opacity: corto ? 0.5 : 1 }}>
      <Icono n="ia" tam={14} /> {ordenando ? "Ordenando…" : "Ordenar con IA"}
    </button>
  );
}

// Etiqueta de un campo de texto con los botones de dictar y de ordenar con IA a la derecha
export function EtiquetaConDictado({ texto, valor, onCambio, campo }) {
  return (
    <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", gap:8, marginBottom:6, flexWrap:"wrap" }}>
      <label style={{ fontSize:12, fontWeight:600, color:"var(--mg-text-2)" }}>{texto}</label>
      <span style={{ display:"flex", gap:6, flexWrap:"wrap" }}>
        <BotonDictado valor={valor} onCambio={onCambio} titulo={`Dictar: ${texto.toLowerCase()}`} />
        {campo && <BotonOrdenarIA valor={valor} onCambio={onCambio} campo={campo} />}
      </span>
    </div>
  );
}
