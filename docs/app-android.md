# La app Android

El código está en `mobile/caseta/` (su [README](../mobile/caseta/README.md)): **una app por planta con el mismo código** («sabores» de
`android/app/build.gradle`): «AVBA Control de Accesos» (`atc`), «AVBA CDU» (`cdu`) y «AVBA TMZ» (`tmz`). Cada una abre las páginas de su planta en el
sitio, así que casi todos los cambios llegan solos, sin instalar nada. Sólo hay versión nueva cuando cambia el lector nativo.

- **Compilar:** `.github/workflows/app-caseta.yml`, cuando cambia `mobile/caseta/`. Sale sólo la app de la planta que nombra el título del commit («CDU: el
  lector…» → la de CDU; «TODAS: …»), o la de la marca `[app: tmz]`; si no dice, por lo que cambió (`herramientas/que-apps.mjs`). El código es el mismo:
  las otras traerán el cambio la próxima vez que se compilen, así que algo que sólo deba pasar en una va con su sabor (`BuildConfig.PLANTA`). Todas se
  publican en `controlaccesos/descargas/` (la carpeta de ATC en el sitio) con su `.json`.
- **Anunciar** una versión (el aviso «Actualizar» en las tabletas): la regla `appMinima` de `api/accesos-tarjeta.json` de su planta (`appMinimaCdu`,
  `appMinimaTmz`), DESPUÉS de probarla en una tableta.
- **La llave de firma** no puede cambiar: cuidado 14 (`plantas/atc/docs/cuidados`). Su prueba: `bash mobile/caseta/scripts/probar-llave-firma.sh`.
- `assets/logos/avba.png` de la raíz es el logo de la app (`scripts/build-www.mjs`): no moverlo ni borrarlo.
- **Una app para una planta nueva** es un sabor nuevo: `build.gradle`, `src/<clave>/res` (nombre e icono), `scripts/app-cdu.mjs` y `app-caseta.yml`.
  Mientras no la tenga, la planta se usa en el navegador o con la app de ATC («Pasarla a la planta …»). En el `js/planta.js` de su proyecto: su `apk` y su
  `appNombre`.

## El detalle

Apps Android (Capacitor).

**Tres apps desde el 21/12/2026** (el sabor `tmz`: «AVBA TMZ», `mx.com.avba.controlaccesos.tmz`, abre `controlaccesos-tmz/accesos.html` con el agente `AVBAPlanta/tmz`, su icono sobre azul claro en `src/tmz/res`; `scripts/app-cdu.mjs` arma lo de CDU y de TMZ; cuidado 50).

**Dos apps con el mismo código** (sabores `atc` y `cdu` de `android/app/build.gradle`; cuidado 18): «AVBA Control de Accesos» (`atc`, `mx.com.avba.controlaccesos`, la de siempre, con el mismo identificador, nombre y direcciones) y «AVBA CDU» (`cdu`, `mx.com.avba.controlaccesos.cdu`, otra app: se instala junto a la de ATC). La de CDU abre `controlaccesos-cdu/accesos.html` con el agente `AVBAPlanta/cdu` (su `src/cdu/assets/capacitor.config.json` y sus páginas sin conexión los arma `scripts/app-cdu.mjs` en `npm run sync`, después de `cap sync`, con lo de la de ATC: no se suben al repositorio), su nombre y su icono (el mismo logo sobre verde claro) están en `src/cdu/res`, y lee el QR con la página (`js/lector-qr.js`; el lector nativo viene pero no se usa). Cada una sabe quién es (`BuildConfig.PLANTA`, `disponible().app`) y de dónde se actualiza (`BuildConfig.URL_APK`, `URL_INFO`, `NOMBRE_APK`: sólo su APK y su `.json`). «AVBA Control de Accesos» abre `accesos.html` y agrega el lector nativo de la credencial (CameraX + ML Kit sin internet, `AnalizadorTarjeta.java` con sus pruebas). Cámara frontal o trasera según la regla `camara`; el botón «Cambiar cámara» pasa a la otra y el teléfono la recuerda mientras la regla no cambie.

