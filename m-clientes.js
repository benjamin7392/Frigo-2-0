/* m-clientes.js — Clientes de la página de pedidos y sus puntos.
   El cliente no tiene usuario: lo identifica su celular. Los puntos se suman cuando el local
   cobra el pedido (Pedidos › Entregado), nunca cuando el cliente lo manda.
   - clientes/{celular}: nombre, puntos, compras, gastado, última compra y los "tokens" de sus celulares.
   - movpuntos/{id}: cada suma (p_<pedido>) y cada canje (c_<hora>), para las cuentas del mes.
   - tarjetas/{token}: lo único que ve el cliente (nombre y puntos). Se lee con el token, sin listar. */
let CL = [], MV = [], cliAbierto = null, cliBusca = "", cliListo = { cl: false, mv: false };

const CLI_DEF = { cadaPesos: 100, multiplicador: [[3, 2], [7, 1.5], [14, 1.2]], premios: [], prueba: true };
const cliCfg = () => ({ ...CLI_DEF, ...((window.FRIGO && window.FRIGO.puntos) || {}) });
// Celular de 10 números (código de área + número), sin 0, sin 15 y sin +54 9.
function cliTel(t) {
  let d = String(t || "").replace(/\D/g, "");
  if (d.startsWith("549")) d = d.slice(3); else if (d.startsWith("54")) d = d.slice(2);
  if (d.startsWith("0")) d = d.slice(1);
  return d.length === 10 ? d : "";
}
// Multiplicador por volver rápido (según la compra anterior). Dos compras el mismo día: la segunda no multiplica.
function cliMult(c, ts, dia) {
  if (!c || !c.ultima || c.ultimaDia === dia || ts <= c.ultima) return 1;
  const dias = (ts - c.ultima) / 86400000;
  for (const [d, m] of cliCfg().multiplicador) if (dias <= d) return m;
  return 1;
}
const cliPuntos = (totalCent, mult) => Math.round(Math.floor(pesos(totalCent) / cliCfg().cadaPesos) * mult);
const cliPrimerNombre = n => String(n || "").trim().split(/\s+/)[0].slice(0, 30);
const cliMesDesde = () => HOY().slice(0, 8) + "01";

// Lo que ve el cliente en la página de pedidos: una por cada celular suyo (token) y una por su número ("c" + celular),
// así ve sus puntos aunque pida desde otro teléfono. Solo el nombre de pila y los puntos.
function cliTarjetas(c) {
  const t = { nombre: cliPrimerNombre(c.nombre), puntos: c.puntos, ultima: c.ultima || 0, ultimaDia: c.ultimaDia || "" };
  [...(c.tokens || []), "c" + c.tel].forEach(id => D.guardar("tarjetas", id, t));
}

/* ---------- sumar puntos ----------
   5.13: los puntos se suman solos apenas el pedido de la página llega a la app (cualquier celular del local
   con la app abierta), sin esperar a que lo cobren. Si el pedido se cancela, se restan.
   Los puntos del cliente se recalculan siempre desde sus movimientos: dos celulares a la vez no los duplican. */
