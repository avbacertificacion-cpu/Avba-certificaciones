# Cuidado 18 · Plantas, QR, carnets de ingreso e IDs que pone el sistema; quién registra en CDU

**Plantas: el mismo sistema, una copia por planta; CDU lee QR** (pedido del usuario: «generar este sistema por módulos,
tal como funciona es para planta ATC, ahora necesito otro módulo para CDU, una planta diferente donde vamos a
implementar QR»). Cada planta es una **carpeta propia en el hosting** (`public_html/controlaccesos` = ATC,
`public_html/controlaccesos-cdu` = CDU) con **su propia base de datos** (su `config/config.php`) y **sus propias cuentas, base del
personal, registros, tablero y reportes**: no se mezcla nada. Se eligió así porque el hosting no deja ALTER (no se le puede agregar la
planta a las tablas que ya existen) y porque así una planta no puede tocar los datos de la otra. **Desde el 22/12/2026 cada una tiene
también su propio código** (`plantas/<clave>` del repositorio; pedido del usuario: «que sean proyectos independientes… cada planta tiene
una necesidad diferente»): lo que se cambia en una no le llega a las otras; nació del código común que se cuenta aquí.
**¿Cuál es?** La carpeta: `api/Planta.php` en el servidor y `js/planta.js` en la página (`PLANTA` en config.php la puede
fijar). Lo propio de cada planta va en `api/plantas/<clave>.json` (CDU: nombre, `lector` qr, la planta del personal de
AVBA para la asistencia, el patrón de su QR y las letras de sus credenciales temporales «CDU-…»); ATC no tiene archivo
y no cambia en nada (sus reglas sólo agregan `planta`).
**En el navegador** las dos comparten el dominio: en CDU, `js/planta.js` guarda todo con `ca_cdu_` (sesión, copia de la
base, cola sin señal, fotos) para que nada se suba al servidor de la otra planta; cerrar sesión en una no cierra la otra.
**Las apps.** CDU tiene **su propia app, «AVBA CDU»** (pedido del usuario: «La aplicación de CDU no tiene nada que ver con
la de ATC, solo comparten funcionalidad, pero cuando yo emita una actualización para CDU no tiene por qué afectar a ATC… en
CDU estamos manejando códigos QR»; con la app de ATC, una cuenta de Administración que existe en las dos plantas dejaba la
tableta en ATC, esperando la credencial de ATC): el mismo código que la de ATC (sabor `cdu` de `mobile/caseta`), otra app
(`mx.com.avba.controlaccesos.cdu`: se instala junto a la de ATC), abre CDU y **sólo CDU** (`js/planta.js`: una página de ATC
se cambia sola a la de CDU; login.html: una cuenta de ATC no entra; `index.html`: el menú no ofrece pasar la tableta a ATC),
lee el QR con la página y se actualiza aparte (cuidado 14). Se baja de `controlaccesos/descargas/avba-control-accesos-cdu.apk`
(«Descargar la app» en la página de CDU). La de ATC (su dirección fija abre ATC) sigue sirviendo en CDU como antes: al
entrar con una cuenta de CDU la tableta recuerda que es de CDU (`caeq_planta`) y, al abrir la app, la página de ATC se
cambia sola a la de CDU (sólo dentro de la app de ATC). Prueba: `app_cdu_pantalla_test.js`.

**Nadie elige
planta** (pedido del usuario: «necesito que el personal de ATC y de CDU estén ya cada quien a su planta. Ellos no tienen por qué
seleccionar una. Nosotros con antelación se las debemos de asignar»): la cuenta se crea en su planta —ésa es su asignación— y el
inicio de sesión de cualquier planta la reconoce (`Auth::login` → `OTRA_PLANTA`, con `CuentasPlantas::plantaDeLaCuenta`: sólo
lectura de las cuentas de la otra): la persona escribe su usuario y su contraseña y entra directo a la suya, y la tableta queda de esa
planta. Ya no hay enlace «¿Tu cuenta es de otra planta?». Los usuarios no se repiten entre plantas (`Auth::crear`; Cuentas avisa los
repetidos de antes; la cuenta de Administración AVBA que ve varias es una sola y vive en ATC: cuidado 33).
Administración prepara una tableta de antemano con «Pasarla a la planta …» en su menú (`#otra-planta` de `index.html`). Si la
otra planta no está instalada (sin su config.php) o su base no responde, todo sigue como antes. Pruebas: `api_plantas_login_test.mjs`
y `plantas_login_pantalla_test.js`. Las dos apps se publican sólo en la carpeta de ATC
(`descargas/`): desde CDU los enlaces y la actualización van ahí.
**QR** (`js/lector-qr.js`, ZXing en un hilo aparte y jsQR de respaldo): la caseta (ENTRADA, SALIDA, INCIDENCIA, OBSERVACIÓN, INGRESO/SALIDA TEMPORAL y la
lectura continua de los equipos fijos) y el servicio médico leen el QR con la cámara del equipo; el QR de la credencial
trae el ID (`qr.patron`), se lee exacto (no pasa por la corrección de rayas: `r.qr`) y se valida con la base como siempre
(sin nombre leído: SOLO_ID); el de una credencial temporal trae sus letras y su número y sólo vale con INGRESO/SALIDA
TEMPORAL; otro QR no se registra.

