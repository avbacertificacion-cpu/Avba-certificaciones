# Cuidado 17 · INGRESO TEMPORAL y SALIDA TEMPORAL

> **En La Laguna no se usan** (30/12/2026). Con la pantalla sencilla (`guardiaSencillo`, cuidado 55) nadie tiene los botones INGRESO TEMPORAL y SALIDA TEMPORAL, pero «Imprimir QR» ofrecía las «VLAL-0100» y la cámara mandaba a buscar esos
> botones con la visita enfrente. Ya no se ofrecen (`#op-tmp` de `qr.html`, escondida) y la cámara dice «Las credenciales temporales no se usan en esta planta: avisa a AVBA» (`avisoAjeno`). Si se vuelven a pedir: enseñar esa opción y los dos
> botones. Lo de abajo es cómo funcionan.

**Credenciales temporales: INGRESO TEMPORAL y SALIDA TEMPORAL** (pedido del cliente; `accesos.html`, `api/Temporales.php`,
`js/ine.js`). Quien todavía no tiene credencial de acceso (visitas, inducción) entra con una **credencial temporal** («ID:
ATC-0100» o «ID: ATC-003»: unas traen 4 dígitos y otras 3, regla `temporal.digitos` [3, 4]; con letras; con las mismas
rayas de la impresora): no es de una persona, se presta y se devuelve.

**Nunca se lee
con ENTRADA y SALIDA** (pedido del cliente, «para no equivocarnos»): el lector de la credencial de acceso puede tomar
«ATC-0100» con la raya leída como «1» por «01100», el ID de un trabajador.

**Ingreso:** 1) el lector lee la credencial
temporal: la app ya instalada, en su modo «patrón» (`opcionesTmp`: las letras de `temporal.prefijos` con la raya quizá
pegada y los dígitos; una raya leída «|» o «I» se quita y, desde la app que enfoca sola, también un «1» que mide menos de
la mitad que los otros números —la raya por su forma: `digitosSinRayas`, prueba `credencialTemporalConRaya`—; en la página,
lo leído con 3 o 4 dígitos que empieza con 0 —así vienen impresas— es ése; si no —la raya leída «1» con la app anterior:
«ATC-003» leída «1003»—, arma las opciones: lo leído y lo que queda sin uno o dos «1» con 3 o 4 dígitos, primero las que
empiezan con 0: `credDeLectura`; con más de una, «Revisa el número»); con el modo normal no se leía (las letras pegadas al número se toman como dígitos). Se probó
en la computadora con el analizador de la app. 2) La ventana `#v-tmp` deja revisar o escribir el número (sin la app, si no
se lee o con «Escribir ID» —sólo números: lleva las letras de la regla—) y avisa si esa credencial ya tiene un ingreso sin
salida. 3)

**La INE: sólo su FOTO** (pedido del cliente: «para la INE sólo debe tomar la foto, no necesito información»):
el botón «📷 Tomar foto de la INE y registrar» (`#tmp-foto`) abre la **cámara normal del teléfono** (`#tmp-archivo`, un
`input type=file capture=environment`: enfoca sola, y la página no la puede abrir sin que el guardia toque; sin número no
se abre) y **con la foto se registra**; si cierra la cámara sin foto, no se registra nada y la ventana sigue.

**No se lee
ningún dato de la INE** (ni el nombre): la foto se queda en ese teléfono como las de las credenciales (cuidado 7,
`diasFotosLocales`) y al servidor va sólo el número de la credencial temporal y la hora (`identificacion` «foto», `nombre`
vacío). Por eso la lista dice «Foto de la INE en este equipo» o «…en el teléfono de» quien la registró (también «En
planta», su Excel y el PDF de datos del turno). Lo de la primera versión (que leía el nombre de la INE: `ine_reverso`, `ine_frente`, `escrito`) se
sigue mostrando con su nombre.

**Salida:** sólo la credencial temporal, sin foto; leída sin duda se registra al momento
(«Entró a las 08:10 · 2 h dentro» o «⚠ Sin ingreso temporal registrado»); con duda, si sólo una de las opciones está
dentro es ella; si ninguna, la de dentro que se registró con una raya leída «1» de más (`clavesParecidas`, con una nota en
el registro); si no, la ventana. **Con el QR nada de lo de la raya aplica** (`numeroExacto`: el lector de la página): el número se lee exacto, sin dudas, y la
salida de la «001» nunca se le pone a la «011» que sigue dentro (pasaba hasta el 23/12/2026 si el ingreso de la 001 no se había registrado). Misma
**cola sin señal** (`clase: 'temporal'`, llave de subida, confirmada con `ACCESOS_EXISTEN`; también desde `js/pendientes.js`).
**Los demás botones las rechazan** (`documentoAjeno`, con el texto de la imagen: «Es una CREDENCIAL TEMPORAL: usa los botones
INGRESO TEMPORAL o SALIDA TEMPORAL», «Es una INE…»; nunca una imagen con los letreros de la credencial de acceso —NSS,
EMPRESA, CARGO, TIPO DE SANGRE, ALERGIAS—, aunque el nombre de su empresa empiece con esas letras: `MARCAS_ACCESO`); la INCIDENCIA de quien trae credencial temporal abre su ventana sin ID
y pide escribir su nombre (o pone el de su ingreso, si lo tiene); la lectura continua pinta «CREDENCIAL TEMPORAL» en amarillo y no registra nada.

**Van
aparte**: no entran en `accesos_registros`, ni en los totales, el cuadre, la base del personal o la asistencia. Tarjeta
«Credenciales temporales» (quién está dentro —la regla de En planta: su última lectura desde las 06:30 es un ingreso— y los
movimientos del turno, armada con la copia de cada tableta: `movsTmp`, `emparejarTmp`, `dentroTmp`), «En planta» de
Administración («y N con credencial temporal», aparte, también en su Excel) y el PDF de datos del turno (tabla aparte). El
equipo fijo de modo E/S no tiene los botones. Pruebas: `api_temporales_test.mjs` y `temporales_pantalla_test.js`.
**Pendiente**: verlos en el tablero del cliente y su Excel; probar con la cámara real cómo se lee la credencial temporal
(con sus rayas) y la foto de la INE en los teléfonos de la caseta.
