// Usuarios y WhatsApp
import { useState, useEffect } from "react";
import { avisar, confirmar } from "../lib/avisos.js";
import { crearUsuario, deleteUsuario, getUsuarios } from "../lib/datos.js";
import { diasRestantes } from "../lib/formato.js";
import { enviarWhatsApp } from "../lib/produccion.js";
import { CerrarConAtras } from "../lib/atras.js";
import { Icono } from "../components/Icono.jsx";

// ─── GESTIÓN USUARIOS ─────────────────────────────────────────────────────────
export function GestionUsuarios({ onClose }) {
  const [usuarios, setUsuarios] = useState([]);
  const [form, setForm] = useState({ nombre:"", email:"", password:"", rol:"operario" });
  const ROL_META = { admin: { label:"ADMIN", color:"var(--mg-text)", bg:"var(--mg-accent-soft)", border:"var(--mg-accent-soft)" }, operario: { label:"OPERARIO", color:"var(--mg-ok)", bg:"var(--mg-ok-soft)", border:"var(--mg-ok-line)" }, finanzas: { label:"FINANZAS", color:"var(--mg-violeta)", bg:"var(--mg-violeta-soft)", border:"var(--mg-violeta-line)" }, arquitecto: { label:"ARQUITECTO", color:"var(--mg-warn)", bg:"var(--mg-warn-soft)", border:"var(--mg-warn-line)" } };
  const [msg, setMsg] = useState(null);   // { ok, texto }
  const [guardando, setGuardando] = useState(false);
  useEffect(() => { getUsuarios().then(u => u && setUsuarios(u)).catch(() => {}); }, []);

  async function agregar() {
    if (!form.nombre || !form.email || !form.password) { setMsg({ ok: false, texto: "Completá todos los campos" }); return; }
    if (usuarios.find(u => u.email.toLowerCase() === form.email.toLowerCase())) { setMsg({ ok: false, texto: "Ya existe ese email" }); return; }
    if (form.password.length < 6) { setMsg({ ok: false, texto: "La contraseña debe tener al menos 6 caracteres" }); return; }
    setGuardando(true);
    try {
      const nuevo = await crearUsuario(form);
      setUsuarios(u => [...u, nuevo]);
      setForm({ nombre:"", email:"", password:"", rol:"operario" });
      setMsg({ ok: true, texto: "Usuario creado" });
      setTimeout(() => setMsg(null), 3000);
    } catch (e) { setMsg({ ok: false, texto: e.message }); }
    setGuardando(false);
  }

  async function eliminar(id) {
    if (!await confirmar("¿Eliminar este usuario?")) return;
    try { await deleteUsuario(id); setUsuarios(u => u.filter(x => x.id !== id)); } catch (e) { avisar(e.message, { tipo: "error" }); }
  }

  const si = { width:"100%", padding:"10px 13px", background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:8, color:"var(--mg-text)", fontFamily:"'Inter', sans-serif", fontSize:13, outline:"none", boxSizing:"border-box" };

  return (
    <div onClick={e => e.target === e.currentTarget && onClose()} className="modal-fondo" style={{ position:"fixed", inset:0, background:"rgba(15,23,42,0.6)", backdropFilter:"blur(4px)", zIndex:500, display:"flex", alignItems:"center", justifyContent:"center", padding:16 }}>
      <CerrarConAtras onClose={() => onClose()} />
      <div className="modal-caja" style={{ background:"var(--mg-surface)", borderRadius:14, width:"100%", maxWidth:480, maxHeight:"88vh", overflowY:"auto", boxShadow:"0 24px 60px rgba(15,23,42,0.2)" }}>
        <div style={{ padding:"20px 24px", borderBottom:"1px solid var(--mg-surface-3)", display:"flex", justifyContent:"space-between", alignItems:"center" }}>
          <h2 style={{ fontFamily:"'Sora', sans-serif", fontSize:17, fontWeight:700, color:"var(--mg-text)", margin:0 }}>Equipo</h2>
          <button onClick={onClose} style={{ background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:8, width:34, height:34, display:"flex", alignItems:"center", justifyContent:"center", cursor:"pointer", color:"var(--mg-text-3)", fontSize:16 }}><Icono n="cerrar" /></button>
        </div>
        <div style={{ padding:"16px 24px" }}>
          {usuarios.map(u => (
            <div key={u.id} style={{ display:"flex", alignItems:"center", gap:12, padding:"12px 14px", background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:10, marginBottom:8 }}>
              <div style={{ width:36, height:36, borderRadius:8, background: (ROL_META[u.rol]||ROL_META.operario).color, display:"flex", alignItems:"center", justifyContent:"center" }}>
                <svg style={{ color:"var(--mg-on-ink)" }} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
              </div>
              <div style={{ flex:1 }}>
                <div style={{ color:"var(--mg-text)", fontSize:14, fontWeight:600 }}>{u.nombre}</div>
                <div style={{ color:"var(--mg-text-4)", fontSize:12 }}>{u.email}</div>
              </div>
              <span style={{ fontSize:10, fontWeight:700, color: (ROL_META[u.rol]||ROL_META.operario).color, background: (ROL_META[u.rol]||ROL_META.operario).bg, border:`1px solid ${(ROL_META[u.rol]||ROL_META.operario).border}`, borderRadius:4, padding:"2px 8px" }}>
                {(ROL_META[u.rol]||ROL_META.operario).label}
              </span>
              {u.id !== "admin" && <button onClick={() => eliminar(u.id)} style={{ background:"none", border:"none", color:"var(--mg-line-strong)", cursor:"pointer", fontSize:15, padding:0 }}
                onMouseEnter={e => e.currentTarget.style.color="var(--mg-bad)"} onMouseLeave={e => e.currentTarget.style.color="var(--mg-line-strong)"}><Icono n="cerrar" /></button>}
            </div>
          ))}
          <div style={{ marginTop:20, paddingTop:20, borderTop:"1px solid var(--mg-surface-3)" }}>
            <h3 style={{ fontFamily:"'Sora', sans-serif", fontSize:14, fontWeight:700, color:"var(--mg-text)", margin:"0 0 14px" }}>Agregar usuario</h3>
            {[{label:"Nombre",key:"nombre",ph:"Nombre completo"},{label:"Email",key:"email",ph:"email@empresa.com"},{label:"Contraseña",key:"password",ph:"Contraseña"}].map(f => (
              <div key={f.key} style={{ marginBottom:10 }}>
                <label style={{ display:"block", fontSize:12, fontWeight:600, color:"var(--mg-text-2)", marginBottom:5 }}>{f.label}</label>
                <input style={si} placeholder={f.ph} value={form[f.key]} onChange={e => setForm(x => ({...x, [f.key]: e.target.value}))} />
              </div>
            ))}
            <div style={{ marginBottom:14 }}>
              <label style={{ display:"block", fontSize:12, fontWeight:600, color:"var(--mg-text-2)", marginBottom:5 }}>Rol</label>
              <select value={form.rol} onChange={e => setForm(x => ({...x, rol: e.target.value}))} style={si}>
                <option value="operario">Operario</option>
                <option value="admin">Admin</option>
                <option value="finanzas">Finanzas</option>
                <option value="arquitecto">Arquitecto</option>
              </select>
            </div>
            {msg && <div style={{ display:"flex", alignItems:"center", gap:8, padding:"9px 13px", borderRadius:8, background: msg.ok ? "var(--mg-ok-soft)" : "var(--mg-bad-soft)", border:`1px solid ${msg.ok ? "var(--mg-ok-line)" : "var(--mg-bad-line)"}`, color: msg.ok ? "var(--mg-ok)" : "var(--mg-bad)", fontSize:13, marginBottom:12 }}><Icono n={msg.ok ? "checkCirculo" : "alerta"} />{msg.texto}</div>}
            <button onClick={agregar} disabled={guardando} style={{ width:"100%", padding:"11px", background: guardando ? "var(--mg-text-4)" : "var(--mg-text)", border:"none", borderRadius:8, fontFamily:"'Inter', sans-serif", fontSize:14, fontWeight:600, color:"var(--mg-on-ink)", cursor: guardando ? "not-allowed" : "pointer" }}>
              {guardando ? "Guardando..." : "Agregar usuario"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}


// ─── CONFIG WHATSAPP ──────────────────────────────────────────────────────────
export function ConfigWhatsApp({ obras, onClose }) {
  const [numero, setNumero] = useState(() => { try { return localStorage.getItem("mg_wa_numero") || ""; } catch { return ""; } });
  const [saved, setSaved] = useState(false);
  function guardar() { localStorage.setItem("mg_wa_numero", numero); setSaved(true); setTimeout(() => setSaved(false), 2000); }

  const urgentes = obras.filter(o => o.estado !== "terminado" && diasRestantes(o.fecha) >= 0 && diasRestantes(o.fecha) <= 7).length;
  const proximas = obras.filter(o => o.estado !== "terminado" && diasRestantes(o.fecha) > 7 && diasRestantes(o.fecha) <= 21).length;

  return (
    <div onClick={e => e.target === e.currentTarget && onClose()} className="modal-fondo" style={{ position:"fixed", inset:0, background:"rgba(15,23,42,0.6)", backdropFilter:"blur(4px)", zIndex:500, display:"flex", alignItems:"center", justifyContent:"center", padding:16 }}>
      <CerrarConAtras onClose={() => onClose()} />
      <div className="modal-caja" style={{ background:"var(--mg-surface)", borderRadius:14, width:"100%", maxWidth:440, boxShadow:"0 24px 60px rgba(15,23,42,0.2)" }}>
        <div style={{ padding:"20px 24px", borderBottom:"1px solid var(--mg-surface-3)", display:"flex", justifyContent:"space-between", alignItems:"center" }}>
          <h2 style={{ fontFamily:"'Sora', sans-serif", fontSize:17, fontWeight:700, color:"var(--mg-text)", margin:0 }}>Alertas WhatsApp</h2>
          <button onClick={onClose} style={{ background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:8, width:34, height:34, display:"flex", alignItems:"center", justifyContent:"center", cursor:"pointer", color:"var(--mg-text-3)", fontSize:16 }}><Icono n="cerrar" /></button>
        </div>
        <div style={{ padding:"20px 24px" }}>
          <div className="grid-form" style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10, marginBottom:20 }}>
            <div style={{ background:"var(--mg-bad-soft)", border:"1px solid var(--mg-bad-line)", borderRadius:10, padding:14, textAlign:"center" }}>
              <div style={{ fontFamily:"'Sora', sans-serif", fontSize:28, fontWeight:800, color:"var(--mg-bad)" }}>{urgentes}</div>
              <div style={{ fontSize:11, color:"var(--mg-bad)", fontWeight:600, marginTop:4 }}>URGENTES</div>
            </div>
            <div style={{ background:"var(--mg-warn-soft)", border:"1px solid var(--mg-warn-line)", borderRadius:10, padding:14, textAlign:"center" }}>
              <div style={{ fontFamily:"'Sora', sans-serif", fontSize:28, fontWeight:800, color:"var(--mg-warn)" }}>{proximas}</div>
              <div style={{ fontSize:11, color:"var(--mg-warn)", fontWeight:600, marginTop:4 }}>PRÓXIMAS</div>
            </div>
          </div>
          <div style={{ marginBottom:16 }}>
            <label style={{ display:"block", fontSize:12, fontWeight:600, color:"var(--mg-text-2)", marginBottom:6 }}>Número de WhatsApp</label>
            <input value={numero} onChange={e => setNumero(e.target.value)} placeholder="5491112345678"
              style={{ width:"100%", padding:"10px 13px", background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:8, color:"var(--mg-text)", fontFamily:"'Inter', sans-serif", fontSize:14, outline:"none", boxSizing:"border-box" }} />
            <div style={{ fontSize:11, color:"var(--mg-text-4)", marginTop:5 }}>Código país + área + número, sin espacios ni +</div>
          </div>
          <button onClick={guardar} style={{ width:"100%", padding:"10px", background:"var(--mg-surface-2)", border:"1px solid var(--mg-line)", borderRadius:8, color: saved ? "var(--mg-ok)" : "var(--mg-text-2)", fontFamily:"'Inter', sans-serif", fontSize:13, fontWeight:600, cursor:"pointer", marginBottom:10 }}>
            {saved ? "Número guardado" : "Guardar número"}
          </button>
          <button onClick={() => { enviarWhatsApp(obras, numero); onClose(); }} style={{ width:"100%", padding:"12px", background:"#25D366", border:"none", borderRadius:8, fontFamily:"'Inter', sans-serif", fontSize:14, fontWeight:700, color:"var(--mg-on-ink)", cursor:"pointer" }}>
            Enviar resumen ahora
          </button>
        </div>
      </div>
    </div>
  );
}
