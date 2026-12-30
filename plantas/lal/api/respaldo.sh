#!/bin/bash
# EL RESPALDO DIARIO de la base de La Laguna (cuidado 71). El hosting guarda una copia por semana (los miércoles): una falla en martes se llevaría seis días de documentos aprobados,
# y sin ellos la caseta no deja pasar a nadie. Lo corre cada madrugada la tarea programada del hosting (hPanel → Avanzado → Cron Jobs):
#   bash ~/domains/gestion.avba.com.mx/public_html/controlaccesos-lal/api/respaldo.sh
# Deja ~/avba-privado/respaldos-controlaccesos-lal/AAAA-MM-DD.sql.gz (fuera del sitio; sólo la cuenta del hosting la lee) y conserva los últimos 14 días. No toca nada de la planta.
# (No vive en config/: al publicar, de esa carpeta sólo se sube su candado. Desde internet no se abre: .htaccess de la planta, «.sh».)
set -euo pipefail
umask 077
AQUI=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
D=${RESPALDOS:-$HOME/avba-privado}/respaldos-$(basename "$(dirname "$AQUI")")
DIAS=14
mkdir -p "$D"
C=$(mktemp); trap 'rm -f "$C"' EXIT
# La contraseña va en un archivo que sólo dura este momento: en la orden la vería cualquiera que liste los procesos
B=$(php -r 'require $argv[1]; $q = fn($t) => "\"" . addcslashes($t, "\\\"") . "\""; file_put_contents($argv[2], "[client]\nhost=" . $q(DB_HOST) . "\nuser=" . $q(DB_USER) . "\npassword=" . $q(DB_PASS) . "\n"); echo DB_NAME;' "$AQUI/../config/config.php" "$C")
F=$D/$(TZ=America/Mexico_City date +%F).sql.gz
mysqldump --defaults-extra-file="$C" --single-transaction --quick --no-tablespaces --default-character-set=utf8mb4 "$B" | gzip -9 > "$F.parte"
# Sólo cuenta si quedó completa: la última línea lo dice
if gzip -t "$F.parte" && zcat "$F.parte" | tail -c 300 | grep -q 'Dump completed'; then mv -f "$F.parte" "$F"; else echo "El respaldo quedó incompleto: $F.parte" >&2; exit 1; fi
ls -1 "$D"/*.sql.gz | sort | head -n -$DIAS | while read -r v; do rm -f "$v"; done
echo "$(TZ=America/Mexico_City date '+%F %H:%M') $(basename "$F") $(stat -c %s "$F") bytes, $(ls -1 "$D"/*.sql.gz | wc -l) copias" | tee -a "$D/respaldos.log"
