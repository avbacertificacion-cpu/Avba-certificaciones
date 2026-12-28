/* «Buscar por nombre» en la impresión individual de los carnets y los QR: «Uno o unos carnets» (carnets.html), «Unos IDs» (qr.html)
   y «Unos QR» (carnet-avba.html). Pedido del usuario (15/12/2026): «En la impresión de los QRs necesito que la impresión individual
   también haga una búsqueda por nombre, que cuando se esté escribiendo un nombre aparezcan las coincidencias».

   Arriba de la lista de números va «🔎 Buscar por nombre»: mientras se escribe (desde 2 letras, a los 250 ms de la última) se le
   pregunta al servidor —la página dice con qué acción: cada una busca sólo entre quienes ese perfil puede imprimir
   (Personal::coincidencias)— y salen las coincidencias: su número, su nombre y su empresa (o su puesto). Tocar una (o ↓ ↑ y Enter)
   agrega su número a la lista de abajo (la que ya se escribía a mano: sigue sirviendo igual) y queda su nombre en «En la lista», con
   «×» para quitarla. Enter en el buscador nunca manda el formulario. Lo que se escribe aquí no se guarda en ningún lado.

   CA_BUSCAR_CARNET.poner({
     caja:   el <textarea> con los números (lo que la página manda al servidor),
     buscar: function (texto) → Promise de {status, personas: [{codigo, nombre, empresa}], total, message},
     nada:   lo que dice cuando nadie coincide (opcional),
     que:    cómo se llama lo que se agrega («carnet», «QR»; opcional)
   }) */
