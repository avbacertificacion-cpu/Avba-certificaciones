# Cuidado 21 · Inducción, salud y cursos DC-3; el supervisor y su enlace especial

> **En La Laguna** no hay base de ingreso: lo que ve el supervisor es la constancia DC-3 **aprobada** en Control documental, vigente o vencida, con su fecha
> (`Requisitos::cursosDe`, de la lista `dc` de cada persona). La que falta, está en revisión o se regresó no sale, y el personal de AVBA y de la planta no la sube.

**Requisitos de ingreso: salud, inducción y cursos de cada persona** (pedido del usuario: «tenemos salud, exámenes médicos, y ahí
dice que ya están vencidos… Nos tiene que dar ese aviso de que está vencido. Todos los que estén aprobados en calificación de
inducción también, la vigencia de inducción y toda esa información»; y el siguiente paso: «un supervisor de izajes haga el escaneo
del QR… y le muestre la información de los cursos que tiene activos… C3, andamiero, montacargas, LOTO»; `api/Requisitos.php`).
**De dónde salen:** de la misma base de ingreso que se carga en «Personal y permisos» (CDU: el Excel «GE Y SUS CONTRATISTAS» con la
columna CARNET; también llega sola de Drive, cuidado 19): el certificado médico («CERTIFICADO APROBADO» bajo «SALUD (EXAMENES
MEDICOS)»), el antidoping, la inducción (fecha, calificación y vigencia), cada curso DC-3 con la columna de vigencia que le sigue
(alturas, espacio confinado, izaje, montacargas, andamiero, LOTO, primeros auxilios, NOM-…: 32 tipos en la del cliente) y las
sanciones. Se reconocen por el título de cada columna, así que otra base con esos títulos también sirve; el teléfono no se lee y el
N° IMSS y el SUA, sólo en CDU (la ruta crítica, cuidado 26). Se guardan por persona (`personal_requisitos`) y van a las tabletas con la copia de la base: **la caseta avisa
sin señal**.

**Qué dice:** al leer la credencial en una **ENTRADA**, la caja «REQUISITOS DE INGRESO»: ✖ lo que falta o venció (sin
inducción, inducción no aprobada o vencida, certificado médico o antidoping vencidos —si la base dice «VENCIDO», o su fecha más lo
que dura— o que no tiene, una sanción, o un resultado que dice que no pasó: «DENEGADO», «NO APTO», «POSITIVO» —antes salía sólo como
aviso; «APTO CONDICIONADO» o «NEGATIVO» siguen como aviso—): **la pantalla en amarillo**, como con una incidencia; ⚠ lo que vence pronto (15 días); ✔ lo
vigente («Inducción vigente hasta 02/06/2027»).

**No niega la entrada** (eso es el veto, en rojo: cuidado 20): el guardia ve y decide.
En la SALIDA no se revisan.

**«NA»** (también «N/A» o «NO APLICA») en el certificado médico o el antidoping es que **no aplica** (respuesta
del usuario; en la base de CDU, la gente de la ambulancia): no se le pide y la caseta dice «✔ Antidoping: no aplica»; vacío, «-» o «.» es
que no lo tiene («✖ SIN ANTIDOPING»).

**Las fechas de salud escritas mes/día** (sólo CDU, regla `fechasMesDia`; pedido del usuario: «necesito que sean las fechas correctas y en efecto están vigentes»): el cliente mezcla «12/03/2026» (3 de diciembre) con «03/12/2026»; una fecha que se puede leer de las dos formas se decide la primera vez que llega contra el día en que se guardó ese Excel y **después la celda conserva esa fecha mientras no cambie** (se guarda la celda tal cual), aunque el cliente vuelva a guardar el archivo otro día o llegue la copia de Drive: antes 5 celdas reales cambiaban de fecha entre versiones, siempre hacia un falso vigente. El certificado y el antidoping de un renglón se leen de la misma forma cuando así quedan cerca (a 30 días o menos). Una fecha posterior al día en que se guardó el Excel avisa «… es posterior a cuando se guardó el Excel (…): revisa», nunca sale vigente, salvo que se explique (**la versión 2 de las fechas**, con la base 3_37; pedido del usuario: «hay fechas que no aparecen, hay cosas que marca como vencido… Ajusta el sistema para que acepte eso»): si con uno o dos años menos es la otra fecha de salud del renglón, era **el año mal escrito** («11/25/2028» con el certificado del «11/25/2026»: vale el 25/11/2026 y la caseta lo dice); si no pasa de lo que dura el examen, es **su vencimiento** (el antidoping «28/05/2027» en un Excel guardado el 09/12/2026: vigente hasta el 28/05/2027, «(la fecha del Excel es su vencimiento)»).

