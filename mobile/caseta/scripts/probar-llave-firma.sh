#!/bin/bash
# Prueba de llave-firma.sh con un «servidor» simulado: en lugar de sshpass y ssh, un programa que corre
# el comando en una carpeta de esta máquina. No toca el proyecto ni se conecta a ningún lado: todo pasa en
# una carpeta temporal, con dos llaves de prueba que se crean aquí mismo (nunca la llave de la app).
#   bash mobile/caseta/scripts/probar-llave-firma.sh
GUION="$(cd "$(dirname "$0")" && pwd)/llave-firma.sh"
S="$(mktemp -d)"
trap 'rm -rf "$S"' EXIT
mkdir -p "$S/stub"
for n in buena otra; do
  keytool -genkeypair -keystore "$S/$n.jks" -storepass android -alias androiddebugkey -keypass android \
    -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Prueba $n, O=AVBA, C=MX" > /dev/null 2>&1 || { echo "No pude crear la llave de prueba (falta keytool)"; exit 1; }
done
# Las esperas entre reintentos no se esperan
printf '#!/bin/bash\nexit 0\n' > "$S/stub/sleep"
cat > "$S/stub/sshpass" <<'STUB'
#!/bin/bash
# Simula «sshpass -e ssh … usuario@servidor 'comando'»: corre el comando en una carpeta local.
cmd="${@: -1}"
echo x >> "$STUB_DIR/llamadas"
if [ -f "$STUB_DIR/fallas" ]; then
  n="$(cat "$STUB_DIR/fallas")"
  if [ "$n" -gt 0 ]; then echo $((n-1)) > "$STUB_DIR/fallas"; echo "ssh: connect to host: Connection refused" >&2; exit 255; fi
fi
[ -n "${SSHPASS:-}" ] || exit 5
[ -f "$STUB_DIR/rechaza" ] && exit 5
if [ -f "$STUB_DIR/respuesta_fija" ]; then cat "$STUB_DIR/respuesta_fija"; exit 0; fi
[ -f "$STUB_DIR/banner" ] && cat "$STUB_DIR/banner"
if [ -f "$STUB_DIR/truncar" ] && [ ! -t 0 ] && echo "$cmd" | grep -q subiendo; then
  rm -f "$STUB_DIR/truncar"
  head -c 300 | HOME="$STUB_DIR/home" bash -c "$cmd"; exit $?
fi
if [ -f "$STUB_DIR/cortar_despues" ] && echo "$cmd" | grep -q subiendo; then
  rm -f "$STUB_DIR/cortar_despues"
  HOME="$STUB_DIR/home" bash -c "$cmd" > /dev/null; exit 255
fi
HOME="$STUB_DIR/home" bash -c "$cmd"
STUB
# Un «ln» que falla cuando la prueba lo pide (un servidor que no deja enlazar archivos)
printf '#!/bin/bash\n[ -f "$STUB_DIR/sin_ln" ] && exit 1\nexec /bin/ln "$@"\n' > "$S/stub/ln"
chmod +x "$S/stub/sleep" "$S/stub/sshpass" "$S/stub/ln"
export PATH="$S/stub:$PATH"
HUELLA_BUENA="$(keytool -list -keystore "$S/buena.jks" -storepass android -alias androiddebugkey 2>/dev/null | grep -o -E '([0-9A-F]{2}:){31}[0-9A-F]{2}')"
bien=0; mal=0

