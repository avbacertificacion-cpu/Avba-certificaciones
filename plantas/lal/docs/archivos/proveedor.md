# `proveedor.html`

El portal del proveedor.

**El portal del proveedor** (perfil PROVEEDOR; TMZ; cuidado 51; pensado para el teléfono): «Tu empresa» (`#emp-nombre`, `#emp-estado` —faltan, por corregir, en revisión o «✔ Todo al día»—, `#cifras`: también «N/M Personas que pueden entrar», `#c-entran`, fase 2), «Avisos de la revisión» (`#c-avisos`, `#avisos`: aprobado, observado o rechazado con su motivo y «Ver y corregir», `[data-ir]` → `DOC.irA`) y sus documentos y su personal (`#doc`, `js/documental.js`), «Cambiar mi contraseña» y «Salir». La primera vez, «Pon tu propia contraseña» (`#c-clave`, mientras siga con la que le llegó por correo) y «Empieza aquí» en 3 pasos (`#c-pasos`: registra a tu personal, descarga su QR, sube los documentos); «Editar mis datos» (`#b-datos`, `#dat-v`: RFC, contacto, teléfono y correos). Se pone al día al volver a la página (si no hay una ventana abierta). ADMIN, REVISOR y PLANTA van a `documental.html`; los demás perfiles, a su página. Prueba: `documental_pantalla_test.js`.

**En LAL** el título no lleva las siglas: «Montajes Demo · Planta La Laguna (Gómez Palacio, Durango)» (`planta_publica` de `DOC_MIO`; cuidados 50 y 61).

**Cómo se ve** (LAL, cuidado 62):

- **El orden según su momento** (`#todo[data-momento]`, función `momento()`): «inicio», sin personal o sin nada subido, pone primero los pasos con la bienvenida; «camino», su avance; «listo» enseña
  «¡Todo listo!» (`#c-listo`) sólo si todo está vigente **y** ya pueden entrar todas sus personas.
- **La portada**: el nombre de la empresa y su planta (`#hola`), lo más urgente (`#emp-estado`) y «Salir». Hasta 1240 px el nombre va arriba y el sol debajo; más ancho, el nombre termina antes del sol. Al
  cambiar el paisaje, revisa esos anchos.
- **El avance** (`#cifras`): dos anillos (función `aro`), documentos de la empresa vigentes y personas que pueden entrar (`#c-entran`), y dos cifras, por corregir y en revisión.
- **Los avisos** (`#c-avisos`): a la vista lo que hay que corregir y lo último (hasta 5); «Ver los N avisos» abre los demás. En computadora se quedan a un lado de los documentos (`fijarLado`).
- **Sin internet al abrir**, el mensaje se queda con el botón «Volver a intentar» (`#b-otra-vez`).
- **La subcontratación** (cuidado 65): `#c-contrato` avisa si a la que la contrató le falta algo; `#c-subs` lista a las que subcontrató con su avance y «+ Registrar subcontratada» (`#sub-v`, `DOC_SUB_AGREGAR`).

**Lo de la revisión de punta a punta** (30/12/2026, cuidado 72): el encabezado dice cuántas personas no entran hoy y por qué, y lo que vence pronto. La cifra «N/M personas que pueden entrar» cuenta sólo a los activos.
Sus ventanas (los datos de la empresa y la subcontratada) no pierden lo escrito con «atrás», Esc ni al tocar afuera (`salir`, sobre `CA_DOC.sinPerder`).

**El personal extranjero** (30/12/2026, cuidado 74): si lo único de la empresa que está mal es el SUA (o el de quien la contrató, `menos_ext`), el encabezado y `#c-contrato` dicen «al extranjero eso no lo detiene», no «nadie de tu personal entra».
