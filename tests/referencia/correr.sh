#!/usr/bin/env bash
# ════════════════════════════════════════════════════════════════════
#  Corre todas las pruebas de Control de Accesos en LOCAL:
#    · MariaDB en 127.0.0.1 (base ca_prueba, usuario «prueba»; nunca la del servidor)
#    · servidor de PHP sólo en localhost:8794 sirviendo esta rama
#    · Playwright con el Chromium que ya trae el entorno
#
#  Uso (desde la raíz del repositorio):   bash tests/referencia/correr.sh [filtro]
#  Necesita poder entrar a MariaDB como root por el socket (sudo mysql) para
#  crear las bases de prueba. Si no existe config/config.php, crea uno de
#  prueba (no se sube: está en .gitignore).
# ════════════════════════════════════════════════════════════════════
set -u
cd "$(dirname "$0")/../.."
RAIZ=$(pwd)
T=tests/referencia
FILTRO=${1:-}
MYSQL_ROOT=${MYSQL_ROOT:-"mysql -uroot"}
PUERTO=8794

# ── Bases de prueba ──────────────────────────────────────────────────
$MYSQL_ROOT <<'SQL' || { echo "No se pudo entrar a MariaDB como root"; exit 1; }
CREATE USER IF NOT EXISTS 'prueba'@'127.0.0.1' IDENTIFIED BY 'prueba';
CREATE USER IF NOT EXISTS 'prueba'@'localhost' IDENTIFIED BY 'prueba';
CREATE USER IF NOT EXISTS 'limitado'@'127.0.0.1' IDENTIFIED BY 'limitado';
CREATE DATABASE IF NOT EXISTS ca_limitada CHARACTER SET utf8mb4;
GRANT ALL ON ca_prueba.* TO 'prueba'@'127.0.0.1';
GRANT ALL ON ca_prueba.* TO 'prueba'@'localhost';
GRANT ALL ON ca_limitada.* TO 'prueba'@'127.0.0.1';
-- Base «limitada»: el hosting no deja hacer ALTER (el módulo debe seguir con fotos)
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE ON ca_limitada.* TO 'limitado'@'127.0.0.1';
FLUSH PRIVILEGES;
SQL

base_nueva() {
  $MYSQL_ROOT -e "DROP DATABASE IF EXISTS ca_prueba; CREATE DATABASE ca_prueba CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
  mysql -uprueba -pprueba -h127.0.0.1 ca_prueba < sql/esquema-inicial.sql
  mysql -uprueba -pprueba -h127.0.0.1 ca_prueba < $T/sembrar-cuentas.sql
}

# ── config/config.php de prueba ──────────────────────────────────────
if [ ! -f config/config.php ]; then
  cat > config/config.php <<'PHP'
<?php
// Configuración LOCAL de prueba (creada por tests/referencia/correr.sh; no se sube)
define('DB_HOST', '127.0.0.1');
define('DB_NAME', 'ca_prueba');
define('DB_USER', 'prueba');
define('DB_PASS', 'prueba');
define('CLAVE_INSTALACION', 'clave-local-prueba');
define('TOKEN_TTL', 43200);
define('SITE_URL', 'http://localhost:8794');
define('UPLOAD_DIR', __DIR__ . '/../uploads/');
date_default_timezone_set('America/Mexico_City');
PHP
  echo "config/config.php de prueba creado"
fi
grep -q "'ca_prueba'" config/config.php || { echo "config/config.php no apunta a la base de prueba ca_prueba: no sigo."; exit 1; }
# Sólo en pruebas: se puede fijar la hora del servidor con el encabezado X-Prueba-Ahora (ControlAccesos::ahora)
grep -q "MODO_PRUEBAS" config/config.php || echo "define('MODO_PRUEBAS', true);" >> config/config.php

# ── mPDF (para los PDF) ──────────────────────────────────────────────
[ -f vendor/autoload.php ] || composer install --no-interaction --no-progress -q

# ── Servidor de PHP en localhost ─────────────────────────────────────
if ! curl -s -o /dev/null "http://localhost:$PUERTO/index.html"; then
  php -S localhost:$PUERTO -t "$RAIZ" > /tmp/ca-php-$PUERTO.log 2>&1 &
  SERVIDOR=$!
  trap 'kill $SERVIDOR 2>/dev/null' EXIT
  sleep 1
fi

FALLAS=0
correr() {   # base (nueva | sigue), nombre, comando
  [ -n "$FILTRO" ] && [[ "$2" != *"$FILTRO"* ]] && return
  [ "$1" = nueva ] && base_nueva
  echo; echo "━━━ $2"
  if eval "$3"; then echo "→ $2: bien"; else echo "→ $2: FALLÓ"; FALLAS=$((FALLAS + 1)); fi
}

