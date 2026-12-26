<?php
/**
 * AVBA Certificaciones — Módulo Inspector
 * Migración de Codigo.gs (guardarInspeccionDesdeWeb, obtenerMaquinaria, getChecklist)
 */

if (file_exists(__DIR__ . '/../vendor/autoload.php')) {
    require_once __DIR__ . '/../vendor/autoload.php';
}
require_once __DIR__ . '/ReporteInspeccion.php';
require_once __DIR__ . '/PruebaHidrostatica.php';

class Inspecciones {
    private PDO $pdo;

    /**
     * Inspección preparada de antemano para un inspector: ya trae los datos del
     * equipo y las fotos, pero le falta lo que sólo él puede poner —ubicación,
     * checklist y prueba de carga— y mandarla.
     *
     * Mientras siga así no existe para nadie más: las consultas de Calidad,
     * Certificaciones, auditorías y portal del cliente nombran los estatus que
     * sí ven, y BORRADOR no es ninguno. La única que la muestra es la del
     * historial del propio inspector.
     */
    private const BORRADOR = 'BORRADOR';

    /**
     * Precarga única, pedida por la dirección: la grúa hidráulica sobre camión
     * que inspeccionó Michel, con lo que se alcanza a leer en las fotos de su
     * placa de datos y de su tabla de capacidades.
     *
     * Las fotos viajan en el repositorio y se dejan tal cual: cuando él envía
     * la inspección, el guardado de siempre las sube a su carpeta y este
     * borrador se borra, de modo que lo que queda registrado es una inspección
     * normal, sin rastro de haber venido precargada.
     */
    private const PRECARGAS = [self::PRECARGA_GRUA_AC18, self::PRECARGA_GRUA_TC4792,
                                self::PRECARGA_CAN_260523, self::PRECARGA_CAN_120320,
                                self::PRECARGA_TORRE_21LC1050, self::PRECARGA_TORRE_21LC660,
                                self::PRECARGA_TORRE_21LC550, self::PRECARGA_EXC_DX220LCA,
                               self::PRECARGA_EXC_DX220LCA_030335, self::PRECARGA_GRUA_GMK5240,
                               self::PRECARGA_MINI_ZS080V, self::PRECARGA_EXC_DX220LCA2_021112,
                               self::PRECARGA_RSP_635261070, self::PRECARGA_MINI_ZS080V_02439];

    private const PRECARGA_GRUA_AC18 = [
        'clave'      => 'precarga_grua_ac18_michel',
        'busca'      => 'MICHEL',
        'fotos'      => 'assets/precarga/grua_ac18_70/',
        'maquinaria' => 'GRÚA HIDRÁULICA SOBRE CAMIÓN',
        'cliente'    => 'FALOMIR',
        'marca'      => 'ALTEC',
        'modelo'     => 'AC18-70B',
        'serie'      => '0507EP0120',
        'id_equipo'  => 'CF-1676-A',
        'capacidad'  => '18 TON (36,000 LB)',
        'nota'       => 'Datos tomados de la placa y de la tabla de capacidades: '
                      . 'Altec AC18‑70B, serie 0507EP0120, 18 ton (36,000 lb), pluma de 70 ft. '
                      . 'Presiones máximas de placa: winche 2,800 PSI · pluma 3,500 PSI · giro 1,500 PSI. '
                      . 'Montada en Peterbilt, placas CF‑1676‑A, unidad 03. Cumple ASME B30.5 y trae LMAP. '
                      . 'Confirma el cliente y la ubicación, levanta el checklist y la prueba de carga.',
    ];

    /**
     * Segunda grúa de Falomir: la Simon-RO sobre Peterbilt, unidad 04.
     *
     * Ésta sí trae la prueba de carga precargada, con dos renglones tomados de
     * su propia tabla de capacidades:
     *
     *   Sin carga — la configuración máxima: pluma de 92 ft (28.04 m) a 80 ft
     *   (24.38 m) de radio, que es hasta donde llega la tabla.
     *
     *   Con carga — 71 ft (21.64 m) de pluma a 50 ft (15.24 m) de radio. Ahí la
     *   tabla marca 45° y 3,725 lb, así que 1.5 t de prueba son el 88.8% de lo
     *   permitido: carga redonda, fácil de armar, y dentro del 80–90% pedido.
     *
     * Los campos van en metros porque así los pide la pantalla; el ángulo y la
     * altura los recalcula el sistema a partir del radio y la pluma.
     */
    /* Dos canastillas estructurales de CIS Rentals, leídas de sus placas.
       Son gemelas: mismo fabricante, mismas medidas, misma capacidad y el mismo
       sistema de suspensión; sólo cambian la fecha de fabricación y el número de
       serie. Van por separado porque son dos equipos distintos y cada uno lleva
       su propio dictamen.

       Las dos ya traen etiqueta de validación de AVBA pegada, así que son
       reinspecciones: los códigos van en la nota y NO en el registro. Ponerlos
       aquí arriesgaba dejar dos registros con el mismo código si el equipo ya
       estaba dado de alta de la vez anterior, y un código repetido es
       justamente lo que la pantalla de validación marca como conflicto. Que el
       inspector confirme la placa y la asigne por el camino normal, que sí
       revisa de quién es. */
    private const PRECARGA_CAN_260523 = [
        'clave'      => 'precarga_can_mic260523_marcos',
        'busca'      => 'MARCOS',
        'fotos'      => 'assets/precarga/canastilla_mic260523/',
        'maquinaria' => 'CANASTILLA ESTRUCTURAL',
        'cliente'    => 'CIS RENTALS & CONSTRUCTION',
        'marca'      => 'MYMIC LIFTING PRODUCTS',
        'modelo'     => '',
        'serie'      => 'MIC-260523-002',
        'id_equipo'  => '',
        'capacidad'  => '335 KG (2 PERSONAS)',
        'nota'       => 'Datos tomados de la placa del equipo: MyMic Lifting Products, '
                      . 'propiedad de CIS Rentals & Construction, fabricada el 26.05.23, '
                      . 'serie MIC-260523-002. Dimensiones 1.00 × 1.80 × 1.90 m. '
                      . 'Capacidad 335 kg y máximo 2 personas. Peso propio 228 kg. '
                      . 'Suspensión: grillete Crosby G2130 de 3/4". '
                      . 'Diseñada y construida conforme a ASME B30.23. '
                      . 'Ya trae etiqueta de validación de AVBA con el código 4352617978: '
                      . 'confírmalo contra la etiqueta física antes de asignarlo, porque el '
                      . 'equipo puede venir de una inspección anterior. '
                      . 'Faltan el número económico y el modelo, que no vienen en la placa. '
                      . 'La prueba de carga no viene llena: el 125% de 335 kg son 418.75 kg, '
                      . 'pero el dato lo capturas tú con lo que de veras se haya montado.',
    ];

    private const PRECARGA_CAN_120320 = [
        'clave'      => 'precarga_can_mic120320_marcos',
        'busca'      => 'MARCOS',
        'fotos'      => 'assets/precarga/canastilla_mic120320/',
        'maquinaria' => 'CANASTILLA ESTRUCTURAL',
        'cliente'    => 'CIS RENTALS & CONSTRUCTION',
        'marca'      => 'MYMIC LIFTING PRODUCTS',
        'modelo'     => '',
        'serie'      => 'MIC-120320-001',
        'id_equipo'  => '',
        'capacidad'  => '335 KG (2 PERSONAS)',
        'nota'       => 'Datos tomados de la placa del equipo: MyMic Lifting Products, '
                      . 'propiedad de CIS Rentals & Construction, fabricada el 12.03.20, '
                      . 'serie MIC-120320-001. Dimensiones 1.00 × 1.80 × 1.90 m. '
                      . 'Capacidad 335 kg y máximo 2 personas. Peso propio 228 kg. '
                      . 'Suspensión: grillete Crosby G2130 de 3/4". '
                      . 'Diseñada y construida conforme a ASME B30.23. '
                      . 'Ya trae etiqueta de validación de AVBA con el código 4352617961: '
                      . 'confírmalo contra la etiqueta física antes de asignarlo, porque el '
                      . 'equipo puede venir de una inspección anterior. '
                      . 'Faltan el número económico y el modelo, que no vienen en la placa. '
                      . 'La prueba de carga no viene llena: el 125% de 335 kg son 418.75 kg, '
                      . 'pero el dato lo capturas tú con lo que de veras se haya montado.',
    ];

    /* Grúa torre Comansa 21LC1050, serie 17202, para Marcos.
       De la placa sólo se toman marca, modelo y serie, que es lo que pidió la
       dirección; el resto lo levanta él en campo.

       El tipo es FLAT-TOP porque la serie 21LC de Comansa lo es: pluma
       horizontal sin cúspide ni tirantes. De ahí sale su lista de revisión.

       La capacidad se deja en blanco a propósito. El 21LC1050 se fabrica en
       tres versiones —25, 37.5 y 50 toneladas— y la placa no dice cuál es, así
       que ponerla aquí sería adivinar un dato que acaba impreso en el
       certificado. Sale de la tabla de cargas que está a bordo. */
    private const PRECARGA_TORRE_21LC1050 = [
        'clave'      => 'precarga_torre_21lc1050_marcos',
        'busca'      => 'MARCOS',
        'fotos'      => 'assets/precarga/grua_torre_21lc1050/',
        'maquinaria' => 'GRÚA TORRE FLAT-TOP',
        'cliente'    => '',
        'marca'      => 'COMANSA',
        'modelo'     => '21LC1050',
        'serie'      => '17202',
        'id_equipo'  => '',
        'capacidad'  => '',
        'nota'       => 'De la placa sólo van marca, modelo y serie: Comansa 21LC1050, '
                      . 'serie 17202 (placa 1408P30636). Falta todo lo demás y lo pones tú: '
                      . 'CLIENTE, dirección de la obra y número económico. '
                      . 'La CAPACIDAD no viene: el 21LC1050 se fabrica en versiones de 25, '
                      . '37.5 y 50 toneladas y la placa no dice cuál es — tómala de la tabla '
                      . 'de cargas que está a bordo, junto con la longitud de pluma y la '
                      . 'altura bajo gancho de la configuración instalada. '
                      . 'Es una flat-top: pluma horizontal, sin cúspide ni tirantes de pluma. '
                      . 'En la prueba de carga la altura bajo gancho se mide, no se calcula. '
                      . 'La calcomanía de abajo de la placa no se alcanza a leer completa; '
                      . 'si es de una verificación anterior, fotografíala entera.',
    ];

    /* Grúa torre Linden Comansa 21LC660, serie 16734, para Marcos.
       Como la 21LC1050: de la placa sólo van marca, modelo y serie. La
       dirección agregó la configuración instalada —pluma de 50 m y 50 m de
       altura—, que no está en la placa y va en la nota para que la confirme
       en campo. La capacidad, 48 toneladas, también la dio la dirección. */
    private const PRECARGA_TORRE_21LC660 = [
        'clave'      => 'precarga_torre_21lc660_marcos',
        'busca'      => 'MARCOS',
        'fotos'      => 'assets/precarga/grua_torre_21lc660/',
        'maquinaria' => 'GRÚA TORRE FLAT-TOP',
        'cliente'    => '',
        'marca'      => 'COMANSA',
        'modelo'     => '21LC660',
        'serie'      => '16734',
        'id_equipo'  => '',
        'capacidad'  => '48 TON',
        'nota'       => 'De la placa van marca, modelo y serie: Linden Comansa 21LC660, '
                      . 'serie 16734 (placa 1408P30636). Configuración que indicó la dirección: '
                      . 'PLUMA DE 50 M y 50 M DE ALTURA — confírmala en campo, no viene en la placa. '
                      . 'Faltan y los pones tú: CLIENTE, dirección de la obra y número económico. '
                      . 'CAPACIDAD: 48 TON, también indicada por la dirección; cotéjala contra '
                      . 'la tabla de cargas a bordo (carga máxima y carga en punta con pluma de 50 m). '
                      . 'Es una flat-top: pluma horizontal, sin cúspide ni tirantes de pluma. '
                      . 'En la prueba de carga la altura bajo gancho se mide, no se calcula.',
    ];

