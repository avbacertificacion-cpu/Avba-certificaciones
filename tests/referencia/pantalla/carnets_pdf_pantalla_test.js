// LOS CARNETS DE INGRESO EN PDF, ARMADOS POR EL SERVIDOR (CARNETS_PDF → api/CarnetsPdf.php; cuidado 43). Pedido del usuario:
// «Vamos a implementar el envío de carnets por correo electrónico. Que el cliente nos proporcione un correo y nosotros enviemos lo
// que se generó»: el correo lleva el PDF que arma el servidor, y tiene que ser EL MISMO carnet de carnets.html (el diseño de
// siempre, cuidado 41). Contra las dos plantas (plantas.sh), con personas inventadas —también un nombre y una empresa muy largos y
// letras anchas que no caben—:
//  · carnets.html impresa por Chromium y el PDF del servidor, por número y por empresa: las mismas hojas, tamaño carta, las letras
//    dentro (Inter y JetBrains Mono, sin Type 3) y, a 100 ppp sin suavizado, toda la tinta de cada uno a lo más a 2 px (0.5 mm) de
//    la del otro, en el frente y en el reverso;
//  · cada QR del PDF del servidor se lee a 300 ppp con su número, cada número queda donde lo pone la página y cada reverso trae su
//    número detrás de su frente (volteando por el borde largo).
const { chromium } = require('playwright');
const { execSync, execFileSync } = require('child_process');
const fs = require('fs'), path = require('path'), os = require('os');
const CDU = 'http://localhost:8796/controlaccesos-cdu/';
const JSQR = fs.readFileSync(path.join(__dirname, '../../../js/qr/jsQR.min.js'), 'utf8');
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const cdu = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_cdu -e "${q}"`).toString().trim();
const post = async (accion, tok, payload = {}) => {
  const r = await fetch(CDU + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json().catch(() => ({})), { http: r.status });
};
const PLANTA = { token: 'tok-planta', rol: 'PLANTA', usuario: 'planta', nombre: 'ADMINISTRADOR DE PLANTA' };
const D = fs.mkdtempSync(path.join(os.tmpdir(), 'carnets-pdf-'));

// Personas inventadas: los nombres y empresas de siempre, uno de una sola palabra, los muy largos (se achican o pasan a 2 renglones)
// y uno con letras anchas que ni así caben (se recortan en su carnet, como overflow:hidden)
const GENTE = [
  ['1', '00001', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'GE VERNOVA'],
  ['2', '00002', 'LUCIA FERNANDA OCHOA MIRELES', 'GE VERNOVA'],
  ['3', '00003', 'ANA', 'GE VERNOVA'],
  ['1001', '01001', 'NORMA ISELA TREVIÑO GARZA', 'EMERSON VALVULAS'],
  ['1002', '01002', 'MAXIMILIANO GUADALUPE DE LA FUENTE CASTAÑEDA', 'INGENIERIA Y MONTAJES INDUSTRIALES DEL NORESTE S.A. DE C.V.'],
  ['1003', '01003', 'JOSÉ MARÍA DE LOS ÁNGELES HERNÁNDEZ VILLASEÑOR DEL CASTILLO', 'SERVICIOS INTEGRALES DE MANTENIMIENTO, LIMPIEZA Y JARDINERÍA DEL BAJÍO'],
  ['10001', '10001', 'JOEL ARMANDO CASTRO PEÑA', 'BISSA'],
  ['10002', '10002', 'OSCAR ULISES MENDOZA RIVAS', 'BISSA'],
  ['4001', '04001', 'WWWWWWWWWWWWWWWWWWWWWWWWWWWWWW', 'MMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMM'],
];
const NUMEROS = ['AVBA-0001', 'AVBA-0002', 'AVBA-0003', 'AVBA-1001', 'AVBA-1002', 'AVBA-1003', 'AVBA-4001', '10001', '10002'];

/** Las páginas del PDF a 100 ppp, en gris y SIN suavizado (así una raya delgada se dibuja igual en los dos) */
function paginas(pdf, pref) {
  execFileSync('pdftoppm', ['-r', '100', '-aa', 'no', '-aaVector', 'no', '-gray', pdf, path.join(D, pref)]);
  return fs.readdirSync(D).filter(f => f.startsWith(pref + '-') && f.endsWith('.pgm')).sort().map(f => pgm(path.join(D, f)));
}
/** Un .pgm (P5) → {w, h, tinta: Uint8Array con 1 donde es más oscuro que 160} */
function pgm(ruta) {
  const b = fs.readFileSync(ruta);
  let i = 0; const campos = [];
  while (campos.length < 4) {
    while (/\s/.test(String.fromCharCode(b[i]))) i++;
    if (b[i] === 0x23) { while (b[i] !== 0x0a) i++; continue; }
    let s = ''; while (!/\s/.test(String.fromCharCode(b[i]))) s += String.fromCharCode(b[i++]);
    campos.push(s);
  }
  i++;
  const w = +campos[1], h = +campos[2], t = new Uint8Array(w * h);
  for (let k = 0; k < w * h; k++) t[k] = b[i + k] < 160 ? 1 : 0;
  return { w, h, tinta: t };
}
/** La tinta engordada r pixeles para cada lado (un cuadro de 2r+1): primero por renglón y luego por columna */
function engordar(p, r) {
  const { w, h } = p, a = new Uint8Array(w * h), o = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!p.tinta[y * w + x]) continue;
    for (let d = Math.max(0, x - r); d <= Math.min(w - 1, x + r); d++) a[y * w + d] = 1;
  }
  for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) {
    if (!a[y * w + x]) continue;
    for (let d = Math.max(0, y - r); d <= Math.min(h - 1, y + r); d++) o[d * w + x] = 1;
  }
  return o;
}
/** Qué parte de la tinta de «a» cae dentro de la tinta de «b» engordada r pixeles */
function cubierta(a, b, r) {
  const e = engordar(b, r);
  let n = 0, c = 0;
  for (let k = 0; k < a.tinta.length; k++) if (a.tinta[k]) { n++; if (e[k]) c++; }
  return n ? c / n : 1;
}
/** Las palabras del PDF con su caja (pdftotext -bbox), por página */
function palabras(pdf) {
  const html = execFileSync('pdftotext', ['-bbox', pdf, '-']).toString();
  return html.split(/<page /).slice(1).map(pg => [...pg.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)]
    .map(m => ({ x0: +m[1], y0: +m[2], x1: +m[3], y1: +m[4], t: m[5] })));
}

/** carnets.html impresa por Chromium (como «🖨 Imprimir») y el mismo pedido al servidor (CARNETS_PDF) */
async function losDos(b, orden, nombre) {
  const ctx = await b.newContext({ viewport: { width: 1200, height: 900 }, timezoneId: 'America/Mexico_City', deviceScaleFactor: 1 });
  await ctx.addInitScript(s => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_cdu_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, PLANTA);
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  await p.goto(CDU + 'carnets.html');
  await p.waitForSelector('#controles:not([hidden])');
  await p.click('#opciones input[value=todos]');
  await p.click(`input[name=orden][value=${orden}]`);
  await p.click('#b-preparar');
  await p.waitForFunction(() => !document.getElementById('b-preparar').disabled && /listos?/.test(document.getElementById('estado').textContent));
  const pos = await p.evaluate(() => ['frente', 'reverso'].map(cara => [...document.querySelectorAll(`#vista .hoja[data-cara=${cara}]`)].map(h =>
    [...h.querySelectorAll('.c')].map(c => ({ t: c.dataset.carnet, x: +c.dataset.x, y: +c.dataset.y })))));
  await p.emulateMedia({ media: 'print' });
  const pagina = path.join(D, nombre + '_pagina.pdf');
  await p.pdf({ path: pagina, preferCSSPageSize: true, printBackground: true });
  await ctx.close();
  const r = await post('CARNETS_PDF', 'tok-planta', { quien: 'todos', orden });
  ok(r.status === 'success' && /^descargar\.php\?tipo=carnets&f=CARNETS_\d{4}-\d{2}-\d{2}_[0-9a-f]{12}\.pdf$/.test(r.url || ''), `${nombre}: el servidor arma el PDF (${r.message || r.url})`);
  const d = await fetch(CDU + r.url, { headers: { Authorization: 'Bearer tok-planta' } });
  const servidor = path.join(D, nombre + '_servidor.pdf');
  fs.writeFileSync(servidor, Buffer.from(await d.arrayBuffer()));
  ok(d.status === 200 && /application\/pdf/.test(d.headers.get('content-type') || ''), `${nombre}: se descarga (${d.status})`);
  return { pagina, servidor, pos };
}

