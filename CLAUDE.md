# AVBA · Control de Accesos — un proyecto por planta

Plataforma de AVBA para el control de accesos de planta. **Cada planta es un proyecto completo e independiente**: su carpeta en `plantas/`, su
dirección, su base de datos, sus cuentas, sus reglas, sus pruebas y sus documentos. Lo que se cambia en una no cambia a las otras.

| Planta | Su proyecto | Dirección | Cómo se entra |
|---|---|---|---|
| **ATC** | [`plantas/atc`](plantas/atc/CLAUDE.md) | gestion.avba.com.mx/controlaccesos/ | la credencial del cliente (la app lee su ID) |
| **CDU** | [`plantas/cdu`](plantas/cdu/CLAUDE.md) | gestion.avba.com.mx/controlaccesos-cdu/ | carnet con QR «AVBA-0001» |
| **TMZ** (Quantum Tamazunchale) | [`plantas/tmz`](plantas/tmz/CLAUDE.md) | gestion.avba.com.mx/controlaccesos-tmz/ | el QR de cada persona (su ID, desde el 30001, o el carnet «TMZ-0001») |
| **LAL** (La Laguna, Gómez Palacio) | [`plantas/lal`](plantas/lal/CLAUDE.md) | gestion.avba.com.mx/controlaccesos-lal/ | el QR de cada persona («LAL-0001»): entra quien tiene sus documentos aprobados |

**gestion.avba.com.mx/controlaccesos** abre el menú de las plantas ([`plantas.php`](plantas/atc/docs/archivos/plantas.php.md), en la carpeta de ATC): las 12 del cliente; las que
aún no se instalan abren sólo un inicio de sesión. La entrada de ATC es `controlaccesos/index.html`. **TMZ es la que el cliente llama CLR, El Clérigo** (TMH, Tamazunchale I, es otra).
**gestion.avba.com.mx/pruebas** es el área de pruebas de La Laguna, con todo inventado: otra instalación, que se copia sola de `plantas/lal` ([detalle](plantas/lal/docs/cuidados/63-area-de-pruebas.md)).

## Antes de tocar algo

1. **¿De qué planta es el pedido?** Si el usuario no lo dice y no es evidente, **pregúntale**. Un cambio pedido para una planta se hace SÓLO en
   su carpeta (el dueño: «te pedí que el cambio solo aplicara para ATC»). Nunca buscar y reemplazar desde la raíz.
2. **Lee el `CLAUDE.md` de esa planta** (qué la distingue y el índice de sus cuidados) y el cuidado o el archivo que vayas a cambiar (`docs/`).
3. Al explicarle al usuario lo que quedó, di **en qué planta** aplica y que las otras siguen igual.
4. **El título del commit nombra la planta**: «ATC: …», «CDU: …», «TMZ: …» o «TODAS: …». Sin eso no se publica (el candado, abajo).

**Un pedido «para todas»** se hace y se prueba en una, se lleva a las otras con `node herramientas/llevar.mjs atc cdu,tmz` y se corren las
pruebas de cada una: es el triple de pruebas y, si esa parte ya es distinta en otra planta, hay que decidirla a mano. Díselo al usuario.

**Un error o un hueco de seguridad** casi siempre está en todas las copias. Al arreglarlo en una: `node herramientas/llevar.mjs --revisar <commit>`
dice cuáles lo tienen todavía. Se lleva el mismo día a todas (un arreglo no es una función nueva) y se le avisa al usuario.

## Reglas de trabajo

- **Todo en español**: lo que se le dice al usuario, los textos de las pantallas y los mensajes de commit. Al usuario, explicaciones claras y
  concretas, sin jerga: es nuevo en programación.
- **Sólo la rama `claude/control-accesos`.** No hacer push a ninguna otra: `claude/continue-avba-project-bU5LX` publica el Sistema de Gestión en
  producción y `main` es la rama por omisión. Leer de ellas sí se puede (`git show origin/<rama>:ruta`).
- No crear pull requests salvo que el usuario lo pida. No poner nombres de modelos de IA en commits ni en archivos.
- El **Sistema de Gestión** (certificaciones, la raíz de gestion.avba.com.mx) es otro sistema: no se toca.
- Probar antes de publicar y decirle al usuario qué se probó y qué no (la cámara real, la impresora o un iPhone no se pueden probar aquí).

