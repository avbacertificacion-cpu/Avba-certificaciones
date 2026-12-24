# `plantas.php`

El menú de las plantas: lo que abre la dirección corta, **gestion.avba.com.mx/controlaccesos** (24/12/2026; el usuario: «lo que no me gusta es que tengo que poner la
URL completa de CDU, de Tamazunchale, de ATC, pero quisiera que al entrar sea solo gestion.avba.com.mx/controlaccesos y ahí me aparezca el menú de las plantas»).

Vive en la carpeta de ATC porque ésa es la dirección, pero **no es parte del programa de ATC**: ATC no lo usa, y el menú no lee su base (sólo la consulta el inicio de
sesión de una planta que todavía no se instala, abajo).

- **Cómo se ve** (24/12/2026; el usuario: «necesito que ese menú donde aparecen las plantas sea extremadamente atractivo. Visualmente se vea muy impresionante»):
  - Arriba, **México de noche en perspectiva con un haz de luz en cada central** (`js/plantas-mapa.js`). Va recorriendo las plantas; al pasar por una tarjeta (o llegar con
    el teclado), se enciende la suya. Es adorno: el menú son las tarjetas, ligas normales.
  - **Cada tarjeta lleva el paisaje de su tierra** (`plantas-escenas.php`): el puerto de Altamira, el Cerro de la Silla, la Huasteca, el desierto de La Laguna, la bahía de
    Topolobampo, el Pacífico, los aerogeneradores de La Venta. Son dibujos (SVG), sin fotografías; las centrales, de ciclo combinado, y La Venta III, eólica.
  - **Una planta nueva en el menú**: agregar su lugar en `LUGARES` (`js/plantas-mapa.js`) y su paisaje en `PAISAJES` (`plantas-escenas.php`). Sin eso también sale: sin luz en el
    mapa y con el paisaje «otra».
  - **Ligero a propósito** (hay tabletas sencillas): lo fijo se dibuja una vez y sólo se repinta lo que se mueve (dos `<canvas>`; dos SVG por tarjeta, el de lo que se mueve es
    `.vivo`). Con todo junto, una tableta cuatro veces más lenta que la computadora de pruebas daba 11 cuadros por segundo; así, 38. No juntar otra vez el vapor con los
    edificios. Se detiene lo que no está a la vista y, con «reducir movimiento», todo queda quieto. Sin JavaScript también funciona.
  - Nada se pide a otro sitio (la política de seguridad del dominio no lo deja): la letra es la de los carnets (`css/fuentes`) y el contorno de México, de Natural Earth
    (dominio público), va en el mismo archivo.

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
  haya usuarios registrados ni nada»). Cuando se instale, esa misma liga lleva a su `login.html`.
  - **Contesta como el de cualquier planta**: el usuario y la contraseña van al inicio de sesión de ATC, donde viven las cuentas que ven varias (`api/index.php`, `LOGIN`, con
    su límite de intentos). «Usuario o contraseña incorrectos» o, si la cuenta es buena, «Tu cuenta no tiene acceso a la planta ATV». No deja sesión abierta (`LOGOUT`) ni
    guarda nada en el navegador.
  - Esas claves se ponen por ahora en la base (`cuentas_plantas`, con `CuentasPlantas::guardar`): «Cuentas» no deja marcar una planta sin instalar, pero **sí conserva las que ya
    tiene** («aún no opera»; `cuentas.html`, `pintarPlantasForm`). El día que se instale, esa cuenta entra sin hacer nada más.
- **A todos les parece que las doce están habilitadas** (24/12/2026; el usuario: «a los demás que visiten les debe parecer que todo está habilitado»; sólo dos cuentas deben
  ver que no). Las tarjetas y el mapa salen iguales para todas, y ni los textos ni el código de la página dicen cuáles faltan. Tampoco se afirma nada que no sea («En servicio»
  no sale para las visitas). **Cuáles aún no operan sólo lo sabe la cuenta que ya las tiene marcadas** (`cuentas_plantas`: Administración con «todas», o a la que se le dieron esas
  claves), con su sesión de ATC abierta: la página se lo pregunta al servidor (un POST con su sesión, `porOperar` y `contestar`) y entonces las tarjetas dicen «En servicio» o
  «Aún no opera» y el mapa deja en azul las que faltan (`CA_MAPA`). En el inicio de sesión de esa planta le dice «Tu cuenta ya está habilitada». A cualquier otra sesión, o sin
  sesión, no se le dice nada. Darle a otra cuenta una planta sin instalar es también dejarle ver esto.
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