**La inducción decide la fecha dudosa**: los exámenes se hacen en el mes antes de la inducción, así que de las dos lecturas vale la que queda de 30 días antes hasta el día de la inducción (un antidoping «04/12/2026» con la inducción del 06/12/2026 es el 4 de diciembre, no el 12 de abril: salía vencido); nunca una de después. Lo que ya se había decidido en una carga anterior se queda salvo esa evidencia. También: la fecha de la inducción escrita en la columna de la calificación ya no dice «INDUCCIÓN NO APROBADA (46365)» (10 personas de una contratista), «PENDIENTE LLEGADA» sin fechas dice «SIN INDUCCIÓN (PENDIENTE LLEGADA)» (antes «no aprobada»: 55 personas), la vigencia igual a la fecha se calcula con la fecha y una fecha con un error de dedo («06-1226», «06-11-226») se entiende.

**Los errores de dedo del médico** (15/12/2026; pedido del usuario: «las columnas que llena el médico no están estandarizadas, pone cualquier cosa»): «31/1072026» («/» escrito como «7»), una fecha sin un separador («31102026») y un año imposible a un número del bueno («20/09/2826») se leen corregidos y la caseta dice lo que traía el Excel; lo que ningún sistema puede saber es si «12/01/2026» es el 12 de enero o el 1 de diciembre: por eso, en el archivo donde escribe el médico, esas dos columnas van con el formato del mes en letra (dd/mmm/aaaa) también en las celdas vacías (así ve «12/ene/2026» al escribir y lo corrige si no era) y la plataforma las lee tal cual. Lo de la calificación, «PENDIENTE LLEGADA», la vigencia igual a la fecha y el IMSS vacío con su SUA (cuidado 26) se ve sin volver a cargar la base (en cada tableta, con la página nueva: cerrar y abrir la app); las fechas de salud se deciden al cargar: hay que volver a cargar la base (la primera carga después de publicarlo decide de nuevo, una vez, cada celda guardada con la regla anterior; la revisión lo cuenta como «guardadas con la versión anterior»). En la inducción, una vigencia anterior a la fecha es un año mal escrito (se corrige la que está después de cuando se guardó el Excel) y «NA» sólo quita la inducción si lo dice la fecha o todas las celdas que traen algo; **la calificación** que dice que no pasó («NO APROBADO», «DESAPROBADO», «REPROBADO VENCIDO») es ✖ y «VENCIDO» se revisa con la vigencia (regla `ingreso.calificacionEstricta`, sólo CDU: en ATC la calificación sigue como siempre).

**La inducción vale a lo más 6 meses** (respuesta del usuario: «Son 6 meses de vigencia»; regla `tarjeta.ingreso.induccion.maxMeses` 6, sólo CDU; en ATC, la vigencia del Excel): si la vigencia del Excel pasa de la fecha más 6 meses menos un día (la regla del cliente) por más de 10 días, vale la fecha más 6 meses menos un día y la caseta lo dice («Inducción vigente hasta 07/06/2027 (el Excel dice hasta 08/12/2027: la inducción vale 6 meses)»); la fecha más 18 meses menos un día es el año de la FECHA mal escrito y se queda la vigencia. Se aplica al decidir (no al guardar): no hace falta volver a cargar la base. Medido con la 3_32 (sólo en local): cambian exactamente las 9 personas de una contratista que traen 08/12/2026 → 08/12/2027 (ahora hasta 07/06/2027), ninguna cambia de color hoy; la de 18 meses (06/12/2025 → 05/06/2027) se queda; las demás traen 180 a 183 días.

**Las fechas con el mes en letra se leen tal cual** (pedido del usuario, 15/12/2026: «Valida las fechas, estandarízalas para que funcionen con nuestro sistema, porque hay unas que vienen con día, mes y año y otras año, mes y día»): en el certificado médico y el antidoping el sistema decide si «05/11/2026» es día/mes o mes/día (lo de arriba), pero una fecha que el Excel enseña con el mes en letra («05/nov/2026») ya no tiene esa duda —quien la escribió o la revisó vio el mes— y se lee tal cual: el lector de Excel la entrega como «AAAA-MM-DD» (`LectorTabla::estilosMesEnLetra`) y `Requisitos::lecturas` le da una sola lectura (la fecha posterior a cuando se guardó el Excel se sigue revisando: su vencimiento, el año mal escrito o «revisa»). Así queda el archivo corregido que se le entrega al usuario (todas sus fechas con el mes en letra): lo que dice el Excel es lo que usa la caseta, y una fecha que se corrija ahí se lee como se escribió. La celda guardada antes con su número de serie cambió: se decide de nuevo, tal cual. Las bases del cliente traen una sola celda así. Prueba: `php/fechas_mes_en_letra.php`.

