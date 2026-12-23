// El REGISTRO del personal de AVBA por enlace, en pantalla (cuidado 32; pedido del usuario: «un apartado donde yo le pueda compartir
// este link al personal de AVBA y ellos llenen sus datos. Y ahí mismo al guardar, el sistema los asocie con un QR»): Nómina crea el
// enlace en Control de asistencia → Registros (con su QR); en un teléfono (390 px, sin sesión) se abre registro.html#k=…, se llena
// (nombre, «No tengo» QR, tipo de sangre, altura, peso, INE con sus dos fotos, la CLABE —que se revisa al escribirla— y el titular),
// el aviso de privacidad es obligatorio y al guardar sale su QR (90001) «todavía no sirve»; el teléfono recuerda cómo va (sin guardar la
// CLABE). Nómina lo aprueba como nuevo y en el teléfono sale «Aprobado»; en Colaboradores, «Con registro» y sus datos en la ficha.
// Cambiar el enlace deja el anterior sin servir. ATC no tiene la pestaña. Contra las dos plantas (plantas.sh). Personas inventadas.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const B = 'http://localhost:8796/';
const ATC = B + 'controlaccesos/', CDU = B + 'controlaccesos-cdu/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = (base, q) => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const cdu = q => sql('ca_prueba_cdu', q);
const texto = async (p, sel) => ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const espera = ms => new Promise(r => setTimeout(r, ms));
const post = async (raiz, accion, tok, payload = {}) => (await fetch(raiz + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
const clabe = base17 => { const w = [3, 7, 1]; let s = 0; for (let i = 0; i < 17; i++) s += (+base17[i] * w[i % 3]) % 10; return base17 + ((10 - s % 10) % 10); };
const C1 = clabe('01218000123456789');
// Una foto de identificación inventada (un rectángulo con letras): PNG hecho en el navegador de la prueba
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const NOMINA = { token: 'tok-nomina', rol: 'NOMINA', usuario: 'nomina', nombre: 'NOMINA DE PRUEBA' };

async function pagina(b, raiz, s, ancho = 1200) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: 900 }, timezoneId: 'America/Mexico_City' });
  const clave = raiz === CDU ? 'ca_cdu_sesion' : 'ca_sesion';
  if (s) await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, [clave, s]);
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => d.accept(d.type() === 'prompt' ? 'No es personal de AVBA.' : undefined));
  return p;
}
async function foto(p, boton) {
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click(boton)]);
  await fc.setFiles({ name: 'ine.png', mimeType: 'image/png', buffer: PNG });
}

