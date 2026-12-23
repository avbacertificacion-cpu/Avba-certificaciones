<?php
/**
 * Sembrar el historial de celdas con una copia VIEJA del Excel (CDU; cuidado 48). Sólo desde la terminal del servidor:
 *
 *   php api/sembrar_historial.php /ruta/a/la/copia_vieja.xlsx ["QUIÉN CARGÓ LO DE AHORA"]
 *
 * Lo que trae esa copia y ya no es lo de ahora queda como reemplazado por una carga que esa copia no conoce (a la hora en que se guardó
 * la copia). Así, si alguien la vuelve a subir, no regresa nada. No cambia la base: sólo el historial (personal_celdas). Sirve para las
 * cargas de antes de que existiera el historial.
 */
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require_once __DIR__ . '/../config/config.php';
require_once __DIR__ . '/helpers.php';
require_once __DIR__ . '/Auth.php';
require_once __DIR__ . '/ControlAccesos.php';
require_once __DIR__ . '/Personal.php';

$archivo = (string)($argv[1] ?? '');
if ($archivo === '' || !is_file($archivo)) { fwrite(STDERR, "Uso: php api/sembrar_historial.php <copia_vieja.xlsx> [\"quién cargó lo de ahora\"]\n"); exit(1); }
$pdo = Database::conexion();
$usr = ['id' => 0, 'usuario' => 'semilla', 'nombre' => 'HISTORIAL (SEMILLA)', 'rol' => 'ADMIN'];
$r = (new Personal($pdo))->importar(['modo' => 'revisar', '__sembrar' => 1, '__por' => (string)($argv[2] ?? 'UNA CARGA ANTERIOR')],
    ['tmp_name' => $archivo, 'name' => basename($archivo), 'error' => UPLOAD_ERR_OK, 'size' => (int)filesize($archivo)], $usr);
echo json_encode($r, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT), "\n";
exit(($r['status'] ?? '') === 'ok' ? 0 : 1);
