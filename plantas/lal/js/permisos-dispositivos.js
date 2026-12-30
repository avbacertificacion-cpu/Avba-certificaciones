/* AVBA Control de Accesos — «📱 Permisos de dispositivos electrónicos»: buscar a la persona, ver sus permisos, agregarle uno y quitarlo.
   Un solo código para dos páginas (cuidado 47 de CLAUDE.md):
     · cargar-base.html — el AUXILIAR de CDU (cuidado 30): sólo a quien está en la base; quita los suyos de sus primeras horas; no ve las
       fotos; con «Cargar permisos desde Excel».
     · dispositivos.html — la cuenta de PERMISOS DE DISPOSITIVOS ELECTRÓNICOS (perfil DISPOSITIVOS, en las dos plantas): quita cualquier
       permiso de un dispositivo electrónico, ve sus fotos y, en ATC, también le da permisos a un ID que no está en la base.
   El servidor decide (PERMISOS_PERSONA responde tipos, quita_todos, ve_fotos, fuera_base_ok y carnet; PERMISO_AGREGAR y PERMISO_QUITAR
   revisan todo otra vez): la página sólo lo enseña.

   La página pone <div data-permisos="tarjeta"></div> (y, con la lista de Excel, <div data-permisos="excel"></div>), carga
   css/permisos-dispositivos.css y llama
     CA_PERMISOS_DISP.iniciar({ get, post, postForm, toast, abrirV, cerrarV, token, excel, uid })
   get(accion, q) / post(accion, payload) / postForm(formData): las de la página (con su sesión); toast(texto, error); abrirV/cerrarV(id):
   sus ventanas (sólo con excel); token(): el de la sesión (las fotos de descargar.php); excel: con «Cargar permisos desde Excel»; uid: las
   letras del uid de cada permiso nuevo («aux», «dsp»). Responde { abrirPersona(codigo) }.
   Los ids de siempre (#c-perm, #pa-*, #pi-*): las pruebas los usan. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var ICONO = { CELULAR: '📱', COMPUTADORA: '💻', RADIO: '📻', OTRO: '🔌', HERRAMIENTA: '🔧', MOCHILA: '🎒' };
  var CORTO = { CELULAR: 'Celular', COMPUTADORA: 'Computadora o tablet', RADIO: 'Radio', OTRO: 'Otro dispositivo electrónico',
                HERRAMIENTA: 'Herramienta o material', MOCHILA: 'Mochila' };
  var AYUDA = {
    CELULAR: ['Marca, modelo e IMEI (o número de serie)', 'Ej. Samsung A54, IMEI 351234567890123'],
    COMPUTADORA: ['Marca, modelo y número de serie', 'Ej. laptop Dell Latitude 5420, serie 7XK2Q53'],
    RADIO: ['Marca, modelo y número de serie', 'Ej. radio Motorola DEP450, serie 481TRK1234'],
    OTRO: ['¿Qué es? Marca, modelo y número de serie (obligatorio)', 'Ej. bocina bluetooth JBL Flip 6, serie TL1234']
  };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fecha(s) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ''); return m ? m[3] + '/' + m[2] + '/' + m[1] : String(s || ''); }
  function fechaHora(s) { var m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(s || ''); return m ? fecha(s) + ' ' + m[4] + ':' + m[5] : fecha(s); }
  function sinRed(e) { return (e && e.message && !/fetch|network|load failed/i.test(e.message)) ? e.message : 'No hay conexión con el servidor. Revisa el internet e inténtalo de nuevo.'; }
  /** Lo escrito, si es un ID (sólo números o el carnet con sus letras: «AVBA-0001»): sus números; si no, ''. */
  function idDe(q) {
    var s = String(q || '').replace(/[\s-]/g, '').replace(/^[A-Za-z]+(?=\d+$)/, '');
    return /^\d{1,12}$/.test(s) && /[1-9]/.test(s) ? s : '';
  }
  function claveNum(c) { return String(c || '').replace(/\D+/g, '').replace(/^0+(?=.)/, ''); }
  function idMostrado(s) { return /^\d{1,4}$/.test(s) ? ('0000' + s).slice(-5) : s; }

  function tarjeta(excel) {
    return '<div class="card" id="c-perm">' +
      '<h2>📱 Permisos de dispositivos electrónicos</h2>' +
      '<p class="pa-txt" id="pa-intro"></p>' +
      '<input type="search" class="pa-q" id="pa-q" autocomplete="off" enterkeyhint="search" aria-controls="pa-lista">' +
      '<div class="aviso" id="pa-msg" hidden role="status" style="margin:10px 0 0"></div>' +
      '<div class="pa-lista" id="pa-lista" hidden></div>' +
      '<div class="pa-persona" id="pa-persona" hidden>' +
        '<div class="pa-cab">' +
          '<div><div class="pa-carnet" id="pa-carnet"></div><div class="pa-nombre" id="pa-nombre"></div><div class="pa-emp" id="pa-empresa"></div></div>' +
          '<button class="btn sec chico" type="button" id="pa-otra">Buscar otra persona</button>' +
        '</div>' +
        '<div class="pa-aviso-fuera" id="pa-fuera" hidden></div>' +
        '<h3 class="pa-h3" id="pa-tit-perm">Permisos vigentes</h3>' +
        '<div id="pa-permisos"></div>' +
        '<button class="btn pa-grande" type="button" id="pa-nuevo">+ Agregar permiso</button>' +
        '<form class="pa-form" id="pa-form" hidden autocomplete="off">' +
          '<div class="aviso mal" id="pa-err" hidden role="alert"></div>' +
          '<div class="pa-etq" id="pa-tipos-l">¿Qué equipo es?</div>' +
          '<div class="pa-tipos" id="pa-tipos" role="radiogroup" aria-labelledby="pa-tipos-l"></div>' +
          '<div class="campo"><label for="pa-detalle" id="pa-detalle-l">Marca, modelo y número de serie o IMEI</label>' +
            '<textarea id="pa-detalle" maxlength="500" rows="3" placeholder="Ej. Samsung A54, IMEI 351234567890123"></textarea></div>' +
          '<div class="fila">' +
            '<div class="campo"><label for="pa-foto-equipo">Foto del equipo (opcional)</label>' +
              '<input type="file" id="pa-foto-equipo" accept="image/*"><img class="previa" id="pa-previa-equipo" alt="Foto del equipo" hidden></div>' +
            '<div class="campo"><label for="pa-foto">Foto del pase o resguardo (opcional)</label>' +
              '<input type="file" id="pa-foto" accept="image/*"><img class="previa" id="pa-previa" alt="Foto del pase" hidden></div>' +
          '</div>' +
          '<div class="campo" style="max-width:240px"><label for="pa-vigencia">Vigente hasta (opcional)</label><input type="date" id="pa-vigencia"></div>' +
          '<p class="pa-nota" id="pa-nota"></p>' +
          '<div class="fila"><button class="btn" type="submit" id="pa-guardar">Guardar permiso</button><button class="btn sec" type="button" id="pa-cancelar">Cancelar</button></div>' +
        '</form>' +
      '</div>' +
      (excel ? '<div class="pa-pie"><button class="btn sec chico" type="button" id="b-pa-imp">Cargar permisos desde Excel</button></div>' : '') +
    '</div>';
  }
  // «Cargar permisos desde Excel» (sólo el auxiliar): la misma revisión de «Cargar permisos» de Personal y permisos
  var VENTANA_EXCEL =
    '<div class="fondo" id="v-pa-imp" hidden>' +
      '<div class="ventana" role="dialog" aria-modal="true" aria-labelledby="pi-tit">' +
        '<button class="cerrar" type="button" data-cerrar aria-label="Cerrar">×</button>' +
        '<h2 id="pi-tit">Cargar permisos desde Excel</h2>' +
        '<p class="pa-txt">Una lista de equipos ya autorizados: un renglón por equipo con el <b>carnet</b> de la persona, su <b>nombre</b> (se revisa que el carnet ' +
          'sea de ella), el <b>tipo de equipo</b>, marca, modelo y <b>número de serie</b>; la <b>vigencia</b> y una <b>referencia</b> (folio, quién autorizó) ' +
          'son opcionales. Sólo dispositivos electrónicos: celular, computadora o tablet, radio u otro. Primero se revisa; nada cambia hasta que tocas ' +
          '«Guardar permisos». Un equipo que la persona ya tiene (el mismo número de serie) no se repite.</p>' +
        '<div class="campo" style="margin-top:12px"><label for="pi-archivo">Archivo</label>' +
          '<input type="file" id="pi-archivo" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"></div>' +
        '<div class="aviso" id="pi-msg" hidden role="status"></div>' +
        '<div id="pi-res" hidden><div class="resumen-imp" id="pi-cuenta"></div><div id="pi-detalle"></div></div>' +
        '<div class="fila" style="margin-top:12px"><button class="btn" type="button" id="pi-aplicar" hidden>Guardar permisos</button></div>' +
      '</div>' +
    '</div>';
  // La foto en grande (el pase o el equipo)
  var VISOR =
    '<div class="pa-visor" id="pa-visor" hidden role="dialog" aria-modal="true" aria-labelledby="pa-visor-tx">' +
      '<img id="pa-visor-img" alt="Foto del permiso">' +
      '<div class="pa-visor-tx" id="pa-visor-tx"></div>' +
      '<button class="btn sec" type="button" id="pa-visor-cerrar">Cerrar</button>' +
    '</div>';

  function poner(sel, html) { var el = document.querySelector(sel); if (el) el.outerHTML = html; return !!el; }

  function iniciar(o) {
    o = o || {};
    if (!poner('[data-permisos="tarjeta"]', tarjeta(!!o.excel))) return null;
    if (o.excel) poner('[data-permisos="excel"]', VENTANA_EXCEL);
    document.body.insertAdjacentHTML('beforeend', VISOR);
    var toast = o.toast || function () {};
    var prefijoUid = /^[a-z]{2,8}$/.test(o.uid || '') ? o.uid : 'pa';

    // Lo que esta cuenta puede hacer (lo dice el servidor en cada respuesta; mientras, lo de la planta: CDU con carnet)
    var CFG = { carnet: !!(window.CA_PLANTA && CA_PLANTA.lector === 'qr'), tipos: { CELULAR: 1, COMPUTADORA: 1, RADIO: 1, OTRO: 1 },
                horas: 18, quitaTodos: false, veFotos: false, fueraOk: false };
    var PA = { n: 0, t: 0, persona: null, pase: null, equipo: null };
    function textos() {
      $('pa-intro').textContent = 'Celular, computadora o tablet, radio u otro dispositivo electrónico. La caseta los ve al leer ' +
        (CFG.carnet ? 'el carnet' : 'la credencial') + ' de la persona.';
      $('pa-q').placeholder = CFG.carnet ? 'Número del carnet o nombre de la persona' : 'ID de la credencial o nombre de la persona';
      $('pa-q').setAttribute('aria-label', CFG.carnet ? 'Buscar a la persona por el número de su carnet o su nombre' : 'Buscar a la persona por el ID de su credencial o su nombre');
      $('pa-nota').innerHTML = 'Con los datos o con una foto basta; mejor las dos cosas. ' + (CFG.quitaTodos ? 'Si te equivocas, lo quitas con «Quitar».'
        : 'Si te equivocas, lo puedes quitar en las primeras <span id="pa-horas">' + esc(CFG.horas) + '</span> horas.');
    }
    function aplicarCfg(r) {
      if (!r) return;
      if (r.tipos) CFG.tipos = r.tipos;
      if (r.horas_quitar) CFG.horas = r.horas_quitar;
      if (typeof r.carnet === 'boolean') CFG.carnet = r.carnet;
      if ('quita_todos' in r) CFG.quitaTodos = !!r.quita_todos;
      if ('ve_fotos' in r) CFG.veFotos = !!r.ve_fotos;
      if ('fuera_base_ok' in r) CFG.fueraOk = !!r.fuera_base_ok;
      textos();
    }
    textos();
    o.get('PERMISOS_PERSONA', {}).then(aplicarCfg).catch(function () {});
    function msgPa(t, tipo) { var m = $('pa-msg'); m.innerHTML = t || ''; m.className = 'aviso ' + (tipo || 'info'); m.hidden = !t; }

    /* ── Buscar: mientras se escribe (desde 2 letras o un número), las coincidencias; Enter con una sola (o con el ID exacto), la abre ── */
    $('pa-q').addEventListener('input', function () {
      clearTimeout(PA.t);
      var q = this.value.trim();
      if (q.length < 2 && !/\d/.test(q)) { PA.n++; $('pa-lista').hidden = true; msgPa(''); return; }
      PA.t = setTimeout(function () { buscarPa(q, false); }, 250);
    });
    $('pa-q').addEventListener('keydown', function (ev) {
      if (ev.key !== 'Enter') return;
      ev.preventDefault(); clearTimeout(PA.t);
      var q = this.value.trim(); if (q) buscarPa(q, true);
    });
    function buscarPa(q, enter) {
      var n = ++PA.n;
      msgPa(''); $('pa-lista').hidden = false; $('pa-lista').innerHTML = '<p class="pa-nada">Buscando…</p>';
      o.get('PERMISOS_PERSONA', { q: q }).then(function (r) {
        if (n !== PA.n) return;
        if (!r || r.status !== 'success') { $('pa-lista').hidden = true; msgPa(esc((r && r.message) || 'No se pudo buscar.'), 'mal'); return; }
        aplicarCfg(r);
        var ps = r.personas || [], id = idDe(q);
        var exacto = id ? ps.filter(function (p) { return claveNum(p.codigo) === claveNum(id); })[0] : null;
        // (ATC) Un ID que no está en la base: también se le dan permisos (la caseta los ve al leer esa credencial)
        var fuera = CFG.fueraOk && id && !exacto && !/[A-Za-z]/.test(q) ? idMostrado(id) : '';
        if (enter) {
          // Con un número escrito, Enter sólo abre ese ID exacto (no a otra persona cuyo número lo contiene: «287» no es el 02870)
          if (exacto) { abrirPersona(exacto.codigo); return; }
          if (!id && ps.length === 1) { abrirPersona(ps[0].codigo); return; }
          if (fuera && !ps.length) { abrirPersona(fuera); return; }
        }
        var btnFuera = fuera ? '<button class="pa-op fuera" type="button" data-codigo="' + esc(fuera) + '"><b>ID ' + esc(fuera) + '</b>Ver o agregar sus permisos' +
          '<small>No está en la base del personal: puedes darle un permiso sin agregarlo. La caseta lo ve al leer su credencial.</small></button>' : '';
        if (!ps.length) {
          $('pa-lista').innerHTML = '<p class="pa-nada">Nadie en la base del personal con «' + esc(q) + '». ' +
            (CFG.carnet ? 'Revisa el número del carnet o escribe parte de su nombre.' : 'Revisa el ID o escribe parte de su nombre.') + '</p>' + btnFuera;
          return;
        }
        $('pa-lista').innerHTML = btnFuera + ps.map(function (p) {
          return '<button class="pa-op" type="button" data-codigo="' + esc(p.codigo) + '"><b>' + esc(p.codigo) + '</b>' + esc(p.nombre) +
                 (p.empresa ? '<small>' + esc(p.empresa) + '</small>' : '') + '</button>';
        }).join('') + (r.total > ps.length ? '<p class="pa-nada">Y ' + (r.total - ps.length) + ' más: escribe más de su nombre o ' +
          (CFG.carnet ? 'el número de su carnet' : 'su ID') + '.</p>' : '');
      }).catch(function (e) { if (n === PA.n) { $('pa-lista').hidden = true; msgPa(esc(sinRed(e)), 'mal'); } });
    }
    $('pa-lista').addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-codigo]'); if (b) abrirPersona(b.getAttribute('data-codigo'));
    });

    /* ── La persona (o el ID que no está en la base) con sus permisos vigentes ── */
    function abrirPersona(codigo) {
      var n = ++PA.n;
      $('pa-lista').hidden = true; msgPa('');
      $('pa-persona').classList.add('cargando');
      return o.get('PERMISOS_PERSONA', { codigo: codigo }).then(function (r) {
        if (n !== PA.n) return;
        $('pa-persona').classList.remove('cargando');
        aplicarCfg(r);
        var per = r && r.status === 'success' ? (r.persona || (r.fuera_base ? { clave: r.clave, codigo: r.codigo, carnet: 'ID ' + r.codigo, nombre: '', empresa: '', cargo: '', fuera: true } : null)) : null;
        if (!per) { $('pa-persona').hidden = true; PA.persona = null; msgPa(esc((r && r.message) || 'No se encontró a esa persona.'), 'mal'); return; }
        var cambio = !PA.persona || PA.persona.clave !== per.clave;
        PA.persona = per;
        $('pa-carnet').textContent = per.carnet || per.codigo;
        $('pa-nombre').textContent = per.nombre || ''; $('pa-nombre').hidden = !per.nombre;
        $('pa-empresa').textContent = [per.empresa, per.cargo].filter(Boolean).join(' · ');
        $('pa-fuera').textContent = 'Este ID no está en la base del personal. El permiso se guarda con este ID: la caseta lo ve al leer su credencial y, si después ' +
          'llega en el Excel de la base, se queda con la persona.';
        $('pa-fuera').hidden = !per.fuera;
        $('pa-persona').classList.toggle('fuera', !!per.fuera);
        pintarPermisosPa(r.permisos || []);
        $('pa-persona').hidden = false;
        if (cambio) cerrarFormPa();
        if (cambio) $('pa-persona').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }).catch(function (e) { if (n === PA.n) { $('pa-persona').classList.remove('cargando'); msgPa(esc(sinRed(e)), 'mal'); } });
    }
    function urlFoto(id, equipo, mini) {
      return 'descargar.php?tipo=permiso_foto&id=' + encodeURIComponent(id) + (equipo ? '&que=equipo' : '') + (mini ? '&m=1' : '') +
             '&token=' + encodeURIComponent(CA_LLAVE(o.token ? o.token() : ''));
    }
    function botonFoto(x, equipo, que) {
      return '<button class="pa-mini" type="button" data-ver-foto="' + x.id + '" data-equipo="' + (equipo ? 1 : 0) + '" data-que="' + esc(que) + '" aria-label="Ver la foto ' +
        (equipo ? 'del equipo' : 'del pase o resguardo') + '"><img src="' + esc(urlFoto(x.id, equipo, true)) + '" alt="" loading="lazy">' + (equipo ? 'Equipo' : 'Pase') + '</button>';
    }
    function pintarPermisosPa(lista) {
      $('pa-tit-perm').textContent = lista.length ? 'Permisos vigentes (' + lista.length + ')' : 'Permisos vigentes';
      $('pa-permisos').innerHTML = lista.length ? lista.map(function (x) {
        var t = (x.tipos || [])[0] || 'OTRO';
        var nombres = (x.tipos || []).map(function (k) { return CORTO[k] || k; }).join(' y ');
        var verFotos = CFG.veFotos && (x.con_foto || x.con_foto_equipo);
        var fotos = verFotos ? '' : x.con_foto && x.con_foto_equipo ? 'con foto del pase y del equipo' : x.con_foto ? 'con foto del pase' : x.con_foto_equipo ? 'con foto del equipo' : '';
        return '<div class="pa-pm' + (x.vencido ? ' venc' : '') + '" data-pm="' + x.id + '"><div class="ic" aria-hidden="true">' + (ICONO[t] || '📄') + '</div><div class="d">' +
          '<b>' + esc(nombres) + '</b>' + (x.detalle ? '<div>' + esc(x.detalle) + '</div>' : '') +
          '<div class="m vig">' + (x.vigencia ? (x.vencido ? 'VENCIDO el ' : 'Vigente hasta el ') + esc(fecha(x.vigencia)) : 'Sin fecha de vencimiento') + '</div>' +
          '<div class="m">Agregado el ' + esc(fechaHora(x.creado)) + (x.por ? ' por ' + esc(x.por) : '') +
            (x.origen === 'caseta' ? ' (en la caseta)' : x.origen === 'excel' ? ' (lista de Excel)' : x.origen === 'auxiliar' ? ' (auxiliar)'
             : x.origen === 'dispositivos' ? ' (permisos de dispositivos)' : '') + (fotos ? ' · ' + fotos : '') + '</div>' +
          (verFotos ? '<div class="pa-fotos">' + (x.con_foto_equipo ? botonFoto(x, true, nombres) : '') + (x.con_foto ? botonFoto(x, false, nombres) : '') + '</div>' : '') +
          '</div>' + (x.puede_quitar ? '<button class="btn peligro chico" type="button" data-quitar-pa="' + x.id + '">Quitar</button>' : '') + '</div>';
      }).join('') : '<p class="pa-sin">Todavía no tiene permisos de equipos.</p>';
    }
    $('pa-permisos').addEventListener('click', function (ev) {
      var f = ev.target.closest('[data-ver-foto]');
      if (f) { verFoto(f.getAttribute('data-ver-foto'), f.getAttribute('data-equipo') === '1', f.getAttribute('data-que')); return; }
      var b = ev.target.closest('[data-quitar-pa]'); if (!b || !PA.persona) return;
      var caja = b.closest('.pa-pm'), que = caja.querySelector('b').textContent;
      var de = PA.persona.fuera ? 'del ID ' + PA.persona.codigo : 'de ' + PA.persona.nombre + ' (' + (PA.persona.carnet || PA.persona.codigo) + ')';
      if (!confirm('¿Quitar el permiso de «' + que + '» ' + de + '?\n\nLa caseta deja de verlo en menos de un minuto.')) return;
      b.disabled = true;
      o.post('PERMISO_QUITAR', { id: Number(b.getAttribute('data-quitar-pa')) }).then(function (r) {
        if (r && r.status === 'success') { toast(r.message || 'Se quitó el permiso.'); abrirPersona(PA.persona.codigo); }
        else { b.disabled = false; toast((r && r.message) || 'No se pudo quitar.', true); }
      }).catch(function (e) { b.disabled = false; toast(sinRed(e), true); });
    });
    $('pa-otra').addEventListener('click', function () {
      PA.n++; PA.persona = null; $('pa-persona').hidden = true; cerrarFormPa(); msgPa('');
      $('pa-q').value = ''; $('pa-lista').hidden = true; $('pa-q').focus();
    });

    /* ── La foto en grande ── */
    function verFoto(id, equipo, que) {
      $('pa-visor-img').src = urlFoto(id, equipo, false);
      $('pa-visor-tx').textContent = (equipo ? 'Foto del equipo' : 'Foto del pase o resguardo') + (que ? ' · ' + que : '');
      $('pa-visor').hidden = false; document.body.style.overflow = 'hidden';
      $('pa-visor-cerrar').focus();
    }
    function cerrarVisor() {
      if ($('pa-visor').hidden) return;
      $('pa-visor').hidden = true; $('pa-visor-img').removeAttribute('src');
      if (!document.querySelectorAll('.fondo:not([hidden])').length) document.body.style.overflow = '';
    }
    $('pa-visor').addEventListener('click', function (ev) { if (ev.target === $('pa-visor') || ev.target.closest('#pa-visor-cerrar')) cerrarVisor(); });
    document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && !$('pa-visor').hidden) { ev.stopImmediatePropagation(); cerrarVisor(); } }, true);

    /* ── El formulario: el tipo (los que da esta cuenta), los datos, las fotos (opcionales) y la vigencia ── */
    function pintarTiposPa() {
      var orden = ['CELULAR', 'COMPUTADORA', 'RADIO', 'MOCHILA', 'HERRAMIENTA', 'OTRO'];
      $('pa-tipos').innerHTML = orden.filter(function (k) { return CFG.tipos && CFG.tipos[k]; }).map(function (k) {
        return '<label><input type="radio" name="pa-tipo" value="' + k + '"><span class="e" aria-hidden="true">' + ICONO[k] + '</span>' + esc(CORTO[k] || k) + '</label>';
      }).join('');
    }
    $('pa-tipos').addEventListener('change', function () {
      var t = (document.querySelector('input[name="pa-tipo"]:checked') || {}).value || '', a = AYUDA[t] || AYUDA.CELULAR;
      $('pa-detalle-l').textContent = a[0]; $('pa-detalle').placeholder = a[1]; $('pa-err').hidden = true;
    });
    function cerrarFormPa() {
      $('pa-form').hidden = true; $('pa-nuevo').hidden = false; $('pa-form').reset(); $('pa-err').hidden = true;
      PA.pase = null; PA.equipo = null; $('pa-previa').hidden = true; $('pa-previa-equipo').hidden = true;
    }
    $('pa-nuevo').addEventListener('click', function () {
      pintarTiposPa(); $('pa-form').hidden = false; $('pa-nuevo').hidden = true;
      $('pa-detalle-l').textContent = AYUDA.CELULAR[0]; $('pa-detalle').placeholder = AYUDA.CELULAR[1];
      $('pa-form').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
    $('pa-cancelar').addEventListener('click', cerrarFormPa);
    /** Foto más ligera: hasta 1400 px, JPEG (como en Personal y permisos). */
    function achicar(archivo) {
      return new Promise(function (ok, mal) {
        var url = URL.createObjectURL(archivo), img = new Image();
        img.onload = function () {
          var k = Math.min(1, 1400 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
          c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          URL.revokeObjectURL(url);
          c.toBlob(function (b) { b ? ok(b) : mal(new Error('No se pudo procesar la foto.')); }, 'image/jpeg', 0.82);
        };
        img.onerror = function () { URL.revokeObjectURL(url); mal(new Error('El archivo no es una foto.')); };
        img.src = url;
      });
    }
    [['pa-foto', 'pa-previa', 'pase'], ['pa-foto-equipo', 'pa-previa-equipo', 'equipo']].forEach(function (x) {
      $(x[0]).addEventListener('change', function () {
        var f = this.files[0]; PA[x[2]] = null; $(x[1]).hidden = true;
        if (!f) return;
        achicar(f).then(function (b) { PA[x[2]] = b; $(x[1]).src = URL.createObjectURL(b); $(x[1]).hidden = false; })
          .catch(function (e) { $('pa-err').textContent = e.message; $('pa-err').hidden = false; });
      });
    });
    $('pa-form').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var err = function (m) { $('pa-err').textContent = m; $('pa-err').hidden = false; $('pa-err').scrollIntoView({ block: 'nearest' }); };
      if (!PA.persona) return err('Primero busca a la persona.');
      var tipo = (document.querySelector('input[name="pa-tipo"]:checked') || {}).value || '';
      var det = $('pa-detalle').value.trim();
      if (!tipo) return err('Elige qué equipo es: celular, computadora o tablet, radio u otro dispositivo electrónico.');
      if (tipo === 'OTRO' && !det) return err('Para «Otro dispositivo electrónico» escribe qué es (marca, modelo y número de serie).');
      if (!det && !PA.pase && !PA.equipo) return err('Escribe los datos del equipo (marca, modelo y número de serie) o agrega una foto.');
      var fd = new FormData();
      fd.append('action', 'PERMISO_AGREGAR'); fd.append('codigo', PA.persona.codigo); fd.append('tipos', tipo);
      fd.append('detalle', det); fd.append('vigencia', $('pa-vigencia').value || '');
      fd.append('uid', prefijoUid + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10));
      if (PA.pase) fd.append('foto', PA.pase, 'pase.jpg');
      if (PA.equipo) fd.append('foto_equipo', PA.equipo, 'equipo.jpg');
      $('pa-guardar').disabled = true; $('pa-err').hidden = true;
      o.postForm(fd).then(function (r) {
        $('pa-guardar').disabled = false;
        if (!r || r.status !== 'success') return err((r && r.message) || 'No se pudo guardar.');
        toast((r.message || 'Permiso guardado.') + ' La caseta lo ve en menos de un minuto.');
        cerrarFormPa(); abrirPersona(PA.persona.codigo);
      }).catch(function (e) { $('pa-guardar').disabled = false; err(sinRed(e)); });
    });

    /* ── «Cargar permisos desde Excel» (sólo el auxiliar): la misma revisión de Personal y permisos; el servidor sólo le carga los
       dispositivos electrónicos ── */
    if (o.excel && $('v-pa-imp')) {
      var pi = null;
      var msgPi = function (t, tipo) { $('pi-msg').innerHTML = t || ''; $('pi-msg').className = 'aviso ' + (tipo || 'info'); $('pi-msg').hidden = !t; };
      $('b-pa-imp').addEventListener('click', function () {
        $('pi-archivo').value = ''; msgPi(''); $('pi-res').hidden = true; $('pi-aplicar').hidden = true; pi = null; o.abrirV('v-pa-imp');
      });
      $('v-pa-imp').addEventListener('click', function (ev) { if (ev.target === $('v-pa-imp') || ev.target.closest('[data-cerrar]')) o.cerrarV('v-pa-imp'); });
      $('pi-archivo').addEventListener('change', function () { pi = null; $('pi-res').hidden = true; $('pi-aplicar').hidden = true; if (this.files[0]) enviarPi('revisar'); });
      var enviarPi = function (modo) {
        var f = $('pi-archivo').files[0];
        if (!f) { msgPi('Elige el archivo de Excel.', 'mal'); return; }
        var fd = new FormData();
        fd.append('action', 'PERMISOS_IMPORTAR'); fd.append('modo', modo); fd.append('archivo', f, f.name);
        $('pi-aplicar').disabled = true;
        msgPi(modo === 'aplicar' ? 'Guardando los permisos…' : 'Revisando el archivo…');
        o.postForm(fd).then(function (r) {
          $('pi-aplicar').disabled = false;
          if (r && r.muestra) { pi = r; pintarPi(r); }
          if (!r || r.status !== 'success') { msgPi(esc((r && r.message) || 'No se pudo leer el archivo.'), 'mal'); $('pi-aplicar').hidden = true; return; }
          if (r.aplicado) {
            msgPi(esc(r.message), 'bien'); $('pi-aplicar').hidden = true; $('pi-archivo').value = '';
            if (PA.persona) abrirPersona(PA.persona.codigo);
            return;
          }
          msgPi(r.permisos ? 'Revisa la lista. Si está bien, toca «Guardar permisos».' : 'No hay permisos nuevos que guardar.');
          $('pi-aplicar').hidden = !r.permisos;
        }).catch(function (e) { $('pi-aplicar').disabled = false; msgPi(esc(sinRed(e)), 'mal'); });
      };
      $('pi-aplicar').addEventListener('click', function () {
        if (!pi || !confirm('¿Guardar ' + pi.permisos + (pi.permisos === 1 ? ' permiso' : ' permisos') + ' para ' + pi.personas + (pi.personas === 1 ? ' persona' : ' personas') + '?')) return;
        enviarPi('aplicar');
      });
      var pintarPi = function (r) {
        $('pi-res').hidden = false;
        $('pi-cuenta').innerHTML = '<div><b>' + r.permisos + '</b>' + (r.permisos === 1 ? 'permiso nuevo' : 'permisos nuevos') + '</div><div><b>' + r.personas + '</b>' +
          (r.personas === 1 ? 'persona' : 'personas') + '</div>' +
          (r.ya_tienen ? '<div><b>' + r.ya_tienen + '</b>ya los tenían</div>' : '') +
          (r.repetidos ? '<div><b>' + r.repetidos + '</b>repetidos en el archivo</div>' : '') +
          (r.total_problemas ? '<div><b>' + r.total_problemas + '</b>' + (r.total_problemas === 1 ? 'renglón que no se carga' : 'renglones que no se cargan') + '</div>' : '');
        var h = '';
        if (r.problemas && r.problemas.length) {
          h += '<h3>Renglones que no se van a cargar</h3><ul class="pi-l" id="pi-problemas">' + r.problemas.map(function (x) {
            return '<li class="mal"><b>Renglón ' + esc(x.renglon) + '</b> · ' + esc(x.motivo) + (x.texto ? '<div class="m">' + esc(x.texto) + '</div>' : '') + '</li>';
          }).join('') + '</ul>' + (r.total_problemas > r.problemas.length ? '<p class="pa-nada">Y ' + (r.total_problemas - r.problemas.length) + ' más.</p>' : '');
        }
        if (r.muestra && r.muestra.length) {
          h += '<h3>Así se van a guardar</h3><ul class="pi-l" id="pi-muestra">' + r.muestra.map(function (x) {
            return '<li>' + (ICONO[x.tipo] || '📄') + ' <b>' + esc(x.carnet || x.codigo) + '</b> ' + esc(x.nombre) + '<div>' + esc(CORTO[x.tipo] || x.tipo) + ' · ' + esc(x.detalle) + '</div>' +
                   '<div class="m">' + (x.vigencia ? 'Vigente hasta el ' + esc(fecha(x.vigencia)) : 'Sin vencimiento') + ' · renglón ' + esc(x.renglon) + '</div></li>';
          }).join('') + '</ul>' + (r.permisos > r.muestra.length ? '<p class="pa-nada">Y ' + (r.permisos - r.muestra.length) + ' más.</p>' : '');
        }
        $('pi-detalle').innerHTML = h;
      };
    }
    return { abrirPersona: abrirPersona };
  }

  window.CA_PERMISOS_DISP = { iniciar: iniciar };
})();
