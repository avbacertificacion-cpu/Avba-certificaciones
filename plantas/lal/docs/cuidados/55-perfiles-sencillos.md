# Cuidado 55 · El administrador de la planta y el guardia de TMZ, con lo indispensable

Pedido del usuario (23/12/2026): «necesito un perfil de administrador de planta que pues pueda hacer esas revisiones y aceptaciones. Y necesito un
perfil también de guardia de seguridad que pueda iniciar el escaneo y revisar entradas y salidas. Este no es tan complejo como el que teníamos, pero sí
deja habilitado lo de incidencias y observaciones como las otras plantas, aunque dudo que se ocupe aquí». **Sólo en TMZ.** Son los perfiles de siempre
(PLANTA y ACCESOS): lo que cambia es lo que se ve, no lo que el servidor les permite.

**El administrador de la planta** (`menuPlanta` de `index.html`, con `base_empresas` de la sesión): a la vista, «Personal por empresa» —ahí agrega, revisa
y acepta (cuidado 54)—, «Entradas y salidas», el tablero y su contraseña. Lo demás sigue en «Más opciones» (`#m-mas`): permisos, carnets, los reportes
del servicio médico y de inducción, y los contratistas con sus documentos.

**El guardia** (regla `tarjeta.guardiaSencillo` de `api/plantas/tmz.json`; `pintarFijo` de `accesos.html` pone la clase `guardia-sencillo` y el estilo
esconde lo demás): **INICIAR ESCANEO** —la lectura continua de entrada y salida, cuidado 52—, INCIDENCIA, OBSERVACIÓN, buscar persona, los totales y las
entradas y salidas del turno. No se ven los botones de una sola lectura (ENTRADA, SALIDA), las credenciales temporales, «Validar persona», «Cambiar» cómo
registra ni los permisos. Si el equipo no puede leer con la cámara regresan los botones de siempre, para no dejar la puerta sin registro. Con la regla en
false, la pantalla completa.

Desde el 24/12/2026 también **autoriza o niega la entrada** de una persona (cuidado 57).

Prueba: `base_empresas_pantalla_test.js`.
