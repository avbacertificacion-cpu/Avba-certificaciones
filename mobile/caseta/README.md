# AVBA Control de Accesos — app del guardia (Android)

App de la plataforma **Control de Accesos** (gestion.avba.com.mx/controlaccesos/)
para el guardia de la caseta. **Recolecta datos**: lee la credencial de acceso y
registra la **entrada** o la **salida** (nombre, ID, foto de la credencial y hora).
El análisis se hace en el perfil de administrador.

- **App ID:** `mx.com.avba.controlaccesos` · **Nombre:** AVBA Control de Accesos.
  Es OTRA app que «AVBA Caseta» (la que abre el control de accesos del sistema
  principal): se instala junto a ella mientras dura el cambio, con su propia
  llave de firma. El paquete Java sigue siendo `mx.com.avba.caseta`.
- **Descarga (APK):** `https://gestion.avba.com.mx/controlaccesos/descargas/avba-control-accesos.apk`
- **La planta CDU tiene SU app, «AVBA CDU»** (`mx.com.avba.controlaccesos.cdu`): el mismo código
  (sabor `cdu` de `android/app/build.gradle`), pero otra app. Ver «Dos apps: ATC y CDU» abajo.
  Descarga: `https://gestion.avba.com.mx/controlaccesos/descargas/avba-control-accesos-cdu.apk`
- **Compilación:** `.github/workflows/app-caseta.yml` (apagada hasta la fase 1; ver docs/PLAN.md)

## Cómo funciona

```
App ──abre──▶ gestion.avba.com.mx/controlaccesos/accesos.html (cuenta de caseta)
                             │ ENTRADA / SALIDA
                             ▼
                 LectorTarjeta (nativo, en el teléfono)
                   cámara (CameraX) + reconocimiento de texto (ML Kit, modelo
                   dentro de la app, sin internet) + AnalizadorTarjeta
                             │ { nombre, código }
                             ▼
            registro: tipo, hora, punto de control, nombre, ID y foto de la credencial
            → cola del teléfono (sin señal se envía después) → servidor
```

- La app **no lleva las pantallas dentro**: abre el control de accesos del sitio
  (`capacitor.config.json` → `server.url` y `server.appStartPath`). Cualquier
  cambio en `accesos.html` llega a la app con el despliegue normal del sitio.
  Para abrirla se necesita internet; ya abierta, lo registrado sin señal se
  guarda en el teléfono y se envía solo. Sin conexión al abrir, muestra
  `sin-conexion.html` (con «Reintentar»).
- El guardia inicia sesión con la **cuenta de caseta** (rol ACCESOS): sólo
  registra y ve sus propios registros del turno.
- La imagen de la tarjeta **no sale del teléfono**: al servidor sólo llega la
  información (`api/ControlAccesos.php`: el ID —`codigo`—, la hora y el `origen` =
  tarjeta | manual; el nombre que se guarda es el de la base del personal; el nombre
  que leyó la cámara viaja aparte, sólo como evidencia para validar el ID, y nunca
  otro renglón de la credencial: alergias, tipo de sangre o NSS no se mandan ni se guardan).
- **Foto de la credencial: sólo en el teléfono.** Cada lectura guarda también la
  foto de la credencial. Sale de la misma imagen de la cámara en la que se leyó el
  ID (de preferencia una en la que también se leyó el nombre), así que no hace
  falta otra foto ni más tiempo; si el ID se escribe a mano, va la imagen más
  reciente. La página la guarda en el equipo (unos días) para que el guardia la
  consulte en su lista: **nunca se sube al servidor**. `foto: false` en las
  reglas la apaga.
- **Permisos muy a la vista:** `mostrar` acepta `grande` (los iconos de los
  permisos de la persona: herramienta, celular, computadora o tablet) y
  `grandeTexto` (su letrero), que el panel de la lectura continua pinta en grande.
- **El ID es la llave de cada persona:** el número del recuadro azul de la
  credencial es único por persona. Se compara sin los ceros de la izquierda
  («00287» leído = «287» escrito a mano).
