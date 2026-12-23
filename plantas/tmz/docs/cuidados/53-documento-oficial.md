# Cuidado 53 · Entrar con la INE, la licencia o el pasaporte (APAGADO: en TMZ se entra sólo con el QR)

**Apagado desde el 23/12/2026** (pedido del usuario: «Recuerda que la lectura será solo de qr»): `tarjeta.documentoOficial` en `false` en
`api/plantas/tmz.json`. La cámara lee sólo el QR de cada persona (su ID, desde el 30001, o el carnet «TMZ-0001»), no baja el lector de documentos, el
botón del guardia dice «Con el QR de cada persona» (`textoLeer`), y el portal de las empresas y la invitación hablan del QR. El servidor rechaza ligar
documentos (`DocumentoOficial::disponible`). Para volver a prenderlo basta poner la regla en `true`: lo de abajo es lo que hace entonces. Sus pruebas
siguen corriendo con la regla prendida sólo en el laboratorio (`con_documento` de `tests/referencia/correr.sh`).

**TMZ: se entra enseñando un documento oficial —la INE, la licencia o el pasaporte— y el QR queda de respaldo** (pedido del usuario,
22/12/2026: «Y si en TMZ validamos la entrada con documentos oficiales el principal es ine o licencia, de ahí pasaporte, con eso evitamos generar
qr»; a la propuesta de la INE como principal, la licencia y el pasaporte como alternativas y el QR sólo de respaldo: «Si»;
`api/DocumentoOficial.php`, `js/documento/`, `js/lector-qr.js`, `accesos.html`).

**Sólo en TMZ** (regla `tarjeta.documentoOficial` de
`api/plantas/tmz.json`): en ATC y CDU no se baja ni se pregunta nada y todo sigue igual.

**Qué se lee:** de la **INE, por atrás**, los tres
renglones de abajo (los de «<<<»: traen el número, la fecha de nacimiento y el nombre, y se comprueban con sus números de control); del
**pasaporte**, los dos de la hoja de la foto; de la **licencia**, su código (QR, PDF417…: cada estado la hace distinta y no trae el nombre en un
formato común). Los QR del reverso de la INE sólo llevan a la página del INE: no se usan.

**Cómo sabe quién es** (`deQuienEs`): 1) por la **liga**
que ya tiene ese documento; 2) la primera vez, por su **nombre**: si en la base hay UNA sola persona que se llama así —y la CURP que tenga
registrada no dice otra fecha de nacimiento—, es ella y su documento queda ligado solo: nadie hace nada antes; 3) si se parece, hay dos que se llaman
igual, el renglón de la INE (30 letras) no deja ver su segundo nombre («CESAR E») o es una licencia (la primera vez), la pantalla sale en **amarillo** «PASA CON EL GUARDIA» y el guardia toca «Buscar a la persona», la busca, compara su
cara con el documento y la confirma: queda ligado y sigue con su entrada. Quien no está en la base no entra. Una lectura con los números de control
mal **nunca** se toma (se vuelve a leer). «Quitar» un documento es definitivo para el sistema: ya no lo vuelve a ligar solo por el nombre, sólo si
el guardia dice que sí es suyo (`bloqueada`). Si a un ID le ponen el nombre de OTRA persona (no una corrección), la INE de la anterior deja de abrir
(la liga guarda cómo se llamaba en la base). El código de una licencia sólo sirve si trae algo propio (un folio, no una dirección igual para todos), no
se le pasa a otra persona sin quitárselo antes y, si ya se ligó a dos distintas, no se vuelve a aceptar. Mientras alguien enseña su documento en el
recuadro, el QR de quien sigue en la fila no se registra. De ahí en adelante es una lectura como cualquiera: su entrada o su salida (cuidado 52) con TODAS las
revisiones (sus documentos del control documental, el veto, su fotografía la primera vez…). Vale con la tableta sola, con los botones, en «VALIDAR
PERSONA» y en «Buscar persona» («Con qué entra»: qué documentos tiene, «Quitar» y «Ligar su INE, licencia o pasaporte»).

**Privacidad:** del
documento sólo se guarda una **huella** (con la sal de la planta, el número y sus fechas, mil vueltas de SHA-256: dar con el número tomaría años) y de quién es; el número, el nombre, la fecha y la imagen se leen en la
tableta y no se guardan ni salen de ella (tampoco la foto de la lectura, ni la cara de esa imagen si es una licencia: arriba del código está la propia licencia; la prueba lo busca en todo lo que guarda la tableta, en lo que manda y en la base).
Es distinto del INGRESO TEMPORAL de las visitas, donde la INE sólo se fotografía (cuidado 17: sigue igual).

**Sin internet** también: las ligas de
todas las tabletas viajan con la consulta de cada minuto y una nueva espera en la tableta. Un documento es de una sola persona; el de alguien dado de baja pasa
a su registro nuevo; si se cambia el ID, las ligas se van con él.

**El portal de las empresas** (`documento_oficial` en las respuestas del control
documental): pide el nombre «como viene en su INE», al registrar a alguien dice «Para entrar no necesita QR» y con qué entra, y el QR está en su
tarjeta como «QR de respaldo»; la invitación por correo también lo dice.

**Medido aquí** con documentos inventados (`tests/referencia/documentos_muestra.js`:
nunca una INE real, ni en las pruebas): la INE se reconoce en ~0.4 s, el número salió bien en 89 de 90 fotos simuladas (chuecas, borrosas, con reflejo, con
poca luz) y nunca uno equivocado como bueno; con 6,000 nombres comunes inventados, el 96 % se reconoce solo la primera vez y al resto lo confirma el guardia. Pruebas: `api_documento_oficial_test.mjs` y `documento_oficial_pantalla_test.js` (con `tests/referencia/plantas.sh`).

**Lo que no se pudo probar aquí:** una INE, una licencia y un pasaporte de verdad con la cámara de la tableta (la «Medición
del lector» del Diagnóstico de la app dice cuántas leyó y en cuánto tiempo, sin datos) y las credenciales viejas del IFE, que pueden no traer esos renglones. El
supervisor y el servicio médico siguen leyendo sólo el QR (o el número).

**Pendiente** (decidir con el usuario): decirlo en el aviso de privacidad y si las
visitas también deben entrar así.
