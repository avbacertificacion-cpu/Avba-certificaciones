# Cuidado 7 · Las fotos de las credenciales se quedan SÓLO en los teléfonos

> **En TMZ no se toman** desde el 24/12/2026 ([cuidado 59](59-resultado-sin-tocar.md)).

**Las fotos de las credenciales se guardan SÓLO en los teléfonos, nunca en el servidor** (decisión del cliente). Cada
lectura toma la foto de la credencial (de la misma imagen en la que se leyó el ID) y se queda en el equipo (IndexedDB
`ca_accesos`, almacén `fotos`, `diasFotosLocales` días, luego se borra sola); el guardia la ve en su lista
(`img[data-local]`, «foto guardada sólo en este equipo»). Lo mismo en las incidencias. Al servidor sólo va la
información (ID, hora, tipo y, como evidencia para validar el ID, el nombre que leyó la cámara: cuidado 13).

**No hay forma de subirlas**: `subeFoto(it)` (en `accesos.html` y `js/pendientes.js`) sólo
deja pasar las fotos de un **permiso**: la del pase y la del equipo (`datos2` → `foto_equipo`) (no son credenciales: los
demás guardias deben verlas; van en `uploads/accesos/permisos/`); ya no existe la regla `subirFotos` y `registrar`/`registrarIncidencia` **ignoran** la foto
aunque llegue (una página anterior).

**Sin ID no hay registro** (`SIN_ID`): la foto ya no hace de registro; sin la app
(cámara del navegador), la ventana de la foto pide escribir el ID y la foto se queda en ese equipo. Una incidencia
necesita ID o nombre.

**Fotos de antes**: las que se subieron cuando se permitía siguen en `uploads/accesos/fotos/`
(y los PDF de fotos ya generados en `uploads/accesos/pdf/`) hasta que **Administración AVBA** las borre:
`ACCESOS_FOTOS_SERVIDOR` (cuántas quedan; ADMIN y PLANTA) y `ACCESOS_FOTOS_BORRAR` (sólo ADMIN, por POST y con
`confirmar`): quita los archivos y deja `foto`/`foto_mini` vacíos; los registros no se tocan. En `accesos.html` la
sección «Fotos de credenciales de registros anteriores» (aviso, botón de borrar y el PDF de fotos) sólo aparece mientras
queden. Pruebas: `api_fotos_test.mjs`, `evidencia_test.js`.

**La foto de una incidencia del supervisor** (la evidencia de lo que vio, no la de una credencial) sí se sube y no cuenta como «foto de credenciales de antes»: cuidado 24.

**La fotografía de la PERSONA** (no la de su credencial) sí se sube, UNA vez,
para que todas las tabletas la vean al validar a quien pasa: cuidado 20.
