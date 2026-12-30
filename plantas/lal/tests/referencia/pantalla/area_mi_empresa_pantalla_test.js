// EL ÁREA DE PRUEBAS, con la empresa del cliente y el acceso por correo (cuidado 63). Pedido del usuario (29/12/2026): «El cliente deberá poder crear una empresa y subir la
// documentación que le corresponda. Y de ahí comenzar toda la validación… desde administrador debe existir la opción de ingresar un correo para enviarle el usuario y la contraseña
// de la prueba… la empresa puede ir agregando más personas… Todas las demás entran excepto la que no esté dada de alta».
//  1) Administración, en la planta de verdad, manda el acceso: llega un correo con usuario y contraseña, y ahí se queda.  2) Con ellos se entra; con otros no, y no se puede adivinar.
//  3) El cliente crea su empresa, registra a dos personas y sube lo suyo; AVBA lo valida y las dos pasan por la caseta.  4) Agrega a otra: ésa no pasa y las demás sí.
//  5) El Gemini de la planta se presta sólo si Administración lo enciende.  6) «Empezar de nuevo» no quita los accesos.  Con un correo y un Gemini de prueba. Todo inventado.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs'), crypto = require('crypto');
const D = '/tmp/ca-plantas', LAL = D + '/controlaccesos-lal', AREA = D + '/pruebas/controlaccesos-laguna', U = 'http://localhost:8796/', L = U + 'controlaccesos-lal/', A = U + 'pruebas/controlaccesos-laguna/', BASE = 'ca_prueba_area', CONFIG = LAL + '/config/config.php';
const PUERTO_SMTP = 2547, PUERTO_G = 8796 + 5, CORREO = 'invitada@prueba-demo.com';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = (q, b = BASE) => execSync('mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ' + b, { input: q }).toString().trim();
const h = t => crypto.createHash('sha256').update(t).digest('hex'), espera = ms => new Promise(r => setTimeout(r, ms));
const pedir = async (accion, mas = {}) => { const r = await fetch(A + 'area.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accion, llave: 'clave-del-cliente-1', ...mas }) }); return { http: r.status, ...(await r.json()) }; };
/** La primera vez con cada empresa sale el aviso de privacidad (cuidado 66): lo lee, marca la casilla y entra */
const acepta = async p => { await p.waitForSelector('#c-privacidad:not([hidden])'); const t = await p.textContent('#c-privacidad'); await p.check('#priv-ok'); await p.click('#b-priv'); await p.waitForSelector('[data-dtab]'); return t; };
const api = async (accion, tok, payload = {}, base = L) => { const r = await fetch(base + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) }); return { http: r.status, ...(await r.json()) }; };
const CAP = process.env.CA_CAPTURAS, foto = async (p, n) => { if (CAP) await p.screenshot({ path: `${CAP}/${n}.png`, fullPage: true }); };
const cabe = p => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

