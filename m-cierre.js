/* m-cierre.js — módulo de FRIGO: cierre de caja diario y semanal. Ver ARQUITECTURA.md.

   Pantallas (reemplaza "cerrar" del núcleo y suma dos):
   - "cerrar": el día del negocio (respeta HOY() y CORTE_HORAS). Transferencias con "Ya llegó",
     "Sacar plata de la caja", fondo fijo, salidas sin marcar, resumen armado solo, contar y cerrar.
   - "cierresem" (solo dueño): lunes a domingo acumulado, comparado con la semana anterior.
   - "cierreshist": historial de cierres por fecha, planilla CSV e imprimir / guardar PDF.

   Datos (colección cierres, todo aditivo):
   - c_<dia>   { dia, ts, por, esperado, contado, dif, nota, resumen, estado, historial }
   - s_<lunes> { tipo: "semana", dia: lunes, desde, hasta, ts, por, dif, resumen, anterior, estado, historial }
   `resumen` guarda todo lo calculado al cerrar: lo que se muestra de un cierre hecho es eso, no se recalcula.
   Solo escalares y listas (sin mapas anidados), así un "merge" de la nube no deja restos de un cierre anterior.
   Los sueldos NO se guardan en el cierre (lo leen también quienes venden): se guardan las horas, y el
   sueldo se calcula al mostrarlo, solo para el dueño, con sus tarifas.
   Sin ganancia, margen, costo de lo vendido ni nada parecido: lo que entró, lo que salió y lo que debería haber.

   Para otros módulos: cieResumenDia(dia, { vivo }) → Promise del resumen del día. */
"use strict";

let cieCerrando = false;
let cieTar = null, cieTarTs = 0, cieTarPidiendo = false;    // tarifas (solo dueño)
let cieTarFallo = false;                                     // no se pudieron leer: se reintenta al volver a entrar a la pantalla
let cieSemCarga = null, cieSemError = 0;                     // resúmenes de días viejos para el cierre semanal
let cieLunes = null;                                         // semana elegida en "cierresem"
let cieHistDesde = null, cieHistHasta = null, cieHistTipo = "todos";
let cieTrayendo = new Set(), cieIntento = {};
let cieOlv = [];                                             // salidas sin marcar que se muestran ahora

/* ---------- estilos propios (clases cie-*) y versión para imprimir ---------- */
(function cieEstilos() {
  const s = document.createElement("style");
  s.id = "cie-estilo";
  s.textContent = `
  .cie .chip,.cie .btn,.cie-b{min-height:48px}
  .cie .seg{margin:0 0 var(--s4)}
  .cie-dia{display:flex;align-items:center;justify-content:space-between;gap:var(--s2);margin:0 0 var(--s3)}
  .cie-dia b{font-weight:500;text-align:center;flex:1}
  .cie-dia button{min-width:48px;min-height:48px;border-radius:50%;border:0;background:none;box-shadow:inset 0 0 0 1px var(--line2);color:var(--ink);font-size:18px}
  .cie-dia button[disabled]{opacity:.3}
  .cie-sec{margin-top:var(--s4)}
  .cie-sec h2{margin-top:0}
  .cie-sal{display:flex;gap:6px;align-items:center;flex-wrap:wrap;justify-content:flex-end}
  .cie-sal input{width:118px;min-height:48px}
  .cie-olv .list li{flex-wrap:wrap}
  .cie-hist li{cursor:pointer}
  .cie-fechas{display:grid;grid-template-columns:1fr 1fr;gap:var(--s2)}
  .cie-fechas input{min-height:48px}
  .cie table{width:100%;border-collapse:collapse;font-size:var(--t-s)}
  .cie th,.cie td{padding:8px 10px;text-align:left;border-bottom:1px solid var(--line);white-space:nowrap}
  .cie th{color:var(--mute);font-weight:500}
  .cie td.n,.cie th.n{text-align:right}
  .cie .scroll{overflow-x:auto;background:var(--surf);border-radius:var(--r2)}
  .cie-acciones{display:grid;gap:var(--s2);margin-top:var(--s4)}
  .cie .hero{padding-top:0}
  .cie-contar{margin-top:var(--s2)}
  .cie-contar input{width:100%;font-size:22px;min-height:52px}
  .cie-contar .f:first-child{margin-top:0}
  #cie-dif{min-height:1.5em;margin:var(--s2) 0 0}
  .cie-barra{margin-top:var(--s3)}
  @media (min-width:600px){.cie-contar,.cie-barra{max-width:560px}}
  /* en el celular, la tabla de la semana muestra lo principal (el efectivo y las transferencias están arriba) */
  @media (max-width:519.98px){.cie-semtab .c-ef,.cie-semtab .c-tr{display:none}.cie-semtab td:last-child{white-space:normal}}
  .cie-barra .btn{width:100%}
  .cie-barra .hint{margin:0 0 6px}
  .cie-tareas>*{margin-top:var(--s3)}
  .cie-tareas>h2{margin:var(--s5) 0 0}
  .cie details.mas.cie-detalle{margin-top:var(--s4)}
  .cie .list li.tocable,.cie tr.tocable td{min-height:48px;height:48px}
  .cie .estado{margin-left:6px;vertical-align:1px}
  .cie-err .btn{width:100%;margin-top:var(--s2)}
  @media (max-width:599.98px){
    .cie-barra{position:fixed;left:0;right:0;bottom:calc(69px + env(safe-area-inset-bottom,0px));z-index:25;margin:0;
      padding:10px max(16px,env(safe-area-inset-left,0px));background:var(--surf);box-shadow:0 -1px 0 var(--line),0 -6px 16px rgba(30,25,15,.06)}
    body.escribiendo .cie-barra{bottom:0}
    .cie.con-barra{padding-bottom:96px}
  }
  @media (min-width:900px){
    .cie .grilla{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--s4);align-items:start}
    .cie .grilla>.cie-sec{margin-top:0}
    .cie-acciones{grid-template-columns:1fr 1fr}
  }
  #cie-print{display:none}
  @media print{
    html.cie-imp body>*:not(#cie-print){display:none!important}
    html.cie-imp,html.cie-imp body{background:#fff!important;color:#000!important}
    html.cie-imp #cie-print{display:block!important;color:#000;font:11pt/1.4 "Poppins",system-ui,sans-serif;padding:0}
    #cie-print h1{font-size:16pt;margin:0 0 2pt}
    #cie-print .sub{color:#444;margin:0 0 10pt;font-size:10pt}
    #cie-print h2{font-size:12pt;margin:12pt 0 4pt;color:#000}
    #cie-print table{width:100%;border-collapse:collapse;margin-bottom:6pt}
    #cie-print th,#cie-print td{border-bottom:1px solid #bbb;padding:3pt 5pt;text-align:left;vertical-align:top}
    #cie-print td.n,#cie-print th.n{text-align:right;white-space:nowrap}
    #cie-print tr.tot td{font-weight:600;border-top:1.5px solid #000}
    #cie-print p{margin:3pt 0;font-size:10pt;color:#333}
    #cie-print .pie{margin-top:14pt;font-size:9pt;color:#555}
    @page{margin:14mm}
  }`;
  (document.head || document.documentElement).appendChild(s);
})();

/* ---------- utilidades ---------- */
const cieEsCierreDia = x => x && x.tipo !== "turno" && x.tipo !== "semana" && !String(x.id || "").startsWith("s_");
// El cierre del día (también los de la versión anterior, sin estado ni resumen).
const cieCierre = d => C.find(x => x.id === "c_" + d) || C.find(x => x.dia === d && cieEsCierreDia(x) && !String(x.id || "").startsWith("t_")) || null;
const cieSemanaDoc = l => C.find(x => x.id === "s_" + l) || null;
const cieEstado = ci => !ci ? "abierto" : (ci.estado || "cerrado");
const cieDifTxt = dif => dif === 0 ? "Cuadra" : dif > 0 ? "Sobra " + $$(dif) : "Falta " + $$(-dif);
const cieDifClase = dif => dif < 0 ? "neg" : "";
const cieFin = l => correrDia(l, 6);
const cieDM = d => d.slice(8, 10) + "/" + d.slice(5, 7);                       // 03/12
const cieDMA = d => cieDM(d) + "/" + d.slice(0, 4);                              // 03/12/2026
const cieFechaA = d => lindo(d).split(" ")[0] + " " + cieDMA(d);                 // jue 03/12/2026
const cieDiaC = d => lindo(d).split(" ")[0] + " " + cieDM(d);                    // jue 03/12
const cieSemTxt = l => "lun " + cieDM(l) + " al dom " + cieDM(cieFin(l));
const cieSemTxtA = l => "lun " + cieDM(l) + " al dom " + cieDMA(cieFin(l));
const ciePct = (a, b) => b > 0 ? Math.round(Math.abs(a - b) / b * 100) : null;
const cieHoraLinda = ms => reloj(ms).replace(/ (h|min)\b/g, "\u00a0$1");        // 5 h 20 min, sin cortes
const cieNom = n => nomCorto(n || "");
const cieNum = c => pesos(c || 0).toFixed(2).replace(".", ",");
function cieSoltar() { const f = document.activeElement; if (f && f.blur && f !== document.body) f.blur(); }

