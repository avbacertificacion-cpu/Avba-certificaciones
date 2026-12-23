# `instalar.php`

Instalar una planta nueva: su base de datos y su config.php.

**Instalar una planta nueva** (cuidado 18): sin `config/config.php`, pide los datos de la base NUEVA de la planta (hPanel) y la `CLAVE_INSTALACION` de ATC (la lee cargando `../controlaccesos/config/config.php`); prueba la conexión, no acepta la base de ATC ni una con tablas de otro sistema (vacía, o ya de esta plataforma), limita los intentos (10 por hora, `uploads/accesos/tmp/instalar_intentos.json`) y escribe `config/config.php` (con `var_export`) con su base, la clave de ATC, su `SITE_URL` y lo demás de ATC. Con `config.php` ya no hace nada. Después login.html crea la primera cuenta de Administración con la misma clave. La API sin config responde `sin_config` y login.html ofrece «Instalar la planta».
