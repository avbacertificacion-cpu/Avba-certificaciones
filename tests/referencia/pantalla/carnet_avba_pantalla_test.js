// EL CARNET DEL PERSONAL DE AVBA para enmicar (carnet-avba.html, CARNETS_AVBA → Asistencia::carnets; cuidado 38). Pedido del usuario,
// con el PDF de los carnets de ingreso: «Este es el diseño que manejamos para los QRs. Necesito que me lo mejores para el personal de
// AVBA y que se pueda generar desde la propia plataforma». Contra las dos plantas (plantas.sh), con personas inventadas:
//  · ATC (sin QR propio): la página dice que ahí no hay carnet de AVBA; en CDU, la planta (PLANTA) no entra.
//  · El servidor: cuántos hay (cuantos), cada carnet con su QR de AVBA dibujado, nombre, puesto, sangre (de su registro aprobado), turno
//    y su foto (la de la caseta, recortada 3:4); quien no es colaborador activo con su QR va en no_son; la vista previa la arma.
//  · Colaboradores: «🪪 Imprimir carnets» y «🪪 Su carnet»; la página arma 1 hoja (frente y reverso) con la foto, los datos y el QR;
//    cada QR se lee (jsQR, el lector de respaldo de la caseta) y dice su número; cada reverso queda detrás de su frente (volteando por
//    el borde largo) con su número; con «Su turno», la etiqueta; ?ids= arma sólo ésos; un número que no es, el aviso.
//  · Impreso como PDF (la ventana de impresión de Chrome): 2 páginas carta, las letras Inter y JetBrains Mono dentro del PDF (no
//    Type 3), y en la imagen a 300 ppp de la página cada QR se lee con su número. En un teléfono de 390 px nada se sale de lado.
const { chromium } = require('playwright');
const { execSync, execFileSync } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os');
const B = 'http://localhost:8796/';
const ATC = B + 'controlaccesos/', CDU = B + 'controlaccesos-cdu/';
const JSQR = fs.readFileSync(path.join(__dirname, '../../../js/qr/jsQR.min.js'), 'utf8');
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = (base, q) => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const cdu = q => sql('ca_prueba_cdu', q);
const texto = async (p, sel) => ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const post = async (raiz, accion, tok, payload = {}, h = {}) => (await fetch(raiz + 'api/index.php', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, h), body: JSON.stringify({ action: accion, payload }) })).json();
const clabe = base17 => { const w = [3, 7, 1]; let s = 0; for (let i = 0; i < 17; i++) s += (+base17[i] * w[i % 3]) % 10; return base17 + ((10 - s % 10) % 10); };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
// Una «fotografía» inventada (una silueta), horizontal a propósito: el servidor la recorta vertical 3:4
const JPG = Buffer.from(execSync(`php -r '$i=imagecreatetruecolor(960,720); imagefill($i,0,0,imagecolorallocate($i,214,224,236)); $p=imagecolorallocate($i,60,82,110); imagefilledellipse($i,480,300,230,280,imagecolorallocate($i,226,188,158)); imagefilledellipse($i,480,760,520,420,$p); imagefilledrectangle($i,0,0,200,720,imagecolorallocate($i,200,40,40)); ob_start(); imagejpeg($i,null,88); echo base64_encode(ob_get_clean());'`).toString(), 'base64');
const NOMINA = { token: 'tok-nomina', rol: 'NOMINA', usuario: 'nomina', nombre: 'NOMINA DE PRUEBA' };
const PLANTA = { token: 'tok-planta', rol: 'PLANTA', usuario: 'planta', nombre: 'ADMINISTRADOR DE PLANTA' };

