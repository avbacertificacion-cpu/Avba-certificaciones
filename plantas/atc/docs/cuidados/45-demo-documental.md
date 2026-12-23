# Cuidado 45 · La demo de revisión documental (pública, datos inventados)

**La demo de revisión documental de contratistas** (pedido del usuario, 16/12/2026: «necesito que trabajemos en un demo… de revisión
documental… que se puedan crear perfiles para compañías, proveedores… La revisión documental deberá tener varias fases… Algunos
documentos oficiales tienen un formato estándar, como lo es una INE, una licencia, una CURP, un SUA, un IMSS. Esa información se deberá
validar… de manera automática… El cliente deberá tener un perfil donde verá esos cambios en tiempo real… Desde la plataforma los clientes
podrán descargar su propio QR de ingreso… aun cuando no tengan la información completa, pero se les negará el acceso… No tiene que
interferir con la plataforma que ya tenemos. Tenemos un área de demos»; `demo/documental/`).

**Dónde:**
https://gestion.avba.com.mx/controlaccesos/demo/documental/ (el despliegue también la deja en `controlaccesos-cdu/demo/documental/`: no
estorba) y una tarjeta en la portada de la maqueta (`demo/index.html`).

**No toca la plataforma:** sin cuentas ni la base de datos; lo que
guarda el navegador lleva el prefijo `rdemo_` (y la IndexedDB `rdemo`); el servidor sólo guarda cada sala (`sala.php` →
`uploads/demo-documental/`, cerrada al acceso directo: a lo más 300 salas de 4,000 operaciones, se borran a los 10 días). Sin `sala.php`
(o sin internet al crearla) funciona en un solo equipo (modo local).

**Los perfiles**, cada uno en su equipo y todo en tiempo real (cada
equipo pide lo nuevo cada 1.5 s; en el mismo navegador, al momento): Administración AVBA (alta de proveedores con su invitación, la matriz
documental de la empresa y de cada persona con las actividades de riesgo y la política de vigencias, indicadores, el embudo de las fases,
los próximos vencimientos, los avisos y la bitácora), la revisora (la cola —sólo llega lo que pasó la validación automática—, el documento
junto a lo que leyó el OCR, la lista de verificación obligatoria para aprobar; observar o rechazar con motivo y comentario), el portal de
cada proveedor (sus documentos, su personal y sus subcontratistas, qué le falta a cada persona, su QR y su pase, los avisos), la planta (el
cliente: el cumplimiento de sus contratistas, quién puede entrar y quién está dentro, CSV), la caseta (lee el QR con la cámara —jsQR— o lo
simula: verde, rojo con el motivo, azul la salida) y el pase digital del trabajador (`#/g/…`, con la inducción en línea).

**Las fases**
(recomendadas en la portada): alta, carga, validación automática (OCR y reglas, sin persona), revisión documental (con su lista de
verificación), dictamen (apto, en revisión o no apto, por persona y por empresa y en cadena: el subcontratista depende de su contratista),
notificación (portal y correo, simulados; WhatsApp sólo si la planta lo pide), acceso en caseta y monitoreo (al vencer un documento la persona deja de poder entrar
sola y se avisa).

**La validación automática** (`js/rd-valida.js`): el OCR (Tesseract.js 7 en el propio navegador, en español; la imagen
no sale del equipo) lee el documento y se revisan el tipo de documento, el nombre contra el registrado, la CURP (estructura, fecha,
entidad y su dígito verificador; sus letras contra el nombre con las reglas de RENAPO), el NSS (dígito verificador), el RFC (dígito
verificador del SAT), la zona de lectura del reverso de la INE (MRZ: sus 4 dígitos verificadores y la fecha de nacimiento contra la CURP),
las vigencias (INE, licencia, médico, inducción, DC-3, opiniones del SAT y del IMSS de 30 días, constancia fiscal de 90, REPSE de 3 años,
póliza), el sentido de las opiniones, el periodo del SUA y que traiga el NSS de todo su personal, el registro patronal y el curso del DC-3
contra la actividad.

