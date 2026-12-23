#!/usr/bin/env bash
# Lo que necesitan las pruebas para armar su laboratorio. Uso (source): . tests/referencia/dependencias.sh

# Las librerías de PHP (mPDF, PHPMailer) de un proyecto: se instalan UNA vez por versión (la huella de composer.lock) en
# /tmp/ca-dependencias/ y cada copia de prueba las usa con un enlace. Cada planta puede llevar otra versión sin estorbar a las demás.
#   poner_vendor <carpeta del proyecto> <carpeta destino>
poner_vendor() {
  local huella dir
  huella=$(cat "$1/composer.json" "$1/composer.lock" | sha1sum | cut -c1-12)
  dir=/tmp/ca-dependencias/$huella
  if [ ! -f "$dir/listo" ]; then
    # (con llave: varias pruebas a la vez que llegan aquí no se estorban; la primera instala y las demás la esperan)
    mkdir -p "$dir"
    ( flock 9; [ -f "$dir/listo" ] && exit 0
      cp "$1/composer.json" "$1/composer.lock" "$dir/" && rm -rf "$dir/vendor" && cd "$dir" &&
      composer install --no-interaction --no-progress -q && touch "$dir/listo" ) 9> "$dir.llave" || { echo "No se pudieron instalar las librerías de PHP (composer)"; return 1; }
  fi
  rm -rf "$2/vendor"; ln -sfn "$dir/vendor" "$2/vendor"
}

# Una copia de todas las plantas del repositorio en <laboratorio>/plantas, con sus librerías
#   armar_laboratorio <carpeta plantas/> <laboratorio>
armar_laboratorio() {
  local p; mkdir -p "$2/plantas"
  rsync -a --delete --exclude node_modules --exclude /*/vendor --exclude /*/config/config.php --exclude '/*/uploads/accesos/*/' "$1/" "$2/plantas/" || return 1
  for p in "$2"/plantas/*/; do [ -f "$p/composer.json" ] && { poner_vendor "$p" "${p%/}" || return 1; }; done
  return 0
}
