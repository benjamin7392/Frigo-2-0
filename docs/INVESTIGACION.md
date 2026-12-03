# FRIGO 2.0 — Investigación técnica: Mercado Pago, avisos y límites gratis

*Diciembre de 2026. Fuentes oficiales al final; cada dato lleva su número [n].*

## Resumen en 5 líneas
1. **Mercado Pago:** que la app se entere sola de un cobro exige un servidor con dirección web pública que reciba el aviso. Firebase solo da eso con el plan Blaze, que pide tarjeta. Con lo gratis no sale: **seguí con el botón "Ya llegó".**
2. **Comisiones:** cobrar con QR cuesta desde 0,8% + IVA y el link de pago desde 1,49% (cobrando a 35 días) hasta 6,29% (al instante). Ninguno de los dos es gratis, así que **se descartan** como forma de "enterarse".
3. **Avisos con la app cerrada:** el celu los puede recibir (Android y, desde iOS 16.4, iPhone si la app está instalada en la pantalla de inicio). El problema es que alguien tiene que mandarlos, y eso necesita un servidor. Lo gratis sin tarjeta sirve, pero agrega piezas y riesgos.
4. **Firestore gratis:** te da 50.000 lecturas, 20.000 escrituras y 20.000 borrados por día, más 1 GiB guardado. FRIGO usaría unas **15.000 a 20.000 lecturas y unas 600 escrituras por día**, así que entra con margen de sobra.
5. **GitHub Pages:** el sitio puede pesar hasta 1 GB y tiene 100 GB de tráfico por mes. Prohíbe usarlo como tienda o negocio online. Una herramienta interna que no vende por internet tiene bajo riesgo.

---

## 1) Mercado Pago: ¿la app se puede enterar sola de un cobro?

**Cómo funcionan los avisos de MP (webhooks).** MP manda el aviso a **una dirección web tuya** (HTTPS en producción). Tu servidor tiene que contestar "200 OK" en menos de 22 segundos; si no contesta, MP reintenta cada 15 minutos [1][2]. Hay avisos de pagos, órdenes, QR, reclamos, etc. [1]. **Una página de GitHub Pages no puede recibir nada**: solo muestra archivos. Para recibir el aviso hace falta un servidor.
- **Firebase Cloud Functions** sería el servidor natural, pero **exige el plan Blaze** (pago por uso, con tarjeta) [3][4]. Spark no lo incluye [4][5]. → **Descartado.**
- **Cloudflare Workers gratis** podría recibir el aviso (100.000 pedidos por día) [6]. La doc de precios no dice si pide tarjeta. Igual complica: es otra cuenta, hay que guardar ahí la clave secreta de MP y desde ahí escribir en Firestore.

**Comisiones por cobrar** (+IVA, pueden variar por impuestos provinciales):

| Herramienta | Comisión oficial | ¿Avisa a una app? |
|---|---|---|
| QR, dinero en cuenta (MP u otras billeteras) | 0,8% al instante [7] | Sí, con webhook (necesita servidor) |
| QR, débito | 1,35% al instante / 0,85% a 2 días [7] | Ídem |
| QR, crédito | 5,99% al instante / 4,19% a 10 días [7] | Ídem |
| Link de pago / Checkout | 6,29% al instante … 1,49% a 35 días [8] | Ídem |
| Transferencia común al alias/CVU | La página de QR no la menciona como cobro con costo [7] | **No confirmado** (ver abajo) |

**Cuenta personal vs. de negocio.** No encontré en la doc oficial de MP Argentina una página clara que explique las diferencias para recibir avisos por API, así que no lo afirmo. Lo que sí está documentado es que las integraciones se hacen con una "aplicación" creada en *Tus integraciones* con credenciales de producción [9].

**Transferencias al alias/CVU.** La doc de avisos de pagos dice que el aviso llega "cada vez que se cree un pago o se modifique su estado", pero **no nombra las transferencias** [2]. El reporte de "dinero en cuenta" sí trae movimientos cobrados por transferencia (*bank_transfer*, con nombre y documento de quien paga) [10]. O sea: **puede que se puedan consultar**, pero la doc no garantiza un aviso en vivo por cada transferencia. La referencia de "búsqueda de pagos" (*payments search*) **no la pude abrir** (error del sitio) [11].

