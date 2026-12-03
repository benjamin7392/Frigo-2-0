/* m-turno.js — módulo de FRIGO: entrada, salida y horas trabajadas. Ver ARQUITECTURA.md.

   Pantallas:
   - "turno": una tarjeta grande por persona del equipo con UN botón ("Llegó Cami" / "Se fue Cami",
     "Llegué yo" / "Me fui yo"). Un toque guarda la entrada o la salida; "Deshacer" en el aviso.
   - "horas" (solo dueño): horas, días y turnos por persona y por día / semana / mes; el dueño corrige
     entrada y salida y carga tarifas opcionales (colección privado, documento "tarifas").
   - Bloque en Hoy: versión compacta de las tarjetas + aviso de salidas olvidadas.

   Reglas de las cuentas:
   - Las horas salen SOLO de entradas y salidas reales: un turno sin salida no suma horas.
   - El turno es del día del negocio en que empezó (campo "dia" = HOY() al marcar la llegada),
     aunque termine después de medianoche.
   - Un día trabajado es un día con al menos un turno.

   Funciones globales para otros módulos (tablero, cierre):
   - trnPersonas() → [{ nombre, corto, correo }]   (equipo, sin cadetes)
   - trnHoras(persona, desde, hasta) → { ms, dias, turnos, abiertos }   (desde incluido, hasta excluido)
   - trnOlvidados(dia) → fichajes de ese día sin salida + los abiertos hace más de 16 h
   - trnTraer(desde, hasta) → promesa: trae fichajes viejos (fuera de los 40 días en vivo) */

let trnHist = new Map();          // fichajes traídos a pedido (más viejos que la ventana en vivo)
let trnTraidos = new Set();       // rangos ya pedidos
let trnTar = null, trnTarPidiendo = false;   // tarifas (solo dueño)
let trnPer = "dia", trnRef = null, trnQuien = "";   // filtros de la pantalla de horas
let trnEdit = null;               // fichaje que el dueño está corrigiendo
let trnTocando = new Set();       // evita el doble toque
let trnReloj = null;

const TRN_MAX = 16 * 3600000;     // igual que MAX_TURNO del núcleo
const TRN_DESHACER = 10 * 60000;  // las reglas dejan deshacer en los primeros 10 minutos

/* ---------- personas ---------- */
function trnPersonas() {
  const g = (window.FRIGO && window.FRIGO.gente) || {};
  const lista = Object.entries(g).filter(([c, p]) => p && p.rol !== "cadete" && p.nombre)
    .map(([c, p]) => ({ nombre: p.nombre, corto: p.corto || null, correo: c }));
  // Sin equipo cargado (modo de prueba en un solo celular): la persona de este celular.
  if (!lista.length) lista.push({ nombre: quien, corto: null, correo: (yo && yo.email) || "" });
  return lista;
}
const trnCorto = nombre => { const p = trnPersonas().find(x => x.nombre === nombre); return (p && p.corto) || nombre; };

/* ---------- datos ---------- */
// Todos los fichajes conocidos: los escuchados en vivo (FI) y los traídos a pedido.
function trnTodos() {
  const m = new Map(trnHist);
  FI.forEach(f => m.set(f.id, f));
  return [...m.values()].filter(f => f && f.entrada);
}
const trnCerrado = f => typeof f.salida === "number" && f.salida > f.entrada;
const trnMs = f => trnCerrado(f) ? f.salida - f.entrada : 0;   // nunca se inventa una salida
const trnAbiertoDe = nombre => enTurno().find(f => f.persona === nombre) || null;

async function trnTraer(desde, hasta) {
  if (!D || !D.traer) return;
  const clave = desde + "|" + hasta;
  if (trnTraidos.has(clave)) return;
  trnTraidos.add(clave);
  try { (await D.traer("fichajes", desde, hasta)).forEach(f => trnHist.set(f.id, f)); }
  catch (e) { trnTraidos.delete(clave); notificar("No se pudieron traer los horarios viejos. Revisá la conexión."); }
}