**Imprimir QR** (`qr.html`, desde Personal y permisos): las etiquetas para pegar en las
credenciales, del personal de la base o de credenciales temporales; entre más grande, de más lejos se lee.
**Instalar** (`instalar.php`): el usuario crea en hPanel la base nueva y vacía; la página escribe el config.php de la
planta con la clave de instalación de ATC y la hora de su zona; luego se entra con la cuenta de Administración de ATC que ve todas
las plantas (o login.html crea la primera de aquí).
**Los IDs de CDU los pone AVBA con el sistema** (pedido del usuario: «nos van a compartir una base de datos donde vienen los
nombres, los puestos… nosotros vamos a generar un ID para vincularlo… vamos a tener control de los IDs. Que sean lo más
claros, lo más sencillos, para que al analizar el QR sea muy rápido»; regla `ids` de `cdu.json`): **5 números, desde el
10001, en orden y sin ceros a la izquierda** (10001, 10002…): se dicen y se escriben fácil («Escribir ID» pide 5) y su QR
es el más chico que existe (21×21 cuadritos, sólo números, con la corrección de errores más alta), el que se lee más rápido
y desde más lejos. Al cargar el Excel del cliente (`Personal::importar`), quien viene sin ID recibe el siguiente; quien ya
está en la base por su nombre conserva el suyo (así se puede volver a cargar la lista cada vez que llegue con altas); un ID
nunca se repite, aunque a la persona se le quite de la base; NSS, CURP y lo demás del archivo no se guardan. Al agregar a
alguien a mano el ID se pone solo. Después, «Imprimir QR» de los nuevos. ATC no cambia: su ID es el de la credencial del
cliente. Pruebas: `cdu_ids_test.mjs` y `cdu_ids_pantalla_test.js`.
**El carnet de ingreso** (pedido del usuario: «generar unas tarjetas que van a ser las tarjetas de ingreso… con el valor del
carnet. El valor del carnet está en la columna A… ya está asignado»; regla `tarjeta.qr.carnet` de `cdu.json`): AVBA numera a
la gente en su Excel de ingreso (GE y contratistas: la columna CARNET, «AVBA-0001», «AVBA-0002»… con fórmula) y ese número es
el ID: «AVBA-0001» = ID 00001. Su QR trae «AVBA-0001» (alfanumérico, también 21×21 con la corrección más alta) y `qr.patron`
toma su número; «Escribir ID» acepta el número como va impreso («0001») o sin ceros. «Cargar Excel» reconoce CARNET, encuentra
los títulos debajo de los encabezados agrupados (renglón 5), toma «AVBA-0001» como el ID 00001 y deja fuera, sin contarlos como
problema, los carnets ya numerados que todavía no tienen persona; el N° IMSS no se guarda.

**Quien ya está en la base con otro ID** y
el mismo nombre que el renglón que trae su carnet: **si ese ID lo puso el sistema** (10001…: cuando se cargó no tenía carnet, p. ej. decía
«NO» en la hoja PARO) y es la única persona de la base con ese nombre, **al cargar se le cambia el ID por el de su carnet** (pedido del
usuario: «escaneo los qr y me dicen que no están en la base»; en la base 3_4 del cliente, las 45 personas de PARO que decían «NO» ya traen
su AVBA-2001…): como «cambiar el ID» en «Personal y permisos», se lleva sus permisos, su fotografía y su veto (`moverDatosDeId`: los vigentes se vuelven a
escribir con otro id, así las tabletas —su versión es «cuántas.mayor id.suma»— se enteran en su consulta de cada minuto y no vuelven a
pedir la foto; si el carnet ya tuviera una fotografía o un veto vigente, se queda el del carnet) y su liga del control de asistencia (`Asistencia::alCambiarId`); el
historial se queda con el ID con el que se registró. La revisión lo dice antes de guardar (`ids_cambian`, `cambios_id`: el aviso
`#imp-cambios-id` con la tabla renglón, nombre, ID de antes y su carnet; una etiqueta QR impresa con el ID del sistema deja de servir) y el
mensaje al cargar («45 personas cambiaron el ID que le había puesto el sistema por el de su carnet»); la copia automática de Drive no lo hace
sola: queda «para revisar» (tipo `cambio_id`) y «Revisar y cargar» lo hace.

