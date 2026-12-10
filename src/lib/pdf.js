// PDF que se abren para imprimir
import { avisar, confirmar } from "./avisos.js";
import { getAgregados, imgToBase64 } from "./datos.js";
import { LOGO_AIXA, diasRestantes, fmtDateAixa, fmtDurAixa, formatDate } from "./formato.js";
import { ESTADOS_MAT, detalleFaltante, resumenMateriales } from "./materiales.js";
import { ESTADO_LABELS, minutosEnPausa, normalizarMuebles, obraProgressAixa } from "./produccion.js";

// Si con este cambio quedaron todas las estaciones completas, ofrece el informe de cierre
export function ofrecerInformeCierre(guardada) {
  if (!guardada?.stations?.length || !guardada.stations.every(s => s.status === 'done')) return;
  setTimeout(async () => {
    if (await confirmar("¡Todas las estaciones completadas!\n¿Deseas generar el informe de cierre de obra?", { boton: "Generar informe", peligro: false })) {
      generarInformeCierre(guardada);
    }
  }, 400);
}

// ─── PDF: INFORME DE CIERRE DE OBRA ───────────────────────────────────────────
export function generarInformeCierre(obra) {
  const st = obra.stations || [];
  const pct = obraProgressAixa(obra);
  const totalDias = obra.start_date && obra.due_date ? Math.max(0, Math.floor((new Date(obra.due_date) - new Date(obra.start_date)) / 86400000)) : 0;
  const completedDate = (() => {
    const done = st.filter(s => s.end_date).map(s => new Date(s.end_date));
    return done.length ? new Date(Math.max(...done)) : new Date();
  })();
  const realDias = obra.start_date ? Math.max(0, Math.floor((completedDate - new Date(obra.start_date)) / 86400000)) : 0;
  const diffDias = realDias - totalDias;
  const cumplimiento = diffDias <= 0;
  const stDur = st.map(s => {
    let days = 0;
    if (s.start_date && s.end_date) days = Math.max(0, Math.floor((new Date(s.end_date) - new Date(s.start_date)) / 86400000));
    else if (s.start_date) days = Math.max(0, Math.floor((new Date() - new Date(s.start_date)) / 86400000));
    return { ...s, days };
  });
  const maxSt = stDur.reduce((a, b) => b.days > a.days ? b : a, stDur[0]);
  const avgD = stDur.length ? (stDur.reduce((a, s) => a + s.days, 0) / stDur.length).toFixed(1) : 0;
  const blocked = st.filter(s => s.status === 'blocked');
  const clarifs = obra.clarifications || [];
  const maxDays = Math.max(...stDur.map(s => s.days), 1);
  const barsHTML = stDur.map(s => {
    const w = Math.max(3, (s.days / maxDays) * 100);
    const color = s === maxSt ? '#DC2626' : s.status === 'done' ? '#059669' : s.status === 'blocked' ? '#DC2626' : '#D97706';
    return `<div style="display:flex;align-items:center;margin-bottom:8px"><div style="width:180px;font-size:12px;color:#475569;font-weight:600;flex-shrink:0">${s.name}</div><div style="flex:1;background:#f1f5f9;border-radius:4px;height:22px"><div style="height:22px;border-radius:4px;background:${color};width:${w}%;display:flex;align-items:center;justify-content:flex-end;padding-right:8px"><span style="font-size:11px;color:#fff;font-weight:700">${s.days}d</span></div></div></div>`;
  }).join('');
  const timelineHTML = stDur.map((s, i) => {
    const sl = {done:'Completado',active:'En progreso',blocked:'Bloqueado',pending:'Pendiente'}[s.status];
    const sc = {done:'#059669',active:'#D97706',blocked:'#DC2626',pending:'#94A3B8'}[s.status];
    return `<div style="display:flex;gap:12px;padding:10px 0;border-bottom:1px solid #f1f5f9"><div style="width:28px;height:28px;border-radius:50%;background:${sc};display:flex;align-items:center;justify-content:center;color:#fff;font-size:12px;font-weight:700;flex-shrink:0">${i+1}</div><div style="flex:1"><div style="font-weight:600;font-size:13px;color:#1e293b">${s.name}</div><div style="font-size:11px;color:#64748b">${sl} · ${s.days} días${s.start_date ? ` · ${fmtDateAixa(s.start_date)}` : ''}${s.end_date ? ` → ${fmtDateAixa(s.end_date)}` : ''}</div>${s.operario || s.start_time || s.end_time || s.duration_min != null ? `<div style="font-size:11px;color:#475569">${s.operario ? `Operario: ${s.operario}` : ''}${s.operario && (s.start_time || s.end_time || s.duration_min != null) ? ' · ' : ''}${s.start_time || s.end_time ? `${s.start_time || '—'} → ${s.end_time || '—'}` : ''}${s.duration_min != null ? ` (${fmtDurAixa(s.duration_min)}${minutosEnPausa(s) ? `, sin ${fmtDurAixa(minutosEnPausa(s))} de pausa` : ''})` : ''}</div>` : ''}${s.note ? `<div style="font-size:11px;color:#94a3b8;margin-top:3px;font-style:italic">"${s.note}"</div>` : ''}</div></div>`;
  }).join('');

  const html = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><title>Informe de Cierre – ${obra.name}</title>
<style>@page{margin:20mm 15mm}body{font-family:'Segoe UI',system-ui,sans-serif;color:#1e293b;margin:0;font-size:13px;line-height:1.5}
.cover{background:linear-gradient(135deg,#1A2B4A 0%,#2563EB 100%);color:#fff;padding:48px}.cover h1{font-size:28px;margin:0 0 6px;font-weight:800}.cover .sub{font-size:14px;opacity:.8;margin-bottom:24px}
.cover-grid{display:flex;gap:24px;flex-wrap:wrap}.cover-item{background:rgba(255,255,255,.12);border-radius:10px;padding:14px 20px;min-width:140px}.cover-item .lbl{font-size:10px;text-transform:uppercase;letter-spacing:1px;opacity:.7;margin-bottom:4px}.cover-item .val{font-size:18px;font-weight:700}
.body{padding:32px 48px}.sec{margin-bottom:32px}.sec-t{font-size:11px;text-transform:uppercase;letter-spacing:2px;color:#94a3b8;border-bottom:2px solid #e2e8f0;padding-bottom:8px;margin-bottom:16px;font-weight:700}
.verdict{padding:20px;border-radius:12px;margin-bottom:32px;font-size:15px;font-weight:700;display:flex;align-items:center;gap:12px}
.v-ok{background:#ecfdf5;border:2px solid #a7f3d0;color:#059669}.v-bad{background:#fef2f2;border:2px solid #fecaca;color:#dc2626}
.kpi-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin-bottom:32px}.kpi{background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:16px;text-align:center}.kpi .num{font-size:28px;font-weight:800;line-height:1}.kpi .txt{font-size:11px;color:#64748b;margin-top:4px;text-transform:uppercase;letter-spacing:.5px}
.rec{background:#fffbeb;border-left:4px solid #d97706;padding:14px 18px;border-radius:0 10px 10px 0;margin-bottom:10px;font-size:13px}
.footer{margin-top:40px;padding-top:16px;border-top:1px solid #e2e8f0;display:flex;justify-content:space-between;font-size:11px;color:#94a3b8}</style></head><body>
<div class="cover">
  <div style="font-size:13px;letter-spacing:2px;text-transform:uppercase;opacity:.6;margin-bottom:16px">Obras Grupo Aixa S.A.</div>
  <h1>Informe de Cierre de Obra</h1>
  <div class="sub">${obra.name}${obra.client ? ` — ${obra.client}` : ''}</div>
  <div class="cover-grid">
    <div class="cover-item"><div class="lbl">Inicio</div><div class="val">${fmtDateAixa(obra.start_date)}</div></div>
    <div class="cover-item"><div class="lbl">Entrega pactada</div><div class="val">${fmtDateAixa(obra.due_date)}</div></div>
    <div class="cover-item"><div class="lbl">Completada</div><div class="val">${completedDate.toLocaleDateString('es-AR',{day:'2-digit',month:'short',year:'numeric'})}</div></div>
    <div class="cover-item"><div class="lbl">Progreso</div><div class="val">${pct}%</div></div>
  </div>
</div>
<div class="body">
  <div class="verdict ${cumplimiento ? 'v-ok' : 'v-bad'}">${cumplimiento ? 'OBRA COMPLETADA DENTRO DEL PLAZO' : `OBRA COMPLETADA CON ${Math.abs(diffDias)} DÍA${Math.abs(diffDias)!==1?'S':''} DE RETRASO`}</div>
  <div class="kpi-grid">
    <div class="kpi"><div class="num" style="color:#2563EB">${totalDias}</div><div class="txt">Días planificados</div></div>
    <div class="kpi"><div class="num" style="color:${cumplimiento?'#059669':'#DC2626'}">${realDias}</div><div class="txt">Días reales</div></div>
    <div class="kpi"><div class="num" style="color:#D97706">${avgD}</div><div class="txt">Promedio x etapa</div></div>
    <div class="kpi"><div class="num" style="color:#DC2626">${blocked.length}</div><div class="txt">Bloqueos</div></div>
  </div>
  <div class="sec"><div class="sec-t">Duración por estación (días)</div>${barsHTML}</div>
  <div class="sec"><div class="sec-t">Cuello de botella principal</div>
    <div style="background:#fef2f2;border:1px solid #fecaca;border-radius:10px;padding:16px">
      <div style="font-size:16px;font-weight:700;color:#dc2626;margin-bottom:4px">${maxSt.name}</div>
      <div style="font-size:13px;color:#64748b">${maxSt.days} días — <strong style="color:#dc2626">${((maxSt.days / Math.max(realDias,1)) * 100).toFixed(0)}%</strong> del tiempo total</div>
      ${maxSt.note ? `<div style="margin-top:6px;font-size:12px;color:#94a3b8;font-style:italic">"${maxSt.note}"</div>` : ''}</div></div>
  <div class="sec"><div class="sec-t">Línea de tiempo</div>${timelineHTML}</div>
  ${clarifs.length > 0 ? `<div class="sec"><div class="sec-t">Aclaraciones (${clarifs.length})</div>${clarifs.map(c => `<div style="background:#f8fafc;border:1px solid #e2e8f0;border-left:3px solid #d97706;border-radius:0 8px 8px 0;padding:12px 16px;margin-bottom:8px"><div style="font-weight:600;font-size:13px">${c.title}</div>${c.station?`<div style="font-size:11px;color:#2563eb">${c.station}</div>`:''}${c.detail?`<div style="font-size:12px;color:#64748b;margin-top:4px">${c.detail}</div>`:''}</div>`).join('')}</div>` : ''}
  <div class="sec"><div class="sec-t">Recomendaciones</div>
    ${maxSt.days > avgD * 1.5 ? `<div class="rec"><strong>${maxSt.name}</strong> excedió significativamente el promedio (${maxSt.days}d vs ${avgD}d). Reforzar personal o revisar procesos.</div>` : ''}
    ${blocked.length > 0 ? `<div class="rec">Se registraron <strong>${blocked.length} bloqueo(s)</strong>: ${blocked.map(b=>b.name).join(', ')}. Revisar causas.</div>` : ''}
    ${!cumplimiento ? `<div class="rec">Entrega con <strong>${Math.abs(diffDias)} día(s) de retraso</strong>. Evaluar si el plazo fue realista.</div>` : ''}
    ${clarifs.length > 2 ? `<div class="rec"><strong>${clarifs.length} aclaraciones</strong> registradas. Posible falta de claridad en el alcance inicial.</div>` : ''}
    ${cumplimiento && blocked.length === 0 ? `<div class="rec" style="background:#ecfdf5;border-left-color:#059669">Completada a tiempo y sin bloqueos. Excelente gestión.</div>` : ''}
  </div>
  <div class="footer"><span>Obras Grupo Aixa S.A. — Informe automático</span><span>${new Date().toLocaleDateString("es-AR",{day:"2-digit",month:"long",year:"numeric"})}</span></div>
</div></body></html>`;
  const win = window.open("", "_blank");
  if (win) { win.document.write(html); win.document.close(); setTimeout(() => win.print(), 600); }
}


// ─── DOCUMENTOS PARA IMPRIMIR (Entregas, Avance de Obra, Materiales) ──────────
// Todos con la misma base: encabezado blanco con el logo y la franja de colores de AIXA, tipografía Inter
// (Arial si no está), datos en grilla, tablas con líneas finas y el mismo pie. Pensados para leerse
// también impresos en blanco y negro: los estados van en texto, sin etiquetas de colores.
const AIXA = { verde: "#3BB34A", naranja: "#F8AB13", celeste: "#3CC2DA", tinta: "#111318" };
const escHTML = t => String(t ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const hoyLargo = () => new Date().toLocaleDateString("es-AR", { day: "2-digit", month: "long", year: "numeric" });

let logoB64 = null;
async function logoAixa() {
  if (!logoB64) logoB64 = await imgToBase64(`${window.location.origin}${LOGO_AIXA}`);
  return logoB64 || `${window.location.origin}${LOGO_AIXA}`;
}

const CSS_DOC = `
@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap');
*{box-sizing:border-box}
html,body{margin:0;padding:0}
body{font-family:'Inter','Helvetica Neue',Arial,sans-serif;color:#1F2329;font-size:12px;line-height:1.5;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.hoja{max-width:820px;margin:0 auto;padding:0 0 24px}
.hoja.ancha{max-width:none}
.enc{display:flex;align-items:center;gap:16px;padding:22px 0 16px}
.enc img{width:52px;height:52px;border-radius:2px;display:block}
.enc .emp{flex:1;min-width:0}
.enc .emp b{display:block;font-size:13px;font-weight:700;color:${AIXA.tinta};letter-spacing:.2px}
.enc .emp span{display:block;font-size:10.5px;color:#6B7280}
.enc .doc{text-align:right}
.enc .doc b{display:block;font-size:11px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;color:${AIXA.tinta}}
.enc .doc span{display:block;font-size:10.5px;color:#6B7280}
.franja{height:4px;display:flex}
.franja i{flex:1}
.franja i:nth-child(1){background:${AIXA.verde}}.franja i:nth-child(2){background:${AIXA.naranja}}.franja i:nth-child(3){background:${AIXA.celeste}}
h1{font-size:22px;font-weight:700;color:${AIXA.tinta};margin:22px 0 2px;letter-spacing:-.2px;line-height:1.25}
.sub{font-size:12px;color:#4B5563;margin:0 0 18px}
.datos{display:grid;grid-template-columns:repeat(var(--cols,4),1fr);border:1px solid #D9DDE2;border-radius:4px;margin-bottom:22px}
.datos div{padding:9px 12px;border-right:1px solid #D9DDE2}
.datos div:last-child{border-right:0}
.datos small{display:block;font-size:9.5px;font-weight:600;letter-spacing:.8px;text-transform:uppercase;color:#6B7280;margin-bottom:2px}
.datos strong{font-size:13px;font-weight:600;color:${AIXA.tinta}}
h2{font-size:10.5px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;color:${AIXA.tinta};margin:24px 0 8px;padding-bottom:6px;border-bottom:1.5px solid ${AIXA.tinta}}
h2 em{font-style:normal;font-weight:500;color:#6B7280;letter-spacing:.4px;text-transform:none;margin-left:6px}
table{width:100%;border-collapse:collapse}
th{font-size:9.5px;font-weight:700;letter-spacing:.7px;text-transform:uppercase;color:#4B5563;text-align:left;padding:7px 8px;border-bottom:1px solid #B8BEC6;background:#F3F4F6}
td{padding:7px 8px;border-bottom:1px solid #E5E7EB;vertical-align:top}
tr{page-break-inside:avoid;break-inside:avoid}
td.num,th.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
td.chk{width:34px;text-align:center}
.casilla{display:inline-block;width:14px;height:14px;border:1.2px solid #4B5563;border-radius:2px}
.gris{color:#6B7280}
.peq{font-size:10.5px}
.vacio{color:#6B7280;font-style:italic;padding:8px 0}
.nota{border-left:3px solid #B8BEC6;padding:8px 12px;margin:16px 0;background:#F7F8F9;white-space:pre-line}
.nota b{display:block;font-size:9.5px;letter-spacing:.8px;text-transform:uppercase;color:#4B5563;margin-bottom:2px}
.aviso{border:1px solid #D9DDE2;border-left:3px solid ${AIXA.tinta};padding:9px 12px;margin:0 0 18px}
.aviso b{display:block;margin-bottom:3px}
.estado{font-weight:600;white-space:nowrap}
.estado.ok{color:#1F7A2E}.estado.warn{color:#8A5A00}.estado.bad{color:#B42318}.estado.info{color:#0B6378}
.firmas{display:flex;gap:48px;margin-top:56px;page-break-inside:avoid}
.firmas div{flex:1;border-top:1px solid ${AIXA.tinta};padding-top:6px;font-size:10px;letter-spacing:.8px;text-transform:uppercase;color:#4B5563}
.fotos{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.fotos figure{margin:0;border:1px solid #D9DDE2;page-break-inside:avoid;break-inside:avoid}
.fotos img{display:block;width:100%;max-height:110mm;object-fit:contain;background:#F3F4F6}
.fotos figcaption{font-size:9.5px;color:#6B7280;padding:4px 8px;border-top:1px solid #E5E7EB}
.pie{display:flex;justify-content:space-between;margin-top:32px;padding-top:8px;border-top:1px solid #D9DDE2;font-size:9.5px;color:#6B7280}
@page{size:A4;margin:14mm 14mm 14mm}
@page ancha{size:A4 landscape;margin:10mm}
.hoja.ancha{page:ancha}
@media screen{body{background:#E5E7EB}.hoja{background:#fff;padding:0 28px 28px;margin:16px auto;box-shadow:0 1px 6px rgba(0,0,0,.15)}.hoja.ancha{max-width:1120px}}
`;

// Abre la ventana ya (si no, el navegador la bloquea) y devuelve con qué completarla
function abrirDocumento() {
  const win = window.open("", "_blank");
  if (!win) { avisar("El navegador bloqueó la ventana del PDF. Permití las ventanas emergentes para MaderoGest.", { tipo: "aviso" }); return null; }
  win.document.write(`<p style="font-family:Arial,sans-serif;color:#6B7280;padding:40px">Preparando el documento…</p>`);
  return win;
}
// Arma la hoja con el encabezado de AIXA y la imprime cuando cargó la tipografía
async function escribirDocumento(win, { titulo, tipo, nombre, sub, datos = [], cuerpo, ancha = false }) {
  const logo = await logoAixa();
  const html = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><title>${escHTML(titulo)}</title><style>${CSS_DOC}</style></head><body>
<div class="hoja${ancha ? " ancha" : ""}">
  <div class="enc"><img src="${logo}" alt="AIXA"><div class="emp"><b>Obras Grupo Aixa S.A.</b><span>MaderoGest · Gestión de obras</span></div>
    <div class="doc"><b>${escHTML(tipo)}</b><span>${hoyLargo()}</span></div></div>
  <div class="franja"><i></i><i></i><i></i></div>
  <h1>${escHTML(nombre)}</h1>${sub ? `<p class="sub">${escHTML(sub)}</p>` : ""}
  ${datos.length ? `<div class="datos" style="--cols:${datos.length}">${datos.map(d => `<div><small>${escHTML(d[0])}</small><strong>${escHTML(d[1])}</strong></div>`).join("")}</div>` : ""}
  ${cuerpo}
  <div class="pie"><span>Obras Grupo Aixa S.A. · ${escHTML(tipo)}</span><span>Generado el ${hoyLargo()}</span></div>
</div></body></html>`;
  win.document.open();
  win.document.write(html);
  win.document.close();
  const imprimir = () => setTimeout(() => win.print(), 250);
  try { (win.document.fonts?.ready || Promise.resolve()).then(imprimir, imprimir); } catch { imprimir(); }
}

// ─── ENTREGA: orden de entrega con casillas para tildar y firmas ──────────────
export async function generarPDF(obra) {
  const win = abrirDocumento();
  if (!win) return;
  const dias = obra.fecha ? diasRestantes(obra.fecha) : null;
  let agregados = [];
  try { agregados = await getAgregados(obra.id) || []; } catch (e) { console.error("No se pudieron leer los agregados:", e); }
  const muebles = normalizarMuebles(obra.muebles || []);
  const unidades = muebles.reduce((a, m) => a + (Number(m.cantidad) || 1), 0);
  const plazo = obra.estado === "terminado" ? "Entregada" : dias == null ? "Sin fecha" : dias < 0 ? `Vencida hace ${-dias} día${dias === -1 ? "" : "s"}` : dias === 0 ? "Hoy" : `En ${dias} día${dias === 1 ? "" : "s"}`;
  const filasMuebles = muebles.map(m => `<tr><td>${escHTML(m.nombre)}${m.tanda ? ` <span class="gris peq">· ${escHTML(m.tanda)}</span>` : ""}</td><td class="num">${Number(m.cantidad) || 1}</td><td class="chk"><span class="casilla"></span></td></tr>`).join("");
  const filasAgregados = agregados.map(a => `<tr><td>${escHTML(a.articulo)}</td><td class="num">${escHTML(a.cantidad)}${a.unidad ? ` ${escHTML(a.unidad)}` : ""}</td><td class="chk"><span class="casilla"></span></td></tr>`).join("");
  const cuerpo = `
  <h2>Muebles<em>${muebles.length} ítem${muebles.length !== 1 ? "s" : ""} · ${unidades} unidad${unidades !== 1 ? "es" : ""}</em></h2>
  ${muebles.length ? `<table><thead><tr><th>Mueble</th><th class="num">Cant.</th><th class="chk">OK</th></tr></thead><tbody>${filasMuebles}</tbody></table>` : `<p class="vacio">Sin muebles cargados.</p>`}
  <h2>Agregados<em>${agregados.length} ítem${agregados.length !== 1 ? "s" : ""}</em></h2>
  ${agregados.length ? `<table><thead><tr><th>Artículo</th><th class="num">Cant.</th><th class="chk">OK</th></tr></thead><tbody>${filasAgregados}</tbody></table>` : `<p class="vacio">Sin agregados.</p>`}
  ${obra.notas ? `<div class="nota"><b>Notas</b>${escHTML(obra.notas)}</div>` : ""}
  <div class="firmas"><div>Responsable de entrega</div><div>Recibí conforme (cliente)</div><div>Aclaración y fecha</div></div>`;
  await escribirDocumento(win, {
    titulo: `Orden de entrega – ${obra.nombre}`, tipo: "Orden de entrega", nombre: obra.nombre,
    datos: [["Lugar", obra.lugar || "—"], ["Fecha de entrega", obra.fecha ? formatDate(obra.fecha) : "Sin fecha"], ["Plazo", plazo], ["Estado", ESTADO_LABELS[obra.estado] || "—"]],
    cuerpo,
  });
}

// ─── AVANCE DE OBRA: un día de trabajo con sus fotos ──────────────────────────
export async function generarPDFDiaAvance(obra, dia) {
  const win = abrirDocumento();
  if (!win) return;
  const archivos = dia.archivos || [];
  const esFoto = f => /\.(jpg|jpeg|png|gif|webp|heic)$/i.test(f.name || "");
  const fotos = (await Promise.all(archivos.filter(esFoto).map(async f => { const b64 = await imgToBase64(f.url); return b64 ? { ...f, b64 } : null; }))).filter(Boolean);
  const otros = archivos.filter(f => !esFoto(f));
  const cuerpo = `
  <h2>Trabajo realizado</h2>
  <table><tbody>
    <tr><td style="width:140px" class="gris">Operarios</td><td>${escHTML(dia.operarios || "—")}</td></tr>
    <tr><td class="gris">Detalle</td><td style="white-space:pre-line">${escHTML(dia.detalle || "—")}</td></tr>
  </tbody></table>
  <h2>Fotos<em>${fotos.length}</em></h2>
  ${fotos.length ? `<div class="fotos">${fotos.map(f => `<figure><img src="${f.b64}" alt=""><figcaption>${escHTML(f.name)}</figcaption></figure>`).join("")}</div>` : `<p class="vacio">Sin fotos para este día.</p>`}
  ${otros.length ? `<h2>Otros archivos<em>${otros.length}</em></h2><table><tbody>${otros.map(f => `<tr><td>${escHTML(f.name)}</td></tr>`).join("")}</tbody></table>` : ""}`;
  await escribirDocumento(win, {
    titulo: `Avance de obra – ${obra.nombre} – ${dia.fecha ? formatDate(dia.fecha) : ""}`, tipo: "Avance de obra", nombre: obra.nombre, sub: obra.direccion || "",
    datos: [["Fecha del día", dia.fecha ? formatDate(dia.fecha) : "—"], ["Entrega pactada", obra.fecha_entrega ? formatDate(obra.fecha_entrega) : "—"], ["Estado de la obra", obra.finalizada ? "Finalizada" : "En curso"]],
    cuerpo,
  });
}

// ─── MATERIALES: lista completa con su estado (hoja apaisada) ─────────────────
const CLASE_ESTADO_MAT = { stock: "info", recibido: "ok", pedido: "warn", parcial: "bad", pendiente: "bad", pedir_compras: "bad" };
export async function generarPDFMateriales(lista, entrega) {
  const win = abrirDocumento();
  if (!win) return;
  const items = lista.items || [];
  const r = resumenMateriales(items);
  const filas = items.map(it => {
    const est = it.estado || "pendiente";
    const medidas = [it.largo && `L ${it.largo}`, it.ancho && `An ${it.ancho}`, it.espesor && `Esp ${it.espesor}`].filter(Boolean).join(" × ");
    const seg = [it.orden_pedido && `Ped. ${it.orden_pedido}`, it.numero_remito && `Rem. ${it.numero_remito}`].filter(Boolean).map(escHTML).join("<br>");
    const estTxt = est === "parcial" && it.cantidad_recibida ? `Llegó ${it.cantidad_recibida} de ${it.cantidad || "?"}` : ESTADOS_MAT[est];
    return `<tr>
      <td><b style="font-weight:600">${escHTML(it.nombre || "—")}</b>${it.notas ? `<div class="gris peq">${escHTML(it.notas)}</div>` : ""}</td>
      <td>${escHTML(it.tipo || "—")}</td>
      <td class="num">${escHTML([it.cantidad, it.unidad].filter(Boolean).join(" ") || "—")}</td>
      <td>${escHTML(medidas || "—")}</td>
      <td>${escHTML([it.color, it.terminacion].filter(Boolean).join(" · ") || "—")}</td>
      <td>${escHTML([it.marca, it.proveedor].filter(Boolean).join(" / ") || "—")}</td>
      <td><span class="estado ${CLASE_ESTADO_MAT[est] || ""}">${escHTML(estTxt)}</span></td>
      <td class="peq">${seg || "—"}</td>
    </tr>`;
  }).join("");
  const faltantes = !items.length ? "" : r.completo
    ? `<div class="aviso"><b>Están todos los materiales</b>${r.stock} en stock y ${r.recibidos} recibidos.</div>`
    : `<div class="aviso"><b>Faltan materiales</b>
        ${r.faltaPedir.length ? `<div><span class="gris">Falta pedir (${r.faltaPedir.length}):</span> ${r.faltaPedir.map(i => escHTML(detalleFaltante(i))).join(" · ")}</div>` : ""}
        ${r.faltaRecibir.length ? `<div><span class="gris">Falta recibir (${r.faltaRecibir.length}):</span> ${r.faltaRecibir.map(i => escHTML(detalleFaltante(i))).join(" · ")}</div>` : ""}</div>`;
  const cuerpo = `
  ${faltantes}
  ${lista.notas ? `<div class="nota"><b>Notas</b>${escHTML(lista.notas)}</div>` : ""}
  <h2>Materiales<em>${items.length} ítem${items.length !== 1 ? "s" : ""}</em></h2>
  ${items.length ? `<table><thead><tr><th>Descripción</th><th>Tipo</th><th class="num">Cantidad</th><th>Medidas</th><th>Color / terminación</th><th>Marca / proveedor</th><th>Estado</th><th>Pedido / remito</th></tr></thead><tbody>${filas}</tbody></table>` : `<p class="vacio">Sin materiales cargados.</p>`}`;
  await escribirDocumento(win, {
    titulo: `Materiales – ${lista.obra_nombre}`, tipo: "Lista de materiales", nombre: lista.obra_nombre, sub: lista.obra_lugar || "", ancha: true,
    datos: [["Ítems", String(items.length)], ["En stock", String(r.stock)], ["Recibidos", String(r.recibidos)], ["Falta pedir", String(r.faltaPedir.length)], ["Falta recibir", String(r.faltaRecibir.length)], ["Entrega", entrega?.fecha ? fmtDateAixa(entrega.fecha) : "—"]],
    cuerpo,
  });
}
