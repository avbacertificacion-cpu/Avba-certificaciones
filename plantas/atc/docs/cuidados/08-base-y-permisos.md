# Cuidado 8 · La base del personal en la caseta y los permisos (herramienta, celular, mochila, vigencia)

**Base del personal y permisos en la caseta:** la base es **sólo la del cliente** (su Excel,
cargado en Personal y permisos, o lo que se agregue ahí a mano); lo que se escanea en la caseta
son entradas y salidas y **nunca** entra a la base. El teléfono guarda una copia de la base
(`ca_padron`) y funciona sin señal. En CDU se baja **al iniciar sesión** (con los avisos y las fotografías: la base local, cuidado 22; en ATC, al abrir la caseta, como antes) y se actualiza al abrir la caseta, al volver la señal y **cada minuto**
con la consulta de los avisos de 16 h (`ACCESOS_ALERTAS_16H` trae `padron_version`
«base.permisos»): baja sólo si cambió, y si sólo cambiaron los permisos baja sólo los permisos
(`PADRON_CAJA` con `solo_permisos`); así un permiso que agrega otro guardia llega a los demás
teléfonos en menos de un minuto (la misma consulta trae las observaciones abiertas: cuidado 16).

**Datos móviles:** las respuestas de más de 1 KB van con gzip
(`respuesta()` en `helpers.php`); la lista del turno en curso se arma en el equipo con su copia (`ACCESOS_COPIA`, sólo lo
nuevo cada 30 s); el historial (`LISTAR_ACCESOS`, con `pulso`) y las tomas del
servicio médico (`MEDICO_LISTAR`) llevan `firma`: si no cambió, el servidor sólo responde
`sin_cambios` (unos 100 bytes). Las fotos de credenciales no se suben (ver 7).
`api_datos_test` mide lo que viaja (1,200 personas: la base 7 KB comprimida).
**¿Tiene entrada?** El teléfono guarda lo último de cada persona de todas las casetas
(`ca_accesos_movs`: clave → ['E'|'S', hora], últimas 48 h). La misma consulta de cada minuto
manda `movs_desde` (el último id que tiene) y baja sólo las lecturas nuevas
(`ControlAccesos::movimientos`, unos 30 bytes cada una); cada 6 h, o la primera vez, lo último de
cada quien. Al escanear una SALIDA la confirmación (y la lectura continua) dice «Entró a las 06:10 ·
2 h dentro» o «⚠ Sin entrada registrada»; en una ENTRADA, «⚠ Ya tenía entrada a las … sin salida».
Funciona sin señal con lo último que bajó (`previo`, `textoPrevio` en `accesos.html`).

**Permisos muy a la vista** (pedido del
cliente): en la confirmación de ENTRADA/SALIDA, un renglón por permiso con la **foto del equipo** en grande (o, si no
tiene o no hay señal para bajarla, su **icono grande**), lo que dice el permiso y su vigencia (`htmlPermisosHecho`; en
rojo y con «VENCIDO» si venció); de una **herramienta o material** (pedido del usuario: «que aparezca qué herramienta o qué
material sacan… una manguera hidráulica… y la foto»; `esHerramienta`) lo primero del renglón es QUÉ es («MANGUERA HIDRÁULICA»),
abajo «Herramienta o material autorizado» y cuándo se autorizó («Autorizado hoy a las 12:30 · quién»: `cuandoAutorizado`); en la
lectura continua va como renglón «🔧 MANGUERA HIDRÁULICA» (también a la app nueva) y en «Última credencial leída», en grande;
«qué es» es **opcional** (el usuario: «no debe ser obligatorio… si es herramienta común, se habilita esa casillita y que muestre
todo»): sin él, el renglón dice «HERRAMIENTA O MATERIAL» con su foto y cuándo se autorizó (`deHerramienta`); en «Última credencial leída», un cuadro por clase de permiso con su icono
(`htmlPermisosGrandes`, `clasesDePermiso`: herramienta, celular, computadora, tablet —se reconoce por lo que dice el
permiso—, radio —también un «Otro» de antes cuyos datos dicen radio: `tipoVisto`— y otro) y cada permiso con sus dos fotos (`htmlPermisoCaseta`). En la lectura continua la página manda a la app `grande`
(los iconos) y `grandeTexto` (el letrero): la app que responde `grande: true` en `disponible()` los pinta en grande en su
panel; a la anterior le llegan como renglones, igual que antes. «Cargar permisos» pone las tablets con las computadoras
y los radios en su propio tipo (`tipoDeEquipo`; las herramientas, en singular o plural: taladro, pinzas, desarmador, martillo, esmeriladora, escalera…).

**En CDU, sólo iconos muy grandes** (regla `tarjeta.permisosVisual`; pedido del usuario: «al escanear el QR aparezca en la pantalla iconos muy grandes de permiso, o sea, computadora, celular, pantalla… En el ingreso no necesito información específica como series, modelos… Solo en el acceso necesito que sea muy visual»): la confirmación de ENTRADA/SALIDA, «Última credencial leída» y la pantalla completa de la tableta sola enseñan un cuadro grande por clase de equipo (`htmlPermisosVisual`, `.pmv`; en `js/lector-qr.js`, `permisos` → `.lqr-p-pm`: CELULAR, COMPUTADORA, TABLET, **PANTALLA** —un monitor, `esPantalla`; no la «pantalla facial»—, RADIO, HERRAMIENTA con lo que es, OTRO), «×2» si son varios y «VENCIDO», sin serie, modelo ni fotos (siguen en «Buscar persona» y en Personal y permisos); quien no tiene, «🚫 SIN PERMISOS DE EQUIPOS». ATC, como siempre. Prueba: `permisos_visual_pantalla_test.js`.

