/* m-proveedores.js — módulo de FRIGO: proveedores, compras y pagos. Ver ARQUITECTURA.md.
   Solo el dueño. Tres colecciones propias (sin ventana: son pocas filas y la deuda necesita toda la historia):
   - proveedores { nombre, tel, nota, activo, ord }
   - compras     { prov, dia, ts, monto, nota, por }
   - pagosprov   { prov, dia, ts, monto, medio, nota, por, gasto }
   Cada pago crea además un gasto espejo en `gastos` (rubro "Proveedores"): en efectivo con caja: true
   (baja la caja y el cierre lo ve), por transferencia con caja: false (salida del período, no de la caja).
   El espejo dice solo "Pago a proveedor" (el equipo lee `gastos`): el nombre queda en `pagosprov`, que es del dueño.
   Exporta para el tablero y el cierre: prvPagosEntre, prvComprasEntre, prvDeudas, prvBorrarPago. */
"use strict";

let prvLista = [], prvCompras = [], prvPagos = [];
let prvSel = null;            // id del proveedor abierto, "__nuevo" para el alta, null = la lista
let prvModo = null;           // null | "pago" | "compra" | "editar"
let prvF = {};                // lo que se va escribiendo en el formulario abierto
let prvGuardando = false;
let prvVerInactivos = false;

const PRV_MESES = ["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"];

/* ---------- datos ---------- */
const prvDe = id => prvLista.find(p => p.id === id);
const prvNombre = id => (prvDe(id) || {}).nombre || "Proveedor borrado";
const prvMovs = id => prvCompras.some(c => c.prov === id) || prvPagos.some(p => p.prov === id);
function prvCuenta(id) {
  const comprado = suma(prvCompras.filter(c => c.prov === id), "monto");
  const pagado = suma(prvPagos.filter(p => p.prov === id), "monto");
  return { comprado, pagado, debe: comprado - pagado, conCompras: prvCompras.some(c => c.prov === id) };
}
// Texto corto del estado de la cuenta, en palabras simples.
function prvEstado(id) {
  const c = prvCuenta(id);
  if (!c.conCompras) return c.pagado ? ["Sin compras anotadas · le pagaste " + $$(c.pagado), ""] : ["Sin movimientos", ""];
  if (c.debe > 0) return ["Le debés " + $$(c.debe), "neg"];
  if (c.debe < 0) return ["Le pagaste de más " + $$(-c.debe), ""];
  return ["Al día", ""];
}
const prvOrden = (a, b) => (a.ord || 0) - (b.ord || 0) || String(a.nombre || "").localeCompare(String(b.nombre || ""), "es");

/* ---------- funciones para el tablero y el cierre ---------- */
// Pagos con día en [desde, hasta): [{ prov, nombre, monto, medio, dia }]
function prvPagosEntre(desde, hasta) {
  return prvPagos.filter(p => p.dia >= desde && p.dia < hasta)
    .map(p => ({ prov: p.prov, nombre: prvNombre(p.prov), monto: p.monto, medio: p.medio, dia: p.dia }));
}
// Compras con día en [desde, hasta): [{ prov, nombre, monto, dia, nota }]
function prvComprasEntre(desde, hasta) {
  return prvCompras.filter(c => c.dia >= desde && c.dia < hasta)
    .map(c => ({ prov: c.prov, nombre: prvNombre(c.prov), monto: c.monto, dia: c.dia, nota: c.nota || "" }));
}
// Por proveedor (activos o con movimientos): lo comprado, lo pagado y lo que queda (negativo = pagado de más).
function prvDeudas() {
  return prvLista.filter(p => p.activo !== false || prvMovs(p.id)).sort(prvOrden).map(p => {
    const c = prvCuenta(p.id);
    return { prov: p.id, nombre: p.nombre, comprado: c.comprado, pagado: c.pagado, debe: c.debe };
  });
}

// Un pago o compra de un día viejo cambia el resumen guardado del tablero: se olvida para que se rehaga.
function prvOlvidar(dia) { if (dia && dia < correrDia(HOY(), -1) && typeof tabOlvidarDia === "function") tabOlvidarDia(dia); }

