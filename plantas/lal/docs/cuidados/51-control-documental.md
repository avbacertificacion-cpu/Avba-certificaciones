# Cuidado 51 · El control documental de contratistas (Gemini, invitaciones, QR de cada persona)

> **En LAL** la lista que pone el botón es la del cliente, de 8 documentos, y los de la empresa pueden traer a su personal: cuidado 64. Donde abajo dice «la lista típica (16)», es la de TMZ.

**El control documental de contratistas (TMZ, fase 1): las empresas suben sus documentos y AVBA los revisa** (pedido del usuario,
21/12/2026: «todo lo que ya tenemos inclusive el control documental»; sus respuestas: un **módulo real, por fases**, la **revisión la hace
AVBA**, la base del personal **saldrá del control documental** y la lista de documentos la pasará el cliente; «Adelante» para empezar la fase 1
mientras la reúne; `api/Documental.php`, `documental.html`, `proveedor.html`, `js/documental.js`).

**Sólo en TMZ** (regla `documental` de
`api/plantas/tmz.json`): en ATC y CDU no existe (el servidor responde «En esta planta no está el control documental», los perfiles no se
ofrecen y el menú no cambia).

**Es otro módulo, no la demo** (cuidado 45: la demo sigue igual, con sus datos inventados).

**Cómo se usa:**
1) Administración AVBA (menú → «Control documental») define **los documentos que se piden** —de la empresa o de cada persona; los de una
actividad de riesgo («Trabajos en altura») sólo a quien la hace; cada uno con su vigencia: no vence, trae su fecha de vencimiento o vale un
tiempo desde su fecha— o pone **la lista típica** (16) mientras llega la del cliente; 2) da de alta a cada **empresa** con su cuenta (usuario y
contraseña: se dan en persona) y los correos donde le llegan los avisos; 3) la empresa entra con su cuenta en su teléfono y llega a **su portal**
(`proveedor.html`): registra a su personal (nombre, CURP —se revisa al escribirla con su último número—, NSS opcional, puesto y sus trabajos de
riesgo) y **sube cada documento con la cámara o en PDF**, con su fecha o hasta cuándo vale; se manda en partes (con poca señal, sólo lo que
falta); 4) **la revisión documental de AVBA** (perfil REVISOR; también Administración) tiene la fila «Por revisar», ve las hojas en grande y lo
que escribió la empresa y **aprueba** (con la fecha y el vencimiento que dice el documento), **observa** (se puede corregir) o **rechaza** (no
es lo que se pide) con su motivo —7 de un toque o escrito—; 5) al observar o rechazar, **a la empresa le llega el aviso por correo** (el de
certificaciones@avba.com.mx, cuidado 43; si falla, lo ve en su portal) y en su portal ve el motivo con «Corregir: subir otro». Cada documento
dice cómo está (falta, en revisión, observado, rechazado, vigente, por vencer —15 días antes— o vencido) y un aprobado sigue contando mientras
su renovación se revisa.

**Lo que se cuida:** el proveedor sólo ve lo de su empresa (también `descargar.php`); una CURP no se repite entre
empresas; con un documento aprobado el proveedor ya no cambia el nombre ni la CURP de esa persona; dos revisoras a la vez no aprueban el mismo
documento dos veces; lo que se subió no se borra (queda en el historial; sólo se quita lo que todavía no se revisa); las cuentas de los
proveedores no se crean ni se cambian en Cuentas (sólo en su empresa). Las hojas viven en `uploads/accesos/documental/` (cerrada al acceso
directo: traen INE, altas del IMSS…). La vista previa de los perfiles (TMZ) tiene 🗂️ «Ver como la revisión documental» y 🏢 «Ver como un
proveedor», sin cambiar nada. Pruebas: `api_documental_test.mjs` y `documental_pantalla_test.js` (con `tests/referencia/plantas.sh`: ATC y CDU sin el módulo, la lista típica y un documento de una actividad, la empresa con su cuenta, el portal
en un teléfono de 390 px —registrar a una persona, la CURP mal y bien, la INE con 2 fotos achicadas en el teléfono, un PDF, quitar—, la
revisión en una computadora —observar con un motivo, aprobar con su fecha— y en un teléfono, el aviso por correo, «Corregir», las descargas, las
cuentas y la vista previa).

**Fase 2: el carnet y la caseta** (el usuario, 21/12/2026:
«Adelante»; lo que pidió para la demo: «los clientes podrán descargar su propio QR de ingreso… aun cuando no tengan la información completa,
pero se les negará el acceso»; `Documental::sincronizar`, `Requisitos::estadoDocumentos`): **al registrar a una persona recibe su carnet
«TMZ-0001»** (el siguiente número, nunca se repite: `doc_personas.codigo`, `ca_ajustes.doc_carnet_ultimo`, con candado) y **entra sola a la
base del personal** (su nombre, su empresa y su puesto, a nombre de «CONTROL DOCUMENTAL») con sus documentos como sus requisitos de ingreso:
los suyos (los de sus actividades) y los de su empresa («… (DE LA EMPRESA)»), cada uno al día, falta, en revisión, por corregir o rechazado,
con su vencimiento (`q.dc`). Se pone al día sola cada vez que algo cambia (registrar, editar, dar de baja, subir, quitar, revisar, cambiar la
lista o la empresa) y las tabletas lo reciben en menos de un minuto.