- **En planta** (administración, en Control de accesos → filtro «En planta»): una
  persona por ID cuya última lectura de las últimas 48 h fue ENTRADA, en cualquier
  punto; en cuanto registra su SALIDA (por cualquier punto) ya no aparece. Buscar
  por ID o nombre, descargar para Excel, y marca a quien lleva más de 13 h dentro.
- **Movimientos de un ID:** tocar a la persona (o su ID en la lista) muestra sus
  entradas y salidas de los últimos 30 días. Administración puede **dar salida** a
  quien salió sin pasar su credencial (queda marcada como registrada por
  Administración).
- **PDF de entradas y salidas** (administración, en Control de accesos → «PDF del
  turno»): junta la entrada y la salida de cada persona por su código; nombre,
  código, hora de entrada, hora de salida y tiempo dentro.
- En el navegador (sin la app) `accesos.html` sigue igual: foto de la
  identificación.

## El lector

Está ajustado a la **credencial de acceso** (de pie): `ID:` en el recuadro azul,
`NOMBRE:` (en uno o dos renglones), `EMPRESA:`, `CARGO:`, `NSS:`, `TIPO DE SANGRE:`,
`ALERGIAS:` y abajo «CREDENCIAL DE ACCESO».

- El código es el número del `ID:`. Descarta los demás números (NSS de 11 dígitos,
  teléfono, CURP, código postal, fechas, año de vigencia) aunque el reconocimiento
  lea la etiqueta y el dato por separado, y corrige confusiones típicas
  (O→0, I→1, S→5, B→8; «ID:0O287» → 00287).
- El nombre es lo que sigue a `NOMBRE:`; si continúa en el renglón de abajo
  (alineado y sin otra etiqueta) se junta. Lo que va junto a `EMPRESA:`, `CARGO:`,
  etc. nunca se toma como nombre; tampoco los letreros, oficios ni la marca de la
  cámara impresa en la foto. Un número dentro de una palabra del nombre se lee
  como letra («C0RONA» → CORONA).
- Entre varias imágenes gana el nombre más leído; una lectura parcial (sólo el
  primer renglón) cuenta a favor del nombre completo.
- El código se da por bueno cuando sale igual en 3 de las últimas 6 imágenes;
  si el nombre tarda, espera hasta 1.5 s por él.
- Recuadro del tamaño de la credencial (de pie; `orientacion: "horizontal"` en
  las reglas lo acuesta), lo que va leyendo en vivo, tocar para enfocar, linterna
  y **Escribir código** si no se lee.

### Ajustar la lectura sin reinstalar la app

`accesos.html` pide `api/index.php?action=ACCESOS_TARJETA_REGLAS`, que entrega
`api/accesos-tarjeta.json` (no depende de la demo; la demo lee el mismo archivo): número de dígitos del código (`longitud`), un patrón
propio (`patron`, expresión regular de Java; el código es su primer grupo),
palabras que van junto al código (`claves`), palabras que no son parte de un
nombre (`noNombre`), renglones cuyo número no es el código (`noCodigo`), cuántas
lecturas iguales se piden (`confirmar`) y la forma del recuadro (`orientacion`).

Pruebas del analizador:
`android/app/src/test/java/mx/com/avba/caseta/AnalizadorTarjetaTest.java`,
`RayasSimulacionTest.java` (miles de IDs inventados con las rayas de la impresora) y
`RecuadroIdTest.java` (el recuadro azul del ID se encuentra por su color y se le quitan
las rayas) (corren en cada compilación).

## Diagnóstico cuando la app se traba

Si en una tableta sale «AVBA Control de Accesos no responde», la app anota en qué estaba
(`Vigilante.java`): un hilo le manda un recado al hilo principal cada segundo y, si en 3.5 s
no lo atiende, guarda la pila del hilo principal y de los demás hilos con la memoria del
momento; al abrir la app recoge además lo que Android anotó de las veces que la cerró por no
responder o por un error (Android 11+). La página se lleva esos reportes al servidor
(`LectorTarjeta.diagnosticos` → `APP_DIAGNOSTICO` → `diagnosticosEnviados`) y Administración
AVBA los lee en `diagnostico.html`. No llevan datos de personas.