/* ---------- teléfono ---------- */
// Solo los números de un celular argentino, sin 54, 9, 0 ni 15: "381 15 412-3456" → "3814123456".
function prvTelDigitos(t) {
  let d = String(t || "").replace(/\D/g, "");
  if (d.startsWith("54")) d = d.slice(2);
  if (d.startsWith("9") && d.length === 11) d = d.slice(1);
  if (d.startsWith("0")) d = d.slice(1);
  if (d.length === 12) { const m = /^(\d{2,4})15(\d{6,8})$/.exec(d); if (m && (m[1] + m[2]).length === 10) d = m[1] + m[2]; }
  return d.length === 10 ? d : "";
}
// "3814123456" → "381 412-3456"; Buenos Aires "1141234567" → "11 4123-4567". Si no se entiende, como lo escribieron.
function prvTelLindo(t) {
  const d = prvTelDigitos(t);
  if (!d) return String(t || "").trim();
  return d.startsWith("11") ? "11 " + d.slice(2, 6) + "-" + d.slice(6) : d.slice(0, 3) + " " + d.slice(3, 6) + "-" + d.slice(6);
}

/* ---------- semanas y meses ---------- */
const prvMesLindo = m => PRV_MESES[+m.slice(5, 7) - 1] + " " + m.slice(0, 4);
const prvSemLinda = l => { const [, m, d] = l.split("-").map(Number); return "Semana del lun " + d + "/" + m; };
function prvPorPeriodo(pagos, clave) {
  const t = new Map();
  pagos.forEach(p => { const k = clave(p.dia); t.set(k, (t.get(k) || 0) + (+p.monto || 0)); });
  return [...t.entries()].sort((a, b) => a[0] < b[0] ? 1 : -1);
}
function prvTotalesHtml(pagos) {
  if (!pagos.length) return `<p class="vacio">Todavía no hay pagos.</p>`;
  const sem = prvPorPeriodo(pagos, lunesDe).slice(0, 8), mes = prvPorPeriodo(pagos, d => d.slice(0, 7)).slice(0, 6);
  const fila = (t, m) => `<li><span>${esc(t)}</span><b class="tnum r">${$$(m)}</b></li>`;
  return `<div class="dos prv-tot">
    <div><h3 class="prv-h3">Por semana</h3><ul class="list">${sem.map(([k, m]) => fila(prvSemLinda(k), m)).join("")}</ul></div>
    <div><h3 class="prv-h3">Por mes</h3><ul class="list">${mes.map(([k, m]) => fila(prvMesLindo(k), m)).join("")}</ul></div>
  </div>`;
}

/* ---------- pantalla ---------- */
function prvVista() {
  if (!esDueno()) return `<h2>Proveedores</h2><p class="vacio">Esta pantalla es solo para el dueño.</p>`;
  if (prvSel && prvSel !== "__nuevo" && !prvDe(prvSel)) { prvSel = null; prvModo = null; }
  // Con un proveedor abierto hay un solo "volver": en el celular a la lista; en la compu (lista al lado) a Más.
  const atras = prvSel ? `<button class="volver prv-atras" onclick="prvCerrar()">‹ Proveedores</button><button class="volver prv-atras-mas" onclick="ir('mas')">‹ Más</button>` : "";
  return `<div class="prv-grilla${prvSel ? " prv-abierto" : ""}">${atras}<div class="tit-accion prv-tit"><h2>Proveedores</h2>
      <button class="chip" onclick="prvNuevo()">+ Nuevo</button></div>
    <div class="grilla prv-in${prvSel ? " prv-con-sel" : ""}">
      <div class="prv-izq">${prvListaHtml()}</div>
      <div class="prv-der">${prvSel === "__nuevo" ? prvFichaHtml(null) : prvSel ? prvDetalleHtml(prvDe(prvSel)) : prvElegiHtml()}</div>
    </div></div>`;
}

