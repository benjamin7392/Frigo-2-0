/* m-tablero.js — módulo de FRIGO: tablero del dueño (ventas, sabores, productos, horarios, pagos,
   faltantes, horas del equipo y gastos de un período). Ver ARQUITECTURA.md.

   Cuidado con las lecturas (Firestore gratis: 50.000 por día):
   - Los últimos días (VIVO = 3) salen de V y G, que ya se escuchan en vivo: cero lecturas extra.
   - Los días anteriores salen de la colección `resumenes`: un documento por día cerrado, id = dia.
     Si a un día viejo le falta su resumen, se traen sus ventas y gastos UNA vez, se calcula y se guarda.
   - Todo lo traído queda en memoria mientras la app esté abierta.

   Funciones globales para otros módulos:
   - tabResumenDia(dia, ventas, gastos) → resumen del día (pura: no lee nada global). La usa el cierre.
   - tabCargarPeriodo(desde, hasta) → Promise de { dias: [resúmenes] }. `desde` y `hasta` INCLUIDOS.
   - tabOlvidarDia(dia) → borra el resumen guardado de un día (si se anuló o cargó algo de un día viejo).

   Este tablero NO muestra ganancia, margen, costo de lo vendido ni resultado: solo lo que entró y salió. */

const TAB_VER = 1;                       // versión del formato del resumen: si cambia, se recalcula
const tabMem = new Map();                // dia → resumen de días viejos ya traídos o calculados
const tabConsultado = new Set();         // días ya buscados en `resumenes` (tengan o no documento)
let tabPer = { tipo: "semana", desde: "", hasta: "" };
let tabCarga = null, tabError = "", tabCssPuesto = false;
let tabTanda = 0;                        // días que quedaron sin armar en un rango largo (se arman de a TAB_TANDA)
const TAB_TANDA = 62;                    // máximo de días sin resumen que se arman por consulta (cupo gratis: 50.000 lecturas por día)
const tabExtra = new Map();              // respuestas de funciones de otros frentes que devuelven promesas

/* ---------- utilidades ---------- */
const tabDias = (desde, hasta) => { const r = []; for (let d = desde; d <= hasta && r.length < 800; d = correrDia(d, 1)) r.push(d); return r; };
const tabFecha = dia => dia.split("-").reverse().join("/");                    // 2026-12-03 → 03/12/2026
const tabNum = n => (+n || 0).toLocaleString("es-AR");
const tabPct = (a, b) => b ? (Math.round(a / b * 1000) / 10).toLocaleString("es-AR") + " %" : "0 %";
const tabDiaSem = dia => { const [a, m, d] = dia.split("-").map(Number); return (new Date(a, m - 1, d).getDay() + 6) % 7; };  // 0 = lunes
const TAB_SEM = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
const tabHorasTxt = ms => { const m = Math.round(ms / 60000); return Math.floor(m / 60) + "\u00a0h " + String(m % 60).padStart(2, "0") + "\u00a0min"; };
// Plata corta para las etiquetas de los gráficos: $850 · $55,9 mil · $1,2 M
const tabCorto = c => { const v = Math.round(pesos(c)), a = Math.abs(v), f = x => x.toLocaleString("es-AR", { maximumFractionDigits: 1 });
  return (v < 0 ? "−$" : "$") + (a >= 1e6 ? f(Math.round(a / 1e5) / 10) + "\u00a0M" : a >= 1000 ? f(Math.round(a / 100) / 10) + "\u00a0mil" : a.toLocaleString("es-AR")); };
// El rubro viejo "Proveedor" (de la 4.7) se cuenta junto con "Proveedores".
const tabRubro = r => r === "Proveedor" ? "Proveedores" : (r || "Otros");

/* ---------- resumen de un día (pura) ---------- */
function tabResumenDia(dia, ventas, gastos) {
  const r = { dia, ver: TAB_VER, ventas: 0, n: 0, porPago: {}, porPagoN: {}, porHora: {}, porHoraN: {}, sabores: {}, productos: {},
    transfSinOk: 0, transfSinOkM: 0, gastos: 0, porRubro: {}, retiros: 0, hechoTs: Date.now() };
  (ventas || []).forEach(v => {
    if (!v || v.dia !== dia) return;
    const t = Math.round(+v.total || 0), pago = v.pago || "Sin dato";
    r.ventas += t; r.n++;
    r.porPago[pago] = (r.porPago[pago] || 0) + t;
    r.porPagoN[pago] = (r.porPagoN[pago] || 0) + 1;
    if (pago === "Transferencia" && !v.ok) { r.transfSinOk++; r.transfSinOkM += t; }
    if (v.ts) { const h = String(new Date(v.ts).getHours()); r.porHora[h] = (r.porHora[h] || 0) + t; r.porHoraN[h] = (r.porHoraN[h] || 0) + 1; }
    (v.items || []).forEach(i => {
      const nom = String(i.n || "Sin nombre").slice(0, 120) || "Sin nombre";
      const p = r.productos[nom] = r.productos[nom] || { u: 0, t: 0 };
      p.u++; p.t += Math.round(+i.p || 0);
      (i.s || []).forEach(s => { if (s) r.sabores[s] = (r.sabores[s] || 0) + 1; });
    });
  });
  (gastos || []).forEach(g => {
    if (!g || g.dia !== dia) return;
    const m = Math.round(+g.monto || 0);
    if (g.rubro === "Retiro") { r.retiros += m; return; }
    const rub = tabRubro(g.rubro);
    r.gastos += m; r.porRubro[rub] = (r.porRubro[rub] || 0) + m;
  });
  return r;
}

