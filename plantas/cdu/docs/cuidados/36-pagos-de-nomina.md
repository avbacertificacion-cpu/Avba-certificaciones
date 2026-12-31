# Cuidado 36 · Los pagos de nómina

**Los pagos de nómina: el total de cada persona, sus datos de pago y el comprobante** (pedido del usuario: «necesito un apartado de
pagos de nómina en donde me muestre la cantidad total que debo pagar por persona, así como los datos de pago que subió cada uno.
Adicional, adjuntar el comprobante de pago»; sus respuestas: el sueldo es **por día laborado** —las faltas no se pagan—, se anota
**por puesto** —y a quien gane distinto, el suyo— y el Infonavit y el otro descuento de su ficha **se restan cada semana**;
`api/Pagos.php`, pestaña «Pagos» de `asistencia.html`). En todas las plantas (es el control de asistencia); los datos de pago sólo
existen en CDU (el registro por enlace, cuidado 32).

**Cómo se usa:** Control de asistencia → Pagos → la semana de la nómina (de
domingo a sábado; «‹ Anterior» lleva a la pasada) y la planta. Arriba, el total de la semana, lo pagado y lo que falta por pagar.
«Sueldo por día de cada puesto» (se abre sola si a alguien le falta): el sueldo por día de cada puesto de la gente de esa semana (y,
en CDU, de la lista de puestos del personal de AVBA, `puestosAvba`), **desde la semana que se ve en adelante**: las anteriores se
quedan con el que tenían (tabla `asis_sueldos`, tipo P; la clave del puesto en mayúsculas sin acentos: «Paramédicos» = «PARAMEDICOS»).
Una tarjeta por persona con su **desglose**: días laborados × sueldo por día (de su puesto, o «su sueldo»: «Cambiar su sueldo» en su
tarjeta, tipo C, también desde esa semana; «Usar el de su puesto» lo regresa) + apoyo a foráneos + bonos − descuentos de la semana
(la plantilla, cuidado 35) − Infonavit − otro descuento (su ficha) = **total a pagar**; los días, el apoyo, los bonos y los
descuentos son los de la pestaña Semana (`Asistencia::semana`: el mismo cálculo). Sus **datos de pago**: el banco, el tipo (CLABE, tarjeta o
cuenta), los últimos 4 números y el titular, de su último registro aprobado o de lo que capturó Nómina —lo más reciente de los dos—
(con «⚠ la cuenta está a nombre de otra persona»); el número completo sólo al tocar «Ver la CLABE completa» / «Ver el número completo»
(`ASIS_CUENTA_PAGO` {colaborador_id}), con «Copiar», y junto al titular «Copiar el nombre» (para pegarlo en la transferencia); sin
ninguno, «Sin datos de pago».

**Nómina captura los datos de pago** (pedido del usuario, 19/12/2026, con la foto de la tarjeta de débito
de un supervisor: no todos tienen CLABE ni mandan el registro por enlace): «Poner datos de pago» / «Cambiar datos de pago» en la tarjeta
de cada persona (`form[data-form-cuenta]`: «¿Qué es?» Tarjeta de débito, CLABE o Número de cuenta; el número —se revisa al escribirlo:
la tarjeta con su dígito de Luhn (16 números; 15 de American Express), la CLABE con su dígito de control y su banco sale de ella, la
cuenta de 8 a 20 números—; el banco con su lista; «A nombre de» con «Está a su nombre»; una nota) → `ASIS_CUENTA_PAGO_GUARDAR` (POST;
tabla `asis_cuentas_pago`, nace completa: uno vigente por colaborador, el anterior queda en el historial con quién; «Quitar estos datos»,
`quitar`, regresa a los de su registro). En todas las plantas. Los
avisos: sin sueldo por día, Infonavit u otro descuento sin monto (no se resta), días sin marcar o sin entrada en la semana, total
negativo.

**«Registrar pago con comprobante»**: el monto (el total, se puede cambiar: la confirmación dice si no coincide), la
fecha (hoy; nunca después), una referencia opcional y el **comprobante** (PDF o foto JPG, PNG o WEBP, hasta 10 MB); la
tarjeta pasa a «✔ Pagado $… el …» con «Ver comprobante» y «Quitar el pago».

**El comprobante es opcional** (pedido del usuario, 26/12/2026: «Necesito que en la plataforma se pueda poner como pagado sin subir el
comprobante también»; sólo en CDU). Dos maneras: **«✔ Marcar como pagado»** (`data-marcar-pagado`) en la tarjeta de quien tiene algo
por cobrar, de un toque: pregunta y lo registra con el total calculado y la fecha de hoy; o el mismo formulario sin adjuntar nada
(otro monto, otra fecha o una referencia), que pregunta si se guarda así. En «Pagados» la tarjeta dice **«Sin comprobante»** y trae
**«📎 Adjuntar comprobante»** (`input[data-adjuntar]` → `ASIS_PAGO_COMPROBANTE` {id} + el archivo): sólo a un pago vigente que no lo
tiene; el que ya está nunca se cambia (se quita el pago y se registra de nuevo). El servidor sólo acepta un pago sin archivo si la
pantalla lo dice (`sin_comprobante=1`): un archivo que se perdió en el camino no se guarda como «sin comprobante», da el error. En el
Excel de la semana, el estado dice «PAGADO (sin comprobante)».

