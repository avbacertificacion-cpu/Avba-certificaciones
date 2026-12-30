# 73 · Gastar lo menos posible en leer, sin dejar afuera a nadie por un error

**El usuario (30/12/2026):** «Optimicemos Gemini para gastar lo menos posible pero que la lectura sea fiable». **Sólo en LAL** (y su área de pruebas).

## El orden, de lo gratis a lo caro (`Documental::analizar1`)

| | Quién lee | Cuándo | Cuesta |
|---|---|---|---|
| 1 | **La plataforma** (`api/LectorPdf.php`) | El SUA que llega como el PDF que da el programa del IMSS: la lista exacta (`ListaPersonal::deTexto`) y, de arriba de la lista, de quién es, su RFC, el mes y la fecha (`Documental::cedulaSua`) | nada |
| 2 | **El modelo económico** | Lo de una hoja (INE, DC-3, CV, REPSE), el SUA escaneado, la carta, el antidoping | 2 centavos una hoja; 35 centavos un SUA escaneado de 300 |
| 3 | **El modelo preciso** | El certificado médico, siempre; lo demás, sólo si el económico no bastó (abajo) | unas 4 veces más: 10 centavos una hoja |

Por eso la ayuda del SUA le pide a la empresa «el PDF que da el programa del IMSS, sin escanearlo». Y hay algo mejor que el dinero: ese SUA **no se manda a nadie**, y trae el NSS de todos los trabajadores de la empresa, también de los que no
vienen a la planta. Si algo de arriba no es claro (dos meses, un formato que no se conoce), sólo eso se le pregunta al económico, sin la lista: unos centavos.

**El comprobante de pago** (`ListaPersonal::dicePago` y `pago`): la cédula es sólo el cálculo, se puede sacar sin haber pagado. Si no se ve, se dice y no se aprueba sola. Vale en el mismo PDF o en el del banco aparte, si trae el RFC o el registro
patronal de esa empresa **y prueba que se pagó ese mes**: la fecha *del pago* es posterior a ese mes, o nombra el mes y dice cuánto se pagó. No cuentan (revisión del 30/12/2026: con todos ellos salía «todo cuadra»): el mismo comprobante de siempre, ni vuelto a
imprimir hoy (una «Fecha:» suelta no es la del pago); la hoja para ir a pagar, aunque diga el mes, prometa «un comprobante de pago» o hable de un «periodo pagado»; uno programado, pendiente o rechazado. Ante la duda no se dice que sí: si viene en su propio archivo o en foto, lo ve
el modelo (dos centavos); si viene dentro del mismo PDF, se le pide a AVBA compararlo. Los textos de la prueba (`php/lectura_casos`) son inventados: falta ajustarlo con uno de verdad.

**Los límites de gasto no lo detienen**: al llegar al del día o del mes, el SUA en PDF se sigue leyendo (`ia_gratis`); lo demás espera. Si además trae la foto del pago, se queda lo que sacó la plataforma (la lista y de quién es) y la foto espera: a
quien no venga en el PDF se le busca ahí cuando se pueda (`luego`).

**La regla que lo hace fiable: a una lectura barata se le cree el SÍ, nunca el NO.** Si el económico encontró a una persona, ahí está (nunca se le dice a quién se busca, no puede inventarla). Si no la encontró, puede ser que se saltó el
renglón: antes de negarle el paso, el preciso copia la lista otra vez.

**El preciso entra cuando:**

- **No aparece alguien** de los registrados, o la lista vino vacía (`faltaAlguien` → `copiarMejor`): copia sólo la lista. También si viene en el SUA de otra empresa de su cadena: puede venir en los dos.
- **Alguien se registró después** y en una lista que copió el económico no aparece, o sólo se parece a uno (`personal.segunda`, en `cruce`): la página lo pide sola (`DOC_ANALIZAR` con `segunda: 1`; «Buscando con más cuidado…»), también con el SUA ya
  aprobado y aunque haya otro nuevo en revisión: con el aprobado decide la caseta, y la tarjeta enseña los dos. **Una sola vez por documento** (`datos.lista_de` pasa a `preciso`).
