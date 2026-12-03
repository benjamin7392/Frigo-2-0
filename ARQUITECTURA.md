# FRIGO 5.0 — arquitectura y reglas para trabajar en paralelo

FRIGO es una PWA sin build: `index.html` (núcleo, ~2400 líneas, JS clásico con `"use strict"`), `pedir.html` (clientes),
`sw.js` (service worker), `config.js` (claves públicas de Firebase y equipo), `firestore.rules` (seguridad).
Datos en Firebase Firestore, plan Spark gratis (proyecto `frigo-27072`). Publicada en GitHub Pages desde `main`.

**Rama de trabajo: `mejoras-frigo`. Nunca tocar `main`, nunca publicar, nunca escribir en la base real.**

## Módulos

Cada frente vive en su propio archivo `m-*.js`, que se carga ANTES del núcleo. Al cargar, el módulo solo define
funciones (con nombres que empiecen con su prefijo para no chocar: `stk`, `trn`, `prv`, `tab`, `cie`) y se registra:

```js
window.FRIGO_MOD.push({
  nombre: "stock",
  cols: { items: {}, faltas: { ventana: 40 } },  // colecciones nuevas; ventana = días que se escuchan en vivo (por campo "dia")
                                                   // { escuchar: false } = no se escucha, se lee con D.traer/D.uno
                                                   // { soloDueno: true } = solo la app del dueño la escucha
  destinos: { items: x => { stkItems = x; } },   // qué hacer con los datos escuchados (después el núcleo repinta)
  vistas: { faltan: stkVista },                   // pantallas; una vista con el mismo nombre que una del núcleo la REEMPLAZA
  padre: { insumos: "faltan" },                   // a dónde vuelve el botón "‹" de una pantalla interna
  mas: () => [["proveedores", "Proveedores", "Compras, pagos y saldo", esDueno()]],  // filas en la pantalla Más
  hoy: () => "<section>…</section>",              // bloque que se agrega en Hoy (debajo de los avisos)
  alEncender: () => {},                           // se llama después de conectar
});
```

Las funciones del módulo pueden usar todo lo global del núcleo **dentro de funciones** (no al cargar el archivo):

- Datos: `P` productos, `S` sabores, `V` ventas, `G` gastos, `C` cierres, `AJ` ajustes, `FI` fichajes, `FA` faltantes, `PD` pedidos, `MENU` nombres de sabores.
- Depósito `D`: `D.guardar(col, id, datos)` (merge), `D.borrar(col, id)`, `D.nuevoId()`, `D.traer(col, desde, hasta)` (por campo `dia`, `desde` incluido, `hasta` excluido), `D.uno(col, id)`, `D.modo` ("local" o "cloud").
- Fechas: `HOY()`, `correrDia(dia, n)`, `lindo(dia)`, `hora(ts)`, `diaDe(ts)`, `lunesDe(dia)`, `CORTE_HORAS` (el día del negocio cambia a esa hora; sale de Ajustes › abre/cierra), `horaNum("14:00")`.
- Plata (siempre centavos enteros): `$$(c)` muestra "$1.234", `cent("1.234,50")`, `pesos(c)`, `signo(c)`, `suma(arr, campo)`.
- Pantalla: `pintar()`, `ir(vista)`, `irHoy(vista)`, `notificar(texto, accion?, fn?)` (aviso corto con "Deshacer"), `aviso(texto)`, `esc(s)` (SIEMPRE para texto del usuario), `$(sel)`, `timbre()` (sonido).
- Personas: `quien` (usuario de este celular), `rol`, `esDueno()`, `puedeVender()`, `enNube()`, `enTurno()` (fichajes abiertos), `quienAtiende()`, `trabajado(f)`, `reloj(ms)`.
- Caja y ventas: `resumen(dia)` (ventas, gastos, retiros, v, g…), `efectivoEsperado(dia)`, `cierreDe(dia)`, `delDia(arr, dia)`, `cargarHistoria(desde)`.
- Ganancia: `verGanancia()` — APAGADO. Ningún módulo muestra ganancia, margen, costo de lo vendido ni resultado neto.