**Cuánto dura lo que viene sólo con su fecha** (regla `ingreso` de `api/accesos-tarjeta.json`, sin tocar
código; cada planta en `tarjeta.ingreso`): inducción 6 meses (la del cliente: su vigencia es la fecha más 181 días), certificado
médico 12, antidoping 6 y un curso sin columna de vigencia 12 (en la del cliente todos los DC-3 vencen al año). Los del certificado y
el antidoping los confirmó el usuario (se midieron en la base del cliente: ningún certificado con fecha pasa de 335 días y los de más de
un año dicen «VENCIDO»; los antidoping con fecha son de los últimos ~5 meses).

**Los cursos** (para el
supervisor): «Buscar persona» (por ID, por el carnet «AVBA-0001» o con «📷 Leer credencial») enseña sus requisitos y sus cursos, los
vigentes primero, cada uno con su vigencia y cuándo lo tomó. Medido con la base real (sólo en local): 265 personas, 87 con inducción
vigente y 178 sin inducción, 6 certificados y 65 antidoping vencidos, 457 cursos. Pruebas: `api_requisitos_test.mjs` y
`requisitos_pantalla_test.js`.
**El perfil del supervisor** (pedido del usuario: «un perfil para supervisor, una pantalla muy básica solo con un botón muy grande que
pida escanear qr y muestre todos los cursos Dc3 que tiene activos»; `supervisor.html`, perfil SUPERVISOR): **sólo en CDU** (`perfiles` de
`api/plantas/cdu.json`; en ATC el perfil no existe y su lista de Cuentas no cambia) y lo crea Administración AVBA en Cuentas. Su pantalla
tiene **un solo botón muy grande**: lee el QR del carnet (o se escribe su número) y enseña de quién es y **sus cursos DC-3 vigentes**,
los que vencen pronto en ámbar y los vencidos aparte («no cuentan»).

**Sirve sin internet**: al entrar baja su propia copia
(`CURSOS_CAJA` → `ca_cursos`: de cada persona sólo su ID, nombre, empresa y cursos —sin permisos, salud ni inducción: no los necesita—,
aparte de la de la caseta) y se pone al día sola con señal; si un curso está vigente lo decide el equipo con la MISMA regla del servidor
(la prueba lo compara con «Buscar persona»). No registra nada (el servidor le rechaza todo lo demás) ni ve fotos.

**Sin iniciar sesión:
una dirección especial** (pedido del usuario: «Para los supervisores no será necesario iniciar sesión, solo debe ser una URL especial»;
`api/EnlaceSupervisor.php`): Administración AVBA crea en Cuentas el «Enlace para supervisores» (`supervisor.html#k=<clave>`, con su QR para
abrirlo con la cámara del teléfono) y se lo manda a los supervisores; quien lo abre entra directo a su pantalla, sin usuario ni contraseña, y
el teléfono lo recuerda. La clave va en el fragmento de la dirección (no llega al servidor al abrir la página ni queda en sus registros) y las
consultas la mandan en un encabezado; con ella sólo se baja la copia de los cursos y las reglas del lector, nada más. Quien tenga el enlace ve
los nombres, empresas y cursos del personal: si llega a quien no debe, «Cambiar el enlace» lo deja sin servir y el teléfono que lo tenía borra
su copia en cuanto tiene señal; «Desactivar» lo quita. La cuenta de supervisor sigue funcionando, pero ya no hace falta.

**El código de prueba**
(pedido del usuario: «Agrega un código de prueba y mándamelo para que lo busque desde el perfil»; regla `tarjeta.qr.prueba` de
`api/plantas/cdu.json`, «99999»): su QR (en Cuentas, junto al enlace) enseña en la pantalla del supervisor una «PERSONA DE PRUEBA» con cursos
de ejemplo armados a partir de hoy (vigente, con la vigencia calculada, por vencer y vencido), también sin internet y sin la base; no es una
persona de la base y en la caseta, el servicio médico y la tableta sola el lector no lo registra (ni escrito a mano). Prueba:
`supervisor_pantalla_test.js`.

**Lo que no se pudo probar aquí:** la cámara de atrás de un teléfono real leyendo el carnet enmicado
(reflejos, distancia, luz) y abrir el enlace en los teléfonos de los supervisores (iPhone/Safari puede borrar lo guardado de un sitio que no
se usa en 7 días: con la dirección completa —que trae la clave— vuelve a entrar y a bajar los cursos).

**Pendiente:** si alguno de
estos avisos debe negar la entrada; verlos en el tablero y su Excel (el usuario eligió primero las observaciones: cuidado 16).
