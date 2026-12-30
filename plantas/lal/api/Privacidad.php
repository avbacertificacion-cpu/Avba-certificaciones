<?php
/* ══════════════════════════════════════════════════════════════
   LA ACEPTACIÓN DEL AVISO DE PRIVACIDAD (cuidado 66; sólo LAL)

   Pedido del usuario (29/12/2026): «Al iniciar sesión deberá pedir aceptar el aviso de privacidad o también podrán leerlo. Eso solamente la primera vez que acepten la invitación.»
   La cuenta de una empresa (PROVEEDOR) no ve ni sube nada hasta que lo acepta (api/index.php responde AVISO_PRIVACIDAD y proveedor.html enseña la pantalla). Una vez por cuenta: no se
   vuelve a pedir aunque se le mande otra contraseña. Queda quién, cuándo y qué versión. El texto está en js/aviso-privacidad.js.
   En el área de pruebas también se pide (el usuario, 29/12/2026: «Sí»; antes no): una vez por empresa, y otra vez al «Empezar de nuevo».
   ══════════════════════════════════════════════════════════════ */
final class Privacidad {
    public const VERSION = '26-12-30';           // la misma que js/aviso-privacidad.js; a lo más 10 letras (la columna)
    private PDO $pdo;
    public function __construct(PDO $pdo) {
        $this->pdo = $pdo;
        $pdo->exec("CREATE TABLE IF NOT EXISTS doc_privacidad (
            usuario_id INT PRIMARY KEY,
            empresa_id INT NOT NULL,
            usuario VARCHAR(50) NOT NULL DEFAULT '',
            version VARCHAR(10) NOT NULL,
            aceptado DATETIME NOT NULL,
            KEY idx_empresa (empresa_id)
          ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
    }
    /** SIN_AVISO_PRIVACIDAD sólo cuenta en las pruebas de esta computadora (MODO_PRUEBAS): en la planta no se puede apagar */
    public static function sePide(): bool {
        return !(defined('MODO_PRUEBAS') && MODO_PRUEBAS && defined('SIN_AVISO_PRIVACIDAD') && SIN_AVISO_PRIVACIDAD);
    }
    /** ¿A esta cuenta le falta aceptarlo? La vista previa de los perfiles sólo mira: no se le pide */
    public function falta(array $usr): bool {
        if (!self::sePide() || !empty($usr['vista_previa'])) return false;
        $st = $this->pdo->prepare("SELECT 1 FROM doc_privacidad WHERE usuario_id = ?"); $st->execute([(int)$usr['id']]);
        return !$st->fetchColumn();
    }
    /** DOC_PRIVACIDAD {acepto: 1, version}: la aceptó la cuenta de la empresa. Si ya la había aceptado, se queda la primera */
    public function aceptar(array $p, array $usr, int $empresaId): array {
        if (!empty($usr['vista_previa'])) return ['status' => 'error', 'message' => 'Vista previa: aquí sólo se ve.'];
        if ((string)($p['acepto'] ?? '') !== '1') return ['status' => 'error', 'message' => 'Para entrar tienes que aceptar el aviso de privacidad.'];
        if ((string)($p['version'] ?? '') !== self::VERSION) return ['status' => 'error', 'codigo' => 'OTRA_VERSION', 'message' => 'El aviso cambió: vuelve a cargar la página para leerlo.'];
        $this->pdo->prepare("INSERT IGNORE INTO doc_privacidad (usuario_id, empresa_id, usuario, version, aceptado) VALUES (?, ?, ?, ?, ?)")
                  ->execute([(int)$usr['id'], $empresaId, mb_substr((string)$usr['usuario'], 0, 50), self::VERSION, date('Y-m-d H:i:s', ControlAccesos::ahora())]);
        return ['status' => 'success', 'message' => 'Gracias. Quedó registrado que aceptaste el aviso de privacidad.'];
    }
    /** Cuándo lo aceptó cada cuenta de una empresa: [usuario_id => fecha] */
    public function deEmpresa(int $empresaId): array {
        $st = $this->pdo->prepare("SELECT usuario_id, aceptado FROM doc_privacidad WHERE empresa_id = ?"); $st->execute([$empresaId]);
        return $st->fetchAll(PDO::FETCH_KEY_PAIR);
    }
}
