// Permisos con varios equipos (pedido del usuario: «hay personas que tienen varios permisos, de radio, teléfono,
// computadora, etc. y necesitamos la evidencia»): en la caseta (accesos.html) y en Personal y permisos (personal.html) se
// registran de una vez los equipos de una misma persona, cada uno con su tipo, SU foto y sus datos; la foto del pase o
// resguardo es una sola. Se guarda un permiso por equipo. Y el tipo nuevo «Radio» (con su icono). API real local, app
// simulada; personas, equipos y series inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const crypto = require('crypto');
const B = 'http://localhost:8794/';
const API = B + 'api/index.php';
const D = __dirname + '/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const post = async (accion, tok, payload = {}) => (await fetch(API, {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload })
})).json();
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);   // ver sembrar-cuentas.sql
const ses = (u, extra) => Object.assign({ token: 'tok-' + u, rol: u === 'admin' ? 'ADMIN' : 'ACCESOS', usuario: u, nombre: u.toUpperCase(), turno: 'D', llave_envio: llave(u) }, extra || {});
const espera = (ms) => new Promise(r => setTimeout(r, ms));
const txt = async (pg, sel) => ((await pg.textContent(sel)) || '').replace(/\s+/g, ' ');

// La app simulada (botones ENTRADA/SALIDA): cada lectura sale de __lecturas
function app() {
  window.__lecturas = [];
  window.Capacitor = { isNativePlatform: () => true, Plugins: { LectorTarjeta: {
    disponible: () => Promise.resolve({ disponible: true, local: true, rayas: true, nombres: true, base: true, grande: true, version: 999 }),
    leer: () => new Promise(r => setTimeout(() => r(window.__lecturas.shift() || { cancelado: true }), 150)),
    base: () => Promise.resolve({ cambiada: true }), abrir: () => Promise.resolve({}),
    addListener: () => Promise.resolve({ remove() {} }) } } };
}

