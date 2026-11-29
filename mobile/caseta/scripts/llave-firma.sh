#!/bin/bash
# ══════════════════════════════════════════════════════════════════════════════════════
#  La llave de firma de la app «AVBA Control de Accesos» (la usa .github/workflows/app-caseta.yml)
#
#  Con esta llave se firma cada versión de la app. Si se pierde, la versión siguiente NO se
#  instala encima de la que ya tienen los teléfonos: habría que desinstalar la app y se perdería
#  lo guardado en cada equipo (registros sin subir y fotos). Por eso:
#    · La caché de GitHub (de donde llega firma-prueba.jks) es sólo un atajo: GitHub la borra a
#      los 7 días sin usarla.
#    · La copia duradera está en el servidor, en una carpeta privada (fuera de public_html:
#      ~/avba-privado/control-accesos-firma) y cifrada. Este guion la comprueba en cada
#      compilación, la crea si falta y de ahí recupera la llave cuando la caché ya no la tiene.
#    · NUNCA crea una llave nueva: si no consigue la de siempre (la de la huella
#      AVBA_HUELLA_FIRMA), se detiene con un mensaje claro y no se compila.
#
#  Corre en mobile/caseta. Necesita: AVBA_HUELLA_FIRMA, SSH_HOST, SSH_PORT, SSH_USERNAME,
#  SSHPASS (la contraseña SSH) y, opcional, FRASE_PROPIA. Deja la llave en ./firma-prueba.jks
#  (git la ignora: *.jks) y su ruta en AVBA_FIRMA_PRUEBA para Gradle.
#  Prueba, con un servidor simulado: bash mobile/caseta/scripts/probar-llave-firma.sh
# ══════════════════════════════════════════════════════════════════════════════════════

# sshpass viene en las máquinas de GitHub (Ubuntu 24.04 y 26.04); por si un día falta
command -v sshpass > /dev/null || { sudo apt-get update -qq && sudo apt-get install -y -qq sshpass; }

set -euo pipefail

LLAVE="$PWD/firma-prueba.jks"
TMP="$RUNNER_TEMP/avba-firma"
rm -rf "$TMP"; mkdir -p "$TMP/copias"; chmod 700 "$TMP"
HUELLA="$(printf '%s' "$AVBA_HUELLA_FIRMA" | tr -d ': \n' | tr 'a-f' 'A-F')"

falla() { echo "::error title=Llave de firma::$*"; rm -rf "$TMP"; exit 1; }
aviso() { echo "::warning title=Llave de firma::$*"; }

# Huella SHA-256 del certificado de un almacén de llaves (nada si no abre o no es un almacén)
huella_de() {
  { keytool -list -keystore "$1" -storepass android -alias androiddebugkey 2>/dev/null || true; } \
    | { grep -o -E '([0-9A-Fa-f]{2}:){31}[0-9A-Fa-f]{2}' || true; } | head -n 1 | tr -d ':' | tr 'a-f' 'A-F'
}

# Frases para cifrar la copia; la primera es la preferida. AVBA_FIRMA_FRASE es un secreto
# OPCIONAL que sólo puede crear el dueño del repositorio; mientras no exista se usa la
# contraseña SSH (un secreto que ya existe).
FRASES=()
if [ -n "${FRASE_PROPIA:-}" ]; then FRASES+=("$FRASE_PROPIA"); fi
if [ -n "${SSHPASS:-}" ]; then FRASES+=("$SSHPASS"); fi
if [ -z "${SSHPASS:-}" ] || [ -z "${SSH_HOST:-}" ] || [ -z "${SSH_USERNAME:-}" ]; then
  falla "Faltan los secretos del servidor (SSH_HOST, SSH_PORT, SSH_USERNAME, SSH_PASSWORD): no puedo comprobar la copia de la llave."
fi

cifrar() {     # frase, entrada, salida (texto en base64)
  AVBA_F="$1" openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -salt -a -pass env:AVBA_F -in "$2" -out "$3"
}
descifrar() {  # frase, entrada, salida; falla si la frase no es la buena
  AVBA_F="$1" openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -a -pass env:AVBA_F -in "$2" -out "$3" 2>/dev/null
}

# Un comando en el servidor. La contraseña va en la variable SSHPASS (sshpass -e): no
# aparece en la línea de comandos ni en el registro.
ssh_servidor() {
  timeout 120 sshpass -e ssh -p "${SSH_PORT:-22}" \
    -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o LogLevel=ERROR \
    -o ConnectTimeout=25 -o ServerAliveInterval=10 -o ServerAliveCountMax=3 \
    -o PubkeyAuthentication=no -o PreferredAuthentications=password,keyboard-interactive \
    -o NumberOfPasswordPrompts=1 \
    "$SSH_USERNAME@$SSH_HOST" "$1"
}

