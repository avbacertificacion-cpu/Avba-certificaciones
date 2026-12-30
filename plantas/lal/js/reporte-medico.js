/*
  El reporte del turno del servicio médico (cuidado 44): la tarjeta «📋 Reporte del turno» de medico.html. Servidor: api/ReportesMedico.php.
  Pedido del usuario: «necesito que el personal médico pueda subir un reporte muy sencillo que diga cantidad de TA tomadas en el turno,
  anote la cantidad y adjunte evidencia. La evidencia serán los reportes que ellos llenan a diario. Pueden ser varias hojas o varias
  fotografías. Y ese reporte lo tiene que ver el administrador de planta.»

  - El turno (día 07:00–19:00, noche 19:00–07:00: la noche lleva el día en que empezó), cuántas TA, la evidencia —la foto de cada hoja
    (la cámara o la galería; aquí se achica a 2000 px) o su PDF, hasta 20— y una nota opcional. Por omisión, el turno que acaba de
    terminar (si no han pasado 3 horas) o el que está en curso.
  - Se guarda primero en el equipo (IndexedDB «ca_medico_rep»; en CDU, js/planta.js le pone el prefijo de la planta) y se manda en
    partes: los datos (MED_REPORTE_ENVIAR) y después cada hoja (MED_REPORTE_ARCHIVO). Sin señal o si se corta a la mitad, sigue después
    sólo con lo que falta: el servidor no repite nada (el reporte por su uid, cada hoja por su número). Lleva la llave de subida de
    quien lo llenó (cuidado 11): sube a su nombre aunque cierre su sesión.
  - Ya completo en el servidor, se borra del equipo. «Reportes que mandaste»: los del servidor (MED_REPORTES: sólo los suyos) y los que
    esperan en el equipo, con su avance («Enviando hoja 2 de 5…»); el que no se aceptó, con «Reintentar», «Corregir» y «Descartar».
  - En la vista previa de los perfiles (CDU) se ve, pero no se guarda ni se manda nada.
  window.CA_REP_MED = { pendientes(): cuántos esperan en el equipo, enviar() }.
*/
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  if (!$('c-rep') || ($('todo') && $('todo').hidden)) return;       // sin sesión o sin permiso, la página no se abrió
  var API = 'api/index.php', CLAVE = window.CA_SESION || 'ca_sesion', CLAVE_MIOS = 'ca_medico_reportes';
  var BD_NOMBRE = 'ca_medico_rep', ALMACEN = 'rep';
  var MAX_HOJAS = 20, MAX_CANTIDAD = 2000, LADO = 2000, CALIDAD = 0.8, DIAS_ATRAS = 7, ESPERA_MS = 120000, VER = 8;
  var DIA_MIN = 7 * 60, NOCHE_MIN = 19 * 60;           // los turnos de la planta (ControlAccesos::CAMBIO_DIA / CAMBIO_NOCHE)
  var DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  var PDF = 'application/pdf';

  function sesion() { try { return JSON.parse(localStorage.getItem(CLAVE) || 'null'); } catch (e) { return null; } }
  var AQUI = sesion();                       // quien abrió esta pantalla: el reporte es suyo aunque en otra pestaña entre otra persona
  function leer(k, d) { try { var v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? d : v; } catch (e) { return d; } }
  function guardar(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function dos(n) { return (n < 10 ? '0' : '') + n; }
  function fechaDe(d) { return d.getFullYear() + '-' + dos(d.getMonth() + 1) + '-' + dos(d.getDate()); }
  function horaTxt(d) { return fechaDe(d) + ' ' + dos(d.getHours()) + ':' + dos(d.getMinutes()) + ':' + dos(d.getSeconds()); }
  function aFecha(f) { var p = String(f).split('-'); return new Date(+p[0], +p[1] - 1, +p[2], 12, 0, 0); }
  function sumar(f, n) { var d = aFecha(f); d.setDate(d.getDate() + n); return fechaDe(d); }
  function corta(f) { var d = aFecha(f); return DIAS[d.getDay()] + ' ' + dos(d.getDate()) + '/' + dos(d.getMonth() + 1); }
  function larga(f) { return corta(f) + '/' + aFecha(f).getFullYear(); }
  function cuando(t) { t = String(t || ''); return t ? t.slice(8, 10) + '/' + t.slice(5, 7) + ' a las ' + t.slice(11, 16) : ''; }
  function mb(b) { return (b / 1048576).toFixed(1).replace(/\.0$/, '') + ' MB'; }
  function vistaPrevia() { return !!(window.CA_VISTA_PREVIA && window.CA_VISTA_PREVIA.activa); }
  function enLinea() { return navigator.onLine !== false; }
  var tToast;
  function toast(t, err) {
    var el = $('toast'); if (!el) return;
    el.textContent = t; el.className = 'toast' + (err ? ' err' : ''); el.hidden = false;
    clearTimeout(tToast); tToast = setTimeout(function () { el.hidden = true; }, 5000);
  }
  function nuevoUid() {
    try { if (window.crypto && crypto.randomUUID) return 'rep-' + crypto.randomUUID(); } catch (e) {}
    var s = ''; for (var i = 0; i < 24; i++) s += Math.floor(Math.random() * 16).toString(16);
    return 'rep-' + Date.now().toString(36) + '-' + s;
  }

  /* ── El turno: día 07:00–19:00, noche 19:00–07:00 (lleva el día en que empezó) ── */
  function turnoDe(d) {
    var m = d.getHours() * 60 + d.getMinutes();
    if (m >= DIA_MIN && m < NOCHE_MIN) return { fecha: fechaDe(d), turno: 'D' };
    if (m >= NOCHE_MIN) return { fecha: fechaDe(d), turno: 'N' };
    return { fecha: sumar(fechaDe(d), -1), turno: 'N' };
  }
  function inicio(t) { var d = aFecha(t.fecha); d.setHours(0, t.turno === 'D' ? DIA_MIN : NOCHE_MIN, 0, 0); return d; }
  function anterior(t) { return t.turno === 'N' ? { fecha: t.fecha, turno: 'D' } : { fecha: sumar(t.fecha, -1), turno: 'N' }; }
  /** El turno que acaba de terminar (si no han pasado 3 horas) o el que está en curso */
  function porOmision() { var ya = new Date(), a = turnoDe(ya); return ya - inicio(a) < 3 * 3600000 ? anterior(a) : a; }
  function textoTurno(f, t) { return (t === 'D' ? 'Turno de día' : 'Turno de noche') + ' del ' + larga(f); }
  function horasTurno(f, t) { return t === 'D' ? 'de las 07:00 a las 19:00' : 'de las 19:00 a las 07:00 del ' + corta(sumar(f, 1)); }
  function icono(t) { return t === 'D' ? '☀' : '🌙'; }

  /* ── Lo guardado en el equipo: IndexedDB «ca_medico_rep» (con las fotos); sin IndexedDB, en la memoria de la página ── */
  var BDP = null, SIN_BD = false, MEM = {};
  function bd() {
    if (SIN_BD) return Promise.reject(new Error('sin IndexedDB'));
    if (BDP) return BDP;
    BDP = new Promise(function (ok, mal) {
      try {
        var q = indexedDB.open(BD_NOMBRE, 1);
        q.onupgradeneeded = function () { var d = q.result; if (!d.objectStoreNames.contains(ALMACEN)) d.createObjectStore(ALMACEN, { keyPath: 'uid' }); };
        q.onsuccess = function () { ok(q.result); };
        q.onerror = function () { mal(q.error || new Error('IndexedDB')); };
        q.onblocked = function () { mal(new Error('IndexedDB ocupada')); };
      } catch (e) { mal(e); }
    });
    BDP.catch(function () { SIN_BD = true; BDP = null; pintarSinBd(); });
    return BDP;
  }
  function enBd(modo, fn) {
    return bd().then(function (d) {
      return new Promise(function (ok, mal) {
        var t = d.transaction(ALMACEN, modo), q = fn(t.objectStore(ALMACEN));
        t.oncomplete = function () { ok(q && 'result' in q ? q.result : undefined); };
        t.onerror = t.onabort = function () { mal(t.error || new Error('IndexedDB')); };
      });
    });
  }
  function valores(o) { return Object.keys(o).map(function (k) { return o[k]; }); }
  function todos() { return bd().then(function () { return enBd('readonly', function (s) { return s.getAll(); }); }, function () { return valores(MEM); }).then(function (l) { return l || []; }, function () { return valores(MEM); }); }
  // Si el equipo no tiene IndexedDB, en la memoria de la página (se pierde al cerrarla: la tarjeta lo dice). Si sí tiene y no cabe, error.
  function ponerLocal(it) { return bd().then(function () { return enBd('readwrite', function (s) { s.put(it); }); }, function () { MEM[it.uid] = it; }); }
  function quitarLocal(uid) { return bd().then(function () { return enBd('readwrite', function (s) { s.delete(uid); }); }, function () { delete MEM[uid]; }); }
  function pintarSinBd() { var a = $('rep-sin-bd'); if (a) a.hidden = !SIN_BD; }

  /* ── Lo que ya está en el servidor (MED_REPORTES: el servicio médico ve sólo lo suyo) ── */
  var CACHE = leer(CLAVE_MIOS, null) || {};
  var MIOS = [], MAXB = +CACHE.max_bytes || 15 * 1048576, VER_TODOS = false;
  (function () { var s = sesion(); if (s && CACHE.usuario === s.usuario && Array.isArray(CACHE.reportes)) MIOS = CACHE.reportes; })();
  function maxBytes() { return MAXB; }
  function cargarMios() {
    var s = sesion();
    if (!s || !s.token || !enLinea()) { pintar(); return Promise.resolve(); }
    return fetch(API + '?action=MED_REPORTES', { headers: { Authorization: 'Bearer ' + s.token } }).then(function (r) { return r.json(); }).then(function (r) {
      if (!r || r.status !== 'success') return;
      MIOS = (r.reportes || []).filter(function (x) { return x.propio; });     // Administración ve todos: aquí, sólo los suyos
      if (r.max_bytes) MAXB = +r.max_bytes;
      guardar(CLAVE_MIOS, { usuario: s.usuario, reportes: MIOS.slice(0, 60), max_bytes: MAXB, t: Date.now() });
    }).catch(function () {}).then(pintar);
  }
  function descarga(a, mini) {
    var s = sesion() || {};
    return 'descargar.php?tipo=med_reporte&id=' + a.id + (mini ? '&m=1' : '') + '&token=' + encodeURIComponent(CA_LLAVE(s.token));
  }

  /* ── El formulario ── */
  var F = { turno: '', fecha: '', hojas: [] }, SEQ = 0, LOCALES = [], PREP = Promise.resolve();
  function msg(t) { var m = $('rep-err'); m.textContent = t || ''; m.hidden = !t; if (t) m.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
  function verForm(si) { $('f-rep').hidden = !si; $('rep-otro').hidden = si; }
  function abrir() {
    $('c-rep').hidden = false; $('b-rep').setAttribute('aria-expanded', 'true');
    verForm(true);
    // Sin nada escrito, el turno por omisión de ahora (la pantalla pudo quedarse abierta desde el turno anterior)
    if (!F.tocado && !F.hojas.length && !$('rep-cant').value && !$('rep-nota').value.trim()) ponerTurno(porOmision());
    $('c-rep').scrollIntoView({ block: 'start', behavior: 'smooth' });
    cargarMios();
  }
  function cerrar() { $('c-rep').hidden = true; $('b-rep').setAttribute('aria-expanded', 'false'); }
  $('b-rep').addEventListener('click', function () { if ($('c-rep').hidden) abrir(); else cerrar(); });
  $('rep-cerrar').addEventListener('click', cerrar);
  $('rep-otro').addEventListener('click', function () { verForm(true); $('f-rep').scrollIntoView({ block: 'start', behavior: 'smooth' }); });

  function ponerTurno(t) { F.turno = t.turno; F.fecha = t.fecha; $('rep-fecha').value = t.fecha; pintarTurno(); }
  function yaMandado(t) {
    var s = sesion() || {};
    var l = MIOS.filter(function (x) { return x.fecha === t.fecha && x.turno === t.turno; })
      .concat(LOCALES.filter(function (x) { return x.usuario === s.usuario && x.fecha === t.fecha && x.turno === t.turno; }));
    return l[0] || null;
  }
  function pintarTurno() {
    var hoy = fechaDe(new Date());
    $('rep-fecha').max = hoy; $('rep-fecha').min = sumar(hoy, -DIAS_ATRAS);
    [].forEach.call(document.querySelectorAll('#rep-turnos [data-turno]'), function (b) { b.setAttribute('aria-checked', b.dataset.turno === F.turno ? 'true' : 'false'); });
    var tx = $('rep-turno-tx'), ya = $('rep-ya');
    if (!F.turno || !F.fecha) { tx.textContent = 'Elige el turno y el día en que empezó.'; ya.hidden = true; return; }
    var t = { fecha: F.fecha, turno: F.turno };
    tx.textContent = icono(t.turno) + ' ' + textoTurno(t.fecha, t.turno) + ' · ' + horasTurno(t.fecha, t.turno);
    var m = '';
    if (inicio(t) > new Date()) m = '⚠ Ese turno todavía no empieza: elige el turno que acabas de terminar.';
    else if (t.fecha < sumar(hoy, -DIAS_ATRAS)) m = '⚠ Sólo se reportan los turnos de los últimos ' + DIAS_ATRAS + ' días.';
    else {
      var y = yaMandado(t);
      if (y) m = 'Ya mandaste un reporte de este turno (' + y.cantidad + ' TA' + (y.recibido ? ', ' + cuando(y.recibido) : '') + '). Si te equivocaste, quítalo abajo («Quitar») y manda el nuevo.';
    }
    ya.textContent = m; ya.hidden = !m; ya.className = 'aviso ' + (/^⚠/.test(m) ? 'mal' : 'info');
  }
  $('rep-turnos').addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-turno]'); if (!b) return;
    F.turno = b.dataset.turno; F.tocado = true; if (!F.fecha) F.fecha = $('rep-fecha').value || porOmision().fecha;
    msg(''); pintarTurno();
  });
  $('rep-fecha').addEventListener('change', function () { F.fecha = this.value; F.tocado = true; msg(''); pintarTurno(); });
  $('rep-cant').addEventListener('input', function () { this.value = this.value.replace(/\D/g, '').slice(0, 4); });

  /* La evidencia: cada foto se achica aquí (2000 px, JPEG) al elegirla; el PDF se copia a la memoria al elegirlo (tal cual) */
  function pintarHojas() {
    var n = F.hojas.length;
    $('rep-hojas').innerHTML = F.hojas.map(function (x, i) {
      var cont = x.prep ? '<span class="prep">Preparando…</span>'
        : x.tipo === PDF ? '<span class="pdf">PDF</span><small>' + esc(x.nombre || '') + '</small>' : '<img src="' + x.url + '" alt="Hoja ' + (i + 1) + '">';
      return '<div class="rep-h' + (x.prep ? ' prep' : '') + '">' + cont + '<b>Hoja ' + (i + 1) + '</b>' +
        '<button type="button" class="x" data-quitar-hoja="' + x.id + '" aria-label="Quitar la hoja ' + (i + 1) + '">×</button></div>';
    }).join('');
    $('rep-hojas').hidden = !n;
    $('rep-hojas-tx').textContent = n ? n + (n === 1 ? ' hoja' : ' hojas') + (n >= MAX_HOJAS ? ' (es el máximo).' : '. Para agregar otra, toca «📷 Tomar foto» otra vez.')
      : 'Una foto por hoja (hasta ' + MAX_HOJAS + '), o el PDF escaneado. Sin tomas en el turno (0 TA), no hace falta.';
    $('rep-foto').disabled = $('rep-elegir').disabled = n >= MAX_HOJAS;
  }
  function quitarHoja(x) {
    var i = F.hojas.indexOf(x); if (i < 0) return;
    if (x.url) URL.revokeObjectURL(x.url);
    F.hojas.splice(i, 1); pintarHojas();
  }
  $('rep-hojas').addEventListener('click', function (ev) {
    var b = ev.target.closest('[data-quitar-hoja]'); if (!b) return;
    quitarHoja(F.hojas.filter(function (x) { return String(x.id) === b.dataset.quitarHoja; })[0]);
  });
  function esPdf(f) { return f.type === PDF || /\.pdf$/i.test(f.name || ''); }
  function esFoto(f) { return /^image\//.test(f.type || '') || /\.(jpe?g|png|webp|heic|heif|gif|bmp)$/i.test(f.name || ''); }
  function aJpeg(img, lado, calidad) {
    return new Promise(function (ok, mal) {
      var w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, lado / Math.max(w, h));
      var c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
      var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      c.toBlob(function (b) { if (b) ok(b); else mal(new Error('foto')); }, 'image/jpeg', calidad);
    });
  }
  function achicar(f) {
    return new Promise(function (ok, mal) {
      var url = URL.createObjectURL(f), img = new Image();
      img.onload = function () {
        // Una hoja escrita a mano se lee bien a 2000 px; si aun así pesa más de lo que deja el servidor, menos calidad o más chica
        aJpeg(img, LADO, CALIDAD).then(function (b) {
          return b.size <= maxBytes() * 0.95 ? b : aJpeg(img, LADO, 0.6).then(function (b2) { return b2.size <= maxBytes() * 0.95 ? b2 : aJpeg(img, 1400, 0.6); });
        }).then(function (b) { URL.revokeObjectURL(url); ok(b); }, function (e) { URL.revokeObjectURL(url); mal(e); });
      };
      img.onerror = function () { URL.revokeObjectURL(url); mal(new Error('foto')); };
      img.src = url;
    });
  }
  function preparar(f, x) {
    if (F.hojas.indexOf(x) < 0) return Promise.resolve();                  // la quitaron antes de prepararla
    if (esPdf(f)) {
      if (f.size > maxBytes()) { quitarHoja(x); msg('El PDF «' + (f.name || '') + '» pesa ' + mb(f.size) + ': el máximo es ' + mb(maxBytes()) + '. Mándalo como fotos de cada hoja.'); return Promise.resolve(); }
      return (f.arrayBuffer ? f.arrayBuffer() : new Response(f).arrayBuffer()).then(function (buf) {
        if (F.hojas.indexOf(x) < 0) return;
        x.blob = new Blob([buf], { type: PDF }); x.tipo = PDF; x.bytes = x.blob.size; x.prep = false; pintarHojas();
      }, function () { quitarHoja(x); msg('No se pudo leer el PDF «' + (f.name || '') + '»: elígelo otra vez.'); });
    }
    return achicar(f).then(function (b) {
      if (F.hojas.indexOf(x) < 0) return;
      x.blob = b; x.tipo = 'image/jpeg'; x.bytes = b.size; x.url = URL.createObjectURL(b); x.prep = false; pintarHojas();
    }, function () { quitarHoja(x); msg('No se pudo leer la foto' + (f.name ? ' «' + f.name + '»' : '') + ': tómala otra vez con «📷 Tomar foto».'); });
  }
  function agregarArchivos(files) {
    msg('');
    var lista = [].slice.call(files || []), lugar = MAX_HOJAS - F.hojas.length;
    var malas = lista.filter(function (f) { return !esPdf(f) && !esFoto(f); });
    lista = lista.filter(function (f) { return esPdf(f) || esFoto(f); });
    if (malas.length) msg('La evidencia es la foto de las hojas o su PDF: «' + (malas[0].name || 'ese archivo') + '» no se agregó.');
    if (lista.length > lugar) { msg('Son ' + MAX_HOJAS + ' hojas a lo más por reporte: ' + (lugar > 0 ? 'se agregan las primeras ' + lugar + '.' : 'ya no caben más.')); lista = lista.slice(0, Math.max(0, lugar)); }
    lista.forEach(function (f) {
      var x = { id: ++SEQ, prep: true, nombre: f.name || '' };
      F.hojas.push(x);
      PREP = PREP.then(function () { return preparar(f, x); });           // una a la vez: un teléfono viejo no se queda sin memoria
    });
    pintarHojas();
  }
  $('rep-foto').addEventListener('click', function () { $('rep-archivo-foto').value = ''; $('rep-archivo-foto').click(); });
  $('rep-elegir').addEventListener('click', function () { $('rep-archivo').value = ''; $('rep-archivo').click(); });
  $('rep-archivo-foto').addEventListener('change', function () { agregarArchivos(this.files); });
  $('rep-archivo').addEventListener('change', function () { agregarArchivos(this.files); });

  function limpiarForm() {
    F.hojas.forEach(function (x) { if (x.url) URL.revokeObjectURL(x.url); });
    F = { turno: '', fecha: '', hojas: [] };
    $('rep-cant').value = ''; $('rep-nota').value = ''; msg('');
    ponerTurno(porOmision()); pintarHojas();
    $('rep-enviar').disabled = false;
  }
  $('rep-cancelar').addEventListener('click', function () {
    if ((F.hojas.length || $('rep-cant').value || $('rep-nota').value.trim()) && !confirm('¿Descartar lo que llevas del reporte?')) return;
    limpiarForm(); cerrar();
  });

  $('f-rep').addEventListener('submit', function (ev) {
    ev.preventDefault(); msg('');
    if (!F.turno || !F.fecha) return msg('Elige el turno: día o noche, y el día en que empezó.');
    var t = { fecha: F.fecha, turno: F.turno }, hoy = fechaDe(new Date());
    if (inicio(t) > new Date()) return msg('Ese turno todavía no empieza: elige el turno que acabas de terminar.');
    if (t.fecha < sumar(hoy, -DIAS_ATRAS)) return msg('Sólo se reportan los turnos de los últimos ' + DIAS_ATRAS + ' días.');
    var c = $('rep-cant').value.trim();
    if (!/^\d{1,4}$/.test(c) || +c > MAX_CANTIDAD) { $('rep-cant').focus(); return msg('Escribe cuántas tomas de tensión arterial (TA) hiciste en el turno: un número de 0 a ' + MAX_CANTIDAD + '.'); }
    if (F.hojas.some(function (x) { return x.prep; })) return msg('Espera un momento: todavía se están preparando las fotos.');
    if (+c > 0 && !F.hojas.length) return msg('Adjunta la evidencia: la foto de las hojas del turno (o su PDF).');
    var y = yaMandado(t);
    if (y && !confirm('Ya mandaste un reporte del ' + textoTurno(t.fecha, t.turno) + ' (' + y.cantidad + ' TA). ¿Mandar otro? Si te equivocaste en el anterior, mejor quítalo («Quitar») y manda éste.')) return;
    if (vistaPrevia()) { toast('Vista previa: aquí sólo se ve; el reporte no se guarda.'); return; }
    var s = sesion();
    if (!s || !s.usuario) return msg('Tu sesión se cerró: vuelve a iniciar sesión.');
    if (AQUI && AQUI.usuario && AQUI.usuario !== s.usuario) s = AQUI;
    var it = { uid: nuevoUid(), fecha: t.fecha, turno: t.turno, cantidad: +c, nota: $('rep-nota').value.replace(/\s+/g, ' ').trim().slice(0, 500),
               creado: horaTxt(new Date()), usuario: s.usuario, nombre: s.nombre || s.usuario,
               llave: s.llave_envio || '',                       // sube a nombre de quien lo llenó aunque cierre su sesión (cuidado 11)
               hojas: F.hojas.map(function (x, i) { return { n: i + 1, blob: x.blob, tipo: x.tipo, nombre: x.nombre, bytes: x.bytes }; }),
               subidas: [], datosOk: false, estado: 'pend', t: Date.now() };
    $('rep-enviar').disabled = true;
    ponerLocal(it).then(function () {
      limpiarForm();
      verForm(false);                                  // mandado: la tarjeta enseña su avance («+ Hacer otro reporte» abre el formulario)
      $('rep-lista').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      toast('✔ Reporte guardado: ' + textoTurno(it.fecha, it.turno) + ' · ' + it.cantidad + ' TA. ' + (enLinea() ? 'Se está enviando.' : 'Se manda solo al volver la señal.'));
      return pintar().then(enviar);
    }, function (e) { $('rep-enviar').disabled = false; msg('No se pudo guardar en este equipo: ' + ((e && e.message) || 'sin espacio') + '.'); });
  });

  /* ── Mandarlo: los datos y después cada hoja; lo que no se pudo, se reintenta (al volver la señal, cada 30 s, al abrir) ── */
  var ENVIANDO = false, AVANCE = {}, NPEND = 0, SIN_SESION = false;
  function pedir(h, cuerpo, json) {
    var ctrl = window.AbortController ? new AbortController() : null;
    var t = setTimeout(function () { try { if (ctrl) ctrl.abort(); } catch (e) {} }, ESPERA_MS);
    var o = { method: 'POST', headers: Object.assign(json ? { 'Content-Type': 'application/json' } : {}, h), body: cuerpo };
    if (ctrl) o.signal = ctrl.signal;
    return fetch(API, o).then(function (r) {
      clearTimeout(t);
      // El servidor web la rechazó por grande antes de llegar a la plataforma: no se reintenta (no va a caber)
      if (r.status === 413) return { status: 'error', _http: 413, message: 'Esa hoja pesa demasiado para el servidor: mándala como foto o en un PDF más chico.' };
      return r.text().then(function (tx) {
        var j; try { j = JSON.parse(tx); } catch (e) { throw new Error('respuesta'); }   // no es del enrutador (se cortó, un proxy): después
        j._http = r.status; return j;
      });
    }, function (e) { clearTimeout(t); throw e; });
  }
  function rechazado(it, r, pre) {
    if (r.codigo === 'VISTA_PREVIA') throw new Error('vista previa');
    if (r.codigo === 'SIN_SESION') { SIN_SESION = true; throw new Error('sin sesión'); }      // sin llave y la sesión venció: al volver a entrar
    if ((r._http || 0) >= 500 || r._http === 429) throw new Error('servidor');                 // se reintenta después
    it.estado = 'error'; it.error = pre + (r.message || 'No se aceptó.');
    return ponerLocal(it);
  }
  function nombreHoja(it, x) {
    var base = String(x.nombre || '').replace(/\.[A-Za-z0-9]+$/, '') || ('hoja ' + x.n);
    return base + (x.tipo === PDF ? '.pdf' : '.jpg');
  }
  function mandar(it) {
    var s = sesion(), mia = !!(s && s.token && s.usuario === it.usuario);
    if (!it.llave && !mia) return Promise.resolve();               // de otra cuenta y sin llave: espera a que entre esa cuenta
    var h = mia ? { Authorization: 'Bearer ' + s.token } : {};
    var paso = Promise.resolve();
    if (!it.datosOk) {
      AVANCE[it.uid] = 'Enviando el reporte…'; pintar();
      var datos = { uid: it.uid, fecha: it.fecha, turno: it.turno, cantidad: String(it.cantidad), nota: it.nota || '', archivos: it.hojas.length, creado: it.creado };
      if (it.llave) datos.llave_envio = it.llave;
      paso = pedir(h, JSON.stringify({ action: 'MED_REPORTE_ENVIAR', payload: datos }), true).then(function (r) {
        if (r.status !== 'success') return rechazado(it, r, '');
        var faltan = r.faltan || [];
        it.datosOk = true;
        it.subidas = it.hojas.map(function (x) { return x.n; }).filter(function (n) { return faltan.indexOf(n) < 0; });
        return ponerLocal(it);
      });
    }
    return paso.then(function () {
      if (it.estado !== 'pend') return;
      var faltan = it.hojas.filter(function (x) { return it.subidas.indexOf(x.n) < 0; }), j = 0;
      function sigHoja() {
        if (j >= faltan.length) return terminado(it);
        var x = faltan[j++];
        AVANCE[it.uid] = 'Enviando hoja ' + x.n + ' de ' + it.hojas.length + '…'; pintar();
        var fd = new FormData();
        fd.append('action', 'MED_REPORTE_ARCHIVO'); fd.append('uid', it.uid); fd.append('n', String(x.n));
        if (it.llave) fd.append('llave_envio', it.llave);
        fd.append('archivo', x.blob, nombreHoja(it, x));
        return pedir(h, fd, false).then(function (r) {
          if (r.status !== 'success') return rechazado(it, r, 'Hoja ' + x.n + ': ');
          if (it.subidas.indexOf(x.n) < 0) it.subidas.push(x.n);
          return ponerLocal(it).then(sigHoja);
        });
      }
      return sigHoja();
    });
  }
  function terminado(it) {
    it.estado = 'ok';
    delete AVANCE[it.uid];
    return quitarLocal(it.uid).then(function () {
      toast('✔ Reporte recibido: ' + textoTurno(it.fecha, it.turno) + ' · ' + it.cantidad + ' TA' + (it.hojas.length ? ' · ' + it.hojas.length + (it.hojas.length === 1 ? ' hoja' : ' hojas') : '') + '.');
      return cargarMios();
    });
  }
  function enviar() {
    if (ENVIANDO || !enLinea() || vistaPrevia()) return Promise.resolve();
    ENVIANDO = true; SIN_SESION = false;
    return todos().then(function (l) {
      var pend = l.filter(function (x) { return x.estado === 'pend'; }).sort(function (a, b) { return a.t - b.t; }), i = 0;
      function sig() { if (i >= pend.length) return; return mandar(pend[i++]).then(sig); }
      return sig();
    }).catch(function () {}).then(function () { ENVIANDO = false; AVANCE = {}; return pintar(); });
  }

  /* ── «Reportes que mandaste» ── */
  var URLS = {};                                   // las fotos de lo que espera en el equipo (sus miniaturas)
  function urlDe(it, x) { var k = it.uid + ':' + x.n; if (!URLS[k]) URLS[k] = URL.createObjectURL(x.blob); return URLS[k]; }
  function soltarUrls(vivos) { Object.keys(URLS).forEach(function (k) { if (!vivos[k]) { URL.revokeObjectURL(URLS[k]); delete URLS[k]; } }); }
  function txtHojas(n) { return n ? n + (n === 1 ? ' hoja' : ' hojas') : 'sin evidencia'; }
  function htmlLocal(it, yo, vivos) {
    var mini = it.hojas.slice(0, 8).map(function (x) {
      vivos[it.uid + ':' + x.n] = 1;
      var ok = it.subidas.indexOf(x.n) >= 0 ? ' class="subida"' : '';
      return x.tipo === PDF ? '<span' + ok + '>PDF</span>' : '<span' + ok + '><img src="' + urlDe(it, x) + '" alt="Hoja ' + x.n + '"></span>';
    }).join('') + (it.hojas.length > 8 ? '<span>+' + (it.hojas.length - 8) + '</span>' : '');
    var est;
    if (it.estado === 'error') {
      est = '<div class="rep-est mal">✖ No se aceptó: ' + esc(it.error || '') + '</div><div class="rep-acc">' +
        '<button class="btn chico" type="button" data-reintentar="' + esc(it.uid) + '">Reintentar</button>' +
        '<button class="btn sec chico" type="button" data-corregir="' + esc(it.uid) + '">Corregir</button>' +
        '<button class="btn peligro chico" type="button" data-descartar="' + esc(it.uid) + '">Descartar</button></div>';
    } else {
      var av = AVANCE[it.uid];
      est = '<div class="rep-est esp">⏳ ' + esc(av || (!enLinea() ? 'Por enviar: sin internet, se manda solo al volver la señal'
        : SIN_SESION ? 'Por enviar: tu sesión se cerró, vuelve a iniciar sesión' : 'Por enviar')) +
        (it.hojas.length && it.subidas.length ? ' · llegaron ' + it.subidas.length + ' de ' + it.hojas.length + ' hojas' : '') + '</div>';
    }
    return '<div class="rep-item" data-local="' + esc(it.uid) + '"><div class="rep-t">' + icono(it.turno) + ' ' + esc(textoTurno(it.fecha, it.turno)) +
      (it.usuario !== yo ? ' <span class="etq gris">' + esc(it.nombre || it.usuario) + '</span>' : '') + '</div>' +
      '<div class="rep-n"><b>' + it.cantidad + ' TA</b> · ' + txtHojas(it.hojas.length) + '</div>' +
      (it.nota ? '<div class="rep-nota">«' + esc(it.nota) + '»</div>' : '') +
      (mini ? '<div class="rep-mini">' + mini + '</div>' : '') + est + '</div>';
  }
  function htmlServidor(x) {
    var falta = x.esperados - x.recibidos;
    var mini = (x.archivos || []).map(function (a) {
      return '<a href="' + esc(descarga(a, false)) + '" target="_blank" rel="noopener" aria-label="Ver la hoja ' + a.n + '">' +
        (a.mini ? '<img src="' + esc(descarga(a, true)) + '" alt="Hoja ' + a.n + '" loading="lazy">' : 'PDF') + '</a>';
    }).join('');
    return '<div class="rep-item" data-rep="' + esc(x.uid) + '"><div class="rep-t">' + icono(x.turno) + ' ' + esc(x.turno_texto) + '</div>' +
      '<div class="rep-n"><b>' + x.cantidad + ' TA</b> · ' + txtHojas(x.esperados) + '</div>' +
      (x.nota ? '<div class="rep-nota">«' + esc(x.nota) + '»</div>' : '') +
      (mini ? '<div class="rep-mini">' + mini + '</div>' : '') +
      '<div class="rep-est ' + (falta > 0 ? 'esp' : 'ok') + '">' + (falta > 0 ? '⚠ Faltan ' + falta + ' de ' + x.esperados + ' hojas: se mandan desde el equipo donde se hizo'
        : '✔ Recibido el ' + esc(cuando(x.recibido))) + '</div>' +
      (x.puede_quitar ? '<div class="rep-acc"><button class="btn peligro chico" type="button" data-quitar-rep="' + esc(x.uid) + '">Quitar</button></div>' : '') + '</div>';
  }
  function pintarBoton() {
    var sub = $('b-rep-sub'), err = LOCALES.filter(function (x) { return x.estado === 'error'; }).length;
    var pend = LOCALES.filter(function (x) { return x.estado === 'pend'; });
    var av = pend.map(function (x) { return AVANCE[x.uid]; }).filter(Boolean)[0];
    if (err) { sub.textContent = '✖ ' + (err === 1 ? 'Un reporte no se aceptó' : err + ' reportes no se aceptaron') + ': ábrelo para ver por qué.'; sub.className = 'mal'; }
    else if (pend.length) {
      sub.textContent = '⏳ ' + (av ? 'Enviando tu reporte: ' + av.charAt(0).toLowerCase() + av.slice(1)
        : (pend.length === 1 ? 'Un reporte por enviar' : pend.length + ' reportes por enviar') + (enLinea() ? '' : ': se manda solo al volver la señal'));
      sub.className = 'esp';
    } else if (MIOS[0]) { sub.textContent = '✔ El último: ' + MIOS[0].turno_texto + ' · ' + MIOS[0].cantidad + ' TA'; sub.className = 'ok'; }
    else { sub.textContent = 'Al terminar tu turno: cuántas TA tomaste y la foto de tus hojas.'; sub.className = ''; }
  }
  function pintar() {
    return todos().then(function (loc) {
      LOCALES = loc.sort(function (a, b) { return b.t - a.t; });
      NPEND = LOCALES.length;
      var s = sesion() || {}, vivos = {}, uids = {};
      LOCALES.forEach(function (x) { uids[x.uid] = 1; });
      var srv = MIOS.filter(function (x) { return !uids[x.uid]; });
      var ver = VER_TODOS ? srv : srv.slice(0, VER);
      var h = LOCALES.map(function (x) { return htmlLocal(x, s.usuario, vivos); }).join('') + ver.map(htmlServidor).join('');
      soltarUrls(vivos);
      $('rep-lista').innerHTML = h || '<p class="vacio">Todavía no has mandado ningún reporte.</p>';
      $('rep-mas').hidden = VER_TODOS || srv.length <= VER;
      $('rep-mas').textContent = 'Ver todos (' + srv.length + ')';
      pintarBoton(); pintarTurno();
    });
  }
  $('rep-mas').addEventListener('click', function () { VER_TODOS = true; pintar(); });

  function quitarServidor(uid) {
    var s = sesion();
    if (!s || !s.token) return Promise.reject(new Error('Tu sesión se cerró: vuelve a iniciar sesión.'));
    return pedir({ Authorization: 'Bearer ' + s.token }, JSON.stringify({ action: 'MED_REPORTE_QUITAR', payload: { uid: uid } }), true).then(function (r) {
      if (r.status !== 'success') throw new Error(r.message || 'No se pudo quitar.');
      return r;
    });
  }
  function local(uid) { return LOCALES.filter(function (x) { return x.uid === uid; })[0] || null; }
  $('rep-lista').addEventListener('click', function (ev) {
    var b = ev.target.closest('button'); if (!b) return;
    var s = sesion() || {}, it;
    if (b.dataset.quitarRep) {
      var x = MIOS.filter(function (y) { return y.uid === b.dataset.quitarRep; })[0]; if (!x) return;
      if (vistaPrevia()) { toast('Vista previa: aquí sólo se ve.'); return; }
      if (!confirm('¿Quitar el reporte del ' + x.turno_texto + ' (' + x.cantidad + ' TA)? Se borran sus hojas. Después lo puedes volver a mandar.')) return;
      if (!enLinea()) { toast('Para quitarlo se necesita internet.', true); return; }
      b.disabled = true;
      quitarServidor(x.uid).then(function (r) { toast(r.message); return cargarMios(); }, function (e) { b.disabled = false; toast(e.message, true); });
    } else if (b.dataset.reintentar && (it = local(b.dataset.reintentar))) {
      it.estado = 'pend'; delete it.error;
      if (s.usuario === it.usuario && s.llave_envio) it.llave = s.llave_envio;          // la llave de ahora (la anterior pudo vencer)
      ponerLocal(it).then(pintar).then(enviar);
    } else if (b.dataset.corregir && (it = local(b.dataset.corregir))) {
      // Al formulario con lo que tenía (el turno, la cantidad, la nota y sus hojas); si el servidor ya tenía los datos, se quitan
      (it.datosOk ? quitarServidor(it.uid) : Promise.resolve()).then(function () {
        limpiarForm();
        ponerTurno({ fecha: it.fecha, turno: it.turno }); F.tocado = true;
        $('rep-cant').value = String(it.cantidad); $('rep-nota').value = it.nota || '';
        F.hojas = it.hojas.map(function (x) { return { id: ++SEQ, blob: x.blob, tipo: x.tipo, nombre: x.nombre, bytes: x.bytes, url: x.tipo === PDF ? '' : URL.createObjectURL(x.blob) }; });
        pintarHojas();
        return quitarLocal(it.uid);
      }).then(function () { abrir(); toast('Corrige lo que haga falta y vuelve a enviarlo.'); return pintar(); },
              function (e) { toast(e.message || 'No se pudo.', true); });
    } else if (b.dataset.descartar && (it = local(b.dataset.descartar))) {
      if (!confirm('¿Descartar este reporte? Se borra de este equipo con sus fotos.')) return;
      var antes = it.datosOk ? quitarServidor(it.uid).then(function () { return ''; }, function (e) { return e.message || ''; }) : Promise.resolve('');
      antes.then(function (problema) {
        return quitarLocal(it.uid).then(function () {
          toast(problema ? 'Se descartó de este equipo, pero el reporte incompleto se queda en el servidor (' + problema + '): pídele a Administración AVBA que lo quite.'
                         : 'Reporte descartado.', !!problema);
          return pintar();
        });
      });
    }
  });

  window.addEventListener('online', function () { enviar().then(cargarMios); });
  window.addEventListener('offline', function () { pintar(); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden) enviar(); });
  setInterval(function () { if (NPEND && !ENVIANDO) enviar(); }, 30000);
  setInterval(function () { if (!document.hidden && !$('c-rep').hidden) cargarMios(); }, 120000);

  window.CA_REP_MED = { pendientes: function () { return NPEND; }, enviar: enviar };
  ponerTurno(porOmision()); pintarHojas();
  bd().catch(function () {});
  pintar().then(function () { return cargarMios(); }).then(enviar);
})();
