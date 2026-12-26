<?php
/**
 * AVBA Certificaciones — Generador de Reporte de Inspección
 * Genera el PDF del formato de inspección (fotos + checklist)
 * replicando el formato Word oficial.
 */

use Dompdf\Dompdf;
use Dompdf\Options;

class ReporteInspeccion {

    /**
     * Genera el PDF del reporte de inspección y guarda la URL en equipos.
     * Retorna ['status'=>'success','url'=>'...'] o ['status'=>'error','message'=>'...']
     */
    public static function generar(PDO $pdo, int $equipoId, string $usuarioLogin = ''): array {
        try {
            // Verificar que autoload esté disponible
            if (!class_exists('Dompdf\Dompdf')) {
                $autoload = __DIR__ . '/../vendor/autoload.php';
                if (!file_exists($autoload)) {
                    return ['status' => 'error', 'message' => 'Composer vendor no encontrado. Ejecuta composer install.'];
                }
                require_once $autoload;
            }

            // Obtener nombre completo del inspector y su firma
            $nombreInspector = $usuarioLogin;
            $firmaImagenUrl = '';
            $numeroInspector = '';
            if ($usuarioLogin) {
                $stmtU = $pdo->prepare("SELECT id, nombre, firma_imagen FROM usuarios WHERE usuario = ?");
                $stmtU->execute([$usuarioLogin]);
                $u = $stmtU->fetch();
                if ($u && $u['nombre']) {
                    $nombreInspector = $u['nombre'];
                    $firmaImagenUrl = $u['firma_imagen'] ?? '';
                    $numeroInspector = (string)$u['id'];
                }
            }

            // Cargar datos del equipo
            $stmt = $pdo->prepare(
                "SELECT e.*,
                        DATE_FORMAT(e.fecha_inspeccion, '%d/%m/%Y') AS fecha_fmt,
                        e.prueba_carga
                 FROM equipos e WHERE e.id = ?"
            );
            $stmt->execute([$equipoId]);
            $equipo = $stmt->fetch();
            if (!$equipo) return ['status' => 'error', 'message' => 'Equipo no encontrado.'];

            // Decodificar prueba_carga JSON
            $pruebaCarga = [];
            if (!empty($equipo['prueba_carga'])) {
                $pruebaCarga = json_decode($equipo['prueba_carga'], true) ?? [];
            }

            // Cargar checklist con nombres de sección
            $stmt2 = $pdo->prepare(
                "SELECT ci.seccion, ci.tag, ci.descripcion, ci.orden,
                        COALESCE(ic.valor, '') AS valor,
                        COALESCE(cs.nombre, ci.seccion) AS seccion_nombre
                 FROM checklist_items ci
                 INNER JOIN maquinaria_tipos mt ON mt.id = ci.maquinaria_tipo_id
                     AND mt.nombre = ?
                 LEFT JOIN inspeccion_checklist ic ON ic.tag = ci.tag
                     AND ic.equipo_id = ?
                 LEFT JOIN checklist_secciones cs ON cs.maquinaria_tipo_id = mt.id
                     AND cs.codigo = ci.seccion
                 ORDER BY ci.seccion, ci.orden"
            );
            $stmt2->execute([$equipo['maquinaria'] ?? '', $equipoId]);
            $checklistItems = $stmt2->fetchAll();

            // Agrupar checklist por sección
            $checklist = [];
            foreach ($checklistItems as $item) {
                $sec = $item['seccion'];
                if (!isset($checklist[$sec])) {
                    $checklist[$sec] = [
                        'nombre' => $item['seccion_nombre'],
                        'items'  => []
                    ];
                }
                $checklist[$sec]['items'][] = $item;
            }

            // Obtener fotos (máximo 9)
            $fotos = self::obtenerFotos($equipo['evidencia_url'] ?? '');

            // Construir HTML
            $html = self::buildHtml($equipo, $checklist, $fotos, $nombreInspector, $numeroInspector, $pruebaCarga, $firmaImagenUrl);

            // Generar PDF con DOMPDF
            if (!class_exists('Dompdf\Dompdf')) {
                require_once __DIR__ . '/../vendor/autoload.php';
            }

            $opts = new Options();
            $opts->set('isRemoteEnabled', false);
            $opts->set('isHtml5ParserEnabled', true);
            $opts->set('defaultFont', 'Arial');

            $dompdf = new Dompdf($opts);
            $dompdf->loadHtml($html, 'UTF-8');
            $dompdf->setPaper('Letter', 'portrait');
            $dompdf->render();

            // Guardar PDF
            $carpeta = rtrim(UPLOAD_DIR, '/\\') . DIRECTORY_SEPARATOR . 'reportes' . DIRECTORY_SEPARATOR;
            if (!is_dir($carpeta) && !mkdir($carpeta, 0755, true)) {
                return ['status' => 'error', 'message' => "No se pudo crear carpeta: {$carpeta}"];
            }

            $control  = preg_replace('/[^a-zA-Z0-9\-_]/', '_', $equipo['control'] ?? $equipoId);
            /* uploads/ se sirve tal cual: con el nombre «Reporte_AVBA_<folio>.pdf»
               cualquiera que conociera un folio (sale impreso y en la validación
               pública) bajaba el reporte, con la firma del inspector. Ahora lleva
               una parte al azar; al regenerarlo se reusa la del mismo registro,
               para no dejar copias. Todos leen equipos.reporte_url, nadie arma
               el nombre a partir del folio. */
            $previo   = basename((string)parse_url((string)($equipo['reporte_url'] ?? ''), PHP_URL_PATH));
            $archivo  = preg_match('/^Reporte_AVBA_' . preg_quote($control, '/') . '_[0-9a-f]{16}\.pdf$/', $previo)
                ? $previo
                : "Reporte_AVBA_{$control}_" . bin2hex(random_bytes(8)) . '.pdf';
            $rutaPDF  = $carpeta . $archivo;
            $urlPDF   = rtrim(UPLOAD_URL, '/') . '/reportes/' . $archivo;

            $bytes = $dompdf->output();
            if (!$bytes) return ['status' => 'error', 'message' => 'DOMPDF no generó contenido.'];
            if (file_put_contents($rutaPDF, $bytes) === false) {
                error_log("[ReporteInspeccion] no se pudo escribir {$rutaPDF}");
                return ['status' => 'error', 'message' => 'No se pudo guardar el reporte PDF en el servidor.'];
            }

            // Guardar URL en equipos
            $pdo->prepare("UPDATE equipos SET reporte_url = ? WHERE id = ?")
                ->execute([$urlPDF, $equipoId]);

            // Si Calidad cambió el folio, la copia anterior (con su parte al azar,
            // sólo de este registro) ya no la usa nadie.
            if ($previo !== $archivo && preg_match('/^Reporte_AVBA_[A-Za-z0-9_-]+_[0-9a-f]{16}\.pdf$/', $previo)
                && is_file($carpeta . $previo)) {
                @unlink($carpeta . $previo);
            }

            // La copia de nombre adivinable que dejó la versión anterior
            // («Reporte_AVBA_<folio>.pdf», la del folio actual o la del nombre
            // que tenía guardado este registro) ya quedó sustituida por la
            // nueva: se borra para que deje de bajarse sabiendo el folio.
            self::borrarReportesAdivinables($pdo, $carpeta, ["Reporte_AVBA_{$control}.pdf", $previo]);

            return ['status' => 'success', 'url' => $urlPDF];

        } catch (Exception $e) {
            return ['status' => 'error', 'message' => $e->getMessage()];
        }
    }