- El SUA en PDF llegó **junto con otras hojas** que la plataforma no puede leer (una foto) y falta alguien (`lista_de = 'parte'`): se copia sólo la lista de esas otras hojas, no la que ya se tiene.
- **El certificado médico**: directo, sin pasar por el económico. Casi siempre viene a mano (con más de 7 de cada 10 así, empezar por el económico cuesta más) y con él decide un médico. Queda anotado en cada uno (`salud.a_mano`): con los primeros 50, ver si de verdad es así.
- **Un antidoping que no salió bien y claro** (`DocMedicos::convieneOtra`): a mano, sin nombre, fecha o sustancias, de otra persona, vencido, con un positivo o que se contradice. Se supone que suele venir impreso: **no se ha medido**, hay que comparar los
  primeros de verdad con su hoja.
- **El pasaporte o la póliza de un extranjero que salió «mal»** ([74](74-personal-extranjero.md)): no viene entre los asegurados, es de otra persona. Antes de decirle que no, lo confirma el preciso.
- El económico **contestó algo que no se entiende**, o se trabó repitiendo, en una lista o en un antidoping.
- Alguien toca **«Leer otra vez»**: lo leído no le convenció. La lista que sacó la plataforma se queda (es exacta); de la que copió un modelo no se pierde a nadie que ya se había visto. Si en la de la plataforma no viene alguien, la copia también el preciso y se juntan.

**No se paga la copia del preciso** de un SUA que de todos modos se va a regresar (no es un SUA, es de otra empresa, ya venció) ni de uno que no cupo completo.

**Lo que vieron los dos se junta** (`ListaPersonal::juntar`): cada uno se puede saltar un renglón distinto, y quien se registre después se busca ahí. El mismo número con otro nombre no es el mismo renglón (al preciso también se le cruzan). Si el preciso
trajo bastantes menos nombres que el económico, o no se le mandaron todas las hojas, esa copia no se toma como la definitiva.

**Mientras falte volver a buscarla, nadie «no viene»** (`ListaPersonal::pendiente`; revisión del 30/12/2026: a la empresa le salía «algo no está bien, sube el correcto» mientras se buscaba y, si hacía caso, pagaba todo dos veces). El documento sale en
duda, en la persona dice «Buscándola en SUA» y en la caseta «EN REVISIÓN: SU NOMBRE EN SUA» (tampoco entra). Lo dice `cruce` en `personal`, sólo de un documento en revisión o aprobado:

| | Qué pasa | Qué hace la página |
|---|---|---|
| `segunda` | se puede buscar ya | la pide sola, una vez por visita; si se corta el internet, pregunta al volver (el servidor sigue y no se cobra doble) |
| `luego` | ahora no: se llegó al límite del día o del mes, o no contesta ningún preciso | lo dice, sin anunciar una búsqueda que no se va a hacer; se busca cuando se pueda |
| `sencilla` | ya se intentó dos veces y no sirvió | «No aparece»; a quien revisa le ofrece «Leer la lista otra vez» |

Sólo cuenta como intento (`datos.lista_fallas`) lo que de verdad se le preguntó a un modelo.

**Si no copió NINGÚN nombre, nadie está comprobado**, aunque el documento se apruebe: a cada quien le queda «EN REVISIÓN: SU NOMBRE EN SUA» hasta que se encuentre o una persona toque «Sí está». Al aprobarlo se pregunta. Igual si el preciso confirma que no trae nombres o si después se apaga la
lectura. (Revisión del 30/12/2026: la pantalla decía «nadie entra con este documento» y en la caseta entraban todos.) Uno que se aprobó **comparándolo a mano** y se lee después sin ver nombres se queda como se aprobó. Si el documento está mal por otra cosa, o ya se regresó, lo que no vio la lectura barata no se le dice a la empresa ni va en el motivo (`callar`).

