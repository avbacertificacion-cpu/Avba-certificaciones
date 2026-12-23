# Cuidado 14 · La app avisa y se actualiza con un botón; la llave de firma

**Actualizar la app: avisa sola y se instala con un botón; la llave de firma es lo que hay que cuidar.** La app es un
cascarón que abre las pantallas del sitio: **casi todos los cambios llegan solos**, sin instalar nada; sólo hay versión
nueva cuando cambia el lector (lo que está en `mobile/caseta/`). Fuera de Google Play (o de un administrador de
dispositivos) Android **no permite** instalar sin que una persona lo acepte: lo más que se puede es avisar y dejarlo en
un botón.

**Dos apps, cada una con su propio canal** (pedido del usuario: «cuando yo emita una actualización para CDU no
tiene por qué afectar a ATC»): «AVBA Control de Accesos» (ATC) y «AVBA CDU» (cuidado 18) se compilan, se publican y se
anuncian por separado: `app-caseta.yml` compila sólo la que toca (la planta del título del commit, «CDU: …», o la marca `[app: cdu]`;
`herramientas/que-apps.mjs`), cada una con su número de versión, su APK y su `.json` (`avba-control-accesos-cdu.apk`/`.json`, en la
misma carpeta de ATC), su versión anunciada (`appMinimaCdu`, que la de CDU pregunta con `APP_ANUNCIADA&app=cdu`) y las
direcciones fijas de su actualizador (`BuildConfig.URL_APK`/`URL_INFO`). Anunciar o publicar una no toca a la otra. Las dos
se firman con la misma llave (una sola llave que cuidar). Todo lo de abajo vale para cada una con sus nombres.
**En CDU se anuncia en cuanto se publica** (pedido del usuario, que usa la app de CDU en la planta: «Recuerda que estamos
utilizando la APK y si hay alguna actualización, despliégala para que me aparezca en la actualización de CDU»): cuando cambie
la app de CDU (`mobile/caseta/`), se compila con `[app: cdu]` y, en cuanto su compilación termina bien y publica la APK, otro
commit sube `appMinimaCdu` a esa versión (no en el mismo: el sitio se publica antes que la APK y el aviso ofrecería una versión
que todavía no está). Un cambio de las páginas no es versión nueva de la app: llega solo, pero una tableta que se quedó
abierta sigue con la página anterior hasta que se vuelve a abrir la app (las páginas no se recargan solas). La primera
versión de «AVBA CDU» publicada es la 130 (4 dic 2026); `appMinimaCdu` 0 mientras no haya otra.
**Publicada ≠ anunciada:** cada compilación publica en el sitio la APK y `descargas/avba-control-accesos.json`
(`version`, `bytes`, `sha256`, `firma`, `fecha`), pero el aviso (`#app-aviso`, `js/app-actualizar.js`) sólo
sale solo cuando la versión instalada es menor que la **anunciada**: la regla `appMinima` de `api/accesos-tarjeta.json`,
que la app le pregunta al servidor (acción `APP_ANUNCIADA`, sin sesión: cualquier cuenta y el inicio de sesión) al abrir,
cada 10 minutos y al volver a la app —antes sólo llegaba con las reglas del lector al abrir la caseta, y una tableta abierta
por días no se enteraba—; sin señal, la última que supo (`ca_app_anunciada`) o `ca_tarjeta_reglas`. El orden es: publicar
la versión → probarla en UN teléfono con «Buscar actualización» (arriba, en el encabezado de la caseta, `#app-al-dia`, o
abajo de la página, `#app-version`: ése ofrece la última publicada) → subir `appMinima`. Nunca se ofrece una versión que no
esté publicada; sin el `.json`, vale sólo la regla.

**El aviso es fijo y discreto** (pedido del usuario): una línea arriba
(«⬆ Versión nueva de la app (N) [Actualizar]») que no se quita ni se va con el scroll; «Actualizar» la abre con lo que hay
que saber y los pasos, y «Después» la regresa a una línea (`ca_app_despues`, 8 h, ya sólo hace que la cámara no espere).

