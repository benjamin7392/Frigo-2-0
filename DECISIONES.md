# Decisiones tomadas sin el dueño

| # | Duda | Opciones | Elección | Motivo |
| --- | --- | --- | --- | --- |
| 1 | ¿Sacar usuarios y contraseñas ya? | a) Sacarlos ahora · b) Dejar el ingreso como está y armar la pantalla de turno por persona encima · c) Sacarlos con códigos | b | Sin usuarios, las reglas de Firebase tendrían que dejar leer todo a cualquiera con el link (sueldos, proveedores, cierres). Los códigos de acceso los tiene que aprobar el dueño. Los celulares ya quedan con la sesión abierta, así que en el día a día nadie escribe claves. La propuesta de códigos queda escrita en INFORME.md. |
| 2 | Baño de chocolate gratis | a) Subir la versión del menú · b) Arreglo puntual de un producto | b | Subir la versión del menú recarga TODO el menú y pone el stock en 1: pisaría precios y stock reales. |
| 3 | Cómo guardar "Poco" en sabores | a) Colección nueva · b) Mismo campo `baldes` con 1 / 0,5 / 0 | b | Los celulares con la 4.x instalada siguen leyendo bien (0,5 = Hay) y la página de pedidos también. |
| 4 | Pagos a proveedores en efectivo y la caja | a) Solo en la colección de pagos · b) Pago + gasto espejo | b | La caja, el cierre y los gastos ya leen `gastos`: el espejo hace que el efectivo cuadre sin tocar esa lógica. |
| 5 | Tipografía sin señal | a) Incluir los archivos de la fuente · b) Google Fonts guardada por el service worker | b | El entorno de trabajo no tiene internet para bajar la fuente; el service worker ya la guarda y funciona sin señal desde la segunda apertura. Si no carga, se usa la del sistema. |
| 6 | Corte del día | a) Fijo a las 6 · b) Desde el horario cargado | b | Pedido del dueño. Con 14 a 02 da 06:00, igual que hoy: no cambia nada de lo ya cargado. |
| 7 | Formato de plata "$ 1.234" (con espacio) | a) Cambiarlo en toda la app · b) Dejar "$1.234" | b | También es formato argentino; cambiarlo toca cientos de textos y todas las pruebas sin ganar claridad. Fácil de cambiar después en una sola función (`$$`). |
| 8 | Aviso de transferencias de Mercado Pago automático | a) Conectar la API de MP · b) Botón "Ya llegó" con aviso en vivo | b | Recibir avisos de MP necesita un servidor (en Firebase es el plan pago con tarjeta) y el token de MP no puede ir en la app. Ver docs/INVESTIGACION.md. |
| 9 | Notificaciones con la app cerrada | a) Servidor gratis externo · b) Solo con la app abierta | b | Mandarlas necesita una credencial privada en un servidor; los servicios gratis externos no confirman que no pidan tarjeta. Queda como propuesta. |
| 10 | Pagos a proveedores a la vista de empleados | a) Gasto espejo con nombre · b) Espejo sin nombre ("Pago a proveedor") | b | La caja necesita saber que salió plata, pero el detalle de proveedores es del dueño. |
| 11 | Ids armados a propósito (falla de seguridad que venía de antes) | a) Solo escapar · b) Filtrar ids en la capa de datos + reglas | b | Un solo filtro protege todas las pantallas, y las reglas impiden crearlos desde el link público. |
| 12 | Turnos duplicados desde dos celulares | a) Id al azar · b) Id fijo por persona, día y número de turno | b | El segundo toque cae sobre el mismo turno. |
| 13 | Historial de cierres en vivo | a) 400 días en vivo (como la 4.x) · b) Menos días + traer a pedido | a | Son ~1 documento por día; con 150 ventas diarias el cupo gratis alcanza con margen (ver INVESTIGACION.md). Se puede bajar después. |
