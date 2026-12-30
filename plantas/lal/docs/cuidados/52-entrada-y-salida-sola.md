# Cuidado 52 · La misma tableta registra la entrada y la salida

> **Desde el 24/12/2026** el resultado ya no trae botones, no se toman fotografías y la pausa del mismo QR es de 10 segundos, no de 5 minutos: [cuidado
> 59](59-resultado-sin-tocar.md). Cómo decide si es entrada o salida sigue igual; lo de los botones, abajo, vale sólo con `resultadoSimple` en `false`.

**TMZ: la misma tableta registra la entrada y la salida** (pedido del usuario, 22/12/2026: «Necesito que en TMZ la misma tablet funcione para
entradas y salidas, ya que va a haber menos personal. Si alguien ya checó entrada, se debe marcar como salida la próxima vez que escanee, y así
en la misma hacemos la doble gestión»; `accesos.html` —`ultimaAuto`, `tipoAuto`, `recienteAuto`, `corregirAuto`, `procesarContinuo` con tipo
`auto`—, `js/lector-qr.js` —`acciones` de `mostrar` y el evento `accion`—).

**Sólo en TMZ** (regla `tarjeta.entradaSalidaAuto` de
`api/plantas/tmz.json`, `Planta::entradaSalidaAuto`; la página sólo acepta las reglas de la lista de `mezclarReglas`): en ATC y CDU nada cambia.
**Cómo se usa:** en la caseta, «Lectura continua» → **«ENTRADA Y SALIDA»** (o «Cómo registra este equipo» → «ENTRADA Y SALIDA»: es el mismo modo,
el `A` de `ca_accesos_modo_equipo`; `MODO_FIJO` `auto`): la cámara se queda abierta, la tableta lo recuerda (aunque se reinicie o entre otra
cuenta) y quitarlo pide la contraseña del guardia.

**Cómo decide:** lo último de esa persona en las últimas 16 h (la regla de «¿tiene entrada?» y
del cuadre) —con internet, lo que contesta el servidor en ese momento; sin él, la copia del equipo; siempre más lo que este equipo no ha
enviado—: si es una ENTRADA, ahora es su **SALIDA** (azul, con la hora a la que entró y cuánto estuvo; también el turno de noche que sale después
de las 06:30); si es una salida, no hay nada o su entrada es de hace más de 16 h (olvidó pasar su credencial al salir), es su **ENTRADA**, con
TODAS las revisiones de siempre (veto, acceso denegado, documentos, ruta crítica, morado, la foto de la primera vez): a quien se le niega nunca se
le marca salida; a quien está adentro, su salida sí se le registra aunque ya no pueda entrar.

**Quien olvidó marcar su salida de ayer en la tarde, hoy entra** (LAL, 30/12/2026; `cerradaPorReinicio`). Quien volvió de comer a las 15:10 y no pasó su QR al irse, al llegar a las 06:50 del día siguiente (menos de 16 h)
obtenía «SALIDA REGISTRADA»: pasaba sin que se revisaran sus documentos y no aparecía en planta en todo el día. Una entrada hecha de **06:30 a 17:00** ya no cuenta como abierta si pasó el reinicio de las 06:30. La de las 17:00 en adelante
sí: es de la noche, que sale después de esa hora. Queda un caso: el mismo olvido, si llega **antes** de las 06:30, todavía le sale como salida; que vuelva a pasar su QR y queda su entrada.

**La credencial vista dos veces no lo saca:** a quien
se registró hace menos de `entradaSalidaMin` (5) minutos —en ésta o en otra tableta— o que acaba de decir «Sigo ADENTRO» no se le registra lo contrario solo: amarillo «ENTRADA YA
REGISTRADA» con el botón «Registrar mi SALIDA» (o al revés).

**Corregir con un toque** (el resultado dura 5 s, `SEG_AUTO`; la siguiente credencial
lo reemplaza): en una ENTRADA, «Voy de SALIDA»; en una SALIDA, «Voy ENTRANDO» (salió antes sin pasar su credencial) o «Sigo ADENTRO» (se quita la
salida); el registro equivocado se borra (`deshacerUno`, también si justo se estaba enviando: `DESHECHOS`) y, si no se puede (sin internet y ya
enviado), queda y el nuevo va después: el orden sigue bien; «Voy ENTRANDO» de quien no puede entrar sale en rojo y su salida se queda. Lo que se
borra de la lista deja de contar para decidir (`olvidarMov`).

**La tableta también es la del guardia:** a diferencia de «Siempre ENTRADA/SALIDA»
(`fijoSolo`), están todos los botones (incidencias, credenciales temporales, permisos, buscar y validar…) y la cámara vuelve sola al minuto **sólo
si nadie la usa** (`equipoEnUso`: sin una ventana abierta, sin escribir ni tocarla). Lo que registra va con el **turno del reloj** (el servidor
recibe `modo_equipo` A: los dos tipos y sin el turno del guardia). Las credenciales temporales (VIS-…) siguen con sus botones. Prueba:
`entrada_salida_auto_pantalla_test.js` (con `tests/referencia/plantas.sh`).

**Lo que no se pudo probar aquí:** la cámara real de
la tableta.

**Pendiente** (decidir con el usuario): si quien pasa de 16 h dentro (dobla turno) debe salir solo —hoy toca «Voy de SALIDA»— y si las
credenciales temporales también deben salir solas con esta lectura.
