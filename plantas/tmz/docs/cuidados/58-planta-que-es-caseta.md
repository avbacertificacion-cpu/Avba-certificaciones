# Cuidado 58 · El administrador de la planta que también es la caseta

Pedido del usuario (24/12/2026), para las cuentas de la caseta: «ellos podrán autorizar accesos o negarlos así como ver las estadísticas, algo como
administrador de planta». **Sólo en TMZ**: regla `cuentaCaseta` de `api/plantas/tmz.json`.

**Es el perfil PLANTA completo más una casilla**, «También es la caseta», que marca Administración AVBA en Cuentas (`api/CuentasCaseta.php`, tabla
`cuentas_caseta`). No es un perfil nuevo: todo lo que puede el administrador de la planta lo puede ella (cuidado 55), y lo que se le agregue a él le llega
sola. La casilla sólo abre registrar: `$usr['caseta']` (lo pone `api/index.php`) y `ControlAccesos::operaCaseta`. Sin ella, el administrador de la planta
sigue sin registrar.

- **Su menú** empieza por «Caseta: entradas y salidas»; siguen «Personal por empresa», el tablero, su contraseña y «Más opciones».
- **En `accesos.html`** (`PLANTA_CASETA`) ve lo de quien administra —turnos anteriores, quién está en planta, PDF— con INICIAR ESCANEO arriba, como
  Administración AVBA (cuidado 56). La diferencia (`DE_CASETA`): **la tableta se porta como la del guardia**, recuerda cómo registra y su cámara se abre y vuelve
  sola. Pregunta por `CASETA` lo que es del guardia y sólo de él; por `DE_CASETA`, lo de la tableta; por `operaCaseta()`, quién registra.
- **Autorizar en la caseta sigue pidiendo la contraseña** (cuidado 57). En «Personal por empresa» no la pide, como a todo administrador de la planta: con esta
  cuenta, no dejar la tableta sola en el menú.
- **Pasar a un guardia a este nivel** (Cuentas → Editar → perfil y casilla) conserva su usuario y su contraseña; su sesión se cierra y vuelve a entrar.
  Si la cuenta cambia a otro perfil, la casilla se quita sola.

Prueba: `planta_caseta_pantalla_test.js`. **No se pudo probar aquí:** la cámara real de la tableta.
