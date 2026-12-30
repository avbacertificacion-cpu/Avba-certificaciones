// LA NÓMINA CON UN SOLO QR en pantalla (planta LAL, cuidado 60; el servidor: api_nomina_un_qr_test.mjs). Pedido del usuario (26/12/2026): «prepara todo
// para el módulo del pago de nómina de clérigo». Administración entra por «Pagos de nómina» en el menú; Colaboradores trae sola a la gente de AVBA de
// «Personal por empresa», con su mismo QR; se les pone puesto, turno y sueldo; una persona llena sus datos con el enlace en su teléfono (sin preguntarle
// por otro QR); se aprueba y se le paga con su comprobante. El reloj se fija en un sábado (el fin de la semana). Personas inventadas.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const B = 'http://localhost:8796/', LAL = B + 'controlaccesos-lal/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_lal -e "${q}"`).toString().trim();
const CAPTURAS = process.env.CAPTURAS || '';
const dia = (f, n) => new Date(new Date(f + 'T12:00:00Z').getTime() + n * 86400e3).toISOString().slice(0, 10);
const real = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const SAB = dia(real, -new Date(real + 'T12:00:00Z').getUTCDay() - 1), D0 = dia(SAB, -6);
const H = { 'X-Prueba-Ahora': SAB + ' 20:30:00' };
const post = async (a, tok, payload = {}, h = {}) => (await fetch(LAL + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', ...H, Authorization: 'Bearer ' + tok, ...h }, body: JSON.stringify({ action: a, payload }) })).json();
const clabe = b => { const w = [3, 7, 1]; let s = 0; for (let i = 0; i < 17; i++) s += (+b[i] * w[i % 3]) % 10; return b + ((10 - s % 10) % 10); };
const C1 = clabe('01218000123456789');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
const RAMIRO = 'RAMIRO ESTEBAN VILLARREAL DUARTE', LUCIA = 'LUCIA FERNANDA MOTA ARIZPE';
const texto = async (p, s) => ((await p.textContent(s)) || '').replace(/\s+/g, ' ').trim();
const foto = async (p, n) => { if (CAPTURAS) await p.screenshot({ path: `${CAPTURAS}/${n}.png`, fullPage: true }); };
async function pagina(b, s, ancho = 1200) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: 900 }, timezoneId: 'America/Mexico_City', extraHTTPHeaders: H });
  await ctx.clock.install({ time: new Date(SAB + 'T20:30:00-06:00') });
  if (s) await ctx.addInitScript(s => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_lal_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, s);
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => d.accept());
  return p;
}
const toast = async (p, re) => { await p.waitForFunction(r => { const t = document.getElementById('toast'); return t && !t.hidden && new RegExp(r).test(t.textContent); }, re.source, { timeout: 12000 }); return texto(p, '#toast'); };
const tarjeta = n => `#pg-lista .pago:has-text("${n}")`;