(async () => {
  const b = await chromium.launch();
  try {
    cdu('INSERT INTO personal (clave, codigo, nombre, empresa, cargo, creado, actualizado, actualizado_por) VALUES ' +
        GENTE.map(x => `('${x[0]}', '${x[1]}', '${x[2]}', '${x[3]}', 'AYUDANTE', NOW(), NOW(), 'PRUEBA')`).join(', '));

    for (const [orden, nombre] of [['numero', 'por número'], ['empresa', 'por empresa']]) {
      const { pagina, servidor, pos } = await losDos(b, orden, nombre);
      // La hoja: carta, las mismas páginas que la página y las letras dentro
      const iP = execFileSync('pdfinfo', [pagina]).toString(), iS = execFileSync('pdfinfo', [servidor]).toString();
      const nP = +(/Pages:\s+(\d+)/.exec(iP) || [])[1], nS = +(/Pages:\s+(\d+)/.exec(iS) || [])[1];
      ok(nS === nP && nS === pos[0].length * 2 && /Page size:\s+612(\.\d+)? x 792/.test(iS),
         `${nombre}: el PDF del servidor, tamaño carta y las mismas hojas que la página (${nS} páginas: ${pos[0].length} frentes y sus reversos)`);
      const fuentes = execFileSync('pdffonts', [servidor]).toString();
      ok(/Inter/.test(fuentes) && /JetBrainsMono/.test(fuentes) && !/Type 3/.test(fuentes) && !/\bno\s+no\s+no\b/.test(fuentes),
         `${nombre}: las letras van dentro (Inter y JetBrains Mono, sin Type 3)`);
      // La tinta: cada página del servidor contra la de la página, a 100 ppp sin suavizado
      const pp = paginas(pagina, nombre.replace(/\W/g, '') + 'P'), ps = paginas(servidor, nombre.replace(/\W/g, '') + 'S');
      for (let k = 0; k < Math.min(pp.length, ps.length); k++) {
        const cara = k % 2 ? 'reverso' : 'frente', hoja = Math.floor(k / 2) + 1;
        const c = [cubierta(pp[k], ps[k], 2), cubierta(ps[k], pp[k], 2), cubierta(pp[k], ps[k], 1), cubierta(ps[k], pp[k], 1)];
        ok(c[0] >= 0.998 && c[1] >= 0.998 && c[2] >= 0.99 && c[3] >= 0.99,
           `${nombre}, hoja ${hoja}, ${cara}: la misma tinta (a 0.5 mm: ${(c[0] * 100).toFixed(2)} % de la página en el servidor y ${(c[1] * 100).toFixed(2)} % al revés; a 0.25 mm: ${(c[2] * 100).toFixed(2)} y ${(c[3] * 100).toFixed(2)} %)`);
      }
      // Cada número donde lo pone la página (en el carnet, a 0.1 mm; en el renglón de arriba o de abajo de la hoja —«Hoja 1 de 1 ·
      // AVBA-0001 a …»—, a 0.5 mm: en una frase larga se nota que el PDF no ajusta el espacio entre letras como el navegador)
      const wP = palabras(pagina), wS = palabras(servidor), esNum = w => /^(AVBA-\d{4}|\d{5})$/.test(w.t);
      const enCarnet = w => w.y0 > 40 && w.y0 < 760;
      let lejos = 0, cuantos = 0, enCarnets = 0, detras = 0;
      wS.forEach((pg, k) => pg.filter(esNum).forEach(w => {
        const g = (wP[k] || []).filter(esNum).filter(o => o.t === w.t).sort((a, z) => Math.hypot(a.x0 - w.x0, a.y0 - w.y0) - Math.hypot(z.x0 - w.x0, z.y0 - w.y0))[0];
        const tol = enCarnet(w) ? 0.3 : 1.45;
        cuantos++; if (enCarnet(w)) enCarnets++;
        if (!g || Math.abs(g.x0 - w.x0) > tol || Math.abs(g.y0 - w.y0) > tol) { lejos++; console.log('  ' + w.t + ' (pág. ' + (k + 1) + '): servidor ' + w.x0 + ',' + w.y0 + ' página ' + (g ? g.x0 + ',' + g.y0 : '—')); }
      }));
      pos[0].forEach((hoja, h) => hoja.forEach(f => {
        const fr = wS[h * 2].filter(esNum).find(w => w.t === f.t && enCarnet(w)), rv = (wS[h * 2 + 1] || []).filter(esNum).find(w => w.t === f.t && enCarnet(w));
        const pt = mm => mm * 72 / 25.4, cx = w => (w.x0 + w.x1) / 2;
        if (fr && rv && Math.abs(cx(fr) - pt(f.x + 24)) < pt(20) && Math.abs(cx(rv) - (612 - pt(f.x + 24))) < pt(20) && rv.y0 > pt(f.y) && rv.y0 < pt(f.y + 79.6)) detras++;
        else console.log('  ' + f.t + ': frente ' + JSON.stringify(fr) + ' reverso ' + JSON.stringify(rv));
      }));
      const total = pos[0].reduce((s, h) => s + h.length, 0);
      ok(enCarnets === total * 2 && lejos === 0, `${nombre}: cada número del servidor donde lo pone la página (${enCarnets} en los carnets, a menos de 0.1 mm, y ${cuantos - enCarnets} arriba o abajo de la hoja, a menos de 0.5 mm)`);
      ok(detras === total, `${nombre}: cada reverso trae su número detrás de su frente (volteando por el borde largo): ${detras} de ${total}`);
      // Cada QR del servidor se lee a 300 ppp con su número
      if (orden === 'numero') {
        execFileSync('pdftoppm', ['-r', '300', '-png', '-f', '1', '-l', '1', servidor, path.join(D, 'qr')]);
        const MM = 300 / 25.4, png = path.join(D, fs.readdirSync(D).find(f => /^qr-0?1\.png$/.test(f)));
        const pg = await (await b.newContext()).newPage();
        await pg.setContent('<!doctype html><html><body></body></html>');
        await pg.addScriptTag({ content: JSQR });
        const leidos = await pg.evaluate(async ([src, zonas]) => {
          const img = new Image(); img.src = src; await img.decode();
          return zonas.map(z => {
            const c = document.createElement('canvas'); c.width = Math.round(z[2]); c.height = Math.round(z[3]);
            const x = c.getContext('2d'); x.drawImage(img, z[0], z[1], z[2], z[3], 0, 0, c.width, c.height);
            const q = jsQR(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: 'dontInvert' });
            return q ? q.data : null;
          });
        }, ['data:image/png;base64,' + fs.readFileSync(png).toString('base64'), pos[0][0].map(c => [c.x * MM, (c.y + 30) * MM, 48 * MM, 40 * MM])]);
        await pg.context().close();
        ok(leidos.join(',') === NUMEROS.join(','), 'cada QR del PDF del servidor se lee a 300 ppp con su número: ' + leidos.join(', '));
      }
      if (process.env.CARNETS_PDF_DIR) { fs.copyFileSync(pagina, path.join(process.env.CARNETS_PDF_DIR, nombre.replace(/\W/g, '') + '_pagina.pdf')); fs.copyFileSync(servidor, path.join(process.env.CARNETS_PDF_DIR, nombre.replace(/\W/g, '') + '_servidor.pdf')); }
    }
  } catch (e) { fallas++; console.log('FALLA ' + (e.stack || e)); }
  await b.close();
  fs.rmSync(D, { recursive: true, force: true });
  console.log(fallas ? `\n${fallas} falla(s)` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