    /* Grúa torre Comansa 21LC550, serie 13273, para Marcos.
       Datos que dio la dirección: marca, modelo, serie y configuración
       instalada —torre de 33 m y pluma de 80 m—. Flat-top, como toda la serie
       21LC. La capacidad se deja en blanco: sale de la tabla de cargas a
       bordo, no se adivina. Sin fotos todavía: las toma él en campo. */
    private const PRECARGA_TORRE_21LC550 = [
        'clave'      => 'precarga_torre_21lc550_marcos',
        'busca'      => 'MARCOS',
        'fotos'      => 'assets/precarga/grua_torre_21lc550/',
        'maquinaria' => 'GRÚA TORRE FLAT-TOP',
        'cliente'    => '',
        'marca'      => 'COMANSA',
        'modelo'     => '21LC550',
        'serie'      => '13273',
        'id_equipo'  => '',
        'capacidad'  => '',
        'nota'       => 'Comansa 21LC550, serie 13273. Configuración que indicó la dirección: '
                      . 'TORRE DE 33 M de altura y PLUMA DE 80 M — confírmala en campo contra la placa y el despiece. '
                      . 'Faltan y los pones tú: CLIENTE, dirección de la obra y número económico. '
                      . 'La CAPACIDAD no viene: tómala de la tabla de cargas a bordo para la pluma de 80 m '
                      . '(carga máxima y carga en punta). '
                      . 'Es una flat-top: pluma horizontal, sin cúspide ni tirantes de pluma. '
                      . 'En la prueba de carga la altura bajo gancho se MIDE en cada prueba, y la altura total '
                      . 'bajo gancho (posición cero) va en su campo; no se calcula. '
                      . 'No hay fotos precargadas: tómalas todas en campo, incluida la placa.',
    ];

    /* Excavadora DEVELON DX220LCA-2M con prensa hidráulica, para Marcos.
       La inspección fue el 25/11/2026: la precarga trae esa fecha y se conserva
       al enviarla (ver guardarInspeccion). Las excavadoras no llevan prueba de
       carga, sólo pruebas funcionales (sección F de su checklist). La placa QR
       de AVBA ya está pegada en el equipo: va en los comentarios internos para
       que Calidad la capture al aprobar. */
    private const PRECARGA_EXC_DX220LCA = [
        'clave'       => 'precarga_exc_dx220lca_031389_marcos',
        'busca'       => 'MARCOS',
        'fotos'       => 'assets/precarga/excavadora_dx220lca_031389/',
        'maquinaria'  => 'EXCAVADORA',
        'cliente'     => '',
        'marca'       => 'DEVELON',
        'modelo'      => 'DX220LCA-2M',
        'serie'       => 'CEBGA-031389',
        'id_equipo'   => '',
        'capacidad'   => '',
        'fecha'       => '2026-11-25',
        'comentarios' => 'Placa QR de AVBA ya colocada en el equipo: 4352617908.',
        'nota'        => 'Excavadora hidráulica sobre orugas DEVELON DX220LCA-2M, serie CEBGA-031389 (placa del fabricante). '
                       . 'Trae PRENSA HIDRÁULICA (pulgar) montada en el brazo: va en la sección D del checklist. '
                       . 'Inspección realizada el 25/11/2026: esa fecha se conserva al enviarla. '
                       . 'Las excavadoras NO llevan prueba de carga, sólo PRUEBAS FUNCIONALES, en la sección F '
                       . '(todos los movimientos, la prensa incluida, freno de giro, traslación y deriva de cilindros). '
                       . 'La placa QR de AVBA ya está pegada en el equipo: 4352617908 (va en los comentarios para Calidad). '
                       . 'Faltan y los pones tú: CLIENTE, dirección, número económico y CAPACIDAD '
                       . '(peso operativo o capacidad del cucharón, según la placa o el manual).',
    ];

    /* Segunda excavadora DEVELON DX220LCA-2M con prensa hidráulica, para Marcos,
       del mismo lote (inspección del 25/11/2026). Las fotos no traen la placa de
       número de serie, sólo la etiqueta de emisiones con el PIN
       DXCCEBGAHR0030335; la serie sale de él con el mismo formato de la otra
       (PIN …CEBGA…0031389 ↔ serie CEBGA-031389) y Marcos la confirma. En las
       fotos se difuminaron la placa y el teléfono de un remolque del fondo y el
       reflejo de quien tomó la foto en el vidrio de la cabina. */
    private const PRECARGA_EXC_DX220LCA_030335 = [
        'clave'       => 'precarga_exc_dx220lca_030335_marcos',
        'busca'       => 'MARCOS',
        'fotos'       => 'assets/precarga/excavadora_dx220lca_030335/',
        'maquinaria'  => 'EXCAVADORA',
        'cliente'     => '',
        'marca'       => 'DEVELON',
        'modelo'      => 'DX220LCA-2M',
        'serie'       => 'CEBGA-030335',
        'id_equipo'   => '',
        'capacidad'   => '',
        'fecha'       => '2026-11-25',
        'comentarios' => 'Placa QR de AVBA ya colocada en el equipo: 4352617907. '
                       . 'PIN del fabricante: DXCCEBGAHR0030335 (fabricada 2024.04, motor DB58TIS).',
        'nota'        => 'Excavadora hidráulica sobre orugas DEVELON DX220LCA-2M, PIN DXCCEBGAHR0030335 '
                       . '(etiqueta del fabricante, 2024.04, motor DB58TIS). '
                       . 'CONFIRMA LA SERIE: en las fotos no viene la placa de número de serie; se puso CEBGA-030335 '
                       . 'sacada del PIN (mismo formato que la otra DX220LCA-2M). Si la placa dice otra cosa, corrígela. '
                       . 'Trae PRENSA HIDRÁULICA (pulgar) montada en el brazo: va en la sección D del checklist. '
                       . 'Inspección realizada el 25/11/2026: esa fecha se conserva al enviarla. '
                       . 'Las excavadoras NO llevan prueba de carga, sólo PRUEBAS FUNCIONALES, en la sección F '
                       . '(todos los movimientos, la prensa incluida, freno de giro, traslación y deriva de cilindros). '
                       . 'La placa QR de AVBA ya está pegada en el equipo: 4352617907 (va en los comentarios para Calidad). '
                       . 'Faltan y los pones tú: CLIENTE, dirección, número económico y CAPACIDAD '
                       . '(peso operativo o capacidad del cucharón, según la placa o el manual).',
    ];

    /* Grúa todo terreno GROVE GMK 5240 de CIS Rentals, para Marcos. Datos de la
       ficha que mandó la dirección (propietario, marca, modelo, serie y
       capacidad); sin fotos ni fecha: Marcos las toma y la fecha es la del
       envío. No hay tipo «todo terreno»: va como grúa hidráulica sobre
       camión, que es su checklist y su dictamen más cercanos, con prueba de
       carga. */
    private const PRECARGA_GRUA_GMK5240 = [
        'clave'      => 'precarga_grua_gmk5240_52008332_marcos',
        'busca'      => 'MARCOS',
        'fotos'      => '',
        'maquinaria' => 'GRÚA HIDRÁULICA SOBRE CAMIÓN',
        'cliente'    => 'CIS RENTALS AND CONSTRUCTION, S.A. DE C.V.',
        'marca'      => 'GROVE',
        'modelo'     => 'GMK 5240',
        'serie'      => '52008332',
        'id_equipo'  => '',
        'capacidad'  => '240 TON',
        'nota'       => 'Grúa todo terreno GROVE GMK 5240, serie 52008332, 240 ton, propiedad de '
                      . 'CIS RENTALS AND CONSTRUCTION, S.A. DE C.V. (datos de la ficha del equipo). '
                      . 'Va como grúa hidráulica sobre camión: lleva checklist completo y PRUEBA DE CARGA '
                      . 'con su tabla de capacidades. No trae fotos: tómalas tú (placa con la serie incluida). '
                      . 'Faltan y los pones tú: dirección, número económico y, si aplica, la placa QR de AVBA.',
    ];

    /* Minicargador ZOOMLION ZS080V para Marcos. De la placa: capacidad nominal
       837 kg, motor 36 kW, fabricado en 2025. El código de identificación
       está gastado (se lee ZLHZS080JS0D03306): va como serie y Marcos lo
       confirma. La placa QR de AVBA 4352617906 va en los comentarios. Sin
       fecha: es la del envío. */
    private const PRECARGA_MINI_ZS080V = [
        'clave'       => 'precarga_mini_zs080v_03306_marcos',
        'busca'       => 'MARCOS',
        'fotos'       => 'assets/precarga/minicargador_zs080v_03306/',
        'maquinaria'  => 'MINICARGADOR',
        'cliente'     => '',
        'marca'       => 'ZOOMLION',
        'modelo'      => 'ZS080V',
        'serie'       => 'ZLHZS080JS0D03306',
        'id_equipo'   => '',
        'capacidad'   => '837 KG (CAPACIDAD NOMINAL)',
        'comentarios' => 'Placa QR de AVBA para este equipo: 4352617906. Placa del fabricante: motor 36 kW, fabricado en 2025.',
        'nota'        => 'Minicargador (mini cargadora, skid steer) ZOOMLION ZS080V: capacidad nominal 837 kg, motor 36 kW, fabricado en 2025. '
                       . 'CONFIRMA LA SERIE: el código de identificación de la placa está gastado; se leyó ZLHZS080JS0D03306. '
                       . 'Si en el equipo dice otra cosa, corrígela. '
                       . 'NO lleva prueba de carga: sólo PRUEBAS FUNCIONALES en la sección F (traslación, brazos, inclinación, '
                       . 'freno y, sobre todo, que con la barra de seguridad arriba no respondan brazos ni traslación). '
                       . 'Placa QR de AVBA: 4352617906 (va en los comentarios para Calidad; pégala en el equipo). '
                       . 'Ya vienen la foto de la placa del fabricante y la de la placa QR; toma las del equipo. '
                       . 'Faltan y los pones tú: CLIENTE, dirección y número económico.',
    ];