**Lo leído se compara con lo registrado tolerando las confusiones del OCR** («O» por «0», «G» por «6», «J» por «I», un carácter de
más o repetido —«O0» por «0»—: `V.codigoEnTexto`; con un apellido con «J», como GUAJARDO, 8 de 40 INE de muestra no reconocían su CURP y ahora 0 de 80, y la CURP de otra persona nunca: 0 de 20,000 pares al azar; `buscarCurp` —la homoclave y el siglo, `curpValida` no acepta un nacimiento futuro—; la pantalla dice «el OCR
leyó «…» y se corrigió»): con los 28 documentos de muestra el OCR de verdad da el mismo veredicto que su texto exacto. Las consultas a
fuentes oficiales (RENAPO, lista nominal del INE, IMSS, SAT 69-B, STPS) son **simuladas** y así lo dicen («consulta simulada»).

**Los
documentos de muestra** (`js/rd-muestras.js`): dibujados en el equipo con «MUESTRA · DEMO · SIN VALIDEZ», sin imitar el diseño oficial,
con letra normal para los códigos (en Courier el OCR confundía el 0 con la O; sólo la MRZ es monoespaciada) y lo que no cabe se achica;
cada uno con sus variantes para demostrar una regla (correcto, vencido, de otra persona u otra empresa, opinión negativa, no apto,
borroso, otro documento). Una foto real se queda en el equipo salvo que se marque «Compartir» (va a la sala y se borra con ella).

**El
QR** se genera al registrar a la persona (aunque le falte todo: la caseta le niega el acceso con el motivo) y trae la sala, la persona,
su número y una firma: un QR alterado o reemplazado («♻ Reemplazar QR») no pasa; antes de decidir, la caseta pide lo último a la sala
(`S.alDia`, a lo más 0.9 s, «CONSULTANDO…»): lo que aprobó la revisora hace un segundo ya cuenta.

**El OCR y la política de seguridad
(CSP):** el hilo del lector (`lib/tesseract-7.0.0/worker.min.js`) lleva su propia política y la de la raíz del sitio no deja compilar
WebAssembly: `demo/documental/.htaccess` le pone la de la raíz más `'wasm-unsafe-eval'` (las páginas ya la traen del `.htaccess` de la
carpeta; si la raíz cambia su política, cambiarla también ahí). Probado con Apache 2.4 y las tres `.htaccess` (la de la raíz del Sistema
de Gestión, la de la carpeta y la de la demo): el OCR lee sin errores. Si el lector no termina de cargar (75 s) o no contesta (40 s),
falla, se cierra y, con un documento de muestra, se usa su texto (la pantalla lo dice); se empieza a preparar al abrir «Subir».
**Atajos de quien presenta** («Subir lo que falta» —muestras correctas, sin OCR—, «Aprobar los válidos» y «Simular la lectura de un QR»):
sólo con el modo presentador (abajo). Prueba: `demo_documental_pantalla_test.js` (tres equipos a la vez: el rechazo automático, la cola de la revisora,
la aprobación que el proveedor ve al momento, la persona nueva con su QR, la INE leída con OCR de verdad, la caseta en un teléfono —negado y
después permitido con el MISMO QR, leído con jsQR—, el QR reemplazado o alterado, 390 px, la política de seguridad y reiniciar la sala).
**Lo que no se pudo probar aquí:** fotos reales de documentos tomadas con los teléfonos (la calidad del OCR con luz, ángulo y reflejos),
la cámara de un teléfono leyendo el QR y el servidor real.

**Pendiente** (si se vuelve producto): las consultas reales a RENAPO, el INE, el
IMSS, el SAT y la STPS por medio de un proveedor autorizado, prueba de vida y comparación de la cara con la INE, firma electrónica, correos
y WhatsApp de verdad y la integración con torniquetes.
**La visita guiada** (pedido del usuario, 16/12/2026: «una visita guiada interactiva. Es decir, desde que un proveedor se da de alta… hasta
el final de su trayectoria. Una manera de explicarle al cliente qué es lo que tiene que hacer, cuáles son las alertas que salen, cómo lo
puede solucionar y cómo darle agilidad a su proceso… muy visual… los colores de AVBA… súper elegante… Algo similar al iOS… y no sea fácil
perdernos en el sitio»; `js/rd-tour.js`, `css/rd-tour.css`).