**La caseta** (`estadoDocumentos`, la MISMA regla en el servidor y en
`accesos.html`: `requisitos_paridad_test.mjs`): al leer su carnet en una ENTRADA, si le falta algo, está en revisión, por corregir, rechazado
o vencido, **ROJO «ACCESO NEGADO · ⛔ DOCUMENTOS: NO PUEDE ENTRAR»** con lo que falta (los suyos, hasta 5, y los de su empresa en un renglón:
«SU EMPRESA: 8 DOCUMENTOS PENDIENTES»; «Buscar persona» los dice todos: `lineasRuta`), **sin registrar su entrada**, y el intento queda en las
incidencias una vez cada 2 min («Intentó entrar sin sus documentos al día»: el mismo camino de la ruta crítica, cuidado 26); su SALIDA sí se
registra. Aprobado todo, **su MISMO carnet entra en verde** («✔ Documentos: N al día»; lo que vence dentro de los días de aviso de cada
documento, con ⚠). Igual en la tableta sola, sin internet (la copia del equipo), «Buscar persona» y «VALIDAR PERSONA». Dado de baja o con su
empresa desactivada, no entra (lo dice). El personal de AVBA no está exento de sus documentos (sólo de la ruta crítica, cuidado 28).

**Esos
carnets son del control documental**: «Cargar Excel» no los carga («es del control documental»), Personal y permisos no los cambia ni los
quita (`Personal::TXT_DOCUMENTAL`, `Planta::idDocumental`) y «Reemplazar» o «Sustituir» no los sacan.

**El portal** dice de cada persona su
carnet y «✔ Puede entrar a la planta» o «⛔ Todavía no entra» con lo que le falta, y arriba «N/M Personas que pueden entrar»; «🪪 Imprimir
carnets (N)» y «🪪 Imprimir su carnet» abren `carnets.html` con los de su empresa (el proveedor sólo ve los suyos, ni por fechas ni por
empresa; sin el PDF del servidor ni el correo: imprime con el navegador); la revisión imprime los de todas. Pruebas:
`api_documental_carnets_test.mjs` y `documental_carnets_pantalla_test.js`.

**Fase siguiente:** el tablero del cliente (la revisión
automática ya está, con Gemini: abajo).

**Lo que no se pudo probar aquí:** los teléfonos reales de los proveedores (la cámara, la galería, un iPhone con fotos HEIC) y el correo real.

**Pendiente:** la
lista de documentos de Quantum (se cambia en la pantalla, sin tocar código).
**Lo que hace el administrador de la planta, los accesos por correo, el QR y Gemini** (22/12/2026). **1) El administrador de la planta**
(pedido del usuario: «Afina todo. el administrador de planta también debe poder crear clientes y subir documentación o en su defecto marcar
como que si cumple con la documentación aún cuando no se suba»): en su menú, «Contratistas y sus documentos»: da de alta a cada empresa, registra
a su personal, sube por ella y, si ya cumple y no hay archivo, la marca «✔ Sí cumple» (un documento, una persona o todo lo que falta; con hasta
cuándo vale y cómo lo sabe, opcionales). La marca **cuenta igual que un documento aprobado, también en la caseta**: por eso siempre se ve
«✔ Cumple, sin archivo» con quién y cuándo la puso, se quita cuando se quiera y sólo la ponen el administrador de la planta y Administración
(la empresa y la revisión, no). Lo que él sube también lo revisa AVBA. No revisa documentos ni cambia la lista de lo que se pide.
**2) La invitación lleva su usuario y su contraseña** (pedido del usuario: «se debe enviar un usuario y una contraseña para que puedan ingresar
a la plataforma… El usuario y la contraseña deberá generarse automáticamente, preferentemente utilizando para el usuario alguna parte de la
empresa… sin tantas complicaciones. La contraseña puede ser aleatoria»): se escribe el correo y el nombre de la empresa; el sistema crea su
empresa y su cuenta (usuario «montajes», contraseña «k7mp-4rtx-9hqe») y le manda las dos con la dirección del portal, desde
certificaciones@avba.com.mx (cuidado 43). Quien invita las ve en ese momento (para mandarlas por WhatsApp si el correo no llega) y nunca más: la
contraseña no se guarda; «Reenviar» le pone otra. Al entrar, su portal le pide poner la suya y le dice por dónde empezar.

**El enlace público de
antes (`invitacion.html`, `X-Invitacion`) ya no existe**: ese archivo se quitó del servidor a mano (el despliegue no borra).
**3) El QR con sólo nombre y puesto** (pedido del usuario: «podrá descargar el QR de su personal una vez que haya llenado los datos básicos:
nombre, puesto y yo creo que sería todo… Obviamente el ingreso se le negará si no tiene toda la documentación o si no ha sido validada»): al
registrar a una persona sale su QR para descargarlo o compartirlo; la caseta le niega la entrada (rojo, con lo que falta) hasta que todo esté
aprobado.