function prvListaHtml() {
  const act = prvLista.filter(p => p.activo !== false).sort(prvOrden), ina = prvLista.filter(p => p.activo === false).sort(prvOrden);
  if (!prvLista.length) return `<div class="card prv-vacio">
      <p><b>Todavía no cargaste proveedores.</b></p>
      <p class="hint">Sumá el primero y acá vas a ver lo que le comprás, lo que le pagás y lo que le debés.</p>
      <button class="btn" onclick="prvNuevo()">Sumar proveedor</button></div>`;
  const deben = suma(prvDeudas().filter(d => d.debe > 0), "debe");
  const hoy = HOY(), lun = lunesDe(hoy), mes = hoy.slice(0, 8) + "01";
  const fila = p => { const [t, cl] = prvEstado(p.id); return `
    <li class="tocable${prvSel === p.id ? " nuevo" : ""}" role="button" tabindex="0" onclick="prvAbrirProv('${p.id}')" onkeydown="if(event.key==='Enter')prvAbrirProv('${p.id}')">
      <div class="ls"><b>${esc(p.nombre)}</b><small class="${cl}">${esc(t)}</small></div><span class="r flecha-der">›</span></li>`; };
  return `<div class="hero">
      <span class="lab">Lo que les debés</span>
      <span class="big tnum">${$$(deben)}</span>
      <span class="sub">Pagaste ${$$(suma(prvPagosEntre(lun, correrDia(hoy, 1)), "monto"))} esta semana · ${$$(suma(prvPagosEntre(mes, correrDia(hoy, 1)), "monto"))} este mes</span>
    </div>
    <h2>Tus proveedores</h2>
    ${act.length ? `<ul class="list">${act.map(fila).join("")}</ul>` : `<p class="vacio">No tenés proveedores activos.</p>`}
    ${ina.length ? `<details class="mas"${prvVerInactivos ? " open" : ""} ontoggle="prvVerInactivos=this.open"><summary>Desactivados (${ina.length})</summary>
      <div class="cuerpo"><ul class="list">${ina.map(fila).join("")}</ul></div></details>` : ""}
    ${prvPagos.length ? `<details class="mas"><summary>Pagado por semana y por mes (todos)</summary><div class="cuerpo">${prvTotalesHtml(prvPagos)}</div></details>` : ""}`;
}

function prvElegiHtml() {
  return prvLista.length ? `<div class="card prv-elegi"><p class="hint">Tocá un proveedor para ver lo que le compraste, lo que le pagaste y anotar un pago.</p></div>` : "";
}

function prvDetalleHtml(p) {
  if (!p) return "";
  if (prvModo === "editar") return prvFichaHtml(p);
  const c = prvCuenta(p.id), movs = prvMovs(p.id);
  const pagos = prvPagos.filter(x => x.prov === p.id);
  const hist = [...prvCompras.filter(x => x.prov === p.id).map(x => ({ ...x, tipo: "c" })), ...pagos.map(x => ({ ...x, tipo: "p" }))]
    .sort((a, b) => a.dia < b.dia ? 1 : a.dia > b.dia ? -1 : (b.ts || 0) - (a.ts || 0));
  const cl = prvEstado(p.id)[1];
  const acciones = [
    ["Editar datos", `prvEditar()`],
    p.activo === false ? ["Volver a activar", `prvActivo('${p.id}',true)`] : movs ? ["Desactivar", `prvActivo('${p.id}',false)`] : null,
    !movs ? ["Borrar proveedor", `prvBorrarProv('${p.id}')`, true] : null,
  ];
  const dig = prvTelDigitos(p.tel), telMarcar = String(p.tel || "").replace(/[^\d+]/g, "");
  return `<div class="tit-accion prv-cab"><div class="ls"><b class="prv-nom">${esc(p.nombre)}</b>
      <small>${p.activo === false ? "Desactivado · " : ""}${p.tel ? `<span class="tnum">${esc(prvTelLindo(p.tel))}</span>` : "Sin teléfono"}${p.nota ? " · " + esc(p.nota) : ""}</small></div>
      ${menu(acciones)}</div>
    ${telMarcar ? `<div class="prv-contacto${dig ? " dos" : ""}"><a class="btn ghost" href="tel:${esc(telMarcar)}">Llamar</a>${dig ? `<a class="btn ghost" href="https://wa.me/549${dig}" target="_blank" rel="noopener">WhatsApp</a>` : ""}</div>` : ""}
    <div class="hero"><span class="lab">${c.conCompras ? (c.debe < 0 ? "Le pagaste de más" : "Le debés") : "Pagado en total"}</span>
      <span class="big tnum ${cl}">${$$(c.conCompras ? Math.abs(c.debe) : c.pagado)}</span>
      ${c.conCompras && c.debe === 0 ? `<span class="sub">Estás al día</span>` : ""}</div>
    <div class="duo"><div class="tile"><span>Le compraste</span><b class="tnum">${$$(c.comprado)}</b></div>
      <div class="tile"><span>Le pagaste</span><b class="tnum">${$$(c.pagado)}</b></div></div>
    ${prvModo === "pago" || prvModo === "compra" ? prvFormHtml(p, c) : `
    <div class="dos prv-botones">
      <button class="btn" onclick="prvAbrir('pago')">Pagar</button>
      <button class="btn ghost" onclick="prvAbrir('compra')">Anotar compra</button></div>`}
    <h2>Compras y pagos</h2>
    ${hist.length ? `<ul class="list">${hist.map(prvFilaHist).join("")}</ul>` : `<p class="vacio">Sin compras ni pagos todavía. Anotá el primero con los botones de arriba.</p>`}
    ${pagos.length ? `<h2>Lo que le pagaste</h2>${prvTotalesHtml(pagos)}` : ""}`;
}

