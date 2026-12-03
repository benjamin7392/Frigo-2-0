# Decisiones tomadas sin el dueño

| # | Duda | Opciones | Elección | Motivo |
| --- | --- | --- | --- | --- |
| 1 | ¿Sacar usuarios y contraseñas ya? | a) Sacarlos ahora · b) Dejar el ingreso como está y armar la pantalla de turno por persona encima · c) Sacarlos con códigos | b | Sin usuarios, las reglas de Firebase tendrían que dejar leer todo a cualquiera con el link (sueldos, proveedores, cierres). Los códigos de acceso los tiene que aprobar el dueño. Los celulares ya quedan con la sesión abierta, así que en el día a día nadie escribe claves. La propuesta de códigos queda escrita en INFORME.md. |
| 2 | Baño de chocolate gratis | a) Subir la versión del menú · b) Arreglo puntual de un producto | b | Subir la versión del menú recarga TODO el menú y pone el stock en 1: pisaría precios y stock reales. |
| 3 | Cómo guardar "Poco" en sabores | a) Colección nueva · b) Mismo campo `baldes` con 1 / 0,5 / 0 | b | Los celulares con la 4.x instalada siguen leyendo bien (0,5 = Hay) y la página de pedidos también. |
| 4 | Pagos a proveedores en efectivo y la caja | a) Solo en la colección de pagos · b) Pago + gasto espejo | b | La caja, el cierre y los gastos ya leen `gastos`: el espejo hace que el efectivo cuadre sin tocar esa lógica. |
| 5 | Tipografía sin señal | a) Incluir los archivos de la fuente · b) Google Fonts guardada por el service worker | b | El entorno de trabajo no tiene internet para bajar la fuente; el service worker ya la guarda y funciona sin señal desde la segunda apertura. Si no carga, se usa la del sistema. |
| 6 | Corte del día | a) Fijo a las 6 · b) Desde el horario cargado | b | Pedido del dueño. Con 14 a 02 da 06:00, igual que hoy: no cambia nada de lo ya cargado. |
