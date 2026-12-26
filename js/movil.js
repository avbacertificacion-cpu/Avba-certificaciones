/* ══════════════════════════════════════════════════════════════════════
   AVBA — Comportamiento común para teléfono, tablet y computadora

   Acompaña a css/movil.css. Cuatro cosas que el CSS solo no puede hacer:

   1. Avisar que una barra de pestañas tiene más pestañas escondidas, con un
      degradado en el borde que sólo aparece mientras de verdad hay más.
   2. Llevar a la vista la pestaña recién elegida, si quedó medio oculta.
   3. Al cambiar de sección, llevar la pantalla al contenido cuando quedó
      abajo. En el portal del cliente el menú mide más que la pantalla del
      teléfono: se tocaba "Mis Equipos" y el contenido aparecía 975 px abajo,
      fuera de la vista, sin que nada en pantalla cambiara. En computadora
      pasaba lo mismo en menor medida: el contenido empezaba en el último
      cuarto de la pantalla.
   4. En teléfono y tablet, un botón para regresar a ese menú.
   5. En teléfono, las listas como tarjetas en lugar de tablas (sección 7).
   6. Que el botón «atrás» del teléfono cierre la ventana abierta o regrese
      un paso, en lugar de sacar de la pantalla (sección 8).
   ══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const BARRAS = '.tabs-nav, .tabs-admin, .sub-nav, .tabs-sub, .sub-tabs, .modal-tabs, .avba-barra';

  /* ── 1. Degradado de "hay más" ── */
  function marcar(barra) {
    const resto = barra.scrollWidth - barra.clientWidth;
    barra.classList.toggle('avba-mas-der', resto > 4 && barra.scrollLeft < resto - 4);
    barra.classList.toggle('avba-mas-izq', barra.scrollLeft > 4);
  }

  // Cada barra se vuelve a medir sola cuando cambia de tamaño, también al
  // pasar de oculta a visible (los submenús de Calidad y Certificaciones).
  const alCambiarTamano = 'ResizeObserver' in window
    ? new ResizeObserver(entradas => entradas.forEach(e => marcar(e.target)))
    : null;

  function prepararBarras() {
    document.querySelectorAll(BARRAS).forEach(barra => {
      if (barra.dataset.avbaMovil) return;
      barra.dataset.avbaMovil = '1';
      barra.addEventListener('scroll', () => marcar(barra), { passive: true });
      if (alCambiarTamano) alCambiarTamano.observe(barra);
      marcar(barra);
    });
  }

  /* ── 2. La pestaña elegida, a la vista ── */
  function centrarActiva(barra) {
    const activa = barra.querySelector('.active, .activo, .on');
    if (!activa) return;
    const b = barra.getBoundingClientRect();
    const a = activa.getBoundingClientRect();
    if (a.left < b.left || a.right > b.right) {
      barra.scrollBy({ left: (a.left + a.width / 2) - (b.left + b.width / 2), behavior: 'smooth' });
    }
  }

  /* ── 3. Al cambiar de sección, ir al contenido ──
     Se envuelven las funciones con que cada módulo cambia de sección. Los
     onclick del HTML las buscan en window al momento del clic, así que basta
     con reemplazarlas ahí. Para cada una, dónde puede quedar el contenido:
     en Calidad y Certificaciones algunas secciones primero muestran un
     submenú (sub-nav-…) y el contenido va debajo de él. */
  const PANELES = {
    verTab:      id => ['tab-' + id],
    verSeccion:  id => ['sub-nav-' + id, 'sec-' + id],
    verTabAdmin: id => ['tab-sec-' + id],
  };
  const visible = el => el && el.getClientRects().length > 0;

  // Sólo se mueve la pantalla si el cambio lo pidió un toque del usuario: los
  // módulos también llaman a estas funciones al abrir, y ahí brincar hacia
  // abajo escondería el menú antes de que la persona lo viera.
  let ultimoToque = 0;
  document.addEventListener('click', () => { ultimoToque = Date.now(); }, true);

  function encabezadoFijo() {
    const h = document.querySelector('header, .header, .hdr, .topbar');
    return h && /fixed|sticky/.test(getComputedStyle(h).position) ? h.offsetHeight : 0;
  }

  // Sólo se desplaza si el contenido quedó por debajo de la mitad de la
  // pantalla: si ya se ve, no hay que mover nada.
  function irAlContenido(panel) {
    if (!visible(panel) || Date.now() - ultimoToque > 1000) return;
    const top = panel.getBoundingClientRect().top;
    if (top < window.innerHeight * 0.5) return;
    window.scrollTo({ top: window.scrollY + top - encabezadoFijo() - 12, behavior: 'smooth' });
  }

  function envolver() {
    Object.entries(PANELES).forEach(([nombre, candidatos]) => {
      const original = window[nombre];
      if (typeof original !== 'function' || original.__avbaMovil) return;
      const envuelta = function (id) {
        const r = original.apply(this, arguments);
        requestAnimationFrame(() => {
          irAlContenido(candidatos(id).map(c => document.getElementById(c)).find(visible));
          document.querySelectorAll(BARRAS).forEach(b => { marcar(b); centrarActiva(b); });
        });
        return r;
      };
      envuelta.__avbaMovil = true;
      window[nombre] = envuelta;
    });
  }

  /* ── 4. Regresar al menú ──
     En el portal del cliente el menú queda muy arriba una vez que se baja al
     contenido. Un botón flotante lleva de vuelta; sólo aparece en teléfono y
     tablet (css/movil.css) y sólo cuando el menú ya no se ve. */
  function botonMenu() {
    const menu = document.querySelector('.tab-cards-grid');
    if (!menu || !('IntersectionObserver' in window)) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'avba-ir-menu';
    b.setAttribute('aria-label', 'Volver al menú');
    b.innerHTML = '<span aria-hidden="true">☰</span> Menú';
    b.addEventListener('click', () => {
      window.scrollTo({ top: Math.max(0, window.scrollY + menu.getBoundingClientRect().top - encabezadoFijo() - 12), behavior: 'smooth' });
    });
    document.body.appendChild(b);
    // El encabezado fijo tapa la franja de arriba: un menú que sólo asoma
    // detrás de él ya no se ve, aunque técnicamente siga en pantalla.
    const tapa = encabezadoFijo() + 20;
    new IntersectionObserver(([e]) => {
      b.classList.toggle('avba-ir-menu--ver', !e.isIntersecting && e.boundingClientRect.top < tapa);
    }, { rootMargin: '-' + tapa + 'px 0px 0px 0px' }).observe(menu);
  }

  /* ── 5. Ir a las acciones de una ficha ──
     En Certificaciones y Calidad las acciones de un registro van al pie de la
     ficha, debajo de toda la información. En teléfono eso queda varias
     pantallas abajo —en Maquinaria empiezan en el pixel 1192 de una pantalla
     de 844— y no hay nada que avise que ahí hay botones: había que ir a
     buscarlos. Este atajo aparece mientras el pie no se ve y lleva a él. */
  function atajoAcciones() {
    const overlays = document.querySelectorAll('.overlay');
    if (!overlays.length) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'avba-ir-acciones';
    b.innerHTML = 'Acciones <span aria-hidden="true">↓</span>';
    document.body.appendChild(b);

    // El pie de la ficha que está hasta arriba. Si encima hay otra ventana —la
    // de confirmar, por ejemplo— ésa manda y el atajo se esconde.
    function pieActual() {
      const abiertos = [...document.querySelectorAll('.overlay.open')];
      const arriba = abiertos[abiertos.length - 1];
      if (!arriba) return null;
      const pie = arriba.querySelector('.modal-footer');
      return pie && visible(pie) && pie.querySelector('button') ? pie : null;
    }

    let pendiente = false;
    function revisar() {
      if (pendiente) return;
      pendiente = true;
      requestAnimationFrame(() => {
        pendiente = false;
        const pie = pieActual();
        const lejos = !!pie && pie.getBoundingClientRect().top > window.innerHeight - 90;
        b.classList.toggle('avba-ir-acciones--ver', lejos);
      });
    }

    b.addEventListener('click', () => {
      const pie = pieActual();
      if (pie) pie.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    // El scroll del overlay no sube hasta el documento, pero sí se ve en la
    // fase de captura.
    document.addEventListener('scroll', revisar, { capture: true, passive: true });
    window.addEventListener('resize', revisar, { passive: true });
    const obs = new MutationObserver(revisar);
    overlays.forEach(o => obs.observe(o, { attributes: true, attributeFilter: ['class'] }));
  }

  /* ── 6. Ventanas emergentes: saber cuándo hay una abierta ──
     Cada pantalla abre sus ventanas a su manera —clase .open, display por
     estilo, elementos creados al vuelo— y por eso el bloqueo de la página de
     atrás sólo funcionaba con algunas. Aquí se mira lo que de verdad se ve:
     un elemento fijo que cubre casi toda la pantalla y que por nombre es una
     ventana. Mientras haya uno, <html> lleva avba-ventana-abierta
     (css/movil.css, sección 8). */
  const NOMBRE_VENTANA = /overlay|modal|backdrop|^ov-/i;
  const tacto = () => window.matchMedia('(max-width: 1024px), (pointer: coarse)').matches;

  function ventanasAbiertas() {
    const out = [];
    document.querySelectorAll('[id*="overlay"],[id*="modal"],[id^="ov-"],[class*="overlay"],[class*="modal"]').forEach(e => {
      if (e.id && e.id.startsWith('avba-')) return;
      const nombre = (e.id || '') + ' ' + (typeof e.className === 'string' ? e.className : '');
      if (!NOMBRE_VENTANA.test(nombre)) return;
      const s = getComputedStyle(e);
      // pointer-events: none es como Admin, Administrativo y Presupuestos
      // dan por cerrada una ventana: la dejan en display:flex y la apagan
      // con opacidad, que se desvanece en .2 s. Mirando sólo la opacidad,
      // al cerrar todavía se veía "abierta" y la página se quedaba trabada.
      // La opacidad no se mira: al abrir con transición arranca en 0 y la
      // ventana ya está ahí; una invisible que sí recibe toques sería otro
      // defecto, no una ventana cerrada.
      if (s.position !== 'fixed' || s.display === 'none' || s.visibility === 'hidden'
          || s.pointerEvents === 'none') return;
      const r = e.getBoundingClientRect();
      if (r.width < window.innerWidth * 0.85 || r.height < window.innerHeight * 0.85) return;
      out.push(e);
    });
    return out;
  }

  /* El botón de cerrar de cada ventana, agrandado para el dedo. Se busca
     por lo que es —una ×— y no por una clase, porque cada pantalla le puso
     la suya o ninguna. */
  const POSIBLE_CERRAR = 'button, span[onclick], a[onclick], div[onclick]';
  function esCerrar(b) {
    const t = (b.textContent || '').trim();
    const nombre = (b.className && typeof b.className === 'string' ? b.className : '') + ' ' + (b.id || '');
    return /^(×|✕|✖|x)$/i.test(t) || /(^|[-_ ])(close|cerrar)([-_ ]|$)/i.test(nombre);
  }

  function agrandarCerrar(ventana) {
    if (!tacto()) return;
    ventana.querySelectorAll(POSIBLE_CERRAR).forEach(b => {
      if (b.classList.contains('avba-cerrar')) return;
      if (!esCerrar(b)) return;
      const r = b.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const extra = Math.max(4, Math.ceil((44 - Math.min(r.width, r.height)) / 2));
      b.style.setProperty('--avba-cerrar-extra', extra + 'px');
      b.classList.add('avba-cerrar');
      if (getComputedStyle(b).position === 'static') b.classList.add('avba-cerrar-rel');
    });
  }

  function vigilarVentanas() {
    let pendiente = false;
    const revisar = () => {
      if (pendiente) return;
      pendiente = true;
      requestAnimationFrame(() => {
        pendiente = false;
        const abiertas = ventanasAbiertas();
        document.documentElement.classList.toggle('avba-ventana-abierta', abiertas.length > 0);
        abiertas.forEach(agrandarCerrar);
        prepararTarjetas();
        atras.sincronizar();
      });
    };
    new MutationObserver(revisar).observe(document.body, {
      subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style'],
    });
    window.addEventListener('resize', revisar, { passive: true });
    // Las que se abren o cierran con una transición terminan de cambiar sin
    // tocar ningún atributo: se vuelve a mirar cuando acaba.
    document.addEventListener('transitionend', revisar, true);
    document.addEventListener('animationend', revisar, true);
    revisar();
  }

  /* ── 7. Listas como tarjetas en teléfono (css/movil.css, sección 10) ──
     El CSS acomoda cada renglón como tarjeta; aquí se le da lo que necesita
     para hacerlo: a cada celda el título de su columna, cuál es el dato
     principal, cuáles van a todo lo ancho y cuáles están vacías. No se mueve
     ni se envuelve nada: las celdas son las mismas, con los mismos botones.
     Se repite cada vez que la lista se vuelve a pintar, y sólo cambia lo que
     de verdad cambió, para no despertar otra vez al observador. */
  const TEL = window.matchMedia('(max-width: 640px)');
  const CONT_TABLAS = '.tabla-wrap, .table-scroll, .table-wrap, .tbl-wrap';
  const CON_CONTROL = 'img, svg, button, a, input, select, textarea, canvas';
  const CON_BLOQUE = 'div, p, ul, ol, table, textarea, select, input:not([type=checkbox]):not([type=radio]):not([type=hidden])';

  function poner(el, nombre, si) {
    if (el.classList.contains(nombre) !== si) el.classList.toggle(nombre, si);
  }

  function etiquetasDe(t) {
    const cab = t.tHead && t.tHead.rows.length ? t.tHead.rows[t.tHead.rows.length - 1] : null;
    if (!cab) return null;
    const out = [];
    [...cab.cells].forEach(th => {
      // data-etq en el encabezado manda: sirve cuando el título lleva la unidad en otro renglón.
      const txt = th.dataset.etq !== undefined ? th.dataset.etq
                : (th.textContent || '').replace(/[▲▼↑↓⇅]/g, '').replace(/\s+/g, ' ').trim();
      for (let i = 0; i < (th.colSpan || 1); i++) out.push(txt);
    });
    return out;
  }

  // La columna que el encabezado señala como título de la tarjeta
  // (<th data-avba-titulo>); -1 si no señala ninguna y se elige sola.
  function columnaTitulo(t) {
    const cab = t.tHead && t.tHead.rows.length ? t.tHead.rows[t.tHead.rows.length - 1] : null;
    let col = 0, cual = -1;
    if (cab) [...cab.cells].forEach(th => {
      if (cual < 0 && th.dataset.avbaTitulo !== undefined) cual = col;
      col += th.colSpan || 1;
    });
    return cual;
  }

  // El texto propio de una celda. Las opciones de un <select> no cuentan: una
  // celda que sólo tiene una lista desplegable no «dice» nada por sí misma.
  function textoDe(td) {
    let texto = td.textContent || '';
    td.querySelectorAll('select').forEach(s => { texto = texto.replace(s.textContent || '', ''); });
    return texto.replace(/\s+/g, ' ').trim();
  }

  function tarjetas(t) {
    if (t.dataset.avbaTabla === 'fija') return;
    const etqs = etiquetasDe(t);
    if (!etqs || etqs.length < 2) return;
    const colTitulo = columnaTitulo(t);
    poner(t, 'avba-tarjetas', true);
    // Tablas de captura (la prueba de carga): sus campos van de dos en dos.
    const compacta = t.dataset.avbaCompacta !== undefined;
    poner(t, 'avba-compacta', compacta);
    // El pie (renglón de totales) también: sin esto se quedaba como tabla y
    // sus ocho columnas empujaban la lista fuera de la pantalla.
    [...t.tBodies, ...(t.tFoot ? [t.tFoot] : [])].forEach(tb => [...tb.rows].forEach(tr => {
      const celdas = [...tr.cells];
      const unica = celdas.length === 1 && (celdas[0].colSpan || 1) > 1;
      poner(tr, 'avba-fila-unica', unica);
      if (unica) return;
      let col = 0, hayTitulo = false, acciones = 0;
      celdas.forEach(td => {
        const etq = etqs[col] || '';
        const estaCol = col;
        col += td.colSpan || 1;
        if (td.dataset.etq !== etq) td.dataset.etq = etq;
        const texto = textoDe(td);
        const controles = td.querySelector(CON_CONTROL) !== null;
        const vacia = !controles && (texto === '' || /^[—–-]$/.test(texto));
        const titulo = colTitulo >= 0 ? estaCol === colTitulo
                     : !hayTitulo && !vacia && texto.length > 1 && !/^[—–-]$/.test(texto);
        if (titulo) hayTitulo = true;
        const accion = !titulo && etq === '' && td.querySelector('button, a') !== null;
        if (accion) acciones += td.querySelectorAll('button, a').length;
        poner(td, 'avba-vacia', vacia);
        poner(td, 'avba-titulo', titulo);
        poner(td, 'avba-acciones', accion);
        // En las tablas de captura, una lista con opciones largas («NO CONFORME»)
        // no cabe en media tarjeta: se cortaba a «CONFORM».
        const listaLarga = compacta && [...td.querySelectorAll('select')]
          .some(s => [...s.options].some(o => (o.text || '').trim().length > 10));
        poner(td, 'avba-ancha', !titulo && !accion && !vacia
          && (texto.length > 18 || listaLarga || (!compacta && td.querySelector(CON_BLOQUE) !== null)));
      });
      // Con una sola acción («Ver detalle»), tocar la tarjeta la ejecuta.
      poner(tr, 'avba-toca', acciones === 1 && typeof tr.onclick !== 'function');
    }));
    ordenMovil(t);
  }

  /* Los encabezados no se ven en las tarjetas, y con ellos se elegía el
     orden: se ofrece en un selector encima de la lista. Sólo para las tablas
     que ya se ordenaban tocando el encabezado (js/tabla-clientes.js). */
  function ordenMovil(t) {
    const ths = t.tHead ? [...t.tHead.querySelectorAll('th.tc-th')] : [];
    let ctl = t._avbaOrden;
    if (!ths.length) return;
    if (!ctl) {
      ctl = document.createElement('div');
      ctl.className = 'avba-orden';
      ctl.innerHTML = '<span>Ordenar por</span><select aria-label="Ordenar por"></select>'
                    + '<button type="button" aria-label="Invertir el orden"></button>';
      const cont = t.closest(CONT_TABLAS) || t;
      cont.parentNode.insertBefore(ctl, cont);
      t._avbaOrden = ctl;
      ctl.querySelector('select').addEventListener('change', e => {
        const th = [...t.tHead.querySelectorAll('th.tc-th')].find(x => x.dataset.k === e.target.value);
        if (th) th.click();
      });
      ctl.querySelector('button').addEventListener('click', () => {
        const th = t.tHead.querySelector('th.tc-act');
        if (th) th.click();
      });
    }
    const sel = ctl.querySelector('select'), btn = ctl.querySelector('button');
    const limpio = th => (th.textContent || '').replace(/[▲▼]/g, '').trim();
    const firma = ths.map(th => th.dataset.k + ':' + limpio(th)).join('|');
    if (sel.dataset.firma !== firma) {
      sel.innerHTML = '';
      ths.forEach(th => { const o = document.createElement('option'); o.value = th.dataset.k; o.textContent = limpio(th); sel.appendChild(o); });
      sel.dataset.firma = firma;
    }
    const act = ths.find(th => th.classList.contains('tc-act'));
    if (act) {
      if (sel.value !== act.dataset.k) sel.value = act.dataset.k;
      const flecha = /▲/.test(act.textContent) ? '▲' : '▼';
      if (btn.textContent !== flecha) btn.textContent = flecha;
    }
  }

  function prepararTarjetas() {
    if (!TEL.matches) return;
    document.querySelectorAll(CONT_TABLAS).forEach(c => c.querySelectorAll('table').forEach(tarjetas));
    document.querySelectorAll('table[data-avba-tabla="tarjetas"]').forEach(tarjetas);
  }

  // Tocar la tarjeta = tocar su única acción.
  document.addEventListener('click', e => {
    if (!TEL.matches || !e.target.closest) return;
    const tr = e.target.closest('tr.avba-toca');
    if (!tr || e.target.closest('a, button, input, select, textarea, label, summary')) return;
    const b = tr.querySelector('td.avba-acciones button, td.avba-acciones a');
    if (b) b.click();
  });

  /* ── 8. El botón «atrás» del teléfono ──
     En el teléfono, «atrás» —el botón de Android, el gesto del iPhone— es
     como la gente cierra lo que tiene enfrente. Aquí sacaba de la pantalla:
     con la ficha de un registro abierta, o a media inspección, un «atrás»
     regresaba al inicio de sesión.

     La idea es una sola: el historial del navegador lleva la cuenta de qué
     tan «adentro» está la persona. Cada ventana abierta es un nivel, y la
     pantalla puede declarar los suyos (el inspector: módulo y paso). Al
     entrar un nivel se agrega una entrada al historial; al salir con los
     botones de la pantalla, se quita. Y cuando es el teléfono el que
     retrocede, se cierra un nivel de la interfaz: la ventana de hasta arriba
     o, si no hay, lo que la pantalla diga. En el nivel cero, «atrás» hace lo
     de siempre.

     Sólo en teléfono y tablet: con mouse nadie cierra ventanas con «atrás». */
  const atras = (function () {
    let H = 0;              // niveles que el historial cree que hay
    let ocupado = false;    // hay un retroceso nuestro en camino
    let propio = false;     // el próximo popstate lo provocamos nosotros
    let pantalla = null;    // { nivel(): número, retroceder(): void }
    let activo = false;

    const nivelPantalla = () => {
      try { return pantalla ? Math.max(0, pantalla.nivel() | 0) : 0; } catch (e) { return 0; }
    };
    const profundidad = () => ventanasAbiertas().length + nivelPantalla();
    const marca = () => (history.state && history.state.avbaNivel) | 0;

    function sincronizar() {
      if (!activo || ocupado) return;
      const D = profundidad();
      if (D > H) {
        for (let i = H + 1; i <= D; i++) history.pushState({ avbaNivel: i }, '');
        H = D;
      } else if (D < H) {
        // Se salió con los botones de la pantalla: sobran entradas. Sólo se
        // retrocede sobre las nuestras: si la entrada actual es de otro (la
        // página cambió el #hash, por ejemplo), el historial no se toca y las
        // nuestras se recogen cuando la persona pase por ellas.
        const sobran = Math.min(H, marca()) - D;
        H = D;
        if (sobran > 0) {
          ocupado = true; propio = true;
          history.go(-sobran);
          setTimeout(() => { if (ocupado) { ocupado = false; propio = false; H = marca(); sincronizar(); } }, 700);
        }
      }
    }

    /* Qué tocar para cerrar una ventana. Va de lo seguro a lo menos seguro, y
       nunca toca nada que quite, borre o confirme: dentro de las ventanas
       hay × que eliminan una foto, un correo o un renglón, y un «atrás» no
       puede costarle a nadie lo que ya capturó. Si no hay nada claro, no se
       toca nada y la ventana se queda como está. */
    const quita = oc => /quitar|remov|elimin|borrar|delete|descart|rechaz/i
      .test(String(oc || '').replace(/classList\.remove\([^)]*\)/g, ''));
    const cierra = oc => /cerrar|close|cancel|ocultar|hide|classList\.remove\(|display\s*=\s*['"]none/i.test(String(oc || ''));

    function botonDeCierre(v) {
      const cands = [...v.querySelectorAll(POSIBLE_CERRAR)].filter(b => {
        if (!visible(b)) return false;
        const s = getComputedStyle(b);
        return s.visibility !== 'hidden' && s.pointerEvents !== 'none' && !b.disabled;
      });
      const oc = b => b.getAttribute('onclick') || '';
      const nombre = b => (typeof b.className === 'string' ? b.className : '') + ' ' + (b.id || '');
      const texto = b => (b.textContent || '').replace(/\s+/g, ' ').trim();
      // El texto sin la × ni flechas: «Cerrar ✕» es «cerrar», y «✕» sola queda vacío.
      const palabra = b => texto(b).replace(/[×✕✖←‹]/g, '').trim().toLowerCase();
      const esEquis = b => palabra(b) === '' && /[×✕✖]/.test(texto(b));
      // 1. Su clase o su id dicen que cierra: modal-close, btn-close, cerrar…
      return cands.find(b => /(^|[-_ ])(close|cerrar)([-_ ]|$)/i.test(nombre(b)) && !quita(oc(b)))
      // 2. Una × cuyo onclick cierra: cerrarExistentes(), cerrarSelectorPlantilla()…
          || cands.find(b => esEquis(b) && cierra(oc(b)) && !quita(oc(b)))
      // 3. Un botón que dice Cancelar, Cerrar, Volver o Regresar y cierra.
          || cands.find(b => b.tagName === 'BUTTON' && /^(cancelar|cerrar|volver|regresar)$/.test(palabra(b))
                             && (oc(b) === '' || cierra(oc(b))) && !quita(oc(b)))
          || null;
    }

    function cerrarVentana(v) {
      const b = botonDeCierre(v);
      if (b) { b.click(); return true; }
      // Las que se cierran tocando el fondo oscuro.
      if (/event\.target|e\.target|===\s*this|==\s*this/.test(v.getAttribute('onclick') || '')) {
        v.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        return true;
      }
      return false;
    }

    function bajarUnNivel() {
      const abiertas = ventanasAbiertas();
      if (abiertas.length) {
        const z = e => parseInt(getComputedStyle(e).zIndex, 10) || 0;
        const arriba = abiertas.map((e, i) => [e, z(e), i]).sort((a, b) => a[1] - b[1] || a[2] - b[2]).pop()[0];
        cerrarVentana(arriba);
      } else if (pantalla && nivelPantalla() > 0) {
        try { pantalla.retroceder(); } catch (e) {}
      }
    }

    function alRetroceder() {
      const nuevo = marca();
      if (propio) {                       // lo pedimos nosotros: sólo ponerse al día
        propio = false; ocupado = false;
        H = nuevo;
        setTimeout(sincronizar, 0);
        return;
      }
      if (nuevo < H) {                    // la persona retrocedió: un nivel menos en pantalla
        H = nuevo;
        if (profundidad() > nuevo) bajarUnNivel();
      } else {
        H = nuevo;                        // «adelante»: la interfaz no sabe rehacerlo
      }
      // Si algo no se dejó cerrar, o hubo «adelante», el historial se empareja.
      setTimeout(sincronizar, 450);
    }

    function iniciar() {
      if (activo || !tacto() || window.top !== window) return;
      activo = true;
      if (!pantalla && window.AVBA_ATRAS) pantalla = window.AVBA_ATRAS;   // la pantalla declaró sus niveles
      H = marca();                        // tras recargar pueden quedar entradas nuestras
      window.addEventListener('popstate', alRetroceder);
      setTimeout(sincronizar, 300);
    }

    return {
      iniciar,
      sincronizar,
      /** La pantalla declara sus propios niveles: { nivel(), retroceder() }. */
      pantalla(p) { pantalla = p; if (activo) setTimeout(sincronizar, 0); },
    };
  }());
  window.AVBAMovil = { atras: { pantalla: atras.pantalla, sincronizar: atras.sincronizar } };

  function arrancar() {
    prepararBarras();
    envolver();
    botonMenu();
    atajoAcciones();
    atras.iniciar();
    vigilarVentanas();
    if (TEL.addEventListener) TEL.addEventListener('change', prepararTarjetas);
    document.querySelectorAll(BARRAS).forEach(centrarActiva);
    // Barras que se agregan después al documento. Sólo se buscan las nuevas,
    // sin medir nada: esto corre seguido mientras se mueve un mapa.
    let pendiente = false;
    new MutationObserver(() => {
      if (pendiente) return;
      pendiente = true;
      requestAnimationFrame(() => { pendiente = false; prepararBarras(); });
    }).observe(document.body, { childList: true, subtree: true });
    if (!alCambiarTamano) {
      window.addEventListener('resize', () => document.querySelectorAll(BARRAS).forEach(marcar), { passive: true });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', arrancar);
  else arrancar();
}());

/* ══════════════════════════════════════════════════════════════════════
   AVBA — Cerrar sesión en el servidor y abrir descargas sin el token en la URL

   · avbaLogoutServidor(): avisa al servidor (acción LOGOUT) para que el token
     deje de valer. Borrar localStorage no bastaba: quien hubiera copiado el
     token —del historial, de una PC compartida— seguía entrando hasta 8 horas.
   · avbaTicketDescarga() / avbaUrlDescarga(url) / avbaAbrirDescarga(url):
     descargar.php se abre con un ticket (acción TICKET_DESCARGA) en lugar del
     token de sesión. El ticket sólo sirve para descargar, vence solo y muere
     con la sesión; el token ya no queda en el historial ni en los registros.
     avbaUrlDescarga también convierte la URL directa de un archivo de una
     carpeta protegida (uploads/participantes/documentos, avba/personal…) en
     su enlace de descargar.php: directo, el servidor la niega.
   · avbaMotivoSinTicket(): por qué no hubo ticket ('sesion', 'servidor',
     'red'…), para decidir si vale la pena el respaldo con &token=.

   Todo va contra 'api/index.php' relativo: en la app nativa js/app-shell.js
   lo manda al servidor. Ninguna de estas funciones lanza errores.
   ══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  const API = 'api/index.php';

  function tokenSesion() {
    try { return (JSON.parse(localStorage.getItem('avba_session') || '{}') || {}).token || ''; }
    catch (_) { return ''; }
  }

  /* Promesa que se resuelve sola con 'valor' si 'p' tarda más de 'ms' */
  function conLimite(p, ms, valor) {
    return new Promise(function (ok) {
      const t = setTimeout(function () { ok(valor); }, ms);
      Promise.resolve(p).then(function (v) { clearTimeout(t); ok(v); }, function () { clearTimeout(t); ok(valor); });
    });
  }

  function opcionesPost(accion, tok, keepalive) {
    return {
      method: 'POST',
      // El token en la cabecera y en el cuerpo: algunas pantallas reescriben el
      // cuerpo con la sesión guardada, que al cerrar sesión puede ya no estar.
      headers: { 'Content-Type': 'application/json', 'X-Token': tok },
      body: JSON.stringify({ action: accion, token: tok }),
      cache: 'no-store',
      keepalive: !!keepalive,
    };
  }

  /* ── Ticket de descarga (uno por sesión, guardado en memoria) ── */
  let guardado = null;     // { token, ticket, vence }
  let enCurso = null;      // { token, promesa }
  let fallo = null;        // { token, motivo }: por qué no hubo ticket la última vez

  /**
   * Promise<string>: un ticket de descarga vigente de la sesión actual, o ''
   * si no hay sesión, no hay señal o el servidor no lo dio. Reutiliza el que
   * ya tiene mientras le queden más de 2 minutos. Por qué no lo hubo lo dice
   * avbaMotivoSinTicket().
   */
  function avbaTicketDescarga() {
    const tok = tokenSesion();
    if (!tok) return Promise.resolve('');
    if (guardado && guardado.token === tok && Date.now() < guardado.vence) return Promise.resolve(guardado.ticket);
    if (enCurso && enCurso.token === tok) return enCurso.promesa;
    // 'red' mientras no llegue respuesta (sin señal, tiempo agotado); con
    // respuesta, 'sesion' si es 401 (la sesión ya no vale) y si no 'servidor'.
    let motivo = 'red';
    let peticion;
    try { peticion = fetch(API, opcionesPost('TICKET_DESCARGA', tok, false)); }
    catch (_) { peticion = Promise.reject(); }
    const promesa = conLimite(
      peticion.then(function (r) {
        if (!r) return null;
        motivo = r.status === 401 ? 'sesion' : 'servidor';
        return r.ok ? r.json() : null;
      }).then(function (d) {
        if (!d || d.status !== 'success' || !/^[a-f0-9]{64}$/.test(String(d.ticket || ''))) return '';
        const segundos = Math.max(0, (+d.ttl || 0) - 120);
        guardado = { token: tok, ticket: d.ticket, vence: Date.now() + segundos * 1000 };
        return d.ticket;
      }),
      8000, ''
    ).then(function (t) {
      if (enCurso && enCurso.promesa === promesa) enCurso = null;
      fallo = t ? null : { token: tok, motivo: motivo };
      return t || '';
    });
    enCurso = { token: tok, promesa: promesa };
    return promesa;
  }

  /**
   * Por qué la última petición de ticket de esta sesión no dio uno:
   *   ''           sí hubo ticket (o todavía no se pidió)
   *   'sin_sesion' no hay sesión guardada
   *   'sesion'     el servidor contestó 401: la sesión venció o se cerró
   *   'servidor'   el servidor contestó otra cosa (error, otra versión…)
   *   'red'        no hubo respuesta (sin señal o tardó más de 8 s)
   * Sólo con 'servidor' o 'red' tiene sentido el respaldo con &token=: con
   * 'sesion' el token tampoco vale y en la URL sólo quedaría en el historial.
   */
  function avbaMotivoSinTicket() {
    const tok = tokenSesion();
    if (!tok) return 'sin_sesion';
    return fallo && fallo.token === tok ? fallo.motivo : '';
  }

  function esDescarga(u) { return /(^|\/)descargar\.php$/i.test(u.split(/[?#]/)[0]); }

  /* Las carpetas de uploads/ cerradas al acceso directo: lo mismo que
     AVBA_CARPETAS_PROTEGIDAS en api/helpers.php (si cambia allá, cambia
     aquí). Sus archivos sólo se entregan por descargar.php?tipo=archivo. */
  const CARPETAS_PROTEGIDAS = ['participantes/documentos', 'avba/personal', 'personal_cliente/docs',
                               'solicitudes', 'firmas', 'impresiones'];

  /* Ruta dentro de uploads/ si 'u' apunta a un archivo de una carpeta
     protegida, en cualquiera de las formas guardadas en la base: 'uploads/…',
     '/uploads/…', 'http(s)://dominio/uploads/…', '//dominio/uploads/…', con
     consulta o ancla, nombre codificado (%20) o barras repetidas. Si no, ''.
     Igual que rutaArchivoProtegido() de helpers.php: nada que pueda salirse
     de la carpeta ('..', ocultos, barras invertidas, caracteres de control). */
  function rutaProtegida(u) {
    if (!u || u.length > 2000) return '';
    let p = u;
    const m = /^(?:[a-z][a-z0-9+.\-]*:)?\/\/[^\/?#]*(.*)$/i.exec(p);
    if (m) p = m[1];
    else if (/^[a-z][a-z0-9+.\-]*:/i.test(p)) return '';        // data:, blob:, mailto:…
    p = p.replace(/[?#][\s\S]*$/, '');
    try { p = decodeURIComponent(p); } catch (_) { return ''; }
    p = ('/' + p.replace(/^\/+/, '')).replace(/\/{2,}/g, '/');
    const i = p.indexOf('/uploads/');
    if (i < 0) return '';
    const rel = p.slice(i + '/uploads/'.length);
    if (!rel || rel.length > 500 || /[\u0000-\u001f\u007f\\]/.test(rel)) return '';
    if (rel.split('/').some(function (s) { return !s || s.charAt(0) === '.'; })) return '';
    return CARPETAS_PROTEGIDAS.some(function (c) { return rel.indexOf(c + '/') === 0; }) ? rel : '';
  }

  /* Una URL absoluta de descargar.php que no es de este mismo origen —la
     guardada con el dominio de producción en http mientras la pantalla está
     en https, o la de otro dominio— se cambia por su ruta en este servidor:
     así no baja a http ni el ticket o el token viajan a otro sitio. En la app,
     la dirección del servidor (AVBAApp.servidor) ya es la buena y se deja. */
  function enEsteServidor(u) {
    const m = /^(?:[a-z][a-z0-9+.\-]*:)?\/\/[^\/?#]*(.*)$/i.exec(u);
    if (!m) return u;                                   // ya es relativa
    try { if (location.origin && location.origin !== 'null' && u.indexOf(location.origin + '/') === 0) return u; } catch (_) {}
    const srv = window.AVBAApp && window.AVBAApp.servidor;
    if (srv && u.indexOf(String(srv)) === 0) return u;
    return '/' + m[1].replace(/^\/+/, '');
  }

  /* Valor del parámetro 'k' de la URL ('' si no viene) */
  function parametro(u, k) {
    const s = u.split('#')[0];
    const q = s.indexOf('?');
    if (q < 0) return '';
    const partes = s.slice(q + 1).split('&');
    for (let i = 0; i < partes.length; i++) {
      const kv = partes[i].split('=');
      let n = kv[0];
      try { n = decodeURIComponent(n); } catch (_) {}
      if (n.toLowerCase() !== k) continue;
      let v = kv.slice(1).join('=');
      try { v = decodeURIComponent(v); } catch (_) {}
      return v;
    }
    return '';
  }

  /* Quita de la URL los parámetros 'nombres' (token, ticket) que ya trajera */
  function quitarParametros(u, nombres) {
    const h = u.indexOf('#');
    const ancla = h >= 0 ? u.slice(h) : '';
    const s = h >= 0 ? u.slice(0, h) : u;
    const q = s.indexOf('?');
    if (q < 0) return u;
    const quedan = s.slice(q + 1).split('&').filter(function (p) {
      if (!p) return false;
      let k = p.split('=')[0];
      try { k = decodeURIComponent(k); } catch (_) {}
      return nombres.indexOf(k.toLowerCase()) < 0;
    });
    return s.slice(0, q) + (quedan.length ? '?' + quedan.join('&') : '') + ancla;
  }

  function agregarParametro(u, k, v) {
    const h = u.indexOf('#');
    const ancla = h >= 0 ? u.slice(h) : '';
    const s = h >= 0 ? u.slice(0, h) : u;
    return s + (s.indexOf('?') >= 0 ? '&' : '?') + k + '=' + encodeURIComponent(v) + ancla;
  }

  /**
   * Promise<string>: la URL lista para abrir, con un ticket de descarga.
   *
   *  · descargar.php (relativa, '/descargar.php', con dominio, o ya con
   *    ticket o token): se le quita el token o ticket que trajera y se le pone
   *    un ticket vigente. Con dominio de otro origen queda la ruta en este
   *    servidor (enEsteServidor).
   *  · Un archivo de una carpeta protegida en cualquiera de sus formas
   *    ('uploads/…', '/uploads/…', 'http(s)://dominio/uploads/…'): pasa a
   *    descargar.php?tipo=archivo&f=…, porque directo el servidor lo niega.
   *  · Cualquier otra URL se devuelve igual.
   *
   * Si no se pudo obtener un ticket nuevo: el que ya traía el enlace (lo firmó
   * el servidor para esta sesión) y, si no traía, &token= como antes, pero
   * sólo cuando el fallo no fue de sesión (avbaMotivoSinTicket 'servidor' o
   * 'red'): ahí el token sí vale y descargar.php lo acepta, así nadie se
   * queda sin su documento. Con 401 el token tampoco serviría: no se pone.
   * Nunca falla.
   */
  function avbaUrlDescarga(url) {
    let u = '';
    try { u = url == null ? '' : String(url); } catch (_) { return Promise.resolve(''); }
    const original = u;
    u = u.trim();
    if (!u) return Promise.resolve(original);
    let previo = '';
    if (esDescarga(u)) {
      // '&amp;' viene de un enlace copiado de HTML: con él, f y ticket no se leían.
      u = enEsteServidor(u.replace(/&amp;/gi, '&'));
      previo = parametro(u, 'ticket').toLowerCase();
      if (!/^[a-f0-9]{64}$/.test(previo)) previo = '';
      u = quitarParametros(u, ['token', 'ticket']);
    } else {
      const rel = rutaProtegida(u);
      if (!rel) return Promise.resolve(original);
      const h = u.indexOf('#');
      u = 'descargar.php?tipo=archivo&f=' + encodeURIComponent(rel) + (h >= 0 ? u.slice(h) : '');
    }
    return avbaTicketDescarga().then(function (t) {
      if (t) return agregarParametro(u, 'ticket', t);
      if (previo) return agregarParametro(u, 'ticket', previo);
      const tok = tokenSesion();
      const m = avbaMotivoSinTicket();
      return tok && (m === 'servidor' || m === 'red') ? agregarParametro(u, 'token', tok) : u;
    }, function () { return u; });
  }

  /**
   * Abre una descarga en otra pestaña (o en el navegador interno de la app).
   *
   * 'url' puede ser el texto de la URL o una promesa que la entrega (p. ej. el
   * expediente que primero se genera en el servidor). La pestaña se abre en
   * blanco EN EL MOMENTO del clic, porque el navegador bloquea las que se
   * abren después de esperar una respuesta; cuando llegan la URL y el ticket,
   * se le pone la dirección. Si el navegador la bloqueó de todos modos, se
   * abre en esta misma pestaña.
   *
   * enLaMisma = true para lo que se descarga como archivo (el Excel del
   * informe): no hace falta otra pestaña, la pantalla no se va.
   *
   * Devuelve Promise<boolean>: true si se abrió, false si no había nada que
   * abrir (URL vacía o que no es un documento) o se cerró la pestaña antes.
   * Si 'url' era una promesa y falló, cierra la pestaña en blanco y falla con
   * el mismo error, para que la pantalla muestre su mensaje; quien no atiende
   * el resultado (un clic que sólo abre) no deja una promesa rechazada suelta.
   */
  function avbaAbrirDescarga(url, enLaMisma) {
    const app = !!(window.AVBAApp && window.AVBAApp.esApp);
    let w = null;
    if (!enLaMisma) {
      try { w = window.open('', '_blank'); } catch (_) { w = null; }
      if (w && w.closed) w = null;               // bloqueada
      if (w) {
        try { w.opener = null; } catch (_) {}
        try { w.document.title = 'AVBA'; w.document.body.textContent = 'Preparando el documento…'; } catch (_) {}
      }
    }
    const cerrar = function () { if (w) try { w.close(); } catch (_) {} };
    const resultado = Promise.resolve(url).then(function (v) {
      return avbaUrlDescarga(v).then(function (u) {
        try {
          if (!u || !esDocumento(u, app)) { cerrar(); return false; }
          if (w) {
            if (w.closed) return false;          // la cerró quien la pidió
            let destino = u;
            if (!app) { try { destino = new URL(u, location.href).href; } catch (_) {} }
            try { w.location.href = destino; return true; } catch (_) {}
          }
          // Sin pestaña nueva: en la app, al navegador interno (navegar aquí
          // buscaría el archivo dentro del teléfono); en el navegador, aquí mismo.
          if (app) window.open(u);
          else location.href = u;
          return true;
        } catch (_) {
          cerrar();
          return false;
        }
      });
    }, function (e) {
      cerrar();
      throw e;
    });
    resultado.catch(function () {});             // quien espera (.catch, await) recibe el error igual
    return resultado;
  }

  /* Sólo se abre lo que puede ser un documento: rutas de este sitio, http(s)
     y blob:. Una dirección 'javascript:' o 'data:' que viniera en los datos
     se ejecutaría en la pestaña nueva, que comparte el origen con la pantalla.
     En la app, lo relativo es del servidor (js/app-shell.js lo manda allá). */
  function esDocumento(u, app) {
    let base = location.href;
    if (app && window.AVBAApp && window.AVBAApp.servidor) base = String(window.AVBAApp.servidor);
    try { return /^(https?|blob):$/i.test(new URL(u, base).protocol); } catch (_) { return false; }
  }

  /**
   * Cierra la sesión en el servidor (acción LOGOUT). Llamarla ANTES de borrar
   * 'avba_session'; sin token no hace nada. Sale aunque no haya señal: se
   * resuelve a más tardar en 1.5 s (true si el servidor contestó), nunca
   * falla, y la petición sigue aunque la pantalla se vaya (keepalive).
   *
   *   avbaLogoutServidor(); localStorage.removeItem('avba_session'); location.href = 'login.html';
   */
  function avbaLogoutServidor(tokenOpcional) {
    let tok = '';
    try { tok = (typeof tokenOpcional === 'string' && tokenOpcional) ? tokenOpcional : tokenSesion(); } catch (_) {}
    guardado = null;
    enCurso = null;
    fallo = null;
    if (!tok) return Promise.resolve(false);
    let p;
    try {
      // Algunos navegadores rechazan keepalive en peticiones con cabeceras
      // propias (la app las manda a otro dominio): se reintenta sin él.
      p = fetch(API, opcionesPost('LOGOUT', tok, true))
        .catch(function () { return fetch(API, opcionesPost('LOGOUT', tok, false)); })
        .then(function (r) { return !!(r && r.ok); });
    } catch (_) {
      return Promise.resolve(false);
    }
    return conLimite(p, 1500, false);
  }

  window.avbaLogoutServidor = avbaLogoutServidor;
  window.avbaTicketDescarga = avbaTicketDescarga;
  window.avbaMotivoSinTicket = avbaMotivoSinTicket;
  window.avbaUrlDescarga = avbaUrlDescarga;
  window.avbaAbrirDescarga = avbaAbrirDescarga;
}());
