// ATC: un permiso (un dispositivo o una herramienta) a un ID que NO está en la base del personal. Pedido del usuario: «En control de
// acceso para ATC necesito poder ingresar un ID aunque no exista en la base de datos y agregarle un permiso de algún dispositivo o
// herramienta». El servidor ya lo guardaba con el ID; faltaba el camino en las pantallas:
//  1) La caseta (accesos.html): «Buscar persona» → el ID → «+ Agregar permiso» (también el guardia), sin leer la credencial; la ventana
//     dice que no está en la base y que la caseta lo verá; al leer esa credencial, la confirmación enseña el permiso.
//  2) Personal y permisos (personal.html): «Permisos de IDs que no están en la base» (verlos y quitarlos), buscar un ID que no está →
//     «Ver o agregar permisos del ID …» (sin pedir su nombre), personal.html?id=… de un ID que no está, «Permisos» en «Leídos en la
//     caseta y no están en la base» y «Agregarlo a la base»: el permiso se queda con la persona.
//  3) CDU sin cambios en Personal y permisos (sus IDs los pone AVBA): ni el botón ni la tarjeta y ?id= abre «Agregar persona» como
//     siempre. En «Buscar persona» de la caseta el guardia de CDU sí tiene «+ Agregar permiso» (pedido del usuario: «El perfil de
//     guardia deberá también poder agregar permisos»; cdu_permisos_pantalla_test.js).
// Contra las dos plantas (tests/referencia/plantas.sh); la app de ATC se simula. Personas, IDs y equipos inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const crypto = require('crypto');
const B = 'http://localhost:8796/';
const ATC = B + 'controlaccesos/', CDU = B + 'controlaccesos-cdu/';
const D = __dirname + '/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = (base, q) => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const post = async (raiz, accion, tok, payload = {}) => (await fetch(raiz + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
const get = async (raiz, accion, tok, q = {}) => (await fetch(raiz + 'api/index.php?' + new URLSearchParams(Object.assign({ action: accion }, q)), { headers: { Authorization: 'Bearer ' + tok } })).json();
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);   // ver sembrar-cuentas.sql
const ses = (u, rol) => ({ token: 'tok-' + u, rol, usuario: u, nombre: u.toUpperCase(), turno: rol === 'ACCESOS' ? 'D' : '', modo: '', llave_envio: llave(u) });
const espera = ms => new Promise(r => setTimeout(r, ms));
const hasta = async (f, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await espera(250); } return false; };
const txt = async (pg, sel) => ((await pg.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const visible = (p, sel) => p.evaluate(s => { const e = document.querySelector(s); return !!e && !e.hidden && e.getClientRects().length > 0; }, sel);

// La app de ATC simulada (botones ENTRADA/SALIDA): cada lectura sale de __lecturas
function app() {
  window.__lecturas = [];
  window.Capacitor = { isNativePlatform: () => true, Plugins: { LectorTarjeta: {
    disponible: () => Promise.resolve({ disponible: true, local: true, rayas: true, nombres: true, base: true, grande: true, version: 999 }),
    leer: () => new Promise(r => setTimeout(() => r(window.__lecturas.shift() || { cancelado: true }), 150)),
    base: () => Promise.resolve({ cambiada: true }), abrir: () => Promise.resolve({}),
    addListener: () => Promise.resolve({ remove() {} }) } } };
}
async function pagina(b, raiz, s, ruta, conApp) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  const clave = raiz === CDU ? 'ca_cdu_sesion' : 'ca_sesion';
  await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, [clave, s]);
  if (conApp) await ctx.addInitScript(app);
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => d.accept());
  await p.goto(raiz + ruta);
  return p;
}
async function caseta(b, raiz, s, conApp) {
  const p = await pagina(b, raiz, s, 'accesos.html', conApp);
  await p.waitForFunction(() => { try { const x = JSON.parse(localStorage.getItem('ca_padron') || 'null'); return x && x.total >= 1; } catch (e) { return false; } }, null, { timeout: 10000 });
  await espera(500);
  return p;
}
async function buscar(p, q) {
  await p.fill('#buscar-q', q);
  await p.press('#buscar-q', 'Enter');
  await p.waitForSelector('#v-persona:not([hidden])', { timeout: 8000 });
  await p.waitForFunction(() => !/Consultando/.test(document.getElementById('per-nombre').textContent), null, { timeout: 8000 }).catch(() => {});
  await espera(300);
}