function trnHoras(persona, desde, hasta) {
  const turnos = trnTodos().filter(f => f.persona === persona && f.dia >= desde && f.dia < hasta)
    .sort((a, b) => a.entrada - b.entrada);
  return {
    ms: turnos.reduce((t, f) => t + trnMs(f), 0),
    dias: new Set(turnos.map(f => f.dia)).size,
    turnos: turnos.map(f => ({ ...f })),
    abiertos: turnos.filter(f => !trnCerrado(f)).length,
  };
}

function trnOlvidados(d) {
  const ahora = Date.now();
  return trnTodos().filter(f => !f.salida && ((d && f.dia === d) || ahora - f.entrada >= TRN_MAX))
    .sort((a, b) => a.entrada - b.entrada).map(f => ({ ...f }));
}
// Los que hay que completar a mano: abiertos hace más de 16 h (en la pantalla se pide la hora).
const trnViejos = () => trnOlvidados(null);

/* ---------- fechas ---------- */
const trnDDMM = d => { const [a, m, dd] = d.split("-").map(Number);
  return ["dom","lun","mar","mié","jue","vie","sáb"][new Date(a, m - 1, dd).getDay()] + " " + pad(dd) + "/" + pad(m); };
// Hora de entrada dentro del día del negocio: antes del corte (ej. 01:00) es la madrugada siguiente.
function trnEntradaDe(dia, hhmm) {
  const h = horaNum(hhmm); if (h === null) return null;
  const [a, m, d] = dia.split("-").map(Number);
  const [hh, mm] = hhmm.split(":").map(Number);
  return new Date(a, m - 1, d + (h < CORTE_HORAS ? 1 : 0), hh, mm).getTime();
}
// Hora de salida: la primera vez que el reloj marca esa hora después de la entrada (cruza la medianoche sola).
function trnSalidaDe(entrada, hhmm) {
  if (horaNum(hhmm) === null) return null;
  const [hh, mm] = hhmm.split(":").map(Number);
  const x = new Date(entrada); x.setHours(hh, mm, 0, 0);
  if (x.getTime() <= entrada) x.setDate(x.getDate() + 1);
  return x.getTime();
}
const trnHHMM = ts => pad(new Date(ts).getHours()) + ":" + pad(new Date(ts).getMinutes());
// "01:30 +1" cuando la salida cae al día siguiente de la entrada.
const trnHoraSal = f => f.salida ? hora(f.salida) + (diaDe(f.salida) !== diaDe(f.entrada) ? " +1" : "") : "—";

/* ---------- marcar ---------- */
function trnTocar(i) {
  const p = trnPersonas()[i]; if (!p || trnTocando.has(p.nombre)) return;
  trnTocando.add(p.nombre); setTimeout(() => trnTocando.delete(p.nombre), 800);
  const f = trnAbiertoDe(p.nombre);
  if (!f) return trnLlego(p);
  // Si es el último en irse y la caja del día sigue abierta: primero, cerrar la caja.
  const otros = enTurno().filter(x => x.id !== f.id);
  if (puedeVender() && !otros.length && delDia(V, HOY()).length && !cierreDe(HOY())) {
    irHoy("cerrar");
    notificar("Es el último turno: cerrá la caja antes de irte.", "Marcar igual", () => trnSeFue(p, f));
    return;
  }
  trnSeFue(p, f);
}
async function trnLlego(p) {
  const id = D.nuevoId(), ahora = Date.now(), yoMismo = p.nombre === quien;
  try {
    await D.guardar("fichajes", id, { dia: HOY(), persona: p.nombre, correo: p.correo || "", entrada: ahora, salida: null, por: quien });
    notificar((yoMismo ? "Llegaste" : "Llegó " + (p.corto || p.nombre)) + " a las " + hora(ahora), "Deshacer", () => trnBorrarEntrada(id, ahora));
  } catch (e) { fallo(e); }
}
async function trnSeFue(p, f) {
  const ahora = Date.now(), yoMismo = p.nombre === quien;
  try {
    await D.guardar("fichajes", f.id, { salida: ahora, salidaPor: quien });
    notificar((yoMismo ? "Te fuiste" : "Se fue " + (p.corto || p.nombre)) + ": " + reloj(ahora - f.entrada), "Deshacer", () => trnReabrir(f.id, ahora));
  } catch (e) { fallo(e); }
}
function trnBorrarEntrada(id, cuando) {
  if (!esDueno() && Date.now() - cuando > TRN_DESHACER) { notificar("Pasaron más de 10 minutos: pedile al dueño que lo corrija"); return; }
  D.borrar("fichajes", id).then(() => notificar("Llegada borrada")).catch(fallo);
}
function trnReabrir(id, cuando) {
  if (!esDueno() && Date.now() - cuando > TRN_DESHACER) { notificar("Pasaron más de 10 minutos: pedile al dueño que lo corrija"); return; }
  D.guardar("fichajes", id, { salida: null, salidaPor: null }).then(() => notificar("Sigue trabajando")).catch(fallo);
}

