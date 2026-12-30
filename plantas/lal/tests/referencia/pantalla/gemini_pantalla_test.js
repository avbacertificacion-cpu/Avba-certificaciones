// EL APARTADO DE GEMINI, en pantalla (gemini.html, sólo Administración AVBA en la planta con el control documental; cuidado 51). Pedido del
// usuario (22/12/2026): «crees un apartado donde yo pueda ingresar los datos de Gemini a mi API… sin tener que entrar en el servidor de
// Hostinger y editar el config… que ese apartado esté actualizado, ya que Gemini normalmente cambia los nombres de sus modelos». Con un Gemini
// de PRUEBA: se llega desde el menú, se pega la clave en un teléfono, se elige el modelo de la lista de Google, se prueba, el aviso cuando
// Google cambia uno, el límite, apagarla y quitarla; en rojo en el menú si dejó de leer. Contra la planta LAL (plantas.sh). Todo inventado.
const { chromium } = require('playwright');
const fs = require('fs');
const { execSync } = require('child_process');
const LAL = 'http://localhost:8796/controlaccesos-lal/';
const PUERTO_G = 8796 + 5, CONFIG = '/tmp/ca-plantas/controlaccesos-lal/config/config.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const texto = async (p, sel) => ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const sql = q => execSync('mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_lal', { input: q }).toString().trim();
const CAP = process.env.CA_CAPTURAS;
const foto = async (p, n) => { if (CAP) { await p.waitForTimeout(250); await p.screenshot({ path: CAP + '/' + n + '.png', fullPage: true }); } };
const deLado = p => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const ADMIN = { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' }, PLANTA = { token: 'tok-planta', rol: 'PLANTA', usuario: 'planta', nombre: 'ADMINISTRADOR DE PLANTA' };
async function pagina(b, s, ancho = 390) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: ancho > 600 ? 900 : 844 }, timezoneId: 'America/Mexico_City', deviceScaleFactor: CAP ? 2 : 1 });
  if (s) await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, ['ca_lal_sesion', s]);
  ctx.setDefaultTimeout(9000);
  const p = await ctx.newPage(); p.preguntas = []; p.decirNo = false;
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => { p.preguntas.push(d.message()); return p.decirNo ? d.dismiss() : d.accept(); });
  return p;
}
const espera = (p, sel, re) => p.waitForFunction(([s, r]) => { const e = document.querySelector(s); return e && !e.closest('[hidden]') && new RegExp(r).test(e.textContent); }, [sel, re.source])
  .catch(async () => { throw new Error(sel + ' no dice ' + re + ': «' + await texto(p, sel) + '»'); });

