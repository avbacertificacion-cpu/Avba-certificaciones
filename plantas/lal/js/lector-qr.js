/* ══════════════════════════════════════════════════════════════
   AVBA Control de Accesos — lector de QR en la página (las plantas que leen QR: CDU)

   Tiene la misma forma que el lector de la app (Capacitor.Plugins.LectorTarjeta), así la caseta (accesos.html) y el
   servicio médico (medico.html) lo usan sin cambiar lo demás:
     disponible()      → { continuo, qr, web, grande, observaciones, pitido: false, version: 0, fotoLista, recibido, medicion }
     leer(o)           → abre la cámara hasta leer un QR: { codigo, texto, qr, leidoEn, fotoLista, caraLista } · escrito a mano
                         { codigo, manual, leidoEn } · { cancelado: true }. Con o.centrado el recuadro va al centro (el supervisor,
                         supervisor.html: apunta con la cámara de atrás al carnet); si no, abajo, como en la caseta
     continuo(o)       → la cámara queda abierta: cada credencial se avisa con el evento «lectura» (lo mismo que leer, con
                         continuo: true); al salir (mantener 2 s «Mantén para salir»), «cerrado». Mientras hay un QR en el
                         recuadro, otro QR fuera de él no cuenta (sin guardia al lado, el carnet de la siguiente persona de la
                         fila puede verse en otro lado) y cada credencial a la vista se recuerda aparte (MISMA_MS): dos no se turnan
     mostrar(d)        → el resultado de cada lectura, a PANTALLA COMPLETA de su color (verde entrada, azul salida, amarillo
                         con algo que ver, morado la ENTRADA de quien tiene una incidencia —con su sonido: sonido
                         'incidencia'—, rojo vetado, gris «leída»): título, la fotografía registrada SOLA y lo más grande
                         posible (para comparar con la persona), nombre y empresa, la observación y las incidencias en su recuadro,
                         iconos grandes y renglones, con su tono; los botones de abajo siguen a la mano y tocarla la quita. El
                         ROJO se queda su tiempo: el resultado de otra credencial (que no sea rojo) sale cuando termina; y al
                         leer OTRA credencial con un resultado que no es rojo a la vista, ése se quita (se ve «LEÍDO…»).
                         repetido y repetidoMal (LAL): lo que dice abajo la cámara si ESE QR sigue enfrente cuando se quita su
                         resultado (sin ellos, o.avisoRepetido); un renglón de lineas puede ser { t, mal: true }: en rojo
                         acciones [{id, texto}] y accionesTit: botones para corregir el resultado (TMZ, la misma tableta para la
                         entrada y la salida: «¿No vas de salida?»); al tocar uno, el evento «accion» {codigo, id}
     foto(o)           → la fotografía de la persona (la primera vez que pasa su credencial): la misma cámara con un óvalo
                         para la cara, «Tomar foto», «Guardar» o «Repetir» → { foto } (JPEG en base64) · { cancelado: true }.
                         En la lectura continua (la tableta sola) se toma sola tras una cuenta de 3, se guarda sola salvo
                         «Repetir», la lectura se pausa mientras tanto y sigue sola al terminar
     caraDeLectura(id) → la foto de la cara de quien se acaba de leer (JPEG en base64) o '': el recuadro del QR va abajo, a la
                         altura del pecho, y la cara queda arriba en la MISMA imagen en la que se leyó el QR (la caseta la usa
                         como su fotografía la primera vez: sin otro paso y sin que la credencial le tape la cara). Es la de
                         antes (síncrona): lo nuevo es r.caraLista (abajo), si la página la pidió con o.quiereCara. Si no la
                         pidió (la copia decía que ya tenía foto y el servidor dice que no), la recorta a pedido de la foto de
                         la credencial de ESA lectura (a la mitad de detalle); sin foto de esa lectura, ''
     aviso(texto)      → (LAL) una tira roja arriba de la cámara, encima de todo, hasta que se llame con '' (la hora de la
                         tableta está mal: accesos.html, revisarReloj). Se puede poner antes de abrir la cámara
     recibido(id), anotar(d), medicion() → abajo, «Contrato con las páginas»
     prepararDocumento() → baja y prepara el lector de documentos oficiales (js/documento/: ~2.4 MB, una vez) para que después
                         sirva sin señal. Sólo lo llama la planta que entra con INE, licencia o pasaporte (TMZ)
     addListener(e, f), base(), detener(), abrir({ url })

   Documentos oficiales (TMZ; cuidado 53) — o.documento(d) → la página dice de quién es lo que la cámara vio (rápida: con su copia):
       d: { clase: 'mrz', doc } (los renglones de una INE o un pasaporte, ya revisados: js/documento/mrz.js) o
          { clase: 'codigo', texto } (un QR u otro código que no es una credencial: el de una licencia…)
       responde { codigo, … } si sabe de quién es: se entrega como cualquier lectura, con r.documento = esa respuesta, sin foto (la
       imagen de un documento oficial no se guarda) y con r.caraLista como siempre; { aviso } si ese código no sirve (se dice en la
       cámara); o { h, tipo, … } si no sabe: después de verlo otra vez (el nombre pudo leerse mal; un código espera a ver si el
       documento trae renglones) se entrega con codigo '' y r.desconocido = true.

   Contrato con las páginas («QR más rápido», entrega 1; sólo este lector de la página, CDU: la app nativa de ATC sigue igual y
   sigue mandando r.foto / r.blob, así que lo de antes en las páginas se queda para ella):
     · o.quiereCara(codigo) → true/false (opción nueva de leer y continuo): ¿se aparta la cara de esta lectura para su foto de la
       primera vez? El lector la llama al leer cada credencial de acceso (que sea rápida: sólo la copia de la base; accesos.html,
       con la misma condición de guardarCara). Sin la opción NO se aparta ninguna cara (supervisor.html y medico.html no la pasan).
     · r.leidoEn: performance.now() del instante en que se leyó el QR (o se escribió el ID).
     · r.fotoLista: Promise → la foto de la credencial (la misma imagen de la lectura, hasta 960 px), JPEG en base64, o '' si no se
       pudo (entonces el registro se guarda sin foto, como antes). Sólo con o.foto !== false y una credencial de acceso. Ya NO viaja
       r.foto: antes el JPEG se hacía en el hilo de la pantalla ANTES de avisar la lectura (91 ms con CPU ×4, 242 en un núcleo).
       Se comprime con canvas.toBlob, que no traba la pantalla pero Chromium la hace en sus ratos libres: en un equipo lento con la
       cámara leyendo sin parar puede tardar hasta ~1.2 s (medido con CPU ×4). Es la evidencia: que no detenga el resultado ni el
       registro (que se guarde y la foto se le ponga al llegar).
     · r.caraLista: Promise → la cara de ESTA lectura (lo de arriba del QR, vertical 3:4, hasta 720 px), JPEG en base64, o ''. Sólo
       si o.quiereCara(codigo) dijo que sí y la cara cabe (el QR no quedó muy arriba): si no viene, no hay cara (la caseta la pide
       como siempre, con el óvalo). Llega en unos 10–35 ms (se comprime en una tarea aparte, después de avisar la lectura). En la
       lectura continua, caraDeLectura(codigo) llamada dentro del evento da '' (la cara todavía no se dibuja): usar r.caraLista.
     · El orden: el evento «lectura» (la continua) y la promesa de leer (los botones) salen EN CUANTO se lee el QR, y la foto y la
       cara se dibujan en la tarea siguiente (setTimeout 0) y se comprimen aparte (la foto con canvas.toBlob, la cara en otra tarea):
       la página lanza primero su consulta al servidor y espera r.fotoLista / r.caraLista sólo donde las usa. Con leer, la cámara se
       cierra en esa tarea siguiente, después de dibujar la foto (cerrada ya no hay imagen); si la página vuelve a abrirla (leer,
       continuo, foto) antes, se cierra en ese momento.
     · LECTOR.recibido(codigo): la página lo llama en cuanto empieza a procesar una lectura continua (accesos.html alLeerContinuo,
       después de lanzar la consulta). Cancela el panel provisional gris «LEÍDA» (si la página no acusa recibo, sale a los 2.5 s
       como antes, pero ya sin el tono de «OK»: nunca suena «OK» antes de un rojo) y anota cuánto tardó la página en recibirla.
     · LECTOR.anotar(d): la página anota lo suyo de cada lectura, sólo números y estas palabras (lo demás se ignora; nunca IDs ni
       nombres): resultado_ms (los botones: de r.leidoEn a que enseña el resultado; en la lectura continua lo mide el lector solo,
       de la lectura al panel), consulta ('a_tiempo' | 'tarde' | 'sin_red' | 'error'), consulta_ms (lo que tardó PERSONA_EN_LINEA o
       CURSOS_PERSONA, de la petición a la respuesta, aunque llegue tarde) y php_ms (el 'ms' que respondió el servidor).
     · LECTOR.medicion(): lo acumulado desde el último envío (el mismo informe que se manda; no lo borra).
     · La medición la manda el lector solo a APP_DIAGNOSTICO, tipo 'medicion' (sólo tiempos y capacidades: ni IDs ni nombres): al
       cerrar la cámara o en un momento libre (20 s sin lecturas, sin panel ni foto a la vista), nunca durante una lectura; a lo
       más una vez cada 2 horas por equipo, sólo si se usó la cámara, con sesión (el supervisor con su enlace no tiene: lo suyo
       no se manda) y nunca en la vista previa de los perfiles. Ver «Medición en la planta», más abajo.
   La señal al leer (nunca verde ni el tono de «OK» antes del resultado): con leer (los botones, el supervisor, el médico), al
   entregar una credencial (de acceso o temporal), una vibración de 30 ms y un clic muy corto y suave (grave, 18 ms: no se parece
   al pitido ni a los «dos tonos»); en la lectura
   continua (la tableta sola) NINGÚN sonido, sólo el letrero gris «LEÍDO · consultando…» sobre el recuadro (ya armado: sólo
   cambia de clase) hasta que llega el resultado.
   La cámara es la del equipo (getUserMedia; dentro de la app también, con su permiso de cámara; se le pide 1920×1080: más
   detalle en cada cuadrito del QR, así se lee a la distancia en que la cámara frontal —de foco fijo— ve nítido). El QR lo lee
   ZXing (ZXing-C++ en WebAssembly, js/qr/zxing-worker.js) en un hilo aparte, para que la pantalla no se trabe; mientras se
   baja, o si en ese equipo no se puede usar, jsQR (js/qr/jsQR.min.js), como antes. Los dos se bajan al abrir la página, para
   que después funcionen sin señal. Pedido del usuario: «Podemos mejorar la lectura de los qr, en las tablets es muy lenta la
   lectura» — medido con imágenes como las de la cámara frontal de una tableta (el QR del carnet de 3.3 cm, con el grano de la
   cámara, reflejos de la mica, inclinado), ZXing lee unas 7 veces más rápido y también con grano, que a jsQR lo detiene (y
   entonces tarda 10 veces más en cada imagen). Si ZXing ve un QR grande que no puede leer (muy cerca: la cámara frontal de
   foco fijo lo ve borroso), la cámara dice «Aleja un poco el QR». La imagen no sale del equipo: la foto de la credencial
   (la misma imagen en la que se leyó el QR) se queda en el teléfono, como en ATC (cuidado 7).

   Qué trae el QR (reglas de la planta, api/plantas/<clave>.json → tarjeta):
     · la credencial de acceso: qr.patron (el ID es su primer grupo; con menos números que digitosId se completan con
       ceros: «287» → 00287);
     · una credencial temporal: sus letras (temporal.prefijos) y su número, «CDU-0100»: con ENTRADA y SALIDA se entrega
       como tal (la caseta la rechaza: es de INGRESO TEMPORAL), con INGRESO/SALIDA TEMPORAL (o.tmp) es lo único que vale;
     · el código de PRUEBA de la pantalla del supervisor (qr.prueba, CDU: «99999»): sólo se entrega con o.prueba (supervisor.html,
       como { codigo, prueba: true }); en las demás pantallas la cámara dice «Es el código de PRUEBA…: aquí no se registra nada»
       y sigue buscando (también escrito a mano): así nadie registra una entrada falsa al probarlo;
     · cualquier otro QR no se entrega: la cámara dice lo que leyó y sigue buscando.
   ══════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  var NATIVO = (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.LectorTarjeta) || null;
  var BASE_JS = (function () {
    try { return new URL('.', document.currentScript.src).href; } catch (e) { return 'js/'; }
  })();
  var MAX_LADO = 960;              // la imagen completa que se le pasa al lector (lado mayor, en píxeles)
  // La zona del recuadro, a lo más 760 px de lado (en una tableta vertical mide ~940: con la alternancia de abajo, ZXing tarda la
  // mitad por imagen —8.9 → 4.1 ms— y lee 14 de 176 imágenes difíciles más que antes; en horizontal mide ~664 y no cambia)
  var MAX_LADO_ZONA = 760;
  var CICLO_MS = 90;               // pausa entre una imagen y la siguiente (jsQR, en el hilo de la pantalla)
  var CICLO_ZX_MS = 30;            // con ZXing (en su hilo): la siguiente imagen en cuanto contesta, con una pausa corta
  var LISTO_MS = 16;               // mientras la cámara todavía no da imagen, se vuelve a ver así de seguido (antes: 300 ms fijos)
  var MISMA_MS = 6000;             // la misma credencial frente a la cámara no se vuelve a entregar (como la app)
  var oyentes = { lectura: [], cerrado: [], accion: [] };
  var st = null;                   // la cámara abierta
  var jsqr = null;

  /* ── Medición en la planta. Aquí nadie pudo medir la tableta, su cámara ni el hosting, y de eso depende lo que sigue (dejar la
     cámara abierta entre toques, leer la imagen con VideoFrame…). En cada sesión de cámara el lector anota SÓLO tiempos y
     capacidades del equipo —nunca IDs ni nombres— y lo manda al «Diagnóstico de la app» (APP_DIAGNOSTICO, tipo 'medicion'): al
     cerrar la cámara o en un momento libre (MED_LIBRE_MS sin lecturas, sin resultado ni foto a la vista), nunca durante una
     lectura; a lo más una vez cada 2 horas por equipo y sólo si se usó la cámara. Por sesión: cuánto tarda getUserMedia, del
     video listo a la primera imagen analizada, imágenes analizadas y cuadros reales de la cámara por segundo, getSettings() y
     getCapabilities(). Por imagen (p50/p95): la captura en la página (drawImage + getImageData), el lector (ZXing en su hilo, o
     jsQR) y la ida y vuelta al hilo. Por lectura: dibujar la foto, cuándo la recibió la página (recibido) y el resultado; la
     página anota lo suyo (anotar: la consulta al servidor y el resultado de los botones). Y qué tiene el navegador (VideoFrame,
     MediaStreamTrackProcessor, BarcodeDetector…). Las pruebas cambian los tiempos con window.CA_QR_MEDICION = { cadaMs, libreMs }. ── */
  var MED_CLAVE = 'ca_qr_medicion';            // cuándo se mandó la última (en el equipo; js/planta.js le pone el prefijo de la planta)
  var MED_CADA_MS = 2 * 3600 * 1000, MED_LIBRE_MS = 20000, MED_MUESTRAS = 1500, MED_SESIONES = 30;
  var MED = nuevaMed(), MED_PEND = [], MED_T = null, MED_ULT = 0;
  function ahoraMs() { return window.performance && performance.now ? performance.now() : Date.now(); }
  function nuevaMed() {
    return { desde: Date.now(), usada: false, sesiones: [], imgs: 0, gapN: 0, gapMs: 0, zona: null, completa: null,
             cap: [], dec: [], ida: [], foto: [], lecturas: 0, recibido: [], resultado: [], resultadoBotones: [],
             consulta: { a_tiempo: 0, tarde: 0, sin_red: 0, error: 0 }, consultaMs: [], php: [],
             doc: { n: 0, banda: 0, ok: 0, mal: 0, chico: 0, codigos: 0, ms: [] } };   // (los documentos oficiales: sólo cuentas y tiempos)
  }
  /** Agrega una muestra (ms) a una lista que guarda las últimas MED_MUESTRAS */
  function muestra(a, x) {
    if (typeof x !== 'number' || !isFinite(x) || x < 0 || x > 600000) return;
    if (a.length >= MED_MUESTRAS) a.splice(0, a.length - MED_MUESTRAS + 1);
    a.push(Math.round(x * 10) / 10);
  }
  function pct(a) {
    if (!a.length) return null;
    var s = a.slice().sort(function (x, y) { return x - y; }), q = function (p) { return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
    return { n: s.length, p50: q(0.5), p95: q(0.95), max: s[s.length - 1] };
  }
  function nuevaSesion(s) {
    MED.usada = true;
    return { modo: s.modo, camara: s.camara, t0: ahoraMs(), medida: false, tGum: 0, tVideo: 0, tPrimera: 0, gum: null, video: null, primera: null,
             imgs: 0, gapN: 0, gapMs: 0, ultImg: 0, cuaN: 0, cuaMs: 0, rvF: null, rvT: 0, rvPend: false, lecturas: 0,
             ajustes: null, capac: null, error: '', cerrada: false };
  }
  /** Al abrir la cámara (la primera vez de la sesión): cuánto tardó getUserMedia, cómo quedó la cámara y qué permite */
  function medirCamara(s, tr, ajustes, msGum) {
    var m = s.med;
    if (!m || m.medida) return;
    m.medida = true; m.gum = Math.round(msGum); m.tGum = ahoraMs();
    var a = {};
    ['width', 'height', 'frameRate', 'facingMode', 'resizeMode', 'zoom', 'exposureCompensation', 'focusMode'].forEach(function (k) {
      if (ajustes && ajustes[k] != null) a[k] = typeof ajustes[k] === 'number' ? Math.round(ajustes[k] * 100) / 100 : String(ajustes[k]).slice(0, 30);
    });
    m.ajustes = a;
    try {
      var c = tr && typeof tr.getCapabilities === 'function' ? tr.getCapabilities() : null, o = {};
      if (c) {
        ['zoom', 'exposureCompensation', 'frameRate', 'width', 'height', 'focusDistance'].forEach(function (k) {
          var x = c[k]; if (x && typeof x === 'object' && typeof x.max === 'number') o[k] = [x.min, x.max];
        });
        ['focusMode', 'exposureMode', 'resizeMode'].forEach(function (k) { if (Array.isArray(c[k])) o[k] = c[k].slice(0, 6).map(String); });
        m.capac = o;
      }
    } catch (e) {}
  }
  /** Cada imagen analizada: la captura (ms), su tamaño, y el ritmo (imágenes y cuadros reales de la cámara por segundo) */
  function medirImagen(s, msCap, completa, cw, ch) {
    var m = s.med, t = ahoraMs();
    MED.imgs++;
    muestra(MED.cap, msCap);
    if (completa) MED.completa = [cw, ch]; else MED.zona = [cw, ch];
    if (!m) return;
    m.imgs++;
    if (!m.tPrimera) {                                    // la primera imagen: del video listo hasta aquí (lo que antes eran 300 ms fijos)
      m.tPrimera = t;
      if (m.tGum) { m.video = Math.round((m.tVideo || t) - m.tGum); m.primera = Math.round(t - (m.tVideo || t)); }
    }
    if (m.ultImg && t - m.ultImg < 1000) { m.gapN++; m.gapMs += t - m.ultImg; MED.gapN++; MED.gapMs += t - m.ultImg; }
    m.ultImg = t;
    // Los cuadros que de verdad da la cámara (requestVideoFrameCallback, donde exista): uno cada segundo y se cuenta la diferencia
    var v = el.video;
    if (!m.rvPend && typeof v.requestVideoFrameCallback === 'function' && (!m.rvT || t - m.rvT > 1000)) {
      m.rvPend = true;
      try {
        v.requestVideoFrameCallback(function (cuando, meta) {
          m.rvPend = false;
          var f = meta && meta.presentedFrames;
          if (m.cerrada || typeof f !== 'number') return;
          if (m.rvF !== null && f >= m.rvF && cuando > m.rvT && cuando - m.rvT < 5000) { m.cuaN += f - m.rvF; m.cuaMs += cuando - m.rvT; }
          m.rvF = f; m.rvT = cuando;
        });
      } catch (e) { m.rvPend = false; }
    }
  }
  /** Una lectura (QR leído o ID escrito). En la lectura continua se guarda su hora para medir cuándo la recibe la página y su
      resultado: una lista (s.pends), porque con el servidor lento la siguiente persona puede pasar su QR mientras la anterior
      todavía espera; cada resultado se mide contra SU lectura (por el código, sin ceros), no contra la última */
  function lecturaMedida(s, t, codigo) {
    MED.lecturas++;
    if (s.med) s.med.lecturas++;
    if (s.modo !== 'continuo') return;
    var ya = ahoraMs();
    s.pends = (s.pends || []).filter(function (x) { return ya - x.t < 15000; });
    s.pends.push({ t: t, codigo: sin0(codigo), recibido: false, panel: false });    // (el código sólo para encontrarla: no se anota)
    if (s.pends.length > 20) s.pends.shift();
    MED_ULT = ya;
    programarMedicion();
  }
  /** La lectura pendiente de ese código (la más vieja que todavía no tiene «cual»: 'recibido' o 'panel'); sin código, o si ninguna
      coincide, la más vieja sin él */
  function pendDe(s, codigo, cual) {
    var l = (s && s.pends || []).filter(function (x) { return !x[cual] && ahoraMs() - x.t < 15000; }), k = sin0(codigo);
    if (!l.length) return null;
    if (codigo != null && codigo !== '') for (var i = 0; i < l.length; i++) if (l[i].codigo === k) return l[i];
    return l[0];
  }
  /** Lo que anota la página de cada lectura: sólo números y las palabras de la consulta (cualquier otra cosa se ignora) */
  function anotar(d) {
    try {
      d = d || {};
      muestra(MED.resultadoBotones, d.resultado_ms);
      muestra(MED.consultaMs, d.consulta_ms);
      muestra(MED.php, d.php_ms);
      if (typeof d.consulta === 'string' && Object.prototype.hasOwnProperty.call(MED.consulta, d.consulta)) MED.consulta[d.consulta]++;
    } catch (e) {}
    return Promise.resolve();
  }
  function resumenSesion(m, abierta) {
    var r1 = function (x) { return Math.round(x * 10) / 10; };
    return { modo: m.modo, camara: m.camara, abierta: abierta || undefined, continua: m.continua || undefined,
             gum_ms: m.gum, video_ms: m.video, primera_ms: m.primera, seg: Math.round((ahoraMs() - m.t0) / 1000), imgs: m.imgs,
             imgs_s: m.gapMs > 0 ? r1(m.gapN * 1000 / m.gapMs) : null, cuadros_s: m.cuaMs > 0 ? r1(m.cuaN * 1000 / m.cuaMs) : null,
             lecturas: m.lecturas, ajustes: m.ajustes || undefined, capac: m.capac || undefined, error: m.error || undefined };
  }
  function cerrarSesion(s) {
    var m = s && s.med;
    if (!m || m.cerrada) return;
    m.cerrada = true;
    MED.sesiones.push(resumenSesion(m));
    if (MED.sesiones.length > MED_SESIONES) MED.sesiones.splice(0, MED.sesiones.length - MED_SESIONES);
    programarMedicion();
  }
  function fechaTx(t) {
    var d = new Date(t), z = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()) + ' ' + z(d.getHours()) + ':' + z(d.getMinutes()) + ':' + z(d.getSeconds());
  }
  /** El informe (lo que se manda; LECTOR.medicion() lo da para revisarlo) */
  function informe() {
    var ses = MED.sesiones.slice();
    if (st && st.med && !st.med.cerrada) ses.push(resumenSesion(st.med, true));
    var nav = window.navigator || {}, sc = window.screen || {}, W = window;
    var r1 = function (x) { return Math.round(x * 10) / 10; };
    return {
      formato: 1, pagina: String(location.pathname || '').split('/').pop() || 'index.html', desde: fechaTx(MED.desde), hasta: fechaTx(Date.now()),
      navegador: String(nav.userAgent || '').slice(0, 300), nucleos: nav.hardwareConcurrency || null, memoria_gb: nav.deviceMemory || null,
      pantalla: [sc.width || 0, sc.height || 0, r1(W.devicePixelRatio || 1)],
      apis: { VideoFrame: typeof W.VideoFrame === 'function', MediaStreamTrackProcessor: typeof W.MediaStreamTrackProcessor === 'function',
              BarcodeDetector: typeof W.BarcodeDetector === 'function', requestVideoFrameCallback: !!(W.HTMLVideoElement && HTMLVideoElement.prototype.requestVideoFrameCallback),
              OffscreenCanvas: typeof W.OffscreenCanvas === 'function', toBlob: !!(W.HTMLCanvasElement && HTMLCanvasElement.prototype.toBlob),
              wakeLock: !!(nav.wakeLock && nav.wakeLock.request) },
      motor: motor() || null, zxing: ZX.version || null, zxing_fallo: ZX.fallo || null,
      sesiones: ses,
      imagen: { n: MED.imgs, por_s: MED.gapMs > 0 ? r1(MED.gapN * 1000 / MED.gapMs) : null, zona: MED.zona, completa: MED.completa,
                captura_ms: pct(MED.cap), lector_ms: pct(MED.dec), ida_vuelta_ms: pct(MED.ida) },
      lectura: { n: MED.lecturas, foto_ms: pct(MED.foto), recibido_ms: pct(MED.recibido), resultado_ms: pct(MED.resultado),
                 resultado_botones_ms: pct(MED.resultadoBotones) },
      documento: MED.doc.n || DOC.fallo ? { listo: DOC.listo, fallo: DOC.fallo || null, n: MED.doc.n, renglones: MED.doc.banda, ok: MED.doc.ok, mal: MED.doc.mal, chico: MED.doc.chico,
                                            codigos: MED.doc.codigos, ms: pct(MED.doc.ms) } : null,
      consulta: { a_tiempo: MED.consulta.a_tiempo, tarde: MED.consulta.tarde, sin_red: MED.consulta.sin_red, error: MED.consulta.error,
                  ms: pct(MED.consultaMs), php_ms: pct(MED.php) }
    };
  }
  /** Después de mandar: se empieza de nuevo (la cámara que sigue abierta, con sus cuentas en cero) */
  function reiniciarMed() {
    var n = nuevaMed(), m = st && st.med;
    if (m && !m.cerrada) {
      n.usada = true;
      m.t0 = ahoraMs(); m.imgs = 0; m.gapN = 0; m.gapMs = 0; m.cuaN = 0; m.cuaMs = 0; m.lecturas = 0;
      m.gum = null; m.video = null; m.primera = null; m.continua = true;
    }
    MED = n;
  }
  /** En un momento libre (nunca durante una lectura): con la cámara cerrada, o en la lectura continua sin nadie pasando */
  function programarMedicion() {
    var conf = window.CA_QR_MEDICION || {}, libre = typeof conf.libreMs === 'number' ? conf.libreMs : MED_LIBRE_MS;
    clearTimeout(MED_T);
    MED_T = setTimeout(function () {
      var s = st;
      if (s && (s.modo !== 'continuo' || s.foto || (el.panel && !el.panel.hidden) || ahoraMs() - MED_ULT < libre)) { programarMedicion(); return; }
      enviarMedicion();
    }, libre);
  }
  function enviarMedicion() {
    try {
      var conf = window.CA_QR_MEDICION || {}, cada = typeof conf.cadaMs === 'number' ? conf.cadaMs : MED_CADA_MS;
      if (!window.fetch || (window.CA_VISTA_PREVIA && window.CA_VISTA_PREVIA.activa) || (!MED.usada && !MED_PEND.length)) return;
      var ahora = Date.now(), ult = 0, ses = {};
      try { ult = +localStorage.getItem(MED_CLAVE) || 0; } catch (e) {}
      if (ult && ult <= ahora && ahora - ult < cada) return;                 // a lo más una vez cada 2 horas por equipo
      try { ses = JSON.parse(localStorage.getItem('ca_sesion') || '{}') || {}; } catch (e) {}
      if (!ses.token) return;                                                // sin sesión (el supervisor con su enlace): no se manda
      if (MED.usada) {
        var inf = informe();
        MED_PEND.push({ uid: 'qrm-' + ahora.toString(36) + '-' + Math.random().toString(36).slice(2, 10), tipo: 'medicion', version: '',
          equipo: String(navigator.userAgent || '').slice(0, 120), pantalla: inf.pagina, cuando: fechaTx(ahora),
          texto: 'Medición del lector de QR: sólo tiempos y capacidades del equipo (ni IDs ni nombres).\n' + inf.sesiones.length +
                 ' sesiones de cámara · ' + inf.imagen.n + ' imágenes · ' + inf.lectura.n + ' lecturas · lector ' + (inf.motor || '—') +
                 '\nCuenta: ' + (ses.usuario || '') + ' (' + (ses.rol || '') + ')\n' + JSON.stringify(inf, null, 1) });
        reiniciarMed();
      }
      MED_PEND = MED_PEND.slice(-3);                                         // (los que no se pudieron mandar, a lo más 3)
      try { localStorage.setItem(MED_CLAVE, String(ahora)); } catch (e) {}
      var lote = MED_PEND.slice();
      var mal = function () { try { localStorage.setItem(MED_CLAVE, String(Date.now() - cada + 10 * 60000)); } catch (e) {} };   // (otra vez en 10 min)
      fetch('api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ses.token },
        body: JSON.stringify({ action: 'APP_DIAGNOSTICO', payload: { reportes: lote } }) })
        .then(function (r) { return r.json(); })
        .then(function (j) { if (j && j.status === 'success') MED_PEND = MED_PEND.filter(function (x) { return lote.indexOf(x) < 0; }); else mal(); }, mal);
    } catch (e) {}
  }

  /* ── ZXing en un hilo aparte (js/qr/zxing-worker.js): el lector principal. Se prepara al abrir la página (baja su .wasm,
     ~1 MB la primera vez; después lo tiene el navegador). Si no se puede usar (un equipo sin WebAssembly, el archivo no
     llegó, no contesta), la cámara sigue con jsQR. Una imagen a la vez: la siguiente sale cuando contesta la anterior. ── */
  var ZX = { w: null, listo: false, fallo: '', espera: null, id: 0, tardadas: 0, version: '' };
  var ZX_ESPERA_MS = 4000;         // si una imagen no contesta en este tiempo se suelta; tres seguidas: jsQR
  function prepararZXing() {
    if (ZX.w || ZX.fallo) return;
    if (window.CA_QR_SIN_ZXING) { ZX.fallo = 'apagado (pruebas)'; return; }
    if (typeof Worker !== 'function' || typeof WebAssembly !== 'object') { fallaZX('este equipo no tiene WebAssembly'); return; }
    try { ZX.w = new Worker(BASE_JS + 'qr/zxing-worker.js'); } catch (e) { ZX.w = null; fallaZX('no se pudo abrir su hilo: ' + ((e && e.message) || e)); return; }
    ZX.w.onmessage = function (ev) {
      var d = ev.data || {};
      if (d.listo) { ZX.listo = true; ZX.version = String(d.version || ''); pintarMotor(); return; }
      if (d.fallo) { fallaZX(d.fallo); return; }
      var p = ZX.espera;
      if (p && d.id === p.id) {
        ZX.espera = null; clearTimeout(p.t); ZX.tardadas = 0;
        if (!d.error) { muestra(MED.ida, ahoraMs() - p.t0); muestra(MED.dec, +d.ms); }     // (medición: ida y vuelta, y lo de ZXing)
        p.ok(d.error ? null : d);
      }
    };
    ZX.w.onerror = function (e) { if (e && e.preventDefault) e.preventDefault(); fallaZX('error en su hilo: ' + ((e && e.message) || '')); };
  }
  function fallaZX(m) {
    ZX.fallo = String(m || 'falló'); ZX.listo = false;
    try { if (ZX.w) ZX.w.terminate(); } catch (e) {}
    ZX.w = null;
    var p = ZX.espera; ZX.espera = null;
    if (p) { clearTimeout(p.t); p.ok(null); }
    pintarMotor();
    avisarFallaZX(ZX.fallo);
  }
  /* Si ZXing no arranca en un equipo, la cámara sigue con jsQR (más lento): queda en el «Diagnóstico de la app» de
     Administración (APP_DIAGNOSTICO; una vez al día por equipo), así se sabe en cuál y por qué. Sin sesión, nada. */
  function avisarFallaZX(m) {
    try {
      if (!window.fetch) return;
      var d = new Date(), z = function (n) { return (n < 10 ? '0' : '') + n; };
      var hoy = d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate());
      if (localStorage.getItem('ca_qr_zxing_aviso') === hoy) return;
      var s = JSON.parse(localStorage.getItem('ca_sesion') || '{}') || {};
      if (!s.token) return;
      localStorage.setItem('ca_qr_zxing_aviso', hoy);
      var pagina = String(location.pathname || '').split('/').pop() || 'index.html';
      fetch('api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.token },
        body: JSON.stringify({ action: 'APP_DIAGNOSTICO', payload: { reportes: [{
          uid: 'qr-' + d.getTime().toString(36) + '-' + Math.random().toString(36).slice(2, 10), tipo: 'otro', version: '',
          equipo: String(navigator.userAgent || '').slice(0, 120), pantalla: pagina,
          cuando: hoy + ' ' + z(d.getHours()) + ':' + z(d.getMinutes()) + ':' + z(d.getSeconds()),
          texto: 'El lector rápido de QR (ZXing) no pudo arrancar en este equipo: ' + String(m).slice(0, 400) +
                 '\nLa cámara sigue con el lector de respaldo (jsQR), que es más lento.\nCuenta: ' + (s.usuario || '') + ' (' + (s.rol || '') + ')' +
                 '\nPágina: ' + location.pathname + '\nNavegador: ' + (navigator.userAgent || '') }] } }) }).catch(function () {});
    } catch (e) {}
  }
  /** Una imagen (los píxeles de getImageData, que pasan al hilo sin copiarse) → { valido, texto, puntos } o null.
      bin: 'local' (LocalAverage, el de siempre) o 'fijo' (FixedThreshold: más barato y lee el QR más lejos; con la exposición
      mala falla): la página alterna uno y otro, cuadro por cuadro. ref: [x, y], el centro del recuadro en esta imagen (de varios
      QR, el más cercano). (Ya no se manda inv: el carnet es oscuro sobre claro.) */
  function leerZX(img, w, h, bin, ref, otros) {
    return new Promise(function (ok) {
      if (!ZX.w || !ZX.listo) { ok(null); return; }
      var id = ++ZX.id;
      ZX.espera = { id: id, ok: ok, t0: ahoraMs(), t: setTimeout(function () {
        if (!ZX.espera || ZX.espera.id !== id) return;
        ZX.espera = null;
        if (++ZX.tardadas >= 3) fallaZX('no contesta');
        ok(null);
      }, ZX_ESPERA_MS) };
      var m = { id: id, w: w, h: h, buf: img.data.buffer, bin: bin === 'fijo' ? 'fijo' : 'local' };
      if (Array.isArray(ref)) m.ref = ref;
      if (otros) m.otros = true;
      try { ZX.w.postMessage(m, [img.data.buffer]); }
      catch (e) { var p = ZX.espera; ZX.espera = null; if (p) clearTimeout(p.t); fallaZX('no se le pudo mandar la imagen: ' + ((e && e.message) || e)); ok(null); }
    });
  }
  /** Las esquinas que da ZXing ([x, y] arriba-izq, arriba-der, abajo-der, abajo-izq) con los nombres de jsQR */
  function esquinasZX(p) {
    if (!Array.isArray(p) || p.length < 4 || p.some(function (q) { return !Array.isArray(q); })) return null;
    var c = function (q) { return { x: q[0], y: q[1] }; };
    return { topLeftCorner: c(p[0]), topRightCorner: c(p[1]), bottomRightCorner: c(p[2]), bottomLeftCorner: c(p[3]) };
  }

  /* ── jsQR (el respaldo): se baja en cuanto se abre la página (con señal), no al abrir la cámara ── */
  function cargarJsQR() {
    if (window.jsQR) return Promise.resolve(window.jsQR);
    if (jsqr) return jsqr;
    jsqr = new Promise(function (ok, mal) {
      var s = document.createElement('script');
      s.src = BASE_JS + 'qr/jsQR.min.js';
      s.onload = function () { if (window.jsQR) { ok(window.jsQR); pintarMotor(); } else { jsqr = null; mal(new Error('No se pudo preparar el lector de QR.')); } };
      s.onerror = function () { jsqr = null; mal(new Error('No se pudo bajar el lector de QR: revisa la señal y vuelve a abrir la página.')); };
      (document.head || document.documentElement).appendChild(s);
    });
    return jsqr;
  }

  /* ── Qué es lo leído ── */
  function sinAcentos(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, ''); }
  function clasificar(texto, o) {
    var t = String(texto || '').replace(/[\u0000-\u001f]/g, ' ').trim(), T = sinAcentos(t).toUpperCase();
    var pre = (Array.isArray(o.prefijosTmp) ? o.prefijosTmp : []).map(function (x) { return String(x || '').toUpperCase(); })
      .filter(function (x) { return /^[A-Z]{1,6}$/.test(x); });
    for (var i = 0; i < pre.length; i++) {
      var m = new RegExp('^(?:ID[\\s:.#-]*)?' + pre[i] + '[\\s:.#-]*([0-9]{1,8})$').exec(T);
      if (m) return { clase: 'temporal', digitos: m[1], codigo: pre[i] + '-' + m[1], texto: pre[i] + '-' + m[1] };
    }
    var re = null, patron = o.qr && typeof o.qr.patron === 'string' && o.qr.patron ? o.qr.patron : '';
    if (patron) try { re = new RegExp(patron, 'i'); } catch (e) { re = null; }
    if (!re) re = /^\s*(?:ID[\s:.#-]*)?([0-9]{1,9})\s*$/i;
    var r = re.exec(t), d = r && r[1] ? String(r[1]).replace(/\D/g, '') : '';
    if (d && /[1-9]/.test(d)) {
      var L = +o.digitosId || 0;
      while (L && d.length < L) d = '0' + d;
      // El código de PRUEBA de la pantalla del supervisor (regla qr.prueba, CDU: «99999»): sólo ella lo acepta (o.prueba);
      // las demás pantallas no lo registran
      if (esPrueba(d, o)) return o.prueba ? { clase: 'id', codigo: d, texto: t, prueba: true } : { clase: 'prueba', texto: t };
      return { clase: 'id', codigo: d, texto: t };
    }
    return { clase: 'otro', texto: t };
  }
  function esPrueba(d, o) {
    var p = o && o.qr && o.qr.prueba != null ? String(o.qr.prueba).trim() : '';
    return /^[0-9]{1,9}$/.test(p) && String(d).replace(/^0+/, '') === p.replace(/^0+/, '');
  }
  var PRUEBA_TX = 'Es el código de PRUEBA de la pantalla del supervisor: aquí no se registra nada.';
  function corto(t) { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > 60 ? t.slice(0, 57) + '…' : t; }

  /* ── Tono (el mismo de la caseta): uno normal; dos si hay algo que ver; con una INCIDENCIA (la pantalla morada), tres que bajan,
     más graves y largos: otro sonido, para que quien vigila lo distinga sin ver la pantalla (TONOS_INCIDENCIA, igual en la caseta) ── */
  var AC = null;
  var TONOS_INCIDENCIA = [[988, 0, 0.18], [740, 0.24, 0.18], [494, 0.48, 0.38]];
  function tono(atencion) {
    try {
      AC = AC || new (window.AudioContext || window.webkitAudioContext)();
      if (AC.state === 'suspended') AC.resume();
      var t = AC.currentTime + 0.01, tonos = atencion === 'incidencia' ? TONOS_INCIDENCIA : atencion ? [[1100, 0, 0.13], [740, 0.17, 0.2]] : [[1650, 0, 0.12]];
      tonos.forEach(function (x) {
        var o = AC.createOscillator(), g = AC.createGain();
        o.type = 'square'; o.frequency.value = x[0];
        g.gain.setValueAtTime(0.0001, t + x[1]);
        g.gain.exponentialRampToValueAtTime(0.3, t + x[1] + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t + x[1] + x[2]);
        o.connect(g); g.connect(AC.destination);
        o.start(t + x[1]); o.stop(t + x[1] + x[2] + 0.03);
      });
    } catch (e) {}
  }
  /* ── La señal de «leído» con los botones (leer): una vibración corta y un clic muy corto y suave, en el instante en que se lee.
     No dice nada del resultado (ése llega después, con su color y su tono): es grave (520 Hz, una onda suave), dura 18 ms y suena
     bajo, para que no se confunda con el pitido (1650 Hz) ni con los «dos tonos» de «hay algo que ver». La lectura continua (la
     tableta sola, sin guardia) no suena al leer: un sonido antes del resultado invitaría a pasar. ── */
  function clic() {
    try {
      AC = AC || new (window.AudioContext || window.webkitAudioContext)();
      if (AC.state === 'suspended') AC.resume();
      var t = AC.currentTime + 0.005, o = AC.createOscillator(), g = AC.createGain();
      o.type = 'sine'; o.frequency.value = 520;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.12, t + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.018);
      o.connect(g); g.connect(AC.destination);
      o.start(t); o.stop(t + 0.025);
    } catch (e) {}
    if (navigator.vibrate) try { navigator.vibrate(30); } catch (e) {}
  }

  /* ── La pantalla de la cámara ── */
  var CSS = '' +
    '#lqr{position:fixed;inset:0;z-index:2147483000;background:#000;color:#fff;font:16px/1.3 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;display:flex;flex-direction:column;overflow:hidden;touch-action:manipulation}' +
    '#lqr[hidden]{display:none}' +
    // Con la cámara abierta nada se puede seleccionar, salvo el campo para escribir el ID: en iPhone y iPad mantener el
    // dedo selecciona texto (también el de la página de atrás) y eso cancela el toque de «Mantén para salir»
    'html.lqr-abierto,html.lqr-abierto *,#lqr,#lqr *{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}' +
    '#lqr input{-webkit-user-select:text;user-select:text;-webkit-touch-callout:default}' +
    '#lqr button[data-a=salir]{touch-action:none}' +
    '#lqr > video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;background:#000}' +   // la cámara, de fondo
    '#lqr > video.espejo{transform:scaleX(-1)}' +
    '#lqr .lqr-arriba{position:relative;z-index:2;padding:14px 16px 10px;background:linear-gradient(#000c,#0000);text-align:center}' +
    // Con qué lee (debajo del subtítulo, chico): «⚡ Lector rápido» (ZXing) o «Lector básico» (jsQR, el respaldo): así se ve en
    // la tableta, sin buscarlo, si el lector rápido arrancó
    '#lqr .lqr-motor{display:inline-block;margin-top:6px;font-size:12px;font-weight:700;padding:2px 9px;border-radius:999px;background:#ffffff26;color:#fff}' +
    '#lqr .lqr-motor[hidden]{display:none}' +
    '#lqr .lqr-tit{font-size:22px;font-weight:800;letter-spacing:.02em}' +
    '#lqr .lqr-sub{font-size:15px;opacity:.9;margin-top:4px}' +
    // El recuadro va ABAJO, a la altura del pecho (pedido del usuario: «que el código QR se lea un poquito más abajo… así ya no le
    // tapamos la cara a la persona»): la cara queda arriba, visible, y de esa misma imagen sale su foto la primera vez
    '#lqr .lqr-centro{position:relative;z-index:1;flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;min-height:0;padding-bottom:clamp(8px,3vh,40px)}' +
    '#lqr.modo-foto .lqr-centro{justify-content:center;padding-bottom:0}' +
    // o.centrado (el supervisor: apunta con la cámara de atrás al carnet, no es la persona frente a la tableta): al centro
    '#lqr.centrado .lqr-centro{justify-content:center;padding-bottom:0}' +
    '#lqr .lqr-marco{width:min(58vw,40vh);height:min(58vw,40vh);border-radius:18px;box-shadow:0 0 0 9999px #0006;border:4px solid #ffffffd9;position:relative}' +
    // (documentos oficiales) el recuadro con la forma de la INE: que quepa completa, con sus renglones
    '#lqr.documento:not(.modo-foto) .lqr-marco{width:min(80vw,62vh);height:min(52vw,40vh)}' +
    '#lqr .lqr-marco.bien{border-color:#3ddc84}' +
    '#lqr .lqr-marco::after{content:"";position:absolute;left:8%;right:8%;top:50%;height:3px;background:#3ddc84cc;animation:lqrbarre 2.2s ease-in-out infinite}' +
    '@keyframes lqrbarre{0%,100%{top:12%}50%{top:86%}}' +
    // Lectura continua: «LEÍDO · consultando…» en gris sobre el recuadro, en el instante en que se lee (nunca verde: el color lo
    // pone el resultado, que lo tapa). Ya está armado y sólo cambia de clase: no le quita tiempo a la consulta ni al resultado
    '#lqr .lqr-leido{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);z-index:3;padding:10px 18px;border-radius:14px;' +
      'background:#3a3f47eb;color:#fff;font-size:clamp(18px,3.6vw,28px);font-weight:900;letter-spacing:.03em;white-space:nowrap;' +
      'pointer-events:none;opacity:0;will-change:opacity;box-shadow:0 4px 18px #0008}' +
    '#lqr .lqr-leido.ver{opacity:1}#lqr.modo-foto .lqr-leido{display:none}' +
    '#lqr .lqr-estado{position:relative;margin-top:14px;padding:8px 14px;border-radius:12px;background:#000a;font-size:17px;font-weight:600;max-width:92vw;text-align:center}' +
    '#lqr .lqr-estado.mal{background:#b3261ee6}' +
    '#lqr .lqr-abajo{position:relative;z-index:6;display:flex;gap:10px;justify-content:center;flex-wrap:wrap;padding:12px 16px calc(14px + env(safe-area-inset-bottom));background:linear-gradient(#0000,#000c)}' +
    '#lqr.con-panel .lqr-abajo{background:none}' +
    '#lqr button{font:inherit;font-weight:700;font-size:17px;min-height:54px;padding:0 20px;border-radius:14px;border:0;background:#ffffff26;color:#fff;position:relative;overflow:hidden}' +
    '#lqr button.prim{background:#fff;color:#111}' +
    '#lqr button .lleno{position:absolute;left:0;top:0;bottom:0;width:0;background:#ffffff40}' +
    '#lqr button.prim .lleno{background:#3ddc8480}#lqr button .tx{position:relative}' +   // el avance se ve en el botón blanco
    // El resultado de cada lectura: TODA la pantalla de su color (los botones de abajo quedan encima, a la mano)
    '#lqr .lqr-panel{position:absolute;z-index:5;inset:0;display:flex;flex-direction:column;overflow:auto;text-align:center;background:#333;' +
      'padding:calc(22px + env(safe-area-inset-top)) 16px calc(100px + env(safe-area-inset-bottom));cursor:pointer}' +
    '#lqr .lqr-panel[hidden]{display:none}' +
    // (columna que llena la pantalla: la foto toma todo lo que dejan el título, el nombre y los avisos; sin foto, todo al centro)
    '#lqr .lqr-p-in{flex:1 0 auto;display:flex;flex-direction:column;justify-content:center;width:100%;max-width:980px;margin:0 auto}' +
    '#lqr .lqr-panel.verde{background:#16733a}#lqr .lqr-panel.azul{background:#1557b0}#lqr .lqr-panel.amarillo{background:#f6c026;color:#1d1600}#lqr .lqr-panel.rojo{background:#b3261e}#lqr .lqr-panel.gris{background:#3a3f47}' +
    // MORADO: la ENTRADA de quien tiene una incidencia (CDU, regla incidenciaMorado de la página): constancia de que incurrió en algo
    '#lqr .lqr-panel.morado{background:#6b21a8}' +
    '#lqr .lqr-p-tit{font-size:clamp(28px,6vw,48px);font-weight:900;letter-spacing:.02em;line-height:1.1}' +
    '#lqr .lqr-p-nom{font-size:clamp(22px,4.4vw,36px);font-weight:800;margin-top:10px;line-height:1.15}' +
    '#lqr .lqr-p-emp{font-size:clamp(15px,2.6vw,20px);font-weight:600;opacity:.9;margin-top:3px}' +
    '#lqr .lqr-p-lin{margin:10px auto 0;padding:0;list-style:none;font-size:clamp(16px,2.8vw,22px);font-weight:600;max-width:900px}#lqr .lqr-p-lin li{margin-top:4px}' +
    '#lqr .lqr-p-lin li.mal{display:table;margin:8px auto 0;padding:5px 14px;border-radius:12px;background:#b3261e;color:#fff;font-weight:800;border:2px solid #fff}' +
    // (LAL) La tira de aviso (LECTOR.aviso): encima del resultado; lo de abajo se recorre para que no le tape el título
    '#lqr .lqr-aviso{position:absolute;z-index:8;left:0;right:0;top:0;padding:calc(9px + env(safe-area-inset-top)) 16px 9px;background:#8f1f1f;color:#fff;border-bottom:3px solid #fff;text-align:center;font-size:clamp(15px,2.6vw,21px);font-weight:900;line-height:1.2}' +
    '#lqr .lqr-aviso[hidden]{display:none}#lqr.con-aviso .lqr-arriba{padding-top:calc(74px + env(safe-area-inset-top))}#lqr.con-aviso .lqr-panel{padding-top:calc(82px + env(safe-area-inset-top))}' +
    // Su foto registrada (la primera que se le tomó), LO MÁS GRANDE POSIBLE: quien vigila compara a la persona con ella. Ocupa el
    // espacio que queda (ajustarFoto le pone el tamaño exacto, vertical 3:4); con muchos avisos, al menos ~40 % de la pantalla
    '#lqr .lqr-p-fig{flex:1 1 0;min-height:min(40vh,62vw);margin:12px 0 8px;position:relative}' +
    '#lqr .lqr-p-fig img{position:absolute;inset:0;margin:auto;box-sizing:border-box;height:100%;max-width:100%;aspect-ratio:3/4;object-fit:cover;' +
      'border-radius:22px;border:6px solid #fff;background:#0004;box-shadow:0 8px 30px #0007}' +
    '#lqr .lqr-p-fig.sin img{opacity:.15}' +
    '#lqr .lqr-p-sin{position:absolute;left:0;right:0;top:50%;transform:translateY(-50%);font-size:clamp(16px,3vw,22px);font-weight:800}' +
    '#lqr .lqr-p-barra{position:absolute;left:0;right:0;top:0;height:8px;background:#0003}' +
    '#lqr .lqr-p-barra i{display:block;height:100%;width:100%;background:#fffc;transform-origin:left;animation:lqrbarra linear forwards}' +
    '#lqr .lqr-panel.amarillo .lqr-p-barra i{background:#1d1600aa}' +
    '@keyframes lqrbarra{from{transform:scaleX(1)}to{transform:scaleX(0)}}' +
    '#lqr .lqr-p-toca{font-size:14px;font-weight:600;opacity:.8;margin-top:14px}' +
    // Los botones del resultado (TMZ: «¿No vas de salida?»), siempre a la vista: si el resultado es largo se quedan abajo, con el color
    // del resultado de fondo (lo de atrás no se encima con ellos), y la foto cede un poco de espacio
    '#lqr .lqr-panel.con-acc .lqr-p-in{background:inherit}#lqr .lqr-panel.con-acc .lqr-p-fig{min-height:min(28vh,52vw)}' +
    '#lqr .lqr-p-acc{position:sticky;bottom:0;z-index:2;background:inherit;width:100%;margin:12px auto 0;padding:6px 0;display:flex;flex-wrap:wrap;gap:10px;justify-content:center;max-width:900px}' +
    '#lqr .lqr-p-acc p{width:100%;margin:0;font-size:clamp(15px,2.8vw,20px);font-weight:800}' +
    '#lqr .lqr-p-acc button{background:#fff;color:#111;min-height:56px;padding:10px 22px;border-radius:14px;font-size:clamp(17px,3.2vw,23px);font-weight:900;box-shadow:0 3px 10px #0005}' +
    // La cuenta de la foto de la primera vez (la tableta sola: se toma sola)
    '#lqr .lqr-cuenta{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);z-index:2;pointer-events:none;font-size:min(30vw,22vh);font-weight:900;line-height:1;color:#fff;text-shadow:0 4px 28px #000d}' +
    '#lqr .lqr-cuenta[hidden]{display:none}' +
    '#lqr .lqr-p-grande{font-size:56px;line-height:1.15;margin-top:8px}#lqr .lqr-p-gtxt{font-size:16px;font-weight:800}' +
    // Sus permisos MUY visuales (CDU, regla permisosVisual de la página): un cuadro grande por clase de equipo, sin serie ni modelo
    '#lqr .lqr-p-pms{display:flex;flex-wrap:wrap;gap:12px;justify-content:center;margin-top:12px}' +
    '#lqr .lqr-p-pm{position:relative;background:#fff;color:#0b2545;border-radius:20px;padding:10px 8px 10px;width:min(30vw,190px);display:flex;flex-direction:column;align-items:center;gap:4px;box-shadow:0 4px 14px #0005}' +
    '#lqr .lqr-p-pm svg{width:min(22vw,13vh,130px);height:min(22vw,13vh,130px);stroke:currentColor;stroke-width:1.6}' +
    '#lqr .lqr-p-pm b{font-size:clamp(13px,2.7vw,22px);font-weight:900;letter-spacing:.01em;max-width:100%;overflow-wrap:anywhere}' +
    '#lqr .lqr-p-pm span{font-size:clamp(12px,2.2vw,16px);font-weight:800;color:#334155}' +
    '#lqr .lqr-p-pm i{position:absolute;top:6px;right:8px;font-style:normal;font-size:clamp(16px,3vw,22px);font-weight:900;background:#0b2545;color:#fff;border-radius:12px;padding:0 9px}' +
    '#lqr .lqr-p-pm em{font-style:normal;background:#8f1f1f;color:#fff;border-radius:8px;padding:2px 10px;font-size:clamp(13px,2.4vw,17px);font-weight:900}' +
    '#lqr .lqr-p-pm.venc{background:#ffe1e1;color:#8f1f1f}' +
    '#lqr .lqr-p-sinpm{margin:12px auto 0;display:inline-block;background:#fff;color:#0b2545;border-radius:14px;padding:8px 16px;font-size:clamp(16px,3.4vw,24px);font-weight:900}' +
    '#lqr .lqr-p-obs{margin:12px auto 0;max-width:900px;border-radius:12px;padding:10px 12px;background:#ffd54f;color:#2b1d00;border:3px solid #ff8f00}' +
    '#lqr .lqr-panel.amarillo .lqr-p-obs{background:#fff;border-color:#b45309}' +
    '#lqr .lqr-p-obs b{display:block;font-size:18px}#lqr .lqr-p-obs .ic{font-size:34px}#lqr .lqr-p-obs .tx{font-weight:800;white-space:pre-line}#lqr .lqr-p-obs .de{font-size:14px;white-space:pre-line;margin-top:2px}' +
    '#lqr .lqr-escribir{position:absolute;z-index:7;left:50%;top:50%;transform:translate(-50%,-50%);width:min(92vw,420px);background:#fff;color:#111;border-radius:18px;padding:18px;box-shadow:0 10px 40px #000a}' +
    '#lqr .lqr-escribir[hidden]{display:none}' +
    // La fotografía de la persona: un óvalo para la cara y, al tomarla, la imagen congelada para guardarla o repetirla
    '#lqr.modo-foto .lqr-marco{width:min(56vw,38vh);height:min(75vw,51vh);border-radius:50%;border-color:#fff}' +
    '#lqr.modo-foto .lqr-marco::after{display:none}' +
    '#lqr .lqr-foto-prev{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#000;display:none;z-index:1}' +
    '#lqr.congelada .lqr-foto-prev{display:block}#lqr.congelada .lqr-marco{visibility:hidden}' +
    '#lqr .lqr-p-inc{margin:12px auto 0;max-width:900px;border-radius:12px;padding:10px 12px;background:#fff;color:#5c1d00;border:3px solid #c2410c}' +
    '#lqr .lqr-panel.morado .lqr-p-inc{color:#3b0764;border-color:#3b0764;border-width:4px}#lqr .lqr-panel.morado .lqr-p-inc b{color:#6b21a8;font-size:22px}' +
    '#lqr .lqr-p-inc b{display:block;font-size:18px;color:#9a3412}#lqr .lqr-p-inc .tx{font-weight:800;white-space:pre-line}#lqr .lqr-p-inc .de{font-size:14px;white-space:pre-line;margin-top:2px}' +
    '#lqr .lqr-escribir label{display:block;font-weight:800;font-size:18px;margin-bottom:8px}' +
    '#lqr .lqr-escribir input{width:100%;box-sizing:border-box;font:inherit;font-size:30px;font-weight:800;letter-spacing:.12em;text-align:center;padding:10px;border:2px solid #888;border-radius:12px}' +
    '#lqr .lqr-escribir .err{color:#b3261e;font-weight:700;min-height:1.3em;margin-top:6px}' +
    '#lqr .lqr-escribir .bts{display:flex;gap:10px;margin-top:10px}#lqr .lqr-escribir .bts button{flex:1;background:#e8e8e8;color:#111}#lqr .lqr-escribir .bts button.prim{background:#1557b0;color:#fff}';

  var el = {};
  function armar() {
    if (el.raiz) return;
    var st0 = document.createElement('style'); st0.textContent = CSS; document.head.appendChild(st0);
    var d = document.createElement('div');
    d.id = 'lqr'; d.hidden = true;
    d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'Lector de QR');
    d.innerHTML = '<video playsinline muted autoplay></video><img class="lqr-foto-prev" alt="Fotografía tomada">' +
      '<div class="lqr-arriba"><div class="lqr-tit"></div><div class="lqr-sub"></div><div class="lqr-motor" hidden></div></div>' +
      '<div class="lqr-centro"><div class="lqr-marco"><div class="lqr-leido" aria-hidden="true">LEÍDO · consultando…</div></div>' +
        '<div class="lqr-cuenta" hidden aria-hidden="true"></div><div class="lqr-estado" aria-live="polite"></div></div>' +
      '<div class="lqr-panel" hidden aria-live="assertive"></div>' + '<div class="lqr-aviso" hidden role="alert"></div>' +
      '<div class="lqr-abajo">' +
        '<button type="button" data-a="escribir">Escribir ID</button>' +
        '<button type="button" data-a="camara">Cambiar cámara</button>' +
        '<button type="button" data-a="cancelar" class="prim">Cancelar</button>' +
        '<button type="button" data-a="salir" class="prim"><span class="lleno"></span><span class="tx">Mantén para salir</span></button>' +
        '<button type="button" data-a="foto-tomar" class="prim" hidden>📷 Tomar foto</button>' +
        '<button type="button" data-a="foto-no" hidden>Ahora no</button>' +
        '<button type="button" data-a="foto-guardar" class="prim" hidden>Guardar</button>' +
        '<button type="button" data-a="foto-repetir" hidden>Repetir</button>' +
      '</div>' +
      '<form class="lqr-escribir" hidden autocomplete="off"><label></label><input inputmode="numeric" autocomplete="off" enterkeyhint="done">' +
        '<div class="err" aria-live="polite"></div><div class="bts"><button type="button" data-a="no-escribir">Cancelar</button><button type="submit" class="prim">Registrar</button></div></form>';
    document.body.appendChild(d);
    el.raiz = d;
    el.video = d.querySelector('video');
    el.tit = d.querySelector('.lqr-tit');
    el.motor = d.querySelector('.lqr-motor');
    el.sub = d.querySelector('.lqr-sub');
    el.marco = d.querySelector('.lqr-marco');
    el.leido = d.querySelector('.lqr-leido');
    el.estado = d.querySelector('.lqr-estado');
    // La primera imagen en cuanto la cámara la tiene (antes se esperaban 300 ms fijos): ciclo() también revisa cada LISTO_MS
    ['loadeddata', 'playing'].forEach(function (ev) { el.video.addEventListener(ev, videoListo); });
    el.panel = d.querySelector('.lqr-panel');
    el.aviso = d.querySelector('.lqr-aviso');
    pintarAviso();
    el.cuenta = d.querySelector('.lqr-cuenta');
    // Tocar el resultado lo quita antes (y vuelve la cámara); el rojo (vetado) se queda su tiempo
    el.panel.addEventListener('click', function (ev) {
      if (!st || el.panel.hidden) return;
      // Un botón del resultado (mostrar: acciones; TMZ, «Voy de SALIDA»): se le avisa a la página, que enseña lo que sigue
      var b = ev.target && ev.target.closest ? ev.target.closest('[data-accion]') : null;
      if (b) {
        var de = st.panel ? st.panel.crudo : '';
        clearTimeout(st.tPanel); st.panel = null; ocultarPanel(); estado('Acerca el QR de tu credencial al recuadro');
        emitir('accion', { codigo: de, id: b.getAttribute('data-accion') });
        return;
      }
      if (el.panel.classList.contains('rojo')) return;
      clearTimeout(st.tPanel); ocultarPanel(); estado('Acerca el QR de tu credencial al recuadro');
    });
    window.addEventListener('resize', ajustarFoto);   // (la tableta gira: la foto vuelve a tomar todo el espacio)
    el.form = d.querySelector('.lqr-escribir');
    el.input = el.form.querySelector('input');
    el.label = el.form.querySelector('label');
    el.err = el.form.querySelector('.err');
    el.btEscribir = d.querySelector('[data-a=escribir]');
    el.btCamara = d.querySelector('[data-a=camara]');
    el.btCancelar = d.querySelector('[data-a=cancelar]');
    el.btSalir = d.querySelector('[data-a=salir]');
    el.btFoto = d.querySelector('[data-a=foto-tomar]');
    el.btFotoNo = d.querySelector('[data-a=foto-no]');
    el.btGuardar = d.querySelector('[data-a=foto-guardar]');
    el.btRepetir = d.querySelector('[data-a=foto-repetir]');
    el.fotoPrev = d.querySelector('.lqr-foto-prev');
    el.btFoto.onclick = function () { tomarFoto(); };
    el.btFotoNo.onclick = function () { if (st && st.foto) st.foto.fin({ cancelado: true }); };
    el.btGuardar.onclick = function () { if (st && st.foto && st.foto.img) st.foto.fin({ foto: st.foto.img }); };
    el.btRepetir.onclick = function () { repetirFoto(); };
    el.btEscribir.onclick = function () { abrirEscribir(); };
    el.btCamara.onclick = function () { cambiarCamara(); };
    el.btCancelar.onclick = function () { if (st && st.modo === 'leer') entregar({ cancelado: true }, true); };
    d.querySelector('[data-a=no-escribir]').onclick = function () { cerrarEscribir(); };
    el.form.onsubmit = function (e) { e.preventDefault(); escrito(); };
    // «Mantén para salir» (lectura continua): ver empiezaSalir. Llegan el puntero (pointer) y el toque (touch): el toque se
    // queda con la página (preventDefault en touchstart, que por eso no es pasivo) para que el sistema no lo cancele
    el.salirLleno = el.btSalir.querySelector('.lleno');
    el.salirTx = el.btSalir.querySelector('.tx');
    el.btSalir.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      try { el.btSalir.setPointerCapture(e.pointerId); } catch (x) {}
      empiezaSalir();
    });
    el.btSalir.addEventListener('touchstart', function (e) { if (e.cancelable) e.preventDefault(); empiezaSalir(); }, { passive: false });
    ['pointerup', 'pointercancel', 'lostpointercapture', 'touchend', 'touchcancel'].forEach(function (ev) { el.btSalir.addEventListener(ev, sueltaSalir); });
    el.btSalir.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') sueltaSalir(); });
    // Con la cámara abierta, ni el menú de mantener presionado ni seleccionar texto (salvo en el campo del ID)
    ['contextmenu', 'selectstart'].forEach(function (ev) {
      document.addEventListener(ev, function (e) { if (st && e.target !== el.input) e.preventDefault(); }, true);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && st && st.foto) { st.foto.fin({ cancelado: true }); return; }
      if (e.key === 'Escape' && st && !el.form.hidden) { cerrarEscribir(); return; }
      if (e.key === 'Escape' && st && st.modo === 'leer') entregar({ cancelado: true }, true);
    });
    document.addEventListener('visibilitychange', function () {
      // Al volver a la app la cámara puede haberse apagado: se vuelve a abrir
      if (document.visibilityState === 'visible' && st && !st.cerrado && (!st.stream || st.stream.getVideoTracks().every(function (t) { return t.readyState === 'ended'; })))
        abrirCamara(st).catch(function () {});
      if (document.visibilityState === 'visible' && st) pantallaEncendida();   // el navegador la soltó al ocultarse
    });
    d.addEventListener('pointerup', function () { pantallaEncendida(); });   // por si el navegador sólo la da tras un toque
  }
  function estado(txt, mal) { el.estado.textContent = txt || ''; el.estado.hidden = !txt; el.estado.className = 'lqr-estado' + (mal ? ' mal' : ''); }
  function pintarMotor() {
    if (!el.motor) return;
    var m = motor();
    var d = st && st.o.documento ? (DOC.listo ? ' · lee INE y pasaporte' : DOC.fallo ? ' · sin lectura de INE en este equipo' : ' · preparando la lectura de INE…') : '';
    el.motor.textContent = (m === 'zxing' ? '⚡ Lector rápido' : m === 'jsqr' ? 'Lector básico' : '') + (m ? d : d.slice(3));
    el.motor.hidden = !el.motor.textContent;
  }
  function quitarSeleccion() {
    try { var s = window.getSelection && window.getSelection(); if (s && s.rangeCount) s.removeAllRanges(); } catch (e) {}
  }

  /* ── Que la pantalla no se apague con la cámara abierta. La app lo hace sola; en el navegador (un iPhone con Chrome o
     Safari, desde iOS 16.4) se le pide al navegador. Si no sabe o no deja, todo sigue igual. El navegador la suelta
     cuando la página se oculta: al volver (o al tocar la cámara) se pide otra vez. ── */
  var pantalla = { lock: null, pidiendo: false };
  function liberar(l) { try { var r = l.release(); if (r && r.catch) r.catch(function () {}); } catch (e) {} }
  function pantallaEncendida() {
    var wl = navigator.wakeLock;
    if (pantalla.lock || pantalla.pidiendo || !st || !wl || typeof wl.request !== 'function' || document.visibilityState !== 'visible') return;
    var p;
    try { p = wl.request('screen'); } catch (e) { return; }
    pantalla.pidiendo = true;
    Promise.resolve(p).then(function (l) {
      pantalla.pidiendo = false;
      if (!l) return;
      if (!st) { liberar(l); return; }                   // la cámara se cerró mientras se pedía
      pantalla.lock = l;
      if (l.addEventListener) l.addEventListener('release', function () { if (pantalla.lock === l) pantalla.lock = null; });
    }, function () { pantalla.pidiendo = false; });
  }
  function pantallaLibre() { var l = pantalla.lock; pantalla.lock = null; if (l) liberar(l); }

  /* ── «Mantén para salir» (lectura continua): mantener presionado 2 segundos (que nadie salga por un toque; antes 3, como en la app: pedido del
     usuario, «Es muchísimo el tiempo que hay que dejarlo presionado… bajémoslo a presionar durante 2 segundos»). En iPhone y iPad (Safari y Chrome usan el mismo motor) mantener el dedo empezaba a seleccionar texto y el
     sistema cancelaba el toque: el botón «se soltaba» solo antes de tiempo y nunca salía. Por eso el toque del botón se
     queda con la página (touchstart, arriba) y con la cámara abierta no se puede seleccionar nada (CSS y lqr-abierto).
     Empezar dos veces (pointer y touch) no reinicia la cuenta; soltar con cualquiera de los dos la detiene. ── */
  var MANTENER_MS = 2000;
  var AVISO_SALIR = 'Para salir, mantén presionado «Mantén para salir» 2 segundos';
  var salir = { t0: 0, rel: null, tAviso: null, previo: null };
  function empiezaSalir() {
    if (salir.t0 || !st || st.modo !== 'continuo') return;
    quitarSeleccion();
    salir.t0 = Date.now();
    el.salirTx.textContent = 'Sigue presionando…';
    salir.rel = setInterval(function () {
      var f = Math.min(1, (Date.now() - salir.t0) / MANTENER_MS);
      el.salirLleno.style.width = (f * 100) + '%';
      if (f >= 1) { sueltaSalir(true); if (st && st.modo === 'continuo') cerrar(true); }
    }, 50);
  }
  /** Soltar (también es el oyente de los eventos: sinAviso es el evento). Antes de tiempo, la cámara dice cómo se sale. */
  function sueltaSalir(sinAviso) {
    if (!salir.t0) return;
    var antes = Date.now() - salir.t0 < MANTENER_MS;
    salir.t0 = 0; clearInterval(salir.rel); salir.rel = null;
    el.salirLleno.style.width = '0'; el.salirTx.textContent = 'Mantén para salir';
    if (antes && sinAviso !== true && st && st.modo === 'continuo') avisoSalir();
  }
  /** Como el aviso de la app: lo dice 3 s y vuelve a lo que decía la cámara */
  function avisoSalir() {
    if (el.estado.textContent !== AVISO_SALIR) salir.previo = { t: el.estado.textContent, mal: el.estado.classList.contains('mal') };
    estado(AVISO_SALIR);
    clearTimeout(salir.tAviso);
    salir.tAviso = setTimeout(function () {
      if (st && el.estado.textContent === AVISO_SALIR && salir.previo) estado(salir.previo.t, salir.previo.mal);
    }, 3000);
  }

  /* ── Cámara ── */
  var CLAVE_CAMARA = 'ca_qr_camara';               // {regla, elegida}: la que eligió el guardia mientras la regla no cambie
  function camaraDe(o) {
    var regla = o.camara === 'trasera' ? 'trasera' : 'frontal', g = null;
    try { g = JSON.parse(localStorage.getItem(CLAVE_CAMARA) || 'null'); } catch (e) {}
    return g && g.regla === regla && (g.elegida === 'frontal' || g.elegida === 'trasera') ? g.elegida : regla;
  }
  function cambiarCamara() {
    if (!st) return;
    st.camara = st.camara === 'trasera' ? 'frontal' : 'trasera';
    try { localStorage.setItem(CLAVE_CAMARA, JSON.stringify({ regla: st.o.camara === 'trasera' ? 'trasera' : 'frontal', elegida: st.camara })); } catch (e) {}
    abrirCamara(st).catch(function () {});
  }
  function apagar(s) {
    if (s && s.stream) s.stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) {} });
    if (s) s.stream = null;
    try { el.video.srcObject = null; } catch (e) {}
  }
  function msgCamara(e) {
    var n = e && e.name;
    if (n === 'NotAllowedError' || n === 'SecurityError') return 'No hay permiso para usar la cámara: permítelo en los ajustes del equipo.';
    if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'Este equipo no tiene una cámara disponible.';
    if (n === 'NotReadableError' || n === 'AbortError') return 'La cámara está ocupada (otra app la está usando).';
    return 'No se pudo abrir la cámara' + (e && e.message ? ': ' + e.message : '.');
  }
  function abrirCamara(s) {
    apagar(s);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia)
      return Promise.reject(new Error('Este navegador no deja usar la cámara (se necesita https).'));
    var pide = function (conLado) {
      // 1920×1080 (si la cámara no da tanto, la más cercana): con más detalle el QR se lee de más lejos, donde la cámara
      // frontal (de foco fijo) ve nítido; el lector revisa sólo la zona del recuadro, así no tarda más
      var v = { width: { ideal: 1920 }, height: { ideal: 1080 } };
      if (conLado) v.facingMode = { ideal: s.camara === 'trasera' ? 'environment' : 'user' };
      return navigator.mediaDevices.getUserMedia({ audio: false, video: v });
    };
    estado('Abriendo la cámara…');
    var tPide = ahoraMs();
    return pide(true).catch(function (e) { if (e && e.name === 'OverconstrainedError') return pide(false); throw e; }).then(function (stream) {
      if (st !== s || s.cerrado) { stream.getTracks().forEach(function (t) { t.stop(); }); return; }
      s.stream = stream;
      s.tAbierta = ahoraMs();
      var tr = stream.getVideoTracks()[0], ajustes = tr && tr.getSettings ? tr.getSettings() : {};
      medirCamara(s, tr, ajustes, s.tAbierta - tPide);
      // La frontal se ve como espejo (más natural); la imagen que se lee y la foto van sin voltear
      var frontal = ajustes.facingMode ? ajustes.facingMode === 'user' : s.camara !== 'trasera';
      el.video.className = frontal ? 'espejo' : '';
      try { if (tr && tr.applyConstraints) tr.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(function () {}); } catch (e) {}
      el.video.srcObject = stream;
      var p = el.video.play();
      if (p && p.catch) p.catch(function () {});
      estado(s.foto ? avisoFoto(s) : textoEspera(s));
      pintarMotor();
      // La primera imagen en cuanto el video la tiene: ciclo() la espera revisando cada LISTO_MS y los eventos del video
      // (loadeddata, playing: videoListo) lo adelantan. Antes se esperaban 300 ms fijos en cada toque.
      if (!s.timer && !s.leyendo) ciclo(s);
    }, function (e) { estado(msgCamara(e), true); if (s.med) s.med.error = String((e && e.name) || 'error').slice(0, 40); throw e; });
  }
  /** El video ya tiene imagen: si la cámara está esperándola, se lee ya (sin esperar al siguiente LISTO_MS) */
  function videoListo() {
    var s = st, v = el.video;
    if (!s || s.cerrado || v.readyState < 2 || !v.videoWidth) return;
    if (s.med && !s.med.tVideo) s.med.tVideo = ahoraMs();
    if (s.timer && !s.leyendo && !s.n) { clearTimeout(s.timer); s.timer = null; ciclo(s); }
  }

  /* ── Leer: una imagen tras otra ── */
  function siguiente(s, ms) {
    if (st === s && !s.cerrado && !s.entregada && !s.timer && !s.leyendo) s.timer = setTimeout(function () { ciclo(s); }, ms);
  }
  function ciclo(s) {
    s.timer = null;
    if (st !== s || s.cerrado || s.leyendo || s.entregada) return;
    var v = el.video, conZX = ZX.listo && !!ZX.w;
    quitarPista(s);
    if (v.readyState < 2 || !v.videoWidth) {
      // La cámara todavía no da imagen (recién abierta): se vuelve a ver en LISTO_MS, no en CICLO_MS (90). Si pasa mucho (la
      // cámara se apagó), ya sin prisa
      siguiente(s, ahoraMs() - (s.tAbierta || 0) < 5000 ? LISTO_MS : CICLO_MS);
      return;
    }
    if (s.med && !s.med.tVideo) s.med.tVideo = ahoraMs();
    if (!(conZX || window.jsQR) || s.escribiendo || s.foto || Date.now() < s.pausaHasta) {
      siguiente(s, CICLO_MS);
      return;
    }
    s.n = (s.n || 0) + 1;
    var t0 = ahoraMs();
    // Casi siempre la credencial está en el recuadro: se revisa la parte de la imagen DONDE ESTÁ EL RECUADRO (abajo), a su
    // tamaño real hasta MAX_LADO_ZONA (más detalle en cada cuadrito del QR y menos imagen que revisar: lee de más lejos y más
    // rápido); cada tercera vez, la imagen completa (por si la acercan fuera del recuadro)
    var w = v.videoWidth, h = v.videoHeight, completa = s.n % 3 === 0, z = zonaDelMarco(v);
    var sx = completa ? 0 : z.x, sy = completa ? 0 : z.y;
    var sw = completa ? w : z.w, sh = completa ? h : z.h, k = Math.min(1, (completa ? MAX_LADO : MAX_LADO_ZONA) / Math.max(sw, sh));
    var cw = Math.max(1, Math.round(sw * k)), ch = Math.max(1, Math.round(sh * k));
    if (!s.canvas) { s.canvas = document.createElement('canvas'); s.ctx = s.canvas.getContext('2d', { willReadFrequently: true }); }
    if (s.canvas.width !== cw || s.canvas.height !== ch) { s.canvas.width = cw; s.canvas.height = ch; }
    var img = null;
    try { s.ctx.drawImage(v, sx, sy, sw, sh, 0, 0, cw, ch); img = s.ctx.getImageData(0, 0, cw, ch); } catch (e) { img = null; }
    if (!img) { siguiente(s, CICLO_MS); return; }
    medirImagen(s, ahoraMs() - t0, completa, cw, ch);
    var donde = { sx: sx, sy: sy, kx: cw / sw, ky: ch / sh };                    // de esta imagen a la de la cámara
    if (conZX) {
      // LocalAverage y FixedThreshold, uno y otro (en la zona y en la imagen completa): FixedThreshold cuesta un tercio y lee
      // el QR más lejos o con poco contraste; LocalAverage, con la exposición mala. Con poca luz el hilo lee también con
      // LocalAverage el cuadro que pidió FixedThreshold (ver js/qr/zxing-worker.js): así no se pierde la mitad de los cuadros. El
      // costo: un QR que sólo lee LocalAverage en la zona (cuadros 1 y 5 de cada 6) espera en el peor caso 4 cuadros (antes 2).
      // De los QR que lee, entrega el más cercano al centro del RECUADRO (ref), también en la imagen completa
      var bin = s.n % 2 ? 'local' : 'fijo', ref = [(z.cx - sx) * donde.kx, (z.cy - sy) * donde.ky];
      s.leyendo = true;
      // (documentos oficiales) una de cada 4 imágenes, también los códigos que no son QR: el PDF417 o el de barras de una licencia
      var otros = !!s.o.documento && s.n % 4 === 2;
      leerZX(img, cw, ch, bin, ref, otros).then(function (r) {
        s.leyendo = false;
        if (st !== s || s.cerrado || s.entregada) return;
        if (r && r.valido && r.texto && !(r.formato && r.formato !== 'QRCode' && !otraVez(s, r.texto))) {
          var loc = esquinasZX(r.puntos);
          if (enElRecuadro(s, loc, donde, z, r.texto)) {
            s.ultimoQr = loc ? { loc: loc, sx: donde.sx, sy: donde.sy, kx: donde.kx, ky: donde.ky } : null;   // (para la foto de la cara)
            s.pista = null;
            alLeer(s, r.texto);
          }
        } else if (r && r.puntos) pista(s, r.puntos, donde, w, h);
        siguiente(s, CICLO_ZX_MS);
      });
      return;
    }
    // jsQR (mientras ZXing se baja, o si en este equipo no se puede usar). Sólo oscuro sobre claro (el carnet y las etiquetas
    // de qr.html lo son): antes 1 de cada 4 imágenes probaba sólo la imagen invertida
    var r = null, tj = ahoraMs();
    try { r = window.jsQR(img.data, cw, ch, { inversionAttempts: 'dontInvert' }); } catch (e) { r = null; }
    muestra(MED.dec, ahoraMs() - tj);
    if (r && typeof r.data === 'string' && r.data && enElRecuadro(s, r.location, donde, z, r.data)) {
      s.ultimoQr = { loc: r.location, sx: sx, sy: sy, kx: donde.kx, ky: donde.ky };     // dónde quedó el QR (para la foto de la cara)
      alLeer(s, r.data);
    }
    siguiente(s, CICLO_MS);
  }
  /* ── La tableta sola (lectura continua), sin guardia al lado: el carnet de la siguiente persona de la fila puede verse en otro lado
     de la imagen (la imagen completa se revisa cada tercera vez). Antes se aceptaba cualquiera: con dos QR a la vista las lecturas
     se turnaban y el rojo de la vetada que tiene su QR en el recuadro se alternaba con el verde de la otra persona, que además quedaba
     registrada sin haber pasado su QR. Ahora, mientras hay OTRO QR en el recuadro (su centro dentro del recuadro, visto en los
     últimos RECUADRO_RECIENTE_MS), el que está fuera no se acepta. Un QR fuera del recuadro, solo, se sigue aceptando (como antes):
     quien lo acerca en otro lado también se registra, y si en un equipo el recuadro no coincidiera bien con la imagen de su cámara
     (cada cámara la entrega distinto), la tableta seguiría leyendo. Con los botones (leer) el guardia acerca la credencial: ahí se
     acepta donde esté (de varios, el hilo de ZXing entrega el más cercano al recuadro). ── */
  var RECUADRO_RECIENTE_MS = 2000;
  function enElRecuadro(s, loc, donde, z, texto) {
    if (s.modo !== 'continuo' || !loc || !z) return true;
    var esq = [loc.topLeftCorner, loc.topRightCorner, loc.bottomRightCorner, loc.bottomLeftCorner].filter(Boolean);
    if (esq.length < 4) return true;
    var cx = donde.sx + esq.reduce(function (a, p) { return a + p.x; }, 0) / 4 / donde.kx;
    var cy = donde.sy + esq.reduce(function (a, p) { return a + p.y; }, 0) / 4 / donde.ky;
    var ahora = Date.now(), u = s.enRecuadro;
    if (cx >= z.mx && cx <= z.mx + z.mw && cy >= z.my && cy <= z.my + z.mh) { s.enRecuadro = { texto: texto, t: ahora }; return true; }
    return !(u && u.texto !== texto && ahora - u.t < RECUADRO_RECIENTE_MS);
  }
  /* ── ZXing vio un QR pero no lo pudo leer y se ve GRANDE: está muy cerca (la cámara frontal de las tabletas es de foco fijo:
     de cerca se ve borroso; el recuadro grande invita a acercarlo de más). Después de 3 imágenes seguidas así, la cámara lo
     dice; el aviso se quita solo (3 s) o con la lectura. El tamaño se mide contra la imagen de la cámara, no contra la
     pantalla. (Uno muy chico ZXing ni lo ve como QR: no hay aviso de «acércalo».) ── */
  var PISTA_LEJOS = 'Aleja un poco el QR (a un palmo de la cámara): muy cerca se ve borroso';
  var PISTA_GRANDE = 0.14;         // lado del QR / lado corto de la imagen de la cámara
  function pista(s, puntos, donde, W, H) {
    var a = puntos[0], b = puntos[1], d = puntos[3];
    if (!Array.isArray(a) || !Array.isArray(b) || !Array.isArray(d)) return;
    var lado = (Math.hypot((b[0] - a[0]) / donde.kx, (b[1] - a[1]) / donde.ky) + Math.hypot((d[0] - a[0]) / donde.kx, (d[1] - a[1]) / donde.ky)) / 2;
    var ahora = Date.now();
    if (lado / Math.min(W, H) < PISTA_GRANDE) { s.pista = null; return; }
    if (!s.pista || ahora - s.pista.ult > 1500) s.pista = { n: 0, ult: ahora };
    s.pista.n++; s.pista.ult = ahora;
    if (s.pista.n < 3 || (el.estado.classList.contains('mal') && !s.pistaHasta)) return;     // (no tapa «Ese QR no es…»)
    if (s.o.documento) {                                            // el reverso de la INE trae QR muy apretados: lo que sirve son sus renglones
      if (ahora - (s.bandaT || 0) > 2500) avisoDoc(s, AVISO_RENGLONES);
      return;
    }
    estado(PISTA_LEJOS);
    s.pistaHasta = ahora + 3000;
  }
  function quitarPista(s) {
    if (!s.pistaHasta || Date.now() < s.pistaHasta) return;
    s.pistaHasta = 0;
    if (el.estado.textContent === PISTA_LEJOS)
      estado(s.foto ? avisoFoto(s) : textoEspera(s));
  }
  /** Lo que pide la cámara mientras no hay nada que leer */
  function textoEspera(s) {
    if (s.o.documento) return s.modo === 'continuo' ? 'Enseña tu INE por atrás, tu licencia, tu pasaporte o tu QR' : 'Enseña la INE por atrás, la licencia, el pasaporte o el QR';
    return s.modo === 'continuo' ? 'Acerca el QR de tu credencial al recuadro' : 'Acerca el QR de la credencial al recuadro';
  }
  /** La parte de la imagen de la cámara que se ve dentro del recuadro (con un margen), en píxeles de la imagen: { x, y, w, h } y el
      recuadro mismo, sin el margen ({ mx, my, mw, mh }), con su centro ({ cx, cy }). El video llena la pantalla (object-fit:
      cover): se pasa de la pantalla a la imagen con su escala y lo que queda fuera; la frontal va en espejo. */
  function zonaDelMarco(v) {
    var W = v.videoWidth, H = v.videoHeight, lado = Math.round(Math.min(W, H) * 0.8);
    var centro = { x: Math.round((W - lado) / 2), y: Math.round((H - lado) / 2), w: lado, h: lado };
    centro.mx = centro.x; centro.my = centro.y; centro.mw = centro.w; centro.mh = centro.h; centro.cx = W / 2; centro.cy = H / 2;
    try {
      var vr = v.getBoundingClientRect(), mr = el.marco.getBoundingClientRect();
      if (!vr.width || !vr.height || !mr.width || !mr.height) return centro;
      var k = Math.max(vr.width / W, vr.height / H), ox = (vr.width - W * k) / 2, oy = (vr.height - H * k) / 2;
      var x = (mr.left - vr.left - ox) / k, y = (mr.top - vr.top - oy) / k, w = mr.width / k, hh = mr.height / k;
      if (v.classList.contains('espejo')) x = W - x - w;
      var m = Math.max(w, hh) * 0.25;                               // un margen: el QR puede asomar del recuadro
      var x0 = Math.max(0, Math.round(x - m)), y0 = Math.max(0, Math.round(y - m));
      var x1 = Math.min(W, Math.round(x + w + m)), y1 = Math.min(H, Math.round(y + hh + m));
      return x1 - x0 > 40 && y1 - y0 > 40 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0, mx: x, my: y, mw: w, mh: hh, cx: x + w / 2, cy: y + hh / 2 } : centro;
    } catch (e) { return centro; }
  }
  /* ── La foto de la cara al leer el QR (pedido del usuario: «La primera vez que el código QR se lea un poquito más abajo. Así la
     persona intenta poner el código QR en el cuadro de abajo. Cuando lo lee, toma la fotografía y así ya no le tapamos la cara»).
     De la MISMA imagen en la que se leyó el QR se aparta lo que queda ARRIBA del QR, en vertical 3:4 y centrado en él: ahí está
     su cara. Sólo si la página la pide (o.quiereCara: la persona no tiene foto); antes se recortaba en CADA lectura, aunque ya
     tuviera foto (56 ms con CPU ×6). Si el QR quedó muy arriba (no cabe la cara), no hay: la caseta la toma como siempre (el
     óvalo). Va en la lectura como r.caraLista (la de ESTA lectura); caraDeLectura(codigo) la sigue dando como antes. ── */
  var ultimaCara = null, CARA_VIGENTE_MS = 30000;
  /** ¿La página quiere la cara de esta lectura? (o.quiereCara; sin la opción, no) */
  function quiereCara(o, codigo) {
    try { return typeof o.quiereCara === 'function' && !!o.quiereCara(codigo); } catch (e) { return false; }
  }
  /** Dónde está la cara en la imagen de la cámara (sólo cuentas, sin dibujar nada), o null si el QR quedó muy arriba */
  function regionCara(s) {
    var q = s.ultimoQr, v = el.video, W = v.videoWidth, H = v.videoHeight;
    if (!q || !q.loc || !W || !H) return null;
    var L = q.loc, esq = [L.topLeftCorner, L.topRightCorner, L.bottomLeftCorner, L.bottomRightCorner].filter(Boolean);
    if (esq.length < 4) return null;
    var arriba = q.sy + Math.min.apply(null, esq.map(function (p) { return p.y; })) / q.ky;      // la orilla de arriba del QR
    var cx = q.sx + esq.reduce(function (a, p) { return a + p.x; }, 0) / 4 / q.kx;           // su centro, de lado a lado
    var alto = Math.round(arriba - H * 0.03);
    if (alto < H * 0.35) return null;                               // el QR muy arriba: no queda la cara
    var ancho = Math.min(W, Math.round(alto * 3 / 4));
    var k = Math.min(1, 720 / alto);
    return { x: Math.round(Math.max(0, Math.min(W - ancho, cx - ancho / 2))), ancho: ancho, alto: alto,
             cw: Math.max(1, Math.round(ancho * k)), ch: Math.max(1, Math.round(alto * k)) };
  }
  /** Dibuja la cara (de la imagen que tiene el video ahora) en un lienzo propio de esta lectura; null si no se pudo */
  function dibujarCara(g, codigo) {
    var c = document.createElement('canvas');
    c.width = g.cw; c.height = g.ch;
    try { c.getContext('2d').drawImage(el.video, g.x, 0, g.ancho, g.alto, 0, 0, c.width, c.height); } catch (e) { return null; }
    ultimaCara = { codigo: String(codigo || ''), t: Date.now(), canvas: c, b64: null };
    return c;
  }
  /** La cara como antes (síncrona, base64 o ''): la de la última lectura de ese código, si se pidió (o.quiereCara). Si no se pidió
      (la copia del equipo creía que ya tenía foto y el servidor dice que no: se la quitaron, o cayó en un día omitido, en el último
      minuto), se recorta a pedido de la foto de la credencial de ESA lectura (la misma imagen, a la mitad de detalle: hasta 960
      px), con lo que se apartó al leer (respaldoCara: sólo cuentas, sin dibujar nada). Así la foto de la primera vez sigue
      saliendo de la misma lectura, como antes. */
  function caraDeLectura(codigo) {
    var u = ultimaCara, sin0 = function (x) { return String(x || '').replace(/^0+/, ''); };
    if (!u || Date.now() - u.t > CARA_VIGENTE_MS || (codigo && sin0(codigo) !== sin0(u.codigo))) return caraDeRespaldo(codigo);
    if (u.b64 !== null) { ultimaCara = null; return u.b64; }      // (ya comprimida en su momento: no se vuelve a hacer)
    try { var d = u.canvas.toDataURL('image/jpeg', 0.85); ultimaCara = null; return d.slice(d.indexOf(',') + 1); } catch (e) { return ''; }
  }
  var respaldo = null, genFoto = 0;
  /** Al leer una credencial cuya cara no se pidió: dónde quedó la cara (cuentas) para recortarla después, si hace falta */
  function respaldoCara(s, codigo) {
    var v = el.video, g = regionCara(s);
    respaldo = g ? { codigo: String(codigo || ''), t: Date.now(), g: g, vw: v.videoWidth, gen: -1 } : null;
    return respaldo;
  }
  function caraDeRespaldo(codigo) {
    var u = respaldo, sin0 = function (x) { return String(x || '').replace(/^0+/, ''); };
    if (!u || !lienzoFoto || u.gen !== genFoto || Date.now() - u.t > CARA_VIGENTE_MS || !codigo || sin0(codigo) !== sin0(u.codigo)) return '';
    respaldo = null;
    try {
      var k = lienzoFoto.width / u.vw, g = u.g, c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(g.ancho * k)); c.height = Math.max(1, Math.round(g.alto * k));
      c.getContext('2d').drawImage(lienzoFoto, Math.round(g.x * k), 0, c.width, c.height, 0, 0, c.width, c.height);
      var d = c.toDataURL('image/jpeg', 0.85);
      return d.slice(d.indexOf(',') + 1);
    } catch (e) { return ''; }
  }
  /* ── La foto de la credencial: la misma imagen en la que se leyó (sin voltear, hasta 960 px), como la de la app. Se dibuja en un
     lienzo que se reutiliza (canvas.toBlob copia la imagen al llamarlo) y el JPEG se hace aparte, sin trabar la pantalla: antes
     el JPEG se hacía ANTES de avisar la lectura (foto 104 ms con CPU ×6). ── */
  var lienzoFoto = null;
  function dibujarFoto() {
    try {
      var v = el.video, w = v.videoWidth, h = v.videoHeight;
      if (!w || !h) return null;
      var k = Math.min(1, 960 / Math.max(w, h)), cw = Math.round(w * k), ch = Math.round(h * k);
      var c = lienzoFoto || (lienzoFoto = document.createElement('canvas'));
      if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; }
      c.getContext('2d').drawImage(v, 0, 0, cw, ch);
      genFoto++;                                                    // (otra imagen: el respaldo de la cara de antes ya no es de ésta)
      return c;
    } catch (e) { return null; }
  }
  /** Un lienzo → Promise con su JPEG en base64 ('' si no se pudo). toBlob copia la imagen en el momento de llamarlo (el lienzo se
      puede volver a usar) y comprime sin trabar la pantalla (Chromium, en sus ratos libres: ver jpegYa); si el navegador no lo
      tiene, toDataURL. */
  function jpeg(c, calidad) {
    return new Promise(function (ok) {
      var hecho = false, fin = function (x) { if (!hecho) { hecho = true; clearTimeout(t); ok(x || ''); } };
      var t = setTimeout(function () { fin(''); }, 8000);           // (por si un navegador nunca contesta: sin foto, como antes)
      try {
        if (!c) { fin(''); return; }
        if (typeof c.toBlob !== 'function') { var u = c.toDataURL('image/jpeg', calidad); fin(u.slice(u.indexOf(',') + 1)); return; }
        c.toBlob(function (b) {
          if (!b) { fin(''); return; }
          var fr = new FileReader();
          fr.onload = function () { var u = String(fr.result || ''), i = u.indexOf(','); fin(i > 0 ? u.slice(i + 1) : ''); };
          fr.onerror = function () { fin(''); };
          fr.readAsDataURL(b);
        }, 'image/jpeg', calidad);
      } catch (e) { fin(''); }
    });
  }
  /** La cara se comprime en una tarea aparte (después de avisar la lectura: la consulta al servidor ya salió), pero con toDataURL y
      no con toBlob: Chromium comprime lo de toBlob en los ratos libres del hilo de la pantalla y, con la cámara leyendo sin parar
      en un equipo lento, no hay: medido con CPU ×4, toBlob tardó hasta 1.2 s en contestar (espera 1 s y lo fuerza). La cara la
      necesita la página para el resultado de la primera vez (unos 10–35 ms, y sólo con quien no tiene foto); la foto de la
      credencial, no (es la evidencia: puede llegar después). */
  function jpegYa(c, calidad) {
    return new Promise(function (ok) {
      setTimeout(function () {
        try { var u = c ? c.toDataURL('image/jpeg', calidad) : ''; ok(u ? u.slice(u.indexOf(',') + 1) : ''); } catch (e) { ok(''); }
      }, 0);
    });
  }
  function caraLista(cc, calidad) {
    return jpegYa(cc, calidad).then(function (b) { var u = ultimaCara; if (u && u.canvas === cc) u.b64 = b; return b; });
  }
  /** Una promesa que se cumple después (la foto y la cara de la lectura continua) */
  function pendiente() { var d = {}; d.p = new Promise(function (ok) { d.ok = ok; }); return d; }
  /** En la tarea siguiente a avisar la lectura (la continua, y leer antes de cerrar la cámara): dibuja la foto y la cara y las
      comprime aparte. Sin imagen (la cámara ya se cerró) las promesas se cumplen con '' (sin foto, como antes). */
  function fotosDeLectura(s, pf, pc, reg, codigo, resp) {
    var v = el.video, hay = st === s && !s.cerrado && v.readyState >= 2 && !!v.videoWidth;
    var t0 = ahoraMs(), cf = hay && pf ? dibujarFoto() : null, cc = hay && pc ? dibujarCara(reg, codigo) : null;
    if (hay && (pf || pc)) muestra(MED.foto, ahoraMs() - t0);
    if (cf && resp && resp === respaldo) resp.gen = genFoto;        // (de esta foto se puede recortar la cara, si se pide)
    if (pf) jpeg(cf, 0.72).then(pf.ok);
    if (pc) caraLista(cc, 0.85).then(pc.ok);
  }
  function marcoBien() { el.marco.classList.add('bien'); setTimeout(function () { el.marco.classList.remove('bien'); }, 700); }
  /** Lectura continua: «LEÍDO · consultando…» en gris sobre el recuadro (sólo cambia de clase); lo quita el resultado */
  function verLeido(s) {
    el.leido.classList.add('ver');
    clearTimeout(s.tLeido);
    s.tLeido = setTimeout(ocultarLeido, 6000);                      // (si la página no enseña nada)
  }
  function ocultarLeido() { if (el.leido) el.leido.classList.remove('ver'); if (st) clearTimeout(st.tLeido); }
  function noEs(texto, c) { return c && c.clase === 'prueba' ? PRUEBA_TX : 'Ese QR no es de una credencial: «' + corto(texto) + '»'; }
  var avisoFijo = '';
  function pintarAviso() { if (!el.aviso) return; el.aviso.textContent = avisoFijo; el.aviso.hidden = !avisoFijo; el.raiz.classList.toggle('con-aviso', !!avisoFijo); }
  function alLeer(s, texto) {
    var o = s.o, c = clasificar(texto, o);
    if (s.entregada) return;                                        // (leer: ya se entregó una; la cámara se cierra en un momento)
    if (c.clase === 'otro' && o.documento && !o.tmp) { codigoDeDocumento(s, texto); return; }
    entregarLectura(s, c, texto, null);
  }
  /** doc: lo que dijo la página de un documento oficial (o.documento); null, un QR de siempre */
  function entregarLectura(s, c, texto, doc) {
    var o = s.o, ahora = Date.now(), tLeido = ahoraMs();
    if (s.modo === 'leer') {
      if (o.tmp) {
        if (c.clase === 'temporal') { clic(); marcoBien(); entregar({ codigo: c.digitos, texto: c.texto, qr: texto, leidoEn: tLeido }); return; }
        s.leido = texto;
        estado(c.clase === 'id' ? 'Ese QR es de una credencial de acceso (ID ' + c.codigo + '): aquí va el de la CREDENCIAL TEMPORAL.' : noEs(texto, c), true);
        return;
      }
      if (c.clase === 'otro' || c.clase === 'prueba') { s.leido = texto; estado(noEs(texto, c), true); return; }
      // La señal de «leído» ya, en lo que se entrega (una credencial de acceso o una temporal: la página dice qué es); la lectura
      // se entrega en este momento (la página lanza su consulta al servidor) y en la tarea siguiente se dibujan la foto y la cara
      // —antes de cerrar la cámara: cerrada ya no hay imagen— y el JPEG se hace aparte: r.fotoLista y r.caraLista
      clic();
      marcoBien();
      ultimaCara = null;                                            // (la cara de una lectura anterior ya no es de ésta)
      var r = { codigo: c.codigo, texto: c.texto, qr: doc ? 'documento' : texto, prueba: c.prueba || undefined, leidoEn: tLeido };
      if (doc) { r.documento = doc; r.desconocido = c.clase === 'desconocido' || undefined; }
      var pfL = null, pcL = null, reg = null, resp = null;
      if (c.clase === 'id') {
        reg = quiereCara(o, c.codigo) ? regionCara(s) : null;
        resp = reg || doc ? (respaldo = null) : respaldoCara(s, c.codigo);
        if (o.foto !== false && !doc) { pfL = pendiente(); r.fotoLista = pfL.p; }
        if (reg) { pcL = pendiente(); r.caraLista = pcL.p; }
      } else respaldo = null;
      lecturaMedida(s, tLeido);
      entregarYa(s, r, pfL || pcL ? function () { fotosDeLectura(s, pfL, pcL, reg, c.codigo, resp); } : null);
      return;
    }
    // Lectura continua: la misma credencial que sigue frente a la cámara no se vuelve a entregar (cada código con su hora: dos
    // credenciales a la vista no se turnan)
    var vistos = s.vistos || (s.vistos = {});
    for (var k in vistos) if (ahora - vistos[k] >= MISMA_MS) delete vistos[k];
    if (vistos[texto]) { vistos[texto] = ahora; avisarRepetido(s, c, texto); return; }
    vistos[texto] = ahora;
    if (c.clase === 'otro' || c.clase === 'prueba') { s.leido = texto; estado(noEs(texto, c), true); return; }
    s.pausaHasta = ahora + 900;
    otroCodigo(s, c.codigo);
    // Primero se avisa la lectura (la página lanza su consulta al servidor en ese momento) y después, en la tarea siguiente, se
    // dibujan la foto de la credencial y la cara. Sin sonido ni verde: sólo el letrero gris «LEÍDO · consultando…»
    var rc = { codigo: c.codigo, texto: c.texto, qr: doc ? 'documento' : texto, continuo: true, leidoEn: tLeido };
    if (doc) { rc.documento = doc; rc.desconocido = c.clase === 'desconocido' || undefined; }
    var pf = c.clase === 'id' && o.foto !== false && !doc ? pendiente() : null;
    var regC = c.clase === 'id' && quiereCara(o, c.codigo) ? regionCara(s) : null, pc = regC ? pendiente() : null;
    var respC = c.clase === 'id' && !regC && !doc ? respaldoCara(s, c.codigo) : (respaldo = null);
    if (pf) rc.fotoLista = pf.p;
    if (pc) rc.caraLista = pc.p;
    ultimaCara = null;
    verLeido(s);
    if (c.codigo) provisional(s, c.codigo);
    lecturaMedida(s, tLeido, c.codigo);
    emitir('lectura', rc);
    if (pf || pc) setTimeout(function () { fotosDeLectura(s, pf, pc, regC, c.codigo, respC); }, 0);
  }
  /** (TMZ, cuidado 59) El mismo QR sigue frente a la cámara y ya no se ve su resultado: abajo se dice que ya se leyó y qué hacer (o.avisoRepetido);
      se quita solo cuando la cámara deja de verlo. (LAL) Primero hay que ver qué QR es: el de otra planta o el de un volante se vuelve a decir en
      rojo (no se registró nada) y el de una credencial dice lo de SU resultado (mostrar: repetido). A todos les salía «ya se leyó… para marcar la
      salida, vuelve a pasarlo»: también al que no es de aquí, a quien salió en rojo y a quien acababa de marcar su salida */
  function avisarRepetido(s, c, texto) {
    var ajeno = c.clase === 'otro' || c.clase === 'prueba', de = !ajeno && s.dichos ? s.dichos[sin0(c.codigo)] : null, tx = ajeno ? noEs(texto, c) : de ? de.tx : s.o.avisoRepetido;
    if (!tx || !el.panel || !el.panel.hidden || Date.now() < s.pausaHasta) return;
    if (de) de.t = Date.now();
    estado(tx, ajeno || !!(de && de.mal));
    clearTimeout(s.tRepetido);
    s.tRepetido = setTimeout(function () { if (st === s && !s.cerrado && !s.foto) estado(textoEspera(s)); }, 1800);
  }
  /** Lectura continua: se lee OTRA credencial mientras se ve el resultado de la anterior (hasta 3 s): ese resultado ya no es de
      quien está frente a la tableta. Se quita para que se vea el letrero gris «LEÍDO · consultando…» (si no, el verde de la persona
      anterior seguía a la vista hasta el resultado de ésta: con una vetada, un verde que no es suyo). El rojo se queda su tiempo. */
  function otroCodigo(s, codigo) {
    if (!el.panel || el.panel.hidden || !s.panel || s.panel.color === 'rojo' || s.panel.codigo === sin0(codigo)) return;
    clearTimeout(s.tPanel); ocultarPanel();
  }
  function sin0(x) { return String(x == null ? '' : x).replace(/^0+/, ''); }
  /* Si la página no acusa recibo de esa lectura (LECTOR.recibido) ni enseña nada en 2.5 s, el panel dice «Leída» (como la app),
     en gris y SIN sonido: antes sonaba el tono de «OK» y, con el servidor lento en un equipo lento, podía sonar «OK» y después
     salir el rojo de una persona vetada. */
  function provisional(s, codigo) {
    clearTimeout(s.tProv);
    s.provDe = sin0(codigo);
    s.tProv = setTimeout(function () {
      if (st !== s || s.cerrado) return;
      mostrarPanel({ titulo: 'LEÍDA', nombre: '', lineas: ['ID ' + codigo], color: 'gris', segundos: 2.5, sonido: '', codigo: codigo, _provisional: true });
    }, 2500);
  }
  /** La página ya tiene esa lectura continua (está consultando al servidor): sin el panel provisional */
  function recibido(codigo) {
    var s = st, p = s && pendDe(s, codigo, 'recibido');
    if (!p) return Promise.resolve();
    p.recibido = true;
    if (s.provDe === p.codigo) clearTimeout(s.tProv);               // (el provisional es de la última lectura)
    muestra(MED.recibido, ahoraMs() - p.t);
    return Promise.resolve();
  }

  /* ══ Documentos oficiales: INE, licencia, pasaporte (sólo con o.documento: TMZ; cuidado 53) ═══════════════════════════════════
     Pedido del usuario: «Y si en TMZ validamos la entrada con documentos oficiales el principal es ine o licencia, de ahí pasaporte,
     con eso evitamos generar qr». A la par del QR, otro hilo (js/documento/documento-worker.js) busca en el recuadro los renglones
     de abajo del reverso de la INE o de la hoja del pasaporte y los lee. Lo que se decide de quién es, en la página (o.documento).
     Si ese hilo no puede arrancar en un equipo, todo lo demás sigue igual (el QR y los códigos de barras). ══ */
  var DOC = { w: null, listo: false, fallo: '', id: 0, espera: null, tardadas: 0 };
  var DOC_ESPERA_MS = 9000, DOC_CICLO_MS = 160, DOC_MAX = 1000;     // DOC_MAX: el lado más grande de la imagen que se le manda
  var DOC_OTRA_MS = 2200, DOC_VECES = 3;                            // sin reconocerlo: se vuelve a leer hasta 3 veces o 2.2 s
  var CODIGO_ESPERA_MS = 1500;                                      // un código desconocido espera a ver si el documento trae renglones
  var AVISO_RENGLONES = 'Que se vean completos los renglones de abajo de la INE (los de «<<<»), a un palmo de la cámara';
  function prepararDocumento() {
    if (DOC.w || DOC.fallo) return;
    if (window.CA_QR_SIN_DOCUMENTO) { DOC.fallo = 'apagado (pruebas)'; return; }
    if (typeof Worker !== 'function' || typeof WebAssembly !== 'object') { DOC.fallo = 'este equipo no tiene WebAssembly'; return; }
    try { DOC.w = new Worker(BASE_JS + 'documento/documento-worker.js'); } catch (e) { DOC.w = null; DOC.fallo = 'no se pudo abrir su hilo'; return; }
    DOC.w.onmessage = function (ev) {
      var d = ev.data || {};
      if (d.listo) { DOC.listo = true; pintarMotor(); return; }
      if (d.fallo) { fallaDoc(d.fallo); return; }
      var p = DOC.espera;
      if (p && d.id === p.id) { DOC.espera = null; clearTimeout(p.t); DOC.tardadas = 0; p.ok(d); }
    };
    DOC.w.onerror = function (e) { if (e && e.preventDefault) e.preventDefault(); fallaDoc('error en su hilo: ' + ((e && e.message) || '')); };
  }
  function fallaDoc(m) {
    DOC.fallo = String(m || 'falló').slice(0, 200); DOC.listo = false;
    try { if (DOC.w) DOC.w.terminate(); } catch (e) {}
    DOC.w = null;
    var p = DOC.espera; DOC.espera = null;
    if (p) { clearTimeout(p.t); p.ok(null); }
    pintarMotor();
  }
  function cicloDoc(s) {
    s.tDoc = null;
    if (st !== s || s.cerrado || s.entregada || !s.o.documento || DOC.fallo) return;
    var otra = function (ms) { if (st === s && !s.cerrado && !s.entregada && !s.tDoc) s.tDoc = setTimeout(function () { cicloDoc(s); }, ms); };
    var v = el.video;
    if (!DOC.listo || DOC.espera || v.readyState < 2 || !v.videoWidth || s.escribiendo || s.foto || Date.now() < s.pausaHasta) { otra(DOC_CICLO_MS); return; }
    var z = zonaDelMarco(v), k = Math.min(1, DOC_MAX / Math.max(z.w, z.h)), cw = Math.max(1, Math.round(z.w * k)), ch = Math.max(1, Math.round(z.h * k)), img = null;
    if (!s.lienzoDoc) { s.lienzoDoc = document.createElement('canvas'); s.ctxDoc = s.lienzoDoc.getContext('2d', { willReadFrequently: true }); }
    if (s.lienzoDoc.width !== cw || s.lienzoDoc.height !== ch) { s.lienzoDoc.width = cw; s.lienzoDoc.height = ch; }
    try { s.ctxDoc.drawImage(v, z.x, z.y, z.w, z.h, 0, 0, cw, ch); img = s.ctxDoc.getImageData(0, 0, cw, ch); } catch (e) { img = null; }
    if (!img) { otra(DOC_CICLO_MS); return; }
    var id = ++DOC.id;
    new Promise(function (ok) {
      DOC.espera = { id: id, ok: ok, t: setTimeout(function () {
        if (!DOC.espera || DOC.espera.id !== id) return;
        DOC.espera = null;
        if (++DOC.tardadas >= 3) fallaDoc('no contesta');
        ok(null);
      }, DOC_ESPERA_MS) };
      try { DOC.w.postMessage({ id: id, w: cw, h: ch, buf: img.data.buffer }, [img.data.buffer]); }
      catch (e) { var p = DOC.espera; DOC.espera = null; if (p) clearTimeout(p.t); fallaDoc('no se le pudo mandar la imagen'); ok(null); }
    }).then(function (r) {
      if (st !== s || s.cerrado || s.entregada) return;
      if (r) try { alVerDocumento(s, r, { x: z.x, y: z.y, k: k }); } catch (e) { setTimeout(function () { throw e; }); }
      // (la credencial que ya se entregó sigue enfrente: sin prisa, para no cargar la tableta)
      otra(r && r.banda ? (Date.now() - (s.docEntregadoT || 0) < 6000 ? 700 : 20) : DOC_CICLO_MS);
    });
  }
  function avisoDoc(s, tx) { estado(tx); s.avisoT = Date.now(); }
  /** Lo que contestó el hilo de una imagen (donde: de esa imagen a la de la cámara) */
  function alVerDocumento(s, r, donde) {
    var ahora = Date.now(), M = MED.doc;
    M.n++;
    if (r.chico) { M.chico++; if (ahora - (s.avisoT || 0) > 1500) avisoDoc(s, 'Acerca un poco el documento'); return; }
    if (!r.banda) return;
    s.enRecuadro = { texto: 'documento', t: ahora };                 // (el QR de quien sigue en la fila no se registra mientras tanto)
    s.bandaT = ahora; M.banda++; muestra(M.ms, +r.ms);
    var d = r.doc;
    // Los números de control de las fechas cuadran; el del documento, o el mismo número dos veces (en la INE no está publicado cómo se calcula)
    if (d && d.fechas) {
      var k = d.tipo + d.numero, u = s.docNum;
      if (!u || u.k !== k || ahora - u.t > 4000) u = s.docNum = { k: k, n: 0, t0: ahora };
      u.n++; u.t = ahora;
      if (d.ok || u.n >= 2) { M.ok++; documentoLeido(s, d, r.caja, donde); return; }
    } else M.mal++;
    if (ahora - (s.docEntregadoT || 0) > 3000 && (!el.panel || el.panel.hidden)) avisoDoc(s, 'Leyendo el documento… no lo muevas');
  }
  function documentoLeido(s, d, caja, donde) {
    var ahora = Date.now(), clave = 'doc:' + d.tipo + ':' + d.numero, vistos = s.vistos || (s.vistos = {});
    s.docEntregadoT = ahora;
    if (s.modo === 'continuo' && vistos[clave] && ahora - vistos[clave] < MISMA_MS) { vistos[clave] = ahora; return; }
    var q = null;
    try { q = s.o.documento({ clase: 'mrz', doc: d }) || null; } catch (e) { q = null; }
    if (!q) return;
    if (!q.codigo) {
      // No sabe de quién es: el nombre pudo leerse mal en esta imagen; se ve otra vez antes de decirlo
      var u = s.docDuda;
      if (!u || u.k !== clave || ahora - u.t > 4000) u = s.docDuda = { k: clave, n: 0, t0: ahora };
      u.n++; u.t = ahora;
      if (u.n < DOC_VECES && ahora - u.t0 < DOC_OTRA_MS) { avisoDoc(s, 'Leyendo el documento… no lo muevas'); return; }
    }
    s.docDuda = null;
    // Dónde está la credencial en la imagen (para apartar la cara de arriba): los renglones son la parte de abajo
    var X = donde.x + caja.x / donde.k, Y = donde.y + caja.y / donde.k, W = caja.w / donde.k, H = caja.h / donde.k, sube = d.renglones === 3 ? W * 0.52 : W * 0.62;
    s.ultimoQr = { loc: { topLeftCorner: { x: X, y: Y - sube }, topRightCorner: { x: X + W, y: Y - sube }, bottomRightCorner: { x: X + W, y: Y + H }, bottomLeftCorner: { x: X, y: Y + H } },
                   sx: 0, sy: 0, kx: 1, ky: 1 };
    s.codDoc = null;
    entregarDocumento(s, q, clave);
  }
  /** Un código que no es de una credencial: el QR de una licencia, los del reverso de la INE… */
  function codigoDeDocumento(s, texto) {
    var ahora = Date.now(), q = null, vistos = s.vistos || (s.vistos = {}), clave = 'cod:' + texto;
    if (s.modo === 'continuo' && vistos[clave] && ahora - vistos[clave] < MISMA_MS) { vistos[clave] = ahora; return; }
    try { q = s.o.documento({ clase: 'codigo', texto: texto }) || null; } catch (e) { q = null; }
    MED.doc.codigos++;
    // (la cara no se aparta de esta imagen: arriba del código está la propia licencia, con su foto y su número; se toma aparte)
    if (q && q.codigo) { s.codDoc = null; s.ultimoQr = null; entregarDocumento(s, q, clave); return; }
    // (el documento también trae renglones, o se está leyendo: ésos mandan)
    if (ahora - (s.bandaT || 0) < 1200 || ahora - (s.docEntregadoT || 0) < 2500) return;
    if (!q || q.aviso) {
      if (ahora - (s.avisoT || 0) > 1500) { if (q && q.aviso) avisoDoc(s, q.aviso); else { s.avisoT = ahora; estado('Ese código no es de una credencial ni sirve para identificar a la persona.', true); } }
      return;
    }
    var u = s.codDoc;
    if (!u || u.k !== clave || ahora - u.t > 3000) u = s.codDoc = { k: clave, t0: ahora };
    u.t = ahora;
    if (DOC.listo && ahora - u.t0 < CODIGO_ESPERA_MS) { if (ahora - (s.avisoT || 0) > 1200) avisoDoc(s, 'Leyendo el documento… no lo muevas'); return; }
    s.codDoc = null; s.ultimoQr = null;
    entregarDocumento(s, q, clave);
  }
  function entregarDocumento(s, q, clave) {
    s.docEntregadoT = Date.now();
    // (el ID tal cual viene en la base; con los ceros sólo si es puro número: «CTR-15» no es el 00015)
    var c = q.codigo ? { clase: 'id', codigo: String(q.codigo), texto: '' } : { clase: 'desconocido', codigo: '', texto: '' };
    var L = +s.o.digitosId || 0;
    if (/^\d+$/.test(c.codigo)) while (L && c.codigo.length < L) c.codigo = '0' + c.codigo;
    entregarLectura(s, c, clave, q);
  }
  /** Un código de barras que no es QR se acepta al leerlo igual dos veces */
  function otraVez(s, texto) {
    var u = s.barras, ahora = Date.now(), si = !!u && u.x === texto && ahora - u.t < 2500;
    s.barras = { x: texto, t: ahora };
    return si;
  }

  /* ── Escribir el ID (la credencial no se lee) ── */
  /** El carnet de ingreso de la planta (regla qr.carnet: CDU «AVBA-0001»): {prefijo, digitos} o null. */
  function carnetDe(o) {
    var c = o && o.qr && o.qr.carnet, pre = c && String(c.prefijo || '').replace(/[^A-Za-z]/g, '').toUpperCase();
    return pre ? { prefijo: pre, digitos: Math.max(1, Math.min(9, +c.digitos || 4)) } : null;
  }
  function abrirEscribir() {
    if (!st) return;
    var o = st.o, n = +o.digitosId || 0, c = carnetDe(o);
    st.escribiendo = true;
    // Con carnet de ingreso se escribe el número como va impreso («0001» de AVBA-0001; también sin los ceros: «1»)
    el.label.textContent = o.tmp ? 'Número de la credencial temporal'
      : c ? 'Número del carnet, sin «' + c.prefijo + '-»'
      : (n ? 'Escribe los ' + n + ' números del ID' : 'Escribe el ID');
    el.input.value = ''; el.err.textContent = '';
    el.input.maxLength = o.tmp ? 8 : (n || 12);
    // El botón dice lo que pasa al escribirlo: en la caseta, «Registrar»; el supervisor sólo consulta («Ver sus cursos»)
    el.form.querySelector('button[type=submit]').textContent = o.botonEscrito || 'Registrar';
    el.form.hidden = false;
    setTimeout(function () { try { el.input.focus(); } catch (e) {} }, 50);
  }
  function cerrarEscribir() { el.form.hidden = true; if (st) st.escribiendo = false; }
  function escrito() {
    if (!st) return;
    var o = st.o, v = String(el.input.value || '').replace(/\D/g, ''), n = +o.digitosId || 0, c = carnetDe(o);
    if (!v || !/[1-9]/.test(v)) { el.err.textContent = 'Escribe el número.'; return; }
    if (!o.tmp && n && c) {
      // Carnet de ingreso: de 1 a digitosId números; se completa con ceros como el QR («1» y «0001» → 00001)
      if (v.length > n) { el.err.textContent = 'Son ' + v.length + ' números: el carnet o el ID trae a lo más ' + n + '.'; return; }
      while (v.length < n) v = '0' + v;
    } else if (!o.tmp && n && v.length !== n) { el.err.textContent = 'El ID trae ' + n + ' números (van ' + v.length + ').'; return; }
    if (!o.tmp && !o.prueba && esPrueba(v, o)) { el.err.textContent = PRUEBA_TX; return; }     // (sólo la pantalla del supervisor)
    var r = { codigo: v, manual: true, leido: st.leido || '', leidoEn: ahoraMs() };
    if (!o.tmp && o.prueba && esPrueba(v, o)) r.prueba = true;
    cerrarEscribir();
    if (st.modo === 'leer') { entregar(r); return; }
    r.continuo = true;
    st.vistos = {};                                                 // (escrito a mano: la misma credencial ya se puede volver a leer)
    otroCodigo(st, v);
    verLeido(st);
    provisional(st, v);
    lecturaMedida(st, r.leidoEn, v);
    emitir('lectura', r);
  }

  /* ── El resultado de cada lectura (lo que manda la página con mostrar): TODA la pantalla de su color. Pedido del usuario
     («entrada continua para que cuando la tablet se quede sola, ellos mismos puedan ir haciendo su registro… Toda la pantalla
     debe aparecer en verde si está autorizado, en amarillo si tenemos alguna observación, o en rojo si está vetado»). Con su
     fotografía registrada SOLA y lo más grande posible (pedido del usuario, ya con la tableta en la planta: «Yo lo que necesito
     es solo la fotografía tomada en el primer ingreso en grande, porque la persona va a comparar a la persona que está en
     físico con la persona que aparece en pantalla, lo más grande posible»; antes iba chica, junto a la cámara en vivo): la del
     equipo al momento y, con señal, la completa en cuanto llega (fotoGrande). La barra de arriba dice cuánto falta para volver
     a la cámara; la siguiente credencial la reemplaza. ── */
  function ocultarPanel() { if (el.panel) el.panel.hidden = true; if (el.raiz) el.raiz.classList.remove('con-panel'); }
  /** La foto del panel, del tamaño exacto del espacio que le queda (vertical 3:4, sin recortarla): también al girar la tableta */
  function ajustarFoto() {
    var f = el.panel && !el.panel.hidden ? el.panel.querySelector('.lqr-p-fig') : null, im = f && f.querySelector('img');
    if (!im || !f.clientWidth || !f.clientHeight) return;
    var ancho = Math.floor(Math.min(f.clientWidth, f.clientHeight * 0.75));
    im.style.width = ancho + 'px'; im.style.height = Math.floor(ancho / 0.75) + 'px';
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  /* El ROJO (vetada, sin IMSS o SUA) se queda su tiempo: el resultado de OTRA credencial que no es rojo no lo tapa antes (con dos
     personas frente a la tableta, quien vio su rojo no debe ver enseguida un verde que no es suyo). Ese resultado se enseña en
     cuanto termina el rojo (sólo el último, si no tiene más de DIFERIDO_MS); el provisional «LEÍDA» de otra, ni eso. */
  var DIFERIDO_MS = 12000;
  function mostrarPanel(d) {
    var s = st;
    if (!s || s.cerrado) return;
    var color = { verde: 'verde', azul: 'azul', amarillo: 'amarillo', rojo: 'rojo', gris: 'gris', morado: 'morado' }[d.color] || '';
    var seg = Math.max(1, Math.min(8, +d.segundos || 2.5)), ya = Date.now();
    if (d.repetido && d.codigo) {                                    // (lo de hace más de un minuto ya no hace falta: su QR se retiró)
      s.dichos = s.dichos || {};
      for (var q in s.dichos) if (ya - s.dichos[q].t > 60000) delete s.dichos[q];
      s.dichos[sin0(d.codigo)] = { tx: String(d.repetido), mal: !!d.repetidoMal, t: ya };
    }
    if (s.panel && s.panel.color === 'rojo' && ya < s.panel.hasta && el.panel && !el.panel.hidden && color !== 'rojo' && s.panel.codigo !== sin0(d.codigo)) {
      if (!d._provisional) { s.diferido = { d: d, t: ya }; if (s.provDe === sin0(d.codigo)) clearTimeout(s.tProv); }
      return;
    }
    if (color !== 'rojo' || (s.diferido && s.diferido.d === d)) s.diferido = null;   // (otro rojo encima: lo de después sigue esperando)
    clearTimeout(s.tProv); clearTimeout(s.tPanel);
    ocultarLeido();
    // (medición: de la lectura al resultado en pantalla, cada una contra su lectura; el provisional «LEÍDA» no es el resultado)
    var pm = d._provisional ? null : pendDe(s, d.codigo, 'panel');
    if (pm) { pm.panel = true; if (ahoraMs() - pm.t < 15000) muestra(MED.resultado, ahoraMs() - pm.t); }
    s.panel = { codigo: sin0(d.codigo), crudo: d.codigo, color: color, hasta: ya + seg * 1000 };
    var h = '<div class="lqr-p-barra"><i style="animation-duration:' + seg + 's"></i></div><div class="lqr-p-in">' +
      '<div class="lqr-p-tit">' + esc(d.titulo || '') + '</div>';
    if (d.foto) h += '<figure class="lqr-p-fig"><img class="lqr-p-foto" alt="Su fotografía registrada" src="' + esc(d.foto) + '"' +
        ' onerror="this.parentNode.classList.add(\'sin\');this.nextSibling.textContent=\'Sin señal para su foto\'"><div class="lqr-p-sin"></div></figure>';
    if (d.nombre) h += '<div class="lqr-p-nom">' + esc(d.nombre) + '</div>';
    if (d.empresa) h += '<div class="lqr-p-emp">' + esc(d.empresa) + '</div>';
    if (d.incTitulo || d.incTexto) h += '<div class="lqr-p-inc"><b>' + esc(d.incTitulo || '⚠ INCIDENCIA') + '</b>' + (d.incTexto ? '<div class="tx">' + esc(d.incTexto) + '</div>' : '') +
      (d.incDetalle ? '<div class="de">' + esc(d.incDetalle) + '</div>' : '') + '</div>';
    if (d.obsTitulo || d.obsTexto) h += '<div class="lqr-p-obs"><b>' + esc(d.obsTitulo || '⚠ OBSERVACIÓN') + '</b>' + (d.obsIconos ? '<div class="ic">' + esc(d.obsIconos) + '</div>' : '') +
      (d.obsTexto ? '<div class="tx">' + esc(d.obsTexto) + '</div>' : '') + (d.obsDetalle ? '<div class="de">' + esc(d.obsDetalle) + '</div>' : '') + '</div>';
    if (d.grande) h += '<div class="lqr-p-grande">' + esc(d.grande) + '</div>' + (d.grandeTexto ? '<div class="lqr-p-gtxt">' + esc(d.grandeTexto) + '</div>' : '');
    // Sus permisos (permisos: [{svg, texto, n, vencido, nota}]; el icono lo dibuja la página: sólo se acepta un <svg> sin scripts)
    var pms = Array.isArray(d.permisos) ? d.permisos.slice(0, 8) : [];
    if (pms.length) h += '<div class="lqr-p-pms">' + pms.map(function (x) {
      var svg = /^<svg[\s>]/.test(String(x.svg || '')) && !/<script|\son\w+=/i.test(x.svg) ? x.svg : '';
      return '<div class="lqr-p-pm' + (x.vencido ? ' venc' : '') + '">' + (x.n > 1 ? '<i>×' + (+x.n) + '</i>' : '') + svg + '<b>' + esc(x.texto || '') + '</b>' +
        (x.nota ? '<span>' + esc(x.nota) + '</span>' : '') + (x.vencido ? '<em>VENCIDO</em>' : '') + '</div>';
    }).join('') + '</div>';
    else if (d.sinPermisos) h += '<div><div class="lqr-p-sinpm">🚫 SIN PERMISOS DE EQUIPOS</div></div>';
    var lin = Array.isArray(d.lineas) ? d.lineas : [];
    if (lin.length) h += '<ul class="lqr-p-lin">' + lin.map(function (x) { var o = x && typeof x === 'object'; return '<li' + (o && x.mal ? ' class="mal"' : '') + '>' + esc(o ? x.t : x) + '</li>'; }).join('') + '</ul>';
    // Botones para corregir el resultado (acciones: [{id, texto}], accionesTit): al tocar uno, el evento «accion» {codigo, id}
    var acc = Array.isArray(d.acciones) ? d.acciones.slice(0, 3) : [];
    if (acc.length) h += '<div class="lqr-p-acc">' + (d.accionesTit ? '<p>' + esc(d.accionesTit) + '</p>' : '') + acc.map(function (x) {
      return '<button type="button" data-accion="' + esc(x.id) + '">' + esc(x.texto) + '</button>';
    }).join('') + '</div>';
    h += color !== 'rojo' && !acc.length ? '<div class="lqr-p-toca">Toca la pantalla para seguir</div></div>' : '</div>';
    el.panel.className = 'lqr-panel ' + color + (acc.length ? ' con-acc' : '');
    el.panel.innerHTML = h;
    el.panel.scrollTop = 0;
    el.panel.hidden = false;
    el.raiz.classList.add('con-panel');
    // (con botones: que los de la cámara, abajo, no los tapen; en un teléfono ocupan dos renglones)
    var ab = acc.length ? el.raiz.querySelector('.lqr-abajo') : null;
    el.panel.style.paddingBottom = ab ? (ab.offsetHeight + 4) + 'px' : '';
    ajustarFoto();
    // Con señal, la foto completa en cuanto llega (mientras, la del equipo: sale al momento y sin señal)
    var im = el.panel.querySelector('.lqr-p-foto');
    if (im && d.fotoGrande && d.fotoGrande !== d.foto) {
      var g = new Image();
      g.onload = function () { if (im.isConnected) { im.src = d.fotoGrande; im.parentNode.classList.remove('sin'); } };
      g.src = d.fotoGrande;
    }
    if (d.sonido === 'incidencia') tono('incidencia');
    else if (d.sonido === 'ok' || d.sonido === 'aviso') tono(d.sonido === 'aviso');
    if (navigator.vibrate && !d._provisional) try { navigator.vibrate(d.sonido === 'incidencia' ? [300, 120, 300, 120, 300] : d.sonido === 'aviso' ? [120, 80, 120] : 60); } catch (e) {}
    s.tPanel = setTimeout(function () {
      if (st !== s) return;
      var dif = s.diferido;                                         // (lo que llegó mientras se veía el rojo)
      s.diferido = null;
      if (s.panel) s.panel.hasta = 0;                               // (el rojo ya cumplió su tiempo)
      if (dif && Date.now() - dif.t < DIFERIDO_MS) { mostrarPanel(dif.d); return; }
      ocultarPanel(); estado(textoEspera(s));
    }, seg * 1000);
  }

  /* ── Abrir y cerrar ── */
  function emitir(ev, datos) { (oyentes[ev] || []).slice().forEach(function (f) { try { f(datos); } catch (e) { setTimeout(function () { throw e; }); } }); }
  function abrir(modo, o, resolver) {
    armar();
    var s = { modo: modo, o: o || {}, resolver: resolver || null, pausaHasta: 0, n: 0, cerrado: false, escribiendo: false };
    s.camara = camaraDe(s.o);
    s.med = nuevaSesion(s);
    st = s;
    el.tit.textContent = s.o.titulo || (modo === 'continuo' ? 'LECTURA CONTINUA' : 'LEER QR');
    el.sub.textContent = s.o.subtitulo || '';
    ocultarPanel(); el.form.hidden = true;
    el.raiz.classList.toggle('centrado', !!s.o.centrado);
    el.raiz.classList.toggle('documento', !!s.o.documento);
    if (s.o.documento) { prepararDocumento(); cicloDoc(s); }
    pintarMotor();
    pintarBotones();
    el.raiz.hidden = false;
    document.documentElement.style.overflow = 'hidden';
    document.documentElement.classList.add('lqr-abierto');
    quitarSeleccion();
    pantallaEncendida();
    // El sonido se prepara con el toque que abrió la cámara (en iPhone y en algunos WebView sólo suena si empezó con un toque):
    // así el clic de «leído» se oye aunque llegue después, cuando ZXing contesta
    if (modo === 'leer') try { AC = AC || new (window.AudioContext || window.webkitAudioContext)(); if (AC.state === 'suspended') AC.resume(); } catch (e) {}
    prepararZXing();
    cargarJsQR().catch(function (e) { if (st === s && !ZX.listo) estado(e.message, true); });
    return abrirCamara(s);
  }
  function cerrar(avisar) {
    var s = st;
    if (!s) return;
    if (s.alEntregar) { var f = s.alEntregar; s.alEntregar = null; try { f(); } catch (e) {} }   // (leer: la foto de esa imagen)
    sueltaSalir(true); clearTimeout(salir.tAviso);
    if (s.foto) { clearTimeout(s.foto.t); clearInterval(s.foto.cuenta); }
    s.cerrado = true;
    clearTimeout(s.timer); clearTimeout(s.tProv); clearTimeout(s.tPanel); clearTimeout(s.tLeido); clearTimeout(s.tDoc);
    apagar(s);
    st = null;
    pantallaLibre();
    if (el.raiz) { el.raiz.hidden = true; el.form.hidden = true; ocultarPanel(); ocultarLeido(); el.cuenta.hidden = true; el.raiz.classList.remove('modo-foto', 'congelada', 'centrado', 'documento'); }
    document.documentElement.style.overflow = '';
    document.documentElement.classList.remove('lqr-abierto');
    cerrarSesion(s);                                                 // (medición: se guarda el resumen de esta cámara)
    if (avisar && s.modo === 'continuo') emitir('cerrado', {});
  }
  /* ── La fotografía de la persona (accesos.html la pide la primera vez que pasa su credencial) ──
     La misma cámara con un óvalo para la cara: «Tomar foto» congela la imagen (un recorte vertical del centro, 3:4, de
     hasta 720 px de alto) y se guarda o se repite. En la lectura continua (un equipo fijo, quizá sin guardia al lado) el
     aviso le habla a la persona, la lectura se pausa sólo FOTO_ESPERA_CONTINUO_MS (si nadie toca, sigue leyendo sin foto:
     la fila no se detiene) y la foto tomada se guarda sola a los FOTO_AUTO_GUARDAR_MS salvo que toque «Repetir». */
  var FOTO_ESPERA_MS = 45000, FOTO_ESPERA_CONTINUO_MS = 15000, FOTO_AUTO_GUARDAR_MS = 4000;
  // La tableta sola (lectura continua): la foto se toma sola después de contar (pedido del usuario: «Es tomar QR, tomar la
  // foto»); «Tomar foto» la toma antes y «Ahora no» la salta
  var FOTO_CUENTA_S = +window.CA_QR_FOTO_CUENTA_S || 3;
  var AVISO_FOTO = 'Pon su cara dentro del óvalo y toca «Tomar foto»', AVISO_FOTO_CONTINUO = 'Primera vez: mira a la cámara, la foto se toma sola en';
  function avisoFoto(s, n) { return s && s.modo === 'continuo' ? AVISO_FOTO_CONTINUO + ' ' + (n || FOTO_CUENTA_S) + '…' : AVISO_FOTO; }
  function cuentaFoto(s) {
    var f = s && s.foto;
    if (!f || s.modo !== 'continuo') return;
    clearInterval(f.cuenta);
    var n = FOTO_CUENTA_S;
    var pinta = function () { el.cuenta.textContent = n > 0 ? String(n) : ''; el.cuenta.hidden = n <= 0; if (n > 0) estado(avisoFoto(s, n)); };
    pinta();
    f.cuenta = setInterval(function () {
      if (st !== s || s.foto !== f || f.img) { clearInterval(f.cuenta); el.cuenta.hidden = true; return; }
      n--; pinta();
      if (n <= 0) { clearInterval(f.cuenta); tomarFoto(); }
    }, 1000);
  }
  function pintarBotones() {
    var s = st, f = s && s.foto, cong = !!(f && f.img);
    el.btEscribir.hidden = !!f;
    el.btCamara.hidden = cong;
    el.btCancelar.hidden = !!f || !s || s.modo !== 'leer';
    el.btSalir.hidden = !!f || !s || s.modo !== 'continuo';
    el.btFoto.hidden = !f || cong;
    el.btFotoNo.hidden = !f || cong;
    el.btGuardar.hidden = !cong;
    el.btRepetir.hidden = !cong;
  }
  function esperaFoto(s) {
    clearTimeout(s.foto.t);
    s.foto.t = setTimeout(function () { if (s.foto) s.foto.fin({ cancelado: true }); }, s.modo === 'continuo' ? FOTO_ESPERA_CONTINUO_MS : FOTO_ESPERA_MS);
  }
  function abrirFoto(o, ok) {
    armar();
    cerrarEntregada();                                              // (leer: la cámara de la lectura ya entregada)
    if (st && st.foto) { ok({ cancelado: true }); return; }          // ya se está tomando una
    if (!st) abrir('foto', o, null).catch(function () {});           // sin cámara, la pantalla dice por qué; «Ahora no» la cierra
    var s = st;
    s.foto = { img: '', t: null, fin: function (r) {
      if (!s.foto || st !== s) return;
      clearTimeout(s.foto.t); clearInterval(s.foto.cuenta); el.cuenta.hidden = true;
      s.foto = null;
      el.raiz.classList.remove('modo-foto', 'congelada');
      if (s.modo === 'foto') cerrar(false);
      else {                                                          // la lectura continua sigue
        el.tit.textContent = s.o.titulo || el.tit.textContent; el.sub.textContent = s.o.subtitulo || '';
        estado(r && r.foto ? '✔ Foto guardada. Acerca el QR de tu credencial al recuadro' : 'Acerca el QR de tu credencial al recuadro');
        s.pausaHasta = Date.now() + 1200;
        pintarBotones();
      }
      ok(r);
    } };
    esperaFoto(s);
    ocultarPanel(); ocultarLeido(); clearTimeout(s.tProv); clearTimeout(s.tPanel); cerrarEscribir();
    el.raiz.classList.add('modo-foto'); el.raiz.classList.remove('congelada');
    el.tit.textContent = o.titulo || 'FOTOGRAFÍA';
    el.sub.textContent = o.subtitulo || '';
    estado(avisoFoto(s));
    pintarBotones();
    cuentaFoto(s);
  }
  function tomarFoto() {
    var s = st, v = el.video;
    if (!s || !s.foto) return;
    clearInterval(s.foto.cuenta); el.cuenta.hidden = true;
    var w = v.videoWidth, h = v.videoHeight;
    if (!w || !h) { estado('La cámara todavía no está lista.', true); return; }
    var ch = Math.min(h, Math.round(w * 4 / 3)), cw = Math.round(ch * 3 / 4), k = Math.min(1, 720 / ch), c = document.createElement('canvas');
    c.width = Math.round(cw * k); c.height = Math.round(ch * k);
    try { c.getContext('2d').drawImage(v, Math.round((w - cw) / 2), Math.round((h - ch) / 2), cw, ch, 0, 0, c.width, c.height); }
    catch (e) { estado('No se pudo tomar la foto: inténtalo otra vez.', true); return; }
    var u = c.toDataURL('image/jpeg', 0.85);
    s.foto.img = u.slice(u.indexOf(',') + 1);
    el.fotoPrev.src = u;
    el.raiz.classList.add('congelada');
    if (s.modo === 'continuo') {                      // el equipo fijo no espera: se guarda sola, salvo «Repetir»
      estado('¿Se ve bien? Se guarda sola en ' + Math.round(FOTO_AUTO_GUARDAR_MS / 1000) + ' s; toca «Repetir» si no.');
      clearTimeout(s.foto.t);
      s.foto.t = setTimeout(function () { if (s.foto && s.foto.img) s.foto.fin({ foto: s.foto.img }); }, FOTO_AUTO_GUARDAR_MS);
    } else {
      estado('¿Se ve bien su cara? Toca «Guardar» o «Repetir».');
      esperaFoto(s);
    }
    pintarBotones();
  }
  function repetirFoto() {
    var s = st;
    if (!s || !s.foto) return;
    s.foto.img = '';
    el.raiz.classList.remove('congelada');
    estado(avisoFoto(s));
    esperaFoto(s);
    pintarBotones();
    cuentaFoto(s);
  }

  /** leer: entrega lo leído (o cancelado) y cierra la cámara */
  function entregar(r, cancelado) {
    var s = st;
    if (!s || s.modo !== 'leer' || s.entregada) return;
    var res = s.resolver;
    cerrar(false);
    if (res) res.ok(cancelado ? { cancelado: true } : r);
  }
  /** leer, una credencial leída: se entrega YA (la página lanza su consulta al servidor en ese momento) y la cámara se cierra en la
      tarea siguiente, después de dibujar la foto y la cara de esa imagen (despues). Antes la foto se dibujaba ANTES de entregar:
      con la CPU 4 veces más lenta, 32–54 ms de más antes de la consulta. Mientras tanto no se lee nada más; si la página vuelve a
      abrir la cámara (o pide la foto) antes, ésta se cierra en ese momento (cerrar corre lo pendiente). */
  function entregarYa(s, r, despues) {
    s.entregada = true;
    clearTimeout(s.timer); s.timer = null;
    s.alEntregar = despues || null;
    var res = s.resolver;
    s.resolver = null;
    setTimeout(function () { if (st === s) cerrar(false); }, 0);
    if (res) res.ok(r);
  }
  /** La cámara de una lectura ya entregada (leer) se cierra ya: para abrir otra o tomar la foto */
  function cerrarEntregada() { if (st && st.entregada) cerrar(false); }

  var LECTOR = {
    web: true, qr: true,
    disponible: function () {
      return Promise.resolve({ continuo: true, qr: true, web: true, base: false, grande: true, observaciones: true, pitido: false, foto: true, cara: true,
                               rayas: false, version: 0, camara: !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia),
                               motor: motor(), fotoLista: true, recibido: true, medicion: true, documento: DOC.listo, documentoFallo: DOC.fallo });
    },
    prepararDocumento: function () { prepararDocumento(); return Promise.resolve(); },
    /** Con qué lee ahora (para las pruebas y el diagnóstico): { motor: 'zxing' | 'jsqr' | '', version, fallo } */
    motor: function () { return { motor: motor(), version: ZX.listo ? ZX.version : '', fallo: ZX.fallo }; },
    leer: function (o) {
      cerrarEntregada();
      if (st) return Promise.reject(new Error('La cámara ya está abierta.'));
      return new Promise(function (ok, mal) {
        abrir('leer', o, { ok: ok, mal: mal }).catch(function () {
          // Sin cámara la ventana se queda abierta con el aviso: se puede escribir el ID o cancelar
        });
      });
    },
    continuo: function (o) {
      cerrarEntregada();
      if (st && st.modo === 'continuo') {           // ya está leyendo: sólo cambian el título y lo que se lee
        st.o = o || st.o; el.tit.textContent = st.o.titulo || el.tit.textContent; el.sub.textContent = st.o.subtitulo || '';
        el.raiz.classList.toggle('documento', !!st.o.documento);
        if (st.o.documento && !st.tDoc) { prepararDocumento(); cicloDoc(st); }
        return Promise.resolve();
      }
      if (st) return Promise.reject(new Error('La cámara ya está abierta.'));
      return abrir('continuo', o).catch(function (e) { cerrar(false); throw new Error(msgCamara(e)); });
    },
    mostrar: function (d) { mostrarPanel(d || {}); return Promise.resolve(); },
    aviso: function (t) { avisoFijo = String(t || ''); pintarAviso(); return Promise.resolve(); },
    foto: function (o) { return new Promise(function (ok) { abrirFoto(o || {}, ok); }); },
    caraDeLectura: caraDeLectura,
    /** La página ya tiene la lectura continua (ver «Contrato con las páginas»): cancela el panel provisional «LEÍDA» */
    recibido: recibido,
    /** Lo de la página en cada lectura (resultado_ms, consulta, consulta_ms, php_ms): sólo números y esas palabras */
    anotar: anotar,
    /** Lo medido desde el último envío (el informe que se manda a APP_DIAGNOSTICO, tipo 'medicion'); no lo borra */
    medicion: function () { return informe(); },
    base: function () { return Promise.resolve(); },
    detener: function () { cerrar(true); return Promise.resolve(); },
    addListener: function (ev, f) {
      (oyentes[ev] = oyentes[ev] || []).push(f);
      var h = { remove: function () { oyentes[ev] = (oyentes[ev] || []).filter(function (x) { return x !== f; }); return Promise.resolve(); } };
      return h;
    },
    abrir: function (o) {
      if (NATIVO && NATIVO.abrir) return NATIVO.abrir(o);
      try { window.open(o && o.url, '_blank'); } catch (e) {}
      return Promise.resolve();
    },
    clasificar: clasificar           // para las pruebas
  };
  function motor() { return ZX.listo && ZX.w ? 'zxing' : window.jsQR ? 'jsqr' : ''; }
  window.CA_LECTOR_QR = LECTOR;
  // En la planta que lee QR, el lector se baja desde ya (después puede no haber señal): ZXing y, de respaldo, jsQR
  if (window.CA_PLANTA && window.CA_PLANTA.lector === 'qr') { prepararZXing(); cargarJsQR().catch(function () {}); }
})();
