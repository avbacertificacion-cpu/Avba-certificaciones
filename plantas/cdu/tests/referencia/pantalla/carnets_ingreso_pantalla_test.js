// LOS CARNETS DE INGRESO para enmicar desde la plataforma (carnets.html, CARNETS_INGRESO → Personal::carnetsIngreso; cuidado 41).
// Pedido del usuario: «Necesito que desde la plataforma se puedan generar los carnets con el diseño que ya manejamos de manera
// individual, por rango de fechas, por empresa o todos. Esto desde el perfil de administrador o el administrador de […] plantas.
// También desde el perfil auxiliar». Contra las dos plantas (plantas.sh), con personas inventadas:
//  · El servidor: ATC no tiene carnet de ingreso; en CDU, Administración, la planta y el auxiliar (también en la vista previa), y
//    nadie más (guardia, cliente, Nómina). Todos (sin el personal de AVBA con su QR propio), por fechas (los que entraron a la base
//    esos días y quien cambió de carnet: moverDatosDeId), por empresa, unos carnets (sueltos y de corrido, con o sin «AVBA-»; los
//    que no están y los del QR propio, aparte) y por empresa en orden.
//  · La pantalla: el mosaico del menú (CDU) y «🪪 Imprimir carnets» / «🪪 Imprimir su carnet» en Personal y permisos; el diseño
//    de siempre (banda azul «CARNET DE INGRESO · PLANTA CDU», nombre, empresa, QR de 3.3 cm y el número; el reverso con sus reglas);
//    cada QR se lee con su número; cada reverso detrás de su frente; por empresa, cada empresa en hojas aparte; el PDF impreso (carta,
//    letras dentro, QR legibles a 300 ppp); el auxiliar desde su página; «Imprimir los carnets de hoy» al cargar el Excel; ATC
//    no la tiene; en un teléfono de 390 px nada se sale de lado.
const { chromium } = require('playwright');
const { execSync, execFileSync } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os');
const B = 'http://localhost:8796/';
const ATC = B + 'controlaccesos/', CDU = B + 'controlaccesos-cdu/';
const JSQR = fs.readFileSync(path.join(__dirname, '../../../js/qr/jsQR.min.js'), 'utf8');
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const cdu = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_cdu -e "${q}"`).toString().trim();
const texto = async (p, sel) => ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const post = async (raiz, accion, tok, payload = {}, h = {}) => {
  const r = await fetch(raiz + 'api/index.php', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, tok ? { Authorization: 'Bearer ' + tok } : {}, h), body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json().catch(() => ({})), { http: r.status });
};
const ADMIN = { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION DE PRUEBA' };
const PLANTA = { token: 'tok-planta', rol: 'PLANTA', usuario: 'planta', nombre: 'ADMINISTRADOR DE PLANTA' };
const masDias = (f, n) => { const d = new Date(f + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const D = fs.mkdtempSync(path.join(os.tmpdir(), 'carnets-ingreso-'));

/** Un Excel de la base de ingreso (con la inducción), guardado hoy */
function excel(ruta, filas) {
  fs.writeFileSync(path.join(D, 'filas.json'), JSON.stringify(filas));
  execSync(`python3 - "${ruta}" "${path.join(D, 'filas.json')}" <<'EOF'
