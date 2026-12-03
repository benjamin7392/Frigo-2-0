# FRIGO 5.0: informe para leer al despertar

**Estado:** lista y probada en la rama `mejoras-frigo`. **No está publicada:** en el local sigue andando la 4.7, sin cambios.
Para publicar hacen falta 2 pasos tuyos (ver "Cómo publicar"). Para volver atrás, 1 paso.

## Qué quedó listo

| Pedido | Estado |
| --- | --- |
| 1. Web completa: celular, tablet (barra lateral de íconos) y compu (menú lateral fijo, columnas) | Hecho |
| Aviso de transferencias: "Esperando confirmación", suena y avisa en los otros dispositivos, "Ya llegó" guarda quién y a qué hora | Hecho |
| Investigación de Mercado Pago y avisos con la app cerrada | Hecho: `docs/INVESTIGACION.md` |
| 2. Tablero: hoy, ayer, semana, mes y rango propio, comparados con el período anterior; sabores, productos por grupo, por hora (14 a 02), por día de semana, medios de pago, faltantes, horas por persona, proveedores y gastos; CSV y PDF | Hecho (el fiado todavía no existe en la app: dice "todavía no se anota") |
| 3. Proveedores: lista, compras, pagos, lo que les debés, historial y totales por semana y mes | Hecho |
| 4. Cierre del día y semanal, con reabrir dejando constancia, historial, CSV y PDF | Hecho |
| 5. Paleta tenue en un solo lugar, inicio simple, menú con pocas secciones | Hecho |
| 6. Turno con una tarjeta por persona ("Llegó Cami" / "Se fue Cami"), horas que cruzan medianoche, salida olvidada se completa en el cierre, pantalla de horas con tarifas opcionales | Hecho. Los usuarios y claves siguen (ver "Decisiones para vos") |
| 7. Stock e inventario Hay / Poco / No hay, insumos, buscador, mensaje para WhatsApp, "Ya llegó" | Hecho. Los insumos propuestos (cucharitas, bolsas, etc.) aparecen para que los apruebes o descartes |
| 8. Ganancia, margen y resultado ocultos, con interruptor apagado (Más › Ajustes) | Hecho |
| Baño de chocolate gratis | Hecho (solo cambia ese producto; ningún otro precio) |
| Horario de apertura y cierre en Ajustes (14 a 02) | Hecho |

Capturas de antes y después: página "FRIGO 5.0 antes y después" (en tus artifacts).

## Auditoría (resumen)

Revisaron agentes independientes que no construyeron nada, en dos rondas:

- **Funcional y seguridad.** 4 fallas graves encontradas y corregidas. La más seria venía de antes de la 5.0: un pedido con un código armado a propósito podía ejecutar código en la app del local. Ahora está bloqueado en la app y en las reglas.
- **Números.** 277 comparaciones recalculadas a mano contra tablero, cierre, horas y proveedores. Las 4 diferencias se corrigieron (la semana se comparaba con días equivocados; los resúmenes viejos no se actualizaban).
- **Datos existentes.** Lo cargado en la 4.7 sigue igual al pasar a la 5.0, y la copia de seguridad se restaura documento por documento. Ahora incluye proveedores, stock y tarifas.
- **Mala señal.** Sin señal no se pierde ninguna venta, marca de turno ni cambio de stock. El tablero ya no guarda días en $0 cuando no hay conexión.
- **Diseño.** Director de arte en 5 tamaños. En la segunda ronda, casi todas las pantallas sacan 4 o 5 sobre 5, el contraste pasa la norma de accesibilidad y no hay botones de menos de 48 px.
- **Ganancia.** No aparece en ninguna pantalla ni exportación con el interruptor apagado.
- **Gratis.** No se usa nada pago. Se estima que la app gasta menos de la mitad del cupo gratis diario.
- **Pruebas automáticas.** Todas pasan: venta, carga, turno, stock (98), proveedores (50), tablero (45), cierre (60) y correcciones (48).

### Lo que queda pendiente (leve)

- La comparación de "Hoy" contra "Ayer" mientras el día está a medias puede decir "baja" a la tarde temprano, porque compara contra el día completo de ayer.
- Una venta cargada sin señal que sube días más tarde puede dejar desactualizado el resumen de ese día en el tablero (no la venta ni el cierre). Caso raro.
- El tablero en celular es largo. Está pensado para la compu.
- Dos personas no se pueden verificar de verdad en tiempo real sin la nube real: se revisó por código. Probalo el primer día (paso 4 de abajo).

## Decisiones para vos

