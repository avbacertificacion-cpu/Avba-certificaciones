# Planta ATC · Control de Accesos

Proyecto completo e independiente: **lo que se cambia en esta carpeta sólo cambia ATC**. Las reglas de trabajo, la privacidad, cómo se publica
y lo único que une a las plantas (las cuentas de quien ve varias) están en [`../../CLAUDE.md`](../../CLAUDE.md).

- **Dirección:** https://gestion.avba.com.mx/controlaccesos/ (en el hosting, `public_html/controlaccesos`). Es la primera planta: su clave en el
  código es `''` (o `atc`) y no tiene archivo propio en `api/plantas/`: sus reglas son las de `api/accesos-tarjeta.json`.
- **App:** «AVBA Control de Accesos» (`mx.com.avba.controlaccesos`), que lee el **texto impreso** de la credencial del cliente. En su carpeta
  del hosting (`descargas/`) viven las APK de TODAS las plantas: no se borran ni se mueven.
- **Aquí también vive `demo/`** (la maqueta y la demostración de revisión documental): páginas públicas, con datos inventados.

## Qué la distingue

- La credencial es la del cliente (ID de 5 números en el recuadro azul): el ID lo pone el cliente, nunca el sistema (cuidados 3 y 13).
- **La fecha límite del IMSS** (columna P del Excel) es la fecha límite para entrar. **EN PAUSA desde el 23/12/2026**, hasta que el usuario
  indique reactivarla (cuidado 54: cómo se enciende).
- **Descansos programados** por el cliente (cuidado 39).
- Una cuenta del cliente o de permisos de dispositivos puede **subir el Excel de la base** si se le marca la casilla (cuidado 55).
- Un permiso se le puede dar a un **ID que no está en la base** (cuidado 8).
- La asistencia de AVBA sale de la credencial del cliente ligada a cada colaborador (cuidado 15); aquí no hay turno de día y de noche.
- Colores de la caseta: entrada en verde, salida en **rojo**; el rojo de «ACCESO NEGADO» es del descanso programado (y del IMSS
  vencido, cuando se reactive).

**No la tiene** (el código venía de cuando las plantas compartían todo; está apagado por su regla y se puede quitar el día que estorbe): el lector
de QR, la ficha y la fotografía de cada persona, los vetos, la base local y la consulta en línea, la ruta crítica (IMSS y SUA), el supervisor, el
auxiliar, los carnets, el QR propio de AVBA y su registro por enlace, la vista previa de los perfiles, el control documental y la entrada con la INE.
Archivos: `api/VistaPrevia.php`, `perfiles.html`, `js/vista-previa.js`, `api/EnlaceSupervisor.php`, `api/IncidenciasSupervisor.php`, `js/base-local.js`, `api/Personas.php`, `api/HistorialCeldas.php`, `api/sembrar_historial.php`, `api/SharePoint.php`, `supervisor.html`, `api/Documental.php`, `api/Gemini.php`, `gemini.html`, `documental.html`, `proveedor.html`, `js/documental.js`, `css/documental.css`, `registro.html`, `api/RegistroAvba.php`, `js/lector-qr.js`, `js/qr/`, `js/documento/`, `api/DocumentoOficial.php`, `qr.html`, `carnet-avba.html`, `carnets.html`, `js/buscar-carnet.js`, `css/buscar-carnet.css`, `api/CarnetsPdf.php`, `api/lib/fuentes/`.

## Cómo leer estos documentos

El detalle de cada tema está en `docs/`: léelo antes de cambiar algo. Se escribieron cuando las tres plantas compartían el código: donde dicen
«sólo en CDU» o «sólo en TMZ», aquí NO pasa; «en las dos plantas» incluye a ATC. Un cuidado que se mencione y no esté en esta lista es de otra planta
(`plantas/cdu/docs/cuidados`, `plantas/tmz/docs/cuidados`). Una prueba que se mencione y no esté en
`tests/referencia` es de otra planta o de la conexión (`conexion/pruebas`). Al cambiar algo, actualiza aquí su documento.

- [Los perfiles: qué ve y qué puede cada uno](docs/perfiles.md)
- [Cómo probar](docs/probar.md): `bash tests/referencia/correr.sh` desde esta carpeta.

### Cuidados (por qué las cosas son como son)

