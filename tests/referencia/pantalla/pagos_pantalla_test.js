// Los PAGOS DE NÓMINA en pantalla (Control de asistencia → «Pagos»; api/Pagos.php; cuidado 36). Pedido del usuario: «un apartado de
// pagos de nómina en donde me muestre la cantidad total que debo pagar por persona, así como los datos de pago que subió cada uno.
// Adicional, adjuntar el comprobante de pago». Nómina abre la semana pasada: sin sueldos, la caja «Sueldo por día de cada puesto» se
// abre sola con el aviso; pone el sueldo de cada puesto y a una persona el suyo; cada tarjeta dice su desglose y su total, sus datos de
// pago (el banco y los últimos 4 números; «Ver la CLABE completa» con «Copiar») o «Sin datos de pago»; registra un pago con su
// comprobante (sin él no) y la tarjeta dice «Pagado» con «Ver comprobante»; los filtros; quitar el pago. En un teléfono de 390 px nada
// se sale de lado. La vista previa sólo ve. ATC: los pagos sin datos de pago. Contra las dos plantas (plantas.sh). Personas inventadas.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const path = require('path');
const B = 'http://localhost:8796/';
const ATC = B + 'controlaccesos/', CDU = B + 'controlaccesos-cdu/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = (base, q) => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const cdu = q => sql('ca_prueba_cdu', q);
const texto = async (p, sel) => ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const espera = ms => new Promise(r => setTimeout(r, ms));
const post = async (raiz, accion, tok, payload = {}) => (await fetch(raiz + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) })).json();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const dia = (f, n) => new Date(new Date(f + 'T12:00:00Z').getTime() + n * 86400e3).toISOString().slice(0, 10);
const D0 = dia(dia(hoy, -new Date(hoy + 'T12:00:00Z').getUTCDay()), -7);    // el domingo de la semana pasada
const dma = f => f.slice(8, 10) + '/' + f.slice(5, 7) + '/' + f.slice(0, 4);
const clabe = base17 => { const w = [3, 7, 1]; let s = 0; for (let i = 0; i < 17; i++) s += (+base17[i] * w[i % 3]) % 10; return base17 + ((10 - s % 10) % 10); };
const C1 = clabe('01218000123456789');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
const NOMINA = { token: 'tok-nomina', rol: 'NOMINA', usuario: 'nomina', nombre: 'NOMINA DE PRUEBA' };
const ADMIN = { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' };

async function pagina(b, raiz, s, ancho = 1200) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: 900 }, timezoneId: 'America/Mexico_City' });
  const clave = raiz === CDU ? 'ca_cdu_sesion' : 'ca_sesion';
  if (s) await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, [clave, s]);
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => d.accept(d.type() === 'prompt' ? 'Comprobante equivocado' : undefined));
  return p;
}
const tarjeta = nombre => `.pago:has(b:text-is("${nombre}"))`;
async function abrirPagos(p, raiz) {
  await p.goto(raiz + 'asistencia.html');
  await p.click('#pestanas button[data-v=pagos]');
  await p.waitForSelector('#pg-lista .pago, #pg-lista .nota, #pg-lista .aviso');
  await p.click('#p-ant');                                    // la semana pasada
  await p.waitForFunction(d => (document.getElementById('p-sem').textContent || '').includes(d), dma(D0));
  await p.waitForSelector('#pg-lista .pago');
}
async function toast(p, re) {
  await p.waitForFunction(r => { const t = document.getElementById('toast'); return t && !t.hidden && new RegExp(r).test(t.textContent); }, re.source, { timeout: 8000 });
  return (await texto(p, '#toast'));
}