**Dónde empieza:** el botón «▶ Visita guiada» de la portada de la demo, la
tarjeta «🧭 Visita guiada» con su QR junto a los perfiles de una sala (cada quien la hace en su teléfono), la pantalla de perfiles, el
resumen del portal del proveedor nuevo y el menú de perfiles: todos abren `app.html?tour=nueva`.

**Es una práctica, sólo en ese equipo**
(`S.nuevaPractica`: el código «VG» + 5 letras, en modo local; nada va a `sala.php`): no cambia ninguna sala ni la que recordaba el equipo
(`rdemo_sala` no se toca: «Volver a la demostración» regresa a ella) y empezar otra borra la anterior. Arriba dice «Visita guiada».

**El
recorrido** (unos 6 minutos; 9 capítulos y 43 pasos, como si fuera el proveedor nuevo, que AVBA ya dio de alta): la invitación (el
correo), su portal (el semáforo, los números, las pestañas), la validación automática (sube una opinión del SAT «negativa» que el sistema
rechaza al momento, la corrige y la revisora la aprueba), alertas y correcciones (AVBA aprueba lo demás y pide corregir la póliza «falta
firma o sello»; la corrige), su personal (registra a una persona con datos de ejemplo —la CURP se valida mientras escribe—, «trabajos en
altura», su QR y sus 6 fases), la caseta te avisa (su QR en rojo con el motivo y la alerta del intento), su expediente (su INE leída con OCR,
el resto de un toque y la inducción en línea contestada por él), acceso permitido (el mismo QR en verde y lo que ve la planta) y mantente al
día («¿Qué pasaría si…?»: hoy, en unos días —lo que vence— y después —el acceso se bloquea solo—, calculado con `RD.HOY` sin cambiar la
práctica; y 6 consejos para ir más rápido).

**Cómo se ve** (estilo iPhone con los colores de AVBA): una tarjeta de vidrio que sube desde
abajo (o baja desde arriba si estorba) con el capítulo, su barra de avance por capítulo y los botones; en los pasos donde hay que tocar algo,
una píldora pequeña; lo que hay que ver o tocar se resalta con un aro y un punto que late, **lo demás se atenúa y no se puede tocar** (un
toque fuera hace latir el aro); si lo resaltado no cabe, se ve su parte de arriba (la tarjeta tapa lo de abajo, no el título); con la tarjeta
arriba, las ventanas de la página bajan para que se vea su encabezado (`--vg-arriba`); cada aviso que le llega al proveedor sale como una
notificación del teléfono («AVBA · Proveedores», «ahora»; varios juntos, uno con «+ N avisos más»); lo que haría AVBA en su equipo lo hace la
visita («Laura, de AVBA, está revisando…»), confeti al quedar apto.

**Para no perderse:** «Hazlo por mí» en cada acción (la muestra se lee
al momento, sin esperar al OCR: `RD.TOUR.rapido`), «▶ Verla en automático» (sola, con el tiempo de lectura de cada paso), el índice al tocar
la barra de avance (los 9 capítulos en mosaicos, sin desplazar; saltar a uno prepara la práctica: `LOGROS`), «‹ Atrás», las flechas del
teclado y Esc (minimiza), «✕» (seguir, explorar la práctica o volver a la demostración); minimizada o explorando, el botón «Retomar la
visita guiada» (también en el portal del proveedor y el menú) la regresa al mismo paso; recargar la página sigue donde iba
(`sessionStorage` `rdemo_vg`). Al final, «Explorar la práctica», «↺ Repetir la visita» (otra práctica) y «Volver a la demostración». En el
teléfono, la barra de arriba de la demo enseña sólo el logo (el título se encimaba con la sala). Prueba: `demo_tour_pantalla_test.js` (en un
teléfono de 390 px, los 43 pasos con toques de verdad: lo resaltado nunca tapado, lo demás sin tocar, el OCR de verdad en la opinión del SAT
y en la INE, las notificaciones, la caseta en rojo y en verde, «¿Qué pasaría si…?», recargar, explorar y retomar, el índice y la sala de la
demostración sin cambios; en una computadora, «Verla en automático» de principio a fin —`RD.TOUR.ritmo` la acelera en la prueba—, «Repetir»,
el índice al capítulo 8 —verde en la caseta—, las flechas y Esc).

