// Pantalla de ingreso: la marca AIXA a la izquierda (arriba en el celular) y el formulario a la derecha
import { useState } from "react";
import { perfilDeSesion, supabase } from "../lib/datos.js";
import { LOGO_AIXA } from "../lib/formato.js";
import { SelectorTema } from "./MenuUsuario.jsx";

export function Login({ onLogin }) {
  const [email, setEmail] = useState("");
  const [pass, setPass] = useState("");
  const [verPass, setVerPass] = useState(false);
  const [error, setError] = useState("");
  const [cargando, setCargando] = useState(false);

  async function handleLogin(e) {
    e?.preventDefault();
    if (!email || !pass) { setError("Completá email y contraseña."); return; }
    setCargando(true);
    try {
      const { data, error: authError } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password: pass });
      if (authError) { setError(/invalid/i.test(authError.message) ? "Email o contraseña incorrectos." : authError.message); setCargando(false); return; }
      onLogin(await perfilDeSesion(data.session));
    } catch {
      setError("Error de conexión. Verificá tu internet.");
      setCargando(false);
    }
  }

  const label = { display:"block", fontSize:12, fontWeight:600, color:"var(--mg-text-2)", marginBottom:6 };
  const inputStyle = { width:"100%", height:46, padding:"0 14px", background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:10, color:"var(--mg-text)", fontFamily:"'Inter', sans-serif", fontSize:14, outline:"none", boxSizing:"border-box", transition:"border-color 0.15s" };

  return (
    <div className="ingreso">
      <section className="ingreso-marca">
        <div>
          <img src={LOGO_AIXA} alt="AIXA" />
          <h1>Gestión de obras, de punta a punta.</h1>
          <p>Entregas, producción en el taller, materiales y avance de obra en un solo lugar.</p>
          <div className="ingreso-modulos" aria-hidden="true">
            <span style={{ "--c":"var(--aixa-celeste)" }}>Entregas</span>
            <span style={{ "--c":"var(--aixa-naranja)" }}>Producción</span>
            <span style={{ "--c":"var(--aixa-verde)" }}>Materiales</span>
            <span style={{ "--c":"#A9B1BB" }}>Avance de obra</span>
          </div>
        </div>
        <div className="ingreso-pie">Obras Grupo Aixa S.A. · MaderoGest</div>
      </section>

      <section className="ingreso-form">
        <div className="ingreso-tema" style={{ width:210 }}><SelectorTema /></div>
        <form className="ingreso-caja" onSubmit={handleLogin} noValidate>
          <div>
            <h2 style={{ fontFamily:"'Sora', sans-serif", fontSize:24, fontWeight:700, color:"var(--mg-text)", margin:"0 0 4px" }}>Ingresá a MaderoGest</h2>
            <p style={{ fontSize:14, color:"var(--mg-text-3)", margin:0 }}>Usá tu email y contraseña de la empresa.</p>
          </div>
          <div>
            <label htmlFor="ingreso-email" style={label}>Email</label>
            <input id="ingreso-email" type="email" autoComplete="username" value={email} placeholder="tu@empresa.com"
              onChange={e => { setEmail(e.target.value); setError(""); }} style={inputStyle} />
          </div>
          <div>
            <label htmlFor="ingreso-pass" style={label}>Contraseña</label>
            <div style={{ position:"relative" }}>
              <input id="ingreso-pass" type={verPass ? "text" : "password"} autoComplete="current-password" value={pass} placeholder="••••••••"
                onChange={e => { setPass(e.target.value); setError(""); }} style={{ ...inputStyle, paddingRight:84 }} />
              <button type="button" onClick={() => setVerPass(v => !v)} aria-pressed={verPass}
                style={{ position:"absolute", right:6, top:6, height:34, padding:"0 10px", border:"none", borderRadius:7, background:"transparent", color:"var(--mg-text-2)", fontSize:12, fontWeight:600, cursor:"pointer", fontFamily:"'Inter', sans-serif" }}>
                {verPass ? "Ocultar" : "Mostrar"}
              </button>
            </div>
          </div>
          {error && (
            <div role="alert" style={{ padding:"10px 14px", background:"var(--mg-bad-soft)", border:"1px solid var(--mg-bad-line)", borderRadius:10, color:"var(--mg-bad)", fontSize:13 }}>{error}</div>
          )}
          <button type="submit" disabled={cargando}
            style={{ width:"100%", height:48, background: cargando ? "var(--mg-text-4)" : "var(--mg-text)", border:"none", borderRadius:10, fontFamily:"'Inter', sans-serif", fontSize:14, fontWeight:700, color:"var(--mg-on-ink)", cursor: cargando ? "not-allowed" : "pointer", letterSpacing:0.2, transition:"opacity 0.15s" }}
            onMouseEnter={e => !cargando && (e.currentTarget.style.opacity = "0.88")}
            onMouseLeave={e => (e.currentTarget.style.opacity = "1")}>
            {cargando ? "Verificando..." : "Ingresar →"}
          </button>
          <p style={{ fontSize:12, color:"var(--mg-text-4)", textAlign:"center", margin:0 }}>¿Olvidaste la contraseña? Pedísela al administrador.</p>
        </form>
      </section>
    </div>
  );
}