Desde la versión 128 (la compilación 127 no se publicó) el recuadro azul del ID se busca leyendo los
planos YUV de la cámara (`RecuadroId.Yuv`), sin convertir cada imagen a mapa de bits: la 126 lo hacía.

**Desde la 129, la pantalla nunca hace el trabajo del lector.** Con la base completa del cliente (más
de mil personas) la app seguía dejando de responder: al abrir la cámara indexaba todos los nombres de la
base y comparaba cada imagen contra todos ellos, en el hilo de la pantalla. Ahora todo lo que analiza
una imagen (lo que leyó ML Kit, la base, el estabilizador, las fotos) corre en el hilo del análisis
(`lector-analisis`). La pantalla sólo recibe qué mostrar (`Paso`). La base se prepara en ese hilo antes
de la primera imagen, y cada imagen se cierra al terminar de analizarla, así nunca se juntan. Además la
comparación de nombres es varias veces más rápida.

A las versiones anteriores la página ya no les manda los nombres de la base, sólo los IDs (regla
`nombresDesde` de `api/accesos-tarjeta.json`). Si una versión nueva se trabara, subir esa regla la deja
leer sólo con los IDs sin reinstalar nada.

## Dos apps: ATC y CDU

Pedido del usuario: «La aplicación de CDU no tiene nada que ver con la de ATC, solo comparten
funcionalidad, pero cuando yo emita una actualización para CDU no tiene por qué afectar a ATC… en CDU
estamos manejando códigos QR». Las dos salen de esta carpeta (sabores de `android/app/build.gradle`):

| | ATC (`atc`) | CDU (`cdu`) |
|---|---|---|
| Nombre en la tableta | AVBA Control de Accesos | AVBA CDU (icono con fondo verde claro) |
| Identificador | `mx.com.avba.controlaccesos` | `mx.com.avba.controlaccesos.cdu` (se instala junto a la de ATC) |
| Abre | `controlaccesos/accesos.html` | `controlaccesos-cdu/accesos.html`, y sólo CDU |
| Lee la credencial | con su lector (cámara + texto, en el teléfono) | el QR, con la página (`js/lector-qr.js`) |
| Se actualiza con | `descargas/avba-control-accesos.apk` y `.json` | `descargas/avba-control-accesos-cdu.apk` y `.json` |
| Se anuncia con | `appMinima` | `appMinimaCdu` |

Lo propio de la de CDU: `android/app/src/cdu/res` (nombre e icono) y, al sincronizar,
`scripts/app-cdu.mjs` arma `android/app/src/cdu/assets` (su `capacitor.config.json`, que abre CDU y le agrega
`AVBAPlanta/cdu` al agente del navegador para que las páginas sepan que están en ella, y sus páginas sin
conexión) a partir de lo que `cap sync` dejó para la de ATC; no se sube al repositorio. Las dos se firman
con la misma llave.

## Compilar en una computadora

```bash
cd mobile/caseta
npm install
npm run sync          # páginas locales (sin conexión), sincroniza Android y arma lo de la app de CDU
npm run open          # abre Android Studio (en «Build Variants» se elige atcDebug o cduDebug)
```

Sin Android Studio: `cd android && ./gradlew assembleAtcDebug` (la de ATC) o `./gradlew assembleCduDebug`
(la de CDU); las pruebas del lector, `./gradlew testAtcDebugUnitTest`.

## Actualizar la app

Las pantallas no van dentro de la app (se abren del sitio), así que casi todos los
cambios llegan solos. Sólo hay versión nueva cuando cambia algo de esta carpeta (el
lector). Android no deja instalar nada sin que una persona lo acepte (eso sólo lo
hace Google Play o un administrador de dispositivos), así que la app **avisa** y se
actualiza **con un botón**:

