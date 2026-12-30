# `api/Auth.php`, `api/helpers.php`

Cuentas, sesiones, límite de intentos, conexión a la base y utilidades.

**La sesión va en el encabezado** (`tokenDePeticion`: `Authorization: Bearer …`). En la dirección (`?token=`) sólo la acepta `descargar.php`, que se abre en otra pestaña: con el enlace de un comprobante que alguien
compartió no se entra a la API.

Cuentas, sesiones por equipo, límite de intentos; conexión a la base propia y utilidades. `login` responde `base_local` (`Planta::baseLocal`: si la planta baja la base local al iniciar sesión; CDU sí, ATC no).

**La conexión a la base** (`Database::conexion` → `Database::abrir`): el hosting acepta **20 conexiones nuevas por segundo** entre todas las plantas y el Sistema de Gestión; las que pasan de ahí las rechaza en ese instante («[2002] Operation not permitted»). Del 26/11 al 23/12/2026 fueron unas 13,000, en ráfagas: un equipo nuevo bajando sus fotos (cuidado 22) o varias consultas a la vez al abrir una página. `abrir` espera un momento (de 0.3 a 0.6 s y de 0.8 a 1.1 s, con algo de azar) y lo intenta otra vez, hasta dos; sólo con esos rechazos y con los límites de MySQL (`deUnMomento`: 1040, 1203, 1226). Una base apagada o una contraseña equivocada se dicen de inmediato. **Dónde verlo en el servidor**: `~/.logs/error_log_gestion_avba_com_mx` (los errores de PHP; los de aquí dicen «[Database]») y `~/.logs/mysql_connection_limit.log` (cada rechazo). Prueba: `php/reintento`.

**Los intentos** (`login_intentos`: cinco y la cuenta espera, cada vez más) se cuentan por cuenta, se escriba como se escriba: `comoSeGuarda` deja el usuario en minúsculas, sin acentos ni caracteres que no se ven (para MariaDB «cámara» y «camara» son iguales: si contaran como dos, cada forma daría otros cinco intentos) y rechaza lo que ningún usuario lleva. La clave de instalación también se cuenta y hace esperar (`INSTALAR`). Comprobar una contraseña tarda: `abrirSesion` vuelve a mirar, ya guardada la sesión, que siga siendo la misma (si la cambiaron en ese instante, esa sesión no vale). **La hora de la base** es la de la planta, la de su `config.php` (`Database::conexion`).

**La cuenta dice la planta** (cuidado 18): `login`, si la cuenta y su contraseña no valen aquí pero sí en otra planta (`CuentasPlantas::plantaDeLaCuenta`: sólo lectura en su base; si allá está bloqueada por intentos, no se revisa), responde `OTRA_PLANTA` (`planta` atc | cdu, `planta_nombre`) sin contarlo como intento fallido aquí (así no se bloquea a quien se llama igual en esta planta); `crear` no repite un usuario de otra planta (`CuentasPlantas::usuarioEnOtraPlanta`; sugiere «cdu.usuario»; si es de Administración, dice cómo unirlas); `listar` responde `planta` y, por cuenta, `otra_planta`. Pruebas: `api_plantas_login_test.mjs`, `plantas_login_pantalla_test.js`.

**Una cuenta que ve varias plantas** (cuidado 33, `api/CuentasPlantas.php`): `login`, con el usuario de un espejo, decide su planta (`CuentasPlantas::alEntrar`: `fuera` → `OTRA_PLANTA`); si la cuenta es de otra planta y puede ver ésta, crea su espejo y abre la sesión (`crearEspejo`); la contraseña del espejo no se vuelve a cifrar aquí; `abrirSesion` responde `plantas`; `crear`/`editar` reciben `plantas` y `unir` (`revisar`, `guardar`; se quitan solas al pasar a un perfil que sólo es de su planta); a una cuenta que ve plantas que quien la edita no ve no se le cambia la contraseña ni el perfil, y a una de Administración, nada; nadie cambia sus propias plantas; `editar` y `cambiarMiContrasena` (`EN_SU_PLANTA`) no tocan un espejo; `listar` responde `plantas` y `espejo` por cuenta, las de otra planta que todavía no entran (`pendiente`), `plantas_otras`, `roles_plantas` y `planta_clave`, y el aviso «También existe en otra planta» no cuenta los espejos.

**Perfiles de una planta** (`ROLES_DE_PLANTA`: SUPERVISOR y AUXILIAR —cuidado 30—): sólo se crean o se ponen donde la planta los tiene (`perfilDisponible`, con `Planta::perfiles`; si no, «El perfil «Supervisor · cursos DC-3» no existe en la planta ATC.»); `listar` responde `perfiles_planta`. El supervisor, el auxiliar y el de permisos de dispositivos (cuidado 47) no reciben llave de subida.

**En CDU la cuenta del guardia no tiene «Cómo registra»** (`modoPorTableta`: regla `modoEquipo`): `crear` no lo guarda aunque llegue (pide su turno) y `editar` se lo quita a una cuenta de antes que lo tenía (y ya lleva turno); su inicio de sesión lo trae vacío.

**En LAL** (30/12/2026, cuidado 72): `facil` no acepta una contraseña que se adivina (el usuario, «12345678», «qwerty», «laguna2026»…) y equivocarse en la actual al cambiarla también hace esperar: con una sesión abierta en otro equipo se podía
probar sin límite. La llave de subida de la caseta cuenta sus 30 días desde su último uso (cuidado 11).

**La llave de las descargas** (30/12/2026, cuidado 72): `sesionDeLlave` (helpers.php) reconoce «d» + SHA-256 de «descargas » y la sesión, que arma `js/llave-descarga.js` (`CA_LLAVE`): sirve sólo en `descargar.php` y muere al salir.
`Auth::comoSeGenero`: la contraseña que genera el sistema, pegada con espacios, en mayúsculas o sin sus guiones, también entra; sólo cambia lo que se escribió si así se verifica (una de 12 letras puede ser de otra planta y se busca allá tal cual).
`facil` tampoco acepta un pedazo del usuario con números.
