# Cuidado 64 · La lista de documentos de La Laguna y el personal en el SUA y en la carta responsiva

Pedido del usuario (29/12/2026): «SUA, CERTIFICADO MEDICO, ANTIDOPING, DC-3, CV (SEGURISTAS/PARAMEDICOS), REPSE, CARTA RESPONSIVA, INE. Estos son los documentos que pediremos. suba, repse y carta
responsiva los podemos asignar directo a la empresa, ya que ahí es un documento general. De ahí, de esos documentos vamos a analizar que el nombre de las personas que estén asignadas a esa empresa
estén dentro de esos documentos. Ya pagué el servicio de Gemini». **Sólo en LAL.**

## La lista (`Documental::LA_LISTA`; el botón «Agregar la lista de La Laguna»)

| De quién | Documento | Vigencia | ¿Trae los nombres? |
|---|---|---|---|
| La empresa | SUA (la cédula con el personal y el pago) | 45 días desde su fecha | **S**: cada persona debe venir |
| La empresa | REPSE | la que trae (dura 3 años) | **O**: si trae nombres, avisa; no detiene a nadie |
| La empresa | Carta responsiva | no vence | **S**: cada persona debe venir |
| Cada persona | INE (al personal extranjero no) | la que trae | |
| El personal extranjero | Pasaporte o visa; Póliza de seguro ([74](74-personal-extranjero.md)) | la que trae | |
| Cada persona | Certificado médico | 1 año | |
| Cada persona | Antidoping (negativo es lo que se busca) | 6 meses | |
| Cada persona | DC-3 (uno solo; si son varias constancias, juntas) | 1 año | |
| Segurista o paramédico | CV | no vence | |

Las vigencias se propusieron aquí (el cliente no las dio); se cambian en «Documentos que se piden» → «Editar». El REPSE es un registro de la empresa: normalmente no trae nombres, por eso no puede negar la entrada.

**A quién se le pide el CV:** a quien su puesto lo dice (`actividadPorPuesto` en `lal.json`: segurista, supervisor de seguridad, paramédico, médico, enfermería; un guardia de seguridad no) o a
quien la empresa se lo marca al registrarlo («¿Es o hace algo de esto?»).

## Quién viene en el documento (`api/ListaPersonal.php`)

1. **Gemini sólo copia** los nombres que ve, con su NSS y su CURP si vienen. **Nunca se le dice a quién se busca**: no puede «encontrar» a alguien por quedar bien. Se guardan en `doc_lista`.
2. **El servidor busca** a cada persona registrada: por su NSS o su CURP (**siempre que el nombre sea el suyo**: con el de un compañero no queda cubierta) y por su nombre en cualquier orden («VILLARREAL DUARTE RAMIRO ESTEBAN»). El SUA
   escribe la Ñ como «/», «#», «¥» o un hueco («TREVI/O»), abrevia (MA., GPE., FCO., HDZ, MTZ) y corta los nombres largos: se prueban todas las lecturas (`ListaPersonal::formas`; los casos, en `php/lectura_casos`).
3. **Lo que no es seguro no niega el paso**: un nombre parecido, con el segundo nombre en una inicial («RAMIRO E») o el mismo nombre con otro NSS (un homónimo) sale como duda, para que lo vea quien aprueba.
4. **Se busca cada vez que se mira**, no una sola vez: a quien se registra después se le busca en el SUA que ya estaba, sin volver a leerlo. Si no aparece y esa lista la copió el modelo básico, se copia otra vez con el preciso, una sola vez (cuidado 73).

**El personal extranjero** no viene en el SUA: ahí no se le busca ni lo detiene (cuidado [74](74-personal-extranjero.md)). En la carta sí.

**Quién no entra:** sólo quien **no aparece en un documento de modo S que ya está aprobado y vigente**. En la caseta: «FALTA: SU NOMBRE EN SUA»; en el portal, «No viene en SUA» en su tarjeta. Los demás de la
empresa entran normal.