// ¿Están en memoria las ventas y gastos desde ese día? (en vivo llegan solo los últimos días)
function cieListo(desde) {
  if (!D) return false;
  if (D.modo === "local" || !D.traer) return true;
  if (desde >= correrDia(HOY(), -VIVO)) return true;
  return !!(histDesde && histDesde <= desde);
}
function cieAsegurar(desde) {
  if (cieListo(desde)) return Promise.resolve();
  if (typeof cargarHistoria !== "function") return Promise.resolve();
  // Si falló hace poco (sin señal), no se reintenta en cada repintado.
  if (!cieTrayendo.has(desde) && Date.now() - (cieIntento[desde] || 0) < 20000) return new Promise(ok => setTimeout(ok, 20000 - (Date.now() - cieIntento[desde])));
  if (!cieTrayendo.has(desde)) {
    cieIntento[desde] = Date.now();
    cieTrayendo.add(desde);
    return Promise.resolve(cargarHistoria(desde)).finally(() => { cieTrayendo.delete(desde); });
  }
  return Promise.resolve(typeof trayendo !== "undefined" ? trayendo : null);
}
// ¿Falló la última vez que se intentó traer ese día (y no se está trayendo ahora)?
const cieFallo = desde => !!(cieIntento[desde] && typeof histError !== "undefined" && histError >= cieIntento[desde] && !cieTrayendo.has(desde));
function cieReintentar(desde) { histError = 0; delete cieIntento[desde]; cieSemError = 0; pintar(); }
const cieErrorHtml = (txt, desde) => `<div class="cie-err"><p class="vacio">${esc(txt)} Revisá la conexión.</p>
  <button class="btn" onclick="cieReintentar('${desde}')">Probar de nuevo</button></div>`;
// Al entrar a una pantalla del cierre (no en cada repintado) se vuelve a probar lo que falló.
function cieEntrando() { if (!document.querySelector("#app .cie")) cieTarFallo = false; }

// Tarifas del personal: solo el dueño las puede leer. Se piden de nuevo cada minuto como mucho.
// Si la lectura falla NO se guarda "sin tarifas" (sería falso): se avisa y se reintenta al volver a la pantalla.
function cieTarifas() {
  if (!esDueno() || !D || !D.uno) return Promise.resolve(null);
  if (cieTarPidiendo || cieTarFallo || (cieTar && Date.now() - cieTarTs < 60000)) return Promise.resolve(cieTar);
  cieTarPidiendo = true;
  return Promise.resolve().then(() => D.uno("privado", "tarifas"))
    .then(x => { cieTar = x || {}; cieTarTs = Date.now(); cieTarFallo = false; }, e => { console.warn("cierre", e); cieTarFallo = true; })
    .then(() => { cieTarPidiendo = false; return cieTar; });
}
function ciePedirTarifas() {
  if (!esDueno() || cieTarPidiendo || cieTarFallo || (cieTar && Date.now() - cieTarTs < 60000)) return;
  cieTarifas().then(() => pintar());
}
// Hay tarifas útiles para alguien: { dia } o { hora } mayor que cero.
const cieTarDe = n => { const t = cieTar && cieTar[n]; return t && ((+t.hora || 0) > 0 || (+t.dia || 0) > 0) ? t : null; };
// Sueldo según horas o días trabajados. Si hay tarifa por hora manda esa; si no, la del día.
function cieSueldo(h) {
  const t = cieTarDe(h.persona); if (!t) return null;
  if ((+t.hora || 0) > 0) return Math.round(h.ms / 3600000 * t.hora);
  return (h.dias || 0) * t.dia;
}

/* ---------- el cálculo (puro: lee V, G, FI y lo que exporten los otros módulos) ---------- */
function cieHorasDia(d) {
  const nombres = [...new Set(FI.filter(f => f.dia === d).map(f => f.persona).filter(Boolean))].sort();
  return nombres.map(persona => {
    if (typeof trnHoras === "function") {
      try { const h = trnHoras(persona, d, correrDia(d, 1));
        if (h && typeof h.ms === "number") return { persona, ms: h.ms, dias: h.dias || (h.ms > 0 ? 1 : 0), turnos: (h.turnos || []).length,
          abiertos: Array.isArray(h.turnos) ? h.turnos.filter(f => !f.salida).length : (h.abiertos || 0) }; }
      catch (e) { console.error("cierre", e); }
    }
    // Sin el módulo de turnos: solo turnos con salida real (nunca se inventa una hora).
    const fs = FI.filter(f => f.dia === d && f.persona === persona);
    const ms = fs.reduce((t, f) => t + (typeof f.salida === "number" && f.salida > f.entrada ? f.salida - f.entrada : 0), 0);
    return { persona, ms, dias: ms > 0 ? 1 : 0, turnos: fs.length, abiertos: fs.filter(f => !f.salida).length };
  });
}
function cieFaltantes() {
  if (typeof stkFaltantes === "function") {
    try {
      const f = stkFaltantes() || {};
      return [...(f.venta || []).map(x => ({ nombre: String(x.nombre || ""), estado: x.estado || "no", lista: "venta" })),
              ...(f.insumo || []).map(x => ({ nombre: String(x.nombre || ""), estado: x.estado || "no", lista: "insumo" }))].slice(0, 60);
    } catch (e) { console.error("cierre", e); }
  }
  return [...criticos().map(x => ({ nombre: x[0], estado: "no", lista: "venta" })),
          ...FA.map(x => ({ nombre: String(x.nombre || ""), estado: "no", lista: "insumo" }))].slice(0, 60);
}
const cieEsProv = g => g.rubro === "Proveedores" || g.rubro === "Proveedor";
function cieCalcular(d) {
  const v = delDia(V, d), gs = delDia(G, d);
  const porMedio = p => v.filter(x => x.pago === p);
  const medios = pagosEn(v).map(p => ({ medio: p, monto: suma(porMedio(p), "total"), n: porMedio(p).length })).filter(m => m.n);
  const sinMedio = v.filter(x => !x.pago);
  if (sinMedio.length) medios.push({ medio: "Sin forma de pago", monto: suma(sinMedio, "total"), n: sinMedio.length });
  const efectivo = suma(porMedio("Efectivo"), "total"), transferencia = suma(porMedio("Transferencia"), "total");
  const ventas = suma(v, "total");
  const pend = v.filter(x => x.pago === "Transferencia" && !x.ok);
  const retiros = gs.filter(esRetiro);
  const prov = gs.filter(g => !esRetiro(g) && cieEsProv(g));
  const otros = gs.filter(g => !esRetiro(g) && !cieEsProv(g));
  const rubros = [...new Set(otros.map(g => g.rubro || "Otros"))].map(rubro => {
    const del = otros.filter(g => (g.rubro || "Otros") === rubro);
    return { rubro, monto: suma(del, "monto"), fuera: suma(del.filter(g => g.caja === false), "monto"), n: del.length };
  }).sort((a, b) => b.monto - a.monto);
  return {
    dia: d, calculado: Date.now(),
    nVentas: v.length, ventas, efectivo, transferencia, otrosMedios: ventas - efectivo - transferencia, medios,
    transfPendN: pend.length, transfPend: suma(pend, "total"),
    provCaja: suma(prov.filter(g => g.caja !== false), "monto"), provFuera: suma(prov.filter(g => g.caja === false), "monto"),
    proveedores: suma(prov, "monto"),
    rubros, otrosGastos: suma(otros, "monto"),
    retiros: suma(retiros, "monto"), nRetiros: retiros.length,
    salidasCaja: salidasDeCaja(d), fondo: +ajuste("fondo", 0) || 0, esperado: efectivoEsperado(d),
    horas: cieHorasDia(d), faltantes: cieFaltantes(),
  };
}
// Lo que muestra un día: el resumen guardado si está cerrado; si no (o si se reabrió), lo de ahora.
function cieDelDia(d) {
  const ci = cieCierre(d), est = cieEstado(ci);
  if (ci && est === "cerrado" && ci.resumen) return { ...ci.resumen, contado: ci.contado, dif: ci.dif, guardado: true };
  const r = cieCalcular(d);
  if (ci && est === "cerrado") return { ...r, contado: ci.contado, dif: ci.dif, guardado: false, viejo: true };
  return { ...r, guardado: false };
}

