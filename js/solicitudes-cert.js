/**
 * AVBA — Solicitudes de certificación.
 *
 * Dos caras del mismo expediente:
 *   · Calidad las recibe y las trabaja        → SolicitudesCert.montarBandeja()
 *   · El cliente las pide desde su portal     → SolicitudesCert.pedir() / misSolicitudes()
 *
 * Están en un solo archivo porque comparten el vocabulario —estados, colores y
 * cómo se lee un renglón—, y tenerlo en dos sitios garantizaba que al cambiar
 * un estado una de las dos pantallas se quedara diciendo otra cosa.
 *
 * Aspecto: la capa común (css/avba-ui.css: avba-badge, avba-btn, avba-input,
 * avba-modal…) y sus ventanas (js/movil.js: avbaDialogo, avbaAviso). Si la
 * pantalla no cargó js/movil.js se usan las ventanas nativas de siempre.
 */
(function (global) {
  'use strict';

  // [texto, color, fondo, estado de la paleta (avba-estado-*), ícono].
  // Los tres primeros siguen en su lugar para quien ya los leía así.
  const ESTADOS = {
    ENVIADA:     ['Enviada',     '#185FA5', '#E8F1FB', 'info',    'send'],
    EN_REVISION: ['En revisión', '#8A5300', '#FFF2D9', 'warn',    'search'],
    PROGRAMADA:  ['Programada',  '#1D6B35', '#E6F4EA', 'ok',      'calendar'],
    ATENDIDA:    ['Atendida',    '#475569', '#EEF1F5', 'neutral', 'circle-check'],
    RECHAZADA:   ['Rechazada',   '#A32D2D', '#FCEBEB', 'bad',     'circle-x'],
    CANCELADA:   ['Cancelada',   '#475569', '#EEF1F5', 'neutral', 'ban'],
  };

  // También el apóstrofo: un texto que acaba dentro de un atributo entre
  // comillas simples (o de un manejador) no debe poder cerrarlo.
  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }

  // Un enlace guardado sólo se abre si es una ruta del sitio o http(s): un
  // 'javascript:' en la URL de un documento no debe ejecutarse al hacer clic.
  // El esquema se revisa sin espacios, tabuladores, saltos de línea ni
  // caracteres de control, porque el navegador los ignora al leer la URL
  // ('java\nscript:' o '\x01javascript:' también son javascript:). Las rutas
  // relativas (descargar.php?…) se dejan: la app las manda a su servidor.
  function urlSegura(u) {
    const t = String(u ?? '').trim();
    const esquema = t.replace(/[\u0000-\u0020\u007F]/g, '');
    return t && (!/^[a-z][a-z0-9+.\-]*:/i.test(esquema) || /^https?:/i.test(esquema)) ? t : '';
  }

  // Ícono de la capa (assets/iconos): decorativo, el texto de al lado lo dice.
  function ico(nombre) {
    return '<span class="ico ico-' + nombre + '" aria-hidden="true"></span>';
  }

  function pastilla(estado) {
    const e = ESTADOS[estado] || [estado, '#475569', '#EEF1F5', 'neutral', ''];
    return '<span class="avba-badge avba-estado-' + e[3] + '">' + (e[4] ? ico(e[4]) : '') + esc(e[0]) + '</span>';
  }

  // Aviso de la capa; sin js/movil.js, el alert() de siempre.
  function aviso(mensaje, op) {
    if (typeof global.avbaAviso === 'function') return global.avbaAviso(mensaje, op);
    alert(mensaje);
    return Promise.resolve();
  }

  async function pedirApi(api, action, payload) {
    const res = await fetch(api, { method: 'POST', body: JSON.stringify({ action, payload: payload || {} }) });
    return res.json();
  }

  /* Estilos propios de la bandeja y del panel de documentos. Van aquí y no en
     la hoja de cada pantalla porque el marcado también es de este archivo.
     Sin gap en flex (WebView de Android ~80): los espacios son márgenes. */
  function asegurarEstilos() {
    if (document.getElementById('sc-estilos')) return;
    const css = document.createElement('style');
    css.id = 'sc-estilos';
    css.textContent = [
      '.sc-filtros{display:flex;flex-wrap:wrap;align-items:center;margin:0 0 14px -8px}',
      '.sc-filtros>*{margin:0 0 8px 8px}',
      '.sc-filtros .avba-input{width:auto;min-width:150px;flex:0 1 auto}',
      '.sc-filtros .sc-empresa{flex:1 1 180px}',
      '.sc-tarjeta{border:1px solid var(--avba-borde);border-radius:var(--avba-radio);margin-bottom:10px;overflow:hidden;background:var(--avba-superficie);box-shadow:var(--avba-sombra-1)}',
      '.sc-tarjeta.sc-abierta{border-color:var(--avba-azul);box-shadow:var(--avba-sombra-2)}',
      '.sc-cab{display:flex;align-items:center;flex-wrap:wrap;padding:12px 14px;cursor:pointer}',
      '.sc-cab:hover{background:var(--avba-superficie-2)}',
      '.sc-cab:focus{outline:2px solid var(--avba-azul);outline-offset:-2px}',
      '.sc-cab>*+*{margin-left:12px}',
      '.sc-ico{display:flex;align-items:center;justify-content:center;flex:none;width:40px;height:40px;border-radius:10px;background:var(--avba-azul-claro);color:var(--avba-azul)}',
      '.sc-ico .ico{width:20px;height:20px}',
      '.sc-txt{flex:1 1 190px;min-width:0}',
      '.sc-cliente{font-size:14.5px;font-weight:700;color:var(--avba-navy);overflow-wrap:anywhere}',
      '.sc-sub{font-size:12px;color:var(--avba-texto-hint);margin-top:2px}',
      '.sc-der{text-align:right;margin-left:auto}',
      '.sc-fecha{font-size:11.5px;color:var(--avba-texto-hint);margin-top:4px}',
      '.sc-det{border-top:1px solid var(--avba-borde-suave);background:var(--avba-superficie-2);padding:14px;font-size:13px}',
      '.sc-datos{display:flex;flex-wrap:wrap;margin:0 0 12px -26px}',
      '.sc-datos>div{flex:1 1 210px;min-width:0;margin-left:26px}',
      '.sc-dato{margin-bottom:5px}',
      '.sc-etq{color:var(--avba-texto-hint)}',
      '.sc-notas{margin-bottom:10px}',
      '.sc-seccion{font-weight:700;color:var(--avba-navy);margin:2px 0 6px}',
      '.sc-items{background:var(--avba-superficie);border:1px solid var(--avba-borde);border-radius:var(--avba-radio-sm);overflow:hidden;margin-bottom:12px}',
      '.sc-renglon{padding:9px 12px}',
      '.sc-renglon+.sc-renglon{border-top:1px solid var(--avba-borde-suave)}',
      '.sc-renglon .avba-badge,.sc-item-h .avba-badge{margin-left:7px}',
      '.sc-curp{font-size:11.5px;color:var(--avba-texto-hint);margin-top:2px}',
      '.sc-acciones{display:flex;flex-wrap:wrap;margin:0 0 -8px -8px}',
      '.sc-acciones>*{margin:0 0 8px 8px}',
      '#sc-docs-overlay{z-index:10000}',
      '.sc-item{border:1px solid var(--avba-borde);border-radius:var(--avba-radio-sm);margin-bottom:11px;overflow:hidden}',
      '.sc-item-h{background:var(--avba-superficie-2);padding:9px 12px;font-size:13px}',
      '.sc-doc{display:flex;align-items:center;padding:9px 12px;border-top:1px solid var(--avba-borde-suave);font-size:12.5px}',
      '.sc-doc>*+*{margin-left:10px}',
      '.sc-doc-txt{flex:1;min-width:0}',
      '.sc-doc-nombre{font-weight:600;color:var(--avba-navy);overflow-wrap:anywhere}',
      '.sc-doc-meta{font-size:11.5px;color:var(--avba-texto-hint)}',
      '.sc-item .avba-aviso{margin:0;border-width:1px 0 0;border-radius:0}',
      '@media (max-width:640px){.sc-der{text-align:left;margin-left:52px;flex-basis:100%;margin-top:6px}.sc-doc{flex-wrap:wrap}.sc-doc>.avba-btn{margin:8px 0 0 auto}}',
    ].join('\n');
    document.head.appendChild(css);
  }

  /* ════════════════════════════════════════════════════════
     CALIDAD — la bandeja
     ════════════════════════════════════════════════════════ */
  function montarBandeja(contenedorId, api, opciones) {
    const cont = document.getElementById(contenedorId);
    if (!cont) return null;
    asegurarEstilos();
    const soloLectura = !!(opciones && opciones.soloLectura);
    let datos = [];
    let abierta = null;      // id de la solicitud desplegada

    cont.innerHTML = `
      <div class="sc-filtros">
        <select id="${contenedorId}-estado" class="avba-input" aria-label="Estado de la solicitud">
          <option value="ABIERTAS">Abiertas</option>
          <option value="ENVIADA">Enviadas</option>
          <option value="EN_REVISION">En revisión</option>
          <option value="PROGRAMADA">Programadas</option>
          <option value="ATENDIDA">Atendidas</option>
          <option value="RECHAZADA">Rechazadas</option>
          <option value="TODAS">Todas</option>
        </select>
        <select id="${contenedorId}-tipo" class="avba-input" aria-label="Tipo de solicitud">
          <option value="">Personal y equipos</option>
          <option value="personal">Sólo personal</option>
          <option value="equipo">Sólo equipos</option>
        </select>
        <input type="text" id="${contenedorId}-cliente" class="avba-input sc-empresa" placeholder="Empresa" aria-label="Empresa">
        <button type="button" id="${contenedorId}-btn" class="tactil avba-btn avba-btn-primary">${ico('search')}Buscar</button>
      </div>
      <div id="${contenedorId}-lista"></div>`;

    const $ = id => document.getElementById(contenedorId + '-' + id);
    $('btn').addEventListener('click', cargar);
    ['estado', 'tipo'].forEach(k => $(k).addEventListener('change', cargar));
    $('cliente').addEventListener('keydown', e => { if (e.key === 'Enter') cargar(); });

    async function cargar() {
      $('lista').innerHTML = '<div class="avba-carga" role="status"><span class="avba-spinner"></span>Cargando…</div>';
      const d = await pedirApi(api, 'SOLCERT_BANDEJA', {
        estado: $('estado').value, tipo: $('tipo').value, cliente: $('cliente').value.trim(),
      });
      if (d.status !== 'success') {
        $('lista').innerHTML = `<div class="avba-vacio avba-estado-bad" role="alert">
          <span class="avba-vacio-icono">${ico('circle-alert')}</span>
          <p class="avba-vacio-titulo">${esc(d.message || 'No se pudo cargar.')}</p>
          <p class="avba-vacio-texto">Vuelve a pulsar «Buscar» en unos minutos.</p></div>`;
        return;
      }
      datos = d.data || [];
      pintar();
    }

    function alternar(el, conTeclado) {
      const id = Number(el.dataset.sol);
      abierta = abierta === id ? null : id;
      pintar();
      // Con el teclado, el foco se queda en la misma solicitud tras repintar.
      if (!conTeclado) return;
      const misma = cont.querySelector('.sc-cab[data-sol="' + id + '"]');
      if (misma) misma.focus();
    }

    function pintar() {
      if (!datos.length) {
        $('lista').innerHTML = `<div class="avba-vacio">
          <span class="avba-vacio-icono">${ico('inbox')}</span>
          <p class="avba-vacio-titulo">No hay solicitudes con esos filtros.</p>
          <p class="avba-vacio-texto">Prueba con «Todas» o con otro tipo, o borra la empresa.</p></div>`;
        return;
      }
      $('lista').innerHTML = datos.map(tarjeta).join('');
      cont.querySelectorAll('.sc-cab[data-sol]').forEach(el => {
        el.addEventListener('click', ev => {
          if (ev.target.closest('[data-accion]')) return;   // los botones hacen lo suyo
          alternar(el);
        });
        el.addEventListener('keydown', ev => {
          if (ev.key !== 'Enter' && ev.key !== ' ') return;
          ev.preventDefault();
          alternar(el, true);
        });
      });
      cont.querySelectorAll('[data-accion]').forEach(b => {
        b.addEventListener('click', () => accion(Number(b.dataset.sol), b.dataset.accion));
      });
    }

    function tarjeta(s) {
      const desplegada = abierta === Number(s.id);
      const icono = s.tipo === 'personal' ? 'hard-hat' : 'construction';
      return `
      <div class="sc-tarjeta${desplegada ? ' sc-abierta' : ''}">
        <div class="sc-cab" data-sol="${Number(s.id) || 0}" role="button" tabindex="0" aria-expanded="${desplegada ? 'true' : 'false'}">
          <span class="sc-ico">${ico(icono)}</span>
          <div class="sc-txt">
            <div class="sc-cliente">${esc(s.cliente)}</div>
            <div class="sc-sub">
              ${esc(s.folio)} · ${Number(s.total_items) || 0} ${s.tipo === 'personal' ? 'persona(s)' : 'equipo(s)'}
              ${s.servicio ? ' · ' + esc(s.servicio) : ''}
            </div>
          </div>
          <div class="sc-der">
            ${pastilla(s.estado)}
            <div class="sc-fecha">${esc(s.fecha)}</div>
          </div>
        </div>
        ${desplegada ? detalle(s) : ''}
      </div>`;
    }

    function detalle(s) {
      const dato = (etq, v) => v ? `<div class="sc-dato"><span class="sc-etq">${etq}:</span> <strong>${esc(v)}</strong></div>` : '';
      return `
      <div class="sc-det">
        <div class="sc-datos">
          <div>
            ${dato('Fecha deseada', s.fecha_deseada)}
            ${dato('Sede', s.sede)}
            ${dato('Contacto', [s.contacto_nombre, s.contacto_tel].filter(Boolean).join(' · '))}
            ${dato('Solicitó', s.solicitado_por)}
          </div>
          <div>
            ${dato('Programada', s.programada_para)}
            ${dato('Inspector', s.inspector)}
            ${dato('Revisó', s.revisado_por)}
          </div>
        </div>
        ${s.notas   ? `<div class="sc-notas"><span class="sc-etq">Notas del cliente:</span> ${esc(s.notas)}</div>` : ''}
        ${s.motivo  ? `<div class="avba-aviso avba-estado-bad">${ico('circle-alert')}
                         <div><b class="avba-aviso-titulo">Motivo:</b> ${esc(s.motivo)}</div></div>` : ''}
        <div class="sc-seccion">Lo solicitado</div>
        <div class="sc-items">
          ${(s.items || []).map(i => `
            <div class="sc-renglon">
              <strong>${esc(i.nombre)}</strong>
              ${i.detalle ? `<span class="sc-etq"> · ${esc(i.detalle)}</span>` : ''}
              ${i.ocupacion ? `<span class="avba-badge avba-estado-info">${esc(i.ocupacion)}</span>` : ''}
              ${i.curp ? `<div class="sc-curp">CURP: ${esc(i.curp)}</div>` : ''}
            </div>`).join('')}
        </div>
        ${soloLectura ? '' : acciones(s)}
      </div>`;
    }

    // Un solo botón principal: el siguiente paso natural del estado.
    function acciones(s) {
      const btn = (acc, txt, icono, clase) =>
        `<button type="button" class="avba-btn avba-btn-sm${clase ? ' ' + clase : ''}" data-accion="${acc}" data-sol="${Number(s.id) || 0}">${ico(icono)}${txt}</button>`;
      const b = [btn('docs', 'Ver documentación', 'files', '')];
      if (s.estado === 'ENVIADA')     b.push(btn('EN_REVISION', 'Tomar para revisión', 'search', 'avba-btn-primary'));
      if (s.estado === 'ENVIADA' || s.estado === 'EN_REVISION') {
        b.push(btn('PROGRAMADA', 'Programar', 'calendar', s.estado === 'EN_REVISION' ? 'avba-btn-primary' : ''));
      }
      if (s.estado === 'PROGRAMADA')  b.push(btn('ATENDIDA', 'Marcar atendida', 'circle-check', 'avba-btn-primary'));
      if (['ENVIADA','EN_REVISION','PROGRAMADA'].includes(s.estado)) b.push(btn('RECHAZADA', 'Rechazar', 'circle-x', 'avba-btn-danger-outline'));
      return `<div class="sc-acciones">${b.join('')}</div>`;
    }

    async function accion(id, acc) {
      if (acc === 'docs') return verDocumentos(id, api);

      const payload = { id, estado: acc };
      const dialogo = typeof global.avbaDialogo === 'function' ? global.avbaDialogo : null;
      if (acc === 'PROGRAMADA') {
        let r;
        if (dialogo) {
          // Fecha e inspector en una sola ventana; el inspector es opcional.
          r = await dialogo({
            titulo: 'Programar la visita',
            icono: 'calendar',
            campos: [
              { nombre: 'fecha', etiqueta: 'Fecha de la visita', tipo: 'date' },
              { nombre: 'inspector', etiqueta: 'Inspector que la atiende', tipo: 'text', ayuda: 'Puedes dejarlo en blanco.' },
            ],
            aceptar: 'Programar',
          });
          if (!r) return;
        } else {
          const f = prompt('¿Para qué fecha se programa? (AAAA-MM-DD)');
          if (f === null) return;
          r = { fecha: f, inspector: prompt('¿Qué inspector la atiende? (puedes dejarlo en blanco)') };
        }
        payload.programada_para = String(r.fecha || '').trim();
        if (r.inspector !== null && r.inspector !== undefined) payload.inspector = String(r.inspector).trim();
      }
      if (acc === 'RECHAZADA') {
        let m;
        if (dialogo) {
          const r = await dialogo({
            titulo: 'Rechazar la solicitud',
            mensaje: 'El cliente recibe este texto.',
            icono: 'circle-x',
            estado: 'bad',
            campos: [{ nombre: 'motivo', etiqueta: '¿Por qué se rechaza?', tipo: 'textarea', filas: 3 }],
            aceptar: 'Rechazar',
            peligro: true,
          });
          if (!r) return;
          m = r.motivo;
        } else {
          m = prompt('¿Por qué se rechaza? El cliente recibe este texto.');
          if (m === null) return;
        }
        payload.motivo = String(m || '').trim();
      }
      const d = await pedirApi(api, 'SOLCERT_ACTUALIZAR', payload);
      if (d.status !== 'success') { aviso(d.message || 'No se pudo actualizar.', { estado: 'bad', titulo: 'No se actualizó la solicitud' }); return; }
      await cargar();
    }

    cargar();
    return { cargar };
  }

  /**
   * La documentación que el cliente tenía cargada al momento de solicitar.
   *
   * Se abre en un panel propio y no en un aviso de texto porque lo que hace
   * falta no es saber que existe un INE: es poder abrirlo. De cada documento se
   * ofrece la copia que quedó guardada con la solicitud —esa no desaparece si
   * el cliente da de baja a la persona— y, si no se pudo copiar, el archivo
   * vivo del cliente con el motivo a la vista.
   *
   * Es una ventana de la capa (avba-modal): se cierra con la ×, con Escape,
   * tocando el fondo y, en teléfono, con «atrás» (js/movil.js reconoce el
   * botón .avba-modal-cerrar).
   */
  async function verDocumentos(id, api) {
    const d = await pedirApi(api, 'SOLCERT_DOCS', { id });
    if (d.status !== 'success') { aviso(d.message || 'No se pudo leer la documentación.', { estado: 'bad', titulo: 'Documentación' }); return; }
    asegurarEstilos();

    const previa = document.getElementById('sc-docs-overlay');
    if (previa) previa.remove();
    const antes = document.activeElement;
    const caja = document.createElement('div');
    caja.id = 'sc-docs-overlay';
    caja.className = 'avba-modal-fondo';
    caja.innerHTML =
      '<div class="avba-modal avba-modal-lg" role="dialog" aria-modal="true" aria-labelledby="sc-docs-tit">' +
        '<div class="avba-modal-cabecera">' +
          '<span class="avba-modal-icono">' + ico('files') + '</span>' +
          '<div class="avba-modal-encabezado">' +
            '<h2 class="avba-modal-titulo" id="sc-docs-tit">Documentación de respaldo</h2>' +
            '<p class="avba-modal-sub">' + esc(d.folio || '') + ' · ' + (Number(d.total) || 0) +
            ' documento(s) guardados al solicitar</p>' +
          '</div>' +
          '<button type="button" class="avba-modal-cerrar sc-docs-x" aria-label="Cerrar"></button>' +
        '</div>' +
        '<div class="avba-modal-cuerpo">' + (d.items || []).map(fichaItem).join('') + '</div>' +
      '</div>';

    document.body.appendChild(caja);
    let cerrada = false;
    function alTeclear(e) { if (e.key === 'Escape') cerrar(); }
    function cerrar() {
      if (cerrada) return;
      cerrada = true;
      document.removeEventListener('keydown', alTeclear);
      caja.remove();
      if (antes && antes.focus && document.body.contains(antes)) antes.focus();
    }
    caja.querySelector('.sc-docs-x').addEventListener('click', cerrar);
    caja.addEventListener('click', e => { if (e.target === caja) cerrar(); });
    document.addEventListener('keydown', alTeclear);
    caja.querySelector('.sc-docs-x').focus();
  }

  function fichaItem(i) {
    const docs = i.documentos || [];
    const cab =
      '<div class="sc-item-h"><strong>' + esc(i.nombre) + '</strong>' +
      (i.ocupacion ? ' <span class="avba-badge avba-estado-info">' + esc(i.ocupacion) + '</span>' : '') +
      (i.curp ? '<div class="sc-curp">CURP: ' + esc(i.curp) + '</div>' : '') +
      '</div>';

    if (!docs.length) {
      return '<div class="sc-item">' + cab +
             '<div class="avba-aviso avba-estado-bad">' + ico('circle-alert') +
             '<div>Sin documentación cargada. Pídesela al cliente antes de programar.</div></div></div>';
    }
    return '<div class="sc-item">' + cab + docs.map(fila).join('') + '</div>';
  }

  function fila(x) {
    const enlace = urlSegura(x.copia_url || x.archivo_url);
    const propia = !!x.copia_url;
    const etq = x.origen === 'certificacion'
      ? '<span class="avba-badge avba-estado-ok">Certificación</span>'
      : '<span class="avba-badge avba-estado-neutral">' + esc(x.tipo_doc || 'Documento') + '</span>';
    return '<div class="sc-doc">' +
      etq +
      '<div class="sc-doc-txt">' +
        '<div class="sc-doc-nombre">' + esc(x.nombre) + '</div>' +
        '<div class="sc-doc-meta">' +
          (x.vigencia ? 'Vigencia ' + esc(x.vigencia) : 'Sin vigencia registrada') +
          (Number(x.vencido) ? ' · <strong class="avba-txt-bad">Vencido al solicitar</strong>' : '') +
          (x.nota ? ' · <span class="avba-txt-warn">' + esc(x.nota) + '</span>' : '') +
        '</div>' +
      '</div>' +
      (enlace
        ? '<a class="avba-btn avba-btn-sm" href="' + esc(enlace) + '" target="_blank" rel="noopener">' + ico('external-link') +
          (propia ? 'Abrir copia' : 'Abrir del cliente') + '</a>'
        : '<span class="avba-badge avba-estado-bad">Sin archivo</span>') +
      '</div>';
  }

  global.SolicitudesCert = { montarBandeja, verDocumentos, pastilla, esc, ESTADOS };
}(window));
