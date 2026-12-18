/* ══════════════════════════════════════════════════════════════
   AVBA · Demo de revisión documental — PANTALLAS DE CADA PERFIL

   Inicio (elegir perfil) · Administración AVBA · Revisor documental ·
   Portal del proveedor (empresa, personal, subcontratistas, QR) · Planta
   (cliente final) · Caseta · Gafete digital · Prueba de OCR.

   Cada vista: { yo(E, partes) → quién soy, render(E, partes) → HTML,
   montar(el, E, partes) → sus eventos }. La app (rd-app.js) la vuelve a
   pintar cuando llega algo nuevo de cualquier equipo.
   ══════════════════════════════════════════════════════════════ */
(function (G) {
  'use strict';
  const RD = G.RD;
  const { V, M, D, S, A } = RD;
  const Gr = RD.G, I = RD.I;
  const esc = A.esc, $ = A.$, $$ = A.$$;
  const VISTAS = RD.VISTAS = {};
  /* Nombres para la pantalla: la persona y la empresa en Título (el nombre comercial, sin «S.A. de C.V.»). Las MAYÚSCULAS
     sólo en el pase, la credencial y los documentos de muestra. */
  const corta = r => RD.empresaVis(r);
  const nom = p => RD.nombreVis(D.nombre(p));
  /* El encabezado de cada pantalla: su icono, el título, lo de abajo y sus botones. */
  function cabeza(icono, titulo, sub, acc, tono, antes, despues) {
    return '<div class="cabeza">' + (antes || '') + '<span class="cab-ic' + (tono ? ' ' + tono : '') + '">' + I(icono, 26) + '</span><div><h1>' + titulo + '</h1>' + (sub ? '<p class="sub">' + sub + '</p>' : '') + (despues || '') + '</div>' + (acc ? '<div class="acc">' + acc + '</div>' : '') + '</div>';
  }

  /* ───────────────────────── Piezas comunes ───────────────────────── */
  function textoReq(r) {
    const d = r.doc;
    switch (r.c) {
      case 'falta': return 'Falta subirlo';
      case 'auto_rechazado': return 'No válido: ' + ((d.auto.checks.find(x => x.n === 'error') || {}).t || 'validación automática');
      case 'observado': case 'rechazado': return (r.c === 'observado' ? 'Corregir: ' : 'Rechazado: ') + (d.rev.motivo || '') + (d.rev.comentario ? ' — ' + d.rev.comentario : '');
      case 'en_revision': return 'En revisión documental · subido ' + A.tiempo(d.subido) + (d.auto.veredicto === 'observado' ? ' · con avisos de la validación automática' : '');
      default: return r.t;
    }
  }
  function filaReq(r, owner, ambito, puedeSubir) {
    const cls = { falta: '', auto_rechazado: 'mal', observado: 'mal', rechazado: 'mal', vencido: 'mal', en_revision: 'rev', por_vencer: 'aviso', vigente: 'ok' }[r.c];
    const corregir = ['falta', 'auto_rechazado', 'observado', 'rechazado', 'vencido', 'por_vencer'].includes(r.c);
    return '<div class="req" data-k="req-' + owner + '-' + r.tipo + '" data-e="' + r.c + '"><span class="ic">' + I(D.TIPOS[r.tipo].icono, 20) + '</span><div><b>' + esc(r.nombre) + '</b><span class="est ' + cls + '">' + esc(textoReq(r)) + '</span>' + A.miniFases(r) + '</div>' +
      '<div class="acc">' + A.chipDoc(r) + (r.doc ? '<button class="btn fant peq" data-ver-doc="' + r.doc.id + '">Ver</button>' : '') +
      (puedeSubir && corregir ? '<button class="btn ' + (r.c === 'falta' ? 'prim' : 'sec') + ' peq" data-subir="' + ambito + '|' + owner + '|' + r.tipo + '">' + (r.c === 'falta' ? 'Subir' : r.c === 'por_vencer' ? 'Renovar' : 'Corregir') + '</button>' : '') + '</div></div>';
  }
  function estatusPersona(st) {
    const cls = { apto: 'ok', revision: 'rev', no_apto: 'mal' }[st.codigo];
    const ico = I({ apto: 'ok', revision: 'reloj', no_apto: 'prohibido' }[st.codigo], 30);
    const sub = st.codigo === 'apto' ? (st.porVencer.length ? 'Ojo: ' + st.porVencer.map(r => r.nombre + ' vence el ' + V.fmt(r.vig)).join(' · ') : 'Su documentación está completa y vigente: el QR le da acceso en caseta.')
      : st.codigo === 'revision' ? 'No le falta nada: AVBA está revisando sus documentos.' : 'La caseta le negará el acceso hasta que se resuelva:';
    return '<div class="estatus ' + cls + '" data-k="estatus" data-e="' + st.codigo + '"><span class="ico">' + ico + '</span><div><b class="t">' + D.TXT_PERSONA[st.codigo] + '</b><div>' + esc(sub) + '</div>' +
      (st.codigo !== 'apto' ? '<ul>' + st.motivos.slice(0, 6).map(m => '<li>' + esc(m) + '</li>').join('') + '</ul>' : '') + '</div></div>';
  }
  const PALOMITA = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  function fasesHtml(E, per) {
    return '<div class="fases">' + D.fases(E, per).map((f, i) => '<div class="fase ' + (f.e === 'pend' ? '' : f.e) + '"><span class="num">' + (f.e === 'ok' ? PALOMITA : f.e === 'mal' ? '!' : i + 1) + '</span><div class="n">' + esc(f.n) + '</div><div class="t">' + esc(f.t) + '</div></div>').join('') + '</div>';
  }
  function cadena(E, emp) {
    const l = [];
    let e = emp, n = 0;
    while (e && n++ < 5) { l.unshift(e); e = e.padre ? E.empresas[e.padre] : null; }
    return '<div class="cadena"><span>' + I('fabrica', 14) + ' ' + esc(E.planta.nombre) + '</span>' + l.map(x => { const s = D.estadoEmpresa(E, x); return '›<span class="' + ({ ok: 'ok', revision: 'rev', mal: 'mal' })[s.codigo] + '">' + esc(corta(x.razon)) + '</span>'; }).join('') + '</div>';
  }
  function tabs(base, act, lista) {
    return '<nav class="tabs">' + lista.map(t => '<a href="' + base + t[0] + '" class="' + (t[0] === act ? 'act' : '') + '">' + t[1] + (t[2] ? ' <span class="badge">' + t[2] + '</span>' : '') + '</a>').join('') + '</nav>';
  }
  function filaPersona(E, p, ruta) {
    const st = D.estadoPersona(E, p), emp = E.empresas[p.empresaId];
    const motivo = st.codigo === 'apto' ? (st.porVencer.length ? st.porVencer[0].nombre + ' vence ' + V.fmt(st.porVencer[0].vig) : 'Documentación completa') : st.motivos[0] || '';
    return '<div class="fila clic" data-ir="' + ruta + '" data-k="per-' + p.id + '" data-e="' + st.codigo + '">' + M.avatar(p, 40) + '<div class="cuerpo"><b>' + esc(nom(p)) + '</b><small>' + esc(p.puesto || '') + ' · ' + esc(corta(emp.razon)) + '</small><small>' + esc(motivo) + '</small></div><div class="der">' + A.chipPersona(st) + '</div></div>';
  }
  /* El icono de un aviso (en su cuadro del color del estado) y por dónde llegó: el portal y el correo (WhatsApp no existe
     hoy en la plataforma: no se presume). */
  const icAviso = tipo => '<span class="ic sq ' + ({ ok: 'ok', mal: 'mal', aviso: 'aviso' }[tipo] || 'rev') + '">' + I({ ok: 'ok', mal: 'prohibido', aviso: 'alerta' }[tipo] || 'info', 18) + '</span>';
  const canales = a => (a.canal || []).filter(c => c === 'portal' || c === 'correo').map(c => ' <span class="canal">' + (c === 'correo' ? I('correo', 12) + 'Correo' : 'Portal') + '</span>').join('');
  function avisosHtml(E, lista, leidoHasta) {
    if (!lista.length) return '<div class="vacio">Sin avisos.</div>';
    return lista.slice(0, 80).map(a => '<div class="aviso-it' + (leidoHasta != null && a.t > leidoHasta ? ' nuevo' : '') + '">' + icAviso(a.tipo) + '<div><b>' + esc(A.sinSimbolo(a.titulo)) + '</b><div class="tx">' + esc(a.texto) + '</div>' +
      '<div class="meta">' + A.tiempo(a.t) + canales(a) + ' <a href="#" data-aviso="' + esc(a.u) + '">Ver el correo ›</a></div></div></div>').join('');
  }
  function quienEs(E, d) { const p = d.ambito === 'persona' ? E.personas[d.owner] : null; return p ? nom(p) : corta((E.empresas[d.owner] || {}).razon); }
  function empresaDe(E, d) { const p = d.ambito === 'persona' ? E.personas[d.owner] : null; return p ? E.empresas[p.empresaId] : E.empresas[d.owner]; }

  /* ───────────────────────── Formularios de alta ───────────────────────── */
  const NOMBRES_H = ['ALEJANDRO', 'JOSÉ LUIS', 'FRANCISCO JAVIER', 'EDUARDO', 'ROBERTO CARLOS', 'MANUEL', 'SERGIO', 'ARMANDO', 'VÍCTOR HUGO'];
  const NOMBRES_M = ['GABRIELA', 'MARÍA FERNANDA', 'PATRICIA', 'ALEJANDRA', 'CLAUDIA IVETTE', 'VERÓNICA', 'ADRIANA', 'LUCÍA'];
  const APELLIDOS = ['SALAZAR', 'CAVAZOS', 'ZAPATA', 'MONTEMAYOR', 'GALINDO', 'TAMEZ', 'GUAJARDO', 'BARRERA', 'SEPÚLVEDA', 'LOZANO', 'VILLASEÑOR', 'ARREDONDO', 'CEPEDA', 'DE LA FUENTE', 'RENDÓN'];
  const PUESTOS = ['Técnico de mantenimiento', 'Ayudante general', 'Soldador', 'Electricista', 'Operador de grúa', 'Pintor industrial', 'Supervisor de obra'];
  const ESTADOS = ['NL', 'NL', 'NL', 'CL', 'TS', 'SP', 'GT', 'DF'];
  /* La persona de la visita guiada: siempre la misma (inventada), así quien presenta conoce su nombre y su historia. */
  const PROTAGONISTA = { nombres: 'EDUARDO', paterno: 'SALAZAR', materno: 'TAMEZ', sexo: 'H', entidad: 'NL', nacimiento: '1988-04-17', puesto: 'Técnico de mantenimiento', azar: 0.37 };
  function personaEjemplo(fija) {
    const usarFija = fija === true || (fija === undefined && !!(RD.TOUR && RD.TOUR.activo));
    if (usarFija) {
      const p = Object.assign({}, PROTAGONISTA);
      p.curp = V.curpEsperada(p);
      p.nss = D.nssPara(p, p.azar); delete p.azar;
      // Si ya está registrada en esta práctica (otra persona con su CURP), una de ejemplo cualquiera
      if (!(S.E && Object.values(S.E.personas).some(x => x.curp === p.curp && !x.baja))) return p;
    }
    const r = Math.random, h = r() < 0.65;
    const pick = l => l[Math.floor(r() * l.length)];
    const p = { nombres: pick(h ? NOMBRES_H : NOMBRES_M), paterno: pick(APELLIDOS), materno: pick(APELLIDOS), sexo: h ? 'H' : 'M', entidad: pick(ESTADOS) };
    p.nacimiento = (1975 + Math.floor(r() * 27)) + '-' + String(1 + Math.floor(r() * 12)).padStart(2, '0') + '-' + String(1 + Math.floor(r() * 28)).padStart(2, '0');
    p.curp = V.curpEsperada(p);
    p.nss = D.nssPara(p, r());
    p.puesto = pick(PUESTOS);
    return p;
  }
  A.personaEjemplo = personaEjemplo;           // la visita guiada registra a su persona fija al saltar de capítulo (o con «Datos de ejemplo»)
  A.altaPersona = function (empId, alTerminar) {
    const E = S.E, emp = E.empresas[empId];
    const m = A.modal({ titulo: 'Registrar persona', sub: emp.razon, ancho: 720 });
    m.poner('<div data-err></div>' +
      '<div class="fila-campos"><div class="campo"><label for="ap-nom">Nombre(s)</label><input type="text" id="ap-nom" autocomplete="off"></div>' +
      '<div class="campo"><label for="ap-pat">Apellido paterno</label><input type="text" id="ap-pat" autocomplete="off"></div>' +
      '<div class="campo"><label for="ap-mat">Apellido materno</label><input type="text" id="ap-mat" autocomplete="off"></div></div>' +
      '<div class="fila-campos" style="grid-template-columns:minmax(0,1.3fr) minmax(0,1fr) minmax(0,1fr)"><div class="campo"><label for="ap-curp">CURP</label><input type="text" id="ap-curp" maxlength="18" autocomplete="off" class="mono" style="text-transform:uppercase"><span class="ayuda" data-curp-ayuda>18 caracteres. Se revisa su dígito verificador y que corresponda al nombre.</span></div>' +
      '<div class="campo"><label for="ap-nss">NSS (IMSS)</label><input type="text" id="ap-nss" maxlength="11" inputmode="numeric" autocomplete="off" class="mono"><span class="ayuda" data-nss-ayuda>11 dígitos.</span></div>' +
      '<div class="campo"><label for="ap-puesto">Puesto</label><input type="text" id="ap-puesto" autocomplete="off"></div></div>' +
      '<div class="campo"><span class="et">Actividades de riesgo (piden su DC-3 o su licencia)</span><div class="opciones">' +
      Object.entries(D.ACTIVIDADES).map(([k, a]) => '<label class="op-check"><input type="checkbox" value="' + k + '" data-act> ' + I(a.icono, 16) + ' ' + esc(a.nombre) + (a.nom ? ' <small class="hint">' + a.nom + '</small>' : '') + '</label>').join('') + '</div></div>' +
      '<p class="hint">El QR de acceso se genera al registrarla. La caseta le negará el acceso mientras le falten documentos.</p>');
    const pie = m.pie('<button class="btn fant" data-ejemplo>' + I('chispa', 16) + 'Datos de ejemplo</button><button class="btn prim" data-guardar>Registrar</button>');
    const val = () => ({ nombres: V.limpia($('#ap-nom').value), paterno: V.limpia($('#ap-pat').value), materno: V.limpia($('#ap-mat').value), curp: $('#ap-curp').value.trim().toUpperCase(), nss: $('#ap-nss').value.replace(/\D/g, ''), puesto: $('#ap-puesto').value.trim() });
    const revisar = () => {
      const p = val(), ac = $('[data-curp-ayuda]', m.cuerpo), an = $('[data-nss-ayuda]', m.cuerpo);
      if (p.curp.length === 18) {
        const v = V.curpValida(p.curp), d = V.curpDatos(p.curp);
        if (!v.ok) { ac.className = 'ayuda mal'; ac.textContent = 'CURP no válida: ' + v.motivo; }
        else {
          const vs = p.paterno && p.nombres ? V.curpVsNombre(p.curp, p) : { ok: true };
          ac.className = 'ayuda ' + (vs.ok ? 'ok' : 'mal');
          ac.textContent = (vs.ok ? 'Correcta · ' : 'Las letras no corresponden al nombre (se esperaba ' + vs.esperada + ') · ') + 'Nació el ' + V.fmt(d.nacimiento) + ' · ' + (d.sexo === 'H' ? 'Hombre' : 'Mujer') + ' · ' + d.entidadNombre;
        }
      } else { ac.className = 'ayuda'; ac.textContent = p.curp ? (18 - p.curp.length) + ' caracteres más' : '18 caracteres. Se revisa su dígito verificador y que corresponda al nombre.'; }
      if (p.nss.length === 11) { const ok = V.nssValido(p.nss); an.className = 'ayuda ' + (ok ? 'ok' : 'mal'); an.textContent = ok ? 'Dígito verificador correcto' : 'El dígito verificador no corresponde'; }
      else { an.className = 'ayuda'; an.textContent = '11 dígitos.'; }
    };
    $$('input', m.cuerpo).forEach(i => i.addEventListener('input', revisar));
    $$('[data-act]', m.cuerpo).forEach(i => i.onchange = () => i.parentNode.classList.toggle('on', i.checked));
    $('[data-ejemplo]', pie).onclick = () => {
      const p = personaEjemplo();
      $('#ap-nom').value = p.nombres; $('#ap-pat').value = p.paterno; $('#ap-mat').value = p.materno; $('#ap-curp').value = p.curp; $('#ap-nss').value = p.nss; $('#ap-puesto').value = p.puesto;
      revisar();
    };
    $('[data-guardar]', pie).onclick = () => {
      const p = val(), err = $('[data-err]', m.cuerpo);
      const fallo = !p.nombres || !p.paterno ? 'Escribe el nombre y al menos el apellido paterno' : !V.curpValida(p.curp).ok ? 'La CURP no es válida' : !V.nssValido(p.nss) ? 'El NSS no es válido' :
        Object.values(S.E.personas).some(x => x.curp === p.curp && !x.baja) ? 'Ya hay una persona registrada con esa CURP' : '';
      if (fallo) { err.innerHTML = '<div class="error-form">' + esc(fallo) + '</div>'; return; }
      const id = D.id('P');
      S.emitir({ k: 'per_alta', p: Object.assign(p, { id, empresaId: empId, actividades: $$('[data-act]:checked', m.cuerpo).map(i => i.value) }) });
      m.cerrar();
      A.toast('Registrado: ' + RD.nombreVis(D.nombre(p)), 'ok', 'Su QR ya está listo. Ahora sube sus documentos.');
      if (alTerminar) alTerminar(id);
    };
    $('#ap-nom').focus();
  };
  let consecutivoEj = 0;
  function empresaEjemplo(sub) {
    const nombres = sub ? ['PINTURAS ESPECIALES DEL NORESTE', 'AISLAMIENTOS TÉRMICOS REGIOS', 'MANIOBRAS Y GRÚAS DEL VALLE'] : ['MANTENIMIENTO INDUSTRIAL CUMBRES', 'TECNOLOGÍA EN SOLDADURA APLICADA', 'SERVICIOS DE IZAJE SIERRA MADRE', 'ESTRUCTURAS METÁLICAS DEL NORTE'];
    const serv = sub ? ['Pintura y recubrimientos industriales', 'Aislamiento térmico de tuberías', 'Maniobras con grúa'] : ['Mantenimiento mecánico industrial', 'Soldadura y pailería', 'Maniobras e izaje de cargas', 'Fabricación y montaje de estructuras'];
    const i = (consecutivoEj++ + Math.floor(Math.random() * 3)) % nombres.length;
    const nom = nombres[i];
    const ini = nom.split(' ').filter(w => w.length > 2).slice(0, 3).map(w => V.norm(w)[0]).join('').padEnd(3, 'X');
    const fecha = String(10 + Math.floor(Math.random() * 13)) + String(1 + Math.floor(Math.random() * 12)).padStart(2, '0') + String(1 + Math.floor(Math.random() * 28)).padStart(2, '0');
    const homo = 'ABCDEFGHJKLMNPQRSTUVWXYZ123456789'[Math.floor(Math.random() * 33)] + 'ABCDEFGHJKLMNPQRSTUVWXYZ123456789'[Math.floor(Math.random() * 33)];
    return { razon: nom + ', S.A. DE C.V.', rfc: V.rfcCompleta(ini + fecha + homo), registroPatronal: 'Y' + String(Math.floor(1e9 + Math.random() * 9e9)), servicio: serv[i % serv.length], riesgo: 'alto', contacto: 'Ing. Daniel Herrera Solís', correo: 'contacto@' + V.norm(nom).split(' ')[0].toLowerCase() + '.ejemplo.mx', tel: '81 5555 0' + (100 + Math.floor(Math.random() * 899)) };
  }
  A.altaEmpresa = function (padre, alTerminar) {
    const E = S.E, pe = padre ? E.empresas[padre] : null;
    const m = A.modal({ titulo: pe ? 'Registrar subcontratista' : 'Dar de alta un proveedor', sub: pe ? 'Subcontratista de ' + pe.razon : 'Se le manda la invitación al portal de proveedores', ancho: 720 });
    m.poner('<div data-err></div><div class="campo"><label for="ae-razon">Razón social</label><input type="text" id="ae-razon" autocomplete="off"></div>' +
      '<div class="fila-campos"><div class="campo"><label for="ae-rfc">RFC</label><input type="text" id="ae-rfc" maxlength="13" class="mono" style="text-transform:uppercase" autocomplete="off"><span class="ayuda" data-rfc-ayuda>12 caracteres (persona moral). Se revisa el dígito verificador.</span></div>' +
      '<div class="campo"><label for="ae-rp">Registro patronal (IMSS)</label><input type="text" id="ae-rp" maxlength="11" class="mono" style="text-transform:uppercase" autocomplete="off"></div>' +
      '<div class="campo"><label for="ae-riesgo">Nivel de riesgo</label><select id="ae-riesgo"><option value="alto">Alto</option><option value="medio">Medio</option><option value="bajo">Bajo</option></select></div></div>' +
      '<div class="campo"><label for="ae-serv">Servicio que presta</label><input type="text" id="ae-serv" autocomplete="off"><span class="ayuda">Se compara con las actividades de su registro REPSE.</span></div>' +
      '<div class="fila-campos"><div class="campo"><label for="ae-cont">Contacto</label><input type="text" id="ae-cont" autocomplete="off"></div><div class="campo"><label for="ae-correo">Correo</label><input type="email" id="ae-correo" autocomplete="off"></div><div class="campo"><label for="ae-tel">Teléfono</label><input type="text" id="ae-tel" autocomplete="off"></div></div>');
    const pie = m.pie('<button class="btn fant" data-ejemplo>' + I('chispa', 16) + 'Datos de ejemplo</button><button class="btn prim" data-guardar>' + (pe ? 'Registrar subcontratista' : 'Dar de alta y mandar invitación') + '</button>');
    const rev = () => {
      const r = $('#ae-rfc').value.trim().toUpperCase(), a = $('[data-rfc-ayuda]', m.cuerpo);
      if (r.length >= 12) { const v = V.rfcValido(r); a.className = 'ayuda ' + (v.ok ? 'ok' : 'mal'); a.textContent = v.ok ? 'RFC válido (' + (v.moral ? 'persona moral' : 'persona física') + ')' : v.motivo; }
      else { a.className = 'ayuda'; a.textContent = '12 caracteres (persona moral). Se revisa el dígito verificador.'; }
    };
    $('#ae-rfc').addEventListener('input', rev);
    $('[data-ejemplo]', pie).onclick = () => {
      const e = empresaEjemplo(!!pe);
      $('#ae-razon').value = e.razon; $('#ae-rfc').value = e.rfc; $('#ae-rp').value = e.registroPatronal; $('#ae-serv').value = e.servicio; $('#ae-cont').value = e.contacto; $('#ae-correo').value = e.correo; $('#ae-tel').value = e.tel;
      rev();
    };
    $('[data-guardar]', pie).onclick = () => {
      const e = { razon: $('#ae-razon').value.trim().toUpperCase(), rfc: $('#ae-rfc').value.trim().toUpperCase(), registroPatronal: $('#ae-rp').value.trim().toUpperCase(), servicio: $('#ae-serv').value.trim(), riesgo: $('#ae-riesgo').value, contacto: $('#ae-cont').value.trim(), correo: $('#ae-correo').value.trim(), tel: $('#ae-tel').value.trim() };
      const fallo = !e.razon ? 'Escribe la razón social' : !V.rfcValido(e.rfc).ok ? 'El RFC no es válido' : e.registroPatronal && !/^[A-Z]\d{10}$/.test(e.registroPatronal) ? 'El registro patronal tiene una letra y 10 números' :
        !e.contacto || !/^\S+@\S+\.\S+$/.test(e.correo) ? 'Escribe el contacto y su correo' : Object.values(S.E.empresas).some(x => x.rfc === e.rfc) ? 'Ya hay un proveedor con ese RFC' : '';
      if (fallo) { $('[data-err]', m.cuerpo).innerHTML = '<div class="error-form">' + esc(fallo) + '</div>'; return; }
      const id = D.id('E');
      S.emitir({ k: 'emp_alta', e: Object.assign(e, { id, tipo: pe ? 'subcontratista' : 'contratista', padre: pe ? pe.id : null }) });
      const url = S.BASE + 'app.html?sala=' + S.codigo + '#/proveedor/' + id;
      m.poner('<div class="veredicto valido"><span class="ico">' + I('correo', 24) + '</span><div>Invitación enviada a ' + esc(e.correo) + '<small>Con el enlace a su portal (en la demostración el correo no se manda: ábrelo aquí o con el QR en otro equipo).</small></div></div>' +
        '<div class="qrbox"><div class="qr">' + A.qrSvg(url) + '</div><div><b>' + esc(e.razon) + '</b><p class="sub" style="margin:4px 0 10px">RFC ' + esc(e.rfc) + ' · ' + esc(e.servicio) + '</p><p class="hint" style="overflow-wrap:anywhere">' + esc(url) + '</p></div></div>');
      const p2 = m.pie('<button class="btn fant" data-cerrar>Cerrar</button><a class="btn prim" href="#/proveedor/' + id + '">Abrir su portal ›</a>');
      $('[data-cerrar]', p2).onclick = () => m.cerrar();
      $('a', p2).onclick = () => m.cerrar();
      if (alTerminar) alTerminar(id);
    };
    $('#ae-razon').focus();
  };

  /* Atajo de quien presenta: sube documentos de muestra correctos de todo lo que falta (sin OCR, al momento). */
  async function subirMuestras(E, empId) {
    const emp = E.empresas[empId], lista = [];
    for (const r of D.estadoEmpresa(E, emp).reqs) if (D.MAL(r.c)) lista.push(['empresa', empId, r.tipo]);
    for (const p of D.personasDe(E, empId)) for (const r of D.estadoPersona(E, p).reqs) if (D.MAL(r.c)) lista.push(['persona', p.id, r.tipo]);
    if (!lista.length) { A.toast('No falta ningún documento por subir', 'info'); return; }
    A.toast('Subiendo ' + lista.length + ' documentos de muestra…', 'info', 'Cada uno pasa por la validación automática');
    let validos = 0;
    for (const [ambito, owner, tipo] of lista) {
      const E2 = S.E, per = ambito === 'persona' ? E2.personas[owner] : null, em = per ? E2.empresas[per.empresaId] : E2.empresas[owner];
      const ctxM = { hoy: V.hoy(), persona: per, empresa: em, planta: E2.planta.nombre, personal: D.personasDe(E2, em.id) };
      if (tipo === 'IMSS') ctxM.empleador = em;
      const p = M.params(tipo, ctxM, 'ok');
      const d = D.armarDoc(E2, { tipo, ambito, owner, archivo: { m: p }, campos: V.extraer(M.texto(p)), ocr: { motor: 'muestra' } });
      if (d.auto.veredicto !== 'rechazado') validos++;
      S.emitir({ k: 'doc_sub', d });
      await new Promise(r => setTimeout(r, 120));
    }
    A.toast(validos + ' de ' + lista.length + ' pasaron la validación automática', 'ok', 'Ya están en la cola del revisor');
  }

  /* ───────────────────────── Inicio: elegir perfil ───────────────────────── */
  /* El siguiente paso (DECISIONES 4): escribirle a AVBA (RD.CONTACTO, en js/rd-comun.js) o compartir la demostración. */
  function contacto(E, origen) {
    const C = RD.contacto, mail = C && C.mailto ? C.mailto({ planta: E.planta.nombre, sala: S.practica() ? '' : S.codigo, origen }) : '', wa = C && C.whatsapp ? C.whatsapp({ planta: E.planta.nombre }) : '';
    return '<section class="card contacto-c"><span class="sq rev">' + I('mensaje', 22) + '</span><div class="cc-tx"><h2>¿Lo vemos con los datos de su planta?</h2><p class="sub">Le mostramos cómo quedaría con sus contratistas, sus casetas y sus reglas.</p></div><div class="cc-acc">' +
      (mail ? '<a class="btn prim" href="' + esc(mail) + '" data-contacto>' + I('correo', 18) + 'Hablemos de su planta</a>' : '') +
      (wa ? '<a class="btn sec" href="' + esc(wa) + '" target="_blank" rel="noopener">' + I('mensaje', 18) + 'WhatsApp</a>' : '') +
      '<button class="btn fant" type="button" data-compartir>' + I('compartir', 18) + 'Compartir con mi equipo</button></div></section>';
  }
  async function compartir(b) {
    const r = RD.contacto && RD.contacto.compartir ? await RD.contacto.compartir() : 'no';
    if (r === 'copiado') A.toast('Enlace copiado', 'ok', 'Compártalo con su equipo: abre la portada de la demostración');
    else if (r === 'no') A.toast('No se pudo copiar el enlace', 'aviso', RD.contacto.portada());
    void b;
  }
  /* Una tarjeta de módulo: su icono, qué es y un dato en vivo (con su línea de los últimos días). */
  function modulo(r, icono, tono, titulo, sub, texto, dato, chispa, extra) {
    return '<a class="modulo" href="' + r + '"><span class="m-ir">' + I('flecha', 18) + '</span><div class="m-cab"><span class="m-ic ' + (tono || '') + '">' + I(icono, 24) + '</span><div><b class="m-t">' + esc(titulo) + '</b><small>' + esc(sub) + '</small></div></div>' +
      (texto ? '<p>' + esc(texto) + '</p>' : '') + (extra || '') + (dato || chispa ? '<div class="m-dato"><b>' + (dato || '') + '</b>' + (chispa || '') + '</div>' : '') + '</a>';
  }
  VISTAS.inicio = {
    yo: () => ({ quien: 'Invitado', rol: '' }),
    montar(el) { const b = $('[data-compartir]', el); if (b) b.onclick = () => compartir(b); },
    render(E) {
      const k = D.kpis(E), dias = D.ultimosDias(14), emp = Object.values(E.empresas);
      const entradas = D.porDia(E.accesos, dias, a => a.tipo === 'E'), tomas = D.porDia(E.medico, dias), inc = D.porDia(E.incidencias, dias);
      const docs = D.porDia(Object.values(E.docs).map(d => ({ t: d.subido })), dias);
      const vivo = S.practica() ? 'Visita guiada · sólo en este equipo' : S.conexion === 'en_vivo' ? 'En vivo · sala ' + S.codigo : S.modo === 'local' ? 'Sólo este equipo · sala ' + S.codigo : 'Sala ' + S.codigo;
      // Una sola cabecera (sin franja azul: el azul se queda en la invitación a la visita) y los módulos como enlaces
      let h = '<div class="wrap"><section class="inicio-hero"><span class="ih-vivo' + (S.conexion === 'en_vivo' && !S.practica() ? ' vivo' : '') + '"><i></i>' + esc(vivo) + '</span><h1>' + esc(E.planta.nombre) + ' · demostración</h1><p>Elija un perfil. Lo que pasa en uno se ve en los demás equipos de la sala al momento: ábrala en un teléfono, una tableta y una computadora a la vez.</p>' +
        '<nav class="chips-h" aria-label="Módulos"><a href="#/admin">' + I('documentos', 15) + 'Revisión documental</a><a href="#/caseta">' + I('barrera', 15) + 'Control de accesos</a><a href="#/medico">' + I('pulso', 15) + 'Servicio médico</a><a href="#/supervisor">' + I('casco', 15) + 'Incidencias</a><a href="#/planta">' + I('grafica', 15) + 'Tablero del cliente</a></nav></section>' +
        tarjetaVisita(E);
      h += '<div class="seccion-t">En la planta</div><div class="modulos perfiles">' +
        modulo('#/planta', 'grafica', 'mod-tab', 'Tablero de la planta', 'El cliente, en tiempo real', 'Accesos, contratistas, servicio médico e incidencias, con gráficas, Excel y alertas.', k.dentro + '<small> dentro ahora</small>', Gr.chispa(entradas)) +
        modulo('#/caseta', 'barrera', 'mod-acc', 'Caseta', 'Control de accesos', 'Escanea el QR: verde si puede entrar; rojo con el motivo si no. También registra las incidencias del ingreso.', k.entradasHoy + '<small> entradas hoy</small>', Gr.chispa(entradas, Gr.C.verde)) +
        modulo('#/medico', 'pulso', 'mod-med', 'Servicio médico', 'Tensión arterial · NOM-030-SSA2-2009', 'La toma de cada trabajador al llegar: apto o no apto al momento, con los límites del médico de su planta, y la planta lo ve en su tablero.', k.tomasHoy + '<small> tomas hoy</small>', Gr.chispa(tomas, Gr.C.teal || '#0F766E')) +
        modulo('#/supervisor', 'casco', 'mod-ope', 'Supervisor de seguridad', 'Incidencias en área operativa', 'Escanea el QR del trabajador, elige qué pasó y agrega una foto: llega a la planta y a su contratista.', k.incAbiertas + '<small> abiertas</small>', Gr.chispa(inc, Gr.C.naranja)) +
        '</div><div class="seccion-t">Revisión documental</div><div class="modulos">' +
        modulo('#/admin', 'escudo', 'mod-doc', 'Administración AVBA', 'Proveedores, reglas e indicadores', 'Da de alta a los proveedores, define qué documentos se piden y sigue cada fase.', k.habilitadas + '<small> de ' + k.empresas + ' habilitados</small>', Gr.chispa(docs)) +
        modulo('#/revisor', 'revisar', 'mod-doc', 'Revisor documental', 'La cola de revisión', 'Sólo llega lo que ya pasó la validación automática: aprobar, pedir corrección o rechazar.', k.cola + '<small> en la cola</small>') +
        modulo('#/ocr', 'escaner', 'gris', 'Prueba de OCR', 'Sólo en este equipo', 'Lee la foto de un documento aquí mismo (no se sube) y mira qué detecta la validación automática.', '') +
        '</div><section class="card portales"><h2>' + I('edificio', 20) + ' Portales de los proveedores <span class="der hint">Cada uno ve sólo lo suyo</span></h2><div class="lista">' +
        emp.map(e => {
          const s = D.estadoEmpresa(E, e), per = D.personasDe(E, e.id), ap = per.filter(p => D.estadoPersona(E, p).codigo === 'apto').length;
          return '<a class="fila clic portal" href="#/proveedor/' + e.id + '" data-k="ini-' + e.id + '" data-e="' + s.codigo + '"><span class="fila-ic ' + ({ ok: 'ok', revision: '', mal: 'mal' })[s.codigo] + '">' + I(e.padre ? 'capas' : 'edificio', 19) + '</span><div class="cuerpo"><b>' + esc(corta(e.razon)) + '</b><small>' + (e.padre ? 'Subcontratista de ' + esc(corta(E.empresas[e.padre].razon)) : esc(e.servicio || 'Contratista')) + '</small>' +
            '<div class="portal-av">' + Gr.medidor(s.avance, { ok: Gr.C.verde, revision: Gr.C.azul, mal: Gr.C.rojo }[s.codigo], '#edf1f6') + '<span>' + Math.round(s.avance * 100) + '% de sus documentos · ' + (per.length ? ap + ' de ' + RD.plural(per.length, 'persona apta', 'personas aptas') : 'sin personal registrado') + '</span></div></div><div class="der">' + A.chipEmpresa(s) + '</div></a>';
        }).join('') + '</div></section>';
      return h + contacto(E, 'pantalla de perfiles');
    }
  };

  /* La invitación a la visita guiada (js/rd-tour.js): en una sala de la demostración abre una PRÁCTICA nueva (sólo en este
     equipo, no cambia la sala); dentro de la práctica, la retoma. */
  /* urlVisita(E[, guion][, cap]): guion 'planta' | 'contratista' (sin él, el principal: RD.TOUR.principal()); cap, la clave
     de un capítulo (la visita empieza ahí, con la práctica preparada). */
  const urlVisita = (E, guion, cap) => 'app.html?tour=nueva&planta=' + encodeURIComponent(E.planta.nombre) + (guion ? '&guion=' + encodeURIComponent(guion) : '') + (cap ? '&cap=' + encodeURIComponent(cap) : '');
  function tarjetaVisita(E, guion) {
    const practica = S.practica(), T = RD.TOUR;
    const g = guion || (T && T.principal ? T.principal() : 'contratista'), planta = g === 'planta';
    return '<a class="vg-invita" ' + (practica ? 'href="#" data-vg-retomar' : 'href="' + esc(urlVisita(E, guion)) + '"') + '><span class="vg-invita-ic">' + I('play', 20) + '</span><span class="vg-invita-tx"><b>' +
      (practica ? 'Retomar la visita guiada' : planta ? 'Visita guiada: un turno en su planta' : 'Visita guiada: el camino del proveedor') + '</b><small>' +
      (practica ? 'Sigue donde se quedó.' : planta ? 'Interactiva, unos 5 minutos: lo que AVBA cuida en su planta. Es una práctica: no cambia esta demostración.'
        : 'Interactiva, unos 6 minutos: de la invitación de AVBA a la caseta. Es una práctica: no cambia esta demostración.') + '</small></span><span class="vg-invita-ir" aria-hidden="true">' + I('flecha', 20) + '</span></a>';
  }
  RD.urlVisita = urlVisita;

  /* ───────────────────────── Administración AVBA ───────────────────────── */
  VISTAS.admin = {
    yo: () => ({ quien: D.USUARIOS.admin, rol: 'admin' }),
    render(E, partes) {
      const tab = partes[0] || 'resumen';
      let h = '<div class="wrap">' + cabeza('escudo', 'Administración AVBA', 'Revisión documental de contratistas · ' + esc(E.planta.nombre) + ' <span class="en-vivo">En vivo</span>', '<button class="btn prim" data-alta-emp>' + I('mas', 18) + 'Dar de alta proveedor</button>', 'mod-doc');
      h += tabs('#/admin/', tab, [['resumen', 'Resumen'], ['proveedores', 'Proveedores'], ['matriz', 'Matriz documental'], ['avisos', 'Avisos enviados'], ['bitacora', 'Bitácora']]);
      h += ({ resumen: adminResumen, proveedores: adminProveedores, matriz: adminMatriz, avisos: adminAvisos, bitacora: adminBitacora }[tab] || adminResumen)(E);
      return h + '</div>';
    },
    montar(el, E, partes) {
      const b = $('[data-alta-emp]', el); if (b) b.onclick = () => A.altaEmpresa(null);
      const tab = partes[0] || 'resumen';
      if (tab === 'matriz') montarMatriz(el);
      if (tab === 'avisos') { const r = $('[data-resumen-faltantes]', el); if (r) r.onclick = () => resumenFaltantes(); }
      if (tab === 'bitacora') { const q = $('#bit-q', el); if (q) q.oninput = () => filtrar(el, q.value, '[data-bit]'); filtrar(el, q ? q.value : '', '[data-bit]'); }
      $$('[data-faltantes]', el).forEach(x => x.onclick = () => resumenFaltantes(x.dataset.faltantes));
    }
  };
  function filtrar(el, q, sel) {
    const t = V.norm(q);
    $$(sel, el).forEach(x => { x.hidden = !!t && !V.norm(x.textContent).includes(t); });
  }
  /* Los indicadores de la revisión documental (Administración y la planta). */
  function kpisRevision(E) {
    const k = D.kpis(E), dias = D.ultimosDias(14), docs = Object.values(E.docs);
    const recibidos = D.porDia(docs.map(d => ({ t: d.subido })), dias);
    const regresados = D.porDia(docs.filter(d => d.auto.veredicto === 'rechazado').map(d => ({ t: d.subido })), dias);
    return '<div class="kpis">' +
      Gr.indicador({ icono: 'edificio', valor: k.habilitadas, de: k.empresas, etiqueta: 'Proveedores habilitados', tono: k.habilitadas === k.empresas ? 'ok' : 'aviso', medidor: k.empresas ? k.habilitadas / k.empresas : 0, color: Gr.C.verde, k: 'k-hab', e: k.habilitadas }) +
      Gr.indicador({ icono: 'usuarios', valor: k.aptos, de: k.personas, etiqueta: 'Personas aptas para ingresar', tono: 'ok', medidor: k.personas ? k.aptos / k.personas : 0, color: Gr.C.verde, k: 'k-aptos', e: k.aptos }) +
      Gr.indicador({ icono: 'revisar', valor: k.cola, etiqueta: 'Documentos en revisión', nota: k.colaAlertas ? k.colaAlertas + ' con avisos de la validación automática' : 'Sin avisos de la validación automática', k: 'k-cola', e: k.cola }) +
      Gr.indicador({ icono: 'rayo', valor: k.autoRechazados, etiqueta: 'Regresados solos por la validación automática', tono: 'mor', chispa: regresados, color: '#6b21a8', nota: 'Nunca llegaron a un revisor', k: 'k-auto', e: k.autoRechazados }) +
      Gr.indicador({ icono: 'reloj', valor: k.promRevisionMin ? A.duracion(k.promRevisionMin) : '—', etiqueta: 'Tiempo promedio de revisión', nota: recibidos.reduce((a, b) => a + b, 0) + ' documentos en 14 días', chispa: recibidos }) +
      Gr.indicador({ icono: 'calendario', valor: k.porVencer.length, etiqueta: 'Documentos que vencen en 30 días', tono: k.porVencer.length ? 'aviso' : 'ok', nota: 'Se avisa al proveedor ' + E.matriz.politica.avisoDias + ' días antes', k: 'k-vence', e: k.porVencer.length }) +
      '</div>';
  }
  /* Personas aptas, en revisión y no aptas de cada proveedor (barras apiladas con los colores de estatus). */
  function barrasCumplimiento(E, ruta) {
    const filas = Object.values(E.empresas).map(e => {
      const per = D.personasDe(E, e.id), c = { apto: 0, revision: 0, no_apto: 0 };
      for (const p of per) c[D.estadoPersona(E, p).codigo]++;
      const s = D.estadoEmpresa(E, e);
      return { et: corta(e.razon), sub: (e.padre ? 'Subcontratista · ' : '') + D.TXT_EMPRESA[s.codigo] + ' · ' + Math.round(s.avance * 100) + '% de sus documentos', valores: [c.apto, c.revision, c.no_apto], k: 'cb-' + e.id, e: c.apto + '.' + c.revision + '.' + c.no_apto,
        ic: '<span class="fila-ic ' + ({ ok: 'ok', revision: '', mal: 'mal' })[s.codigo] + '" style="width:30px;height:30px;border-radius:9px">' + I({ ok: 'ok', revision: 'reloj', mal: 'prohibido' }[s.codigo], 16) + '</span>', tot: per.length, id: e.id };
    }).sort((a, b) => b.tot - a.tot);
    const series = [{ nombre: 'Aptas para ingresar', color: Gr.C.verde }, { nombre: 'En revisión', color: Gr.C.azul }, { nombre: 'No pueden ingresar', color: Gr.C.rojo }];
    return Gr.figura({ titulo: 'Cumplimiento por proveedor', sub: 'Su personal, según su documentación de hoy', icono: 'usuarios', id: 'g-cumpl',
      leyenda: [{ nombre: 'Aptas', color: Gr.C.verde, icono: 'ok' }, { nombre: 'En revisión', color: Gr.C.azul, icono: 'reloj' }, { nombre: 'No pueden ingresar', color: Gr.C.rojo, icono: 'prohibido' }],
      cuerpo: Gr.barras({ filas, series, unidad: 'personas' }),
      tabla: Gr.tabla(['Proveedor', 'Aptas', 'En revisión', 'No pueden ingresar'], filas.map(f => [f.et, f.valores[0], f.valores[1], f.valores[2]])),
      der: ruta ? '<a class="btn fant peq" href="' + ruta + '">Ver todos ›</a>' : '' });
  }
  function adminResumen(E) {
    const docs = Object.values(E.docs), k = D.kpis(E), dias = D.ultimosDias(14);
    const validos = docs.filter(d => d.auto.veredicto !== 'rechazado').length, aprobados = docs.filter(d => d.rev && d.rev.decision === 'aprobado').length;
    const vig = docs.filter(d => d.rev && d.rev.decision === 'aprobado' && D.OK(D.estadoDoc(E, d).c)).length;
    const pasaron = D.porDia(docs.filter(d => d.auto.veredicto !== 'rechazado').map(d => ({ t: d.subido })), dias);
    const regresados = D.porDia(docs.filter(d => d.auto.veredicto === 'rechazado').map(d => ({ t: d.subido })), dias);
    const colDocs = Gr.figura({ titulo: 'Documentos recibidos · 14 días', sub: 'La validación automática regresa al momento lo que no sirve', icono: 'documentos', id: 'g-docs',
      leyenda: [{ nombre: 'Pasaron la validación automática', color: Gr.C.verde, icono: 'ok' }, { nombre: 'Regresados solos al proveedor', color: Gr.C.rojo, icono: 'mal' }],
      cuerpo: Gr.lugar({ tipo: 'columnas', clave: 'adm-docs', alto: 230, cats: dias.map(d => ({ et: d.et, corto: d.corto, hoy: d.hoy, tt: d.hoy ? 'Hoy' : d.et })), series: [{ nombre: 'Pasaron', color: Gr.C.verde, valores: pasaron }, { nombre: 'Regresados', color: Gr.C.rojo, valores: regresados }], resumen: 'Documentos recibidos por día' }),
      tabla: Gr.tabla(['Día', 'Pasaron', 'Regresados'], dias.map((d, i) => [d.hoy ? 'Hoy' : d.et, pasaron[i], regresados[i]])) });
    const embudo = Gr.figura({ titulo: 'Fases de la revisión documental', sub: 'De lo que suben los proveedores a lo que hoy da acceso', icono: 'capas', id: 'g-embudo',
      cuerpo: Gr.embudo([{ et: 'Documentos subidos', valor: docs.length }, { et: 'Válidos en la validación automática (OCR y reglas)', valor: validos }, { et: 'Aprobados en la revisión documental', valor: aprobados }, { et: 'Aprobados y vigentes hoy', valor: vig }]),
      pie: '<p class="hint" style="margin-top:12px">' + (k.autoRechazados === 1 ? '1 documento no llegó a un revisor' : k.autoRechazados + ' documentos no llegaron a un revisor') + ': la validación automática los regresó con el motivo.</p>',
      tabla: Gr.tabla(['Fase', 'Documentos'], [['Subidos', docs.length], ['Válidos (validación automática)', validos], ['Aprobados', aprobados], ['Aprobados y vigentes hoy', vig]]) });
    const vence = '<section class="card"><h2>' + I('calendario', 20) + ' Próximos vencimientos</h2>' + (k.porVencer.length ? '<div class="lista">' + k.porVencer.slice(0, 5).map(v => '<div class="fila"><span class="fila-ic ' + (v.n <= E.matriz.politica.avisoDias ? 'aviso' : '') + '">' + I('reloj', 18) + '</span><div class="cuerpo"><b>' + esc(v.nombre) + '</b><small>' + esc(v.pid ? RD.nombreVis(v.quien) : corta(v.quien)) + (v.pid ? ' · ' + esc(corta(v.empresa)) : '') + '</small></div><span class="chip ' + (v.n <= E.matriz.politica.avisoDias ? 'aviso' : 'info') + '">' + (v.n <= 0 ? 'hoy' : 'en ' + v.n + ' días') + '</span></div>').join('') + '</div>' : '<div class="vacio">Nada vence en los próximos 30 días.</div>') +
      (k.porVencer.length > 5 ? '<p class="hint" style="padding:8px 6px 0">y ' + (k.porVencer.length - 5) + ' más en los próximos 30 días</p>' : '') + '<p class="hint" style="margin-top:8px">Al vencer, el acceso se bloquea solo y se avisa al proveedor.</p></section>';
    return kpisRevision(E) + '<div class="grid-21">' + colDocs + embudo + '</div><div class="grid-21">' + barrasCumplimiento(E, '#/admin/proveedores') + vence + '</div>';
  }
  function listaEmpresas(E, conAcciones) {
    const raiz = Object.values(E.empresas).filter(e => !e.padre);
    const fila = (e, nivel) => {
      const s = D.estadoEmpresa(E, e), per = D.personasDe(E, e.id), aptos = per.filter(p => D.estadoPersona(E, p).codigo === 'apto').length;
      const inv = e.invitacion && !e.invitacion.entro ? ' · Invitación enviada ' + A.tiempo(e.invitacion.t) + ', aún no entra' : '';
      let h = '<div class="fila" data-k="emp-' + e.id + '" data-e="' + s.codigo + '" style="padding-left:' + (4 + nivel * 26) + 'px">' + (nivel ? '<span class="hint" aria-hidden="true">' + I('capas', 14) + '</span>' : '') +
        '<span class="fila-ic ' + ({ ok: 'ok', revision: '', mal: 'mal' })[s.codigo] + '">' + I(e.padre ? 'capas' : 'edificio', 19) + '</span>' +
        '<div class="cuerpo"><b>' + esc(corta(e.razon)) + '</b><small>' + (e.padre ? 'Subcontratista · ' : '') + esc(e.servicio || '') + ' · RFC ' + esc(e.rfc) + inv + '</small>' +
        '<small>' + (s.codigo === 'ok' ? 'Documentación de la empresa completa' : esc(s.motivos.slice(0, 2).join(' · ') || (s.revision.length ? RD.plural(s.revision.length, 'documento', 'documentos') + ' en revisión' : ''))) + '</small>' +
        '<div style="display:flex;gap:4px 10px;align-items:center;margin-top:6px;flex-wrap:wrap">' + A.avance(s.avance, s.codigo === 'mal' ? 'mal' : s.codigo === 'revision' ? 'rev' : '') + '<span class="hint">' + Math.round(s.avance * 100) + '% · ' + aptos + ' de ' + RD.plural(per.length, 'persona apta', 'personas aptas') + '</span></div></div>' +
        '<div class="der">' + A.chipEmpresa(s) + (conAcciones ? '<a class="btn fant peq" href="#/proveedor/' + e.id + '">Ver portal ›</a>' : '') + '</div></div>';
      for (const sub of D.subsDe(E, e.id)) h += fila(sub, nivel + 1);
      return h;
    };
    return '<div class="lista">' + raiz.map(e => fila(e, 0)).join('') + '</div>';
  }
  function adminProveedores(E) {
    return '<div class="card"><h2>Proveedores y subcontratistas <span class="der"><button class="btn sec peq" data-faltantes="">' + I('correo', 15) + 'Mandar a todos su resumen de faltantes</button></span></h2>' + listaEmpresas(E, true) + '</div>' +
      '<p class="hint">Cada proveedor entra a su portal con el enlace de su invitación (en producción, con usuario y contraseña, y la verificación en dos pasos).</p>';
  }
  function adminMatriz(E) {
    const m = E.matriz, pol = m.politica;
    const tipo = (k, on) => '<label class="op-check' + (on ? ' on' : '') + '"><input type="checkbox" data-mat="' + k + '"' + (on ? ' checked' : '') + '> ' + I(D.TIPOS[k].icono, 16) + ' ' + esc(D.TIPOS[k].nombre) + '</label>';
    return '<div class="card"><h2>Matriz documental · ' + esc(E.planta.nombre) + '</h2><p class="sub" style="margin-bottom:12px">Lo que se pide a cada empresa y a cada persona. Al guardar, el estatus de todos se recalcula al momento en todos los equipos (la caseta incluida).</p>' +
      '<h4 style="margin:6px 0">De la empresa</h4><div class="opciones">' + Object.keys(m.empresa).map(k => tipo(k, m.empresa[k])).join('') + '</div>' +
      '<h4 style="margin:14px 0 6px">De cada persona</h4><div class="opciones">' + Object.keys(m.persona).map(k => tipo(k, m.persona[k])).join('') + '</div>' +
      '<h4 style="margin:14px 0 6px">Por actividad de riesgo</h4><label class="op-check' + (m.actividades ? ' on' : '') + '"><input type="checkbox" data-mat-act' + (m.actividades ? ' checked' : '') + '> Pedir el DC-3 de cada actividad de riesgo y la licencia a quien conduce</label>' +
      '<div class="tabla-scroll" style="margin-top:8px"><table class="tabla"><thead><tr><th>Actividad</th><th>Norma</th><th>Documento que se pide</th></tr></thead><tbody>' + Object.values(D.ACTIVIDADES).map(a => '<tr><td class="con-ic">' + I(a.icono, 16) + ' ' + esc(a.nombre) + '</td><td>' + esc(a.nom || '—') + '</td><td>' + a.docs.map(d => esc(D.TIPOS[d].nombre)).join(', ') + '</td></tr>').join('') + '</tbody></table></div>' +
      '<h4 style="margin:16px 0 6px">Reglas de vigencia</h4><div class="fila-campos">' +
      num('avisoDias', 'Avisar antes de vencer (días)', pol.avisoDias) + num('opinionDias', 'Opiniones de cumplimiento válidas (días)', pol.opinionDias) + num('imssDias', 'Constancia del IMSS válida (días)', pol.imssDias) +
      num('medicoMeses', 'Examen médico (meses)', pol.medicoMeses) + num('induccionMeses', 'Inducción (meses)', pol.induccionMeses) + num('dc3Meses', 'DC-3 (meses)', pol.dc3Meses) +
      num('csfDias', 'Constancia de situación fiscal (días)', pol.csfDias) + num('polizaMin', 'Suma asegurada mínima ($)', pol.polizaMin) + num('repseAnios', 'Registro REPSE (años)', pol.repseAnios) + '</div>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:6px"><button class="btn prim" data-guardar-matriz>Guardar cambios</button></div></div>';
    function num(k, t, v) { return '<div class="campo"><label for="pol-' + k + '">' + esc(t) + '</label><input type="number" min="1" id="pol-' + k + '" data-pol="' + k + '" value="' + v + '" data-keep="pol-' + k + '"></div>'; }
  }
  function montarMatriz(el) {
    $$('[data-mat],[data-mat-act]', el).forEach(i => i.onchange = () => i.parentNode.classList.toggle('on', i.checked));
    $('[data-guardar-matriz]', el).onclick = () => {
      const E = S.E, m = { empresa: {}, persona: {}, politica: {} }, cambios = [];
      $$('[data-mat]', el).forEach(i => {
        const k = i.dataset.mat, amb = D.TIPOS[k].ambito;
        m[amb][k] = i.checked;
        if (E.matriz[amb][k] !== i.checked) cambios.push((i.checked ? 'Se pide: ' : 'Ya no se pide: ') + D.TIPOS[k].nombre);
      });
      m.actividades = $('[data-mat-act]', el).checked;
      if (m.actividades !== E.matriz.actividades) cambios.push(m.actividades ? 'Se piden los DC-3 por actividad' : 'Ya no se piden los DC-3 por actividad');
      $$('[data-pol]', el).forEach(i => { const v = +i.value; if (v > 0) { m.politica[i.dataset.pol] = v; if (E.matriz.politica[i.dataset.pol] !== v) cambios.push(i.previousElementSibling.textContent + ': ' + v); } });
      if (!cambios.length) { A.toast('No cambió nada', 'info'); return; }
      S.emitir({ k: 'matriz', m, resumen: cambios.join(' · ') });
      A.toast('Matriz documental actualizada', 'ok', cambios.join(' · '));
    };
  }
  function adminAvisos(E) {
    const l = E.avisos.slice().sort((a, b) => b.t - a.t);
    return '<div class="card"><h2>Avisos enviados <span class="der"><button class="btn sec peq" data-resumen-faltantes>' + I('correo', 15) + 'Mandar el resumen de faltantes a todos</button></span></h2><p class="sub" style="margin-bottom:8px">Cada aviso se ve al momento en el portal y sale por correo (en la demostración no se manda: «Ver el correo»).</p>' +
      l.slice(0, 120).map(a => '<div class="aviso-it">' + icAviso(a.tipo) + '<div><b>' + esc(A.sinSimbolo(a.titulo)) + '</b><div class="tx">' + esc(a.texto) + '</div><div class="meta">Para: <b>' + esc(a.para === 'avba' ? 'Revisión AVBA' : a.para === 'planta' ? 'Planta' : corta((E.empresas[a.para] || {}).razon || a.para)) + '</b> · ' + A.tiempo(a.t) + ' <a href="#" data-aviso="' + esc(a.u) + '">Ver el correo ›</a></div></div></div>').join('') + '</div>';
  }
  function resumenFaltantes(soloEmp) {
    const E = S.E;
    let n = 0;
    for (const e of Object.values(E.empresas)) {
      if (soloEmp && soloEmp !== e.id) continue;
      const s = D.estadoEmpresa(E, e), lineas = [];
      if (s.malos.length) lineas.push('DOCUMENTOS DE LA EMPRESA:\n' + s.malos.map(r => '  • ' + D.motivoReq(r)).join('\n'));
      for (const p of D.personasDe(E, e.id)) {
        const st = D.estadoPersona(E, p);
        if (st.malos.length) lineas.push(D.nombre(p) + ' (' + st.malos.length + '):\n' + st.malos.map(r => '  • ' + D.motivoReq(r)).join('\n'));
      }
      if (!lineas.length) continue;
      S.emitir({ k: 'aviso_manual', para: e.id, tipo: 'aviso', titulo: 'Resumen de documentación pendiente', texto: 'Para que su personal pueda ingresar a ' + E.planta.nombre + ' falta:\n\n' + lineas.join('\n\n') });
      n++;
    }
    A.toast(n ? 'Resumen de faltantes enviado a ' + n + ' proveedor' + (n > 1 ? 'es' : '') : 'Ningún proveedor tiene faltantes', n ? 'ok' : 'info');
  }
  function adminBitacora(E) {
    const l = E.bitacora.slice().sort((a, b) => b.t - a.t).slice(0, 400);
    return '<div class="card"><h2>Bitácora (auditoría)</h2><p class="sub" style="margin-bottom:8px">La bitácora de lo importante: quién registró, aprobó o quitó, y cuándo (documentos, revisiones, cambios de reglas y accesos).</p><div class="buscar"><input class="txt" type="search" id="bit-q" placeholder="Buscar persona, empresa, documento…" data-keep="bit-q"></div>' +
      '<div class="tabla-scroll"><table class="tabla"><thead><tr><th>Cuándo</th><th>Quién</th><th>Qué</th><th>Detalle</th></tr></thead><tbody>' +
      l.map(b => '<tr data-bit><td class="nowrap">' + A.tiempo(b.t) + '</td><td>' + esc(b.quien) + '</td><td><b>' + esc(b.accion) + '</b></td><td>' + esc(b.detalle) + '</td></tr>').join('') + '</tbody></table></div></div>';
  }

  /* ───────────────────────── Revisor documental ───────────────────────── */
  VISTAS.revisor = {
    yo: () => ({ quien: D.USUARIOS.revisor, rol: 'revisor' }),
    render(E, partes) {
      if (partes[0] && E.docs[partes[0]]) return revisionDoc(E, E.docs[partes[0]]);
      const cola = D.cola(E), k = D.kpis(E), filtro = RD.estado.filtroCola || 'todos';
      const lista = cola.filter(d => filtro === 'todos' || (filtro === 'alertas' && d.auto.veredicto === 'observado') || (filtro === 'empresa' && d.ambito === 'empresa') || (filtro === 'personas' && d.ambito === 'persona'));
      const dias = D.ultimosDias(14), revisados = Object.values(E.docs).filter(d => d.rev && d.rev.por !== 'Sistema').map(d => ({ t: d.rev.t }));
      return '<div class="wrap">' + cabeza('revisar', 'Revisión documental', 'Laura Méndez · Revisora AVBA. Aquí sólo llegan los documentos que pasaron la validación automática.', '', 'mod-doc') +
        '<div class="kpis">' + Gr.indicador({ icono: 'lista', valor: k.cola, etiqueta: 'En la cola', k: 'r-cola', e: k.cola, nota: k.masVieja ? 'El más antiguo: ' + A.tiempo(k.masVieja) : 'Sin pendientes' }) +
        Gr.indicador({ icono: 'alerta', valor: k.colaAlertas, etiqueta: 'Con avisos de la validación automática', tono: 'aviso', k: 'r-alertas', e: k.colaAlertas }) +
        Gr.indicador({ icono: 'ok', valor: k.revisadosHoy, etiqueta: 'Revisados hoy', tono: 'ok', chispa: D.porDia(revisados, dias), color: Gr.C.verde, k: 'r-hoy', e: k.revisadosHoy }) +
        Gr.indicador({ icono: 'rayo', valor: k.autoRechazados, etiqueta: 'Regresados solos (no llegaron aquí)', tono: 'mor', nota: 'Los regresó la validación automática' }) + '</div>' +
        (cola.filter(d => d.auto.veredicto === 'valido').length ? '<div class="atajo solo-presentador">' + I('play', 16) + '<b>Atajo de quien presenta:</b> <span>aprobar de una vez ' + (n => n === 1 ? 'el documento válido' : 'los ' + n + ' documentos válidos')(cola.filter(d => d.auto.veredicto === 'valido').length) + ' sin avisos.</span> <button class="btn fant peq" data-aprobar-validos>Aprobar los válidos</button></div>' : '') +
        '<div class="card"><h2>' + I('lista', 20) + ' Cola de revisión</h2><div class="filtros">' + [['todos', 'Todos (' + cola.length + ')'], ['alertas', 'Con avisos'], ['personas', 'De personas'], ['empresa', 'De empresas']].map(f => '<button data-filtro="' + f[0] + '" class="' + (f[0] === filtro ? 'act' : '') + '">' + f[1] + '</button>').join('') + '</div>' +
        (lista.length ? '<div class="lista">' + lista.map(d => {
          const emp = empresaDe(E, d);
          return '<div class="fila clic" data-ir="#/revisor/' + d.id + '" data-k="cola-' + d.id + '" data-e="' + d.auto.veredicto + '"><span class="fila-ic ' + (d.auto.veredicto === 'observado' ? 'aviso' : '') + '">' + I(D.TIPOS[d.tipo].icono, 19) + '</span><div class="cuerpo"><b>' + esc(D.TIPOS[d.tipo].nombre) + '</b><small>' + esc(quienEs(E, d)) + (d.ambito === 'persona' ? ' · ' + esc(corta(emp.razon)) : '') + '</small><small>Subido ' + A.tiempo(d.subido) + ' · ' + esc(A.motorOcr(d)) + '</small></div>' +
            '<div class="der">' + (d.auto.veredicto === 'observado' ? '<span class="chip aviso">' + I('alerta', 13) + RD.plural(d.auto.checks.filter(c => c.n === 'aviso').length, 'aviso', 'avisos') + '</span>' : '<span class="chip ok">' + I('ok', 13) + 'Válido</span>') + '<span class="btn prim peq">Revisar ›</span></div></div>';
        }).join('') + '</div>' : '<div class="vacio">' + I('ok', 22) + '<br>No hay documentos pendientes. Lo que suban los proveedores aparece aquí al momento.</div>') + '</div></div>';
    },
    montar(el, E, partes) {
      $$('[data-filtro]', el).forEach(b => b.onclick = () => { RD.estado.filtroCola = b.dataset.filtro; RD.pintar(); });
      const ap = $('[data-aprobar-validos]', el);
      if (ap) ap.onclick = async () => {
        const l = D.cola(S.E).filter(d => d.auto.veredicto === 'valido');
        if (!await A.confirmar('Aprobar ' + l.length + ' documentos', 'Es un atajo para la demostración: se aprueban sin abrir cada uno. En la operación real cada documento se revisa con su lista de verificación.', 'Aprobar')) return;
        for (const d of l) { S.emitir({ k: 'doc_rev', id: d.id, decision: 'aprobado', motivo: '', comentario: '', checklist: { atajo: true }, vigencia: d.vigencia }); await new Promise(r => setTimeout(r, 60)); }
        A.toast(l.length + ' documentos aprobados', 'ok');
      };
      if (partes[0] && E.docs[partes[0]]) montarRevision(el, E.docs[partes[0]]);
    }
  };
  function revisionDoc(E, d) {
    const emp = empresaDe(E, d), per = d.ambito === 'persona' ? E.personas[d.owner] : null, e = D.estadoDoc(E, d), def = D.TIPOS[d.tipo];
    const pendiente = !d.rev && d.auto.veredicto !== 'rechazado';
    const cola = D.cola(E), pos = cola.findIndex(x => x.id === d.id);
    return '<div class="wrap"><div class="cabeza"><div><a href="#/revisor" class="volver">‹ Cola de revisión</a><h1 class="con-ic" style="margin-top:4px">' + I(def.icono, 26) + ' ' + esc(def.nombre) + '</h1><p class="sub">' + esc(per ? nom(per) + ' · ' + (per.puesto || '') + ' · ' : '') + esc(corta(emp.razon)) + '</p></div>' +
      '<div class="acc">' + (pos >= 0 ? '<span class="chip info">' + (pos + 1) + ' de ' + cola.length + ' en la cola</span>' : '') + A.chipDoc(e) + '</div></div>' +
      '<div class="revision"><div class="pegajoso">' + A.visorHtml(d) + '<p class="hint" style="margin-top:6px">Toca el documento para verlo en grande. ' + esc(A.motorOcr(d)) + '</p></div><div>' +
      '<div class="card"><h2>1 · Validación automática</h2>' + A.veredictoHtml(d.auto) + A.checksHtml(d.auto.checks) + (A.datosLeidos(d) ? '<h4 style="margin:12px 0 6px">Datos leídos (OCR) contra el registro</h4>' + A.datosLeidos(d) : '') +
      (d.ocr && d.ocr.texto ? '<details class="mas" data-keep="det-ocr"><summary>Texto completo que leyó el OCR</summary><pre>' + esc(d.ocr.texto) + '</pre></details>' : '') + '</div>' +
      '<div class="card"><h2>2 · Revisión documental</h2>' + (pendiente ?
        '<p class="sub" style="margin-bottom:8px">Lista de verificación de este documento:</p><div class="opciones" style="flex-direction:column;align-items:stretch">' + def.checklist.map((c, i) => '<label class="op-check"><input type="checkbox" data-chk="' + i + '" data-keep="chk-' + d.id + '-' + i + '"> ' + esc(c) + '</label>').join('') + '</div>' +
        '<div class="fila-campos" style="grid-template-columns:minmax(0,1fr) minmax(0,1fr);margin-top:12px"><div class="campo"><label for="rv-vig">Vigente hasta</label><input type="date" id="rv-vig" value="' + (d.vigencia || '') + '" data-keep="vig-' + d.id + '"><span class="ayuda">La calculó la validación automática' + (d.vigencia ? '' : ' (no aplica)') + '; ajústala si el documento dice otra cosa.</span></div>' +
        '<div class="campo"><label for="rv-motivo">Motivo (si no se aprueba)</label><select id="rv-motivo" data-keep="mot-' + d.id + '"><option value="">—</option>' + D.MOTIVOS_OBS.map(x => '<option>' + esc(x) + '</option>').join('') + '</select></div></div>' +
        '<div class="campo"><label for="rv-com">Comentario para el proveedor</label><textarea id="rv-com" data-keep="com-' + d.id + '" placeholder="Qué debe corregir (lo verá en su portal y por correo)"></textarea></div>' +
        '<div data-err></div><div class="decision"><button class="btn verde" data-dec="aprobado">' + I('ok', 18) + 'Aprobar</button><button class="btn ambar" data-dec="observado">' + I('alerta', 18) + 'Pedir corrección</button><button class="btn rojo" data-dec="rechazado">' + I('mal', 18) + 'Rechazar</button></div>'
        : d.rev ? '<p class="decidido ' + d.rev.decision + '">' + I({ aprobado: 'ok', observado: 'alerta', rechazado: 'mal' }[d.rev.decision], 17) + '<b>' + ({ aprobado: 'Aprobado', observado: 'Con observaciones', rechazado: 'Rechazado' }[d.rev.decision]) + '</b>&nbsp;por ' + esc(d.rev.por) + ' · ' + A.tiempo(d.rev.t) + '</p>' + (d.rev.motivo ? '<p class="sub">' + esc(d.rev.motivo) + (d.rev.comentario ? ' — ' + esc(d.rev.comentario) : '') + '</p>' : '')
          : '<p class="sub">La validación automática no lo dejó pasar: regresó al proveedor.</p>') +
      '</div>' + (per ? '<div class="card"><h2>' + esc(nom(per)) + '</h2>' + estatusPersona(D.estadoPersona(E, per)) + '<a class="btn fant peq" href="#/proveedor/' + emp.id + '/p/' + per.id + '">Ver su expediente ›</a></div>' : '') +
      '</div></div></div>';
  }
  function montarRevision(el, d) {
    $$('[data-chk]', el).forEach(i => { i.onchange = () => i.parentNode.classList.toggle('on', i.checked); i.parentNode.classList.toggle('on', i.checked); });
    $$('[data-dec]', el).forEach(b => b.onclick = () => {
      const dec = b.dataset.dec, err = $('[data-err]', el), checks = $$('[data-chk]', el);
      const motivo = $('#rv-motivo').value, com = $('#rv-com').value.trim(), vig = $('#rv-vig').value;
      let fallo = '';
      if (dec === 'aprobado' && checks.some(c => !c.checked)) fallo = 'Para aprobar, marca cada punto de la lista de verificación';
      if (dec !== 'aprobado' && !motivo) fallo = 'Elige el motivo';
      if (dec !== 'aprobado' && !com) fallo = 'Escribe qué debe corregir el proveedor';
      if (fallo) { err.innerHTML = '<div class="error-form" style="margin-top:10px">' + esc(fallo) + '</div>'; return; }
      const sig = D.cola(S.E).filter(x => x.id !== d.id)[0];
      S.emitir({ k: 'doc_rev', id: d.id, decision: dec, motivo: dec === 'aprobado' ? '' : motivo, comentario: com, checklist: Object.fromEntries(checks.map((c, i) => [i, c.checked])), vigencia: vig || d.vigencia });
      A.toast({ aprobado: 'Aprobado', observado: 'Se pidió la corrección', rechazado: 'Rechazado' }[dec] + ': ' + D.TIPOS[d.tipo].nombre, dec === 'aprobado' ? 'ok' : 'aviso', 'El proveedor ya lo ve en su portal');
      location.hash = sig ? '#/revisor/' + sig.id : '#/revisor';
    });
  }

  /* ───────────────────────── Portal del proveedor ───────────────────────── */
  const entrados = {};
  VISTAS.proveedor = {
    yo: (E, partes) => { const e = E.empresas[partes[0]]; return { quien: e ? e.contacto + ' · ' + corta(e.razon) : 'Proveedor', rol: 'proveedor' }; },
    render(E, partes) {
      const emp = E.empresas[partes[0]];
      if (!emp) return '<div class="wrap"><div class="vacio">Ese proveedor no existe en esta demostración. <a href="#/">Elegir perfil</a></div></div>';
      const s = D.estadoEmpresa(E, emp), per = D.personasDe(E, emp.id), subs = D.subsDe(E, emp.id), base = '#/proveedor/' + emp.id + '/';
      if (partes[1] === 'p' && E.personas[partes[2]]) return encabezado() + personaDetalle(E, E.personas[partes[2]], base) + '</div>';
      const tab = partes[1] || 'resumen';
      const aptos = per.filter(p => D.estadoPersona(E, p).codigo === 'apto').length, nl = D.noLeidos(E, emp.id);
      const enRev = s.revision.length + per.reduce((n, p) => n + D.estadoPersona(E, p).revision.length, 0);
      const incAb = (E.incidencias || []).filter(i => i.estado !== 'cerrada' && (E.personas[i.pid] || {}).empresaId === emp.id).length;
      // La invitación a la visita guiada: en la práctica, en cada pestaña (para retomarla); en una sala de la demostración, sólo en el resumen
      const invita = emp.id === 'E4' && !(RD.TOUR && RD.TOUR.activo) && (S.practica() || tab === 'resumen');
      let h = encabezado() + (tab === 'resumen' ? estatusEmpresa(E, emp, s) : '') + (invita ? tarjetaVisita(E, 'contratista') : '') + '<div class="kpis">' +
        Gr.indicador({ icono: 'documentos', valor: s.aprobados.length, de: s.reqs.length, etiqueta: 'Documentos de la empresa aprobados', tono: s.codigo === 'ok' ? 'ok' : s.codigo === 'mal' ? 'mal' : '', medidor: s.avance, color: { ok: Gr.C.verde, revision: Gr.C.azul, mal: Gr.C.rojo }[s.codigo], k: 'p-docs', e: s.aprobados.length }) +
        Gr.indicador({ icono: 'usuarios', valor: aptos, de: per.length, etiqueta: 'Personas aptas para ingresar', tono: 'ok', medidor: per.length ? aptos / per.length : 0, color: Gr.C.verde, k: 'p-aptos', e: aptos }) +
        Gr.indicador({ icono: 'reloj', valor: enRev, etiqueta: 'Documentos en revisión de AVBA', nota: enRev ? 'Te avisamos al terminar' : 'Nada pendiente', k: 'p-rev', e: enRev }) +
        Gr.indicador({ icono: 'campana', valor: nl, etiqueta: 'Avisos sin leer', tono: nl ? 'aviso' : '', nota: incAb ? RD.plural(incAb, 'incidencia abierta', 'incidencias abiertas') + ' de tu personal' : 'En el portal y por correo', k: 'p-avisos', e: nl }) + '</div>' +
        '<div class="atajo solo-presentador">' + I('play', 16) + '<b>Atajo de quien presenta:</b> <span>subir documentos de muestra correctos de todo lo que falta (sin OCR, al momento).</span> <button class="btn fant peq" data-muestras-todo>' + I('rayo', 15) + 'Subir lo que falta</button></div>';
      h += tabs(base, tab, [['resumen', 'Resumen'], ['empresa', 'Documentos de la empresa', s.malos.length || ''], ['personal', 'Personal (' + per.length + ')'], ['subs', 'Subcontratistas (' + subs.length + ')'], ['qr', 'QR y pases'], ['avisos', 'Avisos', nl || '']]);
      if (tab === 'empresa') h += '<div class="card"><h2>Documentos de la empresa</h2>' + s.reqs.map(r => filaReq(r, emp.id, 'empresa', true)).join('') + '</div>';
      else if (tab === 'personal') h += provPersonal(E, emp, per, base);
      else if (tab === 'subs') h += provSubs(E, emp, subs);
      else if (tab === 'qr') h += provQr(E, emp, per);
      else if (tab === 'avisos') h += '<div class="card"><h2>Avisos</h2><p class="sub" style="margin-bottom:6px">Lo mismo que llega por correo a ' + esc(emp.contacto) + ' (' + esc(emp.correo) + ').</p>' + avisosHtml(E, D.avisosPara(E, emp.id), RD.estado.leidoAntes != null ? RD.estado.leidoAntes : (E.leidos[emp.id] || 0)) + '</div>';
      else h += provResumen(E, emp, s, per, base);
      return h + '</div>';
      // Encabezado compacto: el nombre comercial y una línea con el RFC; en el teléfono sin el chip repetido ni las migas
      // (el semáforo de abajo ya lo dice)
      function encabezado() {
        return '<div class="wrap">' + cabeza(emp.padre ? 'capas' : 'edificio', esc(corta(emp.razon)), 'RFC ' + esc(emp.rfc) + ' · ' + esc(emp.servicio || '') + (emp.padre ? ' · Subcontratista de ' + esc(corta(E.empresas[emp.padre].razon)) : ''), A.chipEmpresa(s), { ok: 'verde', revision: '', mal: 'rojo' }[s.codigo], '', '<div class="cab-cadena">' + cadena(E, emp) + '</div>').replace('<div class="cabeza">', '<div class="cabeza cab-prov">');
      }
    },
    montar(el, E, partes) {
      const emp = E.empresas[partes[0]];
      if (!emp) return;
      if (!entrados[emp.id] && emp.invitacion && !emp.invitacion.entro) { entrados[emp.id] = 1; setTimeout(() => S.emitir({ k: 'portal', empresaId: emp.id }), 300); }
      const b = $('[data-muestras-todo]', el); if (b) b.onclick = () => subirMuestras(S.E, emp.id);
      const ap = $('[data-alta-per]', el); if (ap) ap.onclick = () => A.altaPersona(emp.id, id => { location.hash = '#/proveedor/' + emp.id + '/p/' + id; });
      const as = $('[data-alta-sub]', el); if (as) as.onclick = () => A.altaEmpresa(emp.id);
      const q = $('#per-q', el); if (q) { q.oninput = () => filtrar(el, q.value, '[data-buscable]'); filtrar(el, q.value, '[data-buscable]'); }
      const ip = $('[data-imprimir-todos]', el); if (ip) ip.onclick = () => A.imprimirPases(D.personasDe(S.E, emp.id));
      if (partes[1] === 'avisos' && D.noLeidos(E, emp.id)) {
        if (RD.estado.leidoAntes == null) RD.estado.leidoAntes = E.leidos[emp.id] || 0;
        S.emitir({ k: 'leido', para: emp.id });
      } else if (partes[1] !== 'avisos') RD.estado.leidoAntes = null;
      if (partes[1] === 'p') montarPersona(el, E.personas[partes[2]]);
    }
  };
  /* El semáforo de la empresa: va arriba del resumen (en el teléfono, en el primer pantallazo). */
  function estatusEmpresa(E, emp, s) {
    return '<div class="estatus ' + ({ ok: 'ok', revision: 'rev', mal: 'mal' })[s.codigo] + '" data-k="emp-estatus" data-e="' + s.codigo + '"><span class="ico">' + I({ ok: 'ok', revision: 'reloj', mal: 'prohibido' }[s.codigo], 30) + '</span><div><b class="t">' +
      ({ ok: 'SU EMPRESA ESTÁ HABILITADA', revision: 'DOCUMENTACIÓN EN REVISIÓN', mal: 'SU EMPRESA NO ESTÁ HABILITADA' })[s.codigo] + '</b><div>' +
      ({ ok: 'Su personal con la documentación completa puede ingresar a ' + E.planta.nombre + '.', revision: 'No falta nada: AVBA está revisando sus documentos.', mal: 'Mientras no se resuelva, nadie de su personal puede ingresar:' })[s.codigo] + '</div>' +
      (s.codigo === 'mal' ? '<ul>' + s.motivos.map(m => '<li>' + esc(m) + '</li>').join('') + '</ul>' : '') + '</div></div>';
  }
  function provResumen(E, emp, s, per, base) {
    const malos = per.filter(p => D.estadoPersona(E, p).codigo === 'no_apto'), rev = per.filter(p => D.estadoPersona(E, p).codigo === 'revision'), aptos = per.filter(p => D.estadoPersona(E, p).codigo === 'apto');
    let h = '';
    const docsPer = { ok: 0, rev: 0, mal: 0 };
    for (const p of per) for (const r of D.estadoPersona(E, p).reqs) docsPer[D.OK(r.c) ? 'ok' : r.c === 'en_revision' ? 'rev' : 'mal']++;
    if (per.length) h += Gr.figura({ titulo: 'Expediente de tu personal', sub: per.length + ' personas · ' + (docsPer.ok + docsPer.rev + docsPer.mal) + ' documentos que pide la planta', icono: 'documentos', id: 'g-exp-' + emp.id,
      cuerpo: Gr.segmentada([{ nombre: 'Aprobados y vigentes', valor: docsPer.ok, color: Gr.C.verde, icono: I('ok', 14) }, { nombre: 'En revisión', valor: docsPer.rev, color: Gr.C.azul, icono: I('reloj', 14) }, { nombre: 'Faltan o por corregir', valor: docsPer.mal, color: Gr.C.rojo, icono: I('alerta', 14) }]) });
    h += '<div class="card"><h2>' + I('lista', 20) + ' Lo que falta, persona por persona</h2>' + (s.malos.length ? '<div class="req" style="background:#fffaf0;border-radius:10px"><span class="ic">' + I('edificio', 20) + '</span><div><b>Documentos de la empresa</b><span class="est mal">' + esc(s.malos.map(r => D.motivoReq(r)).join(' · ')) + '</span></div><div class="acc"><a class="btn sec peq" href="' + base + 'empresa">Resolver ›</a></div></div>' : '') +
      (malos.length ? malos.map(p => {
        const st = D.estadoPersona(E, p);
        return '<div class="req" data-k="falta-' + p.id + '" data-e="' + st.malos.length + '"><span class="ic">' + M.avatar(p, 32) + '</span><div><b>' + esc(nom(p)) + '</b><span class="est mal">' + esc(st.malos.length ? st.malos.map(r => D.motivoReq(r)).join(' · ') : 'Bloqueado por la empresa') + '</span></div><div class="acc"><a class="btn prim peq" href="' + base + 'p/' + p.id + '">Resolver ›</a></div></div>';
      }).join('') : (s.malos.length ? '' : '<div class="vacio">' + I('ok', 22) + '<br>Ninguna persona tiene documentos pendientes.</div>')) + '</div>';
    h += '<div class="grid2"><div class="card"><h2><span class="fila-ic" style="width:32px;height:32px">' + I('reloj', 17) + '</span> En revisión (' + rev.length + ')</h2>' + (rev.length ? '<div class="lista">' + rev.map(p => filaPersona(E, p, base + 'p/' + p.id)).join('') + '</div>' : '<div class="vacio">Nadie en revisión.</div>') + '</div>' +
      '<div class="card"><h2><span class="fila-ic ok" style="width:32px;height:32px">' + I('ok', 17) + '</span> Pueden ingresar (' + aptos.length + ')</h2>' + (aptos.length ? '<div class="lista">' + aptos.map(p => filaPersona(E, p, base + 'p/' + p.id)).join('') + '</div>' : '<div class="vacio">Todavía nadie.</div>') + '</div></div>';
    return h;
  }
  function provPersonal(E, emp, per, base) {
    return '<div class="card"><h2>Personal <span class="der"><button class="btn prim peq" data-alta-per>+ Registrar persona</button></span></h2>' +
      '<div class="buscar"><input class="txt" type="search" id="per-q" placeholder="Buscar por nombre o puesto" data-keep="per-q-' + emp.id + '"></div>' +
      (per.length ? '<div class="lista">' + per.map(p => filaPersona(E, p, base + 'p/' + p.id).replace('class="fila clic"', 'class="fila clic" data-buscable')).join('') + '</div>' : '<div class="vacio">Todavía no registra a nadie. «+ Registrar persona» para empezar.</div>') + '</div>';
  }
  function provSubs(E, emp, subs) {
    return '<div class="card"><h2>Subcontratistas <span class="der"><button class="btn prim peq" data-alta-sub>+ Registrar subcontratista</button></span></h2><p class="sub" style="margin-bottom:8px">Cada subcontratista sube su propia documentación (y su registro REPSE). Si no está habilitado, su personal no entra aunque usted sí lo esté.</p>' +
      (subs.length ? listaSubs(E, subs) : '<div class="vacio">Sin subcontratistas.</div>') + '</div>';
  }
  function listaSubs(E, subs) {
    return '<div class="lista">' + subs.map(e => { const s = D.estadoEmpresa(E, e), per = D.personasDe(E, e.id); return '<div class="fila"><div class="cuerpo"><b>' + esc(corta(e.razon)) + '</b><small>' + esc(e.servicio || '') + ' · ' + RD.plural(per.length, 'persona', 'personas') + '</small><small>' + esc(s.motivos.slice(0, 2).join(' · ') || 'Documentación completa') + '</small></div><div class="der">' + A.chipEmpresa(s) + '<a class="btn fant peq" href="#/proveedor/' + e.id + '">Ver su portal ›</a></div></div>'; }).join('') + '</div>';
  }
  function provQr(E, emp, per) {
    return '<div class="card"><h2>QR de acceso y pases <span class="der"><button class="btn sec peq" data-imprimir-todos>' + I('documento', 15) + 'Imprimir todos los pases</button></span></h2><p class="sub" style="margin-bottom:10px">Cada persona tiene su QR desde que se registra. La caseta lo valida en línea: si le falta algo, le niega el acceso y le dice por qué. El QR no trae datos personales y se puede reemplazar si se pierde.</p>' +
      (per.length ? '<div class="gafetes">' + per.map(p => { const st = D.estadoPersona(E, p); return '<div class="gafete-mini" data-k="qr-' + p.id + '" data-e="' + st.codigo + '"><div class="qr">' + A.qrSvg(A.urlGafete(p)) + '</div><div style="min-width:0"><b>' + esc(nom(p)) + '</b>' + A.chipPersona(st) + '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px"><button class="btn fant peq" data-qr-png="' + p.id + '">' + I('descargar', 15) + 'QR</button><a class="btn fant peq" target="_blank" rel="noopener" href="' + esc(A.urlGafete(p)) + '">Pase digital</a></div></div></div>'; }).join('') + '</div>' : '<div class="vacio">Registra a tu personal para generar sus QR.</div>') + '</div>';
  }
  function personaDetalle(E, p, base) {
    const st = D.estadoPersona(E, p), emp = E.empresas[p.empresaId], d = V.curpDatos(p.curp) || {};
    const acc = E.accesos.filter(a => a.pid === p.id).slice().reverse().slice(0, 8);
    const falta = st.reqs.find(r => r.tipo === 'INDUCCION' && D.MAL(r.c));
    const inc = (E.incidencias || []).filter(i => i.pid === p.id).slice().reverse();
    return '<a href="' + base + 'personal" class="volver">‹ Personal</a>' + perCab(E, p, st, '<p class="hint" style="margin-top:4px">Nació el ' + V.fmt(d.nacimiento) + ' · ' + esc(d.entidadNombre || '') + '</p>' +
      '<div class="opciones" style="margin-top:8px">' + (p.actividades && p.actividades.length ? p.actividades.map(a => '<span class="chip info">' + I(D.ACTIVIDADES[a].icono, 13) + esc(D.ACTIVIDADES[a].nombre) + '</span>').join('') : '<span class="hint">Sin actividades de riesgo</span>') + ' <button class="btn fant peq" data-editar-act>Cambiar actividades</button></div>') +
      estatusPersona(st) + '<div class="card"><h2>' + I('capas', 20) + ' Fases de su revisión</h2>' + fasesHtml(E, p) + '</div>' +
      '<div class="grid2" style="grid-template-columns:minmax(0,1.4fr) minmax(0,1fr)"><div class="card"><h2>' + I('documentos', 20) + ' Documentos</h2>' + st.reqs.map(r => filaReq(r, p.id, 'persona', true)).join('') +
      (falta ? '<div class="sugerencia">' + I('casco', 18) + '<span>¿No tiene la inducción? Puede tomarla <b>en línea</b> ahora (3 min) y la constancia queda sola en su expediente.</span><button class="btn prim peq" data-induccion="' + p.id + '">Tomar la inducción en línea</button></div>' : '') + '</div>' +
      '<div><div class="card"><h2>' + I('qr', 20) + ' Su QR de acceso</h2><div class="qrbox"><div class="qr">' + A.qrSvg(A.urlGafete(p)) + '</div><div style="display:flex;flex-direction:column;gap:6px;min-width:0"><button class="btn sec peq" data-qr-png="' + p.id + '">' + I('descargar', 15) + 'Descargar QR</button><button class="btn fant peq" data-imprimir-uno="' + p.id + '">' + I('documento', 15) + 'Imprimir pase</button><a class="btn fant peq" target="_blank" rel="noopener" href="' + esc(A.urlGafete(p)) + '">' + I('telefono', 15) + 'Pase digital</a><button class="btn fant peq" data-qr-nuevo="' + p.id + '">' + I('refrescar', 15) + 'Reemplazar QR</button></div></div>' +
      '<p class="hint" style="margin-top:8px">QR número ' + p.qr.n + ' · ' + (st.puede ? 'Hoy le da acceso.' : 'Hoy la caseta le negará el acceso.') + '</p></div>' +
      '<div class="card"><h2>' + I('barrera', 20) + ' Accesos en caseta</h2>' + listaAccesos(acc) + '</div>' +
      (inc.length ? '<div class="card"><h2>' + I('alerta', 20) + ' Incidencias (' + inc.length + ')</h2>' + inc.slice(0, 5).map(x => incidenciaHtml(E, x, false, true)).join('') + '<p class="hint" style="margin-top:6px">Te llegan al momento en tus avisos. Los datos médicos no se comparten con el proveedor.</p></div>' : '') +
      '<button class="btn fant peq" data-baja="' + p.id + '">Dar de baja</button></div></div>';
  }
  /* El encabezado del expediente de una persona (foto, nombre, puesto, CURP y NSS, su estatus). */
  function perCab(E, p, st, extra) {
    const emp = E.empresas[p.empresaId];
    return '<div class="card" style="margin-top:8px"><div class="per-cab">' + M.avatar(p, 64) + '<div style="min-width:0"><h2>' + esc(nom(p)) + '</h2>' +
      '<div class="per-datos"><span>' + esc(p.puesto || '') + '</span><span>' + esc(corta(emp.razon)) + '</span><span>CURP <span class="mono">' + esc(p.curp) + '</span></span><span>NSS <span class="mono">' + esc(p.nss) + '</span></span></div>' + (extra || '') + '</div>' + A.chipPersona(st, true) + '</div></div>';
  }
  /* Entradas, salidas y accesos negados de una persona (lo más reciente primero). */
  function listaAccesos(acc) {
    if (!acc.length) return '<div class="vacio">Todavía no pasa por la caseta.</div>';
    const C = { E: ['ok', 'entrada', 'Entrada'], S: ['', 'salida', 'Salida'], N: ['mal', 'prohibido', 'Acceso negado'] };
    return '<div class="lista">' + acc.map(a => '<div class="fila"><span class="fila-ic ' + C[a.tipo][0] + '">' + I(C[a.tipo][1], 18) + '</span><div class="cuerpo"><b>' + C[a.tipo][2] + '</b><small>' + A.tiempo(a.t) + (a.motivos && a.motivos.length ? ' · ' + esc(a.motivos[0]) : '') + '</small></div></div>').join('') + '</div>';
  }
  /* Una incidencia (del ingreso o del área operativa). */
  function incidenciaHtml(E, x, cerrar, sinPersona) {
    const p = E.personas[x.pid], emp = p ? E.empresas[p.empresaId] : null;
    return '<div class="inc-it ' + x.ambito + '" data-k="inc-' + x.u + '" data-e="' + x.estado + '"><span class="fila-ic">' + I(D.iconoInc(x.tipo), 19) + '</span><div style="min-width:0"><b>' + esc(D.nombreInc(x.tipo)) + '</b>' +
      (sinPersona || !p ? '' : '<div class="tx"><b style="display:inline">' + esc(nom(p)) + '</b> · ' + esc(corta(emp.razon)) + '</div>') +
      (x.detalle ? '<div class="tx">' + esc(x.detalle) + '</div>' : '') +
      '<div class="meta"><span class="chip ' + (x.ambito === 'operativa' ? 'nar' : 'rev') + '">' + (x.ambito === 'operativa' ? 'Área operativa' : 'Ingreso a planta') + '</span>' + (x.lugar ? '<span>' + I('ubicacion', 13) + ' ' + esc(x.lugar) + '</span>' : '') +
      '<span>' + A.tiempo(x.t) + '</span><span>' + esc(String(x.por || '').split(' · ')[0]) + '</span>' + (x.foto ? '<span>' + I('camara', 13) + ' con foto</span>' : '') +
      (x.estado === 'cerrada' ? '<span class="chip ok">' + I('ok', 12) + ' Cerrada</span>' : '<span class="chip aviso">Abierta</span>') + '</div>' +
      (x.estado === 'cerrada' && x.cierre && x.cierre.accion ? '<div class="cierre">' + I('ok', 14) + ' ' + esc(x.cierre.accion) + '</div>' : '') +
      (cerrar && x.estado !== 'cerrada' ? '<div style="margin-top:8px"><button class="btn fant peq" data-cerrar-inc="' + esc(x.u) + '">Cerrar con la acción tomada</button></div>' : '') + '</div></div>';
  }
  function montarPersona(el, p) {
    if (!p) return;
    const b1 = $('[data-imprimir-uno]', el); if (b1) b1.onclick = () => A.imprimirPases([S.E.personas[p.id]]);
    const b2 = $('[data-qr-nuevo]', el);
    if (b2) b2.onclick = async () => { if (await A.confirmar('Reemplazar el QR', 'El QR anterior deja de servir en la caseta al momento (por ejemplo, si se perdió el pase).', 'Reemplazar')) { S.emitir({ k: 'qr_nuevo', pid: p.id }); A.toast('QR reemplazado: el anterior ya no sirve', 'ok'); } };
    const b3 = $('[data-baja]', el);
    if (b3) b3.onclick = async () => { if (await A.confirmar('Dar de baja', 'Su QR deja de servir y sale de la lista. Su historial se queda.', 'Dar de baja', true)) { S.emitir({ k: 'per_baja', id: p.id }); location.hash = '#/proveedor/' + p.empresaId + '/personal'; } };
    const b4 = $('[data-editar-act]', el);
    if (b4) b4.onclick = () => {
      const per = S.E.personas[p.id];
      const m = A.modal({ titulo: 'Actividades de riesgo', sub: nom(per), ancho: 560 });
      m.poner('<p class="sub" style="margin-bottom:10px">Cada actividad pide su documento (DC-3 o licencia). Cambiarlas recalcula lo que le falta al momento.</p><div class="opciones">' + Object.entries(D.ACTIVIDADES).map(([k, a]) => '<label class="op-check' + (per.actividades.includes(k) ? ' on' : '') + '"><input type="checkbox" value="' + k + '"' + (per.actividades.includes(k) ? ' checked' : '') + '> ' + I(a.icono, 16) + ' ' + esc(a.nombre) + '</label>').join('') + '</div>');
      $$('input', m.cuerpo).forEach(i => i.onchange = () => i.parentNode.classList.toggle('on', i.checked));
      $('[data-g]', m.pie('<button class="btn prim" data-g>Guardar</button>')).onclick = () => { S.emitir({ k: 'per_edit', id: p.id, c: { actividades: $$('input:checked', m.cuerpo).map(i => i.value) } }); m.cerrar(); };
    };
  }

  /* La planta (el tablero del cliente) está en js/rd-tablero.js. */

  /* ───────────────────────── Caseta ───────────────────────── */
  /* Elegir a una persona: escanear su QR, buscarla por nombre o (en la demostración) simular la lectura. */
  function elegirPersona(o) {
    const E = S.E, per = Object.values(E.personas).filter(p => !p.baja).sort((a, b) => D.nombre(a).localeCompare(D.nombre(b)));
    const m = A.modal({ titulo: o.titulo, sub: o.sub || '¿De quién se trata?', ancho: 560 });
    const fila = p => '<div class="fila clic" data-ep="' + p.id + '">' + M.avatar(p, 32) + '<div class="cuerpo"><b>' + esc(nom(p)) + '</b><small>' + esc(corta(E.empresas[p.empresaId].razon)) + '</small></div></div>';
    m.poner('<button class="btn-escanear ' + (o.tono || '') + '" data-esc-p style="width:100%;padding:18px;font-size:18px">' + I('escaner', 34) + '<span>Escanear su QR</span></button>' +
      '<div class="campo" style="margin-top:14px"><label for="ep-q">O búscala por su nombre</label><input type="search" id="ep-q" placeholder="Nombre o empresa" autocomplete="off"></div><div class="lista" data-ep-res></div>' +
      '<details class="mas solo-presentador"><summary>Simular la lectura de un QR <small class="hint">(atajo de quien presenta)</small></summary><div class="lista" style="margin-top:6px">' + per.map(fila).join('') + '</div></details>');
    const listo = id => { m.cerrar(); const p = S.E.personas[id]; if (p) o.alElegir(p); };
    $('[data-esc-p]', m.cuerpo).onclick = () => { m.cerrar(); escanear(texto => { const q = D.qrLeer(texto); const p = q && q.sala === S.codigo ? S.E.personas[q.pid] : null; if (!p) { A.toast('Ese QR no es un pase de esta demostración', 'aviso'); return; } o.alElegir(p); }, o.titulo); };
    $$('[data-ep]', m.cuerpo).forEach(f => f.onclick = () => listo(f.dataset.ep));
    const q = $('#ep-q', m.cuerpo), res = $('[data-ep-res]', m.cuerpo);
    q.oninput = () => {
      const t = V.norm(q.value);
      if (t.length < 2) { res.innerHTML = ''; return; }
      const l = per.filter(p => V.norm(D.nombre(p) + ' ' + E.empresas[p.empresaId].razon).includes(t)).slice(0, 6);
      res.innerHTML = l.length ? l.map(fila).join('') : '<div class="vacio">Sin coincidencias.</div>';
      $$('[data-ep]', res).forEach(f => f.onclick = () => listo(f.dataset.ep));
    };
  }
  /* Levantar una incidencia: en el ingreso (la caseta) o en el área operativa (el supervisor de seguridad). */
  function levantarIncidencia(ambito, p, alTerminar) {
    const def = D.INC[ambito], emp = S.E.empresas[p.empresaId];
    const m = A.modal({ titulo: ambito === 'operativa' ? 'Incidencia en área operativa' : 'Incidencia en el ingreso', sub: 'Le llega al momento a la planta y a su contratista', ancho: 640 });
    let tipo = '', foto = null;
    m.poner('<div class="persona-sel">' + M.avatar(p, 46) + '<div><b>' + esc(nom(p)) + '</b><small>' + esc(p.puesto || '') + ' · ' + esc(corta(emp.razon)) + '</small></div>' + A.chipPersona(D.estadoPersona(S.E, p)) + '</div>' +
      '<div class="campo"><span class="et">¿Qué pasó?</span><div class="tipos-inc">' + Object.entries(def.tipos).map(([k, t]) => '<button type="button" class="tipo-inc ' + ambito + '" data-tipo="' + k + '">' + I(t[1], 28) + '<span>' + esc(t[0]) + '</span></button>').join('') + '</div></div>' +
      (ambito === 'operativa' ? '<div class="campo"><label for="in-lugar">¿Dónde?</label><select id="in-lugar">' + D.LUGARES.map(l => '<option>' + esc(l) + '</option>').join('') + '</select></div>' : '') +
      '<div class="campo"><label for="in-det">Comentario <small class="hint" data-obl>(opcional)</small></label><textarea id="in-det" placeholder="Qué viste y qué se hizo"></textarea></div>' +
      '<label class="fuente" style="flex-direction:row;justify-content:flex-start;text-align:left;padding:12px"><span class="ic">' + I('camara', 24) + '</span><span data-foto-tx>Agregar foto (opcional)<small>Se queda en esta demostración</small></span><input type="file" accept="image/*" capture="environment" hidden data-foto></label><img data-foto-prev alt="" hidden style="max-width:160px;border-radius:12px;margin-top:8px"><div data-err></div>');
    const pie = m.pie('<button class="btn fant" data-cancelar>Cancelar</button><button class="btn ' + (ambito === 'operativa' ? 'ambar' : 'prim') + '" data-guardar-inc>Guardar incidencia</button>');
    $$('[data-tipo]', m.cuerpo).forEach(b => b.onclick = () => {
      tipo = b.dataset.tipo; $$('[data-tipo]', m.cuerpo).forEach(x => x.classList.toggle('act', x === b));
      $('[data-obl]', m.cuerpo).textContent = /OTRO$/.test(tipo) ? '(obligatorio)' : '(opcional)';
    });
    $('[data-foto]', m.cuerpo).onchange = async ev => {
      const f = ev.target.files[0]; if (!f) return;
      try {
        const c = await RD.OCR.aCanvas(f), k = Math.min(1, 1100 / Math.max(c.width, c.height)), cv = document.createElement('canvas');
        cv.width = Math.round(c.width * k); cv.height = Math.round(c.height * k); cv.getContext('2d').drawImage(c, 0, 0, cv.width, cv.height);
        foto = cv.toDataURL('image/jpeg', 0.8);
        const im = $('[data-foto-prev]', m.cuerpo); im.src = foto; im.hidden = false;
        $('[data-foto-tx]', m.cuerpo).firstChild.textContent = 'Foto lista';
      } catch (e) { A.toast('No se pudo abrir la foto', 'mal'); }
    };
    $('[data-cancelar]', pie).onclick = () => m.cerrar();
    $('[data-guardar-inc]', pie).onclick = async () => {
      const det = $('#in-det', m.cuerpo).value.trim(), err = $('[data-err]', m.cuerpo);
      const fallo = !tipo ? 'Elige qué pasó' : /OTRO$/.test(tipo) && !det ? 'Escribe qué pasó' : '';
      if (fallo) { err.innerHTML = '<div class="error-form" style="margin-top:10px">' + esc(fallo) + '</div>'; return; }
      let fid = false;
      if (foto) { fid = 'inc-' + S.uid(); await S.imgGuardar(fid, foto, false); }
      const op = { k: 'incidencia', pid: p.id, tipo, lugar: ambito === 'operativa' ? $('#in-lugar', m.cuerpo).value : 'Acceso principal', detalle: det, foto: fid };
      const local = ambito === 'ingreso' && !!sinRed();
      if (ambito === 'ingreso') emitirCaseta(op); else S.emitir(op);
      m.cerrar();
      A.toast('Incidencia guardada: ' + D.nombreInc(tipo), 'ok', local ? 'Sin internet: se guardó en este equipo y se sube al volver la señal' : 'Ya la ven la planta y ' + corta(emp.razon));
      if (local) RD.pintar();
      if (alTerminar) alTerminar();
    };
  }
  A.levantarIncidencia = levantarIncidencia;
  A.elegirPersona = elegirPersona;
  /* «Simular sin internet» (#/caseta): la caseta real sigue trabajando sin señal. Encendido, decide con la copia que ya tiene
     este equipo (la de cuando se apagó la señal), lo que registra se queda aquí («N registros por subir») y no llega al
     tablero; al apagarlo se suben con su hora original. Se guarda por sala en este equipo (rdemo_sinred_<sala>). Durante la
     visita guiada no aplica (la visita siempre consulta en línea). */
  const SR = { copia: null };
  const claveSR = () => 'rdemo_sinred_' + S.codigo;
  function sinRed() {
    if (RD.TOUR && RD.TOUR.activo) return null;
    let x = null;
    try { x = JSON.parse(G.localStorage.getItem(claveSR()) || 'null'); } catch (e) { x = null; }
    if (!x || !x.on) return null;
    if (!SR.copia) SR.copia = S.E;                  // al recargar la página, la copia es lo que el equipo tenía al abrir
    x.cola = x.cola || [];
    return x;
  }
  function guardarSR(x) { try { if (x) G.localStorage.setItem(claveSR(), JSON.stringify(x)); else G.localStorage.removeItem(claveSR()); } catch (e) { /* sin espacio: sigue en la memoria */ } }
  const enEquipo = E => (sinRed() && SR.copia) || E;
  /* Registrar desde la caseta: con internet, a la sala; sin internet (simulado), a la cola del equipo con su hora. */
  function emitirCaseta(op) {
    const x = sinRed();
    if (!x) return S.emitir(op);
    op.u = op.u || S.uid(); op.t = op.t || Date.now(); op.quien = op.quien || S.yo.quien; op.rol = op.rol || S.yo.rol;
    x.cola.push(op); guardarSR(x);
    return op;
  }
  function ponerSinRed(si) {
    const x = sinRed();
    if (si) {
      SR.copia = S.E;
      guardarSR({ on: true, desde: Date.now(), cola: x ? x.cola : [] });
      A.toast('Sin internet (simulado)', 'aviso', 'La caseta sigue: decide con lo que ya tiene este equipo y guarda lo que registre', 6000, 'sinred');
    } else {
      const cola = x ? x.cola : [];
      guardarSR(null); SR.copia = null;
      for (const op of cola) S.emitir(op);
      A.toast(cola.length ? 'Volvió el internet: se ' + (cola.length === 1 ? 'subió 1 registro' : 'subieron ' + cola.length + ' registros') : 'Volvió el internet', 'ok', cola.length ? 'Con su hora original: el tablero ya los cuenta' : 'No había nada por subir', 6000, 'nube');
    }
    RD.pintar();
  }
  RD.sinRed = { activo: () => !!sinRed(), poner: ponerSinRed };

  VISTAS.caseta = {
    yo: () => ({ quien: D.USUARIOS.caseta, rol: 'caseta' }),
    render(E0) {
      const sr = sinRed(), E = enEquipo(E0);
      const modo = RD.estado.modoCaseta || 'E', dentro = D.dentro(E), k = D.kpis(E);
      const hoy = D.inicioHoy();
      const ult = E.accesos.filter(a => a.t >= hoy).slice(-8).reverse();
      const per = Object.values(E.personas).filter(p => !p.baja).sort((a, b) => D.nombre(a).localeCompare(D.nombre(b)));
      const incHoy = (E.incidencias || []).filter(i => i.ambito === 'ingreso' && i.t >= hoy).slice().reverse();
      const cola = sr ? sr.cola : [];
      const C = { E: ['ok', 'entrada', 'Entrada'], S: ['', 'salida', 'Salida'], N: ['mal', 'prohibido', 'Negado'] };
      return '<div class="wrap">' + cabeza('barrera', 'Caseta · Acceso principal', esc(E.planta.nombre) + ' · ' + (sr ? 'Sin internet: decide con lo que ya tiene este equipo.' : 'Decide al momento, con lo más reciente: lo que se aprueba en la revisión ya cuenta.'), '', 'mod-acc') +
        (sr ? '<div class="banda-sinred" data-k="sinred" data-e="' + cola.length + '"><span class="sq aviso">' + I('sinred', 20) + '</span><div><b>Sin internet (simulado) · ' + (cola.length ? RD.plural(cola.length, 'registro', 'registros') + ' por subir' : 'nada por subir todavía') + '</b>' +
          '<small>Decide con la copia de este equipo, al día a las ' + D.hora(sr.desde) + '. Lo que registre se sube solo al volver la señal, con su hora.</small></div><button class="btn sec peq" data-sinred-off>' + I('nube', 16) + 'Volver a tener internet</button></div>' : '') +
        '<div class="kpis">' + Gr.indicador({ icono: 'usuarios', valor: k.dentro, etiqueta: 'Dentro de planta', tono: 'ok', k: 'c-dentro', e: k.dentro }) +
        Gr.indicador({ icono: 'entrada', valor: k.entradasHoy, etiqueta: 'Entradas hoy', k: 'c-ent', e: k.entradasHoy }) +
        Gr.indicador({ icono: 'prohibido', valor: k.negadosHoy, etiqueta: 'Accesos negados hoy', tono: k.negadosHoy ? 'mal' : '', k: 'c-neg', e: k.negadosHoy }) +
        Gr.indicador({ icono: 'alerta', valor: incHoy.length, etiqueta: 'Incidencias del ingreso hoy', tono: incHoy.length ? 'aviso' : '', k: 'c-inc', e: incHoy.length }) + '</div>' +
        '<div class="caseta-acc"><div class="modo"><button class="e ' + (modo === 'E' ? 'act' : '') + '" data-modo="E">' + I('entrada', 20) + 'ENTRADA</button><button class="s ' + (modo === 'S' ? 'act' : '') + '" data-modo="S">' + I('salida', 20) + 'SALIDA</button></div>' +
        '<button class="btn-escanear" data-escanear>' + I('escaner', 48) + '<span>ESCANEAR QR</span><small>Verde si puede entrar · rojo con el motivo si no</small></button>' +
        '<button class="btn grande fant btn-inc-ing" data-inc-ingreso>' + I('alerta', 20) + 'Registrar incidencia en el ingreso</button>' +
        (RD.TOUR && RD.TOUR.activo ? '' : '<label class="sinred-sw' + (sr ? ' on' : '') + '"><span class="sq ' + (sr ? 'aviso' : 'gris') + '">' + I('sinred', 20) + '</span><span class="tx"><b>Simular sin internet</b><small>La caseta real no se detiene: registra con lo que ya tiene el equipo y sube todo al volver la señal.</small></span>' +
          '<input type="checkbox" role="switch" data-sinred' + (sr ? ' checked' : '') + ' aria-label="Simular sin internet"><span class="sw" aria-hidden="true"></span></label>') +
        '<div class="card" style="margin:0"><h2>' + I('lupa', 20) + ' Buscar por nombre</h2><input class="txt" type="search" id="cs-q" placeholder="Nombre o empresa" data-keep="cs-q"><div class="lista" data-cs-res></div></div>' +
        '<details class="card solo-presentador" style="margin:0" data-keep="det-sim"><summary style="cursor:pointer;font-weight:800">' + I('play', 16) + ' Simular la lectura de un QR <small class="hint">(atajo de quien presenta)</small></summary><div class="lista" style="margin-top:8px">' + per.map(p => '<div class="fila clic" data-simular="' + p.id + '">' + M.avatar(p, 34) + '<div class="cuerpo"><b>' + esc(nom(p)) + '</b><small>' + esc(corta(E.empresas[p.empresaId].razon)) + '</small></div>' + A.chipPersona(D.estadoPersona(E, p)) + '</div>').join('') + '</div></details></div>' +
        (cola.length ? '<div class="card" style="margin-top:16px" data-k="cola-sr" data-e="' + cola.length + '"><h2>' + I('nube', 20) + ' En este equipo, por subir · ' + cola.length + '</h2><div class="lista">' + cola.slice().reverse().slice(0, 12).map(op => {
          const p = E0.personas[op.pid], c = op.k === 'incidencia' ? ['aviso', 'alerta', 'Incidencia'] : C[op.tipo] || C.E;
          return '<div class="fila"><span class="fila-ic ' + c[0] + '">' + I(c[1], 18) + '</span><div class="cuerpo"><b>' + esc(p ? nom(p) : '') + '</b><small>' + c[2] + ' · ' + D.hora(op.t) + ' · se sube al volver la señal</small></div></div>';
        }).join('') + '</div></div>' : '') +
        '<div class="grid2" style="margin-top:16px"><div class="card"><h2>' + I('usuarios', 20) + ' Dentro ahora · ' + dentro.length + '</h2>' + (dentro.length ? '<div class="lista">' + dentro.slice(0, 10).map(x => '<div class="fila">' + M.avatar(x.p, 32) + '<div class="cuerpo"><b>' + esc(nom(x.p)) + '</b><small>' + esc(corta(E.empresas[x.p.empresaId].razon)) + ' · desde ' + D.hora(x.a.t) + '</small></div></div>').join('') + (dentro.length > 10 ? '<p class="hint" style="padding:8px 6px">y ' + (dentro.length - 10) + ' más</p>' : '') + '</div>' : '<div class="vacio">Nadie.</div>') + '</div>' +
        '<div class="card"><h2>' + I('reloj', 20) + ' Últimos movimientos</h2>' + (ult.length ? '<div class="lista">' + ult.map(a => { const p = E.personas[a.pid], c = C[a.tipo]; return '<div class="fila" data-k="mv-' + a.u + '" data-e="1"><span class="fila-ic ' + c[0] + '">' + I(c[1], 18) + '</span><div class="cuerpo"><b>' + esc(p ? nom(p) : '') + '</b><small>' + c[2] + ' · ' + D.hora(a.t) + (a.motivos && a.motivos.length ? ' · ' + esc(a.motivos[0]) : '') + '</small></div></div>'; }).join('') + '</div>' : '<div class="vacio">Sin movimientos.</div>') + '</div></div>' +
        (incHoy.length ? '<div class="card"><h2>' + I('alerta', 20) + ' Incidencias del ingreso de hoy</h2>' + incHoy.map(x => incidenciaHtml(E, x)).join('') + '</div>' : '') + '</div>';
    },
    montar(el) {
      $$('[data-modo]', el).forEach(b => b.onclick = () => { RD.estado.modoCaseta = b.dataset.modo; RD.pintar(); });
      $('[data-escanear]', el).onclick = () => escanear();
      $('[data-inc-ingreso]', el).onclick = () => elegirPersona({ titulo: 'Incidencia en el ingreso', alElegir: p => levantarIncidencia('ingreso', p) });
      const sw = $('[data-sinred]', el); if (sw) sw.onchange = () => ponerSinRed(sw.checked);
      const off = $('[data-sinred-off]', el); if (off) off.onclick = () => ponerSinRed(false);
      $$('[data-simular]', el).forEach(f => f.onclick = () => { const p = S.E.personas[f.dataset.simular]; leerQr(A.urlGafete(p)); });
      const q = $('#cs-q', el), res = $('[data-cs-res]', el);
      const buscar = () => {
        const t = V.norm(q.value), E = enEquipo(S.E);
        if (t.length < 2) { res.innerHTML = ''; return; }
        const l = Object.values(E.personas).filter(p => !p.baja && V.norm(D.nombre(p) + ' ' + E.empresas[p.empresaId].razon).includes(t)).slice(0, 6);
        res.innerHTML = l.length ? l.map(p => '<div class="fila clic" data-cs-p="' + p.id + '">' + M.avatar(p, 32) + '<div class="cuerpo"><b>' + esc(nom(p)) + '</b><small>' + esc(corta(E.empresas[p.empresaId].razon)) + '</small></div>' + A.chipPersona(D.estadoPersona(E, p)) + '</div>').join('') : '<div class="vacio">Sin coincidencias.</div>';
        $$('[data-cs-p]', res).forEach(f => f.onclick = async () => { const id = f.dataset.csP; await enLinea(); const E2 = enEquipo(S.E); resultadoCaseta(E2.personas[id], 'manual', E2); });
      };
      q.oninput = buscar; buscar();
    }
  };
  /* La validación es EN LÍNEA: antes de decidir, la caseta pide lo último a la sala (lo que la revisora aprobó hace un segundo
     en otro equipo cuenta); si tarda, «Consultando…» y, a lo más en 0.9 s, decide con lo que tiene. Sin internet (simulado),
     decide al momento con la copia del equipo. */
  async function enLinea() {
    if (sinRed()) return;
    let aviso = null;
    const t = setTimeout(() => { aviso = document.createElement('div'); aviso.className = 'resultado gris consultando'; aviso.innerHTML = '<div class="ico">' + I('refrescar', 84) + '</div><div class="grande">CONSULTANDO…</div>'; document.body.appendChild(aviso); }, 250);
    try { await S.alDia(900); } finally { clearTimeout(t); if (aviso) aviso.remove(); }
  }
  /* Lee un QR (o su enlace) y decide: permitido, negado o no válido. */
  async function leerQr(texto) {
    const q = D.qrLeer(texto);
    if (!q) return pantallaResultado('gris', 'alerta', 'QR NO RECONOCIDO', null, ['Ese QR no es un pase de acceso de esta planta.']);
    if (q.sala !== S.codigo) return pantallaResultado('gris', 'alerta', 'QR DE OTRA DEMOSTRACIÓN', null, ['Ese pase es de otra sala de la demostración (' + q.sala + ').']);
    await enLinea();
    const E = enEquipo(S.E), p = E.personas[q.pid];
    if (!p || p.baja) return pantallaResultado('mal', 'prohibido', 'ACCESO NEGADO', p, [sinRed() ? 'Este equipo no la conoce todavía: se registró después de que se fue la señal.' : 'La persona no está registrada o se dio de baja.']);
    if (D.firma(q.sala, q.pid, q.n) !== q.firma) return pantallaResultado('mal', 'prohibido', 'QR NO VÁLIDO', p, ['El QR fue alterado: la firma no corresponde.']);
    if (q.n !== p.qr.n) return pantallaResultado('mal', 'prohibido', 'QR REEMPLAZADO', p, ['Ese QR ya no sirve: se emitió uno nuevo ' + A.tiempo(p.qr.t) + '.']);
    resultadoCaseta(p, 'qr', E);
  }
  /* ¿Ya pasó alguna vez por la caseta (una entrada o una salida registrada)? En la plataforma la caseta le toma su fotografía la
     primera vez que pasa (cuidado 20): antes no hay fotografía que comparar. Cuenta también lo que este equipo registró sin internet. */
  function yaPaso(E, p) {
    if (!p) return false;
    const suyo = a => a.pid === p.id && (a.tipo === 'E' || a.tipo === 'S');
    if ((E.accesos || []).some(suyo)) return true;
    const x = sinRed();
    return !!(x && x.cola.some(op => op.k === 'acceso' && suyo(op)));
  }
  function resultadoCaseta(p, via, E) {
    E = E || enEquipo(S.E);
    const st = D.estadoPersona(E, p), modo = RD.estado.modoCaseta || 'E', sr = !!sinRed();
    const local = sr ? ' · sin internet: se sube al volver la señal' : '';
    // La verificación del rostro, con lo que ya pasó ANTES de esta lectura: con su fotografía registrada, a compararla; su primera
    // entrada (o salida), se le toma; en un rojo sin haber entrado nunca, todavía no tiene (en la plataforma, un rojo no se la toma)
    const ya = yaPaso(E, p);
    if (modo === 'S') {
      emitirCaseta({ k: 'acceso', pid: p.id, tipo: 'S', via });
      return pantallaResultado('sal', 'salida', 'SALIDA REGISTRADA', p, [], 'Salida registrada ' + D.hora(Date.now()) + local, ya ? 'reg' : 'primera');
    }
    if (st.puede) {
      emitirCaseta({ k: 'acceso', pid: p.id, tipo: 'E', via });
      // Lo que el guardia debe saber de quien entra: lo que vence pronto y sus incidencias abiertas.
      const inc = (E.incidencias || []).filter(i => i.pid === p.id && i.estado !== 'cerrada').map(i => ({ ic: 'alerta', t: 'Incidencia abierta: ' + D.nombreInc(i.tipo), d: A.tiempo(i.t) }));
      return pantallaResultado('ok', 'ok', 'ACCESO PERMITIDO', p, st.porVencer.map(r => ({ ic: 'calendario', t: r.nombre + ' vence pronto', d: 'el ' + V.fmt(r.vig) })).concat(inc), 'Entrada registrada ' + D.hora(Date.now()) + local, ya ? 'reg' : 'primera');
    }
    emitirCaseta({ k: 'acceso', pid: p.id, tipo: 'N', via, motivos: st.motivos.slice(0, 6) });
    const rev = st.codigo === 'revision';
    pantallaResultado(rev ? 'rev' : 'mal', rev ? 'reloj' : 'prohibido', rev ? 'ACCESO NEGADO · EN REVISIÓN' : 'ACCESO NEGADO', p, st.motivos.slice(0, 5),
      (rev ? 'No le falta nada: AVBA está revisando sus documentos' : 'Se avisó al proveedor y a la planta') + local, ya ? 'reg' : 'sin');
  }
  /* Un motivo como tarjeta: su icono, lo principal y el detalle aparte, sin paréntesis anidados
     («Identificación oficial (INE): no pasó la validación automática · La credencial venció el 31/12/2025 · hace 350 días»). */
  function tarjetaMotivo(m) {
    if (m && typeof m === 'object') return { ic: m.ic || 'info', t: m.t, d: m.d || '' };
    let t = String(m || '');
    for (let k = 0; k < 4 && /\([^()]*\([^()]*\)[^()]*\)/.test(t); k++) t = t.replace(/\s*\(([^()]*)\)(?=[^()]*\))/g, ' · $1');
    t = t.replace(/:\s*(no válido|no pasó la validación automática)\s*\((.*)\)\s*$/, ': $1 · $2').replace(/\s+—\s+/, ' · ');
    const i = t.indexOf(' · ');
    let tit = i > 0 ? t.slice(0, i) : t;
    const det = i > 0 ? t.slice(i + 3) : '';
    if (/^Empresa [A-ZÁÉÍÓÚÑ]/.test(tit)) tit = 'Empresa ' + corta(tit.slice(8));
    const n = V.norm(t);
    const ic = /SUSPENDID/.test(n) ? 'prohibido' : /VENC/.test(n) ? 'calendario' : /REVISION/.test(n) ? 'reloj' : /^EMPRESA|CONTRATISTA/.test(n) ? 'edificio' : /^FALTA/.test(n) ? 'documento' : /QR/.test(n) ? 'qr' : /NO VALIDO|NO PASO|RECHAZ|CORREGIR/.test(n) ? 'mal' : 'alerta';
    return { ic, t: tit, d: det };
  }
  const CUENTA_MS = { ok: 3500, sal: 3500, gris: 7000, mal: 7000, rev: 7000 };
  /* La VERIFICACIÓN DEL ROSTRO en el resultado (cuidado 20 de la plataforma: la caseta toma la fotografía de la persona la primera
     vez que pasa y, desde la siguiente, la enseña en grande para que el guardia compare el rostro). Por estado de su fotografía:
     [letrero del marco, icono, lo que se le dice al guardia, nota]. reg: ya tiene (ya pasó por la caseta); primera: su primera
     entrada o salida, se le toma ahora; sin: todavía no tiene (nunca ha entrado y hoy no entra: en un rojo no se toma). */
  const FOTO_RES = {
    reg: ['Foto registrada', 'ojo', 'Compare el rostro con su fotografía', ''],
    primera: ['Tomada ahora', 'camara', 'Primera vez: se tomó su fotografía', 'En sus siguientes ingresos, el guardia compara el rostro con ella.'],
    sin: ['Sin fotografía', 'camara', 'Su fotografía se toma en su primer ingreso', '']
  };
  /* El resultado a pantalla completa (el momento culminante): el icono se dibuja solo, la verificación del rostro —su fotografía
     registrada (un retrato de muestra, M.retrato), lo más grande de la pantalla, en el marco del color del estado con su letrero
     abajo (no tapa la foto) y «Compare el rostro con su fotografía»: el guardia confirma que es la misma persona; la primera vez,
     «Tomada ahora»; sin fotografía todavía, el marco vacío (FOTO_RES)—, los motivos en tarjetas y una barra que dice cuánto queda a
     la vista. «foto» (reg | primera | sin) lo decide quien registra la lectura, ANTES de registrarla (resultadoCaseta); si no lo
     dice (un QR reemplazado o alterado: no se registra nada), se calcula aquí. Conserva .resultado, .ico, .grande, .quien,
     .res-foto, .motivos y .pie (la visita y las pruebas los usan); data-res: ok | mal | rev | sal | gris (gris: un QR que no es de
     nadie, sin persona ni fotografía); con persona, .con-persona (su icono se achica: la foto es lo principal). */
  function pantallaResultado(cls, ico, titulo, p, motivos, pie, foto) {
    const E = S.E, r = document.createElement('div');
    const retenido = !!(RD.TOUR && RD.TOUR.retener && RD.TOUR.retener());
    const ms = CUENTA_MS[cls] || 7000, lista = (motivos || []).map(tarjetaMotivo);
    const maxM = (RD.TOUR && RD.TOUR.activo) || G.innerHeight <= 700 ? 3 : 5, mas = lista.length - maxM;   // en un teléfono bajo, 3 y «y N más»
    const emp = p ? (E.empresas[p.empresaId] || (enEquipo(E).empresas[p.empresaId]) || {}) : null;
    if (p && !FOTO_RES[foto]) foto = yaPaso(enEquipo(E), p) ? 'reg' : (cls === 'ok' || cls === 'sal' ? 'primera' : 'sin');
    const f = p ? FOTO_RES[foto] : null;
    r.className = 'resultado ' + cls + (p ? ' con-persona' : '');
    r.dataset.res = cls;
    r.setAttribute('role', 'alertdialog');
    r.setAttribute('aria-label', titulo + (p ? ': ' + nom(p) : ''));
    r.innerHTML = '<div class="res-c"><div class="ico">' + I(ico, 140, 'dibuja').replace(/<(path|circle|rect|line|polyline|ellipse)\b/g, '<$1 pathLength="1"') + '</div><div class="grande">' + esc(titulo).replace(' · ', '<small>') + (titulo.indexOf(' · ') > 0 ? '</small>' : '') + '</div>' +
      (p ? '<div class="quien"><div class="res-foto' + (foto === 'sin' ? ' sin' : '') + '" data-foto="' + foto + '">' +
          (foto === 'sin' ? '<span class="retrato sin-foto" role="img" aria-label="Sin fotografía todavía">' + I('rostro', 48) + '</span>' : M.retrato(p, 120)) + '<small>' + f[0] + '</small></div>' +
        '<div class="res-q"><b>' + esc(nom(p)) + '</b><span>' + esc([p.puesto, corta(emp.razon || '')].filter(Boolean).join(' · ')) + '</span>' +
        (cls === 'gris' ? '' : '<em>' + I(f[1], 15) + esc(f[2]) + '</em>' + (f[3] ? '<small class="res-nota">' + esc(f[3]) + '</small>' : '')) + '</div></div>' : '') +
      (lista.length ? '<ul class="motivos">' + lista.slice(0, mas > 0 ? maxM : lista.length).map(m => '<li><span class="m-ic">' + I(m.ic, 20) + '</span><span class="m-t"><b>' + esc(m.t) + '</b>' + (m.d ? '<small>' + esc(m.d) + '</small>' : '') + '</span></li>').join('') +
        (mas > 0 ? '<li class="mas"><span class="m-t"><b>y ' + RD.plural(mas, 'motivo más', 'motivos más') + '</b></span></li>' : '') + '</ul>' : '') +
      '<div class="pie">' + esc(pie || '') + (pie ? ' · ' : '') + 'Tocar para continuar</div></div>' +
      (retenido ? '' : '<div class="cuenta" aria-hidden="true"><i style="animation-duration:' + ms + 'ms"></i></div>');
    r.onclick = () => r.remove();
    document.body.appendChild(r);
    try { navigator.vibrate && navigator.vibrate(cls === 'ok' || cls === 'sal' ? 80 : [200, 80, 200]); } catch (e) { /* nada */ }
    pitido(cls === 'ok' || cls === 'sal');
    // La visita guiada lo deja a la vista mientras lo explica (y lo quita al pasar al siguiente paso).
    setTimeout(() => { if (!(RD.TOUR && RD.TOUR.retener && RD.TOUR.retener())) r.remove(); }, ms);
  }
  let audio = null;
  function pitido(bien) {
    try {
      audio = audio || new (G.AudioContext || G.webkitAudioContext)();
      const tonos = bien ? [880] : [440, 330];
      tonos.forEach((f, i) => { const o = audio.createOscillator(), g = audio.createGain(); o.frequency.value = f; o.connect(g); g.connect(audio.destination); g.gain.setValueAtTime(0.12, audio.currentTime + i * 0.2); g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + i * 0.2 + 0.18); o.start(audio.currentTime + i * 0.2); o.stop(audio.currentTime + i * 0.2 + 0.2); });
    } catch (e) { /* sin audio */ }
  }
  RD.leerQr = leerQr;
  /* Cámara con jsQR (Apache-2.0, en lib/): sirve en el teléfono, la tableta y la laptop. Sin «alLeer», lo que lee va a la caseta. */
  async function escanear(alLeer, titulo) {
    if (!G.jsQR) await new Promise((ok, mal) => { const s = document.createElement('script'); s.src = S.BASE + 'lib/jsQR.min.js'; s.onload = ok; s.onerror = mal; document.head.appendChild(s); }).catch(() => null);
    if (!G.jsQR || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { A.toast('Este equipo no puede abrir la cámara: usa «Simular la lectura»', 'aviso'); return; }
    const c = document.createElement('div');
    c.className = 'camara';
    c.innerHTML = '<video playsinline muted></video><div class="marco"></div><div class="tit">' + esc(titulo || 'Apunta al QR del pase') + '</div><div class="barra-cam"><button class="btn fant" data-cerrar>Cancelar</button></div>';
    document.body.appendChild(c);
    const video = c.querySelector('video');
    let stream = null, vivo = true;
    const cerrar = () => { vivo = false; if (stream) stream.getTracks().forEach(t => t.stop()); c.remove(); };
    c.querySelector('[data-cerrar]').onclick = cerrar;
    try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false }); }
    catch (e) { cerrar(); A.toast('No se pudo abrir la cámara: ' + (e.name === 'NotAllowedError' ? 'falta el permiso' : e.message), 'mal'); return; }
    video.srcObject = stream; await video.play().catch(() => {});
    const cv = document.createElement('canvas'), x = cv.getContext('2d', { willReadFrequently: true });
    const ciclo = () => {
      if (!vivo) return;
      if (video.readyState >= 2 && video.videoWidth) {
        const k = Math.min(1, 720 / video.videoWidth);
        cv.width = Math.round(video.videoWidth * k); cv.height = Math.round(video.videoHeight * k);
        x.drawImage(video, 0, 0, cv.width, cv.height);
        const r = G.jsQR(x.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height, { inversionAttempts: 'dontInvert' });
        if (r && r.data) { cerrar(); (alLeer || leerQr)(r.data); return; }
      }
      setTimeout(ciclo, 120);
    };
    ciclo();
  }

  /* Las piezas que usan las demás pantallas (js/rd-tablero.js y js/rd-operacion.js). */
  RD.P = { cabeza, tabs, filtrar, filaPersona, estatusPersona, fasesHtml, filaReq, listaEmpresas, avisosHtml, perCab, listaAccesos, incidenciaHtml, barrasCumplimiento, kpisRevision, escanear, enLinea, elegirPersona, levantarIncidencia, corta };

  /* ───────────────────────── Pase digital (el teléfono de la persona) ───────────────────────── */
  VISTAS.g = {
    sinBarra: true,
    yo: () => ({ quien: 'Pase digital', rol: 'persona' }),
    render(E, partes) {
      const q = { sala: partes[0], pid: partes[1], n: +partes[2], firma: partes[3] };
      const p = E.personas[q.pid];
      if (!p || D.firma(q.sala, q.pid, q.n) !== q.firma) return '<div class="wrap"><div class="vacio">Este pase no es válido.</div></div>';
      const st = D.estadoPersona(E, p), emp = E.empresas[p.empresaId], viejo = q.n !== p.qr.n;
      const falta = st.reqs.find(r => r.tipo === 'INDUCCION' && D.MAL(r.c));
      return '<div class="wrap" style="max-width:480px"><div class="gafete"><div class="g-cab"><img src="' + S.BASE + 'img/avba-logo.png" alt="AVBA"><div><b>PASE DE ACCESO</b><div style="font-size:12px;opacity:.85">' + esc(E.planta.nombre) + '</div></div></div><div class="g-cuerpo">' +
        M.avatar(p, 76) + '<h2 style="margin-top:8px">' + esc(D.nombre(p)) + '</h2><p class="sub">' + esc(p.puesto || '') + '<br>' + esc(emp.razon) + '</p>' +
        (viejo ? '<div class="estatus mal" style="margin-top:12px;text-align:left"><span class="ico">' + I('prohibido', 30) + '</span><div><b class="t">ESTE QR YA NO SIRVE</b><div>Se reemplazó por uno nuevo. Pide tu pase nuevo a tu empresa.</div></div></div>' :
          '<div class="g-qr">' + A.qrSvg(A.urlGafete(p)) + '</div><p class="hint">Muestra este QR en la caseta</p><div style="text-align:left;margin-top:12px">' + estatusPersona(st) + '</div>') +
        (falta && !viejo ? '<button class="btn prim bloque" data-induccion="' + p.id + '">' + I('casco', 18) + 'Tomar la inducción en línea</button>' : '') +
        '<p class="hint" style="margin-top:12px">MUESTRA · DEMOSTRACIÓN · se actualiza solo</p></div></div></div>';
    }
  };

  /* ───────────────────────── Prueba de OCR (sólo en este equipo) ───────────────────────── */
  VISTAS.ocr = {
    yo: () => ({ quien: 'Prueba de OCR', rol: '' }),
    render() {
      return '<div class="wrap" style="max-width:980px">' + cabeza('escaner', 'Prueba de OCR', 'Toma o elige la foto de un documento: se lee <b>en este equipo</b> (no se sube a ningún lado) y se muestra lo que detecta la validación automática.', '', 'morado') +
        '<div class="card"><div class="fuentes"><label class="fuente"><span class="ic">' + I('camara', 26) + '</span><span>Tomar foto<small>INE, CURP, licencia, constancia…</small></span><input type="file" accept="image/*" capture="environment" hidden data-ocr-arch></label>' +
        '<label class="fuente"><span class="ic">' + I('documento', 26) + '</span><span>Elegir foto<small>JPG o PNG</small></span><input type="file" accept="image/*" hidden data-ocr-arch></label>' +
        '<button class="fuente" data-ocr-muestra><span class="ic">' + I('credencial', 26) + '</span><span>INE de muestra<small>Con su zona de lectura</small></span></button></div>' +
        '<p class="hint">Consejo: de frente, con buena luz, sin reflejos y que el documento llene la foto. Del reverso de la INE se leen los dígitos verificadores de su zona de lectura.</p></div><div data-ocr-res></div></div>';
    },
    montar(el) {
      const res = $('[data-ocr-res]', el);
      const correr = async (fuente) => {
        let canvas;
        try { canvas = fuente instanceof HTMLCanvasElement ? fuente : await RD.OCR.aCanvas(fuente); } catch (e) { A.toast('No se pudo abrir la imagen', 'mal'); return; }
        const vista = canvas.toDataURL('image/jpeg', 0.8);
        res.innerHTML = '<div class="card"><div class="proceso"><div class="escaneo"><img class="prev-doc" src="' + vista + '" alt=""></div><div><b>Leyendo…</b><div class="barra"><i data-pb></i></div><p class="hint" data-st></p></div></div></div>';
        try {
          const r = await RD.OCR.leer(canvas, { mrz: true, progreso: (x, t) => { const b = $('[data-pb]', res); if (b) b.style.width = Math.round(x * 100) + '%'; const s = $('[data-st]', res); if (s) s.textContent = t; } });
          const c = V.extraer(r.texto), filas = [];
          const add = (n, t) => filas.push('<li class="' + n + '"><span class="s">' + A.simbolo(n) + '</span><span>' + esc(t) + '</span></li>');
          if (c.curp) { const v = V.curpValida(c.curp), d = V.curpDatos(c.curp); add(v.ok ? 'ok' : 'error', 'CURP ' + c.curp + (v.ok ? ': dígito verificador correcto · nació el ' + V.fmt(d.nacimiento) + ' · ' + d.entidadNombre : ': ' + v.motivo)); }
          if (c.claveElector) add('info', 'Clave de elector ' + c.claveElector);
          if (c.nss) add('ok', 'NSS ' + c.nss + ': dígito verificador correcto');
          if (c.rfc) add('ok', 'RFC ' + c.rfc + ': dígito verificador correcto');
          if (c.mrz) add(c.mrz.ok ? 'ok' : 'aviso', 'Zona de lectura (reverso): ' + (c.mrz.ok ? 'los 4 dígitos verificadores son correctos · vence ' + (V.yymmdd(c.mrz.expira, true) ? V.fmt(V.yymmdd(c.mrz.expira, true)) : '') : 'no se pudo confirmar'));
          if (c.vigenciaAnios) { const fin = c.vigenciaAnios[1] + '-12-31', dd = V.dias(V.hoy(), fin); add(dd < 0 ? 'error' : 'ok', 'Vigencia ' + c.vigenciaAnios.join(' – ') + (dd < 0 ? ': vencida' : ': vigente')); }
          if (c.fechas.length) add('info', 'Fechas: ' + c.fechas.slice(0, 6).map(V.fmt).join(', '));
          if (!filas.length) add(c.legible ? 'aviso' : 'error', c.legible ? 'Se leyó texto, pero no un dato que se pueda validar (CURP, NSS, RFC, MRZ, vigencia)' : 'No se pudo leer: prueba con más luz y de frente');
          res.innerHTML = '<div class="card"><div class="proceso"><div><img class="prev-doc" src="' + vista + '" alt=""><p class="hint">Leído en ' + (r.ms / 1000).toFixed(1) + ' s · confianza ' + r.conf + '%</p></div><div><h2>Lo que detectó</h2><ul class="checks">' + filas.join('') + '</ul><details class="mas" open><summary>Texto leído</summary><pre>' + esc(r.texto) + '</pre></details><p class="hint" style="margin-top:8px">Nada de esto se guardó ni se mandó.</p></div></div></div>';
        } catch (e) { res.innerHTML = '<div class="card"><div class="error-form">No se pudo leer en este equipo: ' + esc(e.message) + '</div></div>'; }
      };
      $$('[data-ocr-arch]', el).forEach(i => i.onchange = () => { if (i.files[0]) correr(i.files[0]); });
      $('[data-ocr-muestra]', el).onclick = () => {
        const p = S.E.personas.P01 || Object.values(S.E.personas)[0];
        correr(M.dibujar(M.params('INE', { hoy: V.hoy(), persona: p }, 'ok')));
      };
    }
  };
})(window);
