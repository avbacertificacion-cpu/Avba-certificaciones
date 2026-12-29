// LAS EMPRESAS SUBCONTRATADAS, en pantalla (documental.html y proveedor.html; cuidado 65). Pedido del usuario (29/12/2026): «las empresas pueden subcontratar empresas… y también la
// subcontratación debe cumplir con toda esa documentación para que no haya la discrepancia». AVBA o el administrador de la planta dicen quién contrató a quién; la ficha enseña las dos
// caras; la subcontratada ve qué le falta a la que la contrató; la principal registra a la suya desde su portal y ve su avance; AVBA lo ve al revisar. En teléfono y en computadora.
// Con un lector de PRUEBA. Todo inventado.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs');
const B = 'http://localhost:8796/', LAL = B + 'controlaccesos-lal/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync('mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_lal', { input: q }).toString().trim();
const texto = async (p, sel) => ((await p.locator(sel).first().textContent()) || '').replace(/\s+/g, ' ').trim();
const mas = n => new Date(Date.now() + n * 864e5).toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const ADMIN = { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' }, PLANTA = { token: 'tok-planta', rol: 'PLANTA', usuario: 'planta', nombre: 'ADMINISTRADOR DE PLANTA' };
const api = async (accion, tok, payload = {}) => (await fetch(LAL + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
const CAP = process.env.CA_CAPTURAS;
const foto = async (p, n) => { if (CAP) { await p.waitForTimeout(1100); await p.screenshot({ path: CAP + '/' + n + '.png', fullPage: true }); } };
const deLado = p => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
async function pagina(b, s, ancho = 390) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: ancho > 600 ? 900 : 844 }, timezoneId: 'America/Mexico_City' });
  if (s) await ctx.addInitScript(s => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_lal_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, s);
  ctx.setDefaultTimeout(8000);
  const p = await ctx.newPage();
  p.preguntas = []; p.decirNo = false;
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => { p.preguntas.push(d.message()); return p.decirNo ? d.dismiss() : d.accept(); });
  return p;
}
const entrar = async (p, u, c) => {
  await p.goto(LAL + 'login.html'); await p.waitForSelector('#f-login:not([hidden])'); await p.fill('#usuario', u); await p.fill('#password', c);
  await Promise.all([p.waitForURL(/proveedor\.html/), p.click('#b-login')]); await p.waitForSelector('[data-dpanel=docs] .dreq');
};
const HOJA = '%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n';
(async () => {
  const b = await chromium.launch();
  try {
    await api('DOC_TIPOS_TIPICOS', 'tok-admin'); sql("UPDATE doc_tipos SET activo = 0 WHERE nombre IN ('Certificado médico', 'Antidoping', 'DC-3', 'CV')");
    const PN = 'Constructora Peñalta Demo, S.A. de C.V.', SN = 'Andamios Cerro Alto Demo SA de CV';
    const A = (await api('DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre: PN, correos: 'contacto@penalta-demo.com', usuario: 'penalta.demo', password: 'Penalta2026' })).id;
    const PA = (await api('LOGIN', '', { usuario: 'penalta.demo', password: 'Penalta2026' })).token;
    await api('DOC_PERSONA_GUARDAR', PA, { nombre: 'Ramiro Esteban Villarreal Duarte', puesto: 'Soldador' });

    // ── 1) El administrador de la planta la registra desde la ficha de la que la contrató ──
    const a = await pagina(b, PLANTA, 1280);
    await a.goto(LAL + 'documental.html'); await a.click('[data-tab=emp]'); await a.locator('#emp-lista [data-emp]', { hasText: 'Peñalta' }).click();
    await a.waitForSelector('#f-sub:not([hidden])');
    ok(/Si subcontrató a otra empresa, regístrala aquí/.test(await texto(a, '#f-sub')), 'la ficha de una empresa ofrece registrar a la que subcontrató');
    await foto(a, 'sub-1-ficha-vacia');
    await a.click('#b-sub-nueva'); await a.waitForSelector('#emp-v:not([hidden])');
    ok(await texto(a, '#emp-v-tit') === 'Empresa subcontratada' && await a.$eval('#e-padre', s => s.selectedOptions[0].textContent) === 'Sí: ' + PN, 'el formulario ya trae quién la contrató');
    await a.fill('#e-nombre', SN); await a.check('input[name=e-quien][value=yo]'); await foto(a, 'sub-2-formulario'); await a.click('#e-ok');
    await a.waitForFunction(n => document.querySelector('#f-sub .aviso') && /Peñalta/.test(document.querySelector('#f-sub').textContent), SN);
    const S = +sql("SELECT id FROM doc_empresas WHERE nombre LIKE 'Andamios%'");
    let t = await texto(a, '#f-sub');
    ok(+sql(`SELECT padre_id FROM doc_empresas WHERE id = ${S}`) === A && /La contrató Constructora Peñalta Demo, S\.A\. de C\.V\.Le falta algo y nadie de Andamios Cerro Alto Demo SA de CV puede entrar hasta que lo tenga: SUA · REPSE · Carta responsiva/i.test(t), 'su ficha dice quién la contrató y qué le falta a esa empresa: «' + t.slice(0, 220) + '»');
    await foto(a, 'sub-3-ficha-subcontratada');
    await a.click('#f-sub [data-emp-ir]'); await a.waitForSelector('#f-sub .subs li');
    t = await texto(a, '#f-sub .subs li'); ok(/Andamios Cerro Alto/.test(t) && /Documentos de la empresa 0\/3 · sin personal registrado/.test(t) && /Le falta: SUA, REPSE, Carta responsiva/.test(t), 'y de ahí se va a la principal, que enseña a las que subcontrató con su avance: ' + t);
    await foto(a, 'sub-4-ficha-principal'); ok(await deLado(a) <= 0, 'nada se sale de lado');
    // Sus datos: no se puede escoger a ella misma
    await a.locator('#f-sub .subs [data-emp-ir]').click(); await a.waitForSelector('#f-sub .aviso');
    ok(!(await a.locator('#f-sub .subs').count()), 'con «Ver» se abre la de la subcontratada');
    await a.goto(LAL + 'documental.html'); await a.click('[data-tab=emp]'); await a.waitForSelector('#emp-lista [data-emp]');
    ok(/Subcontratada por Constructora Peñalta/.test(await texto(a, `#emp-lista [data-emp="${S}"]`)) && /Subcontrata a 1 empresa/.test(await texto(a, `#emp-lista [data-emp="${A}"]`)), 'la lista de empresas lo dice en las dos');
    await foto(a, 'sub-5-lista');
    await a.click('[data-tab=inv]'); await a.waitForSelector('#f-inv');
    await a.waitForFunction(() => document.querySelectorAll('#i-padre option').length === 3); ok(await a.$eval('#i-padre', s => s.value) === '0', '«Invitaciones» pregunta si la subcontrató otra; por omisión, no');
    await a.fill('#i-correo', 'hola@montedemo.com'); await a.fill('#f-inv input:not(#i-correo)', 'Estructuras Monte Demo'); await a.selectOption('#i-padre', String(A)); await foto(a, 'sub-6-invitar');
    await a.click('#i-ok'); await a.waitForFunction(() => /subcontratada por Constructora/i.test(document.getElementById('inv-lista').textContent));
    ok(+sql("SELECT padre_id FROM doc_empresas WHERE nombre LIKE 'Estructuras Monte%'") === A, 'la invitación la deja ligada, y la lista lo dice');

    // ── 2) La subcontratada, en su teléfono ──
    await api('DOC_CUENTA_CREAR', 'tok-admin', { empresa_id: S, usuario: 'cerroalto.demo', password: 'Cerroalto2026' });
    const PB = (await api('LOGIN', '', { usuario: 'cerroalto.demo', password: 'Cerroalto2026' })).token;
    await api('DOC_PERSONA_GUARDAR', PB, { nombre: 'Omar Alejandro Sifuentes Carranza', puesto: 'Electricista' });
    const p = await pagina(b, null, 390); await entrar(p, 'cerroalto.demo', 'Cerroalto2026');
    t = await texto(p, '#c-contrato');
    ok(/Constructora Peñalta Demo, S\.A\. de C\.V\., que te contrató, no tiene en regla: SUA · REPSE · Carta responsiva/i.test(t) && /avísale/.test(t), 'su portal le dice qué le falta a la que la contrató: «' + t + '»');
    ok(await p.isVisible('#c-subs') && await p.isVisible('#b-sub'), 'y también puede registrar a las que ella subcontrate');
    await foto(p, 'sub-7-portal-subcontratada'); ok(await deLado(p) <= 0, 'nada se sale de lado en el teléfono');
    await p.click('[data-dtab=personal]'); await p.waitForSelector('.dper'); await p.click('.dper .dper-cab');
    ok(/SUA \(DE CONSTRUCTORA PEÑALTA DEMO\)/i.test(await texto(p, '.dper [data-acceso=no]')), 'en cada persona: también lo de la principal, con su nombre'); await foto(p, 'sub-8-personal');
    // La principal se pone en regla
    let n = 0; const IDS = sql("SELECT nombre, id, vigencia FROM doc_tipos WHERE activo = 1 AND ambito = 'E'").split('\n').map(x => x.split('\t'));
    for (const [, id, v] of IDS) {
      const uid = 'sub-pant-' + (++n) + '-0001'; await api('DOC_SUBIR', PA, { uid, tipo_id: +id, archivos: 1, ...(v === 'D' ? { fecha: mas(-3) } : v === 'V' ? { vence: mas(700) } : {}) });
      const fd = new FormData(); fd.append('action', 'DOC_ARCHIVO'); fd.append('uid', uid); fd.append('n', '1'); fd.append('archivo', new Blob([HOJA], { type: 'application/pdf' }), 'doc.pdf');
      await fetch(LAL + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer ' + PA }, body: fd });
      await api('DOC_REVISAR', 'tok-admin', { id: +sql(`SELECT id FROM doc_documentos WHERE uid = '${uid}'`), accion: 'aprobar', aunque: 1 });
    }
    await p.reload(); await p.waitForSelector('#c-contrato.info');
    ok(/que tiene sus documentos en regla\. Sube los de tu empresa: tu gente debe venir en tu propio SUA/.test(await texto(p, '#c-contrato')), 'en regla la principal, su portal le recuerda que su gente va en su propio SUA'); await foto(p, 'sub-9-portal-en-regla');

    // ── 3) La principal registra a otra desde su portal ──
    const q = await pagina(b, null, 390); await entrar(q, 'penalta.demo', 'Penalta2026');
    ok(!(await q.isVisible('#c-contrato')) && (await q.locator('#subs li').count()) === 2 && /Andamios Cerro Alto/.test(await texto(q, '#subs')) && /0 de 1 persona puede entrar/.test(await texto(q, `#subs [data-sub="${S}"]`)) && !/OMAR/.test(await texto(q, '#subs')), 'la principal ve a las que subcontrató con su avance, sin los nombres de su gente');
    await foto(q, 'sub-10-portal-principal'); ok(await deLado(q) <= 0, 'nada se sale de lado en el teléfono');
    await q.click('#b-sub'); await q.waitForSelector('#sub-v:not([hidden])'); await foto(q, 'sub-11-registrar');
    await q.click('#s-ok'); await q.waitForSelector('#s-err:not([hidden])'); ok(/Escribe el nombre/.test(await texto(q, '#s-err')), 'sin el nombre no la registra y dice por qué');
    await q.fill('#s-nombre', 'Impermeables Loma Azul Demo'); await q.fill('#s-correo', 'contacto@penalta-demo.com'); q.decirNo = true; await q.click('#s-ok'); await q.waitForTimeout(400);
    ok(q.preguntas.some(x => /correo de tu empresa/.test(x)) && (await q.isVisible('#sub-v')) && sql("SELECT COUNT(*) FROM doc_empresas WHERE nombre LIKE 'Impermeables%'") === '0' && await q.isEnabled('#s-ok'), 'con su propio correo pregunta: si dice que no, puede escribir otro');
    q.decirNo = false; await q.fill('#s-correo', 'contacto@lomaazul-demo.com'); await q.click('#s-ok'); await q.waitForFunction(() => document.querySelectorAll('#subs li').length === 3);
    ok(!(await q.isVisible('#sub-v')) && /Impermeables Loma Azul/.test(await texto(q, '#subs')) && /Todavía no entra a su portal \(contacto@lomaazul-demo\.com\)/.test(await texto(q, '#subs')), 'la registra y aparece en su lista');
    await q.click('#b-sub'); await q.keyboard.press('Escape'); ok(!(await q.isVisible('#sub-v')), 'Escape cierra la ventana');
    await q.setViewportSize({ width: 1280, height: 900 }); await q.waitForTimeout(200); await foto(q, 'sub-12-portal-compu'); ok(await deLado(q) <= 0, 'en computadora tampoco se sale nada');
    await q.setViewportSize({ width: 320, height: 640 }); ok(await deLado(q) <= 0, 'ni en un teléfono angosto');

    // ── 4) AVBA lo ve al revisar ──
    const f = { uid: 'sub-pant-rev-0001', tipo_id: +IDS.find(x => x[0] === 'REPSE')[1], archivos: 1, vence: mas(700) }; await api('DOC_SUBIR', PB, f);
    const fd = new FormData(); fd.append('action', 'DOC_ARCHIVO'); fd.append('uid', f.uid); fd.append('n', '1'); fd.append('archivo', new Blob([HOJA], { type: 'application/pdf' }), 'doc.pdf'); await fetch(LAL + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer ' + PB }, body: fd });
    const v = await pagina(b, ADMIN, 1280); await v.goto(LAL + 'documental.html'); await v.locator('#cola .item', { hasText: 'REPSE' }).click(); await v.waitForSelector('#rv-aprobar');
    ok(/Subcontratada por Constructora Peñalta Demo, S\.A\. de C\.V\.: aquí va el de Andamios Cerro Alto Demo SA de CV/.test(await texto(v, 'body')), 'al revisar: quién la contrató y de quién debe ser el documento'); await foto(v, 'sub-13-revisar');
    ok(!/gemini|google|inteligencia artificial/i.test(await q.content() + await p.content()), 'el portal no nombra al proveedor de la lectura');
  } catch (e) { fallas++; console.log('FALLA la prueba se detuvo: ' + (e.stack || e.message)); }
  await b.close();
  console.log(fallas ? fallas + ' FALLAS' : 'Subcontratadas en pantalla: todo pasó');
  process.exit(fallas ? 1 : 0);
})();
