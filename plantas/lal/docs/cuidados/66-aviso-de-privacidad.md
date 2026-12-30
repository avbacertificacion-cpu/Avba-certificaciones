# 66 · El aviso de privacidad

**Pedido del usuario (29/12/2026):** «Para el aviso de privacidad se deberá informar que la documentación se almacena en un servidor privado… y que las personas que tienen acceso son [autorizadas por] Quantum Energía. Mantenemos
altos estándares de seguridad en transferencia y almacenamiento, y una vez validada la información y capturados los títulos y vigencias, esta queda en un archivo muerto y congelado hasta el término del proyecto donde se
procede a su eliminación y solo se guardan los registros. Al iniciar sesión deberá pedir aceptar el aviso de privacidad o también podrán leerlo. Eso solamente la primera vez que acepten la invitación.»

## Cómo quedó

- **La primera vez que entra la cuenta de una empresa** (`proveedor.html`) sale el aviso: lo principal en 4 puntos, «Leer el aviso completo», la casilla y «Aceptar y entrar». Mientras no lo acepta, el servidor no le da ni le recibe nada
  (`AVISO_PRIVACIDAD` en `api/index.php`); sí puede salir y cambiar su contraseña.
- **Una vez por cuenta:** no se vuelve a pedir en otro equipo ni con una contraseña nueva. Otra cuenta de la misma empresa acepta el suyo. Queda quién, cuándo y qué versión (`doc_privacidad`, `api/Privacidad.php`) y se ve en la ficha de la empresa.
- **Se puede leer sin cuenta** en `privacidad.html`: la liga está en el inicio de sesión de las empresas, en el correo de la invitación (un recuadro bajo el botón: en un correo no hay casillas
  que funcionen, la casilla sale al entrar), en el acceso que se copia o se manda por WhatsApp y en «Tu cuenta» del portal.
- **En el área de pruebas también se pide** (al principio no; el 29/12/2026 dijo que sí): una vez por empresa, con una nota de que es una prueba. «Empezar de nuevo» lo borra y se vuelve a pedir.

## El texto (`js/aviso-privacidad.js`)

**Todo lo que dice tiene que ser verdad.** Lo que se revisó el 29/12/2026: todo viaja por HTTPS (la dirección sin cifrar se redirige), la carpeta de los documentos está cerrada al público y sólo se abren con una cuenta (`descargar.php`), cada empresa ve
sólo lo suyo y un documento aprobado ya no se cambia ni se quita (`Documental::quitar`).

- «Servidor privado y seguro», y no «totalmente seguro»: nadie puede garantizar una seguridad absoluta y en un aviso legal se vuelve una promesa.
- **La lectura automática no se nombra** (decisión del usuario: se trata con el cliente en el acuerdo de confidencialidad). Los servicios de tecnología se dicen con sus palabras (29/12/2026: «para facilitar el acceso por medio de
  internet y mantener los altos estándares de calidad que un servicio de firewall nos ofrece») y, porque también guardan y leen los documentos, «para almacenar y procesar la información»: sin eso parecería que nadie de fuera los toca.
  No quitarlo mientras haya un hosting contratado o lectura automática. El firewall lo incluye el hosting de hoy.
- El certificado médico y el antidoping son datos sensibles: por eso el aviso los nombra y la empresa confirma que su personal lo autorizó. Desde el 29/12/2026 dice también que sólo los valida y los abre el servicio médico de Quantum
  Energía ([67](67-documentos-medicos.md)); es lo único que cambió del texto final del usuario por ese pedido (versión `26-12-29.2`).
- **Del personal extranjero** se guardan su pasaporte, visa u otra identificación y su póliza de seguro, en lugar del número de seguridad social: un renglón, porque sin él el aviso ya no decía todo lo que se guarda (versión `26-12-30`; cuidado [74](74-personal-extranjero.md)).

**El texto final del usuario** (29/12/2026, un PDF: «Este es el aviso final») está puesto tal cual, menos dónde se guardan los documentos: «se procesa y almacena exclusivamente en un servidor… propiedad de AVBA. No utilizamos servicios
de terceros». No es así: el servidor es de un hosting contratado y la lectura automática manda las hojas a un servicio externo (se comprobó ese día). Pensaba pasar todo a un servidor local y ese mismo día lo dejó: «Nos mantendremos con lo que
tenemos hoy, eliminaremos lo de la migración». Si algún día se hace, su texto para entonces está en `git show fa2aa15:plantas/lal/js/aviso-privacidad.js` (`LOCAL = true`).

**En PDF:** `privacidad.html` se imprime en blanco, con el logotipo, en 2 hojas (su `@media print`).

**Para cambiarlo:** el texto y `VERSION` en `js/aviso-privacidad.js`, y la misma `VERSION` en `api/Privacidad.php`. Lo ya aceptado no se vuelve a pedir.

## Pendiente

- **Que lo revise quien les lleve lo legal.** El aviso va **sin domicilio** por decisión del usuario (29/12/2026: «No coloques el domicilio»); la ley pide que lo lleve, y ya se le dijo. No agregarlo sin que lo pida.
- La eliminación al término del proyecto, que el aviso promete, ya se puede hacer: [68](68-terminar-el-proyecto.md).

Pruebas: `api/privacidad` y `pantalla/privacidad`. Las demás entran al portal sin pasar por el aviso (`SIN_AVISO_PRIVACIDAD` en `tests/referencia/plantas.sh`; sólo cuenta con `MODO_PRUEBAS`).
