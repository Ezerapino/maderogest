// Modo claro / oscuro / según el sistema. Cada usuario lo elige en su menú y queda guardado en esa
// computadora o celular. Los colores están en index.css como variables (--mg-...): el modo oscuro solo
// cambia sus valores con html[data-tema="oscuro"]. Los PDFs, etiquetas e impresiones no usan estas
// variables y salen siempre en claro.
import { useEffect, useState } from "react";

const CLAVE = "maderogest-tema";
export const TEMAS = [
  { id: "claro", nombre: "Claro" },
  { id: "oscuro", nombre: "Oscuro" },
  { id: "sistema", nombre: "Sistema" },
];
// Color de la barra del navegador en el celular (el del encabezado)
const COLOR_BARRA = { claro: "#FFFFFF", oscuro: "#161A1F" };

export function temaGuardado() {
  try { const t = localStorage.getItem(CLAVE); return TEMAS.some(x => x.id === t) ? t : "sistema"; }
  catch { return "sistema"; }
}
const sistema = () => window.matchMedia?.("(prefers-color-scheme: dark)");
export const temaEfectivo = (t = temaGuardado()) => (t === "sistema" ? (sistema()?.matches ? "oscuro" : "claro") : t);

export function aplicarTema(t = temaGuardado()) {
  const ef = temaEfectivo(t);
  const html = document.documentElement;
  html.dataset.tema = ef;
  html.style.colorScheme = ef === "oscuro" ? "dark" : "light";
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", COLOR_BARRA[ef]);
}

export function elegirTema(t) {
  try { localStorage.setItem(CLAVE, t); } catch { /* sin almacenamiento: vale para esta visita */ }
  aplicarTema(t);
  window.dispatchEvent(new CustomEvent("tema-cambiado", { detail: t }));
}

// Se llama una vez al arrancar: si está en "Sistema", sigue los cambios del teléfono o de Windows
export function seguirSistema() {
  aplicarTema();
  sistema()?.addEventListener?.("change", () => { if (temaGuardado() === "sistema") aplicarTema("sistema"); });
}

// [tema elegido, elegir] para el selector
export function useTema() {
  const [tema, setTema] = useState(temaGuardado);
  useEffect(() => {
    const f = e => setTema(e.detail || temaGuardado());
    window.addEventListener("tema-cambiado", f);
    return () => window.removeEventListener("tema-cambiado", f);
  }, []);
  return [tema, elegirTema];
}
