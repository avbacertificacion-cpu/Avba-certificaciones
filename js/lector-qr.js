/* ══════════════════════════════════════════════════════════════
   AVBA Control de Accesos — lector de QR en la página (las plantas que leen QR: CDU)

   Tiene la misma forma que el lector de la app (Capacitor.Plugins.LectorTarjeta), así la caseta (accesos.html) y el
   servicio médico (medico.html) lo usan sin cambiar lo demás:
     disponible()      → { continuo, qr, web, grande, observaciones, pitido: false, version: 0 }
     leer(o)           → abre la cámara hasta leer un QR: { codigo, texto, qr, foto } · escrito a mano { codigo, manual }
                         · { cancelado: true }. Con o.centrado el recuadro va al centro (el supervisor, supervisor.html: apunta
                         con la cámara de atrás al carnet); si no, abajo, como en la caseta
     continuo(o)       → la cámara queda abierta: cada credencial se avisa con el evento «lectura»; al salir (mantener
                         2 s «Mantén para salir»), «cerrado»
     mostrar(d)        → el resultado de cada lectura, a PANTALLA COMPLETA de su color (verde entrada, azul salida, amarillo
                         con algo que ver, rojo vetado, gris «leída»): título, la fotografía registrada SOLA y lo más grande
                         posible (para comparar con la persona), nombre y empresa, la observación y las incidencias en su recuadro,
                         iconos grandes y renglones, con su tono; los botones de abajo siguen a la mano y tocarla la quita
     foto(o)           → la fotografía de la persona (la primera vez que pasa su credencial): la misma cámara con un óvalo
                         para la cara, «Tomar foto», «Guardar» o «Repetir» → { foto } (JPEG en base64) · { cancelado: true }.
                         En la lectura continua (la tableta sola) se toma sola tras una cuenta de 3, se guarda sola salvo
                         «Repetir», la lectura se pausa mientras tanto y sigue sola al terminar
     caraDeLectura(id) → la foto de la cara de quien se acaba de leer (JPEG en base64) o '': el recuadro del QR va abajo, a la
                         altura del pecho, y la cara queda arriba en la MISMA imagen en la que se leyó el QR (la caseta la usa
                         como su fotografía la primera vez: sin otro paso y sin que la credencial le tape la cara)
     addListener(e, f), base(), detener(), abrir({ url })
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
  var MAX_LADO = 960;              // la imagen que se le pasa al lector (lado mayor, en píxeles)
  var CICLO_MS = 90;               // pausa entre una imagen y la siguiente (jsQR, en el hilo de la pantalla)
  var CICLO_ZX_MS = 30;            // con ZXing (en su hilo): la siguiente imagen en cuanto contesta, con una pausa corta
  var MISMA_MS = 6000;             // la misma credencial frente a la cámara no se vuelve a entregar (como la app)
  var oyentes = { lectura: [], cerrado: [] };
  var st = null;                   // la cámara abierta
  var jsqr = null;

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
      if (p && d.id === p.id) { ZX.espera = null; clearTimeout(p.t); ZX.tardadas = 0; p.ok(d.error ? null : d); }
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
        body: JSON.stringify({ action: 'APP_DIAGNOSTICO', token: s.token, payload: { reportes: [{
          uid: 'qr-' + d.getTime().toString(36) + '-' + Math.random().toString(36).slice(2, 10), tipo: 'otro', version: '',
          equipo: String(navigator.userAgent || '').slice(0, 120), pantalla: pagina,
          cuando: hoy + ' ' + z(d.getHours()) + ':' + z(d.getMinutes()) + ':' + z(d.getSeconds()),
          texto: 'El lector rápido de QR (ZXing) no pudo arrancar en este equipo: ' + String(m).slice(0, 400) +
                 '\nLa cámara sigue con el lector de respaldo (jsQR), que es más lento.\nCuenta: ' + (s.usuario || '') + ' (' + (s.rol || '') + ')' +
                 '\nPágina: ' + location.pathname + '\nNavegador: ' + (navigator.userAgent || '') }] } }) }).catch(function () {});
    } catch (e) {}
  }
  /** Una imagen (los píxeles de getImageData, que pasan al hilo sin copiarse) → { valido, texto, puntos } o null */
  function leerZX(img, w, h, invertir) {
    return new Promise(function (ok) {
      if (!ZX.w || !ZX.listo) { ok(null); return; }
      var id = ++ZX.id;
      ZX.espera = { id: id, ok: ok, t: setTimeout(function () {
        if (!ZX.espera || ZX.espera.id !== id) return;
        ZX.espera = null;
        if (++ZX.tardadas >= 3) fallaZX('no contesta');
        ok(null);
      }, ZX_ESPERA_MS) };
      try { ZX.w.postMessage({ id: id, w: w, h: h, buf: img.data.buffer, inv: !!invertir }, [img.data.buffer]); }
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

  /* ── Tono (el mismo de la caseta): uno normal; dos si hay algo que ver ── */
  var AC = null;
  function tono(atencion) {
    try {
      AC = AC || new (window.AudioContext || window.webkitAudioContext)();
      if (AC.state === 'suspended') AC.resume();
      var t = AC.currentTime + 0.01, tonos = atencion ? [[1100, 0, 0.13], [740, 0.17, 0.2]] : [[1650, 0, 0.12]];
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
    '#lqr .lqr-marco.bien{border-color:#3ddc84}' +
    '#lqr .lqr-marco::after{content:"";position:absolute;left:8%;right:8%;top:50%;height:3px;background:#3ddc84cc;animation:lqrbarre 2.2s ease-in-out infinite}' +
    '@keyframes lqrbarre{0%,100%{top:12%}50%{top:86%}}' +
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
    '#lqr .lqr-p-tit{font-size:clamp(28px,6vw,48px);font-weight:900;letter-spacing:.02em;line-height:1.1}' +
    '#lqr .lqr-p-nom{font-size:clamp(22px,4.4vw,36px);font-weight:800;margin-top:10px;line-height:1.15}' +
    '#lqr .lqr-p-emp{font-size:clamp(15px,2.6vw,20px);font-weight:600;opacity:.9;margin-top:3px}' +
    '#lqr .lqr-p-lin{margin:10px auto 0;padding:0;list-style:none;font-size:clamp(16px,2.8vw,22px);font-weight:600;max-width:900px}#lqr .lqr-p-lin li{margin-top:4px}' +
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
      '<div class="lqr-centro"><div class="lqr-marco"></div><div class="lqr-cuenta" hidden aria-hidden="true"></div><div class="lqr-estado" aria-live="polite"></div></div>' +
      '<div class="lqr-panel" hidden aria-live="assertive"></div>' +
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
    el.estado = d.querySelector('.lqr-estado');
    el.panel = d.querySelector('.lqr-panel');
    el.cuenta = d.querySelector('.lqr-cuenta');
    // Tocar el resultado lo quita antes (y vuelve la cámara); el rojo (vetado) se queda su tiempo
    el.panel.addEventListener('click', function () {
      if (!st || el.panel.hidden || el.panel.classList.contains('rojo')) return;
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
    el.motor.textContent = m === 'zxing' ? '⚡ Lector rápido' : m === 'jsqr' ? 'Lector básico' : '';
    el.motor.hidden = !m;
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
    return pide(true).catch(function (e) { if (e && e.name === 'OverconstrainedError') return pide(false); throw e; }).then(function (stream) {
      if (st !== s || s.cerrado) { stream.getTracks().forEach(function (t) { t.stop(); }); return; }
      s.stream = stream;
      var tr = stream.getVideoTracks()[0], ajustes = tr && tr.getSettings ? tr.getSettings() : {};
      // La frontal se ve como espejo (más natural); la imagen que se lee y la foto van sin voltear
      var frontal = ajustes.facingMode ? ajustes.facingMode === 'user' : s.camara !== 'trasera';
      el.video.className = frontal ? 'espejo' : '';
      try { if (tr && tr.applyConstraints) tr.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(function () {}); } catch (e) {}
      el.video.srcObject = stream;
      var p = el.video.play();
      if (p && p.catch) p.catch(function () {});
      estado(s.foto ? avisoFoto(s) : s.modo === 'continuo' ? 'Acerca el QR de tu credencial al recuadro' : 'Acerca el QR de la credencial al recuadro');
      pintarMotor();
      if (!s.timer && !s.leyendo) s.timer = setTimeout(function () { ciclo(s); }, 300);
    }, function (e) { estado(msgCamara(e), true); throw e; });
  }

  /* ── Leer: una imagen tras otra ── */
  function siguiente(s, ms) {
    if (st === s && !s.cerrado && !s.timer && !s.leyendo) s.timer = setTimeout(function () { ciclo(s); }, ms);
  }
  function ciclo(s) {
    s.timer = null;
    if (st !== s || s.cerrado || s.leyendo) return;
    var v = el.video, conZX = ZX.listo && !!ZX.w;
    quitarPista(s);
    if (!(conZX || window.jsQR) || s.escribiendo || s.foto || Date.now() < s.pausaHasta || v.readyState < 2 || !v.videoWidth) {
      siguiente(s, CICLO_MS);
      return;
    }
    s.n = (s.n || 0) + 1;
    // Casi siempre la credencial está en el recuadro: se revisa la parte de la imagen DONDE ESTÁ EL RECUADRO (abajo), a su
    // tamaño real (más detalle en cada cuadrito del QR y menos imagen que revisar: lee de más lejos y más rápido); cada tercera
    // vez, la imagen completa (por si la acercan fuera del recuadro)
    var w = v.videoWidth, h = v.videoHeight, completa = s.n % 3 === 0, z = completa ? null : zonaDelMarco(v);
    var sx = completa ? 0 : z.x, sy = completa ? 0 : z.y;
    var sw = completa ? w : z.w, sh = completa ? h : z.h, k = Math.min(1, MAX_LADO / Math.max(sw, sh));
    var cw = Math.max(1, Math.round(sw * k)), ch = Math.max(1, Math.round(sh * k));
    if (!s.canvas) { s.canvas = document.createElement('canvas'); s.ctx = s.canvas.getContext('2d', { willReadFrequently: true }); }
    if (s.canvas.width !== cw || s.canvas.height !== ch) { s.canvas.width = cw; s.canvas.height = ch; }
    var img = null;
    try { s.ctx.drawImage(v, sx, sy, sw, sh, 0, 0, cw, ch); img = s.ctx.getImageData(0, 0, cw, ch); } catch (e) { img = null; }
    if (!img) { siguiente(s, CICLO_MS); return; }
    var donde = { sx: sx, sy: sy, kx: cw / sw, ky: ch / sh };                    // de esta imagen a la de la cámara
    // Casi siempre el QR es oscuro sobre claro; de vez en cuando se prueba también al revés (blanco sobre negro)
    var invertir = s.n % 4 === 1;
    if (conZX) {
      s.leyendo = true;
      leerZX(img, cw, ch, invertir).then(function (r) {
        s.leyendo = false;
        if (st !== s || s.cerrado) return;
        if (r && r.valido && r.texto) {
          var loc = esquinasZX(r.puntos);
          s.ultimoQr = loc ? { loc: loc, sx: donde.sx, sy: donde.sy, kx: donde.kx, ky: donde.ky } : null;   // (para la foto de la cara)
          s.pista = null;
          alLeer(s, r.texto);
        } else if (r && r.puntos) pista(s, r.puntos, donde, w, h);
        siguiente(s, CICLO_ZX_MS);
      });
      return;
    }
    // jsQR (mientras ZXing se baja, o si en este equipo no se puede usar)
    var r = null;
    try { r = window.jsQR(img.data, cw, ch, { inversionAttempts: invertir ? 'onlyInvert' : 'dontInvert' }); } catch (e) { r = null; }
    if (r && typeof r.data === 'string' && r.data) {
      s.ultimoQr = { loc: r.location, sx: sx, sy: sy, kx: donde.kx, ky: donde.ky };     // dónde quedó el QR (para la foto de la cara)
      alLeer(s, r.data);
    }
    siguiente(s, CICLO_MS);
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
    estado(PISTA_LEJOS);
    s.pistaHasta = ahora + 3000;
  }
  function quitarPista(s) {
    if (!s.pistaHasta || Date.now() < s.pistaHasta) return;
    s.pistaHasta = 0;
    if (el.estado.textContent === PISTA_LEJOS)
      estado(s.foto ? avisoFoto(s) : s.modo === 'continuo' ? 'Acerca el QR de tu credencial al recuadro' : 'Acerca el QR de la credencial al recuadro');
  }
  /** La parte de la imagen de la cámara que se ve dentro del recuadro (con un margen), en píxeles de la imagen. El video llena la
      pantalla (object-fit: cover): se pasa de la pantalla a la imagen con su escala y lo que queda fuera; la frontal va en espejo. */
  function zonaDelMarco(v) {
    var W = v.videoWidth, H = v.videoHeight, lado = Math.round(Math.min(W, H) * 0.8);
    var centro = { x: Math.round((W - lado) / 2), y: Math.round((H - lado) / 2), w: lado, h: lado };
    try {
      var vr = v.getBoundingClientRect(), mr = el.marco.getBoundingClientRect();
      if (!vr.width || !vr.height || !mr.width || !mr.height) return centro;
      var k = Math.max(vr.width / W, vr.height / H), ox = (vr.width - W * k) / 2, oy = (vr.height - H * k) / 2;
      var x = (mr.left - vr.left - ox) / k, y = (mr.top - vr.top - oy) / k, w = mr.width / k, hh = mr.height / k;
      if (v.classList.contains('espejo')) x = W - x - w;
      var m = Math.max(w, hh) * 0.25;                               // un margen: el QR puede asomar del recuadro
      var x0 = Math.max(0, Math.round(x - m)), y0 = Math.max(0, Math.round(y - m));
      var x1 = Math.min(W, Math.round(x + w + m)), y1 = Math.min(H, Math.round(y + hh + m));
      return x1 - x0 > 40 && y1 - y0 > 40 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : centro;
    } catch (e) { return centro; }
  }
  /* ── La foto de la cara al leer el QR (pedido del usuario: «La primera vez que el código QR se lea un poquito más abajo. Así la
     persona intenta poner el código QR en el cuadro de abajo. Cuando lo lee, toma la fotografía y así ya no le tapamos la cara»).
     De la MISMA imagen en la que se leyó el QR se guarda (en memoria, sin comprimir todavía) lo que queda ARRIBA del QR, en
     vertical 3:4 y centrado en él: ahí está su cara. La caseta la pide (caraDeLectura) sólo si la persona no tiene foto. Si el
     QR quedó muy arriba (no cabe la cara), no hay: la caseta la toma como siempre (el óvalo). ── */
  var ultimaCara = null, CARA_VIGENTE_MS = 30000;
  function capturarCara(s, codigo) {
    ultimaCara = null;
    var q = s.ultimoQr, v = el.video, W = v.videoWidth, H = v.videoHeight;
    if (!q || !q.loc || !W || !H) return;
    var L = q.loc, esq = [L.topLeftCorner, L.topRightCorner, L.bottomLeftCorner, L.bottomRightCorner].filter(Boolean);
    if (esq.length < 4) return;
    var arriba = q.sy + Math.min.apply(null, esq.map(function (p) { return p.y; })) / q.ky;      // la orilla de arriba del QR
    var cx = q.sx + esq.reduce(function (a, p) { return a + p.x; }, 0) / 4 / q.kx;           // su centro, de lado a lado
    var alto = Math.round(arriba - H * 0.03);
    if (alto < H * 0.35) return;                                    // el QR muy arriba: no queda la cara
    var ancho = Math.min(W, Math.round(alto * 3 / 4));
    var x = Math.round(Math.max(0, Math.min(W - ancho, cx - ancho / 2)));
    var k = Math.min(1, 720 / alto), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(ancho * k)); c.height = Math.max(1, Math.round(alto * k));
    try { c.getContext('2d').drawImage(v, x, 0, ancho, alto, 0, 0, c.width, c.height); } catch (e) { return; }
    ultimaCara = { codigo: String(codigo || ''), t: Date.now(), canvas: c };
  }
  function caraDeLectura(codigo) {
    var u = ultimaCara, sin0 = function (x) { return String(x || '').replace(/^0+/, ''); };
    if (!u || Date.now() - u.t > CARA_VIGENTE_MS || (codigo && sin0(codigo) !== sin0(u.codigo))) return '';
    try { var d = u.canvas.toDataURL('image/jpeg', 0.85); ultimaCara = null; return d.slice(d.indexOf(',') + 1); } catch (e) { return ''; }
  }
  /** La foto de la credencial: la misma imagen en la que se leyó (sin voltear), JPEG en base64 como la de la app. */
  function foto(s) {
    try {
      var v = el.video, w = v.videoWidth, h = v.videoHeight, k = Math.min(1, 960 / Math.max(w, h));
      var c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
      c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
      var u = c.toDataURL('image/jpeg', 0.72), i = u.indexOf(',');
      return i > 0 ? u.slice(i + 1) : undefined;
    } catch (e) { return undefined; }
  }
  function marcoBien() { el.marco.classList.add('bien'); setTimeout(function () { el.marco.classList.remove('bien'); }, 700); }
  function noEs(texto, c) { return c && c.clase === 'prueba' ? PRUEBA_TX : 'Ese QR no es de una credencial: «' + corto(texto) + '»'; }
  function alLeer(s, texto) {
    var o = s.o, c = clasificar(texto, o), ahora = Date.now();
    if (s.modo === 'leer') {
      if (o.tmp) {
        if (c.clase === 'temporal') { marcoBien(); entregar({ codigo: c.digitos, texto: c.texto, qr: texto }); return; }
        s.leido = texto;
        estado(c.clase === 'id' ? 'Ese QR es de una credencial de acceso (ID ' + c.codigo + '): aquí va el de la CREDENCIAL TEMPORAL.' : noEs(texto, c), true);
        return;
      }
      if (c.clase === 'otro' || c.clase === 'prueba') { s.leido = texto; estado(noEs(texto, c), true); return; }
      marcoBien();
      capturarCara(s, c.codigo);
      entregar({ codigo: c.codigo, texto: c.texto, qr: texto, prueba: c.prueba || undefined, foto: o.foto === false ? undefined : foto(s) });
      return;
    }
    // Lectura continua: la misma credencial que sigue frente a la cámara no se vuelve a entregar
    if (s.ultimo && s.ultimo.texto === texto && ahora - s.ultimo.visto < MISMA_MS) { s.ultimo.visto = ahora; return; }
    s.ultimo = { texto: texto, visto: ahora };
    if (c.clase === 'otro' || c.clase === 'prueba') { s.leido = texto; estado(noEs(texto, c), true); return; }
    marcoBien();
    s.pausaHasta = ahora + 900;
    estado('Leído: ' + c.codigo);
    if (c.clase === 'id') capturarCara(s, c.codigo);
    var r = { codigo: c.codigo, texto: c.texto, qr: texto, continuo: true, foto: o.foto === false ? undefined : foto(s) };
    provisional(s, c.codigo);
    emitir('lectura', r);
  }
  /* Si la página no dice nada de esa lectura en 2.5 s, el panel dice «Leída» (como la app) */
  function provisional(s, codigo) {
    clearTimeout(s.tProv);
    s.tProv = setTimeout(function () {
      if (st !== s || s.cerrado) return;
      mostrarPanel({ titulo: 'LEÍDA', nombre: '', lineas: ['ID ' + codigo], color: 'gris', segundos: 2.5, sonido: 'ok' });
    }, 2500);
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
    var r = { codigo: v, manual: true, leido: st.leido || '' };
    if (!o.tmp && o.prueba && esPrueba(v, o)) r.prueba = true;
    cerrarEscribir();
    if (st.modo === 'leer') { entregar(r); return; }
    r.continuo = true;
    st.ultimo = null;
    provisional(st, v);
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
  function mostrarPanel(d) {
    var s = st;
    if (!s || s.cerrado) return;
    clearTimeout(s.tProv); clearTimeout(s.tPanel);
    var color = { verde: 'verde', azul: 'azul', amarillo: 'amarillo', rojo: 'rojo', gris: 'gris' }[d.color] || '';
    var seg = Math.max(1, Math.min(8, +d.segundos || 2.5));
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
    if (lin.length) h += '<ul class="lqr-p-lin">' + lin.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
    h += color !== 'rojo' ? '<div class="lqr-p-toca">Toca la pantalla para seguir</div></div>' : '</div>';
    el.panel.className = 'lqr-panel ' + color;
    el.panel.innerHTML = h;
    el.panel.scrollTop = 0;
    el.panel.hidden = false;
    el.raiz.classList.add('con-panel');
    ajustarFoto();
    // Con señal, la foto completa en cuanto llega (mientras, la del equipo: sale al momento y sin señal)
    var im = el.panel.querySelector('.lqr-p-foto');
    if (im && d.fotoGrande && d.fotoGrande !== d.foto) {
      var g = new Image();
      g.onload = function () { if (im.isConnected) { im.src = d.fotoGrande; im.parentNode.classList.remove('sin'); } };
      g.src = d.fotoGrande;
    }
    if (d.sonido === 'ok' || d.sonido === 'aviso') tono(d.sonido === 'aviso');
    if (navigator.vibrate) try { navigator.vibrate(d.sonido === 'aviso' ? [120, 80, 120] : 60); } catch (e) {}
    s.tPanel = setTimeout(function () { if (st === s) { ocultarPanel(); estado('Acerca el QR de tu credencial al recuadro'); } }, seg * 1000);
  }

  /* ── Abrir y cerrar ── */
  function emitir(ev, datos) { (oyentes[ev] || []).slice().forEach(function (f) { try { f(datos); } catch (e) { setTimeout(function () { throw e; }); } }); }
  function abrir(modo, o, resolver) {
    armar();
    var s = { modo: modo, o: o || {}, resolver: resolver || null, pausaHasta: 0, n: 0, cerrado: false, escribiendo: false };
    s.camara = camaraDe(s.o);
    st = s;
    el.tit.textContent = s.o.titulo || (modo === 'continuo' ? 'LECTURA CONTINUA' : 'LEER QR');
    el.sub.textContent = s.o.subtitulo || '';
    ocultarPanel(); el.form.hidden = true;
    el.raiz.classList.toggle('centrado', !!s.o.centrado);
    pintarBotones();
    el.raiz.hidden = false;
    document.documentElement.style.overflow = 'hidden';
    document.documentElement.classList.add('lqr-abierto');
    quitarSeleccion();
    pantallaEncendida();
    prepararZXing();
    cargarJsQR().catch(function (e) { if (st === s && !ZX.listo) estado(e.message, true); });
    return abrirCamara(s);
  }
  function cerrar(avisar) {
    var s = st;
    if (!s) return;
    sueltaSalir(true); clearTimeout(salir.tAviso);
    if (s.foto) { clearTimeout(s.foto.t); clearInterval(s.foto.cuenta); }
    s.cerrado = true;
    clearTimeout(s.timer); clearTimeout(s.tProv); clearTimeout(s.tPanel);
    apagar(s);
    st = null;
    pantallaLibre();
    if (el.raiz) { el.raiz.hidden = true; el.form.hidden = true; ocultarPanel(); el.cuenta.hidden = true; el.raiz.classList.remove('modo-foto', 'congelada', 'centrado'); }
    document.documentElement.style.overflow = '';
    document.documentElement.classList.remove('lqr-abierto');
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
    ocultarPanel(); clearTimeout(s.tProv); clearTimeout(s.tPanel); cerrarEscribir();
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
    if (!s || s.modo !== 'leer') return;
    var res = s.resolver;
    cerrar(false);
    if (res) res.ok(cancelado ? { cancelado: true } : r);
  }

  var LECTOR = {
    web: true, qr: true,
    disponible: function () {
      return Promise.resolve({ continuo: true, qr: true, web: true, base: false, grande: true, observaciones: true, pitido: false, foto: true, cara: true,
                               rayas: false, version: 0, camara: !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia),
                               motor: motor() });
    },
    /** Con qué lee ahora (para las pruebas y el diagnóstico): { motor: 'zxing' | 'jsqr' | '', version, fallo } */
    motor: function () { return { motor: motor(), version: ZX.listo ? ZX.version : '', fallo: ZX.fallo }; },
    leer: function (o) {
      if (st) return Promise.reject(new Error('La cámara ya está abierta.'));
      return new Promise(function (ok, mal) {
        abrir('leer', o, { ok: ok, mal: mal }).catch(function () {
          // Sin cámara la ventana se queda abierta con el aviso: se puede escribir el ID o cancelar
        });
      });
    },
    continuo: function (o) {
      if (st && st.modo === 'continuo') {           // ya está leyendo: sólo cambian el título y lo que se lee
        st.o = o || st.o; el.tit.textContent = st.o.titulo || el.tit.textContent; el.sub.textContent = st.o.subtitulo || '';
        return Promise.resolve();
      }
      if (st) return Promise.reject(new Error('La cámara ya está abierta.'));
      return abrir('continuo', o).catch(function (e) { cerrar(false); throw new Error(msgCamara(e)); });
    },
    mostrar: function (d) { mostrarPanel(d || {}); return Promise.resolve(); },
    foto: function (o) { return new Promise(function (ok) { abrirFoto(o || {}, ok); }); },
    caraDeLectura: caraDeLectura,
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
