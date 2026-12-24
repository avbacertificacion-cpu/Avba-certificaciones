# `plantas.php`

El menú de las plantas: lo que abre la dirección corta, **gestion.avba.com.mx/controlaccesos** (24/12/2026; el usuario: «lo que no me gusta es que tengo que poner la
URL completa de CDU, de Tamazunchale, de ATC, pero quisiera que al entrar sea solo gestion.avba.com.mx/controlaccesos y ahí me aparezca el menú de las plantas»).

Vive en la carpeta de ATC porque ésa es la dirección, pero **no es parte del programa de ATC**: no lee su base ni sus archivos, y ATC no lo usa.

- **Cómo se abre**: `.htaccess` dice `DirectoryIndex plantas.php index.html`. La entrada de ATC sigue en `index.html`. Nadie más usa la dirección corta: las
  aplicaciones abren `accesos.html`, las ligas entre plantas llevan `index.html` (`js/planta.js`, `baseDe`) y las de los correos, su archivo. Una liga nueva a la
  entrada de ATC debe decir `index.html`.
- **Las plantas salen solas**: las carpetas `controlaccesos` y `controlaccesos-<clave>` del sitio que ya tienen su `config/config.php` (sólo se mira si existe). En
  grande van sus siglas y, debajo, dónde está (el usuario: «CDU está en Dulces Nombres. ATC está en Altamira, Tamaulipas. Y ATC es la 3 y 4»): las tres de hoy, en
  `MENU`; una nueva, con `nombre` y `nombreCompleto` de su `api/plantas/<clave>.json` (los pone `herramientas/planta-nueva.mjs`).
  Para una planta nueva no se toca nada aquí.
- **Quien sólo ve una planta no elige**: si en ese navegador hay una sola sesión vigente (`ca_sesion`, `ca_<clave>_sesion`) de una cuenta de una planta, pasa directo
  a la suya. Administración, el cliente que ve varias y quien no ha entrado ven el menú. En la app no hay menú.
- **No da acceso a nada**: es pública, sólo enseña los nombres; cada planta pide su usuario y su contraseña (la cuenta que ve varias entra una vez, cuidado 33).

La prueba: `bash herramientas/probar.sh conexion menu_plantas`. El servidor de las pruebas no lee `.htaccess`: que la dirección corta abre el menú se revisa en el
servidor de verdad con `curl`.
