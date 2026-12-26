<?php
/**
 * AVBA Certificaciones — Exámenes de evaluación para candidatos.
 *
 * Sirve para un caso concreto: mandarle un enlace a alguien que todavía no es
 * cliente —un candidato a operador— para que se identifique, presente un
 * examen teórico y quede su calificación registrada.
 *
 * Tres decisiones que conviene entender antes de tocar nada:
 *
 * 1. El acceso NO inventa un mecanismo nuevo. Se apoya en las sesiones de
 *    acceso que ya existen para los cursos de independientes: el candidato
 *    entra con el identificador CUR-XXXXXX y su contraseña, igual que un
 *    participante. Un sistema de cuentas paralelo sería otra puerta que
 *    mantener y otra que puede quedar mal cerrada.
 *
 * 2. La calificación la pone el servidor, nunca el navegador. Las respuestas
 *    correctas jamás se mandan al cliente: si viajaran, bastaría abrir la
 *    consola para ver el examen resuelto. Lo que llega del navegador son
 *    opciones elegidas, y aquí se comparan contra la base.
 *
 * 3. Aprobar NO certifica a nadie. El que pasa entra a la cola de Calidad como
 *    candidato, y son ellos quienes deciden si procede. Un examen en línea, sin
 *    práctica ni instructor presente, no sustenta una constancia DC-3; tratarlo
 *    como si lo hiciera es un hallazgo de auditoría esperando a ocurrir.
 */

class Examenes {

    private PDO $pdo;

    /** Estados por los que pasa un intento. */
    private const ESTADOS = ['EN_CURSO', 'TERMINADO', 'EXPIRADO'];

    /** Gracia por el envío y la red antes de marcar una entrega fuera de tiempo. */
    private const GRACIA_SEG = 120;

    /**
     * Plazo final, contado después del tiempo del examen. La entrega tardía se
     * acepta (marcada) para no castigar a quien perdió la señal, pero un
     * intento no puede quedar abierto días: pasado esto vence y ya no se
     * califica.
     */
    private const PLAZO_EXTRA_SEG = 86400;

    public function __construct(PDO $pdo) {
        $this->pdo = $pdo;
        $this->migrar();
    }

    // ══════════════════════════════════════════════════════════
    //  ESQUEMA
    // ══════════════════════════════════════════════════════════

