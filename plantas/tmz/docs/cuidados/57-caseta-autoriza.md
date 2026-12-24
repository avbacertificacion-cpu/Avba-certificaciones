# Cuidado 57 · La caseta autoriza o niega la entrada

Pedido del usuario (24/12/2026): «Necesito que caseta en Tamazunchale también pueda autorizar o denegar entradas». **Sólo en TMZ**: regla
`tarjeta.guardiaAutoriza` de `api/plantas/tmz.json` (en `false`, sólo el administrador de la planta y Administración AVBA, como antes). La usan la cuenta
del guardia y quien registra como él (Administración AVBA, cuidado 56).

**Es el mismo ¿APTO? de la base por empresa (cuidado 54), no otra lista**: lo que decide la caseta vale en ese momento, en todas las tabletas, hoy y los demás
días, hasta que alguien lo cambie. Una sola respuesta a «¿puede entrar?», y lo último que se dijo es lo que vale: la caseta puede autorizar a quien la planta
marcó no apto, y la planta lo ve y lo puede regresar. En la hoja de Google se escribe como cualquier cambio de la plataforma.

> **Desde el 24/12/2026** la pantalla de la cámara ya no trae botones ([cuidado 59](59-resultado-sin-tocar.md)): se autoriza o se niega en «Buscar persona», y las
> cuentas con nivel de administrador de la planta también en «Personal por empresa». El primer punto de abajo vale sólo con `resultadoSimple` en `false`.

**Dónde** (`accesos.html`: `aptoDe`, `abrirAutoriza`, `#v-aut`):
- En la cámara, el rojo de quien no es apto (o que la planta no ha revisado) trae **«✔ Autorizar su entrada»**; al autorizarla se registra su entrada con esa
  misma lectura, pasando por todas las demás revisiones. El verde trae **«Guardia: DENEGAR»**, y ofrece quitar la entrada que se acaba de registrar.
- En la pantalla roja de los botones de una en una (Administración).
- En «Buscar persona», el botón que toque. A la persona de la base por empresa el guardia ya no le ve «Vetar»: con «Denegar» basta y no hay dos formas de negar.

**Con qué cuidado** (`BaseEmpresas::deCaseta`, acción `CASETA_APTO`):
- **Autorizar pide la contraseña de la cuenta**: la tableta está a la mano de quien pasa, y si no, cualquiera se autorizaría solo. **Negar pide el motivo**,
  que sale en la pantalla roja; no pide contraseña porque es lo seguro y lo que urge.
- Queda a nombre de la cuenta, con la hora («la revisó CASETA…» en «Personal por empresa»). Al autorizar a quien estaba NO APTO, la nota guarda qué decía antes:
  «Autorizó la caseta: … (estaba NO APTO: …)». Lo que había por confirmar del nombre no se pierde.
- **Sólo eso**: el guardia no ve la base, ni agrega, corrige o quita gente, ni manda QR. A quien no está en la base (o se quitó) lo agrega la planta.
- **No salta otras cosas**: un veto, los documentos de un contratista o la ruta crítica siguen negando la entrada.
- Con señal: la decisión es de la base. Lo decidido vale en ese equipo al momento (`ponerApto`) y en los demás con su siguiente consulta.

Prueba: `caseta_autoriza_pantalla_test.js`. **No se pudo probar aquí:** la cámara real de la tableta.
