/* ══════════════════════════════════════════════════════════════
   AVBA · Demo de revisión documental — LA VISITA GUIADA

   Pedido del usuario: «una visita guiada interactiva… desde que un proveedor
   se da de alta… hasta el final de su trayectoria. Una manera de explicarle
   al cliente qué es lo que tiene que hacer, cuáles son las alertas que salen,
   cómo lo puede solucionar y cómo darle agilidad a su proceso… muy visual…
   los colores de AVBA… súper elegante… algo similar al iOS… y no sea fácil
   perdernos en el sitio».

   · Corre en una sala de PRÁCTICA (js/rd-sala.js, «VG…»): sólo en este equipo,
     no cambia ninguna demostración. Se abre con app.html?tour=nueva.
   · Usa las pantallas de verdad: resalta lo que hay que tocar (lo demás se
     atenúa y no se puede tocar), una tarjeta como las del iPhone explica cada
     paso y «Hazlo por mí» lo hace solo. Lo que haría AVBA en otro equipo (la
     revisora aprueba, pide corregir) lo simula la visita, y cada aviso que le
     llega al proveedor sale como una notificación del teléfono.
   · 9 capítulos; el índice salta a cualquiera (prepara la práctica para que
     tenga sentido); «Verla en automático» la reproduce sola; se recuerda en
     qué paso iba (sessionStorage «rdemo_vg») y se puede minimizar y retomar.
   ══════════════════════════════════════════════════════════════ */
