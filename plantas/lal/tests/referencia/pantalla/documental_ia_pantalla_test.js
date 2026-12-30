// LA LECTURA AUTOMÁTICA CON GEMINI, en pantalla (documental.html, proveedor.html, js/documental.js; api/Gemini.php; cuidado 51). Pedido del
// usuario (21/12/2026): «Debemos conectar la API de Gemini para que analice los documentos de manera automática». Con un Gemini de PRUEBA
// (gemini_falso.mjs): Administración lo conecta; la empresa sube un documento y ve al momento lo que encontró; la revisión lo ve en la fila y
// junto a las hojas, con «Usar» esa fecha; lo que llegó sin leerse se lee en la fila; y con «Regresa lo que está mal», la empresa pide que lo
// revise AVBA. Con las TRES plantas (plantas.sh). Todo inventado.
const { chromium } = require('playwright');
const { listaTipica } = require('./lista_tipica.js');
const { execSync } = require('child_process');
const fs = require('fs');
const B = 'http://localhost:8796/', LAL = B + 'controlaccesos-lal/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_lal -e "${q}"`).toString().trim();
const texto = async (p, sel) => ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const dia = (f, n) => new Date(new Date(f + 'T12:00:00Z').getTime() + n * 86400e3).toISOString().slice(0, 10);
const ADMIN = { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' }, PLANTA = { token: 'tok-planta', rol: 'PLANTA', usuario: 'planta', nombre: 'ADMINISTRADOR DE PLANTA' };
const api = async (accion, tok, payload = {}) => (await fetch(LAL + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
const CAP = process.env.CA_CAPTURAS;
const foto = async (p, n) => { if (CAP) await p.screenshot({ path: CAP + '/' + n + '.png', fullPage: true }); };
const deLado = p => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
/** Las preguntas del navegador (confirm) que salieron en una página, para revisarlas; se aceptan salvo p.decirNo */
async function pagina(b, s, ancho = 390) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: ancho > 600 ? 900 : 844 }, timezoneId: 'America/Mexico_City', acceptDownloads: true });
  if (s) await ctx.addInitScript(s => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_lal_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, s);
  ctx.setDefaultTimeout(8000);
  const p = await ctx.newPage();
  p.preguntas = []; p.decirNo = false;
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => { p.preguntas.push(d.message()); return p.decirNo ? d.dismiss() : d.accept(); });
  return p;
}
async function entrar(b, usuario, pass, re, ancho) {
  const p = await pagina(b, null, ancho);
  await p.goto(LAL + 'login.html');
  await p.waitForSelector('#f-login:not([hidden])');
  await p.waitForTimeout(150);
  await p.fill('#usuario', usuario); await p.fill('#password', pass);
  await Promise.all([p.waitForURL(re, { timeout: 8000 }), p.click('#b-login')]);
  return p;
}
async function toast(p, re) {
  await p.waitForFunction(r => { const t = document.getElementById('toast'); return t && !t.hidden && new RegExp(r).test(t.textContent); }, re.source, { timeout: 6000 }).catch(async e => { throw new Error('el aviso no dice ' + re + ': «' + await texto(p, '#toast') + '»'); });
  return texto(p, '#toast');
}
const PUERTO_G = 8796 + 5, CONFIG = '/tmp/ca-plantas/controlaccesos-lal/config/config.php';
const HOJA_T = '/tmp/ca-doc-ia-' + process.pid + '.pdf'; process.on('exit', () => { try { fs.unlinkSync(HOJA_T); } catch (e) {} });      // una por corrida
fs.writeFileSync(HOJA_T, '%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
(async () => {
  const { geminiFalso, bien } = await import('./gemini_falso.mjs');
  const orig = fs.readFileSync(CONFIG, 'utf8');
  fs.writeFileSync(CONFIG, orig + `\ndefine('GEMINI_URL', 'http://127.0.0.1:${PUERTO_G}');\n`);
  const g = await geminiFalso({ puerto: PUERTO_G });
  await listaTipica(LAL);
  await api('DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'Montajes Demo', correos: '', usuario: 'montajes.demo', password: 'Muro-Alto-26' });
  const b = await chromium.launch();
  try {
    // ── 1) Administración lo conecta ──
    const a = await pagina(b, ADMIN, 1280);
    await a.goto(LAL + 'documental.html');
    await a.waitForSelector('#ia-c:not([hidden])');
    ok(/sin conectar/.test(await texto(a, '#ia-tx')) && (await texto(a, '#b-ia')) === 'Conectar la lectura', 'en «Por revisar»: sin conectar, «Conectar la lectura»');
    await Promise.all([a.waitForURL(/gemini\.html/), a.click('#b-ia')]);
    await a.waitForSelector('#f-clave:not([hidden])');
    await a.fill('#clave', g.clave); await a.click('#b-clave');
    await a.waitForFunction(() => /Funcionando/.test(document.getElementById('e-tit').textContent));
    ok(/documental\.html/.test(await a.getAttribute('#atras', 'href')), 'se conecta en su apartado (gemini.html), que regresa al control documental');
    await Promise.all([a.waitForURL(/documental\.html/), a.click('#atras')]);
    await a.waitForFunction(() => /encendida, sólo avisa/.test(document.getElementById('ia-tx').textContent));
    ok(await texto(a, '#b-ia') === 'Configurar', 'conectado: «' + (await texto(a, '#ia-tx')) + '»');

    // ── 2) La empresa sube y ve lo que encontró ──
    const p = await entrar(b, 'montajes.demo', 'Muro-Alto-26', /proveedor\.html/);
    await p.waitForSelector('#doc .dreq');
    const subir = async (nombre, fecha) => {
      await p.locator('[data-dpanel=docs] .dreq', { hasText: nombre }).locator('[data-subir]').first().click();
      await p.waitForSelector('#dsub:not([hidden])');
      if (fecha) await p.fill('#dsub-fecha', fecha);
      fs.appendFileSync(HOJA_T, '% otro\n'); await p.setInputFiles('#dsub-a', HOJA_T);
      await p.waitForSelector('#dsub-hojas .pdf');
      await p.click('#dsub-enviar');
      await p.waitForSelector('#dsub', { state: 'hidden' });
    };
    const SAT = '.dreq:has-text("Opinión de cumplimiento del SAT")';
    g.respuesta = bien({ que_es: 'Opinión de cumplimiento', titular: 'MONTAJES DEMO', fecha_documento: dia(hoy, -5), resultado: 'favorable', resultado_texto: 'Positiva' });
    g.espera = 3000;      // con la máquina cargada, 900 ms no alcanzaban para ver «Leyendo el documento…»
    await p.locator(SAT).locator('[data-subir]').click();
    await p.waitForSelector('#dsub:not([hidden])');
    ok(/el sistema te dice al momento/.test(await texto(p, '#dsub-ia')), 'antes de mandarlo se le dice que se revisa al momento');
    for (const f of ['proveedor.html', 'js/documental.js']) ok(!/gemini|google|inteligencia artificial/i.test(await (await fetch(LAL + f)).text()), f + ': lo que abre la empresa no nombra a quien hace la lectura (cuidado 61)');
    await foto(p, 'ia-2-subir');
    await p.click('#dsub-no');
    await subir('Opinión de cumplimiento del SAT', dia(hoy, -5));
    await p.waitForSelector(SAT + ' [data-ia=va]');
    ok(true, 'mientras: «🤖 Leyendo el documento…»');
    await p.waitForSelector(SAT + ' [data-ia=bien]');
    ok(/todo cuadra/.test(await texto(p, SAT)) && /Falta que lo apruebe AVBA/.test(await texto(p, SAT)), 'lo que encontró: todo cuadra; falta AVBA');
    g.espera = 0;
    g.respuesta = bien({ que_es: 'Constancia de situación fiscal', titular: 'MONTAJES DEMO', fecha_documento: dia(hoy, -400) });
    await subir('Constancia de situación fiscal', dia(hoy, -2));
    const CSF = '.dreq:has-text("Constancia de situación fiscal")';
    await p.waitForSelector(CSF + ' [data-ia=mal]');
    ok(/Ya venció/.test(await texto(p, CSF)) && /Subir el correcto/.test(await texto(p, CSF)), 'uno vencido: lo dice al momento y deja subir el correcto');
    await foto(p, 'ia-3-portal');
    ok(await deLado(p) <= 0, 'nada se sale de lado en el teléfono');

    // ── 3) La revisión lo ve ──
    g.respuesta = bien({ que_es: 'Acta', titular: 'MONTAJES DEMO', rfc: 'MDE010203AB1' });
    const PT = (await api('LOGIN', '', { usuario: 'montajes.demo', password: 'Muro-Alto-26' })).token;
    const tipos = (await api('DOC_TIPOS', 'tok-admin')).tipos, acta = tipos.find(t => /Acta/.test(t.nombre)).id;
    await api('DOC_SUBIR', PT, { uid: 'sin-leer-0001', tipo_id: acta, archivos: 1 });
    const fd = new FormData(); fd.append('action', 'DOC_ARCHIVO'); fd.append('uid', 'sin-leer-0001'); fd.append('n', '1'); fd.append('archivo', new Blob([fs.readFileSync(HOJA_T)], { type: 'application/pdf' }), 'a.pdf');
    await fetch(LAL + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer ' + PT }, body: fd });
    await a.reload();
    await a.waitForFunction(() => document.querySelectorAll('#cola .item').length === 3 && document.querySelectorAll('#cola [data-ia=bien]').length === 2);
    ok((await a.$$('#cola [data-ia=mal]')).length === 1, 'la fila dice cómo salió cada uno; el que llegó sin leerse se leyó ahí');
    await foto(a, 'ia-4-cola');
    await a.locator('#cola .item', { hasText: 'Constancia de situación fiscal' }).click();
    await a.waitForSelector('#rev-ia:not([hidden]) li.mal');
    const t = await texto(a, '#rev-ia');
    ok(/Algo no está bien/.test(t) && /MONTAJES DEMO/.test(t) && /Es una ayuda y se puede equivocar/.test(t), 'junto a las hojas: el dictamen, los datos que leyó y que es una ayuda');
    await foto(a, 'ia-5-revisar');
    await a.click('#rev-ia [data-usar]');
    ok((await a.inputValue('#rv-fecha')) === dia(hoy, -400), '«Usar» pone la fecha que dice el documento');
    g.respuesta = bien({ que_es: 'Constancia de situación fiscal', titular: 'MONTAJES DEMO', fecha_documento: dia(hoy, -2) });
    await a.click('#rev-ia [data-leer]');
    await a.waitForSelector('#rev-ia li.bien');
    await a.waitForFunction(() => /Todo cuadra/.test(document.getElementById('rev-ia').textContent));
    ok(true, '«Leer otra vez»');
    await a.click('#rev-x');

    // ── 4) Regresa solo lo que está mal ──
    await api('DOC_IA_GUARDAR', 'tok-admin', { modo: 'observa' });
    await a.reload(); await a.waitForFunction(() => /regresa solo lo que está mal/.test(document.getElementById('ia-tx').textContent));
    g.respuesta = bien({ que_es: 'Recibo de luz', es_lo_pedido: 'no' });
    await subir('SUA', dia(hoy, -1));
    const SUA = '.dreq:has-text("SUA")';
    await p.waitForSelector(SUA + '[data-estado=observado]');
    ok(/Recibo de luz/.test(await texto(p, SUA)) && /Pedir que lo revise AVBA/.test(await texto(p, SUA)), 'el que está mal regresa solo con su motivo y «Pedir que lo revise AVBA»');
    await foto(p, 'ia-7-regresado');
    await p.click(SUA + ' [data-pedir]');
    await p.waitForSelector(SUA + '[data-estado=revision]');
    ok(/Va a revisarlo una persona de AVBA/.test(await texto(p, SUA)), 'y vuelve a la fila para una persona');
    await a.reload();
    await a.waitForSelector('#cola [data-ia=pedido]');
    ok(true, 'la revisión ve que la empresa lo pidió');

    // ── 5) La fila cambia sola mientras se revisa: lo que se ve es lo que se decide ──
    const PDF0 = fs.readFileSync(HOJA_T), nuevos = ['REPSE', 'IMSS', 'INFONAVIT'].map(x => tipos.find(t => t.ambito === 'E' && t.nombre.includes(x)));
    for (const [i, x] of nuevos.entries()) {
      await api('DOC_SUBIR', PT, { uid: 'fila-000' + i, tipo_id: x.id, archivos: 1, fecha: dia(hoy, -1), vence: dia(hoy, 300) });
      const f = new FormData(); f.append('action', 'DOC_ARCHIVO'); f.append('uid', 'fila-000' + i); f.append('n', '1'); f.append('archivo', new Blob([PDF0, '% ' + i], { type: 'application/pdf' }), 'a.pdf');
      await fetch(LAL + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer ' + PT }, body: f });
    }
    g.respuesta = bien({ que_es: 'Recibo de luz', es_lo_pedido: 'no' }); g.espera = 1500;
    const estado = i => sql(`SELECT estado FROM doc_documentos WHERE uid = 'fila-000${i}'`);
    await a.reload();
    await a.locator('#cola .item', { hasText: nuevos[1].nombre }).click();
    await a.click('#rv-observar'); await a.fill('#rv-motivo', 'Lo estoy escribiendo');
    for (let i = 0; i < 60 && estado(0) !== 'O'; i++) await a.waitForTimeout(100);
    await a.waitForFunction(n => !document.querySelector('#cola').textContent.includes(n), nuevos[0].nombre);
    ok(estado(1) === 'P' && (await texto(a, '#rev-tit')).startsWith(nuevos[1].nombre) && (await a.inputValue('#rv-motivo')) === 'Lo estoy escribiendo', 'otro de la fila se decidió solo: el abierto sigue ahí, con lo que se estaba escribiendo');
    await a.waitForFunction(() => /ya no espera revisión/.test(document.getElementById('rv-err').textContent));
    ok(estado(1) === 'O' && (await texto(a, '#rev-tit')).startsWith(nuevos[1].nombre) && await a.isDisabled('#rv-aprobar') && await a.isDisabled('#rv-confirmar'), 'si el abierto se decide solo, se dice y ya no se puede tocar (no brinca a otro)');
    ok(/Recibo de luz/.test(await texto(a, '#rev-ia')) && await a.evaluate(() => { const c = document.getElementById('rv-err').getBoundingClientRect(); return c.top >= 0 && c.bottom <= innerHeight; }), 'con lo que encontró y el aviso a la vista');
    await foto(a, 'ia-8-ya-no-espera');
    g.espera = 0;
    await a.waitForFunction(() => document.querySelectorAll('#cola .item').length > 0 && !document.querySelector('#cola [data-ia=va]'));
    const antes = await texto(a, '#rev-tit');
    await a.click((await a.isDisabled('#rev-sig')) ? '#rev-ant' : '#rev-sig');
    ok((await texto(a, '#rev-tit')) !== antes && await a.isDisabled('#rv-aprobar') && await a.isHidden('#rv-err'), 'con las flechas se pasa a otro que sí espera; sus botones se encienden un momento después (un doble clic no aprueba el que sigue)');
    await a.waitForFunction(() => !document.getElementById('rv-aprobar').disabled, null, { timeout: 3000 }); ok(true, 'y ya se puede decidir');
    await a.click('#rev-x');
    // Uno que no se puede leer no detiene a los demás: antes la fila se quedaba parada en él
    const otros = ['Constancia de situaci', 'Acta constitutiva', 'Póliza de resp'].map(x => tipos.find(t => t.ambito === 'E' && t.nombre.startsWith(x)));
    for (const [i, x] of otros.entries()) {
      await api('DOC_SUBIR', PT, { uid: 'sola-000' + i, tipo_id: x.id, archivos: 1, fecha: dia(hoy, -1), vence: dia(hoy, 300) });
      const f = new FormData(); f.append('action', 'DOC_ARCHIVO'); f.append('uid', 'sola-000' + i); f.append('n', '1'); f.append('archivo', new Blob([PDF0, '% sola ' + i], { type: 'application/pdf' }), 'a.pdf');
      await fetch(LAL + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer ' + PT }, body: f });
    }
    const leidos = () => sql(`SELECT GROUP_CONCAT(COALESCE(a.estado, '-') ORDER BY d.id) FROM doc_documentos d LEFT JOIN doc_analisis a ON a.documento_id = d.id WHERE d.uid LIKE 'sola-%'`);
    g.fallar = [400, 400, 400]; await a.reload(); for (let i = 0; i < 80 && leidos() !== 'error,ok,ok'; i++) await a.waitForTimeout(100);
    ok(leidos() === 'error,ok,ok', 'si uno no se puede leer, la fila sigue con los demás (' + leidos() + ')');
    ok(await deLado(p) <= 0 && await deLado(a) <= 0, 'nada se sale de lado');
  } catch (e) { for (const [i, c] of b.contexts().entries()) for (const x of c.pages()) await x.screenshot({ path: `/tmp/ca-falla-${process.pid}-${i}.png` }).catch(() => {}); console.log('capturas: /tmp/ca-falla-' + process.pid + '-*.png'); throw e;
  } finally { await b.close(); await g.cerrar(); fs.writeFileSync(CONFIG, orig); }
  console.log(fallas ? `\n${fallas} FALLAS` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.log('FALLA ' + e.stack); process.exit(1); });
