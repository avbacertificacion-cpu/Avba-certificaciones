/**
 * AVBA — Bitácora de envíos por correo.
 *
 * Una sola pantalla para Admin, Certificaciones y Calidad. Cada página le da
 * un contenedor y ella monta filtros y tabla.
 *
 * Lo que muestra es qué se INTENTÓ enviar: fecha, destinatario, documento y
 * quién lo mandó. Que el correo saliera del servidor no quiere decir que se
 * haya leído, así que la columna de resultado dice "enviado" o "falló", no
 * "entregado".
 */
(function (global) {
  'use strict';

  const MODULOS = [
    ['', 'Todos los módulos'], ['equipo', 'Maquinaria'], ['accesorio', 'Accesorios'],
    ['arnes', 'Arneses'], ['personal', 'Personal'], ['pnd', 'PND'],
    ['presupuesto', 'Presupuestos'],
  ];

  // También la comilla simple: esc() se usa en atributos y otras pantallas
  // (Envios.esc) lo reutilizan dentro de atributos con comilla simple.
  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  }

  // ¿La pantalla enlaza la capa común (css/avba-ui.css)? Con ella, campos,
  // botones, insignias y avisos son los de la capa; sin ella, el marcado de
  // siempre (.env-lbl, .env-inp, .env-btn… los define cada pantalla).
  function conCapa() {
    try { return getComputedStyle(document.documentElement).getPropertyValue('--avba-ui').trim() === '1'; }
    catch (e) { return false; }
  }
  const ico = n => `<span class="ico ico-${n}" aria-hidden="true"></span>`;

  // Acomodo propio de la versión con capa (clases env-* nuevas, para no
  // chocar con las .env-lbl/.env-inp que las pantallas usan en otras partes).
  let estiloPuesto = false;
  function ponerEstilo() {
    if (estiloPuesto) return;
    estiloPuesto = true;
    const css = document.createElement('style');
    css.textContent = `
      .env-filtros{display:flex;flex-wrap:wrap;align-items:flex-end;padding:10px 10px 12px;border-bottom:1px solid var(--avba-borde-suave)}
      .env-filtros>*{margin:4px}
      .env-filtros .avba-campo{margin:4px;flex:1 1 140px;min-width:130px}
      .env-filtros .env-campo-q{flex:2 1 240px}
      .env-filtros .env-campo-mod{flex:1 1 170px;min-width:165px}
      .env-filtros .avba-btn{flex:none}
      .env-card>.avba-tabla{border:0;border-radius:0}
      .env-card .avba-tabla tbody tr.env-fallo>td{background:var(--avba-bad-fondo)}
      .env-card .env-folio{font-weight:600;color:var(--avba-azul-osc);font-variant-numeric:tabular-nums;white-space:nowrap}
      .env-card .env-fecha{color:var(--avba-texto-sub);white-space:nowrap;font-variant-numeric:tabular-nums}
      .env-card .env-archivo{color:var(--avba-texto-sub);font-size:12.5px;word-break:break-all}
      .env-card .env-correo{overflow-wrap:anywhere}
      .env-card .env-marca-re{display:block;margin-top:4px;font-size:11.5px;font-weight:600;color:var(--avba-azul)}
      .env-card .env-pie{padding:10px;text-align:center}
      .env-card .env-pie:empty{display:none}
      .env-card .avba-badge{cursor:default}
      .env-card .avba-badge[title]:not([title=""]){cursor:help}`;
    document.head.appendChild(css);
  }

  function montar(contenedorId, api) {
    const cont = document.getElementById(contenedorId);
    if (!cont) return null;
    const p = contenedorId;   // prefijo de ids, para que convivan varias
    let desplazamiento = 0;
    let ultimoTotal = 0;
    const capa = conCapa();

    // Renglón de la tabla con un aviso (cargando, vacío o error).
    const filaAviso = html => `<tr><td colspan="9" style="padding:0">${html}</td></tr>`;
    const cargandoHtml = () => capa
      ? filaAviso('<div class="avba-carga" role="status"><span class="avba-spinner"></span>Cargando envíos…</div>')
      : `<tr><td colspan="9" style="text-align:center;padding:30px;color:var(--texto-hint)">Cargando…</td></tr>`;
    const errorHtml = msg => capa
      ? filaAviso(`<div class="avba-vacio avba-vacio-compacto avba-estado-bad" role="alert">
          <span class="avba-vacio-icono">${ico('circle-alert')}</span>
          <p class="avba-vacio-titulo">No se pudo cargar la bitácora</p>
          <p class="avba-vacio-texto">${esc(msg)}</p>
          <button type="button" class="avba-btn avba-btn-sm" data-env-reintentar>${ico('refresh-cw')}Reintentar</button></div>`)
      : `<tr><td colspan="9" style="text-align:center;padding:26px;color:var(--rojo)">${esc(msg)}</td></tr>`;
    const vacioHtml = () => capa
      ? filaAviso(`<div class="avba-vacio avba-vacio-compacto">
          <span class="avba-vacio-icono">${ico('mail')}</span>
          <p class="avba-vacio-titulo">No hay envíos que coincidan</p>
          <p class="avba-vacio-texto">Cambia la búsqueda, las fechas o el módulo para ver más.</p></div>`)
      : `<tr><td colspan="9" style="text-align:center;padding:30px;color:var(--texto-hint)">No hay envíos que coincidan.</td></tr>`;

    if (capa) {
      ponerEstilo();
      cont.innerHTML = `
      <div class="tabla-card env-card">
        <div class="tabla-header">
          <span class="tabla-title">Envíos por correo</span>
          <span class="tabla-count" id="${p}-count" style="margin-left:auto">—</span>
        </div>
        <div class="env-filtros">
          <div class="avba-campo env-campo-q">
            <label class="avba-campo-etq" for="${p}-q">Buscar</label>
            <input id="${p}-q" class="avba-input" type="search" placeholder="Cliente, correo, folio o archivo…">
          </div>
          <div class="avba-campo">
            <label class="avba-campo-etq" for="${p}-desde">Desde</label><input id="${p}-desde" type="date" class="avba-input">
          </div>
          <div class="avba-campo">
            <label class="avba-campo-etq" for="${p}-hasta">Hasta</label><input id="${p}-hasta" type="date" class="avba-input">
          </div>
          <div class="avba-campo env-campo-mod">
            <label class="avba-campo-etq" for="${p}-mod">Módulo</label>
            <select id="${p}-mod" class="avba-input">
              ${MODULOS.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}
            </select>
          </div>
          <div class="avba-campo">
            <label class="avba-campo-etq" for="${p}-ok">Resultado</label>
            <select id="${p}-ok" class="avba-input">
              <option value="">Todos</option><option value="1">Enviados</option>
              <option value="0">Fallidos</option>
            </select>
          </div>
          <button type="button" class="avba-btn avba-btn-primary" id="${p}-buscar">${ico('search')}Buscar</button>
          <button type="button" class="avba-btn" id="${p}-limpiar">Limpiar</button>
        </div>
        <div class="tabla-wrap avba-tabla">
          <table>
            <thead><tr>
              <th style="width:135px">Fecha y hora</th>
              <th data-avba-titulo>Cliente</th><th style="width:150px">Folio</th>
              <th>Destinatario</th><th>Documento</th>
              <th style="width:110px">Módulo</th><th style="width:110px">Enviado por</th>
              <th style="width:100px">Resultado</th><th style="width:110px" data-etq=""><span class="avba-sr">Acciones</span></th>
            </tr></thead>
            <tbody id="${p}-tb">
              ${cargandoHtml()}
            </tbody>
          </table>
        </div>
        <div class="env-pie" id="${p}-mas"></div>
      </div>`;
    } else cont.innerHTML = `
      <div class="tabla-card">
        <div class="tabla-header">
          <span class="tabla-title">Envíos por correo</span>
          <span class="tabla-count" id="${p}-count" style="margin-left:auto">—</span>
        </div>
        <div style="padding:12px 14px;display:flex;gap:9px;flex-wrap:wrap;align-items:flex-end;
                    border-bottom:1px solid var(--borde)">
          <div style="flex:2;min-width:220px">
            <label class="env-lbl">Buscar</label>
            <input id="${p}-q" class="env-inp" placeholder="Cliente, correo, folio o archivo…">
          </div>
          <div style="flex:1;min-width:130px">
            <label class="env-lbl">Desde</label><input id="${p}-desde" type="date" class="env-inp">
          </div>
          <div style="flex:1;min-width:130px">
            <label class="env-lbl">Hasta</label><input id="${p}-hasta" type="date" class="env-inp">
          </div>
          <div style="flex:1;min-width:140px">
            <label class="env-lbl">Módulo</label>
            <select id="${p}-mod" class="env-inp">
              ${MODULOS.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}
            </select>
          </div>
          <div style="flex:1;min-width:120px">
            <label class="env-lbl">Resultado</label>
            <select id="${p}-ok" class="env-inp">
              <option value="">Todos</option><option value="1">Enviados</option>
              <option value="0">Fallidos</option>
            </select>
          </div>
          <button class="env-btn" id="${p}-buscar">Buscar</button>
          <button class="env-btn sec" id="${p}-limpiar">Limpiar</button>
        </div>
        <div class="tabla-wrap">
          <table>
            <thead><tr>
              <th style="width:135px">Fecha y hora</th>
              <th>Cliente</th><th style="width:150px">Folio</th>
              <th>Destinatario</th><th>Documento</th>
              <th style="width:110px">Módulo</th><th style="width:110px">Enviado por</th>
              <th style="width:90px">Resultado</th><th style="width:95px"></th>
            </tr></thead>
            <tbody id="${p}-tb">
              <tr><td colspan="9" style="text-align:center;padding:30px;color:var(--texto-hint)">Cargando…</td></tr>
            </tbody>
          </table>
        </div>
        <div id="${p}-mas" style="padding:10px;text-align:center"></div>
      </div>`;

    const $ = id => document.getElementById(p + '-' + id);

    function filtros() {
      return {
        q: $('q').value.trim(), desde: $('desde').value, hasta: $('hasta').value,
        modulo: $('mod').value, ok: $('ok').value,
        limite: 200, desplazamiento,
      };
    }

    async function cargar(acumular) {
      const tb = $('tb');
      if (!acumular) { desplazamiento = 0; tb.innerHTML = cargandoHtml(); }
      try {
        const res = await fetch(api, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'LISTAR_ENVIOS', payload: filtros() })
        });
        const d = await res.json();
        if (d.status !== 'success') {
          tb.innerHTML = errorHtml(d.message || 'No se pudo cargar.');
          enlazarReintentar(tb);
          return;
        }
        ultimoTotal = d.total || 0;
        $('count').textContent = ultimoTotal + ' envío' + (ultimoTotal !== 1 ? 's' : '');
        const filas = (d.data || []).map(r => capa ? `
          <tr${r.ok ? '' : ' class="env-fallo"'}>
            <td class="env-fecha">${esc(r.fecha)}</td>
            <td style="font-weight:600">${esc(r.cliente || '—')}</td>
            <td class="env-folio">${esc(r.control || '—')}</td>
            <td class="env-correo">${esc(r.correo || '—')}</td>
            <td class="env-archivo">${esc(r.archivo || '—')}</td>
            <td>${esc(r.modulo_label || '—')}</td>
            <td style="color:var(--avba-texto-sub)">${esc(r.usuario || '—')}</td>
            <td>${r.ok
              ? `<span class="avba-badge avba-estado-ok">${ico('check')}Enviado</span>`
              : `<span class="avba-badge avba-estado-bad" title="${esc(r.error || '')}">${ico('x')}Falló</span>`}
              ${r.reenvio_de ? '<span class="env-marca-re">Reenvío</span>' : ''}</td>
            <td class="fin"><button type="button" class="avba-btn avba-btn-sm env-reenv" data-id="${r.id}"
                  data-correo="${esc(r.correo || '')}">${ico('refresh-cw')}Reenviar</button></td>
          </tr>` : `
          <tr${r.ok ? '' : ' style="background:#fdf3f3"'}>
            <td style="font-size:12px;color:var(--texto-sub);white-space:nowrap">${esc(r.fecha)}</td>
            <td style="font-weight:600">${esc(r.cliente || '—')}</td>
            <td style="font-family:monospace;font-size:11.5px;color:var(--azul-dark)">${esc(r.control || '—')}</td>
            <td style="font-size:12px">${esc(r.correo || '—')}</td>
            <td style="font-size:11.5px;color:var(--texto-sub);word-break:break-all">${esc(r.archivo || '—')}</td>
            <td style="font-size:11.5px">${esc(r.modulo_label || '—')}</td>
            <td style="font-size:11.5px;color:var(--texto-sub)">${esc(r.usuario || '—')}</td>
            <td>${r.ok
              ? '<span class="env-ok">✓ Enviado</span>'
              : `<span class="env-no" title="${esc(r.error || '')}">✕ Falló</span>`}
              ${r.reenvio_de ? '<div class="env-re">reenvío</div>' : ''}</td>
            <td><button class="env-btn sec env-reenv" data-id="${r.id}"
                  data-correo="${esc(r.correo || '')}">↻ Reenviar</button></td>
          </tr>`).join('');
        if (acumular) tb.insertAdjacentHTML('beforeend', filas);
        else tb.innerHTML = filas || vacioHtml();

        // Esta tabla sólo crece: se traen de 200 en 200 en vez de todo.
        const vistos = desplazamiento + (d.data || []).length;
        $('mas').innerHTML = vistos < ultimoTotal
          ? (capa
            ? `<button type="button" class="avba-btn" id="${p}-vermas">${ico('chevron-down')}Ver más (${ultimoTotal - vistos} restantes)</button>`
            : `<button class="env-btn sec" id="${p}-vermas">Ver más (${ultimoTotal - vistos} restantes)</button>`) : '';
        const bm = $('vermas');
        if (bm) bm.onclick = () => { desplazamiento = vistos; cargar(true); };

        tb.querySelectorAll('.env-reenv').forEach(b => { b.onclick = () => reenviar(b); });
      } catch (e) {
        tb.innerHTML = errorHtml('Error de conexión.');
        enlazarReintentar(tb);
      }
    }

    function enlazarReintentar(tb) {
      const b = tb.querySelector('[data-env-reintentar]');
      if (b) b.onclick = () => cargar(false);
    }

    /**
     * Reenvía ese documento. Se propone la dirección original porque el caso
     * más común es reintentar lo que falló; cambiarla es lo que resuelve el
     * "me lo mandaron al correo equivocado".
     */
    async function reenviar(btn) {
      const id = btn.dataset.id;
      let dest;
      if (typeof global.avbaDialogo === 'function') {
        // Texto y no «email»: se aceptan varios correos separados por coma.
        const r = await global.avbaDialogo({
          titulo: 'Reenviar documento',
          mensaje: 'Se adjunta el mismo archivo. Para enviarlo a varios correos, sepáralos con coma.',
          icono: 'mail', estado: 'info',
          campos: [{ nombre: 'correo', etiqueta: 'Enviar a', tipo: 'text', valor: btn.dataset.correo || '',
                     requerido: true, placeholder: 'correo@empresa.com', autocompletar: 'off' }],
          aceptar: 'Reenviar',
        });
        dest = r ? r.correo : null;
      } else {
        dest = prompt(
          'Reenviar este documento a:\n\n'
          + '(Se adjunta el mismo archivo. Varios correos, separados por coma.)',
          btn.dataset.correo || '');
      }
      if (dest === null || dest === undefined || !String(dest).trim()) return;
      const avisar = (msg, estado) => (typeof global.avbaAviso === 'function'
        ? global.avbaAviso(msg, { estado }) : Promise.resolve(alert(msg)));
      const orig = btn.innerHTML;
      btn.disabled = true; btn.setAttribute('aria-busy', 'true'); btn.textContent = 'Enviando…';
      try {
        const res = await fetch(api, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'REENVIAR_CORREO', payload: { id, correo: String(dest).trim() } })
        });
        const d = await res.json();
        const ok = d.status === 'success';
        if (ok && typeof global.avbaToast === 'function') global.avbaToast(d.message || 'Reenviado.', { estado: 'ok' });
        else await avisar(d.message || (ok ? 'Reenviado.' : 'No se pudo reenviar.'), ok ? 'ok' : 'bad');
        if (ok) cargar(false);   // el reenvío ya aparece arriba
      } catch (e) {
        await avisar('Error de conexión.', 'bad');
      } finally {
        btn.disabled = false; btn.removeAttribute('aria-busy'); btn.innerHTML = orig;
      }
    }

    $('buscar').onclick = () => cargar(false);
    $('limpiar').onclick = () => {
      ['q','desde','hasta'].forEach(k => $(k).value = '');
      $('mod').value = ''; $('ok').value = '';
      cargar(false);
    };
    $('q').onkeydown = e => { if (e.key === 'Enter') cargar(false); };

    return { cargar: () => cargar(false) };
  }

  /** Los envíos de un registro, para la pestaña de historial de su detalle. */
  async function deRegistro(api, modulo, registroId) {
    try {
      const res = await fetch(api, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'ENVIOS_DE_REGISTRO',
                               payload: { modulo, registro_id: registroId } })
      });
      const d = await res.json();
      return d.status === 'success' ? (d.data || []) : [];
    } catch (e) { return []; }
  }

  global.Envios = { montar, deRegistro, esc };
})(window);