**Lo que no se pudo probar aquí:** en un iPhone o un Android de verdad (el
desenfoque de vidrio, las vibraciones y cómo se siente el toque) ni frente a un cliente.
**La demo rediseñada para presentarla al cliente** (pedido del usuario, 16/12/2026: «mejora todo el demo porque veo cosas que están
sobrepuestas y no se me hace algo muy atractivo. Tenemos que presentar la mejor versión. Recuerda que nos gustan las gráficas, nos gusta
todo lo visual… Esto es para ganar un contrato… Recuerda que manejamos servicio médico, incidencias en área operativa e incidencias en
ingresos a planta. Puntos a favor, nuestros servidores son privados, somos los programadores del sistema, ofrecemos mejoras continuas y
adaptaciones a las necesidades del cliente en tiempo récord, pon más beneficios así como el manejo de información sensible, que todo se hace
dentro de nuestros servidores para no comprometer esos datos»).

**La portada** (`index.html`) es una página de venta: «Todo lo que pasa en su
planta, bajo control y en tiempo real» con una maqueta del tablero y del teléfono en la caseta, las cifras, «Lo que controla en su planta» (6
módulos: revisión documental, control de accesos, servicio médico, incidencias en el ingreso, incidencias en área operativa y el tablero del
cliente), «El camino de cada contratista» (8 pasos; los automáticos, en morado), **«¿Por qué AVBA?»** con los puntos del usuario —infraestructura
de AVBA (antes «servidores privados»), somos los programadores, mejora continua, adaptaciones en tiempo récord— y 8 beneficios más que ya son ciertos en la plataforma
(información sensible protegida, cada perfil ve sólo lo suyo, bitácora de lo importante, sigue sin internet, en cualquier equipo, reportes listos, varias
plantas con una cuenta, trato directo), **«Su información no sale de nuestros servidores»** (el dibujo: los equipos → HTTPS → los servidores
de AVBA; el OCR lee en el equipo, las fotos de las credenciales no salen de la caseta —cuidado 7— y lo médico sólo lo ve quien debe),
la sala con sus perfiles y su QR, «Todo lo que incluye», el guion de 15 minutos y la invitación final. No promete lo que no hay (precios,
certificaciones, respaldos, tiempos).

**La operación en planta**, nueva en la demo: el **servicio médico** (`#/medico`: la toma de tensión
arterial por QR o por nombre, con APTO / NO APTO automático con la NOM-030-SSA2-2009 y los límites que define el médico de su planta —configurables; aquí 139/89 a 100/60— y sus tomas de hoy), el
**supervisor de seguridad** (`#/supervisor`: «LEVANTAR INCIDENCIA» en área operativa —la lista, el lugar, el comentario y la foto opcional—
y cerrarla con su acción correctiva) y, en la caseta, «Registrar incidencia en el ingreso» (teléfono sin permiso, alcoholímetro, conducta…;
la incidencia abierta también sale al leer su QR).

**El tablero del cliente** (`#/planta`), con gráficas: Resumen (indicadores, personas
dentro hora por hora, cumplimiento de los contratistas, accesos, incidencias y tomas de 14 días y lo último en planta), Accesos (quién está
dentro, por qué se negó, el mapa de calor por día y hora), Servicio médico (la clasificación de la tensión arterial, la dispersión con la zona
de la NOM-030 y el seguimiento de los no aptos), Incidencias (ingreso contra área operativa, por tipo, por contratista y por día y hora, con
«Cerrar»), Contratistas y Personal; cada gráfica con «Ver datos» y descargas en CSV. Administración, la revisora y el proveedor también
traen indicadores y gráficas.

