#!/usr/bin/env bash
# ════════════════════════════════════════════════════════════════════
#  Las pruebas de la planta ATC, en LOCAL:
#    · en una COPIA de las plantas (/tmp/ca-lab-atc, el «laboratorio»), nunca en la carpeta del repositorio;
#    · MariaDB en 127.0.0.1 (base ca_prueba, usuario «prueba»; nunca la del servidor);
#    · un servidor de PHP sólo en localhost:8794 (y, las que levantan varias plantas, en localhost:8796: plantas.sh);
#    · Playwright con el Chromium que ya trae el entorno.
#
#  Uso (desde plantas/atc):   bash tests/referencia/correr.sh [filtro]
#  Varias a la vez, desde la raíz: bash herramientas/probar.sh atc [prueba …]
#  Necesita poder entrar a MariaDB como root por el socket para crear las bases de prueba.
#
#  Estas pruebas son de ATC: corren con su identidad (tests/referencia/planta.env). Si una se queda corta para un cambio que se
#  pidió para esta planta, se cambia o se borra aquí; nunca se agrega código a la planta para que una prueba pase.
# ════════════════════════════════════════════════════════════════════
set -u -o pipefail
cd "$(dirname "$0")/../.."
RAIZ=$(pwd)
T=tests/referencia
. $T/planta.env                 # CLAVE y CARPETA de la planta
FILTRO=${1:-}
MYSQL_ROOT=${MYSQL_ROOT:-"mysql -uroot"}
PUERTO=8794

# ── El laboratorio: una copia de todas las plantas (las pruebas que comparan montan cada una desde SU proyecto) ──
if [ -z "${CA_LAB:-}" ]; then
  LAB=${CA_LAB_DIR:-/tmp/ca-lab-$CLAVE}
  . $T/dependencias.sh; armar_laboratorio "$RAIZ/.." "$LAB" || exit 1
  CA_LAB="$LAB" exec bash "$LAB/plantas/$CLAVE/$T/correr.sh" "$@"
fi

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

# ── config/config.php de prueba (sólo en el laboratorio) ─────────────
cat > config/config.php <<PHP
<?php
// Configuración LOCAL de prueba (creada por tests/referencia/correr.sh)
define('DB_HOST', '127.0.0.1');
define('DB_NAME', 'ca_prueba');
define('DB_USER', 'prueba');
define('DB_PASS', 'prueba');
define('CLAVE_INSTALACION', 'clave-local-prueba');
define('TOKEN_TTL', 43200);
define('SITE_URL', 'http://localhost:$PUERTO');
define('UPLOAD_DIR', __DIR__ . '/../uploads/');
date_default_timezone_set('America/Mexico_City');
// Sólo en pruebas: se puede fijar la hora del servidor con el encabezado X-Prueba-Ahora (ControlAccesos::ahora)
define('MODO_PRUEBAS', true);
PHP
[ "$CLAVE" = atc ] || echo "define('PLANTA', '$CLAVE');" >> config/config.php
[ -f vendor/autoload.php ] || { echo "Faltan las librerías de PHP en el laboratorio"; exit 1; }

