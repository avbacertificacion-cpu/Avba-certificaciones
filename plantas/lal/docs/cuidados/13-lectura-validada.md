# Cuidado 13 · El ID se valida con el nombre leído; el nombre que se guarda es sólo el de la base

**Lectura validada: el ID se valida con el nombre leído y el nombre es sólo el de la base** (`Personal::validarLectura`,
`ControlAccesos::validarLeido`; en el teléfono `js/lectura.js`; evidencia en `accesos_lecturas`). El proceso: 1) la
cámara lee el ID; 2) el nombre que leyó **sólo sirve para validar** ese ID contra la base; 3) el nombre que se guarda
(`accesos_registros.nombre`) es el de la base, o **vacío** si el ID no está en ella: lo leído **nunca** es el nombre de
nadie. Una credencial trae un solo ID y un solo nombre: si el nombre leído es el de otra persona, lo que se leyó mal es
el ID. Resultados (`accesos_lecturas.resultado`):
**CONFIRMADO** (el nombre leído es el de ese ID: `nombreParecido`, 85 % de las letras o su principio; compara también
«NOMBRE APELLIDOS» si la base dice «APELLIDOS, NOMBRE»);

**SOLO_ID** (no se leyó un nombre útil: vale el ID);
**CORREGIDO** (se registra a otra persona de la base y la nota del registro dice «La cámara leyó el ID X: … es el Y»).
**Lo único que cambia un ID es NÚMERO Y NOMBRE** (`motivo` `vecino`): el nombre leído no es el de ese ID —o el ID no
existe— y sí, **completo** (`nombreCompleto`: a lo más una letra distinta de cada diez; el primer renglón solo —los
nombres de pila— no vale, lo comparten muchas personas), el de **una sola** persona cuyo ID está **a un dígito** del
leído, y sólo si el nombre es **fiable** (abajo). Otros motivos: `anterior` (un ID que **no puede ser de nadie**
—`idImposible`: más alto que los de la base más `MARGEN_NUEVOS` 300— ya se corrigió por número y nombre en los últimos
`DIAS_PRECEDENTE` 30 días, siempre a la misma persona, y ahora no se leyó el nombre de alguien más: así su entrada y
su salida quedan juntas aunque en una no se lea el nombre; sólo el servidor; un ID que sí puede ser de una persona
nueva nunca hereda una corrección) y `telefono` (lo corrigió el teléfono con su copia: `corregirConBase`).

**Sólo por el nombre nunca se cambia un ID**:

**OTRO_NOMBRE** (el ID es de alguien de la base y el
nombre, fiable, es de otra persona —su vecina de número con el nombre a medias, o alguien de toda la base con el nombre
completo— o de varias: se guarda con el ID leído, la nota dice «Revisar…» con la sugerencia y el guardia ve el aviso);

**DUDA** (un nombre
leído que no se parece al de ese ID ni es de nadie, o que no es fiable: vale el ID, sin avisos);

**FUERA** (el ID no
está en la base: sin nombre; queda `sugerido` si lo hay) y **MANUAL** (ID escrito a mano o salida dada por
Administración: no se corrige solo).
**Nombre fiable** (`nombre_fiable`): el lector de la app entrega en `nombre` lo más leído, que **puede no ser de esa
credencial** (en la lectura continua la cámara no se cierra entre una persona y otra: puede ser el de la anterior, aunque
no se haya registrado en ese equipo: `nombreProbable`). La página (`corregirLectura`) sabe si el nombre se leyó **junto
con el ID**: la app nueva lo dice (`nombreConId` en el evento `lectura`: salió de `Estabilizador.nombreDe`) y, con la
anterior, se busca en el texto de la imagen del ID (`CA_LECTURA.nombreEnTexto(nombre, r.texto)`: **todas** sus palabras,
casi letra por letra, para que dos hermanos o FERNANDEZ/HERNANDEZ no pasen uno por otro; `texto` no se manda al
servidor: trae NSS y alergias).

