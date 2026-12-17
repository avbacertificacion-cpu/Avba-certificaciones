// El perfil «Permisos de dispositivos electrónicos» en sus pantallas (DISPOSITIVOS, en las dos plantas; cuidado 47 de CLAUDE.md), como en
// un iPhone (390 px). Pedido del usuario (17/12/2026): «Necesito crear otro tipo de usuario para ATC. Esta persona solo podrá dar de alta
// o de baja dispositivos electrónicos. Realizar una búsqueda. Y de ahí asignar los permisos o quitarlos… CDU verifica y si no hay que
// implementarlo». Cuentas lo ofrece con su nota; al iniciar sesión llega a dispositivos.html (sin «Preparando este equipo»): busca a la
// persona por su ID o su nombre, ve sus permisos con sus fotos, da uno (sólo electrónicos), quita cualquiera de ésos (no la herramienta)
// y, en ATC, también a un ID que no está en la base; cada petición está en su lista blanca; las demás páginas lo regresan a la suya.
// En CDU, por el carnet y sólo a quien está en la base, y Administración lo ve como él en la vista previa. Contra las dos plantas
// (tests/referencia/plantas.sh). Personas y equipos inventados.
const { chromium, devices } = require('playwright');
const { execSync } = require('child_process');
const ATC = 'http://localhost:8796/controlaccesos/';
const CDU = 'http://localhost:8796/controlaccesos-cdu/';
const PASS = 'clave-dispositivos-1';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = (base, q) => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const espera = ms => new Promise(r => setTimeout(r, ms));
// Lo que su página puede pedir (api/index.php): nada más
const PERMITIDAS = ['INSTALAR_ESTADO', 'LOGIN', 'SESION', 'APP_ANUNCIADA', 'APP_DIAGNOSTICO', 'CAMBIAR_MI_CONTRASENA', 'LOGOUT',
                    'PERMISOS_PERSONA', 'PERMISO_AGREGAR', 'PERMISO_QUITAR'];
const JPG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACv/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AN//Z', 'base64');
async function api(base, tok, accion, payload) {
  const r = await fetch(base + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) },
                                                  body: JSON.stringify({ action: accion, payload: payload || {} }) });
  return r.json();
}
async function permiso(base, tok, campos, fotos = {}) {
  const f = new FormData();
  f.append('action', 'PERMISO_AGREGAR');
  for (const [k, v] of Object.entries(campos)) f.append(k, v);
  for (const k of Object.keys(fotos)) f.append(k, new Blob([JPG], { type: 'image/jpeg' }), k + '.jpg');
  return (await fetch(base + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer ' + tok }, body: f })).json();
}
async function contexto(b, sesion) {
  const ctx = await b.newContext({ ...devices['iPhone 13'], timezoneId: 'America/Mexico_City' });
  await ctx.exposeBinding('__anota', (src, a) => { if (src.page && src.page.__acciones) src.page.__acciones.push(a); });
  await ctx.addInitScript(() => {
    const f0 = window.fetch;
    window.fetch = function (input, init) {
      try { const bd = init && init.body; if (bd && typeof bd.get === 'function' && bd.get('action')) window.__anota(String(bd.get('action'))); } catch (e) {}
      return f0.apply(this, arguments);
    };
  });
  if (sesion) await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, sesion);
  return ctx;
}
function vigilar(p) {
  p.__acciones = []; p.__descargas = []; p.__dialogos = [];
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => { p.__dialogos.push(d.message()); d.accept(); });
  p.on('request', q => {
    const u = new URL(q.url());
    if (/descargar\.php$/.test(u.pathname)) p.__descargas.push(u.searchParams.get('tipo'));
    if (!/api\/index\.php$/.test(u.pathname)) return;
    let a = u.searchParams.get('action');
    if (!a) { const d = q.postData() || ''; const m = d.match(/"action":"([A-Z_]+)"/); a = m ? m[1] : ''; }
    if (a) p.__acciones.push(a);
  });
  return p;
}
const texto = async (p, sel) => ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const visible = (p, sel) => p.$eval(sel, e => !e.hidden && !e.closest('[hidden]')).catch(() => false);
const sinScrollLateral = p => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
async function entrar(b, raiz, usuario) {
  const ctx = await contexto(b, null);
  const p = vigilar(await ctx.newPage());
  await p.goto(raiz + 'login.html?volver=personal.html');
  await p.waitForSelector('#f-login:not([hidden])');
  await p.fill('#usuario', usuario); await p.fill('#password', PASS);
  await Promise.all([p.waitForURL(/dispositivos\.html/, { timeout: 10000 }), p.click('#b-login')]);
  await p.waitForSelector('#c-perm', { timeout: 8000 });
  return { ctx, p };
}
async function buscar(p, q) {
  await p.fill('#pa-q', '');
  await p.fill('#pa-q', q);
  await p.waitForSelector('#pa-lista:not([hidden]) .pa-op, #pa-lista:not([hidden]) .pa-nada:not(:empty)', { timeout: 8000 });
  await p.waitForFunction(() => !/Buscando/.test(document.getElementById('pa-lista').textContent), null, { timeout: 8000 });
}

