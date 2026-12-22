// Botón del usuario en el encabezado: abre un menú con el tema (claro / oscuro / sistema),
// la gestión de usuarios (solo admin) y cerrar sesión.
import { useEffect, useRef, useState } from "react";
import { Icono } from "./Icono.jsx";
import { TEMAS, useTema } from "../lib/tema.js";

const ROLES = {
  admin:      { etiqueta: "ADMIN",      fondo: "var(--mg-text)",    color: "var(--mg-on-ink)", chip: ["var(--mg-accent-strong)", "var(--mg-accent-soft)", "var(--mg-accent-line)"] },
  finanzas:   { etiqueta: "FINANZAS",   fondo: "var(--mg-violeta)", color: "var(--mg-on-ink)", chip: ["var(--mg-violeta)", "var(--mg-violeta-soft)", "var(--mg-violeta-line)"] },
  arquitecto: { etiqueta: "ARQUITECTO", fondo: "var(--mg-warn)",    color: "var(--mg-on-ink)", chip: ["var(--mg-warn-strong)", "var(--mg-warn-soft)", "var(--mg-warn-line)"] },
  colocador:  { etiqueta: "COLOCADOR",  fondo: "var(--mg-violeta)", color: "var(--mg-on-ink)", chip: ["var(--mg-violeta)", "var(--mg-violeta-soft)", "var(--mg-violeta-line)"] },
};

// Íconos del selector de tema (sol, luna, pantalla)
function IconoTema({ id }) {
  const p = { width: 16, height: 16, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true };
  if (id === "claro") return <svg {...p}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>;
  if (id === "oscuro") return <svg {...p}><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>;
  return <svg {...p}><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></svg>;
}

export function SelectorTema() {
  const [tema, elegir] = useTema();
  return (
    <div className="selector-tema" role="group" aria-label="Tema">
      {TEMAS.map(t => (
        <button key={t.id} type="button" aria-pressed={tema === t.id} onClick={() => elegir(t.id)}
          title={t.id === "sistema" ? "Sigue la configuración de la computadora o el celular" : `Modo ${t.nombre.toLowerCase()}`}>
          <IconoTema id={t.id} />{t.nombre}
        </button>
      ))}
    </div>
  );
}

export function MenuUsuario({ sesion, onUsuarios, onSalir }) {
  const [abierto, setAbierto] = useState(false);
  const ref = useRef(null);
  const rol = ROLES[sesion.rol];
  const nombre = (sesion.nombre || "").trim();
  const iniciales = nombre.split(/\s+/).slice(0, 2).map(p => p[0] || "").join("").toUpperCase() || "?";

  // Se cierra al tocar afuera o con Escape
  useEffect(() => {
    if (!abierto) return;
    const fuera = e => { if (ref.current && !ref.current.contains(e.target)) setAbierto(false); };
    const tecla = e => { if (e.key === "Escape") setAbierto(false); };
    document.addEventListener("pointerdown", fuera);
    document.addEventListener("keydown", tecla);
    return () => { document.removeEventListener("pointerdown", fuera); document.removeEventListener("keydown", tecla); };
  }, [abierto]);

  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button type="button" onClick={() => setAbierto(a => !a)} aria-expanded={abierto} aria-haspopup="menu" title="Tu usuario, tema y opciones"
        style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 10px 5px 5px", background: "var(--mg-surface-2)", border: "1px solid var(--mg-line)", borderRadius: 10, cursor: "pointer", fontFamily: "'Inter', sans-serif", color: "var(--mg-text)" }}>
        <span style={{ width: 28, height: 28, borderRadius: 8, background: rol?.fondo || "var(--mg-ok)", color: rol?.color || "var(--mg-on-ink)", display: "grid", placeItems: "center", fontFamily: "'Sora', sans-serif", fontSize: 11, fontWeight: 700 }}>{iniciales}</span>
        <span className="solo-escritorio" style={{ fontSize: 13, fontWeight: 600 }}>{nombre.split(" ")[0]}</span>
        {rol && <span className="solo-escritorio" style={{ fontSize: 10, fontWeight: 700, letterSpacing: 0.4, padding: "1px 6px", borderRadius: 5, color: rol.chip[0], background: rol.chip[1], border: `1px solid ${rol.chip[2]}` }}>{rol.etiqueta}</span>}
        <svg className="solo-escritorio" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ opacity: 0.5, transform: abierto ? "rotate(180deg)" : "none", transition: "transform .15s" }}><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {abierto && (
        <div className="menu-usuario" role="menu">
          <div style={{ padding: "2px 4px 4px" }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: "var(--mg-text)" }}>{nombre}</div>
            {sesion.email && <div style={{ fontSize: 12, color: "var(--mg-text-3)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{sesion.email}</div>}
          </div>
          <div className="titulo-menu">Tema</div>
          <SelectorTema />
          <hr />
          {onUsuarios && <button type="button" role="menuitem" className="item-menu" onClick={() => { setAbierto(false); onUsuarios(); }}><Icono n="persona" tam={16} /> Usuarios y permisos</button>}
          <button type="button" role="menuitem" className="item-menu" onClick={() => { setAbierto(false); onSalir(); }}><Icono n="salir" tam={16} /> Cerrar sesión</button>
        </div>
      )}
    </div>
  );
}