**Si no** (ya tiene OTRO carnet, o hay varias personas con ese
nombre) no se carga otra vez —quedaría dos veces—: la revisión lo dice como renglón con problema («Ya está en la base con el ID 00007: no se
carga para que no quede dos veces…») y, si es la misma persona, se le cambia el ID en «Personal y permisos» (sólo con IDs automáticos: ATC
no cambia). Medido con las bases reales (sólo en local): cargadas en cualquier orden, la 3_4 termina con 414 personas y 0 renglones atorados.
**Un ID nunca cambia de persona** (regla `ids.fijos` de `cdu.json`, `Planta::ids()['fijos']`; decisión tomada con los carnets ya impresos: el
usuario, «Lo ya impreso es lo que me has generado en PDF, eso es un hecho. En base a eso, toma la decisión»): al cargar el Excel (a mano o la
copia de Drive), el renglón que trae un ID que ya está en la base con el nombre de OTRA persona no se carga («El carnet AVBA-0021 ya es de …
(su carnet ya está impreso) y este renglón trae a otra persona: no se carga…»; `ids_otra_persona` en la respuesta y el aviso `#imp-otra-persona`
de la revisión, que con 3 o más dice que se revise si se recorrieron los números del Excel). Las correcciones del nombre sí se cargan
(`Personal::correccionDeNombre`: las mismas letras, las mismas palabras en otro orden, un apellido que faltaba o sobraba —todas las palabras del
más corto en el otro, con dos o más— o un error de dedo de a lo más una letra de cada ocho). Por qué: en el Excel del cliente el número del
carnet es una fórmula encadenada (cada renglón = el de arriba + 1); si alguien ordena la hoja o inserta o borra un renglón a la mitad, todos los
de abajo cambian de número y dejarían de coincidir con los carnets impresos. Medido con las 5 versiones reales de la base (sólo en local): los 2
nombres que el cliente corrigió de verdad entre versiones pasan como corrección; recorrer la numeración un renglón (822 casos) se detiene en todos; y de
85,491 pares de IDs distintos sólo 11 pasarían como corrección (los que parecen ser la misma persona con dos carnets). Cambiar a mano el
nombre de un ID en «Personal y permisos» sigue igual: es una decisión de quien administra.

