// «Quitar» una incidencia anotada por error o como PRUEBA (accesos.html; pedido del usuario: «los alcoholímetros se los pusimos como
// prueba… ¿cómo quito esos reportes? No hay una opción. Quiero que sea desde administrador»; y después: «El guardia deberá poder
// eliminar incidencias»). En CDU (la ficha: la incidencia pinta cada lectura de esa persona un año) «Buscar persona» trae «Quitar» y,
// con la regla incidenciasEliminables, el guardia quita CUALQUIER incidencia (de otra cuenta, de hace meses) desde «Buscar persona» y
// desde la lista de incidencias del turno; queda anotado quién la quitó (Administración lo ve: «Incidencias quitadas»). ATC no cambia.
// Contra las dos plantas (tests/referencia/plantas.sh). Personas inventadas.
const { chromium } = require('playwright');
const crypto = require('crypto');
const { execSync } = require('child_process');
const CDU = 'http://localhost:8796/controlaccesos-cdu/', ATC = 'http://localhost:8796/controlaccesos/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = (q, base) => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const post = async (raiz, accion, tok, payload = {}) => (await fetch(raiz + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);
const ses = u => ({ token: 'tok-' + u, rol: u === 'admin' ? 'ADMIN' : 'ACCESOS', usuario: u, nombre: u.toUpperCase(), llave_envio: llave(u) });
const espera = ms => new Promise(r => setTimeout(r, ms));
const hasta = async (f, ms = 8000) => { for (let t = 0; t < ms; t += 250) { if (await f()) return true; await espera(250); } return false; };
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
// hace un minuto (en el turno en curso: la lista de incidencias del turno la enseña)
const haceUnMin = new Date(Date.now() - 60000).toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' }).replace('T', ' ').slice(0, 19);
// Quién las registra: un guardia del turno que está en curso por la hora (lo que registra un guardia va a SU turno —cuidado 4— y la
// lista de las tabletas es la de los turnos en curso): de día punto1 y de noche noche1 (así la prueba no falla de noche)
const horaMx = new Date().toLocaleTimeString('sv-SE', { timeZone: 'America/Mexico_City', hour12: false }).slice(0, 5);
const REG = horaMx >= '05:30' && horaMx < '17:30' ? 'punto1' : 'noche1';

async function equipo(b, raiz, s, dialogos) {
  const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  const clave = raiz === CDU ? 'ca_cdu_sesion' : 'ca_sesion';
  await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, [clave, s]);
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => { if (dialogos) dialogos.push(d.message()); d.accept(); });
  await p.goto(raiz + 'accesos.html');
  await p.waitForFunction(() => window.CA_ARRANQUE_OK === true || document.readyState === 'complete');
  await p.waitForTimeout(1500);
  return p;
}
async function buscar(p, id) {
  await p.evaluate(() => { const v = document.getElementById('v-persona'); if (v && !v.hidden) document.getElementById('per-cerrar').click(); });
  await p.fill('#buscar-q', id); await p.click('#buscar-form button[type=submit]');
  await hasta(() => p.evaluate(() => !document.getElementById('per-inc').hidden || /Sin entradas|Últimos/.test(document.getElementById('per-resumen').textContent)));
  await p.waitForTimeout(400);
}
const texto = (p, s) => p.evaluate(s => { const e = document.querySelector(s); return e ? e.textContent.replace(/\s+/g, ' ').trim() : ''; }, s);
const incsDe = (p, k) => p.evaluate(k => (JSON.parse(localStorage.getItem(k) || '{}').inc || []).map(x => x.uid), k);