/* ---------- salida olvidada ---------- */
function trnCompletar(id) {
  const f = trnTodos().find(x => x.id === id), inp = document.getElementById("trnO_" + id);
  if (!f || !inp) return;
  if (!inp.value) { notificar("Elegí a qué hora se fue"); inp.focus(); return; }
  const s = trnSalidaDe(f.entrada, inp.value);
  if (s === null) { notificar("Escribí la hora así: 23:30"); return; }
  if (s > Date.now()) { notificar("Esa hora todavía no pasó"); return; }
  inp.blur();
  D.guardar("fichajes", id, { salida: s, salidaPor: quien }).then(() => {
    if (trnHist.has(id)) trnHist.set(id, { ...trnHist.get(id), salida: s, salidaPor: quien });
    notificar("Salida cargada: " + reloj(s - f.entrada), "Deshacer", () => D.guardar("fichajes", id, { salida: null, salidaPor: null }));
    pintar();
  }).catch(fallo);
}
function trnAvisoOlvidados() {
  const v = trnViejos();
  if (!v.length) return "";
  return `<div class="card trn-olv">
    <b>${v.length === 1 ? "Quedó una salida sin marcar" : "Quedaron " + v.length + " salidas sin marcar"}</b>
    <p class="hint">Poné a qué hora se fue. Hasta completarla, ese turno no suma horas.</p>
    ${v.map(f => `<div class="trn-olv-f">
      <label class="f" for="trnO_${f.id}">${esc(trnCorto(f.persona))} · ${trnDDMM(f.dia)} · entró ${hora(f.entrada)}. ¿A qué hora se fue?</label>
      <div class="trn-fila"><input id="trnO_${f.id}" type="time" class="trn-time">
        <button class="btn trn-b" onclick="trnCompletar('${f.id}')">Guardar</button></div></div>`).join("")}
  </div>`;
}

/* ---------- tarjetas ---------- */
function trnEstado(p) {
  const f = trnAbiertoDe(p.nombre);
  if (f) return { f, txt: "Trabajando desde las " + hora(f.entrada) + " · " + reloj(Date.now() - f.entrada) };
  const hoy = trnHoras(p.nombre, HOY(), correrDia(HOY(), 1));
  return { f: null, txt: hoy.turnos.length ? "No está · hoy trabajó " + reloj(hoy.ms) : "No está" };
}
function trnBoton(p, f) {
  const yoMismo = p.nombre === quien, n = p.corto || p.nombre;
  return f ? (yoMismo ? "Me fui yo" : "Se fue " + n) : (yoMismo ? "Llegué yo" : "Llegó " + n);
}

