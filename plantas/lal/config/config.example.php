<?php
/**
 * AVBA Control de Accesos — Plantilla de configuración (planta La Laguna)
 *
 * Copia este archivo a config.php (en el servidor:
 * public_html/controlaccesos-lal/config/config.php) y rellénalo con los datos de la
 * base PROPIA de Control de Accesos. config.php no se sube al repositorio ni
 * lo publica el despliegue: vive sólo en el servidor.
 *
 * PASOS HOSTINGER (una sola vez):
 *   1. hPanel → Bases de datos → MySQL → crear la base (p. ej.
 *      u218429682_lal) y su usuario con contraseña.
 *   2. Copiar aquí host, nombre, usuario y contraseña.
 *   3. Las tablas se crean solas al primer uso; sql/esquema-inicial.sql trae
 *      el esquema por si se prefiere importarlo en phpMyAdmin.
 *   4. Inventar una CLAVE_INSTALACION (abajo) y abrir
 *      https://gestion.avba.com.mx/controlaccesos-lal/login.html: mientras no haya
 *      ninguna cuenta, ofrece crear la primera de Administración pidiendo esa
 *      clave. Ya creada, la instalación se apaga sola.
 */

// ── Base de datos propia de Control de Accesos ────────────
define('DB_HOST', 'localhost');
define('DB_NAME', 'u218429682_lal');
define('DB_USER', 'u218429682_lal');
define('DB_PASS', 'ContraseñaSegura123!');

// ── Primera cuenta de Administración ──────────────────────
// Sólo sirve mientras la base no tiene ninguna cuenta. Al menos 8 caracteres;
// no es la contraseña de nadie. La de la planta ATC NO se borra: con ella se
// instala cada planta nueva (instalar.php).
define('CLAVE_INSTALACION', 'cambia-esta-clave');

// ── Sesiones ──────────────────────────────────────────────
define('TOKEN_TTL', 43200);            // 12 horas (un turno de caseta)

// ── Sitio ─────────────────────────────────────────────────
// Con esta dirección salen las ligas de los correos: con la de otra planta, las empresas llegarían a esa planta
define('SITE_URL', 'https://gestion.avba.com.mx/controlaccesos-lal');

// ── Archivos (fotos de credenciales, PDF) ─────────────────
// Carpeta propia de la plataforma; uploads/accesos/.htaccess la protege y las
// fotos se sirven sólo por descargar.php con sesión.
define('UPLOAD_DIR', __DIR__ . '/../uploads/');

// ── Correo de salida (carnets e incidencias por correo) ───
// No hace falta ponerlo: por omisión se usa el correo del Sistema de Gestión
// (certificaciones@avba.com.mx), el que se configura allá en «Configuración de
// correo»; aquí sólo se lee. Sólo si un día esta plataforma usa otro correo:
// define('CORREO_HOST', 'smtp.hostinger.com');
// define('CORREO_PORT', 465);
// define('CORREO_CIFRADO', 'ssl');      // 'ssl' (puerto 465) o 'tls' (587)
// define('CORREO_USUARIO', 'otro@avba.com.mx');
// define('CORREO_CLAVE', 'su contraseña');
// define('CORREO_DE', 'otro@avba.com.mx');

// ── Hora de la planta ─────────────────────────────────────
// La de sus turnos, sus registros y sus reportes (también la de su base).
// Otras: America/Cancun, America/Hermosillo, America/Mazatlan, America/Tijuana.
date_default_timezone_set('America/Mexico_City');
