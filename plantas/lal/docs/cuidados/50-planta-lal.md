# Cuidado 50 · La planta LAL (La Laguna): su nombre, sus números y su dirección

**La Laguna, en Gómez Palacio, Durango** (pedido del usuario, 28/12/2026: «Necesito que prepares la planta de Gómez Palacio Durango. Creo que es La
Laguna…»). Es la «LAL · La Laguna» de la lista de plantas del cliente ([`plantas.php`](../../../atc/docs/archivos/plantas.php.md)). Nació ese día copiada de
TMZ (El Clérigo, `tmz`, bb1aad1) con `herramientas/planta-nueva.mjs`: su carpeta `public_html/controlaccesos-lal`
(https://gestion.avba.com.mx/controlaccesos-lal/), su base de datos y su `config/config.php` (sólo en el servidor), sus cuentas y sus reglas en
`api/plantas/lal.json`. Lo que se cambia aquí no cambia a TMZ, ni al revés.

**Sus propios números** (para que una credencial de otra planta nunca se tome por la de otra persona): el carnet y el QR del control documental «LAL-0001»,
los IDs que pone el sistema desde el **20001** (quien está en «Personal por empresa») y las credenciales temporales «VLAL-0100» (no pueden empezar con LAL, como
el carnet).

**Dos nombres** (`_nombres` de `lal.json`): `nombre` «LAL», las siglas del cliente, en los títulos, los carnets y la plantilla de la nómina —va en una sola
palabra: `Asistencia` lee «DE LA PLANTA X» de la plantilla—; y `nombreCompleto` «La Laguna» con `lugar` «Gómez Palacio, Durango», para quien no conoce las
siglas: las empresas. Lo que ellas ven —la invitación y los avisos por correo, el texto para WhatsApp, su inicio de sesión, su portal, el QR de cada persona y
el correo con los QR— usa `Planta::nombrePublico()` y nunca las siglas. `plantaDelPersonal` «LA LAGUNA» es la planta de la nómina.

**Sin app propia todavía**: la tableta usa el navegador o la app de ATC (al entrar con una cuenta de aquí queda de LAL). Si se le hace la suya:
[`../../../../docs/app-android.md`](../../../../docs/app-android.md).

Prueba: `lal_planta_test.js` (las reglas, la base con «LAL-0007» y el 20001, las etiquetas QR, el personal de AVBA con un solo QR, los descansos, la caseta con
el QR de aquí y el de otra planta rechazado, y «VLAL-0100»).