function prvFilaHist(x) {
  const pago = x.tipo === "p";
  const t = pago ? "Pago " + (x.medio === "Transferencia" ? "por transferencia" : "en efectivo") : "Compra";
  const borrar = pago ? ["Borrar pago", `prvBorrarPago('${x.id}')`, true] : ["Borrar compra", `prvBorrarCompra('${x.id}')`, true];
  return `<li><div class="ls"><b>${t}</b><small>${lindo(x.dia)}${x.nota ? " · " + esc(x.nota) : ""}${x.por ? " · " + esc(nomCorto(x.por)) : ""}</small></div>
    <div class="r con-x"><b class="tnum${pago ? " neg" : ""}">${pago ? "−" : ""}${$$(x.monto)}</b>${menu([borrar])}</div></li>`;
}

function prvFormHtml(p, c) {
  const pago = prvModo === "pago", hoy = HOY();
  return `<div class="card prv-form">
    <b>${pago ? "Pago a " : "Compra a "}${esc(p.nombre)}</b>
    <label class="f" for="prvMonto">${pago ? "¿Cuánto le pagás?" : "¿Cuánto le compraste?"}</label>
    <input id="prvMonto" class="tnum" type="text" inputmode="decimal" autocomplete="off" placeholder="$ 0" value="${esc(prvF.monto || "")}"
      oninput="prvF.monto=this.value">
    ${pago && c.debe > 0 ? `<div class="row prv-todo"><button class="chip" onclick="prvTodo(${c.debe})">Todo lo que le debés: ${$$(c.debe)}</button></div>` : ""}
    ${pago ? `<label class="f">¿Cómo le pagás?</label>
    <div class="seg" role="group" aria-label="Medio de pago">${["Efectivo", "Transferencia"].map(m => { const on = (prvF.medio || "Efectivo") === m;
      return `<button class="chip${on ? " on" : ""}" aria-pressed="${on}" onclick="prvMedio('${m}')">${m}</button>`; }).join("")}</div>
    <p class="hint">${prvF.medio !== "Transferencia" ? "Sale de la caja: la app lo descuenta del efectivo de ese día." : "No toca la caja."}</p>` : ""}
    <div class="dos">
      <div><label class="f" for="prvDia">Fecha</label>
        <input id="prvDia" type="date" max="${hoy}" value="${esc(prvF.dia || hoy)}" onchange="prvF.dia=this.value"></div>
      <div><label class="f" for="prvNota">Nota (opcional)</label>
        <input id="prvNota" type="text" autocomplete="off" maxlength="80" placeholder="${pago ? "Ej. seña" : "Ej. 6 baldes"}" value="${esc(prvF.nota || "")}" oninput="prvF.nota=this.value"></div>
    </div>
    <button class="btn" onclick="${pago ? "prvGuardarPago()" : "prvGuardarCompra()"}">${pago ? "Guardar pago" : "Guardar compra"}</button>
    <button class="btn ghost" onclick="prvCancelar()">Cancelar</button>
  </div>`;
}