preparar() {   # limpia todo: servidor vacío, sin caché
  rm -rf "$S/run"; mkdir -p "$S/run/work/mobile/caseta" "$S/run/tmp" "$S/run/stub/home"
  export STUB_DIR="$S/run/stub" RUNNER_TEMP="$S/run/tmp" GITHUB_ENV="$S/run/env" GITHUB_STEP_SUMMARY="$S/run/resumen" GITHUB_RUN_ID=$RANDOM
  export AVBA_HUELLA_FIRMA="$HUELLA_BUENA" SSH_HOST=servidor.ejemplo SSH_PORT=65002 SSH_USERNAME=usuario SSHPASS='contraseña ssh de prueba'
  unset FRASE_PROPIA
  : > "$GITHUB_ENV"; : > "$GITHUB_STEP_SUMMARY"
}
correr() { ( cd "$S/run/work/mobile/caseta" && bash "$GUION" ) > "$S/run/salida.txt" 2>&1; echo $?; }
cache() { cp "$S/$1.jks" "$S/run/work/mobile/caseta/firma-prueba.jks"; }
sin_cache() { rm -f "$S/run/work/mobile/caseta/firma-prueba.jks"; }
copias() { find "$STUB_DIR/home/avba-privado/control-accesos-firma" -maxdepth 1 -type f -name 'firma-v1.*.enc' 2>/dev/null | wc -l | tr -d ' '; }
huella_local() { keytool -list -keystore "$S/run/work/mobile/caseta/firma-prueba.jks" -storepass android -alias androiddebugkey 2>/dev/null | grep -o -E '([0-9A-F]{2}:){31}[0-9A-F]{2}'; }
ok() { if eval "$2"; then bien=$((bien+1)); echo "  bien: $1"; else mal=$((mal+1)); echo "  MAL:  $1"; sed 's/^/        | /' "$S/run/salida.txt" | tail -8; fi; }

echo "1) Llave en la caché, servidor sin copia: la respalda"
preparar; cache buena; rc=$(correr)
ok "termina bien" '[ "$rc" = 0 ]'
ok "queda 1 copia en el servidor" '[ "$(copias)" = 1 ]'
ok "carpeta 700 y archivo 600" '[ "$(stat -c %a "$STUB_DIR/home/avba-privado/control-accesos-firma")" = 700 ] && [ "$(stat -c %a "$STUB_DIR"/home/avba-privado/control-accesos-firma/firma-v1.*.enc)" = 600 ]'
ok "no queda archivo temporal en el servidor" '[ -z "$(find "$STUB_DIR/home" -name ".subiendo*")" ]'
ok "exporta AVBA_FIRMA_PRUEBA" 'grep -q "^AVBA_FIRMA_PRUEBA=.*/firma-prueba.jks$" "$GITHUB_ENV"'
ok "la copia NO es la llave en claro" '! cmp -s "$STUB_DIR"/home/avba-privado/control-accesos-firma/firma-v1.*.enc "$S/buena.jks" && head -c 10 "$STUB_DIR"/home/avba-privado/control-accesos-firma/firma-v1.*.enc | grep -q "^U2FsdGVkX1"'
ok "no deja nada en la carpeta temporal" '[ ! -e "$RUNNER_TEMP/avba-firma" ]'
ok "el registro no trae la contraseña" '! grep -q "contraseña ssh de prueba" "$S/run/salida.txt"'
suma1="$(sha256sum "$STUB_DIR"/home/avba-privado/control-accesos-firma/firma-v1.*.enc | cut -d" " -f1)"

echo "2) Otra corrida igual: comprueba la copia y no sube otra"
: > "$STUB_DIR/llamadas"; rc=$(correr)
ok "termina bien" '[ "$rc" = 0 ]'
ok "sigue 1 copia, sin tocar" '[ "$(copias)" = 1 ] && [ "$(sha256sum "$STUB_DIR"/home/avba-privado/control-accesos-firma/firma-v1.*.enc | cut -d" " -f1)" = "$suma1" ]'
ok "una sola conexión" '[ "$(wc -l < "$STUB_DIR/llamadas")" = 1 ]'

echo "3) Sin caché, con copia en el servidor: la recupera"
sin_cache; rc=$(correr)
ok "termina bien" '[ "$rc" = 0 ]'
ok "la llave recuperada es la de la app" '[ "$(huella_local)" = "$HUELLA_BUENA" ]'
ok "idéntica byte por byte" 'cmp -s "$S/run/work/mobile/caseta/firma-prueba.jks" "$S/buena.jks"'
ok "sigue 1 copia" '[ "$(copias)" = 1 ]'

echo "4) Sin caché y sin copia: falla y NO crea llave"
preparar; rc=$(correr)
ok "falla" '[ "$rc" != 0 ]'
ok "no hay llave" '[ ! -e "$S/run/work/mobile/caseta/firma-prueba.jks" ]'
ok "dice que no hay copia" 'grep -q "NO hay ninguna copia" "$S/run/salida.txt"'
ok "no exporta la variable" '! grep -q AVBA_FIRMA_PRUEBA "$GITHUB_ENV"'