(async () => {
  const { geminiFalso } = await import('./gemini_falso.mjs');
  const orig = fs.readFileSync(CONFIG, 'utf8');
  fs.writeFileSync(CONFIG, orig + `\ndefine('GEMINI_URL', 'http://127.0.0.1:${PUERTO_G}');\n`);
  const g = await geminiFalso({ puerto: PUERTO_G });
  Object.assign(g.nombres, { 'gemini-3.5-flash-lite': 'Gemini 3.5 Flash-Lite', 'gemini-3.8-flash': 'Gemini 3.8 Flash', 'gemini-3.6-flash': 'Gemini 3.6 Flash' });
  const b = await chromium.launch();
  try {
    // ── 1) Desde el menú, en un teléfono ──
    const p = await pagina(b, ADMIN);
    await p.goto(LAL + 'index.html');
    await p.waitForSelector('#m-gemini:not([hidden])');
    await espera(p, '#m-gemini-tx', /Falta pegar su clave/); ok(true, 'el menú de Administración dice que falta: «' + await texto(p, '#m-gemini-tx') + '» (cuidado 61)');
    await Promise.all([p.waitForURL(/gemini\.html/), p.click('#m-gemini')]);
    await espera(p, '#e-tit', /Sin conectar/);
    ok(await p.isVisible('#f-clave') && await p.isHidden('#conectada') && /Activa la facturación/.test(await texto(p, '#como')) && await p.isVisible('#como ol') && (await p.getAttribute('#como a', 'href')).startsWith('https://aistudio.google.com/'),
      'sin conectar: sólo la clave, con los pasos (la versión de paga) y el enlace a Google');
    ok(await deLado(p) <= 0, 'en el teléfono nada se sale de lado'); await foto(p, 'gem-1-sin-conectar');
    await p.click('#b-clave'); ok(/Pega la clave/.test(await texto(p, '#k-err')), 'sin clave no se guarda');
    await p.fill('#clave', 'clave-equivocada-de-prueba-99'); await p.click('#b-clave');
    await espera(p, '#k-err', /no acepta esa clave/); ok(true, 'una equivocada: «' + await texto(p, '#k-err') + '»');
    await p.click('#b-ver'); ok(await p.getAttribute('#clave', 'type') === 'text', 'el ojo la enseña para revisarla');
    await p.fill('#clave', g.clave); await p.fill('#nota', 'Proyecto AVBA'); await p.click('#b-clave');
    await espera(p, '#e-tit', /Funcionando/);
    ok(/gemini-3\.5-flash-lite/.test(await texto(p, '#e-datos')) && /termina en 0001 · Proyecto AVBA/.test(await texto(p, '#k-tx')) && await p.isHidden('#f-clave') && await p.inputValue('#clave') === '' && await p.getAttribute('#clave', 'type') === 'password',
      'conectada: «' + await texto(p, '#k-tx') + '»');
    ok(!(await p.content()).includes(g.clave) && !(await p.evaluate(() => JSON.stringify(localStorage))).includes(g.clave), 'la clave no queda en la página ni en el teléfono');

    // ── 2) El modelo: la lista de Google de este momento ──
    await espera(p, '#m-cuando', /Lista de Google hoy a las/);
    ok(await p.isChecked('input[name=eleccion][value=basico]') && /Hoy: gemini-3\.5-flash-lite/.test(await texto(p, '#m-opc')) && /Hoy: gemini-3\.8-flash/.test(await texto(p, '#m-opc')), 'el básico automático ya elegido, y dice cuál es hoy cada uno');
    await foto(p, 'gem-2-conectada');
    await p.check('input[name=eleccion][value=fijo]');
    const grupos = await p.$$eval('#m-lista optgroup', l => l.map(x => x.label + ': ' + [...x.children].map(o => o.textContent).join(', ')));
    ok(grupos.length === 3 && /Gemini 3\.5 Flash-Lite/.test(grupos[0]) && /\(de prueba\)/.test(grupos[1]) && !/tts/i.test(grupos.join()), 'la lista, por tipo: ' + grupos.join(' | '));
    await p.selectOption('#m-lista', 'gemini-3.6-flash');
    ok(/gemini-3\.6-flash/.test(await texto(p, '#m-desc')), 'con su nombre exacto'); await foto(p, 'gem-3-elegir'); ok(await deLado(p) <= 0, '(sin salirse de lado)');
    await p.selectOption('#m-lista', '*'); await p.fill('#m-otro', 'gemini-9-inventado'); await p.click('#b-modelo');
    await espera(p, '#m-err', /no existe o ya no se puede usar/); ok(true, 'uno escrito que no existe: «' + await texto(p, '#m-err') + '»');
    await p.selectOption('#m-lista', 'gemini-3.6-flash'); await p.click('#b-modelo');
    await espera(p, '#e-datos', /gemini-3\.6-flash/); ok(await p.isChecked('input[name=eleccion][value=fijo]'), 'el elegido queda en uso');
    g.modelos.push('gemini-4-flash'); await p.click('#b-lista'); await espera(p, '#toast', /La lista está al día/);
    ok(await p.$eval('#m-lista', s => s.value) === 'gemini-3.6-flash' && await p.$('#m-lista option[value="gemini-4-flash"]') && /Hoy: gemini-3\.8-flash, unos 9 centavos por hoja/.test(await texto(p, '#m-hoy-preciso')), '«Actualizar la lista» trae el que Google acaba de sacar, sin perder lo elegido; el automático no se va a él: no se sabe cuánto cobra (cuidado 73)');
    ok(/Cuesta unos 9 centavos por hoja/.test(await texto(p, '#m-desc')) && /unos 2 centavos por hoja/.test(await texto(p, '#m-hoy-basico')), 'cada modelo dice lo que cuesta una hoja');
    await p.selectOption('#m-lista', 'gemini-4-flash'); ok(/No se sabe cuánto cobra/.test(await texto(p, '#m-desc')), 'y del nuevo, que no se sabe'); await p.selectOption('#m-lista', 'gemini-3.6-flash');

    // ── 3) Google retira el elegido: «Probar ahora» lo arregla y avisa ──
    g.modelos = g.modelos.filter(x => x !== 'gemini-3.6-flash'); await p.click('#b-probar');
    await espera(p, '#e-prueba', /Funciona/);
    ok(/gemini-3\.8-flash/.test(await texto(p, '#e-prueba')) && /retiró el modelo «gemini-3\.6-flash»/.test(await texto(p, '#e-cambio')) && await p.isChecked('input[name=eleccion][value=preciso]'), '«' + await texto(p, '#e-cambio') + '»');
    await p.evaluate(() => window.scrollTo(0, 0)); await foto(p, 'gem-4-cambio');
    await p.click('#b-enterado'); await p.waitForSelector('#e-cambio', { state: 'hidden' }); ok(true, '«Enterado» quita el aviso');
    ok(await p.isHidden('#m-listas-c'), 'con el preciso para todo, no se pregunta por las listas');
    await p.check('input[name=eleccion][value=basico]'); await p.click('#b-modelo'); await espera(p, '#e-datos', /gemini-3\.5-flash-lite/);
    // (cuidado 73) El SUA, la carta y lo médico: primero el básico, y el preciso sólo si no bastó
    ok(await p.isVisible('#m-listas-c') && await p.isChecked('input[name=lista][value=ahorro]') && /Recomendado/.test(await texto(p, '#m-listas')) && /sin costo/.test(await texto(p, '#m-listas-c')), 'el SUA, la carta y lo médico: por omisión, primero el básico');
    await p.evaluate(() => document.getElementById('m-listas-c').scrollIntoView()); await foto(p, 'gem-3b-listas'); ok(await deLado(p) <= 0, '(sin salirse de lado)');
    await p.check('input[name=lista][value=mismo]'); await p.click('#b-modelo'); await espera(p, '#toast', /Listo/); await p.reload(); await espera(p, '#e-datos', /gemini-3\.5-flash-lite/); ok(await p.isChecked('input[name=lista][value=mismo]'), 'se puede cambiar, y queda guardado');
    await p.check('input[name=lista][value=ahorro]'); await p.click('#b-modelo'); await espera(p, '#toast', /Listo/);

    // El que se usa cuesta menos que el más nuevo: se queda, y «Hoy:» dice el que de verdad se usa
    g.modelos.push('gemini-3.1-flash-lite'); sql("UPDATE ca_ajustes SET valor = 'gemini-3.1-flash-lite' WHERE clave = 'ia_modelo'"); await p.reload(); await espera(p, '#m-hoy-basico', /Hoy: gemini-3\.1-flash-lite/); await p.check('input[name=lista][value=siempre]'); await p.click('#b-modelo'); await espera(p, '#toast', /se sigue usando gemini-3\.1-flash-lite/);
    ok(sql("SELECT valor FROM ca_ajustes WHERE clave = 'ia_modelo'") === 'gemini-3.1-flash-lite' && /Hoy: gemini-3\.1-flash-lite/.test(await texto(p, '#m-hoy-basico')), 'al cambiar sólo las listas, el modelo se queda (el más nuevo cuesta más), y «Hoy:» dice el que se usa');
    await p.check('input[name=lista][value=ahorro]'); await p.click('#b-modelo'); await espera(p, '#toast', /Listo/);
    // Falta sólo el preciso: en ámbar, sin decir que no lee
    sql("INSERT INTO ca_ajustes (clave, valor, actualizado) VALUES ('ia_falla', '2026-12-30 08:00:00|El modelo preciso no contestó: está saturado.', NOW()) ON DUPLICATE KEY UPDATE valor = VALUES(valor)"); await p.reload(); await espera(p, '#e-tit', /Funcionando, pero sin el modelo preciso/); ok(await p.$eval('#estado', e => e.className) === 'est ojo', 'si falla sólo el preciso: «' + await texto(p, '#e-tit') + '», en ámbar'); await p.evaluate(() => window.scrollTo(0, 0)); await foto(p, 'gem-3c-sin-preciso');
    const mm = await pagina(b, ADMIN); await mm.goto(LAL + 'index.html'); await espera(mm, '#m-gemini-tx', /Se está leyendo, aunque no del todo bien/); ok(!/No está leyendo/.test(await texto(mm, '#m-gemini-tx')) && await mm.$eval('#m-gemini-tx', e => e.style.color) === 'var(--ambar)', 'y el menú, igual: «' + await texto(mm, '#m-gemini-tx') + '»'); await mm.goto(LAL + 'documental.html'); await espera(mm, '#ia-tx', /Se está leyendo, aunque no del todo bien/); ok(!/No está leyendo/.test(await texto(mm, '#ia-tx')), 'y el control documental'); await mm.context().close();
    sql("DELETE FROM ca_ajustes WHERE clave = 'ia_falla'"); g.modelos = g.modelos.filter(x => x !== 'gemini-3.1-flash-lite'); await p.click('#b-probar'); await espera(p, '#e-tit', /Funcionando$/); await p.click('#b-enterado').catch(() => {});

    // ── 4) Qué hace y el límite ──
    p.decirNo = true; await p.check('input[name=modo][value=aprueba]'); await p.click('#b-modo');
    ok(/sin que nadie de AVBA los haya visto/.test(p.preguntas.slice(-1)[0]), 'aprobar solo pregunta antes'); p.decirNo = false;
    await p.check('input[name=modo][value=observa]'); await p.click('#b-modo'); await espera(p, '#toast', /Se guardó/);
    await p.fill('#tope', '0'); await p.click('#b-tope'); await espera(p, '#t-err', /del 1 al 5,000/); ok(true, 'el límite: «' + await texto(p, '#t-err') + '»');
    await p.fill('#tope', '250'); await p.click('#b-tope'); await espera(p, '#e-datos', /0 de 250/); ok(await p.isHidden('#t-err'), '250 documentos al día');
    await p.reload(); await espera(p, '#e-datos', /0 de 250/);
    ok(await p.isChecked('input[name=modo][value=observa]') && await p.inputValue('#tope') === '250', 'al volver a abrir, todo sigue guardado');

    // ── 5) Si deja de leer: aquí y en el menú ──
    const clave = g.clave; g.clave = 'otra-clave-distinta-de-prueba-22'; await p.click('#b-probar'); await espera(p, '#e-tit', /Con un problema/);
    ok(/no acepta esa clave/.test(await texto(p, '#e-tx')), 'dice qué pasa: «' + await texto(p, '#e-tx') + '»'); await p.evaluate(() => window.scrollTo(0, 0)); await foto(p, 'gem-5-problema');
    await p.goto(LAL + 'index.html'); await espera(p, '#m-gemini-tx', /No está leyendo/); ok(true, 'el menú: «' + await texto(p, '#m-gemini-tx') + '»'); await foto(p, 'gem-6-menu');
    const a = await pagina(b, ADMIN, 1280); await a.goto(LAL + 'documental.html'); await espera(a, '#ia-tx', /No está leyendo/); ok(true, 'y «Por revisar» también');
    g.clave = clave; await p.goto(LAL + 'gemini.html'); await espera(p, '#e-tit', /Con un problema/); await p.click('#b-probar'); await espera(p, '#e-tit', /Funcionando/); ok(true, 'al arreglarse, vuelve a «Funcionando»');

    // ── 6) Apagarla, cambiar la clave y quitarla (en la computadora) ──
    await a.goto(LAL + 'gemini.html'); await espera(a, '#m-cuando', /Lista de Google/); await foto(a, 'gem-7-computadora');
    await a.click('#b-activa'); await espera(a, '#e-tit', /Apagada/); await a.click('#b-activa'); await espera(a, '#e-tit', /Funcionando/); ok(/a mano hasta que la enciendas/.test(a.preguntas[0]), 'se apaga (pregunta antes) y se enciende');
    await a.click('#b-cambiar'); ok(await a.isVisible('#f-clave') && await a.inputValue('#nota') === 'Proyecto AVBA', '«Cambiar la clave» abre el campo'); await a.click('#b-clave-no'); ok(await a.isHidden('#f-clave'), 'y «Cancelar» lo cierra');
    await a.click('#b-quitar'); await espera(a, '#e-tit', /Sin conectar/); ok(await a.isVisible('#f-clave') && await a.isHidden('#conectada'), 'al quitarla vuelve a pedirla');

    // ── 7) Los demás ──
    const q = await pagina(b, PLANTA); await q.goto(LAL + 'index.html'); await q.waitForSelector('#m-documental:visible'); ok(await q.isHidden('#m-gemini'), 'el administrador de la planta no lo tiene en su menú');
    await q.goto(LAL + 'gemini.html'); ok(await q.isVisible('#sin-permiso') && await q.isHidden('#todo'), 'ni con la dirección');
  } catch (e) { fallas++; console.log('FALLA ' + (e.stack || e)); }
  finally { fs.writeFileSync(CONFIG, orig); await g.cerrar(); await b.close(); }
  console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
