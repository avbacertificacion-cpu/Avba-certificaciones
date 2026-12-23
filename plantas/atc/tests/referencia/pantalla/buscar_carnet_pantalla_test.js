// «BUSCAR POR NOMBRE» en la impresión individual de los carnets y los QR (js/buscar-carnet.js; Personal::coincidencias). Pedido
// del usuario (15/12/2026): «En la impresión de los QRs necesito que la impresión individual también haga una búsqueda por nombre,
// que cuando se esté escribiendo un nombre aparezcan las coincidencias». Contra las dos plantas (plantas.sh), con personas
// inventadas:
//  · El servidor (buscar en CARNETS_INGRESO, QR_ETIQUETAS y CARNETS_AVBA): todas las palabras, a medias y en cualquier orden, sin
//    acentos ni Ñ; el número del carnet («347», «0347», «AVBA-0347»); hasta 20 con el total; cada perfil sólo entre quienes puede
//    imprimir (los carnets de ingreso sin el QR propio de AVBA; Nómina, sólo su personal; el guardia, nada); ATC con sus IDs; la
//    vista previa (como el auxiliar) también busca.
//  · La pantalla: carnets.html (la planta), qr.html (Administración y Nómina; CDU y ATC) y carnet-avba.html (Nómina): mientras se
//    escribe salen las coincidencias; tocar una (o ↓ y Enter) agrega su número a la lista y su nombre queda abajo con «×»; Enter
//    nunca manda el formulario; «Ya está en la lista»; sin coincidencias lo dice; con muchas, «Y N más»; «Preparar» imprime a los
//    elegidos; en un teléfono de 390 px nada se sale de lado.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const path = require('path');
const B = 'http://localhost:8796/';
const ATC = B + 'controlaccesos/', CDU = B + 'controlaccesos-cdu/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = (bd, q) => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${bd} -e "${q}"`).toString().trim();
const cdu = q => sql('ca_prueba_cdu', q), atc = q => sql('ca_prueba', q);
const texto = async (p, sel) => ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const post = async (raiz, accion, tok, payload = {}, h = {}) => {
  const r = await fetch(raiz + 'api/index.php', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, tok ? { Authorization: 'Bearer ' + tok } : {}, h), body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json().catch(() => ({})), { http: r.status });
};
const ADMIN = { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION DE PRUEBA' };
const PLANTA = { token: 'tok-planta', rol: 'PLANTA', usuario: 'planta', nombre: 'ADMINISTRADOR DE PLANTA' };
const NOMINA = { token: 'tok-nomina', rol: 'NOMINA', usuario: 'nomina', nombre: 'NOMINA DE PRUEBA' };
const lista = r => (r.personas || []).map(x => x.codigo + ' ' + x.nombre).join(' | ');
async function pagina(b, raiz, s, ancho = 1200, alto = 900) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: alto }, timezoneId: 'America/Mexico_City', deviceScaleFactor: 1 });
  const clave = raiz === CDU ? 'ca_cdu_sesion' : 'ca_sesion';
  if (s) await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, [clave, s]);
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => d.accept());
  return p;
}
const opciones = p => p.$$eval('.bc-op', l => l.map(b => b.textContent.replace(/\s+/g, ' ').trim()));
async function buscar(p, t, n) {                     // escribe y espera las coincidencias (n: cuántas; sin n, el mensaje)
  await p.fill('.bc-q', t);
  if (n == null) await p.waitForFunction(() => { const l = document.querySelector('.bc-lista'); return !l.hidden && l.querySelector('.bc-msg') && !/Buscando/.test(l.textContent); });
  else await p.waitForFunction(n => document.querySelectorAll('.bc-op').length === n, n);
}