(async () => {
  const b = await chromium.launch();
  try {
    // ══ La base y unos permisos (ATC) ══
    await api(ATC, 'tok-admin', 'PADRON_GUARDAR', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'MONTAJES DEL GOLFO', cargo: 'SOLDADOR' });
    await api(ATC, 'tok-admin', 'PADRON_GUARDAR', { codigo: '02870', nombre: 'NORMA ISELA TREVIÑO GARZA', empresa: 'MONTAJES DEL GOLFO', cargo: 'PINTORA' });
    const cel = await permiso(ATC, 'tok-admin', { codigo: '00287', tipos: 'CELULAR', detalle: 'SAMSUNG A15 NEGRO', vigencia: '2027-06-30', uid: 'adm-cel-0287x' }, { foto: 1, foto_equipo: 1 });
    const herr = await permiso(ATC, 'tok-admin', { codigo: '00287', tipos: 'HERRAMIENTA', detalle: 'MANGUERA HIDRAULICA 3 M', uid: 'adm-herr-0287' });
    ok(cel.id && herr.id, 'ATC: dos personas en la base; Administración le da a RAMIRO un celular (con las fotos del pase y del equipo) y una herramienta');

    // ══ 1) Cuentas: el perfil, con su nota (ATC: por el ID y también fuera de la base; CDU: por el carnet) ══
    let ctx = await contexto(b, ['ca_sesion', { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' }]);
    let p = vigilar(await ctx.newPage());
    await p.goto(ATC + 'cuentas.html');
    await p.waitForSelector('#c-rol option[value="DISPOSITIVOS"]', { state: 'attached', timeout: 8000 }).catch(() => {});
    ok(await p.$('#c-rol option[value="DISPOSITIVOS"]') !== null, 'ATC: Cuentas ofrece «Permisos de dispositivos electrónicos»');
    await p.click('#b-nueva');
    await p.selectOption('#c-rol', 'DISPOSITIVOS');
    const nota = await texto(p, '#nota-disp');
    ok(await visible(p, '#nota-disp') && /busca a una persona/.test(nota) && /por su ID/.test(nota) && await visible(p, '#nota-disp-fuera') && !(await visible(p, '#campos-guardia')) && !(await visible(p, '#nota-aux')),
       'ATC: …con su nota (busca por el ID, da y quita; también a un ID que no está en la base) y sin turno');
    await p.fill('#c-nombre', 'DANIELA PERMISOS DE PRUEBA'); await p.fill('#c-usuario', 'disp.atc'); await p.fill('#c-pass', PASS);
    await p.click('#b-guardar');
    await p.waitForFunction(() => /disp\.atc/.test(document.getElementById('lista').textContent), null, { timeout: 8000 });
    ok(/Permisos de dispositivos electrónicos/.test(await texto(p, '#lista')), 'ATC: Administración crea la cuenta y la lista dice su perfil');
    await ctx.close();
    ctx = await contexto(b, ['ca_cdu_sesion', { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' }]);
    p = vigilar(await ctx.newPage());
    await p.goto(CDU + 'cuentas.html');
    await p.waitForSelector('#c-rol option[value="DISPOSITIVOS"]', { state: 'attached', timeout: 8000 }).catch(() => {});
    await p.click('#b-nueva');
    await p.selectOption('#c-rol', 'DISPOSITIVOS');
    ok(/por su carnet/.test(await texto(p, '#nota-disp')) && !(await visible(p, '#nota-disp-fuera')), 'CDU: también existe; la nota dice «por su carnet» y no lo de fuera de la base');
    await ctx.close();

    // ══ 2) ATC: inicia sesión y llega a su página (aunque pida volver a Personal y permisos) ══
    let e = await entrar(b, ATC, 'disp.atc'); ctx = e.ctx; p = e.p;
    ok(/dispositivos\.html$/.test(new URL(p.url()).pathname), 'ATC: al entrar llega a dispositivos.html');
    ok(/DANIELA PERMISOS DE PRUEBA · Permisos de dispositivos electrónicos/.test(await texto(p, '#hola')), 'ATC: arriba, su nombre y su perfil');
    await p.waitForFunction(() => /ID de la credencial/.test(document.getElementById('pa-q').placeholder), null, { timeout: 8000 });
    ok(await p.$('#b-pa-imp') === null && await p.$('#v-pa-imp') === null && await visible(p, '#b-pass') && await visible(p, '#b-salir'),
       'ATC: sólo la tarjeta de permisos (sin «Cargar permisos desde Excel»), «Cambiar mi contraseña» y «Salir»; busca por «ID de la credencial o nombre»');
    ok(await sinScrollLateral(p), 'A 390 px, sin moverse de lado');

    // Buscar por el nombre y abrir: sus permisos con sus fotos
    await buscar(p, 'villarreal');
    const ops = await p.$$eval('#pa-lista .pa-op', l => l.map(x => x.textContent.replace(/\s+/g, ' ').trim()));
    ok(ops.length === 1 && /00287/.test(ops[0]) && /RAMIRO ESTEBAN VILLARREAL DUARTE/.test(ops[0]), 'ATC: busca por el nombre mientras escribe: ' + ops.join(' / '));
    await p.click('#pa-lista .pa-op');
    await p.waitForSelector('#pa-persona:not([hidden]):not(.cargando)');
    ok(await texto(p, '#pa-carnet') === '00287' && await texto(p, '#pa-nombre') === 'RAMIRO ESTEBAN VILLARREAL DUARTE' && (await p.$$('#pa-permisos .pa-pm')).length === 2,
       'ATC: abre a RAMIRO con sus 2 permisos');
    const pmCel = `#pa-permisos .pa-pm[data-pm="${cel.id}"]`, pmHerr = `#pa-permisos .pa-pm[data-pm="${herr.id}"]`;
    ok(await p.$(pmCel + ' [data-quitar-pa]') !== null && await p.$(pmHerr + ' [data-quitar-pa]') === null, 'ATC: el celular trae «Quitar»; la herramienta no (no es un dispositivo electrónico)');
    await p.waitForFunction(s => [...document.querySelectorAll(s + ' .pa-mini img')].length === 2 && [...document.querySelectorAll(s + ' .pa-mini img')].every(i => i.complete && i.naturalWidth > 0),
                            pmCel, { timeout: 8000 }).catch(() => {});
    const minis = await p.$$eval(pmCel + ' .pa-mini img', l => l.map(i => i.naturalWidth > 0));
    ok(minis.length === 2 && minis.every(Boolean), 'ATC: ve las dos fotos del permiso (el equipo y el pase), en chico');
    await p.click(pmCel + ' .pa-mini');
    await p.waitForSelector('#pa-visor:not([hidden])');
    await p.waitForFunction(() => { const i = document.getElementById('pa-visor-img'); return i.complete && i.naturalWidth > 0; }, null, { timeout: 8000 }).catch(() => {});
    ok(/Foto del equipo · Celular/.test(await texto(p, '#pa-visor-tx')) && await p.$eval('#pa-visor-img', i => i.naturalWidth > 0), 'ATC: tocar la foto la abre en grande');
    await p.click('#pa-visor-cerrar');
    ok(!(await visible(p, '#pa-visor')), '…y «Cerrar» la quita');

    // Dar un permiso (sólo los tipos electrónicos)
    await p.click('#pa-nuevo');
    const tipos = await p.$$eval('#pa-tipos input', l => l.map(i => i.value));
    ok(tipos.join() === 'CELULAR,COMPUTADORA,RADIO,OTRO', 'ATC: «¿Qué equipo es?»: celular, computadora o tablet, radio u otro dispositivo electrónico (ni herramienta): ' + tipos.join());
    ok(/lo quitas con «Quitar»/.test(await texto(p, '#pa-nota')), 'ATC: la nota dice que si se equivoca lo quita con «Quitar» (no «en las primeras 18 horas»)');
    await p.click('#pa-tipos label:has(input[value="COMPUTADORA"])');
    await p.fill('#pa-detalle', 'LAPTOP DELL LATITUDE 5420 SERIE 7XK2Q53');
    await p.fill('#pa-vigencia', '2027-03-31');
    await p.setInputFiles('#pa-foto-equipo', { name: 'equipo.jpg', mimeType: 'image/jpeg', buffer: JPG });
    await p.waitForSelector('#pa-previa-equipo:not([hidden])', { timeout: 8000 });
    ok(await sinScrollLateral(p), 'A 390 px, el formulario sin moverse de lado');
    await p.click('#pa-guardar');
    await p.waitForFunction(() => document.querySelectorAll('#pa-permisos .pa-pm').length === 3, null, { timeout: 10000 });
    ok(/Permiso de computadora o tablet guardado para el ID 00287\. La caseta lo ve en menos de un minuto/.test(await texto(p, '#toast')), 'ATC: lo guarda: ' + await texto(p, '#toast'));
    ok(/DANIELA PERMISOS DE PRUEBA \(permisos de dispositivos\)/.test(await texto(p, '#pa-permisos')), 'ATC: el permiso dice quién lo dio «(permisos de dispositivos)»');
    ok(sql('ca_prueba', "SELECT CONCAT_WS('|', clave, tipos, origen, usuario, vigencia) FROM personal_permisos WHERE detalle LIKE 'LAPTOP DELL%'") === '287|COMPUTADORA|dispositivos|disp.atc|2027-03-31',
       'ATC: en la base, a su nombre (origen «dispositivos»)');

    // Quitar el celular que dio Administración
    p.__dialogos.length = 0;
    await p.click(pmCel + ' [data-quitar-pa]');
    await p.waitForFunction(() => document.querySelectorAll('#pa-permisos .pa-pm').length === 2, null, { timeout: 8000 });
    ok(p.__dialogos.some(t => /¿Quitar el permiso de «Celular» de RAMIRO ESTEBAN VILLARREAL DUARTE \(00287\)\?/.test(t)) &&
       sql('ca_prueba', `SELECT CONCAT_WS('|', activo, quitado_por) FROM personal_permisos WHERE id=${cel.id}`) === '0|DANIELA PERMISOS DE PRUEBA',
       'ATC: quita el celular que dio Administración (pregunta antes con qué y de quién; queda en el historial con su nombre)');

    // Con un número, Enter abre ese ID exacto (no otro que lo contiene)
    await p.click('#pa-otra');
    await p.fill('#pa-q', '2870');
    await p.press('#pa-q', 'Enter');
    await p.waitForFunction(() => document.getElementById('pa-carnet').textContent === '02870' && !document.getElementById('pa-persona').hidden, null, { timeout: 8000 });
    ok(/NORMA ISELA/.test(await texto(p, '#pa-nombre')), 'ATC: «2870» y Enter abre el 02870');
    await p.click('#pa-otra');
    await buscar(p, '287');
    const ops287 = await p.$$eval('#pa-lista .pa-op', l => l.map(x => x.querySelector('b').textContent));
    ok(ops287.join() === '00287,02870', 'ATC: «287» enseña los dos (el exacto primero): ' + ops287.join());
    await p.press('#pa-q', 'Enter');
    await p.waitForFunction(() => document.getElementById('pa-carnet').textContent === '00287' && !document.getElementById('pa-persona').hidden, null, { timeout: 8000 });
    ok(true, 'ATC: …y Enter abre el exacto (00287), no el 02870');

    // Un ID que no está en la base: también se le da un permiso
    await p.click('#pa-otra');
    await buscar(p, '999');
    ok(await p.$('#pa-lista .pa-op.fuera') !== null && /ID 00999/.test(await texto(p, '#pa-lista .pa-op.fuera')) && /No está en la base del personal/.test(await texto(p, '#pa-lista')),
       'ATC: un ID que no está en la base: «ID 00999 · Ver o agregar sus permisos»');
    await p.click('#pa-lista .pa-op.fuera');
    await p.waitForSelector('#pa-persona:not([hidden]):not(.cargando)');
    ok(await texto(p, '#pa-carnet') === 'ID 00999' && await visible(p, '#pa-fuera') && /no está en la base del personal/.test(await texto(p, '#pa-fuera')) && /Todavía no tiene permisos/.test(await texto(p, '#pa-permisos')),
       'ATC: se abre sólo con sus permisos y el aviso «Este ID no está en la base del personal…»');
    await p.click('#pa-nuevo');
    await p.click('#pa-tipos label:has(input[value="CELULAR"])');
    await p.fill('#pa-detalle', 'IPHONE 13 IMEI 359876543210987');
    await p.click('#pa-guardar');
    await p.waitForSelector('#pa-permisos .pa-pm', { timeout: 10000 });
    ok(sql('ca_prueba', "SELECT CONCAT_WS('|', clave, origen) FROM personal_permisos WHERE detalle LIKE 'IPHONE 13%'") === '999|dispositivos', 'ATC: le da un celular al ID 00999 (se guarda con su ID)');
    p.__dialogos.length = 0;
    await p.click('#pa-permisos [data-quitar-pa]');
    await p.waitForFunction(() => /Todavía no tiene permisos/.test(document.getElementById('pa-permisos').textContent), null, { timeout: 8000 });
    ok(p.__dialogos.some(t => /¿Quitar el permiso de «Celular» del ID 00999\?/.test(t)), 'ATC: …y lo quita («¿Quitar el permiso de «Celular» del ID 00999?»)');
    await p.click('#pa-otra');
    await p.fill('#pa-q', '4455');
    await p.press('#pa-q', 'Enter');
    await p.waitForFunction(() => document.getElementById('pa-carnet').textContent === 'ID 04455' && !document.getElementById('pa-persona').hidden, null, { timeout: 8000 });
    ok(true, 'ATC: un ID que no está en la base y Enter lo abre directo (ID 04455)');

    // Las otras páginas lo regresan a la suya
    for (const pag of ['index.html', 'personal.html', 'tablero.html', 'accesos.html', 'cargar-base.html', 'cuentas.html?x=1']) {
      await p.goto(ATC + pag);
      await p.waitForURL(/dispositivos\.html/, { timeout: 8000 }).catch(() => {});
      ok(/dispositivos\.html/.test(p.url()) || (pag.startsWith('cuentas') && await visible(p, '#sin-permiso')), 'ATC: ' + pag + ' → ' + (/dispositivos\.html/.test(p.url()) ? 'dispositivos.html' : 'sin permiso'));
    }
    const fueraLista = [...new Set(p.__acciones.filter(a => !PERMITIDAS.includes(a)))];
    ok(!fueraLista.length, 'ATC: cada petición de sus páginas está en su lista blanca (' + [...new Set(p.__acciones)].join(', ') + ')' + (fueraLista.length ? ' — FUERA: ' + fueraLista.join(', ') : ''));
    ok(p.__descargas.length > 0 && p.__descargas.every(t => t === 'permiso_foto'), 'ATC: de descargar.php sólo pide fotos de permisos');

    // La contraseña y «Salir»
    await p.goto(ATC + 'dispositivos.html');
    await p.waitForSelector('#todo:not([hidden])');
    await p.click('#b-pass');
    await p.fill('#p-actual', PASS); await p.fill('#p-nueva', PASS + 'x'); await p.fill('#p-nueva2', PASS + 'x');
    await p.click('#b-pass-ok');
    await p.waitForSelector('#msg-pass:not([hidden])');
    ok(/Contraseña cambiada/.test(await texto(p, '#msg-pass')), 'ATC: cambia su contraseña: ' + await texto(p, '#msg-pass'));
    await Promise.all([p.waitForURL(/login\.html/, { timeout: 8000 }), p.click('#b-salir')]);
    ok(await p.evaluate(() => localStorage.getItem('ca_sesion')) === null, 'ATC: «Salir» cierra su sesión');
    await ctx.close();

    // ══ 3) CDU: por el carnet, sólo a quien está en la base, sin «Preparando este equipo» ══
    await api(CDU, 'tok-admin', 'PADRON_GUARDAR', { codigo: '00001', nombre: 'JOEL ARMANDO CASTRO PEÑA', empresa: 'MONTAJES DEL GOLFO', cargo: 'AYUDANTE' });
    let r = await api(CDU, 'tok-admin', 'CUENTA_CREAR', { usuario: 'disp.cdu', nombre: 'DIEGO PERMISOS DE PRUEBA', rol: 'DISPOSITIVOS', password: PASS });
    ok(r.status === 'success', 'CDU: Administración crea su cuenta');
    e = await entrar(b, CDU, 'disp.cdu'); ctx = e.ctx; p = e.p;
    ok(await p.$('#ca-base') === null || !(await visible(p, '#ca-base')), 'CDU: entra sin «Preparando este equipo» (consulta al servidor)');
    await p.waitForFunction(() => /Número del carnet/.test(document.getElementById('pa-q').placeholder), null, { timeout: 8000 });
    ok(/leer el carnet/.test(await texto(p, '#pa-intro')), 'CDU: busca por «Número del carnet o nombre» y la caseta los ve «al leer el carnet»');
    await buscar(p, 'castro');
    ok(/AVBA-0001/.test(await texto(p, '#pa-lista')), 'CDU: por el nombre, AVBA-0001');
    await buscar(p, '0999');
    ok(await p.$('#pa-lista .pa-op.fuera') === null && /Revisa el número del carnet/.test(await texto(p, '#pa-lista')), 'CDU: un carnet que no está en la base, no (no ofrece darle permisos)');
    await buscar(p, 'castro');
    await p.click('#pa-lista .pa-op');
    await p.waitForSelector('#pa-persona:not([hidden]):not(.cargando)');
    await p.click('#pa-nuevo');
    ok((await p.$$eval('#pa-tipos input', l => l.map(i => i.value))).join() === 'CELULAR,COMPUTADORA,RADIO,OTRO', 'CDU: sólo los tipos electrónicos (ni la mochila)');
    await p.click('#pa-tipos label:has(input[value="RADIO"])');
    await p.fill('#pa-detalle', 'RADIO MOTOROLA DEP450 SERIE 481TRK1234');
    await p.click('#pa-guardar');
    await p.waitForSelector('#pa-permisos .pa-pm', { timeout: 10000 });
    ok(sql('ca_prueba_cdu', "SELECT CONCAT_WS('|', clave, origen, usuario) FROM personal_permisos WHERE detalle LIKE 'RADIO MOTOROLA%'") === '1|dispositivos|disp.cdu', 'CDU: le da un radio a AVBA-0001');
    ok(await sinScrollLateral(p), 'CDU: a 390 px, sin moverse de lado');
    await ctx.close();

    // ══ 4) CDU: la vista previa de Administración («Ver como el de permisos de dispositivos») sólo ve ══
    ctx = await contexto(b, ['ca_cdu_sesion', { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' }]);
    p = vigilar(await ctx.newPage());
    await p.goto(CDU + 'perfiles.html');
    await p.waitForSelector('.perfil[data-rol="DISPOSITIVOS"]', { timeout: 8000 });
    ok(/📱/.test(await texto(p, '.perfil[data-rol="DISPOSITIVOS"]')) && /Ver como el de permisos de dispositivos/.test(await texto(p, 'button[data-ver="DISPOSITIVOS"]')),
       'CDU perfiles.html: el perfil con 📱 y «Ver como el de permisos de dispositivos»');
    await Promise.all([p.waitForNavigation(), p.click('button[data-ver="DISPOSITIVOS"]')]);
    await p.waitForSelector('#todo:not([hidden])');
    ok(/dispositivos\.html$/.test(new URL(p.url()).pathname) && /VISTA PREVIA/.test(await texto(p, '#vp-etiqueta')) && await p.isHidden('#b-pass'), 'CDU: la vista previa abre su página (sin «Cambiar mi contraseña»)');
    const antes = sql('ca_prueba_cdu', 'SELECT COUNT(*) FROM personal_permisos');
    await buscar(p, 'castro');
    await p.click('#pa-lista .pa-op');
    await p.waitForSelector('#pa-persona:not([hidden]):not(.cargando)');
    await p.click('#pa-nuevo');
    await p.click('#pa-tipos label:has(input[value="CELULAR"])');
    await p.fill('#pa-detalle', 'CELULAR DE LA VISTA PREVIA');
    await p.click('#pa-guardar');
    await p.waitForSelector('#pa-err:not([hidden])', { timeout: 8000 });
    ok(/Vista previa/.test(await texto(p, '#pa-err')) && sql('ca_prueba_cdu', 'SELECT COUNT(*) FROM personal_permisos') === antes,
       'CDU vista previa: busca y ve el formulario, pero «Guardar permiso» dice «Vista previa…» y no guarda nada');
    await ctx.close();
  } finally {
    await b.close();
  }
  console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
