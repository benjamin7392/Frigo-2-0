/* m-stock.js — Stock e inventario de FRIGO (Hay / Poco / No hay) y mensaje de lo que falta.
   Ver ARQUITECTURA.md. Reemplaza la vista "faltan" del núcleo.

   Dos listas con el mismo estilo:
   - "venta": lo que vendemos. Sabores (colección `sabores`, campo baldes: 1 Hay, 0.5 Poco, 0 No hay)
     + productos del menú (P, menos Helados, Achilata y Extras) + "Balde de 3 litros" + lo que se agregue.
   - "insumo": papel, servilletas, conos… (colección `items`). Los "propuestos" los aprueba el dueño.
   Cada marca Poco/No hay queda en `faltas`: una fila por ítem y por día (id <día>_<ítem>). */
"use strict";

let stkItems = [], stkFaltas = [], stkListo = false;
let stkNuevoAbierto = false, stkTab = "todo", stkBusca = "", stkEditar = false, stkMsg = false, stkGrupoNuevo = "insumos";
const stkSel = new Set(), stkPend = {};
// Grupos abiertos en "Todo": solo Sabores al empezar; se recuerda en la sesión.
const stkAbiertos = (() => { try { const a = JSON.parse(sessionStorage.getItem("stkAbiertos") || "null"); if (Array.isArray(a)) return new Set(a); } catch (e) {} return new Set(["sabores"]); })();
let stkMio = null, stkSembrando = false, stkReloj = null, stkAlEncenderUnaVez = false;

const STK_GRUPOS = [["sabores", "Sabores", "venta"], ["palitos", "Palitos", "venta"], ["tortas", "Tortas", "venta"],
  ["baldes", "Baldes", "venta"], ["productos", "Otros productos", "venta"], ["insumos", "Insumos", "insumo"]];
const STK_EST = { hay: ["s-v", "Hay"], poco: ["s-a", "Poco"], no: ["s-r", "No hay"] };
// Lo que pidió el dueño, y lo que se le propone (no entra a la lista ni al mensaje hasta que lo apruebe).
const STK_INSUMOS = ["Papel", "Servilletas", "Conos", "Vasitos", "Conos dobles", "Cucuruchones", "Potes térmicos"];
const STK_PROPUESTOS = ["Cucharitas", "Bolsas", "Tapas de potes", "Rollos de ticket", "Conos americanos", "Baño de chocolate", "Guantes", "Bolsas de residuos"];
// Líneas del menú que no son ítems de stock: el helado por kilo depende de los sabores.
const STK_FUERA = ["Helados", "Achilata", "Extras"];
const STK_ESPERA_FALTA = 6000;   // la marca se anota en `faltas` pasado el "Deshacer" (5 s)

const stkSlug = s => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
const stkNorm = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const stkIdSeguro = s => String(s).replace(/[^A-Za-z0-9_-]/g, "_");
const stkNombreGrupo = g => (STK_GRUPOS.find(x => x[0] === g) || [, "Otros productos"])[1];
const stkListaDe = g => g === "insumos" ? "insumo" : "venta";
function stkGrupoDe(linea) { return linea === "Palitos" ? "palitos" : linea === "Tortas" ? "tortas" : "productos"; }
const stkEsDeStock = p => p && p.linea && !STK_FUERA.includes(p.linea) && !(p.mx > 0) && !(p.litros > 0) && !(p.bochas > 0);
const stkSacados = () => { const a = ajuste("stkSacados", []); return Array.isArray(a) ? a : []; };

