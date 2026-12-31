# Cuidado 37 · El turno de día y de noche del personal de AVBA

**El turno de día y de noche del personal de AVBA: Control de acceso, Paramédicos, Supervisores de seguridad y Jefe de turno** (pedido del usuario: «vamos a hacer la
separación entre turno de día y turno de noche. Solo aplica para control de acceso y para médicos. Para hidratación es solo un
turno»; el 19/12/2026, con el listado de los 8 supervisores de seguridad de CDU —5 de día y 3 de noche—, también los supervisores; su respuesta: **el sueldo por día es el mismo en los dos turnos**; `api/Asistencia.php`, `asistencia.html`).

**Sólo en CDU**
(regla `puestosConTurno` de `api/plantas/cdu.json`: «Control de acceso», «Paramédicos», «Médicos», «Supervisores de seguridad» y, desde el 30/12/2026, «Jefe de turno»; `Planta::puestosConTurno`): en
ATC no hay turnos y nada cambia (la ficha, la semana, la plantilla, el pase de lista y los pagos como antes).

**Quién:** el puesto de
cada colaborador dice si tiene turno —también escrito distinto: «CONTROL DE ACCESOS», «PARAMÉDICA» (`tieneTurno`: el puesto trae el
de la regla sin la «s» ni la vocal del final)—; Punto de hidratación y cualquier otro puesto, **un solo
turno** (no se les pide ni se les guarda). Otro puesto se agrega a la regla sin tocar código.

**Dónde se pone:** en la ficha del
colaborador (Colaboradores → «Turno»: Día o Noche; sale sólo con esos puestos, también al escribir el puesto), al **aprobar su
registro por enlace** (cuidado 32: con Control de acceso o Paramédicos el turno es obligatorio, como el puesto) o en la columna
«Turno» de la **plantilla de la semana** (cuidado 35).

**Desde qué semana:** el primero que se le pone a alguien vale para todas las
semanas (también las pasadas: así la semana que ya se contó a mano sale separada); un cambio desde la ficha o el registro vale
desde esta semana, y desde la plantilla, desde la semana de esa plantilla; las anteriores se quedan con el que tenían (tabla
`asis_turnos`, nada se borra: quién, cuándo y de dónde).

**Dónde se ve separado** (día, noche, sin turno todavía y un solo turno,
en ese orden, con cuántos): el **pase de lista**, la pestaña **Semana** (y arriba cuántos de cada turno; su Excel trae la columna
«Turno»), la **plantilla** (ordenada por turno, la columna «Turno» para llenar con la lista DÍA/NOCHE; los de un solo turno dicen
«UN SOLO TURNO»), los **pagos** (un título por turno con lo que suma y lo que falta por pagar; arriba el total de cada turno; el
mismo sueldo por día) y Colaboradores (las etiquetas «☀ Día», «🌙 Noche», «⚠ Sin turno» y el filtro por turno).

**El filtro por
turno** (pedido del usuario: «¿Existe alguna manera de filtrar turnos de día y turnos de noche para que sea más fácil
identificarlos?»): en el pase de lista, la semana y los pagos, «Turno: Todos los turnos · ☀ Día · 🌙 Noche · (⚠ Sin turno) · Un solo
turno», cada uno con cuántos (`pintarFiltroTurno`, `FT`, `enTurno`; no se recuerda: cada vez empieza en «Todos»); en la semana, con
uno elegido, la tabla y sus totales de abajo son sólo de ese turno (las cifras de arriba siguen siendo de toda la semana); en el
Excel de la semana, la columna «Turno» tiene su filtro de Excel. Quien tiene uno de
esos puestos y todavía no tiene turno sale aparte, «⚠ Sin turno asignado», para ponérselo.

**De paso** (lo encontró la prueba de
pantalla): desde la publicación de Pagos (cuidado 36) la pestaña **Plantas** se quedaba en «Cargando…» y su lista salía dentro de
Pagos (las dos listas tenían el mismo id); ahora la de Pagos es `#pg-lista`. Pruebas: `api_asistencia_turno_dn_test.mjs` y
`asistencia_turno_dn_pantalla_test.js` (con `plantas.sh`).

**Lo que no se probó aquí:** la plantilla con la columna nueva en Excel de
Microsoft (se probó con openpyxl: la lista DÍA,NOCHE y las fórmulas, que ahora cuentan de la columna H a la N).

**Pendiente**
(decidir con el usuario): si «Llegadas por turno» debe avisar cuando alguien llega en el turno que no es el suyo, y si se quiere en
ATC (basta poner la regla en su archivo).