function prvFichaHtml(p) {
  const n = !p;
  return `<div class="card prv-form">
    <b>${n ? "Nuevo proveedor" : "Editar " + esc(p.nombre)}</b>
    <label class="f" for="prvNom">Nombre</label>
    <input id="prvNom" type="text" autocomplete="off" maxlength="60" placeholder="Ej. el que trae los baldes" value="${esc(prvF.nombre || "")}" oninput="prvF.nombre=this.value">
    <label class="f" for="prvTel">Teléfono (opcional)</label>
    <input id="prvTel" type="tel" inputmode="tel" autocomplete="off" maxlength="30" placeholder="Ej. 381 412-3456" value="${esc(prvF.tel || "")}" oninput="prvF.tel=this.value">
    <label class="f" for="prvNotaP">Nota (opcional)</label>
    <input id="prvNotaP" type="text" autocomplete="off" maxlength="120" placeholder="Ej. viene los martes" value="${esc(prvF.nota || "")}" oninput="prvF.nota=this.value">
    <button class="btn" onclick="prvGuardarProv()">Guardar</button>
    <button class="btn ghost" onclick="prvCancelar()">Cancelar</button>
  </div>`;
}

/* ---------- acciones de pantalla ---------- */
const prvSoltar = () => { const f = document.activeElement; if (f && f.blur && f !== document.body) f.blur(); };
function prvRepintar() { prvSoltar(); pintar(); }
function prvAbrirProv(id) { prvSel = id; prvModo = null; prvF = {}; prvRepintar(); window.scrollTo(0, 0); }
function prvCerrar() { prvSel = null; prvModo = null; prvF = {}; prvRepintar(); }
function prvNuevo() { prvSel = "__nuevo"; prvModo = null; prvF = {}; prvRepintar(); window.scrollTo(0, 0); setTimeout(() => { const e = $("#prvNom"); if (e) e.focus(); }, 50); }
function prvEditar() { const p = prvDe(prvSel); if (!p) return; prvModo = "editar"; prvF = { nombre: p.nombre || "", tel: p.tel || "", nota: p.nota || "" }; prvRepintar(); }
function prvAbrir(m) { prvModo = m; prvF = { monto: "", medio: "Efectivo", dia: HOY(), nota: "" }; prvRepintar(); setTimeout(() => { const e = $("#prvMonto"); if (e) e.focus(); }, 50); }
function prvCancelar() { if (prvSel === "__nuevo") prvSel = null; prvModo = null; prvF = {}; prvRepintar(); }
function prvMedio(m) { prvF.medio = m; prvRepintar(); }
function prvTodo(c) { prvF.monto = String(Math.round(c / 100) === c / 100 ? c / 100 : (c / 100).toFixed(2).replace(".", ",")); prvRepintar(); }
// Lee lo que quedó en los campos (por si el último cambio no disparó el evento).
function prvLeer() {
  [["#prvMonto", "monto"], ["#prvDia", "dia"], ["#prvNota", "nota"], ["#prvNom", "nombre"], ["#prvTel", "tel"], ["#prvNotaP", "nota"]]
    .forEach(([s, k]) => { const e = $(s); if (e) prvF[k] = e.value; });
}
function prvDiaValido() {
  const d = prvF.dia || HOY();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) { notificar("Elegí la fecha"); return null; }
  if (d > HOY()) { notificar("La fecha no puede ser después de hoy"); return null; }
  return d;
}

/* ---------- guardar ---------- */
async function prvGuardarProv() {
  prvLeer();
  const nombre = String(prvF.nombre || "").trim().replace(/\s+/g, " ");
  if (!nombre) { notificar("Escribí el nombre"); return; }
  const editando = prvSel !== "__nuevo" && prvDe(prvSel);
  const repetido = prvLista.find(p => p.id !== (editando && editando.id) && String(p.nombre).toLowerCase() === nombre.toLowerCase());
  if (repetido) { notificar("Ya tenés un proveedor con ese nombre"); return; }
  if (prvGuardando) return; prvGuardando = true;
  const datos = { nombre, tel: String(prvF.tel || "").trim(), nota: String(prvF.nota || "").trim() };
  try {
    if (editando) {
      await D.guardar("proveedores", editando.id, datos);
      prvModo = null; notificar("Guardado");
    } else {
      const id = D.nuevoId();
      await D.guardar("proveedores", id, { ...datos, activo: true, ord: prvLista.reduce((m, p) => Math.max(m, +p.ord || 0), 0) + 1 });
      prvSel = id; prvModo = null; notificar(nombre + " agregado");
    }
    prvF = {};
  } catch (e) { fallo(e); }
  prvGuardando = false; prvRepintar();
}

