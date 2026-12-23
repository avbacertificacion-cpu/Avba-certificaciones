/* ══════════════════════════════════════════════════════════════
   AVBA · Demo de revisión documental — LA VISITA GUIADA

   Pedido del usuario: «una visita guiada interactiva… desde que un proveedor
   se da de alta… hasta el final de su trayectoria. Una manera de explicarle
   al cliente qué es lo que tiene que hacer, cuáles son las alertas que salen,
   cómo lo puede solucionar y cómo darle agilidad a su proceso… muy visual…
   los colores de AVBA… súper elegante… algo similar al iOS… y no sea fácil
   perdernos en el sitio». Y después: «que la visita guiada convenza al
   cliente de que seamos su proveedor».

   · Corre en una sala de PRÁCTICA (js/rd-sala.js, «VG…»): sólo en este equipo,
     no cambia ninguna demostración. Se abre con app.html?tour=nueva (en la
     misma carga: js/rd-app.js crea la práctica y cambia la dirección).
   · Dos GUIONES con el mismo motor (GUIONES, abajo):
       planta       «Un turno en su planta», en «usted» (el principal cuando
                    tenga sus pasos: GUIONES.planta.listo).
       contratista  «El camino del proveedor», en «tú» (sus ids de paso los
                    recorre tests/referencia/pantalla/demo_tour_pantalla_test.js).
     app.html?tour=nueva&guion=planta|contratista&cap=<clave del capítulo>.
   · Usa las pantallas de verdad: resalta lo que hay que tocar (lo demás se
     atenúa, no se puede tocar ni enfocar con el teclado), una tarjeta como las
     del iPhone explica cada paso y «Hazlo por mí» lo hace solo. Lo que haría
     AVBA en otro equipo lo simula la visita y cada aviso sale como una
     notificación del teléfono (nunca encima de lo resaltado ni del resultado).
   · En una laptop (≥ 1100 px) y en un teléfono horizontal la tarjeta va como
     panel a la derecha y la pantalla viva queda a su lado.
   · Se recuerda en qué paso iba (sessionStorage «rdemo_vg»), se puede minimizar,
     retomar, saltar de capítulo (el índice prepara la práctica) y verla en
     automático.

   Campos de cada paso (PASOS): id, c (capítulo: su índice o su clave), modo
   (tarjeta | guia | portada), ruta, foco (qué se resalta), titulo, texto, gana
   («Para su planta: …»), vis (lo visual de la tarjeta), accion + listo + hazlo
   (lo hace la persona o «Hazlo por mí»), boton, alEntrar (lo que pasa solo al
   llegar), alSalir, omitir, enModal + volver, velo (false: sin atenuar),
   revisa («AVBA está revisando…»), retener (el resultado de la caseta se queda
   a la vista), pos (arriba | abajo), msAuto, rapido (la muestra sin OCR),
   ocrReal (el OCR de verdad aunque sea «Hazlo por mí» o automático: su tiempo
   se mide, T.medicion()), navega (el paso deja cambiar de pantalla), notis
   (false: sin notificaciones), final, botones (bienvenida | cierre), cierre
   (las cifras del cierre: visCierre), msAccion (en automático, cuánto se lee
   la tarjeta antes de hacer la acción), futuro (la tarjeta «¿Qué pasaría si…?»
   que cambia sola). Cada guion puede llevar pausa (multiplica el tiempo de
   lectura en automático: la de la planta se presenta con más calma).
   ══════════════════════════════════════════════════════════════ */
