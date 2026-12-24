# `plantas.php`

El menú de las plantas: lo que abre la dirección corta, **gestion.avba.com.mx/controlaccesos** (24/12/2026; el usuario: «lo que no me gusta es que tengo que poner la
URL completa de CDU, de Tamazunchale, de ATC, pero quisiera que al entrar sea solo gestion.avba.com.mx/controlaccesos y ahí me aparezca el menú de las plantas»).

Vive en la carpeta de ATC porque ésa es la dirección, pero **no es parte del programa de ATC**: no lee su base ni sus archivos, y ATC no lo usa.

- **Cómo se abre**: `.htaccess` dice `DirectoryIndex plantas.php index.html`. La entrada de ATC sigue en `index.html`. Nadie más usa la dirección corta: las
  aplicaciones abren `accesos.html`, las ligas entre plantas llevan `index.html` (`js/planta.js`, `baseDe`) y las de los correos, su archivo. Una liga nueva a la
  entrada de ATC debe decir `index.html`.
- **Las 12 plantas del cliente** (24/12/2026; el usuario: «Revisa si tienes el listado completo de las plantas de Quantum, y si es así, velas agregando al menú, aunque
  aún no tengamos nada adicional»): están en `MENU`, con las siglas, el nombre y el lugar que usa el cliente (su listado, en el Drive del usuario). Primero salen las
  instaladas: las carpetas `controlaccesos` y `controlaccesos-<clave>` que ya tienen su `config/config.php` (sólo se mira si existe).
  - Al instalar una de ellas, **su clave son sus siglas en minúsculas** (`atv`, `etk`, `tmh`, `nrs`, `lal`, `tpd`, `tbt`, `bjt`, `lvt`): el menú abre la suya sin tocar nada.
  - Una planta que no esté en `MENU` sale sola, con `nombre` y `nombreCompleto` de su `api/plantas/<clave>.json` (los pone `herramientas/planta-nueva.mjs`).
  - **`tmz` es la que el cliente llama CLR (El Clérigo)**: se instaló antes de conocer sus siglas; la lista del personal que mandó su caseta dice CLR. En Tamazunchale el
    cliente tiene dos: El Clérigo (CLR) y Tamazunchale I (TMH), que no está instalada.
- **La que todavía no se instala** abre `plantas.php?planta=atv`: sólo su inicio de sesión («que cuando alguien ingrese lo mande al inicio de sesión nada más, aunque no
  haya usuarios registrados ni nada»). Al querer entrar dice que esa planta todavía no tiene cuentas. **Lo que se escribe no se manda ni se guarda**: los campos no llevan
  `name` y no hay petición. Cuando se instale, esa misma liga lleva a su `login.html`.
- **Quien sólo ve una planta no elige**: si en ese navegador hay una sola sesión vigente (`ca_sesion`, `ca_<clave>_sesion`) de una cuenta de una planta, pasa directo
  a la suya. Administración, el cliente que ve varias y quien no ha entrado ven el menú. En la app no hay menú.
- **La primera vez, siempre se pasa por aquí** (24/12/2026; el usuario: «si es la primera vez que alguien abre el link, aun cuando tengan la URL completa como CDU, TMZ y
  demás, si no han iniciado sesión por primera vez, lo regresa a la pantalla de selección de plantas»): el `index.html` de cada planta (`nuncaHaEntrado`) manda al menú a
  quien abre su dirección sin haber entrado nunca en ese navegador. El menú abre `index.html?planta=<clave>`, que ya no regresa. No se van al menú: quien ya entró alguna
  vez (`ca_ya_entro`, que pone `login.html`; o lo que deja la caseta) aunque cierre su sesión o se le venza, quien viene de otra página de la plataforma, la app, ni quien
  abre `login.html` o una página de dentro (las ligas de los correos con `volver`). Prueba: `bash herramientas/probar.sh conexion primera_vez`.
- **No da acceso a nada**: es pública, sólo enseña los nombres; cada planta pide su usuario y su contraseña (la cuenta que ve varias entra una vez, cuidado 33).

La prueba: `bash herramientas/probar.sh conexion menu_plantas`. El servidor de las pruebas no lee `.htaccess`: que la dirección corta abre el menú se revisa en el
servidor de verdad con `curl`.