**Las pestañas «Por pagar» y «Pagados»** (pedido del
usuario: «Cuando voy pagando cambia a color verde como pagado, pero quisiera que sí se mantuviera en color verde, pero se quitara de
ese apartado… solo me aparezcan los que están verdaderamente pendientes de pago. Los demás los podemos mandar a otra pestaña como
pagados»): la lista empieza en «⏳ Por pagar» (con algo que pagarle o con días laborados, también sin sueldo por día); al guardar el
pago, la tarjeta se queda un momento en verde con «✔ Pagado · pasa a la pestaña «Pagados»» y se va a «✔ Pagados» (cada pestaña dice
cuántos); «Quitar el pago» la regresa a «Por pagar»; sin pendientes, «✔ No hay pagos pendientes». Quien no tiene días ni nada que
pagar va aparte, en «Nada que pagar» (sólo sale si hay alguien). Prueba: `pagos_pantalla_test.js`.

**Lo que se guarda** (tabla `asis_pagos`, un pago vigente
por persona y semana —`uq_vigente`—): lo pagado, lo que daba el cálculo y su desglose en ese momento (con el banco y los últimos 4
números de su cuenta, nunca la CLABE), la fecha, la referencia, quién y cuándo, y el comprobante en `uploads/accesos/pagos/AAAA/MM/`
(cerrada al acceso directo; `descargar.php?tipo=pago_comprobante&id=N`, sólo Nómina y Administración AVBA). Si después cambia la
semana (una falta, un bono), la tarjeta lo avisa («Se pagó con el cálculo de $5,750.00 y ahora da $5,000.00»).

**Quitar el pago**
pregunta por qué y lo deja en el historial (vigente NULL, con quién y el motivo; su archivo se queda); después se puede registrar
otra vez.

**Quién:** sólo Nómina y Administración AVBA (`ASIS_PAGOS`, `ASIS_SUELDO_GUARDAR`, `ASIS_PAGO_REGISTRAR` y
`ASIS_PAGO_COMPROBANTE` —multipart—, `ASIS_PAGO_QUITAR`, `ASIS_CUENTA_PAGO`, `ASIS_CUENTA_PAGO_GUARDAR`; los que guardan, sólo por POST); las vistas previas (la de la
asistencia y la de los perfiles de CDU) sólo ven (`ASIS_PAGOS`, `ASIS_CUENTA_PAGO`). Pruebas: `api_pagos_test.mjs` y `pagos_pantalla_test.js` (con `plantas.sh`).

**Lo que no se pudo probar aquí:**
el selector de archivos de un iPhone real (la foto o el PDF del comprobante desde la app del banco) ni el tamaño real de los
comprobantes.

**Cuando alguien cambia de puesto** (pedido del usuario, 30/12/2026: dos personas de Control de acceso pasan a **Jefe de turno**, uno de día y uno de
noche, y «ganarán 1,050 pesos diarios antes de viáticos»): los pagos usan el puesto que la persona tiene HOY, también al ver una semana
pasada. Si el puesto nuevo no tiene sueldo en esas semanas, saldrían en $0 (y las ya pagadas, con el aviso de que cambiaron). Por eso, al puesto nuevo
se le pone primero el sueldo que esas personas ganaban, desde su primera semana, y después el nuevo desde la semana del cambio (o, si en el
puesto nuevo ya había alguien ganando otra cosa, a la persona se le pone «su sueldo» en esas semanas). El apoyo a foráneos (los viáticos) va
aparte y se suma encima: 7 días de un foráneo son 7 × $1,050 + 7 × $300. Con su prueba en `api_pagos_test.mjs`.

**El reporte semanal en Excel** (pedido del usuario, 19/12/2026: «necesito poder descargar un reporte semanal de las asistencias de las personas y el monto que hay que pagarle, tanto turno de día como turno de noche»): en Pagos, «📥 Reporte de la semana (Excel)» (`#p-excel` → `ASIS_PAGOS_EXCEL`, la semana y la planta que se ven) baja un Excel con «Resumen» (cada turno con sus personas, días laborados, faltas, total, pagado y por pagar) y una hoja por turno («Turno de día», «Turno de noche» y, si hay, «Sin turno asignado» y «Un solo turno»; en ATC, «Semana»): cada persona con lo que pasó cada día (A, F, SE o en blanco), su desglose, el total a pagar, si ya se pagó (con la fecha y la referencia), su banco con el tipo y los últimos 4 números («Tarjeta ···· 6041») y el titular, y sus avisos, con un renglón de totales.
**Una pestaña por puesto** (pedido del usuario, 19/12/2026: «Necesito poder separar supervisores, paramédicos, control de acceso y demás
puestos en pestañas diferentes. Y en cada pestaña poner turno de día, turno de noche en caso de que aplique»): arriba de «Por pagar» y
«Pagados», «Todos los puestos» y una pestaña por cada puesto con gente esa semana, con cuántos (en CDU: Control de acceso, Jefe de turno, Supervisores de
seguridad, Paramédicos, Punto de hidratación —el orden de la lista `puestosAvba`— y después los demás por nombre; «Sin puesto» si alguien no
tiene). Con un puesto elegido: lo que suma (total de la semana, pagado, por pagar y lo de cada turno), «📥 Excel de este puesto» (el mismo
reporte sólo con esa gente: `ASIS_PAGOS_EXCEL` con `puesto`, «· Sólo Supervisores de seguridad» en el título), «Por pagar» y «Pagados» con
cuántos de ese puesto y la lista separada en turno de día y de noche si el puesto los tiene (hidratación, una sola lista, sin filtro por
turno). Arriba sigue el total de toda la semana. La pestaña elegida se recuerda en ese equipo (`ca_asis_pagos_puesto`); con un solo puesto no
salen. Pruebas: las mismas (`api_pagos_test.mjs`: el nombre y el orden de los puestos, el Excel de un puesto; `pagos_pantalla_test.js`: las
pestañas, lo que suma, el Excel, un solo turno, se recuerda y 390 px).

**Pendiente** (decidir con el usuario): un archivo con el formato del
banco para dispersar los pagos, y si el sueldo también debe ponerse desde la ficha del colaborador.
