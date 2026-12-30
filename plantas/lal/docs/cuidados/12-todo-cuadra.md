# Cuidado 12 · Entradas − salidas = personal en planta: qué cuenta y qué no

**Todo cuadra: entradas − salidas = personal en planta** (`ControlAccesos::clasificar`, la misma
regla en la lista del turno —totales, numeración, «no_cuenta» de cada renglón—, el tablero —cifras,
gráficas por día y hora, Excel y PDF—, el PDF de datos del turno —`emparejar`— y «En planta»):
**varias entradas seguidas del mismo ID sin salida** (lo regresaron sin pasar su salida): cuenta sólo
la **última** y su hora es la de esa última (si entre una y otra pasó el reinicio de las 06:30 que cierra la primera, las
dos cuentan; el de quien entró desde las 05:00 es el del día siguiente: cuidado 4); una **salida sin entrada** (su lectura anterior no es una entrada de las últimas 16 h)
va **aparte**, se lista para revisarla y **no se resta**. En el tablero (`Tablero::cuadre`, que da qué
cuenta de cada lectura) la salida de quien entró de noche y sale después de las 06:30 cuenta como
salida si el reinicio cayó dentro del periodo (y ya no como «sin salida al reinicio»); si el periodo
empieza después del reinicio (Turno de hoy desde 06:30) va aparte como «de quien entró antes del
reinicio». Las lecturas sin ID no entran en las cifras del tablero.
**El reporte de un turno (por entrada) cuadra a la perfección** (pedido del usuario, 17/12/2026: «cuando hace el corte no me cuadran las entradas con
las salidas. Si me dice que hay 0 personas en planta, me dice que entraron, por ejemplo, 10, pero las salidas no son 10. Y las personas distintas a veces
aparecen más de 10, cuando eso es imposible»; con las reglas de siempre: el reinicio de las 06:30 y de varias entradas seguidas cuenta la última). Antes
«Salieron» sólo contaba las salidas registradas (quien no pasó su credencial al salir quedaba en «sin salida registrada», que sólo salía abajo, en el
cuadre) y «Personas distintas» contaba a todo ID con alguna lectura de esas horas: también la salida del turno de día que se leyó dos veces o la de quien
no registró su regreso de la comida (salidas sin entrada). Ahora, en la pantalla, el Excel y el PDF:

**Entraron = Salieron + Siguen dentro**, donde
«Salieron» son las que registraron su salida más las que no y cerró el reinicio de las 06:30 (con su desglose: cerrada la noche, nadie sigue dentro y
entraron = salieron), y **«Personas distintas» son sólo las que entraron** (nunca más que «Entraron»; menos si alguien volvió a entrar). Lo que no es de
esa gente (salidas de otro turno, salidas sin entrada, entradas repetidas, lecturas sin ID) sigue aparte, para revisarlo, y no suma en ningún número.
Quien registra su entrada antes de las 06:30 cuenta en la noche (la regla de siempre). Los reportes de días completos («Hoy», «Ayer» sin horario, 7 días…)
no cambian. Prueba: `api_noche_cuadre_test.mjs` (la misma noche a las 03:00, a las 05:35 y a las 10:00, con todos esos casos; pantalla, Excel y PDF).
