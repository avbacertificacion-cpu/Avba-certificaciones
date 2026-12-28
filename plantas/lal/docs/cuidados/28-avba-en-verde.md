# Cuidado 28 · El personal de AVBA entra en verde aunque le falte algo

**El personal de AVBA entra en verde aunque le falte algo** (pedido del usuario: «En el ingreso, los que vengan con la compañía Avba
deben aparecer en verde aún cuando les falte algo, solo los de Avba»; `api/Requisitos.php`, `accesos.html`).

**Sólo en CDU** (regla
`tarjeta.ingreso.exentas` de `api/plantas/cdu.json`, `["AVBA"]`): en ATC nada cambia.

**Quién:** la persona cuya empresa en la base del
personal trae la palabra AVBA completa, sin acentos ni puntos («AVBA», «AVBA INSPECTIONS», «AVBA ICM»; «AVBAR» no) —la misma regla del
perfil «Personal de AVBA» (`Asistencia::esEmpresaPropia`)—.

**Qué cambia:** al leer su credencial en una ENTRADA no se le revisan los
requisitos de ingreso (inducción, certificado médico, antidoping, sanciones) ni la ruta crítica (IMSS y SUA, cuidado 26): entra y se
registra en verde, sin la caja de requisitos, con los botones y en la tableta sola; el servidor no avisa `ruta_critica` de su entrada y la
caseta no anota el intento.

**Lo que sigue igual:** lo que no es algo que le falte —un veto (rojo: no entra), sus incidencias, sus
observaciones o un permiso vencido (amarillo)—. «Buscar persona» sigue enseñando sus requisitos, para saber qué le falta, en una caja
verde («PERSONAL DE AVBA · Entra en verde aunque le falte algo»), sin «NO PUEDE ENTRAR». La revisión de «Cargar Excel» no lo cuenta
entre quienes no podrán entrar y dice cuántos son de AVBA.

**Pasar a alguien de la base a (o sacarlo de) una empresa exenta** no lo carga
el auxiliar ni la copia automática de Drive (cuidado 30: sin eso, «AVBA INSPECTIONS» en el Excel dejaba entrar en verde a alguien sin
IMSS ni SUA); Administración y la planta, sí. Otra empresa se agrega a la lista sin tocar código. Medido con la base 3_24
(sólo en local): las 23 personas de AVBA (hoja PARO) tenían algo pendiente: 15 sin antidoping (amarillo) y 8 sin IMSS ni SUA (rojo, la
entrada negada); con la regla, las 23 entran en verde. Un intento de entrar sin IMSS o SUA que ya se haya anotado a alguien de AVBA se
queda en su historial (no pinta nada; Administración lo quita desde «Buscar persona»). Pruebas: `php/ruta_critica.php`,
`api_ruta_critica_test.mjs`, `avba_verde_pantalla_test.js`.
