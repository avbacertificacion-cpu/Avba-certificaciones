# Cuidado 63 · El área de pruebas: para que el cliente vea cómo se suben y cómo se validan los documentos

Pedido del usuario (29/12/2026): «Genérame un área de pruebas para que el cliente revise cómo se suben los documento y se validan». **Es de LAL**: las otras plantas
no la tienen.

**Dónde:** `gestion.avba.com.mx/pruebas/#<clave>`. En el hosting, `public_html/pruebas/controlaccesos-laguna`, y `public_html/pruebas/index.php`, que sólo manda ahí. Es **otra
instalación** de La Laguna: su carpeta, su base de datos, su `config.php` y sus archivos. Dos empresas y cinco personas inventadas, a medias, para que haya algo que hacer.

**Qué se puede hacer:** desde la portada (`area.html`) o la franja amarilla se entra, sin contraseñas, con cinco papeles: la empresa sube, AVBA revisa, el servicio médico
valida lo médico, la planta da seguimiento y la caseta decide. En la ventana de subir hay **documentos de ejemplo** (correcto, vencido, de otra persona, foto borrosa y, en el SUA y la carta responsiva, uno donde falta una persona; cuidado 64; también el pasaporte y la póliza de un extranjero, cuidado 74), dibujados en ese momento con la fecha del día.
«Empezar de nuevo» deja todo como al principio; si pasan 7 días sin que nadie entre, o un mes de armada, empieza de nuevo sola al abrirla. También cuando cambia lo que se siembra
(`AreaPruebas::SIEMBRA`: súbele el número al cambiar la lista o las personas; **se pierde lo que el cliente lleve**: avisar antes).

**El cliente crea su empresa** (pedido del usuario, 29/12/2026: «El cliente deberá poder crear una empresa y subir la documentación que le corresponda. Y de ahí comenzar toda la validación… Al final también debe
funcionar para el sistema general»): en la portada, «Crea tu empresa» (`EMPRESA`, `AreaPruebas::empresaNueva`) usa la misma alta de la planta (`Documental::empresaGuardar`) y abre su portal, vacío. El navegador se
acuerda de con cuál se prueba (`ca_area_emp`, `CA_AREA.empresa`): con ésa entra «La empresa», se arman los documentos de ejemplo (con la gente registrada **en ese momento**: a quien se agregue después no la traen) y sale
primero en la cámara de prueba. Cada empresa tiene su cuenta (`prueba.e<id>`), que nadie escribe. En el sistema general esto ya existe: Administración y la planta la crean o la invitan por correo (cuidado 51).

**El acceso por correo** (mismo pedido: «desde administrador debe existir la opción de ingresar un correo para enviarle el usuario y la contraseña de la prueba»): el menú de Administración **de la planta** → «Acceso a la
prueba» (`prueba.html`, `api/AreaAccesos.php`).

- **Se manda desde la planta** porque el área no manda correos (`SIN_CORREO`). La cuenta se guarda en la base **del área** (`area_accesos`), que la planta abre con los datos de su `config.php`, leídos sin ejecutarlo; antes de
  escribir revisa que esa base tenga la señal `area_pruebas`. De la planta no se le pasa nada más.
- **La contraseña** sólo se ve al crearla y en el correo: en la base va cifrada y en la bitácora no está. Con ella, la portada le da a ese navegador una llave que vale lo mismo que el enlace del cliente (`area_sesiones`,
  30 días). Al quitar el acceso o mandar otra contraseña, sale en ese momento. Ocho intentos fallidos: 15 minutos de espera.
- **«Encender la lectura automática»** (`AREA_IA`): copia al área la clave de Gemini de la planta, cifrada con la llave de allá (`Gemini::prestar`), con tope propio de 100 lecturas al día y sin decidir nada sola. El tope cuenta también cada «Leer otra vez» y lo leído antes de «Empezar de nuevo» (`Gemini::previas`): si no, cualquiera con acceso lo ponía en cero y se seguía cobrando. **Lo enciende una
  persona**, porque se cobra a la misma cuenta de Google y cualquiera con acceso puede subir documentos. Apagarla la borra del área.
- «Empezar de nuevo» **no quita** los accesos ni la lectura; sí las empresas creadas y todo lo que se subió.

