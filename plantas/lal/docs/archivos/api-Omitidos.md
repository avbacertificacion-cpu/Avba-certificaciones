# `api/Omitidos.php`

Los periodos omitidos (servidor): no borran nada.

Tabla `accesos_omitidos` (desde, hasta, motivo, quién; volver a contar = `activo` 0).

**No borra nada:** `Omitidos::fuera($pdo, 'col')` es la condición SQL que deja fuera lo leído (`capturado`) en un periodo omitido y va en **todas** las consultas que cuentan: turnos y su PDF, `listar` (totales y numeración), En planta, movimientos por ID, incidencias, tablero y sus descargas, IDs fuera de la base, entrada abierta, observaciones.

**No** se filtra `ACCESOS_EXISTEN` ni la búsqueda por uid (la cola del teléfono). Acciones `OMITIDOS_LISTAR`, `OMITIR` (sin `aplicar` sólo revisa), `OMITIDO_QUITAR`.

**Turno de noche** (`noche`, sólo con el día completo y **sólo en la planta con la regla `omitirTurnoNoche`** —CDU; en ATC responde «En la planta ATC se omite el día completo (de hoy, hasta ahora) o unas horas.»: `conTurnoNoche`, y `listar` responde `turno_noche`—; `finDeSuNoche`: hasta las 06:29:59 del día siguiente, aunque no haya llegado —de hoy, lo que se registre hasta entonces tampoco cuenta—; `fila` responde `noche` y `en_curso`; el mensaje dice «Lo que se registre hasta el 06/12 a las 06:30 tampoco contará»).

**Las fotografías de personas** (la ficha, CDU; pedido del usuario: «al omitir el día también se omitan todas las fotografías que se tomaron… personas que no corresponden con el ID ingresaron y se tomaron fotos»): las tomadas (`tomada`) en un periodo omitido no cuentan —`api/Personas.php`, con `Omitidos::en` y `Omitidos::omitido`—; `contarFichas` (sólo con la ficha) da `fotos` y, para avisar, `permisos` y `vetos` de esas horas (no se omiten); `listar` responde `con_fotos`, `fin_noche` y, por día, `fotos`/`fotos_omitidas`; volver a contar dice cuántas fotos se vuelven a enseñar.

**Lo que una tableta registra DENTRO de un periodo omitido** (esta noche, con el día y su turno de noche omitidos; pedido del usuario: «yo ingresé con varias credenciales el día de hoy y aparezco en varios ingresos con mi fotografía»): las demás tabletas no lo ven (su copia ya no lo trae), y la que lo registró lo seguía enseñando en su lista, con la foto de la lectura, hasta recargar la página; `paraTabletas` (sólo con `omitirTurnoNoche`: CDU) le manda los periodos con la copia (`omitidos` de `ACCESOS_COPIA`) y la caseta los deja fuera (`enOmitido` de `accesos.html`). Prueba: `api_omitidos_fotos_test.mjs`.

Los días del personal de AVBA salen de la caseta: el mensaje de `OMITIR` dice que ese día tampoco cuenta como trabajado en Asistencia y Pagos (cuidado 60). `con_fotos` sólo donde se toman fotografías (`Planta::fotografias`).