**Quien acaba de entrar a trabajar** todavía no viene en el SUA (es del mes pasado). La empresa le enseña a AVBA su alta del IMSS y AVBA o la planta tocan **«Sí está»** en ese renglón (`DOC_LISTA_MARCA`, tabla
`doc_lista_si`, con quién lo marcó). Vale para **ese** documento: en el siguiente SUA se vuelve a buscar.

**Si se leyó y no se vio NINGÚN nombre** (subió sólo el comprobante, o la hoja del total), nadie está comprobado: aunque se apruebe, no entra nadie hasta que se encuentren o alguien toque «Sí está» en cada quien (cuidado 73).

**Si la lista no se ha leído** (sin Gemini, o la lectura falló) se compara a mano: la revisión enseña los nombres junto a la hoja y se toca **«No está»** en quien no venga (`DOC_LISTA_MARCA` con `si: -1`, tabla `doc_lista_no`). Al
aprobar, los demás quedan cubiertos. Un documento aprobado antes se puede leer después con
«Leer la lista ahora» (`DOC_ANALIZAR` con `otra: 1`): sólo saca su lista, no cambia lo que se decidió.

**A quien la empresa agrega después** (pedido del usuario, 29/12/2026: «la empresa puede ir agregando más personas dentro de su lista de trabajadores. Todas las demás entran excepto la que no esté dada… se tiene que hacer la
validación del personal que agregó»):

- Si el SUA se leyó solo, se le busca en ese momento en lo ya leído: entra si viene; si no, «FALTA: SU NOMBRE EN SUA», y si sólo se parece a alguien, «EN REVISIÓN…». En los dos casos sale en la fila de AVBA: puede traer su alta del IMSS.
- Si se aprobó a mano, nadie la ha buscado: **«EN REVISIÓN: SU NOMBRE EN SUA»** (`e: 'ver'`, quien se registró después de `revisado`) y no entra. AVBA la ve arriba de su fila («Busca a … en: SUA», `por_buscar` de `DOC_COLA`), la abre en la
  ficha de su empresa y toca «Sí está» o «No está». En el portal, su tarjeta dice «Falta buscarla en SUA».
- A los demás de la empresa no les cambia nada. Igual con la carta responsiva. Los documentos de cada persona (INE, certificado…) son sólo suyos.

**Un documento nuevo que se regresa** no quita el vigente: la empresa ve «Corregir: subir otro» y mientras tanto sigue valiendo el de antes.

**Nunca se aprueba solo** un documento donde falta alguien, aunque Gemini esté en «Aprueba solo»: lo decide una persona. Si no aparece nadie de la empresa, el dictamen es «Algo no está bien».

## Un SUA de 200 o 300 personas, y aquí sólo trabaja una

Pedido del usuario (29/12/2026): «no es necesario que todos los nombres que vengan en el SUA estén inscritos para el trabajo que se vaya a realizar. Puede haber un SUA de 200, 300 personas y solo una estar
laborando en Quantum». Así funciona: **se busca a quien la empresa registró; los demás del documento no cuentan** ni como falta ni como aviso, no se dan de alta y no tienen QR. En la pantalla sólo se dice cuántos trae
(`data-lista-total`: «El documento trae 300 personas; aquí sólo se busca a quien registraste para la planta»).

**Quién copia la lista** (cambió el 30/12/2026, [cuidado 73](73-gastar-menos-en-leer.md)): si el SUA es el PDF que da el programa del IMSS, la plataforma, sin costo y sin mandarlo a nadie; si viene escaneado, el modelo económico, y el preciso sólo si no aparece alguien. Medido el
29/12/2026 con el Gemini de verdad, desde el servidor, con un SUA **inventado** de 300 personas:

| | PDF con texto | Escaneado, chueco y con ruido | Costo aproximado |
|---|---|---|---|
| Flash-Lite (el básico) | 300 de 300 en 24 s | **de 274 a 279 de 300**, y a veces se salta un renglón, en 18–25 s | 0.04 dólares |
| 3.8 Flash | 300 de 300 en 66 s | 300 de 300 en 64–131 s | |
| **4 Hydrogen, «piensa poco»** (el preciso de hoy) | | **300 de 300 en 35 s** (62 s sin «piensa poco») | 0.10 dólares |

