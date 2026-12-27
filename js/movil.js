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
   7. Que la tecla Escape cierre la ventana de hasta arriba (sección 9).
   8. Que el teclado del teléfono no tape los botones de una ventana
      (sección 10).
   9. En teléfono, el nombre de quien está en sesión bajo el título del
      encabezado (sección 11).

   Más abajo, en este mismo archivo: cerrar sesión en el servidor y abrir
   descargas sin el token en la URL, y los diálogos propios (avbaDialogo,
   avbaConfirmar, avbaAviso y avbaToast) que reemplazan a prompt(),
   confirm() y alert().
   ══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  // .avba-tabs son las pestañas de la capa de diseño (css/avba-ui.css).
  const BARRAS = '.tabs-nav, .tabs-admin, .sub-nav, .tabs-sub, .sub-tabs, .modal-tabs, .avba-barra, .avba-tabs';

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
  // La activa se marca como cada pantalla acostumbra: con una clase o con
  // aria-selected / aria-current (las pestañas avba-tab aceptan cualquiera;
  // las píldoras que son filtros de alternar, también aria-pressed).
  const ACTIVA = '.active, .activo, .on, [aria-selected="true"], [aria-current]:not([aria-current="false"]), .avba-tabs-pildora .avba-tab[aria-pressed="true"]';
  function centrarActiva(barra) {
    const activa = barra.querySelector(ACTIVA);
    if (!activa) return;
    const b = barra.getBoundingClientRect();
    const a = activa.getBoundingClientRect();
    if (a.left < b.left || a.right > b.right) {
      barra.scrollBy({ left: (a.left + a.width / 2) - (b.left + b.width / 2), behavior: 'smooth' });
    }
  }
  // Las pestañas avba-tab las cambia cada pantalla con su propio código (no
  // pasan por verTab ni verSeccion): al tocar una que quedó medio oculta en
  // el borde, se trae a la vista en cuanto la pantalla la marca activa.
  document.addEventListener('click', e => {
    const barra = e.target && e.target.closest ? e.target.closest('.avba-tabs') : null;
    if (barra) requestAnimationFrame(() => { marcar(barra); centrarActiva(barra); });
  });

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
    // Ícono de la capa y no «☰»: ese glifo no viene en la letra y cada
    // teléfono lo dibujaba con otra (css/avba-ui.css, íconos).
    b.innerHTML = '<span class="ico ico-menu" aria-hidden="true"></span>Menú';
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
      // Una ficha que ya adoptó la capa de diseño (.avba-modal) deja su pie
      // siempre a la vista, pegado abajo: ahí el atajo sólo lo taparía.
      if (!pie || pie.closest('.avba-modal')) return null;
      return visible(pie) && pie.querySelector('button') ? pie : null;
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
    // Cambiar de pestaña dentro de la ficha (QR y vigencia es corta) acerca
    // o aleja el pie sin scroll ni cambio de clase: el atajo se quedaba
    // encima de «Habilitar en portal» y el toque caía en él. Se vuelve a
    // mirar después de cada toque y cuando la ficha cambia de alto.
    document.addEventListener('click', revisar, { passive: true });
    if ('ResizeObserver' in window) {
      const alto = new ResizeObserver(revisar);
      overlays.forEach(o => { if (o.firstElementChild) alto.observe(o.firstElementChild); });
    }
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
  const VV = window.visualViewport || null;    // la parte de la página que se ve (sección 10)

  function ventanasAbiertas() {
    const out = [];
    // Con el teclado del teléfono abierto, las ventanas de la capa de diseño
    // se encogen a la parte que se ve (sección 10). Se miden contra esa parte
    // y no contra la pantalla entera: si no, una ventana abierta pasaba por
    // cerrada mientras se escribe y el botón «atrás» perdía la cuenta. Se
    // descuenta justo lo que la sección 10 le quita (sus dos variables), así
    // que acercar la página con dos dedos no cambia nada.
    const estilo = document.documentElement.style;
    const altoVisto = window.innerHeight
      - (parseFloat(estilo.getPropertyValue('--avba-vv-abajo')) || 0)
      - (parseFloat(estilo.getPropertyValue('--avba-vv-arriba')) || 0);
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
      if (r.width < window.innerWidth * 0.85 || r.height < altoVisto * 0.85) return;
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

  /* Y su nombre, para quien usa lector de pantalla: una × sola se anuncia
     como «multiplicación», o no se anuncia. Sólo a las que de verdad
     cierran —por su clase o por lo que hace su onclick—, nunca a las × que
     quitan una foto o un renglón. Las que ya tienen nombre se dejan. */
  function nombrarCerrar(ventana) {
    ventana.querySelectorAll('button').forEach(b => {
      if (b.hasAttribute('aria-label') || b.hasAttribute('aria-labelledby') || b.getAttribute('title')) return;
      if (!/^[×✕✖]$/.test((b.textContent || '').trim())) return;
      const oc = b.getAttribute('onclick') || '';
      const nombre = (typeof b.className === 'string' ? b.className : '') + ' ' + (b.id || '');
      if (quita(oc) || quita(nombre)) return;
      if (/(^|[-_ ])(close|cerrar)([-_ ]|$)/i.test(nombre) || cierra(oc)) b.setAttribute('aria-label', 'Cerrar');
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
        const html = document.documentElement;
        html.classList.toggle('avba-ventana-abierta', abiertas.length > 0);
        // ¿La página tiene barra de desplazamiento? Sólo entonces se le guarda
        // el lugar (css/movil.css, sección 8). Con una ventana abierta no se
        // vuelve a medir: ahí la barra se esconde a propósito.
        if (!abiertas.length) poner(html, 'avba-con-barra', html.scrollHeight > html.clientHeight + 1);
        abiertas.forEach(agrandarCerrar);
        abiertas.forEach(nombrarCerrar);
        prepararTarjetas();
        prepararAvisos();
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
  // .avba-tabla es el contenedor de tabla de la capa de diseño (css/avba-ui.css).
  const CONT_TABLAS = '.tabla-wrap, .table-scroll, .table-wrap, .tbl-wrap, .avba-tabla';
  const CON_CONTROL = 'img, svg, button, a, input, select, textarea, canvas';
  const CON_BLOQUE = 'div, p, ul, ol, table, textarea, select, input:not([type=checkbox]):not([type=radio]):not([type=hidden])';
  // Campos donde se escribe o se elige: un renglón que los tiene es de captura.
  const CAMPOS = 'input:not([type=hidden]), select, textarea, [contenteditable]:not([contenteditable="false"])';
  // Acciones que borran o deshacen: nunca se pulsan con un toque en la tarjeta.
  const PELIGROSA = /^(eliminar|borrar|quitar|dar de baja|baja|rechazar|cancelar|anular|desactivar|revocar)\b/i;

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

  // ¿La acción de la tarjeta borra, quita o rechaza? (por su clase o su nombre)
  function esPeligrosa(b) {
    const clase = typeof b.className === 'string' ? b.className : '';
    if (/(^|\s)(avba-btn-danger|avba-btn-danger-outline|btn-danger|danger)(\s|$)/.test(clase)) return true;
    const nombre = (b.getAttribute('aria-label') || b.getAttribute('title') || b.textContent || '').replace(/\s+/g, ' ').trim();
    return PELIGROSA.test(nombre);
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
        // Fechas, folios y montos (.nowrap, .num) no se parten (css/movil.css):
        // si son largos, a todo lo ancho, o «AVBA-2026-000481» no cabe en media tarjeta.
        const sinPartir = td.matches('.nowrap, .num, .avba-nowrap') && texto.length > 12;
        poner(td, 'avba-ancha', !titulo && !accion && !vacia
          && (texto.length > 18 || listaLarga || sinPartir || (!compacta && td.querySelector(CON_BLOQUE) !== null)));
      });
      // Con una sola acción («Ver detalle»), tocar la tarjeta la ejecuta. Nunca
      // en una tabla de captura ni en un renglón con campos, ni si la acción
      // borra: en las partidas de Presupuestos, un toque junto a un campo
      // pulsaba «Quitar» y la partida desaparecía sin preguntar.
      let toca = acciones === 1 && typeof tr.onclick !== 'function' && !compacta && tr.querySelector(CAMPOS) === null;
      if (toca) {
        const b = tr.querySelector('td.avba-acciones button, td.avba-acciones a');
        toca = !!b && !esPeligrosa(b);
      }
      poner(tr, 'avba-toca', toca);
    }));
    ordenMovil(t);
  }

  /* Los encabezados no se ven en las tarjetas, y con ellos se elegía el
     orden: se ofrece en un selector encima de la lista. Sólo para las tablas
     que ya se ordenaban tocando el encabezado (js/tabla-clientes.js).
     Selector y botón son de la capa (avba-input, avba-btn avba-btn-icon):
     44 px al dedo, flecha propia del selector y la del orden como ícono,
     no con «▲/▼», que no vienen en la letra. */
  function ordenMovil(t) {
    const ths = t.tHead ? [...t.tHead.querySelectorAll('th.tc-th')] : [];
    let ctl = t._avbaOrden;
    if (!ths.length) return;
    if (!ctl) {
      ctl = document.createElement('div');
      ctl.className = 'avba-orden';
      ctl.innerHTML = '<span class="avba-orden-etq">Ordenar por</span>'
                    + '<select class="avba-input" aria-label="Ordenar por"></select>'
                    + '<button type="button" class="avba-btn avba-btn-icon" aria-label="Invertir el orden">'
                    + '<span class="ico ico-arrow-down" aria-hidden="true"></span></button>';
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
      // La dirección sale de aria-sort; el ▲/▼ oculto del encabezado queda de
      // respaldo para una tabla que no lo ponga.
      const sort = act.getAttribute('aria-sort');
      const asc = sort ? sort === 'ascending' : /▲/.test(act.textContent);
      const ico = btn.querySelector('.ico');
      const clase = 'ico ico-' + (asc ? 'arrow-up' : 'arrow-down');
      if (ico && ico.className !== clase) ico.className = clase;
      const etq = (asc ? 'Orden ascendente' : 'Orden descendente') + ': invertir';
      if (btn.getAttribute('aria-label') !== etq) btn.setAttribute('aria-label', etq);
    }
  }

  function prepararTarjetas() {
    if (!TEL.matches) return;
    document.querySelectorAll(CONT_TABLAS).forEach(c => {
      c.querySelectorAll('table').forEach(tarjetas);
      // Con la tabla hecha tarjetas, el marco de .avba-tabla sobra (avba-ui.css).
      if (c.classList.contains('avba-tabla')) poner(c, 'avba-con-tarjetas', c.querySelector('table.avba-tarjetas') !== null);
    });
    document.querySelectorAll('table[data-avba-tabla="tarjetas"]').forEach(tarjetas);
  }

  /* Avisos de la capa (.avba-aviso) con un botón al final: en teléfono
     angosto el botón baja a su propio renglón (css/avba-ui.css, sección 13).
     El CSS no puede saber cuáles traen botón sin :has(), que el WebView viejo
     no conoce: aquí se marcan con avba-aviso-accion. */
  const AVISOS = document.getElementsByClassName('avba-aviso');
  function prepararAvisos() {
    for (let i = 0; i < AVISOS.length; i++) {
      const a = AVISOS[i];
      let con = false;
      for (let j = 0; j < a.children.length && !con; j++) con = a.children[j].classList.contains('avba-btn');
      poner(a, 'avba-aviso-accion', con);
    }
  }

  // Tocar la tarjeta = tocar su única acción.
  document.addEventListener('click', e => {
    if (!TEL.matches || !e.target.closest) return;
    const tr = e.target.closest('tr.avba-toca');
    if (!tr || e.target.closest('a, button, input, select, textarea, label, summary, [contenteditable]')) return;
    // Por si el renglón cambió (le pusieron un campo) y todavía no se revisa.
    if (tr.querySelector(CAMPOS) || tr.closest('table[data-avba-compacta]')) return;
    const b = tr.querySelector('td.avba-acciones button, td.avba-acciones a');
    if (b && !esPeligrosa(b)) b.click();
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

     Sólo en teléfono y tablet: con mouse nadie cierra ventanas con «atrás».

     Un cuidado con los retrocesos que pide esta sección (history.go): el
     navegador los hace un instante después y avisa con un popstate que, en
     un teléfono lento o con la página ocupada, puede tardar segundos. Antes,
     si no llegaba en 700 ms se pedía otro, los dos se cumplían y la persona
     salía de la pantalla con lo que tenía capturado. Ahora nunca hay dos en
     camino: se espera el aviso hasta ESPERA_MAX y, si no llega, se deja de
     esperar sin pedir otro; si llega después, se toma como nuestro y no
     cierra nada. */

  /* Qué hace el onclick de un botón: ¿quita o borra algo?, ¿cierra la
     ventana? Lo usan «atrás» (aquí abajo), Escape (sección 9) y el nombre
     de los botones de cerrar (sección 6). */
  const quita = oc => /quitar|remov|elimin|borrar|delete|descart|rechaz/i
    .test(String(oc || '').replace(/classList\.remove\([^)]*\)/g, ''));
  const cierra = oc => /cerrar|close|cancel|ocultar|hide|classList\.remove\(|display\s*=\s*['"]none/i.test(String(oc || ''));

  const atras = (function () {
    let H = 0;              // niveles que el historial cree que hay
    let enCamino = null;    // retroceso nuestro sin su popstate todavía: { destino, inicio }
    let tardio = null;      // uno que se dejó de esperar y quizá todavía llegue: { destino }
    let reloj = 0;          // temporizador de esa espera
    let pantalla = null;    // { nivel(): número, retroceder(): void }
    let activo = false;
    let esperan = [];       // funciones que esperan a que el historial quede en paz (alAsentar)

    // Cada cuánto se revisa si llegó el popstate de nuestro retroceso, y
    // cuánto se le espera en total antes de darlo por perdido.
    const ESPERA_PASO = 700;
    const ESPERA_MAX = 3500;

    const nivelPantalla = () => {
      try { return pantalla ? Math.max(0, pantalla.nivel() | 0) : 0; } catch (e) { return 0; }
    };
    const profundidad = () => ventanasAbiertas().length + nivelPantalla();
    const marca = () => (history.state && history.state.avbaNivel) | 0;

    function sincronizar() {
      // Con un retroceso nuestro en camino no se toca nada: al llegar su
      // popstate se vuelve a emparejar (alRetroceder).
      if (!activo || enCamino) return;
      const D = profundidad();
      if (D > H) {
        for (let i = H + 1; i <= D; i++) history.pushState({ avbaNivel: i }, '');
        H = D;
      } else if (D < H) {
        // Un retroceso que se dejó de esperar todavía puede llegar: pedir
        // otro ahora retrocedería dos veces y sacaría de la pantalla. Las
        // entradas de más se quedan (la siguiente ventana las vuelve a usar)
        // hasta el próximo popstate.
        if (tardio) return;
        // Se salió con los botones de la pantalla: sobran entradas. Sólo se
        // retrocede sobre las nuestras: si la entrada actual es de otro (la
        // página cambió el #hash, por ejemplo), el historial no se toca y las
        // nuestras se recogen cuando la persona pase por ellas.
        const actual = marca();
        const sobran = Math.min(H, actual) - D;
        H = D;
        if (sobran > 0) {
          enCamino = { destino: actual - sobran, inicio: Date.now() };
          clearTimeout(reloj);
          reloj = setTimeout(revisarEspera, ESPERA_PASO);
          history.go(-sobran);
        }
      }
    }

    /* Nuestro retroceso todavía no avisa. Mientras no pase ESPERA_MAX se
       sigue esperando, y su popstate, cuando llegue, se reconoce como
       nuestro. Si se agota, se deja de esperar SIN pedir otro history.go:
       el historial se queda como está (H = la entrada actual) y, si el
       retroceso llega después, se absorbe sin cerrar nada (tardio). Quien
       espera (alAsentar) sigue su camino a más tardar aquí. */
    function revisarEspera() {
      if (!enCamino) return;
      const falta = ESPERA_MAX - (Date.now() - enCamino.inicio);
      if (falta > 20) {
        reloj = setTimeout(revisarEspera, Math.min(ESPERA_PASO, falta));
        return;
      }
      tardio = { destino: enCamino.destino };
      enCamino = null;
      H = marca();
      sincronizar();                      // sólo agrega entradas si faltan: con tardio no retrocede
      avisarAsentado();
    }

    /* Avisa a quien espera (alAsentar) cuando ya no hay un retroceso nuestro
       en camino. */
    function avisarAsentado() {
      if (enCamino || !esperan.length) return;
      const fs = esperan;
      esperan = [];
      fs.forEach(f => { try { f(); } catch (e) {} });
    }

    /* Llama a fn cuando el historial quede en paz. Lo usan los diálogos
       (avbaDialogo): al cerrarse, aquí se quita su entrada del historial con
       history.go(-1), que tarda un instante; si la pantalla navegara justo
       después de la respuesta —location.href = …—, ese retroceso podía
       cancelar la navegación. La promesa del diálogo se resuelve hasta aquí:
       cuando llega el popstate o, a más tardar, al agotarse la espera
       (ESPERA_MAX). */
    function alAsentar(fn) {
      if (!activo) { setTimeout(fn, 0); return; }
      requestAnimationFrame(() => {
        sincronizar();                    // por si el observador todavía no lo hizo
        if (enCamino) esperan.push(fn); else fn();
      });
    }

    /* Qué tocar para cerrar una ventana. Va de lo seguro a lo menos seguro, y
       nunca toca nada que quite, borre o confirme: dentro de las ventanas
       hay × que eliminan una foto, un correo o un renglón, y un «atrás» no
       puede costarle a nadie lo que ya capturó. Si no hay nada claro, no se
       toca nada y la ventana se queda como está. (quita y cierra están
       arriba de esta sección.) */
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
      const nuestro = enCamino || tardio;
      if (nuestro) {
        // Lo pedimos nosotros (o es el que se dejó de esperar, que llegó
        // tarde): sólo ponerse al día, sin cerrar nada. Si quedó más abajo de
        // adonde iba, la persona también retrocedió en ese momento (el
        // navegador junta los dos en uno): eso sí es su «atrás».
        enCamino = null; tardio = null;
        clearTimeout(reloj);
        H = nuevo;
        if (nuevo < nuestro.destino && profundidad() > nuevo) {
          bajarUnNivel();
          setTimeout(sincronizar, 450);   // como abajo: cuando la ventana ya cerró
          setTimeout(avisarAsentado, 0);
        } else {
          setTimeout(() => { sincronizar(); avisarAsentado(); }, 0);
        }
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
      // Al regresar con «atrás» desde otra página, el navegador puede devolver
      // ésta tal como estaba (caché de ida y vuelta). Un retroceso nuestro que
      // seguía en camino al salir ya no va a llegar (se cumplió o lo canceló
      // la navegación): se deja de esperar y se empareja con la entrada
      // actual, para que el siguiente «atrás» de la persona no se tome por él.
      window.addEventListener('pageshow', e => {
        if (!e.persisted) return;
        enCamino = null; tardio = null;
        clearTimeout(reloj);
        H = marca();
        setTimeout(() => { sincronizar(); avisarAsentado(); }, 0);
      });
      setTimeout(sincronizar, 300);
    }

    return {
      iniciar,
      sincronizar,
      alAsentar,
      /** La pantalla declara sus propios niveles: { nivel(), retroceder() }. */
      pantalla(p) { pantalla = p; if (activo) setTimeout(sincronizar, 0); },
    };
  }());
  window.AVBAMovil = { atras: { pantalla: atras.pantalla, sincronizar: atras.sincronizar, alAsentar: atras.alAsentar } };

  /* ── 9. La tecla Escape cierra la ventana de hasta arriba ──
     Ninguna ventana se cerraba con Escape, salvo el visor de PDF. Aquí se
     pulsa el botón de cerrar de la ventana de hasta arriba: el mismo que
     tocaría la persona, así que la pantalla hace lo de siempre al cerrar.

     Tres cuidados:
     · Una sola ventana por tecla, y sólo si nadie más atendió la tecla.
       Algunas pantallas ya tienen su Escape (el visor de PDF, las
       sugerencias de correo dentro de una ficha, el selector de rol). Para
       saberlo se mira la página desde que empieza el recorrido de la tecla
       hasta que termina: si algo cambió de verdad, si alguien llamó a
       preventDefault() o detuvo la tecla, aquí no se hace nada.
     · Sólo un botón que sea claramente de cerrar: data-cerrar; aria-label
       o title «Cerrar»; una clase o id como modal-close, btn-close o
       cerrar; una × cuyo onclick cierra; o un botón que dice exactamente
       «Cerrar» y cierra. El texto tiene que ser la ×, nada o «Cerrar»: así
       nunca se toca un «Cancelar» con clase btn-cerrar, ni un «Enviar».
     · Nunca algo que quite, borre, descarte o rechace. Si no hay un botón
       claro (un aviso de «Guardando…», por ejemplo), la ventana se queda. */
  const SOLO_SIGNO = /^[×✕✖xX]?$/;                 // nada, o sólo la equis
  const NOMBRE_CERRAR = /^(cerrar|close)(\s+(la\s+|el\s+)?(ventana|di[aá]logo|modal|visor|ficha|panel|aviso|men[uú]|vista|detalle))?\.?$/i;

  // La ventana de hasta arriba: la que no tiene otra abierta adentro y, de
  // ésas, la de mayor z-index (una ventana dentro de otra se apila con la de
  // afuera); a igual z-index, la que va después en la página.
  function ventanaDeArriba(abiertas) {
    if (!abiertas.length) return null;
    const z = e => parseInt(getComputedStyle(e).zIndex, 10) || 0;
    const zDe = v => {
      const fuera = abiertas.filter(w => w.contains(v));
      const raiz = fuera.find(w => !fuera.some(o => o !== w && o.contains(w))) || v;
      return z(raiz);
    };
    const hojas = abiertas.filter(v => !abiertas.some(w => w !== v && v.contains(w)));
    return hojas.map(v => [v, zDe(v), abiertas.indexOf(v)])
      .sort((a, b) => a[1] - b[1] || a[2] - b[2]).pop()[0];
  }

  function cerrarExplicito(v, abiertas) {
    const adentro = abiertas.filter(w => w !== v && v.contains(w));
    const cands = [...v.querySelectorAll('button, [role="button"], a[onclick], span[onclick], div[onclick], [data-cerrar]')].filter(b => {
      if (adentro.some(w => w.contains(b))) return false;        // es de otra ventana, encima de ésta
      if (!visible(b) || b.disabled || b.getAttribute('aria-disabled') === 'true') return false;
      const s = getComputedStyle(b);
      return s.visibility !== 'hidden' && s.pointerEvents !== 'none';
    });
    const oc = b => b.getAttribute('onclick') || '';
    const texto = b => (b.textContent || '').replace(/\s+/g, ' ').trim();
    const nombreAcc = b => (b.getAttribute('aria-label') || b.getAttribute('title') || '').trim();
    const clases = b => (typeof b.className === 'string' ? b.className : '') + ' ' + (b.id || '');
    const noQuita = b => !quita(oc(b)) && !quita(nombreAcc(b)) && !quita(clases(b));
    // Lo que dice el botón: nada, la ×, o «Cerrar» (con o sin la ×).
    const dice = b => SOLO_SIGNO.test(texto(b)) || /^(cerrar|close)$/i.test(texto(b).replace(/[×✕✖]/g, '').trim());
    return cands.find(b => b.hasAttribute('data-cerrar') && noQuita(b))
        || cands.find(b => NOMBRE_CERRAR.test(nombreAcc(b)) && dice(b) && noQuita(b))
        || cands.find(b => /(^|[-_ ])(close|cerrar)([-_ ]|$)/i.test(clases(b)) && dice(b) && noQuita(b))
        || cands.find(b => /^[×✕✖]$/.test(texto(b)) && cierra(oc(b)) && noQuita(b))
        || cands.find(b => b.tagName === 'BUTTON' && /^cerrar$/i.test(texto(b)) && cierra(oc(b)) && noQuita(b))
        || null;
  }

  // ¿Cambió algo de verdad? Un classList.remove() de una clase que no estaba
  // también deja registro (el selector de rol lo hace con cada Escape): se
  // cuenta sólo si el valor de ahora es distinto del de antes.
  const cambioReal = r => r.type !== 'attributes' || r.oldValue !== r.target.getAttribute(r.attributeName);

  let escEnCurso = null;
  window.addEventListener('keydown', e => {
    if (e.key !== 'Escape' && e.key !== 'Esc') return;
    if (escEnCurso) { escEnCurso.obs.disconnect(); escEnCurso = null; }
    if (e.repeat || e.isComposing || e.defaultPrevented) return;
    const t = e.target;
    if (t && t.type === 'search' && t.value) return;        // Escape vacía la búsqueda: eso es del navegador
    const abiertas = ventanasAbiertas();
    const v = ventanaDeArriba(abiertas);
    // Los diálogos de abajo (avbaDialogo) atienden su propio Escape.
    if (!v || v.classList.contains('avba-dlg')) return;
    const reg = { e, v, cambios: 0, llego: false };
    reg.obs = new MutationObserver(rs => { reg.cambios += rs.filter(cambioReal).length; });
    reg.obs.observe(document.documentElement, {
      subtree: true, childList: true, attributes: true, attributeOldValue: true,
      attributeFilter: ['class', 'style', 'hidden', 'open', 'aria-hidden'],
    });
    escEnCurso = reg;
    // Al terminar el recorrido de la tecla, y un instante después, para que
    // también cuenten las pantallas que cierran con un setTimeout.
    setTimeout(() => {
      if (escEnCurso === reg) escEnCurso = null;
      reg.cambios += reg.obs.takeRecords().filter(cambioReal).length;
      reg.obs.disconnect();
      if (!reg.llego || e.defaultPrevented || reg.cambios > 0) return;
      const ahora = ventanasAbiertas();
      if (ventanaDeArriba(ahora) !== reg.v) return;
      const b = cerrarExplicito(reg.v, ahora);
      if (b) b.click();
    }, 0);
  }, true);
  // Si la tecla llega hasta aquí, nadie la detuvo en el camino.
  window.addEventListener('keydown', e => {
    if (escEnCurso && escEnCurso.e === e) escEnCurso.llego = true;
  });

  /* ── 10. El teclado del teléfono no tapa los botones de una ventana ──
     En Chrome de Android (desde la versión 108), en Safari del iPhone y en
     la app de iPhone el teclado se dibuja ENCIMA de la página, sin
     encogerla. Una ventana pegada abajo —la hoja de css/avba-ui.css— quedaba
     con «Guardar» y «Cancelar» debajo del teclado mientras se escribía, y
     en un área de texto Enter hace renglón nuevo: no había cómo aceptar sin
     cerrar antes el teclado.
     visualViewport dice qué parte de la página se ve. Mientras el teclado
     tapa algo, aquí se ponen en <html> dos variables, --avba-vv-arriba y
     --avba-vv-abajo, que las ventanas de la capa usan como orilla de arriba
     y de abajo: la ventana se acomoda en lo que queda visible y su cuerpo
     se desliza. Sin teclado no hay variables y todo queda como siempre. En
     la app de Android la vista ya se encoge con el teclado y la cuenta da
     cero. Con la página ampliada con dos dedos no se toca nada: ahí lo que
     se ve cambia por el zoom, no por el teclado. */
  let tecladoAbierto = false;
  function medirTeclado() {
    if (!VV) return;
    const html = document.documentElement;
    const sinZoom = Math.abs((VV.scale || 1) - 1) < 0.01;
    const tapa = sinZoom ? Math.round(window.innerHeight - VV.height - VV.offsetTop) : 0;
    // Un teclado mide más de 80 px; diferencias menores son la barra del
    // navegador acomodándose.
    if (tapa > 80) {
      html.style.setProperty('--avba-vv-abajo', tapa + 'px');
      html.style.setProperty('--avba-vv-arriba', Math.max(0, Math.round(VV.offsetTop)) + 'px');
      if (!tecladoAbierto) {
        tecladoAbierto = true;
        // El campo donde se escribe, a la vista dentro del cuerpo de la ventana
        // ya encogida.
        const a = document.activeElement;
        if (a && a.closest && a.closest('.avba-modal-cuerpo')) {
          requestAnimationFrame(() => { try { a.scrollIntoView({ block: 'nearest' }); } catch (e) {} });
        }
      }
    } else if (tecladoAbierto) {
      tecladoAbierto = false;
      html.style.removeProperty('--avba-vv-abajo');
      html.style.removeProperty('--avba-vv-arriba');
    }
  }
  let tecladoPendiente = false;
  function alMoverVista() {
    if (tecladoPendiente) return;
    tecladoPendiente = true;
    requestAnimationFrame(() => { tecladoPendiente = false; medirTeclado(); });
  }

  /* ── 11. Quién está en sesión, también en el teléfono ──
     En 640 px o menos el chip de usuario de la derecha (.avba-header-usuario)
     no cabe y se oculta. Aquí se copia, con su ícono, a un renglón bajo el
     título (.avba-header-sub-usuario) que en teléfono toma el lugar del
     subtítulo descriptivo (css/avba-ui.css, sección 6).
     Si el chip está vacío o todavía en «—», se queda el subtítulo. Y si la
     pantalla cambia su subtítulo mientras se usa —el paso de la inspección,
     el módulo abierto—, ése es contexto y también se queda; el usuario vuelve
     cuando el subtítulo regresa a su texto de inicio. La copia sigue al chip:
     un nombre que llega después del servidor aparece solo. */
  function usuarioEncabezado() {
    const chip = document.querySelector('.avba-header-usuario');
    const tx = document.querySelector('.avba-header-texto');
    if (!chip || !tx || tx.querySelector('.avba-header-sub-usuario')) return;
    const limpio = el => (el.textContent || '').replace(/\s+/g, ' ').trim();
    const sub = tx.querySelector('.avba-header-sub');
    const subInicio = sub ? limpio(sub) : '';
    const p = document.createElement('p');
    p.className = 'avba-header-sub avba-header-sub-usuario';
    p.innerHTML = '<span class="ico ico-user" aria-hidden="true"></span><span></span>';
    const texto = p.lastChild;
    tx.appendChild(p);
    const copiar = () => {
      const t = limpio(chip);
      if (texto.textContent !== t) texto.textContent = t;
      const subAhora = sub ? limpio(sub) : '';
      const conNombre = t !== '' && t.charAt(0) !== '—';
      tx.classList.toggle('avba-con-usuario', conNombre && (subAhora === subInicio || subAhora === ''));
    };
    copiar();
    const obs = new MutationObserver(copiar);
    const que = { childList: true, characterData: true, subtree: true };
    obs.observe(chip, que);
    if (sub) obs.observe(sub, que);
  }

  function arrancar() {
    prepararBarras();
    envolver();
    botonMenu();
    atajoAcciones();
    atras.iniciar();
    vigilarVentanas();
    if (VV) {
      VV.addEventListener('resize', alMoverVista);
      VV.addEventListener('scroll', alMoverVista);
      alMoverVista();
    }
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
    // Al final y aparte: es sólo de aspecto, y un error aquí no debe dejar
    // sin «atrás» ni tarjetas a la pantalla.
    try { usuarioEncabezado(); } catch (e) { if (window.console) console.warn('avba: usuario en el encabezado', e); }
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

/* ══════════════════════════════════════════════════════════════════════
   AVBA — Diálogos propios: avbaDialogo, avbaConfirmar, avbaAviso, avbaToast

   Reemplazan a prompt(), confirm() y alert() del navegador: ésos no se
   pueden diseñar, en el teléfono salen con la letra y el aspecto del
   sistema, y en confirm() «Cancelar» a veces significaba otra cosa (al
   editar un periodo cerrado, «Cancelar» lo guardaba reabierto). Devuelven
   una promesa; la pantalla espera la respuesta con await:

     const r = await avbaDialogo({
       titulo: 'Nuevo periodo',
       mensaje: 'Las fechas incluyen el primer y el último día.',
       campos: [
         { nombre: 'inicio', etiqueta: 'Inicio', tipo: 'date', requerido: true },
         { nombre: 'fin',    etiqueta: 'Fin',    tipo: 'date', requerido: true },
       ],
       aceptar: 'Guardar',
     });
     if (!r) return;                 // canceló: botón, ×, Escape o «atrás»
     guardar(r.inicio, r.fin);       // fechas siempre como aaaa-mm-dd

     if (await avbaConfirmar('¿Eliminar el registro?', { peligro: true, aceptar: 'Eliminar' })) { … }
     await avbaAviso('El correo se envió.', { estado: 'ok' });
     avbaToast('Guardado', { estado: 'ok' });

   Un campo puede ajustar otro mientras el diálogo está abierto (al elegir
   el folio, proponer su fecha):
     { nombre: 'folio', tipo: 'select', opciones: folios,
       alCambiar: (v, todo, ctl) => ctl.poner('fecha', fechaDe(v)) }
   Y varios correos en un campo: { nombre: 'para', tipo: 'correos' } valida
   cada uno y devuelve 'a@x.com, b@y.com'.

   Accesibles: role="dialog" con su título, el foco entra y no sale
   mientras están abiertos, Escape cancela, Enter acepta (salvo en un área
   de texto), los campos obligatorios avisan en el propio campo y al cerrar
   el foco regresa a donde estaba. En teléfono salen desde abajo, como hoja.
   Con css/avba-ui.css se ven con la capa de diseño; sin ella traen un
   estilo mínimo propio que sólo los toca a ellos.
   ══════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  let serie = 0;          // para los id de cada diálogo
  const pila = [];        // diálogos abiertos; el último es el de arriba

  // ¿La pantalla enlaza css/avba-ui.css? Esa hoja define --avba-ui: 1.
  function conHojaUi() {
    try { return getComputedStyle(document.documentElement).getPropertyValue('--avba-ui').trim() === '1'; }
    catch (e) { return false; }
  }

  /* Estilo mínimo para las pantallas que todavía no enlazan avba-ui.css. Todo
     va bajo .avba-dlg y .avba-toasts, clases que sólo usan estos diálogos:
     no cambia nada de la pantalla. */
  const X_TRAZOS = 'linear-gradient(45deg,transparent calc(50% - 1px),currentColor calc(50% - 1px),currentColor calc(50% + 1px),transparent calc(50% + 1px)),'
                 + 'linear-gradient(-45deg,transparent calc(50% - 1px),currentColor calc(50% - 1px),currentColor calc(50% + 1px),transparent calc(50% + 1px))';
  const FLECHA = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23475569' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")";
  const RESPALDO = [
    '.avba-dlg{position:fixed;top:0;right:0;bottom:0;left:0;top:var(--avba-vv-arriba,0px);bottom:var(--avba-vv-abajo,0px);z-index:100000;display:flex;align-items:center;justify-content:center;padding:24px 16px;background:rgba(11,37,69,.5);color:#14213D;font-family:"Segoe UI",system-ui,-apple-system,Roboto,sans-serif;font-size:14px;line-height:1.45;text-align:left}',
    '.avba-dlg *,.avba-dlg *::before,.avba-dlg *::after{box-sizing:border-box}',
    '.avba-dlg .avba-modal{position:relative;display:flex;flex-direction:column;width:100%;max-width:480px;max-height:100%;margin:0;overflow:hidden;border-radius:16px;background:#fff;box-shadow:0 24px 60px rgba(11,37,69,.28),0 4px 14px rgba(11,37,69,.1)}',
    '.avba-dlg .avba-modal-md{max-width:640px}.avba-dlg .avba-modal-lg{max-width:720px}.avba-dlg .avba-modal:focus{outline:none}',
    '.avba-dlg .avba-modal-cabecera{flex:none;display:flex;align-items:flex-start;padding:18px 20px 14px;border-bottom:1px solid #E9EEF4}',
    '.avba-dlg .avba-modal-encabezado{flex:1 1 auto;min-width:0;padding-top:2px}',
    '.avba-dlg .avba-modal-titulo{margin:0;color:#0B2545;font-size:18px;font-weight:700;line-height:1.3}',
    '.avba-dlg .avba-modal-cerrar{position:relative;flex:none;display:flex;align-items:center;justify-content:center;width:36px;height:36px;margin:-6px -8px 0 12px;padding:0;border:0;border-radius:8px;background:transparent;color:#475569;font-size:0;line-height:0;cursor:pointer}',
    '.avba-dlg .avba-modal-cerrar:hover{background:#EEF2F7;color:#14213D}',
    '.avba-dlg .avba-modal-cerrar::before{content:"";display:block;width:16px;height:16px;background:' + X_TRAZOS + '}',
    '.avba-dlg .avba-modal-cuerpo{flex:1 1 auto;min-height:0;padding:18px 20px;overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain}',
    '.avba-dlg .avba-modal-pie{flex:none;display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;padding:8px 16px;border-top:1px solid #E9EEF4;background:#F7F9FC}',
    '.avba-dlg .avba-modal-pie>*{margin:4px}',
    '.avba-dlg .avba-dlg-mensaje{margin:0 0 16px;font-size:14px;line-height:1.55;white-space:pre-line;overflow-wrap:break-word}',
    '.avba-dlg .avba-dlg-mensaje:last-child{margin-bottom:0}',
    '.avba-dlg.avba-dlg-simple .avba-modal-cabecera{padding-bottom:6px;border-bottom:0}',
    '.avba-dlg.avba-dlg-simple .avba-modal-cuerpo{padding-top:6px}',
    '.avba-dlg.avba-dlg-simple .avba-modal-pie{padding-top:0;padding-bottom:14px;border-top:0;background:transparent}',
    '.avba-dlg .avba-btn{display:inline-flex;align-items:center;justify-content:center;min-height:38px;margin:0;padding:0 16px;border:1px solid #C5D0DD;border-radius:8px;background:#fff;color:#0C447C;font:inherit;font-size:13.5px;font-weight:600;line-height:1.2;text-align:center;white-space:nowrap;cursor:pointer}',
    '.avba-dlg .avba-btn:hover{background:#F3F7FC}',
    '.avba-dlg .avba-btn-primary{background:#185FA5;border-color:#185FA5;color:#fff}.avba-dlg .avba-btn-primary:hover{background:#0C447C;border-color:#0C447C}',
    '.avba-dlg .avba-btn-danger{background:#B42318;border-color:#B42318;color:#fff}.avba-dlg .avba-btn-danger:hover{background:#912018;border-color:#912018}',
    '.avba-dlg :focus-visible{outline:3px solid #185FA5;outline-offset:2px}',
    '.avba-dlg .avba-campo{display:block;margin:0 0 14px}.avba-dlg .avba-campo:last-child{margin-bottom:0}',
    '.avba-dlg .avba-campo-etq{display:block;margin:0 0 6px;color:#33415C;font-size:13px;font-weight:600;line-height:1.3}',
    '.avba-dlg .avba-req{margin-left:2px;color:#A32D2D}',
    '.avba-dlg .avba-input{display:block;width:100%;min-height:40px;margin:0;padding:8px 12px;border:1.5px solid #7E8CA0;border-radius:8px;background-color:#fff;color:#14213D;font:inherit;font-size:14px;line-height:1.4;-webkit-appearance:none;-moz-appearance:none;appearance:none}',
    '.avba-dlg .avba-input:hover{border-color:#64748B}',
    '.avba-dlg .avba-input:focus{outline:none;border-color:#185FA5;box-shadow:0 0 0 3px rgba(24,95,165,.22)}',
    '.avba-dlg .avba-input[aria-invalid="true"]{border-color:#C93A3A}',
    '.avba-dlg textarea.avba-input{min-height:88px;resize:vertical}',
    '.avba-dlg select.avba-input{padding-right:36px;background-image:' + FLECHA + ';background-repeat:no-repeat;background-position:right 12px center;background-size:16px 16px}',
    '.avba-dlg .avba-campo-ayuda{margin:5px 0 0;color:#5B6576;font-size:12.5px;line-height:1.4}',
    '.avba-dlg .avba-campo-error{margin:5px 0 0;color:#A32D2D;font-size:12.5px;font-weight:600;line-height:1.4}',
    '.avba-dlg .avba-campo-check{display:flex;align-items:flex-start;cursor:pointer}',
    '.avba-dlg .avba-campo-check>input{flex:none;width:18px;height:18px;margin:1px 10px 0 0}',
    '@media (max-width:640px){.avba-dlg{align-items:flex-end;padding:12px 0 0}.avba-dlg .avba-modal{max-width:none;border-radius:16px 16px 0 0}'
      + '.avba-dlg .avba-modal-cabecera{padding:16px 16px 12px}.avba-dlg .avba-modal-cuerpo{padding:16px}'
      + '.avba-dlg .avba-modal-pie{padding:6px 12px;padding-bottom:calc(6px + env(safe-area-inset-bottom,0px))}'
      + '.avba-dlg .avba-modal-pie>*{flex:1 1 auto;min-width:0;padding-left:10px;padding-right:10px;white-space:normal;line-height:1.25}'
      + '.avba-dlg.avba-dlg-simple .avba-modal-pie{padding-bottom:calc(12px + env(safe-area-inset-bottom,0px))}}',
    '@media (max-width:640px),(pointer:coarse){.avba-dlg .avba-input{min-height:44px;font-size:16px}.avba-dlg .avba-btn{min-height:44px}.avba-dlg .avba-modal-cerrar{width:44px;height:44px;margin:-10px -12px 0 8px}}',
    '.avba-toasts{font-family:"Segoe UI",system-ui,-apple-system,Roboto,sans-serif;position:fixed;left:50%;bottom:calc(20px + env(safe-area-inset-bottom,0px));z-index:100050;display:flex;flex-direction:column;align-items:center;width:calc(100% - 24px);max-width:520px;-webkit-transform:translateX(-50%);transform:translateX(-50%);pointer-events:none}',
    '.avba-toast{display:flex;align-items:center;max-width:100%;margin:8px 0 0;padding:11px 16px;border-radius:12px;background:#0B2545;color:#fff;box-shadow:0 12px 32px rgba(11,37,69,.3);font-size:14px;font-weight:500;line-height:1.4;pointer-events:auto}',
    '.avba-toast-sale{opacity:0;transition:opacity .2s}',
    // Teléfono: arriba del teclado y, con una ventana u hoja abierta, arriba de la pantalla (no tapa su pie).
    '@media (max-width:640px){.avba-toasts{bottom:calc(20px + var(--avba-vv-abajo,0px) + env(safe-area-inset-bottom,0px))}'
      + 'html.avba-ventana-abierta .avba-toasts{top:calc(12px + var(--avba-vv-arriba,0px) + env(safe-area-inset-top,0px));bottom:auto}}',
  ].join('\n');

  function asegurarEstilo() {
    if (conHojaUi() || document.getElementById('avba-dlg-respaldo')) return;
    const s = document.createElement('style');
    s.id = 'avba-dlg-respaldo';
    s.textContent = RESPALDO;
    (document.head || document.documentElement).appendChild(s);
  }

  /* ── Fechas ──
     <input type="date"> no existe en Safari 13 de computadora: ahí el campo
     es de texto con dd/mm/aaaa. Lo que se escriba (dd/mm/aaaa o aaaa-mm-dd)
     se devuelve siempre como aaaa-mm-dd, igual que el campo nativo. */
  const FECHA_NATIVA = (function () {
    const i = document.createElement('input');
    try { i.setAttribute('type', 'date'); i.value = 'x'; } catch (e) { return false; }
    return i.type === 'date' && i.value !== 'x';
  }());
  const ISO = /^(\d{4})-(\d{1,2})-(\d{1,2})$/;
  const DMA = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/;
  function aIso(t) {
    t = String(t == null ? '' : t).trim();
    let m = ISO.exec(t), a, me, d;
    if (m) { a = +m[1]; me = +m[2]; d = +m[3]; }
    else if ((m = DMA.exec(t))) { d = +m[1]; me = +m[2]; a = +m[3]; }
    else return null;
    const f = new Date(a, me - 1, d);
    if (f.getFullYear() !== a || f.getMonth() !== me - 1 || f.getDate() !== d) return null;
    return a + '-' + String(me).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  }
  const aDma = iso => { const m = ISO.exec(iso || ''); return m ? m[3].padStart(2, '0') + '/' + m[2].padStart(2, '0') + '/' + m[1] : String(iso || ''); };

  // Opciones de un select: 'texto', ['valor', 'etiqueta'] o { valor, etiqueta }
  // (también se aceptan value/label/texto).
  function opcionesDe(lista) {
    return (Array.isArray(lista) ? lista : []).map(o => {
      if (Array.isArray(o)) return { valor: String(o[0]), etiqueta: String(o.length > 1 ? o[1] : o[0]) };
      if (o && typeof o === 'object') {
        const v = o.valor !== undefined ? o.valor : o.value;
        const e = o.etiqueta !== undefined ? o.etiqueta : o.texto !== undefined ? o.texto : o.label !== undefined ? o.label : v;
        return { valor: v == null ? '' : String(v), etiqueta: e == null ? '' : String(e), deshabilitada: !!o.deshabilitada };
      }
      return { valor: String(o), etiqueta: String(o) };
    });
  }

  const TIPOS = ['text', 'email', 'correos', 'number', 'date', 'tel', 'password', 'select', 'textarea', 'checkbox'];
  const de = (c, ...nombres) => { for (const n of nombres) if (c[n] !== undefined && c[n] !== null) return c[n]; return undefined; };
  const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  /* Varios correos en un campo (tipo 'correos'): se separan con coma, punto y
     coma, espacio o renglón; se devuelven sin repetir y unidos con «, », que es
     como los lee el servidor (PRES_ENVIAR y los demás envíos). */
  function listaCorreos(texto) {
    const vistos = {}, out = [];
    String(texto == null ? '' : texto).split(/[\s,;]+/).forEach(t => {
      const k = t.toLowerCase();
      if (t && !vistos[k]) { vistos[k] = true; out.push(t); }
    });
    return out;
  }

  // Llena un select con sus opciones y deja elegido «valor» si existe. La
  // primera opción vacía («Selecciona…» o el placeholder) va si hay
  // placeholder o si el valor no está entre las opciones.
  function llenarSelect(el, c, lista, valor) {
    const ops = opcionesDe(lista);
    const v = String(valor == null ? '' : valor);
    while (el.firstChild) el.removeChild(el.firstChild);
    if (c.placeholder || !ops.some(o => o.valor === v)) {
      const o = document.createElement('option');
      o.value = '';
      o.textContent = c.placeholder || 'Selecciona…';
      el.appendChild(o);
    }
    ops.forEach(op => {
      const o = document.createElement('option');
      o.value = op.valor;
      o.textContent = op.etiqueta;
      if (op.deshabilitada) o.disabled = true;
      el.appendChild(o);
    });
    el.value = ops.some(o => o.valor === v) ? v : '';
  }

  function crearCampo(c, i, id) {
    const tipo = TIPOS.indexOf(c.tipo) >= 0 ? c.tipo : 'text';
    const caja = document.createElement('div');
    caja.className = 'avba-campo';
    const idCampo = id + '-c' + i;
    const valor = c.valor == null ? '' : c.valor;
    let el;
    if (tipo === 'checkbox') {
      const lab = document.createElement('label');
      lab.className = 'avba-campo-check';
      el = document.createElement('input');
      el.type = 'checkbox';
      el.checked = !!c.valor;
      const s = document.createElement('span');
      s.textContent = c.etiqueta || c.nombre;
      lab.appendChild(el);
      lab.appendChild(s);
      caja.appendChild(lab);
    } else {
      const lab = document.createElement('label');
      lab.className = 'avba-campo-etq';
      lab.htmlFor = idCampo;
      lab.textContent = c.etiqueta || c.nombre;
      if (c.requerido) {
        const r = document.createElement('span');
        r.className = 'avba-req';
        r.setAttribute('aria-hidden', 'true');
        r.textContent = '*';
        lab.appendChild(r);
      }
      caja.appendChild(lab);
      if (tipo === 'select') {
        el = document.createElement('select');
        llenarSelect(el, c, c.opciones, valor);
      } else if (tipo === 'textarea') {
        el = document.createElement('textarea');
        el.rows = +c.filas > 0 ? +c.filas : 3;
        el.value = String(valor);
      } else {
        el = document.createElement('input');
        const fecha = tipo === 'date';
        el.type = (fecha && !FECHA_NATIVA) || tipo === 'correos' ? 'text' : tipo;
        if (fecha && !FECHA_NATIVA) {
          el.placeholder = 'dd/mm/aaaa';
          el.setAttribute('inputmode', 'numeric');
          el.value = valor ? aDma(aIso(valor) || String(valor)) : '';
        } else if (fecha) {
          el.value = valor ? (aIso(valor) || '') : '';
          const min = de(c, 'min', 'minimo'), max = de(c, 'max', 'maximo');
          if (min && aIso(min)) el.min = aIso(min);
          if (max && aIso(max)) el.max = aIso(max);
        } else {
          el.value = String(valor);
        }
        if (tipo === 'number') {
          el.step = c.paso || 'any';
          el.setAttribute('inputmode', 'decimal');
          const min = de(c, 'min', 'minimo'), max = de(c, 'max', 'maximo');
          if (min !== undefined) el.min = String(min);
          if (max !== undefined) el.max = String(max);
        }
        if (tipo === 'email' || tipo === 'correos') {
          // Sin mayúscula automática ni corrector; en 'correos' el teclado de
          // correo (con @) aunque el campo sea de texto: lleva comas.
          if (tipo === 'correos') el.setAttribute('inputmode', 'email');
          el.setAttribute('autocapitalize', 'off');
          el.setAttribute('autocorrect', 'off');
          el.spellcheck = false;
        }
      }
      // El teclado del teléfono, campo por campo: inputmode ('numeric' para
      // enteros, 'email', 'tel', 'url', 'decimal'…), autocapitalize ('off',
      // 'characters' para placas y folios, 'words'…; false = 'off'),
      // spellcheck y autocorrect (true / false). Mandan sobre lo del tipo.
      const modo = de(c, 'inputmode', 'inputMode');
      if (modo) el.setAttribute('inputmode', String(modo));
      const mayus = de(c, 'autocapitalize');
      if (mayus !== undefined) el.setAttribute('autocapitalize', mayus === false ? 'off' : mayus === true ? 'on' : String(mayus));
      const corrige = de(c, 'autocorrect');
      if (corrige !== undefined) el.setAttribute('autocorrect', corrige === false || corrige === 'off' ? 'off' : 'on');
      if (c.spellcheck !== undefined && c.spellcheck !== null) el.spellcheck = !!c.spellcheck && c.spellcheck !== 'false';
      el.id = idCampo;
      el.className = 'avba-input';
      if (c.placeholder && tipo !== 'select' && !(tipo === 'date' && !FECHA_NATIVA)) el.placeholder = c.placeholder;
      const largo = de(c, 'longitud', 'maxlength');
      if (largo && tipo !== 'select') el.maxLength = +largo;
      if (c.autocompletar) el.setAttribute('autocomplete', c.autocompletar);
      caja.appendChild(el);
    }
    el.name = c.nombre;
    if (c.requerido) el.setAttribute('aria-required', 'true');
    let ayuda = null;
    if (c.ayuda) {
      ayuda = document.createElement('p');
      ayuda.className = 'avba-campo-ayuda';
      ayuda.id = idCampo + '-ayuda';
      ayuda.textContent = c.ayuda;
      caja.appendChild(ayuda);
      el.setAttribute('aria-describedby', ayuda.id);
    }
    return { c, tipo, el, caja, ayuda, error: null };
  }

  // Lo que devuelve cada campo: texto sin espacios de más (la contraseña tal
  // cual), las fechas como aaaa-mm-dd y las casillas como true/false.
  function valorDe(f) {
    if (f.tipo === 'checkbox') return f.el.checked;
    if (f.tipo === 'password') return f.el.value;
    if (f.tipo === 'correos') return listaCorreos(f.el.value).join(', ');
    const t = f.el.value.trim();
    if (f.tipo === 'date') return t === '' ? '' : (aIso(t) || t);
    return t;
  }

  // Pone el valor de un campo como si lo hubiera escrito la persona: fechas
  // en aaaa-mm-dd o dd/mm/aaaa, casillas true/false; en una lista, sólo un
  // valor que esté entre sus opciones ('' la deja en «Selecciona…» si la
  // tiene). Devuelve false si no pudo.
  function ponerValor(f, v) {
    if (f.tipo === 'checkbox') { f.el.checked = !!v && v !== 'false' && v !== '0'; return true; }
    const t = v == null ? '' : String(v);
    if (f.tipo === 'select') {
      if (![...f.el.options].some(o => o.value === t)) return false;
      f.el.value = t;
      return true;
    }
    if (f.tipo === 'date') {
      if (FECHA_NATIVA) f.el.value = t ? (aIso(t) || '') : '';
      else f.el.value = t ? aDma(aIso(t) || t) : '';
      return t === '' || !!aIso(t);
    }
    f.el.value = t;
    return true;
  }

  function errorDe(f, valores) {
    const c = f.c, v = valorDe(f);
    if (f.tipo === 'checkbox') {
      if (c.requerido && !v) return 'Marca esta casilla para continuar.';
    } else {
      const malo = f.el.validity && f.el.validity.badInput;
      if (malo && f.tipo === 'number') return 'Escribe un número válido.';
      if (malo && f.tipo === 'date') return 'Completa la fecha: día, mes y año.';
      if (v === '' && c.requerido) return 'Este campo es obligatorio.';
      if (v !== '') {
        if (f.tipo === 'email' && !CORREO.test(v)) return 'Escribe un correo válido, como nombre@empresa.com.';
        if (f.tipo === 'correos') {
          const lista = listaCorreos(v), malos = lista.filter(t => !CORREO.test(t));
          const max = de(c, 'max', 'maximo');
          const como = ' Escribe cada uno como nombre@empresa.com, separados por comas.';
          if (malos.length === 1) return '«' + malos[0] + '» no es un correo válido.' + como;
          if (malos.length > 1) return 'No son correos válidos: ' + malos.map(t => '«' + t + '»').join(', ') + '.' + como;
          if (max !== undefined && lista.length > Number(max)) return 'Escribe como máximo ' + max + (Number(max) === 1 ? ' correo.' : ' correos.');
        }
        if (f.tipo === 'number') {
          const n = Number(v), min = de(c, 'min', 'minimo'), max = de(c, 'max', 'maximo');
          if (!isFinite(n)) return 'Escribe un número válido.';
          if (min !== undefined && n < Number(min)) return 'El mínimo es ' + min + '.';
          if (max !== undefined && n > Number(max)) return 'El máximo es ' + max + '.';
        }
        if (f.tipo === 'date') {
          if (!aIso(v)) return 'Escribe la fecha como dd/mm/aaaa.';
          const min = aIso(de(c, 'min', 'minimo')), max = aIso(de(c, 'max', 'maximo'));
          if (min && v < min) return 'La fecha no puede ser antes del ' + aDma(min) + '.';
          if (max && v > max) return 'La fecha no puede ser después del ' + aDma(max) + '.';
        }
      }
    }
    // Validación propia de la pantalla: devuelve el mensaje de error, o nada.
    // También se llama con el campo vacío (si no es obligatorio): así se puede
    // pedir un dato sólo en ciertos casos («el motivo, si se rechaza»). Si el
    // campo es opcional, la función debe aceptar el vacío.
    if (typeof c.validar === 'function') {
      try {
        const r = c.validar(v, valores);
        if (typeof r === 'string' && r) return r;
        if (r === false) return 'Revisa este dato.';
      } catch (e) { return 'Revisa este dato.'; }
    }
    return '';
  }

  // Pone o quita el mensaje de error debajo del campo, ligado a él para el
  // lector de pantalla (aria-describedby) y con aria-invalid.
  function marcarError(f, msg) {
    const ids = f.ayuda ? [f.ayuda.id] : [];
    if (msg) {
      if (!f.error) {
        f.error = document.createElement('p');
        f.error.className = 'avba-campo-error';
        f.error.id = f.el.id + '-error';
        f.caja.appendChild(f.error);
      }
      f.error.textContent = msg;
      f.el.setAttribute('aria-invalid', 'true');
      ids.push(f.error.id);
    } else {
      if (f.error) { f.error.parentNode.removeChild(f.error); f.error = null; }
      f.el.removeAttribute('aria-invalid');
    }
    if (ids.length) f.el.setAttribute('aria-describedby', ids.join(' '));
    else f.el.removeAttribute('aria-describedby');
  }

  /* ── Teclado y foco: sólo para el diálogo de hasta arriba ── */
  function enfocables(caja) {
    return [...caja.querySelectorAll('button, [href], input, select, textarea, [tabindex]')].filter(el =>
      !el.disabled && el.tabIndex >= 0 && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden');
  }
  function enfocar(el) {
    try { el.focus({ preventScroll: true }); } catch (e) { try { el.focus(); } catch (e2) {} }
  }
  function enfocarDentro(d) { enfocar(enfocables(d.caja)[0] || d.caja); }

  function alTeclado(e) {
    const d = pila[pila.length - 1];
    if (!d) return;
    if (e.key === 'Escape' || e.key === 'Esc') {
      if (e.isComposing) return;
      // Esta tecla es del diálogo: no cierra también la ventana de abajo.
      e.preventDefault();
      e.stopImmediatePropagation();
      d.cancelar();
    } else if (e.key === 'Tab') {
      const l = enfocables(d.caja);
      if (!l.length) { e.preventDefault(); enfocar(d.caja); return; }
      const i = l.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) { e.preventDefault(); enfocar(l[l.length - 1]); }
      else if (!e.shiftKey && (i < 0 || i === l.length - 1)) { e.preventDefault(); enfocar(l[0]); }
    } else if (e.key === 'Enter' && !e.isComposing && !e.repeat && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
      // Enter en un campo acepta; en un área de texto es un renglón nuevo y
      // en un botón lo activa el propio navegador.
      const t = e.target;
      if (d.caja.contains(t) && (t.tagName === 'INPUT' || t.tagName === 'SELECT')) {
        e.preventDefault();
        d.aceptar();
      }
    }
  }
  // Si el foco se escapa (un clic en otro lado, una pantalla que enfoca su
  // buscador), regresa al diálogo.
  function alEnfocar(e) {
    const d = pila[pila.length - 1];
    if (d && e.target !== window && e.target !== document && !d.fondo.contains(e.target)) enfocarDentro(d);
  }
  function ponerTeclado() {
    window.addEventListener('keydown', alTeclado, true);
    document.addEventListener('focusin', alEnfocar, true);
  }
  function quitarTeclado() {
    window.removeEventListener('keydown', alTeclado, true);
    document.removeEventListener('focusin', alEnfocar, true);
  }

  /* La respuesta sale cuando el historial quedó en paz: en teléfono el
     diálogo cuenta como ventana para el botón «atrás» (js/movil.js,
     sección 8), y al cerrarse se quita su entrada con history.go(-1). Si la
     pantalla navega justo después del await, ese retroceso ya no la estorba.
     alAsentar avisa cuando llega el popstate o, a más tardar, a los 3.5 s
     (ESPERA_MAX de la sección 8, en un teléfono muy lento); los 4.5 s de aquí
     son sólo por si algo fallara y nunca avisara: la promesa no se queda
     colgada. */
  function cuandoAsiente(fn) {
    let hecho = false;
    const una = () => { if (!hecho) { hecho = true; fn(); } };
    const a = window.AVBAMovil && window.AVBAMovil.atras;
    if (a && typeof a.alAsentar === 'function') {
      try { a.alAsentar(una); } catch (e) { una(); }
      setTimeout(una, 4500);
    } else {
      setTimeout(una, 0);
    }
  }

  const ICONO_ESTADO = { ok: 'circle-check', warn: 'triangle-alert', bad: 'circle-alert', info: 'info', neutral: 'info' };
  const ESTADOS = /^(ok|warn|bad|info|neutral)$/;

  /**
   * Abre un diálogo y espera la respuesta.
   *   titulo     texto del encabezado
   *   mensaje    texto (respeta los saltos de renglón) o un nodo del DOM
   *   campos     [{ nombre, etiqueta, tipo, valor, opciones, requerido, ayuda,
   *                placeholder, min, max, longitud, filas, autocompletar,
   *                inputmode, autocapitalize, spellcheck, autocorrect,
   *                validar(valor, valores) → 'mensaje de error' | '',
   *                alCambiar(valor, valores, ctl) }]
   *              (validar también recibe el vacío de un campo opcional)
   *              tipo: text, email, correos (varios, separados por coma),
   *              number, date, tel, password, select, textarea o checkbox
   *              ctl: poner(nombre, valor), opciones(nombre, lista[, valor]),
   *              valor(nombre), valores(), elemento(nombre)
   *   aceptar    texto del botón principal ('Aceptar')
   *   cancelar   texto del botón de cancelar ('Cancelar'); false lo quita
   *   peligro    true: botón principal rojo y el foco empieza en Cancelar
   *   estado     ok | warn | bad | info | neutral: color del ícono
   *   icono      nombre de un ícono de assets/iconos (false: sin ícono)
   *   ancho      'sm' (480, el de siempre), 'md' (640) o 'lg' (720)
   * Promise: { nombre: valor, … } al aceptar ({} si no hay campos), o null
   * si se cancela con el botón, la ×, Escape, «atrás» o (sin campos) un toque
   * en el fondo.
   */
  function avbaDialogo(op) {
    op = op || {};
    return new Promise(resolver => {
      if (!document.body) { resolver(null); return; }
      asegurarEstilo();
      const hojaUi = conHojaUi();
      const id = 'avba-dlg-' + (++serie);
      const campos = (Array.isArray(op.campos) ? op.campos : []).filter(c => c && c.nombre);
      const simple = campos.length === 0;
      const estado = ESTADOS.test(op.estado || '') ? op.estado : (op.peligro ? 'bad' : '');
      const icono = op.icono === false ? '' : (op.icono || (op.peligro ? 'triangle-alert' : ''));

      // Fondo (sin id: así js/movil.js lo cuenta como ventana abierta, bloquea
      // la página de atrás y le da su entrada para el botón «atrás»).
      const fondo = document.createElement('div');
      fondo.className = 'avba-modal-fondo avba-dlg' + (simple ? ' avba-dlg-simple' : '');
      fondo.style.zIndex = String(100000 + pila.length * 2);
      const caja = document.createElement('div');
      caja.className = 'avba-modal ' + (op.ancho === 'md' || op.ancho === 'lg' ? 'avba-modal-' + op.ancho : 'avba-modal-sm');
      caja.setAttribute('role', 'dialog');
      caja.setAttribute('aria-modal', 'true');
      caja.setAttribute('aria-labelledby', id + '-t');
      caja.tabIndex = -1;

      // Cabecera: ícono (opcional), título y la × de cerrar
      const cab = document.createElement('div');
      cab.className = 'avba-modal-cabecera';
      if (icono && hojaUi) {
        const ic = document.createElement('span');
        ic.className = 'avba-modal-icono' + (estado ? ' avba-estado-' + estado : '');
        ic.setAttribute('aria-hidden', 'true');
        const i2 = document.createElement('span');
        i2.className = 'ico ico-' + icono;
        ic.appendChild(i2);
        cab.appendChild(ic);
      }
      const enc = document.createElement('div');
      enc.className = 'avba-modal-encabezado';
      const tit = document.createElement('h2');
      tit.className = 'avba-modal-titulo';
      tit.id = id + '-t';
      tit.textContent = op.titulo || (simple ? 'Confirmar' : 'Completa los datos');
      enc.appendChild(tit);
      cab.appendChild(enc);
      const x = document.createElement('button');
      x.type = 'button';
      x.className = 'avba-modal-cerrar';
      x.setAttribute('aria-label', 'Cerrar');
      cab.appendChild(x);

      // Cuerpo: mensaje y campos
      const cuerpo = document.createElement('div');
      cuerpo.className = 'avba-modal-cuerpo';
      if (op.mensaje != null && op.mensaje !== '') {
        const m = document.createElement('div');
        m.className = 'avba-dlg-mensaje';
        m.id = id + '-m';
        if (typeof Node !== 'undefined' && op.mensaje instanceof Node) m.appendChild(op.mensaje);
        else m.textContent = String(op.mensaje);
        cuerpo.appendChild(m);
        caja.setAttribute('aria-describedby', m.id);
      }
      const filas = campos.map((c, i) => crearCampo(c, i, id));
      filas.forEach(f => cuerpo.appendChild(f.caja));

      // Pie: Cancelar a la izquierda de la acción principal
      const pie = document.createElement('div');
      pie.className = 'avba-modal-pie';
      let bCancelar = null;
      if (op.cancelar !== false) {
        bCancelar = document.createElement('button');
        bCancelar.type = 'button';
        bCancelar.className = 'avba-btn avba-btn-secondary';
        bCancelar.textContent = op.cancelar || 'Cancelar';
        pie.appendChild(bCancelar);
      }
      const bAceptar = document.createElement('button');
      bAceptar.type = 'button';
      bAceptar.className = 'avba-btn ' + (op.peligro ? 'avba-btn-danger' : 'avba-btn-primary');
      bAceptar.textContent = op.aceptar || 'Aceptar';
      pie.appendChild(bAceptar);

      caja.appendChild(cab);
      if (!simple || cuerpo.firstChild) caja.appendChild(cuerpo);
      caja.appendChild(pie);
      fondo.appendChild(caja);

      const previo = document.activeElement;
      let cerrado = false;
      const d = { fondo, caja, cancelar: () => cerrar(null), aceptar: enviar };

      function cerrar(valor) {
        if (cerrado) return;
        cerrado = true;
        const i = pila.indexOf(d);
        if (i >= 0) pila.splice(i, 1);
        if (!pila.length) quitarTeclado();
        if (fondo.parentNode) fondo.parentNode.removeChild(fondo);
        // El foco regresa a donde estaba (al diálogo de abajo, si hay otro).
        if (pila.length) enfocarDentro(pila[pila.length - 1]);
        else if (previo && previo !== document.body && previo.focus && document.documentElement.contains(previo)) enfocar(previo);
        cuandoAsiente(() => resolver(valor));
      }
      function valores() {
        const v = {};
        filas.forEach(f => { v[f.c.nombre] = valorDe(f); });
        return v;
      }
      /* Lo que alCambiar(valor, valores, ctl) puede hacer con el diálogo
         abierto: poner el valor de otro campo, cambiar las opciones de una
         lista, leer valores o llegar al elemento. Poner un valor desde aquí
         no vuelve a llamar al alCambiar de ese campo (así dos campos que se
         ajustan entre sí no se persiguen sin fin). */
      const porNombre = {};
      filas.forEach(f => { porNombre[f.c.nombre] = f; });
      function tras(f) {
        f.ultimo = valorDe(f);
        if (f.error) marcarError(f, errorDe(f, valores()));
      }
      const ctl = {
        valores: valores,
        valor: n => (porNombre[n] ? valorDe(porNombre[n]) : undefined),
        elemento: n => (porNombre[n] ? porNombre[n].el : null),
        poner: (n, v) => {
          const f = porNombre[n];
          if (!f) return false;
          const ok = ponerValor(f, v);
          tras(f);
          return ok;
        },
        opciones: (n, lista, v) => {
          const f = porNombre[n];
          if (!f || f.tipo !== 'select') return false;
          llenarSelect(f.el, f.c, lista, v === undefined ? f.el.value : v);
          tras(f);
          return true;
        },
      };
      function enviar() {
        if (cerrado) return;
        const v = valores();
        let primero = null;
        filas.forEach(f => {
          const msg = errorDe(f, v);
          marcarError(f, msg);
          if (msg && !primero) primero = f;
        });
        if (primero) { enfocar(primero.el); return; }
        cerrar(v);
      }

      x.addEventListener('click', () => cerrar(null));
      if (bCancelar) bCancelar.addEventListener('click', () => cerrar(null));
      bAceptar.addEventListener('click', enviar);
      // Al corregir un campo marcado, el aviso se actualiza ahí mismo. Y si
      // el campo trae alCambiar, se le avisa del valor nuevo (una vez por
      // cambio: 'input' y 'change' del mismo cambio cuentan como uno; en un
      // campo de texto, con cada letra).
      filas.forEach(f => {
        f.ultimo = valorDe(f);
        const alCambiar = typeof f.c.alCambiar === 'function' ? f.c.alCambiar : null;
        const re = () => {
          if (cerrado) return;
          if (f.error) marcarError(f, errorDe(f, valores()));
          if (!alCambiar) return;
          const v = valorDe(f);
          if (v === f.ultimo) return;
          f.ultimo = v;
          try { alCambiar(v, valores(), ctl); }
          catch (e) { if (window.console) console.error(e); }
        };
        f.el.addEventListener('input', re);
        f.el.addEventListener('change', re);
      });
      // Un toque en el fondo oscuro cancela sólo si no hay campos: con datos
      // escritos, un toque de más no debe costarlos.
      let desdeFondo = false;
      fondo.addEventListener('mousedown', e => {
        desdeFondo = e.target === fondo;
        // Sin esto, el clic en el fondo tiraba el foco a <body>: el siguiente
        // Tab arrancaba desde la página de atrás y Escape ya no cerraba.
        if (desdeFondo) e.preventDefault();
      });
      fondo.addEventListener('click', e => { if (simple && e.target === fondo && desdeFondo) cerrar(null); });
      // Las teclas que se escriben aquí no llegan a los atajos de la pantalla.
      ['keydown', 'keypress', 'keyup'].forEach(t => fondo.addEventListener(t, e => e.stopPropagation()));

      pila.push(d);
      if (pila.length === 1) ponerTeclado();
      document.body.appendChild(fondo);

      // Foco inicial: el primer campo; sin campos, la acción principal (o
      // Cancelar si es peligrosa). En pantallas táctiles sólo se enfoca un
      // campo de texto: una fecha o una lista abrirían su selector solas.
      const tactil = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
      const primero = filas[0];
      if (primero && (!tactil || /^(text|email|correos|number|tel|password|textarea)$/.test(primero.tipo))) enfocar(primero.el);
      else if (primero) enfocar(caja);
      else enfocar(op.peligro && bCancelar ? bCancelar : bAceptar);
    });
  }

  /* Un mensaje corto de una línea sirve de título; si trae más renglones y
     el primero es una pregunta («¿Eliminar…?»), ése es el título y el resto
     el texto. */
  function partir(mensaje) {
    if (typeof mensaje !== 'string') return null;
    const t = mensaje.trim();
    const i = t.indexOf('\n');
    const primera = (i < 0 ? t : t.slice(0, i)).trim();
    const resto = i < 0 ? '' : t.slice(i + 1).trim();
    if (primera && primera.length <= 90 && (resto === '' || /[?:]$/.test(primera))) return { titulo: primera, mensaje: resto };
    return null;
  }

  /**
   * Pregunta sí o no. Promise<boolean>: true sólo si se pulsa el botón de
   * aceptar. Opciones: titulo, aceptar, cancelar, peligro (y las de avbaDialogo).
   */
  function avbaConfirmar(mensaje, op) {
    op = Object.assign({}, op || {});
    const p = op.titulo ? null : partir(mensaje);
    return avbaDialogo(Object.assign(op, {
      titulo: op.titulo || (p ? p.titulo : (op.peligro ? '¿Continuar?' : 'Confirmar')),
      mensaje: p ? p.mensaje : mensaje,
      campos: [],
    })).then(r => r !== null);
  }

  /**
   * Aviso con un solo botón, en lugar de alert(). Promise que se resuelve al
   * cerrarlo. Opciones: titulo, aceptar ('Entendido'), estado (ok, warn, bad,
   * info), icono.
   */
  function avbaAviso(mensaje, op) {
    op = Object.assign({}, op || {});
    const p = op.titulo ? null : partir(mensaje);
    const estado = ESTADOS.test(op.estado || '') ? op.estado : 'info';
    return avbaDialogo(Object.assign(op, {
      titulo: op.titulo || (p ? p.titulo : 'Aviso'),
      mensaje: p ? p.mensaje : mensaje,
      campos: [],
      cancelar: false,
      aceptar: op.aceptar || 'Entendido',
      estado: estado,
      icono: op.icono === undefined ? ICONO_ESTADO[estado] : op.icono,
    })).then(() => undefined);
  }

  /* Regiones de los avisos flotantes. Un lector de pantalla sólo anuncia lo
     que CAMBIA dentro de una región que ya existía: si la región y el aviso
     llegan juntos, el primer aviso se pierde. Por eso se dejan listas desde
     que carga la página (vacías y fijas: no ocupan lugar ni reciben toques):
       .avba-toasts       role="status", cortés: lee el aviso al terminar lo
                          que esté diciendo.
       #avba-toast-alerta role="alert", oculta a la vista: sólo para los
                          errores (estado 'bad'), que se anuncian de
                          inmediato. */
  const SOLO_LECTOR = 'position:fixed;top:0;left:0;width:1px;height:1px;margin:-1px;padding:0;border:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap';
  function regionesAvisos() {
    if (!document.body) return null;
    asegurarEstilo();
    let nueva = false;
    let cont = document.querySelector('.avba-toasts');
    if (!cont) {
      cont = document.createElement('div');
      cont.className = 'avba-toasts';
      cont.setAttribute('role', 'status');
      cont.setAttribute('aria-live', 'polite');
      cont.setAttribute('aria-atomic', 'false');   // sólo el aviso nuevo, no los que siguen en pantalla
      document.body.appendChild(cont);
      nueva = true;
    }
    let alerta = document.getElementById('avba-toast-alerta');
    if (!alerta) {
      alerta = document.createElement('div');
      alerta.id = 'avba-toast-alerta';
      alerta.setAttribute('role', 'alert');
      alerta.setAttribute('style', SOLO_LECTOR);
      document.body.appendChild(alerta);
      nueva = true;
    }
    return { cont: cont, alerta: alerta, nueva: nueva };
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', regionesAvisos);
  else regionesAvisos();

  /**
   * Aviso flotante que se va solo. El lector de pantalla lo lee sin mover el
   * foco; los de estado 'bad', de inmediato. Opciones: estado (ok, warn, bad,
   * info, neutral), ms (cuánto dura; por omisión según el largo del texto),
   * icono. Devuelve el elemento del aviso.
   */
  function avbaToast(texto, op) {
    op = op || {};
    const r = regionesAvisos();
    if (!r) return null;
    const cont = r.cont;
    const estado = ESTADOS.test(op.estado || '') ? op.estado : 'info';
    const t = document.createElement('div');
    t.className = 'avba-toast avba-estado-' + estado;
    const icono = op.icono === false ? '' : (op.icono || ICONO_ESTADO[estado]);
    if (icono && conHojaUi()) {
      const i = document.createElement('span');
      i.className = 'ico ico-' + icono;
      i.setAttribute('aria-hidden', 'true');
      t.appendChild(i);
    }
    const s = document.createElement('span');
    s.textContent = String(texto == null ? '' : texto);
    t.appendChild(s);
    let aviso = null;
    if (estado === 'bad') {
      // El error se anuncia por la región de alerta; el aviso visible se
      // calla para no oírlo dos veces.
      t.setAttribute('aria-hidden', 'true');
      aviso = document.createElement('div');
      aviso.textContent = s.textContent;
    }
    const mostrar = () => {
      if (aviso) {
        while (r.alerta.firstChild) r.alerta.removeChild(r.alerta.firstChild);
        r.alerta.appendChild(aviso);
      }
      cont.appendChild(t);
      while (cont.children.length > 3) cont.removeChild(cont.firstChild);   // tres a la vez, como máximo
    };
    // Si la región se acaba de crear (la pantalla rehízo la página), se da
    // un momento para que el lector de pantalla la registre.
    if (r.nueva) setTimeout(mostrar, 150);
    else mostrar();
    const ms = +op.ms > 0 ? +op.ms : Math.min(9000, 3200 + s.textContent.length * 45);
    setTimeout(() => {
      t.classList.add('avba-toast-sale');
      setTimeout(() => {
        if (t.parentNode) t.parentNode.removeChild(t);
        if (aviso && aviso.parentNode) aviso.parentNode.removeChild(aviso);
      }, 260);
    }, ms + (r.nueva ? 150 : 0));
    return t;
  }

  window.avbaDialogo = avbaDialogo;
  window.avbaConfirmar = avbaConfirmar;
  window.avbaAviso = avbaAviso;
  window.avbaToast = avbaToast;
}());
