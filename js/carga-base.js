/* AVBA Control de Accesos — «Cargar Excel» de la base del personal con su revisión completa, y la tarjeta «Actualizar la base desde
   SharePoint» (sólo la planta con la regla sharepoint: CDU).

   Lo usan personal.html (Administración AVBA y el administrador de la planta) y cargar-base.html (el AUXILIAR de CDU, que sólo sube el
   Excel; pedido del usuario: «necesito poder crear un usuario que sea auxiliar, es decir, ese usuario solo podrá entrar a la pestaña
   para subir el Excel»). Un solo código para las dos: la misma revisión, los mismos ids (#v-imp, #imp-*, #c-sp, #sp-*).

   La página pone donde van <div data-carga="sp"></div> (la tarjeta) y <div data-carga="imp"></div> (la ventana) y carga este archivo
   DESPUÉS de ellos (los reemplaza al momento, así la página ya los encuentra) y css/carga-base.css. Luego:

     var carga = CA_CARGA_BASE.iniciar({
       get, post, postForm,          // sus llamadas al servidor (con su sesión; 401 ya resuelto)
       toast, abrirV, cerrarV,       // sus avisos y ventanas
       idsAutomaticos: function () { return true|false },   // (CDU) el ID lo pone el sistema: cambia el texto de ayuda
       imprimirQr: true|false,       // al cargar con IDs nuevos, «Imprimir los QR…» (el auxiliar: «Administración AVBA imprime…»)
       auxiliar: true|false,         // (CDU) el auxiliar: sin la casilla para marcar a muchos «no viene»; el servidor dice qué no puede cargar
       ayudaDrive: function (copia) { return html },          // «Revisar y cargar» una copia de Drive (personal.html)
       alCargar: function (r, copiaDrive) {}                  // después de «Cargar a la base»
     });
     carga.abrirImp(copiaDrive|null, 'sharepoint'|undefined, {sustituir: true}?); carga.cargarSp(); carga.renDe(x)
     ({sustituir: true}: «Sustituir toda la base con un Excel», CDU, sólo Administración AVBA: un solo resumen y el Excel manda)
*/
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var HTML = {
    sp: [
      "<!-- Actualizar la base desde el SharePoint del cliente (sólo la planta con la regla sharepoint: CDU; api/SharePoint.php): el enlace",
      "         del archivo (se pega cada vez que cambia), abrirlo (Microsoft pide el correo y el código en su página) y cargar lo descargado -->",
      "    <div class=\"card\" id=\"c-sp\" hidden>",
      "      <h2 style=\"margin:0\">Actualizar la base desde SharePoint</h2>",
      "      <p class=\"dr-texto\">La base del cliente está en su SharePoint. Ábrela, descárgala y cárgala aquí: antes de guardar verás la revisión de siempre.</p>",
      "      <div class=\"campo\" style=\"margin-top:10px\"><label for=\"sp-enlace\">Enlace del archivo en SharePoint</label>",
      "        <input type=\"url\" id=\"sp-enlace\" maxlength=\"2000\" inputmode=\"url\" autocomplete=\"off\" autocapitalize=\"off\" autocorrect=\"off\" spellcheck=\"false\" placeholder=\"https://….sharepoint.com/…\"></div>",
      "      <p class=\"dr-texto\" id=\"sp-info\"></p>",
      "      <div class=\"acciones\">",
      "        <button class=\"btn sec chico\" type=\"button\" id=\"sp-guardar\" hidden>Guardar el enlace</button>",
      "        <a class=\"btn chico\" id=\"sp-abrir\" target=\"_blank\" rel=\"noopener noreferrer\" hidden>1. Abrir en SharePoint</a>",
      "        <button class=\"btn chico\" type=\"button\" id=\"sp-cargar\">2. Cargar el archivo descargado</button>",
      "      </div>",
      "      <details style=\"margin-top:10px\" id=\"sp-pasos\"><summary>Cómo hacerlo desde el teléfono (iPhone)</summary>",
      "        <ol class=\"pasos\" style=\"margin-top:10px\">",
      "          <li>Si te mandaron otro enlace, pégalo arriba y toca «Guardar el enlace».</li>",
      "          <li>Toca «Abrir en SharePoint». Si Microsoft te pide tu correo y un código, escríbelos en <b>su</b> página: el código llega a tu correo y sirve 30 minutos. La plataforma nunca los ve.</li>",
      "          <li>Descarga el archivo. En Excel en la web: «Archivo» → «Guardar como» → «Descargar una copia». Si en el teléfono sólo te deja verlo, en Safari toca «aA» → «Solicitar sitio web de escritorio». En el iPhone queda en Archivos → Descargas.</li>",
      "          <li>Regresa aquí y toca «Cargar el archivo descargado»: elige el archivo, revisa lo que va a pasar y toca «Cargar a la base».</li>",
      "          <li>Al terminar, borra el archivo de Descargas: trae datos de las personas.</li>",
      "        </ol>",
      "      </details>",
      "    </div>"
    ].join('\n'),
    imp: [
      "<!-- Cargar Excel -->",
      "<div class=\"fondo\" id=\"v-imp\" hidden>",
      "  <div class=\"ventana\" role=\"dialog\" aria-modal=\"true\" aria-labelledby=\"imp-tit\">",
      "    <button class=\"cerrar\" type=\"button\" data-cerrar aria-label=\"Cerrar\">×</button>",
      "    <h2 id=\"imp-tit\">Cargar Excel del personal</h2>",
      "    <p style=\"font-size:13.5px;color:var(--sub);line-height:1.5\" id=\"imp-ayuda\">El Excel (.xlsx o .csv) debe tener una columna con el <b>ID</b> de la credencial y otra con el <b>nombre</b> (o nombres y apellidos en columnas separadas). Empresa y cargo son opcionales. Primero se revisa y te dice qué va a pasar; nada cambia hasta que tocas «Cargar a la base». No se quita a nadie que ya esté.</p>",
      "    <p style=\"font-size:13.5px;line-height:1.5\" class=\"aviso info\" id=\"imp-ayuda-auto\" hidden><b>En esta planta el ID lo pone el sistema.</b> Basta con el <b>nombre</b> (o nombres y apellidos en columnas separadas); puesto y empresa son opcionales y lo demás (NSS, CURP…) no se guarda. Quien ya está en la base (por su nombre) conserva su ID; a los nuevos se les pone el siguiente, en el orden del archivo (10001, 10002…). Si alguien ya trae ID en el Excel, se respeta.</p>",
      "    <p style=\"font-size:13.5px;color:var(--sub);line-height:1.5\" id=\"imp-ayuda-drive\" hidden></p>",
      "    <p style=\"font-size:13.5px;line-height:1.5\" class=\"aviso info\" id=\"imp-ayuda-sust\" hidden><b>♻ Sustituir toda la base (empezar de cero, sin revisión).</b> Elige el Excel de la base de ingreso: la base queda con <b>exactamente las personas de ese archivo</b>. No se revisa renglón por renglón: un carnet con otro nombre toma el del Excel y quien no viene sale de la base. Sus entradas y salidas, fotografías, permisos y vetos se quedan con su carnet, y el personal de AVBA con su QR propio no se toca. Antes de guardar verás un resumen.</p>",
      "    <div class=\"campo\" style=\"margin-top:12px\" id=\"imp-campo-archivo\"><label for=\"imp-archivo\">Archivo</label><input type=\"file\" id=\"imp-archivo\" accept=\".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv\"></div>",
      "    <div class=\"aviso\" id=\"imp-msg\" hidden role=\"status\"></div>",
      "    <div id=\"imp-res\" hidden>",
      "      <h3 id=\"imp-cols-t\">Columnas</h3>",
      "      <p style=\"font-size:12.5px;color:var(--sub)\" id=\"imp-fila\"></p>",
      "      <div class=\"fila\" id=\"imp-cols\"></div>",
      "      <div class=\"resumen-imp\" id=\"imp-cuenta\"></div>",
      "      <div id=\"imp-detalle\"></div>",
      "    </div>",
      "    <div class=\"fila\" style=\"margin-top:12px\">",
      "      <button class=\"btn sec\" type=\"button\" id=\"imp-revisar\">Revisar</button>",
      "      <button class=\"btn\" type=\"button\" id=\"imp-aplicar\" hidden>Cargar a la base</button>",
      "    </div>",
      "  </div>",
      "</div>"
    ].join('\n')
  };
  // La tarjeta y la ventana, donde la página las pide (al momento: este archivo va después de ellas)
  Array.prototype.forEach.call(document.querySelectorAll('[data-carga]'), function (d) {
    var h = HTML[d.getAttribute('data-carga')];
    if (h) d.outerHTML = h;
  });

  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fecha(t) { return t ? t.slice(8, 10) + '/' + t.slice(5, 7) + '/' + t.slice(0, 4) : ''; }
  function fechaALas(t) { return t ? fecha(t) + ' a las ' + t.slice(11, 16) : ''; }

  function iniciar(O) {
    O = O || {};
    if (!$('v-imp')) return null;
    // La ventana se cierra con su «×» o tocando fuera (la página también puede cerrarla con Escape)
    $('v-imp').addEventListener('click', function (ev) { if (ev.target === $('v-imp') || ev.target.closest('[data-cerrar]')) O.cerrarV('v-imp'); });

    /* ══ Cargar Excel ══ */
    var imp = null;                                   // lo último que respondió el servidor
    var impDrive = null;                              // «Revisar y cargar» una copia de Drive: la del servidor en lugar de un archivo
    // (CDU, IDs fijos) los renglones detenidos porque su carnet «ya es de otra persona» que quien revisa aprobó como LA MISMA PERSONA
    // con el nombre corregido (pedido del usuario: «Son la misma persona solo corrigieron el nombre, no tengo manera de aprobarlo en la
    // carga»): clave → {c, antes, ahora}, tal como lo dijo la revisión; viajan en cada revisión y en la carga (`misma_persona`)
    var MISMA = {};
    // (CDU, la base de ingreso) «Es la misma persona que el renglón…» de quien ya no viene en el Excel: su carnet viejo queda LIGADO a ese
    // renglón (clave → {c, de, antes, ahora}); las ligas que se quitan (clave → true) y si Administración pide marcar a quienes ya no vienen
    var MISMA_QUE = {}, QUITAR_LIGA = {}, MARCAR_NV = false;
    // (CDU, sólo Administración AVBA) «Reemplazar la base con este Excel»: quien está en la base y no viene en el archivo sale de la base
    // (sus entradas y salidas, su fotografía y sus permisos se quedan). QUITAR_R: lo que quien revisa cambió de lo propuesto (clave →
    // true se quita | false se queda); viaja como `quitar`
    var REEMPLAZAR = false, QUITAR_R = {};
    // (CDU, sólo Administración AVBA) «Sustituir toda la base con este Excel» (empezar de cero, sin revisión; pedido del usuario: «Dame la
    // opción de subir esta base sin que me haga una validación, solo para sustituir todo y empezar de cero con la información»): el Excel
    // manda. La revisión se vuelve un solo resumen (pintarSustituir) y viaja como `sustituir`; no se borra al cambiar de archivo
    var SUSTITUIR = false;
    // (CDU, cuidado 48) una copia ATRASADA del Excel no regresa lo más nuevo: lo que se queda como está (r.atrasado). REGRESAR: las personas
    // que Administración AVBA pide que tomen lo que dice el Excel (clave → true); viaja como `regresar`
    var REGRESAR = {};
    var SOLO_LIMITE = false;                            // (ATC) sólo la fecha límite del IMSS: sin agregar personas ni cambiar nombres
    function limpiarAprobaciones() { SOLO_LIMITE = false; MISMA = {}; MISMA_QUE = {}; QUITAR_LIGA = {}; MARCAR_NV = false; REEMPLAZAR = false; QUITAR_R = {}; REGRESAR = {}; }
    var origen = 'excel';                             // de dónde viene (para el historial): «Cargar Excel» o el archivo de SharePoint
    /** El título y la ayuda de la ventana: Cargar Excel, la copia de Drive o «Sustituir toda la base» */
    function ponerAyuda() {
      var copia = impDrive, auto = !!O.idsAutomaticos();
      $('imp-tit').textContent = copia ? 'Revisar y cargar la copia de Drive' : SUSTITUIR ? 'Sustituir toda la base con un Excel' : 'Cargar Excel del personal';
      $('imp-ayuda').hidden = !!copia || auto || SUSTITUIR; $('imp-ayuda-auto').hidden = !!copia || !auto || SUSTITUIR;
      $('imp-ayuda-sust').hidden = !SUSTITUIR;
      $('imp-ayuda-drive').hidden = !copia;
    }
    function abrirImp(copia, de, op) {
      impDrive = copia || null; limpiarAprobaciones(); origen = de === 'sharepoint' ? 'sharepoint' : 'excel';
      SUSTITUIR = !!(op && op.sustituir) && !copia && !O.auxiliar;
      $('imp-archivo').value = ''; $('imp-msg').hidden = true; $('imp-res').hidden = true; $('imp-aplicar').hidden = true; imp = null;
      ponerAyuda();
      if (copia) $('imp-ayuda-drive').innerHTML = O.ayudaDrive ? O.ayudaDrive(copia) : '';
      $('imp-campo-archivo').hidden = !!copia;
      O.abrirV('v-imp');
      if (copia) enviarImp('revisar');
    }
    // «Volver a la revisión normal» desde el resumen de «Sustituir toda la base»
    $('imp-detalle').addEventListener('click', function (ev) {
      if (!ev.target || ev.target.id !== 'imp-sust-volver') return;
      SUSTITUIR = false; ponerAyuda(); enviarImp('revisar');
    });
    $('imp-archivo').addEventListener('change', function () { imp = null; limpiarAprobaciones(); $('imp-res').hidden = true; $('imp-aplicar').hidden = true; if ($('imp-archivo').files[0]) enviarImp('revisar'); });
    // «Es la misma persona»: marcarla (o quitarla) vuelve a revisar, así se ve cómo queda antes de «Cargar a la base»
    $('imp-detalle').addEventListener('change', function (ev) {
      var t = ev.target;
      if (!t || !t.matches) return;
      // (CDU) quien ya no viene: «Es la misma persona que el renglón…» (una por carnet viejo), quitar una liga, marcar a los que no vienen
      if (t.matches('input[data-misma-que]')) {
        var mq = null;
        try { mq = JSON.parse(t.getAttribute('data-misma-que')); } catch (e) {}
        if (!mq || mq.c === undefined) return;
        if (t.checked) { MISMA_QUE[String(mq.c)] = { c: String(mq.c), de: String(mq.de), antes: mq.antes, ahora: mq.ahora }; delete QUITAR_LIGA[String(mq.c)]; }
        else delete MISMA_QUE[String(mq.c)];
        enviarImp('revisar'); return;
      }
      if (t.matches('input[data-liga]')) {
        var cl = t.getAttribute('data-liga');
        if (t.checked) delete QUITAR_LIGA[cl]; else QUITAR_LIGA[cl] = true;
        enviarImp('revisar'); return;
      }
      if (t.id === 'imp-marcar-nv') { MARCAR_NV = t.checked; enviarImp('revisar'); return; }
      if (t.id === 'imp-reemplazar') { REEMPLAZAR = t.checked; QUITAR_R = {}; enviarImp('revisar'); return; }
      if (t.id === 'imp-sustituir') { SUSTITUIR = t.checked; REEMPLAZAR = false; QUITAR_R = {}; ponerAyuda(); enviarImp('revisar'); return; }
      if (t.matches('input[data-quitar-r]')) { QUITAR_R[t.getAttribute('data-quitar-r')] = t.checked; cuentaReemplazo(); return; }
      if (t.matches('input[data-regresar]')) { var cr = t.getAttribute('data-regresar'); if (t.checked) REGRESAR[cr] = true; else delete REGRESAR[cr]; enviarImp('revisar'); return; }
      if (t.id === 'imp-solo-limite') { SOLO_LIMITE = t.checked; enviarImp('revisar'); return; }      // (ATC)
      if (!t.matches('input[data-misma]')) return;
      var m = null;
      try { m = JSON.parse(t.getAttribute('data-misma')); } catch (e) {}
      if (!m || m.c === undefined) return;
      if (t.checked) MISMA[String(m.c)] = { c: String(m.c), antes: m.antes, ahora: m.ahora }; else delete MISMA[String(m.c)];
      enviarImp('revisar');
    });
    function mapaElegido() {
      if (!imp) return null;
      var m = { fila: imp.fila_titulos };
      $('imp-cols').querySelectorAll('select').forEach(function (s) { m[s.dataset.k] = +s.value; });
      return m;
    }
    function msgImp(t, tipo) { $('imp-msg').innerHTML = t; $('imp-msg').className = 'aviso ' + (tipo || 'info'); $('imp-msg').hidden = !t; }
    function enviarImp(modo) {
      var f = $('imp-archivo').files[0];
      if (!impDrive && !f) { msgImp('Elige el archivo de Excel.', 'mal'); return; }
      var fd = new FormData();
      fd.append('action', 'PADRON_IMPORTAR'); fd.append('modo', modo);
      if (impDrive) fd.append('copia_drive', String(impDrive.id)); else { fd.append('archivo', f, f.name); fd.append('origen', origen); }
      var m = mapaElegido(); if (m && !SUSTITUIR) fd.append('mapa', JSON.stringify(m));
      // (CDU, Administración AVBA) «Sustituir toda la base»: el servidor decide todo solo (no lleva aprobaciones)
      if (SUSTITUIR && !O.auxiliar) fd.append('sustituir', '1');
      else {
        var lm = Object.keys(MISMA).map(function (k) { return MISMA[k]; });
        if (lm.length) fd.append('misma_persona', JSON.stringify(lm));
        var lq = Object.keys(MISMA_QUE).map(function (k) { return MISMA_QUE[k]; });
        if (lq.length) fd.append('misma_que', JSON.stringify(lq));
        var ql = Object.keys(QUITAR_LIGA);
        if (ql.length) fd.append('quitar_liga', JSON.stringify(ql));
        if (SOLO_LIMITE) fd.append('solo_limite', '1');
        if (MARCAR_NV && !O.auxiliar) fd.append('marcar_no_vienen', '1');
        if (REEMPLAZAR && !O.auxiliar) { fd.append('reemplazar', '1'); if (Object.keys(QUITAR_R).length) fd.append('quitar', JSON.stringify(QUITAR_R)); }
        if (Object.keys(REGRESAR).length && !O.auxiliar) fd.append('regresar', JSON.stringify(Object.keys(REGRESAR)));
      }
      $('imp-revisar').disabled = $('imp-aplicar').disabled = true;
      msgImp(modo === 'aplicar' ? (SUSTITUIR ? 'Sustituyendo la base…' : 'Cargando a la base…') : 'Revisando el archivo…');
      O.postForm(fd).then(function (r) {
        $('imp-revisar').disabled = $('imp-aplicar').disabled = false;
        if (r && r.titulos) { imp = r; pintarImp(r); }
        if (!r || r.status !== 'success') { msgImp(esc((r && r.message) || 'No se pudo leer el archivo.'), 'mal'); $('imp-aplicar').hidden = true; return; }
        if (r.aplicado) {
          var n = r.ids_asignados ? r.ids_asignados.length : 0, quien = n === 1 ? 'la persona nueva' : 'las ' + n + ' personas nuevas';
          // Con IDs nuevos (CDU): imprimir sus QR de una vez (el auxiliar no imprime: se lo dice a Administración)
          // (CDU, con carnet de ingreso) quien entró o cambió de carnet hoy: sus carnets para enmicar (carnets.html; también el auxiliar)
          var ap = r.aplicados || {}, nc = (ap.nuevos || 0) + (ap.ids_cambiados || 0);
          var carnets = nc && window.CA_PLANTA && CA_PLANTA.lector === 'qr'
            ? ' <a class="btn chico" style="margin-left:6px" id="imp-carnets" href="carnets.html?fecha=hoy">🪪 Imprimir los carnets de hoy</a>' : '';
          msgImp(esc(r.message) + (n ? (O.imprimirQr ? ' <a class="btn chico" style="margin-left:6px" href="qr.html?ids=' + encodeURIComponent(rangoIds(r.ids_asignados)) + '">Imprimir los QR de ' + quien + '</a>'
                                                     : ' <span id="imp-qr-adm">Administración AVBA imprime las etiquetas QR de ' + quien + ' (' + esc(rangoIds(r.ids_asignados).replace('-', ' al ')) + ').</span>') : '') + carnets, 'bien');
          $('imp-aplicar').hidden = true;
          if (O.alCargar) O.alCargar(r, impDrive);    // (personal.html: la lista, los IDs leídos que no están y la copia de Drive, que queda «cargada»)
          if (sp) cargarSp();                         // (CDU) la tarjeta de SharePoint: cuándo se guardó la última base que se cargó
        } else {
          // (CDU) el auxiliar no carga un Excel viejo, sin fecha, que no es la base de ingreso o con demasiadas personas nuevas
          if (SUSTITUIR) {
            msgImp(r.sustituir ? 'Revisa el resumen y toca «Sustituir toda la base».' : '');
            $('imp-aplicar').hidden = !r.renglones || !r.sustituir;
            $('imp-aplicar').textContent = 'Sustituir toda la base';
            return;
          }
          msgImp(r.bloqueo_auxiliar ? '' : 'Revisa lo que va a pasar. Si las columnas no son las correctas, cámbialas y toca «Revisar».');
          $('imp-aplicar').hidden = !r.renglones || !!r.bloqueo_auxiliar || !!(REEMPLAZAR && r.reemplazo && r.reemplazo.bloqueo);
          $('imp-aplicar').textContent = REEMPLAZAR && r.reemplazo ? 'Cargar y reemplazar la base' : 'Cargar a la base';
        }
      }).catch(function (e) { $('imp-revisar').disabled = $('imp-aplicar').disabled = false; msgImp(esc(e.message), 'mal'); });
    }
    $('imp-revisar').onclick = function () { enviarImp('revisar'); };
    $('imp-aplicar').onclick = function () {
      // (CDU, Administración AVBA) «Sustituir toda la base»: una sola pregunta con el resumen y los avisos (no detienen nada)
      if (SUSTITUIR) {
        var s = imp && imp.sustituir;
        if (!s || !confirm('♻ SUSTITUIR TODA LA BASE\n\nLa base queda con exactamente las ' + s.quedan + ' personas de este Excel:\n' +
                           '• Entran ' + s.entran + (s.entran === 1 ? ' persona nueva.' : ' personas nuevas.') + '\n' +
                           '• ' + (s.salen ? (s.salen === 1 ? 'Sale de la base 1 persona que no viene' : 'Salen de la base ' + s.salen + ' personas que no vienen') +
                             ' en el Excel (sus entradas, salidas, fotografías y permisos se quedan).' : 'No sale nadie de la base.') + '\n' +
                           (s.renombres_total ? '• ' + (s.renombres_total === 1 ? '1 carnet toma' : s.renombres_total + ' carnets toman') + ' el nombre que trae el Excel' +
                             (s.renombres_otra ? ' (' + s.renombres_otra + (s.renombres_otra === 1 ? ' es OTRA persona' : ' son OTRA persona') + ')' : '') + '.\n' : '') +
                           (s.avisos.length ? '\n⚠ ' + s.avisos.map(function (a) { return a.x; }).join('\n⚠ ') + '\n' : '') +
                           '\n¿Sustituir toda la base?')) return;
        enviarImp('aplicar'); return;
      }
      var nq = REEMPLAZAR && imp && imp.reemplazo ? cuentaReemplazo() : -1;
      if (!imp || !confirm((imp.otra_planta ? '⚠ ' + imp.otra_planta + '\n\n' : '') + (imp.excel_mas_viejo ? '⚠ Este archivo es MÁS VIEJO que el último que se cargó (se guardó el ' + fechaALas(imp.excel_guardado) + '; el último, el ' + fechaALas(imp.excel_mas_viejo) + ').\n\n' : '') +
                           // (ATC) la fecha límite del IMSS: a cuántos les niega la entrada desde hoy
                           (imp.limite && imp.limite.vencidos ? '⛔ ' + imp.limite.vencidos + (imp.limite.vencidos === 1 ? ' persona NO podrá entrar' : ' personas NO podrán entrar') + ' desde hoy: su fecha límite del IMSS ya llegó.\n\n' : '') +
                           (imp.limite && imp.limite.solo ? '¿Actualizar la fecha límite del IMSS de ' + imp.limite.personas + ' personas? No se agrega ni se cambia nada más.' :
                           '¿Cargar a la base? Se agregan ' + imp.cuenta.nuevos + ' personas y se actualizan ' + imp.cuenta.cambian + '.') +
                           (imp.asignados ? ' A ' + imp.asignados + ' se les pone su ID.' : '') +
                           (imp.ids_cambian ? ' A ' + imp.ids_cambian + (imp.ids_cambian === 1 ? ' se le cambia' : ' se les cambia') + ' el ID por el de su carnet.' : '') +
                           (imp.misma_persona && imp.misma_persona.length ? ' A ' + imp.misma_persona.length + (imp.misma_persona.length === 1 ? ' carnet se le corrige' : ' carnets se les corrige') +
                             ' el nombre (marcaste que es la misma persona: ' + imp.misma_persona.map(function (x) { return x.carnet + ' → ' + x.ahora; }).join(', ') + ').' : '') +
                           // (CDU, la base de ingreso) los requisitos que cambian, las ligas y quien ya no viene
                           (imp.cuenta.requisitos ? ' A ' + imp.cuenta.requisitos + (imp.cuenta.requisitos === 1 ? ' persona que ya estaba le cambian' : ' personas que ya estaban les cambian') + ' sus requisitos de ingreso.' : '') +
                           (imp.cuenta.ligados ? ' ' + imp.cuenta.ligados + (imp.cuenta.ligados === 1 ? ' carnet ligado toma' : ' carnets ligados toman') + ' los datos de su renglón.' : '') +
                           // (cuidado 48) la copia atrasada: lo más nuevo se queda
                           (imp.atrasado && imp.atrasado.personas > (imp.atrasado.regresan || 0) ? '\n\n📌 Este Excel está atrasado: en ' + (imp.atrasado.personas - (imp.atrasado.regresan || 0)) +
                             (imp.atrasado.personas - (imp.atrasado.regresan || 0) === 1 ? ' persona se queda' : ' personas se queda') + ' lo más nuevo (ya se había cargado).' : '') +
                           (nq >= 0 ? '\n\n⚠ REEMPLAZAR LA BASE: ' + (nq ? (nq === 1 ? 'sale de la base 1 persona que no viene' : 'salen de la base ' + nq + ' personas que no vienen') +
                             ' en este Excel (sus entradas, salidas, fotografías y permisos se quedan).' : 'nadie sale de la base.') :
                           imp.no_vienen && imp.no_vienen.se_marcan && imp.no_vienen.por_marcar ? ' ' + imp.no_vienen.por_marcar + (imp.no_vienen.por_marcar === 1 ? ' persona que ya no viene se marca' : ' personas que ya no vienen se marcan') +
                             ' «no viene en la última base» (la caseta lo avisa en amarillo).' : ''))) return;
      enviarImp('aplicar');
    };
    /** Los IDs nuevos como los pide «Imprimir QR»: «10001-10245» si van seguidos; si no, separados por coma */
    function rangoIds(l) {
      var n = l.map(Number), seguidos = n.every(function (x, i) { return !i || x === n[i - 1] + 1; });
      return seguidos && l.length > 2 ? l[0] + '-' + l[l.length - 1] : l.join(',');
    }
    var NOM_COL = { id: 'ID de la credencial', nombre: 'Nombre (o nombres)', paterno: 'Apellido paterno', materno: 'Apellido materno', empresa: 'Empresa', cargo: 'Cargo', limite: 'Fecha límite del IMSS' };   // (limite: sólo ATC)
    /** El renglón de Excel de cada cosa de la revisión; con un Excel de varias hojas (CDU), también de qué hoja es («PARO · 12») */
    function renDe(x) { return (x.hoja ? esc(x.hoja) + ' · ' : '') + esc(String(x.renglon)); }
    /** (CDU) El color que dan sus requisitos en la caseta al leer su credencial en una ENTRADA */
    var COLORES = { rojo: 'ROJO: no entra', amarillo: 'AMARILLO', verde: 'VERDE' };
    function colTxt(c) { return '<span class="col ' + (c || 'sin') + '">' + (COLORES[c] || 'sin requisitos') + '</span>'; }
    function enRenglon(x) { return 'renglón ' + renDe(x); }
    /** Cuántas personas se guardan con requisitos distintos. En CDU (la base de ingreso: trae cambian_visibles) separa las nuevas de las que
     *  ya estaban, para que no choque con «N cambia en sus requisitos de ingreso» y «Qué cambia… (N personas)» (sólo las que ya estaban;
     *  revisión: la misma pantalla decía 1, 1 y 3). */
    function textoCambianReq(q, r) {
      if (!q.cambian) return 'Sin cambios en los requisitos.';
      if (!r.req_cambios) return '<b>' + q.cambian + '</b> ' + (q.cambian === 1 ? 'persona con cambios en sus requisitos.' : 'personas con cambios en sus requisitos.');
      var ya = q.cambian_visibles || 0, igual = q.sin_cambio_visible || 0, nuevas = Math.max(0, q.cambian - ya - igual), partes = [];
      if (nuevas) partes.push(nuevas + (nuevas === 1 ? ' nueva' : ' nuevas'));
      if (ya) partes.push(ya + (ya === 1 ? ' que ya estaba y le cambian' : ' que ya estaban y les cambian'));
      if (igual) partes.push(igual + (igual === 1 ? ' que sólo se guarda de nuevo (no cambia nada que se vea)' : ' que sólo se guardan de nuevo (no cambia nada que se vea)'));
      return 'Requisitos al día de <b>' + q.cambian + '</b> ' + (q.cambian === 1 ? 'persona' : 'personas') + (partes.length ? ' (' + partes.join(', ') + ')' : '') + '.';
    }
    /** (CDU, sólo Administración AVBA) «Reemplazar la base con este Excel»: la casilla y, marcada, quién sale de la base (con lo que se sabe de
     *  cada quien: su nombre en el Excel con otro carnet, cuándo pasó por la caseta, su fotografía, sus permisos…). Cada uno con su casilla:
     *  quien tiene requisitos (vino de una base de ingreso) sale; quien no (agregado a mano o desde la asistencia), se queda si no se marca */
    var ICONO_R = { repetido: '🔁', mano: '✋', sistema: '🔢', entro: '🚪', foto: '📷', permisos: '📱', veto: '⛔', asistencia: '🕘' };
    function htmlReemplazo(r) {
      if (O.auxiliar || !r.reemplazo_disponible) return '';
      var h = '<label class="misma-ok" id="imp-reemplazar-l" style="margin-top:12px"><input type="checkbox" id="imp-reemplazar"' + (REEMPLAZAR ? ' checked' : '') + '> <span><b>Reemplazar la base con este Excel</b>: ' +
        'quien está en la base y no viene en este archivo sale de la base. Sus entradas y salidas, su fotografía, sus permisos y sus incidencias se quedan ' +
        '(van por su ID: si vuelve en otro Excel, los recupera).</span></label>';
      var R = r.reemplazo;
      if (!REEMPLAZAR || !R) return h;
      if (R.bloqueo) h += '<div class="aviso mal" id="imp-reemplazo-bloqueo" style="margin-top:8px"><b>No se puede reemplazar la base con este archivo.</b> ' + esc(R.bloqueo) +
        ' Quita la marca de arriba para cargarlo sin quitar a nadie.</div>';
      var cc = R.cambian_carnet || [];
      if (cc.length) h += '<h3>Pasan al carnet que trae el Excel (' + cc.length + ')</h3><p class="cifras" id="imp-cambian-carnet">Estaban en la base con otro carnet que este Excel no trae: ' +
        'al cargar pasan a su carnet del Excel con su fotografía, sus permisos y su veto (así no quedan dos veces).</p><ul class="imp-l" id="imp-cambian-carnet-l">' +
        cc.map(function (x) { return '<li><div class="t">' + esc(x.nombre) + '</div><div class="m">' + enRenglon(x) + ': ' + esc(x.antes) + ' → <b>' + esc(x.ahora) + '</b></div></li>'; }).join('') + '</ul>';
      if (!R.total) return h + '<div class="aviso bien" id="imp-reemplazo" style="margin-top:8px">Todos los de la base vienen en este Excel: nadie sale de la base.</div>';
      h += '<h3>Salen de la base (<span id="imp-reemplazo-n">' + R.quitan + '</span> de ' + R.total + ')</h3><div class="aviso info" id="imp-reemplazo" style="margin-top:6px">' +
        'Están en la base y <b>no vienen en este Excel</b>. Los marcados salen de la base al cargar; <b>quita la marca</b> a quien deba quedarse. ' +
        'Quien no venía en la base de ingreso (lo agregaron a mano o desde la asistencia) empieza sin marcar. ' +
        'Lo que sale de la base es su renglón y sus requisitos; <b>sus entradas, salidas, fotografía, permisos e incidencias se quedan</b>.</div>' +
        '<ul class="imp-l" id="imp-reemplazo-l">' + R.personas.map(function (x) {
          var q = Object.prototype.hasOwnProperty.call(QUITAR_R, x.c) ? QUITAR_R[x.c] : x.quitar;
          return '<li data-r="' + esc(x.c) + '"><label class="misma-ok"><input type="checkbox" data-quitar-r="' + esc(x.c) + '"' + (q ? ' checked' : '') + '> <span><b>' + esc(x.carnet) + ' · ' + esc(x.nombre) + '</b>' +
            (x.empresa ? ' · ' + esc(x.empresa) : '') + '</span></label>' +
            x.avisos.map(function (a) { return '<div class="m" data-aviso="' + esc(a.t) + '">' + (ICONO_R[a.t] || '•') + ' ' + esc(a.x) + '</div>'; }).join('') + '</li>';
        }).join('') + '</ul>' + (R.total > R.personas.length ? '<p class="cifras">Y ' + (R.total - R.personas.length) + ' más (salen como se propone).</p>' : '');
      return h;
    }
    /** Cuántos salen de la base con lo marcado ahora (sin volver a revisar) */
    function cuentaReemplazo() {
      var R = imp && imp.reemplazo;
      if (!R) return 0;
      var n = 0, en = {};
      $('imp-detalle').querySelectorAll('input[data-quitar-r]').forEach(function (i) { en[i.getAttribute('data-quitar-r')] = 1; if (i.checked) n++; });
      R.personas.forEach(function (x) { if (!en[x.c] && x.quitar) n++; });
      n += Math.max(0, R.quitan - R.personas.filter(function (x) { return x.quitar; }).length);   // (los que no caben en la lista)
      if ($('imp-reemplazo-n')) $('imp-reemplazo-n').textContent = n;
      if ($('imp-reemplazo-cifra')) $('imp-reemplazo-cifra').textContent = n;
      return n;
    }
    /** (CDU, la base de ingreso) Quien ya no viene en el Excel (con «Es la misma persona que el renglón…») y los carnets ya ligados */
    function htmlNoVienen(r) {
      var h = '', nv = r.no_vienen;
      if (r.ya_no_vienen && r.ya_no_vienen.length && !(REEMPLAZAR && r.reemplazo)) {
        h += '<h3>Ya no vienen en este Excel (' + nv.total + ')</h3><div class="aviso info" id="imp-no-vienen" style="margin-top:6px">Están en la base con sus requisitos, pero este archivo ya no los trae: ' +
          'se quedarían con lo de la última vez que vinieron. Casi siempre es <b>la misma persona</b> que el Excel trae ahora con <b>otro carnet</b>: si es así, márcalo y su carnet de antes ' +
          'toma la empresa y los requisitos de ese renglón en esta carga y en las siguientes (conserva su nombre, su fotografía, sus permisos y su historial). ' +
          (nv.se_marcan ? 'A los que no marques' + (nv.ya_marcados ? ' (y no tengan ya la marca)' : '') + ', la caseta les avisa en <b>amarillo</b> «No viene en la última base de ingreso».'
            : nv.motivo ? 'No se les pone la marca «No viene en la última base de ingreso» porque ' + esc(nv.motivo) + '.'
            : 'Son más de ' + nv.limite + ': no se les pone sola la marca «No viene en la última base de ingreso» (¿el archivo está completo?).') + '</div>' +
          (!O.auxiliar && (nv.puede_pedir || nv.pedido) ? '<label class="misma-ok"><input type="checkbox" id="imp-marcar-nv"' + (nv.pedido ? ' checked' : '') + '> Sí, el archivo está completo: marcar a los ' +
            nv.total + ' como «No viene en la última base de ingreso» (la caseta les avisa en amarillo)</label>' : '') +
          '<ul class="imp-l" id="imp-no-vienen-l">' + r.ya_no_vienen.map(function (y) {
            var marca = y.marcado ? ' · ya marcado «no viene» desde el ' + esc(fecha(y.marcado)) : '';
            return '<li><div class="t">' + esc(y.carnet) + ' · ' + esc(y.nombre) + '</div><div class="m">' + esc(y.empresa || 'sin empresa') + ' · en la caseta: ' + colTxt(y.color) +
              (y.queda && y.queda !== y.color ? ' → ' + colTxt(y.queda) : '') + (y.por ? ' (' + esc(y.por) + ')' : '') + marca + '</div>' +
              (y.liga_vieja ? '<div class="m">Estaba ligado a ' + esc(y.liga_vieja.carnet) + ' (' + esc(y.liga_vieja.nombre) + '), pero ' + (y.se_quita ? 'quitaste la liga.' : 'cambió el nombre de uno de los dos: revísalo otra vez.') + '</div>' : '') +
              (y.parece.length ? y.parece.map(function (x) {
                return '<label class="misma-ok"><input type="checkbox" data-misma-que="' + esc(JSON.stringify(x.misma)) + '"' + (MISMA_QUE[x.misma.c] && MISMA_QUE[x.misma.c].de === x.misma.de ? ' checked' : '') + '> <span><b>Es la misma persona</b> que el ' +
                  enRenglon(x) + ' (carnet ' + esc(x.carnet) + ', «' + esc(x.nombre) + '»' + (x.empresa ? ', ' + esc(x.empresa) : '') + '): en el Excel está en ' + colTxt(x.color) + '</span></label>';
              }).join('') : '<div class="m">No se encontró en el Excel a alguien que parezca ser la misma persona.</div>') + '</li>';
          }).join('') + '</ul>' + (nv.total > r.ya_no_vienen.length ? '<p class="cifras">Y ' + (nv.total - r.ya_no_vienen.length) + ' más.</p>' : '');
      }
      if (r.ligados && r.ligados.length) {
        var nuevas = r.ligados.filter(function (l) { return l.nueva; }).length;
        h += '<h3>Carnets ligados a su renglón (' + r.ligados.length + ')</h3><p class="cifras" id="imp-ligados-nota">La misma persona que el Excel trae con otro carnet: el carnet de antes toma la empresa y los requisitos de su renglón' +
          (nuevas ? ' (' + nuevas + (nuevas === 1 ? ' liga nueva: se guarda' : ' ligas nuevas: se guardan') + ' al cargar)' : '') + '. Quita la marca si no es la misma persona.</p><ul class="imp-l" id="imp-ligados">' +
          r.ligados.map(function (l) {
            var x = l.con;
            return '<li><div class="t">' + esc(l.carnet) + ' · ' + esc(l.nombre) + '</div><div class="m">toma los datos del ' + enRenglon(x) + ' (carnet ' + esc(x.carnet) + ', «' + esc(x.nombre) + '»): en la caseta ' +
              (l.color !== x.color ? colTxt(l.color) + ' → ' + colTxt(x.color) : colTxt(x.color)) + (l.nueva ? '' : ' · ligado el ' + esc(fecha(l.desde)) + (l.por_quien ? ' por ' + esc(l.por_quien) : '')) + '</div>' +
              '<label class="misma-ok"><input type="checkbox" checked ' + (l.nueva ? 'data-misma-que="' + esc(JSON.stringify(x.misma)) + '"' : 'data-liga="' + esc(l.c) + '"') + '> Es la misma persona</label></li>';
          }).join('') + '</ul>';
      }
      return h;
    }
    /** (CDU) La misma persona dos veces dentro del Excel y el renglón sin carnet que no se carga aunque trae otros datos */
    function htmlDosCarnets(r) {
      var h = '';
      var carnets = function (l) { return l.map(function (c) { return '<div class="m">' + esc(c.carnet) + ' · ' + enRenglon(c) + (c.empresa ? ' · ' + esc(c.empresa) : '') + ' · en la caseta: ' + colTxt(c.color) + '</div>'; }).join(''); };
      if (r.dos_carnets && r.dos_carnets.length) {
        var dist = r.dos_carnets.filter(function (g) { return g.distintos; }).length;
        h += '<h3>La misma persona con dos carnets en el Excel (' + r.dos_carnets.length + ')</h3><p class="cifras" id="imp-dos-nota">Se cargan los dos, cada uno con los datos de su renglón' +
          (dist ? ': en ' + dist + (dist === 1 ? ' los datos no son iguales' : ' los datos no son iguales') + ' y, según el carnet que traiga, la caseta puede dar otro color' : '') +
          '. Conviene que el cliente deje uno solo en su Excel.</p><ul class="imp-l" id="imp-dos-carnets">' +
          r.dos_carnets.map(function (g) { return '<li><div class="t">' + esc(g.nombre) + (g.distintos ? '' : ' · mismos datos') + '</div>' + carnets(g.carnets) + '</li>'; }).join('') + '</ul>';
      }
      if (r.posibles_dos && r.posibles_dos.length) {
        h += '<details><summary>Quizá la misma persona: el nombre escrito distinto en la misma empresa (' + r.posibles_dos.length + ')</summary><ul class="imp-l" id="imp-posibles-dos">' +
          r.posibles_dos.map(function (g) { return '<li><div class="t">' + esc(g.nombres[0]) + ' / ' + esc(g.nombres[1]) + '</div>' + carnets(g.carnets) + '</li>'; }).join('') +
          '</ul><p class="cifras">Pueden ser dos personas: sólo se avisa.</p></details>';
      }
      if (r.renglones_ignorados && r.renglones_ignorados.length) {
        h += '<h3>Renglones sin carnet que no se cargan aunque traen otros datos (' + r.renglones_ignorados.length + ')</h3><p class="cifras">Su nombre ya viene en otro renglón con carnet ' +
          'y se carga ése; lo de este renglón se pierde. Si es otra persona, necesita su propio renglón con otro nombre o su carnet.</p><ul class="imp-l" id="imp-ignorados">' +
          r.renglones_ignorados.map(function (x) {
            return '<li><div class="t">' + esc(x.nombre) + '</div><div class="m">Sin carnet en el ' + enRenglon(x) + (x.empresa ? ' · ' + esc(x.empresa) : '') + ' · con estos datos estaría en ' + colTxt(x.color) + '</div>' +
              '<div class="m">Se carga el carnet ' + esc(x.con) + ' (renglón ' + esc(String(x.con_renglon)) + (x.con_empresa ? ' · ' + esc(x.con_empresa) : '') + '): en ' + colTxt(x.con_color) +
              (x.otra_empresa ? ' · <b>otra empresa</b>' : '') + '</div></li>';
          }).join('') + '</ul>';
      }
      return h;
    }
    /** (CDU, sólo Administración AVBA) La casilla «Sustituir toda la base» dentro de la revisión normal */
    function htmlOfrecerSustituir(r) {
      if (O.auxiliar || !r.reemplazo_disponible) return '';
      return '<label class="misma-ok" id="imp-sustituir-l" style="margin-top:12px"><input type="checkbox" id="imp-sustituir"' + (SUSTITUIR ? ' checked' : '') + '> <span><b>♻ Sustituir toda la base con este Excel</b> ' +
        '(empezar de cero, sin revisión): la base queda con exactamente las personas de este archivo, sin aprobar nada renglón por renglón. Sus entradas y salidas, ' +
        'fotografías y permisos se quedan con su carnet.</span></label>';
    }
    /** (CDU, sólo Administración AVBA) «Sustituir toda la base con este Excel»: la revisión en un solo resumen. Los avisos informan, no detienen */
    function pintarSustituir(r) {
      var s = r.sustituir, col = s.colores || {}, hojas = Object.keys(s.por_hoja || {}).filter(function (k) { return k; });
      var lista = function (l, f) { return '<ul class="imp-l">' + l.map(f).join('') + '</ul>'; };
      $('imp-cuenta').innerHTML = '<div><b>' + s.quedan + '</b>personas quedan en la base</div>' +
        '<div><b>' + s.entran + '</b>' + (s.entran === 1 ? 'nueva' : 'nuevas') + '</div>' +
        '<div><b id="imp-sust-salen-n">' + s.salen + '</b>' + (s.salen === 1 ? 'sale de la base' : 'salen de la base') + '</div>' +
        (s.renombres_total ? '<div><b>' + s.renombres_total + '</b>' + (s.renombres_total === 1 ? 'carnet toma otro nombre' : 'carnets toman otro nombre') + '</div>' : '') +
        (s.pasan_carnet ? '<div><b>' + s.pasan_carnet + '</b>' + (s.pasan_carnet === 1 ? 'pasa a su carnet' : 'pasan a su carnet') + '</div>' : '');
      var h = '<div class="aviso info" id="imp-sust" style="margin-top:10px"><b>♻ Sustituir toda la base con este Excel.</b> La base queda con exactamente las <b>' + s.quedan + '</b> personas de este archivo' +
        (hojas.length > 1 ? ' (' + hojas.map(function (k) { return esc(k) + ': ' + s.por_hoja[k]; }).join(' · ') + ')' : '') +
        ', sin revisar renglón por renglón: un carnet con otro nombre toma el del Excel y quien no viene sale de la base. ' +
        '<b>Sus entradas y salidas, fotografías, permisos y vetos se quedan con su carnet</b>' +
        (s.propios ? '; el personal de AVBA con su QR propio (' + s.propios + ') no se toca' : '') + '.</div>';
      if (s.avisos && s.avisos.length) h += '<div class="aviso mal" id="imp-sust-avisos" style="margin-top:10px"><b>⚠ Antes de sustituir, revisa:</b>' +
        lista(s.avisos, function (a) { return '<li data-aviso="' + esc(a.t) + '"><div class="m">' + esc(a.x) + '</div></li>'; }) + 'Esto no detiene la carga: el Excel manda.</div>';
      if (r.excel_guardado) h += '<p class="cifras" id="imp-guardado">El archivo se guardó en Excel el ' + esc(fechaALas(r.excel_guardado)) + '.</p>';
      var par = function (k, n) { return '<span style="white-space:nowrap">' + colTxt(k) + ' ' + n + '</span>'; };   // el color junto a su número
      h += '<p class="cifras" id="imp-sust-colores">En la caseta, con sus requisitos de ingreso: ' + par('verde', col.verde || 0) + ' · ' + par('amarillo', col.amarillo || 0) +
        ' · ' + par('rojo', col.rojo || 0) + (col.sin ? ' · <span style="white-space:nowrap">sin requisitos ' + col.sin + '</span>' : '') + '.</p>';
      if (s.renombres && s.renombres.length) h += '<details id="imp-sust-nombres"' + (s.renombres_otra ? ' open' : '') + '><summary>Carnets que toman el nombre del Excel (' + s.renombres_total + ')</summary>' +
        lista(s.renombres, function (x) {
          return '<li data-otra="' + (x.otra ? 1 : 0) + '"><div class="t">' + esc(x.carnet) + (x.otra ? ' · <b style="color:var(--rojo)">pasa a OTRA persona</b>' : ' · corrección del nombre') + '</div>' +
            '<div class="m">' + esc(x.antes) + ' → <b>' + esc(x.ahora) + '</b></div></li>';
        }) + (s.renombres_total > s.renombres.length ? '<p class="cifras">Y ' + (s.renombres_total - s.renombres.length) + ' más.</p>' : '') + '</details>';
      if (s.salen) h += '<details id="imp-sust-salen"><summary>Salen de la base (' + s.salen + '): no vienen en este Excel</summary>' +
        lista(s.salen_lista || [], function (x) {
          return '<li><div class="t">' + esc(x.carnet) + ' · ' + esc(x.nombre) + (x.empresa ? ' · ' + esc(x.empresa) : '') + '</div>' +
            (x.avisos || []).map(function (a) { return '<div class="m">' + esc(a) + '</div>'; }).join('') + '</li>';
        }) + (s.salen > (s.salen_lista || []).length ? '<p class="cifras">Y ' + (s.salen - s.salen_lista.length) + ' más.</p>' : '') + '</details>';
      if (s.pasan_carnet) h += '<details id="imp-sust-pasan"><summary>Pasan al carnet que trae el Excel (' + s.pasan_carnet + '), con su fotografía, sus permisos y su veto</summary>' +
        lista(s.pasan_lista || [], function (x) { return '<li><div class="t">' + esc(x.nombre) + '</div><div class="m">' + enRenglon(x) + ': ' + esc(x.antes) + ' → <b>' + esc(x.ahora) + '</b></div></li>'; }) + '</details>';
      if (r.total_problemas) h += '<details id="imp-sust-problemas" open><summary>No se pueden cargar (' + r.total_problemas + ')</summary>' +
        lista(r.problemas || [], function (p) { return '<li><div class="t">' + renDe(p) + ' · ' + esc(p.texto || '') + '</div><div class="m">' + esc(p.motivo) + '</div></li>'; }) + '</details>';
      if (s.dos_carnets) h += '<p class="cifras" id="imp-sust-dos">' + s.dos_carnets + (s.dos_carnets === 1 ? ' persona viene' : ' personas vienen') + ' con dos carnets en el Excel: se cargan los dos.</p>';
      if (s.ligas) h += '<p class="cifras">Se ' + (s.ligas === 1 ? 'suelta 1 carnet ligado' : 'sueltan ' + s.ligas + ' carnets ligados') + ' a otro renglón.</p>';
      h += '<p class="cifras"><button class="btn sec chico" type="button" id="imp-sust-volver">Volver a la revisión normal</button></p>';
      $('imp-detalle').innerHTML = h;
    }
    /** (CDU, cuidado 48) La copia atrasada: lo que se queda como está porque ya se había cargado algo más nuevo */
    function htmlAtrasado(r) {
      var A = r.atrasado;
      if (!A || (!A.personas && !A.se_quedan_base_total) || A.sustituir) return '';
      var cuando = function (t) { return t ? fechaALas(t) : ''; };
      var h = '<div class="aviso info" id="imp-atrasado" style="margin-top:10px">';
      if (A.personas) {
        var quedan = A.personas - (A.regresan || 0);
        h += '<b>📌 Este Excel está atrasado en ' + A.celdas + (A.celdas === 1 ? ' celda' : ' celdas') + ' de ' + A.personas + (A.personas === 1 ? ' persona' : ' personas') +
          '</b>: no trae cambios que ya se habían cargado' + (A.cargas && A.cargas.length ? ' (' + A.cargas.map(function (c) { return esc(c.por || 'otra carga') + ', ' + esc(cuando(c.cuando)); }).join('; ') + ')' : '') +
          '. <b>Se queda lo más nuevo</b>' + (quedan !== A.personas ? ' (salvo ' + (A.regresan === 1 ? '1 persona' : A.regresan + ' personas') + ' que tomará lo del Excel)' : '') +
          '; lo demás que trae el archivo se carga como siempre.';
        h += '<details id="imp-atrasado-d" style="margin-top:6px"' + (A.personas <= 5 ? ' open' : '') + '><summary>Ver qué se queda (lo de ahora → lo que dice el Excel)</summary><ul class="imp-l" id="imp-atrasado-l">';
        (A.lista || []).forEach(function (x) {
          h += '<li data-atrasado="' + esc(x.c) + '"><span class="t">' + esc(x.carnet) + ' · ' + esc(x.nombre) + '</span>' + (x.empresa ? ' <span class="m">' + esc(x.empresa) + '</span>' : '') +
            '<ul class="que">' + x.que.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>' +
            (x.por ? '<div class="m">Lo cargó ' + esc(x.por) + (x.cuando ? ' el ' + esc(cuando(x.cuando)) : '') + '</div>' : '') +
            (A.puede_regresar ? '<br><label class="misma-ok"><input type="checkbox" data-regresar="' + esc(x.c) + '"' + (x.regresar ? ' checked' : '') +
              '> <span>Cargar lo que dice el Excel (regresar a ' + esc(x.carnet) + ')</span></label>' : (x.regresar ? '<br><b>Toma lo que dice el Excel</b>' : '')) + '</li>';
        });
        if (A.lista && A.lista.length < A.personas) h += '<li class="m">Y ' + (A.personas - A.lista.length) + ' más.</li>';
        h += '</ul></details>';
      }
      if (A.se_quedan_base_total) {
        h += '<p style="margin:6px 0 0" id="imp-atrasado-base">' + (A.se_quedan_base_total === 1 ? '1 persona que agregó otra carga no viene en este Excel: se queda' : A.se_quedan_base_total + ' personas que agregó otra carga no vienen en este Excel: se quedan') +
          ' en la base, sin la marca «no viene»: ' + A.se_quedan_base.slice(0, 8).map(function (x) { return esc(x.carnet) + ' ' + esc(x.nombre); }).join(', ') + (A.se_quedan_base_total > 8 ? '…' : '') + '.</p>';
      }
      return h + '</div>';
    }
    /** (ATC) La FECHA LÍMITE DEL IMSS que trae el Excel (Requisitos::limiteImss; en el registro del cliente, la columna P): de qué columna sale,
     *  cuántos ya no podrán entrar, quiénes son y «sólo actualizar esa fecha» */
    function htmlLimite(r) {
      var L = r.limite;
      if (!L) return '';
      var pers = function (n) { return '<b>' + n + '</b> ' + (n === 1 ? 'persona' : 'personas'); };
      if (!L.columna) return '<div class="aviso ' + (L.aviso ? 'mal' : 'info') + '" id="imp-limite" style="margin-top:10px"><b>Fecha límite del IMSS.</b> ' +
        (L.aviso ? esc(L.aviso) + ' ' : 'No encontré esa columna en este Excel. ') + 'Si viene en el archivo, elígela arriba en «Fecha límite del IMSS» y toca «Revisar». ' +
        (L.guardadas ? 'Mientras, ' + pers(L.guardadas) + ' de la base ' + (L.guardadas === 1 ? 'conserva la suya' : 'conservan la suya') + '.' : 'Sin ella, a nadie se le niega la entrada por el IMSS.') + '</div>';
      var muchos = L.vencidos >= 10 && L.vencidos * 4 >= L.con_fecha;
      var h = '<div class="aviso ' + (L.vencidos ? 'mal' : 'bien') + '" id="imp-limite" style="margin-top:10px"><b>Fecha límite del IMSS</b> (columna ' + esc(L.columna) + (L.titulo ? ', «' + esc(L.titulo) + '»' : '') +
        '): desde ese día la caseta ya no deja entrar a la persona. ' +
        (L.vencidos ? '<b>' + L.vencidos + (L.vencidos === 1 ? ' persona NO podrá entrar' : ' personas NO podrán entrar') + ' desde hoy</b>: su fecha ya llegó' +
          (L.dejan && L.dejan !== L.vencidos ? ' (<b>' + L.dejan + '</b> de ellas hoy todavía entran)' : '') + '. ' : 'Nadie la tiene vencida hoy. ') +
        (muchos ? '<b id="imp-limite-muchos">⚠ Son muchas: revisa que el archivo tenga las fechas al día antes de cargarlo.</b> ' : '') +
        (L.por_vencer ? 'A ' + pers(L.por_vencer) + ' se le' + (L.por_vencer === 1 ? '' : 's') + ' vence en los próximos 7 días. ' : '') +
        (L.vuelven ? pers(L.vuelven) + (L.vuelven === 1 ? ' vuelve' : ' vuelven') + ' a poder entrar. ' : '') +
        '<span id="imp-limite-cuantas">' + pers(L.con_fecha) + ' con fecha' + (L.fechas.length ? ' (' + L.fechas.slice(0, 4).map(function (x) { return fechaDmy(x.fecha) + ': ' + x.n; }).join(' · ') + (L.fechas.length > 4 ? ' …' : '') + ')' : '') + ' · ' +
        '<b>' + L.sin_fecha + '</b> sin fecha (siguen entrando). </span>' +
        (L.no_fecha ? '<span id="imp-limite-texto"><b>' + L.no_fecha + '</b> ' + (L.no_fecha === 1 ? 'trae' : 'traen') + ' algo que no es una fecha' + (L.no_fecha_ej.length ? ' («' + L.no_fecha_ej.map(esc).join('», «') + '»)' : '') + ': no se les pone límite. </span>' : '') +
        '<br><label class="misma-ok" style="margin-top:8px"><input type="checkbox" id="imp-solo-limite"' + (SOLO_LIMITE ? ' checked' : '') + '> <span><b>Sólo actualizar la fecha límite del IMSS</b>: no agrega personas ni cambia nombres, empresas o puestos' +
        (L.solo && L.sin_base ? ' (' + L.sin_base + (L.sin_base === 1 ? ' persona del archivo no está' : ' personas del archivo no están') + ' en la base: no se agregan)' : '') + '</span></label></div>';
      if (L.lista.length) h += '<details id="imp-limite-det"' + (L.lista.length <= 12 ? ' open' : '') + '><summary>Ver quiénes no podrán entrar (' + L.vencidos + ')</summary><ul class="imp-l" id="imp-limite-l">' +
        L.lista.map(function (x) {
          return '<li><b>' + esc(x.codigo) + '</b> ' + esc(x.nombre) + (x.empresa ? ' · ' + esc(x.empresa) : '') + '<div class="m">Fecha límite: ' + fechaDmy(x.fecha) + (x.antes && x.antes !== x.fecha ? ' (antes: ' + fechaDmy(x.antes) + ')' : '') + ' · renglón ' + renDe(x) + '</div></li>';
        }).join('') + (L.vencidos > L.lista.length ? '<li class="m">Y ' + (L.vencidos - L.lista.length) + ' más.</li>' : '') + '</ul></details>';
      return h;
    }
    function fechaDmy(f) { f = String(f || ''); return f.slice(8, 10) + '/' + f.slice(5, 7) + '/' + f.slice(0, 4); }
    function pintarImp(r) {
      $('imp-res').hidden = false;
      // (CDU, Administración AVBA) «Sustituir toda la base»: sin columnas para elegir ni las listas de siempre, un solo resumen
      var sust = SUSTITUIR && r.sustituir;
      $('imp-cols').hidden = $('imp-cols-t').hidden = !!sust;
      // CDU: el Excel de ingreso puede traer varias hojas (GE y sus contratistas, EMERSON, PARO…): se leen todas las del personal
      var leidas = (r.hojas || []).filter(function (x) { return x.leida; }), noLeidas = (r.hojas || []).filter(function (x) { return !x.leida; });
      $('imp-fila').textContent = leidas.length > 1
        ? 'Se leyeron ' + leidas.length + ' hojas: ' + leidas.map(function (x) { return '«' + x.nombre + '» (' + x.personas + (x.personas === 1 ? ' persona' : ' personas') + ', títulos en el renglón ' + x.renglon_titulos + ')'; }).join(', ') +
          '. Las columnas de abajo son las de la primera hoja; las demás se reconocen solas.' +
          (noLeidas.length ? ' No se leyó ' + noLeidas.map(function (x) { return '«' + x.nombre + '» (' + x.motivo.toLowerCase() + ')'; }).join(', ') + '.' : '')
        : 'Títulos en el renglón ' + r.renglon_titulos + ' del Excel.' +
          (noLeidas.length ? ' No se leyó ' + noLeidas.map(function (x) { return 'la hoja «' + x.nombre + '» (' + x.motivo.toLowerCase() + ')'; }).join(', ') + '.' : '');
      $('imp-cols').innerHTML = Object.keys(NOM_COL).map(function (k) {
        // (ATC) la columna de la fecha límite del IMSS, con la letra de Excel: su título puede venir en dos renglones
        if (k === 'limite') return !r.columnas_limite ? '' :
          '<div class="campo" style="flex:1 1 260px"><label for="imp-col-limite">' + NOM_COL[k] + '</label><select id="imp-col-limite" data-k="limite"><option value="-1">(ninguna: se queda la que ya tenían)</option>' +
          r.columnas_limite.map(function (t, i) { return '<option value="' + i + '"' + (r.mapa.limite === i ? ' selected' : '') + '>' + esc(t) + '</option>'; }).join('') + '</select></div>';
        return '<div class="campo" style="flex:1 1 180px"><label>' + NOM_COL[k] + '</label><select data-k="' + k + '"><option value="-1">(ninguna)</option>' +
          r.titulos.map(function (t, i) { return '<option value="' + i + '"' + (r.mapa[k] === i ? ' selected' : '') + '>' + esc(t || 'Columna ' + (i + 1)) + '</option>'; }).join('') + '</select></div>';
      }).join('');
      if (!r.cuenta) { $('imp-cuenta').innerHTML = ''; $('imp-detalle').innerHTML = ''; return; }
      if (sust) { pintarSustituir(r); return; }
      var c = r.cuenta;
      $('imp-cuenta').innerHTML = '<div><b>' + r.renglones + '</b>personas en el archivo</div><div><b>' + c.nuevos + '</b>nuevas</div><div><b>' + c.cambian + '</b>con cambios</div>' +
        '<div><b>' + c.iguales + '</b>sin cambios</div>' + (r.total_problemas ? '<div><b>' + r.total_problemas + '</b>' + (r.total_problemas === 1 ? 'renglón con problema' : 'renglones con problema') + '</div>' : '') +
        (r.repetidos ? '<div><b>' + r.repetidos + '</b>' + (r.ids_automaticos ? 'renglones repetidos (se carga una vez)' : 'IDs repetidos (queda el último)') + '</div>' : '') +
        (c.requisitos ? '<div><b>' + c.requisitos + '</b>' + (c.requisitos === 1 ? 'cambia en sus requisitos de ingreso' : 'cambian en sus requisitos de ingreso') + '</div>' : '') +
        (c.ligados ? '<div><b>' + c.ligados + '</b>' + (c.ligados === 1 ? 'carnet ligado a su renglón' : 'carnets ligados a su renglón') + '</div>' : '') +
        (REEMPLAZAR && r.reemplazo ? '<div><b id="imp-reemplazo-cifra">' + r.reemplazo.quitan + '</b>' + (r.reemplazo.quitan === 1 ? 'sale de la base' : 'salen de la base') + '</div>'
          : r.no_vienen ? '<div><b>' + r.no_vienen.total + '</b>' + (r.no_vienen.total === 1 ? 'ya no viene en el Excel' : 'ya no vienen en el Excel') + '</div>' : '') +
        (r.asignados ? '<div><b>' + r.asignados + '</b>IDs nuevos que pone el sistema</div>' : '') +
        (r.por_nombre ? '<div><b>' + r.por_nombre + '</b>ya estaban (conservan su ID)</div>' : '') +
        // El Excel ya numera carnets que todavía no son de nadie (sólo traen el número): no se cargan y no son un error
        (r.solo_id ? '<div><b>' + r.solo_id + '</b>' + (r.solo_id === 1 ? 'número sin persona todavía (no se carga)' : 'números sin persona todavía (no se cargan)') + '</div>' : '');
      var h = '';
      // (CDU) el auxiliar: lo que no puede cargar (el servidor tampoco lo acepta). Lo carga Administración AVBA o el administrador de la planta
      if (r.bloqueo_auxiliar) h += '<div class="aviso mal" id="imp-bloqueo" style="margin-top:10px"><b>Este archivo no lo puedes cargar tú.</b> ' + esc(r.bloqueo_auxiliar) +
        ' Avísale a Administración AVBA para que lo revise.</div>';
      // (ATC) IDs con letras, como los carnets de las otras plantas: ¿es la base de otra planta? (a la cuenta con la casilla se lo dice el bloqueo)
      if (r.otra_planta && r.bloqueo_auxiliar !== r.otra_planta) h += '<div class="aviso mal" id="imp-otra-planta" style="margin-top:10px"><b>⚠ ¿Es el archivo de esta planta?</b> ' + esc(r.otra_planta) + '</div>';
      // (regla sharepoint, CDU; la fecha límite del IMSS, ATC) cuándo se guardó el Excel (lo anota el propio Excel) y si es más viejo que el último que se cargó: un
      // archivo viejo que siguió en Descargas regresaría la base (también los requisitos de ingreso, el IMSS y el SUA)
      if (r.excel_mas_viejo) h += '<div class="aviso mal" id="imp-viejo" style="margin-top:10px"><b>Este archivo es más viejo que el último que se cargó.</b> Se guardó en Excel el ' +
        esc(fechaALas(r.excel_guardado)) + ' y el último que se cargó, el ' + esc(fechaALas(r.excel_mas_viejo)) + '. ' + (r.limite
          // (ATC) la fecha límite del IMSS: una copia vieja regresa las fechas de quien ya renovó
          ? 'Si lo cargas, regresan las fechas del IMSS de entonces: quien ya renovó podría quedarse sin entrar. Usa la versión más nueva del archivo.</div>'
          : 'Si lo cargas, la base regresa a como estaba entonces (también los requisitos de ingreso, el IMSS y el SUA). Revisa que hayas descargado la versión más nueva de SharePoint.</div>');
      else if (r.excel_guardado) h += '<p class="cifras" id="imp-guardado">El archivo se guardó en Excel el ' + esc(fechaALas(r.excel_guardado)) + '.</p>';
      // (CDU) el archivo no trae una hoja que traía la última base de ingreso que se cargó: no es la base completa (nadie se marca «no viene»)
      if (r.hojas_faltan && r.hojas_faltan.length) h += '<div class="aviso mal" id="imp-hojas-faltan" style="margin-top:10px"><b>Este archivo no trae ' +
        (r.hojas_faltan.length === 1 ? 'la hoja ' : 'las hojas ') + r.hojas_faltan.map(function (x) { return '«' + esc(x) + '»'; }).join(', ') + '</b>, que traía la última base que se cargó. ' +
        'Su gente no se toca (se queda con lo de la última vez) y no se le pone «No viene en la última base de ingreso». Revisa que hayas descargado el Excel completo.</div>';
      // (CDU, varias hojas) una hoja trae a las mismas personas que otra: se copió encima (15/12/2026: EMERSON llegó con la gente de PARO).
      // Al auxiliar ya se lo dice el bloqueo; a Administración y a la planta, aquí, arriba
      (r.hojas_iguales || []).forEach(function (hi, i) {
        if (r.bloqueo_auxiliar === hi.mensaje) return;
        h += '<div class="aviso mal" id="imp-hojas-iguales' + (i ? '-' + i : '') + '" data-hojas-iguales style="margin-top:10px"><b>⚠ Una hoja parece copiada encima de otra.</b> ' + esc(hi.mensaje) + '</div>';
      });
      h += htmlAtrasado(r);
      // CDU (regla ids.fijos): la hoja ordenada o con renglones movidos (el número del carnet es una fórmula en el Excel del cliente:
      // al ordenar, cambia de persona). Al auxiliar ya se lo dice el bloqueo; a Administración y a la planta, aquí, arriba
      if (r.hoja_reordenada && r.bloqueo_auxiliar !== r.hoja_reordenada.mensaje)
        h += '<div class="aviso mal" id="imp-reordenada" style="margin-top:10px"><b>⚠ Este Excel parece reordenado.</b> ' + esc(r.hoja_reordenada.mensaje) +
          ' Con la hoja así, las casillas «Es la misma persona» de abajo no son de fiar: le pasarían cada carnet a otra persona.</div>';
      // CDU (regla ids.fijos): un ID nunca cambia de persona porque su carnet ya está impreso. Los renglones que traen un ID de la
      // base con el nombre de otra persona no se cargan (las correcciones del nombre sí); si son muchos, se recorrió la numeración
      if (r.ids_otra_persona) {
        var n1 = r.ids_otra_persona === 1;
        h += '<div class="aviso mal" id="imp-otra-persona" style="margin-top:10px"><b>' + r.ids_otra_persona + (n1 ? ' renglón trae un ID que ya es de otra persona' : ' renglones traen un ID que ya es de otra persona') +
          '</b>: no se ' + (n1 ? 'carga' : 'cargan') + ', porque el carnet de ese número ya está impreso y en esta planta un ID nunca cambia de persona (las correcciones del nombre sí se cargan). ' +
          (r.ids_otra_persona >= 3 ? 'Son varios: revisa que no se hayan recorrido los números del Excel (pasa al ordenar la hoja o al insertar o borrar un renglón a la mitad). ' : '') +
          'Están en «Renglones que no se van a cargar»: si es <b>la misma persona</b> y sólo corrigieron su nombre, márcalo ahí y se carga con el nombre corregido.</div>';
      }
      // …los que quien revisa marcó como LA MISMA PERSONA: se cargan con el nombre corregido (el carnet sigue siendo de ella, con su
      // fotografía, sus permisos y su historial); quitar la marca los vuelve a detener
      if (r.misma_persona && r.misma_persona.length) {
        h += '<div class="aviso info" id="imp-misma" style="margin-top:10px"><b>' + (r.misma_persona.length === 1 ? '1 carnet' : r.misma_persona.length + ' carnets') +
          ' con el nombre corregido</b>: ' + (r.misma_persona.length === 1 ? 'marcaste que es la misma persona; se carga' : 'marcaste que son la misma persona; se cargan') +
          ' con el nombre nuevo y el carnet sigue siendo suyo (con su fotografía, sus permisos y su historial). Su carnet impreso dice el nombre de antes: si quieres, reimprímelo.</div>' +
          '<h3>La misma persona, con el nombre corregido</h3><div class="tabla-env"><table class="t" id="imp-misma-t"><thead><tr><th>Renglón</th><th>Carnet</th><th>Nombre en la base</th><th>Nombre corregido</th><th></th></tr></thead><tbody>' +
          r.misma_persona.map(function (x) {
            var k = Object.keys(MISMA).filter(function (c) { return MISMA[c].ahora === x.ahora && MISMA[c].antes === x.antes; })[0];
            return '<tr><td>' + renDe(x) + '</td><td><b>' + esc(x.carnet) + '</b></td><td>' + esc(x.antes) + '</td><td><b>' + esc(x.ahora) + '</b></td><td>' +
              (k !== undefined ? '<label class="misma-ok"><input type="checkbox" checked data-misma="' + esc(JSON.stringify(MISMA[k])) + '"> Es la misma persona</label>' : '') + '</td></tr>';
          }).join('') + '</tbody></table></div>';
      }
      // CDU: quien estaba en la base con un ID que puso el sistema (10001…: no traía carnet, p. ej. decía «NO») y ahora trae su carnet:
      // al cargar se le cambia el ID por el de su carnet (con sus permisos, su fotografía y su veto). Así su QR ya se reconoce
      if (r.cambios_id && r.cambios_id.length) {
        var n2 = r.ids_cambian === 1;
        h += '<div class="aviso info" id="imp-cambios-id" style="margin-top:10px"><b>' + r.ids_cambian + (n2 ? ' persona ya trae su carnet' : ' personas ya traen su carnet') +
          '</b>: ' + (n2 ? 'estaba' : 'estaban') + ' en la base con un ID que puso el sistema (cuando no ' + (n2 ? 'tenía' : 'tenían') + ' carnet) y al cargar ' +
          (n2 ? 'se le cambia' : 'se les cambia') + ' por el de su carnet, con sus permisos, su fotografía y su veto. Así el QR de su carnet ya se reconoce en la caseta. ' +
          'Si alguien ya tenía una etiqueta QR impresa con el ID del sistema, ésa deja de servir: usa la del carnet.</div>' +
          '<h3>Cambian al ID de su carnet</h3><div class="tabla-env"><table class="t" id="imp-cambios-id-t"><thead><tr><th>Renglón</th><th>Nombre</th><th>ID de antes</th><th>Su carnet</th></tr></thead><tbody>' +
          r.cambios_id.map(function (x) { return '<tr><td>' + renDe(x) + '</td><td>' + esc(x.nombre) + '</td><td>' + esc(x.antes) + '</td><td><b>' + esc(x.ahora) + '</b></td></tr>'; }).join('') + '</tbody></table></div>' +
          (r.ids_cambian > r.cambios_id.length ? '<p class="cifras">Y ' + (r.ids_cambian - r.cambios_id.length) + ' más.</p>' : '');
      }
      h += htmlOfrecerSustituir(r) + htmlReemplazo(r) + htmlNoVienen(r);
      h += htmlLimite(r);
      // Requisitos de ingreso que trae el archivo (inducción, certificado médico, antidoping, cursos): la caseta los avisa al leer
      if (r.requisitos) {
        var q = r.requisitos, que = [q.imss || q.sua ? 'IMSS y SUA' : '', q.induccion ? 'inducción' : '', q.medico ? 'certificado médico' : '', q.antidoping ? 'antidoping' : '',
                                    q.tipos_curso ? q.tipos_curso + ' cursos (DC-3)' : '', q.sanciones ? 'sanciones' : ''].filter(Boolean);
        var hoy = [q.induccion ? '<b>' + q.induccion_vigente + '</b> con inducción vigente · <b>' + q.sin_induccion + '</b> sin inducción' + (q.induccion_vencida ? ' · <b>' + q.induccion_vencida + '</b> con inducción vencida o no aprobada' : '') : '',
                   q.medico ? '<b>' + q.medico_vencido + '</b> con certificado médico vencido · <b>' + q.sin_medico + '</b> sin certificado' + (q.medico_denegado ? ' · <b>' + q.medico_denegado + '</b> «no apto» o denegado' : '') + (q.medico_no_aplica ? ' · <b>' + q.medico_no_aplica + '</b> «no aplica»' : '') : '',
                   q.antidoping ? '<b>' + q.antidoping_vencido + '</b> con antidoping vencido · <b>' + q.sin_antidoping + '</b> sin antidoping' + (q.antidoping_denegado ? ' · <b>' + q.antidoping_denegado + '</b> con antidoping denegado o positivo' : '') + (q.antidoping_no_aplica ? ' · <b>' + q.antidoping_no_aplica + '</b> «no aplica» (no se les pide)' : '') : '',
                   q.cursos ? '<b>' + q.cursos + '</b> cursos registrados' : '', q.con_sancion ? '<b>' + q.con_sancion + '</b> con sanción' : ''].filter(Boolean);
        h += '<div class="aviso info" id="imp-req" style="margin-top:10px"><b>Requisitos de ingreso</b> (' + esc(que.join(', ')) + '): la caseta los avisa al leer la credencial en una ENTRADA. ' +
          'Hoy: ' + hoy.join(' · ') + '. ' +
          (q.fechas_mes_dia ? '<b>' + q.fechas_mes_dia + '</b> ' + (q.fechas_mes_dia === 1 ? 'fecha de salud venía' : 'fechas de salud venían') + ' escritas mes/día (p. ej. «12/03/2026» por el 3 de diciembre) y se leyeron así. ' : '') +
          // (CDU) una fecha de salud posterior al día en que se guardó el Excel: la caseta avisa «revisa» (nunca la da por vigente)
          (q.fechas_futuras ? '<span id="imp-futuras"><b>' + q.fechas_futuras + '</b> ' + (q.fechas_futuras === 1 ? 'fecha de salud es posterior' : 'fechas de salud son posteriores') +
            ' a cuando se guardó el Excel (¿el año mal escrito?): la caseta avisa «revisa», no la da por vigente. </span>' : '') +
          // (CDU, versión 2 de las fechas) la fecha posterior a cuando se guardó el Excel que es su vencimiento, y el año mal escrito
          (q.fechas_vencimiento ? '<span id="imp-vence"><b>' + q.fechas_vencimiento + '</b> ' + (q.fechas_vencimiento === 1 ? 'fecha de salud trae' : 'fechas de salud traen') +
            ' el día en que VENCE el examen (es posterior a cuando se guardó el Excel): vale hasta esa fecha. </span>' : '') +
          (q.fechas_anio ? '<span id="imp-anio"><b>' + q.fechas_anio + '</b> ' + (q.fechas_anio === 1 ? 'fecha de salud traía' : 'fechas de salud traían') +
            ' el año mal escrito (con uno o dos años menos es la otra fecha de salud de la persona o la de su inducción, o un año imposible con un número equivocado: 2826 por 2026): se tomó así. </span>' : '') +
          // (CDU) una fecha de salud con un error de dedo («31/1072026»: «/» escrito como «7», o le faltaba un separador): se leyó corregida
          (q.fechas_dedo ? '<span id="imp-dedo"><b>' + q.fechas_dedo + '</b> ' + (q.fechas_dedo === 1 ? 'fecha de salud traía' : 'fechas de salud traían') +
            ' un error de dedo (p. ej. «31/1072026»: «/» escrito como «7», o le faltaba un separador): se leyó corregida y la caseta dice lo que traía el Excel. </span>' : '') +
          // (CDU, regla induccion.maxMeses) una inducción con una vigencia de más de 6 meses en el Excel: vale la fecha + 6 meses − 1 día
          (q.induccion_recortada ? '<span id="imp-ind-max"><b>' + q.induccion_recortada + '</b> ' + (q.induccion_recortada === 1 ? 'inducción trae' : 'inducciones traen') +
            ' una vigencia de más de ' + q.induccion_max + ' meses: se tomó hasta la fecha de la inducción más ' + q.induccion_max + ' meses menos un día (la inducción vale ' +
            q.induccion_max + ' meses; la caseta dice «el Excel dice hasta …»). </span>' : '') +
          // (CDU) el personal de una empresa exenta (AVBA): en la caseta entra en verde aunque le falte algo
          (q.exentos && q.exentas && q.exentas.length ? '<span id="imp-exentos"><b>' + q.exentos + '</b> ' + (q.exentos === 1 ? 'persona' : 'personas') + ' de ' + esc(q.exentas.join(', ')) +
            ' (' + (q.exentos === 1 ? 'entra' : 'entran') + ' en verde aunque les falte algo: en el ingreso no se les revisan). </span>' : '') +
          // (CDU) las condiciones de trabajo u observaciones de la base de ingreso («NO APTO PARA ALTURAS»): la caseta y el supervisor las enseñan
          (q.condiciones ? '<span id="imp-condiciones"><b>' + q.condiciones + '</b> ' + (q.condiciones === 1 ? 'persona trae' : 'personas traen') +
            ' condiciones de trabajo' + ((q.condiciones_ej || []).length ? ' (p. ej. «' + esc(q.condiciones_ej.join('», «')) + '»)' : '') +
            ': la caseta y el supervisor las enseñan al leer su carnet. </span>' : '') +
          textoCambianReq(q, r) + '</div>';
        // CDU, la RUTA CRÍTICA (api/Requisitos.php): sin el IMSS o el SUA (o con la póliza de seguro vencida) no entra
        if (q.con_ruta) {
          var porQue = [q.sin_imss ? '<b>' + q.sin_imss + '</b> sin IMSS' : '', q.sin_sua ? '<b>' + q.sin_sua + '</b> sin SUA' : '',
                        q.sua_vencido ? '<b>' + q.sua_vencido + '</b> con el SUA vencido' : '', q.poliza_vencida ? '<b>' + q.poliza_vencida + '</b> con la póliza de seguro vencida' : ''].filter(Boolean);
          var ademas = [q.pre_alta ? '<b>' + q.pre_alta + '</b> en pre alta (sí entran)' : '', q.con_poliza ? '<b>' + q.con_poliza + '</b> con póliza de seguro en lugar del IMSS y del SUA (como los extranjeros con ACE; entran mientras no venza)' : '',
                        q.ruta_revisar ? '<b>' + q.ruta_revisar + '</b> con un dato del IMSS o del SUA que no se entiende o una póliza sin fecha (entran con aviso)' : '',
                        q.ruta_exentos && q.exentas && q.exentas.length ? '<b>' + q.ruta_exentos + '</b> de ' + esc(q.exentas.join(', ')) + ' sin su IMSS o su SUA (entran en verde: no se les revisa)' : ''].filter(Boolean);
          h += '<div class="aviso ' + (q.ruta_critica ? 'mal' : 'bien') + '" id="imp-ruta" style="margin-top:10px"><b>Ruta crítica: IMSS y SUA.</b> ' +
            (q.ruta_critica ? '<b>' + q.ruta_critica + (q.ruta_critica === 1 ? ' persona NO podrá entrar' : ' personas NO podrán entrar') + '</b>: al leer su credencial en una ENTRADA la caseta se pone en rojo, «ACCESO NEGADO», y no registra su entrada (' + porQue.join(' · ') + '). '
                            : q.ruta_exentos ? 'Nadie se queda fuera por el IMSS o el SUA. ' : 'Todas traen su IMSS y su SUA. ') +
            (ademas.length ? ademas.join(' · ') + '. ' : '') + 'Del IMSS sólo se guarda si lo tiene, nunca su número.</div>';
        }
        // (CDU) «ACCESO DENEGADO: <motivo>» en la base (una celda que empieza así; en «GE Y SUS CONTRATISTAS», la columna CN): no entran
        if (q.denegados) {
          h += '<div class="aviso mal" id="imp-denegados" style="margin-top:10px"><b>⛔ Acceso denegado en la base.</b> <b>' + q.denegados + '</b> ' +
            (q.denegados === 1 ? 'persona trae' : 'personas traen') + ' la leyenda «ACCESO DENEGADO»' +
            ((q.denegados_ej || []).length ? ' (p. ej. «' + esc(q.denegados_ej.join('», «')) + '»)' : '') +
            ': al leer su credencial en una ENTRADA la caseta se pone en rojo, «ACCESO NEGADO», con el motivo, y no registra su entrada (también al personal de AVBA). ' +
            (q.denegados_sin_motivo ? '<span id="imp-denegados-sin"><b>' + q.denegados_sin_motivo + '</b> ' + (q.denegados_sin_motivo === 1 ? 'no trae' : 'no traen') +
              ' el motivo después de los dos puntos: la caseta ' + (q.denegados_sin_motivo === 1 ? 'le' : 'les') + ' niega la entrada igual; corrige el Excel para que diga por qué.</span>' : '') + '</div>';
        }
        // (CDU) Qué cambia de los requisitos de quien ya estaba, persona por persona (antes → ahora) y el color de la caseta
        if (r.req_cambios && r.req_cambios.length) {
          var tr = q.transiciones || {}, trs = Object.keys(tr).map(function (k) { var ab = k.split('>'); return '<b>' + tr[k] + '</b> de ' + colTxt(ab[0] === 'sin' ? '' : ab[0]) + ' a ' + colTxt(ab[1]); });
          h += '<h3 id="imp-req-cambios-t">Qué cambia en sus requisitos de ingreso (' + q.cambian_visibles + (q.cambian_visibles === 1 ? ' persona' : ' personas') + ')</h3>' +
            '<p class="cifras" id="imp-req-cambios-nota">Al cargar, cada persona queda con lo que dice este Excel. ' +
            (trs.length ? 'En la caseta cambian de color: ' + trs.join(' · ') + '. ' : 'Nadie cambia de color en la caseta. ') +
            (q.por_lectura ? '<b>' + q.por_lectura + '</b> ' + (q.por_lectura === 1 ? 'de ellas se guardó' : 'de ellas se guardaron') + ' con la versión anterior de la plataforma: parte de su cambio puede ser ' +
              'por la nueva lectura de las fechas de salud (no porque el Excel haya cambiado); pasa una sola vez. ' : '') +
            (q.sin_cambio_visible ? 'A <b>' + q.sin_cambio_visible + '</b> más sólo se les guarda de nuevo (no cambia nada que se vea).' : '') + '</p>' +
            '<details' + (r.req_cambios.length <= 12 ? ' open' : '') + '><summary>Ver persona por persona</summary><ul class="imp-l" id="imp-req-cambios">' +
            r.req_cambios.map(function (x) {
              return '<li><div class="t">' + esc(x.carnet) + ' · ' + esc(x.nombre) + '</div><div class="m">' + enRenglon(x) + ' · en la caseta: ' +
                (x.antes === x.ahora ? colTxt(x.ahora) : colTxt(x.antes) + ' → ' + colTxt(x.ahora)) + '</div><ul class="que">' +
                x.que.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul></li>';
            }).join('') + '</ul>' + (q.cambian_visibles > r.req_cambios.length ? '<p class="cifras">Y ' + (q.cambian_visibles - r.req_cambios.length) + ' más.</p>' : '') + '</details>';
        }
      }
      // CDU: el carnet que en el Excel dice «CARNET» en lugar de su número (la fórmula del cliente se rompió): el sistema le pone el
      // que le toca por su renglón, como a los demás. Pedido del usuario: el Excel se carga tal cual, sin corregirlo
      if (r.carnet_por_renglon && r.carnet_por_renglon.length) {
        h += '<div class="aviso info" id="imp-por-renglon" style="margin-top:10px">' + r.carnet_por_renglon.map(function (x) {
          return '<b>Renglón ' + renDe(x) + '</b>: el carnet dice «' + esc(x.decia) + '» en lugar de su número. Por su lugar en la lista (cada renglón lleva el número que sigue) es el <b>' +
            esc(x.carnet) + '</b>' + (x.nombre ? ' (' + esc(x.nombre) + ')' : '') +
            (x.no_se_carga ? ', pero este renglón no se carga: ve el motivo en «Renglones que no se van a cargar».' : ' y así se carga.');
        }).join('<br>') + ' No hay que corregir el Excel.</div>';
      }
      // CDU: los IDs que se van a poner (del primero al último) y los nombres que conviene revisar antes de cargar
      if (r.asignados) {
        h += '<div class="aviso info" style="margin-top:10px">Se les va a poner ID a <b>' + r.asignados + (r.asignados === 1 ? ' persona' : ' personas') + '</b>: ' +
          (r.asignados === 1 ? 'el <b>' + esc(r.asignado_desde) + '</b>' : 'del <b>' + esc(r.asignado_desde) + '</b> al <b>' + esc(r.asignado_hasta) + '</b>') +
          ', en el orden del archivo. Al cargar, te ofrece imprimir sus QR.</div>';
        if (r.muestra_asignados && r.muestra_asignados.length)
          h += '<h3>Sus IDs nuevos (primeros)</h3><div class="tabla-env"><table class="t"><thead><tr><th>Renglón</th><th>ID nuevo</th><th>Nombre</th><th>Puesto</th></tr></thead><tbody>' +
            r.muestra_asignados.map(function (x) { return '<tr><td>' + renDe(x) + '</td><td><b>' + esc(x.codigo) + '</b></td><td>' + esc(x.nombre) + '</td><td>' + esc(x.cargo) + '</td></tr>'; }).join('') + '</tbody></table></div>';
      }
      if (r.parecidos && r.parecidos.length) {
        h += '<h3>¿Es la misma persona? Revisa antes de cargar</h3><p class="cifras">Su nombre se parece al de alguien que ya está en la base: si es la misma persona, corrige el nombre en el Excel (así conserva su ID) y vuelve a revisar.</p>' +
          '<div class="tabla-env"><table class="t"><thead><tr><th>Renglón</th><th>En el Excel (ID nuevo)</th><th>Ya en la base</th></tr></thead><tbody>' +
          r.parecidos.map(function (x) { return '<tr><td>' + renDe(x) + '</td><td>' + esc(x.nombre) + ' <b>(' + esc(x.codigo) + ')</b></td><td>' + esc(x.base_nombre) + ' <b>(' + esc(x.base_codigo) + ')</b></td></tr>'; }).join('') + '</tbody></table></div>';
      }
      if (r.homonimos && r.homonimos.length) {
        h += '<h3>Mismo nombre, otro puesto o empresa</h3><p class="cifras">Se cargan como personas distintas, cada una con su ID. Si es la misma persona, deja un solo renglón en el Excel.</p>' +
          '<div class="tabla-env"><table class="t"><thead><tr><th>Renglón</th><th>Nombre</th><th>El otro (ID)</th></tr></thead><tbody>' +
          r.homonimos.map(function (x) { return '<tr><td>' + renDe(x) + '</td><td>' + esc(x.nombre) + '</td><td><b>' + esc(x.otro) + '</b></td></tr>'; }).join('') + '</tbody></table></div>';
      }
      h += htmlDosCarnets(r);
      if (r.muestra && r.muestra.length) {
        h += '<h3>Así se van a guardar (primeros renglones)</h3><div class="tabla-env"><table class="t"><thead><tr><th>Renglón</th><th>ID</th><th>Nombre</th><th>Empresa</th><th>Cargo</th></tr></thead><tbody>' +
          r.muestra.map(function (x) { return '<tr><td>' + renDe(x) + '</td><td><b>' + esc(x.codigo) + '</b></td><td>' + esc(x.nombre) + '</td><td>' + esc(x.empresa) + '</td><td>' + esc(x.cargo) + '</td></tr>'; }).join('') + '</tbody></table></div>';
      }
      if (r.cambios && r.cambios.length) {
        h += '<h3>Con cambios</h3><div class="tabla-env"><table class="t"><thead><tr><th>ID</th><th>Nombre</th><th>Qué cambia</th></tr></thead><tbody>' +
          r.cambios.map(function (x) { return '<tr><td><b>' + esc(x.codigo) + '</b></td><td>' + esc(x.nombre) + '</td><td>' + esc(x.que) + '</td></tr>'; }).join('') + '</tbody></table></div>' +
          (c.cambian > r.cambios.length ? '<p class="cifras">Y ' + (c.cambian - r.cambios.length) + ' más.</p>' : '');
      }
      if (r.problemas && r.problemas.length) {
        h += '<h3>Renglones que no se van a cargar</h3>' + (O.auxiliar ? '<p class="cifras" id="imp-problemas-aux">Si en un renglón es <b>la misma persona</b> y sólo corrigieron su nombre, márcalo ahí antes de cargar. Si otro debe cargarse, avísale a Administración AVBA: lo corrige en «Personal y permisos».</p>' : '') +
          '<div class="tabla-env"><table class="t" id="imp-problemas"><thead><tr><th>Renglón</th><th>Motivo</th><th>Dato</th></tr></thead><tbody>' +
          r.problemas.map(function (x) {
            // (CDU) el carnet «ya es de otra persona»: si es la misma y sólo corrigieron el nombre, quien revisa lo aprueba aquí
            var ok = x.misma ? '<label class="misma-ok"><input type="checkbox" data-misma="' + esc(JSON.stringify(x.misma)) + '"> <span><b>Es la misma persona</b> (sólo corrigieron su nombre): cargar ' +
              esc(x.misma.carnet) + ' con el nombre «' + esc(x.misma.ahora) + '»</span></label>' : '';
            // (CDU) …tampoco se actualizan sus requisitos: qué color se queda en la caseta y cuál trae el Excel
            var nr = x.req ? '<div class="nota-req">Tampoco se actualizan sus requisitos de ingreso' + (x.req.de ? ' (los del ID ' + esc(x.req.de) + ')' : '') + ': en la caseta ' +
              (x.req.hoy ? 'sigue en ' + colTxt(x.req.hoy) + (x.req.hoy_por ? ' (' + esc(x.req.hoy_por) + ')' : '') : 'no tiene requisitos') +
              (x.req.cambia ? ' y el Excel lo trae en ' + colTxt(x.req.excel) + (x.req.excel_por ? ' (' + esc(x.req.excel_por) + ')' : '') + '.' : '; el Excel trae lo mismo.') + '</div>' : '';
            return '<tr><td>' + renDe(x) + '</td><td>' + esc(x.motivo) + ok + nr + '</td><td>' + esc(x.texto) + '</td></tr>';
          }).join('') + '</tbody></table></div>';
      }
      $('imp-detalle').innerHTML = h;
    }


    /* ── Actualizar la base desde el SharePoint del cliente (regla sharepoint: CDU; api/SharePoint.php) ──
       Pedido del usuario: «¿Hay alguna manera de tener un botón? Y que yo pueda ingresar los códigos manualmente»; «Me gustaría que
       fuera desde el teléfono» (iPhone); «Tal vez que yo pueda colocar la URL… ya que la URL cambia sin que me avisen». La plataforma
       no entra a SharePoint: guarda el enlace, lo abre en el navegador (Microsoft pide el correo y el código en su propia página) y
       «Cargar el archivo descargado» abre «Cargar Excel» con la revisión de siempre. */
    var sp = null;
    function cargarSp() {
      return O.get('SP_ENLACE').then(function (r) {
        if (!r || r.status !== 'success' || !r.disponible) return;
        sp = r; $('c-sp').hidden = false; $('sp-enlace').value = r.enlace || ''; pintarSp();
      }).catch(function () {});
    }
    function pintarSp() {
      var u = sp.enlace || '', escrito = $('sp-enlace').value.trim();
      $('sp-abrir').hidden = !u;
      if (u) $('sp-abrir').href = u; else $('sp-abrir').removeAttribute('href');
      $('sp-guardar').hidden = escrito === u;
      $('sp-guardar').textContent = escrito === '' && u ? 'Quitar el enlace' : 'Guardar el enlace';
      $('sp-info').innerHTML = (u ? 'Enlace guardado el ' + esc(fechaALas(sp.fecha)) + (sp.por ? ' por ' + esc(sp.por) : '') + '. Si te mandan otro, pégalo arriba y guárdalo.'
                                  : 'Pega el enlace del archivo que te compartió el cliente y toca «Guardar el enlace».') +
        (sp.ultimo_guardado ? ' La última base que se cargó se guardó en Excel el ' + esc(fechaALas(sp.ultimo_guardado)) + '.' : '');
    }
    $('sp-enlace').addEventListener('input', function () { if (sp) pintarSp(); });
    $('sp-guardar').onclick = function () {
      var u = $('sp-enlace').value.trim();
      $('sp-guardar').disabled = true;
      O.post('SP_ENLACE_GUARDAR', { enlace: u }).then(function (r) {
        $('sp-guardar').disabled = false;
        O.toast((r && r.message) || 'No se pudo guardar.', !r || r.status !== 'success');
        if (r && r.status === 'success') { sp = r; $('sp-enlace').value = r.enlace || ''; pintarSp(); }
      }).catch(function (e) { $('sp-guardar').disabled = false; O.toast(e.message, true); });
    };
    // «Cargar el archivo descargado»: la ventana de «Cargar Excel» y, en el mismo toque, el selector de archivos (en el iPhone, Archivos)
    $('sp-cargar').onclick = function () { abrirImp(null, 'sharepoint'); $('imp-archivo').click(); };


    return { abrirImp: abrirImp, cargarSp: cargarSp, renDe: renDe };
  }
  window.CA_CARGA_BASE = { iniciar: iniciar };
})();