**Un QR nunca pasa a otra persona** (la propuesta que pidió: «si ya imprimí el QR de Pedro y pongo el de alguien más, probablemente
si no lo reimprimo va a aparecer Pedro con otro QR»): el número es de la persona, no del renglón. Corregir su nombre («Pedro Ramires» → «Pedro
Ramírez») conserva su QR; escribir el de alguien más no lo cambia: el sistema lo detecta y pregunta, el QR de Pedro **deja de servir para
siempre** (la caseta, rojo: «PEDRO… DADO DE BAJA… SU QR YA NO SIRVE», aunque esté impreso) y la persona nueva recibe otro número, sin heredar sus
documentos. Dar de baja apaga el QR; «Reactivar» le regresa el mismo. Con documentos aprobados, la empresa ya no cambia el nombre ni la CURP.
Además, la caseta enseña la fotografía de la persona (cuidado 20). El nombre nuevo se compara con **todos** los que ha tenido ese QR (tabla
`doc_nombres`; empiezan de nuevo cuando AVBA o la planta dicen «es la misma») y también si está dado de baja: ni varias correcciones seguidas
ni «editar y Reactivar» se lo pasan a otra persona. Con la lista de documentos vacía **nadie entra** («AVBA todavía no define los documentos que se
piden», `BD_LISTA`). **4) Gemini lee cada documento** (pedido del usuario: «Debemos conectar la API
de Gemini para que analice los documentos de manera automática»; `api/Gemini.php`): al terminar de subirlo, Google lo lee y el servidor lo
compara con lo registrado —que sea el documento que se pidió, que se lea, el nombre, la CURP, el NSS, el RFC, su fecha, si ya venció, si la
opinión es positiva o el médico dice apto— y lo dice en palabras a la empresa y a la revisión («✖ Ya venció: es del 17/11/2025 y vale 3 meses»).
**Empieza en «Sólo avisa»**: AVBA decide. Administración puede pasar a «Regresa lo que está mal» (con su motivo y su correo; la empresa puede
«Pedir que lo revise AVBA») o a «…y aprueba lo que está bien» (pregunta antes: una aprobación equivocada deja entrar). Es una ayuda y se puede
equivocar.

**La clave** se saca en Google AI Studio **con la facturación activada** (sin ella, Google puede usar lo que se le manda) y se pega
en el menú → «Inteligencia artificial» (`gemini.html`); sin clave todo funciona igual, a mano.

**El modelo nunca se queda viejo** (pedido del
usuario, 22/12/2026: «Gemini normalmente cambia los nombres de sus modelos, y con eso ya me ha pasado que anteriormente no funciona. Vamos a
utilizar algún modelo básico y vamos a hacer el de paga»; en el Sistema de Gestión el nombre está en su `config.php`): la lista se le pide a Google,
el básico automático es el de omisión, cada modelo se prueba con un documento de ejemplo antes de usarse y, si Google retira uno, se cambia solo y
queda el aviso.

**Para «Todo cuadra» el nombre del documento tiene que ser el registrado** (la misma razón
social o la misma persona): uno parecido, a nombre de otra empresa aunque el RFC coincida (el RFC lo puede escribir la empresa), sin resultado
claro, incompleto o cuyo propio vencimiento es antes, queda para una persona. Lo que se regresa solo manda a lo más 6 correos por hora y 20 por
día a cada empresa (`AVISOS_HORA`, `AVISOS_DIA`; el aviso queda `tope` y lo ve en su portal). En «Por revisar», el documento abierto no cambia
aunque la fila se mueva (`R.d`, `seguirRev`): si se decidió solo mientras se veía, lo dice y ya no deja aprobarlo.

**Privacidad:** las hojas (INE, altas del IMSS) se mandan a Google: hay que decirlo en el
aviso de privacidad; a Google no se le dice de quién debería ser el documento.

**La demo** (cuidado 45) dice «Su información no sale de nuestros
servidores»: con la lectura automática encendida, para los documentos de los contratistas ya no es cierto (decidir con el usuario cómo decirlo
antes de presentarla). Pruebas: `api_documental_planta_test.mjs`, `api_documental_invitacion_test.mjs`, `api_documental_qr_test.mjs`,
`api_documental_ia_test.mjs`, `documental_planta_pantalla_test.js`, `documental_invitacion_pantalla_test.js` y
`documental_ia_pantalla_test.js` (con un servidor de correo y un Gemini de prueba).

**Lo que no se pudo probar aquí:** Gemini de verdad (qué tan
bien lee una INE tomada con un teléfono: por eso empieza en «Sólo avisa»), el correo real y los teléfonos de las empresas.

**En La Laguna**, lo que cambió con la revisión del 30/12/2026 está en [72](72-la-revision-de-punta-a-punta.md): quién entra, cómo se decide, la llave de cada hoja y los correos.