async function pagina(b, raiz, s, ancho = 1200) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: 900 }, timezoneId: 'America/Mexico_City', deviceScaleFactor: 1 });
  const clave = raiz === CDU ? 'ca_cdu_sesion' : 'ca_sesion';
  if (s) await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, [clave, s]);
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  return p;
}
// Lee cada QR de los frentes que están en la pantalla: su dibujo (el SVG) a un canvas y jsQR
async function leerQrDePantalla(p) {
  await p.addScriptTag({ content: JSQR });
  return p.evaluate(async () => {
    const r = [];
    for (const c of document.querySelectorAll('#vista .hoja[data-cara=frente] .c')) {
      const svg = c.querySelector('.qr svg'), n = +svg.getAttribute('viewBox').split(' ')[2];
      const t = 8, lado = (n + 8) * t;                         // 8 px por cuadrito y su margen blanco
      const s = new XMLSerializer().serializeToString(svg).replace('<svg ', `<svg width="${n * t}" height="${n * t}" `);
      const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s); await img.decode();
      const cv = document.createElement('canvas'); cv.width = cv.height = lado;
      const x = cv.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, lado, lado); x.drawImage(img, 4 * t, 4 * t);
      const q = jsQR(x.getImageData(0, 0, lado, lado).data, lado, lado);
      r.push({ qr: c.dataset.qr, leido: q ? q.data : null, clase: c.className });
    }
    return r;
  });
}

