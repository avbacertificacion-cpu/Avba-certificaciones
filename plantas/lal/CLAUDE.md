# Planta LAL (La Laguna, Gómez Palacio, Durango) · Control de Accesos

Proyecto completo e independiente: **lo que se cambia en esta carpeta sólo cambia LAL**. Las reglas de trabajo, la privacidad, cómo se publica
y lo único que une a las plantas (las cuentas de quien ve varias) están en [`../../CLAUDE.md`](../../CLAUDE.md).

- **Dirección:** https://gestion.avba.com.mx/controlaccesos-lal/ (en el hosting, `public_html/controlaccesos-lal`). Clave en el código: `lal`; en el
  navegador guarda con `ca_lal_`.
- **Cuándo no publicar:** nada delicado de 06:15 a 07:30 ni de 18:15 a 19:30, hora de México: es el cambio de turno de su caseta.
- **Sus reglas** están en `api/plantas/lal.json` (cada una explicada en su nota), encima de `api/accesos-tarjeta.json`.
- **App:** todavía no tiene la suya: se usa en el navegador de la tableta o con la app de ATC (la tableta queda de LAL al entrar con una cuenta de
  aquí). Si se le hace una propia: `../../docs/app-android.md`.

## Qué la distingue

- **Los documentos deciden quién entra** (cuidado 61; pedido del usuario, 28/12/2026: «ahí vamos a hacer las pruebas de lectura, de documentación. Vamos a
  mandar los links a los clientes, a los proveedores, para que suban su información, la analicemos y conectemos el servicio de entradas y salidas»): se invita a cada
  empresa por correo, registra a su gente y sube sus documentos, Gemini los lee, AVBA los aprueba y el QR de cada persona abre o no la caseta (cuidado 51).
  Es lo que la separa de TMZ, donde decide un SÍ o NO puesto a mano.
- **«Personal por empresa» es sólo para quien no sube documentos** (el personal de AVBA y el de la planta; cuidados 54 y 61): a quien ya
  está en el control documental no se le agrega ahí.
- **Las empresas leen «La Laguna», nunca «LAL»** (cuidado 50): lo que ven usa `Planta::nombrePublico()`.
- **Sus letras y números** (ninguna otra planta los usa: una credencial de otra planta aquí no se acepta): carnet «LAL-0001», IDs que pone el
  sistema desde el **20001** y credenciales temporales «VLAL-0100».
- Nació el 28/12/2026 copiada de **TMZ** (`tmz`, bb1aad1), con todo lo que TMZ tenía ese día: se entra sólo con el QR (53), la misma tableta registra la entrada y la
  salida (52), una sola cuenta de guardia con el corte a las 07:00 y a las 19:00 (4), el resultado verde, azul o rojo sin botones ni fotografías (59), los perfiles
  sencillos (55), Administración también registra (56) y la nómina con el mismo QR (60).

## Cómo leer estos documentos

El detalle de cada tema está en `docs/`: léelo antes de cambiar algo. Llegaron copiados de TMZ: **donde dicen TMZ es aquí**, con las letras y los
números de LAL (arriba), y `ca_tmz_` es `ca_lal_`; «la base por empresa decide quién entra» y «El Clérigo» son de allá: aquí manda el cuidado 61. Los cuidados
50 y del 61 en adelante son los propios de esta planta. Al cambiar algo, actualiza aquí su documento.

- [Los perfiles: qué ve y qué puede cada uno](docs/perfiles.md)
- [Cómo probar](docs/probar.md): `bash tests/referencia/correr.sh` desde esta carpeta.

### Cuidados (por qué las cosas son como son)

