# Cuidado 54 · La base de personal por empresa

**La hoja que revisa la persona de la planta decide quién entra** (sólo TMZ; reglas `basePorEmpresa` y `tarjeta.ingreso.soloBase` de
`api/plantas/tmz.json`; `api/BaseEmpresas.php`, `base-empresas.html`). Pedido del usuario (23/12/2026): «necesito crear un archivo de Excel…
un apartado que diga apto, no apto… si dice no, solo no lo deje entrar. Y si no aparece en la base de datos, obviamente no va a entrar… tiene que
venir organizada por empresa… Y enseguida venga su correo electrónico. Y todas las personas que vienen con ellos desglosados abajo… Al momento de
enviar los QRs y yo darle enviar por empresa, que tome el correo que está frente a esa empresa y envíe todos los QRs que corresponden a ese
segmento. Y que la persona a la que yo le comparta la base de datos pueda editar el archivo sin problema».

**La hoja** vive en el Drive de AVBA (una hoja de Google; nunca en el repositorio: trae nombres reales). Sus columnas se reconocen por el título, en
cualquier orden y aunque arriba traiga otros renglones: TIPO | EMPRESA / NOMBRE | CORREO DE LA EMPRESA / ÁREA | ¿APTO? | OBSERVACIONES / MOTIVO. Un
renglón con TIPO = EMPRESA abre un bloque (su nombre y su correo; varios, separados por coma) y los de abajo, hasta la siguiente empresa, son su gente.

**¿APTO?** SÍ: entra. NO: rojo «ACCESO NEGADO» con lo que diga OBSERVACIONES. Vacío o algo que no se entiende: rojo, «la planta todavía no la revisa»
(nadie entra por omisión). Quien se borra de la hoja: rojo, «ya no está en la base». Quien nunca ha estado: rojo, «no está en la base» (con la base
vacía no se niega a nadie). La caseta usa lo que ya sabía hacer con «ACCESO DENEGADO» (cuidado 46: `q.dn` trae el motivo; `q.ap` = 1 es que es apto):
la entrada no se registra, el intento queda en las incidencias, la salida sí se registra, y sirve sin internet. El personal de AVBA con su QR propio
(70001…, cuidado 31), las credenciales temporales (17) y las personas del control documental (51) no dependen de esta hoja.

**La hoja manda.** Llega sola con la copia automática de Drive (cuidado 19; aquí el script revisa **cada 5 minutos**) o se sube a mano en «Personal por
empresa». A diferencia del Excel de siempre, se aplica completa, también la primera vez y también lo que quita. Una sola guarda: si había 10 personas o
más y trae menos de la mitad, no se aplica («retenida»: casi siempre es un borrado por error) y se carga a mano si está bien así. «Cargar Excel» no la acepta.

**El QR es de la persona, no del renglón.** Cada una recibe su número al llegar (del 30001 en adelante) y es suyo para siempre
(`BaseEmpresas::quienEsQuien`): conserva su QR si le corrigen una letra del nombre, si cambia de empresa o si se va y regresa. Escribir a otra persona
encima de un renglón le da un número nuevo a la nueva y el de antes deja de entrar. Se puede ordenar la hoja o mover bloques sin que cambie nada. Con
su INE, licencia o pasaporte también entra (cuidado 53), y vale lo mismo que diga la hoja.

**Enviar los QR por empresa** (`Correo::enviarQrEmpresa`, acción `BASE_EMPRESAS_ENVIAR`; Administración AVBA y el administrador de la planta): un botón
por empresa manda un PDF con los QR de toda su gente al correo que está frente a ella en la hoja. El correo nunca se toma de la petición, así no se
puede mandar a otro lado; sin correo, el botón está apagado y dice qué falta. Queda anotado cuándo, cuántos y a dónde; si después llega alguien nuevo,
ofrece mandar sólo los nuevos. Se mandan los de todos, también de quien no es apto (la caseta decide). Tope: 80 envíos por hora y por cuenta.

Pruebas: `api_base_empresas_test.mjs` y `base_empresas_pantalla_test.js`. **No se puede probar aquí:** el script dentro de Google, que el correo real no
llegue a «Spam» y la cámara de la tableta.