(async () => {
  const b = await chromium.launch();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'carnet-avba-'));
  try {
    // ── La gente (por la API): tres colaboradores de AVBA en CDU, cada uno recibe su QR de AVBA al darlo de alta ──
    await post(CDU, 'ASIS_PLANTAS', 'tok-nomina');
    const PL = (await post(CDU, 'ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'CDU' })).id;
    const alta = async (nombre, puesto) => post(CDU, 'ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { nombre, puesto, planta_id: PL });
    const r1 = await alta('RAMIRO ESTEBAN VILLARREAL DUARTE', 'Control de acceso');
    const r2 = await alta('LUCIA FERNANDA OCHOA MIRELES', 'Paramédicos');
    const r3 = await alta('MAXIMILIANO GUADALUPE DE LA FUENTE CASTAÑEDA', 'Supervisores de seguridad');
    const QR = {};
    for (const [k, r] of [['RAMIRO', r1], ['LUCIA', r2], ['MAX', r3]]) QR[k] = cdu(`SELECT clave FROM asis_credenciales WHERE colaborador_id = ${+r.id} AND vigente = 1 AND origen = 'propia'`);
    ok(QR.RAMIRO === '90001' && QR.LUCIA === '90002' && QR.MAX === '90003', 'preparado: tres colaboradores con su QR de AVBA (90001 a 90003)');
    // RAMIRO: turno de día, su registro aprobado (sangre O+) y su fotografía (la que toma la caseta)
    await post(CDU, 'ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: r1.id, nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', puesto: 'Control de acceso', planta_id: PL, turno: 'D' });
    const K = (/k=([A-Za-z0-9_-]{32})$/.exec((await post(CDU, 'REG_ENLACE_NUEVO', 'tok-nomina', { base: CDU })).url || '') || [])[1];
    const fd = new FormData();
    for (const [a, v] of Object.entries({ action: 'REG_ENVIAR', uid: 'reg-carnet-1', token: 'C'.repeat(40), nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', qr_pedido: '90001', sangre: 'O+',
      altura: '1.72', peso: '80', ident_tipo: 'PASAPORTE', ident_otra: '', clabe: clabe('01218000123456789'), titular: 'RAMIRO ESTEBAN VILLARREAL DUARTE', consentimiento: '1' })) fd.append(a, v);
    fd.append('frente', new Blob([PNG], { type: 'image/png' }), 'frente.png');
    await (await fetch(CDU + 'api/index.php', { method: 'POST', headers: { 'X-Registro': K }, body: fd })).json();
    const ap = await post(CDU, 'REG_APROBAR', 'tok-nomina', { id: +cdu("SELECT id FROM asis_registros WHERE uid = 'reg-carnet-1'"), colaborador_id: r1.id, puesto: 'CONTROL DE ACCESO', turno: 'D' });
    const ff = new FormData();
    for (const [a, v] of Object.entries({ action: 'PERSONA_FOTO', uid: 'carnet-foto-90001', codigo: '90001', capturado: new Date().toISOString().slice(0, 19).replace('T', ' ') })) ff.append(a, v);
    ff.append('foto', new Blob([JPG], { type: 'image/jpeg' }), 'foto.jpg');
    const fo = await (await fetch(CDU + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer tok-punto1' }, body: ff })).json();
    ok(ap.status === 'success' && fo.status === 'success', 'RAMIRO: su registro aprobado (sangre O+) y su fotografía de la caseta');

    // ── El servidor ──
    let r = await post(ATC, 'CARNETS_AVBA', 'tok-nomina', { cuantos: 1 });
    ok(r.status === 'error' && /ATC/.test(r.message) && /credencial del cliente/.test(r.message), 'ATC (sin QR propio): no hay carnet de AVBA — ' + r.message);
    r = await post(CDU, 'CARNETS_AVBA', 'tok-planta', { cuantos: 1 });
    ok(r.status === 'error', 'CDU: el administrador de la planta no los imprime (sólo Nómina y Administración)');
    r = await post(CDU, 'CARNETS_AVBA', 'tok-nomina', { cuantos: 1 });
    ok(r.status === 'success' && r.total === 3 && r.plantas.length === 1 && r.plantas[0].n === 3 && r.con_ficha === true && r.turnos === true && !r.carnets, 'cuantos: 3 en la planta CDU, sin armar nada');
    r = await post(CDU, 'CARNETS_AVBA', 'tok-nomina', { quien: 'todos', foto: 1 });
    const porQr = Object.fromEntries((r.carnets || []).map(c => [c.qr, c]));
    ok(r.status === 'success' && r.total === 3 && r.carnets.length === 3 && r.sin_foto === 2, 'todos: 3 carnets, 2 sin fotografía');
    ok(r.carnets.map(c => c.nombre).join('|') === 'LUCIA FERNANDA OCHOA MIRELES|MAXIMILIANO GUADALUPE DE LA FUENTE CASTAÑEDA|RAMIRO ESTEBAN VILLARREAL DUARTE', 'por planta y por nombre (así se reparten)');
    const ram = porQr['90001'] || {};
    ok(ram.sangre === 'O+' && ram.turno === 'D' && /^data:image\/jpeg;base64,/.test(ram.foto || '') && ram.n === 21 && ram.d && ram.puesto === 'CONTROL DE ACCESO', 'RAMIRO: sangre O+, turno de día, su foto y su QR dibujado (21 × 21)');
    const ijpg = Buffer.from((ram.foto || ',').split(',')[1], 'base64');
    const dim = ijpg.length > 30 ? execSync('php -r \'$d=getimagesizefromstring(base64_decode(stream_get_contents(STDIN))); echo $d[0]."x".$d[1];\'', { input: ijpg.toString('base64') }).toString() : '';
    ok(dim === '360x480', 'la foto viene recortada vertical 3:4, de 360 × 480 (la de la caseta era horizontal): ' + dim);
    ok(porQr['90002'].turno === 'N' || porQr['90002'].turno === '', 'LUCIA (paramédica): sin turno puesto todavía');
    ok(porQr['90003'].sangre === '' && porQr['90003'].foto === '' && porQr['90003'].turno === '', 'MAXIMILIANO (supervisor, un solo turno): sin sangre, sin foto y sin turno');
    r = await post(CDU, 'CARNETS_AVBA', 'tok-nomina', { quien: 'todos', foto: 0 });
    ok(r.carnets.every(c => c.foto === '') && r.sin_foto === 0, 'sin «Su fotografía» no se manda ninguna foto');
    r = await post(CDU, 'CARNETS_AVBA', 'tok-nomina', { quien: 'ids', ids: '90003, 90099 00287', foto: 0 });
    ok(r.carnets.length === 1 && r.carnets[0].qr === '90003' && r.no_son.join(',') === '90099,00287', 'unos QR: sólo los de un colaborador activo; los demás en no_son');
    r = await post(CDU, 'CARNETS_AVBA', 'tok-admin', { cuantos: 1 }, { 'X-Vista-Previa': 'rol:NOMINA' });
    ok(r.status === 'success' && r.total === 3, 'la vista previa de los perfiles (como Nómina) también los arma');

    // ── ATC y la planta en la página ──
    let p = await pagina(b, ATC, NOMINA);
    await p.goto(ATC + 'carnet-avba.html');
    await p.waitForSelector('#sin-permiso:not([hidden])');
    ok(/ATC/.test(await texto(p, '#sin-permiso-tx')) && await p.isHidden('#controles'), 'ATC: la página dice que ahí no hay carnet de AVBA');
    await p.context().close();
    p = await pagina(b, CDU, PLANTA);
    await p.goto(CDU + 'carnet-avba.html');
    await p.waitForSelector('#sin-permiso:not([hidden])');
    ok(await p.isHidden('#controles'), 'CDU: el administrador de la planta no entra');
    await p.context().close();

    // ── Nómina: Colaboradores → «🪪 Imprimir carnets» ──
    const n = await pagina(b, CDU, NOMINA);
    await n.goto(CDU + 'asistencia.html');
    await n.click('#pestanas button[data-v=colab]');
    await n.waitForSelector('#c-lista .reng');
    ok(await n.isVisible('#c-carnets') && (await n.$$('#c-lista [data-carnet]')).length === 3, 'Colaboradores: «🪪 Imprimir carnets» y «🪪 Su carnet» en cada renglón');
    ok((await n.getAttribute('#c-lista .reng:has-text("LUCIA") [data-carnet]', 'href')) === 'carnet-avba.html?ids=90002', '«Su carnet» abre el de su QR');
    await n.click('#c-carnets');
    await n.waitForSelector('#controles:not([hidden])');
    ok(/3 personas/.test(await texto(n, '#c-todos')) && await n.isHidden('#op-planta') && await n.isVisible('#op-turno'), 'la página: 3 personas (con una sola planta no pregunta cuál) y la opción del turno');
    await n.click('#b-preparar');
    await n.waitForSelector('#b-imprimir:not([hidden])');
    ok(/3 carnets listos en 1 hoja/.test(await texto(n, '#estado')), 'listo: ' + await texto(n, '#estado'));
    ok((await n.$$('#vista .hoja')).length === 2 && (await n.$$('#vista .hoja[data-cara=frente] .c')).length === 3 && (await n.$$('#vista .hoja[data-cara=reverso] .c')).length === 3, 'una hoja: el frente y el reverso con 3 carnets');
    ok(/2 personas todavía no tienen fotografía/.test(await texto(n, '#avisos')), 'el aviso: quién sale sin foto — ' + await texto(n, '#avisos'));
    const fr = sel => `#vista .hoja[data-cara=frente] .c[data-qr="${sel}"]`;
    ok(await n.$eval(fr('90001'), c => c.classList.contains('con-foto') && !!c.querySelector('.foto img[src^="data:image/jpeg"]')), 'RAMIRO: con su fotografía');
    ok(await n.$eval(fr('90003'), c => c.classList.contains('sin-foto')), 'MAXIMILIANO: sin foto (el QR más grande)');
    const tRam = await texto(n, fr('90001'));
    ok(/PERSONAL AVBA/.test(tRam) && /PLANTA CDU/.test(tRam) && /RAMIRO ESTEBAN VILLARREAL DUARTE/.test(tRam) && /CONTROL DE ACCESO/.test(tRam) && /SANGRE O\+/.test(tRam) && /AVBA\s*90001/.test(tRam), 'el frente de RAMIRO: banda «PERSONAL AVBA · PLANTA CDU», nombre, puesto, sangre y «AVBA 90001»');
    ok(!/TURNO/.test(tRam), 'el turno no sale si no se pide');
    ok(await n.evaluate(() => document.fonts.check('800 9pt "Inter Carnet"') && document.fonts.check('800 12pt "Mono Carnet"')), 'las letras del carnet (de la propia carpeta) ya cargaron');
    const leidos = await leerQrDePantalla(n);
    ok(leidos.length === 3 && leidos.every(x => x.leido === x.qr), 'cada QR del frente se lee y dice su número: ' + JSON.stringify(leidos.map(x => x.leido)));
    // Cada reverso detrás de su frente: al voltear por el borde largo, la columna se invierte (x' = ancho − x − 48)
    const pos = await n.evaluate(() => ['frente', 'reverso'].map(cara => [...document.querySelectorAll(`#vista .hoja[data-cara=${cara}] .c`)].map(c => ({ qr: c.dataset.qr, x: +c.dataset.x, y: +c.dataset.y, num: (c.querySelector('.num, .num-mini').textContent || '').replace(/\s+/g, '') }))));
    const detras = pos[0].every(f => { const r = pos[1].find(x => x.qr === f.qr); return r && Math.abs(r.x - (215.9 - f.x - 48)) < 0.01 && Math.abs(r.y - f.y) < 0.01 && r.num === 'AVBA' + f.qr; });
    ok(detras, 'cada reverso queda justo detrás de su frente (volteando por el borde largo) y dice su número');
    ok(/así se registra tu asistencia/.test(await texto(n, '#vista .hoja[data-cara=reverso] .c[data-qr="90001"]')), 'el reverso: las reglas (con la asistencia) y «Si encuentras este carnet…»');
    const ptRam = await n.$eval(fr('90001'), c => +c.dataset.nombrePt), ptMax = await n.$eval(fr('90003'), c => +c.dataset.nombrePt);
    ok(ptRam >= 7.6 && ptMax >= 6.4 && ptMax < 9.2 && await n.isHidden('#avisos div:has-text("nombre muy largo")'), `los nombres caben (RAMIRO ${ptRam} pt; el largo, ${ptMax} pt)`);
    await n.screenshot({ path: path.join(__dirname, 'carnet_avba_pantalla.png'), fullPage: false });

    // ── Impreso (la ventana de impresión de Chrome: «Guardar como PDF») ──
    await n.emulateMedia({ media: 'print' });
    const pdf = path.join(tmp, 'carnets.pdf');
    await n.pdf({ path: pdf, preferCSSPageSize: true, printBackground: true });
    await n.emulateMedia({ media: 'screen' });
    if (process.env.CARNET_PDF) fs.copyFileSync(pdf, process.env.CARNET_PDF);   // para revisarlo a mano
    const info = execFileSync('pdfinfo', [pdf]).toString();
    ok(/Pages:\s+2/.test(info) && /Page size:\s+612(\.\d+)? x 792/.test(info), 'el PDF: 2 páginas tamaño carta');
    const fuentes = execFileSync('pdffonts', [pdf]).toString();
    ok(/Inter/i.test(fuentes) && /JetBrains/i.test(fuentes) && !/Type 3/.test(fuentes), 'las letras van dentro del PDF como letra normal (Inter y JetBrains Mono, no Type 3)');
    execFileSync('pdftoppm', ['-r', '300', '-png', '-f', '1', '-l', '2', pdf, path.join(tmp, 'p')]);
    const MM = 300 / 25.4;
    const leer = async (archivo, zonas) => {
      const pg = await (await b.newContext()).newPage();
      await pg.setContent('<!doctype html><html><body></body></html>');
      await pg.addScriptTag({ content: JSQR });
      const src = 'data:image/png;base64,' + fs.readFileSync(archivo).toString('base64');
      const res = await pg.evaluate(async ([src, zonas]) => {
        const img = new Image(); img.src = src; await img.decode();
        return zonas.map(z => {
          const c = document.createElement('canvas'); c.width = Math.round(z[2]); c.height = Math.round(z[3]);
          const x = c.getContext('2d'); x.drawImage(img, z[0], z[1], z[2], z[3], 0, 0, c.width, c.height);
          const q = jsQR(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: 'dontInvert' });
          return q ? q.data : null;
        });
      }, [src, zonas]);
      await pg.context().close();
      return res;
    };
    // Como lo ve la cámara: la parte del QR a todo detalle (300 ppp) y el carnet completo con el detalle de una cámara a un
    // palmo (~110 ppp). (jsQR con el carnet completo a 300 ppp a veces toma una letra del nombre por una esquina del QR: la
    // cámara nunca lo ve así y ZXing, el lector de la caseta, busca todos los QR de la imagen.)
    const pagFrente = fs.readdirSync(tmp).filter(f => /^p-0?1\.png$/.test(f))[0];
    const enPdf = await leer(path.join(tmp, pagFrente), pos[0].map(c => [c.x * MM, (c.y + 30) * MM, 48 * MM, 49.6 * MM]));
    ok(enPdf.join(',') === pos[0].map(c => c.qr).join(','), 'en la página impresa (300 ppp) cada QR se lee con su número: ' + enPdf.join(', '));
    execFileSync('pdftoppm', ['-r', '110', '-png', '-f', '1', '-l', '1', pdf, path.join(__dirname, 'carnet_avba_hoja')]);
    const M110 = 110 / 25.4, comoCamara = await leer(path.join(__dirname, 'carnet_avba_hoja-1.png'), pos[0].map(c => [c.x * M110, c.y * M110, 48 * M110, 79.6 * M110]));
    ok(comoCamara.join(',') === pos[0].map(c => c.qr).join(','), 'y el carnet completo con el detalle de una cámara (110 ppp): ' + comoCamara.join(', '));

    // ── Con su turno; ?ids= ; un número que no es ──
    await n.check('#l-turno');
    await n.click('#b-preparar');
    await n.waitForFunction(() => /listos?/.test(document.getElementById('estado').textContent) && !document.getElementById('b-preparar').disabled);
    ok(/TURNO DE DÍA/.test(await texto(n, fr('90001'))), 'con «Su turno»: RAMIRO dice «TURNO DE DÍA»');
    await n.goto(CDU + 'carnet-avba.html?ids=90002');
    await n.waitForSelector('#b-imprimir:not([hidden])');
    ok((await n.$$('#vista .hoja[data-cara=frente] .c')).length === 1 && await n.$('#vista .c[data-qr="90002"]') && /1 carnet listo/.test(await texto(n, '#estado')), '?ids=90002: sólo el carnet de LUCIA');
    await n.click('#opciones input[value=ids]');
    await n.fill('#ids', '90003 90099');
    await n.click('#b-preparar');
    await n.waitForFunction(() => /No son el QR de AVBA/.test(document.getElementById('avisos').textContent));
    ok(/90099/.test(await texto(n, '#avisos')), 'un número que no es de un colaborador activo: el aviso');
    await n.context().close();

    // ── En un teléfono (390 px): nada se sale de lado y la hoja se ve reducida ──
    const t = await pagina(b, CDU, NOMINA, 390);
    await t.goto(CDU + 'carnet-avba.html');
    await t.waitForSelector('#controles:not([hidden])');
    await t.click('#b-preparar');
    await t.waitForSelector('#b-imprimir:not([hidden])');
    const ancho = await t.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth, document.querySelector('#vista .hoja').getBoundingClientRect().width]);
    ok(ancho[0] <= ancho[1] && ancho[2] <= ancho[1], `390 px: sin moverse de lado (${ancho[0]} ≤ ${ancho[1]}) y la hoja reducida (${Math.round(ancho[2])} px)`);
    await t.screenshot({ path: path.join(__dirname, 'carnet_avba_telefono.png'), fullPage: false });
    await t.context().close();
  } catch (e) { fallas++; console.log('FALLA ' + (e.stack || e)); }
  await b.close();
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(fallas ? `\n${fallas} falla(s)` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