/* Semana de lunes a domingo (días del negocio). Para no traer las ventas de 14 días en cada sesión:
   - un día cerrado aporta su resumen guardado (los cierres ya se escuchan: cero lecturas extra);
   - los días recientes (o ya traídos) se calculan con lo que hay en memoria;
   - los demás salen de los resúmenes del tablero (`resumenes`, un documento por día). */
const cieCerradoConResumen = d => { const ci = cieCierre(d); return !!(ci && cieEstado(ci) === "cerrado" && ci.resumen); };
const cieHayTab = () => typeof tabCargarPeriodo === "function" && typeof tabMem !== "undefined";
// Del resumen del tablero al formato del cierre (sin el detalle de caja: se marca como parcial).
function cieDeTab(t, d) {
  const pp = t.porPago || {}, pn = t.porPagoN || {}, rub = t.porRubro || {};
  const prov = (rub.Proveedores || 0) + (rub.Proveedor || 0), ventas = t.ventas || 0, ef = pp.Efectivo || 0, tr = pp.Transferencia || 0;
  return { dia: d, parcial: true, nVentas: t.n || 0, ventas, efectivo: ef, transferencia: tr, otrosMedios: ventas - ef - tr,
    medios: Object.keys(pp).map(m => ({ medio: m === "Sin dato" ? "Sin forma de pago" : m, monto: pp[m] || 0, n: pn[m] || 0 })).filter(m => m.n),
    transfPendN: t.transfSinOk || 0, transfPend: t.transfSinOkM || 0, proveedores: prov, provCaja: 0, provFuera: 0,
    rubros: Object.entries(rub).filter(([k]) => k !== "Proveedores" && k !== "Proveedor").map(([rubro, monto]) => ({ rubro, monto, fuera: 0, n: 0 })).sort((a, b) => b.monto - a.monto),
    otrosGastos: (t.gastos || 0) - prov, retiros: t.retiros || 0, nRetiros: 0, salidasCaja: 0, horas: cieHorasDia(d) };
}
function cieDiaSemana(d) {
  const ci = cieCierre(d);
  if (cieCerradoConResumen(d) || cieListo(d)) return cieDelDia(d);
  if (cieHayTab() && tabMem.has(d)) { const r = cieDeTab(tabMem.get(d), d); return ci && cieEstado(ci) === "cerrado" ? { ...r, contado: ci.contado, dif: ci.dif } : r; }
  return cieDelDia(d);
}
// Días de la semana (y de la anterior) que todavía no están en memoria.
function cieSemFaltan(l) {
  const hoy = HOY(), r = [];
  for (let i = -7; i < 7; i++) { const d = correrDia(l, i); if (d <= hoy && !cieCerradoConResumen(d) && !cieListo(d) && !(cieHayTab() && tabMem.has(d))) r.push(d); }
  return r;
}
function cieCargarSemana(l) {
  const f = cieSemFaltan(l);
  if (!f.length) return Promise.resolve();
  if (!cieHayTab()) return cieAsegurar(f[0]);
  if (cieSemCarga) return cieSemCarga;
  const tramos = typeof tabTramos === "function" ? tabTramos(f) : [[f[0], f[f.length - 1]]];
  cieSemCarga = (async () => { for (const [a, b] of tramos) await tabCargarPeriodo(a, b); })()
    .catch(e => { console.warn("cierre", e); cieSemError = Date.now(); throw e; })
    .finally(() => { cieSemCarga = null; });
  return cieSemCarga;
}
function cieCalcularSemana(l) {
  const hoy = HOY(), dias = [];
  for (let i = 0; i < 7; i++) { const d = correrDia(l, i); if (d <= hoy) dias.push(d); }
  const rs = dias.map(d => ({ d, r: cieDiaSemana(d), ci: cieCierre(d) }));
  const tot = k => rs.reduce((t, x) => t + (+x.r[k] || 0), 0);
  const juntar = (campo, clave, extra) => {
    const m = new Map();
    rs.forEach(x => (x.r[campo] || []).forEach(it => {
      const a = m.get(it[clave]) || { [clave]: it[clave] };
      extra.forEach(k => { a[k] = (a[k] || 0) + (+it[k] || 0); });
      m.set(it[clave], a);
    }));
    return [...m.values()];
  };
  const filas = rs.map(({ d, r, ci }) => {
    const est = cieEstado(ci);
    return { dia: d, ventas: r.ventas, efectivo: r.efectivo, transferencia: r.transferencia,
      dif: ci && est === "cerrado" && typeof ci.dif === "number" ? ci.dif : null,
      estado: ci ? est : (r.nVentas ? "sin cerrar" : "sin ventas") };
  });
  return {
    desde: l, hasta: cieFin(l), calculado: Date.now(), dias: filas,
    nVentas: tot("nVentas"), ventas: tot("ventas"), efectivo: tot("efectivo"), transferencia: tot("transferencia"), otrosMedios: tot("otrosMedios"),
    medios: juntar("medios", "medio", ["monto", "n"]).sort((a, b) => b.monto - a.monto),
    provCaja: tot("provCaja"), provFuera: tot("provFuera"), proveedores: tot("proveedores"),
    rubros: juntar("rubros", "rubro", ["monto", "fuera", "n"]).sort((a, b) => b.monto - a.monto), otrosGastos: tot("otrosGastos"),
    retiros: tot("retiros"), nRetiros: tot("nRetiros"), salidasCaja: tot("salidasCaja"),
    horas: juntar("horas", "persona", ["ms", "dias", "turnos"]).sort((a, b) => String(a.persona).localeCompare(String(b.persona), "es")),
    horasMs: rs.reduce((t, x) => t + (x.r.horas || []).reduce((s, h) => s + (h.ms || 0), 0), 0),
    difTotal: filas.reduce((t, f) => t + (f.dif || 0), 0), parcial: rs.some(x => x.r.parcial),
    diasCerrados: filas.filter(f => f.estado === "cerrado").length,
    diasSinCerrar: filas.filter(f => f.estado === "sin cerrar" || f.estado === "reabierto").map(f => f.dia),
  };
}
const CIE_COMPARA = [["ventas", "Ventas"], ["efectivo", "En efectivo"], ["transferencia", "Por transferencia"],
  ["proveedores", "Pagos a proveedores"], ["otrosGastos", "Otros gastos"], ["retiros", "Retiros"], ["horasMs", "Horas trabajadas"]];
const cieTotales = s => Object.fromEntries(CIE_COMPARA.map(([k]) => [k, s[k] || 0]).concat([["desde", s.desde], ["hasta", s.hasta], ["nVentas", s.nVentas || 0]]));
function cieCompara(a, b) {
  return CIE_COMPARA.map(([k, t]) => {
    const x = a[k] || 0, y = b[k] || 0, dd = x - y, hs = k === "horasMs";
    const fmt = n => hs ? cieHoraLinda(n) : $$(n);
    const pc = ciePct(x, y);
    const txt = dd === 0 ? "Igual" : (dd > 0 ? "Sube " : "Baja ") + fmt(Math.abs(dd)) + (pc !== null ? " (" + (dd > 0 ? "+" : "−") + pc + " %)" : "");
    return { k, t, ahora: fmt(x), antes: fmt(y), txt, dd };
  });
}

/* Para el tablero y las pruebas: el resumen de un día. Por defecto, el guardado si está cerrado. */
async function cieResumenDia(d, op) {
  d = d || HOY();
  await cieAsegurar(d);
  await cieTarifas();
  if (op && op.vivo) return cieCalcular(d);
  return cieDelDia(d);
}
async function cieResumenSemana(l) {
  await cieCargarSemana(l);
  return cieCalcularSemana(l);
}
// La semana anterior sin nada cargado: no se compara (sería "antes $0 · Sube…").
const cieSinAnterior = a => !a || (!a.nVentas && CIE_COMPARA.every(([k]) => !a[k]));

