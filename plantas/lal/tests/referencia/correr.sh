#!/usr/bin/env bash
# ════════════════════════════════════════════════════════════════════
#  Las pruebas de la planta LAL, en LOCAL:
#    · en una COPIA de las plantas (/tmp/ca-lab-lal, el «laboratorio»), nunca en la carpeta del repositorio;
#    · MariaDB en 127.0.0.1 (base ca_prueba, usuario «prueba»; nunca la del servidor);
#    · un servidor de PHP sólo en localhost:8794 (y, las que levantan varias plantas, en localhost:8796: plantas.sh);
#    · Playwright con el Chromium que ya trae el entorno.
#
#  Uso (desde plantas/lal):   bash tests/referencia/correr.sh [filtro]
#  Varias a la vez, desde la raíz: bash herramientas/probar.sh lal [prueba …]
#  Necesita poder entrar a MariaDB como root por el socket para crear las bases de prueba.
#
#  Estas pruebas son de LAL: corren con su identidad (tests/referencia/planta.env). Si una se queda corta para un cambio que se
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
# La caseta con todos sus botones: la pantalla sencilla del guardia (regla guardiaSencillo, cuidado 55) apagada en las reglas del laboratorio
con_botones() {
  local r f=api/plantas/$CLAVE.json; cp $f /tmp/ca-reglas-b-$$.json; sed -i 's/"guardiaSencillo": true/"guardiaSencillo": false/' $f
  "$@"; r=$?; mv /tmp/ca-reglas-b-$$.json $f; return $r
}
# Los botones para corregir en el resultado, sus colores (amarillo, morado) y las fotografías (regla resultadoSimple y las suyas, cuidado 59): apagados
# en LAL desde el 24/12/2026. Las pruebas de esa forma la prenden en las reglas del laboratorio, para que siga sirviendo si se vuelve a pedir
con_correccion() {
  local r f=api/plantas/$CLAVE.json; cp $f /tmp/ca-reglas-c-$$.json
  sed -i -E 's/"resultadoSimple": true/"resultadoSimple": false/; s/"(fotoPersona|foto)": false/"\1": true/; s/"entradaSalidaSeg": [0-9]+/"entradaSalidaMin": 5/' $f
  "$@"; r=$?; mv /tmp/ca-reglas-c-$$.json $f; return $r
}
# Entrar con la INE, la licencia o el pasaporte (regla documentoOficial, cuidado 53): apagado en LAL desde el 23/12/2026 (se entra sólo con el QR).
# Sus pruebas lo prenden en las reglas del laboratorio, para que siga sirviendo si se vuelve a pedir
con_documento() {
  local r f=api/plantas/$CLAVE.json; cp $f /tmp/ca-reglas-d-$$.json; sed -i 's/"documentoOficial": false/"documentoOficial": true/' $f
  "$@"; r=$?; mv /tmp/ca-reglas-d-$$.json $f; return $r
}
# (LAL) Las pruebas de lo que LAL hace igual que CDU usan IDs como el 00287, que aquí serían carnets del control documental: corren con los
# módulos que sólo tiene LAL apagados en las reglas de su laboratorio (nunca en las del proyecto)
como_cdu() {
  local r f=api/plantas/$CLAVE.json; [ "$CLAVE" = lal ] || { "$@"; return; }
  cp $f /tmp/ca-reglas-$$.json; sed -i -E 's/"(documental|documentoOficial|entradaSalidaAuto)": true/"\1": false/; s/"tarjeta": \{/"tarjeta": { "descansos": false,/' $f
  "$@"; r=$?; mv /tmp/ca-reglas-$$.json $f; return $r
}

