// «Quitar» una incidencia anotada por error o como PRUEBA desde «Buscar persona» (accesos.html; pedido del usuario: «los
// alcoholímetros se los pusimos como prueba… ¿cómo quito esos reportes? No hay una opción. Quiero que sea desde administrador»).
// Sólo CDU (la ficha: la incidencia pinta en amarillo cada lectura de esa persona); ATC no cambia. Administración la quita y la
// caseta deja de avisarla; un guardia no ve «Quitar» en las de otros. Contra las dos plantas (tests/referencia/plantas.sh).
// Personas inventadas.
const { chromium } = require('playwright');
const crypto = require('crypto');
const CDU = 'http://localhost:8796/controlaccesos-cdu/', ATC = 'http://localhost:8796/controlaccesos/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const post = async (raiz, accion, tok, payload = {}) => (await fetch(raiz + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);
const ses = u => ({ token: 'tok-' + u, rol: u === 'admin' ? 'ADMIN' : 'ACCESOS', usuario: u, nombre: u.toUpperCase(), llave_envio: llave(u) });
const espera = ms => new Promise(r => setTimeout(r, ms));
const hasta = async (f, ms = 8000) => { for (let t = 0; t < ms; t += 250) { if (await f()) return true; await espera(250); } return false; };
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });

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
const texto = (p, s) => p.evaluate(s => document.querySelector(s).textContent.replace(/\s+/g, ' ').trim(), s);

(async () => {
  const b = await chromium.launch();
  try {
    for (const raiz of [CDU, ATC]) {
      await post(raiz, 'PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'CONSTRUCTORA DEL NORTE' });
      await post(raiz, 'ACCESO_INCIDENCIA', 'tok-punto1', { uid: 'qip-' + (raiz === CDU ? 'c' : 'a') + '-0000001', incidencia: 'ALCOHOLIMETRO', detalle: 'Prueba del alcoholímetro',
                                                           capturado: `${hoy} 07:00:00`, lugar: 'ACCESO', codigo: '00287', origen: 'tarjeta' });
    }
    // ── CDU: el guardia que no la registró no ve «Quitar»; la caseta la avisa en amarillo ──
    const g = await equipo(b, CDU, ses('punto2'));
    await hasta(() => g.evaluate(() => (JSON.parse(localStorage.getItem('ca_cdu_accesos_fichas') || '{}').inc || []).length > 0), 10000);
    await buscar(g, '287');
    ok(/ALCOHOLÍMETRO POSITIVO/.test(await texto(g, '#per-inc')), 'CDU: «Buscar persona» enseña la incidencia de prueba');
    ok(!(await g.$('#per-inc [data-quitar-inc]')), 'CDU: un guardia que no la registró no ve «Quitar»');

    // ── CDU: Administración la quita ──
    const dialogos = [];
    const a = await equipo(b, CDU, ses('admin'), dialogos);
    await hasta(() => a.evaluate(() => (JSON.parse(localStorage.getItem('ca_cdu_accesos_fichas') || '{}').inc || []).length > 0), 10000);
    await buscar(a, '287');
    const h3 = await texto(a, '#per-inc h3');
    ok(h3 === 'Incidencias del último año (1)', 'CDU: el título dice que son las del último año → ' + h3);
    ok(!!(await a.$('#per-inc [data-quitar-inc]')), 'CDU: Administración ve «Quitar» en la incidencia');
    await a.screenshot({ path: __dirname + '/quitar_incidencia.png' });
    await a.click('#per-inc [data-quitar-inc]');
    ok(await hasta(() => a.evaluate(() => document.getElementById('per-inc').hidden)), 'CDU: al quitarla, «Buscar persona» ya no la enseña');
    ok(/Quitar esta incidencia de RAMIRO ESTEBAN VILLARREAL DUARTE/.test(dialogos[0] || '') && /ALCOHOLÍMETRO POSITIVO/.test(dialogos[0] || '') && /por error o fue una prueba/.test(dialogos[0] || ''),
       'CDU: antes pregunta, con qué incidencia es y para qué sirve');
    ok(await a.evaluate(() => !(JSON.parse(localStorage.getItem('ca_cdu_accesos_fichas') || '{}').inc || []).length), 'CDU: este equipo deja de avisarla al momento');
    ok(await hasta(() => g.evaluate(() => { window.dispatchEvent(new Event('online')); return !(JSON.parse(localStorage.getItem('ca_cdu_accesos_fichas') || '{}').inc || []).length; }), 10000),
       'CDU: la tableta del guardia también deja de avisarla (con su consulta de cada minuto)');

    // ── ATC: sin cambios (no hay «Quitar» en «Buscar persona»; la lista del turno sigue con su bote de basura) ──
    const t = await equipo(b, ATC, ses('admin'));
    await buscar(t, '287');
    ok(/ALCOHOLÍMETRO POSITIVO/.test(await texto(t, '#per-inc')) && !(await t.$('#per-inc [data-quitar-inc]')) && (await texto(t, '#per-inc h3')) === 'Incidencias (1)',
       'ATC: «Buscar persona» como siempre (sin «Quitar», título de siempre)');
  } catch (e) { fallas++; console.log('FALLA ' + (e.stack || e)); }
  await b.close();
  console.log(fallas ? `\n${fallas} FALLAS` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