    /* Segundo minicargador ZOOMLION ZS080V para Marcos. Datos de la lista de
       equipos del cliente: serie ZLHZS080JR0D02439, año 2024. La capacidad
       nominal es la del modelo (837 kg, la de la placa del otro ZS080V): que
       Marcos la confirme en la placa. Sin placa QR todavía. Las fotos son sólo
       las del equipo; la hoja de datos no va como evidencia. Sin fecha: es la
       del envío. */
    private const PRECARGA_MINI_ZS080V_02439 = [
        'clave'       => 'precarga_mini_zs080v_02439_marcos',
        'busca'       => 'MARCOS',
        'fotos'       => 'assets/precarga/minicargador_zs080v_02439/',
        'maquinaria'  => 'MINICARGADOR',
        'cliente'     => '',
        'marca'       => 'ZOOMLION',
        'modelo'      => 'ZS080V',
        'serie'       => 'ZLHZS080JR0D02439',
        'id_equipo'   => '',
        'capacidad'   => '837 KG (CAPACIDAD NOMINAL)',
        'comentarios' => 'Minicargador frontal ZOOMLION ZS080V, año 2024.',
        'nota'        => 'Minicargador frontal (skid steer) ZOOMLION ZS080V, serie ZLHZS080JR0D02439, año 2024 '
                       . '(datos de la lista de equipos). '
                       . 'CONFIRMA EN LA PLACA DEL FABRICANTE la serie y la capacidad nominal: se puso 837 kg, la del modelo. '
                       . 'NO lleva prueba de carga: sólo PRUEBAS FUNCIONALES en la sección F (traslación, brazos, inclinación, '
                       . 'freno y que con la barra de seguridad arriba no respondan brazos ni traslación). '
                       . 'Ya vienen 5 fotos del equipo; agrega la de la placa del fabricante. '
                       . 'Faltan y los pones tú: CLIENTE, dirección, número económico y la placa QR de AVBA.',
    ];

    /* Excavadora DOOSAN DX220LCA-2 para Marcos. La placa trae sólo el número
       de identificación del producto (PIN), sin número de serie aparte: va
       completo como serie. Placa QR de AVBA 4352617926 en los comentarios.
       Sin fecha: es la del envío. */
    private const PRECARGA_EXC_DX220LCA2_021112 = [
        'clave'       => 'precarga_exc_dx220lca2_021112_marcos',
        'busca'       => 'MARCOS',
        'fotos'       => 'assets/precarga/excavadora_dx220lca2_021112/',
        'maquinaria'  => 'EXCAVADORA',
        'cliente'     => '',
        'marca'       => 'DOOSAN',
        'modelo'      => 'DX220LCA-2',
        'serie'       => 'DXCCEBDGPN0021112',
        'id_equipo'   => '',
        'capacidad'   => '',
        'comentarios' => 'Placa QR de AVBA para este equipo: 4352617926.',
        'nota'        => 'Excavadora hidráulica DOOSAN DX220LCA-2 (Doosan Infracore China). La placa sólo trae el número de '
                       . 'identificación del producto (PIN) DXCCEBDGPN0021112, que va como serie. '
                       . 'Las excavadoras NO llevan prueba de carga, sólo PRUEBAS FUNCIONALES en la sección F '
                       . '(todos los movimientos, freno de giro, traslación y deriva de cilindros). '
                       . 'Si trae aditamento (prensa hidráulica u otro), va en la sección D; si no, márcala N/A. '
                       . 'Placa QR de AVBA: 4352617926 (va en los comentarios para Calidad). '
                       . 'Ya vienen la foto de la placa del fabricante y la de la placa QR; toma las del equipo. '
                       . 'Faltan y los pones tú: CLIENTE, dirección, número económico y CAPACIDAD '
                       . '(peso operativo o capacidad del cucharón, según la placa o el manual).',
    ];

    /* Recipiente sujeto a presión (tanque de aire portátil que hace de
       distribuidor) con la placa AVBA del lote anterior 635261070, para
       Marcos. En las fotos no se ve placa del fabricante: marca, modelo,
       serie, MAWP y volumen los toma él. Se certifica con prueba
       hidrostática. Sin fecha: la del envío. */
    private const PRECARGA_RSP_635261070 = [
        'clave'       => 'precarga_rsp_635261070_marcos',
        'busca'       => 'MARCOS',
        'fotos'       => 'assets/precarga/recipiente_635261070/',
        'maquinaria'  => 'RECIPIENTE SUJETO A PRESIÓN',
        'cliente'     => '',
        'marca'       => '',
        'modelo'      => '',
        'serie'       => '',
        'id_equipo'   => '',
        'capacidad'   => '',
        'comentarios' => 'Placa QR de AVBA ya colocada en el equipo: 635261070 (lote anterior de 9 dígitos; el sistema la acepta para equipos).',
        'nota'        => 'Tanque de aire horizontal portátil (con asa y ruedas) que funciona como distribuidor: válvulas de bola '
                       . '(Millen, 400 WOG) con coples rápidos de 1/4", una válvula con cople de garra en una cabeza, un cople rápido '
                       . 'directo y una boquilla con tapón. En las fotos no se ve placa del fabricante: búscala y anota marca, modelo, '
                       . 'número de serie (si no tiene, S/N), presión máxima de trabajo y volumen. '
                       . 'Se certifica con PRUEBA HIDROSTÁTICA (paso 5): presión de prueba de al menos 1.3 veces la presión máxima de '
                       . 'trabajo; anota las presiones al inicio y al final, el tiempo, el manómetro de prueba (escala y calibración), '
                       . 'fugas y deformación. OJO: las válvulas son de 400 WOG (400 psi); si la presión de prueba pasa de eso, '
                       . 'retíralas y tapona las boquillas. La placa AVBA 635261070 ya está pegada (va en los comentarios para Calidad). '
                       . 'Faltan y los pones tú: CLIENTE, dirección, número económico, CAPACIDAD (volumen y presión máxima de trabajo) '
                       . 'y las fotos de la prueba con el manómetro.',
    ];

    private const PRECARGA_GRUA_TC4792 = [
        'clave'      => 'precarga_grua_tc4792_michel',
        'busca'      => 'MICHEL',
        'fotos'      => 'assets/precarga/grua_tc4792/',
        'maquinaria' => 'GRÚA HIDRÁULICA SOBRE CAMIÓN',
        'cliente'    => 'FALOMIR',
        'marca'      => 'SIMON-RO',
        'modelo'     => 'TC-4792',
        'serie'      => '4900297431',
        'id_equipo'  => '04',
        'capacidad'  => '47,000 LB (21.3 TON)',
        'prueba_carga' => [
            'plantilla' => 'dictamen_preview.html',
            'sin' => ['peso' => '0',   'radio' => '24.38', 'pluma' => '28.04',
                      'angulo' => '29.6', 'altura' => '13.85', 'resultado' => ''],
            'con' => ['peso' => '1.5', 'radio' => '15.24', 'pluma' => '21.64',
                      'angulo' => '45.2', 'altura' => '15.36', 'resultado' => ''],
        ],
        'nota'       => 'Datos de la placa y de la tabla de capacidades: Simon‑RO TC‑4792, '
                      . 'serie 4900297431, capacidad máxima 47,000 lb (21.3 t) a 5 ft de radio con pluma de 29 ft. '
                      . 'Pluma de 29 a 92 ft. Montada en Peterbilt, unidad 04. '
                      . 'La prueba de carga ya viene llena: SIN CARGA en la configuración máxima '
                      . '—pluma 92 ft (28.04 m) a 80 ft (24.38 m) de radio— y CON CARGA a 71 ft '
                      . '(21.64 m) de pluma y 50 ft (15.24 m) de radio, donde la tabla marca 45° y 3,725 lb: '
                      . 'las 1.5 t de prueba son el 88.8% de ese valor. Los campos van en metros. '
                      . 'Coteja los números contra la tabla del equipo antes de la maniobra y marca tú el resultado.',
    ];

    public function __construct(PDO $pdo) {
        $this->pdo = $pdo;
        $this->precargarInspecciones();
    }

    /**
     * Deja la inspección preparada, una sola vez por base.
     *
     * Si la cuenta de Michel no aparece —o hay más de una que podría ser— o el
     * tipo de equipo todavía no está sembrado, no hace nada y no se marca: en
     * la primera petición de una instalación nueva esta clase se construye
     * antes que Admin, así que el tipo aún no existe y conviene reintentarlo en
     * la siguiente.
     */
    private function precargarInspecciones(): void {
        foreach (self::PRECARGAS as $cfg) $this->precargarUna($cfg);
        $this->completarPrecarga21LC660();
    }

    /**
     * La 21LC660 se publicó primero sin capacidad y pudo haberse creado así
     * en el perfil de Marcos antes de que llegara el dato (48 t). Si el
     * borrador sigue esperando y sin capacidad, se completa, junto con su
     * nota. Si Marcos ya la envió, no se toca: lo que capturó él manda.
     */
    private function completarPrecarga21LC660(): void {
        $cfg = self::PRECARGA_TORRE_21LC660;
        try {
            $ya = $this->pdo->prepare("SELECT 1 FROM maquinaria_tipos_seed WHERE clave = ?");
            $ya->execute(['precarga_torre_21lc660_capacidad']);
            if ($ya->fetch()) return;
            $nota = $this->tieneNotaBorrador() ? ', nota_borrador = ?' : '';
            $args = [$cfg['capacidad']];
            if ($nota) $args[] = $cfg['nota'];
            $args = array_merge($args, [self::BORRADOR, $cfg['modelo'], $cfg['serie']]);
            $this->pdo->prepare(
                "UPDATE equipos SET capacidad = ?{$nota}
                 WHERE estado = ? AND modelo = ? AND serie = ? AND (capacidad IS NULL OR capacidad = '')"
            )->execute($args);
            $this->pdo->prepare("INSERT INTO maquinaria_tipos_seed (clave) VALUES (?)")
                      ->execute(['precarga_torre_21lc660_capacidad']);
        } catch (\Throwable $e) {
            error_log('[Inspecciones] capacidad 21LC660: ' . $e->getMessage());
        }
    }

    private function precargarUna(array $cfg): void {
        try {
            $this->pdo->exec(
                "CREATE TABLE IF NOT EXISTS maquinaria_tipos_seed (
                   clave    VARCHAR(40) NOT NULL PRIMARY KEY,
                   aplicado TIMESTAMP DEFAULT CURRENT_TIMESTAMP
                 ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
            );
            $ya = $this->pdo->prepare("SELECT 1 FROM maquinaria_tipos_seed WHERE clave = ?");
            $ya->execute([$cfg['clave']]);
            if ($ya->fetch()) return;

            $usuario = cuentaInspectorPorNombre($this->pdo, $cfg['busca']);
            if ($usuario === null) return;

            $t = $this->pdo->prepare("SELECT 1 FROM maquinaria_tipos WHERE UPPER(TRIM(nombre)) = ? LIMIT 1");
            $t->execute([$cfg['maquinaria']]);
            if (!$t->fetchColumn()) return;

            // Sin fotos se vale (el inspector las toma); con carpeta, que exista.
            if ($cfg['fotos'] !== '' && !is_dir(__DIR__ . '/../' . $cfg['fotos'])) {
                error_log('[Inspecciones] precarga: no están las fotos en ' . $cfg['fotos']);
                return;
            }

            $this->ensureNotaBorrador();
            // La fecha de la inspección si ya se hizo (nunca a futuro); si no, hoy.
            $fecha = self::fechaPasada((string)($cfg['fecha'] ?? '')) ?? date('Y-m-d');
            $cols = "cliente, maquinaria, marca, modelo, serie, id_equipo, capacidad,
                     fecha_inspeccion, evidencia_url, estado, inspector";
            $vals = "?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?";
            $args = [
                $cfg['cliente'], $cfg['maquinaria'], $cfg['marca'], $cfg['modelo'], $cfg['serie'],
                $cfg['id_equipo'], $cfg['capacidad'], $fecha, $cfg['fotos'], self::BORRADOR, $usuario,
            ];
            // Comentarios internos para Calidad que ya trae la precarga (p. ej. la placa QR pegada)
            if (!empty($cfg['comentarios'])) {
                try { $this->pdo->exec("ALTER TABLE equipos ADD COLUMN IF NOT EXISTS comentarios_inspector TEXT NULL"); }
                catch (\Throwable $e) { /* ya existe o no aplica */ }
                $cols .= ", comentarios_inspector";
                $vals .= ", ?";
                $args[] = $cfg['comentarios'];
            }
            if (!empty($cfg['prueba_carga'])) {
                try { $this->pdo->exec("ALTER TABLE equipos ADD COLUMN IF NOT EXISTS prueba_carga JSON NULL"); }
                catch (\Throwable $e) { /* ya existe o el motor no lo admite */ }
                $cols .= ", prueba_carga";
                $vals .= ", ?";
                $args[] = json_encode($cfg['prueba_carga'], JSON_UNESCAPED_UNICODE);
            }
            if ($this->tieneNotaBorrador()) {
                $cols .= ", nota_borrador";
                $vals .= ", ?";
                $args[] = $cfg['nota'];
            }
            $this->pdo->prepare("INSERT INTO equipos ($cols) VALUES ($vals)")->execute($args);

            $this->pdo->prepare("INSERT INTO maquinaria_tipos_seed (clave) VALUES (?)")->execute([$cfg['clave']]);
            error_log('[Inspecciones] precarga ' . $cfg['clave'] . ': inspección preparada para ' . $usuario);
        } catch (\Throwable $e) {
            error_log('[Inspecciones] precarga ' . ($cfg['clave'] ?? '?') . ': ' . $e->getMessage());
        }
    }