**La operación siempre llega hasta ahora** (lo vio el usuario de madrugada: con la sala recién creada,
«hoy» salía vacío): las entradas y salidas, las tomas y las incidencias de los 14 días se generan hasta el momento en que el equipo abre
la demostración, no hasta que se creó la sala (`historia(E, ahora)`; cada persona y cada día con su propio azar y su propio id —«he…»,
«hs…», «hm…», «hi…»—: todos los equipos ven lo mismo de cada día y un «inc_cerrar» apunta a la misma incidencia); los documentos siguen
contados desde la creación de la sala.

**«Hoy» es el día de la planta, desde las 05:30** (como «Turno de hoy» de la plataforma:
`D.inicioHoy`; antes de las 05:30 sigue el día que empezó ayer, también en las gráficas de 14 días: `D.ultimosDias`) y la gráfica de
personas dentro es de las últimas 24 horas (`D.dentroCurva`, `curva24`); los hechos fijos de la demostración (3 intentos negados y 2
incidencias abiertas) quedan a una hora creíble del último turno de día (`momento`: 06:12, 09:20, 10:55…).

**Nada se encima** (revisado con `elementFromPoint` en cada pantalla a 390 y a 1280 px; con la visita guiada,
la pantalla roja de la caseta deja su contenido arriba de la tarjeta: `--vg-abajo`). Pruebas: las dos de la demo (`demo_documental_pantalla_test.js`
con las 26 personas y `demo_tour_pantalla_test.js`).

**Lo que no se pudo probar aquí:** en los teléfonos y tabletas reales y frente al cliente.
**La visita que convence a la planta** (pedido del usuario, 17/12/2026: «Realiza las mejoras al demo para que sea súper atractivo y la
visita guiada convenza al cliente de que seamos su proveedor»; se criticó con capturas desde la mirada del comité que compra —gerente de
planta, Seguridad e Higiene, Compras, RH/legal y TI—, se construyó por partes y se revisó al final).

**Dos guiones** (`GUIONES` de
`js/rd-tour.js`): «Un turno en su planta» (`planta`, el de omisión, en «usted»: 7 capítulos —tablero · caseta · documentos · medico ·
incidencias · control · porque— y 27 pasos, unos 5 minutos) y «El camino del proveedor» (`contratista`, el de antes, en «tú»).
`app.html?tour=nueva` abre el de la planta; `&guion=contratista`, el otro (lo abren la invitación del portal del E4 y el menú); `&cap=<clave>`
empieza en un capítulo (los módulos de la portada: «Verlo en la visita ›»).

**El de la planta:** en los primeros segundos alguien entra en
vivo; la caseta niega a una persona en rojo con su motivo (la opinión del SAT de su contratista); el contratista sube una opinión NEGATIVA
que el OCR de verdad lee y la validación rechaza, con el tiempo medido en ese equipo («Rechazado en 0.5 s…»; sin OCR de verdad no se dice
tiempo); AVBA aprueba la correcta y el MISMO QR sale en verde («Acaba de entrar» en el tablero); el servicio médico da NO APTO con 145/94
(NOM-030-SSA2-2009 con los límites del médico de su planta; su contratista sólo sabe apto o no apto); el supervisor levanta «Mal uso del
EPP», llega al tablero por contratista y se cierra con su acción; la planta suspende un acceso y la caseta lo niega; «Lo vencido se
bloquea solo» con «¿Qué pasaría si…?»; el Excel en un toque; «¿Por qué AVBA?» (los 4 pilares —«Infraestructura de AVBA», somos los
programadores, mejora continua y adaptaciones en tiempo récord con dos fechas comprobables—, la información sensible, lo que ya opera y
lo nuevo, y «Lo que la plataforma hizo por su planta»); y el cierre con lo que pasó en ESA práctica, «Hablemos de su planta» (un correo a
certificaciones@avba.com.mx con la planta y la sala: `RD.CONTACTO` de `js/rd-comun.js`; WhatsApp sólo si se pone su número), «Compartir
con mi equipo» y «Ver el camino de su contratista». Cada tarjeta dice «Para su planta: …» (`gana`) y ninguna pasa de 25 palabras (las del
contratista tampoco).