**«Es la misma persona»** (pedido del usuario,
con un carnet al que el cliente le corrigió el nombre de pila y la inicial: «Son la misma persona solo corrigieron el nombre, no tengo manera
de aprobarlo en la carga»): cada renglón detenido trae en la revisión la casilla «Es la misma persona (sólo corrigieron su nombre): cargar
AVBA-… con el nombre «…»»; al marcarla se revisa otra vez, el renglón pasa a «La misma persona, con el nombre corregido» (con la marca para
quitarla) y «Cargar a la base» lo carga con el nombre nuevo: el carnet sigue siendo de esa persona, con su fotografía, sus permisos y su
historial. El servidor sólo lo acepta si el nombre de la base y el del renglón siguen siendo los que se aprobaron (si cambiaron entre la
revisión y la carga, se vuelve a detener) y la copia automática de Drive nunca lo aprueba sola (su «Revisar y cargar» sí trae la casilla).
El carnet impreso conserva el nombre de antes: reimprimirlo es opcional (el QR sólo trae el número). ATC no cambia (allá el ID es el de la
credencial del cliente). Pruebas: `cdu_carnet_test.mjs` y `cdu_ids_pantalla_test.js`.
**La hoja ordenada** (14/12/2026: la hoja PARO del cliente se ordenó de la A a la Z por el nombre y su columna CARNET, la fórmula que
suma 1 al renglón de arriba, le cambió el número a 250 de 252 personas; nadie lo subió a la plataforma: se le entregó el Excel
arreglado, con los números de los carnets impresos): ese archivo detenía bien los renglones con un carnet de otra persona (179), pero
quien llegaba con un número que la base no tenía se cargaba como persona NUEVA aunque ya estuviera con su carnet (51 repetidos en la
simulación, y «NO APTO PARA ALTURAS» habría quedado en el repetido). Ahora: quien ya está en la base con su carnet y llega con otro
número, mientras su carnet lo trae en el archivo otra persona, no se carga («Ya está en la base con el carnet … y este renglón le pone
el …, y el suyo lo trae en este Excel otra persona…»; `otro_numero`); y con 5 renglones o más con una persona en
un carnet que no es el suyo (`REORDEN_MIN`; también los que se marquen «Es la misma persona»: con la hoja ordenada esa casilla le
pasaría cada carnet a otra persona), «La hoja «PARO» parece ordenada o con renglones movidos…» (`hoja_reordenada`): el auxiliar no lo
carga, la copia de Drive queda retenida y Administración y la planta lo ven en rojo arriba de la revisión (pueden cargarlo: lo que no es
de cada quien no se carga). Con las 24 versiones reales cargadas en orden (sólo en local), ninguna sale «ordenada» y sólo un renglón de
la 3_39 se detiene de más (un carnet de EMERSON que el cliente le pasó a otra persona y a su dueño le puso otro número: antes quedaba
repetido). Pruebas: `api_auxiliar_test.mjs`, `api_drive_test.mjs` y `auxiliar_pantalla_test.js`. Para que no pase: en el Excel del
cliente la columna CARNET debe ser texto (no fórmula) y la hoja no se ordena; si se ordenó, se recupera con «Historial de versiones».
**El Excel se carga tal cual, sin corregirlo** (pedido del usuario: «No puedo corregir el Excel tal cual es como me lo proporcionan,
entonces debe de aceptar exactamente ese formato sin ningún cambio»): en el del cliente el primer renglón de «GE Y SUS CONTRATISTAS»
(el 6) dice «CARNET» en lugar de AVBA-0001 —la fórmula se rompió— y los otros 994 renglones siguen la cuenta (el renglón 7 es el
AVBA-0002…). La celda del carnet que trae el título de la columna recibe el número que le toca por su renglón (`carnetsPorRenglon`:
sólo con esa evidencia —el 90 % o más de la hoja sigue la cuenta, un renglón de junto la confirma y nadie más trae ese número—; un
«NO» o una celda vacía, nunca: reciben un ID del sistema) y la revisión lo dice. Un renglón de títulos repetido a media lista no se
carga como persona. Pruebas: `cdu_carnet_test.mjs` y `cdu_ids_pantalla_test.js`.
**Varias hojas** (el Excel del cliente creció: «GE Y SUS CONTRATISTAS» con AVBA-0001…, «EMERSON» con AVBA-1001… y «PARO» con
AVBA-4001… o «NO» en el carnet; antes sólo se leía la primera hoja y la gente de las otras salía «no está en la base»): «Cargar
Excel» lee todas las hojas del personal, cada una con sus títulos y columnas (en la del cliente, la primera en el renglón 5 y las
otras en el 4); quien dice «NO» (o nada) en el carnet recibe un ID del sistema (10001…) y quien ya viene con su carnet en otra hoja no
se repite. Medido con el archivo real (sólo en local): 3 hojas, 350 personas, 0 renglones con problema. «Imprimir QR» pone «AVBA-0001» en el
QR y en la etiqueta. A quien no trae carnet (o se agrega a mano sin ID) el sistema le sigue poniendo los suyos (10001…), que no
chocan con los carnets. Los carnets se diseñaron e imprimieron aparte (con los datos reales, fuera del repositorio); medido con
jsQR (entonces el lector de la página; hoy es el respaldo de ZXing, que lee más y más rápido) en los 265 de la primera base:
todos se leen, también simulando la cámara a ~45 cm, borrosa y con ruido. Pruebas: `cdu_carnet_test.mjs` y `cdu_qr_pantalla_test.js`.
**La asistencia de AVBA en CDU** (pedido del usuario: «Retomamos lo de asistencias Avba porque cuando esté funcional se va
a gestionar en Cdu»): el control de asistencia funciona igual en la copia de CDU, con su propia base. El personal de AVBA de
la base de CDU (empresa con «AVBA») se agrega solo a la planta «CDU» (`plantaDelPersonal` de `cdu.json`) con su ID ligado, y
lo que la caseta lee de su QR es su asistencia (Pase de lista, Llegadas por turno, Semana y su Excel). Como en CDU los IDs
los pone AVBA, **a quien no tiene credencial se le da una desde la asistencia** (desde el 11 de diciembre de 2026 es su **QR propio de AVBA**, del 90001 en adelante, aparte de la base del cliente: cuidado 31; lo de abajo es como funcionaba antes, con IDs 10001+ en la base del cliente) («Darles credencial» en Colaboradores, o
«Darle credencial» en su renglón; `Asistencia::credencialesNuevas`, acción `ASIS_CREDENCIAL_NUEVA`, NOMINA y ADMIN, sólo
en la planta con `ids.automaticos`): primero se revisa —quién recibe qué ID (los siguientes, en el orden de sus nombres),
quién se llama igual o parecido a alguien de la base (`propuestas`: puede ser la misma persona, se liga con «Ligar
credenciales»; si es otra persona se marca `otra_persona` y recibe la suya después de los demás, así los de la revisión
reciben justo el ID que se les enseñó) y a quién no se le da (ya tiene, de baja)—; al darla, entra a la base del personal
(`Personal::agregarConIdsNuevos`: con el candado de los IDs, sube la versión de la base para las tabletas) con su nombre,
la empresa de AVBA que más se repite en la base (`empresaParaNuevas`; sin nadie de AVBA, `EMPRESA_NUEVAS` «AVBA
INSPECTIONS») y su puesto, y su credencial queda ligada (origen «nueva», desde el lunes); dos a la vez no dan dos
credenciales (`GET_LOCK` propio). Después, «Imprimir sus QR» (`qr.html?ids=…`) o «Imprimir QR» de todo su personal
(`qr.html?quien=asistencia`):