const CLI_DESDE = "2026-12-03";             // pedidos de la página desde el lanzamiento
const cliEnCurso = new Set();
let cliSinReglas = false;
const cliEsPermiso = e => /permission|insufficient/i.test(String(e && (e.code || e.message) || ""));
function cliFalla(e) {
  console.error("puntos", e);
  if (cliEsPermiso(e) && !cliSinReglas) { cliSinReglas = true; if (esDueno()) notificar("Los puntos no se pueden guardar: faltan pegar las reglas nuevas de Firebase"); pintar(); }
}
// Movimientos de un cliente: en la nube se piden todos (no solo los últimos 2 meses).
async function cliMovsDe(tel) {
  if (enNube()) {
    const s = await firebase.firestore().collection("movpuntos").where("tel", "==", tel).get();
    return s.docs.map(d => ({ ...d.data(), id: d.id }));
  }
  return MV.filter(m => m.tel === tel);
}
async function cliRecalcular(tel, extra = {}) {
  const movs = await cliMovsDe(tel), c = CL.find(x => x.id === tel) || {};
  const anulados = new Set(movs.filter(m => m.tipo === "anulado").map(m => m.ref));
  const compras = movs.filter(m => m.tipo === "suma" && !anulados.has(m.id));
  const ult = compras.sort((a, b) => a.ts - b.ts)[compras.length - 1];
  const tokens = [...new Set([...(c.tokens || []), ...(extra.token ? [extra.token] : [])])].slice(-5);
  const nuevo = {
    tel, nombre: String(extra.nombre || c.nombre || "").trim().slice(0, 60),
    puntos: Math.max(0, movs.reduce((a, m) => a + (+m.pts || 0), 0)),
    compras: compras.length, gastado: compras.reduce((a, m) => a + (m.monto || 0), 0),
    ultima: ult ? ult.ts : 0, ultimaDia: ult ? ult.dia : "", tokens, alta: c.alta || Date.now(),
  };
  CL = [...CL.filter(x => x.id !== tel), { ...nuevo, id: tel }];
  await D.guardar("clientes", tel, nuevo);
  cliTarjetas(nuevo);
  return nuevo;
}
// Suma los puntos de un pedido de la página (una sola vez por pedido).
async function cliAcreditar(p, monto) {
  const tel = cliTel(p.telefono), id = "p_" + p.id;
  if (!tel || !(monto > 0) || p.estado === "cancelado" || cliSinReglas) return;
  if (MV.some(m => m.id === id) || cliEnCurso.has(id)) return;
  cliEnCurso.add(id);
  try {
    if (D.modo === "cloud" && D.uno) { try { if (await D.uno("movpuntos", id)) return; } catch (e) { return; } }   // sin señal: después
    const c = CL.find(x => x.id === tel) || {};
    const ts = +p.ts || Date.now(), dia = p.dia || HOY();
    const mult = cliMult(c, ts, dia), pts = cliPuntos(monto, mult);
    const tok = /^[A-Za-z0-9]{16,40}$/.test(p.token || "") ? p.token : "";
    const mov = { tel, dia, ts, tipo: "suma", pedido: String(p.numero || ""), monto, pts, mult, por: quien || "" };
    MV = [...MV, { ...mov, id }];
    await D.guardar("movpuntos", id, mov);
    const n = await cliRecalcular(tel, { nombre: p.nombre, token: tok });
    if (vista === "clientes" || vista === "pedidos") pintar();
    return n;
  } catch (e) { MV = MV.filter(m => m.id !== id); cliFalla(e); }
  finally { cliEnCurso.delete(id); }
}
// Lo llama entregarPedido al cobrar: si ya se sumó al llegar, no hace nada.
async function cliSumar(p, total) { return cliAcreditar(p, total); }
// Pedido cancelado: se restan sus puntos.
async function cliAnular(p) {
  const id = "p_" + p.id, m = MV.find(x => x.id === id);
  if (!m || MV.some(x => x.ref === id)) return;
  try {
    const mov = { tel: m.tel, dia: HOY(), ts: Date.now(), tipo: "anulado", ref: id, pts: -(+m.pts || 0), monto: 0, por: quien || "" };
    MV = [...MV, { ...mov, id: "a_" + p.id }];
    await D.guardar("movpuntos", "a_" + p.id, mov);
    await cliRecalcular(m.tel);
  } catch (e) { cliFalla(e); }
}
// Revisa los pedidos de la página que llegaron y suma lo que falte.
function cliRevisarPedidos(lista) {
  if (!D || !puedeVender() || cliSinReglas || !cliListo.cl || !cliListo.mv || typeof totalPedido !== "function") return;
  (lista || PD).filter(p => p && p.dia >= CLI_DESDE && p.estado !== "cancelado" && cliTel(p.telefono) && !MV.some(m => m.id === "p_" + p.id))
    .sort((a, b) => (a.ts || 0) - (b.ts || 0))
    .reduce((cadena, p) => cadena.then(() => {
      const items = itemsDelLocal(p);
      const monto = items.some(i => i.desconocido) ? (+p.total || 0) : totalPedido(p);
      return cliAcreditar(p, monto);
    }), Promise.resolve());
  (lista || PD).filter(p => p && p.estado === "cancelado" && MV.some(m => m.id === "p_" + p.id) && !MV.some(m => m.ref === "p_" + p.id)).forEach(cliAnular);
}
// Una vez por sesión, el dueño repasa los pedidos desde el lanzamiento (los que ya no están en la lista de hoy).
let cliRepasado = false;
async function cliRepasar() {
  if (cliRepasado || !esDueno() || !D || !D.traer) return;
  cliRepasado = true;
  try { cliRevisarPedidos(await D.traer("pedidos", CLI_DESDE, HOY())); }
  catch (e) { cliRepasado = false; }
}