**Cuando el preciso no contesta**, queda lo del económico y se dice («Se leyó con la lectura sencilla…»): el documento sale en duda, nunca se regresa ni se aprueba solo, y esas hojas no se reutilizan. Una falla de la conexión no se cobra y no cuenta como intento
(se vuelve a buscar cuando se abra); una respuesta cortada sí se cobra, y no se pide otra vez. Con una lectura buena ya guardada, nunca se cambia por la del económico.

**Si ese día ningún preciso contesta**, Administración lo ve en su menú, en ámbar: «Se está leyendo, aunque no del todo bien» (`LEE_SIN`; «No está leyendo», en rojo, es sólo cuando no se lee nada) y se vuelve a buscar cada hora, sin fijarse en que «cuesta más» que el económico: antes de publicarse, un «Lite» que quedaba en su lugar se quedaba para siempre.

Se cambia en «Lectura automática» → «El modelo» (`ia_lista`: `ahorro` por omisión, `siempre` o `mismo`; el `preciso` que guardaba la pantalla de antes no cuenta).

## Lo que se cobra, y por eso se cuida

Google cobra lo que se manda (cada hoja son unos cientos de «tokens») y, **de 5 a 8 veces más caro, lo que contesta**; lo que «piensa» cuenta como respuesta.

- **Cada persona en un solo texto** («12345678901 VILLARREAL DUARTE RAMIRO ESTEBAN»): con «nombre», «nss» y «curp» por separado, las etiquetas repetidas eran casi la mitad de la respuesta.
- **Que piense lo menos posible** (`thinkingLevel`: `minimal` en los Lite, `low` en los demás; el Hydrogen, si no se le dice, piensa «mucho»). Copiar no pide razonar. A un modelo que no lo acepta se le pide sin eso y se recuerda unos días (`ia_sin_opciones`).
- **El detalle de cada hoja** (`mediaResolution`): mucho en una lista escaneada (renglones chiquitos), poco en un PDF con letras (Google recibe su texto aparte, sin cobro), lo normal en lo demás.
- **Cada respuesta tiene un tope** (`RESPUESTA`, 8,000 tokens; `RESPUESTA_LISTA`, 40,000, unas 1,800 personas): un modelo a veces se traba repitiendo lo mismo y Google cobra todo, hasta 65,000. Cortada no se pide otra vez.
- **Nunca cambiarse solo a un modelo más caro** (`Gemini::sinGastarMas`): cada versión puede cobrar distinto (del Flash-Lite 3.1 al 3.5, lo que contesta subió 67 %). Si sale uno nuevo que cuesta más, o del que no se sabe el precio, sólo se avisa. Los que sí se
  saben están en `conocidos` de `api/precios-lectura.json`: **al revisar los precios, agrega ahí los nuevos**. Si Google retira el que se usa, se cambia al que haya: peor es dejar de leer. Guardar en «El modelo» con la misma elección tampoco lo cambia,
  si el que se usa sigue leyendo bien (`cambiarModelo`).

## Cuándo se fía la plataforma de un PDF (`LectorPdf::lista`)

Decir «está completa» y equivocarse le niega el paso a alguien o deja pasar a quien no viene. Por eso pide **todo** esto, y si algo falta lo lee el modelo, como si fuera una foto:

1. El archivo se abrió entero: sin contraseña, partes dañadas, hojas de más ni dos versiones.
2. Lo que dicen las letras es lo que se ve: nada invisible, tapado, del color de su fondo, fuera de la hoja o en una capa apagada; sin notas ni campos encima; ninguna hoja es una imagen (tampoco un escaneo con letras puestas por un programa, que a veces
   se equivocan). **Lo que el lector no sabe dibujar no se da por visto** (máscaras, mezclas, tintas especiales, recortes con letras, y lo escrito sobre una imagen, un degradado o una figura que no llena su marco): un revisor escondió a una persona de más de 50 maneras, la más
   fácil, en Excel, con letra del color de la banda.
