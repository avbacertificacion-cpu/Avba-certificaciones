# Cuidado 42 · «Sustituir toda la base con un Excel»

> **En La Laguna no existe** (`Personal::sinCarga`, cuidado 61).

**«Sustituir toda la base con un Excel»: empezar de cero, sin revisión; el Excel manda** (pedido del usuario, 15/12/2026, con una
revisión llena de avisos: «Dame la opción de subir esta base sin que me haga una validación, solo para sustituir todo y empezar de cero
con la información»; `api/Personal.php` —`sustituir`—, `js/carga-base.js` —`pintarSustituir`—, `personal.html` —`#b-sustituir`—).
**Sólo en CDU y sólo Administración AVBA** (la base de ingreso del cliente; el administrador de la planta, el auxiliar y la copia de
Drive no: el servidor responde `SUSTITUIR`); en ATC nada cambia.

**Cómo se usa:** Personal y permisos → «♻ Sustituir toda la base»
(junto a «Cargar Excel»; o la casilla «Sustituir toda la base con este Excel» dentro de la revisión de siempre) → se elige el Excel →
un solo resumen (cuántas personas quedan, cuántas entran, cuántas salen y quiénes, qué carnets toman otro nombre —primero los que
pasan a OTRA persona—, los colores de la caseta y los avisos) → «Sustituir toda la base» con una sola confirmación.

**Qué hace:** la
base queda con exactamente las personas del archivo: sin «Es la misma persona», sin ligas (las guardadas se sueltan) y sin bloqueos
(un archivo más viejo, la hoja ordenada, una hoja que falta o muchas personas que salen sólo se avisan en rojo: «Esto no detiene la
carga: el Excel manda»); un carnet con otro nombre toma el del Excel y quien no viene sale (también quien se agregó a mano).

**Lo que no
se pierde:** lo que va por ID —entradas y salidas, fotografías, permisos, vetos, incidencias y la liga de la asistencia— se queda con
su carnet (si esa persona vuelve en otro Excel, recupera todo); quien pasa del ID del sistema a su carnet, o a otro carnet que trae el
Excel, se lleva lo suyo (como al reemplazar, cuidado 29); el personal de AVBA con su QR propio (90001…, cuidado 31) no se toca. Un
carnet que pasa a OTRA persona conserva la fotografía, los permisos y el veto que tenía: el aviso lo dice (la caseta enseñaría la foto
de antes: «Cambiar la fotografía»).

**Los requisitos** son los del archivo, salvo que cada fecha de salud dudosa conserva la decisión de
la primera vez mientras su celda no cambie (`Requisitos::conAntes`, cuidado 21): decidirlas todas de nuevo contra el día de este
archivo dio, con las bases reales, 15 diferencias contra la carga de siempre, 2 de ellas vigentes falsos.

**Por qué existe** (sólo en
local, con las bases reales): la base del 15/12/2026 traía la hoja PARO pegada desde un navegador con las fechas al revés (1,201 con
el día y el mes cambiados, 848 vueltas texto y 14,549 celdas vacías con un espacio invisible): cargarla tal cual pasaba a 53 personas
de verde a amarillo sin razón; con las fechas arregladas (sólo esa hoja, a mano, fuera de la plataforma) y «Sustituir», partiendo de
cuatro estados posibles de producción (con la hoja ordenada del 14/12 ya cargada, reemplazada o no con la base corregida, y con el
archivo de las fechas al revés cargado o no), la base queda siempre con las mismas 740 personas y los mismos nombres; sin el archivo
de las fechas al revés, igual campo por campo que la carga de siempre aprobando «Es la misma persona» (0 diferencias); con él ya
cargado, 6 fechas de salud de PARO se quedan con la lectura de esa carga (su celda guardada ya era la mala).

**Las hojas de la base**: una hoja con sus títulos y
sin nadie (la hoja TEMPORAL que el cliente agregó el 14/12/2026, sólo con números de carnet) ya no se anota como parte de la base
(si después la quitan, no «falta») y una anotada basta con que venga, aunque vacía. El historial dice «♻ Base sustituida con el Excel»
con los carnets que tomaron otro nombre. Pruebas: `api_sustituir_test.mjs` y `sustituir_pantalla_test.js` (con `plantas.sh`).
**Una hoja copiada encima de otra** (15/12/2026: el usuario sustituyó con el Excel del cliente «… U11 (3).xlsx» y el resumen decía
«EMERSON» 280 personas, las mismas 280 de PARO: EMERSON no contaba en «quedan» y su gente —unas 100 personas— salía de la base; además
el servidor respondió «Ocurrió un error» al guardar, sin poder saber por qué): dos hojas con al menos `HOJA_COPIA_MIN` (10) personas
iguales —el mismo carnet con el mismo nombre— y el 80 % de la más chica (`Personal::hojasIguales`, con `$filasArchivo`) se dicen en
rojo: la revisión normal (`hojas_iguales`, `#imp-hojas-iguales` de `js/carga-base.js`), el resumen de «Sustituir» (primer aviso, `copia`:
«… Si sustituyes, quien venía sólo en esa hoja sale de la base»), el auxiliar no lo carga (`bloqueoAuxiliar`) y la copia de Drive queda
retenida. Con el archivo real del 15/12 y con la base corregida no avisa; con EMERSON copiado de PARO, sí. Y desde entonces un error
del servidor dice su referencia y, a Administración, el motivo (queda en el «Diagnóstico de la app»: `api/Diagnostico.php`).
**El error de ese día** (gracias a ese motivo: «Illegal mix of collations (utf8mb4_general_ci,COERCIBLE) and (utf8mb4_unicode_ci,
COERCIBLE) for operation '<>'»): el UPDATE que pasa a una persona a su carnet (`$mover` de `importar`: cambiosId y, al sustituir o
reemplazar, cambiosCarnet) comparaba en SQL un valor enviado con un texto fijo (`? <> ''`). En el servidor de producción el valor
enviado y el texto fijo se comparan con reglas distintas y falla; en la base de las pruebas no. Ahora eso se decide en PHP (va 1 o
0) y `php/sql_colaciones.php` revisa que ninguna consulta vuelva a juntar un valor enviado con un texto fijo. Se reproduce con un
MariaDB arrancado con `--skip-character-set-client-handshake --collation-server=utf8mb4_unicode_ci`: con él falló el código de
antes con el archivo del usuario y con el arreglo cargan ese archivo y la base FINAL.
**Lo que no se pudo probar aquí:** la base real del hosting.

**Pendiente** (decidir con el usuario): si al pasar un carnet a OTRA
persona se le debe quitar la fotografía para que la caseta la vuelva a tomar.