- [1](docs/cuidados/01-mismo-dominio.md) Mismo dominio que el Sistema de Gestión y entre plantas: todo lo del navegador lleva el prefijo de la planta (ca_, ca_cdu_…)
- [2](docs/cuidados/02-apps.md) Las apps de Android: una por planta, distintas de «AVBA Caseta»
- [4](docs/cuidados/04-turnos.md) Turnos: día 07:00–19:00 y noche 19:00–07:00 (se entra desde las 06:30 y las 18:30), una sola cuenta de guardia y el reinicio de las 06:30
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
- [20](docs/cuidados/20-ficha-de-la-persona.md) La fotografía, las incidencias y los vetos de cada persona
- [21](docs/cuidados/21-requisitos-de-ingreso.md) Inducción, salud y cursos DC-3; el supervisor y su enlace especial
- [22](docs/cuidados/22-base-local.md) La base local: se descarga al iniciar sesión
- [23](docs/cuidados/23-vista-previa.md) Administración ve el sistema como cada perfil, sólo para ver
- [24](docs/cuidados/24-incidencias-supervisor.md) Incidencias que levanta el supervisor
- [25](docs/cuidados/25-consulta-en-linea.md) Con internet, lo de cada persona se le pregunta al servidor
- [26](docs/cuidados/26-ruta-critica.md) Sin IMSS o SUA no entra
- [27](docs/cuidados/27-sharepoint.md) Actualizar la base desde el SharePoint del cliente (aquí, apagado: 61)
- [28](docs/cuidados/28-avba-en-verde.md) El personal de AVBA entra en verde aunque le falte algo
- [29](docs/cuidados/29-cargar-excel.md) «Cargar Excel» deja cada celda con lo último; quién ya no viene; reemplazar (aquí, cerrado: 61)
- [30](docs/cuidados/30-auxiliar.md) El perfil Auxiliar (aquí no existe)
- [31](docs/cuidados/31-qr-propio-avba.md) El QR propio del personal de AVBA
- [32](docs/cuidados/32-registro-por-enlace.md) El registro del personal de AVBA por enlace
- [33](docs/cuidados/33-varias-plantas.md) Una misma cuenta que ve varias plantas
- [34](docs/cuidados/34-condiciones-de-trabajo.md) «NO APTO PARA ALTURAS» y demás condiciones de la base
- [35](docs/cuidados/35-plantilla-de-la-semana.md) La plantilla de la semana, local o foráneo, apoyo e Infonavit
- [36](docs/cuidados/36-pagos-de-nomina.md) Los pagos de nómina
- [37](docs/cuidados/37-turno-dia-noche.md) El turno de día y de noche del personal de AVBA
- [38](docs/cuidados/38-carnet-avba.md) El carnet del personal de AVBA para enmicar
- [39](docs/cuidados/39-descansos.md) Descansos programados
- [40](docs/cuidados/40-validar-persona.md) «VALIDAR PERSONA» sin registrar nada
- [41](docs/cuidados/41-carnets-de-ingreso.md) Los carnets de ingreso desde la plataforma
- [42](docs/cuidados/42-sustituir-la-base.md) «Sustituir toda la base con un Excel» (aquí, cerrado: 61)
- [43](docs/cuidados/43-correo.md) El envío por correo: carnets e incidencias
- [44](docs/cuidados/44-reporte-medico.md) El reporte del turno del servicio médico
- [46](docs/cuidados/46-acceso-denegado.md) «ACCESO DENEGADO: <motivo>» en la base de ingreso
- [47](docs/cuidados/47-permisos-de-dispositivos.md) El perfil «Permisos de dispositivos electrónicos»
- [48](docs/cuidados/48-copia-atrasada.md) Una copia atrasada del Excel no regresa lo más nuevo
- [49](docs/cuidados/49-inducciones.md) El perfil «Inducciones»
- [50](docs/cuidados/50-planta-lal.md) La planta LAL (La Laguna): su nombre, sus números y su dirección
- [51](docs/cuidados/51-control-documental.md) El control documental de contratistas (Gemini, invitaciones, QR de cada persona)
- [52](docs/cuidados/52-entrada-y-salida-sola.md) La misma tableta registra la entrada y la salida
- [53](docs/cuidados/53-documento-oficial.md) Entrar con la INE, la licencia o el pasaporte (apagado: se entra sólo con el QR)
- [54](docs/cuidados/54-base-por-empresa.md) La base de personal por empresa: la plataforma y la hoja de Google, apto SÍ o NO, y los QR al correo de cada empresa
- [55](docs/cuidados/55-perfiles-sencillos.md) El administrador de la planta y el guardia, con lo indispensable
- [56](docs/cuidados/56-administracion-registra.md) Administración AVBA también registra entradas y salidas, como el guardia
- [57](docs/cuidados/57-caseta-autoriza.md) La caseta autoriza o niega la entrada de una persona
- [58](docs/cuidados/58-planta-que-es-caseta.md) El administrador de la planta que también es la caseta (la casilla de Cuentas)
- [59](docs/cuidados/59-resultado-sin-tocar.md) El resultado de cada lectura: verde o rojo, sin fotografías, sin botones y con la pausa del mismo QR
- [60](docs/cuidados/60-nomina-un-solo-qr.md) La nómina: el personal de AVBA con el mismo QR de «Personal por empresa»
- [61](docs/cuidados/61-los-documentos-deciden.md) **Los documentos deciden quién entra**: el camino de la invitación a la caseta
- [62](docs/cuidados/62-la-noche-de-la-laguna.md) El aspecto de noche con el paisaje: qué páginas, sus hojas de estilo y qué cuidar al cambiarlas
- [63](docs/cuidados/63-area-de-pruebas.md) **El área de pruebas** del cliente (`/pruebas`): otra instalación, con todo inventado; por qué no se mezcla y cómo se actualiza sola
- [64](docs/cuidados/64-la-lista-y-el-personal.md) **La lista de documentos del cliente** (8) y que cada persona venga en el SUA y en la carta responsiva de su empresa
- [65](docs/cuidados/65-subcontratadas.md) **Las empresas subcontratadas**: cada una con sus documentos y su gente en su propio SUA; a la gente de la subcontratada se le exige también lo de la que la contrató
- [66](docs/cuidados/66-aviso-de-privacidad.md) **El aviso de privacidad**: la empresa lo acepta la primera vez que entra; todo lo que dice tiene que ser verdad
- [67](docs/cuidados/67-documentos-medicos.md) **Los documentos médicos**: sólo los abre y los decide el servicio médico de Quantum (`MEDICOQUANTUM`); la lectura copia y las sugerencias salen de reglas nuestras
- [68](docs/cuidados/68-terminar-el-proyecto.md) **Al terminar el proyecto** de una empresa se eliminan sus documentos y quedan los registros; el registro en Excel
- [69](docs/cuidados/69-cuanto-cuesta-leer.md) **Cuánto cuesta leer los documentos**: el gasto en pesos, su límite al mes y las hojas iguales, que no se pagan dos veces
- [70](docs/cuidados/70-aviso-de-vencimientos.md) **El correo de lo que está por vencer**: uno al día por empresa, quién lo dispara y qué no se avisa
- [71](docs/cuidados/71-respaldo-diario.md) **El respaldo diario de la base** (el hosting sólo guarda una copia por semana) y cómo regresarla a un día
- [72](docs/cuidados/72-la-revision-de-punta-a-punta.md) **Lo que se cerró en la revisión de punta a punta**: las reglas que salieron de ahí; léelo antes de cambiar quién entra, cómo se decide o qué ve cada quien
- [73](docs/cuidados/73-gastar-menos-en-leer.md) **Gastar lo menos posible en leer**: la lista de un SUA en PDF con letras, gratis; lo demás el modelo económico, y el preciso sólo si no bastó. Léelo antes de tocar qué modelo lee qué
- [74](docs/cuidados/74-personal-extranjero.md) **El personal extranjero**: con una casilla se le pide pasaporte o visa y póliza de seguro en lugar de la INE y del SUA. Léelo antes de cambiar qué se le pide a cada persona o cómo se comparan los nombres

