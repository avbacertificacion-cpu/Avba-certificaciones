# Cuidado 19 · Copia automática de la base desde Drive

**En TMZ no se usa** (cuidado 54): la hoja de la base por empresa tiene su propio script, que también escribe en ella, y esta tarjeta no se ve. Si llega una
copia por aquí, se junta igual (`BaseEmpresas::cargar`). En LAL, otro Excel que no sea esa base no se carga (`Personal::sinCarga`, cuidado 61).

**Copia automática de la base desde Drive** (pedido del usuario: «Tengo una base de datos que está en Drive. Esa la actualiza
el cliente todos los días. Necesito que se verifique cada hora, se descargue una copia y se actualice lo de nosotros… Nosotros
sólo vamos a consultar»; `api/Drive.php`, tarjeta en `personal.html`).

**Quién lee el archivo:** sólo la cuenta de Google que
tiene acceso (la que usan en la plataforma), así que el trabajo lo hace un **script de Google (Apps Script) de esa cuenta**, que
arma `personal.html` («Activar», sólo ADMIN) con la dirección de la planta y una clave nueva: cada hora (activador `everyHours(1)`)
pide los datos del archivo a la API de Drive y, si cambió desde la última copia que llegó bien (`modifiedTime|md5Checksum` en sus
propiedades), lo baja —una hoja de Google, exportada a .xlsx; un .xlsx o .csv, tal cual— y lo manda a `DRIVE_COPIA`; si no cambió,
sólo avisa que revisó (así la tarjeta sabe que sigue vivo: «sin noticias» a las 3 h).

**Sólo lectura:** el manifiesto pide
`drive.readonly` (más `script.external_request` y `script.scriptapp`; el servicio avanzado de Drive sólo enciende la API) y todas
sus llamadas a Drive son lecturas: no puede cambiar ni borrar el archivo. Si la plataforma no acepta la copia (clave equivocada,
error), el script falla con el motivo y Google le manda un correo a esa cuenta; en pausa no falla (no se recibe nada y lo manda al
reanudar). La clave se ve una sola vez (en el script) y en la base sólo queda su huella; «Cambiar la clave» deja sin servir la
anterior. Cada planta tiene su clave, su script y su archivo.

**Qué se carga solo** (con las reglas de «Cargar Excel» y nunca se
quita a nadie): personas nuevas con un ID normal (o el que pone el sistema en CDU) y cambios de empresa o puesto.

**Se deja para
revisar** (tabla en la tarjeta, «Revisar y cargar» abre la revisión de siempre con esa copia y carga todo): otro nombre en un ID
(puede ser otra persona: el nombre valida cada lectura y liga la asistencia; en CDU, un ID con el nombre de OTRA persona —no una corrección—
tampoco se carga con «Revisar y cargar»: su carnet ya está impreso, cuidado 18), en CDU quien tenía un ID del
sistema y ya trae su carnet (el cambio de ID lo hace «Revisar y cargar»: cuidado 18), cómo se escribe un ID, un ID que no parece de
credencial (un NSS en la columna del ID, letras, o más de 300 arriba del más alto: haría creíbles lecturas imposibles en la
caseta) y, en CDU, un nombre parecido al de alguien de la base o el mismo nombre con otro puesto (no reciben ID solos: los IDs
siguen seguidos).

**No se carga nada solo** con la base vacía (la primera carga) o con más de 30 personas nuevas de golpe (o el
10 % de la base: ¿cambiaron las columnas?). Sólo la copia más nueva se carga a mano (una anterior regresaría la base). Las tabletas
reciben la base nueva en menos de un minuto (la versión sólo sube si se escribió algo).

**Lo que no se pudo probar aquí:** el script
en Google de verdad (se probó corriéndolo con un Google simulado que habla con la plataforma), el archivo real del cliente (sus
columnas: la primera copia se revisa a mano) y la cuenta de empresa (un administrador de Google puede bloquear los scripts sin
verificar). En CDU se leen todas las hojas del personal (cuidado 18, «Varias hojas»); en ATC, la primera.
