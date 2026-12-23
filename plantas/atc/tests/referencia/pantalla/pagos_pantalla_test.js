// Los PAGOS DE NÓMINA en pantalla (Control de asistencia → «Pagos»; api/Pagos.php; cuidado 36) en la planta ATC (plantas.sh). Personas y
// números inventados. Pedido del usuario: «un apartado de pagos de nómina en donde me muestre la cantidad total que debo pagar por
// persona, así como los datos de pago que subió cada uno. Adicional, adjuntar el comprobante de pago».
// Nómina abre la semana pasada: sin sueldos, la caja «Sueldo por día de cada puesto» se abre sola con el aviso; pone el sueldo de cada
// puesto y a una persona el suyo (y la regresa al de su puesto); cada tarjeta dice su desglose y su total, sin turno de día ni de noche. En
// ATC no hay registro por enlace: todos empiezan «Sin datos de pago en el sistema» y Nómina los captura (tarjeta con su dígito de control,
// CLABE con su banco); quedan el banco y los últimos 4 números; el número completo y el titular se copian con un toque. Registra un pago con
// su comprobante (sin él no) y la tarjeta pasa a la pestaña «Pagados» con «Ver comprobante»; quitar el pago; el aviso si la semana cambia
// después; una pestaña por puesto; el Excel de la semana y el de un puesto. En un teléfono de 390 px nada se sale de lado. La vista previa
// sólo ve; quien pasa lista y el administrador de la planta no llegan a los pagos.
const { chromium } = require('playwright');
const { execSync, execFileSync } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const ATC = 'http://localhost:8796/controlaccesos/';
const DIR = path.join(os.tmpdir(), 'ca-atc-pagos-pantalla-' + new URL(ATC).port);      // las capturas y los Excel que se bajan
fs.rmSync(DIR, { recursive: true, force: true }); fs.mkdirSync(DIR, { recursive: true });
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const limpio = t => (t || '').replace(/\s+/g, ' ').trim();
const texto = async (p, sel) => limpio(await p.textContent(sel));
const post = async (accion, tok, payload = {}, extra = {}) => (await fetch(ATC + 'api/index.php', { method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok, ...extra }, body: JSON.stringify({ action: accion, payload }) })).json();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const dia = (f, n) => new Date(new Date(f + 'T12:00:00Z').getTime() + n * 86400e3).toISOString().slice(0, 10);
const D0 = dia(dia(hoy, -new Date(hoy + 'T12:00:00Z').getUTCDay()), -7);    // el domingo de la semana pasada
const dma = f => f.slice(8, 10) + '/' + f.slice(5, 7) + '/' + f.slice(0, 4);
const clabe = base17 => { const w = [3, 7, 1]; let s = 0; for (let i = 0; i < 17; i++) s += (+base17[i] * w[i % 3]) % 10; return base17 + ((10 - s % 10) % 10); };
const C1 = clabe('01218000123456789');  // una CLABE inventada con su dígito de control
const luhn = base => { let s = 0; for (let i = 0; i < base.length; i++) { let d = +base[base.length - 1 - i]; if (i % 2 === 0) { d *= 2; if (d > 9) d -= 9; } s += d; } return base + ((10 - s % 10) % 10); };
const T1 = luhn('411111000012345');     // un número de tarjeta inventado con su dígito de Luhn
const otroFin = n => n.slice(0, -1) + ((+n.slice(-1) + 1) % 10);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
const NOMINA = { token: 'tok-nomina', rol: 'NOMINA', usuario: 'nomina', nombre: 'NOMINA DE PRUEBA' };
const ADMIN = { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' };

async function pagina(b, s, ancho = 1200) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: 900 }, timezoneId: 'America/Mexico_City' });
  await ctx.addInitScript(s => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, s);
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => d.accept(d.type() === 'prompt' ? 'Comprobante equivocado' : undefined));
  return p;
}
const tarjeta = nombre => `.pago:has(.t b:text-is("${nombre}"))`;
async function abrirPagos(p) {
  await p.goto(ATC + 'asistencia.html');
  await p.click('#pestanas button[data-v=pagos]');
  await p.waitForSelector('#pg-lista .pago, #pg-lista .nota, #pg-lista .aviso, #pg-lista .vacio-pagos');
  await p.click('#p-ant');                                    // la semana pasada
  await p.waitForFunction(d => (document.getElementById('p-sem').textContent || '').includes(d), dma(D0));
  await p.waitForSelector('#pg-lista .pago');
}
// El aviso de abajo, con lo que dice (en cuanto sale: se quita solo)
const toast = async (p, re) => limpio(await (await p.waitForFunction(r => {
  const t = document.getElementById('toast');
  return t && !t.hidden && new RegExp(r).test(t.textContent) && t.textContent;
}, re.source, { timeout: 8000 })).jsonValue());
// Un Excel que se baja con un botón: el aviso, sus hojas, el título del resumen y los nombres de la hoja de la gente
const LEE = `import json, sys, openpyxl
wb = openpyxl.load_workbook(sys.argv[1])
print(json.dumps({'hojas': wb.sheetnames, 'titulo': wb['Resumen']['A1'].value, 'nombres': [f[1] for f in wb.worksheets[-1].iter_rows(min_row=7, values_only=True) if f[1]]}))`;
async function bajar(p, boton, archivo) {
  const [d] = await Promise.all([p.waitForEvent('download', { timeout: 15000 }), p.click(boton)]);
  const aviso = await toast(p, /Reporte listo/), ruta = path.join(DIR, archivo);
  await d.saveAs(ruta);
  return Object.assign(JSON.parse(execFileSync('python3', ['-I', '-c', LEE, ruta]).toString()), { archivo: d.suggestedFilename(), aviso });
}
const captura = (p, archivo) => p.screenshot({ path: path.join(DIR, archivo), fullPage: true });
const ancho = p => p.evaluate(() => document.documentElement.scrollWidth);