async function prvActivo(id, si) {
  try { await D.guardar("proveedores", id, { activo: si }); notificar(si ? "Activado" : "Desactivado: queda guardado con sus movimientos"); }
  catch (e) { fallo(e); }
  prvRepintar();
}

async function prvBorrarProv(id) {
  const p = prvDe(id); if (!p || prvMovs(id)) return;
  try {
    await D.borrar("proveedores", id);
    prvSel = null; prvModo = null; prvRepintar();
    notificar(p.nombre + " borrado", "Deshacer", async () => { try { await D.guardar("proveedores", id, p); prvSel = id; prvRepintar(); } catch (e) { fallo(e); } });
  } catch (e) { fallo(e); }
}

// El gasto espejo de un pago: siempre se arma igual (sirve para crearlo y para restaurarlo).
// Sin el nombre del proveedor: el equipo lee `gastos`. El segundo parámetro se ignora (compatibilidad).
const prvEspejo = (pago, nombre) => ({
  dia: pago.dia, ts: pago.ts, por: pago.por, concepto: "Pago a proveedor", rubro: "Proveedores",
  monto: pago.monto, caja: pago.medio === "Efectivo", pagoProv: pago.id });

async function prvGuardarPago() {
  prvLeer();
  const p = prvDe(prvSel); if (!p) return;
  const monto = cent(prvF.monto);
  if (!(monto > 0)) { notificar("Escribí cuánto le pagás"); return; }
  const dia = prvDiaValido(); if (!dia) return;
  if (prvGuardando) return; prvGuardando = true;
  const medio = prvF.medio === "Transferencia" ? "Transferencia" : "Efectivo";
  const pago = { id: D.nuevoId(), prov: p.id, dia, ts: Date.now(), monto, medio, nota: String(prvF.nota || "").trim(), por: quienAtiende() };
  pago.gasto = "g" + pago.id;
  try {
    await D.guardar("gastos", pago.gasto, prvEspejo(pago, p.nombre));
    await D.guardar("pagosprov", pago.id, pago);
    prvOlvidar(dia);
    prvModo = null; prvF = {};
    const cerrado = medio === "Efectivo" && typeof cierreDe === "function" && cierreDe(dia);
    notificar("Pago de " + $$(monto) + " a " + p.nombre + " guardado" + (cerrado ? ". Ese día ya estaba cerrado: revisá el cierre." : ""),
      "Deshacer", () => prvQuitarPago(pago, true));
  } catch (e) { fallo(e); }
  prvGuardando = false; prvRepintar();
}

async function prvGuardarCompra() {
  prvLeer();
  const p = prvDe(prvSel); if (!p) return;
  const monto = cent(prvF.monto);
  if (!(monto > 0)) { notificar("Escribí cuánto le compraste"); return; }
  const dia = prvDiaValido(); if (!dia) return;
  if (prvGuardando) return; prvGuardando = true;
  const compra = { prov: p.id, dia, ts: Date.now(), monto, nota: String(prvF.nota || "").trim(), por: quienAtiende() };
  const id = D.nuevoId();
  try {
    await D.guardar("compras", id, compra);
    prvOlvidar(dia);
    prvModo = null; prvF = {};
    notificar("Compra de " + $$(monto) + " anotada", "Deshacer", async () => { try { await D.borrar("compras", id); prvOlvidar(dia); prvRepintar(); } catch (e) { fallo(e); } });
  } catch (e) { fallo(e); }
  prvGuardando = false; prvRepintar();
}