# La carpeta de las copias está en la carpeta personal de la cuenta del hosting, FUERA de
# public_html: no se puede abrir desde internet.
read -r -d '' REMOTO_LISTAR <<'EOF' || true
d="$HOME/avba-privado/control-accesos-firma"
[ -n "$HOME" ] && [ -d "$HOME" ] || { echo AVBA-SIN-CARPETA-PERSONAL; exit 3; }
echo AVBA-INICIO
if [ -d "$d" ]; then
  for f in "$d"/firma-v1.*.enc; do
    [ -f "$f" ] || continue
    echo "AVBA-COPIA ${f##*/}"
    cat "$f" || exit 4
    echo
    echo AVBA-FIN-COPIA
  done
fi
echo AVBA-FIN
EOF

read -r -d '' REMOTO_SUBIR <<'EOF' || true
d="$HOME/avba-privado/control-accesos-firma"; n="__NOMBRE__"; t="$d/.subiendo.$n"
[ -n "$HOME" ] && [ -d "$HOME" ] || { echo AVBA-SIN-CARPETA-PERSONAL; exit 3; }
umask 077
mkdir -p "$d" && chmod 700 "$HOME/avba-privado" "$d" || exit 4
[ ! -e "$d/$n" ] || { echo AVBA-YA-EXISTE; exit 5; }
cat > "$t" || { rm -f "$t"; exit 6; }
[ "$(wc -c < "$t" | tr -d ' ')" = "__BYTES__" ] || { rm -f "$t"; echo AVBA-INCOMPLETA; exit 7; }
if ln "$t" "$d/$n" 2>/dev/null; then rm -f "$t"
elif [ -e "$d/$n" ]; then rm -f "$t"; echo AVBA-YA-EXISTE; exit 5
else mv -n "$t" "$d/$n" && [ ! -e "$t" ] || { rm -f "$t"; echo AVBA-NO-GUARDO; exit 8; }
fi
echo AVBA-SUBIDA-OK
EOF

