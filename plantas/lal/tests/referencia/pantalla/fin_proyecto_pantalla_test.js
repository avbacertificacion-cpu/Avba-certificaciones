// TERMINAR EL PROYECTO DE UNA EMPRESA Y SU REGISTRO EN EXCEL, en la pantalla (cuidado 68; documental.html, js/documental.js). Administración ve qué se elimina y qué se queda, escribe ELIMINAR y
// su contraseña; la planta y la revisión sólo descargan el registro; los datos de una persona se eliminan cuando ya se dio de baja. En computadora y en teléfono. Todo inventado.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const LAL = 'http://localhost:8796/controlaccesos-lal/', CAP = process.env.CA_CAPTURAS || '';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync('mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_lal', { input: q }).toString().trim();
const api = async (action, tok, payload = {}) => (await fetch(LAL + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action, payload }) })).json();
const texto = async (p, s) => ((await p.textContent(s)) || '').replace(/\s+/g, ' ').trim();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' }), mas = n => new Date(Date.parse(hoy + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
(async () => {
  await api('DOC_TIPOS_TIPICOS', 'tok-admin'); sql("UPDATE doc_tipos SET activo = 0 WHERE nombre NOT IN ('REPSE', 'INE')"); const T = Object.fromEntries((await (await fetch(LAL + 'api/index.php?action=DOC_TIPOS', { headers: { Authorization: 'Bearer tok-admin' } })).json()).tipos.map(t => [t.nombre, t]));
  const E = (await api('DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'Montajes Fin Demo SA de CV', correos: 'obra@fin-demo.com' })).id, G = [];
  for (const nombre of ['Ramiro Esteban Villarreal Duarte', 'Lucía Fernanda Ochoa Mireles']) G.push((await api('DOC_PERSONA_GUARDAR', 'tok-admin', { empresa_id: E, nombre, puesto: 'Soldador' })).persona);
  let n = 0; for (const [t, p] of [['REPSE', null], ['INE', G[0]], ['INE', G[1]]]) {
    const uid = 'finp-doc-' + String(++n).padStart(4, '0'); await api('DOC_SUBIR', 'tok-admin', { uid, empresa_id: E, tipo_id: T[t].id, persona_id: p ? p.id : 0, archivos: 1, vence: mas(400) });
    const fd = new FormData(); fd.append('action', 'DOC_ARCHIVO'); fd.append('uid', uid); fd.append('n', '1'); fd.append('archivo', new Blob([Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n')], { type: 'application/pdf' }), 'a.pdf'); await fetch(LAL + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer tok-admin' }, body: fd });
    await api('DOC_REVISAR', 'tok-admin', { id: +sql(`SELECT id FROM doc_documentos WHERE uid = '${uid}'`), accion: 'aprobar' });
  }
  await api('DOC_PERSONA_BAJA', 'tok-admin', { id: G[1].id, activo: 0 });
  const b = await chromium.launch();
  const pagina = async (rol, usuario, ancho) => {
    const c = await b.newContext({ viewport: { width: ancho, height: ancho > 600 ? 900 : 844 }, isMobile: ancho < 600, hasTouch: ancho < 600, timezoneId: 'America/Mexico_City', acceptDownloads: true });
    await c.addInitScript(s => localStorage.setItem('ca_lal_sesion', JSON.stringify(s)), { token: 'tok-' + usuario, rol, usuario, nombre: usuario.toUpperCase() }); c.setDefaultTimeout(9000);
    const p = await c.newPage(); p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); }); p.on('dialog', d => d.accept());
    await p.goto(LAL + 'documental.html'); await p.click('#t-emp'); await p.waitForSelector(`[data-emp="${E}"]`); return p;
  };
  const deLado = p => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), foto = async (p, x) => { if (CAP) await p.screenshot({ path: `${CAP}/fin_${x}.png` }); };
  // La planta: el registro, sin el botón de eliminar
  let p = await pagina('PLANTA', 'planta', 1366), [d] = await Promise.all([p.waitForEvent('download'), p.click('#b-emp-excel')]); ok(/^DOCUMENTOS_\d{4}-\d\d-\d\d_\w+\.xlsx$/.test(d.suggestedFilename()), 'la planta baja el Excel de todas las empresas: ' + d.suggestedFilename());
  await p.click(`[data-emp="${E}"]`); await p.waitForSelector('#f-c-fin'); [d] = await Promise.all([p.waitForEvent('download'), p.click('#b-emp-registro')]); ok(d.suggestedFilename().endsWith('.xlsx') && await p.isHidden('#b-emp-fin') && !/elimina/.test(await texto(p, '#fin-tx')), 'y el de una; no se le ofrece eliminar'); await p.context().close();

  // Administración, en el teléfono: primero los datos de quien se dio de baja
  p = await pagina('ADMIN', 'admin', 390); await p.click(`[data-emp="${E}"]`); await p.waitForSelector('#b-emp-fin:not([hidden])'); await p.click('[data-dtab="personal"]');
  ok(await p.locator(`[data-persona="${G[0].id}"] [data-eliminar]`).count() === 0, 'a quien está activo no se le ofrece eliminar sus datos'); await p.click('.dbajas summary'); await p.click(`[data-abrir="${G[1].id}"]`); await p.click(`[data-eliminar="${G[1].id}"]`); await p.waitForSelector('#fin-v:not([hidden])');
  ok(/LUCIA FERNANDA OCHOA MIRELES/.test(await texto(p, '#fin-de')) && /1 documento, con 1 hoja/.test(await texto(p, '#fin-que')) && /sigue apareciendo su nombre/.test(await texto(p, '#fin-que')) && await p.isDisabled('#fin-ok') && await deLado(p) <= 0, 'la ventana dice qué se elimina y qué se queda; sin escribir nada, el botón no sirve'); await foto(p, 'persona');
  await p.fill('#fin-pal', 'ELIMINA'); await p.fill('#fin-pass', 'prueba-local'); ok(await p.isDisabled('#fin-ok'), 'con la palabra a medias, tampoco'); await p.fill('#fin-pal', 'eliminar'); await p.fill('#fin-pass', 'otra'); await p.click('#fin-ok'); await p.waitForSelector('#fin-err:not([hidden])'); ok(/contraseña no es correcta/.test(await texto(p, '#fin-err')) && sql("SELECT COUNT(*) FROM doc_hojas") === '3', 'con otra contraseña lo dice y no elimina: «' + await texto(p, '#fin-err') + '»');
  await p.fill('#fin-pass', 'prueba-local'); await p.click('#fin-ok'); await p.waitForSelector('#fin-v', { state: 'hidden' }); ok(sql(`SELECT COUNT(*) FROM doc_hojas`) === '2' && /Se eliminó 1 documento \(1 hoja\) de «LUCIA/.test(await texto(p, '#toast')), 'se eliminan: «' + await texto(p, '#toast') + '»'); await p.context().close();

  // En la computadora: la empresa terminó
  p = await pagina('ADMIN', 'admin', 1366); await p.click(`[data-emp="${E}"]`); await p.waitForSelector('#b-emp-fin:not([hidden])'); ok(/como dice el aviso de privacidad/.test(await texto(p, '#fin-tx')), 'la ficha explica cuándo se usa'); await p.click('#b-emp-fin'); await p.waitForSelector('#fin-v:not([hidden])');
  ok(/2 documentos, con 2 hojas/.test(await texto(p, '#fin-que')) && /1 persona activa: dejará de entrar/.test(await texto(p, '#fin-que')), 'antes de confirmar: cuántos documentos y cuánta gente deja de entrar'); await foto(p, 'empresa'); await p.click('#fin-no'); ok(await p.isHidden('#fin-v') && sql('SELECT COUNT(*) FROM doc_hojas') === '2', 'cancelar no elimina nada');
  await p.click('#b-emp-fin'); await p.waitForSelector('#fin-v:not([hidden])'); ok(await p.inputValue('#fin-pass') === '' && await p.inputValue('#fin-pal') === '', 'al volver a abrirla, vacía'); await p.fill('#fin-pal', 'ELIMINAR'); await p.fill('#fin-pass', 'prueba-local'); await p.click('#fin-ok'); await p.waitForSelector('#fin-v', { state: 'hidden' }); await p.waitForFunction(() => /se eliminaron el/.test(document.getElementById('fin-tx').textContent));
  ok(sql('SELECT COUNT(*) FROM doc_hojas') === '0' && /DESACTIVADA/.test(await texto(p, '#f-datos')) && await p.isHidden('#b-emp-fin') && await p.isVisible('#b-emp-registro'), 'queda desactivada, dice cuándo se eliminaron y su registro se puede descargar: «' + (await texto(p, '#fin-tx')).slice(0, 90) + '…»'); await foto(p, 'hecho');
  await b.close(); console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO BIEN'); process.exit(fallas ? 1 : 0);
})().catch(e => { console.log('FALLA ' + e.stack); process.exit(1); });