**Sólo es fiable el nombre leído junto con el ID** (la app 126 manda `nombreConId` también
con los botones; con la anterior, cada lectura con los botones abría la cámara de nuevo y el nombre era de esa credencial). Un nombre no fiable viaja sin
`nombre_fiable` (`it.nombre_fiable = 0`): queda como evidencia (DUDA, con `sugerido`) y no cambia nada. Además se
descarta el nombre que no se leyó con el ID si es el de alguien que acaba de pasar por ese equipo (`RECIENTES`, 10 min:
lo leído y a quién se registró) o si la imagen trae completo el nombre del dueño del ID leído (el ID está bien leído).
Si la misma credencial se vuelve a entregar mal leída igual y sin nombre, vale la corrección de hace un momento
(`CORRECCIONES`, 20 s que no se alargan al usarla; nunca si la imagen trae el nombre del dueño de ese ID).
**De lo leído sólo se guarda lo que puede ser un nombre** (`Personal::leidoParaGuardar`, `soloNombre` en la página): tal
cual, con sus errores, pero nada si es otro renglón de la credencial (alergias, tipo de sangre, NSS, empresa) y sin
números largos. Una **página anterior** (un equipo fijo puede pasar días sin recargar) no manda
`nombre_fiable` ni `nombre_leido` (lo leído va en `persona`): el servidor lo toma como evidencia, **no cambia ningún ID
con él** y tampoco lo guarda como nombre; los reportes siguen identificando esos casos (`identificarMalLeidos`).
El servidor decide siempre con su base (si el teléfono corrigió con una copia vieja y el ID que leyó la cámara
—`codigo_leido`— llega a alguien de la base, vale eso) y responde `codigo`, `persona` y `validacion`.

**Incidencias**: el
servidor **no cambia el ID** (el guardia lo vio en la ventana, ya validado por su teléfono, y lo aceptó): pone el nombre
de la base, guarda la evidencia y, si él habría decidido otra cosa, lo deja como `sugerido`; de quien no está en la
base se guarda el nombre sólo si lo escribió el guardia (`leido` en la lista: la nota «leído por la cámara» sólo cuando
el nombre viene de una lectura). Borrar un
registro borra su lectura. La validación nunca impide registrar. `medico.html` valida igual al escanear.
Medido en local con la base real del cliente y las 559 personas de un día real (sin la base cargada en los teléfonos):
367 confirmadas, 58 sólo ID, 62 dudas, 60 fuera de la base, **9 corregidas (8 habían quedado registradas con el ID de
OTRA persona de la base**: la cámara confunde 5 y 6, y con números seguidos el ID equivocado casi siempre existe) y 3
por revisar (el nombre a medias de la vecina de número). Pruebas: `api_lecturas_test.mjs`, `lecturas_pantalla_test.js`.
**El nombre nunca frena el ID en el teléfono** (app 126, pedido del usuario; `Estabilizador`): un ID de la base se confirma
con sus 3 lecturas aunque no se lea el nombre (`SIN_NOMBRE_EXTRA` 0; antes exigía 2 más y la cámara pedía «deja ver el
NOMBRE»); si junto con el ID se leyó un nombre completo que no cabe en el suyo (basura como «CAEDENCIAL DE AKEESO», o la
raya que dejó limpio el número de otra persona), 2 lecturas más y se confirma de todos modos marcado `nombreAjeno`
(el servidor lo revisa con su base: OTRO_NOMBRE); sólo si ese nombre es (casi) exactamente el de OTRA persona de la base
(`casiDeOtra`: a lo más 1 letra distinta, 2 desde 16, y de una sola persona) no se confirma (`faltaNombre`: «el NOMBRE
leído es de otra persona»). Un ID que no está en la base (alguien nuevo), 2 lecturas más (`FUERA_DE_BASE_EXTRA`,
`esperando`/`motivoEspera` «fuera»); uno imposible (cuidado 3), nunca. `esperaNombre` es 0 siempre: la página y el
servidor validan con lo que haya.
**Pendiente**: que el lector de la app decida «número y nombre» cuando los lee en la misma imagen (hoy descarta esas
imágenes y puede entregar el ID del vecino sin nombre; ya le dice a la página si el nombre se leyó con el ID:
`nombreConId`), y que Administración pueda corregir a mano el ID de un registro
ya guardado (habría que mover también incidencias, permisos y tomas, y recalcular su turno).