function trnVista() {
  const ps = trnPersonas();
  const adentroN = ps.filter(p => trnAbiertoDe(p.nombre)).length;
  return `<h2>Entrada y salida</h2>
  <p class="hint">${adentroN ? (adentroN === 1 ? "1 persona trabajando ahora." : adentroN + " personas trabajando ahora.") : "Nadie marcó la llegada todavía."} Un toque marca la llegada o la salida.</p>
  ${trnAvisoOlvidados()}
  <div class="grilla trn-grilla">${ps.map((p, i) => {
    const { f, txt } = trnEstado(p), yoMismo = p.nombre === quien;
    return `<div class="card trn-tarjeta${f ? " trn-on" : ""}">
      <div class="trn-cab"><b class="trn-nombre">${esc(p.corto || p.nombre)}${yoMismo ? " <small>(vos)</small>" : ""}</b>
        <span class="trn-etq">${f ? "En turno" : "Afuera"}</span></div>
      <p class="trn-txt tnum">${esc(txt)}</p>
      <button class="btn trn-b${f ? " ghost" : ""}" onclick="trnTocar(${i})">${esc(trnBoton(p, f))}</button>
    </div>`; }).join("")}</div>
  ${esDueno() ? `<button class="card fila-accion" onclick="ir('horas')"><div><b>Horas del equipo</b>
    <small>Por día, semana o mes. Corregí horas y cargá tarifas.</small></div><span class="flecha-der">›</span></button>` : ""}${trnEstilo()}`;
}

// Bloque compacto en Hoy: quién está y un toque para marcar.
function trnHoy() {
  if (!puedeVender() || !D) return null;
  const ps = trnPersonas();
  return `${trnAvisoOlvidados()}
  <div class="card trn-hoy"><ul class="list">${ps.map((p, i) => {
    const { f, txt } = trnEstado(p), yoMismo = p.nombre === quien;
    return `<li class="${f ? "trn-on" : ""}"><div class="ls"><b>${esc(p.corto || p.nombre)}${yoMismo ? " (vos)" : ""}</b><small class="tnum">${esc(txt)}</small></div>
      <button class="chip trn-b${f ? "" : " on"}" onclick="trnTocar(${i})">${esc(trnBoton(p, f))}</button></li>`; }).join("")}</ul>
    <button class="trn-link" onclick="ir('turno')">Ver turno ›</button></div>${trnEstilo()}`;
}

/* ---------- pantalla de horas (dueño) ---------- */
function trnRango() {
  const ref = trnRef || HOY();
  if (trnPer === "dia") return { desde: ref, hasta: correrDia(ref, 1), tit: trnDDMM(ref) };
  if (trnPer === "semana") { const l = lunesDe(ref); return { desde: l, hasta: correrDia(l, 7), tit: "Semana del " + trnDDMM(l) + " al " + trnDDMM(correrDia(l, 6)) }; }
  const [a, m] = ref.split("-").map(Number), desde = ref.slice(0, 8) + "01";
  const hasta = m === 12 ? (a + 1) + "-01-01" : a + "-" + pad(m + 1) + "-01";
  const meses = ["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"];
  return { desde, hasta, tit: meses[m - 1][0].toUpperCase() + meses[m - 1].slice(1) + " " + a };
}
function trnFiltro(per) { trnPer = per; trnEdit = null; pintar(); }
function trnMover(n) {
  const ref = trnRef || HOY();
  let nuevo;
  if (trnPer === "dia") nuevo = correrDia(ref, n);
  else if (trnPer === "semana") nuevo = correrDia(lunesDe(ref), 7 * n);
  else { const [a, m] = ref.split("-").map(Number); const x = new Date(a, m - 1 + n, 1); nuevo = diaDe(x); }
  if (nuevo > HOY()) nuevo = HOY();
  trnRef = nuevo === HOY() ? null : nuevo; trnEdit = null; pintar();
}
let trnNombres = [];
function trnPersona(i) { trnQuien = i >= 0 ? (trnNombres[i] || "") : ""; trnEdit = null; pintar(); }
const trnDin = c => $$(Math.round(c));

