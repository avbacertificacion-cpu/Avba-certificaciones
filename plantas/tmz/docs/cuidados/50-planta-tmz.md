# Cuidado 50 · La planta TMZ (Quantum Tamazunchale): sus números y su app

**La planta TMZ (Quantum Tamazunchale): todo lo que ya tenemos, en una tercera copia** (pedido del usuario, 21/12/2026: «Necesito que
prepares todo para una nueva planta, quantum tamazunchale, todo lo que ya tenemos inclusive el control documental»; sus respuestas: se llama
**TMZ**, entra con un **carnet QR «TMZ-0001»**, el control documental como **módulo real, por fases** y **su propia app**). Es lo de siempre de
una planta (cuidado 18): la carpeta `public_html/controlaccesos-tmz` (https://gestion.avba.com.mx/controlaccesos-tmz/) con el mismo código,
su propia base de datos (su `config/config.php`, sólo en el servidor) y sus cuentas, y sus reglas en `api/plantas/tmz.json`: **las de CDU**
(lee el QR, la ficha de cada persona con su foto, la base local, la consulta en línea, la ruta crítica, el personal de AVBA en verde, las
condiciones de trabajo, el acceso denegado, el morado, el supervisor, el auxiliar, los carnets, el QR propio del personal de AVBA, los turnos de
día y de noche, la vista previa…) **más los descansos programados de ATC**.

**Sus propios números** (para que una credencial de otra planta nunca
se tome por la de otra persona): el carnet «TMZ-0001» (el «AVBA-0001» de CDU leído en TMZ dice «Ese QR no es de una credencial»), los IDs que
pone el sistema desde el **30001** (CDU, 10001), el QR propio del personal de AVBA desde el **70001** (CDU, 90001: las pantallas de la
asistencia, el registro por enlace y el carnet de AVBA lo dicen con el de su planta, `propios_desde`, `qr_desde`) y las credenciales
temporales «VIS-0100» (no pueden empezar con TMZ, como el carnet).

**Lo que dejó de estar amarrado a ATC y CDU:** `js/planta.js` (`PLANTAS`
trae TMZ: su lector, su APK y su app), `APP_ANUNCIADA` (cualquier app de planta con su regla `appMinima<Clave>`: `appMinimaTmz`), el nombre
de la app en el inicio de sesión y la caseta (`CA_PLANTA.appNombre`) y la lista de plantas de «Correos del cliente» en Cuentas (`CA_PLANTA.plantas`).
El menú de Administración ofrece «Ir a la planta CDU · Ir a la planta TMZ»; el inicio de sesión de cualquier planta reconoce las cuentas de
TMZ (`OTRA_PLANTA`) y Cuentas ofrece TMZ en «Plantas que puede ver» (cuidado 33) en cuanto está instalada.

**La app «AVBA TMZ»** (sabor `tmz`,
cuidado 14): se compila sola con `[app: tmz]` en el mensaje del commit, se publica como `descargas/avba-control-accesos-tmz.apk` y `.json`
y se anuncia con `appMinimaTmz` (0 mientras no se pruebe en una tableta).

**El control documental real** (la demo es sólo una demo, cuidado 45)
se construye después, por fases. Prueba: `tmz_planta_test.js` (con `tests/referencia/plantas.sh`: las reglas, la versión
de cada app, la base con «TMZ-0007» y el 30001, las etiquetas QR, la cuenta que dice su planta, el QR de AVBA 70001, los descansos, la caseta con
el QR de TMZ y el de CDU rechazado, «VIS-0100», la app de TMZ que se queda en TMZ, el menú y Cuentas de ATC).

**Lo que no se pudo probar
aquí:** la app compilada en una tableta y los carnets impresos.