/* ---------- secciones del resumen (una sola fuente para pantalla e impresión) ---------- */
// fila: [texto, valor, { cls, sub, tot }]
function cieSecciones(r, op) {
  op = op || {};
  const s = [];
  const medios = (r.medios || []).filter(m => m.medio !== "Efectivo" && m.medio !== "Transferencia");
  s.push({ t: "Ventas", filas: [
    ["Total vendido", $$(r.ventas), { tot: true, sub: (r.nVentas || 0) + " venta" + (r.nVentas === 1 ? "" : "s") }],
    ["Efectivo", $$(r.efectivo)],
    ["Transferencia", $$(r.transferencia)],
    ...medios.map(m => [m.medio, $$(m.monto)]),
  ], notas: ["Fiado: la app todavía no lo registra."] });

  const filasSal = [];
  filasSal.push(["Pagos a proveedores", $$(r.proveedores), { sub: r.proveedores && !r.parcial ? "de la caja " + $$(r.provCaja) + (r.provFuera ? " · por transferencia " + $$(r.provFuera) : "") : "" }]);
  (r.rubros || []).forEach(x => filasSal.push([x.rubro, $$(x.monto), { sub: x.fuera ? (x.fuera === x.monto ? "no salió de la caja" : $$(x.fuera) + " no salió de la caja") : "" }]));
  if (!(r.rubros || []).length) filasSal.push(["Otros gastos", $$(0)]);
  filasSal.push(["Retiros", $$(r.retiros), { sub: r.nRetiros ? r.nRetiros + " retiro" + (r.nRetiros > 1 ? "s" : "") + " · no es gasto" : "" }]);
  s.push({ t: "Salidas de plata", filas: filasSal });

  if (!op.semana) {
    const filasCaja = [
      ["Fondo fijo", $$(r.fondo)],
      ["Más ventas en efectivo", $$(r.efectivo)],
      ["Menos lo que salió de la caja", $$(r.salidasCaja)],
      ["Debería haber", $$(r.esperado), { tot: true }],
    ];
    if (typeof r.contado === "number") {
      filasCaja.push(["Contaron", $$(r.contado)]);
      filasCaja.push(["Diferencia", cieDifTxt(r.dif), { tot: true, cls: cieDifClase(r.dif) }]);
    }
    s.push({ t: "Efectivo en la caja", filas: filasCaja });
  } else {
    s.push({ t: "Caja de la semana", filas: [
      ["Días cerrados", (r.diasCerrados || 0) + " de " + (r.dias || []).length],
      ["Diferencia total", r.diasCerrados ? cieDifTxt(r.difTotal || 0) : "Sin días cerrados", { tot: true, cls: cieDifClase(r.difTotal || 0), sub: r.diasCerrados ? "suma de los días cerrados" : "" }],
    ], notas: (r.diasSinCerrar || []).length ? ["Sin cerrar: " + r.diasSinCerrar.map(lindo).join(", ") + "."] : [] });
  }

  const horas = r.horas || [];
  const conTar = op.dueno && horas.some(h => cieTarDe(h.persona));
  const filasH = horas.map(h => {
    // Solo con un turno sin salida (trabajando ahora u olvidado): todavía no suma horas ni día; no se muestra "$0".
    if (!h.ms && !h.dias && h.abiertos && !op.semana)
      return [cieNom(h.persona), "Sin salida", { sub: "todavía no suma · " + (h.turnos || 0) + " turno" + (h.turnos === 1 ? "" : "s") }];
    const sueldo = op.dueno ? cieSueldo(h) : null;
    return [cieNom(h.persona), sueldo !== null ? $$(sueldo) : cieHoraLinda(h.ms),
      { sub: (sueldo !== null ? cieHoraLinda(h.ms) + " · " : "") + (op.semana ? h.dias + " día" + (h.dias === 1 ? "" : "s") : (h.turnos || 0) + " turno" + (h.turnos === 1 ? "" : "s")) }];
  });
  const notasH = [];
  if (!horas.length) notasH.push("Nadie marcó entrada este " + (op.semana ? "período" : "día") + ".");
  else if (op.dueno && conTar) notasH.push("Sueldo calculado con las tarifas cargadas. No es un pago anotado.");
  else if (op.dueno && cieTarFallo && !cieTar) notasH.push("No se pudieron leer las tarifas: se muestran solo las horas.");
  else if (op.dueno && cieTar) notasH.push("Sin tarifas cargadas: solo horas. Cargalas en Más › Horas del equipo.");
  s.push({ t: op.dueno && conTar ? "Sueldos según horas" : "Horas trabajadas", filas: filasH, notas: notasH });

  // La foto de las transferencias al cerrar va en lo guardado y en papel; el día abierto ya las lista arriba (sin repetir).
  if (!op.semana && (op.guardado || op.imprimir)) {
    s.push({ t: "Transferencias esperando confirmación", filas: [
      [r.transfPendN ? r.transfPendN + " sin confirmar" : "Ninguna", $$(r.transfPend || 0)],
    ], notas: op.guardado && r.transfPendN ? ["Así estaban al cerrar."] : [] });
  }
  if (!op.semana) {
    const f = r.faltantes || [];
    const est = e => e === "poco" ? "Queda poco" : "No hay";
    s.push({ t: op.guardado ? "Faltantes al cerrar" : "Faltantes", filas: f.map(x => [x.nombre, est(x.estado), { sub: x.lista === "insumo" ? "insumo" : "" }]),
      notas: f.length ? [] : ["No falta nada anotado."] });
  }
  return s;
}
function cieSeccionesHtml(secs) {
  return `<div class="grilla">${secs.map(sc => `<section class="cie-sec"><h2>${esc(sc.t)}</h2>
    ${sc.filas.length ? `<ul class="list">${sc.filas.map(([a, b, o]) => { o = o || {};
      return `<li${o.tot ? ` class="tot"` : ""}><div class="ls"><b>${esc(a)}</b>${o.sub ? `<small>${esc(o.sub)}</small>` : ""}</div>
        <b class="tnum r ${o.cls || ""}">${esc(b)}</b></li>`; }).join("")}</ul>` : ""}
    ${(sc.notas || []).map(n => `<p class="hint">${esc(n)}</p>`).join("")}</section>`).join("")}</div>`;
}
function cieSeccionesPrint(secs) {
  return secs.map(sc => `<h2>${esc(sc.t)}</h2>
    ${sc.filas.length ? `<table>${sc.filas.map(([a, b, o]) => { o = o || {};
      return `<tr${o.tot ? ` class="tot"` : ""}><td>${esc(a)}${o.sub ? ` <small>(${esc(o.sub)})</small>` : ""}</td><td class="n">${esc(b)}</td></tr>`; }).join("")}</table>` : ""}
    ${(sc.notas || []).map(n => `<p>${esc(n)}</p>`).join("")}`).join("");
}
function cieHistorialHtml(h) {
  if (!h || !h.length) return "";
  const nom = { cerrado: "Cerrado", reabierto: "Reabierto", "cerrado de nuevo": "Cerrado de nuevo" };
  return `<details class="mas"><summary>Cambios de este cierre (${h.length})</summary><div class="cuerpo">
    <ul class="list">${h.slice().reverse().map(x => `<li><div class="ls"><b>${esc(nom[x.accion] || x.accion)}</b>
      <small>${esc(cieNom(x.por))} · ${lindo(diaDe(x.ts))} ${hora(x.ts)}${x.motivo ? " · " + esc(x.motivo) : ""}</small></div></li>`).join("")}</ul></div></details>`;
}

/* ---------- pestañas ---------- */
function cieTabs(cual) {
  const t = [["cerrar", "Día", true], ["cierresem", "Semana", esDueno()], ["cierreshist", "Historial", true]].filter(x => x[2]);
  return `<div class="seg" role="tablist">${t.map(([v, n]) => `<button class="chip${v === cual ? " on" : ""}" role="tab" aria-selected="${v === cual}" onclick="ir('${v}')">${n}</button>`).join("")}</div>`;
}

/* ---------- pantalla: el día ---------- */
// Orden pensado para cerrar rápido: lo que debería haber → cuánto hay (y la diferencia en vivo) → Cerrar el día
// → lo que falta resolver (salidas, transferencias) → todo el resto dentro de "Ver el detalle".
const cieTransfPend = d => delDia(V, d).filter(v => v.pago === "Transferencia" && !v.ok).sort((a, b) => a.ts - b.ts);
function cieTransfPendHtml(d) {
  const t = cieTransfPend(d); if (!t.length) return "";
  return `<section class="card transf" aria-label="Transferencias esperando confirmación">
    <b>Transferencias esperando (${t.length})</b>
    <p class="hint sin-arriba">Fijate en Mercado Pago y tocá Ya llegó cuando la veas.</p>
    <ul class="list">${t.map(v => `<li><div class="ls"><b class="tnum">${$$(v.total)}</b>
      <small>${hora(v.ts)}${v.por ? " · cobró " + esc(cieNom(v.por)) : ""}${v.pedido ? " · pedido " + esc(v.pedido) : ""}</small></div>
      <button class="chip" onclick="verificar('${v.id}',true)">Ya llegó</button></li>`).join("")}</ul></section>`;
}
function cieTransfOkHtml(d) {
  const t = delDia(V, d).filter(v => v.pago === "Transferencia" && v.ok).sort((a, b) => b.ts - a.ts);
  if (!t.length) return "";
  return `<section class="cie-sec"><h2>Transferencias que llegaron</h2><ul class="list">${t.map(v => `
    <li><div class="ls"><b class="tnum">${$$(v.total)}</b><small>${hora(v.ts)}${v.por ? " · " + esc(cieNom(v.por)) : ""}${v.okPor ? " · confirmó " + esc(cieNom(v.okPor)) + (v.okTs ? " " + hora(v.okTs) : "") : ""}</small></div>
      <span class="estado confirmado">Llegó</span></li>`).join("")}</ul></section>`;
}
// Quien está en este celular sigue de turno: se le ofrece marcar su salida (con la función de turnos si está).
function cieMeVoyHtml(d) {
  const f = d === HOY() && typeof miFichaje === "function" ? miFichaje() : null;
  if (!f || !puedeVender()) return "";
  return `<section class="card cie-mevoy"><b>¿Te vas ahora?</b>
    <p class="hint sin-arriba">Seguís de turno desde las ${hora(f.entrada)}.</p>
    <button class="btn" onclick="cieMeVoy()">Marcar mi salida</button></section>`;
}
function cieMeVoy() {
  const f = typeof miFichaje === "function" && miFichaje(); if (!f) return;
  if (typeof trnSeFue === "function") trnSeFue({ nombre: f.persona || quien }, f); else salir();
}
// Los de ese día que siguen trabajando ahora (no traban el cierre).
const cieDeTurno = d => d === HOY() ? FI.filter(f => f.dia === d && !f.salida && Date.now() - f.entrada < 16 * 3600000) : [];