import sys, json, openpyxl
ruta, filas = sys.argv[1], json.load(open(sys.argv[2]))
wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'GE Y SUS CONTRATISTAS'
ws.append(['CARNET', 'NOMBRE COMPLETO', 'EMPRESA', 'PUESTO', 'FECHA DE INDUCCION'])
for r in filas: ws.append(r)
wb.save(ruta)
EOF`);
}
async function pagina(b, raiz, s, ancho = 1200) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: 900 }, timezoneId: 'America/Mexico_City', deviceScaleFactor: 1 });
  const clave = raiz === CDU ? 'ca_cdu_sesion' : 'ca_sesion';
  if (s) await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, [clave, s]);
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => d.accept());
  return p;
}
// Lee cada QR de los frentes que están en la pantalla: su dibujo (el SVG) a un canvas y jsQR
async function leerQrDePantalla(p) {
  await p.addScriptTag({ content: JSQR });
  return p.evaluate(async () => {
    const r = [];
    for (const c of document.querySelectorAll('#vista .hoja[data-cara=frente] .c')) {
      const svg = c.querySelector('.qr svg'), n = +svg.getAttribute('viewBox').split(' ')[2];
      const t = 8, lado = (n + 8) * t;
      const s = new XMLSerializer().serializeToString(svg).replace('<svg ', `<svg width="${n * t}" height="${n * t}" `);
      const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s); await img.decode();
      const cv = document.createElement('canvas'); cv.width = cv.height = lado;
      const x = cv.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, lado, lado); x.drawImage(img, 4 * t, 4 * t);
      const q = jsQR(x.getImageData(0, 0, lado, lado).data, lado, lado);
      r.push({ carnet: c.dataset.carnet, leido: q ? q.data : null });
    }
    return r;
  });
}
const listo = p => p.waitForFunction(() => !document.getElementById('b-preparar').disabled && /listos?|Nadie|No hay/.test(document.getElementById('estado').textContent));

(async () => {
  const b = await chromium.launch();
  try {
    // ── La gente: la base de CDU con fechas de alta inventadas (hoy, ayer y hace 10 días) ──
    let r = await post(CDU, 'CARNETS_INGRESO', 'tok-admin', { cuantos: 1 });
    const HOY = r.hoy, AYER = masDias(HOY, -1), ANTES = masDias(HOY, -10);
    ok(r.status === 'success' && /^\d{4}-\d{2}-\d{2}$/.test(HOY) && r.total === 0, 'CDU, base vacía: 0 personas y el día del servidor (' + HOY + ')');
    const gente = [
      ['1', '00001', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'GE VERNOVA', HOY],
      ['2', '00002', 'LUCIA FERNANDA OCHOA MIRELES', 'GE VERNOVA', AYER],
      ['1001', '01001', 'NORMA ISELA TREVIÑO GARZA', 'EMERSON VALVULAS', ANTES],
      ['1002', '01002', 'MAXIMILIANO GUADALUPE DE LA FUENTE CASTAÑEDA', 'INGENIERIA Y MONTAJES INDUSTRIALES DEL NORESTE S.A. DE C.V.', ANTES],
      ['10001', '10001', 'JOEL ARMANDO CASTRO PEÑA', 'BISSA', HOY],
      ['10002', '10002', 'OSCAR ULISES MENDOZA RIVAS', 'BISSA', ANTES],
      ['90001', '90001', 'TEODORO ISAIAS VALDEZ ROJAS', 'AVBA INSPECTIONS', HOY],      // personal de AVBA con su QR propio: no va
    ];
    cdu('INSERT INTO personal (clave, codigo, nombre, empresa, cargo, creado, actualizado, actualizado_por) VALUES ' +
        gente.map(g => `('${g[0]}', '${g[1]}', '${g[2]}', '${g[3]}', 'AYUDANTE', '${g[4]} 09:00:00', NOW(), 'PRUEBA')`).join(', '));

    // ── El servidor: quién ──
    r = await post(ATC, 'CARNETS_INGRESO', 'tok-admin', { cuantos: 1 });
    ok(r.status === 'error' && /ATC/.test(r.message) && /credencial de acceso del cliente/.test(r.message), 'ATC: no hay carnet de ingreso — ' + r.message);
    for (const [tok, quien] of [['tok-punto1', 'el guardia'], ['tok-cliente', 'el cliente'], ['tok-nomina', 'Nómina']]) {
      r = await post(CDU, 'CARNETS_INGRESO', tok, { cuantos: 1 });
      ok(r.status === 'error' && !r.carnets, `CDU: ${quien} no los imprime (${r.http})`);
    }
    r = await post(CDU, 'CUENTA_CREAR', 'tok-admin', { usuario: 'aux.carnets', nombre: 'MARIELA AUXILIAR DE PRUEBA', rol: 'AUXILIAR', password: 'clave-auxiliar-1' });
    const AUX = (await post(CDU, 'LOGIN', '', { usuario: 'aux.carnets', password: 'clave-auxiliar-1' })).token;
    for (const [tok, quien] of [['tok-admin', 'Administración'], ['tok-planta', 'la planta'], [AUX, 'el auxiliar']]) {
      r = await post(CDU, 'CARNETS_INGRESO', tok, { cuantos: 1 });
      ok(r.status === 'success' && r.total === 6 && r.propios === 1 && r.hoy_n === 2 && r.prefijo === 'AVBA', `CDU: ${quien} sí (6 personas, sin la del QR propio; 2 entraron hoy)`);
    }
    r = await post(CDU, 'PADRON_LISTAR', AUX);
    ok(r.http === 403, 'el auxiliar sigue sin ver la lista del personal');
    r = await post(CDU, 'CARNETS_INGRESO', 'tok-admin', { quien: 'todos' }, { 'X-Vista-Previa': 'rol:AUXILIAR' });
    ok(r.status === 'success' && r.total === 6, 'la vista previa (como el auxiliar) también los arma');

    // ── El servidor: de quién ──
    r = await post(CDU, 'CARNETS_INGRESO', 'tok-planta', { quien: 'todos' });
    ok(r.carnets.map(c => c.texto).join(',') === 'AVBA-0001,AVBA-0002,AVBA-1001,AVBA-1002,10001,10002' && r.propios === 1,
       'todos, por número: «AVBA-0001»…, los IDs del sistema tal cual y sin el QR propio: ' + r.carnets.map(c => c.texto).join(','));
    const ram = r.carnets[0];
    ok(ram.n === 21 && ram.d && ram.nombre === 'RAMIRO ESTEBAN VILLARREAL DUARTE' && ram.empresa === 'GE VERNOVA' && ram.alta === HOY, 'cada uno con su QR dibujado (21 × 21), nombre, empresa y su alta');
    r = await post(CDU, 'CARNETS_INGRESO', 'tok-planta', { quien: 'fechas', desde: HOY, hasta: HOY });
    ok(r.carnets.map(c => c.texto).join(',') === 'AVBA-0001,10001' && r.propios === 1, 'por fechas (hoy): los 2 que entraron hoy (el del QR propio, aparte)');
    r = await post(CDU, 'CARNETS_INGRESO', 'tok-planta', { quien: 'fechas', desde: HOY, hasta: AYER });
    ok(r.carnets.map(c => c.texto).join(',') === 'AVBA-0001,AVBA-0002,10001' && r.desde === AYER, 'de ayer a hoy (las fechas al revés se acomodan)');
    r = await post(CDU, 'CARNETS_INGRESO', 'tok-planta', { quien: 'fechas', desde: '2026-02-31' });
    ok(r.status === 'error', 'una fecha que no existe: error');
    const emp = (await post(CDU, 'CARNETS_INGRESO', 'tok-planta', { cuantos: 1 })).empresas.find(e => e.nombre === 'GE VERNOVA');
    r = await post(CDU, 'CARNETS_INGRESO', 'tok-planta', { quien: 'empresa', empresa: emp.clave });
    ok(r.carnets.map(c => c.texto).join(',') === 'AVBA-0001,AVBA-0002', 'por empresa (GE VERNOVA): los 2');
    r = await post(CDU, 'CARNETS_INGRESO', 'tok-planta', { quien: 'ids', ids: 'AVBA-0002, 1001 avba-1002 0005; 90001' });
    ok(r.carnets.map(c => c.texto).join(',') === 'AVBA-0002,AVBA-1001,AVBA-1002' && r.no_estan.join() === 'AVBA-0005' && r.no_son.join() === '90001',
       'unos carnets (con o sin «AVBA-»): 3; el que no está y el del QR propio, aparte');
    r = await post(CDU, 'CARNETS_INGRESO', 'tok-planta', { quien: 'ids', ids: '0001-0002, AVBA-1001 a AVBA-1002' });
    ok(r.carnets.map(c => c.texto).join(',') === 'AVBA-0001,AVBA-0002,AVBA-1001,AVBA-1002' && r.no_estan_total === 0, 'de corrido: «0001-0002» y «AVBA-1001 a AVBA-1002»');
    r = await post(CDU, 'CARNETS_INGRESO', 'tok-planta', { quien: 'todos', orden: 'empresa' });
    ok(r.carnets.map(c => c.texto).join(',') === '10001,10002,AVBA-1001,AVBA-0001,AVBA-0002,AVBA-1002', 'por empresa: BISSA, EMERSON, GE VERNOVA, INGENIERÍA… y, dentro, por número');
    // Quien cambia de carnet cuenta como nuevo ese día (moverDatosDeId): OSCAR, del 10002 del sistema a su carnet AVBA-4001
    const idOscar = cdu("SELECT id FROM personal WHERE clave = '10002'");
    r = await post(CDU, 'PADRON_GUARDAR', 'tok-admin', { id: +idOscar, codigo: 'AVBA-4001', nombre: 'OSCAR ULISES MENDOZA RIVAS', empresa: 'BISSA', cargo: 'AYUDANTE' });
    ok(r.status === 'success', 'OSCAR pasa del ID del sistema (10002) a su carnet AVBA-4001: ' + r.message);
    r = await post(CDU, 'CARNETS_INGRESO', 'tok-planta', { quien: 'fechas', desde: HOY, hasta: HOY });
    ok(r.carnets.map(c => c.texto).join(',') === 'AVBA-0001,AVBA-4001,10001', 'y hoy ya sale con los que entraron hoy (cambió de carnet)');

    // ── La pantalla: el menú y Personal y permisos ──
    let p = await pagina(b, CDU, ADMIN);
    await p.goto(CDU + 'index.html');
    await p.waitForSelector('#dentro:not([hidden])');
    ok(await p.isVisible('#m-carnets'), 'CDU: el menú de Administración trae «Carnets de ingreso»');
    await p.goto(CDU + 'personal.html');
    await p.waitForSelector('#b-carnets:not([hidden])');
    ok(await p.getAttribute('#b-carnets', 'href') === 'carnets.html', 'Personal y permisos: «🪪 Imprimir carnets»');
    await p.fill('#q', 'NORMA');
    await p.waitForFunction(() => [...document.querySelectorAll('.per')].some(x => x.textContent.includes('NORMA')), null, { timeout: 8000 });
    await p.locator('.per', { hasText: 'NORMA' }).first().click();
    await p.waitForSelector('#p-carnet-fila:not([hidden])');
    ok(await p.getAttribute('#p-carnet', 'href') === 'carnets.html?ids=01001', 'su ventana: «🪪 Imprimir su carnet» (carnets.html?ids=01001)');
    await p.context().close();
    p = await pagina(b, ATC, ADMIN);
    await p.goto(ATC + 'index.html');
    await p.waitForSelector('#dentro:not([hidden])');
    ok(await p.isHidden('#m-carnets'), 'ATC: el menú no la trae');
    await p.goto(ATC + 'carnets.html');
    await p.waitForSelector('#sin-permiso:not([hidden])');
    ok(/ATC/.test(await texto(p, '#sin-permiso-tx')) && await p.isHidden('#controles'), 'ATC: la página dice que ahí no hay carnet de ingreso');
    await p.context().close();

    // ── La planta: los de hoy (la opción con la que abre) ──
    const n = await pagina(b, CDU, PLANTA);
    await n.goto(CDU + 'carnets.html');
    await n.waitForSelector('#controles:not([hidden])');
    ok(await n.inputValue('#f-desde') === HOY && await n.inputValue('#f-hasta') === HOY && /Hoy \(3\)/.test(await texto(n, '#at-hoy')) && /6 personas/.test(await texto(n, '#c-todos')),
       'abre en «Los que entraron a la base» de hoy (3) y «Todos: 6 personas»');
    await n.click('#b-preparar');
    await listo(n);
    ok(/3 carnets listos en 1 hoja/.test(await texto(n, '#estado')), 'listo: ' + await texto(n, '#estado'));
    ok(/personal de AVBA con su QR propio/.test(await texto(n, '#avisos')), 'aviso: el del QR propio no va (su carnet es el verde)');
    const fr = t => `#vista .hoja[data-cara=frente] .c[data-carnet="${t}"]`;
    const tRam = await texto(n, fr('AVBA-0001'));
    ok(/CARNET DE INGRESO/.test(tRam) && /PLANTA CDU/.test(tRam) && /RAMIRO ESTEBAN VILLARREAL DUARTE/.test(tRam) && /GE VERNOVA/.test(tRam) && /AVBA-0001/.test(tRam),
       'el frente: «CARNET DE INGRESO · PLANTA CDU», nombre, empresa y «AVBA-0001»');
    ok(await n.$$eval('#vista .hoja[data-cara=frente] .c', l => l.every(c => [...c.querySelectorAll('img')].map(i => i.getAttribute('src')).join() === 'assets/logos/avba.png,assets/logos/quantum.svg')),
       'los logos de AVBA y Quantum, de la propia carpeta');
    ok(await n.$eval('#vista .bd', e => getComputedStyle(e).backgroundColor) === 'rgb(6, 64, 124)', 'la banda azul de siempre (#06407C)');
    const dim = await n.$eval(fr('AVBA-0001') + ' .qr', e => { const r = e.getBoundingClientRect(), mm = 96 / 25.4; return [r.width / mm, r.height / mm]; });
    ok(Math.abs(dim[0] - 33) < 0.2 && Math.abs(dim[1] - 33) < 0.2, `el QR mide 3.3 cm (${dim.map(x => x.toFixed(1)).join(' × ')} mm)`);
    const rev = await texto(n, '#vista .hoja[data-cara=reverso] .c[data-carnet="AVBA-0001"]');
    ok(/personal e intransferible/.test(rev) && /entrar y al salir/.test(rev) && !/asistencia/.test(rev) && /Si encuentras este carnet/.test(rev) && /AVBA-0001/.test(rev), 'el reverso: sus reglas, «Si encuentras este carnet…» y su número');
    const leidos = await leerQrDePantalla(n);
    ok(leidos.length === 3 && leidos.every(x => x.leido === x.carnet), 'cada QR se lee y dice su número: ' + leidos.map(x => x.leido).join(', '));
    const pos = await n.evaluate(() => ['frente', 'reverso'].map(cara => [...document.querySelectorAll(`#vista .hoja[data-cara=${cara}] .c`)].map(c => ({ t: c.dataset.carnet, x: +c.dataset.x, y: +c.dataset.y }))));
    ok(pos[0].every(f => { const r = pos[1].find(x => x.t === f.t); return r && Math.abs(r.x - (215.9 - f.x - 48)) < 0.01 && Math.abs(r.y - f.y) < 0.01; }), 'cada reverso queda justo detrás de su frente (volteando por el borde largo)');
    await n.screenshot({ path: path.join(__dirname, 'carnets_ingreso_pantalla.png'), fullPage: false });

    // Impreso: carta, las letras dentro y cada QR legible a 300 ppp
    await n.emulateMedia({ media: 'print' });
    const pdf = path.join(D, 'carnets.pdf');
    await n.pdf({ path: pdf, preferCSSPageSize: true, printBackground: true });
    await n.emulateMedia({ media: 'screen' });
    if (process.env.CARNET_PDF) fs.copyFileSync(pdf, process.env.CARNET_PDF);
    const info = execFileSync('pdfinfo', [pdf]).toString(), fuentes = execFileSync('pdffonts', [pdf]).toString();
    ok(/Pages:\s+2/.test(info) && /Page size:\s+612(\.\d+)? x 792/.test(info), 'el PDF: 2 páginas tamaño carta');
    ok(/Inter/i.test(fuentes) && /JetBrains/i.test(fuentes) && !/Type 3/.test(fuentes), 'las letras van dentro del PDF (Inter y JetBrains Mono, no Type 3)');
    execFileSync('pdftoppm', ['-r', '300', '-png', '-f', '1', '-l', '1', pdf, path.join(D, 'p')]);
    const MM = 300 / 25.4, png = path.join(D, fs.readdirSync(D).find(f => /^p-0?1\.png$/.test(f)));
    const pg = await (await b.newContext()).newPage();
    await pg.setContent('<!doctype html><html><body></body></html>');
    await pg.addScriptTag({ content: JSQR });
    const enPdf = await pg.evaluate(async ([src, zonas]) => {
      const img = new Image(); img.src = src; await img.decode();
      return zonas.map(z => {
        const c = document.createElement('canvas'); c.width = Math.round(z[2]); c.height = Math.round(z[3]);
        const x = c.getContext('2d'); x.drawImage(img, z[0], z[1], z[2], z[3], 0, 0, c.width, c.height);
        const q = jsQR(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: 'dontInvert' });
        return q ? q.data : null;
      });
    }, ['data:image/png;base64,' + fs.readFileSync(png).toString('base64'), pos[0].map(c => [c.x * MM, (c.y + 30) * MM, 48 * MM, 40 * MM])]);
    await pg.context().close();
    ok(enPdf.join(',') === pos[0].map(c => c.t).join(','), 'en la página impresa (300 ppp) cada QR se lee con su número: ' + enPdf.join(', '));

    // Todos por empresa: cada empresa en sus propias hojas (4 empresas → 4 hojas), con la empresa en el pie de la hoja
    await n.click('#opciones input[value=todos]');
    await n.check('input[name=orden][value=empresa]');
    await n.click('#b-preparar');
    await listo(n);
    const hojas = await n.$$eval('#vista .hoja[data-cara=frente]', l => l.map(h => [...h.querySelectorAll('.c')].map(c => c.dataset.carnet).join(',') + ' | ' + h.querySelector('.txt.centro').textContent));
    ok(hojas.length === 4 && /^AVBA-4001,10001 \| FRENTE · BISSA · Hoja 1 de 4/.test(hojas[0]) && /^AVBA-1001 \| .*EMERSON VALVULAS · Hoja 2 de 4/.test(hojas[1]) && /^AVBA-0001,AVBA-0002 \| .*GE VERNOVA/.test(hojas[2]),
       'por empresa: cada empresa empieza en una hoja nueva y su pie lo dice: ' + hojas.map(h => h.split(' | ')[0]).join(' / '));
    const largo = await n.$eval(fr('AVBA-1002'), c => { const e = c.querySelector('.empresa'), q = c.querySelector('.qr'); return [+c.dataset.nombrePt, parseFloat(e.style.fontSize || '6'), e.dataset.renglones || '1', e.getBoundingClientRect().bottom <= q.getBoundingClientRect().top]; });
    ok(largo[0] < 9.2 && largo[1] < 6 && largo[2] === '2' && largo[3] && await n.isHidden('#avisos div:has-text("muy largos")'),
       `el nombre largo se achica (${largo[0]} pt) y la empresa muy larga pasa a 2 renglones (${largo[1]} pt) sin tocar el QR`);
    const corta = await n.$eval(fr('AVBA-1001'), c => [parseFloat(c.querySelector('.empresa').style.fontSize || '6'), c.querySelector('.empresa').dataset.renglones || '1']);
    ok(corta[0] === 6 && corta[1] === '1', 'una empresa normal se queda como siempre (6 pt, un renglón)');
    // Una empresa; unos carnets con uno que no está
    await n.click('#opciones input[value=empresa]');
    ok(await n.isHidden('#caja-orden'), 'con una sola empresa no pregunta el orden');
    await n.selectOption('#empresa', emp.clave);
    await n.click('#b-preparar');
    await listo(n);
    ok((await n.$$('#vista .hoja[data-cara=frente] .c')).length === 2 && /2 carnets listos/.test(await texto(n, '#estado')), 'una empresa (GE VERNOVA): 2 carnets');
    await n.click('#opciones input[value=ids]');
    await n.fill('#ids', 'AVBA-1001, 0099');
    await n.click('#b-preparar');
    await listo(n);
    ok((await n.$$('#vista .hoja[data-cara=frente] .c')).length === 1 && /No están en la base.*AVBA-0099/.test(await texto(n, '#avisos')), 'unos carnets: 1 y el aviso del que no está');
    // Unos días sin nadie
    await n.click('#opciones input[value=fechas]');
    await n.fill('#f-desde', masDias(HOY, -3)); await n.fill('#f-hasta', masDias(HOY, -2));
    await n.click('#b-preparar');
    await listo(n);
    ok(/Nadie entró a la base esos días/.test(await texto(n, '#estado')) && await n.isHidden('#b-imprimir'), 'unos días sin nadie: lo dice y no hay nada que imprimir');
    await n.goto(CDU + 'carnets.html?ids=01001');
    await listo(n);
    ok((await n.$$('#vista .hoja[data-cara=frente] .c')).length === 1 && await n.$(fr('AVBA-1001')), '?ids=01001 (desde su ventana en Personal y permisos): sólo su carnet');
    await n.context().close();

    // ── El auxiliar: desde su página; al cargar el Excel, «Imprimir los carnets de hoy» ──
    const a = await pagina(b, CDU, { token: AUX, rol: 'AUXILIAR', usuario: 'aux.carnets', nombre: 'MARIELA AUXILIAR DE PRUEBA' }, 390);
    await a.goto(CDU + 'cargar-base.html');
    await a.waitForSelector('#c-carnets:not([hidden])');
    await a.click('#b-carnets');
    await a.waitForSelector('#controles:not([hidden])');
    ok(await a.getAttribute('#atras', 'href') === 'cargar-base.html', 'el auxiliar: «Imprimir carnets» desde su página y la flecha lo regresa a ella');
    await a.click('#b-preparar');
    await listo(a);
    const ancho = await a.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth, document.querySelector('#vista .hoja').getBoundingClientRect().width]);
    ok(/3 carnets listos/.test(await texto(a, '#estado')) && ancho[0] <= ancho[1] && ancho[2] <= ancho[1], `390 px: los de hoy, sin moverse de lado (${ancho[0]} ≤ ${ancho[1]}) y la hoja reducida`);
    await a.screenshot({ path: path.join(__dirname, 'carnets_ingreso_telefono.png'), fullPage: false });
    const xl = path.join(D, 'base.xlsx');
    excel(xl, [['AVBA-0001', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'GE VERNOVA', 'AYUDANTE', '15/11/2026'], ['AVBA-0002', 'LUCIA FERNANDA OCHOA MIRELES', 'GE VERNOVA', 'AYUDANTE', '15/11/2026'],
               ['AVBA-0003', 'ELENA PATRICIA SALAZAR MORA', 'GE VERNOVA', 'AYUDANTE', '15/11/2026']]);
    await a.goto(CDU + 'cargar-base.html');
    await a.click('#b-importar');
    await a.setInputFiles('#imp-archivo', xl);
    await a.waitForSelector('#imp-aplicar:not([hidden])', { timeout: 15000 });
    await a.click('#imp-aplicar');
    await a.waitForSelector('#imp-carnets', { timeout: 15000 });
    ok(await a.getAttribute('#imp-carnets', 'href') === 'carnets.html?fecha=hoy', 'al cargar con una persona nueva: «🪪 Imprimir los carnets de hoy»');
    await a.click('#imp-carnets');
    await listo(a);
    ok(await a.$(fr('AVBA-0003')) && (await a.$$('#vista .hoja[data-cara=frente] .c')).length === 4, '…y abre los de hoy, con la persona nueva (AVBA-0003)');
    await a.context().close();
  } catch (e) { fallas++; console.log('FALLA ' + (e.stack || e)); }
  await b.close();
  fs.rmSync(D, { recursive: true, force: true });
  console.log(fallas ? `\n${fallas} falla(s)` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
