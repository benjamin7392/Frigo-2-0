// Copia la página de pedidos al sitio de clientes (frigo-pedidos.github.io), sin datos del equipo.
// Uso: node publicar-pedidos.js /ruta/a/frigo-pedidos.github.io
const fs = require("fs"), path = require("path"), vm = require("vm");
const dest = process.argv[2]; if (!dest) { console.error("Falta la carpeta del sitio"); process.exit(1); }
const ctx = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(__dirname, "config.js"), "utf8"), ctx);
const F = ctx.window.FRIGO, solo = {};
for (const k of ["firebase", "whatsapp", "direccion", "descuentoApp", "puntos"]) if (F[k] !== undefined) solo[k] = F[k];
fs.writeFileSync(path.join(dest, "config.js"),
  "// Generado desde Frigo-2-0 (publicar-pedidos.js). No editar acá.\nwindow.FRIGO = " + JSON.stringify(solo, null, 2) + ";\n");
let html = fs.readFileSync(path.join(__dirname, "pedir.html"), "utf8").replace(/<script>\n  \/\/ Los pedidos ahora[\s\S]*?<\/script>\n/, "");
if (!html.includes('rel="icon"')) html = html.replace("</title>", '</title>\n<link rel="icon" href="logo-frigo.png">');
fs.writeFileSync(path.join(dest, "index.html"), html);
fs.copyFileSync(path.join(__dirname, "logo.png"), path.join(dest, "logo.png"));
fs.copyFileSync(path.join(__dirname, "logo-frigo.png"), path.join(dest, "logo-frigo.png"));
fs.writeFileSync(path.join(dest, ".nojekyll"), "");
console.log("Listo:", fs.readdirSync(dest).filter(f => f !== ".git").join(", "));
