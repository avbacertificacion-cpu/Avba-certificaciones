#!/usr/bin/env bash
# Las pruebas de una planta, varias a la vez (cada trabajador con su copia, sus puertos y sus bases):
#   bash herramientas/probar.sh cdu                          todas las de CDU (tests/referencia/correr.sh de su proyecto)
#   bash herramientas/probar.sh cdu api/pagos pantalla/pagos sólo ésas (por su nombre, completo o una parte)
#   bash herramientas/probar.sh conexion                     las de la conexión entre plantas (conexion/pruebas)
#   bash herramientas/probar.sh todas                        las de todas las plantas y las de la conexión
# TRABAJADORES=4 (por omisión). Lo que escribe cada prueba queda en /tmp/ca-pruebas/<planta>/<prueba>.log
# TANDA=1 (2, 3…): otra corrida al mismo tiempo que ésta, con sus propios puertos, bases y carpetas (/tmp/ca-pruebas/<planta>-1)
# Una sola, sin tantas copias: desde su carpeta, bash tests/referencia/correr.sh api/pagos
set -u
cd "$(dirname "$0")/.."; R=$(pwd)
P=${1:-}; shift || true
if [ "$P" = todas ]; then
  mal=0; for x in $(ls plantas) conexion; do bash herramientas/probar.sh "$x" || mal=1; done; exit $mal
fi
# Dónde está el guion de sus pruebas, dentro de la copia: el de la planta, o el de la conexión
if [ "$P" = conexion ]; then G=conexion/pruebas/correr.sh; else G=plantas/$P/tests/referencia/correr.sh; fi
[ -n "$P" ] && [ -f "$R/$G" ] || { echo "Uso: bash herramientas/probar.sh <$(ls plantas | tr '\n' '|')conexion|todas> [prueba …]"; exit 1; }
TANDA=${TANDA:-0}; [ "$TANDA" = 0 ] && OUT=/tmp/ca-pruebas/$P || OUT=/tmp/ca-pruebas/$P-$TANDA; rm -rf "$OUT"; mkdir -p "$OUT"
. "$(ls "$R"/plantas/*/tests/referencia/dependencias.sh | head -1)"

# Las pruebas que hay (los renglones «correr …» del guion); las más tardadas primero, si se sabe cuánto tardaron la vez pasada
TIEMPOS=/tmp/ca-pruebas/tiempos-$P
sed -nE 's/^correr +(nueva|sigue) +([^ ]+) .*/\2/p' "$R/$G" > "$OUT/todas"
if [ $# -gt 0 ]; then for f in "$@"; do grep -F -- "$f" "$OUT/todas"; done | awk '!v[$0]++' > "$OUT/cola"; else cp "$OUT/todas" "$OUT/cola"; fi
[ -s "$TIEMPOS" ] && awk 'NR==FNR{t[$1]=$2;next}{print (($1 in t)?t[$1]:999)"\t"$1}' "$TIEMPOS" "$OUT/cola" | sort -k1,1nr -s | cut -f2 > "$OUT/cola2" && mv "$OUT/cola2" "$OUT/cola"
N=$(wc -l < "$OUT/cola"); [ "$N" -gt 0 ] || { echo "No hay pruebas con ese nombre"; exit 1; }
W=${TRABAJADORES:-4}; [ "$W" -gt "$N" ] && W=$N
echo "$P: $N pruebas, $W a la vez · $OUT"; : > "$OUT/resumen"; : > "$OUT/tiempos"

trabajador() {
  local n=$1 L=/tmp/ca-lab-$P-$1 p4=$((9000+$1*20+4)) p6=$((9000+$1*20+6)) b=ca_t$1x t f s r
  armar_laboratorio "$R/plantas" "$L" || return 1
  [ -d "$R/conexion" ] && rsync -a --delete "$R/conexion/" "$L/conexion/"
  # Sus propios puertos, bases y carpetas (los de una prueba suelta son 8794, 8796, ca_prueba, /tmp/ca-plantas y 25xx)
  grep -rlE "8794|8796|ca-plantas|ca_prueba|ca_limitada|ca-php-|PUERTO_SMTP" "$L"/plantas/*/tests/referencia "$L/conexion" --include=*.mjs --include=*.js --include=*.sh --include=*.sql --include=*.py --include=*.php 2>/dev/null | xargs -r sed -i \
    -e "s/PUERTO_SMTP = 25\([0-9][0-9]\)/PUERTO_SMTP = $((220+n%100))\1/" -e "s/8794/$p4/g" -e "s/8796/$p6/g" -e "s#/tmp/ca-plantas#/tmp/ca-plantas-t$n#g" -e "s/ca_prueba/$b/g" -e "s/ca_limitada/ca_lim$n/g"
  while :; do
    t=$(flock "$OUT/llave" bash -c "head -1 '$OUT/cola'; sed -i 1d '$OUT/cola'"); [ -z "$t" ] && break
    f="$OUT/$(echo "$t" | tr / _).log"; s=$(date +%s)
    CA_LAB="$L" CA_EXACTA=1 timeout 600 bash "$L/$G" "$t" > "$f" 2>&1; r=$?
    pkill -f "localhost:$p4 " 2>/dev/null; pkill -f "localhost:$p6 " 2>/dev/null
    s=$(( $(date +%s) - s )); echo "$t $s" >> "$OUT/tiempos"
    if [ $r = 0 ]; then echo "BIEN $t ${s}s"; else echo "MAL  $t ${s}s ($f)"; fi | tee -a "$OUT/resumen" | grep --line-buffered '^MAL'
  done
}
for n in $(seq 1 "$W"); do trabajador "$((TANDA * 10 + n))" & done; wait
{ cat "$OUT/tiempos"; [ -f "$TIEMPOS" ] && awk 'FILENAME==ARGV[1]{v[$1]=1;next}!($1 in v)' "$OUT/tiempos" "$TIEMPOS"; } > "$TIEMPOS.nuevo"; mv -f "$TIEMPOS.nuevo" "$TIEMPOS"
B=$(grep -c '^BIEN' "$OUT/resumen"); M=$(grep -c '^MAL' "$OUT/resumen")
echo "$P: $B bien, $M mal de $N"; [ "$M" = 0 ] && [ "$B" = "$N" ]
