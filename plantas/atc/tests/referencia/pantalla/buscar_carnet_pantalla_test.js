// «BUSCAR POR NOMBRE» en la impresión individual de los QR (js/buscar-carnet.js; Personal::coincidencias). Pedido del usuario
// (15/12/2026): «En la impresión de los QRs necesito que la impresión individual también haga una búsqueda por nombre, que cuando se
// esté escribiendo un nombre aparezcan las coincidencias». En ATC, con una persona inventada:
//  · El servidor: QR_ETIQUETAS la encuentra por su nombre y da su ID como está en la base; carnets de ingreso (CARNETS_INGRESO) y
//    carnet del personal de AVBA (CARNETS_AVBA) no hay: aquí todos usan la credencial del cliente.
//  · La pantalla: qr.html (Administración): al escribir el nombre sale la coincidencia; tocarla pone su ID en la lista.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const ATC = 'http://localhost:8796/controlaccesos/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const post = async (raiz, accion, tok, payload = {}) => {
  const r = await fetch(raiz + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json().catch(() => ({})), { http: r.status });
};
const ADMIN = { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION DE PRUEBA' };
const lista = r => (r.personas || []).map(x => x.codigo + ' ' + x.nombre).join(' | ');
async function pagina(b, s) {
  const ctx = await b.newContext({ viewport: { width: 1200, height: 900 }, timezoneId: 'America/Mexico_City', deviceScaleFactor: 1 });
  await ctx.addInitScript(s => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, s);
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => d.accept());
  return p;
}
async function buscar(p, t, n) {                     // escribe y espera las coincidencias (n: cuántas)
  await p.fill('.bc-q', t);
  await p.waitForFunction(n => document.querySelectorAll('.bc-op').length === n, n);
}

(async () => {
  const b = await chromium.launch();
  try {
    sql("INSERT INTO personal (clave, codigo, nombre, empresa, cargo, creado, actualizado, actualizado_por) VALUES ('287', '00287', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'CONSTRUCTORA DEL NORTE', 'AYUDANTE', NOW(), NOW(), 'PRUEBA')");

    // ── El servidor ──
    let r = await post(ATC, 'CARNETS_INGRESO', 'tok-admin', { buscar: 'villa' });
    ok(r.status === 'error' && /ATC/.test(r.message), 'ATC: no hay carnets de ingreso — ' + r.message);
    r = await post(ATC, 'QR_ETIQUETAS', 'tok-admin', { buscar: 'villarreal' });
    ok(lista(r) === '00287 RAMIRO ESTEBAN VILLARREAL DUARTE', 'QR en ATC: con su ID como está en la base (00287)');
    r = await post(ATC, 'CARNETS_AVBA', 'tok-nomina', { buscar: 'villa' });
    ok(r.status === 'error', 'carnet de AVBA en ATC: no hay (su personal usa la credencial del cliente)');

    // ── La pantalla: qr.html, con su ID como está en la base ──
    const p = await pagina(b, ADMIN);
    await p.goto(ATC + 'qr.html');
    await p.check('#opciones input[value=ids]');
    await buscar(p, 'villarreal', 1);
    await p.click('.bc-op[data-i="0"]');
    ok(await p.inputValue('#ids') === '00287', 'ATC (qr.html): «villarreal» → 00287');
    await p.context().close();
  } catch (e) {
    fallas++; console.log('FALLA (excepción) ' + (e && e.stack || e));
  } finally {
    await b.close();
  }
  console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
