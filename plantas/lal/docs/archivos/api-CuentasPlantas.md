# `api/CuentasPlantas.php`

Lo que une a las plantas: una misma cuenta que ve varias. **Es el mismo archivo en todas** (`conexion/iguales.txt`): se cambia en una y se copia con
`node herramientas/conexion.mjs <planta>`. Las reglas y el contrato: [`conexion/LEEME.md`](../../../../conexion/LEEME.md); por qué, el cuidado 33.

- **Las plantas**: `instaladas` descubre las carpetas hermanas (`controlaccesos`, `controlaccesos-<clave>`) con su `config.php` y su archivo de reglas; `otras`,
  `nombreDe`; `conexionDe`, su base (los datos de su `config.php` leídos sin ejecutarlo: `Planta::definesDe`; con la hora de esa planta), sólo para leer sus cuentas; si el hosting la rechaza por ir
  muchas en ese segundo, espera y lo intenta una vez más.
- **La tabla `cuentas_plantas`** (nace completa: `asegurar`): la cuenta de aquí con sus `plantas` («cdu,tmz» o «todas») y `origen` vacío, o el **espejo** de una de
  otra planta (`origen`, `origen_id`, `plantas` según su casa, `revisado`).
- **Quién puede dar qué**: `ROLES`, `CASA_ADMIN` (Administración que ve varias vive en ATC), `TODAS`; `revisar` (perfil, que quien la cambia las vea, que en ninguna haya
  otra cuenta con ese usuario; `UNIR`: hay una de Administración, ¿es la misma persona?), `fueraDeAlcance`, `veTodas`, `guardar`, `plantasDe`, `todasDeAqui`.
- **Entrar**: `plantaDeLaCuenta` (de qué planta es), `veAqui`, `crearEspejo` (los dos renglones o ninguno), `unirSiToca` (la de Administración que ya había aquí; si en ATC ya la desactivaron, se une apagada),
  `alEntrar` (ok | mal | fuera).
- **Con sesión**: `sigueValiendo` (cada `REVISAR_MIN` minutos; Administración, cada `REVISAR_ADMIN_SEG` segundos), `confirmaAhora` (antes de algo delicado: true, false o
  null si su casa no contestó), `alDia` (cierra sus sesiones si cambió su contraseña o su perfil), `apagar`, `apagarSinPlanta` (la copia de una cuenta cuya planta se retiró: `instalada`); `deSesion` y `suPlanta` (LOGIN y SESION).
- **Para Cuentas**: `espejos`, `queVenEsta`, `usuarioEnOtraPlanta`, `repetidosEnOtrasPlantas`; `administradaDesdeAtc` (una planta sin cuentas se abre con la de ATC).

Pruebas: `bash herramientas/probar.sh conexion`.