3. Cada persona trae su NSS con el dígito verificador bien y su nombre en el mismo renglón, y el RFC o la CURP, si vienen, son de ese nombre.
4. El documento dice cuántas son («Total de Cotizantes: 300») y son ésas, ni una más ni una menos.
5. El nombre viene completo: con apellidos y nombre en columnas aparte, no se fía.

El RFC de arriba de cada hoja dice de qué empresa es cada quien (`empresas`). Con el SUA de dos (el suyo y el de su subcontratada, en un PDF o en varios) sólo cuenta la gente de la registrada, y se dice; «Leer otra vez» no se lo pide al modelo, que copiaría a todos.

**Al modelo también le llegan las letras de adentro del PDF**, no sólo lo que se ve: puede copiar a quien nadie ve en la hoja. Si el lector encontró letras que no se ven, o no sabe si se ven (`escondidos`), se dice («hay que comparar la lista con ella») y no se aprueba solo.

Si trae algo pegado como imagen (el alta de alguien nuevo, la foto del pago), la lista vale y lo pegado lo ve el modelo. Una fuente falsa en TODOS los renglones no se puede descubrir sin dibujar la hoja: por eso quien aprueba la ve.

Está hecho aquí, sin librerías ni programas de fuera, y con sus propios límites (tamaño, memoria, 8 segundos): un archivo hecho para tumbar el servidor se rechaza. Además se apunta un intento antes de abrirlo, y a los tres ya no se abre solo. Se comparó con las dos librerías de PHP que hay: ninguna avisa si el texto se ve.

**Medido el 30/12/2026** con 263 PDF inventados de 26 programas distintos: los 171 que se debían leer salieron exactos y ninguno se aceptó con error; tampoco los 80 y tantos que hicieron dos revisores con trampa. Un SUA de 300, un segundo a lo más. En
`tests/referencia/pdf` quedó una selección (95): si se cambia el lector, no basta con que lea los buenos.

**Lo que no se pudo probar: un SUA de verdad.** Si su formato es distinto, el lector no se fía y lo lee el modelo (cuesta, pero no se equivoca). Por qué no se fió queda en `datos.pdf` de `doc_analisis`, sin datos de nadie: **con los primeros reales, revisarlo**
(`SELECT JSON_VALUE(datos, '$.datos.pdf') FROM doc_analisis`). La duda principal: si «Total de Cotizantes» cuenta también a quien sólo trae una baja o cero días.

## Lo que se decidió no hacer

- **La opción «Flex» de Google** (mitad de precio): puede tardar de 1 a 15 minutos y rechazar la petición. Ahorraría 2 pesos al mes y quien sube su documento se quedaría esperando.
- **Pedirle al preciso sólo los apellidos con cierta letra**, para que conteste menos: ahorraría 2 o 3 pesos al mes y no se ha medido si se salta a alguien.
- **Menos detalle en las fotos de una hoja:** ahorra 3 décimas de centavo y se empiezan a confundir los números de la CURP.

## Regla para quien programe

**Nunca usar el lector de verdad en pruebas sin decirle antes al usuario cuánto costaría** (cuidado 69). Todo se prueba con el de mentira, que ya puede contestar distinto según el modelo y cobrar como Google (`gemini_falso.mjs`: `respuesta` y `uso` como
funciones, `comoCobra`). `api/gastar_menos` falla si un cambio vuelve a mandar al preciso lo que no hace falta.

Pruebas: `api/gastar_menos`, `api/gemini`, `api/gasto_lectura`, `api/lista_personal`, `pantalla/gemini`, `pantalla/lista_personal`, `php/lector_pdf`.