### Archivos

- `index.html` — La entrada: sin sesión, «Iniciar sesión»; con sesión, el menú de cada perfil · [detalle](docs/archivos/index.md)
- `login.html` — Inicio de sesión; la cuenta dice de qué planta es; crea la primera cuenta · [detalle](docs/archivos/login.md)
- `cuentas.html` — Cuentas (Administración): alta, perfil, plantas que puede ver, correos del cliente · [detalle](docs/archivos/cuentas.md)
- `descargar.php` — Fotos, PDF, Excel y comprobantes, sólo con sesión y con una lista blanca por perfil · [detalle](docs/archivos/descargar.php.md)
- `api/index.php` — El enrutador: qué acción existe y qué puede cada perfil · [detalle](docs/archivos/api-index.md)
- `api/Descansos.php` — Los descansos programados (servidor) · [detalle](docs/archivos/api-Descansos.md)
- `descansos.html` — Programar el día de descanso de cada ID · [detalle](docs/archivos/descansos.md)
- `api/VistaPrevia.php` — Administración ve el sistema como cada perfil (servidor) · [detalle](docs/archivos/api-VistaPrevia.md)
- `perfiles.html` — «Ver como otro perfil» · [detalle](docs/archivos/perfiles.html.md)
- `js/vista-previa.js` — La vista previa en las páginas: sólo ver, sin mezclar lo guardado · [detalle](docs/archivos/js-vista-previa.md)
- `api/EnlaceSupervisor.php` — El enlace especial de los supervisores, sin contraseña · [detalle](docs/archivos/api-EnlaceSupervisor.md)
- `api/IncidenciasSupervisor.php` — Las incidencias que levanta el supervisor · [detalle](docs/archivos/api-IncidenciasSupervisor.md)
- `api/Auth.php`, `api/helpers.php` — Cuentas, sesiones, límite de intentos, conexión a la base y utilidades · [detalle](docs/archivos/api-Auth-helpers.md)
- `api/CuentasCaseta.php` — La casilla «También es la caseta» del administrador de la planta · [detalle](docs/cuidados/58-planta-que-es-caseta.md)
- `api/CuentasPlantas.php`, `js/conexion.js` — Lo que une a las plantas: una misma cuenta que ve varias (iguales en todas) · [servidor](docs/archivos/api-CuentasPlantas.md), [inicio de sesión](docs/archivos/js-conexion.md)
- `js/destinos.js` — La pantalla de inicio de cada perfil · [detalle](docs/archivos/js-destinos.md)
- `cargar-base.html` — La página del que sube el Excel de la base (aquí nadie la usa: el servidor no lo acepta) · [detalle](docs/archivos/cargar-base.md)
- `js/carga-base.js`, `css/carga-base.css` — «Cargar Excel» con su revisión, sustituir la base y SharePoint (la pantalla) · [detalle](docs/archivos/js-carga-base.md)
- `dispositivos.html` — La página del perfil «Permisos de dispositivos electrónicos» · [detalle](docs/archivos/dispositivos.md)
- `js/permisos-dispositivos.js`, `css/permisos-dispositivos.css` — La tarjeta de permisos de dispositivos, un solo código para dos páginas · [detalle](docs/archivos/js-permisos-dispositivos.md)
- `js/llave-descarga.js` — La llave de una descarga: la dirección nunca lleva la sesión · [detalle](docs/archivos/descargar.php.md)
- `js/pendientes.js` — Sube lo que quedó guardado en el teléfono desde cualquier pantalla · [detalle](docs/archivos/js-pendientes.md)
- `js/base-local.js` — La base local del equipo: «Preparando este equipo» y las fotografías · [detalle](docs/archivos/js-base-local.md)
- `js/ine.js` — Reconoce una INE para no registrarla como credencial de acceso · [detalle](docs/archivos/js-ine.md)
- `js/lectura.js` — La lectura validada en el teléfono (las mismas reglas del servidor) · [detalle](docs/archivos/js-lectura.md)
- `js/app-actualizar.js` — La app avisa de una versión nueva y se actualiza con un botón · [detalle](docs/archivos/js-app-actualizar.md)
- `accesos.html` — La caseta: registrar, lectura continua, buscar y validar, permisos, incidencias · [detalle](docs/archivos/accesos.md)
- `api/ControlAccesos.php` — Lo del servidor de la caseta: registros, turnos, en planta, copia de las tabletas, PDF · [detalle](docs/archivos/api-ControlAccesos.md)
- `api/Observaciones.php` — Las observaciones · [detalle](docs/archivos/api-Observaciones.md)
- `api/Temporales.php` — Las credenciales temporales · [detalle](docs/archivos/api-Temporales.md)
- `api/Personas.php` — La ficha de cada persona: su fotografía, sus vetos y sus incidencias · [detalle](docs/archivos/api-Personas.md)
- `api/Requisitos.php` — Los requisitos de ingreso de cada persona (inducción, salud, cursos, IMSS) · [detalle](docs/archivos/api-Requisitos.md)
- `tablero.html` — El tablero del cliente, de la planta y del personal de AVBA · [detalle](docs/archivos/tablero.md)
- `api/Tablero.php` — Los cálculos del tablero, su Excel y sus PDF · [detalle](docs/archivos/api-Tablero.md)
- `api/lib/xlsx.php` — Escribe archivos de Excel sin librerías · [detalle](docs/archivos/api-lib-xlsx.md)
- `personal.html` — Personal y permisos: la base, los permisos, cargar Excel, copias · [detalle](docs/archivos/personal.md)
- `api/Personal.php` — La base del personal: cargar el Excel, permisos, carnets, QR · [detalle](docs/archivos/api-Personal.md)
- `api/HistorialCeldas.php`, `api/sembrar_historial.php` — El historial de cada celda: una copia atrasada no regresa lo nuevo · [detalle](docs/archivos/api-HistorialCeldas.md)
- `api/Drive.php` — La copia automática de la base desde Drive · [detalle](docs/archivos/api-Drive.md)
- `base-empresas.html` — Personal por empresa: agregar empresas y personas, quién puede entrar, la hoja de Google y mandar los QR · [detalle](docs/archivos/base-empresas.md)
- `api/BaseEmpresas.php` — La base por empresa (servidor): juntar la hoja con la plataforma, quién es quién y qué hace la caseta · [detalle](docs/archivos/api-BaseEmpresas.md)
- `api/SharePoint.php` — El enlace del archivo en el SharePoint del cliente · [detalle](docs/archivos/api-SharePoint.md)
- `medico.html` — El servicio médico: la toma de tensión arterial · [detalle](docs/archivos/medico.md)
- `supervisor.html` — El supervisor: los cursos DC-3 de quien escanea y levantar incidencias · [detalle](docs/archivos/supervisor.md)
- `api/Medico.php` — Las tomas de tensión arterial, su Excel y su PDF · [detalle](docs/archivos/api-Medico.md)
- `api/ReportesMedico.php` — El reporte del turno del servicio médico (servidor) · [detalle](docs/archivos/api-ReportesMedico.md)
- `reportes-medico.html` — Los reportes del servicio médico que ve la planta · [detalle](docs/archivos/reportes-medico.md)
- `js/reporte-medico.js` — La tarjeta «Reporte del turno» de medico.html · [detalle](docs/archivos/js-reporte-medico.md)
- `api/ReportesInduccion.php` — El reporte de las inducciones (servidor) · [detalle](docs/archivos/api-ReportesInduccion.md)
- `inducciones.html`, `js/reporte-induccion.js` — La pantalla del encargado de las inducciones · [detalle](docs/archivos/inducciones.md)
- `reportes-induccion.html` — Los reportes de inducción que ve la planta · [detalle](docs/archivos/reportes-induccion.md)
- `api/Documental.php` — El control documental de contratistas (servidor) · [detalle](docs/archivos/api-Documental.md)
- `api/ListaPersonal.php` — El personal que trae un documento de la empresa: quién viene y quién no · [detalle](docs/cuidados/64-la-lista-y-el-personal.md)
- `api/Extranjeros.php` — Quién es personal extranjero, a quién se le pide cada documento y lo que se lee de su pasaporte y su póliza · [detalle](docs/cuidados/74-personal-extranjero.md)
- `api/Subcontratos.php` — Qué empresa contrató a cuál (`doc_empresas.padre_id`) · [detalle](docs/cuidados/65-subcontratadas.md)
- `privacidad.html`, `js/aviso-privacidad.js`, `api/Privacidad.php` — El aviso de privacidad: su texto, su página y quién lo aceptó · [detalle](docs/cuidados/66-aviso-de-privacidad.md)
- `api/DocMedicos.php` — Qué documento es médico, lo que se copia de él y las sugerencias para el servicio médico de Quantum · [detalle](docs/cuidados/67-documentos-medicos.md)
- `api/FinProyecto.php` — Eliminar los documentos de una empresa que terminó o de una persona que lo pide · [detalle](docs/cuidados/68-terminar-el-proyecto.md)
- `api/Vencimientos.php` — El correo diario a cada empresa con lo que está por vencer · [detalle](docs/cuidados/70-aviso-de-vencimientos.md)
- `api/Gemini.php` — La conexión con Gemini, que lee los documentos · [detalle](docs/archivos/api-Gemini.md)
- `api/LectorPdf.php` — Las letras de un PDF y la lista del SUA que exporta el programa del IMSS, sin mandarlo a nadie · [detalle](docs/cuidados/73-gastar-menos-en-leer.md)
- `api/GastoLectura.php`, `api/precios-lectura.json` — Lo que se gasta en leer, en pesos, y las hojas que ya se leyeron · [detalle](docs/cuidados/69-cuanto-cuesta-leer.md)
- `gemini.html` — El apartado «Inteligencia artificial»: la clave, el modelo y qué hace · [detalle](docs/archivos/gemini.md)
- `documental.html` — El control documental de AVBA: por revisar, empresas, lista e invitaciones · [detalle](docs/archivos/documental.md)
- `proveedor.html` — El portal del proveedor · [detalle](docs/archivos/proveedor.md)
- `css/noche.css`, `css/documental-noche.css`, `assets/paisaje/` — El aspecto de noche: inicio de sesión, menú, tablero, portal y control documental · [detalle](docs/cuidados/62-la-noche-de-la-laguna.md)
- `js/documental.js`, `css/documental.css` — Los documentos de una empresa y de su personal (la pantalla) · [detalle](docs/archivos/js-documental.md)
- `area.html`, `area.php`, `api/AreaPruebas.php`, `api/AreaEjemplos.php`, `js/area-pruebas.js` — El área de pruebas del cliente (en la planta de verdad no hacen nada) · [detalle](docs/cuidados/63-area-de-pruebas.md)
- `prueba.html`, `api/AreaAccesos.php` — «Acceso a la prueba»: Administración escribe un correo y le manda el usuario y la contraseña del área de pruebas · [detalle](docs/cuidados/63-area-de-pruebas.md)
- `asistencia.html` — El control de asistencia AVBA: pase de lista, llegadas, semana, pagos, colaboradores · [detalle](docs/archivos/asistencia.md)
- `api/Asistencia.php` — La asistencia (servidor): automática, semana, plantilla, turnos, apoyo · [detalle](docs/archivos/api-Asistencia.md)
- `api/Pagos.php` — Los pagos de nómina: sueldos, comprobantes y datos de pago · [detalle](docs/archivos/api-Pagos.md)
- `registro.html` — El registro del personal de AVBA por enlace · [detalle](docs/archivos/registro.md)
- `api/RegistroAvba.php` — El registro por enlace (servidor) · [detalle](docs/archivos/api-RegistroAvba.md)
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
- `api/plantas/lal.json` — Las reglas de esta planta · [detalle](docs/archivos/api-plantas-lal.json.md)
- `sw-caseta.js` — La caseta abre sin internet: la copia de su página, cuándo se usa y cómo quitarla · [detalle](docs/archivos/sw-caseta.md)
- `js/lector-qr.js`, `js/qr/` — El lector de QR con la cámara del equipo · [detalle](docs/archivos/js-lector-qr.md)
- `js/documento/` — El lector de la INE, la licencia y el pasaporte · [detalle](docs/archivos/js-documento.md)
- `api/DocumentoOficial.php` — Entrar con un documento oficial (servidor) · [detalle](docs/archivos/api-DocumentoOficial.md)
- `instalar.php` — Instalar una planta nueva: su base de datos y su config.php · [detalle](docs/archivos/instalar.php.md)
- `qr.html` — Imprimir etiquetas QR · [detalle](docs/archivos/qr.md)
- `carnet-avba.html` — El carnet del personal de AVBA para enmicar · [detalle](docs/archivos/carnet-avba.md)
- `carnets.html` — Los carnets de ingreso para enmicar · [detalle](docs/archivos/carnets.md)
- `js/buscar-carnet.js`, `css/buscar-carnet.css` — «Buscar por nombre» en la impresión de carnets y QR · [detalle](docs/archivos/js-buscar-carnet.md)
- `api/Correo.php` — El envío por correo: carnets, incidencias, avisos e invitaciones · [detalle](docs/archivos/api-Correo.md)
- `api/CarnetsPdf.php`, `api/lib/fuentes/` — Los carnets de ingreso en PDF, armados en el servidor · [detalle](docs/archivos/api-CarnetsPdf.md)
- `js/correo.js` — «¿A quién?»: elegir los correos del cliente · [detalle](docs/archivos/js-correo.md)
- `config/config.example.php` — La plantilla de la configuración (config.php vive sólo en el servidor) · [detalle](docs/archivos/config.example.php.md)
- `api/respaldo.sh` — El respaldo diario de la base, que corre el hosting · [detalle](docs/cuidados/71-respaldo-diario.md)
- `sql/esquema-inicial.sql` — Las tablas de la base · [detalle](docs/archivos/sql-esquema-inicial.md)
- `tests/referencia/` — Las pruebas · [detalle](docs/archivos/tests.md)