// Lee un ticket de la página pegado desde WhatsApp y completa celular, nombre, total y fecha.
function cliLeerTicket(t) {
  const m = (re) => (String(t).match(re) || [])[1];
  const cel = m(/Celular:\s*([+\d ()-]{8,})/i), nom = m(/Nombre:\s*(.+)/i), tot = m(/TOTAL:\s*\$\s*([\d.,]+)/i), f = String(t).match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (cel) $("#cm-tel").value = cel.trim();
  if (nom) $("#cm-nom").value = nom.trim();
  if (tot) $("#cm-monto").value = tot.replace(/\./g, "");
  if (f) $("#cm-dia").value = f[3] + "-" + f[2] + "-" + f[1];
}
// Compra cargada a mano (para los pedidos que llegaron solo por WhatsApp).
async function cliCargarMano() {
  const tel = cliTel($("#cm-tel").value), nombre = $("#cm-nom").value.trim(), monto = cent($("#cm-monto").value), dia = $("#cm-dia").value || HOY();
  if (!tel) { notificar("El celular tiene que tener 10 números (código de área + número)"); return; }
  if (!(monto > 0)) { notificar("Escribí cuánto pagó"); return; }
  const [a, m, d] = dia.split("-").map(Number), ts = new Date(a, m - 1, d, 21, 0).getTime();
  const c = CL.find(x => x.id === tel) || {}, mult = cliMult(c, ts, dia), pts = cliPuntos(monto, mult), id = "m_" + tel + "_" + Date.now();
  try {
    const mov = { tel, dia, ts, tipo: "suma", pedido: "a mano", monto, pts, mult, por: quien || "" };
    MV = [...MV, { ...mov, id }];
    await D.guardar("movpuntos", id, mov);
    await cliRecalcular(tel, { nombre: nombre || c.nombre });
    ["cm-tel", "cm-nom", "cm-monto"].forEach(i => { const e = $("#" + i); if (e) e.value = ""; });
    notificar((nombre || c.nombre || tel) + " sumó " + pts + " puntos");
    pintar();
  } catch (e) { MV = MV.filter(x => x.id !== id); cliFalla(e); }
}

function cliCanjear(tel, k) {
  const c = CL.find(x => x.id === tel), pr = cliCfg().premios[k];
  if (!c || !pr || (c.puntos || 0) < pr[1]) return;
  seguro(`¿Canjear ${pr[0]} por ${pr[1]} puntos? Le quedan ${(c.puntos || 0) - pr[1]}.`, async () => {
    const ahora = Date.now(), mov = { tel, dia: HOY(), ts: ahora, tipo: "canje", premio: pr[0], pts: -pr[1], por: quienAtiende() };
    try {
      MV = [...MV, { ...mov, id: "c_" + tel + "_" + ahora }];
      await D.guardar("movpuntos", "c_" + tel + "_" + ahora, mov);
      await cliRecalcular(tel);
    } catch (e) { cliFalla(e); return; }
    notificar("Canjeado: " + pr[0] + ". Entregáselo sin cobrar.");
    pintar();
  });
}