    /**
     * Cada bloque en su propio try: si una tabla falla —permisos, una versión
     * de MariaDB que no traga algo— las demás siguen creándose, y sobre todo el
     * constructor no lanza. index.php construye TODAS las clases antes de
     * enrutar, así que una excepción aquí tumbaría hasta el login.
     */
    private function migrar(): void {
        try {
            $this->pdo->exec("
                CREATE TABLE IF NOT EXISTS examenes (
                  id                  INT AUTO_INCREMENT PRIMARY KEY,
                  clave               VARCHAR(40)  NOT NULL,
                  nombre              VARCHAR(200) NOT NULL,
                  descripcion         TEXT NULL,
                  curso_id            INT NULL,
                  num_preguntas       INT NOT NULL DEFAULT 20,
                  calificacion_minima DECIMAL(5,2) NOT NULL DEFAULT 80.00,
                  minutos             INT NOT NULL DEFAULT 40,
                  intentos_max        INT NOT NULL DEFAULT 1,
                  activo              TINYINT NOT NULL DEFAULT 1,
                  created_at          TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                  UNIQUE KEY uk_clave (clave)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            ");
        } catch (\Throwable $e) { error_log('[Examenes] migrar examenes: ' . $e->getMessage()); }

        try {
            $this->pdo->exec("
                CREATE TABLE IF NOT EXISTS examen_preguntas (
                  id          INT AUTO_INCREMENT PRIMARY KEY,
                  examen_id   INT NOT NULL,
                  texto       TEXT NOT NULL,
                  referencia  VARCHAR(250) NULL,
                  orden       INT NOT NULL DEFAULT 0,
                  activa      TINYINT NOT NULL DEFAULT 1,
                  KEY idx_examen (examen_id)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            ");
        } catch (\Throwable $e) { error_log('[Examenes] migrar preguntas: ' . $e->getMessage()); }

        try {
            $this->pdo->exec("
                CREATE TABLE IF NOT EXISTS examen_opciones (
                  id          INT AUTO_INCREMENT PRIMARY KEY,
                  pregunta_id INT NOT NULL,
                  texto       VARCHAR(600) NOT NULL,
                  correcta    TINYINT NOT NULL DEFAULT 0,
                  orden       INT NOT NULL DEFAULT 0,
                  KEY idx_pregunta (pregunta_id)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            ");
        } catch (\Throwable $e) { error_log('[Examenes] migrar opciones: ' . $e->getMessage()); }

        /*
         * El intento guarda copia de los datos del candidato en vez de sólo
         * apuntar al participante: cuando alguien presenta el examen todavía no
         * es nadie en el sistema, y si después se corrige su expediente el
         * examen tiene que seguir diciendo con qué datos lo presentó.
         */
        try {
            $this->pdo->exec("
                CREATE TABLE IF NOT EXISTS examen_intentos (
                  id               INT AUTO_INCREMENT PRIMARY KEY,
                  examen_id        INT NOT NULL,
                  sesion_acceso_id INT NULL,
                  participante_id  INT NULL,
                  token            CHAR(32) NOT NULL,
                  nombre_completo  VARCHAR(300) NOT NULL,
                  curp             VARCHAR(18)  NULL,
                  puesto           VARCHAR(200) NULL,
                  empresa_nombre   VARCHAR(300) NULL,
                  correo           VARCHAR(200) NULL,
                  telefono         VARCHAR(40)  NULL,
                  estado           VARCHAR(20)  NOT NULL DEFAULT 'EN_CURSO',
                  total_preguntas  INT NOT NULL DEFAULT 0,
                  aciertos         INT NOT NULL DEFAULT 0,
                  calificacion     DECIMAL(5,2) NOT NULL DEFAULT 0,
                  aprobado         TINYINT NOT NULL DEFAULT 0,
                  iniciado_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                  terminado_at     DATETIME NULL,
                  ip               VARCHAR(45) NULL,
                  UNIQUE KEY uk_token (token),
                  KEY idx_examen (examen_id),
                  KEY idx_estado (estado)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            ");
        } catch (\Throwable $e) { error_log('[Examenes] migrar intentos: ' . $e->getMessage()); }

        try {
            $this->pdo->exec("
                CREATE TABLE IF NOT EXISTS examen_respuestas (
                  id          INT AUTO_INCREMENT PRIMARY KEY,
                  intento_id  INT NOT NULL,
                  pregunta_id INT NOT NULL,
                  opcion_id   INT NULL,
                  correcta    TINYINT NOT NULL DEFAULT 0,
                  UNIQUE KEY uk_intento_pregunta (intento_id, pregunta_id),
                  KEY idx_intento (intento_id)
                ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            ");
        } catch (\Throwable $e) { error_log('[Examenes] migrar respuestas: ' . $e->getMessage()); }

        $this->sembrarGruaTorre();
    }

    // ══════════════════════════════════════════════════════════
    //  BANCO INICIAL
    // ══════════════════════════════════════════════════════════

    /**
     * Deja cargado el examen de operador de grúa torre.
     *
     * Se siembra una sola vez y sólo si ese examen no existe: a partir de ahí
     * lo edita quien lo administre, y sembrar en cada arranque pisaría sus
     * cambios.
     *
     * El contenido se redactó sobre el marco que AVBA ya cita en sus propios
     * documentos —NOM-004-STPS-1999, NOM-006-STPS-2014, NOM-009-STPS-2011 y
     * ASME B30.3— y ESTÁ PENDIENTE DE REVISIÓN TÉCNICA. Quien lo apruebe se
     * hace responsable de su contenido: aquí sólo se dejó capturado.
     */
    private function sembrarGruaTorre(): void {
        try {
            $ya = $this->pdo->prepare("SELECT id FROM examenes WHERE clave = ?");
            $ya->execute(['OP-GRUA-TORRE']);
            if ($ya->fetchColumn()) return;

            $this->pdo->prepare(
                "INSERT INTO examenes (clave, nombre, descripcion, num_preguntas,
                                       calificacion_minima, minutos, intentos_max, activo)
                 VALUES (?,?,?,?,?,?,?,1)"
            )->execute([
                'OP-GRUA-TORRE',
                'Evaluación teórica — Operador de grúa torre',
                'Examen de conocimientos para candidatos a operador de grúa torre. '
                . 'Evalúa tabla de cargas, dispositivos de seguridad, señales, inspección previa '
                . 'y condiciones que obligan a suspender la maniobra. No sustituye la evaluación '
                . 'práctica ni la certificación.',
                20, 80.00, 40, 1,
            ]);
            $examenId = (int)$this->pdo->lastInsertId();

            $insP = $this->pdo->prepare(
                "INSERT INTO examen_preguntas (examen_id, texto, referencia, orden) VALUES (?,?,?,?)"
            );
            $insO = $this->pdo->prepare(
                "INSERT INTO examen_opciones (pregunta_id, texto, correcta, orden) VALUES (?,?,?,?)"
            );

            foreach ($this->bancoGruaTorre() as $i => $p) {
                $insP->execute([$examenId, $p['texto'], $p['ref'] ?? null, ($i + 1) * 10]);
                $preguntaId = (int)$this->pdo->lastInsertId();
                foreach ($p['opciones'] as $j => [$texto, $correcta]) {
                    $insO->execute([$preguntaId, $texto, $correcta ? 1 : 0, ($j + 1) * 10]);
                }
            }
            error_log('[Examenes] sembrado el examen de grúa torre con ' . count($this->bancoGruaTorre()) . ' preguntas');
        } catch (\Throwable $e) {
            error_log('[Examenes] sembrarGruaTorre: ' . $e->getMessage());
        }
    }

    /** @return array<array{texto:string,ref:string,opciones:array<array{0:string,1:bool}>}> */
    private function bancoGruaTorre(): array {
        return [
            ['texto' => 'En una grúa torre, conforme el carro se desplaza hacia la punta de la pluma, la carga máxima que puede izarse:',
             'ref' => 'Tabla de cargas del fabricante · ASME B30.3',
             'opciones' => [
                ['Disminuye, porque aumenta el radio de trabajo', true],
                ['Aumenta, porque se acerca al contrapeso', false],
                ['Se mantiene igual en toda la pluma', false],
                ['Depende sólo de la potencia del malacate', false],
             ]],
            ['texto' => 'Antes de izar una carga, el dato que determina si la maniobra es posible es:',
             'ref' => 'Tabla de cargas del fabricante',
             'opciones' => [
                ['El peso real de la carga y el radio al que se va a izar, comparados contra la tabla de cargas', true],
                ['La experiencia del operador en maniobras parecidas', false],
                ['Que el cable no se vea tenso al levantarla', false],
                ['La capacidad máxima que indica la placa de la grúa', false],
             ]],
            ['texto' => 'Si se desconoce el peso de la carga que se va a izar, el operador debe:',
             'ref' => 'NOM-006-STPS-2014',
             'opciones' => [
                ['No realizar la maniobra hasta determinar el peso', true],
                ['Izarla lentamente y suspender si el cable vibra', false],
                ['Estimarlo a criterio y dejar un margen de seguridad', false],
                ['Consultarlo con el señalero y proceder', false],
             ]],
            ['texto' => 'Cuando la velocidad del viento supera el límite establecido por el fabricante, el operador debe:',
             'ref' => 'ASME B30.3 · Manual del fabricante',
             'opciones' => [
                ['Suspender las maniobras y poner la grúa fuera de servicio', true],
                ['Reducir la carga a la mitad y continuar', false],
                ['Continuar sólo con cargas cercanas a la torre', false],
                ['Girar la pluma contra el viento y seguir operando', false],
             ]],
            ['texto' => 'Al terminar la jornada, la pluma de una grúa torre debe quedar:',
             'ref' => 'ASME B30.3 · Procedimiento de fuera de servicio',
             'opciones' => [
                ['Libre para girar con el viento (en veleta), sin carga y con el gancho elevado', true],
                ['Frenada y bloqueada en la posición del último izaje', false],
                ['Orientada siempre hacia el norte y con el freno de giro puesto', false],
                ['Con el carro en la punta y el gancho apoyado en el piso', false],
             ]],
            ['texto' => 'Durante una maniobra dirigida por señales manuales, el operador debe obedecer:',
             'ref' => 'NOM-004-STPS-1999 · Código de señales',
             'opciones' => [
                ['Únicamente al señalero designado, salvo la señal de alto, que puede darla cualquiera', true],
                ['A cualquier persona que esté en el área de maniobra', false],
                ['Únicamente al supervisor de obra', false],
                ['Al señalero designado, sin excepción alguna', false],
             ]],
            ['texto' => 'La función del limitador de momento (o limitador de carga) es:',
             'ref' => 'NOM-004-STPS-1999 · Dispositivos de seguridad',
             'opciones' => [
                ['Impedir que se exceda el momento de carga máximo permitido por el fabricante', true],
                ['Medir la velocidad del viento en la punta de la pluma', false],
                ['Frenar el giro cuando la pluma alcanza su límite', false],
                ['Indicar al operador cuánto cable queda en el tambor', false],
             ]],
            ['texto' => 'Si un dispositivo de seguridad de la grúa está fallando, lo correcto es:',
             'ref' => 'NOM-004-STPS-1999',
             'opciones' => [
                ['Sacar la grúa de servicio, reportarlo y no operar hasta que se repare', true],
                ['Puentearlo temporalmente mientras se termina la maniobra en curso', false],
                ['Operar con cargas menores hasta que llegue el técnico', false],
                ['Anotarlo en la bitácora y continuar la jornada', false],
             ]],
            ['texto' => 'El interruptor de fin de carrera de elevación sirve para:',
             'ref' => 'ASME B30.3',
             'opciones' => [
                ['Evitar que el gancho suba más allá de su límite y choque con la pluma', true],
                ['Detener el giro cuando hay otra grúa cerca', false],
                ['Limitar el recorrido del carro sobre la pluma', false],
                ['Cortar la energía cuando se abre la puerta de la cabina', false],
             ]],
            ['texto' => 'Un gancho debe retirarse de servicio cuando:',
             'ref' => 'NOM-006-STPS-2014 · ASME B30.10',
             'opciones' => [
                ['Presenta fisuras, deformación, apertura de garganta fuera de tolerancia o el seguro no funciona', true],
                ['Tiene rayones superficiales por el uso normal', false],
                ['Ha izado más de cien cargas en el mes', false],
                ['Su pintura está desgastada', false],
             ]],
            ['texto' => 'Respecto al seguro (pestillo) del gancho:',
             'ref' => 'NOM-006-STPS-2014',
             'opciones' => [
                ['Debe estar presente y funcionando; sin él no debe usarse el gancho', true],
                ['Puede retirarse cuando la carga es de poco peso', false],
                ['Sólo es obligatorio en izajes sobre vía pública', false],
                ['Es opcional si la eslinga tiene grillete', false],
             ]],
            ['texto' => 'Un cable de acero debe retirarse de servicio cuando presenta:',
             'ref' => 'ISO 4309 · ASME B30.3',
             'opciones' => [
                ['Hilos rotos por encima del criterio del fabricante, reducción de diámetro, aplastamiento o corrosión severa', true],
                ['Restos de grasa en su superficie', false],
                ['Marcas de uso en la zona que pasa por la polea', false],
                ['Más de seis meses de instalado, sin importar su estado', false],
             ]],
            ['texto' => 'Está prohibido que la carga pase por encima de:',
             'ref' => 'NOM-006-STPS-2014',
             'opciones' => [
                ['Personas', true],
                ['Material apilado', false],
                ['Equipo estacionado', false],
                ['La caseta de herramienta', false],
             ]],
            ['texto' => 'Izar una carga arrastrándola o jalándola en diagonal (carga lateral) es:',
             'ref' => 'ASME B30.3',
             'opciones' => [
                ['Una práctica prohibida: el gancho debe quedar a plomo sobre la carga', true],
                ['Aceptable si la carga no supera el 50% de la capacidad', false],
                ['Aceptable cuando lo autoriza el señalero', false],
                ['Aceptable si se hace a velocidad mínima', false],
             ]],
            ['texto' => 'Antes de iniciar el izaje, el gancho debe quedar:',
             'ref' => 'NOM-006-STPS-2014 · Fundamentos de eslingado',
             'opciones' => [
                ['Directamente sobre el centro de gravedad de la carga', true],
                ['Sobre el extremo más pesado de la carga', false],
                ['En cualquier punto, si las eslingas son de igual longitud', false],
                ['Desplazado hacia el lado del operador para tener visibilidad', false],
             ]],
            ['texto' => 'Al reducirse el ángulo entre los ramales de una eslinga y la horizontal, la tensión en cada ramal:',
             'ref' => 'Fundamentos de eslingado',
             'opciones' => [
                ['Aumenta', true],
                ['Disminuye', false],
                ['No cambia, porque el peso es el mismo', false],
                ['Se reparte por igual sin importar el ángulo', false],
             ]],
            ['texto' => 'Una vez que la carga se separa unos centímetros del piso, lo correcto es:',
             'ref' => 'NOM-006-STPS-2014',
             'opciones' => [
                ['Detenerse y verificar el equilibrio, el eslingado y la retención del freno antes de continuar', true],
                ['Elevarla de inmediato a la altura de traslado para liberar el área', false],
                ['Girar la pluma mientras se sigue elevando, para ganar tiempo', false],
                ['Soltar el freno y dejar que la carga se estabilice sola', false],
             ]],
            ['texto' => 'Si se pierde la comunicación con el señalero durante una maniobra, el operador debe:',
             'ref' => 'NOM-004-STPS-1999',
             'opciones' => [
                ['Detener la maniobra hasta restablecer la comunicación', true],
                ['Completar el movimiento en curso y luego detenerse', false],
                ['Continuar guiándose por lo que alcance a ver desde la cabina', false],
                ['Bajar la carga al piso de inmediato, en el punto en que esté', false],
             ]],
            ['texto' => 'Respecto al área bajo la carga y la trayectoria del izaje:',
             'ref' => 'NOM-006-STPS-2014',
             'opciones' => [
                ['Debe delimitarse y mantenerse libre de personal', true],
                ['Basta con advertir verbalmente a quienes estén cerca', false],
                ['Sólo requiere delimitarse en cargas de más de una tonelada', false],
                ['Puede ocuparse mientras la carga esté por encima de dos metros', false],
             ]],
            ['texto' => 'El operador NO debe abandonar los controles de la grúa cuando:',
             'ref' => 'ASME B30.3',
             'opciones' => [
                ['Hay una carga suspendida del gancho', true],
                ['La pluma está orientada hacia el edificio', false],
                ['El carro se encuentra a media pluma', false],
                ['Falta menos de una hora para terminar la jornada', false],
             ]],
            ['texto' => 'Al trabajar cerca de líneas eléctricas energizadas, lo correcto es:',
             'ref' => 'NOM-029-STPS-2011 · ASME B30.3',
             'opciones' => [
                ['Respetar la distancia mínima de seguridad o gestionar el libramiento o desenergización de la línea', true],
                ['Operar con precaución si la pluma no toca el cable', false],
                ['Aislar el gancho con material plástico y continuar', false],
                ['Trabajar sólo en días secos y sin viento', false],
             ]],
            ['texto' => 'La inspección previa al inicio de la jornada debe:',
             'ref' => 'ISO 9927-1 · NOM-004-STPS-1999',
             'opciones' => [
                ['Realizarla el operador y quedar registrada, incluyendo cables, gancho, frenos y dispositivos de seguridad', true],
                ['Realizarla únicamente el personal de mantenimiento, una vez al mes', false],
                ['Hacerse de forma visual y sin registro, para no retrasar la obra', false],
                ['Limitarse a verificar el nivel de combustible y la energía', false],
             ]],
            ['texto' => 'El montaje, desmontaje y telescopado de una grúa torre debe realizarlo:',
             'ref' => 'ASME B30.3',
             'opciones' => [
                ['Personal competente, conforme al procedimiento del fabricante y bajo supervisión', true],
                ['El operador de la grúa, por ser quien mejor la conoce', false],
                ['Cualquier cuadrilla de la obra con apoyo del operador', false],
                ['El personal de mantenimiento, sin necesidad de procedimiento escrito', false],
             ]],
            ['texto' => 'Cuando dos grúas torre comparten un área de trabajo con radios que se cruzan:',
             'ref' => 'ASME B30.3 · Plan de izaje',
             'opciones' => [
                ['Debe existir un procedimiento de interferencia con prioridades y comunicación entre operadores', true],
                ['Basta con que cada operador observe a la otra grúa', false],
                ['La grúa más alta siempre tiene el paso', false],
                ['Se opera por turnos alternados de una hora', false],
             ]],
            ['texto' => 'Si la visibilidad se pierde por niebla, lluvia intensa u oscuridad sin iluminación suficiente:',
             'ref' => 'NOM-004-STPS-1999',
             'opciones' => [
                ['Deben suspenderse las maniobras', true],
                ['Se continúa apoyándose únicamente en el radio', false],
                ['Se reduce la velocidad y se continúa con precaución', false],
                ['Se continúa si el señalero mantiene contacto visual con la carga', false],
             ]],
            ['texto' => 'La bitácora de la grúa debe contener:',
             'ref' => 'ISO 9927-1',
             'opciones' => [
                ['El registro de inspecciones, mantenimientos, fallas y reparaciones', true],
                ['Únicamente las horas trabajadas por el operador', false],
                ['Sólo los incidentes con daño a persona o equipo', false],
                ['El listado de cargas izadas durante el mes', false],
             ]],
            ['texto' => 'Un operador que se encuentra fatigado o bajo el efecto de un medicamento que produce somnolencia:',
             'ref' => 'NOM-004-STPS-1999',
             'opciones' => [
                ['No debe operar y debe reportar su condición', true],
                ['Puede operar si se limita a maniobras sencillas', false],
                ['Puede operar acompañado de otro operador en cabina', false],
                ['Puede operar durante la primera mitad de la jornada', false],
             ]],
            ['texto' => 'El contrapeso de una grúa torre:',
             'ref' => 'Manual del fabricante · ASME B30.3',
             'opciones' => [
                ['Debe corresponder exactamente a la configuración indicada por el fabricante', true],
                ['Puede aumentarse para izar cargas mayores a las de la tabla', false],
                ['Puede reducirse cuando se trabaja con radios cortos', false],
                ['Se ajusta en obra según el peso de la carga del día', false],
             ]],
            ['texto' => 'Respecto al arriostramiento y la cimentación de la grúa torre:',
             'ref' => 'Manual del fabricante · Proyecto estructural',
             'opciones' => [
                ['Deben cumplir el proyecto del fabricante y estar verificados antes de operar', true],
                ['Se definen en obra según el espacio disponible', false],
                ['Sólo son necesarios en grúas de más de 40 metros', false],
                ['Los revisa el operador durante la inspección diaria', false],
             ]],
            ['texto' => 'Ante una falla que se presenta durante la operación, el operador debe:',
             'ref' => 'NOM-004-STPS-1999',
             'opciones' => [
                ['Detener la maniobra en condiciones seguras, sacar la grúa de servicio y reportar', true],
                ['Intentar repararla de inmediato para no detener la obra', false],
                ['Terminar la jornada y reportarla al día siguiente', false],
                ['Continuar mientras la falla no afecte el izaje en curso', false],
             ]],
        ];
    }

    // ══════════════════════════════════════════════════════════
    //  LADO PÚBLICO — EL CANDIDATO
    // ══════════════════════════════════════════════════════════

    /**
     * Los exámenes que puede presentar quien entró con una sesión de acceso.
     *
     * Sólo se ofrecen los que, si el candidato aprueba, tienen a qué curso
     * mandarlo: el del propio examen o, si el examen no trae curso, el único
     * curso de la sesión. Antes se ofrecían todos, y quien aprobaba uno sin
     * curso veía «AVBA revisará tu caso» mientras su alta en Calidad tronaba
     * (curso_id es obligatorio) y nadie se enteraba.
     *
     * La sesión se toma del token de la petición cuando el router no la pasa;
     * el router ya validó ese token antes de llamar aquí.
     */
    public function disponibles(?int $sesionId = null): array {
        if ($sesionId === null) $sesionId = $this->sesionDelToken();
        try {
            $rows = $this->pdo->query(
                "SELECT id, clave, nombre, descripcion, num_preguntas,
                        calificacion_minima, minutos, intentos_max, curso_id
                   FROM examenes WHERE activo = 1 ORDER BY nombre"
            )->fetchAll(PDO::FETCH_ASSOC) ?: [];
        } catch (\Throwable $e) {
            error_log('[Examenes] disponibles: ' . $e->getMessage());
            return ['status' => 'error', 'message' => 'No se pudieron leer los exámenes.'];
        }
        $out = [];
        foreach ($rows as $r) {
            if (!$this->cursoParaExamen((int)($r['curso_id'] ?? 0), $sesionId)) continue;
            unset($r['curso_id']);
            $out[] = $r;
        }
        return ['status' => 'success', 'examenes' => $out];
    }

    /**
     * Abre un intento y entrega las preguntas.
     *
     * Los datos del candidato se piden aquí, con las mismas reglas que el
     * registro de participantes independientes: el nombre es obligatorio y la
     * CURP, si viene, se valida con su dígito verificador. Quien presenta un
     * examen tiene que quedar identificado; una calificación sin nombre no
     * sirve para nada.
     */
    public function iniciar(array $p, ?int $sesionId, string $ip = ''): array {
        $examenId = (int)($p['examen_id'] ?? 0);
        $nombre   = trim((string)($p['nombre_completo'] ?? ''));
        $curp     = strtoupper(trim((string)($p['curp'] ?? '')));
        $puesto   = trim((string)($p['puesto'] ?? ''));
        $empresa  = trim((string)($p['empresa_nombre'] ?? ''));
        $correo   = mb_strtolower(trim((string)($p['correo'] ?? '')));
        $telefono = trim((string)($p['telefono'] ?? ''));

        if ($nombre === '')  return ['status' => 'error', 'message' => 'El nombre completo es obligatorio.'];
        if ($examenId <= 0)  return ['status' => 'error', 'message' => 'Selecciona el examen a presentar.'];

        if ($curp !== '') {
            $chk = validarCURPCompleta($curp);
            if (!$chk['valida']) return ['status' => 'error', 'message' => $chk['error']];
        }
        // La regla estricta de Calidad::normalizarCorreos (y de
        // Personal::guardarParticipante): si aprueba, este correo pasa tal
        // cual al registro del participante, de donde salen sus documentos.
        // FILTER_VALIDATE_EMAIL solo deja pasar comillas, apóstrofos y llaves.
        if ($correo !== '' && (!filter_var($correo, FILTER_VALIDATE_EMAIL)
                || !preg_match('/^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$/', $correo))) {
            return ['status' => 'error', 'message' => 'El correo no tiene un formato válido.'];
        }

        $ex = $this->examen($examenId);
        if (!$ex) return ['status' => 'error', 'message' => 'Examen no encontrado o inactivo.'];

        // Si al aprobar no hay a qué curso mandarlo, no se le deja empezar: es
        // preferible decirlo ahora que dejarlo creer que AVBA lo va a revisar.
        if (!$this->cursoParaExamen((int)($ex['curso_id'] ?? 0), $sesionId)) {
            return ['status' => 'error',
                'message' => 'Esta evaluación no está ligada a un curso de tu sesión. Comunícate con AVBA.'];
        }

        $this->asegurarColumnasIntento();

        /*
         * Un intento abierto por persona, y el tope de intentos del examen.
         *
         * Antes sólo se contaban los TERMINADOS y por nombre exacto: se podían
         * abrir varios a la vez (y ver así todo el banco), y bastaba un espacio
         * de más en el nombre para volver a presentar. Ahora:
         *  · se reconoce a la persona por CURP en cualquier sesión (identifica
         *    sin ambigüedad) y por nombre normalizado dentro de la MISMA sesión
         *    (un homónimo de otro grupo no queda bloqueado);
         *  · si ya tiene un intento abierto y vigente, se le devuelve ése, con
         *    las mismas preguntas y el reloj corriendo desde que lo abrió: así
         *    puede seguir desde otro dispositivo, pero no estrenar preguntas;
         *  · los abiertos que ya vencieron se cierran como EXPIRADO y cuentan
         *    como intento usado, igual que los terminados;
         *  · un intento que se empezó CON CURP sólo se reanuda con esa misma
         *    CURP. Con sólo el nombre, un compañero de la sesión (o un homónimo)
         *    entraba al examen abierto de otro, podía entregarlo y el dueño
         *    quedaba bloqueado. Uno que se empezó sin CURP se reanuda con el
         *    nombre: no hay otro dato con qué distinguirlo.
         */
        $limite = (int)$ex['intentos_max'];
        $usados = 0;
        $usadosConCurp = 0;                     // de los usados, los que traen CURP
        $abierto = null;
        $abiertoPideCurp = false;
        foreach ($this->intentosDePersona($examenId, $sesionId, $curp, $nombre) as $prev) {
            $curpPrev = strtoupper(trim((string)($prev['curp'] ?? '')));
            if ($prev['estado'] === 'EN_CURSO') {
                if ($this->vencido($ex, $this->transcurrido($prev))) {
                    $this->expirar((int)$prev['id']);
                    $usados++;
                    if ($curpPrev !== '') $usadosConCurp++;
                } elseif ($abierto === null && $this->idsServidos($prev)) {
                    // vienen del más reciente al más viejo
                    if ($curpPrev !== '' && $curpPrev !== $curp) $abiertoPideCurp = true;
                    else $abierto = $prev;
                }
                continue;
            }
            $usados++;                          // TERMINADO o EXPIRADO
            if ($curpPrev !== '') $usadosConCurp++;
        }

        if ($abierto) {
            $preguntas = $this->preguntasPorIds($this->idsServidos($abierto));
            if ($preguntas) {
                $restan = (int)$ex['minutos'] > 0
                    ? (int)$ex['minutos'] * 60 - $this->transcurrido($abierto) : null;
                return [
                    'status'     => 'success',
                    'token'      => $abierto['token'],
                    'reanudado'  => true,
                    'segundos_restantes' => $restan === null ? null : max(0, $restan),
                    'examen'     => [
                        'nombre'  => $ex['nombre'],
                        'minutos' => (int)$ex['minutos'],
                        'minima'  => (float)$ex['calificacion_minima'],
                        'total'   => count($preguntas),
                    ],
                    'preguntas'  => $preguntas,
                ];
            }
        }

        // Hay una abierta con ese nombre que se empezó con CURP y aquí no la
        // trae: se pide en vez de entregarla (ni de abrir otra a ese nombre).
        if (!$abierto && $abiertoPideCurp) {
            return ['status' => 'error',
                'message' => 'Ya hay una evaluación abierta con ese nombre en esta sesión. Si es tuya, '
                           . 'escribe la CURP que capturaste al empezarla para continuarla; si no, escribe '
                           . 'tu propia CURP o avisa al instructor.'];
        }

        if ($limite > 0 && $usados >= $limite) {
            // Sin CURP se reconoce a la persona por el nombre. Si lo que la
            // bloquea son intentos de alguien que dio su CURP, puede ser otra
            // persona con el mismo nombre: con su CURP se distinguen.
            if ($curp === '' && $usados - $usadosConCurp < $limite) {
                return ['status' => 'error',
                    'message' => 'Ya hay una evaluación presentada con ese nombre en esta sesión. Si no fuiste tú, '
                               . 'escribe tu CURP para distinguirte; si fuiste tú y necesitas otro intento, solicítalo a AVBA.'];
            }
            return ['status' => 'error',
                'message' => 'Ya presentaste este examen. Si necesitas otro intento, solicítalo a AVBA.'];
        }

        $preguntas = $this->preguntasParaIntento($examenId, (int)$ex['num_preguntas']);
        if (!$preguntas) {
            return ['status' => 'error', 'message' => 'Este examen todavía no tiene preguntas cargadas.'];
        }
        // Las preguntas que se le sirvieron, en el orden en que se le mostraron.
        // Al entregar sólo cuentan éstas (ver enviar).
        $ids = array_map(fn($q) => (int)$q['id'], $preguntas);

        $token = bin2hex(random_bytes(16));
        try {
            $cols = "examen_id, sesion_acceso_id, token, nombre_completo, curp, puesto,
                     empresa_nombre, correo, telefono, estado, total_preguntas, ip";
            $vals = "?,?,?,?,?,?,?,?,?, 'EN_CURSO', ?, ?";
            $params = [
                $examenId, $sesionId ?: null, $token, mb_substr($nombre, 0, 300),
                $curp ?: null, mb_substr($puesto, 0, 200) ?: null, mb_substr($empresa, 0, 300) ?: null,
                mb_substr($correo, 0, 200) ?: null, mb_substr($telefono, 0, 40) ?: null,
                count($preguntas), mb_substr($ip, 0, 45) ?: null,
            ];
            if ($this->colsIntento['preguntas_ids']) {
                $cols .= ", preguntas_ids";
                $vals .= ", ?";
                $params[] = json_encode($ids);
            }
            $this->pdo->prepare("INSERT INTO examen_intentos ($cols) VALUES ($vals)")->execute($params);
        } catch (\Throwable $e) {
            error_log('[Examenes] iniciar: ' . $e->getMessage());
            return ['status' => 'error', 'message' => 'No se pudo abrir el examen. Intenta de nuevo.'];
        }

        return [
            'status'    => 'success',
            'token'     => $token,
            'segundos_restantes' => (int)$ex['minutos'] > 0 ? (int)$ex['minutos'] * 60 : null,
            'examen'    => [
                'nombre'  => $ex['nombre'],
                'minutos' => (int)$ex['minutos'],
                'minima'  => (float)$ex['calificacion_minima'],
                'total'   => count($preguntas),
            ],
            'preguntas' => $preguntas,
        ];
    }

    /**
     * Elige las preguntas del intento y las baraja.
     *
     * Las opciones también se barajan: con un orden fijo, quien ya presentó el
     * examen puede pasarle a otro la secuencia de letras y acabamos midiendo
     * memoria en vez de conocimiento.
     *
     * Nunca se incluye cuál es la correcta. Ese dato no sale del servidor.
     */
    private function preguntasParaIntento(int $examenId, int $cuantas): array {
        try {
            $st = $this->pdo->prepare(
                "SELECT id, texto FROM examen_preguntas
                  WHERE examen_id = ? AND activa = 1 ORDER BY orden, id"
            );
            $st->execute([$examenId]);
            $todas = $st->fetchAll(PDO::FETCH_ASSOC) ?: [];
        } catch (\Throwable $e) { return []; }
        if (!$todas) return [];

        shuffle($todas);
        if ($cuantas > 0 && count($todas) > $cuantas) $todas = array_slice($todas, 0, $cuantas);

        $out = [];
        foreach ($todas as $q) {
            try {
                $so = $this->pdo->prepare(
                    "SELECT id, texto FROM examen_opciones WHERE pregunta_id = ? ORDER BY orden, id"
                );
                $so->execute([(int)$q['id']]);
                $ops = $so->fetchAll(PDO::FETCH_ASSOC) ?: [];
            } catch (\Throwable $e) { continue; }
            if (count($ops) < 2) continue;
            shuffle($ops);
            $out[] = [
                'id'       => (int)$q['id'],
                'texto'    => $q['texto'],
                'opciones' => array_map(fn($o) => ['id' => (int)$o['id'], 'texto' => $o['texto']], $ops),
            ];
        }
        return $out;
    }

    /**
     * Las preguntas de un intento ya abierto, en el mismo orden en que se le
     * sirvieron (las opciones se vuelven a barajar: no importa, la respuesta
     * se guarda por id). Sirve para reanudar desde otro dispositivo sin
     * estrenar preguntas. Una pregunta que se desactivó después sigue saliendo:
     * forma parte del intento y cuenta en el total.
     */
    private function preguntasPorIds(array $ids): array {
        $out = [];
        foreach ($ids as $id) {
            try {
                $sq = $this->pdo->prepare("SELECT id, texto FROM examen_preguntas WHERE id = ?");
                $sq->execute([(int)$id]);
                $q = $sq->fetch(PDO::FETCH_ASSOC);
                if (!$q) continue;
                $so = $this->pdo->prepare(
                    "SELECT id, texto FROM examen_opciones WHERE pregunta_id = ? ORDER BY orden, id"
                );
                $so->execute([(int)$id]);
                $ops = $so->fetchAll(PDO::FETCH_ASSOC) ?: [];
            } catch (\Throwable $e) { continue; }
            if (count($ops) < 2) continue;
            shuffle($ops);
            $out[] = [
                'id'       => (int)$q['id'],
                'texto'    => $q['texto'],
                'opciones' => array_map(fn($o) => ['id' => (int)$o['id'], 'texto' => $o['texto']], $ops),
            ];
        }
        return $out;
    }

    /**
     * Recibe las respuestas, califica y cierra el intento.
     *
     * La calificación se calcula aquí comparando contra la base. Lo que manda
     * el navegador son ids de opción y nada más; si llegara la calificación
     * hecha, cualquiera se pondría un 100.
     *
     * Tampoco se confía en CUÁNTAS respuestas llegan: antes se sumaba un
     * acierto por cada elemento del arreglo, y mandar la misma pregunta veinte
     * veces (o todas las opciones de cada pregunta) daba 100, o hasta 150. Ahora
     * cuenta una respuesta por pregunta —la última— y sólo de las preguntas que
     * se le sirvieron a ESTE intento; los aciertos se leen de la base después
     * de guardar y la calificación nunca pasa de 100.
     */
    public function enviar(array $p): array {
        $token = trim((string)($p['token'] ?? ''));
        if ($token === '') return ['status' => 'error', 'message' => 'Falta el identificador del examen.'];

        // Antes de abrir la transacción: un ALTER TABLE la cerraría en seco.
        $this->asegurarColumnasIntento();

        $respuestas = $p['respuestas'] ?? [];
        if (!is_array($respuestas)) $respuestas = [];

        try {
            $this->pdo->beginTransaction();

            // FOR UPDATE: dos entregas simultáneas del mismo intento (doble
            // toque, dos pestañas) ya no se califican las dos; la segunda
            // espera a la primera y la encuentra TERMINADA.
            $st = $this->pdo->prepare("SELECT * FROM examen_intentos WHERE token = ? FOR UPDATE");
            $st->execute([$token]);
            $intento = $st->fetch(PDO::FETCH_ASSOC);
            if (!$intento) {
                $this->pdo->rollBack();
                return ['status' => 'error', 'message' => 'Examen no encontrado.'];
            }
            if ($intento['estado'] === 'EXPIRADO') {
                $this->pdo->rollBack();
                return ['status' => 'error', 'vencido' => true,
                    'message' => 'El plazo para entregar esta evaluación venció. Si necesitas presentarla de nuevo, solicítalo a AVBA.'];
            }
            if ($intento['estado'] !== 'EN_CURSO') {
                $this->pdo->rollBack();
                return ['status' => 'error', 'message' => 'Este examen ya fue entregado.'];
            }

            $ex = $this->examen((int)$intento['examen_id']);
            if (!$ex) {
                $this->pdo->rollBack();
                return ['status' => 'error', 'message' => 'Examen no encontrado.'];
            }

            /*
             * Fuera de tiempo: se entrega igual, con lo que haya contestado.
             * Anular el intento castigaría a quien se quedó sin internet un
             * minuto. Pero ya no pasa en silencio: queda marcado, con los
             * segundos que tardó, para que Calidad lo vea y decida. Y hay un
             * plazo final (el tiempo del examen más un día): pasado ése, el
             * intento vence y ya no se califica.
             */
            $transcurrido  = $this->transcurrido($intento);
            if ($this->vencido($ex, $transcurrido)) {
                $this->pdo->prepare(
                    "UPDATE examen_intentos SET estado = 'EXPIRADO' WHERE id = ? AND estado = 'EN_CURSO'"
                )->execute([(int)$intento['id']]);
                $this->pdo->commit();
                return ['status' => 'error', 'vencido' => true,
                    'message' => 'El plazo para entregar esta evaluación venció. Si necesitas presentarla de nuevo, solicítalo a AVBA.'];
            }
            $fueraDeTiempo = (int)$ex['minutos'] > 0
                && $transcurrido > (int)$ex['minutos'] * 60 + self::GRACIA_SEG;

            $intentoId = (int)$intento['id'];
            $total     = max(1, (int)$intento['total_preguntas']);
            $servidas  = $this->idsServidos($intento);       // null = intento abierto antes de este cambio
            $setServ   = $servidas ? array_flip($servidas) : null;

            // Una respuesta por pregunta: la última que llegue.
            $elegidas = [];
            foreach ($respuestas as $r) {
                if (!is_array($r)) continue;
                $preguntaId = (int)($r['pregunta_id'] ?? 0);
                $opcionId   = (int)($r['opcion_id'] ?? 0);
                if ($preguntaId <= 0) continue;
                if ($setServ !== null && !isset($setServ[$preguntaId])) continue;
                $elegidas[$preguntaId] = $opcionId;
            }

            $ins = $this->pdo->prepare(
                "INSERT INTO examen_respuestas (intento_id, pregunta_id, opcion_id, correcta)
                 VALUES (?,?,?,?)
                 ON DUPLICATE KEY UPDATE opcion_id = VALUES(opcion_id), correcta = VALUES(correcta)"
            );
            $chk = $this->pdo->prepare(
                "SELECT o.correcta FROM examen_opciones o
                   JOIN examen_preguntas q ON q.id = o.pregunta_id
                  WHERE o.id = ? AND o.pregunta_id = ? AND q.examen_id = ?"
            );
            $chkPreg = $this->pdo->prepare("SELECT 1 FROM examen_preguntas WHERE id = ? AND examen_id = ?");

            $guardadas = 0;
            foreach ($elegidas as $preguntaId => $opcionId) {
                // Un intento viejo no sabe qué preguntas se le sirvieron: al
                // menos la pregunta tiene que ser de este examen, y no se
                // aceptan más respuestas que preguntas tiene el intento.
                if ($setServ === null) {
                    if ($guardadas >= $total) break;
                    $chkPreg->execute([$preguntaId, (int)$intento['examen_id']]);
                    if (!$chkPreg->fetchColumn()) continue;
                }
                $correcta = 0;
                if ($opcionId > 0) {
                    // La opción tiene que pertenecer a la pregunta y la pregunta
                    // al examen: sin esta comprobación se podría mandar el id de
                    // una opción correcta de otra pregunta.
                    $chk->execute([$opcionId, $preguntaId, (int)$intento['examen_id']]);
                    $v = $chk->fetchColumn();
                    if ($v === false) continue;
                    $correcta = (int)$v === 1 ? 1 : 0;
                }
                $ins->execute([$intentoId, $preguntaId, $opcionId ?: null, $correcta]);
                $guardadas++;
            }

            // Los aciertos se cuentan en la base, una fila por pregunta.
            $sql = "SELECT COALESCE(SUM(correcta), 0) FROM examen_respuestas WHERE intento_id = ?";
            $par = [$intentoId];
            if ($servidas) {
                $sql .= " AND pregunta_id IN (" . implode(',', array_fill(0, count($servidas), '?')) . ")";
                array_push($par, ...$servidas);
            }
            $sa = $this->pdo->prepare($sql);
            $sa->execute($par);
            $aciertos = min((int)$sa->fetchColumn(), $total);

            $calif    = min(100.0, round($aciertos * 100 / $total, 2));
            $aprobado = $calif >= (float)$ex['calificacion_minima'] ? 1 : 0;

            $set = "estado = 'TERMINADO', aciertos = ?, calificacion = ?, aprobado = ?, terminado_at = NOW()";
            $par = [$aciertos, $calif, $aprobado];
            if ($this->colsIntento['fuera_tiempo']) { $set .= ", fuera_tiempo = ?"; $par[] = $fueraDeTiempo ? 1 : 0; }
            if ($this->colsIntento['segundos'])     { $set .= ", segundos = ?";     $par[] = $transcurrido; }
            $par[] = $intentoId;
            $this->pdo->prepare("UPDATE examen_intentos SET $set WHERE id = ? AND estado = 'EN_CURSO'")
                      ->execute($par);

            $this->pdo->commit();
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) $this->pdo->rollBack();
            error_log('[Examenes] calificar: ' . $e->getMessage());
            return ['status' => 'error', 'message' => 'No se pudo calificar el examen.'];
        }

        // Quien aprueba entra a la cola de Calidad como candidato. No queda
        // certificado: queda en la fila para que Calidad decida.
        $enCola = false;
        if ($aprobado) $enCola = $this->pasarACalidad($intentoId);

        return [
            'status'        => 'success',
            'aciertos'      => $aciertos,
            'total'         => (int)$intento['total_preguntas'],
            'calificacion'  => $calif,
            'minima'        => (float)$ex['calificacion_minima'],
            'aprobado'      => (bool)$aprobado,
            'fuera_tiempo'  => $fueraDeTiempo,
            'en_cola'       => $enCola,
        ];
    }

    /**
     * Da de alta al candidato aprobado en la cola de Calidad.
     *
     * Se inserta con estatus PENDIENTE. Si algo falla aquí no se pierde el
     * examen: la calificación ya quedó guardada, el motivo va al log, y
     * resultados() lo vuelve a intentar cada vez que AVBA abre la pantalla de
     * resultados (examenes.html lo marca como «no llegó a Calidad»).
     *
     * Lo que cambió, y por qué:
     *  · curso_id: el del examen y, si el examen no trae, el único curso de la
     *    sesión. El examen sembrado no trae curso y la columna es obligatoria:
     *    el alta tronaba SIEMPRE y el candidato nunca aparecía en Calidad.
     *  · fecha_curso: la de la sesión (la que sale en la DC-3); hoy sólo si la
     *    sesión no la tiene.
     *  · empresa: la que escribió el candidato se usa para el folio sólo si ya
     *    existe en el catálogo. generarControl() da de alta la que no existe, y
     *    un texto libre de una página pública no debe crear clientes. Si no
     *    existe, folio sin empresa y el texto se conserva en empresa_nombre.
     *  · usuario_registro: el instructor de la sesión, que es quien firma la
     *    DC-3 (antes quedaba 'EXAMEN' y la constancia salía con otro instructor
     *    y otro agente). El origen se guarda aparte, en origen_registro.
     *  · todo en una transacción, con el intento bloqueado: o queda el alta
     *    completa y ligada al intento, o no queda nada.
     */
    private function pasarACalidad(int $intentoId): bool {
        $this->asegurarOrigenRegistro();
        $leer = function (bool $bloquear) use ($intentoId) {
            $st = $this->pdo->prepare(
                "SELECT i.*, e.curso_id AS examen_curso_id, e.calificacion_minima
                   FROM examen_intentos i JOIN examenes e ON e.id = i.examen_id
                  WHERE i.id = ?" . ($bloquear ? " FOR UPDATE" : "")
            );
            $st->execute([$intentoId]);
            return $st->fetch(PDO::FETCH_ASSOC) ?: null;
        };
        $pendiente = fn(?array $d) => $d && empty($d['participante_id'])
            && $d['estado'] === 'TERMINADO' && (int)$d['aprobado'] === 1;

        try {
            // Primero se prepara todo lo que NO puede ir dentro de la
            // transacción. El folio, sobre todo: consecutivoControl() aparta el
            // número en una tabla que crea con CREATE TABLE IF NOT EXISTS, y en
            // MySQL esa sentencia confirma (commit) cualquier transacción
            // abierta; el alta quedaba a medias y el commit final tronaba.
            $d = $leer(false);
            if (!$pendiente($d)) return !empty($d['participante_id']);

            $sesionId = !empty($d['sesion_acceso_id']) ? (int)$d['sesion_acceso_id'] : null;
            $cursoId  = $this->cursoParaExamen((int)($d['examen_curso_id'] ?? 0), $sesionId);
            if (!$cursoId) {
                error_log("[Examenes] pasarACalidad intento $intentoId: el examen no tiene curso y la sesión no tiene un solo curso");
                return false;
            }
            $sesion  = $this->datosSesion($sesionId);
            $nombre  = mb_substr(textoEstandar($d['nombre_completo']) ?: trim((string)$d['nombre_completo']), 0, 300);
            $empresa = trim((string)($d['empresa_nombre'] ?? ''));
            $cliente = $empresa !== '' ? $this->clienteExistente($empresa) : null;
            $empresaFila = $cliente ?? ($empresa !== '' ? mb_substr(textoEstandar($empresa) ?: $empresa, 0, 300) : null);
            $fecha   = $sesion['fecha_curso'] ?: date('Y-m-d');
            $curp    = strtoupper(trim((string)($d['curp'] ?? '')));
            /*
             * ¿La persona ya tiene registro en ese curso y fecha? En una sesión
             * en línea lo normal es que llene el formulario de registro (con
             * foto e identificación) Y presente la evaluación; o que Calidad ya
             * la haya capturado a mano. Antes cada camino daba de alta su fila:
             * dos folios, dos QR y dos DC-3 de la misma persona. Si ya existe,
             * el intento se liga a esa fila y no se aparta folio.
             */
            $buscar = fn() => $this->registroExistente($cursoId, $fecha, $curp, $nombre, (string)$empresaFila, $sesionId);
            $control = null;
            if (!$buscar()) {
                $control = $cliente !== null
                    ? generarControl($this->pdo, $cliente)        // existe: no crea nada
                    : controlSinCliente($this->pdo);
            }
            $conOrigen = columnaExiste($this->pdo, 'participantes_cursos', 'origen_registro');

            $this->pdo->beginTransaction();
            // Se vuelve a leer, ahora bloqueado: si otra petición ya lo dio de
            // alta mientras tanto, aquí se ve y no se duplica.
            $d = $leer(true);
            if (!$pendiente($d)) {
                $this->pdo->rollBack();
                return !empty($d['participante_id']);
            }

            /*
             * La calificación se vuelve a sacar de las respuestas guardadas
             * (una fila por pregunta). En una entrega nueva da lo mismo; en las
             * que se calificaron con el error de las respuestas repetidas
             * (100 o 150 con una sola fila) da la calificación real, se corrige
             * el intento y no se manda a Calidad a quien no aprobó.
             */
            $total    = max(1, (int)$d['total_preguntas']);
            $servidas = $this->idsServidos($d);
            $sql = "SELECT COALESCE(SUM(correcta), 0) FROM examen_respuestas WHERE intento_id = ?";
            $par = [$intentoId];
            if ($servidas) {
                $sql .= " AND pregunta_id IN (" . implode(',', array_fill(0, count($servidas), '?')) . ")";
                array_push($par, ...$servidas);
            }
            $sa = $this->pdo->prepare($sql);
            $sa->execute($par);
            $aciertos = min((int)$sa->fetchColumn(), $total);
            $calif    = min(100.0, round($aciertos * 100 / $total, 2));
            if ($aciertos !== (int)$d['aciertos'] || abs($calif - (float)$d['calificacion']) > 0.001) {
                $aprobado = $calif >= (float)$d['calificacion_minima'] ? 1 : 0;
                $this->pdo->prepare(
                    "UPDATE examen_intentos SET aciertos = ?, calificacion = ?, aprobado = ? WHERE id = ?"
                )->execute([$aciertos, $calif, $aprobado, $intentoId]);
                if (!$aprobado) {
                    $this->pdo->commit();
                    error_log("[Examenes] intento $intentoId recalificado: {$d['calificacion']} → $calif, no aprobado");
                    return false;
                }
            }

            // Otra vez, ya dentro de la transacción: pudo registrarse en el
            // formulario mientras tanto.
            $previo = $buscar();
            if ($previo) {
                $previoId = (int)$previo['id'];
                $this->pdo->prepare("UPDATE examen_intentos SET participante_id = ? WHERE id = ?")
                          ->execute([$previoId, $intentoId]);
                // Lo que el formulario no pide (correo, teléfono) o la persona
                // dejó vacío, se completa con lo del examen; sólo campos vacíos
                // y sólo mientras Calidad no lo haya aprobado.
                $this->pdo->prepare(
                    "UPDATE participantes_cursos
                        SET curp     = IF(curp IS NULL OR curp = '', COALESCE(?, curp), curp),
                            puesto   = IF(puesto IS NULL OR puesto = '', COALESCE(?, puesto), puesto),
                            correo   = IF(correo IS NULL OR correo = '', COALESCE(?, correo), correo),
                            telefono = IF(telefono IS NULL OR telefono = '', COALESCE(?, telefono), telefono)
                      WHERE id = ? AND (estatus IS NULL OR estatus IN ('', 'PENDIENTE', 'DEVUELTO'))"
                )->execute([
                    $curp ?: null, $d['puesto'] ? mb_substr($d['puesto'], 0, 200) : null, $d['correo'] ?: null,
                    $d['telefono'] ? mb_substr($d['telefono'], 0, 20) : null, $previoId,
                ]);
                if ($sesionId) {
                    try {
                        $this->pdo->prepare(
                            "INSERT IGNORE INTO sesion_acceso_participantes (sesion_acceso_id, participante_id)
                             VALUES (?,?)"
                        )->execute([$sesionId, $previoId]);
                    } catch (\Throwable $e) { /* la liga es informativa */ }
                }
                $this->pdo->commit();
                return true;
            }
            if ($control === null) {
                // Había registro al empezar y ya no (lo borraron en este
                // instante): sin folio apartado no se da de alta aquí; el
                // reintento de resultados() lo hará.
                $this->pdo->rollBack();
                return false;
            }

            $cols = "nombre_completo, curp, puesto, curso_id, fecha_curso, control,
                     empresa_nombre, correo, telefono, estatus, usuario_registro";
            $vals = "?,?,?,?,?,?,?,?,?, 'PENDIENTE', ?";
            $par  = [
                $nombre, $curp ?: null, $d['puesto'] ?: null,
                $cursoId, $fecha, $control,
                $empresaFila,
                $d['correo'] ?: null, $d['telefono'] ? mb_substr($d['telefono'], 0, 20) : null,
                $sesion['instructor'] ?: 'EXAMEN',
            ];
            if ($conOrigen) {
                $cols .= ", origen_registro";
                $vals .= ", 'EXAMEN'";
            }
            $this->pdo->prepare("INSERT INTO participantes_cursos ($cols) VALUES ($vals)")->execute($par);
            $participanteId = (int)$this->pdo->lastInsertId();

            $this->pdo->prepare("UPDATE examen_intentos SET participante_id = ? WHERE id = ?")
                      ->execute([$participanteId, $intentoId]);

            if ($sesionId) {
                try {
                    $this->pdo->prepare(
                        "INSERT IGNORE INTO sesion_acceso_participantes (sesion_acceso_id, participante_id)
                         VALUES (?,?)"
                    )->execute([$sesionId, $participanteId]);
                } catch (\Throwable $e) { /* la liga es informativa */ }
            }
            $this->pdo->commit();
            return true;
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) $this->pdo->rollBack();
            error_log('[Examenes] pasarACalidad: ' . $e->getMessage());
            return false;
        }
    }

    // ══════════════════════════════════════════════════════════
    //  LADO DE AVBA — LOS RESULTADOS
    // ══════════════════════════════════════════════════════════

    /**
     * Los intentos presentados, con filtros.
     *
     * Antes de listar se reintenta el alta en Calidad de los aprobados que no
     * llegaron (por ejemplo, los que aprobaron cuando el alta tronaba por el
     * curso). Es idempotente: pasarACalidad bloquea el intento y no hace nada
     * si ya tiene participante. Lo que siga sin llegar sale marcado en la
     * pantalla (alta_pendiente) para que alguien lo atienda.
     *
     * El reintento va sólo en la consulta sin filtros (la que hace la pantalla
     * al abrirse y con «Reintentar»): examenes.html consulta otra vez con cada
     * búsqueda y cada filtro, y reintentar ahí dejaba en el log el mismo error
     * en cada consulta. Y sólo se reintentan los que tienen a qué curso ir:
     * los que no (examen sin curso y sesión sin un solo curso) fallarían
     * siempre y ocupaban los lugares de los más viejos que sí pueden pasar.
     */
    public function resultados(array $f = []): array {
        $this->asegurarColumnasIntento();
        $this->asegurarOrigenRegistro();
        $sinFiltros = trim((string)($f['q'] ?? '')) === ''
                   && trim((string)($f['resultado'] ?? '')) === ''
                   && (int)($f['examen_id'] ?? 0) <= 0;
        if ($sinFiltros) {
            /*
             * Pausa entre reintentos: uno que falla aquí (pasarACalidad no
             * pudo) no se vuelve a intentar hasta pasada una hora. Antes cada
             * consulta sin filtros reintentaba los 20 pendientes más nuevos:
             * los que fallan siempre dejaban la misma línea en el log en cada
             * consulta y, si eran 20, ocupaban todos los lugares y los más
             * viejos nunca se reintentaban. El primer reintento de cada uno
             * (el fallo al entregar no marca) sigue siendo inmediato. Sin la
             * columna (no se pudo crear), todo sigue como antes.
             */
            $conPausa = !empty($this->colsIntento['alta_reintento_at']);
            try {
                $pend = $this->pdo->query(
                    "SELECT i.id, i.sesion_acceso_id, e.curso_id
                       FROM examen_intentos i JOIN examenes e ON e.id = i.examen_id
                      WHERE i.estado = 'TERMINADO' AND i.aprobado = 1 AND i.participante_id IS NULL"
                    . ($conPausa ? " AND (i.alta_reintento_at IS NULL OR i.alta_reintento_at < NOW() - INTERVAL 1 HOUR)" : "")
                    /*
                     * Sólo los intentos de esta versión (los que guardan qué
                     * preguntas se sirvieron). Los anteriores que no llegaron a
                     * Calidad son de cuando el alta tronaba siempre: lo más
                     * probable es que a esas personas ya se les haya capturado a
                     * mano para darles su DC-3, y darlos de alta solos ahora,
                     * con folio nuevo, junto a los ya aprobados o emitidos, se
                     * presta a duplicados. Se quedan marcados en la pantalla
                     * para revisarlos a mano.
                     */
                    . (!empty($this->colsIntento['preguntas_ids']) ? " AND i.preguntas_ids IS NOT NULL" : "") . "
                      ORDER BY i.id DESC LIMIT 200"
                )->fetchAll(PDO::FETCH_ASSOC) ?: [];
                $hechos = 0;
                $cursoDeSesion = [];
                foreach ($pend as $p) {
                    if ($hechos >= 20) break;
                    $sid = !empty($p['sesion_acceso_id']) ? (int)$p['sesion_acceso_id'] : null;
                    if ((int)($p['curso_id'] ?? 0) > 0) {
                        $curso = (int)$p['curso_id'];
                    } else {
                        // Una consulta por sesión, aunque tenga varios pendientes.
                        if (!array_key_exists((int)$sid, $cursoDeSesion)) {
                            $cursoDeSesion[(int)$sid] = $this->cursoParaExamen(0, $sid);
                        }
                        $curso = $cursoDeSesion[(int)$sid];
                    }
                    if (!$curso) continue;      // sin curso fallaría otra vez: se queda marcado
                    if (!$this->pasarACalidad((int)$p['id']) && $conPausa) {
                        try {
                            $this->pdo->prepare(
                                "UPDATE examen_intentos SET alta_reintento_at = NOW()
                                  WHERE id = ? AND participante_id IS NULL AND aprobado = 1"
                            )->execute([(int)$p['id']]);
                        } catch (\Throwable $e) { error_log('[Examenes] marcar reintento: ' . $e->getMessage()); }
                    }
                    $hechos++;
                }
            } catch (\Throwable $e) { error_log('[Examenes] reintentar altas: ' . $e->getMessage()); }
        }

        $where  = ["i.estado = 'TERMINADO'"];
        $params = [];

        $busca = trim((string)($f['q'] ?? ''));
        if ($busca !== '') {
            $where[] = '(i.nombre_completo LIKE ? OR i.curp LIKE ? OR i.empresa_nombre LIKE ?)';
            $like = '%' . $busca . '%';
            array_push($params, $like, $like, $like);
        }
        $res = strtolower(trim((string)($f['resultado'] ?? '')));
        if ($res === 'aprobados')  $where[] = 'i.aprobado = 1';
        if ($res === 'reprobados') $where[] = 'i.aprobado = 0';

        $examenId = (int)($f['examen_id'] ?? 0);
        if ($examenId > 0) { $where[] = 'i.examen_id = ?'; $params[] = $examenId; }

        $extra = '';
        if ($this->colsIntento['fuera_tiempo']) $extra .= ', i.fuera_tiempo';
        if ($this->colsIntento['segundos'])     $extra .= ', i.segundos';
        // Los intentos de antes de esta versión no se reintentan solos (ver
        // arriba): la pantalla lo dice para que alguien los revise a mano.
        if ($this->colsIntento['preguntas_ids']) $extra .= ', (i.preguntas_ids IS NULL) AS alta_manual';

        $sql = "SELECT i.id, i.nombre_completo, i.curp, i.puesto, i.empresa_nombre,
                       i.correo, i.telefono, i.aciertos, i.total_preguntas, i.calificacion,
                       i.aprobado, i.iniciado_at, i.terminado_at, i.participante_id,
                       e.nombre AS examen, e.calificacion_minima, e.minutos
                       {$extra}
                  FROM examen_intentos i
                  JOIN examenes e ON e.id = i.examen_id
                 WHERE " . implode(' AND ', $where) . "
                 ORDER BY i.terminado_at DESC
                 LIMIT 500";
        try {
            $st = $this->pdo->prepare($sql);
            $st->execute($params);
            $rows = $st->fetchAll(PDO::FETCH_ASSOC) ?: [];
        } catch (\Throwable $e) {
            error_log('[Examenes] resultados: ' . $e->getMessage());
            return ['status' => 'error', 'message' => 'No se pudieron leer los resultados.'];
        }
        foreach ($rows as &$r) {
            // Aprobó pero no está en la cola de Calidad: que se vea.
            $r['alta_pendiente'] = ((int)$r['aprobado'] === 1 && empty($r['participante_id'])) ? 1 : 0;
            $r['alta_manual']    = ($r['alta_pendiente'] && !empty($r['alta_manual'])) ? 1 : 0;
        }
        unset($r);
        return ['status' => 'success', 'resultados' => $rows];
    }

    /** El detalle de un intento: qué contestó y qué era lo correcto. */
    public function detalle(int $intentoId): array {
        if ($intentoId <= 0) return ['status' => 'error', 'message' => 'Intento no válido.'];
        try {
            $st = $this->pdo->prepare(
                "SELECT i.*, e.nombre AS examen, e.calificacion_minima
                   FROM examen_intentos i JOIN examenes e ON e.id = i.examen_id
                  WHERE i.id = ?"
            );
            $st->execute([$intentoId]);
            $intento = $st->fetch(PDO::FETCH_ASSOC);
            if (!$intento) return ['status' => 'error', 'message' => 'Intento no encontrado.'];

            $sr = $this->pdo->prepare(
                "SELECT r.pregunta_id, r.opcion_id, r.correcta,
                        q.texto AS pregunta, q.referencia,
                        (SELECT texto FROM examen_opciones WHERE id = r.opcion_id) AS respondio,
                        (SELECT texto FROM examen_opciones
                          WHERE pregunta_id = r.pregunta_id AND correcta = 1 LIMIT 1) AS correcta_texto
                   FROM examen_respuestas r
                   JOIN examen_preguntas q ON q.id = r.pregunta_id
                  WHERE r.intento_id = ?
                  ORDER BY r.id"
            );
            $sr->execute([$intentoId]);
            $intento['respuestas'] = $sr->fetchAll(PDO::FETCH_ASSOC) ?: [];
            // El token es la llave para entregar el intento: no sale del servidor
            // aunque quien consulta sea de AVBA. La lista de ids es interna.
            unset($intento['token'], $intento['preguntas_ids']);
        } catch (\Throwable $e) {
            error_log('[Examenes] detalle: ' . $e->getMessage());
            return ['status' => 'error', 'message' => 'No se pudo leer el intento.'];
        }
        return ['status' => 'success', 'intento' => $intento];
    }

    // ══════════════════════════════════════════════════════════
    //  AUXILIARES
    // ══════════════════════════════════════════════════════════

    private function examen(int $id): ?array {
        try {
            $st = $this->pdo->prepare("SELECT * FROM examenes WHERE id = ? AND activo = 1");
            $st->execute([$id]);
            return $st->fetch(PDO::FETCH_ASSOC) ?: null;
        } catch (\Throwable $e) { return null; }
    }

    /**
     * Columnas de examen_intentos que se agregaron después de crear la tabla.
     *
     * No van en migrar(): el constructor corre en CADA petición del sistema y
     * esto sólo hace falta cuando se toca un examen. Se pregunta a
     * information_schema antes de agregar (ADD COLUMN IF NOT EXISTS es de
     * MariaDB y MySQL 8 lo rechaza), y lo que no se pueda crear se recuerda
     * para no nombrarlo en las consultas.
     *
     *  · preguntas_ids: las preguntas que se le sirvieron al intento. Sin
     *    ellas no había forma de saber qué estaba contestando el candidato.
     *  · fuera_tiempo / segundos: la entrega tardía se sigue aceptando, pero
     *    queda registrada para que Calidad la vea.
     *  · alta_reintento_at: cuándo falló el último reintento de mandar a
     *    Calidad un aprobado; resultados() lo deja en paz una hora.
     */
    private array $colsIntento = ['preguntas_ids' => false, 'fuera_tiempo' => false, 'segundos' => false,
                                  'alta_reintento_at' => false];
    private bool $colsRevisadas = false;

    private function asegurarColumnasIntento(): void {
        if ($this->colsRevisadas) return;
        $this->colsRevisadas = true;
        $tipos = [
            'preguntas_ids'     => 'TEXT NULL',
            'fuera_tiempo'      => 'TINYINT NOT NULL DEFAULT 0',
            'segundos'          => 'INT NULL',
            // Último reintento fallido de mandarlo a Calidad (ver resultados()).
            'alta_reintento_at' => 'DATETIME NULL',
        ];
        foreach ($tipos as $col => $tipo) {
            try {
                if (!columnaExiste($this->pdo, 'examen_intentos', $col)) {
                    $this->pdo->exec("ALTER TABLE examen_intentos ADD COLUMN `$col` $tipo");
                }
                $this->colsIntento[$col] = columnaExiste($this->pdo, 'examen_intentos', $col);
            } catch (\Throwable $e) {
                error_log("[Examenes] columna $col: " . $e->getMessage());
            }
        }
    }

    /**
     * participantes_cursos.origen_registro: de dónde salió el registro
     * (EXAMEN, PARTICIPANTE…). Hace falta desde que usuario_registro guarda al
     * instructor de la sesión en vez del origen. Personal.php la crea igual.
     */
    private function asegurarOrigenRegistro(): void {
        static $hecho = false;
        if ($hecho) return;
        $hecho = true;
        try {
            if (!columnaExiste($this->pdo, 'participantes_cursos', 'origen_registro')) {
                $this->pdo->exec("ALTER TABLE participantes_cursos ADD COLUMN `origen_registro` VARCHAR(20) NULL");
            }
        } catch (\Throwable $e) { error_log('[Examenes] columna origen_registro: ' . $e->getMessage()); }
    }

    /** La sesión de acceso del token con el que llegó la petición. */
    private function sesionDelToken(): ?int {
        $t = function_exists('avbaTokenSesionActual') ? avbaTokenSesionActual() : null;
        if (!$t) return null;
        try {
            $st = $this->pdo->prepare(
                "SELECT sesion_acceso_id FROM sesion_acceso_tokens WHERE token = ? AND expires_at > NOW() LIMIT 1"
            );
            $st->execute([$t]);
            $id = (int)$st->fetchColumn();
            return $id > 0 ? $id : null;
        } catch (\Throwable $e) { return null; }
    }

    /**
     * El curso al que va quien aprueba: el del examen, o el único curso de la
     * sesión si el examen no trae. Con varios cursos en la sesión no se adivina.
     */
    private function cursoParaExamen(int $cursoExamen, ?int $sesionId): ?int {
        if ($cursoExamen > 0) return $cursoExamen;
        if (!$sesionId) return null;
        try {
            $st = $this->pdo->prepare("SELECT DISTINCT curso_id FROM sesion_cursos WHERE sesion_acceso_id = ?");
            $st->execute([$sesionId]);
            $ids = array_values(array_filter(array_map('intval', $st->fetchAll(PDO::FETCH_COLUMN) ?: [])));
        } catch (\Throwable $e) { return null; }
        return count($ids) === 1 ? $ids[0] : null;
    }

    /**
     * El registro que ya tenga la persona en ese curso y fecha, con la misma
     * regla que el alta del inspector y el auto-registro
     * (Personal::registroPrevio). Sin la clase, null: se da de alta como antes.
     */
    private function registroExistente(int $cursoId, string $fecha, string $curp, string $nombre, string $empresa, ?int $sesionId): ?array {
        if (!class_exists('Personal') || !method_exists('Personal', 'registroPrevio')) return null;
        return Personal::registroPrevio($this->pdo, $cursoId, $fecha, $curp, $nombre, $empresa, (int)$sesionId);
    }

    /** Fecha del curso e instructor (usuario de quien abrió la sesión). */
    private function datosSesion(?int $sesionId): array {
        $out = ['fecha_curso' => null, 'instructor' => null];
        if (!$sesionId) return $out;
        try {
            $st = $this->pdo->prepare(
                "SELECT a.fecha_curso, u.usuario
                   FROM curso_sesiones_acceso a
                   LEFT JOIN usuarios u ON u.id = a.inspector_id
                  WHERE a.id = ?"
            );
            $st->execute([$sesionId]);
            $r = $st->fetch(PDO::FETCH_ASSOC);
            if ($r) {
                $out['fecha_curso'] = $r['fecha_curso'] ?: null;
                $out['instructor']  = $r['usuario'] ?: null;
            }
        } catch (\Throwable $e) { /* sin datos de la sesión: se usan los de respaldo */ }
        return $out;
    }

    /** El nombre del cliente tal como está en el catálogo, o null si no existe. */
    private function clienteExistente(string $empresa): ?string {
        try {
            $st = $this->pdo->prepare(
                "SELECT nombre_cliente FROM clientes WHERE UPPER(TRIM(nombre_cliente)) = UPPER(TRIM(?)) LIMIT 1"
            );
            $st->execute([$empresa]);
            $n = $st->fetchColumn();
            if ($n === false && textoEstandar($empresa) !== '') {
                $st->execute([textoEstandar($empresa)]);
                $n = $st->fetchColumn();
            }
            return $n !== false ? (string)$n : null;
        } catch (\Throwable $e) { return null; }
    }

    /** Nombre para comparar personas: sin acentos, en mayúsculas, espacios colapsados. */
    private function clavePersona(string $nombre): string {
        return textoEstandar(preg_replace('/\s+/u', ' ', $nombre));
    }

    /**
     * Los intentos previos de una persona en un examen, del más reciente al
     * más viejo: por CURP en cualquier sesión y por nombre normalizado en la
     * misma sesión (así no se brinca el tope cambiando de CURP a sin CURP).
     *
     * Por nombre se saltan los intentos que traen OTRA CURP: son de otra
     * persona con el mismo nombre. Antes se juntaban y un homónimo con su
     * propia CURP recibía el intento abierto del otro (mismo token, mismas
     * preguntas) o quedaba bloqueado con «Ya presentaste este examen».
     */
    private function intentosDePersona(int $examenId, ?int $sesionId, string $curp, string $nombre): array {
        $out = [];
        try {
            if ($curp !== '') {
                $st = $this->pdo->prepare(
                    "SELECT * FROM examen_intentos WHERE examen_id = ? AND curp = ? ORDER BY id DESC"
                );
                $st->execute([$examenId, $curp]);
                foreach ($st->fetchAll(PDO::FETCH_ASSOC) ?: [] as $r) $out[(int)$r['id']] = $r;
            }
            $clave = $this->clavePersona($nombre);
            if ($clave !== '') {
                $st = $this->pdo->prepare(
                    "SELECT * FROM examen_intentos
                      WHERE examen_id = ? AND sesion_acceso_id <=> ? ORDER BY id DESC LIMIT 2000"
                );
                $st->execute([$examenId, $sesionId ?: null]);
                foreach ($st->fetchAll(PDO::FETCH_ASSOC) ?: [] as $r) {
                    if ($this->clavePersona((string)$r['nombre_completo']) !== $clave) continue;
                    $curpPrev = strtoupper(trim((string)($r['curp'] ?? '')));
                    if ($curp !== '' && $curpPrev !== '' && $curpPrev !== $curp) continue;   // homónimo
                    $out[(int)$r['id']] = $r;
                }
            }
        } catch (\Throwable $e) {
            error_log('[Examenes] intentosDePersona: ' . $e->getMessage());
        }
        krsort($out);
        return array_values($out);
    }

    /** Segundos desde que se abrió el intento. */
    private function transcurrido(array $intento): int {
        $t = strtotime((string)($intento['iniciado_at'] ?? ''));
        return $t ? max(0, time() - $t) : 0;
    }

    /** Pasó el plazo final de entrega (el tiempo del examen más un día). */
    private function vencido(array $ex, int $transcurrido): bool {
        $min = (int)($ex['minutos'] ?? 0);
        return $min > 0 && $transcurrido > $min * 60 + self::PLAZO_EXTRA_SEG;
    }

    private function expirar(int $intentoId): void {
        try {
            $this->pdo->prepare(
                "UPDATE examen_intentos SET estado = 'EXPIRADO' WHERE id = ? AND estado = 'EN_CURSO'"
            )->execute([$intentoId]);
        } catch (\Throwable $e) { error_log('[Examenes] expirar: ' . $e->getMessage()); }
    }

    /** Ids de las preguntas servidas al intento, o null si no se guardaron. */
    private function idsServidos(array $intento): ?array {
        $raw = $intento['preguntas_ids'] ?? null;
        if (!$raw) return null;
        $ids = json_decode((string)$raw, true);
        if (!is_array($ids)) return null;
        $ids = array_values(array_unique(array_filter(array_map('intval', $ids), fn($v) => $v > 0)));
        return $ids ?: null;
    }
}
