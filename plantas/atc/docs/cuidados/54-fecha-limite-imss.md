# Cuidado 54 · La fecha límite del IMSS es la fecha límite para entrar

> **EN PAUSA desde el 23/12/2026** (pedido del usuario: «En ATC vamos a pausar la funcionalidad que acabamos de agregar… déjalo hasta que yo te dé la
> indicación. La implementación sí se va a hacer, solo hay que omitirla por el momento, no hay que eliminarla»). La regla `ingreso.limiteImss` de
> `api/accesos-tarjeta.json` está en **false**: a nadie se le niega la entrada por su IMSS, la carga del Excel no lee la columna, ninguna pantalla la
> menciona y lo que ya estuviera guardado no se usa ni se borra (`Requisitos::de`). El código y sus pruebas siguen.
>
> **Para reactivarla, sólo cuando el usuario lo indique:** `limiteImss` en true, un commit «ATC: …» que la publique y **volver a cargar el Excel** (la
> revisión dice a cuántos les negaría la entrada, antes de guardar). Las tabletas que ya estaban abiertas lo saben en un minuto (`limite_imss` de
> `ACCESOS_ALERTAS_16H`: `aplicarLimiteImss`); para volver a pausarla, igual. Las pruebas la encienden sólo en su laboratorio
> (`tests/referencia/pantalla/regla_imss.js`) y revisan también la pausa, con fechas ya cumplidas guardadas.
>
> Encendida o no, «TIPO DE INDUCCIÓN» (el registro del cliente) no se lee como la fecha de la inducción: si no, al cargar ese Excel la caseta
> avisaría de requisitos que ese archivo no trae.

**ATC: la fecha límite del IMSS es la fecha límite para entrar** (pedido del usuario, 22/12/2026: «En ATC tenemos en la base que subimos o en el
Excel que subimos, tenemos una columna que es fecha límite de IMSS, válida, pero creo que es la columna P. Esa va a ser la fecha límite para
ingreso, es decir, si ahí dice 20 de enero del 2026, ese día ya no se le podrá dar acceso»; `api/Requisitos.php`, `api/Personal.php`,
`accesos.html`, `js/carga-base.js`, `personal.html`).

**Sólo en ATC** (regla `ingreso.limiteImss` de `api/accesos-tarjeta.json`; las otras plantas no la tienen: CDU usa su
ruta crítica).

**De dónde sale:** del registro de inducciones del cliente («INDUCCION CONTRATAS»): en
el renglón 1, «ALTA DE SEGURO (IMSS)» abarca de la N a la Q y, en el 2, la P dice «FECHA VENC.» (el alta más los meses de vigencia; con fórmula).
Se reconoce por sus títulos —en uno o en dos renglones: IMSS, seguro social o alta de seguro, y un vencimiento, límite o vigencia; no los meses ni
el estatus— y en la revisión se ve y se cambia con su letra («Fecha límite del IMSS»: «P · ALTA DE SEGURO (IMSS) · FECHA VENC.»). Una columna que
no trae fechas no se toma.

**Qué hace:** ese día (inclusive) y los que siguen, al leer su credencial en una ENTRADA —con los botones, la lectura
continua (el panel de la app en rojo) o sin señal— **rojo «ACCESO NEGADO · IMSS VENCIDO: NO PUEDE ENTRAR»**, sin registrar su entrada; el intento
queda en las incidencias (una vez cada 2 min; el tablero lo cuenta). Su **SALIDA sí** se registra. «Buscar persona» y «VALIDAR PERSONA» lo dicen
(«IMSS vigente: puede entrar hasta el 19/01/2027»). El día es el de la lectura; el del equipo, si no hay señal. Si una tableta que no lo sabía la
deja entrar, el servidor lo registra (ya entró) y responde `imss_vencido`.

**Se guarda al cargar el Excel** (`personal_requisitos`, `vi`; con lo
demás que tuviera guardado): antes de publicar esto la plataforma no guardaba la columna, así que **hay que volver a cargar el Excel**; hasta
entonces no se le niega la entrada a nadie.

**Sin fecha, entra como siempre** (y lo que no es una fecha —«PENDIENTE»— o un año imposible, tampoco
pone límite: la revisión lo cuenta). La misma persona en varios renglones (el registro agrega uno por inducción): vale su fecha más nueva. Un Excel
sin esa columna no borra las que ya estaban. Sólo cuentan los renglones **con ID**.

**La revisión** dice de qué columna salen, cuántos NO podrán
entrar desde hoy y quiénes, a cuántos se les vence en 7 días, y avisa si son muchos («revisa que el archivo tenga las fechas al día»); la
confirmación lo repite; la copia de Drive se retiene si dejaría fuera a más de max(30, 10 %).

**«Sólo actualizar la fecha límite del IMSS»**: no
agrega personas ni cambia nombres, empresas o puestos, y si el ID es de otra persona en la base no se la pone.

**Cuando alguien renueva**,
Administración o el administrador de la planta cambian su fecha en Personal y permisos (la tarjeta «Fecha límite del IMSS» dice quiénes ya no entran
y a quiénes se les vence); el siguiente Excel manda. Vale para todos, también el personal de AVBA (en ATC no hay empresas exentas). Medido con el
registro del 2/12/2026 (sólo en local): 889 personas con ID, 762 con fecha y **todas del 21/12/2026** (alta 21/11 más 1 mes): con ese archivo, hoy
nadie de esos 762 entraría; hace falta el registro con las altas renovadas. Las tabletas, con la página nueva (cerrar y abrir la app). Pruebas:
`api_imss_atc_test.mjs` e `imss_atc_pantalla_test.js` (con `plantas.sh`; el Excel lo arma `tests/referencia/excel_imss_atc.py`, con personas
inventadas) y `requisitos_paridad_test.mjs`.

**Pendiente** (decidir con el usuario): si quien no trae fecha tampoco debe entrar, si se debe avisar
unos días antes al leer la credencial y si también cuentan los otros vencimientos del registro (la inducción, el VoBo médico y la carta sindical).
