# Cuidado 39 · Descansos programados

**Descansos programados (ATC): el cliente programa el día de descanso de un ID y ese día la caseta no le deja entrar** (pedido del
usuario: «Para ATC, en el perfil de cliente, necesito poder activar un check desde administrador, obviamente, y que ese check permita
que ese cliente registre IDs para descanso. Es decir, cuando el cliente agregue un ID y programe un descanso, cuando el usuario pase su
ID en el ingreso, mande la leyenda en rojo que diga persona no puede ingresar porque tiene descanso programado. Y ese descanso
programado dura 24 horas, desde la hora 0 hasta el final del día»; `api/Descansos.php`, `descansos.html`).

**Sólo en ATC** (regla
`descansos` de `api/accesos-tarjeta.json`, true; CDU la apaga con `tarjeta.descansos` false en su archivo): en CDU Cuentas no ofrece la
casilla, el servidor responde que no hay descansos y la caseta no cambia.

**Quién:** Administración AVBA le marca a una cuenta del
cliente «Puede programar descansos» en Cuentas (sólo al cliente; si deja de serlo, se le quita); esa cuenta —y Administración— ve en
su menú y en su tablero «📅 Descansos programados».

**Cómo:** el ID (o varios, separados por coma o espacio; también uno que no está en
la base del personal: se avisa y se programa igual), el día (hoy o después) y, para varios días seguidos, «hasta» (a lo más 31: cada
día cuenta completo), con un motivo opcional; la lista dice quién lo programó y cuándo, y «Quitar» (de hoy en adelante; queda en el
historial con quién lo quitó).

**El descanso es el día de calendario completo, de las 00:00 a las 23:59** (la hora de la lectura: una
entrada a las 23:50 del día anterior pasa; a las 00:10 del día del descanso, no).

**En la caseta:** cada tableta los tiene en el equipo
(llegan con la consulta de cada minuto, sólo si cambiaron: sirven sin señal); al leer su credencial en una **ENTRADA** ese día, con los
botones o en la lectura continua (el equipo fijo: el panel de la app en rojo), la pantalla se pone en **rojo «ACCESO NEGADO · PERSONA NO
PUEDE INGRESAR PORQUE TIENE DESCANSO PROGRAMADO»** con el motivo y quién lo programó, **su entrada no se registra** y el intento queda en
las incidencias («Intentó entrar con descanso programado», una vez cada 2 min por persona: el tablero del cliente lo cuenta). Su
**SALIDA sí se registra** (por si entró antes de las 00:00). «Última credencial leída» y «Buscar persona» lo dicen (hoy en rojo; los
que siguen, «📅 Descansos programados: …»). Si un teléfono sin señal y sin la lista nueva lo deja entrar, el servidor lo registra (ya
entró) y responde `descanso`: la tableta lo avisa. Una tableta con la página de antes abierta no lo sabe: hay que cerrar y abrir la app.
Pruebas: `api_descansos_test.mjs` y `descansos_pantalla_test.js` (con `plantas.sh`).

**Lo que no se pudo probar aquí:** la app real de
ATC en una tableta (el panel rojo de la lectura continua es el mismo del veto: se probó simulado).

**Pendiente** (decidir con el
usuario): si el cliente debe poder cargar los descansos de muchas personas desde un Excel y si el administrador de la planta también
debe verlos o programarlos.

**Se llama «descanso programado»** (pedido del usuario: «No mencionar que es descanso semanal, es
solo descanso programado»): las pantallas, los ejemplos y las pruebas no dicen «semanal».
