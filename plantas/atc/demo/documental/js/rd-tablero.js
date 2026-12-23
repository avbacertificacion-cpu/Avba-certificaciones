/* ══════════════════════════════════════════════════════════════
   AVBA · Demo — EL TABLERO DE LA PLANTA (el cliente)

   Todo en tiempo real y con gráficas: quién está dentro, los accesos de
   14 días, el cumplimiento de sus contratistas, el servicio médico
   (tensión arterial, clasificación de la NOM-030-SSA2-2009) y las
   incidencias del ingreso y del área operativa. Pestañas: #/planta
   (resumen), /accesos, /medico, /incidencias, /contratistas, /personal y
   /p/<persona>.

   Las cifras cuadran: todo se cuenta en los mismos 14 días del tablero
   (D.ultimosDias(14), de las 05:30 de hace 13 días hasta ahora), así las
   fichas, las gráficas y las listas dicen lo mismo.
   Lo que usan la visita guiada y las pruebas: [data-k] y [data-e] de cada
   indicador (pk-dentro, ak-dentro…), [data-dentro] y su renglón
   [data-dentro-pid], [data-hizo] con [data-hizo-k], [data-finc] con
   [data-n], [data-cuadra], #g-* de cada gráfica, [data-descargas],
   [data-veto], [data-cerrar-inc].
   ══════════════════════════════════════════════════════════════ */
