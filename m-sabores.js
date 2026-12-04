/* m-sabores.js — Sabores de hoy: se marcan los que hay, se arma una imagen con la marca de Frigo
   (de la A a la Z) y se manda por WhatsApp. Usa los mismos datos que Stock (colección sabores). */

// Sabores con su estado, siempre de la A a la Z.
function sabLista() {
  const base = typeof stkSabores === "function"
    ? stkSabores()
    : MENU.map((n, i) => ({ id: "s" + i, i, nombre: n, estado: sinStock(i) ? "no" : "hay" }));
  return base.filter(x => x.nombre).sort((a, b) => a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base" }));
}
const sabHay = () => sabLista().filter(x => x.estado !== "no");

// Un toque: si hay, pasa a "no hay"; si no hay, vuelve a "hay".
function sabTocar(i) {
  const x = sabLista().find(s => s.i === i); if (!x) return;
  const nuevo = x.estado === "no" ? "hay" : "no";
  if (typeof stkMarcar === "function") stkMarcar("s" + i, nuevo);
  else marcarStock(i, nuevo === "hay");
}

// Número de Frigo para mostrar: 5493814164185 → 381 416-4185.
function sabNumero() {
  const d = String((window.FRIGO && window.FRIGO.whatsapp) || "").replace(/\D/g, "").slice(-10);
  return d.length === 10 ? d.slice(0, 3) + " " + d.slice(3, 6) + "-" + d.slice(6) : "";
}
const SAB_DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const SAB_MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
function sabFecha() {
  const [a, m, d] = HOY().split("-").map(Number), f = new Date(a, m - 1, d);
  return SAB_DIAS[f.getDay()] + " " + d + " de " + SAB_MESES[m - 1];
}

function sabTexto() {
  const n = sabNumero();
  return "Sabores de hoy en Frigo (" + sabFecha() + "):\n" + sabHay().map(x => "• " + x.nombre).join("\n")
    + (n ? "\n\nPedí por WhatsApp al " + n : "") + "\nSomos originales, somos Frigo";
}

/* ---------- la imagen (1080 × 1350, formato de Instagram y WhatsApp) ---------- */
let sabLogo = null, sabCache = { firma: "", url: "", blob: null };
function sabCargarLogo() {
  if (sabLogo) return sabLogo;
  sabLogo = new Promise(ok => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => ok(null); im.src = "logo.png"; });
  return sabLogo;
}
async function sabDibujar() {
  const lista = sabHay().map(x => x.nombre);
  const firma = HOY() + "|" + lista.join("|");
  if (sabCache.firma === firma && sabCache.blob) return sabCache;
  try { await Promise.all([document.fonts.load("700 72px Poppins"), document.fonts.load("600 40px Poppins")]); } catch (e) {}
  const logo = await sabCargarLogo();
  const W = 1080, H = 1350, c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d");
  const MARINO = "#002e5a", ROSA = "#f99ccf", CELESTE = "#8bd6f2", BLANCO = "#ffffff";
  const F = (peso, px) => `${peso} ${px}px Poppins, "Segoe UI", Roboto, Arial, sans-serif`;
  g.fillStyle = MARINO; g.fillRect(0, 0, W, H);
  // Arriba: logo y título.
  let y = 70;
  if (logo) { const lw = 300, lh = Math.round(lw * logo.height / logo.width); g.drawImage(logo, (W - lw) / 2, y, lw, lh); y += lh + 40; }
  else { g.fillStyle = BLANCO; g.font = F(700, 90); g.textAlign = "center"; g.fillText("Frigo", W / 2, y + 90); y += 130; }
  g.textAlign = "center"; g.fillStyle = BLANCO; g.font = F(700, 74); g.fillText("Sabores de hoy", W / 2, y + 60);
  g.fillStyle = CELESTE; g.font = F(500, 36); g.fillText(sabFecha(), W / 2, y + 112);
  // La lista, en dos columnas, de la A a la Z (de arriba hacia abajo en cada columna).
  const top = y + 175, bottom = H - 175, filas = Math.max(1, Math.ceil(lista.length / 2));
  const alto = Math.min(56, (bottom - top) / filas), letra = Math.max(22, Math.round(alto * 0.66));
  const col = [110, 575], ancho = 400;
  g.textAlign = "left"; g.font = F(600, letra);
  if (!lista.length) { g.textAlign = "center"; g.fillStyle = BLANCO; g.font = F(600, 40); g.fillText("Hoy no hay sabores cargados", W / 2, top + 80); }
  lista.forEach((nom, k) => {
    const cc = k < filas ? 0 : 1, fila = k < filas ? k : k - filas;
    const cy = top + fila * alto + alto / 2;
    g.fillStyle = ROSA; g.beginPath(); g.arc(col[cc], cy, Math.max(6, letra * 0.22), 0, Math.PI * 2); g.fill();
    g.fillStyle = BLANCO;
    let t = nom; while (g.measureText(t).width > ancho && t.length > 3) t = t.slice(0, -2) + "…";
    g.textBaseline = "middle"; g.fillText(t, col[cc] + letra * 0.7, cy);
  });
  g.textBaseline = "alphabetic";
  // Abajo: lema y WhatsApp.
  g.textAlign = "center";
  g.fillStyle = ROSA; g.font = F(700, 40); g.fillText("Somos originales, somos Frigo", W / 2, H - 100);
  const n = sabNumero();
  if (n) { g.fillStyle = BLANCO; g.font = F(500, 32); g.fillText("Pedí por WhatsApp al " + n, W / 2, H - 50); }
  const blob = await new Promise(ok => c.toBlob(ok, "image/png"));
  if (sabCache.url) URL.revokeObjectURL(sabCache.url);
  sabCache = { firma, blob, url: URL.createObjectURL(blob) };
  return sabCache;
}
// Pone la vista previa en pantalla (después de pintar).
function sabPrevia() {
  sabDibujar().then(r => { const im = document.getElementById("sabImg"); if (im && im.src !== r.url) im.src = r.url; }).catch(() => {});
}