**La demostración completa** (pedido del usuario, 29/12/2026: «se la tengo que presentar al cliente… Si él puede subir documentos, irse a la pestaña de validación de documentos y posterior a ello irse también a la
ventana de ingresos para que vea el proceso completo»): la portada la explica en 5 pasos (`.pasos`): la caseta niega a Lucía (le falta su DC-3), la empresa lo sube, AVBA lo aprueba y la caseta la deja pasar con el
mismo QR. Dos cosas la hacen posible en una computadora, sin papeles:

- **«SUA de 300 personas»** (`EJEMPLO` con `grande`): un PDF de 7 hojas con las personas registradas repartidas entre 300 (cuidado 64). Los otros nombres se arman al azar con los más comunes.
- **La cámara de prueba** (`#area-cam`, en `accesos.html` del área): se toca a una persona y el lector de verdad lee su QR de verdad (`QR`), dibujado en un lienzo que hace de cámara. Sólo cambia de dónde sale la
  imagen; la lectura, los documentos y el registro son los de siempre. Al cerrar el lector, vuelve la cámara del equipo. Un navegador sin `captureStream` no la tiene: la tarjeta lo dice y se usa el QR descargado.

**Por qué está aparte y no se mezcla**

- **La carpeta `pruebas/`**: el menú de las plantas y las cuentas conectadas (`CuentasPlantas::instaladas`) buscan carpetas hermanas `controlaccesos-…`; desde ahí no se ven
  entre sí. Tampoco encuentra el correo del Sistema de Gestión. **No moverla a `public_html`**: saldría en el menú de las plantas.
- **Su clave es `laguna`**, no `lal`: el navegador guarda lo suyo con `ca_laguna_` (cuidado 1). Quien pruebe y además trabaje en La Laguna no mezcla sesiones.
- **Su QR dice «PRU-0001»**: ninguna caseta de verdad lo acepta, aunque alguien lo imprima.
- **`SIN_CORREO`** en su `config.php`: `Correo::enviar` no manda nada, haya o no correo configurado.
- **Vaciar pide tres cosas** (`AreaPruebas::esMia`): `AREA_PRUEBAS` en `config.php`, la clave `laguna` y la señal `area_pruebas` en `ca_ajustes`, que sólo se pone sola en una base vacía. Con la
  base de una planta por error, no toca nada. **Nunca quitar esa revisión.**
- **En la planta de verdad** `area.php` contesta 404 sin abrir la base y `area.html` manda al inicio de sesión.

**Cómo está hecha**

| | |
|---|---|
| `api/AreaPruebas.php` | los papeles, sembrar, vaciar, `copiar()` (arma el área con el código de la planta) y `alDia()` |
| `api/AreaEjemplos.php` | dibuja los documentos de ejemplo. Sin escudos ni formatos de ninguna dependencia y con «EJEMPLO · SIN VALIDEZ» de lado a lado: así deben seguir |
| `api/AreaAccesos.php`, `prueba.html` | el acceso con usuario y contraseña: en la planta lo manda Administración; en el área se entra con él |
| `area.php` | su servidor: `LOGIN`, `ESTADO`, `ENTRAR`, `EMPRESA`, `EJEMPLO`, `QR`, `EMPEZAR`. Pide la clave del enlace (o la llave de quien entró con su usuario) en cada petición |
| `area.html` | la portada |
| `js/area-pruebas.js` | la franja (debajo de las ventanas, que si no les tapa «Cerrar»; en computadora la revisión empieza abajo de ella), la cámara de prueba y los ejemplos en la ventana de subir (evento `ca-subir` de `js/documental.js`). `copiar()` lo pega al final del `js/planta.js` **del área** |

**Se actualiza sola:** cada vez que alguien abre la portada, `alDia()` compara `publicado.json` de la planta con `area-version.json`; si es otra versión, copia los archivos que cambiaron. A media
publicación («en camino») espera. Si se cambia la tabla de `js/planta.js` o el carnet de `lal.json`, `copiar()` se detiene sin copiar nada y lo anota en el registro de errores: hay que
ajustarlo ahí. La prueba lo avisa antes de publicar. Primero trae sus tres archivos de reglas (`AreaPruebas`,
`AreaEjemplos`, `AreaAccesos`) y en la vuelta siguiente copia lo demás con ellas; `area-version.json` anota con cuál se armó (`con`). Cada PHP copiado se quita de la memoria de PHP (`opcache_invalidate`): si no, por
2 segundos se mezclaban archivos nuevos con viejos y salía un error (pasó el 29/12/2026).

