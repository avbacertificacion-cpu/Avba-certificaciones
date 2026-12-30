// EL PERSONAL EXTRANJERO, en pantalla (proveedor.html, documental.html, js/documental.js; cuidado 74). Pedido del usuario (30/12/2026): «debe haber una casilla de marcar a alguien como personal extranjero para que no
// aplique lo mismo que los demás». La casilla al registrar y al editar, que dice ahí mismo qué cambia; su tarjeta; el SUA que no hace falta con puros extranjeros; su póliza con sus dos fechas; la revisión, que lo dice; y
// la lista de documentos, con a quién se le pide cada uno. Las reglas del servidor las revisa api_extranjeros_test.mjs. Con un lector de PRUEBA. Todo inventado.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs');
const B = 'http://localhost:8796/', LAL = B + 'controlaccesos-lal/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync('mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_lal', { input: q }).toString().trim();
const texto = async (p, sel) => ((await p.locator(sel).first().textContent()) || '').replace(/\s+/g, ' ').trim();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' }), dia = n => new Date(new Date(hoy + 'T12:00:00Z').getTime() + n * 86400e3).toISOString().slice(0, 10), dmy = f => f.split('-').reverse().join('/');
const ADMIN = { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' };
const api = async (accion, tok, payload = {}) => (await fetch(LAL + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
const CAP = process.env.CA_CAPTURAS, foto = async (p, n) => { if (CAP) await p.screenshot({ path: CAP + '/' + n + '.png', fullPage: true }); };
const deLado = p => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
async function pagina(b, s, ancho = 390) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: ancho > 600 ? 900 : 844 }, timezoneId: 'America/Mexico_City', deviceScaleFactor: CAP ? 2 : 1 });
  if (s) await ctx.addInitScript(s => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_lal_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, s);
  ctx.setDefaultTimeout(8000);
  const p = await ctx.newPage(); p.preguntas = [];
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => { p.preguntas.push(d.message()); return d.accept(); });
  return p;
}
const DIC = '0123456789ABCDEFGHIJKLMN#OPQRSTUVWXYZ', curp = c => { let s = 0; for (let i = 0; i < 17; i++) s += DIC.indexOf(c[i]) * (18 - i); return c + ((10 - (s % 10)) % 10); };
const PUERTO_G = 8796 + 5, CONFIG = '/tmp/ca-plantas/controlaccesos-lal/config/config.php', HOJA = '/tmp/ca-doc-ext-' + process.pid + '.pdf';
process.on('exit', () => { try { fs.unlinkSync(HOJA); } catch (e) {} });
fs.writeFileSync(HOJA, '%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
(async () => {
  const { geminiFalso, bien } = await import('./gemini_falso.mjs');
  const orig = fs.readFileSync(CONFIG, 'utf8'); fs.writeFileSync(CONFIG, orig + `\ndefine('GEMINI_URL', 'http://127.0.0.1:${PUERTO_G}');\n`);
  const g = await geminiFalso({ puerto: PUERTO_G }), b = await chromium.launch();
  try {
    // ── 1) La lista: a quién se le pide cada uno ──
    const a = await pagina(b, ADMIN, 1280); await a.goto(LAL + 'documental.html'); await a.click('[data-tab=tipos]'); await a.waitForSelector('#b-tipicos:visible'); await a.click('#b-tipicos');
    await a.waitForFunction(() => /Póliza de seguro/.test(document.getElementById('tipos-P').textContent));
    ok(/Del personal extranjero: pasaporte o visa y póliza de seguro/.test(a.preguntas.join()), 'el botón de la lista dice que también pone los dos del personal extranjero');
    const T = n => a.locator('.tipo', { has: a.locator('b', { hasText: new RegExp('^' + n + '$') }) }).first();
    ok(/Sólo personal extranjero/.test(await T('Pasaporte o visa').textContent()) && /Sólo personal extranjero/.test(await T('Póliza de seguro').textContent()) && /Al personal extranjero no/.test(await T('INE').textContent()) && /El personal extranjero no viene aquí/.test(await T('SUA').textContent()) && !/extranjer/.test(await T('REPSE').textContent()), 'en la lista se ve a quién se le pide cada uno'); await foto(a, 'ext-1-lista');
    await T('Póliza de seguro').locator('[data-editar-t]').click(); await a.waitForSelector('#t-quien:visible');
    ok(await a.inputValue('#t-quien') === 'X' && /Como su pasaporte o su póliza/.test(await texto(a, '#t-quien-tx')) && await texto(a, '#t-l-quien') === '¿A quién se le pide?', 'al editarlo se puede cambiar a quién se le pide');
    await a.check('input[name=t-ambito][value=E]'); ok(await texto(a, '#t-l-quien') === '¿Y el personal extranjero?' && await a.inputValue('#t-quien') === '' && !(await a.locator('#t-quien option[value=X]').count()), 'en uno de la empresa la pregunta es otra: ahí no hay «sólo al personal extranjero»');
    await a.check('input[name=t-ambito][value=P]'); ok(await a.inputValue('#t-quien') === 'X', 'y al regresar a «De cada persona» sigue como estaba, no «A todos»'); await foto(a, 'ext-2-tipo'); await a.click('#t-no');
    await T('INE').locator('[data-editar-t]').click(); await a.waitForSelector('#t-quien:visible'); await a.click('#t-ok'); await a.waitForSelector('#tipo-v', { state: 'hidden' });
    ok(/Al personal extranjero no/.test(await T('INE').textContent()), 'guardarlo sin tocar nada no lo cambia');
    sql("UPDATE doc_tipos SET activo = 0 WHERE nombre IN ('Certificado médico', 'Antidoping', 'CV')");

    // ── 2) La empresa registra a su gente ──
    await api('DOC_IA_GUARDAR', 'tok-admin', { clave: g.clave });
    const E = (await api('DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'Turbinas Demo', correos: '', usuario: 'turbinas.demo', password: 'Muro-Alto-26' })).id;
    const p = await pagina(b, null); await p.goto(LAL + 'login.html'); await p.waitForSelector('#f-login:not([hidden])'); await p.fill('#usuario', 'turbinas.demo'); await p.fill('#password', 'Muro-Alto-26');
    await Promise.all([p.waitForURL(/proveedor\.html/), p.click('#b-login')]); await p.click('[data-dtab=personal]'); await p.waitForSelector('.dpide');
    const pide = await texto(p, '.dpide'); ok(/De cada persona se pide:INE.*\(al personal extranjero no\).*Sólo del personal extranjero:Pasaporte o visa.*Póliza de seguro/.test(pide) && (pide.match(/Póliza de seguro/g) || []).length === 1, 'antes de registrar a nadie: lo de todos, y aparte lo del personal extranjero'); await foto(p, 'ext-3-pide');
    await p.click('#dper-nueva'); await p.waitForSelector('#dper-ext:visible');
    ok(!(await p.isChecked('#dper-ext')) && await texto(p, '#dper-ext-tx') === 'Márcalo si no es de México y no está en el IMSS ni en el ISSSTE.', 'la casilla, sin marcar, dice cuándo se usa');
    await p.check('#dper-ext'); ok(await texto(p, '#dper-ext-tx') === 'Se le pide «Pasaporte o visa» y «Póliza de seguro» en lugar de «INE», y no tiene que venir en «SUA». En «Carta responsiva» sí va su nombre, como en su pasaporte. Lo demás, igual que a todos.', 'al marcarla dice qué cambia: «' + await texto(p, '#dper-ext-tx') + '»');
    await p.click('#dper-mas summary'); ok(!(await p.isVisible('#dper-nss')) && await texto(p, '#dper-l-curp') === 'CURP (sólo si tiene)' && await p.getAttribute('#dper-nombre', 'placeholder') === 'Como viene en su pasaporte', 'y no le pide su NSS');
    ok(await deLado(p) <= 0, 'en el teléfono no se sale de lado'); await foto(p, 'ext-4-casilla');
    await p.uncheck('#dper-ext'); ok(await p.isVisible('#dper-nss'), 'al quitarla, regresa'); await p.check('#dper-ext');
    await p.fill('#dper-nombre', 'Suharto'); await p.fill('#dper-puesto', 'Técnico de turbinas'); await p.click('#dper-ok'); await p.waitForSelector('#dper-otra:visible');
    ok(/¿En su pasaporte sólo dice «SUHARTO»\?/.test(await texto(p, '#dper-otra')), 'con un solo nombre pregunta'); await p.click('[data-otra=no]'); ok(await p.isChecked('#dper-ext'), 'y al regresar la casilla sigue marcada');
    await p.fill('#dper-nombre', 'John Michael Carter'); await p.click('#dper-ok'); await p.waitForSelector('#dqr:not([hidden])'); ok(/Como es personal extranjero, se le pide «Pasaporte o visa» y «Póliza de seguro»/.test(await texto(p, '#dqr-ok')), 'al registrarlo se dice qué sigue'); await p.click('#dqr-x');
    const J = '.dper:has-text("JOHN MICHAEL CARTER")'; await p.waitForSelector(J + '.abierta');
    ok(await texto(p, J + ' [data-extranjero]') === 'Extranjero' && /Personal extranjero/.test(await texto(p, J + ' .dper-datos')) && !/NSS|CURP/.test(await texto(p, J + ' .dper-datos')), 'en su tarjeta se ve que es extranjero, sin pedirle CURP ni NSS');
    const docs = await p.locator(J + ' .dreq-cab b').allTextContents(); ok(docs.map(x => x.trim()).join() === 'Pasaporte o visa,Póliza de seguro,DC-3', 'sus documentos: ' + docs.join(', ')); await foto(p, 'ext-5-tarjeta');

    // ── 3) El SUA no hace falta con puros extranjeros ──
    await p.click('[data-dtab=docs]'); const D = () => texto(p, '[data-dpanel=docs]');
    ok(/«SUA» no hace falta: todo el personal registrado es extranjero/.test(await texto(p, '[data-no-hace-falta]')) && !(await p.locator('[data-dpanel=docs] .dreq-cab b', { hasText: /^SUA$/ }).count()) && /Documentos de la empresa 0\/2/.test(await texto(p, '[data-dtab=docs]')), 'con puros extranjeros, el SUA no se pide ni cuenta: «' + await texto(p, '[data-no-hace-falta]') + '»'); await foto(p, 'ext-6-sin-sua');
    await api('DOC_PERSONA_GUARDAR', 'tok-planta', { empresa_id: E, nombre: 'Ramiro Esteban Villarreal Duarte', puesto: 'Soldador' }); await p.reload(); await p.waitForSelector('.dreq');
    const SUA = '[data-dpanel=docs] .dreq:has(.dreq-cab b:text-is("SUA"))'; ok(!(await p.locator('[data-no-hace-falta]').count()) && /menos del personal extranjero/.test(await texto(p, SUA)), 'en cuanto hay alguien que no lo es, se vuelve a pedir');
    const elegir = async () => { fs.appendFileSync(HOJA, '% otro\n'); await p.setInputFiles('#dsub-a', HOJA); await p.waitForSelector('#dsub-hojas .pdf'); };
    g.respuesta = bien({ titular: 'TURBINAS DEMO', fecha_documento: dia(-3), personas: [{ nombre: 'VILLARREAL DUARTE RAMIRO ESTEBAN', nss: '', curp: '' }] });
    await p.locator(SUA).locator('[data-subir]').first().click(); await p.waitForSelector('#dsub:not([hidden])'); ok(/Ahí se busca a la persona que registraste/.test(await texto(p, '#dsub-ayuda')), 'al subirlo, se le dice que ahí se busca sólo a quien no es extranjero');
    await p.fill('#dsub-fecha', dia(-3)); await elegir(); await p.click('#dsub-enviar'); await p.waitForSelector(SUA + ' [data-lista=bien]');
    ok(/Aparece la persona registrada/.test(await texto(p, SUA + ' .dlista')) && await texto(p, SUA + ' [data-lista-ext]') === 'A 1 persona extranjera no se le busca aquí: se le pide su póliza de seguro.', 'el SUA cuadra, y dice por qué no busca al extranjero'); await foto(p, 'ext-7-sua');

    // ── 4) Su póliza: desde cuándo y hasta cuándo ──
    await p.click('[data-dtab=personal]'); if (!(await p.locator(J + '.abierta').count())) await p.click(J + ' [data-abrir]');
    const POL = J + ' .dreq:has(.dreq-cab b:text-is("Póliza de seguro"))'; await p.locator(POL).locator('[data-subir]').click(); await p.waitForSelector('#dsub:not([hidden])');
    ok(await p.isVisible('#dsub-fecha') && await p.isVisible('#dsub-vence') && await texto(p, '#dsub-l-fecha') === 'Vale desde (la fecha que dice la póliza)', 'la póliza pide desde cuándo y hasta cuándo');
    g.respuesta = bien({ titular: 'CARTER JOHN MICHAEL', que_es: 'Póliza de accidentes personales', fecha_documento: dia(-30), fecha_vencimiento: dia(335), asegurados: ['CARTER JOHN MICHAEL'] });
    await elegir(); await p.fill('#dsub-vence', dia(335)); await p.click('#dsub-enviar'); ok(await texto(p, '#dsub-err') === 'Escribe desde cuándo cubre la póliza (la fecha que dice).', 'sin la primera no se manda'); await foto(p, 'ext-8-poliza');
    await p.fill('#dsub-fecha', dia(-30)); await p.click('#dsub-enviar'); await p.waitForSelector('#dsub', { state: 'hidden' }); await p.waitForSelector(POL + ' [data-ia=bien]'); ok(/todo cuadra/.test(await texto(p, POL)), 'con las dos, se recibe y cuadra'); await foto(p, 'ext-9-poliza-lista');
    g.respuesta = bien({ titular: 'CARTER JOHN MICHAEL', que_es: 'Pasaporte', fecha_vencimiento: dia(900), nacionalidad: 'MEXICANA / MEXICAN' }); const PAS = J + ' .dreq:has(.dreq-cab b:text-is("Pasaporte o visa"))';
    await p.locator(PAS).locator('[data-subir]').click(); await p.waitForSelector('#dsub:not([hidden])'); ok(!(await p.isVisible('#dsub-fecha')), 'el pasaporte, sólo hasta cuándo vale'); await p.fill('#dsub-vence', dia(900)); await elegir(); await p.click('#dsub-enviar'); await p.waitForSelector('#dsub', { state: 'hidden' });
    await p.waitForSelector(PAS + ' [data-ia=mal]'); ok(/Dice que la persona es mexicana/.test(await texto(p, PAS)) && /Subir el correcto/.test(await texto(p, PAS)), 'si el pasaporte es mexicano, la empresa lo sabe al momento'); await foto(p, 'ext-10-mexicano');

    // A quien se registró sin la casilla se le dice dónde está, en la INE que le falta y al subirla
    const R = '.dper:has-text("VILLARREAL")', INE = R + ' .dreq:has(.dreq-cab b:text-is("INE"))'; if (!(await p.locator(R + '.abierta').count())) await p.click(R + ' [data-abrir]');
    ok(await texto(p, INE + ' [data-si-ext]') === '¿Es extranjero? No se le pide: márcalo con «Editar».' && !(await p.locator(J + ' [data-si-ext]').count()), 'en la INE que falta se dice qué hacer si es extranjero');
    await p.locator(INE).locator('[data-subir]').click(); await p.waitForSelector('#dsub:not([hidden])'); ok(/Si es extranjero, no subas aquí su pasaporte: márcalo con «Editar»\./.test(await texto(p, '#dsub-ayuda')), 'y al subirla'); await p.click('#dsub-no');

    // ── 5) La revisión ──
    sql(`UPDATE doc_personas SET curp='${curp('CARJ850101HDGRHH0')}' WHERE nombre LIKE 'JOHN%'`); await a.reload(); await a.click('[data-tab=cola]'); await a.waitForSelector('#cola [data-rev]:visible'); const abrir = async t => { await a.locator('#cola [data-rev]', { hasText: t }).filter({ hasText: 'JOHN' }).first().click(); await a.waitForSelector('#rev:not([hidden])'); };
    await abrir('Póliza de seguro'); ok(await texto(a, '#rev-quien [data-extranjero]') === 'Personal extranjero' && !/NSS/.test(await texto(a, '#rev-quien')), 'quien revisa ve que es personal extranjero');
    ok(await texto(a, '#rv-l-fecha') === 'Vale desde' && /JOHN MICHAEL CARTER \(extranjero\)/.test(await texto(a, '#rev-tit')) && /Lo marcó Turbinas Demo el/i.test(await texto(a, '#rev-quien [data-marcado]')) && await a.inputValue('#rv-fecha') === dia(-30) && await a.inputValue('#rv-vence') === dia(335) && new RegExp('vale desde ' + dmy(dia(-30))).test(await texto(a, '#rev-quien')) && /Vale desde/.test(await texto(a, '#rev-ia')), 'con las dos fechas de la póliza a la vista'); await foto(a, 'ext-11-revision');
    ok(/^Con ella entra sin venir en el SUA\. Comprueba que JOHN MICHAEL CARTER sea la persona asegurada \(no sólo quien la contrató\), que valga en México/.test(await texto(a, '#rev-quien [data-rev-ext]')), 'y qué comprobar antes de aprobarla');
    await a.fill('#rv-fecha', ''); await a.waitForTimeout(900); await a.click('#rv-aprobar'); ok(/Escribe desde cuándo cubre la póliza/.test(await texto(a, '#rv-err')), 'sin desde cuándo no se aprueba'); await a.fill('#rv-fecha', dia(-30)); await a.click('#rv-aprobar'); await a.waitForFunction(() => /Aprobado: «Póliza de seguro»/.test(document.body.textContent)); ok(true, 'aprobada');

    // ── 6) «Sí cumple», quitarle la marca a quien entra ──
    await api('DOC_CUMPLE', 'tok-planta', { empresa_id: E, todo: 'empresa', revision: 1 }); await api('DOC_LISTA_MARCA', 'tok-planta', { id: +sql("SELECT MAX(id) FROM doc_documentos WHERE persona_id=0 AND esperados>0"), persona_id: +sql("SELECT id FROM doc_personas WHERE nombre LIKE 'RAMIRO%'"), si: 1 });
    const pl = await pagina(b, { token: 'tok-planta', rol: 'PLANTA', usuario: 'planta', nombre: 'ADMINISTRADOR DE LA PLANTA' }, 1280); const ficha = async () => { await pl.click('[data-tab=emp]'); if (!(await pl.isVisible('#ficha'))) await pl.locator('[data-emp]', { hasText: 'Turbinas Demo' }).first().click(); await pl.waitForSelector('#ficha:not([hidden]) #f-doc .dtabs'); }; await pl.goto(LAL + 'documental.html'); await ficha();
    await pl.click('#f-doc [data-dtab=personal]'); if (!(await pl.locator(J + '.abierta').count())) await pl.click(J + ' [data-abrir]'); ok(/Su CURP dice que nació en México/.test(await texto(pl, J + ' [data-nacio]')), 'en la ficha se avisa si su CURP dice que nació en México'); await foto(pl, 'ext-12-ficha');
    await pl.locator(PAS).locator('[data-cumple]').click(); await pl.waitForSelector('#dcum:not([hidden])'); await pl.fill('#dcum-vence', dia(400)); await pl.click('#dcum-ok'); await pl.waitForSelector('#dcum', { state: 'hidden' });
    await pl.waitForSelector(PAS + '[data-estado=vigente]'); await pl.locator(J + ' .dreq:has(.dreq-cab b:text-is("DC-3"))').locator('[data-cumple]').click(); await pl.waitForSelector('#dcum:not([hidden])'); await pl.click('#dcum-ok'); await pl.waitForSelector(J + ' [data-acceso=si]'); ok(true, 'con todo lo suyo, entra');
    sql("UPDATE doc_documentos SET estado='X' WHERE tipo_id=(SELECT id FROM doc_tipos WHERE nombre='Póliza de seguro' AND activo=1)"); await pl.reload(); await ficha(); if (!(await pl.isVisible(J))) await pl.click('#f-doc [data-dtab=personal]'); if (!(await pl.locator(J + '.abierta').count())) await pl.click(J + ' [data-abrir]');
    await pl.locator(POL).locator('[data-cumple]').click(); await pl.waitForSelector('#dcum:not([hidden])'); ok(await texto(pl, '#dcum-l-vence') === 'Vale hasta (la fecha que dice)', 'marcar la póliza pide su fecha'); await pl.click('#dcum-ok'); ok(await texto(pl, '#dcum-err') === 'Escribe hasta cuándo vale (la fecha que dice).', 'y sin ella no se marca'); await foto(pl, 'ext-13-cumple');
    await pl.fill('#dcum-vence', dia(120)); await pl.click('#dcum-ok'); await pl.waitForSelector(J + ' [data-acceso=si]');
    // Le regresan el SUA: no es verdad que «nadie de tu personal entra»
    sql("UPDATE doc_documentos SET estado='O', motivo='Es el del mes pasado' WHERE persona_id=0 AND estado='A' AND tipo_id=(SELECT id FROM doc_tipos WHERE nombre='SUA')"); await p.reload(); await p.waitForSelector('.dtabs');
    ok(/Se regresó un documento de tu empresa: mientras no se apruebe el correcto, tu personal no entra \(al extranjero eso no lo detiene\)\./.test(await texto(p, '#emp-estado')), 'con el SUA regresado se dice a quién detiene: «' + await texto(p, '#emp-estado') + '»');
    sql("UPDATE doc_documentos SET estado='A', motivo='' WHERE persona_id=0 AND estado='O' AND tipo_id=(SELECT id FROM doc_tipos WHERE nombre='SUA')");
    await p.reload(); await p.waitForSelector('.dtabs'); await p.click('[data-dtab=personal]'); if (!(await p.locator(J + '.abierta').count())) await p.click(J + ' [data-abrir]'); await p.click(J + ' [data-editar]'); ok(await p.isChecked('#dper-ext'), 'al editarlo la casilla sale marcada'); await p.uncheck('#dper-ext'); await p.click('#dper-ok'); await p.waitForSelector('#dper-otra:visible');
    ok(await texto(p, '#dper-otra-t') === 'Dejaría de entrar' && /JOHN MICHAEL CARTER hoy puede entrar\. Al quitarle la marca/.test(await texto(p, '#dper-otra-tx')), 'quitársela a quien hoy entra se pregunta'); await foto(p, 'ext-14-pregunta');
    await p.click('[data-otra=cambia]'); await p.waitForSelector('#dper-v', { state: 'hidden' }); await p.waitForFunction(() => [...document.querySelectorAll('.dper.abierta .dreq-cab b')].some(b => b.textContent.trim() === 'INE')); ok(!(await p.locator(J + ' [data-extranjero]').count()), 'y al confirmarlo se le piden otra vez los de siempre');
    for (const w of [320, 390]) { await p.setViewportSize({ width: w, height: 800 }); ok(await deLado(p) <= 0, 'a ' + w + ' de ancho no se sale de lado'); }
    ok(!/gemini|google|inteligencia artificial/i.test(await p.textContent('body')), 'la página de la empresa no dice con qué se lee');
  } finally { fs.writeFileSync(CONFIG, orig); await b.close(); await g.cerrar(); }
  console.log(fallas ? fallas + ' FALLAS' : 'Todo bien'); process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLA ' + (e.message || e).split('\n').slice(0, 6).join(' | ')); process.exit(1); });