correr nueva php/prueba          "php $T/php/prueba.php"
correr nueva php/en_planta       "php $T/php/en_planta.php"
correr nueva php/turnos          "php $T/php/turnos.php"
correr sigue php/nombre_pdf      "php $T/php/nombre_pdf.php"
correr sigue php/limitada        "php $T/php/limitada.php"
correr sigue php/jornadas        "php $T/php/asistencia_jornadas.php"
# Fechas de salud escritas mes/día (sólo CDU; ATC como siempre): api/Requisitos.php fechasMesDia
correr sigue php/fechas_mes_dia  "php $T/php/fechas_mes_dia.php cdu && php $T/php/fechas_mes_dia.php atc"
correr sigue php/fechas_mes_en_letra "php $T/php/fechas_mes_en_letra.php cdu && php $T/php/fechas_mes_en_letra.php atc"
correr sigue php/ruta_critica   "php $T/php/ruta_critica.php cdu && php $T/php/ruta_critica.php atc"
# (CDU) «ACCESO DENEGADO: <motivo>» de la base de ingreso (cuidado 46): cómo se lee la leyenda, el estado, el color y el resumen; ATC sin cambios
correr sigue php/acceso_denegado "php $T/php/acceso_denegado.php cdu && php $T/php/acceso_denegado.php atc"
correr sigue php/permisos_administracion "php $T/php/permisos_administracion.php cdu && php $T/php/permisos_administracion.php atc"
# Los acentos descompuestos (NFD) de una celda se juntan al leerla, con intl y sin ella (api/lib/xlsx_lector.php)
correr sigue php/nfc             "php $T/php/nfc.php"
# Ninguna consulta compara un valor enviado («?») con un texto fijo: en el servidor de producción falla («Illegal mix of
# collations», 15/12/2026 al sustituir la base) y en la base de las pruebas no, así que sólo esta revisión lo detecta
correr sigue php/sql_colaciones  "php $T/php/sql_colaciones.php"
# La lectura de la base de ingreso (CDU, base 3_32): cada fecha dudosa se decide una vez (contra el día en que se guardó el Excel) y
# la celda que no cambió la conserva; la inducción, los cursos, la calificación (CDU) y «CANCELADO». Después, las decisiones de unos
# renglones con tres días de la carga distintos (cada uno en su proceso: la hora de las pruebas se fija una vez): deben salir iguales
correr sigue php/requisitos_lectura "php $T/php/requisitos_lectura.php cdu && php $T/php/requisitos_lectura.php atc && \
  for p in cdu atc; do d1=\$(AHORA='2026-12-04 10:00:00' php $T/php/requisitos_lectura.php \$p decisiones) && \
    d2=\$(AHORA='2026-12-13 10:00:00' php $T/php/requisitos_lectura.php \$p decisiones) && \
    d3=\$(AHORA='2027-06-15 10:00:00' php $T/php/requisitos_lectura.php \$p decisiones) && [ -n \"\$d1\" ] && [ \"\$d1\" = \"\$d2\" ] && [ \"\$d1\" = \"\$d3\" ] && \
    echo \"OK    \$p: las decisiones no dependen del día de la carga (4/dic, 13/dic, 15/jun)\" || { echo \"FALLA \$p: las decisiones cambian con el día de la carga\"; exit 1; }; done"