(async () => {
  const b = await chromium.launch();
  try {
    // ── La gente: la base de CDU (con acento, con Ñ, con un ID del sistema y 23 «ANA LOTE …») y una colaboradora de AVBA ──
    const gente = [
      ['1', '00001', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'GE VERNOVA'],
      ['2', '00002', 'LUCÍA FERNANDA OCHOA MIRELES', 'GE VERNOVA'],
      ['347', '00347', 'JOEL ARMANDO CASTRO PEÑA', 'BISSA'],
      ['1001', '01001', 'NORMA ISELA TREVIÑO GARZA', 'EMERSON VALVULAS'],
      ['1002', '01002', 'RAMIRO VILLA DUARTE', 'EMERSON VALVULAS'],
      ['10001', '10001', 'OSCAR ULISES MENDOZA RIVAS', 'BISSA'],
    ];
    for (let i = 0; i < 23; i++) gente.push([String(2001 + i), '0' + (2001 + i), 'ANA LOTE ' + String.fromCharCode(65 + i) + ' DE PRUEBA', 'BISSA']);
    cdu('INSERT INTO personal (clave, codigo, nombre, empresa, cargo, creado, actualizado, actualizado_por) VALUES ' +
        gente.map(g => `('${g[0]}', '${g[1]}', '${g[2]}', '${g[3]}', 'AYUDANTE', NOW(), NOW(), 'PRUEBA')`).join(', '));
    await post(CDU, 'ASIS_PLANTAS', 'tok-nomina');
    const PL = (await post(CDU, 'ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'CDU' })).id;
    const teo = await post(CDU, 'ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { nombre: 'TEODORO ISAIAS VALDEZ ROJAS', puesto: 'Control de acceso', planta_id: PL });
    ok(teo.status === 'success' && cdu(`SELECT clave FROM asis_credenciales WHERE colaborador_id = ${+teo.id} AND vigente = 1 AND origen = 'propia'`) === '90001',
       'preparado: 29 personas en la base de CDU y TEODORO, colaborador de AVBA con su QR propio (90001)');
    atc("INSERT INTO personal (clave, codigo, nombre, empresa, cargo, creado, actualizado, actualizado_por) VALUES ('287', '00287', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'CONSTRUCTORA DEL NORTE', 'AYUDANTE', NOW(), NOW(), 'PRUEBA')");

    // ── El servidor: los carnets de ingreso (CDU) ──
    let r = await post(CDU, 'CARNETS_INGRESO', 'tok-planta', { buscar: 'villa' });
    ok(r.status === 'success' && lista(r) === 'AVBA-0001 RAMIRO ESTEBAN VILLARREAL DUARTE | AVBA-1002 RAMIRO VILLA DUARTE' && r.total === 2 && r.personas[0].empresa === 'GE VERNOVA',
       'carnets de ingreso: «villa» → los 2 RAMIRO, con el número de su carnet y su empresa: ' + lista(r));
    r = await post(CDU, 'CARNETS_INGRESO', 'tok-planta', { buscar: 'duar rami' });
    ok(r.total === 2, 'a medias y en cualquier orden («duar rami»): los 2');
    r = await post(CDU, 'CARNETS_INGRESO', 'tok-planta', { buscar: 'villa esteban' });
    ok(lista(r) === 'AVBA-0001 RAMIRO ESTEBAN VILLARREAL DUARTE', 'todas las palabras tienen que estar («villa esteban»): sólo uno');
    r = await post(CDU, 'CARNETS_INGRESO', 'tok-planta', { buscar: 'lucia ochoa' });
    ok(lista(r) === 'AVBA-0002 LUCÍA FERNANDA OCHOA MIRELES', 'sin acentos («lucia» encuentra a LUCÍA) y el nombre como está en la base');
    const pena = await post(CDU, 'CARNETS_INGRESO', 'tok-planta', { buscar: 'castro pena' }), pena2 = await post(CDU, 'CARNETS_INGRESO', 'tok-planta', { buscar: 'Peña' });
    ok(lista(pena) === 'AVBA-0347 JOEL ARMANDO CASTRO PEÑA' && lista(pena2) === lista(pena), 'la Ñ: «pena» y «Peña» encuentran a JOEL ARMANDO CASTRO PEÑA');
    const num = [];
    for (const t of ['347', '0347', 'AVBA-0347', 'avba 347']) num.push(lista(await post(CDU, 'CARNETS_INGRESO', 'tok-planta', { buscar: t })));
    ok(num.every(x => x === 'AVBA-0347 JOEL ARMANDO CASTRO PEÑA'), 'por el número del carnet: «347», «0347», «AVBA-0347» y «avba 347»');
    r = await post(CDU, 'CARNETS_INGRESO', 'tok-planta', { buscar: 'oscar' });
    ok(lista(r) === '10001 OSCAR ULISES MENDOZA RIVAS', 'un ID del sistema, tal cual (10001)');
    r = await post(CDU, 'CARNETS_INGRESO', 'tok-planta', { buscar: 'teodoro' });
    ok(r.status === 'success' && r.total === 0, 'el personal de AVBA con su QR propio no sale (su carnet es el verde)');
    r = await post(CDU, 'CARNETS_INGRESO', 'tok-planta', { buscar: 'lote' });
    ok(r.personas.length === 20 && r.total === 23 && r.personas[0].nombre === 'ANA LOTE A DE PRUEBA', 'con muchas: las primeras 20 (por nombre) y el total (23)');
    r = await post(CDU, 'CARNETS_INGRESO', 'tok-planta', { buscar: '  ' });
    ok(r.status === 'success' && r.total === 0 && r.personas.length === 0, 'sin nada escrito: nada');
    r = await post(CDU, 'CARNETS_INGRESO', 'tok-punto1', { buscar: 'villa' });
    ok(r.status === 'error' && !r.personas, 'el guardia no busca aquí (no imprime carnets)');
    await post(CDU, 'CUENTA_CREAR', 'tok-admin', { usuario: 'aux.busca', nombre: 'MARIELA AUXILIAR DE PRUEBA', rol: 'AUXILIAR', password: 'clave-auxiliar-1' });
    const AUX = (await post(CDU, 'LOGIN', '', { usuario: 'aux.busca', password: 'clave-auxiliar-1' })).token;
    r = await post(CDU, 'CARNETS_INGRESO', AUX, { buscar: 'villa' });
    ok(r.status === 'success' && r.total === 2, 'el auxiliar sí (imprime los carnets de ingreso)');
    r = await post(CDU, 'CARNETS_INGRESO', 'tok-admin', { buscar: 'villa' }, { 'X-Vista-Previa': 'rol:AUXILIAR' });
    ok(r.status === 'success' && r.total === 2, 'la vista previa (como el auxiliar) también busca');
    r = await post(ATC, 'CARNETS_INGRESO', 'tok-admin', { buscar: 'villa' });
    ok(r.status === 'error' && /ATC/.test(r.message), 'ATC: no hay carnets de ingreso — ' + r.message);

    // ── El servidor: las etiquetas QR (qr.html) y el carnet del personal de AVBA (carnet-avba.html) ──
    r = await post(CDU, 'QR_ETIQUETAS', 'tok-admin', { buscar: 'villa' });
    ok(lista(r) === 'AVBA-0001 RAMIRO ESTEBAN VILLARREAL DUARTE | AVBA-1002 RAMIRO VILLA DUARTE', 'QR (Administración): «villa» → los 2 RAMIRO');
    r = await post(CDU, 'QR_ETIQUETAS', 'tok-admin', { buscar: 'teodoro' });
    ok(lista(r) === '90001 TEODORO ISAIAS VALDEZ ROJAS', 'QR (Administración): también el QR de AVBA (90001)');
    r = await post(CDU, 'QR_ETIQUETAS', 'tok-nomina', { buscar: 'villa' });
    ok(r.status === 'success' && r.total === 0, 'QR (Nómina): nadie de la base del cliente');
    r = await post(CDU, 'QR_ETIQUETAS', 'tok-nomina', { buscar: 'teo valdez' });
    ok(lista(r) === '90001 TEODORO ISAIAS VALDEZ ROJAS', 'QR (Nómina): sólo su personal (TEODORO, 90001)');
    r = await post(CDU, 'QR_ETIQUETAS', 'tok-punto1', { buscar: 'villa' });
    ok(r.status === 'error' && !r.personas, 'QR: el guardia no');
    r = await post(ATC, 'QR_ETIQUETAS', 'tok-admin', { buscar: 'villarreal' });
    ok(lista(r) === '00287 RAMIRO ESTEBAN VILLARREAL DUARTE', 'QR en ATC: con su ID como está en la base (00287)');
    r = await post(CDU, 'CARNETS_AVBA', 'tok-nomina', { buscar: 'valdez' });
    ok(lista(r) === '90001 TEODORO ISAIAS VALDEZ ROJAS' && /CONTROL DE ACCESO/i.test(r.personas[0].empresa) && /CDU/.test(r.personas[0].empresa),
       'carnet de AVBA (Nómina): su QR, su nombre y su puesto con su planta — ' + (r.personas[0] || {}).empresa);
    r = await post(CDU, 'CARNETS_AVBA', 'tok-nomina', { buscar: 'villa' });
    ok(r.status === 'success' && r.total === 0, 'carnet de AVBA: nadie de la base del cliente');
    r = await post(ATC, 'CARNETS_AVBA', 'tok-nomina', { buscar: 'villa' });
    ok(r.status === 'error', 'carnet de AVBA en ATC: no hay (su personal usa la credencial del cliente)');

    // ── La pantalla: «Uno o unos carnets» de carnets.html (la planta) ──
    let p = await pagina(b, CDU, PLANTA);
    await p.goto(CDU + 'carnets.html');
    await p.waitForSelector('#controles:not([hidden])');
    ok(await p.isHidden('.bc-q'), 'el buscador sale sólo con «Uno o unos carnets»');
    await p.check('#opciones input[value=ids]');
    await p.waitForSelector('.bc-q', { state: 'visible' });
    ok(/búscalos por su nombre/.test(await texto(p, '#opciones .opcion.sel')) && /Buscar por nombre/.test(await texto(p, '.bc')) && /O escribe sus números/.test(await texto(p, '.bc')),
       '«Uno o unos carnets · búscalos por su nombre…»: «🔎 Buscar por nombre» y abajo «O escribe sus números»');
    await p.type('.bc-q', 'v');
    await p.waitForTimeout(450);
    ok(await p.isHidden('.bc-lista'), 'con una letra todavía no busca');
    await buscar(p, 'villa', 2);
    let ops = await opciones(p);
    ok(/^AVBA-0001\s*RAMIRO ESTEBAN VILLARREAL DUARTE\s*GE VERNOVA$/.test(ops[0]) && /^AVBA-1002\s*RAMIRO VILLA DUARTE\s*EMERSON VALVULAS$/.test(ops[1]),
       'mientras se escribe salen las coincidencias (número, nombre y empresa): ' + ops.join(' | '));
    await p.click('.bc-op[data-i="1"]');
    ok(await p.inputValue('#ids') === 'AVBA-1002' && /AVBA-1002 · RAMIRO VILLA DUARTE/.test(await texto(p, '.bc-elegidos')) && /✓ Agregado: RAMIRO VILLA DUARTE \(AVBA-1002\)/.test(await texto(p, '.bc-aviso')),
       'tocarla agrega su número a la lista y su nombre queda en «En la lista»');
    ok(await p.inputValue('.bc-q') === '' && await p.isHidden('.bc-lista') && await p.evaluate(() => document.activeElement === document.querySelector('.bc-q')),
       'el buscador queda limpio y listo para la siguiente');
    ok(await p.isChecked('#opciones input[value=ids]'), 'la opción sigue elegida (tocar dentro no la cambia)');
    await buscar(p, 'lucia', 1);
    await p.press('.bc-q', 'Enter');
    ok(await p.inputValue('#ids') === 'AVBA-1002, AVBA-0002' && (await texto(p, '#estado')) === '' && (await p.$$('#vista .hoja')).length === 0,
       'Enter con una sola coincidencia la agrega y NO manda el formulario');
    await buscar(p, 'villa', 2);
    ops = await opciones(p);
    ok(/Ya está en la lista/.test(ops[1]) && !/Ya está/.test(ops[0]), 'quien ya está en la lista lo dice («✓ Ya está en la lista»)');
    await p.press('.bc-q', 'ArrowDown');
    ok(await p.getAttribute('.bc-op[data-i="0"]', 'aria-selected') === 'true' && /-op0$/.test(await p.getAttribute('.bc-q', 'aria-activedescendant')), '↓ marca la primera');
    await p.press('.bc-q', 'Enter');
    ok(await p.inputValue('#ids') === 'AVBA-1002, AVBA-0002, AVBA-0001', '↓ y Enter: la agrega');
    await p.click('.bc-chip[data-codigo="AVBA-0002"] button');
    ok(await p.inputValue('#ids') === 'AVBA-1002, AVBA-0001' && !/LUC/.test(await texto(p, '.bc-elegidos')) && /En la lista \(2\)/.test(await texto(p, '.bc-elegidos')),
       '«×» la quita de la lista');
    await p.fill('#ids', 'AVBA-1002');
    ok(!/RAMIRO ESTEBAN/.test(await texto(p, '.bc-elegidos')) && /RAMIRO VILLA DUARTE/.test(await texto(p, '.bc-elegidos')), 'si se borra a mano de la lista, su nombre también se va');
    await p.fill('#ids', 'AVBA-1002, AVBA-0001');
    await buscar(p, 'zzzz');
    ok(/Nadie con ese nombre en la base del personal/.test(await texto(p, '.bc-lista')), 'sin coincidencias: lo dice');
    await buscar(p, 'avba-0347', 1);
    ok(/AVBA-0347\s*JOEL ARMANDO CASTRO PEÑA/.test((await opciones(p))[0]), 'también por el número del carnet');
    await buscar(p, 'lote', 20);
    ok(/Y 3 más: escribe más de su nombre/.test(await texto(p, '.bc-lista')), 'con muchas: 20 y «Y 3 más: escribe más de su nombre»');
    await p.press('.bc-q', 'Escape');
    ok(await p.isHidden('.bc-lista'), 'Esc cierra las coincidencias');
    await p.fill('.bc-q', '');
    await p.click('#b-preparar');
    await p.waitForFunction(() => !document.getElementById('b-preparar').disabled && /listos?|Nadie|No hay/.test(document.getElementById('estado').textContent));
    const car = await p.$$eval('#vista .hoja[data-cara=frente] .c', l => l.map(c => c.dataset.carnet).join(','));
    ok(car === 'AVBA-0001,AVBA-1002' && /2 carnets listos/.test(await texto(p, '#estado')), '«Preparar los carnets»: los 2 elegidos — ' + car);
    await p.context().close();

    // En un teléfono de 390 px: el buscador y sus coincidencias caben (nada se sale de lado)
    p = await pagina(b, CDU, PLANTA, 390, 844);
    await p.goto(CDU + 'carnets.html');
    await p.waitForSelector('#controles:not([hidden])');
    await p.check('#opciones input[value=ids]');
    await buscar(p, 'ramiro', 2);
    await p.click('.bc-op[data-i="0"]');
    await buscar(p, 'ramiro', 2);
    const fs16 = await p.$eval('.bc-q', e => getComputedStyle(e).fontSize);
    const ancho = await p.evaluate(() => document.documentElement.scrollWidth);
    ok(ancho <= 390 && fs16 === '16px', `teléfono de 390 px: nada se sale de lado (${ancho} px) y la letra del buscador es de 16 px (el iPhone no agranda la página)`);
    await p.$eval('.bc', e => e.scrollIntoView({ block: 'start' }));
    await p.screenshot({ path: path.join(__dirname, 'buscar_carnet_telefono.png') });
    await p.context().close();

    // ── qr.html: Administración (CDU) y Nómina (sólo su personal) ──
    p = await pagina(b, CDU, ADMIN);
    await p.goto(CDU + 'qr.html');
    await p.check('#opciones input[value=ids]');
    await buscar(p, 'teo', 1);
    ok(/^90001\s*TEODORO ISAIAS VALDEZ ROJAS/.test((await opciones(p))[0]), 'qr.html (Administración): «teo» → 90001 TEODORO');
    await p.click('.bc-op[data-i="0"]');
    await buscar(p, 'norma', 1);
    await p.press('.bc-q', 'Enter');
    ok(await p.inputValue('#ids') === '90001, AVBA-1001', 'qr.html: los dos en «Unos IDs» (90001, AVBA-1001)');
    await p.click('#b-preparar');
    await p.waitForFunction(() => /etiquetas? listas?/.test(document.getElementById('estado').textContent));
    const etq = await p.$$eval('#hoja .etq', l => l.map(e => e.dataset.qr).join(','));
    ok(etq === 'AVBA-1001,90001', 'qr.html: la hoja con sus 2 etiquetas — ' + etq);
    await p.context().close();
    p = await pagina(b, CDU, NOMINA);
    await p.goto(CDU + 'qr.html');
    await p.check('#opciones input[value=ids]');
    await buscar(p, 'villa');
    ok(/Nadie de tu personal con ese nombre/.test(await texto(p, '.bc-lista')), 'qr.html (Nómina): nadie de la base del cliente — «Nadie de tu personal con ese nombre.»');
    await buscar(p, 'valdez rojas', 1);
    await p.click('.bc-op[data-i="0"]');
    ok(await p.inputValue('#ids') === '90001', 'qr.html (Nómina): su personal sí (90001)');
    await p.context().close();

    // ── carnet-avba.html (Nómina) ──
    p = await pagina(b, CDU, NOMINA);
    await p.goto(CDU + 'carnet-avba.html');
    await p.waitForSelector('#controles:not([hidden])');
    await p.check('#opciones input[value=ids]');
    await buscar(p, 'teodoro', 1);
    ops = await opciones(p);
    ok(/^90001\s*TEODORO ISAIAS VALDEZ ROJAS\s*CONTROL DE ACCESO · CDU$/i.test(ops[0]), 'carnet-avba.html: su QR, su nombre y su puesto con su planta — ' + ops[0]);
    await p.click('.bc-op[data-i="0"]');
    await p.click('#b-preparar');
    await p.waitForFunction(() => /listos?/.test(document.getElementById('estado').textContent) && !document.getElementById('b-preparar').disabled);
    ok(await p.inputValue('#ids') === '90001' && /1 carnet listo/.test(await texto(p, '#estado')), 'carnet-avba.html: «Preparar» arma el suyo');
    await p.context().close();

    // ── qr.html en ATC: con su ID como está en la base ──
    p = await pagina(b, ATC, ADMIN);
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