# ── Servidor de PHP en localhost ─────────────────────────────────────
# ATC se sirve en la raíz; las demás, en su carpeta (la página sabe su planta por la dirección): http://localhost:8794/controlaccesos-<clave>/
SIRVE=$RAIZ
if [ "$CLAVE" != atc ]; then SIRVE=$CA_LAB/www; mkdir -p "$SIRVE"; ln -sfn "$RAIZ" "$SIRVE/$CARPETA"; fi
echo "$CLAVE $CA_LAB" > "$SIRVE/laboratorio.txt"
if [ "$(curl -s "http://localhost:$PUERTO/laboratorio.txt")" != "$CLAVE $CA_LAB" ]; then
  if curl -s -o /dev/null "http://localhost:$PUERTO/"; then echo "En localhost:$PUERTO hay otro servidor (¿las pruebas de otra planta?): ciérralo antes."; exit 1; fi
  php -S localhost:$PUERTO -t "$SIRVE" > /tmp/ca-php-$PUERTO.log 2>&1 &
  SERVIDOR=$!
  trap 'kill $SERVIDOR 2>/dev/null' EXIT
  sleep 1
fi

FALLAS=0; HECHAS=0; SALIDA=$(mktemp)
correr() {   # base (nueva | sigue), nombre, comando
  [ -n "$FILTRO" ] && { if [ -n "${CA_EXACTA:-}" ]; then [ "$2" = "$FILTRO" ] || return; else [[ "$2" == *"$FILTRO"* ]] || return; fi; }
  [ "$1" = nueva ] && base_nueva
  HECHAS=$((HECHAS + 1)); echo; echo "━━━ $2"
  local r n; eval "$3" 2>&1 | tee "$SALIDA"; r=$?; n=$(grep -cE '^ *(OK|✔)' "$SALIDA")
  # Una prueba que no comprobó nada también falla (p. ej. un archivo que ya no está)
  if [ $r -eq 0 ] && [ "$n" -gt 0 ]; then echo "→ $2: bien ($n comprobaciones)"
  else [ $r -eq 0 ] && echo "FALLA no comprobó nada"; echo "→ $2: FALLÓ"; FALLAS=$((FALLAS + 1)); fi
}
# Las que levantan varias plantas, cada una desde su proyecto (plantas.sh)
con_plantas() { bash $T/plantas.sh > /tmp/ca-plantas.log 2>&1 || { cat /tmp/ca-plantas.log; return 1; }; "$@"; local r=$?; bash $T/plantas.sh parar; return $r; }
# (TMZ) Las pruebas de lo que TMZ hace igual que CDU usan IDs como el 00287, que aquí serían carnets del control documental: corren con los
# módulos que sólo tiene TMZ apagados en las reglas de su laboratorio (nunca en las del proyecto)
como_cdu() {
  local r f=api/plantas/$CLAVE.json; [ "$CLAVE" = tmz ] || { "$@"; return; }
  cp $f /tmp/ca-reglas-$$.json; sed -i -E 's/"(documental|documentoOficial|entradaSalidaAuto)": true/"\1": false/; s/"tarjeta": \{/"tarjeta": { "descansos": false,/' $f
  "$@"; r=$?; mv /tmp/ca-reglas-$$.json $f; return $r
}

correr nueva php/prueba               "php $T/php/prueba.php"
correr nueva php/en_planta            "php $T/php/en_planta.php"
correr nueva php/turnos               "php $T/php/turnos.php"
correr sigue php/nombre_pdf           "php $T/php/nombre_pdf.php"
correr sigue php/limitada             "php $T/php/limitada.php"
# El hosting rechaza por un instante las conexiones que pasan de 20 nuevas por segundo: se espera y se intenta otra vez (api/helpers.php, Database::abrir)
correr sigue php/reintento            "php $T/php/reintento.php"
correr sigue php/jornadas             "php $T/php/asistencia_jornadas.php"
# Fechas de salud escritas mes/día (sólo CDU; ATC como siempre): api/Requisitos.php fechasMesDia
correr sigue php/fechas_mes_dia       "php $T/php/fechas_mes_dia.php atc"
correr sigue php/fechas_mes_en_letra  "php $T/php/fechas_mes_en_letra.php atc"
correr sigue php/ruta_critica         "php $T/php/ruta_critica.php atc"
# (CDU) «ACCESO DENEGADO: <motivo>» de la base de ingreso (cuidado 46): cómo se lee la leyenda, el estado, el color y el resumen; ATC sin cambios
correr sigue php/acceso_denegado      "php $T/php/acceso_denegado.php atc"
correr sigue php/permisos_administracion "php $T/php/permisos_administracion.php atc"
# Los acentos descompuestos (NFD) de una celda se juntan al leerla, con intl y sin ella (api/lib/xlsx_lector.php)
correr sigue php/nfc                  "php $T/php/nfc.php"
# Ninguna consulta compara un valor enviado («?») con un texto fijo: en el servidor de producción falla («Illegal mix of
# collations», 15/12/2026 al sustituir la base) y en la base de las pruebas no, así que sólo esta revisión lo detecta
correr sigue php/sql_colaciones       "php $T/php/sql_colaciones.php"
# La lectura de la base de ingreso (CDU, base 3_32): cada fecha dudosa se decide una vez (contra el día en que se guardó el Excel) y
# la celda que no cambió la conserva; la inducción, los cursos, la calificación (CDU) y «CANCELADO». Después, las decisiones de unos
# renglones con tres días de la carga distintos (cada uno en su proceso: la hora de las pruebas se fija una vez): deben salir iguales
correr sigue php/requisitos_lectura   "php $T/php/requisitos_lectura.php atc && \
  for p in atc; do d1=\$(AHORA='2026-12-04 10:00:00' php $T/php/requisitos_lectura.php \$p decisiones) && \
    d2=\$(AHORA='2026-12-13 10:00:00' php $T/php/requisitos_lectura.php \$p decisiones) && \
    d3=\$(AHORA='2027-06-15 10:00:00' php $T/php/requisitos_lectura.php \$p decisiones) && [ -n \"\$d1\" ] && [ \"\$d1\" = \"\$d2\" ] && [ \"\$d1\" = \"\$d3\" ] && \
    echo \"OK    \$p: las decisiones no dependen del día de la carga (4/dic, 13/dic, 15/jun)\" || { echo \"FALLA \$p: las decisiones cambian con el día de la carga\"; exit 1; }; done"
# PARIDAD caseta ↔ servidor de los requisitos (sin base de datos): estadoRequisitos/estadoCurso de accesos.html y estadoCurso de
# supervisor.html contra Requisitos::estado/curso, en CDU y en ATC
correr sigue php/requisitos_paridad   "node $T/pantalla/requisitos_paridad_test.mjs atc"
correr nueva api/plataforma           "node $T/pantalla/api_plataforma_test.mjs"
correr nueva api/incidencias          "node $T/pantalla/api_incidencias_test.mjs"
correr nueva api/persona              "node $T/pantalla/api_persona_test.mjs"
correr nueva api/observaciones        "node $T/pantalla/api_observaciones_test.mjs"
correr nueva api/diagnostico          "node $T/pantalla/api_diagnostico_test.mjs"
correr nueva api/simultaneos          "node $T/pantalla/api_simultaneos_test.mjs"
correr nueva api/tablero              "node $T/pantalla/api_tablero_test.mjs"
correr nueva api/corte                "node $T/pantalla/api_corte_test.mjs"
correr nueva api/cuadre               "node $T/pantalla/api_cuadre_test.mjs"
correr nueva api/horas                "node $T/pantalla/api_horas_test.mjs"
correr nueva api/horario              "node $T/pantalla/api_horario_test.mjs"
# El turno de noche cuadra a la perfección: entraron = salieron (registradas + cerradas por el reinicio de las 05:30) + siguen
# dentro, y las personas distintas son sólo las que entraron (pantalla, Excel y PDF; a las 03:00, 05:35 y 10:00)
correr nueva api/noche_cuadre         "node $T/pantalla/api_noche_cuadre_test.mjs"
correr nueva api/empresas             "node $T/pantalla/api_empresas_test.mjs"
correr nueva api/lista_general        "node $T/pantalla/api_lista_general_test.mjs"
correr nueva api/copia                "node $T/pantalla/api_copia_test.mjs"
correr nueva api/temporales           "node $T/pantalla/api_temporales_test.mjs"
correr nueva api/datos                "node $T/pantalla/api_datos_test.mjs"
correr nueva api/personal             "node $T/pantalla/api_personal_test.mjs"
correr nueva api/requisitos           "node $T/pantalla/api_requisitos_test.mjs"
correr nueva api/fijo                 "node $T/pantalla/api_fijo_test.mjs"
correr nueva api/omitidos             "node $T/pantalla/api_omitidos_test.mjs"
correr nueva api/medico               "node $T/pantalla/api_medico_test.mjs"
correr nueva api/llave                "node $T/pantalla/api_llave_test.mjs"
correr nueva api/permisos_excel       "node $T/pantalla/api_permisos_excel_test.mjs"
correr nueva api/asistencia           "node $T/pantalla/api_asistencia_test.mjs"
correr nueva api/asis_excel           "node $T/pantalla/api_asistencia_excel_test.mjs"
correr nueva api/asis_accesos         "node $T/pantalla/api_asistencia_accesos_test.mjs"
correr nueva api/asis_base            "node $T/pantalla/api_asistencia_base_test.mjs"
correr nueva api/asis_turnos          "node $T/pantalla/api_asistencia_turnos_test.mjs"
correr nueva api/asis_plantilla       "node $T/pantalla/api_asistencia_plantilla_test.mjs"
correr nueva api/avba                 "node $T/pantalla/api_personal_avba_test.mjs"
correr nueva api/nombres              "node $T/pantalla/api_nombres_test.mjs"
correr nueva api/lecturas             "node $T/pantalla/api_lecturas_test.mjs"
correr nueva api/fotos                "node $T/pantalla/api_fotos_test.mjs"
correr nueva pantalla/sesion          "node $T/pantalla/sesion_pantalla_test.js"
correr nueva pantalla/simultaneos     "node $T/pantalla/simultaneos_pantalla_test.js"
correr nueva pantalla/pendientes      "node $T/pantalla/pendientes_test.js"
correr nueva pantalla/turnos          "node $T/pantalla/turnos_pantalla_test.js"
correr nueva pantalla/planta          "php $T/php/sembrar_planta.php && node $T/pantalla/planta_pantalla_test.js"
correr nueva pantalla/evidencia       "node $T/pantalla/evidencia_test.js"
correr nueva pantalla/incidencias     "node $T/pantalla/incidencias_pantalla_test.js"
correr nueva pantalla/inc_anteriores  "node $T/pantalla/incidencias_anteriores_pantalla_test.js"
correr nueva pantalla/observaciones   "node $T/pantalla/observaciones_pantalla_test.js"
correr nueva pantalla/temporales      "node $T/pantalla/temporales_pantalla_test.js"
correr nueva pantalla/persona         "node $T/pantalla/persona_pantalla_test.js"
correr nueva pantalla/admin_registra  "node $T/pantalla/admin_registra_test.js"
correr nueva pantalla/empresas        "node $T/pantalla/empresas_pantalla_test.js"
correr nueva pantalla/entrada_previa  "node $T/pantalla/entrada_previa_test.js"
correr sigue pantalla/tarjeta         "node $T/pantalla/accesos_tarjeta_test.js"
correr nueva pantalla/tablero         "php $T/php/sembrar_tablero.php && node $T/pantalla/tablero_pantalla_test.js"
correr nueva pantalla/personal        "node $T/pantalla/personal_pantalla_test.js"
correr nueva pantalla/perm_equipos    "node $T/pantalla/permisos_equipos_pantalla_test.js"
correr nueva pantalla/fijo            "node $T/pantalla/fijo_pantalla_test.js"
correr nueva pantalla/omitidos        "node $T/pantalla/omitidos_pantalla_test.js"
correr nueva pantalla/medico          "node $T/pantalla/medico_pantalla_test.js"
correr nueva pantalla/asistencia      "node $T/pantalla/asistencia_pantalla_test.js"
correr nueva pantalla/asis_excel      "node $T/pantalla/asistencia_excel_pantalla_test.js"
correr nueva pantalla/asis_accesos    "node $T/pantalla/asistencia_accesos_pantalla_test.js"
correr nueva pantalla/asis_turnos     "node $T/pantalla/asistencia_turnos_pantalla_test.js"
correr nueva pantalla/asis_plantilla  "node $T/pantalla/asistencia_plantilla_pantalla_test.js"
correr nueva pantalla/asis_previa     "node $T/pantalla/asistencia_vista_previa_pantalla_test.js"
correr nueva pantalla/avba            "node $T/pantalla/personal_avba_pantalla_test.js"
correr nueva pantalla/app_actualizar  "node $T/pantalla/app_actualizar_test.js"
correr nueva pantalla/lecturas        "node $T/pantalla/lecturas_pantalla_test.js"
# Los pagos de nómina (api/Pagos.php, cuidado 36): el total de cada persona, sus datos de pago y el comprobante; ATC sin datos de pago
correr sigue api/pagos                "con_plantas node $T/pantalla/api_pagos_test.mjs"
correr sigue pantalla/pagos           "con_plantas node $T/pantalla/pagos_pantalla_test.js"
# «Buscar por nombre» en la impresión individual (carnets de ingreso, QR y carnet de AVBA): servidor y pantallas, CDU y ATC
correr sigue pantalla/buscar_carnet   "con_plantas node $T/pantalla/buscar_carnet_pantalla_test.js"
# El envío por correo (cuidado 43) con un servidor de correo de prueba: los correos del cliente, el reporte de incidencias de la
# caseta y los carnets de ingreso en PDF; y ese PDF del servidor contra carnets.html impresa (la misma tinta, los mismos QR)
correr sigue api/correo               "con_plantas node $T/pantalla/api_correo_test.mjs"
correr sigue pantalla/correo          "con_plantas node $T/pantalla/correo_pantalla_test.js"
# El reporte del turno del servicio médico (cuidado 44): cuántas TA y la foto de las hojas; sin internet, cortado a la mitad o rechazado;
# lo ve el administrador de la planta (reportes-medico.html); en las dos plantas
correr sigue api/medico_reporte       "con_plantas node $T/pantalla/api_medico_reporte_test.mjs"
correr sigue pantalla/medico_reporte  "con_plantas node $T/pantalla/medico_reporte_pantalla_test.js"
# La copia automática de la base desde Drive: lo que manda el script de Google, la carga sola de lo seguro (ATC y CDU) y la tarjeta
# de Personal y permisos con el script generado corriendo en un Google simulado
correr sigue api/drive                "con_plantas node $T/pantalla/api_drive_test.mjs"
correr sigue pantalla/drive           "con_plantas node $T/pantalla/drive_pantalla_test.js"
# El guardia quita cualquier permiso y cambia su vigencia (regla permisosEditables)
correr sigue api/permisos_editar      "con_plantas node $T/pantalla/api_permisos_editar_test.mjs"
correr sigue pantalla/permisos_editar "con_plantas node $T/pantalla/permisos_editar_pantalla_test.js"
# En ATC el guardia da todos los permisos y Administración y la planta también registran entradas y salidas
correr sigue pantalla/permisos_guardia "con_plantas node $T/pantalla/permisos_guardia_pantalla_test.js"
# ATC: los descansos programados por el cliente (api/Descansos.php): la casilla de Cuentas, descansos.html y la caseta en rojo
correr sigue api/descansos            "con_plantas node $T/pantalla/api_descansos_test.mjs"
correr sigue pantalla/descansos       "con_plantas node $T/pantalla/descansos_pantalla_test.js"
# ATC: la fecha límite del IMSS (la columna P del Excel; Requisitos::limiteImss): la carga, la caseta en rojo desde ese día y cambiarla a mano
correr sigue api/imss_atc             "con_plantas node $T/pantalla/api_imss_atc_test.mjs"
correr sigue api/carga_cuenta         "con_plantas node $T/pantalla/api_carga_cuenta_test.mjs"
correr sigue pantalla/carga_cuenta    "con_plantas node $T/pantalla/carga_cuenta_pantalla_test.js"
correr sigue pantalla/imss_atc        "con_plantas node $T/pantalla/imss_atc_pantalla_test.js"
# ATC como antes: la ficha de la persona y la base local son sólo de CDU (reglas fichaPersona y baseLocal); en ATC, ni la foto de la persona,
# ni el amarillo por incidencias, ni vetos, la salida en rojo y se entra sin «Preparando este equipo»
correr sigue pantalla/atc_como_antes  "con_plantas node $T/pantalla/atc_como_antes_pantalla_test.js"
# «VALIDAR PERSONA»: el guardia ve si tiene todo para entrar o qué le falta, sin registrar nada (CDU con QR y ATC con la app)
correr sigue pantalla/validar         "con_plantas node $T/pantalla/validar_pantalla_test.js"
# ATC: un permiso (dispositivo o herramienta) a un ID que no está en la base: «Buscar persona» → «+ Agregar permiso» y Personal y
# permisos (la tarjeta de esos IDs, buscar un ID, ?id=, «Agregarlo a la base»); CDU sin cambios
correr sigue pantalla/permisos_fuera_base "con_plantas node $T/pantalla/permisos_fuera_base_pantalla_test.js"
# El PDF de incidencias del tablero (TABLERO_INC_PDF): cifras, por tipo y empresa, quién tiene más de una, la lista y la foto del supervisor
correr sigue api/incidencias_pdf      "con_plantas node $T/pantalla/api_incidencias_pdf_test.mjs"
# El perfil «Permisos de dispositivos electrónicos» (ATC y CDU): sólo busca a la persona y le da o le quita permisos de
# dispositivos electrónicos (dispositivos.html); en ATC también a un ID que no está en la base; nada más (cuidado 47)
correr sigue api/dispositivos         "con_plantas node $T/pantalla/api_dispositivos_test.mjs"
correr sigue pantalla/dispositivos    "con_plantas node $T/pantalla/dispositivos_pantalla_test.js"
# El perfil «Inducciones» (ATC y CDU): el encargado manda cuántas personas tomaron la inducción y la foto de las listas; lo ven el
# administrador de la planta y Administración AVBA (inducciones.html, reportes-induccion.html; cuidado 49)
correr sigue api/induccion_reporte    "con_plantas node $T/pantalla/api_induccion_reporte_test.mjs"
correr sigue pantalla/induccion_reporte "con_plantas node $T/pantalla/induccion_reporte_pantalla_test.js"
# Una planta recién instalada, sin tablas: cada acción de la API, en las tres plantas
correr sigue api/planta_vacia         "PLANTAS=atc con_plantas node $T/pantalla/api_planta_vacia_test.mjs ATC"
# La demo de revisión documental (demo/documental/, cuidado 45; no usa la base de datos): tres equipos en la misma sala, el OCR de
# verdad en el navegador, la revisora, la caseta con el QR, 390 px, la política de seguridad del hilo del OCR y reiniciar la sala
correr sigue pantalla/demo_documental "node $T/pantalla/demo_documental_pantalla_test.js"
# Su visita guiada (js/rd-tour.js): la práctica sólo en el equipo, los 43 pasos con toques de verdad en un teléfono (OCR de verdad,
# notificaciones, caseta en rojo y en verde), recargar, explorar y retomar; en una computadora, en automático, el índice y el teclado
correr sigue pantalla/demo_tour       "node $T/pantalla/demo_tour_pantalla_test.js"
# La visita de la planta (el guion por omisión, «usted»): la entrada en vivo, la caseta en rojo y el MISMO QR en verde, el OCR medido,
# el NO APTO, la incidencia del supervisor, suspender un acceso, «¿Por qué AVBA?» y el cierre con «Hablemos de su planta»
correr sigue pantalla/demo_planta     "node $T/pantalla/demo_planta_pantalla_test.js"
# La portada de venta: la visita y el contacto, los módulos con su capítulo, la honestidad (sin promesas que no existen), nada
# encimado ni de lado a 390, 768, 1280 y 1440 px, la letra Inter, el modo presentador y nada pedido fuera del servidor
correr sigue pantalla/demo_portada    "node $T/pantalla/demo_portada_pantalla_test.js"

rm -f "$SALIDA"; echo
[ $HECHAS -gt 0 ] || { echo "No hay pruebas con ese nombre"; exit 1; }
[ $FALLAS -eq 0 ] && echo "══ ATC: $HECHAS PRUEBAS, TODAS PASARON ══" || echo "══ ATC: $FALLAS DE $HECHAS PRUEBAS FALLARON ══"
exit $FALLAS