function trnHorasVista() {
  if (!esDueno()) return `<h2>Horas del equipo</h2><p class="vacio">Esta pantalla es solo para el dueño.</p>`;
  if (!trnTar && !trnTarPidiendo && D && D.uno) {
    trnTarPidiendo = true;
    D.uno("privado", "tarifas").then(x => { trnTar = x || {}; }).catch(() => { trnTar = {}; }).finally(() => { trnTarPidiendo = false; pintar(); });
  }
  const r = trnRango();
  // Lo que está fuera de lo que se escucha en vivo se pide una vez.
  const vent = (typeof VENTANA === "object" && VENTANA.fichajes) || 40;
  if (D && D.modo !== "local" && r.desde < correrDia(HOY(), -vent)) trnTraer(r.desde, r.hasta).then(pintar);

  const todos = trnTodos().filter(f => f.dia >= r.desde && f.dia < r.hasta);
  const nombres = [...new Set([...trnPersonas().map(p => p.nombre), ...todos.map(f => f.persona)])];
  const ver = trnQuien && nombres.includes(trnQuien) ? [trnQuien] : nombres;
  const tar = trnTar || {};
  const filas = ver.map(n => ({ n, ...trnHoras(n, r.desde, r.hasta), t: tar[n] || {} }));
  const conTar = filas.some(x => x.t.dia > 0 || x.t.hora > 0);
  const det = todos.filter(f => ver.includes(f.persona)).sort((a, b) => b.entrada - a.entrada);
  const hoyRef = !trnRef;
  trnNombres = nombres;

  return `<div class="tit-accion"><h2>Horas del equipo</h2>
    <div class="flechas"><button class="flecha" onclick="trnMover(-1)" aria-label="Anterior">‹</button>
      <button class="flecha" onclick="trnMover(1)" ${hoyRef ? "disabled" : ""} aria-label="Siguiente">›</button></div></div>
  <div class="seg">${[["dia", "Día"], ["semana", "Semana"], ["mes", "Mes"]].map(([k, t]) =>
    `<button class="chip${trnPer === k ? " on" : ""}" onclick="trnFiltro('${k}')">${t}</button>`).join("")}</div>
  <p class="trn-per"><b>${esc(r.tit)}</b></p>
  <div class="trn-chips">${[["", "Todos"], ...nombres.map(n => [n, trnCorto(n)])].map(([n, t], i) =>
    `<button class="chip trn-b${(i ? n === trnQuien : ver.length !== 1 || !trnQuien) ? " on" : ""}" onclick="trnPersona(${i - 1})">${esc(t)}</button>`).join("")}</div>

  <h2>Resumen</h2>
  <div class="scroll trn-tabla"><table>
    <thead><tr><th>Persona</th><th class="n">Días</th><th class="n">Turnos</th><th class="n">Horas</th>${conTar ? `<th class="n">Por día</th><th class="n">Por hora</th>` : ""}</tr></thead>
    <tbody>${filas.map(x => `<tr><td>${esc(trnCorto(x.n))}${x.abiertos ? `<small class="trn-falta">${x.abiertos === 1 ? "1 turno sin salida" : x.abiertos + " turnos sin salida"}</small>` : ""}</td>
      <td class="n">${x.dias}</td><td class="n">${x.turnos.length}</td><td class="n">${reloj(x.ms)}</td>
      ${conTar ? `<td class="n">${x.t.dia > 0 ? trnDin(x.dias * x.t.dia) : "—"}</td><td class="n">${x.t.hora > 0 ? trnDin(x.ms / 3600000 * x.t.hora) : "—"}</td>` : ""}</tr>`).join("")}</tbody>
  </table></div>
  ${conTar ? `<p class="hint">Corresponde pagar: días trabajados × tarifa por día, u horas × tarifa por hora. Los turnos sin salida no suman horas.</p>`
    : `<p class="hint">Un día trabajado es un día con al menos un turno. Los turnos sin salida no suman horas.</p>`}

  <h2>Entradas y salidas</h2>
  ${trnFormEdit()}
  ${det.length ? `<div class="scroll trn-tabla trn-alto"><table>
    <thead><tr><th>Día</th><th>Persona</th><th class="n">Entró</th><th class="n">Salió</th><th class="n">Horas</th><th></th></tr></thead>
    <tbody>${det.map(f => trnFila(f)).join("")}</tbody></table></div>`
    : `<p class="vacio">Sin turnos en este período.</p>`}
  ${trnAvisoOlvidados()}
  ${trnTarifas(nombres)}${trnEstilo()}`;
}

