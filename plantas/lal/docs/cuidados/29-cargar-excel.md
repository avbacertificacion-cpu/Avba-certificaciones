# Cuidado 29 · «Cargar Excel» deja cada celda con lo último; quién ya no viene; reemplazar

> **En La Laguna no se carga un Excel de personal** (`Personal::sinCarga`): entrarían sin documentos (cuidado 61).

**«Cargar Excel» deja cada celda con la última información de la base de ingreso** (pedido del usuario: «revisa el último Excel que
te mandé y ajusta lo necesario para que al subir un archivo de ese estilo se actualicen cada una de las celdas con la última
información, porque me parece que hay algunas inconsistencias»; `api/Personal.php` importar, `api/Requisitos.php`, `personal.html`).
**Sólo en CDU** (la base de ingreso: `ids.automaticos` y un archivo con requisitos); en ATC la revisión y la carga no cambian.

**Qué
se encontró** (con las 18 versiones reales, sólo en local): la carga sí deja igual a quien viene en el Excel; las diferencias eran de
lo que no toca: 13 personas que ya no vienen porque el Excel las trae con OTRO carnet (4 renglones de EMERSON que el cliente vació; IDs
del sistema 100xx que no pasaron a su carnet porque el nombre viene escrito distinto), 9 de ellas en ROJO en la plataforma y en verde
en el Excel; un renglón detenido por «un ID nunca cambia de persona» (cuidado 18) que tampoco actualiza sus requisitos; la misma
persona con dos carnets en el Excel; un renglón sin carnet descartado en silencio aunque trae otra empresa (AVBA); y una revisión que
decía «0 con cambios» aunque cambiaban los requisitos de 12 personas.

**Qué hace ahora:** la revisión dice, persona por persona, qué
cambia de sus requisitos («SUA: (vacío) → al corriente») y el color de la caseta antes y después (la primera carga después de publicar
la nueva lectura de fechas cambia a muchas: dice cuántas se guardaron con la versión anterior); un renglón que no se carga dice el color
que se queda y el que trae el Excel (lo que cuesta no aprobar «Es la misma persona»);

**«Ya no vienen en este Excel»**: cada uno con su
renglón sugerido y «Es la misma persona que el renglón…»: aprobarla LIGA el carnet viejo al renglón (tabla `personal_alias`) y en esa
carga y en las siguientes toma su empresa y sus requisitos (conserva su nombre, su fotografía, sus permisos y su historial; un ID 100xx
se queda: puede haber QR impresos con él); la liga vale mientras los dos nombres sigan siendo los aprobados, se puede quitar en la
revisión y la copia de Drive nunca la aprueba sola. A los que no se aprueban, si el archivo es la base completa y son pocos (a lo más
max(10, 5 % de quienes tienen requisitos)), se les marca solos **«NO VIENE EN LA ÚLTIMA BASE DE INGRESO (desde …)»**, en amarillo en la
caseta (`nv`; se quita sola cuando vuelve a venir; el personal de AVBA sigue en verde); si son más, sólo si Administración AVBA lo pide
con una casilla. Avisa la misma persona con dos carnets dentro del Excel (con el color de cada renglón; aparte, los «quizá» con el
nombre escrito distinto en la misma empresa) y el renglón sin carnet que no se carga aunque trae otros datos. Una empresa o un cargo
vacíos en el Excel dejan vacío el dato (si la hoja trae esa columna).

**Un Excel al que le falta una hoja** que traía la última base de
ingreso que se cargó (sus nombres en `ca_ajustes.ingreso_hojas`) no es la base completa: la revisión lo dice en rojo (`hojas_faltan`,
`#imp-hojas-faltan`), su gente no se toca y no se marca «no viene» a nadie, ni con la casilla (revisión: un Excel sin la hoja EMERSON
marcaba a sus 72 personas; con la copia de Drive o el auxiliar, la hoja que falta se sigue esperando; Administración o la planta, que
vieron el aviso, sí dejan como «la base» un archivo con menos hojas). Arreglos que **también valen en ATC y sí se ven** (son arreglos;
revisión): los acentos descompuestos (NFD) se juntan al leer la celda (`LectorTabla::limpio`; «RUBE N DARI O…»: quien está en la base
con el nombre partido sale en la siguiente carga como cambio de nombre, «Nombre: … → …», también en ATC y en su copia de Drive), y
cambiar el ID a mano se lleva sus requisitos (en ATC la caseta y «Buscar persona» enseñan sus requisitos con el ID nuevo; antes se
quedaban en el de antes y salía sin requisitos) y quitar a alguien los borra.