/* ---------- qué hay en cada lista ---------- */
// Lo que tiene que existir: productos del menú, balde de 3 L, insumos y propuestos. Ids fijos: dos celulares no duplican.
function stkSemillas() {
  const s = P.filter(stkEsDeStock).map(p => ({ id: "p_" + stkIdSeguro(p.id), nombre: p.nombre, grupo: stkGrupoDe(p.linea), lista: "venta", ord: 100 + (+p.ord || 0), estado: "hay" }));
  s.push({ id: "v_balde3l", nombre: "Balde de 3 litros", grupo: "baldes", lista: "venta", ord: 500, estado: "hay" });
  STK_INSUMOS.forEach((n, k) => s.push({ id: "i_" + stkSlug(n), nombre: n, grupo: "insumos", lista: "insumo", ord: 1000 + k, estado: "hay" }));
  STK_PROPUESTOS.forEach((n, k) => s.push({ id: "i_" + stkSlug(n), nombre: n, grupo: "insumos", lista: "insumo", ord: 1100 + k, estado: "propuesto" }));
  return s;
}
// Ítems guardados + los que todavía no se crearon (así nadie espera a que el dueño abra la app).
function stkTodosItems() {
  const docs = stkItems.filter(x => x && (x.lista === "venta" || x.lista === "insumo") && x.nombre);
  const hay = new Set(docs.map(x => x.id)), fuera = new Set(stkSacados());
  const faltan = stkSemillas().filter(d => !hay.has(d.id) && !fuera.has(d.id)).map(d => ({ ...d, virtual: true }));
  return docs.concat(faltan).map(x => ({ ...x, grupo: STK_GRUPOS.some(g => g[0] === x.grupo) ? x.grupo : (x.lista === "insumo" ? "insumos" : "productos"),
    estado: ["hay", "poco", "no", "propuesto"].includes(x.estado) ? x.estado : "hay" }));
}
// "Poco" es una marca propia (campo poco), no se deduce de los baldes: un 0,3 de la versión vieja es "Hay".
// Si alguien marcó "Hay" desde la venta (solo cambia baldes a 1), la marca vieja de poco ya no vale.
function stkEstSabor(i) {
  if (!cargado(i)) return "hay";       // nunca se cargó: no se bloquea (igual que el núcleo)
  const b = baldes(i), s = S.find(x => x.id === "s" + i) || {};
  return b <= NADA ? "no" : s.poco && b < 0.75 ? "poco" : "hay";
}
const stkSabores = () => MENU.map((n, i) => ({ id: "s" + i, i, nombre: n, grupo: "sabores", lista: "venta", estado: stkEstSabor(i), ord: i, sabor: true }));
// Todas las filas activas (sin propuestos), por grupo y, dentro de cada grupo, en orden alfabético.
function stkFilas() {
  const gi = g => STK_GRUPOS.findIndex(x => x[0] === g);
  return stkSabores().concat(stkTodosItems().filter(x => x.estado !== "propuesto"))
    .sort((a, b) => gi(a.grupo) - gi(b.grupo) || a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" }));
}
const stkBuscarFila = id => stkFilas().concat(stkTodosItems()).find(x => x.id === id);
// Lo anotado a mano ("Otras cosas que faltan") y lo viejo que quedó en `sabores` como insumo.
const stkOtras = () => FA.map(x => ({ ...x, col: "faltantes" })).concat(S.filter(x => x.tipo === "insumo").map(x => ({ ...x, col: "sabores" })));

/* ---------- para otros módulos (cierre, tablero) ---------- */
// { venta: [{ nombre, grupo, estado }], insumo: [...] } — estado "no" o "poco". Lo anotado suelto va en insumo, grupo "otras".
function stkFaltantes() {
  const f = stkFilas().filter(x => x.estado === "no" || x.estado === "poco");
  const ord = (a, b) => (a.estado === b.estado ? 0 : a.estado === "no" ? -1 : 1);
  const de = l => f.filter(x => x.lista === l).map(x => ({ id: x.id, nombre: x.nombre, grupo: x.grupo, estado: x.estado }));
  return { venta: de("venta"), insumo: de("insumo").concat(stkOtras().map(x => ({ id: x.id, nombre: x.nombre, grupo: "otras", estado: "no" }))) };
}
// Qué faltó más seguido entre dos días (desde incluido, hasta excluido). Cuenta días distintos por ítem.
// Usa lo escuchado en vivo (31 días); para más atrás, pasar lo leído con D.traer("faltas", desde, hasta).
function stkFaltasFrecuentes(desde, hasta, lista) {
  desde = desde || correrDia(HOY(), -31); hasta = hasta || correrDia(HOY(), 1);
  const m = new Map();
  (lista || stkFaltas).filter(x => x && x.dia >= desde && x.dia < hasta).forEach(x => {
    const k = x.item || x.nombre;
    if (!m.has(k)) m.set(k, { item: k, nombre: x.nombre, grupo: x.grupo, lista: x.lista, dias: new Set() });
    m.get(k).dias.add(x.dia);
  });
  return [...m.values()].map(x => ({ item: x.item, nombre: x.nombre, grupo: x.grupo, lista: x.lista, veces: x.dias.size }))
    .sort((a, b) => b.veces - a.veces || String(a.nombre).localeCompare(String(b.nombre), "es"));
}

/* ---------- marcar ---------- */
function stkPonerSabor(i, b, poco) {
  // Quien vende solo puede tocar los campos baldes y poco (así lo piden las reglas). Solo el dueño crea el sabor.
  poco = !!poco && b > NADA;
  const datos = esDueno() ? { nombre: MENU[i], baldes: b, poco, ord: i, activo: true } : { baldes: b, poco };
  ultimoMio = { id: "s" + i, t: Date.now() };
  return D.guardar("sabores", "s" + i, datos);
}
function stkPonerItem(f, estado) {
  stkMio = { id: f.id, t: Date.now() };
  return D.guardar("items", f.id, { nombre: f.nombre, grupo: f.grupo, lista: f.lista, ord: +f.ord || 0, estado, por: quienAtiende(), ts: Date.now() });
}
const STK_BALDES = { hay: 1, poco: 0.5, no: 0 };
// Lo que hay que guardar para volver una fila a como estaba.
const stkFoto = f => f.sabor ? { f, b: cargado(f.i) ? baldes(f.i) : null, poco: f.estado === "poco" } : { f, estado: f.estado };
function stkVolver(foto) {
  if (foto.f.sabor) return stkPonerSabor(foto.f.i, foto.b == null ? 1 : foto.b, foto.poco);
  return stkPonerItem(foto.f, foto.estado);
}
function stkMarcar(id, estado) {
  if (!puedeVender() || !STK_EST[estado]) return;
  const f = stkBuscarFila(id); if (!f || f.estado === estado) return;
  if (stkSinCargar(f)) { notificar("Todavía no está cargado: pedile al dueño que abra la app"); return; }
  const foto = stkFoto(f);
  (f.sabor ? stkPonerSabor(f.i, STK_BALDES[estado], estado === "poco") : stkPonerItem(f, estado)).then(() => {
    if (estado === "hay") stkSoltarFalta(id); else stkAnotarFalta(f, estado);
    const txt = f.nombre + ": " + (estado === "hay" ? "hay" : estado === "poco" ? "queda poco" : "no hay");
    notificar(txt, "Deshacer", () => { stkSoltarFalta(id); stkVolver(foto).then(pintar).catch(fallo); });
    pintar();
  }).catch(fallo);
}
// Un sabor sin documento en la nube solo lo crea el dueño (las reglas no dejan a nadie más).
const stkSinCargar = f => f.sabor && !esDueno() && !cargado(f.i);
// La marca se anota en `faltas` unos segundos después: si se deshace, no cuenta.
function stkAnotarFalta(f, estado) {
  stkSoltarFalta(f.id);
  const datos = { item: f.id, nombre: f.nombre, grupo: f.grupo, lista: f.lista, estado, dia: HOY(), ts: Date.now(), por: quienAtiende() };
  stkPend[f.id] = { datos, t: setTimeout(() => stkGuardarFalta(f.id), STK_ESPERA_FALTA) };
}
function stkSoltarFalta(id) { if (stkPend[id]) { clearTimeout(stkPend[id].t); delete stkPend[id]; } }
function stkGuardarFalta(id) {
  const p = stkPend[id]; if (!p) return;
  clearTimeout(p.t); delete stkPend[id];
  // Una sola fila por ítem y por día: si se vuelve a marcar, se actualiza la misma.
  Promise.resolve(D.guardar("faltas", stkIdSeguro(p.datos.dia + "_" + id), p.datos)).catch(() => {});
}
const stkGuardarFaltasYa = () => Object.keys(stkPend).forEach(stkGuardarFalta);

/* ---------- ya llegó ---------- */
function stkLlego(ids) {
  if (!puedeVender()) return;
  const filas = ids.map(stkBuscarFila).filter(f => f && f.estado !== "hay" && !stkSinCargar(f));
  if (!filas.length) return;
  const fotos = filas.map(stkFoto);
  filas.forEach(f => stkSoltarFalta(f.id));
  Promise.all(filas.map(f => f.sabor ? stkPonerSabor(f.i, 1) : stkPonerItem(f, "hay"))).then(() => {
    stkSel.clear();
    notificar(filas.length === 1 ? filas[0].nombre + ": ya llegó" : "Llegaron " + filas.length + " cosas", "Deshacer",
      () => Promise.all(fotos.map(stkVolver)).then(pintar).catch(fallo));
    pintar();
  }).catch(fallo);
}
function stkTildar(id, si) {
  if (si) stkSel.add(id); else stkSel.delete(id);
  const b = $("#stk-llego"), pie = $(".stk-pie");
  if (b) b.textContent = "Ya llegó lo marcado" + (stkSel.size ? " (" + stkSel.size + ")" : "");
  if (pie) pie.hidden = !stkSel.size;
}
const stkLlegoMarcado = () => stkLlego([...stkSel]);
const stkLlegoTodo = lista => stkLlego(stkFilas().filter(x => x.lista === lista && x.estado !== "hay").map(x => x.id));

/* ---------- agregar, borrar, propuestos ---------- */
function stkAgregar() {
  if (!puedeVender()) return;
  const el = $("#stk-nuevo"), nombre = (el && el.value || "").trim().replace(/\s+/g, " ").slice(0, 60);
  if (!nombre) { if (el) el.focus(); return; }
  const ya = stkFilas().concat(stkTodosItems()).find(x => stkNorm(x.nombre) === stkNorm(nombre));
  if (ya && ya.estado === "propuesto" && esDueno()) { el.value = ""; return stkAprobar(ya.id); }
  if (ya && ya.estado !== "propuesto") { notificar(ya.nombre + " ya está en la lista"); return; }
  const lista = stkListaDe(stkGrupoNuevo), nItems = stkItems.length;
  // Id a partir del nombre: el mismo ítem cargado desde dos celulares queda en un solo documento.
  const slug = stkSlug(nombre).slice(0, 70);
  const f = { id: "u_" + (slug || D.nuevoId()), nombre, grupo: stkGrupoNuevo, lista, ord: 2000 + nItems };
  el.value = ""; el.blur();
  stkPonerItem(f, "hay").then(() => { notificar("Agregado: " + nombre); pintar(); }).catch(fallo);
}
function stkBorrar(id) {
  if (!esDueno()) return;
  const f = stkTodosItems().find(x => x.id === id); if (!f) return;
  const copia = { ...f }; delete copia.virtual;
  const sembrado = !/^u_/.test(id), sac = stkSacados();
  stkSoltarFalta(id); stkSel.delete(id);
  const pasos = [];
  if (sembrado && !sac.includes(id)) pasos.push(setAjuste("stkSacados", sac.concat(id)));
  if (!f.virtual) pasos.push(D.borrar("items", id));
  Promise.all(pasos).then(() => {
    notificar((f.estado === "propuesto" ? "Descartado: " : "Borrado: ") + f.nombre, "Deshacer", () => {
      const p = [setAjuste("stkSacados", stkSacados().filter(x => x !== id))];
      if (!f.virtual) p.push(D.guardar("items", id, copia));
      Promise.all(p).then(pintar).catch(fallo);
    });
    pintar();
  }).catch(fallo);
}
function stkAprobar(id) {
  if (!esDueno()) return;
  const f = stkTodosItems().find(x => x.id === id); if (!f) return;
  stkPonerItem(f, "hay").then(() => {
    notificar("Sumado a la lista: " + f.nombre, "Deshacer", () => stkPonerItem(f, "propuesto").then(pintar).catch(fallo));
    pintar();
  }).catch(fallo);
}

/* ---------- siembra: solo la app del dueño crea lo que falta (una vez, con ids fijos) ---------- */
async function stkSembrar() {
  if (stkSembrando || !D || !esDueno() || !stkListo || !P.length) return;
  if (D.modo === "cloud" && !D.enVivo) return;          // con datos viejos del celular no se crea nada
  const hay = new Map(stkItems.map(x => [x.id, x])), fuera = new Set(stkSacados());
  const nuevos = stkSemillas().filter(d => !hay.has(d.id) && !fuera.has(d.id));
  // Si el dueño le cambió el nombre a un producto, el ítem lo sigue.
  const renombrar = stkSemillas().filter(d => /^p_/.test(d.id) && hay.has(d.id) && hay.get(d.id).nombre !== d.nombre);
  // Sabores del menú sin documento: los crea el dueño (quien vende no puede crearlos).
  const sabores = MENU.map((n, i) => i).filter(i => MENU[i] && !cargado(i));
  if (!nuevos.length && !renombrar.length && !sabores.length) return;
  stkSembrando = true;
  try {
    for (const d of nuevos) {
      // En la nube se pregunta al servidor: nunca se pisa un estado que ya esté guardado.
      if (D.modo === "cloud" && D.uno && await D.uno("items", d.id)) continue;
      await D.guardar("items", d.id, { nombre: d.nombre, grupo: d.grupo, lista: d.lista, ord: d.ord, estado: d.estado, por: quien, ts: Date.now() });
    }
    for (const d of renombrar) await D.guardar("items", d.id, { nombre: d.nombre });
    for (const i of sabores) {
      if (cargado(i)) continue;
      if (D.modo === "cloud" && D.uno && await D.uno("sabores", "s" + i)) continue;
      await D.guardar("sabores", "s" + i, { nombre: MENU[i], baldes: 1, ord: i, activo: true });
    }
  } catch (e) { console.error("stock", e); }
  stkSembrando = false;
}

/* ---------- avisos en los otros celulares ---------- */
function stkAvisar(antes, ahora) {
  if (!antes.length || !puedeVender()) return;
  const ya = new Map(antes.map(x => [x.id, x.estado]));
  const mio = stkMio && Date.now() - stkMio.t < 8000 ? stkMio.id : null;
  const nuevos = ahora.filter(x => x.id !== mio && x.estado === "no" && ya.has(x.id) && ya.get(x.id) !== "no");
  if (nuevos.length) aviso("No hay: " + listar(nuevos.map(x => x.nombre || "algo")), "Ver", stkIrFalta);
}

/* ---------- mensaje ---------- */
function stkTexto(lista) {
  const f = stkFaltantes()[lista].filter(x => x.grupo !== "otras");
  const otras = lista === "insumo" ? stkOtras().map(x => x.nombre) : [];
  if (!f.length && !otras.length) return "";
  let t = "Frigo · " + (lista === "venta" ? "Pedido de helados y productos" : "Pedido de insumos") + "\n" + lindo(HOY()) + "\n";
  STK_GRUPOS.forEach(([g, nom]) => {
    const de = f.filter(x => x.grupo === g).sort((a, b) => a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" }));
    if (de.length) t += "\n" + (g === "sabores" ? "Sabores de helado" : nom) + ":\n" + de.map(x => "• " + x.nombre + (x.estado === "poco" ? " (queda poco)" : " (no hay)")).join("\n") + "\n";
  });
  if (otras.length) t += "\nOtras cosas:\n" + otras.map(x => "• " + x).join("\n") + "\n";
  return t.trim();
}
const stkWa = t => "https://wa.me/?text=" + encodeURIComponent(t);
function stkCopiar(lista) {
  const t = stkTexto(lista); if (!t) return;
  const ok = () => notificar("Copiado. Pegalo donde quieras.");
  const aMano = () => {
    try {
      const a = document.createElement("textarea"); a.value = t; a.setAttribute("readonly", ""); a.style.position = "fixed"; a.style.opacity = "0";
      document.body.appendChild(a); a.select(); const r = document.execCommand("copy"); a.remove();
      r ? ok() : notificar("No se pudo copiar");
    } catch (e) { notificar("No se pudo copiar"); }
  };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(ok, aMano); else aMano();
}
function stkAbrirMsg() { stkMsg = !stkMsg; pintar(); if (stkMsg) { const m = $("#stk-msg"); if (m && m.scrollIntoView) m.scrollIntoView({ block: "start", behavior: "smooth" }); } }
// Un solo botón lleno en pantalla: WhatsApp del primer bloque con algo que pedir; el resto, de borde.
function stkBloqueMsg(lista, lleno) {
  const t = stkTexto(lista), tit = lista === "venta" ? "Pedido de helados y productos" : "Pedido de insumos";
  return `<div class="card stk-msg-card" data-lista="${lista}"><h3 class="stk-h3">${tit}</h3>
    ${t ? `<div class="stk-msg">${esc(t)}</div>
    <div class="stk-acc2"><button class="btn ghost" onclick="stkCopiar('${lista}')">Copiar</button>
      <a class="btn stk-wa${lleno ? "" : " ghost"}" href="${esc(stkWa(t))}" target="_blank" rel="noopener">Mandar por WhatsApp</a></div>`
    : `<p class="vacio">Nada que pedir.</p>`}</div>`;
}

/* ---------- pantalla ---------- */
function stkIrFalta() { stkTab = "falta"; irHoy("faltan"); }
function stkBuscar(v) { stkBusca = v; const c = $("#stk-cuerpo"); if (c) c.innerHTML = stkCuerpo(); }
function stkToggle(g, abierto) {
  if (stkBusca) return;                 // buscando se abre todo: no cuenta como elección
  if (abierto) stkAbiertos.add(g); else stkAbiertos.delete(g);
  try { sessionStorage.setItem("stkAbiertos", JSON.stringify([...stkAbiertos])); } catch (e) {}
}
const stkEstado = e => `<span class="estado ${e}">${STK_EST[e][1]}</span>`;
// Una línea por fila: nombre a la izquierda, Hay / Poco / No hay a la derecha (el botón marcado ya dice el estado).
function stkFila(f) {
  const borrable = stkEditar && esDueno() && !f.sabor;
  const botones = puedeVender() && !(stkEditar && esDueno());
  return `<li class="stk-fila" data-id="${f.id}">
    <b class="stk-nom">${esc(f.nombre)}</b>
    ${borrable ? `<button class="btn ghost stk-borrar" onclick="stkBorrar('${f.id}')">Borrar</button>`
    : botones ? `<div class="stk3" role="group" aria-label="${esc(f.nombre)}">${["hay", "poco", "no"].map(e => `<button class="stk-b b-${e}${f.estado === e ? " on" : ""}" aria-pressed="${f.estado === e}" onclick="stkMarcar('${f.id}','${e}')">${STK_EST[e][1]}</button>`).join("")}</div>`
    : stkEstado(f.estado)}
  </li>`;
}
function stkGrupo(g, nom, filas, buscando) {
  const nNo = filas.filter(x => x.estado === "no").length, nPoco = filas.filter(x => x.estado === "poco").length;
  const resumen = [filas.length + (filas.length === 1 ? " ítem" : " ítems"), nNo ? nNo + " no hay" : "", nPoco ? nPoco + " poco" : ""].filter(Boolean).join(" · ");
  return `<details class="mas grupo stk-g"${buscando || stkAbiertos.has(g) ? " open" : ""} ontoggle="stkToggle('${g}',this.open)">
    <summary>${nom}<span>${resumen}</span></summary>
    <ul class="list">${filas.map(stkFila).join("")}</ul></details>`;
}
function stkCuerpo() {
  const q = stkNorm(stkBusca), buscando = !!q;
  const filas = stkFilas().filter(x => !q || stkNorm(x.nombre).includes(q) || stkNorm(stkNombreGrupo(x.grupo)).includes(q));
  const lado = (lista, tit) => {
    const gs = STK_GRUPOS.filter(g => g[2] === lista).map(([g, nom]) => [g, nom, filas.filter(x => x.grupo === g)]).filter(x => x[2].length);
    const props = lista === "insumo" && esDueno() && !q ? stkTodosItems().filter(x => x.estado === "propuesto") : [];
    if (!gs.length && !props.length) return "";
    return `<section class="stk-lado"><h2>${tit}</h2>
      ${props.length ? `<div class="card stk-props"><b>¿Los sumamos a insumos?</b><p class="hint">Son ideas. Hasta que digas que sí, no aparecen en la lista ni en el mensaje.</p>
        <ul class="list">${props.map(x => `<li><b>${esc(x.nombre)}</b><div class="stk-acc2 chico">
          <button class="btn ghost" onclick="stkAprobar('${x.id}')">Sumar</button><button class="btn ghost" onclick="stkBorrar('${x.id}')">No va</button></div></li>`).join("")}</ul></div>` : ""}
      ${stkEditar && esDueno() && lista === "venta" ? `<p class="hint">Los sabores salen del menú: se borran desde Productos.</p>` : ""}
      ${gs.map(([g, nom, fs]) => stkGrupo(g, nom, fs, buscando)).join("")}</section>`;
  };
  const html = lado("venta", "Lo que vendemos") + lado("insumo", "Insumos");
  return html ? `<div class="stk-dos grilla">${html}</div>` : `<p class="vacio">No hay nada con “${esc(stkBusca)}”.</p>`;
}
function stkAgregarHtml() {
  if (!puedeVender()) return "";
  return `<details class="mas stk-nuevo"${stkNuevoAbierto ? " open" : ""} ontoggle="stkNuevoAbierto=this.open"><summary>Agregar algo a la lista</summary><div class="cuerpo">
    <label class="f" for="stk-nuevo">Qué es</label>
    <input id="stk-nuevo" maxlength="60" placeholder="Ej. Cucharitas" autocomplete="off" onkeydown="if(event.key==='Enter')stkAgregar()">
    <p class="f">Dónde va</p>
    <div class="row stk-grupos">${STK_GRUPOS.filter(g => g[0] !== "sabores").map(([g, nom]) => `
      <button class="chip${stkGrupoNuevo === g ? " on" : ""}" aria-pressed="${stkGrupoNuevo === g}" onclick="stkGrupoNuevo='${g}';document.querySelectorAll('.stk-grupos .chip').forEach(b=>{const s=b===this;b.classList.toggle('on',s);b.setAttribute('aria-pressed',s)})">${nom}</button>`).join("")}</div>
    <button class="btn" onclick="stkAgregar()">Agregar</button>
    <p class="hint">Los sabores nuevos se suman desde el menú.${esDueno() ? " Para borrar, tocá <b>Editar</b> arriba." : ""}</p></div></details>`;
}
function stkOtrasHtml() {
  const o = stkOtras();
  return `<details class="mas"${o.length ? " open" : ""}><summary>Otras cosas que faltan${o.length ? ` <b>${o.length}</b>` : ""}</summary>
    <div class="cuerpo">
      ${puedeVender() ? `<div class="campo-boton"><input id="ins" aria-label="Otra cosa que falta" placeholder="Ej. detergente" onkeydown="if(event.key==='Enter')agregarInsumo()"><button class="chip" onclick="agregarInsumo()">Anotar</button></div>` : ""}
      <p class="hint">Van al pedido de insumos.</p>
      ${o.length ? `<ul class="list">${o.map(x => `
        <li><span>${esc(x.nombre)}</span>${puedeVender() ? `<button class="chip" onclick="D.borrar('${x.col}','${stkIdSeguro(x.id)}')">Ya lo compré</button>` : ""}</li>`).join("")}</ul>`
        : `<p class="vacio">Nada pendiente.</p>`}
    </div></details>`;
}
function stkFaltaHtml() {
  const f = stkFilas().filter(x => x.estado !== "hay");
  [...stkSel].forEach(id => { if (!f.some(x => x.id === id)) stkSel.delete(id); });
  const lado = (lista, tit) => {
    const de = f.filter(x => x.lista === lista).sort((a, b) => a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" }));
    return `<section class="stk-lado"><h2>${tit}</h2>
      ${de.length ? `<ul class="list stk-chk">${de.map(x => `
        <li><label><input type="checkbox" ${stkSel.has(x.id) ? "checked" : ""} ${puedeVender() ? "" : "disabled"} onchange="stkTildar('${x.id}',this.checked)">
          <span class="ls"><b>${esc(x.nombre)}</b><small>${stkNombreGrupo(x.grupo)}</small></span>${stkEstado(x.estado)}</label></li>`).join("")}</ul>
        ${puedeVender() ? `<button class="btn ghost" onclick="stkLlegoTodo('${lista}')">Ya llegó todo${de.length > 1 ? " (" + de.length + ")" : ""}</button>` : ""}`
        : `<p class="vacio">No falta nada.</p>`}</section>`;
  };
  return `<div class="stk-dos grilla">${lado("venta", "Helados y productos")}${lado("insumo", "Insumos")}</div>
    ${puedeVender() && f.length ? `<div class="stk-pie"${stkSel.size ? "" : " hidden"}><button class="btn" id="stk-llego" onclick="stkLlegoMarcado()">Ya llegó lo marcado${stkSel.size ? " (" + stkSel.size + ")" : ""}</button></div>` : ""}`;
}
function stkVista() {
  stkCss();
  if (esDueno()) setTimeout(stkSembrar, 0);
  const fl = stkFaltantes(), nF = fl.venta.length + fl.insumo.length;
  // El título no salta al cambiar de pestaña: el lugar del botón Editar queda reservado (.stk-tit).
  return `<div class="tit-accion stk-tit"><h2>Stock</h2>
    ${esDueno() && stkTab === "todo" ? `<button class="chip${stkEditar ? " on" : ""}" onclick="stkEditar=!stkEditar;pintar()">${stkEditar ? "Listo" : "Editar"}</button>` : ""}</div>
  <div class="seg" role="tablist">
    <button class="chip${stkTab === "todo" ? " on" : ""}" role="tab" aria-selected="${stkTab === "todo"}" onclick="stkTab='todo';pintar()">Todo</button>
    <button class="chip${stkTab === "falta" ? " on" : ""}" role="tab" aria-selected="${stkTab === "falta"}" onclick="stkTab='falta';stkEditar=false;pintar()">Lo que falta${nF ? " (" + nF + ")" : ""}</button>
  </div>
  ${puedeVender() ? `<button class="btn${stkMsg ? " ghost" : ""}" onclick="stkAbrirMsg()" ${nF || stkMsg ? "" : "disabled"}>${stkMsg ? "Cerrar el mensaje" : "Armar mensaje de lo que falta"}</button>` : ""}
  ${stkMsg ? `<div id="stk-msg" class="stk-dos grilla">${stkBloqueMsg("venta", !!stkTexto("venta"))}${stkBloqueMsg("insumo", !stkTexto("venta"))}</div>` : ""}
  ${stkTab === "falta" ? stkFaltaHtml() + stkOtrasHtml() : `
    <p class="hint">${puedeVender() ? "Tocá <b>Hay</b>, <b>Poco</b> o <b>No hay</b>. Poco y No hay pasan solos a <b>Lo que falta</b>." : "Así está cada cosa."}</p>
    <input id="stk-busca" type="search" class="stk-busca" placeholder="Buscar" aria-label="Buscar en el stock" autocomplete="off" value="${esc(stkBusca)}" oninput="stkBuscar(this.value)">
    <div id="stk-cuerpo">${stkCuerpo()}</div>
    ${stkAgregarHtml()}${stkOtrasHtml()}`}`;
}
// Bloque en Hoy: una línea con lo que falta (solo si falta algo).
function stkHoy() {
  if (typeof dia !== "undefined" && dia !== HOY()) return null;
  stkCss();
  const fl = stkFaltantes(), todo = fl.venta.concat(fl.insumo);
  if (!todo.length) return null;
  const nNo = todo.filter(x => x.estado === "no").length, nPoco = todo.length - nNo;
  const cuenta = [nNo ? nNo + " no hay" : "", nPoco ? nPoco + " poco" : ""].filter(Boolean).join(" · ");
  return `<div class="urgente stk-hoy${nNo ? "" : " pend"}" role="button" tabindex="0" onclick="stkIrFalta()" onkeydown="if(event.key==='Enter')stkIrFalta()">
    <span><b>Falta:</b> ${cuenta}. ${esc(listar(todo.map(x => x.nombre), 3))}</span> <u>Ver</u></div>`;
}

function stkCss() {
  if (document.getElementById("stk-css")) return;
  const s = document.createElement("style"); s.id = "stk-css";
  s.textContent = `
.stk-tit{min-height:48px}
.list li.stk-fila{flex-wrap:nowrap;gap:var(--s2);padding:4px var(--s2) 4px var(--s4);min-height:56px}
.stk-fila .stk-nom{display:block;flex:1 1 auto;min-width:0;font-weight:var(--peso-m);white-space:normal;overflow:visible;overflow-wrap:anywhere;line-height:1.25}
.stk3{flex:none;display:grid;grid-template-columns:repeat(3,62px);gap:4px}
.stk-b{min-height:48px;border:0;border-radius:var(--r1);background:var(--surf2);color:var(--ink);font:inherit;font-size:var(--t-s);font-weight:500;padding:0 2px;cursor:pointer;white-space:nowrap}
.stk-b.on{font-weight:700}
.stk-b.b-hay.on{background:var(--ok-bg);color:var(--ok-t);box-shadow:inset 0 0 0 1.5px var(--ok)}.stk-b.b-poco.on{background:var(--warn-bg);color:var(--warn-t);box-shadow:inset 0 0 0 1.5px var(--warn)}.stk-b.b-no.on{background:var(--bad-bg);color:var(--bad-t);box-shadow:inset 0 0 0 1.5px var(--bad)}
.stk-b:active{transform:scale(.97)}
.stk-b:focus-visible{outline:3px solid var(--acc);outline-offset:1px}
.stk-borrar{width:auto;margin:0;min-height:48px;flex:none}
.stk-busca{width:100%;min-height:48px;margin:var(--s2) 0 0}
.stk-g{margin-top:var(--s3)}
.stk-lado>h2{margin-top:var(--s5)}
.stk-chk li{padding:0}
.stk-chk label{display:flex;align-items:center;gap:var(--s3);width:100%;min-height:56px;padding:var(--s2) var(--s4);cursor:pointer}
.stk-chk .ls{flex:1 1 auto}
.stk-chk .ls b{white-space:normal}
.stk-chk input{-webkit-appearance:none;appearance:none;width:32px;height:32px;flex:none;margin:0;border-radius:8px;background:var(--surf);box-shadow:inset 0 0 0 2px var(--mute);cursor:pointer;display:grid;place-content:center}
.stk-chk input:checked{background:var(--acc);box-shadow:none}
.stk-chk input:checked::after{content:"";width:9px;height:16px;border:solid var(--acc-ink);border-width:0 3px 3px 0;transform:translateY(-2px) rotate(45deg)}
.stk-chk input:focus-visible{outline:3px solid var(--acc);outline-offset:2px}
.stk-chk input:disabled{opacity:.5}
.stk-chk .estado{flex:none}
.stk-pie{position:sticky;bottom:calc(84px + env(safe-area-inset-bottom,0px));z-index:5;padding-top:var(--s2)}
.stk-pie[hidden]{display:none}
.stk-msg-card{margin-top:var(--s3)}
.stk-h3{font-size:var(--t-m);font-weight:600;margin:0 0 var(--s2)}
.stk-msg{white-space:pre-wrap;background:var(--surf2);border-radius:var(--r1);padding:var(--s3);font-size:var(--t-s);line-height:1.5;overflow-wrap:anywhere}
.stk-acc2{display:grid;grid-template-columns:1fr 1fr;gap:var(--s2)}
.stk-acc2 .btn{min-height:48px;display:flex;align-items:center;justify-content:center;text-align:center;text-decoration:none;padding:10px}
.stk-acc2.chico{flex:none;width:200px}.stk-acc2.chico .btn{margin:0;font-size:var(--t-s)}
.stk-props .list li{flex-wrap:wrap}
.stk-grupos .chip{min-height:48px}
.stk-hoy{cursor:pointer}
@media (min-width:600px){.stk3{grid-template-columns:repeat(3,76px);gap:6px}}
@media (min-width:900px){body.ancho .stk-dos{display:grid;grid-template-columns:repeat(auto-fit,minmax(380px,1fr));gap:0 var(--s5);align-items:start}
 body.ancho .stk-dos .stk3{grid-template-columns:repeat(3,66px);gap:4px}}
@media (min-width:1100px){body.ancho .stk-dos .stk3{grid-template-columns:repeat(3,76px);gap:6px}}
`;
  document.head.appendChild(s);
}

window.FRIGO_MOD.push({
  nombre: "stock",
  cols: { items: {}, faltas: { ventana: 31 } },
  destinos: {
    items: x => { const antes = stkItems; stkItems = x; stkListo = true; stkAvisar(antes, x); },
    faltas: x => { stkFaltas = x; },
  },
  vistas: { faltan: stkVista },
  hoy: stkHoy,
  alEncender: () => {
    clearInterval(stkReloj);
    // El dueño revisa cada tanto si apareció un producto nuevo en el menú (no lee nada de la nube: solo compara).
    if (esDueno()) { setTimeout(stkSembrar, 3000); stkReloj = setInterval(stkSembrar, 10000); }
    if (!stkAlEncenderUnaVez) {
      stkAlEncenderUnaVez = true;
      document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") stkGuardarFaltasYa(); });
      window.addEventListener("pagehide", stkGuardarFaltasYa);
    }
  },
});
