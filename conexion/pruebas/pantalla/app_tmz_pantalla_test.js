// Las cuentas de TMZ desde otra planta y su app, «AVBA TMZ». La cuenta dice la planta: el guardia y el proveedor del control documental que
// entran por ATC llegan a TMZ; el usuario que se le pone solo a una empresa invitada no repite el de otra planta; y la app de TMZ, que es
// sólo de TMZ, si abre una página de ATC se cambia sola a la suya. Con ATC y TMZ en el mismo dominio (plantas.sh). Cuentas inventadas.
const { chromium } = require('playwright');
const B = 'http://localhost:8796/';
const TMZ = B + 'controlaccesos-tmz/', ATC = B + 'controlaccesos/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const post = async (raiz, accion, tok, payload = {}) => (await fetch(raiz + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: JSON.stringify({ action: accion, payload })
})).json();

(async () => {
  const b = await chromium.launch();
  try {
    let r = await post(TMZ, 'CUENTA_CREAR', 'tok-admin', { usuario: 'tmz.caseta', nombre: 'Caseta TMZ', rol: 'ACCESOS', turno: 'D', password: 'clave-tmz-123' });
    ok(r.status === 'success', 'una cuenta de guardia de TMZ');
    r = await post(ATC, 'LOGIN', '', { usuario: 'tmz.caseta', password: 'clave-tmz-123' });
    ok(r.codigo === 'OTRA_PLANTA' && r.planta === 'tmz' && r.planta_nombre === 'TMZ', 'entrando desde ATC, el inicio de sesión sabe que la cuenta es de TMZ');
    await post(TMZ, 'DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'Montajes de Prueba S.A. de C.V.', usuario: 'montajes.prueba', password: 'proveedor-123' });
    r = await post(ATC, 'LOGIN', '', { usuario: 'montajes.prueba', password: 'proveedor-123' });
    ok(r.status === 'error' && r.codigo === 'OTRA_PLANTA' && r.planta === 'tmz', 'el proveedor: desde otra planta, el inicio de sesión lo lleva a TMZ');
    // Un usuario no se repite entre plantas: tampoco el que se le pone solo a la empresa que se invita (cuidado 51)
    await post(ATC, 'CUENTA_CREAR', 'tok-admin', { usuario: 'electrica', nombre: 'GUARDIA DE ATC', rol: 'ACCESOS', turno: 'D', password: 'Guardia2026' });
    await post(TMZ, 'DOC_TIPOS_TIPICOS', 'tok-admin', {});
    r = await post(TMZ, 'DOC_INVITAR', 'tok-planta', { correo: 'e@demo.com', empresa: 'Eléctrica Demo' });
    ok(r.usuario === 'electrica.demo', 'la empresa que se invita: si ese usuario ya existe en otra planta, toma el siguiente («' + r.usuario + '»)');

    // La app «AVBA TMZ» (se reconoce por su agente)
    const ctx = await b.newContext({ viewport: { width: 800, height: 1280 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City',
                                     userAgent: 'Mozilla/5.0 (Linux; Android 14; Tableta) AppleWebKit/537.36 Chrome/120 Mobile AVBAPlanta/tmz' });
    const a = await ctx.newPage();
    a.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
    await a.goto(ATC + 'login.html');
    await a.waitForURL(/controlaccesos-tmz\/login\.html/, { timeout: 8000 }).catch(() => {});
    ok(/controlaccesos-tmz\/login\.html/.test(a.url()), 'la app de TMZ abre una página de ATC y se cambia sola a la de TMZ');
    // Una cuenta de ATC en la app de TMZ: no entra, y dice dónde
    await a.waitForSelector('#f-login:not([hidden])');
    await a.fill('#usuario', 'electrica'); await a.fill('#password', 'Guardia2026'); await a.click('#b-login');
    await a.waitForSelector('#err-login:not([hidden])', { timeout: 8000 });
    const t = await a.textContent('#err-login');
    ok(/Tu cuenta es de la planta ATC\. Esta app es sólo de la planta TMZ/.test(t) && /«AVBA Control de Accesos»/.test(t), 'una cuenta de ATC en esa app no entra: ' + t);
    await ctx.close();
  } catch (e) {
    fallas++; console.log('FALLA ' + (e && e.stack || e));
  } finally { await b.close(); }
  console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