**El motor:** la práctica abre con una sola carga (`history.replaceState`) y `RD.TOUR.listo()` dice cuándo ya se
puede tocar; un doble toque no se salta un paso (600 ms); un paso que ya estaba hecho avanza solo; las notificaciones («AVBA · <planta>»)
esperan a que se vea el resultado y nunca tapan la tarjeta, lo resaltado ni el resultado de la caseta, y «También por correo» sólo sale en
los avisos al proveedor que de verdad van por correo (nunca a la planta ni del servicio médico, que tampoco enseña la presión); los
avisos de la página se borran al cambiar de paso; el teclado no se sale detrás del velo ni del resultado de la caseta (`inert`); con el
teléfono acostado o en una laptop de 1100 px o más, la tarjeta va de lado; «Desliza para ver más ↓»; si el lector de documentos no está
listo (red lenta), a los 8 s sigue con la lectura de la muestra y no dice tiempo; dos pestañas con la misma práctica: «Seguir aquí».
Campos nuevos de un paso: `gana`, `msAccion`, `futuro`; del guion, `pausa` (la planta va 1.35 veces más calmada en automático).
**La portada:** la visita es el botón principal (arriba, en el héroe y al final) y precarga el lector de documentos; «Hablemos de su
planta» y «Compartir»; «Lo que está en juego» (responsabilidad solidaria, REPSE, SUA, opiniones);

**«Ya en operación» / «Nuevo»**
(`#ya-opera`: lo que ya opera en la plataforma contra lo que es nuevo; se quita completo, con su comentario); «Funciona con lo que ya
tienen» (su credencial actual «se evalúa» con una muestra; los torniquetes, también); «¿Por qué AVBA?» con «Tiempo récord»
(`#tiempo-record`: cinco funciones pedidas y publicadas el mismo día —el perfil de permisos de dispositivos y «ACCESO DENEGADO» el 17/12,
el reporte del turno médico el 16/12, el correo de carnets e incidencias y «Sustituir toda la base» el 15/12—, las fechas del historial);
«Su información no sale de nuestros servidores»; 9 preguntas de Compras, RH y TI (`#preguntas`; lo no definido, «se acuerda en el
contrato»; el proveedor de hospedaje y su ubicación se informan a TI); y «Para quien presenta» (`#presenta`).

**El modo presentador**
(`RD.presentador`: `rdemo_presentador` en el equipo, `html.rd-presentador`): sin él no se ven los atajos (`.solo-presentador`); se
enciende al crear la sala en la portada o en el menú de perfiles («Presentador» en la barra).

**La caseta:** el resultado a pantalla
completa (`data-res` ok \| mal \| rev —«EN REVISIÓN», en azul—), cada motivo en su tarjeta y sin género («venció el …», «no pasó la
validación automática»), «Tocar para continuar» y «Simular sin internet» (decide con la copia del equipo y sube lo registrado al volver:
`RD.sinRed`).

**El tablero:** «Lo que la plataforma hizo por su planta · 14 días» (`[data-hizo]`: intentos detenidos, documentos
regresados, vencimientos —sin vencidos, lo que vence pronto; nunca un 0 como logro—, no aptos, incidencias cerradas y la revisión de
AVBA «en el tiempo que se pacte», sin cifra), el cumplimiento sin «…», una tabla de contratistas e incidencias que cuadran (todas =
ingreso + área operativa).

**El sistema visual:** Inter de la propia carpeta (`../../css/fuentes/`), colores por módulo, pesos hasta 800,
iconos propios (sin emojis), nombres con mayúsculas y minúsculas («Montajes Industriales del Norte»: `RD.empresaVis`), sin animaciones
con «reducir movimiento» y el logo ligero (`img/avba-logo.png`).

**La honestidad** (lo que encontró la revisión del comité): nada de
WhatsApp como hecho, de «1 o 2 segundos», de reportes del tablero por correo (sólo las incidencias del turno y los carnets), de «servidores
privados… no una plataforma compartida de terceros» (la plataforma corre en el hospedaje que contrata y administra AVBA: «Infraestructura
de AVBA», con una base de datos propia para su planta) ni de un tiempo de revisión inventado. Pruebas: `demo_planta_pantalla_test.js` (la
visita de la planta con toques en un teléfono y en automático en una computadora, el doble toque, el lector que no termina de cargar,
ninguna notificación encima, el cierre) y `demo_portada_pantalla_test.js` (390, 768, 1280 y 1440 px, la honestidad y el modo
presentador), con las dos de antes.