    /**
     * Borra los reportes con el nombre de antes del cambio a nombres al azar:
     * exactamente «Reporte_AVBA_<folio>.pdf» (sin los 16 hexadecimales), sólo
     * en uploads/reportes y sólo si ningún equipo lo tiene todavía en
     * reporte_url en ninguna división: comparten uploads/ y otra puede tener
     * el mismo folio apuntando a ese archivo hasta que regenere el suyo. Si no
     * se puede revisar alguna base, no se borra (queda como estaba).
     */
    private static function borrarReportesAdivinables(PDO $pdo, string $carpeta, array $nombres): void {
        $nombres = array_filter(array_unique($nombres), fn($n) =>
            preg_match('/^Reporte_AVBA_[A-Za-z0-9_-]+\.pdf$/', $n) && !preg_match('/_[0-9a-f]{16}\.pdf$/', $n)
            && is_file($carpeta . $n));
        if (!$nombres) return;

        // Todas las bases configuradas, no sólo las que contestan
        // (Divisiones::conexiones() omite en silencio la que no abre).
        $bases = [$pdo];
        if (class_exists('Divisiones')) {
            try {
                foreach (array_keys(Divisiones::bases()) as $division) {
                    $c = Divisiones::conexion($division);
                    if (!$c) return;                       // no responde: no se sabe si lo usa
                    if ($c !== $pdo) $bases[] = $c;
                }
            } catch (\Throwable $e) { return; }
        } elseif (defined('DB_DIVISIONES') && DB_DIVISIONES) {
            return;                                        // hay divisiones y no hay cómo revisarlas
        }
        foreach ($nombres as $nombre) {
            foreach ($bases as $c) {
                try {
                    // El nombre del archivo de la URL guardada, en cualquiera de
                    // sus formas (relativa, absoluta, con «?v=» al final).
                    $st = $c->prepare("SELECT 1 FROM equipos
                                        WHERE SUBSTRING_INDEX(SUBSTRING_INDEX(reporte_url, '?', 1), '/', -1) = ? LIMIT 1");
                    $st->execute([$nombre]);
                    if ($st->fetchColumn()) continue 2;   // alguien lo sigue usando
                } catch (\Throwable $e) {
                    continue 2;                            // sin poder revisar, se deja
                }
            }
            if (@unlink($carpeta . $nombre)) {
                error_log("[ReporteInspeccion] borrado el reporte de nombre adivinable {$nombre}");
            }
        }
    }

    // ── Obtener rutas locales de fotos ────────────────────────
    private static function buildPruebaCargaHtml(array $pruebaCarga): string {
        if (empty($pruebaCarga)) return '';
        $plantilla = $pruebaCarga['plantilla'] ?? '';
        unset($pruebaCarga['plantilla']);
        if (empty($pruebaCarga)) return '';

        $html = "<div style='margin-top:12px;page-break-before:avoid'>
<div style='text-align:center;font-size:11px;font-weight:bold;margin-bottom:6px'>
  RESULTADO DE PRUEBA DE CARGA
</div>
<table style='width:100%;border-collapse:collapse;font-size:9px'>
<thead><tr style='background:#d0d8e8;border:1px solid #999'>
  <th style='padding:5px;border-right:1px solid #999;text-align:left;font-weight:bold'>Tipo de Prueba</th>";

        /* Sólo las filas son pruebas. Los datos de captura única —la altura
           total bajo gancho de la grúa torre, el CML, la capacidad— son texto,
           no filas: antes se tomaban los encabezados del primer elemento, que
           en la grúa torre es «altura_total», y la tabla salía sin nombres de
           columna y con una fila vacía. Van en un renglón al final de la tabla. */
        $e     = fn($v) => htmlspecialchars((string)$v, ENT_QUOTES, 'UTF-8');
        $filas = array_filter($pruebaCarga, 'is_array');
        $unicos = array_filter($pruebaCarga, fn($v) => !is_array($v) && trim((string)$v) !== '');
        $nombres = ['peso' => 'Peso', 'radio' => 'Radio (m)', 'pluma' => 'Pluma (m)', 'angulo' => 'Ángulo (°)',
                    'altura' => 'Altura (m)', 'resultado' => 'Resultado', 'duracion' => 'Duración (min)',
                    'deformacion' => 'Deformación (mm)', 'inclin' => 'Inclinación (°)', 'extension' => 'Extensión (m)',
                    'flecha' => 'Flecha (mm)', 'luz' => 'Claro (m)', 'altura_total' => 'Altura total bajo gancho (m)',
                    'cml' => 'CML', 'capacidad' => 'Capacidad', 'factor' => 'Factor (%)', 'tipo_plataforma' => 'Tipo de plataforma'];
        $nombres['peso'] = in_array($plantilla, ['dictamen_mewp.html', 'dictamen_ptem.html'], true) ? 'Peso (kg)' : 'Peso (TON)';
        $cols = [];
        foreach ($filas as $f) foreach ($f as $k => $v) if (!is_array($v) && !in_array($k, $cols, true)) $cols[] = $k;
        foreach ($cols as $col) {
            $html .= "<th style='padding:5px;border-right:1px solid #999;text-align:center;font-weight:bold'>" . $e($nombres[$col] ?? $col) . "</th>";
        }

        $html .= "</tr></thead><tbody>";
        $bg = 0;
        foreach ($filas as $tipoFila => $datos) {
            $bgColor = ($bg++ % 2 === 0) ? '#f5f5f5' : '#fff';
            $html .= "<tr style='background:{$bgColor};border:1px solid #ccc'>
  <td style='padding:4px 5px;border-right:1px solid #ccc;font-weight:600'>" . $e($tipoFila) . "</td>";
            foreach ($cols as $col) {
                $valor = is_array($datos[$col] ?? null) ? '' : (string)($datos[$col] ?? '');
                $html .= "<td style='padding:4px 5px;border-right:1px solid #ccc;text-align:center'>" . $e($valor) . "</td>";
            }
            $html .= "</tr>";
        }
        if ($unicos) {
            $html .= "<tr><td colspan='" . (count($cols) + 1) . "' style='padding:4px 5px;border:1px solid #ccc'>";
            foreach ($unicos as $k => $v) $html .= '<b>' . $e($nombres[$k] ?? $k) . ':</b> ' . $e($v) . ' &nbsp; ';
            $html .= "</td></tr>";
        }
        $html .= "</tbody></table></div>";
        return $html;
    }

    /** La prueba hidrostática, con los mismos renglones que el dictamen. */
    private static function buildPruebaHidroHtml($valor): string {
        if (!class_exists('PruebaHidrostatica')) require_once __DIR__ . '/PruebaHidrostatica.php';
        $ph = PruebaHidrostatica::leer($valor);
        if (!$ph) return '';
        $e   = fn($v) => htmlspecialchars((string)$v, ENT_QUOTES, 'UTF-8');
        $res = PruebaHidrostatica::resultado($ph);
        $color = $res === 'APROBADA' ? '#1f6f3a' : ($res === 'NO APROBADA' ? '#a32d2d' : '#555');
        $html = "<div style='margin-top:12px;page-break-before:avoid'>
<div style='text-align:center;font-size:11px;font-weight:bold;margin-bottom:6px'>RESULTADO DE PRUEBA HIDROSTÁTICA</div>
<table style='width:100%;border-collapse:collapse;font-size:9px'>";
        // Dos datos por renglón: así cabe en la página 1 junto con la firma.
        $renglones = PruebaHidrostatica::renglones($ph);
        $td = "padding:3px 5px;border:1px solid #ccc";
        foreach (array_chunk($renglones, 2) as $i => $par) {
            $bgColor = $i % 2 === 0 ? '#f5f5f5' : '#fff';
            $html .= "<tr style='background:{$bgColor}'>";
            foreach ($par as [$es, , $val]) {
                $html .= "<td style='{$td};font-weight:600;width:22%'>" . $e($es) . "</td><td style='{$td};width:28%'>" . $val . "</td>";
            }
            if (count($par) === 1) $html .= "<td style='{$td}' colspan='2'></td>";
            $html .= "</tr>";
        }
        $html .= "<tr><td colspan='4' style='padding:5px;border:1px solid #ccc;font-weight:bold;color:{$color}'>Resultado: " . $e($res) . "</td></tr>";
        if (trim((string)($ph['observaciones'] ?? '')) !== '') {
            $html .= "<tr><td colspan='4' style='{$td}'><b>Observaciones:</b> " . nl2br($e($ph['observaciones'])) . "</td></tr>";
        }
        return $html . "</table></div>";
    }

    private static function obtenerFotos(string $evidenciaUrl): array {
        if (!$evidenciaUrl) return [];

        // Convertir URL a ruta local
        $localPath = str_replace(
            rtrim(UPLOAD_URL, '/'),
            rtrim(UPLOAD_DIR, '/'),
            rtrim($evidenciaUrl, '/')
        ) . '/';

        if (!is_dir($localPath)) return [];

        $archivos = glob($localPath . '*.{jpg,jpeg,png,JPG,JPEG,PNG}', GLOB_BRACE);
        if (!$archivos) return [];

        sort($archivos, SORT_NATURAL | SORT_FLAG_CASE);   // Evidencia_10 después de la 9
        return array_slice($archivos, 0, 9);
    }

    // ── Construir HTML del reporte ────────────────────────────
    private static function buildHtml(array $eq, array $checklist, array $fotos, string $inspector = '', string $numeroInsp = '', array $pruebaCarga = [], string $firmaUrl = ''): string {

        $gdDisponible = extension_loaded('gd');

        // Logo en base64 (solo si GD está disponible)
        $logoTag = '';
        if ($gdDisponible) {
            $logoPath = __DIR__ . '/../icon-192.png';
            if (file_exists($logoPath)) {
                $b64     = base64_encode(file_get_contents($logoPath));
                $logoTag = "<img src='data:image/png;base64,{$b64}' style='width:60px;height:60px;object-fit:contain'>";
            }
        } else {
            $logoTag = "<div style='width:60px;height:60px;background:#185FA5;color:white;font-size:10px;font-weight:bold;display:flex;align-items:center;justify-content:center;border-radius:8px'>AVBA</div>";
        }

        $cliente    = htmlspecialchars($eq['cliente']          ?? '');
        $domicilio  = htmlspecialchars($eq['direccion']        ?? '');
        $maquinaria = htmlspecialchars($eq['maquinaria']       ?? '');
        $marca      = htmlspecialchars($eq['marca']            ?? '');
        $modelo     = htmlspecialchars($eq['modelo']           ?? '');
        $serie      = htmlspecialchars($eq['serie']            ?? '');
        $idEquipo   = htmlspecialchars($eq['id_equipo']        ?? '');
        $fecha      = htmlspecialchars($eq['fecha_fmt']        ?? '');
        $capacidad  = htmlspecialchars($eq['capacidad']        ?? '');
        // Año del folio = año de la inspección (ver formatoFolio), no el de hoy.
        $control    = htmlspecialchars(formatoFolio((string)($eq['control'] ?? ''), $eq['fecha_inspeccion'] ?? null));
        $numeroStr  = htmlspecialchars($numeroInsp ?? '');

        // ── Grilla de fotos (3x3, solo celdas con foto) ──────────
        $fotosHtml  = '';
        $totalFotos = min(9, count($fotos));
        for ($i = 0; $i < 9; $i++) {
            $tienesFoto = $gdDisponible && isset($fotos[$i]) && file_exists($fotos[$i]);
            if ($tienesFoto) {
                $b64  = base64_encode(file_get_contents($fotos[$i]));
                $ext  = strtolower(pathinfo($fotos[$i], PATHINFO_EXTENSION));
                $mime = ($ext === 'png') ? 'image/png' : 'image/jpeg';
                $fotosHtml .= "<td style='border:1px solid #ccc;width:33%;height:140px;text-align:center;vertical-align:middle;padding:3px'>
                    <img src='data:{$mime};base64,{$b64}' style='max-width:100%;max-height:132px;object-fit:contain'>
                </td>";
            } else {
                // Celda vacía sin texto
                $fotosHtml .= "<td style='border:1px solid #eee;width:33%;height:140px;background:#fafafa'></td>";
            }
            if ($i === 2 || $i === 5) $fotosHtml .= '</tr><tr>';
        }

        // ── Checklist por secciones ───────────────────────────
        $checklistHtml = '';
        $secNum = 0;
        foreach ($checklist as $secCodigo => $secData) {
            $secNum++;
            $nombre = htmlspecialchars($secData['nombre']);
            $items  = $secData['items'];
            $total  = count($items);
            $mitad  = (int) ceil($total / 2);
            $izq    = array_slice($items, 0, $mitad);
            $der    = array_slice($items, $mitad);

            $checklistHtml .= "
            <tr>
              <td colspan='4' style='background:#d0d8e8;font-weight:bold;font-size:10px;
                  padding:4px 6px;text-align:center;border:1px solid #999'>
                {$secNum}. &nbsp; {$nombre}
              </td>
            </tr>
            <tr style='background:#e8ecf4;font-size:9px'>
              <td style='border:1px solid #bbb;padding:3px 5px;font-weight:bold'>ITEM</td>
              <td style='border:1px solid #bbb;padding:3px;width:50px;font-weight:bold;text-align:center'></td>
              <td style='border:1px solid #bbb;padding:3px 5px;font-weight:bold'>ITEM</td>
              <td style='border:1px solid #bbb;padding:3px;width:50px;font-weight:bold;text-align:center'></td>
            </tr>";

            $maxRows = max(count($izq), count($der));
            for ($r = 0; $r < $maxRows; $r++) {
                $itemIzq = $izq[$r] ?? null;
                $itemDer = $der[$r] ?? null;

                $numIzq  = $itemIzq ? ($r + 1) . '. ' . htmlspecialchars($itemIzq['descripcion']) : '';
                $valIzq  = $itemIzq ? self::valorLabel($itemIzq['valor']) : '';
                $numDer  = $itemDer ? ($mitad + $r + 1) . '. ' . htmlspecialchars($itemDer['descripcion']) : '';
                $valDer  = $itemDer ? self::valorLabel($itemDer['valor']) : '';

                $colorIzq = $itemIzq ? self::valorColor($itemIzq['valor']) : '#000';
                $colorDer = $itemDer ? self::valorColor($itemDer['valor']) : '#000';

                $checklistHtml .= "
                <tr style='font-size:9px'>
                  <td style='border:1px solid #ddd;padding:2px 5px'>{$numIzq}</td>
                  <td style='border:1px solid #ddd;padding:2px;text-align:center;font-weight:bold;color:{$colorIzq}'>{$valIzq}</td>
                  <td style='border:1px solid #ddd;padding:2px 5px'>{$numDer}</td>
                  <td style='border:1px solid #ddd;padding:2px;text-align:center;font-weight:bold;color:{$colorDer}'>{$valDer}</td>
                </tr>";
            }
        }

        /* El documento se arma en $html: página 1 (encabezado, datos y fotos),
           después las pruebas (de carga o hidrostática) y la firma, y en la
           página 2 el formato de inspección con el checklist. Aquí había un
           «return» que devolvía sólo la página 1: todo lo demás nunca se
           imprimía. */
        $html = "<!DOCTYPE html>
<html>
<head>
<meta charset='UTF-8'>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: Arial, sans-serif; font-size: 10px; color: #1a1a1a; }
  .page-break { page-break-before: always; }
  table { border-collapse: collapse; width: 100%; }
</style>
</head>
<body>

<!-- ══ PÁGINA 1: Encabezado + Datos + Fotos ══ -->
<table style='width:100%;margin-bottom:6px'>
  <tr>
    <td style='text-align:center;vertical-align:middle'>
      <div style='font-size:16px;font-weight:bold;text-transform:uppercase'>Formato de Inspección</div>
      <div style='font-size:9px;margin-top:3px'>AVBA INSPECTIONS, CERTIFICATIONS AND MAINTENANCE, S.A.S de C.V</div>
    </td>
    <td style='width:70px;text-align:right;vertical-align:top'>
      {$logoTag}
    </td>
  </tr>
</table>

<!-- Datos del equipo -->
<table style='width:100%;border-collapse:collapse;margin-bottom:8px;font-size:9px'>
  <tr>
    <td colspan='4' style='background:#c8d0dc;font-weight:bold;padding:3px 6px;border:1px solid #999'>
      Cliente: <span style='font-weight:normal'>{$cliente}</span>
    </td>
  </tr>
  <tr>
    <td colspan='4' style='padding:3px 6px;border:1px solid #ccc'>
      <span style='font-size:8px;color:#555'>Address</span><br>
      Domicilio: {$domicilio}
    </td>
  </tr>
  <tr>
    <td colspan='4' style='padding:3px 6px;border:1px solid #ccc'>
      <span style='font-size:8px;color:#555'>Machinery</span><br>
      Maquinaria: {$maquinaria} &nbsp;&nbsp; Capacidad: {$capacidad}
    </td>
  </tr>
  <tr>
    <td style='padding:3px 6px;border:1px solid #ccc;width:33%'>
      <span style='font-size:8px;color:#555'>Manufacturer</span><br>
      Marca: {$marca}
    </td>
    <td style='padding:3px 6px;border:1px solid #ccc;width:33%'>
      <span style='font-size:8px;color:#555'>Model</span><br>
      Modelo: {$modelo}
    </td>
    <td colspan='2' style='padding:3px 6px;border:1px solid #ccc'>
      <span style='font-size:8px;color:#555'>Serie Number</span><br>
      No. Serie: {$serie}
    </td>
  </tr>
  <tr>
    <td colspan='2' style='padding:3px 6px;border:1px solid #ccc'>
      <span style='font-size:8px;color:#555'>Id Number</span><br>
      No. Identificación: {$idEquipo}
    </td>
    <td colspan='2' style='padding:3px 6px;border:1px solid #ccc'>
      <span style='font-size:8px;color:#555'>Issue Date</span><br>
      Fecha de inspección: {$fecha}
    </td>
  </tr>
  <tr>
    <td colspan='2' style='padding:3px 6px;border:1px solid #ccc'>
      Folio de control: <strong>{$control}</strong>
    </td>
    <td style='padding:3px 6px;border:1px solid #ccc'>
      <span style='font-size:8px;color:#555'>No. Inspector</span><br>
      {$numeroStr}
    </td>
    <td style='padding:3px 6px;border:1px solid #ccc'>
      Elaborado por: <strong>" . htmlspecialchars($inspector) . "</strong>
    </td>
  </tr>
</table>

<!-- Reporte fotográfico -->
<div style='text-align:center;font-size:13px;font-weight:bold;
    text-decoration:underline;margin-bottom:6px'>
  REPORTE FOTOGRÁFICO
</div>

<table style='width:100%;border-collapse:collapse;margin-bottom:8px'>
  <tr>{$fotosHtml}</tr>
</table>";

        // Agregar tabla de prueba de carga si existen datos
        if (!empty($pruebaCarga)) {
            $html .= self::buildPruebaCargaHtml($pruebaCarga);
        }

        // Prueba hidrostática (recipientes sujetos a presión)
        if (!empty($eq['prueba_hidrostatica'])) {
            $html .= self::buildPruebaHidroHtml($eq['prueba_hidrostatica']);
        }

        // Agregar firma del inspector si existe
        if ($firmaUrl) {
            $firmaTag = '';
            $firmaPath = __DIR__ . '/../' . ltrim($firmaUrl, '/');
            if (file_exists($firmaPath)) {
                if (extension_loaded('gd') && file_exists($firmaPath)) {
                    $b64 = base64_encode(file_get_contents($firmaPath));
                    $firmaTag = "<img src='data:image/png;base64,{$b64}' style='width:120px;height:60px;object-fit:contain'>";
                }
            }
            if ($firmaTag) {
                $html .= "
<div style='margin-top:16px;text-align:center;page-break-inside:avoid'>
  <div style='font-size:11px;font-weight:bold;margin-bottom:8px'>Firma del Inspector</div>
  <div style='border-top:1px solid #333;padding-top:4px'>{$firmaTag}</div>
  <div style='font-size:9px;margin-top:4px'>" . htmlspecialchars($inspector) . "</div>
</div>";
            }
        }

        $html .= "

<!-- ══ PÁGINA 2+: INSPECCIÓN (Checklist) ══ -->
<div class='page-break'></div>

<table style='width:100%;margin-bottom:6px'>
  <tr>
    <td style='text-align:center;vertical-align:middle'>
      <div style='font-size:16px;font-weight:bold;text-transform:uppercase'>Formato de Inspección</div>
      <div style='font-size:9px;margin-top:3px'>AVBA INSPECTIONS, CERTIFICATIONS AND MAINTENANCE, S.A.S de C.V</div>
    </td>
    <td style='width:70px;text-align:right;vertical-align:top'>
      {$logoTag}
    </td>
  </tr>
</table>

<table style='width:100%;border-collapse:collapse;margin-bottom:4px'>
  <tr>
    <td colspan='4' style='background:#c8d0dc;font-weight:bold;font-size:11px;
        padding:5px;text-align:center;border:1px solid #999'>
      INSPECCIÓN
    </td>
  </tr>
  {$checklistHtml}
</table>

</body>
</html>";
        return $html;
    }

    private static function valorLabel(string $val): string {
        return match($val) {
            'C'  => 'C',
            'NC' => 'NC',
            'NA' => 'N/A',
            default => ''
        };
    }

    private static function valorColor(string $val): string {
        return match($val) {
            'C'  => '#2e7d32',
            'NC' => '#c62828',
            'NA' => '#555555',
            default => '#000000'
        };
    }
}