**Nómina entra a `qr.html` sólo con «El personal de AVBA» y «Unos IDs»** (`QR_ETIQUETAS` con
`quien=asistencia` —las credenciales ligadas a colaboradores activos: `Asistencia::clavesDeColaboradores`— o sus IDs; los
demás van en `no_son` sin decir si están en la base; ni toda la base ni otra empresa). `ASIS_COLABORADORES` responde
`ids_automaticos` y `qr`. En ATC nada de esto sale. Pruebas: `cdu_asistencia_test.mjs` y `cdu_asistencia_pantalla_test.js`.
**Permisos y registros en CDU: las entradas y salidas, sólo el guardia; los dispositivos electrónicos los autorizaba sólo el
administrador de la planta hasta el 11 de diciembre de 2026 —desde entonces el guardia da todos los permisos: ver el final de este
párrafo—** (pedido del usuario: «En CDU, el ingreso o los guardias no podrán asignar permisos de celular. Eso lo podrá asignar solo el
administrador de planta. El administrador de planta podrá ingresar el ID manualmente o escanearlo y desde ahí dar el permiso para
teléfonos. Hay que tomar en cuenta que ese escaneo no debe registrar ni un ingreso ni una salida desde el perfil del administrador.
Solo las entradas y salidas las registra el perfil del guardia»; y después: «Es de celular y de computadora o de dispositivos
electrónicos. Herramientas sí»; reglas `tarjeta.registraSoloGuardia` y `tarjeta.permisosAdministracion` de `cdu.json`, así **ATC no
cambia** —«no tenemos que hacer modificaciones en ATC»— y otra planta lo enciende sin tocar código).

**El servidor manda**:
`PERMISO_AGREGAR` de una cuenta de la caseta responde `SOLO_ADMINISTRACION` («En esta planta, el permiso de celular sólo lo autoriza el
administrador de la planta») con un tipo de `permisosAdministracion` (CDU: CELULAR, COMPUTADORA —computadora o tablet— y RADIO) y
también si lo que dice el permiso es uno de ésos escrito como herramienta u «Otro» («Tablet Samsung», `tipoDeEquipo`) o, con
`ELECTRONICO`, otro dispositivo electrónico escrito como «Otro» («Bocina bluetooth», «Cámara», «memoria USB»: `esElectronico`; no
cuentan pantalla, monitor, dispositivo ni memoria solas, que también son de equipo de seguridad: «pantalla facial», «monitor de gases»,
«dispositivo de bloqueo»); las herramientas, también las eléctricas («taladro», «multímetro»), y lo que no es electrónico, como siempre
(`Personal::soloDeAdministracion`); `ACCESO_REGISTRAR` y `ACCESO_TEMPORAL` de quien no es de la caseta
(PLANTA y ADMIN; **aquí ADMIN sí registra: cuidado 56**) responden `SOLO_GUARDIA` (se revisa después del uid repetido, así lo que ya llegó no se rechaza). «Dar salida» de En
planta sigue: es una corrección de Administración (`registrar(..., $darSalida = true)`), no una lectura.

