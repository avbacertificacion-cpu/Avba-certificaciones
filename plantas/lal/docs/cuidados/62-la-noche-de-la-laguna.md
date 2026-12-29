# Cuidado 62 · El aspecto de La Laguna: el paisaje, la noche y las tarjetas con dibujo

Pedido del usuario (28/12/2026): «podemos tener un diseño similar al que se hizo en la página de administración, en la de ingreso, donde me aparece un mapa y todas
las plantas disponibles. Podemos mejorar la que sigue, tanto la de inicio de sesión como la del tablero o el perfil donde va a estar revisando la información el
cliente y el administrador de cada empresa. Copia el diseño, un diseño así muy atractivo». La referencia es el menú de las plantas (`plantas/atc/plantas.php`).
**Sólo en LAL**, y sólo en cinco páginas: `login.html`, `index.html`, `tablero.html`, `proveedor.html` y `documental.html`. La caseta (`accesos.html`) y las demás siguen
claras, como antes: al guardia no le cambia nada.

**Los archivos**

| | |
|---|---|
| `css/noche.css` | lo que comparten las cinco: los colores de noche (son las mismas variables de `css/ca.css` con otro valor), la portada con el paisaje, las tarjetas, los botones y los campos |
| `css/documental-noche.css` | los documentos y el personal de una empresa (`js/documental.js`), para `proveedor.html` y `documental.html` |
| el segundo `<style media="screen">` de cada página | lo que es sólo de esa página |
| `assets/paisaje/laguna.svg` | el panorama: el desierto, las torres y la central. El cielo no va en el dibujo: es de `.paisaje`, para que crezca solo |
| `assets/paisaje/tarjeta-*.svg` | los dibujos del menú: documentos, caseta, tablero, lectura con inteligencia artificial y personal |
| `assets/paisaje/planta-<clave>.svg` | el paisaje de cada una de las 12 plantas (el de su tarjeta en el menú de las plantas): el botón y la tarjeta de «ir a otra planta» |

**Reglas al cambiar algo de aquí**

- **`noche.css` va después de `ca.css`, de `documental.css` y del `<style>` de la página**: gana por ir al final. Lo de la página va en otro `<style>` más abajo.
- **Con `media="screen"`**: al imprimir, la página sale en blanco como antes. Un estilo de noche fuera de ahí imprimiría hojas negras.
- **Al cambiar una hoja de estilos, sube su número** (`noche.css?v=2`) en todas las páginas que la usan: el navegador guarda las hojas de estilo (las páginas y los `.js` no, `.htaccess`).
- **Al cambiar un dibujo, ponle otro nombre** (`laguna-2.svg`): el servidor le dice al navegador que guarde las imágenes 7 días.
- **Las gráficas del PDF del tablero siguen en claro** (`imagenesPdf`): se dibujan con los colores de papel y luego regresan los de noche. El Excel y los PDF no cambiaron.
- **El QR siempre va sobre blanco** y las hojas de los documentos también: la cámara y los ojos los necesitan así.
- **`[hidden]` tiene que seguir escondiendo**: si a algo que se esconde se le pone `display:flex` o `grid`, va con `:not([hidden])` o con su propia regla `[hidden]`.
- **Ligero a propósito**: el paisaje es una imagen quieta; sólo se mueven el vapor y las dos luces rojas (`.humo`, `.faro`), con `transform` y `opacity`. Sin desenfoques
  (`backdrop-filter`) en lo que se desliza (el único es el del formulario del inicio de sesión). Con «reducir movimiento», todo queda quieto. Medido el 28/12/2026 simulando
  un equipo 6 veces más lento: 60 cuadros por segundo (el menú de las plantas, 18).
- **Nada de otro sitio**: la política de seguridad no lo deja. La letra es la de los carnets (`css/fuentes`).
- El estado de algo nunca va sólo con color: siempre lo dice también el texto o su icono.

**Si se lleva a otra planta** (hay que pedirlo: cada planta es su proyecto): los dibujos `tarjeta-*.svg` tienen el horizonte de La Laguna y sirven igual; el panorama y los
colores del cielo (`.paisaje`) hay que hacerlos de su tierra, con los de `PAISAJES` de `plantas/atc/plantas-escenas.php`.

La prueba: `pantalla/noche`.