// Borra un pago y su gasto espejo. Con "callado" no ofrece Deshacer (es el Deshacer del alta).
async function prvQuitarPago(pago, callado) {
  try {
    await D.borrar("pagosprov", pago.id);
    if (pago.gasto) await D.borrar("gastos", pago.gasto);
    prvOlvidar(pago.dia);
    prvRepintar();
    if (callado) { notificar("Pago deshecho"); return; }
    notificar("Pago borrado", "Deshacer", async () => {
      try {
        if (pago.gasto) await D.guardar("gastos", pago.gasto, prvEspejo(pago, prvNombre(pago.prov)));
        const { id, ...resto } = pago;
        await D.guardar("pagosprov", id, resto);
        prvOlvidar(pago.dia);
        notificar("Pago restaurado"); prvRepintar();
      } catch (e) { fallo(e); }
    });
  } catch (e) { fallo(e); }
}
// También sirve para que el núcleo borre el pago cuando alguien anula su gasto espejo.
function prvBorrarPago(id) {
  const pago = prvPagos.find(x => x.id === id);
  if (pago) return prvQuitarPago({ ...pago });
}
async function prvBorrarCompra(id) {
  const c = prvCompras.find(x => x.id === id); if (!c) return;
  try {
    await D.borrar("compras", id); prvOlvidar(c.dia); prvRepintar();
    notificar("Compra borrada", "Deshacer", async () => { try { const { id: i, ...resto } = c; await D.guardar("compras", i, resto); prvOlvidar(c.dia); prvRepintar(); } catch (e) { fallo(e); } });
  } catch (e) { fallo(e); }
}

/* ---------- estilos propios (solo el armado de esta pantalla) ---------- */
(function prvEstilos() {
  const s = document.createElement("style");
  s.textContent = `
.prv-grilla{container-type:inline-size}
#app .prv-in{display:block}
#app .prv-in.prv-con-sel>.prv-izq{display:none}
#app .prv-in:not(.prv-con-sel)>.prv-der{display:none}
#app:has(.prv-abierto)>.volver{display:none}
.prv-atras,.prv-atras-mas{margin:0;min-height:48px}
.prv-atras-mas{display:none}
.prv-tit{margin-top:0}
.prv-tit h2{margin:var(--s3,12px) 0 var(--s4,16px);font-size:var(--t-l);font-weight:var(--peso-f);color:var(--ink);letter-spacing:-.01em}
.prv-abierto .prv-tit h2{margin-top:0}
.prv-contacto{margin:var(--s3,12px) 0 0}
.prv-contacto .btn{min-height:48px;display:flex;align-items:center;justify-content:center;text-decoration:none}
.prv-contacto:not(.dos) .btn{width:100%}
.prv-cab{margin-top:0}
.prv-nom{font-size:var(--t-l,20px);font-weight:600;white-space:normal}
.prv-cab small{display:block;color:var(--mute)}
.prv-cab small a{color:inherit}
.prv-form{margin-top:var(--s4,16px)}
.prv-form input{width:100%}
.prv-form .seg .chip,.prv-todo .chip{min-height:48px}
.prv-botones .btn,.prv-form .btn{min-height:48px}
.prv-botones .btn{padding-left:8px;padding-right:8px;white-space:nowrap}
.prv-todo{margin-top:var(--s2,8px)}
.prv-h3{font-size:var(--t-xs,12px);font-weight:500;color:var(--mute);margin:var(--s3,12px) 0 var(--s2,8px)}
.prv-tot .list li{gap:8px}
.prv-tot .list li span{min-width:0;font-size:var(--t-s,14px)}
.prv-elegi{margin-top:var(--s3,12px)}
.prv-vacio .btn{margin-top:var(--s3,12px)}
@container (min-width:720px){
  #app .prv-in{display:grid;grid-template-columns:minmax(260px,2fr) 3fr;gap:var(--s5,24px);align-items:start}
  #app .prv-grilla .prv-in.prv-in>.prv-izq,#app .prv-grilla .prv-in.prv-in>.prv-der{display:block}
  #app .prv-in>.prv-der{position:sticky;top:var(--s3,12px)}
  .prv-atras{display:none}
  .prv-atras-mas{display:inline-flex}
  /* un solo número grande a la vez: con un proveedor abierto, el total de la lista se achica */
  .prv-con-sel .prv-izq .hero .big{font-size:var(--t-l,22px);margin:2px 0}
}
@media (max-width:420px){.prv-tot{grid-template-columns:1fr}}`;
  document.head.appendChild(s);
})();

window.FRIGO_MOD.push({
  nombre: "proveedores",
  cols: { proveedores: { soloDueno: true }, compras: { soloDueno: true }, pagosprov: { soloDueno: true } },
  destinos: { proveedores: x => { prvLista = x; }, compras: x => { prvCompras = x; }, pagosprov: x => { prvPagos = x; } },
  vistas: { proveedores: prvVista },
  padre: { proveedores: "mas" },
  mas: () => [["proveedores", "Proveedores", "Compras, pagos y lo que debés", esDueno()]],
});
