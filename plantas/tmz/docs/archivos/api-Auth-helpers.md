# `api/Auth.php`, `api/helpers.php`

Cuentas, sesiones, límite de intentos, conexión a la base y utilidades.

Cuentas, sesiones por equipo, límite de intentos; conexión a la base propia y utilidades. `login` responde `base_local` (`Planta::baseLocal`: si la planta baja la base local al iniciar sesión; CDU sí, ATC no).

**La cuenta dice la planta** (cuidado 18): `login`, si la cuenta y su contraseña no valen aquí pero sí en otra planta (`plantaDeLaCuenta`: sólo lectura en su base; si allá está bloqueada por intentos, no se revisa), responde `OTRA_PLANTA` (`planta` atc | cdu, `planta_nombre`) sin contarlo como intento fallido aquí (así no se bloquea a quien se llama igual en esta planta); `crear` no repite un usuario de otra planta salvo ADMIN (`usuarioEnOtraPlanta`; sugiere «cdu.usuario»); `listar` responde `planta` y, por cuenta, `otra_planta`. Pruebas: `api_plantas_login_test.mjs`, `plantas_login_pantalla_test.js`.

**Una cuenta que ve varias plantas** (cuidado 33, `api/CuentasPlantas.php`): `login`, con el usuario de un espejo, decide su planta (`CuentasPlantas::alEntrar`: `fuera` → `OTRA_PLANTA`); si la cuenta es de otra planta y puede ver ésta, crea su espejo y abre la sesión (`crearEspejo`); la contraseña del espejo no se vuelve a cifrar aquí; `abrirSesion` responde `plantas`; `crear`/`editar` reciben `plantas` (`revisar`, `guardar`; se quitan solas si deja de ser cliente, personal de AVBA o administrador de la planta); `editar` y `cambiarMiContrasena` (`EN_SU_PLANTA`) no tocan un espejo; `listar` responde `plantas` y `espejo` por cuenta, las de otra planta que todavía no entran (`pendiente`), `plantas_otras`, `roles_plantas` y `planta_clave`, y el aviso «También existe en otra planta» no cuenta los espejos.

**Perfiles de una planta** (`ROLES_DE_PLANTA`: SUPERVISOR y AUXILIAR —cuidado 30—): sólo se crean o se ponen donde la planta los tiene (`perfilDisponible`, con `Planta::perfiles`; si no, «El perfil «Supervisor · cursos DC-3» no existe en la planta ATC.»); `listar` responde `perfiles_planta`. El supervisor, el auxiliar y el de permisos de dispositivos (cuidado 47) no reciben llave de subida.

**En CDU la cuenta del guardia no tiene «Cómo registra»** (`modoPorTableta`: regla `modoEquipo`): `crear` no lo guarda aunque llegue (pide su turno) y `editar` se lo quita a una cuenta de antes que lo tenía (y ya lleva turno); su inicio de sesión lo trae vacío.
