// Administración (ADMIN) y el administrador de la planta (PLANTA) también registran entradas, salidas y observaciones:
// con la app (lector de la credencial) y en la computadora (foto y el ID escrito). Lo registrado aparece en su lista
// al momento. (Antes, para estos perfiles, el punto de control guardado se llamaba igual que la función que dice si la
// persona tiene entrada —previo— y la borraba: al escanear, la página fallaba y no guardaba nada.)
// Contra la API real local; personas e IDs inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const crypto = require('crypto');
const B = 'http://localhost:8794/';
const API = B + 'api/index.php';
const D = __dirname + '/';
// La foto de un pase (inventada): cada prueba hace la suya, para correr sola o junto con otras
execSync(`python3 -c "from PIL import Image; Image.new('RGB', (900, 600), (230, 200, 60)).save('${D}pase_prueba.jpg', 'JPEG')"`);
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const post = async (accion, tok, payload = {}) => (await fetch(API, {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload })
})).json();
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);   // ver sembrar-cuentas.sql
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });

function app() {
  window.__lecturas = []; window.__ev = {};
  window.Capacitor = { isNativePlatform: () => true, Plugins: { LectorTarjeta: {
    disponible: () => Promise.resolve({ disponible: true, local: true, continuo: true, rayas: true, nombres: true, base: true, grande: true, version: 999 }),
    base: () => Promise.resolve({}), mostrar: () => Promise.resolve({}), detener: () => Promise.resolve(),
    addListener: (ev, fn) => { (window.__ev[ev] = window.__ev[ev] || []).push(fn); return Promise.resolve({ remove() {} }); },
    leer: () => new Promise(r => setTimeout(() => r(window.__lecturas.shift() || { cancelado: true }), 150)),
    continuo: () => Promise.resolve({}), abrir: () => Promise.resolve({})
  } } };
}
async function abrir(b, s, conApp) {
  const ctx = await b.newContext(conApp ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' }
                                        : { viewport: { width: 1200, height: 900 }, timezoneId: 'America/Mexico_City' });
  await ctx.addInitScript(s => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, s);
  if (conApp) await ctx.addInitScript(app);
  const p = await ctx.newPage();
  p.errores = []; p.on('pageerror', e => p.errores.push(e.message)); p.on('dialog', d => d.accept());
  await p.goto(B + 'accesos.html'); await p.waitForTimeout(2500);
  return { ctx, p };
}
const leerCon = async (p, boton, codigo, nombre) => {
  await p.evaluate(([c, n]) => window.__lecturas.push({ codigo: c, nombre: n }), [codigo, nombre]);
  await p.click(boton); await p.waitForTimeout(900);
};
const lista = async p => ((await p.textContent('#lista')) || '').replace(/\s+/g, ' ');
const registros = (usuario) => sql(`SELECT GROUP_CONCAT(CONCAT(tipo, ' ', codigo) ORDER BY id SEPARATOR ', ') FROM accesos_registros WHERE usuario = '${usuario}'`);

(async () => {
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'Ramiro Esteban Villarreal Duarte' });
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00412', nombre: 'Ana Sofia Ruiz Paez' });
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00230', nombre: 'Lucia Mendez Rios' });
  await post('ACCESO_OBSERVACION', 'tok-punto1', { uid: 'obs-admin-0000000001', codigo: '00287', articulos: 'RELOJ', capturado: hoy + ' 06:00:00' });
  const b = await chromium.launch();

  // ══ Administración, con la app ══
  const A = await abrir(b, { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION', llave_envio: llave('admin') }, true);
  let p = A.p;
  ok(/Sin registros/.test(await lista(p)), 'Administración abre su lista (vacía)');
  await leerCon(p, '.cap.ent', '00287', 'RAMIRO ESTEBAN VILLARREAL DUARTE');
  ok(/ENTRADA REGISTRADA/.test(await p.textContent('#hecho')) && !!(await p.$('#hecho .obs-caja')), 'Administración escanea una ENTRADA: la confirmación (con su observación)');
  await p.click('#hecho'); await p.waitForTimeout(3500);
  ok(/ENTRADA/.test(await lista(p)) && /RAMIRO ESTEBAN VILLARREAL DUARTE/.test(await lista(p)) && registros('admin') === 'entrada 00287',
     'y aparece en su lista y en el servidor: ' + registros('admin'));
  await leerCon(p, '.cap.sal', '00287', 'RAMIRO ESTEBAN VILLARREAL DUARTE');
  await p.click('#hecho'); await p.waitForTimeout(3500);
  ok(/SALIDA/.test(await lista(p)) && registros('admin') === 'entrada 00287, salida 00287', 'la SALIDA también: ' + registros('admin'));
  await leerCon(p, '.cap.obs', '00412', 'ANA SOFIA RUIZ PAEZ');
  await p.click('#obs-tipos button[data-v="CADENA"]'); await p.click('#obs-guardar'); await p.waitForTimeout(800);
  await p.click('#hecho').catch(() => {}); await p.waitForTimeout(3000);
  ok(/CADENA O COLLAR/.test((await p.textContent('#tarjeta-obs')) || '') && sql("SELECT usuario FROM accesos_observaciones WHERE codigo='00412'") === 'admin',
     'y una OBSERVACIÓN: sale en «Observaciones del turno»');
  ok(!p.errores.length, 'sin errores de JavaScript (Administración con la app)' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
  await A.ctx.close();

  // ══ El administrador de la planta, con la app ══
  const P = await abrir(b, { token: 'tok-planta', rol: 'PLANTA', usuario: 'planta', nombre: 'ADMINISTRADOR DE PLANTA', llave_envio: llave('planta') }, true);
  p = P.p;
  await leerCon(p, '.cap.ent', '00412', 'ANA SOFIA RUIZ PAEZ');
  await p.click('#hecho'); await p.waitForTimeout(3500);
  ok(/ANA SOFIA RUIZ PAEZ/.test(await lista(p)) && registros('planta') === 'entrada 00412', 'el administrador de la planta escanea una ENTRADA y aparece en su lista');
  ok(!p.errores.length, 'sin errores de JavaScript (planta)' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
  await P.ctx.close();

  // ══ Administración en la computadora (sin la app): foto y el ID escrito ══
  const C = await abrir(b, { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION', llave_envio: llave('admin') }, false);
  p = C.p;
  const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.click('.cap.ent')]);
  await chooser.setFiles(D + 'pase_prueba.jpg'); await p.waitForTimeout(1200);
  ok(await p.isVisible('#v-prev'), 'sin la app: la foto y la ventana para escribir el ID');
  await p.fill('#prev-id', '00230'); await p.click('#prev-guardar'); await p.waitForTimeout(800);
  await p.click('#hecho').catch(() => {}); await p.waitForTimeout(3500);
  ok(/LUCIA MENDEZ RIOS/.test(await lista(p)) && /entrada 00230/.test(registros('admin')), 'se registra y aparece en la lista: ' + registros('admin'));
  ok(!p.errores.length, 'sin errores de JavaScript (Administración en la computadora)' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
  await C.ctx.close();

  await b.close();
  console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
