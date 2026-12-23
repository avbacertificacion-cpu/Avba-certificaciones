# Cuidado 16 · Observaciones: informativas y permanentes

**Observaciones: informativas y permanentes** (pedido del cliente; botón OBSERVACIÓN de `accesos.html`,
`api/Observaciones.php`). La persona trae algo que no se permite dentro (cadena, pulsera, reloj…): el guardia le pide
quitárselo y guardarlo, y lo anota **para que todos los guardias sepan quién podría volver a ponérselo dentro de planta**.
**No se revisa ni se cierra:** si no cumple, es otro proceso (el guardia levanta una INCIDENCIA). Sólo se quita si se
anotó por error (quien la hizo, en sus primeras horas, o Administración AVBA).

**Es independiente de la entrada y la
salida:** el botón abre el lector (título «OBSERVACIÓN»; sin la app, o si el lector se cierra sin leer, se escribe el ID;
«+ Agregar observación» en «Última credencial leída» usa la última leída), la ventana dice de quién es (nombre y empresa
de la base; de quien no está, lo leído con su nota) y las que ya tiene, y se marca «¿Qué trae?» (varias, con su icono;
las de la regla `observaciones.articulos`, entre ellas «Calzado con casquillo metálico», `CASQUILLO`, con una bota —🥾 en
la app—) y/o un comentario (con «Otro», obligatorio).

**Lo mismo a varias personas** (pedido del usuario: una lista de IDs
con calzado de casquillo): al escribir el ID (no al leer una credencial) se pueden poner varios separados por coma o espacio
(«287, 412 1105»; `idsObs`: sin repetir —00287 = 287— ni los que son sólo ceros, hasta `MAX_IDS_OBS` 60): la ventana enseña a
cada persona (nombre y empresa de la base, «no está en la base», cuántas ya tiene) y se anota una observación a cada una,
cada una por la cola como si se hubiera hecho una por una (se mandan juntas al final: `sinEnviar`), con un solo aviso y
«Deshacer» para todas. Un ID escrito queda como viene en la base («287» → «00287»). No cuenta como entrada ni salida
en ningún lado. Va por la **misma cola sin señal** (`clase: 'observacion'`, con la llave de subida, confirmada con
`ACCESOS_EXISTEN`, también desde `js/pendientes.js`); el ID se valida con lo leído como en una incidencia (evidencia en
`accesos_lecturas` con clase «O»; el servidor no cambia el ID que el guardia aceptó).

**Todos los teléfonos las tienen
todas** para avisar sin señal: llegan con la consulta de cada minuto (también al volver la señal y al volver la app al
frente), sólo lo que falta (`obs_v`: «cuántas.última.suma.recibida»; `obs_desde`: el id más alto que tiene; el servidor
manda `obs_nuevas` si su versión más las nuevas da la de ahora, si no la lista completa) y se guardan en `ca_accesos_obs`
(con lo suyo que el servidor todavía no refleja: `mias`, con un contador, no con la hora).

**Se ven en cada lectura de
esa persona**, entrada y salida: en la confirmación grande, un recuadro ámbar «⚠ OBSERVACIÓN» con un icono por artículo,
el comentario y «Anotada hoy 06:10 · CASETA PUNTO 1» (o la fecha; hasta 3); en «Última credencial leída» igual; en la
lectura continua, la app nueva (`disponible().observaciones`) la pinta en su propio recuadro ámbar del panel
(`obsTitulo`, `obsIconos` —emoji—, `obsTexto`, `obsDetalle`) con el panel de su color, y a la anterior le llega arriba de
todo en renglones con el panel en amarillo; el panel dura 6 s con observación o permisos (8 es lo más que acepta la
app; la siguiente credencial lo reemplaza) y suena el tono de aviso. Tarjeta «Observaciones del turno» (las hechas en el
turno, de todos los guardias; las de este teléfono por enviar arriba), «En planta» marca a quien tiene una e historial de
la persona (todas). El equipo de modo fijo (E/S) no tiene el botón. Los días omitidos no cuentan.

**Pitido:** cada
credencial leída suena (con los botones, la cámara del navegador y la lectura continua): la app nueva pita sola al leer
(`disponible().pitido`, por el volumen de medios); la anterior y el navegador, la página (Web Audio: `pitidoLectura`); si
hay algo que ver (observación, permiso vencido, fuera de la base), dos tonos. La **primera versión** (se revisaba a la
salida si cumplió, con una pausa del equipo fijo) ya no existe; sólo queda `accesos_revisiones`/`OBSERVACION_REVISAR`
para lo que haya quedado en una cola. Pruebas: `api_observaciones_test.mjs` y `observaciones_pantalla_test.js`.
**En el tablero** (el usuario eligió verlas ahí; el cliente también lo ve): la tarjeta «Observaciones del periodo» (cuántas de cada cosa y la lista:
cuándo, ID, nombre y empresa de la base, qué trae y el comentario; las 100 más recientes), la hoja «Observaciones» del Excel (con quién la anotó)
y su renglón en el Resumen, y su tabla en el PDF; van por la hora en que se anotaron, como las incidencias (con horario, las de las horas de
cada turno), sin los días omitidos y, del personal de AVBA, sólo las de su gente; no cambian ninguna cifra. Prueba: `api_tablero_test.mjs` y
`tablero_pantalla_test.js`.

**Pendiente**: el panel de la app nueva sólo se puede probar en un teléfono.
