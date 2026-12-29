# 66 · El aviso de privacidad

**Pedido del usuario (29/12/2026):** «Para el aviso de privacidad se deberá informar que la documentación se almacena en un servidor privado… y que las personas que tienen acceso son [autorizadas por] Quantum Energía. Mantenemos
altos estándares de seguridad en transferencia y almacenamiento, y una vez validada la información y capturados los títulos y vigencias, esta queda en un archivo muerto y congelado hasta el término del proyecto donde se
procede a su eliminación y solo se guardan los registros. Al iniciar sesión deberá pedir aceptar el aviso de privacidad o también podrán leerlo. Eso solamente la primera vez que acepten la invitación.»

## Cómo quedó

- **La primera vez que entra la cuenta de una empresa** (`proveedor.html`) sale el aviso: lo principal en 4 puntos, «Leer el aviso completo», la casilla y «Aceptar y entrar». Mientras no lo acepta, el servidor no le da ni le recibe nada
  (`AVISO_PRIVACIDAD` en `api/index.php`); sí puede salir y cambiar su contraseña.
- **Una vez por cuenta:** no se vuelve a pedir en otro equipo ni con una contraseña nueva. Otra cuenta de la misma empresa acepta el suyo. Queda quién, cuándo y qué versión (`doc_privacidad`, `api/Privacidad.php`) y se ve en la ficha de la empresa.
- **Se puede leer sin cuenta** en `privacidad.html`: la liga está en el inicio de sesión de las empresas, en el correo de la invitación y en «Tu cuenta» del portal.
- **En el área de pruebas no se pide** (el usuario: «para prueba no lo debemos aplicar»); la página sí se puede leer.

## El texto (`js/aviso-privacidad.js`)

**Todo lo que dice tiene que ser verdad.** Lo que se revisó el 29/12/2026: todo viaja por HTTPS (la dirección sin cifrar se redirige), la carpeta de los documentos está cerrada al público y sólo se abren con una cuenta (`descargar.php`), cada empresa ve
sólo lo suyo y un documento aprobado ya no se cambia ni se quita (`Documental::quitar`).

- «Servidor privado y seguro», y no «totalmente seguro»: nadie puede garantizar una seguridad absoluta y en un aviso legal se vuelve una promesa.
- **La lectura automática no se nombra** (decisión del usuario: se trata con el cliente en el acuerdo de confidencialidad). Los servicios de tecnología se dicen con sus palabras (29/12/2026: «para facilitar el acceso por medio de
  internet y mantener los altos estándares de calidad que un servicio de firewall nos ofrece»). Como hoy también guardan y leen los documentos, se agrega «Mientras se completa el traslado, también para almacenar y procesar la
  información»: sin eso parecería que nadie de fuera los toca. No quitarlo mientras `LOCAL` sea false. El firewall: el hosting de hoy lo incluye; en el servidor de AVBA habrá que contratar uno.
- El certificado médico y el antidoping son datos sensibles: por eso el aviso los nombra y la empresa confirma que su personal lo autorizó.

**El texto final del usuario** (29/12/2026, un PDF: «Este es el aviso final») está puesto tal cual, menos dónde se guardan los documentos: «se procesa y almacena exclusivamente en un servidor… propiedad de AVBA. No utilizamos servicios
de terceros». Todavía no es así: el servidor es de un hosting contratado y la lectura automática manda las hojas a un servicio externo (se comprobó ese día). El usuario explicó que es el siguiente paso: «la idea es que movamos este
servicio a un sistema local… y podríamos instalar una inteligencia artificial también local… necesito que el aviso de privacidad ya empiece a mostrar esa información». Por eso `js/aviso-privacidad.js` tiene las dos versiones:

- **Hoy (`LOCAL = false`):** anuncia que se prepara el traslado a un servidor de AVBA con proceso local y dice que, mientras, los servicios de tecnología también almacenan y procesan.
- **El día del traslado (`LOCAL = true`):** sale su texto, palabra por palabra. Cambiarlo sólo cuando la plataforma ya esté en el servidor de AVBA **y** la lectura automática sea local o esté apagada; ese día cambian también la fecha y `VERSION`
  (aquí y en `api/Privacidad.php`).

**En PDF:** `privacidad.html` se imprime en blanco, con el logotipo, en 2 hojas (su `@media print`).

**Para cambiarlo:** el texto y `VERSION` en `js/aviso-privacidad.js`, y la misma `VERSION` en `api/Privacidad.php`. Lo ya aceptado no se vuelve a pedir.

## Pendiente

- **Que lo revise quien les lleve lo legal.** El aviso va **sin domicilio** por decisión del usuario (29/12/2026: «No coloques el domicilio»); la ley pide que lo lleve, y ya se le dijo. No agregarlo sin que lo pida.
- **La eliminación al término del proyecto:** el aviso la promete y el sistema todavía no tiene cómo hacerla (borrar los archivos y dejar los registros). Hay que construirla antes de que termine el primer proyecto.

Pruebas: `api/privacidad` y `pantalla/privacidad`. Las demás entran al portal sin pasar por el aviso (`SIN_AVISO_PRIVACIDAD` en `tests/referencia/plantas.sh`; sólo cuenta con `MODO_PRUEBAS`).