function cliLinkPuntos(c) {
  const t = (c.tokens || [])[c.tokens ? c.tokens.length - 1 : 0];
  const url = "https://frigo-pedidos.github.io/" + (t ? "?t=" + t : "");
  const txt = `¡Hola ${cliPrimerNombre(c.nombre)}! Tenés ${c.puntos || 0} puntos en Frigo. Mirá tus premios acá: ${url}\nSomos originales, somos Frigo`;
  return "https://wa.me/549" + c.tel + "?text=" + encodeURIComponent(txt);
}

// Compras del período por cliente (sumas de puntos = pedidos cobrados).
function cliDelPeriodo(movs) {
  const m = new Map();
  movs.filter(x => x.tipo === "suma").forEach(x => { const a = m.get(x.tel) || { n: 0, plata: 0, pts: 0 }; a.n++; a.plata += x.monto || 0; a.pts += x.pts || 0; m.set(x.tel, a); });
  return m;
}

function cliVista() {
  cliCss();
  const cfg = cliCfg(), mes = cliDelPeriodo(MV.filter(x => x.dia >= cliMesDesde()));
  const tot = [...mes.values()].reduce((a, x) => ({ n: a.n + x.n, plata: a.plata + x.plata }), { n: 0, plata: 0 });
  const enMano = CL.reduce((a, c) => a + (c.puntos || 0), 0);
  const q = cliBusca.trim().toLowerCase();
  const lista = CL.filter(c => !q || String(c.nombre || "").toLowerCase().includes(q) || String(c.tel || "").includes(q.replace(/\D/g, "") || "#"))
    .sort((a, b) => (b.puntos || 0) - (a.puntos || 0) || alfa(a.nombre || "", b.nombre || ""));
  return `<div class="tit-accion"><h2>Clientes</h2></div>
  <p class="hint sin-arriba">Los que piden por la página. Los puntos se suman solos apenas llega el pedido; si lo cancelás, se restan.${cfg.prueba ? " <b>Puntos y premios de prueba.</b>" : ""}</p>
  ${cliSinReglas ? `<div class="card ojo"><b>Los puntos no se están guardando</b><p class="hint">Faltan pegar las reglas nuevas en Firebase (Firestore › Reglas). Después cerrá y abrí la app.</p></div>` : ""}
  <div class="cli-kpi">
    <section class="card kpi"><span class="lab">Clientes</span><div class="big tnum">${CL.length}</div><small class="mute">${mes.size} ${mes.size === 1 ? "compró" : "compraron"} este mes</small></section>
    <section class="card kpi"><span class="lab">Comprado este mes</span><div class="big tnum">${$$(tot.plata)}</div><small class="mute">${tot.n} pedido${tot.n === 1 ? "" : "s"} cobrado${tot.n === 1 ? "" : "s"}</small></section>
    <section class="card kpi"><span class="lab">Puntos sin canjear</span><div class="big tnum">${enMano.toLocaleString("es-AR")}</div><small class="mute">entre todos</small></section>
  </div>
  ${CL.length > 6 ? `<input class="cli-busca" placeholder="Buscar por nombre o celular" value="${esc(cliBusca)}" oninput="cliBusca=this.value;pintar();setTimeout(()=>{const e=document.querySelector('.cli-busca');if(e){e.focus();e.setSelectionRange(e.value.length,e.value.length)}},0)">` : ""}
  ${lista.length ? `<div class="cli-lista">${lista.map(c => cliFila(c, mes.get(c.id))).join("")}</div>`
    : `<p class="vacio">${CL.length ? "No hay nadie con ese nombre." : "Todavía no hay clientes. Aparecen solos cuando cobrás un pedido de la página que trae celular."}</p>`}
  ${esDueno() ? `<details class="mas"><summary>Cargar una compra a mano</summary><div class="cuerpo">
    <p class="hint">Para los pedidos que llegaron solo por WhatsApp. Suma los puntos como si hubiera pedido por la página.</p>
    <label class="f" for="cm-ticket">Pegá acá el ticket de WhatsApp (opcional): completa solo los datos</label>
    <textarea id="cm-ticket" rows="3" placeholder="PEDIDO FRIGO N° …" oninput="cliLeerTicket(this.value)"></textarea>
    <input id="cm-tel" type="tel" inputmode="tel" placeholder="Celular (ej. 381 4164185)">
    <input id="cm-nom" class="espacio-s" placeholder="Nombre">
    <div class="grid2 espacio-s"><input id="cm-monto" type="text" inputmode="decimal" placeholder="Cuánto pagó $"><input id="cm-dia" type="date" max="${HOY()}" value="${HOY()}"></div>
    <button class="btn" onclick="cliCargarMano()">Sumar puntos</button></div></details>` : ""}
  <details class="mas"><summary>Cómo se suman los puntos</summary><div class="cuerpo">
    <p class="hint">1 punto cada $${cfg.cadaPesos.toLocaleString("es-AR")} cobrados. Si vuelve rápido, multiplica: ${cfg.multiplicador.map(([d, m]) => "hasta " + d + " día" + (d > 1 ? "s" : "") + " ×" + String(m).replace(".", ",")).join(", ")}. Dos compras el mismo día: la segunda no multiplica.</p>
    <ul class="list">${cfg.premios.map(([n, p]) => `<li><span>${esc(n)}</span><b class="tnum r">${p.toLocaleString("es-AR")} pts</b></li>`).join("")}</ul>
  </div></details>`;
}

