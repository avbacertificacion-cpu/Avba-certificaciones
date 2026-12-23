/* ══════════════════════════════════════════════════════════════
   AVBA · Demo — GRÁFICAS (SVG y HTML propios, sin librerías)

   Las de SVG (columnas, área, dispersión) se dibujan con el ancho real de
   su lugar: la vista pone RD.G.lugar(spec) y, ya en la página, RD.G.dibujar
   las pinta (y otra vez si cambia el ancho). Las de HTML (barras
   horizontales, barra segmentada, embudo, mapa de calor, medidores,
   indicadores con su línea) se arman directo.

   Reglas (guía de visualización): marcas delgadas (columnas de 24 px a lo
   más, punta redondeada de 4 px y base recta), 2 px de aire entre piezas,
   rejilla tenue, una leyenda con 2 series o más, nunca un número en cada
   punto, información al pasar el dedo o el ratón (y con el teclado) y una
   tabla («Ver datos») en cada gráfica. Colores validados para daltonismo:
     categorías  azul #257de0 · naranja #f47230
     estatus     verde #008a17 (apto, permitido) · azul #257de0 (en revisión)
                 · rojo #ec4647 (no apto, negado): siempre con icono y texto
     orden       rampa azul #84b9f3 → #0e3d7e (5 pasos)
   ══════════════════════════════════════════════════════════════ */
