/* ══════════════════════════════════════════════════════════════
   AVBA Control de Accesos — a quién se manda un correo (api/Correo.php, cuidado 43)

   Los correos del cliente los registra Administración AVBA en Cuentas («✉ Correos del cliente»); aquí se eligen (casillas). El
   guardia y el auxiliar sólo eligen de esa lista; Administración y el administrador de la planta también escriben otro
   (CORREO_DESTINOS responde puede_otros). El equipo recuerda los que se eligieron la última vez (ca_correo_para: en cada planta, con
   su prefijo: js/planta.js). Lo usan accesos.html (las incidencias del turno) y carnets.html (los carnets de ingreso).

     var sel = CA_CORREO.poner(caja, respuestaDeCORREO_DESTINOS);
     var d = sel.datos();            // {para: [ids], otros: 'a@b.com, …'} o {error: 'Elige a quién se manda.'}
     sel.recordar(d.para);           // después de enviar
   ══════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  var GUARDA = 'ca_correo_para';
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function leer() { try { var v = JSON.parse(localStorage.getItem(GUARDA) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } }
  function guardar(ids) { try { localStorage.setItem(GUARDA, JSON.stringify(ids || [])); } catch (e) {} }

  function poner(caja, r) {
    var lista = (r && r.destinos) || [], antes = leer(), puede = !!(r && r.puede_otros), h = '';
    if (r && r.configurado === false) h += '<p class="co-aviso mal" data-sin-correo>Todavía no hay correo de salida: Administración AVBA lo revisa en Cuentas («✉ Correos del cliente»).</p>';
    if (lista.length) {
      h += '<div class="co-lista">' + lista.map(function (d) {
        var marcado = lista.length === 1 || antes.indexOf(d.id) >= 0;
        return '<label class="co-op"><input type="checkbox" data-para="' + d.id + '"' + (marcado ? ' checked' : '') + '>' +
          '<span><b>' + esc(d.nombre || d.correo) + '</b>' + (d.nombre ? '<small>' + esc(d.correo) + '</small>' : '') + '</span></label>';
      }).join('') + '</div>';
    } else {
      h += '<p class="co-aviso info" data-sin-destinos>Todavía no hay correos del cliente: Administración AVBA los agrega en Cuentas («✉ Correos del cliente»).' +
           (puede ? ' Mientras, escribe abajo a qué correo se manda.' : '') + '</p>';
    }
    if (puede) h += '<div class="co-otros"><label>Otro correo (opcional)</label><input type="email" data-otros maxlength="400" placeholder="Ej. seguridad@cliente.com" autocapitalize="none" spellcheck="false" autocomplete="off">' +
                    '<small>Varios, separados por coma.</small></div>';
    caja.innerHTML = h;
    return {
      hay: lista.length > 0 || puede,
      datos: function () {
        var para = Array.prototype.map.call(caja.querySelectorAll('input[data-para]:checked'), function (i) { return +i.dataset.para; });
        var o = caja.querySelector('[data-otros]'), otros = o ? o.value.trim() : '';
        if (!para.length && !otros) return { error: lista.length ? 'Elige a quién se manda.' : puede ? 'Escribe a qué correo se manda.' : 'Todavía no hay correos del cliente: Administración AVBA los agrega en Cuentas.' };
        return { para: para, otros: otros };
      },
      recordar: function (para) { if (para && para.length) guardar(para); }
    };
  }
  window.CA_CORREO = { poner: poner, esc: esc };
})();