(async () => {
  const b = await chromium.launch();
  try {
    for (const raiz of [CDU, ATC]) {
      const c = raiz === CDU ? 'c' : 'a';
      await post(raiz, 'PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'CONSTRUCTORA DEL NORTE' });
      // Las tres las registró OTRO guardia (REG): una del turno en curso, otra de hoy temprano y otra de hace 200 días
      await post(raiz, 'ACCESO_INCIDENCIA', 'tok-' + REG, { uid: `qip-${c}-0000001`, incidencia: 'ALCOHOLIMETRO', detalle: 'Prueba del alcoholímetro',
                                                           capturado: haceUnMin, lugar: 'ACCESO', codigo: '00287', origen: 'tarjeta' });
      await post(raiz, 'ACCESO_INCIDENCIA', 'tok-' + REG, { uid: `qip-${c}-0000002`, incidencia: 'CONDUCTA', detalle: 'Prueba de conducta',
                                                           capturado: haceUnMin, lugar: 'ACCESO', codigo: '00287', origen: 'tarjeta' });
      await post(raiz, 'ACCESO_INCIDENCIA', 'tok-' + REG, { uid: `qip-${c}-0000003`, incidencia: 'ALCOHOLIMETRO', detalle: 'Prueba vieja',
                                                           capturado: `${hoy} 06:00:00`, lugar: 'ACCESO', codigo: '00287', origen: 'tarjeta' });
      if (raiz === CDU) sql(`UPDATE accesos_incidencias SET capturado = DATE_SUB(capturado, INTERVAL 200 DAY), fecha = DATE_SUB(fecha, INTERVAL 200 DAY),
                              recibido = DATE_SUB(recibido, INTERVAL 200 DAY), turno_fecha = DATE_SUB(turno_fecha, INTERVAL 200 DAY) WHERE uid = 'qip-c-0000003'`, 'ca_prueba_cdu');
    }

    // ── CDU: OTRO guardia (no las registró) las quita: «Buscar persona» y la lista de incidencias del turno ──
    const dg = [];
    const g = await equipo(b, CDU, ses('punto2'), dg);
    await hasta(async () => (await incsDe(g, 'ca_cdu_accesos_fichas')).length >= 3, 10000);
    ok((await incsDe(g, 'ca_cdu_accesos_fichas')).length === 3, 'CDU: la tableta del guardia tiene las 3 incidencias (le pintan la entrada a esa persona)');
    await buscar(g, '287');
    ok(/ALCOHOLÍMETRO POSITIVO/.test(await texto(g, '#per-inc')), 'CDU: «Buscar persona» enseña las incidencias');
    const nQuitar = await g.$$eval('#per-inc [data-quitar-inc]', l => l.length);
    ok(nQuitar === 3, 'CDU: el guardia ve «Quitar» en las 3, aunque las registró otro guardia (y una es de hace 200 días) → ' + nQuitar);
    ok(!(await g.$('#per-inc .per-inc-qt')), 'CDU: el guardia no ve la lista de las quitadas (es de Administración y la planta)');
    await g.screenshot({ path: __dirname + '/quitar_incidencia_guardia.png' });
    await g.click('#per-inc [data-quitar-inc][data-uid="qip-c-0000003"]');
    ok(await hasta(() => g.evaluate(() => document.querySelectorAll('#per-inc [data-quitar-inc]').length === 2)), 'CDU: el guardia quita la de hace 200 días');
    ok(/Quitar esta incidencia de RAMIRO ESTEBAN VILLARREAL DUARTE/.test(dg[0] || '') && /ALCOHOLÍMETRO POSITIVO/.test(dg[0] || '') &&
       /morado/.test(dg[0] || '') && /Queda anotado que tú la quitaste/.test(dg[0] || ''),
       'CDU: antes pregunta (qué incidencia, que deja de pintar su entrada en morado y que queda anotado quién la quitó)');
    ok(!(await incsDe(g, 'ca_cdu_accesos_fichas')).includes('qip-c-0000003'), 'CDU: su tableta deja de avisarla al momento');
    // La lista de incidencias del turno (el bote de basura): el título ya no dice «Tus»
    await g.evaluate(() => document.getElementById('per-cerrar').click());
    ok(await hasta(() => g.evaluate(() => !document.getElementById('tarjeta-inc').hidden && document.querySelectorAll('#lista-inc [data-borrar-inc]').length === 2), 10000),
       'CDU: en la lista de incidencias del turno el guardia tiene el bote de basura en las 2 de otro guardia');
    const tit = await texto(g, '#tit-inc');
    ok(/^Incidencias del turno|^Incidencias de los dos turnos/.test(tit), 'CDU: el título dice «Incidencias…» (son las de todos, no sólo las suyas) → ' + tit);
    await g.click('#lista-inc [data-borrar-inc][data-uid="qip-c-0000002"]');
    ok(await hasta(() => g.evaluate(() => !document.querySelector('#lista-inc [data-uid="qip-c-0000002"]'))), 'CDU: la quita desde la lista del turno');
    ok(/Quitar esta incidencia/.test(dg[1] || '') && /MALA CONDUCTA · RAMIRO ESTEBAN VILLARREAL DUARTE/.test(dg[1] || '') && /Queda anotado/.test(dg[1] || ''),
       'CDU: también pregunta antes, con qué incidencia y de quién → ' + (dg[1] || '').split('\n')[2]);
    ok(!(await incsDe(g, 'ca_cdu_accesos_fichas')).includes('qip-c-0000002'), 'CDU: …y su tableta deja de avisarla al momento');
    ok(sql(`SELECT GROUP_CONCAT(uid ORDER BY uid) FROM accesos_incidencias_quitadas WHERE quitado_por = 'punto2'`, 'ca_prueba_cdu') === 'qip-c-0000002,qip-c-0000003',
       'CDU: las dos quedan anotadas con quién las quitó');

    // ── CDU: Administración ve lo que se quitó y quién ──
    const a = await equipo(b, CDU, ses('admin'));
    await buscar(a, '287');
    const qt = await texto(a, '#per-inc .per-inc-qt summary');
    ok(qt === 'Incidencias quitadas (2)', 'CDU: Administración ve «Incidencias quitadas (2)» → ' + qt);
    await a.click('#per-inc .per-inc-qt summary');
    const lqt = await texto(a, '#per-inc .per-inc-qt');
    ok(/La quitó CASETA PUNTO 2 \(guardia\)/.test(lqt) && /Reportó: CASETA PUNTO 1/.test(lqt) && /MALA CONDUCTA/.test(lqt) && /Prueba vieja/.test(lqt),
       'CDU: cada una con qué fue, quién la reportó y «La quitó CASETA PUNTO 2 (guardia)»');
    ok((await a.$$eval('#per-inc > ul [data-quitar-inc]', l => l.length)) === 1, 'CDU: y la que queda, con su «Quitar»');
    await a.evaluate(() => document.querySelector('#per-inc .per-inc-qt').scrollIntoView());
    await a.screenshot({ path: __dirname + '/quitar_incidencia_admin.png' });

    // ── ATC: sin cambios (otro guardia no las quita; sin «Quitar» en «Buscar persona»; «Tus incidencias») ──
    const t = await equipo(b, ATC, ses('punto2'));
    await buscar(t, '287');
    ok(/ALCOHOLÍMETRO POSITIVO/.test(await texto(t, '#per-inc')) && !(await t.$('#per-inc [data-quitar-inc]')) && !(await t.$('#per-inc .per-inc-qt')),
       'ATC: «Buscar persona» como siempre (sin «Quitar» ni la lista de las quitadas)');
    await t.evaluate(() => document.getElementById('per-cerrar').click());
    ok(await hasta(() => t.evaluate(() => !document.getElementById('tarjeta-inc').hidden), 10000) && !(await t.$('#lista-inc [data-borrar-inc]')),
       'ATC: en la lista del turno, otro guardia no tiene el bote de basura en las que no son suyas (como siempre)');
    ok(/^Tus incidencias/.test(await texto(t, '#tit-inc')), 'ATC: el título de siempre («Tus incidencias…»)');
    const t1 = await equipo(b, ATC, ses(REG));
    ok(await hasta(() => t1.evaluate(() => document.querySelectorAll('#lista-inc [data-borrar-inc]').length >= 2), 10000),
       'ATC: quien las registró sí las quita (en sus primeras 18 horas), como siempre');
  } catch (e) { fallas++; console.log('FALLA ' + (e.stack || e)); }
  await b.close();
  console.log(fallas ? `\n${fallas} FALLAS` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