## Datos (todo aditivo: no se cambia ni se borra nada de lo que ya existe)

| Colección | Quién | Campos |
| --- | --- | --- |
| `sabores` (existe) | stock | `baldes`: 1 = Hay, 0.5 = Poco, 0 = No hay. La 4.x instalada lee >0 como "Hay": compatible. |
| `items` (nueva) | stock | `nombre, grupo` ("palitos", "tortas", "baldes", "productos", "insumos"), `lista` ("venta" o "insumo"), `estado` ("hay", "poco", "no"), `ord, por, ts` |
| `faltas` (nueva, ventana 40) | stock | registro de cada marca Poco/No hay: `item, nombre, grupo, lista, estado, dia, ts, por` |
| `fichajes` (existe) | turno | `dia, persona, correo, entrada, salida` + nuevos `por, salidaPor, corregido: { por, ts }`. `persona` es el nombre ("Benja", "Guegui", "Camila"). |
| `privado/tarifas` (nueva, solo dueño) | turno | `{ Benja: { dia, hora }, … }` en centavos |
| `proveedores` (nueva, solo dueño) | proveedores | `nombre, tel, nota, activo, ord` |
| `compras` (nueva, solo dueño) | proveedores | `prov, dia, ts, monto, nota, por` |
| `pagosprov` (nueva, solo dueño) | proveedores | `prov, dia, ts, monto, medio` ("Efectivo"/"Transferencia"), `nota, por, gasto` (id del gasto espejo) |
| `gastos` (existe) | proveedores | un pago en efectivo crea además un gasto espejo: `rubro: "Proveedores", prov, pagoProv, caja: true` (así baja la caja y entra al cierre) |
| `resumenes` (nueva, solo dueño, no se escucha) | tablero | un documento por día cerrado: totales precalculados (ver m-tablero.js) |
| `cierres` (existe) | cierre | `c_<dia>` diario (+ `resumen`, `estado`, `historial`), `s_<lunes>` semanal |

Ventas: `{ dia, ts, por, pago ("Efectivo"/"Transferencia"), turno, items: [{ n, p, c, bal, s: [sabores] }], total, costo, ok, okPor, okTs, rapida }`.
Gastos: `{ dia, ts, por, concepto, rubro, monto, caja }`. Rubros "Retiro" y "Mercadería" bajan la caja.

## Diseño

Clases que ya existen y conviene reusar (el frente de diseño las reestiliza, no las renombra):
`card, list (li > .ls > b + small), chip (.on), btn (.ghost), seg, hint, vacio, tnum, tit-accion, hero (.lab .big .sub),
urgente, aviso, details.mas > summary + .cuerpo, scroll > table, td.n, sem (s-v hay, s-a poco, s-r no hay), tocable,
fila-accion, dos, interruptor, volver, f (label), mini (input chico)`.
Botones de al menos 48 px de alto. Textos cortos con voseo. Estados con texto, no solo color.
Pantallas anchas (≥ 900 px): el frente de diseño agrega `body.ancho` con menú lateral; las vistas pueden usar
`.grilla` (tarjetas en columnas) y tablas anchas.

## Pruebas

Siempre en modo local (sin Firebase): servir la carpeta con un `config.js` falso
`window.FRIGO={firebase:{apiKey:"PEGAR_ACA"},gente:{},envios:false,gps:false};`.
Ejemplo: `/tmp/claude-0/-home-claude/f990b836-e9e2-515a-8a30-63121f8fa1e7/scratchpad/smoke.js <carpeta> <puerto>`.
En modo local `rol` es "dueño" y `enNube()` es falso. Cada frente usa su propio puerto (ver PROGRESO.md).
Playwright: `require("/opt/npm-tools/node_modules/playwright")`. Sin internet: no instalar nada.