**La app que sabe actualizarse** (`disponible().actualiza`, desde la primera
versión con `Actualizador.java`): «Actualizar ahora» → `LectorTarjeta.actualizar()` (sin parámetros: las direcciones
están fijas en el código nativo, la página no decide qué se instala): lee el `.json` (si no hay una más nueva: `al_dia`
sin bajar nada), baja la APK a la caché de la app (una descarga cortada sigue donde se quedó; revisa espacio), comprueba
tamaño y suma, que sea esta app, una versión **mayor** y la misma firma, y la entrega al instalador de Android
(`PackageInstaller`; el resultado llega a `ActualizacionReceiver`).

**Android siempre pide confirmar** («¿Actualizar
esta app?»): a propósito NO se usa la instalación sin confirmación de Android 12+ (`UPDATE_PACKAGES_WITHOUT_USER_ACTION`),
porque esa ventana es lo único que la página no controla. Al instalarse la app se cierra y hay que abrirla (dice «App
actualizada a la versión N», `ca_app_version`); lo guardado en el teléfono se conserva. El avance llega con el evento
`actualizacion` (`descargando` con porcentaje o -1, `verificando`, `instalando`, `al_dia`, `error` con mensaje); sin
noticias en 2 min la franja deja reintentar o bajarla con el navegador.

**Permiso de instalar** (`disponible().instala`
false, Android 8+): la franja explica qué activar («Permitir de esta fuente») y la app abre ese ajuste; al volver sigue
sola; Android 11 cierra la app al permitirlo: al abrirla sigue (`ca_app_actualizar`, 10 min). Si la ventana de confirmar
llega con la app atrás, se abre al volver (`ventanaPendiente`).

**La app anterior** (sin `actualiza`): «Descargar la
versión nueva» abre la APK en el navegador (`LectorTarjeta.abrir`); esa salida queda siempre a la mano.

**Equipos
fijos:** con una versión anunciada, `accesos.html` no abre sola la lectura continua (la cámara taparía el aviso):
espera a «Después» o un minuto, y por 8 horas ya no espera (`CA_APP.antesDeLeer`, `antesDeLeerSolo`); con la cámara
abierta, el panel de cada lectura lleva el renglón «⬆ Hay una versión nueva de la app (N): sal de la cámara y toca
«Actualizar» arriba» (`mostrarEnApp`, `CA_APP.pendiente()`).

**La llave de firma:** Android sólo instala
encima una APK firmada con la misma llave; si cambiara, habría que desinstalar y se perdería lo guardado en cada
teléfono (registros sin subir, fotos). La huella de la llave está fijada en `app-caseta.yml` (`AVBA_HUELLA_FIRMA`, es
pública). La llave llega de la caché de GitHub (se borra a los 7 días sin usarla: es sólo un atajo) y su copia duradera
está **cifrada en el servidor, fuera de `public_html`** (`~/avba-privado/control-accesos-firma/`; se cifra con el
secreto opcional `AVBA_FIRMA_FRASE` o, si no existe, con la contraseña SSH). `mobile/caseta/scripts/llave-firma.sh`
la comprueba en cada compilación, la respalda si falta, la recupera del servidor si la caché ya no la tiene y **nunca
crea una llave nueva** (si no consigue la de la huella, la compilación se detiene); otro paso comprueba la firma de la
APK antes de publicarla, y la versión nunca es menor o igual a la publicada.

**Nunca** subir la llave (`*.jks`) al
repositorio. Con la llave y el hosting alguien podría publicar una versión falsa: por eso la confirmación de Android
se queda. Pruebas: `pantalla/app_actualizar` y `app/llave_firma` (servidor simulado); la descarga del actualizador se
probó aparte en la computadora (cortes, reanudar, archivo que no coincide).

**Sólo en un teléfono** se puede probar el
instalador de Android (la confirmación, el permiso, Play Protect y los bloqueos de cada marca).