(async () => {
  const b = await chromium.launch();
  try {
    await post(CDU, 'ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'CDU' });

    // ── ATC: sin la pestaña ──
    let atc = await pagina(b, ATC, NOMINA);
    await atc.goto(ATC + 'asistencia.html');
    await atc.waitForSelector('#v-turnos:not([hidden])');
    await espera(800);
    ok(await atc.isHidden('#tab-registros'), 'ATC: Control de asistencia no tiene la pestaña «Registros»');
    await atc.context().close();

    // ── Nómina crea el enlace ──
    const n = await pagina(b, CDU, NOMINA);
    await n.goto(CDU + 'asistencia.html');
    await n.waitForSelector('#tab-registros:not([hidden])');
    ok(true, 'CDU: la pestaña «Registros» aparece');
    await n.click('#tab-registros');
    await n.waitForSelector('#rg-crear');
    ok(/no hay registros por revisar/i.test(await texto(n, '#rg-lista')) && /Crea el enlace/.test(await texto(n, '#rg-lista')), 'sin registros: dice que hay que crear el enlace');
    await n.click('#rg-crear');
    await n.waitForSelector('#rg-url');
    const url = await n.inputValue('#rg-url');
    ok(/controlaccesos-cdu\/registro\.html#k=[A-Za-z0-9_-]{32}$/.test(url) && await n.isVisible('#rg-qr svg'), 'el enlace con su QR: ' + url);
    await n.screenshot({ path: '/tmp/registro_enlace.png', fullPage: true });

    // ── El teléfono de alguien de AVBA (sin sesión) ──
    const t = await pagina(b, CDU, null, 390);
    await t.goto(url);
    await t.waitForSelector('#f:not([hidden])');
    ok(/Planta CDU/.test(await texto(t, 'header')), 'el registro dice la planta');
    await t.fill('#nombre', 'Diana Paola Robles Acuña');
    await t.click('#tiene-qr button[data-v=no]');
    ok(await t.isVisible('#nota-qr-no'), '«No tengo»: al guardar le dan su número');
    await t.click('#sangre button[data-v="O+"]');
    await t.fill('#altura', '1.65'); await t.fill('#peso', '61.5');
    await t.click('#ident button[data-v=INE]');
    await foto(t, '#foto-f button');
    await t.waitForSelector('#foto-f.lista');
    // Sin el reverso de la INE no se manda
    await t.fill('#clabe', C1.slice(0, 17) + ((+C1[17] + 1) % 10));
    ok(/no es correcta/.test(await texto(t, '#clabe-tx')), 'una CLABE con el último número mal: «✖ no es correcta»');
    await t.fill('#clabe', C1);
    ok(/✔ CLABE correcta · BBVA MÉXICO/.test(await texto(t, '#clabe-tx')) && (await t.inputValue('#clabe')) === C1.replace(/^(\d{3})(\d{3})(\d{11})(\d)$/, '$1 $2 $3 $4'),
       'la CLABE correcta, en grupos, con su banco: ' + await texto(t, '#clabe-tx'));
    await t.click('#b-mio');
    ok((await t.inputValue('#titular')) === 'Diana Paola Robles Acuña', '«Está a mi nombre» copia el nombre');
    await t.click('#b-enviar');
    ok(/parte de atrás/.test(await texto(t, '#err')), 'sin el reverso de la INE: ' + await texto(t, '#err'));
    await foto(t, '#foto-r button');
    await t.waitForSelector('#foto-r.lista');
    await t.click('#b-enviar');
    ok(/aviso de privacidad/.test(await texto(t, '#err')), 'sin aceptar el aviso de privacidad no se manda');
    ok(cdu('SELECT COUNT(*) FROM asis_registros') === '0', 'nada llegó al servidor todavía');
    await t.check('#acepto');
    const anchoDoc = await t.evaluate(() => document.documentElement.scrollWidth);
    ok(anchoDoc <= 390, 'a 390 px nada se sale de lado (' + anchoDoc + ')');
    await t.screenshot({ path: '/tmp/registro_formulario.png', fullPage: true });
    await t.click('#b-enviar');
    await t.waitForSelector('#c-listo:not([hidden])');
    ok(/Tu QR de AVBA es el 90001/.test(await texto(t, '#listo-tx')) && await t.isVisible('#listo-qr svg') && /QR AVBA 90001/.test(await texto(t, '#listo-qr'))
       && /Todavía no sirve/.test(await texto(t, '#listo-qr')), 'guardado: su QR 90001, «todavía no sirve: falta que Nómina lo apruebe»');
    await t.screenshot({ path: '/tmp/registro_listo.png', fullPage: true });
    ok(cdu("SELECT CONCAT_WS('|', nombre, sangre, altura, peso, clabe, qr, estado) FROM asis_registros") === `DIANA PAOLA ROBLES ACUÑA|O+|165|61.5|${C1}|90001|P`, 'llegó al servidor tal cual');
    const guardado = await t.evaluate(() => JSON.stringify(Object.assign({}, localStorage)));
    ok(!guardado.includes(C1) && !guardado.includes('61.5') && guardado.includes('DIANA PAOLA ROBLES ACUÑA') && guardado.includes('ca_cdu_reg_envios'),
       'en el teléfono sólo queda su nombre, su QR y su clave (nunca la CLABE ni sus datos)');
    // Al volver a abrir (sin el «#k=»): cómo va
    await t.goto(CDU + 'registro.html');
    await t.waitForSelector('#c-envios:not([hidden]) .estado.P');
    ok(/En revisión/.test(await texto(t, '#envios')) && await t.isVisible('#envios svg') && await t.isHidden('#f'), 'al volver: «En revisión», con su QR; el formulario no estorba');

    // ── Nómina lo revisa y lo aprueba como nuevo ──
    await n.click('#rg-recargar');
    await n.waitForSelector('.reg button[data-aprobar]');
    const reg = await texto(n, '#rg-lista');
    ok(/DIANA PAOLA ROBLES ACUÑA/.test(reg) && /Sangre O\+ · 1\.65 m · 61\.5 kg/.test(reg) && /BBVA MÉXICO/.test(reg) && reg.includes('···· ' + C1.slice(-4)) && !reg.includes(C1)
       && /Se le apartó el QR de AVBA 90001/.test(reg) && /Ver frente/.test(reg) && /Ver reverso/.test(reg), 'Nómina ve el registro (la cuenta, sólo sus últimos 4)');
    ok(/Registros \(1\)/.test(await texto(n, '#tab-registros')), 'la pestaña dice cuántos hay por revisar');
    ok(await n.isChecked('.reg input[value="0"]'), 'nadie se llama igual: «Es nuevo» viene marcado');
    await n.click('.reg button[data-ver-clabe]');
    await n.waitForSelector('.reg [data-clabe]');
    ok((await texto(n, '.reg [data-clabe]')).replace(/\s/g, '') === C1 && !(await texto(n, '.reg .reg-datos')).includes('····'), '«Ver la CLABE completa» (en lugar de los últimos 4)');
    const [fotoTab] = await Promise.all([n.context().waitForEvent('page'), n.click('.reg a:has-text("Ver frente")')]);
    await fotoTab.waitForLoadState();
    ok(true, 'la foto del frente se abre aparte');
    await fotoTab.close();
    // El puesto, de la lista desplegable, antes de aprobar (pedido del usuario: «En la lista desplegable para el personal de AVBA debe
    // aparecer control de acceso, supervisores de seguridad, paramédicos y punto de hidratación. Antes de aprobar, me debe aparecer esa
    // lista desplegable y poder seleccionar»)
    const opciones = await n.$$eval('.reg select[data-puesto-lista] option', os => os.map(o => o.textContent));
    ok(JSON.stringify(opciones) === '["— Elige su puesto —","Control de acceso","Supervisores de seguridad","Paramédicos","Punto de hidratación"]',
       'antes de aprobar, la lista desplegable del puesto: ' + opciones.join(' · '));
    ok(!(await n.$('.reg input[data-puesto]')), '…en lugar del puesto escrito a mano');
    await n.click('.reg button[data-aprobar]');
    await n.waitForFunction(() => /Elige su puesto/.test(document.getElementById('toast').textContent));
    ok((await n.getAttribute('.reg select[data-puesto-lista]', 'class') || '').includes('falta') && cdu(`SELECT estado FROM asis_registros WHERE nombre = 'DIANA PAOLA ROBLES ACUÑA'`) === 'P',
       'sin elegirlo no se aprueba: «Elige su puesto en la lista desplegable antes de aprobar» (la lista en rojo)');
    await n.selectOption('.reg select[data-puesto-lista]', 'Supervisores de seguridad');
    // Los supervisores de seguridad trabajan de día o de noche (desde el 19/12/2026): su turno también es obligatorio
    ok(await n.isVisible('.reg [data-turno-caja]') && /Turno \(Control de acceso, Supervisores de seguridad y Paramédicos\)/.test(await texto(n, '.reg [data-turno-caja]')),
       'con «Supervisores de seguridad» sale «Turno»: ' + await texto(n, '.reg [data-turno-caja]'));
    await n.selectOption('.reg select[data-turno-reg]', 'N');
    // Local o foráneo (el apoyo por día laborado es sólo de los foráneos: cuidado 35); nuevo, local
    ok(await n.$eval('.reg select[data-origen-reg]', s => s.value) === '0', '«Local o foráneo» al aprobar: un nuevo empieza en Local');
    await n.selectOption('.reg select[data-origen-reg]', '1');
    await n.screenshot({ path: 'tests/referencia/pantalla/registro_puesto.png', fullPage: true });
    await n.click('.reg button[data-aprobar]');
    await n.waitForFunction(() => /Aprobado/.test(document.getElementById('toast').textContent));
    ok(/como Supervisores de seguridad/.test(await texto(n, '#toast')) && /con su QR de AVBA 90001: ya sirve en la caseta/.test(await texto(n, '#toast')), 'aprobado: ' + await texto(n, '#toast'));
    ok(cdu("SELECT puesto FROM asis_colaboradores WHERE nombre = 'DIANA PAOLA ROBLES ACUÑA'") === 'SUPERVISORES DE SEGURIDAD', 'en Colaboradores, con el puesto que se eligió');
    ok(/\(foráneo\)/.test(await texto(n, '#toast')) && cdu("SELECT o.foraneo FROM asis_origen o JOIN asis_colaboradores c ON c.id = o.colaborador_id WHERE c.nombre = 'DIANA PAOLA ROBLES ACUÑA' ORDER BY o.id DESC LIMIT 1") === '1',
       '…y como foráneo');
    ok(cdu("SELECT nombre FROM personal WHERE clave = '90001'") === 'DIANA PAOLA ROBLES ACUÑA', 'ya está en la base con su QR (sirve en la caseta)');
    await n.click('#rg-filtro button[data-e=A]');
    await n.waitForFunction(() => /QR AVBA 90001/.test(document.getElementById('rg-lista').textContent));
    ok(/Aprobado el/.test(await texto(n, '#rg-lista')) && /Imprimir su QR/.test(await texto(n, '#rg-lista')), 'en «Aprobados»: con su QR e «Imprimir su QR»');

    // ── En su teléfono: aprobado ──
    await t.reload();
    await t.waitForSelector('#envios .estado.A');
    ok(/Aprobado: tu QR ya sirve en la caseta/.test(await texto(t, '#envios')), 'en su teléfono: «Aprobado: tu QR ya sirve en la caseta»');

    // ── Colaboradores: con registro y sus datos en la ficha ──
    await n.click('#pestanas button[data-v=colab]');
    await n.waitForFunction(() => /Con registro/.test(document.getElementById('c-lista').textContent));
    await n.click('#c-lista button[data-c]');
    await n.waitForSelector('#fc-reg:not([hidden])');
    await n.click('#fc-reg-ver');
    await n.waitForSelector('#fc-reg-datos .reg-datos');
    ok(/Sangre O\+/.test(await texto(n, '#fc-reg-datos')) && /Registro aprobado el/.test(await texto(n, '#fc-reg-datos')), 'su ficha: «Ver sus datos del registro»');

    // ── Otro registro, no aprobado: en su teléfono, el motivo ──
    await t.click('#b-otro');
    await t.waitForSelector('#f:not([hidden])');
    ok((await t.inputValue('#nombre')) === '' && !(await t.isChecked('#acepto')), '«Registrar a otra persona»: el formulario limpio');
    await t.fill('#nombre', 'Mario Alberto Serna Luna'); await t.click('#tiene-qr button[data-v=no]'); await t.click('#sangre button[data-v=NS]');
    await t.fill('#altura', '178'); await t.fill('#peso', '80'); await t.click('#ident button[data-v=PASAPORTE]');
    await foto(t, '#foto-f button'); await t.waitForSelector('#foto-f.lista');
    await t.fill('#clabe', C1); await t.fill('#titular', 'Mario Alberto Serna Luna'); await t.check('#acepto');
    await t.click('#b-enviar');
    await t.waitForSelector('#c-listo:not([hidden])');
    ok(/90002/.test(await texto(t, '#listo-tx')), 'el siguiente: 90002 (pasaporte, sin reverso; «No lo sé» su sangre; altura en centímetros)');
    await n.click('#pestanas button[data-v=registros]');
    await n.click('#rg-filtro button[data-e=P]');
    await n.waitForSelector('.reg button[data-rechazar]');
    await n.click('.reg button[data-rechazar]');
    await n.waitForFunction(() => /no aprobado/.test(document.getElementById('toast').textContent));
    await t.goto(CDU + 'registro.html');
    await t.waitForSelector('#envios .estado.R');
    ok(/No se aprobó/.test(await texto(t, '#envios')) && /No es personal de AVBA/.test(await texto(t, '#envios')), 'en su teléfono: «No se aprobó» con el motivo');

    // ── Cambiar el enlace: el anterior ya no sirve ──
    await n.click('#rg-cambiar');
    await n.waitForFunction(u => document.getElementById('rg-url') && document.getElementById('rg-url').value !== u, url);
    const t2 = await pagina(b, CDU, null, 390);
    await t2.goto(url);
    await t2.waitForSelector('#sin-enlace:not([hidden])');
    ok(/ya no sirve/.test(await texto(t2, '#sin-enlace')) && await t2.isHidden('#f'), 'con el enlace anterior: «Este enlace ya no sirve»');
    await t2.goto(CDU + 'registro.html');
    await t2.waitForSelector('#sin-enlace:not([hidden])');
    ok(/Abre el enlace/.test(await texto(t2, '#sin-enlace')), 'sin enlace: pide abrir el que le mandaron');
    await t2.context().close(); await t.context().close(); await n.context().close();
  } catch (e) { fallas++; console.log('FALLA ' + (e.stack || e)); }
  await b.close();
  console.log(fallas ? '\n' + fallas + ' FALLA(S)' : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