1. Cada compilación publica en el sitio la APK y, junto a ella,
   `descargas/avba-control-accesos.json` (versión, tamaño, suma y huella de la firma).
   **Cada app por separado** (`.github/workflows/app-caseta.yml`): se compila la que diga el
   mensaje del commit (`[app: cdu]`, `[app: atc]` o `[app: ambas]`) o, si no dice, por lo que
   cambió (sólo `android/app/src/cdu` o `scripts/app-cdu.mjs`: la de CDU; sólo
   `android/app/src/atc`: la de ATC; lo demás es de las dos). La de CDU publica
   `avba-control-accesos-cdu.apk` y su `.json`.
2. **Probarla en un teléfono:** abajo de cualquier pantalla de la app dice «App
   versión N · Buscar actualización». Ese botón ofrece la última publicada.
3. **Anunciarla:** subir `appMinima` (la de ATC) o `appMinimaCdu` (la de CDU) en
   `api/accesos-tarjeta.json` a esa versión: anunciar una no toca a la otra.
   Sólo entonces le sale a todo el personal la franja amarilla «Hay una versión
   nueva de la app · Actualizar ahora» (`js/app-actualizar.js`).

«Actualizar ahora» llama a `LectorTarjeta.actualizar()` (`Actualizador.java`): baja
la APK de una dirección fija, comprueba que sea esta app, una versión mayor, la
misma firma y que coincida con lo publicado, y la entrega al instalador de Android,
que **siempre pide confirmar** (a propósito no se usa la instalación sin
confirmación de Android 12+). La primera vez Android pide el permiso «Permitir de
esta fuente» (en Android 11 cierra la app al darlo: se abre otra vez y sigue sola).
Al instalarse, la app se cierra y hay que abrirla; lo guardado en el teléfono se
conserva. La app anterior a esta función (sin `actualiza`) baja la APK con el
navegador, una sola vez.

Lo que sólo se puede probar en un teléfono: la ventana de confirmación, el permiso
de instalar, Play Protect y los bloqueos de cada marca (Samsung, Xiaomi…).

## Firma (lo más delicado)

Todas las versiones se firman con **la misma llave**. Android sólo instala una
versión encima de otra si traen la misma firma: si la llave cambiara, habría que
desinstalar la app en cada teléfono y se perdería lo que tuviera guardado sin
enviar (registros y fotos). Por eso:

- La **huella** de la llave está fijada en `.github/workflows/app-caseta.yml`
  (`AVBA_HUELLA_FIRMA`; es pública, viene en cada APK).
- La llave **nunca va al repositorio** (`*.jks` está en `.gitignore`). Llega de la
  caché de GitHub (un atajo: GitHub la borra a los 7 días sin usarla) y su copia
  duradera está **cifrada en el servidor, fuera de `public_html`**
  (`~/avba-privado/control-accesos-firma/firma-v1.*.enc`).
- `scripts/llave-firma.sh` corre en cada compilación: comprueba que la llave sea la
  de la huella, guarda la copia si falta, la recupera del servidor si la caché ya no
  la tiene y **nunca crea una llave nueva**: si no consigue la de siempre, la
  compilación se detiene con un mensaje claro. Otro paso comprueba la firma de la
  APK ya compilada antes de publicarla. Prueba (servidor simulado, llaves de
  prueba): `bash mobile/caseta/scripts/probar-llave-firma.sh`.
- La copia se cifra con el secreto `AVBA_FIRMA_FRASE` si existe (recomendado: una
  frase larga que sólo conozca el dueño; GitHub → Settings → Secrets and variables →
  Actions) y, si no, con la contraseña SSH. Si se cambia la contraseña SSH y no hay
  frase propia, la siguiente compilación guarda otra copia mientras la caché siga
  viva. Abrir una copia a mano:
  `openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -a -in firma-v1.….enc -out firma.jks`
  (pide la frase; la contraseña del almacén y de la llave es `android`, alias
  `androiddebugkey`).
- No renombrar `app-caseta.yml`: el número de versión sale de sus corridas (de todos
  modos, nunca se publica una versión que no sea mayor que la del sitio).

Para publicarla en Google Play se necesita una llave propia en los secretos del
repositorio (`AVBA_KEYSTORE_*`, ver `app/build.gradle`).