(function (G) {
  'use strict';
  const RD = G.RD;
  const { V, M, D, S, A } = RD;
  const esc = A.esc, $ = A.$, $$ = A.$$;
  const EMP = 'E4';                                   // el proveedor nuevo de los datos de arranque: AVBA ya lo dio de alta
  const T = RD.TOUR = { activo: false };
  const LOGO = S.BASE + '../../assets/logos/avba.png';
  const reducido = (() => { try { return G.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; } })();
  const espera = ms => new Promise(r => setTimeout(r, ms));
  const cuadros = n => new Promise(r => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
  const seguro = f => { try { return f(); } catch (e) { return null; } };
  const val = x => (typeof x === 'function' ? seguro(x) : x);
  const fmt = t => esc(t || '').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');

  /* ── Lo que se recuerda de la visita (por pestaña) ── */
  const CLAVE = 'rdemo_vg';
  const memoria = {
    leer() { try { return JSON.parse(sessionStorage.getItem(CLAVE) || 'null'); } catch (e) { return null; } },
    poner(v) { try { sessionStorage.setItem(CLAVE, JSON.stringify(v)); } catch (e) { /* nada */ } },
    quitar() { try { sessionStorage.removeItem(CLAVE); } catch (e) { /* nada */ } }
  };
  let est = null;                                     // { sala, i, max, pid, auto, min, fuera }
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
  /* Al saltar a un capítulo, la práctica queda como si se hubieran hecho los anteriores. */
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
  const CORTO = { SUA: 'el pago del SUA de tu empresa (ya con esta persona)', CURP: 'su CURP', IMSS: 'su alta en el IMSS', MEDICO: 'su certificado médico', INE: 'su INE', LICENCIA: 'su licencia de conducir' };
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
    haciendo = Date.now();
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

  /* ══════════════════ Capítulos y pasos ══════════════════ */
  const CAPS = [
    { t: 'La invitación', ic: '✉️', c: '#185FA5' },
    { t: 'Tu portal', ic: '🏢', c: '#0C447C' },
    { t: 'Validación automática', ic: '⚡', c: '#6B21A8' },
    { t: 'Alertas y correcciones', ic: '🔔', c: '#C27C0E', prep: () => LOGROS.sat() },
    { t: 'Tu personal', ic: '👷', c: '#2F6B1E', prep: () => LOGROS.empresa() },
    { t: 'La caseta te avisa', ic: '🚧', c: '#A32D2D', prep: () => LOGROS.persona() },
    { t: 'Su expediente', ic: '🗂️', c: '#185FA5', prep: () => LOGROS.persona() },
    { t: 'Acceso permitido', ic: '✅', c: '#2F6B1E', prep: () => LOGROS.expediente() },
    { t: 'Mantente al día', ic: '📅', c: '#0B2545', prep: () => LOGROS.expediente() }
  ];
  const leerQrDe = async g => {
    RD.estado.modoCaseta = 'E';
    RD.pintar();
    await espera(450);
    if (g !== GEN || !per()) return;
    $$('.resultado').forEach(r => r.remove());
    await RD.leerQr(A.urlGafete(per()));
  };
  const quitarResultado = () => $$('.resultado').forEach(r => r.remove());

  /* Cada paso: c (capítulo), modo (tarjeta | guia | portada), ruta, foco (qué se resalta), accion (el usuario lo hace; listo dice
     cuándo), hazlo («Hazlo por mí»), alEntrar (lo que pasa solo al llegar), omitir (ya no aplica: se salta), enModal/volver (si se
     cierra esa ventana a medio camino, de vuelta a «volver»), velo (false: sin atenuar), revisa (muestra «Laura está revisando…»). */
  const PASOS = [
    /* ── 1. La invitación ── */
    { id: 'bienvenida', c: 0, modo: 'portada', ruta: rutaEmp(), botones: 'bienvenida', titulo: 'El camino del proveedor',
      texto: 'Un recorrido de unos 6 minutos, como si fueras el proveedor: desde que AVBA te da de alta hasta que tu personal entra a la planta con su QR.', vis: visBienvenida },
    { id: 'correo', c: 0, ruta: rutaEmp(), boton: 'Abrir mi portal', titulo: 'Todo empieza con un correo',
      texto: 'AVBA ya te dio de alta: no llenas ninguna solicitud. Te llega la invitación por correo y por WhatsApp con el enlace a tu portal.', vis: visCorreo },
    /* ── 2. Tu portal ── */
    { id: 'semaforo', c: 1, ruta: rutaEmp(), foco: '.estatus', titulo: 'Tu semáforo',
      texto: () => (D.estadoEmpresa(S.E, emp()).codigo === 'ok' ? 'Verde: tu empresa está habilitada y tu personal con todo en orden puede entrar. Si algo falta o se vence, aquí mismo lo dice.'
        : 'Rojo: tu empresa todavía no está habilitada y nadie de tu personal puede entrar. Aquí mismo dice qué falta. Cuando todo esté aprobado, se pone en verde solo.') },
    { id: 'numeros', c: 1, ruta: rutaEmp(), foco: '.kpis', titulo: 'Tu avance, de un vistazo',
      texto: 'Documentos aprobados, personas que ya pueden entrar, lo que está en revisión y tus avisos sin leer. Se actualiza en tiempo real: ya no tienes que llamar para saber cómo vas.' },
    { id: 'pestanas', c: 1, ruta: rutaEmp(), foco: '.tabs', titulo: 'Todo en un solo lugar',
      texto: 'Los documentos de tu empresa, tu personal, tus subcontratistas, los QR de acceso y tus avisos. Empecemos por los documentos de tu empresa.' },
    /* ── 3. Validación automática ── */
    { id: 'docs-lista', c: 2, ruta: rutaEmp('empresa'), foco: () => cardDe('[data-k^="req-E4-"]'), titulo: 'Lo que te pide AVBA',
      texto: 'Seis documentos de tu empresa. Cada uno pasa por 4 fases; son las rayitas de colores de cada renglón:', vis: visFases },
    { id: 'sat-subir', c: 2, modo: 'guia', accion: true, ruta: rutaEmp('empresa'), omitir: omitirSat, foco: '[data-subir="empresa|E4|OPINION_SAT"]',
      titulo: 'Sube tu opinión del SAT', texto: 'Primero una con un error común, para que veas cómo te ayuda el sistema. Toca «⬆ Subir».',
      listo: () => hayModal(MOD_SAT), hazlo: () => tocar(uno('[data-subir="empresa|E4|OPINION_SAT"]')) },
    { id: 'sat-muestra', c: 2, modo: 'guia', accion: true, enModal: MOD_SAT, volver: 'sat-subir', omitir: omitirSat, foco: '.dlg [data-muestras]',
      titulo: 'Elige el archivo', texto: 'En tu día a día tomas una foto o eliges el PDF. Aquí usamos documentos de muestra: toca «Documento de muestra».',
      listo: () => !!uno('.dlg [data-var]'), hazlo: () => tocar(uno('.dlg [data-muestras]')) },
    { id: 'sat-negativa', c: 2, modo: 'guia', accion: true, enModal: MOD_SAT, volver: 'sat-subir', omitir: omitirSat, foco: focoMuestra('negativo'),
      titulo: 'Elige la «Opinión NEGATIVA»', texto: 'Es el error más común: la opinión sale negativa (hay adeudos) y nadie lo nota hasta días después.',
      listo: procesando, hazlo: hazMuestra('negativo') },
    { id: 'sat-leyendo', c: 2, modo: 'guia', enModal: MOD_SAT, volver: 'sat-subir', velo: false, omitir: () => omitirSat() || !!veredicto(),
      titulo: 'Leyendo tu documento…', texto: 'Se lee en tu propio equipo (lectura automática u OCR): la imagen no se manda a nadie. Busca el RFC, la fecha y el sentido de la opinión.',
      listo: () => !!veredicto() },
    { id: 'sat-rechazo', c: 2, enModal: MOD_SAT, volver: 'sat-subir', omitir: omitirSat, foco: focoVeredicto,
      titulo: () => (veredictoDe() === 'rechazado' ? '⛔ Alerta: documento no válido' : 'El sistema ya lo revisó'),
      texto: () => (veredictoDe() === 'rechazado' ? 'En segundos y sin esperar a nadie: el sentido de la opinión es NEGATIVO. No llegó a la revisión de AVBA, así que no perdiste días esperando para saber que estaba mal. La alerta también te llega por correo y WhatsApp.'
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
      texto: () => (veredictoDe() === 'rechazado' ? 'La lectura no fue clara (pasa con fotos movidas). En la vida real la vuelves a subir; aquí la resolvemos por ti en el siguiente paso.'
        : 'Pasó la validación automática y ya está en la fila de AVBA. Ahí una persona la revisa con su lista de verificación.') },
    { id: 'sat-aprobada', c: 2, revisa: true, ruta: rutaEmp('empresa'), foco: '[data-k="req-E4-OPINION_SAT"]',
      alEntrar: async g => {
        let d = ult(EMP, 'OPINION_SAT');
        if (!d || d.auto.veredicto === 'rechazado') d = subirMuestra('empresa', EMP, 'OPINION_SAT', 'ok');
        if (!D.OK(estadoDe(EMP, 'OPINION_SAT'))) await revisora([{ d }], g);
      },
      titulo: '✔ Aprobada, al momento',
      texto: 'Laura, de Revisión documental de AVBA, la revisó con su lista de verificación y la aprobó. Lo ves al instante en tu portal y te llega el aviso al teléfono: nadie tuvo que llamar ni mandar correos.' },
    /* ── 4. Alertas y correcciones ── */
    { id: 'empresa-resto', c: 3, ruta: rutaEmp('empresa'), foco: () => cardDe('[data-k^="req-E4-"]'), accion: true, boton: 'Subirlos por mí',
      titulo: 'Los demás se suben igual',
      texto: 'Para no hacerte esperar, subimos por ti la constancia fiscal, la opinión del IMSS, el REPSE y la póliza. El pago del SUA lo subes después de registrar a tu personal: el sistema revisa que aparezca cada persona.',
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
      texto: () => (estadoDe(EMP, 'POLIZA_RC') === 'observado' ? 'AVBA aprobó tres y te pidió corregir la póliza. La alerta dice exactamente qué falta («falta la firma») y qué hacer. Lo demás sigue avanzando mientras tanto.'
        : 'Laura revisó tus documentos uno por uno. Cada decisión te llega al momento, con lo que hay que hacer si algo no está bien.') },
    { id: 'poliza-corregir', c: 3, modo: 'guia', accion: true, ruta: rutaEmp('empresa'), omitir: () => polizaLista() && !hayModal(MOD_POLIZA), foco: '[data-subir="empresa|E4|POLIZA_RC"]',
      titulo: 'Corrige la póliza', texto: 'Toca «⬆ Corregir» y sube la póliza firmada.',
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
      titulo: 'Sus datos', texto: 'En tu día a día escribes su nombre, su CURP y su NSS. Aquí toca «🧪 Datos de ejemplo».',
      listo: () => { const c = $('#ap-curp'); return !!c && c.value.trim().length === 18; }, hazlo: () => tocar(uno('.dlg [data-ejemplo]')) },
    { id: 'per-curp', c: 4, enModal: MOD_PER, volver: 'per-registrar', omitir: () => !!per() && !hayModal(MOD_PER), foco: () => { const c = $('#ap-curp'); return c ? c.closest('.fila-campos') : null; },
      titulo: 'Se valida mientras escribes',
      texto: 'La CURP se revisa al momento: su dígito verificador y que sus letras correspondan al nombre (reglas de RENAPO). El NSS también trae su dígito verificador. Un error de dedo ya no llega a la planta.' },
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
        : nombre() + ' tiene su QR desde el registro. Pero hoy la caseta le negaría el acceso: le faltan sus documentos y el pago del SUA de tu empresa.') },
    { id: 'per-fases', c: 4, ruta: rutaPer, foco: () => cardDe('.fases'), titulo: 'Su camino, en 6 fases',
      texto: 'Registro, carga, validación automática, revisión de AVBA, dictamen y caseta. Siempre sabes en qué fase está cada persona.' },
    { id: 'per-qr', c: 4, ruta: rutaPer, foco: () => cardDe('.qrbox'), titulo: 'Su QR y su pase',
      texto: 'Descárgalo, imprime su pase o mándale el pase digital a su teléfono. Si lo pierde, «♻ Reemplazar QR» y el anterior deja de servir al momento.' },
    /* ── 6. La caseta te avisa ── */
    { id: 'caseta-pregunta', c: 5, ruta: rutaPer, foco: '.estatus', boton: 'Pasar su QR por la caseta', titulo: '¿Y si llega hoy a la planta?',
      texto: () => 'Vamos a la caseta a pasar el QR de ' + nombre() + ', como lo hace el guardia.' },
    { id: 'caseta-rojo', c: 5, modo: 'guia', pos: 'abajo', ruta: '#/caseta', velo: false, retener: true, alEntrar: leerQrDe, alSalir: quitarResultado,
      titulo: () => (resultadoCls() === 'ok' ? '✅ Hoy ya entraría' : '⛔ Acceso negado, con el motivo'),
      texto: () => (resultadoCls() === 'ok' ? 'Su expediente ya está completo: la caseta lo deja pasar.' : 'La caseta le dice exactamente qué le falta. Sin discusiones en la puerta: el guardia sólo lee el QR. Y a ti te llega la alerta del intento.') },
    { id: 'alerta-intento', c: 5, ruta: rutaEmp('avisos'), foco: () => uno('.aviso-it'), titulo: 'Tus alertas, en un solo lugar',
      texto: 'Cada intento negado, cada documento que no pasó y cada corrección te llegan al momento: en tu portal, por correo y por WhatsApp. Así lo resuelves antes de que vuelva a la planta.' },
    /* ── 7. Su expediente ── */
    { id: 'exp-ine', c: 6, modo: 'guia', accion: true, ruta: rutaPer, omitir: () => ineLista() && !hayModal(MOD_INE), foco: () => uno('[data-subir="persona|' + pid() + '|INE"]'),
      titulo: 'Sube su INE', texto: 'Mira cómo la lee el sistema: también lee el reverso y revisa sus dígitos verificadores. Toca «⬆ Subir».',
      listo: () => hayModal(MOD_INE), hazlo: () => tocar(uno('[data-subir="persona|' + pid() + '|INE"]')) },
    { id: 'exp-ine-muestra', c: 6, modo: 'guia', accion: true, enModal: MOD_INE, volver: 'exp-ine', omitir: () => ineLista() && !hayModal(MOD_INE), foco: focoMuestra('ok'),
      titulo: 'Su INE de muestra', texto: textoMuestra('ok'), listo: procesando, hazlo: hazMuestra('ok') },
    { id: 'exp-ine-leyendo', c: 6, modo: 'guia', enModal: MOD_INE, volver: 'exp-ine', velo: false, omitir: () => !hayModal(MOD_INE) || !!veredicto(),
      titulo: 'Leyendo la INE…', texto: 'Compara la CURP y el nombre con los que registraste, revisa la vigencia y los dígitos verificadores del reverso.', listo: () => !!veredicto() },
    { id: 'exp-ine-ok', c: 6, enModal: MOD_INE, omitir: () => !hayModal(MOD_INE), foco: focoVeredicto, alSalir: cerrarModales,
      titulo: () => ({ valido: '✔ INE válida', observado: '⚠ Válida, con avisos', rechazado: '⚠ Esta vez no pasó' })[veredictoDe()] || 'Su INE',
      texto: () => (veredictoDe() === 'rechazado' ? 'La lectura no fue clara (pasa con fotos movidas o con reflejos). En la vida real la vuelves a subir; aquí la resolvemos por ti en el siguiente paso.'
        : 'Es la CURP que registraste, está vigente y la zona de lectura del reverso es auténtica. Va a la revisión de AVBA.') },
    { id: 'exp-resto', c: 6, ruta: rutaPer, foco: () => cardDe('[data-k^="req-' + pid() + '-"]'), accion: true, boton: 'Subirlos por mí',
      titulo: () => (faltanExp().length ? 'El resto, en un toque' : 'Su expediente ya está completo'),
      texto: () => { const l = faltanExp(); return l.length ? 'Subimos por ti ' + enLista(l.map(x => corto(x[2]))) + '.' : 'Ya subiste todos sus documentos.'; },
      listo: () => !faltanExp().length,
      hazlo: async g => {
        const l = faltanExp().sort((a, b) => (a[2] === 'SUA' ? -1 : b[2] === 'SUA' ? 1 : 0));   // el SUA primero (el IMSS se revisa contra él)
        for (const [ambito, owner, tipo] of l) { subirMuestra(ambito, owner, tipo, 'ok'); await espera(est.auto ? 420 : 280); if (g !== GEN) return; }
      } },
    { id: 'exp-induccion', c: 6, modo: 'guia', accion: true, ruta: rutaPer, omitir: () => indLista() && !hayModal(MOD_IND), foco: () => uno('[data-induccion]'),
      titulo: 'La inducción, en línea', texto: 'No tiene que ir a la planta a tomarla: 3 diapositivas y 4 preguntas. Al aprobar, su constancia queda sola en su expediente. Toca «Tomar la inducción en línea».',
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
      texto: () => (estPer() === 'apto' ? 'AVBA aprobó sus documentos y tu empresa quedó habilitada. Su semáforo se puso en verde solo y te llegó el aviso al teléfono.' : 'AVBA está terminando de revisar.') },
    /* ── 8. Acceso permitido ── */
    { id: 'caseta-verde', c: 7, modo: 'guia', pos: 'abajo', ruta: '#/caseta', velo: false, retener: true, alEntrar: leerQrDe, alSalir: quitarResultado,
      titulo: () => (resultadoCls() === 'ok' ? 'El mismo QR, ahora en verde' : 'La caseta, en línea'),
      texto: () => (resultadoCls() === 'ok' ? 'ACCESO PERMITIDO. La caseta consulta en línea: lo que aprobó AVBA hace un momento ya cuenta. No hubo que imprimir nada nuevo.' : 'La caseta revisa al momento lo que dice su expediente.') },
    { id: 'planta-ve', c: 7, ruta: '#/planta/accesos', foco: () => uno('[data-dentro]') || uno('.grid2 > .card'), titulo: 'La planta lo ve todo',
      texto: 'Tu cliente ve el cumplimiento de cada contratista, quién puede entrar y quién está dentro, en tiempo real. Sin hojas de cálculo ni cadenas de correos.' },
    /* ── 9. Mantente al día ── */
    { id: 'vence', c: 8, ruta: rutaPer, titulo: 'Los documentos vencen: te avisamos', vis: visFuturo, msAuto: 9000,
      texto: 'Las opiniones del SAT y del IMSS duran 30 días y el SUA es mensual. Te avisamos 15 días antes y, si algo se vence, el acceso se bloquea solo. Mira qué pasaría:' },
    { id: 'consejos', c: 8, ruta: rutaPer, titulo: 'Cómo ir más rápido', texto: 'Lo que hacen los proveedores que entran primero:', vis: visConsejos, msAuto: 10000 },
    { id: 'fin', c: 8, modo: 'portada', final: true, botones: 'fin', titulo: '¡Listo! Ya conoces todo el camino', vis: visFin, alEntrar: async () => confeti(),
      texto: 'Del alta a la caseta: validación automática en segundos, alertas que dicen qué corregir y tu personal en verde.' }
  ];
  const INICIO = CAPS.map((c, k) => PASOS.findIndex(p => p.c === k));
  const idx = id => Math.max(0, PASOS.findIndex(p => p.id === id));

  /* ══════════════════ Lo visual de la tarjeta ══════════════════ */
  function visBienvenida() {
    const f = [['✉️', '#185FA5', 'Tu invitación', 'AVBA ya te dio de alta: sólo entras a tu portal.'], ['⚡', '#6B21A8', 'Validación automática', 'Cada documento se revisa en segundos, sin esperar a nadie.'],
      ['🔔', '#C27C0E', 'Alertas que dicen qué hacer', 'Qué falta, qué corregir y cuándo vence.'], ['👷', '#2F6B1E', 'Tu personal en verde', 'Su QR, su expediente y la inducción en línea.'], ['🚧', '#0B2545', 'La caseta', 'Verde o rojo al pasar el QR, con el motivo.']];
    return '<div class="vg-logo"><span><img src="' + esc(LOGO) + '" alt="AVBA"></span></div>' +
      '<ul class="vg-lista">' + f.map(x => '<li><span class="vg-ico" style="--c:' + x[1] + '">' + x[0] + '</span><div><b>' + esc(x[2]) + '</b><small>' + esc(x[3]) + '</small></div></li>').join('') + '</ul>' +
      '<p class="vg-nota">Es una práctica: existe sólo en este equipo y no cambia ninguna demostración.</p>';
  }
  function visCorreo() {
    const e = emp(), h = D.hora(Date.now());
    return '<div class="vg-mail"><div class="vg-mail-de"><img src="' + esc(LOGO) + '" alt=""><div><b>AVBA · Revisión documental</b><small>Para: ' + esc(e.contacto) + '</small></div><span class="h">' + h + '</span></div>' +
      '<div class="vg-mail-cu"><div class="as">Bienvenido al portal de proveedores</div><p>AVBA le dio de alta como proveedor de <b>' + esc(S.E.planta.nombre) + '</b>. Suba los documentos de su empresa y registre a su personal.</p><span class="boton">Abrir mi portal ›</span></div></div>' +
      '<div class="vg-canales"><span>✉ Correo</span><span>💬 WhatsApp</span><span>🔔 Portal</span></div>';
  }
  function visFases() {
    return '<ol class="vg-fases"><li><i>1</i><b>Lo subes</b><small>Una foto o el PDF, desde el teléfono</small></li><li class="auto"><i>2</i><b>Validación automática</b><small>En segundos, sin esperar a nadie</small></li>' +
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
    const ico = { ok: '✅', aviso: '⚠️', mal: '⛔' };
    const fila = (titulo, c, motivos, venc) => { const x = cls(c, venc); return '<div class="vg-fila ' + x + '"><span class="e">' + ico[x] + '</span><div><b>' + esc(titulo) + '</b><small>' + esc((x === 'mal' ? motivos : venc).join(' · ') || (x === 'ok' ? 'Todo vigente' : 'En revisión')) + '</small></div></div>'; };
    return '<div class="vg-seg" role="tablist">' + ops.map((d, j) => '<button type="button" role="tab" data-vg="seg" data-k="' + j + '" class="' + (j === k ? 'on' : '') + '">' + etq(d) + '</button>').join('') + '</div>' +
      '<div class="vg-futuro">' + fila('Tu empresa: ' + (r.ee.c === 'ok' ? 'habilitada' : r.ee.c === 'revision' ? 'en revisión' : 'NO habilitada'), r.ee.c, r.ee.motivos, r.ee.vence) +
      (r.st ? fila(nombre() + ': ' + (r.st.c === 'apto' ? 'puede entrar' : r.st.c === 'revision' ? 'en revisión' : 'NO puede entrar'), r.st.c, r.st.motivos.length ? r.st.motivos : r.ee.motivos, r.st.vence.concat(r.ee.vence)) : '') + '</div>';
  }
  function visFuturo() { return '<div data-vg-futuro>' + htmlFuturo() + '</div>'; }
  function elegirFuturo(k) { futuroK = k; const x = dom && dom.hoja.querySelector('[data-vg-futuro]'); if (x) x.innerHTML = htmlFuturo(); }
  function visConsejos() {
    const c = [['⚡', '#6B21A8', 'Sube todo el mismo día', 'La validación tarda segundos y AVBA revisa por orden de llegada.'], ['📸', '#185FA5', 'Fotos claras', 'De frente, con luz y sin reflejos (o el PDF original).'],
      ['🔔', '#C27C0E', 'Atiende la alerta', 'Dice exactamente qué corregir: corrige desde ahí mismo.'], ['👷', '#2F6B1E', 'Registra antes de pagar el SUA', 'Así el pago ya incluye a toda tu gente.'],
      ['🦺', '#A32D2D', 'Inducción en línea', 'Tu gente la toma desde su teléfono, sin ir a la planta.'], ['📅', '#0B2545', 'Renueva antes', 'Te avisamos 15 días antes de que algo venza.']];
    return '<div class="vg-consejos">' + c.map(x => '<div><span class="vg-ico" style="--c:' + x[1] + '">' + x[0] + '</span><b>' + esc(x[2]) + '</b><small>' + esc(x[3]) + '</small></div>').join('') + '</div>';
  }
  function visFin() {
    return '<div class="vg-fin">' + CAPS.map(c => '<span><i class="vg-ico" style="--c:' + c.c + '">' + c.ic + '</i>' + esc(c.t) + '<b aria-label="hecho">✓</b></span>').join('') + '</div>' +
      '<p class="vg-nota">Sigue explorando la práctica (todo lo que hiciste está ahí) o vuelve a la demostración.</p>';
  }
  const htmlPensando = () => '<div class="vg-pensando" data-vg-pensando><span class="av">LM</span><span>Laura, de AVBA, está revisando</span><span class="vg-puntos"><i></i><i></i><i></i></span></div>';
  /* Mientras «Laura revisa», la tarjeta lo dice (y después enseña el resultado). */
  const tituloDe = p => (bloqueado && p.revisa ? 'AVBA está revisando…' : val(p.titulo) || '');
  const textoDe = p => (bloqueado && p.revisa ? 'Laura, de Revisión documental, revisa con su lista de verificación. En la operación real lo hace en su equipo y tú sigues con lo tuyo: no tienes que esperar.' : val(p.texto) || '');
  function confeti() {
    if (reducido) return;
    const c = document.createElement('div'), col = ['#185FA5', '#0B2545', '#4DA3FF', '#2F6B1E', '#d79a17', '#E6F1FB'];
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
  let dom = null;
  function montar() {
    if (dom) return;
    const b = k => { const x = document.createElement('div'); x.className = 'vg-b'; x.dataset.b = k; x.hidden = true; return x; };
    dom = { b: ['t', 'r', 'd', 'l'].map(b), aro: document.createElement('div'), toque: document.createElement('div'), hoja: document.createElement('section'), notis: document.createElement('div'), mini: null };
    dom.aro.className = 'vg-aro'; dom.toque.className = 'vg-toque';
    dom.hoja.className = 'vg-hoja'; dom.hoja.hidden = true; dom.hoja.setAttribute('role', 'dialog'); dom.hoja.setAttribute('aria-label', 'Visita guiada');
    dom.notis.className = 'vg-notis'; dom.notis.setAttribute('aria-live', 'polite');
    for (const x of dom.b) { document.body.appendChild(x); x.addEventListener('click', empujar); }
    document.body.append(dom.aro, dom.toque, dom.hoja, dom.notis);
    dom.hoja.addEventListener('click', alTocarHoja);
    requestAnimationFrame(bucle);
    setInterval(vigilar, 160);
  }
  let vistaEspecial = null;            // 'indice' | 'salir' mientras la tarjeta enseña otra cosa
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
    else if (a === 'seg') { pararFuturo(); elegirFuturo(+b.dataset.k); }
  }
  function htmlProgreso() {
    return '<button type="button" class="vg-prog" data-vg="indice" aria-label="Capítulo ' + (actual().c + 1) + ' de ' + CAPS.length + ': ver los capítulos">' + CAPS.map((c, k) => {
      const desde = INICIO[k], hasta = k + 1 < INICIO.length ? INICIO[k + 1] : PASOS.length;
      const x = i >= hasta ? 1 : i < desde ? 0 : (i - desde + 1) / (hasta - desde);
      return '<i class="' + (x >= 1 ? 'hecho' : '') + '"><b style="width:' + Math.round(x * 100) + '%"></b></i>';
    }).join('') + '</button>';
  }
  function botonPrincipal(p, peq) {
    const cl = 'vg-btn ' + (peq ? 'peq ' : '');
    if (bloqueado) return '<button type="button" class="' + cl + 'prim" disabled>Un momento…</button>';
    if (hecho && p.accion && !yaEstaba) return '<span class="vg-hecho"><span class="vg-palomita">✓</span> ¡Listo!</span>';
    if (hecho && p.accion) return '<button type="button" class="' + cl + 'prim" data-vg="sig">✓ Ya está · Continuar</button>';
    if (p.accion && p.hazlo) return '<button type="button" class="' + cl + (p.boton ? 'prim' : 'tinte') + '" data-vg="hazlo"' + (trabajando ? ' disabled' : '') + '>' + (trabajando ? 'Haciéndolo…' : esc(p.boton || 'Hazlo por mí')) + '</button>';
    if (p.listo && !hecho) return '';                                       // espera sola (p. ej. mientras se lee el documento)
    return '<button type="button" class="' + cl + 'prim" data-vg="sig">' + esc(p.boton || (i === PASOS.length - 1 ? 'Terminar' : 'Continuar')) + '</button>';
  }
  function htmlTarjeta(p) {
    const cap = CAPS[p.c];
    let pie;
    if (p.botones === 'bienvenida') pie = '<button type="button" class="vg-btn prim bloque" data-vg="comenzar">Comenzar</button><button type="button" class="vg-btn tinte bloque" data-vg="auto-comenzar">▶ Verla en automático</button><button type="button" class="vg-btn plano bloque" data-vg="explorar">Ahora no: explorar por mi cuenta</button>';
    else if (p.botones === 'fin') pie = '<button type="button" class="vg-btn prim bloque" data-vg="explorar">Explorar la práctica</button><button type="button" class="vg-btn tinte bloque" data-vg="repetir">↺ Repetir la visita</button><button type="button" class="vg-btn plano bloque" data-vg="demo">Volver a la demostración</button>';
    else pie = (i > 0 && !p.enModal ? '<button type="button" class="vg-btn plano" data-vg="atras">‹ Atrás</button>' : '') + '<span class="vg-esp"></span><span data-vg-prim>' + botonPrincipal(p) + '</span>';
    const portada = p.modo === 'portada';
    return '<button type="button" class="vg-asa" data-vg="min" aria-label="Minimizar la visita"></button>' +
      (portada ? '' : '<div class="vg-cab">' + htmlProgreso() + '<button type="button" class="vg-ic-btn' + (est.auto ? ' on' : '') + '" data-vg="auto" aria-label="' + (est.auto ? 'Pausar' : 'Reproducir sola') + '" title="' + (est.auto ? 'Pausar' : 'Reproducir sola') + '">' + (est.auto ? '❚❚' : '▶') + '</button><button type="button" class="vg-ic-btn" data-vg="salir" aria-label="Salir de la visita">✕</button></div>') +
      '<div class="vg-cont" aria-live="polite">' + (portada ? '' : '<div class="vg-cap"><span class="vg-cap-ic" style="--c:' + cap.c + '">' + cap.ic + '</span>Capítulo ' + (p.c + 1) + ' de ' + CAPS.length + ' · ' + esc(cap.t) + '</div>') +
      '<h3 class="vg-tit">' + fmt(tituloDe(p)) + '</h3><div class="vg-txt">' + fmt(textoDe(p)) + '</div><div class="vg-vis">' + (p.vis ? (val(p.vis) || '') : '') + '</div>' + (bloqueado && p.revisa ? htmlPensando() : '') + '</div>' +
      '<div class="vg-pie">' + pie + '</div><div class="vg-reloj" hidden><i></i></div>';
  }
  function htmlGuia(p) {
    const cap = CAPS[p.c];
    return '<div class="vg-g"><span class="vg-g-ic" style="--c:' + cap.c + '">' + cap.ic + '</span><div class="vg-g-tx"><b class="vg-tit">' + fmt(tituloDe(p)) + '</b><span class="vg-txt">' + fmt(textoDe(p)) + '</span></div>' +
      '<button type="button" class="vg-ic-btn" data-vg="salir" aria-label="Salir de la visita">✕</button></div>' +
      '<div class="vg-g-pie">' + (p.enModal ? '' : '<button type="button" class="vg-ic-btn" data-vg="atras" aria-label="Paso anterior">‹</button>') + htmlProgreso() + '<span data-vg-prim>' + botonPrincipal(p, true) + '</span></div>' +
      '<div class="vg-reloj" hidden><i></i></div>';
  }
  let textos = { t: '', x: '' };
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
    textos = { t: tituloDe(p), x: textoDe(p) };
    if (antes !== modo || dir === 'entra') { dom.hoja.classList.remove('entra'); void dom.hoja.offsetWidth; dom.hoja.classList.add('entra'); }
    else if (dir) { const c = dom.hoja.querySelector('.vg-cont, .vg-g'); if (c) { c.classList.add('anim'); if (dir < 0) c.classList.add('atras'); } }
    if (p.id === 'vence') iniciarFuturo();
  }
  function pintarBotones() {
    if (!dom || vistaEspecial || minimizado) return;
    const x = dom.hoja.querySelector('[data-vg-prim]');
    if (x) x.innerHTML = botonPrincipal(actual(), actual().modo === 'guia');
    const pen = dom.hoja.querySelector('[data-vg-pensando]');
    if (pen && !bloqueado) pen.remove();
  }
  /* Los textos que dependen de la pantalla (p. ej. «Toca … y luego «Correcto».») se ponen al día solos. */
  function refrescarTextos() {
    if (vistaEspecial) return;
    const p = actual(), t = tituloDe(p), x = textoDe(p);
    if (t === textos.t && x === textos.x) return;
    textos = { t, x };
    const a = dom.hoja.querySelector('.vg-tit'), b = dom.hoja.querySelector('.vg-txt');
    if (a) a.innerHTML = fmt(t);
    if (b) b.innerHTML = fmt(x);
  }

  /* ── El velo: resalta lo que hay que ver o tocar; lo demás no se toca ── */
  let ultimoObjetivo = null, encuadrado = false, posActual = 'abajo';
  function resolver(f) { const x = typeof f === 'function' ? seguro(f) : uno(f); return x == null ? [] : (Array.isArray(x) ? x : [x]).filter(visible); }
  function ocultar(el) { el.hidden = true; el.classList.remove('ver'); }
  function bucle() {
    requestAnimationFrame(bucle);
    if (dom) seguro(situar);
  }
  function situar() {
    const p = actual();
    const bs = document.body.style;
    if (!T.activo || minimizado || !p) { dom.b.forEach(ocultar); dom.aro.classList.remove('ver'); dom.toque.classList.remove('ver'); bs.setProperty('--vg-abajo', '0px'); bs.setProperty('--vg-arriba', '0px'); return; }
    const modo = p.modo || 'tarjeta';
    const intruso = A.abiertas().length > 0 && !p.enModal;                  // una ventana que el paso no esperaba (p. ej. «Ver el correo»)
    const lista = !intruso && p.foco ? resolver(p.foco) : [];
    const lleno = modo === 'portada' || vistaEspecial || (!lista.length && modo === 'tarjeta' && p.velo !== false && !intruso);
    const W = innerWidth, H = innerHeight;
    // La página respeta a la tarjeta: los avisos flotantes van arriba de ella y, si va arriba, las ventanas bajan para que se vea su encabezado
    const rh = dom.hoja.hidden ? null : dom.hoja.getBoundingClientRect();
    bs.setProperty('--vg-abajo', (posActual === 'abajo' && rh ? Math.round(H - rh.top) : 0) + 'px');
    bs.setProperty('--vg-arriba', (posActual === 'arriba' && rh && modo !== 'portada' && !vistaEspecial ? Math.round(rh.bottom + 8) : 0) + 'px');
    if (lleno) {
      dom.b[0].hidden = false; dom.b[0].classList.add('lleno'); dom.b[0].removeAttribute('style');
      for (let k = 1; k < 4; k++) ocultar(dom.b[k]);
      dom.aro.classList.remove('ver'); dom.toque.classList.remove('ver'); ultimoObjetivo = null;
      return;
    }
    dom.b[0].classList.remove('lleno');
    if (!lista.length || p.velo === false || intruso) { dom.b.forEach(ocultar); dom.aro.classList.remove('ver'); dom.toque.classList.remove('ver'); ultimoObjetivo = null; return; }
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
    if (x2 - x1 < 8 || y2 - y1 < 8) { dom.b.forEach(ocultar); dom.aro.classList.remove('ver'); dom.toque.classList.remove('ver'); return; }   // se fue de la pantalla
    const w = x2 - x1, h = y2 - y1;
    Object.assign(dom.aro.style, { left: x1 + 'px', top: y1 + 'px', width: w + 'px', height: h + 'px', borderRadius: Math.min(18, Math.max(10, h / 2)) + 'px' });
    dom.aro.classList.add('ver');
    dom.aro.classList.toggle('suave', modo === 'guia');
    const caja = (el, l, t, ww, hh) => { el.hidden = ww <= 0 || hh <= 0; Object.assign(el.style, { left: l + 'px', top: t + 'px', width: Math.max(0, ww) + 'px', height: Math.max(0, hh) + 'px' }); };
    caja(dom.b[0], 0, 0, W, y1); caja(dom.b[1], x2, y1, W - x2, h); caja(dom.b[2], 0, y2, W, H - y2); caja(dom.b[3], 0, y1, x1, h);
    // «Toca aquí»: en el centro de un botón (no de una tarjeta entera)
    const unBoton = p.accion && !hecho && lista.length === 1 && w * h < W * H * 0.12 && !trabajando;
    if (unBoton) { dom.toque.style.left = (x1 + w / 2) + 'px'; dom.toque.style.top = (y1 + h / 2) + 'px'; dom.toque.classList.add('ver'); }
    else dom.toque.classList.remove('ver');
  }
  /* Acomoda lo resaltado para que la tarjeta no lo tape: decide si la tarjeta va arriba o abajo y desplaza la página o la ventana. */
  function scrollerDe(el) { const d = el.closest('.dlg'); return d || document.scrollingElement || document.documentElement; }
  const fijo = el => !!el.closest('.dlg-pie, .dlg-cab, .top, .resultado') || el.classList.contains('dlg') || getComputedStyle(el).position === 'fixed';
  function encuadrar(lista, soloDesplazar) {
    const p = actual(), el = lista[0];
    if (p.modo === 'portada') return;
    let r = { top: Infinity, bottom: -Infinity };
    for (const e of lista) { const q = e.getBoundingClientRect(); r.top = Math.min(r.top, q.top); r.bottom = Math.max(r.bottom, q.bottom); }
    const H = innerHeight, hh = dom.hoja.getBoundingClientRect().height + 22;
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
    if (elegido.pos !== posActual && (p.modo || 'tarjeta') !== 'portada') { posActual = elegido.pos; dom.hoja.dataset.pos = posActual; }
    if (Math.abs(elegido.delta) > 3) {
      if (esVentana) G.scrollBy({ top: elegido.delta, behavior: reducido ? 'auto' : 'smooth' });
      else sc.scrollBy({ top: elegido.delta, behavior: reducido ? 'auto' : 'smooth' });
    }
  }
  function empujar() {
    vibrar(8);
    dom.aro.classList.remove('empuja'); void dom.aro.offsetWidth; dom.aro.classList.add('empuja');
    const b = dom.hoja.querySelector('[data-vg="sig"], [data-vg="hazlo"], [data-vg="comenzar"]');
    if (b) { b.classList.remove('late'); void b.offsetWidth; b.classList.add('late'); }
  }

  /* ── Notificaciones: cada aviso que le llega al proveedor sale como en el teléfono ── */
  let vistos = null, pendientes = [], tNoti = null;
  const ICONO = { ok: '✅', mal: '⛔', aviso: '⚠️', info: 'ℹ️' };
  function avisosNuevos(E) {
    if (!est) return;
    const mios = E.avisos.filter(a => a.para === EMP);
    if (!vistos) { vistos = new Set(mios.map(a => a.u)); return; }
    const nuevos = mios.filter(a => !vistos.has(a.u));
    if (!nuevos.length) return;
    nuevos.forEach(a => vistos.add(a.u));
    if (!T.activo) return;
    pendientes.push(...nuevos);
    clearTimeout(tNoti);
    tNoti = setTimeout(vaciarNotis, 600);
  }
  function vaciarNotis() {
    const l = pendientes.sort((a, b) => a.t - b.t); pendientes = [];
    if (!l.length) return;
    if (l.length > 2) {
      const clave = l.find(a => /ya puede ingresar/.test(a.titulo)) || l.find(a => a.tipo === 'mal') || l[l.length - 1];
      notificar(clave, l.length - 1);
    } else l.forEach((a, k) => setTimeout(() => notificar(a, 0), k * 650));
  }
  function notificar(a, mas) {
    if (!dom) return;
    const n = document.createElement('div');
    n.className = 'vg-noti';
    n.innerHTML = '<img src="' + esc(LOGO) + '" alt=""><div><div class="app"><span>AVBA · Proveedores</span><span>ahora</span></div><b>' + (ICONO[a.tipo] || 'ℹ️') + ' ' + esc(a.titulo) + '</b><p>' + esc(a.texto) + '</p>' +
      '<div class="can">' + (mas ? '+ ' + mas + (mas === 1 ? ' aviso más' : ' avisos más') + ' · ' : '') + 'También por correo y WhatsApp</div></div>';
    const quitar = () => { if (!n.isConnected) return; n.classList.add('sale'); setTimeout(() => n.remove(), 360); };
    n.onclick = quitar;
    dom.notis.appendChild(n);
    while (dom.notis.children.length > 3) dom.notis.firstChild.remove();
    vibrar(15);
    setTimeout(quitar, 5200);
  }
  function situarNotis() {
    if (!dom) return;
    const arriba = posActual === 'arriba' && !dom.hoja.hidden && (actual().modo || 'tarjeta') !== 'portada';
    dom.notis.style.top = arriba ? (dom.hoja.getBoundingClientRect().bottom + 8) + 'px' : '';
  }

  /* ══════════════════ El motor de la visita ══════════════════ */
  let i = 0, GEN = 0, hecho = false, yaEstaba = false, bloqueado = false, trabajando = false, minimizado = false, entrada = 0, tAuto = null;
  const actual = () => PASOS[i];
  async function ir(n, dir) {
    dir = dir || 1;
    const g = ++GEN;
    clearTimeout(tAuto); relojParar(); pararFuturo();
    const ant = PASOS[i];
    if (ant && ant.alSalir && n !== i) seguro(ant.alSalir);
    let k = Math.max(0, Math.min(PASOS.length - 1, n));
    while (PASOS[k].omitir && seguro(PASOS[k].omitir) && k + dir >= 0 && k + dir < PASOS.length) k += dir;
    i = k;
    est.i = i; est.max = Math.max(est.max || 0, i); guardar();
    const p = actual();
    hecho = false; yaEstaba = false; bloqueado = false; trabajando = false; encuadrado = false; ultimoObjetivo = null; entrada = Date.now();
    $$('.zoom').forEach(z => z.remove());
    if (!p.enModal) cerrarModales();
    const r = val(p.ruta);
    if (r && location.hash !== r) location.hash = r;
    pintarHoja(dir);
    await cuadros(2); await espera(40);
    if (g !== GEN) return;
    yaEstaba = !!(p.listo && seguro(p.listo));
    hecho = yaEstaba;
    if (p.alEntrar) {
      bloqueado = true; pintarHoja(0);
      try { await p.alEntrar(g); } catch (e) { console.error(e); }
      if (g !== GEN) return;
      bloqueado = false;
      pintarHoja(0);
      encuadrado = false; ultimoObjetivo = null;
    }
    pintarBotones();
    programarAuto();
  }
  function continuar() {
    const p = actual();
    if (bloqueado) return;
    if (p.accion && !hecho) { hazlo(); return; }
    if (i < PASOS.length - 1) ir(i + 1, 1);
    else explorar();
  }
  function atras() { if (i > 0) ir(i - 1, -1); }
  async function hazlo() {
    const p = actual();
    if (!p.hazlo || bloqueado || trabajando || hecho) return;
    const g = GEN;
    trabajando = true; pintarBotones();
    haciendo = Date.now();
    try { await p.hazlo(g); } catch (e) { console.error(e); }
    haciendo = Date.now();
    if (g !== GEN) return;
    trabajando = false; pintarBotones();
  }
  function completar() {
    const g = GEN;
    hecho = true; trabajando = false;
    vibrar(12);
    pintarBotones();
    setTimeout(() => { if (g === GEN) ir(i + 1, 1); }, reducido ? 250 : 700);
  }
  function vigilar() {
    if (!T.activo || minimizado || !dom || !est) return;
    const p = actual();
    seguro(refrescarTextos);
    seguro(situarNotis);
    if (bloqueado) return;
    if (p.listo && !hecho) {
      if (seguro(p.listo)) { if (!yaEstaba) completar(); else { hecho = true; pintarBotones(); programarAuto(); } return; }
    }
    // Se cerró la ventana a medio camino (p. ej. «Cancelar»): de vuelta al principio de esa parte
    if (p.enModal && !hecho && !hayModal(p.enModal) && Date.now() - entrada > 500) ir(idx(p.volver || PASOS[Math.max(0, i - 1)].id), 1);
  }

  /* ── Automático: lee el tiempo justo, hace cada acción y sigue sola ── */
  function lectura(p) { const n = ((val(p.titulo) || '') + ' ' + (val(p.texto) || '')).split(/\s+/).length; return Math.min(11500, Math.max(4200, 2200 + n * 240)); }
  function programarAuto() {
    clearTimeout(tAuto); relojParar();
    if (!est || !est.auto || !T.activo || minimizado || bloqueado || vistaEspecial) return;
    const p = actual(), f = Math.max(1, +T.ritmo || 1);                  // T.ritmo: las pruebas la ven completa en menos tiempo
    if (p.final) return;
    if (p.accion && !hecho) { relojCorrer(1600 / f); tAuto = setTimeout(hazlo, 1600 / f); return; }
    if (p.listo && !hecho) return;                                       // espera a que termine (avanza solo)
    const ms = (p.msAuto || lectura(p)) / f;
    relojCorrer(ms);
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
    if (b) { b.classList.toggle('on', est.auto); b.textContent = est.auto ? '❚❚' : '▶'; b.setAttribute('aria-label', est.auto ? 'Pausar' : 'Reproducir sola'); b.title = b.getAttribute('aria-label'); }
    if (est.auto) programarAuto(); else { clearTimeout(tAuto); relojParar(); }
    if (actual().id === 'vence') iniciarFuturo();
  }
  function iniciarFuturo() {
    pararFuturo(); futuroK = 0;
    if (!est.auto) return;
    tFuturo = setInterval(() => { const n = opcionesFuturo().length; elegirFuturo((futuroK + 1) % n); }, 2600 / Math.max(1, +T.ritmo || 1));
  }
  function pararFuturo() { clearInterval(tFuturo); tFuturo = null; }

  /* ── El índice de capítulos y la salida ── */
  function verIndice() {
    clearTimeout(tAuto); relojParar(); pararFuturo();
    vistaEspecial = 'indice';
    const hechoHasta = est.max || 0;
    dom.hoja.dataset.modo = 'tarjeta'; dom.hoja.dataset.vista = 'indice';
    dom.hoja.innerHTML = '<button type="button" class="vg-asa" data-vg="min" aria-label="Minimizar la visita"></button><div class="vg-cont anim"><h3 class="vg-tit">Capítulos</h3><div class="vg-txt">Toca uno para ir directo: la práctica se prepara para que tenga sentido.</div>' +
      '<ul class="vg-indice">' + CAPS.map((c, k) => {
        const hasta = k + 1 < INICIO.length ? INICIO[k + 1] : PASOS.length, act = i >= INICIO[k] && i < hasta, ok = hechoHasta >= hasta - 1 && !act;
        return '<li><button type="button" data-vg="cap" data-c="' + k + '" class="' + (act ? 'act-fila' : '') + '"><span class="vg-ico" style="--c:' + c.c + '">' + c.ic + '</span><span>' + (k + 1) + '. ' + esc(c.t) + '<small>' + (hasta - INICIO[k]) + ' pasos</small></span><span class="est ' + (act ? 'act' : ok ? 'ok' : 'no') + '">' + (act ? 'Aquí' : ok ? '✓' : '') + '</span></button></li>';
      }).join('') + '</ul></div><div class="vg-pie"><button type="button" class="vg-btn plano" data-vg="volver-paso">‹ Volver al paso</button><span class="vg-esp"></span></div>';
  }
  function irCapitulo(k) {
    vistaEspecial = null;
    cerrarModales(); quitarResultado();
    const c = CAPS[k];
    if (c && c.prep) seguro(c.prep);
    ir(INICIO[k], 1);
  }
  function verSalir() {
    clearTimeout(tAuto); relojParar(); pararFuturo();
    vistaEspecial = 'salir';
    dom.hoja.dataset.modo = 'tarjeta'; dom.hoja.dataset.vista = 'salir';
    dom.hoja.innerHTML = '<button type="button" class="vg-asa" data-vg="min" aria-label="Minimizar la visita"></button><div class="vg-cont anim"><h3 class="vg-tit">¿Salir de la visita guiada?</h3><div class="vg-txt">Puedes retomarla cuando quieras con el botón «Visita guiada».</div>' +
      '<div class="vg-opciones"><button type="button" class="vg-btn prim bloque" data-vg="volver-paso">Seguir con la visita</button><button type="button" class="vg-btn tinte bloque" data-vg="explorar">Explorar la práctica por mi cuenta</button><button type="button" class="vg-btn plano bloque" data-vg="demo">Volver a la demostración</button></div></div>';
  }
  function explorar() {
    clearTimeout(tAuto); relojParar(); pararFuturo(); quitarResultado();
    T.activo = false; est.fuera = true; est.auto = false; guardar();
    document.body.classList.remove('vg-on');
    dom.hoja.hidden = true;
    situar();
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
    clearTimeout(tAuto); relojParar(); pararFuturo();
    minimizado = true; est.min = true; guardar();
    dom.hoja.hidden = true;
    situar();
    mostrarMini();
  }
  function expandir() {
    if (!S.practica()) return;
    quitarMini();
    if (!T.activo) { T.activo = true; est.fuera = false; document.body.classList.add('vg-on'); }
    minimizado = false; est.min = false; guardar();
    RD.pintar();
    let k = i; const p = PASOS[k];
    if (p && p.enModal && !hayModal(p.enModal)) k = idx(p.volver || 'bienvenida');
    // ya la había terminado: vuelve el final (Explorar, Repetir con una práctica nueva o Volver a la demostración)
    dom.hoja.removeAttribute('data-modo');                              // que vuelva a subir con su animación
    ir(k, 1);
  }
  function mostrarMini() {
    quitarMini();
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'vg-mini'; b.setAttribute('data-vg-retomar', '');
    const p = actual(), retomar = !T.activo;
    b.innerHTML = '<span class="p">▶</span><span>' + (retomar ? 'Retomar la visita guiada' : 'Visita guiada') + '<small>' + (retomar ? 'Capítulo ' + (p.c + 1) + ' de ' + CAPS.length : 'Paso ' + (i + 1) + ' de ' + PASOS.length + ' · toca para seguir') + '</small></span>';
    document.body.appendChild(b);
    dom.mini = b;
  }
  function quitarMini() { if (dom && dom.mini) { dom.mini.remove(); dom.mini = null; } }

  /* ══════════════════ Arranque y lo que ven las demás piezas ══════════════════ */
  T.arrancar = function () {
    if (!S.practica()) return;
    const params = new URLSearchParams(location.search);
    const g = memoria.leer();
    est = g && g.sala === S.codigo ? g : { sala: S.codigo, i: 0, max: 0, pid: null, auto: false, min: false, fuera: params.get('tour') !== '1' };
    i = Math.max(0, Math.min(PASOS.length - 1, est.i || 0));
    montar();
    S.alCambiar(E => avisosNuevos(E));
    avisosNuevos(S.E);
    if (est.fuera) { mostrarMini(); return; }
    T.activo = true;
    document.body.classList.add('vg-on');
    RD.pintar();
    if (!est.auto && RD.OCR && RD.OCR.soportado && RD.OCR.soportado()) setTimeout(() => { if (T.activo) RD.OCR.preparar().catch(() => {}); }, 2500);   // el lector, listo para cuando se suba algo
    const p = PASOS[i];
    if (p.enModal) i = idx(p.volver || 'bienvenida');
    if (est.min) { minimizado = true; mostrarMini(); return; }
    ir(i, 1);
  };
  T.nueva = function (planta) { memoria.quitar(); location.href = 'app.html?tour=nueva&planta=' + encodeURIComponent(planta || (S.E && S.E.planta.nombre) || ''); };
  T.retener = () => T.activo && !!(actual() && actual().retener);
  T.rapido = () => T.activo && (!!(est && est.auto) || Date.now() - haciendo < 2500 || !!(actual() && actual().rapido) || !!T.forzarRapido);
  T.paso = () => { const p = actual(); return est && p ? { i, id: p.id, c: p.c, total: PASOS.length, accion: !!p.accion, hecho, bloqueado, trabajando, modo: p.modo || 'tarjeta', pos: posActual, minimizado, activo: T.activo, especial: vistaEspecial } : null; };
  T.objetivo = () => { const p = actual(); return p && p.foco ? (resolver(p.foco)[0] || null) : null; };
  T.ids = () => PASOS.map(p => p.id);
  T.capitulos = () => CAPS.map((c, k) => ({ t: c.t, desde: INICIO[k] }));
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
