/* ══════════════════════════════════════════════════════════════
   AVBA · Demo de revisión documental — PIEZAS DE LA PANTALLA

   Ventanas, avisos, chips de estatus, el visor de un documento, la ventana
   «Subir documento» (foto o muestra → OCR → validación automática → se manda
   a revisión), los QR (qrcode-generator, MIT), la impresión de pases y la
   inducción en línea.
   ══════════════════════════════════════════════════════════════ */
(function (G) {
  'use strict';
  const RD = G.RD;
  const { V, M, D, S } = RD;
  const A = RD.A = {};
  A.$ = (s, el) => (el || document).querySelector(s);
  A.$$ = (s, el) => Array.from((el || document).querySelectorAll(s));
  const esc = A.esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  A.titulo = s => String(s || '').toLowerCase().replace(/(^|[\s.(/-])([a-záéíóúñü])/g, (m, a, b) => a + b.toUpperCase()).replace(/\b(De|Del|La|Las|Los|Y|S\.a\.|C\.v\.)\b/g, w => w.toLowerCase());

  /* ── Tiempo ── */
  A.tiempo = function (t) {
    const s = Math.round((Date.now() - t) / 1000);
    if (s < 45) return 'hace un momento';
    if (s < 3600) return 'hace ' + Math.max(1, Math.round(s / 60)) + ' min';
    if (s < 86400 && new Date(t).getDate() === new Date().getDate()) return 'hoy ' + D.hora(t);
    if (s < 2 * 86400) return 'ayer ' + D.hora(t);
    return V.fmtCorto(V.iso(new Date(t))) + ' ' + D.hora(t);
  };
  A.duracion = function (min) {
    if (min < 60) return min + ' min';
    const h = Math.floor(min / 60), m = min % 60;
    return h < 48 ? h + ' h' + (m ? ' ' + m + ' min' : '') : Math.round(h / 24) + ' días';
  };

  /* ── Chips (con su icono SVG de RD.I: nada de emojis) ── */
  const ic = (n, t) => (RD.I ? RD.I(n, t || 13) : '');
  A.ic = ic;
  const CHIP_PER = { apto: ['ok', 'ok'], revision: ['rev', 'reloj'], no_apto: ['mal', 'prohibido'] };
  A.chipPersona = (st, grande) => '<span class="chip ' + CHIP_PER[st.codigo][0] + (grande ? ' grande' : '') + '" data-est="' + st.codigo + '">' + ic(CHIP_PER[st.codigo][1], grande ? 15 : 13) + D.TXT_PERSONA[st.codigo] + '</span>';
  const CHIP_EMP = { ok: ['ok', 'ok', 'Habilitada'], revision: ['rev', 'reloj', 'En revisión'], mal: ['mal', 'prohibido', 'No habilitada'] };
  A.chipEmpresa = ee => '<span class="chip ' + CHIP_EMP[ee.codigo][0] + '" data-est="' + ee.codigo + '">' + ic(CHIP_EMP[ee.codigo][1]) + CHIP_EMP[ee.codigo][2] + '</span>';
  const CHIP_DOC = { falta: ['documento', 'Falta'], auto_rechazado: ['mal', 'No válido'], en_revision: ['reloj', 'En revisión'], observado: ['alerta', 'Corregir'], rechazado: ['mal', 'Rechazado'], vencido: ['calendario', 'Vencido'], por_vencer: ['alerta', 'Por vencer'], vigente: ['ok', 'Vigente'] };
  A.chipDoc = e => '<span class="chip ' + e.cls + '" data-est="' + e.c + '">' + ic(CHIP_DOC[e.c][0]) + CHIP_DOC[e.c][1] + '</span>';
  /* Las 4 fases de un documento: carga · validación automática · revisión documental · vigencia. */
  A.miniFases = function (e) {
    const f = { falta: ['', '', '', ''], auto_rechazado: ['ok', 'mal', '', ''], en_revision: ['ok', 'ok', 'act', ''], observado: ['ok', 'ok', 'mal', ''], rechazado: ['ok', 'ok', 'mal', ''], vencido: ['ok', 'ok', 'ok', 'mal'], por_vencer: ['ok', 'ok', 'ok', 'act'], vigente: ['ok', 'ok', 'ok', 'ok'] }[e.c];
    return '<span class="mini-fases" title="Carga · Validación automática · Revisión documental · Vigencia">' + f.map(x => '<i class="' + x + '"></i>').join('') + '</span>';
  };
  A.avance = (x, cls) => '<div class="avance ' + (cls || '') + '"><i style="width:' + Math.round(x * 100) + '%"></i></div>';

  /* ── Ventanas ── */
  let abiertas = [];
  A.modal = function (o) {
    const f = document.createElement('div');
    f.className = 'fondo';
    f.innerHTML = '<div class="dlg" role="dialog" aria-modal="true" style="--ancho:' + (o.ancho || 640) + 'px"><div class="dlg-cab"><h3>' + esc(o.titulo) +
      (o.sub ? '<small>' + esc(o.sub) + '</small>' : '') + '</h3><button class="x" type="button" aria-label="Cerrar">×</button></div><div class="dlg-cuerpo"></div><div class="dlg-pie" hidden></div></div>';
    document.body.appendChild(f);
    const m = {
      el: f, cuerpo: f.querySelector('.dlg-cuerpo'), pieEl: f.querySelector('.dlg-pie'), alCambiar: null, fijo: !!o.fijo,
      poner(html) { this.cuerpo.innerHTML = html; return this.cuerpo; },
      pie(html) { this.pieEl.innerHTML = html || ''; this.pieEl.hidden = !html; return this.pieEl; },
      cerrar() { if (!f.isConnected) return; f.remove(); abiertas = abiertas.filter(x => x !== m); document.body.style.overflow = abiertas.length ? 'hidden' : ''; lugarToasts(); if (o.alCerrar) o.alCerrar(); }
    };
    f.querySelector('.x').onclick = () => m.cerrar();
    f.addEventListener('mousedown', ev => { if (ev.target === f && !m.fijo) m.cerrar(); });
    if (o.html) m.poner(o.html);
    if (o.pie) m.pie(o.pie);
    abiertas.push(m);
    document.body.style.overflow = 'hidden';
    lugarToasts();
    return m;
  };
  A.abiertas = () => abiertas;
  document.addEventListener('keydown', ev => {
    if (ev.key !== 'Escape') return;
    const z = A.$('.zoom'); if (z) { z.remove(); return; }
    const m = abiertas[abiertas.length - 1]; if (m && !m.fijo) m.cerrar();
  });
  A.confirmar = function (titulo, texto, si, peligro) {
    return new Promise(ok => {
      const m = A.modal({ titulo, ancho: 460, alCerrar: () => ok(false) });
      m.poner('<p>' + texto + '</p>');
      const p = m.pie('<button class="btn fant" data-no>Cancelar</button><button class="btn ' + (peligro ? 'rojo' : 'prim') + '" data-si>' + esc(si || 'Aceptar') + '</button>');
      p.querySelector('[data-no]').onclick = () => m.cerrar();
      p.querySelector('[data-si]').onclick = () => { ok(true); m.el.remove(); abiertas = abiertas.filter(x => x !== m); document.body.style.overflow = abiertas.length ? 'hidden' : ''; lugarToasts(); };
    });
  };

  /* ── Avisos flotantes ──
     A.toast(texto, tipo ok|mal|aviso|info, abajo, ms, icono): con su icono de RD.I (el del tipo, o «icono»); el símbolo que
     traiga el texto al principio (✔, ⚠, un emoji…) se quita. Nunca encima del momento importante:
     · mientras está a la vista el resultado de la caseta (.resultado) no sale ninguno: esperan y salen al quitarlo (los de
       más de 12 s ya no);
     · con una ventana abierta van arriba al centro (no sobre su pie ni sus botones);
     · en el teléfono (≤ 560 px), uno a la vez: el nuevo reemplaza al anterior. */
  const ICONO_TOAST = { ok: 'ok', mal: 'mal', aviso: 'alerta', info: 'info' };
  const SIMBOLOS = /^[\s\u2190-\u2BFF\u2600-\u27BF\u{1F000}-\u{1FFFF}\uFE0F\u200D]+/u;
  A.sinSimbolo = t => String(t == null ? '' : t).replace(SIMBOLOS, '');
  const hayResultado = () => !!document.querySelector('.resultado:not(.consultando)');
  const angosto = () => !!(G.matchMedia && G.matchMedia('(max-width: 560px)').matches);
  let enEspera = [], vigia = null;
  function lugarToasts() { const c = A.$('#toasts'); if (c) c.classList.toggle('arriba', abiertas.length > 0); }
  function vigilarResultado() {
    if (vigia || typeof MutationObserver === 'undefined') return;
    vigia = new MutationObserver(() => {
      if (hayResultado()) return;
      vigia.disconnect(); vigia = null;
      const l = enEspera.filter(x => Date.now() - x.t < 12000).slice(-2); enEspera = [];
      l.forEach((x, k) => setTimeout(() => A.toast.apply(null, x.a), 450 + k * 700));
    });
    vigia.observe(document.body, { childList: true });
  }
  A.toast = function (msg, tipo, sub, ms, icono) {
    const c = A.$('#toasts'); if (!c) return;
    if (hayResultado()) { enEspera.push({ a: [msg, tipo, sub, ms, icono], t: Date.now() }); vigilarResultado(); return; }
    lugarToasts();
    const t = document.createElement('div');
    t.className = 'toast ' + (tipo || '');
    t.setAttribute('role', tipo === 'mal' ? 'alert' : 'status');
    t.innerHTML = '<span class="t-ic">' + ic(icono || ICONO_TOAST[tipo] || 'info', 18) + '</span><div>' + esc(A.sinSimbolo(msg)) + (sub ? '<small>' + esc(A.sinSimbolo(sub)) + '</small>' : '') + '</div>';
    t.onclick = () => t.remove();
    if (angosto()) while (c.firstChild) c.firstChild.remove();
    c.appendChild(t);
    while (c.children.length > 3) c.firstChild.remove();
    setTimeout(() => t.remove(), ms || 5200);
  };

  /* ── Imagen de un documento ── */
  const CACHE_IMG = {};
  A.urlDoc = async function (d) {
    if (!d || !d.archivo) return null;
    if (CACHE_IMG[d.id]) return CACHE_IMG[d.id];
    if (d.archivo.m) { CACHE_IMG[d.id] = M.dibujar(d.archivo.m).toDataURL('image/jpeg', 0.86); return CACHE_IMG[d.id]; }
    if (d.archivo.img) { const u = await S.imgLeer(d.archivo.img, d.archivo.compartida); if (u) CACHE_IMG[d.id] = u; return u; }
    return null;
  };
  A.zoom = function (url) {
    const z = document.createElement('div');
    z.className = 'zoom';
    z.innerHTML = '<img alt="Documento" src="' + esc(url) + '">';
    z.onclick = () => z.remove();
    document.body.appendChild(z);
  };
  A.visorHtml = d => '<div class="visor" data-img-doc="' + esc(d.id) + '">' + (d.archivo && d.archivo.m ? '<span class="marca-muestra">DOCUMENTO DE MUESTRA</span>' : '') + '<div class="vacio">Cargando el documento…</div></div>';
  A.cargarImgs = async function (el) {
    for (const v of A.$$('[data-img-doc]', el)) {
      const d = S.E.docs[v.dataset.imgDoc];
      const url = await A.urlDoc(d);
      const ph = v.querySelector('.vacio');
      if (!url) { if (ph) ph.textContent = 'La foto se quedó en el equipo que la subió (no se compartió con la demostración).'; continue; }
      if (ph) ph.remove();
      const img = document.createElement('img');
      img.alt = D.TIPOS[d.tipo].nombre; img.src = url; img.onclick = () => A.zoom(url);
      v.appendChild(img);
    }
  };

  /* ── Validación automática ── */
  const SIMBOLO = { ok: 'ok', aviso: 'alerta', error: 'mal', info: 'info' };
  const simbolo = n => ic(SIMBOLO[n] || 'info', 17);
  A.simbolo = simbolo;
  A.checksHtml = checks => '<ul class="checks">' + checks.map(c => '<li class="' + c.n + '"><span class="s">' + simbolo(c.n) + '</span><span>' + esc(c.t.replace(' (consulta simulada)', '')) +
    (c.f === 'oficial' ? '<span class="of" title="En la demostración la consulta a la fuente oficial es simulada">fuente oficial · simulada</span>' : '') + '</span></li>').join('') + '</ul>';
  const VER = {
    valido: ['ok', 'Documento válido', 'Pasa a la revisión documental'],
    observado: ['alerta', 'Válido con observaciones', 'Pasa a la revisión documental con avisos para el revisor'],
    rechazado: ['mal', 'Documento no válido', 'Regresó al proveedor sin llegar a un revisor']
  };
  A.veredictoHtml = (auto, sub) => '<div class="veredicto ' + auto.veredicto + '"><span class="ico">' + ic(VER[auto.veredicto][0], 24) + '</span><div>' + VER[auto.veredicto][1] +
    '<small>' + esc(sub || VER[auto.veredicto][2]) + '</small></div></div>';
  /* Lo que leyó el OCR contra lo registrado. */
  A.datosLeidos = function (d) {
    const E = S.E, c = d.campos || {}, per = d.ambito === 'persona' ? E.personas[d.owner] : null;
    const emp = per ? E.empresas[per.empresaId] : E.empresas[d.owner];
    const filas = [];
    const fila = (campo, leido, reg) => {
      if (!leido && !reg) return;
      const ok = reg == null ? null : (leido && String(leido) === String(reg));
      filas.push('<tr><td><b>' + campo + '</b></td><td class="mono">' + (leido ? esc(leido) : '<span class="hint">no se leyó</span>') + '</td><td class="mono">' + (reg != null ? esc(reg) : '—') + '</td><td>' + (ok == null ? '' : ok ? '<span class="dl-ok" title="Coincide">' + ic('ok', 17) + '</span>' : '<span class="dl-mal" title="No coincide">' + ic('mal', 17) + '</span>') + '</td></tr>');
    };
    if (per) {
      if (c.curp || ['INE', 'CURP', 'DC3', 'LICENCIA', 'MEDICO'].includes(V.BASE(d.tipo))) fila('CURP', c.curps && c.curps.includes(per.curp) ? per.curp : c.curp, per.curp);
      if (c.nss || d.tipo === 'IMSS') fila('NSS', c.nssLista && c.nssLista.includes(per.nss) ? per.nss : c.nss, per.nss);
      if (c.claveElector) fila('Clave de elector', c.claveElector, null);
      if (c.mrz) fila('Zona de lectura (MRZ)', c.mrz.ok ? 'sus 4 dígitos verificadores cuadran' : 'no se confirmó', null);
    }
    if (emp && (c.rfc || ['CSF', 'OPINION_SAT', 'OPINION_IMSS', 'REPSE'].includes(d.tipo))) fila('RFC', c.rfcs && c.rfcs.includes(emp.rfc) ? emp.rfc : c.rfc, emp.rfc);
    if (emp && (c.registroPatronal || ['SUA'].includes(d.tipo))) fila('Registro patronal', c.registroPatronal, emp.registroPatronal || null);
    if (c.vigenciaAnios) fila('Vigencia', c.vigenciaAnios.join(' – '), null);
    if (c.periodo) fila('Periodo', V.mesAnio(c.periodo.mes, c.periodo.anio), null);
    if (c.sentido) fila('Sentido', c.sentido, null);
    if (c.resultado) fila('Resultado', c.resultado, null);
    if (c.folioRepse) fila('Folio REPSE', c.folioRepse, null);
    if (c.curso) fila('Curso', c.curso, null);
    if (c.nssLista && d.tipo === 'SUA') fila('Trabajadores (NSS)', c.nssLista.length + ' leídos', null);
    if (d.vigencia) fila('Vigente hasta', V.fmt(d.vigencia), null);
    if (!filas.length) return '';
    return '<div class="tabla-scroll"><table class="tabla t-leidos"><thead><tr><th>Dato</th><th>Leído en el documento</th><th>Registrado</th><th></th></tr></thead><tbody>' + filas.join('') + '</tbody></table></div>';
  };
  /* Cómo se leyó: con el OCR, el tiempo desde que se tocó el documento hasta el veredicto (total); si esa vez hubo que
     preparar el lector (la primera, ~5 MB), se dice aparte. Lo de antes (sin total) dice el tiempo de la lectura. */
  const seg = ms => (ms / 1000).toFixed(1) + ' s';
  A.motorOcr = d => {
    const o = d.ocr || {};
    if (o.motor === 'tesseract') return 'Leído con OCR en ' + seg(o.total || o.ms || 0) + (o.total ? ' desde el toque' : '') + (o.prep >= 1000 ? ' (la primera vez se preparó el lector: ' + seg(o.prep) + ')' : '') + (o.conf ? ' · confianza ' + o.conf + '%' : '');
    if (o.motor === 'sistema') return 'Generado por el sistema (inducción en línea)';
    if (o.motor === 'muestra') return 'Documento de muestra (datos de la demostración)';
    return '';
  };

  /* ── Ver un documento ── */
  A.verDoc = function (id) {
    const E = S.E, d = E.docs[id];
    if (!d) return;
    const per = d.ambito === 'persona' ? E.personas[d.owner] : null, emp = per ? E.empresas[per.empresaId] : E.empresas[d.owner];
    const m = A.modal({ titulo: D.TIPOS[d.tipo].nombre, sub: (per ? D.nombre(per) + ' · ' : '') + emp.razon, ancho: 980 });
    const pintar = () => {
      const E2 = S.E, d2 = E2.docs[id], e = D.estadoDoc(E2, d2);
      const versiones = D.docsDe(E2, d2.owner, d2.tipo).slice().reverse();
      m.poner('<div class="revision"><div>' + A.visorHtml(d2) + '</div><div>' +
        '<p style="margin-bottom:8px">' + A.chipDoc(e) + ' <span class="sub">' + esc(e.t) + '</span></p>' +
        '<p class="hint" style="margin-bottom:10px">Subido ' + A.tiempo(d2.subido) + ' por ' + esc(d2.por || '—') + (A.motorOcr(d2) ? ' · ' + esc(A.motorOcr(d2)) : '') + '</p>' +
        '<h4 style="margin:6px 0">1 · Validación automática</h4>' + A.veredictoHtml(d2.auto) + A.checksHtml(d2.auto.checks) +
        (A.datosLeidos(d2) ? '<h4 style="margin:14px 0 6px">Datos leídos</h4>' + A.datosLeidos(d2) : '') +
        '<h4 style="margin:14px 0 6px">2 · Revisión documental</h4>' +
        (d2.rev ? '<p class="decidido ' + d2.rev.decision + '">' + ic({ aprobado: 'ok', observado: 'alerta', rechazado: 'mal' }[d2.rev.decision], 17) + '<b>' + esc({ aprobado: 'Aprobado', observado: 'Con observaciones', rechazado: 'Rechazado' }[d2.rev.decision]) + '</b>&nbsp;por ' + esc(d2.rev.por) + ' · ' + A.tiempo(d2.rev.t) + '</p>' +
          (d2.rev.motivo ? '<p class="sub">Motivo: ' + esc(d2.rev.motivo) + '</p>' : '') + (d2.rev.comentario ? '<p class="sub">“' + esc(d2.rev.comentario) + '”</p>' : '') +
          (d2.rev.vigencia ? '<p class="sub">Vigente hasta ' + V.fmt(d2.rev.vigencia) + '</p>' : '')
          : d2.auto.veredicto === 'rechazado' ? '<p class="sub">No llegó a revisión: la validación automática lo regresó.</p>' : '<p class="sub con-ic">' + ic('reloj', 15) + 'En la cola de revisión documental.</p>') +
        (versiones.length > 1 ? '<h4 style="margin:14px 0 6px">Historial de este requisito</h4><div class="lista">' + versiones.map(v => {
          const ev = D.estadoDoc(E2, v);
          return '<div class="fila' + (v.id === id ? '' : ' clic') + '" data-ver-doc="' + v.id + '"><div class="cuerpo"><b>' + (v.id === id ? 'Esta versión' : 'Versión anterior') + '</b><small>' + A.tiempo(v.subido) + ' · ' + esc(v.por || '') + '</small></div>' + A.chipDoc(ev) + '</div>';
        }).join('') + '</div>' : '') +
        (d2.ocr && d2.ocr.texto ? '<details class="mas"><summary>Ver el texto que leyó el OCR</summary><pre>' + esc(d2.ocr.texto) + '</pre></details>' : '') +
        '</div></div>');
      A.cargarImgs(m.cuerpo);
      A.$$('[data-ver-doc]', m.cuerpo).forEach(b => { if (b.dataset.verDoc !== id) b.onclick = () => { m.cerrar(); A.verDoc(b.dataset.verDoc); }; });
    };
    pintar();
    m.alCambiar = pintar;
  };

  /* ── Subir un documento: foto o muestra → OCR → validación automática → revisión ── */
  function comprimir(canvas, max, q) {
    const k = Math.min(1, max / Math.max(canvas.width, canvas.height));
    if (k === 1) return canvas.toDataURL('image/jpeg', q);
    const c = document.createElement('canvas'); c.width = Math.round(canvas.width * k); c.height = Math.round(canvas.height * k);
    c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', q);
  }
  A.subirDoc = function (o) {
    const E = S.E, tipo = o.tipo, def = D.TIPOS[tipo];
    const per = o.ambito === 'persona' ? E.personas[o.owner] : null, emp = per ? E.empresas[per.empresaId] : E.empresas[o.owner];
    const m = A.modal({ titulo: 'Subir: ' + def.nombre, sub: (per ? D.nombre(per) + ' · ' : '') + emp.razon, ancho: 880, alCerrar: () => { cancelado = true; } });
    let cancelado = false, compartir = false;
    // El lector (~5 MB la primera vez) se va preparando mientras se elige el documento
    if (RD.OCR && RD.OCR.soportado()) RD.OCR.preparar().catch(() => {});
    paso1();
    function paso1() {
      m.pie('');
      m.poner('<p class="sub">' + esc(def.ayuda) + '</p>' +
        '<div class="fuentes">' +
        '<label class="fuente"><span class="ic">' + ic('camara', 26) + '</span><span>Tomar foto<small>Con la cámara del teléfono</small></span><input type="file" accept="image/*" capture="environment" hidden data-arch></label>' +
        '<label class="fuente"><span class="ic">' + ic('documento', 26) + '</span><span>Elegir archivo<small>Foto o captura (JPG, PNG)</small></span><input type="file" accept="image/*" hidden data-arch></label>' +
        '<button class="fuente" type="button" data-muestras><span class="ic">' + ic('documentos', 26) + '</span><span>Documento de muestra<small>Para la demostración</small></span></button>' +
        '</div>' +
        '<label class="op-check" style="margin:4px 0 8px"><input type="checkbox" data-compartir> Compartir la foto con los demás equipos de esta demostración</label>' +
        '<p class="hint">La lectura del documento (OCR) se hace en este equipo. Una foto real se queda en este equipo salvo que marques «Compartir» (se borra sola a los 10 días). Mejor usa documentos de muestra.</p>' +
        '<div data-var hidden><h4 style="margin:12px 0 4px">¿Qué documento de muestra?</h4><p class="hint">Cada uno demuestra una regla de la validación automática.</p><div class="variantes">' +
        M.variantesDe(tipo).map(v => '<button type="button" class="variante ' + (v === 'ok' ? 'ok' : '') + '" data-v="' + v + '"><b>' + esc(M.VARIANTES[v].t) + '</b><small>' + esc(M.VARIANTES[v].d) + '</small></button>').join('') + '</div></div>');
      A.$$('[data-arch]', m.cuerpo).forEach(i => i.onchange = () => { if (i.files && i.files[0]) procesar({ archivo: i.files[0] }); });
      A.$('[data-compartir]', m.cuerpo).onchange = ev => { compartir = ev.target.checked; };
      A.$('[data-muestras]', m.cuerpo).onclick = () => { const v = A.$('[data-var]', m.cuerpo); v.hidden = false; v.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); };
      A.$$('[data-v]', m.cuerpo).forEach(b => b.onclick = () => procesar({ variante: b.dataset.v }));
    }
    async function procesar(fuente) {
      const t0 = performance.now();                // el toque: de aquí al veredicto es el tiempo que se dice
      let canvas, p = null;
      try {
        if (fuente.variante) {
          const ctxM = { hoy: V.hoy(), persona: per, empresa: emp, planta: S.E.planta.nombre, personal: D.personasDe(S.E, emp.id) };
          if (tipo === 'IMSS') ctxM.empleador = emp;
          p = M.params(tipo, ctxM, fuente.variante);
          canvas = M.dibujar(p);
        } else {
          if (!/^image\//.test(fuente.archivo.type || 'image/')) { A.toast('En la demostración sube una foto o captura (JPG o PNG). En producción también se aceptan PDF.', 'aviso'); return; }
          canvas = await RD.OCR.aCanvas(fuente.archivo);
        }
      } catch (e) { A.toast('No se pudo abrir la imagen: ' + e.message, 'mal'); return; }
      const vista = comprimir(canvas, 1600, 0.82);
      m.poner('<div class="proceso"><div><div class="escaneo" data-esc><img class="prev-doc" alt="Documento" src="' + vista + '"></div></div><div>' +
        '<b data-st>Leyendo el documento (OCR)…</b><div class="barra"><i data-pb></i></div><p class="hint" data-st2>Preparando…</p>' +
        '<ul class="checks" data-pasos style="margin-top:10px"><li class="ok"><span class="s">' + simbolo('ok') + '</span><span>Imagen recibida (' + canvas.width + ' × ' + canvas.height + ' px)</span></li></ul></div></div>');
      m.pie('<button class="btn fant" data-cancelar>Cancelar</button>');
      A.$('[data-cancelar]', m.pieEl).onclick = () => m.cerrar();
      A.$('.prev-doc', m.cuerpo).onclick = () => A.zoom(vista);
      const paso = (n, t) => { const ul = A.$('[data-pasos]', m.cuerpo); if (ul) ul.insertAdjacentHTML('beforeend', '<li class="' + n + '"><span class="s">' + simbolo(n) + '</span><span>' + esc(t) + '</span></li>'); };
      let texto = '', motor = 'tesseract', conf = null, ms = 0, falla = null, prep = 0;
      // La visita guiada (js/rd-tour.js) con «Hazlo por mí» o en automático: la muestra se lee al momento, sin esperar al OCR.
      const rapido = !!p && !!(RD.TOUR && RD.TOUR.rapido && RD.TOUR.rapido());
      if (rapido) {
        const b = A.$('[data-pb]', m.cuerpo); if (b) b.style.width = '100%';
        const s = A.$('[data-st2]', m.cuerpo); if (s) s.textContent = 'Documento de muestra';
        await new Promise(r => setTimeout(r, 650));
        texto = M.texto(p); motor = 'muestra';
      } else try {
        const r = await RD.OCR.leer(canvas, {
          mrz: tipo === 'INE',
          progreso: (x, t) => { const b = A.$('[data-pb]', m.cuerpo); if (b) b.style.width = Math.round(x * 100) + '%'; const s = A.$('[data-st2]', m.cuerpo); if (s) s.textContent = t + ' ' + Math.round(x * 100) + '%'; }
        });
        texto = r.texto; conf = r.conf; ms = r.ms; prep = r.prep || 0;
      } catch (e) { falla = e.message || String(e); }
      if (cancelado) return;
      if (rapido) paso('ok', 'Documento de muestra: sus datos se leyeron al momento');
      else if (falla) {
        if (!p) { m.poner('<div class="error-form">No se pudo leer el documento en este equipo: ' + esc(falla) + '</div><p>En la demostración usa un documento de muestra.</p>'); m.pie('<button class="btn prim" data-otra>Elegir otro</button>'); A.$('[data-otra]', m.pieEl).onclick = paso1; return; }
        texto = M.texto(p); motor = 'muestra';
        paso('aviso', 'El lector OCR no está disponible en este equipo (' + falla + '): se usaron los datos del documento de muestra');
      } else paso('ok', 'Lectura del texto (OCR): ' + (texto.replace(/\s/g, '').length) + ' caracteres en ' + seg(ms) + ' · confianza ' + conf + '%' + (prep >= 1000 ? ' · antes se preparó el lector (' + seg(prep) + ', sólo la primera vez)' : ''));
      const esc1 = A.$('[data-esc]', m.cuerpo); if (esc1) esc1.classList.remove('escaneo');
      const campos = V.extraer(texto);
      const hallado = ['curp', 'nss', 'rfc', 'claveElector', 'registroPatronal', 'periodo', 'folioRepse', 'sentido', 'resultado', 'curso'].filter(k => campos[k]).map(k => ({ curp: 'CURP', nss: 'NSS', rfc: 'RFC', claveElector: 'clave de elector', registroPatronal: 'registro patronal', periodo: 'periodo', folioRepse: 'folio REPSE', sentido: 'sentido', resultado: 'resultado', curso: 'curso' })[k]);
      paso(hallado.length || campos.fechas.length ? 'ok' : 'aviso', 'Extracción de datos: ' + (hallado.concat(campos.fechas.length ? [campos.fechas.length + ' fecha' + (campos.fechas.length > 1 ? 's' : '')] : []).join(', ') || 'no se encontraron datos'));
      let archivo;
      if (p) archivo = { m: p };
      else {
        const imgId = 'I' + S.uid();
        try { await S.imgGuardar(imgId, vista, compartir); } catch (e) { A.toast('La foto no se pudo compartir: ' + e.message, 'aviso'); compartir = false; }
        archivo = { img: imgId, compartida: compartir, nombre: (fuente.archivo.name || 'foto').slice(0, 80) };
      }
      const ocr = { motor, ms, conf, texto: texto.slice(0, 2500) };
      if (motor === 'tesseract') { ocr.total = Math.round(performance.now() - t0); if (prep >= 1000) ocr.prep = prep; }
      const d = D.armarDoc(S.E, { tipo, ambito: o.ambito, owner: o.owner, archivo, campos, ocr });
      S.emitir({ k: 'doc_sub', d });
      if (cancelado) return;
      resultado(d, vista);
      if (o.alTerminar) o.alTerminar(d);
    }
    function resultado(d, vista) {
      const malo = d.auto.veredicto === 'rechazado';
      m.poner('<div class="proceso"><div><img class="prev-doc" alt="Documento" src="' + vista + '"><p class="hint" style="margin-top:6px">' + esc(A.motorOcr(d)) + '</p></div><div>' +
        A.veredictoHtml(d.auto, malo ? 'No llegó a la revisión documental: corrige y vuelve a subirlo' : 'Ya está en la cola de la revisión documental') +
        A.checksHtml(d.auto.checks) +
        (A.datosLeidos(d) ? '<h4 style="margin:14px 0 6px">Datos leídos</h4>' + A.datosLeidos(d) : '') +
        (d.ocr && d.ocr.texto ? '<details class="mas"><summary>Ver el texto que leyó el OCR</summary><pre>' + esc(d.ocr.texto) + '</pre></details>' : '') +
        '</div></div>');
      A.$('.prev-doc', m.cuerpo).onclick = () => A.zoom(vista);
      m.pie((malo ? '<button class="btn prim" data-otra>Subir otro</button>' : '<button class="btn fant" data-otra>Subir otro</button>') + '<button class="btn ' + (malo ? 'fant' : 'prim') + '" data-listo>Listo</button>');
      A.$('[data-otra]', m.pieEl).onclick = paso1;
      A.$('[data-listo]', m.pieEl).onclick = () => m.cerrar();
    }
  };

  /* ── QR ── */
  A.qrSvg = function (texto, clase) {
    const q = G.qrcode(0, 'M');
    q.addData(texto); q.make();
    const n = q.getModuleCount(), b = 2;
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += 'M' + (c + b) + ' ' + (r + b) + 'h1v1h-1z';
    return '<svg xmlns="http://www.w3.org/2000/svg" class="' + (clase || '') + '" viewBox="0 0 ' + (n + 2 * b) + ' ' + (n + 2 * b) + '" shape-rendering="crispEdges" role="img" aria-label="Código QR"><rect width="100%" height="100%" fill="#fff"/><path d="' + d + '" fill="#0B2545"/></svg>';
  };
  A.qrPng = function (texto, px) {
    const q = G.qrcode(0, 'M');
    q.addData(texto); q.make();
    const n = q.getModuleCount(), b = 4, k = Math.max(4, Math.floor((px || 600) / (n + 2 * b)));
    const c = document.createElement('canvas'); c.width = c.height = (n + 2 * b) * k;
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.fillStyle = '#0B2545';
    for (let r = 0; r < n; r++) for (let cc = 0; cc < n; cc++) if (q.isDark(r, cc)) x.fillRect((cc + b) * k, (r + b) * k, k, k);
    return c.toDataURL('image/png');
  };
  A.urlGafete = per => S.BASE + 'app.html' + D.qrRuta(S.codigo, per);
  A.descargar = function (nombre, url) {
    const a = document.createElement('a'); a.href = url; a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
  };
  A.descargarQr = per => A.descargar('QR_' + D.nombre(per).replace(/\s+/g, '_') + '.png', A.qrPng(A.urlGafete(per), 700));
  A.imprimirPases = function (personas) {
    const E = S.E;
    let el = A.$('#impresion');
    if (!el) { el = document.createElement('div'); el.id = 'impresion'; document.body.appendChild(el); }
    el.innerHTML = personas.map(p => {
      const emp = E.empresas[p.empresaId];
      return '<div class="pase"><div class="p-cab"><img src="' + S.BASE + 'img/avba-logo.png" alt=""><b>PASE DE ACCESO<br>CONTRATISTA</b></div><div class="p-cuerpo">' +
        M.avatar(p, 64) + '<div class="p-nombre">' + esc(D.nombre(p)) + '</div><div class="p-emp">' + esc(p.puesto || '') + '<br>' + esc(emp.razon) + '</div>' +
        '<div class="p-qr">' + A.qrSvg(A.urlGafete(p)) + '</div><div class="p-muestra">MUESTRA · DEMOSTRACIÓN</div></div>' +
        '<div class="p-pie">' + esc(E.planta.nombre) + ' · La caseta valida en línea que su documentación esté completa y vigente.</div></div>';
    }).join('');
    setTimeout(() => G.print(), 150);
  };

  /* ── Inducción en línea (genera la constancia al aprobar) ── */
  const PREGUNTAS = [
    ['¿Qué haces si suena la alarma de evacuación?', ['Termino lo que estoy haciendo', 'Dejo todo y voy al punto de reunión por la ruta señalada', 'Espero a mi supervisor'], 1],
    ['¿Desde qué altura se considera «trabajo en altura» (NOM-009)?', ['1.80 m', '5 m', 'Sólo en techos'], 0],
    ['¿Quién puede quitar un candado de bloqueo (LOTO)?', ['Cualquiera del área', 'Sólo quien lo colocó', 'El guardia'], 1],
    ['¿Qué EPP es obligatorio en toda la planta?', ['Casco, lentes y calzado de seguridad', 'Sólo chaleco', 'Ninguno en pasillos'], 0]
  ];
  A.RESPUESTAS_INDUCCION = PREGUNTAS.map(p => p[2]);       // la visita guiada contesta con «Hazlo por mí»
  A.induccion = function (pid) {
    const per = S.E.personas[pid];
    const m = A.modal({ titulo: 'Inducción de seguridad en línea', sub: D.nombre(per) + ' · ' + S.E.planta.nombre, ancho: 640 });
    const diapos = [
      ['Bienvenido a ' + S.E.planta.nombre, ['Esta inducción dura 3 minutos y vale 6 meses.', 'Al aprobarla, la constancia queda en tu expediente sola: no hay que subir nada.', 'Necesitas 3 de 4 respuestas correctas.']],
      ['Equipo de protección personal (EPP)', ['Casco, lentes y calzado de seguridad en toda la planta.', 'Arnés con línea de vida para trabajos en altura desde 1.80 m.', 'Guantes según la tarea (eléctricos, de soldador, anticorte).']],
      ['Emergencias y bloqueos', ['Al oír la alarma: deja todo y ve al punto de reunión por la ruta señalada.', 'Un candado de bloqueo (LOTO) sólo lo quita quien lo colocó.', 'Reporta cualquier condición insegura a tu supervisor.']]
    ];
    let i = 0;
    const diapo = () => {
      const d = diapos[i];
      m.poner('<div class="diapo"><h4>' + esc(d[0]) + '</h4><ul>' + d[1].map(x => '<li>' + esc(x) + '</li>').join('') + '</ul></div><p class="hint" style="margin-top:8px">' + (i + 1) + ' de ' + diapos.length + '</p>');
      m.pie((i ? '<button class="btn fant" data-ant>Anterior</button>' : '') + '<button class="btn prim" data-sig>' + (i < diapos.length - 1 ? 'Siguiente' : 'Ir al examen') + '</button>');
      if (i) A.$('[data-ant]', m.pieEl).onclick = () => { i--; diapo(); };
      A.$('[data-sig]', m.pieEl).onclick = () => { if (i < diapos.length - 1) { i++; diapo(); } else examen(); };
    };
    const examen = () => {
      m.poner('<div class="quiz">' + PREGUNTAS.map((p, k) => '<div class="preg"><b>' + (k + 1) + '. ' + esc(p[0]) + '</b>' + p[1].map((o, j) => '<label><input type="radio" name="q' + k + '" value="' + j + '"> ' + esc(o) + '</label>').join('') + '</div>').join('') + '</div>');
      m.pie('<button class="btn prim" data-calificar>Calificar</button>');
      A.$('[data-calificar]', m.pieEl).onclick = () => {
        let bien = 0, falta = false;
        PREGUNTAS.forEach((p, k) => {
          const sel = A.$('input[name=q' + k + ']:checked', m.cuerpo);
          if (!sel) { falta = true; return; }
          A.$$('input[name=q' + k + ']', m.cuerpo).forEach(x => { x.disabled = true; if (+x.value === p[2]) x.parentNode.classList.add('bien'); else if (x.checked) x.parentNode.classList.add('malr'); });
          if (+sel.value === p[2]) bien++;
        });
        if (falta) { A.toast('Contesta las 4 preguntas', 'aviso'); A.$$('input', m.cuerpo).forEach(x => { x.disabled = false; x.parentNode.classList.remove('bien', 'malr'); }); return; }
        if (bien >= 3) {
          S.emitir({ k: 'induccion', pid, aciertos: bien, total: PREGUNTAS.length, docId: D.id('D') });
          m.pie('<span class="chip ok grande">' + ic('ok', 15) + 'Aprobada: ' + bien + ' de ' + PREGUNTAS.length + '</span><button class="btn prim" data-cerrar>Listo</button>');
          A.toast('Inducción aprobada: la constancia quedó en su expediente', 'ok');
        } else m.pie('<span class="chip mal grande">' + ic('mal', 15) + bien + ' de ' + PREGUNTAS.length + ': vuelve a intentarlo</span><button class="btn prim" data-otra>Repetir</button>');
        const c = A.$('[data-cerrar]', m.pieEl); if (c) c.onclick = () => m.cerrar();
        const r = A.$('[data-otra]', m.pieEl); if (r) r.onclick = () => { i = 0; diapo(); };
      };
    };
    diapo();
  };

  /* ── Correo (vista previa: en la demostración no se manda) ── */
  A.vistaCorreo = function (av) {
    const E = S.E, emp = E.empresas[av.para];
    const para = emp ? emp.contacto + ' <' + emp.correo + '>' : av.para === 'planta' ? 'Seguridad Industrial · ' + E.planta.nombre : 'Revisión documental AVBA';
    const m = A.modal({ titulo: 'Vista previa del aviso', sub: 'En la demostración los correos no se mandan', ancho: 620 });
    m.poner('<div class="correo-prev"><div class="cab"><b>De:</b> AVBA · Revisión documental &lt;certificaciones@avba.com.mx&gt;<br><b>Para:</b> ' + esc(para) + '<br><b>Asunto:</b> ' + esc(av.titulo) + '</div><div class="cuerpo-c">' +
      '<p>Hola' + (emp ? ' ' + esc(emp.contacto.split(' ').slice(0, 2).join(' ')) : '') + ',</p><p style="margin:10px 0;white-space:pre-line">' + esc(av.texto) + '</p>' +
      (emp ? '<p><a href="' + S.BASE + 'app.html?sala=' + S.codigo + '#/proveedor/' + emp.id + '">Abrir el portal de proveedores ›</a></p>' : '') +
      '<p class="hint" style="margin-top:14px">Este aviso también se vio al momento en el portal y sale por correo.</p></div></div>');
  };
})(window);