/* ---------- traer un período (resúmenes guardados + días en vivo) ---------- */
const tabCorte = () => correrDia(HOY(), -VIVO);          // desde acá, V y G ya están en memoria
const tabPuedeTraer = () => !!(D && D.traer);
// Partir una lista ordenada de días en tramos seguidos, para no traer días que no hacen falta.
function tabTramos(dias) {
  const t = [];
  dias.forEach(d => { const u = t[t.length - 1]; if (u && correrDia(u[1], 1) === d) u[1] = d; else t.push([d, d]); });
  return t;
}
function tabFaltan(desde, hasta) {
  if (!tabPuedeTraer()) return [];
  const corte = tabCorte();
  return tabDias(desde, hasta).filter(d => d < corte && !tabMem.has(d));
}
// Sin señal D.traer tira error: se corta todo y NO se guarda ningún resumen armado con datos a medias.
// Si a un rango largo le faltan muchos resúmenes, se arman de a TAB_TANDA días (los más nuevos primero) y se
// tira un error con .tanda = días que quedan, para que la pantalla ofrezca seguir.
async function tabCargarPeriodo(desde, hasta) {
  if (hasta > HOY()) hasta = HOY();
  const faltan = tabFaltan(desde, hasta);
  let quedan = 0;
  if (faltan.length) {
    // 1) Resúmenes ya guardados: una consulta por tramo, solo de los días que nunca se buscaron.
    for (const [a, b] of tabTramos(faltan.filter(d => !tabConsultado.has(d)))) {
      const rs = await D.traer("resumenes", a, correrDia(b, 1));
      rs.forEach(r => { if (r && r.dia && r.ver === TAB_VER) tabMem.set(r.dia, r); });
      tabDias(a, b).forEach(d => tabConsultado.add(d));
    }
    // 2) Días sin resumen: sus ventas y gastos, una sola vez; se calcula y se guarda.
    const terminado = correrDia(HOY(), -1);
    const enMemoria = d => typeof histDesde !== "undefined" && histDesde && histDesde <= d;   // ya traídos por otra pantalla: no gastan lecturas
    let sin = faltan.filter(d => !tabMem.has(d));
    const aLeer = sin.filter(d => !enMemoria(d));
    if (aLeer.length > TAB_TANDA) {
      const tanda = new Set(aLeer.slice(-TAB_TANDA));
      quedan = aLeer.length - TAB_TANDA;
      sin = sin.filter(d => enMemoria(d) || tanda.has(d));
    }
    for (const [a, b] of tabTramos(sin)) {
      let vs, gs;
      if (enMemoria(a)) { vs = V; gs = G; }
      else [vs, gs] = await Promise.all([D.traer("ventas", a, correrDia(b, 1)), D.traer("gastos", a, correrDia(b, 1))]);
      if (!Array.isArray(vs) || !Array.isArray(gs)) throw new Error("Sin señal");
      for (const d of tabDias(a, b)) {
        const r = tabResumenDia(d, vs.filter(x => x.dia === d), gs.filter(x => x.dia === d));
        tabMem.set(d, r);
        if (d < terminado && esDueno()) { try { await D.guardar("resumenes", d, r); } catch (e) { console.error("tablero", e); } }
      }
    }
  }
  if (quedan) { const e = new Error("Faltan " + quedan + " días"); e.tanda = quedan; throw e; }
  const corte = tabCorte();
  return { dias: tabDias(desde, hasta).map(d => (d >= corte || !tabPuedeTraer()) ? tabResumenDia(d, delDia(V, d), delDia(G, d)) : (tabMem.get(d) || tabResumenDia(d, [], []))) };
}
// Período ya en memoria: lo arma sin esperar (para pintar).
function tabPeriodo(desde, hasta) {
  if (hasta > HOY()) hasta = HOY();
  const corte = tabCorte();
  return tabDias(desde, hasta).map(d => (d >= corte || !tabPuedeTraer()) ? tabResumenDia(d, delDia(V, d), delDia(G, d)) : (tabMem.get(d) || tabResumenDia(d, [], [])));
}
async function tabOlvidarDia(dia) {
  if (!esDueno()) return;                // `resumenes` es solo del dueño: en los celulares del equipo la nube lo rechaza
  tabMem.delete(dia); tabConsultado.delete(dia);
  try { if (D && D.borrar) await D.borrar("resumenes", dia); } catch (e) { console.error("tablero", e); }
}

/* ---------- sumar varios días ---------- */
function tabSumar(dias) {
  const s = { ventas: 0, n: 0, porPago: {}, porPagoN: {}, porHora: {}, porHoraN: {}, sabores: {}, productos: {}, transfSinOk: 0, transfSinOkM: 0,
    gastos: 0, porRubro: {}, retiros: 0, sem: [0, 0, 0, 0, 0, 0, 0], semN: [0, 0, 0, 0, 0, 0, 0], semDias: [0, 0, 0, 0, 0, 0, 0] };
  const mas = (o, k, v) => { o[k] = (o[k] || 0) + (+v || 0); };
  dias.forEach(r => {
    s.ventas += r.ventas || 0; s.n += r.n || 0; s.gastos += r.gastos || 0; s.retiros += r.retiros || 0;
    s.transfSinOk += r.transfSinOk || 0; s.transfSinOkM += r.transfSinOkM || 0;
    ["porPago", "porPagoN", "porHora", "porHoraN", "sabores"].forEach(c => Object.entries(r[c] || {}).forEach(([k, v]) => mas(s[c], k, v)));
    Object.entries(r.porRubro || {}).forEach(([k, v]) => mas(s.porRubro, tabRubro(k), v));
    Object.entries(r.productos || {}).forEach(([k, p]) => { const a = s.productos[k] = s.productos[k] || { u: 0, t: 0 }; a.u += p.u || 0; a.t += p.t || 0; });
    const w = tabDiaSem(r.dia); s.sem[w] += r.ventas || 0; s.semN[w] += r.n || 0; s.semDias[w]++;
  });
  return s;
}

/* ---------- períodos ---------- */
// Con qué se compara: hoy con ayer; la semana con los mismos días de la semana pasada (lun a jue con lun a jue);
// el mes con los mismos días del mes pasado (1 al 3 con 1 al 3); unas fechas elegidas con la misma cantidad de días justo antes.
function tabRango() {
  const hoy = HOY(), ayer = correrDia(hoy, -1);
  let desde, hasta, nombre, ant, antDesde, antHasta;
  const t = tabPer.tipo;
  if (t === "hoy") { desde = hasta = hoy; nombre = "Hoy"; ant = "ayer"; }
  else if (t === "ayer") { desde = hasta = ayer; nombre = "Ayer"; ant = "anteayer"; }
  else if (t === "mes") {
    desde = hoy.slice(0, 8) + "01"; hasta = hoy; nombre = "Este mes"; ant = "los mismos días del mes pasado";
    const [a, m] = hoy.split("-").map(Number), ini = new Date(a, m - 2, 1), ult = new Date(a, m - 1, 0).getDate();
    antDesde = diaDe(ini); antHasta = antDesde.slice(0, 8) + pad(Math.min(+hoy.slice(8), ult));
  }
  else if (t === "rango" && tabPer.desde && tabPer.hasta) { desde = tabPer.desde; hasta = tabPer.hasta > hoy ? hoy : tabPer.hasta; nombre = "Fechas elegidas"; }
  else {
    desde = lunesDe(hoy); hasta = hoy; nombre = "Esta semana"; if (t !== "semana") tabPer.tipo = "semana"; ant = "los mismos días de la semana pasada";
    antDesde = correrDia(desde, -7); antHasta = correrDia(hasta, -7);
  }
  if (desde > hasta) [desde, hasta] = [hasta, desde];
  const n = tabDias(desde, hasta).length;
  if (!antDesde) { antHasta = correrDia(desde, -1); antDesde = correrDia(desde, -n); }
  const antTxt = antDesde === antHasta ? lindo(antDesde) : "del " + lindo(antDesde) + " al " + lindo(antHasta);
  if (!ant) ant = antTxt;
  return { desde, hasta, n, antDesde, antHasta, nombre, ant, antTxt };
}
// Lo que necesitan las tarjetas fijas (hoy, ayer, semana, mes) y el período elegido con su anterior.
function tabNecesita() {
  const r = tabRango(), hoy = HOY();
  const fijo = [lunesDe(hoy), hoy.slice(0, 8) + "01", correrDia(hoy, -1)].sort()[0];
  // Tramos pegados o encimados se juntan: una consulta en vez de dos.
  const t = [[fijo, hoy], [r.desde, r.hasta], [r.antDesde, r.antHasta]].sort((a, b) => a[0] < b[0] ? -1 : 1), u = [];
  t.forEach(([a, b]) => { const x = u[u.length - 1]; if (x && a <= correrDia(x[1], 1)) { if (b > x[1]) x[1] = b; } else u.push([a, b]); });
  return u;
}
function tabTraerTodo() {
  if (tabCarga) return tabCarga;
  tabError = ""; tabTanda = 0;
  tabCarga = (async () => { for (const [a, b] of tabNecesita()) await tabCargarPeriodo(a, b); })()
    .catch(e => {
      if (e && e.tanda) { tabTanda = e.tanda; return; }
      (/señal/i.test(String(e && e.message)) ? console.warn : console.error)("tablero", e);
      tabError = "Sin señal: no se pudieron traer los días anteriores. Revisá la conexión.";
    })
    .finally(() => { tabCarga = null; if (vista === "tablero") pintar(); });
  return tabCarga;
}

