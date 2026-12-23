# Cuidado 34 · «NO APTO PARA ALTURAS» y demás condiciones de la base

**Las condiciones de trabajo de la base de ingreso: «NO APTO PARA ALTURAS» a la vista en la caseta y en el supervisor** (pedido
del usuario: «para CDU en la columna BS vamos a encontrar unas leyendas. Ahí se van a poner las condiciones de trabajo. Por ejemplo,
no apto para alturas. Cuando el supervisor escanee o cuando los del ingreso escaneen, deberá aparecer esa leyenda de no apto para
alturas. O en su defecto cualquier otra observación que se tenga»; `api/Requisitos.php`, `accesos.html`, `supervisor.html`).

**Sólo
en CDU** (regla `tarjeta.ingreso.condiciones` de `api/plantas/cdu.json`, `Requisitos::condiciones`): en ATC no se lee y nada cambia.
**Qué columna:** en la base 3_41 la columna BS no es la misma en cada hoja (en «GE Y SUS CONTRATISTAS» la BS es el curso «DC3 SGA»;
en PARO es la primera libre después de «TIEMPO DE SUSPENSIÓN»), así que se reconoce **por su título** en cualquier hoja
(`esCondicion`: empieza con CONDICION, RESTRICCION, LIMITACION, LEYENDA, APTITUD, NO APTO, OBSERVACION, COMENTARIO o NOTA, o dice
«CONDICIONES DE TRABAJO» o «RESTRICCION»; también sin título con ese nombre en el renglón de los grupos) y, si una hoja no trae
ninguna, **la columna BS sin título** (`COLUMNA_BS` 70); con título de otra cosa no se toma (en GE sigue siendo el curso). Antes,
una columna así después de la salud se leía como un curso (y «OBSERVACIONES» se ignoraba): ahora se revisa antes que los cursos.
**Qué guarda:** lo que dice, en mayúsculas, con sus requisitos (`q.ct`, hasta 300 letras; varias columnas, juntas con « · »); «NA»,
«-», «NO», «NINGUNA», «SIN OBSERVACIONES» o un número (una fecha de Excel) no; **no va en `k`**: quien no trae nada se queda igual
(su huella no cambia: con la 3_41 real, los 688 requisitos guardados quedan idénticos —la base todavía no trae leyendas—). Viaja con
la copia de la base (`PADRON_CAJA`), la consulta en línea (`PERSONA_EN_LINEA`; al servicio médico no) y «Buscar persona»
(`ACCESOS_PERSONA`, `requisitos.q`) y, para el supervisor, como **5.º dato** de `CURSOS_CAJA` y `CURSOS_PERSONA` (también con su
enlace; quien no trae leyenda sigue con 3 o 4).

**Cómo se ve: como una observación (informativa: no niega la entrada ni cambia el
color de los requisitos):** en la caseta, el recuadro ámbar «⚠ CONDICIONES DE TRABAJO» con la leyenda en grande (21 px) y «De la base
de ingreso» (`htmlCondiciones`, `.cond-caja`) en la confirmación de la ENTRADA y de la SALIDA (dura más y suenan dos tonos:
`hayQueVer`), en «Última credencial leída» y arriba de los requisitos en «Buscar persona» (con internet, lo del servidor: si ya no
tiene, no se enseña la de la copia); en la tableta sola, el renglón «⚠ CONDICIONES DE TRABAJO: …» con el panel en **amarillo**; también
al personal de AVBA (entra en verde, cuidado 28, con su recuadro).

**En la pantalla del supervisor es la prioridad** (pedido del
usuario: «el supervisor debe ver la leyenda de que no se puede realizar trabajos en altura, o que esa persona no puede realizar
trabajos en alturas, y debe ser la prioridad, debe aparecer antes que todos los cursos»): el recuadro va antes que todos los cursos
(`#res-condiciones`, la leyenda a 26 px) y, si dice que NO puede hacer algo («NO APTO PARA ALTURAS», «NO ESPACIOS CONFINADOS»: un
renglón con «NO», «NI», «PROHIBIDO», «RESTRINGIDO» o «IMPEDIDO»; `noPuede`), en **rojo** (`no-apto`, «⛔ CONDICIONES DE TRABAJO») y
**el curso vigente que choca con ella** (su nombre o su grupo trae una palabra de lo que no puede —las primeras 6 letras, sin las de
relleno: ALTURA, ESPACI, CONFIN, IZAJE, GRUA…—; `chocaCurso`) sale primero, aparte, marcado «⛔ NO PUEDE REALIZARLO: NO APTO PARA
ALTURAS» con su vigencia («⛔ 1 curso vigente que NO puede realizar», `#res-restringidos`), no cuenta en «✔ N cursos DC-3 vigentes»
(«Sin otros cursos DC-3 vigentes» si no le queda otro) y el recuadro dice «No puede realizar TRABAJOS EN ALTURAS aunque su curso esté
vigente»; un renglón sin «NO» («SÓLO TRABAJOS EN PISO») va en ámbar y no marca ningún curso. También sin internet (su copia) y con el
código de PRUEBA («NO APTO PARA ALTURAS (EJEMPLO DE PRUEBA)»: su «TRABAJOS EN ALTURAS» sale como que no lo puede realizar). La
revisión de «Cargar Excel» dice cuántas personas traen y hasta 3 ejemplos (`#imp-condiciones`; `resumen`: `condiciones`,
`condiciones_ej`) y, persona por persona, «Condiciones de trabajo: NO APTO PARA ALTURAS → (ninguna)» (`enPalabras`, `cambios`).
**Se aplica al cargar la base**: después de llenar la columna hay que volver a cargar el Excel; las tabletas, con la página nueva
(cerrar y abrir la app). Pruebas: `api_condiciones_test.mjs` y `condiciones_pantalla_test.js` (con `plantas.sh`).

**Pendiente**
(decidir con el usuario): si alguna leyenda debe negar la entrada o ponerse en rojo en la caseta, y si «Buscar persona» de la caseta
también debe marcar el curso que choca con la leyenda (hoy sólo la pantalla del supervisor).