function sabDescargar(r) {
  const a = document.createElement("a"); a.href = r.url; a.download = "sabores-frigo-" + HOY() + ".png";
  document.body.appendChild(a); a.click(); a.remove();
}
// En el celular abre "Compartir": se elige WhatsApp y el chat. En la compu la baja y abre WhatsApp.
async function sabEnviar() {
  let r; try { r = await sabDibujar(); } catch (e) { notificar("No se pudo armar la imagen"); return; }
  const archivo = new File([r.blob], "sabores-frigo.png", { type: "image/png" });
  if (navigator.canShare && navigator.canShare({ files: [archivo] })) {
    try { await navigator.share({ files: [archivo], text: "Sabores de hoy en Frigo" }); return; }
    catch (e) { if (e && e.name === "AbortError") return; }
  }
  sabDescargar(r);
  notificar("Imagen descargada. Adjuntala en el chat de WhatsApp.");
  window.open("https://web.whatsapp.com/", "_blank", "noopener");
}
async function sabBajar() { try { sabDescargar(await sabDibujar()); notificar("Imagen descargada"); } catch (e) { notificar("No se pudo armar la imagen"); } }
function sabTextoWsp() { window.open("https://wa.me/?text=" + encodeURIComponent(sabTexto()), "_blank", "noopener"); }
async function sabCopiar() {
  try { await navigator.clipboard.writeText(sabTexto()); notificar("Lista copiada"); }
  catch (e) { notificar("No se pudo copiar"); }
}

/* ---------- agregar sabores nuevos (solo el dueño, como el resto del menú) ---------- */
const sabExiste = n => MENU.some(m => m && m.toLowerCase() === n.toLowerCase());
function sabAgregar() {
  const el = document.getElementById("sabNuevo"); if (!el) return;
  const n = el.value.trim().replace(/\s+/g, " ").slice(0, 40);
  if (n.length < 2) { notificar("Escribí el nombre del sabor"); el.focus(); return; }
  if (sabExiste(n)) { notificar(n + " ya está en la lista"); return; }
  const i = MENU.length;
  MENU.push(n);
  D.guardar("sabores", "s" + i, { nombre: n, baldes: 1, poco: false, ord: i, activo: true, extra: true });
  notificar(n + " agregado. Ya aparece en Stock, en Vender y en la página de pedidos.");
  pintar();
}
function sabRenombrar(i) {
  if (i < MENU_BASE || !MENU[i]) return;
  const n = (prompt("Nuevo nombre para " + MENU[i], MENU[i]) || "").trim().replace(/\s+/g, " ").slice(0, 40);
  if (n.length < 2 || n === MENU[i]) return;
  if (sabExiste(n)) { notificar(n + " ya está en la lista"); return; }
  MENU[i] = n;
  D.guardar("sabores", "s" + i, { nombre: n });
  notificar("Listo: ahora se llama " + n);
  pintar();
}

