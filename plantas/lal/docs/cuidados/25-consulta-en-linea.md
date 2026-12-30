# Cuidado 25 · Con internet, lo de cada persona se le pregunta al servidor

**La consulta en línea: con internet, lo de cada persona se le pregunta al servidor; sin internet, a la copia del equipo** (pedido del
usuario: «Si el equipo está conectado al internet, las consultas deben de ser a la base de datos. Si el equipo no tiene internet, las
consultas deben de ser locales»; `accesos.html`, `supervisor.html`, `medico.html`, `ControlAccesos::personaEnLinea`, `Personal::cursosPersona`).
**Sólo en CDU** (regla `tarjeta.consultaEnLinea` de `api/plantas/cdu.json`, `Planta::consultaEnLinea`): en ATC todo sigue con la copia del
equipo, al momento, y el servidor responde que no existe.

**Qué cambia:** antes, cada lectura se decidía con la copia del equipo (la base
local, cuidado 22), que se pone al día cada minuto; ahora, con internet, al leer una credencial (con los botones o en la tableta sola), al
abrir «Buscar persona» (también por el nombre) y en la pantalla del supervisor y la del servicio médico, se le pregunta primero al servidor
por ESA persona: su nombre y empresa, sus permisos, requisitos, observaciones, fotografía, veto, incidencias y si tenía entrada. Así lo que
se cambió hace un momento (un permiso que dio el administrador, un veto, una incidencia, una persona recién cargada) se ve en la siguiente
lectura, sin esperar el minuto.

**Sin internet, o si el servidor no contesta en 1.5 s** (`ESPERA_EN_LINEA_MS`), la copia del equipo, como
siempre (nunca se deja de registrar: la ENTRADA y la SALIDA siguen yendo por la cola sin señal); si falló, por 20 s ya no se le espera (un
equipo con red pero sin internet no tarda en cada lectura) y lo que llegue tarde se guarda para la siguiente vez.

**Siempre dice de dónde
salió:** «✓ Consultado en la base de datos a las 10:32» o «📦 Sin internet: datos de la copia de este equipo (al día a las …)» (la
confirmación, «Última credencial leída», «Buscar persona», el supervisor y el médico; la pantalla completa de la tableta sola, sólo cuando
es la copia). Lo del servidor vale mientras sea más nuevo que la copia del equipo y se le suma lo que este equipo todavía no ha mandado (su
cola); cuando el equipo manda algo de una persona (incidencia, observación, permiso, foto) vuelve a preguntar por ella. Pruebas:
`api_en_linea_test.mjs` y `en_linea_pantalla_test.js` (con internet, sin internet, con el servidor lento, la tableta sola, el supervisor
con su enlace, el servicio médico y ATC sin cambios).

**Lo que no se pudo probar aquí:** el tiempo real que tarda el servidor en contestar
desde la red de la planta (si con frecuencia pasa de 1.5 s, la caseta dirá que usó la copia: se puede subir ese límite) y en las tabletas y
teléfonos reales.

**La última lectura viaja con segundos** (LAL, 30/12/2026; `movDe`: `mov` de `PERSONA_EN_LINEA`). De ellos depende la pausa de 10 segundos del mismo QR (cuidado 59): sin ellos, quien entraba por una tableta y pasaba enseguida por otra quedaba con su
salida marcada a los 3 segundos. Lo que guarda el equipo (`ca_accesos_movs`) sigue sin segundos: al comparar uno con otro, sólo los primeros 16 caracteres (`previo`).
