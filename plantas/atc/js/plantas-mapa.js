/* ══════════════════════════════════════════════════════════════
   EL MAPA DEL MENÚ DE LAS PLANTAS (plantas.php): México de noche, en perspectiva, con un haz de luz en cada central

   Pedido del usuario (24/12/2026): «necesito que ese menú donde aparecen las plantas sea extremadamente atractivo. Visualmente se vea muy
   impresionante». Es adorno: el menú son las tarjetas (ligas normales), y sin este archivo funciona igual.
     · Todas las plantas, en dorado (CA_MAPA(claves) deja en azul las que se le digan). Al pasar por una tarjeta (o llegar con el teclado) su haz crece y sale su
       nombre; si nadie toca nada, va recorriendo las plantas.
     · Ligero para las tabletas: lo dibuja en un <canvas>, a 30 cuadros por segundo, y se detiene si el mapa no se ve o la pestaña está
       atrás. Con «reducir movimiento», queda quieto.
     · También inclina cada tarjeta hacia el ratón (sólo con ratón).
   El contorno es de Natural Earth (dominio público; world-atlas, countries-50m), en grados: x = (longitud + 102) · cos 23.6°, y = latitud − 23.6.
   ══════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  // El contorno, en centésimas de grado: «x y,x y…»
  var CONTORNO = (
    '-1386 893,-1166 912,-1176 891,-829 773,-570 773,-569 818,-407 817,-267 698,-220 597,-115 540,-82 562,-56 615,-25 627,51 618,' +
    '114 558,156 473,228 395,233 346,265 285,424 227,445 236,397 79,381 -109,388 -149,429 -204,421 -233,423 -203,389 -157,441 -288,' +
    '508 -373,523 -426,570 -479,557 -478,625 -490,691 -543,835 -513,876 -493,919 -488,924 -507,959 -514,983 -498,968 -471,' +
    '1032 -425,1036 -387,1055 -365,1067 -259,1116 -232,1240 -203,1351 -215,1357 -205,1339 -205,1363 -198,1391 -218,1395 -245,' +
    '1312 -396,1336 -402,1314 -425,1329 -431,1296 -533,1276 -477,1209 -564,1179 -563,1177 -578,1009 -578,1009 -635,970 -634,' +
    '1061 -721,1059 -753,940 -753,897 -832,909 -853,895 -906,809 -815,699 -732,733 -758,673 -740,676 -725,661 -731,651 -718,' +
    '640 -732,660 -739,503 -795,389 -763,297 -707,212 -688,106 -640,7 -564,-132 -527,-175 -477,-269 -429,-319 -362,-336 -322,' +
    '-299 -302,-322 -279,-297 -248,-294 -211,-334 -161,-348 -97,-452 28,-528 87,-507 76,-505 89,-545 102,-575 148,-554 147,' +
    '-622 194,-644 188,-631 213,-670 203,-680 243,-652 265,-667 293,-686 311,-711 310,-728 348,-768 363,-787 394,-782 426,-836 437,' +
    '-931 542,-1013 705,-1012 758,-1065 775,-1078 796,-1095 803,-1113 791,-1185 830,-1172 805,-1181 756,-1157 656,-1077 577,' +
    '-1054 533,-1027 520,-1017 491,-996 482,-984 423,-947 392,-904 308,-889 298,-897 328,-877 311,-852 219,-796 127,-794 74,' +
    '-767 50,-757 74,-680 -12,-687 -44,-734 -71,-766 1,-923 124,-923 197,-951 261,-1010 298,-1022 335,-1063 312,-1141 362,' +
    '-1191 414,-1195 424,-1127 427,-1106 408,-1124 433,-1104 483,-1185 575,-1253 616,-1289 720,-1310 737,-1343 796,-1340 825,' +
    '-1386 893').split(',').map(function (p) { p = p.split(' '); return [p[0] / 100, p[1] / 100]; });
  // Los puntos: por renglón, su número y dónde empieza y cuántos hay en cada tramo (malla de 0.40°)
  var RENGLONES = (
    '-25 21 2,-24 21 2,-23 20 3,-22 10 5 19 5,-21 8 8 17 10,-20 6 20,-19 4 21,-18 3 23,-17 1 24,-16 -1 32,-15 -3 20 19 12 32 1,' +
    '-14 -4 19 25 7,-13 -6 20 25 8,-12 -6 20 26 8,-11 -8 21 26 7,-10 -8 21 27 7,-9 -8 19 26 9,-8 -7 18 27 8,-7 -7 18 27 8,' +
    '-6 -7 18 31 2 34 1,-5 -8 18,-4 -8 18,-3 -9 19,-2 -9 19,-1 -19 2 -10 20,0 -19 2 -10 20,1 -20 2 -11 21,2 -21 3 -12 22,' +
    '3 -23 3 -14 24,4 -23 3 -14 25,5 -23 2 -15 26,6 -23 2 -16 28,7 -23 2 -17 27,8 -24 3 -16 24,9 -25 2 -18 24,10 -27 5 -18 24,' +
    '11 -29 5 -20 26,12 -29 1 -27 3 -19 25,13 -31 1 -28 3 -21 25,14 -27 2 -22 26,15 -28 2 -23 26,16 -29 3 -23 20 -2 5,' +
    '17 -30 4 -24 19 -2 4,18 -31 3 -24 19,19 -32 3 -25 19,20 -32 4 -25 19,21 -32 3 -25 17,22 -32 3 -25 17,23 -34 5 -28 6 -14 4,' +
    '24 -33 8,25 -34 6,26 -32 3').split(',').map(function (r) { return r.split(' ').map(Number); });
  // Dónde está cada planta [x, y, alto del haz]. Las que comparten lugar van un poco separadas y con distinto alto, para que se lean
  var LUGARES = { atc: [3.62, -0.95, 6.1], atv: [3.95, -0.3, 3.8], etk: [4.15, -1.5, 2.7], tmz: [2.2, -2.3, 2.9], tmh: [2.95, -2.85, 1.5],
                  cdu: [2.15, 2.0, 4.6], nrs: [1.35, 2.55, 3.1], lal: [-1.33, 1.98, 3.2], tpd: [-6.7, 2.3, 3.8], tbt: [-6.05, 1.7, 2.4], bjt: [-13.3, 8.2, 2.6], lvt: [6.58, -6.95, 3.4] };
  var RED = [['bjt', 'tpd'], ['tpd', 'lal'], ['lal', 'nrs'], ['cdu', 'atv'], ['atc', 'tmz'], ['tmh', 'lvt'], ['tpd', 'tmz'], ['etk', 'lvt'], ['bjt', 'lal']];
  // Dos lienzos: en «suelo» va lo que no cambia (el país y sus puntos; se dibuja una vez) y en «luces», cada cuadro, lo que se mueve
  var caja = document.getElementById('mapa'), suelo = document.getElementById('suelo'), lienzo = document.getElementById('luces'), g = lienzo && lienzo.getContext && lienzo.getContext('2d');
  if (!g) return;
  var quieto = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  var tarjetas = {}, PLANTAS = [];
  Array.prototype.forEach.call(document.querySelectorAll('.planta[data-clave]'), function (a) {
    var c = a.getAttribute('data-clave'), l = LUGARES[c], t = function (q) { var e = a.querySelector(q); return e ? e.textContent : ''; };
    tarjetas[c] = a;
    if (l) PLANTAS.push({ clave: c, x: l[0], y: l[1], alto: l[2], siglas: t('b'), nombre: t('strong'), viva: true, corre: 0, fuerza: 0 });
  });
  var de = {}; PLANTAS.forEach(function (p) { de[p.clave] = p; });

  var PUNTOS = [], S = 0.40;
  RENGLONES.forEach(function (r) {
    for (var i = 1; i < r.length; i += 2) for (var c = r[i]; c < r[i] + r[i + 1]; c++) {
      var x = (c + (r[0] & 1 ? 0.5 : 0)) * S, y = r[0] * S * 0.866;
      PUNTOS.push([x, y, 0]);
    }
  });

  // ── La cámara: fija; el mapa se inclina hacia el ratón con CSS (.mapa) ──
  var an = 0, al = 0, U = 1, cx = 0, cy = 0, F = 46, SA = Math.sin(0.74), CA = Math.cos(0.74), chico = false;
  function medir() {
    var r = caja.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, matchMedia('(hover: none)').matches ? 1.5 : 2); an = caja.offsetWidth || r.width; al = caja.offsetHeight || r.height; chico = an < 861;
    [suelo, lienzo].forEach(function (c) { c.width = Math.round(an * dpr); c.height = Math.round(al * dpr); c.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0); });
    var tope = Math.min(an, 1500);
    U = chico ? Math.min(an / 29.5, (al - 225) / 13.4) : Math.min(tope * 0.64 / 28.5, al / 17);
    cx = chico ? an / 2 - U * 0.4 : an / 2 + tope * 0.5 - U * 15.4 - 14; cy = chico ? al - U * 7.4 - 24 : al * 0.545;
    PUNTOS.forEach(function (d) {                                      // d[2]: qué tan cerca está de una central (de 0 a 1)
      d[2] = 0; PLANTAS.forEach(function (p) { var r = Math.hypot(d[0] - p.x, d[1] - p.y); d[2] = Math.max(d[2], Math.exp(-r * r / 1.6) * (p.viva ? 1 : 0.5)); });
      var p = pro(d[0], d[1], 0); d[3] = p[0]; d[4] = p[1]; d[5] = p[2];
    });
    pintarSuelo();
  }
  function pro(x, y, z) { var k = F / (F + y * CA - z * SA); return [cx + x * k * U, cy - (y * SA + z * CA) * k * U, k]; }        // del mapa a la pantalla
  function rgba(c, a) { return 'rgba(' + c + ',' + a + ')'; }
  var ORO = '255,198,92', AZUL = '99,220,255';

  // ── Cuál va encendida ──
  var foco = '', ondas = [], turno = 0, sigue = 0, mandan = false, INICIO = performance.now();
  function encender(c) {
    if (c === foco) return; foco = c;
    var p = de[c]; if (p) ondas.push({ x: p.x, y: p.y, t: performance.now(), oro: p.viva }); if (ondas.length > 4) ondas.shift();
    if (quieto) { PLANTAS.forEach(function (q) { q.fuerza = q.clave === foco ? 1 : 0; }); dibujar(performance.now()); }
  }
  function recorrer(ahora) {
    if (mandan || quieto || !PLANTAS.length || ahora < sigue) return;
    sigue = ahora + 2800; encender(PLANTAS[turno % PLANTAS.length].clave); turno++;
  }

  /** Lo que no cambia: la placa (el canto, la cara y la orilla encendida) y los puntos, más claros cerca de una central. */
  function pintarSuelo() {
    var s = suelo.getContext('2d'), i, p = pro(-14, 9, 0), q = pro(10, -9, 0), cara = s.createLinearGradient(p[0], p[1], q[0], q[1]), tam = Math.max(1.1, U * 0.085);
    function trazar(z) { s.beginPath(); CONTORNO.forEach(function (c, n) { var x = pro(c[0], c[1], z); if (n) s.lineTo(x[0], x[1]); else s.moveTo(x[0], x[1]); }); s.closePath(); }
    s.clearRect(0, 0, an, al); s.lineJoin = 'round';
    for (i = 3; i >= 1; i--) { trazar(-i * 0.24); s.fillStyle = 'rgba(8,38,92,.34)'; s.fill(); s.strokeStyle = 'rgba(70,160,255,' + (0.05 + 0.05 * (3 - i)) + ')'; s.lineWidth = 1; s.stroke(); }
    cara.addColorStop(0, 'rgba(18,74,160,.74)'); cara.addColorStop(0.55, 'rgba(13,58,134,.82)'); cara.addColorStop(1, 'rgba(34,40,120,.8)');
    trazar(0); s.fillStyle = cara; s.fill();
    s.save(); s.shadowColor = 'rgba(80,200,255,.9)'; s.shadowBlur = 24; s.strokeStyle = 'rgba(130,225,255,.85)'; s.lineWidth = 1.3; s.stroke(); s.restore();
    s.globalCompositeOperation = 'lighter';
    PUNTOS.forEach(function (d) { var x = tam * d[5]; s.globalAlpha = 0.30 + d[2] * 0.42; s.fillStyle = d[2] > 0.55 ? '#ffe2a6' : '#86d3ff'; s.fillRect(d[3] - x / 2, d[4] - x / 2, x, x); });
    s.globalAlpha = 1; s.globalCompositeOperation = 'source-over';
  }

  function dibujar(ahora) {
    var t = (ahora - INICIO) / 1000, abre = quieto ? 1 : Math.max(0, Math.min(1, (t - 0.6) / 0.9)), i;
    g.clearRect(0, 0, an, al); g.lineJoin = 'round'; g.globalCompositeOperation = 'lighter';

    // La onda que sale de la planta encendida: sólo los puntos por donde va pasando
    var tam = Math.max(1.3, U * 0.105), vivas = ondas.filter(function (o) { return ahora - o.t < 2600; });
    if (vivas.length) for (i = 0; i < PUNTOS.length; i++) {
      var d = PUNTOS[i], a = 0;
      for (var j = 0; j < vivas.length; j++) { var o = vivas[j], e = (ahora - o.t) / 1000, r = Math.hypot(d[0] - o.x, d[1] - o.y) - e * 7.5; if (r * r < 3) a += Math.exp(-r * r / 0.9) * (1 - e / 2.6); }
      if (a < 0.05) continue;
      var s = tam * d[5]; g.globalAlpha = Math.min(1, a); g.fillStyle = '#c9ecff'; g.fillRect(d[3] - s / 2, d[4] - s / 2 - a * U * 0.32, s, s);
    }
    g.globalAlpha = 1;

    // La red: arcos con un pulso de energía
    RED.forEach(function (par, n) {
      var A = de[par[0]], B = de[par[1]]; if (!A || !B) return;
      var alto = Math.hypot(A.x - B.x, A.y - B.y) * 0.2, N = 34, pts = [];
      for (var k = 0; k <= N; k++) { var f = k / N; pts.push(pro(A.x + (B.x - A.x) * f, A.y + (B.y - A.y) * f, alto * 4 * f * (1 - f))); }
      g.beginPath(); pts.forEach(function (x, k) { if (k) g.lineTo(x[0], x[1]); else g.moveTo(x[0], x[1]); });
      g.strokeStyle = rgba('120,205,255', 0.22 * abre); g.lineWidth = 1; g.stroke();
      if (quieto) return;
      var cab = ((t * 0.24 + n * 0.37) % 1.35) * N;
      for (k = 0; k < 10; k++) { var u = Math.floor(cab) - k; if (u < 1 || u > N) continue; g.beginPath(); g.moveTo(pts[u - 1][0], pts[u - 1][1]); g.lineTo(pts[u][0], pts[u][1]); g.strokeStyle = rgba('210,245,255', (1 - k / 10) * 0.9 * abre); g.lineWidth = 2.2 - k * 0.15; g.stroke(); }
    });

    // Los haces, de atrás hacia adelante
    PLANTAS.slice().sort(function (x, y) { return y.y - x.y; }).forEach(function (P, n) {
      var c = P.viva ? ORO : AZUL, act = P.fuerza, sale = quieto ? 1 : Math.max(0, Math.min(1, (t - 0.7 - n * 0.07) / 0.8)); sale = 1 - Math.pow(1 - sale, 3);
      var h = P.alto * sale * (1 + act * 0.14), b = pro(P.x, P.y, 0), tope = pro(P.x, P.y, h), sa = SA;
      for (var k = 0; k < 2; k++) {                                   // los anillos en el suelo
        var f = quieto ? 0.45 + k * 0.4 : (t * 0.42 + n * 0.21 + k * 0.5) % 1, R = U * (0.25 + f * (1 + act * 1.1));
        g.beginPath(); g.ellipse(b[0], b[1], R, R * sa, 0, 0, 6.2832); g.strokeStyle = rgba(c, (1 - f) * (0.55 + act * 0.45) * sale); g.lineWidth = 1.2 + act; g.stroke();
      }
      var luz = g.createRadialGradient(b[0], b[1], 0, b[0], b[1], U * (1.1 + act * 0.9)); luz.addColorStop(0, rgba(c, 0.75 * sale)); luz.addColorStop(1, rgba(c, 0));
      g.save(); g.translate(b[0], b[1]); g.scale(1, sa); g.translate(-b[0], -b[1]); g.fillStyle = luz; g.beginPath(); g.arc(b[0], b[1], U * (1.1 + act * 0.9), 0, 6.2832); g.fill(); g.restore();
      [[U * (0.42 + act * 0.4), 0.20 + act * 0.16], [U * 0.17 + act * 2, 0.45], [1.6 + act, 1]].forEach(function (w) {
        var gr = g.createLinearGradient(b[0], b[1], tope[0], tope[1]); gr.addColorStop(0, rgba(c, w[1])); gr.addColorStop(0.75, rgba(c, w[1] * 0.45)); gr.addColorStop(1, rgba(c, 0.02));
        g.beginPath(); g.moveTo(b[0], b[1]); g.lineTo(tope[0], tope[1]); g.strokeStyle = gr; g.lineWidth = w[0]; g.lineCap = 'butt'; g.stroke();
      });
      P.punta = tope; P.sale = sale;
    });
    g.globalCompositeOperation = 'source-over';

    // Las siglas, en la punta de cada haz; la encendida, con su nombre y encima de las demás
    g.textBaseline = 'middle'; g.textAlign = 'center';
    acomodar();
    PLANTAS.slice().sort(function (x, y) { return x.fuerza - y.fuerza; }).forEach(function (P) {
      if (!P.punta || P.sale < 0.4) return;
      var act = P.fuerza, k = chico ? 9.5 : 12, letra = k + act * (chico ? 3.5 : 5), x = P.punta[0], y = P.punta[1] - letra * 0.7 - P.corre;
      var nom = act > 0.55 ? P.nombre : '', c = P.viva ? ORO : '165,228,255';
      g.globalAlpha = (P.sale - 0.4) / 0.6;
      g.font = "800 " + letra + "px 'Inter Menu','Segoe UI',sans-serif"; var a1 = g.measureText(P.siglas).width, a2 = 0;
      if (nom) { g.font = '600 ' + (chico ? 11 : 13) + "px 'Inter Menu','Segoe UI',sans-serif"; a2 = g.measureText(nom).width + 8; }
      var w = a1 + a2 + letra * 0.95, hh = letra * 1.62, x0 = Math.max(6, Math.min(an - w - 6, x - w / 2));
      g.beginPath(); if (g.roundRect) g.roundRect(x0, y - hh / 2, w, hh, hh / 2); else g.rect(x0, y - hh / 2, w, hh);
      g.fillStyle = act > 0.3 ? 'rgba(5,12,38,.94)' : 'rgba(5,12,38,.72)'; g.fill(); g.strokeStyle = rgba(P.viva ? ORO : AZUL, 0.42 + act * 0.55); g.lineWidth = 1 + act * 0.6; g.stroke();
      g.textAlign = 'left'; g.fillStyle = rgba(c, 1); g.font = "800 " + letra + "px 'Inter Menu','Segoe UI',sans-serif"; g.fillText(P.siglas, x0 + letra * 0.475, y + 0.5);
      if (nom) { g.fillStyle = 'rgba(240,247,255,' + (act - 0.55) / 0.45 + ')'; g.font = '600 ' + (chico ? 11 : 13) + "px 'Inter Menu','Segoe UI',sans-serif"; g.fillText(nom, x0 + letra * 0.475 + a1 + 8, y + 0.5); }
      g.globalAlpha = 1;
    });
  }

  /* Las siglas que se encimarían suben un poco (la de más abajo se queda; la siguiente se corre hacia arriba) */
  function acomodar() {
    var alto = chico ? 17 : 21, ancho = chico ? 32 : 40, puestas = [];
    PLANTAS.slice().sort(function (x, y) { return y.punta[1] - x.punta[1]; }).forEach(function (P) {
      var y = P.punta[1];
      for (var v = 0; v < 6; v++) { var c = puestas.filter(function (q) { return Math.abs(q[0] - P.punta[0]) < ancho && Math.abs(q[1] - y) < alto; })[0]; if (!c) break; y = c[1] - alto; }
      puestas.push([P.punta[0], y]); var falta = P.punta[1] - y; P.corre = quieto ? falta : P.corre + (falta - P.corre) * 0.12;
    });
  }

  // ── Los cuadros: 30 por segundo, y sólo mientras se ve ──
  var visible = true, ultimo = 0, corre = 0;
  function cuadro(ahora) {
    corre = 0; if (!visible || document.hidden) return;
    if (ahora - ultimo > 30) {
      ultimo = ahora; recorrer(ahora);
      PLANTAS.forEach(function (p) { p.fuerza += ((p.clave === foco ? 1 : 0) - p.fuerza) * 0.16; });
      dibujar(ahora);
    }
    anda();
  }
  function anda() { if (!corre && !quieto && visible && !document.hidden) corre = requestAnimationFrame(cuadro); }
  function inclinar(x, y) { if (quieto) return; caja.style.setProperty('--my', (x * 5).toFixed(1) + 'deg'); caja.style.setProperty('--mx', (-y * 3).toFixed(1) + 'deg'); }
  function todo() { medir(); dibujar(performance.now()); }

  Object.keys(tarjetas).forEach(function (c) {
    var a = tarjetas[c], entra = function () { mandan = true; encender(c); }, sale = function () { mandan = false; sigue = performance.now() + 1800; };
    a.addEventListener('focus', entra); a.addEventListener('blur', sale);
    a.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') entra(); });
    a.addEventListener('pointerleave', function () { sale(); ['--rx', '--ry', '--px', '--py'].forEach(function (v) { a.style.removeProperty(v); }); });
    if (!quieto) a.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'mouse') return;
      var r = a.parentNode.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * 2 - 1, y = (e.clientY - r.top) / r.height * 2 - 1;
      a.style.setProperty('--px', x.toFixed(3)); a.style.setProperty('--py', y.toFixed(3));
      a.style.setProperty('--ry', (x * 7).toFixed(2) + 'deg'); a.style.setProperty('--rx', (-y * 7).toFixed(2) + 'deg');
    });
  });
  window.addEventListener('pointermove', function (e) { if (e.pointerType === 'mouse') { inclinar(e.clientX / innerWidth * 2 - 1, e.clientY / innerHeight * 2 - 1); } }, { passive: true });
  window.addEventListener('resize', todo);
  document.addEventListener('visibilitychange', anda);
  if (window.IntersectionObserver) new IntersectionObserver(function (l) { visible = l[l.length - 1].isIntersecting; anda(); }).observe(caja);
  // Las tarjetas que no se ven, quietas (en un teléfono sólo se ven cuatro)
  if (window.IntersectionObserver) { var mira = new IntersectionObserver(function (l) { l.forEach(function (x) { x.target.classList.toggle('lejos', !x.isIntersecting); }); }, { rootMargin: '60px' }); Object.keys(tarjetas).forEach(function (c) { mira.observe(tarjetas[c]); }); }
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { if (quieto) todo(); });
  window.CA_MAPA = function (azules) { PLANTAS.forEach(function (p) { p.viva = azules.indexOf(p.clave) < 0; }); todo(); };
  todo(); anda();
})();
