# Cuidado 61 · La Laguna: los documentos deciden quién entra

Pedido del usuario (28/12/2026): «Porque ahí vamos a hacer las pruebas de lectura, de documentación. Vamos a mandar los links a los clientes, a los
proveedores, para que suban su información, la analicemos y conectemos el servicio de entradas y salidas». **Sólo en LAL**: es lo que la distingue de TMZ, de
donde se copió. Allá quien decide es «Personal por empresa», un SÍ o NO puesto a mano (cuidado 54); aquí, los documentos (cuidado 51).

**El camino, de punta a punta** (`documentos_deciden_pantalla_test.js` lo recorre completo):

1. **La lista** de lo que se pide, en «Control documental» → «Documentos que se piden». Sin lista no se puede invitar a nadie. La del cliente son
   8 documentos (cuidado 64): el botón «Agregar la lista de La Laguna» los pone.
2. **La invitación**: el nombre y el correo de la empresa. Le llegan la dirección, su usuario y su contraseña; también se pueden mandar por WhatsApp.
3. **La empresa** entra con esa liga («Portal de proveedores · Planta La Laguna»), registra a su gente, descarga el QR de cada quien y sube los documentos.
4. **Gemini los lee** y los compara con lo registrado (`gemini.html`: hace falta la clave). Empieza en «Sólo avisa»: es una ayuda, no decide.
   En el SUA y en la carta responsiva busca además a cada persona registrada: quien no viene no entra (cuidado 64). Al personal extranjero se le pide otra cosa en lugar de la INE y del SUA (cuidado [74](74-personal-extranjero.md)).
5. **AVBA aprueba**, observa o rechaza; a la empresa le llega el aviso.
6. **La caseta** lee el QR: con todo aprobado y vigente, verde y su entrada; la siguiente lectura, azul y su salida; si algo falta, está en revisión, se
   rechazó o venció, toda la pantalla roja con lo que falta (cuidado 59) y no se registra. Aprobar o vencer cambia el color solo, con el mismo QR.

**«Personal por empresa» es aquí para quien no sube documentos**: el personal de AVBA (la nómina lo toma de ahí, cuidado 60) y el de la planta. Por eso:

- a quien ya está activo en el control documental **no se le agrega ahí**: ni a mano (`BaseEmpresas::enDocumental`, respuesta `YA_ESTA`) ni con el Excel o la hoja de
  Google (`aplicar`: sale en los avisos, sin QR; tampoco cuando allá se da de baja, porque la hoja se revisa sola). Con un segundo QR entraría sin documentos. Si de verdad es otra persona que se llama igual, la página pregunta y se
  agrega (`aunque`, `otra`);
- si fue al revés (ya estaba ahí y después su empresa la registró), `base-empresas.html` lo dice arriba, con «Quitar de aquí» y «Es otra persona»: nadie la quita solo;
- **«Personal y permisos» no agrega gente**: ni con un Excel (tampoco con la copia de Drive o al sustituir la base) ni a mano (`Personal::sinCarga`). Esas personas entraban
  en verde sin un solo documento. Ahí sólo se busca y se dan permisos; los datos del contratista se cambian en Control documental y los de los demás, en «Personal por
  empresa» (`TXT_DOCUMENTAL`, `TXT_POR_EMPRESA`). Por eso en LAL no hay tarjeta de SharePoint (27), «Cargar Excel» (29), auxiliar (30) ni «Sustituir la base» (42);
- **los carnets y los QR** (todos, por empresa o por número) no incluyen a quien se dio de baja ni a la gente de una empresa desactivada (`Personal::sinQr`), y esa empresa ya
  no puede pedir los suyos;
- la caseta **no autoriza a mano** a quien le faltan documentos: el botón «Autorizar su entrada» (cuidado 57) sólo sale para la gente de «Personal por empresa».
  Si alguien tiene que entrar sin un archivo, el administrador de la planta o Administración marcan «✔ Sí cumple» en ese documento (cuidado 51);
- lo dicen el menú y un aviso arriba de `base-empresas.html` (`#sin-docs`).

**El menú** (`index.html`): Administración AVBA empieza por Control documental, Control de accesos, Tablero y Lectura automática (`menuDocumentos`); el
administrador de la planta, por «Contratistas y sus documentos», «Entradas y salidas» y «Personal por empresa» (`menuPlanta`, cuidado 55; si también es la
caseta, primero escanear). Con la base vacía el aviso no es rojo ni manda a cargar un Excel: dice que se empiece por invitar a las empresas y abre
`documental.html#invitaciones`. Si falta la clave de Gemini, el mosaico «Lectura automática» lo dice en rojo (`Gemini::alerta`).

**Lo que ven las empresas dice «La Laguna»**, nunca «LAL» (cuidado 50): `Planta::nombrePublico`. Su inicio de sesión (`login.html?volver=proveedor.html`) dice que
es su portal, de qué planta y qué hacer si perdieron la contraseña. El QR ya no promete que la caseta les tomará una fotografía: aquí no se toman
(`fotografias` de `DOC_MIO` y `DOC_EMPRESA`, cuidado 59).

**Ni las empresas ni la planta ven con quién se lee** (decisión del usuario, 29/12/2026: «En ninguna parte debemos mencionar que mandamos la documentación a Gemini para su análisis. Eso lo trataremos
directamente con el cliente para la firma de confidencialidad y los alcances»; al preparar la plataforma de verdad se aplicó también aquí): la ventana de subir dice «el sistema te dice al momento si algo no cuadra», quien
decide solo firma «REVISIÓN AUTOMÁTICA» y si la lectura falla el aviso no nombra a nadie (`Documental::sinNombre`; el error de verdad se guarda y se ve en `gemini.html`). Sólo Administración AVBA lo ve, en
su menú → «Lectura automática» (`gemini.html`). La prueba `pantalla/documental_ia` revisa que `proveedor.html` y `js/documental.js` no lo digan.

**Antes de invitar a empresas de verdad:** el acuerdo de confidencialidad con el cliente y el aviso de privacidad ([cuidado 66](66-aviso-de-privacidad.md): ya se pide al entrar) y qué
se decide solo: `ia_modo` en `gemini.html` («Sólo avisa», «Regresa lo que está mal» o «…y aprueba lo que está bien»; con la última, una persona puede entrar sin que nadie de AVBA haya visto sus documentos).

**Lo que no se pudo probar aquí:** la lectura de Gemini de verdad con documentos reales (la prueba usa uno simulado), el correo que llega a la bandeja de una
empresa, la cámara de la tableta y los teléfonos de los proveedores.