(async () => {
  const b = await chromium.launch();
  try {
    // La base de la planta y lo que registró la caseta
    const AV = (await post('BASE_EMPRESA_GUARDAR', 'tok-planta', { nombre: 'AVBA INSPECCIONES', correos: 'avba@prueba-demo.com' })).clave;
    const QR = {};
    for (const n of [RAMIRO, LUCIA]) QR[n] = (await post('BASE_PERSONA_GUARDAR', 'tok-planta', { nombre: n, empresa: AV, area: 'AREAS OPERATIVAS', apto: 'SI' })).id;
    let k = 0;
    const pasar = async (n, d, e, s) => { for (const [h, t, m] of [[e, 'entrada', 0], [s, 'salida', s < e ? 1 : 0]]) { const c = `${dia(D0, d + m)} ${h}:00`; await post('ACCESO_REGISTRAR', 'tok-punto1', { uid: `nomp-${++k}-uid-0001`, tipo: t, capturado: c, lugar: 'ACCESO', codigo: QR[n], origen: 'tarjeta', modo_equipo: '' }, { 'X-Prueba-Ahora': c }); } };
    for (const d of [0, 1, 2, 4]) await pasar(RAMIRO, d, '06:50', '19:05');
    for (const d of [1, 2]) await pasar(LUCIA, d, '18:50', '07:05');
    sql('UPDATE accesos_registros SET recibido = capturado');

    // ── El menú ──
    const a = await pagina(b, { token: 'tok-admin', usuario: 'admin', rol: 'ADMIN', nombre: 'ADMINISTRACION' });
    await a.goto(LAL + 'index.html'); await a.waitForSelector('#m-pagos:not([hidden])');
    ok(/Pagos de nómina/.test(await texto(a, '#m-pagos')), 'el menú de Administración trae «Pagos de nómina»');
    await foto(a, 'nomina_1_menu');
    const g = await pagina(b, { token: 'tok-planta', usuario: 'planta', rol: 'PLANTA', nombre: 'ADMINISTRADOR DE PLANTA' });
    await g.goto(LAL + 'index.html'); await g.waitForFunction(() => document.querySelectorAll('.mosaico:not([hidden])').length > 0);
    ok(await g.isHidden('#m-pagos') && await g.isHidden('#m-asistencia'), 'el administrador de la planta no lo ve');
    await g.context().close();

    // ── Colaboradores ──
    await a.click('#m-pagos'); await a.waitForSelector('#v-pagos:not([hidden]) .pago');
    ok(/asistencia\.html#pagos$/.test(a.url()) && await a.locator('#pg-lista .pago').count() === 2, '«Pagos de nómina» abre directo los pagos de la semana, con la gente de AVBA');
    ok(/no tienen sueldo por día/.test(await texto(a, '#p-aviso')), 'y dice lo que falta: ' + await texto(a, '#p-aviso'));
    await a.click('[data-v=colab]'); await a.waitForSelector('#c-lista .reng');
    ok(/2 colaboradores se agregaron solos desde «Personal por empresa»/.test(await texto(a, '#c-base')), 'Colaboradores: ' + (await texto(a, '#c-base')).slice(0, 130) + '…');
    const lista = await texto(a, '#c-lista');
    ok(lista.includes('QR ' + QR[RAMIRO]) && lista.includes('QR ' + QR[LUCIA]) && !/Credencial|QR AVBA|Sin QR/.test(lista), 'cada quien con el QR que ya tiene');
    ok(await a.isHidden('#c-dar') && await a.isHidden('#c-carnets') && await a.isHidden('#c-aviso'), 'sin botones para dar otro QR ni avisos');
    await foto(a, 'nomina_2_colaboradores');
    const ficha = async (n, puesto, turno) => {
      await a.click(`#c-lista .reng:has-text("${n}") button:has-text("Editar")`); await a.waitForSelector('#f-colab:not([hidden])');
      await a.fill('#fc-puesto', puesto); await a.dispatchEvent('#fc-puesto', 'change');
      await a.selectOption('#fc-turno', turno);
      if (n === RAMIRO) await foto(a, 'nomina_3_ficha');
      await a.click('#fc-guardar'); await a.waitForSelector('#f-colab', { state: 'hidden' });
    };
    await ficha(RAMIRO, 'Supervisores de seguridad', 'D'); await ficha(LUCIA, 'Paramédicos', 'N');
    await a.waitForFunction(() => /☀/.test(document.querySelector('#c-lista').textContent) && /🌙/.test(document.querySelector('#c-lista').textContent)).catch(() => {});      // la lista se vuelve a leer después de guardar
    const con = await texto(a, '#c-lista');
    ok(/SUPERVISORES DE SEGURIDAD · ☀/i.test(con) && /PARAM[EÉ]DICOS · 🌙/i.test(con), 'se les pone su puesto y su turno');
    await a.click('button:has-text("+ Agregar colaborador")'); await a.waitForSelector('#f-colab:not([hidden])');
    ok(/Número de su QR \(si lo dejas vacío, el que ya tiene\)/.test(await texto(a, '#fc-l-cred')) && await a.locator('#fc-puestos option').count() === 4, 'al agregar a alguien: «' + await texto(a, '#fc-l-cred') + '» y los puestos para elegir');
    await a.click('#fc-cancelar');

    // ── El enlace para que cada quien ponga su cuenta ──
    await a.click('#tab-registros'); await a.waitForSelector('#rg-crear');
    ok(/Quien ya tiene su QR de la caseta conserva el mismo; a quien es nuevo se le da al aprobarlo/.test(await texto(a, '#rg-qr-tx')) && !/recibe el número/.test(await texto(a, '#v-registros')), 'Registros explica que quien ya tiene QR conserva el suyo y a quien es nuevo se le da al aprobarlo');
    await a.click('#rg-crear'); await a.waitForSelector('#rg-url');
    const url = await a.inputValue('#rg-url');
    const t = await pagina(b, null, 390);
    await t.goto(url); await t.waitForSelector('#f:not([hidden])');
    ok(await t.isHidden('#tiene-qr') && await t.isHidden('#preg-qr') && /Si ya tienes tu QR de la caseta, es el mismo\. Si eres nuevo, tu QR te aparece aquí/.test(await texto(t, '#intro-tx')), 'en el teléfono no se pregunta por otro QR');
    ok(!/QR de AVBA/.test((await t.innerText('body')).replace(/\s+/g, ' ')), 'ni se habla del QR de AVBA');
    await foto(t, 'nomina_4_registro');
    await t.fill('#nombre', RAMIRO); await t.click('#sangre button >> nth=0'); await t.fill('#altura', '1.72'); await t.fill('#peso', '80');
    await t.click('#ident button:has-text("Pasaporte")');
    const [fc] = await Promise.all([t.waitForEvent('filechooser'), t.click('[data-lado=f]')]); await fc.setFiles({ name: 'id.png', mimeType: 'image/png', buffer: PNG });
    await t.waitForSelector('#foto-f img:not([hidden])');
    await t.fill('#clabe', C1); await t.click('#b-mio'); await t.check('#acepto'); await t.click('#b-enviar');
    await t.waitForSelector('#c-listo:not([hidden])');
    ok(/Si eres nuevo, tu QR te aparece aquí, en este mismo enlace, cuando Nómina te apruebe/.test(await texto(t, '#listo-tx')) && await t.isHidden('#b-guardar-qr'), 'al enviarlo: «' + await texto(t, '#listo-tx') + '»');

    // ── Administración lo aprueba ──
    await a.click('[data-v=colab]'); await a.click('#tab-registros'); await a.waitForSelector('#rg-lista .reg');
    ok((await texto(a, '#rg-lista')).includes('QR ' + QR[RAMIRO]), 'el registro ya sabe de quién es, con su QR');
    await foto(a, 'nomina_5_registros');
    await a.click('#rg-lista .reg button:has-text("Aprobar")');
    ok(new RegExp('Su QR es el ' + QR[RAMIRO]).test(await toast(a, /Aprobado/)), 'aprobado: conserva su QR');

    // ── El sueldo y el pago ──
    await a.click('[data-v=pagos]'); await a.waitForSelector('#pg-lista .pago');
    for (const [p, m] of [['SUPERVISORES DE SEGURIDAD', '1000'], ['PARAMEDICOS', '700']]) {
      const f = `.pto[data-pto="${p}"]`; if (!await a.isVisible(f)) await a.click('#p-puestos-caja summary');
      await a.click(f + ' [data-pto-cambiar]'); await a.fill(f + ' [data-pto-monto]', m); await a.click(f + ' [data-pto-guardar]'); await toast(a, new RegExp(p));
    }
    await a.waitForFunction(() => /\$1,400\.00/.test(document.querySelector('#pg-lista').textContent));
    const tr = await texto(a, tarjeta(RAMIRO));
    ok(/4 días × \$1,000\.00/.test(tr) && /Total a pagar\s*\$4,000\.00/.test(tr) && tr.includes('···· ' + C1.slice(-4)) && !tr.includes(C1), 'RAMIRO: 4 días × $1,000 = $4,000, a su cuenta terminación ' + C1.slice(-4));
    ok(/2 días × \$700\.00/.test(await texto(a, tarjeta(LUCIA))), 'LUCIA: sus 2 noches × $700');
    await foto(a, 'nomina_6_pagos');
    await a.click(tarjeta(RAMIRO) + ' [data-registrar-pago]');
    await a.setInputFiles('form[data-form-pago] input[name=comprobante]', { name: 'SPEI.pdf', mimeType: 'application/pdf', buffer: PDF });
    await a.click('form[data-form-pago] button[type=submit]');
    ok(/Pago de \$4,000\.00 a RAMIRO/.test(await toast(a, /Pago de/)), 'se registra el pago con su comprobante');
    await a.clock.runFor(8000);
    await a.click('#p-filtro button[data-f=pag]');
    ok(await a.locator('#pg-lista .pago').count() === 1 && /✔ Pagado \$4,000\.00/.test(await texto(a, tarjeta(RAMIRO))), 'y queda en «Pagados»');
    await foto(a, 'nomina_7_pagado');
    // En el teléfono de Administración, sin nada cortado
    const m = await pagina(b, { token: 'tok-admin', usuario: 'admin', rol: 'ADMIN', nombre: 'ADMINISTRACION' }, 390);
    await m.goto(LAL + 'asistencia.html#pagos'); await m.waitForSelector('#pg-lista .pago');
    ok(await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'en el teléfono cabe completo');
    ok(await m.evaluate(() => { const b = document.querySelector('#pestanas button[aria-selected=true]'), r = b.getBoundingClientRect(); return b.dataset.v === 'pagos' && r.left >= 0 && r.right <= innerWidth; }), 'y la pestaña «Pagos» queda a la vista, marcada');
    await foto(m, 'nomina_8_telefono');
    await t.reload(); await t.waitForSelector('#c-envios .estado.A');
    ok(/Aprobado: Nómina ya tiene tus datos/.test(await texto(t, '#envios')), 'y a la persona le sale aprobado en su teléfono');
    ok((await texto(t, '#envios')).includes(`Enviado el ${SAB.split('-').reverse().join('/')} a las 20:3`), 'con el día y la hora en que lo mandó (los de aquí, no la hora universal): ' + (/Enviado el [^·]+/.exec(await texto(t, '#envios')) || [''])[0].slice(0, 40));
  } catch (e) { fallas++; console.log('FALLA ' + (e && e.stack || e)); }
  await b.close();
  console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO BIEN'); process.exit(fallas ? 1 : 0);
})();