(function (G) {
  'use strict';
  const RD = G.RD = G.RD || {};
  const Gr = RD.G = {};
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const C = Gr.C = { azul: '#257de0', naranja: '#f47230', verde: '#008a17', rojo: '#ec4647', gris: '#a9b1bd', rejilla: '#e7e7e7', eje: '#c2c2c2', tinta: '#1a1a2e', tinta2: '#5a6072',
    teal: '#0F766E', indigo: '#3730A3', tintaNaranja: '#3a1600' };   // teal e índigo: sólo el acento de su módulo (servicio médico, tablero) en las líneas pequeñas
  Gr.ORD5 = ['#84b9f3', '#338ced', '#2370cd', '#1757ac', '#0e3d7e'];
  Gr.SEC = ['#cce3fd', '#9dc8f7', '#6aabf1', '#338ced', '#2370cd', '#1757ac', '#0e3d7e'];
  Gr.num = n => (Math.round(n * 10) / 10).toLocaleString('es-MX');
  Gr.pct = (a, b) => b ? Math.round(100 * a / b) : 0;

  /* ── Medir texto (para que ninguna etiqueta se encime) ──
     Con la MISMA letra de la página (--letra de css/rd.css: Inter de la propia carpeta). Mientras la letra no ha llegado se mide
     con la de respaldo; cuando llega (document.fonts) las gráficas se vuelven a dibujar con su ancho de verdad. */
  let lienzo = null, familia = null;
  function letra() {
    if (familia) return familia;
    let f = '';
    try { f = getComputedStyle(document.documentElement).getPropertyValue('--letra').trim(); } catch (e) { /* sin estilos */ }
    return (familia = f || "'AVBA Inter', system-ui, 'Segoe UI', Roboto, sans-serif");
  }
  function ancho(t, px, peso) {
    lienzo = lienzo || document.createElement('canvas').getContext('2d');
    lienzo.font = (peso || 600) + ' ' + (px || 11) + 'px ' + letra();
    return lienzo.measureText(String(t)).width;
  }
  function redibujarTodo() { for (const el of document.querySelectorAll('[data-g]')) if (el._spec) pintar(el); }
  if (G.document && document.fonts) {
    document.fonts.ready.then(redibujarTodo).catch(() => {});
    if (document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', () => { clearTimeout(Gr._tLetra); Gr._tLetra = setTimeout(redibujarTodo, 60); });
  }
  /* Marcas «redondas» del eje (enteros para conteos). */
  function marcas(max, n, enteros) {
    if (!(max > 0)) return [0, 1];
    let paso = max / (n || 4);
    const p = Math.pow(10, Math.floor(Math.log10(paso))), m = paso / p;
    paso = (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
    if (enteros) paso = Math.max(1, Math.round(paso));
    const l = [];
    for (let v = 0; v < max + paso - 1e-9; v += paso) l.push(+v.toFixed(4));
    if (l[l.length - 1] < max) l.push(+(l[l.length - 1] + paso).toFixed(4));
    return l;
  }
  const tt = o => ' data-tt="' + esc(JSON.stringify(o)) + '"';

  /* ── Lugar para una gráfica de SVG (se dibuja después, con su ancho real) ── */
  let specs = {}, cuenta = 0;
  const yaVistas = new Set();
  Gr.limpiar = () => { specs = {}; };
  Gr.lugar = function (spec) {
    const id = 'g' + (++cuenta);
    specs[id] = spec;
    return '<div class="g-lienzo" data-g="' + id + '" style="height:' + (spec.alto || 220) + 'px" role="img" aria-label="' + esc(spec.resumen || spec.titulo || 'Gráfica') + '"></div>';
  };
  const DIBUJA = {};
  Gr.dibujar = function (raiz) {
    for (const el of (raiz || document).querySelectorAll('[data-g]')) {
      const s = el._spec || specs[el.dataset.g];
      if (!s) continue;
      el._spec = s; delete specs[el.dataset.g];
      pintar(el);
    }
    try { vida(raiz || document); } catch (e) { console.error(e); }
  };

  /* ── Lo vivo de cada pantalla (después de pintarla) ──
     · La PRIMERA vez de cada ruta: los indicadores cuentan hasta su cifra (600 ms) y el anillo y las barras de cumplimiento se dibujan.
       Las demás veces (lo que llega en vivo vuelve a pintar la pantalla) ya no: sólo el brillo de lo que cambió.
     · Las pestañas: la activa queda a la vista y, si hay más a un lado, se desvanecen hacia ese lado (.mas-der / .mas-izq).
     · Las listas largas (.desliza): un degradado abajo mientras haya más (.mas).
     Todo se apaga con prefers-reduced-motion. */
  const rutasVistas = new Set();
  const sinMovimiento = () => !!(G.matchMedia && G.matchMedia('(prefers-reduced-motion: reduce)').matches);
  function vida(raiz) {
    const ruta = (G.location && G.location.hash || '#/').split('?')[0];
    const primera = raiz.id === 'main' && !rutasVistas.has(ruta);
    if (raiz.id === 'main') rutasVistas.add(ruta);
    if (primera && !sinMovimiento()) {
      raiz.querySelectorAll('.g-anillo, .cumpl-l').forEach(x => x.classList.add('g-anim'));
      raiz.querySelectorAll('.kpi .n, .hizo-i .n').forEach(contar);
    }
    raiz.querySelectorAll('.tabs').forEach(t => {
      const a = t.querySelector('a.act');
      if (a && t.scrollWidth > t.clientWidth + 2) t.scrollLeft = Math.max(0, a.offsetLeft - (t.clientWidth - a.offsetWidth) / 2);
      orillas(t);
      if (!t._vida) { t._vida = 1; t.addEventListener('scroll', () => orillas(t), { passive: true }); }
    });
    raiz.querySelectorAll('.desliza').forEach(d => {
      masAbajo(d);
      if (!d._vida) { d._vida = 1; d.addEventListener('scroll', () => masAbajo(d), { passive: true }); }
    });
  }
  function orillas(t) {
    const hay = t.scrollWidth > t.clientWidth + 2;
    t.classList.toggle('mas-der', hay && t.scrollLeft + t.clientWidth < t.scrollWidth - 4);
    t.classList.toggle('mas-izq', hay && t.scrollLeft > 4);
  }
  function masAbajo(d) { d.classList.toggle('mas', d.scrollHeight > d.clientHeight + 2 && d.scrollTop + d.clientHeight < d.scrollHeight - 6); }
  /* Cuenta del 0 a la cifra (sólo el número del principio: «13», «62%», «4 h 30 min» se queda igual). */
  function contar(el) {
    const n = el.firstChild;
    if (!n || n.nodeType !== 3) return;
    const m = /^(\d{1,5})(%?)$/.exec(n.nodeValue.trim());
    if (!m) return;
    const fin = +m[1], suf = m[2], t0 = performance.now(), dur = 600;
    if (fin < 2) return;
    n.nodeValue = '0' + suf;
    const paso = t => {
      const x = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - x, 3);
      n.nodeValue = Math.round(fin * e) + suf;
      if (x < 1 && n.isConnected) requestAnimationFrame(paso);
    };
    requestAnimationFrame(paso);
  }
  function pintar(el) {
    const s = el._spec, w = Math.round(el.clientWidth);
    if (!w) return;
    el._w = w;
    const animar = !!s.clave && !yaVistas.has(s.clave) && !(G.matchMedia && G.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (s.clave) yaVistas.add(s.clave);
    try { el.innerHTML = DIBUJA[s.tipo](s, w, el); } catch (e) { console.error(e); el.innerHTML = ''; return; }
    if (animar) { const svg = el.querySelector('svg'); if (svg) svg.classList.add('g-anim'); }
  }
  /* Si cambia el ancho (girar el teléfono, cambiar la ventana), se vuelven a dibujar. */
  Gr.alCambiarAncho = function () {
    for (const el of document.querySelectorAll('[data-g]')) if (el._spec && Math.round(el.clientWidth) !== el._w) pintar(el);
  };

  /* ── Columnas (apiladas) ──
     spec: { tipo:'columnas', cats:[{et, corto, tt?}], series:[{nombre, color, valores:[…]}], alto, fmt, etiquetaUltimo, clave } */
  function barraArriba(x, yTop, w, h, r) {
    r = Math.max(0, Math.min(r, h, w / 2));
    return 'M' + x + ' ' + (yTop + h) + 'V' + (yTop + r) + 'Q' + x + ' ' + yTop + ' ' + (x + r) + ' ' + yTop + 'H' + (x + w - r) + 'Q' + (x + w) + ' ' + yTop + ' ' + (x + w) + ' ' + (yTop + r) + 'V' + (yTop + h) + 'Z';
  }
  DIBUJA.columnas = function (s, W) {
    const H = s.alto || 220, cats = s.cats, ser = s.series, n = cats.length, fmt = s.fmt || Gr.num;
    const tot = cats.map((c, i) => ser.reduce((a, x) => a + (x.valores[i] || 0), 0));
    const tk = marcas(Math.max(1, ...tot), 4, true), top = tk[tk.length - 1];
    const ml = Math.ceil(Math.max(...tk.map(v => ancho(fmt(v), 11, 500)))) + 10, mr = 6, mt = 20, mb = 26;
    const pw = W - ml - mr, ph = H - mt - mb, band = pw / n, bw = Math.max(3, Math.min(24, band * 0.6));
    const y = v => mt + ph - (v / top) * ph;
    let g = '';
    for (const v of tk) g += '<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="' + (v === 0 ? C.eje : C.rejilla) + '" shape-rendering="crispEdges"/><text x="' + (ml - 7) + '" y="' + (y(v) + 4) + '" text-anchor="end" class="g-t2">' + esc(fmt(v)) + '</text>';
    // Qué etiquetas caben abajo (siempre la última)
    const usar = cats.map(c => (ancho(c.et, 11) + 8 <= band ? c.et : c.corto || c.et));
    const anchoEt = Math.max(...usar.map(t => ancho(t, 11))) + 8, cada = Math.max(1, Math.ceil(anchoEt / band));
    cats.forEach((c, i) => {
      const x = ml + band * i + (band - bw) / 2;
      let acum = 0, k = 0;
      for (let si = 0; si < ser.length; si++) {
        const v = ser[si].valores[i] || 0;
        if (v <= 0) continue;
        const y1 = y(acum + v), y0 = y(acum) - (k ? 2 : 0);
        acum += v;
        const ultimo = !ser.slice(si + 1).some(z => (z.valores[i] || 0) > 0);
        if (y0 - y1 >= 1) g += '<path class="g-col" style="--i:' + i + '" d="' + (ultimo ? barraArriba(x, y1, bw, y0 - y1, 4) : 'M' + x + ' ' + y1 + 'h' + bw + 'V' + y0 + 'h' + (-bw) + 'Z') + '" fill="' + ser[si].color + '"/>';
        k++;
      }
      const ve = (n - 1 - i) % cada === 0;
      if (ve) g += '<text x="' + (ml + band * i + band / 2) + '" y="' + (H - 8) + '" text-anchor="middle" class="g-t2' + (c.hoy ? ' g-hoy' : '') + '">' + esc(usar[i]) + '</text>';
      if (s.etiquetaUltimo && i === n - 1 && tot[i] > 0) g += '<text x="' + (x + bw / 2) + '" y="' + (y(tot[i]) - 6) + '" text-anchor="middle" class="g-t1">' + esc(fmt(tot[i])) + '</text>';
      g += '<rect class="g-hit" x="' + (ml + band * i) + '" y="' + mt + '" width="' + band + '" height="' + ph + '" fill="transparent" tabindex="0"' + tt({ t: c.tt || c.et, f: ser.map(z => [z.nombre, z.color, fmt(z.valores[i] || 0)]), tot: ser.length > 1 ? fmt(tot[i]) : null }) + '/>';
    });
    return '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" class="g-svg">' + g + '</svg>';
  };

  /* ── Área (una serie en el tiempo) con cruz que sigue al dedo ──
     spec: { tipo:'area', puntos:[{x, y, et}], x0, x1, color, marcasX:[{v, et}], unidad, alto, clave } */
  DIBUJA.area = function (s, W, el) {
    const H = s.alto || 200, pts = s.puntos, color = s.color || C.azul, fmt = s.fmt || Gr.num;
    const x0 = s.x0 != null ? s.x0 : pts[0].x, x1 = s.x1 != null ? s.x1 : pts[pts.length - 1].x;
    const tk = marcas(Math.max(1, ...pts.map(p => p.y)), 4, true), top = tk[tk.length - 1];
    const ml = Math.ceil(Math.max(...tk.map(v => ancho(fmt(v), 11, 500)))) + 10, mr = 16, mt = 22, mb = 24;
    const pw = W - ml - mr, ph = H - mt - mb;
    const X = v => ml + (v - x0) / Math.max(1, x1 - x0) * pw, Y = v => mt + ph - (v / top) * ph;
    let g = '';
    for (const v of tk) g += '<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + Y(v) + '" y2="' + Y(v) + '" stroke="' + (v === 0 ? C.eje : C.rejilla) + '" shape-rendering="crispEdges"/><text x="' + (ml - 7) + '" y="' + (Y(v) + 4) + '" text-anchor="end" class="g-t2">' + esc(fmt(v)) + '</text>';
    let ultimoX = -1e9;
    for (const m of s.marcasX || []) { const xm = X(m.v), wm = ancho(m.et, 11); if (xm - wm / 2 < ultimoX + 6 || xm + wm / 2 > W) continue; ultimoX = xm + wm / 2; g += '<text x="' + xm + '" y="' + (H - 7) + '" text-anchor="middle" class="g-t2">' + esc(m.et) + '</text>'; }
    const linea = pts.map((p, i) => (i ? 'L' : 'M') + X(p.x).toFixed(1) + ' ' + Y(p.y).toFixed(1)).join('');
    g += '<path class="g-area" d="' + linea + 'L' + X(pts[pts.length - 1].x).toFixed(1) + ' ' + Y(0) + 'L' + X(pts[0].x).toFixed(1) + ' ' + Y(0) + 'Z" fill="' + color + '" fill-opacity="0.1"/>';
    g += '<path class="g-linea" d="' + linea + '" fill="none" stroke="' + color + '" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" pathLength="1"/>';
    const u = pts[pts.length - 1];
    g += '<circle class="g-fin" cx="' + X(u.x) + '" cy="' + Y(u.y) + '" r="5" fill="' + color + '" stroke="#fff" stroke-width="2"/>';
    const etU = fmt(u.y) + (s.unidadFin ? ' ' + s.unidadFin : ''), wU = ancho(etU, 12, 800);
    const xU = Math.min(W - mr - wU / 2, Math.max(ml + wU / 2, X(u.x)));
    g += '<text x="' + xU + '" y="' + Math.max(13, Y(u.y) - 10) + '" text-anchor="middle" class="g-t1">' + esc(etU) + '</text>';
    g += '<line class="g-cruz" x1="0" x2="0" y1="' + mt + '" y2="' + (mt + ph) + '" stroke="' + C.tinta2 + '" stroke-width="1" visibility="hidden"/><circle class="g-punto" r="5" fill="' + color + '" stroke="#fff" stroke-width="2" visibility="hidden"/>';
    g += '<rect class="g-capa" x="' + ml + '" y="' + mt + '" width="' + pw + '" height="' + ph + '" fill="transparent" tabindex="0" data-area="1"/>';
    el._pts = pts.map(p => ({ px: X(p.x), py: Y(p.y), tt: { t: p.et, f: [[s.nombre || '', color, fmt(p.y) + (s.unidad ? ' ' + s.unidad : '')]] } }));
    return '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" class="g-svg">' + g + '</svg>';
  };

  /* ── Dispersión (cada toma de tensión arterial) con la zona de lo permitido ──
     spec: { tipo:'dispersion', puntos:[{x, y, color, tt}], xmin, xmax, ymin, ymax, zona:{x0,x1,y0,y1,et}, ejeX, ejeY, alto } */
  DIBUJA.dispersion = function (s, W, el) {
    const H = s.alto || 280, ml = 40, mr = 12, mt = 14, mb = 38;
    const pw = W - ml - mr, ph = H - mt - mb;
    const X = v => ml + (v - s.xmin) / (s.xmax - s.xmin) * pw, Y = v => mt + ph - (v - s.ymin) / (s.ymax - s.ymin) * ph;
    let g = '';
    for (let v = Math.ceil(s.ymin / 20) * 20; v <= s.ymax; v += 20) g += '<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + Y(v) + '" y2="' + Y(v) + '" stroke="' + C.rejilla + '" shape-rendering="crispEdges"/><text x="' + (ml - 6) + '" y="' + (Y(v) + 4) + '" text-anchor="end" class="g-t2">' + v + '</text>';
    const pasoX = pw < 300 ? 20 : 10;
    for (let v = Math.ceil(s.xmin / pasoX) * pasoX; v <= s.xmax; v += pasoX) g += '<text x="' + X(v) + '" y="' + (mt + ph + 16) + '" text-anchor="middle" class="g-t2">' + v + '</text>';
    g += '<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + (mt + ph) + '" y2="' + (mt + ph) + '" stroke="' + C.eje + '" shape-rendering="crispEdges"/>';
    if (s.zona) {
      const z = s.zona;
      g += '<rect x="' + X(z.x0) + '" y="' + Y(z.y1) + '" width="' + (X(z.x1) - X(z.x0)) + '" height="' + (Y(z.y0) - Y(z.y1)) + '" fill="' + C.verde + '" fill-opacity="0.08" stroke="' + C.verde + '" stroke-opacity="0.45" stroke-dasharray="6 4" stroke-width="1.5"/>';
      g += '<text x="' + (X(z.x0) + 6) + '" y="' + (Y(z.y1) + 15) + '" class="g-t2 g-zona">' + esc(z.et) + '</text>';
    }
    g += '<text x="' + (ml + pw / 2) + '" y="' + (H - 4) + '" text-anchor="middle" class="g-t2">' + esc(s.ejeX || '') + '</text>';
    g += '<text transform="translate(11 ' + (mt + ph / 2) + ') rotate(-90)" text-anchor="middle" class="g-t2">' + esc(s.ejeY || '') + '</text>';
    const pts = s.puntos.map(p => ({ px: X(Math.max(s.xmin, Math.min(s.xmax, p.x))), py: Y(Math.max(s.ymin, Math.min(s.ymax, p.y))), color: p.color, tt: p.tt }));
    pts.forEach((p, i) => { g += '<circle class="g-dot" style="--i:' + (i % 40) + '" cx="' + p.px.toFixed(1) + '" cy="' + p.py.toFixed(1) + '" r="4.5" fill="' + p.color + '" stroke="#fff" stroke-width="2"/>'; });
    g += '<circle class="g-punto" r="7" fill="none" stroke="' + C.tinta + '" stroke-width="2" visibility="hidden"/>';
    g += '<rect class="g-capa" x="' + ml + '" y="' + mt + '" width="' + pw + '" height="' + ph + '" fill="transparent" tabindex="0" data-cerca="1"/>';
    el._pts = pts;
    return '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" class="g-svg">' + g + '</svg>';
  };

  /* ── Barras horizontales (HTML): una por renglón, apiladas si hay varias series ──
     { filas:[{et, sub, ic, valores:[…] | valor}], series:[{nombre, color}], color, fmt, max } */
  Gr.barras = function (o) {
    const fmt = o.fmt || Gr.num, ser = o.series || [{ nombre: o.nombre || '', color: o.color || C.azul }];
    const filas = o.filas.map(f => Object.assign({}, f, { vals: f.valores || [f.valor || 0] }));
    const max = o.max || Math.max(1, ...filas.map(f => f.vals.reduce((a, b) => a + b, 0)));
    if (!filas.length) return '<div class="vacio">' + esc(o.vacio || 'Sin datos.') + '</div>';
    return '<div class="g-barras">' + filas.map(f => {
      const tot = f.vals.reduce((a, b) => a + b, 0), segs = f.vals.map((v, i) => ({ v, i })).filter(z => z.v > 0);
      return '<div class="g-fila"' + (f.k ? ' data-k="' + esc(f.k) + '" data-e="' + esc(f.e != null ? f.e : tot) + '"' : '') + '><div class="g-fila-et">' + (f.ic || '') + '<span><b>' + esc(f.et) + '</b>' + (f.sub ? '<small>' + esc(f.sub) + '</small>' : '') + '</span></div>' +
        '<div class="g-fila-b"><div class="g-pista">' + segs.map((z, j) => '<i class="g-seg' + (j === segs.length - 1 ? ' fin' : '') + '" style="width:' + (100 * z.v / max).toFixed(2) + '%;background:' + ser[z.i].color + '"' + tt({ t: f.et, f: f.vals.map((v, i) => [ser[i].nombre, ser[i].color, fmt(v)]).filter((x, i) => ser.length === 1 || f.vals[i] > 0) }) + ' tabindex="0"></i>').join('') + '</div>' +
        '<span class="g-fila-v">' + esc(fmt(tot)) + (o.unidad ? ' <small>' + esc(o.unidad) + '</small>' : '') + '</span></div></div>';
    }).join('') + '</div>';
  };

  /* ── Barra segmentada alta (HTML): un todo en partes, su parte impresa si cabe ── */
  Gr.segmentada = function (partes, o) {
    o = o || {};
    const tot = partes.reduce((a, p) => a + p.valor, 0) || 1;
    return '<div class="g-seg-alta" role="img" aria-label="' + esc(partes.map(p => p.nombre + ': ' + p.valor).join(', ')) + '">' + partes.filter(p => p.valor > 0).map(p => {
      const pc = 100 * p.valor / tot;
      return '<i style="flex:' + p.valor + ';background:' + p.color + ';color:' + (p.tinta || '#fff') + '"' + tt({ t: p.nombre, f: [[p.nombre, p.color, p.valor + ' (' + Math.round(pc) + ' %)']] }) + ' tabindex="0">' + (pc >= 14 ? Math.round(pc) + ' %' : '') + '</i>';
    }).join('') + '</div>' +
      '<div class="g-ley">' + partes.map(p => '<span>' + (p.icono || '') + '<i class="sw" style="background:' + p.color + '"></i>' + esc(p.nombre) + ' <b>' + esc(o.fmt ? o.fmt(p.valor) : p.valor) + '</b></span>').join('') + '</div>';
  };

  /* ── Embudo (HTML, rampa ordinal) ── */
  Gr.embudo = function (etapas) {
    const max = Math.max(1, etapas[0].valor);
    return '<div class="g-embudo">' + etapas.map((e, i) => '<div class="g-et"><div class="g-et-cab"><span>' + esc(e.et) + '</span><b>' + Gr.num(e.valor) + (i ? ' <small>' + Gr.pct(e.valor, max) + ' %</small>' : '') + '</b></div>' +
      '<div class="g-et-b"><i style="width:' + (100 * e.valor / max).toFixed(2) + '%;background:' + Gr.ORD5[Math.min(4, i + (etapas.length < 5 ? 1 : 0))] + '"' + tt({ t: e.et, f: [['', Gr.ORD5[Math.min(4, i + 1)], Gr.num(e.valor) + ' (' + Gr.pct(e.valor, max) + ' % de lo recibido)']] }) + ' tabindex="0"></i></div></div>').join('') + '</div>';
  };

  /* ── Mapa de calor (HTML, rampa secuencial azul) ── */
  Gr.calor = function (o) {
    const max = Math.max(1, ...o.valores.flat());
    const tono = v => v <= 0 ? '#f1f4f8' : Gr.SEC[Math.min(Gr.SEC.length - 1, Math.floor((v / max) * (Gr.SEC.length - 1) + 0.0001))];
    return '<div class="g-calor" style="--cols:' + o.cols.length + '"><span></span>' + o.cols.map(c => '<span class="g-c-col">' + esc(c) + '</span>').join('') +
      o.filas.map((f, i) => '<span class="g-c-fila">' + esc(f) + '</span>' + o.valores[i].map((v, j) => '<i style="background:' + tono(v) + '"' + tt({ t: f + ' · ' + o.cols[j], f: [[o.nombre || '', tono(Math.max(1, v)), Gr.num(v)]] }) + ' tabindex="0"></i>').join('')).join('') + '</div>' +
      '<div class="g-escala"><span>0</span><i style="background:linear-gradient(90deg,#f1f4f8,' + Gr.SEC.join(',') + ')"></i><span>' + Gr.num(max) + (o.unidad ? ' ' + esc(o.unidad) : '') + '</span></div>';
  };

  /* ── Medidor (una proporción contra su total) ── */
  Gr.medidor = function (frac, color, pista) {
    return '<div class="g-medidor" style="background:' + (pista || '#e6f1fb') + '"><i style="width:' + Math.max(0, Math.min(100, frac * 100)).toFixed(1) + '%;background:' + (color || C.azul) + '"></i></div>';
  };
  /* Medidor redondo (el cumplimiento general). */
  Gr.anillo = function (frac, o) {
    o = o || {};
    const t = o.tam || 132, r = (t - 14) / 2, cir = 2 * Math.PI * r, f = Math.max(0, Math.min(1, frac));
    // El arco es todo el círculo recorrido (dasharray) y se esconde lo que falta (dashoffset): así se «dibuja» al animar el offset
    return '<div class="g-anillo" style="width:' + t + 'px;height:' + t + 'px"><svg width="' + t + '" height="' + t + '" viewBox="0 0 ' + t + ' ' + t + '" aria-hidden="true"><circle cx="' + t / 2 + '" cy="' + t / 2 + '" r="' + r + '" fill="none" stroke="' + (o.pista || '#e6f1fb') + '" stroke-width="12"/>' +
      (f > 0 ? '<circle class="g-arco" cx="' + t / 2 + '" cy="' + t / 2 + '" r="' + r + '" fill="none" stroke="' + (o.color || C.azul) + '" stroke-width="12" stroke-linecap="round" stroke-dasharray="' + cir.toFixed(1) + '" style="--cir:' + cir.toFixed(1) + ';stroke-dashoffset:' + (cir * (1 - f)).toFixed(1) + '" transform="rotate(-90 ' + t / 2 + ' ' + t / 2 + ')"/>' : '') + '</svg>' +
      '<div class="g-anillo-c"><b>' + Math.round(f * 100) + '<small>%</small></b>' + (o.et ? '<span>' + esc(o.et) + '</span>' : '') + '</div></div>';
  };
  /* Línea pequeña (los últimos días) para un indicador: del color de su indicador, con su área al 12 % y el último punto marcado. */
  Gr.chispa = function (vals, color) {
    if (!vals || vals.length < 2) return '';
    const w = 100, h = 28, max = Math.max(1, ...vals), min = Math.min(0, ...vals), c = color || C.azul;
    const X = i => 2 + i * (w - 4) / (vals.length - 1), Y = v => h - 3 - (v - min) / (max - min || 1) * (h - 6);
    const d = vals.map((v, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1)).join('');
    return '<svg class="g-chispa" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none" aria-hidden="true">' +
      '<path d="' + d + 'L' + X(vals.length - 1).toFixed(1) + ' ' + h + 'L' + X(0).toFixed(1) + ' ' + h + 'Z" fill="' + c + '" fill-opacity="0.12"/>' +
      '<path d="' + d + '" fill="none" stroke="' + c + '" stroke-opacity="0.85" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round"/>' +
      '<circle cx="' + X(vals.length - 1) + '" cy="' + Y(vals[vals.length - 1]) + '" r="3" fill="' + c + '"/></svg>';
  };

  /* ── Indicador (KPI): icono, valor, etiqueta, cambio y su línea ── */
  Gr.indicador = function (o) {
    const d = o.delta;
    return '<div class="kpi ' + (o.tono || '') + '"' + (o.k ? ' data-k="' + esc(o.k) + '" data-e="' + esc(o.e != null ? o.e : o.valor) + '"' : '') + '><div class="kpi-cab"><span class="kpi-ic">' + RD.I(o.icono || 'grafica', 18) + '</span>' + (o.chispa ? Gr.chispa(o.chispa, o.color) : '') + '</div>' +
      '<div class="n">' + o.valor + (o.de != null ? '<small> de ' + esc(o.de) + '</small>' : '') + (o.unidad ? '<small> ' + esc(o.unidad) + '</small>' : '') + '</div><div class="t">' + esc(o.etiqueta) + '</div>' +
      (d ? '<div class="kpi-d ' + (d.bien ? 'bien' : 'mal') + '">' + (d.flecha || '') + esc(d.texto) + '</div>' : o.nota ? '<div class="kpi-d">' + esc(o.nota) + '</div>' : '') + (o.medidor != null ? Gr.medidor(o.medidor, o.color) : '') + '</div>';
  };

  /* ── La tarjeta de una gráfica: título, leyenda, la gráfica y su tabla ── */
  Gr.leyenda = l => '<div class="g-ley">' + l.map(x => '<span>' + (x.icono ? RD.I(x.icono, 14) : '') + '<i class="sw ' + (x.forma || 'barra') + '" style="background:' + x.color + '"></i>' + esc(x.nombre) + '</span>').join('') + '</div>';
  Gr.tabla = function (cab, filas) {
    return '<div class="tabla-scroll"><table class="tabla"><thead><tr>' + cab.map(c => '<th>' + esc(c) + '</th>').join('') + '</tr></thead><tbody>' + filas.map(f => '<tr>' + f.map(c => '<td>' + esc(c) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>';
  };
  Gr.figura = function (o) {
    return '<section class="card g-fig' + (o.clase ? ' ' + o.clase : '') + '"' + (o.id ? ' id="' + o.id + '"' : '') + '><div class="g-cab"><div class="g-tit">' + (o.icono ? '<span class="g-ic">' + RD.I(o.icono, 18) + '</span>' : '') +
      '<div><h2>' + esc(o.titulo) + '</h2>' + (o.sub ? '<p>' + esc(o.sub) + '</p>' : '') + '</div></div>' + (o.der || '') + '</div>' + (o.leyenda ? Gr.leyenda(o.leyenda) : '') + o.cuerpo + (o.pie || '') +
      (o.tabla ? '<details class="g-datos" data-keep="gd-' + esc(o.id || o.titulo) + '"><summary>' + RD.I('lista', 15) + 'Ver datos</summary>' + o.tabla + '</details>' : '') + '</section>';
  };

  /* ── Información al pasar el dedo o el ratón (y con el teclado) ── */
  let caja = null, oculta = null;
  function cajaTt() {
    if (caja && caja.isConnected) return caja;
    caja = document.createElement('div'); caja.id = 'g-tt'; caja.setAttribute('role', 'tooltip'); caja.hidden = true;
    document.body.appendChild(caja);
    return caja;
  }
  function llenar(d) {
    const c = cajaTt();
    c.textContent = '';
    const t = document.createElement('div'); t.className = 'g-tt-t'; t.textContent = d.t || ''; c.appendChild(t);
    for (const f of d.f || []) {
      const r = document.createElement('div'); r.className = 'g-tt-f';
      const k = document.createElement('i'); k.style.background = f[1] || C.gris; r.appendChild(k);
      const v = document.createElement('b'); v.textContent = f[2]; r.appendChild(v);
      if (f[0]) { const n = document.createElement('span'); n.textContent = f[0]; r.appendChild(n); }
      c.appendChild(r);
    }
    if (d.tot) { const r = document.createElement('div'); r.className = 'g-tt-f tot'; const v = document.createElement('b'); v.textContent = d.tot; const n = document.createElement('span'); n.textContent = 'en total'; r.appendChild(v); r.appendChild(n); c.appendChild(r); }
    c.hidden = false;
  }
  function poner(x, y) {
    const c = cajaTt(), w = c.offsetWidth, h = c.offsetHeight;
    let l = x + 14, t = y - h - 12;
    if (l + w > innerWidth - 8) l = x - w - 14;
    if (l < 8) l = Math.max(8, Math.min(innerWidth - w - 8, x - w / 2));
    if (t < 8) t = y + 18;
    c.style.left = Math.round(l) + 'px'; c.style.top = Math.round(t) + 'px';
  }
  function esconder() { const c = cajaTt(); c.hidden = true; document.querySelectorAll('.g-cruz,.g-punto').forEach(e => e.setAttribute('visibility', 'hidden')); document.querySelectorAll('.tt-on').forEach(e => e.classList.remove('tt-on')); }
  function sobreCapa(capa, cx, cy) {
    const lz = capa.closest('[data-g]'), pts = lz && lz._pts;
    if (!pts || !pts.length) return;
    const r = capa.ownerSVGElement.getBoundingClientRect(), x = cx - r.left, y = cy - r.top;
    let mejor = null, dm = 1e9;
    for (const p of pts) { const dd = capa.dataset.area ? Math.abs(p.px - x) : Math.hypot(p.px - x, p.py - y); if (dd < dm) { dm = dd; mejor = p; } }
    const svg = capa.ownerSVGElement, cruz = svg.querySelector('.g-cruz'), pt = svg.querySelector('.g-punto');
    if (!mejor || (capa.dataset.cerca && dm > 26)) { esconder(); return; }
    if (cruz) { cruz.setAttribute('x1', mejor.px); cruz.setAttribute('x2', mejor.px); cruz.setAttribute('visibility', 'visible'); }
    if (pt) { pt.setAttribute('cx', mejor.px); pt.setAttribute('cy', mejor.py); pt.setAttribute('visibility', 'visible'); }
    llenar(mejor.tt);
    poner(r.left + mejor.px, r.top + mejor.py);
  }
  function enElemento(el, ev) {
    let d; try { d = JSON.parse(el.dataset.tt); } catch (e) { return; }
    esconder(); el.classList.add('tt-on');
    llenar(d);
    if (ev && ev.clientX != null && ev.type !== 'focusin') poner(ev.clientX, ev.clientY);
    else { const r = el.getBoundingClientRect(); poner(r.left + r.width / 2, r.top); }
  }
  document.addEventListener('pointermove', ev => {
    const t = ev.target;
    if (!t || !t.closest) return;
    const capa = t.closest('.g-capa');
    if (capa) { sobreCapa(capa, ev.clientX, ev.clientY); return; }
    const el = t.closest('[data-tt]');
    if (el) { if (!el.classList.contains('tt-on')) enElemento(el, ev); else poner(ev.clientX, ev.clientY); return; }
    if (caja && !caja.hidden && ev.pointerType === 'mouse') esconder();
  }, { passive: true });
  document.addEventListener('pointerdown', ev => {
    const t = ev.target;
    if (!t || !t.closest) return;
    const capa = t.closest('.g-capa'), el = t.closest('[data-tt]');
    clearTimeout(oculta);
    if (capa) sobreCapa(capa, ev.clientX, ev.clientY);
    else if (el) enElemento(el, ev);
    else if (caja && !caja.hidden) esconder();
    if ((capa || el) && ev.pointerType !== 'mouse') oculta = setTimeout(esconder, 2600);
  }, { passive: true });
  document.addEventListener('focusin', ev => { const el = ev.target.closest && ev.target.closest('[data-tt]'); if (el) enElemento(el, ev); else if (ev.target.classList && ev.target.classList.contains('g-capa')) { const r = ev.target.getBoundingClientRect(); sobreCapa(ev.target, r.right - 2, r.top + r.height / 2); } });
  document.addEventListener('focusout', () => esconder());
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape' && caja && !caja.hidden) esconder(); });
  G.addEventListener('scroll', () => { if (caja && !caja.hidden) esconder(); }, { passive: true });
})(typeof window !== 'undefined' ? window : globalThis);
