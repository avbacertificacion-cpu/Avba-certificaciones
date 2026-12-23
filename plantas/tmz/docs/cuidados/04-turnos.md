# Cuidado 4 · Turnos de TMZ: día 07:00–19:00 y noche 19:00–07:00, con quien llega desde las 06:30, y la cuenta única del guardia

Pedido del usuario (23/12/2026): «Con un mismo usuario se gestionará todo, aquí el corte es a las 7 pero las personas ingresan desde las 6:30».
**Sólo en TMZ**: en ATC y CDU el corte es a las 05:30 y a las 17:30, y cada guardia tiene su turno. Los números están en dos lugares y van iguales:
las constantes de `api/ControlAccesos.php` (las usan el tablero, la asistencia, los días omitidos y los reportes) y las de `accesos.html` (la caseta
sin señal). También, para el servicio médico, `js/reporte-medico.js` (y los textos de `medico.html` y `reportes-medico.html`), y lo que enseña
`tablero.html` antes de que conteste el servidor.

| | | |
|---|---|---|
| `CAMBIO_DIA`, `CAMBIO_NOCHE` | 07:00 y 19:00 | el corte: el nombre del turno en las pantallas y los PDF, y el turno de las **incidencias** y observaciones (`turnoReloj`) |
| `MARGEN_ENTRADA` | 30 min | una **entrada** cuenta para el turno que empieza desde las 06:30 y las 18:30 (`turnoDe`) |
| `MARGEN` | 2 h | una **salida** sin su entrada cuenta para el turno que termina hasta las 09:00 y las 21:00; con su entrada abierta (últimas 16 h) va al turno de esa entrada (`turnoDeEntradaAbierta`): quien entró de noche y sale a las 07:10 cuenta en su noche |
| `REINICIO` | 06:30 | quien no registró su salida deja de contar como dentro (En planta, aviso de 16 h, cuadre y gráfica del tablero, «Ya tenía entrada») |

**Por qué el reinicio es a las 06:30 y no a las 07:00:** es cuando empieza a llegar el turno de día. A las 07:00 sacaría de «En planta» a quien llegó a
las 06:35, y la entrada de hoy de quien ayer olvidó registrar su salida saldría «repetida». Lo que cuesta: de 06:30 a 07:00, «En planta» ya no enseña a
quien sigue adentro de la noche; su salida se registra bien (la regla de las 16 h, cuidado 52) y cuenta en su noche.

**La cuenta única** (Cuentas, «Turno del guardia» → **«Día y noche (según la hora)»**, la primera opción; el servidor recibe `R`, `Auth::POR_HORA`, y guarda
`usuarios.turno` vacío): lo que registra va al turno del reloj, como los equipos fijos. Sirve para la misma tableta de día y de noche y para varias a la
vez. «Sólo turno de día» y «Sólo turno de noche» siguen: todo lo de esa cuenta va a **su** turno, a cualquier hora (`turnoDeGuardia`; en la pantalla
`turnoGuardia`). La lista que ven todos es la de los turnos en curso por el reloj: de 06:30 a 09:00 y de 18:30 a 21:00 hay dos, el que sale y el que
entra.

**El tablero** (`Tablero::turnosPlanta`, `entran`, `ventanas`): «Turno de día» dice de 07:00 a 19:00 y cuenta **por entrada** a quien entró de 06:30 a 18:30
(`entra_de`, `entra_a`), con su salida aunque sea después; «Turno de noche», a quien entró de 18:30 a 06:30. «Turno de hoy» empieza a las 06:30. Un día
omitido «con su turno de noche» termina a las 06:29:59: quien llega 06:35 ya es del día siguiente.

Pruebas: `php/turnos.php` y `api_turno_por_hora_test.mjs` (con la hora del servidor fijada).
