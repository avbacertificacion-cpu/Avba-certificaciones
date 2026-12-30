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

**La regla que lo hace fiable: a una lectura barata se le cree el SÍ, nunca el NO.** Si el económico encontró a una persona, ahí está (nunca se le dice a quién se busca, no puede inventarla). Si no la encontró, puede ser que se saltó el
renglón: antes de negarle el paso, el preciso copia la lista otra vez.

**El preciso entra cuando:**

- **No aparece alguien** de los registrados, o la lista vino vacía (`faltaAlguien` → `copiarMejor`): copia sólo la lista, y lo que el económico sí había visto no se pierde (`ListaPersonal::juntar`). Quien viene en el SUA de otra empresa de su
  cadena no cuenta: otra lectura no lo cambia.
- **Alguien se registró después** y no aparece en una lista que copió el económico (`personal.segunda`): la página lo pide sola (`DOC_ANALIZAR` con `segunda: 1`; «Buscando con más cuidado…»), también con el SUA ya aprobado. **Una sola vez por documento**
  (`datos.lista_de` pasa a `preciso`); si el preciso no contesta, dos intentos.
- El SUA en PDF llegó **junto con otras hojas** que la plataforma no puede leer (la foto del comprobante de pago) y falta alguien (`lista_de = 'parte'`): se copia sólo la lista de esas otras hojas, no la que ya se tiene.
- **El certificado médico**: directo, sin pasar por el económico. Casi siempre viene a mano (con más de 7 de cada 10 así, empezar por el económico cuesta más) y con él decide un médico.
- **Un antidoping que no salió bien y claro** (`DocMedicos::convieneOtra`): a mano, sin nombre, fecha o sustancias, de otra persona, vencido o con un positivo. Suele venir impreso: si todo cuadra, basta el económico.
- El económico **contestó algo que no se entiende** en una lista o en un antidoping.
- Alguien toca **«Leer otra vez»**: lo leído no le convenció. Si el preciso no contesta, se queda la lectura que ya había: nunca se cambia una buena por la del económico.

**Cuando el preciso no contesta**, queda lo del económico y se dice («Se leyó con la lectura sencilla…»): el documento sale en duda, nunca se regresa ni se aprueba solo, y esas hojas no se reutilizan.

Se cambia en «Lectura automática» → «El modelo» (`ia_lista`: `ahorro` por omisión, `preciso` o `mismo`).

## Lo que se cobra, y por eso se cuida

Google cobra lo que se manda (cada hoja son unos cientos de «tokens») y, **de 5 a 8 veces más caro, lo que contesta**; lo que «piensa» cuenta como respuesta.

- **Cada persona en un solo texto** («12345678901 VILLARREAL DUARTE RAMIRO ESTEBAN»): con «nombre», «nss» y «curp» por separado, las etiquetas repetidas eran casi la mitad de la respuesta.
- **Que piense lo menos posible** (`thinkingLevel`: `minimal` en los Lite, `low` en los demás; el Hydrogen, si no se le dice, piensa «mucho»). Copiar no pide razonar. A un modelo que no lo acepta se le pide sin eso y se recuerda (`ia_sin_opciones`).
- **El detalle de cada hoja** (`mediaResolution`): mucho en una lista escaneada (renglones chiquitos), poco en un PDF con letras (Google recibe su texto aparte, sin cobro), lo normal en lo demás.
- **Cada respuesta tiene un tope** (`RESPUESTA`, 8,000 tokens; `RESPUESTA_LISTA`, 40,000, unas 1,800 personas): un modelo a veces se traba repitiendo lo mismo y Google cobra todo, hasta 65,000. Cortada no se pide otra vez ni al preciso.
- **Nunca cambiarse solo a un modelo más caro** (`Gemini::sinGastarMas`): cada versión puede cobrar distinto (del Flash-Lite 3.1 al 3.5, lo que contesta subió 67 %). Si sale uno nuevo que cuesta más, o del que no se sabe el precio, sólo se avisa. Los que sí se
  saben están en `conocidos` de `api/precios-lectura.json`: **al revisar los precios, agrega ahí los nuevos**. Si Google retira el que se usa, se cambia al que haya: peor es dejar de leer.

## Cuándo se fía la plataforma de un PDF (`LectorPdf::lista`)

Decir «está completa» y equivocarse le niega el paso a alguien o deja pasar a quien no viene. Por eso pide **todo** esto, y si algo falta lo lee el modelo, como si fuera una foto:

1. El archivo se abrió entero: sin contraseña ni partes dañadas.
2. Lo que dicen las letras es lo que se ve: nada invisible, tapado, en blanco, fuera de la hoja o en una capa apagada; sin notas ni campos encima; ninguna hoja es una imagen (tampoco un escaneo con letras puestas por un programa, que a veces se equivocan).
3. Cada persona trae su NSS con el dígito verificador bien y su nombre en el mismo renglón, y el RFC o la CURP, si vienen, son de ese nombre.
4. El documento dice cuántas son («Total de Cotizantes: 300») y son ésas, ni una más ni una menos.

Está hecho aquí, sin librerías ni programas de fuera, y con sus propios límites (tamaño, memoria, tiempo): un archivo hecho para tumbar el servidor se rechaza en un momento.

## Lo que se decidió no hacer

- **La opción «Flex» de Google** (mitad de precio): puede tardar de 1 a 15 minutos y rechazar la petición. Ahorraría 2 pesos al mes y quien sube su documento se quedaría esperando.
- **Pedirle al preciso sólo los apellidos con cierta letra**, para que conteste menos: ahorraría 2 o 3 pesos al mes y no se ha medido si se salta a alguien.
- **Menos detalle en las fotos de una hoja:** ahorra 3 décimas de centavo y se empiezan a confundir los números de la CURP.

## Regla para quien programe

**Nunca usar el lector de verdad en pruebas sin decirle antes al usuario cuánto costaría** (cuidado 69). Todo se prueba con el de mentira, que ya puede contestar distinto según el modelo y cobrar como Google (`gemini_falso.mjs`: `respuesta` y `uso` como
funciones, `comoCobra`). `api/gastar_menos` falla si un cambio vuelve a mandar al preciso lo que no hace falta.

Pruebas: `api/gastar_menos`, `api/gemini`, `api/gasto_lectura`, `api/lista_personal`, `pantalla/gemini`, `pantalla/lista_personal`, `php/lector_pdf`.
