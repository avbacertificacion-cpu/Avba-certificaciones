/* ══════════════════════════════════════════════════════════════
   EL CONTROL DOCUMENTAL: lo que comparten el portal del proveedor (proveedor.html) y la revisión documental de AVBA
   (documental.html, la ficha de cada empresa). Cuidado 51; api/Documental.php.

   CA_DOC.iniciar({api, postForm, token, toast, recargar, empresaId, revisa, marca, previa}) →
     { pintar(el, datos)   los documentos de la empresa y su personal (lo que responden DOC_MIO y DOC_EMPRESA),
       subir(req, persona) la ventana para subir un documento (fotos o PDF, en partes: DOC_SUBIR y después cada hoja, DOC_ARCHIVO),
       ver(doc, titulo)    el visor de sus hojas,
       qr(persona)         su QR de ingreso, para descargarlo como imagen o compartirlo (DOC_QR; basta con su nombre y su puesto),
       chip(estado), hojaUrl(id, mini) }
   · El análisis automático (DOC_ANALIZAR, con ia_activa): al terminar de subir un documento se pide, y lo que encontró se ve en su
     tarjeta (.dia); lo que se regresó solo trae «Pedir que lo revise AVBA» (DOC_PEDIR_REVISION).
   · Un QR es de UNA persona para siempre: si al editar se escribe el nombre de alguien más, la ventana lo dice (#dper-otra) y el servidor
     apaga el QR de antes y le da uno nuevo a la otra (api/Documental.php, «Las personas»).
   · documento_oficial (lo responde el servidor; TMZ, cuidado 53): se entra con la INE, la licencia o el pasaporte y el QR es de respaldo: al
     registrar a alguien se dice con qué entra (verListo), sin sacarle un QR.
   · api(accion, payload, metodo) → Promise de la respuesta (JSON); postForm(FormData) → Promise (multipart).
   · recargar() vuelve a pedir los datos y llama pintar (después de subir, guardar o quitar).
   · revisa: la revisión documental, Administración o el administrador de la planta (corrige el nombre y la CURP aunque ya tenga
     documentos aprobados).
   · marca: el administrador de la planta y Administración AVBA: marcan que un documento «sí cumple» aunque no haya archivo (DOC_CUMPLE):
     uno, todo lo de una persona, lo de la empresa, lo de su personal o todo; y quitan la marca (DOC_CUMPLE_QUITAR).
   ══════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  var ESTADO = {
    falta:      ['gris', 'Falta'],
    cargando:   ['ambar', 'Se está subiendo'],
    revision:   ['azul', 'En revisión'],
    observado:  ['rojo', 'Observado'],
    rechazado:  ['rojo', 'Rechazado'],
    vigente:    ['verde', 'Vigente'],
    por_vencer: ['ambar', 'Por vencer'],
    vencido:    ['rojo', 'Vencido']
  };
  // El dibujo de cada estado (cuidado 62), con el color de su tarjeta: que se entienda también sin colores
  var DIBUJO = {
    falta:      '<path d="M14 2.5H7a2 2 0 00-2 2v15a2 2 0 002 2h10a2 2 0 002-2V7.5z"/><path d="M14 2.5v5h5M12 17.5v-6.5M9.2 13.6L12 10.8l2.8 2.8"/>',
    cargando:   '<path d="M7 18.5a4.2 4.2 0 01-.6-8.3 5.8 5.8 0 0111.3 1.1A3.7 3.7 0 0117.5 18.5"/><path d="M12 20v-7.5M9.2 15.2L12 12.4l2.8 2.8"/>',
    revision:   '<circle cx="12" cy="12" r="9"/><path d="M12 7v5.3l3.4 2"/>',
    observado:  '<path d="M10.4 4.2L2.7 17.5A1.9 1.9 0 004.3 20.3h15.4a1.9 1.9 0 001.6-2.8L13.6 4.2a1.9 1.9 0 00-3.2 0z"/><path d="M12 9.5v4M12 16.8v.1"/>',
    rechazado:  '<circle cx="12" cy="12" r="9"/><path d="M8.8 8.8l6.4 6.4M15.2 8.8l-6.4 6.4"/>',
    vigente:    '<path d="M12 2.8l7.5 2.8v5.7c0 4.7-3.1 8.2-7.5 9.9-4.4-1.7-7.5-5.2-7.5-9.9V5.6z"/><path d="M8.6 11.9l2.5 2.5 4.5-4.7"/>',
    por_vencer: '<path d="M6.5 2.8h11M6.5 21.2h11M7.5 2.8v3.7c0 2.5 4.5 4 4.5 5.5s-4.5 3-4.5 5.5v3.7M16.5 2.8v3.7c0 2.5-4.5 4-4.5 5.5s4.5 3 4.5 5.5v3.7"/>',
    vencido:    '<rect x="3.5" y="4.8" width="17" height="16" rx="2"/><path d="M3.5 9.8h17M8 2.8v4M16 2.8v4M9.7 13l4.6 4.6M14.3 13l-4.6 4.6"/>'
  };
  function dibujo(estado) {
    return '<svg class="dreq-ic" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (DIBUJO[estado] || DIBUJO.falta) + '</svg> ';
  }
  /** Las iniciales de una persona (nombre y primer apellido: «Ramiro Esteban Villarreal Duarte» → RV) */
  function iniciales(n) {
    var p = String(n || '').toUpperCase().split(/\s+/).filter(function (x) { return x && !/^(DE|DEL|LA|LAS|LOS|Y)$/.test(x); });
    return ((p[0] || '?').charAt(0) + (p.length > 1 ? p[p.length > 2 ? p.length - 2 : 1].charAt(0) : ''));
  }
  /** Pide que se lea un documento (DOC_ANALIZAR) y espera a que termine. Un SUA de cientos de nombres puede tardar más de los 60 segundos en que el
      hosting corta la respuesta: el servidor lo sigue leyendo y aquí se pregunta cada 5 segundos si ya está ('sigue'), hasta 6 minutos */
  function leerDocumento(api, p) {
    var t0 = Date.now(), quien = { sigue: 1 }, fallas = 0;
    if (p.id) quien.id = p.id; else quien.uid = p.uid;
    function falta(r) { return (r.en_proceso || r.http >= 500) && Date.now() - t0 < 360000; }
    function pregunta() {
      return new Promise(function (ok) { setTimeout(ok, 5000); }).then(function () { return api('DOC_ANALIZAR', quien); })
        .then(function (r) { fallas = 0; return falta(r) ? pregunta() : r; }, function (e) { if (++fallas > 4) throw e; return pregunta(); });
    }
    return api('DOC_ANALIZAR', p).then(function (r) { return falta(r) ? pregunta() : r; }, pregunta);
  }
  var LADO = 2000, CALIDAD = 0.85;
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function dmy(f) { f = String(f || ''); return f ? f.slice(8, 10) + '/' + f.slice(5, 7) + '/' + f.slice(0, 4) : ''; }
  function cuando(t) { t = String(t || ''); return t ? t.slice(8, 10) + '/' + t.slice(5, 7) + '/' + t.slice(0, 4) + ' ' + t.slice(11, 16) : ''; }
  function mb(b) { return (b / 1048576).toFixed(1).replace(/\.0$/, '') + ' MB'; }
  function hojasTxt(n) { return n + (n === 1 ? ' hoja' : ' hojas'); }
  function uid() {
    var a = new Uint8Array(12);
    try { crypto.getRandomValues(a); } catch (e) { for (var i = 0; i < 12; i++) a[i] = Math.floor(Math.random() * 256); }
    return 'd' + Array.prototype.map.call(a, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
  }
  function masDias(f, n) { var p = String(f).split('-'); var d = new Date(+p[0], +p[1] - 1, +p[2], 12); d.setDate(d.getDate() + n);
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function esPdf(f) { return /pdf/i.test(f.type || '') || /\.pdf$/i.test(f.name || ''); }
  function esFoto(f) { return /^image\//i.test(f.type || '') || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name || ''); }
  function aJpeg(img, lado, calidad) {
    return new Promise(function (ok, mal) {
      var w = img.naturalWidth, h = img.naturalHeight, k = Math.min(1, lado / Math.max(w, h));
      var c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
      var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      c.toBlob(function (b) { if (b) ok(b); else mal(new Error('foto')); }, 'image/jpeg', calidad);
    });
  }
  /** Una foto se achica en el equipo (un documento se lee bien a 2000 px y pesa menos de 1 MB) */
  function achicar(f) {
    return new Promise(function (ok, mal) {
      var url = URL.createObjectURL(f), img = new Image();
      img.onload = function () { aJpeg(img, LADO, CALIDAD).then(function (b) { URL.revokeObjectURL(url); ok(b); }, function (e) { URL.revokeObjectURL(url); mal(e); }); };
      img.onerror = function () { URL.revokeObjectURL(url); mal(new Error('foto')); };
      img.src = url;
    });
  }

  function iniciar(o) {
    var $ = function (id) { return document.getElementById(id); };
    var DATOS = null, EL = null, PESTANA = 'docs', ABIERTAS = {}, FILTRO = '', REQS = {}, MAXB = 15 * 1048576, MAXH = 10, HOY = '';
    // Donde se entra con la INE, la licencia o el pasaporte (TMZ, cuidado 53): el QR queda de respaldo (lo dice el servidor: documento_oficial)
    var OFICIAL = false, FOTOS = false, ENTRA_CON = 'Con su INE por atrás, su licencia o su pasaporte ya entra en la caseta';
    function api(a, p, m) { return o.api(a, p, m); }
    function toast(t, err) { if (o.toast) o.toast(t, err); }
    function hojaUrl(id, mini) { return 'descargar.php?tipo=doc_hoja&id=' + id + (mini ? '&m=1' : '') + '&token=' + encodeURIComponent(o.token()); }
    /** El estado de un requisito: el de una marca sin archivo lo dice */
    function chipReq(r) { return r.sin_archivo ? '<span class="dchip ' + (r.estado === 'por_vencer' ? 'ambar' : 'verde') + '" data-estado="' + esc(r.estado) + '" data-marca>✔ Cumple, sin archivo</span>' : chip(r.estado); }
    var MARCA = !!o.marca && !o.previa;
    /* ── Lo que encontró el análisis automático en un documento que espera revisión o que se regresó solo ── */
    var ANALIZANDO = {};
    var MEDQ = 'el servicio médico de Quantum';      // (cuidado 67) valida los documentos médicos, y sólo él los abre
    function htmlIa(d, medico) {
      if (!d || !d.hojas.length) return '';
      if (ANALIZANDO[d.uid]) return '<div class="dia va" data-ia="va">🤖 Leyendo el documento… (unos segundos; si trae cientos de nombres, hasta un minuto)</div>';
      var ia = d.ia;
      if (!ia || (d.estado !== 'P' && !(d.estado === 'O' && ia.auto === 'O'))) return '';
      if (ia.estado !== 'ok') return o.revisa ? '<div class="dia va" data-ia="error">🤖 No se pudo analizar: ' + esc(ia.error) + '</div>' : '';
      // quién no aparece va con sus nombres en su propio cuadro (htmlPersonal), abajo de éste
      var l = ia.hallazgos.filter(function (h) { return h[0] !== 'bien' && !(d.personal && d.personal.lista && /^No aparecen? /.test(h[1])); }), n = ia.pedido ? 'Va a revisarlo una persona de AVBA.' : '';
      return '<div class="dia ' + ia.veredicto + '" data-ia="' + ia.veredicto + '"><b>🤖 Lectura automática: ' + esc(ia.texto.toLowerCase()) + '</b>' +
        (l.length ? '<ul>' + l.map(function (h) { return '<li>' + (h[0] === 'mal' ? '✖ ' : '⚠ ') + esc(h[1]) + '</li>'; }).join('') + '</ul>' : '') +
        (n ? '<span>' + n + '</span>' : d.estado === 'P' ? '<span>' + (ia.veredicto === 'mal' ? 'Si tiene razón, sube el correcto; si no, déjalo así: lo revisa ' + (medico ? MEDQ : 'AVBA') + '.' : 'Falta que lo ' + (medico ? 'valide ' + MEDQ : 'apruebe AVBA') + '.') + '</span>' : '') + '</div>';
    }
    /* ── El personal que debe venir en un documento de la empresa: el SUA, la carta responsiva (cuidado 64) ── */
    var ICO = { si: ['✔', 'si'], marca: ['✔', 'si'], duda: ['⚠', 'duda'], no: ['✖', 'no'], ver: ['?', 'duda'], '': ['○', ''] };
    /** Quién viene en el documento y quién no. Con 'marcar' (AVBA y la planta), «Sí está» y «No está» en quien no es seguro y «Quitar» en lo marcado */
    function htmlPersonal(d, marcar) {
      var c = d && d.personal; if (!c || !c.total) return '';
      var no = c.filas.filter(function (f) { return f.e === 'no'; }), ver = c.filas.filter(function (f) { return f.e !== 'si'; }), S = c.modo === 'S';
      if (c.leida && !c.lista) return S ? '<div class="dlista falta" data-lista="sin"><b>👥 No trae la lista del personal</b><span>' + (o.revisa ? 'No se encontraron nombres en el documento.' : 'Sube el documento donde vienen los nombres de tu personal.') + '</span></div>' : '';
      if (!c.leida && !S) return '';
      var fila = function (f) {
        var cubierta = !c.leida && d.estado === 'A' && f.e === '', i = cubierta ? ICO.si : ICO[f.e] || ICO[''];       // se aprobó comparándolo a mano
        if (cubierta) f = { id: f.id, nombre: f.nombre, e: '', tx: 'Quedó cubierta al aprobarlo' };
        return '<li class="' + i[1] + '" data-e="' + f.e + '"><span class="i" aria-hidden="true">' + i[0] + '</span><span class="n"><b>' + esc(f.nombre) + '</b>' + (f.tx ? '<small>' + esc(f.tx) + '</small>' : '') + '</span>' +
          (marcar && !o.previa && f.e !== 'si' ? '<span class="bs">' + (f.m ? boton(f, 0, 'Quitar') : (cubierta ? '' : boton(f, 1, 'Sí está')) + (f.e === 'no' ? '' : boton(f, -1, 'No está'))) + '</span>' : '') + '</li>';
      };
      var boton = function (f, v, t) { return '<button class="btn sec chico" type="button" data-lista-si="' + v + '" data-doc="' + d.id + '" data-per="' + f.id + '" data-nom="' + esc(f.nombre) + '">' + t + '</button>'; };
      // Sin lectura automática: se compara a mano. La empresa ve a quién AVBA marcó que no está y a quién le falta buscar
      if (!c.leida && !marcar) {
        var dice = c.filas.filter(function (f) { return f.e === 'no' || f.e === 'ver'; }), va = c.filas.filter(function (f) { return f.e === 'ver'; }).length;
        return dice.length ? '<div class="dlista falta" data-lista="mano"><b>👥 ' + (no.length ? (no.length === 1 ? 'Una persona no viene' : no.length + ' personas no vienen') + ' en este documento' : (va === 1 ? 'Falta buscar a una persona' : 'Falta buscar a ' + va + ' personas') + ' en este documento') + '</b><span>' +
          (no.length ? 'Quien no viene no puede entrar. Sube uno donde venga o, si acaba de entrar a trabajar, avísale a AVBA.'
                     : va === 1 ? 'La registraste después de que se aprobó: puede entrar en cuanto AVBA la encuentre en la hoja.' : 'Las registraste después de que se aprobó: pueden entrar en cuanto AVBA las encuentre en la hoja.') + '</span><ul>' + dice.map(fila).join('') + '</ul></div>' : '';
      }
      if (!c.leida) {
        var pend = d.estado !== 'A', nuevas = c.filas.filter(function (f) { return f.e === 'ver'; }).length;
        return '<div class="dlista' + (nuevas || no.length ? ' falta' : '') + '" data-lista="leer"><b>👥 ' + (nuevas ? (nuevas === 1 ? 'Falta buscar a una persona' : 'Falta buscar a ' + nuevas + ' personas') : 'Busca a su personal en el documento') + '</b><span>' +
          (pend ? 'Todavía no se lee solo. Compara estos nombres con la hoja y toca «No está» en quien no venga: a esa persona se le niega el paso y los demás quedan cubiertos al aprobarlo.'
                : nuevas ? 'Se registró después de aprobar este documento y no se leyó solo: búscala en la hoja. Mientras, no puede entrar.' : 'Se aprobó comparándolo a mano. Si alguien no viene, toca «No está»: ya no podrá entrar.') + '</span><ul>' + c.filas.map(fila).join('') + '</ul>' +
          (DATOS && DATOS.ia_activa && !o.previa ? '<button class="btn sec chico" type="button" data-lista-leer="' + d.id + '">Leer la lista ahora</button>' : '') + '</div>';
      }
      var todos = c.estan === c.total;
      return '<div class="dlista ' + (todos ? 'bien' : 'falta') + '" data-lista="' + (todos ? 'bien' : 'falta') + '"><b>👥 ' + (todos ? (c.total === 1 ? 'Aparece la persona registrada' : 'Aparecen las ' + c.total + ' personas registradas') : 'Aparecen ' + c.estan + ' de ' + c.total + ' personas') + '</b>' +
        (no.length && S ? '<span>' + (marcar ? 'Quien no aparece no puede entrar. Si la viste en la hoja, o acaba de entrar y trae su alta del IMSS, toca «Sí está».'
                                             : 'Quien no aparece no puede entrar. Sube uno donde venga o, si acaba de entrar a trabajar, avísale a AVBA.') + '</span>' : '') +
        (ver.length ? '<ul>' + ver.map(fila).join('') + '</ul>' : '') +
        (c.lista ? '<span data-lista-total>El documento trae ' + (c.lista === 1 ? '1 persona' : c.lista + ' personas') + '; aquí sólo se busca a quien ' + (marcar ? 'la empresa registró' : 'registraste') + ' para la planta.</span>' : '') + '</div>';
    }
    function marcarLista(b) {
      var v = +b.getAttribute('data-lista-si'), nom = b.getAttribute('data-nom');
      if (v > 0 && !confirm('¿Marcar que el documento sí cubre a ' + nom + '? Hazlo si la viste en la hoja o si trae su alta del IMSS. Queda anotado quién lo marcó.')) return Promise.resolve(false);
      b.disabled = true;
      return api('DOC_LISTA_MARCA', { id: +b.getAttribute('data-doc'), persona_id: +b.getAttribute('data-per'), si: v }).then(function (r) {
        toast(r.message || 'Listo.', r.status !== 'success'); if (r.status !== 'success') b.disabled = false; return r.status === 'success';
      }).catch(function (e) { b.disabled = false; toast(e.message || 'No se pudo conectar.', true); return false; });
    }
    /** Pide el análisis de lo que se acaba de subir (si la lectura automática está conectada) y enseña lo que encontró */
    function analizar(uidDoc, nombre, medico) {
      if (!DATOS || !DATOS.ia_activa || o.previa) return;
      ANALIZANDO[uidDoc] = true; pintar();
      function fin() { delete ANALIZANDO[uidDoc]; return o.recargar(); }
      leerDocumento(api, { uid: uidDoc }).then(function (r) {
        fin();
        if (r.status === 'success' && r.ia && r.ia.estado === 'ok') toast('🤖 «' + nombre + '»: ' + (r.decidio === 'A' ? 'aprobado.' : r.ia.veredicto === 'bien' ? 'todo cuadra. Falta que lo ' + (medico ? 'valide ' + MEDQ : 'apruebe AVBA') + '.' : r.ia.hallazgos[0][1]), r.ia.veredicto === 'mal');
      }).catch(fin);
    }
    function pedirRevision(id) {
      if (!confirm('¿Pedir que lo revise una persona de AVBA? Hazlo si el documento está bien y la lectura automática se equivocó.')) return;
      api('DOC_PEDIR_REVISION', { id: id }).then(function (r) { toast(r.message || 'Listo.', r.status !== 'success'); if (r.status === 'success') o.recargar(); })
        .catch(function (e) { toast(e.message || 'No se pudo conectar.', true); });
    }
    function chip(estado) { var e = ESTADO[estado] || ['gris', estado]; return '<span class="dchip ' + e[0] + '" data-estado="' + esc(estado) + '">' + esc(e[1]) + '</span>'; }

    /* ── Lo que se ve: los documentos de la empresa y su personal ── */
    function htmlReq(r, persona) {
      var clave = (persona ? persona.id : 0) + ':' + r.tipo_id;
      REQS[clave] = { req: r, persona: persona || null };
      var color = (ESTADO[r.estado] || ['gris'])[0];
      var acc = [];
      var nuevo = r.nuevo, actual = r.actual;
      var baja = persona && !persona.activo;
      if (!o.previa && !baja) {
        if (r.estado === 'falta' || r.estado === 'vencido') acc.push('<button class="btn chico" type="button" data-subir="' + clave + '">Subir</button>');
        else if (r.estado === 'observado' || r.estado === 'rechazado') acc.push('<button class="btn chico" type="button" data-subir="' + clave + '">Corregir: subir otro</button>');
        else if (r.estado === 'cargando') acc.push('<button class="btn chico" type="button" data-subir="' + clave + '">Volver a subir</button>');
        else if (r.estado === 'por_vencer' && (!nuevo || nuevo.estado === 'O' || nuevo.estado === 'R')) acc.push('<button class="btn chico" type="button" data-subir="' + clave + '">Renovar</button>');
        else if (r.estado === 'revision' && nuevo && nuevo.ia && nuevo.ia.veredicto === 'mal' && !nuevo.ia.pedido) acc.push('<button class="btn chico" type="button" data-subir="' + clave + '">Subir el correcto</button>');
        // El vigente sigue valiendo, pero el nuevo se regresó: que se pueda corregir (sin esto no había botón hasta que el vigente estuviera por vencer)
        else if (r.cumple && nuevo && (nuevo.estado === 'O' || nuevo.estado === 'R')) acc.push('<button class="btn chico" type="button" data-subir="' + clave + '">Corregir: subir otro</button>');
        else if (r.cumple && !nuevo) acc.push('<button class="btn sec chico" type="button" data-subir="' + clave + '">' + (r.sin_archivo ? 'Subir el archivo' : 'Subir uno nuevo') + '</button>');
        // Sí cumple, aunque no haya archivo (el administrador de la planta y Administración AVBA)
        if (MARCA && !r.cumple && !r.medico) acc.push('<button class="btn sec chico dsi" type="button" data-cumple="' + clave + '">✔ Sí cumple</button>');
        if (MARCA && r.sin_archivo) acc.push(r.medico ? '' : '<button class="btn sec chico" type="button" data-cumple="' + clave + '">Cambiar la marca</button>',
                                             '<button class="btn peligro chico" type="button" data-nocumple="' + clave + '">Quitar la marca</button>');
      }
      if (nuevo && nuevo.hojas.length) acc.push('<button class="btn sec chico" type="button" data-ver="' + nuevo.id + '" data-clave="' + clave + '">Ver ' + (r.cumple ? 'el nuevo' : 'lo que se subió') + '</button>');
      if (actual && actual.hojas.length) acc.push('<button class="btn sec chico" type="button" data-ver="' + actual.id + '" data-clave="' + clave + '">Ver' + (nuevo ? ' el aprobado' : '') + '</button>');
      if (!o.previa && nuevo && nuevo.estado === 'O' && nuevo.ia && nuevo.ia.auto === 'O') acc.push('<button class="btn sec chico" type="button" data-pedir="' + nuevo.id + '">Pedir que lo revise AVBA</button>');
      if (!o.previa && nuevo && (nuevo.estado === 'C' || nuevo.estado === 'P')) acc.push('<button class="btn peligro chico" type="button" data-quitar="' + esc(nuevo.uid) + '" data-clave="' + clave + '">Quitar</button>');
      var info = [];
      if (r.actividad) info.push('Se le pide por ser o hacer: ' + r.actividad);
      if (r.lista === 'S') info.push('Debe traer el nombre de cada persona');
      info.push(r.vigencia_texto);
      if (r.paginas > 1) info.push(hojasTxt(r.paginas));
      var hechos = '';
      var d = nuevo || actual;
      if (d && !d.sin_archivo) hechos = 'Subido el ' + cuando(d.subido) + (d.subio ? ' por ' + d.subio : '') + (d.revisado ? ' · revisado el ' + cuando(d.revisado) + (d.revisor ? ' por ' + d.revisor : '') : '');
      if (actual && actual.sin_archivo) hechos += (hechos ? ' · ' : '') + 'Lo marcó ' + (actual.revisor || '—') + ' el ' + cuando(actual.revisado) + (actual.nota ? ' («' + actual.nota + '»)' : '');
      var antes = '';
      if (r.antes && r.antes.length) {
        antes = '<details><summary>Historial (' + r.antes.length + ')</summary><ul>' + r.antes.map(function (a) {
          return '<li>' + esc(a.estado_texto) + (a.sin_archivo ? '' : ' · subido el ' + esc(cuando(a.subido))) + (a.sin_archivo ? ' · el ' + esc(cuando(a.revisado)) + (a.revisor ? ' por ' + esc(a.revisor) : '') : a.revisado ? ' · revisado el ' + esc(cuando(a.revisado)) + (a.revisor ? ' por ' + esc(a.revisor) : '') : '')
            + (a.motivo ? ' · «' + esc(a.motivo) + '»' : '') + (a.hojas.length ? ' <a href="#" data-ver="' + a.id + '" data-clave="' + clave + '">Ver</a>' : '') + '</li>';
        }).join('') + '</ul></details>';
      }
      return '<div class="dreq ' + color + '" data-req="' + clave + '" data-estado="' + esc(r.estado) + '">' +
        '<div class="dreq-cab"><b>' + dibujo(r.estado) + esc(r.nombre) + '</b>' + chipReq(r) + '</div>' +
        '<div class="dreq-tx' + (r.texto === (ESTADO[r.estado] || [])[1] ? ' igual' : '') + '">' + esc(r.texto) + '</div>' + htmlIa(nuevo, r.medico) + (r.medico ? '<div class="dreq-ayuda" data-medico>🩺 ' + (o.revisa ? (nuevo && nuevo.reservado || actual && actual.reservado ? 'Este documento sólo lo abre ' + MEDQ + '. Aquí ves cómo va.' : 'Lo valida ' + MEDQ + ', y sólo él lo abre.') : 'Lo valida ' + MEDQ + '. AVBA y la planta no lo abren.') + '</div>' : '') + htmlPersonal(nuevo && nuevo.personal ? nuevo : r.cumple ? actual : null, !!o.revisa) +
        (r.accion && r.ayuda ? '<div class="dreq-ayuda">' + esc(r.ayuda) + '</div>' : '') +
        '<div class="dreq-ayuda">' + esc(info.join(' · ')) + (hechos ? '<br>' + esc(hechos) : '') + '</div>' +
        '<div class="dreq-acc">' + acc.join('') + '</div>' + antes + '</div>';
    }
    function resumenPersona(p) {
      var s = p.resumen;
      // (fase 2) si puede entrar hoy, con la regla de la caseta (sus documentos y los de su empresa)
      if (p.activo && p.acceso && p.acceso.entra) return '<span class="dchip verde">✔ Puede entrar</span>';
      if (!s.total) return chip('falta').replace('Falta', 'Sin documentos que pedir');
      var fuera = p.activo && p.no_viene && p.no_viene.length ? '<span class="dchip rojo" data-no-viene>No viene en ' + esc(p.no_viene.join(' ni en ')) + '</span>' : p.activo && p.por_ver && p.por_ver.length ? '<span class="dchip ambar" data-por-ver>Falta buscarla en ' + esc(p.por_ver.join(' y en ')) + '</span>' : '';
      if (s.completo) return '<span class="dchip verde">Completo</span>' + (fuera ? ' ' + fuera : p.acceso && !p.acceso.entra ? ' <span class="dchip rojo" title="Faltan documentos de la empresa">Falta lo de la empresa</span>' : '');
      var t = fuera ? [fuera] : [];
      if (s.corregir) t.push('<span class="dchip rojo">' + s.corregir + ' por corregir</span>');
      if (s.faltan + s.vencidos) t.push('<span class="dchip gris">' + (s.faltan + s.vencidos) + (s.faltan + s.vencidos === 1 ? ' falta' : ' faltan') + '</span>');
      if (s.revision) t.push('<span class="dchip azul">' + s.revision + ' en revisión</span>');
      return t.join(' ');
    }
    /* (fase 2) Su carnet y si la caseta lo deja entrar hoy (la MISMA regla: sus documentos y los de su empresa) */
    function htmlAcceso(p) {
      if (!p.carnet || !p.activo) return '';
      var a = p.acceso || { entra: false, motivos: [], avisos: [] };
      var imp = '<button class="btn' + (OFICIAL ? ' sec' : '') + ' chico" type="button" data-qr="' + p.id + '">⬇ ' + (OFICIAL ? 'QR de respaldo' : 'Descargar su QR') + '</button><a class="btn sec chico" href="' + urlCarnets([p.carnet]) + '" data-carnet="' + esc(p.carnet) + '">🪪 Carnet para imprimir</a>';
      var debe = p.req.filter(function (r) { return !r.cumple && !r.medico; }).length;      // lo que se puede marcar «sí cumple» (los médicos no: cuidado 67)
      if (MARCA && debe > 0) imp += '<button class="btn sec chico dsi" type="button" data-cumple-persona="' + p.id + '">✔ Sí cumple con todo lo suyo (' + debe + ')</button>';
      imp = '<div class="fila">' + imp + '</div>';
      if (a.entra) return '<div class="dacceso si" data-acceso="si"><b>✔ Puede entrar a la planta</b><span>' + (OFICIAL ? ENTRA_CON + ' (número <b>' + esc(p.carnet) + '</b>).' : 'Su carnet <b>' + esc(p.carnet) + '</b> ya entra en la caseta.') +
        (a.avisos.length ? ' Vence pronto: ' + esc(a.avisos.join(' · ')) + '.' : '') + '</span>' + imp + '</div>';
      if (p.no_viene && p.no_viene.length || p.por_ver && p.por_ver.length) a = { motivos: a.motivos.slice().sort(function (x, y) { return /SU NOMBRE EN /i.test(y) - /SU NOMBRE EN /i.test(x); }) };  // lo que menos se espera, primero
      // Lo de la empresa que la contrató (cuidado 65), «REPSE (DE …)», se dice completo: no depende de ella
      var tope = a.motivos.some(function (x) { return / \(DE (?!LA EMPRESA\))/i.test(x); }) ? 9 : 4;
      var m = a.motivos.slice(0, tope).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + (a.motivos.length > tope ? '<li>y ' + (a.motivos.length - tope) + ' más</li>' : '');
      return '<div class="dacceso no" data-acceso="no"><b>⛔ Todavía no entra</b><span>' + (OFICIAL ? 'Va a entrar con su INE, su licencia o su pasaporte (número <b>' + esc(p.carnet) + '</b>), pero en la caseta le niegan la entrada hasta que ' : 'Ya tiene su QR <b>' + esc(p.carnet) + '</b> y lo puedes descargar, pero en la caseta le niegan la entrada hasta que ') + (MARCA ? 'se apruebe o se marque' : 'AVBA apruebe') + ' lo que falta:</span>' +
        '<ul>' + m + '</ul>' + imp + '</div>';
    }
    /** carnets.html con esos carnets (la hoja sale lista) */
    function urlCarnets(l) { return 'carnets.html?ids=' + encodeURIComponent(l.join(',')); }
    function htmlPersona(p) {
      var abierta = !!ABIERTAS[p.id];
      var s = p.resumen;
      var pct = s.total ? Math.round(100 * s.cumple / s.total) : 0;
      // Cómo va, para el color de su círculo: verde si ya entra (o ya tiene lo suyo), rojo si hay algo que corregir, azul si está en revisión
      var va = p.acceso && p.acceso.entra || s.completo ? 'verde' : s.corregir ? 'rojo' : s.revision ? 'azul' : s.cumple ? 'ambar' : 'gris';
      return '<article class="dper' + (abierta ? ' abierta' : '') + '" data-persona="' + p.id + '" data-va="' + va + '">' +
        '<button class="dper-cab" type="button" data-abrir="' + p.id + '" aria-expanded="' + abierta + '">' +
          '<span class="dper-ini" data-ini="' + esc(iniciales(p.nombre)) + '" style="--p:' + pct + '" aria-hidden="true"></span>' +
          '<span class="dper-n"><b>' + esc(p.nombre) + '</b><small>' + (p.carnet ? '<span class="dcarnet">' + esc(p.carnet) + '</span> · ' : '') + esc(p.puesto || 'Sin puesto') +
          ' · <span class="dper-av">' + s.cumple + ' de ' + s.total + ' documentos</span></small><span class="dbarra"><i style="width:' + pct + '%"></i></span></span>' +
          '<span class="dper-est">' + resumenPersona(p) + '</span><span class="flecha" aria-hidden="true">›</span></button>' +
        '<div class="dper-dentro"' + (abierta ? '' : ' hidden') + '>' +
          '<div class="dper-datos"><span>' + (p.curp ? 'CURP ' + esc(p.curp) : 'Sin CURP: agrégala con «Editar»') + '</span>' + (p.nss ? '<span>NSS ' + esc(p.nss) + '</span>' : '') +
            (p.actividades.length ? p.actividades.map(function (a) { return '<span class="etq azul">' + esc(a) + '</span>'; }).join(' ') : '') +
            (o.previa ? '' : '<span class="fila"><button class="btn sec chico" type="button" data-editar="' + p.id + '">Editar</button>' +
              (p.activo ? '<button class="btn peligro chico" type="button" data-baja="' + p.id + '">Dar de baja</button>'
                        : '<button class="btn sec chico" type="button" data-alta="' + p.id + '">Reactivar</button>' +
                          (o.eliminar && DATOS.fin ? '<button class="btn peligro chico" type="button" data-eliminar="' + p.id + '">Eliminar sus datos</button>' : '')) + '</span>') +
          '</div>' +
          (p.activo ? '' : '<p class="aviso info">Dada de baja el ' + esc(cuando(p.baja)) + (p.baja_por ? ' por ' + esc(p.baja_por) : '') + '. ' + (p.carnet ? 'Su QR ' + esc(p.carnet) + ' ya no sirve y no se le da a nadie más: si lo trae impreso, recójanlo. ' : '') + 'Sus documentos se quedan en el historial.</p>') +
          htmlAcceso(p) +
          '<div class="dreqs">' + (p.req.length ? p.req.map(function (r) { return htmlReq(r, p); }).join('') : '<p class="dvacio">No se le pide ningún documento.</p>') + '</div>' +
        '</div></article>';
    }
    /* «Sí cumple» de toda la empresa: lo que falta (de la empresa, de su personal o todo) y las marcas que ya tiene */
    function htmlMarcas(r) {
      if (!o.marca) return '';
      var pend = (r.pendientes_empresa || 0) + (r.pendientes_personal || 0), hay = r.sin_archivo || 0;
      if (!pend && !hay) return '';
      return '<div class="dmarcas" id="dmarcas"><div class="tx">' +
        (pend ? '<b>¿Ya cumple, pero no tienes el archivo?</b><span>Puedes marcar que cumple ' + (pend === 1 ? 'el documento que falta' : 'los ' + pend + ' documentos que faltan') + ' sin subirlos. En cada documento también está «✔ Sí cumple».</span>' : '') +
        (hay ? '<span>' + (hay === 1 ? '1 documento marcado' : hay + ' documentos marcados') + ' como que cumple' + (hay === 1 ? '' : 'n') + ', sin archivo.</span>' : '') + '</div>' +
        (MARCA ? '<div class="fila">' + (pend ? '<button class="btn chico" type="button" id="dmarcar-todo">✔ Marcar que cumple</button>' : '') +
          (hay ? '<button class="btn sec chico" type="button" id="dmarcas-quitar">Quitar las marcas</button>' : '') + '</div>' : '') + '</div>';
    }
    function pintar(el, d) {
      if (el) EL = el;
      if (d) DATOS = d;
      el = EL; d = DATOS;
      if (!el || !d) return;
      if (d.max_bytes) MAXB = d.max_bytes;
      if (d.max_hojas) MAXH = d.max_hojas;
      if (d.hoy) HOY = d.hoy;
      OFICIAL = d.documento_oficial === true; FOTOS = d.fotografias === true;
      REQS = {};
      var bajasAbiertas = !!el.querySelector('.dbajas[open]');          // al volver a pintar, «Dadas de baja» sigue como estaba
      // Con el teclado: el foco se queda en la pestaña o la persona que se acaba de abrir (al volver a pintar se perdía)
      var con = el.contains(document.activeElement) ? document.activeElement : null, foco = '';
      if (con) ['data-dtab', 'data-abrir'].forEach(function (a) { if (con.hasAttribute(a)) foco = '[' + a + '="' + con.getAttribute(a) + '"]'; });
      var r = d.resumen || {}, rd = r.documentos || { cumple: 0, total: 0 };
      var activas = d.personas.filter(function (p) { return p.activo; }), bajas = d.personas.filter(function (p) { return !p.activo; });
      var f = FILTRO.trim().toUpperCase();
      var vistas = !f ? activas : activas.filter(function (p) { return (p.nombre + ' ' + p.curp + ' ' + p.puesto + ' ' + (p.carnet || '')).toUpperCase().indexOf(f) >= 0; });
      var carnets = activas.map(function (p) { return p.carnet; }).filter(Boolean);
      el.innerHTML = htmlMarcas(r) +
        '<div class="dtabs" role="tablist">' +
          '<button type="button" role="tab" data-dtab="docs" aria-selected="' + (PESTANA === 'docs') + '">Documentos de la empresa <b>' + rd.cumple + '/' + rd.total + '</b></button>' +
          '<button type="button" role="tab" data-dtab="personal" aria-selected="' + (PESTANA === 'personal') + '">Personal <b>' + (r.completas || 0) + '/' + (r.personas || 0) + '</b></button>' +
        '</div>' +
        '<section class="dpanel" data-dpanel="docs"' + (PESTANA === 'docs' ? '' : ' hidden') + '>' +
          (d.req.length ? '<div class="dreqs">' + d.req.map(function (x) { return htmlReq(x, null); }).join('') + '</div>'
                        : '<p class="dvacio">No se pide ningún documento de la empresa.</p>') +
        '</section>' +
        '<section class="dpanel" data-dpanel="personal"' + (PESTANA === 'personal' ? '' : ' hidden') + '>' +
          '<div class="dper-barra">' + (activas.length > 6 ? '<input type="search" id="dper-q" placeholder="Buscar por nombre, carnet, CURP o puesto" value="' + esc(FILTRO) + '" aria-label="Buscar persona">' : '') +
            (o.previa ? '' : '<button class="btn" type="button" id="dper-nueva">+ Registrar persona</button>') +
            (carnets.length ? '<a class="btn sec" id="dper-carnets" href="' + urlCarnets(carnets) + '">🪪 Imprimir los carnets (' + carnets.length + ')</a>' : '') + '</div>' +
          (activas.length ? '<p class="dentran" id="dper-entran">' + (r.entran || 0) + ' de ' + activas.length + (activas.length === 1 ? ' persona puede' : ' personas pueden') + ' entrar hoy a la planta' +
            ((r.entran || 0) < activas.length ? (OFICIAL ? ': a las demás la caseta les niega la entrada hasta que ' : ': las demás ya tienen su QR, pero la caseta les niega la entrada hasta que ') + (MARCA ? 'se apruebe o se marque' : 'AVBA apruebe') + ' lo que les falta.' : '.') + '</p>' : '') +
          '<div class="dper-lista">' + (vistas.length ? vistas.map(htmlPersona).join('')
            : '<p class="dvacio' + (activas.length ? '' : ' dnadie') + '">' + (activas.length ? 'Nadie coincide con «' + esc(FILTRO) + '».' : 'Todavía no hay personal registrado: toca «+ Registrar persona» para cada persona que va a entrar a la planta. ' + (OFICIAL ? 'Basta su nombre, como viene en su INE, y su puesto.' : 'Con su nombre y su puesto ya puedes descargar su QR.')) + '</p>') + '</div>' +
          (bajas.length ? '<details class="dbajas"' + (bajasAbiertas ? ' open' : '') + '><summary>Dadas de baja (' + bajas.length + ')</summary>' + bajas.map(htmlPersona).join('') + '</details>' : '') +
        '</section>';
      var q = $('dper-q');
      if (q && document.activeElement !== q && q.dataset.foco) q.focus();
      if (foco && (foco = el.querySelector(foco))) foco.focus({ preventScroll: true });
    }
    function enEl(ev) {
      var t = ev.target;
      var tab = t.closest('[data-dtab]');
      if (tab) { PESTANA = tab.getAttribute('data-dtab'); pintar(); return; }
      var ab = t.closest('[data-abrir]');
      if (ab) { var id = ab.getAttribute('data-abrir'); ABIERTAS[id] = !ABIERTAS[id]; pintar(); return; }
      var s = t.closest('[data-subir]');
      if (s) { var x = REQS[s.getAttribute('data-subir')]; if (x) subir(x.req, x.persona); return; }
      var v = t.closest('[data-ver]');
      if (v) { ev.preventDefault(); verDe(+v.getAttribute('data-ver'), v.getAttribute('data-clave')); return; }
      var qu = t.closest('[data-quitar]');
      if (qu) { quitarDoc(qu.getAttribute('data-quitar'), qu.getAttribute('data-clave')); return; }
      var pd = t.closest('[data-pedir]');
      if (pd) { pedirRevision(+pd.getAttribute('data-pedir')); return; }
      var ls = t.closest('[data-lista-si]'), ll = t.closest('[data-lista-leer]');
      if (ls) { marcarLista(ls).then(function (ok) { if (ok) o.recargar(); }); return; }
      if (ll) {
        ll.disabled = true; ll.textContent = 'Leyendo… (puede tardar un minuto)';
        leerDocumento(api, { id: +ll.getAttribute('data-lista-leer'), otra: 1 }).then(function (r) { toast(r.message || (r.ia ? 'Se leyó.' : 'No se pudo leer.'), r.status !== 'success' || !r.ia || r.ia.estado !== 'ok'); return o.recargar(); })
          .catch(function (e) { toast(e.message || 'No se pudo conectar.', true); o.recargar(); });
        return;
      }
      var cu = t.closest('[data-cumple]'), nc = t.closest('[data-nocumple]'), cp = t.closest('[data-cumple-persona]');
      if (cu) { var y = REQS[cu.getAttribute('data-cumple')]; if (y) abrirCumple({ req: y.req, persona: y.persona }); return; }
      if (cp) { abrirCumple({ persona: personaPorId(+cp.getAttribute('data-cumple-persona')), todo: 'persona' }); return; }
      if (t.closest('#dmarcar-todo')) { abrirCumple({ todo: 'elegir' }); return; }
      if (nc) { var z = REQS[nc.getAttribute('data-nocumple')]; if (z) quitarMarca(z.req, z.persona); return; }
      if (t.closest('#dmarcas-quitar')) { quitarMarca(null, null); return; }
      var cq = t.closest('[data-qr]');
      if (cq) { verQr(personaPorId(+cq.getAttribute('data-qr'))); return; }
      if (t.closest('#dper-nueva')) { formPersona(null); return; }
      var ed = t.closest('[data-editar]');
      if (ed) { formPersona(personaPorId(+ed.getAttribute('data-editar'))); return; }
      var el = t.closest('[data-eliminar]'); if (el) { o.eliminar(personaPorId(+el.getAttribute('data-eliminar'))); return; }      // (cuidado 68)
      var bj = t.closest('[data-baja]'), al = t.closest('[data-alta]');
      if (bj || al) { bajaPersona(personaPorId(+(bj || al).getAttribute(bj ? 'data-baja' : 'data-alta')), !!al); return; }
    }
    function personaPorId(id) { return DATOS ? DATOS.personas.filter(function (p) { return p.id === id; })[0] : null; }
    function docsDe(clave) {
      var x = REQS[clave]; if (!x) return [];
      var r = x.req;
      return [r.nuevo, r.actual].concat(r.antes || []).filter(Boolean);
    }
    function verDe(id, clave) {
      var d = docsDe(clave).filter(function (x) { return x.id === id; })[0];
      var x = REQS[clave];
      if (d) ver(d, x.req.nombre + (x.persona ? ' · ' + x.persona.nombre : ''));
    }
    function quitarDoc(uidDoc, clave) {
      var x = REQS[clave];
      if (!confirm('¿Quitar «' + (x ? x.req.nombre : 'este documento') + '»' + (x && x.persona ? ' de ' + x.persona.nombre : '') + '? Todavía no se revisa: se borra y puedes subir otro.')) return;
      api('DOC_QUITAR', { uid: uidDoc }).then(function (r) {
        toast(r.message || 'Listo.', r.status !== 'success');
        if (r.status === 'success') o.recargar();
      }).catch(function (e) { toast(e.message || 'No se pudo conectar.', true); });
    }

    /* ── «Sí cumple», aunque no haya archivo (el administrador de la planta y Administración AVBA) ── */
    var C = null;
    function ventanaCumple() {
      if ($('dcum')) return;
      var w = document.createElement('div');
      w.className = 'dfondo'; w.id = 'dcum'; w.hidden = true;
      w.innerHTML = '<div class="dventana" role="dialog" aria-modal="true" aria-labelledby="dcum-tit">' +
        '<h3 id="dcum-tit"></h3><p class="de" id="dcum-de"></p>' +
        '<form id="dcum-f" autocomplete="off" novalidate>' +
          '<div class="campo" id="dcum-c-que"><span class="dlbl">¿Qué documentos cumplen?</span><div class="dopc" id="dcum-que"></div></div>' +
          '<div class="campo"><label for="dcum-vence">Vale hasta (opcional)</label><input type="date" id="dcum-vence"><small id="dcum-vence-tx"></small></div>' +
          '<div class="campo"><label for="dcum-nota">¿Cómo lo sabes? (opcional)</label><div class="dchips" id="dcum-chips">' +
            ['Lo vi en físico', 'Me lo mandaron por correo', 'Está en trámite'].map(function (x) { return '<button type="button" data-nota="' + x + '">' + x + '</button>'; }).join('') + '</div>' +
            '<textarea id="dcum-nota" maxlength="500"></textarea></div>' +
          '<p class="aviso info">Cuenta como si el archivo estuviera aprobado: en la caseta, quien tenga todo en orden entra. Queda registrado que lo marcaste tú y lo puedes quitar cuando quieras.</p>' +
          '<div class="aviso mal" id="dcum-err" hidden role="alert"></div>' +
          '<div class="fila"><button class="btn" type="submit" id="dcum-ok">✔ Marcar que cumple</button><button class="btn sec" type="button" id="dcum-no">Cancelar</button></div>' +
        '</form></div>';
      document.body.appendChild(w);
      $('dcum-no').addEventListener('click', cerrarCumple);
      w.addEventListener('click', function (ev) { if (ev.target === w) cerrarCumple(); });
      $('dcum-chips').addEventListener('click', function (ev) { var b = ev.target.closest('[data-nota]'); if (b) $('dcum-nota').value = b.getAttribute('data-nota'); });
      $('dcum-que').addEventListener('change', textoOk);
      $('dcum-f').addEventListener('submit', function (ev) {
        ev.preventDefault();
        if (!C) return;
        var p = { vence: $('dcum-vence').value, nota: $('dcum-nota').value };
        if (o.empresaId) p.empresa_id = o.empresaId();
        if (C.persona) p.persona_id = C.persona.id;
        if (C.todo) p.todo = C.todo === 'elegir' ? (document.querySelector('#dcum-que input:checked') || {}).value : C.todo; else p.tipo_id = C.req.tipo_id;
        $('dcum-ok').disabled = true;
        api('DOC_CUMPLE', p).then(function (r) {
          $('dcum-ok').disabled = false;
          if (r.status !== 'success') { var e = $('dcum-err'); e.textContent = r.message || 'No se pudo marcar.'; e.hidden = false; return; }
          toast(r.message); cerrarCumple(); o.recargar();
        }).catch(function (e) { $('dcum-ok').disabled = false; var x = $('dcum-err'); x.textContent = e.message || 'No se pudo conectar.'; x.hidden = false; });
      });
    }
    function textoOk() {
      var n = 1;
      if (C && C.todo === 'persona') n = C.persona.req.filter(function (r) { return !r.cumple && !r.medico; }).length;
      if (C && C.todo === 'elegir') { var i = document.querySelector('#dcum-que input:checked'); n = i ? +i.getAttribute('data-n') : 0; }
      $('dcum-ok').textContent = '✔ Marcar que cumple' + (n > 1 ? 'n los ' + n : '');
    }
    function abrirCumple(x) {
      ventanaCumple();
      C = x;
      var emp = DATOS && DATOS.empresa ? DATOS.empresa.nombre : '', r = (DATOS && DATOS.resumen) || {};
      $('dcum-tit').textContent = x.req ? x.req.nombre + ': sí cumple' : 'Sí cumple con sus documentos';
      $('dcum-de').textContent = x.persona ? 'De ' + x.persona.nombre + (emp ? ' · ' + emp : '') : x.req ? 'De la empresa · ' + emp : emp;
      $('dcum-c-que').hidden = x.todo !== 'elegir';
      if (x.todo === 'elegir') {
        var e = r.pendientes_empresa || 0, pe = r.pendientes_personal || 0, ops = [];
        function doc(n) { return n + (n === 1 ? ' documento' : ' documentos'); }
        if (e) ops.push(['empresa', 'Los de la empresa', doc(e), e]);
        if (pe) ops.push(['personal', 'Los de su personal', doc(pe) + ' de ' + (r.personas === 1 ? '1 persona' : r.personas + ' personas'), pe]);
        if (e && pe) ops.push(['todos', 'Todos', doc(e + pe), e + pe]);
        $('dcum-que').innerHTML = ops.map(function (z, i) {
          return '<label><input type="radio" name="dcum-q" value="' + z[0] + '" data-n="' + z[3] + '"' + (i ? '' : ' checked') + '><span><b>' + z[1] + '</b><small>' + z[2] + '</small></span></label>';
        }).join('');
      }
      var m = x.req && x.req.sin_archivo ? x.req.actual : null;
      $('dcum-vence').min = HOY;
      $('dcum-vence').value = m ? (m.vence || '') : x.req && x.req.vigencia === 'D' && HOY ? masDias(HOY, x.req.dias) : '';
      $('dcum-vence-tx').textContent = x.req ? (x.req.vigencia === 'D' ? 'Este documento ' + x.req.vigencia_texto.toLowerCase() + '.' : 'Si la dejas vacía, cuenta sin fecha de vencimiento.')
        : 'Si la dejas vacía, cada documento vale lo de siempre (30 días, 1 año…) desde hoy; los que traen su propia fecha, como la INE, cuentan sin vencimiento.';
      $('dcum-nota').value = m ? m.nota : '';
      $('dcum-err').hidden = true;
      textoOk();
      $('dcum').hidden = false; document.body.classList.add('dv-abierto');
      $('dcum-ok').focus();
    }
    function cerrarCumple() { C = null; var w = $('dcum'); if (w) w.hidden = true; document.body.classList.remove('dv-abierto'); }
    function quitarMarca(req, persona) {
      var n = DATOS && DATOS.resumen ? DATOS.resumen.sin_archivo : 0;
      if (!confirm(req ? '¿Quitar la marca de «' + req.nombre + '»' + (persona ? ' de ' + persona.nombre : '') + '? El documento se vuelve a pedir' + (persona ? ' y, mientras falte, la caseta no lo deja entrar.' : ' y, mientras falte, su personal no entra a la planta.')
                       : '¿Quitar ' + (n === 1 ? 'la marca' : 'las ' + n + ' marcas') + ' de «' + DATOS.empresa.nombre + '»? Esos documentos se vuelven a pedir y, mientras falten, su personal no entra a la planta.')) return;
      var p = req ? { tipo_id: req.tipo_id } : { todo: 'todos' };
      if (persona) p.persona_id = persona.id;
      if (o.empresaId) p.empresa_id = o.empresaId();
      api('DOC_CUMPLE_QUITAR', p).then(function (r) { toast(r.message || 'Listo.', r.status !== 'success'); if (r.status === 'success') o.recargar(); })
        .catch(function (e) { toast(e.message || 'No se pudo conectar.', true); });
    }

    /* ── Registrar o editar a una persona ── */
    var FP = null;
    function ventanaPersona() {
      if ($('dper-v')) return;
      var w = document.createElement('div');
      w.className = 'dfondo'; w.id = 'dper-v'; w.hidden = true;
      w.innerHTML = '<div class="dventana" role="dialog" aria-modal="true" aria-labelledby="dper-tit">' +
        '<h3 id="dper-tit">Registrar persona</h3><p class="de" id="dper-de"></p>' +
        '<form id="dper-f" autocomplete="off" novalidate>' +
          '<div class="campo"><label for="dper-nombre">Nombre completo</label><input id="dper-nombre" maxlength="150" placeholder="Nombre y apellidos" autocapitalize="characters">' +
            '<small id="dper-nombre-tx" hidden>Completo y como viene en su INE: al enseñarla en la caseta, la tableta lo reconoce por su nombre.</small></div>' +
          '<div class="campo"><label for="dper-puesto">Puesto</label><input id="dper-puesto" maxlength="100" placeholder="Ej. soldador"></div>' +
          '<details class="dmas" id="dper-mas"><summary>Datos para sus documentos <small>(CURP, NSS y si es segurista o paramédico: puedes ponerlos después)</small></summary>' +
          '<div class="campo"><label for="dper-curp">CURP</label><input id="dper-curp" maxlength="18" placeholder="18 caracteres" autocapitalize="characters" spellcheck="false">' +
            '<small id="dper-curp-tx"></small></div>' +
          '<div class="campo"><label for="dper-nss">NSS</label><input id="dper-nss" inputmode="numeric" maxlength="11" placeholder="11 números"></div>' +
          '<div class="campo" id="dper-c-acts"><span class="dlbl">¿Es o hace algo de esto? (se le piden sus documentos)</span><div class="dacts" id="dper-acts"></div></div></details>' +
          '<p class="aviso info" id="dper-fija" hidden>Ya tiene documentos aprobados: su nombre y su CURP los corrige AVBA.</p>' +
          '<div class="aviso mal" id="dper-err" hidden role="alert"></div>' +
          '<div class="dotra" id="dper-otra" hidden role="alert"><b id="dper-otra-t"></b><p id="dper-otra-tx"></p><div class="fila" id="dper-otra-b"></div></div>' +
          '<div class="fila" id="dper-bot"><button class="btn" type="submit" id="dper-ok">Guardar</button><button class="btn sec" type="button" id="dper-no">Cancelar</button></div>' +
        '</form></div>';
      document.body.appendChild(w);
      $('dper-no').addEventListener('click', cerrarPersona);
      w.addEventListener('click', function (ev) { if (ev.target === w) cerrarPersona(); });
      $('dper-curp').addEventListener('input', function () {
        var c = this.value.toUpperCase().replace(/\s+/g, ''); if (c !== this.value) this.value = c;
        var tx = $('dper-curp-tx');
        tx.textContent = c.length === 18 ? (curpBien(c) ? '✔ El formato y su último número están bien.' : '✖ Revisa la CURP: no cuadra su último número o su formato.') : 'Se revisa sola con su último número.';
        tx.style.color = c.length === 18 ? (curpBien(c) ? 'var(--verde)' : 'var(--rojo)') : '';
      });
      $('dper-f').addEventListener('submit', function (ev) { ev.preventDefault(); guardarPersona({}); });
      // Lo que se cambie después de la pregunta la quita (se vuelve a preguntar al guardar)
      $('dper-f').addEventListener('input', function () { verPregunta(false); $('dper-err').hidden = true; });
      $('dper-otra-b').addEventListener('click', function (ev) {
        var b = ev.target.closest('[data-otra]'); if (!b) return;
        var v = b.getAttribute('data-otra');
        verPregunta(false);
        if (v === 'no') { $('dper-nombre').focus(); return; }
        var x = {}; x[v] = 1; guardarPersona(Object.assign({}, EXTRA, x));
      });
    }
    var EXTRA = {};      // lo que ya se confirmó en esta ventana
    function guardarPersona(extra) {
      EXTRA = extra;
      function mal(t) { var e = $('dper-err'); e.textContent = t; e.hidden = false; e.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
      if ($('dper-nombre').value.trim().split(/\s+/).length < 2) { mal('Escribe su nombre completo (nombre y apellidos).'); $('dper-nombre').focus(); return; }
      if (!$('dper-puesto').value.trim()) { mal('Escribe su puesto (por ejemplo, soldador).'); $('dper-puesto').focus(); return; }
      var acts = [].slice.call(document.querySelectorAll('#dper-acts input:checked')).map(function (i) { return i.value; });
      var p = Object.assign({ nombre: $('dper-nombre').value, curp: $('dper-curp').value, nss: $('dper-nss').value, puesto: $('dper-puesto').value, actividades: acts }, extra);
      if (FP) p.id = FP.id; else if (o.empresaId) p.empresa_id = o.empresaId();
      $('dper-ok').disabled = true;
      api('DOC_PERSONA_GUARDAR', p).then(function (r) {
        $('dper-ok').disabled = false;
        if (r.status !== 'success') {
          if (r.codigo === 'MISMO_NOMBRE') { preguntar('Ya hay alguien con ese nombre', r.message, [['aunque', 'Sí, es otra persona'], ['no', 'No, regresar']]); return; }
          if (r.codigo === 'OTRA_PERSONA') {
            preguntar('El QR de una persona no se le pasa a otra', r.message, [['otra_persona', 'Es otra persona: darle su propio QR']]
              .concat(r.puede_misma ? [['misma_persona', 'Es la misma: sólo corrijo su nombre']] : [], [['no', 'Regresar']]),
              r.puede_misma ? '' : ' Si es la misma persona y sólo querías corregir su nombre, pídeselo al administrador de la planta o a AVBA.');
            return;
          }
          mal(r.message || 'No se pudo guardar.');
          if (/CURP|NSS/.test(r.message || '')) $('dper-mas').open = true;
          return;
        }
        toast(r.message);
        var nueva = !FP || r.reemplazo;
        if (r.persona) { ABIERTAS[r.persona.id] = true; PESTANA = 'personal'; }
        cerrarPersona();
        Promise.resolve(o.recargar()).then(function () {
          // Lo que sigue al registrarla es su QR: se enseña para descargarlo (donde se entra con la INE, se dice eso y el QR queda de respaldo)
          var q = nueva && r.persona && r.persona.carnet ? personaPorId(r.persona.id) : null;
          if (q && OFICIAL) verListo(q, r.message); else if (q) verQr(q, r.message);
        });
      }).catch(function (e) { $('dper-ok').disabled = false; mal(e.message || 'No se pudo conectar.'); });
    }
    /** La pregunta va sola: lo demás de la ventana regresa al contestarla */
    function verPregunta(si) { $('dper-otra').hidden = !si; $('dper-f').classList.toggle('pregunta', si); }
    function preguntar(tit, tx, ops, mas) {
      $('dper-otra-t').textContent = tit; $('dper-otra-tx').textContent = tx + (mas || '');
      $('dper-otra-b').innerHTML = ops.map(function (x, i) { return '<button class="btn' + (i ? ' sec' : '') + '" type="button" data-otra="' + x[0] + '">' + esc(x[1]) + '</button>'; }).join('');
      verPregunta(true);
      $('dper-otra-b').querySelector('button').focus();
    }

    /* ── Su QR de ingreso, como imagen (para mandarlo por WhatsApp o imprimirlo). Con su nombre y su puesto basta: si entra lo decide la caseta ── */
    var QR = null;
    function ventanaQr() {
      if ($('dqr')) return;
      var w = document.createElement('div');
      w.className = 'dfondo'; w.id = 'dqr'; w.hidden = true;
      w.innerHTML = '<div class="dventana" role="dialog" aria-modal="true" aria-labelledby="dqr-tit"><h3 id="dqr-tit"></h3><p class="aviso bien" id="dqr-ok" hidden></p>' +
        '<div class="dcon" id="dqr-con" hidden><b>🪪 Para entrar no necesita QR</b><span>' + 'En la caseta enseña su <b>INE por atrás</b>, su <b>licencia</b> o su <b>pasaporte</b>. La tableta lo reconoce por su nombre (con la licencia, el guardia lo confirma la primera vez) y no guarda ni el número ni la foto del documento.' + '</span></div>' +
        '<div class="dqr-img" id="dqr-marco"><img id="dqr-img" alt=""></div><p class="aviso" id="dqr-entra"></p>' +
        '<p class="de" style="margin-top:8px" id="dqr-nota"></p>' +
        '<div class="fila"><button class="btn sec" type="button" id="dqr-ver" hidden>Sacar un QR de respaldo</button><a class="btn" id="dqr-baja">⬇ Descargar la imagen</a><button class="btn sec" type="button" id="dqr-manda" hidden>Compartir</button><button class="btn sec" type="button" id="dqr-x">Cerrar</button></div></div>';
      document.body.appendChild(w);
      $('dqr-x').addEventListener('click', cerrarQr);
      w.addEventListener('click', function (ev) { if (ev.target === w) cerrarQr(); });
      $('dqr-manda').addEventListener('click', function () { if (QR) navigator.share({ files: [QR.archivo], title: QR.titulo }).catch(function () {}); });
    }
    /** La ventana del QR o, donde se entra con la INE, la que sigue al registrar a alguien: con qué entra y qué le falta (sin QR) */
    function modoQr(p, sinQr, ok) {
      $('dqr-con').hidden = !sinQr; $('dqr-ver').hidden = !sinQr; $('dqr-marco').hidden = sinQr; $('dqr-baja').hidden = sinQr; $('dqr-manda').hidden = true;
      $('dqr-ok').hidden = !ok; $('dqr-ok').textContent = ok || '';
      $('dqr-nota').textContent = (sinQr ? 'Si un día no trae ninguno de los tres, su QR de respaldo está en su tarjeta. ' : OFICIAL ? 'Es de respaldo, por si un día no trae su INE, su licencia o su pasaporte. No se presta ni se le cambia el nombre. '
        : 'Es personal: no se presta ni se le cambia el nombre. ') + (FOTOS ? 'En su primera entrada la caseta le toma su fotografía para compararla después.' : '');
      var a = p.acceso || {}, n = (a.motivos || []).length, fin = sinQr ? 'Cuando estén, entra.' : 'Cuando estén, entra con este mismo QR.';
      $('dqr-entra').className = 'aviso ' + (a.entra ? 'bien' : 'mal');
      $('dqr-entra').textContent = a.entra ? (sinQr ? '✔ Ya puede entrar a la planta.' : '✔ Ya puede entrar a la planta con este QR.')
        : '⛔ ' + (sinQr ? 'Pero todavía no entra: ' : 'Ya lo puede traer, pero todavía no entra: ') + (n === 1 ? 'falta 1 documento' : 'faltan ' + n + ' documentos') + ' por subir o por aprobar. ' + fin;
    }
    function verListo(p, ok) {
      ventanaQr();
      $('dqr-tit').textContent = p.nombre;
      modoQr(p, true, ok);
      $('dqr-ver').onclick = function () { verQr(p); };
      $('dqr').hidden = false; document.body.classList.add('dv-abierto'); $('dqr-x').focus();
    }
    function cerrarQr() { QR = null; var w = $('dqr'); if (w) w.hidden = true; document.body.classList.remove('dv-abierto'); }
    /** La imagen (720 de ancho): la planta, el QR, su número, su nombre, su puesto y su empresa */
    function dibujarQr(q) {
      var W = 720, H = 1000, c = document.createElement('canvas'); c.width = W; c.height = H;
      var g = c.getContext('2d'), L = 'Inter, "Segoe UI", Roboto, Arial, sans-serif';
      g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
      g.fillStyle = '#06407C'; g.fillRect(0, 0, W, 92);
      g.textAlign = 'center'; g.fillStyle = '#fff'; g.font = '800 34px ' + L; g.fillText('INGRESO · PLANTA ' + String(q.planta).toUpperCase(), W / 2, 58);
      // El QR en píxeles enteros (q.d: un trazo «Mx yhNv1h-Nz» por renglón de cuadritos)
      var lado = 520, u = Math.floor(lado / q.n), x0 = Math.round((W - u * q.n) / 2), y0 = 140;
      g.fillStyle = '#000'; g.save(); g.translate(x0, y0); g.scale(u, u); g.fill(new Path2D(q.d)); g.restore();
      var y = y0 + u * q.n + 74;
      g.fillStyle = '#0B2545'; g.font = '800 58px "JetBrains Mono", Menlo, Consolas, monospace'; g.fillText(q.carnet, W / 2, y);
      function texto(t, tam, peso, color, max) {          // hasta 'max' renglones; lo que no cabe se achica
        var ren, s = tam;
        for (;; s -= 2) {
          g.font = peso + ' ' + s + 'px ' + L; ren = [];
          t.split(/\s+/).forEach(function (p) { var u = ren.length - 1; if (u >= 0 && g.measureText(ren[u] + ' ' + p).width <= W - 70) ren[u] += ' ' + p; else ren.push(p); });
          if (ren.length <= max || s <= 18) break;
        }
        g.fillStyle = color;
        ren.slice(0, max).forEach(function (x) { y += s * 1.18; g.fillText(x, W / 2, y); });
      }
      y += 8; texto(q.nombre, 40, 800, '#111827', 2); y += 8; texto(q.puesto || '', 28, 600, '#374151', 1); y += 2; texto(q.empresa || '', 24, 500, '#6B7280', 1);
      var f = document.createElement('canvas'); f.width = W; f.height = Math.round(y + 44);          // hasta donde llega el texto
      f.getContext('2d').drawImage(c, 0, 0);
      return f;
    }
    function verQr(p, ok) {
      if (!p) return;
      api('DOC_QR', { id: p.id }, 'GET').then(function (q) {
        if (q.status !== 'success') { toast(q.message || 'No se pudo hacer su QR.', true); return; }
        ventanaQr();
        var c = dibujarQr(q), nombre = 'QR_' + q.carnet + '_' + q.nombre.normalize('NFD').replace(/[^A-Za-z0-9]+/g, '_').slice(0, 60) + '.png', url = c.toDataURL('image/png');
        $('dqr-tit').textContent = 'QR de ' + q.nombre;
        modoQr(p, false, ok);
        $('dqr-img').src = url; $('dqr-img').alt = 'QR ' + q.carnet + ' de ' + q.nombre;
        $('dqr-baja').href = url; $('dqr-baja').download = nombre;
        QR = null;
        c.toBlob(function (b) {
          if (!b) return;
          try { var f = new File([b], nombre, { type: 'image/png' }); if (navigator.canShare && navigator.canShare({ files: [f] })) { QR = { archivo: f, titulo: 'QR de ' + q.nombre }; $('dqr-manda').hidden = false; } } catch (e) {}
        }, 'image/png');
        $('dqr').hidden = false; document.body.classList.add('dv-abierto'); $('dqr-baja').focus();
      }).catch(function (e) { toast(e.message || 'No se pudo conectar.', true); });
    }
    var DIC = '0123456789ABCDEFGHIJKLMN#OPQRSTUVWXYZ';
    function curpBien(c) {
      if (!/^[A-Z][AEIOUX][A-Z]{2}\d{6}[HMX][A-Z]{2}[B-DF-HJ-NP-TV-Z]{3}[A-Z\d]\d$/.test(c)) return false;
      var s = 0; for (var i = 0; i < 17; i++) s += Math.max(0, DIC.indexOf(c[i])) * (18 - i);
      return String((10 - (s % 10)) % 10) === c[17];
    }
    function formPersona(p) {
      ventanaPersona();
      FP = p;
      $('dper-tit').textContent = p ? 'Editar a ' + p.nombre : 'Registrar persona';
      $('dper-nombre-tx').hidden = !OFICIAL;
      $('dper-de').textContent = DATOS && DATOS.empresa ? DATOS.empresa.nombre : '';
      $('dper-nombre').value = p ? p.nombre : ''; $('dper-curp').value = p ? p.curp : ''; $('dper-nss').value = p ? p.nss : ''; $('dper-puesto').value = p ? p.puesto : '';
      $('dper-curp').dispatchEvent(new Event('input'));
      var fija = !!(p && p.identidad_fija && !o.revisa);
      $('dper-nombre').disabled = fija; $('dper-curp').disabled = fija; $('dper-fija').hidden = !fija;
      var acts = (DATOS && DATOS.actividades) || [];
      $('dper-c-acts').hidden = !acts.length;
      $('dper-acts').innerHTML = acts.map(function (a, i) {
        return '<label><input type="checkbox" value="' + esc(a) + '"' + (p && p.actividades.indexOf(a) >= 0 ? ' checked' : '') + '> ' + esc(a) + '</label>';
      }).join('');
      $('dper-mas').open = !!p;
      $('dper-err').hidden = true; verPregunta(false);
      $('dper-v').hidden = false; document.body.classList.add('dv-abierto');
      (fija ? $('dper-nss') : $('dper-nombre')).focus();
    }
    function cerrarPersona() { var w = $('dper-v'); if (w) w.hidden = true; document.body.classList.remove('dv-abierto'); FP = null; }
    function bajaPersona(p, alta) {
      if (!p) return;
      if (!alta && !confirm('¿Dar de baja a ' + p.nombre + '?' + (p.carnet ? ' Su QR ' + p.carnet + ' deja de servir en ese momento y no se le da a nadie más.' : '') + ' Lo que subió se queda en el historial. Si regresa, «Reactivar» le devuelve su mismo QR.')) return;
      api('DOC_PERSONA_BAJA', { id: p.id, activo: alta ? 1 : 0 }).then(function (r) {
        toast(r.message || 'Listo.', r.status !== 'success');
        if (r.status === 'success') o.recargar();
      }).catch(function (e) { toast(e.message || 'No se pudo conectar.', true); });
    }

    /* ── Subir un documento: los datos y después cada hoja (si se corta, sólo lo que falta) ── */
    var S = null, SEQ = 0, PREP = Promise.resolve();
    function ventanaSubir() {
      if ($('dsub')) return;
      var w = document.createElement('div');
      w.className = 'dfondo'; w.id = 'dsub'; w.hidden = true;
      w.innerHTML = '<div class="dventana" role="dialog" aria-modal="true" aria-labelledby="dsub-tit">' +
        '<h3 id="dsub-tit"></h3><p class="de" id="dsub-de"></p>' +
        '<p class="aviso mal" id="dsub-motivo" hidden></p>' +
        '<p class="aviso info" id="dsub-ayuda" hidden></p>' +
        '<form id="dsub-f" autocomplete="off" novalidate>' +
          '<div class="campo" id="dsub-c-fecha"><label for="dsub-fecha" id="dsub-l-fecha">Fecha del documento</label><input type="date" id="dsub-fecha"><small id="dsub-fecha-tx"></small></div>' +
          '<div class="campo" id="dsub-c-vence"><label for="dsub-vence">Vale hasta (la fecha que dice el documento)</label><input type="date" id="dsub-vence"></div>' +
          '<div class="campo"><span class="dlbl" id="dsub-l-hojas">Fotos o PDF del documento</span>' +
            '<div class="dhojas" id="dsub-hojas"></div>' +
            '<div class="fila"><button class="btn sec" type="button" id="dsub-foto">📷 Tomar foto</button><button class="btn sec" type="button" id="dsub-elegir">🖼 Elegir fotos o PDF</button></div>' +
            '<small id="dsub-hojas-tx"></small>' +
            '<input type="file" id="dsub-af" accept="image/*" capture="environment" hidden><input type="file" id="dsub-a" accept="image/*,application/pdf" multiple hidden></div>' +
          '<div class="campo"><label for="dsub-nota" id="dsub-l-nota">Nota para la revisión (opcional)</label><textarea id="dsub-nota" maxlength="500"></textarea></div>' +
          '<p class="aviso info" id="dsub-med" hidden style="margin:0 0 12px">🩺 Es un documento médico: sólo lo abre ' + MEDQ + ', que es quien lo valida. AVBA, la planta y la caseta no lo ven.</p>' +
          '<p class="dia" id="dsub-ia" hidden style="margin:0 0 12px">Al enviarlo, el sistema te dice al momento si algo no cuadra. Lo que haga falta lo revisa AVBA.</p>' +
          '<div class="dprog" id="dsub-prog" hidden><div><i></i></div><span></span></div>' +
          '<div class="aviso mal" id="dsub-err" hidden role="alert"></div>' +
          '<div class="fila"><button class="btn" type="submit" id="dsub-enviar">Enviar a revisión</button><button class="btn sec" type="button" id="dsub-no">Cancelar</button></div>' +
        '</form></div>';
      document.body.appendChild(w);
      $('dsub-no').addEventListener('click', cerrarSubir);
      $('dsub-foto').addEventListener('click', function () { $('dsub-af').value = ''; $('dsub-af').click(); });
      $('dsub-elegir').addEventListener('click', function () { $('dsub-a').value = ''; $('dsub-a').click(); });
      $('dsub-af').addEventListener('change', function () { agregar(this.files); });
      $('dsub-a').addEventListener('change', function () { agregar(this.files); });
      $('dsub-fecha').addEventListener('input', fechaTx);
      $('dsub-hojas').addEventListener('click', function (ev) {
        var x = ev.target.closest('[data-qh]'); if (!x || !S || S.enviando || S.doc) return;
        var id = +x.getAttribute('data-qh');
        S.hojas = S.hojas.filter(function (h) { if (h.id === id && h.url) URL.revokeObjectURL(h.url); return h.id !== id; });
        pintarHojas();
      });
      $('dsub-f').addEventListener('submit', function (ev) { ev.preventDefault(); enviar(); });
      // Al corregir lo que faltaba, el aviso rojo se quita (salvo el de un envío a medias: ése trae «Reintentar»).
      $('dsub-f').addEventListener('input', function (ev) { if (S && !S.doc && !S.enviando && ev.target.type !== 'file') err(''); });
    }
    function err(t) { var e = $('dsub-err'); e.textContent = t || ''; e.hidden = !t; if (t) e.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
    function fechaTx() {
      if (!S) return;
      var r = S.req, f = $('dsub-fecha').value, tx = $('dsub-fecha-tx');
      if (r.vigencia !== 'D') { tx.textContent = ''; return; }
      if (!f) { tx.textContent = 'Vale ' + r.vigencia_texto.replace(/^Vale /, '') + '.'; tx.style.color = ''; return; }
      var v = masDias(f, r.dias);
      var vencido = HOY && v < HOY;
      tx.textContent = vencido ? '✖ Con esa fecha ya venció (el ' + dmy(v) + '): sube uno más reciente.' : 'Vale hasta el ' + dmy(v) + '.';
      tx.style.color = vencido ? 'var(--rojo)' : 'var(--verde)';
    }
    function subir(req, persona) {
      ventanaSubir();
      S = { req: req, persona: persona, hojas: [], doc: null, enviando: false };
      $('dsub-tit').textContent = req.nombre;
      $('dsub-de').textContent = persona ? 'De ' + persona.nombre + (persona.curp ? ' · ' + persona.curp : '') : 'De la empresa' + (DATOS && DATOS.empresa ? ' · ' + DATOS.empresa.nombre : '');
      var n = req.nuevo, mot = n && (n.estado === 'O' || n.estado === 'R') ? n.motivo : '';
      $('dsub-motivo').hidden = !mot;
      $('dsub-motivo').textContent = mot ? (n.estado === 'O' ? 'Se observó: ' : 'Se rechazó: ') + mot : '';
      var nPer = DATOS && DATOS.personas ? DATOS.personas.filter(function (p) { return p.activo; }).length : 0;
      var ay = [req.ayuda, req.vigencia_texto, req.paginas > 1 ? 'Trae ' + hojasTxt(req.paginas) + ': toma una foto de cada una.' : '',
                req.lista === 'S' && nPer ? 'Ahí se busca a ' + (nPer === 1 ? 'la persona que registraste' : 'las ' + nPer + ' personas que registraste') + ': quien no venga no puede entrar. No importa que traiga a más gente de tu empresa.' : ''].filter(Boolean).join(' · ');
      $('dsub-ayuda').textContent = ay; $('dsub-ayuda').hidden = !ay;
      $('dsub-c-fecha').hidden = req.vigencia === 'V';
      $('dsub-l-fecha').textContent = req.vigencia === 'D' ? 'Fecha del documento (la que dice)' : 'Fecha del documento (opcional)';
      $('dsub-c-vence').hidden = req.vigencia !== 'V';
      $('dsub-a').value = ''; $('dsub-af').value = '';
      $('dsub-fecha').value = ''; $('dsub-vence').value = ''; $('dsub-nota').value = '';
      if (HOY) { $('dsub-fecha').max = HOY; $('dsub-vence').min = HOY; }
      fechaTx();
      $('dsub-ia').hidden = !(DATOS && DATOS.ia_activa);
      // (cuidado 67) un documento médico: quién lo abre, antes de subirlo
      $('dsub-ia').textContent = 'Al enviarlo, el sistema te dice al momento si algo no cuadra. ' + (req.medico ? 'Después lo valida ' + MEDQ + '.' : 'Lo que haga falta lo revisa AVBA.');
      $('dsub-med').hidden = !req.medico; $('dsub-l-nota').textContent = req.medico ? 'Nota para el servicio médico (opcional)' : 'Nota para la revisión (opcional)';
      $('dsub-prog').hidden = true; err('');
      $('dsub-enviar').disabled = false; $('dsub-enviar').textContent = 'Enviar a revisión';
      $('dsub-foto').disabled = $('dsub-elegir').disabled = false;
      pintarHojas();
      $('dsub').hidden = false; document.body.classList.add('dv-abierto');
      document.dispatchEvent(new CustomEvent('ca-subir', { detail: { req: req, persona: persona, empresa_id: DATOS && DATOS.empresa ? DATOS.empresa.id : 0 } }));      // el área de pruebas ofrece un documento de ejemplo (cuidado 63)
    }
    function cerrarSubir() {
      if (S && S.enviando) return;
      if (S && S.doc && S.doc.faltan && S.doc.faltan.length && !confirm('El documento no terminó de subirse. Si cierras, queda a medias («Se está subiendo») y lo puedes volver a subir. ¿Cerrar?')) return;
      if (S) S.hojas.forEach(function (h) { if (h.url) URL.revokeObjectURL(h.url); });
      $('dsub').hidden = true; document.body.classList.remove('dv-abierto');
      var habia = S && S.doc; S = null;
      if (habia) o.recargar();
    }
    function agregar(files) {
      if (!S || S.doc) return;
      err('');
      var lista = [].slice.call(files || []), lugar = MAXH - S.hojas.length;
      var malas = lista.filter(function (f) { return !esPdf(f) && !esFoto(f); });
      lista = lista.filter(function (f) { return esPdf(f) || esFoto(f); });
      if (malas.length) err('El documento va en foto o en PDF: «' + (malas[0].name || 'ese archivo') + '» no se agregó.');
      if (lista.length > lugar) { err('Son ' + MAXH + ' hojas a lo más: ' + (lugar > 0 ? 'se agregan las primeras ' + lugar + '.' : 'ya no caben más.') + ' Si tu documento trae más, súbelo en un solo PDF.'); lista = lista.slice(0, Math.max(0, lugar)); }
      lista.forEach(function (f) {
        var x = { id: ++SEQ, prep: true, nombre: f.name || '' };
        S.hojas.push(x);
        var s = S;
        PREP = PREP.then(function () {
          if (esPdf(f)) {
            // Se copia a la memoria al elegirlo: lo que se manda es lo que se eligió aunque después cambie en el teléfono
            return f.arrayBuffer().then(function (buf) {
              x.blob = new Blob([buf], { type: 'application/pdf' }); x.pdf = true; x.prep = false;
              if (x.blob.size > MAXB) { s.hojas = s.hojas.filter(function (h) { return h !== x; }); err('«' + x.nombre + '» pesa ' + mb(x.blob.size) + ' (a lo más ' + mb(MAXB) + ').'); }
            });
          }
          return achicar(f).then(function (b) { x.blob = b; x.url = URL.createObjectURL(b); x.prep = false; }, function () {
            s.hojas = s.hojas.filter(function (h) { return h !== x; });
            err('No se pudo abrir «' + (x.nombre || 'la foto') + '»: tómala otra vez o elige otra (en algunos teléfonos, una foto HEIC no se abre: mándala en JPG).');
          });
        }).then(function () { if (S === s) pintarHojas(); });
      });
      pintarHojas();
    }
    function pintarHojas() {
      if (!S) return;
      var c = $('dsub-hojas');
      c.innerHTML = S.hojas.map(function (h, i) {
        return '<div class="dh">' + (h.prep ? '<span>Preparando…</span>' : h.pdf ? '<span class="pdf">PDF</span><small>' + esc(h.nombre) + '</small>' : '<img src="' + h.url + '" alt="">') +
          '<b>Hoja ' + (i + 1) + (S.doc && S.doc.faltan && S.doc.faltan.indexOf(i + 1) < 0 ? ' ✔' : '') + '</b>' +
          (S.doc || S.enviando ? '' : '<button class="x" type="button" data-qh="' + h.id + '" aria-label="Quitar la hoja ' + (i + 1) + '">×</button>') + '</div>';
      }).join('');
      var n = S.hojas.length, pide = S.req.paginas;
      $('dsub-hojas-tx').textContent = n ? hojasTxt(n) + (pide > 1 && n < pide ? ' (este documento suele traer ' + pide + ')' : '') : 'Toma una foto de cada hoja, bien derecha y que se lea, o elige el PDF escaneado.';
    }
    function prog(pct, t) { var p = $('dsub-prog'); p.hidden = false; p.querySelector('i').style.width = pct + '%'; p.querySelector('span').textContent = t; }
    function enviar() {
      if (!S || S.enviando) return;
      err('');
      var r = S.req;
      if (!S.doc) {
        if (!S.hojas.length) { err('Agrega la foto o el PDF del documento.'); return; }
        if (S.hojas.some(function (h) { return h.prep; })) { err('Espera a que terminen de prepararse las fotos.'); return; }
        if (r.vigencia === 'V' && !$('dsub-vence').value) { err('Escribe hasta cuándo vale (la fecha que dice el documento).'); $('dsub-vence').focus(); return; }
        if (r.vigencia === 'D' && !$('dsub-fecha').value) { err('Escribe la fecha del documento (la que dice).'); $('dsub-fecha').focus(); return; }
      }
      S.enviando = true;
      $('dsub-enviar').disabled = true; $('dsub-foto').disabled = $('dsub-elegir').disabled = true;
      pintarHojas();
      var s = S;
      var paso = s.doc ? Promise.resolve(s.doc) : (function () {
        s.uid = s.uid || uid();
        var p = { uid: s.uid, persona_id: s.persona ? s.persona.id : 0, tipo_id: r.tipo_id, fecha: $('dsub-fecha').value, vence: $('dsub-vence').value,
                  nota: $('dsub-nota').value, archivos: s.hojas.length };
        if (o.empresaId) p.empresa_id = o.empresaId();
        prog(4, 'Mandando los datos…');
        return api('DOC_SUBIR', p).then(function (x) {
          if (x.status !== 'success') throw new Error(x.message || 'No se pudo mandar.');
          s.doc = x; return x;
        });
      })();
      paso.then(function (doc) {
        var faltan = (doc.faltan || []).slice();
        var total = s.hojas.length, hechas = total - faltan.length;
        var cadena = Promise.resolve();
        faltan.forEach(function (n) {
          cadena = cadena.then(function () {
            prog(Math.round(8 + 92 * hechas / total), 'Subiendo la hoja ' + n + ' de ' + total + '…');
            var h = s.hojas[n - 1];
            var fd = new FormData();
            fd.append('action', 'DOC_ARCHIVO'); fd.append('uid', s.uid); fd.append('n', String(n));
            fd.append('archivo', h.blob, h.pdf ? (h.nombre || 'documento.pdf') : 'hoja' + n + '.jpg');
            return o.postForm(fd).then(function (x) {
              if (x.status !== 'success') throw new Error(x.message || 'No se pudo subir la hoja ' + n + '.');
              s.doc.faltan = x.faltan; hechas++; pintarHojas();
            });
          });
        });
        return cadena;
      }).then(function () {
        s.enviando = false;
        prog(100, 'Listo: ya está en revisión.');
        toast('«' + r.nombre + '» se mandó a revisión.');
        s.doc.faltan = [];
        cerrarSubir();
        analizar(s.uid, r.nombre, r.medico);
      }).catch(function (e) {
        s.enviando = false;
        $('dsub-enviar').disabled = false;
        if (!s.doc) { $('dsub-foto').disabled = $('dsub-elegir').disabled = false; $('dsub-prog').hidden = true; }      // no se mandó nada: la barra no se queda en «Mandando…»
        $('dsub-enviar').textContent = s.doc ? 'Reintentar (sólo lo que falta)' : 'Enviar a revisión';
        pintarHojas();
        err((e && e.message) || 'No se pudo conectar: revisa tu internet y vuelve a intentar.');
      });
    }

    /* ── El visor de las hojas de un documento ── */
    var V = null;
    function ventanaVisor() {
      if ($('dvis')) return;
      var w = document.createElement('div');
      w.className = 'dvisor'; w.id = 'dvis'; w.hidden = true;
      w.setAttribute('role', 'dialog'); w.setAttribute('aria-modal', 'true');
      w.innerHTML = '<div class="barra-v"><div class="tx" id="dvis-tx"></div><a class="ap" id="dvis-ap" target="_blank" rel="noopener">Abrir aparte</a><button type="button" id="dvis-x" aria-label="Cerrar">✕</button></div>' +
        '<div class="lienzo" id="dvis-l"></div>';
      document.body.appendChild(w);
      $('dvis-x').addEventListener('click', cerrarVer);
      w.addEventListener('click', function (ev) {
        if (ev.target.id === 'dvis-l' || ev.target === w) { cerrarVer(); return; }
        var f = ev.target.closest('[data-fl]'); if (f && V) { V.i += +f.getAttribute('data-fl'); pintarVer(); }
      });
      document.addEventListener('keydown', function (ev) {
        if (!V) return;
        if (ev.key === 'Escape') cerrarVer();
        else if (ev.key === 'ArrowLeft' && V.i > 0) { V.i--; pintarVer(); }
        else if (ev.key === 'ArrowRight' && V.i < V.h.length - 1) { V.i++; pintarVer(); }
      });
    }
    function ver(doc, titulo, i) {
      if (!doc || !doc.hojas || !doc.hojas.length) return;
      ventanaVisor();
      V = { h: doc.hojas, i: i || 0, t: titulo || '', d: doc };
      $('dvis').hidden = false; document.body.classList.add('dv-abierto');
      pintarVer();
    }
    function pintarVer() {
      var h = V.h[V.i], url = hojaUrl(h.id);
      $('dvis-tx').innerHTML = esc(V.t) + '<small>' + esc(V.d.estado_texto || '') + ' · hoja ' + (V.i + 1) + ' de ' + V.h.length + (V.d.subido ? ' · subido el ' + esc(cuando(V.d.subido)) : '') + '</small>';
      $('dvis-ap').href = url;
      $('dvis-l').innerHTML = (h.tipo === 'pdf' ? '<div class="pdfbox"><b>PDF</b>' + esc(h.nombre || 'Documento') + '<br><a class="btn" href="' + url + '" target="_blank" rel="noopener">Abrir el PDF</a></div>'
                                              : '<img src="' + url + '" alt="Hoja ' + (V.i + 1) + '">') +
        (V.h.length > 1 ? '<button class="flecha izq" type="button" data-fl="-1"' + (V.i ? '' : ' disabled') + ' aria-label="Anterior">‹</button>' +
                          '<button class="flecha der" type="button" data-fl="1"' + (V.i < V.h.length - 1 ? '' : ' disabled') + ' aria-label="Siguiente">›</button>' : '');
    }
    function cerrarVer() { V = null; var w = $('dvis'); if (w) { w.hidden = true; $('dvis-l').innerHTML = ''; } document.body.classList.remove('dv-abierto'); }

    document.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Escape' || V) return;
      if ($('dqr') && !$('dqr').hidden) cerrarQr();
      else if ($('dcum') && !$('dcum').hidden) cerrarCumple();
      else if ($('dper-v') && !$('dper-v').hidden) cerrarPersona();
      else if ($('dsub') && !$('dsub').hidden) cerrarSubir();
    });
    document.addEventListener('click', function (ev) { if (EL && EL.contains(ev.target)) enEl(ev); });
    document.addEventListener('input', function (ev) {
      if (ev.target && ev.target.id === 'dper-q') { FILTRO = ev.target.value; ev.target.dataset.foco = '1'; var pos = ev.target.selectionStart; pintar(); var q = $('dper-q'); if (q) { q.focus(); try { q.setSelectionRange(pos, pos); } catch (e) {} } }
    });
    return { pintar: pintar, subir: subir, ver: ver, htmlIa: htmlIa, htmlPersonal: htmlPersonal, marcarLista: marcarLista, qr: function (id) { verQr(personaPorId(id)); }, nuevaPersona: function () { formPersona(null); }, chip: chip, hojaUrl: hojaUrl, cuando: cuando, dmy: dmy, esc: esc,
             irA: function (pestana, personaId) { PESTANA = pestana; if (personaId) ABIERTAS[personaId] = true; pintar(); },
             reqDe: function (personaId, tipoId) { return REQS[(personaId || 0) + ':' + tipoId] || null; } };
  }
  window.CA_DOC = { iniciar: iniciar, ESTADO: ESTADO, leerDocumento: leerDocumento };
})();