**Lo que no se pudo probar aquí:** en un iPhone o un Android de verdad, frente al cliente, «Hablemos
de su planta» abriendo el correo de un teléfono y el lector de documentos con la red de la planta.

**Pendiente** (confirmar con el
usuario): el bloque «Ya en operación», el contacto (por omisión certificaciones@avba.com.mx; un número de WhatsApp si se quiere su botón)
y los ejemplos de «Tiempo récord».
**La verificación del rostro** (18/12/2026; pedido del usuario: «En el demo debemos mencionar que manejamos ingresos por Face ID que es
más seguro»).

**La decisión:** «Face ID» no se escribe en ningún lado (es una marca de Apple: el reconocimiento facial automático del
iPhone) y la demo no dice que la plataforma reconozca caras sola. Lo que ya opera es la ficha de la persona (cuidado 20, en CDU, la planta
que lee QR: con la credencial impresa de ATC no hay foto): la caseta le toma su fotografía la PRIMERA vez que entra (en un rojo no se
toma) y, desde la siguiente lectura, sale en grande para que el guardia compare el rostro; se guarda en el servidor, una vigente por
persona (la que se quita o se cambia queda en el historial; en CDU, una miniatura en los equipos de la caseta, la planta y Administración:
la base local, cuidado 22); la ven la caseta, el administrador de la planta y Administración AVBA (el servicio médico no: `descargar.php`
sólo le da `med_reporte` y `PERSONA_EN_LINEA`, el nombre y la compañía; tampoco el cliente). En la demo se llama **«Verificación del
rostro en cada ingreso»** («una credencial se presta; el rostro no»: el guardia compara o confirma; nunca un absoluto como «nadie entra con
la credencial de otro»); la comparación facial AUTOMÁTICA (al registrarlo, la selfie contra la foto de la INE con prueba de vida) sólo «se
integra si su planta lo pide» o va en «Para la operación real».

**Dónde sale:** en la portada, el 4.º sello del héroe (con su icono
`rostro`; entre 561 y 920 px los sellos van en 2×2) y el texto de arriba, el módulo «Control de accesos» («El guardia escanea el QR: si
entra, lo decide la evidencia» y «Su fotografía en grande en cada ingreso: el guardia compara el rostro»; cada módulo sigue con 3 puntos),
la franja («si entra, no lo decide el guardia; lo decide la evidencia»: lo que decide el guardia es que sea la misma persona), «Lo que está
en juego», «Ya en operación» (junto con el QR, en el primer punto: siguen 6), la pregunta «¿Y si alguien usa la credencial de otro?»
(`#faq-rostro`: la primera vez se toma, desde la siguiente se compara, si no es suya el guardia o la planta la cambian, dónde se guarda,
quién la ve —el servicio médico, el contratista y el tablero, no—, cuánto tiempo se conserva y el aviso de privacidad se acuerdan con su
planta), «Su información no sale de nuestros servidores» y la pregunta de los datos médicos (la fotografía del rostro, en los servidores de
AVBA; las de las credenciales, en la caseta), «Todo lo que incluye» (en la demostración, un retrato de muestra), «Para la operación real»,
el guion («Es su primer ingreso: la caseta le toma su fotografía y, desde la siguiente lectura, sale en grande…») y el teléfono de la
maqueta (su foto vertical, el retrato neutro).

