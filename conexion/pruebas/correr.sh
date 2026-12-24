#!/usr/bin/env bash
# ════════════════════════════════════════════════════════════════════
#  Las pruebas de lo que UNE a las plantas (las cuentas de quien ve varias, entrar directo a la planta de cada quien, instalar una
#  planta nueva, la app de cada una), en LOCAL: en una copia de todas las plantas (/tmp/ca-lab-conexion), cada una montada desde SU
#  proyecto en su carpeta del mismo dominio (plantas.sh, localhost:8796), con bases de prueba (ca_prueba…) y cuentas inventadas.
#
#  Uso (desde la raíz):   bash conexion/pruebas/correr.sh [filtro]      · varias a la vez: bash herramientas/probar.sh conexion
#  Córrelas cuando cambie algo de conexion/iguales.txt, el inicio de sesión o las cuentas de cualquier planta.
# ════════════════════════════════════════════════════════════════════
set -u -o pipefail
cd "$(dirname "$0")/../.."
RAIZ=$(pwd)
T=$RAIZ/conexion/pruebas
FILTRO=${1:-}

# ── El laboratorio: una copia de todas las plantas y de estas pruebas ──
if [ -z "${CA_LAB:-}" ]; then
  LAB=${CA_LAB_DIR:-/tmp/ca-lab-conexion}
  . $T/dependencias.sh; armar_laboratorio "$RAIZ/plantas" "$LAB" || exit 1
  rsync -a --delete "$RAIZ/conexion/" "$LAB/conexion/"
  CA_LAB="$LAB" exec bash "$LAB/conexion/pruebas/correr.sh" "$@"
fi

FALLAS=0; HECHAS=0; SALIDA=$(mktemp)
correr() {   # nueva | sigue (siempre bases limpias: plantas.sh), nombre, comando
  [ -n "$FILTRO" ] && { if [ -n "${CA_EXACTA:-}" ]; then [ "$2" = "$FILTRO" ] || return; else [[ "$2" == *"$FILTRO"* ]] || return; fi; }
  HECHAS=$((HECHAS + 1)); echo; echo "━━━ $2"
  local r n; eval "$3" 2>&1 | tee "$SALIDA"; r=$?; n=$(grep -cE '^ *(OK|✔)' "$SALIDA")
  # Una prueba que no comprobó nada también falla (p. ej. un archivo que ya no está)
  if [ $r -eq 0 ] && [ "$n" -gt 0 ]; then echo "→ $2: bien ($n comprobaciones)"
  else [ $r -eq 0 ] && echo "FALLA no comprobó nada"; echo "→ $2: FALLÓ"; FALLAS=$((FALLAS + 1)); fi
}
# Levanta las plantas (PLANTAS="atc cdu" por omisión: planta.env) y corre el guion desde la carpeta de una de ellas
con_plantas() { bash $T/plantas.sh > /tmp/ca-plantas.log 2>&1 || { cat /tmp/ca-plantas.log; return 1; }; ( cd "$RAIZ/plantas/${DESDE:-cdu}" && "$@" ); local r=$?; bash $T/plantas.sh parar; return $r; }

correr sigue api/cdu_instalar         "con_plantas node $T/pantalla/cdu_instalar_test.mjs"
# Cada quien entra a SU planta sin elegir: el inicio de sesión reconoce la planta de la cuenta; usuarios únicos entre plantas
correr sigue api/plantas_login        "con_plantas node $T/pantalla/api_plantas_login_test.mjs"
correr sigue pantalla/plantas_login   "con_plantas node $T/pantalla/plantas_login_pantalla_test.js"
# Una misma cuenta del cliente (o del personal de AVBA) que ve varias plantas: «Plantas que puede ver» (api/CuentasPlantas.php)
correr sigue api/multiplanta          "con_plantas node $T/pantalla/api_multiplanta_test.mjs"
correr sigue pantalla/multiplanta     "con_plantas node $T/pantalla/multiplanta_pantalla_test.js"
# Administración AVBA brinca de una planta a otra (vive en ATC, ve «todas»), las cuentas que ya había se unen, y una planta nueva se descubre sola
correr sigue api/admin_plantas        "PLANTAS='atc cdu tmz' con_plantas node $T/pantalla/api_admin_plantas_test.mjs"
correr sigue pantalla/admin_plantas   "PLANTAS='atc cdu tmz' con_plantas node $T/pantalla/admin_plantas_pantalla_test.js"
# El menú de las plantas: lo que abre la dirección corta, gestion.avba.com.mx/controlaccesos/ (plantas/atc/plantas.php)
correr sigue pantalla/menu_plantas    "PLANTAS='atc cdu tmz' con_plantas node $T/pantalla/menu_plantas_pantalla_test.js"
# Quien nunca ha entrado y abre la dirección de una planta llega al menú de las plantas; quien ya entró, a la suya
correr sigue pantalla/primera_vez     "PLANTAS='atc cdu tmz' con_plantas node $T/pantalla/primera_vez_pantalla_test.js"
# La app propia de CDU («AVBA CDU»): sólo CDU, lee el QR con la página y sus actualizaciones van aparte de las de ATC
correr sigue pantalla/app_cdu         "con_plantas node $T/pantalla/app_cdu_pantalla_test.js"
# Las cuentas de TMZ desde ATC (el guardia, el proveedor, la empresa invitada) y su app («AVBA TMZ»)
correr sigue pantalla/app_tmz         "PLANTAS='atc tmz' DESDE=tmz con_plantas node $T/pantalla/app_tmz_pantalla_test.js"

rm -f "$SALIDA"; echo
[ $HECHAS -gt 0 ] || { echo "No hay pruebas con ese nombre"; exit 1; }
[ $FALLAS -eq 0 ] && echo "══ CONEXIÓN: $HECHAS PRUEBAS, TODAS PASARON ══" || echo "══ CONEXIÓN: $FALLAS DE $HECHAS PRUEBAS FALLARON ══"
exit $FALLAS
