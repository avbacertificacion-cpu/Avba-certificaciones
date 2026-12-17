/* ══════════════════════════════════════════════════════════════
   AVBA · Demo de revisión documental — LA APLICACIÓN

   Abre la sala (?sala=ABCD o la última de este equipo), elige la vista por
   la dirección (#/admin, #/revisor, #/proveedor/E1, #/planta, #/caseta,
   #/g/… el pase digital, #/ocr) y la vuelve a pintar cuando llega algo de
   cualquier equipo: conserva lo escrito y lo abierto, y resalta lo que
   cambió. Lo que llega de otro equipo se anuncia con un aviso flotante.
   ══════════════════════════════════════════════════════════════ */
(function (G) {
  'use strict';
  const RD = G.RD;
  const { V, D, S, A } = RD;
  const esc = A.esc, $ = A.$, $$ = A.$$;
  RD.estado = {};

  function ruta() {
    const h = (location.hash || '#/').replace(/^#\/?/, '');
    const partes = h.split('/').filter(Boolean).map(x => { try { return decodeURIComponent(x); } catch (e) { return x; } });
    return { vista: partes[0] || 'inicio', partes: partes.slice(1) };
  }
  const corta = r => D.razonCorta(r);
  function perfiles(E) {
    const l = [
      S.practica() ? { r: '#', vg: 1, ic: 'play', t: 'Visita guiada', d: RD.TOUR && RD.TOUR.activo ? 'En curso: ver el paso de ahora' : 'Retomarla donde te quedaste' }
        : { r: RD.urlVisita(E), ic: 'play', t: 'Visita guiada', d: 'El camino del proveedor, paso a paso (una práctica)' },
      { sep: 'El cliente' }, { r: '#/planta', ic: 'grafica', t: 'Tablero de la planta', d: 'Accesos, contratistas, servicio médico e incidencias' },
      { sep: 'Revisión documental' },
      { r: '#/admin', ic: 'escudo', t: 'Administración AVBA', d: 'Proveedores, matriz documental, indicadores' },
      { r: '#/revisor', ic: 'revisar', t: 'Revisor documental', d: 'La cola de revisión' }
    ];
    for (const e of Object.values(E.empresas)) l.push({ r: '#/proveedor/' + e.id, ic: e.padre ? 'capas' : 'edificio', t: corta(e.razon), d: (e.padre ? 'Subcontratista · ' : 'Portal del proveedor · ') + D.TXT_EMPRESA[D.estadoEmpresa(E, e).codigo] });
    l.push({ sep: 'Operación en planta' }, { r: '#/caseta', ic: 'barrera', t: 'Caseta', d: 'Escanear el QR · incidencias del ingreso' },
      { r: '#/medico', ic: 'pulso', t: 'Servicio médico', d: 'Tensión arterial al llegar (NOM-030)' }, { r: '#/supervisor', ic: 'casco', t: 'Supervisor de seguridad', d: 'Incidencias en área operativa' },
      { sep: 'Más' }, { r: '#/ocr', ic: 'escaner', t: 'Prueba de OCR', d: 'Lee un documento en este equipo' }, { r: '#/', ic: 'inicio', t: 'Todos los perfiles', d: 'La pantalla de inicio de la sala' }, { r: 'index.html', ic: 'info', t: 'Portada de la demostración', d: 'Sala, QR para otros equipos y beneficios' });
    return l;
  }
  function nombrePerfil(r, E) {
    const v = r.vista;
    if (v === 'admin') return ['escudo', 'Administración AVBA'];
    if (v === 'revisor') return ['revisar', 'Revisor documental'];
    if (v === 'proveedor') { const e = E.empresas[r.partes[0]]; return [e && e.padre ? 'capas' : 'edificio', e ? corta(e.razon) : 'Proveedor']; }
    if (v === 'planta') return ['grafica', 'Tablero de la planta'];
    if (v === 'caseta') return ['barrera', 'Caseta'];
    if (v === 'medico') return ['pulso', 'Servicio médico'];
    if (v === 'supervisor') return ['casco', 'Supervisor de seguridad'];
    if (v === 'ocr') return ['escaner', 'Prueba de OCR'];
    if (v === 'g') return ['qr', 'Pase digital'];
    return ['usuario', 'Elegir perfil'];
  }

  /* ── Barra de arriba ── */
  function pintarBarra(r) {
    const E = S.E, np = nombrePerfil(r, E);
    $('#planta-nombre').textContent = E.planta.nombre;
    $('#perfil-ic').innerHTML = RD.I(np[0], 18);
    $('#perfil-txt').textContent = np[1];
    indicador();
  }
  function indicador() {
    const el = $('#sala'); if (!el) return;
    const c = S.conexion;
    if (S.practica()) { el.className = 'sala-ind practica'; el.title = 'Práctica de la visita guiada: sólo en este equipo'; $('#sala-txt').textContent = 'Práctica'; return; }
    el.className = 'sala-ind ' + (c === 'en_vivo' ? 'vivo' : c === 'local' ? 'local' : 'mal');
    $('#sala-txt').innerHTML = '<b>Sala ' + esc(S.codigo || '····') + '</b><span class="sala-est"> · ' + esc({ en_vivo: 'en vivo', local: 'sólo este equipo', sin_red: 'sin conexión', no_existe: 'ya no existe', conectando: 'conectando…' }[c] || c) + '</span>';
  }
  function abrirMenu() {
    let m = $('.menu-perfiles');
    if (m) { m.remove(); return; }
    const r = ruta();
    m = document.createElement('nav');
    m.className = 'menu-perfiles';
    m.innerHTML = perfiles(S.E).map(p => p.sep ? '<div class="sep">' + esc(p.sep) + '</div>' : '<a href="' + esc(p.r) + '"' + (p.vg ? ' data-vg-retomar' : '') + ' class="' + ((location.hash || '#/').startsWith(p.r) && p.r.length > 2 ? 'act' : '') + (p.vg || /tour=/.test(p.r) ? ' vg-menu' : '') + '"><span class="ic-c">' + RD.I(p.ic, 19) + '</span><span><b>' + esc(p.t) + '</b><small>' + esc(p.d) + '</small></span></a>').join('');
    document.body.appendChild(m);
    m.addEventListener('click', ev => { if (ev.target.closest('a')) m.remove(); });
    setTimeout(() => document.addEventListener('click', function fuera(ev) { if (!ev.target.closest('.menu-perfiles') && !ev.target.closest('#perfil-btn')) { m.remove(); document.removeEventListener('click', fuera); } }), 0);
    void r;
  }
  function abrirSala() {
    if (S.practica()) {
      const m = A.modal({ titulo: 'Práctica de la visita guiada', sub: 'Sólo existe en este equipo', ancho: 520 });
      m.poner('<p>Lo que hagas aquí no cambia ninguna demostración: es tu copia para practicar. Al empezar otra visita, ésta se borra.</p>');
      const sala = S.ls.get('sala');
      const p = m.pie('<a class="btn fant" href="' + (sala ? 'app.html?sala=' + esc(sala) + '#/' : 'index.html') + '">Volver a la demostración</a><button class="btn prim" data-vg-retomar>Seguir con la visita</button>');
      $('[data-vg-retomar]', p).addEventListener('click', () => m.cerrar());
      return;
    }
    const url = location.href.split('#')[0].replace(/([?&])sala=[^&]*/, '$1sala=' + S.codigo) + (location.hash || '');
    const m = A.modal({ titulo: 'Sala ' + S.codigo, sub: 'Abre esta misma pantalla en otro equipo', ancho: 560 });
    m.poner('<div class="qrbox"><div class="qr">' + A.qrSvg(url) + '</div><div style="min-width:0"><p>Escanéalo con la cámara de otro teléfono o tableta: abre <b>esta misma pantalla</b> en la misma demostración.</p><p class="hint" style="margin-top:8px;overflow-wrap:anywhere">' + esc(url) + '</p>' +
      '<p class="hint" style="margin-top:8px">' + (S.modo === 'local' ? '⚠ Esta sala funciona sólo en este equipo (no hubo conexión con el servidor al crearla).' : 'Lo que pasa en un equipo se ve en los demás en 1 a 2 segundos.') + '</p></div></div>');
    const p = m.pie('<a class="btn fant" href="index.html">Portada y guion</a><button class="btn prim" data-copiar>Copiar el enlace</button>');
    $('[data-copiar]', p).onclick = async () => { try { await navigator.clipboard.writeText(url); A.toast('Enlace copiado', 'ok'); } catch (e) { A.toast(url, 'info'); } };
  }

  /* ── Pintar la vista ── */
  RD.pintar = function (nav) {
    if (!S.E) return;
    const r = ruta(), v = RD.VISTAS[r.vista] || RD.VISTAS.inicio;
    S.yo = v.yo ? v.yo(S.E, r.partes) : { quien: 'Invitado', rol: '' };
    document.body.classList.toggle('sin-barra', !!v.sinBarra);
    pintarBarra(r);
    const main = $('#main');
    const guardados = {};
    $$('[data-keep]', main).forEach(x => { guardados[x.dataset.keep] = x.tagName === 'DETAILS' ? { open: x.open } : (x.type === 'checkbox' || x.type === 'radio') ? { checked: x.checked } : { value: x.value }; });
    const act = document.activeElement;
    const foco = act && main.contains(act) && act.dataset && act.dataset.keep ? { k: act.dataset.keep, s: act.selectionStart, e: act.selectionEnd } : null;
    const antes = {};
    $$('[data-k]', main).forEach(x => { antes[x.dataset.k] = x.dataset.e; });
    const habia = Object.keys(antes).length;
    let html;
    RD.G.limpiar();
    try { html = v.render(S.E, r.partes); } catch (e) { console.error(e); html = '<div class="wrap"><div class="card"><div class="error-form">No se pudo mostrar esta pantalla: ' + esc(e.message) + '</div><a href="#/">Volver al inicio</a></div></div>'; }
    main.innerHTML = html;
    $$('[data-keep]', main).forEach(x => {
      const g = guardados[x.dataset.keep]; if (!g) return;
      if ('open' in g) x.open = g.open; else if ('checked' in g) x.checked = g.checked; else x.value = g.value;
    });
    try { RD.G.dibujar(main); } catch (e) { console.error(e); }
    try { if (v.montar) v.montar(main, S.E, r.partes); } catch (e) { console.error(e); }
    if (foco) { const el = main.querySelector('[data-keep="' + foco.k + '"]'); if (el) { el.focus(); try { el.setSelectionRange(foco.s, foco.e); } catch (e) { /* no aplica */ } } }
    if (!nav && habia) $$('[data-k]', main).forEach(x => { const a = antes[x.dataset.k]; if (a === undefined || a !== x.dataset.e) x.classList.add('flash'); });
    A.cargarImgs(main);
    if (nav) G.scrollTo(0, 0);
    for (const m of A.abiertas()) if (m.alCambiar) { try { m.alCambiar(); } catch (e) { console.error(e); } }
  };

  /* ── Lo que llega de otros equipos ── */
  function textoOp(E, op) {
    const per = id => E.personas[id] ? D.nombre(E.personas[id]) : '';
    const deDoc = d => d ? (D.TIPOS[d.tipo] || {}).nombre + ' · ' + (d.ambito === 'persona' ? per(d.owner) : corta((E.empresas[d.owner] || {}).razon || '')) : '';
    switch (op.k) {
      case 'doc_sub': { const d = E.docs[op.d.id] || op.d; return d.auto.veredicto === 'rechazado' ? ['✖ No pasó la validación automática', deDoc(d), 'mal'] : ['📄 Documento nuevo en revisión', deDoc(d), 'info']; }
      case 'doc_rev': { const d = E.docs[op.id]; return [({ aprobado: '✔ Aprobado', observado: '⚠ Pidieron corregir', rechazado: '✖ Rechazado' })[op.decision] + ' por ' + (op.quien || '').split(' · ')[0], deDoc(d), op.decision === 'aprobado' ? 'ok' : 'aviso']; }
      case 'acceso': return [({ E: '🟢 Entrada', S: '🔵 Salida', N: '🔴 Acceso negado' })[op.tipo] + ' en caseta', per(op.pid) + (op.tipo === 'N' && op.motivos && op.motivos[0] ? ' · ' + op.motivos[0] : ''), op.tipo === 'N' ? 'mal' : 'ok'];
      case 'emp_alta': return ['🏢 Proveedor nuevo', op.e.razon, 'info'];
      case 'per_alta': return ['👤 Persona registrada', D.nombre(op.p) + ' · ' + corta((E.empresas[op.p.empresaId] || {}).razon || ''), 'info'];
      case 'matriz': return ['⚙ Cambió la matriz documental', op.resumen || '', 'info'];
      case 'induccion': return ['🦺 Aprobó la inducción en línea', per(op.pid), 'ok'];
      case 'veto': return [op.quitar ? 'Se quitó la suspensión' : '⛔ Acceso suspendido', per(op.pid), op.quitar ? 'info' : 'mal'];
      case 'aviso_manual': return ['✉ ' + op.titulo, corta((E.empresas[op.para] || {}).razon || ''), 'info'];
      case 'qr_nuevo': return ['♻ QR reemplazado', per(op.pid), 'info'];
      case 'med_toma': { const m = (E.medico || []).find(x => x.u === op.u); return m ? [(m.apto ? '🩺 Toma de tensión: APTO' : '🩺 Toma de tensión: NO APTO'), per(op.pid) + ' · ' + m.sis + '/' + m.dia + ' mmHg', m.apto ? 'ok' : 'mal'] : null; }
      case 'incidencia': return ['⚠ Incidencia ' + (D.ambitoInc(op.tipo) === 'operativa' ? 'en área operativa' : 'en el ingreso'), D.nombreInc(op.tipo) + ' · ' + per(op.pid), 'aviso'];
      case 'inc_cerrar': { const x = (E.incidencias || []).find(i => i.u === op.id); return x ? ['✔ Incidencia cerrada', D.nombreInc(x.tipo) + ' · ' + per(x.pid), 'ok'] : null; }
      default: return null;
    }
  }
  function leInteresa(E, op, r) {
    if (r.vista === 'admin' || r.vista === 'planta') return op.k !== 'leido' && op.k !== 'portal';
    if (r.vista === 'revisor') return ['doc_sub', 'doc_rev', 'matriz'].includes(op.k);
    if (r.vista === 'caseta') return ['acceso', 'matriz', 'veto', 'qr_nuevo', 'incidencia'].includes(op.k);
    if (r.vista === 'medico') return op.k === 'med_toma';
    if (r.vista === 'supervisor') return op.k === 'incidencia' || op.k === 'inc_cerrar';
    if (r.vista === 'inicio') return ['acceso', 'med_toma', 'incidencia', 'doc_sub', 'doc_rev', 'emp_alta', 'per_alta'].includes(op.k);
    const empDe = () => {
      if (op.k === 'doc_sub') return op.d.ambito === 'persona' ? (E.personas[op.d.owner] || {}).empresaId : op.d.owner;
      if (op.k === 'doc_rev') { const d = E.docs[op.id]; return d ? (d.ambito === 'persona' ? (E.personas[d.owner] || {}).empresaId : d.owner) : null; }
      if (['acceso', 'induccion', 'veto', 'qr_nuevo', 'incidencia'].includes(op.k)) return (E.personas[op.pid] || {}).empresaId;
      if (op.k === 'per_alta') return op.p.empresaId;
      if (op.k === 'aviso_manual') return op.para;
      return null;
    };
    if (r.vista === 'proveedor') return op.k === 'matriz' || empDe() === r.partes[0];
    if (r.vista === 'g') return ['doc_rev', 'acceso', 'induccion', 'matriz', 'veto'].includes(op.k) && (op.pid === r.partes[1] || (op.k === 'doc_rev' && E.docs[op.id] && E.docs[op.id].owner === r.partes[1]) || op.k === 'matriz');
    return false;
  }

  /* ── Acciones comunes (delegadas) ── */
  document.addEventListener('click', ev => {
    const t = ev.target;
    let x;
    if ((x = t.closest('[data-subir]'))) { const [ambito, owner, tipo] = x.dataset.subir.split('|'); A.subirDoc({ ambito, owner, tipo }); return; }
    if ((x = t.closest('[data-ver-doc]')) && !x.closest('.dlg')) { A.verDoc(x.dataset.verDoc); return; }
    if ((x = t.closest('[data-qr-png]'))) { A.descargarQr(S.E.personas[x.dataset.qrPng]); return; }
    if ((x = t.closest('[data-induccion]'))) { A.induccion(x.dataset.induccion); return; }
    if ((x = t.closest('[data-aviso]'))) { ev.preventDefault(); const av = S.E.avisos.find(a => a.u === x.dataset.aviso); if (av) A.vistaCorreo(av); return; }
    if ((x = t.closest('[data-ir]')) && !t.closest('a,button,input,label,select,textarea')) { location.hash = x.dataset.ir; }
  });

  /* ── Arranque ── */
  async function arrancar() {
    const params = new URLSearchParams(location.search);
    // ?tour=nueva: una práctica nueva para la visita guiada (js/rd-tour.js), sólo en este equipo.
    if (params.get('tour') === 'nueva') { location.replace(location.pathname + '?sala=' + S.nuevaPractica(params.get('planta')) + '&tour=1#/proveedor/E4'); return; }
    const g = (location.hash || '').match(/^#\/g\/([A-Z0-9]{4,10})\//i);
    const sala = ((g && g[1]) || params.get('sala') || S.ls.get('sala') || '').toUpperCase();
    if (!sala) { location.replace('index.html'); return; }
    $('#perfil-btn').onclick = abrirMenu;
    $('#sala').onclick = abrirSala;
    try { await S.iniciar(sala); }
    catch (e) {
      $('#main').innerHTML = '<div class="wrap"><div class="card"><h2>No se pudo abrir la demostración ' + esc(sala) + '</h2><p class="sub">' + esc(e.message) + '</p><p style="margin-top:12px"><a class="btn prim" href="index.html">Ir a la portada</a></p></div></div>';
      $('#sala-txt').textContent = 'Sala ' + sala + ' · no disponible';
      return;
    }
    if (params.get('sala') !== S.codigo) history.replaceState(null, '', location.pathname + '?sala=' + S.codigo + location.hash);
    S.error = msg => A.toast(msg, 'mal');
    S.alCambiar((E, nuevas, soloConexion) => {
      if (soloConexion) { indicador(); return; }
      const r = ruta();
      for (const op of nuevas || []) {
        if (op.dev === S.dispositivo || !leInteresa(E, op, r)) continue;
        const t = textoOp(E, op);
        if (t) A.toast(t[0], t[2], t[1]);
      }
      RD.pintar();
    });
    G.addEventListener('hashchange', () => { const m = $('.menu-perfiles'); if (m) m.remove(); RD.pintar(true); });
    // Las gráficas se vuelven a dibujar con su ancho nuevo (girar el teléfono, cambiar la ventana).
    let tAncho = null;
    G.addEventListener('resize', () => { clearTimeout(tAncho); tAncho = setTimeout(() => RD.G.alCambiarAncho(), 150); });
    RD.pintar(true);
    setInterval(() => { if (!document.hidden && !A.abiertas().length && !(document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName))) RD.pintar(); }, 60000);
    if (RD.TOUR && RD.TOUR.arrancar) RD.TOUR.arrancar();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', arrancar); else arrancar();
})(window);