**En la caseta**, el resultado (`pantallaResultado`) enseña la verificación del rostro según
lo que ya pasó ANTES de esa lectura (`yaPaso`: una entrada o salida suya en `E.accesos` o en la cola sin internet; lo decide
`resultadoCaseta` antes de registrar, `FOTO_RES`): **reg** (ya pasó: «Foto registrada» y «Compare el rostro con su fotografía»),
**primera** (su primera entrada o salida: «Tomada ahora», «Primera vez: se tomó su fotografía» y «En sus siguientes ingresos, el guardia
compara el rostro con ella») o **sin** (nunca ha entrado y hoy no entra: el marco vacío, «Sin fotografía», «Su fotografía se toma en su
primer ingreso»); sin persona («QR NO RECONOCIDO»), nada. La fotografía (`M.retrato`: un retrato vertical 3:4 tipo foto de credencial,
neutro —fondo de estudio gris azulado, silueta pizarra, la ropa en azul, ámbar, morado, turquesa o pizarra según la persona; nunca rojo ni
verde, nunca una cara real ni generada, sin iniciales; el peinado lo dice la letra del sexo de su CURP inventada, H corto o con raya, M
largo: con «compare el rostro» a la vista, un «Óscar» con el cabello largo se leía como otra persona—) es lo más grande del resultado (con persona el icono se achica: `.con-persona`):
168×224 en la computadora, 150×200 en una de 820 px de alto o menos, 120×160 en el teléfono, 78×104 en uno de 700 px de alto o menos (con
3 motivos y «y N más») y, con la tarjeta de la visita guiada, 96×128 (120×160 con la tarjeta de lado; 72×96 en un teléfono bajo); su
letrero va abajo, en un renglón, dentro del marco del color del estado (no tapa la foto). En la visita de la planta: la bienvenida
(«quién entra y con qué papeles, la verificación del rostro, su salud y lo que pasa en piso»), su rojo (Óscar con su fotografía
registrada: «El guardia compara el rostro; si entra, lo decide la evidencia»), «El mismo QR, ahora en verde» (la explicación principal;
Óscar ya había entrado: reg; «Nadie imprimió nada nuevo… Sale su fotografía en grande y el guardia compara el rostro» · «Para su planta:
el guardia confirma que es la misma persona: una credencial se presta; el rostro no.»), la información sensible (`visSensible`: «la
fotografía del rostro, en los servidores de AVBA») y lo que ya opera (`YA_OPERA`, 6); la suspensión (`p-susp-rojo`) también enseña su
fotografía registrada (la tarjeta no lo repite). En la del contratista: la bienvenida («La caseta: Verde o rojo con el motivo; el guardia
compara el rostro con su fotografía»), el rojo sin fotografía («Su foto no la subes tú: la toma la caseta»: el portal no la pide) y su
primer verde («En su primer ingreso la caseta le toma su fotografía; después, el guardia compara el rostro»). Pruebas:
`demo_portada_pantalla_test.js` (el sello, el módulo, «Ya en operación» con 6, la
pregunta, la información sensible, «Todo lo que incluye», el guion; ningún archivo de la demo dice «Face ID» y cada frase con «facial» dice
«automática» y «si su planta lo pide» o está en «Para la operación real»), `demo_planta_pantalla_test.js` (la bienvenida; el rojo, el
verde y la suspensión con su fotografía registrada arriba de la tarjeta, nunca «Sin fotografía» ni «Tomada ahora»; el tablero, el servicio
médico, el supervisor y la ficha, sin el retrato), `demo_tour_pantalla_test.js` (la 5.ª fila de la portada; el rojo «Sin fotografía» y el
primer verde «Tomada ahora», arriba de la tarjeta; el portal y el tablero, sin el retrato; cada tarjeta —también la espera «AVBA está
revisando…», que ahora dice «Laura, de AVBA, revisa con su lista de verificación…»—, de 25 palabras o menos) —en las dos visitas,
ninguna tarjeta dice «Face ID», «facial» ni «reconoce»— y `demo_documental_pantalla_test.js` (la persona nueva: su rojo sin
fotografía, su primer verde «Tomada ahora» y su siguiente lectura con «Foto registrada» y «Compare el rostro», sin encimarse ni
cortarse).

**Pendiente** (decidir con el usuario): si alguna planta pide la comparación facial automática (un proveedor, la prueba de vida y el aviso de privacidad de esos datos), cuánto tiempo
se conserva la fotografía, y si la ficha de la persona en el tablero de la demo también debe enseñar su retrato (hoy sólo la caseta).
