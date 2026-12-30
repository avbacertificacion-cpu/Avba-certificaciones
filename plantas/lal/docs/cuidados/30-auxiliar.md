# Cuidado 30 · El perfil Auxiliar

> **En La Laguna no existe** (no está en `perfiles`): su trabajo es subir el Excel, y aquí no se sube (cuidado 61).

**El perfil «Auxiliar»: sube el Excel de la base del personal (y da permisos de dispositivos electrónicos)** (pedido del usuario: «necesito poder crear un usuario que sea
auxiliar, es decir, ese usuario solo podrá entrar a la pestaña para subir el Excel»; `cargar-base.html`, `js/carga-base.js`,
`api/Personal.php`).

**Sólo en CDU** (como el supervisor: `perfiles` de `api/plantas/cdu.json`, `Auth::ROLES_DE_PLANTA`); en ATC el
perfil no existe y nada cambia.

**Qué ve:** al iniciar sesión (o al abrir cualquier otra página: el menú, la caseta —la app de CDU
abre ahí—, Personal y permisos, el tablero) llega a su página: la tarjeta «Actualizar la base desde SharePoint» (el enlace, que
también puede cambiar) y «Cargar Excel» con la **revisión completa** de siempre —también «Es la misma persona que el renglón…» (las
ligas, que exigen el nombre casi igual: las puede aprobar y queda en el historial quién y qué)—, «Cambiar mi contraseña» y «Salir».
**«Es la misma persona» de un carnet detenido SÍ la aprueba** (pedido del usuario, 14/12/2026: «Vamos a habilitar la aceptación de
cambios en el perfil auxiliar. Es decir, si no coinciden los nombres y esa persona determina que son el mismo individuo, deberá poder
aceptar ese cambio antes de cargar la base»; antes no, porque la revisión advirtió que acepta cualquier par de nombres y le pasa el
carnet impreso —con su fotografía, sus permisos y su veto— a quien diga el renglón): su renglón trae la casilla, como a Administración,
y el servidor toma su `misma_persona` sólo si los dos nombres siguen siendo los de la revisión. Para revisarlo, «Últimas cargas de la
base» dice quién la aprobó —«(auxiliar)»—, el carnet y los dos nombres. La copia de Drive sigue sin aprobarla sola.
**No** la casilla de Administración para marcar a muchos «no viene», ni la copia de Drive, ni imprimir QR (al cargar con IDs nuevos
dice «Administración AVBA imprime los QR…»).

**Un solo código:** la revisión y la tarjeta de SharePoint salieron de `personal.html` a
`js/carga-base.js` (con `css/carga-base.css`), con los mismos ids; `personal.html` lo usa igual (sus pruebas siguen pasando).

**El
servidor manda:** una lista blanca en `api/index.php` (SESION, CAMBIAR_MI_CONTRASENA, SP_ENLACE, SP_ENLACE_GUARDAR, PADRON_IMPORTAR,
APP_DIAGNOSTICO; después, los carnets de ingreso —CARNETS_INGRESO, cuidado 41— y su PDF y su correo —CARNETS_PDF, CARNETS_CORREO
y CORREO_DESTINOS, cuidado 43—; lo demás, 403), `Personal::puedeCargar` en la carga y en SharePoint y **`descargar.php` con una
lista blanca por perfil** (el auxiliar no baja nada —desde el cuidado 43, sólo el PDF de los carnets de ingreso—: antes un perfil
nuevo podía bajar por su id fotos de permisos, de credenciales y de incidencias; los demás perfiles bajan lo mismo que antes).

**Sus guardas** (la revisión las dice en rojo, `#imp-bloqueo`, sin «Cargar a la base»;
el servidor tampoco lo acepta; Administración y la planta, como siempre): un Excel **más viejo** que el último que se cargó
(regresaría los requisitos, el IMSS y el SUA), uno **sin la fecha** en que se guardó (un .csv: así no se sabe si es viejo), uno que
**no es la base de ingreso** (con IDs automáticos, una lista de sólo nombres le pondría un ID nuevo a cada uno), la **primera carga**
(base vacía), **demasiadas personas nuevas** de golpe (más de max(30, 10 % de la base): la regla de la copia de Drive) y un Excel que
dice que se guardó **después de la hora de ahora** (más de 10 min, `GUARDADO_FUTURO_S`: la fecha la escribe el propio archivo; una así
tampoco se anota como la del último cargado, para nadie, y la anotada nunca pasa de la hora de la carga —revisión: con +23 h dejaba ~1 día
bloqueados al auxiliar y a la copia de Drive—) y **la hoja ordenada o con renglones movidos** (los números del carnet cambiaron de
persona, cuidado 18).

**Un cambio de empresa hacia o desde una exenta** (AVBA, cuidado 28) de quien ya está
en la base no lo carga el auxiliar (el renglón no se carga: «pasaría a ser personal de AVBA: entra en verde aunque le falte algo, también
sin IMSS ni SUA») y la copia automática de Drive lo deja para revisar (tipo `exenta`); un carnet viejo ligado tampoco cambia así de
empresa (revisión: «AVBA INSPECTIONS» en el Excel dejaba entrar en verde a alguien sin IMSS ni SUA). Editar otras celdas del Excel (el
IMSS, el SUA, la salud) es inherente a subir la base: para revisarlo, el historial dice quién cambió de color con cada carga.

