# Cuidado 47 · El perfil «Permisos de dispositivos electrónicos»

**El perfil «Permisos de dispositivos electrónicos»: una cuenta que sólo busca a la persona y le da o le quita esos permisos**
(pedido del usuario, 17/12/2026: «Necesito crear otro tipo de usuario para ATC. Esta persona solo podrá dar de alta o de baja
dispositivos electrónicos. Realizar una búsqueda. Y de ahí asignar los permisos o quitarlos. Creo que ya tenemos algo así. CDU verifica
y si no hay que implementarlo»; perfil `DISPOSITIVOS`, `dispositivos.html`, `js/permisos-dispositivos.js`, `api/Personal.php`).

**Lo
que había en CDU:** el auxiliar (cuidado 30) ya daba estos permisos, pero también sube el Excel de la base e imprime los carnets, sólo
quita los suyos en sus primeras 18 horas y no existe en ATC: no había un perfil que hiciera sólo esto.

**En todas las plantas** (un
perfil general, como el cliente; cada planta con sus cuentas): Administración AVBA lo crea en Cuentas.

**Qué hace:** al entrar llega a
su página (también si abre el menú, la caseta —la app abre ahí—, Personal y permisos o el inicio de sesión): busca a la persona por su
ID (en CDU, el número del carnet: «0001» o «AVBA-0001») o por su nombre mientras escribe; ve sus permisos vigentes —todos, también los
de herramienta, para saber qué trae— con la foto del equipo y la del pase (tocarlas las abre en grande); **le da** un permiso de
celular, computadora o tablet, radio u otro dispositivo electrónico (las fotos son opcionales, como para Administración; queda a su
nombre, con el origen «permisos de dispositivos») y **le quita** cualquier permiso de ésos, lo haya dado quien lo haya dado y a
cualquier hora (en el historial queda quién lo quitó). En ATC, también a un **ID que no está en la base** («ID 00999 · Ver o agregar sus
permisos»: cuidado 8; si la persona llega después en el Excel, sus permisos se quedan con ella); en CDU, sólo a quien está en la base
(los IDs los pone AVBA).

**Qué no hace** (el servidor manda; lo demás responde 403 «Esta cuenta sólo da y quita permisos de
dispositivos electrónicos.»): herramientas, material, mochilas o un «Otro» que no es electrónico (ni darlos —`SOLO_ELECTRONICOS`— ni
quitarlos), cambiar la vigencia (la caseta o el administrador de la planta; o lo quita y lo vuelve a dar), cargar la lista de Excel,
la caseta, la lista del personal ni el tablero; de `descargar.php`, sólo las fotos de los permisos; sin llave de subida (necesita
internet). Las tabletas de la caseta lo saben en menos de un minuto (cambia la versión de los permisos). Un «Otro» cuenta como
electrónico si lo dice (cámara, bocina, memoria USB, laptop, radio…) o si lo dio el auxiliar o este perfil: unas «PINZAS DE PRESIÓN»
escritas como «Otro», no.

**Vista previa** (CDU, cuidado 23): el 10.º perfil, 📱 «Ver como el de permisos de dispositivos».

**El mismo
código del auxiliar:** la tarjeta salió de `cargar-base.html` a `js/permisos-dispositivos.js` (con su CSS) y la usan las dos páginas;
el auxiliar sigue igual (sus pruebas pasan). Pruebas: `api_dispositivos_test.mjs` y `dispositivos_pantalla_test.js` (con `plantas.sh`:
ATC y CDU, buscar por nombre y por ID, dar con fotos, a un ID fuera de la base —sólo ATC—, quitar el de otra cuenta y no la herramienta,
53 acciones con 403, `descargar.php`, la cuenta desactivada, cada petición de la página en su lista blanca, las otras páginas lo mandan
a la suya, la contraseña, «Salir», la vista previa y un teléfono de 390 px).

**Lo que no se pudo probar aquí:** los teléfonos reales
(la cámara para la foto del equipo y del pase) y la app de ATC en una tableta abriendo su página.

**Pendiente** (decidir con el
usuario): si también debe cambiar la vigencia o cargar la lista de Excel, y si el auxiliar de CDU también debe quitar cualquier permiso
electrónico (hoy, sólo los suyos de sus primeras 18 horas).