(function (G) {
  'use strict';
  const RD = G.RD;
  const { V, M, D, S, A } = RD;
  const Gr = RD.G, I = RD.I, P = RD.P, C = RD.G.C;
  const esc = A.esc, $ = A.$, $$ = A.$$;
  const H = 3600000;
  const suma = l => l.reduce((a, b) => a + b, 0);
  const hhmm = t => D.hora(t);
  const plural = RD.plural;
  /* Los nombres en Título y la empresa con su nombre comercial (sin «S.A. de C.V.»): las MAYÚSCULAS se quedan en los documentos */
  const nom = p => p ? RD.nombreVis(D.nombre(p)) : '';
  const empDe = (E, p) => p && E.empresas[p.empresaId] ? RD.empresaVis(E.empresas[p.empresaId].razon) : '';
  const corta = r => RD.empresaVis(r);

  /* ── Datos para las gráficas ── */
  function dias14() { return D.ultimosDias(14); }
  const en14 = (l, ini) => (l || []).filter(x => x.t >= ini);
  const catDias = dias => dias.map(d => ({ et: d.et, corto: d.corto, hoy: d.hoy, tt: d.hoy ? 'Hoy · ' + d.et : d.et }));
  /* Las últimas 24 horas (siempre una curva completa, a cualquier hora en que se abra la demostración) */
  function curva24(E) {
    const fin = Date.now(), ini = fin - 24 * H, hoy0 = D.inicioDia(fin);
    const et = t => (t < hoy0 ? 'Ayer ' : '') + hhmm(t);
    return { ini, fin, hoy0, puntos: D.dentroCurva(E, 15, ini).map(x => ({ x: x.t, y: x.n, et: x.t >= fin - 60000 ? 'Ahora · ' + hhmm(x.t) : et(x.t) })) };
  }
  function figuraDentro(E, clave, alto) {
    const c = curva24(E), max = Math.max(...c.puntos.map(p => p.y)), pico = c.puntos.find(p => p.y === max);
    const marcas = [], m = new Date(c.ini);
    m.setMinutes(0, 0, 0); m.setHours(m.getHours() + 1);
    while (m.getHours() % 4) m.setHours(m.getHours() + 1);
    for (; +m < c.fin - 40 * 60000; m.setHours(m.getHours() + 4)) marcas.push({ v: +m, et: String(m.getHours()).padStart(2, '0') + ':00' });
    const cuando = t => (t < c.hoy0 ? 'ayer' : 'hoy') + ' a las ' + hhmm(t);
    return Gr.figura({ titulo: 'Personas dentro de planta · últimas 24 horas', sub: max ? 'El máximo: ' + plural(max, 'persona') + ', ' + cuando(pico.x) : 'Nadie dentro en las últimas 24 horas', icono: 'tendencia', id: 'g-dentro-' + clave,
      cuerpo: Gr.lugar({ tipo: 'area', clave: 'dentro-' + clave, alto: alto || 240, puntos: c.puntos, x0: c.ini, x1: c.fin, color: C.azul, marcasX: marcas, unidad: 'personas', unidadFin: 'ahora', nombre: 'Dentro', resumen: 'Personas dentro de planta en las últimas 24 horas' }),
      tabla: Gr.tabla(['Hora', 'Personas dentro'], c.puntos.filter((p, i) => i % 4 === 0 || i === c.puntos.length - 1).map(p => [p.et, p.y])) });
  }
  function figuraAccesos14(E, clave) {
    const dias = dias14(), ent = D.porDia(E.accesos, dias, a => a.tipo === 'E'), neg = D.porDia(E.accesos, dias, a => a.tipo === 'N');
    return Gr.figura({ titulo: 'Entradas y accesos negados · 14 días', sub: plural(suma(ent), 'entrada') + ' y ' + plural(suma(neg), 'acceso negado', 'accesos negados'), icono: 'barrera', id: 'g-acc-' + clave,
      leyenda: [{ nombre: 'Entradas permitidas', color: C.verde, icono: 'ok' }, { nombre: 'Accesos negados', color: C.rojo, icono: 'prohibido' }],
      cuerpo: Gr.lugar({ tipo: 'columnas', clave: 'acc14-' + clave, alto: 230, cats: catDias(dias), series: [{ nombre: 'Permitidas', color: C.verde, valores: ent }, { nombre: 'Negados', color: C.rojo, valores: neg }], etiquetaUltimo: true, resumen: 'Entradas y accesos negados por día' }),
      tabla: Gr.tabla(['Día', 'Entradas', 'Negados'], dias.map((d, i) => [d.hoy ? 'Hoy' : d.et, ent[i], neg[i]])) });
  }
  /* Las incidencias de 14 días; con las dos series, «✓ Cuadra: total = en el ingreso + en área operativa». */
  function figuraIncidencias14(E, clave, filtro, alto, pie) {
    const dias = dias14(), l = (E.incidencias || []);
    const ing = D.porDia(l, dias, x => x.ambito === 'ingreso'), ope = D.porDia(l, dias, x => x.ambito === 'operativa');
    const series = [], ley = [];
    if (filtro !== 'operativa') { series.push({ nombre: 'En el ingreso', color: C.azul, valores: ing }); ley.push({ nombre: 'En el ingreso a planta (caseta)', color: C.azul, icono: 'barrera' }); }
    if (filtro !== 'ingreso') { series.push({ nombre: 'En área operativa', color: C.naranja, valores: ope }); ley.push({ nombre: 'En área operativa (supervisor)', color: C.naranja, icono: 'casco' }); }
    const tot = suma(series.map(s => suma(s.valores))), nI = suma(ing), nO = suma(ope);
    const cuadra = series.length > 1 ? '<p class="cuadra" data-cuadra="' + tot + '|' + nI + '|' + nO + '">' + I('ok', 15) + '<span>Cuadra: <b>' + tot + '</b> = ' + nI + ' en el ingreso + ' + nO + ' en área operativa</span></p>' : '';
    return Gr.figura({ titulo: 'Incidencias · 14 días', sub: plural(tot, 'incidencia registrada', 'incidencias registradas'), icono: 'alerta', id: 'g-inc-' + clave, leyenda: ley.length > 1 ? ley : null,
      cuerpo: Gr.lugar({ tipo: 'columnas', clave: 'inc14-' + clave + '-' + (filtro || 'todas'), alto: alto || 220, cats: catDias(dias), series, resumen: 'Incidencias por día' }), pie: cuadra + (pie || ''),
      tabla: Gr.tabla(['Día'].concat(series.map(s => s.nombre)), dias.map((d, i) => [d.hoy ? 'Hoy' : d.et].concat(series.map(s => s.valores[i])))) });
  }
  function figuraTomas14(E, clave) {
    const dias = dias14(), l = E.medico || [];
    const ap = D.porDia(l, dias, m => m.apto), no = D.porDia(l, dias, m => !m.apto);
    return Gr.figura({ titulo: 'Tomas de tensión arterial · 14 días', sub: plural(suma(ap) + suma(no), 'toma') + ' · ' + plural(suma(no), 'no apto', 'no aptos'), icono: 'pulso', id: 'g-tomas-' + clave,
      leyenda: [{ nombre: 'Apto', color: C.verde, icono: 'ok' }, { nombre: 'No apto', color: C.rojo, icono: 'mal' }],
      cuerpo: Gr.lugar({ tipo: 'columnas', clave: 'tomas14-' + clave, alto: 220, cats: catDias(dias), series: [{ nombre: 'Apto', color: C.verde, valores: ap }, { nombre: 'No apto', color: C.rojo, valores: no }], resumen: 'Tomas de tensión arterial por día' }),
      tabla: Gr.tabla(['Día', 'Apto', 'No apto'], dias.map((d, i) => [d.hoy ? 'Hoy' : d.et, ap[i], no[i]])) });
  }
  /* Cumplimiento general: el anillo, cada contratista (su nombre comercial con su % y la barra abajo) y la barra de aptos / en revisión /
     no aptos. Primero los que tienen algo pendiente. */
  const ORDEN_EMP = { mal: 0, revision: 1, ok: 2 };
  const COLOR_EMP = { ok: C.verde, revision: C.azul, mal: C.rojo };
  function figuraCumplimiento(E) {
    const k = D.kpis(E);
    const emp = Object.values(E.empresas).map(e => ({ e, s: D.estadoEmpresa(E, e) })).sort((a, b) => ORDEN_EMP[a.s.codigo] - ORDEN_EMP[b.s.codigo] || a.s.avance - b.s.avance || corta(a.e.razon).localeCompare(corta(b.e.razon)));
    return '<section class="card g-fig"><div class="g-cab"><div class="g-tit"><span class="g-ic">' + I('escudo', 18) + '</span><div><h2>Cumplimiento de contratistas</h2><p>' + k.habilitadas + ' de ' + plural(k.empresas, 'empresa habilitada', 'empresas habilitadas') + '</p></div></div><a class="btn fant peq" href="#/planta/contratistas">Ver ›</a></div>' +
      '<div class="resumen-cumpl">' + Gr.anillo(k.personas ? k.aptos / k.personas : 0, { color: C.verde, pista: '#e8f3ea', et: 'del personal', tam: 116 }) +
      '<div class="cumpl-tot"><b>' + k.aptos + ' de ' + plural(k.personas, 'persona') + '</b> pueden entrar hoy' +
      Gr.segmentada([{ nombre: 'Aptos', valor: k.aptos, color: C.verde, icono: I('ok', 14) }, { nombre: 'En revisión', valor: k.revision, color: C.azul, icono: I('reloj', 14) }, { nombre: 'No pueden ingresar', valor: k.noAptos, color: C.rojo, icono: I('prohibido', 14) }]) + '</div></div>' +
      '<ul class="cumpl-l">' + emp.map(({ e, s }, i) => { const pc = Math.round(s.avance * 100);
        return '<li data-k="cm-' + e.id + '" data-e="' + s.codigo + '" style="--i:' + i + '" title="' + esc(e.razon) + ' · ' + esc(D.TXT_EMPRESA[s.codigo]) + '"><span class="fila-ic ' + ({ ok: 'ok', revision: '', mal: 'mal' })[s.codigo] + '">' + I({ ok: 'ok', revision: 'reloj', mal: 'prohibido' }[s.codigo], 14) + '</span>' +
          '<span class="nom">' + esc(corta(e.razon)) + '</span><span class="num">' + pc + '%</span><span class="pista" aria-hidden="true"><i style="width:' + pc + '%;background:' + COLOR_EMP[s.codigo] + '"></i></span></li>'; }).join('') + '</ul>' +
      '<p class="hint" style="margin-top:10px">El % de cada contratista: sus documentos de empresa aprobados y vigentes.</p></section>';
  }

  /* ── Lo que la plataforma hizo por su planta · 14 días ──
     Sólo lo que se calcula de los datos de la sala (S.E), sin cifras inventadas; de dónde sale cada una, en su renglón. */
  function hizo(E) {
    const ini = dias14()[0].ini;
    // 1) Intentos de entrada detenidos en la caseta: los accesos «N» (negados) de E.accesos en los 14 días, y el motivo más común (D.motivoNegado)
    const neg = en14(E.accesos, ini).filter(a => a.tipo === 'N'), motivos = {};
    for (const a of neg) { const m = D.motivoNegado((a.motivos || [])[0]); motivos[m] = (motivos[m] || 0) + 1; }
    const top = Object.entries(motivos).sort((a, b) => b[1] - a[1])[0];
    // 2) Documentos que la validación automática regresó al proveedor sin llegar a una persona: E.docs con auto.veredicto «rechazado» subidos en
    //    los 14 días (D.cola nunca los pone en la cola de la revisora)
    const docs = Object.values(E.docs), regresados = docs.filter(d => d.auto && d.auto.veredicto === 'rechazado' && d.subido >= ini);
    // 3) Vencimientos: los requisitos que hoy están vencidos (y ya bloquean el acceso solos) y los que vencen en los días de aviso de la
    //    matriz (su proveedor ya los ve «por vencer»): D.estadoPersona / D.estadoEmpresa de cada persona y empresa activa
    let vencidos = 0, porVencer = 0;
    const cuenta = reqs => { for (const r of reqs) { if (r.c === 'vencido') vencidos++; else if (r.c === 'por_vencer') porVencer++; } };
    for (const p of Object.values(E.personas)) if (!p.baja) cuenta(D.estadoPersona(E, p).reqs);
    for (const e of Object.values(E.empresas)) cuenta(D.estadoEmpresa(E, e).reqs);
    // 4) NO APTO al llegar: las tomas de tensión arterial de E.medico no aptas en los 14 días
    const noAptos = en14(E.medico, ini).filter(m => !m.apto);
    // 5) Incidencias de los 14 días (E.incidencias) cerradas con la acción que se tomó
    const inc = en14(E.incidencias, ini), cerradas = inc.filter(x => x.estado === 'cerrada');
    // 6) La revisión de una persona de AVBA, SIN cifra: el promedio de la sala sale de los tiempos de los datos de arranque, no de algo medido,
    //    y el cliente lo leería como el tiempo de servicio de AVBA (DECISIONES 5). Administración sí ve su promedio (rd-vistas.js).
    const tile = (k, icono, titulo, valor, detalle, v) => '<div class="hizo-i" data-hizo-k="' + k + '" data-v="' + esc(v || String(valor).replace(/<[^>]+>/g, '')) + '"><div class="top-i">' + I(icono, 17) + '<span>' + titulo + '</span></div><div class="n">' + valor + '</div><div class="d">' + detalle + '</div></div>';
    return '<section class="hizo" data-hizo><div class="hizo-cab"><span class="sq">' + I('escudo', 22) + '</span><div><h2>Lo que la plataforma hizo por su planta · 14 días</h2><p>Contado de lo que pasó en esta planta, sin que nadie tuviera que revisarlo a mano.</p></div></div><div class="hizo-g">' +
      tile('negados', 'barrera', 'Intentos de entrada detenidos', neg.length, top ? 'Lo más común: <b>' + esc(top[0].toLowerCase()) + '</b> (' + top[1] + ')' : 'Nadie intentó entrar sin sus papeles') +
      tile('regresados', 'rayo', 'Documentos regresados solos', regresados.length, 'La validación automática los regresó con el motivo, <b>sin llegar a un revisor</b>') +
      // Sin vencidos hoy, un cero no es un logro: la tarjeta dice lo que vence pronto (el aviso que su proveedor ya ve) o que todo está al día
      (vencidos ? tile('vencidos', 'calendario', 'Vencidos que se bloquearon solos', vencidos, plural(porVencer, 'documento vence', 'documentos vencen') + ' pronto: <b>su proveedor ya lo ve</b>')
        : porVencer ? tile('vencidos', 'calendario', 'Vencen pronto', porVencer, (porVencer === 1 ? 'Su proveedor ya lo ve' : 'Su proveedor ya los ve') + '; si no renueva, <b>el acceso se bloquea solo</b>')
        : tile('vencidos', 'calendario', 'Vencimientos al día', '<span class="hizo-ic">' + I('ok', 30) + '</span>', 'Lo que venza <b>se bloquea solo</b>, con aviso 15 días antes', 'al-dia')) +
      tile('noaptos', 'pulso', 'No aptos detectados al llegar', noAptos.length, 'Tensión arterial fuera de los límites de su médico, <b>al momento</b>') +
      tile('cerradas', 'ok', 'Incidencias cerradas con su acción', cerradas.length + '<small> de ' + inc.length + '</small>', 'Cada una con lo que se hizo, a la vista de la planta') +
      tile('revisor', 'usuarios', 'Revisión de una persona de AVBA', '<span class="hizo-ic">' + I('usuarios', 30) + '</span>', 'Después de la validación automática, <b>en el tiempo que se pacte con su planta</b>', 'pactado') +
      '</div></section>';
  }

  /* ── Lo último en planta: una línea de tiempo con lo que pasa (entradas, salidas, negados, incidencias y tomas) ── */
  function loUltimo(E, n) {
    const ev = [];
    for (const a of E.accesos.slice(-80)) ev.push({ t: a.t, k: 'ac-' + a.u, c: { E: 'ent', S: 'sal', N: 'neg' }[a.tipo], pid: a.pid, a });
    for (const x of (E.incidencias || []).slice(-40)) ev.push({ t: x.t, k: 'in-' + x.u, c: 'inc', pid: x.pid, x });
    for (const m of (E.medico || []).slice(-40)) ev.push({ t: m.t, k: 'ta-' + m.u, c: 'ta', pid: m.pid, m });
    ev.sort((a, b) => b.t - a.t);
    const IC = { ent: 'entrada', sal: 'salida', neg: 'prohibido', inc: 'alerta', ta: 'pulso' };
    const fila = e => {
      const p = E.personas[e.pid], quien = '<em>' + esc(nom(p) || e.pid) + '</em>', emp = esc(empDe(E, p));
      let q = '', d = '', cls = e.c;
      if (e.c === 'ent') { q = quien + ' entró a planta'; d = emp; }
      else if (e.c === 'sal') { q = quien + ' salió de planta'; d = emp; }
      else if (e.c === 'neg') { q = 'Acceso negado a ' + quien; d = esc(D.motivoNegado((e.a.motivos || [])[0])) + (emp ? ' · ' + emp : ''); }
      else if (e.c === 'inc') { q = esc(D.nombreInc(e.x.tipo)) + ' · ' + quien; d = (e.x.ambito === 'operativa' ? 'Área operativa' : 'Ingreso a planta') + (e.x.lugar && e.x.ambito === 'operativa' ? ' · ' + esc(e.x.lugar) : '') + (emp ? ' · ' + emp : ''); }
      else { q = 'TA ' + e.m.sis + '/' + e.m.dia + ' · ' + (e.m.apto ? 'apto' : '<b>NO APTO</b>') + ' · ' + quien; d = esc(D.nombreTA(e.m.cat)) + (emp ? ' · ' + emp : ''); if (!e.m.apto) cls += ' no'; }
      return '<li data-ir="#/planta/p/' + esc(e.pid) + '" data-k="lu-' + esc(e.k) + '" data-e="1"><span class="pt ' + cls + '">' + I(IC[e.c], 17) + '</span><span class="q">' + q + '</span><time datetime="' + new Date(e.t).toISOString() + '">' + A.tiempo(e.t) + '</time><span class="d">' + d + '</span></li>';
    };
    return ev.length ? '<div class="desliza corta"><ol class="linea-t">' + ev.slice(0, n || 16).map(fila).join('') + '</ol></div>' : '<div class="vacio">Todavía no pasa nada hoy.</div>';
  }

  /* Estancia promedio dentro (entrada con su salida, de los últimos 14 días). */
  function estancias(E) {
    const ini = dias14()[0].ini, ab = {}, out = [];
    for (const a of E.accesos) {
      if (a.tipo === 'E') ab[a.pid] = a.t;
      else if (a.tipo === 'S' && ab[a.pid]) { const m = (a.t - ab[a.pid]) / 60000; if (a.t >= ini && m > 0 && m < 20 * 60) out.push(m); delete ab[a.pid]; }
    }
    return out;
  }
  const horas = m => { const h = Math.floor(m / 60), r = Math.round(m % 60); return h + ' h' + (r ? ' ' + r + ' min' : ''); };
  /* Mapa de calor: cuántas cosas pasan por día y franja horaria. */
  function calorPor(lista, filas, banda, cuenta) {
    const vals = filas.map(() => new Array(24 / banda).fill(0));
    for (const x of lista) { const r = cuenta(x); if (r == null) continue; vals[r][Math.floor(new Date(x.t).getHours() / banda)]++; }
    return vals;
  }
  const BANDAS = (b) => Array.from({ length: 24 / b }, (_, i) => String(i * b).padStart(2, '0') + '–' + String(i * b + b).padStart(2, '0'));

  /* ── Pestañas ── */
  function resumen(E) {
    const k = D.kpis(E), dias = dias14(), c = curva24(E);
    const ent = D.porDia(E.accesos, dias, a => a.tipo === 'E'), neg = D.porDia(E.accesos, dias, a => a.tipo === 'N');
    const tomas = D.porDia(E.medico, dias), inc = D.porDia(E.incidencias, dias);
    const porHora = c.puntos.filter((p, i) => i % 4 === 0).map(p => p.y).concat(k.dentro);
    const ayer = ent[ent.length - 2] || 0;
    let h = '<div class="kpis">' +
      Gr.indicador({ icono: 'usuarios', valor: k.dentro, etiqueta: 'Dentro de planta ahora', tono: 'ok', chispa: porHora, color: C.verde, nota: 'Se actualiza solo', k: 'pk-dentro', e: k.dentro }) +
      Gr.indicador({ icono: 'entrada', valor: k.entradasHoy, etiqueta: 'Entradas hoy', chispa: ent, color: C.azul, nota: 'Ayer: ' + ayer, k: 'pk-ent', e: k.entradasHoy }) +
      Gr.indicador({ icono: 'prohibido', valor: k.negadosHoy, etiqueta: 'Accesos negados hoy', tono: k.negadosHoy ? 'mal' : '', chispa: neg, color: C.rojo, nota: suma(neg) + ' en 14 días', k: 'pk-neg', e: k.negadosHoy }) +
      Gr.indicador({ icono: 'escudo', valor: k.aptos, de: k.personas, etiqueta: 'Personal apto para ingresar', tono: 'ok', medidor: k.personas ? k.aptos / k.personas : 0, color: C.verde, k: 'pk-aptos', e: k.aptos }) +
      Gr.indicador({ icono: 'pulso', valor: k.tomasHoy, etiqueta: 'Tomas de tensión hoy', tono: k.noAptosHoy ? 'mal' : 'med', chispa: tomas, color: C.teal, nota: k.noAptosHoy ? plural(k.noAptosHoy, 'no apto', 'no aptos') + ' hoy' : 'Todos aptos hoy', k: 'pk-ta', e: k.tomasHoy + '.' + k.noAptosHoy }) +
      Gr.indicador({ icono: 'alerta', valor: k.incAbiertas, etiqueta: 'Incidencias abiertas', tono: k.incAbiertas ? 'aviso' : 'ok', chispa: inc, color: C.naranja, nota: k.incHoy + ' hoy', k: 'pk-inc', e: k.incAbiertas }) + '</div>';
    h += '<div class="grid-21">' + figuraDentro(E, 'r', 420) + figuraCumplimiento(E) + '</div>';
    h += hizo(E);
    h += '<div class="grid2">' + figuraAccesos14(E, 'r') + figuraIncidencias14(E, 'r') + '</div>';
    h += '<div class="grid2">' + figuraTomas14(E, 'r') + '<section class="card"><h2>' + I('campana', 20) + ' Lo último en planta <span class="en-vivo" style="margin-left:6px">En vivo</span></h2>' + loUltimo(E) + '</section></div>';
    return h;
  }

  function accesos(E) {
    const k = D.kpis(E), hoy = D.inicioHoy(), dentro = D.dentro(E), ahora = Date.now();
    const salHoy = E.accesos.filter(a => a.t >= hoy && a.tipo === 'S').length, est = estancias(E);
    const prom = est.length ? suma(est) / est.length : 0;
    let h = '<div class="kpis">' +
      Gr.indicador({ icono: 'usuarios', valor: k.dentro, etiqueta: 'Dentro de planta ahora', tono: 'ok', k: 'ak-dentro', e: k.dentro }) +
      Gr.indicador({ icono: 'entrada', valor: k.entradasHoy, etiqueta: 'Entradas hoy', k: 'ak-ent', e: k.entradasHoy }) +
      Gr.indicador({ icono: 'salida', valor: salHoy, etiqueta: 'Salidas hoy', k: 'ak-sal', e: salHoy }) +
      Gr.indicador({ icono: 'prohibido', valor: k.negadosHoy, etiqueta: 'Accesos negados hoy', tono: k.negadosHoy ? 'mal' : '', k: 'ak-neg', e: k.negadosHoy }) +
      Gr.indicador({ icono: 'reloj', valor: prom ? horas(prom) : '—', etiqueta: 'Estancia promedio (14 días)', nota: plural(est.length, 'visita completa', 'visitas completas') }) + '</div>';
    // Dentro de planta ahora: lo más reciente arriba; quien entró en los últimos 5 minutos, con «Acaba de entrar»
    const filaDentro = x => { const nuevo = ahora - x.a.t < 5 * 60000;
      return '<div class="fila clic" data-ir="#/planta/p/' + x.p.id + '" data-dentro-pid="' + x.p.id + '" data-k="dn-' + x.p.id + '" data-e="' + x.a.t + '">' + M.avatar(x.p, 36) + '<div class="cuerpo"><b>' + esc(nom(x.p)) + '</b><small>' + esc(empDe(E, x.p)) + ' · entró a las ' + hhmm(x.a.t) + (nuevo ? '' : ' · lleva ' + horas((ahora - x.a.t) / 60000)) + '</small></div>' + (nuevo ? '<div class="der"><span class="chip nuevo">' + I('entrada', 13) + 'Acaba de entrar</span></div>' : '') + '</div>'; };
    h += '<div class="grid2"><section class="card" data-dentro><h2>' + I('usuarios', 20) + ' Dentro de planta ahora (' + dentro.length + ')</h2>' +
      (dentro.length ? '<div class="desliza"><div class="lista">' + dentro.sort((a, b) => b.a.t - a.a.t).map(filaDentro).join('') + '</div></div>' : '<div class="vacio">Nadie dentro.</div>') + '</section>' +
      figuraDentro(E, 'a') + '</div>';
    h += figuraAccesos14(E, 'a');
    // Por qué se negó y a qué hora se entra
    const neg = E.accesos.filter(a => a.tipo === 'N' && a.t >= dias14()[0].ini), cnt = {};
    for (const a of neg) { const m = D.motivoNegado((a.motivos || [])[0]); cnt[m] = (cnt[m] || 0) + 1; }
    const filasNeg = Object.entries(cnt).sort((a, b) => b[1] - a[1]).map(([m, n]) => ({ et: m, valor: n }));
    const ult7 = D.ultimosDias(7);
    const vals = calorPor(E.accesos.filter(a => a.tipo === 'E' && a.t >= ult7[0].ini), ult7, 3, x => { const i = ult7.findIndex(d => x.t >= d.ini && x.t < d.fin); return i < 0 ? null : i; });
    h += '<div class="grid2">' + Gr.figura({ titulo: 'Por qué se negó el acceso · 14 días', sub: plural(neg.length, 'intento negado', 'intentos negados') + ': nadie entra sin su documentación', icono: 'prohibido', id: 'g-motivos',
      cuerpo: Gr.barras({ filas: filasNeg, color: C.rojo, nombre: 'Intentos', vacio: 'Ningún acceso negado.' }), tabla: Gr.tabla(['Motivo', 'Intentos'], filasNeg.map(f => [f.et, f.valor])) }) +
      Gr.figura({ titulo: '¿A qué hora entran? · 7 días', sub: 'Entradas por día y franja de 3 horas', icono: 'calendario', id: 'g-calor-acc',
        cuerpo: Gr.calor({ filas: ult7.map(d => d.hoy ? 'Hoy' : d.et), cols: BANDAS(3), valores: vals, nombre: 'Entradas', unidad: 'entradas' }),
        tabla: Gr.tabla(['Día'].concat(BANDAS(3)), ult7.map((d, i) => [d.hoy ? 'Hoy' : d.et].concat(vals[i]))) }) + '</div>';
    const mov = E.accesos.filter(a => a.t >= hoy).slice().reverse().slice(0, 40);
    h += '<section class="card"><h2>' + I('reloj', 20) + ' Movimientos de hoy</h2>' + (mov.length ? '<div class="desliza"><div class="lista">' + mov.map(a => { const p = E.personas[a.pid], Cx = { E: ['ok', 'entrada', 'Entrada'], S: ['', 'salida', 'Salida'], N: ['mal', 'prohibido', 'Acceso negado'] }[a.tipo]; return '<div class="fila" data-k="ac-' + a.u + '" data-e="1"><span class="fila-ic ' + Cx[0] + '">' + I(Cx[1], 18) + '</span><div class="cuerpo"><b>' + Cx[2] + ' · ' + esc(p ? nom(p) : a.pid) + '</b><small>' + hhmm(a.t) + ' · ' + esc(empDe(E, p)) + (a.motivos && a.motivos.length ? ' · ' + esc(a.motivos[0]) : '') + '</small></div></div>'; }).join('') + '</div></div>' : '<div class="vacio">Sin movimientos hoy.</div>') + '</section>';
    return h;
  }

  /* Las 5 clases de tensión arterial para la gráfica (rampa ordinal). */
  const CLASES_TA = [['Presión baja', ['BAJA']], ['Óptima o normal', ['OPTIMA', 'NORMAL']], ['Normal alta', ['ALTA']], ['Hipertensión grado 1', ['HTA1']], ['Hipertensión grado 2 o 3', ['HTA2', 'HTA3']]];
  const NOM030 = 'Clasificación de la NOM-030-SSA2-2009 · los límites de aptitud los define el médico de su planta (configurables)';
  function medico(E) {
    const l = E.medico || [], dias = dias14(), ini = dias[0].ini, hoy = D.inicioHoy();
    const l14 = l.filter(m => m.t >= ini), tomasHoy = l.filter(m => m.t >= hoy), noHoy = tomasHoy.filter(m => !m.apto);
    const aptos14 = l14.filter(m => m.apto).length, personas = new Set(l14.map(m => m.pid)).size;
    let h = '<div class="nota-demo" style="display:flex;gap:8px;align-items:flex-start">' + I('candado', 18) + '<span>Información sensible: los datos médicos sólo los ven el servicio médico y la planta. El contratista sólo sabe si su trabajador fue apto o no.</span></div>';
    h += '<div class="kpis">' +
      Gr.indicador({ icono: 'pulso', valor: tomasHoy.length, etiqueta: 'Tomas de tensión hoy', tono: 'med', chispa: D.porDia(l, dias), color: C.teal, k: 'mk-hoy', e: tomasHoy.length }) +
      Gr.indicador({ icono: 'mal', valor: noHoy.length, etiqueta: 'No aptos hoy', tono: noHoy.length ? 'mal' : 'ok', chispa: D.porDia(l, dias, m => !m.apto), color: C.rojo, k: 'mk-no', e: noHoy.length }) +
      Gr.indicador({ icono: 'ok', valor: l14.length ? Math.round(100 * aptos14 / l14.length) + '%' : '—', etiqueta: 'Aptos en 14 días', tono: 'ok', medidor: l14.length ? aptos14 / l14.length : 0, color: C.verde }) +
      Gr.indicador({ icono: 'usuarios', valor: personas, etiqueta: 'Personas atendidas (14 días)', tono: 'med', nota: plural(l14.length, 'toma') + ' en total' }) + '</div>';
    const cls = CLASES_TA.map(c => l14.filter(m => c[1].includes(m.cat)).length);
    const series = CLASES_TA.map((c, i) => ({ nombre: c[0], color: Gr.ORD5[i] }));
    const filas = CLASES_TA.map((c, i) => ({ et: c[0], valores: cls.map((v, j) => (j === i ? v : 0)) }));
    h += '<div class="grid-21">' + figuraTomas14(E, 'm') + Gr.figura({ titulo: 'Clasificación de la tensión arterial · 14 días', sub: NOM030, icono: 'termometro', id: 'g-clases',
      cuerpo: Gr.barras({ filas, series, unidad: 'tomas' }), tabla: Gr.tabla(['Clasificación', 'Tomas'], CLASES_TA.map((c, i) => [c[0], cls[i]])) }) + '</div>';
    const puntos = l14.map(m => { const p = E.personas[m.pid]; return { x: m.sis, y: m.dia, color: m.apto ? C.verde : C.rojo, tt: { t: nom(p) + ' · ' + A.tiempo(m.t), f: [['TA', m.apto ? C.verde : C.rojo, m.sis + '/' + m.dia + ' mmHg'], [D.nombreTA(m.cat) + (m.apto ? ' · apto' : ' · no apto'), '', m.fc ? 'FC ' + m.fc : '']] } }; });
    const xs = l14.map(m => m.sis), ys = l14.map(m => m.dia);
    const xmin = Math.min(90, Math.floor((Math.min(...xs, 100) - 5) / 10) * 10), xmax = Math.max(160, Math.ceil((Math.max(...xs, 140) + 5) / 10) * 10);
    const ymin = Math.min(50, Math.floor((Math.min(...ys, 60) - 5) / 10) * 10), ymax = Math.max(100, Math.ceil((Math.max(...ys, 90) + 5) / 10) * 10);
    h += '<div class="grid-21">' + Gr.figura({ titulo: 'Cada toma de los últimos 14 días', sub: 'Sistólica contra diastólica: dentro del recuadro es apto con los límites de su médico (' + D.TA.minSis + '/' + D.TA.minDia + ' a ' + D.TA.maxSis + '/' + D.TA.maxDia + ' mmHg)', icono: 'pulso', id: 'g-disp',
      leyenda: [{ nombre: 'Apto', color: C.verde, forma: 'punto', icono: 'ok' }, { nombre: 'No apto', color: C.rojo, forma: 'punto', icono: 'mal' }],
      cuerpo: Gr.lugar({ tipo: 'dispersion', clave: 'disp', alto: 340, puntos, xmin, xmax, ymin, ymax, zona: { x0: D.TA.minSis, x1: D.TA.maxSis, y0: D.TA.minDia, y1: D.TA.maxDia, et: 'Rango apto' }, ejeX: 'Sistólica (mmHg)', ejeY: 'Diastólica (mmHg)', resumen: 'Tomas de tensión arterial' }),
      tabla: Gr.tabla(['Cuándo', 'Persona', 'TA', 'Clasificación', 'Resultado'], l14.slice().reverse().map(m => [A.tiempo(m.t), nom(E.personas[m.pid]), m.sis + '/' + m.dia, D.nombreTA(m.cat), m.apto ? 'Apto' : 'No apto'])) }) +
      seguimiento(E, l14) + '</div>';
    h += '<section class="card"><h2>' + I('reloj', 20) + ' Tomas de hoy (' + tomasHoy.length + ')</h2>' + (tomasHoy.length ? '<div class="desliza"><div class="lista">' + tomasHoy.slice().reverse().map(m => filaToma(E, m)).join('') + '</div></div>' : '<div class="vacio">Todavía no hay tomas hoy.</div>') + '<p class="hint" style="margin-top:8px">Las registra el servicio médico al llegar cada trabajador (perfil «Servicio médico»).</p></section>';
    return h;
  }
  /* Seguimiento: cada persona con alguna toma no apta en 14 días, una vez: su última toma no apta en grande, cuántas no aptas tuvo y
     cómo va su sistólica (todas sus tomas de los 14 días). */
  function seguimiento(E, l14) {
    const por = {};
    for (const m of l14) (por[m.pid] = por[m.pid] || []).push(m);
    const gente = Object.entries(por).map(([pid, l]) => ({ pid, l, no: l.filter(m => !m.apto) })).filter(x => x.no.length)
      .sort((a, b) => b.no[b.no.length - 1].t - a.no[a.no.length - 1].t).slice(0, 6);
    const fila = x => { const p = E.personas[x.pid], u = x.no[x.no.length - 1];
      return '<div class="seg-p" data-ir="#/planta/p/' + esc(x.pid) + '" data-k="sg-' + esc(x.pid) + '" data-e="' + x.no.length + '.' + esc(u.u) + '">' + M.avatar(p, 38) + '<div class="q"><b>' + esc(nom(p)) + '</b><small>' + esc(empDe(E, p)) + '</small></div>' +
        '<div class="ta"><b>' + u.sis + '/' + u.dia + '</b><small>' + esc(A.tiempo(u.t)) + '</small></div>' +
        '<div class="veces"><span>' + plural(x.no.length, 'toma no apta', 'tomas no aptas') + ' en 14 días · ' + esc(D.nombreTA(u.cat)) + '</span></div></div>'; };
    return '<section class="card"><h2>' + I('alerta', 20) + ' Seguimiento: no aptos</h2>' + (gente.length ? '<div class="desliza">' + gente.map(fila).join('') + '</div>' : '<div class="vacio">Sin no aptos en 14 días.</div>') + '</section>';
  }
  /* Una toma; «sinNombre» en la ficha de la persona (su nombre ya está arriba). */
  function filaToma(E, m, sinNombre) {
    const p = E.personas[m.pid], ta = m.sis + '/' + m.dia + ' mmHg' + (m.fc ? ' · FC ' + m.fc : '');
    return '<div class="fila" data-k="tm-' + m.u + '" data-e="1"><span class="fila-ic ' + (m.apto ? 'ok' : 'mal') + '">' + I(m.apto ? 'ok' : 'mal', 18) + '</span><div class="cuerpo"><b>' + esc(sinNombre ? ta : nom(p)) + '</b><small>' + (sinNombre ? '' : ta + ' · ') + esc(D.nombreTA(m.cat)) + ' · ' + A.tiempo(m.t) + '</small>' + (m.obs ? '<small>' + esc(m.obs) + '</small>' : '') + '</div><span class="chip ' + (m.apto ? 'ok' : 'mal') + '">' + (m.apto ? 'APTO' : 'NO APTO') + '</span></div>';
  }

  function incidencias(E) {
    // Todo de los mismos 14 días (las fichas, las cifras, las gráficas y la lista): así cuadran
    const f = RD.estado.filtroInc || 'todas', dias = dias14(), todas = en14(E.incidencias, dias[0].ini), l = todas.filter(x => f === 'todas' || x.ambito === f);
    const hoy = D.inicioHoy(), abiertas = l.filter(x => x.estado !== 'cerrada'), cerradas = l.filter(x => x.estado === 'cerrada').length;
    const nIng = todas.filter(x => x.ambito === 'ingreso').length, nOpe = todas.filter(x => x.ambito === 'operativa').length;
    let h = '<div class="filtros">' + [['todas', 'Todas · 14 días', todas.length], ['ingreso', 'En el ingreso', nIng], ['operativa', 'En área operativa', nOpe]].map(x => '<button data-finc="' + x[0] + '" data-n="' + x[2] + '" class="' + (x[0] === f ? 'act' : '') + '">' + x[1] + ' (' + x[2] + ')</button>').join('') + '</div>';
    h += '<div class="kpis">' +
      Gr.indicador({ icono: 'alerta', valor: abiertas.length, etiqueta: 'Abiertas', tono: abiertas.length ? 'aviso' : 'ok', k: 'ik-ab', e: abiertas.length }) +
      Gr.indicador({ icono: 'calendario', valor: l.filter(x => x.t >= hoy).length, etiqueta: 'Hoy', chispa: D.porDia(l, dias), color: f === 'ingreso' ? C.azul : C.naranja, k: 'ik-hoy', e: l.filter(x => x.t >= hoy).length }) +
      Gr.indicador({ icono: 'ok', valor: l.length ? Math.round(100 * cerradas / l.length) + '%' : '—', etiqueta: 'Cerradas con su acción (14 días)', tono: 'ok', medidor: l.length ? cerradas / l.length : 0, color: C.verde }) +
      Gr.indicador({ icono: 'camara', valor: l.filter(x => x.foto).length, etiqueta: 'Con foto de evidencia (14 días)', nota: plural(l.length, 'incidencia') + ' en 14 días' }) + '</div>';
    // Por tipo (con el color de su ámbito) y por contratista
    const tipos = {};
    for (const x of l) tipos[x.tipo] = (tipos[x.tipo] || 0) + 1;
    const series = [{ nombre: 'En el ingreso', color: C.azul }, { nombre: 'En área operativa', color: C.naranja }];
    const filasT = Object.entries(tipos).sort((a, b) => b[1] - a[1]).map(([t, n]) => ({ et: D.nombreInc(t), valores: D.ambitoInc(t) === 'ingreso' ? [n, 0] : [0, n], ic: '<span class="fila-ic ' + (D.ambitoInc(t) === 'ingreso' ? '' : 'nar') + '" style="width:28px;height:28px;border-radius:8px">' + I(D.iconoInc(t), 15) + '</span>' }));
    const reparto = f === 'todas' && todas.length ? '<div style="margin-top:14px"><p class="hint" style="margin-bottom:6px">Dónde pasan</p>' + Gr.segmentada([{ nombre: 'En el ingreso a planta', valor: nIng, color: C.azul, icono: I('barrera', 14) }, { nombre: 'En área operativa', valor: nOpe, color: C.naranja, tinta: C.tintaNaranja, icono: I('casco', 14) }]) + '</div>' : '';
    h += '<div class="grid-21">' + figuraIncidencias14(E, 'i', f === 'todas' ? '' : f, 300, reparto) + Gr.figura({ titulo: 'Por tipo · 14 días', sub: 'Qué pasa con más frecuencia', icono: 'lista', id: 'g-tipos',
      leyenda: f === 'todas' ? [{ nombre: 'Ingreso', color: C.azul }, { nombre: 'Operativa', color: C.naranja }] : null,
      cuerpo: Gr.barras({ filas: filasT, series, vacio: 'Sin incidencias en 14 días.' }), tabla: Gr.tabla(['Tipo', 'Ámbito', 'Incidencias'], filasT.map(x => [x.et, x.valores[0] ? 'Ingreso' : 'Operativa', x.valores[0] + x.valores[1]])) }) + '</div>';
    const porEmp = Object.values(E.empresas).map(e => { const lx = l.filter(x => (E.personas[x.pid] || {}).empresaId === e.id); return { et: corta(e.razon), valores: [lx.filter(x => x.ambito === 'ingreso').length, lx.filter(x => x.ambito === 'operativa').length] }; }).filter(x => x.valores[0] + x.valores[1]).sort((a, b) => (b.valores[0] + b.valores[1]) - (a.valores[0] + a.valores[1]));
    const DSEM = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
    const vals = calorPor(l, DSEM, 4, x => (new Date(x.t).getDay() + 6) % 7);
    h += '<div class="grid2">' + Gr.figura({ titulo: 'Por contratista · 14 días', sub: 'Para hablar con cada uno con datos', icono: 'edificio', id: 'g-inc-emp',
      leyenda: f === 'todas' ? [{ nombre: 'Ingreso', color: C.azul }, { nombre: 'Operativa', color: C.naranja }] : null,
      cuerpo: Gr.barras({ filas: porEmp, series, vacio: 'Sin incidencias.' }), tabla: Gr.tabla(['Contratista', 'Ingreso', 'Operativa'], porEmp.map(x => [x.et, x.valores[0], x.valores[1]])) }) +
      Gr.figura({ titulo: '¿Cuándo pasan? · 14 días', sub: 'Por día de la semana y franja de 4 horas', icono: 'calendario', id: 'g-calor-inc',
        cuerpo: Gr.calor({ filas: DSEM, cols: BANDAS(4), valores: vals, nombre: 'Incidencias', unidad: 'incidencias' }),
        tabla: Gr.tabla(['Día'].concat(BANDAS(4)), DSEM.map((d, i) => [d].concat(vals[i]))) }) + '</div>';
    const rec = l.slice().reverse().slice(0, 30);
    h += '<section class="card"><h2>' + I('alerta', 20) + ' Incidencias recientes</h2><p class="sub" style="margin:-4px 0 8px">Las del ingreso las registra la caseta; las del área operativa, el supervisor de seguridad escaneando el QR del trabajador. Llegan al momento a la planta y al contratista.</p>' +
      (rec.length ? '<div class="desliza">' + rec.map(x => P.incidenciaHtml(E, x, true)).join('') + '</div>' : '<div class="vacio">Sin incidencias en 14 días.</div>') + '</section>';
    return h;
  }

  /* Contratistas: una tabla (empresa, personas, aptas, en revisión, % de documentos y semáforo), la gráfica por proveedor y lo que vence. */
  function tablaContratistas(E) {
    const SEM = { ok: ['ok', 'Habilitada'], revision: ['rev', 'En revisión'], mal: ['mal', 'No habilitada'] };
    const raiz = Object.values(E.empresas).filter(e => !e.padre).sort((a, b) => corta(a.razon).localeCompare(corta(b.razon)));
    const filas = [];
    const agrega = (e, nivel) => { filas.push({ e, nivel }); for (const s of D.subsDe(E, e.id)) agrega(s, nivel + 1); };
    raiz.forEach(e => agrega(e, 0));
    const fila = ({ e, nivel }) => {
      const s = D.estadoEmpresa(E, e), per = D.personasDe(E, e.id), c = { apto: 0, revision: 0, no_apto: 0 }, pc = Math.round(s.avance * 100);
      for (const p of per) c[D.estadoPersona(E, p).codigo]++;
      const motivo = s.codigo === 'ok' ? 'Documentación de la empresa completa' : (s.motivos[0] || (s.revision.length ? plural(s.revision.length, 'documento en revisión', 'documentos en revisión') : ''));
      return '<tr data-k="ct-' + e.id + '" data-e="' + s.codigo + '"><td class="emp"' + (nivel ? ' style="padding-left:' + (7 + nivel * 18) + 'px"' : '') + '><b>' + (nivel ? '↳ ' : '') + esc(corta(e.razon)) + '</b><small>' + (e.padre ? 'Subcontratista de ' + esc(corta((E.empresas[e.padre] || {}).razon || '')) + ' · ' : '') + esc(motivo) + '</small></td>' +
        '<td class="n">' + per.length + '</td><td class="n">' + c.apto + '</td><td class="n">' + c.revision + '</td><td class="n">' + c.no_apto + '</td>' +
        '<td class="cifras">' + plural(per.length, 'persona') + ' · ' + c.apto + ' aptas · ' + c.revision + ' en revisión · ' + c.no_apto + ' no pueden ingresar</td>' +
        '<td class="pct"><span>' + Gr.medidor(s.avance, COLOR_EMP[s.codigo], '#edf1f6') + pc + '%</span></td><td class="sem"><span class="semaforo ' + SEM[s.codigo][0] + '"><i></i>' + SEM[s.codigo][1] + '</span></td></tr>';
    };
    return '<section class="card"><h2>' + I('edificio', 20) + ' Contratistas y subcontratistas</h2><div class="tabla-scroll"><table class="tabla t-contr"><thead><tr><th>Empresa</th><th class="n">Personas</th><th class="n">Aptas</th><th class="n">En revisión</th><th class="n">No pueden</th><th>Documentos</th><th>Semáforo</th></tr></thead><tbody>' + filas.map(fila).join('') + '</tbody></table></div>' +
      '<p class="hint" style="margin-top:8px">«Documentos»: los de la empresa que ya están aprobados y vigentes. Un subcontratista depende de su contratista.</p></section>';
  }
  function contratistas(E) {
    const k = D.kpis(E);
    let h = tablaContratistas(E);
    const vence = '<section class="card"><h2>' + I('calendario', 20) + ' Vencen pronto</h2>' + (k.porVencer.length ? '<div class="desliza"><div class="lista">' + k.porVencer.slice(0, 12).map(v => '<div class="fila"><span class="fila-ic aviso">' + I('reloj', 18) + '</span><div class="cuerpo"><b>' + esc(v.nombre) + '</b><small>' + esc(v.pid ? RD.nombreVis(v.quien) + ' · ' + corta(v.empresa) : corta(v.quien)) + '</small></div><span class="chip ' + (v.n <= E.matriz.politica.avisoDias ? 'aviso' : 'info') + '">' + V.fmt(v.vig) + '</span></div>').join('') + '</div></div>' : '<div class="vacio">Nada vence en los próximos 30 días.</div>') + '<p class="hint" style="margin-top:8px">Al vencer, el acceso se bloquea solo y su proveedor lo ve en su portal.</p></section>';
    h += '<div class="grid-21">' + P.barrasCumplimiento(E) + vence + '</div>';
    return h;
  }
  function personal(E) {
    const f = RD.estado.filtroPlanta || 'todos';
    const per = Object.values(E.personas).filter(p => !p.baja).sort((a, b) => D.nombre(a).localeCompare(D.nombre(b)));
    const cnt = c => per.filter(p => D.estadoPersona(E, p).codigo === c).length;
    return '<section class="card"><h2>' + I('usuarios', 20) + ' Personal de contratistas</h2><div class="filtros">' + [['todos', 'Todos (' + per.length + ')'], ['apto', 'Aptos (' + cnt('apto') + ')'], ['revision', 'En revisión (' + cnt('revision') + ')'], ['no_apto', 'No aptos (' + cnt('no_apto') + ')']].map(x => '<button data-fp="' + x[0] + '" class="' + (x[0] === f ? 'act' : '') + '">' + x[1] + '</button>').join('') + '</div>' +
      '<div class="buscar"><input class="txt" type="search" id="pl-q" placeholder="Buscar persona o empresa" data-keep="pl-q"></div><div class="lista">' + per.filter(p => f === 'todos' || D.estadoPersona(E, p).codigo === f).map(p => P.filaPersona(E, p, '#/planta/p/' + p.id).replace('class="fila clic"', 'class="fila clic" data-buscable')).join('') + '</div></section>';
  }
  function persona(E, p) {
    const st = D.estadoPersona(E, p), acc = E.accesos.filter(a => a.pid === p.id).slice().reverse().slice(0, 8);
    const tomas = (E.medico || []).filter(m => m.pid === p.id).slice().reverse(), inc = (E.incidencias || []).filter(i => i.pid === p.id).slice().reverse();
    return '<div class="wrap"><a href="#/planta/personal" class="volver">‹ Personal</a>' + P.perCab(E, p, st) + P.estatusPersona(st) +
      '<div class="card"><h2>' + I('capas', 20) + ' Fases</h2>' + P.fasesHtml(E, p) + '</div>' +
      '<div class="grid2" style="grid-template-columns:minmax(0,1.3fr) minmax(0,1fr)"><div class="card"><h2>' + I('documentos', 20) + ' Documentos</h2>' + st.reqs.map(r => P.filaReq(r, p.id, 'persona', false)).join('') + '</div>' +
      '<div><div class="card"><h2>' + I('barrera', 20) + ' Accesos</h2>' + P.listaAccesos(acc) + '</div>' +
      '<div class="card"><h2>' + I('pulso', 20) + ' Servicio médico</h2>' + (tomas.length ? '<div class="lista">' + tomas.slice(0, 5).map(m => filaToma(E, m, true)).join('') + '</div>' : '<div class="vacio">Sin tomas registradas.</div>') + '</div></div></div>' +
      (inc.length ? '<div class="card"><h2>' + I('alerta', 20) + ' Incidencias (' + inc.length + ')</h2>' + inc.map(x => P.incidenciaHtml(E, x, true, true)).join('') + '</div>' : '') +
      '<div class="card"><h2>' + I('prohibido', 20) + ' Suspender su acceso</h2><p class="sub" style="margin-bottom:8px">Aunque su documentación esté completa (p. ej. por una falta grave). Se aplica al momento en la caseta.</p>' + (E.vetos[p.id] ? '<p><b>Suspendido:</b> ' + esc(E.vetos[p.id].motivo) + '</p><button class="btn fant" data-veto-quitar="' + p.id + '">Quitar la suspensión</button>' : '<button class="btn rojo" data-veto="' + p.id + '">' + I('prohibido', 18) + 'Suspender acceso</button>') + '</div></div>';
  }

  RD.VISTAS.planta = {
    yo: () => ({ quien: D.USUARIOS.planta, rol: 'planta' }),
    render(E, partes) {
      if (partes[0] === 'p' && E.personas[partes[1]]) return persona(E, E.personas[partes[1]]);
      const tab = partes[0] || 'resumen', k = D.kpis(E);
      let h = '<div class="wrap">' + P.cabeza('fabrica', esc(E.planta.nombre), 'Tablero del cliente: accesos, contratistas, servicio médico e incidencias <span class="en-vivo">En vivo</span>', '<button class="btn fant" data-descargas>' + I('excel', 18) + 'Descargar (Excel)</button>', 'mod-tab');
      h += P.tabs('#/planta/', tab, [['resumen', I('grafica', 16) + 'Resumen'], ['accesos', I('barrera', 16) + 'Accesos'], ['medico', I('pulso', 16) + 'Servicio médico'], ['incidencias', I('alerta', 16) + 'Incidencias', k.incAbiertas || ''], ['contratistas', I('edificio', 16) + 'Contratistas'], ['personal', I('usuarios', 16) + 'Personal']]);
      h += ({ resumen, accesos, medico, incidencias, contratistas, personal }[tab] || resumen)(E);
      return h + '</div>';
    },
    montar(el) {
      $$('[data-fp]', el).forEach(b => b.onclick = () => { RD.estado.filtroPlanta = b.dataset.fp; RD.pintar(); });
      $$('[data-finc]', el).forEach(b => b.onclick = () => { RD.estado.filtroInc = b.dataset.finc; RD.pintar(); });
      const q = $('#pl-q', el); if (q) { q.oninput = () => P.filtrar(el, q.value, '[data-buscable]'); P.filtrar(el, q.value, '[data-buscable]'); }
      const d = $('[data-descargas]', el); if (d) d.onclick = descargas;
      const v = $('[data-veto]', el);
      if (v) v.onclick = () => {
        const m = A.modal({ titulo: 'Suspender el acceso', sub: nom(S.E.personas[v.dataset.veto]), ancho: 480 });
        m.poner('<div class="campo"><label for="vt-m">Motivo</label><textarea id="vt-m" placeholder="Ej. Falta grave a las reglas de seguridad"></textarea></div>');
        $('[data-s]', m.pie('<button class="btn rojo" data-s>Suspender</button>')).onclick = () => { const mo = $('#vt-m').value.trim(); if (!mo) return; S.emitir({ k: 'veto', pid: v.dataset.veto, motivo: mo }); m.cerrar(); };
      };
      const vq = $('[data-veto-quitar]', el); if (vq) vq.onclick = () => S.emitir({ k: 'veto', pid: vq.dataset.vetoQuitar, quitar: true });
    }
  };

  /* Lo que usan las pantallas del servicio médico y del supervisor (js/rd-operacion.js). */
  RD.T = { figuraTomas14, figuraIncidencias14, filaToma };

  /* Cerrar una incidencia con la acción que se tomó (la planta o el supervisor). */
  const ACCIONES = ['Plática de seguridad de 5 minutos con la cuadrilla', 'Se corrigió en el momento', 'Retroalimentación al supervisor del contratista', 'Se detuvo la actividad hasta corregir', 'Se repuso el equipo de protección', 'Amonestación por escrito al contratista'];
  A.cerrarIncidencia = function (id) {
    const x = (S.E.incidencias || []).find(i => i.u === id);
    if (!x) return;
    const p = S.E.personas[x.pid];
    const m = A.modal({ titulo: 'Cerrar la incidencia', sub: D.nombreInc(x.tipo) + (p ? ' · ' + nom(p) : ''), ancho: 520 });
    m.poner('<div class="campo"><label for="ci-a">¿Qué se hizo?</label><select id="ci-a">' + ACCIONES.map(a => '<option>' + esc(a) + '</option>').join('') + '<option value="">Otra (escríbela)</option></select></div><div class="campo"><label for="ci-t">Comentario</label><textarea id="ci-t" placeholder="Opcional"></textarea></div>');
    $('[data-c]', m.pie('<button class="btn verde" data-c>' + I('ok', 18) + 'Cerrar incidencia</button>')).onclick = () => {
      const a = $('#ci-a').value, t = $('#ci-t').value.trim(), accion = [a, t].filter(Boolean).join(' · ');
      if (!accion) { $('#ci-t').focus(); return; }
      S.emitir({ k: 'inc_cerrar', id, accion }); m.cerrar(); A.toast('Incidencia cerrada', 'ok', accion);
    };
  };
  document.addEventListener('click', ev => { const b = ev.target.closest && ev.target.closest('[data-cerrar-inc]'); if (b) A.cerrarIncidencia(b.dataset.cerrarInc); });

  /* ── Descargas (CSV que abre Excel) ── */
  function csv(nombre, filas) {
    const txt = '\ufeff' + filas.map(f => f.map(x => '"' + String(x == null ? '' : x).replace(/"/g, '""') + '"').join(',')).join('\r\n');
    A.descargar(nombre + '_' + V.hoy() + '.csv', URL.createObjectURL(new Blob([txt], { type: 'text/csv;charset=utf-8' })));
  }
  const fechaHora = t => V.iso(new Date(t)) + ' ' + hhmm(t);
  function descargas() {
    const m = A.modal({ titulo: 'Descargar para Excel', sub: 'Lo mismo que ve en el tablero, en un archivo', ancho: 520 });
    const op = [['estatus', 'documentos', 'Estatus de contratistas', 'Cada persona, si puede entrar y por qué'], ['accesos', 'barrera', 'Accesos de 14 días', 'Entradas, salidas y accesos negados'], ['medico', 'pulso', 'Servicio médico', 'Tomas de tensión arterial de 14 días'], ['incidencias', 'alerta', 'Incidencias', 'En el ingreso y en área operativa, de 14 días']];
    m.poner('<div class="lista">' + op.map(o => '<div class="fila clic" data-dl="' + o[0] + '"><span class="fila-ic">' + I(o[1], 19) + '</span><div class="cuerpo"><b>' + o[2] + '</b><small>' + o[3] + '</small></div><span class="btn fant peq">' + I('descargar', 16) + 'CSV</span></div>').join('') + '</div><p class="hint" style="margin-top:10px">En la operación real también sale en PDF y se puede mandar por correo.</p>');
    $$('[data-dl]', m.cuerpo).forEach(f => f.onclick = () => {
      const E = S.E, per = id => E.personas[id], emp = p => p ? E.empresas[p.empresaId].razon : '';
      const t = f.dataset.dl, ini = dias14()[0].ini;
      if (t === 'estatus') csv('estatus_contratistas', [['Empresa', 'Tipo', 'Persona', 'Puesto', 'CURP', 'Estatus', 'Puede ingresar', 'Motivos', 'Documentos aprobados', 'Documentos requeridos']].concat(Object.values(E.personas).filter(x => !x.baja).map(p => { const st = D.estadoPersona(E, p), e = E.empresas[p.empresaId]; return [e.razon, e.padre ? 'Subcontratista' : 'Contratista', D.nombre(p), p.puesto, p.curp, D.TXT_PERSONA[st.codigo], st.puede ? 'SÍ' : 'NO', st.motivos.join(' | '), st.aprobados.length, st.reqs.length]; })));
      if (t === 'accesos') csv('accesos', [['Fecha y hora', 'Movimiento', 'Persona', 'Empresa', 'Motivo']].concat(E.accesos.filter(a => a.t >= ini).map(a => [fechaHora(a.t), { E: 'Entrada', S: 'Salida', N: 'Acceso negado' }[a.tipo], per(a.pid) ? D.nombre(per(a.pid)) : a.pid, emp(per(a.pid)), (a.motivos || []).join(' | ')])));
      if (t === 'medico') csv('servicio_medico', [['Fecha y hora', 'Persona', 'Empresa', 'Sistólica', 'Diastólica', 'Frecuencia cardiaca', 'Clasificación', 'Resultado', 'Observaciones', 'Tomó']].concat((E.medico || []).filter(x => x.t >= ini).map(x => [fechaHora(x.t), per(x.pid) ? D.nombre(per(x.pid)) : '', emp(per(x.pid)), x.sis, x.dia, x.fc || '', D.nombreTA(x.cat), x.apto ? 'APTO' : 'NO APTO', x.obs, x.por])));
      if (t === 'incidencias') csv('incidencias', [['Fecha y hora', 'Ámbito', 'Tipo', 'Persona', 'Empresa', 'Lugar', 'Detalle', 'Reportó', 'Estado', 'Acción']].concat((E.incidencias || []).filter(x => x.t >= ini).map(x => [fechaHora(x.t), x.ambito === 'operativa' ? 'Área operativa' : 'Ingreso', D.nombreInc(x.tipo), per(x.pid) ? D.nombre(per(x.pid)) : '', emp(per(x.pid)), x.lugar, x.detalle, x.por, x.estado === 'cerrada' ? 'Cerrada' : 'Abierta', x.cierre ? x.cierre.accion : ''])));
      m.cerrar();
    });
  }
})(window);