function cieVistaDia() {
  if (!D) return "";
  cieEntrando();
  const d = dia, hoy = HOY(), ci = cieCierre(d), est = cieEstado(ci);
  const titulo = d === hoy ? "Cierre del día" : "Cierre del " + lindo(d);
  const abre = ajuste("abre", ""), cierra = ajuste("cierra", "");
  const nav = `<div class="cie-dia">
    <button onclick="moverDia(-1)" aria-label="Día anterior">‹</button>
    <b>${d === hoy ? "Hoy · " : ""}${lindo(d)}</b>
    <button onclick="moverDia(1)" aria-label="Día siguiente"${d >= hoy ? " disabled" : ""}>›</button></div>`;
  let h = `<h2>${esc(titulo)}</h2><div class="cie">${cieTabs("cerrar")}${nav}`;
  if (!cieListo(d)) {
    if (cieFallo(d)) return h + cieErrorHtml("No se pudo traer ese día.", d) + `</div>`;
    cieAsegurar(d).then(() => pintar());
    return h + `<p class="vacio">Trayendo ese día…</p></div>`;
  }
  if (esDueno()) ciePedirTarifas();
  const dueno = esDueno();
  const detalle = (cuerpo, abierto) => `<details class="mas cie-detalle"${abierto ? " open" : ""}><summary>Ver el detalle</summary><div class="cuerpo">${cuerpo}</div></details>`;

  // Cerrado: se muestra lo guardado, no se recalcula.
  if (ci && est === "cerrado") {
    const r = cieDelDia(d);
    // Lo cargado o anulado después: contra lo que contó el resumen guardado (los cierres viejos, por hora).
    const vs = delDia(V, d), desp = vs.filter(v => v.ts > ci.ts);
    const extra = ci.resumen ? suma(vs, "total") - (ci.resumen.ventas || 0) : suma(desp, "total");
    const extraN = ci.resumen ? vs.length - (ci.resumen.nVentas || 0) : desp.length;
    const extraEf = ci.resumen ? suma(vs.filter(v => v.pago === "Efectivo"), "total") - (ci.resumen.efectivo || 0) : suma(desp.filter(v => v.pago === "Efectivo"), "total");
    h += `<div class="hero"><span class="lab">Diferencia</span>
      <div class="big tnum ${cieDifClase(ci.dif)}">${esc(cieDifTxt(ci.dif))}</div>
      <span class="sub">Cerrado a las ${hora(ci.ts)}${ci.por ? " por " + esc(cieNom(ci.por)) : ""}${ci.historial && ci.historial.length > 1 ? " · cerrado de nuevo" : ""}</span></div>
      ${extra > 0 ? `<p class="aviso"><span>Se cargaron ${$$(extra)} después del cierre${extraN > 0 ? ` (${extraN} venta${extraN > 1 ? "s" : ""}, ${$$(Math.max(0, extraEf))} en efectivo)` : ""}. No están en este cierre.${dueno ? " Si hay que sumarlas, reabrilo." : " Avisale al dueño."}</span></p>`
        : extra < 0 ? `<p class="aviso"><span>Se anularon ${$$(-extra)} en ventas después del cierre. El cierre las sigue contando.${dueno ? " Si hay que sacarlas, reabrilo." : " Avisale al dueño."}</span></p>` : ""}
      ${ci.nota ? `<p class="hint">Nota: ${esc(ci.nota)}</p>` : ""}
      <div class="cie-tareas">${cieMeVoyHtml(d)}${cieTransfPendHtml(d)}</div>
      ${detalle((ci.resumen ? cieSeccionesHtml(cieSecciones(r, { dueno, guardado: true }))
        : `<ul class="list espacio"><li><span>Efectivo que esperaba la app</span><b class="tnum">${$$(ci.esperado)}</b></li>
           <li><span>Efectivo contado a mano</span><b class="tnum">${$$(ci.contado)}</b></li></ul>
           <p class="hint">Este cierre se hizo con la versión anterior y no guardó el detalle. Abajo, lo cargado ese día.</p>
           ${cieSeccionesHtml(cieSecciones(r, { dueno }))}`)
        + turnosViejos() + cieHistorialHtml(ci.historial))}
      <div class="cie-acciones">
        <button class="btn ghost" onclick="cieImprimirDia('${d}')">Imprimir o guardar PDF</button>
        ${dueno ? `<button class="btn ghost" onclick="cieReabrir('c_${d}')">Reabrir el día</button>` : ""}
      </div>`;
    return h + `</div>`;
  }

  // Un día que ya pasó lo cierra solo el dueño (para no dejar cierres viejos hechos sin querer).
  if (d < hoy && !dueno && !ci) return h + `<p class="vacio">Este día ya pasó y no tiene cierre. Avisale al dueño.</p>
    <button class="btn ghost" onclick="irHoy('cerrar')">Ir a hoy</button></div>`;

  const r = cieCalcular(d);
  const olv = cieOlvidados(d), deTurno = cieDeTurno(d);
  const reab = est === "reabierto" ? (ci.historial || []).filter(x => x.accion === "reabierto").slice(-1)[0] : null;
  if (reab) h += `<p class="aviso"><span>Reabierto${reab.por ? " por " + esc(cieNom(reab.por)) : ""} el ${lindo(diaDe(reab.ts))} a las ${hora(reab.ts)}${reab.motivo ? ": " + esc(reab.motivo) : ""}. Antes había cerrado con ${esc(cieDifTxt(ci.dif || 0))}.</span></p>`;
  if (D.pendientes) h += `<p class="aviso"><span>Este celular tiene ${D.pendientes} movimiento${D.pendientes > 1 ? "s" : ""} sin subir a la nube. Esperá a tener señal antes de cerrar.</span></p>`;
  h += `<div class="hero"><span class="lab">En la caja debería haber</span>
    <div class="big tnum">${$$(r.esperado)}</div>
    <span class="sub">Fondo fijo ${$$(r.fondo)} + efectivo ${$$(r.efectivo)} − salidas ${$$(r.salidasCaja)}</span></div>`;
  const puedeCerrar = !(ci && !dueno);
  if (puedeCerrar) h += `<section class="card cie-contar">
    <label class="f" for="cie-contado">¿Cuánta plata hay en la caja?</label>
    <input id="cie-contado" type="text" inputmode="decimal" autocomplete="off" placeholder="Lo que contaste" oninput="ciePintarDif()">
    <div id="cie-dif" class="hint" aria-live="polite"></div>
    <div id="cie-nota-c" hidden><label class="f" for="cie-nota">Nota (opcional)</label>
      <input id="cie-nota" maxlength="200" placeholder="Ej. faltó vuelto de la tarde"></div>
  </section>
  <div class="cie-barra">
    ${olv.length ? `<p class="hint">Primero completá ${olv.length === 1 ? "la salida que falta" : "las " + olv.length + " salidas que faltan"}.</p>` : ""}
    <button class="btn" id="cie-cerrar" onclick="cieCerrarDia()"${olv.length ? " disabled" : ""}>${ci ? "Volver a cerrar el día" : "Cerrar el día"}</button>
  </div>`;
  else h += `<p class="vacio">El dueño reabrió este día. Lo vuelve a cerrar él.</p>`;
  const tareas = cieOlvidadosHtml(olv) + cieTransfPendHtml(d)
    + (deTurno.length ? `<p class="hint">${esc(deTurno.map(f => cieNom(f.persona)).join(" y "))} ${deTurno.length > 1 ? "siguen" : "sigue"} de turno: no hace falta marcar su salida para cerrar.</p>` : "");
  if (tareas) h += `<div class="cie-tareas"><h2>Para resolver</h2>${tareas}</div>`;
  h += detalle(`<p class="hint sin-arriba">Una sola caja por día: la cierra quien esté al final, contando todo el efectivo.${abre && cierra ? ` El día va de las ${esc(abre)} a las ${esc(cierra)}: lo vendido después de medianoche cuenta para este día.` : ""}</p>
    ${d === hoy ? `<button class="btn ghost cie-b" onclick="gastoRubro='Retiro';abrirHoja('gasto')">Sacar plata de la caja</button>` : ""}
    ${cieSeccionesHtml(cieSecciones(r, { dueno }))}${cieTransfOkHtml(d)}${turnosViejos()}
    <p class="hint">Una vez cerrado, el día queda guardado con quién lo cerró y a qué hora, y no cambia aunque después se cargue algo.</p>
    ${ci ? cieHistorialHtml(ci.historial) : ""}`);
  return h.replace('<div class="cie">', `<div class="cie${puedeCerrar ? " con-barra" : ""}">`) + `</div>`;
}
function ciePintarDif() {
  const c = $("#cie-contado"), out = $("#cie-dif"), nc = $("#cie-nota-c"), nota = $("#cie-nota"); if (!c || !out) return;
  if (c.value.trim() === "") { out.innerHTML = ""; if (nc && !(nota && nota.value)) nc.hidden = true; return; }
  const dif = cent(c.value) - efectivoEsperado(dia);
  out.innerHTML = dif === 0 ? `<b>Cuadra justo.</b>` : `<b class="${cieDifClase(dif)}">${esc(cieDifTxt(dif))}.</b> Anotá abajo por qué, si lo sabés.`;
  if (nc) nc.hidden = dif === 0 && !(nota && nota.value);
}

