/* ══════════════════════════════════════════════════════════════
   AVBA — Cambio de módulo para cuentas con más de un rol

   Una misma persona puede tener asignados varios módulos: el inspector que
   además entra a Calidad y a Certificaciones. La sesión trabaja con UNO a la
   vez —el rol activo— y esto es lo que permite cambiarlo sin volver a entrar.

   No decide permisos: sólo ofrece los módulos que la cuenta ya tiene. El
   servidor vuelve a comprobar cuáles son al cambiar, así que alterar esta
   lista desde el navegador no abre ninguna puerta.

   Se incluye al final de cada página, después de su interceptor de fetch, que
   es quien pone el token en cada petición.
   ══════════════════════════════════════════════════════════════ */
(function () {
  const API = 'api/index.php';

  const DESTINO = {
    ADMIN:           'admin.html',
    INSPECTOR:       'inspector.html',
    CALIDAD:         'calidad.html',
    CERTIFICACIONES: 'certificaciones.html',
    ADMINISTRATIVO:  'administrativo.html',
  };
  const ETIQUETA = {
    ADMIN:           'Administración',
    INSPECTOR:       'Inspector',
    CALIDAD:         'Calidad',
    CERTIFICACIONES: 'Certificaciones',
    ADMINISTRATIVO:  'Administrativo',
  };

  function sesion() {
    try { return JSON.parse(localStorage.getItem('avba_session') || '{}'); }
    catch (e) { return {}; }
  }

  async function pedir(action, payload) {
    const res = await fetch(API, {
      method: 'POST',
      body: JSON.stringify({ action: action, payload: payload || {} }),
    });
    return res.json();
  }

  async function cambiar(rol) {
    const d = await pedir('CAMBIAR_ROL', { rol: rol });
    if ((d.status || '') !== 'success') {
      // Aviso propio (js/movil.js) si la página lo tiene; si no, el nativo.
      const msg = d.message || 'No se pudo cambiar de módulo.';
      if (typeof window.avbaAviso === 'function') window.avbaAviso(msg, { estado: 'bad' });
      else alert(msg);
      return;
    }
    // El rol guardado se actualiza ANTES de salir: la página de destino lo
    // primero que hace es comprobarlo, y con el anterior rebotaría al login.
    const s = sesion();
    s.rol = d.rol;
    s.roles = d.roles || s.roles;
    localStorage.setItem('avba_session', JSON.stringify(s));
    window.location.href = DESTINO[d.rol] || 'login.html';
  }

  // El rol llega del servidor o de la sesión guardada: va al HTML escapado.
  function esc(t) {
    return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function pintar(actual, roles) {
    const otros = roles.filter(function (r) { return r !== actual && DESTINO[r]; });
    if (!otros.length) return;

    const etqActual = ETIQUETA[actual] || actual;
    const caja = document.createElement('div');
    caja.id = 'avba-cambio-rol';
    // Botón que despliega un grupo de botones (aria-expanded/aria-controls).
    // No se anuncia como «menú»: el panel lleva un título y una nota, y un
    // menú de verdad sólo tiene opciones. Las flechas sí pasan de una a otra.
    // El aria-label dice el módulo actual y para qué sirve: en el teléfono el
    // botón queda redondo, sin el texto.
    caja.innerHTML =
      '<button type="button" id="avba-rol-btn" aria-expanded="false" aria-controls="avba-rol-menu"' +
        ' aria-label="' + esc('Módulo: ' + etqActual + '. Cambiar de módulo') + '">' +
        '<span class="avba-rol-punto" aria-hidden="true"></span>' +
        '<span class="avba-rol-txt">' + esc(etqActual) + '</span>' +
        // Flecha dibujada con bordes: no depende de la hoja de íconos, que no
        // todas las páginas cargan.
        '<span class="avba-rol-flecha" aria-hidden="true"></span>' +
      '</button>' +
      '<div id="avba-rol-menu" role="group" aria-labelledby="avba-rol-tit">' +
        '<div class="avba-rol-tit" id="avba-rol-tit">Cambiar de módulo</div>' +
        otros.map(function (r) {
          return '<button type="button" class="avba-rol-op" data-rol="' + esc(r) + '">' +
                 esc(ETIQUETA[r] || r) + '</button>';
        }).join('') +
        '<div class="avba-rol-pie">Queda registrado con qué módulo trabajas.</div>' +
      '</div>';

    // Colores de la capa común (css/avba-ui.css) con su valor de respaldo
    // para las páginas que todavía no la cargan. Separaciones con márgenes y
    // no con gap: el WebView viejo de Android no conoce gap en flex.
    const css = document.createElement('style');
    css.textContent =
      '#avba-cambio-rol{position:fixed;left:14px;bottom:14px;bottom:calc(14px + env(safe-area-inset-bottom, 0px));' +
        'z-index:9999;font-family:var(--avba-fuente,inherit)}' +
      '#avba-rol-btn{display:flex;align-items:center;min-height:36px;padding:7px 14px 7px 12px;margin:0;' +
        'border-radius:var(--avba-radio-pill,999px);border:1px solid var(--avba-borde-fuerte,#C6D1DE);' +
        'background:var(--avba-superficie,#fff);color:var(--avba-navy,#0B2545);font:inherit;font-size:12.5px;' +
        'font-weight:600;line-height:1.2;cursor:pointer;box-shadow:var(--avba-sombra-2,0 4px 14px rgba(11,37,69,.14));' +
        '-webkit-tap-highlight-color:transparent;transition:border-color .15s ease,background-color .15s ease}' +
      '#avba-rol-btn:hover{border-color:var(--avba-azul,#185FA5)}' +
      '#avba-rol-btn:focus-visible,.avba-rol-op:focus-visible{outline:2px solid var(--avba-azul,#185FA5);outline-offset:2px}' +
      '#avba-cambio-rol.abierto #avba-rol-btn{border-color:var(--avba-azul,#185FA5);background:var(--avba-azul-claro,#E8F1FB)}' +
      '.avba-rol-punto{flex:none;width:8px;height:8px;margin-right:8px;border-radius:50%;' +
        'background:var(--avba-ok-solido,#2E9E5B);box-shadow:0 0 0 3px var(--avba-ok-fondo,#E6F4EA)}' +
      // Apunta hacia arriba (el menú abre hacia arriba) y gira al abrirlo.
      '.avba-rol-flecha{flex:none;width:6px;height:6px;margin:3px 0 0 10px;border-right:1.5px solid currentColor;' +
        'border-bottom:1.5px solid currentColor;opacity:.65;-webkit-transform:rotate(-135deg);transform:rotate(-135deg);' +
        'transition:transform .15s ease,-webkit-transform .15s ease}' +
      '#avba-cambio-rol.abierto .avba-rol-flecha{margin-top:-3px;-webkit-transform:rotate(45deg);transform:rotate(45deg)}' +
      '#avba-rol-menu{display:none;position:absolute;left:0;bottom:calc(100% + 8px);min-width:220px;' +
        'background:var(--avba-superficie,#fff);border:1px solid var(--avba-borde,#DCE3EC);' +
        'border-radius:var(--avba-radio,12px);box-shadow:var(--avba-sombra-3,0 12px 32px rgba(11,37,69,.22));' +
        'padding:6px;overflow:hidden}' +
      '#avba-cambio-rol.abierto #avba-rol-menu{display:block}' +
      '.avba-rol-tit{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;' +
        'color:var(--avba-texto-hint,#5B6576);padding:7px 10px 5px}' +
      '.avba-rol-op{display:block;width:100%;min-height:38px;margin:0;text-align:left;padding:9px 10px;border:none;' +
        'background:none;border-radius:var(--avba-radio-sm,8px);font:inherit;font-size:13.5px;' +
        'color:var(--avba-navy,#0B2545);cursor:pointer;font-weight:600}' +
      '.avba-rol-op:hover{background:var(--avba-azul-claro,#E8F1FB);color:var(--avba-azul-osc,#0C447C)}' +
      '.avba-rol-pie{font-size:11px;color:var(--avba-texto-hint,#5B6576);padding:8px 10px 4px;' +
        'border-top:1px solid var(--avba-borde-suave,#E8EDF3);margin-top:4px;line-height:1.4}' +
      // Dedo: blancos de toque de 44 px.
      '@media (pointer:coarse){#avba-rol-btn{min-height:44px;padding-top:9px;padding-bottom:9px}.avba-rol-op{min-height:44px}}' +
      // Teléfono: botón redondo de 44 (punto verde y flecha; el módulo va en
      // el aria-label) y la página deja 72 px libres abajo. La píldora con el
      // nombre (hasta 152 px) tapaba botones y filtros, y al final de Calidad
      // y Certificaciones la última tarjeta quedaba debajo de ella.
      '@media (max-width:640px){#avba-rol-btn{width:44px;min-width:44px;height:44px;min-height:44px;padding:0;' +
        'justify-content:center}.avba-rol-txt{display:none}.avba-rol-punto{margin-right:0}' +
        '.avba-rol-flecha{margin-left:7px}' +
        'body.avba-con-cambio-rol{padding-bottom:72px;padding-bottom:calc(72px + env(safe-area-inset-bottom, 0px))}}' +
      '@media (prefers-reduced-motion:reduce){#avba-rol-btn,.avba-rol-flecha{transition:none}}' +
      '@media print{#avba-cambio-rol{display:none}}' +
      // Con una ventana abierta se esconde: en teléfono quedaba encima de los
      // últimos botones del modal —tapaba la mitad de "Retornar a calidad"— y
      // ahí no sirve, porque cambiar de módulo cerraría lo que se está viendo.
      'html.avba-ventana-abierta #avba-cambio-rol{display:none}';

    document.head.appendChild(css);
    document.body.appendChild(caja);
    document.body.classList.add('avba-con-cambio-rol');

    const btn = document.getElementById('avba-rol-btn');
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      const abierto = caja.classList.toggle('abierto');
      btn.setAttribute('aria-expanded', abierto ? 'true' : 'false');
    });
    caja.querySelectorAll('.avba-rol-op').forEach(function (op) {
      op.addEventListener('click', function () { cambiar(op.dataset.rol); });
    });
    document.addEventListener('click', function () {
      caja.classList.remove('abierto');
      btn.setAttribute('aria-expanded', 'false');
    });
    document.addEventListener('keydown', function (e) {
      if (!caja.classList.contains('abierto')) return;
      if (e.key === 'Escape' || e.key === 'Esc') {
        caja.classList.remove('abierto');
        btn.setAttribute('aria-expanded', 'false');
        // Si el foco estaba en el menú, regresa al botón (no se pierde en la página).
        if (caja.contains(document.activeElement)) btn.focus();
        return;
      }
      // Con el panel abierto y el foco en él (o en el botón): flechas, Inicio
      // y Fin pasan de una opción a otra.
      if (!caja.contains(document.activeElement)) return;
      const ops = Array.prototype.slice.call(caja.querySelectorAll('.avba-rol-op'));
      const i = ops.indexOf(document.activeElement);
      let j = -1;
      if (e.key === 'ArrowDown' || e.key === 'Down') j = i < 0 ? 0 : (i + 1) % ops.length;
      else if (e.key === 'ArrowUp' || e.key === 'Up') j = i < 0 ? ops.length - 1 : (i - 1 + ops.length) % ops.length;
      else if (e.key === 'Home') j = 0;
      else if (e.key === 'End') j = ops.length - 1;
      if (j < 0 || !ops[j]) return;
      e.preventDefault();
      ops[j].focus();
    });
  }

  async function arrancar() {
    if (!sesion().token) return;
    let d;
    // Los roles se piden al servidor y no se leen de la sesión guardada: si
    // Admin acaba de quitarle uno, el menú no debe seguir ofreciéndolo.
    try { d = await pedir('MIS_ROLES'); } catch (e) { return; }
    if ((d.status || '') !== 'success') return;

    const roles = d.roles || [];
    if (roles.length < 2) return;   // una sola cuenta, un solo módulo: nada que mostrar

    // La sesión guardada se pone al día con lo que dice el servidor.
    const s = sesion();
    if (s.rol !== d.rol || !s.roles) {
      s.rol = d.rol; s.roles = roles;
      localStorage.setItem('avba_session', JSON.stringify(s));
    }
    pintar(d.rol, roles);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', arrancar);
  } else {
    arrancar();
  }
}());