## Privacidad (el repositorio es PÚBLICO)

- **Nunca** subir datos reales de personas: nombres, IDs de credencial, NSS, fotos, firmas, teléfonos, correos, usuarios de sus cuentas. En pruebas
  y ejemplos, siempre inventados (p. ej. «RAMIRO ESTEBAN VILLARREAL DUARTE», ID «00287», NSS «12345678901»).
- **Nunca** subir contraseñas, `config/config.php`, llaves de firma (`*.jks`) ni tokens.
- Si el usuario comparte una foto o un dato real para ajustar algo, usarlo sólo para entender el formato. Antes de cada commit, revisar el diff
  buscando datos reales.

## Cómo se publica

Cada push a la rama publica **sólo la planta que cambió**, en su carpeta del hosting ([detalle](docs/publicar.md)). El candado: si un commit tocó
una planta sin nombrarla en su título, esa planta no se publica y el flujo lo dice en rojo. `[publicar: tmz]` en el mensaje publica sólo ésa.
Los cambios delicados (inicio de sesión, la API, lo que une a las plantas) salen de una en una —TMZ, CDU y al final ATC— y nunca en el cambio de
turno, hora de México: ATC y CDU, 05:00–06:30 y 17:00–18:30; TMZ y LAL, 06:15–07:30 y 18:15–19:30.

## Lo único que une a las plantas

Las cuentas de quien ve varias (Administración AVBA, el cliente, el administrador de la planta y el personal de AVBA): entran con **un solo usuario y
contraseña** y pasan de una planta a otra. Se les marca en Cuentas, «Plantas que puede ver»; la de Administración que ve todas vive en ATC. Cada planta
conserva su base; sólo se consultan las cuentas. **Antes de tocar el inicio de sesión, las cuentas o `js/planta.js`**, lee
[`conexion/LEEME.md`](conexion/LEEME.md): el contrato, las reglas de seguridad y los tres archivos que son iguales en todas.

También comparten, sin ser parte de ningún proyecto: el dominio (el navegador les da el mismo almacén: cada una guarda con su prefijo), la carpeta
`controlaccesos/descargas/` con las APK de todas y el correo del Sistema de Gestión (sólo lectura).

## Herramientas (desde la raíz)

| | |
|---|---|
| `bash herramientas/probar.sh cdu [prueba …]` | las pruebas de una planta, varias a la vez (`conexion`: las de lo que las une; `todas`) |
| `node herramientas/comparar.mjs` | en qué se distinguen hoy las plantas (archivos y reglas); `… cdu tmz medico.html`, el detalle |
| `node herramientas/llevar.mjs atc cdu [commit]` | llevar un cambio de una planta a otra; `--revisar <commit>`, quién no lo tiene |
| `node herramientas/conexion.mjs [atc]` | ¿los archivos que unen a las plantas son iguales en todas? (o copiarlos desde una) |
| `node herramientas/planta-nueva.mjs qro` | **una planta nueva**: copia el proyecto de la que más se le parezca, con su nombre, sus letras y sus números ([pasos](docs/planta-nueva.md)) |
| `node herramientas/revisar.mjs todas` | lo que se revisa antes de publicar (sintaxis, reglas, identidad, la conexión) |

- **App Android** (una por planta, el mismo código): `mobile/caseta/`, [detalle](docs/app-android.md). Casi todos los cambios llegan solos con la
  página; sólo se compila si cambia el lector nativo. `assets/logos/avba.png` de la raíz es de la app: no moverlo.
- **El plan por fases** del principio: [`docs/PLAN.md`](docs/PLAN.md).

## Por qué copias por carpeta

Con el código compartido, 76 de los últimos 135 cambios fueron de una sola planta y los otros dos proyectos los cargaban apagados; un cambio
publicaba las tres. Un núcleo común con capas acabaría igual: esos cambios caen en los mismos cinco archivos grandes. Repositorios separados
obligarían a un chat por planta y a repetir los accesos. El costo de las copias es que un cambio para todas se hace en cada una: por eso
`llevar.mjs`, `comparar.mjs` y la regla de los errores. Hasta el 22/12/2026 todo vivía en la raíz (`git log 5dcf7af -- accesos.html`: la historia
de antes).
