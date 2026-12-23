// «Reemplazar la base con este Excel» en la pantalla (CDU, sólo Administración AVBA; cuidado 29), como en un iPhone (390 px): en
// Personal y permisos → «Cargar Excel», la casilla «Reemplazar la base con este Excel»; marcada, «Salen de la base» con cada persona
// (lo que se sabe de ella y su casilla: quien vino de la base de ingreso, marcado; el agregado a mano, sin marcar) y quien pasa al
// carnet que trae el Excel; el botón «Cargar y reemplazar la base», la confirmación lo dice y el historial también. El administrador
// de la planta no ve la casilla. Contra las dos plantas (tests/referencia/plantas.sh). Personas inventadas.
const { chromium, devices } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs');
const CDU = 'http://localhost:8796/controlaccesos-cdu/';
const D = '/tmp/ca_reemplazar_pantalla/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_cdu -e "${q}"`).toString().trim();

function excel(ruta, guardado, filas) {
  fs.mkdirSync(D, { recursive: true });
  fs.writeFileSync(D + 'filas.json', JSON.stringify(filas));
  execSync(`python3 - "${ruta}" "${D}filas.json" "${guardado}" <<'EOF'
import sys, json, re, zipfile, openpyxl
ruta, filas, guardado = sys.argv[1], json.load(open(sys.argv[2])), sys.argv[3]
wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'GE Y SUS CONTRATISTAS'
ws.append(['CARNET', 'NOMBRE COMPLETO', 'EMPRESA', 'PUESTO', 'FECHA DE INDUCCION'])
for r in filas: ws.append(r)
wb.save(ruta + '.tmp')
with zipfile.ZipFile(ruta + '.tmp') as a, zipfile.ZipFile(ruta, 'w', zipfile.ZIP_DEFLATED) as b:
    for i in a.infolist():
        d = a.read(i.filename)
        if i.filename == 'docProps/core.xml':
            d = re.sub(rb'(<dcterms:modified[^>]*>)[^<]*(</dcterms:modified>)', lambda m: m.group(1) + guardado.encode() + m.group(2), d)
        b.writestr(i, d)
EOF`);
  fs.rmSync(ruta + '.tmp', { force: true });
}
async function api(tok, accion, payload) {
  const r = await fetch(CDU + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
                                                 body: JSON.stringify({ action: accion, payload: payload || {} }) });
  return r.json();
}
async function cargarComoAdmin(archivo) {
  const fd = new FormData();
  fd.append('action', 'PADRON_IMPORTAR'); fd.append('modo', 'aplicar'); fd.append('archivo', new Blob([fs.readFileSync(archivo)]), 'base.xlsx');
  return (await fetch(CDU + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer tok-admin' }, body: fd })).json();
}
async function pagina(b, sesion) {
  const ctx = await b.newContext({ ...devices['iPhone 13'], timezoneId: 'America/Mexico_City' });
  await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, ['ca_cdu_sesion', sesion]);
  const p = await ctx.newPage();
  p.__dialogos = [];
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => { p.__dialogos.push(d.message()); d.accept(); });
  return p;
}
const texto = async (p, sel) => ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const visible = (p, sel) => p.$eval(sel, e => !e.hidden && !e.closest('[hidden]')).catch(() => false);
const listo = p => p.waitForFunction(() => !document.getElementById('imp-revisar').disabled, null, { timeout: 10000 });
async function elegirArchivo(p, archivo) {
  await p.click('#b-importar');
  await p.waitForSelector('#v-imp:not([hidden])');
  await p.setInputFiles('#imp-archivo', archivo);
  await p.waitForSelector('#imp-res:not([hidden])', { timeout: 10000 });
  await listo(p);
}
const sinScrollLateral = p => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