**Los dos enlaces:** el del cliente (`AREA_LLAVE`) y el de AVBA (`AREA_LLAVE_AVBA`), que además entra como Administración, por ejemplo para conectar la inteligencia artificial. En `config.php` sólo está su
sha256. La clave va después del `#`: no llega a los registros del servidor. Para cambiar un enlace, se cambia su sha256. **Las claves no van en el repositorio.**

**El área no nombra a quien hace la lectura automática** (decisión del usuario, 29/12/2026: eso y sus alcances los trata AVBA directamente con el cliente, en el acuerdo de confidencialidad; más adelante quizá una casilla de
términos y condiciones). `AreaPruebas::copiar` cambia esos textos al armar el área y no le pone `gemini.html` ni `prueba.html`; si la lectura falla, el error tampoco lo dice (`Documental::analizar`; el de verdad queda en el registro del
servidor). La prueba `pantalla/area_mi_empresa` revisa los archivos y lo que llega al navegador. En la planta de verdad tampoco lo ven las empresas (cuidado 61). La portada y el correo del acceso piden no subir papeles de
personas reales: no quitarlo mientras no haya acuerdo firmado, porque quien tiene acceso ve lo de todos.

**La lectura con Gemini** la enciende Administración en «Acceso a la prueba» (el usuario pidió usar la misma clave de la planta, 29/12/2026: está encendida). La portada cambia sus textos según esté encendida o no
(`area.html`, `r.ia`). «Empezar de nuevo» no la borra. Los ejemplos dicen «SIN VALIDEZ» y Gemini lo nota: sólo en el área (`AREA_PRUEBAS`) se le dice que es a propósito (`Documental::pregunta`) y, como el modelo económico a
veces lo reporta de todos modos (la INE de ejemplo salía «No es INE»), lo que sólo dice eso se quita de lo leído (`AreaEjemplos::leido`): de quién es, si se lee, si venció y quién falta quedan igual. A quien se registró sin CURP
o sin NSS, sus hojas de ejemplo se los inventan (`AreaEjemplos::completar`); vacíos, la lectura avisaba que faltaban. En la planta de verdad nada de esto aplica: una hoja que diga «ejemplo» se reporta, como debe ser.

**Instalarla otra vez** (o en otro hosting): crear su base vacía; `pruebas/controlaccesos-laguna/config/config.php` con lo de arriba (la cabecera de `api/AreaPruebas.php` dice cada constante); `php -r
'define("DB_NAME","x"); require "controlaccesos-lal/api/AreaPruebas.php"; echo AreaPruebas::copiar("<ruta>/controlaccesos-lal", "<ruta>/pruebas/controlaccesos-laguna");'`; y abrir el enlace.

**Lo que no se pudo probar aquí:** la cámara de un equipo leyendo un QR del área en papel, un iPhone de verdad.

Las pruebas: `pantalla/area_pruebas` (que está aparte, el recorrido y que se actualiza sola) y `pantalla/area_mi_empresa` (el acceso por correo, la empresa del cliente y la persona que se agrega después).

**Que no se quede en una versión vieja** (30/12/2026): el área se copia con la `copiar()` que ya tiene adentro; si la planta cambiaba algo que esa copia no esperaba, lanzaba el error y no copiaba nada, tampoco la `copiar()` ya corregida, y así para siempre. Ahora
`alDia` trae primero sus tres archivos de reglas (`AreaPruebas`, `AreaEjemplos`, `AreaAccesos`), la página se vuelve a abrir y la vuelta siguiente ya copia con las nuevas. Son **cinco** papeles (con «Servicio médico»). «Salir», o la sesión vencida, regresa a la portada: el
inicio de sesión de la planta no conoce los accesos del área. Se vacía a los 7 días sin usarse **o a los 30 de armada**, y la portada lo dice.