**En la caseta** (`accesos.html`):
al administrador de la planta (y a Administración) no le salen ENTRADA, SALIDA ni INGRESO/SALIDA TEMPORAL —sí INCIDENCIA y
OBSERVACIÓN— y un aviso (`#nota-solo-guardia`) le dice el camino:

**«Buscar persona» → escribe el ID o «📷 Leer credencial» (sólo abre
a la persona: no registra nada) → «📱 Dar permiso»** (`#per-permiso`, sólo ADMIN y PLANTA y sólo en la planta con la regla: en ATC
«Buscar persona» queda como siempre), que abre «Agregar permiso» con su ID y «Celular» ya marcado (las fotos son opcionales para ellos,
como siempre); por si algún camino llegara a intentarlo, `capturar`,
`registrarTarjeta` y `registrarTmp` lo dicen en lugar de mandarlo a la cola (`soloGuardiaRegistra`, `soloGuardiaTx`). Al guardia,
«Agregar permiso» ya no le enseña «Celular», «Computadora o tablet» ni «Radio» (tampoco en el segundo equipo), le dice «📱 En esta
planta, los permisos de celular, computadora o tablet, radio y otros dispositivos electrónicos (cámara, bocina, memoria USB…) los
autoriza el administrador de la planta. Tú puedes dar los de herramienta o material» (`#perm-nota-adm`) y no guarda un electrónico
escrito como «Otro» o como herramienta (`soloDeAdministracion` de la página, la misma regla del servidor); sigue viendo en cada lectura
los permisos que dio el administrador. Prueba: `cdu_permisos_pantalla_test.js`.
**Desde el 11 de diciembre de 2026 el guardia de CDU da TODOS los permisos** (pedido del usuario: «El perfil de guardia deberá
también poder agregar permisos, incidencias y realizar la eliminación de la fotografía para cambiarla por una nueva»; confirmó: todos
—celular, computadora o tablet, radio y otros electrónicos—; el Excel de permisos lo siguen subiendo Administración y la planta en
Personal y permisos; las incidencias ya estaban bien): `tarjeta.permisosAdministracion` ya no está en `cdu.json`, así el servidor no
responde `SOLO_ADMINISTRACION`, «Agregar permiso» del guardia enseña todos los tipos sin el aviso `#perm-nota-adm` y «Buscar persona»
tiene «+ Agregar permiso» para todos los que dan permisos (también el guardia; no el equipo fijo), sin tipo marcado, como en ATC (el
aviso del administrador lo dice: `textoBotonPermiso`). Las entradas y salidas siguen siendo sólo del guardia (`registraSoloGuardia`).
El código de la regla se queda por si otra planta la pide (prueba `php/permisos_administracion.php`). El guardia también cambia o
quita la fotografía de una persona desde «Buscar persona» (cuidado 20). Pruebas: `cdu_permisos_pantalla_test.js`,
`guardia_foto_pantalla_test.js`.
**Lo que no se pudo probar aquí**: la cámara real de las tabletas leyendo QR (distancia, enfoque, luz; la frontal de foco
fijo ve nítido desde ~30 cm: con la etiqueta grande se lee mejor), la impresión real de las etiquetas, el instalador
contra la base real del hosting, la app cambiándose sola de planta en una tableta y **la app de CDU compilada e instalada en
una tableta** (se compila en GitHub; aquí se probó la página como la ve esa app). Pruebas:
`cdu_qr_pantalla_test.js` y `cdu_instalar_test.mjs` (con `plantas.sh`).
**Pendiente** (decidir con el usuario): qué trae el QR si las credenciales de CDU ya lo tienen impreso (se ajusta
`qr.patron` sin tocar código), si el control de
asistencia de AVBA debe juntar las llegadas de CDU con las de ATC (hoy cada planta tiene el suyo) y la tolerancia para
los retardos (los turnos de CDU son los mismos de ATC, 05:30 y 17:30: lo confirmó el usuario).