echo "5) Sin caché y sin conexión: falla diciendo que no pudo conectarse (no «no hay copia»)"
preparar; echo 99 > "$STUB_DIR/fallas"; rc=$(correr)
ok "falla" '[ "$rc" != 0 ]'
ok "dice que no pudo conectarse" 'grep -q "no pude conectarme" "$S/run/salida.txt" && ! grep -q "NO hay ninguna copia" "$S/run/salida.txt"'
ok "no hay llave" '[ ! -e "$S/run/work/mobile/caseta/firma-prueba.jks" ]'
ok "4 intentos" '[ "$(wc -l < "$STUB_DIR/llamadas")" = 4 ]'

echo "6) El servidor rechaza las 2 primeras conexiones: reintenta y recupera"
preparar; cache buena; correr >/dev/null; sin_cache; echo 2 > "$STUB_DIR/fallas"; rc=$(correr)
ok "termina bien" '[ "$rc" = 0 ]'
ok "llave recuperada" '[ "$(huella_local)" = "$HUELLA_BUENA" ]'

echo "7) Con caché pero sin conexión: falla (no se compila sin saber que hay copia)"
preparar; cache buena; echo 99 > "$STUB_DIR/fallas"; rc=$(correr)
ok "falla" '[ "$rc" != 0 ]'
ok "lo dice" 'grep -q "no pude conectarme al servidor para comprobar su copia" "$S/run/salida.txt"'

echo "8) La caché trae OTRA llave y el servidor tiene la buena: usa la del servidor"
preparar; cache buena; correr >/dev/null; cache otra; rc=$(correr)
ok "termina bien" '[ "$rc" = 0 ]'
ok "avisa" 'grep -q "NO es la de la app" "$S/run/salida.txt"'
ok "queda la buena" '[ "$(huella_local)" = "$HUELLA_BUENA" ]'
ok "sigue 1 copia" '[ "$(copias)" = 1 ]'

echo "9) La caché trae OTRA llave y no hay copia: falla y no respalda la equivocada"
preparar; cache otra; rc=$(correr)
ok "falla" '[ "$rc" != 0 ]'
ok "0 copias" '[ "$(copias)" = 0 ]'

echo "10) Cambió la contraseña SSH, con caché: sube OTRA copia y no toca la anterior"
preparar; cache buena; correr >/dev/null
suma1="$(sha256sum "$STUB_DIR"/home/avba-privado/control-accesos-firma/firma-v1.*.enc | cut -d" " -f1)"; viejo="$(ls "$STUB_DIR"/home/avba-privado/control-accesos-firma/)"
export SSHPASS='otra contraseña'; export GITHUB_RUN_ID=$RANDOM; rc=$(correr)
ok "termina bien" '[ "$rc" = 0 ]'
ok "2 copias" '[ "$(copias)" = 2 ]'
ok "la anterior, intacta" '[ "$(sha256sum "$STUB_DIR/home/avba-privado/control-accesos-firma/$viejo" | cut -d" " -f1)" = "$suma1" ]'

echo "11) Cambió la contraseña SSH y no hay caché: recupera con la copia nueva; con una tercera contraseña, falla"
sin_cache; rc=$(correr)
ok "recupera con la contraseña de hoy" '[ "$rc" = 0 ] && [ "$(huella_local)" = "$HUELLA_BUENA" ]'
sin_cache; export SSHPASS='tercera'; rc=$(correr)
ok "con otra contraseña falla" '[ "$rc" != 0 ] && grep -q "ninguna abre" "$S/run/salida.txt"'
ok "no hay llave ni copia nueva" '[ ! -e "$S/run/work/mobile/caseta/firma-prueba.jks" ] && [ "$(copias)" = 2 ]'

echo "12) El dueño crea AVBA_FIRMA_FRASE: copia nueva con esa frase; se recupera con ella aunque cambie la contraseña SSH"
preparar; cache buena; correr >/dev/null
export FRASE_PROPIA='frase larga del dueño 2026'; export GITHUB_RUN_ID=$RANDOM; rc=$(correr)
ok "termina bien y hay 2 copias" '[ "$rc" = 0 ] && [ "$(copias)" = 2 ]'
sin_cache; export SSHPASS='contraseña cambiada'; rc=$(correr)
ok "recupera con la frase propia" '[ "$rc" = 0 ] && [ "$(huella_local)" = "$HUELLA_BUENA" ] && [ "$(copias)" = 2 ]'
unset FRASE_PROPIA; sin_cache; export SSHPASS='contraseña ssh de prueba'; rc=$(correr)
ok "sin la frase propia, recupera con la copia de la contraseña SSH" '[ "$rc" = 0 ] && [ "$(huella_local)" = "$HUELLA_BUENA" ]'

