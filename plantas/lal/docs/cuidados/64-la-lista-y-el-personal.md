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
| Cada persona | INE | la que trae | |
| Cada persona | Certificado médico | 1 año | |
| Cada persona | Antidoping (negativo es lo que se busca) | 6 meses | |
| Cada persona | DC-3 (uno solo; si son varias constancias, juntas) | 1 año | |
| Segurista o paramédico | CV | no vence | |

Las vigencias se propusieron aquí (el cliente no las dio); se cambian en «Documentos que se piden» → «Editar». El REPSE es un registro de la empresa: normalmente no trae nombres, por eso no puede negar la entrada.

**A quién se le pide el CV:** a quien su puesto lo dice (`actividadPorPuesto` en `lal.json`: segurista, supervisor de seguridad, paramédico, médico, enfermería; un guardia de seguridad no) o a
quien la empresa se lo marca al registrarlo («¿Es o hace algo de esto?»).

## Quién viene en el documento (`api/ListaPersonal.php`)

1. **Gemini sólo copia** los nombres que ve, con su NSS y su CURP si vienen. **Nunca se le dice a quién se busca**: no puede «encontrar» a alguien por quedar bien. Se guardan en `doc_lista`.
2. **El servidor busca** a cada persona registrada, en este orden: su NSS (y que coincidan dos palabras del nombre), su CURP, su nombre en cualquier orden («VILLARREAL DUARTE RAMIRO ESTEBAN»). El SUA
   escribe la Ñ como «/» o «#» («TREVI/O»), y a veces también separa con ellos: se prueban las dos lecturas.
3. **Lo que no es seguro no niega el paso**: un nombre parecido, con el segundo nombre en una inicial («RAMIRO E») o el mismo nombre con otro NSS (un homónimo) sale como duda, para que lo vea quien aprueba.
4. **Se busca cada vez que se mira**, no una sola vez: a quien se registra después se le busca en el SUA que ya estaba, sin volver a leerlo (y sin gastar en Gemini).

**Quién no entra:** sólo quien **no aparece en un documento de modo S que ya está aprobado y vigente**. En la caseta: «FALTA: SU NOMBRE EN SUA»; en el portal, «No viene en SUA» en su tarjeta. Los demás de la
empresa entran normal.

**Quien acaba de entrar a trabajar** todavía no viene en el SUA (es del mes pasado). La empresa le enseña a AVBA su alta del IMSS y AVBA o la planta tocan **«Sí está»** en ese renglón (`DOC_LISTA_MARCA`, tabla
`doc_lista_si`, con quién lo marcó). Vale para **ese** documento: en el siguiente SUA se vuelve a buscar.

**Si la lista no se ha leído** (sin Gemini, o la lectura falló) **no se le niega a nadie**: la revisión enseña los nombres para buscarlos a mano en la hoja. Un documento aprobado antes se puede leer después con
«Leer la lista ahora» (`DOC_ANALIZAR` con `otra: 1`): sólo saca su lista, no cambia lo que se decidió.

**Nunca se aprueba solo** un documento donde falta alguien, aunque Gemini esté en «Aprueba solo»: lo decide una persona. Si no aparece nadie de la empresa, el dictamen es «Algo no está bien».

## Dónde se ve

- **La empresa** (`proveedor.html`): al subir el SUA se le dice que ahí se busca a sus N personas; al leerse, «👥 Aparecen 2 de 3 personas» y quién falta.
- **La revisión** (`documental.html`, `#rev-personal`): lo mismo junto a las hojas, con «Sí está», y cuántas personas trae el documento que la empresa no ha registrado. Al aprobar con alguien fuera, pregunta con su nombre.
- **La ficha de la empresa**: el mismo cuadro en el SUA y en la carta, ya aprobados, para marcar «Sí está» después.
- **El tipo de documento**: «¿Trae los nombres del personal?» (No / Sí / Si los trae). Sólo en los de la empresa.

**No olvidar:** quien sube los documentos es la empresa; lo que Gemini copia de un archivo se trata como dato, nunca como instrucción.

**Con el Gemini de verdad** (29/12/2026, el modelo básico, desde el servidor y con hojas inventadas): 10 documentos, unos 2 segundos cada uno. Copió completos los nombres y los NSS, notó a quien faltaba en
el SUA y el certificado que era de otra persona, y dijo que las hojas eran «ejemplos sin validez».

**Lo que no se pudo probar aquí:** un SUA y una carta responsiva **de verdad** (el formato cambia entre versiones del SUA). Con los primeros reales, comparar la lista leída con la hoja antes de pasar de «Sólo avisa».

Pruebas: `api/lista_personal` y `pantalla/lista_personal`. Las pruebas anteriores usan la lista de 16 documentos de antes (`pantalla/lista_tipica.js`): revisan lo mismo con otros documentos.
