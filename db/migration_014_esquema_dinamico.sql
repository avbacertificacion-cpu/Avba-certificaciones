-- ══════════════════════════════════════════════════════════════
--  migration_014_esquema_dinamico.sql — Esquema que el código crea solo
-- ══════════════════════════════════════════════════════════════
--
-- Por qué existe este archivo: buena parte del esquema no está en db/*.sql
-- porque cada módulo de api/ lo crea "en caliente" (CREATE TABLE / ALTER
-- TABLE ... IF NOT EXISTS en su constructor o justo antes de usarlo). Eso
-- funciona, pero deja el esquema real sin documentar y hace que la primera
-- petición después de un despliegue sea la que pague los ALTER (y los
-- candados de metadatos) con usuarios conectados.
--
-- Aquí queda escrito, con las mismas definiciones que usa el código, lo que
-- la estructura de producción (respaldo sin datos de dic. 2026, MariaDB 12.3) todavía NO
-- tiene y el código actual va a crear. Lo demás que el código crea solo
-- (accesorios_*, arneses_*, examenes*, accesos_*, cliente_envios, tablas
-- *_seed, avba_migraciones, etc.) ya existe en producción.
--
-- Cómo usarlo: es opcional. Lo normal es correr, después de subir los
-- archivos, el script tools/aplicar_esquema.php del repositorio, que además
-- corre las migraciones de datos de una sola vez y avisa de las cuentas con
-- la lista de empresas cortada. tools/ no se sube al sitio: se copia a una
-- carpeta privada del servidor y se corre desde la raíz del sitio:
--     cd ~/domains/<sitio>/public_html && php ~/avba-privado/aplicar_esquema.php
-- (instrucciones completas en su encabezado). Este archivo sirve para revisar
-- qué cambia o para aplicarlo a mano en una ventana tranquila:
--     mysql --default-character-set=utf8mb4 BASE < db/migration_014_esquema_dinamico.sql
-- Todas las sentencias son idempotentes: se puede correr más de una vez.
-- Espera a lo más 5 s por el candado de cada tabla (ver abajo): si se detiene
-- con «Lock wait timeout», la tabla estaba en uso; no cambió nada en esa
-- sentencia y basta con volver a correrlo.
--
-- Notas:
--  * Las tablas nuevas usan DEFAULT CHARSET=utf8mb4 sin COLLATE, igual que el
--    código, para que quede la misma intercalación que tendría si la creara
--    la aplicación (en MariaDB 12 es la predeterminada del servidor).
--  * SÓLO para una base con la estructura de producción de dic. 2026. Los
--    MODIFY fijan un ancho exacto sin revisar el actual: contra esa estructura
--    sólo ensanchan columnas o agregan un valor al final de un ENUM y ningún
--    dato se pierde, pero si en otra base alguna columna ya fuera más ancha
--    (p. ej. usuarios.id_cliente TEXT puesto a mano), con el sql_mode no
--    estricto del servidor el MODIFY la angostaría y recortaría los datos
--    con sólo un aviso. Para cualquier otra base use tools/aplicar_esquema.php,
--    que revisa el ancho antes de ensanchar.
--  * Los de accesorios_izaje.orden (TINYINT→INT) y usuarios.id_cliente
--    (VARCHAR(10)→VARCHAR(255)) reconstruyen la tabla: son chicas, pero
--    conviene correrlo fuera de horas.
--  * tipo_doc de participantes_documentos: las filas viejas de credenciales
--    con tipo_doc '' (el ENUM no tenía CREDENCIAL) siguen igual después del
--    MODIFY; las corrige Personal.php (ensureTipoDocCredencial), que corre
--    tools/aplicar_esquema.php o la primera petición que lo use.
-- ══════════════════════════════════════════════════════════════

-- Un ALTER necesita el candado de metadatos de su tabla y, mientras lo espera
-- (86400 s por omisión), todas las consultas que llegan después a esa tabla se
-- forman detrás de él: el sistema se queda colgado. Con 5 s se rinde y ya.
SET SESSION lock_wait_timeout = 5;
SET SESSION innodb_lock_wait_timeout = 5;

-- ── Tablas nuevas ─────────────────────────────────────────────

-- Números de control apartados mientras se guarda un registro, para que dos
-- capturas al mismo tiempo no reciban el mismo (api/helpers.php apartarNumero).
CREATE TABLE IF NOT EXISTS numeros_apartados (
  serie  VARCHAR(20) NOT NULL,
  valor  VARCHAR(30) NOT NULL,
  expira DATETIME    NOT NULL,
  dueno  CHAR(16)    NOT NULL DEFAULT '',
  PRIMARY KEY (serie, valor),
  KEY idx_expira (expira)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
-- La primera versión de la tabla no traía el dueño.
ALTER TABLE numeros_apartados ADD COLUMN IF NOT EXISTS dueno CHAR(16) NOT NULL DEFAULT '';

-- Límite de consultas por IP y minuto del validador público de QR
-- (api/ValidarQR.php).
CREATE TABLE IF NOT EXISTS validar_qr_consultas (
  ip      VARCHAR(64)  NOT NULL,
  minuto  INT UNSIGNED NOT NULL,
  conteo  INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (ip, minuto),
  KEY idx_minuto (minuto)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Consecutivo de folios por cliente y prefijo (SM, SE, SC...): un folio
-- borrado ya no se repite (api/ClienteMantenimiento.php, api/SolicitudesCert.php).
CREATE TABLE IF NOT EXISTS cliente_folio_consecutivo (
  id_cliente VARCHAR(20) NOT NULL,
  prefijo    VARCHAR(10) NOT NULL,
  ultimo     INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (id_cliente, prefijo)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Boletos de un solo uso para descargar documentos sin poner el token de
-- sesión en la URL (api/helpers.php asegurarTablaTicketsDescarga).
CREATE TABLE IF NOT EXISTS tickets_descarga (
  ticket     CHAR(64)     NOT NULL PRIMARY KEY,
  token      VARCHAR(100) NOT NULL,
  usuario_id INT          NULL,
  creado     DATETIME     NOT NULL,
  expira     DATETIME     NOT NULL,
  KEY idx_token (token),
  KEY idx_expira (expira)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Respuestas ya dadas a envíos de la bandeja de salida de la app: si el
-- teléfono reenvía con la misma llave, recibe la misma respuesta y no se
-- guarda dos veces (api/index.php atenderLlaveEnvio).
CREATE TABLE IF NOT EXISTS bandeja_llaves (
  llave     VARCHAR(64) NOT NULL PRIMARY KEY,
  usuario   VARCHAR(50) NOT NULL,
  accion    VARCHAR(60) NOT NULL,
  respuesta MEDIUMTEXT  NOT NULL,
  creado    DATETIME    NOT NULL,
  KEY idx_creado (creado)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- ── Columnas nuevas ───────────────────────────────────────────

-- equipos: llave del envío del inspector (evita duplicar una inspección que
-- el teléfono reenvía), parte fija del nombre de los PDF y prueba hidrostática
-- (api/Inspecciones.php asegurarEsquemaGuardado, api/Certificaciones.php,
-- api/Calidad.php).
ALTER TABLE equipos ADD COLUMN IF NOT EXISTS id_envio VARCHAR(64) NULL DEFAULT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_equipos_id_envio ON equipos (id_envio);
ALTER TABLE equipos ADD COLUMN IF NOT EXISTS doc_token VARCHAR(32) NULL;
ALTER TABLE equipos ADD COLUMN IF NOT EXISTS prueba_hidrostatica JSON NULL;

-- pnd_inspecciones: parte al azar y fija del nombre del reporte (api/Pnd.php).
ALTER TABLE pnd_inspecciones ADD COLUMN IF NOT EXISTS doc_token VARCHAR(32) NULL;

-- participantes_cursos: de dónde salió el registro (PARTICIPANTE, EXAMEN...)
-- y la credencial generada (api/Personal.php, api/Examenes.php).
ALTER TABLE participantes_cursos ADD COLUMN IF NOT EXISTS origen_registro VARCHAR(20) NULL;
ALTER TABLE participantes_cursos ADD COLUMN IF NOT EXISTS credencial_url VARCHAR(500) NULL;

-- sesion_acceso_participantes: token con el que se registró el participante
-- (api/Auth.php).
ALTER TABLE sesion_acceso_participantes ADD COLUMN IF NOT EXISTS token_registro CHAR(64) NULL;

-- retos_dispositivo: el reto biométrico ya pasó la contraseña (api/Dispositivos.php).
ALTER TABLE retos_dispositivo ADD COLUMN IF NOT EXISTS clave_ok TINYINT(1) NOT NULL DEFAULT 0;

-- examen_intentos: preguntas servidas, tiempo y reintentos de alta
-- (api/Examenes.php asegurarColumnasIntento).
ALTER TABLE examen_intentos ADD COLUMN IF NOT EXISTS preguntas_ids TEXT NULL;
ALTER TABLE examen_intentos ADD COLUMN IF NOT EXISTS fuera_tiempo TINYINT NOT NULL DEFAULT 0;
ALTER TABLE examen_intentos ADD COLUMN IF NOT EXISTS segundos INT NULL;
ALTER TABLE examen_intentos ADD COLUMN IF NOT EXISTS alta_reintento_at DATETIME NULL;

-- accesos_registros: hora que mandó el teléfono cuando no se usó tal cual
-- (api/ControlAccesos.php).
ALTER TABLE accesos_registros ADD COLUMN IF NOT EXISTS hora_equipo VARCHAR(19) NULL;

-- ocupaciones_especificas: de dónde salió la ocupación (api/SolicitudesCert.php).
ALTER TABLE ocupaciones_especificas ADD COLUMN IF NOT EXISTS origen VARCHAR(20) NULL;

-- servicios_pagos: día del mes al que se ancla el cobro (api/PagosServicios.php).
ALTER TABLE servicios_pagos ADD COLUMN IF NOT EXISTS dia_ancla TINYINT NULL;

-- ── Columnas ensanchadas ──────────────────────────────────────
-- Sólo crecen: repetirlas no cambia nada.

-- Varios correos separados por coma no cabían (api/Inspecciones.php ANCHOS_EQUIPO,
-- api/Envios.php LARGO_CORREO).
ALTER TABLE equipos MODIFY COLUMN IF EXISTS correo VARCHAR(500) NULL DEFAULT NULL;
ALTER TABLE equipos MODIFY COLUMN IF EXISTS capacidad VARCHAR(100) NULL DEFAULT NULL;
ALTER TABLE historico_envios MODIFY COLUMN IF EXISTS correo VARCHAR(500) NULL DEFAULT NULL;

-- Una cuenta de cliente con varias empresas guarda sus claves separadas por
-- coma; en 10 caracteres sólo cabe una (api/Auth.php asegurarAnchoIdCliente,
-- que lo hace solo al asignar la segunda empresa).
ALTER TABLE usuarios MODIFY COLUMN IF EXISTS id_cliente VARCHAR(255) NULL DEFAULT NULL;

-- no_conformidades.gravedad nació de 10 caracteres con DEFAULT 'mayor' y el
-- alta escribe 'no_conforme' (11): sin modo estricto se guardaba recortado a
-- 'no_conform' (api/NoConformidades.php asegurarGravedad, que hace lo mismo
-- al dar de alta un hallazgo). La corrección de los recortados no toca nada
-- en una segunda corrida.
ALTER TABLE no_conformidades MODIFY COLUMN IF EXISTS gravedad VARCHAR(20) NOT NULL DEFAULT 'no_conforme';
UPDATE no_conformidades SET gravedad = 'no_conforme' WHERE gravedad = 'no_conform';

-- La credencial también se guarda como documento del participante
-- (api/Personal.php ensureTipoDocCredencial). Se agrega al final del ENUM.
ALTER TABLE participantes_documentos
  MODIFY COLUMN IF EXISTS tipo_doc ENUM('DC3','DIPLOMA','CERTIFICADO','CREDENCIAL') NOT NULL;

-- Sesiones con más de 127 piezas (api/Accesorios.php ampliarOrden).
-- Reconstruye la tabla: correr fuera de horas.
ALTER TABLE accesorios_izaje MODIFY COLUMN IF EXISTS orden INT NOT NULL DEFAULT 1;