function sabVista() {
  const lista = sabLista(), hay = lista.filter(x => x.estado !== "no").length;
  setTimeout(sabPrevia, 0);
  return `<div class="tit-accion"><h2>Sabores de hoy</h2></div>
  <p class="hint sin-arriba">Tocá un sabor para sacarlo o volver a ponerlo. La imagen se arma sola, de la A a la Z. Hay <b>${hay}</b> de ${lista.length}.</p>
  <div class="sab-grid">
    <section class="sab-lista" aria-label="Sabores">
      <div class="sab-chips">${lista.map(x => {
        const no = x.estado === "no";
        return `<button class="chip sab-chip${no ? " no" : " on"}" aria-pressed="${!no}" onclick="sabTocar(${x.i})">${no ? "" : "✓ "}${esc(x.nombre)}${no ? ` <small>no hay</small>` : ""}</button>`;
      }).join("")}</div>
    </section>
    <section class="sab-img" aria-label="Imagen para mandar">
      <img id="sabImg" alt="Imagen con los sabores de hoy" width="1080" height="1350">
      <button class="btn" onclick="sabEnviar()">Enviar imagen por WhatsApp</button>
      <div class="dos">
        <button class="btn ghost" onclick="sabBajar()">Descargar imagen</button>
        <button class="btn ghost" onclick="sabTextoWsp()">Mandar en texto</button>
      </div>
      <p class="hint">En el celular se abre "Compartir": elegí WhatsApp y el chat del cliente. En la compu, la imagen se descarga para adjuntarla.</p>
    </section>
    ${esDueno() ? `<section class="card sab-nuevo" aria-label="Agregar un sabor">
      <h3>Agregar un sabor</h3>
      <div class="sab-fila"><input id="sabNuevo" maxlength="40" placeholder="Ej: Maracuyá" autocomplete="off"
        onkeydown="if(event.key==='Enter')sabAgregar()"><button class="btn" onclick="sabAgregar()">Agregar</button></div>
      ${MENU.slice(MENU_BASE).some(Boolean) ? `<p class="hint">Agregados por vos (tocá para cambiar el nombre):</p>
      <div class="sab-chips">${MENU.map((n, i) => [n, i]).slice(MENU_BASE).filter(x => x[0]).sort((a, b) => a[0].localeCompare(b[0], "es", { sensitivity: "base" }))
        .map(([n, i]) => `<button class="chip" onclick="sabRenombrar(${i})">${esc(n)} ✎</button>`).join("")}</div>` : ""}
    </section>` : ""}
  </div>`;
}

(function () {
  const css = document.createElement("style"); css.id = "sab-css";
  css.textContent = `
  .sab-grid{display:grid;gap:var(--s5,20px)}
  @media (min-width:900px){.sab-grid{grid-template-columns:minmax(0,1fr) minmax(280px,380px);align-items:start}.sab-img{position:sticky;top:16px}}
  .sab-chips{display:flex;flex-wrap:wrap;gap:8px}
  .sab-chip.on{background:var(--ok-bg);color:var(--ok-t);border-color:var(--ok)}
  .sab-chip.no{text-decoration:line-through;color:var(--mute);background:transparent}
  .sab-chip.no small{text-decoration:none;display:inline-block;margin-left:4px;color:var(--bad-t)}
  .sab-img{display:grid;gap:10px}
  .sab-img img{width:100%;height:auto;max-width:420px;border-radius:12px;box-shadow:var(--sombra);background:#002e5a;justify-self:center}
  .sab-img .dos .btn{margin-top:0}
  .sab-nuevo h3{margin:0 0 10px;font-size:var(--t-m,17px)}
  .sab-fila{display:flex;gap:8px}
  .sab-fila input{flex:1;min-width:0}
  .sab-fila .btn{width:auto;margin:0;flex:none}
  @media (min-width:900px){.sab-nuevo{grid-column:1}}`;
  document.head.appendChild(css);
})();

window.FRIGO_MOD.push({
  nombre: "sabores",
  vistas: { sabores: sabVista },
});