(function () {
  'use strict';
  var MIN = 2, ESPERA = 250, AVISO_BUSCANDO = 300, uno = 0;

  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  // El número de un renglón de la lista («AVBA-0001», «0001», «1», «10001», «00287»): sin sus letras ni los ceros de adelante
  function numero(t) { var m = /^[A-Za-z]*\s*-?\s*0*(\d+)$/.exec(String(t || '').trim()); return m ? m[1] : null; }
  function rango(t) { var m = /^0*(\d+)-0*(\d+)$/.exec(String(t || '').trim()); return m ? [Math.min(+m[1], +m[2]), Math.max(+m[1], +m[2])] : null; }
  function tokens(v) { return String(v || '').split(/[\s,;]+/).filter(Boolean); }
  function esta(caja, codigo) {
    var n = numero(codigo);
    if (n === null) return tokens(caja.value).some(function (t) { return t.toUpperCase() === String(codigo).toUpperCase(); });
    return tokens(caja.value).some(function (t) {
      if (numero(t) === n) return true;
      var r = rango(t); return !!(r && +n >= r[0] && +n <= r[1]);
    });
  }

  function poner(o) {
    var caja = o.caja;
    if (!caja || caja.dataset.bc) return;
    caja.dataset.bc = '1';
    var k = ++uno, ID = 'bc' + k;
    var que = o.que || 'carnet';
    var div = document.createElement('div');
    div.className = 'bc';
    div.innerHTML =
      '<span class="bc-et" id="' + ID + '-et">🔎 Buscar por nombre</span>' +
      '<input class="bc-q" id="' + ID + '-q" type="search" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" enterkeyhint="search"' +
        ' placeholder="Escribe su nombre (o su número)" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="' + ID + '-lista" aria-labelledby="' + ID + '-et">' +
      '<div class="bc-lista" id="' + ID + '-lista" role="listbox" aria-label="Coincidencias" hidden></div>' +
      '<p class="bc-aviso" id="' + ID + '-aviso" aria-live="polite" hidden></p>' +
      '<div class="bc-elegidos" id="' + ID + '-elegidos" hidden></div>' +
      '<span class="bc-et bc-o">O escribe sus números:</span>';
    caja.parentNode.insertBefore(div, caja);
    var q = div.querySelector('.bc-q'), lista = div.querySelector('.bc-lista'), aviso = div.querySelector('.bc-aviso'), elegidos = div.querySelector('.bc-elegidos');
    var res = [], activo = -1, pedido = 0, tEspera = null, tBuscando = null, tAviso = null;
    var agregados = [];                          // [{codigo, nombre, empresa}] los que se agregaron desde aquí (para enseñar su nombre)

    function cerrar() { lista.hidden = true; lista.innerHTML = ''; q.setAttribute('aria-expanded', 'false'); q.removeAttribute('aria-activedescendant'); res = []; activo = -1; }
    function mensaje(t) { lista.innerHTML = '<div class="bc-msg">' + esc(t) + '</div>'; lista.hidden = false; q.setAttribute('aria-expanded', 'true'); }
    function pintar(r, texto) {
      res = r.personas || [];
      activo = res.length === 1 ? 0 : -1;
      if (!res.length) { mensaje(o.nada || ('Nadie con «' + texto + '» en la base.')); return; }
      var h = res.map(function (p, i) {
        var ya = esta(caja, p.codigo);
        return '<button type="button" class="bc-op' + (ya ? ' ya' : '') + '" role="option" id="' + ID + '-op' + i + '" data-i="' + i + '" aria-selected="' + (i === activo) + '">' +
          '<b class="bc-num">' + esc(p.codigo) + '</b><span class="bc-nom">' + esc(p.nombre) + '</span>' +
          '<span class="bc-emp">' + (ya ? '<span class="bc-ya">✓ Ya está en la lista</span>' : esc(p.empresa || '')) + '</span></button>';
      }).join('');
      var mas = (r.total || 0) - res.length;
      if (mas > 0) h += '<div class="bc-msg">Y ' + mas + (mas === 1 ? ' más' : ' más') + ': escribe más de su nombre.</div>';
      lista.innerHTML = h; lista.hidden = false; q.setAttribute('aria-expanded', 'true');
      marcarActivo();
    }
    function marcarActivo() {
      lista.querySelectorAll('.bc-op').forEach(function (b, i) { b.setAttribute('aria-selected', String(i === activo)); });
      if (activo >= 0) {
        q.setAttribute('aria-activedescendant', ID + '-op' + activo);
        var b = lista.querySelector('#' + ID + '-op' + activo);
        if (b && b.scrollIntoView) b.scrollIntoView({ block: 'nearest' });
      } else q.removeAttribute('aria-activedescendant');
    }
    function buscar() {
      var texto = q.value.trim();
      clearTimeout(tEspera); clearTimeout(tBuscando);
      if (texto.replace(/[\s\-]/g, '').length < MIN) { pedido++; cerrar(); return; }
      tEspera = setTimeout(function () {
        var este = ++pedido;
        tBuscando = setTimeout(function () { if (este === pedido) mensaje('Buscando…'); }, AVISO_BUSCANDO);
        Promise.resolve().then(function () { return o.buscar(texto); }).then(function (r) {
          if (este !== pedido) return;                  // ya se escribió otra cosa: ésta ya no sirve
          clearTimeout(tBuscando);
          if (!r || r.status !== 'success') { mensaje((r && r.message) || 'No se pudo buscar.'); return; }
          pintar(r, texto);
        }).catch(function () {
          if (este !== pedido) return;
          clearTimeout(tBuscando);
          mensaje('No se pudo buscar: revisa tu conexión a internet.');
        });
      }, ESPERA);
    }
    function avisar(t) {
      aviso.textContent = t; aviso.hidden = false;
      clearTimeout(tAviso); tAviso = setTimeout(function () { aviso.hidden = true; }, 4000);
    }
    function agregar(p) {
      var ya = esta(caja, p.codigo);
      if (!ya) {
        var v = caja.value.replace(/[\s,;]+$/, '');
        caja.value = (v ? v + ', ' : '') + p.codigo;
        caja.dispatchEvent(new Event('input', { bubbles: true }));
      }
      if (!agregados.some(function (x) { return x.codigo === p.codigo; })) agregados.push(p);
      pintarElegidos();
      avisar((ya ? 'Ya estaba en la lista: ' : '✓ Agregado: ') + p.nombre + ' (' + p.codigo + ')');
      q.value = ''; pedido++; cerrar();
    }
    // Quita de la lista lo que se agregó desde aquí: el texto tal cual se puso o, si se escribió a mano, un número suelto igual
    function quitar(codigo) {
      var n = numero(codigo), partes = caja.value.split(/([\s,;]+)/), fuera = false;
      for (var i = 0; i < partes.length; i += 2) {
        var t = partes[i];
        if (t && (t.toUpperCase() === String(codigo).toUpperCase() || (n !== null && numero(t) === n && !/^(a|al|hasta)$/i.test(partes[i + 2] || '') && !/^(a|al|hasta)$/i.test(partes[i - 2] || '')))) { partes[i] = ''; fuera = true; }
      }
      if (fuera) {
        caja.value = tokens(partes.join(' ')).length ? partes.join('').replace(/^[\s,;]+/, '').replace(/[\s,;]+$/, '').replace(/\s*[,;]\s*(?:[,;]\s*)+/g, ', ').replace(/ {2,}/g, ' ') : '';
        caja.dispatchEvent(new Event('input', { bubbles: true }));
      }
      agregados = agregados.filter(function (x) { return x.codigo !== codigo; });
      pintarElegidos();
    }
    function pintarElegidos() {
      agregados = agregados.filter(function (x) { return esta(caja, x.codigo); });   // si se borró a mano de la lista, ya no está
      elegidos.hidden = !agregados.length;
      elegidos.innerHTML = agregados.length ? '<span class="bc-et">En la lista (' + agregados.length + '):</span>' + agregados.map(function (p) {
        return '<span class="bc-chip" data-codigo="' + esc(p.codigo) + '"><span><b>' + esc(p.codigo) + '</b> · ' + esc(p.nombre) + '</span>' +
               '<button type="button" data-quitar="' + esc(p.codigo) + '" aria-label="Quitar ' + esc(p.nombre) + ' de la lista" title="Quitar de la lista">×</button></span>';
      }).join('') : '';
    }

    q.addEventListener('input', function () { activo = -1; buscar(); });
    q.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') {                       // nunca manda el formulario: agrega la que está marcada (o la única)
        ev.preventDefault();
        if (activo >= 0 && res[activo]) agregar(res[activo]);
        else if (res.length === 1) agregar(res[0]);
        return;
      }
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
        if (!res.length) return;
        ev.preventDefault();
        activo = ev.key === 'ArrowDown' ? (activo + 1) % res.length : (activo <= 0 ? res.length - 1 : activo - 1);
        marcarActivo();
        return;
      }
      if (ev.key === 'Escape' && !lista.hidden) { ev.preventDefault(); cerrar(); }
    });
    // Tocar una coincidencia: el buscador no pierde el foco (sigue el teclado para buscar a la siguiente)
    lista.addEventListener('mousedown', function (ev) { ev.preventDefault(); });
    // Todo va dentro de la etiqueta de la opción (<label class="opcion">): un toque aquí no debe irse a su botón de radio
    div.addEventListener('click', function (ev) {
      if (ev.target === q) return;
      ev.preventDefault();
      var b = ev.target.closest('.bc-op');
      if (b) { var p = res[+b.dataset.i]; if (p) agregar(p); return; }
      var x = ev.target.closest('button[data-quitar]');
      if (x) quitar(x.dataset.quitar);
    });
    caja.addEventListener('input', pintarElegidos);
    document.addEventListener('pointerdown', function (ev) { if (!div.contains(ev.target)) cerrar(); });
    return { input: q, agregar: agregar };
  }

  window.CA_BUSCAR_CARNET = { poner: poner };
})();