# Fechas de salud escritas mes/día (sólo CDU; ATC como siempre): api/Requisitos.php fechasMesDia
correr sigue php/fechas_mes_dia       "php $T/php/fechas_mes_dia.php lal"
correr sigue php/fechas_mes_en_letra  "php $T/php/fechas_mes_en_letra.php lal"
correr sigue php/ruta_critica         "php $T/php/ruta_critica.php lal"
# (CDU) «ACCESO DENEGADO: <motivo>» de la base de ingreso (cuidado 46): cómo se lee la leyenda, el estado, el color y el resumen; ATC sin cambios
correr sigue php/acceso_denegado      "php $T/php/acceso_denegado.php lal"
correr sigue php/permisos_administracion "php $T/php/permisos_administracion.php lal"
# El hosting rechaza por un instante las conexiones que pasan de 20 nuevas por segundo: se espera y se intenta otra vez (api/helpers.php, Database::abrir)
correr sigue php/reintento            "php $T/php/reintento.php"
# La lectura de la base de ingreso (CDU, base 3_32): cada fecha dudosa se decide una vez (contra el día en que se guardó el Excel) y
# la celda que no cambió la conserva; la inducción, los cursos, la calificación (CDU) y «CANCELADO». Después, las decisiones de unos
# renglones con tres días de la carga distintos (cada uno en su proceso: la hora de las pruebas se fija una vez): deben salir iguales
correr sigue php/requisitos_lectura   "php $T/php/requisitos_lectura.php lal && \
  for p in lal; do d1=\$(AHORA='2026-12-04 10:00:00' php $T/php/requisitos_lectura.php \$p decisiones) && \
    d2=\$(AHORA='2026-12-13 10:00:00' php $T/php/requisitos_lectura.php \$p decisiones) && \
    d3=\$(AHORA='2027-06-15 10:00:00' php $T/php/requisitos_lectura.php \$p decisiones) && [ -n \"\$d1\" ] && [ \"\$d1\" = \"\$d2\" ] && [ \"\$d1\" = \"\$d3\" ] && \
    echo \"OK    \$p: las decisiones no dependen del día de la carga (4/dic, 13/dic, 15/jun)\" || { echo \"FALLA \$p: las decisiones cambian con el día de la carga\"; exit 1; }; done"
