// EL ADMINISTRADOR DE LA PLANTA EN EL CONTROL DOCUMENTAL, en pantalla (documental.html, js/documental.js; cuidado 51). Pedido del usuario
// (21/12/2026): «el administrador de planta también debe poder crear clientes y subir documentación o en su defecto marcar como que si cumple con
// la documentación aún cuando no se suba». En una computadora y en un teléfono: da de alta a una empresa sin cuenta, registra a una persona,
// marca «Sí cumple» un documento, todo lo de una persona y lo de la empresa, sube un archivo y quita una marca. Con las TRES plantas
// (plantas.sh). Todo inventado.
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
const HOJA_T = '/tmp/ca-doc-planta-' + process.pid + '.pdf'; process.on('exit', () => { try { fs.unlinkSync(HOJA_T); } catch (e) {} });      // una por corrida
fs.writeFileSync(HOJA_T, '%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
(async () => {
  await listaTipica(LAL);
  const b = await chromium.launch();
  try {
    const a = await pagina(b, PLANTA, 1200);
    await a.goto(LAL + 'documental.html');
    await a.waitForSelector('#b-emp-nueva:not([hidden])');
    ok(await a.isHidden('#t-cola') && await a.isHidden('#ia-c'), 'no ve «Por revisar» ni la conexión con Gemini (son de AVBA)');
    await a.click('#t-tipos');
    await a.waitForFunction(() => document.querySelectorAll('#tipos-P .tipo').length === 8);
    ok(await a.isHidden('#tipos-herr') && !(await a.$('[data-editar-t]')), 've la lista de lo que se pide, sin cambiarla');
    await a.click('#t-emp');
    await a.click('#b-emp-nueva');
    await a.fill('#e-nombre', 'Andamios Demo'); await a.check('input[name=e-quien][value=yo]');
    await foto(a, 'pla-1-nueva');
    await a.click('#e-ok');
    await a.waitForSelector('#ficha:not([hidden]) #f-doc .dreq');
    ok((await texto(a, '#f-nombre')) === 'Andamios Demo' && /Sin cuenta/.test(await texto(a, '#f-cuentas')) && await a.isHidden('#acc-v'), 'da de alta una empresa que lleva ella misma, sin cuenta');
    ok(/Mandarle su acceso/.test(await texto(a, '#b-emp-correo')), 'y después le puede mandar su acceso');
    await a.click('[data-dtab=personal]');
    await a.click('#dper-nueva');
    await a.fill('#dper-nombre', 'Marta Gómez Pérez'); await a.fill('#dper-puesto', 'Andamiera');
    await a.click('#dper-ok');
    await a.waitForSelector('#dqr:not([hidden])');
    await a.click('#dqr-x');
    ok(/0 de 1 persona puede entrar/.test(await texto(a, '#dper-entran')), 'registra a una persona: todavía no entra');

    // ── Sí cumple con todo lo suyo ──
    await a.click('[data-cumple-persona]');
    await a.waitForSelector('#dcum:not([hidden])');
    ok(/cumplen los 4/.test(await texto(a, '#dcum-ok')), '«Sí cumple con todo lo suyo»: los 4 de esa persona');
    await a.click('#dcum-chips button');
    ok((await a.inputValue('#dcum-nota')) === 'Lo vi en físico', 'con un motivo de un toque');
    await foto(a, 'pla-2-cumple');
    await a.click('#dcum-ok');
    await toast(a, /Se marcaron 4 documentos/);
    await a.waitForFunction(() => document.querySelectorAll('.dper.abierta [data-marca]').length === 4);
    ok(/Falta lo de la empresa/.test(await texto(a, '.dper.abierta')), 'quedan «✔ Cumple, sin archivo»; falta lo de la empresa');

    // ── Los de la empresa, y uno con su archivo ──
    await a.click('[data-dtab=docs]');
    await a.locator('.dreq', { hasText: 'Constancia de situación fiscal' }).locator('[data-cumple]').click();
    ok(await a.isHidden('#dcum-c-que') && (await a.inputValue('#dcum-vence')) === dia(hoy, 90), 'uno solo: con su vigencia de siempre ya puesta');
    await a.click('#dcum-ok');
    await a.waitForSelector('.dreq:has-text("Constancia de situación fiscal") [data-marca]');
    ok(/Lo marcó ADMINISTRADOR DE PLANTA/.test(await texto(a, '.dreq:has-text("Constancia de situación fiscal")')), 'dice quién lo marcó');
    await a.locator('.dreq', { hasText: 'Acta constitutiva' }).locator('[data-subir]').click();
    await a.setInputFiles('#dsub-a', HOJA_T);
    await a.waitForSelector('#dsub-hojas .pdf');
    ok(await a.isHidden('#dsub-ia'), '(sin Gemini conectado no dice nada de la lectura automática)');
    await a.click('#dsub-enviar');
    await a.waitForSelector('.dreq[data-estado=revision]:has-text("Acta constitutiva")');
    ok(true, 'sube el acta por la empresa: la revisa AVBA');
    await a.click('#dmarcar-todo');
    await a.waitForSelector('#dcum:not([hidden])');
    await foto(a, 'pla-3-todo');
    ok(/cumplen los 6/.test(await texto(a, '#dcum-ok')) && /Los de la empresa/.test(await texto(a, '#dcum-que')), '«Marcar que cumple»: los 6 que le faltan a la empresa');
    ok(/También el que está en revisión/.test(await texto(a, '#dcum-c-rev')) && !(await a.isChecked('#dcum-rev')), 'el que AVBA está revisando, sólo si se pide');
    await a.check('#dcum-rev'); ok(/cumplen los 7/.test(await texto(a, '#dcum-ok')), 'pidiéndolo, los 7'); await foto(a, 'pla-3b-revision');
    await a.click('#dcum-ok');
    await a.waitForFunction(() => /1 de 1 persona puede entrar|Al día/.test(document.body.textContent) && document.querySelectorAll('[data-dpanel=docs] [data-marca]').length === 8);
    await a.click('[data-dtab=personal]');
    ok(/✔ Puede entrar/.test(await texto(a, '.dper')) && sql(`SELECT COUNT(*) FROM doc_documentos WHERE esperados = 0 AND estado = 'A'`) === '12', 'todo marcado: Marta ya puede entrar, sin archivos');
    await a.click('[data-dtab=docs]');
    await foto(a, 'pla-4-al-dia');

    // ── Quitar una marca (y la otra puerta: el teléfono) ──
    await a.locator('.dreq', { hasText: 'REPSE' }).locator('[data-nocumple]').click();
    await a.waitForSelector('.dreq[data-estado=falta]:has-text("REPSE")');
    ok(/la caseta no lo deja entrar|su personal no entra/.test(a.preguntas.slice(-1)[0]), 'quitar una marca avisa que ya no entran: «' + a.preguntas.slice(-1)[0].slice(0, 90) + '…»');
    const t = await pagina(b, PLANTA);
    await t.goto(LAL + 'documental.html');
    await t.waitForSelector('#emp-lista [data-emp]');
    ok(/0 de 1 persona puede entrar/.test(await texto(t, '#emp-lista')), 'en el teléfono: la empresa y cuántos entran');
    ok(await deLado(t) <= 0 && await t.$$eval('.tabs [data-tab]:not([hidden])', l => l.every(x => x.getBoundingClientRect().right <= innerWidth)), 'las pestañas completas, nada de lado');
    await foto(t, 'pla-5-empresas');
    await t.click('#emp-lista [data-emp]');
    await t.waitForSelector('#f-doc .dreq');
    ok(await deLado(t) <= 0, 'la ficha cabe en el teléfono');
    await foto(t, 'pla-6-ficha');
    await t.locator('.dreq', { hasText: 'REPSE' }).locator('[data-cumple]').click();
    await t.waitForSelector('#dcum:not([hidden])');
    ok(await t.evaluate(() => { const r = document.querySelector('#dcum .dventana').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight + 1; }), 'la ventana de «Sí cumple» también');
    await foto(t, 'pla-7-cumple');
    await t.keyboard.press('Escape');
    ok(await t.isHidden('#dcum'), 'Esc la cierra');
  } catch (e) { for (const [i, c] of b.contexts().entries()) for (const x of c.pages()) await x.screenshot({ path: `/tmp/ca-falla-${process.pid}-${i}.png` }).catch(() => {}); console.log('capturas: /tmp/ca-falla-' + process.pid + '-*.png'); throw e;
  } finally { await b.close(); }
  console.log(fallas ? `\n${fallas} FALLAS` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.log('FALLA ' + e.stack); process.exit(1); });
