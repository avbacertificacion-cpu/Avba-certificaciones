# `api/Correo.php`

El envío por correo: carnets, incidencias, avisos e invitaciones.

**El envío por correo** (cuidado 43; en todas las plantas; los carnets, sólo CDU). Pedido del usuario: «Vamos a implementar el envío de carnets por correo electrónico. Que el cliente nos proporcione un correo y nosotros enviemos lo que se generó. Vamos a utilizar el correo que ya está funcionando, el de certificaciones @avba.com.mx. Lo mismo para el perfil de guardia…».

**El correo de salida** (`config`): el del Sistema de Gestión, leído y nunca escrito —su `config/config.php` de la raíz del sitio (`dirname(__DIR__, 2)`, o `CORREO_CONFIG_PRINCIPAL`) leído SIN ejecutarlo (`Planta::definesDe`) y, con su base, la fila 1 de su tabla `avba_smtp_config` (host, port, encryption —«tls» es STARTTLS, lo demás SSL; sin cifrar, sólo con `MODO_PRUEBAS`—, username, password, from_email, firma_nombre; `filaPrincipal`, sólo SELECT) o, si no tiene, sus constantes `MAIL_*`—; las constantes `CORREO_*` del config.php de la planta mandan (las pruebas, u otro correo: `config/config.example.php`). La contraseña nunca sale del servidor (`CORREO_ESTADO`, ADMIN: de dónde sale, sin ella). Sale como «AVBA Control de Accesos» (`NOMBRE_DE`).

**Los correos del cliente** (tabla `correos_destinos`, cada planta la suya: nombre, correo, quién y cuándo, `vigente` 1 | NULL con `uk_vigente`; quitar = NULL con quién; nace completa): `CORREO_DESTINOS` (GET; ADMIN, PLANTA, la caseta y el auxiliar; `puede_otros` ADMIN y PLANTA; `creado`/`por` sólo a ADMIN), `CORREO_DESTINO_GUARDAR` y `CORREO_DESTINO_QUITAR` (ADMIN).

**A quién** (`para`): ids de la lista y, sólo ADMIN y PLANTA, `otros` escritos (cada uno revisado); a lo más `MAX_DESTINOS` 6.

**El tope**: `POR_HORA` 20 envíos por cuenta por hora (la caseta, `POR_HORA_CASETA` 8).

**La bitácora** (tabla `correos_envios`: cuándo, quién, perfil, tipo prueba | incidencias | carnets, a quién, asunto, adjunto, bytes, `items` —los ids de las incidencias o los carnets—, `resumen`, `resultado` enviado | error y el error del servidor de correo, 500; nace completa): cada intento; a la pantalla, sólo el primer renglón del error. `CORREOS_ENVIADOS` (ADMIN y PLANTA: los 50 últimos), `CORREO_PRUEBA` (ADMIN).

**Las incidencias** (`INC_CORREO` {ids, para, otros, nota}: la caseta, ADMIN y PLANTA —`mandaIncidencias`—; hasta `MAX_INCIDENCIAS` 300; el guardia, sólo las de las últimas `HORAS_GUARDIA` 48 h: `ControlAccesos::incidenciasPorIds($ids, $usr, $desde)`, sin los días omitidos): el correo trae la tabla (fecha y hora, tipo, ID, nombre y empresa de la base, qué pasó, quién la reportó) y el PDF `Incidencias_CDU_<fecha>.pdf` (`pdfIncidencias`: A4 horizontal, de la más antigua a la más reciente, con la evidencia del supervisor; las fotos de la caseta se quedan en su teléfono —cuidado 7—; se borra al mandarlo); asunto «Incidencias · Planta CDU · Turno de día del 15/12/2026 (3)» (`textoTurnos`). `INC_CORREO_ESTADO` {ids}: cuáles ya se mandaron (7 días), cuándo, quién y a quién.

**Los carnets** (sólo CDU; ADMIN, PLANTA y el auxiliar —`mandaCarnets`—; los mismos filtros de `CARNETS_INGRESO`, todos los lotes: `carnets`): `CARNETS_PDF` (`url` `descargar.php?tipo=carnets&f=…`, `carnets`, `hojas`, `paginas`, `bytes`; también en la vista previa) y `CARNETS_CORREO` (el PDF `Carnets_de_ingreso_CDU_<fecha>.pdf`, la lista de los primeros 80 y los pasos para imprimir: Carta, 100 %, doble cara por el borde largo, la raya de 5 cm; asunto «Carnets de ingreso · Planta CDU · 15/12/2026 (9)»). El cuerpo dice quién lo mandó, con qué perfil, desde qué planta y cuándo, con la firma del Sistema de Gestión (`cuerpo`). Con PHPMailer (`composer.json`; lo instala el despliegue en `vendor/`; en español, 25 s). Pruebas: `api_correo_test.mjs` (con `smtp_falso.mjs`, un servidor de correo de prueba), `correo_pantalla_test.js`.

**El aviso del control documental** (cuidado 51): `avisoDocumental` (a los correos de la empresa, al observar o rechazar un documento; queda en la bitácora con el tipo `documental`) y **la invitación** (`invitacionDocumental`: al correo que escribió quien invita, con el usuario y la contraseña que se le crearon; tipo `invitacion`, la bitácora no guarda la contraseña; `cuantos` da el tope por hora).

**En LAL** (cuidado 50), el pie de los correos y «QR de ingreso» dicen «Planta La Laguna» (`Planta::nombrePublico`).

**`SIN_CORREO`** (cuidado 63): con esa constante en `config.php` no se manda nada a nadie, aunque haya correo configurado. Sólo la tiene el área de pruebas.

**Los avisos del control documental llevan su tipo** (LAL, cuidados 70 y 72): `documental` (un documento que se regresó) y `vencimientos` (lo que está por vencer). A lo más 6 por hora y 20 al día por empresa; el último dice que hay más en su portal.
