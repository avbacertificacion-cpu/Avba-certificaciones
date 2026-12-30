# `sw-caseta.js`

La caseta abre sin internet (cuidado 9). Es un *service worker*: un programa que el navegador deja instalado y al que le pasa lo que piden las páginas de su carpeta, también sin red.

**Qué hace.** Guarda una copia de `accesos.html` y de lo que esa página carga, y la entrega **sólo** cuando la red no contesta: si falla, si el servidor responde con un error suyo (500 o más), si la página tarda más de 4 segundos (`TOPE_MS`) o **si no llega completa** en 10 más (`CUERPO_MS`: que termine en `</html>`). Con el sitio bien, siempre lo del sitio.
Con la señal cortada a media carga la tableta se quedaba con media página, sin leer nada, y le pasaba sola al recargarse por una versión nueva (30/12/2026).
No toca nada más: ni `api/`, ni `descargar.php`, ni otra página de la planta, ni un archivo con parámetros, ni la caseta con una llave en su dirección. La copia no trae datos de nadie.

**Por qué no se queda con una versión vieja:**

- La copia es un juego completo de **una** versión. Antes y después de bajarla se lee `publicado.json`: si la huella cambió, si está «en camino» o si falta un archivo, no se guarda y sigue la de antes. La de antes se borra hasta que la nueva quedó completa (`MARCA`, que se escribe al final).
- **Nunca se mezclan:** la página que vino de la red recibe sus archivos de la red; la que salió de la copia, los de la copia (`DE_COPIA`). A la de la red, si un programa no le llega, se le da el de la copia **sólo si la copia guarda esa
  misma página, letra por letra** (`DE_RED`, `mismaVersion`). Si es otra versión, `accesos.html` lo dice y vuelve a intentar; a la segunda pide abrirse con la copia (mensaje `abrir-copia`).
- La página pide la copia al abrir, al volver la señal y cada 10 minutos (`guardarPagina`). La que abrió de una copia trae `window.CA_COPIA` con su huella y se recarga sola en cuanto ve otra publicada (`revisarVersion`).
- Una red que pide aceptar condiciones contesta su página a todo: por eso se revisa el tipo de cada archivo y que la página traiga lo suyo.

**Qué guarda.** Los `js/`, `css/` y `assets/` que están escritos en `accesos.html` (los saca de la página: agregar uno ahí basta) y el lector de QR, que se pide después de abrir y va en la lista `DESPUES`. **Si cambia la versión de ZXing en `js/qr/`, cambiar también esa lista**: la prueba
lo dice. Son unos 2 MB, una vez por versión.

**Dónde vive.** Lo registra sólo `accesos.html` con una cuenta de la caseta, en un navegador (ni la app, ni la vista previa, ni el área de pruebas). Su alcance es la carpeta y no sólo `accesos.html` porque el lector de QR corre en su propio hilo y el navegador lo busca por su dirección. Su copia se
llama `ca_lal_caseta-<huella>-<cuándo>` y convive con las del Sistema de Gestión (cuidado 1).

**Para quitarlo de los equipos:** publicar el archivo con sólo las dos líneas que dice su encabezado. Borrarlo del sitio no basta: SCP no borra, y un equipo que ya lo tiene lo conserva.

Pruebas: `caseta_sin_internet_pantalla_test.js`, con un puente que se apaga, se hace lento, falla y cambia de versión; `caseta_corta_pantalla_test.js`, con la señal que se corta a media carga.