/* ---------- piezas de pantalla ---------- */
function tabComparar(act, ant, quien, fmt = $$) {
  if (!ant && !act) return `<span class="tab-cmp"><small>Sin ventas para comparar con ${esc(quien)}</small></span>`;
  if (!ant) return `<span class="tab-cmp"><small>No hubo ventas ${esc(quien)}: no se puede comparar</small></span>`;
  const p = Math.round((act - ant) / ant * 100);
  const txt = p > 0 ? `↑ sube ${p} %` : p < 0 ? `↓ baja ${Math.abs(p)} %` : `= igual`;
  return `<span class="tab-cmp"><b>${txt}</b> <small>contra ${esc(quien)} (${esc(fmt(ant))})</small></span>`;
}
// Gráfico de barras con la plata escrita sobre CADA barra ("$55,9 mil") y todas las etiquetas del eje.
// Se arma de dos formas y el CSS muestra la que entra en el ancho de la tarjeta:
// columnas (SVG, si hay lugar para escribir cada monto) o filas horizontales (celular, o muchas barras).
function tabBarras(datos, { alto = 190, nombre = "" } = {}) {
  const max = Math.max(0, ...datos.map(d => d.v));
  if (!max) return `<p class="vacio">Sin ventas en estas fechas.</p>`;
  const n = datos.length, iPico = datos.findIndex(d => d.v === max);
  const talla = n <= 8 ? "s" : n <= 16 ? "m" : "l";
  const tit = d => `${esc(d.t || d.k)}: ${esc($$(d.v))}${d.n != null ? " · " + d.n + " venta" + (d.n === 1 ? "" : "s") : ""}`;
  let col = "";
  if (talla !== "l") {
    const paso = 100 / n, pie = 22, tope = 24, util = alto - pie - tope;
    const cuerpo = datos.map((d, i) => {
      const w = Math.min(paso * .62, 9), h = d.v ? Math.max(2, d.v / max * util) : 0, x = i * paso + (paso - w) / 2, y = tope + util - h, cx = x + w / 2;
      return `<g><title>${tit(d)}</title>`
        + (h ? `<rect x="${x.toFixed(2)}%" y="${y.toFixed(1)}" width="${w.toFixed(2)}%" height="${h.toFixed(1)}" rx="3" fill="var(--ink)" opacity="${i === iPico ? .9 : .42}"/>` : "")
        + `<text x="${cx.toFixed(2)}%" y="${(y - 6).toFixed(1)}" text-anchor="middle" font-size="12"${i === iPico ? ' font-weight="600"' : ""} fill="var(--ink)">${d.v ? esc(tabCorto(d.v)) : "—"}</text>`
        + `<text x="${cx.toFixed(2)}%" y="${alto - 5}" text-anchor="middle" font-size="12" fill="var(--mute)">${esc(d.k)}</text></g>`;
    }).join("");
    col = `<svg class="tab-svg tab-col" width="100%" height="${alto}" role="img" aria-label="${esc(nombre)}. El más alto: ${esc(datos[iPico].t || datos[iPico].k)}, ${esc($$(max))}">
      <line x1="0" y1="${tope + util + .5}" x2="100%" y2="${tope + util + .5}" stroke="var(--line2)" stroke-width="1"/>${cuerpo}</svg>`;
  }
  const filas = `<ol class="tab-filas" aria-label="${esc(nombre)}">${datos.map((d, i) => `<li title="${tit(d)}"${i === iPico ? ' class="pico"' : ""}>
    <span class="k">${esc(d.t2 || d.k)}</span><span class="b"><i style="width:${d.v ? Math.max(1, Math.round(d.v / max * 100)) : 0}%"></i></span>
    <span class="v tnum">${d.v ? esc(tabCorto(d.v)) : "—"}</span></li>`).join("")}</ol>`;
  return `<div class="tab-graf g-${talla}">${col}${filas}</div>`;
}
// Ranking con barra horizontal (texto en color de texto; la barra solo acompaña).
function tabRanking(filas, max, { nota = x => "" } = {}) {
  return `<ul class="list tab-rk">${filas.map(([nom, v, extra]) => `
    <li><div class="ls"><b>${esc(nom)}</b><div class="barra"><i style="width:${max ? Math.max(v ? 2 : 0, Math.round(v / max * 100)) : 0}%"></i></div></div>
    <span class="r tnum">${extra}</span></li>`).join("")}</ul>`;
}
// Tablas: en una tarjeta angosta cada fila se apila (nombre arriba, "Columna: valor" abajo).
// Con 4 columnas o más desde 520 px de tarjeta; con 3, recién en celulares muy angostos (menos de 340 px).
const tabTabla = (cab, filas) => `<div class="scroll tab-tabla ${cab.length >= 4 ? "apila" : "apila3"}"><table><tr>${cab.map((c, i) => `<th${i ? ' class="n"' : ""}>${esc(c)}</th>`).join("")}</tr>
  ${filas.map(f => `<tr>${f.map((c, i) => `<td${i ? ` class="n" data-l="${esc(cab[i])}"` : ""}>${c}</td>`).join("")}</tr>`).join("")}</table></div>`;
const tabTarjeta = (tit, frase, cuerpo, extra = "") => `<section class="card tab-c${extra}"><h3>${tit}</h3><p class="hint">${frase}</p>${cuerpo}</section>`;

// Eje de horas en el orden del día de trabajo: de la apertura al cierre (14…23, 0, 1, 2).
function tabEjeHoras(porHora) {
  const a = Math.floor(horaNum(ajuste("abre", "14:00") || "14:00") ?? 14), c = Math.floor(horaNum(ajuste("cierra", "02:00") || "02:00") ?? 2);
  const orden = h => (h - a + 24) % 24, set = new Set();
  for (let h = a, k = 0; k < 24; h = (h + 1) % 24, k++) { set.add(h); if (h === c) break; }
  Object.keys(porHora).forEach(h => { if (porHora[h]) set.add(+h); });     // ventas fuera de horario también se ven
  return [...set].sort((x, y) => orden(x) - orden(y));
}

// Grupo de un producto según su línea en el menú (P), buscando por nombre.
function tabGrupo(nombre) {
  const p = P.find(x => x.nombre === nombre);
  if (!p) return "Otros";
  const l = p.linea || "";
  if (l === "Palitos") return "Palitos";
  if (l === "Tortas") return "Tortas heladas";
  if (l === "Premium") return "Premium";
  if (l === "Promos") return "Promos";
  if (/^(Helados|Achilata|Ice Cream|Achilata premium)$/.test(l)) {
    if (/1\/4/.test(nombre)) return "Potes de 1/4 kg";
    if (/1\/2/.test(nombre)) return "Potes de 1/2 kg";
    if (/\b1 (kg|litro)/.test(nombre)) return "Potes de 1 kg";
  }
  return "Otros";
}
const TAB_GRUPOS = ["Potes de 1/4 kg", "Potes de 1/2 kg", "Potes de 1 kg", "Palitos", "Tortas heladas", "Premium", "Promos", "Otros"];

