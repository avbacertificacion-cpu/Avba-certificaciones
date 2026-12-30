// LOS DOCUMENTOS MÉDICOS, en pantalla (documental.html con el perfil MEDICOQUANTUM, proveedor.html, cuentas.html; cuidado 67). Pedido del usuario (29/12/2026): «El análisis de documentos
// médicos quedará exclusivo para servicio médico de quantum… tendremos usuarios destinados para la validación de ese tipo de documentos». Administración crea su cuenta; entra y sólo ve los
// suyos, con si es de la persona, las sugerencias y su nota; AVBA y la planta ven cómo va, sin abrirlos; la empresa sabe quién lo abre. En teléfono y en computadora. Todo inventado.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs');
const LAL = 'http://localhost:8796/controlaccesos-lal/', CONFIG = '/tmp/ca-plantas/controlaccesos-lal/config/config.php', PUERTO_G = 8796 + 5;
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync('mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_lal', { input: q }).toString().trim();
const texto = async (p, sel) => ((await p.locator(sel).first().textContent()) || '').replace(/\s+/g, ' ').trim();
const api = async (accion, tok, payload = {}) => (await fetch(LAL + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
const CAP = process.env.CA_CAPTURAS;
const foto = async (p, n, todo = true) => { if (CAP) { await p.waitForTimeout(900); await p.screenshot({ path: CAP + '/' + n + '.png', fullPage: todo }); } };
const deLado = p => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const hoy = new Date().toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' }).slice(0, 10), mas = n => new Date(Date.parse(hoy + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const pagina = async (b, ancho, s) => {
  const ctx = await b.newContext({ viewport: { width: ancho, height: ancho > 600 ? 900 : 844 }, timezoneId: 'America/Mexico_City' }); ctx.setDefaultTimeout(8000);
  if (s) await ctx.addInitScript(s => localStorage.setItem('ca_lal_sesion', JSON.stringify(s)), s);
  const p = await ctx.newPage(); p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); }); p.on('dialog', d => d.accept()); return p;
};
(async () => {
  const { geminiFalso, bien } = await import('./gemini_falso.mjs');
  const orig = fs.readFileSync(CONFIG, 'utf8'); fs.writeFileSync(CONFIG, orig + `\ndefine('GEMINI_URL', 'http://127.0.0.1:${PUERTO_G}');\n`);
  const g = await geminiFalso({ puerto: PUERTO_G }), b = await chromium.launch();
  try {
    await api('DOC_TIPOS_TIPICOS', 'tok-admin'); await api('DOC_IA_GUARDAR', 'tok-admin', { clave: g.clave });
    const E = (await api('DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'Montajes Industriales Demo SA de CV', usuario: 'montajes.demo', password: 'Montajes2026' })).id, P = (await api('LOGIN', '', { usuario: 'montajes.demo', password: 'Montajes2026' })).token;
    const R1 = (await api('DOC_PERSONA_GUARDAR', P, { nombre: 'Ramiro Esteban Villarreal Duarte', puesto: 'Andamiero' })).persona, L1 = (await api('DOC_PERSONA_GUARDAR', P, { nombre: 'Lucía Fernanda Ochoa Mireles', puesto: 'Supervisora' })).persona;
    const tipo = n => +sql(`SELECT id FROM doc_tipos WHERE nombre = '${n}'`); let n = 0;
    const jpg = Buffer.from(execSync('php', { input: `<?php $i = imagecreatetruecolor(900, 1200); imagefilledrectangle($i, 0, 0, 900, 1200, imagecolorallocate($i, 250, 250, 252)); imagestring($i, 5, 60, 60, 'CERTIFICADO DE EJEMPLO', imagecolorallocate($i, 20, 20, 60)); ob_start(); imagejpeg($i); echo base64_encode(ob_get_clean());` }).toString(), 'base64');
    const sube = async (t, pe, resp) => {
      const uid = 'med-pant-' + String(++n).padStart(4, '0'); await api('DOC_SUBIR', P, { uid, tipo_id: tipo(t), persona_id: pe.id, archivos: 1, fecha: mas(-3) });
      const fd = new FormData(); fd.append('action', 'DOC_ARCHIVO'); fd.append('uid', uid); fd.append('n', '1'); fd.append('archivo', new Blob([jpg, uid], { type: 'image/jpeg' }), 'hoja.jpg');
      await fetch(LAL + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer ' + P }, body: fd }); if (resp) { g.respuesta = resp; await api('DOC_ANALIZAR', P, { uid }); }
    };
    const cert = (c = {}) => bien({ que_es: 'Certificado médico', titular: 'Ramiro Esteban Villarreal Duarte', fecha_documento: mas(-3), resultado: 'favorable', resultado_texto: 'APTO CON RESTRICCIONES', cedula: '0000000', sustancias: [],
      mediciones: [{ que: 'presion_arterial', nombre: 'Presión arterial', valor: '164/102 mmHg' }, { que: 'frecuencia_cardiaca', nombre: 'Frecuencia cardiaca', valor: '96 por minuto' }, { que: 'glucosa', nombre: 'Glucosa en ayuno', valor: '131 mg/dL', ayuno: 'si' }, { que: 'vision_derecho', nombre: 'Ojo derecho', valor: '20/60' }],
      menciones: [{ tipo: 'restriccion', texto: 'Usar lentes para trabajar' }], ...c });

    // ── 1) Sin cuenta del servicio médico: se avisa, y Administración la crea ──
    await sube('Certificado médico', R1, cert());
    const a = await pagina(b, 1280, { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' }); await a.goto(LAL + 'documental.html'); await a.waitForSelector('#med-aviso:not([hidden])');
    ok(/todavía no tiene cuenta: hay 1 esperando/.test(await texto(a, '#med-aviso')) && (await a.locator('#cola [data-rev]').count()) === 0, 'Administración: el documento médico no está en su fila y se le avisa que falta la cuenta'); await foto(a, 'med-1-admin-sin-cuenta', false);
    await Promise.all([a.waitForURL(/cuentas\.html/), a.click('#med-aviso a')]); await a.waitForSelector('#todo:not([hidden])'); const nueva = a.locator('#b-nueva, #b-nuevo').first(); if (await nueva.isVisible().catch(() => false)) await nueva.click();
    await a.waitForSelector('#c-rol option[value=MEDICOQUANTUM]', { state: 'attached' }); await a.selectOption('#c-rol', 'MEDICOQUANTUM'); ok(/único perfil que los abre/.test(await texto(a, '#nota-medq')) && await a.isVisible('#nota-medq'), 'en Cuentas está el perfil, con lo que hace'); await foto(a, 'med-2-cuentas', false);
    await a.fill('#c-usuario', 'medico.quantum'); await a.fill('#c-nombre', 'Dra. Elena Robles Demo'); await a.fill('#c-pass', 'Servicio2026'); await a.click('#b-guardar'); await a.waitForFunction(() => /medico\.quantum/.test(document.body.innerText));
    ok(sql("SELECT rol FROM usuarios WHERE usuario = 'medico.quantum'") === 'MEDICOQUANTUM', 'y la crea');
    await sube('Antidoping', R1, bien({ que_es: 'Antidoping', titular: 'Julio César Zamarripa Escamilla', fecha_documento: mas(-3), resultado: 'favorable', resultado_texto: 'NEGATIVO', sustancias: [{ nombre: 'Marihuana', resultado: 'negativo' }, { nombre: 'Cocaína', resultado: 'negativo' }], mediciones: [], menciones: [], cedula: '' }));

    // ── 2) El servicio médico entra: sólo lo suyo ──
    const m = await pagina(b, 1280); await m.goto(LAL + 'login.html'); await m.waitForSelector('#f-login:not([hidden])'); await m.fill('#usuario', 'medico.quantum'); await m.fill('#password', 'Servicio2026'); await Promise.all([m.waitForURL(/documental\.html/), m.click('#f-login button[type=submit]')]);
    await m.waitForSelector('#cola [data-rev]'); ok(await texto(m, '#titulo') === 'Documentos médicos' && /Servicio médico de Quantum/.test(await texto(m, '#hola')) && (await m.locator('.tabs button:visible').count()) === 2 && (await m.locator('#cola [data-rev]').count()) === 2, 'entra directo a «Documentos médicos», con dos pestañas y sus 2 documentos');
    ok(!(await m.isVisible('#b-menu')) && (await m.locator('#cf-dia').count()) === 0 && !(await m.isVisible('#ia-c')), 'sin el menú, sin las cifras de las empresas ni la configuración'); await foto(m, 'med-3-fila');
    await m.locator('#cola [data-rev]').first().click(); await m.waitForSelector('#rev-salud:not([hidden])'); ok(await m.evaluate(() => { const a = document.querySelector('#rev-salud').getBoundingClientRect(), d = document.querySelector('.rev-decide').getBoundingClientRect(); return d.top >= a.bottom - 1; }), 'la decisión no tapa las sugerencias'); const s = await texto(m, '#rev-salud');
    ok(/¿Es de esta persona\?.*Todo cuadra/.test(await texto(m, '#rev-ia')) && /El nombre coincide/.test(await texto(m, '#rev-ia')), 'primero, si es de esa persona'); ok(/Presión arterial 164\/102: hipertensión grado 2/.test(s) && /Usar lentes para trabajar/.test(s) && /trabajo en altura/.test(s) && /no un diagnóstico/.test(s) && /La decisión es tuya/.test(s), 'y las sugerencias, con lo que trae el documento y que decide el médico');
    ok((await m.locator('#rev-salud .valores div').count()) === 5 && (await m.locator('#rev-salud .puntos li').first().getAttribute('class')) === 'mal' && !/gemini|google|inteligencia/i.test(await m.evaluate(() => document.body.innerText)), 'los valores con su color, lo importante primero, y sin nombrar a quien lee'); await foto(m, 'med-4-revision', false);
    await m.fill('#rv-nota', 'Repetí la toma: 128/82. Trae sus lentes.'); await m.click('#rv-aprobar'); await m.waitForFunction(() => document.querySelectorAll('#cola [data-rev]').length === 1);
    ok(sql('SELECT nota FROM doc_medico_notas') === 'Repetí la toma: 128/82. Trae sus lentes.' && /Antidoping/.test(await texto(m, '#rev-tit')) && (await m.inputValue('#rv-nota')) === '', 'valida con su nota y sigue el siguiente, con la nota vacía');
    ok(/a nombre de «Julio César Zamarripa Escamilla»/.test(await texto(m, '#rev-ia')), 'el de otra persona se ve de inmediato'); await m.click('#rv-observar'); ok(/no escribas aquí nada de la salud/.test(await texto(m, '#rv-motivo-med')) && await m.isVisible('#rv-motivo-med'), 'al regresarlo se le recuerda no poner nada de salud en el motivo');
    await m.locator('#rv-motivos [data-m="No es de esta persona"]').click(); await foto(m, 'med-5-regresar', false); await m.click('#rv-confirmar'); await m.waitForFunction(() => /No hay documentos por revisar/.test(document.querySelector('#cola-tx').textContent)); ok(true, 'y la fila queda en cero');
    await m.click('#t-med'); await m.waitForSelector('#med-lista [data-med]'); ok((await m.locator('#med-lista [data-med]').count()) === 2 && /Repetí la toma/.test(await texto(m, '#med-lista')) && /No es de esta persona/.test(await texto(m, '#med-lista')), '«Revisados» los guarda, con su nota y su motivo'); await foto(m, 'med-6-validados');
    await m.fill('#med-q', 'nadie así'); await m.waitForFunction(() => /No hay nada con ese nombre/.test(document.querySelector('#med-tot').textContent)); await m.fill('#med-q', 'villarreal'); await m.waitForSelector('#med-lista [data-med]'); await m.locator('#med-lista [data-med]').first().click(); await m.waitForSelector('#dvis:not([hidden]) img'); ok(true, 'se busca por nombre y se vuelve a abrir la hoja');
    // En el teléfono
    await sube('Certificado médico', L1, cert({ titular: 'Lucía Fernanda Ochoa Mireles', resultado_texto: 'APTA', mediciones: [{ que: 'presion_arterial', nombre: 'Presión arterial', valor: '118/76 mmHg' }], menciones: [] }));
    const st = JSON.parse(await m.evaluate(() => localStorage.getItem('ca_lal_sesion'))), t = await pagina(b, 390, st); await t.goto(LAL + 'documental.html'); await t.waitForSelector('#cola [data-rev]'); ok(await deLado(t) <= 0, 'en el teléfono nada se sale de lado'); await foto(t, 'med-7-fila-tel');
    await t.locator('#cola [data-rev]').first().click(); await t.waitForSelector('#rev-salud:not([hidden])'); ok(/Nada que llame la atención/.test(await texto(t, '#rev-salud')) && await t.evaluate(() => { const r = document.querySelector('.rev-datos'); return r.scrollWidth <= r.clientWidth + 1; }), 'uno sin nada raro lo dice, y cabe'); await foto(t, 'med-8-revision-tel', false);
    await t.evaluate(() => document.querySelector('#rev-salud').scrollIntoView()); await foto(t, 'med-9-salud-tel', false); await t.evaluate(() => document.querySelector('#rv-c-nota').scrollIntoView()); await foto(t, 'med-10-nota-tel', false);
    await t.goto(LAL + 'accesos.html'); await t.waitForURL(/documental\.html/); await t.goto(LAL + 'index.html'); await t.waitForURL(/documental\.html/); ok(true, 'la caseta y el menú lo regresan a su pantalla');

    // ── 3) AVBA y la planta: cómo va, sin abrirlo ──
    for (const [tk, rol, q] of [['tok-admin', 'ADMIN', 'Administración'], ['tok-planta', 'PLANTA', 'la planta']]) {
      const f = await pagina(b, 1280, { token: tk, rol, usuario: rol.toLowerCase(), nombre: rol }); await f.goto(LAL + 'documental.html'); await f.click('[data-tab=emp]'); await f.waitForSelector('#emp-lista [data-emp]');
      ok(/1 documento médico espera al servicio médico de Quantum/.test(await texto(f, '#med-aviso-e')), q + ': se le dice que 1 espera al servicio médico'); await f.locator('#emp-lista [data-emp]').first().click(); await f.waitForSelector('#f-doc [data-dtab]'); await f.locator('#f-doc [data-dtab]').nth(1).click(); await f.locator('#f-doc [data-per], #f-doc .dper-cab, #f-doc .dper button').first().click().catch(() => {});
      await f.waitForSelector('#f-doc [data-medico]'); const x = await f.evaluate(() => [].filter.call(document.querySelectorAll('#f-doc [data-req]'), e => /Certificado médico|Antidoping/.test(e.textContent)).map(e => [e.textContent, e.querySelectorAll('[data-ver],[data-cumple]').length]));
      ok(x.length >= 2 && x.every(z => z[1] === 0 && /sólo él lo abre|sólo lo abre el servicio médico/.test(z[0]) && !/164|lentes|Repetí/.test(z[0])), q + ': en la ficha ve cómo va cada uno, sin botón para verlo ni para marcarlo'); await foto(f, 'med-11-ficha-' + rol.toLowerCase()); }

    // ── 4) La empresa sabe quién lo abre ──
    const e = await pagina(b, 390); await e.goto(LAL + 'login.html?volver=proveedor.html'); await e.waitForSelector('#f-login:not([hidden])'); await e.fill('#usuario', 'montajes.demo'); await e.fill('#password', 'Montajes2026'); await Promise.all([e.waitForURL(/proveedor\.html$/), e.click('#f-login button[type=submit]')]); await e.waitForSelector('[data-dtab]');
    await e.evaluate(() => 0); await e.locator('[data-dtab]').nth(1).click(); const cab = e.locator('#doc .dper-cab, #doc [data-per]').first(); await cab.click().catch(() => {}); await e.waitForSelector('#doc [data-medico]');
    ok(/AVBA y la planta no lo abren/.test(await texto(e, '#doc [data-medico]')), 'la empresa ve que lo valida el servicio médico y que AVBA y la planta no lo abren');
    await e.locator('#doc [data-req]', { hasText: 'Antidoping' }).first().locator('[data-subir]').first().click(); await e.waitForSelector('#dsub:not([hidden])'); ok(await e.isVisible('#dsub-med') && /sólo lo abre el servicio médico de Quantum/.test(await texto(e, '#dsub-med')), 'y se lo dice antes de subirlo'); await foto(e, 'med-12-subir', false); await e.click('#dsub-no');
    await e.locator('#doc [data-req]', { hasText: 'INE' }).first().locator('[data-subir]').first().click(); await e.waitForSelector('#dsub:not([hidden])'); ok(!(await e.isVisible('#dsub-med')), 'en los demás, no');

    // ── 5) La lista: quién valida cada documento ──
    await a.goto(LAL + 'documental.html'); await a.click('[data-tab=tipos]'); await a.waitForSelector('#tipos-P [data-medico]'); ok((await a.locator('#tipos-P [data-medico]').count()) === 2, 'en la lista de documentos se ve cuáles valida el servicio médico');
    await a.click('#b-tipo-nuevo'); await a.check('input[name=t-ambito][value=P]'); await a.fill('#t-nombre', 'Examen médico de altura'); ok((await a.inputValue('#t-med-v')) === '1', 'uno nuevo que suena médico se propone para él'); await a.fill('#t-nombre', 'Licencia de manejo'); ok((await a.inputValue('#t-med-v')) === '0', 'y uno que no, para AVBA');
    await a.check('input[name=t-ambito][value=E]'); ok(!(await a.isVisible('#t-c-med')), 'los de la empresa no preguntan');
  } catch (e) { fallas++; console.log('FALLA la prueba se detuvo: ' + (e.stack || e.message)); }
  await b.close(); await g.cerrar(); fs.writeFileSync(CONFIG, orig);
  console.log(fallas ? fallas + ' FALLAS' : 'Documentos médicos en pantalla: todo pasó'); process.exit(fallas ? 1 : 0);
})();
