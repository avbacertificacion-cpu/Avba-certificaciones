# Cuidado 46 · «ACCESO DENEGADO: <motivo>» en la base de ingreso

**En TMZ** el motivo lo pone la base por empresa (cuidado 54: no apto, sin revisar, ya no viene) y, con `ingreso.soloBase`, también se niega a quien no
está en la base (`Requisitos::denegadoDe` y `denegadoDe` de `accesos.html`, la misma regla).

**«ACCESO DENEGADO: <motivo>» en la base de ingreso: no entra y la caseta dice por qué** (pedido del usuario, 17/12/2026: «Si en la
columna CN aparece una leyenda "acceso denegado: después de los dos puntos debe existir una justificación" se debe negar el acceso a
esa persona y mostrar el por qué, la leyenda de acceso denegado siempre va al inicio y puede ser en mayúsculas o minúsculas»;
`api/Requisitos.php`, `accesos.html`).

**Sólo en CDU** (regla `tarjeta.ingreso.accesoDenegado` de `api/plantas/cdu.json`): en ATC no
se lee y nada cambia.

**Qué celda:** en la base del 15/12/2026 (sólo en local) la columna CN de «GE Y SUS CONTRATISTAS» no tiene título
y está vacía (la primera libre después de «SANCIONES APLICADAS» y «TIEMPO DE SUSPENSIÓN»); EMERSON y PARO no llegan a la CN (su primera
libre es otra). Por eso se revisan **todas las celdas del renglón**, en cualquier hoja: cuenta la que EMPIEZA con «ACCESO DENEGADO»
—en mayúsculas o minúsculas, con o sin acentos; también «ACCESO NEGADO», «Acceso denegada» o con un signo antes («⛔», «*»)— y lo que
va después de los dos puntos es el motivo («acceso denegado: no presentó su alta» → «NO PRESENTÓ SU ALTA»); «NO ACCESO DENEGADO» o
«ACCESO PERMITIDO» no cuentan, y la celda de la leyenda no se lee como sanción ni como condición de trabajo. Se guarda con sus
requisitos (`q.dn`) y viaja con la copia de la base, la consulta en línea y «Buscar persona».

**Qué hace:** al leer su credencial en
una **ENTRADA**, con los botones o en la tableta sola, la pantalla se pone en **rojo «ACCESO NEGADO»** con el motivo en grande
(«⛔ ACCESO DENEGADO EN LA BASE: NO PUEDE ENTRAR · «NO PRESENTÓ SU ALTA»»), **su entrada no se registra** y el intento queda en las
incidencias («Intentó entrar con acceso denegado en la base», una vez cada 2 min por persona; no la pone en amarillo ni en morado
después; el tablero lo cuenta). Su **SALIDA sí se registra**, en rojo con el motivo a la vista. «Última credencial leída», «Buscar
persona» y «VALIDAR PERSONA» («⛔ NO PUEDE ENTRAR», cuidado 40) lo dicen; también sin internet (con la copia del equipo). Si un teléfono
sin señal y con la base de antes lo deja entrar, el servidor lo registra (ya entró) y responde `denegado`: la tableta lo avisa.
**También al personal de AVBA** (que entra en verde aunque le falte algo, cuidado 28): la leyenda no es algo que le falte, es una
decisión de quien la escribió.

**Sin el motivo** («ACCESO DENEGADO» solo, o con los dos puntos y nada después) se niega igual: la
caseta dice «La base no trae el motivo» y la revisión de «Cargar Excel» lo avisa para que se corrija el Excel.

**La revisión de la
carga** dice cuántas personas traen la leyenda, con hasta 3 motivos (`#imp-denegados`, en rojo) y, persona por persona, «Acceso
denegado: (no) → «…»» con su cambio de color.

**Se lee al cargar la base:** después de escribir la leyenda en el Excel hay que volver a
cargarlo (o que llegue la copia de Drive); para quitarla, se borra del Excel y se vuelve a cargar. Las tabletas, con la página nueva
(cerrar y abrir la app). Pruebas: `php/acceso_denegado.php`, `api_acceso_denegado_test.mjs`, `acceso_denegado_pantalla_test.js` y
`requisitos_paridad_test.mjs` (la caseta y el servidor deciden igual).

**Lo que no se pudo probar aquí:** el Excel real con la leyenda
(la base del 15/12 todavía no la trae) y las tabletas reales.

**Pendiente** (decidir con el usuario): si debe contar sólo la columna CN
(hoy, cualquier celda que empiece así) y si la leyenda necesita una fecha de fin.
