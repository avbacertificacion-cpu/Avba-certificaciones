# 72 · Lo que se cerró en la revisión de punta a punta (30/12/2026)

Pedido del usuario (29/12/2026): «realiza una análisis de todo lo de la laguna y ajusta todo para que funcione perfecto». Nueve revisiones independientes, cada una con su laboratorio, encontraron 172 cosas. Aquí, las reglas que salieron de ahí y su porqué, para que
nadie las deshaga sin saberlo. Pruebas: `api/documental_huecos`, `php/lectura_casos`, `api/vencimientos` y las de cada tema.

## Quién entra

- **El NSS o la CURP de otra persona no cubre a nadie.** El SUA trae los de todos: la empresa le escribía a quien no venía el de un compañero y entraba. Ahora el nombre tiene que ser el suyo (`ListaPersonal::buscar`).
- **Quien se registra o regresa después de aprobar un SUA** y sólo se parece a alguien de la lista espera («EN REVISIÓN: SU NOMBRE EN SUA»). Sale en la fila de AVBA aunque el SUA se haya leído solo (`porBuscar`): es la gente nueva de todos los días.
- **Nadie llega a la base con un Excel** ni agregándolo en «Personal y permisos»: recibía un QR verde sin un documento (`Personal::sinCarga`).
- **El veto de la caseta es de la persona**: la ficha y el portal lo dicen (la empresa, sin el motivo) y, si la registran otra vez con el mismo nombre, AVBA lo ve (`como_vetada`).
- **A quien da de baja la planta o AVBA no lo reactiva su empresa** (`baja_ajena`). En la caseta se dice quién lo dio de baja.
- **Quien también está en «Personal por empresa» con SÍ** entra con ese QR sin documentos: su ficha lo avisa (`otro_qr`).
- **La misma CURP activa en dos empresas:** se avisa al leerla y al aprobar. A la empresa no se le dice en cuál.
- **Si AVBA aprueba mientras se lee,** al terminar la lectura la caseta se vuelve a poner al día. Y dos cambios a la vez se hacen uno por uno (`alDia`, con su turno); abrir la ficha compone lo que hubiera quedado atrás.

## Decidir

- **Una aprobación equivocada se regresa** («Ya no vale: regresarlo», en la ficha y en «Revisados» del médico), con su motivo y su correo.
- **«✔ Sí cumple» en bloque no pasa por encima de AVBA:** lo que regresó, nunca; lo que está revisando, sólo marcando la casilla.
- **Agregar un documento a la lista, o volver a pedirlo, deja afuera a quien hoy entra:** antes pregunta diciendo a cuántos. Cambiar una vigencia pregunta si también a los ya aprobados.
- **Al aprobar** se avisa si la lectura encontró algo mal, si la fecha escrita no es la de la hoja o si todavía se está leyendo. Los botones se encienden un momento después de cambiar de documento: un doble clic aprobaba el que seguía.
- **Un documento puede valer menos** que su plazo («vigencia 1 mes», «apto por 30 días»): «Vale hasta» se puede acortar, nunca alargar.
- **La INE sólo dice el año:** se elige el año y vale hasta su 31 de diciembre.
- **Corregir el nombre, la CURP, el NSS o el RFC** compara otra vez lo ya leído, sin volver a leer (no cuesta).
- **Lo que subió la empresa no lo borran** AVBA ni la planta: se observa o se rechaza, que sí le avisa. Lo que la empresa reemplaza antes de revisarse se borra cuando el nuevo llegó completo.

## Privacidad y seguridad

- **La dirección de una hoja lleva su propia llave** (`Documental::llaveHoja`), no la sesión: sirve sólo para esa hoja y muere al salir. La sesión en la dirección sólo la acepta `descargar.php`, para lo demás que todavía la usa. **Falta** hacer lo mismo con las
  otras descargas (fotos de permisos, comprobantes, reportes).
- Las hojas no se quedan guardadas en el navegador (`no-store`).
- **El motivo de un documento médico** rechazado lo ven la empresa y el servicio médico; AVBA y la planta, sólo que se regresó (también en la vista previa).
- Contraseñas fáciles, no; pegadas con un espacio o en mayúsculas, sí entran. Equivocarse en la actual al cambiarla también hace esperar.

## Correo

- «Mandar otra vez» desde Administración daba error y dejaba a la empresa sin contraseña: las tablas que usa `Auth::editar` se preparan antes de la transacción (`Documental::empezar`).
- Un correo con el error de siempre («gmial.com») y una empresa que ya está con otro nombre («… SA de CV») se preguntan antes de invitar.
- A lo más 6 avisos por hora y 20 al día por empresa; el último dice que hay más en su portal.