(async () => {
  // Fotos inventadas (colores lisos): el pase y tres equipos
  execSync(`python3 - "${D}" <<'EOF'
import sys
from PIL import Image
d = sys.argv[1]
for n, c in (('pe_pase', (230, 200, 60)), ('pe_celular', (40, 90, 200)), ('pe_radio', (30, 30, 30)), ('pe_laptop', (150, 150, 160)), ('pe_manguera', (200, 40, 40))):
    Image.new('RGB', (800, 600), c).save(d + n + '.jpg', 'JPEG')
EOF`);
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'Ramiro Esteban Villarreal Duarte', empresa: 'Montajes del Golfo' });
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00412', nombre: 'Ana Sofia Ruiz Paez', empresa: 'Andamios del Norte' });
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00316', nombre: 'Pedro Vega Cruz', empresa: 'Gruas del Golfo' });
  // Un permiso de antes de que existiera el tipo «Radio»: «Otro» con los datos de un radio
  let r = await post('PERMISO_AGREGAR', 'tok-admin', { codigo: '316', tipos: ['OTRO'], detalle: 'Radio Kenwood TK-3402, serie PRUEBA-77' });
  ok(r.status === 'success', 'permiso de antes: «Otro» que dice radio');

  const b = await chromium.launch();

  // ══ Caseta: el guardia registra de una vez el celular y el radio de Ramiro, cada uno con su foto ══
  const cg = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  await cg.addInitScript(s => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, ses('punto1'));
  await cg.addInitScript(app);
  const g = await cg.newPage();
  const errG = []; g.on('pageerror', e => errG.push(e.message)); g.on('dialog', d => d.accept());
  await g.goto(B + 'accesos.html'); await g.waitForTimeout(2000);
  await g.evaluate(() => window.__lecturas.push({ codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', ms: 500 }));
  await g.click('.cap.ent'); await g.waitForTimeout(600);
  await g.waitForSelector('#hecho', { state: 'hidden', timeout: 8000 });

  await g.click('#btn-permiso'); await g.waitForTimeout(300);
  ok(/RAMIRO ESTEBAN VILLARREAL DUARTE/.test(await txt(g, '#perm-quien')) && (await g.$$('#perm-eqs .perm-eq')).length === 1
     && await txt(g, '#perm-guardar') === 'Guardar permiso', 'la ventana abre con la persona y un solo equipo');
  ok(/RADIO/.test(await g.$$eval('#perm-tipos [data-v]', l => l.map(x => x.dataset.v).join(','))), 'el tipo «Radio» está entre las opciones');
  await g.setInputFiles('#perm-archivo', D + 'pe_pase.jpg'); await g.waitForTimeout(600);
  // Equipo 1: celular con su foto
  await g.click('#perm-tipos [data-v=CELULAR]');
  await g.setInputFiles('#perm-archivo-equipo', D + 'pe_celular.jpg'); await g.waitForTimeout(600);
  await g.fill('#perm-detalle', 'Celular Samsung A54 negro');
  // Equipo 2: radio
  await g.click('#perm-mas'); await g.waitForTimeout(300);
  const eq2 = '#perm-eqs .perm-eq:nth-child(2)';
  ok((await g.$$('#perm-eqs .perm-eq')).length === 2 && /Equipo 2/.test(await txt(g, eq2 + ' .eq-tit')) && await txt(g, '#perm-guardar') === 'Guardar 2 permisos',
     '«+ Agregar otro equipo»: Equipo 2 y el botón dice «Guardar 2 permisos»');
  ok(await g.$$eval(eq2 + ' .eq-tipos [aria-pressed=true]', l => l.length) === 0, 'el equipo nuevo empieza sin tipo marcado');
  await g.click('#perm-guardar');
  ok(/Equipo 2: marca qué es/.test(await txt(g, '#perm-err')), 'sin tipo en el equipo 2: lo pide → ' + await txt(g, '#perm-err'));
  await g.click(eq2 + ' .eq-tipos [data-v=RADIO]');
  await g.fill(eq2 + ' .eq-detalle', 'Radio Motorola DEP450, serie PRUEBA-01');
  await g.click('#perm-guardar');
  ok(/Toma la foto del equipo 2/.test(await txt(g, '#perm-err')), 'sin la foto del equipo 2: la pide → ' + await txt(g, '#perm-err'));
  let [fc] = await Promise.all([g.waitForEvent('filechooser'), g.click(eq2 + ' .eq-foto-btn')]);
  await fc.setFiles(D + 'pe_radio.jpg'); await g.waitForTimeout(700);
  ok(await g.isVisible(eq2 + ' .eq-img') && await g.isHidden('#perm-err'), 'la foto del radio queda en su equipo');
  // Un tercer equipo que se agrega por error y se quita
  await g.click('#perm-mas'); await g.waitForTimeout(200);
  await g.click('#perm-eqs .perm-eq:nth-child(3) .eq-tipos [data-v=COMPUTADORA]');
  [fc] = await Promise.all([g.waitForEvent('filechooser'), g.click('#perm-eqs .perm-eq:nth-child(3) .eq-foto-btn')]);
  await fc.setFiles(D + 'pe_laptop.jpg'); await g.waitForTimeout(600);
  ok(await txt(g, '#perm-guardar') === 'Guardar 3 permisos', 'tres equipos: «Guardar 3 permisos»');
  await g.click('#perm-eqs .perm-eq:nth-child(3) .eq-quitar'); await g.waitForTimeout(200);
  ok((await g.$$('#perm-eqs .perm-eq')).length === 2 && await txt(g, '#perm-guardar') === 'Guardar 2 permisos', '«Quitar» lo saca: vuelven a ser 2');
  await g.screenshot({ path: D + 'perm_equipos_caseta.png', fullPage: true });
  await g.click('#perm-guardar'); await g.waitForTimeout(400);
  ok(await g.isHidden('#v-perm') && /2 permisos guardados para RAMIRO ESTEBAN VILLARREAL DUARTE: uno por equipo, cada uno con su foto/.test(await txt(g, '#toast')),
     'se guardan juntos, con un solo aviso → ' + await txt(g, '#toast'));
  await g.waitForTimeout(3500);
  const enBase = sql("SELECT GROUP_CONCAT(CONCAT(p.tipos,'|',p.origen,'|',p.foto<>'','|',(SELECT COUNT(*) FROM personal_permisos_fotos f WHERE f.permiso_id=p.id AND f.clase='E')) ORDER BY p.tipos) FROM personal_permisos p WHERE p.clave='287' AND p.activo=1");
  ok(enBase === 'CELULAR|caseta|1|1,RADIO|caseta|1|1', 'llegan 2 permisos (celular y radio), cada uno con la foto del pase y la de SU equipo → ' + enBase);
  ok(sql("SELECT COUNT(DISTINCT f.foto) FROM personal_permisos_fotos f JOIN personal_permisos p ON p.id=f.permiso_id WHERE p.clave='287'") === '2', 'las dos fotos de equipo son archivos distintos');
  ok(sql("SELECT detalle FROM personal_permisos WHERE clave='287' AND tipos='RADIO'") === 'Radio Motorola DEP450, serie PRUEBA-01', 'cada uno con sus datos');
  ok((await g.$$eval('#tarjeta-ultima .pms .pm', l => l.map(x => x.dataset.permiso))).join() === 'CELULAR,RADIO', '«Última credencial leída»: el icono del celular y el del radio');
  ok((await g.$$('#tarjeta-ultima .pmc')).length === 2, '…y los dos permisos, cada uno con sus fotos');

  // La siguiente lectura de Ramiro: un renglón por equipo con su foto, el radio con su letrero
  await g.evaluate(() => window.__lecturas.push({ codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', ms: 500 }));
  await g.click('.cap.sal'); await g.waitForTimeout(1200);
  const filas = await g.$$eval('#hecho .pm2', l => l.map(x => ({ c: x.dataset.permiso, foto: !!x.querySelector('.ft img'), t: x.innerText.replace(/\s+/g, ' ') })));
  ok(filas.length === 2 && filas.some(f => f.c === 'RADIO' && f.foto && /PERMISO DE RADIO/.test(f.t) && /DEP450/.test(f.t)) && filas.some(f => f.c === 'CELULAR' && f.foto),
     'al leerlo: un renglón por equipo, cada uno con la foto de su equipo → ' + JSON.stringify(filas));
  await g.screenshot({ path: D + 'perm_equipos_hecho.png' });
  await g.waitForSelector('#hecho', { state: 'hidden', timeout: 9000 });

  // El permiso de antes («Otro» con un radio) se ve como radio
  await g.evaluate(() => window.__lecturas.push({ codigo: '00316', nombre: 'PEDRO VEGA CRUZ', ms: 500 }));
  await g.click('.cap.ent'); await g.waitForTimeout(1000);
  ok((await g.$$eval('#hecho .pm2', l => l.map(x => x.dataset.permiso + ':' + /PERMISO DE RADIO/.test(x.innerText)))).join() === 'RADIO:true', 'un «Otro» que dice radio se ve con el icono y el letrero del radio');
  await g.waitForSelector('#hecho', { state: 'hidden', timeout: 9000 });

  // Sin señal: los equipos de Ana quedan en el teléfono; «Deshacer» los quita todos; otra vez y llegan al volver la señal
  await g.evaluate(() => window.__lecturas.push({ codigo: '00412', nombre: 'ANA SOFIA RUIZ PAEZ', ms: 500 }));
  await g.click('.cap.ent'); await g.waitForTimeout(600);
  await g.waitForSelector('#hecho', { state: 'hidden', timeout: 9000 });
  await g.waitForTimeout(1500);
  await cg.setOffline(true);
  const dosEquipos = async () => {
    await g.click('#btn-permiso'); await g.waitForTimeout(300);
    ok((await g.$$('#perm-eqs .perm-eq')).length === 1 && await g.inputValue('#perm-detalle') === '', 'la ventana empieza limpia (un solo equipo)');
    // Con los botones, como el guardia (abren la cámara del teléfono)
    let [f1] = await Promise.all([g.waitForEvent('filechooser'), g.click('#perm-foto-btn')]);
    await f1.setFiles(D + 'pe_pase.jpg'); await g.waitForTimeout(500);
    await g.click('#perm-tipos [data-v=HERRAMIENTA]');
    [f1] = await Promise.all([g.waitForEvent('filechooser'), g.click('#perm-equipo-btn')]);
    await f1.setFiles(D + 'pe_laptop.jpg'); await g.waitForTimeout(500);
    ok(/Qué es \(opcional\)/.test(await txt(g, '#perm-detalle-lbl')), 'de una herramienta o material, «qué es» es opcional');
    await g.fill('#perm-detalle', 'Pulidora Makita');
    await g.click('#perm-mas'); await g.waitForTimeout(200);
    await g.click(eq2 + ' .eq-tipos [data-v=OTRO]');
    await g.click('#perm-guardar');
    ok(/Equipo 2: para «Otro» escribe qué es/.test(await txt(g, '#perm-err')), '«Otro» sin decir qué es: lo pide');
    await g.fill(eq2 + ' .eq-detalle', 'Cámara fotográfica Canon');
    const [f2] = await Promise.all([g.waitForEvent('filechooser'), g.click(eq2 + ' .eq-foto-btn')]);
    await f2.setFiles(D + 'pe_celular.jpg'); await g.waitForTimeout(600);
    await g.click('#perm-guardar'); await g.waitForTimeout(700);
  };
  await dosEquipos();
  let ult = await txt(g, '#tarjeta-ultima');
  ok((ult.match(/Por enviar/g) || []).length >= 2 && /Pulidora Makita/i.test(ult) && /Cámara fotográfica Canon/.test(ult), 'sin señal: los 2 quedan en el teléfono «Por enviar» → '
     + ult.slice(0, 400) + ' | ventana abierta: ' + await g.isVisible('#v-perm') + ' | error: ' + await txt(g, '#perm-err') + ' | aviso: ' + await txt(g, '#toast'));
  ok(sql("SELECT COUNT(*) FROM personal_permisos WHERE clave='412'") === '0', 'todavía no llegan al servidor');
  await g.click('#toast button'); await g.waitForTimeout(800);
  ok(!/Pulidora Makita|Cámara fotográfica/i.test(await txt(g, '#tarjeta-ultima')), '«Deshacer» descarta los 2 de una vez');
  await dosEquipos();
  await cg.setOffline(false);
  await g.evaluate(() => window.dispatchEvent(new Event('online'))); await g.waitForTimeout(5000);
  const ana = sql("SELECT GROUP_CONCAT(CONCAT(p.tipos,'|',p.detalle,'|',p.foto<>'','|',(SELECT COUNT(*) FROM personal_permisos_fotos f WHERE f.permiso_id=p.id AND f.clase='E')) ORDER BY p.tipos) FROM personal_permisos p WHERE p.clave='412' AND p.activo=1");
  ok(ana === 'HERRAMIENTA|Pulidora Makita|1|1,OTRO|Cámara fotográfica Canon|1|1', 'al volver la señal llegan los 2 con sus fotos (y nada de lo descartado) → ' + ana);
  // (la tarjeta se pone al día cuando el servidor confirma lo que llegó: se espera hasta 15 s, no un tiempo fijo; con la máquina
  // ocupada —la batería completa— a veces tardaba más de los 5 s de arriba)
  let guardados = false;
  for (let i = 0; i < 30 && !guardados; i++) { guardados = !/Por enviar/.test(await txt(g, '#tarjeta-ultima')); if (!guardados) await g.waitForTimeout(500); }
  ok(guardados, 'y la tarjeta ya los muestra guardados');
  ok(!errG.length, 'sin errores de JavaScript (caseta)' + (errG.length ? ': ' + errG.join(' | ') : ''));

  // ══ Administración: personal.html, varios equipos a la vez (y si uno falla, no se repiten los que ya quedaron) ══
  const ca = await b.newContext({ viewport: { width: 1200, height: 900 }, timezoneId: 'America/Mexico_City' });
  await ca.addInitScript(s => localStorage.setItem('ca_sesion', JSON.stringify(s)), ses('admin'));
  const p = await ca.newPage();
  const errP = []; p.on('pageerror', e => errP.push(e.message)); p.on('dialog', d => d.accept());
  await p.goto(B + 'personal.html'); await p.waitForTimeout(1000);
  ok(/Permiso de radio/.test(await txt(p, '#lista .per:has-text("PEDRO")')), 'la lista: el «Otro» con datos de radio dice «Permiso de radio»');
  await p.click('#lista .per:has-text("PEDRO")'); await p.waitForTimeout(800);
  await p.click('#b-nuevo-permiso');
  ok((await p.$$('#pm-eqs .pm-eq')).length === 1 && await txt(p, '#pm-guardar') === 'Guardar permiso', 'el formulario empieza con un equipo');
  await p.setInputFiles('#pm-foto', D + 'pe_pase.jpg'); await p.waitForTimeout(400);
  await p.check('#pm-tipos input[value=RADIO]');
  await p.setInputFiles('#pm-foto-equipo', D + 'pe_radio.jpg'); await p.waitForTimeout(400);
  await p.fill('#pm-detalle', 'Radio Hytera BD502, serie PRUEBA-02');
  await p.click('#pm-mas'); await p.waitForTimeout(200);
  const e2 = '#pm-eqs .pm-eq:nth-child(2)', e3 = '#pm-eqs .pm-eq:nth-child(3)';
  ok(/Equipo 2/.test(await txt(p, e2 + ' .eq-tit')) && await txt(p, '#pm-guardar') === 'Guardar 2 permisos', '«+ Agregar otro equipo»: Equipo 2');
  await p.click('#pm-guardar');
  ok(/Equipo 2: marca qué permiso es/.test(await txt(p, '#pm-err')), 'sin tipo en el equipo 2: lo pide');
  await p.check(e2 + ' input[value=CELULAR]');
  await p.setInputFiles(e2 + ' .eq-archivo', D + 'pe_celular.jpg'); await p.waitForTimeout(400);
  await p.fill(e2 + ' .eq-detalle', 'Celular Motorola G84');
  await p.click('#pm-mas'); await p.waitForTimeout(200);
  await p.check(e3 + ' input[value=COMPUTADORA]');
  await p.setInputFiles(e3 + ' .eq-archivo', D + 'pe_laptop.jpg'); await p.waitForTimeout(400);
  await p.fill(e3 + ' .eq-detalle', 'Laptop Lenovo T14');
  ok(await txt(p, '#pm-guardar') === 'Guardar 3 permisos', 'tres equipos');
  await p.screenshot({ path: D + 'perm_equipos_personal.png', fullPage: true });
  // El segundo envío se corta (sin señal): el primero queda «ya guardado» y al volver a guardar no se repite
  let envios = 0;
  await p.route('**/api/index.php', route => {
    const q = route.request();
    if (q.method() === 'POST' && /multipart/.test(q.headers()['content-type'] || '') && ++envios === 2) return route.abort();
    return route.continue();
  });
  await p.click('#pm-guardar'); await p.waitForTimeout(1500);
  ok(/Equipo 2: No se pudo guardar: sin conexión/.test(await txt(p, '#pm-err')) && /ya guardado/.test(await txt(p, '#pm-err')), 'se cortó en el equipo 2: lo dice → ' + await txt(p, '#pm-err'));
  ok(/✓ ya guardado/.test(await txt(p, '#pm-eqs .pm-eq:nth-child(1) .eq-tit')) && !/ya guardado/.test(await txt(p, e2 + ' .eq-tit'))
     && await txt(p, '#pm-guardar') === 'Guardar 2 permisos', 'el equipo 1 queda «ya guardado»; faltan 2');
  ok(sql("SELECT COUNT(*) FROM personal_permisos WHERE clave='316' AND activo=1") === '2', 'en la base: el de antes y el radio nuevo');
  await p.click('#pm-guardar'); await p.waitForTimeout(1800);
  ok(envios === 4, 'al volver a guardar sólo se mandan los 2 que faltaban (envíos: ' + envios + ')');
  await p.unroute('**/api/index.php');
  const pedro = sql("SELECT GROUP_CONCAT(CONCAT(p.tipos,'|',p.origen,'|',p.foto<>'','|',(SELECT COUNT(*) FROM personal_permisos_fotos f WHERE f.permiso_id=p.id AND f.clase='E')) ORDER BY p.id) FROM personal_permisos p WHERE p.clave='316' AND p.activo=1");
  ok(pedro === 'OTRO|admin|0|0,RADIO|admin|1|1,CELULAR|admin|1|1,COMPUTADORA|admin|1|1', 'Pedro: el de antes y los 3 nuevos, cada uno con sus 2 fotos y sin repetidos → ' + pedro);
  ok(await p.isHidden('#f-permiso') && /3 permisos guardados/.test(await txt(p, '#toast')), 'el formulario se cierra con el aviso → ' + await txt(p, '#toast'));
  const ficha = await txt(p, '#permisos');
  ok(/Permiso de radio/.test(ficha) && /Hytera/.test(ficha) && /Permiso de celular/.test(ficha) && /Lenovo/.test(ficha), 'la ficha muestra los permisos nuevos');
  // Al abrir otra vez el formulario, empieza limpio
  await p.click('#b-nuevo-permiso');
  ok((await p.$$('#pm-eqs .pm-eq')).length === 1 && !/ya guardado/.test(await txt(p, '#pm-eqs')) && await p.isEnabled('#pm-tipos input[value=RADIO]')
     && !(await p.isChecked('#pm-tipos input[value=RADIO]')), 'al abrirlo otra vez: un equipo, sin marcas de antes');
  await p.click('#pm-cancelar');

  // ══ Herramienta o material (pedido del usuario: una manguera hidráulica). «Qué es» es OPCIONAL (el usuario: «no debe ser
  //    obligatorio… si es herramienta común, se habilita esa casillita y que muestre todo»): de herramienta común o un juego, basta
  //    la casilla y la foto; de una o dos piezas se dice qué es y, al leer la credencial, es lo primero que se ve ══
  await p.click('#v-per [data-cerrar]'); await p.waitForTimeout(300);
  await p.click('#lista .per:has-text("RAMIRO")'); await p.waitForTimeout(800);
  await p.click('#b-nuevo-permiso');
  ok(/Herramienta o material/.test(await txt(p, '#pm-tipos')) && !/Resguardo/.test(await txt(p, '#pm-tipos')), 'la opción se llama «Herramienta o material»');
  await p.setInputFiles('#pm-foto', D + 'pe_pase.jpg'); await p.waitForTimeout(400);
  await p.check('#pm-tipos input[value=HERRAMIENTA]');
  await p.setInputFiles('#pm-foto-equipo', D + 'pe_laptop.jpg'); await p.waitForTimeout(400);
  await p.click('#pm-guardar'); await p.waitForTimeout(1300);
  ok(await p.isHidden('#f-permiso') && sql("SELECT CONCAT(tipos,'|',detalle,'|',foto<>'') FROM personal_permisos WHERE clave='287' ORDER BY id DESC LIMIT 1") === 'HERRAMIENTA||1',
     'herramienta común: basta la casilla y la foto, sin escribir qué es');
  await p.click('#b-nuevo-permiso');
  await p.setInputFiles('#pm-foto', D + 'pe_pase.jpg'); await p.waitForTimeout(400);
  await p.check('#pm-tipos input[value=HERRAMIENTA]');
  await p.setInputFiles('#pm-foto-equipo', D + 'pe_manguera.jpg'); await p.waitForTimeout(400);
  await p.fill('#pm-detalle', 'Manguera hidráulica de 3 m');
  await p.click('#pm-guardar'); await p.waitForTimeout(1300);
  ok(/Herramienta o material/.test(await txt(p, '#permisos')) && /Manguera hidráulica de 3 m/.test(await txt(p, '#permisos'))
     && sql("SELECT CONCAT(tipos,'|',detalle) FROM personal_permisos WHERE clave='287' ORDER BY id DESC LIMIT 1") === 'HERRAMIENTA|Manguera hidráulica de 3 m',
     'una pieza: guardada con su foto y qué es: «Herramienta o material · Manguera hidráulica de 3 m»');
  // La caseta (con la copia de la base al día) lee la credencial de Ramiro al salir
  await g.reload(); await g.waitForTimeout(2200);
  await g.evaluate(() => window.__lecturas.push({ codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', ms: 500 }));
  await g.click('.cap.sal'); await g.waitForTimeout(1500);
  const herrs = await g.$$eval('#hecho .pm2', l => l.filter(x => x.dataset.permiso === 'HERRAMIENTA').map(x => ({ foto: !!x.querySelector('.ft img'), primero: (x.querySelector('.tx b') || {}).textContent, t: x.innerText.replace(/\s+/g, ' ') })));
  const manguera = herrs.filter(h => h.primero === 'MANGUERA HIDRÁULICA DE 3 M'), comun = herrs.filter(h => h.primero === 'HERRAMIENTA O MATERIAL');
  ok(manguera.length === 1 && manguera[0].foto && /Herramienta o material autorizado/.test(manguera[0].t) && /Autorizado hoy a las \d\d:\d\d · \S/.test(manguera[0].t),
     'al leerlo: de la manguera, primero QUÉ se lleva, con su foto y cuándo se autorizó → ' + JSON.stringify(manguera));
  ok(comun.length === 1 && comun[0].foto && /Autorizado hoy a las \d\d:\d\d/.test(comun[0].t),
     'y la herramienta común sale como «HERRAMIENTA O MATERIAL» con su foto (la foto muestra todo) → ' + JSON.stringify(comun));
  await g.screenshot({ path: D + 'perm_manguera_hecho.png' });
  await g.waitForSelector('#hecho', { state: 'hidden', timeout: 9000 });
  ok(/MANGUERA HIDRÁULICA DE 3 M/.test(await txt(g, '#tarjeta-ultima')), '«Última credencial leída» también lo dice');
  ok(!errP.length, 'sin errores de JavaScript (Personal)' + (errP.length ? ': ' + errP.join(' | ') : ''));

  await b.close();
  console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
