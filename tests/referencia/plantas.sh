#!/usr/bin/env bash
# ════════════════════════════════════════════════════════════════════
#  Las DOS plantas en el mismo dominio, como en el hosting (para las pruebas de CDU):
#    http://localhost:8796/controlaccesos/       → ATC (base ca_prueba)
#    http://localhost:8796/controlaccesos-cdu/   → CDU (base ca_prueba_cdu, lee QR)
#  Cada carpeta es una copia de esta rama (sin .git, mobile ni tests) con su propio config/config.php,
#  igual que en public_html. La carpeta dice cuál planta es (api/Planta.php, js/planta.js).
#
#  Con PLANTAS_TMZ=1, también la tercera: …/controlaccesos-tmz/ → TMZ (base ca_prueba_tmz, Quantum Tamazunchale).
#
#  Uso:  bash tests/referencia/plantas.sh          prepara las bases y las copias y levanta el servidor
#        bash tests/referencia/plantas.sh parar    lo apaga
# ════════════════════════════════════════════════════════════════════
set -u
cd "$(dirname "$0")/../.."
RAIZ=$(pwd)
DIR=/tmp/ca-plantas
PUERTO=${PUERTO_PLANTAS:-8796}
PID=/tmp/ca-plantas-$PUERTO.pid
MYSQL_ROOT=${MYSQL_ROOT:-"mysql -uroot"}

if [ "${1:-}" = parar ]; then
  [ -f $PID ] && kill "$(cat $PID)" 2>/dev/null
  rm -f $PID
  exit 0
fi

# ── Las dos bases, limpias: ca_prueba (ATC, la de todas las pruebas) y ca_prueba_cdu ──────
$MYSQL_ROOT <<'SQL' || { echo "No se pudo entrar a MariaDB como root"; exit 1; }
DROP DATABASE IF EXISTS ca_prueba;
CREATE DATABASE ca_prueba CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
DROP DATABASE IF EXISTS ca_prueba_cdu;
CREATE DATABASE ca_prueba_cdu CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
DROP DATABASE IF EXISTS ca_prueba_tmz;
CREATE DATABASE ca_prueba_tmz CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS 'prueba'@'127.0.0.1' IDENTIFIED BY 'prueba';
GRANT ALL ON ca_prueba.* TO 'prueba'@'127.0.0.1';
GRANT ALL ON ca_prueba_cdu.* TO 'prueba'@'127.0.0.1';
GRANT ALL ON ca_prueba_tmz.* TO 'prueba'@'127.0.0.1';
FLUSH PRIVILEGES;
SQL
CARPETAS="controlaccesos controlaccesos-cdu"; BASES="ca_prueba ca_prueba_cdu"
if [ "${PLANTAS_TMZ:-}" = 1 ]; then CARPETAS="$CARPETAS controlaccesos-tmz"; BASES="$BASES ca_prueba_tmz"; else rm -rf $DIR/controlaccesos-tmz; fi
for base in $BASES; do
  mysql -uprueba -pprueba -h127.0.0.1 $base < sql/esquema-inicial.sql || exit 1
  mysql -uprueba -pprueba -h127.0.0.1 $base < tests/referencia/sembrar-cuentas.sql || exit 1
done

# ── Las dos carpetas ─────────────────────────────────────────────────
[ -f vendor/autoload.php ] || composer install --no-interaction --no-progress -q
for carpeta in $CARPETAS; do
  mkdir -p $DIR/$carpeta
  rsync -a --delete --exclude .git --exclude mobile --exclude tests --exclude node_modules --exclude /vendor \
        --exclude /config/config.php --exclude '/uploads/accesos/*/' "$RAIZ/" $DIR/$carpeta/
  ln -sfn "$RAIZ/vendor" $DIR/$carpeta/vendor
  mkdir -p $DIR/$carpeta/uploads/accesos
  base=ca_prueba; [ $carpeta = controlaccesos-cdu ] && base=ca_prueba_cdu; [ $carpeta = controlaccesos-tmz ] && base=ca_prueba_tmz
  cat > $DIR/$carpeta/config/config.php <<PHP
<?php
// Configuración LOCAL de prueba de la carpeta $carpeta (la crea tests/referencia/plantas.sh)
define('DB_HOST', '127.0.0.1');
define('DB_NAME', '$base');
define('DB_USER', 'prueba');
define('DB_PASS', 'prueba');
define('CLAVE_INSTALACION', 'clave-local-prueba');
define('TOKEN_TTL', 43200);
define('SITE_URL', 'http://localhost:$PUERTO/$carpeta');
define('UPLOAD_DIR', __DIR__ . '/../uploads/');
define('MODO_PRUEBAS', true);
date_default_timezone_set('America/Mexico_City');
PHP
done

# ── El servidor ──────────────────────────────────────────────────────
if ! curl -s -o /dev/null "http://localhost:$PUERTO/controlaccesos/index.html"; then
  # Varios procesos, como el hosting: dos peticiones a la vez corren a la vez (p. ej. dos cargas que ponen IDs)
  PHP_CLI_SERVER_WORKERS=4 php -S localhost:$PUERTO -t $DIR > /tmp/ca-php-$PUERTO.log 2>&1 &
  echo $! > $PID
  for i in 1 2 3 4 5 6 7 8 9 10; do curl -s -o /dev/null "http://localhost:$PUERTO/controlaccesos/index.html" && break; sleep 0.3; done
fi
echo "Plantas listas en http://localhost:$PUERTO/ ($CARPETAS)"
