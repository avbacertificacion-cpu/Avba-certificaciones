# Cuidado 43 · El envío por correo: carnets e incidencias

**El envío por correo: los carnets de ingreso y el reporte de incidencias, desde certificaciones@avba.com.mx** (pedido del usuario,
15/12/2026: «Vamos a implementar el envío de carnets por correo electrónico. Que el cliente nos proporcione un correo y nosotros
enviemos lo que se generó. Vamos a utilizar el correo que ya está funcionando, el de certificaciones @avba.com.mx. Lo mismo para el
perfil de guardia. Ellos también deben poder enviar el reporte de incidencias al terminar su turno… Ellos puedan seleccionar las
incidencias que desean reportar y enviarla a un correo que nos proporcionen»; `api/Correo.php`, `api/CarnetsPdf.php`,
`js/correo.js`). En todas las plantas; los carnets de ingreso, sólo en CDU (cuidado 41).

**El correo de salida** es el del Sistema de
Gestión, el que ya funciona: la plataforma lee su configuración —su `config.php` sin ejecutarlo y, con su base, la tabla
`avba_smtp_config` que se edita allá en «Configuración de correo»; sólo lectura— y manda con PHPMailer (lo instala el despliegue, como
mPDF). Así no hay otra contraseña que copiar ni que mantener (si allá la cambian, aquí sigue funcionando) y nunca llega al navegador.
**Los correos del cliente**: Administración AVBA los agrega en Cuentas («✉ Correos del cliente», con «Mandar prueba»; cada planta
tiene su lista); el guardia y el auxiliar sólo eligen de esa lista —nadie manda los datos de la planta a un correo cualquiera— y
Administración y el administrador de la planta también pueden escribir otro.

**El guardia**, al terminar su turno, toca «✉ Enviar
por correo» en la tarjeta de las incidencias de la caseta, elige cuáles (marcadas todas las que no se han mandado; la que ya se mandó
dice cuándo y a quién) y a quién, con una nota opcional: el correo lleva la tabla y un PDF (como el del tablero; la evidencia del
supervisor sí va; las fotos de la caseta se quedan en el teléfono, cuidado 7). El guardia manda las de las últimas 48 horas; las de
antes, Administración o la planta.

**Los carnets**: en «Carnets de ingreso», después de «Preparar los carnets», «📄 PDF» (para verlo
o guardarlo) y «✉ Enviar por correo» mandan el MISMO carnet, armado en el servidor (`api/CarnetsPdf.php`, con las letras de la página
dentro del PDF), con los pasos para imprimirlo. Cada envío queda en la bitácora (Cuentas → «Últimos envíos»: quién, cuándo, a quién,
qué y si salió o con qué error), con un tope por cuenta (20 por hora; la caseta, 8) y a lo más 6 correos a la vez. La vista previa de
los perfiles enseña los botones, pero no manda nada. Pruebas: `api_correo_test.mjs` y `correo_pantalla_test.js` (con un servidor de
correo de prueba, `smtp_falso.mjs`: lo que llega —remitente, a quién, asunto, el texto y el PDF adjunto, leído con pdftotext—, quién
manda qué, las 48 horas del guardia, el tope, la contraseña equivocada, la bitácora y las pantallas a 390 px) y
`carnets_pdf_pantalla_test.js` (el PDF del servidor contra carnets.html impresa por Chromium, por número y por empresa: las mismas
hojas, la misma tinta a 0.5 mm, cada número en su lugar, cada QR legible a 300 ppp y cada reverso detrás de su frente).

**Lo que no
se pudo probar aquí:** el correo real de certificaciones@avba.com.mx (que Hostinger lo acepte desde la carpeta de la plataforma y que
no llegue a «Spam»): después de publicar, Administración agrega un correo en Cuentas y toca «Mandar prueba».

**Pendiente** (decidir
con el usuario): si el reporte de incidencias debe salir solo al cerrar cada turno y si el cliente debe recibir otros reportes por
correo (el tablero).

**(TMZ) Los QR por empresa** (cuidado 54): «Personal por empresa» manda a cada empresa los QR de su gente, al correo que está frente a ella en la hoja
(`enviarQrEmpresa`; tipo `qr_empresa` en la bitácora; tope de 80 por hora y por cuenta).

**En La Laguna** (30/12/2026): también salen las invitaciones, los avisos de documentos regresados (`documental`: a lo más 6 por hora y 20 al día por empresa; el último dice que hay más en su portal) y el de lo que está por vencer (`vencimientos`, [70](70-aviso-de-vencimientos.md)). El
correo espera a lo más 15 segundos y la base aguanta 15 minutos sin usarse mientras tanto (`wait_timeout`): con el del hosting (20 segundos) un correo lento dejaba error 500 aunque hubiera llegado. Los asuntos dicen «La Laguna», no «LAL».
