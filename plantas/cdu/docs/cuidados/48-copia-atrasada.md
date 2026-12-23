# Cuidado 48 · Una copia atrasada del Excel no regresa lo más nuevo

**Una copia ATRASADA del Excel no regresa lo más nuevo** (pedido del usuario, 19/12/2026: «yo subí la base o el Excel actualizado, pero la
otra persona no tiene esas actualizaciones. ¿Qué podríamos hacer para que, aunque él siga trabajando en su misma base, intente subir y sí
le deje, obviamente, pero no borre las actualizaciones que ya tenemos?»; pasó ese día: Administración cargó la base con los DC-3 de 39
personas, hecha sobre la copia de las 07:47, y regresó lo que el auxiliar había cargado de las 08:29 a las 09:17 —6 personas volvieron a
amarillo o rojo y una que había agregado quedó «no viene»—; `api/HistorialCeldas.php`, `Personal::importar`, `js/carga-base.js`).

**Sólo
en CDU** (la base de ingreso: `$ingreso`); en ATC nada cambia (ni se crea la tabla).

**El historial:** cada carga anota, de cada celda que
cambia de cada persona (nombre, empresa, cargo y cada requisito: `in`, `me`, `ad` —éstos como vienen en el Excel, `r`: una nueva lectura
de fechas no es un cambio—, `im`, `su`, `cu:<curso>|<grupo>`, `sa`, `ct`, `dn`; y `@base`, si está en la base), el valor que reemplazó
(`hasta`) y el de ahora (`desde`, `por`), con la hora de esa carga como su identidad (`horaNueva`: nunca dos cargas en el mismo
segundo); tabla `personal_celdas` (nace completa; una fila por clave, campo y valor).

**Qué cargas conoce un Excel** (`evidencia`,
`conoce`): por cada carga, cuántas de sus celdas trae el archivo con el valor que dejó (la conoce) y cuántas con el que reemplazó (no la
conoce); una carga que el archivo no conoce —le falta la mayoría de sus cambios; la de la misma cuenta se da por conocida salvo que le
falten `PROPIA_FALTAN` (3) o más— deja sus celdas como están (`fusionar`: SE QUEDA LO MÁS NUEVO) y quien entró a la base con ella no se
marca «no viene» con ese Excel. Lo demás se carga como siempre: también un valor que ya se había tenido (el SUA que vuelve a estar al
corriente, una leyenda que se quita) si el archivo conoce la carga que lo cambió. Por qué así y no «un valor que ya se reemplazó nunca
regresa»: eso bloquearía el IMSS que vuelve a estar de alta o quitar un «ACCESO DENEGADO»; así, dos personas con copias distintas suman
lo de cada quien. La duda que queda: una carga de OTRA cuenta que cambió una sola celda, y un archivo que la regresa a propósito — se
queda lo más nuevo y la revisión lo enseña.

**La revisión** (`atrasado` de `PADRON_IMPORTAR`: `celdas`, `personas`, `lista` —cada
persona con `que`, lo de ahora → lo que dice el Excel, en palabras: `Requisitos::cambios`—, `cargas` —las que el archivo no conoce, con
quién y cuándo—, `se_quedan_base`, `puede_regresar`, `regresan`): el aviso azul «📌 Este Excel está atrasado en N celdas de M personas…
Se queda lo más nuevo» (`#imp-atrasado`, `htmlAtrasado`, la lista `#imp-atrasado-l` con `li[data-atrasado]`, `#imp-atrasado-base`), la
confirmación y el mensaje lo dicen y el historial de cargas lo anota (`atrasado`, `atrasado_personas`, `atrasado_regresan`).

**Regresar**
(sólo Administración AVBA, nunca el auxiliar, la planta ni la copia de Drive): la casilla «Cargar lo que dice el Excel» de cada persona
(`input[data-regresar]`, `REGRESAR`; viaja como `regresar` [clave]).

**«Sustituir toda la base»** no junta nada (el Excel manda): su
resumen avisa (`t` «atrasado»).

**Sembrar** (`api/sembrar_historial.php`, sólo desde la terminal del servidor; desde internet, 404): con
una copia vieja del Excel, lo de ahora queda como lo que dejó una carga que esa copia no conoce (`HistorialCeldas::sembrar`, a la hora en
que se guardó la copia); sin cambiar la base. Sirve para lo que se cargó antes de que existiera el historial: hasta que cada celda tenga
su historia, una copia vieja se carga como antes. Pruebas: `api_copia_atrasada_test.mjs` (dos cuentas con copias distintas, el SUA que
vuelve, «regresar», sustituir, sembrar, ATC) y `copia_atrasada_pantalla_test.js` (390 px).

**Lo que no se probó aquí:** con las bases
reales en el servidor.

**Pendiente:** que cada quien trabaje sobre una sola copia compartida sigue siendo lo mejor.