/* ---------- salidas sin marcar ---------- */
// Solo turnos viejos u olvidados. Los de hoy que siguen abiertos dentro de las 16 h son gente trabajando ahora
// (muchas veces la misma persona que está cerrando): no traban el cierre.
function cieOlvidados(d) {
  let l = null;
  if (typeof trnOlvidados === "function") { try { l = trnOlvidados(d); } catch (e) { console.error("cierre", e); } }
  if (!Array.isArray(l)) l = FI.filter(f => f.dia === d && !f.salida);
  const ahora = Date.now(), hoy = HOY();
  const trabajando = f => f.dia === hoy && ahora - f.entrada < 16 * 3600000;
  // Solo los de ese día, y mirando el dato en vivo (recién completado ya no cuenta).
  return l.filter(f => f && f.dia === d).map(f => FI.find(x => x.id === f.id) || f).filter(f => !f.salida && !trabajando(f)).sort((a, b) => a.entrada - b.entrada);
}
function cieOlvidadosHtml(olv) {
  cieOlv = olv.slice();
  if (!olv.length) return "";
  return `<section class="card cie-olv" aria-label="Salidas sin marcar"><b>Falta marcar ${olv.length === 1 ? "una salida" : olv.length + " salidas"}</b>
    <p class="hint sin-arriba">Escribí a qué hora se fue cada uno. Si no sabés, preguntale: no se cierra con horas inventadas.</p>
    <ul class="list">${olv.map((f, i) => `<li><div class="ls"><b>${esc(cieNom(f.persona) || "Sin nombre")}</b><small>Entró ${lindo(diaDe(f.entrada))} a las ${hora(f.entrada)}</small></div>
      <div class="cie-sal"><input type="time" id="cie-sal-${i}" aria-label="Hora de salida de ${esc(cieNom(f.persona))}">
        <button class="chip" onclick="cieAhora(${i})">Ahora</button>
        <button class="chip on" onclick="cieGuardarSalida(${i})">Guardar</button></div></li>`).join("")}</ul></section>`;
}
function cieAhora(id) {
  const e = document.getElementById("cie-sal-" + id); if (!e) return;
  const n = new Date(); e.value = pad(n.getHours()) + ":" + pad(n.getMinutes());
}
async function cieGuardarSalida(i) {
  const o = cieOlv[i], f = o && FI.find(x => x.id === o.id), e = document.getElementById("cie-sal-" + i), id = f && f.id;
  if (!f || !e) return;
  if (f.salida) { pintar(); return; }
  const m = /^(\d{1,2}):(\d{2})$/.exec(e.value || "");
  if (!m) { notificar("Elegí la hora de salida"); e.focus(); return; }
  const t = new Date(f.entrada); t.setHours(+m[1], +m[2], 0, 0);
  if (t.getTime() <= f.entrada) t.setDate(t.getDate() + 1);   // menor que la entrada: es del día siguiente
  const salida = t.getTime();
  if (salida > Date.now() + 60000) { notificar("Esa hora todavía no pasó"); return; }
  if (salida - f.entrada > 16 * 3600000) { notificar("Da más de 16 horas. Revisá la hora."); return; }
  cieSoltar();
  try {
    await D.guardar("fichajes", id, { salida, salidaPor: quien, corregido: { por: quien, ts: Date.now() } });
    notificar("Salida de " + cieNom(f.persona) + " a las " + hora(salida));
    pintar();
  } catch (err) { fallo(err); }
}

/* ---------- cerrar, reabrir y volver a cerrar ---------- */
async function cieCerrarDia() {
  const d = dia, ci = cieCierre(d), est = cieEstado(ci);
  const c = $("#cie-contado"), nota = $("#cie-nota");
  if (cieCerrando) return;
  if (ci && est === "cerrado") { notificar("Este día ya está cerrado"); return; }
  if (ci && !esDueno()) { notificar("Solo el dueño puede volver a cerrarlo"); return; }
  if (d < HOY() && !esDueno()) { notificar("Un día que ya pasó lo cierra el dueño"); return; }
  if (cieOlvidados(d).length) { notificar("Primero completá las salidas que faltan"); return; }
  if (!c || c.value.trim() === "") { notificar("Contá la caja y escribí cuánto hay"); if (c) c.focus(); return; }
  if (!Number.isFinite(aNumero(c.value)) || aNumero(c.value) < 0) { notificar("Revisá lo que contaste"); c.focus(); return; }
  if (!cieListo(d)) { notificar("Esperá: todavía se están trayendo los datos del día"); return; }
  cieCerrando = true;
  try {
    // Las tarifas no se esperan: el cierre guarda horas, no sueldos.
    const r = cieCalcular(d), ahora = Date.now(), contado = cent(c.value), dif = contado - r.esperado;
    const hist = (ci && ci.historial || []).concat([{ accion: ci ? "cerrado de nuevo" : "cerrado", por: quien, ts: ahora }]);
    cieSoltar();
    await D.guardar("cierres", "c_" + d, { dia: d, ts: ahora, por: quien, esperado: r.esperado, contado, dif,
      nota: (nota ? nota.value.trim() : "").slice(0, 200), resumen: r, estado: "cerrado", historial: hist });
    notificar(dif === 0 ? "Día cerrado: cuadra." : "Día cerrado: " + cieDifTxt(dif).toLowerCase() + ".");
    pintar();   // si quien cierra sigue de turno, la pantalla del día cerrado le ofrece "Marcar mi salida"
  } catch (e) { fallo(e); }
  cieCerrando = false;
}
async function cieReabrir(id) {
  if (!esDueno()) return;
  const ci = C.find(x => x.id === id); if (!ci) return;
  const motivo = prompt(id.startsWith("s_") ? "¿Por qué reabrís la semana?" : "¿Por qué reabrís el día? Queda anotado.", "");
  if (motivo === null) return;
  if (!motivo.trim()) { notificar("Escribí el motivo para reabrir"); return; }
  try {
    await D.guardar("cierres", id, { estado: "reabierto",
      historial: (ci.historial || [{ accion: "cerrado", por: ci.por || "", ts: ci.ts }]).concat([{ accion: "reabierto", por: quien, ts: Date.now(), motivo: motivo.trim().slice(0, 200) }]) });
    notificar(id.startsWith("s_") ? "Semana reabierta" : "Día reabierto: contá y cerralo de nuevo");
    pintar();
  } catch (e) { fallo(e); }
}