1. **Sacar usuarios y claves.** No lo hice: sin usuarios, cualquiera con el link podría leer sueldos, proveedores y cierres. Hoy los celulares ya quedan con la sesión abierta y en el día a día nadie escribe claves. La propuesta para cuando quieras:
   - **Código del local:** una cuenta única "local" en Firebase. Su clave es el código, y se pone una sola vez por dispositivo (celulares y tablet). Desde ahí se vende, se marca el turno por persona y se marca stock.
   - **Código del dueño:** tu cuenta actual. En la tablet, "Entrar como dueño" con tu código abre tablero, horas, proveedores y cierres, y vuelve sola al modo local a los 10 minutos.
   - Las reglas de la nube siguen protegiendo todo igual. Se borran los usuarios de Guegui y Cami.
   - Decime "sí a los códigos" y lo armo.
2. **Mercado Pago:** que avise solo no se puede gratis, porque necesita un servidor, y en Firebase eso es el plan pago con tarjeta. Queda el "Ya llegó" con aviso en los otros dispositivos.
3. **Avisos con la app cerrada:** mismo motivo. Hoy avisa con la app abierta. La tablet del mostrador conviene dejarla con la app abierta.
4. **Insumos propuestos:** aprobalos o descartalos en Stock (cucharitas, bolsas, tapas de potes, rollos de ticket, conos americanos, guantes, bolsas de residuos y baño de chocolate como insumo).
5. **Tarifas por día y por hora:** cargalas en Más › Horas del equipo › Tarifas si querés ver cuánto corresponde pagar.
6. **Un dato del menú:** figura "Dulce leche granizado". ¿Es "Dulce de leche granizado"?
7. **Promos en Stock:** aparecen también como ítems (por ejemplo "5 palitos de agua"). Si no sirven, se borran con "Editar" y no vuelven.

## Cómo probar en el mostrador (después de publicar)

1. En la tablet o un celular: Turno › tocá "Llegó Cami". Desde otro celular tocá "Se fue Cami". Fijate que los dos lo muestren al instante.
2. Vendé algo por transferencia en un celular: en el otro tiene que sonar y aparecer "Esperando confirmación". Tocá "Ya llegó".
3. Stock: marcá un sabor en "No hay" y otro en "Poco". Tocá "Armar mensaje de lo que falta" › "Mandar por WhatsApp".
4. En la compu, abrí el link de la app: tiene que verse con menú lateral. Mirá Tablero › Esta semana.
5. Al cerrar la noche: Cierre del día › contá la caja › "Cerrar el día".

## Cómo publicar (cuando lo apruebes)

1. **Respaldo:** en la app actual, con tu usuario: Más › Datos y respaldo › Copia (JSON). Guardá el archivo.
2. **Reglas nuevas:** en https://console.firebase.google.com/project/frigo-27072/firestore/rules borrá todo, pegá el contenido de `firestore.rules` de la rama `mejoras-frigo` y tocá **Publicar**. Funcionan también con la 4.7, así que podés pegarlas antes.
3. **Publicar la app:** decime "publicá la 5.0" y paso la rama a `main`. También lo podés hacer vos en GitHub: Pull requests › New › base `main` ← `mejoras-frigo` › Merge.
4. Los celulares se actualizan solos al abrir la app (a veces hace falta abrirla dos veces). Abrí la app con tu usuario una vez: así se crean los ítems de stock nuevos y el baño de chocolate pasa a gratis.

## Cómo volver atrás

- **App:** decime "volvé a la 4.7" (vuelvo `main` a la etiqueta `respaldo-antes-mejoras`). Los datos nuevos no molestan a la 4.7. Lo cargado en la 5.0 (ventas, gastos, turnos) se sigue viendo.
- **Reglas:** no hace falta tocarlas, porque las nuevas sirven para la 4.7.
- **Ojo:** un dispositivo usado sin nube (modo local) que pasa a la 5.0 no puede volver a la 4.7 sin la copia. En el local usan la nube, así que no los afecta.

## Límites gratis

Firestore gratis da 50.000 lecturas y 20.000 escrituras por día. FRIGO usaría unas 15.000 a 20.000 lecturas y 500 a 700 escrituras con 150 ventas diarias. La primera vez que abrís el tablero de un mes largo lee las ventas de esos días una sola vez y después guarda resúmenes. Si algún día se pasara del cupo, no cobra nada: la nube se pausa hasta el día siguiente. Detalle en `docs/INVESTIGACION.md`.

Archivos de trabajo: `PROGRESO.md` (qué se hizo), `DECISIONES.md` (15 decisiones con motivo), `ARQUITECTURA.md` (cómo está armada).
