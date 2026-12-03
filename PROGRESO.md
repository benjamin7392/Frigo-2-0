# FRIGO 5.0 — progreso (rama `mejoras-frigo`)

Cómo retomar si se corta: `cd /home/claude/frigo-2-0 && git checkout mejoras-frigo && git log --oneline -15`,
leer este archivo, DECISIONES.md y ARQUITECTURA.md. La versión real (`main`, 4.7) no se toca.
Respaldo del código antes de empezar: etiqueta `respaldo-antes-mejoras` (= 4.7).

## Etapa 0 — base (hecha)
- [x] Rama `mejoras-frigo` + etiqueta de respaldo.
- [x] Módulos `m-*.js` con registro `FRIGO_MOD` (colecciones, vistas, filas de Más, bloque en Hoy).
- [x] Horario de apertura y cierre en Ajustes; el corte del día sale de ahí (14 a 02 → 06:00, igual que hoy).
- [x] Ventas y gastos se anotan a la persona de turno (`quienAtiende`).
- [x] Transferencias "Esperando confirmación": suena y avisa en los otros dispositivos, tarjeta en Hoy, "Ya llegó" guarda quién y a qué hora.
- [x] Ganancia, margen, costo y resultado apagados con interruptor (Más › Ajustes).
- [x] Baño de chocolate gratis (arreglo puntual de un producto; no recarga el menú).
- [x] Reglas nuevas en `firestore.rules` (aditivas). Se pegan recién al publicar.

## Etapa 1 — frentes en paralelo (puertos de prueba) — EN CURSO, 7 agentes
- [x] (a+b) Diseño: paleta tenue, sistema de diseño, web con menú lateral, tablet — `index.html` (solo `<style>` y el armado de nav) — 8301
- [x] (c) Entrada, salida y horas — `m-turno.js` — 8302 (43/43 pruebas)
- [x] (d) Stock, inventario y mensaje — `m-stock.js` — 8303 (73/73 pruebas)
- [x] (g) Proveedores — `m-proveedores.js` — 8304 (50/50 pruebas)
- [x] (f) Tablero y estadísticas — `m-tablero.js` — 8305 (45/45 pruebas)
- [x] (e) Investigación Mercado Pago, avisos con la app cerrada y límites gratis — `docs/INVESTIGACION.md`
- [x] (h) Ganancia apagada — núcleo

## Etapa 2
- [x] Cierre diario y semanal — `m-cierre.js` — 8306 (58/58 pruebas) (adelantado: corre en paralelo, usa las funciones de los otros frentes si existen)

## Integración (hecha): todas las pruebas de los frentes pasan juntas (venta, turno 43, stock 73, proveedores 50, tablero 45, cierre 58, carga)

## Etapa 3
- [x] Auditorías independientes (funcional, números, datos, diseño, mala señal, gratis, seguridad, ganancia) + director de arte
- [x] Informe final `INFORME.md`

## Cambios pendientes en el núcleo (se aplican cuando termine el frente de diseño, que edita index.html)
- [x] anular(t,id): si es gasto espejo (pagoProv) llamar prvBorrarPago (pedido de proveedores).
- [x] vHoy: sacar tarjetaFichaje() y poner deMods("hoy") antes de tarjetaViaje (pedido de turno).
- [x] fichar(): por: quien; salir(): salidaPor: quien.
- [x] Menú: "turno" como pestaña; sacar padre turno->mas; ocultar fila "personal" para el dueño (la reemplaza Horas).
- [ ] vPersonal suma horas de turnos abiertos hasta ahora: no mostrarla al dueño (usa Horas).
- [x] vHoy: sacar la línea urgente "Sin stock: …" (la reemplaza el bloque de stock).
- [x] avisarSinStock: ir a stkIrFalta() si existe.
- [ ] Sacar vCompras/textoCompra/sugerencias/cambiarCompra sin uso (opcional).
- [x] anular() e importar(): tabOlvidarDia(dia) para días viejos (resumen desactualizado).
- [x] destino ventas: venta nueva de un día viejo (subida tarde sin señal) → tabOlvidarDia.
- [x] cierreDe(): ignorar reabiertos y cierres semanales s_ (pedido de cierre).
- [x] reglas fichajes: personal puede guardar `corregido` al completar una salida olvidada.

## Segunda ronda (correcciones de auditoría)
- [x] Stock y turno corregidos (stock 98/98, turno todo OK).
- [x] Núcleo: pocoStock y marcarStock tienen que usar el campo `poco` (pendiente, se aplica cuando termine el corrector del núcleo).

## Segunda auditoría: hecha. Fallas corregidas; pendientes leves en INFORME.md. Lista para aprobar.