**Permiso de mochila** (sólo CDU, regla `tarjeta.permisosExtra` `["MOCHILA"]`; pedido del usuario: «Hay que agregar permiso de mochila»): un tipo más (`Personal::TIPOS_DE_PLANTA`; `Personal::tipos()` lo pone antes de «Otro» sólo donde la regla lo pide y es lo que responden `PADRON_LISTAR`/`PADRON_CAJA` en `tipos`), con su cuadro grande «MOCHILA» (`SVG_PERM.MOCHILA`) y 🎒; lo da también el guardia (no es electrónico): el botón «🎒 Mochila» de «Agregar permiso» (`data-extra`, `permisosExtra()`) y la casilla de Personal y permisos (`[data-extra=MOCHILA]`, la enseña `tiposDelServidor`); un «Otro» que dice mochila se ve como mochila (`tipoVisto`) y en «Cargar permisos» «mochila», «backpack» o «morral» quedan como mochila (`tipoDeEquipo`). En ATC el tipo no existe (`PERMISO_AGREGAR` lo rechaza) y nada cambia. Al leer: nombre de la base, sus observaciones y sus permisos en la confirmación (dura 5.5 s con
observaciones o permisos; 3.5 s con otro aviso) y en «Última credencial leída», o «no está en la base». El guardia agrega
un permiso con **dos fotos obligatorias, la del permiso (pase o resguardo) y la del equipo**, desde esa tarjeta (el
servidor no exige la del equipo, para no atorar lo que quedó en la cola de la página anterior).

**Varios equipos de la misma
persona de una vez** (radio, celular, computadora…; pedido del usuario): una sola foto del pase y, por equipo (`#perm-eqs`,
«+ Agregar otro equipo», hasta 8; «Quitar»), su tipo, **su foto** (obligatoria en la caseta; la del equipo 2 en adelante con
`#perm-archivo-extra`) y sus datos; se guarda **un permiso por equipo**, cada uno con la foto del pase y la suya, como si se
hubieran hecho uno por uno (juntos a la cola: `sinEnviar`), con un solo aviso y «Deshacer» para todos. Va por la **misma cola**
que los registros (`clase: 'permiso'`, acción `PERMISO_AGREGAR`, confirmado por
`ACCESOS_EXISTEN`); en las listas sólo cuentan los registros (`esRegistro`). La base es
de datos reales: **nunca** al repositorio; las pruebas usan personas inventadas.

**En CDU, el auxiliar también da los de
dispositivos electrónicos** (celular, computadora o tablet, radio u otro; uno por uno o con la lista de Excel, desde su página:
cuidado 30).
**Un permiso a un ID que no está en la base** (sólo ATC; pedido del usuario: «En control de acceso para ATC necesito poder
ingresar un ID aunque no exista en la base de datos y agregarle un permiso de algún dispositivo o herramienta»): el permiso va
por su ID (`personal_permisos.clave`), esté o no en la base, y la caseta lo enseña al leer esa credencial (con «no está en la
base»). Se da sin leer la credencial desde «Buscar persona» → el ID → «+ Agregar permiso» (la caseta, Administración y la planta)
y en Personal y permisos (buscar el ID, «Permisos de IDs que no están en la base», `?id=`), donde también se ven y se quitan; si
la persona llega después en el Excel, sus permisos se quedan con ella. En CDU (los IDs los pone AVBA) nada de esto cambia.
**Quitar un permiso o cambiar su vigencia** (ATC y CDU: regla `permisosEditables`, true en `api/accesos-tarjeta.json`; pedido del
usuario: «En ATC necesito ver el tema de los permisos para poder quitar o que los guardias puedan quitar un permiso de teléfono o en su
defecto modificar la vigencia» y, el 12 de diciembre de 2026, «En Cdu también se debe poder modificar el permiso de dispositivos, en
cualquier perfil de los que gestionan eso»: CDU la tenía en false y se quitó de su archivo): el guardia quita **cualquier** permiso (antes, sólo los que él
agregó en sus primeras 18 h; Administración y la planta, todos, como siempre) y, con Administración y la planta, **cambia su vigencia**
(`PERMISO_VIGENCIA`): otra fecha, una que ya pasó (el permiso queda vencido y la caseta lo enseña en rojo) o «Sin fecha». En la caseta,
en cada permiso de «Buscar persona» y, en ATC, de «Última credencial leída», «📅 Cambiar vigencia» y «Quitar permiso» (pregunta antes;
el equipo fijo —en CDU, la tableta «Siempre ENTRADA/SALIDA»— no los tiene; en CDU «Última credencial leída» sigue sólo con los iconos
grandes y trae «📅 Cambiar vigencia o quitar ›», que abre «Buscar persona»); en Personal y permisos, «📅 Cambiar vigencia» junto a «Quitar». Con internet. Todo queda en el historial:
quién lo quitó (`quitado_por`) y cada cambio de vigencia (`personal_permisos_cambios`: antes, ahora, quién y cuándo), y el permiso
dice «Vigencia cambiada … · quién (antes: …)». Las demás tabletas lo saben en menos de un minuto (cambia la versión de los permisos).
Una planta lo apaga poniendo la regla en false en su `tarjeta`. Pruebas: `api_permisos_editar_test.mjs`,
`permisos_editar_pantalla_test.js` (con `plantas.sh`).
