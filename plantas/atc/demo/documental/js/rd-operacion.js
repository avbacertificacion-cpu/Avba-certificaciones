/* ══════════════════════════════════════════════════════════════
   AVBA · Demo — OPERACIÓN EN PLANTA: servicio médico y supervisor

   #/medico     El servicio médico toma la tensión arterial al llegar:
                escanea el QR (o busca a la persona), escribe la toma y el
                sistema dice al momento si es apto (clasificación de la
                NOM-030-SSA2-2009; los límites de aptitud —en la demostración
                de 100/60 a 139/89 mmHg— los define el médico de su planta).
                La planta lo ve en su tablero.
   #/supervisor El supervisor de seguridad levanta incidencias en el área
                operativa: escanea el QR del trabajador, elige qué pasó,
                dónde y, si quiere, una foto. Llega al momento a la planta
                y al contratista.
   ══════════════════════════════════════════════════════════════ */
(function (G) {
  'use strict';
  const RD = G.RD;
  const { V, M, D, S, A } = RD;
  const Gr = RD.G, I = RD.I, P = RD.P, T = RD.T, C = RD.G.C;
  const esc = A.esc, $ = A.$, $$ = A.$$;
  const corta = r => RD.empresaVis(r);
  const nom = p => RD.nombreVis(D.nombre(p || {}));
  const deQr = texto => { const q = D.qrLeer(texto); return q && q.sala === S.codigo ? S.E.personas[q.pid] : null; };

  /* ───────── Servicio médico ───────── */
  function clasifica(s, d) {
    if (!(s >= 50 && s <= 260 && d >= 30 && d <= 180)) return null;
    return { apto: D.aptoTA(s, d), cat: D.categoriaTA(s, d) };
  }
  function resultadoTA(s, d) {
    const r = clasifica(s, d);
    if (!r) return '<div class="ta-res nada">' + I('pulso', 26) + '<div>Faltan la sistólica y la diastólica<small>El resultado sale al momento, con los límites que define el médico de su planta</small></div></div>';
    return '<div class="ta-res ' + (r.apto ? 'ok' : 'mal') + '">' + I(r.apto ? 'ok' : 'mal', 30) + '<div><span class="ta-v">' + (r.apto ? 'APTO' : 'NO APTO') + '</span><small>' + esc(D.nombreTA(r.cat)) + ' · ' + s + '/' + d + ' mmHg' +
      (r.apto ? '' : ' · ' + (r.cat === 'BAJA' ? 'presión baja: reposo, hidratación y nueva toma en 20 min' : 'nueva toma en 15 min y avisar a su supervisor')) + '</small></div></div>';
  }
  RD.VISTAS.medico = {
    yo: () => ({ quien: D.MEDICOS[0], rol: 'medico' }),
    render(E) {
      const pid = RD.estado.medPid, p = pid ? E.personas[pid] : null, hoy = D.inicioHoy(), dias = D.ultimosDias(14);
      const l = E.medico || [], tomasHoy = l.filter(m => m.t >= hoy), noHoy = tomasHoy.filter(m => !m.apto), l14 = l.filter(m => m.t >= dias[0].ini);
      let h = '<div class="wrap">' + P.cabeza('pulso', 'Servicio médico', 'Tensión arterial al llegar · NOM-030-SSA2-2009 · los límites los define el médico de su planta (configurables; aquí, apto de ' + D.TA.minSis + '/' + D.TA.minDia + ' a ' + D.TA.maxSis + '/' + D.TA.maxDia + ' mmHg) · ' + esc(D.MEDICOS[0]), '', 'mod-med');
      h += '<div class="kpis">' + Gr.indicador({ icono: 'pulso', valor: tomasHoy.length, etiqueta: 'Tomas hoy', chispa: D.porDia(l, dias), color: C.azul, k: 'md-hoy', e: tomasHoy.length }) +
        Gr.indicador({ icono: 'mal', valor: noHoy.length, etiqueta: 'No aptos hoy', tono: noHoy.length ? 'mal' : 'ok', k: 'md-no', e: noHoy.length }) +
        Gr.indicador({ icono: 'ok', valor: l14.length ? Math.round(100 * l14.filter(m => m.apto).length / l14.length) + '%' : '—', etiqueta: 'Aptos en 14 días', tono: 'ok', medidor: l14.length ? l14.filter(m => m.apto).length / l14.length : 0, color: C.verde }) +
        Gr.indicador({ icono: 'reloj', valor: tomasHoy.length ? D.hora(tomasHoy[tomasHoy.length - 1].t) : '—', etiqueta: 'Última toma', nota: tomasHoy.length ? nom(E.personas[tomasHoy[tomasHoy.length - 1].pid]) : 'Todavía no hay tomas hoy' }) + '</div>';
      h += '<div class="grid-21"><section class="card"><h2>' + I('mas', 20) + ' Nueva toma</h2>' +
        '<div class="campo"><span class="et">1 · ¿Quién es?</span>' + (p ? '<div class="persona-sel" data-k="med-p" data-e="' + p.id + '">' + M.avatar(p, 50) + '<div><b>' + esc(nom(p)) + '</b><small>' + esc(p.puesto || '') + ' · ' + esc(corta(E.empresas[p.empresaId].razon)) + '</small><small>' + (l.filter(m => m.pid === p.id).length ? 'Última toma: ' + (x => x.sis + '/' + x.dia + ' · ' + A.tiempo(x.t))(l.filter(m => m.pid === p.id).slice(-1)[0]) : 'Primera toma registrada') + '</small></div><button class="btn fant peq" data-med-otra>Cambiar</button></div>'
          : '<div class="grid2" style="margin:0;gap:10px"><button class="btn-escanear" data-med-qr style="padding:18px;font-size:17px">' + I('escaner', 32) + '<span>Escanear su QR</span></button><button class="btn grande fant" data-med-buscar style="height:100%">' + I('lupa', 20) + 'Buscar por nombre</button></div>') + '</div>' +
        // Los ejemplos («Ej. 120») en el gris terciario y la unidad dentro del campo: no parecen valores ya capturados
        '<div class="campo"><span class="et">2 · Tensión arterial</span><div class="ta-form"><div class="campo" style="margin:0"><label for="ta-s">Sistólica</label><span class="con-unidad"><input type="text" inputmode="numeric" maxlength="3" id="ta-s" placeholder="Ej. 120" data-keep="ta-s" autocomplete="off"><i aria-hidden="true">mmHg</i></span></div>' +
        '<div class="campo" style="margin:0"><label for="ta-d">Diastólica</label><span class="con-unidad"><input type="text" inputmode="numeric" maxlength="3" id="ta-d" placeholder="Ej. 80" data-keep="ta-d" autocomplete="off"><i aria-hidden="true">mmHg</i></span></div>' +
        '<div class="campo" style="margin:0"><label for="ta-f">Frec. cardiaca</label><span class="con-unidad"><input type="text" inputmode="numeric" maxlength="3" id="ta-f" placeholder="Ej. 72" data-keep="ta-f" autocomplete="off"><i aria-hidden="true">lpm</i></span></div></div></div>' +
        '<div data-ta-res>' + resultadoTA() + '</div>' +
        '<div class="campo"><label for="ta-obs">Observaciones</label><textarea id="ta-obs" data-keep="ta-obs" placeholder="Opcional"></textarea></div><div data-err></div>' +
        '<button class="btn prim grande bloque" data-med-guardar>' + I('ok', 20) + 'Registrar toma</button>' +
        '<p class="hint" style="margin-top:8px">La hora y quién tomó se guardan solos. Sin señal, en la operación real la toma espera en el teléfono y se manda sola.</p></section>' +
        '<section class="card"><h2>' + I('reloj', 20) + ' Tomas de hoy (' + tomasHoy.length + ')</h2>' + (tomasHoy.length ? '<div class="lista">' + tomasHoy.slice().reverse().slice(0, 12).map(m => T.filaToma(E, m)).join('') + '</div>' : '<div class="vacio">Todavía no hay tomas hoy.</div>') + '</section></div>';
      h += T.figuraTomas14(E, 'med');
      return h + '</div>';
    },
    montar(el) {
      const elegir = p => { RD.estado.medPid = p.id; RD.pintar(); setTimeout(() => { const i = $('#ta-s'); if (i) i.focus(); }, 60); };
      const qr = $('[data-med-qr]', el); if (qr) qr.onclick = () => P.escanear(t => { const p = deQr(t); if (p) elegir(p); else A.toast('Ese QR no es un pase de esta demostración', 'aviso'); }, 'Escanea el QR del trabajador');
      const bu = $('[data-med-buscar]', el); if (bu) bu.onclick = () => P.elegirPersona({ titulo: 'Toma de tensión arterial', alElegir: elegir });
      const ot = $('[data-med-otra]', el); if (ot) ot.onclick = () => { RD.estado.medPid = null; RD.pintar(); };
      const s = $('#ta-s', el), d = $('#ta-d', el), f = $('#ta-f', el), res = $('[data-ta-res]', el);
      const solo = i => { i.value = i.value.replace(/\D/g, '').slice(0, 3); };
      const actualizar = () => { res.innerHTML = resultadoTA(+s.value, +d.value); };
      s.oninput = () => { solo(s); if (s.value.length === 3) d.focus(); actualizar(); };
      d.oninput = () => { solo(d); if (d.value.length === 3) f.focus(); actualizar(); };
      f.oninput = () => solo(f);
      actualizar();
      $('[data-med-guardar]', el).onclick = () => {
        const pid = RD.estado.medPid, err = $('[data-err]', el), r = clasifica(+s.value, +d.value);
        const fallo = !pid ? 'Falta la persona: escanear su QR o buscarla' : !r ? 'Faltan la sistólica (50–260) y la diastólica (30–180)' : f.value && !(+f.value >= 30 && +f.value <= 220) ? 'La frecuencia cardiaca va de 30 a 220' : '';
        if (fallo) { err.innerHTML = '<div class="error-form">' + esc(fallo) + '</div>'; return; }
        const p = S.E.personas[pid];
        S.emitir({ k: 'med_toma', pid, sis: +s.value, dia: +d.value, fc: f.value ? +f.value : null, obs: $('#ta-obs', el).value.trim() });
        A.toast((r.apto ? 'APTO · ' : 'NO APTO · ') + nom(p), r.apto ? 'ok' : 'mal', s.value + '/' + d.value + ' mmHg · ' + D.nombreTA(r.cat) + (r.apto ? '' : ' · se avisó a la planta'));
        s.value = d.value = f.value = ''; $('#ta-obs', el).value = '';
        RD.estado.medPid = null; RD.pintar();
      };
    }
  };

  /* ───────── Supervisor de seguridad ───────── */
  RD.VISTAS.supervisor = {
    yo: () => ({ quien: D.SUPERVISORES[0], rol: 'supervisor' }),
    render(E) {
      const l = (E.incidencias || []).filter(x => x.ambito === 'operativa'), dias = D.ultimosDias(14), hoy = D.inicioHoy();
      const ab = l.filter(x => x.estado !== 'cerrada').slice().reverse(), l14 = l.filter(x => x.t >= dias[0].ini), cerr = l14.filter(x => x.estado === 'cerrada').length;
      const recientes = l.filter(x => x.estado === 'cerrada').slice().reverse().slice(0, 6);
      let h = '<div class="wrap">' + P.cabeza('casco', 'Supervisor de seguridad', 'Incidencias en área operativa · ' + esc(D.SUPERVISORES[0]), '', 'mod-ope');
      h += '<div class="kpis">' + Gr.indicador({ icono: 'alerta', valor: ab.length, etiqueta: 'Abiertas', tono: ab.length ? 'aviso' : 'ok', k: 'sp-ab', e: ab.length }) +
        Gr.indicador({ icono: 'calendario', valor: l.filter(x => x.t >= hoy).length, etiqueta: 'Levantadas hoy', chispa: D.porDia(l, dias), color: C.naranja, k: 'sp-hoy', e: l.filter(x => x.t >= hoy).length }) +
        Gr.indicador({ icono: 'ok', valor: l14.length ? Math.round(100 * cerr / l14.length) + '%' : '—', etiqueta: 'Cerradas con su acción (14 días)', tono: 'ok', medidor: l14.length ? cerr / l14.length : 0, color: C.verde }) +
        Gr.indicador({ icono: 'camara', valor: l14.filter(x => x.foto).length, etiqueta: 'Con foto de evidencia', nota: l14.length + ' en 14 días' }) + '</div>';
      h += '<div class="caseta-acc" style="margin-bottom:16px"><button class="btn-escanear nar" data-sup-qr>' + I('escaner', 46) + '<span>LEVANTAR INCIDENCIA</span><small>Escanea el QR del trabajador · elige qué pasó · foto opcional</small></button>' +
        '<button class="btn grande fant" data-sup-buscar style="border:1.5px solid #f3c3a3;color:var(--naranja)">' + I('lupa', 20) + 'Buscar al trabajador por nombre</button></div>';
      h += '<div class="grid-21"><section class="card"><h2>' + I('alerta', 20) + ' Abiertas (' + ab.length + ')</h2>' + (ab.length ? ab.map(x => P.incidenciaHtml(E, x, true)).join('') : '<div class="vacio">' + I('ok', 22) + '<br>Sin incidencias abiertas.</div>') + '</section>' +
        T.figuraIncidencias14(E, 'sup', 'operativa') + '</div>';
      if (recientes.length) h += '<section class="card"><h2>' + I('ok', 20) + ' Cerradas recientemente</h2>' + recientes.map(x => P.incidenciaHtml(E, x)).join('') + '</section>';
      return h + '</div>';
    },
    montar(el) {
      $('[data-sup-qr]', el).onclick = () => P.escanear(t => { const p = deQr(t); if (p) P.levantarIncidencia('operativa', p); else A.toast('Ese QR no es un pase de esta demostración', 'aviso'); }, 'Escanea el QR del trabajador');
      $('[data-sup-buscar]', el).onclick = () => P.elegirPersona({ titulo: 'Incidencia en área operativa', tono: 'nar', alElegir: p => P.levantarIncidencia('operativa', p) });
    }
  };
})(window);
