# Cuidado 11 · Lo guardado sin señal se sube esté quien esté en el teléfono (llave de subida)

**Todo lo guardado en el teléfono se sube, esté quien esté** (llave de subida,
`Auth::usuarioDeLlave`, tabla `ca_llaves_envio`): al iniciar sesión el servidor da una
`llave_envio` (se guarda en `ca_sesion`; en la base sólo su huella sha256; dura `DIAS_LLAVE` 30
días, no se borra al cerrar sesión; el cliente no recibe). Cada registro de la cola (entradas,
salidas, incidencias, observaciones y sus revisiones, permisos, tomas médicas y marcas de asistencia) la guarda (`it.llave`) y la manda
(`llave_envio`): el enrutador lo sube **a nombre de la cuenta que lo capturó, con su turno**,
aunque su sesión se haya cerrado o vencido (12 h) o en el teléfono esté otra cuenta. La llave
sólo sirve para `ACCESO_REGISTRAR`, `ACCESO_INCIDENCIA`, `ACCESO_OBSERVACION`, `OBSERVACION_REVISAR`, `ACCESO_TEMPORAL`, `PERMISO_AGREGAR`, `ACCESOS_EXISTEN`,
`MEDICO_REGISTRAR`, `MEDICO_EXISTEN` y `ASIS_MARCAR` (y con las reglas del perfil de esa cuenta); llave inventada,
vencida o de una cuenta desactivada: 401 `LLAVE` (el registro queda marcado con el error). En
`accesos.html` `cola` es lo de la cuenta en pantalla y `colaTodo` todo lo del equipo («· N de
otra cuenta» en el indicador); `js/pendientes.js` sube desde la pantalla de inicio de sesión aun
sin nadie dentro. Lo de antes de la llave (sin `llave`) de otra cuenta espera a esa cuenta.