/* ---------- pantalla: la semana (solo dueño) ---------- */
function cieVistaSemana() {
  if (!D) return "";
  if (!esDueno()) return `<h2>Cierre semanal</h2><p class="vacio">Solo el dueño ve el cierre de la semana.</p>`;
  const hoy = HOY();
  if (!cieLunes) cieLunes = lunesDe(correrDia(hoy, -7));
  const l = cieLunes, fin = cieFin(l), actual = lunesDe(hoy);
  let h = `<h2>Cierre de la semana</h2><div class="cie">${cieTabs("cierresem")}
    <div class="cie-dia"><button onclick="cieMoverSemana(-7)" aria-label="Semana anterior">‹</button>
    <b>${esc(cieSemTxt(l))}</b>
    <button onclick="cieMoverSemana(7)" aria-label="Semana siguiente"${l >= actual ? " disabled" : ""}>›</button></div>`;
  cieEntrando();
  const sd0 = cieSemanaDoc(l), yaCerrada = sd0 && cieEstado(sd0) === "cerrado" && sd0.resumen && sd0.anterior;
  if (!yaCerrada && cieSemFaltan(l).length) {
    const desde = correrDia(l, -7);
    if ((cieHayTab() && cieSemError && !cieSemCarga) || (!cieHayTab() && cieFallo(desde))) return h + cieErrorHtml("No se pudo traer esa semana.", desde) + `</div>`;
    cieCargarSemana(l).then(() => pintar(), () => pintar());
    return h + `<p class="vacio">Trayendo la semana…</p></div>`;
  }
  ciePedirTarifas();
  const sd = cieSemanaDoc(l), est = cieEstado(sd);
  let r, ant, guardado = false;
  if (sd && est === "cerrado" && sd.resumen) { r = sd.resumen; ant = sd.anterior || cieTotales(cieCalcularSemana(correrDia(l, -7))); guardado = true; }
  else { r = cieCalcularSemana(l); ant = cieTotales(cieCalcularSemana(correrDia(l, -7))); }
  const cmp = cieCompara(cieTotales(r), ant);
  if (guardado) h += `<div class="hero"><span class="lab">Semana cerrada</span>
      <div class="big tnum">${$$(r.ventas)}</div>
      <span class="sub">vendido · cerrada el ${lindo(diaDe(sd.ts))} a las ${hora(sd.ts)}${sd.por ? " por " + esc(cieNom(sd.por)) : ""}</span></div>`;
  else h += `<div class="hero"><span class="lab">${fin >= hoy ? "Semana en curso" : "Semana sin cerrar"}</span>
      <div class="big tnum">${$$(r.ventas)}</div><span class="sub">vendido en ${r.dias.length} día${r.dias.length === 1 ? "" : "s"}</span></div>`;
  if (est === "reabierto") { const x = (sd.historial || []).filter(y => y.accion === "reabierto").slice(-1)[0];
    if (x) h += `<p class="aviso"><span>Reabierta el ${lindo(diaDe(x.ts))}${x.motivo ? ": " + esc(x.motivo) : ""}.</span></p>`; }
  h += `<section class="cie-sec"><h2>Contra la semana anterior (${esc(cieSemTxt(correrDia(l, -7)))})</h2>
    ${cieSinAnterior(ant) ? `<p class="vacio">Sin datos de la semana anterior.</p>` : `<ul class="list">${cmp.map(x => `<li><div class="ls"><b>${esc(x.t)}</b><small>antes ${esc(x.antes)}</small></div>
      <div class="r"><b class="tnum">${esc(x.ahora)}</b><small>${esc(x.txt)}</small></div></li>`).join("")}</ul>`}</section>`;
  h += cieSeccionesHtml(cieSecciones(r, { semana: true, dueno: true, guardado }));
  h += `<section class="cie-sec"><h2>Día por día</h2><div class="scroll cie-semtab"><table>
    <tr><th>Día</th><th class="n">Ventas</th><th class="n c-ef">Efectivo</th><th class="n c-tr">Transf.</th><th class="n">Caja</th></tr>
    ${r.dias.map(f => `<tr class="tocable" onclick="elegirDia('${f.dia}');ir('cerrar')"><td>${cieDiaC(f.dia)}</td><td class="n tnum">${$$(f.ventas)}</td>
      <td class="n tnum c-ef">${$$(f.efectivo)}</td><td class="n tnum c-tr">${$$(f.transferencia)}</td>
      <td class="n">${f.dif !== null ? esc(cieDifTxt(f.dif)) : esc(f.estado)}</td></tr>`).join("")}
  </table></div></section>`;
  if (guardado && sd.historial) h += cieHistorialHtml(sd.historial);
  h += `<div class="cie-acciones"><button class="btn ghost" onclick="cieImprimirSemana('${l}')">Imprimir o guardar PDF</button>`;
  if (guardado) h += `<button class="btn ghost" onclick="cieReabrir('s_${l}')">Reabrir la semana</button>`;
  else if (fin < hoy) h += `<button class="btn" onclick="cieCerrarSemana('${l}')">${sd ? "Volver a cerrar la semana" : "Cerrar la semana"}</button>`;
  h += `</div>`;
  if (!guardado && fin >= hoy) h += `<p class="hint">La semana se cierra cuando termina el domingo.</p>`;
  if (!guardado && r.diasSinCerrar.length && fin < hoy) h += `<p class="hint">Conviene cerrar antes los días que faltan: ${esc(r.diasSinCerrar.map(lindo).join(", "))}.</p>`;
  return h + `</div>`;
}
function cieMoverSemana(n) {
  const l = correrDia(cieLunes || lunesDe(HOY()), n);
  if (l > lunesDe(HOY())) return;
  cieLunes = l; cieSemError = 0; pintar();
}
async function cieCerrarSemana(l) {
  if (!esDueno() || cieCerrando) return;
  if (cieFin(l) >= HOY()) { notificar("La semana todavía no terminó"); return; }
  const sd = cieSemanaDoc(l);
  if (sd && cieEstado(sd) === "cerrado") { notificar("Esta semana ya está cerrada"); return; }
  cieCerrando = true;
  try {
    await cieCargarSemana(l);
    if (cieSemFaltan(l).length) { notificar("Todavía no se pudo traer la semana. Revisá la conexión."); cieCerrando = false; return; }
    const r = cieCalcularSemana(l), ant = cieTotales(cieCalcularSemana(correrDia(l, -7))), ahora = Date.now();
    const hist = (sd && sd.historial || []).concat([{ accion: sd ? "cerrado de nuevo" : "cerrado", por: quien, ts: ahora }]);
    await D.guardar("cierres", "s_" + l, { tipo: "semana", dia: l, desde: l, hasta: cieFin(l), ts: ahora, por: quien,
      dif: r.difTotal, resumen: r, anterior: ant, estado: "cerrado", historial: hist });
    notificar("Semana cerrada"); pintar();
  } catch (e) { fallo(e); }
  cieCerrando = false;
}

/* ---------- pantalla: historial ---------- */
function cieListaHist() {
  const desde = cieHistDesde || correrDia(HOY(), -30), hasta = cieHistHasta || HOY();
  return C.filter(x => {
    const id = String(x.id || "");
    const esS = id.startsWith("s_"), esC = id.startsWith("c_") || (cieEsCierreDia(x) && !id.startsWith("t_") && x.dia);
    if (!esS && !esC) return false;
    if (cieHistTipo === "dias" && esS) return false;
    if (cieHistTipo === "semanas" && !esS) return false;
    const a = x.dia || "", b = esS ? cieFin(a) : a;
    return b >= desde && a <= hasta;
  }).sort((a, b) => (b.dia || "").localeCompare(a.dia || "") || (String(b.id).startsWith("s_") ? 1 : -1));
}
function cieVistaHist() {
  if (!D) return "";
  const desde = cieHistDesde || correrDia(HOY(), -30), hasta = cieHistHasta || HOY();
  const l = cieListaHist();
  const tipos = [["todos", "Todos"], ["dias", "Días"], ["semanas", "Semanas"]];
  return `<h2>Historial de cierres</h2><div class="cie">${cieTabs("cierreshist")}
  <div class="cie-fechas">
    <label class="et">Desde<input type="date" value="${desde}" max="${HOY()}" onchange="cieHistFecha('d',this)"></label>
    <label class="et">Hasta<input type="date" value="${hasta}" max="${HOY()}" onchange="cieHistFecha('h',this)"></label>
  </div>
  <div class="seg espacio-s">${tipos.map(([k, t]) => `<button class="chip${cieHistTipo === k ? " on" : ""}" onclick="cieHistTipo='${k}';pintar()">${t}</button>`).join("")}</div>
  ${l.length ? `<ul class="list cie-hist">${l.map(x => {
    const esS = String(x.id).startsWith("s_"), est = cieEstado(x);
    const dif = typeof x.dif === "number" ? x.dif : null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(x.dia || "")) return "";
    const ir2 = esS ? `cieLunes='${x.dia}';ir('cierresem')` : `elegirDia('${x.dia}');ir('cerrar')`;
    return `<li class="tocable" role="button" tabindex="0" onclick="${ir2}" onkeydown="if(event.key==='Enter'){${ir2}}">
      <div class="ls"><b>${esS ? "Semana " + esc(cieSemTxtA(x.dia)) : esc(cieFechaA(x.dia))}${est !== "cerrado" ? `<span class="estado pendiente">${est === "reabierto" ? "Reabierto" : esc(est)}</span>` : ""}</b>
      <small>${x.por ? "cerró " + esc(cieNom(x.por)) + " · " : ""}${x.ts ? lindo(diaDe(x.ts)) + " " + hora(x.ts) : ""}${esS && x.resumen ? " · vendido " + $$(x.resumen.ventas) : x.resumen ? " · vendido " + $$(x.resumen.ventas) : ""}</small></div>
      <b class="tnum r ${dif !== null ? cieDifClase(dif) : ""}">${dif !== null ? esc(cieDifTxt(dif)) : "—"}</b></li>`; }).join("")}</ul>`
    : `<p class="vacio">No hay cierres entre esas fechas.</p>`}
  <div class="cie-acciones">
    <button class="btn ghost" onclick="cieBajarCsv(this)"${l.length ? "" : " disabled"}>Descargar planilla (CSV)</button>
    <button class="btn ghost" onclick="cieImprimirHist()"${l.length ? "" : " disabled"}>Imprimir o guardar PDF</button>
  </div>
  <p class="hint">La planilla se abre en Excel. Es control interno: no reemplaza a tu contador.</p></div>`;
}
function cieHistFecha(cual, el) {
  const v = el.value; el.blur();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return;
  if (cual === "d") cieHistDesde = v; else cieHistHasta = v;
  if ((cieHistDesde || "") > (cieHistHasta || HOY())) { const t = cieHistDesde; cieHistDesde = cieHistHasta || HOY(); cieHistHasta = t; }
  pintar();
}

