// EL CONTROL DOCUMENTAL en pantalla (fase 1; documental.html, proveedor.html, js/documental.js; api/Documental.php; cuidado 51). Contra la
// planta LAL (plantas.sh). Empresas, personas, CURP y documentos inventados.
// Pedido del usuario (21/12/2026): «todo lo que ya tenemos inclusive el control documental»; la revisión la hace AVBA.
// Administración (en una computadora): el mosaico del menú, la lista típica de documentos, un documento nuevo sólo para una
// actividad, una empresa nueva con su cuenta y su ficha. El proveedor (en un teléfono de 390 px): entra con su usuario y llega a su portal;
// registra a una persona (la CURP se revisa al escribirla), sube su INE (dos fotos) y un documento de la empresa (PDF); quitar uno que no se
// revisa. La revisión documental (su cuenta, en una computadora): la fila, las hojas en grande, observar con un motivo de la lista y aprobar
// con la fecha. El proveedor ve el aviso, el motivo y «Corregir». Cuentas: la revisión se crea ahí; la cuenta del proveedor sólo se ve. La
// vista previa de los perfiles. Nada se sale de lado a 390 px.
const { chromium } = require('playwright');
const { listaTipica } = require('./lista_tipica.js');
const { execSync } = require('child_process');
const { mkdirSync, writeFileSync } = require('fs');
const LAL = 'http://localhost:8796/controlaccesos-lal/';
const TMP = '/tmp/ca-documental-pant';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_lal -e "${q}"`).toString().trim();
const texto = async (p, sel) => ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const dia = (f, n) => new Date(new Date(f + 'T12:00:00Z').getTime() + n * 86400e3).toISOString().slice(0, 10);
const ADMIN = { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' };
const DIC = '0123456789ABCDEFGHIJKLMN#OPQRSTUVWXYZ';
const curp = c17 => { let s = 0; for (let i = 0; i < 17; i++) s += DIC.indexOf(c17[i]) * (18 - i); return c17 + ((10 - (s % 10)) % 10); };
const C1 = curp('VIDR850312HNLLRM0');

mkdirSync(TMP, { recursive: true });
const php = c => execSync(`php -r '${c}'`).toString();
const imagen = (archivo, w, h) => php(`$i = imagecreatetruecolor(${w}, ${h}); imagefill($i, 0, 0, imagecolorallocate($i, 250, 250, 246));
  $n = imagecolorallocate($i, 20, 60, 120); imagerectangle($i, 20, 20, ${w} - 21, ${h} - 21, $n); imagestring($i, 5, 60, 60, "MUESTRA DOCUMENTO", $n); imagejpeg($i, "${archivo}", 86);`);
imagen(TMP + '/ine-frente.jpg', 2600, 1700);
imagen(TMP + '/ine-reverso.jpg', 1600, 1050);
writeFileSync(TMP + '/opinion.pdf', '%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');

async function pagina(b, s, ancho = 390) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: ancho > 600 ? 900 : 844 }, timezoneId: 'America/Mexico_City' });
  if (s) await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, ['ca_lal_sesion', s]);
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => d.accept());
  return p;
}
async function entrar(b, usuario, pass, re, ancho) {
  const p = await pagina(b, null, ancho);
  await p.goto(LAL + 'login.html');
  await p.waitForSelector('#f-login:not([hidden])');
  for (let i = 0; i < 5; i++) {
    await p.fill('#usuario', usuario); await p.fill('#password', pass);
    await p.waitForTimeout(80);
    if ((await p.inputValue('#usuario')) === usuario && (await p.inputValue('#password')) === pass) break;
  }
  await Promise.all([p.waitForURL(re, { timeout: 15000 }), p.click('#b-login')]);
  return p;
}
async function toast(p, re) {
  await p.waitForFunction(r => { const t = document.getElementById('toast'); return t && !t.hidden && new RegExp(r).test(t.textContent); }, re.source, { timeout: 15000 });
  return texto(p, '#toast');
}
const CAP = process.env.CA_CAPTURAS;
const foto = async (p, n) => { if (CAP) await p.screenshot({ path: CAP + '/' + n + '.png', fullPage: true }); };
const deLado = p => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

(async () => {
  const b = await chromium.launch();
  try {
    // ── 1) Administración: el menú y la lista de documentos ──
    const a = await pagina(b, ADMIN, 1200);
    await a.goto(LAL + 'index.html');
    await a.waitForSelector('#m-documental:not([hidden])');
    ok(true, 'en LAL el menú de Administración tiene «Control documental»');
    await Promise.all([a.waitForURL(/documental\.html/), a.click('#m-documental')]);
    await a.waitForSelector('#t-cola[aria-selected=true]');
    await a.click('#t-tipos');
    await a.waitForSelector('#b-tipicos:not([hidden])');
    ok(/Nada de la empresa/.test(await texto(a, '#tipos-E')), 'sin documentos todavía: la lista de la planta a la mano (el botón, en api_lista_personal y lista_personal)');
    await listaTipica(LAL); await a.reload(); await a.waitForSelector('#t-tipos'); await a.click('#t-tipos');
    await a.waitForFunction(() => document.querySelectorAll('#tipos-E .tipo').length === 8 && document.querySelectorAll('#tipos-P .tipo').length === 8);
    ok(await a.isHidden('#b-tipicos') && (await texto(a, '#n-tipos')) === '16', 'la lista típica: 8 de la empresa y 8 de cada persona');
    ok(/Vale 30 días desde su fecha/.test(await texto(a, '#tipos-E')) && /Sólo: Trabajos en altura/.test(await texto(a, '#tipos-P')), 'cada uno con su vigencia y su actividad');
    // Un documento nuevo, sólo para una actividad (la de la lista se sugiere)
    await a.click('#b-tipo-nuevo');
    await a.check('input[name=t-ambito][value=P]');
    ok(await a.isVisible('#t-c-act') && await a.isHidden('#t-c-dias'), 'de cada persona: pide la actividad; «no vence»: sin días');
    await a.fill('#t-nombre', 'Constancia de operador de montacargas');
    await a.fill('#t-act', 'Operación de montacargas');
    await a.selectOption('#t-vig', 'D');
    ok(await a.isVisible('#t-c-dias'), '«vale un tiempo»: pide los días');
    await a.click('#t-presets [data-d="730"]');
    await a.click('#t-ok');
    ok(/Se agregó/.test(await toast(a, /Se agregó/)), 'se agrega a la lista');
    await a.waitForFunction(() => /montacargas/.test(document.getElementById('tipos-P').textContent));
    await foto(a, '01-tipos');
    ok(/Vale 2 años desde su fecha/.test(await texto(a, '#tipos-P')), 'vale 2 años');
    // Subir uno en la lista
    const antes = await a.$$eval('#tipos-P .tipo b', l => l.map(x => x.textContent));
    await a.click('#tipos-P .tipo:nth-child(2) [data-sube]');
    await a.waitForFunction(n => document.querySelector('#tipos-P .tipo b').textContent === n, antes[1]);
    ok(true, 'el orden de la lista se cambia con ↑');

    // ── 2) Una empresa con su cuenta ──
    await a.click('#t-emp');
    await a.waitForSelector('#b-emp-nueva:not([hidden])');
    ok(/Todavía no hay empresas/.test(await texto(a, '#emp-lista')), 'sin empresas todavía');
    await a.click('#b-emp-nueva');
    await a.fill('#e-nombre', 'Montajes de Prueba S.A. de C.V.');
    await a.fill('#e-rfc', 'MDP010203AB1');
    await a.fill('#e-correos', 'documentos@montajes-prueba.com');
    ok(await a.isChecked('input[name=e-quien][value=correo]'), 'sus documentos los sube la empresa (si no se elige otra cosa): se le crea su acceso');
    await a.click('#e-ok');
    await a.waitForSelector('#acc-v:not([hidden])');
    const USU = await texto(a, '#acc-usuario'), CLAVE = await texto(a, '#acc-clave');
    ok(USU === 'montajes' && /^\w{4}-\w{4}-\w{4}$/.test(CLAVE) && /El correo no salió/.test(await texto(a, '#acc-tit')), 'la empresa con su usuario «' + USU + '» y su contraseña (aquí no hay correo de salida: lo dice, para mandárselos)');
    await a.click('#acc-x');
    ok((await texto(a, '#acc-clave')) === '', 'al cerrarla, la contraseña ya no queda en la página');
    await a.waitForSelector('#ficha:not([hidden])');
    await a.waitForFunction(() => /montajes/.test(document.getElementById('f-cuentas').textContent) && document.querySelectorAll('#f-doc .dreq').length === 8);
    ok((await texto(a, '#f-nombre')) === 'Montajes de Prueba S.A. de C.V.' && /montajes/.test(await texto(a, '#f-cuentas')) && /nunca/.test(await texto(a, '#f-cuentas')),
       'su ficha: la cuenta (último acceso: nunca)');
    await foto(a, '02-ficha');
    ok(/proveedor\.html/.test(await texto(a, '#f-url')), 'la ficha dice la dirección del portal');
    ok((await a.$$('#f-doc .dreq')).length === 8 && /Personal 0\/0/.test(await texto(a, '#f-doc .dtabs')), 'sus 8 documentos de la empresa, sin personal');

    // ── 3) El proveedor, en su teléfono ──
    const p = await entrar(b, USU, CLAVE, /proveedor\.html/);
    await p.waitForSelector('#todo:not([hidden])');
    ok(/Montajes de Prueba/.test(await texto(p, '#emp-nombre')) && /Faltan 8 documentos/.test(await texto(p, '#emp-estado')), 'entra directo a su portal: faltan 8 documentos');
    ok(await p.isVisible('#c-clave') && /Registra a tu personal/.test(await texto(p, '#pasos')), 'le pide cambiar la contraseña del correo y le dice por dónde empezar');
    await foto(p, '03-portal');
    ok(await deLado(p) <= 0, 'su portal no se sale de lado a 390 px');
    ok(await p.$$eval('[data-dtab]', l => l.every(x => { const r = x.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })), 'las dos pestañas se ven completas en el teléfono');
    await p.click('[data-dtab=personal]');
    await p.click('#dper-nueva');
    await p.waitForFunction(() => document.activeElement && document.activeElement.id === 'dper-nombre');
    await p.fill('#dper-nombre', 'Ramiro Esteban Villarreal Duarte');
    await p.click('#dper-mas summary');
    await p.fill('#dper-curp', C1.slice(0, 17) + ((+C1[17] + 1) % 10));
    ok(/Revisa la CURP/.test(await texto(p, '#dper-curp-tx')), 'una CURP con el último número mal se avisa al escribirla');
    await p.fill('#dper-curp', C1.toLowerCase());
    ok(/están bien/.test(await texto(p, '#dper-curp-tx')) && (await p.inputValue('#dper-curp')) === C1, 'la correcta (en mayúsculas)');
    await p.fill('#dper-puesto', 'Soldador');
    const acts = await p.$$eval('#dper-acts label', l => l.map(x => x.textContent.trim()));
    ok(acts.includes('Trabajos en altura') && acts.includes('Operación de montacargas'), 'sus trabajos de riesgo: ' + acts.join(', '));
    await p.check('#dper-acts input[value="Trabajos en altura"]');
    await foto(p, '04-persona-form');
    await p.click('#dper-ok');
    await p.waitForSelector('#dqr:not([hidden])');
    ok(/Se registró/.test(await texto(p, '#dqr')), 'se registra: lo dice la ventana de su QR («' + (await texto(p, '#dqr-ok')).slice(0, 90) + '»)');
    ok(/todavía no entra: faltan 13 documentos/.test(await texto(p, '#dqr-entra')) && await p.isHidden('#dqr-con') && await p.isVisible('#dqr-img'), 'y sale su QR, aunque todavía le faltan documentos');
    await p.click('#dqr-x');
    await p.waitForSelector('.dper.abierta');
    const nReq = (await p.$$('.dper.abierta .dreq')).length;
    ok(nReq === 5 && /0 de 5 documentos/.test(await texto(p, '.dper.abierta .dper-cab')), 'su tarjeta abierta con sus 5 documentos (con el DC-3 de alturas)');
    // Su INE: dos fotos y hasta cuándo vale
    await p.locator('.dper.abierta .dreq', { hasText: 'Identificación oficial' }).locator('[data-subir]').click();
    await p.waitForSelector('#dsub:not([hidden])');
    ok(await p.isVisible('#dsub-ano') && await p.isHidden('#dsub-vence') && await p.isHidden('#dsub-c-fecha') && /Frente y reverso/.test(await texto(p, '#dsub-ayuda')), 'la INE pide hasta cuándo vale y dice qué traer');
    await p.click('#dsub-enviar');
    ok(/foto o el PDF/.test(await texto(p, '#dsub-err')), 'sin fotos no se manda');
    await p.setInputFiles('#dsub-a', [TMP + '/ine-frente.jpg', TMP + '/ine-reverso.jpg']);
    await p.waitForFunction(() => document.querySelectorAll('#dsub-hojas .dh img').length === 2);
    await p.click('#dsub-enviar');
    ok(/hasta cuándo vale|año de vigencia/.test(await texto(p, '#dsub-err')), 'sin el año no se manda («' + (await texto(p, '#dsub-err')) + '»)');
    await p.selectOption('#dsub-ano', { index: 4 });
    ok(await p.isHidden('#dsub-err') && /^20\d\d-12-31$/.test(await p.inputValue('#dsub-vence')), 'la credencial sólo dice el año: se elige y vale hasta el 31 de diciembre (' + (await p.inputValue('#dsub-vence')) + '); el aviso rojo se quita');
    await foto(p, '05-subir');
    await p.click('#dsub-enviar');
    ok(/se mandó a revisión/.test(await toast(p, /se mandó a revisión/)), 'se manda: «se mandó a revisión»');
    await p.waitForFunction(() => /En revisión/.test((document.querySelector('.dper.abierta .dreq[data-estado=revision]') || {}).textContent || ''));
    ok(true, 'la INE: en revisión');
    ok(+sql("SELECT COUNT(*) FROM doc_hojas") === 2 && sql("SELECT estado FROM doc_documentos") === 'P', 'en el servidor: el documento con sus 2 hojas, por revisar');
    const lado = sql("SELECT ruta FROM doc_hojas ORDER BY id LIMIT 1");
    const med = php(`$s = getimagesize("/tmp/ca-plantas/controlaccesos-lal/uploads/accesos/${lado}"); echo max($s[0], $s[1]);`);
    ok(+med <= 2000, 'la foto de 2600 px se achicó en el teléfono: ' + med + ' px');
    // Un documento de la empresa en PDF, con su fecha
    await p.click('[data-dtab=docs]');
    await p.locator('[data-dpanel=docs] .dreq', { hasText: 'Opinión de cumplimiento del SAT' }).locator('[data-subir]').click();
    await p.waitForSelector('#dsub:not([hidden])');
    await p.fill('#dsub-fecha', dia(hoy, -40));
    ok(/ya venció/.test(await texto(p, '#dsub-fecha-tx')), 'una fecha de hace 40 días: «ya venció» al momento');
    await p.fill('#dsub-fecha', dia(hoy, -3));
    ok(/Vale hasta el/.test(await texto(p, '#dsub-fecha-tx')), 'y hasta cuándo vale');
    await p.setInputFiles('#dsub-a', TMP + '/opinion.pdf');
    await p.waitForSelector('#dsub-hojas .dh .pdf');
    await p.fill('#dsub-nota', 'Opinión positiva');
    await p.click('#dsub-enviar');
    await toast(p, /se mandó a revisión/);
    // El acta constitutiva y quitarla (todavía no se revisa)
    await p.waitForSelector('#dsub', { state: 'hidden' });
    await p.locator('[data-dpanel=docs] .dreq', { hasText: 'Acta constitutiva' }).locator('[data-subir]').click();
    await p.waitForSelector('#dsub:not([hidden])');
    await p.setInputFiles('#dsub-a', TMP + '/ine-reverso.jpg');
    await p.waitForSelector('#dsub-hojas .dh img');
    await p.click('#dsub-enviar');
    await toast(p, /se mandó a revisión/);
    await p.waitForSelector('[data-dpanel=docs] .dreq:has-text("Acta constitutiva") [data-quitar]');
    await p.click('[data-dpanel=docs] .dreq:has-text("Acta constitutiva") [data-quitar]');
    ok(/Se quitó/.test(await toast(p, /Se quitó/)), 'quitar uno que todavía no se revisa');
    await p.waitForSelector('[data-dpanel=docs] .dreq[data-estado=falta]:has-text("Acta constitutiva")');
    await foto(p, '06-portal-docs');
    ok(await deLado(p) <= 0, 'con la ventana y las tarjetas abiertas, nada se sale de lado');

    // ── 4) La revisión documental ──
    await a.goto(LAL + 'cuentas.html');
    await a.waitForSelector('#lista .cuenta');
    ok(/Revisión documental/.test(await a.$eval('#c-rol', s => s.textContent)) && !(await a.$('#c-rol option[value=PROVEEDOR]')), 'Cuentas ofrece la revisión documental (el proveedor no: se crea en su empresa)');
    ok(/Se administra en Control documental/.test(await texto(a, '[data-proveedor]')) && !(await a.$('[data-proveedor] [data-editar]')), 'la cuenta del proveedor se ve, sin «Editar»');
    await a.click('#b-nueva');
    await a.fill('#c-nombre', 'Laura Revisora'); await a.fill('#c-usuario', 'lal.revisora');
    await a.selectOption('#c-rol', 'REVISOR');
    ok(await a.isVisible('#nota-rev'), 'su nota dice qué hace');
    await a.fill('#c-pass', 'Muro-Alto-31');
    await a.click('#b-guardar');
    await toast(a, /cread|guard/i);
    const r = await entrar(b, 'lal.revisora', 'Muro-Alto-31', /documental\.html/, 1280);
    await r.waitForFunction(() => document.querySelectorAll('#cola .item').length === 2);
    ok((await texto(r, '#n-cola')) === '2' && /2 documentos esperan revisión/.test(await texto(r, '#cola-tx')), 'entra directo a la fila: 2 por revisar');
    await foto(r, '07-cola');
    ok(await r.isHidden('#b-menu'), 'sin flecha al menú (no es Administración)');
    await r.click('#cola .item:first-child');
    await r.waitForSelector('#rev:not([hidden])');
    await r.waitForFunction(() => [...document.querySelectorAll('#rev-hojas img')].filter(i => i.complete && i.naturalWidth > 0).length === 2);
    ok(/RAMIRO ESTEBAN VILLARREAL DUARTE/.test(await texto(r, '#rev-quien')) && new RegExp(C1).test(await texto(r, '#rev-quien')), 'la INE: sus dos hojas en grande, la persona y su CURP');
    ok(/^20\d\d-12-31$/.test(await r.inputValue('#rv-vence')), 'con la vigencia que escribió la empresa (' + (await r.inputValue('#rv-vence')) + ')');
    await r.click('#rev-hojas img');
    await r.waitForSelector('#dvis:not([hidden]) img');
    await r.keyboard.press('ArrowRight');
    ok(/hoja 2 de 2/.test(await texto(r, '#dvis-tx')), 'la hoja en grande y la siguiente con la flecha');
    await r.keyboard.press('Escape');
    await r.click('#rv-observar');
    await r.click('#rv-motivos [data-m="No se lee"]');
    ok((await r.inputValue('#rv-motivo')) === 'No se lee.', 'el motivo de la lista con un toque');
    await r.fill('#rv-motivo', 'No se lee el reverso.');
    await foto(r, '08-revisar');
    await r.click('#rv-confirmar');
    ok(/Observado/.test(await toast(r, /Observado/)), 'observada');
    await r.waitForFunction(() => /Opinión de cumplimiento del SAT/.test(document.getElementById('rev-tit').textContent));
    const pdf = await r.getAttribute('#rev-hojas iframe', 'src');
    ok(/tipo=doc_hoja&id=\d+&k=[0-9a-f]{16}\.[0-9a-f]{32}#view=FitH$/.test(pdf) && !/token/.test(pdf) && /Opinión positiva/.test(await texto(r, '#rev-quien')), 'sigue la siguiente: el PDF ahí mismo, con su nota; su dirección no lleva la sesión');
    ok((await r.evaluate(async u => (await fetch(u.split('#')[0])).headers.get('content-type'), pdf)) === 'application/pdf', 'y se abre');
    ok(await r.inputValue('#rv-fecha') === dia(hoy, -3), 'con la fecha que escribió la empresa');
    await r.click('#rv-aprobar');
    ok(/Aprobado/.test(await toast(r, /Aprobado/)), 'aprobada');
    await r.waitForSelector('#rev', { state: 'hidden' });
    await r.waitForFunction(() => /No hay documentos por revisar/.test(document.getElementById('cola-tx').textContent));
    ok(true, 'la fila queda vacía');
    await r.click('#t-tipos');
    await r.waitForFunction(() => document.querySelectorAll('#tipos-P .tipo').length === 9);
    ok(await r.isHidden('#tipos-herr') && !(await r.$('#tipos-P [data-editar-t]')), 'la revisión ve la lista sin cambiarla');
    await r.click('#t-emp');
    await r.waitForSelector('#emp-lista [data-emp]');
    ok(await r.isHidden('#b-emp-nueva'), 'y no da de alta empresas');
    await r.click('#emp-lista [data-emp]');
    await r.waitForSelector('#ficha:not([hidden]) #f-doc .dreq');
    ok(await r.isHidden('#b-emp-editar') && await r.isHidden('#b-cta-nueva') && !(await r.$('[data-cta-pass]')), 'en la ficha, sin cambiar los datos ni las cuentas');

    // ── 5) El proveedor ve el aviso y corrige ──
    await p.reload();
    await p.waitForSelector('#c-avisos:not([hidden])');
    ok(/Observado/.test(await texto(p, '#avisos')) && /No se lee el reverso/.test(await texto(p, '#avisos')) && /Aprobado/.test(await texto(p, '#avisos')), 'los avisos: observado (con su motivo) y aprobado');
    await foto(p, '09-avisos');
    ok(/1 documento por corregir/.test(await texto(p, '#emp-estado')), 'arriba: 1 documento por corregir');
    await p.click('#avisos [data-ir]');
    await p.waitForSelector('.dper.abierta .dreq[data-estado=observado]');
    const obs = await texto(p, '.dper.abierta .dreq[data-estado=observado]');
    ok(/Observado: No se lee el reverso/.test(obs) && /Corregir: subir otro/.test(obs), 'la INE observada: el motivo y «Corregir: subir otro»');
    await p.click('.dper.abierta .dreq[data-estado=observado] [data-ver]');
    await p.waitForSelector('#dvis:not([hidden]) img');
    ok(true, 've lo que subió');
    await p.click('#dvis-x');
    await p.click('.dper.abierta .dreq[data-estado=observado] [data-subir]');
    ok(/Se observó: No se lee el reverso/.test(await texto(p, '#dsub-motivo')), 'al corregir, la ventana recuerda el motivo');
    await foto(p, '10-corregir');
    await p.selectOption('#dsub-ano', { index: 4 });
    await p.setInputFiles('#dsub-a', [TMP + '/ine-frente.jpg', TMP + '/ine-reverso.jpg']);
    await p.waitForFunction(() => document.querySelectorAll('#dsub-hojas .dh img').length === 2);
    await p.click('#dsub-enviar');
    await toast(p, /se mandó a revisión/);
    await p.waitForSelector('.dper.abierta .dreq[data-estado=revision]');
    ok(!(await p.$('.dreq[data-estado=observado]')), 'corregida: otra vez en revisión, ya nada por corregir');

    // La revisión, ahora en su teléfono: la corrección llega, se aprueba y nada se sale de lado
    const r2 = await entrar(b, 'lal.revisora', 'Muro-Alto-31', /documental\.html/);
    await r2.waitForFunction(() => document.querySelectorAll('#cola .item').length === 1);
    ok(await deLado(r2) <= 0 && await r2.$$eval('.tabs [data-tab]', l => l.every(x => x.getBoundingClientRect().right <= innerWidth)), 'la revisión en un teléfono: las pestañas completas, nada de lado');
    await r2.click('#cola .item');
    await r2.waitForSelector('#rev:not([hidden])');
    await r2.waitForFunction(() => [...document.querySelectorAll('#rev-hojas img')].filter(i => i.complete && i.naturalWidth > 0).length === 2);
    ok(await deLado(r2) <= 0, 'el documento en revisión, en el teléfono, sin salirse de lado');
    await foto(r2, '11-revisar-telefono');
    await r2.click('#rv-aprobar');
    ok(/Aprobado/.test(await toast(r2, /Aprobado/)), 'aprobada desde el teléfono');
    await p.reload();
    await p.click('[data-dtab=personal]');
    await p.waitForSelector('.dper');
    await p.click('.dper .dper-cab');
    await p.waitForSelector('.dper.abierta .dreq[data-estado=vigente]');
    ok(/Vigente hasta/.test(await texto(p, '.dper.abierta .dreq[data-estado=vigente]')), 'el proveedor ve su INE vigente');
    await p.click('[data-dtab=docs]');
    ok(/Vigente hasta/.test(await texto(p, '[data-dpanel=docs] .dreq[data-estado=vigente]')) || /Vence el/.test(await texto(p, '[data-dpanel=docs]')), 'el SAT aprobado');

    // ── 6) La vista previa de los perfiles ──
    await a.goto(LAL + 'perfiles.html');
    await a.waitForSelector('[data-rol=PROVEEDOR], .perfil');
    const t = await texto(a, 'main');
    ok(/Ver como la revisión documental/.test(t) && /Ver como un proveedor/.test(t), 'la vista previa tiene la revisión documental y el proveedor');
  } finally {
    await b.close();
  }
  console.log(fallas ? `\n${fallas} FALLAS` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