echo "13) La subida llega cortada: lo nota, reintenta y queda una sola copia buena"
preparar; cache buena; : > "$STUB_DIR/truncar"; rc=$(correr)
ok "termina bien" '[ "$rc" = 0 ]'
ok "1 copia y sin temporales" '[ "$(copias)" = 1 ] && [ -z "$(find "$STUB_DIR/home" -name ".subiendo*")" ]'

echo "14) La conexión se corta justo después de guardar: no duplica"
preparar; cache buena; : > "$STUB_DIR/cortar_despues"; rc=$(correr)
ok "termina bien con 1 copia" '[ "$rc" = 0 ] && [ "$(copias)" = 1 ]'

echo "15) El servidor saluda antes de contestar (texto de más): no estorba"
preparar; cache buena; printf 'Bienvenido al servidor\n\n' > "$STUB_DIR/banner"; rc=$(correr); sin_cache; rc2=$(correr)
ok "respalda y recupera" '[ "$rc" = 0 ] && [ "$rc2" = 0 ] && [ "$(huella_local)" = "$HUELLA_BUENA" ]'

echo "16) Un servidor malicioso manda un nombre con ruta: no escribe fuera de su carpeta"
preparar; printf 'AVBA-INICIO\nAVBA-COPIA ../../../fuera.enc\nbasura\nAVBA-FIN-COPIA\nAVBA-COPIA firma-v1.x.enc\nbasura\nAVBA-FIN-COPIA\nAVBA-FIN\n' > "$STUB_DIR/respuesta_fija"; rc=$(correr)
ok "falla (ninguna abre) y no escribió fuera" '[ "$rc" != 0 ] && grep -q "ninguna abre" "$S/run/salida.txt" && [ -z "$(find "$S/run" -name "fuera.enc")" ]'

echo "17) Respuesta a medias (sin AVBA-FIN): es «no pude», no «no hay copia»"
preparar; printf 'AVBA-INICIO\nAVBA-COPIA firma-v1.x.enc\nbasu' > "$STUB_DIR/respuesta_fija"; rc=$(correr)
ok "falla por conexión" '[ "$rc" != 0 ] && grep -q "no pude conectarme" "$S/run/salida.txt"'

echo "18) Sin secretos: falla con un mensaje claro"
preparar; cache buena; unset SSHPASS; rc=$(correr)
ok "falla" '[ "$rc" != 0 ] && grep -q "Faltan los secretos" "$S/run/salida.txt"'

echo "19) El servidor rechaza la contraseña: dos intentos y se detiene (no es «no hay copia»)"
preparar; : > "$STUB_DIR/rechaza"; rc=$(correr)
ok "falla por conexión con 2 intentos" '[ "$rc" != 0 ] && grep -q "no pude conectarme" "$S/run/salida.txt" && [ "$(wc -l < "$STUB_DIR/llamadas")" = 2 ]'

echo "20) Con la frase propia pero sin contraseña SSH: faltan los secretos"
preparar; cache buena; export FRASE_PROPIA=x; unset SSHPASS; rc=$(correr)
ok "falla" '[ "$rc" != 0 ] && grep -q "Faltan los secretos" "$S/run/salida.txt"'

echo "21) El servidor no deja enlazar archivos (ln): la copia se guarda de todos modos y se recupera"
preparar; cache buena; : > "$STUB_DIR/sin_ln"; rc=$(correr)
ok "respalda" '[ "$rc" = 0 ] && [ "$(copias)" = 1 ] && [ -z "$(find "$STUB_DIR/home" -name ".subiendo*")" ]'
sin_cache; rc=$(correr)
ok "recupera" '[ "$rc" = 0 ] && [ "$(huella_local)" = "$HUELLA_BUENA" ] && [ "$(copias)" = 1 ]'

echo; echo "Resultado: $bien bien, $mal mal"
[ "$mal" = 0 ]
[ "$mal" = 0 ]
