# 72 · Lo que se cerró en la revisión de punta a punta (30/12/2026)

Pedido del usuario (29/12/2026): «realiza una análisis de todo lo de la laguna y ajusta todo para que funcione perfecto». Nueve revisiones independientes, cada una con su laboratorio, encontraron 172 cosas. Aquí, las reglas que salieron de ahí y su porqué, para que
nadie las deshaga sin saberlo. Pruebas: `api/documental_huecos`, `api/lectura_decide`, `api/otra_planta`,
`php/lectura_casos`, `pantalla/documental_ventanas`, `api/vencimientos` y las de cada tema.

## Quién entra

- **El NSS o la CURP de otra persona no cubre a nadie.** El SUA trae los de todos: la empresa le escribía a quien no venía el de un compañero y entraba. Ahora el nombre tiene que ser el suyo (`ListaPersonal::buscar`),
  aunque compartan apellidos (dos hermanos).
- **Cada renglón de la lista cubre a UNA persona** (`ListaPersonal::cruce`): primero a quien trae su NSS o su CURP. Dos que se llaman igual con un solo renglón: el segundo queda por buscar.
- **«Leer otra vez» y no se pudo: se queda lo que ya se había leído** (`fallo`). Se borraba, y a quien no venía en el SUA la caseta lo dejaba pasar. Si el documento se quitó mientras se leía, no se queda nada (`vaciarDoc`).
- **Quien se llama igual que alguien vetado o dado de baja** (por la planta o por AVBA) sale marcado en su ficha y en la fila de quien aprueba (`como_vetada`, `como_baja`). A la empresa y al servicio médico no se les dice.
- **Con descanso programado**, la ficha y el portal lo dicen igual que la caseta (`descansa`).
- **Quien se registra o regresa después de aprobar un SUA** y sólo se parece a alguien de la lista espera («EN REVISIÓN: SU NOMBRE EN SUA»). Sale en la fila de AVBA aunque el SUA se haya leído solo (`porBuscar`): es la gente nueva de todos los días.
- **Nadie llega a la base con un Excel** ni agregándolo en «Personal y permisos»: recibía un QR verde sin un documento (`Personal::sinCarga`).
- **El veto de la caseta es de la persona**: la ficha y el portal lo dicen (la empresa, sin el motivo) y, si la registran otra vez con el mismo nombre, AVBA lo ve (`como_vetada`).
- **A quien da de baja la planta o AVBA no lo reactiva su empresa** (`baja_ajena`). En la caseta se dice quién lo dio de baja.
- **Quien también está en «Personal por empresa» con SÍ** entra con ese QR sin documentos: su ficha lo avisa (`otro_qr`).
- **La misma CURP activa en dos empresas:** se avisa al leerla y al aprobar. A la empresa no se le dice en cuál.
- **Después de publicar, lo que la tableta sabe de cada quien se decide otra vez** (`Documental::alTerminar`), una vez, a los 90 segundos y al terminar de contestar una petición. Viaja ya decidido: sin eso, si una versión cambia cómo se decide, el
  portal decía una cosa y la puerta otra hasta que alguien abriera la ficha de esa empresa. Si agregas un archivo que decide quién entra, ponlo en `REGLAS`.
- **Si AVBA aprueba mientras se lee,** al terminar la lectura la caseta se vuelve a poner al día. Y dos cambios a la vez se hacen uno por uno (`alDia`, con su turno); abrir la ficha compone lo que hubiera quedado atrás.

## Decidir

- **Una aprobación equivocada se regresa** («Ya no vale: regresarlo», en la ficha y en «Revisados» del médico), con su motivo y su correo. Sólo así (`regresar`): con la fila de antes a la vista, el «Observar» de otra persona
  tiraba la aprobación que se acababa de dar; ahora se le dice que ya se revisó.