function trnFila(f) {
  const abierto = !trnCerrado(f), viejo = abierto && Date.now() - f.entrada >= TRN_MAX;
  const fila = `<tr class="${trnEdit === f.id ? "trn-sel" : ""}"><td>${trnDDMM(f.dia)}</td><td>${esc(trnCorto(f.persona))}</td>
    <td class="n">${hora(f.entrada)}</td>
    <td class="n">${abierto ? (viejo ? "sin marcar" : "trabajando") : trnHoraSal(f)}</td>
    <td class="n">${abierto ? "—" : reloj(trnMs(f))}${f.corregido ? `<small class="trn-corr">corregido</small>` : ""}</td>
    <td class="n"><button class="chip trn-b" onclick="trnEditar('${f.id}')">${trnEdit === f.id ? "Cerrar" : "Corregir"}</button></td></tr>`;
  return fila;
}
// Formulario para corregir un turno: arriba de la tabla, para que no quede apretado en el celular.
function trnFormEdit() {
  const f = trnEdit && trnTodos().find(x => x.id === trnEdit);
  if (!f) return "";
  return `<div class="card trn-editc">
    <b>Corregir turno de ${esc(trnCorto(f.persona))} · ${trnDDMM(f.dia)}</b>
    <div class="trn-edit">
      <div><label class="f" for="trnE_dia">Día del turno</label><input id="trnE_dia" type="date" value="${esc(f.dia)}" max="${HOY()}"></div>
      <div><label class="f" for="trnE_ent">Entró</label><input id="trnE_ent" type="time" value="${trnHHMM(f.entrada)}"></div>
      <div><label class="f" for="trnE_sal">Salió</label><input id="trnE_sal" type="time" value="${f.salida ? trnHHMM(f.salida) : ""}"></div>
    </div>
    <p class="hint">Si la salida es antes que la entrada, cuenta como del día siguiente (turno que pasa la medianoche). Dejá "Salió" vacío si sigue trabajando.</p>
    <div class="trn-edit-b"><button class="btn trn-b" onclick="trnGuardarEdit('${f.id}')">Guardar</button>
      <button class="btn ghost trn-b" onclick="trnEditar(null)">Cancelar</button>
      <button class="btn ghost trn-b" onclick="trnBorrar('${f.id}')">Borrar turno</button></div>
  </div>`;
}
function trnEditar(id) {
  trnEdit = id && trnEdit !== id ? id : null; pintar();
  if (trnEdit) { const c = document.querySelector(".trn-editc"); if (c && c.scrollIntoView) c.scrollIntoView({ block: "center" }); }
}
function trnGuardarEdit(id) {
  const f = trnTodos().find(x => x.id === id); if (!f) return;
  const d = document.getElementById("trnE_dia").value, e = document.getElementById("trnE_ent").value, s = document.getElementById("trnE_sal").value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) { notificar("Elegí el día del turno"); return; }
  if (!e) { notificar("Falta la hora de entrada"); return; }
  const entrada = trnEntradaDe(d, e), salida = s ? trnSalidaDe(entrada, s) : null;
  if (entrada === null || (s && salida === null)) { notificar("Escribí las horas así: 23:30"); return; }
  if (entrada > Date.now() || (salida && salida > Date.now())) { notificar("Esa hora todavía no pasó"); return; }
  const antes = { dia: f.dia, entrada: f.entrada, salida: f.salida || null, corregido: f.corregido || null };
  const nuevo = { dia: diaDe(entrada - CORTE_HORAS * 3600000), entrada, salida, corregido: { por: quien, ts: Date.now() } };
  if (salida && !f.salidaPor) nuevo.salidaPor = quien;
  document.activeElement && document.activeElement.blur && document.activeElement.blur();
  trnEdit = null;
  D.guardar("fichajes", id, nuevo).then(() => {
    if (trnHist.has(id)) trnHist.set(id, { ...trnHist.get(id), ...nuevo });
    notificar("Turno corregido" + (salida ? ": " + reloj(salida - entrada) : ""), "Deshacer", () => {
      if (trnHist.has(id)) trnHist.set(id, { ...trnHist.get(id), ...antes });
      D.guardar("fichajes", id, antes).catch(fallo);
    });
    pintar();
  }).catch(fallo);
}
function trnBorrar(id) {
  const f = trnTodos().find(x => x.id === id); if (!f) return;
  const copia = { ...f }, eraViejo = trnHist.has(id); delete copia.id;
  trnEdit = null; trnHist.delete(id);
  D.borrar("fichajes", id).then(() => {
    notificar("Turno de " + trnCorto(f.persona) + " borrado", "Deshacer", () => {
      if (eraViejo) trnHist.set(id, { ...copia, id });
      D.guardar("fichajes", id, copia).then(pintar).catch(fallo);
    });
    pintar();
  }).catch(fallo);
}