(async () => {
  execSync(`python3 - "${D}" <<'EOF'
import sys
from PIL import Image
d = sys.argv[1]
for n, c in (('fb_pase', (230, 200, 60)), ('fb_equipo', (200, 40, 40))):
    Image.new('RGB', (800, 600), c).save(d + n + '.jpg', 'JPEG')
EOF`);
  const b = await chromium.launch();
  try {
    for (const raiz of [ATC, CDU]) {
      const r = await post(raiz, 'PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'MONTAJES DEL GOLFO', cargo: 'SOLDADOR' });
      ok(r.status === 'success', (raiz === CDU ? 'CDU' : 'ATC') + ': una persona en la base');
    }

    // ── 1) La caseta de ATC: el guardia, desde «Buscar persona», a un ID que no está en la base ──
    const g = await caseta(b, ATC, ses('punto1', 'ACCESOS'), true);
    await buscar(g, '54321');
    ok(/No está en la base/.test(await txt(g, '#per-nombre')), '«Buscar persona» con un ID que no está en la base: «No está en la base»');
    ok(await visible(g, '#per-permiso') && await txt(g, '#per-permiso') === '+ Agregar permiso', '…y el guardia tiene «+ Agregar permiso»');
    await g.screenshot({ path: D + 'fuera_base_buscar.png' });
    // La ventana nunca se esconde detrás de las barras del navegador (pasó en un teléfono: con 94vh quedaba más alta que lo que se
    // ve, cortada arriba y abajo). Se simulan las barras: el fondo de la ventana pierde 60 px arriba y 90 abajo, como cuando el
    // navegador enseña su barra de la dirección y su barra de abajo— con una persona de mucha información (su foto, requisitos,
    // cursos: aquí, un relleno de 1500 px); la ventana debe quedar completa a la vista y deslizarse por dentro hasta «Cerrar»
    const cabe = await g.evaluate(() => {
      const f = document.getElementById('v-persona'), ve = f.querySelector('.ventana');
      const relleno = document.createElement('div'); relleno.style.height = '1500px';
      ve.insertBefore(relleno, ve.firstChild.nextSibling);
      f.style.top = '60px'; f.style.bottom = '90px';
      const v = ve.getBoundingClientRect();
      ve.scrollTop = ve.scrollHeight;
      const bt = document.getElementById('per-cerrar').getBoundingClientRect();
      const r = { arriba: Math.round(v.top), abajo: Math.round(v.bottom), alto: innerHeight,
                  ok: v.top >= 60 && v.bottom <= innerHeight - 90 && bt.top >= v.top && bt.bottom <= v.bottom + 1 };
      relleno.remove(); ve.scrollTop = 0; f.style.top = ''; f.style.bottom = '';
      return r;
    });
    ok(cabe.ok, 'con las barras del navegador a la vista, la ventana de «Buscar persona» queda completa y «Cerrar» se alcanza deslizando (de ' + cabe.arriba + ' a ' + cabe.abajo + ' px; la pantalla mide ' + cabe.alto + ')');
    await g.click('#per-permiso');
    await g.waitForSelector('#v-perm:not([hidden])');
    ok(await g.inputValue('#perm-id') === '54321' && await g.$$eval('#perm-tipos [aria-pressed=true]', l => l.length) === 0,
       'la ventana del permiso abre con ese ID y sin tipo marcado');
    ok(/no está en la base del personal\. El permiso se guarda con este ID: la caseta lo ve al leer su credencial/.test(await txt(g, '#perm-quien')),
       '…y dice que no está en la base y que la caseta lo verá: «' + await txt(g, '#perm-quien') + '»');
    ok(await g.isVisible('#perm-tipos [data-v=CELULAR]') && await g.isVisible('#perm-tipos [data-v=HERRAMIENTA]') && await g.isHidden('#perm-nota-adm'),
       'en ATC el guardia ve todos los tipos (dispositivos y herramientas)');
    await g.setInputFiles('#perm-archivo', D + 'fb_pase.jpg'); await espera(500);
    await g.click('#perm-tipos [data-v=HERRAMIENTA]');
    await g.setInputFiles('#perm-archivo-equipo', D + 'fb_equipo.jpg'); await espera(500);
    await g.fill('#perm-detalle', 'Esmeriladora angular');
    await g.screenshot({ path: D + 'fuera_base_permiso.png' });
    await g.click('#perm-guardar');
    ok(await hasta(() => sql('ca_prueba', "SELECT COUNT(*) FROM personal_permisos WHERE clave='54321' AND tipos='HERRAMIENTA' AND origen='caseta' AND activo=1 AND detalle='Esmeriladora angular'") === '1'),
       'el permiso llega al servidor con el ID 54321 (a nombre del guardia, con sus fotos)');
    ok(sql('ca_prueba', "SELECT COUNT(*) FROM personal_permisos_fotos f JOIN personal_permisos p ON p.id = f.permiso_id WHERE p.clave='54321' AND f.clase='E'") === '1', '…con la foto del equipo');
    ok(sql('ca_prueba', "SELECT COUNT(*) FROM personal WHERE clave='54321'") === '0', '…sin agregarlo a la base');
    // Al leer esa credencial: la confirmación enseña el permiso (y que no está en la base)
    await g.waitForFunction(() => { try { const x = JSON.parse(localStorage.getItem('ca_padron') || 'null'); return x && x.permisos && x.permisos['54321']; } catch (e) { return false; } }, null, { timeout: 75000 }).catch(() => {});
    await g.evaluate(() => window.__lecturas.push({ codigo: '54321', nombre: '', ms: 500 }));
    await g.click('.cap.ent');
    await g.waitForSelector('#hecho:not([hidden])', { timeout: 8000 });
    const hecho = await txt(g, '#hecho');
    ok(/ESMERILADORA ANGULAR/.test(hecho) && /no está en la base del personal/i.test(hecho), 'al leer su credencial, la confirmación enseña el permiso: «' + hecho.slice(0, 160) + '»');
    await g.screenshot({ path: D + 'fuera_base_entrada.png' });
    await g.close();

    // La caseta de Administración (ATC) también tiene «+ Agregar permiso» en «Buscar persona»
    const ac = await caseta(b, ATC, ses('admin', 'ADMIN'), false);
    await buscar(ac, '00287');
    ok(await visible(ac, '#per-permiso') && await txt(ac, '#per-permiso') === '+ Agregar permiso', 'ATC: Administración también (y a quien sí está en la base)');
    await ac.click('#per-permiso');
    await ac.waitForSelector('#v-perm:not([hidden])');
    ok(await ac.inputValue('#perm-id') === '00287' && /RAMIRO ESTEBAN VILLARREAL DUARTE/.test(await txt(ac, '#perm-quien')), '…con su nombre de la base');
    await ac.close();

    // ── 2) Personal y permisos (ATC, Administración) ──
    let r = await get(ATC, 'PADRON_LISTAR', 'tok-admin');
    ok(Array.isArray(r.fuera_base) && r.fuera_base.length === 1 && r.fuera_base[0].codigo === '54321' && r.fuera_base[0].permisos.length === 1,
       'PADRON_LISTAR (ATC) responde los permisos de IDs que no están en la base');
    const p = await pagina(b, ATC, ses('admin', 'ADMIN'), 'personal.html', false);
    await p.waitForSelector('#c-fuera:not([hidden])', { timeout: 8000 });
    ok(/54321/.test(await txt(p, '#fuera')) && /No está en la base/.test(await txt(p, '#fuera')) && /Herramienta/.test(await txt(p, '#fuera')),
       'la tarjeta «Permisos de IDs que no están en la base» lo enseña: «' + await txt(p, '#fuera') + '»');
    ok(/1 es un ID que no está en la base/.test(await txt(p, '#cifras')), 'las cifras lo dicen: «' + await txt(p, '#cifras') + '»');
    // Buscar un ID que no está → «Ver o agregar permisos del ID …»
    await p.fill('#q', '77777'); await espera(900);
    ok(/Nadie coincide/.test(await txt(p, '#lista')) && await visible(p, '[data-perm-id="77777"]'), 'buscar un ID que no está: «Ver o agregar permisos del ID 77777»');
    await p.click('[data-perm-id="77777"]');
    await p.waitForSelector('#v-per:not([hidden])');
    await p.waitForFunction(() => !/Cargando/.test(document.getElementById('permisos').textContent), null, { timeout: 8000 });
    ok(await txt(p, '#per-tit') === 'ID 77777' && await p.isHidden('#f-per') && await visible(p, '#per-fuera') && await visible(p, '#sec-permisos'),
       '…abre sólo sus permisos (sin pedir el nombre), con el aviso de que no está en la base');
    ok(/Sin permisos especiales/.test(await txt(p, '#permisos')), '…todavía sin permisos');
    await p.click('#b-nuevo-permiso');
    await p.check('#pm-tipos input[value=COMPUTADORA]');
    await p.fill('#pm-eqs .pm-eq[data-i="0"] .eq-detalle', 'Laptop Lenovo, serie PRUEBA-9');
    await p.screenshot({ path: D + 'fuera_base_personal_nuevo.png' });
    await p.click('#pm-guardar');
    ok(await hasta(async () => /Laptop Lenovo/.test(await txt(p, '#permisos'))), 'Administración le agrega un permiso de computadora (sin fotos: no las pide)');
    ok(sql('ca_prueba', "SELECT COUNT(*) FROM personal_permisos WHERE clave='77777' AND tipos='COMPUTADORA' AND origen='admin' AND activo=1") === '1', '…y queda con el ID 77777');
    await p.screenshot({ path: D + 'fuera_base_personal.png' });
    await p.click('#v-per [data-cerrar]');
    ok(await hasta(async () => /77777/.test(await txt(p, '#fuera')) && /54321/.test(await txt(p, '#fuera'))), 'la tarjeta ya enseña los dos IDs');
    // Quitar el permiso del guardia desde la tarjeta
    await p.click('#fuera [data-fuera] >> text=54321');
    await p.waitForSelector('#v-per:not([hidden])');
    await p.waitForFunction(() => !/Cargando/.test(document.getElementById('permisos').textContent), null, { timeout: 8000 });
    ok(/Esmeriladora angular/.test(await txt(p, '#permisos')) && /\(en la caseta\)/.test(await txt(p, '#permisos')), 'al abrirlo, el permiso del guardia (en la caseta)');
    await p.click('#permisos [data-quitar]');
    ok(await hasta(async () => /Sin permisos especiales/.test(await txt(p, '#permisos'))) &&
       sql('ca_prueba', "SELECT activo FROM personal_permisos WHERE clave='54321'") === '0', 'Administración lo quita (queda en el historial)');
    await p.click('#v-per [data-cerrar]');
    ok(await hasta(async () => !/54321/.test(await txt(p, '#fuera'))), '…y sale de la tarjeta');
    // «Agregarlo a la base»: el permiso se queda con la persona
    await p.click('#fuera [data-fuera] >> text=77777');
    await p.waitForSelector('#v-per:not([hidden])');
    await p.click('#p-dar-alta');
    ok(await p.isVisible('#f-per') && await p.inputValue('#p-codigo') === '77777' && await p.isHidden('#per-fuera'), '«Agregarlo a la base» abre sus datos con el ID puesto');
    await p.fill('#p-nombre', 'JULIAN ANDRES MORALES TREVIÑO');
    await p.click('#p-guardar');
    ok(await hasta(async () => (await txt(p, '#per-tit')) === 'JULIAN ANDRES MORALES TREVIÑO' && /Laptop Lenovo/.test(await txt(p, '#permisos'))),
       'ya en la base, su permiso de antes se queda con él');
    await p.click('#v-per [data-cerrar]');
    ok(await hasta(async () => await p.isHidden('#c-fuera')), 'y la tarjeta de IDs que no están en la base ya no sale');
    await p.close();
    // personal.html?id=… de un ID que no está (el enlace «Datos y permisos» de «Buscar persona»)
    const p2 = await pagina(b, ATC, ses('admin', 'ADMIN'), 'personal.html?id=88888', false);
    await p2.waitForSelector('#v-per:not([hidden])', { timeout: 8000 });
    await espera(400);
    ok(await txt(p2, '#per-tit') === 'ID 88888' && await p2.isHidden('#f-per') && await visible(p2, '#sec-permisos'), 'personal.html?id=88888 abre sus permisos');
    await p2.close();
    // «Leídos en la caseta y no están en la base» → «Permisos»
    r = await post(ATC, 'ACCESO_REGISTRAR', 'tok-punto1', { uid: 'rg-' + crypto.randomBytes(6).toString('hex'), tipo: 'entrada', codigo: '61234',
      capturado: execSync("php -r 'date_default_timezone_set(\"America/Mexico_City\"); echo date(\"Y-m-d H:i:s\");'").toString().trim(), lugar: 'ACCESO', origen: 'manual' });
    ok(r.status === 'success', 'la caseta registra la entrada del ID 61234 (no está en la base)');
    const p3 = await pagina(b, ATC, ses('planta', 'PLANTA'), 'personal.html', false);
    await p3.waitForSelector('#c-faltan:not([hidden])', { timeout: 8000 });
    ok(await visible(p3, '[data-falta-perm]'), '«Leídos en la caseta y no están en la base»: el botón «Permisos» (el administrador de la planta)');
    await p3.click('[data-falta-perm]');
    await p3.waitForSelector('#v-per:not([hidden])');
    ok(await txt(p3, '#per-tit') === 'ID 61234' && await p3.isHidden('#f-per'), '…abre los permisos del ID 61234');
    await p3.close();

    // ── 3) CDU sin cambios ──
    r = await get(CDU, 'PADRON_LISTAR', 'tok-admin');
    ok(r.status === 'success' && !('fuera_base' in r), 'CDU: PADRON_LISTAR no cambia (sin fuera_base)');
    const c = await pagina(b, CDU, ses('admin', 'ADMIN'), 'personal.html', false);
    await c.waitForSelector('#lista .per', { timeout: 8000 });
    await c.fill('#q', '77777'); await espera(900);
    ok(/Nadie coincide/.test(await txt(c, '#lista')) && !(await c.$('[data-perm-id]')) && await c.isHidden('#c-fuera'), 'CDU: buscar un ID que no está queda como siempre');
    await c.close();
    const c2 = await pagina(b, CDU, ses('admin', 'ADMIN'), 'personal.html?id=88888', false);
    await c2.waitForSelector('#v-per:not([hidden])', { timeout: 8000 });
    await espera(400);
    ok(await c2.isVisible('#f-per') && await c2.isHidden('#per-fuera') && await c2.isHidden('#sec-permisos'), 'CDU: ?id= de un ID que no está abre «Agregar persona» como siempre');
    await c2.close();
    const cg = await caseta(b, CDU, ses('punto2', 'ACCESOS'), false);
    await buscar(cg, '00287');
    ok(await cg.isVisible('#per-permiso') && (await txt(cg, '#per-permiso')).trim() === '+ Agregar permiso', 'CDU: el guardia tiene «+ Agregar permiso» en «Buscar persona» (ya da todos los permisos)');
    await cg.close();
  } catch (e) {
    fallas++; console.log('FALLA ' + (e && e.stack || e));
  } finally {
    await b.close();
  }
  console.log(fallas ? '\n' + fallas + ' FALLA(S)' : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