# PARIDAD caseta ↔ servidor de los requisitos (sin base de datos): estadoRequisitos/estadoCurso de accesos.html y estadoCurso de
# supervisor.html contra Requisitos::estado/curso, en CDU y en ATC
correr sigue php/requisitos_paridad   "node $T/pantalla/requisitos_paridad_test.mjs lal"
# La planta LAL (La Laguna): su nombre y sus propios números (carnet LAL-0001, IDs 20001, VLAL-0100; cuidado 50)
correr sigue pantalla/lal_planta      "con_botones con_plantas node $T/pantalla/lal_planta_test.js"
correr sigue api/documento_oficial    "con_documento con_plantas node $T/pantalla/api_documento_oficial_test.mjs"
correr sigue pantalla/documento_oficial "con_documento con_correccion con_botones con_plantas node $T/pantalla/documento_oficial_pantalla_test.js"
correr sigue pantalla/entrada_salida_auto "con_correccion con_botones con_plantas node $T/pantalla/entrada_salida_auto_pantalla_test.js"
# El control documental (fase 1, sólo LAL, cuidado 51): Administración da de alta a cada empresa con su cuenta y define los documentos
# que se piden; el proveedor registra a su personal y sube cada documento (foto o PDF); la revisión documental de AVBA lo aprueba,
# lo observa o lo rechaza con el motivo y la empresa recibe el aviso por correo (documental.html, proveedor.html)
correr sigue pantalla/admin_registra "con_plantas node $T/pantalla/admin_registra_pantalla_test.js"
# El resultado de cada lectura con las reglas de la planta: verde o rojo, sin botones, sin fotografías y con la pausa del mismo QR (cuidado 59)
correr sigue pantalla/caseta_simple "con_plantas node $T/pantalla/caseta_simple_pantalla_test.js"
correr sigue pantalla/caseta_autoriza "con_correccion con_plantas node $T/pantalla/caseta_autoriza_pantalla_test.js"
correr sigue pantalla/planta_caseta "con_plantas node $T/pantalla/planta_caseta_pantalla_test.js"
# La caseta días seguidos en la misma tableta (cuidados 4, 6, 9, 11, 52 y 59): la sesión que se alarga, la llave de subida, la hora mal puesta, quien entró sin internet
# cuando ya no podía y quien llega antes de las 06:30; en la pantalla, los avisos sobre la cámara, el QR que sigue enfrente y lo que no se pudo guardar
correr sigue api/caseta_firme "con_plantas node $T/pantalla/api_caseta_firme_test.mjs"
correr sigue pantalla/caseta_avisos "con_plantas node $T/pantalla/caseta_avisos_pantalla_test.js"
correr sigue pantalla/caseta_quien "con_plantas node $T/pantalla/caseta_quien_pantalla_test.js"
# …y la página: abre sin internet (sw-caseta.js) y se recarga sola cuando se publica otra versión
correr sigue pantalla/caseta_sin_internet "con_plantas node $T/pantalla/caseta_sin_internet_pantalla_test.js"
correr sigue pantalla/caseta_corta "con_plantas node $T/pantalla/caseta_corta_pantalla_test.js"
correr sigue pantalla/caseta_a_medias "con_plantas node $T/pantalla/caseta_a_medias_pantalla_test.js"
correr sigue api/documental           "con_plantas node $T/pantalla/api_documental_test.mjs"
correr sigue pantalla/documental      "con_plantas node $T/pantalla/documental_pantalla_test.js"
# La fase 2: cada persona registrada recibe su carnet «LAL-0001» y entra a la base del personal con sus documentos; la caseta le niega
# la ENTRADA mientras le falte algo (en rojo, «DOCUMENTOS: NO PUEDE ENTRAR») y, aprobado todo, su mismo carnet entra; el proveedor
# imprime los carnets de su empresa
correr sigue api/documental_carnets   "con_plantas node $T/pantalla/api_documental_carnets_test.mjs"
correr sigue pantalla/documental_carnets "con_botones con_plantas node $T/pantalla/documental_carnets_pantalla_test.js"
# Las invitaciones (LAL, cuidado 51): quien invita escribe el correo y el nombre de la empresa; se crean su empresa y su cuenta y le llegan
# por correo su usuario y su contraseña (documental.html → «Invitaciones»), con un servidor de correo de prueba
correr sigue api/documental_invitacion "con_plantas node $T/pantalla/api_documental_invitacion_test.mjs"
correr sigue pantalla/documental_invitacion "con_plantas node $T/pantalla/documental_invitacion_pantalla_test.js"
# El administrador de la planta (LAL, cuidado 51): da de alta empresas, sube sus documentos o marca «sí cumple» sin el archivo
correr sigue api/documental_planta    "con_plantas node $T/pantalla/api_documental_planta_test.mjs"
correr sigue pantalla/documental_planta "con_plantas node $T/pantalla/documental_planta_pantalla_test.js"
# El QR de cada persona (LAL, cuidado 51): con su nombre y su puesto, y nunca pasa a otra persona
correr sigue api/documental_qr        "con_plantas node $T/pantalla/api_documental_qr_test.mjs"
# La lectura automática de los documentos con Gemini (LAL, cuidado 51), con un Gemini de prueba (gemini_falso.mjs)
correr sigue api/documental_ia        "con_plantas node $T/pantalla/api_documental_ia_test.mjs"
correr sigue pantalla/documental_ia   "con_plantas node $T/pantalla/documental_ia_pantalla_test.js"
# El apartado de Gemini (gemini.html): la clave, el modelo de la lista de Google (el básico por omisión), probar, el límite y la alerta
correr sigue api/gemini               "con_plantas node $T/pantalla/api_gemini_test.mjs"
correr sigue pantalla/gemini          "con_plantas node $T/pantalla/gemini_pantalla_test.js"
# Cuánto se lleva gastado en leer (cuidado 69): cada petición apuntada en pesos, el límite al mes y que el mismo archivo no se pague dos veces
correr sigue api/gasto_lectura        "con_plantas node $T/pantalla/api_gasto_lectura_test.mjs"
# Gastar lo menos posible (cuidado 73): el económico primero, el preciso sólo si no bastó, el SUA en PDF con letras sin costo, y cuánto se ahorra
correr sigue api/gastar_menos         "con_plantas node $T/pantalla/api_gastar_menos_test.mjs"
# La lista de un SUA en PDF, leída por la plataforma: con programas distintos, trampas y archivos hechos para tumbar el servidor (tests/referencia/pdf)
correr sigue php/lector_pdf           "php $T/php/lector_pdf.php"
# Lo que se hace con lo leído (nombres, valores médicos, fechas), sin leer nada; y los huecos que encontró la revisión del 30/12/2026
correr sigue php/lectura_casos        "php $T/php/lectura_casos.php"
correr sigue api/documental_huecos    "con_plantas node $T/pantalla/api_documental_huecos_test.mjs"
# El correo de lo que está por vencer (cuidado 70): uno al día por empresa, cuándo sale, qué dice y a quién no
correr sigue api/vencimientos         "con_plantas node $T/pantalla/api_vencimientos_test.mjs"
correr sigue api/lectura_decide       "con_plantas node $T/pantalla/api_lectura_decide_test.mjs"
correr sigue api/otra_planta          "PLANTAS='atc lal' con_plantas node $T/pantalla/api_otra_planta_test.mjs"
correr sigue pantalla/documental_ventanas "con_plantas node $T/pantalla/documental_ventanas_pantalla_test.js"
# El corte de LAL (cuidado 4): día de 07:00 a 19:00 y noche de 19:00 a 07:00, con quien entra desde media hora antes, y la cuenta única del guardia
correr nueva php/turnos              "php $T/php/turnos.php"
correr sigue api/turno_por_hora       "con_plantas node $T/pantalla/api_turno_por_hora_test.mjs"
# La base de personal por empresa (LAL, cuidado 54): la hoja que revisa la persona de la planta (apto SÍ o NO, por empresa, con su correo), quién
# entra y quién no, y los QR de cada empresa a su correo (con un servidor de correo de prueba)
correr sigue api/base_empresas        "con_plantas node $T/pantalla/api_base_empresas_test.mjs"
correr sigue pantalla/base_empresas   "con_plantas node $T/pantalla/base_empresas_pantalla_test.js"
# La hoja de Google y la plataforma, cada una con lo de la otra (el script de base-empresas.html sobre una hoja simulada)
correr sigue api/base_hoja            "con_plantas node $T/pantalla/api_base_hoja_test.mjs"
# La nómina (cuidado 60): el personal de AVBA con el mismo QR de «Personal por empresa»; la caseta cuenta sus días y con ellos se le paga
correr sigue api/nomina_un_qr         "con_plantas node $T/pantalla/api_nomina_un_qr_test.mjs"
correr sigue pantalla/nomina_un_qr    "con_plantas node $T/pantalla/nomina_un_qr_pantalla_test.js"
# Las páginas sueltas (lo que salió al revisarlas el 29/12/2026): el supervisor con las constancias DC-3 aprobadas, «LAL-0001» en el servicio médico, la sesión
# sólo en el encabezado, lo que se omite y la nómina, los carnets y los QR sin quien ya no entra, y cómo se ven sus pantallas
correr sigue api/otras_paginas        "con_plantas node $T/pantalla/api_otras_paginas_test.mjs"
correr sigue pantalla/otras_paginas   "con_plantas node $T/pantalla/otras_paginas_pantalla_test.js"
# LA LAGUNA, de punta a punta (cuidado 61): la invitación, los documentos, la lectura con Gemini, la aprobación y la caseta, con las reglas de verdad
correr sigue pantalla/documentos_deciden "con_plantas node $T/pantalla/documentos_deciden_pantalla_test.js"
# El aspecto de noche con el paisaje (cuidado 62): se lee, nada escondido se asoma, al imprimir sale en blanco y el PDF sigue en claro
correr sigue pantalla/noche          "con_plantas node $T/pantalla/noche_pantalla_test.js"
# La lista de La Laguna y que cada persona venga en el SUA y en la carta responsiva (cuidado 64), con un Gemini de prueba
correr sigue api/lista_personal      "con_plantas node $T/pantalla/api_lista_personal_test.mjs"
# El personal extranjero (LAL, cuidado 74): con la casilla no se le pide la INE ni venir en el SUA, sino su pasaporte o visa y su póliza de seguro vigente; y lo que la haría abrir la puerta por error
correr sigue api/extranjeros         "con_plantas node $T/pantalla/api_extranjeros_test.mjs"
correr sigue pantalla/lista_personal "con_plantas node $T/pantalla/lista_personal_pantalla_test.js"
correr sigue pantalla/extranjeros    "con_plantas node $T/pantalla/extranjeros_pantalla_test.js"
# Las empresas subcontratadas (cuidado 65): cada una con sus documentos y su gente; la de la subcontratada necesita lo de las dos
correr sigue api/subcontratos        "con_plantas node $T/pantalla/api_subcontratos_test.mjs"
correr sigue pantalla/subcontratos   "con_plantas node $T/pantalla/subcontratos_pantalla_test.js"
# El aviso de privacidad (cuidado 66): la empresa lo lee y lo acepta la primera vez que entra; antes no ve ni sube nada
correr sigue api/privacidad          "con_plantas node $T/pantalla/api_privacidad_test.mjs"
correr sigue pantalla/privacidad     "con_plantas node $T/pantalla/privacidad_pantalla_test.js"
# Los documentos médicos (cuidado 67): sólo los abre y los decide el servicio médico de Quantum; la lectura copia y las sugerencias salen de reglas del servidor
correr sigue api/medicos_quantum     "con_plantas node $T/pantalla/api_medicos_test.mjs"
correr sigue pantalla/medicos_quantum "con_plantas node $T/pantalla/medicos_pantalla_test.js"
# Al terminar el proyecto de una empresa (cuidado 68): se eliminan sus documentos y quedan los registros, como promete el aviso de privacidad; el registro en Excel
correr sigue api/fin_proyecto        "con_plantas node $T/pantalla/api_fin_proyecto_test.mjs"
correr sigue pantalla/fin_proyecto   "con_plantas node $T/pantalla/fin_proyecto_pantalla_test.js"
# El área de pruebas del cliente (cuidado 63): aparte de la planta, con su clave, el recorrido completo, sin correos y «Empezar de nuevo»
correr sigue pantalla/area_pruebas   "con_plantas node $T/pantalla/area_pruebas_pantalla_test.js"
correr sigue pantalla/area_mi_empresa "con_plantas node $T/pantalla/area_mi_empresa_pantalla_test.js"
# Una planta recién instalada, sin tablas: cada acción de la API, en las tres plantas
correr sigue api/planta_vacia         "PLANTAS=lal con_plantas node $T/pantalla/api_planta_vacia_test.mjs LAL"

rm -f "$SALIDA"; echo
[ $HECHAS -gt 0 ] || { echo "No hay pruebas con ese nombre"; exit 1; }
[ $FALLAS -eq 0 ] && echo "══ LAL: $HECHAS PRUEBAS, TODAS PASARON ══" || echo "══ LAL: $FALLAS DE $HECHAS PRUEBAS FALLARON ══"
exit $FALLAS