**El
historial** (tabla `personal_cargas`, también de Administración, la planta y las copias de Drive; en ATC, desde que una cuenta puede subirlo: cuidado 55): «Últimas cargas de la base» en
Personal y permisos dice cuándo, quién —«(auxiliar)»—, de dónde (Cargar Excel, archivo de SharePoint, copia de Drive), cuándo se
guardó el Excel y qué pasó (nuevas, con cambios, requisitos, IDs nuevos con «Imprimir sus QR», «misma persona» y ligas aprobadas);
el archivo no se guarda (trae NSS e IMSS).

**Lo que la revisión le enseña:** no ve la lista del personal, pero la revisión sí le dice
nombres, empresas y cargos de la base y el color en la caseta con su motivo («SIN IMSS · SIN SUA») de quien cambia, no se carga o ya no
viene en su archivo —también de quien no viene: con un Excel de un solo renglón, a todos los que tienen requisitos (revisión)—; no ve
permisos, fotos ni la salud en detalle. Los textos lo dicen así (`api/VistaPrevia.php`, `#nota-aux` de Cuentas).
**Permisos de dispositivos electrónicos** (pedido del usuario, 16/12/2026: «el perfil de auxiliar deberá poder asignar permisos de
dispositivos electrónicos»; `Personal::auxiliarPermisos`, `TIPOS_AUXILIAR`, `fueraDeAuxiliar`, `permisosPersona`): en su página, la
tarjeta «📱 Permisos de dispositivos electrónicos» (`#c-perm` de `cargar-base.html`): busca a la persona por el número de su carnet
o su nombre (`PERMISOS_PERSONA`: las coincidencias de toda la base —el carnet exacto primero: `coincidencias` pone antes a quien tiene
ese número completo, «0001» = AVBA-0001 antes que el AVBA-1000; también en la impresión de carnets y QR— y la persona con sus permisos
vigentes, de todos los tipos, sin fotos), le da uno (`PERMISO_AGREGAR`: **celular, computadora o tablet, radio u otro dispositivo
electrónico**; las fotos del pase y del equipo son opcionales, como para Administración; queda con su nombre y `origen` «auxiliar»,
que Personal y permisos dice «(auxiliar)» y el Excel de la base «Auxiliar») y carga la lista de Excel (`PERMISOS_IMPORTAR`, la misma
revisión de «Cargar permisos»: sólo los renglones de dispositivos electrónicos; un «taladro» no se carga, «No es un dispositivo
electrónico…»; tampoco escrito en plural o con otro nombre —«pinzas», «desarmadores», «martillo», «esmeriladora»—; lo que también es electrónico —«memoria
USB», «llave USB»— entra como «Otro»).

**El servidor manda:** herramienta,
material, mochila o un «Otro» que dice herramienta, material o mochila (y no es electrónico) responde `SOLO_ELECTRONICOS` («El auxiliar
sólo da permisos de dispositivos electrónicos…»); sólo a quien está en la base del personal («El carnet AVBA-0999 no está en la base del
personal: búscalo por su carnet o su nombre.»); quita sólo los que él dio, en sus primeras 18 horas (como cualquiera: `filaPermiso`), y
**no cambia vigencias** (`PERMISO_VIGENCIA`, 403). La caseta lo recibe como cualquier permiso (cuidado 8: en menos de un minuto). En la
vista previa, buscar y la revisión de «Cargar permisos» se ven; guardar, no. (Para una cuenta que SÓLO haga esto, en todas las plantas y quitando cualquiera de esos permisos, está el perfil «Permisos de dispositivos electrónicos»: cuidado 47; la tarjeta es el mismo código, `js/permisos-dispositivos.js`.)
**Vista previa** (cuidado 23): el 9.º perfil, 📤 «Ver como el auxiliar»; la revisión se ve (también como la planta) y «Cargar a la
base» no. Medido con las bases reales (sólo en local): con la 3_24 cargada por Administración, el auxiliar revisa y carga la 3_32
(0 nuevas; 12 con sus requisitos al día) y revisa la 3_37 (11 nuevas, 2 con cambios) sin bloqueo; la 3_24 otra vez, más vieja: bloqueada.
Pruebas: `api_auxiliar_test.mjs` (con `plantas.sh`: ATC sin el perfil, lo permitido, las guardas, los permisos de dispositivos —buscar,
dar, lo que no puede dar, quitar el suyo y no el de otro, la lista de Excel—, 54 acciones con 403, `descargar.php` 403 en todo, el
historial y la vista previa) y `auxiliar_pantalla_test.js` (Cuentas, el inicio de sesión, cada petición de la página en su lista blanca,
«Es la misma persona», el Excel viejo, los permisos de dispositivos con su foto, quitar y «Cargar permisos desde Excel», las otras
páginas, la contraseña, «Salir», el historial con «(auxiliar)», la vista previa y 390 px sin moverse de lado).

**Lo que no se pudo probar aquí:** el iPhone real del auxiliar (el selector de archivos y
SharePoint, como en el cuidado 27).

**Pendiente** (confirmar con el usuario): si debe ver en la revisión los nombres y el color de quien no viene en su archivo (hoy sí;
la otra opción es recortarle `hoy`/`hoy_por` y `ya_no_vienen`).