(async () => {
  const b = await chromium.launch();
  try {
    const IND = '15/11/2026';
    const P = (n, nombre, emp = 'MONTAJES DEL GOLFO') => ['AVBA-' + String(n).padStart(4, '0'), nombre, emp, 'SOLDADOR', IND];
    const BASE = [P(1, 'RAMIRO ESTEBAN VILLARREAL DUARTE'), P(2, 'LUCIA FERNANDA OCHOA MIRELES'), P(3, 'NORMA ISELA TREVIÑO GARZA'), P(4, 'JOEL ARMANDO CASTRO PEÑA')];
    excel(D + 'b1.xlsx', '2026-12-05T16:00:00Z', [...BASE, P(5, 'OSCAR IVAN PALOMARES LEAL', 'ANDAMIOS DEL NORTE'), P(6, 'JOEL ARMANDO CASTRO PEÑA'), P(8, 'TOMAS EDUARDO RIOS VALDEZ')]);
    excel(D + 'b2.xlsx', '2026-12-10T16:00:00Z', [...BASE, P(9, 'TOMAS EDUARDO RIOS VALDEZ')]);
    let r = await cargarComoAdmin(D + 'b1.xlsx');
    ok(r.status === 'success' && r.aplicado, 'La base de antes: con el carnet 6 repetido, el 5 que ya no viene y TOMAS en el 8');
    r = await api('tok-admin', 'PADRON_GUARDAR', { nombre: 'ERNESTO JAVIER VISITANTE DE PRUEBA', empresa: 'VISITA' });
    ok(r.status === 'success', '…y una persona agregada a mano (10001)');

    // ══ El administrador de la planta: sin la casilla ══
    let p = await pagina(b, { token: 'tok-planta', rol: 'PLANTA', usuario: 'planta', nombre: 'PLANTA' });
    await p.goto(CDU + 'personal.html');
    await p.waitForSelector('#b-importar');
    await elegirArchivo(p, D + 'b2.xlsx');
    ok(!(await p.$('#imp-reemplazar')), 'El administrador de la planta no ve «Reemplazar la base con este Excel»');
    await p.context().close();

    // ══ Administración AVBA ══
    p = await pagina(b, { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' });
    await p.goto(CDU + 'personal.html');
    await p.waitForSelector('#b-importar');
    await elegirArchivo(p, D + 'b2.xlsx');
    ok(await visible(p, '#imp-reemplazar') && !(await p.$eval('#imp-reemplazar', e => e.checked)) && await visible(p, '#imp-no-vienen'),
       'Administración: la casilla «Reemplazar la base con este Excel», sin marcar, y la lista de siempre «Ya no vienen»');
    ok((await texto(p, '#imp-aplicar')) === 'Cargar a la base', '…y el botón de siempre');
    await p.click('#imp-reemplazar');
    await p.waitForSelector('#imp-reemplazo-l', { timeout: 10000 });
    await listo(p);
    const lis = await p.$$eval('#imp-reemplazo-l li', l => l.map(x => ({ c: x.dataset.r, q: x.querySelector('input').checked, t: x.textContent.replace(/\s+/g, ' ') })));
    ok(lis.length === 3 && lis[0].c === '6' && lis[0].q && /Su nombre viene en el Excel con el carnet AVBA-0004/.test(lis[0].t),
       'Marcada: «Salen de la base», primero el carnet 6 (repetido: «Su nombre viene en el Excel con el carnet AVBA-0004»), marcado');
    const l5 = lis.find(x => x.c === '5') || {}, l10 = lis.find(x => x.c === '10001') || {};
    ok(l5.q && l10.q === false && /se agregó a mano/.test(l10.t), 'El 5 marcado; el 10001 (agregado a mano) sin marcar');
    ok((await texto(p, '#imp-reemplazo-n')) === '2' && (await texto(p, '#imp-reemplazo-cifra')) === '2', 'Salen 2 (arriba y en el título)');
    ok(/TOMAS EDUARDO RIOS VALDEZ.*AVBA-0008 → AVBA-0009/.test(await texto(p, '#imp-cambian-carnet-l')), '«Pasan al carnet que trae el Excel»: TOMAS, del 8 al 9');
    ok(!(await visible(p, '#imp-no-vienen')), 'La lista «Ya no vienen» ya no sale (es la misma gente)');
    ok((await texto(p, '#imp-aplicar')) === 'Cargar y reemplazar la base', 'El botón dice «Cargar y reemplazar la base»');
    ok(await sinScrollLateral(p), 'En 390 px nada se sale de lado');
    await p.screenshot({ path: D + 'reemplazar.png', fullPage: false });
    // Se le quita la marca al 5: se queda
    await p.click('#imp-reemplazo-l li[data-r="5"] input');
    ok((await texto(p, '#imp-reemplazo-n')) === '1', 'Sin la marca del 5, sale 1');
    await p.click('#imp-aplicar');
    await p.waitForFunction(() => /Base actualizada/.test(document.getElementById('imp-msg').textContent), null, { timeout: 10000 });
    ok(p.__dialogos.some(t => /REEMPLAZAR LA BASE: sale de la base 1 persona/.test(t)), 'La confirmación lo dice: «REEMPLAZAR LA BASE: sale de la base 1 persona…»');
    ok(/Se quitó de la base 1 persona que no venía/.test(await texto(p, '#imp-msg')), 'Cargada: «Se quitó de la base 1 persona que no venía en el Excel…»');
    ok(sql('SELECT GROUP_CONCAT(clave ORDER BY clave+0) FROM personal') === '1,2,3,4,5,9,10001', 'En la base: salió el 6; el 5 y el 10001 se quedan; TOMAS en el 9');
    await p.click('#v-imp [data-cerrar]');
    await p.waitForFunction(() => /Base reemplazada/.test((document.getElementById('cargas') || {}).textContent || ''), null, { timeout: 10000 }).catch(() => {});
    ok(/Base reemplazada: 1 persona salió de la base/.test(await texto(p, '#cargas')), '«Últimas cargas de la base»: «Base reemplazada: 1 persona salió de la base»');
    await p.context().close();
  } catch (e) {
    fallas++; console.log('FALLA ' + e.message);
  } finally {
    await b.close();
  }
  console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
