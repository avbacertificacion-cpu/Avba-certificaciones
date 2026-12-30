# Cuidado 59 · El resultado de cada lectura: verde o rojo, sin fotografías y sin nada que tocar

Pedido del usuario (24/12/2026): «Para TMZ vamos a quitar el tema de las fotografías. No va a tomar fotografías. Y si ya se le negó el acceso por parte de
cualquiera de las cuentas, la pantalla debe marcar completamente en rojo y decir que el personal no está autorizado para entrar. El registro de las entradas y
las salidas debe ser automático. Cuando un QR se lee, debe aparecer en verde si está autorizado, en rojo si no. Y si vuelve a leer el QR, debe aparecer como
salida marcada. No necesitamos que la persona apruebe o desapruebe. Y hay que hacer una validación, que el QR no se pueda leer continuamente, que creo que eso
ya lo tenemos con un par de segundos». **Sólo en TMZ.**

**Las reglas** (`tarjeta` de `api/plantas/tmz.json`; las cuatro se pueden regresar sin tocar código):

| Regla | Qué hace |
|---|---|
| `resultadoSimple: true` | el resultado de la cámara, sin botones y sólo con estos colores |
| `entradaSalidaSeg: 10` | cuánto tiene que pasar para registrarle lo contrario al mismo QR |
| `fotoPersona: false` | la fotografía de la persona ni se toma ni se enseña |
| `foto: false` | tampoco la de la credencial en cada lectura, que se quedaba en el equipo |

**Los colores** (toda la pantalla; `procesarContinuo` de `accesos.html`):
- **Verde**, «ENTRADA REGISTRADA»: está autorizada y no estaba adentro. **Azul**, «SALIDA REGISTRADA»: ya estaba adentro (cuidado 52: cómo decide).
- **Rojo**, «PERSONAL NO AUTORIZADO PARA ENTRAR» con el motivo (`textoNegado`): la negó la planta, la caseta o Administración, nadie la ha autorizado, no está en
  la base, está vetada o le faltan documentos. No se registra. Con internet se le pregunta al servidor en cada lectura: lo que negó otra cuenta vale al momento.
- A quien niegan **estando adentro**, su salida sí se registra (si no, el sistema creería que sigue en la planta): «SALIDA REGISTRADA» en rojo, «YA NO ESTÁ
  AUTORIZADO PARA ENTRAR». La siguiente vez, rojo sin registrar. (LAL: también a quien se le vencieron sus documentos o fue dado de baja, con lo que le falta. Salía
  azul, como cualquiera, y se enteraba al otro día en la puerta.)
- Una incidencia, una observación o un permiso se leen escritos en la misma pantalla, sin cambiar el color (en CDU, amarillo o morado). En **amarillo** sólo sale
  a quien no se pudo buscar porque el equipo todavía no tiene la base: no se sabe si está autorizado.

**El mismo QR no se lee continuamente**: mientras siga frente a la cámara no se vuelve a leer; hay que retirarlo 6 segundos (`MISMA_MS` de `js/lector-qr.js`), y
abajo lo dice (`avisoRepetido`; en LAL, lo que toca a cada quien: abajo). Además tienen que pasar 10 segundos desde que se registró: antes, «ENTRADA YA REGISTRADA» y no se guarda nada. La pausa es de
cada QR: la fila no espera. Antes eran 5 minutos y un botón; subirla es cambiar `entradaSalidaSeg`.

**Lo que dice si el QR sigue enfrente** (LAL, 30/12/2026; `siSigueEnfrente` de `accesos.html`, `repetido` y `repetidoMal` de `mostrar`). A todos les decía «Ya se leyó este QR… Para marcar la salida, vuelve a pasarlo»: al de otra planta, al de un
volante y a quien había salido en rojo, que entendían que quedaron registrados. Ahora el que no es de aquí se repite en rojo («Ese QR no es de una credencial»); a quien salió en rojo, «No puede pasar: retira el QR y pasa con el guardia»; a quien
sale, «Ya se registró tu salida»; y cómo marcar la salida, sólo a quien acaba de entrar en verde.

**Autorizar o negar** ya no está en la pantalla de la cámara (cuidado 57): en «Buscar persona» y en «Personal por empresa».

**Corregir sin botones:** si alguien olvidó marcar su salida y regresa antes de 16 h, su lectura cuenta como salida: que vuelva a pasar su QR y queda su entrada. El
guardia también puede borrar un registro en la lista.

**Sin fotografías, también en el servidor** (`Planta::fotografias`): las que había no se enseñan ni se entregan (`descargar.php` responde 404) ni bajan a los
equipos; la que mande una tableta con la página de antes no se guarda (queda sólo su aviso, para que la saque de su cola). Las de cada credencial que un equipo
tenía guardadas se borran al abrir la caseta. No aplica a los documentos de los contratistas ni a la foto de un permiso.

Prueba: `caseta_simple_pantalla_test.js`, con las reglas de verdad. Las de los botones (`entrada_salida_auto`, `caseta_autoriza`, `documento_oficial`) prenden la forma
de antes con `con_correccion` de `correr.sh`. **No se pudo probar aquí:** la cámara real de la tableta.
