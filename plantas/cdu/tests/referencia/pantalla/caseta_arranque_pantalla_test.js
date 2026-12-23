// La caseta no se queda a medias si algo falla al ABRIRLA en un equipo. Pasó en un iPhone en CDU: la página no llegó a poner su
// punto de control y ENTRADA decía «Revisando tu punto de control… inténtalo en un momento» (no dejaba registrar). Ahora:
//  · la caseta pone el acceso desde el primer momento y, si faltara al tocar un botón, lo pone y sigue;
//  · cada paso del arranque va con paso(): si uno falla, los demás siguen (enviar lo pendiente, la lista, el turno de la cuenta…);
//  · si algo falla al abrir, la pantalla lo dice con su detalle (#falla-arranque) y queda en el «Diagnóstico de la app»;
//  · lo guardado en el equipo con otro formato se descarta (el servidor lo manda completo) en lugar de detener la página.
// Contra las dos plantas (tests/referencia/plantas.sh). La cámara se simula. Personas e IDs inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const crypto = require('crypto');
const CDU = 'http://localhost:8796/controlaccesos-cdu/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_cdu -e "${q}"`).toString().trim();
const diagnosticos = () => { try { return +execSync(`mariadb -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_cdu -e "SELECT COUNT(*) FROM app_diagnosticos WHERE pantalla='accesos.html'"`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || 0; } catch (e) { return 0; } };   // (la tabla nace con el primero)
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);   // ver sembrar-cuentas.sql
const ses = { token: 'tok-punto1', rol: 'ACCESOS', usuario: 'punto1', nombre: 'CASETA PUNTO 1', turno: 'D', llave_envio: llave('punto1') };