# PARIDAD caseta ↔ servidor de los requisitos (sin base de datos): estadoRequisitos/estadoCurso de accesos.html y estadoCurso de
# supervisor.html contra Requisitos::estado/curso, en CDU y en ATC
correr sigue php/requisitos_paridad "node $T/pantalla/requisitos_paridad_test.mjs"
correr nueva api/plataforma      "node $T/pantalla/api_plataforma_test.mjs"
correr nueva api/incidencias     "node $T/pantalla/api_incidencias_test.mjs"
correr nueva api/persona         "node $T/pantalla/api_persona_test.mjs"
correr nueva api/observaciones   "node $T/pantalla/api_observaciones_test.mjs"
# La ficha de cada persona: su fotografía (una vez), los vetos y lo que viaja a cada teléfono (api/Personas.php)
correr sigue api/fichas          "( bash $T/plantas.sh >/dev/null && node $T/pantalla/api_fichas_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr nueva api/diagnostico     "node $T/pantalla/api_diagnostico_test.mjs"
correr nueva api/simultaneos     "node $T/pantalla/api_simultaneos_test.mjs"
correr nueva api/tablero         "node $T/pantalla/api_tablero_test.mjs"
correr nueva api/corte           "node $T/pantalla/api_corte_test.mjs"
correr nueva api/cuadre          "node $T/pantalla/api_cuadre_test.mjs"
correr nueva api/horas           "node $T/pantalla/api_horas_test.mjs"
correr nueva api/horario         "node $T/pantalla/api_horario_test.mjs"
# El turno de noche cuadra a la perfección: entraron = salieron (registradas + cerradas por el reinicio de las 05:30) + siguen
# dentro, y las personas distintas son sólo las que entraron (pantalla, Excel y PDF; a las 03:00, 05:35 y 10:00)
correr nueva api/noche_cuadre    "node $T/pantalla/api_noche_cuadre_test.mjs"
correr nueva api/empresas        "node $T/pantalla/api_empresas_test.mjs"
correr nueva api/lista_general   "node $T/pantalla/api_lista_general_test.mjs"
correr nueva api/copia           "node $T/pantalla/api_copia_test.mjs"
correr nueva api/temporales      "node $T/pantalla/api_temporales_test.mjs"
correr nueva api/datos           "node $T/pantalla/api_datos_test.mjs"
correr nueva api/personal        "node $T/pantalla/api_personal_test.mjs"
correr nueva api/requisitos      "node $T/pantalla/api_requisitos_test.mjs"
correr nueva api/fijo            "node $T/pantalla/api_fijo_test.mjs"
correr nueva api/omitidos        "node $T/pantalla/api_omitidos_test.mjs"
# Días omitidos y las fotografías de personas (CDU): no se enseñan, la caseta las vuelve a tomar; el turno de noche hasta las 05:30
correr sigue api/omitidos_fotos  "( bash $T/plantas.sh >/dev/null && node $T/pantalla/api_omitidos_fotos_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue api/quitar_incidencia "( bash $T/plantas.sh >/dev/null && node $T/pantalla/api_quitar_incidencia_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/quitar_incidencia "( bash $T/plantas.sh >/dev/null && node $T/pantalla/quitar_incidencia_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr nueva api/medico          "node $T/pantalla/api_medico_test.mjs"
correr nueva api/llave           "node $T/pantalla/api_llave_test.mjs"
correr nueva api/permisos_excel  "node $T/pantalla/api_permisos_excel_test.mjs"
correr nueva api/asistencia      "node $T/pantalla/api_asistencia_test.mjs"
correr nueva api/asis_excel      "node $T/pantalla/api_asistencia_excel_test.mjs"
correr nueva api/asis_accesos    "node $T/pantalla/api_asistencia_accesos_test.mjs"
correr nueva api/asis_base       "node $T/pantalla/api_asistencia_base_test.mjs"
correr nueva api/asis_turnos     "node $T/pantalla/api_asistencia_turnos_test.mjs"
correr nueva api/asis_plantilla  "node $T/pantalla/api_asistencia_plantilla_test.mjs"
correr nueva api/avba            "node $T/pantalla/api_personal_avba_test.mjs"
correr nueva api/nombres         "node $T/pantalla/api_nombres_test.mjs"
correr nueva api/lecturas        "node $T/pantalla/api_lecturas_test.mjs"
correr nueva api/fotos           "node $T/pantalla/api_fotos_test.mjs"
correr nueva pantalla/sesion     "node $T/pantalla/sesion_pantalla_test.js"
correr nueva pantalla/simultaneos "node $T/pantalla/simultaneos_pantalla_test.js"
correr nueva pantalla/pendientes "node $T/pantalla/pendientes_test.js"
correr nueva pantalla/turnos     "node $T/pantalla/turnos_pantalla_test.js"
correr nueva pantalla/planta     "php $T/php/sembrar_planta.php && node $T/pantalla/planta_pantalla_test.js"
correr nueva pantalla/evidencia  "node $T/pantalla/evidencia_test.js"
correr nueva pantalla/incidencias "node $T/pantalla/incidencias_pantalla_test.js"
correr nueva pantalla/inc_anteriores "node $T/pantalla/incidencias_anteriores_pantalla_test.js"
correr nueva pantalla/observaciones "node $T/pantalla/observaciones_pantalla_test.js"
correr nueva pantalla/temporales "node $T/pantalla/temporales_pantalla_test.js"
correr nueva pantalla/persona     "node $T/pantalla/persona_pantalla_test.js"
correr sigue pantalla/base_local  "( bash $T/plantas.sh >/dev/null && node $T/pantalla/base_local_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr nueva pantalla/admin_registra "node $T/pantalla/admin_registra_test.js"
correr nueva pantalla/empresas   "node $T/pantalla/empresas_pantalla_test.js"
correr nueva pantalla/entrada_previa "node $T/pantalla/entrada_previa_test.js"
correr sigue pantalla/tarjeta    "node $T/pantalla/accesos_tarjeta_test.js"
correr nueva pantalla/tablero    "php $T/php/sembrar_tablero.php && node $T/pantalla/tablero_pantalla_test.js"
correr nueva pantalla/personal   "node $T/pantalla/personal_pantalla_test.js"
correr nueva pantalla/perm_equipos "node $T/pantalla/permisos_equipos_pantalla_test.js"
correr nueva pantalla/fijo       "node $T/pantalla/fijo_pantalla_test.js"
correr nueva pantalla/omitidos   "node $T/pantalla/omitidos_pantalla_test.js"
correr sigue pantalla/omitidos_fotos "( bash $T/plantas.sh >/dev/null && node $T/pantalla/omitidos_fotos_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr nueva pantalla/medico     "node $T/pantalla/medico_pantalla_test.js"
correr nueva pantalla/asistencia "node $T/pantalla/asistencia_pantalla_test.js"
correr nueva pantalla/asis_excel "node $T/pantalla/asistencia_excel_pantalla_test.js"
correr nueva pantalla/asis_accesos "node $T/pantalla/asistencia_accesos_pantalla_test.js"
correr nueva pantalla/asis_turnos "node $T/pantalla/asistencia_turnos_pantalla_test.js"
correr nueva pantalla/asis_plantilla "node $T/pantalla/asistencia_plantilla_pantalla_test.js"
correr nueva pantalla/asis_previa "node $T/pantalla/asistencia_vista_previa_pantalla_test.js"
correr nueva pantalla/avba       "node $T/pantalla/personal_avba_pantalla_test.js"
correr nueva pantalla/app_actualizar "node $T/pantalla/app_actualizar_test.js"
# La llave de firma de la app: el paso de la compilación, con un servidor simulado y llaves de prueba (no usa la base)
correr sigue app/llave_firma     "bash $T/../../mobile/caseta/scripts/probar-llave-firma.sh | tail -4"
correr nueva pantalla/lecturas   "node $T/pantalla/lecturas_pantalla_test.js"
# Las plantas: ATC y CDU en el mismo dominio, cada una en su carpeta con su base (tests/referencia/plantas.sh); CDU lee QR
correr sigue pantalla/cdu_qr     "( bash $T/plantas.sh >/dev/null && node $T/pantalla/cdu_qr_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue api/cdu_instalar    "( bash $T/plantas.sh >/dev/null && node $T/pantalla/cdu_instalar_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# CDU pone sus propios IDs (10001, 10002…): el Excel sin ID, agregar a alguien sin ID e imprimir los QR de los nuevos
correr sigue api/cdu_ids         "( bash $T/plantas.sh >/dev/null && node $T/pantalla/cdu_ids_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/cdu_ids    "( bash $T/plantas.sh >/dev/null && node $T/pantalla/cdu_ids_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue api/cdu_carnet      "( bash $T/plantas.sh >/dev/null && node $T/pantalla/cdu_carnet_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# La asistencia de AVBA en CDU: el personal de AVBA con sus IDs, «Darles credencial» a quien no tiene, su entrada por la caseta y sus QR
correr sigue api/cdu_asistencia  "( bash $T/plantas.sh >/dev/null && node $T/pantalla/cdu_asistencia_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/cdu_asistencia "( bash $T/plantas.sh >/dev/null && node $T/pantalla/cdu_asistencia_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# El registro del personal de AVBA por enlace (sólo CDU): sus datos y su QR, que sirve hasta que Nómina lo aprueba (api/RegistroAvba.php)
correr sigue api/registro          "( bash $T/plantas.sh >/dev/null && node $T/pantalla/api_registro_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/registro     "( bash $T/plantas.sh >/dev/null && node $T/pantalla/registro_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# Los pagos de nómina (api/Pagos.php, cuidado 36): el total de cada persona, sus datos de pago y el comprobante; ATC sin datos de pago
correr sigue api/pagos             "( bash $T/plantas.sh >/dev/null && node $T/pantalla/api_pagos_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/pagos        "( bash $T/plantas.sh >/dev/null && node $T/pantalla/pagos_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# El turno de día y de noche (cuidado 37): sólo Control de acceso y Paramédicos (CDU); la semana, la plantilla, los pagos y los registros separados; ATC sin turnos
correr sigue api/asis_turno_dn     "( bash $T/plantas.sh >/dev/null && node $T/pantalla/api_asistencia_turno_dn_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/asis_turno_dn "( bash $T/plantas.sh >/dev/null && node $T/pantalla/asistencia_turno_dn_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# El carnet del personal de AVBA para enmicar (CDU, cuidado 38): servidor, página, QR legibles en el PDF impreso
correr sigue pantalla/carnet_avba  "( bash $T/plantas.sh >/dev/null && node $T/pantalla/carnet_avba_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/carnets_ingreso "( bash $T/plantas.sh >/dev/null && node $T/pantalla/carnets_ingreso_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# «Buscar por nombre» en la impresión individual (carnets de ingreso, QR y carnet de AVBA): servidor y pantallas, CDU y ATC
correr sigue pantalla/buscar_carnet "( bash $T/plantas.sh >/dev/null && node $T/pantalla/buscar_carnet_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# El envío por correo (cuidado 43) con un servidor de correo de prueba: los correos del cliente, el reporte de incidencias de la
# caseta y los carnets de ingreso en PDF; y ese PDF del servidor contra carnets.html impresa (la misma tinta, los mismos QR)
correr sigue api/correo            "( bash $T/plantas.sh >/dev/null && node $T/pantalla/api_correo_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/correo       "( bash $T/plantas.sh >/dev/null && node $T/pantalla/correo_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/carnets_pdf  "( bash $T/plantas.sh >/dev/null && node $T/pantalla/carnets_pdf_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# El reporte del turno del servicio médico (cuidado 44): cuántas TA y la foto de las hojas; sin internet, cortado a la mitad o rechazado;
# lo ve el administrador de la planta (reportes-medico.html); en las dos plantas
correr sigue api/medico_reporte    "( bash $T/plantas.sh >/dev/null && node $T/pantalla/api_medico_reporte_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/medico_reporte "( bash $T/plantas.sh >/dev/null && node $T/pantalla/medico_reporte_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# La copia automática de la base desde Drive: lo que manda el script de Google, la carga sola de lo seguro (ATC y CDU) y la tarjeta
# de Personal y permisos con el script generado corriendo en un Google simulado
correr sigue api/drive           "( bash $T/plantas.sh >/dev/null && node $T/pantalla/api_drive_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/drive      "( bash $T/plantas.sh >/dev/null && node $T/pantalla/drive_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# Cada quien entra a SU planta sin elegir: el inicio de sesión reconoce la planta de la cuenta; usuarios únicos entre plantas
correr sigue api/plantas_login   "( bash $T/plantas.sh >/dev/null && node $T/pantalla/api_plantas_login_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/plantas_login "( bash $T/plantas.sh >/dev/null && node $T/pantalla/plantas_login_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# Una misma cuenta del cliente (o del personal de AVBA) que ve varias plantas: «Plantas que puede ver» (api/CuentasPlantas.php)
correr sigue api/multiplanta      "( bash $T/plantas.sh >/dev/null && node $T/pantalla/api_multiplanta_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/multiplanta "( bash $T/plantas.sh >/dev/null && node $T/pantalla/multiplanta_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# ATC: el guardia quita cualquier permiso y cambia su vigencia (regla permisosEditables); CDU como siempre
correr sigue api/permisos_editar    "( bash $T/plantas.sh >/dev/null && node $T/pantalla/api_permisos_editar_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/permisos_editar "( bash $T/plantas.sh >/dev/null && node $T/pantalla/permisos_editar_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# ATC: los descansos programados por el cliente (api/Descansos.php): la casilla de Cuentas, descansos.html y la caseta en rojo
correr sigue api/descansos         "( bash $T/plantas.sh >/dev/null && node $T/pantalla/api_descansos_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/descansos    "( bash $T/plantas.sh >/dev/null && node $T/pantalla/descansos_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# ATC: la fecha límite del IMSS (la columna P del Excel; Requisitos::limiteImss): la carga, la caseta en rojo desde ese día y cambiarla a mano
correr sigue api/imss_atc          "( PLANTAS_TMZ=1 bash $T/plantas.sh >/dev/null && node $T/pantalla/api_imss_atc_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue api/carga_cuenta      "( PLANTAS_TMZ=1 bash $T/plantas.sh >/dev/null && node $T/pantalla/api_carga_cuenta_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/carga_cuenta "( bash $T/plantas.sh >/dev/null && node $T/pantalla/carga_cuenta_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/imss_atc     "( bash $T/plantas.sh >/dev/null && node $T/pantalla/imss_atc_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# La app propia de CDU («AVBA CDU»): sólo CDU, lee el QR con la página y sus actualizaciones van aparte de las de ATC
correr sigue pantalla/app_cdu     "( bash $T/plantas.sh >/dev/null && node $T/pantalla/app_cdu_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# La planta TMZ (Quantum Tamazunchale): la tercera copia, lo de CDU con sus propios números (carnet TMZ-0001, IDs 30001, QR de AVBA 70001, VIS-0100)
correr sigue pantalla/tmz_planta  "( PLANTAS_TMZ=1 bash $T/plantas.sh >/dev/null && node $T/pantalla/tmz_planta_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue api/documento_oficial  "( PLANTAS_TMZ=1 bash $T/plantas.sh >/dev/null && node $T/pantalla/api_documento_oficial_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/documento_oficial  "( PLANTAS_TMZ=1 bash $T/plantas.sh >/dev/null && node $T/pantalla/documento_oficial_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/entrada_salida_auto  "( PLANTAS_TMZ=1 bash $T/plantas.sh >/dev/null && node $T/pantalla/entrada_salida_auto_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# La ficha de cada persona en la caseta (CDU, QR): la fotografía de la primera vez, incidencias en amarillo y vetos en rojo
correr sigue pantalla/fichas      "( bash $T/plantas.sh >/dev/null && node $T/pantalla/fichas_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# ATC como antes: la ficha de la persona y la base local son sólo de CDU (reglas fichaPersona y baseLocal); en ATC, ni la foto de la persona,
# ni el amarillo por incidencias, ni vetos, la salida en rojo y se entra sin «Preparando este equipo»
correr sigue pantalla/atc_como_antes "( bash $T/plantas.sh >/dev/null && node $T/pantalla/atc_como_antes_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/requisitos  "( bash $T/plantas.sh >/dev/null && node $T/pantalla/requisitos_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue api/ruta_critica    "( bash $T/plantas.sh >/dev/null && node $T/pantalla/api_ruta_critica_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/ruta_critica "( bash $T/plantas.sh >/dev/null && node $T/pantalla/ruta_critica_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# (CDU) Las condiciones de trabajo de la base («NO APTO PARA ALTURAS»: su columna con título o la BS sin título; regla ingreso.condiciones)
# en la caseta y el supervisor; ATC sin cambios
correr sigue api/condiciones      "( bash $T/plantas.sh >/dev/null && node $T/pantalla/api_condiciones_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/condiciones "( bash $T/plantas.sh >/dev/null && node $T/pantalla/condiciones_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# (CDU) «ACCESO DENEGADO: <motivo>» en la base (cualquier celda que empiece así; en GE, la columna CN; regla ingreso.accesoDenegado): la caseta
# no deja entrar y dice por qué (también al personal de AVBA), el intento queda en las incidencias, la revisión de la carga lo cuenta; ATC sin cambios
correr sigue api/acceso_denegado      "( bash $T/plantas.sh >/dev/null && node $T/pantalla/api_acceso_denegado_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/acceso_denegado "( bash $T/plantas.sh >/dev/null && node $T/pantalla/acceso_denegado_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# «VALIDAR PERSONA»: el guardia ve si tiene todo para entrar o qué le falta, sin registrar nada (CDU con QR y ATC con la app)
correr sigue pantalla/validar    "( bash $T/plantas.sh >/dev/null && node $T/pantalla/validar_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# (CDU) El personal de AVBA entra en verde aunque le falte algo (regla ingreso.exentas); el veto y las incidencias siguen igual
correr sigue pantalla/avba_verde "( bash $T/plantas.sh >/dev/null && node $T/pantalla/avba_verde_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# (CDU) La ENTRADA de quien tiene una incidencia, en MORADO con su propio sonido (regla incidenciaMorado); la salida, la observación y el rojo como siempre
correr sigue pantalla/incidencia_morado "( bash $T/plantas.sh >/dev/null && node $T/pantalla/incidencia_morado_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# (CDU) Quitar la fotografía de una persona desde «Personal y permisos»: la caseta se la vuelve a tomar desde cero; ATC sin la sección
correr sigue pantalla/personal_foto "( bash $T/plantas.sh >/dev/null && node $T/pantalla/personal_foto_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/guardia_foto "( bash $T/plantas.sh >/dev/null && node $T/pantalla/guardia_foto_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# Actualizar la base desde el SharePoint del cliente (CDU, regla sharepoint): el enlace, la fecha del Excel y el aviso del más viejo
correr sigue api/sharepoint     "( bash $T/plantas.sh >/dev/null && node $T/pantalla/api_sharepoint_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/sharepoint "( bash $T/plantas.sh >/dev/null && node $T/pantalla/sharepoint_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# CDU: «Cargar Excel» deja cada celda con la última información (qué cambia de los requisitos, quién ya no viene y su liga, dos carnets, empresa vacía, NFC)
correr sigue api/carga_ultima      "( bash $T/plantas.sh >/dev/null && node $T/pantalla/api_carga_ultima_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/carga_ultima "( bash $T/plantas.sh >/dev/null && node $T/pantalla/carga_ultima_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# La entrada continua con la tableta sola (CDU): toda la pantalla verde, amarillo o rojo, la foto de la primera vez sola y, después,
# la foto registrada sola y en grande; el equipo fijo vuelve a leer solo
correr sigue pantalla/tableta_sola "( bash $T/plantas.sh >/dev/null && node $T/pantalla/tableta_sola_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# Los permisos MUY visuales al escanear (CDU, regla permisosVisual): iconos grandes, sin serie ni modelo; ATC no la tiene
correr sigue pantalla/permisos_visual "( bash $T/plantas.sh >/dev/null && node $T/pantalla/permisos_visual_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# El lector de QR rápido (CDU): ZXing en un hilo aparte (lee con grano, no traba la pantalla, «Aleja un poco el QR») y jsQR de respaldo
correr sigue pantalla/lector_qr_rapido "( bash $T/plantas.sh >/dev/null && node $T/pantalla/lector_qr_rapido_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# QR más rápido (CDU, entrega 1) con la caseta: el clic y «Leído…» al momento; la vetada y la de sin IMSS/SUA nunca en verde ni con el
# tono de «OK» antes del rojo (servidor lento, colgado, red rota y sin internet; botones y tableta sola); la foto de la credencial en el
# equipo; la medición en la planta (sólo al estar libre, sin IDs ni nombres, una cada 2 horas) y ATC con su app, como siempre
correr sigue pantalla/qr_rapido "( bash $T/plantas.sh >/dev/null && node $T/pantalla/qr_rapido_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# …y lo que encontró su revisión: dos QR a la vista en la tableta sola, el rojo que se queda su tiempo, «YA REGISTRADA» con la cámara
# abierta, la foto de la primera vez cuando el servidor dice que ya no tiene, FixedThreshold con poca luz, «Cancelar» de la incidencia
# mientras llega la foto y diagnostico.html (una medición mal armada; ATC como antes)
correr sigue pantalla/qr_rapido_revision "( bash $T/plantas.sh >/dev/null && node $T/pantalla/qr_rapido_revision_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# CDU: el permiso de celular sólo lo da el administrador de la planta (lee la credencial sin registrar nada) y las entradas y salidas
# sólo las registra el guardia
correr sigue pantalla/cdu_permisos "( bash $T/plantas.sh >/dev/null && node $T/pantalla/cdu_permisos_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# ATC: un permiso (dispositivo o herramienta) a un ID que no está en la base: «Buscar persona» → «+ Agregar permiso» y Personal y
# permisos (la tarjeta de esos IDs, buscar un ID, ?id=, «Agregarlo a la base»); CDU sin cambios
correr sigue pantalla/permisos_fuera_base "( bash $T/plantas.sh >/dev/null && node $T/pantalla/permisos_fuera_base_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# Si algo falla al abrir la caseta en un equipo: lo demás sigue, ENTRADA no se bloquea y se avisa (pantalla y Diagnóstico de la app)
correr sigue pantalla/caseta_arranque "( bash $T/plantas.sh >/dev/null && node $T/pantalla/caseta_arranque_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/cdu_modo_equipo "( bash $T/plantas.sh >/dev/null && node $T/pantalla/cdu_modo_equipo_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# El supervisor (sólo CDU): un botón muy grande, lee el QR del carnet y enseña sus cursos DC-3 vigentes, también sin internet;
# en ATC el perfil no existe
correr sigue pantalla/supervisor   "( bash $T/plantas.sh >/dev/null && node $T/pantalla/supervisor_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# Las incidencias que levanta el supervisor con su enlace (sólo CDU): la lista, el comentario, la foto opcional, sin internet; la
# caseta las avisa en amarillo y el tablero las cuenta por tipo; en ATC no existen
correr sigue api/sup_incidencias   "( bash $T/plantas.sh >/dev/null && node $T/pantalla/api_sup_incidencias_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/sup_incidencias "( bash $T/plantas.sh >/dev/null && node $T/pantalla/sup_incidencias_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# El PDF de incidencias del tablero (TABLERO_INC_PDF): cifras, por tipo y empresa, quién tiene más de una, la lista y la foto del supervisor
correr sigue api/incidencias_pdf    "( bash $T/plantas.sh >/dev/null && node $T/pantalla/api_incidencias_pdf_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# El auxiliar (sólo CDU): sólo sube el Excel de la base (cargar-base.html: SharePoint y «Cargar Excel» con su revisión), con sus guardas,
# sin bajar nada (descargar.php) y con el historial de las cargas; en ATC no existe (cuidado 30)
correr sigue api/auxiliar          "( bash $T/plantas.sh >/dev/null && node $T/pantalla/api_auxiliar_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/auxiliar     "( bash $T/plantas.sh >/dev/null && node $T/pantalla/auxiliar_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# El perfil «Permisos de dispositivos electrónicos» (ATC y CDU): sólo busca a la persona y le da o le quita permisos de
# dispositivos electrónicos (dispositivos.html); en ATC también a un ID que no está en la base; nada más (cuidado 47)
correr sigue api/dispositivos      "( bash $T/plantas.sh >/dev/null && node $T/pantalla/api_dispositivos_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/dispositivos "( bash $T/plantas.sh >/dev/null && node $T/pantalla/dispositivos_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# El perfil «Inducciones» (ATC y CDU): el encargado manda cuántas personas tomaron la inducción y la foto de las listas; lo ven el
# administrador de la planta y Administración AVBA (inducciones.html, reportes-induccion.html; cuidado 49)
correr sigue api/induccion_reporte    "( bash $T/plantas.sh >/dev/null && node $T/pantalla/api_induccion_reporte_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/induccion_reporte "( bash $T/plantas.sh >/dev/null && node $T/pantalla/induccion_reporte_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# El control documental (fase 1, sólo TMZ, cuidado 51): Administración da de alta a cada empresa con su cuenta y define los documentos
# que se piden; el proveedor registra a su personal y sube cada documento (foto o PDF); la revisión documental de AVBA lo aprueba,
# lo observa o lo rechaza con el motivo y la empresa recibe el aviso por correo (documental.html, proveedor.html)
correr sigue api/documental        "( PLANTAS_TMZ=1 bash $T/plantas.sh >/dev/null && node $T/pantalla/api_documental_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/documental   "( PLANTAS_TMZ=1 bash $T/plantas.sh >/dev/null && node $T/pantalla/documental_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# La fase 2: cada persona registrada recibe su carnet «TMZ-0001» y entra a la base del personal con sus documentos; la caseta le niega
# la ENTRADA mientras le falte algo (en rojo, «DOCUMENTOS: NO PUEDE ENTRAR») y, aprobado todo, su mismo carnet entra; el proveedor
# imprime los carnets de su empresa
correr sigue api/documental_carnets      "( PLANTAS_TMZ=1 bash $T/plantas.sh >/dev/null && node $T/pantalla/api_documental_carnets_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/documental_carnets "( PLANTAS_TMZ=1 bash $T/plantas.sh >/dev/null && node $T/pantalla/documental_carnets_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# Las invitaciones (TMZ, cuidado 51): quien invita escribe el correo y el nombre de la empresa; se crean su empresa y su cuenta y le llegan
# por correo su usuario y su contraseña (documental.html → «Invitaciones»), con un servidor de correo de prueba
correr sigue api/documental_invitacion      "( PLANTAS_TMZ=1 bash $T/plantas.sh >/dev/null && node $T/pantalla/api_documental_invitacion_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/documental_invitacion "( PLANTAS_TMZ=1 bash $T/plantas.sh >/dev/null && node $T/pantalla/documental_invitacion_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# El administrador de la planta (TMZ, cuidado 51): da de alta empresas, sube sus documentos o marca «sí cumple» sin el archivo
correr sigue api/documental_planta           "( PLANTAS_TMZ=1 bash $T/plantas.sh >/dev/null && node $T/pantalla/api_documental_planta_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/documental_planta      "( PLANTAS_TMZ=1 bash $T/plantas.sh >/dev/null && node $T/pantalla/documental_planta_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# El QR de cada persona (TMZ, cuidado 51): con su nombre y su puesto, y nunca pasa a otra persona
correr sigue api/documental_qr               "( PLANTAS_TMZ=1 bash $T/plantas.sh >/dev/null && node $T/pantalla/api_documental_qr_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# La lectura automática de los documentos con Gemini (TMZ, cuidado 51), con un Gemini de prueba (gemini_falso.mjs)
correr sigue api/documental_ia               "( PLANTAS_TMZ=1 bash $T/plantas.sh >/dev/null && node $T/pantalla/api_documental_ia_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/documental_ia          "( PLANTAS_TMZ=1 bash $T/plantas.sh >/dev/null && node $T/pantalla/documental_ia_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# El apartado de Gemini (gemini.html): la clave, el modelo de la lista de Google (el básico por omisión), probar, el límite y la alerta
correr sigue api/gemini "( PLANTAS_TMZ=1 bash $T/plantas.sh >/dev/null && node $T/pantalla/api_gemini_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/gemini "( PLANTAS_TMZ=1 bash $T/plantas.sh >/dev/null && node $T/pantalla/gemini_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# Una planta recién instalada, sin tablas: cada acción de la API, en las tres plantas
correr sigue api/planta_vacia "( PLANTAS_TMZ=1 bash $T/plantas.sh >/dev/null && node $T/pantalla/api_planta_vacia_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# (CDU) Una copia atrasada del Excel no regresa lo más nuevo (cuidado 48)
correr sigue api/copia_atrasada "( bash $T/plantas.sh >/dev/null && node $T/pantalla/api_copia_atrasada_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/copia_atrasada "( bash $T/plantas.sh >/dev/null && node $T/pantalla/copia_atrasada_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue api/reemplazar        "( bash $T/plantas.sh >/dev/null && node $T/pantalla/api_reemplazar_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/reemplazar   "( bash $T/plantas.sh >/dev/null && node $T/pantalla/reemplazar_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# «Sustituir toda la base con este Excel» (CDU, sólo Administración AVBA): empezar de cero, sin revisión; el Excel manda
correr sigue api/sustituir         "( bash $T/plantas.sh >/dev/null && node $T/pantalla/api_sustituir_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/sustituir    "( bash $T/plantas.sh >/dev/null && node $T/pantalla/sustituir_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# La vista previa de los perfiles (sólo CDU): Administración AVBA ve el sistema como cada perfil, sólo para ver; en ATC no existe
correr sigue api/vista_previa      "( bash $T/plantas.sh >/dev/null && node $T/pantalla/api_vista_previa_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/vista_previa "( bash $T/plantas.sh >/dev/null && node $T/pantalla/vista_previa_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# La consulta en línea (sólo CDU): con internet, lo de cada persona sale del servidor (caseta, tableta sola, Buscar persona, supervisor y
# servicio médico); sin internet o si el servidor tarda, la copia del equipo; ATC no la tiene
correr sigue api/en_linea          "( bash $T/plantas.sh >/dev/null && node $T/pantalla/api_en_linea_test.mjs; r=\$?; bash $T/plantas.sh parar; exit \$r )"
correr sigue pantalla/en_linea     "( bash $T/plantas.sh >/dev/null && node $T/pantalla/en_linea_pantalla_test.js; r=\$?; bash $T/plantas.sh parar; exit \$r )"
# La demo de revisión documental (demo/documental/, cuidado 45; no usa la base de datos): tres equipos en la misma sala, el OCR de
# verdad en el navegador, la revisora, la caseta con el QR, 390 px, la política de seguridad del hilo del OCR y reiniciar la sala
correr sigue pantalla/demo_documental "node $T/pantalla/demo_documental_pantalla_test.js"
# Su visita guiada (js/rd-tour.js): la práctica sólo en el equipo, los 43 pasos con toques de verdad en un teléfono (OCR de verdad,
# notificaciones, caseta en rojo y en verde), recargar, explorar y retomar; en una computadora, en automático, el índice y el teclado
correr sigue pantalla/demo_tour       "node $T/pantalla/demo_tour_pantalla_test.js"
# La visita de la planta (el guion por omisión, «usted»): la entrada en vivo, la caseta en rojo y el MISMO QR en verde, el OCR medido,
# el NO APTO, la incidencia del supervisor, suspender un acceso, «¿Por qué AVBA?» y el cierre con «Hablemos de su planta»
correr sigue pantalla/demo_planta    "node $T/pantalla/demo_planta_pantalla_test.js"
# La portada de venta: la visita y el contacto, los módulos con su capítulo, la honestidad (sin promesas que no existen), nada
# encimado ni de lado a 390, 768, 1280 y 1440 px, la letra Inter, el modo presentador y nada pedido fuera del servidor
correr sigue pantalla/demo_portada   "node $T/pantalla/demo_portada_pantalla_test.js"

echo
[ $FALLAS -eq 0 ] && echo "══ TODAS LAS PRUEBAS PASARON ══" || echo "══ $FALLAS PRUEBA(S) FALLARON ══"
exit $FALLAS
