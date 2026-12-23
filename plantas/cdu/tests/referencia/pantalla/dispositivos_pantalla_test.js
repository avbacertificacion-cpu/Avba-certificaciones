// El perfil «Permisos de dispositivos electrónicos» en sus pantallas (DISPOSITIVOS; cuidado 47), como en un iPhone (390 px). Pedido del
// usuario (17/12/2026): «Necesito crear otro tipo de usuario para ATC. Esta persona solo podrá dar de alta o de baja dispositivos
// electrónicos. Realizar una búsqueda. Y de ahí asignar los permisos o quitarlos… CDU verifica y si no hay que implementarlo». Cuentas
// lo ofrece con su nota y crea su cuenta; al iniciar sesión llega a dispositivos.html (sin «Preparando este equipo»): busca a la persona
// por el número de su carnet o su nombre —sólo a quien está en la base—, ve sus permisos con sus fotos, le da uno (sólo electrónicos) y
// quita cualquiera de ésos (ni la herramienta ni la mochila). Cada petición está en su lista blanca; las demás páginas de la planta lo
// regresan a la suya o le dicen que no son para él, y a la suya nadie más entra. Cambia su contraseña, sale y, desactivada, ya no entra.
// Administración lo ve como él en la vista previa, que no guarda nada. Contra la planta CDU (tests/referencia/plantas.sh). Personas y
// equipos inventados.
const { chromium, devices } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const CDU = 'http://localhost:8796/controlaccesos-cdu/';
const PASS = 'clave-dispositivos-1';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = (base, q) => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
// Lo que su página puede pedir (api/index.php): nada más
const PERMITIDAS = ['INSTALAR_ESTADO', 'LOGIN', 'SESION', 'APP_ANUNCIADA', 'APP_DIAGNOSTICO', 'CAMBIAR_MI_CONTRASENA', 'LOGOUT',
                    'PERMISOS_PERSONA', 'PERMISO_AGREGAR', 'PERMISO_QUITAR'];
