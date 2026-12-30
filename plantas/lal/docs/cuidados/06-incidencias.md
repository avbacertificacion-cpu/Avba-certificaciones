# Cuidado 6 · Botón INCIDENCIA: tipos, varias personas a la vez, turnos anteriores, quitarlas

**Incidencias (botón INCIDENCIA de la caseta):** el guardia lee la credencial como en
una entrada y dice qué pasó: Alcoholímetro positivo, Mala conducta, Problema con la
persona, **📱 Teléfono sin permiso** (`TELEFONO`, «Ingreso de teléfono sin permiso»; pedido del usuario: «un apartado de
ingreso de teléfono sin permiso»; en todas las plantas; el texto pide qué teléfono traía y qué se hizo, opcional; es una
incidencia como las demás: en CDU, su ENTRADA sale en morado un año —cuidado 20— y el PDF de incidencias del tablero la trae
en su propio apartado) u Otro (con descripción). Tabla propia `accesos_incidencias` (no cuentan como
entrada ni salida, ni en «En planta» ni en los PDF del turno; el tablero tiene su «PDF de incidencias»), misma cola sin señal, foto como
evidencia, turno de la cuenta del guardia (sin turno, el del reloj, sin el margen de 2 h). Sin credencial se reporta con el
nombre. Si el guardia corrige el ID en la ventana y está en la base, el nombre cambia al de la base. Administración ve una franja naranja con las nuevas y el historial por ID.
**Varios IDs a la vez** (separados por coma o espacio, como en OBSERVACIÓN: `idsDe`, hasta `MAX_IDS_INC` 60): una incidencia a cada
persona (el nombre de cada una, de la base), cada una por la cola, con un solo aviso y «Deshacer» (`guardarVariasInc`).
**Incidencias de un turno anterior** (pedido del usuario: «agregar incidencias del turno de ayer»): Administración y la planta
(`GESTOR_INC`) dicen «¿Cuándo pasó?» (`#inc-cuando`: fecha y hora de los últimos `DIAS_INC_ATRAS` 31 días, nunca una hora que no ha
llegado: `problemaCuando`; dice en qué turno cuenta) y la incidencia cuenta en el turno de esa hora (`turnoReloj`; el servidor ya
tomaba el `capturado` que manda la página). Viendo un turno anterior, INCIDENCIA sigue activa para ellos (las demás no; el aviso lo
dice: `#aviso-dia-inc`) y propone el inicio de ese turno (`horaPropuestaInc`); al guardarla la pantalla abre su turno
(`verTurnoDeInc`). Sin la app (en la computadora) su ventana se abre directo y la foto es opcional («📷 Agregar foto»: `ponerFotoInc`);
el guardia sigue igual (foto primero, la hora es la de ahora). La que llegó al sistema más de 1 h después de su hora dice «Anotada en el
sistema el …» (`recibido` en `filaIncidencia`; `anotadaDespues`). Prueba: `incidencias_anteriores_pantalla_test.js`.

**Quitar la que se anotó por error o como prueba** (sólo CDU, con la ficha: allá la incidencia pinta en amarillo cada lectura de esa persona un año; pedido del usuario: «los alcoholímetros se los pusimos como prueba… ¿cómo quito esos reportes? No hay una opción. Quiero que sea desde administrador»): «Buscar persona» trae sus incidencias del último año (`ACCESOS_PERSONA` con `dias_inc` 365 = `Personas::DIAS_INC`; ATC, como siempre, las de los días consultados) y a quien puede —Administración AVBA cualquiera; quien la registró, en sus primeras 18 h (`puede_borrar`)— le da «Quitar» (`quitarIncidenciaPersona` → `INCIDENCIA_ELIMINAR`: la borra con su foto; pregunta antes, con qué incidencia es); el equipo deja de avisarla al momento (la quita de `FICHAS.inc`) y las demás tabletas con su consulta de cada minuto (cambió la versión `incp_v`: reciben la lista completa); tampoco cuenta en el tablero ni en los reportes. La lista del turno sigue con su bote de basura (las de los turnos a la vista).

**El guardia quita cualquier incidencia** (sólo CDU, regla `tarjeta.incidenciasEliminables`, `ControlAccesos::incidenciasEliminables`; pedido del usuario: «El guardia deberá poder eliminar incidencias»): el guardia y el administrador de la planta (`quitaCualquierIncidencia`, en `puede_borrar`) quitan cualquiera —de otra cuenta, de cualquier día, también las del supervisor— desde «Buscar persona» («Quitar») y desde la lista de incidencias del turno (el bote de basura, que pregunta antes con qué incidencia y de quién: `textoQuitarInc`; el título dice «Incidencias del turno», ya no «Tus incidencias»); la tableta en «Siempre ENTRADA/SALIDA» (la tableta sola) sigue como antes —sólo lo suyo de sus primeras 18 h: `puedeQuitarInc`—; al quitarla el equipo deja de avisarla al momento (`alQuitarIncidencia`: `FICHAS.inc`, lo del servidor, la copia de la lista).

**Queda anotado quién la quitó** (tabla `accesos_incidencias_quitadas`, nace completa, `asegurarIncQuitadas`: lo que decía la incidencia, quién la registró, quién la quitó, su perfil y cuándo; la foto sí se borra) y Administración AVBA y la planta lo ven en «Buscar persona»: «Incidencias quitadas (N)» con «La quitó CASETA PUNTO 2 (guardia) · 13:49» (`incidencias_quitadas` de `ACCESOS_PERSONA`, `incidenciasQuitadas`; `htmlIncQuitadas`). En ATC nada cambia (ni se crea la tabla). Pruebas: `api_quitar_incidencia_test.mjs`, `quitar_incidencia_pantalla_test.js`.

**Los intentos negados van aparte** (LAL, 30/12/2026; `esIntento`). Cada QR en rojo se anota como incidencia del turno (`RUTA_CRITICA`, `DENEGADO`, `VETADO`, `DESCANSO`) y, arrancando, son decenas al día:
enterraban el alcoholímetro de verdad y la lista de entradas, y a Administración le salía una franja naranja por cada uno. Ahora quedan en un apartado cerrado, «Intentos negados (N)» (`#inc-intentos`), después de
las incidencias; no cuentan en el título ni sacan la franja. En «Enviar por correo» siguen saliendo, al final.

**«Entró cuando ya no podía»** (LAL): una tableta sin internet deja pasar con su copia a quien se negó, se vetó o se dio de baja hace un rato. Antes el servidor sólo lo decía en su respuesta y nadie se enteraba.
`ControlAccesos::entroSinPoder` guarda una incidencia del mismo tipo que la del intento, con el detalle «Entró sin internet cuando ya no podía: …» (`ENTRO_SIN_PODER`: con eso se distingue de un intento, sale entre
las de verdad y sí avisa). No se repite si la tableta lo vuelve a mandar (su uid sale del uid del registro) y no se anota si el veto o el NO APTO se pusieron **después** de que entró. La entrada se queda: ya está adentro.
Pruebas: `api_caseta_firme_test.mjs`, `caseta_quien_pantalla_test.js`.