    /** 'AAAA-MM-DD' si es una fecha válida de hoy o de los últimos 60 días; si no, null. */
    private static function fechaPasada(string $f): ?string {
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $f)) return null;
        $t = strtotime($f . ' 00:00:00');
        if ($t === false || date('Y-m-d', $t) !== $f) return null;
        if ($f > date('Y-m-d') || $t < strtotime('-60 days', strtotime(date('Y-m-d')))) return null;
        return $f;
    }

    /** Nota que la precarga le deja al inspector. Sólo la usan los borradores. */
    private function ensureNotaBorrador(): void {
        try {
            if (!columnaExiste($this->pdo, 'equipos', 'nota_borrador')) {
                $this->pdo->exec("ALTER TABLE equipos ADD COLUMN nota_borrador TEXT NULL");
            }
        } catch (\Throwable $e) {
            error_log('[Inspecciones] columna nota_borrador: ' . $e->getMessage());
        }
    }

    private function tieneNotaBorrador(): bool {
        try { return columnaExiste($this->pdo, 'equipos', 'nota_borrador'); }
        catch (\Throwable $e) { return false; }
    }

    /**
     * La inspección preparada que espera a este inspector, con sus fotos, o
     * null si no tiene ninguna. Se entregan las URL de las fotos, no su
     * contenido: el navegador las baja como cualquier imagen.
     */
    public function inspeccionPreparada(string $usuario, int $id = 0): array {
        $nota = $this->tieneNotaBorrador() ? 'nota_borrador AS nota' : "'' AS nota";
        try { $coment = columnaExiste($this->pdo, 'equipos', 'comentarios_inspector') ? 'comentarios_inspector AS comentarios' : "'' AS comentarios"; }
        catch (\Throwable $e) { $coment = "'' AS comentarios"; }
        try {
            $st = $this->pdo->prepare(
                "SELECT id, cliente, maquinaria, marca, modelo, serie, id_equipo, capacidad,
                        correo, direccion, coords_inspeccion, evidencia_url, prueba_carga, {$nota}, {$coment},
                        IF(fecha_inspeccion < DATE(marca_temporal), DATE_FORMAT(fecha_inspeccion, '%d/%m/%Y'), '') AS fecha
                 FROM equipos
                 WHERE inspector = ? AND estado = ?" . ($id > 0 ? " AND id = ?" : "") . "
                 ORDER BY id LIMIT 1"
            );
            // Con varias esperando, el inspector elige cuál abrir (sólo de las suyas)
            $st->execute($id > 0 ? [$usuario, self::BORRADOR, $id] : [$usuario, self::BORRADOR]);
            $fila = $st->fetch();
        } catch (\Throwable $e) {
            error_log('[Inspecciones] inspeccionPreparada: ' . $e->getMessage());
            return ['status' => 'success', 'data' => null];
        }
        if (!$fila) return ['status' => 'success', 'data' => null];

        $fila['fotos'] = $this->fotosDeCarpeta((string)$fila['evidencia_url']);
        $fila['prueba_carga'] = !empty($fila['prueba_carga'])
            ? (json_decode((string)$fila['prueba_carga'], true) ?: null) : null;

        // Cuántas esperan en total: con más de una, el aviso lo dice y el
        // inspector no se queda pensando que sólo había ésta.
        // Todas las que esperan, para que el inspector elija por cuál empezar
        try {
            $c = $this->pdo->prepare(
                "SELECT id, maquinaria, marca, modelo, serie,
                        IF(fecha_inspeccion < DATE(marca_temporal), DATE_FORMAT(fecha_inspeccion, '%d/%m/%Y'), '') AS fecha
                 FROM equipos WHERE inspector = ? AND estado = ? ORDER BY id"
            );
            $c->execute([$usuario, self::BORRADOR]);
            $lista = $c->fetchAll();
            $pendientes = count($lista) ?: 1;
        } catch (\Throwable $e) { $lista = []; $pendientes = 1; }

        return ['status' => 'success', 'data' => $fila, 'pendientes' => $pendientes, 'lista' => $lista];
    }

    /** URL de las imágenes que hay en una carpeta de evidencia, en orden. */
    private function fotosDeCarpeta(string $url): array {
        $url = trim($url);
        if ($url === '') return [];
        $dir = str_starts_with($url, UPLOAD_URL)
            ? UPLOAD_DIR . substr($url, strlen(UPLOAD_URL))
            : __DIR__ . '/../' . $url;
        $dir = rtrim($dir, '/') . '/';
        if (!is_dir($dir)) return [];

        $fotos = [];
        foreach (glob($dir . '*.{jpg,jpeg,png,webp,JPG,JPEG,PNG,WEBP}', GLOB_BRACE) ?: [] as $ruta) {
            $fotos[] = rtrim($url, '/') . '/' . basename($ruta);
        }
        sort($fotos, SORT_NATURAL | SORT_FLAG_CASE);
        return $fotos;
    }

    /**
     * Da por enviada la inspección preparada: una vez guardada como inspección
     * normal —con su folio y sus fotos en su propia carpeta— el borrador ya no
     * tiene nada que aportar. Sólo se borra el del propio inspector.
     */
    private function cerrarBorrador(int $id, string $usuario): void {
        if ($id <= 0) return;
        try {
            $this->pdo->prepare(
                "DELETE FROM equipos WHERE id = ? AND inspector = ? AND estado = ?"
            )->execute([$id, $usuario, self::BORRADOR]);
        } catch (\Throwable $e) {
            error_log('[Inspecciones] cerrarBorrador: ' . $e->getMessage());
        }
    }

    // ── Opciones de maquinaria ─────────────────────────────
    public function obtenerOpcionesMaquinaria(): array {
        $stmt = $this->pdo->query("SELECT nombre, clave_drive AS idPlantilla, plantilla_dict_html FROM maquinaria_tipos ORDER BY id");
        $tipos = $stmt->fetchAll();
        /* «GRÚA TORRE» a secas se quedó para lo ya capturado. Si ya existen sus
           variantes (flat-top, punta de martillo, abatible, autodesplegable),
           una inspección nueva se levanta con la que corresponde: cada una
           tiene su propia lista y su propia prueba de carga. */
        $norm = fn($n) => strtoupper(trim(strtr((string)$n, ['Ú' => 'U', 'ú' => 'U'])));
        $hayVariantes = false;
        foreach ($tipos as $t) {
            if (str_starts_with($norm($t['nombre']), 'GRUA TORRE ')) { $hayVariantes = true; break; }
        }
        if ($hayVariantes) {
            $tipos = array_values(array_filter($tipos, fn($t) => $norm($t['nombre']) !== 'GRUA TORRE'));
        }
        return $tipos;
    }

    // ── Checklist por tipo de equipo ───────────────────────
    public function obtenerChecklistPorEquipo(string $nombreEquipo): array {
        if (!$nombreEquipo) return [];

        $stmt = $this->pdo->prepare(
            "SELECT ci.tag, ci.descripcion AS pregunta, ci.seccion,
                    COALESCE(cs.nombre, ci.seccion) AS seccion_nombre,
                    COALESCE(cs.orden, 0) AS seccion_orden
             FROM checklist_items ci
             INNER JOIN maquinaria_tipos mt ON mt.id = ci.maquinaria_tipo_id
             LEFT JOIN checklist_secciones cs ON cs.maquinaria_tipo_id = mt.id
                 AND cs.codigo = ci.seccion
             WHERE mt.nombre = ?
             ORDER BY cs.orden, ci.orden"
        );
        $stmt->execute([trim($nombreEquipo)]);
        return $stmt->fetchAll();
    }

    // ── Guardar inspección desde la web ───────────────────

    /** Roles que registran inspecciones: los mismos de la captura en campo del
     *  enrutador (R_CAMPO), revisados también aquí por si la clase se usa desde
     *  otra ruta. */
    private const ROLES_CAPTURA = ['INSPECTOR', 'CALIDAD', 'ADMIN'];

    /** Fotos por inspección: la pantalla deja 9; esto es el tope de lo que se acepta. */
    private const FOTOS_MAX      = 40;
    private const FOTO_MAX_BYTES = 12 * 1024 * 1024;

    /**
     * Anchos que necesitan los datos del equipo. El correo guarda varios
     * separados por coma (cuatro ya no cabían en 150) y la capacidad se
     * escribe con unidades y equivalencias («18 TON (36,000 LB)…»). La
     * capacidad no pasa de 100 porque se copia tal cual a cliente_equipos,
     * que es VARCHAR(100).
     */
    private const ANCHOS_EQUIPO = ['correo' => 500, 'capacidad' => 100];

    /**
     * Columnas que el guardado llena y que una base vieja puede no tener.
     * Antes se agregaban con un ALTER suelto a media inspección; ahora van
     * con los demás cambios de asegurarEsquemaGuardado, con la espera corta.
     * Si la columna ya existe, el ALTER ni se intenta.
     */
    private const COLUMNAS_EQUIPO_GUARDADO = [
        'prueba_carga'          => 'JSON NULL',
        'horquillas'            => 'JSON NULL',
        'comentarios_inspector' => 'TEXT NULL',
        'prueba_hidrostatica'   => 'JSON NULL',
    ];

    /**
     * Segundos sin volver a intentar los ALTER de equipos después de uno que
     * no entró (casi siempre porque otra conexión tenía la tabla ocupada).
     * Sin la pausa, cada envío de cada inspector volvería a formar la fila de
     * espera de cinco segundos sobre la tabla.
     */
    private const PAUSA_TRAS_FALLO_DDL = 120;

    /** Columnas de equipos con su ancho real, leído una vez por petición. */
    private ?array $anchosEquipos = null;
    private bool $conIdEnvio = false;

    /**
     * Deja la tabla lista para lo que el guardado necesita: la columna del
     * identificador de envío (con llave única, que es la que impide guardar
     * dos veces la misma inspección) y los anchos de ANCHOS_EQUIPO. Sólo
     * agranda; nunca achica una columna. Si la base no deja cambiar la tabla,
     * se sigue con lo que hay y los largos se validan contra el ancho real.
     */
    private function asegurarEsquemaGuardado(): void {
        if ($this->anchosEquipos !== null) return;
        $this->anchosEquipos = [];
        try {
            $leer = function (): array {
                $st = $this->pdo->query(
                    "SELECT COLUMN_NAME, DATA_TYPE, CHARACTER_MAXIMUM_LENGTH, IS_NULLABLE
                     FROM information_schema.COLUMNS
                     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'equipos'"
                );
                $cols = [];
                foreach ($st->fetchAll(PDO::FETCH_ASSOC) as $c) $cols[strtolower($c['COLUMN_NAME'])] = $c;
                return $cols;
            };
            $cols = $leer();
            // Cada cambio por separado: si uno no se puede, los demás sí entran.
            $cambios = [];
            if (!isset($cols['id_envio'])) {
                $cambios[] = "ADD COLUMN id_envio VARCHAR(64) NULL DEFAULT NULL, ADD UNIQUE KEY uq_equipos_id_envio (id_envio)";
            }
            foreach (self::ANCHOS_EQUIPO as $col => $ancho) {
                $c = $cols[$col] ?? null;
                if ($c && in_array(strtolower((string)$c['DATA_TYPE']), ['varchar', 'char'], true)
                       && (int)$c['CHARACTER_MAXIMUM_LENGTH'] < $ancho) {
                    $cambios[] = "MODIFY `{$col}` VARCHAR({$ancho}) "
                               . ($c['IS_NULLABLE'] === 'YES' ? 'NULL DEFAULT NULL' : "NOT NULL DEFAULT ''");
                }
            }
            foreach (self::COLUMNAS_EQUIPO_GUARDADO as $col => $tipo) {
                if (!isset($cols[$col])) $cambios[] = "ADD COLUMN IF NOT EXISTS `{$col}` {$tipo}";
            }
            if ($cambios) {
                $marca = self::marcaFalloDdl();
                $mt = ($marca !== '' && is_file($marca)) ? @filemtime($marca) : false;
                if ($mt !== false && time() - $mt < self::PAUSA_TRAS_FALLO_DDL) {
                    // Hace poco no se pudo: se guarda con lo que hay y se
                    // reintenta pasada la pausa.
                    $cambios = [];
                }
            }
            if ($cambios) {
                /* Un ALTER espera a que nadie más use la tabla (bloqueo de
                   metadatos), y mientras espera, toda consulta nueva a equipos
                   se forma detrás de él. MariaDB espera hasta 86400 s por
                   omisión: un listado largo o una transacción sin cerrar
                   congelaba la tabla entera. Con cinco segundos el ALTER se
                   rinde, la inspección se guarda con lo que hay y se reintenta
                   más tarde. Igual que conEsperaCorta en Accesorios y Arneses. */
                $fallo = false;
                $this->conEsperaCorta(function () use ($cambios, &$fallo): void {
                    foreach ($cambios as $cambio) {
                        try {
                            $this->pdo->exec("ALTER TABLE equipos " . $cambio);
                        } catch (\Throwable $e) {
                            $fallo = true;
                            error_log('[Inspecciones] no se pudo ajustar equipos (' . $cambio . '): ' . $e->getMessage());
                            // Tabla ocupada (1205): los demás ALTER esperarían
                            // lo mismo, cinco segundos cada uno. Se deja para
                            // después de la pausa.
                            if ($e instanceof \PDOException && (int)($e->errorInfo[1] ?? 0) === 1205) break;
                        }
                    }
                });
                $marca = self::marcaFalloDdl();
                if ($marca !== '') {
                    if ($fallo) @touch($marca);
                    elseif (is_file($marca)) @unlink($marca);
                }
                $cols = $leer();
            }
            foreach ($cols as $nombre => $c) {
                if ($c['CHARACTER_MAXIMUM_LENGTH'] !== null) $this->anchosEquipos[$nombre] = (int)$c['CHARACTER_MAXIMUM_LENGTH'];
            }
            $this->conIdEnvio = isset($cols['id_envio']);
        } catch (\Throwable $e) {
            error_log('[Inspecciones] esquema de equipos: ' . $e->getMessage());
        }
    }

    /**
     * Archivo cuya fecha marca el último ALTER de equipos que no entró, para
     * respetar PAUSA_TRAS_FALLO_DDL entre peticiones. Uno por base, en la
     * carpeta temporal del servidor. Cadena vacía si no hay dónde escribir.
     */
    private static function marcaFalloDdl(): string {
        $dir = sys_get_temp_dir();
        if ($dir === '' || !is_dir($dir) || !is_writable($dir)) return '';
        $base = (defined('DB_HOST') ? DB_HOST : '') . '|' . (defined('DB_NAME') ? DB_NAME : '');
        return rtrim($dir, '/\\') . '/avba_equipos_ddl_' . md5($base) . '.fallo';
    }

    /**
     * Corre $fn con lock_wait_timeout (bloqueo de metadatos, el de los ALTER)
     * e innodb_lock_wait_timeout en 5 s, y deja los valores como estaban.
     * Mismo patrón que Accesorios::conEsperaCorta.
     */
    private function conEsperaCorta(callable $fn) {
        $previo = null;
        try {
            $previo = $this->pdo->query("SELECT @@SESSION.lock_wait_timeout")->fetchColumn();
            $this->pdo->exec("SET SESSION lock_wait_timeout = 5");
        } catch (\Throwable $e) { $previo = null; }
        $previoFilas = null;
        try {
            $previoFilas = $this->pdo->query("SELECT @@SESSION.innodb_lock_wait_timeout")->fetchColumn();
            $this->pdo->exec("SET SESSION innodb_lock_wait_timeout = 5");
        } catch (\Throwable $e) { $previoFilas = null; }
        try {
            return $fn();
        } finally {
            if ($previo !== null && $previo !== false) {
                try { $this->pdo->exec("SET SESSION lock_wait_timeout = " . (int)$previo); }
                catch (\Throwable $e) { /* la conexión se cierra al terminar la petición */ }
            }
            if ($previoFilas !== null && $previoFilas !== false) {
                try { $this->pdo->exec("SET SESSION innodb_lock_wait_timeout = " . (int)$previoFilas); }
                catch (\Throwable $e) { /* ídem */ }
            }
        }
    }

    /**
     * Revisa que cada dato quepa en su columna. Antes un dato largo (cuatro
     * correos, una capacidad con su equivalencia) llegaba al INSERT y la base
     * contestaba con un error de SQL que el inspector no podía entender, y
     * que en la cola sin señal se repetía para siempre.
     */
    private function datoDemasiadoLargo(array $campos): ?string {
        foreach ($campos as $col => [$etiqueta, $valor, $porOmision]) {
            if ($valor === null || $valor === '') continue;
            $max = $this->anchosEquipos[$col] ?? $porOmision;
            $largo = mb_strlen((string)$valor, 'UTF-8');
            if ($largo > $max) {
                return "{$etiqueta} tiene {$largo} caracteres y el máximo es {$max}. "
                     . 'Revisa ese dato y vuelve a enviar la inspección.';
            }
        }
        return null;
    }

    /**
     * ¿Se puede guardar este tipo de maquinaria? Se guarda tal cual (sólo en
     * mayúsculas) y sale en las listas de Calidad, Certificaciones y el
     * portal. Esas pantallas ya lo escapan; por si alguna no lo hiciera, aquí
     * no entra un tipo con signos de HTML (< > " ' ` &), con los que se arma
     * código aunque vaya en mayúsculas (&#99;…), salvo que sea un nombre del
     * catálogo: a ése lo da de alta administración y se acepta como está.
     * Un tipo que no está en el catálogo pero no trae esos signos se sigue
     * aceptando como antes: una inspección capturada sin señal con un tipo
     * que después se renombró no debe quedarse rechazada en la cola.
     */
    private function maquinariaAceptable(string $maquinaria): bool {
        if (!preg_match('/[<>"\'`&]/u', $maquinaria)) return true;
        try {
            $t = $this->pdo->prepare("SELECT 1 FROM maquinaria_tipos WHERE UPPER(TRIM(nombre)) = ? LIMIT 1");
            $t->execute([$maquinaria]);
            return (bool)$t->fetchColumn();
        } catch (\Throwable $e) {
            // Sin catálogo no hay cómo confirmarlo: con esos signos no entra.
            error_log('[Inspecciones] catálogo de maquinaria: ' . $e->getMessage());
            return false;
        }
    }

    /** ¿La cuenta puede registrar inspecciones? */
    private function puedeRegistrar(string $usuario): bool {
        if ($usuario === '') return false;
        $u = null;
        foreach (["SELECT rol, roles_extra FROM usuarios WHERE usuario = ? AND activo = 1 LIMIT 1",
                  // Base sin la columna de roles adicionales: sólo el principal
                  "SELECT rol FROM usuarios WHERE usuario = ? AND activo = 1 LIMIT 1"] as $sql) {
            try {
                $st = $this->pdo->prepare($sql);
                $st->execute([$usuario]);
                $u = $st->fetch(PDO::FETCH_ASSOC) ?: null;
                break;
            } catch (\Throwable $e) { /* se intenta la consulta sencilla */ }
        }
        if (!$u) return false;
        // resolverRolActivo ya descarta los roles adicionales de una cuenta de
        // cliente, participante o caseta.
        $roles = resolverRolActivo($u)['roles'] ?? [];
        return (bool)array_intersect($roles, self::ROLES_CAPTURA);
    }

    /** El identificador de envío, sólo si tiene la forma de los que genera el teléfono. */
    private static function limpiarIdEnvio($v): string {
        $v = trim((string)$v);
        return preg_match('/^[A-Za-z0-9-]{16,64}$/', $v) ? $v : '';
    }

    /**
     * La inspección que ya se guardó con este identificador de envío.
     * null: no hay ninguna. false: el id ya lo tiene una inspección de otra
     * cuenta u otro equipo; eso no es un reintento y el id no se usa.
     */
    private function inspeccionPorIdEnvio(string $idEnvio, string $usuario, string $serie) {
        if ($idEnvio === '' || !$this->conIdEnvio) return null;
        $st = $this->pdo->prepare(
            "SELECT id, control, evidencia_url, reporte_url, inspector, serie FROM equipos WHERE id_envio = ? LIMIT 1"
        );
        $st->execute([$idEnvio]);
        $f = $st->fetch(PDO::FETCH_ASSOC);
        if (!$f) return null;
        if (strcasecmp((string)$f['inspector'], $usuario) !== 0 || (string)$f['serie'] !== $serie) return false;
        return $f;
    }

    /** Respuesta para un envío que ya se había guardado: el mismo folio, nada nuevo. */
    private function respuestaYaRegistrada(array $f): array {
        error_log("[Inspecciones] envío repetido de la inspección {$f['id']} (folio {$f['control']}): no se guardó otra vez");
        return [
            'status'        => 'success',
            'message'       => 'Esta inspección ya estaba registrada; no se guardó otra vez.',
            'control'       => $f['control'],
            'url'           => $f['evidencia_url'] ?? '',
            'reporte_url'   => $f['reporte_url'] ?? null,
            'reporte_error' => null,
            'duplicado'     => true,
        ];
    }

    /** ¿Es un choque con una llave única (MySQL 1062)? */
    private static function esDuplicado(\Throwable $e): bool {
        return $e instanceof \PDOException
            && ((int)($e->errorInfo[1] ?? 0) === 1062
                || ((string)$e->getCode() === '23000' && stripos($e->getMessage(), 'duplicate') !== false));
    }

    /** «lat,lng» si las coordenadas tienen esa forma; '' si no (sin punto). */
    private static function coordsValidas($v): string {
        $v = trim((string)$v);
        if (!preg_match('/^(-?\d{1,3}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)$/', $v, $m)) return '';
        if (abs((float)$m[1]) > 90 || abs((float)$m[2]) > 180) return '';
        return mb_substr($m[1], 0, 28) . ',' . mb_substr($m[2], 0, 28);
    }

    public function guardarInspeccion(array $payload, string $usuarioActual, bool $puedeCambiarFecha = false): array {
        $rutaFotos = '';   // carpeta creada en esta petición: se quita si algo falla
        try {
            // La ruta acepta cualquier sesión válida: aquí se revisa que la
            // cuenta sea de las que inspeccionan. Antes una cuenta de cliente o
            // de la caseta podía dar de alta inspecciones (y subir archivos).
            if (!$this->puedeRegistrar($usuarioActual)) {
                return ['status' => 'error', 'message' => 'Tu cuenta no tiene permiso para registrar inspecciones.'];
            }

            $info      = $payload['info']      ?? $payload;
            $checklist = $payload['checklist'] ?? [];
            $fotos     = $payload['fotos']     ?? [];
            if (!is_array($info))      $info = [];
            if (!is_array($checklist)) $checklist = [];
            if (!is_array($fotos))     $fotos = [];

            // Campos requeridos — todo en mayúsculas antes de guardar
            // textoEstandar(): mayúsculas sin acentos ni símbolos (strtoupper()
            // dejaba "ZúñIGA"). El tipo de maquinaria es el nombre del catálogo
            // —con él se buscan plantilla, checklist y normas—: sólo mayúsculas.
            $cliente    = textoEstandar($info['cliente']    ?? '');
            $serie      = textoEstandar($info['serie']      ?? '');
            $maquinaria = mb_strtoupper(trim((string)($info['maquinaria'] ?? '')), 'UTF-8');

            if (!$cliente || !$serie || !$maquinaria) {
                return ['status' => 'error', 'message' => 'cliente, serie y maquinaria son requeridos.'];
            }

            $this->asegurarEsquemaGuardado();

            /* Envío repetido de la misma inspección: la respuesta del primero se
               perdió (corte de señal a media respuesta) y el teléfono la volvió
               a mandar desde la cola. Se contesta con el folio que ya tiene en
               vez de registrarla dos veces. */
            $idEnvio = self::limpiarIdEnvio($payload['id_envio'] ?? '');
            if ($idEnvio !== '') {
                $previo = $this->inspeccionPorIdEnvio($idEnvio, $usuarioActual, $serie);
                if ($previo === false) {
                    error_log("[Inspecciones] id de envío $idEnvio ya usado por otra inspección; se guarda como nueva");
                    $idEnvio = '';
                } elseif ($previo) {
                    return $this->respuestaYaRegistrada($previo);
                }
            }

            $u = fn($v) => $v !== null && $v !== '' ? textoEstandar($v) : null;
            $marca     = $u($info['marca']      ?? '');
            $modelo    = $u($info['modelo']     ?? '');
            $idEquipo  = $u($info['id_cliente'] ?? '');
            $capacidad = $u($info['capacidad']  ?? '');
            $correo    = $this->normalizarEmails((string)($info['email_cliente'] ?? '')) ?: null;

            // Va después de revisar el envío repetido: si la primera vez sí se
            // guardó, el reintento recibe su folio y no un rechazo.
            if (!$this->maquinariaAceptable($maquinaria)) {
                return ['status' => 'error', 'message' =>
                    'El tipo de maquinaria no es válido: no puede llevar los signos < > " \' ` &. '
                    . 'Elígelo de la lista del paso 1 y vuelve a enviar la inspección.'];
            }

            $largo = $this->datoDemasiadoLargo([
                'cliente'    => ['El nombre del cliente', $cliente, 150],
                'maquinaria' => ['El tipo de maquinaria', $maquinaria, 150],
                'marca'      => ['La marca', $marca, 100],
                'modelo'     => ['El modelo', $modelo, 100],
                'serie'      => ['El número de serie', $serie, 100],
                'id_equipo'  => ['El ID del equipo', $idEquipo, 50],
                'capacidad'  => ['La capacidad', $capacidad, 80],
                'correo'     => ['La lista de correos', $correo, 150],
            ]);
            if ($largo !== null) return ['status' => 'error', 'message' => $largo];

            // Fecha de la inspección: hoy, salvo que sea una inspección preparada
            // con la fecha en que ya se hizo (de los últimos 60 días). Sólo cuenta
            // si es anterior al día en que se preparó: una precarga sin fecha
            // nace con la de ese día y debe enviarse con la del envío.
            $fechaInsp = date('Y-m-d');
            $borradorId = (int)($payload['borrador_id'] ?? 0);
            if ($borradorId > 0) {
                try {
                    $bf = $this->pdo->prepare("SELECT IF(fecha_inspeccion < DATE(marca_temporal), fecha_inspeccion, NULL)
                                               FROM equipos WHERE id = ? AND inspector = ? AND estado = ?");
                    $bf->execute([$borradorId, $usuarioActual, self::BORRADOR]);
                    $fechaInsp = self::fechaPasada((string)($bf->fetchColumn() ?: '')) ?? $fechaInsp;
                } catch (\Throwable $e) { /* se queda la de hoy */ }
            }

            /* Capturada sin señal: la cola del teléfono manda el día en que se
               capturó. La inspección se hizo ese día, no el día en que por fin
               llegó. Sólo de hoy o de hasta 3 días atrás (nunca a futuro): el
               reloj del teléfono no es de fiar y la cola no tarda más que eso. */
            $fechaCaptura = null;
            $capturadoEn  = trim((string)($payload['capturado_en'] ?? ''));
            if ($capturadoEn !== '' && preg_match('/^\d{4}-\d{2}-\d{2}$/', $capturadoEn)) {
                $t   = strtotime($capturadoEn . ' 00:00:00');
                $hoy = date('Y-m-d');
                if ($t !== false && date('Y-m-d', $t) === $capturadoEn && $capturadoEn < $hoy
                    && $capturadoEn >= date('Y-m-d', strtotime('-3 days', strtotime($hoy)))
                    && $fechaInsp === $hoy) {
                    $fechaCaptura = $capturadoEn;
                    $fechaInsp    = $capturadoEn;
                }
            }

            // Quien además tiene Calidad, Certificaciones o Admin puede poner la
            // fecha en que de verdad se hizo: hoy o antes (hasta un año), nunca
            // a futuro. A los demás se les ignora y se queda la de arriba.
            $fechaPedida = trim((string)($info['fecha_inspeccion'] ?? ''));
            if ($puedeCambiarFecha && $fechaPedida !== '') {
                $t = preg_match('/^\d{4}-\d{2}-\d{2}$/', $fechaPedida) ? strtotime($fechaPedida . ' 00:00:00') : false;
                if ($t === false || date('Y-m-d', $t) !== $fechaPedida) {
                    return ['status' => 'error', 'message' => 'La fecha de inspección no es válida.'];
                }
                if ($fechaPedida > date('Y-m-d')) {
                    return ['status' => 'error', 'message' => 'La fecha de inspección no puede ser posterior a hoy.'];
                }
                if ($t < strtotime('-1 year', strtotime(date('Y-m-d')))) {
                    return ['status' => 'error', 'message' => 'La fecha de inspección no puede tener más de un año.'];
                }
                if ($fechaPedida !== $fechaInsp) {
                    error_log("[Inspecciones] $usuarioActual puso la fecha de inspección $fechaPedida (serie $serie)");
                }
                $fechaInsp = $fechaPedida;
                if ($fechaCaptura !== null && $fechaCaptura !== $fechaInsp) $fechaCaptura = null;
            }

            // Las columnas prueba_carga, horquillas, comentarios_inspector y
            // prueba_hidrostatica las agrega asegurarEsquemaGuardado (arriba,
            // antes de la transacción: en MySQL un ALTER confirma lo que
            // hubiera abierto) con la espera corta de bloqueo.

            $pruebaCargaJson = null;
            if (!empty($payload['prueba_carga']) && is_array($payload['prueba_carga'])) {
                $pc = $payload['prueba_carga'];
                /* Grúa torre: la altura bajo gancho se MIDE y, en la abatible, el
                   ángulo se lee del indicador. Aquí se recalculaban los dos con el
                   triángulo de grúa móvil para TODAS las plantillas, y lo medido se
                   perdía al enviar: una flat-top con pluma de 50 m y el carro a
                   32.6 m quedaba con 37.91 m y 49.3°, y con el carro en la punta,
                   con altura 0. Calidad ya no lo hace (Calidad::actualizarCalidad);
                   aquí tampoco. En pluma horizontal no hay ángulo. */
                $plantillaPc = (string)($pc['plantilla'] ?? '');
                $esTorre     = str_starts_with($plantillaPc, 'dictamen_grua_torre');
                $esAbatible  = $plantillaPc === 'dictamen_grua_torre_abatible.html';
                // Sólo en grúa móvil y sobre orugas el ángulo y la altura salen
                // del triángulo; en las demás plantillas se capturan a mano.
                $calculaGeo  = in_array($plantillaPc, ['dictamen_preview.html', 'dictamen_grua_oruga.html'], true);

                /* La prueba tiene que ser de la plantilla del tipo de equipo que
                   se registra. Si el inspector la capturó para una grúa y luego
                   cambió el tipo, llegaba igual y salía en el dictamen de otro
                   equipo. Un tipo que no está en el catálogo no se puede revisar:
                   se deja como viene. */
                $plantillaTipo = null;
                try {
                    $st = $this->pdo->prepare("SELECT plantilla_dict_html FROM maquinaria_tipos WHERE nombre = ? LIMIT 1");
                    $st->execute([$maquinaria]);
                    $v = $st->fetchColumn();
                    if ($v !== false) $plantillaTipo = (string)$v;
                } catch (\Throwable $e) { /* sin catálogo: no se revisa */ }

                if ($plantillaTipo !== null && $plantillaPc !== '' && $plantillaPc !== $plantillaTipo) {
                    error_log("[Inspecciones] prueba de carga de $plantillaPc descartada: el tipo $maquinaria usa '" . $plantillaTipo . "'");
                } else {
                    // Recalcular ángulo server-side: arccos(radio/pluma) para cada fila
                    foreach ($pc as $key => &$row) {
                        if (!is_array($row)) continue;
                        if ($esTorre) {
                            if (!$esAbatible) $row['angulo'] = '';
                            continue;
                        }
                        $r = (float)($row['radio'] ?? 0);
                        $l = (float)($row['pluma'] ?? 0);
                        if ($r > 0 && $l >= $r) {
                            $row['angulo'] = round(rad2deg(acos($r / $l)), 1);
                            $row['altura'] = round(sqrt(max(0, $l * $l - $r * $r)), 2);
                        } elseif ($calculaGeo && ($l <= 0 || $r < 0 || $r > $l)) {
                            /* Sin triángulo posible (sin pluma, o el radio mayor que
                               la pluma) no hay ángulo ni altura: lo que venga ahí
                               sólo puede ser de un cálculo anterior. */
                            if (array_key_exists('angulo', $row)) $row['angulo'] = '';
                            if (array_key_exists('altura', $row)) $row['altura'] = '';
                        }
                    }
                    unset($row);
                    $pruebaCargaJson = json_encode($pc, JSON_UNESCAPED_UNICODE);
                }
            }

            $horquillasJson = null;
            if (!empty($payload['horquillas']) && is_array($payload['horquillas'])) {
                $h = $payload['horquillas'];
                $horquillasJson = json_encode([
                    'marca'          => textoEstandar($h['marca']          ?? ''),
                    'serie'          => textoEstandar($h['serie']          ?? ''),
                    'capacidad'      => textoEstandar($h['capacidad']      ?? ''),
                    'centro_gravedad' => textoEstandar($h['centro_gravedad'] ?? ''),
                ], JSON_UNESCAPED_UNICODE);
            }

            $comentarios = trim((string)($info['comentarios'] ?? ''));
            $ph = PruebaHidrostatica::normalizar($payload['prueba_hidrostatica'] ?? null);

            // Subir fotos al servidor, cada inspección en su propia carpeta
            $urlCarpeta = '';
            $fotosOmitidas = 0;
            if (!empty($fotos)) {
                $rf = $this->guardarFotos($fotos, $cliente, $serie, $fechaInsp);
                // Si la falla es del servidor (disco, permisos) va marcada como
                // reintentable: la cola del teléfono la deja pendiente en vez de
                // darla por «rechazada» cuando no hay nada que corregir.
                if (isset($rf['error'])) {
                    return ['status' => 'error', 'message' => $rf['error']]
                         + (!empty($rf['reintentable']) ? ['reintentable' => true] : []);
                }
                $urlCarpeta    = $rf['url'];
                $rutaFotos     = $rf['ruta'];
                $fotosOmitidas = $rf['omitidas'];
            }

            $coordsInsp = self::coordsValidas($info['coords_insp']  ?? '');
            $coordsEnv  = self::coordsValidas($info['coords_envio'] ?? '');

            // Si el inspector seleccionó del buscador, usar ese texto directamente.
            // Solo reverse-geocodificar cuando el pin fue arrastrado sin buscar.
            // Con el formato de los documentos: mayúsculas con acentos, sin la
            // "Región …" del mapa y el código postal como "C.P. 45659".
            $dirInspManual = formatoDireccion((string)($info['dir_insp_manual']  ?? ''));
            $dirEnvManual  = formatoDireccion((string)($info['dir_envio_manual'] ?? ''));

            $dirInsp = $dirInspManual ?: ($this->geocodificarCoordenadas($coordsInsp) ?: null);
            $dirEnv  = $dirEnvManual  ?: ($this->geocodificarCoordenadas($coordsEnv)  ?: null);

            $columnas = "marca_temporal, cliente, coords_inspeccion, maquinaria, marca, modelo, serie,
                  id_equipo, fecha_inspeccion, correo, control, evidencia_url, direccion,
                  capacidad, estado, envio_direccion, coordenadas_envio, inspector, prueba_carga,
                  horquillas";
            $marcas = "NOW(), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDIENTE', ?, ?, ?, ?, ?";
            if ($this->conIdEnvio) { $columnas .= ", id_envio"; $marcas .= ", ?"; }
            $stmt = $this->pdo->prepare("INSERT INTO equipos ({$columnas}) VALUES ({$marcas})");

            /* El folio se pide justo antes de guardar —ya con las fotos y la
               dirección listas— y el registro, sus comentarios, su prueba
               hidrostática y su checklist entran juntos o no entra nada: con el
               identificador de envío, un registro a medias se daría por bueno en
               el reintento. Si otra inspección tomó el mismo folio en ese
               instante (llave única de control), se pide otro. */
            $equipoId = 0;
            $control  = '';
            for ($intento = 1; ; $intento++) {
                $control = generarControl($this->pdo, $cliente);
                $this->pdo->beginTransaction();
                try {
                    $valores = [
                        $cliente,
                        $coordsInsp ?: null,
                        $maquinaria,
                        $marca,
                        $modelo,
                        $serie,
                        $idEquipo,
                        $fechaInsp,
                        $correo,
                        $control,
                        $urlCarpeta ?: null,
                        $dirInsp,
                        $capacidad,
                        $dirEnv,
                        $coordsEnv ?: null,
                        $usuarioActual,
                        $pruebaCargaJson,
                        $horquillasJson,
                    ];
                    if ($this->conIdEnvio) $valores[] = $idEnvio !== '' ? $idEnvio : null;
                    $stmt->execute($valores);

                    $equipoId = (int) $this->pdo->lastInsertId();

                    /* Los comentarios del inspector: la pantalla promete que los lee
                       Calidad, pero no se guardaban en ningún lado. Son internos: no
                       salen en el dictamen ni en el portal. */
                    if ($comentarios !== '') {
                        $this->pdo->prepare("UPDATE equipos SET comentarios_inspector = ? WHERE id = ?")
                            ->execute([mb_substr($comentarios, 0, 4000), $equipoId]);
                    }

                    /* Prueba hidrostática (recipientes sujetos a presión): en su propia
                       columna, normalizada aquí —factor, caída y resultado se calculan,
                       no se toman de la pantalla—. */
                    if ($ph) {
                        $this->pdo->prepare("UPDATE equipos SET prueba_hidrostatica = ? WHERE id = ?")
                            ->execute([json_encode($ph, JSON_UNESCAPED_UNICODE), $equipoId]);
                    }

                    // Guardar respuestas del checklist
                    if (!empty($checklist)) {
                        $ins = $this->pdo->prepare(
                            "INSERT INTO inspeccion_checklist (equipo_id, tag, valor)
                             VALUES (?, ?, ?)
                             ON DUPLICATE KEY UPDATE valor = VALUES(valor)"
                        );
                        foreach ($checklist as $tag => $valor) {
                            $v = strtoupper(trim((string)$valor));
                            if (!in_array($v, ['C', 'NC', 'NA'], true)) $v = null;
                            $ins->execute([$equipoId, $tag, $v]);
                        }
                    }

                    $this->pdo->commit();
                    break;
                } catch (\PDOException $e) {
                    if ($this->pdo->inTransaction()) $this->pdo->rollBack();
                    if (self::esDuplicado($e) && $idEnvio !== '' && stripos($e->getMessage(), 'id_envio') !== false) {
                        // Otra petición con este mismo envío se guardó primero.
                        $previo = $this->inspeccionPorIdEnvio($idEnvio, $usuarioActual, $serie);
                        if ($previo) {
                            $this->borrarCarpetaFotos($rutaFotos);
                            $rutaFotos = '';
                            return $this->respuestaYaRegistrada($previo);
                        }
                        $idEnvio = '';   // lo tiene otra inspección: ésta se guarda sin él
                        continue;
                    }
                    if (self::esDuplicado($e) && $intento < 4) {
                        usleep(random_int(20000, 120000));
                        continue;
                    }
                    throw $e;
                }
            }
            $rutaFotos = '';   // ya pertenece al registro guardado

            if ($fechaCaptura !== null) {
                // Queda dicho que llegó otro día: «capturada sin señal el X, recibida el Y».
                error_log("[Inspecciones] inspección $equipoId capturada sin señal el $fechaCaptura, recibida el " . date('Y-m-d'));
                try {
                    registrarHistorial($this->pdo, $usuarioActual, $equipoId, 'fecha_inspeccion', date('Y-m-d'), $fechaCaptura, 'UPDATE');
                } catch (\Throwable $e) { error_log('[Inspecciones] historial de captura sin señal: ' . $e->getMessage()); }
            }

            // Recomendaciones del inspector: lo que vio en campo y no
            // pertenece al alcance de lo que se certifica. No salen en el
            // reporte ni en el dictamen; llegan al cliente cuando
            // Certificaciones publica la documentación.
            if (!empty($payload['recomendaciones']) && class_exists('Recomendaciones')) {
                try {
                    (new Recomendaciones($this->pdo))->guardarDeInspeccion(
                        $equipoId, (array)$payload['recomendaciones'], $usuarioActual
                    );
                } catch (\Throwable $e) {
                    // Una recomendación que falle no puede tirar la inspección:
                    // el inspector está en campo y lo importante es el registro.
                    error_log('[Inspecciones] recomendaciones: ' . $e->getMessage());
                }
            }

            // Historial
            try {
                registrarHistorial($this->pdo, $usuarioActual, $equipoId, 'estado', null, 'PENDIENTE', 'INSERT');
            } catch (\Throwable $e) { error_log('[Inspecciones] historial: ' . $e->getMessage()); }

            // La inspección preparada ya cumplió: lo guardado es una inspección
            // normal, con su folio y sus fotos. Se borra después de insertar,
            // para que un fallo a medias no deje al inspector sin las dos.
            $this->cerrarBorrador($borradorId, $usuarioActual);

            // Generar reporte PDF de inspección. La inspección ya está guardada:
            // si el reporte falla, se avisa, pero el envío fue bueno.
            try {
                $reporte = ReporteInspeccion::generar($this->pdo, $equipoId, $usuarioActual);
            } catch (\Throwable $e) {
                error_log('[Inspecciones] reporte de la inspección ' . $equipoId . ': ' . $e->getMessage());
                $reporte = ['status' => 'error', 'message' => 'No se pudo generar el reporte PDF.'];
            }
            $reporteUrl  = $reporte['url'] ?? null;
            $reporteMsg  = ($reporte['status'] !== 'success') ? ($reporte['message'] ?? 'Error desconocido') : null;

            $mensaje = 'Inspección registrada correctamente.';
            if ($fotosOmitidas > 0) {
                $mensaje .= $fotosOmitidas === 1
                    ? ' Una foto no era una imagen válida y no se guardó.'
                    : " {$fotosOmitidas} fotos no eran imágenes válidas y no se guardaron.";
            }
            return [
                'status'         => 'success',
                'message'        => $mensaje,
                'control'        => $control,
                'url'            => $urlCarpeta,
                'reporte_url'    => $reporteUrl,
                'reporte_error'  => $reporteMsg,
            ];
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) {
                try { $this->pdo->rollBack(); } catch (\Throwable $e2) {}
            }
            $this->borrarCarpetaFotos($rutaFotos);
            // El detalle (SQL, rutas) va al log, no a la pantalla del inspector.
            // Es una falla del servidor, no de los datos: la cola del teléfono
            // la vuelve a intentar más tarde en vez de darla por rechazada.
            error_log('[Inspecciones] guardarInspeccion: ' . $e->getMessage());
            return ['status' => 'error', 'reintentable' => true,
                    'message' => 'No se pudo guardar la inspección por un problema del servidor. Intenta de nuevo en unos minutos.'];
        }
    }

    /**
     * Guarda las fotos de evidencia de una inspección.
     *
     * Cada inspección va en su propia carpeta, con una parte al azar en el
     * nombre: antes la carpeta era fecha_cliente_serie y los archivos
     * Evidencia_N_serie, así que dos inspecciones del mismo cliente y serie en
     * el mismo día (una reinspección, una corrección) escribían en la misma
     * carpeta y la segunda sobrescribía las fotos de la primera; además, el
     * nombre se podía adivinar. Lo que llega se revisa —tiene que ser una
     * imagen JPG, PNG o WebP de verdad, de tamaño razonable— y se vuelve a
     * codificar, como las demás imágenes que recibe el sistema.
     *
     * Si el problema es del servidor —no se puede crear la carpeta o escribir
     * una foto válida: disco lleno, permisos— no se guarda nada y el error va
     * con 'reintentable' => true: la cola del teléfono la vuelve a intentar más
     * tarde, con todas sus fotos, en vez de pedirle al inspector que corrija
     * algo que está bien (o de registrarla sin parte de la evidencia).
     *
     * @return array ['url'=>…, 'ruta'=>…, 'omitidas'=>n] o ['error'=>mensaje(, 'reintentable'=>true)]
     */
    private function guardarFotos(array $fotos, string $cliente, string $serie, string $fecha = ''): array {
        $fotos = array_values(array_filter($fotos, 'is_array'));
        if (!$fotos) return ['url' => '', 'ruta' => '', 'omitidas' => 0];
        if (count($fotos) > self::FOTOS_MAX) {
            return ['error' => 'Son demasiadas fotos para una inspección (máximo ' . self::FOTOS_MAX . ').'];
        }

        // La carpeta lleva el día de la inspección (el de captura si llegó desde
        // la cola sin señal), no el del envío.
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $fecha)) $fecha = date('Y-m-d');
        $base = substr(preg_replace('/[^a-zA-Z0-9_\-]/', '_', "{$fecha}_{$cliente}_{$serie}"), 0, 120);
        do {
            $nombreDir = $base . '_' . bin2hex(random_bytes(8));
        } while (file_exists(UPLOAD_DIR . $nombreDir));
        $rutaDir = UPLOAD_DIR . $nombreDir . '/';
        $urlDir  = UPLOAD_URL . $nombreDir . '/';
        $falloServidor = ['error' => 'No se pudo guardar la evidencia en el servidor. Intenta de nuevo en unos minutos.',
                          'reintentable' => true];
        if (!@mkdir($rutaDir, 0755, true) && !is_dir($rutaDir)) {
            error_log('[Inspecciones] no se pudo crear ' . $rutaDir);
            return $falloServidor;
        }

        $serieArchivo = preg_replace('/[^a-zA-Z0-9]/', '_', $serie);
        $tipos = [IMAGETYPE_JPEG => 'jpg', IMAGETYPE_PNG => 'png'];
        if (defined('IMAGETYPE_WEBP')) $tipos[IMAGETYPE_WEBP] = 'webp';
        $guardadas = 0;
        $omitidas  = 0;
        foreach ($fotos as $i => $foto) {
            $base64 = (string)($foto['base64'] ?? '');
            // Limpiar prefijo data:image/...;base64,
            $base64 = preg_replace('/^data:[^;,]*;base64,/', '', $base64);
            $base64 = str_replace(["\n", "\r", ' '], '', $base64);
            if ($base64 === '' || strlen($base64) > (int)ceil(self::FOTO_MAX_BYTES * 4 / 3) + 4) { $omitidas++; continue; }

            $bytes = base64_decode($base64, true);
            if ($bytes === false || $bytes === '') { $omitidas++; continue; }

            // El tipo se decide leyendo la imagen, no por lo que diga el teléfono.
            $img  = @getimagesizefromstring($bytes);
            $tipo = (int)($img[2] ?? 0);
            if (!isset($tipos[$tipo]) || (int)($img[0] ?? 0) < 1 || (int)($img[1] ?? 0) < 1) { $omitidas++; continue; }
            // Una imagen de dimensiones absurdas (la cámara del teléfono manda
            // 1400 px de ancho) agotaría la memoria al recodificarla.
            if ((int)$img[0] * (int)$img[1] > 40000000) { $omitidas++; continue; }

            $destino = $rutaDir . 'Evidencia_' . ($i + 1) . '_' . $serieArchivo . '.' . $tipos[$tipo];
            // Recodificar deja sólo la imagen (sin nada pegado detrás) y le baja
            // el peso; si el servidor no puede, se guarda la ya revisada.
            $tmp = @tempnam(sys_get_temp_dir(), 'avbaev');
            $ok  = false;
            if ($tmp !== false && @file_put_contents($tmp, $bytes) !== false) {
                $hecho = comprimirImagen($tmp, $destino, 1600, 1600, 82);
                // imagejpeg()/imagepng() dicen que sí aunque el disco se llene a
                // media escritura: el archivo queda cortado o vacío. Se revisa
                // que haya quedado completo; si no, se intenta como viene.
                if ($hecho !== false) {
                    $ok = self::imagenCompletaEnDisco($rutaDir . $hecho);
                    if (!$ok) @unlink($rutaDir . $hecho);
                }
            }
            if ($tmp !== false) @unlink($tmp);
            if (!$ok) $ok = @file_put_contents($destino, $bytes) !== false;
            if (!$ok) {
                // Era una imagen buena y no se pudo escribir: es el disco o los
                // permisos del servidor, no la foto. Antes contaba como «no era
                // una imagen válida» y la inspección se guardaba sin ella.
                error_log("[Inspecciones] no se pudo escribir $destino");
                $this->borrarCarpetaFotos($rutaDir);
                return $falloServidor;
            }
            $guardadas++;
        }

        if ($guardadas === 0) {
            $this->borrarCarpetaFotos($rutaDir);
            if ($omitidas > 0) {
                return ['error' => 'Ninguna de las fotos es una imagen válida (JPG o PNG). Vuelve a tomarlas e intenta de nuevo.'];
            }
            return ['url' => '', 'ruta' => '', 'omitidas' => 0];
        }
        if ($omitidas) error_log("[Inspecciones] $omitidas foto(s) omitidas al guardar en $nombreDir");
        return ['url' => $urlDir, 'ruta' => $rutaDir, 'omitidas' => $omitidas];
    }

    /** ¿La foto recodificada quedó entera en disco? Un JPEG completo termina
     *  en FF D9 y un PNG en el bloque IEND; si el disco se llenó, el archivo
     *  queda vacío o cortado antes de ese final. */
    private static function imagenCompletaEnDisco(string $ruta): bool {
        clearstatcache(true, $ruta);
        if ((int)@filesize($ruta) < 16 || !($f = @fopen($ruta, 'rb'))) return false;
        fseek($f, -12, SEEK_END);
        $cola = (string)fread($f, 12);
        fclose($f);
        $ext = strtolower(pathinfo($ruta, PATHINFO_EXTENSION));
        if ($ext === 'png') return substr($cola, -8, 4) === 'IEND';
        if ($ext === 'jpg' || $ext === 'jpeg') return substr($cola, -2) === "\xFF\xD9";
        return true;
    }

    /** Quita una carpeta de fotos creada en esta petición (sólo dentro de uploads/). */
    private function borrarCarpetaFotos(string $rutaDir): void {
        if ($rutaDir === '' || !is_dir($rutaDir)) return;
        $base = realpath(UPLOAD_DIR);
        $dir  = realpath($rutaDir);
        if ($base === false || $dir === false || $dir === $base || !str_starts_with($dir, $base . DIRECTORY_SEPARATOR)) return;
        foreach (glob($dir . '/*') ?: [] as $f) { if (is_file($f)) @unlink($f); }
        @rmdir($dir);
    }

    // ── Historial de inspecciones del inspector ────────────
    public function getMisInspecciones(string $usuario): array {
        $stmt = $this->pdo->prepare(
            "SELECT id,
                    DATE_FORMAT(marca_temporal, '%d/%m/%Y %H:%i') AS fecha_registro,
                    DATE_FORMAT(fecha_inspeccion, '%d/%m/%Y')      AS fecha_inspeccion,
                    cliente, maquinaria, marca, modelo, serie, id_equipo,
                    capacidad, direccion, correo, control, estado,
                    evidencia_url, reporte_url, certificado_url, dictamen_url,
                    motivo, qr_codigo, inspector, prueba_carga,
                    envio_direccion AS envio, coordenadas_envio
             FROM equipos
             WHERE inspector = ?
             ORDER BY marca_temporal DESC"
        );
        $stmt->execute([$usuario]);
        return $this->formatearInspecciones($stmt->fetchAll());
    }

    public function getTodasInspecciones(): array {
        $stmt = $this->pdo->query(
            "SELECT id,
                    DATE_FORMAT(marca_temporal, '%d/%m/%Y %H:%i') AS fecha_registro,
                    DATE_FORMAT(fecha_inspeccion, '%d/%m/%Y')      AS fecha_inspeccion,
                    cliente, maquinaria, marca, modelo, serie, id_equipo,
                    capacidad, direccion, correo, control, estado,
                    evidencia_url, reporte_url, certificado_url, dictamen_url,
                    motivo, qr_codigo, inspector, prueba_carga,
                    envio_direccion AS envio, coordenadas_envio
             FROM equipos
             ORDER BY marca_temporal DESC"
        );
        return $this->formatearInspecciones($stmt->fetchAll());
    }

    private function formatearInspecciones(array $rows): array {
        foreach ($rows as &$r) {
            // El año sale de la fecha de la inspección (dd/mm/aaaa aquí), igual
            // que en los documentos: «Mis inspecciones» muestra el mismo folio.
            $r['folio']     = formatoFolio((string)($r['control'] ?? ''), $r['fecha_inspeccion'] ?? null);
            $r['qr_url']    = $r['qr_codigo'] ? urlQR($r['qr_codigo']) : '';
            $r['checklist'] = $this->getChecklistEquipo((int)$r['id']);
        }
        unset($r);
        return $rows;
    }

    private function getChecklistEquipo(int $equipoId): array {
        $stmt = $this->pdo->prepare(
            "SELECT ci.descripcion, ci.tag, ic.valor,
                    COALESCE(cs.nombre, ci.seccion) AS seccion_nombre
             FROM inspeccion_checklist ic
             INNER JOIN checklist_items ci  ON ci.tag = ic.tag
                AND ci.maquinaria_tipo_id = (
                      SELECT e.id FROM maquinaria_tipos e
                      INNER JOIN equipos eq ON eq.maquinaria = e.nombre
                      WHERE eq.id = ? LIMIT 1
                    )
             LEFT JOIN checklist_secciones cs
                    ON cs.maquinaria_tipo_id = ci.maquinaria_tipo_id
                   AND cs.codigo = ci.seccion
             WHERE ic.equipo_id = ?
             ORDER BY ci.seccion, ci.orden"
        );
        $stmt->execute([$equipoId, $equipoId]);
        return $stmt->fetchAll();
    }

    // ── Geocodificación inversa server-side ────────────────
    private function geocodificarCoordenadas(string $coords): string {
        if (!$coords || $coords === '0,0') return '';
        $parts = explode(',', $coords, 2);
        if (count($parts) !== 2) return $coords;
        [$lat, $lng] = array_map('trim', $parts);
        if (!is_numeric($lat) || !is_numeric($lng)) return $coords;

        $url = "https://nominatim.openstreetmap.org/reverse?format=json&lat={$lat}&lon={$lng}&accept-language=es";
        $ctx = stream_context_create(['http' => [
            'timeout' => 10,
            'header'  => "User-Agent: AVBA-Certificaciones/1.0 (gestion.avba.com.mx)\r\n"
                       . "Accept: application/json\r\n",
        ]]);
        $json = @file_get_contents($url, false, $ctx);
        if ($json) {
            $data = json_decode($json, true);
            if (!empty($data['display_name'])) return formatoDireccion($data['display_name']);
        }
        return "{$lat}, {$lng}";
    }

    // Normaliza lista de correos separados por coma: minúsculas, sin espacios, válidos
    private function normalizarEmails(string $raw): string {
        $emails = array_filter(
            array_map('trim', explode(',', strtolower($raw))),
            fn($e) => filter_var($e, FILTER_VALIDATE_EMAIL)
        );
        return implode(',', $emails);
    }
}