(async () => {
  const { smtpFalso } = await import('./smtp_falso.mjs'), { geminiFalso } = await import('./gemini_falso.mjs');
  const orig = fs.readFileSync(CONFIG, 'utf8');
  execSync(`rm -rf ${D}/pruebas && mkdir -p ${AREA}/config ${AREA}/uploads/accesos`);
  execSync(process.env.MYSQL_ROOT || 'mysql -uroot', { input: `DROP DATABASE IF EXISTS ${BASE}; CREATE DATABASE ${BASE} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; GRANT ALL ON ${BASE}.* TO 'prueba'@'127.0.0.1'; FLUSH PRIVILEGES;` });
  ok((await api('AREA_ACCESOS', 'tok-admin')).status === 'error', 'sin un área instalada, la planta no ofrece nada');
  fs.writeFileSync(AREA + '/config/config.php', `<?php
define('DB_HOST','127.0.0.1');define('DB_NAME','${BASE}');define('DB_USER','prueba');define('DB_PASS','prueba');define('CLAVE_INSTALACION','');define('TOKEN_TTL',43200);
define('SITE_URL','${A.slice(0, -1)}');define('UPLOAD_DIR',__DIR__.'/../uploads/');define('AREA_PRUEBAS',true);define('AREA_ORIGEN','${LAL}');
define('AREA_LLAVE','${h('clave-del-cliente-1')}');define('AREA_LLAVE_AVBA','${h('clave-de-avba-2')}');define('AREA_SECRETO','un-secreto-local-de-mas-de-treinta-y-dos-letras');define('SIN_CORREO',true);
define('MODO_PRUEBAS',true);define('GEMINI_URL','http://127.0.0.1:${PUERTO_G}');
date_default_timezone_set('America/Mexico_City');`);
  fs.writeFileSync(CONFIG, orig + `\ndefine('CORREO_HOST','127.0.0.1');define('CORREO_PORT',${PUERTO_SMTP});define('CORREO_CIFRADO','ninguna');define('CORREO_USUARIO','certificaciones@prueba-demo.com');define('CORREO_CLAVE','clave-smtp');define('GEMINI_URL','http://127.0.0.1:${PUERTO_G}');\n`);
  fs.writeFileSync(AREA + '/gemini.html', 'de una versión anterior');
  execSync('php', { input: `<?php define('DB_NAME', 'x'); require '${LAL}/api/AreaPruebas.php'; AreaPruebas::copiar('${LAL}', '${AREA}');`, cwd: '/tmp' });
  const sirve = execSync(`cd ${AREA} && grep -rilE 'gemini|inteligencia artificial' --include=*.html --include=*.js --include=*.css --include=*.txt . || true`).toString().trim();
  ok(sirve === '' && !fs.existsSync(AREA + '/gemini.html') && !fs.existsSync(AREA + '/prueba.html') && fs.existsSync(LAL + '/gemini.html') && /el sistema te dice al momento/.test(fs.readFileSync(AREA + '/js/documental.js', 'utf8')), 'nada de lo que sirve el área nombra a quien hace la lectura automática: ' + (sirve || 'bien'));
  const s = await smtpFalso({ puerto: PUERTO_SMTP }), g = await geminiFalso({ puerto: PUERTO_G }), b = await chromium.launch(), err = [], nombra = [];
  try {
    ok(/todavía no está lista/.test((await api('AREA_ACCESOS', 'tok-admin')).message), 'antes de abrirla por primera vez, lo dice y no escribe en una base que no tiene la señal del área');
    await pedir('EMPEZAR');

    /* ── 1) Administración manda el acceso desde la planta ── */
    const nueva = async (vp, sesion) => { const c = await b.newContext({ viewport: vp, timezoneId: 'America/Mexico_City' }); if (sesion) await c.addInitScript(x => localStorage.setItem('ca_lal_sesion', x), JSON.stringify(sesion)); const p = await c.newPage(); p.setDefaultTimeout(12000); p.dichos = [];
      p.on('pageerror', x => err.push(p.url().split('/').pop() + ': ' + x.message)); p.on('dialog', d => { p.dichos.push(d.message()); d.accept(); });
      // Lo que el área entrega a quien prueba (páginas, código y respuestas) no nombra a quien hace la lectura automática
      if (!sesion) p.on('response', async r => { if (r.url().startsWith(A) && /html|javascript|css|json/.test(r.headers()['content-type'] || '')) { const t = await r.text().catch(() => ''); if (/gemini|inteligencia artificial/i.test(t)) nombra.push(r.url().slice(A.length) + ': ' + t.match(/.{0,30}(gemini|inteligencia artificial).{0,30}/i)[0]); } }); return p; };
    const a = await nueva({ width: 1180, height: 900 }, { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' });
    await a.goto(L + 'index.html'); await a.waitForSelector('#m-prueba:not([hidden])'); await foto(a, 'mi-0-menu');
    await a.click('#m-prueba'); await a.waitForSelector('#f-inv'); await a.waitForSelector('#todo:not([hidden])');
    await a.fill('#correo', CORREO); await a.fill('#nombre', 'Energía Demo del Norte'); await a.click('#b-inv'); await a.waitForSelector('#listo:not([hidden])');
    const usuario = await a.textContent('#l-u'), clave = await a.textContent('#l-c'), m = s.mensajes[0] || { para: [], texto: '', html: '' };
    ok(s.mensajes.length === 1 && m.para.join() === CORREO && usuario === 'energia' && /^[a-z0-9]{4}-[a-z0-9]{4}-[a-z0-9]{4}$/.test(clave), 'escribe el correo y le llega: usuario «' + usuario + '»');
    ok(m.html.includes(usuario) && m.html.includes(clave) && m.html.includes(A) && m.texto.includes(clave) && /nada llega a la planta/.test(m.html), 'el correo trae su usuario, su contraseña y la dirección de la prueba');
    ok(/Todavía no entra/.test(await a.textContent('#accesos')) && !(await a.textContent('#accesos')).includes(clave) && !sql('SELECT CONCAT_WS(0x7C, asunto, items, resumen, error) FROM correos_envios', 'ca_prueba_lal').includes(clave) && sql('SELECT password_hash FROM area_accesos').startsWith('$2y$'), 'la contraseña no queda escrita en ningún lado');
    await foto(a, 'mi-1-acceso');
    ok((await api('AREA_INVITAR', 'tok-planta', { correo: 'x@prueba-demo.com', nombre: 'Otra' })).http === 403 && (await api('AREA_ACCESOS', 'tok-punto1')).http === 403, 'sólo Administración: ni la planta ni el guardia');
    ok(/correo válido/.test((await api('AREA_INVITAR', 'tok-admin', { correo: 'no-es-correo', nombre: 'Otra' })).message) && (await api('AREA_INVITAR', 'tok-admin', { correo: CORREO, nombre: 'Otra' })).codigo === 'YA_CORREO', 'un correo mal escrito no pasa; a uno que ya tiene acceso se le pregunta antes');

    /* ── 2) El cliente entra con su usuario ── */
    ok((await pedir('LOGIN', { usuario, password: 'otra-cosa-2222', llave: '' })).status === 'error' && (await pedir('LOGIN', { usuario: 'nadie', password: clave, llave: '' })).status === 'error' && (await pedir('ESTADO', { llave: 'a'.repeat(48) })).http === 403, 'con otra contraseña, otro usuario o una llave inventada no se entra');
    const p = await nueva({ width: 1280, height: 900 });
    await p.goto(A + 'area.html'); await p.waitForSelector('#f-login'); await foto(p, 'mi-2-entrar');
    await p.fill('#usuario', ' ' + usuario.toUpperCase() + ' '); await p.fill('#password', clave); await p.click('#b-login'); await p.waitForSelector('#empresas .emp');
    ok(await p.isHidden('#c-avba') && await p.isVisible('#f-empresa') && sql('SELECT entro IS NOT NULL FROM area_accesos') === '1', 'entra a la portada, sin lo que es sólo de AVBA');

    /* ── 3) Crea su empresa, registra a su gente y sube lo que le toca ── */
    await p.click('#b-empresa'); await p.waitForSelector('#e-err:not([hidden])'); await p.fill('#e-nombre', 'Montajes Ejemplo del Nazas, S.A. de C.V.'); await p.click('#b-empresa'); await p.waitForFunction(() => /Ya está la empresa/.test(document.querySelector('#e-err').textContent));
    ok(true, 'sin nombre, o con el de una que ya está, lo dice');
    await foto(p, 'mi-3-portada');
    await p.fill('#e-nombre', 'Soldaduras Demo del Desierto'); await p.click('#b-empresa'); await p.waitForURL('**/proveedor.html');
    const av = await acepta(p); ok(/Es una prueba: así se lo va a pedir la planta a cada empresa/.test(av) && /Leí el aviso de privacidad y lo acepto/.test(av), 'la primera vez que entra, también en la prueba: el aviso de privacidad con su casilla, y que ahí no compromete a nadie');
    await p.reload(); await p.waitForSelector('[data-dtab]'); ok(!(await p.isVisible('#c-privacidad')), 'y sólo esa vez');
    ok(/Soldaduras Demo del Desierto/i.test(await p.textContent('body')) && !/LUCIA/.test(await p.textContent('body')), 'crea su empresa y entra a su portal, vacío');
    const E = sql("SELECT id FROM doc_empresas WHERE nombre LIKE 'Soldaduras Demo%'"), tok = async (papel, emp = +E) => (await pedir('ENTRAR', { papel, empresa_id: emp })).token;
    const tipo = n => +sql(`SELECT id FROM doc_tipos WHERE nombre = '${n}' AND activo = 1`), persona = n => +sql(`SELECT id FROM doc_personas WHERE nombre LIKE '${n}%' AND empresa_id = ${E}`);
    ok(/Primero registra a tu personal/.test((await pedir('EJEMPLO', { tipo_id: tipo('SUA'), persona_id: 0, caso: 'bien', empresa_id: +E })).message), 'el SUA de ejemplo pide registrar antes a su gente');
    await p.click('[data-dtab^=per]'); await p.locator('button', { hasText: 'Registrar persona' }).last().click(); await p.waitForSelector('#dper-nombre, #dp-nombre');
    const campo = await p.evaluate(() => document.querySelector('#dper-nombre') ? '#dper-' : '#dp-');
    await p.fill(campo + 'nombre', 'Hugo Abel Ibarra Cantú'); await p.fill(campo + 'puesto', 'Soldador'); await p.locator('form:has(' + campo + 'nombre) button[type=submit]').click(); await p.waitForFunction(() => /HUGO ABEL/.test(document.body.textContent)); await espera(500);
    let te = await tok('empresa'); await api('DOC_PERSONA_GUARDAR', te, { nombre: 'Ana Laura Quiroz Peña', puesto: 'Ayudante' }, A);
    ok(persona('HUGO') > 0 && persona('ANA') > 0, 'registra a dos personas');
    await p.reload(); await p.click('[data-dtab=docs]');
    const subeEnPantalla = async (nom, caso) => { await p.locator('.dreq:visible', { hasText: nom }).locator('[data-subir]').first().click(); await p.waitForSelector('#area-ej'); await p.click(`#area-ej [data-caso=${caso}]`); await p.waitForFunction(() => !document.querySelector('#area-ej button[disabled]') && document.querySelector('#dsub-hojas [data-qh]')); await p.click('#dsub-enviar'); await p.waitForSelector('#dsub', { state: 'hidden' }); };
    await subeEnPantalla('SUA', 'grande'); await foto(p, 'mi-4-portal');
    // Lo demás, igual pero sin la pantalla: cada documento de ejemplo de SU empresa y de SU gente
    const sube = async (nom, per, caso = 'bien') => { const e = await pedir('EJEMPLO', { tipo_id: tipo(nom), persona_id: per, caso, empresa_id: +E }), uid = 'mia-' + crypto.randomBytes(8).toString('hex'); if (!e.hojas) throw new Error(nom + ': ' + e.message);
      const r = await api('DOC_SUBIR', te, { uid, tipo_id: tipo(nom), persona_id: per, archivos: e.hojas.length, ...(e.fecha ? { fecha: e.fecha } : {}), ...(e.vence ? { vence: e.vence } : {}) }, A); if (r.status !== 'success') throw new Error(nom + ': ' + r.message);
      for (const [i, x] of e.hojas.entries()) { const f = new FormData(); f.append('action', 'DOC_ARCHIVO'); f.append('uid', uid); f.append('n', String(i + 1)); f.append('archivo', new Blob([Buffer.from(x.jpg, 'base64'), crypto.randomBytes(6)], { type: /pdf$/.test(x.nombre) ? 'application/pdf' : 'image/jpeg' }), x.nombre); await fetch(A + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer ' + te }, body: f }); } };
    for (const n of ['REPSE', 'Carta responsiva']) await sube(n, 0); for (const q of ['HUGO', 'ANA']) for (const n of ['INE', 'Certificado médico', 'Antidoping', 'DC-3']) await sube(n, persona(q));
    ok(sql(`SELECT COUNT(*) FROM doc_documentos WHERE empresa_id = ${E} AND estado = 'P'`) === '11', 'sube los 3 de la empresa y los 4 de cada persona');
    const papel = async (x, pag) => { await p.click(`#area-tira [data-papel=${x}]`); await p.waitForURL('**/' + pag); await p.waitForSelector(`#area-tira [data-papel=${x}][aria-pressed=true]`); };
    // AVBA: el SUA en la pantalla, los demás igual
    await papel('avba', 'documental.html'); await p.waitForSelector('#cola .item'); await p.locator('#cola .item', { hasText: 'SUA' }).filter({ hasText: /Soldaduras/i }).click(); await p.waitForSelector('#rev-personal:not([hidden]) li');
    ok((await p.locator('#rev-personal li').count()) === 2 && /No está/.test(await p.textContent('#rev-personal')), 'AVBA ve a las dos personas junto al SUA y puede marcar quién no viene'); await foto(p, 'mi-5-revisar');
    await p.click('#rv-aprobar'); await espera(900);
    // Cada quien lo suyo (cuidado 67): los médicos, el servicio médico; los demás, AVBA
    const tr = await tok('avba'), tm = await tok('medico'), apruebaTodo = async () => { for (const x of sql(`SELECT d.id, t.nombre FROM doc_documentos d JOIN doc_tipos t ON t.id = d.tipo_id WHERE d.empresa_id = ${E} AND d.estado = 'P'`).split('\n').filter(Boolean)) { const [id, n] = x.split('\t'), r = await api('DOC_REVISAR', /médico|Antidoping/.test(n) ? tm : tr, { id: +id, accion: 'aprobar' }, A); if (r.status !== 'success') ok(false, 'aprobar ' + n + ': ' + r.message); } };
    const nm = sql(`SELECT d.id FROM doc_documentos d JOIN doc_tipos t ON t.id = d.tipo_id WHERE d.empresa_id = ${E} AND t.nombre = 'Antidoping' LIMIT 1`); ok(/sólo el servicio médico de Quantum/.test((await api('DOC_REVISAR', tr, { id: +nm, accion: 'aprobar' }, A)).message), 'AVBA no aprueba un antidoping');
    await apruebaTodo();
    let e = await pedir('ESTADO', { empresa_id: +E });
    ok(e.empresa_id === +E && e.personas.length === 2 && e.personas.every(x => x.entra), 'aprobado todo, las dos pueden entrar: ' + e.personas.map(x => x.nombre.split(' ')[0] + '=' + x.entra).join(' '));

    /* ── 4) Agrega a otra persona cuando el SUA ya está aprobado ── */
    await espera(1100); await api('DOC_PERSONA_GUARDAR', te, { nombre: 'Iván Tadeo Rentería Soto', puesto: 'Soldador' }, A); for (const n of ['INE', 'Certificado médico', 'Antidoping', 'DC-3']) await sube(n, persona('IVAN'));
    await apruebaTodo();
    e = await pedir('ESTADO', { empresa_id: +E }); const iv = e.personas.find(x => /IVAN/.test(x.nombre));
    ok(!iv.entra && iv.motivos.join() === 'EN REVISIÓN: SU NOMBRE EN SUA,EN REVISIÓN: SU NOMBRE EN CARTA RESPONSIVA' && e.personas.filter(x => x.entra).length === 2, 'con todo lo suyo aprobado, a la nueva le falta el SUA y la carta; las demás siguen entrando');
    await papel('caseta', 'accesos.html'); await p.waitForSelector('#area-cam button'); await espera(1200);
    ok(/hugo/i.test(await p.locator('#area-cam button').first().textContent()), 'en la caseta sale primero la gente de su empresa');
    const lee = async (sel, n) => { await p.locator(sel, { hasText: n }).click(); await p.waitForFunction(() => { const x = document.querySelector('#lqr .lqr-panel'); return x && !x.hidden; }, null, { timeout: 15000 }); const t = (await p.textContent('#lqr .lqr-panel')).replace(/\s+/g, ' '); await p.waitForFunction(() => { const x = document.querySelector('#lqr .lqr-panel'); return !x || x.hidden; }, null, { timeout: 15000 }); await espera(300); return t; };
    const k1 = await lee('#area-cam button', 'HUGO'), k2 = await lee('#area-cam-b button', 'IVAN'), k3 = await lee('#area-cam-b button', 'ANA');
    ok(/ENTRADA REGISTRADA/.test(k1) && /ENTRADA REGISTRADA/.test(k3) && /NO AUTORIZADO/.test(k2) && /SU NOMBRE EN SUA/.test(k2), 'en la caseta: las dos primeras en verde; la que se agregó, en rojo: ' + k2.slice(0, 90));
    await p.goto(A + 'accesos.html');
    await api('DOC_LISTA_MARCA', tr, { id: +sql(`SELECT id FROM doc_documentos WHERE empresa_id = ${E} AND estado = 'A' AND tipo_id = ${tipo('SUA')}`), persona_id: persona('IVAN'), si: -1 }, A);
    e = await pedir('ESTADO', { empresa_id: +E }); ok(/FALTA: SU NOMBRE EN SUA/.test(e.personas.find(x => /IVAN/.test(x.nombre)).motivos.join()) && e.personas.filter(x => x.entra).length === 2, 'AVBA la busca y marca «No está»: sólo ella no entra');
    // Sube un SUA nuevo (ya con ella) y su carta: entra
    await sube('SUA', 0, 'grande'); await sube('Carta responsiva', 0); await apruebaTodo();
    ok((await pedir('ESTADO', { empresa_id: +E })).personas.every(x => x.entra), 'con un SUA y una carta nuevos donde ya viene, entran las tres');
    await p.goto(A + 'area.html'); await p.waitForSelector('#gente li'); ok(/IVAN/.test(await p.textContent('#gente')) && (await p.locator('.emp[aria-pressed=true]').textContent()).includes('3 pueden entrar'), 'la portada se acuerda de con cuál empresa está probando'); await foto(p, 'mi-6-portada');
    await p.locator('.emp', { hasText: 'Montajes Ejemplo' }).click(); await p.waitForFunction(() => /LUCIA/.test(document.querySelector('#gente').textContent)); await p.click('#m-documental'); await p.waitForURL('**/proveedor.html'); await acepta(p);
    ok(/Montajes Ejemplo/i.test(await p.textContent('body')), 'y puede cambiar a la de ejemplo');

    /* ── 4 bis) Registra a una que subcontrató (cuidado 65): sin correo, y sale en la portada con quién la contrató ── */
    const sb = await api('DOC_SUB_AGREGAR', te, { empresa: 'Andamios Cerro Alto Demo', correo: 'contacto@cerroalto-demo.com' }, A);
    ok(sb.status === 'success' && sb.enviado !== true && /toca «Ver la guía» y elígela en la lista/.test(sb.message) && !/correo/.test(sb.message), 'su empresa registra a una subcontratada: «' + sb.message + '»');
    await p.goto(A + 'area.html'); await p.waitForSelector('#gente li'); ok(/Subcontratada por .+ · 0 de 3 documentos/.test(await p.locator('.emp', { hasText: 'Cerro Alto' }).textContent()), 'la portada la enseña con quién la subcontrató');
    await p.locator('.emp', { hasText: 'Montajes Ejemplo' }).click(); await p.waitForFunction(() => /LUCIA/.test(document.querySelector('#gente').textContent));

    /* ── 5) El Gemini de la planta, sólo si Administración lo enciende ── */
    ok((await api('AREA_IA', 'tok-admin', { activa: 1 })).status === 'error' && !(await pedir('ESTADO')).ia, 'sin clave en la planta no hay qué prestar');
    await api('DOC_IA_GUARDAR', 'tok-admin', { clave: g.clave });
    await a.reload(); await a.waitForSelector('#b-ia:not([disabled])'); ok(/Encender/.test(await a.textContent('#b-ia')) && !(await pedir('ESTADO')).ia, 'apagado mientras nadie lo encienda');
    await a.click('#b-ia'); await a.waitForFunction(() => /Encendida/.test(document.querySelector('#ia-tx').textContent));
    ok(a.dichos.some(x => /se cobra a tu cuenta/.test(x)) && (await pedir('ESTADO')).ia === true && !sql("SELECT valor FROM ca_ajustes WHERE clave = 'ia_clave'").includes(g.clave) && sql("SELECT valor FROM ca_ajustes WHERE clave = 'ia_tope'") === '100', 'al encenderlo avisa que se cobra; la clave viaja cifrada y con su propio límite');
    await p.goto(A + 'area.html'); await p.waitForSelector('#gente li'); ok(/ya leyó cada documento/.test(await p.textContent('#p-valida')) && /quién no viene/.test(await p.textContent('#p-falta')) && /en cuanto se sube/.test(await p.textContent('#ia-tx')), 'y la portada explica la validación con la lectura encendida');
    const { bien } = await import('./gemini_falso.mjs'); g.respuesta = bien({ que_es: 'SUA', titular: 'SOLDADURAS DEMO DEL DESIERTO', personas: [{ nombre: 'IBARRA CANTU HUGO ABEL' }, { nombre: 'QUIROZ PEÑA ANA LAURA' }, { nombre: 'PEREZ SOTO MARTIN' }] });
    await sube('SUA', 0); const uid = sql('SELECT uid FROM doc_documentos ORDER BY id DESC LIMIT 1'); te = await tok('empresa'); const r = await api('DOC_ANALIZAR', te, { uid }, A);
    ok(r.ia && r.ia.estado === 'ok' && r.personal.estan === 2 && r.personal.filas.find(x => /IVAN/.test(x.nombre)).e === 'no', 'y en la prueba el SUA se lee solo: aparecen 2 de 3 y dice quién falta');

    // Si la lectura falla, el error tampoco lo dice
    await sube('REPSE', 0); g.fallar = [500, 500, 500, 500, 500, 500, 500, 500]; const mal = await api('DOC_ANALIZAR', te, { uid: sql('SELECT uid FROM doc_documentos ORDER BY id DESC LIMIT 1') }, A); g.fallar = [];
    ok(mal.ia && mal.ia.estado === 'error' && /lo revisa una persona/.test(mal.ia.error) && !/gemini|google/i.test(JSON.stringify(mal)), 'si no se puede leer, lo dice sin nombrar a nadie: ' + JSON.stringify(mal).match(/No se pudo[^"]*/));
    // La ventana de subir, con la lectura encendida
    await p.reload(); await p.click('#m-documental'); await p.waitForURL('**/proveedor.html'); await p.click('[data-dtab=docs]'); await p.locator('.dreq:visible', { hasText: 'SUA' }).locator('[data-subir]').first().click(); await p.waitForSelector('#dsub-ia:not([hidden])');
    ok((await p.textContent('#dsub-ia')) === 'Al enviarlo, el sistema te dice al momento si algo no cuadra. Lo que haga falta lo revisa AVBA.', 'y al subir: «' + await p.textContent('#dsub-ia') + '»'); await foto(p, 'mi-7-subir'); await p.click('#dsub-no');
    // El modelo económico a veces reporta que la hoja «es de ejemplo»: en el área eso no cuenta, lo demás sí
    const leeIne = async m => { g.respuesta = bien({ es_lo_pedido: 'no', que_es: 'Identificación de ejemplo', titular: 'HUGO ABEL IBARRA CANTÚ', fecha_vencimiento: (new Date().getFullYear() + 2) + '-12-31', ...m }); await sube('INE', persona('HUGO')); return (await api('DOC_ANALIZAR', te, { uid: sql('SELECT uid FROM doc_documentos ORDER BY id DESC LIMIT 1') }, A)).ia || {}; };
    const i1 = await leeIne({ observaciones: ['El documento dice EJEMPLO, SIN VALIDEZ'] }); ok(i1.veredicto === 'bien' && !/ejemplo/i.test(JSON.stringify(i1.hallazgos)), 'la INE de ejemplo sale bien aunque la lectura diga que es de ejemplo: ' + i1.veredicto);
    const i2 = await leeIne({ titular: 'JULIO CÉSAR ZAMARRIPA ESCAMILLA', observaciones: ['La foto está rayada'] }), i3 = await leeIne({ que_es: 'Licencia de manejo' });
    ok(i2.veredicto === 'mal' && /ZAMARRIPA/.test(JSON.stringify(i2.hallazgos)) && /rayada/.test(JSON.stringify(i2.hallazgos)) && i3.veredicto === 'mal', 'la de otra persona, o una licencia, sigue saliendo mal');
    ok(execSync('php', { input: `<?php define('DB_NAME', 'x'); foreach (glob('${LAL}/api/*.php') as $f) if (!in_array(basename($f), ['index.php', 'sembrar_historial.php'], true)) require_once $f; $o = 1; foreach (['Hugo Abel Ibarra Cantú', 'Ñoño Núñez', 'JOSE', 'Ernesto Martínez Medina'] as $n) { $p = AreaEjemplos::completar(['nombre' => $n]); $o = $o && Documental::problemaCurp($p['curp']) === '' && Documental::nssValido($p['nss']); } echo $o ? 'si' : 'no', AreaEjemplos::completar(['nombre' => 'X', 'curp' => 'C', 'nss' => 'N'])['curp'];`, cwd: '/tmp' }).toString() === 'siC', 'a quien se registró sin CURP ni NSS, sus hojas de ejemplo se los inventan completos; a quien los tiene, los suyos');

    /* ── 6) Empezar de nuevo, otra contraseña y quitar ── */
    await pedir('EMPEZAR'); ok((await pedir('LOGIN', { usuario, password: clave, llave: '' })).status === 'success' && sql("SELECT COUNT(*) FROM doc_empresas WHERE nombre LIKE 'Soldaduras Demo%'") === '0' && (await pedir('ESTADO', { empresa_id: +E })).empresa.startsWith('Montajes') && (await pedir('ESTADO')).ia, '«Empezar de nuevo» quita las empresas creadas, no los accesos ni la lectura');
    // El tope del día no se regresa al empezar de nuevo, y «Leer otra vez» también cuenta: cada lectura se cobra
    const pre = { hoy: +sql('SELECT COUNT(*) FROM ia_lecturas WHERE documento_id > 0'), mes: JSON.parse(sql("SELECT valor FROM ca_ajustes WHERE clave = 'ia_previas'")).mes }, mes0 = (await api('AREA_ACCESOS', 'tok-admin')).ia.mes, ajusta = n => sql(`UPDATE ca_ajustes SET valor = '${n}' WHERE clave = 'ia_tope'`), ultimo = () => sql('SELECT id, uid FROM doc_documentos ORDER BY id DESC LIMIT 1').split('\t');
    te = await tok('empresa', 0); ok((await api('DOC_SUBIR', te, { uid: 'mia-sin-aviso-01', tipo_id: tipo('SUA'), archivos: 1 }, A)).codigo === 'AVISO_PRIVACIDAD', 'y el aviso de privacidad se vuelve a pedir');
    await api('DOC_PRIVACIDAD', te, { acepto: 1, version: execSync('php', { input: `<?php require '${LAL}/api/Privacidad.php'; echo Privacidad::VERSION;` }).toString() }, A); g.respuesta = bien({ que_es: 'SUA', titular: 'MONTAJES EJEMPLO DEL NAZAS' }); await sube('SUA', 0);
    ajusta(pre.hoy); const t1 = await api('DOC_ANALIZAR', te, { uid: ultimo()[1] }, A); ajusta(pre.hoy + 3); /* (sin nombres: también la busca el preciso, cuidado 73) */ const t2 = await api('DOC_ANALIZAR', te, { uid: ultimo()[1] }, A), tr2 = await tok('avba', 0), t3 = await api('DOC_ANALIZAR', tr2, { id: +ultimo()[0], otra: 1 }, A), t4 = await api('DOC_ANALIZAR', tr2, { id: +ultimo()[0], otra: 1 }, A); ajusta(100);
    ok(pre.hoy >= 4 && mes0 === pre.mes && /el límite que puso AVBA/.test(t1.message) && t2.ia && t2.ia.estado === 'ok' && t3.ia && /el límite que puso AVBA/.test(t4.message), '«Empezar de nuevo» no regresa el tope de lecturas del día (' + pre.hoy + ' ya hechas), y volver a leer también cuenta');
    await p.goto(A + 'area.html'); await p.waitForSelector('#gente li'); ok(true, 'y quien estaba dentro sigue dentro');
    await a.click('#accesos [data-otra]'); await a.waitForFunction(x => { const t = document.querySelector('#l-c').textContent; return t && t !== x; }, clave); const otra = await a.textContent('#l-c');
    ok(s.mensajes.length === 2 && /contraseña nueva/.test(s.mensajes[1].html) && s.mensajes[1].html.includes(otra) && (await pedir('LOGIN', { usuario, password: clave, llave: '' })).status === 'error' && (await pedir('LOGIN', { usuario, password: otra, llave: '' })).status === 'success', '«Mandar otra contraseña»: la de antes ya no sirve');
    const ll = (await pedir('LOGIN', { usuario, password: otra, llave: '' })).llave; await a.click('#accesos [data-quitar]'); await a.waitForFunction(() => !document.querySelector('#accesos li'));
    ok((await pedir('ESTADO', { llave: ll })).http === 403 && (await pedir('LOGIN', { usuario, password: otra, llave: '' })).status === 'error', 'al quitarlo, sale en ese momento y ya no entra');
    await p.reload(); await p.waitForSelector('#f-login'); ok(/ya no sirve/.test(await p.textContent('#estado')), 'y su pantalla se lo dice');
    for (let i = 0; i < 9; i++) await pedir('LOGIN', { usuario: 'energia', password: 'x' + i, llave: '' }); ok((await pedir('LOGIN', { usuario: 'energia', password: 'x', llave: '' })).codigo === 'ESPERA', 'después de varios intentos hay que esperar: no se puede adivinar');
    const cu = (await api('AREA_ABRIR', 'tok-admin')).url; await p.goto('about:blank'); await p.goto(cu); await p.waitForSelector('#c-avba:not([hidden])'); ok(!p.url().includes('#'), 'Administración la abre desde su panel, con todos los papeles');
    s.fallarAuth = true; const f = await api('AREA_INVITAR', 'tok-admin', { correo: 'otra@prueba-demo.com', nombre: 'Otra Persona' }); ok(f.status === 'success' && f.enviado === false && !!f.clave && /Copia el acceso/.test(f.message), 'si el correo no sale, el acceso queda y se puede copiar');

    /* ── En un teléfono ── */
    for (const [q, n] of [[await nueva({ width: 360, height: 760 }), 'area'], [await nueva({ width: 360, height: 760 }, { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' }), 'prueba']]) { await q.goto(n === 'area' ? cu : L + 'prueba.html'); await q.waitForSelector(n === 'area' ? '#empresas .emp' : '#accesos li'); await espera(400); ok(await cabe(q) <= 0, 'en un teléfono, ' + n + '.html cabe a lo ancho'); await foto(q, 'mi-7-tel-' + n); }
    ok(!nombra.length, 'nada de lo que llegó al navegador de quien prueba nombra a quien hace la lectura' + (nombra.length ? ': ' + [...new Set(nombra)].slice(0, 5).join(' | ') : ''));
    ok(!err.length, 'sin errores en las páginas' + (err.length ? ': ' + [...new Set(err)].slice(0, 5).join(' | ') : ''));
  } catch (x) { ok(false, x.stack); for (const [i, c] of b.contexts().entries()) for (const q of c.pages()) await q.screenshot({ path: `/tmp/ca-falla-mia-${i}.png` }).catch(() => {}); }
  finally { await b.close(); await s.cerrar(); await g.cerrar(); fs.writeFileSync(CONFIG, orig); execSync(`rm -rf ${D}/pruebas`); }
  console.log(fallas ? `\n${fallas} FALLARON` : '\nMI EMPRESA EN EL ÁREA DE PRUEBAS, BIEN'); process.exit(fallas ? 1 : 0);
})().catch(e => { console.log('FALLA ' + e.message); process.exit(1); });