/* ---------- tarifas (opcionales, solo dueño) ---------- */
function trnTarifas(nombres) {
  const tar = trnTar || {};
  return `<details class="mas"><summary>Tarifas (opcional)</summary>
  <div class="cuerpo">
    <p class="hint">Si cargás cuánto se paga por día o por hora, arriba aparece cuánto corresponde pagar. Dejá vacío lo que no uses. Solo lo ve el dueño.</p>
    ${trnTar === null ? `<p class="vacio">Cargando…</p>` : nombres.map((n, i) => `<div class="trn-tar">
      <b>${esc(trnCorto(n))}</b>
      <div class="dos"><div><label class="f" for="trnT_d${i}">Por día ($)</label>
        <input id="trnT_d${i}" type="text" inputmode="decimal" autocomplete="off" value="${tar[n] && tar[n].dia ? pesos(tar[n].dia) : ""}" placeholder="—"></div>
      <div><label class="f" for="trnT_h${i}">Por hora ($)</label>
        <input id="trnT_h${i}" type="text" inputmode="decimal" autocomplete="off" value="${tar[n] && tar[n].hora ? pesos(tar[n].hora) : ""}" placeholder="—"></div></div></div>`).join("")}
    ${trnTar === null ? "" : `<button class="btn trn-b" onclick="trnGuardarTarifas()">Guardar tarifas</button>`}
  </div></details>`;
}
function trnGuardarTarifas() {
  const r = trnRango();
  const nombres = [...new Set([...trnPersonas().map(p => p.nombre), ...trnTodos().filter(f => f.dia >= r.desde && f.dia < r.hasta).map(f => f.persona)])];
  const datos = {};
  for (let i = 0; i < nombres.length; i++) {
    const d = document.getElementById("trnT_d" + i), h = document.getElementById("trnT_h" + i);
    if (!d || !h) continue;
    const vd = d.value.trim() ? cent(d.value) : 0, vh = h.value.trim() ? cent(h.value) : 0;
    if (vd < 0 || vh < 0 || (d.value.trim() && !vd) || (h.value.trim() && !vh)) { notificar("Revisá la tarifa de " + trnCorto(nombres[i])); d.focus(); return; }
    datos[nombres[i]] = { dia: vd, hora: vh };
  }
  document.activeElement && document.activeElement.blur && document.activeElement.blur();
  trnTar = { ...(trnTar || {}), ...datos };
  D.guardar("privado", "tarifas", datos).then(() => { notificar("Tarifas guardadas"); pintar(); }).catch(fallo);
}