function cliFila(c, m) {
  const abierto = cliAbierto === c.id, prem = cliCfg().premios;
  const puede = prem.map((p, k) => [p, k]).filter(([p]) => (c.puntos || 0) >= p[1]);
  const prox = prem.find(p => p[1] > (c.puntos || 0));
  return `<section class="card cli${abierto ? " abierto" : ""}">
    <button class="cli-cab" aria-expanded="${abierto}" onclick="cliAbierto=cliAbierto==='${c.id}'?null:'${c.id}';pintar()">
      <span class="ls"><b>${esc(c.nombre || "Sin nombre")}</b><small>${m ? "Este mes: " + $$(m.plata) + " en " + m.n + " compra" + (m.n === 1 ? "" : "s") : "Este mes no compró"}</small></span>
      <span class="cli-pts"><b class="tnum">${(c.puntos || 0).toLocaleString("es-AR")}</b><small>puntos</small></span></button>
    ${abierto ? `<div class="cli-det">
      <p class="hint">Cel. ${esc(c.tel)} · ${c.compras || 0} compra${c.compras === 1 ? "" : "s"} en total (${$$(c.gastado || 0)}) · última: ${c.ultimaDia ? esc(lindo(c.ultimaDia)) : "—"}</p>
      ${prox ? `<p class="hint">Le faltan <b>${prox[1] - (c.puntos || 0)}</b> para ${esc(prox[0])}.</p>` : ""}
      ${puede.length ? `<p class="lab">Puede canjear</p><div class="row cli-premios">${puede.map(([p, k]) => `<button class="chip" onclick="cliCanjear('${c.id}',${k})">${esc(p[0])} · ${p[1]}</button>`).join("")}</div>` : ""}
      <a class="btn ghost" href="${cliLinkPuntos(c)}" target="_blank" rel="noopener">Mandarle sus puntos por WhatsApp</a>
    </div>` : ""}
  </section>`;
}

