/* ══════════════════════════════════════════════════════════════
   AVBA — Control de documentos (pantalla de Certificaciones)

   Certificaciones tiene que saber, sin ir a buscarlo, si lo que el cliente
   tiene —en el portal o por correo— sigue diciendo lo mismo que el sistema.
   El servidor (api/Huella.php) guarda con qué datos se generó cada PDF y con
   cuáles salió cada correo; aquí se pinta:

     · un aviso arriba, en todas las secciones, con lo que ya no coincide y un
       botón para abrir cada registro;
     · en la ficha de cada equipo, sesión de accesorios y participante, la
       comparativa completa: qué tiene el portal, qué se envió, cuándo, a quién,
       y qué cambió desde entonces;
     · una marca «Documentos desactualizados» en las listas.

   Después de enviar, publicar, emitir o subir un PDF se vuelve a revisar solo:
   no hay que acordarse de recargar para que el aviso se quite.
   ══════════════════════════════════════════════════════════════ */
(function () {
  const API = 'api/index.php';
  const MODULO = { equipo: 'Maquinaria', accesorio: 'Accesorios', personal: 'Personal' };

  let alertas   = [];
  let porClave  = {};
  let revisados = 0;
  let cargado   = false;
  let abierto   = false;
  let cargando  = null;
  const cajas   = [];          // fichas abiertas, para refrescarlas tras un envío

  // Escapa texto y atributos (comilla doble y simple).
  const esc = s => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  // Ícono de la capa común si la pantalla la enlaza; si no, el signo de siempre.
  const conCapa = () => {
    try { return getComputedStyle(document.documentElement).getPropertyValue('--avba-ui').trim() === '1'; }
    catch (e) { return false; }
  };
  const ico = (nombre, signo) => conCapa() ? `<span class="ico ico-${nombre}" aria-hidden="true"></span>` : (signo || '');

  async function pedir(action, payload) {
    const r = await fetch(API, { method: 'POST', body: JSON.stringify({ action, payload: payload || {} }) });
    return r.json();
  }

  // ── Estilos ──────────────────────────────────────────────────
  // Colores de la capa común (css/avba-ui.css) con respaldo por si una
  // pantalla no la enlaza: ámbar = algo no coincide, verde = al día.
  const css = document.createElement('style');
  css.textContent = `
    #ctl-docs-banner{margin:16px auto 0;max-width:var(--avba-ancho,1200px);padding:0 24px;box-sizing:border-box}
    #ctl-docs-banner:empty{display:none}
    .ctl-ban{display:flex;align-items:center;flex-wrap:wrap;font-size:13.5px;line-height:1.45}
    .ctl-ban>*{margin:3px 4px}
    .ctl-ban .ico{width:18px;height:18px;flex:none}
    .ctl-ban.mal{padding:9px 12px;border-radius:var(--avba-radio,12px);background:var(--avba-warn-fondo,#fff4e5);border:1px solid var(--avba-warn-borde,#e8a33d);color:var(--avba-warn-txt,#6b4100)}
    .ctl-ban.mal>.ico{color:var(--avba-warn-solido,#b45f00)}
    .ctl-ban b{font-weight:700}
    .ctl-ban .ctl-txt{flex:1 1 260px;min-width:0}
    /* Todo en orden: un renglón discreto, sin caja */
    .ctl-ban.bien{flex-wrap:nowrap;padding:0;font-size:12.5px;color:var(--avba-texto-hint,#5b6576)}
    .ctl-ban.bien>.ico{width:16px;height:16px;color:var(--avba-ok-txt,#2e7d32)}
    .ctl-ban.bien .ctl-txt{flex:1 1 auto;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .ctl-bt{display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--avba-borde-fuerte,#c9d3df);background:var(--avba-superficie,#fff);color:var(--avba-azul-osc,#0c447c);border-radius:var(--avba-radio-sm,8px);padding:0 12px;font:inherit;font-size:12.5px;font-weight:600;cursor:pointer;min-height:32px;white-space:nowrap}
    .ctl-bt:hover{background:var(--avba-hover-fondo,#F3F7FC);border-color:var(--avba-hover-borde,#A9BBD1)}
    .ctl-bt .ico{width:15px;height:15px}
    .ctl-bt .ico+span{margin-left:6px}
    .ctl-ban.mal .ctl-bt{border-color:var(--avba-warn-borde,#e8a33d)}
    .ctl-ban.bien .ctl-bt{border:0;background:none;padding:0 6px;min-height:28px;color:var(--avba-azul,#185fa5);font-weight:600}
    .ctl-ban.bien .ctl-bt:hover{text-decoration:underline}
    .ctl-bt-icono{width:32px;padding:0}
    .ctl-lista{margin-top:8px;background:var(--avba-superficie,#fff);border:1px solid var(--avba-warn-borde,#e8c48a);border-radius:var(--avba-radio,12px);overflow:hidden}
    .ctl-grupo{padding:7px 14px;background:var(--avba-warn-fondo,#fdf6ea);font-size:11.5px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:var(--avba-warn-txt,#8a5a00)}
    .ctl-item{display:flex;align-items:flex-start;padding:10px 14px;border-top:1px solid var(--avba-borde-suave,#f1e3c9)}
    .ctl-item>*+*{margin-left:10px}
    .ctl-item-t{font-weight:600;font-size:13.5px;color:var(--avba-texto,#1a2233)}
    .ctl-item ul{margin:4px 0 0 18px;padding:0;font-size:12.5px;color:var(--avba-texto-sub,#5a4a2a)}
    .ctl-item li{margin:2px 0}
    .ctl-item .ctl-bt{flex:none;margin-left:auto}
    .ctl-marca{display:inline-flex;align-items:center;margin-left:6px;padding:2px 8px;border-radius:999px;background:var(--avba-warn-fondo,#fff4e5);border:1px solid var(--avba-warn-borde,#e8a33d);color:var(--avba-warn-txt,#8a5a00);font-size:11.5px;font-weight:600;line-height:1.35;white-space:nowrap;vertical-align:middle;cursor:help}
    .ctl-marca .ico{width:12px;height:12px;margin-right:4px}
    .ctl-marca:empty{display:none}
    .ctl-caja{border-radius:var(--avba-radio,12px);padding:12px 14px;margin:0 0 14px;font-size:13px;line-height:1.5;border:1px solid}
    .ctl-caja.mal{background:var(--avba-warn-fondo,#fff8ee);border-color:var(--avba-warn-borde,#e8a33d);color:var(--avba-texto,#4a3410)}
    .ctl-caja.bien{background:var(--avba-ok-fondo,#f3faf5);border-color:var(--avba-ok-borde,#a8d5b5);color:var(--avba-texto,#24502f)}
    .ctl-caja.nada{background:var(--avba-superficie-2,#f5f7fa);border-color:var(--avba-borde,#d6dde6);color:var(--avba-texto-sub,#5a6072)}
    .ctl-caja.ctl-compacta{display:flex;align-items:center;padding:6px 10px;margin:4px 0 8px;font-size:12.5px;color:var(--avba-ok-txt,#24502f)}
    .ctl-caja.ctl-compacta .ico{width:15px;height:15px;margin-right:6px;flex:none}
    .ctl-caja-t{display:flex;align-items:center;font-weight:700;font-size:13.5px;margin-bottom:6px}
    .ctl-caja-t .ico{width:17px;height:17px;margin-right:7px;flex:none}
    .ctl-caja.mal .ctl-caja-t{color:var(--avba-warn-txt,#6b4100)}
    .ctl-caja.bien .ctl-caja-t{color:var(--avba-ok-txt,#24502f)}
    .ctl-caja ul{margin:3px 0 4px 18px;padding:0}
    .ctl-caja li{margin:1px 0}
    .ctl-cruce{background:var(--avba-bad-fondo,#fde8e8);border:1px solid var(--avba-bad-borde,#e9a3a3);border-radius:var(--avba-radio-sm,8px);padding:8px 10px;margin:6px 0 8px;color:var(--avba-bad-txt,#7a1f1f)}
    .ctl-cruce.ctl-previo{background:var(--avba-warn-fondo,#fff4e5);border-color:var(--avba-warn-borde,#e8a33d);color:var(--avba-warn-txt,#6b4100)}
    .ctl-doc{border-top:1px solid rgba(11,37,69,.08);padding:7px 0 5px}
    .ctl-doc:first-of-type{border-top:none}
    .ctl-doc-n{font-weight:700;font-size:12px;text-transform:uppercase;letter-spacing:.04em;margin-bottom:2px;color:var(--avba-texto-sub,#5a6072)}
    .ctl-ok{color:var(--avba-ok-txt,#2e7d32);font-weight:600}
    .ctl-no{color:var(--avba-warn-txt,#b45f00);font-weight:700}
    .ctl-ok .ico,.ctl-no .ico{width:14px;height:14px;margin-right:4px;vertical-align:-2px}
    .ctl-nota{font-size:12px;color:var(--avba-texto-sub,#5a6072);margin-top:4px}
    .ctl-que{margin-top:8px;padding-top:7px;border-top:1px dashed rgba(11,37,69,.18);font-weight:600}
    .ctl-resaltar{animation:ctlResalta 2.4s ease-out}
    @keyframes ctlResalta{0%{background:var(--avba-warn-fondo,#fff1c9)}100%{background:transparent}}
    @media (prefers-reduced-motion:reduce){.ctl-resaltar{animation:none}}
    @media (max-width:640px){
      #ctl-docs-banner{margin-top:12px;padding:0 12px}
      .ctl-ban .ctl-extra{display:none}
      /* «Todo en orden»: en teléfono el texto pasa de renglón en vez de
         cortarse con «…», y dice cuántos registros se revisaron. El ícono
         queda junto al texto y «Volver a revisar» baja a su renglón, alineado
         con el texto. */
      .ctl-ban.bien{flex-wrap:wrap;align-items:flex-start}
      .ctl-ban.bien>.ico{margin-top:5px}
      .ctl-ban.bien .ctl-txt{flex:1 1 calc(100% - 40px);white-space:normal;overflow:visible;text-overflow:clip}
      .ctl-ban.bien .ctl-extra{display:inline}
      .ctl-ban.bien .ctl-bt{margin-left:22px}
      .ctl-item{flex-wrap:wrap}
      .ctl-item>*+*{margin-left:0}
      .ctl-item .ctl-bt{margin:8px 0 0;width:100%}
    }
    /* Teléfono angosto (400 px o menos): «todo en orden» en un renglón corto,
       «Todo coincide con el sistema.»; la frase completa sigue para el lector
       de pantalla. A 360 px, con avisos de vencimiento arriba, la frase larga
       ocupaba cuatro renglones y empujaba el primer registro fuera de la
       primera pantalla. */
    .ctl-ban .ctl-corto{display:none}
    @media (max-width:400px){
      .ctl-ban.bien .ctl-largo{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
      .ctl-ban.bien .ctl-corto{display:inline}
    }
    /* Con el dedo: los botones del aviso a 44 px (DISENO 6.4); el renglón de
       «todo en orden» crece lo mínimo. */
    @media (pointer:coarse){
      .ctl-bt{min-height:44px}
      .ctl-bt-icono{width:44px}
      .ctl-ban.bien .ctl-bt{min-height:44px;padding:0 8px}
    }`;
  document.head.appendChild(css);

  // ── Aviso general ───────────────────────────────────────────
  function contenedorBanner() {
    let el = document.getElementById('ctl-docs-banner');
    if (el) return el;
    const nav = document.querySelector('.avba-tabs-barra') || document.querySelector('.tabs-nav');
    if (!nav) return null;
    el = document.createElement('div');
    el.id = 'ctl-docs-banner';
    const sub = document.getElementById('sub-nav-personal');
    (sub || nav).insertAdjacentElement('afterend', el);
    return el;
  }

  /* El aviso se repinta entero (innerHTML): si el foco del teclado estaba en
     uno de sus botones («Ver cuáles», «Volver a revisar»), se perdía y volvía
     al principio de la página. Se devuelve al botón equivalente del aviso
     nuevo (el mismo onclick). */
  function pintarBanner() {
    const el = contenedorBanner();
    if (!el) return;
    const act = document.activeElement;
    const conFoco = act && act !== el && el.contains(act) ? act.getAttribute('onclick') : null;
    pintarBannerHtml(el);
    if (conFoco) {
      const b = Array.prototype.find.call(el.querySelectorAll('button[onclick]'), x => x.getAttribute('onclick') === conFoco);
      if (b) { try { b.focus({ preventScroll: true }); } catch (e) { b.focus(); } }
    }
  }

  function pintarBannerHtml(el) {
    if (!alertas.length) {
      el.innerHTML = cargado
        ? `<div class="ctl-ban bien" role="status">${ico('circle-check', '✔')}<span class="ctl-txt"><span class="ctl-largo">Lo emitido y lo enviado coincide con lo que hay en el sistema<span class="ctl-extra">${revisados ? ` (${revisados} registro${revisados !== 1 ? 's' : ''} revisado${revisados !== 1 ? 's' : ''})` : ''}</span>.</span><span class="ctl-corto" aria-hidden="true">Todo coincide con el sistema.</span></span>
           <button class="ctl-bt" type="button" onclick="CtlDocs.cargar()">Volver a revisar</button></div>`
        : '';
      return;
    }
    const n = alertas.length;
    let lista = '';
    if (abierto) {
      const grupos = {};
      alertas.forEach(a => { (grupos[a.modulo] = grupos[a.modulo] || []).push(a); });
      // En el onclick sólo van la clave del módulo (de la lista fija MODULO,
      // no del servidor) y el id convertido a número.
      lista = '<div class="ctl-lista">' + Object.keys(MODULO).filter(m => grupos[m]).map(m =>
        `<div class="ctl-grupo">${MODULO[m]} · ${grupos[m].length}</div>` +
        grupos[m].map(a => `
          <div class="ctl-item">
            <div style="min-width:0;flex:1 1 auto">
              <div class="ctl-item-t">${esc(a.titulo)}</div>
              <ul>${a.renglones.map(r => `<li>${esc(r)}</li>`).join('')}</ul>
            </div>
            <button class="ctl-bt" type="button" onclick="CtlDocs.abrir('${m}',${Number(a.registro_id) || 0})">Abrir</button>
          </div>`).join('')
      ).join('') + '</div>';
    }
    el.innerHTML = `
      <div class="ctl-ban mal" role="status">
        ${ico('triangle-alert', '⚠')}<span class="ctl-txt"><b>${n} registro${n !== 1 ? 's' : ''}</b> con documentos que ya no coinciden con lo que hay en el sistema.
          <span class="ctl-extra">Lo que tiene el cliente (portal o correo) es de antes de un cambio: hay que reemitir y reenviar.</span></span>
        <button class="ctl-bt" type="button" onclick="CtlDocs.alternar()" aria-expanded="${abierto ? 'true' : 'false'}">${abierto ? 'Ocultar' : 'Ver cuáles'}</button>
        <button class="ctl-bt ctl-bt-icono" type="button" onclick="CtlDocs.cargar()" title="Volver a revisar" aria-label="Volver a revisar">${ico('refresh-cw', '↻')}</button>
      </div>${lista}`;
  }

  async function cargar() {
    if (cargando) return cargando;
    cargando = (async () => {
      try {
        const d = await pedir('ALERTAS_DOCUMENTOS');
        if ((d.status || '') !== 'success') return;
        alertas   = d.alertas || [];
        revisados = d.revisados || 0;
        porClave  = {};
        alertas.forEach(a => { porClave[a.modulo + ':' + a.registro_id] = a; });
        cargado = true;
        pintarBanner();
        pintarMarcas();
      } catch (e) { /* sin conexión: el aviso se queda como estaba */ }
      finally { cargando = null; }
    })();
    return cargando;
  }

  // ── Marcas en las listas ────────────────────────────────────
  /** Lo que pone cada lista junto al registro. Se rellena al llegar los avisos. */
  function marca(modulo, ids) {
    const lista = (Array.isArray(ids) ? ids : [ids]).map(Number).join(',');
    return `<span class="ctl-marca" data-ctl-mod="${modulo}" data-ctl-ids="${lista}">${textoMarca(modulo, lista)}</span>`;
  }
  function textoMarca(modulo, lista) {
    const ids = String(lista).split(',').filter(Boolean);
    const n = ids.filter(id => porClave[modulo + ':' + id]).length;
    if (!n) return '';
    return ico('triangle-alert', '⚠ ') + (ids.length > 1 ? `${n} con documentos desactualizados` : 'Documentos desactualizados');
  }
  function pintarMarcas() {
    document.querySelectorAll('.ctl-marca[data-ctl-mod]').forEach(el => {
      el.innerHTML = textoMarca(el.dataset.ctlMod, el.dataset.ctlIds);
      const a = porClave[el.dataset.ctlMod + ':' + el.dataset.ctlIds];
      el.title = a ? a.renglones.join('\n') : '';
    });
  }

  // ── Comparativa de un registro ──────────────────────────────
  /** "el certificado", "el DC-3", "la credencial": el nombre dentro de una frase. */
  function conArticulo(n) {
    const t = /^[A-Z0-9-]+$/.test(n) ? n : n.charAt(0).toLowerCase() + n.slice(1);
    return (/^credencial/i.test(n) ? 'la ' : 'el ') + t;
  }
  const mayuscula = t => t.charAt(0).toUpperCase() + t.slice(1);

  function renglones(lista) {
    return lista && lista.length ? '<ul>' + lista.map(r => `<li>${esc(r)}</li>`).join('') + '</ul>' : '';
  }

  function htmlDoc(d) {
    const e = d.emitido, v = d.enviado;
    let h = `<div class="ctl-doc"><div class="ctl-doc-n">${esc(d.nombre)}</div>`;
    if (e) {
      const base = e.origen === 'linea_base';
      const que  = e.origen === 'manual' ? 'PDF subido a mano el ' : (base ? 'Emitido antes de este control; se compara desde el ' : 'Generado el ');
      h += `<div>Vigente (portal): ${que}${esc(e.at)}${e.por && !base ? ' por ' + esc(e.por) : ''} — `
        + (e.al_dia ? `<span class="ctl-ok">${ico('circle-check', '✔ ')}coincide con el sistema</span>`
                    : `<span class="ctl-no">${ico('triangle-alert', '⚠ ')}ya no coincide. Cambió desde entonces:</span>` + renglones(e.cambios))
        + '</div>';
      if (!e.al_dia && e.origen === 'manual') {
        h += '<div class="ctl-nota">Es un PDF subido a mano: el sistema no lo puede rehacer. Sube uno corregido o quita el reemplazo.</div>';
      }
    }
    if (v) {
      const base = v.origen === 'linea_base';
      h += `<div>Enviado por correo: ${esc(v.at)}${v.a ? ' a ' + esc(v.a) : ''}${v.veces > 1 ? ` (${v.veces} envíos)` : ''}${base ? ' (según la bitácora de envíos)' : ''} — `
        + (v.al_dia ? `<span class="ctl-ok">${ico('circle-check', '✔ ')}coincide con el sistema</span>`
                    : `<span class="ctl-no">${ico('triangle-alert', '⚠ ')}lo que recibió el cliente ya no coincide. Cambió desde el envío:</span>` + renglones(v.cambios))
        + '</div>';
      if (v.al_dia && v.igual_al_vigente === false) {
        h += '<div class="ctl-nota">El portal tiene una versión más nueva que la del correo, con los mismos datos que imprime este documento.</div>';
      }
    } else if (e) {
      h += '<div class="ctl-nota">No se ha enviado por correo desde que existe este control.</div>';
    }
    return h + '</div>';
  }

  function htmlEstado(e, compacto) {
    const docs   = (e.docs || []).filter(d => d.pieza === null);
    const piezas = (e.docs || []).filter(d => d.pieza !== null);
    if (!docs.length && !piezas.length) {
      return compacto ? '' : '<div class="ctl-caja nada"><div class="ctl-caja-t">Control de documentos</div>Todavía no se ha emitido ningún documento de este registro.</div>';
    }
    if (!e.alerta && compacto) {
      const env = docs.map(d => d.enviado).filter(Boolean).sort((a, b) => (a.at_iso < b.at_iso ? 1 : -1))[0];
      return `<div class="ctl-caja bien ctl-compacta">${ico('circle-check', '✔ ')}<span>Documentos al día con el sistema${env ? ` · último envío ${esc(env.at)}${env.a ? ' a ' + esc(env.a) : ''}` : ''}</span></div>`;
    }

    let h = `<div class="ctl-caja ${e.alerta ? 'mal' : 'bien'}">`;
    h += `<div class="ctl-caja-t">${e.alerta ? ico('triangle-alert', '⚠ ') + '<span>Control de documentos: hay algo que ya no coincide</span>' : ico('circle-check', '✔ ') + '<span>Control de documentos: todo coincide con el sistema</span>'}</div>`;

    (e.cruces || []).forEach(c => {
      h += `<div class="ctl-cruce"><b>${esc(mayuscula(conArticulo(c.a)))} (${esc(c.a_at)}) y ${esc(conArticulo(c.b))} (${esc(c.b_at)}) no dicen lo mismo.</b> `
        + `De lo que dice ${esc(conArticulo(c.a))} a lo que dice ${esc(conArticulo(c.b))}:${renglones(c.cambios)}</div>`;
    });
    if ((e.previos || []).length) {
      h += `<div class="ctl-cruce ctl-previo"><b>Cambios registrados después del último envío</b>, antes de que existiera este control. `
        + `Si el cliente recibió el documento antes de estos cambios, tiene una versión que ya no corresponde:${renglones(e.previos)}</div>`;
    }

    h += docs.map(htmlDoc).join('');

    if (piezas.length) {
      const mal = piezas.filter(d => d.alerta);
      h += `<div class="ctl-doc"><div class="ctl-doc-n">Certificados por pieza</div>${piezas.length} emitido${piezas.length !== 1 ? 's' : ''} — `
        + (mal.length
          ? `<span class="ctl-no">${ico('triangle-alert', '⚠ ')}${mal.length} ya no coincide${mal.length !== 1 ? 'n' : ''}:</span><ul>`
            + mal.slice(0, 12).map(d => `<li><b>${esc(d.pieza)}</b>: ${esc(((d.enviado && !d.enviado.al_dia ? d.enviado.cambios : d.emitido && d.emitido.cambios) || []).join('; '))}</li>`).join('')
            + (mal.length > 12 ? `<li>… y ${mal.length - 12} más</li>` : '') + '</ul>'
          : `<span class="ctl-ok">${ico('circle-check', '✔ ')}todos coinciden</span>`)
        + '</div>';
    }

    if (e.alerta) {
      const qué = [];
      if ((e.cruces || []).length || docs.some(d => d.emitido && !d.emitido.al_dia)) qué.push('reemite (Publicar / Emitir) los documentos marcados para que el portal quede al día');
      if (docs.some(d => d.enviado && !d.enviado.al_dia) || (e.previos || []).length) qué.push('reenvíalos por correo para que el cliente tenga la versión correcta');
      if (piezas.some(d => d.alerta)) qué.push('vuelve a emitir los certificados por pieza');
      if (qué.length) h += `<div class="ctl-que">Qué hacer: ${qué.join('; y ')}.</div>`;
    }
    return h + '</div>';
  }

  /** Pinta la comparativa de un registro en `el`. */
  async function caja(modulo, id, el, opciones) {
    if (!el) return;
    const compacto = !!(opciones && opciones.compacto);
    if (!cajas.some(c => c.el === el)) cajas.push({ el, modulo, id, compacto });
    el.dataset.ctlMod = modulo; el.dataset.ctlId = id;
    if (!el.innerHTML.trim()) el.innerHTML = compacto ? '' : '<div class="ctl-caja nada">Revisando documentos…</div>';
    try {
      const d = await pedir('ESTADO_DOCUMENTOS', { modulo, id });
      if (String(el.dataset.ctlId) !== String(id)) return;     // ya se abrió otro registro
      el.innerHTML = (d.status === 'success') ? htmlEstado(d, compacto) : '';
    } catch (e) { el.innerHTML = ''; }
  }

  /** Varios participantes de una vez: rellena cada `.ctl-docs-per[data-id]`. */
  async function cajasPersonal(contenedor) {
    const els = Array.from((contenedor || document).querySelectorAll('.ctl-docs-per[data-id]'));
    if (!els.length) return;
    els.forEach(el => { if (!cajas.some(c => c.el === el)) cajas.push({ el, modulo: 'personal', id: +el.dataset.id, compacto: true, lote: true }); });
    try {
      const d = await pedir('ESTADO_DOCUMENTOS', { modulo: 'personal', ids: els.map(el => +el.dataset.id) });
      if (d.status !== 'success') return;
      els.forEach(el => {
        const e = (d.estados || {})[el.dataset.id];
        el.innerHTML = e ? htmlEstado(e, true) : '';
      });
    } catch (e) { /* se queda vacío */ }
  }

  function refrescarCajas() {
    for (let i = cajas.length - 1; i >= 0; i--) {
      const c = cajas[i];
      if (!document.body.contains(c.el)) { cajas.splice(i, 1); continue; }
      if (c.lote) continue;
      caja(c.modulo, c.id, c.el, { compacto: c.compacto });
    }
    const per = cajas.filter(c => c.lote).map(c => c.el.closest('.modal-body')).filter(Boolean);
    Array.from(new Set(per)).forEach(m => cajasPersonal(m));
  }

  // ── Ir al registro ──────────────────────────────────────────
  async function abrir(modulo, id) {
    if (modulo === 'equipo') {
      if (typeof verSeccion === 'function') verSeccion('maquinaria');
      const hay = typeof datosGlobal !== 'undefined' && datosGlobal.some(x => +x.fila === +id);
      if (hay && typeof ver === 'function') { ver(+id); return; }
      return abrirSuelto(modulo, id);
    }
    if (modulo === 'accesorio') {
      if (typeof verSeccion === 'function') verSeccion('accesorios');
      if (typeof abrirAccCert === 'function') { abrirAccCert(+id); return; }
      return abrirSuelto(modulo, id);
    }
    if (modulo === 'personal') {
      if (typeof verSeccion === 'function') verSeccion('personal');
      // La lista de sesiones se carga sola al entrar; se espera a que llegue.
      // Si la sesión está en la otra pestaña (pendientes / enviados), se
      // cambia a ésa: los avisos casi siempre son de algo ya enviado.
      let probadas = 0;
      for (let i = 0; i < 40; i++) {
        const gsAhora = window._cursosCertGrupos || [];
        const cargado = typeof perCertCargados === 'undefined' || perCertCargados;
        if (cargado && !gsAhora.some(g => (g.participantes || []).some(p => +p.id === +id))
            && typeof bjPerCur !== 'undefined' && probadas < 2) {
          bjPerCur.elegir(probadas === 0 ? 'env' : 'pend');
          probadas++;
          await new Promise(r => setTimeout(r, 150));
          continue;
        }
        const gs = window._cursosCertGrupos || [];
        const idx = gs.findIndex(g => (g.participantes || []).some(p => +p.id === +id));
        if (idx >= 0 && typeof abrirCursoCert === 'function' && (typeof perCertCargados === 'undefined' || perCertCargados)) {
          abrirCursoCert(idx);
          setTimeout(() => {
            const el = document.querySelector(`.ctl-docs-per[data-id="${+id}"]`);
            const fila = el && el.parentElement;
            if (fila) { fila.scrollIntoView({ block: 'center', behavior: 'smooth' }); fila.classList.add('ctl-resaltar'); }
          }, 250);
          return;
        }
        await new Promise(r => setTimeout(r, 200));
      }
      return abrirSuelto(modulo, id);
    }
  }

  /** Cuando el registro no está en las listas de la pantalla: la comparativa sola. */
  let focoPrevio = null;      // dónde estaba el foco al abrir la ventana suelta
  function cerrarSuelto() {
    const ov = document.getElementById('overlay-ctl-docs');
    if (!ov || !ov.classList.contains('open')) return;
    ov.classList.remove('open');
    // El foco vuelve a donde estaba (el «Abrir» del aviso), si sigue ahí.
    const p = focoPrevio; focoPrevio = null;
    if (p && p.focus && document.body.contains(p)) { try { p.focus({ preventScroll: true }); } catch (e) { p.focus(); } }
  }
  function abrirSuelto(modulo, id) {
    let ov = document.getElementById('overlay-ctl-docs');
    if (!ov) {
      ov = document.createElement('div');
      // Misma receta que las demás ventanas (css/avba-ui.css, sección 14):
      // cabecera con título y ×, que también cierran Escape y «atrás».
      ov.className = 'overlay avba-modal-fondo';
      ov.id = 'overlay-ctl-docs';
      ov.innerHTML = `
        <div class="modal avba-modal avba-modal-md" role="dialog" aria-modal="true" aria-labelledby="ctl-docs-tit">
          <div class="modal-hdr avba-modal-cabecera">
            <div class="modal-hdr-l avba-modal-encabezado"><div class="m-avatar" aria-hidden="true">${ico('file-text', '📄')}</div>
              <div><h2 class="m-title avba-modal-titulo" id="ctl-docs-tit">Control de documentos</h2><p class="m-sub avba-modal-sub" id="ctl-docs-sub"></p></div>
            </div>
            <button class="btn-close avba-modal-cerrar" type="button" aria-label="Cerrar" onclick="CtlDocs.cerrarSuelto()">×</button>
          </div>
          <div class="modal-body avba-modal-cuerpo" id="ctl-docs-body"></div>
        </div>`;
      ov.addEventListener('click', e => { if (e.target === ov) cerrarSuelto(); });
      document.body.appendChild(ov);
    }
    const a = porClave[modulo + ':' + id];
    document.getElementById('ctl-docs-sub').textContent = (MODULO[modulo] || '') + (a ? ' · ' + a.titulo : '');
    if (!ov.classList.contains('open')) focoPrevio = document.activeElement;
    ov.classList.add('open');
    // El teclado entra a la ventana (a su ×): antes se quedaba detrás.
    const x = ov.querySelector('.avba-modal-cerrar');
    if (x) { try { x.focus({ preventScroll: true }); } catch (e) { x.focus(); } }
    caja(modulo, id, document.getElementById('ctl-docs-body'));
  }

  // ── Revisar otra vez después de enviar, publicar o emitir ──
  const ACCIONES = /ENVIAR|PUBLICAR|EMITIR|SUBIR_DOC|GENERAR_CERT|GENERAR_DOC|IMPRIMIR|GENERAR_PDF|RETORNAR|DEVOLVER|ACTUALIZAR/;
  let pendiente = null;
  function programarRevision() {
    clearTimeout(pendiente);
    pendiente = setTimeout(() => { cargar(); refrescarCajas(); }, 1200);
  }
  const _fetch = window.fetch;
  window.fetch = function (url, opts) {
    let accion = '';
    try {
      if (typeof url === 'string' && url.includes('api/index.php')) {
        const m = url.match(/[?&]action=([A-Z_]+)/);
        if (m) accion = m[1];
        const b = opts && opts.body;
        if (!accion && typeof b === 'string') accion = (JSON.parse(b).action || '');
        else if (!accion && b instanceof FormData) accion = String(b.get('action') || '');
      }
    } catch (e) { /* no es JSON: no interesa */ }
    const p = _fetch.apply(this, arguments);
    if (accion && accion !== 'ESTADO_DOCUMENTOS' && accion !== 'ALERTAS_DOCUMENTOS' && ACCIONES.test(accion)) {
      p.then(r => { if (r && r.ok) programarRevision(); }).catch(() => {});
    }
    return p;
  };

  window.CtlDocs = { cargar, alternar() { abierto = !abierto; pintarBanner(); }, marca, caja, cajasPersonal, abrir, pintarMarcas, cerrarSuelto };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => cargar());
  else cargar();
}());