const JPG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACv/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AN//Z', 'base64');
// Las vigencias, contadas desde hoy (una sola vez: que no cambien si la prueba pasa la medianoche)
const [EN_SEIS_MESES, EN_UN_ANO] = [180, 365].map(n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10));
const dmy = f => f.split('-').reverse().join('/');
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
  p.__acciones = []; p.__descargas = []; p.__dialogos = []; p.__cancelar = false;
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => { p.__dialogos.push(d.message()); if (p.__cancelar) d.dismiss(); else d.accept(); });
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
const enSuPagina = p => /\/dispositivos\.html$/.test(new URL(p.url()).pathname);
async function entrar(b, raiz, usuario, pass = PASS) {
  const ctx = await contexto(b, null);
  const p = vigilar(await ctx.newPage());
  await p.goto(raiz + 'login.html?volver=personal.html');
  await p.waitForSelector('#f-login:not([hidden])');
  await p.fill('#usuario', usuario); await p.fill('#password', pass);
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
// Lo que se escribe y Enter: abre a la persona (o responde en la lista). Regresa el carnet de quien quedó abierto ('' si nadie)
async function conEnter(p, q) {
  if (await visible(p, '#pa-persona')) await p.click('#pa-otra');
  await p.fill('#pa-q', q);
  await p.press('#pa-q', 'Enter');
  await p.waitForFunction(() => !document.getElementById('pa-persona').hidden || (!document.getElementById('pa-lista').hidden && !/Buscando/.test(document.getElementById('pa-lista').textContent)), null, { timeout: 8000 });
  return (await visible(p, '#pa-persona')) ? texto(p, '#pa-carnet') : '';
}
const cuantos = p => p.$$eval('#pa-permisos .pa-pm', l => l.length);
const conPermisos = (p, n) => p.waitForFunction(x => document.querySelectorAll('#pa-permisos .pa-pm').length === x, n, { timeout: 10000 });

(async () => {
  const b = await chromium.launch();
  try {
    // ══ La base y unos permisos de otras cuentas ══
    for (const [codigo, nombre, cargo] of [['00001', 'JOEL ARMANDO CASTRO PEÑA', 'AYUDANTE'], ['00287', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'SOLDADOR'], ['02870', 'NORMA ISELA TREVIÑO GARZA', 'PINTORA']])
      await api(CDU, 'tok-admin', 'PADRON_GUARDAR', { codigo, nombre, empresa: 'MONTAJES DEL GOLFO', cargo });
    const cel = await permiso(CDU, 'tok-admin', { codigo: '00287', tipos: 'CELULAR', detalle: 'SAMSUNG A15 NEGRO', vigencia: EN_UN_ANO, uid: 'adm-cel-0287x' }, { foto: 1, foto_equipo: 1 });
    const herr = await permiso(CDU, 'tok-admin', { codigo: '00287', tipos: 'HERRAMIENTA', detalle: 'MANGUERA HIDRAULICA 3 M', uid: 'adm-herr-0287' });
    const moch = await permiso(CDU, 'tok-punto1', { codigo: '00287', tipos: 'MOCHILA', detalle: 'MOCHILA ROJA', uid: 'gua-moch-0287' }, { foto: 1 });
    ok(cel.id && herr.id && moch.id, 'CDU: tres personas en la base; RAMIRO tiene un celular (con las fotos del pase y del equipo) y una herramienta de Administración y una mochila del guardia');

    // ══ 1) Cuentas: el perfil, con su nota (por el carnet) ══
    let ctx = await contexto(b, ['ca_cdu_sesion', { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' }]);
    let p = vigilar(await ctx.newPage());
    await p.goto(CDU + 'cuentas.html');
    await p.waitForSelector('#c-rol option[value="AUXILIAR"]', { state: 'attached', timeout: 8000 }).catch(() => {});      // (los perfiles de la planta llegan del servidor)
    ok((await p.$$('#c-rol option[value="DISPOSITIVOS"]')).length === 1, 'CDU: Cuentas ofrece «Permisos de dispositivos electrónicos» (una sola vez)');
    await p.click('#b-nueva');
    await p.selectOption('#c-rol', 'DISPOSITIVOS');
    const nota = await texto(p, '#nota-disp');
    ok(/por su carnet/.test(await texto(p, '#nota-disp')) && !(await visible(p, '#nota-disp-fuera')), 'CDU: también existe; la nota dice «por su carnet» y no lo de fuera de la base');
    ok(await visible(p, '#nota-disp') && /busca a una persona/.test(nota) && /le da o le quita permisos de dispositivos electrónicos/.test(nota) && /los de herramienta, material o mochila, no/.test(nota) &&
       !(await visible(p, '#campos-guardia')) && !(await visible(p, '#nota-aux')) && !(await visible(p, '#nota-sup')) && !(await visible(p, '#nota-ind')), 'CDU: …dice qué hace y qué no, sin turno ni lo de otros perfiles');
    await p.fill('#c-nombre', 'DIEGO PERMISOS DE PRUEBA'); await p.fill('#c-usuario', 'disp.cdu'); await p.fill('#c-pass', PASS);
    await p.click('#b-guardar');
    await p.waitForFunction(() => /disp\.cdu/.test(document.getElementById('lista').textContent), null, { timeout: 8000 }).catch(() => {});
    const fila = await p.$$eval('#lista .cuenta', l => (l.find(x => /disp\.cdu/.test(x.textContent)) || { textContent: '' }).textContent.replace(/\s+/g, ' '));
    ok(/DIEGO PERMISOS DE PRUEBA/.test(fila) && /Permisos de dispositivos electrónicos/.test(fila), 'CDU: Administración crea su cuenta y la lista dice su perfil');
    await ctx.close();

    // ══ 2) Inicia sesión y llega a su página: por el carnet, sólo a quien está en la base, sin «Preparando este equipo» ══
    ({ ctx, p } = await entrar(b, CDU, 'disp.cdu'));
    ok(enSuPagina(p), 'CDU: al entrar llega a dispositivos.html (aunque pidiera volver a Personal y permisos)');
    ok((await p.$('#ca-base') === null || !(await visible(p, '#ca-base'))) && !p.__acciones.includes('PADRON_CAJA') && !(await p.evaluate(() => Object.keys(localStorage))).some(k => /padron|fichas|movs/.test(k)),
       'CDU: entra sin «Preparando este equipo» (consulta al servidor): la base del personal no baja a su teléfono');
    ok(/^DIEGO PERMISOS DE PRUEBA · Permisos de dispositivos electrónicos$/.test(await texto(p, '#hola')), 'CDU: arriba, su nombre y su perfil');
    await p.waitForFunction(() => /Número del carnet/.test(document.getElementById('pa-q').placeholder), null, { timeout: 8000 });
    ok(/leer el carnet/.test(await texto(p, '#pa-intro')), 'CDU: busca por «Número del carnet o nombre» y la caseta los ve «al leer el carnet»');
    ok(await p.$('#b-pa-imp') === null && await p.$('#v-pa-imp') === null && (await p.$$('main .card:not([hidden])')).length === 2 && await visible(p, '#b-pass') && await visible(p, '#b-salir'),
       'CDU: sólo la tarjeta de permisos (sin «Cargar permisos desde Excel»), «Cambiar mi contraseña» y «Salir»');
    ok(await sinScrollLateral(p), 'CDU: a 390 px, sin moverse de lado');

    // Buscar por el nombre y abrir: sus permisos con sus fotos
    await buscar(p, 'villarreal');
    const ops = await p.$$eval('#pa-lista .pa-op', l => l.map(x => x.textContent.replace(/\s+/g, ' ').trim()));
    ok(ops.length === 1 && /^AVBA-0287/.test(ops[0]) && /RAMIRO ESTEBAN VILLARREAL DUARTE/.test(ops[0]), 'CDU: busca por el nombre mientras escribe: ' + ops.join(' / '));
    await p.click('#pa-lista .pa-op');
    await p.waitForSelector('#pa-persona:not([hidden]):not(.cargando)');
    ok(await texto(p, '#pa-carnet') === 'AVBA-0287' && await texto(p, '#pa-nombre') === 'RAMIRO ESTEBAN VILLARREAL DUARTE' && await cuantos(p) === 3 && !(await visible(p, '#pa-fuera')), 'CDU: abre a RAMIRO con sus 3 permisos (de todos los tipos)');
    const pm = x => `#pa-permisos .pa-pm[data-pm="${x.id}"]`, pmCel = pm(cel);
    ok(await p.$(pmCel + ' [data-quitar-pa]') !== null && await p.$(pm(herr) + ' [data-quitar-pa]') === null && await p.$(pm(moch) + ' [data-quitar-pa]') === null, 'CDU: el celular trae «Quitar»; la herramienta y la mochila no (no son dispositivos electrónicos)');
    await p.waitForFunction(s => [...document.querySelectorAll(s + ' .pa-mini img')].length === 2 && [...document.querySelectorAll(s + ' .pa-mini img')].every(i => i.complete && i.naturalWidth > 0),
                            pmCel, { timeout: 8000 }).catch(() => {});
    const minis = await p.$$eval(pmCel + ' .pa-mini img', l => l.map(i => i.naturalWidth > 0));
    ok(minis.length === 2 && minis.every(Boolean), 'CDU: ve las dos fotos del permiso (el equipo y el pase), en chico');
    const enGrande = async sel => {
      await p.click(sel);
      await p.waitForSelector('#pa-visor:not([hidden])');
      await p.waitForFunction(() => { const i = document.getElementById('pa-visor-img'); return i.complete && i.naturalWidth > 0; }, null, { timeout: 8000 }).catch(() => {});
      return (await p.$eval('#pa-visor-img', i => i.naturalWidth > 0)) ? texto(p, '#pa-visor-tx') : '';
    };
    ok(/^Foto del equipo · Celular$/.test(await enGrande(pmCel + ' .pa-mini[data-equipo="1"]')), 'CDU: tocar la foto del equipo la abre en grande');
    await p.click('#pa-visor-cerrar');
    ok(!(await visible(p, '#pa-visor')), '…y «Cerrar» la quita');
    const pase = await enGrande(pmCel + ' .pa-mini[data-equipo="0"]');
    await p.keyboard.press('Escape');
    ok(/^Foto del pase o resguardo · Celular$/.test(pase) && !(await visible(p, '#pa-visor')) && await texto(p, '#pa-carnet') === 'AVBA-0287', 'CDU: …también la del pase; Esc la cierra y RAMIRO sigue abierto');

    // Dar un permiso (sólo los tipos electrónicos)
    await p.click('#pa-nuevo');
    const tipos = await p.$$eval('#pa-tipos input', l => l.map(i => i.value));
    const ancho = p.viewportSize(), salidos = [];
    for (const w of [320, 360, 375, 390, 412]) {
      await p.setViewportSize({ width: w, height: ancho.height }); await p.waitForTimeout(120);
      if (!(await p.$$eval('#pa-tipos label', l => l.every(x => x.scrollWidth <= x.clientWidth + 1)))) salidos.push(w);
    }
    await p.setViewportSize(ancho);
    ok(!salidos.length, 'CDU: en un teléfono de 320 a 412 px ningún tipo de equipo («Computadora o tablet») se sale de su cuadro' + (salidos.length ? ': se sale en ' + salidos.join(', ') : ''));
    ok(tipos.join() === 'CELULAR,COMPUTADORA,RADIO,OTRO', 'CDU: «¿Qué equipo es?»: celular, computadora o tablet, radio u otro dispositivo electrónico (ni herramienta ni mochila): ' + tipos.join());
    ok(/lo quitas con «Quitar»/.test(await texto(p, '#pa-nota')) && !/primeras/.test(await texto(p, '#pa-nota')), 'CDU: la nota dice que si se equivoca lo quita con «Quitar» (no «en las primeras 18 horas», como al auxiliar)');
    await p.click('#pa-tipos label:has(input[value="COMPUTADORA"])');
    await p.fill('#pa-detalle', 'LAPTOP DELL LATITUDE 5420 SERIE 7XK2Q53');
    await p.fill('#pa-vigencia', EN_SEIS_MESES);
    await p.setInputFiles('#pa-foto-equipo', { name: 'equipo.jpg', mimeType: 'image/jpeg', buffer: JPG });
    await p.waitForSelector('#pa-previa-equipo:not([hidden])', { timeout: 8000 });
    ok(await sinScrollLateral(p), 'CDU: a 390 px, el formulario sin moverse de lado');
    await p.click('#pa-guardar');
    await conPermisos(p, 4);
    ok(/Permiso de computadora o tablet guardado para el ID 00287\. La caseta lo ve en menos de un minuto/.test(await texto(p, '#toast')), 'CDU: lo guarda: ' + await texto(p, '#toast'));
    const idLap = sql('ca_prueba_cdu', "SELECT id FROM personal_permisos WHERE detalle LIKE 'LAPTOP DELL%'");
    const lap = await texto(p, pm({ id: idLap }));
    ok(/Computadora o tablet/.test(lap) && /DIEGO PERMISOS DE PRUEBA \(permisos de dispositivos\)/.test(lap) && lap.includes('Vigente hasta el ' + dmy(EN_SEIS_MESES)) && /Quitar$/.test(lap) && await p.$(pm({ id: idLap }) + ' .pa-mini[data-equipo="1"]') !== null,
       'CDU: el permiso dice quién lo dio «(permisos de dispositivos)» y hasta cuándo, con la foto del equipo y su «Quitar»');
    ok(sql('ca_prueba_cdu', "SELECT CONCAT_WS('|', clave, tipos, origen, usuario, vigencia) FROM personal_permisos WHERE detalle LIKE 'LAPTOP DELL%'") === '287|COMPUTADORA|dispositivos|disp.cdu|' + EN_SEIS_MESES, 'CDU: en la base, a su nombre (origen «dispositivos»)');

    // «Otro» que es herramienta: el servidor no lo acepta y el formulario dice por qué
    await p.click('#pa-nuevo');
    await p.click('#pa-tipos label:has(input[value="OTRO"])');
    await p.click('#pa-guardar');
    ok(/Para «Otro dispositivo electrónico» escribe qué es/.test(await texto(p, '#pa-err')) && await visible(p, '#pa-err'), 'CDU: «Otro» sin decir qué es, no: ' + await texto(p, '#pa-err'));
    await p.fill('#pa-detalle', 'TALADRO MAKITA HP1630');
    await p.click('#pa-guardar');
    await p.waitForFunction(() => /parece herramienta/.test(document.getElementById('pa-err').textContent) && !document.getElementById('pa-err').hidden, null, { timeout: 8000 }).catch(() => {});
    ok(/«TALADRO MAKITA HP1630» parece herramienta, material o una mochila: esta cuenta sólo da permisos de dispositivos electrónicos/.test(await texto(p, '#pa-err')) && await cuantos(p) === 4 &&
       sql('ca_prueba_cdu', "SELECT COUNT(*) FROM personal_permisos WHERE detalle LIKE 'TALADRO%'") === '0', 'CDU: …ni un «Otro» que es herramienta: lo dice en el formulario y no se guarda');
    await p.click('#pa-cancelar');

    // Quitar el celular que dio Administración
    p.__dialogos.length = 0; p.__cancelar = true;
    await p.click(pmCel + ' [data-quitar-pa]');
    ok(p.__dialogos.length === 1 && await cuantos(p) === 4 && sql('ca_prueba_cdu', `SELECT activo FROM personal_permisos WHERE id=${cel.id}`) === '1', 'CDU: «Quitar» pregunta antes; si dice que no, el permiso se queda');
    p.__dialogos.length = 0; p.__cancelar = false;
    await p.click(pmCel + ' [data-quitar-pa]');
    await conPermisos(p, 3);
    ok(p.__dialogos.some(t => /¿Quitar el permiso de «Celular» de RAMIRO ESTEBAN VILLARREAL DUARTE \(AVBA-0287\)\?/.test(t)) && await p.$(pmCel) === null &&
       sql('ca_prueba_cdu', `SELECT CONCAT_WS('|', activo, quitado_por) FROM personal_permisos WHERE id=${cel.id}`) === '0|DIEGO PERMISOS DE PRUEBA',
       'CDU: quita el celular que dio Administración (pregunta con qué y de quién; queda en el historial con su nombre)');

    // Con un número, Enter abre ese carnet exacto (no otro que lo contiene)
    ok(await conEnter(p, '2870') === 'AVBA-2870' && /NORMA ISELA/.test(await texto(p, '#pa-nombre')) && /Todavía no tiene permisos/.test(await texto(p, '#pa-permisos')), 'CDU: «2870» y Enter abre el AVBA-2870');
    await p.click('#pa-otra');
    await buscar(p, '287');
    const ops287 = await p.$$eval('#pa-lista .pa-op', l => l.map(x => x.querySelector('b').textContent));
    ok(ops287.join() === 'AVBA-0287,AVBA-2870', 'CDU: «287» enseña los dos (el exacto primero): ' + ops287.join());
    const exactos = [await conEnter(p, '287'), await conEnter(p, '0287'), await conEnter(p, 'AVBA-0287'), await conEnter(p, 'avba 287')];
    ok(exactos.every(x => x === 'AVBA-0287'), 'CDU: …y Enter abre el exacto (AVBA-0287), no el AVBA-2870; también con sus ceros o sus letras: ' + exactos.join());
    ok(await conEnter(p, '4455') === '' && /Nadie en la base del personal con «4455»/.test(await texto(p, '#pa-lista')) && await p.$('#pa-lista .pa-op') === null, 'CDU: un carnet que no está en la base y Enter: no abre nada («Nadie en la base del personal…»)');

    // Otra persona: por el nombre, un radio y quitárselo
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
    await conPermisos(p, 1);
    ok(sql('ca_prueba_cdu', "SELECT CONCAT_WS('|', clave, origen, usuario) FROM personal_permisos WHERE detalle LIKE 'RADIO MOTOROLA%'") === '1|dispositivos|disp.cdu', 'CDU: le da un radio a AVBA-0001');
    ok(await sinScrollLateral(p), 'CDU: a 390 px, con la persona abierta, sin moverse de lado');
    p.__dialogos.length = 0;
    await p.click('#pa-permisos [data-quitar-pa]');
    await p.waitForFunction(() => /Todavía no tiene permisos/.test(document.getElementById('pa-permisos').textContent), null, { timeout: 8000 });
    ok(p.__dialogos.some(t => /¿Quitar el permiso de «Radio» de JOEL ARMANDO CASTRO PEÑA \(AVBA-0001\)\?/.test(t)) && sql('ca_prueba_cdu', "SELECT activo FROM personal_permisos WHERE detalle LIKE 'RADIO MOTOROLA%'") === '0', 'CDU: …y se lo quita');

    // Las otras páginas lo regresan a la suya
    const van = {};
    const visitar = async pag => {
      await p.goto(CDU + pag);
      await p.waitForFunction(() => /\/dispositivos\.html$/.test(location.pathname) || !!document.querySelector('#sin-permiso:not([hidden])'), null, { timeout: 8000 }).catch(() => {});
      return van[pag] = enSuPagina(p) ? 'dispositivos.html' : (await visible(p, '#sin-permiso')) ? 'sin permiso' : 'SE QUEDÓ';
    };
    for (const pag of ['index.html', 'personal.html', 'tablero.html', 'accesos.html', 'cargar-base.html', 'login.html'])
      ok(await visitar(pag) === 'dispositivos.html', 'CDU: ' + pag + ' → ' + van[pag]);
    ok(await visitar('cuentas.html?x=1') === 'sin permiso' && !(await visible(p, '#f-cuenta')), 'CDU: cuentas.html → ' + van['cuentas.html?x=1']);
    // …y las demás de la planta (se leen de su carpeta: una nueva se revisa sola). registro.html es pública: el personal de AVBA se registra
    // con su enlace, sin cuenta
    const demas = fs.readdirSync(path.join(__dirname, '../../..')).filter(f => /\.html$/.test(f) && !(f in van) && !['dispositivos.html', 'cuentas.html', 'registro.html'].includes(f));
    for (const pag of demas) await visitar(pag);
    const seQuedo = demas.filter(f => van[f] === 'SE QUEDÓ');
    ok(demas.length >= 10 && !seQuedo.length, 'CDU: las otras ' + demas.length + ' páginas de la planta tampoco son para él: ' + demas.map(f => f.replace('.html', '') + (van[f] === 'dispositivos.html' ? ' → la suya' : ' (sin permiso)')).join(', ') +
       (seQuedo.length ? ' — SE QUEDÓ EN: ' + seQuedo.join(', ') : ''));
    // (descansos.html, que CDU no usa, le pregunta al servidor antes de decir que no: el servidor lo rechaza)
    const pedidas = [...new Set(p.__acciones)].filter(a => a !== 'DESCANSOS_LISTAR'), fueraLista = pedidas.filter(a => !PERMITIDAS.includes(a));
    ok(['LOGIN', 'SESION', 'PERMISOS_PERSONA', 'PERMISO_AGREGAR', 'PERMISO_QUITAR'].every(a => pedidas.includes(a)) && !fueraLista.length,
       'CDU: cada petición de sus páginas está en su lista blanca (' + pedidas.join(', ') + ')' + (fueraLista.length ? ' — FUERA: ' + fueraLista.join(', ') : ''));
    ok(p.__descargas.length > 0 && p.__descargas.every(t => t === 'permiso_foto'), 'CDU: de descargar.php sólo pide fotos de permisos');

    // La contraseña y «Salir»
    await p.goto(CDU + 'dispositivos.html');
    await p.waitForSelector('#todo:not([hidden])');
    await p.click('#b-pass');
    await p.fill('#p-actual', PASS); await p.fill('#p-nueva', PASS + 'x'); await p.fill('#p-nueva2', PASS + 'y');
    await p.click('#b-pass-ok');
    await p.waitForSelector('#msg-pass:not([hidden])');
    ok(/no coinciden/.test(await texto(p, '#msg-pass')) && (await api(CDU, '', 'LOGIN', { usuario: 'disp.cdu', password: PASS })).status === 'success', 'CDU: si las dos contraseñas nuevas no coinciden, no la cambia');
    await p.fill('#p-actual', PASS); await p.fill('#p-nueva', PASS + 'x'); await p.fill('#p-nueva2', PASS + 'x');
    await p.click('#b-pass-ok');
    await p.waitForFunction(() => /cambiada/i.test(document.getElementById('msg-pass').textContent), null, { timeout: 8000 }).catch(() => {});
    ok(/Contraseña cambiada/.test(await texto(p, '#msg-pass')), 'CDU: cambia su contraseña: ' + await texto(p, '#msg-pass'));
    ok((await api(CDU, '', 'LOGIN', { usuario: 'disp.cdu', password: PASS })).status === 'error' && (await api(CDU, '', 'LOGIN', { usuario: 'disp.cdu', password: PASS + 'x' })).status === 'success', 'CDU: …entra con la nueva y ya no con la de antes');
    const tok = await p.evaluate(() => (JSON.parse(localStorage.getItem('ca_cdu_sesion') || 'null') || {}).token || '');
    await Promise.all([p.waitForURL(/login\.html/, { timeout: 8000 }), p.click('#b-salir')]);
    ok(tok !== '' && await p.evaluate(() => localStorage.getItem('ca_cdu_sesion')) === null && (await api(CDU, tok, 'SESION')).codigo === 'SIN_SESION', 'CDU: «Salir» cierra su sesión (en el teléfono y en el servidor)');
    await p.goto(CDU + 'dispositivos.html');
    await p.waitForURL(/login\.html\?volver=dispositivos\.html/, { timeout: 8000 }).catch(() => {});
    ok(/login\.html\?volver=dispositivos\.html/.test(p.url()), 'CDU: sin sesión, su página pide iniciar sesión');
    await ctx.close();

    // ══ 3) Su página es sólo suya: el administrador de la planta da los permisos desde Personal y permisos; los demás, a lo suyo ══
    for (const [usuario, rol, va] of [['planta', 'PLANTA', 'personal.html'], ['cliente', 'CLIENTE', 'tablero.html'], ['medico', 'MEDICO', 'medico.html']]) {
      ctx = await contexto(b, ['ca_cdu_sesion', { token: 'tok-' + usuario, rol, usuario, nombre: usuario.toUpperCase() }]);
      p = vigilar(await ctx.newPage());
      await p.goto(CDU + 'dispositivos.html');
      await p.waitForURL(new RegExp('/' + va.replace('.', '\\.')), { timeout: 8000 }).catch(() => {});
      ok(p.url().includes('/' + va), 'CDU: ' + rol + ' en dispositivos.html → ' + new URL(p.url()).pathname.split('/').pop());
      await ctx.close();
    }

    // ══ 4) La vista previa de Administración («Ver como el de permisos de dispositivos») sólo ve ══
    ctx = await contexto(b, ['ca_cdu_sesion', { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' }]);
    p = vigilar(await ctx.newPage());
    await p.goto(CDU + 'perfiles.html');
    await p.waitForSelector('.perfil[data-rol="DISPOSITIVOS"]', { timeout: 8000 });
    ok(/📱/.test(await texto(p, '.perfil[data-rol="DISPOSITIVOS"]')) && /Ver como el de permisos de dispositivos/.test(await texto(p, 'button[data-ver="DISPOSITIVOS"]')),
       'CDU perfiles.html: el perfil con 📱 y «Ver como el de permisos de dispositivos»');
    await Promise.all([p.waitForNavigation(), p.click('button[data-ver="DISPOSITIVOS"]')]);
    await p.waitForSelector('#todo:not([hidden])');
    ok(/dispositivos\.html$/.test(new URL(p.url()).pathname) && /VISTA PREVIA/.test(await texto(p, '#vp-etiqueta')) && await p.isHidden('#b-pass'), 'CDU: la vista previa abre su página (sin «Cambiar mi contraseña»)');
    ok(/así ve el sistema DIEGO PERMISOS DE PRUEBA \(disp\.cdu\)/.test(await texto(p, '#vp-panel')), 'CDU vista previa: el aviso dice de quién es');
    await p.click('#vp-boton');                                              // (se cierra: la primera página lo trae abierto)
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
    await buscar(p, 'villarreal');
    await p.click('#pa-lista .pa-op');
    await p.waitForFunction(() => document.getElementById('pa-carnet').textContent === 'AVBA-0287' && !document.getElementById('pa-persona').classList.contains('cargando'), null, { timeout: 8000 });
    await p.click(pm({ id: idLap }) + ' [data-quitar-pa]');
    await p.waitForFunction(() => /Vista previa/.test(document.getElementById('toast').textContent), null, { timeout: 8000 }).catch(() => {});
    ok(/Vista previa/.test(await texto(p, '#toast')) && sql('ca_prueba_cdu', `SELECT activo FROM personal_permisos WHERE id=${idLap}`) === '1', 'CDU vista previa: «Quitar» tampoco quita nada');
    await ctx.close();

    // ══ 5) Administración la desactiva: lo que haga la manda al inicio de sesión y ya no entra ══
    ({ ctx, p } = await entrar(b, CDU, 'disp.cdu', PASS + 'x'));
    ok(enSuPagina(p), 'CDU: entra con su contraseña nueva');
    const id = +sql('ca_prueba_cdu', "SELECT id FROM usuarios WHERE usuario='disp.cdu'");
    const r = await api(CDU, 'tok-admin', 'CUENTA_EDITAR', { id, activo: 0 });
    await p.fill('#pa-q', 'castro');
    await p.waitForURL(/login\.html\?volver=dispositivos\.html/, { timeout: 8000 }).catch(() => {});
    await p.waitForSelector('#f-login:not([hidden])', { timeout: 8000 }).catch(() => {});
    ok(r.status === 'success' && /login\.html\?volver=dispositivos\.html/.test(p.url()) && await p.evaluate(() => localStorage.getItem('ca_cdu_sesion')) === null, 'CDU: desactivada, al buscar la manda al inicio de sesión (sin sesión en el teléfono)');
    await p.fill('#usuario', 'disp.cdu'); await p.fill('#password', PASS + 'x');
    await p.click('#b-login');
    await p.waitForSelector('#err-login:not([hidden])', { timeout: 8000 }).catch(() => {});
    ok(/login\.html/.test(p.url()) && /Usuario o contraseña incorrectos/.test(await texto(p, '#err-login')), 'CDU: …y ya no entra: ' + await texto(p, '#err-login'));
    await ctx.close();
  } finally {
    await b.close();
  }
  console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