(function (G) {
  'use strict';
  const RD = G.RD;
  const { V, M, D, S, A } = RD;
  const esc = A.esc, $ = A.$, $$ = A.$$;
  const EMP = 'E4';                                   // el proveedor nuevo de los datos de arranque: AVBA ya lo dio de alta
  const T = RD.TOUR = { activo: false };
  const LOGO = S.BASE + 'img/avba-logo.png';
  const reducido = (() => { try { return G.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } })();
  const espera = ms => new Promise(r => setTimeout(r, ms));
  const cuadros = n => new Promise(r => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
  const seguro = f => { try { return f(); } catch (e) { return null; } };
  const val = x => (typeof x === 'function' ? seguro(x) : x);
  const fmt = t => esc(t || '').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  const I = (n, t, c) => RD.I(RD.ICONOS && RD.ICONOS[n] ? n : 'info', t, c);
  const tinte = (hex, a) => { let h = String(hex || '#185FA5').replace('#', ''); if (h.length === 3) h = h.replace(/./g, '$&$&'); const n = parseInt(h, 16) || 0; return 'rgba(' + (n >> 16 & 255) + ',' + (n >> 8 & 255) + ',' + (n & 255) + ',' + a + ')'; };
  /* Un icono en su «squircle» (el color del capítulo al 12 %) */
  const icoCaja = (ic, c, t, cls) => '<span class="vg-ico' + (cls ? ' ' + cls : '') + '" style="--c:' + c + ';--c12:' + tinte(c, 0.12) + '">' + I(ic, t || 22) + '</span>';
  /* Los títulos que empiezan con ✅ ⛔ ✔ ✖ ⚠ llevan su icono SVG (sin emojis en la pantalla) */
  const MARCAS = [[/^(?:✅|✔)\uFE0F?\s*/, 'ok', 'ok'], [/^(?:⛔|✖)\uFE0F?\s*/, 'mal', 'prohibido'], [/^⚠\uFE0F?\s*/, 'aviso', 'alerta']];
  function fmtTit(t) {
    const s = String(t || '');
    for (const [re, cl, ic] of MARCAS) if (re.test(s)) return '<span class="vg-tit-ic ' + cl + '">' + I(ic, 20) + '</span>' + fmt(s.replace(re, ''));
    return fmt(s);
  }

  /* ── Lo que se recuerda de la visita (por pestaña) ── */
  const CLAVE = 'rdemo_vg';
  const memoria = {
    leer() { try { return JSON.parse(sessionStorage.getItem(CLAVE) || 'null'); } catch (e) { return null; } },
    poner(v) { try { sessionStorage.setItem(CLAVE, JSON.stringify(v)); } catch (e) { /* nada */ } },
    quitar() { try { sessionStorage.removeItem(CLAVE); } catch (e) { /* nada */ } }
  };
  let est = null;                                     // { sala, guion, i, max, pid, auto, min, fuera, medidas }
  const guardar = () => { if (est) memoria.poner(est); };

  /* ── Ayudas para leer la pantalla y la práctica ── */
  const visible = el => !!el && el.isConnected && !el.closest('[hidden]') && el.getClientRects().length > 0;
  const uno = s => $$(s).find(visible) || null;
  const cardDe = s => { const x = uno(s); return x ? x.closest('.card') : null; };
  const modalArriba = () => { const l = A.abiertas(); return l.length ? l[l.length - 1] : null; };
  const tituloModal = () => { const m = modalArriba(), h = m && m.el.querySelector('.dlg-cab h3'); return h ? h.textContent : ''; };
  const hayModal = re => !!modalArriba() && (!re || re.test(tituloModal()));
  const cerrarModales = () => { for (const m of A.abiertas().slice()) seguro(() => m.cerrar()); };
  const MOD_SAT = /Opinión de cumplimiento del SAT/, MOD_POLIZA = /Póliza de responsabilidad civil/, MOD_PER = /Registrar persona/,
    MOD_INE = /Identificación oficial/, MOD_IND = /Inducción de seguridad en línea/;
  const emp = () => S.E.empresas[EMP];
  function per() {
    const E = S.E;
    let p = est && est.pid ? E.personas[est.pid] : null;
    if (!p || p.baja) {
      p = D.personasDe(E, EMP).slice().sort((a, b) => b.alta - a.alta)[0] || null;
      if (p && est && est.pid !== p.id) { est.pid = p.id; guardar(); }
    }
    return p;
  }
  const pid = () => { const p = per(); return p ? p.id : ''; };
  const nombre = () => { const p = per(); return p ? A.titulo(V.limpia(p.nombres).split(' ')[0] + ' ' + V.limpia(p.paterno)) : 'tu trabajador'; };
  const ult = (owner, tipo) => D.ultimo(S.E, owner, tipo);
  const estadoDe = (owner, tipo) => D.estadoDoc(S.E, ult(owner, tipo)).c;
  const estPer = () => { const p = per(); return p ? D.estadoPersona(S.E, p).codigo : ''; };
  const rutaEmp = t => '#/proveedor/' + EMP + (t ? '/' + t : '');
  const rutaPer = () => { const p = per(); return p ? '#/proveedor/' + EMP + '/p/' + p.id : rutaEmp('personal'); };
  const quienProv = () => { const e = emp(); return e.contacto + ' · ' + D.razonCorta(e.razon); };
  const veredicto = () => uno('.dlg .veredicto');
  const veredictoDe = () => { const v = veredicto(); return v ? (v.classList.contains('valido') ? 'valido' : v.classList.contains('observado') ? 'observado' : 'rechazado') : ''; };
  const focoVeredicto = () => { const v = veredicto(); if (!v) return null; const c = v.parentNode.querySelector('.checks'); return c ? [v, c] : v; };
  const procesando = () => !!uno('.dlg [data-pasos]') || !!veredicto();
  const enRevisionOk = c => c === 'en_revision' || D.OK(c);
  const satAvanzado = () => D.docsDe(S.E, EMP, 'OPINION_SAT').some(d => d.auto.veredicto !== 'rechazado');
  const omitirSat = () => satAvanzado() && !hayModal(MOD_SAT);
  const polizaLista = () => enRevisionOk(estadoDe(EMP, 'POLIZA_RC'));
  const ineLista = () => !!per() && enRevisionOk(estadoDe(pid(), 'INE'));
  const indLista = () => !!per() && D.OK(estadoDe(pid(), 'INDUCCION'));
  const resultadoCls = () => { const r = $('.resultado:not(.consultando)'); return !r ? '' : r.classList.contains('ok') ? 'ok' : r.classList.contains('mal') ? 'mal' : 'otro'; };
  const RESTO = ['CSF', 'OPINION_IMSS', 'REPSE', 'POLIZA_RC'];
  const malo = c => ['falta', 'auto_rechazado', 'rechazado', 'vencido', 'observado'].includes(c);

  /* ── Lo que hace la visita por su cuenta (rápido, sin OCR): subir una muestra, revisar como AVBA, registrar a alguien ── */
  function subirMuestra(ambito, owner, tipo, variante) {
    const E = S.E, p0 = ambito === 'persona' ? E.personas[owner] : null, em = p0 ? E.empresas[p0.empresaId] : E.empresas[owner];
    const ctx = { hoy: V.hoy(), persona: p0, empresa: em, planta: E.planta.nombre, personal: D.personasDe(E, em.id) };
    if (tipo === 'IMSS') ctx.empleador = em;
    const prm = M.params(tipo, ctx, variante || 'ok');
    const d = D.armarDoc(E, { tipo, ambito, owner, archivo: { m: prm }, campos: V.extraer(M.texto(prm)), ocr: { motor: 'muestra' } });
    S.emitir({ k: 'doc_sub', d, quien: quienProv(), rol: 'proveedor' });
    return S.E.docs[d.id] || d;
  }
  function revisar(d, decision, motivo, comentario) {
    const x = d && S.E.docs[d.id];
    if (!x || x.rev || x.auto.veredicto === 'rechazado') return;
    S.emitir({ k: 'doc_rev', id: x.id, decision: decision || 'aprobado', motivo: motivo || '', comentario: comentario || '', checklist: { visitaGuiada: true }, vigencia: x.vigencia, quien: D.USUARIOS.revisor, rol: 'revisor' });
  }
  function asegurarDoc(ambito, owner, tipo) {
    if (D.OK(estadoDe(owner, tipo))) return;
    let d = ult(owner, tipo);
    if (estadoDe(owner, tipo) !== 'en_revision') d = subirMuestra(ambito, owner, tipo, 'ok');
    revisar(d);
  }
  function crearPersona() {
    const p = A.personaEjemplo(), id = D.id('P');
    S.emitir({ k: 'per_alta', p: Object.assign(p, { id, empresaId: EMP, actividades: ['altura'] }), quien: quienProv(), rol: 'proveedor' });
    est.pid = id; guardar();
    return S.E.personas[id];
  }
  /* Al saltar a un capítulo, la práctica queda como si se hubieran hecho los anteriores (sin notificar lo que se prepara). */
  const LOGROS = {
    sat() { asegurarDoc('empresa', EMP, 'OPINION_SAT'); },
    empresa() { LOGROS.sat(); for (const t of RESTO) asegurarDoc('empresa', EMP, t); },
    persona() { LOGROS.empresa(); if (!per()) crearPersona(); },
    expediente() {
      LOGROS.persona();
      asegurarDoc('empresa', EMP, 'SUA');                          // primero el SUA: el alta en el IMSS se revisa contra él
      const p = per();
      for (const r of D.estadoPersona(S.E, p).reqs) if (r.tipo !== 'INDUCCION') asegurarDoc('persona', p.id, r.tipo);
      if (!D.OK(estadoDe(p.id, 'INDUCCION'))) S.emitir({ k: 'induccion', pid: p.id, aciertos: 4, total: 4, docId: D.id('D'), quien: 'Inducción en línea', rol: 'sistema' });
      for (const d of D.cola(S.E)) if (d.owner === EMP || d.owner === p.id) revisar(d);
    }
  };
  /* La revisora de AVBA «en otro equipo»: decide uno por uno, mientras la tarjeta dice que está revisando. */
  async function revisora(lista, g) {
    const pausa = Math.max(260, Math.min(900, 2600 / Math.max(1, lista.length)));
    for (const it of lista) {
      await espera(est.auto ? Math.min(pausa, 650) : pausa);
      if (g !== GEN) return false;
      revisar(it.d, it.decision, it.motivo, it.comentario);
    }
    await espera(300);
    return g === GEN;
  }
  function faltanExp() {
    const p = per(); if (!p) return [];
    const l = [];
    if (malo(estadoDe(EMP, 'SUA'))) l.push(['empresa', EMP, 'SUA']);
    for (const r of D.estadoPersona(S.E, p).reqs) if (r.tipo !== 'INDUCCION' && malo(r.c)) l.push(['persona', p.id, r.tipo]);
    return l;
  }
  const CORTO = { SUA: 'el SUA de tu empresa', CURP: 'su CURP', IMSS: 'su alta del IMSS', MEDICO: 'su certificado médico', INE: 'su INE', LICENCIA: 'su licencia de conducir' };
  const corto = t => CORTO[t] || (/^DC3_/.test(t) ? 'su ' + D.TIPOS[t].nombre.replace('DC-3 ', 'DC-3 de ').toLowerCase().replace('dc-3', 'DC-3') : D.TIPOS[t].nombre);
  const enLista = l => l.length < 2 ? (l[0] || '') : l.slice(0, -1).join(', ') + ' y ' + l[l.length - 1];

  /* «Hazlo por mí»: toca el botón de verdad (se ve dónde) para que se vea lo que pasa. */
  let haciendo = 0;
  function tocar(el) {
    if (!el) return false;
    seguro(() => el.scrollIntoView({ block: 'nearest', behavior: reducido ? 'auto' : 'smooth' }));
    const r = el.getBoundingClientRect(), t = document.createElement('div');
    t.className = 'vg-tap'; t.style.left = (r.left + r.width / 2) + 'px'; t.style.top = (r.top + r.height / 2) + 'px';
    document.body.appendChild(t); setTimeout(() => t.remove(), 650);
    haciendo = Date.now(); toqueObjetivo = Date.now();
    el.click();
    return true;
  }
  const focoMuestra = v => () => (uno('.dlg [data-var]') ? uno('.dlg [data-v="' + v + '"]') : uno('.dlg [data-muestras]'));
  const textoMuestra = v => () => (uno('.dlg [data-var]') ? 'Toca «' + M.VARIANTES[v].t + '».' : 'Toca «Documento de muestra» y luego «' + M.VARIANTES[v].t + '».');
  const hazMuestra = v => async () => {
    if (!uno('.dlg [data-var]')) { tocar(uno('.dlg [data-muestras]')); await espera(450); }
    tocar(uno('.dlg [data-v="' + v + '"]'));
  };
  async function hacerInduccion(g) {
    if (!hayModal(MOD_IND)) { tocar(uno('[data-induccion]')); await espera(450); }
    for (let k = 0; k < 6 && uno('.dlg [data-sig]'); k++) { tocar(uno('.dlg [data-sig]')); await espera(est.auto ? 900 : 420); if (g !== GEN) return; }
    const R = A.RESPUESTAS_INDUCCION || [];
    for (let k = 0; k < R.length; k++) {
      const x = uno('.dlg input[name="q' + k + '"][value="' + R[k] + '"]');
      if (x) { tocar(x); await espera(est.auto ? 420 : 180); }
      if (g !== GEN) return;
    }
    tocar(uno('.dlg [data-calificar]'));
  }
  const leerQrDe = async g => {
    RD.estado.modoCaseta = 'E';
    RD.pintar();
    await espera(450);
    if (g !== GEN || !per()) return;
    $$('.resultado').forEach(r => r.remove());
    await RD.leerQr(A.urlGafete(per()));
  };
  const quitarResultado = () => $$('.resultado').forEach(r => r.remove());

  /* ══════════════════ Guion «contratista»: el camino del proveedor (en «tú») ══════════════════ */
  const CAPS_C = [
    { k: 'invitacion', t: 'La invitación', ic: 'correo', c: '#185FA5' },
    { k: 'portal', t: 'Tu portal', ic: 'edificio', c: '#0C447C' },
    { k: 'validacion', t: 'Validación automática', ic: 'rayo', c: '#6B21A8' },
    { k: 'alertas', t: 'Alertas y correcciones', ic: 'campana', c: '#8a5a00', prep: () => LOGROS.sat() },
    { k: 'personal', t: 'Tu personal', ic: 'usuarios', c: '#1f7a2e', prep: () => LOGROS.empresa() },
    { k: 'caseta', t: 'La caseta te avisa', ic: 'barrera', c: '#b42828', prep: () => LOGROS.persona() },
    { k: 'expediente', t: 'Su expediente', ic: 'documentos', c: '#185FA5', prep: () => LOGROS.persona() },
    { k: 'permitido', t: 'Acceso permitido', ic: 'ok', c: '#1f7a2e', prep: () => LOGROS.expediente() },
    { k: 'aldia', t: 'Mantente al día', ic: 'calendario', c: '#0B2545', prep: () => LOGROS.expediente() }
  ];
  /* Cada paso: ver los campos en el encabezado de este archivo. */
  const PASOS_C = [
    /* ── 1. La invitación ── */
    { id: 'bienvenida', c: 0, modo: 'portada', ruta: rutaEmp(), botones: 'bienvenida', titulo: 'El camino del proveedor',
      texto: 'Unos 6 minutos en el lugar del proveedor: del alta que te da AVBA hasta que tu personal entra a la planta con su QR.', vis: visBienvenida },
    { id: 'correo', c: 0, ruta: rutaEmp(), boton: 'Abrir mi portal', titulo: 'Todo empieza con un correo',
      texto: 'AVBA ya te dio de alta: no llenas ninguna solicitud. Te llega la invitación por correo con el enlace a tu portal.', vis: visCorreo },
    /* ── 2. Tu portal ── */
    { id: 'semaforo', c: 1, ruta: rutaEmp(), foco: '.estatus', titulo: 'Tu semáforo',
      texto: () => (D.estadoEmpresa(S.E, emp()).codigo === 'ok' ? 'Verde: tu empresa está habilitada y tu personal con todo en orden puede entrar. Si algo falta o se vence, aquí mismo lo dice.'
        : 'Rojo: tu empresa todavía no está habilitada y nadie de tu personal puede entrar. Aquí dice qué falta; aprobado todo, se pone en verde solo.') },
    { id: 'numeros', c: 1, ruta: rutaEmp(), foco: '.kpis', titulo: 'Tu avance, de un vistazo',
      texto: 'Documentos aprobados, personas que ya pueden entrar, lo que está en revisión y tus avisos. Se actualiza solo: ya no llamas para saber cómo vas.' },
    { id: 'pestanas', c: 1, ruta: rutaEmp(), foco: '.tabs', titulo: 'Todo en un solo lugar',
      texto: 'Los documentos de tu empresa, tu personal, tus subcontratistas, los QR de acceso y tus avisos. Empecemos por los documentos de tu empresa.' },
    /* ── 3. Validación automática ── */
    { id: 'docs-lista', c: 2, ruta: rutaEmp('empresa'), foco: () => cardDe('[data-k^="req-E4-"]'), titulo: 'Lo que te pide AVBA',
      texto: 'Seis documentos de tu empresa. Cada uno pasa por 4 fases; son las rayitas de colores de cada renglón:', vis: visFases },
    { id: 'sat-subir', c: 2, modo: 'guia', accion: true, ruta: rutaEmp('empresa'), omitir: omitirSat, foco: '[data-subir="empresa|E4|OPINION_SAT"]',
      titulo: 'Sube tu opinión del SAT', texto: 'Primero una con un error común, para que veas cómo te ayuda el sistema. Toca «Subir».',
      listo: () => hayModal(MOD_SAT), hazlo: () => tocar(uno('[data-subir="empresa|E4|OPINION_SAT"]')) },
    { id: 'sat-muestra', c: 2, modo: 'guia', accion: true, enModal: MOD_SAT, volver: 'sat-subir', omitir: omitirSat, foco: '.dlg [data-muestras]',
      titulo: 'Elige el archivo', texto: 'En tu día a día tomas una foto o eliges el PDF. Aquí usamos documentos de muestra: toca «Documento de muestra».',
      listo: () => !!uno('.dlg [data-var]'), hazlo: () => tocar(uno('.dlg [data-muestras]')) },
    { id: 'sat-negativa', c: 2, modo: 'guia', accion: true, enModal: MOD_SAT, volver: 'sat-subir', omitir: omitirSat, foco: focoMuestra('negativo'),
      titulo: 'Elige la «Opinión NEGATIVA»', texto: 'Es el error más común: la opinión sale negativa (hay adeudos) y nadie lo nota hasta días después.',
      listo: procesando, hazlo: hazMuestra('negativo') },
    { id: 'sat-leyendo', c: 2, modo: 'guia', enModal: MOD_SAT, volver: 'sat-subir', velo: false, omitir: () => omitirSat() || !!veredicto(),
      titulo: 'Leyendo tu documento…', texto: 'Se lee en tu propio equipo con OCR: la imagen no se manda a nadie. Busca el RFC, la fecha y el sentido.',
      listo: () => !!veredicto() },
    { id: 'sat-rechazo', c: 2, enModal: MOD_SAT, volver: 'sat-subir', omitir: omitirSat, foco: focoVeredicto,
      titulo: () => (veredictoDe() === 'rechazado' ? '⛔ Alerta: documento no válido' : 'El sistema ya lo revisó'),
      texto: () => (veredictoDe() === 'rechazado' ? 'Al momento, sin esperar: la opinión es NEGATIVA. No llegó a la revisión de AVBA: no perdiste días. La alerta también te llega por correo.'
        : 'Esta vez la lectura no fue clara. En la vida real la vuelves a subir: corrígela en el siguiente paso.') },
    { id: 'sat-otro', c: 2, modo: 'guia', accion: true, enModal: MOD_SAT, volver: 'sat-subir', omitir: omitirSat, foco: '.dlg [data-otra]',
      titulo: 'Corrígelo en el momento', texto: 'Toca «Subir otro» y sube la correcta.',
      listo: () => !!uno('.dlg [data-muestras]'), hazlo: () => tocar(uno('.dlg [data-otra]')) },
    { id: 'sat-correcta', c: 2, modo: 'guia', accion: true, enModal: MOD_SAT, volver: 'sat-subir', omitir: omitirSat, foco: focoMuestra('ok'),
      titulo: 'Ahora, la correcta', texto: textoMuestra('ok'), listo: procesando, hazlo: hazMuestra('ok') },
    { id: 'sat-leyendo2', c: 2, modo: 'guia', enModal: MOD_SAT, volver: 'sat-subir', velo: false, omitir: () => !hayModal(MOD_SAT) || !!veredicto(),
      titulo: 'Leyendo…', texto: 'La segunda vez es más rápida: el lector ya quedó listo en tu equipo.', listo: () => !!veredicto() },
    { id: 'sat-valida', c: 2, enModal: MOD_SAT, omitir: () => !hayModal(MOD_SAT), foco: focoVeredicto, alSalir: cerrarModales,
      titulo: () => ({ valido: '✔ Válida: pasa a revisión', observado: '⚠ Válida, con avisos para AVBA', rechazado: '⚠ Esta vez no pasó' })[veredictoDe()] || 'Revisada',
      texto: () => (veredictoDe() === 'rechazado' ? 'La lectura no fue clara (pasa con fotos movidas). En la vida real la vuelves a subir; aquí la resolvemos por ti.'
        : 'Pasó la validación automática y ya está en la fila de AVBA. Ahí una persona la revisa con su lista de verificación.') },
    { id: 'sat-aprobada', c: 2, revisa: true, ruta: rutaEmp('empresa'), foco: '[data-k="req-E4-OPINION_SAT"]',
      alEntrar: async g => {
        let d = ult(EMP, 'OPINION_SAT');
        if (!d || d.auto.veredicto === 'rechazado') d = subirMuestra('empresa', EMP, 'OPINION_SAT', 'ok');
        if (!D.OK(estadoDe(EMP, 'OPINION_SAT'))) await revisora([{ d }], g);
      },
      titulo: '✔ Aprobada por AVBA',
      texto: 'Laura, revisora de AVBA, la aprobó con su lista de verificación. Aquí fue al momento; en la operación, en el tiempo que se pacte.' },
    /* ── 4. Alertas y correcciones ── */
    { id: 'empresa-resto', c: 3, ruta: rutaEmp('empresa'), foco: () => cardDe('[data-k^="req-E4-"]'), accion: true, boton: 'Subirlos por mí',
      titulo: 'Los demás se suben igual',
      texto: 'Subimos por ti la constancia fiscal, la opinión del IMSS, el REPSE y la póliza. El SUA, después de registrar a tu personal.',
      listo: () => RESTO.every(t => !['falta', 'auto_rechazado'].includes(estadoDe(EMP, t))),
      hazlo: async g => {
        for (const t of RESTO) {
          if (!['falta', 'auto_rechazado', 'rechazado', 'vencido'].includes(estadoDe(EMP, t))) continue;
          subirMuestra('empresa', EMP, t, 'ok');
          await espera(est.auto ? 450 : 320);
          if (g !== GEN) return;
        }
      } },
    { id: 'empresa-revisada', c: 3, revisa: true, ruta: rutaEmp('empresa'), foco: () => uno('[data-k="req-E4-POLIZA_RC"]'),
      alEntrar: async g => {
        const lista = [];
        for (const t of ['CSF', 'OPINION_IMSS', 'REPSE']) { const d = ult(EMP, t); if (d && !d.rev && d.auto.veredicto !== 'rechazado') lista.push({ d }); }
        const pol = ult(EMP, 'POLIZA_RC'), yaPidio = D.docsDe(S.E, EMP, 'POLIZA_RC').some(x => x.rev && x.rev.decision === 'observado');
        if (pol && !pol.rev && pol.auto.veredicto !== 'rechazado') lista.push(yaPidio ? { d: pol } : { d: pol, decision: 'observado', motivo: 'Falta firma o sello', comentario: 'La póliza no trae la firma del representante de la aseguradora. Sube la póliza firmada.' });
        await revisora(lista, g);
      },
      titulo: () => (estadoDe(EMP, 'POLIZA_RC') === 'observado' ? '⚠ Alerta: te piden corregir' : '✔ AVBA revisó tus documentos'),
      texto: () => (estadoDe(EMP, 'POLIZA_RC') === 'observado' ? 'AVBA aprobó tres y te pidió corregir la póliza. La alerta dice exactamente qué falta («falta la firma») y qué hacer. Lo demás sigue avanzando.'
        : 'Laura revisó tus documentos uno por uno. Cada decisión te llega al momento, con lo que hay que hacer si algo no está bien.') },
    { id: 'poliza-corregir', c: 3, modo: 'guia', accion: true, ruta: rutaEmp('empresa'), omitir: () => polizaLista() && !hayModal(MOD_POLIZA), foco: '[data-subir="empresa|E4|POLIZA_RC"]',
      titulo: 'Corrige la póliza', texto: 'Toca «Corregir» y sube la póliza firmada.',
      listo: () => hayModal(MOD_POLIZA), hazlo: () => tocar(uno('[data-subir="empresa|E4|POLIZA_RC"]')) },
    { id: 'poliza-muestra', c: 3, modo: 'guia', accion: true, rapido: true, enModal: MOD_POLIZA, volver: 'poliza-corregir', omitir: () => polizaLista() && !hayModal(MOD_POLIZA), foco: focoMuestra('ok'),
      titulo: 'La póliza firmada', texto: textoMuestra('ok'), listo: procesando, hazlo: hazMuestra('ok') },
    { id: 'poliza-lista', c: 3, modo: 'guia', accion: true, enModal: MOD_POLIZA, omitir: () => !hayModal(MOD_POLIZA), foco: '.dlg [data-listo]',
      titulo: () => (veredicto() ? 'Lista: va de nuevo a revisión' : 'Revisándola…'), texto: () => (veredicto() ? 'Pasó la validación automática. Toca «Listo».' : 'Un momento: la validación automática la está revisando.'),
      listo: () => !hayModal(MOD_POLIZA), hazlo: () => tocar(uno('.dlg [data-listo]')) },
    { id: 'poliza-aprobada', c: 3, revisa: true, ruta: rutaEmp('empresa'), foco: () => cardDe('[data-k^="req-E4-"]'),
      alEntrar: async g => {
        const d = ult(EMP, 'POLIZA_RC');
        if (d && !d.rev && d.auto.veredicto !== 'rechazado') await revisora([{ d }], g);
        else if (!D.OK(estadoDe(EMP, 'POLIZA_RC'))) LOGROS.empresa();
      },
      titulo: 'Tu empresa, casi lista',
      texto: () => { const s = D.estadoEmpresa(S.E, emp()); return 'Ya tienes ' + s.aprobados.length + ' de ' + s.reqs.length + ' documentos aprobados. Sólo falta el pago del SUA, que subirás cuando registres a tu personal. Vamos con tu personal.'; } },
    /* ── 5. Tu personal ── */
    { id: 'per-registrar', c: 4, modo: 'guia', accion: true, ruta: rutaEmp('personal'), omitir: () => !!per() && !hayModal(MOD_PER), foco: '[data-alta-per]',
      titulo: 'Registra a tu personal', texto: 'A cada persona que va a entrar a la planta. Toca «+ Registrar persona».',
      listo: () => hayModal(MOD_PER), hazlo: () => tocar(uno('[data-alta-per]')) },
    { id: 'per-ejemplo', c: 4, modo: 'guia', accion: true, enModal: MOD_PER, volver: 'per-registrar', omitir: () => !!per() && !hayModal(MOD_PER), foco: '.dlg [data-ejemplo]',
      alEntrar: async () => { const a = document.activeElement; if (a && a.blur && /INPUT/.test(a.tagName)) a.blur(); },   // que no salga el teclado del teléfono
      titulo: 'Sus datos', texto: 'En tu día a día escribes su nombre, su CURP y su NSS. Aquí toca «Datos de ejemplo».',
      listo: () => { const c = $('#ap-curp'); return !!c && c.value.trim().length === 18; }, hazlo: () => tocar(uno('.dlg [data-ejemplo]')) },
    { id: 'per-curp', c: 4, enModal: MOD_PER, volver: 'per-registrar', omitir: () => !!per() && !hayModal(MOD_PER), foco: () => { const c = $('#ap-curp'); return c ? c.closest('.fila-campos') : null; },
      titulo: 'Se valida mientras escribes',
      texto: 'La CURP se revisa al escribirla: su dígito verificador y que sus letras correspondan al nombre. Igual el NSS: un error de dedo no pasa.' },
    { id: 'per-riesgo', c: 4, modo: 'guia', accion: true, enModal: MOD_PER, volver: 'per-registrar', omitir: () => !!per() && !hayModal(MOD_PER),
      foco: () => { const x = $('.dlg [data-act][value="altura"]'); return x ? x.closest('label') : null; },
      titulo: '¿Hará trabajos de riesgo?', texto: 'Marca «Trabajos en altura»: el sistema le pedirá su constancia DC-3 de ese curso.',
      listo: () => { const x = $('.dlg [data-act][value="altura"]'); return !!x && x.checked; },
      hazlo: () => { const x = $('.dlg [data-act][value="altura"]'); if (x && !x.checked) tocar(x.closest('label')); } },
    { id: 'per-guardar', c: 4, modo: 'guia', accion: true, enModal: MOD_PER, volver: 'per-registrar', omitir: () => !!per() && !hayModal(MOD_PER), foco: '.dlg [data-guardar]',
      titulo: 'Regístrala', texto: 'Toca «Registrar».',
      listo: () => !!per() && !hayModal(MOD_PER), hazlo: () => tocar(uno('.dlg [data-guardar]')) },
    { id: 'per-estatus', c: 4, ruta: rutaPer, foco: '.estatus',
      titulo: () => (estPer() === 'apto' ? 'Tiene su QR… y ya puede entrar' : 'Ya tiene su QR… pero todavía no entra'),
      texto: () => (estPer() === 'apto' ? nombre() + ' tiene su QR y su expediente completo: la caseta lo deja pasar.'
        : nombre() + ' ya tiene su QR, pero hoy la caseta le negaría el acceso: le faltan sus documentos y el SUA.') },
    { id: 'per-fases', c: 4, ruta: rutaPer, foco: () => cardDe('.fases'), titulo: 'Su camino, en 6 fases',
      texto: 'Registro, carga, validación automática, revisión de AVBA, dictamen y caseta. Siempre sabes en qué fase está cada persona.' },
    { id: 'per-qr', c: 4, ruta: rutaPer, foco: () => cardDe('.qrbox'), titulo: 'Su QR y su pase',
      texto: 'Descárgalo, imprime su pase o mándale el pase digital a su teléfono. Si lo pierde, «Reemplazar QR» y el anterior deja de servir al momento.' },
    /* ── 6. La caseta te avisa ── */
    { id: 'caseta-pregunta', c: 5, ruta: rutaPer, foco: '.estatus', boton: 'Pasar su QR por la caseta', titulo: '¿Y si llega hoy a la planta?',
      texto: () => 'Vamos a la caseta a pasar el QR de ' + nombre() + ', como lo hace el guardia.' },
    { id: 'caseta-rojo', c: 5, modo: 'guia', pos: 'abajo', ruta: '#/caseta', velo: false, retener: true, alEntrar: leerQrDe, alSalir: quitarResultado,
      titulo: () => (resultadoCls() === 'ok' ? '✅ Hoy ya entraría' : '⛔ Acceso negado, con el motivo'),
      texto: () => (resultadoCls() === 'ok' ? 'Su expediente ya está completo: la caseta lo deja pasar.' : 'La caseta dice exactamente qué le falta y te llega la alerta. Su foto no la subes tú: la toma la caseta.') },
    { id: 'alerta-intento', c: 5, ruta: rutaEmp('avisos'), foco: () => uno('.aviso-it'), titulo: 'Tus alertas, en un solo lugar',
      texto: 'Cada intento negado, documento que no pasó y corrección te llega al momento, en tu portal y por correo: lo resuelves antes de que vuelva.' },
    /* ── 7. Su expediente ── */
    { id: 'exp-ine', c: 6, modo: 'guia', accion: true, ruta: rutaPer, omitir: () => ineLista() && !hayModal(MOD_INE), foco: () => uno('[data-subir="persona|' + pid() + '|INE"]'),
      titulo: 'Sube su INE', texto: 'Mira cómo la lee el sistema: también lee el reverso y revisa sus dígitos verificadores. Toca «Subir».',
      listo: () => hayModal(MOD_INE), hazlo: () => tocar(uno('[data-subir="persona|' + pid() + '|INE"]')) },
    { id: 'exp-ine-muestra', c: 6, modo: 'guia', accion: true, enModal: MOD_INE, volver: 'exp-ine', omitir: () => ineLista() && !hayModal(MOD_INE), foco: focoMuestra('ok'),
      titulo: 'Su INE de muestra', texto: textoMuestra('ok'), listo: procesando, hazlo: hazMuestra('ok') },
    { id: 'exp-ine-leyendo', c: 6, modo: 'guia', enModal: MOD_INE, volver: 'exp-ine', velo: false, omitir: () => !hayModal(MOD_INE) || !!veredicto(),
      titulo: 'Leyendo la INE…', texto: 'Compara la CURP y el nombre con los que registraste, revisa la vigencia y los dígitos verificadores del reverso.', listo: () => !!veredicto() },
    { id: 'exp-ine-ok', c: 6, enModal: MOD_INE, omitir: () => !hayModal(MOD_INE), foco: focoVeredicto, alSalir: cerrarModales,
      titulo: () => ({ valido: '✔ INE válida', observado: '⚠ Válida, con avisos', rechazado: '⚠ Esta vez no pasó' })[veredictoDe()] || 'Su INE',
      texto: () => (veredictoDe() === 'rechazado' ? 'La lectura no fue clara (pasa con fotos movidas o con reflejos). En la vida real la vuelves a subir; aquí la resolvemos por ti.'
        : 'Está vigente, sus 4 dígitos verificadores cuadran y coincide con la CURP registrada. Va a la revisión de AVBA.') },
    { id: 'exp-resto', c: 6, ruta: rutaPer, foco: () => cardDe('[data-k^="req-' + pid() + '-"]'), accion: true, boton: 'Subirlos por mí',
      titulo: () => (faltanExp().length ? 'El resto, en un toque' : 'Su expediente ya está completo'),
      texto: () => { const l = faltanExp(); return l.length ? 'Subimos por ti ' + enLista(l.map(x => corto(x[2]))) + '.' : 'Ya subiste todos sus documentos.'; },
      listo: () => !faltanExp().length,
      hazlo: async g => {
        const l = faltanExp().sort((a, b) => (a[2] === 'SUA' ? -1 : b[2] === 'SUA' ? 1 : 0));   // el SUA primero (el IMSS se revisa contra él)
        for (const [ambito, owner, tipo] of l) { subirMuestra(ambito, owner, tipo, 'ok'); await espera(est.auto ? 420 : 280); if (g !== GEN) return; }
      } },
    { id: 'exp-induccion', c: 6, modo: 'guia', accion: true, ruta: rutaPer, omitir: () => indLista() && !hayModal(MOD_IND), foco: () => uno('[data-induccion]'),
      titulo: 'La inducción, en línea', texto: 'Sin ir a la planta: 3 diapositivas y 4 preguntas. Al aprobar, su constancia queda en su expediente. Toca «Tomar la inducción en línea».',
      listo: () => hayModal(MOD_IND), hazlo: () => tocar(uno('[data-induccion]')) },
    { id: 'exp-induccion-hacer', c: 6, modo: 'guia', accion: true, pos: 'arriba', enModal: MOD_IND, volver: 'exp-induccion', omitir: () => indLista() && !hayModal(MOD_IND), foco: () => uno('.dlg'),
      titulo: 'Contesta el examen', texto: 'Lee las diapositivas y contesta: necesitas 3 de 4. (Pista: casco, lentes y calzado de seguridad.)',
      listo: indLista, hazlo: hacerInduccion },
    { id: 'exp-aprobado', c: 6, revisa: true, ruta: rutaPer, foco: '.estatus', vis: () => (estPer() === 'apto' ? visPalomita() : ''),
      alEntrar: async g => {
        const p = per();
        const lista = D.cola(S.E).filter(d => d.owner === EMP || (p && d.owner === p.id)).map(d => ({ d }));
        if (lista.length) await revisora(lista, g);
        if (g !== GEN) return;
        if (estPer() !== 'apto') LOGROS.expediente();
        if (estPer() === 'apto') confeti();
      },
      titulo: () => (estPer() === 'apto' ? '✅ Apto para ingresar' : 'Casi listo'),
      texto: () => (estPer() === 'apto' ? 'AVBA aprobó sus documentos (en esta demostración, al momento) y tu empresa quedó habilitada. Su semáforo se puso en verde y te llegó el aviso.' : 'AVBA está terminando de revisar.') },
    /* ── 8. Acceso permitido ── */
    { id: 'caseta-verde', c: 7, modo: 'guia', pos: 'abajo', ruta: '#/caseta', velo: false, retener: true, alEntrar: leerQrDe, alSalir: quitarResultado,
      titulo: () => (resultadoCls() === 'ok' ? 'El mismo QR, ahora en verde' : 'La caseta, en línea'),
      texto: () => (resultadoCls() === 'ok' ? 'ACCESO PERMITIDO: lo que aprobó AVBA ya cuenta. En su primer ingreso la caseta le toma su fotografía; después, el guardia compara el rostro.' : 'La caseta revisa al momento lo que dice su expediente.') },
    { id: 'planta-ve', c: 7, ruta: '#/planta/accesos', foco: () => uno('[data-dentro-pid="' + pid() + '"]') || uno('[data-dentro]') || uno('.grid2 > .card'), titulo: 'La planta lo ve todo',
      texto: 'Tu cliente ve el cumplimiento de cada contratista, quién puede entrar y quién está dentro, al día. Sin hojas de cálculo ni cadenas de correos.' },
    /* ── 9. Mantente al día ── */
    { id: 'vence', c: 8, ruta: rutaPer, titulo: 'Los documentos vencen: te avisamos', vis: visFuturo, msAuto: 9000,
      texto: 'Las opiniones del SAT e IMSS duran 30 días; el SUA, un mes. Avisamos 15 días antes; si vence, se bloquea solo. Mira qué pasaría:' },
    { id: 'consejos', c: 8, ruta: rutaPer, titulo: 'Cómo ir más rápido', texto: 'Lo que hacen los proveedores que entran primero:', vis: visConsejos, msAuto: 10000 },
    { id: 'fin', c: 8, modo: 'portada', final: true, botones: 'cierre', titulo: '¡Listo! Ya conoces todo el camino', alEntrar: async () => confeti(),
      cierre: cifrasContratista, vis: () => visCierre(cifrasContratista()),
      texto: 'Del alta a la caseta: validación automática al momento, alertas que dicen qué corregir y tu personal en verde.' }
  ];

  /* ══════════════════ Guion «planta»: un turno en su planta (en «usted») ══════════════════
     La visita PRINCIPAL (la abren la portada, la tarjeta con el QR de la sala y el menú): la planta del cliente es la protagonista;
     el contratista, el guardia, el médico y el supervisor son personajes. Cada capítulo: lo que le preocupa a la planta, la
     prueba en una pantalla de verdad y lo que gana («Para su planta: …»). Las acciones las hace «Hazlo por mí» (o el automático);
     nunca una serie de toques de tutorial. Las claves de los capítulos son fijas: la portada enlaza a app.html?tour=nueva&cap=<clave>.
     Los personajes (siempre los mismos, para que quien presenta los ensaye; todos inventados):
       · PROT (P07, Óscar Medina, de Servicios Eléctricos Regiomontanos): su empresa dejó vencer la opinión del SAT. La caseta
         lo niega con ese motivo; su contratista la corrige (primero sube una NEGATIVA, que la validación automática rechaza sola
         con su tiempo medido); AVBA la aprueba y el MISMO QR da verde. Después, el servicio médico le toma la tensión: NO APTO.
       · El que entra (est.pEntra, de los aptos: primero P17, Mario Lozano, el rigger con una incidencia de EPP abierta hoy):
         entra por la caseta en los primeros segundos, el supervisor le levanta «Mal uso del EPP» y la planta suspende su acceso. */
  const PROT = 'P07', EMP_P = 'E2';
  const ORDEN_ENTRA = ['P17', 'P16', 'P19', 'P01', 'P13', 'P02', 'P14', 'P15', 'P18', 'P21', 'P23', 'P24', 'P25', 'P06', 'P20', 'P26'];
  const desde = () => (est && est.desde) || (S.info && S.info.creada) || 0;          // lo que pasó en ESTA visita
  const pP = id => S.E.personas[id] || null;
  const nomCorto = p => (p ? RD.titulo(String(p.nombres || '').trim().split(/\s+/)[0] + ' ' + String(p.paterno || '').trim()) : '');
  const empCorta = p => (p && S.E.empresas[p.empresaId] ? RD.empresaVis(S.E.empresas[p.empresaId].razon) : '');
  const dentroIds = () => new Set(D.dentro(S.E).map(x => x.p.id));
  const accDesde = (pid, tipo) => (S.E.accesos || []).filter(a => a.pid === pid && a.t >= desde() && (!tipo || a.tipo === tipo));
  const pEntra = () => pP(est && est.pEntra) || null;
  const idEntra = () => (est && est.pEntra) || '';
  /* Las notificaciones de la planta que no salen de un aviso de la sala (una entrada no se avisa): por el mismo camino */
  let notiN = 0;
  function notiPlanta(tipo, titulo, texto) {
    if (callando || !T.activo) return;
    const p = actual(); if (p && p.notis === false) return;
    pendientes.push({ u: 'vgn' + (++notiN), para: 'planta', tipo, titulo, texto, t: Date.now() });
    programarNotis(600);
  }
  /* Alguien entra por la caseta (el primer «wow»): uno de los aptos que no está dentro; si todos están dentro (a media mañana),
     uno que salió hace un rato y regresa. «calla»: al saltar de capítulo, sin notificar. */
  function hacerEntrar(calla) {
    const E = S.E, dn = dentroIds();
    const aptos = ORDEN_ENTRA.map(pP).filter(p => p && !p.baja && D.estadoPersona(E, p).codigo === 'apto');
    let p = aptos.find(x => !dn.has(x.id)), salio = false;
    if (!p) { p = aptos[0]; salio = true; }
    if (!p) return null;
    est.pEntra = p.id; guardar();
    if (salio) S.emitir({ k: 'acceso', pid: p.id, tipo: 'S', via: 'qr', t: Date.now() - 38 * 60000, quien: D.USUARIOS.caseta, rol: 'caseta' });
    S.emitir({ k: 'acceso', pid: p.id, tipo: 'E', via: 'qr', quien: D.USUARIOS.caseta, rol: 'caseta' });
    if (!calla) notiPlanta('ok', 'Entrada en caseta', nomCorto(p) + ' · ' + empCorta(p) + ' · documentación completa');
    return p;
  }
  /* El destello de lo que acaba de cambiar (en el mismo equipo RD.pintar a veces lo pinta dos veces y se pierde) */
  async function destello(sel) {
    await cuadros(2);
    for (const x of $$(sel)) { x.classList.remove('flash'); void x.offsetWidth; x.classList.add('flash'); }
  }
  const leerQrPid = pid => async g => {
    RD.estado.modoCaseta = 'E';
    RD.pintar();
    await espera(450);
    if (g !== GEN || !pP(pid)) return;
    quitarResultado();
    await RD.leerQr(A.urlGafete(pP(pid)));
  };
  const satE2 = () => D.docsDe(S.E, EMP_P, 'OPINION_SAT').filter(d => d.subido >= desde());
  const satE2Avanzado = () => satE2().some(d => d.auto.veredicto !== 'rechazado');
  const satE2Ok = () => D.OK(estadoDe(EMP_P, 'OPINION_SAT'));
  const tomasProt = t0 => (S.E.medico || []).filter(m => m.pid === PROT && m.t >= (t0 || desde()));
  const incSup = () => (S.E.incidencias || []).filter(x => x.pid === idEntra() && x.tipo === 'S_EPP' && x.t >= desde()).pop() || null;
  const MOTIVO_VETO = 'Falta grave: trabajo en altura sin línea de vida';
  const detalleEpp = () => ((S.E.incidencias || []).some(x => x.pid === idEntra() && x.tipo === 'S_EPP' && x.t < desde() && x.t >= D.ultimosDias(14)[0].ini) ? 'Otra vez sin' : 'Sin') + ' línea de vida a más de 1.80 m.';
  /* Lo que se escribe solo (la toma, el comentario): letra por letra, para que se vea */
  async function escribir(el, txt, g, ms) {
    if (!el) return;
    el.value = '';
    for (const ch of String(txt)) {
      if (g !== GEN || !el.isConnected) return;
      el.value += ch; el.dispatchEvent(new Event('input', { bubbles: true }));
      await espera(ms || 95);
    }
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }
  const soltarTeclado = () => { const a = document.activeElement; if (a && a.blur && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) a.blur(); };
  async function esperarEl(sel, g, ms) {
    const t0 = Date.now();
    while (Date.now() - t0 < (ms || 3000)) { const x = uno(sel); if (x) return x; if (g !== GEN) return null; await espera(80); }
    return uno(sel);
  }
  /* «Hazlo por mí» de cada momento: los toques de verdad (se ven) encadenados en uno solo */
  async function hazSatNegativa(g) {
    if (!hayModal(MOD_SAT)) { tocar(uno('[data-subir="empresa|' + EMP_P + '|OPINION_SAT"]')); if (!(await esperarEl('.dlg [data-muestras]', g))) return; await espera(380); }
    if (g !== GEN) return;
    // El lector todavía se está bajando (red lenta): se le esperan a lo más 8 s; si no llega, T.rapido usa la muestra al momento
    const O = RD.OCR;
    if (O && O.soportado && O.soportado() && O.listo && !O.listo()) {
      seguro(() => O.preparar().catch(() => {}));
      for (const t0 = Date.now(); !O.listo() && Date.now() - t0 < 8000;) { await espera(200); if (g !== GEN) return; }
    }
    await hazMuestra('negativo')();
  }
  async function hazToma(g) {
    if (!uno('#ta-s')) { RD.estado.medPid = PROT; RD.pintar(); await espera(250); }
    await escribir(uno('#ta-s'), '145', g, 140);
    await espera(160);
    await escribir(uno('#ta-d'), '94', g, 140);
    soltarTeclado();
  }
  async function hazIncidencia(g) {
    const p = pEntra(); if (!p) return;
    const b = uno('[data-sup-qr]'); if (b) tocarVisual(b);
    await espera(420); if (g !== GEN) return;
    if (!hayModal(/Incidencia en área operativa/)) A.levantarIncidencia('operativa', p);
    if (!(await esperarEl('.dlg [data-tipo="S_EPP"]', g))) return;
    await espera(est.auto ? 650 : 420); if (g !== GEN) return;
    tocar(uno('.dlg [data-tipo="S_EPP"]'));
    await espera(est.auto ? 600 : 380); if (g !== GEN) return;
    const l = $('.dlg #in-lugar'); if (l) { l.value = D.LUGARES[3]; l.dispatchEvent(new Event('change', { bubbles: true })); }
    await escribir($('.dlg #in-det'), detalleEpp(), g, 28);
    soltarTeclado();
    await espera(est.auto ? 700 : 420); if (g !== GEN) return;
    tocar(uno('.dlg [data-guardar-inc]'));
  }
  async function hazCerrar(g) {
    const x = incSup(); if (!x) return;
    if (!hayModal(/Cerrar la incidencia/)) { tocar(uno('[data-cerrar-inc="' + x.u + '"]')); if (!(await esperarEl('.dlg #ci-a', g))) return; }
    await espera(est.auto ? 600 : 380); if (g !== GEN) return;
    const s = $('.dlg #ci-a'); if (s) { s.value = 'Se detuvo la actividad hasta corregir'; s.dispatchEvent(new Event('change', { bubbles: true })); }
    await espera(est.auto ? 650 : 400); if (g !== GEN) return;
    tocar(uno('.dlg [data-c]'));
  }
  async function hazSuspender(g) {
    if (!hayModal(/Suspender el acceso/)) { tocar(uno('[data-veto]')); if (!(await esperarEl('.dlg #vt-m', g))) return; }
    await escribir($('.dlg #vt-m'), MOTIVO_VETO, g, 22);
    soltarTeclado();
    await espera(est.auto ? 650 : 400); if (g !== GEN) return;
    tocar(uno('.dlg [data-s]'));
  }
  /* Un toque que se ve, sin hacer clic (el botón de verdad abriría la cámara) */
  function tocarVisual(el) {
    const r = el.getBoundingClientRect(), t = document.createElement('div');
    t.className = 'vg-tap'; t.style.left = (r.left + r.width / 2) + 'px'; t.style.top = (r.top + r.height / 2) + 'px';
    document.body.appendChild(t); setTimeout(() => t.remove(), 650);
    haciendo = Date.now();
  }
  /* Al saltar de capítulo, la práctica queda como si se hubieran visto los anteriores (sin notificar lo que se prepara) */
  const ULT = { caseta: D.USUARIOS.caseta, planta: D.USUARIOS.planta };
  const LOGROS_P = {
    tablero() { /* nada que preparar */ },
    caseta() { if (!pEntra()) hacerEntrar(true); },
    documentos() {
      LOGROS_P.caseta();
      const p = pP(PROT);
      if (p && !accDesde(PROT, 'N').length && !D.estadoPersona(S.E, p).puede) S.emitir({ k: 'acceso', pid: PROT, tipo: 'N', via: 'qr', motivos: D.estadoPersona(S.E, p).motivos.slice(0, 6), quien: ULT.caseta, rol: 'caseta' });
    },
    medico() {
      LOGROS_P.documentos();
      if (!satE2().some(d => d.auto.veredicto === 'rechazado')) subirMuestra('empresa', EMP_P, 'OPINION_SAT', 'negativo');
      asegurarDoc('empresa', EMP_P, 'OPINION_SAT');
      if (D.estadoPersona(S.E, pP(PROT)).puede && !dentroIds().has(PROT)) S.emitir({ k: 'acceso', pid: PROT, tipo: 'E', via: 'qr', quien: ULT.caseta, rol: 'caseta' });
    },
    incidencias() {
      LOGROS_P.medico();
      if (!tomasProt().some(m => !m.apto)) S.emitir({ k: 'med_toma', pid: PROT, sis: 145, dia: 94, fc: 88, obs: '', quien: D.MEDICOS[0], rol: 'medico' });
    },
    control() {
      LOGROS_P.incidencias();
      if (!incSup() && pEntra()) S.emitir({ k: 'incidencia', pid: idEntra(), tipo: 'S_EPP', lugar: D.LUGARES[3], detalle: detalleEpp(), foto: false, quien: D.SUPERVISORES[0], rol: 'supervisor' });
      const x = incSup(); if (x && x.estado !== 'cerrada') S.emitir({ k: 'inc_cerrar', id: x.u, accion: 'Se detuvo la actividad hasta corregir', quien: ULT.planta, rol: 'planta' });
    },
    porque() {
      LOGROS_P.control();
      const p = pEntra();
      if (p && !S.E.vetos[p.id]) {
        S.emitir({ k: 'veto', pid: p.id, motivo: MOTIVO_VETO, quien: ULT.planta, rol: 'planta' });
        S.emitir({ k: 'acceso', pid: p.id, tipo: 'N', via: 'qr', motivos: D.estadoPersona(S.E, pP(p.id)).motivos.slice(0, 6), quien: ULT.caseta, rol: 'caseta' });
      }
    }
  };
  const CAPS_P = [
    { k: 'tablero', t: 'Así está su planta ahora', ic: 'grafica', c: '#3730A3', d: 'El tablero en vivo' },
    { k: 'caseta', t: 'Nadie entra sin sus papeles', ic: 'barrera', c: '#0B2545', d: 'La caseta niega con el motivo', prep: () => LOGROS_P.caseta() },
    { k: 'documentos', t: 'Lo que el sistema revisa por usted', ic: 'documentos', c: '#185FA5', d: 'Validación automática', prep: () => LOGROS_P.documentos() },
    { k: 'medico', t: 'Salud con el mismo QR', ic: 'pulso', c: '#0F766E', d: 'NO APTO al momento', prep: () => LOGROS_P.medico() },
    { k: 'incidencias', t: 'Lo que pasa en piso, a la vista', ic: 'casco', c: '#C2410C', d: 'El supervisor y su tablero', prep: () => LOGROS_P.incidencias() },
    { k: 'control', t: 'Usted tiene el control', ic: 'candado', c: '#0B2545', d: 'Suspender, vencimientos, Excel', prep: () => LOGROS_P.control() },
    { k: 'porque', t: '¿Por qué AVBA?', ic: 'medalla', c: '#185FA5', d: 'Infraestructura de AVBA y más', prep: () => LOGROS_P.porque() }
  ];
  const nomProt = () => nomCorto(pP(PROT)) || 'Óscar Medina';
  const nomEntra = () => nomCorto(pEntra()) || 'Un trabajador';
  const PASOS_P = [
    { id: 'p-bienvenida', c: 'tablero', modo: 'portada', ruta: '#/planta', botones: 'bienvenida', titulo: 'Un turno en su planta',
      texto: 'Vea cómo AVBA cuida su planta: quién entra y con qué papeles, la verificación del rostro, su salud y lo que pasa en piso.', vis: visBienvenidaPlanta },
    /* ── 1. Así está su planta ahora ── */
    { id: 'p-vivo', c: 'tablero', ruta: '#/planta', foco: '[data-k="pk-dentro"]', msAuto: 9500,
      alEntrar: async g => {
        if (est.entro && pEntra()) return;
        await espera(est.auto ? 1300 : 1500);
        if (g !== GEN) return;
        if (hacerEntrar(false)) { est.entro = true; guardar(); }
        await destello('[data-k="pk-dentro"]');
        await espera(500);
      },
      titulo: () => (est && est.entro ? 'Alguien acaba de entrar y usted ya lo ve' : 'Su planta, en vivo'),
      texto: () => (est && est.entro ? nomEntra() + ', de ' + empCorta(pEntra()) + ', pasó su QR por la caseta. Su tablero lo contó solo: nadie capturó nada.'
        : 'Mire el indicador «Dentro de planta ahora»: en un momento alguien pasa por la caseta.'),
      gana: 'sabe quién está dentro en todo momento, también ante una emergencia.' },
    { id: 'p-curva', c: 'tablero', ruta: '#/planta', foco: '#g-dentro-r', msAuto: 8500, titulo: 'Las últimas 24 horas, hora por hora',
      texto: 'Cuántas personas estaban dentro en cada turno, calculado de cada entrada y salida en la caseta.',
      gana: 'el tamaño real de cada turno, sin hojas de cálculo.' },
    { id: 'p-cumpl', c: 'tablero', ruta: '#/planta', foco: () => cardDe('.resumen-cumpl'), msAuto: 9500,
      titulo: () => { const k = D.kpis(S.E); return k.aptos + ' de ' + k.personas + ' personas pueden entrar hoy'; },
      texto: () => { const k = D.kpis(S.E), n = k.empresas - k.habilitadas; return RD.plural(n, 'contratista no está', 'contratistas no están') + ' al corriente. El sistema lo sabe por usted, documento por documento.'; },
      gana: 'el cumplimiento de sus contratistas, a la vista y al día.' },
    /* ── 2. Nadie entra sin sus papeles ── */
    { id: 'p-caseta-rojo', c: 'caseta', modo: 'guia', pos: 'abajo', ruta: '#/caseta', velo: false, retener: true, alEntrar: leerQrPid(PROT), alSalir: quitarResultado, msAuto: 10500,
      titulo: () => (resultadoCls() === 'ok' ? '✅ Su expediente ya está completo' : '⛔ Acceso negado, con el motivo'),
      texto: () => (resultadoCls() === 'ok' ? 'La caseta decide con lo más reciente: hoy ya entra.'
        : nomProt() + ' intentó entrar: su empresa dejó vencer la opinión del SAT. El guardia compara el rostro; si entra, lo decide la evidencia.'),
      gana: 'cero discusiones en la puerta; cada intento queda registrado.' },
    { id: 'p-motivos', c: 'caseta', ruta: '#/planta/accesos', foco: '#g-motivos', msAuto: 8500, titulo: 'Por qué se negó el acceso',
      texto: 'Cada intento negado de los últimos 14 días, agrupado por su motivo.',
      gana: 'datos para hablar con cada contratista de lo que le falla.' },
    /* ── 3. Lo que el sistema revisa por usted ── */
    { id: 'p-sat', msAccion: 5000, c: 'documentos', modo: 'guia', accion: true, ocrReal: true, ruta: rutaE2('empresa'), omitir: () => satE2Avanzado() && !hayModal(MOD_SAT),
      foco: () => uno('.dlg [data-var]') || uno('.dlg [data-muestras]') || uno('[data-subir="empresa|' + EMP_P + '|OPINION_SAT"]'),
      titulo: 'Su contratista sube la opinión del SAT', texto: 'Primero una NEGATIVA (con adeudos), un error común. Mire qué hace el sistema.',
      gana: 'lo que no sirve se regresa antes de llegar a una persona.',
      listo: procesando, hazlo: hazSatNegativa },
    { id: 'p-sat-leyendo', c: 'documentos', modo: 'guia', enModal: MOD_SAT, volver: 'p-sat', velo: false, omitir: () => !hayModal(MOD_SAT) || !!veredicto(),
      titulo: 'Leyendo el documento…', texto: 'En este mismo equipo: la imagen no viaja a ningún lado. Busca el RFC, la fecha y el sentido.', listo: () => !!veredicto() },
    { id: 'p-sat-rechazo', c: 'documentos', enModal: MOD_SAT, volver: 'p-sat', omitir: () => !hayModal(MOD_SAT), foco: focoVeredicto, alSalir: cerrarModales, vis: visCrono, msAuto: 10000,
      titulo: () => (veredictoDe() !== 'rechazado' ? 'Esta vez la lectura no fue clara' : (s => (s ? '⛔ Rechazado en ' + s + ', sin intervención humana' : '⛔ Rechazado solo, sin intervención humana'))(tiempoSat())),
      texto: () => (veredictoDe() !== 'rechazado' ? 'Pasa con fotos movidas. Su contratista la vuelve a subir; aquí la resolvemos en el siguiente paso.'
        : 'La opinión dice NEGATIVO. No llegó a un revisor: su contratista recibe el motivo por correo y la corrige.'),
      gana: 'nadie de su equipo pierde tiempo con papeles que no sirven.' },
    { id: 'p-revisa', c: 'documentos', revisa: true, ruta: rutaE2('empresa'), foco: '[data-k="req-' + EMP_P + '-OPINION_SAT"]', vis: visReglas, msAuto: 11000,
      alEntrar: async g => {
        if (satE2Ok()) return;
        let d = ult(EMP_P, 'OPINION_SAT');
        if (!d || d.subido < desde() || d.auto.veredicto === 'rechazado' || (d.rev && d.rev.decision !== 'aprobado')) { d = subirMuestra('empresa', EMP_P, 'OPINION_SAT', 'ok'); await espera(est.auto ? 500 : 700); }
        if (g !== GEN) return;
        if (!D.OK(estadoDe(EMP_P, 'OPINION_SAT'))) await revisora([{ d }], g);
      },
      titulo: '✔ Corregida y aprobada por AVBA',
      texto: 'Subió la vigente y una revisora de AVBA la aprobó con su lista. Aquí, al momento; en la operación, en el tiempo que se pacte.',
      gana: 'evidencia de que su contratista está al corriente, mes con mes.' },
    { id: 'p-verde', c: 'documentos', modo: 'guia', pos: 'abajo', ruta: '#/caseta', velo: false, retener: true, alEntrar: leerQrPid(PROT), alSalir: quitarResultado, msAuto: 9500,
      titulo: () => (resultadoCls() === 'ok' ? '✅ El mismo QR, ahora en verde' : 'La caseta, en línea'),
      texto: () => (resultadoCls() === 'ok' ? 'Nadie imprimió nada nuevo: la caseta decide con lo más reciente. Sale su fotografía en grande y el guardia compara el rostro.' : 'La caseta revisa al momento lo que dice su expediente.'),
      gana: () => (resultadoCls() === 'ok' ? 'el guardia confirma que es la misma persona: una credencial se presta; el rostro no.' : 'su caseta aplica sus reglas, sin excepciones.') },
    { id: 'p-cuenta', c: 'documentos', ruta: '#/planta/accesos', foco: () => uno('[data-dentro-pid="' + PROT + '"]') || uno('[data-k="ak-dentro"]'), msAuto: 8500,
      titulo: 'Y su tablero ya lo cuenta', texto: () => nomProt() + ' entró hace un momento: quién es, de qué empresa y desde qué hora.',
      gana: 'la lista de quién está dentro, siempre al día.' },
    /* ── 4. Salud con el mismo QR ── */
    { id: 'p-ta', msAccion: 5000, c: 'medico', modo: 'guia', accion: true, ruta: () => { RD.estado.medPid = PROT; return '#/medico'; },
      alEntrar: async () => { if (!uno('[data-k="med-p"]')) { RD.estado.medPid = PROT; RD.pintar(); } },
      foco: () => [uno('.ta-form'), uno('[data-ta-res]')].filter(Boolean),
      titulo: 'El servicio médico, con el mismo QR', texto: () => 'Le toman la tensión a ' + nomProt() + ' al llegar. Mire qué pasa con 145/94.',
      gana: 'salud y acceso en un solo expediente.',
      listo: () => !!uno('[data-ta-res] .ta-res.mal'), hazlo: hazToma },
    { id: 'p-noapto', c: 'medico', accion: true, boton: 'Registrar la toma', ruta: '#/medico', msAccion: 8500, omitir: () => !uno('[data-ta-res] .ta-res.mal') && tomasProt().some(m => !m.apto),
      foco: () => [uno('[data-ta-res]'), uno('[data-med-guardar]')].filter(Boolean),
      titulo: '⛔ NO APTO, al momento',
      texto: 'Clasificación de la NOM-030-SSA2-2009; los límites de aptitud los define el médico de su planta (son configurables).',
      gana: 'se detecta antes de que empiece a trabajar en altura.',
      listo: () => tomasProt(entrada).some(m => !m.apto), hazlo: () => tocar(uno('[data-med-guardar]')) },
    { id: 'p-privado', c: 'medico', ruta: '#/planta/medico', foco: '.nota-demo', msAuto: 9000, titulo: 'Su contratista sólo sabe apto o no apto',
      texto: 'La presión de cada persona la ven el servicio médico y la planta. Su contratista nunca la ve.',
      gana: 'información de salud protegida: cada perfil ve sólo lo suyo.' },
    /* ── 5. Lo que pasa en piso, a la vista ── */
    { id: 'p-sup', msAccion: 5000, c: 'incidencias', modo: 'guia', accion: true, pos: 'arriba', ruta: '#/supervisor', omitir: () => !!incSup() && !A.abiertas().length,
      foco: () => cardDe('.grid-21 .inc-it') || uno('[data-sup-qr]'),
      titulo: () => 'El supervisor ve a ' + nomEntra() + ' sin línea de vida', texto: 'Escanea su QR, elige «Mal uso del EPP» y, si quiere, una foto. Sin formatos de papel.',
      gana: 'cada incidencia con quién, dónde y cuándo.',
      listo: () => !!incSup(), hazlo: hazIncidencia },
    { id: 'p-inc-tablero', c: 'incidencias', ruta: '#/planta/incidencias', foco: '#g-inc-emp', msAuto: 9000,
      alEntrar: async () => { if (RD.estado.filtroInc && RD.estado.filtroInc !== 'todas') { RD.estado.filtroInc = 'todas'; RD.pintar(); } },
      titulo: 'Llega a su tablero, por contratista', texto: 'Las del ingreso y las del área operativa de 14 días, por contratista.',
      gana: 'sabe qué contratista reincide y lo habla con datos.' },
    { id: 'p-inc-cerrar', msAccion: 5000, c: 'incidencias', modo: 'guia', accion: true, ruta: '#/planta/incidencias',
      foco: () => { const x = incSup(); return x ? (uno('[data-cerrar-inc="' + x.u + '"]') || uno('[data-k="inc-' + x.u + '"]')) : null; },
      titulo: 'Y se cierra con la acción tomada', texto: 'Qué se hizo, quién y cuándo: queda en la bitácora de lo importante.',
      gana: 'seguimiento hasta el cierre, no sólo el reporte.',
      listo: () => { const x = incSup(); return !!x && x.estado === 'cerrada'; }, hazlo: hazCerrar },
    /* ── 6. Usted tiene el control ── */
    { id: 'p-suspender', msAccion: 5000, c: 'control', modo: 'guia', accion: true, ruta: () => '#/planta/p/' + idEntra(), foco: () => uno('[data-veto]') || uno('[data-veto-quitar]'),
      titulo: 'Suspenda un acceso en un toque', texto: 'Por una falta grave, aunque sus papeles estén completos. Se aplica al momento en la caseta.',
      gana: 'usted decide quién entra a su planta.',
      listo: () => !!(idEntra() && S.E.vetos[idEntra()]), hazlo: hazSuspender },
    { id: 'p-susp-rojo', c: 'control', modo: 'guia', pos: 'abajo', ruta: '#/caseta', velo: false, retener: true, alEntrar: g => leerQrPid(idEntra())(g), alSalir: quitarResultado, msAuto: 9500,
      titulo: '⛔ La caseta ya lo sabe', texto: () => nomEntra() + ' pasa su QR: acceso suspendido por la planta, con su motivo. Nadie tuvo que llamar a la caseta.',
      gana: 'sus decisiones se cumplen en la puerta, al momento.' },
    { id: 'p-futuro', c: 'control', ruta: '#/planta/contratistas', vis: visFuturo, futuro: true, msAuto: 12000, titulo: 'Lo vencido se bloquea solo',
      texto: 'Las opiniones del SAT e IMSS duran 30 días; el SUA, un mes. Si su contratista no renueva, se bloquea solo:',
      gana: 'usted no persigue a nadie: se avisa 15 días antes.' },
    { id: 'p-excel', c: 'control', ruta: '#/planta', foco: '[data-descargas]', msAuto: 7500, titulo: 'Todo, en Excel en un toque',
      texto: 'Contratistas, accesos, servicio médico e incidencias: lo mismo que ve en su tablero, en un archivo.',
      gana: 'lo tiene listo para su auditoría.' },
    /* ── 7. ¿Por qué AVBA? ── */
    { id: 'p-pilares', c: 'porque', ruta: '#/planta', vis: visPilares, msAuto: 12500, titulo: '¿Por qué AVBA?',
      texto: 'Lo que no le da una plataforma genérica:' },
    { id: 'p-sensible', c: 'porque', ruta: '#/planta', vis: visSensible, msAuto: 11500, titulo: 'Su información sensible, en nuestros servidores',
      texto: 'Una base de datos propia para su planta, en el hospedaje que contrata y administra AVBA; no se mezcla con otras empresas.' },
    { id: 'p-ya-opera', c: 'porque', ruta: '#/planta', vis: visYaOpera, msAuto: 10500, titulo: 'Lo que ya opera y lo nuevo',
      texto: 'La operación diaria ya funciona en plantas industriales; la revisión documental es nueva para su planta.' },
    { id: 'p-hizo', c: 'porque', ruta: '#/planta', foco: '[data-hizo]', msAuto: 9500, titulo: 'Lo que la plataforma hizo por su planta',
      texto: 'Contado de los últimos 14 días: intentos detenidos, documentos regresados, vencimientos, no aptos e incidencias cerradas.',
      gana: 'con sus datos, verá sus propias cifras.' },
    { id: 'p-fin', c: 'porque', modo: 'portada', ruta: '#/planta', final: true, botones: 'cierre', titulo: '¿Lo vemos con los datos de su planta?', alEntrar: async () => confeti(),
      cierre: cifrasPlanta, vis: () => visCierre(cifrasPlanta()),
      texto: 'Esto pasó en su práctica, con datos de ejemplo. Con los suyos, en su caseta y con sus contratistas, se ve igual.' }
  ];
  function rutaE2(t) { return '#/proveedor/' + EMP_P + (t ? '/' + t : ''); }
  /* El tiempo medido de la validación automática (del toque al veredicto, con el OCR de verdad); sin OCR de verdad, o si tardó
     más de lo razonable (la primera vez baja el lector), no se dice ningún tiempo. */
  function tiempoSat() { const m = T.medicion('OPINION_SAT'); return m && m.ocr && m.ms <= 10000 && m.t >= desde() ? T.segundos(m) : ''; }
  function visCrono() {
    if (veredictoDe() !== 'rechazado') return '';
    const s = tiempoSat();
    return s ? '<div class="vg-crono" data-vg-crono>' + I('reloj', 22) + '<div><b>' + esc(s) + '</b><small>Del toque al veredicto · leído con OCR en este equipo</small></div></div>'
      : '<div class="vg-crono sin" data-vg-crono>' + I('rayo', 22) + '<div><b>Al subirlo</b><small>La validación automática, sin esperar a un revisor</small></div></div>';
  }
  /* La portada de la visita de la planta: sus 7 capítulos en mosaicos (caben sin desplazar en el teléfono) */
  function visBienvenidaPlanta() {
    return '<div class="vg-logo"><span><img src="' + esc(LOGO) + '" alt="AVBA"></span></div>' +
      '<div class="vg-pildoras"><span>' + I('reloj', 14) + esc(GU.duracion) + '</span><span>' + I('lista', 14) + CAPS.length + ' capítulos</span><span>' + I('play', 14) + 'También en automático</span></div>' +
      '<ul class="vg-mosaico">' + CAPS.map((c, k) => '<li>' + icoCaja(c.ic, c.c, 18, 'peq') + '<span><b>' + (k + 1) + '. ' + esc(c.t) + '</b>' + (c.d ? '<small>' + esc(c.d) + '</small>' : '') + '</span></li>').join('') + '</ul>' +
      '<p class="vg-nota">' + esc(GU.notaPractica) + '</p>';
  }
  /* Lo que la validación automática revisa sola en cada documento (las consultas a fuentes oficiales, simuladas en la demostración) */
  const REGLAS = [['credencial', 'CURP', 'Reglas de RENAPO y su dígito'], ['usuarios', 'NSS', 'Su dígito verificador'], ['edificio', 'RFC', 'El dígito verificador del SAT'],
    ['credencial', 'INE', 'Vigencia y los 4 dígitos del reverso'], ['documentos', 'SUA', 'Que traiga a cada persona'], ['escudo', 'REPSE', 'Vigente y de su contratista'],
    ['calendario', 'Opiniones SAT e IMSS', 'Sentido y 30 días de vigencia'], ['escalera', 'DC-3', 'Contra su trabajo de riesgo']];
  function visReglas() {
    return '<div class="vg-reglas-t">' + I('rayo', 15) + 'Antes, el sistema ya había revisado solo</div><ul class="vg-reglas">' + REGLAS.map(x => '<li>' + icoCaja(x[0], '#6B21A8', 15, 'mini') + '<span><b>' + esc(x[1]) + '</b><small>' + esc(x[2]) + '</small></span></li>').join('') + '</ul>' +
      '<p class="vg-nota">Las consultas a RENAPO, INE, IMSS, SAT y STPS son simuladas en esta demostración.</p>';
  }
  /* «¿Por qué AVBA?»: los 4 pilares, cada uno con su frase (la de «tiempo récord», con evidencia que se puede comprobar) */
  const PILARES_P = [['servidor', '#0B2545', 'Infraestructura de AVBA', 'Su información vive en el hospedaje que contrata y administra AVBA, con una base de datos propia para su planta.'],
    ['codigo', '#185FA5', 'Somos los programadores', 'Quien la construye es quien le atiende, sin intermediarios.'],
    ['refrescar', '#0F766E', 'Mejora continua', 'Crece con lo que pide su operación.'],
    ['rayo', '#6B21A8', 'Adaptaciones en tiempo récord', 'Pedidos y operando el mismo día: el reporte del turno médico (16/12/2026) y el acceso denegado con su motivo (17/12/2026).']];
  function visPilares() {
    return '<ul class="vg-pilares-g">' + PILARES_P.map(x => '<li>' + icoCaja(x[0], x[1], 22) + '<span><b>' + esc(x[2]) + '</b><small>' + esc(x[3]) + '</small></span></li>').join('') + '</ul>';
  }
  /* La información sensible: el camino de los datos y lo que nunca sale del equipo */
  function visSensible() {
    return '<div class="vg-flujo" aria-label="Sus equipos se conectan con conexión cifrada a los servidores de AVBA, con una base de datos propia para su planta">' +
      '<div class="n">' + I('telefono', 20) + '<small>Caseta, médico, supervisor y su tablero</small></div><div class="f"><i></i><small>' + I('candado', 13) + 'HTTPS</small></div>' +
      '<div class="n av">' + I('servidor', 20) + '<small>Servidores de AVBA · base de datos de su planta</small></div></div>' +
      '<ul class="vg-reglas una">' + [['escaner', 'El OCR lee en el equipo', 'La imagen del documento no viaja a otro servicio'], ['camara', 'Las fotos de las credenciales', 'Se quedan en el teléfono de la caseta; la fotografía del rostro, en los servidores de AVBA'],
        ['pulso', 'Lo médico', 'Sólo lo ven el servicio médico y la planta']].map(x => '<li>' + icoCaja(x[0], '#0B2545', 15, 'mini') + '<span><b>' + esc(x[1]) + '</b><small>' + esc(x[2]) + '</small></span></li>').join('') + '</ul>';
  }
  /* Lo que ya opera y lo nuevo (DECISIONES, punto 6: genérico, sin nombres, lugares ni cifras de producción).
     Se quita sin tocar lo demás: borrar YA_OPERA, visYaOpera y el paso «p-ya-opera». */
  const YA_OPERA = {
    opera: ['Accesos con QR y verificación del rostro, o con la credencial actual', 'La caseta, también sin internet', 'Servicio médico y su reporte del turno', 'Incidencias de la caseta y del supervisor', 'Tablero con Excel y PDF', 'Una cuenta para varias plantas'],
    nuevo: ['Revisión documental de contratistas', 'Portal del proveedor', 'Inducción en línea', 'Consultas a fuentes oficiales (simuladas en la demostración)']
  };
  function visYaOpera() {
    return '<div class="vg-opera"><div><span class="et ok">' + I('ok', 14) + 'Ya opera a diario en plantas industriales</span><ul>' + YA_OPERA.opera.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul></div>' +
      '<div><span class="et nuevo">' + I('chispa', 14) + 'Nuevo para su planta</span><ul>' + YA_OPERA.nuevo.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul></div></div>';
  }
  /* «¿Qué pasaría si…?» de la planta: sus contratistas y su personal hoy y en unos días (con RD.HOY, sin cambiar la práctica) */
  function opcionesFuturoP() {
    const E = S.E, ns = [];
    for (const e of Object.values(E.empresas)) for (const r of D.estadoEmpresa(E, e).reqs) if (r.n != null && r.n >= 0) ns.push(r.n);
    ns.sort((a, b) => a - b);
    const d1 = ns.length ? ns[0] + 1 : 16, n2 = ns.find(n => n + 1 >= d1 + 5);
    return Array.from(new Set([0, d1, n2 != null ? n2 + 1 : d1 + 15]));
  }
  function plantaEn(dias) {
    const E = S.E, antes = RD.HOY;
    if (dias) RD.HOY = V.sumaDias(V.iso(new Date()), dias);
    E._cacheEmp = {}; E._cachePer = {};
    try {
      const emp = Object.values(E.empresas).map(e => ({ e, s: D.estadoEmpresa(E, e) }));
      const per = Object.values(E.personas).filter(p => !p.baja);
      return { hab: emp.filter(x => x.s.habilitada).map(x => x.e.id), mal: emp.filter(x => x.s.codigo === 'mal').map(x => ({ id: x.e.id, m: x.s.motivos[0] || '' })), aptos: per.filter(p => D.estadoPersona(E, p).codigo === 'apto').length, personas: per.length, empresas: emp.length };
    } finally { RD.HOY = antes; E._cacheEmp = {}; E._cachePer = {}; }
  }
  function htmlFuturoP() {
    const ops = opcionesFuturoP(), k = Math.min(futuroK, ops.length - 1), hoy = plantaEn(0), r = k ? plantaEn(ops[k]) : hoy;
    const etq = d => (d ? 'En ' + d + (d === 1 ? ' día' : ' días') : 'Hoy');
    const nuevos = r.mal.filter(x => hoy.hab.includes(x.id));
    const ico = { ok: 'ok', aviso: 'alerta', mal: 'prohibido' };
    const fila = (c, t, s) => '<div class="vg-fila ' + c + '"><span class="e">' + I(ico[c], 22) + '</span><div><b>' + esc(t) + '</b><small>' + esc(s) + '</small></div></div>';
    const motivo = m => String(m || '').replace(/\s*\(.*?\)\s*/g, ' ').replace(/\s*:\s*venci(?:ó|do|da)(?=\s|$).*$/i, ': vence').replace(/\s+/g, ' ').trim();
    const cifra = (c, n, de, t, d) => '<div class="vg-fut-c ' + c + '"><b>' + n + '<small> de ' + de + '</small></b><span>' + esc(t) + '</span>' + (d ? '<em>' + esc(d) + '</em>' : '') + '</div>';
    const menos = (a, b) => (k ? (a < b ? (b - a) + ' menos que hoy' : 'igual que hoy') : '');
    return '<div class="vg-seg" role="tablist">' + ops.map((d, j) => '<button type="button" role="tab" data-vg="seg" data-k="' + j + '" class="' + (j === k ? 'on' : '') + '">' + etq(d) + '</button>').join('') + '</div>' +
      '<div class="vg-futuro" data-fut-k="' + k + '"><div class="vg-fut-g">' +
      cifra(r.hab.length < hoy.hab.length ? 'mal' : 'ok', r.hab.length, r.empresas, 'contratistas habilitados', menos(r.hab.length, hoy.hab.length)) +
      cifra(r.aptos < hoy.aptos ? 'mal' : 'ok', r.aptos, r.personas, 'personas pueden entrar', menos(r.aptos, hoy.aptos)) + '</div>' +
      (k ? (nuevos.length ? fila('mal', 'Se bloquea' + (nuevos.length > 1 ? 'n' : '') + ' solo' + (nuevos.length > 1 ? 's' : '') + ': ' + nuevos.map(x => RD.empresaVis(S.E.empresas[x.id].razon)).join(', '), motivo(nuevos[0].m))
        : fila('aviso', 'Nada se bloquea todavía', 'Se avisa 15 días antes a su contratista')) : '') + '</div>';
  }
  /* Lo que pasó en ESTA práctica (contado de S.E desde que empezó la visita), para el cierre */
  function cifrasPlanta() {
    const E = S.E, t0 = desde();
    const regresados = Object.values(E.docs).filter(d => d.subido >= t0 && d.auto && d.auto.veredicto === 'rechazado').length;
    const neg = (E.accesos || []).filter(a => a.t >= t0 && a.tipo === 'N');
    const qr = accDesde(PROT, 'N').length && accDesde(PROT, 'E').length;
    const noAptos = (E.medico || []).filter(m => m.t >= t0 && !m.apto).length;
    const inc = (E.incidencias || []).filter(x => x.t >= t0), cerr = inc.filter(x => x.estado === 'cerrada').length;
    const susp = Object.values(E.vetos || {}).filter(v => v.t >= t0).length;
    const motivos = Array.from(new Set(neg.map(a => D.motivoNegado((a.motivos || [])[0])))).slice(0, 2).join(' · ');
    return { cifras: [
      { n: neg.length, t: n1(neg.length, 'acceso negado, con su motivo', 'accesos negados, con su motivo'), ic: 'barrera', c: '#b42828' },
      { n: regresados, t: n1(regresados, 'documento regresado solo', 'documentos regresados solos'), ic: 'rayo', c: '#6B21A8' },
      qr ? { n: 'Rojo → verde', t: 'el mismo QR, al ponerse al corriente', ic: 'qr', c: '#1f7a2e' } : null,
      { n: noAptos, t: n1(noAptos, 'NO APTO detectado al llegar', 'NO APTO detectados al llegar'), ic: 'pulso', c: '#0F766E' },
      { n: inc.length ? cerr + ' de ' + inc.length : 0, t: n1(inc.length, 'incidencia cerrada con su acción', 'incidencias cerradas con su acción'), ic: 'casco', c: '#C2410C' },
      { n: susp, t: n1(susp, 'acceso suspendido por usted', 'accesos suspendidos por usted'), ic: 'candado', c: '#0B2545' }
    ].filter(Boolean), motivos };
  }

  const GUIONES = {
    planta: {
      clave: 'planta', titulo: 'Un turno en su planta', ver: 'Ver la visita de la planta', ic: 'fabrica', listo: true, pausa: 1.35,
      ruta0: '#/planta', duracion: 'Unos 5 minutos', para: ['planta'], app: () => 'AVBA · ' + ((S.E && S.E.planta && S.E.planta.nombre) || 'su planta'),
      ganaEtq: 'Para su planta', explorar: 'Ahora no: explorar la demostración', notaPractica: 'Es una práctica con datos de ejemplo: existe sólo en este equipo y no cambia ninguna demostración.',
      revisando: 'Una revisora de AVBA la revisa con su lista de verificación. En la operación, en el tiempo de revisión que se pacte con su planta.',
      futuro: () => htmlFuturoP(), opcionesFuturo: () => opcionesFuturoP(),
      CAPS: CAPS_P, PASOS: PASOS_P
    },
    contratista: {
      clave: 'contratista', titulo: 'El camino del proveedor', ver: 'Ver el camino de su contratista', ic: 'casco', listo: true,
      ruta0: rutaEmp(), duracion: 'Unos 6 minutos', para: [EMP], app: () => 'AVBA · Proveedores',
      ganaEtq: 'Para la planta', explorar: 'Ahora no: explorar por mi cuenta', notaPractica: 'Es una práctica: existe sólo en este equipo y no cambia ninguna demostración.',
      bienvenida: [['correo', '#185FA5', 'Tu invitación', 'AVBA ya te dio de alta: sólo entras a tu portal.'], ['rayo', '#6B21A8', 'Validación automática', 'Cada documento se revisa al momento, sin esperar a nadie.'],
        ['campana', '#8a5a00', 'Alertas que dicen qué hacer', 'Qué falta, qué corregir y cuándo vence.'], ['usuarios', '#1f7a2e', 'Tu personal en verde', 'Su QR, su expediente y la inducción en línea.'], ['barrera', '#0B2545', 'La caseta', 'Verde o rojo con el motivo; el guardia compara el rostro con su fotografía.']],
      CAPS: CAPS_C, PASOS: PASOS_C
    }
  };
  const principal = () => (GUIONES.planta.listo ? 'planta' : 'contratista');
  const guionDe = x => (GUIONES[x] ? x : principal());
  const otroGuion = () => { const o = GU && GU.clave === 'planta' ? 'contratista' : 'planta'; return GUIONES[o].listo ? o : null; };
  let GU = null, CAPS = [], PASOS = [], INICIO = [];
  function usarGuion(clave) {
    GU = GUIONES[guionDe(clave)];
    CAPS = GU.CAPS; PASOS = GU.PASOS;
    for (const p of PASOS) if (typeof p.c === 'string') p.c = Math.max(0, CAPS.findIndex(c => c.k === p.c));
    INICIO = CAPS.map((c, k) => {
      for (let j = k; j < CAPS.length; j++) { const x = PASOS.findIndex(p => p.c === j); if (x >= 0) return x; }
      return PASOS.length - 1;
    });
  }
  const finCap = k => (k + 1 < INICIO.length ? INICIO[k + 1] : PASOS.length);
  const idx = id => Math.max(0, PASOS.findIndex(p => p.id === id));

  /* ══════════════════ Lo visual de la tarjeta ══════════════════ */
  function visBienvenida() {
    const filas = GU.bienvenida || CAPS.map(c => [c.ic, c.c, c.t, '']);
    return '<div class="vg-logo"><span><img src="' + esc(LOGO) + '" alt="AVBA"></span></div>' +
      '<div class="vg-pildoras"><span>' + I('reloj', 14) + esc(GU.duracion) + '</span><span>' + I('lista', 14) + CAPS.length + ' capítulos</span></div>' +
      '<ul class="vg-lista">' + filas.map(x => '<li>' + icoCaja(x[0], x[1], 21) + '<div><b>' + esc(x[2]) + '</b>' + (x[3] ? '<small>' + esc(x[3]) + '</small>' : '') + '</div></li>').join('') + '</ul>' +
      '<p class="vg-nota">' + esc(GU.notaPractica) + '</p>';
  }
  function visCorreo() {
    const e = emp(), h = D.hora(Date.now());
    return '<div class="vg-mail"><div class="vg-mail-de"><img src="' + esc(LOGO) + '" alt=""><div><b>AVBA · Revisión documental</b><small>Para: ' + esc(e.contacto) + '</small></div><span class="h">' + h + '</span></div>' +
      '<div class="vg-mail-cu"><div class="as">Bienvenido al portal de proveedores</div><p>AVBA le dio de alta como proveedor de <b>' + esc(S.E.planta.nombre) + '</b>. Suba los documentos de su empresa y registre a su personal.</p></div></div>' +
      '<div class="vg-canales"><span>' + I('correo', 14) + 'Correo</span><span>' + I('campana', 14) + 'Portal</span></div>';
  }
  function visFases() {
    return '<ol class="vg-fases"><li><i>1</i><b>Lo subes</b><small>Una foto o el PDF, desde el teléfono</small></li><li class="auto"><i>2</i><b>Validación automática</b><small>Al momento, sin esperar a nadie</small></li>' +
      '<li><i>3</i><b>Revisión de AVBA</b><small>Una persona lo revisa con su lista</small></li><li><i>4</i><b>Vigencia</b><small>Te avisamos antes de que venza</small></li></ol>' +
      '<div class="vg-fases-barra" aria-hidden="true"><i></i><i></i><i></i><i></i></div>';
  }
  const visPalomita = () => '<div class="vg-ok" aria-hidden="true"><svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="24"/><path d="M15 27l7 7 15-16"/></svg></div>';
  /* «¿Qué pasaría si…?»: el estatus de su empresa y de su persona en unos días (con RD.HOY, sin cambiar la práctica). */
  let futuroK = 0, tFuturo = null;
  function opcionesFuturo() {
    const E = S.E, p = per();
    const reqs = (p ? D.estadoPersona(E, p).reqs : []).concat(D.estadoEmpresa(E, emp()).reqs).filter(r => r.n != null && r.n >= 0);
    const n = reqs.length ? Math.min.apply(null, reqs.map(r => r.n)) : 30;
    return Array.from(new Set([0, Math.max(1, n - 7), n + 1]));
  }
  function enDias(dias) {
    const E = S.E, antes = RD.HOY;
    if (dias) RD.HOY = V.sumaDias(V.iso(new Date()), dias);
    E._cacheEmp = {}; E._cachePer = {};
    try {
      const ee = D.estadoEmpresa(E, emp()), p = per(), st = p ? D.estadoPersona(E, p) : null;
      const vence = l => l.filter(r => r.c === 'por_vencer').map(r => r.nombre + ' vence el ' + V.fmt(r.vig));
      return { ee: { c: ee.codigo, motivos: ee.motivos.slice(0, 2), vence: vence(ee.reqs) }, st: st && { c: st.codigo, motivos: st.motivos.filter(m => !/^Empresa /.test(m)).slice(0, 2), vence: vence(st.reqs) } };
    } finally { RD.HOY = antes; E._cacheEmp = {}; E._cachePer = {}; }
  }
  function htmlFuturo() {
    const ops = opcionesFuturo(), k = Math.min(futuroK, ops.length - 1), r = enDias(ops[k]);
    const etq = d => (d ? 'En ' + d + (d === 1 ? ' día' : ' días') : 'Hoy');
    const cls = (c, venc) => (c === 'ok' || c === 'apto' ? (venc.length ? 'aviso' : 'ok') : c === 'revision' ? 'aviso' : 'mal');
    const ico = { ok: 'ok', aviso: 'alerta', mal: 'prohibido' };
    const fila = (titulo, c, motivos, venc) => { const x = cls(c, venc); return '<div class="vg-fila ' + x + '"><span class="e">' + I(ico[x], 22) + '</span><div><b>' + esc(titulo) + '</b><small>' + esc((x === 'mal' ? motivos : venc).join(' · ') || (x === 'ok' ? 'Todo vigente' : 'En revisión')) + '</small></div></div>'; };
    return '<div class="vg-seg" role="tablist">' + ops.map((d, j) => '<button type="button" role="tab" data-vg="seg" data-k="' + j + '" class="' + (j === k ? 'on' : '') + '">' + etq(d) + '</button>').join('') + '</div>' +
      '<div class="vg-futuro">' + fila('Tu empresa: ' + (r.ee.c === 'ok' ? 'habilitada' : r.ee.c === 'revision' ? 'en revisión' : 'NO habilitada'), r.ee.c, r.ee.motivos, r.ee.vence) +
      (r.st ? fila(nombre() + ': ' + (r.st.c === 'apto' ? 'puede entrar' : r.st.c === 'revision' ? 'en revisión' : 'NO puede entrar'), r.st.c, r.st.motivos.length ? r.st.motivos : r.ee.motivos, r.st.vence.concat(r.ee.vence)) : '') + '</div>';
  }
  const futuroHtml = () => (GU && GU.futuro ? GU.futuro() : htmlFuturo());
  const futuroOps = () => (GU && GU.opcionesFuturo ? GU.opcionesFuturo() : opcionesFuturo());
  function visFuturo() { return '<div data-vg-futuro>' + futuroHtml() + '</div>'; }
  function elegirFuturo(k) { futuroK = k; const x = dom && dom.hoja.querySelector('[data-vg-futuro]'); if (x) x.innerHTML = futuroHtml(); }
  function visConsejos() {
    const c = [['rayo', '#6B21A8', 'Sube todo el mismo día', 'La validación es al momento y AVBA revisa por orden de llegada.'], ['camara', '#185FA5', 'Fotos claras', 'De frente, con luz y sin reflejos (o el PDF original).'],
      ['campana', '#8a5a00', 'Atiende la alerta', 'Dice exactamente qué corregir: corrige desde ahí mismo.'], ['usuarios', '#1f7a2e', 'Registra antes de pagar el SUA', 'Así el pago ya incluye a toda tu gente.'],
      ['casco', '#b42828', 'Inducción en línea', 'Tu gente la toma desde su teléfono, sin ir a la planta.'], ['calendario', '#0B2545', 'Renueva antes', 'Te avisamos 15 días antes de que algo venza.']];
    return '<div class="vg-consejos">' + c.map(x => '<div>' + icoCaja(x[0], x[1], 18, 'peq') + '<b>' + esc(x[2]) + '</b><small>' + esc(x[3]) + '</small></div>').join('') + '</div>';
  }
  /* ── El cierre (los dos guiones): lo que pasó en ESTA práctica, los 4 pilares de AVBA y el siguiente paso ──
     visCierre({ cifras: [{ n, t, ic, c }], nota }) · los botones (pieCierre) usan RD.CONTACTO (js/rd-comun.js). */
  const PILARES = [['servidor', 'Infraestructura de AVBA', '#0B2545'], ['codigo', 'Somos los programadores', '#185FA5'], ['refrescar', 'Mejora continua', '#0F766E'], ['rayo', 'Adaptaciones en tiempo récord', '#6B21A8']];
  function visCierre(d) {
    d = d || {};
    const cif = (d.cifras || []).filter(x => x && x.n != null && x.n !== '');
    return (cif.length ? '<div class="vg-cifras">' + cif.map(x => '<div class="vg-cifra">' + icoCaja(x.ic || 'ok', x.c || '#185FA5', 18, 'peq') + '<b>' + esc(String(x.n)) + '</b><small>' + esc(x.t || '') + '</small></div>').join('') + '</div>' : '') +
      '<div class="vg-pilares-t">¿Por qué AVBA?</div><div class="vg-pilares">' + PILARES.map(x => '<div>' + icoCaja(x[0], x[2], 20, 'peq') + '<b>' + esc(x[1]) + '</b></div>').join('') + '</div>' +
      (d.nota ? '<p class="vg-nota">' + esc(d.nota) + '</p>' : '');
  }
  function pieCierre() {
    const ctx = { planta: S.E && S.E.planta.nombre, sala: S.codigo, origen: 'visita guiada · ' + GU.titulo };
    const C = RD.contacto || {}, mail = C.mailto ? C.mailto(ctx) : '', wa = C.whatsapp ? C.whatsapp(ctx) : '', otro = otroGuion();
    return (mail ? '<a class="vg-btn prim bloque" data-vg="contacto" href="' + esc(mail) + '">' + I('correo', 18) + '<span>Hablemos de su planta</span></a>' : '') +
      (wa ? '<a class="vg-btn verde bloque" data-vg="whatsapp" href="' + esc(wa) + '" target="_blank" rel="noopener">' + I('mensaje', 18) + '<span>Escríbanos por WhatsApp</span></a>' : '') +
      '<button type="button" class="vg-btn tinte bloque" data-vg="compartir">' + I('compartir', 18) + '<span>Compartir con mi equipo</span></button>' +
      (otro ? '<button type="button" class="vg-btn tinte bloque" data-vg="otro-guion">' + I(GUIONES[otro].ic, 18) + '<span>' + esc(GUIONES[otro].ver) + '</span></button>' : '') +
      '<div class="vg-links"><button type="button" class="vg-btn plano peq" data-vg="explorar">Explorar la demostración</button><button type="button" class="vg-btn plano peq" data-vg="repetir">' + I('refrescar', 15) + 'Repetir la visita</button>' +
      '<button type="button" class="vg-btn plano peq" data-vg="demo">' + (S.ls.get('sala') ? 'Volver a la sala' : 'Ir a la portada') + '</button></div>';
  }
  const n1 = (n, uno, varios) => (n === 1 ? uno : varios);
  /* Lo que pasó en la práctica del contratista (contado de S.E) */
  function cifrasContratista() {
    const E = S.E, p = per(), mios = Object.values(E.docs).filter(d => d.owner === EMP || (p && d.owner === p.id));
    const auto = mios.filter(d => d.ocr && d.ocr.motor !== 'sistema').length;
    const rech = mios.filter(d => d.auto && d.auto.veredicto === 'rechazado').length;
    const aprob = mios.filter(d => d.rev && d.rev.decision === 'aprobado').length;
    const acc = p ? (E.accesos || []).filter(a => a.pid === p.id) : [], neg = acc.filter(a => a.tipo === 'N').length, ent = acc.filter(a => a.tipo === 'E').length;
    return { cifras: [
      { n: auto, t: n1(auto, 'documento revisado por la validación automática', 'documentos revisados por la validación automática'), ic: 'rayo', c: '#6B21A8' },
      { n: rech, t: n1(rech, 'regresado al momento, sin esperar a nadie', 'regresados al momento, sin esperar a nadie'), ic: 'mal', c: '#b42828' },
      { n: aprob, t: n1(aprob, 'aprobado por la revisión de AVBA', 'aprobados por la revisión de AVBA'), ic: 'ok', c: '#1f7a2e' },
      neg && ent ? { n: 'Rojo → verde', t: 'el mismo QR en la caseta, cuando su expediente quedó completo', ic: 'barrera', c: '#0B2545' } : { n: neg, t: n1(neg, 'intento negado en la caseta, con su motivo', 'intentos negados en la caseta, con su motivo'), ic: 'barrera', c: '#0B2545' }
    ] };
  }
  const htmlPensando = () => '<div class="vg-pensando" data-vg-pensando><span class="av">LM</span><span>Laura, de AVBA, está revisando</span><span class="vg-puntos"><i></i><i></i><i></i></span></div>';
  /* Mientras «Laura revisa», la tarjeta lo dice (y después enseña el resultado). */
  const tituloDe = p => (bloqueado && p.revisa ? 'AVBA está revisando…' : val(p.titulo) || '');
  const textoDe = p => (bloqueado && p.revisa ? (GU.revisando || 'Laura, de AVBA, revisa con su lista de verificación. En la operación, en el tiempo que se pacte; tú sigues con lo tuyo.') : val(p.texto) || '');
  const ganaDe = p => (bloqueado && p.revisa ? '' : val(p.gana) || '');
  const htmlGana = (g, peq) => (g ? '<div class="vg-gana' + (peq ? ' peq' : '') + '">' + I('escudo', peq ? 14 : 16) + '<span><b>' + esc(GU.ganaEtq) + ':</b> ' + fmt(g) + '</span></div>' : '');
  function confeti() {
    if (reducido) return;
    const c = document.createElement('div'), col = ['#185FA5', '#0B2545', '#4DA3FF', '#1f7a2e', '#d79a17', '#E6F1FB'];
    c.className = 'vg-confeti';
    for (let k = 0; k < 42; k++) {
      const s = document.createElement('i');
      s.style.left = (Math.random() * 100) + '%'; s.style.background = col[k % col.length];
      s.style.animationDelay = (Math.random() * 0.35) + 's';
      s.style.setProperty('--x', ((Math.random() - 0.5) * 220) + 'px'); s.style.setProperty('--r', (Math.random() * 900 - 450) + 'deg');
      c.appendChild(s);
    }
    document.body.appendChild(c);
    setTimeout(() => c.remove(), 2600);
  }
  const vibrar = ms => { try { navigator.vibrate && navigator.vibrate(ms); } catch (e) { /* nada */ } };

  /* ══════════════════ La tarjeta, el velo y las notificaciones ══════════════════ */
  let dom = null, toqueObjetivo = 0, tRuta = 0;
  function montar() {
    if (dom) return;
    const b = k => { const x = document.createElement('div'); x.className = 'vg-b'; x.dataset.b = k; x.hidden = true; return x; };
    dom = { b: ['t', 'r', 'd', 'l'].map(b), aro: document.createElement('div'), toque: document.createElement('div'), hoja: document.createElement('section'), notis: document.createElement('div'), mini: null };
    dom.aro.className = 'vg-aro'; dom.toque.className = 'vg-toque';
    dom.hoja.className = 'vg-hoja'; dom.hoja.hidden = true; dom.hoja.setAttribute('role', 'dialog'); dom.hoja.setAttribute('aria-modal', 'true'); dom.hoja.setAttribute('aria-label', 'Visita guiada');
    dom.notis.className = 'vg-notis'; dom.notis.setAttribute('aria-live', 'polite');
    for (const x of dom.b) { document.body.appendChild(x); x.addEventListener('click', empujar); }
    document.body.append(dom.aro, dom.toque, dom.hoja, dom.notis);
    dom.hoja.addEventListener('click', alTocarHoja);
    requestAnimationFrame(bucle);
    setInterval(vigilar, 160);
    // Lo que se toca dentro de lo resaltado (así un cambio de pantalla que provoca no se toma como «se salió»)
    document.addEventListener('click', ev => { const o = T.activo && T.objetivo(); if (o && ev.target && o.contains(ev.target)) toqueObjetivo = Date.now(); }, true);
    // Si la pantalla cambia por fuera de la visita (un Enter, un enlace), de vuelta a la del paso
    G.addEventListener('hashchange', () => {
      if (!T.activo || minimizado || !est || vistaEspecial) return;
      const p = actual(), r = val(p.ruta);
      if (!r || p.navega || location.hash === r || Date.now() - tRuta < 500 || Date.now() - toqueObjetivo < 1500 || trabajando) return;
      tRuta = Date.now();
      location.hash = r;
    });
    // Dos pestañas: si otra crea una práctica nueva, borra la de ésta; aquí se puede seguir (se vuelve a escribir)
    G.addEventListener('storage', ev => {
      if (!est || !S.practica() || ev.key !== 'rdemo_local_' + S.codigo || ev.newValue !== null || !ev.oldValue) return;
      respaldo = ev.oldValue;
      verOtraPestana();
    });
    // La medición de la validación automática: del toque al veredicto (T.medicion)
    document.addEventListener('click', ev => { const v = ev.target && ev.target.closest && ev.target.closest('.dlg [data-v]'); if (v && est) medida = { t0: performance.now(), tipo: tituloModal() }; }, true);
    document.addEventListener('change', ev => { if (est && ev.target && ev.target.matches && ev.target.matches('.dlg [data-arch]')) medida = { t0: performance.now(), tipo: tituloModal() }; }, true);
  }
  let vistaEspecial = null;            // 'indice' | 'salir' | 'otra' mientras la tarjeta enseña otra cosa
  function alTocarHoja(ev) {
    const b = ev.target.closest('[data-vg]');
    if (!b || b.disabled) return;
    const a = b.dataset.vg;
    if (a === 'sig' || a === 'comenzar') continuar();
    else if (a === 'auto-comenzar') { est.auto = true; guardar(); continuar(); }
    else if (a === 'atras') atras();
    else if (a === 'hazlo') hazlo();
    else if (a === 'min') minimizar();
    else if (a === 'auto') alternarAuto();
    else if (a === 'indice') verIndice();
    else if (a === 'cap') irCapitulo(+b.dataset.c);
    else if (a === 'volver-paso') { vistaEspecial = null; pintarHoja(0); programarAuto(); }
    else if (a === 'salir') verSalir();
    else if (a === 'explorar') explorar();
    else if (a === 'demo') volverDemo();
    else if (a === 'repetir') T.nueva();
    else if (a === 'otro-guion') { const o = otroGuion(); if (o) T.nueva(null, { guion: o }); }
    else if (a === 'compartir') compartir(b);
    else if (a === 'mas') { const c = cont(); if (c) c.scrollBy({ top: c.clientHeight * 0.75, behavior: reducido ? 'auto' : 'smooth' }); }
    else if (a === 'seguir-aqui') seguirAqui();
    else if (a === 'seg') { pararFuturo(); elegirFuturo(+b.dataset.k); }
    // «contacto» y «whatsapp» son enlaces: siguen solos
  }
  async function compartir(b) {
    const s = b.querySelector('span');
    const r = RD.contacto && RD.contacto.compartir ? await RD.contacto.compartir() : 'no';
    if (r === 'cancelado') return;
    const txt = r === 'copiado' ? '✓ Enlace copiado' : r === 'compartido' ? '✓ Compartido' : 'Copie esta dirección: ' + (RD.contacto ? RD.contacto.portada() : '');
    if (r === 'copiado') A.toast('Enlace copiado: compártalo con su equipo', 'ok');
    if (s) { s.textContent = txt; setTimeout(() => { if (s.isConnected) s.textContent = 'Compartir con mi equipo'; }, r === 'no' ? 9000 : 2600); }
  }
  function htmlProgreso() {
    return '<button type="button" class="vg-prog" data-vg="indice" aria-label="Capítulo ' + (actual().c + 1) + ' de ' + CAPS.length + ': ver los capítulos">' + CAPS.map((c, k) => {
      const desde = INICIO[k], hasta = finCap(k);
      const x = hasta <= desde ? (i >= desde ? 1 : 0) : i >= hasta ? 1 : i < desde ? 0 : (i - desde + 1) / (hasta - desde);
      return '<i class="' + (x >= 1 ? 'hecho' : '') + '"><b style="width:' + Math.round(x * 100) + '%"></b></i>';
    }).join('') + '</button>';
  }
  function botonPrincipal(p, peq) {
    const cl = 'vg-btn ' + (peq ? 'peq ' : '');
    if (bloqueado) return '<button type="button" class="' + cl + 'prim" disabled>Un momento…</button>';
    if (hecho && p.accion && !yaEstaba) return '<span class="vg-hecho">' + I('ok', 16) + ' ¡Listo!</span>';
    if (hecho && p.accion) return '<button type="button" class="' + cl + 'prim" data-vg="sig">✓ Ya está · Continuar</button>';
    if (p.accion && p.hazlo) return '<button type="button" class="' + cl + (p.boton ? 'prim' : 'tinte') + '" data-vg="hazlo"' + (trabajando ? ' disabled' : '') + '>' + (trabajando ? 'Haciéndolo…' : esc(p.boton || 'Hazlo por mí')) + '</button>';
    if (p.listo && !hecho) return '';                                       // espera sola (p. ej. mientras se lee el documento)
    return '<button type="button" class="' + cl + 'prim" data-vg="sig">' + esc(p.boton || (i === PASOS.length - 1 ? 'Terminar' : 'Continuar')) + '</button>';
  }
  const capIco = (cap, t) => '<span class="vg-cap-ic" style="--c:' + cap.c + ';--c12:' + tinte(cap.c, 0.12) + '">' + I(cap.ic, t || 14) + '</span>';
  const btnAuto = () => '<button type="button" class="vg-ic-btn' + (est.auto ? ' on' : '') + '" data-vg="auto" aria-label="' + (est.auto ? 'Pausar' : 'Reproducir sola') + '" title="' + (est.auto ? 'Pausar' : 'Reproducir sola') + '">' + I(est.auto ? 'pausa' : 'play', 14) + '</button>';
  const btnSalir = () => '<button type="button" class="vg-ic-btn" data-vg="salir" aria-label="Salir de la visita">' + I('cerrar', 14) + '</button>';
  function htmlTarjeta(p) {
    const cap = CAPS[p.c];
    let pie;
    if (p.botones === 'bienvenida') pie = '<button type="button" class="vg-btn prim bloque" data-vg="comenzar">Comenzar</button><button type="button" class="vg-btn tinte bloque" data-vg="auto-comenzar">' + I('play', 16) + 'Verla en automático</button><button type="button" class="vg-btn plano bloque" data-vg="explorar">' + esc(GU.explorar) + '</button>';
    else if (p.botones === 'cierre' || p.botones === 'fin') pie = pieCierre();
    else pie = (i > 0 && !p.enModal ? '<button type="button" class="vg-btn plano" data-vg="atras">‹ Atrás</button>' : '') + '<span class="vg-esp"></span><span data-vg-prim>' + botonPrincipal(p) + '</span>';
    const portada = p.modo === 'portada';
    return '<button type="button" class="vg-asa" data-vg="min" aria-label="Minimizar la visita"></button>' +
      (portada ? '' : '<div class="vg-cab">' + htmlProgreso() + btnAuto() + btnSalir() + '</div>') +
      '<div class="vg-cont" aria-live="polite">' + (portada ? '' : '<div class="vg-cap">' + capIco(cap) + 'Capítulo ' + (p.c + 1) + ' de ' + CAPS.length + ' · ' + esc(cap.t) + '</div>') +
      '<h3 class="vg-tit">' + fmtTit(tituloDe(p)) + '</h3><div class="vg-txt">' + fmt(textoDe(p)) + '</div><div data-vg-gana>' + htmlGana(ganaDe(p)) + '</div><div class="vg-vis">' + (p.vis ? (val(p.vis) || '') : '') + '</div>' + (bloqueado && p.revisa ? htmlPensando() : '') + '</div>' +
      '<div class="vg-pie' + (portada ? ' vg-pie-portada' : '') + '">' + pie + '</div><div class="vg-reloj" hidden><i></i></div>';
  }
  function htmlGuia(p) {
    const cap = CAPS[p.c];
    return '<div class="vg-g">' + '<span class="vg-g-ic" style="--c:' + cap.c + ';--c12:' + tinte(cap.c, 0.12) + '">' + I(cap.ic, 20) + '</span><div class="vg-g-tx"><b class="vg-tit">' + fmtTit(tituloDe(p)) + '</b><span class="vg-txt">' + fmt(textoDe(p)) + '</span><span data-vg-gana>' + htmlGana(ganaDe(p), true) + '</span></div>' +
      btnSalir() + '</div>' +
      '<div class="vg-g-pie">' + (p.enModal ? '' : '<button type="button" class="vg-ic-btn" data-vg="atras" aria-label="Paso anterior">‹</button>') + htmlProgreso() + '<span data-vg-prim>' + botonPrincipal(p, true) + '</span></div>' +
      '<div class="vg-reloj" hidden><i></i></div>';
  }
  let textos = { t: '', x: '', g: '' };
  const cont = () => (dom ? dom.hoja.querySelector('.vg-cont') : null);
  function pintarHoja(dir) {
    if (!dom || !T.activo || minimizado) return;
    const p = actual(), modo = p.modo || 'tarjeta', antes = dom.hoja.dataset.modo;
    vistaEspecial = null;
    delete dom.hoja.dataset.vista;
    dom.hoja.hidden = false;
    dom.hoja.dataset.modo = modo;
    if (dir || !dom.hoja.dataset.pos) posActual = p.pos || 'abajo';        // al volver a pintar el mismo paso, la tarjeta se queda donde está
    dom.hoja.dataset.pos = modo === 'portada' ? 'abajo' : posActual;
    dom.hoja.innerHTML = modo === 'guia' ? htmlGuia(p) : htmlTarjeta(p);
    textos = { t: tituloDe(p), x: textoDe(p), g: ganaDe(p) };
    if (antes !== modo || dir === 'entra') { dom.hoja.classList.remove('entra'); void dom.hoja.offsetWidth; dom.hoja.classList.add('entra'); }
    else if (dir) { const c = dom.hoja.querySelector('.vg-cont, .vg-g'); if (c) { c.classList.add('anim'); if (dir < 0) c.classList.add('atras'); } }
    const c = cont(); if (c) c.addEventListener('scroll', revisarMas, { passive: true });
    revisarMas();
    seguro(situarNotis);
    if (p.id === 'vence' || p.futuro) iniciarFuturo();
  }
  function pintarBotones() {
    if (!dom || vistaEspecial || minimizado) return;
    const x = dom.hoja.querySelector('[data-vg-prim]');
    if (x) x.innerHTML = botonPrincipal(actual(), actual().modo === 'guia');
    const pen = dom.hoja.querySelector('[data-vg-pensando]');
    if (pen && !bloqueado) pen.remove();
  }
  /* Lo visual que depende de lo que pasó al llegar (sin volver a pintar toda la tarjeta) */
  function refrescarVis() {
    const p = actual(), v = dom && dom.hoja.querySelector('.vg-vis');
    if (!v || !p.vis || p.id === 'vence' || p.futuro) return;
    v.innerHTML = val(p.vis) || '';
  }
  /* Los textos que dependen de la pantalla (p. ej. «Toca … y luego «Correcto».») se ponen al día solos. */
  function refrescarTextos() {
    if (vistaEspecial) return;
    const p = actual(), t = tituloDe(p), x = textoDe(p), g = ganaDe(p);
    if (t === textos.t && x === textos.x && g === textos.g) return;
    textos = { t, x, g };
    const a = dom.hoja.querySelector('.vg-tit'), b = dom.hoja.querySelector('.vg-txt'), c = dom.hoja.querySelector('[data-vg-gana]');
    if (a) a.innerHTML = fmtTit(t);
    if (b) b.innerHTML = fmt(x);
    if (c) c.innerHTML = htmlGana(g, (p.modo || 'tarjeta') === 'guia');
    revisarMas();
  }
  /* «Hay más»: si la tarjeta tiene más de lo que se ve, un degradado y «Desliza para ver más» */
  function revisarMas() {
    if (!dom) return;
    const c = cont(), hay = !!c && c.scrollHeight > c.clientHeight + 4 && c.scrollTop + c.clientHeight < c.scrollHeight - 6;
    dom.hoja.classList.toggle('mas', hay);
    let pild = c && c.querySelector('.vg-mas');
    if (hay && c && !pild) { pild = document.createElement('div'); pild.className = 'vg-mas'; pild.innerHTML = '<button type="button" data-vg="mas">Desliza para ver más <span aria-hidden="true">↓</span></button>'; c.appendChild(pild); }
    else if (!hay && pild) pild.remove();
  }
  function enfocarPrincipal() {
    if (!dom || dom.hoja.hidden) return;
    const b = dom.hoja.querySelector('[data-vg="sig"]:not([disabled]), [data-vg="hazlo"]:not([disabled]), [data-vg="comenzar"], [data-vg="contacto"], [data-vg="volver-paso"], [data-vg="seguir-aqui"]');
    const ae = document.activeElement;
    if (b && !(ae && /INPUT|TEXTAREA|SELECT/.test(ae.tagName) && !dom.hoja.contains(ae))) seguro(() => b.focus({ preventScroll: true }));
  }

  /* ── El velo: resalta lo que hay que ver o tocar; lo demás no se toca ni se enfoca ── */
  let ultimoObjetivo = null, encuadrado = false, posActual = 'abajo', veloPuesto = false;
  const MQ_LADO = (() => { try { return G.matchMedia('(min-width: 1100px), (max-height: 500px) and (orientation: landscape)'); } catch (e) { return null; } })();
  const enLado = () => !!(MQ_LADO && MQ_LADO.matches);          // la tarjeta, panel a la derecha (css/rd-tour.css, la misma regla)
  function resolver(f) { const x = typeof f === 'function' ? seguro(f) : uno(f); return x == null ? [] : (Array.isArray(x) ? x : [x]).filter(visible); }
  function ocultar(el) { el.hidden = true; el.classList.remove('ver'); }
  let resEl = null, tRes = 0, medida = null;
  function bucle() {
    requestAnimationFrame(bucle);
    if (!dom) return;
    seguro(situar);
    // El resultado de la caseta: desde cuándo se ve (las notificaciones lo esperan)
    const r = document.querySelector('.resultado:not(.consultando)');
    if (r !== resEl) { resEl = r; tRes = Date.now(); }
    // La medición del toque al veredicto
    if (medida && !medida.ms && veredicto()) seguro(cerrarMedida);
  }
  function cerrarMedida() {
    const t1 = performance.now(), docs = Object.values(S.E.docs).sort((a, b) => b.subido - a.subido), d = docs[0];
    const m = { tipo: d ? d.tipo : '', nombre: medida.tipo, ms: Math.round(t1 - medida.t0), ocr: !!(d && d.ocr && d.ocr.motor === 'tesseract'), veredicto: veredictoDe(), doc: d ? d.id : '', paso: actual() ? actual().id : '', t: Date.now() };
    medida = null;
    est.medidas = (est.medidas || []).concat([m]).slice(-10); guardar();
  }
  function situar() {
    const p = actual();
    const bs = document.body.style;
    if (!T.activo || minimizado || !p) { dom.b.forEach(ocultar); dom.aro.classList.remove('ver'); dom.toque.classList.remove('ver'); bs.setProperty('--vg-abajo', '0px'); bs.setProperty('--vg-arriba', '0px'); veloPuesto = false; return; }
    const modo = p.modo || 'tarjeta';
    const intruso = A.abiertas().length > 0 && !p.enModal;                  // una ventana que el paso no esperaba (p. ej. «Ver el correo»)
    const lista = !intruso && p.foco ? resolver(p.foco) : [];
    const lleno = modo === 'portada' || vistaEspecial || (!lista.length && modo === 'tarjeta' && p.velo !== false && !intruso);
    const W = innerWidth, H = innerHeight;
    const lado = enLado() && modo !== 'portada' && !vistaEspecial;
    // La página respeta a la tarjeta: los avisos flotantes van arriba de ella y, si va arriba, las ventanas bajan para que se vea su encabezado
    const rh = dom.hoja.hidden ? null : dom.hoja.getBoundingClientRect();
    bs.setProperty('--vg-abajo', (!lado && posActual === 'abajo' && rh ? Math.round(H - rh.top) : 0) + 'px');
    bs.setProperty('--vg-arriba', (!lado && posActual === 'arriba' && rh && modo !== 'portada' && !vistaEspecial ? Math.round(rh.bottom + 8) : 0) + 'px');
    if (lleno) {
      dom.b[0].hidden = false; dom.b[0].classList.add('lleno'); dom.b[0].removeAttribute('style');
      for (let k = 1; k < 4; k++) ocultar(dom.b[k]);
      dom.aro.classList.remove('ver'); dom.toque.classList.remove('ver'); ultimoObjetivo = null; veloPuesto = true;
      return;
    }
    dom.b[0].classList.remove('lleno');
    if (!lista.length || p.velo === false || intruso) { dom.b.forEach(ocultar); dom.aro.classList.remove('ver'); dom.toque.classList.remove('ver'); ultimoObjetivo = null; veloPuesto = false; return; }
    if (lista[0] !== ultimoObjetivo) {
      const nuevo = !ultimoObjetivo || !ultimoObjetivo.isConnected || !(ultimoObjetivo.dataset && lista[0].dataset && JSON.stringify(ultimoObjetivo.dataset) === JSON.stringify(lista[0].dataset));
      ultimoObjetivo = lista[0];
      if (nuevo) { dom.aro.classList.add('mueve'); setTimeout(() => dom.aro.classList.remove('mueve'), 420); }
      if (!encuadrado || nuevo) {
        encuadrado = true;
        // Dos pasadas: la segunda, ya con la tarjeta y la página acomodadas (sin cambiar de lado: sólo desplaza lo que falte)
        const g = GEN, pasar = solo => seguro(() => { if (g !== GEN) return; const l = actual().foco ? resolver(actual().foco) : []; if (l.length) encuadrar(l, solo); });
        setTimeout(() => pasar(false), nuevo ? 60 : 0);
        setTimeout(() => pasar(true), 600);
      }
    }
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (const e of lista) { const r = e.getBoundingClientRect(); x1 = Math.min(x1, r.left); y1 = Math.min(y1, r.top); x2 = Math.max(x2, r.right); y2 = Math.max(y2, r.bottom); }
    const pad = 6;
    x1 = Math.max(3, x1 - pad); y1 = Math.max(3, y1 - pad); x2 = Math.min(W - 3, x2 + pad); y2 = Math.min(H - 3, y2 + pad);
    if (x2 - x1 < 8 || y2 - y1 < 8) { dom.b.forEach(ocultar); dom.aro.classList.remove('ver'); dom.toque.classList.remove('ver'); veloPuesto = false; return; }   // se fue de la pantalla
    veloPuesto = true;
    const w = x2 - x1, h = y2 - y1;
    Object.assign(dom.aro.style, { left: x1 + 'px', top: y1 + 'px', width: w + 'px', height: h + 'px', borderRadius: Math.min(18, Math.max(10, h / 2)) + 'px' });
    dom.aro.classList.add('ver');
    dom.aro.classList.toggle('suave', modo === 'guia');
    const caja = (el, l, t, ww, hh) => { el.hidden = ww <= 0 || hh <= 0; Object.assign(el.style, { left: l + 'px', top: t + 'px', width: Math.max(0, ww) + 'px', height: Math.max(0, hh) + 'px' }); };
    caja(dom.b[0], 0, 0, W, y1); caja(dom.b[1], x2, y1, W - x2, h); caja(dom.b[2], 0, y2, W, H - y2); caja(dom.b[3], 0, y1, x1, h);
    // «Toca aquí»: un anillo hueco en la esquina de abajo a la derecha del botón (no tapa su texto)
    const unBoton = p.accion && !hecho && lista.length === 1 && w * h < W * H * 0.12 && !trabajando;
    if (unBoton) { dom.toque.style.left = (x2 - 6) + 'px'; dom.toque.style.top = (y2 - 4) + 'px'; dom.toque.classList.add('ver'); }
    else dom.toque.classList.remove('ver');
  }
  /* El teclado no se escapa detrás del velo: la barra de arriba y la pantalla quedan «inert», salvo lo resaltado. Con el resultado de
     la caseta a pantalla completa (retener, sin velo) también: lo de atrás no se ve y el foco sólo va a la tarjeta y al resultado. */
  let inertes = [];
  function aplicarInert() {
    const quiero = [];
    const conResultado = () => { const p = actual(); return !!(p && p.retener && $('.resultado')); };
    if (T.activo && !minimizado && dom && !dom.hoja.hidden && (veloPuesto || conResultado())) {
      const p = actual(), objs = vistaEspecial || (p.modo || 'tarjeta') === 'portada' ? [] : resolver(p.foco);
      for (const raiz of [$('header.top'), $('#main')]) {
        if (!raiz) continue;
        const dentro = objs.filter(o => raiz.contains(o));
        if (!dentro.length) { quiero.push(raiz); continue; }
        const camino = new Set();
        for (const o of dentro) for (let n = o; n && n !== raiz; n = n.parentElement) camino.add(n);
        for (const n of camino) if (n.parentElement) for (const h of n.parentElement.children) if (!camino.has(h) && !quiero.includes(h)) quiero.push(h);
      }
    }
    if (quiero.length === inertes.length && quiero.every((x, k) => x === inertes[k] && x.inert)) return;
    const nuevo = new Set(quiero);
    for (const x of inertes) if (!nuevo.has(x)) x.inert = false;
    for (const x of quiero) x.inert = true;
    inertes = quiero;
  }
  /* Acomoda lo resaltado para que la tarjeta no lo tape: decide si la tarjeta va arriba o abajo y desplaza la página o la ventana. */
  function scrollerDe(el) { const d = el.closest('.dlg'); return d || document.scrollingElement || document.documentElement; }
  const fijo = el => !!el.closest('.dlg-pie, .dlg-cab, .top, .resultado') || el.classList.contains('dlg') || getComputedStyle(el).position === 'fixed';
  function encuadrar(lista, soloDesplazar) {
    const p = actual(), el = lista[0];
    if (p.modo === 'portada') return;
    let r = { top: Infinity, bottom: -Infinity };
    for (const e of lista) { const q = e.getBoundingClientRect(); r.top = Math.min(r.top, q.top); r.bottom = Math.max(r.bottom, q.bottom); }
    const H = innerHeight, lado = enLado(), hh = dom.hoja.getBoundingClientRect().height + 22;
    const banda = pos => [pos === 'arriba' ? Math.max(8, hh + 8) : 8, pos === 'arriba' ? H - 8 : H - hh];
    const enDlg = el.closest('.dlg');
    let techo = 8, piso = H - 8;
    if (enDlg) {
      const cab = enDlg.querySelector('.dlg-cab'), pie = enDlg.querySelector('.dlg-pie');
      if (cab && !el.closest('.dlg-cab')) techo = Math.max(techo, cab.getBoundingClientRect().bottom + 6);
      if (pie && !pie.hidden && !el.closest('.dlg-pie')) piso = Math.min(piso, pie.getBoundingClientRect().top - 6);
    } else { const top = $('.top'); if (top && getComputedStyle(top).display !== 'none') techo = Math.max(techo, top.getBoundingClientRect().bottom + 8); }
    const sc = scrollerDe(el), esVentana = sc === document.scrollingElement || sc === document.documentElement;
    const cur = esVentana ? G.scrollY : sc.scrollTop, max = esVentana ? document.documentElement.scrollHeight - H : sc.scrollHeight - sc.clientHeight;
    const movible = !fijo(el);
    const desplazar = delta => {
      if (Math.abs(delta) <= 3) return;
      if (esVentana) G.scrollBy({ top: delta, behavior: reducido ? 'auto' : 'smooth' });
      else sc.scrollBy({ top: delta, behavior: reducido ? 'auto' : 'smooth' });
    };
    // Con la tarjeta de panel a la derecha, lo resaltado tiene todo el alto del lado libre
    if (lado) {
      if (r.top >= techo - 1 && r.bottom <= piso + 1) return;
      const alto = r.bottom - r.top, deseado = alto <= piso - techo ? techo + (piso - techo - alto) / 2 : techo;
      if (movible) desplazar(Math.max(-cur, Math.min(max - cur, r.top - deseado)));
      return;
    }
    const plan = pos => {
      const a = pos === 'arriba' ? Math.max(techo, hh + 8) : techo, b = pos === 'arriba' ? piso : Math.min(piso, H - hh);
      const alto = r.bottom - r.top, libre = b - a;
      const deseado = alto <= libre ? a + (libre - alto) / 2 : a;
      let delta = movible ? r.top - deseado : 0;
      delta = Math.max(-cur, Math.min(max - cur, delta));
      const t = r.top - delta, bt = r.bottom - delta;
      const tapado = Math.max(0, Math.min(bt, H) - Math.max(t, 0)) - Math.max(0, Math.min(bt, b) - Math.max(t, a));
      // Lo de arriba de lo resaltado (su título y su primer renglón) es lo que más importa que se vea
      const cabeza = t >= a - 1 && t + Math.min(alto, 120) <= b + 1;
      return { pos, delta, tapado, cabeza };
    };
    const pref = p.pos || (el.closest('.dlg-pie') ? 'arriba' : 'abajo');
    // Si ya se ve completo y la tarjeta no lo tapa, no se mueve nada (así no brinca cuando la pantalla se vuelve a pintar)
    const [ba, bb] = banda(posActual);
    if (r.top >= Math.max(ba, techo) - 1 && r.bottom <= Math.min(bb, piso) + 1) return;
    // El paso que dice dónde va la tarjeta (p. ej. arriba en el examen: abajo están sus botones) no se cambia
    const op = p.pos ? [plan(p.pos)] : soloDesplazar ? [plan(posActual)] : [plan(pref), plan(pref === 'abajo' ? 'arriba' : 'abajo')];
    // Si no cabe completo, mejor que se vea su cabeza (la tarjeta tapa lo de abajo, no el título)
    const mejor = (x, y) => x.cabeza !== y.cabeza ? (x.cabeza ? x : y) : (x.tapado <= 2 || y.tapado >= x.tapado - 2 ? x : y);
    const elegido = op.length === 1 ? op[0] : mejor(op[0], op[1]);
    if (elegido.pos !== posActual && (p.modo || 'tarjeta') !== 'portada') { posActual = elegido.pos; dom.hoja.dataset.pos = posActual; seguro(situarNotis); }
    desplazar(elegido.delta);
  }
  function empujar() {
    vibrar(8);
    dom.aro.classList.remove('empuja'); void dom.aro.offsetWidth; dom.aro.classList.add('empuja');
    const b = dom.hoja.querySelector('[data-vg="sig"], [data-vg="hazlo"], [data-vg="comenzar"]');
    if (b) { b.classList.remove('late'); void b.offsetWidth; b.classList.add('late'); }
  }

  /* ── Notificaciones: cada aviso sale como en el teléfono, sin tapar lo que se está explicando ──
     · Los del guion (contratista: los de su empresa, «AVBA · Proveedores»; planta: los de la planta, «AVBA · <planta>»).
     · Con el resultado de la caseta a la vista (retener), salen 2 s después de que se ve; con «AVBA está revisando»,
       1.8 s después de que termina (juntas). Lo que preparan los capítulos al saltar no se notifica.
     · En el teléfono, una a la vez («+ N avisos más»); en ≥ 900 px arriba a la derecha (360 px); nunca encima de lo
       resaltado, de la tarjeta ni del resultado: arriba, abajo o en una sola línea, donde no estorbe. */
  let vistos = null, pendientes = [], tNoti = null, callando = false, tDesbloqueo = 0;
  const ICO_NOTI = { ok: 'ok', mal: 'mal', aviso: 'alerta', info: 'info' };
  function avisosNuevos(E) {
    if (!est || !GU) return;
    const mios = E.avisos.filter(a => GU.para.includes(a.para));
    if (!vistos) { vistos = new Set(mios.map(a => a.u)); return; }
    const nuevos = mios.filter(a => !vistos.has(a.u));
    if (!nuevos.length) return;
    nuevos.forEach(a => vistos.add(a.u));
    if (!T.activo || callando) return;
    const p = actual(); if (p && p.notis === false) return;
    pendientes.push(...nuevos);
    programarNotis(600);
  }
  function programarNotis(ms) { clearTimeout(tNoti); tNoti = setTimeout(intentarNotis, ms); }
  /* Cuánto falta para soltarlas (null: todavía no se sabe; se vuelve a revisar) */
  /* Dónde queda la tarjeta (sin contar su animación de entrada: así una notificación no se queda donde la tarjeta va a llegar) */
  function rectHoja() {
    const h = dom.hoja, r = h.getBoundingClientRect(), modo = h.dataset.modo || 'tarjeta';
    if (modo === 'portada' && innerWidth > 560) return r;          // centrada con su propio «transform» (también con el panel de lado)
    const top = h.offsetTop, bottom = top + h.offsetHeight;
    if (enLado() && modo !== 'portada') return { left: h.offsetLeft, right: h.offsetLeft + h.offsetWidth, top, bottom };
    return { left: r.left, right: r.right, top, bottom };
  }
  function esperaNotis() {
    const p = actual(), ahora = Date.now();
    if (!p || minimizado || vistaEspecial || bloqueado || entrando) return null;
    if (p.retener || resEl) { if (!resEl) return ahora - entrada > 9000 ? 0 : null; return Math.max(0, tRes + (p.notiMs || 2000) - ahora); }
    if (p.revisa && tDesbloqueo) return Math.max(0, tDesbloqueo + 1800 - ahora);
    return 0;
  }
  function intentarNotis() {
    if (!pendientes.length) return;
    if (!T.activo) { pendientes = []; return; }
    const w = esperaNotis();
    if (w === null) { programarNotis(250); return; }
    if (w > 0) { programarNotis(w); return; }
    vaciarNotis();
  }
  function vaciarNotis() {
    const l = pendientes.sort((a, b) => a.t - b.t); pendientes = [];
    if (!l.length || !dom) return;
    const chico = innerWidth <= 560;
    if (chico || l.length > 2) {
      const clave = l.find(a => /ya puede ingresar/.test(a.titulo)) || l.find(a => a.tipo === 'mal') || l[l.length - 1];
      notificar(clave, l.length - 1, chico);
    } else l.forEach((a, k) => setTimeout(() => notificar(a, 0, false), k * 650));
  }
  /* Los nombres de las personas y las empresas, en Título (los avisos de la sala los traen en MAYÚSCULAS, como en la credencial) */
  function legible(t) {
    let x = String(t || '');
    if (!/[A-ZÁÉÍÓÚÑ]{3,}\s+[A-ZÁÉÍÓÚÑ]{3,}/.test(x) || !S.E) return x;
    for (const e of Object.values(S.E.empresas)) if (e.razon && x.indexOf(e.razon) >= 0) x = x.split(e.razon).join(RD.empresaVis(e.razon));
    for (const e of Object.values(S.E.empresas)) { const c = D.razonCorta(e.razon); if (c && x.indexOf(c) >= 0) x = x.split(c).join(RD.empresaVis(e.razon)); }
    for (const p of Object.values(S.E.personas)) { const n = D.nombre(p); if (n && x.indexOf(n) >= 0) x = x.split(n).join(RD.nombreVis(n)); }
    return x;
  }
  /* «También por correo» sólo en lo que le llega por correo AL PROVEEDOR (como dicen las tarjetas de su guion): un documento que
     no pasó (la validación automática o la revisión), su habilitación y el intento negado de SU personal. Nunca en lo de la planta
     (entradas, intentos negados, incidencias, el servicio médico): la plataforma real sólo manda por correo los carnets y el
     reporte de incidencias que elige el guardia. Un aviso puede decidirlo él mismo con «correo: true | false». */
  const CORREO_PROV = /^(Documento (no válido|rechazado|con observaciones)|Documentación de la empresa completa|La empresa dejó de estar habilitada|Intento de ingreso negado)/;
  const porCorreo = a => a.correo === true || (a.correo !== false && !!a.para && a.para !== 'planta' && a.para !== 'avba' && CORREO_PROV.test(String(a.titulo || '')));
  /* El servicio médico: en la notificación nunca los valores ni el diagnóstico (eso lo ven el médico y la planta en su tablero) */
  function textoNoti(a) {
    if (!/NO APTO/.test(String(a.titulo || ''))) return legible(a.texto);
    const p = a.ref && S.E ? S.E.personas[a.ref] : null;
    const w = String(a.texto || '').split(' · ')[0].trim().split(/\s+/);
    const quien = p ? nomCorto(p) : RD.nombreVis(w.length >= 3 ? w[0] + ' ' + w[w.length - 2] : w.join(' '));
    return quien + ' · el detalle, sólo en el tablero del servicio médico';
  }
  function notificar(a, mas, sola) {
    if (!dom) return;
    if (sola) [...dom.notis.children].forEach(x => x.remove());
    const n = document.createElement('div');
    n.className = 'vg-noti ' + (a.tipo || 'info');
    const pie = (mas ? '+ ' + mas + (mas === 1 ? ' aviso más' : ' avisos más') : '') + (porCorreo(a) ? (mas ? ' · ' : '') + 'También por correo' : '');
    n.innerHTML = '<img src="' + esc(LOGO) + '" alt=""><div class="cu"><div class="app"><span>' + esc(GU.app()) + '</span><span>ahora</span></div><b><span class="ni">' + I(ICO_NOTI[a.tipo] || 'info', 15) + '</span>' + esc(legible(a.titulo)) + '</b><p>' + esc(textoNoti(a)) + '</p>' +
      (pie ? '<div class="can">' + esc(pie) + '</div>' : '') + '</div>';
    const quitar = () => { if (!n.isConnected) return; n.classList.add('sale'); setTimeout(() => n.remove(), 360); };
    n.onclick = quitar;
    n.__quitar = quitar; n.__t0 = Date.now();
    dom.notis.appendChild(n);
    while (dom.notis.children.length > (innerWidth <= 560 ? 1 : 3)) dom.notis.firstChild.remove();
    seguro(situarNotis);
    seguirNotis();
  }
  // Mientras haya notificaciones, su lugar se revisa en cada cuadro: si algo se mueve (se desliza la ventana, aparece un aviso), se mueven antes de taparlo
  let tSeguir = 0;
  function seguirNotis() {
    if (tSeguir) return;
    const paso = () => { tSeguir = 0; if (!dom || !dom.notis.children.length) return; seguro(situarNotis); tSeguir = requestAnimationFrame(paso); };
    tSeguir = requestAnimationFrame(paso);
  }
  // Una notificación sólo cuenta su tiempo (y vibra) cuando ya se ve: si no hay lugar libre, espera (a lo más 15 s)
  function mostrarNotis(se) {
    const N = dom.notis;
    N.classList.toggle('espera', !se);
    for (const n of [...N.children]) {
      if (se && !n.__visto) { n.__visto = true; vibrar(15); setTimeout(n.__quitar, 5200); }
      else if (!se && !n.__visto && Date.now() - n.__t0 > 15000) n.remove();
    }
  }
  const area = (a, b) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  function situarNotis() {
    const N = dom.notis;
    if (!N.children.length) return;
    const W = innerWidth, H = innerHeight, p = actual() || {}, modo = p.modo || 'tarjeta';
    const hojaVis = T.activo && !minimizado && !dom.hoja.hidden, rh = hojaVis ? rectHoja() : null;
    const lado = !!rh && enLado() && modo !== 'portada' && !vistaEspecial;
    let w, left;
    if (lado) { const libre = rh.left - 14; w = Math.max(240, Math.min(360, libre - 14)); left = libre - w; }
    else if (W >= 900) { w = 360; left = W - 14 - w; }
    else { w = Math.min(420, W - 16); left = (W - w) / 2; }
    N.style.left = left + 'px'; N.style.width = w + 'px'; N.style.transform = 'none';
    // Lo que no se tapa: la tarjeta, lo resaltado (sobre todo su parte de arriba) y lo principal del resultado de la caseta
    const prot = [];
    if (rh) prot.push({ r: rh, peso: 4 });
    if (T.activo && p.foco) for (const e of resolver(p.foco)) { const q = e.getBoundingClientRect(); prot.push({ r: q, peso: 1 }); prot.push({ r: { left: q.left, right: q.right, top: q.top, bottom: Math.min(q.bottom, q.top + 64) }, peso: 10 }); }
    if (resEl && resEl.isConnected) for (const e of resEl.querySelectorAll('.ico, .grande, .quien, .motivos')) prot.push({ r: e.getBoundingClientRect(), peso: 6 });
    const arriba0 = rh && !lado && modo !== 'portada' && posActual === 'arriba' ? rh.bottom + 8 : 8;
    const abajo0 = rh && !lado && modo !== 'portada' && posActual === 'abajo' ? rh.top - 8 : H - 12;
    let mejor = null;
    for (const compacta of [false, true]) {
      N.classList.toggle('compacta', compacta);
      const h = N.offsetHeight;
      for (const lugar of ['arriba', 'abajo']) {
        const top = lugar === 'arriba' ? arriba0 : abajo0 - h, caja = { left, right: left + w, top, bottom: top + h };
        let costo = top < 0 || top + h > H ? 1e9 : 0;
        for (const x of prot) costo += area(caja, x.r) * x.peso;
        if (!mejor || costo < mejor.costo) mejor = { costo, top, compacta, lugar };
        if (!costo) break;
      }
      if (!mejor.costo) break;
    }
    N.classList.toggle('compacta', mejor.compacta);
    N.classList.toggle('abajo', mejor.lugar === 'abajo');
    // Lejos de la orilla de la pantalla, la notificación aparece en su lugar (no se desliza por encima de la tarjeta)
    mostrarNotis(!mejor.costo);
    N.classList.toggle('enmedio', mejor.lugar === 'arriba' ? mejor.top > 30 : mejor.top + N.offsetHeight < H - 30);
    N.style.top = Math.round(mejor.top) + 'px';
  }

  /* ══════════════════ El motor de la visita ══════════════════ */
  let tPaso = 0;
  /* Los avisos de la página (A.toast: «Incidencia guardada…») durante la visita: la visita ya avisa con su propia notificación.
     Al cambiar de paso se quitan, y uno que tape lo resaltado se quita al momento. */
  function quitarToasts(soloSobre) {
    const l = [...document.querySelectorAll('#toasts .toast')];
    if (!l.length) return;
    for (const t of l) {
      if (soloSobre) { const r = t.getBoundingClientRect(); if (!soloSobre.some(q => area(r, q) > 0)) continue; }
      t.remove();
    }
  }
  let i = 0, GEN = 0, hecho = false, yaEstaba = false, bloqueado = false, trabajando = false, entrando = false, minimizado = false, entrada = 0, tAuto = null, tAutoMas = null, tAvance = null;
  const actual = () => PASOS[i];
  async function ir(n, dir) {
    dir = dir || 1;
    const g = ++GEN;
    clearTimeout(tAuto); clearTimeout(tAutoMas); clearTimeout(tAvance); relojParar(); pararFuturo();
    const ant = PASOS[i];
    if (ant && ant.alSalir && n !== i) seguro(ant.alSalir);
    let k = Math.max(0, Math.min(PASOS.length - 1, n));
    while (PASOS[k].omitir && seguro(PASOS[k].omitir) && k + dir >= 0 && k + dir < PASOS.length) k += dir;
    i = k;
    est.i = i; est.max = Math.max(est.max || 0, i); guardar();
    const p = actual();
    hecho = false; yaEstaba = false; bloqueado = false; trabajando = false; entrando = true; encuadrado = false; ultimoObjetivo = null; entrada = Date.now(); tDesbloqueo = 0;
    $$('.zoom').forEach(z => z.remove());
    quitarToasts();                                                      // los avisos de la página del paso anterior no tapan lo del nuevo
    if (!p.enModal) cerrarModales();
    const r = val(p.ruta);
    if (r && location.hash !== r) { tRuta = Date.now(); location.hash = r; }
    pintarHoja(dir);
    await cuadros(2); await espera(40);
    if (g !== GEN) return;
    yaEstaba = !!(p.listo && seguro(p.listo));
    hecho = yaEstaba;
    if (p.alEntrar) {
      // Sólo los pasos que dicen «AVBA está revisando» vuelven a pintar la tarjeta; los demás sólo cambian sus botones
      // (así un toque en la tarjeta nunca se pierde mientras se pinta: la tarjeta del final ya no se pinta dos veces).
      bloqueado = true;
      if (p.revisa) pintarHoja(0); else pintarBotones();
      try { await p.alEntrar(g); } catch (e) { console.error(e); }
      if (g !== GEN) return;
      bloqueado = false; tDesbloqueo = Date.now();
      if (p.revisa) pintarHoja(0); else { pintarBotones(); refrescarVis(); refrescarTextos(); }
      encuadrado = false; ultimoObjetivo = null;
    }
    entrando = false;
    // Si al llegar hacia adelante ya estaba hecho (quien presenta tocó rápido), sigue solo; «Ya está · Continuar» sólo al regresar
    if (yaEstaba && p.accion && dir > 0) { yaEstaba = false; completar(300); return; }
    pintarBotones();
    enfocarPrincipal();
    programarAuto();
  }
  /* Un doble toque en «Continuar» (o «Atrás») no se salta un paso: el segundo toque llega cuando la tarjeta nueva apenas se
     pintó (si la ruta no cambia, en ~80 ms ya no está «entrando»). Se cuenta desde el toque que cambió de paso: el primer toque
     después de abrir o de avanzar solo nunca se pierde. */
  const DOBLE_MS = 600;
  const recien = () => Date.now() - tPaso < DOBLE_MS;
  function continuar() {
    const p = actual();
    if (bloqueado || entrando || recien()) return;
    if (p.accion && !hecho) { hazlo(); return; }
    tPaso = Date.now();
    if (i < PASOS.length - 1) ir(i + 1, 1);
    else explorar();
  }
  function atras() { if (i > 0 && !entrando && !recien()) { tPaso = Date.now(); ir(i - 1, -1); } }
  async function hazlo() {
    const p = actual();
    if (!p.hazlo || bloqueado || trabajando || hecho || entrando) return;
    const g = GEN;
    trabajando = true; pintarBotones();
    haciendo = Date.now();
    try { await p.hazlo(g); } catch (e) { console.error(e); }
    haciendo = Date.now();
    if (g !== GEN) return;
    trabajando = false; pintarBotones();
  }
  function completar(ms) {
    const g = GEN;
    hecho = true; trabajando = false;
    vibrar(12);
    pintarBotones();
    clearTimeout(tAvance);
    tAvance = setTimeout(() => { if (g === GEN) ir(i + 1, 1); }, ms != null ? ms : reducido ? 250 : 700);
  }
  function vigilar() {
    if (!dom || !est) return;
    seguro(aplicarInert);
    if (!T.activo || minimizado) return;
    const p = actual();
    seguro(refrescarTextos);
    seguro(situarNotis);
    seguro(revisarMas);
    if (p.foco && document.querySelector('#toasts .toast')) seguro(() => quitarToasts(resolver(p.foco).map(e => e.getBoundingClientRect())));
    if (bloqueado || entrando) return;
    if (p.listo && !hecho) {
      if (seguro(p.listo)) { if (!yaEstaba) completar(); else { hecho = true; pintarBotones(); programarAuto(); } return; }
    }
    // Se cerró la ventana a medio camino (p. ej. «Cancelar»): de vuelta al principio de esa parte
    if (p.enModal && !hecho && !hayModal(p.enModal) && Date.now() - entrada > 500) ir(idx(p.volver || PASOS[Math.max(0, i - 1)].id), 1);
  }

  /* ── Automático: lee el tiempo justo, hace cada acción y sigue sola ── */
  function lectura(p) { const n = ((val(p.titulo) || '') + ' ' + (val(p.texto) || '') + ' ' + (val(p.gana) || '')).split(/\s+/).length; return Math.min(11500, Math.max(4200, 2200 + n * 240)); }
  function programarAuto() {
    clearTimeout(tAuto); clearTimeout(tAutoMas); relojParar();
    if (!est || !est.auto || !T.activo || minimizado || bloqueado || vistaEspecial) return;
    const p = actual(), f = Math.max(1, +T.ritmo || 1);                  // T.ritmo: las pruebas la ven completa en menos tiempo
    if (p.final) return;
    if (p.accion && !hecho) { const ms = (p.msAccion || 1600) / f; relojCorrer(ms); tAuto = setTimeout(hazlo, ms); return; }
    if (p.listo && !hecho) return;                                       // espera a que termine (avanza solo)
    // Si la tarjeta tiene más de lo que se ve, a medio tiempo se desliza sola para enseñarlo
    const c = cont(), hay = !!c && c.scrollHeight > c.clientHeight + 4;
    const ms = ((p.msAuto || lectura(p)) * ((GU && GU.pausa) || 1) + (hay ? 1800 : 0)) / f;   // GU.pausa: la de la planta se presenta con más calma
    relojCorrer(ms);
    if (hay) tAutoMas = setTimeout(() => { const x = cont(); if (x) x.scrollTo({ top: x.scrollHeight, behavior: reducido ? 'auto' : 'smooth' }); }, ms * 0.5);
    tAuto = setTimeout(continuar, ms);
  }
  function relojCorrer(ms) {
    const r = dom && dom.hoja.querySelector('.vg-reloj'); if (!r) return;
    const b = r.querySelector('i');
    r.hidden = false; b.style.transition = 'none'; b.style.width = '0';
    void b.offsetWidth; b.style.transition = 'width ' + ms + 'ms linear'; b.style.width = '100%';
  }
  function relojParar() { const r = dom && dom.hoja.querySelector('.vg-reloj'); if (r) r.hidden = true; }
  function alternarAuto() {
    est.auto = !est.auto; guardar();
    const b = dom.hoja.querySelector('[data-vg="auto"]');
    if (b) b.outerHTML = btnAuto();
    if (est.auto) programarAuto(); else { clearTimeout(tAuto); clearTimeout(tAutoMas); relojParar(); }
    if (actual().id === 'vence' || actual().futuro) iniciarFuturo();
  }
  function iniciarFuturo() {
    pararFuturo(); futuroK = 0;
    if (!est.auto) return;
    tFuturo = setInterval(() => { const n = futuroOps().length; elegirFuturo((futuroK + 1) % n); }, 2600 / Math.max(1, +T.ritmo || 1));
  }
  function pararFuturo() { clearInterval(tFuturo); tFuturo = null; }

  /* ── El índice de capítulos, la salida y la otra pestaña ── */
  function vistaEn(nombre, html) {
    clearTimeout(tAuto); clearTimeout(tAutoMas); relojParar(); pararFuturo();
    vistaEspecial = nombre;
    dom.hoja.hidden = false;
    dom.hoja.dataset.modo = 'tarjeta'; dom.hoja.dataset.vista = nombre;
    dom.hoja.innerHTML = html;
    revisarMas();
    enfocarPrincipal();
  }
  function verIndice() {
    const hechoHasta = est.max || 0;
    vistaEn('indice', '<button type="button" class="vg-asa" data-vg="min" aria-label="Minimizar la visita"></button><div class="vg-cont anim"><h3 class="vg-tit">Capítulos</h3><div class="vg-txt">' + (GU.clave === 'planta' ? 'Toque uno para ir directo: la práctica se prepara para que tenga sentido.' : 'Toca uno para ir directo: la práctica se prepara para que tenga sentido.') + '</div>' +
      '<ul class="vg-indice">' + CAPS.map((c, k) => {
        const hasta = finCap(k), act = i >= INICIO[k] && i < hasta, ok = hechoHasta >= hasta - 1 && !act;
        return '<li><button type="button" data-vg="cap" data-c="' + k + '" class="' + (act ? 'act-fila' : '') + '">' + icoCaja(c.ic, c.c, 18, 'peq') + '<span>' + (k + 1) + '. ' + esc(c.t) + '<small>' + RD.plural(Math.max(0, hasta - INICIO[k]), 'paso') + '</small></span><span class="est ' + (act ? 'act' : ok ? 'ok' : 'no') + '">' + (act ? 'Aquí' : ok ? '✓' : '') + '</span></button></li>';
      }).join('') + '</ul></div><div class="vg-pie"><button type="button" class="vg-btn plano" data-vg="volver-paso">‹ Volver al paso</button><span class="vg-esp"></span></div>');
  }
  function irCapitulo(k) {
    vistaEspecial = null;
    cerrarModales(); quitarResultado();
    const c = CAPS[k];
    // Lo que se prepara no se notifica (sería un montón de avisos de golpe)
    callando = true;
    try { if (c && c.prep) seguro(c.prep); } finally { callando = false; }
    seguro(() => { for (const a of S.E.avisos) if (GU.para.includes(a.para)) vistos.add(a.u); });
    pendientes = [];
    ir(INICIO[k] != null ? INICIO[k] : 0, 1);
  }
  function verSalir() {
    vistaEn('salir', '<button type="button" class="vg-asa" data-vg="min" aria-label="Minimizar la visita"></button><div class="vg-cont anim"><h3 class="vg-tit">¿Salir de la visita guiada?</h3><div class="vg-txt">' + (GU.clave === 'planta' ? 'Puede retomarla cuando quiera con el botón «Visita guiada».' : 'Puedes retomarla cuando quieras con el botón «Visita guiada».') + '</div>' +
      '<div class="vg-opciones"><button type="button" class="vg-btn prim bloque" data-vg="volver-paso">Seguir con la visita</button><button type="button" class="vg-btn tinte bloque" data-vg="explorar">' + (GU.clave === 'planta' ? 'Explorar la demostración por mi cuenta' : 'Explorar la práctica por mi cuenta') + '</button><button type="button" class="vg-btn plano bloque" data-vg="demo">Volver a la demostración</button></div></div>');
  }
  let respaldo = null;
  function verOtraPestana() {
    if (!dom) return;
    if (minimizado || !T.activo) { quitarMini(); minimizado = false; T.activo = true; est.fuera = false; est.min = false; guardar(); document.body.classList.add('vg-on'); }
    vistaEn('otra', '<div class="vg-cont anim"><h3 class="vg-tit">Abrió la visita en otra pestaña</h3><div class="vg-txt">La otra pestaña empezó una práctica nueva. En ésta puede seguir donde iba.</div>' +
      '<div class="vg-opciones"><button type="button" class="vg-btn prim bloque" data-vg="seguir-aqui">Seguir aquí</button><button type="button" class="vg-btn plano bloque" data-vg="demo">Cerrar</button></div></div>');
  }
  function seguirAqui() {
    if (respaldo) { try { localStorage.setItem('rdemo_local_' + S.codigo, respaldo); } catch (e) { /* nada */ } respaldo = null; }
    vistaEspecial = null;
    pintarHoja(0); pintarBotones(); programarAuto();
  }
  function explorar() {
    clearTimeout(tAuto); clearTimeout(tAutoMas); clearTimeout(tAvance); relojParar(); pararFuturo(); quitarResultado();
    T.activo = false; est.fuera = true; est.auto = false; guardar();
    document.body.classList.remove('vg-on');
    dom.hoja.hidden = true;
    situar(); aplicarInert();
    mostrarMini();
    RD.pintar();
  }
  function volverDemo() {
    memoria.quitar();
    const c = S.ls.get('sala');
    location.href = c ? 'app.html?sala=' + encodeURIComponent(c) + '#/' : 'index.html';
  }
  function minimizar() {
    if (!dom) return;
    clearTimeout(tAuto); clearTimeout(tAutoMas); relojParar(); pararFuturo();
    minimizado = true; est.min = true; guardar();
    dom.hoja.hidden = true;
    situar(); aplicarInert();
    mostrarMini();
  }
  function expandir() {
    if (!S.practica()) return;
    quitarMini();
    if (!T.activo) { T.activo = true; est.fuera = false; document.body.classList.add('vg-on'); }
    minimizado = false; est.min = false; guardar();
    RD.pintar();
    let k = i; const p = PASOS[k];
    if (p && p.enModal && !hayModal(p.enModal)) k = idx(p.volver || PASOS[0].id);
    // ya la había terminado: vuelve el final (Explorar, Repetir con una práctica nueva o Volver a la demostración)
    dom.hoja.removeAttribute('data-modo');                              // que vuelva a subir con su animación
    ir(k, 1);
  }
  function mostrarMini() {
    quitarMini();
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'vg-mini'; b.setAttribute('data-vg-retomar', '');
    const p = actual(), retomar = !T.activo;
    b.innerHTML = '<span class="p">' + I('play', 14) + '</span><span>' + (retomar ? 'Retomar la visita guiada' : 'Visita guiada') + '<small>' + (retomar ? 'Capítulo ' + (p.c + 1) + ' de ' + CAPS.length : 'Paso ' + (i + 1) + ' de ' + PASOS.length + ' · toca para seguir') + '</small></span>';
    document.body.appendChild(b);
    dom.mini = b;
  }
  function quitarMini() { if (dom && dom.mini) { dom.mini.remove(); dom.mini = null; } }

  /* ══════════════════ Arranque y lo que ven las demás piezas ══════════════════ */
  T.arrancar = function () {
    if (!S.practica()) return;
    const params = new URLSearchParams(location.search);
    const g = memoria.leer();
    const nueva = !(g && g.sala === S.codigo);
    est = nueva ? { sala: S.codigo, guion: guionDe(params.get('guion')), i: 0, max: 0, pid: null, auto: false, min: false, fuera: params.get('tour') !== '1', medidas: [], desde: Date.now() } : g;
    if (!est.guion) est.guion = guionDe(params.get('guion'));
    usarGuion(est.guion);
    i = Math.max(0, Math.min(PASOS.length - 1, est.i || 0));
    guardar();
    // El capítulo pedido (&cap=…) se usa una vez: se quita de la dirección (al recargar sigue donde iba)
    const cap = params.get('cap');
    if (cap) { params.delete('cap'); seguro(() => history.replaceState(null, '', location.pathname + '?' + params.toString() + location.hash)); }
    montar();
    S.alCambiar(E => avisosNuevos(E));
    avisosNuevos(S.E);
    if (est.fuera) { mostrarMini(); return; }
    T.activo = true;
    document.body.classList.add('vg-on');
    RD.pintar();
    // El lector de documentos (~5 MB la primera vez), listo desde el principio para cuando se suba algo
    if (RD.OCR && RD.OCR.soportado && RD.OCR.soportado()) seguro(() => RD.OCR.preparar().catch(() => {}));
    const kc = nueva && cap ? CAPS.findIndex(c => c.k === cap) : -1;
    if (kc >= 0) { irCapitulo(kc); return; }
    const p = PASOS[i];
    if (p.enModal) i = idx(p.volver || PASOS[0].id);
    if (est.min) { minimizado = true; mostrarMini(); return; }
    ir(i, 1);
  };
  /* Otra visita desde cero (una práctica nueva): Repetir, el otro guion */
  T.nueva = function (planta, o) {
    o = o || {};
    memoria.quitar();
    const g = o.guion || (est && est.guion) || '';
    location.href = 'app.html?tour=nueva&planta=' + encodeURIComponent(planta || (S.E && S.E.planta.nombre) || '') + (g ? '&guion=' + encodeURIComponent(g) : '') + (o.cap ? '&cap=' + encodeURIComponent(o.cap) : '');
  };
  T.guionDe = guionDe;                                 // el guion válido (o el principal)
  T.principal = principal;
  T.rutaInicial = x => GUIONES[guionDe(x)].ruta0;
  T.guion = () => (GU ? GU.clave : '');
  T.guiones = () => Object.keys(GUIONES).map(k => ({ clave: k, titulo: GUIONES[k].titulo, listo: GUIONES[k].listo, capitulos: GUIONES[k].CAPS.map(c => c.k) }));
  T.retener = () => T.activo && !!(actual() && actual().retener);
  // ocrReal: el OCR de verdad sólo si el lector ya está listo en este equipo (con red lenta se usa la muestra, sin decir tiempo)
  T.rapido = () => { const p = actual(); if (!T.activo || !p) return false; if (T.forzarRapido) return true; if (p.ocrReal) return !(RD.OCR && RD.OCR.listo && RD.OCR.listo()); return !!(est && est.auto) || Date.now() - haciendo < 2500 || !!p.rapido; };
  /* La tarjeta todavía entra (sube desde abajo o llega de lado, ~0.5 s): no está lista para un toque —su botón todavía se mueve o, en la
     laptop, sigue fuera de la pantalla—. */
  const entraAnim = () => !!(dom && dom.hoja.getAnimations && dom.hoja.getAnimations().some(a => a.playState === 'running' && /^vg-(sube|entra)/.test(a.animationName || '')));
  T.listo = () => !!est && T.activo && !minimizado && !bloqueado && !trabajando && !entrando && !vistaEspecial && !recien() && !entraAnim();
  T.paso = () => { const p = actual(); return est && p ? { i, id: p.id, c: p.c, total: PASOS.length, guion: GU.clave, accion: !!p.accion, hecho, bloqueado, trabajando, listo: T.listo(), modo: p.modo || 'tarjeta', pos: posActual, lado: enLado() && (p.modo || 'tarjeta') !== 'portada', minimizado, activo: T.activo, especial: vistaEspecial } : null; };
  T.objetivo = () => { const p = actual(); return p && p.foco ? (resolver(p.foco)[0] || null) : null; };
  T.ids = () => PASOS.map(p => p.id);
  T.capitulos = () => CAPS.map((c, k) => ({ k: c.k, t: c.t, desde: INICIO[k] }));
  /* La validación automática medida de verdad: del toque (o de elegir el archivo) al veredicto en la pantalla.
     { tipo, nombre, ms, ocr (true sólo si leyó el OCR de verdad), veredicto, doc, paso }. Sin OCR de verdad no hay tiempo que decir. */
  T.medicion = tipo => { const l = (est && est.medidas) || []; for (let k = l.length - 1; k >= 0; k--) if (!tipo || l[k].tipo === tipo) return l[k]; return null; };
  T.segundos = m => (m && m.ocr && m.ms > 0 ? (m.ms / 1000).toFixed(1) + ' s' : '');
  T.cierre = visCierre;
  T.siguiente = continuar; T.atras = atras; T.hazlo = hazlo; T.capitulo = irCapitulo; T.minimizar = minimizar; T.expandir = expandir; T.salir = explorar;
  T.persona = () => pid();

  document.addEventListener('click', ev => {
    const x = ev.target.closest('[data-vg-retomar]');
    if (!x || !S.practica()) return;
    ev.preventDefault();
    expandir();
  });
  G.addEventListener('keydown', ev => {
    if (!T.activo || minimizado || !dom) return;
    if (ev.key === 'Escape') { ev.stopPropagation(); ev.preventDefault(); minimizar(); return; }
    const ae = document.activeElement;
    if (ae && /INPUT|TEXTAREA|SELECT/.test(ae.tagName)) return;
    if (ev.key === 'ArrowRight' && !vistaEspecial) { const p = actual(); if (!p.accion || hecho) { ev.preventDefault(); continuar(); } }
    else if (ev.key === 'ArrowLeft' && !vistaEspecial && !actual().enModal) { ev.preventDefault(); atras(); }
  }, true);
})(window);