(async () => {
  const b = await chromium.launch();
  try {
    // ── La gente de la semana pasada (por la API) ──
    await post('ASIS_PLANTAS', 'tok-nomina');
    const PL = (await post('ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'ATC III Y IV' })).id;
    const alta = async (numero, nombre, puesto, mas = {}, extra = {}) => (await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { numero, nombre, puesto, planta_id: PL, ...mas }, extra)).id;
    const RAMIRO = await alta('101', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'Guardia', { foraneo: 1 });
    const LUCIA = await alta('102', 'LUCIA MENDEZ RIOS', 'Supervisor', { infonavit: 1, infonavit_monto: '850.50' });
    // MARTHA ya estaba esa semana (dada de alta antes) pero no tiene días: nada que pagar
    await alta('104', 'MARTHA ISELA GARZA ORTIZ', 'Chofer', {}, { 'X-Prueba-Ahora': dia(D0, -30) + ' 08:00:00' });
    const marca = (cid, n, estado, hora) => ({ uid: `pagos-pant-${cid}-${n}-${estado}`, colaborador_id: cid, estado, fecha: dia(D0, n), capturado: dia(hoy, -1) + ' ' + hora });
    const mr = await post('ASIS_MARCAR', 'tok-nomina', { marcas: [0, 1, 2, 3, 4, 5, 6].map(n => marca(RAMIRO, n, 'A', '08:00:00'))
      .concat([0, 1, 2, 3, 4, 5].map(n => marca(LUCIA, n, 'A', '08:00:00'))) });
    await post('ASIS_APOYO_GUARDAR', 'tok-nomina', { monto: 300, desde: D0 });
    ok(mr.guardadas === 13, 'preparado: tres colaboradores y los días de la semana pasada de dos');
    const TR = tarjeta('RAMIRO ESTEBAN VILLARREAL DUARTE'), TL = tarjeta('LUCIA MENDEZ RIOS'), TM = tarjeta('MARTHA ISELA GARZA ORTIZ');

    // ── Nómina abre «Pagos» en la semana pasada: todavía sin sueldos ──
    const n = await pagina(b, NOMINA);
    const registros = n.waitForResponse(r => /action=REG_LISTAR/.test(r.url()));
    await abrirPagos(n);
    ok(/domingo/.test(await texto(n, '#p-sem')) && (await texto(n, '#p-sem')).includes(dma(dia(D0, 6))), 'la semana de la nómina, de domingo a sábado: ' + await texto(n, '#p-sem'));
    ok(await n.$eval('#p-puestos-caja', d => d.open), 'sin sueldos, «Sueldo por día de cada puesto» se abre sola');
    ok(/2 personas no tienen sueldo por día/.test(await texto(n, '#p-aviso')), 'y el aviso lo dice: ' + await texto(n, '#p-aviso'));
    ok(/sin sueldo por día/.test(await texto(n, TL)) && /El total sale negativo/.test(await texto(n, TL)), 'la tarjeta de LUCIA dice «sin sueldo por día» (y que así su total sale negativo)');

    // ── El sueldo de cada puesto ──
    const puestos = await n.$$eval('#p-puestos .pto', l => l.map(x => x.querySelector('b').textContent + ': ' + x.querySelector('.m').textContent));
    ok(puestos.join(' | ') === ['Chofer', 'Guardia', 'Supervisor'].map(x => x + ': 1 persona · sin sueldo por día').join(' | '), 'los puestos de la gente de esa semana: ' + puestos.join(' | '));
    await n.click('.pto[data-pto="GUARDIA"] [data-pto-cambiar]');
    await n.click('.pto[data-pto="GUARDIA"] [data-pto-guardar]');
    ok(/Escribe el sueldo por día en pesos/.test(await toast(n, /sueldo por día/)), 'en blanco no se guarda');
    await n.fill('.pto[data-pto="GUARDIA"] [data-pto-monto]', '450');
    await n.click('.pto[data-pto="GUARDIA"] [data-pto-guardar]');
    ok(/GUARDIA es de \$450\.00/.test(await toast(n, /GUARDIA/)), 'Nómina pone $450 a «Guardia»');
    await n.waitForFunction(() => /\$5,250\.00/.test(document.querySelector('#pg-lista').textContent));
    await n.click('.pto[data-pto="SUPERVISOR"] [data-pto-cambiar]');
    await n.fill('.pto[data-pto="SUPERVISOR"] [data-pto-monto]', '520');
    await n.click('.pto[data-pto="SUPERVISOR"] [data-pto-guardar]');
    await toast(n, /SUPERVISOR/);
    await n.waitForFunction(() => /\$2,269\.50/.test(document.querySelector('#pg-lista').textContent));
    await (await registros).finished();
    ok(await n.isHidden('#tab-registros'), 'sin la pestaña «Registros»: en ATC no hay registro por enlace');
    // ── El reporte de la semana en Excel: la asistencia de cada día y el monto de cada quien ──
    const xs = await bajar(n, '#p-excel', 'reporte.xlsx');
    ok(new RegExp(`^ASISTENCIA_PAGOS_${D0}_[0-9a-f]{12}\\.xlsx$`).test(xs.archivo), '«📥 Reporte de la semana (Excel)» lo baja: ' + xs.archivo);
    ok(xs.hojas.join('|') === 'Resumen|Semana' && xs.nombres.length === 4 && xs.nombres[3] === 'TOTAL (3 personas)', 'el Excel trae el resumen y la semana con las 3 personas: ' + xs.hojas.join(', '));
    ok(xs.aviso === 'Reporte listo: Semana.', 'y lo dice: ' + xs.aviso);
    const tr = await texto(n, TR);
    ok(/7 días × \$450\.00 \(de su puesto\)\s*\$3,150\.00/.test(tr) && /Apoyo a foráneo\s*\$2,100\.00/.test(tr) && /Total a pagar\s*\$5,250\.00/.test(tr), 'RAMIRO: 7 × $450 + apoyo $2,100 = $5,250 (el desglose)');
    const tl = await texto(n, TL);
    ok(/6 días × \$520\.00/.test(tl) && /Infonavit\s*−\$850\.50/.test(tl) && /Total a pagar\s*\$2,269\.50/.test(tl), 'LUCIA: 6 × $520 − Infonavit $850.50 = $2,269.50');
    ok(/\$7,519\.50/.test(await texto(n, '#p-resumen')) && /Por pagar \(2\)/.test(await texto(n, '#p-resumen')), 'arriba: el total de la semana y por pagar (2)');
    ok(await n.isHidden('#p-aviso'), 'con sueldos ya no hay aviso');
    ok(await n.isHidden('#ft-pagos') && await n.locator('#pg-lista .gturno, #p-resumen [data-pago-turno], .etq.turno').count() === 0,
       'sin turno de día o de noche: ni títulos, ni filtro, ni lo que suma cada turno');

    // ── Los datos de pago: los captura Nómina (pedido del usuario, con la foto de la tarjeta de un supervisor: no todos tienen CLABE) ──
    ok(/Sin datos de pago en el sistema/.test(tr) && /Sin datos de pago en el sistema/.test(tl), 'nadie tiene datos de pago todavía: «Sin datos de pago en el sistema»');
    ok(await texto(n, TL + ' [data-cuenta-editar]') === 'Poner datos de pago', 'a quien no tiene, «Poner datos de pago»');
    await n.click(TL + ' [data-cuenta-editar]');
    await n.waitForSelector(TL + ' form[data-form-cuenta]');
    ok(await n.isChecked(TL + ' input[name=tipo][value=T]') && await n.isVisible('#pc-banco'), 'el formulario empieza en «Tarjeta de débito», con el banco');
    await n.fill('#pc-num', otroFin(T1));
    ok(/no cuadra/.test(await texto(n, '[data-pc-num-tx]')), 'un número con el último dígito mal: «no cuadra», al escribirlo');
    await n.fill('#pc-banco', 'bancoppel');
    await n.click('[data-pc-mio]');
    ok(await n.inputValue('#pc-tit') === 'LUCIA MENDEZ RIOS', '«Está a su nombre» pone su nombre');
    await n.click('form[data-form-cuenta] button[type=submit]');
    ok(/no cuadra/.test(await toast(n, /no cuadra/)), 'y no se guarda');
    await n.fill('#pc-num', T1.replace(/(\d{4})(?=\d)/g, '$1 '));
    ok(/✔ Número de tarjeta válido/.test(await texto(n, '[data-pc-num-tx]')), 'el bueno, con espacios: «✔ Número de tarjeta válido»');
    await n.check(TL + ' input[name=tipo][value=C]');
    ok(await n.isHidden('#pc-banco') && await texto(n, '[data-pc-num-tx]') === '16 de 18 números', 'con «CLABE» el banco sale de la CLABE y cuenta sus 18 números');
    await n.check(TL + ' input[name=tipo][value=N]');
    ok(await n.isVisible('#pc-banco') && await texto(n, '[data-pc-num-tx]') === '16 números', 'con «Número de cuenta», el banco otra vez');
    await n.check(TL + ' input[name=tipo][value=T]');
    await n.fill('#pc-nota', 'Tarjeta de nómina');
    await captura(n, 'cuenta_formulario.png');
    await n.click('form[data-form-cuenta] button[type=submit]');
    ok(new RegExp('Datos de pago de LUCIA MENDEZ RIOS: Tarjeta BANCOPPEL ···· ' + T1.slice(-4)).test(await toast(n, /Datos de pago de/)), 'se guarda y lo dice');
    await n.waitForSelector(TL + ' .pcta:has-text("Tarjeta ····")');
    let tc = await texto(n, TL);
    ok(await n.locator('form[data-form-cuenta]').count() === 0 && new RegExp('BANCOPPEL · Tarjeta ···· ' + T1.slice(-4)).test(tc) && /A nombre de: LUCIA MENDEZ RIOS/.test(tc)
       && /Los capturó NOMINA DE PRUEBA el .* · Tarjeta de nómina/.test(tc) && !tc.includes(T1),
       'su tarjeta: BANCOPPEL · Tarjeta ···· ' + T1.slice(-4) + ', quién la capturó y la nota (no el número completo)');
    await n.click(TL + ' [data-ver-clabe-pago]');
    await n.waitForSelector(TL + ' .clabe');
    ok(await texto(n, TL + ' .clabe') === T1.replace(/(\d{4})(?=\d)/g, '$1 ') && await texto(n, TL + ' [data-copiar-clabe]') === 'Copiar',
       '«Ver el número completo» en grupos de 4, con «Copiar»');

    // ── La CLABE de RAMIRO, y copiarla para la transferencia ──
    await n.click(TR + ' [data-cuenta-editar]');
    await n.check(TR + ' input[name=tipo][value=C]');
    await n.fill('#pc-num', C1);
    ok(await texto(n, '[data-pc-num-tx]') === '✔ CLABE válida · BBVA MÉXICO', 'una CLABE bien escrita dice de qué banco es');
    await n.click('[data-pc-mio]');
    await n.click('form[data-form-cuenta] button[type=submit]');
    await n.waitForSelector(TR + ' .pcta:has-text("CLABE ····")');
    tc = await texto(n, TR);
    ok(tc.includes('BBVA MÉXICO · CLABE ···· ' + C1.slice(-4)) && /A nombre de: RAMIRO ESTEBAN VILLARREAL DUARTE/.test(tc) && !tc.includes(C1)
       && await texto(n, TR + ' [data-cuenta-editar]') === 'Cambiar datos de pago',
       'RAMIRO: su banco y los últimos 4 números de su CLABE (no la completa)');
    await n.click(TR + ' [data-ver-clabe-pago]');
    await n.waitForSelector(TR + ' .clabe');
    ok(await texto(n, TR + ' .clabe') === C1.replace(/^(\d{3})(\d{3})(\d{11})(\d)$/, '$1 $2 $3 $4'), '«Ver la CLABE completa» la enseña en grupos');
    // Pedido del usuario: «así como da la opción de copiar la clave interbancaria. También debe existir la opción de copiar el nombre»
    await n.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(ATC).origin });
    const portapapeles = () => n.evaluate(() => navigator.clipboard.readText());
    await n.click(TR + ' [data-copiar-clabe]');
    ok(/CLABE copiada/.test(await toast(n, /CLABE copiada/)) && await portapapeles() === C1, '«Copiar» la CLABE: queda en el portapapeles');
    ok(await texto(n, TR + ' [data-copiar-nombre]') === 'Copiar el nombre', 'junto al titular, «Copiar el nombre»');
    await n.click(TR + ' [data-copiar-nombre]');
    ok(/Nombre copiado: RAMIRO ESTEBAN VILLARREAL DUARTE/.test(await toast(n, /Nombre copiado/)) && await portapapeles() === 'RAMIRO ESTEBAN VILLARREAL DUARTE',
       '«Copiar el nombre» copia el nombre del titular de la cuenta');
    await n.click(TL + ' [data-ver-clabe-pago]');
    await n.click(TL + ' [data-copiar-clabe]');
    ok(/Número copiado/.test(await toast(n, /Número copiado/)) && await portapapeles() === T1, 'el número de la tarjeta de LUCIA también se copia');
    // Un teléfono sin el portapapeles del navegador: se copia con un campo oculto
    await n.evaluate(() => { Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }); document.getElementById('toast').hidden = true; });
    await n.click(TR + ' [data-copiar-nombre]');
    ok(/Nombre copiado/.test(await toast(n, /Nombre copiado|No se pudo copiar/)) && await n.locator('body > textarea').count() === 0,
       'sin el portapapeles del navegador también se copia (y no deja nada en la página)');

    // ── Cambiar y quitar los datos de pago ──
    await n.click(TL + ' [data-cuenta-editar]');
    await n.waitForSelector(TL + ' form[data-form-cuenta]');
    ok(await n.inputValue('#pc-num') === T1 && await n.inputValue('#pc-banco') === 'BANCOPPEL' && await n.inputValue('#pc-nota') === 'Tarjeta de nómina'
       && await n.isVisible(TL + ' [data-quitar-cuenta]'),
       '«Cambiar datos de pago» trae lo de ahora (y «Quitar estos datos»)');
    await n.fill('#pc-tit', 'Pedro Mendez Solis');
    await n.click('form[data-form-cuenta] button[type=submit]');
    ok(/Ojo: está a nombre de otra persona/.test(await toast(n, /PEDRO MENDEZ SOLIS/)), 'a nombre de otra persona: se guarda y lo avisa');
    await n.waitForSelector(TL + ' .pcta:has-text("PEDRO MENDEZ SOLIS")');
    ok(/⚠ la cuenta está a nombre de otra persona/.test(await texto(n, TL + ' .pcta')), 'y su tarjeta lo dice: «⚠ la cuenta está a nombre de otra persona»');
    await n.click(TL + ' [data-cuenta-editar]');
    await n.click(TL + ' [data-quitar-cuenta]');
    ok(/Ya no tiene datos de pago\./.test(await toast(n, /Se quitaron/)), '«Quitar estos datos» (pregunta antes)');
    await n.waitForSelector(TL + ' .pcta.no');
    ok(/Sin datos de pago en el sistema/.test(await texto(n, TL + ' .pcta')) && await texto(n, TL + ' [data-cuenta-editar]') === 'Poner datos de pago',
       'LUCIA, otra vez sin datos de pago');

    // ── A LUCIA, su propio sueldo; y de regreso al de su puesto ──
    await n.click(TL + ' [data-cambiar-sueldo]');
    ok(await n.locator('[data-sueldo-puesto]').count() === 0, '«Cambiar su sueldo» (todavía con el de su puesto)');
    await n.fill('#ps-monto', '600');
    await n.click('[data-sueldo-guardar]');
    ok(/LUCIA MENDEZ RIOS gana \$600\.00/.test(await toast(n, /LUCIA MENDEZ RIOS gana/)), 'LUCIA gana distinto a su puesto: $600');
    await n.waitForFunction(() => /\$2,749\.50/.test(document.querySelector('#pg-lista').textContent));
    ok(/6 días × \$600\.00 \(su sueldo\)/.test(await texto(n, TL)), 'su tarjeta dice «su sueldo»');
    await n.click(TL + ' [data-cambiar-sueldo]');
    await n.click('[data-sueldo-puesto]');
    ok(/LUCIA MENDEZ RIOS gana el sueldo de su puesto/.test(await toast(n, /gana el sueldo de su puesto/)), '«Usar el de su puesto»');
    await n.waitForFunction(() => /\$2,269\.50/.test(document.querySelector('#pg-lista').textContent));
    ok(/6 días × \$520\.00 \(de su puesto\)/.test(await texto(n, TL)), '…y vuelve a los $520');

    // ── Registrar el pago de RAMIRO con su comprobante ──
    await n.click(TR + ' [data-registrar-pago]');
    ok(await n.inputValue('#pp-monto') === '5250.00' && await n.inputValue('#pp-fecha') === hoy, 'el formulario trae el total y la fecha de hoy');
    await n.click('form[data-form-pago] button[type=submit]');
    ok(/Adjunta el comprobante/.test(await toast(n, /comprobante/)), 'sin comprobante no se guarda');
    const adjuntar = (p, nombre, tipo, datos) => p.setInputFiles('form[data-form-pago] input[name=comprobante]', { name: nombre, mimeType: tipo, buffer: datos });
    await adjuntar(n, 'video.pdf', 'application/pdf', Buffer.alloc(10 * 1048576 + 1, 'x'));
    await n.click('form[data-form-pago] button[type=submit]');
    ok(/pesa demasiado \(máximo 10 MB\)/.test(await toast(n, /pesa demasiado/)), 'uno de más de 10 MB tampoco');
    await adjuntar(n, 'Comprobante SPEI.pdf', 'application/pdf', PDF);
    ok(/Comprobante SPEI\.pdf/.test(await texto(n, 'form[data-form-pago] [data-archivo]')), 'dice qué archivo se adjuntó');
    await n.fill('#pp-monto', '0');
    await n.click('form[data-form-pago] button[type=submit]');
    ok(/Escribe lo que le pagaste/.test(await toast(n, /lo que le pagaste/)) && sql('SELECT COUNT(*) FROM asis_pagos') === '0', 'un pago de $0 tampoco: nada se ha guardado');
    await n.fill('#pp-monto', '5250');
    await n.fill('#pp-ref', 'SPEI 777');
    await n.click('form[data-form-pago] button[type=submit]');
    // Pedido del usuario: la tarjeta se pone en verde y se va de «Por pagar» a la pestaña «Pagados» (el letrero se lee mientras está a la vista)
    const sale = await n.waitForFunction(() => {
      const c = document.querySelector('#pg-lista .pago.pagado.recien');
      return c && c.querySelector('.t b').textContent + ': ' + c.querySelector('.sale').textContent;
    });
    ok(await sale.jsonValue() === 'RAMIRO ESTEBAN VILLARREAL DUARTE: ✔ Pagado · pasa a la pestaña «Pagados»', 'un momento en verde en «Por pagar»: «✔ Pagado · pasa a la pestaña «Pagados»»');
    ok(/Pago de \$5,250\.00 a RAMIRO.*Pasó a la pestaña «Pagados»/.test(await texto(n, '#toast')), 'el pago se guarda y el aviso dice que pasa a «Pagados»');
    await n.waitForSelector(TR, { state: 'detached', timeout: 8000 });
    ok(await n.locator('#pg-lista .pago').count() === 1 && await n.isVisible(TL), '…y se va: en «Por pagar» sólo queda LUCIA');
    ok(await texto(n, '#p-filtro [data-n=pend]') === '1' && await texto(n, '#p-filtro [data-n=pag]') === '1', 'las pestañas: Por pagar (1) y Pagados (1)');
    ok(/\$5,250\.00\s*Pagado \(1\)/.test(await texto(n, '#p-resumen')) && /\$2,269\.50\s*Por pagar \(1\)/.test(await texto(n, '#p-resumen')), 'arriba: pagado (1) y por pagar (1)');

    // ── La pestaña «Pagados» ──
    await n.click('#p-filtro button[data-f=pag]');
    ok(await n.locator('#pg-lista .pago').count() === 1 && await n.isVisible(TR + '.pagado'), '«Pagados»: sólo RAMIRO, en verde');
    const tp = await texto(n, TR);
    ok(tp.includes('✔ Pagado $5,250.00 el ' + dma(hoy)) && /Ref\. SPEI 777/.test(tp) && /Lo registró NOMINA DE PRUEBA/.test(tp) && !/pasa a la pestaña/.test(tp),
       'la tarjeta: «Pagado» con su fecha, la referencia y quién lo registró');
    ok(await n.locator(TR + ' [data-registrar-pago]').count() === 0, 'ya no se le puede registrar otro pago esta semana');
    const href = await n.getAttribute(TR + ' a[data-comprobante]', 'href');
    ok(/Ver comprobante \(PDF\)/.test(tp) && /tipo=pago_comprobante/.test(href), '«Ver comprobante (PDF)»');
    const resp = await n.request.get(ATC + href);
    ok(resp.status() === 200 && (await resp.body()).equals(PDF), '…abre el PDF que se adjuntó');
    await captura(n, 'pagados.png');
    await n.click('#p-filtro button[data-f=pend]');
    ok(await n.locator('#pg-lista .pago').count() === 1 && await n.isVisible(TL), '«Por pagar»: sólo LUCIA');
    await n.fill('#p-q', 'lucia');
    ok(await n.locator('#pg-lista .pago').count() === 1, 'buscar por nombre');
    await n.fill('#p-q', '102');
    ok(await n.locator('#pg-lista .pago').count() === 1, 'o por su número');
    await n.fill('#p-q', 'ramiro');
    ok(/Nadie con esa búsqueda en «Por pagar»/.test(await texto(n, '#pg-lista')), 'la búsqueda es de la pestaña (RAMIRO ya está en «Pagados»)');
    await n.fill('#p-q', '');
    // «Nada que pagar»: quien no tiene días ni nada que pagar esta semana (no está pendiente)
    ok(await n.isVisible('#p-filtro button[data-f=cero]') && await texto(n, '#p-filtro [data-n=cero]') === '1', '«Nada que pagar (1)»: MARTHA, sin días esa semana');
    await n.click('#p-filtro button[data-f=cero]');
    ok(await n.locator('#pg-lista .pago').count() === 1 && /Sin días laborados esta semana/.test(await texto(n, TM)) && /7 días sin marcar o sin entrada/.test(await texto(n, TM))
       && await n.locator('[data-registrar-pago]').count() === 0,
       '…con su tarjeta: «Sin días laborados esta semana: nada que pagar» (y que nadie le pasó lista)');

    // ── Quitar el pago: regresa a «Por pagar» ──
    await n.click('#p-filtro button[data-f=pag]');
    await n.click(TR + ' [data-quitar-pago]');
    ok(/Se quitó el pago de \$5,250\.00.*Regresó a la pestaña «Por pagar»/.test(await toast(n, /Se quitó/)), 'quitar el pago (pregunta por qué) y regresa a «Por pagar»');
    await n.waitForFunction(() => /Todavía no hay pagos registrados esta semana/.test(document.getElementById('pg-lista').textContent));
    ok(await texto(n, '#p-filtro [data-n=pag]') === '0' && await texto(n, '#p-filtro [data-n=pend]') === '2', '«Pagados» queda vacía y «Por pagar» con 2');
    await n.click('#p-filtro button[data-f=pend]');
    await n.waitForSelector(TR + ' [data-registrar-pago]');
    ok(sql('SELECT quitado_motivo FROM asis_pagos WHERE vigente IS NULL') === 'Comprobante equivocado', 'queda en el historial con el motivo');

    // ── Las pestañas de cada puesto (pedido del usuario: «separar supervisores, paramédicos, control de acceso y demás puestos en pestañas diferentes») ──
    const pestanas = await n.$$eval('#p-ptos button', bs => bs.map(x => x.textContent.replace(/\s+/g, ' ').trim()));
    ok(pestanas.join(' | ') === 'Todos los puestos 3 | Chofer 1 | Guardia 1 | Supervisor 1', 'una pestaña por puesto con gente esa semana, por nombre y con cuántos: ' + pestanas.join(' | '));
    ok(await n.$eval('#p-ptos [aria-selected=true]', x => x.dataset.ptoTab) === '' && await n.isHidden('#p-pto-res'), 'empieza en «Todos los puestos» (arriba sigue el total de la semana)');
    await n.click('#p-ptos [data-pto-tab="GUARDIA"]');
    await n.waitForSelector('#p-pto-res:not([hidden])');
    ok(await n.locator('#pg-lista .pago').count() === 1 && await n.isVisible(TR), '«Guardia»: sólo RAMIRO');
    const cifras = await texto(n, '#p-pto-cifras');
    ok(await texto(n, '#p-pto-tit') === 'Guardia · 1 persona' && /\$5,250\.00\s*Total de la semana/.test(cifras) && /\$0\.00\s*Pagado \(0\)/.test(cifras)
       && /\$5,250\.00\s*Por pagar \(1\)/.test(cifras) && !/turno/i.test(cifras), 'lo que suma el puesto (sin turnos): ' + cifras);
    ok(await texto(n, '#p-filtro [data-n=pend]') === '1' && await texto(n, '#p-filtro [data-n=pag]') === '0', '«Por pagar» y «Pagados» cuentan sólo a la gente del puesto');
    ok(/\$7,519\.50/.test(await texto(n, '#p-resumen')), 'arriba sigue el total de toda la semana');
    await captura(n, 'puesto.png');
    // El Excel de este puesto
    const xp = await bajar(n, '#p-excel-pto', 'puesto.xlsx');
    ok(/Sólo Guardia$/.test(xp.titulo) && xp.hojas.join('|') === 'Resumen|Semana' && xp.nombres.join('|') === 'RAMIRO ESTEBAN VILLARREAL DUARTE|TOTAL (1 persona)',
       '«📥 Excel de este puesto»: sólo RAMIRO: ' + JSON.stringify(xp));
    ok(xp.aviso === 'Reporte listo de Guardia: Semana.', 'y lo dice: ' + xp.aviso);
    // Chofer: nadie por pagar (MARTHA no tiene días)
    await n.click('#p-ptos [data-pto-tab="CHOFER"]');
    ok(/Nadie de «Chofer» por pagar esta semana/.test(await texto(n, '#pg-lista')), '«Chofer»: nadie por pagar (MARTHA no tiene días)');
    await n.click('#p-filtro button[data-f=cero]');
    ok(await n.locator('#pg-lista .pago').count() === 1 && await n.isVisible(TM), '…en «Nada que pagar», MARTHA');
    // La pestaña se recuerda en el equipo
    await n.click('#p-ptos [data-pto-tab="GUARDIA"]');
    ok(await n.$eval('#p-filtro [aria-selected=true]', x => x.dataset.f) === 'pend', 'al cambiar de puesto, «Nada que pagar» (que ahí no hay) regresa a «Por pagar»');
    await abrirPagos(n);
    ok(await n.$eval('#p-ptos [aria-selected=true]', x => x.dataset.ptoTab) === 'GUARDIA' && await n.locator('#pg-lista .pago').count() === 1,
       'al volver a abrir, sigue en «Guardia»');
    await n.click('#p-ptos [data-pto-tab=""]');
    ok(await n.locator('#pg-lista .pago').count() === 2 && await n.isHidden('#p-pto-res'), '«Todos los puestos»: los dos que faltan por pagar');
    // Una semana que todavía no empieza, con un bono ya cargado (con la plantilla, en CSV): se ve, pero no se paga por adelantado
    const fd = new FormData();
    fd.append('action', 'ASIS_SEMANA_CARGAR'); fd.append('modo', 'aplicar');
    fd.append('archivo', new Blob([`Nombre,DOM ${dma(dia(D0, 14))},Bonos ($)\nRAMIRO ESTEBAN VILLARREAL DUARTE,,300\n`], { type: 'text/csv' }), 'semana.csv');
    await fetch(ATC + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer tok-nomina' }, body: fd });
    await n.click('#p-sig'); await n.waitForFunction(d => document.getElementById('p-sem').textContent.includes(d), dma(dia(D0, 7)));
    await n.click('#p-sig'); await n.waitForFunction(d => document.getElementById('p-sem').textContent.includes(d), dma(dia(D0, 14)));
    ok(/Esa semana todavía no empieza/.test(await texto(n, '#p-aviso')) && /\+ Bonos\s*\$300\.00/.test(await texto(n, TR)) && await n.locator('[data-registrar-pago]').count() === 0,
       'una semana que no ha empezado lo dice y no deja registrar pagos, aunque ya tenga un bono');
    await n.context().close();

    // ── En un teléfono de 390 px: pagarles a los dos deja «Por pagar» vacía ──
    const t = await pagina(b, NOMINA, 390);
    await abrirPagos(t);
    await t.click(TL + ' [data-cuenta-editar]');
    await t.waitForSelector('form[data-form-cuenta]');
    ok(await ancho(t) <= 390, 'los datos de pago en el teléfono: nada se sale de lado');
    await captura(t, 'telefono_cuenta.png');
    await t.click('[data-cancelar-cuenta]');
    await t.click(TL + ' [data-registrar-pago]');
    ok(await ancho(t) <= 390, 'en el teléfono nada se sale de lado (' + await ancho(t) + ' px)');
    await captura(t, 'telefono.png');
    for (const sel of [TL, TR]) {
      if (sel !== TL) await t.click(sel + ' [data-registrar-pago]');
      await adjuntar(t, 'pago.png', 'image/png', PNG);
      await t.click('form[data-form-pago] button[type=submit]');
      await t.waitForSelector(sel, { state: 'detached', timeout: 10000 });
    }
    await t.waitForFunction(() => /No hay pagos pendientes/.test(document.getElementById('pg-lista').textContent));
    ok(/Todos los de esta semana ya están pagados/.test(await texto(t, '#pg-lista')) && await texto(t, '#p-filtro [data-n=pag]') === '2',
       'con todos pagados, «Por pagar» dice «✔ No hay pagos pendientes» y «Pagados (2)»');
    ok(await ancho(t) <= 390, 'las pestañas tampoco se salen de lado');
    await t.click('#p-ptos [data-pto-tab="SUPERVISOR"]');
    await t.waitForSelector('#p-pto-res:not([hidden])');
    ok(await ancho(t) <= 390, 'la pestaña de un puesto, con lo que suma, tampoco se sale de lado');
    await captura(t, 'telefono_puesto.png');
    // La semana cambia después del pago (una falta de RAMIRO): se avisa arriba y en su tarjeta, y lo pagado se queda
    await post('ASIS_MARCAR', 'tok-nomina', { marcas: [marca(RAMIRO, 6, 'F', '09:00:00')] });
    await t.click('#p-ptos [data-pto-tab=""]');
    await t.click('#p-filtro button[data-f=pag]');
    await t.click('#p-recargar');
    await t.waitForSelector('#p-aviso:not([hidden])');
    const tcam = await texto(t, TR);
    ok(/1 pago registrado ya no coincide con el cálculo/.test(await texto(t, '#p-aviso')) && /Se pagó con el cálculo de \$5,250\.00 y ahora da \$4,500\.00/.test(tcam)
       && /✔ Pagado \$5,250\.00/.test(tcam), 'si la semana cambia después del pago, se avisa: ' + await texto(t, '#p-aviso'));
    ok(await ancho(t) <= 390, 'y tampoco se sale de lado');
    await captura(t, 'telefono_cambio.png');
    await t.context().close();

    // ── La vista previa (Administración, como Nómina): sólo ver ──
    const v = await pagina(b, ADMIN);
    await v.goto(ATC + 'asistencia.html?como=' + sql("SELECT id FROM usuarios WHERE usuario = 'nomina'"));
    await v.waitForSelector('#previa:not([hidden])');
    await v.click('#pestanas button[data-v=pagos]');
    await v.click('#p-ant');
    await v.waitForFunction(d => (document.getElementById('p-sem').textContent || '').includes(d)
      && /No hay pagos pendientes/.test(document.getElementById('pg-lista').textContent), dma(D0));
    await v.click('#p-filtro button[data-f=pag]');
    await v.waitForSelector('#pg-lista .pago.pagado');
    const botones = '[data-registrar-pago], [data-pto-cambiar], [data-cambiar-sueldo], [data-quitar-pago], [data-cuenta-editar]';
    ok(await v.locator('#pg-lista .pago').count() === 2 && await v.locator(botones).count() === 0,
       'en la vista previa se ven los pagos (en «Pagados») sin botones para cambiar nada');
    await v.context().close();

    // ── Quien no los maneja no llega a los pagos desde la pantalla ──
    const l = await pagina(b, { token: 'tok-lista1', rol: 'ASISTENCIA', usuario: 'lista1', nombre: 'LISTA PLANTA NORTE' });
    await l.goto(ATC + 'asistencia.html');
    await l.waitForSelector('#todo:not([hidden])');
    ok(await l.isHidden('#pestanas') && await l.isHidden('#v-pagos'), 'quien pasa lista sólo tiene el pase de lista: sin la pestaña «Pagos»');
    await l.context().close();
    const pl = await pagina(b, { token: 'tok-planta', rol: 'PLANTA', usuario: 'planta', nombre: 'ADMINISTRADOR DE PLANTA' });
    await pl.goto(ATC + 'asistencia.html');
    await pl.waitForSelector('#sin-permiso:not([hidden])');
    ok(/Esta pantalla es del control de asistencia/.test(await texto(pl, '#sin-permiso')) && await pl.isHidden('#todo'),
       'el administrador de la planta no entra al control de asistencia');
    await pl.context().close();
  } catch (e) {
    fallas++; console.log('FALLA ' + (e.stack || e));
  }
  await b.close();
  console.log(fallas ? `\n${fallas} FALLAS (capturas en ${DIR})` : '\nTODAS LAS PRUEBAS PASARON');
  process.exit(fallas ? 1 : 0);
})();