**Enfoque** (app 125 o la que siga, `disponible().enfoque`; el usuario reportó «la cámara en todos los lectores no está enfocando»): casi todas las frontales son de **foco fijo** (sólo ven nítido de ~30 cm en adelante) y con el recuadro la credencial quedaba a ~18 cm. La app lo sabe por la cámara (`prepararEnfoque`: `CONTROL_AF_AVAILABLE_MODES` sin enfoque automático o `LENS_INFO_MINIMUM_FOCUS_DISTANCE` 0; sin esos datos, `isFocusMeteringSupported`) y en ésas **amplía la imagen** (zoom digital, regla `zoomFijo`, 1.8): la credencial llena el recuadro desde más lejos, donde sí se ve nítida (y con un sensor de más de 1080p hasta gana detalle), y arriba dice «Esta cámara no enfoca de cerca: no acerques la credencial, ponla a unos 30 cm». Con **enfoque automático** (la trasera y algunas frontales): si en ~2 s no se lee nada de la credencial, enfoca al centro del recuadro (`vigilarEnfoque`, cada 2.8 s a lo más, no justo después de un toque) y, si no enfoca de cerca (distancia mínima de más de 11 cm, calibrada), un poco de zoom (hasta 1.8: con 2 o más algunos teléfonos pasan al lente de acercamiento, que enfoca más lejos). Tocar la pantalla enfoca ahí.

**Con dos dedos el guardia cambia el zoom** y el teléfono lo recuerda por cámara mientras no cambie el que le toca (`zoom_` y `zoom_base_` en las preferencias). Los consejos de la cámara ya no dicen «acércala» a una de foco fijo (`consejo`). Sólo se puede probar en un teléfono.

**El ID se lee sólo dentro del recuadro azul** (app 126, `RecuadroId.java`, `disponible().recuadro`; cuidado 3): en cada imagen la app encuentra el recuadro por su color, lo recorta, lo amplía, lo pasa a negro sobre blanco sin las rayas y le corre el reconocimiento aparte; sus renglones llegan al analizador marcados (`Linea.recuadro`) y el ID sale sólo de ellos.

**Desde la app 128 el recuadro se lee de los planos YUV de la cámara** (`RecuadroId.Yuv`, `reducida`, `region`): la 126 convertía cada imagen completa a mapa de bits (`toBitmap`, 8 MB por imagen, 10 y más por segundo) y en las tabletas la app dejaba de responder («no responde») al abrir la cámara; ahora sólo se leen los píxeles que hacen falta (la copia reducida reutiliza su búfer) y la foto de la credencial sigue siendo a lo más una por segundo.

**El nombre nunca frena el ID** (cuidado 13): se confirma con 3 lecturas; lo que dijo el nombre viaja como evidencia (`nombreConId`, también con los botones; `nombreConfirma`, `nombreAjeno`; `recuadro`: en cuántas imágenes se leyó el recuadro aparte). `esperaNombre` es 0 siempre (la página ya no manda 1500 sin la base). «Escribir ID» sólo acepta los 5 números del recuadro (`digitosId`; por omisión 5 en el plugin).

**Lectura continua** (`continuo`, eventos `lectura`/`cerrado`, `mostrar`, `detener`; `disponible()` responde `continuo: true`): la cámara no se cierra, cada credencial se avisa a la página, la misma credencial frente a la cámara no se reenvía (6 s), muestra en grande lo que dice la página (o «Leída» si no contesta en 2.5 s), con tono; `mostrar` pinta también `grande` (los iconos de los permisos de la persona, a 64 sp) y `grandeTexto` (su letrero), y `disponible()` responde `grande: true`; salir = mantener 3 s.

**Pitido** en cada credencial leída (botones y lectura continua; por el volumen de medios: `pitar`) y la observación en un recuadro ámbar del panel (`obsTitulo`, `obsIconos`, `obsTexto`, `obsDetalle`); `disponible()` responde `pitido: true` y `observaciones: true` (cuidado 16).

**Se actualiza desde la propia app** (`Actualizador.java`, `ActualizacionReceiver.java`; `actualizar()`, evento `actualizacion`; `disponible()` responde `actualiza`, `instala`, `firma`, `sdk`): cuidado 14.

**Diagnóstico** (`Vigilante.java`, app 128+; `disponible().diagnostico`): un hilo le manda un recado al hilo principal cada segundo y, si en 3.5 s no lo atiende, guarda la pila del hilo principal y de los demás hilos con la memoria y si la cámara está abierta (a lo más uno por minuto); al abrir la app también recoge lo que Android anotó de las veces que la cerró por no responder o por un error (`ApplicationExitInfo`, Android 11+, con la pila del hilo principal). Quedan en `filesDir/diagnostico` (30 a lo más); `diagnosticos()` los entrega a la página y `diagnosticosEnviados({uids})` los borra; la página los sube (`APP_DIAGNOSTICO`) y Administración los lee en `diagnostico.html`.

**Hilos (app 129):** todo lo que analiza una imagen (lo leído por ML Kit, la base con sus nombres, el estabilizador, las fotos) corre sólo en el hilo del análisis (`lector-analisis`) y la pantalla sólo en el principal (`Paso`, `aplicar`): con la base completa, la 128 y anteriores se trababan (cuidado 3). `scripts/llave-firma.sh` (y su prueba `probar-llave-firma.sh`) cuida la llave de firma en la compilación.