/* La cámara del equipo, simulada (un lienzo gris): basta para que el lector de QR de la página se abra */
function camara() {
  const lienzo = document.createElement('canvas'); lienzo.width = 640; lienzo.height = 480;
  const g = lienzo.getContext('2d');
  (function pinta() { g.fillStyle = '#7d7d7d'; g.fillRect(0, 0, 640, 480); setTimeout(pinta, 100); })();
  if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => lienzo.captureStream(10);
}
/** Un teléfono con la sesión del guardia; `antes` corre antes que la página (para preparar lo que el equipo tiene guardado) */
async function caseta(b, antes, arg) {
  const ctx = await b.newContext({ viewport: { width: 400, height: 860 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  await ctx.addInitScript(s => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_cdu_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, ses);
  await ctx.addInitScript(camara);
  if (antes) await ctx.addInitScript(antes, arg);
  const p = await ctx.newPage();
  p.errores = [];
  p.on('pageerror', e => p.errores.push(e.message));
  p.on('dialog', d => d.accept());
  await p.goto(CDU + 'accesos.html');
  await p.waitForFunction(() => window.CA_ARRANQUE_OK || document.getElementById('falla-arranque'), null, { timeout: 15000 }).catch(() => {});
  await p.waitForTimeout(800);
  return p;
}
const estado = p => p.evaluate(() => ({ ok: !!window.CA_ARRANQUE_OK, lugar: (document.getElementById('lugar') || {}).value || '',
  falla: (document.getElementById('falla-arranque') || {}).textContent || '' }));
/** Toca ENTRADA: debe abrir el lector de QR (no el aviso «Revisando tu punto de control») */
async function tocarEntrada(p) {
  await p.click('.cap.ent');
  await p.waitForTimeout(700);
  return p.evaluate(() => ({ lector: !!(document.getElementById('lqr') && !document.getElementById('lqr').hidden),
    aviso: (document.getElementById('toast') || {}).textContent || '' }));
}

(async () => {
  const b = await chromium.launch();
  try {
    // ── 1) Normal: abre completa, sin aviso, con su punto de control, y ENTRADA abre el lector ──
    let p = await caseta(b);
    let e = await estado(p);
    ok(e.ok && !e.falla && e.lugar === 'ACCESO' && !p.errores.length, 'normal: la caseta abre completa (CA_ARRANQUE_OK), sin aviso y con el punto de control «ACCESO»');
    let t = await tocarEntrada(p);
    ok(t.lector && !/Revisando tu punto de control/.test(t.aviso), 'ENTRADA abre el lector de QR');
    await p.context().close();

    // ── 2) Un paso del arranque falla en este equipo: se dice en la pantalla, queda en el diagnóstico y lo demás sigue ──
    const antes = diagnosticos();
    p = await caseta(b, () => { window.CA_PRUEBA_FALLA_ARRANQUE = 'avisos del minuto'; });
    e = await estado(p);
    ok(/no terminó de abrir bien/.test(e.falla) && /avisos del minuto: falla de prueba/.test(e.falla),
       'si un paso falla, la pantalla lo dice con su detalle: «' + e.falla.slice(0, 150) + '…»');
    ok(e.ok && e.lugar === 'ACCESO', '…y la caseta sigue abriendo lo demás (llega al final y tiene su punto de control)');
    t = await tocarEntrada(p);
    ok(t.lector && !/Revisando tu punto de control/.test(t.aviso), '…y ENTRADA funciona (abre el lector), sin «Revisando tu punto de control»');
    await p.waitForTimeout(1500);
    const diag = sql("SELECT CONCAT_WS('|', tipo, cuenta, rol, pantalla, LEFT(texto, 120)) FROM app_diagnosticos WHERE pantalla='accesos.html' ORDER BY id DESC LIMIT 1");
    ok(diagnosticos() === antes + 1 &&
       /^otro\|punto1\|ACCESOS\|accesos\.html\|La caseta no terminó de abrir bien\.\navisos del minuto: falla de prueba/.test(diag.replace(/\\n/g, '\n')),
       '…y queda en el «Diagnóstico de la app» de Administración, con la cuenta y el detalle: ' + diag.slice(0, 110).replace(/\n|\\n/g, ' / '));
    await p.context().close();

    // ── 3) Falla justo el paso del punto de control: el acceso ya estaba puesto desde el principio ──
    p = await caseta(b, () => { window.CA_PRUEBA_FALLA_ARRANQUE = 'punto de control'; });
    e = await estado(p);
    ok(/punto de control: falla de prueba/.test(e.falla) && e.lugar === 'ACCESO', 'aunque falle el paso del punto de control, la caseta ya tenía el acceso puesto');
    t = await tocarEntrada(p);
    ok(t.lector && !/Revisando tu punto de control/.test(t.aviso), '…y ENTRADA abre el lector');
    await p.context().close();

    // ── 4) Lo guardado en el equipo con otro formato (una versión anterior, un dato a medias) ya no detiene la página ──
    p = await caseta(b, () => {
      if (sessionStorage.getItem('datos')) return; sessionStorage.setItem('datos', '1');
      localStorage.setItem('ca_cdu_accesos_obs', JSON.stringify({ v: '3.9.27.5', lista: { a: 1 }, mias: 'x', n: 2 }));
      localStorage.setItem('ca_cdu_accesos_fichas', JSON.stringify({ fotos_v: '1.1.1', fotos: [1, 2], vetos_v: '1.1.1', vetos: { a: 1 }, incp_v: '1.1.1', inc: 'x' }));
      localStorage.setItem('ca_cdu_accesos_movs', JSON.stringify({ ultimo: 5, sinc: 1, m: 'x' }));
    });
    e = await estado(p);
    ok(e.ok && !e.falla && e.lugar === 'ACCESO' && !p.errores.length, 'con observaciones, fichas y movimientos guardados con otro formato, la caseta abre completa y sin aviso');
    await p.context().close();

    // ── 5) Un programa de la página que no llega (la señal se cortó al bajarlo): se dice cuál ──
    {
      const ctx = await b.newContext({ viewport: { width: 400, height: 860 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
      await ctx.addInitScript(s => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_cdu_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, ses);
      await ctx.route(/\/js\/ine\.js/, r => r.abort('internetdisconnected'));
      const q = await ctx.newPage();
      await q.goto(CDU + 'accesos.html');
      await q.waitForSelector('#falla-arranque', { timeout: 10000 }).catch(() => {});
      e = await estado(q);
      ok(/No se pudo bajar js\/ine\.js/.test(e.falla), 'si un programa de la página no llega, el aviso dice cuál: «' + e.falla.slice(-70) + '»');
      await ctx.close();
    }

    // ── 6) Un error suelto al abrir (fuera de los pasos): también se dice en la pantalla ──
    p = await caseta(b, () => {
      Object.defineProperty(window, 'CA_LECTOR_QR', { configurable: true, get() { throw new Error('lector roto de prueba'); }, set() {} });
    });
    e = await estado(p);
    ok(/no terminó de abrir bien/.test(e.falla) && /lector roto de prueba/.test(e.falla), 'un error suelto al abrir también se dice: «' + e.falla.slice(-90) + '»');
    await p.context().close();
  } catch (err) {
    fallas++; console.log('FALLA ' + (err && err.stack || err));
  } finally {
    await b.close();
  }
  console.log(fallas ? '\n' + fallas + ' FALLA(S)' : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
