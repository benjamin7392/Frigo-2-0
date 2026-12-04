/* m-delivery.js — Interruptor del delivery: abre y cierra la página de pedidos (pedir.html) con un toque.
   Se guarda en estado/delivery: { abierto, hasta, ts, por }. La página de pedidos lo escucha en vivo.
   Si se olvidan de cerrarlo, se cierra solo a la hora de cierre del local (Ajustes › horario). */
let dlvEstado = null;

// Hasta cuándo queda abierto: la próxima hora de cierre (por defecto 02:00).
function dlvHasta() {
  const c = horaNum(ajuste("cierra", "")) ?? 2, ahora = new Date();
  const t = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate(), Math.floor(c), Math.round((c % 1) * 60));
  if (t.getTime() <= ahora.getTime() + 15 * 60000) t.setDate(t.getDate() + 1);
  return t.getTime();
}
const dlvAbierto = () => !!(dlvEstado && dlvEstado.abierto && Date.now() < (dlvEstado.hasta || 0));
const dlvHora = ts => { const d = new Date(ts); return pad(d.getHours()) + ":" + pad(d.getMinutes()); };

function dlvCambiar(abrir) {
  const dato = { abierto: abrir, hasta: abrir ? dlvHasta() : 0, ts: Date.now(), por: quienAtiende() || "" };
  dlvEstado = { ...(dlvEstado || {}), ...dato, id: "delivery" };   // se ve al instante, aunque no haya señal
  D.guardar("estado", "delivery", dato);
  notificar(abrir ? "Delivery abierto: la página toma pedidos" : "Delivery cerrado: la página dice que pasen por el local");
  pintar();
}

function dlvHoy() {
  if (typeof dia !== "undefined" && dia !== HOY()) return null;
  if (!puedeVender()) return null;
  dlvCss();
  const ab = dlvAbierto();
  return `<div class="card dlv${ab ? " on" : ""}">
    <div class="dlv-txt"><b>${ab ? "Delivery abierto" : "Delivery cerrado"}</b>
      <small>${ab ? "La página toma pedidos hasta las " + dlvHora(dlvEstado.hasta) + (dlvEstado.por ? ". Lo abrió " + esc(nomCorto(dlvEstado.por)) : "")
        : "La página de pedidos dice que pasen por el local"}</small></div>
    <button class="btn dlv-btn${ab ? " ghost" : ""}" onclick="dlvCambiar(${!ab})">${ab ? "Cerrar" : "Abrir"}</button></div>`;
}

function dlvCss() {
  if (document.getElementById("dlv-css")) return;
  const s = document.createElement("style"); s.id = "dlv-css";
  s.textContent = `
.dlv{display:flex;align-items:center;justify-content:space-between;gap:var(--s3);margin:0 0 var(--s2);box-shadow:inset 4px 0 0 var(--line2)}
.dlv.on{background:var(--ok-bg);box-shadow:inset 4px 0 0 var(--ok)}
.dlv.on b{color:var(--ok-t)}
.dlv-txt{min-width:0}
.dlv-txt b{display:block}
.dlv-txt small{display:block;color:var(--mute);font-size:var(--t-s)}
.dlv-btn{width:auto;flex:none;margin:0;min-width:110px;min-height:52px}`;
  document.head.appendChild(s);
}

window.FRIGO_MOD.push({
  nombre: "delivery",
  cols: { estado: {} },
  destinos: { estado: x => { dlvEstado = x.find(d => d.id === "delivery") || null; } },
  hoy: dlvHoy,
  alEncender: () => {
    // A la hora de cierre la tarjeta pasa sola a "cerrado".
    clearInterval(window.dlvReloj);
    window.dlvReloj = setInterval(() => { if (dlvEstado && dlvEstado.abierto && Date.now() >= dlvEstado.hasta && vista === "hoy") pintar(); }, 60000);
  },
});
