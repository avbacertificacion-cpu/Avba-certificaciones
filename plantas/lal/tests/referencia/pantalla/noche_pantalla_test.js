// EL ASPECTO DE LA LAGUNA (cuidado 62). Pedido del usuario (28/12/2026): «Copia el diseño, un diseño así muy atractivo» (el del menú de las plantas), para el
// inicio de sesión, el tablero y donde revisan el cliente y el administrador de cada empresa. Lo que se puede romper con un cambio de estilos y no se nota:
//  1) Las cinco páginas cargan su hoja y sus dibujos, sin pedir nada a otro sitio, sin errores y sin salirse de lado en un teléfono angosto.
//  2) Lo escondido sigue escondido y lo que se ve se puede leer (ningún texto claro sobre algo claro).  3) Al imprimir sale en blanco, como antes.
//  4) Las gráficas del PDF van en claro y las de la pantalla regresan a la noche.  5) El QR, sobre blanco.  6) Con «reducir movimiento», quieto.
//  7) La caseta no cambió. Con las reglas de verdad de la planta (plantas.sh). Empresas y personas inventadas.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const LAL = 'http://localhost:8796/controlaccesos-lal/', CAP = process.env.CA_CAPTURAS || '';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync('mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_lal', { input: q }).toString().trim();
const api = async (action, tok, payload = {}) => (await fetch(LAL + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action, payload }) })).json();
const espera = ms => new Promise(r => setTimeout(r, ms));
const S = (rol, usuario, mas = {}) => Object.assign({ token: 'tok-' + usuario, rol, usuario, nombre: 'CUENTA DE PRUEBA', documental: true, base_empresas: true, expira: '2099-01-01 00:00:00' }, mas);
const ADMIN = S('ADMIN', 'admin'), PLANTA = S('PLANTA', 'planta'), CLIENTE = S('CLIENTE', 'cliente'), EMPRESA = S('PROVEEDOR', 'montajes');

