# Cuidado 15 · Asistencia automática: lo que registra la caseta es la asistencia

> **En TMZ** el personal de AVBA de la nómina es el de «Personal por empresa», con su mismo QR: ver el [cuidado 60](60-nomina-un-solo-qr.md). Sus lecturas cuentan desde siempre, no desde el lunes.

**Asistencia automática: lo que registra la caseta es la asistencia de quien tiene su credencial ligada** (pedido del
cliente: no pasar lista a mano; `Asistencia.php`).

**La liga** (`asis_credenciales`: `clave` = ID de la credencial sin
ceros, `colaborador_id`, `desde`, `hasta`, `vigente` 1 | NULL —llave única `clave`+`vigente`: una credencial es de un solo
colaborador a la vez—, `nombre_base`/`empresa_base` —cómo se llamaba en la base al ligarla—, `origen` igual | elegida |
forzada | base | auto | nueva —la credencial que el sistema le dio en CDU: `credencialesNuevas`, cuidado 18—, quién y cuándo, y `corte`/`corte_por`; la tabla nace completa: el hosting no deja ALTER). El Excel de altas no trae el ID de la
credencial: se busca por **nombre** en la base del cliente (`personal`).

**Sólo lo seguro se liga solo** (pedido del usuario:
«valida y filtra todos esos ID para que funcione como asistencia»; `ligarSeguras`): al consultar la asistencia (`ASIS_INICIO`,
`ASIS_LISTA`, `ASIS_SEMANA` y su Excel, `ASIS_COLABORADORES`, `ASIS_CREDENCIALES`; también quien pasa lista) y sólo si cambió la
base del cliente, los colaboradores o las ligas (`firmaLigas`, guardada en `ca_ajustes.asis_liga_auto`; lleva la versión de las reglas,
`REGLAS_LIGAS`: al publicar reglas nuevas la firma de antes ya no coincide y corren aunque nada más haya cambiado —en producción el
personal de AVBA nunca se agregó porque la asistencia se había consultado antes de publicar `traerDeLaBase` y nada cambió después—;
subirla cada vez que cambien), la credencial `seguro` de
cada colaborador se liga con `origen` «auto», usuario «automatica» y `desde` el inicio de la semana de su alta; sólo si la
empresa de la mayoría se conoce y es la suya, a quien **nunca** ha tenido una liga y con una credencial que **nunca** se ha ligado a
nadie: lo que quien administra ligó, quitó o anuló no se vuelve a tocar. Lo demás, `ASIS_CREDENCIALES` (`credencialesRevisar`,
`propuestas`) lo propone y quien administra confirma (`ASIS_CREDENCIALES_GUARDAR`, o el número en la ficha); la pantalla dice
cuántas «se ligaron solas». Con el Excel de altas y la base reales (sólo en local): de 58 colaboradores, las 47 seguras se ligan
solas en la primera consulta (~50 ms; las siguientes, sin cambios, ~8 ms).
**El personal de AVBA sale SOLO de la base del cliente, sin Excel** (en CDU ya no: con la regla `ids.propios` se da de alta en Colaboradores con su QR propio y `traerDeLaBase` no agrega a nadie, cuidado 31) (pedido del usuario: «el archivo no me funcionó… tengo la
información arriba, pero no me está haciendo el filtrado… Todo este control es únicamente de AVBA. Vamos a separarlo de lo
general»; `traerDeLaBase`, desde `ligarSeguras`, con la misma firma): cada persona de la base con empresa de AVBA
(`esEmpresaPropia`, la regla del perfil AVBA) es colaborador de la planta del personal (`plantaDelPersonal`:
`PLANTA_DEL_PERSONAL` «ATC III Y IV», que se crea si no hay ninguna planta; su id queda en `ca_ajustes.asis_planta_base`, así
cambiarle el nombre no crea otra; con varias plantas y ninguna de ésas, no se adivina: la pantalla lo dice —`aviso_planta` en
`ASIS_TURNOS` y `ASIS_COLABORADORES`, «ponle ese nombre a la suya»— y se reintenta en cada consulta: la firma no se guarda, ni si no se
pudo tomar el candado o hubo un error, `reintentarBase`), con su puesto (el cargo de la base) y su
credencial ligada desde el lunes de la semana (origen «auto», usuario «automatica»: «Contar desde antes…» la mueve).

