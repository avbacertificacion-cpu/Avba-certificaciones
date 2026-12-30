# Cuidado 54 · La base de personal por empresa: la plataforma y la hoja de Google

**Quién puede entrar a TMZ lo dice esta base** (sólo TMZ; reglas `basePorEmpresa` y `tarjeta.ingreso.soloBase` de `api/plantas/tmz.json`;
`api/BaseEmpresas.php`, `base-empresas.html`): cada empresa con su correo y su gente, cada quien apto o no. Se cambia en dos lados, que conviven.
Pedidos del usuario (23/12/2026):

- «necesito crear un archivo de Excel… un apartado que diga apto, no apto… si dice no, solo no lo deje entrar. Y si no aparece en la base de datos,
  obviamente no va a entrar… organizada por empresa… Y enseguida venga su correo electrónico. Y todas las personas que vienen con ellos desglosados
  abajo… Al momento de enviar los QRs y yo darle enviar por empresa, que tome el correo que está frente a esa empresa».
- «un perfil para TMZ donde se pueden agregar nuevas empresas y de las ya existentes se puedan agregar nuevas personas. Y se coloque si está apto o no
  apto. Así como al agregar nuevas empresas se coloque el correo electrónico… Yo puedo agregar cosas a la plataforma y se agregan al Excel, o yo puedo
  agregar cosas al Excel y puedo consultar desde la plataforma y debe funcionar».

**¿APTO?** SÍ: entra. NO: rojo «ACCESO NEGADO» con el motivo. Vacío o algo que no se entiende: rojo, «la planta todavía no la revisa» (nadie entra por
omisión). A quien se quita: rojo, «ya no está en la base». Quien nunca ha estado: rojo, «no está en la base» (con la base vacía no se niega a nadie). La
caseta usa lo que ya sabía hacer con «ACCESO DENEGADO» (cuidado 46: `q.dn` trae el motivo; `q.ap` = 1 es que es apto): la entrada no se registra, el
intento queda en las incidencias, la salida sí se registra, y sirve sin internet. No dependen de esta base
las credenciales temporales (17) ni las personas del control documental (51). El personal de AVBA sí (cuidado 60: ya no tiene un QR aparte).

**En la plataforma** («Personal por empresa»: Administración AVBA y el administrador de la planta) se agregan empresas —con su correo, obligatorio— y
personas, se marca a cada quien apta o no apta con un toque (queda quién y cuándo), se corrige, se pasa de empresa o se quita. Vale en la caseta al
momento. En «Personal y permisos» ya no se agrega gente: manda ahí (en LAL el servidor tampoco lo deja: cuidado 61). La caseta también puede marcar SÍ o NO a quien ya está en la base (cuidado 57).

**Todo se corrige en la plataforma** (pedido del usuario, el mismo día: «lo de la corrección de datos de observaciones en nombres también debe aparecer en la
plataforma. Por si se necesita hacer, no tengo que acceder al Excel. Lo que intentamos es que estemos lo menos posible en el Excel y todo se administre
desde la plataforma»). Una observación que empieza con «Confirmar», «Corregir», «Verificar» o «Revisar» sale arriba («5 personas con datos por
confirmar») y junto a la persona, con **el nombre ya corregido** si la nota dice cómo va («Confirmar nombre: ¿HERNANDEZ?»; `sugerido`: cambia la palabra que
más se le parece y, si no está claro, no adivina), «Corregir» o «Está bien así». Al corregirlo se va el aviso y el QR es el mismo. Igual, «empresas sin
correo». Todas las columnas de la hoja se pueden cambiar aquí, también el tipo de personal. Al agregar algo nuevo a la hoja, que también se pueda aquí.

**La hoja** vive en el Drive de AVBA (nunca en el repositorio: trae nombres reales). Sus columnas se reconocen por el título: TIPO | EMPRESA / NOMBRE |
CORREO DE LA EMPRESA / ÁREA | ¿APTO? | OBSERVACIONES / MOTIVO. Un renglón con TIPO = EMPRESA abre un bloque y los de abajo, hasta la siguiente, son su
gente. Se puede ordenar o mover sin que cambie nada. **En LAL**, el contratista que ya sube sus documentos y viene en la hoja no se agrega: sale en los avisos (cuidado 61).

**Cómo se unen.** Un script que vive EN la hoja (Extensiones → Apps Script; lo da «Conectar la hoja», sólo Administración) la manda completa a la
plataforma (`BASE_HOJA`, con su clave) y escribe en ella lo que le contesten; después la vuelve a mandar para confirmarlo. Corre al cambiar la hoja, al
abrirla y cada 5 minutos. `@OnlyCurrentDoc`: sólo puede tocar esa hoja. De cada empresa y persona se guarda **lo último que se vio en la hoja**
(columnas `h_…`, `en_hoja`), y con eso se sabe quién cambió qué (`BaseEmpresas::aplicar`):

| Lo que pasó | Lo que queda |
|---|---|
| cambió en la hoja | vale lo de la hoja |
| cambió en la plataforma | se escribe en la hoja |
| los dos cambiaron lo mismo | gana la hoja; en ¿APTO?, lo más estricto (NO, después sin revisar) |
| está en la plataforma y nunca ha estado en la hoja | se agrega a la hoja, en su empresa |
| estaba en la hoja y ya no | se quita también de la plataforma |

El script comprueba que el renglón siga siendo el de esa persona antes de escribir (`es`); si alguien lo movió en ese momento, lo deja para la
siguiente vuelta. Si había 10 personas o más y la hoja trae menos de la mitad, no se aplica («retenida»: casi siempre es un borrado por error) y la
página pregunta si está bien así. Mientras no esté conectada, la hoja se puede subir a mano («Subir el Excel») y también se junta.

**El QR es de la persona, no del renglón** (`quienEsQuien`): lo conserva si le corrigen una letra del nombre, si cambia de empresa o si se va y regresa.
Escribir a otra persona encima de un renglón le da un número nuevo a la nueva y el de antes deja de entrar; en la plataforma, ni se puede. Con su INE,
licencia o pasaporte también entra (53), y vale lo mismo que diga esta base.

**Enviar los QR por empresa** (`Correo::enviarQrEmpresa`, `BASE_EMPRESAS_ENVIAR`): manda un PDF con los QR de toda su gente al correo de esa empresa. El
correo nunca se toma de la petición: así no se puede mandar a otro lado. Queda anotado cuándo, cuántos y a dónde; si después llega alguien nuevo, ofrece
mandar sólo los nuevos. Tope: 80 envíos por hora y por cuenta.

Pruebas: `api_base_empresas_test.mjs`, `api_base_hoja_test.mjs` (el script de verdad sobre una hoja simulada, `hoja_falsa.mjs`) y
`base_empresas_pantalla_test.js`. **No se puede probar aquí:** el script dentro de Google, que el correo real no llegue a «Spam» y la cámara de la tableta.
