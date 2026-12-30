// LAS VENTANAS DEL CONTROL DOCUMENTAL (30/12/2026, cuidado 72): el botón «atrás» cierra la de encima y no la ficha de abajo; lo escrito no se pierde con «atrás» ni con Esc; la contraseña recién creada no se
// va de la vista; en un teléfono chico, a quien revisa el visor le enseña la hoja (sus botones ocupaban toda la pantalla); y lo que sólo espera al servicio médico se dice. Contra LAL (plantas.sh). Todo inventado.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs');
const LAL = 'http://localhost:8796/controlaccesos-lal/', API = LAL + 'api/index.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_lal -e "${q}"`).toString().trim();
const post = async (action, tok, payload = {}) => (await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action, payload }) })).json();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
(async () => {
  const b = await chromium.launch();
  try {
    for (const t of [{ ambito: 'P', nombre: 'INE', vigencia: 'V' }, { ambito: 'P', nombre: 'Certificado médico', vigencia: 'D', dias: 365, medico: 1 }, { ambito: 'E', nombre: 'SUA', vigencia: 'D', dias: 45 }]) await post('DOC_TIPO_GUARDAR', 'tok-admin', { ...t, aunque: 1 });
    await post('DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'Ventanas Demo', usuario: 'ventanas.demo', password: 'Muro-Alto-41', correos: 'obra@ventanas-demo.com' });
    const E = +sql('SELECT MAX(id) FROM doc_empresas'), P = (await post('DOC_PERSONA_GUARDAR', 'tok-admin', { empresa_id: E, nombre: 'Ramiro Esteban Villarreal Duarte', puesto: 'Tubero' })).persona;
    execSync(`php -r '$i = imagecreatetruecolor(900, 1300); imagefill($i, 0, 0, imagecolorallocate($i, 250, 250, 250)); imagepng($i, "/tmp/ca-hoja-v.png");'`);
    const tok = (await post('LOGIN', '', { usuario: 'ventanas.demo', password: 'Muro-Alto-41' })).token;
    for (const [i, nombre] of ['INE', 'Certificado médico', 'SUA'].entries()) {
      const uid = 'op-vent-00000' + i;
      const r = await post('DOC_SUBIR', tok, { uid, tipo_id: +sql(`SELECT id FROM doc_tipos WHERE nombre = '${nombre}'`), persona_id: nombre === 'SUA' ? 0 : P.id, archivos: 1, ...(nombre === 'INE' ? { vence: '2030-12-31' } : { fecha: hoy }) }); if (r.status !== 'success') throw new Error(nombre + ': ' + JSON.stringify(r));
      const fd = new FormData(); fd.append('action', 'DOC_ARCHIVO'); fd.append('uid', uid); fd.append('n', '1'); fd.append('archivo', new Blob([fs.readFileSync('/tmp/ca-hoja-v.png')], { type: 'image/png' }), 'hoja.png');
      const h = await (await fetch(API, { method: 'POST', headers: { Authorization: 'Bearer ' + tok }, body: fd })).json(); if (h.status !== 'success') throw new Error(nombre + ': ' + JSON.stringify(h));
      if (nombre === 'INE') { const a = await post('DOC_REVISAR', 'tok-admin', { id: +sql(`SELECT id FROM doc_documentos WHERE uid = '${uid}'`), accion: 'aprobar', vence: '2030-12-31' }); if (a.status !== 'success') throw new Error('aprobar: ' + JSON.stringify(a)); }
    }
    const abrir = async (ancho, alto) => {
      const ctx = await b.newContext({ viewport: { width: ancho, height: alto }, timezoneId: 'America/Mexico_City' });
      await ctx.addInitScript(() => localStorage.setItem('ca_lal_sesion', JSON.stringify({ token: 'tok-admin', usuario: 'admin', rol: 'ADMIN', nombre: 'ADMINISTRACION' })));
      const p = await ctx.newPage(); p.on('pageerror', e => { fallas++; console.log('FALLA error en la página: ' + e.message); }); p.on('dialog', d => d.accept());
      await p.goto(LAL + 'index.html'); await p.goto(LAL + 'documental.html'); await p.click('[data-tab=emp]'); await p.click(`[data-emp="${E}"]`); await p.waitForSelector('#ficha:not([hidden]) #f-doc .dreq'); return p;
    };
    const vis = (p, id) => p.isVisible('#' + id), nap = ms => new Promise(r => setTimeout(r, ms)), toast = p => p.textContent('#toast');

    // ── 1) «Atrás» con una ventana sobre la ficha ──
    let p = await abrir(1366, 768); const deUrl = p.url();
    await p.click('#b-emp-editar'); await p.waitForSelector('#emp-v:not([hidden])'); await p.goBack(); await nap(150);
    ok(!await vis(p, 'emp-v') && await vis(p, 'ficha') && p.url() === deUrl, '«atrás» cierra la ventana y la ficha sigue abierta');
    await p.click('#b-emp-editar'); await p.waitForSelector('#emp-v:not([hidden])'); await p.fill('#e-contacto', 'Marta Ruiz'); await p.goBack(); await nap(150);
    ok(await vis(p, 'emp-v') && await p.inputValue('#e-contacto') === 'Marta Ruiz' && /Cancelar/.test(await toast(p)), 'con algo escrito no se cierra sola: «' + await toast(p) + '»');
    await p.keyboard.press('Escape'); ok(await vis(p, 'emp-v'), 'ni con Esc'); await p.click('#e-no'); await nap(150); ok(!await vis(p, 'emp-v') && await vis(p, 'ficha'), '«Cancelar» sí la cierra');
    await p.goBack(); await nap(200); ok(!await vis(p, 'ficha') && await vis(p, 'emp-todas') && p.url() === deUrl, 'y otro «atrás» cierra la ficha, no saca de la página');

    // ── 2) La contraseña recién creada no se va de la vista ──
    await p.click(`[data-emp="${E}"]`); await p.waitForSelector('#ficha:not([hidden]) #f-doc .dreq'); await p.click('#b-emp-correo'); await p.waitForSelector('#ic-v:not([hidden])'); await p.click('#f-ic button[type=submit]'); await p.waitForSelector('#acc-v:not([hidden])');
    const clave = await p.textContent('#acc-clave'); await p.goBack(); await nap(150); await p.keyboard.press('Escape'); ok(clave.length > 8 && await vis(p, 'acc-v') && await p.textContent('#acc-clave') === clave && p.url() === deUrl, 'con el acceso a la vista, ni «atrás» ni Esc lo cierran: «' + await toast(p) + '»');
    await p.click('#acc-x'); await nap(150); ok(!await vis(p, 'acc-v') && await vis(p, 'ficha'), '«Listo» sí');
    await p.goBack(); await nap(200); ok(p.url() === deUrl && !await vis(p, 'ficha') && await vis(p, 'emp-todas'), 'y «atrás» regresa a la lista (una ventana se cerró y otra se abrió a la vez: no se pierde la cuenta)'); await p.goForward(); await nap(250); ok(p.url() === deUrl && await vis(p, 'emp-todas'), '«adelante» no hace nada raro');
    await p.click(`[data-emp="${E}"]`); await p.waitForSelector('#ficha:not([hidden]) #f-doc .dreq');

    // ── 3) Un motivo escrito en la revisión ──
    await p.click('[data-tab=cola]'); await p.waitForSelector('#cola .item'); await p.click('#cola .item'); await p.waitForSelector('#rev:not([hidden])'); await nap(900);
    await p.click('#rv-observar'); await p.fill('#rv-motivo', 'Falta la segunda hoja'); await p.keyboard.press('Escape'); ok(await vis(p, 'rev') && await p.inputValue('#rv-motivo') === 'Falta la segunda hoja', 'Esc con un motivo escrito no cierra la revisión');
    await p.click('#rv-cancelar'); await p.keyboard.press('Escape'); await nap(150); ok(!await vis(p, 'rev'), 'sin él, sí');

    // ── 4) Lo que sólo espera al servicio médico ──
    await p.click('[data-tab=emp]'); await p.waitForSelector('#emp-todas:not([hidden]) [data-emp], #ficha:not([hidden])'); if (await vis(p, 'ficha')) { await p.goBack(); await nap(200); }
    ok(/1 con el servicio médico/.test(await p.textContent(`[data-emp="${E}"]`)), 'la tarjeta de la empresa dice que un documento está con el servicio médico'); await p.context().close();

    // ── 5) El visor en un teléfono chico, con los botones de quien revisa ──
    p = await abrir(360, 640); await p.click('[data-dtab=personal]'); await p.click('.dper .dper-cab'); await p.click('.dper.abierta .dreq[data-estado=vigente] [data-ver]'); await p.waitForSelector('#dvis:not([hidden]) img');
    await p.waitForFunction(() => document.querySelector('#dvis img').naturalWidth > 0); const m = await p.evaluate(() => { const r = s => document.querySelector('#dvis ' + s).getBoundingClientRect(); return { hoja: Math.round(r('img').height), titulo: Math.round(r('.tx').width), barra: Math.round(r('.barra-v').height) }; });
    ok(m.hoja > 350 && m.titulo > 250 && m.barra < 200, `la hoja se ve (${m.hoja} px de alto; el título, ${m.titulo} px; la barra, ${m.barra} px)`); ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sin salirse de lado');
    await p.goBack(); await nap(150); ok(!await vis(p, 'dvis') && await vis(p, 'ficha'), '«atrás» cierra el visor'); await p.context().close();

    // ── 6) El portal de la empresa, en el teléfono ──
    const c = await b.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'America/Mexico_City' });
    await c.addInitScript(t => localStorage.setItem('ca_lal_sesion', JSON.stringify({ token: t, usuario: 'ventanas.demo', rol: 'PROVEEDOR', nombre: 'VENTANAS DEMO' })), (await post('LOGIN', '', { usuario: 'ventanas.demo', password: clave })).token);      // la que se le mandó en el paso 2
    const q = await c.newPage(); q.on('pageerror', e => { fallas++; console.log('FALLA error en el portal: ' + e.message); });
    await q.goto(LAL + 'index.html'); await q.goto(LAL + 'proveedor.html'); await q.click('[data-dtab=personal]'); await q.waitForSelector('.dper .dper-cab'); const suUrl = q.url();
    await q.click('.dper .dper-cab'); await q.click('.dper.abierta [data-subir]'); await q.waitForSelector('#dsub:not([hidden])'); await q.goBack(); await nap(200); ok(!await vis(q, 'dsub') && q.url() === suUrl, 'en el portal, «atrás» cierra la ventana de subir y no saca de la página');
    await q.click('#dper-nueva'); await q.waitForSelector('#dper-v:not([hidden])'); await q.fill('#dper-nombre', 'Otra Persona'); await q.goBack(); await nap(200); ok(await vis(q, 'dper-v') && await q.inputValue('#dper-nombre') === 'Otra Persona', 'con un nombre escrito, la ventana se queda');
    await q.keyboard.press('Escape'); ok(await vis(q, 'dper-v'), 'ni con Esc'); await q.click('#dper-no'); await nap(200); ok(!await vis(q, 'dper-v') && q.url() === suUrl, '«Cancelar» sí');
    await q.click('#b-datos'); await q.fill('#d-contacto', 'Marta Ruiz'); await q.goBack(); await nap(200); ok(await vis(q, 'dat-v') && await q.inputValue('#d-contacto') === 'Marta Ruiz', 'lo mismo con los datos de la empresa'); await q.click('#d-no');

    // ── 7) El letrero de arriba: lo de la empresa deja afuera a todos y va primero ──
    const S = +sql(`SELECT id FROM doc_documentos WHERE uid = 'op-vent-000002'`), I = +sql(`SELECT id FROM doc_documentos WHERE uid = 'op-vent-000000'`), ayer = new Date(Date.now() - 864e5).toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' }), letrero = async () => { await q.reload(); await q.waitForSelector('.dper, .dreq'); return (await q.textContent('#emp-estado')).trim(); };
    await post('DOC_REVISAR', 'tok-admin', { id: S, accion: 'aprobar', fecha: hoy, sin_esperar: 1 }); sql(`UPDATE doc_documentos SET vence = '${ayer}' WHERE id = ${I}`); let t = await letrero();
    ok(/^⛔ Venció INE de RAMIRO ESTEBAN VILLARREAL DUARTE el .* Súbelo de nuevo para que esa persona vuelva a entrar\./.test(t), 'venció lo de una persona: «' + t + '»');
    await post('DOC_REVISAR', 'tok-admin', { id: S, accion: 'observar', motivo: 'Es el del mes pasado', regresar: 1 }); t = await letrero(); ok(/^⚠ Se regresó un documento de tu empresa: mientras no se apruebe el correcto, nadie de tu personal entra\. Además venció INE de RAMIRO/.test(t), 'y si además se regresa el SUA, eso va primero: «' + t + '»');
    await q.click('#emp-estado'); await nap(700); ok(await q.evaluate(() => { const r = document.querySelector('.dreq[data-estado=observado]').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight + 200; }), 'al tocarlo lleva al SUA');
  } catch (e) { fallas++; console.log('FALLA la prueba se detuvo: ' + (e.stack || e.message)); }
  await b.close(); try { fs.unlinkSync('/tmp/ca-hoja-v.png'); } catch (e) {}
  console.log(fallas ? `\n${fallas} FALLAS` : '\nLas ventanas: todo pasó'); process.exit(fallas ? 1 : 0);
})();