**El riesgo de dar el token.** El *Access Token* de producción es una "clave privada" que permite operar de verdad. MP pide que "nunca" quede del lado público [9]. **No existe una versión de solo lectura** documentada [9]. Si lo metés en la PWA, cualquiera que abra el código lo ve y puede operar con tu cuenta. Solo sería seguro dentro de un servidor, y volvemos al problema del servidor.

**Conclusión 1:**
- **Se puede:** seguir con el botón manual "Ya llegó". Cuesta $0 y no tiene riesgo.
- **Se puede, pero complica:** un Cloudflare Worker gratis que reciba avisos de QR con comisión y los escriba en Firestore. Implica otra cuenta, guardar claves y mantenimiento.
- **No se puede gratis:** Cloud Functions (Blaze), poner el token dentro de la app, o tener aviso confirmado de transferencias comunes.
- **Recomendación:** quedarse con "Ya llegó". Como mejora gratis, que el botón quede a un toque y muestre el monto esperado.

---

## 2) Avisos con la app cerrada (push)

| Dispositivo | ¿Recibe push de una PWA? |
|---|---|
| Android con Chrome | Sí: es la Web Push estándar (Push API + Service Worker). La página de MDN **no la pude abrir** (no se respondió el permiso a tiempo) [12] |
| iPhone/iPad | **Sí desde iOS/iPadOS 16.4, solo si la app se agregó a la pantalla de inicio.** El permiso se pide con un toque del usuario. No hace falta cuenta de desarrollador de Apple [13] |
| Compu | Sí, con el navegador abierto |

**¿Quién manda el aviso?** Firebase Cloud Messaging es **gratis** [5]. Pero para mandar hay que autorizarse con una **cuenta de servicio o una credencial privada**, pensada para "tu servidor o entorno de confianza" [14]. Ponerla dentro de la PWA la expone. → **Sin servidor no se puede hacer bien.**

Alternativas gratis:
- **Cloudflare Workers (plan gratis):** 100.000 pedidos/día [6]. Podría mandar los avisos guardando la credencial ahí. No pude confirmar si pide tarjeta, así que habría que verificarlo al crear la cuenta.
- **ntfy.sh:** no pide crear temas ni cuenta, pero los "nombres de tema son públicos": quien adivine el nombre lee o manda avisos [15]. Usa su propia app, no la de FRIGO. **Sirve solo para avisos sin datos sensibles.**
- **OneSignal Free:** $0/mes y hasta 10.000 suscriptores por envío web [16]. La página no dice si pide tarjeta. Igual necesita una clave secreta para enviar, que tampoco puede ir en la PWA.

**Conclusión 2:** el celu puede recibir avisos gratis. Lo que falta es un "cartero" gratis y seguro. Lo más limpio es un Cloudflare Worker gratis, si no pide tarjeta. Hoy, sin agregar nada, **lo realista es que los avisos sean en vivo con la app abierta** (eso ya funciona con Firestore). En iPhone, además, siempre hay que instalar la app en la pantalla de inicio.

---

## 3) Límites del plan gratis

**Firestore (Spark)** [17][5]: 50.000 lecturas, 20.000 escrituras y 20.000 borrados **por día**, 1 GiB guardado y 10 GiB de transferencia por mes. Se reinicia "cerca de la medianoche del Pacífico" (≈ 4 a 5 de la mañana en Argentina). **Si te pasás no te cobran: se corta** el servicio hasta que se reinicia el límite o hasta pasar a Blaze, y Spark no pide datos de pago [4].

**Cómo cuenta las lecturas un "escuchador en vivo"** [17]:
- Al conectarse lee los documentos que devuelve la consulta (lo normal de toda consulta; como mínimo cobra 1 lectura).
- Después cobra **1 lectura por cada documento que se agrega o cambia** en el resultado.
- Los documentos borrados no cobran lectura.
- **Si se desconecta más de 30 minutos** (con modo sin conexión activado) cobra todo de nuevo, como si fuera una consulta nueva. Si el modo sin conexión está apagado, cobra todo de nuevo en cada reconexión.

**Authentication:** el email/clave y el ingreso anónimo están incluidos en Spark sin un número publicado [5]. Hay hasta 100 millones de cuentas anónimas y 100 altas por hora por IP [18]. Para 3 personas sobra.