- [1](docs/cuidados/01-mismo-dominio.md) Mismo dominio que el Sistema de Gestión y entre plantas: todo lo del navegador lleva el prefijo de la planta (ca_, ca_cdu_…)
- [2](docs/cuidados/02-apps.md) Las apps de Android: una por planta, distintas de «AVBA Caseta»
- [3](docs/cuidados/03-credencial-atc.md) La credencial impresa de ATC (ID, nombre, rayas de la impresora) y cómo la lee la app
- [4](docs/cuidados/04-turnos.md) Turnos por cuenta: día 05:30–17:30, noche 17:30–05:30, y el reinicio de las 05:30
- [5](docs/cuidados/05-un-acceso.md) Un solo acceso, varios equipos a la vez; todos ven la lista de todos
- [6](docs/cuidados/06-incidencias.md) Botón INCIDENCIA: tipos, varias personas a la vez, turnos anteriores, quitarlas
- [7](docs/cuidados/07-fotos-credenciales.md) Las fotos de las credenciales se quedan SÓLO en los teléfonos
- [8](docs/cuidados/08-base-y-permisos.md) La base del personal en la caseta y los permisos (herramienta, celular, mochila, vigencia)
- [9](docs/cuidados/09-equipos-fijos.md) Lectura continua, equipos fijos y la tableta sola
- [10](docs/cuidados/10-aviso-16h.md) Aviso a las 16 h dentro de la planta
- [11](docs/cuidados/11-llave-de-subida.md) Lo guardado sin señal se sube esté quien esté en el teléfono (llave de subida)
- [12](docs/cuidados/12-todo-cuadra.md) Entradas − salidas = personal en planta: qué cuenta y qué no
- [13](docs/cuidados/13-lectura-validada.md) El ID se valida con el nombre leído; el nombre que se guarda es sólo el de la base
- [14](docs/cuidados/14-actualizar-app.md) La app avisa y se actualiza con un botón; la llave de firma
- [15](docs/cuidados/15-asistencia-automatica.md) Asistencia automática: lo que registra la caseta es la asistencia
- [16](docs/cuidados/16-observaciones.md) Observaciones: informativas y permanentes
- [17](docs/cuidados/17-credenciales-temporales.md) INGRESO TEMPORAL y SALIDA TEMPORAL
- [18](docs/cuidados/18-plantas-y-carnets.md) Plantas, QR, carnets de ingreso e IDs que pone el sistema; quién registra en CDU
- [19](docs/cuidados/19-copia-de-drive.md) Copia automática de la base desde Drive
- [33](docs/cuidados/33-varias-plantas.md) Una misma cuenta que ve varias plantas
- [35](docs/cuidados/35-plantilla-de-la-semana.md) La plantilla de la semana, local o foráneo, apoyo e Infonavit
- [36](docs/cuidados/36-pagos-de-nomina.md) Los pagos de nómina
- [39](docs/cuidados/39-descansos.md) Descansos programados
- [40](docs/cuidados/40-validar-persona.md) «VALIDAR PERSONA» sin registrar nada
- [43](docs/cuidados/43-correo.md) El envío por correo: carnets e incidencias
- [44](docs/cuidados/44-reporte-medico.md) El reporte del turno del servicio médico
- [45](docs/cuidados/45-demo-documental.md) La demo de revisión documental (pública, datos inventados)
- [47](docs/cuidados/47-permisos-de-dispositivos.md) El perfil «Permisos de dispositivos electrónicos»
- [49](docs/cuidados/49-inducciones.md) El perfil «Inducciones»
- [54](docs/cuidados/54-fecha-limite-imss.md) La fecha límite del IMSS es la fecha límite para entrar (**en pausa**)
- [55](docs/cuidados/55-subir-excel-por-cuenta.md) Una cuenta del cliente o de permisos de dispositivos que sube el Excel de la base

### Archivos

