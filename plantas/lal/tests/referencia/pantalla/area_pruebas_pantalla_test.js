// EL ÁREA DE PRUEBAS (cuidado 63). Pedido del usuario (29/12/2026): «Genérame un área de pruebas para que el cliente revise cómo se suben los documento y
// se validan». Lo que no se puede romper:
//  1) Está aparte: en la planta de verdad no hace nada, no vacía una base que no es suya, no toca su configuración ni sale en su menú, y su QR no
//     abre la caseta de la planta.  2) Sin la clave del enlace no se entra.  3) El recorrido: lo vencido no se recibe, lo de otra persona se
//     rechaza y la empresa ve el motivo, lo correcto se aprueba y la caseta la deja pasar.  4) No sale ningún correo.  5) «Empezar de nuevo» borra lo
//     que se subió.  6) Trae sola lo que se publica en la planta.  Con el código de verdad (plantas.sh). Todo inventado.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs'), crypto = require('crypto');
const D = '/tmp/ca-plantas', LAL = D + '/controlaccesos-lal', AREA = D + '/pruebas/controlaccesos-laguna', U = 'http://localhost:8796/', A = U + 'pruebas/controlaccesos-laguna/', BASE = 'ca_prueba_area';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = (q, b = BASE) => execSync('mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ' + b, { input: q }).toString().trim();
const php = t => { try { return execSync('php', { input: '<?php ' + t, cwd: '/tmp' }).toString().trim(); } catch (e) { return 'ERROR ' + e.stdout + e.stderr; } };
const h = t => crypto.createHash('sha256').update(t).digest('hex'), CL = 'clave-del-cliente-1', AV = 'clave-de-avba-2';
const pedir = async (accion, mas = {}, base = A) => { const r = await fetch(base + 'area.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accion, llave: CL, ...mas }) }); return { http: r.status, ...(await r.json()) }; };
const espera = ms => new Promise(r => setTimeout(r, ms));
/** La primera vez con cada empresa sale el aviso de privacidad (cuidado 66): lo lee, marca la casilla y entra */
const acepta = async p => { await p.waitForSelector('#c-privacidad:not([hidden])'); const t = await p.textContent('#c-privacidad'); await p.check('#priv-ok'); await p.click('#b-priv'); await p.waitForSelector('[data-dtab]'); return t; };
const COPIAR = `define('DB_NAME', 'x'); require '${LAL}/api/AreaPruebas.php'; try { echo AreaPruebas::copiar('${LAL}', '%s'); } catch (Throwable $e) { echo 'NO: ' . $e->getMessage(); }`;
const copiar = a => php(COPIAR.replace('%s', a));
const huella = () => execSync(`cd ${LAL} && find . -type f -not -path './vendor/*' -exec md5sum {} + | sort | md5sum`).toString();

(async () => {
  /* ── Se arma ── */
  execSync(`rm -rf ${D}/pruebas && mkdir -p ${AREA}/config ${AREA}/uploads/accesos`);
  execSync(process.env.MYSQL_ROOT || 'mysql -uroot', { input: `DROP DATABASE IF EXISTS ${BASE}; CREATE DATABASE ${BASE} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; GRANT ALL ON ${BASE}.* TO 'prueba'@'127.0.0.1'; FLUSH PRIVILEGES;` });
  const cfg = `<?php
define('DB_HOST','127.0.0.1');define('DB_NAME','${BASE}');define('DB_USER','prueba');define('DB_PASS','prueba');define('CLAVE_INSTALACION','');define('TOKEN_TTL',43200);
define('SITE_URL','${A.slice(0, -1)}');define('UPLOAD_DIR',__DIR__.'/../uploads/');define('AREA_PRUEBAS',true);define('AREA_ORIGEN','${LAL}');
define('AREA_LLAVE','${h(CL)}');define('AREA_LLAVE_AVBA','${h(AV)}');define('AREA_SECRETO','un-secreto-local-de-mas-de-treinta-y-dos-letras');define('SIN_CORREO',true);
define('CORREO_HOST','127.0.0.1');define('CORREO_PORT',2599);define('CORREO_USUARIO','x@prueba-demo.com');define('CORREO_CLAVE','x');
date_default_timezone_set('America/Mexico_City');`;
  fs.writeFileSync(AREA + '/config/config.php', cfg);
  const antes = huella();
  ok(/^NO/.test(copiar(D + '/pruebas/otra')) && !fs.existsSync(D + '/pruebas/otra') && /^NO/.test(copiar(LAL)), 'sólo se copia a su carpeta: nunca sobre la planta ni a otro lado');
  const n = copiar(AREA);
  ok(+n > 100 && fs.readFileSync(AREA + '/config/config.php', 'utf8') === cfg, `se copia el código de la planta (${n} archivos) sin tocar la configuración del área`);
  ok(huella() === antes, 'la planta queda igual, archivo por archivo');
  ok(copiar(AREA) === '0', 'copiarlo otra vez no cambia nada');
  const js = fs.readFileSync(AREA + '/js/planta.js', 'utf8'), rg = JSON.parse(fs.readFileSync(AREA + '/api/plantas/laguna.json', 'utf8'));
  ok(js.includes("clave: 'laguna'") && js.includes('area-tira') && rg.tarjeta.qr.carnet.prefijo === 'PRU' && !JSON.stringify(rg.tarjeta).includes('VLAL'), 'tiene su propia clave y sus propias letras (PRU-0001)');
  const real = JSON.parse(fs.readFileSync(LAL + '/api/plantas/lal.json', 'utf8')).tarjeta.qr.patron;
  ok(!new RegExp(real, 'i').test('PRU-0001') && new RegExp(real, 'i').test('LAL-0001') && new RegExp(rg.tarjeta.qr.patron, 'i').test('PRU-0001'), 'un QR del área no abre la caseta de la planta');
  ok(fs.readFileSync(AREA + '/.htaccess', 'utf8').includes('noindex') && fs.readFileSync(AREA + '/vendor/autoload.php', 'utf8').length < 300, 'no sale en buscadores y usa las librerías de la planta');

  /* ── En la planta de verdad no hace nada ── */
  const enLal = await pedir('EMPEZAR', {}, U + 'controlaccesos-lal/');
  ok(enLal.http === 404, 'en la planta de verdad, area.php contesta que no hay área');
  const cuentas = sql('SELECT COUNT(*) FROM usuarios', 'ca_prueba_lal');
  const intento = php(cfg.replace(/<\?php/, '').replace(BASE, 'ca_prueba_lal').replace(/__DIR__\.'\/\.\.\/uploads\/'/, `'${LAL}/uploads/'`) + `
    foreach (['helpers','Auth','ControlAccesos','Personal','Correo','ReportesMedico','Gemini','Documental','BaseEmpresas','AreaPruebas'] as $x) require_once '${AREA}/api/' . $x . '.php';
    $p = Database::conexion(); $a = new AreaPruebas($p, new Auth($p)); echo json_encode($a->empezar(), JSON_UNESCAPED_UNICODE);`);
  ok(/no es del área/.test(intento) && sql('SELECT COUNT(*) FROM usuarios', 'ca_prueba_lal') === cuentas && +cuentas > 0, 'aunque la configuración apunte por error a la base de la planta, no se vacía nada');

  /* ── La clave ── */
  ok((await pedir('ESTADO', { llave: 'otra' })).http === 403 && (await pedir('ESTADO', { llave: '' })).http === 403 && (await fetch(A + 'area.php')).status === 405, 'sin la clave del enlace no se entra');
  ok((await pedir('ESTADO')).preparada === false && (await pedir('ENTRAR', { papel: 'empresa' })).status === 'error', 'antes de prepararse no deja entrar');
  let r = await pedir('EMPEZAR'); const e0 = await pedir('ESTADO');
  ok(r.status === 'success' && e0.personas.length === 4 && e0.personas.filter(p => p.entra).length === 1 && e0.por_revisar === 2 && e0.en_medico === 2, 'se prepara: 4 personas (1 puede entrar); 2 documentos esperan a AVBA y 2 al servicio médico');
  ok((await pedir('ENTRAR', { papel: 'admin' })).status === 'error' && (await pedir('ENTRAR', { papel: 'admin', llave: AV })).rol === 'ADMIN' && e0.avba === false, 'Administración, sólo con el enlace de AVBA');
  const ej = async (tipo, caso) => pedir('EJEMPLO', { tipo_id: +sql(`SELECT id FROM doc_tipos WHERE nombre LIKE '${tipo}%'`), persona_id: +sql("SELECT id FROM doc_personas WHERE nombre LIKE 'LUCIA%'"), caso });
  const ine = await ej('INE', 'bien'), jpg = Buffer.from(ine.hojas[0].jpg, 'base64');
  ok(ine.hojas.length === 2 && jpg[0] === 0xff && jpg.length > 20000 && ine.vence > '2027', 'la identificación de ejemplo trae frente y reverso, en foto');

  const gr = await pedir('EJEMPLO', { tipo_id: +sql("SELECT id FROM doc_tipos WHERE nombre = 'SUA'"), persona_id: 0, caso: 'grande' }), pdf = Buffer.from(gr.hojas[0].jpg, 'base64');
  ok(gr.hojas.length === 1 && /\.pdf$/.test(gr.hojas[0].nombre) && pdf.slice(0, 5).toString() === '%PDF-' && /trae 300 personas y sólo 4/.test(gr.texto), 'el SUA de 300 personas, en PDF: sólo 4 son de la planta');

  /* ── El recorrido, en la pantalla ── */
  const b = await chromium.launch(), err = [];
  const ctx = await b.newContext({ viewport: { width: 1280, height: 860 }, timezoneId: 'America/Mexico_City' }), p = await ctx.newPage(); p.setDefaultTimeout(12000);
  p.on('pageerror', x => err.push(p.url().split('/').pop() + ': ' + x.message)); p.on('console', m => { if (m.type() === 'error') err.push(p.url().split('/').pop() + ': ' + m.text()); }); p.on('dialog', d => d.accept());
  await p.goto(A + 'proveedor.html'); await p.waitForURL('**/area.html'); await p.waitForSelector('#f-login');
  ok(await p.locator('#f-entrar details').count() === 1, 'sin el enlace, cualquier página manda a la portada y pide el usuario y la contraseña (o la clave del enlace)');
  await p.goto('about:blank'); await p.goto(A + 'area.html#' + CL); await p.waitForSelector('#gente li');
  ok(!p.url().includes('#') && await p.isHidden('#c-avba') && await p.locator('#gente li').count() === 4, 'con el enlace se abre sola, y la clave no se queda en la dirección');
  await p.click('#m-documental'); await p.waitForURL('**/proveedor.html'); await acepta(p);
  const llaves = await p.evaluate(() => { const l = []; for (let i = 0; i < localStorage.length; i++) l.push(localStorage.key(i)); return l; });
  ok(llaves.length > 1 && llaves.every(k => k.startsWith('ca_laguna_')), 'lo del navegador queda aparte del de las plantas');
  const abrirLucia = async () => {
    await p.click('[data-dtab^=per]'); const f = p.locator('[data-abrir]', { hasText: 'LUCIA' }).first(); if (await f.getAttribute('aria-expanded') !== 'true') await f.click();
    await p.evaluate(() => [...document.querySelectorAll('.dreq button')].find(x => x.offsetParent && /subir/i.test(x.textContent) && /DC-3/i.test(x.closest('.dreq').textContent)).click()); await p.waitForSelector('#area-ej');
  };
  const usar = async caso => { await p.click(`#area-ej [data-caso=${caso}]`); await p.waitForFunction(() => !document.querySelector('#area-ej button[disabled]') && document.querySelectorAll('#dsub-hojas img').length === 1); };
  await abrirLucia(); await usar('vencido'); await p.click('#dsub-enviar'); await p.waitForSelector('#dsub-err:not([hidden])');
  ok(/ya venció/.test(await p.textContent('#dsub-err')) && await p.isHidden('#dsub-prog'), 'uno vencido: el sistema no lo recibe y dice por qué');
  await usar('otra'); await p.click('#dsub-enviar'); await p.waitForSelector('#dsub', { state: 'hidden' });
  ok(sql("SELECT d.estado FROM doc_documentos d JOIN doc_personas p ON p.id = d.persona_id WHERE p.nombre LIKE 'LUCIA%' ORDER BY d.id DESC LIMIT 1") === 'P', 'uno de otra persona se recibe y espera revisión');
  const papel = async (x, pag) => { await p.click(`#area-tira [data-papel=${x}]`); await p.waitForURL('**/' + pag); await p.waitForSelector(`#area-tira [data-papel=${x}][aria-pressed=true]`); };
  const revisarUltimo = async () => { await p.waitForSelector('#p-cola button'); await p.locator('#p-cola button', { hasText: 'Revisar' }).last().click(); await p.waitForSelector('#rev:not([hidden]) #rev-hojas img'); };
  await papel('avba', 'documental.html'); await revisarUltimo();
  ok(/LUCIA FERNANDA/.test(await p.textContent('#rev-quien')), 'AVBA lo abre con los datos de la persona a un lado');
  ok(await p.evaluate(() => [...['rev-x', 'rev-ant', 'rev-sig'].map(id => document.getElementById(id)), ...document.querySelectorAll('#area-tira button')].every(x => { const r = x.getBoundingClientRect(); return x.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); })), 'en la revisión se ven la franja y su barra: ninguna tapa los botones de la otra');
  await p.click('#rv-rechazar'); await p.fill('#rv-motivo', 'La constancia es de otra persona.'); await p.click('#rv-confirmar'); await espera(900);
  await papel('empresa', 'proveedor.html'); await p.waitForSelector('[data-dtab]');
  ok(/La constancia es de otra persona/.test(await p.textContent('body')), 'la empresa ve el motivo del rechazo');
  await abrirLucia(); await usar('bien'); await p.click('#dsub-enviar'); await p.waitForSelector('#dsub', { state: 'hidden' });
  await papel('avba', 'documental.html'); await revisarUltimo(); await p.click('#rv-aprobar'); await espera(1000);
  const e1 = await pedir('ESTADO');
  ok(e1.personas.find(x => /LUCIA/.test(x.nombre)).entra === true, 'aprobado el correcto, Lucía ya puede entrar');
  await papel('caseta', 'accesos.html'); await p.waitForSelector('#buscar-q'); await espera(1200);
  const ver = async q => { await p.fill('#buscar-q', q); await p.click('#buscar-form button[type=submit]'); await p.waitForSelector('#per-vered:not([hidden])'); await espera(700); const t = (await p.textContent('#per-vered')).replace(/\s+/g, ' '); return t; };
  const v1 = await ver('PRU-0002'), dentro = /tiene todo|puede entrar/i.test(v1);
  ok(dentro && !/falta/i.test(v1), 'la caseta la deja pasar: «' + v1.trim().slice(0, 70) + '»');

  // La cámara de prueba: el lector de verdad «ve» el QR de quien se toca, sin cámara
  const lee = async (sel, n) => { await p.locator(sel, { hasText: n }).click(); await p.waitForFunction(() => { const x = document.querySelector('#lqr .lqr-panel'); return x && !x.hidden; }, null, { timeout: 15000 }); const t = (await p.textContent('#lqr .lqr-panel')).replace(/\s+/g, ' '); await p.waitForFunction(() => { const x = document.querySelector('#lqr .lqr-panel'); return !x || x.hidden; }, null, { timeout: 15000 }); return t; };
  await p.goto(A + 'accesos.html'); await p.waitForSelector('#area-cam button'); await espera(1200); const k1 = await lee('#area-cam button', 'LUCIA'), k2 = await lee('#area-cam-b button', 'BRENDA');
  ok(/ENTRADA REGISTRADA/.test(k1) && /LUCIA/.test(k1), 'con la cámara de prueba, Lucía pasa en verde: ' + k1.slice(0, 60));
  ok(/NO AUTORIZADO/.test(k2) && /FALTA/.test(k2) && sql("SELECT COUNT(*) FROM accesos_registros") === '1', 'y Brenda, a quien le faltan documentos, no entra ni se registra: ' + k2.slice(0, 60));
  await p.goto(A + 'accesos.html');

  /* ── Sin correos ── */
  const tok = (await pedir('ENTRAR', { papel: 'planta' })).token;
  const inv = await (await fetch(A + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: 'DOC_INVITAR', payload: { correo: 'alguien@prueba-demo.com', empresa: 'Soldaduras Ejemplo Dos' } }) })).json();
  ok(inv.enviado === false && /no sale ningún correo/.test(inv.message) && !!inv.usuario && sql("SELECT COUNT(*) FROM correos_envios WHERE resultado = 'enviado'") === '0', 'invitar a una empresa enseña su acceso, pero no sale ningún correo');

  /* ── En un teléfono, nada se sale de lado ── */
  const m = await b.newContext({ viewport: { width: 360, height: 760 }, isMobile: true, hasTouch: true, storageState: await ctx.storageState() }), q = await m.newPage();
  for (const [x, pag] of [['', 'area.html'], ['empresa', 'proveedor.html'], ['avba', 'documental.html'], ['planta', 'index.html'], ['caseta', 'accesos.html']]) {
    await q.goto(A + 'area.html'); await q.waitForSelector('#gente li'); if (x) { await q.click(`.mosaico[data-papel=${x}]`); await q.waitForURL('**/' + pag); await q.waitForSelector('#area-tira'); await espera(700); }
    const w = await q.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); ok(w <= 0, `en un teléfono, ${pag} cabe a lo ancho (${w})`);
  }

  /* ── Empezar de nuevo ── */
  const hojas = () => +execSync(`find ${AREA}/uploads -name '*.jpg' | wc -l`).toString(), h1 = hojas();
  await p.goto(A + 'area.html'); await p.waitForSelector('#gente li'); await p.click('#b-nuevo'); await p.waitForFunction(() => document.querySelector('#todo').hidden); await p.waitForSelector('#gente li:visible');
  const e2 = await pedir('ESTADO');
  ok(e2.personas.filter(x => x.entra).length === 1 && e2.por_revisar === 2 && e2.en_medico === 2 && sql("SELECT COUNT(*) FROM doc_empresas WHERE nombre LIKE 'Soldaduras%'") === '0' && sql("SELECT COUNT(*) FROM usuarios WHERE usuario NOT LIKE 'prueba.%'") === '0', '«Empezar de nuevo» deja las empresas del principio y borra las cuentas que se crearon');
  ok(h1 > hojas() && fs.existsSync(AREA + '/uploads/accesos/.htaccess'), 'también borra los archivos que se subieron, y la carpeta sigue cerrada');
  const vive = await fetch(A + 'api/index.php?action=DOC_EMPRESAS', { headers: { Authorization: 'Bearer ' + tok } });
  ok(vive.status === 200, 'quien estaba dentro sigue dentro');
  const hace = (k, d) => sql(`UPDATE ca_ajustes SET valor = DATE_SUB(NOW(), INTERVAL ${d} DAY) WHERE clave = '${k}'`), vence = async () => (await pedir('ESTADO')).vencida;
  hace('area_creada', 8); const v8 = await vence(); await pedir('ENTRAR', { papel: 'planta' }); const vu = await vence(); hace('area_uso', 8); const vs = await vence(); await pedir('ENTRAR', { papel: 'planta' }); hace('area_creada', 31);
  ok(v8 === true && vu === false && vs === true && await vence() === true, 'empieza de nuevo a los 7 días sin que nadie entre, o al mes de armada (la portada lo hace sola)');

  /* ── Trae lo que se publica ── */
  const pub = x => fs.writeFileSync(LAL + '/publicado.json', JSON.stringify({ planta: 'lal', huella: x })), lg = fs.readFileSync(LAL + '/login.html', 'utf8');
  fs.writeFileSync(LAL + '/login.html', lg + '<!-- nuevo -->'); pub('en camino'); const a1 = await pedir('ESTADO'); pub('huella-2'); const a2 = await pedir('ESTADO'), a3 = await pedir('ESTADO');
  ok(!a1.actualizada && a2.actualizada === true && !a3.actualizada && fs.readFileSync(AREA + '/login.html', 'utf8').endsWith('<!-- nuevo -->'), 'lo que se publica en la planta llega solo al área, y nunca a media publicación');
  // Si la versión nueva trae otro copiar(), el de antes la copió con sus reglas: a la siguiente se vuelve a copiar con las nuevas, y ahí se queda
  const ap = fs.readFileSync(LAL + '/api/AreaPruebas.php', 'utf8'); fs.writeFileSync(LAL + '/api/AreaPruebas.php', ap.replace("$sin = ['gemini.html', 'prueba.html'];", "$sin = ['gemini.html', 'prueba.html', 'medico.html'];")); pub('v3');
  const b1 = await pedir('ESTADO'), queda = fs.existsSync(AREA + '/medico.html'); await espera(2500); const b2 = await pedir('ESTADO'), ya = !fs.existsSync(AREA + '/medico.html'); await espera(2500); const b3 = await pedir('ESTADO');
  ok(b1.actualizada === true && queda && ya && b2.status === 'success' && !b3.actualizada, 'si cambian las reglas de copiado, se aplican solas a la siguiente vez'); fs.writeFileSync(LAL + '/api/AreaPruebas.php', ap);
  fs.writeFileSync(LAL + '/login.html', lg); fs.unlinkSync(LAL + '/publicado.json');
  ok(fs.readFileSync(AREA + '/config/config.php', 'utf8') === cfg, 'su configuración sigue intacta');

  const c2 = await b.newContext(), z = await c2.newPage(); await z.goto(U + 'controlaccesos-lal/area.html'); await z.waitForURL('**/login.html');
  ok(await z.locator('#area-tira').count() === 0, 'en la planta de verdad, area.html manda al inicio de sesión y no hay franja');
  ok(!err.length, 'sin errores en las páginas' + (err.length ? ': ' + [...new Set(err)].slice(0, 5).join(' | ') : ''));
  await b.close(); execSync(`rm -rf ${D}/pruebas`);
  console.log(fallas ? `\n${fallas} FALLARON` : '\nEL ÁREA DE PRUEBAS, BIEN'); process.exit(fallas ? 1 : 0);
})().catch(e => { console.log('FALLA ' + e.message); process.exit(1); });