**Una sola vez
por credencial** (tabla `asis_desde_base`: clave → colaborador; nace completa): a quien se da de baja, se le cambia el nombre o se le
quita la credencial no se le vuelve a agregar, ni a una credencial que ya se ligó alguna vez. No se agrega a quien ya es colaborador
con un nombre igual o parecido (`mismoNombre`: el del Excel o uno agregado a mano; su credencial se liga como siempre). Dos
credenciales de AVBA con el mismo nombre: un solo colaborador sin ligar (se elige en «Ligar credenciales»). Dos consultas a la vez no
agregan dos veces (`GET_LOCK`).

**El Excel de altas encima** reconoce a quien se agregó solo (todavía sin número) también con el
nombre escrito distinto (`esLaMisma`, si es el único que se parece: «ROSA E. GALVAN» / «ROSA ELENA GALVAN», PENA / PEÑA): le pone su número,
nombre y puesto sin duplicarlo, y su credencial sigue contando. Con la base real (sólo en local): 62 personas de AVBA → 60
colaboradores en «ATC III Y IV» (0.6 s la primera vez, ~14 ms después), 58 ligados solos y 2 nombres con dos credenciales por
elegir; el Excel de altas encima reconoce a los 50 de su hoja y sólo agrega los 8 de CDU. Prueba: `api_asistencia_base_test.mjs`.
`seguro`: una sola credencial con el **mismo nombre** (`nombreIgual`: las mismas palabras en el mismo orden, con los
apellidos antes o después —`claveDeRotacion`—; «JUAN PEREZ LOPEZ» no es «JUAN LOPEZ PEREZ»), de la empresa de la mayoría y
sin otro colaborador que se llame igual: se liga sola (o, si no se pudo, viene marcada). `elegir`: dos credenciales con ese nombre (se sugiere la de la
empresa de la mayoría o, de la misma empresa, la única que se ha usado en la caseta en 60 días —`diasDeUso`—; si las dos
entran los mismos días son dos personas: `una_sola`, sólo se marca una), un nombre parecido (`mismoNombre`; a lo más
`MAX_PARECIDOS` 5), otra empresa, o dos colaboradores que se llaman igual. `sin`: nadie con ese nombre. `sePuedeLigar`:
nombre igual → se liga; parecido → se confirma viendo los dos nombres (`CREDENCIAL_DUDA` con su `clave` y
`puede_forzar`; queda `elegida`); distinto o fuera de la base → sólo Administración AVBA con `forzar` (`forzada`). En
la ficha **cada credencial se confirma por separado** (`forzar_credencial`: la lista de IDs ya confirmados) y la
pregunta que enseña un nombre de la base sólo se hace con el **nombre ya guardado** del colaborador (cambiar el nombre y
agregar una credencial dudosa a la vez: «guarda primero el nombre»; un colaborador nuevo se agrega sin ligarla y la
pantalla abre su ficha con el número puesto: `credencial_pendiente`).

**A NOMINA, de la base del cliente sólo se le
enseña a quien se llama como sus colaboradores** (ID, nombre, empresa y si se ha usado; nunca fechas ni horas, ni de
quién es una credencial con otro nombre, ni —de un nombre corto que se parece a más de 5— uno por uno). `desde` (por
omisión el lunes de la semana; nunca futuro): lo anterior no cuenta. Las automáticas cuentan desde el lunes de la semana del
alta del colaborador; «Contar desde antes…» (`desde_auto`, `adelantarAutomaticas`) mueve ese día hacia atrás —nunca hacia adelante ni
antes de lo que esa credencial contó para otra persona— y anota en `nota` de dónde venía y quién lo pidió. A un dado de baja no se le liga nada.

**Quitar no
borra:** «ya no la usa» la cierra (`hasta` = ahora: lo que contó se queda) y «nunca fue suya» la anula (`hasta` =
`desde`); dar de baja cierra sus ligas.

**Nadie cuenta dos veces:** una credencial que ya contó para una persona empieza
a contar para la siguiente cuando DEJÓ de contar para la primera (`finDeLiga`: lo primero entre que se quitó y su corte);
lo leído mientras fue de otra, o después de que se le quitó, no entra en sus jornadas (`asistenciasDeAccesos`: el
«dueño» de cada lectura).