// Funciones de otros frentes que pueden devolver una promesa: se guarda la respuesta y se repinta.
function tabTalVez(clave, fn) {
  if (tabExtra.has(clave)) return tabExtra.get(clave);
  let x; try { x = fn(); } catch (e) { console.error("tablero", e); return null; }
  if (x && typeof x.then === "function") {
    tabExtra.set(clave, undefined);
    x.then(v => { tabExtra.set(clave, v); if (vista === "tablero") pintar(); }, e => { console.error("tablero", e); tabExtra.set(clave, null); });
    return undefined;
  }
  return x;
}

/* ---------- bloques ---------- */
function tabBloquePagos(s) {
  const pagos = [...new Set(["Efectivo", "Transferencia", ...Object.keys(s.porPago)])];
  const filas = pagos.map(p => [p, s.porPago[p] || 0, `${$$(s.porPago[p] || 0)}<small>${tabNum(s.porPagoN[p] || 0)} venta${s.porPagoN[p] === 1 ? "" : "s"} · ${tabPct(s.porPago[p] || 0, s.ventas)}</small>`]);
  return tabTarjeta("Cómo pagaron", "Cuánta plata entró en efectivo y cuánta por transferencia.",
    (s.n ? tabRanking(filas, Math.max(...filas.map(f => f[1]))) : `<p class="vacio">Sin ventas en estas fechas.</p>`)
    + `<p class="hint">${s.transfSinOk ? `<b>${s.transfSinOk} transferencia${s.transfSinOk > 1 ? "s" : ""} esperando confirmación</b> (${$$(s.transfSinOkM)}): falta marcar "Ya llegó".` : "Ninguna transferencia queda esperando confirmación."}</p>
    <p class="hint">El fiado todavía no se anota en la app.</p>`);
}
function tabBloqueSabores(s) {
  const tot = Object.values(s.sabores).reduce((a, b) => a + b, 0);
  const todos = new Map(MENU.map(m => [m, 0]));
  Object.entries(s.sabores).forEach(([k, v]) => todos.set(k, v));
  const lista = [...todos.entries()];
  const fila = ([k, v]) => [k, v, `${tabNum(v)} <small>${tabPct(v, tot)}</small>`];
  const mas = lista.filter(x => x[1] > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "es")).slice(0, 10);
  const menos = lista.slice().sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0], "es")).slice(0, 10);
  const max = mas.length ? mas[0][1] : 0;
  const frase = "Cuántas veces se eligió cada sabor y qué parte es del total de sabores elegidos" + (tot ? ` (${tabNum(tot)} en estas fechas).` : ".");
  return tabTarjeta("Sabores más vendidos", frase, tot ? tabRanking(mas.map(fila), max) : `<p class="vacio">Todavía no hay sabores elegidos en estas fechas. Se cuentan cuando se vende un helado eligiendo los gustos.</p>`)
    + tabTarjeta("Sabores menos vendidos", "Los que menos salieron. Los del menú que no se vendieron cuentan con 0.",
      tot ? tabRanking(menos.map(fila), max) : `<p class="vacio">Sin datos de sabores en estas fechas.</p>`);
}
function tabBloqueProductos(s) {
  const g = {}; TAB_GRUPOS.forEach(k => g[k] = { u: 0, t: 0, prods: [] });
  Object.entries(s.productos).forEach(([nom, p]) => { const k = tabGrupo(nom); g[k].u += p.u; g[k].t += p.t; g[k].prods.push([nom, p]); });
  const filas = TAB_GRUPOS.filter(k => g[k].u).sort((a, b) => g[b].t - g[a].t || g[b].u - g[a].u);
  const tot = filas.reduce((a, k) => a + g[k].t, 0);
  const prods = Object.entries(s.productos).sort((a, b) => b[1].u - a[1].u || b[1].t - a[1].t).slice(0, 20);
  return tabTarjeta("Productos más vendidos por grupo", "Cuántas unidades salieron de cada tipo de producto y cuánta plata dejaron.",
    filas.length ? tabTabla(["Grupo", "Unidades", "Vendido", "Del total"], filas.map(k => [esc(k), tabNum(g[k].u), $$(g[k].t), tabPct(g[k].t, tot)]))
      + `<details class="mas"><summary>Ver producto por producto</summary><div class="cuerpo">${tabTabla(["Producto", "Unidades", "Vendido"], prods.map(([n, p]) => [esc(n), tabNum(p.u), $$(p.t)]))}</div></details>`
      + (g.Otros.u ? `<p class="hint">"Otros" junta las ventas rápidas (solo el total, sin detalle) y lo que no está en el menú.</p>` : "")
      : `<p class="vacio">Sin ventas en estas fechas.</p>`, " tab-ancha");
}
function tabBloqueHoras(s) {
  const eje = tabEjeHoras(s.porHora);
  const datos = eje.map(h => ({ k: String(h), t2: h + "\u00a0h", t: h + " a " + ((h + 1) % 24) + " h", v: s.porHora[h] || 0, n: s.porHoraN[h] || 0 }));
  const pico = datos.reduce((a, b) => b.v > a.v ? b : a, datos[0]);
  return tabTarjeta("Ventas por hora", s.n ? `Cuánto se vendió en cada hora, de la apertura al cierre. Lo de después de medianoche cuenta para el día en que abriste. La hora más fuerte: <b>de ${pico.t}</b>.` : "Cuánto se vendió en cada hora, de la apertura al cierre.",
    tabBarras(datos, { nombre: "Ventas por hora" })
    + (s.n ? `<details class="mas"><summary>Ver los números</summary><div class="cuerpo">${tabTabla(["Hora", "Ventas", "Vendido"], datos.map(d => [esc(d.t), tabNum(d.n), $$(d.v)]))}</div></details>` : ""), " tab-ancha");
}
function tabBloqueSemana(s) {
  const datos = TAB_SEM.map((d, i) => ({ k: d.slice(0, 3), t2: d, t: d, v: s.sem[i], n: s.semN[i] }));
  return tabTarjeta("Ventas por día de la semana", "Cuánto se vendió cada día de la semana, sumando todas las fechas elegidas.",
    tabBarras(datos, { nombre: "Ventas por día de la semana" })
    + (s.n ? `<details class="mas"><summary>Ver los números</summary><div class="cuerpo">${tabTabla(["Día", "Días en el período", "Ventas", "Vendido", "Promedio por día"],
      TAB_SEM.map((d, i) => [d, tabNum(s.semDias[i]), tabNum(s.semN[i]), $$(s.sem[i]), s.semDias[i] ? $$(Math.round(s.sem[i] / s.semDias[i])) : "—"]))}</div></details>` : ""));
}
function tabBloqueDias(dias) {
  const datos = dias.map(r => ({ k: String(+r.dia.slice(8)), t2: lindo(r.dia), t: lindo(r.dia), v: r.ventas, n: r.n }));
  return tabTarjeta("Ventas día por día", "Cuánto se vendió cada día de las fechas elegidas.",
    tabBarras(datos, { nombre: "Ventas día por día" })
    + `<details class="mas"><summary>Ver los números</summary><div class="cuerpo">${tabTabla(["Día", "Ventas", "Vendido", "Ticket promedio"],
      dias.map(r => [esc(lindo(r.dia)), tabNum(r.n), $$(r.ventas), r.n ? $$(Math.round(r.ventas / r.n)) : "—"]))}</div></details>`, " tab-ancha");
}
function tabBloqueFaltantes(r) {
  const nombreDe = x => typeof x === "string" ? x : Array.isArray(x) ? x[0] : (x && (x.nombre || x.n || x.item)) || "";
  const estadoDe = x => { const e = x && typeof x === "object" && !Array.isArray(x) ? x.estado : "";
    return e === "poco" ? `<span class="estado poco">Poco</span>` : e === "no" ? `<span class="estado no">No hay</span>` : ""; };
  let act, viejo = false;
  if (typeof stkFaltantes === "function") {
    try { act = stkFaltantes(); } catch (e) { console.error("tablero", e); act = []; }
    if (act && !Array.isArray(act) && typeof act.then !== "function") act = [].concat(act.venta || [], act.insumo || []);   // { venta, insumo }
  }
  else { viejo = true; act = criticos().map(x => ({ nombre: x[0], estado: "no" })).concat(FA.map(x => ({ nombre: x.nombre, estado: "" }))); }
  const hastaX = correrDia(r.hasta, 1);
  let frec = null;
  if (typeof stkFaltasFrecuentes === "function") { try { frec = stkFaltasFrecuentes(r.desde, hastaX); } catch (e) { console.error("tablero", e); } }
  const actHtml = act === undefined ? `<p class="vacio">Cargando…</p>` : !act || !act.length ? `<p class="vacio">No falta nada marcado ahora.</p>`
    : `<ul class="list">${act.map(x => `<li><span>${esc(nombreDe(x))}</span><span class="r">${estadoDe(x)}</span></li>`).join("")}</ul>`;
  let frecHtml;
  if (typeof stkFaltasFrecuentes !== "function") frecHtml = `<p class="hint">Cuando esté el control de stock nuevo, acá vas a ver qué falta más seguido.</p>`;
  else if (frec === undefined) frecHtml = `<p class="vacio">Cargando…</p>`;
  else {
    const f = (frec || []).map(x => Array.isArray(x) ? [x[0], +x[1] || 0] : [nombreDe(x), +(x.veces ?? x.n ?? x.cant ?? 0)]).filter(x => x[0]).sort((a, b) => b[1] - a[1]).slice(0, 10);
    frecHtml = f.length ? `<h2>Lo que falta más seguido</h2>${tabRanking(f.map(([n, v]) => [n, v, tabNum(v) + (v === 1 ? " vez" : " veces")]), f[0][1])}`
      : `<p class="hint">En estas fechas no se marcó nada como faltante.</p>`;
    if (r.desde < correrDia(HOY(), -40)) frecHtml += `<p class="hint">Lo que faltó se cuenta de los últimos 40 días.</p>`;
  }
  return tabTarjeta("Faltantes", viejo ? "Los sabores sin stock y lo anotado como faltante, ahora." : "Lo que está marcado como Poco o No hay ahora, y lo que faltó más veces en las fechas elegidas.", actHtml + frecHtml);
}
function tabBloqueEquipo(r) {
  const hastaX = correrDia(r.hasta, 1);
  let filas = [];
  if (typeof trnHoras === "function" && typeof trnPersonas === "function") {
    // Las personas del equipo más cualquiera que haya fichado en esas fechas; se muestran las que trabajaron.
    const fich = (typeof trnTodos === "function" ? trnTodos() : FI).filter(f => f.dia >= r.desde && f.dia <= r.hasta).map(f => f.persona);
    let gente; try { gente = (trnPersonas() || []).map(p => typeof p === "string" ? p : (p && (p.nombre || p.persona)) || ""); } catch (e) { gente = []; }
    gente = [...new Set(gente.concat(fich).filter(Boolean))];
    filas = gente.map(p => {
      let x; try { x = trnHoras(p, r.desde, hastaX); } catch (e) { console.error("tablero", e); x = null; }
      if (x == null || typeof x.then === "function") return [p, 0, 0, ""];
      if (typeof x === "number") return [p, x, null, ""];
      const ms = x.ms != null ? x.ms : (x.horas || 0) * 3600000;
      const abiertos = Array.isArray(x.turnos) ? x.turnos.filter(f => !f.salida) : [];
      const ahora = abiertos.filter(f => Date.now() - f.entrada < 16 * 3600000).length;
      const sin = Array.isArray(x.turnos) ? abiertos.length - ahora : (x.sinSalida || x.abiertos || 0);
      return [p, ms, x.dias != null ? x.dias : null, [ahora ? "trabajando ahora" : "", sin ? `falta la salida en ${sin} día${sin > 1 ? "s" : ""}` : ""].filter(Boolean).join(" · ")];
    }).filter(f => f[1] || f[2] || f[3]);
  } else {
    const fs = FI.filter(f => f.dia >= r.desde && f.dia <= r.hasta);
    const pers = [...new Set(fs.map(f => f.persona).filter(Boolean))].sort();
    filas = pers.map(p => {
      const mias = fs.filter(f => f.persona === p);
      const ms = mias.filter(f => f.salida).reduce((t, f) => t + Math.max(0, f.salida - f.entrada), 0);
      const abiertos = mias.filter(f => !f.salida);
      const ahora = abiertos.filter(f => Date.now() - f.entrada < 16 * 3600000).length, sin = abiertos.length - ahora;
      return [p, ms, new Set(mias.map(f => f.dia)).size, [ahora ? "trabajando ahora (todavía no suma)" : "", sin ? `falta la salida en ${sin} día${sin > 1 ? "s" : ""}` : ""].filter(Boolean).join(" · ")];
    });
  }
  const viejo = r.desde < correrDia(HOY(), -40) && typeof trnHoras !== "function";
  return tabTarjeta("Horas trabajadas", "Cuántas horas y cuántos días marcó cada persona entre la llegada y la salida.",
    (filas.length ? tabTabla(["Persona", "Días", "Horas"], filas.map(([p, ms, d, nota]) => [`${esc(nomCorto(p))}${nota ? `<small class="tab-nota">${esc(nota)}</small>` : ""}`, d == null ? "—" : tabNum(d), tabHorasTxt(ms)]))
      : `<p class="vacio">Nadie marcó llegada en estas fechas. Se marca desde Hoy, con "Llegué".</p>`)
    + (viejo ? `<p class="hint">Los fichajes se ven de los últimos 40 días.</p>` : ""));
}
function tabBloqueGastos(s, r) {
  const rub = Object.entries(s.porRubro).filter(x => x[1]).sort((a, b) => b[1] - a[1]);
  let prov = "";
  if (typeof prvPagosEntre === "function") {
    const hastaX = correrDia(r.hasta, 1);
    let x; try { x = prvPagosEntre(r.desde, hastaX); } catch (e) { console.error("tablero", e); x = null; }
    if (x && typeof x.then === "function") x = tabTalVez("prv|" + r.desde + "|" + hastaX, () => x);
    if (x === undefined) prov = `<p class="vacio">Cargando pagos a proveedores…</p>`;
    else {
      const m = new Map();
      (x || []).forEach(p => {
        const nom = p.provNombre || p.nombre || (typeof prvNombre === "function" ? prvNombre(p.prov) : "") || p.prov || "Sin nombre";
        const a = m.get(nom) || { t: 0, n: 0 };
        a.t += +(p.total ?? p.monto) || 0; a.n += p.total != null ? (+p.n || 1) : 1; m.set(nom, a);
      });
      const f = [...m.entries()].sort((a, b) => b[1].t - a[1].t);
      prov = `<h2>Pagos a proveedores</h2>` + (f.length ? tabTabla(["Proveedor", "Pagos", "Pagado"], f.map(([n, a]) => [esc(n), tabNum(a.n), $$(a.t)]))
        : `<p class="vacio">No hay pagos a proveedores en estas fechas.</p>`);
    }
  }
  return tabTarjeta("Gastos y pagos", "Lo que salió en estas fechas, por rubro. Acá no se resta de lo vendido.",
    (rub.length ? tabRanking(rub.map(([k, v]) => [k, v, $$(v)]), rub[0][1]) + `<p class="hint">En total salieron <b>${$$(s.gastos)}</b>.</p>`
      : `<p class="vacio">No hay gastos cargados en estas fechas. Se cargan con el botón + › Gasto.</p>`)
    + (s.retiros ? `<p class="hint">Además retiraste ${$$(s.retiros)} de la caja (no es un gasto).</p>` : "") + prov);
}