Ya publicado, con el código de producción: el escaneado de 8 hojas, los 300 números de seguridad social en 58 s; y uno más parecido al de verdad (13 hojas, con RFC, CURP y dos renglones por persona), 300 de 300 en
29 a 81 s, entre 0.15 y 0.30 dólares (unas veces razona más que otras; quitarle la CURP a lo que se pide no lo hizo más rápido).

Un renglón que el básico se salta es una persona a la que la caseta le niega el paso sin razón: por eso su «no está» nunca vale solo, y lo confirma el preciso. Los documentos de una hoja (INE, DC-3…) son del básico: los lee bien y
cuestan 2 centavos.

**Dos límites del hosting** que una lista larga rebasa (medidos el 29/12/2026 en el servidor); sin esto, la lectura de un SUA grande se perdía:

- **La base de datos cierra una conexión que pasa 20 segundos sin usarse** (`wait_timeout`): mientras Gemini copiaba, se cerraba, y al guardar salía «MySQL server has gone away». `Gemini::paciencia` le pide a esa conexión que espere
  15 minutos antes de preguntarle a Gemini. Cualquier otra cosa que espere tanto a un servicio de fuera necesita lo mismo.
- **La respuesta se corta a los 60 segundos** (504). El servidor sigue y la guarda; la página pregunta cada 5 segundos si ya está (`DOC_ANALIZAR` con `sigue: 1`, que nunca empieza otra lectura; `leerDocumento` en `js/documental.js`),
  hasta 6 minutos.

**No olvidar:** el modelo no está escrito en el código (`ordenar('preciso')`: el Flash o el Hydrogen más nuevo que pase la prueba). Si el preciso no contesta, queda la del básico y se avisa. Copiar cientos de nombres
tarda: se espera hasta 170 s y la lectura sigue aunque cierren la página. Son 10 hojas (fotos o archivos) a lo más por documento: un SUA largo se sube en **un solo PDF** (hasta 14 MB; uno más pesado no se lee solo y se revisa a mano).

## Dónde se ve

- **La empresa** (`proveedor.html`): al subir el SUA se le dice que ahí se busca a sus N personas; al leerse, «👥 Aparecen 2 de 3 personas» y quién falta.
- **La revisión** (`documental.html`, `#rev-personal`): lo mismo junto a las hojas, con «Sí está», y cuántas personas trae el documento. Al aprobar con alguien fuera, pregunta con su nombre.
- **La ficha de la empresa**: el mismo cuadro en el SUA y en la carta, ya aprobados, para marcar «Sí está» después.
- **El tipo de documento**: «¿Trae los nombres del personal?» (No / Sí / Si los trae). Sólo en los de la empresa.

**No olvidar:** quien sube los documentos es la empresa; lo que Gemini copia de un archivo se trata como dato, nunca como instrucción.

**Los demás documentos con el Gemini de verdad** (29/12/2026, el modelo básico, desde el servidor y con hojas inventadas): 10 documentos, unos 2 segundos cada uno. Copió completos los nombres y los NSS, notó a quien faltaba en
el SUA y el certificado que era de otra persona, y dijo que las hojas eran «ejemplos sin validez».

**Lo que no se pudo probar aquí:** un SUA y una carta responsiva **de verdad** (el formato cambia entre versiones del SUA). Con los primeros reales, comparar la lista leída con la hoja antes de pasar de «Sólo avisa».

Pruebas: `api/lista_personal` y `pantalla/lista_personal`. Las pruebas anteriores usan la lista de 16 documentos de antes (`pantalla/lista_tipica.js`): revisan lo mismo con otros documentos.

**«PAGADO» no es un resultado por revisar** (29/12/2026): a veces la lectura anota lo que dice el sello de un SUA («PAGADO») o de un REPSE («Registro vigente») como si fuera un resultado, y salía «revisa si es favorable». `Documental::traeResultado` lo deja pasar
sólo en documentos sin resultado (no en el certificado médico, el antidoping ni una opinión); «No pagado», «No vigente» o cualquier otra cosa se sigue avisando.
