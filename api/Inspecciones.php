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
    public function guardarInspeccion(array $payload, string $usuarioActual, bool $puedeCambiarFecha = false): array {
        try {
            $info      = $payload['info']      ?? $payload;
            $checklist = $payload['checklist'] ?? [];
            $fotos     = $payload['fotos']     ?? [];

            // Campos requeridos — todo en mayúsculas antes de guardar
            // textoEstandar(): mayúsculas sin acentos ni símbolos (strtoupper()
            // dejaba "ZúñIGA"). El tipo de maquinaria es el nombre del catálogo
            // —con él se buscan plantilla, checklist y normas—: sólo mayúsculas.
            $cliente    = textoEstandar($info['cliente']    ?? '');
            $serie      = textoEstandar($info['serie']      ?? '');
            $maquinaria = mb_strtoupper(trim($info['maquinaria'] ?? ''), 'UTF-8');

            if (!$cliente || !$serie || !$maquinaria) {
                return ['status' => 'error', 'message' => 'cliente, serie y maquinaria son requeridos.'];
            }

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
            }

            // Generar folio de control
            $control = generarControl($this->pdo, $cliente);

            // Subir fotos al servidor
            $urlCarpeta = '';
            if (!empty($fotos)) {
                $urlCarpeta = $this->guardarFotos($fotos, $cliente, $serie);
            }

            // Auto-add prueba_carga column if migration_011 not applied yet
            try {
                $this->pdo->exec(
                    "ALTER TABLE equipos ADD COLUMN IF NOT EXISTS prueba_carga JSON NULL"
                );
            } catch (\Throwable $e) {}

            // Auto-add horquillas column
            try {
                $this->pdo->exec(
                    "ALTER TABLE equipos ADD COLUMN IF NOT EXISTS horquillas JSON NULL"
                );
            } catch (\Throwable $e) {}

            $pruebaCargaJson = null;
            if (!empty($payload['prueba_carga'])) {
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
                    }
                }
                unset($row);
                $pruebaCargaJson = json_encode($pc, JSON_UNESCAPED_UNICODE);
            }

            $horquillasJson = null;
            if (!empty($payload['horquillas'])) {
                $h = $payload['horquillas'];
                $horquillasJson = json_encode([
                    'marca'          => textoEstandar($h['marca']          ?? ''),
                    'serie'          => textoEstandar($h['serie']          ?? ''),
                    'capacidad'      => textoEstandar($h['capacidad']      ?? ''),
                    'centro_gravedad' => textoEstandar($h['centro_gravedad'] ?? ''),
                ], JSON_UNESCAPED_UNICODE);
            }

            $stmt = $this->pdo->prepare(
                "INSERT INTO equipos
                 (marca_temporal, cliente, coords_inspeccion, maquinaria, marca, modelo, serie,
                  id_equipo, fecha_inspeccion, correo, control, evidencia_url, direccion,
                  capacidad, estado, envio_direccion, coordenadas_envio, inspector, prueba_carga,
                  horquillas)
                 VALUES (NOW(), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDIENTE', ?, ?, ?, ?, ?)"
            );
            $u = fn($v) => $v !== null && $v !== '' ? textoEstandar($v) : null;

            $coordsInsp = trim($info['coords_insp']  ?? '');
            $coordsEnv  = trim($info['coords_envio'] ?? '');

            // Si el inspector seleccionó del buscador, usar ese texto directamente.
            // Solo reverse-geocodificar cuando el pin fue arrastrado sin buscar.
            // Con el formato de los documentos: mayúsculas con acentos, sin la
            // "Región …" del mapa y el código postal como "C.P. 45659".
            $dirInspManual = formatoDireccion($info['dir_insp_manual']  ?? '');
            $dirEnvManual  = formatoDireccion($info['dir_envio_manual'] ?? '');

            $dirInsp = $dirInspManual ?: ($this->geocodificarCoordenadas($coordsInsp) ?: null);
            $dirEnv  = $dirEnvManual  ?: ($this->geocodificarCoordenadas($coordsEnv)  ?: null);

            $stmt->execute([
                $cliente,
                $coordsInsp ?: null,
                $maquinaria,
                $u($info['marca']      ?? ''),
                $u($info['modelo']     ?? ''),
                $serie,
                $u($info['id_cliente'] ?? ''),
                $fechaInsp,
                $this->normalizarEmails($info['email_cliente'] ?? '') ?: null,
                $control,
                $urlCarpeta ?: null,
                $dirInsp,
                $u($info['capacidad']  ?? ''),
                $dirEnv,
                $coordsEnv ?: null,
                $usuarioActual,
                $pruebaCargaJson,
                $horquillasJson,
            ]);

            $equipoId = (int) $this->pdo->lastInsertId();

            /* Los comentarios del inspector: la pantalla promete que los lee
               Calidad, pero no se guardaban en ningún lado. Son internos: no
               salen en el dictamen ni en el portal. */
            $comentarios = trim((string)($info['comentarios'] ?? ''));
            if ($comentarios !== '') {
                try { $this->pdo->exec("ALTER TABLE equipos ADD COLUMN IF NOT EXISTS comentarios_inspector TEXT NULL"); }
                catch (\Throwable $e) { /* ya existe o no aplica */ }
                try {
                    $this->pdo->prepare("UPDATE equipos SET comentarios_inspector = ? WHERE id = ?")
                        ->execute([mb_substr($comentarios, 0, 4000), $equipoId]);
                } catch (\Throwable $e) {
                    error_log('[Inspecciones] comentarios_inspector: ' . $e->getMessage());
                }
            }

            /* Prueba hidrostática (recipientes sujetos a presión): en su propia
               columna, normalizada aquí —factor, caída y resultado se calculan,
               no se toman de la pantalla—. */
            $ph = PruebaHidrostatica::normalizar($payload['prueba_hidrostatica'] ?? null);
            if ($ph) {
                try { $this->pdo->exec("ALTER TABLE equipos ADD COLUMN IF NOT EXISTS prueba_hidrostatica JSON NULL"); }
                catch (\Throwable $e) { /* ya existe o no aplica */ }
                try {
                    $this->pdo->prepare("UPDATE equipos SET prueba_hidrostatica = ? WHERE id = ?")
                        ->execute([json_encode($ph, JSON_UNESCAPED_UNICODE), $equipoId]);
                } catch (\Throwable $e) {
                    error_log('[Inspecciones] prueba_hidrostatica: ' . $e->getMessage());
                }
            }

            // Guardar respuestas del checklist
            if (!empty($checklist)) {
                $ins = $this->pdo->prepare(
                    "INSERT INTO inspeccion_checklist (equipo_id, tag, valor)
                     VALUES (?, ?, ?)
                     ON DUPLICATE KEY UPDATE valor = VALUES(valor)"
                );
                foreach ($checklist as $tag => $valor) {
                    $v = strtoupper(trim($valor));
                    if (!in_array($v, ['C', 'NC', 'NA'], true)) $v = null;
                    $ins->execute([$equipoId, $tag, $v]);
                }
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
            registrarHistorial($this->pdo, $usuarioActual, $equipoId, 'estado', null, 'PENDIENTE', 'INSERT');

            // La inspección preparada ya cumplió: lo guardado es una inspección
            // normal, con su folio y sus fotos. Se borra después de insertar,
            // para que un fallo a medias no deje al inspector sin las dos.
            $this->cerrarBorrador((int)($payload['borrador_id'] ?? 0), $usuarioActual);

            // Generar reporte PDF de inspección
            $reporte     = ReporteInspeccion::generar($this->pdo, $equipoId, $usuarioActual);
            $reporteUrl  = $reporte['url'] ?? null;
            $reporteMsg  = ($reporte['status'] !== 'success') ? ($reporte['message'] ?? 'Error desconocido') : null;

            return [
                'status'         => 'success',
                'message'        => 'Inspección registrada correctamente.',
                'control'        => $control,
                'url'            => $urlCarpeta,
                'reporte_url'    => $reporteUrl,
                'reporte_error'  => $reporteMsg,
            ];
        } catch (Exception $e) {
            return ['status' => 'error', 'message' => $e->getMessage()];
        }
    }

    // ── Guardar fotos en el servidor ───────────────────────
    private function guardarFotos(array $fotos, string $cliente, string $serie): string {
        $fechaHoy   = date('Y-m-d');
        $nombreDir  = preg_replace('/[^a-zA-Z0-9_\-]/', '_', "{$fechaHoy}_{$cliente}_{$serie}");
        $rutaDir    = UPLOAD_DIR . $nombreDir . '/';
        $urlDir     = UPLOAD_URL . $nombreDir . '/';

        if (!is_dir($rutaDir)) {
            mkdir($rutaDir, 0755, true);
        }

        foreach ($fotos as $i => $foto) {
            $base64 = $foto['base64'] ?? '';
            $mime   = $foto['mimeType'] ?? 'image/jpeg';

            // Limpiar prefijo data:image/...;base64,
            $base64 = preg_replace('/^data:[^;]+;base64,/', '', $base64);
            $base64 = str_replace(["\n", "\r", ' '], '', $base64);

            $bytes = base64_decode($base64);
            if ($bytes === false) continue;

            $ext  = ($mime === 'image/png') ? 'png' : 'jpg';
            $file = $rutaDir . "Evidencia_" . ($i + 1) . "_" . preg_replace('/[^a-zA-Z0-9]/', '_', $serie) . ".{$ext}";
            file_put_contents($file, $bytes);
        }

        return $urlDir;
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
            $r['folio']     = formatoFolio($r['control'] ?? '');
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