/* ---------- vista ---------- */
function tabCss() {
  if (tabCssPuesto) return; tabCssPuesto = true;
  const st = document.createElement("style");
  st.id = "tab-css";
  st.textContent = `
.tab h3{font-size:var(--t-m);font-weight:600;color:var(--ink);margin:0 0 2px}
.tab .tab-c>.hint:first-of-type{margin:0 0 var(--s3)}
.tab .tab-c h2{margin:var(--s4) 0 var(--s2)}
:where(.tab) .grilla{display:grid;gap:var(--s3);grid-template-columns:minmax(0,1fr);margin-top:var(--s3)}
@media (min-width:720px){:where(.tab) .grilla{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (min-width:720px){:where(.tab) .grilla.tres{grid-template-columns:repeat(3,minmax(0,1fr))}}
.tab .grilla>.card{margin:0;min-width:0}
@media (min-width:720px){.tab .grilla>.tab-ancha{grid-column:1/-1}}
.tab .tab-fil{display:flex;flex-wrap:wrap;gap:var(--s2);margin:0 0 var(--s3)}
.tab .tab-rango{display:flex;flex-wrap:wrap;gap:var(--s2);align-items:flex-end;margin:0 0 var(--s3)}
.tab .tab-rango label{display:flex;flex-direction:column;gap:4px;font-size:var(--t-xs);color:var(--mute);flex:1 1 140px}
.tab .tab-rango .chip{flex:0 0 auto}
.tab .kpi .big{font-size:clamp(28px,6vw,40px);font-weight:600;line-height:1.1;margin:2px 0;letter-spacing:-.015em}
.tab .kpi .lab{display:block;color:var(--mute);font-size:var(--t-s);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tab .kpi .lab small{font-size:var(--t-xs);color:var(--faint,var(--mute))}
.tab .tab-otra{min-height:48px;width:100%;margin-top:var(--s2)}
.tab .tab-cmp{display:block;font-size:var(--t-s);color:var(--ink);margin-top:2px}
.tab .tab-cmp small{color:var(--mute);font-size:var(--t-xs)}
.tab .tab-fijas{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));background:var(--surf);border-radius:var(--r2);overflow:hidden;box-shadow:var(--sombra);margin-top:var(--s3)}
.tab .tab-fijas.n3{grid-template-columns:repeat(3,minmax(0,1fr))}
.tab .tab-fijas.n3>div{padding:var(--s3)}
@media (min-width:720px){.tab .tab-fijas.n4{grid-template-columns:repeat(4,minmax(0,1fr))}.tab .tab-fijas.n3>div{padding:var(--s3) var(--s4)}}
.tab .tab-fijas>div{padding:var(--s3) var(--s4);box-shadow:inset 1px 0 0 var(--line),inset 0 1px 0 var(--line)}
.tab .tab-fijas span{display:block;color:var(--mute);font-size:var(--t-xs)}
.tab .tab-fijas b{display:block;font-size:clamp(15px,4.4vw,19px);font-weight:600;white-space:nowrap}
.tab .tab-fijas small{color:var(--mute)}
.tab .tab-rk li{padding-top:10px;padding-bottom:10px}
.tab .tab-rk .ls{flex:1;min-width:0}
.tab .tab-rk .ls b{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tab .tab-rk .barra{height:6px;border-radius:4px;background:var(--line);margin-top:5px;overflow:hidden}
.tab .tab-rk .barra i{display:block;height:100%;border-radius:4px;background:var(--ink);opacity:.55}
.tab .tab-rk .r{text-align:right;white-space:nowrap;flex:none}
.tab .tab-rk .r small{display:block;color:var(--mute)}
.tab td:first-child{min-width:7.5em}
.tab .tab-c{container-type:inline-size}
.tab .tab-tabla td.n,.tab .tab-tabla th.n{white-space:nowrap}
@container (max-width:519px){
  .tab .tab-tabla.apila{background:none;overflow:visible}
  .tab .tab-tabla.apila table,.tab .tab-tabla.apila tbody,.tab .tab-tabla.apila tr,.tab .tab-tabla.apila td{display:block;width:auto}
  .tab .tab-tabla.apila tr:first-child{display:none}
  .tab .tab-tabla.apila tr{padding:var(--s2) 0;border-bottom:1px solid var(--line)}
  .tab .tab-tabla.apila td{border:0;padding:2px 0;min-width:0}
  .tab .tab-tabla.apila td:first-child{font-weight:600;color:var(--ink)}
  .tab .tab-tabla.apila td.n{display:flex;justify-content:space-between;gap:var(--s3);text-align:right}
  .tab .tab-tabla.apila td.n::before{content:attr(data-l);color:var(--mute);text-align:left;font-weight:400}
}
@container (max-width:339px){
  .tab .tab-tabla.apila3{background:none;overflow:visible}
  .tab .tab-tabla.apila3 table,.tab .tab-tabla.apila3 tbody,.tab .tab-tabla.apila3 tr,.tab .tab-tabla.apila3 td{display:block;width:auto}
  .tab .tab-tabla.apila3 tr:first-child{display:none}
  .tab .tab-tabla.apila3 tr{padding:var(--s2) 0;border-bottom:1px solid var(--line)}
  .tab .tab-tabla.apila3 td{border:0;padding:2px 0;min-width:0}
  .tab .tab-tabla.apila3 td:first-child{font-weight:600;color:var(--ink)}
  .tab .tab-tabla.apila3 td.n{display:flex;justify-content:space-between;gap:var(--s3);text-align:right}
  .tab .tab-tabla.apila3 td.n::before{content:attr(data-l);color:var(--mute);text-align:left;font-weight:400}
}
.tab .tab-graf .tab-col{display:none}
.tab .tab-filas{list-style:none;margin:var(--s2) 0;padding:0;display:grid;gap:6px}
.tab .tab-filas li{display:grid;grid-template-columns:minmax(4.2em,auto) 1fr auto;align-items:center;gap:var(--s2);font-size:13px;min-height:24px}
.tab .tab-filas .k{color:var(--mute);white-space:nowrap}
.tab .tab-filas .b{height:10px;border-radius:5px;background:var(--line);overflow:hidden}
.tab .tab-filas .b i{display:block;height:100%;border-radius:5px;background:var(--ink);opacity:.42}
.tab .tab-filas .v{min-width:5.6em;text-align:right;color:var(--ink);white-space:nowrap}
.tab .tab-filas .pico .b i{opacity:.9}
.tab .tab-filas .pico .v,.tab .tab-filas .pico .k{font-weight:600;color:var(--ink)}
@container (min-width:400px){.tab .g-s .tab-col{display:block}.tab .g-s .tab-filas{display:none}}
@container (min-width:760px){.tab .g-m .tab-col{display:block}.tab .g-m .tab-filas{display:none}}
@container (min-width:620px){.tab .g-l .tab-filas{display:block;columns:2;column-gap:var(--s6,32px)}.tab .g-l .tab-filas li{break-inside:avoid;margin-bottom:6px}}
@container (min-width:960px){.tab .g-l .tab-filas{columns:3}}
.tab .tab-nota{display:block;color:var(--mute);font-size:var(--t-xs)}
.tab .tab-svg{overflow:visible;margin:var(--s2) 0}
.tab .tab-acc{display:flex;flex-wrap:wrap;gap:var(--s2)}
.tab .tab-acc .chip{min-height:48px}
@media (min-width:900px){main:has(.tab){max-width:1240px}}
@media print{
  body:has(.tab) nav,body:has(.tab) header,body:has(.tab) .volver,body:has(.tab) .tab-noimp,body:has(.tab) #toast,body:has(.tab) #capa,
  body:has(.tab) .pie,body:has(.tab) aside,body:has(.tab) #avisos{display:none!important}
  html:has(.tab),body:has(.tab){background:#fff!important}
  body:has(.tab){padding:0!important}
  #app:has(.tab){--ink:#111;--mute:#555;--faint:#777;--line:#d5d5d5;--line2:#bbb;--surf:#fff;--surf2:#f3f3f3;--entra:#111;--sale:#111;--sombra:none;color:#111}
  main:has(.tab){max-width:none!important;padding:0!important;margin:0!important}
  .tab .card,.tab .tab-fijas,.tab .list,.tab .scroll{box-shadow:none!important;border:1px solid #d5d5d5}
  .tab .card{break-inside:avoid}
  .tab .grilla{grid-template-columns:repeat(2,minmax(0,1fr))!important}
  .tab .grilla>.tab-ancha{grid-column:1/-1}
  .tab details>summary{display:none}
  .tab .tab-c{container-type:normal}
}`;
  document.head.appendChild(st);
}
function tabElegir(t) {
  tabPer.tipo = t; tabTanda = 0; tabError = "";
  if (t === "rango" && !tabPer.desde) { tabPer.hasta = HOY(); tabPer.desde = correrDia(HOY(), -13); }
  pintar();
}
function tabVerRango() {
  const a = (document.getElementById("tab-desde") || {}).value, b = (document.getElementById("tab-hasta") || {}).value;
  if (!a || !b) { notificar("Elegí las dos fechas"); return; }
  let [d, h] = a <= b ? [a, b] : [b, a];
  if (d > HOY()) { notificar("Esas fechas todavía no pasaron"); return; }
  if (h > HOY()) h = HOY();
  if (tabDias(d, h).length > 400) { notificar("Elegí hasta 400 días"); return; }
  tabPer = { tipo: "rango", desde: d, hasta: h }; tabTanda = 0; tabError = "";
  const f = document.activeElement; if (f && f.blur) f.blur();
  pintar();
}
function tabVista() {
  tabCss();
  if (!esDueno()) return `<h2>Tablero</h2><p class="vacio">El tablero es solo para el dueño.</p>`;
  const r = tabRango();
  const chips = [["hoy", "Hoy"], ["ayer", "Ayer"], ["semana", "Esta semana"], ["mes", "Este mes"], ["rango", "Elegir fechas"]];
  const cab = `<h2>Tablero</h2><div class="tab">
    <div class="tab-fil tab-noimp" role="group" aria-label="Fechas">${chips.map(([k, t]) => `<button class="chip${tabPer.tipo === k ? " on" : ""}" aria-pressed="${tabPer.tipo === k}" onclick="tabElegir('${k}')">${t}</button>`).join("")}</div>
    ${tabPer.tipo === "rango" ? `<div class="tab-rango tab-noimp"><label>Desde<input type="date" id="tab-desde" class="mini" max="${HOY()}" value="${esc(r.desde)}"></label>
      <label>Hasta<input type="date" id="tab-hasta" class="mini" max="${HOY()}" value="${esc(r.hasta)}"></label>
      <button class="chip on" onclick="tabVerRango()">Ver</button></div>` : ""}
    <p class="hint">${esc(r.nombre)}: ${r.n === 1 ? esc(lindo(r.desde)) : "del " + esc(lindo(r.desde)) + " al " + esc(lindo(r.hasta))} (${r.n} día${r.n > 1 ? "s" : ""}). Se compara con ${esc(r.ant)}${r.ant === r.antTxt ? "" : " (" + esc(r.antTxt) + ")"}.</p>`;
  const faltan = tabNecesita().some(([a, b]) => tabFaltan(a, b).length);
  if (faltan) {
    if (tabError) return cab + `<p class="vacio">${esc(tabError)}</p><button class="btn ghost tab-otra" onclick="tabError='';tabTraerTodo()">Probar de nuevo</button></div>`;
    if (tabTanda) return cab + `<p class="vacio">Faltan armar ${tabNum(tabTanda)} días de estas fechas. Para cuidar las lecturas gratis de la nube se arman de a ${TAB_TANDA} días por vez.</p>
      <button class="btn tab-otra" onclick="tabTanda=0;tabTraerTodo();pintar()">Armar ${Math.min(tabTanda, TAB_TANDA)} días más</button>
      <p class="hint">O elegí menos fechas (hasta ${TAB_TANDA} días se ven de una).</p></div>`;
    tabTraerTodo();
    return cab + `<p class="vacio">Trayendo los días anteriores…</p></div>`;
  }
  const dias = tabPeriodo(r.desde, r.hasta), s = tabSumar(dias), a = tabSumar(tabPeriodo(r.antDesde, r.antHasta));
  const tk = s.n ? Math.round(s.ventas / s.n) : 0, tkA = a.n ? Math.round(a.ventas / a.n) : 0;
  // Las tarjetas chicas no repiten el período que ya está arriba (si elegiste "Esta semana", no sale otra vez).
  const hoy = HOY(), fijas = [["hoy", "Hoy", hoy, hoy], ["ayer", "Ayer", correrDia(hoy, -1), correrDia(hoy, -1)], ["semana", "Esta semana", lunesDe(hoy), hoy], ["mes", "Este mes", hoy.slice(0, 8) + "01", hoy]]
    .filter(f => f[0] !== tabPer.tipo && !(f[2] === r.desde && f[3] === r.hasta));
  const fija = (lab, d, h) => { const x = tabSumar(tabPeriodo(d, h)); return `<div><span>${lab}</span><b class="tnum">${$$(x.ventas)}</b><small>${tabNum(x.n)} venta${x.n === 1 ? "" : "s"}</small></div>`; };
  return cab + `
    <div class="grilla tres">
      <section class="card kpi"><span class="lab">Vendido</span><div class="big tnum">${$$(s.ventas)}</div>${tabComparar(s.ventas, a.ventas, r.ant)}</section>
      <section class="card kpi"><span class="lab">Cantidad de ventas</span><div class="big tnum">${tabNum(s.n)}</div>${tabComparar(s.n, a.n, r.ant, tabNum)}</section>
      <section class="card kpi"><span class="lab" title="Lo que gasta cada cliente, en promedio">Ticket promedio <small>por venta</small></span><div class="big tnum">${s.n ? $$(tk) : "—"}</div>${s.n ? tabComparar(tk, tkA, r.ant) : `<span class="tab-cmp"><small>Sin ventas en estas fechas</small></span>`}</section>
    </div>
    ${s.n ? "" : `<p class="vacio">No hay ventas cargadas en estas fechas. Elegí otras fechas, o cargá las ventas con el botón + de abajo.</p>`}
    <div class="tab-fijas n${fijas.length}" aria-label="Otros períodos">${fijas.map(f => fija(f[1], f[2], f[3])).join("")}</div>
    <div class="grilla">
      ${r.n > 1 ? tabBloqueDias(dias) : ""}
      ${tabBloqueHoras(s)}
      ${tabBloqueSemana(s)}
      ${tabBloqueSabores(s)}
      ${tabBloqueProductos(s)}
      ${tabBloquePagos(s)}
      ${tabBloqueGastos(s, r)}
      ${tabBloqueFaltantes(r)}
      ${tabBloqueEquipo(r)}
      ${typeof cliBloqueTablero === "function" ? cliBloqueTablero(r) : ""}
      <section class="card tab-c tab-noimp"><h3>Descargar</h3><p class="hint">Planillas para abrir en Excel, o el tablero en papel o PDF.</p>
        <div class="tab-acc"><button class="chip" onclick="tabExportar('ventas')">Ventas (una fila por venta)</button>
        <button class="chip" onclick="tabExportar('dias')">Resumen por día</button>
        <button class="chip" onclick="tabImprimir()">Imprimir o guardar PDF</button></div>
        <p class="hint" id="tab-salida"></p></section>
    </div></div>`;
}