**La base del cliente cambia sin avisar** (`estadoDeLigas`): `fuera` (el ID ya no está: sigue
contando, se avisa), `otra` (ese ID ahora tiene un nombre que no es el de la liga ni el del colaborador: deja de contar)
y `nombre` (al colaborador le cambiaron el nombre y ya no es el de su credencial; no aplica a una liga `forzada`).
**El corte se guarda la primera vez que se ve** (`corte`, `corte_por`; lo anotan al momento `Asistencia::alCambiarBase`
—desde `Personal::guardar` e `importar`— y `colaboradorGuardar`) **y ya no se mueve**: lo que dejó de contar no vuelve a
contar porque después editen a esa persona o el cliente la quite de su base; sólo se quita si el nombre vuelve a
coincidir. Una credencial con la liga cortada (`otra`) está libre para su dueño de ahora: al ligársela, la anterior se
cierra sola. Si el cliente cambia el ID de la persona, la liga pasa sola al nuevo (`Asistencia::alCambiarId`: sólo si
seguía siendo de esa persona; una `forzada` sigue `forzada`).
**Qué cuenta** (`asistenciasDe`, una función sin base de datos; se calcula al consultar y **no se copia nada a
`asis_marcas`**: un registro borrado o un día omitido se reflejan solos): la **ENTRADA que empieza una jornada**, para su
día de calendario: sin lecturas antes, `JORNADA_H` (16) horas o más desde la última entrada que contó, o tras una salida
de hace `SALIO_Y_VOLVIO_H` (3) horas o más. El personal trabaja turnos de 12 h de día (entra ~05:40) o de noche (~17:40):
así la noche cuenta el día en que empieza y no gana el siguiente por reentrar de madrugada o porque su salida se leyó en
el carril de entrada, y quien llega antes de las 06:30 a su turno de día sí cuenta ese día. Una **SALIDA sin entrada**
cuenta si es de `SALIDA_SOLA_DESDE` (12:00) en adelante («sin entrada registrada»). Una por día (la primera). No cuentan:
las lecturas `OTRO_NOMBRE` (cuidado 13), la salida que da Administración, ni una hora no creíble frente a `recibido`
(más de 15 min adelantada o de 7 días atrasada). Cada día se calcula siempre con las lecturas de su semana y de la
anterior (`porSemanas`): la lista de un día, la semana y el Excel dicen lo mismo. La planta es la que tenía a esa hora.
**Con lo marcado a mano** (`ultimasMarcas`): gana lo marcado si quien marcó **tenía a la vista** el registro de la
caseta; si no (el registro llegó después —la caseta sin señal, o llegó tarde—, o se marcó sin señal con una lista
vieja), cuenta el registro. Se compara `recibido` (la hora en que el registro LLEGÓ al servidor, no el reloj del
teléfono de la caseta) con `visto`: la hora del servidor de la lista que el teléfono tenía al marcar (`ASIS_LISTA`
responde `ahora`, fuera de la `firma`; viaja con cada marca —también en `js/pendientes.js`— y se guarda en la tabla
`asis_marcas_vio`, aparte porque a `asis_marcas` no se le pueden agregar columnas; una página anterior no lo manda y
vale la hora de la marca). Una falta a mano con registro de la caseta el mismo día lleva `aviso` (lista, semana y hoja
«Revisar» del Excel): nunca se resuelve en silencio. Sin señal, o con la lista de hace más de 3 minutos, la pantalla
no afirma «todavía no pasa su credencial» («no se sabe»), y una lista prestada de otro día no dice nada de la caseta.
**Turno de noche y medianoche:** quien entró ayer por la tarde y sigue en ese turno sale en la lista de «hoy» como
«entró ayer a las 17:40: ese turno ya contó ayer» (`entro_ayer`), y si aun así se le marca «Asistió» se avisa para que
no cuente doble.

**A nadie se le pone falta sola:** un
día pasado sin nada de quien tenía credencial (`diasConCredencial`, con el historial de sus ligas) es «sin entrada»
(`sin_entrada`, «SE»), aparte de «sin marcar». Si no se puede leer el control de accesos, `accesos` es false, la pantalla
y el Excel lo dicen (sólo se ven las marcas a mano) y nadie queda «sin entrada». Lo que la regla no ve y se corrige a mano: quien dobla turno sin salir cuenta un
solo día salvo que su salida sea de tarde; una visita corta en su descanso cuenta como asistencia. Medido en local con el
Excel de altas y la base reales (sólo en la carpeta de trabajo, nunca en el repositorio): de 58 colaboradores, 47 listos
para ligar, 5 para elegir a mano y 6 que no están en la base de credenciales (los de la otra planta: siguen con pase de
lista); en un día real, 32 de 50 con asistencia por la caseta. Pruebas: `php/asistencia_jornadas.php` (la regla),
`api_asistencia_accesos_test.mjs` y `asistencia_accesos_pantalla_test.js`.

**Pendiente** (decidir con el cliente): si «sin
entrada» pasa a falta al cerrar la semana, las horas trabajadas, y una columna con el ID de la credencial en el Excel de
altas.