- `index.html` — La entrada: sin sesión, «Iniciar sesión»; con sesión, el menú de cada perfil · [detalle](docs/archivos/index.md)
- `plantas.php`, `plantas-escenas.php`, `js/plantas-mapa.js`, `css/plantas.css` — El menú de las plantas (el mapa y los paisajes): lo que abre la dirección corta (`.htaccess`); no es parte del programa de ATC · [detalle](docs/archivos/plantas.php.md)
- `login.html` — Inicio de sesión; la cuenta dice de qué planta es; crea la primera cuenta · [detalle](docs/archivos/login.md)
- `cuentas.html` — Cuentas (Administración): alta, perfil, plantas que puede ver, correos del cliente · [detalle](docs/archivos/cuentas.md)
- `descargar.php` — Fotos, PDF, Excel y comprobantes, sólo con sesión y con una lista blanca por perfil · [detalle](docs/archivos/descargar.php.md)
- `api/index.php` — El enrutador: qué acción existe y qué puede cada perfil · [detalle](docs/archivos/api-index.md)
- `api/Descansos.php` — Los descansos programados (servidor) · [detalle](docs/archivos/api-Descansos.md)
- La fecha límite del IMSS — Las piezas de la fecha límite del IMSS (columna P del Excel) en cada archivo · [detalle](docs/archivos/fecha-limite-imss.md)
- `api/CuentasCarga.php` — La casilla «Puede subir el Excel de la base» de una cuenta · [detalle](docs/archivos/api-CuentasCarga.md)
- `descansos.html` — Programar el día de descanso de cada ID · [detalle](docs/archivos/descansos.md)
- `api/Auth.php`, `api/helpers.php` — Cuentas, sesiones, límite de intentos, conexión a la base y utilidades · [detalle](docs/archivos/api-Auth-helpers.md)
- `api/CuentasPlantas.php`, `js/conexion.js` — Lo que une a las plantas: una misma cuenta que ve varias (iguales en todas) · [servidor](docs/archivos/api-CuentasPlantas.md), [inicio de sesión](docs/archivos/js-conexion.md)
- `js/destinos.js` — La pantalla de inicio de cada perfil · [detalle](docs/archivos/js-destinos.md)
- `cargar-base.html` — La página del que sube el Excel de la base (y del auxiliar) · [detalle](docs/archivos/cargar-base.md)
- `js/carga-base.js`, `css/carga-base.css` — «Cargar Excel» con su revisión, sustituir la base y SharePoint (la pantalla) · [detalle](docs/archivos/js-carga-base.md)
- `dispositivos.html` — La página del perfil «Permisos de dispositivos electrónicos» · [detalle](docs/archivos/dispositivos.md)
- `js/permisos-dispositivos.js`, `css/permisos-dispositivos.css` — La tarjeta de permisos de dispositivos, un solo código para dos páginas · [detalle](docs/archivos/js-permisos-dispositivos.md)
- `js/pendientes.js` — Sube lo que quedó guardado en el teléfono desde cualquier pantalla · [detalle](docs/archivos/js-pendientes.md)
- `js/ine.js` — Reconoce una INE para no registrarla como credencial de acceso · [detalle](docs/archivos/js-ine.md)
- `js/lectura.js` — La lectura validada en el teléfono (las mismas reglas del servidor) · [detalle](docs/archivos/js-lectura.md)
- `js/app-actualizar.js` — La app avisa de una versión nueva y se actualiza con un botón · [detalle](docs/archivos/js-app-actualizar.md)
- `accesos.html` — La caseta: registrar, lectura continua, buscar y validar, permisos, incidencias · [detalle](docs/archivos/accesos.md)
- `api/ControlAccesos.php` — Lo del servidor de la caseta: registros, turnos, en planta, copia de las tabletas, PDF · [detalle](docs/archivos/api-ControlAccesos.md)
- `api/Observaciones.php` — Las observaciones · [detalle](docs/archivos/api-Observaciones.md)
- `api/Temporales.php` — Las credenciales temporales · [detalle](docs/archivos/api-Temporales.md)
- `api/Requisitos.php` — Los requisitos de ingreso de cada persona (inducción, salud, cursos, IMSS) · [detalle](docs/archivos/api-Requisitos.md)
- `tablero.html` — El tablero del cliente, de la planta y del personal de AVBA · [detalle](docs/archivos/tablero.md)
- `api/Tablero.php` — Los cálculos del tablero, su Excel y sus PDF · [detalle](docs/archivos/api-Tablero.md)
- `api/lib/xlsx.php` — Escribe archivos de Excel sin librerías · [detalle](docs/archivos/api-lib-xlsx.md)
- `personal.html` — Personal y permisos: la base, los permisos, cargar Excel, copias · [detalle](docs/archivos/personal.md)
- `api/Personal.php` — La base del personal: cargar el Excel, permisos, carnets, QR · [detalle](docs/archivos/api-Personal.md)
- `api/Drive.php` — La copia automática de la base desde Drive · [detalle](docs/archivos/api-Drive.md)
- `medico.html` — El servicio médico: la toma de tensión arterial · [detalle](docs/archivos/medico.md)
- `api/Medico.php` — Las tomas de tensión arterial, su Excel y su PDF · [detalle](docs/archivos/api-Medico.md)
- `api/ReportesMedico.php` — El reporte del turno del servicio médico (servidor) · [detalle](docs/archivos/api-ReportesMedico.md)
- `reportes-medico.html` — Los reportes del servicio médico que ve la planta · [detalle](docs/archivos/reportes-medico.md)
- `js/reporte-medico.js` — La tarjeta «Reporte del turno» de medico.html · [detalle](docs/archivos/js-reporte-medico.md)
- `api/ReportesInduccion.php` — El reporte de las inducciones (servidor) · [detalle](docs/archivos/api-ReportesInduccion.md)
- `inducciones.html`, `js/reporte-induccion.js` — La pantalla del encargado de las inducciones · [detalle](docs/archivos/inducciones.md)
- `reportes-induccion.html` — Los reportes de inducción que ve la planta · [detalle](docs/archivos/reportes-induccion.md)
- `asistencia.html` — El control de asistencia AVBA: pase de lista, llegadas, semana, pagos, colaboradores · [detalle](docs/archivos/asistencia.md)
- `api/Asistencia.php` — La asistencia (servidor): automática, semana, plantilla, turnos, apoyo · [detalle](docs/archivos/api-Asistencia.md)
- `api/Pagos.php` — Los pagos de nómina: sueldos, comprobantes y datos de pago · [detalle](docs/archivos/api-Pagos.md)
- `api/medico.json` — Los límites de la tensión arterial, sin tocar código · [detalle](docs/archivos/api-medico.json.md)
- `omitidos.html` — Días omitidos (pruebas que no deben contar) · [detalle](docs/archivos/omitidos.md)
- `api/Omitidos.php` — Los periodos omitidos (servidor): no borran nada · [detalle](docs/archivos/api-Omitidos.md)
- `diagnostico.html` — El diagnóstico de la app y la medición del lector de QR · [detalle](docs/archivos/diagnostico.md)
- `api/Diagnostico.php` — Lo que anotan los equipos cuando algo falla; los errores del servidor · [detalle](docs/archivos/api-Diagnostico.md)
- `api/lib/xlsx_lector.php` — Lee Excel y CSV · [detalle](docs/archivos/api-lib-xlsx_lector.md)
- `api/accesos-tarjeta.json` — Las reglas que se ajustan sin tocar código · [detalle](docs/archivos/api-accesos-tarjeta.json.md)
- `api/lib/qrcode.php` — Dibuja códigos QR · [detalle](docs/archivos/api-lib-qrcode.md)
- `js/planta.js` — ¿De qué planta es esta página? Va primero en cada página · [detalle](docs/archivos/js-planta.md)
- `api/Planta.php` — La planta del lado del servidor: sus reglas · [detalle](docs/archivos/api-Planta.md)
- `instalar.php` — Instalar una planta nueva: su base de datos y su config.php · [detalle](docs/archivos/instalar.php.md)
- `api/Correo.php` — El envío por correo: carnets, incidencias, avisos e invitaciones · [detalle](docs/archivos/api-Correo.md)
- `js/correo.js` — «¿A quién?»: elegir los correos del cliente · [detalle](docs/archivos/js-correo.md)
- `demo/` — La maqueta para enseñar la plataforma (datos inventados) · [detalle](docs/archivos/demo.md)
- `demo/documental/` — La demostración de revisión documental (datos inventados) · [detalle](docs/archivos/demo-documental.md)
- `config/config.example.php` — La plantilla de la configuración (config.php vive sólo en el servidor) · [detalle](docs/archivos/config.example.php.md)
- `sql/esquema-inicial.sql` — Las tablas de la base · [detalle](docs/archivos/sql-esquema-inicial.md)
- `tests/referencia/` — Las pruebas · [detalle](docs/archivos/tests.md)
