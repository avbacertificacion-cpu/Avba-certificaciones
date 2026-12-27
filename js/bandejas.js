/* ══════════════════════════════════════════════════════════════
   AVBA — Bandejas: pestañas que separan una lista por su estado

   Certificaciones tenía en una sola lista lo pendiente de enviar y lo ya
   enviado; Calidad, lo pendiente junto con lo devuelto o no conforme. Esto
   pone arriba de cada lista unas pestañas con su contador ("Pendientes de
   enviar · 12", "Enviados · 340"), y la lista muestra sólo la que está
   elegida. Los filtros de cada pantalla siguen funcionando igual, dentro de
   la pestaña.

   Uso:
     const bj = Bandejas.montar({
       id: 'cert-eq',                       // recuerda la pestaña elegida
       antesDe: '#sec-maquinaria .filtros-card',
       tabs: [{ key: 'pend', label: 'Pendientes de enviar', match: r => … }, …],
       alCambiar: () => filtrar(),          // volver a pintar la lista
     });
     // dentro del render:  bj.pintar(todos);  lista = bj.filtrar(todos);
   ══════════════════════════════════════════════════════════════ */
(function () {
  // Con la capa común (css/avba-ui.css) las bandejas son la «píldora» de
  // pestañas (.avba-tabs-pildora): compacta en computadora y a todo lo ancho
  // en teléfono, con el contador de la capa (.avba-tab-cuenta). Sin la capa
  // queda el aspecto de siempre (.bandejas:not(.avba-tabs)).
  const css = document.createElement('style');
  css.textContent = `
    .bandejas:not(.avba-tabs){display:flex;gap:6px;flex-wrap:wrap;margin:0 0 12px;padding:4px;background:var(--gris-bg,#f2f5f9);
      border:1px solid var(--borde,#dde3ea);border-radius:12px}
    .bandeja-btn{flex:1 1 150px;display:flex;align-items:center;justify-content:center;gap:8px;min-height:42px;
      padding:8px 12px;border:none;border-radius:9px;background:transparent;color:var(--texto-sub,#5a6072);
      font-size:13px;font-weight:600;cursor:pointer;font-family:inherit}
    .bandeja-btn:hover{background:rgba(255,255,255,.7)}
    .bandeja-btn.activa{background:#fff;color:var(--azul-dark,#0B2545);box-shadow:0 1px 4px rgba(11,37,69,.12)}
    .bandeja-n{min-width:22px;padding:1px 8px;border-radius:20px;font-size:11px;font-weight:700;
      background:var(--borde,#dde3ea);color:var(--texto,#1a2233)}
    .bandeja-btn.activa .bandeja-n{background:var(--azul,#185FA5);color:#fff}
    .bandeja-btn[data-tono=alerta] .bandeja-n{background:#fdecea;color:#b42318}
    .bandeja-btn.activa[data-tono=alerta] .bandeja-n{background:#b42318;color:#fff}
    .bandeja-btn[data-tono=ok].activa .bandeja-n{background:#2e7d32;color:#fff}
    .bandeja-corto{display:none}
    /* Con la capa: píldora; el contador toma el color del estado de la bandeja */
    .bandejas.avba-tabs{margin:0 0 12px;vertical-align:top}
    .bandejas.avba-tabs .avba-tab:not(.active) .avba-tab-cuenta[data-tono=alerta]{background:var(--avba-bad-fondo);color:var(--avba-bad-txt)}
    .bandejas.avba-tabs .avba-tab.active .avba-tab-cuenta[data-tono=alerta]{background:var(--avba-bad-txt);color:#fff}
    .bandejas.avba-tabs .avba-tab.active .avba-tab-cuenta[data-tono=ok]{background:var(--avba-ok-txt);color:#fff}
    @media (max-width:600px){
      .bandejas:not(.avba-tabs){flex-wrap:nowrap}
      .bandeja-btn{flex:1 1 0;min-width:0;padding:8px 6px;gap:5px;font-size:12px}
      .bandejas.avba-tabs{display:flex;width:100%}
      .bandejas.avba-tabs .avba-tab{flex:1 1 0;min-width:0;padding:0 8px;column-gap:6px}
      .bandeja-largo{display:none}
      .bandeja-corto{display:inline;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    }`;
  document.head.appendChild(css);

  // Hoy las etiquetas son fijas, pero el módulo se reusa: se escapan igual,
  // para que una etiqueta con datos (p. ej. un nombre) no se lea como HTML.
  const esc = s => String(s ?? '').replace(/[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const conCapa = () => {
    try { return getComputedStyle(document.documentElement).getPropertyValue('--avba-ui').trim() === '1'; }
    catch (e) { return false; }
  };
  const leer = k => { try { return localStorage.getItem('bandeja:' + k); } catch (e) { return null; } };
  const guardar = (k, v) => { try { localStorage.setItem('bandeja:' + k, v); } catch (e) {} };

  function montar(op) {
    let activa = leer(op.id);
    if (!op.tabs.some(t => t.key === activa)) activa = op.tabs[0].key;
    let el = null;

    function contenedor() {
      if (el && document.body.contains(el)) return el;
      const ref = typeof op.antesDe === 'string' ? document.querySelector(op.antesDe) : op.antesDe;
      if (!ref) return null;
      el = document.createElement('div');
      el.className = conCapa() ? 'bandejas avba-tabs avba-tabs-pildora' : 'bandejas';
      el.setAttribute('role', 'tablist');
      el.dataset.bandeja = op.id;
      ref.parentNode.insertBefore(el, ref);
      return el;
    }

    const tab = () => op.tabs.find(t => t.key === activa) || op.tabs[0];

    return {
      activa: () => activa,
      /** Sólo lo de la pestaña elegida. */
      filtrar(arr) { const t = tab(); return (arr || []).filter(x => t.match(x)); },
      /** Pinta las pestañas con lo que hay en cada una. */
      pintar(arr) {
        const c = contenedor();
        if (!c) return;
        arr = arr || [];
        const capa = c.classList.contains('avba-tabs');
        c.innerHTML = op.tabs.map(t => {
          const n = arr.filter(x => t.match(x)).length;
          const sel = t.key === activa;
          if (capa) {
            // El color del estado sólo cuando hay algo en la bandeja: un «0»
            // en rojo se leía como un problema.
            return `<button type="button" role="tab" class="avba-tab${sel ? ' active' : ''}"
                    data-key="${esc(t.key)}" aria-selected="${sel}">
                    <span class="bandeja-largo">${esc(t.label)}</span><span class="bandeja-corto">${esc(t.corto || t.label)}</span>
                    <span class="avba-tab-cuenta"${t.tono && n ? ` data-tono="${esc(t.tono)}"` : ''}>${n}</span></button>`;
          }
          // Sin la capa, igual: el color del estado sólo con algo en la bandeja.
          return `<button type="button" role="tab" class="bandeja-btn${sel ? ' activa' : ''}"
                    data-key="${esc(t.key)}"${t.tono && n ? ` data-tono="${esc(t.tono)}"` : ''} aria-selected="${sel}">
                    <span class="bandeja-largo">${esc(t.label)}</span><span class="bandeja-corto">${esc(t.corto || t.label)}</span>
                    <span class="bandeja-n">${n}</span></button>`;
        }).join('');
        c.querySelectorAll('button[data-key]').forEach(b => b.addEventListener('click', () => {
          if (b.dataset.key === activa) return;
          activa = b.dataset.key;
          guardar(op.id, activa);
          if (typeof op.alCambiar === 'function') op.alCambiar();
        }));
      },
      /** Para llevar a alguien directo a una pestaña (p. ej. desde un aviso). */
      elegir(key) {
        if (!op.tabs.some(t => t.key === key)) return;
        activa = key; guardar(op.id, key);
        if (typeof op.alCambiar === 'function') op.alCambiar();
      },
    };
  }

  window.Bandejas = { montar };
}());