- **«✔ Sí cumple» en bloque no pasa por encima de AVBA:** lo que regresó, nunca; lo que está revisando, sólo marcando la casilla.
- **Agregar un documento a la lista, o volver a pedirlo, deja afuera a quien hoy entra:** antes pregunta diciendo a cuántos (también al pedírselo a más gente o al cambiar qué hace la lista). Cambiar una vigencia pregunta si también a los ya aprobados.
- **Aprobar uno que se está leyendo se pregunta** (`LEYENDO`; con «sin_esperar» se aprueba): en unos segundos puede decir que no es de esa persona. **Regresar uno** dice si sigue contando el que tenía aprobado antes.
- **Lo que observó una persona no se deshace** al corregir un nombre; lo que se regresó solo, sí se vuelve a comparar (`compararOtraVez`).
- **El puesto propone la actividad, no la guarda:** se quedaba como marcada a mano y, al cambiar de puesto, se le seguía pidiendo el CV.
- **Al aprobar** se avisa si la lectura encontró algo mal, si la fecha escrita no es la de la hoja o si todavía se está leyendo. Los botones se encienden un momento después de cambiar de documento: un doble clic aprobaba el que seguía.
- **Un documento puede valer menos** que su plazo («vigencia 1 mes», «apto por 30 días»): «Vale hasta» se puede acortar, nunca alargar.
- **La INE sólo dice el año:** se elige el año y vale hasta su 31 de diciembre.
- **Corregir el nombre, la CURP, el NSS o el RFC** compara otra vez lo ya leído, sin volver a leer (no cuesta).
- **Lo que subió la empresa no lo borran** AVBA ni la planta: se observa o se rechaza, que sí le avisa. Lo que la empresa reemplaza antes de revisarse se borra cuando el nuevo llegó completo.

## Privacidad y seguridad

- **Ninguna dirección lleva la sesión.** Una hoja lleva su propia llave (`Documental::llaveHoja`); las demás descargas, la de `js/llave-descarga.js` (`CA_LLAVE`, que `sesionDeLlave` reconoce): sirve sólo para bajar y muere al
  salir. `descargar.php` todavía acepta la sesión sola por las páginas que quedaron abiertas desde antes. La prueba busca que nadie la vuelva a poner.
- Las hojas no se quedan guardadas en el navegador (`no-store`).
- **El motivo de un documento médico** rechazado lo ven la empresa y el servicio médico; AVBA y la planta, sólo que se regresó (también en la vista previa).
- Contraseñas fáciles, no (tampoco la que sólo junta palabras de su usuario o de su nombre con un número: «nazas2026»); pegadas con un espacio, en mayúsculas o sin sus guiones, sí entran (sólo si así se verifica: la de otra planta se busca allá tal como se escribió). Equivocarse en la actual al cambiarla también hace esperar.

## Correo

- «Mandar otra vez» desde Administración daba error y dejaba a la empresa sin contraseña: las tablas que usa `Auth::editar` se preparan antes de la transacción (`Documental::empezar`).
- Un correo con el error de siempre («gmial.com») y una empresa que ya está con otro nombre («… SA de CV») se preguntan antes de invitar.
- A lo más 6 avisos por hora y 20 al día por empresa; el último dice que hay más en su portal.
- **Mandarle otra vez su acceso a una subcontratada** lo puede hacer quien la contrató sólo mientras nadie haya entrado ni tenga gente o documentos (`subSinEntrar`): con el correo cambiado, se quedaba con la cuenta de la otra. Después, AVBA.
- El aviso de lo que vence (cuidado 70) cuenta el **último aprobado**, aunque valga menos que el de antes, como la caseta. Se anota antes de mandarse: si el hosting corta el proceso, se pierde uno, pero no se repite en cada petición.

## Las ventanas

- **«Atrás» cierra la ventana de encima**, no la ficha ni la página (`CA_DOC.ATRAS`): cuenta los pasos de la historia del navegador y las ventanas abiertas, y los empareja. Al cerrar una y abrir otra a la vez se perdía la cuenta.
- **Con algo escrito, sólo se cierra con su botón** (`sinPerder`, `salirV`): ni «atrás», ni Esc, ni lo oscuro lo borran. La contraseña recién creada sólo se ve una vez: esa ventana se cierra con «Listo».
- **En un teléfono chico**, los botones de quien revisa ocupaban el visor y no se veía la hoja; «Descargar» quedaba fuera de la ventana del QR; y el error al crear una cuenta, arriba, fuera de la vista.
- La fila que se lee sola no se detiene si un documento falla: sigue con los demás; a los 2 seguidos espera (es del servicio, no de ellos).
- Una clave del lector rechazada un rato no gasta los intentos del documento (`Gemini::noPudo`): al arreglarla se leen solos.