# Baja TODAS las copias a $TMP/copias. Regresa 0 si la respuesta del servidor llegó completa
# (haya copias o no) y 1 si no se pudo saber (sin conexión, contraseña rechazada, respuesta a
# medias). «No hay copia» y «no pude conectarme» nunca se confunden.
traer_copias() {
  local espera rc rechazos=0
  for espera in 0 20 60 120; do
    if [ "$espera" -gt 0 ]; then echo "  Reintento en $espera s…"; sleep "$espera"; fi
    rm -f "$TMP"/copias/*
    rc=0
    ssh_servidor "$REMOTO_LISTAR" < /dev/null 2> "$TMP/ssh.err" | tr -d '\r' > "$TMP/listado.txt" || rc=$?
    if [ "$rc" -eq 0 ] && grep -q -x 'AVBA-INICIO' "$TMP/listado.txt" \
       && [ "$(tail -n 1 "$TMP/listado.txt")" = "AVBA-FIN" ]; then
      awk -v dir="$TMP/copias" '
        /^AVBA-COPIA / { n = $2; f = ""; if (n ~ /^firma-v1\.[A-Za-z0-9-]+\.enc$/) f = dir "/" n; next }
        /^AVBA-FIN-COPIA$/ { if (f != "") close(f); f = ""; next }
        f != "" { print > f }' "$TMP/listado.txt"
      rm -f "$TMP/listado.txt" "$TMP/ssh.err"
      return 0
    fi
    echo "  No pude leer la carpeta de las copias (código $rc)."
    # 5 = el servidor rechazó la contraseña: con dos veces basta (más intentos pueden bloquear la cuenta)
    if [ "$rc" -eq 5 ]; then rechazos=$((rechazos + 1)); fi
    if [ "$rechazos" -ge 2 ]; then echo "  El servidor rechazó la contraseña SSH dos veces: no se insiste."; break; fi
  done
  return 1
}

cuantas_copias() { find "$TMP/copias" -maxdepth 1 -type f -name 'firma-v1.*.enc' | wc -l | tr -d ' '; }

# Busca entre las copias bajadas una que abra con la frase y sea LA llave de la app (misma
# huella). La deja en $TMP/recuperada.jks y su nombre en COPIA_BUENA.
COPIA_BUENA=""
buscar_en_copias() {
  local c
  for c in "$TMP"/copias/firma-v1.*.enc; do
    [ -f "$c" ] || continue
    rm -f "$TMP/recuperada.jks"
    if descifrar "$1" "$c" "$TMP/recuperada.jks" && [ "$(huella_de "$TMP/recuperada.jks")" = "$HUELLA" ]; then
      COPIA_BUENA="$(basename "$c")"
      return 0
    fi
  done
  rm -f "$TMP/recuperada.jks"
  return 1
}

# Sube una copia con un nombre NUEVO. En el servidor llega primero a un archivo temporal, se
# comprueba su tamaño y se enlaza con «ln», que falla si el nombre ya existe (si el servidor
# no deja enlazar, se mueve con «mv -n», que tampoco pisa nada): nunca sobrescribe una copia.
subir_copia() {
  local bytes nombre remoto espera rc
  bytes="$(wc -c < "$1" | tr -d ' ')"
  nombre="firma-v1.$(date -u +%Y%m%d-%H%M%S)-${GITHUB_RUN_ID:-0}.enc"
  remoto="${REMOTO_SUBIR//__NOMBRE__/$nombre}"
  remoto="${remoto//__BYTES__/$bytes}"
  for espera in 0 20 60; do
    if [ "$espera" -gt 0 ]; then echo "  Reintento en $espera s…"; sleep "$espera"; fi
    rc=0
    ssh_servidor "$remoto" < "$1" > "$TMP/subida.txt" 2> "$TMP/ssh.err" || rc=$?
    if grep -q -x 'AVBA-SUBIDA-OK' "$TMP/subida.txt"; then return 0; fi
    # Si la conexión se cortó después de guardar, el reintento dice que ya existe: está bien
    if grep -q -x 'AVBA-YA-EXISTE' "$TMP/subida.txt"; then return 0; fi
    echo "  No pude subir la copia (código $rc)."
    if [ "$rc" -eq 5 ]; then break; fi
  done
  return 1
}

# ── 1) ¿La caché trajo la llave? Sólo vale si es LA llave de la app ──────────────────────
origen=""
if [ -f "$LLAVE" ]; then
  h="$(huella_de "$LLAVE")"
  if [ "$h" = "$HUELLA" ]; then
    origen="la caché de GitHub"
  else
    aviso "La llave que trajo la caché NO es la de la app (huella «${h:-no abre}»). No se usa. Hay que cambiar el nombre de la caché en este flujo (…-firma-v2) para que se guarde la buena."
    rm -f "$LLAVE"
  fi
fi

# ── 2) Las copias del servidor ──────────────────────────────────────────────────────────
conexion=si
traer_copias || conexion=no
copias=0
if [ "$conexion" = si ]; then copias="$(cuantas_copias)"; fi

if [ -z "$origen" ]; then
  if [ "$conexion" = no ]; then
    falla "La llave no está en la caché y no pude conectarme al servidor para traer su copia. NO se crea una llave nueva (los teléfonos no podrían actualizar la app). Vuelve a correr el flujo."
  fi
  if [ "$copias" -eq 0 ]; then
    falla "La llave no está en la caché y en el servidor NO hay ninguna copia (~/avba-privado/control-accesos-firma). NO se crea una llave nueva: avisa a Administración AVBA."
  fi
  for f in "${FRASES[@]}"; do
    if buscar_en_copias "$f"; then
      cp "$TMP/recuperada.jks" "$LLAVE"
      origen="la copia del servidor ($COPIA_BUENA)"
      break
    fi
  done
  if [ -z "$origen" ]; then
    falla "En el servidor hay $copias copia(s) de la llave, pero ninguna abre con las frases de hoy o ninguna es la llave de la app. ¿Cambió la contraseña SSH o el secreto AVBA_FIRMA_FRASE? NO se crea una llave nueva."
  fi
fi
chmod 600 "$LLAVE"

# ── 3) Que haya en el servidor una copia que abra con la frase preferida ────────────────
if [ "$conexion" = no ]; then
  falla "Tengo la llave (de $origen) pero no pude conectarme al servidor para comprobar su copia. No se compila sin saber que la llave está a salvo: vuelve a correr el flujo."
fi
if buscar_en_copias "${FRASES[0]}"; then
  echo "Copia de la llave en el servidor: comprobada ($COPIA_BUENA; $copias en total)."
else
  echo "En el servidor no hay una copia que abra con la frase preferida: se guarda una nueva (las $copias que hay no se tocan)."
  cifrar "${FRASES[0]}" "$LLAVE" "$TMP/nueva.enc"
  if ! descifrar "${FRASES[0]}" "$TMP/nueva.enc" "$TMP/prueba.jks" || [ "$(huella_de "$TMP/prueba.jks")" != "$HUELLA" ]; then
    falla "La copia cifrada no se pudo volver a abrir aquí mismo: no se sube."
  fi
  subir_copia "$TMP/nueva.enc" || true
  # Lo que cuenta es volver a bajarla y abrirla
  if traer_copias && buscar_en_copias "${FRASES[0]}"; then
    echo "Copia nueva de la llave guardada en el servidor y comprobada ($COPIA_BUENA)."
  else
    falla "No pude guardar en el servidor una copia de la llave que se pueda volver a abrir. La llave sigue sólo en $origen: vuelve a correr el flujo."
  fi
fi

rm -rf "$TMP"
echo "AVBA_FIRMA_PRUEBA=$LLAVE" >> "$GITHUB_ENV"
echo "Llave de firma: de $origen. Huella SHA-256: $AVBA_HUELLA_FIRMA"
echo "Llave de firma de la app: de $origen; copia en el servidor comprobada." >> "$GITHUB_STEP_SUMMARY"
