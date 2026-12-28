# Cuidado 56 · Administración AVBA también registra entradas y salidas

Pedido del usuario (24/12/2026): «Desde la cuenta de administrador de AVBA también debo poder registrar entradas y salidas, tal cual como lo haría un
control de accesos. Recuerda que hay distintas condiciones». **Sólo en TMZ** por ahora: regla `tarjeta.registraAdministracion` de `api/plantas/tmz.json`
(va con `registraSoloGuardia`; con ésta en `false`, sólo el guardia). Cada planta tiene sus condiciones: al llevarlo a otra se decide ahí.

**Es el mismo camino del guardia, no otro**: la misma lectura, las mismas revisiones (veto, acceso denegado, base por empresa, documentos, ruta crítica,
la foto de la primera vez), la entrada y la salida solas (cuidado 52), corregir con un toque y la cola sin señal. `operaCaseta()` en `accesos.html` y
`ControlAccesos::operaCaseta` en el servidor dicen quién registra; lo que sólo ordena la pantalla del guardia sigue preguntando por `CASETA`.

**La pantalla** (`pintarFijo`, clase `admin-registra`): **INICIAR ESCANEO** arriba y, además, sus botones de siempre: ENTRADA y SALIDA de una en una (en una
computadora sin cámara se escribe el ID), INCIDENCIA, OBSERVACIÓN y VALIDAR. Las credenciales temporales no salen, como al guardia.

**Lo distinto, a propósito:**
- La cámara **no se abre sola** ni vuelve sola: Administración también entra a revisar. Su escaneo vive en `MODO_ADMIN` mientras la cámara está abierta y
  **no toca** `ca_accesos_modo_equipo`: la tableta que el guardia dejó en ENTRADA Y SALIDA la encuentra igual.
- Si estaba viendo un turno anterior, escanear regresa al turno en curso.
- Lo que registra queda **a su nombre**, en el `ACCESO`, con el turno del reloj. «Dar salida» sigue aparte (lugar `ADMINISTRACION`, origen `admin`).
- Una tableta no se deja sola con esta cuenta: al cerrar la cámara queda abierta Administración. Para la caseta están las cuentas de guardia.

**El administrador de la planta (PLANTA) no registra**: `SOLO_GUARDIA`, como antes. La excepción es la cuenta que también es la caseta (cuidado 58).

Prueba: `admin_registra_pantalla_test.js` (con las reglas de verdad de la planta). **No se pudo probar aquí:** la cámara real.