/** Lo que está mal en la página que se está viendo: lo escondido que se ve y los textos que no se distinguen de su fondo */
function revisar() {
  const visible = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  const nombre = e => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/).join('.') : '');
  const color = t => { const m = String(t).match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[\s,/]+/).map(Number); return [p[0], p[1], p[2], p[3] === undefined ? 1 : p[3]]; };
  const luz = c => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }; return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); };
  const razon = (a, b) => { const x = luz(a), y = luz(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
  const encima = (a, b) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  const fondo = e => {                                     // los colores de atrás, del más cercano al más lejano, hasta uno que tape
    const capas = [];
    for (let x = e; x; x = x.parentElement) {
      const s = getComputedStyle(x), g = s.backgroundImage.includes('gradient') ? (s.backgroundImage.match(/rgba?\([^)]+\)/g) || []).map(color) : [];
      if (g.length) { const medio = g[Math.floor(g.length / 2)]; capas.push(medio); if (medio[3] > .9) break; }
      const c = color(s.backgroundColor); if (c && c[3] > 0) { capas.push(c); if (c[3] > .9) break; }
    }
    return capas.reverse().reduce((abajo, c) => encima(c, abajo), [8, 10, 30, 1]);
  };
  const escondidos = [...document.querySelectorAll('[hidden]')].filter(visible).map(nombre), ilegibles = [];
  document.querySelectorAll('main *, header *').forEach(e => {
    if (!visible(e) || e.closest('svg,canvas,select') || ![...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) return;
    const s = getComputedStyle(e), c = color(s.color); if (!c || c[3] === 0 || s.webkitTextFillColor === 'rgba(0, 0, 0, 0)') return;      // (el título va con su degradado)
    const f = fondo(e), r = razon(encima(c, f), f); if (r < 3.5) ilegibles.push(nombre(e) + ' «' + e.textContent.trim().slice(0, 30) + '» ' + r.toFixed(1));
  });
  return { escondidos, ilegibles: [...new Set(ilegibles)].slice(0, 8), lado: document.documentElement.scrollWidth - document.documentElement.clientWidth,
           sinDibujo: [...document.images].filter(i => i.getAttribute('src') && visible(i) && i.complete && !i.naturalWidth).map(i => i.src) };
}

(async () => {
  // Una empresa con dos personas y un documento aprobado; tres días de entradas y salidas
  await api('DOC_TIPO_GUARDAR', 'tok-admin', { ambito: 'E', nombre: 'Opinión de cumplimiento del SAT', vigencia: 'N', paginas: 1 });
  await api('DOC_TIPO_GUARDAR', 'tok-admin', { ambito: 'P', nombre: 'Identificación oficial', vigencia: 'N', paginas: 1 });
  let r = await api('DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'Montajes Industriales de la Comarca Lagunera Demo S.A. de C.V.', correos: 'contacto@montajes-demo.com' });
  const E = r.id || (r.empresa || {}).id;
  await api('DOC_CUENTA_CREAR', 'tok-admin', { empresa_id: E, usuario: 'montajes', nombre: 'Montajes', password: 'prueba-local' });
  sql("INSERT IGNORE INTO sesiones_usuario (token,usuario_id,origen,creado,expira) SELECT 'tok-montajes', id, 'prueba', NOW(), NOW() + INTERVAL 30 DAY FROM usuarios WHERE usuario='montajes'");
  for (const n of ['RAMIRO ESTEBAN VILLARREAL DUARTE', 'LUCIA FERNANDA OCHOA MIRELES']) await api('DOC_PERSONA_GUARDAR', 'tok-admin', { empresa_id: E, nombre: n, puesto: 'SOLDADOR' });
  ok(E && sql('SELECT COUNT(*) FROM doc_personas') === '2', 'una empresa inventada con dos personas');
  const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
  for (let d = 3; d > 0; d--) for (const [i, c] of [[0, '00001'], [1, '00002']]) {
    const f = new Date(Date.parse(hoy + 'T12:00:00Z') - d * 864e5).toISOString().slice(0, 10);
    for (const [t, h] of [['entrada', '07:1' + i], ['salida', '18:4' + i]]) sql(`INSERT INTO accesos_registros (uid,tipo,fecha,capturado,recibido,usuario,turno_fecha,turno,codigo,origen) VALUES ('n${d}${i}${t}','${t}','${f}','${f} ${h}:00','${f} ${h}:00','punto1','${f}','D','${c}','tarjeta')`);
  }
  const b = await chromium.launch();
  const abrir = async (s, url, o = {}) => {
    const ctx = await b.newContext(Object.assign({ viewport: { width: 360, height: 740 }, timezoneId: 'America/Mexico_City' }, o));
    if (s) await ctx.addInitScript(s => localStorage.setItem('ca_lal_sesion', JSON.stringify(s)), s); else await ctx.addInitScript(() => localStorage.setItem('ca_lal_ya_entro', '1'));
    const p = await ctx.newPage(); p.malas = []; p.setDefaultTimeout(9000);
    p.on('pageerror', e => p.malas.push(e.message)); p.on('request', q => { if (!/^(http:\/\/localhost:8796\/|data:|blob:)/.test(q.url())) p.malas.push('pide a otro sitio: ' + q.url()); });
    p.on('response', x => { if (x.status() >= 400 && !/api\//.test(x.url())) p.malas.push(x.status() + ' ' + x.url()); });
    await p.goto(LAL + url); await p.waitForLoadState('networkidle'); await espera(900); return p;
  };
  try {
    // ══ 1 y 2) Las cinco páginas, con cada quien, en un teléfono angosto ══
    const PAG = [['login.html', null, 'el inicio de sesión'], ['login.html?volver=proveedor.html', null, 'el de una empresa'], ['index.html', null, 'la entrada, sin sesión'], ['index.html', ADMIN, 'el menú de Administración'], ['index.html', PLANTA, 'el del administrador de la planta'],
      ['index.html', CLIENTE, 'el del cliente'], ['tablero.html', CLIENTE, 'el tablero del cliente'], ['proveedor.html', EMPRESA, 'el portal de la empresa'], ['documental.html', ADMIN, 'el control documental']];
    for (const [url, s, que] of PAG) {
      const p = await abrir(s, url), x = await p.evaluate(revisar);
      const hoja = await p.evaluate(() => document.body.classList.contains('noche') && [...document.styleSheets].some(h => /noche\.css/.test(h.href || '') && h.media.mediaText === 'screen') && !!document.querySelector('.paisaje img').naturalWidth);
      ok(hoja && !p.malas.length && x.lado <= 0 && !x.sinDibujo.length, que + ': con su paisaje, sin errores y sin salirse de lado' + (p.malas.length || x.lado > 0 || x.sinDibujo.length ? ' → ' + JSON.stringify([p.malas, x.lado, x.sinDibujo]) : ''));
      ok(!x.escondidos.length && !x.ilegibles.length, que + ': lo escondido sigue escondido y todo se lee' + (x.escondidos.length + x.ilegibles.length ? ' → ' + JSON.stringify([x.escondidos, x.ilegibles]) : ''));
      if (CAP) await p.screenshot({ path: `${CAP}/noche_${url.replace(/\W+/g, '_')}_${s ? s.usuario : 'nadie'}.png`, fullPage: true });
      await p.context().close();
    }
    // ══ 3) Al imprimir, en blanco ══
    for (const [url, s] of [['tablero.html', CLIENTE], ['proveedor.html', EMPRESA]]) {
      const p = await abrir(s, url, { viewport: { width: 1000, height: 800 } }); await p.emulateMedia({ media: 'print' });
      const c = await p.evaluate(() => [getComputedStyle(document.querySelector('.card')).backgroundColor, getComputedStyle(document.body).color]);
      ok(c[0] === 'rgb(255, 255, 255)' && c[1] === 'rgb(26, 26, 46)', url + ': al imprimir, hoja blanca y letra oscura (' + c.join(' · ') + ')'); await p.context().close();
    }
    // ══ 4) El PDF del tablero, en claro; la pantalla, de noche otra vez ══
    const t = await abrir(CLIENTE, 'tablero.html', { viewport: { width: 1280, height: 860 } });
    const punto = (sel) => t.evaluate(async sel => { const c = document.querySelector(sel), g = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let claros = 0, n = 0; for (let i = 0; i < g.length; i += 400) { n++; if (g[i + 3] > 200 && g[i] > 240 && g[i + 1] > 240 && g[i + 2] > 240) claros++; } return claros / n; }, sel);
    const antes = await punto('[data-g=ocupacion] canvas'); let graficas = null;
    await t.route('**/api/index.php', async q => { const d = q.request().postDataJSON() || {}; if (d.action !== 'TABLERO_PDF') return q.continue(); graficas = d.payload.graficas; await q.fulfill({ json: { status: 'error', message: 'prueba' } }); });
    await t.click('#b-pdf'); await t.waitForFunction(() => !document.getElementById('b-pdf').disabled); await espera(300);
    const claros = await t.evaluate(async gs => { const r = []; for (const g of gs) { const i = new Image(); i.src = g.imagen; await i.decode(); const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const x = c.getContext('2d'); x.drawImage(i, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data; let n = 0, m = 0; for (let k = 0; k < d.length; k += 400) { m++; if (d[k] > 240 && d[k + 1] > 240 && d[k + 2] > 240) n++; } r.push(n / m); } return r; }, graficas || []);
    ok(graficas && graficas.length >= 4 && claros.every(x => x > .6), 'el PDF lleva sus ' + (graficas || []).length + ' gráficas sobre blanco, como siempre');
    ok(antes < .2 && await punto('[data-g=ocupacion] canvas') < .2, 'y las de la pantalla siguen de noche'); await t.context().close();
    // ══ 5) El QR sobre blanco ══
    const q = await abrir(EMPRESA, 'proveedor.html'); await q.click('[data-dtab=personal]'); await q.click('.dper .dper-cab'); await q.locator('[data-qr]').first().click();
    await q.waitForSelector('#dqr:not([hidden])'); await q.waitForFunction(() => document.getElementById('dqr-img').naturalWidth > 0);
    const x = await q.evaluate(revisar), blanco = await q.evaluate(() => { const i = document.getElementById('dqr-img'), c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return [...g.getImageData(20, Math.round(c.height / 2), 1, 1).data].join(); });      // (arriba lleva su franja azul «INGRESO · PLANTA»)
    ok(blanco === '255,255,255,255' && !x.escondidos.length, 'el QR de una persona sale sobre blanco: la cámara lo lee'); await q.context().close();
    // ══ 6) «Reducir movimiento» ══
    const m = await abrir(null, 'login.html', { reducedMotion: 'reduce' }); ok(await m.evaluate(() => document.getAnimations().filter(a => a.playState === 'running').length) === 0, 'con «reducir movimiento», todo quieto'); await m.context().close();
    // ══ 7) La cuenta que ve varias plantas: cada una con el paisaje de su tierra ══
    const v = await abrir(S('CLIENTE', 'cliente', { plantas: [{ clave: 'atc', nombre: 'ATC' }, { clave: 'cdu', nombre: 'CDU' }] }), 'tablero.html');
    ok(await v.evaluate(() => { const n = document.getElementById('plantas-sel'); if (n.hidden) return 'sin botones'; return [...n.querySelectorAll('a')].every(a => /planta-(atc|cdu)\.svg/.test(getComputedStyle(a, '::before').backgroundImage)); }) !== false, 'los botones de las otras plantas llevan su paisaje'); await v.context().close();
    // ══ 8) La caseta, como antes ══
    const html = await (await fetch(LAL + 'accesos.html')).text(); ok(html.length > 1e5 && !/noche\.css/.test(html) && !/<body[^>]*noche/.test(html), 'la caseta no usa esta hoja: al guardia no le cambia nada');
  } catch (e) { fallas++; console.log('FALLA ' + (e && e.stack || e)); }
  await b.close();
  console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN'); process.exit(fallas ? 1 : 0);
})();