/* ---------- exportar ---------- */
const tabCelda = c => { const s = String(c ?? ""); return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const tabCsv = filas => "﻿" + filas.map(f => f.map(tabCelda).join(";")).join("\r\n") + "\r\n";
const tabPlata = c => pesos(c).toFixed(2).replace(".", ",");
// Ventas una por una del período: las viejas se traen una vez (solo al exportar).
let tabVentasViejas = { desde: null, hasta: null, v: [] };
async function tabVentasDe(desde, hasta) {
  const corte = tabCorte();
  let viejas = [];
  if (desde < corte && tabPuedeTraer()) {
    const h = hasta < corte ? correrDia(hasta, 1) : corte;
    if (typeof histDesde !== "undefined" && histDesde && histDesde <= desde) viejas = V.filter(v => v.dia >= desde && v.dia < h);
    else if (tabVentasViejas.desde && tabVentasViejas.desde <= desde && tabVentasViejas.hasta >= h) viejas = tabVentasViejas.v.filter(v => v.dia >= desde && v.dia < h);
    else { viejas = await D.traer("ventas", desde, h); tabVentasViejas = { desde, hasta: h, v: viejas }; }
  }
  const nuevas = V.filter(v => v.dia >= desde && v.dia <= hasta && (v.dia >= corte || !tabPuedeTraer()));
  const m = new Map(); viejas.concat(nuevas).forEach(v => m.set(v.id, v));
  return [...m.values()].sort((a, b) => (a.ts || 0) - (b.ts || 0));
}
async function tabExportar(tipo) {
  const r = tabRango(), out = document.getElementById("tab-salida");
  let filas, nombre;
  try {
    if (tipo === "ventas") {
      if (out) out.textContent = "Armando la planilla…";
      const vs = await tabVentasDe(r.desde, r.hasta);
      filas = [["Fecha", "Hora", "Quién", "Pago", "Productos", "Total"]].concat(vs.map(v => [
        tabFecha(v.dia), v.ts ? hora(v.ts) : "", v.por || "", v.pago || "",
        (v.items || []).map(i => (i.n || "") + ((i.s || []).length ? " (" + i.s.join(", ") + ")" : "")).join(" + "), tabPlata(v.total)]));
      nombre = "frigo-ventas-" + r.desde + "-al-" + r.hasta + ".csv";
    } else {
      const dias = (await tabCargarPeriodo(r.desde, r.hasta)).dias;
      filas = [["Fecha", "Día", "Vendido", "Cantidad de ventas", "Ticket promedio", "Efectivo", "Transferencia", "Gastos"]].concat(dias.map(d => [
        tabFecha(d.dia), TAB_SEM[tabDiaSem(d.dia)], tabPlata(d.ventas), d.n, tabPlata(d.n ? Math.round(d.ventas / d.n) : 0),
        tabPlata((d.porPago || {}).Efectivo || 0), tabPlata((d.porPago || {}).Transferencia || 0), tabPlata(d.gastos)]));
      nombre = "frigo-resumen-por-dia-" + r.desde + "-al-" + r.hasta + ".csv";
    }
  } catch (e) {
    if (e && e.tanda) notificar("Son muchos días sin armar: miralos primero en el tablero, de a " + TAB_TANDA + ".");
    else { console.error("tablero", e); notificar("Sin señal: no se pudieron traer las ventas. Revisá la conexión."); }
    if (out) out.textContent = ""; return;
  }
  const texto = tabCsv(filas);
  window.tabUltimoCsv = { nombre, texto };
  await tabBajar(nombre, texto, out, filas.length - 1);
}
async function tabBajar(nombre, texto, out, n) {
  const listo = msg => { if (out) out.textContent = msg; };
  try {
    if (window.claude && window.claude.use) {
      const b = await window.claude.use("downloads");
      if (b) { await b.save({ filename: nombre, data: texto }); listo("Guardado: " + nombre + " (" + n + " filas)"); return; }
    }
    const url = URL.createObjectURL(new Blob([texto], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    listo("Descargado: " + nombre + " (" + n + " filas)");
  } catch (e) { listo("No se pudo descargar. Probá desde la compu."); }
}
function tabImprimir() {
  document.querySelectorAll(".tab details").forEach(d => d.open = true);
  setTimeout(() => window.print(), 50);
}

window.FRIGO_MOD.push({
  nombre: "tablero",
  cols: { resumenes: { escuchar: false, soloDueno: true } },
  vistas: { tablero: tabVista },
  padre: { tablero: "mas" },
  mas: () => [["tablero", "Tablero", "Ventas, sabores, horarios, pagos y gastos por fechas", esDueno()]],
});