/* ---------- planilla CSV ---------- */
function cieCsv(lista) {
  const filas = [["Tipo", "Desde", "Hasta", "Estado", "Cerró", "Fecha y hora del cierre", "Ventas", "Efectivo", "Transferencia", "Otros medios",
    "Pagos a proveedores", "Otros gastos", "Retiros", "Debería haber", "Contado", "Diferencia", "Caja", "Nota"]];
  lista.forEach(x => {
    const esS = String(x.id).startsWith("s_"), r = x.resumen || {};
    const dif = typeof x.dif === "number" ? x.dif : null;
    filas.push([esS ? "Semana" : "Día", cieDMA(x.dia), cieDMA(esS ? cieFin(x.dia) : x.dia), cieEstado(x), cieNom(x.por),
      x.ts ? cieDMA(diaDe(x.ts)) + " " + hora(x.ts) : "",
      x.resumen ? cieNum(r.ventas) : "", x.resumen ? cieNum(r.efectivo) : "", x.resumen ? cieNum(r.transferencia) : "", x.resumen ? cieNum(r.otrosMedios) : "",
      x.resumen ? cieNum(r.proveedores) : "", x.resumen ? cieNum(r.otrosGastos) : "", x.resumen ? cieNum(r.retiros) : "",
      esS ? "" : cieNum(x.esperado), esS ? "" : cieNum(x.contado), dif !== null ? cieNum(dif) : "",
      dif === null ? "" : dif === 0 ? "Cuadra" : dif > 0 ? "Sobra" : "Falta", x.nota || ""]);
  });
  return "﻿" + filas.map(f => f.map(c => { const s = String(c ?? ""); return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(";")).join("\r\n");
}
async function cieBajarCsv(b) {
  const desde = cieHistDesde || correrDia(HOY(), -30), hasta = cieHistHasta || HOY();
  const nombre = "frigo-cierres-" + desde + "-al-" + hasta + ".csv", texto = cieCsv(cieListaHist());
  try {
    if (window.claude && window.claude.use) {
      const bajada = await window.claude.use("downloads");
      if (bajada) { await bajada.save({ filename: nombre, data: texto }); b.textContent = "Planilla guardada"; return; }
    }
    const url = URL.createObjectURL(new Blob([texto], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    b.textContent = "Planilla descargada";
  } catch (e) { b.textContent = "No se pudo descargar"; }
}

/* ---------- imprimir / guardar PDF (con estilos de impresión propios) ---------- */
function cieImprimir(titulo, sub, cuerpo) {
  let p = document.getElementById("cie-print");
  if (!p) { p = document.createElement("div"); p.id = "cie-print"; document.body.appendChild(p); }
  p.innerHTML = `<h1>FRIGO · ${esc(titulo)}</h1><p class="sub">${esc(sub)}</p>${cuerpo}
    <p class="pie">Control interno de la heladería. No reemplaza a tu contador. Impreso el ${cieDMA(diaDe(Date.now()))} a las ${hora(Date.now())}.</p>`;
  document.documentElement.classList.add("cie-imp");
  const fin = () => { document.documentElement.classList.remove("cie-imp"); window.removeEventListener("afterprint", fin); };
  window.addEventListener("afterprint", fin);
  try { window.print(); } catch (e) { fin(); }
}
function cieImprimirDia(d) {
  const ci = cieCierre(d), r = cieDelDia(d), est = cieEstado(ci);
  cieImprimir("Cierre del " + cieFechaA(d),
    ci && est === "cerrado" ? "Cerrado a las " + hora(ci.ts) + (ci.por ? " por " + cieNom(ci.por) : "") + (ci.nota ? " · Nota: " + ci.nota : "") : "Todavía sin cerrar",
    cieSeccionesPrint(cieSecciones(r, { dueno: esDueno(), guardado: !!r.guardado, imprimir: true })));
}
function cieImprimirSemana(l) {
  const sd = cieSemanaDoc(l), g = sd && cieEstado(sd) === "cerrado" && sd.resumen;
  const r = g ? sd.resumen : cieCalcularSemana(l), ant = g && sd.anterior ? sd.anterior : cieTotales(cieCalcularSemana(correrDia(l, -7)));
  const cmp = cieCompara(cieTotales(r), ant);
  cieImprimir("Semana " + cieSemTxtA(l), g ? "Cerrada el " + cieDMA(diaDe(sd.ts)) + " a las " + hora(sd.ts) + (sd.por ? " por " + cieNom(sd.por) : "") : "Sin cerrar",
    `<h2>Contra la semana anterior</h2>` + (cieSinAnterior(ant) ? `<p>Sin datos de la semana anterior.</p>` : `<table><tr><th></th><th class="n">Esta semana</th><th class="n">Anterior</th><th class="n">Cambio</th></tr>
      ${cmp.map(x => `<tr><td>${esc(x.t)}</td><td class="n">${esc(x.ahora)}</td><td class="n">${esc(x.antes)}</td><td class="n">${esc(x.txt)}</td></tr>`).join("")}</table>`)
    + cieSeccionesPrint(cieSecciones(r, { semana: true, dueno: esDueno(), guardado: !!g }))
    + `<h2>Día por día</h2><table><tr><th>Día</th><th class="n">Ventas</th><th class="n">Efectivo</th><th class="n">Transferencia</th><th class="n">Caja</th></tr>
      ${r.dias.map(f => `<tr><td>${cieFechaA(f.dia)}</td><td class="n">${$$(f.ventas)}</td><td class="n">${$$(f.efectivo)}</td><td class="n">${$$(f.transferencia)}</td>
        <td class="n">${f.dif !== null ? esc(cieDifTxt(f.dif)) : esc(f.estado)}</td></tr>`).join("")}</table>`);
}
function cieImprimirHist() {
  const desde = cieHistDesde || correrDia(HOY(), -30), hasta = cieHistHasta || HOY(), l = cieListaHist();
  cieImprimir("Historial de cierres", "Del " + cieDMA(desde) + " al " + cieDMA(hasta),
    `<table><tr><th>Cierre</th><th>Cerró</th><th>Estado</th><th class="n">Ventas</th><th class="n">Debería haber</th><th class="n">Contado</th><th class="n">Caja</th></tr>
    ${l.map(x => { const esS = String(x.id).startsWith("s_"), dif = typeof x.dif === "number" ? x.dif : null;
      return `<tr><td>${esS ? "Semana " + esc(cieSemTxtA(x.dia)) : esc(cieFechaA(x.dia))}</td><td>${esc(cieNom(x.por))}${x.ts ? " · " + hora(x.ts) : ""}</td><td>${esc(cieEstado(x))}</td>
        <td class="n">${x.resumen ? $$(x.resumen.ventas) : "—"}</td><td class="n">${esS ? "—" : $$(x.esperado)}</td><td class="n">${esS ? "—" : $$(x.contado)}</td>
        <td class="n">${dif !== null ? esc(cieDifTxt(dif)) : "—"}</td></tr>`; }).join("")}</table>`);
}

window.FRIGO_MOD.push({
  nombre: "cierre",
  cols: { privado: { escuchar: false } },
  vistas: { cerrar: cieVistaDia, cierresem: cieVistaSemana, cierreshist: cieVistaHist },
  padre: { cierresem: "mas", cierreshist: "mas" },
  mas: () => [
    ["cierreshist", "Historial de cierres", "Días y semanas cerrados · planilla e imprimir", puedeVender()],
    ["cierresem", "Cierre semanal", "Lunes a domingo, contra la semana anterior", esDueno()],
  ],
});