// Bloque para el Tablero: compras por la página en el período elegido.
function cliBloqueTablero(r) {
  if (typeof tabTarjeta !== "function") return "";
  const dentro = r.desde >= correrDia(HOY(), -60);
  const movs = dentro ? MV : (typeof tabTalVez === "function" ? tabTalVez("cli_" + r.desde + "_" + r.hasta, () => D.traer("movpuntos", r.desde, r.hasta)) : []);
  if (movs === undefined) return tabTarjeta("Clientes de la página", "Trayendo…", "");
  if (!movs) return "";
  const de = movs.filter(x => x.dia >= r.desde && x.dia <= r.hasta), m = cliDelPeriodo(de);
  const plata = [...m.values()].reduce((a, x) => a + x.plata, 0), n = [...m.values()].reduce((a, x) => a + x.n, 0);
  const canjes = de.filter(x => x.tipo === "canje");
  const top = [...m.entries()].sort((a, b) => b[1].plata - a[1].plata).slice(0, 5);
  const max = top.length ? top[0][1].plata : 0;
  const nom = tel => (CL.find(c => c.id === tel) || {}).nombre || tel;
  return tabTarjeta("Clientes de la página", `${m.size} cliente${m.size === 1 ? "" : "s"} · ${n} pedido${n === 1 ? "" : "s"} cobrado${n === 1 ? "" : "s"} · ${$$(plata)}`,
    (top.length ? tabRanking(top.map(([tel, x]) => [nom(tel), x.plata, $$(x.plata) + " · " + x.n]), max) : `<p class="vacio">Sin pedidos de la página en estas fechas.</p>`)
    + `<p class="hint">Puntos entregados: ${de.filter(x => x.tipo === "suma").reduce((a, x) => a + (x.pts || 0), 0).toLocaleString("es-AR")} · Canjes: ${canjes.length}${canjes.length ? " (" + esc(listar(canjes.map(x => x.premio), 3)) + ")" : ""}</p>`);
}

function cliCss() {
  if (document.getElementById("cli-css")) return;
  const s = document.createElement("style"); s.id = "cli-css";
  s.textContent = `
.cli-kpi{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--s2);margin-bottom:var(--s3)}
.cli-kpi .card{margin:0;padding:var(--s3)}
.cli-kpi .lab{display:block;font-size:13px;color:var(--mute);line-height:1.2}
.cli-kpi .big{font-size:24px;font-weight:600;line-height:1.2;margin:4px 0 2px;overflow-wrap:anywhere}
.cli-kpi small{display:block;font-size:12px;line-height:1.3}
.cli-det a.btn{text-decoration:none;text-align:center}
.cli-busca{margin:0 0 var(--s3)}
.cli-lista{display:grid;gap:var(--s2)}
@media (min-width:900px){.cli-lista{grid-template-columns:1fr 1fr;align-items:start}}
.cli{padding:0;overflow:hidden}
.cli-cab{display:flex;align-items:center;justify-content:space-between;gap:var(--s3);width:100%;background:none;border:0;color:inherit;font:inherit;text-align:left;padding:var(--s3) var(--s4);min-height:64px;cursor:pointer}
.cli-cab .ls b{display:block}
.cli-cab .ls small{display:block;color:var(--mute);font-size:var(--t-s)}
.cli-pts{display:flex;flex-direction:column;align-items:flex-end;flex:none}
.cli-pts b{font-size:22px;line-height:1.1;color:var(--acc,inherit)}
.cli-pts small{color:var(--mute);font-size:12px}
.cli-det{padding:0 var(--s4) var(--s4);display:grid;gap:var(--s2)}
.cli-det .btn{margin:0}
.cli-premios{flex-wrap:wrap;gap:6px}`;
  document.head.appendChild(s);
}

window.FRIGO_MOD.push({
  nombre: "clientes",
  cols: { clientes: {}, movpuntos: { ventana: 62 }, tarjetas: { escuchar: false } },
  destinos: { clientes: x => { CL = x; cliListo.cl = true; }, movpuntos: x => { MV = x; cliListo.mv = true; setTimeout(() => cliRevisarPedidos(), 500); } },
  alEncender: () => {
    // Si la nube no deja leer los clientes, las reglas de Firebase no están al día: se avisa en Clientes.
    if (enNube() && puedeVender()) firebase.firestore().collection("clientes").limit(1).get()
      .catch(e => { if (cliEsPermiso(e)) { cliSinReglas = true; if (vista === "clientes") pintar(); } });
    clearInterval(window.cliReloj);
    window.cliReloj = setInterval(() => cliRevisarPedidos(), 15000);
    setTimeout(() => { cliRevisarPedidos(); cliRepasar(); }, 4000);
  },
  vistas: { clientes: cliVista },
  padre: { clientes: "mas" },
  mas: () => [["clientes", "Clientes", "Puntos y compras de los que piden por la página", true]],
});
