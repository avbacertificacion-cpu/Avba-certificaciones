#!/usr/bin/env bash
# ════════════════════════════════════════════════════════════════════
#  Varias plantas en el mismo dominio, como en el hosting, cada una desde SU proyecto (plantas/<clave>):
#    http://localhost:8796/controlaccesos/       → ATC (base ca_prueba)
#    http://localhost:8796/controlaccesos-cdu/   → CDU (base ca_prueba_cdu)
#    http://localhost:8796/controlaccesos-lal/   → LAL (base ca_prueba_lal)
#  Cada carpeta es una copia de lo que publica esa planta (sin pruebas ni documentos) con su propio config/config.php, igual que en
#  public_html. La carpeta dice cuál planta es (api/Planta.php, js/planta.js).
#
#  Qué plantas se levantan: PLANTAS="atc cdu lal" (por omisión, las de tests/referencia/planta.env).
#
#  Uso:  bash tests/referencia/plantas.sh          prepara las bases y las copias y levanta el servidor
#        bash tests/referencia/plantas.sh parar    lo apaga
# ════════════════════════════════════════════════════════════════════
set -u
T=$(cd "$(dirname "$0")" && pwd); RAIZ=$(cd "$T/../.." && pwd)
# Dónde están los proyectos de las plantas: junto a éste o, desde conexion/pruebas, en plantas/
[ -d "$RAIZ/plantas" ] && PROYECTOS=$RAIZ/plantas || PROYECTOS=$(dirname "$RAIZ")
. $T/planta.env; . $T/dependencias.sh
DIR=/tmp/ca-plantas
PUERTO=${PUERTO_PLANTAS:-8796}
PID=/tmp/ca-plantas-$PUERTO.pid
MYSQL_ROOT=${MYSQL_ROOT:-"mysql -uroot"}

if [ "${1:-}" = parar ]; then
  [ -f $PID ] && kill "$(cat $PID)" 2>/dev/null
  rm -f $PID
  exit 0
fi
PLANTAS=${PLANTAS:-$PLANTAS_PRUEBA}

base_de() { [ "$1" = atc ] && echo ca_prueba || echo "ca_prueba_$1"; }
carpeta_de() { [ "$1" = atc ] && echo controlaccesos || echo "controlaccesos-$1"; }

# ── Las bases, limpias (también las de las plantas que no se levantan: que nada quede de la prueba anterior) ──
{ echo "CREATE USER IF NOT EXISTS 'prueba'@'127.0.0.1' IDENTIFIED BY 'prueba';"
  for p in atc cdu lal $PLANTAS; do b=$(base_de $p)
    echo "DROP DATABASE IF EXISTS $b; CREATE DATABASE $b CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; GRANT ALL ON $b.* TO 'prueba'@'127.0.0.1';"
  done; echo "FLUSH PRIVILEGES;"; } | $MYSQL_ROOT || { echo "No se pudo entrar a MariaDB como root"; exit 1; }

# ── Las carpetas ─────────────────────────────────────────────────────
mkdir -p $DIR
for c in $DIR/controlaccesos*; do [ -d "$c" ] || continue; case " $(for p in $PLANTAS; do carpeta_de $p; done | tr '\n' ' ') " in *" $(basename $c) "*) ;; *) rm -rf "$c" ;; esac; done
for p in $PLANTAS; do
  P=$PROYECTOS/$p; C=$DIR/$(carpeta_de $p); B=$(base_de $p)
  [ -f "$P/api/index.php" ] || { echo "No está el proyecto de la planta $p ($P)"; exit 1; }
  mysql -uprueba -pprueba -h127.0.0.1 $B < "$P/sql/esquema-inicial.sql" || exit 1
  mysql -uprueba -pprueba -h127.0.0.1 $B < $T/sembrar-cuentas.sql || exit 1
  # «admin» (Administración AVBA) ve todas las plantas, como en el sitio: su cuenta vive en ATC y en las demás es su copia (api/CuentasPlantas.php).
  # Sin ATC entre las que se levantan, es sólo de esa planta
  SIN_ATC=1; case " $PLANTAS " in *" atc "*) SIN_ATC= ;; esac
  [ -n "$SIN_ATC" ] || mysql -uprueba -pprueba -h127.0.0.1 $B -e "INSERT INTO cuentas_plantas (usuario_id, plantas, origen, origen_id, revisado, actualizado)
    SELECT id, 'todas', '$([ $p = atc ] || echo atc)', $([ $p = atc ] && echo NULL || echo id), NOW(), NOW() FROM usuarios WHERE usuario = 'admin'" || exit 1
  mkdir -p $C
  rsync -a --delete --exclude /tests --exclude /docs --exclude /sql --exclude /CLAUDE.md --exclude /.gitignore --exclude /composer.json --exclude /composer.lock --exclude /config/config.example.php \
        --exclude node_modules --exclude /vendor --exclude /config/config.php --exclude '/uploads/accesos/*/' "$P/" $C/ || exit 1
  poner_vendor "$P" $C || exit 1
  mkdir -p $C/uploads/accesos
  cat > $C/config/config.php <<PHP
<?php
// Configuración LOCAL de prueba de la planta $p (la crea tests/referencia/plantas.sh)
define('DB_HOST', '127.0.0.1');
define('DB_NAME', '$B');
define('DB_USER', 'prueba');
define('DB_PASS', 'prueba');
define('CLAVE_INSTALACION', 'clave-local-prueba');
define('TOKEN_TTL', 43200);
define('SITE_URL', 'http://localhost:$PUERTO/$(carpeta_de $p)');
define('UPLOAD_DIR', __DIR__ . '/../uploads/');
define('MODO_PRUEBAS', true);
define('SIN_AVISO_PRIVACIDAD', true);   // cuidado 66: las pruebas entran al portal sin pasar por el aviso; las del aviso quitan este renglón
date_default_timezone_set('America/Mexico_City');
PHP
done

# ── El servidor ──────────────────────────────────────────────────────
UNA=$(carpeta_de ${PLANTAS%% *})
if ! curl -s -o /dev/null "http://localhost:$PUERTO/$UNA/index.html"; then
  # Varios procesos, como el hosting: dos peticiones a la vez corren a la vez (p. ej. dos cargas que ponen IDs)
  PHP_CLI_SERVER_WORKERS=4 php -S localhost:$PUERTO -t $DIR > /tmp/ca-php-$PUERTO.log 2>&1 &
  echo $! > $PID
  for i in 1 2 3 4 5 6 7 8 9 10; do curl -s -o /dev/null "http://localhost:$PUERTO/$UNA/index.html" && break; sleep 0.3; done
fi
echo "Plantas listas en http://localhost:$PUERTO/ ($PLANTAS)"