**Medido con las bases reales** (sólo en local; bases
`ca_analisis_p2_*`): como producción (las 17 versiones anteriores con el código de antes y la 3_32 con el nuevo), la revisión de la
3_32 dice 179 personas con cambios en sus requisitos (177 se guardaron con la versión anterior: la nueva lectura de fechas; 18 cambian
de color, 8 de rojo a verde), 13 que ya no vienen, las 13 con exactamente una sugerencia correcta, 9 pares con dos carnets, 6 «quizá» y
1 renglón descartado (de AVBA); aprobando las 13 y la «misma persona» que estaba detenida, **0 diferencias** campo por campo (nombre, empresa,
cargo, requisitos y color) contra la 3_32 cargada sola en una base vacía, y los 13 carnets ligados con los datos de su renglón; sin
aprobar, los 13 quedan marcados «no viene» y una segunda carga no marca a nadie más. Repetida el 10/12/2026 con el código final (también la inducción de 6 meses y el auxiliar): las mismas cifras y 0 diferencias; y ATC con la 3_24 → 3_32 (sólo su primera hoja), el código de HEAD contra el nuevo: la base y los requisitos guardados iguales renglón por renglón y la revisión igual en pantalla (sólo llegan cifras nuevas en cero que ATC no enseña). Prueba corta (vacía → 3_24 → 3_32): nadie en «ya
no vienen» y 0 diferencias salvo el día de referencia del aviso «fecha posterior a cuando se guardó el Excel» en 6 fechas (la decisión
de cada fecha se toma una vez: cuidado 21).

**Esas «0 diferencias» valen con el historial cargado con el código de antes** (como
producción): como cada fecha dudosa se decide la primera vez que llega, el resultado depende de la primera versión cargada; con el
código nuevo, 3_9 → 3_15 → 3_24 → 3_32 (copia de Drive) contra la 3_32 sola en una base vacía, el certificado médico de 4 personas
queda el 12/08/2026 con un historial y el 08/12/2026 con el otro (hoy el mismo color; del 12/08/2027 al 08/12/2027, vencido con uno y
vigente con el otro). Una reinstalación o una planta nueva puede dar otra fecha en esas celdas (revisión). Pruebas: `api_carga_ultima_test.mjs`, `carga_ultima_pantalla_test.js`.
«Últimas cargas de la base» dice además, de cada carga, **quién cambió de color en la caseta** (`colores`, hasta 60, y `colores_total`
en el resumen del historial; `details[data-colores]`): así Administración revisa lo que cargó el auxiliar.
**«Reemplazar la base con este Excel»** (sólo Administración AVBA; pedido del usuario, después de que se cargó una hoja PARO ordenada
y quedaron 51 carnets repetidos y 2 personas con un número equivocado: «se me ocurre hacer una sustitución completa de la información
por esta nueva base, sin perder registros y todo, solo la información»): en «Cargar Excel», la casilla «Reemplazar la base con este
Excel». Marcada, la revisión dice quién **sale de la base** (está en la base y no viene en el archivo), cada uno con su casilla y lo
que se sabe de él: «Su nombre viene en el Excel con el carnet …» (un repetido), «No venía en la base de ingreso (se agregó a mano o
desde la asistencia)», «Pasó por la caseta el …», «Tiene fotografía», «Tiene N permisos», «Está vetado», «Su credencial cuenta su
asistencia». Sale quien vino de una base de ingreso; quien se agregó a mano empieza sin marcar (se queda salvo que se marque). Al
cargar, sale su renglón de la base y sus requisitos; **sus entradas y salidas, su fotografía, sus permisos, su veto, sus incidencias
y su liga de la asistencia se quedan con su ID** (en los reportes, sus entradas de antes dicen «no está en la base» con su nombre; si
vuelve en otro Excel, recupera todo). Quien está con un carnet que el archivo no trae y viene con otro (la única persona con ese
nombre) **pasa a ese carnet** con su fotografía, sus permisos y su veto («Pasan al carnet que trae el Excel»). No se puede con un
Excel más viejo que el último, al que le falta una hoja, con la hoja ordenada o si saldrían más de 60 personas (o el 25 % de la
base). Medido con la base real (sólo en local): la 3_44, más la hoja PARO ordenada cargada por el auxiliar con el código de antes
(como pasó en producción: 53 nuevos), más la base corregida con «Reemplazar»: salen los 51 repetidos, las 2 personas nuevas pasan del
número que les dio la hoja ordenada a su carnet, y la base queda **idéntica** (717 personas, nombre, empresa, cargo y requisitos) a la 3_44 con la
corregida cargada sin el error. Pruebas: `api_reemplazar_test.mjs`, `reemplazar_pantalla_test.js`.
**Pendiente** (decidir con el usuario): si se imprimieron QR con los IDs del sistema 100xx (si no, en lugar de ligarlos se podrían
juntar con su carnet), si «no viene en la última base» debe ser rojo y, en la decisión (d) de las fechas de salud, preferir la lectura
que no queda a 1–2 días del día de guardado (así una carga sola daría lo mismo que con historial).
