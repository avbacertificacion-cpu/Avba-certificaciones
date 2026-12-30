# Cuidado 60 · La nómina de El Clérigo: un solo QR por persona

Pedido del usuario (26/12/2026): «prepara todo para el módulo del pago de nómina de clérigo». El módulo es el de siempre (la asistencia, 15; los pagos, 36; el
registro por enlace, 32; el turno de día y de noche, 37). **Lo que cambia, sólo en TMZ: el personal de AVBA de la nómina es el de «Personal por empresa»
(cuidado 54), con el mismo QR que ya tiene.** Reglas `avbaDeLaBase: true` y `plantaDelPersonal: "EL CLÉRIGO"` de `api/plantas/tmz.json`; `Planta::avbaDeLaBase()`.

**Por qué.** En CDU el personal de AVBA tiene dos QR: el carnet del cliente y el propio (90001…, cuidado 31). Siguieron pasando con el de antes y la nómina, que
sólo cuenta el propio, les dio 0 días. Aquí ya no hay QR propio aparte: se quitó `ids.propios` (70001…). Nadie había recibido uno.

**Cómo se usa** (Administración AVBA; el menú trae «Pagos de nómina», que abre `asistencia.html#pagos`):

1. **Colaboradores** se llena solo con la gente de la empresa AVBA que sigue en «Personal por empresa» (`BaseEmpresas::deAvba`, `Asistencia::traerDeLaBase`).
   El puesto queda vacío: lo que esa base llama «cargo» es el área. Se le pone su puesto y su turno. Quien no sea de la nómina se da de baja: sigue entrando y no
   se vuelve a agregar.
2. **Sueldo por día** de cada puesto, o el propio, en Pagos.
3. **Sus datos de pago**: a mano, o con el enlace de Registros. El formulario no pregunta por ningún QR (`un_solo_qr` en `REG_FORM`): quien ya tiene el suyo lo conserva y a
   quien es nuevo le aparece en ese mismo enlace cuando Nómina lo aprueba (el texto lo dice, para que nadie llegue a la puerta sin QR).
4. Cada semana (de domingo a sábado): los días salen de la caseta; se paga y se adjunta el comprobante.

**Los días cuentan desde siempre** (`QR_DE_SIEMPRE`): un QR de aquí nunca pasa a otra persona, así que lo que leyó la caseta antes de abrir la nómina también son sus
días. En las otras plantas la credencial cuenta desde el lunes de la semana en que se liga; con eso se perdía el domingo, que es cuando empieza la semana de la
nómina. A quien se da de baja y regresa se le cuenta desde el domingo de esa semana, no lo de en medio.

**A quien se da de alta en Nómina** (en Colaboradores o al aprobar el registro de alguien nuevo) se le busca por su nombre en la empresa AVBA y conserva su QR; si no
está, se agrega ahí, apto, con el QR que le toca (`qrDeLaBase`, `BaseEmpresas::agregarAvba`). Si hay dos con el mismo nombre no se adivina: se elige en «Ligar
credenciales». Con varias empresas de AVBA, va a la que tiene más gente; sin ninguna, lo dice.

**No cambia:** quién puede (sólo Nómina y Administración AVBA; la planta, la caseta y el cliente no ven sueldos, cuentas ni comprobantes), la CLABE completa sólo al
pedirla, y ATC y CDU, que siguen como estaban. El carnet verde de AVBA (cuidado 38) aquí no existe: el QR se imprime o se manda por correo desde «Personal por empresa».

**Depende de la caseta:** si no se le lee el QR al entrar, ese día sale «sin entrada». Se corrige en Pase de lista o con la plantilla de la semana. Un día **omitido** por pruebas
(`omitidos.html`) tampoco cuenta como trabajado: la página y su mensaje lo avisan.

Pruebas: `api_nomina_un_qr_test.mjs` (de punta a punta en el servidor) y `nomina_un_qr_pantalla_test.js` (el menú, Colaboradores, el teléfono de quien se registra, el pago).