/* ---------- estilos propios (solo clases trn-*) ---------- */
function trnEstilo() {
  return `<style>
  .trn-b{min-height:48px}
  .trn-grilla{display:grid;gap:var(--s3);grid-template-columns:repeat(auto-fill,minmax(240px,1fr));margin-top:var(--s3)}
  .trn-grilla .card+.card{margin-top:0}
  .trn-tarjeta{display:flex;flex-direction:column;justify-content:space-between;box-shadow:var(--sombra),inset 0 0 0 1px var(--line)}
  .trn-tarjeta.trn-on{box-shadow:var(--sombra),inset 0 0 0 2px var(--ok)}
  .trn-cab{display:flex;justify-content:space-between;align-items:baseline;gap:var(--s2)}
  .trn-nombre{font-size:var(--t-l);font-weight:600}
  .trn-nombre small{font-weight:400;color:var(--mute);font-size:var(--t-s)}
  .trn-etq{font-size:var(--t-xs);color:var(--mute);border-radius:999px;padding:2px 10px;box-shadow:inset 0 0 0 1px var(--line2);white-space:nowrap}
  .trn-on .trn-etq{color:var(--ink);box-shadow:inset 0 0 0 1px var(--ok)}
  .trn-txt{margin:var(--s2) 0 0;color:var(--mute);font-size:var(--t-s)}
  .trn-on .trn-txt{color:var(--ink)}
  .trn-tarjeta .btn{font-size:17px;padding:16px}
  .trn-hoy{padding:var(--s1) 0 var(--s2);margin-bottom:var(--s3)}
  .trn-hoy .list{margin:0}
  .trn-hoy li.trn-on{box-shadow:inset 3px 0 0 var(--ok)}
  .trn-hoy .chip{flex:none;padding:8px 16px}
  .trn-link{display:block;margin:var(--s1) var(--s4) 0 auto;background:none;border:0;color:var(--mute);font-size:var(--t-s);min-height:40px}
  .trn-olv{margin-bottom:var(--s3);box-shadow:var(--sombra),inset 0 0 0 1px var(--warn)}
  .trn-olv .f{margin-top:var(--s3)}
  .trn-fila{display:flex;gap:var(--s2);align-items:stretch}
  .trn-fila input{flex:1;min-height:48px}
  .trn-fila .btn{width:auto;margin:0;flex:none}
  .trn-per{margin:var(--s3) 0 var(--s2)}
  .trn-chips{display:flex;flex-wrap:wrap;gap:var(--s2)}
  .trn-tabla th,.trn-tabla td{padding:10px 12px;border-bottom:1px solid var(--line);text-align:left;vertical-align:middle}
  .trn-tabla th.n,.trn-tabla td.n{text-align:right}
  .trn-tabla thead th{position:sticky;top:0;background:var(--surf);z-index:1}
  .trn-alto{max-height:70vh;overflow:auto}
  .trn-tabla small{display:block;color:var(--mute)}
  .trn-tabla .trn-falta{color:var(--warn)}
  .trn-tabla .chip{padding:6px 14px}
  .trn-sel td{background:var(--surf2)}
  .trn-editc{margin-bottom:var(--s3);box-shadow:var(--sombra),inset 0 0 0 1px var(--line2)}
  .trn-edit{display:grid;gap:var(--s3);grid-template-columns:repeat(auto-fit,minmax(130px,1fr));align-items:end;margin-top:var(--s2)}
  .trn-edit .f{margin-top:0}
  .trn-edit input{min-height:48px}
  .trn-edit-b{display:flex;flex-wrap:wrap;gap:var(--s2)}
  .trn-edit-b .btn{margin:0;flex:1 1 120px;width:auto}
  .trn-tar{margin-top:var(--s4)}
  .trn-tar .f{margin-top:var(--s2)}
  </style>`;
}

/* ---------- reloj en vivo ---------- */
function trnEncender() {
  clearInterval(trnReloj);
  trnTar = null; trnHist = new Map(); trnTraidos = new Set();
  trnReloj = setInterval(() => {
    if (!D || trnEdit) return;
    // El núcleo ya repinta Hoy cuando hay nube; turno y horas (y Hoy sin nube) los repinta este módulo.
    if (enTurno().length && (["turno", "horas"].includes(vista) || (vista === "hoy" && !enNube()))) pintar();
  }, 30000);
}

window.FRIGO_MOD.push({
  nombre: "turno",
  cols: { privado: { escuchar: false } },
  vistas: { turno: trnVista, horas: trnHorasVista },
  padre: { turno: "mas", horas: "mas" },
  mas: () => [
    ["turno", "Entrada y salida", "Quién está trabajando · un toque para marcar", puedeVender()],
    ["horas", "Horas del equipo", "Por día, semana o mes · corregir y tarifas", esDueno()],
  ],
  hoy: trnHoy,
  alEncender: trnEncender,
});
