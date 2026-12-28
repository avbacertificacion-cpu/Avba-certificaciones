# `js/correo.js`

«¿A quién?»: elegir los correos del cliente.

**«¿A quién?»** (cuidado 43; la caseta y `carnets.html`): `CA_CORREO.poner(caja, r)` con la respuesta de `CORREO_DESTINOS`: una casilla por correo del cliente (`input[data-para]`; marcada si es el único o si se mandó ahí la vez pasada: `ca_correo_para`), los avisos (`[data-sin-correo]`: no hay correo de salida; `[data-sin-destinos]`: «Administración AVBA registra los correos del cliente en Cuentas») y, a Administración y la planta (`puede_otros`), «Otro correo» (`input[data-otros]`); responde `{hay, datos() → {para, otros} | {error}, recordar(para)}`. Estilos en `css/ca.css` (`.co-*`; también dentro de `accesos.html`).
