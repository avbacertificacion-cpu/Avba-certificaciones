/* ══════════════════════════════════════════════════════════════
   EL CONTROL DOCUMENTAL: lo que comparten el portal del proveedor (proveedor.html) y la revisión documental de AVBA
   (documental.html, la ficha de cada empresa). Cuidado 51; api/Documental.php.

   CA_DOC.iniciar({api, postForm, token, toast, recargar, empresaId, revisa, previa}) →
     { pintar(el, datos)   los documentos de la empresa y su personal (lo que responden DOC_MIO y DOC_EMPRESA),
       subir(req, persona) la ventana para subir un documento (fotos o PDF, en partes: DOC_SUBIR y después cada hoja, DOC_ARCHIVO),
       ver(doc, titulo)    el visor de sus hojas,
       chip(estado), hojaUrl(id, mini) }
   · api(accion, payload, metodo) → Promise de la respuesta (JSON); postForm(FormData) → Promise (multipart).
   · recargar() vuelve a pedir los datos y llama pintar (después de subir, guardar o quitar).
   · revisa: la revisión documental o Administración (corrige el nombre y la CURP aunque ya tenga documentos aprobados).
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
    function api(a, p, m) { return o.api(a, p, m); }
    function toast(t, err) { if (o.toast) o.toast(t, err); }
    function hojaUrl(id, mini) { return 'descargar.php?tipo=doc_hoja&id=' + id + (mini ? '&m=1' : '') + '&token=' + encodeURIComponent(o.token()); }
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
        else if (r.cumple && !nuevo) acc.push('<button class="btn sec chico" type="button" data-subir="' + clave + '">Subir uno nuevo</button>');
      }
      if (nuevo && nuevo.hojas.length) acc.push('<button class="btn sec chico" type="button" data-ver="' + nuevo.id + '" data-clave="' + clave + '">Ver ' + (r.cumple ? 'el nuevo' : 'lo que se subió') + '</button>');
      if (actual && actual.hojas.length) acc.push('<button class="btn sec chico" type="button" data-ver="' + actual.id + '" data-clave="' + clave + '">Ver' + (nuevo ? ' el aprobado' : '') + '</button>');
      if (!o.previa && nuevo && (nuevo.estado === 'C' || nuevo.estado === 'P')) acc.push('<button class="btn peligro chico" type="button" data-quitar="' + esc(nuevo.uid) + '" data-clave="' + clave + '">Quitar</button>');
      var info = [];
      if (r.actividad) info.push('Por su actividad: ' + r.actividad);
      info.push(r.vigencia_texto);
      if (r.paginas > 1) info.push(hojasTxt(r.paginas));
      var hechos = '';
      var d = nuevo || actual;
      if (d) hechos = 'Subido el ' + cuando(d.subido) + (d.subio ? ' por ' + d.subio : '') + (d.revisado ? ' · revisado el ' + cuando(d.revisado) + (d.revisor ? ' por ' + d.revisor : '') : '');
      var antes = '';
      if (r.antes && r.antes.length) {
        antes = '<details><summary>Historial (' + r.antes.length + ')</summary><ul>' + r.antes.map(function (a) {
          return '<li>' + esc(a.estado_texto) + ' · subido el ' + esc(cuando(a.subido)) + (a.revisado ? ' · revisado el ' + esc(cuando(a.revisado)) + (a.revisor ? ' por ' + esc(a.revisor) : '') : '')
            + (a.motivo ? ' · «' + esc(a.motivo) + '»' : '') + (a.hojas.length ? ' <a href="#" data-ver="' + a.id + '" data-clave="' + clave + '">Ver</a>' : '') + '</li>';
        }).join('') + '</ul></details>';
      }
      return '<div class="dreq ' + color + '" data-req="' + clave + '" data-estado="' + esc(r.estado) + '">' +
        '<div class="dreq-cab"><b>' + esc(r.nombre) + '</b>' + chip(r.estado) + '</div>' +
        '<div class="dreq-tx">' + esc(r.texto) + '</div>' +
        (r.accion && r.ayuda ? '<div class="dreq-ayuda">' + esc(r.ayuda) + '</div>' : '') +
        '<div class="dreq-ayuda">' + esc(info.join(' · ')) + (hechos ? '<br>' + esc(hechos) : '') + '</div>' +
        '<div class="dreq-acc">' + acc.join('') + '</div>' + antes + '</div>';
    }
    function resumenPersona(p) {
      var s = p.resumen;
      // (fase 2) si puede entrar hoy, con la regla de la caseta (sus documentos y los de su empresa)
      if (p.activo && p.acceso && p.acceso.entra) return '<span class="dchip verde">✔ Puede entrar</span>';
      if (!s.total) return chip('falta').replace('Falta', 'Sin documentos que pedir');
      if (s.completo) return '<span class="dchip verde">Completo</span>' + (p.acceso && !p.acceso.entra ? ' <span class="dchip rojo" title="Faltan documentos de la empresa">Falta lo de la empresa</span>' : '');
      var t = [];
      if (s.corregir) t.push('<span class="dchip rojo">' + s.corregir + ' por corregir</span>');
      if (s.faltan + s.vencidos) t.push('<span class="dchip gris">' + (s.faltan + s.vencidos) + (s.faltan + s.vencidos === 1 ? ' falta' : ' faltan') + '</span>');
      if (s.revision) t.push('<span class="dchip azul">' + s.revision + ' en revisión</span>');
      return t.join(' ');
    }
    /* (fase 2) Su carnet y si la caseta lo deja entrar hoy (la MISMA regla: sus documentos y los de su empresa) */
    function htmlAcceso(p) {
      if (!p.carnet || !p.activo) return '';
      var a = p.acceso || { entra: false, motivos: [], avisos: [] };
      var imp = '<a class="btn sec chico" href="' + urlCarnets([p.carnet]) + '" data-carnet="' + esc(p.carnet) + '">🪪 Imprimir su carnet</a>';
      if (a.entra) return '<div class="dacceso si" data-acceso="si"><b>✔ Puede entrar a la planta</b><span>Su carnet <b>' + esc(p.carnet) + '</b> entra en la caseta.' +
        (a.avisos.length ? ' Vence pronto: ' + esc(a.avisos.join(' · ')) + '.' : '') + '</span>' + imp + '</div>';
      var m = a.motivos.slice(0, 4).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + (a.motivos.length > 4 ? '<li>y ' + (a.motivos.length - 4) + ' más</li>' : '');
      return '<div class="dacceso no" data-acceso="no"><b>⛔ Todavía no entra</b><span>Ya tiene su carnet <b>' + esc(p.carnet) + '</b>, pero en la caseta le niegan la entrada hasta que AVBA apruebe lo que falta:</span>' +
        '<ul>' + m + '</ul>' + imp + '</div>';
    }
    /** carnets.html con esos carnets (la hoja sale lista) */
    function urlCarnets(l) { return 'carnets.html?ids=' + encodeURIComponent(l.join(',')); }
    function htmlPersona(p) {
      var abierta = !!ABIERTAS[p.id];
      var s = p.resumen;
      var pct = s.total ? Math.round(100 * s.cumple / s.total) : 0;
      return '<article class="dper' + (abierta ? ' abierta' : '') + '" data-persona="' + p.id + '">' +
        '<button class="dper-cab" type="button" data-abrir="' + p.id + '" aria-expanded="' + abierta + '">' +
          '<span class="dper-n"><b>' + esc(p.nombre) + '</b><small>' + (p.carnet ? '<span class="dcarnet">' + esc(p.carnet) + '</span> · ' : '') + esc(p.curp) + (p.puesto ? ' · ' + esc(p.puesto) : '') +
          ' · ' + s.cumple + ' de ' + s.total + ' documentos</small><span class="dbarra"><i style="width:' + pct + '%"></i></span></span>' +
          '<span>' + resumenPersona(p) + '</span><span class="flecha" aria-hidden="true">›</span></button>' +
        '<div class="dper-dentro"' + (abierta ? '' : ' hidden') + '>' +
          '<div class="dper-datos">' + (p.nss ? '<span>NSS ' + esc(p.nss) + '</span>' : '') +
            (p.actividades.length ? p.actividades.map(function (a) { return '<span class="etq azul">' + esc(a) + '</span>'; }).join(' ') : '<span>Sin actividades de riesgo</span>') +
            (o.previa ? '' : '<span class="fila"><button class="btn sec chico" type="button" data-editar="' + p.id + '">Editar</button>' +
              (p.activo ? '<button class="btn peligro chico" type="button" data-baja="' + p.id + '">Dar de baja</button>'
                        : '<button class="btn sec chico" type="button" data-alta="' + p.id + '">Reactivar</button>') + '</span>') +
          '</div>' +
          (p.activo ? '' : '<p class="aviso info">Dada de baja el ' + esc(cuando(p.baja)) + (p.baja_por ? ' por ' + esc(p.baja_por) : '') + '. Sus documentos se quedan en el historial; en la caseta, su carnet ya no entra.</p>') +
          htmlAcceso(p) +
          '<div class="dreqs">' + (p.req.length ? p.req.map(function (r) { return htmlReq(r, p); }).join('') : '<p class="dvacio">No se le pide ningún documento.</p>') + '</div>' +
        '</div></article>';
    }
    function pintar(el, d) {
      if (el) EL = el;
      if (d) DATOS = d;
      el = EL; d = DATOS;
      if (!el || !d) return;
      if (d.max_bytes) MAXB = d.max_bytes;
      if (d.max_hojas) MAXH = d.max_hojas;
      if (d.hoy) HOY = d.hoy;
      REQS = {};
      var r = d.resumen || {}, rd = r.documentos || { cumple: 0, total: 0 };
      var activas = d.personas.filter(function (p) { return p.activo; }), bajas = d.personas.filter(function (p) { return !p.activo; });
      var f = FILTRO.trim().toUpperCase();
      var vistas = !f ? activas : activas.filter(function (p) { return (p.nombre + ' ' + p.curp + ' ' + p.puesto + ' ' + (p.carnet || '')).toUpperCase().indexOf(f) >= 0; });
      var carnets = activas.map(function (p) { return p.carnet; }).filter(Boolean);
      el.innerHTML =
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
            (carnets.length ? '<a class="btn sec" id="dper-carnets" href="' + urlCarnets(carnets) + '">🪪 Imprimir carnets (' + carnets.length + ')</a>' : '') + '</div>' +
          (activas.length ? '<p class="dentran" id="dper-entran">' + (r.entran || 0) + ' de ' + activas.length + (activas.length === 1 ? ' persona puede' : ' personas pueden') + ' entrar hoy a la planta' +
            ((r.entran || 0) < activas.length ? ': las demás ya tienen su carnet, pero la caseta les niega la entrada hasta que AVBA apruebe lo que les falta.' : '.') + '</p>' : '') +
          '<div class="dper-lista">' + (vistas.length ? vistas.map(htmlPersona).join('')
            : '<p class="dvacio">' + (activas.length ? 'Nadie coincide con «' + esc(FILTRO) + '».' : 'Todavía no hay personal registrado: toca «+ Registrar persona» para cada persona que va a entrar a la planta.') + '</p>') + '</div>' +
          (bajas.length ? '<details class="dbajas"><summary>Dadas de baja (' + bajas.length + ')</summary>' + bajas.map(htmlPersona).join('') + '</details>' : '') +
        '</section>';
      var q = $('dper-q');
      if (q && document.activeElement !== q && q.dataset.foco) q.focus();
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
      if (t.closest('#dper-nueva')) { formPersona(null); return; }
      var ed = t.closest('[data-editar]');
      if (ed) { formPersona(personaPorId(+ed.getAttribute('data-editar'))); return; }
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

    /* ── Registrar o editar a una persona ── */
    var FP = null;
    function ventanaPersona() {
      if ($('dper-v')) return;
      var w = document.createElement('div');
      w.className = 'dfondo'; w.id = 'dper-v'; w.hidden = true;
      w.innerHTML = '<div class="dventana" role="dialog" aria-modal="true" aria-labelledby="dper-tit">' +
        '<h3 id="dper-tit">Registrar persona</h3><p class="de" id="dper-de"></p>' +
        '<form id="dper-f" autocomplete="off" novalidate>' +
          '<div class="campo"><label for="dper-nombre">Nombre completo</label><input id="dper-nombre" maxlength="150" placeholder="Nombre y apellidos" autocapitalize="characters"></div>' +
          '<div class="campo"><label for="dper-curp">CURP</label><input id="dper-curp" maxlength="18" placeholder="18 caracteres" autocapitalize="characters" spellcheck="false">' +
            '<small id="dper-curp-tx">Se revisa con su último número (el dígito verificador).</small></div>' +
          '<div class="fila"><div class="campo"><label for="dper-nss">NSS (opcional)</label><input id="dper-nss" inputmode="numeric" maxlength="11" placeholder="11 números"></div>' +
            '<div class="campo"><label for="dper-puesto">Puesto (opcional)</label><input id="dper-puesto" maxlength="100" placeholder="Ej. soldador"></div></div>' +
          '<div class="campo" id="dper-c-acts"><span class="dlbl">¿Qué trabajos de riesgo hace? (se le piden sus documentos)</span><div class="dacts" id="dper-acts"></div></div>' +
          '<p class="aviso info" id="dper-fija" hidden>Ya tiene documentos aprobados: su nombre y su CURP los corrige AVBA.</p>' +
          '<div class="aviso mal" id="dper-err" hidden role="alert"></div>' +
          '<div class="fila"><button class="btn" type="submit" id="dper-ok">Guardar</button><button class="btn sec" type="button" id="dper-no">Cancelar</button></div>' +
        '</form></div>';
      document.body.appendChild(w);
      $('dper-no').addEventListener('click', cerrarPersona);
      w.addEventListener('click', function (ev) { if (ev.target === w) cerrarPersona(); });
      $('dper-curp').addEventListener('input', function () {
        var c = this.value.toUpperCase().replace(/\s+/g, ''); if (c !== this.value) this.value = c;
        var tx = $('dper-curp-tx');
        tx.textContent = c.length === 18 ? (curpBien(c) ? '✔ El formato y su último número están bien.' : '✖ Revisa la CURP: no cuadra su último número o su formato.') : 'Se revisa con su último número (el dígito verificador).';
        tx.style.color = c.length === 18 ? (curpBien(c) ? 'var(--verde)' : 'var(--rojo)') : '';
      });
      $('dper-f').addEventListener('submit', function (ev) {
        ev.preventDefault();
        var acts = [].slice.call(document.querySelectorAll('#dper-acts input:checked')).map(function (i) { return i.value; });
        var p = { nombre: $('dper-nombre').value, curp: $('dper-curp').value, nss: $('dper-nss').value, puesto: $('dper-puesto').value, actividades: acts };
        if (FP) p.id = FP.id; else if (o.empresaId) p.empresa_id = o.empresaId();
        $('dper-ok').disabled = true;
        api('DOC_PERSONA_GUARDAR', p).then(function (r) {
          $('dper-ok').disabled = false;
          if (r.status !== 'success') { var e = $('dper-err'); e.textContent = r.message || 'No se pudo guardar.'; e.hidden = false; return; }
          toast(r.message);
          if (r.persona) { ABIERTAS[r.persona.id] = true; PESTANA = 'personal'; }
          cerrarPersona(); o.recargar();
        }).catch(function (e) { $('dper-ok').disabled = false; var x = $('dper-err'); x.textContent = e.message || 'No se pudo conectar.'; x.hidden = false; });
      });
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
      $('dper-err').hidden = true;
      $('dper-v').hidden = false; document.body.classList.add('dv-abierto');
      (fija ? $('dper-nss') : $('dper-nombre')).focus();
    }
    function cerrarPersona() { var w = $('dper-v'); if (w) w.hidden = true; document.body.classList.remove('dv-abierto'); FP = null; }
    function bajaPersona(p, alta) {
      if (!p) return;
      if (!alta && !confirm('¿Dar de baja a ' + p.nombre + '? Ya no trabaja con la empresa: deja de pedírsele documentos (lo que subió se queda en el historial).')) return;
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
          '<div class="campo"><label for="dsub-nota">Nota para la revisión (opcional)</label><textarea id="dsub-nota" maxlength="500"></textarea></div>' +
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
      $('dsub-de').textContent = persona ? 'De ' + persona.nombre + ' · ' + persona.curp : 'De la empresa' + (DATOS && DATOS.empresa ? ' · ' + DATOS.empresa.nombre : '');
      var n = req.nuevo, mot = n && (n.estado === 'O' || n.estado === 'R') ? n.motivo : '';
      $('dsub-motivo').hidden = !mot;
      $('dsub-motivo').textContent = mot ? (n.estado === 'O' ? 'Se observó: ' : 'Se rechazó: ') + mot : '';
      var ay = [req.ayuda, req.vigencia_texto, req.paginas > 1 ? 'Trae ' + hojasTxt(req.paginas) + ': toma una foto de cada una.' : ''].filter(Boolean).join(' · ');
      $('dsub-ayuda').textContent = ay; $('dsub-ayuda').hidden = !ay;
      $('dsub-c-fecha').hidden = req.vigencia === 'V';
      $('dsub-l-fecha').textContent = req.vigencia === 'D' ? 'Fecha del documento (la que dice)' : 'Fecha del documento (opcional)';
      $('dsub-c-vence').hidden = req.vigencia !== 'V';
      $('dsub-fecha').value = ''; $('dsub-vence').value = ''; $('dsub-nota').value = '';
      if (HOY) { $('dsub-fecha').max = HOY; $('dsub-vence').min = HOY; }
      fechaTx();
      $('dsub-prog').hidden = true; err('');
      $('dsub-enviar').disabled = false; $('dsub-enviar').textContent = 'Enviar a revisión';
      $('dsub-foto').disabled = $('dsub-elegir').disabled = false;
      pintarHojas();
      $('dsub').hidden = false; document.body.classList.add('dv-abierto');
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
      if (lista.length > lugar) { err('Son ' + MAXH + ' hojas a lo más: ' + (lugar > 0 ? 'se agregan las primeras ' + lugar + '.' : 'ya no caben más.')); lista = lista.slice(0, Math.max(0, lugar)); }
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
      }).catch(function (e) {
        s.enviando = false;
        $('dsub-enviar').disabled = false;
        if (!s.doc) { $('dsub-foto').disabled = $('dsub-elegir').disabled = false; }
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

    document.addEventListener('click', function (ev) { if (EL && EL.contains(ev.target)) enEl(ev); });
    document.addEventListener('input', function (ev) {
      if (ev.target && ev.target.id === 'dper-q') { FILTRO = ev.target.value; ev.target.dataset.foco = '1'; var pos = ev.target.selectionStart; pintar(); var q = $('dper-q'); if (q) { q.focus(); try { q.setSelectionRange(pos, pos); } catch (e) {} } }
    });
    return { pintar: pintar, subir: subir, ver: ver, chip: chip, hojaUrl: hojaUrl, cuando: cuando, dmy: dmy, esc: esc,
             irA: function (pestana, personaId) { PESTANA = pestana; if (personaId) ABIERTAS[personaId] = true; pintar(); },
             reqDe: function (personaId, tipoId) { return REQS[(personaId || 0) + ':' + tipoId] || null; } };
  }
  window.CA_DOC = { iniciar: iniciar, ESTADO: ESTADO };
})();