**GitHub Pages** [19]: el sitio pesa hasta 1 GB y tiene un límite "blando" de 100 GB de tráfico por mes. **No está permitido** como hosting gratis "para manejar tu negocio online" ni para sitios cuyo fin principal sean las transacciones comerciales. Tampoco para datos sensibles como tarjetas. FRIGO no vende por la web (los datos viven en Firebase), así que el riesgo es bajo. Igual conviene no cobrar ni pedir tarjetas desde ahí.

**Estimación para FRIGO** (supuestos: 150 ventas/día, ~10 gastos/día, 3 personas × 2 fichajes, ~40 cierres, ~30 productos, 35 sabores, 60 ítems de stock):

| Concepto | Cálculo | Lecturas/día |
|---|---|---|
| Carga al abrir (ventas+gastos 3 días ≈ 480, fichajes 40 días ≈ 240, cierres/productos/sabores/stock ≈ 165) | ≈ 885 × 3 equipos × 5 aperturas | ≈ 13.300 |
| Cambios en vivo (cada venta y cada cambio de stock llega a los 3 equipos) | ~500 cambios × 3 | ≈ 1.500 |
| Tablero mensual del dueño | 30 resúmenes (o 4.500 ventas la 1ª vez) | 30 – 4.500 |
| **Total** | | **≈ 15.000 (normal) a 19.500 (peor caso)** de 50.000 |

**Escrituras:** 150 ventas + ~150 actualizaciones del resumen diario + stock + gastos + fichajes ≈ **500–700 por día** de 20.000. **Almacenamiento:** ~1 KB por venta ≈ 55 MB por año de 1 GiB. **Transferencia:** ~20.000 lecturas × ~1 KB ≈ 0,6 GB por mes de 10 GiB.

**Veredicto:** **entra con margen**: se usa ~30–40% de las lecturas y ~3% de las escrituras. Hay dos cosas para cuidar. Si un equipo se reabre muchas veces después de estar más de 30 minutos cerrado, cada apertura suma ~900 lecturas. Y el tablero debe leer los resúmenes diarios, no las 4.500 ventas cada vez.

---

## Fuentes
1. MP – Webhooks: https://www.mercadopago.com.ar/developers/es/docs/your-integrations/notifications/webhooks
2. MP – Notificaciones de pago (Checkout Pro): https://www.mercadopago.com.ar/developers/es/docs/checkout-pro/payment-notifications
3. Firebase – Cloud Functions FAQ ("requires … Blaze"): https://firebase.google.com/docs/functions/faq-and-troubleshooting
4. Firebase – Planes de precios (Spark sin pago; corte al exceder): https://firebase.google.com/docs/projects/billing/firebase-pricing-plans
5. Firebase – Precios: https://firebase.google.com/pricing
6. Cloudflare Workers – Precios: https://developers.cloudflare.com/workers/platform/pricing/
7. MP – Cobrar con QR: https://www.mercadopago.com.ar/herramientas-para-vender/cobrar-con-qr
8. MP – Link de pago: https://www.mercadopago.com.ar/herramientas-para-vender/link-de-pago
9. MP – Credenciales: https://www.mercadopago.com.ar/developers/es/docs/qr-code/resources/credentials
10. MP – Campos del reporte de dinero en cuenta: https://www.mercadopago.com.ar/developers/es/docs/checkout-api-orders/resources/reports/account-money/report-fields.md
11. MP – Búsqueda de pagos (no se pudo abrir): https://www.mercadopago.com.ar/developers/es/reference/payments/_payments_search/get
12. MDN – Push API (no se pudo abrir): https://developer.mozilla.org/en-US/docs/Web/API/Push_API
13. WebKit – Web Push en iOS/iPadOS: https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/
14. Firebase – Enviar con FCM HTTP v1: https://firebase.google.com/docs/cloud-messaging/send/v1-api
15. ntfy – Documentación: https://docs.ntfy.sh/
16. OneSignal – Precios: https://onesignal.com/pricing
17. Firestore – Facturación: https://firebase.google.com/docs/firestore/pricing
18. Firebase Auth – Límites: https://firebase.google.com/docs/auth/limits
19. GitHub Pages – Límites: https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits
