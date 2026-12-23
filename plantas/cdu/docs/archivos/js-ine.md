# `js/ine.js`

Reconoce una INE para no registrarla como credencial de acceso.

**¿Es una INE?** (cuidado 17): `CA_INE.esIne(texto)` con el texto que reconoció la cámara: sus letreros («INSTITUTO NACIONAL ELECTORAL», «CREDENCIAL PARA VOTAR», «CLAVE DE ELECTOR»), «IDMEX» del reverso o un CURP completo. Sólo para que ENTRADA, SALIDA, INCIDENCIA, OBSERVACIÓN y la lectura continua no registren una INE como credencial de acceso.

**De la INE no se lee ningún dato** (pedido del cliente): en el INGRESO TEMPORAL sólo se toma su foto, que se queda en el teléfono.
