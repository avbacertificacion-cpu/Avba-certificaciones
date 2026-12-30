// EL PERSONAL EN LOS DOCUMENTOS DE LA EMPRESA, en pantalla (documental.html, proveedor.html, js/documental.js; cuidado 64). Pedido del usuario (29/12/2026): la lista de 8
// documentos y «vamos a analizar que el nombre de las personas que estén asignadas a esa empresa estén dentro de esos documentos». Con un Gemini de PRUEBA: la lista se pone con
// un botón; el tipo dice si trae los nombres; la empresa ve al momento a quién le falta; AVBA lo ve junto a las hojas, marca «Sí está» y, si aprueba con alguien fuera, se le pregunta;
// sin Gemini, los nombres salen para buscarlos a mano. Todo inventado.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs');
const B = 'http://localhost:8796/', LAL = B + 'controlaccesos-lal/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync('mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_lal', { input: q }).toString().trim();
const texto = async (p, sel) => ((await p.locator(sel).first().textContent()) || '').replace(/\s+/g, ' ').trim();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const dia = (f, n) => new Date(new Date(f + 'T12:00:00Z').getTime() + n * 86400e3).toISOString().slice(0, 10);
const ADMIN = { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' };
const api = async (accion, tok, payload = {}) => (await fetch(LAL + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
const CAP = process.env.CA_CAPTURAS;
const foto = async (p, n) => { if (CAP) await p.screenshot({ path: CAP + '/' + n + '.png', fullPage: true }); };
const deLado = p => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
/** Las preguntas del navegador (confirm) que salieron en una página, para revisarlas; se aceptan salvo p.decirNo */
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
const PUERTO_G = 8796 + 5, CONFIG = '/tmp/ca-plantas/controlaccesos-lal/config/config.php', HOJA = '/tmp/ca-doc-lista-' + process.pid + '.pdf';      // una por corrida: dos a la vez se cambiaban la hoja, y la misma hoja no se lee dos veces
process.on('exit', () => { try { fs.unlinkSync(HOJA); } catch (e) {} });
fs.writeFileSync(HOJA, '%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
(async () => {
  const { geminiFalso, bien } = await import('./gemini_falso.mjs');
  const orig = fs.readFileSync(CONFIG, 'utf8');
  fs.writeFileSync(CONFIG, orig + `\ndefine('GEMINI_URL', 'http://127.0.0.1:${PUERTO_G}');\n`);
  const g = await geminiFalso({ puerto: PUERTO_G });
  const b = await chromium.launch();
  try {
    // ── 1) La lista de La Laguna, con un botón ──
    const a = await pagina(b, ADMIN, 1280);
    await a.goto(LAL + 'documental.html'); await a.click('[data-tab=tipos]');
    await a.waitForSelector('#b-tipicos:visible');
    await a.click('#b-tipicos');
    await a.waitForFunction(() => /REPSE/.test(document.getElementById('tipos-E').textContent) && /DC-3/.test(document.getElementById('tipos-P').textContent));
    const E = await texto(a, '#tipos-E'), Pp = await texto(a, '#tipos-P');
    ok(/SUA/.test(E) && /Carta responsiva/.test(E) && !/INE|Antidoping/.test(E) && /INE/.test(Pp) && /Certificado médico/.test(Pp) && /Antidoping/.test(Pp) && /CV/.test(Pp), 'un botón pone los 8: SUA, REPSE y carta en la empresa; lo demás en cada persona');
    await foto(a, 'lista-1-tipos');
    await a.locator('#tipos-E [data-tipo]', { hasText: 'SUA' }).first().locator('[data-editar-t]').click();
    await a.waitForSelector('#t-lista:visible');
    ok((await a.inputValue('#t-lista')) === 'S', 'el SUA: «¿Trae los nombres del personal?», sí');
    await foto(a, 'lista-2-tipo');

    // ── 2) La empresa, su gente y el SUA sin Gemini ──
    await api('DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'Montajes Demo', correos: '', usuario: 'montajes.demo', password: 'Muro-Alto-26' });
    const PT = (await api('LOGIN', '', { usuario: 'montajes.demo', password: 'Muro-Alto-26' })).token;
    for (const [n, q] of [['Ramiro Esteban Villarreal Duarte', 'Soldador'], ['Lucía Fernanda Ochoa Mireles', 'Ayudante general'], ['Brenda Yamileth Olvera Treviño', 'Paramédica']]) await api('DOC_PERSONA_GUARDAR', PT, { nombre: n, puesto: q });
    const p = await pagina(b, null);
    await p.goto(LAL + 'login.html');
    await p.waitForSelector('#f-login:not([hidden])');
    await p.fill('#usuario', 'montajes.demo'); await p.fill('#password', 'Muro-Alto-26');
    await Promise.all([p.waitForURL(/proveedor\.html/), p.click('#b-login')]);
    const SUA = '[data-dpanel=docs] .dreq:has-text("SUA")';
    await p.waitForSelector(SUA);
    ok(/Debe traer el nombre de cada persona/.test(await texto(p, SUA)), 'la empresa lee que el SUA debe traer a cada persona');
    const subir = async fecha => {
      await p.locator(SUA).locator('[data-subir]').first().click();
      await p.waitForSelector('#dsub:not([hidden])');
      await p.fill('#dsub-fecha', fecha);
      fs.appendFileSync(HOJA, '% otro\n'); await p.setInputFiles('#dsub-a', HOJA);
      await p.waitForSelector('#dsub-hojas .pdf');
      const t = await texto(p, '#dsub');
      await p.click('#dsub-enviar');
      await p.waitForSelector('#dsub', { state: 'hidden' });
      return t;
    };
    ok(/Ahí se busca a las 3 personas que registraste: quien no venga no puede entrar\. No importa que traiga a más gente/.test(await subir(dia(hoy, -5))), 'al subirlo se le dice que ahí se busca a sus 3 personas, y que puede traer a más');
    await a.reload(); await a.click('[data-tab=cola]');
    await a.locator('#cola .item', { hasText: 'SUA' }).click();
    await a.waitForSelector('#rev-personal:not([hidden])');
    ok(/Busca a su personal en el documento/.test(await texto(a, '#rev-personal')) && (await a.locator('#rev-personal li').count()) === 3, 'sin Gemini: los 3 nombres junto a la hoja, para buscarlos a mano');
    await foto(a, 'lista-3-a-mano');
    await a.click('#rv-observar'); await a.fill('#rv-motivo', 'Falta una hoja'); await a.click('#rv-confirmar');
    await a.waitForFunction(() => !document.querySelector('#cola .item'));

    // ── 3) Con Gemini: falta una ──
    await api('DOC_IA_GUARDAR', 'tok-admin', { clave: g.clave });
    g.respuesta = bien({ que_es: 'Cédula del SUA', titular: 'MONTAJES DEMO', fecha_documento: dia(hoy, -3), personas: [{ nombre: 'VILLARREAL DUARTE RAMIRO ESTEBAN' }, { nombre: 'OCHOA MIRELES LUCIA FERNANDA' }, { nombre: 'PEREZ SOTO MARTIN' }] });
    await p.reload(); await p.waitForSelector(SUA);
    // Una lista larga: el hosting corta la respuesta a los 60 s (504) y el servidor sigue leyendo. La página pregunta hasta que termina
    let cortadas = 0, siguen = 0; g.espera = 3500;
    const corta = async r => {
      const d = r.request().method() === 'POST' ? r.request().postData() || '' : '';
      if (/"sigue":1/.test(d)) siguen++;
      if (!/DOC_ANALIZAR/.test(d) || cortadas) return r.fallback();
      cortadas++; r.fetch().catch(() => {}); await new Promise(x => setTimeout(x, 800));
      return r.fulfill({ status: 504, contentType: 'text/html', body: '<h1>504 Gateway Time-out</h1>' });
    };
    const delSua = () => g.peticiones.filter(x => /application\/pdf/.test(JSON.stringify(x.cuerpo || ''))).length, leidas = delSua();   // sin contar la prueba del modelo
    await p.route('**/api/index.php', corta);
    await subir(dia(hoy, -3));
    await p.waitForSelector(SUA + ' [data-ia=va]');
    await p.waitForSelector(SUA + ' [data-lista=falta]', { timeout: 30000 });
    ok(cortadas === 1 && siguen >= 2 && delSua() === leidas + 2, 'si el hosting corta la espera, la página sigue preguntando y sale lo que se leyó, sin leerlo doble (' + siguen + ' preguntas; ' + (delSua() - leidas) + ' lecturas: la sencilla y, como falta alguien, la precisa)');
    await p.unroute('**/api/index.php', corta); g.espera = 0;
    await p.waitForSelector(SUA + ' [data-lista=falta]');
    const tp = await texto(p, SUA + ' [data-lista]');
    ok(/Aparecen 2 de 3 personas/.test(tp) && /BRENDA YAMILETH OLVERA TREVIÑO/i.test(tp) && !/RAMIRO/i.test(tp) && /trae 3 personas; aquí sólo se busca a quien registraste/.test(tp) && (await p.locator(SUA + ' [data-lista-si]').count()) === 0, 'la empresa lo ve al momento: aparecen 2 de 3 y quién falta (sin el botón de AVBA)');
    await foto(p, 'lista-4-portal');
    ok(await deLado(p) <= 0, 'nada se sale de lado en el teléfono');

    // ── 4) AVBA lo revisa: «Sí está», y la pregunta al aprobar ──
    await a.reload();
    await a.locator('#cola .item', { hasText: 'SUA' }).click();
    await a.waitForSelector('#rev-personal [data-lista=falta]');
    const tr = await texto(a, '#rev-personal');
    ok(/Hay algo que revisar/.test(await texto(a, '#rev-ia')) && /Aparecen 2 de 3/.test(tr) && /trae 3 personas; aquí sólo se busca a quien la empresa registró/.test(tr), 'junto a las hojas: 2 de 3, y que sólo se busca a quien se registró');
    await foto(a, 'lista-5-revisar');
    a.preguntas.length = 0; a.decirNo = true;
    await a.click('#rv-aprobar'); await a.waitForTimeout(300);
    ok(a.preguntas.some(x => /BRENDA/i.test(x)) && sql("SELECT COUNT(*) FROM doc_documentos WHERE estado='A'") === '0', 'al aprobar sin ella se le pregunta, con su nombre: «' + (a.preguntas[0] || '') + '»');
    a.decirNo = false;
    await a.click('#rev-personal [data-lista-si="1"]');
    await a.waitForSelector('#rev-personal [data-lista=bien]');
    ok(/3 personas registradas/.test(await texto(a, '#rev-personal')) && (await a.locator('#rev-personal [data-lista-si="0"]').count()) === 1, '«Sí está» (trae su alta del IMSS): ya aparecen las 3, y se puede quitar');
    await a.click('#rev-personal [data-lista-si="0"]');
    await a.waitForSelector('#rev-personal [data-lista=falta]');
    await a.click('#rv-aprobar');
    await a.waitForFunction(() => !document.querySelector('#cola .item'));
    ok(sql("SELECT COUNT(*) FROM doc_documentos WHERE estado='A'") === '1', 'se puede aprobar así: los demás entran');

    // ── 5) Lo que ve la empresa en cada persona, y AVBA en la ficha ──
    const deB = '.dper:has-text("BRENDA")', deR = '.dper:has-text("RAMIRO")';
    const personal = async () => { await p.reload(); await p.waitForSelector('[data-dtab=personal]'); await p.click('[data-dtab=personal]'); await p.waitForSelector(deB); };
    await personal();
    ok(/No viene en SUA/.test(await texto(p, deB + ' .dper-est')) && !/No viene/.test(await texto(p, deR + ' .dper-est')), 'en su personal: «No viene en SUA» en la tarjeta de Brenda; en la de Ramiro no');
    await p.click(deB + ' .dper-cab');
    ok(/SU NOMBRE EN SUA/i.test(await texto(p, deB + ' [data-acceso=no] li')), 'y al abrirla, es lo primero que le niega la entrada');
    await foto(p, 'lista-6-personal');
    await a.reload(); await a.click('[data-tab=emp]');
    await a.locator('#emp-lista [data-emp]').first().click();
    await a.waitForSelector('[data-lista=falta]:visible');
    await foto(a, 'lista-7-ficha');
    await a.locator('[data-lista-si="1"]:visible').first().click();
    await a.waitForSelector('[data-lista=bien]:visible');
    ok(sql('SELECT COUNT(*) FROM doc_lista_si') === '1', 'desde la ficha de la empresa también: «Sí está»');
    await personal();
    ok(!/SU NOMBRE EN|No viene en/i.test(await texto(p, deB)), 'y a la empresa ya no le falta');
    ok(await deLado(p) <= 0 && await deLado(a) <= 0, 'nada se sale de lado');

    // ── 5b) (cuidado 73) Alguien se registra después y no aparece en lo que copió el lector económico: la página pide buscarla mejor, sola y una vez, y lo dice mientras ──
    const TRES = ['VILLARREAL DUARTE RAMIRO ESTEBAN', 'OCHOA MIRELES LUCIA FERNANDA', 'OLVERA TREVIÑO BRENDA YAMILETH'], CUATRO = TRES.concat('ZAMARRIPA ESCAMILLA JULIO CESAR'), sua3 = l => bien({ que_es: 'Cédula del SUA', titular: 'MONTAJES DEMO', fecha_documento: dia(hoy, -3), personas: l });
    g.respuesta = m => /lite/.test(m) ? sua3(TRES) : { personas: CUATRO };
    await p.click('[data-dtab=docs]'); await subir(dia(hoy, -3)); await p.waitForSelector(SUA + ' [data-lista=bien]');
    const J = (await api('DOC_PERSONA_GUARDAR', PT, { nombre: 'Julio César Zamarripa Escamilla', puesto: 'Tubero' })).persona; let van = delSua(); g.espera = 1800;
    await p.reload(); await p.waitForSelector(SUA + ' [data-lista-busca]');
    ok(/Aparecen 3 de 4/.test(await texto(p, SUA + ' [data-lista]')) && /Buscando con más cuidado a quien no aparece/.test(await texto(p, SUA + ' [data-lista-busca]')) && !/no puede entrar|No aparece/.test(await texto(p, SUA + ' [data-lista]')) && /JULIO.*Buscando/.test(await texto(p, SUA + ' [data-lista] li')), 'a quien se registra después y no aparece: «' + await texto(p, SUA + ' [data-lista-busca]') + '»');
    await foto(p, 'lista-7b-buscando'); await p.waitForSelector(SUA + ' [data-lista=bien]'); g.espera = 0;
    ok(/Aparecen las 4 personas/.test(await texto(p, SUA + ' [data-lista]')) && delSua() === van + 1, 'y aparece, con una sola lectura más');
    const termina = async () => {      // se acabó de leer el que se subió (el cuadro del que ya estaba aprobado dice «bien» desde antes)
      for (let n = 0; n < 80 && sql("SELECT COUNT(*) FROM doc_documentos d LEFT JOIN doc_analisis x ON x.documento_id = d.id WHERE d.estado = 'P' AND x.documento_id IS NULL") !== '0'; n++) await p.waitForTimeout(150);
      await p.waitForFunction(() => !document.querySelector('[data-ia=va]'));
    };
    const aprueba = async () => {      // (si todavía se está leyendo, contesta LEYENDO: se espera)
      for (const id of sql("SELECT id FROM doc_documentos WHERE estado='P'").split('\n').filter(Boolean)) for (let n = 0; (await api('DOC_REVISAR', 'tok-admin', { id: +id, accion: 'aprobar' })).codigo === 'LEYENDO' && n < 40; n++) await p.waitForTimeout(250); await p.reload(); await p.waitForSelector(SUA); };
    await aprueba(); g.respuesta = m => /lite/.test(m) ? sua3(CUATRO) : { personas: CUATRO }; await subir(dia(hoy, -2)); await termina(); await p.waitForSelector(SUA + ' [data-lista=bien]');
    const K = (await api('DOC_PERSONA_GUARDAR', PT, { nombre: 'Efraín Quiroga Saldívar', puesto: 'Tubero' })).persona; van = delSua(); g.espera = 1200;
    await a.reload(); await a.click('[data-tab=cola]'); await a.locator('#cola .item', { hasText: 'SUA' }).first().click(); await a.waitForSelector('#rev-personal [data-lista-busca]'); await foto(a, 'lista-7c-revision');
    await a.waitForSelector('#rev-personal [data-lista=falta]:not(:has([data-lista-busca]))'); g.espera = 0; await a.waitForTimeout(600);
    ok(/Aparecen 4 de 5/.test(await texto(a, '#rev-personal')) && /EFRA/.test(await texto(a, '#rev-personal li.no')) && delSua() === van + 1 && await a.isVisible('#rv-aprobar'), 'junto a las hojas, AVBA lo ve igual: se buscó mejor, no viene, y el documento sigue abierto');
    await a.reload(); await a.click('[data-tab=cola]'); await a.waitForTimeout(700); ok(delSua() === van + 1, 'al volver a entrar no se busca (ni se cobra) otra vez');
    for (const x of [J, K]) await api('DOC_PERSONA_BAJA', PT, { id: x.id, activo: 0 });
    // Con el del mes siguiente en revisión, el que decide sigue siendo el aprobado: si en ése falta alguien, se busca y se enseñan los dos (revisión del 30/12/2026: se veía «aparecen todos» y en la caseta no entraba)
    await aprueba(); g.respuesta = m => /lite/.test(m) ? sua3(TRES) : { personas: TRES }; await subir(dia(hoy, -2)); await termina(); await p.waitForSelector(SUA + ' [data-lista=bien]'); await aprueba();
    g.respuesta = m => /lite/.test(m) ? sua3(TRES.concat('MATA SOLIS JORGE IVAN')) : { personas: TRES }; await subir(dia(hoy, -1)); await termina(); await p.waitForSelector(SUA + ' [data-lista=bien]');
    const I = (await api('DOC_PERSONA_GUARDAR', PT, { nombre: 'Jorge Iván Mata Solís', puesto: 'Tubero' })).persona; van = delSua(); g.espera = 1200;
    await p.reload(); await p.waitForSelector(SUA + ' [data-lista-busca]'); const cajas = await p.locator(SUA + ' [data-lista]').allTextContents();
    ok(cajas.length === 2 && /En el nuevo.*Aparecen las 4/.test(cajas[0]) && /En el que hoy cuenta, aprobado el.*Aparecen 3 de 4/.test(cajas[1]), 'con uno nuevo en revisión, se ve también el que hoy cuenta, donde falta: «' + cajas[1].slice(0, 90) + '»');
    await foto(p, 'lista-7d-dos'); await p.waitForFunction(() => !document.querySelector('[data-lista-busca]')); g.espera = 0; await p.waitForTimeout(500);
    ok(delSua() === van + 1 && /JORGE/.test((await p.locator(SUA + ' [data-lista]').allTextContents())[1] || '') && await deLado(p) <= 0, 'se buscó en ése, una vez; como tampoco lo vio el preciso, lo dice');
    // Marcado «Sí está» en el que hoy cuenta, ahí mismo se quita (se escondía ese cuadro, con todo y su botón)
    const abre = async nom => { await a.click('[data-tab=emp]'); if (await a.isVisible('#b-ficha-volver')) await a.click('#b-ficha-volver'); await a.locator('#emp-lista [data-emp]', { hasText: nom }).first().click(); await a.waitForFunction(n => { const e = document.querySelector('#f-nombre'); return e && e.offsetParent && e.textContent.toUpperCase().includes(n); }, nom.toUpperCase()); };
    await a.reload(); await abre('Montajes Demo'); const dos = a.locator('#f-doc .dreq:has-text("SUA") [data-lista]'); await dos.nth(1).locator('[data-lista-si="1"]').click(); await a.waitForSelector('#f-doc .dreq:has-text("SUA") [data-lista-si="0"]');
    ok((await dos.count()) === 2 && (await dos.nth(1).locator('[data-lista-si="0"]').count()) === 1 && /En el que hoy cuenta/.test(await dos.nth(1).textContent()), 'marcado «Sí está» en el que hoy cuenta, ahí sigue su «Quitar»'); await foto(a, 'lista-7e-quitar');
    await dos.nth(1).locator('[data-lista-si="0"]').click(); await a.waitForSelector('#f-doc .dreq:has-text("SUA") [data-lista]:nth-of-type(n) li.no'); ok(sql('SELECT COUNT(*) FROM doc_lista_si s JOIN doc_documentos d ON d.id = s.documento_id WHERE s.persona_id = ' + I.id) === '0', 'y se quita');
    await api('DOC_PERSONA_BAJA', PT, { id: I.id, activo: 0 });
    await aprueba();

    // ── 5c) Mientras se busca, el resto de la pantalla no dice que está mal ni pide subir otro (revisión del 30/12/2026: quien hacía caso pagaba las dos lecturas otra vez) ──
    g.respuesta = m => /lite/.test(m) ? sua3(TRES) : { personas: TRES.concat('BARRAZA LIRA NOEMI') }; const NO = (await api('DOC_PERSONA_GUARDAR', PT, { nombre: 'Noemí Barraza Lira', puesto: 'Ayudante general' })).persona; g.espera = 2000; van = delSua();
    const deN = '.dper:has-text("NOEM")'; await p.reload(); await p.click('[data-dtab=personal]'); await p.waitForSelector(deN + ' [data-por-ver]'); const e1 = await texto(p, deN + ' .dper-est'); await p.click(deN + ' .dper-cab'); const e2 = await texto(p, deN + ' [data-acceso=no]'); await foto(p, 'lista-7f-persona');
    ok(/Buscándola en SUA/.test(e1) && /EN REVISIÓN: SU NOMBRE EN SUA/.test(e2) && !/No viene|FALTA: SU NOMBRE/.test(e1 + e2), 'en su tarjeta, mientras: «' + e1 + '», no «No viene en SUA»');
    await p.waitForFunction(() => { const x = [...document.querySelectorAll('.dper')].find(y => /NOEM/.test(y.textContent)); return x && !x.querySelector('[data-por-ver],[data-no-viene]'); }); ok(delSua() === van + 1, 'la encuentra, con una lectura, y se quita solo'); g.espera = 0;
    await p.click('[data-dtab=docs]'); g.sinCuota = ['gemini-3.8-flash', 'gemini-3.6-flash']; g.respuesta = m => /lite/.test(m) ? sua3(['PEREZ SOTO MARTIN']) : { personas: TRES.concat('BARRAZA LIRA NOEMI') }; await subir(dia(hoy, -1)); await termina(); await p.waitForSelector(SUA + ' [data-lista-luego], ' + SUA + ' [data-lista-busca]');
    g.sinCuota = []; g.espera = 2000; await p.reload(); await p.waitForSelector(SUA + ' [data-lista-busca]'); const e3 = await texto(p, SUA); await foto(p, 'lista-7g-todos');
    ok(!/algo no está bien/i.test(e3) && !/Subir el correcto|sube el correcto/.test(e3) && !/No aparece ninguna/.test(e3) && /Buscando con más cuidado/.test(e3) && !/Leer otra vez|lectura sencilla/.test(e3), 'aunque a la primera no aparezca nadie, no se le dice «algo no está bien» ni «Subir el correcto» (ni lo que es para quien revisa)');
    await p.waitForSelector(SUA + ' [data-lista=bien]'); ok(/Aparecen las 4 personas/.test(await texto(p, SUA + ' [data-lista]')), 'y a los segundos aparecen todos'); g.espera = 0;
    await aprueba();

    // El preciso no contesta: ni la tarjeta del SUA ni la de la persona se quedan en «Buscando…»
    g.sinCuota = ['gemini-3.8-flash', 'gemini-3.6-flash']; g.respuesta = m => /lite/.test(m) ? sua3(TRES.concat('BARRAZA LIRA NOEMI')) : { personas: TRES }; await subir(dia(hoy, -1)); await termina(); await aprueba(); const VI = (await api('DOC_PERSONA_GUARDAR', PT, { nombre: 'Violeta Arce Montes', puesto: 'Tubero' })).persona;
    await p.reload(); await p.waitForSelector(SUA + ' [data-lista-luego]'); const e4 = await texto(p, SUA + ' [data-lista]'); await p.click('[data-dtab=personal]'); const e5 = await texto(p, '.dper:has-text("VIOLETA") .dper-est');
    ok(/Falta volver a buscar, con más cuidado/.test(e4) && !/Buscando/.test(e4) && /Falta buscarla en SUA/.test(e5) && !/Buscándola/.test(e5), 'si el preciso no contesta, las dos lo dicen: «' + e5 + '»'); await foto(p, 'lista-7h-luego'); g.sinCuota = []; await api('DOC_PERSONA_BAJA', PT, { id: VI.id, activo: 0 }); await p.click('[data-dtab=docs]');

    // ── 5c-2) No se copió NINGÚN nombre: se dice, se pregunta al aprobar y nadie entra hasta que se encuentre (revisión del 30/12/2026: entraban todos) ──
    g.sinCuota = ['gemini-3.8-flash', 'gemini-3.6-flash']; g.respuesta = m => /lite/.test(m) ? sua3([]) : { personas: TRES.concat('BARRAZA LIRA NOEMI') };
    await p.locator(SUA).locator('[data-subir]').first().click(); await p.waitForSelector('#dsub:not([hidden])'); const ay = await texto(p, '#dsub-ayuda'), ord = await p.evaluate(() => document.getElementById('dsub-elegir').getBoundingClientRect().left <= document.getElementById('dsub-foto').getBoundingClientRect().left && document.getElementById('dsub-elegir').getBoundingClientRect().top <= document.getElementById('dsub-foto').getBoundingClientRect().top); await foto(p, 'lista-7i-ventana'); await p.click('#dsub-no');
    ok(!/toma una foto de cada una/.test(ay) && /Si sólo lo tienes en papel, toma una foto de cada hoja/.test(ay) && ord, 'la ventana del SUA pide primero el PDF: «' + ay.slice(-90) + '»'); await p.waitForSelector('#dsub', { state: 'hidden' });
    await subir(dia(hoy, -1)); await termina(); await p.waitForSelector(SUA + ' [data-lista=sin]'); await a.reload(); await a.click('[data-tab=cola]'); await a.locator('#cola .item', { hasText: 'SUA' }).first().click(); await a.waitForSelector('#rev-personal [data-lista=sin] [data-lista-si="1"]'); const cu = await a.locator('#rev-personal [data-lista-si="1"]').count(); await foto(a, 'lista-7j-vacia');
    a.preguntas.length = 0; await a.click('#rv-aprobar'); await a.waitForFunction(() => !document.querySelector('#cola .item')); ok(cu === 4 && a.preguntas.some(x => /Todavía no se ve ningún nombre/.test(x)), 'sin ningún nombre: AVBA puede decir quién sí está, uno por uno (' + cu + '), y al aprobar se le pregunta');
    await p.reload(); await p.waitForSelector(SUA + ' [data-lista-luego]'); const v1 = await texto(p, SUA + ' [data-lista]'); await p.click('[data-dtab=personal]'); const v2 = await texto(p, '#dper-entran'), v3 = await p.locator('.dper [data-por-ver]').count(); await foto(p, 'lista-7k-vacia');
    ok(/nadie entra con este documento/.test(v1) && /^0 de 4/.test(v2) && v3 === 4, 'y mientras, no entra nadie: «' + v2.slice(0, 48) + '»'); await a.waitForSelector('#por-buscar [data-buscar]'); ok(/Todavía no se les encuentra en el que se aprobó/.test(await texto(a, '#por-buscar')), 'AVBA los tiene en su fila');
    g.sinCuota = []; await p.reload(); await p.click('[data-dtab=docs]'); await p.waitForSelector(SUA + ' [data-lista=bien]'); ok(/Aparecen las 4 personas/.test(await texto(p, SUA + ' [data-lista]')), 'cuando el preciso contesta, aparecen todos');
    // Dos intentos que no sirvieron: «Leer la lista otra vez», también desde la ventana de revisar; y la empresa tiene con qué corregir lo que se le pide
    g.respuesta = m => /lite/.test(m) ? sua3(TRES) : 'no es json'; await subir(dia(hoy, -1)); await termina(); await p.waitForFunction(() => !document.querySelector('[data-lista-busca]')); await p.reload(); await p.waitForSelector(SUA + ' [data-lista]'); await p.waitForFunction(() => !document.querySelector('[data-lista-busca]')); await p.waitForTimeout(500);
    ok(await p.locator(SUA + ' [data-subir]', { hasText: 'Subir otra vez' }).count() === 1, 'a la empresa, con uno nuevo donde falta alguien, le sale «Subir otra vez»'); await a.reload(); await a.click('[data-tab=cola]'); await a.locator('#cola .item', { hasText: 'SUA' }).first().click(); await a.waitForSelector('#rev-personal [data-lista-leer]'); g.respuesta = m => sua3(TRES.concat('BARRAZA LIRA NOEMI')); await a.click('#rev-personal [data-lista-leer]'); await a.waitForSelector('#rev-personal [data-lista=bien]'); ok(true, 'y a AVBA, al revisarlo, «Leer la lista otra vez» sí la lee'); await a.click('#rev-x');
    await aprueba();

    // ── 5d) Se corta el internet a la mitad de la búsqueda: al volver se ve lo que encontró, sin recargar ni leer otra vez (se quedaba en «Buscando…») ──
    const p2 = await pagina(b, { token: PT, rol: 'PROVEEDOR', usuario: 'montajes.demo', nombre: 'MONTAJES DEMO' }); await p2.addInitScript(() => { const st = window.setTimeout; window.setTimeout = (f, t, ...x) => st(f, t >= 5000 ? t / 25 : t, ...x); });      // las esperas largas, en corto
    g.respuesta = m => /lite/.test(m) ? sua3(TRES.concat('BARRAZA LIRA NOEMI')) : { personas: TRES.concat('BARRAZA LIRA NOEMI', 'CORDOVA NAVA SAUL') }; await subir(dia(hoy, -1)); await termina(); await aprueba(); const SA = (await api('DOC_PERSONA_GUARDAR', PT, { nombre: 'Saúl Córdova Nava', puesto: 'Tubero' })).persona; g.espera = 1500; van = delSua();
    let sinRed = false, primera = true; await p2.route('**/api/index.php*', async r => {      // la petición sí llegó al servidor; la respuesta, y todo lo que sigue, no
      if (primera && /"segunda":1/.test(r.request().postData() || '')) { primera = false; sinRed = true; r.fetch().catch(() => {}); await new Promise(x => setTimeout(x, 400)); return r.abort('internetdisconnected'); }
      return sinRed ? r.abort('internetdisconnected') : r.fallback();
    });
    await p2.goto(LAL + 'proveedor.html'); await p2.waitForSelector(SUA + ' [data-lista-busca]'); for (let i = 0; delSua() === van && i < 40; i++) await p2.waitForTimeout(100); await p2.waitForTimeout(3500);
    ok(sinRed && /Buscando/.test(await texto(p2, SUA + ' [data-lista]')), 'sin internet a la mitad: sigue diciendo que se busca'); sinRed = false; await p2.evaluate(() => window.dispatchEvent(new Event('online'))); await p2.waitForSelector(SUA + ' [data-lista=bien]', { timeout: 15000 });
    ok(/Aparecen las 5 personas/.test(await texto(p2, SUA + ' [data-lista]')) && delSua() === van + 1, 'vuelve la señal y se ve lo que encontró, sin leerlo otra vez'); await p2.context().close(); g.espera = 0; for (const x of [NO, SA]) await api('DOC_PERSONA_BAJA', PT, { id: x.id, activo: 0 });

    // ── 5e) Dos fichas casi a la vez: la respuesta que llega tarde no se pinta encima, y lo que se marca es de la que se ve ──
    const E2 = (await api('DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'Soldaduras Laguna Demo', correos: '' })).empresa || {}; const idE = n => sql(`SELECT id FROM doc_empresas WHERE nombre LIKE '${n}%'`); const tarda = async r => { if (r.request().url().includes('DOC_EMPRESA&') || /action=DOC_EMPRESA(&|$)/.test(r.request().url())) if (new RegExp('[?&]id=' + idE('Montajes Demo') + '(&|$)').test(r.request().url())) await new Promise(x => setTimeout(x, 1300)); return r.fallback(); };
    await a.reload(); await a.click('[data-tab=emp]'); await a.waitForSelector('#emp-lista [data-emp]'); await a.route('**/api/index.php?*', tarda);
    await a.evaluate(() => { const l = [...document.querySelectorAll('#emp-lista [data-emp]')], de = t => l.find(x => x.textContent.toUpperCase().includes(t)); de('MONTAJES DEMO').click(); de('SOLDADURAS').click(); });
    await a.waitForFunction(() => /SOLDADURAS/i.test(document.querySelector('#f-nombre').textContent)); await a.waitForTimeout(1800); ok(/SOLDADURAS/i.test(await texto(a, '#f-nombre')), 'se abre una y enseguida otra: se queda la última, aunque la primera conteste después');
    await a.click('#b-ficha-volver'); await a.waitForSelector('#emp-lista [data-emp]'); await a.evaluate(() => { [...document.querySelectorAll('#emp-lista [data-emp]')].find(x => /MONTAJES DEMO/i.test(x.textContent)).click(); }); await a.click('[data-tab=cola]'); await a.waitForTimeout(100);
    await a.unroute('**/api/index.php?*', tarda); await a.waitForTimeout(1500); await abre('Soldaduras'); await a.route('**/api/index.php?*', tarda);
    await a.evaluate(() => { document.querySelector('#f-doc [data-cumple]').click(); }); await a.waitForSelector('#dcum:not([hidden])'); const deQ = await texto(a, '#dcum-de'); await a.click('#dcum-ok'); await a.waitForSelector('#dcum', { state: 'hidden' });
    ok(/SOLDADURAS/i.test(deQ) && sql('SELECT DISTINCT empresa_id FROM doc_documentos WHERE esperados = 0') === idE('Soldaduras'), 'y «sí cumple» queda en la que dice la ventana: «' + deQ + '»'); await a.unroute('**/api/index.php?*', tarda);
    // Se sube desde la ficha y se regresa a la lista antes de que se termine de leer: no sale «Esa empresa no existe»
    // (Se tarda la petición, no el lector: el servidor de prueba a veces le deja la ficha al mismo proceso que está leyendo, y no se alcanzaba a ver que se lee)
    const lenta = async r => { if (/DOC_ANALIZAR/.test(r.request().postData() || '')) await new Promise(x => setTimeout(x, 3000)); return r.fallback(); }; await a.route('**/api/index.php', lenta);
    g.respuesta = bien({ que_es: 'REPSE', titular: 'SOLDADURAS LAGUNA DEMO', fecha_vencimiento: dia(hoy, 400) }); await a.locator('#f-doc .dreq:has-text("REPSE") [data-subir]').first().click(); await a.waitForSelector('#dsub:not([hidden])'); await a.fill('#dsub-vence', dia(hoy, 400)); fs.appendFileSync(HOJA, '% otro\n'); await a.setInputFiles('#dsub-a', HOJA); await a.waitForSelector('#dsub-hojas .pdf'); await a.click('#dsub-enviar'); await a.waitForSelector('#dsub', { state: 'hidden' });
    await a.waitForSelector('#f-doc [data-ia=va]'); await a.click('#b-ficha-volver'); await a.waitForFunction(() => /todo cuadra|ya se leyó|revisar|REPSE/.test((document.querySelector('#toast') || {}).textContent || '')); await a.waitForTimeout(900); ok(!/no existe/.test(await texto(a, '#toast')) && await a.isVisible('#emp-lista'), 'se regresa a la lista mientras se lee: queda el aviso bueno, «' + (await texto(a, '#toast')).slice(0, 60) + '»'); await a.unroute('**/api/index.php', lenta);
    sql("UPDATE doc_documentos SET estado = 'X' WHERE esperados = 0 OR empresa_id = " + idE('Soldaduras')); await api('DOC_EMPRESA_GUARDAR', 'tok-admin', { id: +idE('Soldaduras'), nombre: 'Soldaduras Laguna Demo', activo: 0 });

    // ── 6) Sin lectura automática, todo a mano: quién no viene, y a quién se agrega después de aprobarlo («la empresa puede ir agregando más personas… todas las demás entran excepto la que no esté») ──
    await api('DOC_IA_GUARDAR', 'tok-admin', { activa: 0 });
    const cola = async () => { await a.reload(); await a.click('[data-tab=cola]'); await a.waitForTimeout(500); }, revisa = async () => { await cola(); await a.locator('#cola .item', { hasText: 'SUA' }).click(); await a.waitForSelector('#rev-personal:not([hidden])'); };
    await p.click('[data-dtab=docs]'); await subir(dia(hoy, -2)); await revisa();
    await a.locator('#rev-personal li', { hasText: 'BRENDA' }).locator('[data-lista-si="-1"]').click();
    await a.waitForSelector('#rev-personal li.no:has-text("BRENDA")');
    ok(/No está: lo marcó/.test(await texto(a, '#rev-personal li.no')) && (await a.locator('#rev-personal li.no [data-lista-si="0"]').count()) === 1 && (await a.locator('#rev-personal [data-lista-si="1"]').count()) === 2, 'AVBA marca «No está» a quien no viene en la hoja, y lo puede quitar');
    await foto(a, 'lista-8-a-mano');
    a.preguntas.length = 0; await a.click('#rv-aprobar'); await a.waitForFunction(() => !document.querySelector('#cola .item'));
    ok(/No aparece BRENDA/.test(a.preguntas.join()), 'al aprobar se pregunta con su nombre');
    await p.reload(); await p.click('[data-dtab=docs]'); await p.waitForSelector(SUA + ' [data-lista=mano]');
    ok(/Una persona no viene en este documento/.test(await texto(p, SUA + ' [data-lista]')) && !/RAMIRO/.test(await texto(p, SUA + ' [data-lista]')), 'la empresa ve quién no viene');
    await p.waitForTimeout(1100); await api('DOC_PERSONA_GUARDAR', PT, { nombre: 'Hugo Abel Ibarra Cantú', puesto: 'Soldador' });
    await personal();
    ok((await p.locator('.dper', { hasText: 'HUGO' }).locator('[data-por-ver]').count()) === 1 && (await p.locator('.dper', { hasText: 'RAMIRO' }).locator('[data-por-ver],[data-no-viene]').count()) === 0, 'a quien agrega después: «Falta buscarla en SUA»; a los demás no les cambia nada');
    await foto(p, 'lista-9-agregada');
    await cola(); await a.waitForSelector('#por-buscar [data-buscar]');
    ok(/Busca a HUGO/.test(await texto(a, '#por-buscar')), 'AVBA lo ve en su fila');
    await foto(a, 'lista-10-buscar');
    await a.click('#por-buscar [data-buscar]'); await a.waitForSelector('#ficha:not([hidden]) li:has-text("HUGO") [data-lista-si="1"]');
    ok(/Quedó cubierta al aprobarlo/.test(await texto(a, '#ficha li:has-text("RAMIRO")')) && (await a.locator('#ficha li:has-text("RAMIRO") [data-lista-si="1"]').count()) === 0, 'en la ficha, los demás dicen «Quedó cubierta al aprobarlo»');
    await foto(a, 'lista-11-ficha');
    await a.click('#ficha li:has-text("HUGO") [data-lista-si="1"]'); await a.waitForSelector('#ficha li.si:has-text("HUGO") [data-lista-si="0"]');
    await personal(); ok((await p.locator('.dper', { hasText: 'HUGO' }).locator('[data-por-ver],[data-no-viene]').count()) === 0, 'toca «Sí está» y a esa persona ya no le falta');
    // El nuevo se regresa y el vigente sigue: se puede corregir
    await p.click('[data-dtab=docs]'); await subir(dia(hoy, -1)); await revisa();
    await a.click('#rv-observar'); await a.fill('#rv-motivo', 'Falta una hoja'); await a.click('#rv-confirmar'); await a.waitForFunction(() => !document.querySelector('#cola .item'));
    await p.reload(); await p.click('[data-dtab=docs]'); await p.waitForSelector(SUA);
    ok(/Corregir: subir otro/.test(await texto(p, SUA)) && /Vigente hasta/.test(await texto(p, SUA)), 'si AVBA regresa el nuevo, el de antes sigue valiendo y la empresa puede corregirlo');
    ok(await deLado(p) <= 0 && await deLado(a) <= 0, 'nada se sale de lado');
  } catch (e) { for (const [i, c] of b.contexts().entries()) for (const x of c.pages()) await x.screenshot({ path: `/tmp/ca-falla-${process.pid}-${i}.png` }).catch(() => {}); console.log('capturas: /tmp/ca-falla-' + process.pid + '-*.png'); throw e;
  } finally { await b.close(); await g.cerrar(); fs.writeFileSync(CONFIG, orig); }
  console.log(fallas ? `\n${fallas} FALLAS` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.log('FALLA ' + e.stack); process.exit(1); });