(async () => {
  const b = await chromium.launch();
  try {
    // ── La gente de la semana pasada (por la API) ──
    await post(CDU, 'ASIS_PLANTAS', 'tok-nomina');
    const PL = (await post(CDU, 'ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'CDU' })).id;
    const RAMIRO = (await post(CDU, 'ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', puesto: 'Control de acceso', planta_id: PL, foraneo: 1 })).id;
    const LUCIA = (await post(CDU, 'ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { nombre: 'LUCIA MENDEZ RIOS', puesto: 'Paramédicos', planta_id: PL, infonavit: 1, infonavit_monto: '850.50' })).id;
    const marcas = [];
    for (let n = 0; n < 7; n++) marcas.push({ uid: `pagos-pant-r-${n}`, colaborador_id: RAMIRO, estado: 'A', fecha: dia(D0, n), capturado: `${hoy} 08:00:00` });
    for (let n = 0; n < 6; n++) marcas.push({ uid: `pagos-pant-l-${n}`, colaborador_id: LUCIA, estado: 'A', fecha: dia(D0, n), capturado: `${hoy} 08:00:00` });
    const mr = await post(CDU, 'ASIS_MARCAR', 'tok-nomina', { marcas });
    await post(CDU, 'ASIS_APOYO_GUARDAR', 'tok-nomina', { monto: 300, desde: D0 });
    // RAMIRO manda su registro con su CLABE y Nómina lo aprueba
    const K = (/k=([A-Za-z0-9_-]{32})$/.exec((await post(CDU, 'REG_ENLACE_NUEVO', 'tok-nomina', { base: CDU })).url || '') || [])[1];
    const fd = new FormData();
    for (const [a, v] of Object.entries({ action: 'REG_ENVIAR', uid: 'reg-pp-1', token: 'T'.repeat(40), nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', qr_pedido: '', sangre: 'O+',
      altura: '1.72', peso: '80', ident_tipo: 'PASAPORTE', ident_otra: '', clabe: C1, titular: 'RAMIRO ESTEBAN VILLARREAL DUARTE', consentimiento: '1' })) fd.append(a, v);
    fd.append('frente', new Blob([PNG], { type: 'image/png' }), 'frente.png');
    await (await fetch(CDU + 'api/index.php', { method: 'POST', headers: { 'X-Registro': K }, body: fd })).json();
    const regId = cdu("SELECT id FROM asis_registros WHERE uid = 'reg-pp-1'");
    const ap = await post(CDU, 'REG_APROBAR', 'tok-nomina', { id: +regId, colaborador_id: RAMIRO, puesto: 'CONTROL DE ACCESO', turno: 'D' });
    ok(ap.status === 'success' && mr.guardadas === 13, 'preparado: dos colaboradores, sus días de la semana pasada y el registro aprobado de RAMIRO');

    // ── Nómina abre «Pagos» en la semana pasada: todavía sin sueldos ──
    const n = await pagina(b, CDU, NOMINA);
    await abrirPagos(n, CDU);
    ok(/domingo/.test(await texto(n, '#p-sem')) && (await texto(n, '#p-sem')).includes(dma(dia(D0, 6))), 'la semana de la nómina, de domingo a sábado: ' + await texto(n, '#p-sem'));
    ok(await n.$eval('#p-puestos-caja', d => d.open), 'sin sueldos, «Sueldo por día de cada puesto» se abre sola');
    ok(/2 personas no tienen sueldo por día/.test(await texto(n, '#p-aviso')), 'y el aviso lo dice: ' + await texto(n, '#p-aviso'));
    ok(/sin sueldo por día/.test(await texto(n, tarjeta('LUCIA MENDEZ RIOS'))), 'la tarjeta de LUCIA dice «sin sueldo por día»');

    // ── El sueldo de cada puesto ──
    await n.click('.pto[data-pto="CONTROL DE ACCESO"] [data-pto-cambiar]');
    await n.fill('.pto[data-pto="CONTROL DE ACCESO"] [data-pto-monto]', '450');
    await n.click('.pto[data-pto="CONTROL DE ACCESO"] [data-pto-guardar]');
    ok(/CONTROL DE ACCESO es de \$450\.00/.test(await toast(n, /CONTROL DE ACCESO/)), 'Nómina pone $450 a «Control de acceso»');
    await n.waitForFunction(() => /\$5,250\.00/.test(document.querySelector('#pg-lista').textContent));
    await n.click('.pto[data-pto="PARAMEDICOS"] [data-pto-cambiar]');
    await n.fill('.pto[data-pto="PARAMEDICOS"] [data-pto-monto]', '520');
    await n.click('.pto[data-pto="PARAMEDICOS"] [data-pto-guardar]');
    await toast(n, /PARAMEDICOS/);
    await n.waitForFunction(() => /\$2,269\.50/.test(document.querySelector('#pg-lista').textContent));
    const tr = await texto(n, tarjeta('RAMIRO ESTEBAN VILLARREAL DUARTE'));
    ok(/7 días × \$450\.00 \(de su puesto\)\s*\$3,150\.00/.test(tr) && /Apoyo a foráneo\s*\$2,100\.00/.test(tr) && /Total a pagar\s*\$5,250\.00/.test(tr), 'RAMIRO: 7 × $450 + apoyo $2,100 = $5,250 (el desglose)');
    const tl = await texto(n, tarjeta('LUCIA MENDEZ RIOS'));
    ok(/6 días × \$520\.00/.test(tl) && /Infonavit\s*−\$850\.50/.test(tl) && /Total a pagar\s*\$2,269\.50/.test(tl), 'LUCIA: 6 × $520 − Infonavit $850.50 = $2,269.50');
    ok(/\$7,519\.50/.test(await texto(n, '#p-resumen')) && /Por pagar \(2\)/.test(await texto(n, '#p-resumen')), 'arriba: el total de la semana y por pagar (2)');
    ok(await n.isHidden('#p-aviso'), 'con sueldos ya no hay aviso');

    // ── Los datos de pago ──
    ok(/BBVA MÉXICO · CLABE ···· 7899/.test(tr) && /A nombre de: RAMIRO ESTEBAN VILLARREAL DUARTE/.test(tr) && !tr.includes(C1), 'RAMIRO: su banco y los últimos 4 números de su CLABE (no la completa)');
    ok(/Sin datos de pago: no tiene un registro aprobado/.test(tl), 'LUCIA: «Sin datos de pago»');
    await n.click(tarjeta('RAMIRO ESTEBAN VILLARREAL DUARTE') + ' [data-ver-clabe-pago]');
    await n.waitForSelector(tarjeta('RAMIRO ESTEBAN VILLARREAL DUARTE') + ' .clabe');
    ok((await texto(n, tarjeta('RAMIRO ESTEBAN VILLARREAL DUARTE') + ' .clabe')) === C1.replace(/^(\d{3})(\d{3})(\d{11})(\d)$/, '$1 $2 $3 $4'), '«Ver la CLABE completa» la enseña en grupos');
    ok(await n.isVisible(tarjeta('RAMIRO ESTEBAN VILLARREAL DUARTE') + ' [data-copiar-clabe]'), '…con «Copiar»');

    // ── A LUCIA, su propio sueldo ──
    await n.click(tarjeta('LUCIA MENDEZ RIOS') + ' [data-cambiar-sueldo]');
    await n.fill('#ps-monto', '600');
    await n.click('[data-sueldo-guardar]');
    ok(/LUCIA MENDEZ RIOS gana \$600\.00/.test(await toast(n, /LUCIA/)), 'LUCIA gana distinto a su puesto: $600');
    await n.waitForFunction(() => /\$2,749\.50/.test(document.querySelector('#pg-lista').textContent));
    ok(/6 días × \$600\.00 \(su sueldo\)/.test(await texto(n, tarjeta('LUCIA MENDEZ RIOS'))), 'su tarjeta dice «su sueldo»');

    // ── Registrar el pago de RAMIRO con su comprobante ──
    await n.click(tarjeta('RAMIRO ESTEBAN VILLARREAL DUARTE') + ' [data-registrar-pago]');
    ok(await n.inputValue('#pp-monto') === '5250.00' && await n.inputValue('#pp-fecha') === hoy, 'el formulario trae el total y la fecha de hoy');
    await n.click('form[data-form-pago] button[type=submit]');
    ok(/Adjunta el comprobante/.test(await toast(n, /comprobante/)), 'sin comprobante no se guarda');
    await n.setInputFiles('form[data-form-pago] input[name=comprobante]', { name: 'Comprobante SPEI.pdf', mimeType: 'application/pdf', buffer: PDF });
    ok(/Comprobante SPEI\.pdf/.test(await texto(n, 'form[data-form-pago] [data-archivo]')), 'dice qué archivo se adjuntó');
    await n.fill('#pp-ref', 'SPEI 777');
    await n.click('form[data-form-pago] button[type=submit]');
    ok(/Pago de \$5,250\.00 a RAMIRO/.test(await toast(n, /Pago de/)), 'el pago se guarda');
    await n.waitForSelector(tarjeta('RAMIRO ESTEBAN VILLARREAL DUARTE') + '.pagado');
    const tp = await texto(n, tarjeta('RAMIRO ESTEBAN VILLARREAL DUARTE'));
    ok(/✔ Pagado \$5,250\.00 el/.test(tp) && /Ref\. SPEI 777/.test(tp) && /NOMINA DE PRUEBA/.test(tp), 'la tarjeta: «Pagado», la referencia y quién lo registró');
    const href = await n.getAttribute(tarjeta('RAMIRO ESTEBAN VILLARREAL DUARTE') + ' a[data-comprobante]', 'href');
    ok(/Ver comprobante \(PDF\)/.test(tp) && /tipo=pago_comprobante/.test(href), '«Ver comprobante (PDF)»');
    const resp = await n.request.get(CDU + href);
    ok(resp.status() === 200 && (await resp.body()).equals(PDF), '…abre el PDF que se adjuntó');
    ok(/Pagado \(1\)/.test(await texto(n, '#p-resumen')) && /Por pagar \(1\)/.test(await texto(n, '#p-resumen')), 'arriba: pagado (1) y por pagar (1)');

    // ── Los filtros ──
    await n.click('#p-filtro button[data-f=pag]');
    ok(await n.locator('#pg-lista .pago').count() === 1 && await n.isVisible(tarjeta('RAMIRO ESTEBAN VILLARREAL DUARTE')), '«Pagados»: sólo RAMIRO');
    await n.click('#p-filtro button[data-f=pend]');
    ok(await n.locator('#pg-lista .pago').count() === 1 && await n.isVisible(tarjeta('LUCIA MENDEZ RIOS')), '«Por pagar»: sólo LUCIA');
    await n.click('#p-filtro button[data-f=""]');
    await n.fill('#p-q', 'lucia');
    ok(await n.locator('#pg-lista .pago').count() === 1, 'buscar por nombre');
    await n.fill('#p-q', '');
    await n.screenshot({ path: path.join(__dirname, 'asis_pagos.png'), fullPage: true });

    // ── Quitar el pago ──
    await n.click(tarjeta('RAMIRO ESTEBAN VILLARREAL DUARTE') + ' [data-quitar-pago]');
    ok(/Se quitó el pago de \$5,250\.00/.test(await toast(n, /Se quitó/)), 'quitar el pago (pregunta por qué)');
    await n.waitForSelector(tarjeta('RAMIRO ESTEBAN VILLARREAL DUARTE') + ' [data-registrar-pago]');
    ok(cdu("SELECT quitado_motivo FROM asis_pagos WHERE vigente IS NULL") === 'Comprobante equivocado', 'queda en el historial con el motivo');
    await n.context().close();

    // ── En un teléfono de 390 px ──
    const t = await pagina(b, CDU, NOMINA, 390);
    await abrirPagos(t, CDU);
    await t.click(tarjeta('LUCIA MENDEZ RIOS') + ' [data-registrar-pago]');
    const ancho = await t.evaluate(() => document.documentElement.scrollWidth);
    ok(ancho <= 390, 'en el teléfono nada se sale de lado (' + ancho + ' px)');
    await t.screenshot({ path: path.join(__dirname, 'asis_pagos_telefono.png'), fullPage: true });
    await t.context().close();

    // ── La vista previa (Administración, como Nómina): sólo ver ──
    const idNomina = cdu("SELECT id FROM usuarios WHERE usuario = 'nomina'");
    const v = await pagina(b, CDU, ADMIN);
    await v.goto(CDU + 'asistencia.html?como=' + idNomina);
    await v.waitForSelector('#previa:not([hidden])');
    await v.click('#pestanas button[data-v=pagos]');
    await v.click('#p-ant');
    await v.waitForSelector('#pg-lista .pago');
    ok(await v.locator('[data-registrar-pago], [data-pto-cambiar], [data-cambiar-sueldo], [data-quitar-pago]').count() === 0, 'en la vista previa se ven los pagos sin botones para cambiar nada');
    await v.context().close();

    // ── ATC: los pagos sin datos de pago ──
    await post(ATC, 'ASIS_PLANTAS', 'tok-nomina');
    const PA = (await post(ATC, 'ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'ATC III Y IV' })).id;
    const X = (await post(ATC, 'ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { nombre: 'ERNESTO FABIAN QUINTERO LUGO', puesto: 'GUARDIA', planta_id: PA })).id;
    await post(ATC, 'ASIS_MARCAR', 'tok-nomina', { marcas: [{ uid: 'pagos-pant-atc-1', colaborador_id: X, estado: 'A', fecha: dia(D0, 2), capturado: `${hoy} 08:00:00` }] });
    const a = await pagina(b, ATC, NOMINA);
    await abrirPagos(a, ATC);
    ok(/Sin datos de pago en el sistema/.test(await texto(a, tarjeta('ERNESTO FABIAN QUINTERO LUGO'))), 'ATC: la pestaña «Pagos» también, sin datos de pago');
    await a.context().close();
  } catch (e) {
    fallas++; console.log('FALLA ' + (e.stack || e));
  }
  await b.close();
  console.log(fallas ? `\n${fallas} FALLAS` : '\nTODAS LAS PRUEBAS PASARON');
  process.exit(fallas ? 1 : 0);
})();
