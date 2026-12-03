// CDU pone sus propios IDs: en «Personal y permisos», el Excel del cliente sin ID se revisa diciendo qué IDs se van a poner, al
// cargarlo ofrece imprimir los QR de las personas nuevas (qr.html con esos IDs, la hoja lista) y al agregar a alguien a mano el ID
// se pone solo. ATC sigue igual (el ID de la credencial del cliente). Contra las dos plantas (tests/referencia/plantas.sh).
// Personas y puestos inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const B = 'http://localhost:8796/';
const ATC = B + 'controlaccesos/', CDU = B + 'controlaccesos-cdu/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = (base, q) => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const texto = async (p, sel) => ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim();

async function pagina(b, raiz) {
  const ctx = await b.newContext({ viewport: { width: 1200, height: 900 }, timezoneId: 'America/Mexico_City' });
  const clave = raiz === CDU ? 'ca_cdu_sesion' : 'ca_sesion';
  await ctx.addInitScript(([k]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify({ token: 'tok-planta', rol: 'PLANTA', usuario: 'planta', nombre: 'ADMINISTRADOR DE PLANTA' })); sessionStorage.setItem('ya', '1'); } }, [clave]);
  const p = await ctx.newPage();
  p.on('pageerror', e => console.log('  [error de la página] ' + e.message));
  p.on('dialog', d => d.accept());
  return p;
}

(async () => {
  const b = await chromium.launch();
  try {
    const p = await pagina(b, CDU);
    await p.goto(CDU + 'personal.html');
    await p.waitForFunction(() => /en la base/.test(document.getElementById('sub').textContent));

    // ── Cargar el Excel del cliente, sin ID ──
    await p.click('#b-importar');
    ok(await p.isVisible('#imp-ayuda-auto') && await p.isHidden('#imp-ayuda'), 'CDU: la ventana de Cargar Excel explica que el ID lo pone el sistema (basta el nombre)');
    const csv = ['NOMBRE,APELLIDO PATERNO,APELLIDO MATERNO,PUESTO,NSS', 'RAMIRO ESTEBAN,VILLARREAL,DUARTE,SOLDADOR,12345678901',
                 'LUCIA FERNANDA,OCHOA,MIRELES,AYUDANTE,12345678902', 'NORMA ISELA,TREVIÑO,GARZA,INGENIERA,12345678903'].join('\n');
    await p.setInputFiles('#imp-archivo', { name: 'personal_cdu.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await p.waitForSelector('#imp-aplicar:not([hidden])');
    const rev = await texto(p, '#imp-res');
    ok(/Se les va a poner ID a 3 personas: del 10001 al 10003/.test(rev), 'la revisión dice los IDs que se van a poner: «del 10001 al 10003»');
    const filas = await p.$$eval('#imp-detalle table:first-of-type tbody tr', l => l.map(tr => Array.from(tr.cells, c => c.textContent.trim()).join(' | ')));
    ok(/Sus IDs nuevos/.test(rev) && filas[0] === '2 | 10001 | RAMIRO ESTEBAN VILLARREAL DUARTE | SOLDADOR' && filas[2] === '4 | 10003 | NORMA ISELA TREVIÑO GARZA | INGENIERA',
       '…con la tabla de quién recibe cuál (' + filas[0] + ')');
    ok(!/12345678901/.test(rev), 'el NSS no se muestra');
    await p.screenshot({ path: 'tests/referencia/pantalla/cdu_ids_revision.png', fullPage: false });
    await p.click('#imp-aplicar');
    await p.waitForFunction(() => /IDs nuevos: del 10001 al 10003/.test(document.getElementById('imp-msg').textContent));
    ok(sql('ca_prueba_cdu', 'SELECT GROUP_CONCAT(codigo ORDER BY codigo) FROM personal') === '10001,10002,10003', 'cargado: la base de CDU con los IDs 10001 a 10003');
    const enlace = p.locator('#imp-msg a');
    ok(/Imprimir los QR de las 3 personas nuevas/.test(await enlace.textContent()) && /qr\.html\?ids=10001-10003/.test(await enlace.getAttribute('href')),
       'al cargar ofrece «Imprimir los QR de las 3 personas nuevas» (10001-10003)');
    await enlace.click();
    await p.waitForURL(/qr\.html\?ids=/);
    await p.waitForFunction(() => /3 etiquetas listas/.test(document.getElementById('estado').textContent), null, { timeout: 15000 });
    const etq = await p.$$eval('#hoja .etq', l => l.map(e => e.dataset.qr));
    ok(etq.join(',') === '10001,10002,10003' && await p.isChecked('#opciones input[value=ids]'), 'la hoja de esas 3 personas sale lista para imprimir');

    // ── Agregar a alguien a mano: el ID se pone solo ──
    await p.goto(CDU + 'personal.html');
    await p.waitForFunction(() => /3 personas en la base/.test(document.getElementById('sub').textContent));
    await p.click('#b-nueva');
    ok(await p.getAttribute('#p-codigo', 'placeholder') === 'Lo pone el sistema (10004)' && await p.isVisible('#p-codigo-ayuda') && !(await p.$eval('#p-codigo', e => e.required)),
       'al agregar, el ID dice «Lo pone el sistema (10004)» y no es obligatorio');
    await p.fill('#p-nombre', 'Hector Ivan Salas Ruiz'); await p.fill('#p-cargo', 'Pintor');
    await p.click('#p-guardar');
    await p.waitForFunction(() => /con el ID 10004/.test(document.getElementById('toast').textContent));
    await p.waitForFunction(() => document.getElementById('p-codigo').value === '10004');
    ok(true, 'se guardó con el ID 10004 y su ficha ya lo muestra (para agregarle permisos)');
    await p.click('#v-per [data-cerrar]');
    await p.click('#b-nueva');
    await p.fill('#p-nombre', 'LUCIA FERNANDA OCHOA MIRELES');
    await p.click('#p-guardar');
    await p.waitForSelector('#per-err:not([hidden])');
    ok(/Ya hay alguien en la base con ese nombre.*10002.*toca «Guardar» otra vez/.test(await texto(p, '#per-err')), 'con el nombre de alguien que ya está, avisa antes de darle otro ID');
    await p.click('#p-guardar');
    await p.waitForFunction(() => /con el ID 10005/.test(document.getElementById('toast').textContent));
    ok(true, 'al tocar «Guardar» otra vez, se agrega con su propio ID (10005)');
    await p.context().close();

    // ── ATC no cambia ──
    const a = await pagina(b, ATC);
    await a.goto(ATC + 'personal.html');
    await a.waitForFunction(() => /en la base/.test(document.getElementById('sub').textContent));
    await a.click('#b-nueva');
    ok(await a.$eval('#p-codigo', e => e.required) && await a.isHidden('#p-codigo-ayuda') && await a.getAttribute('#p-codigo', 'placeholder') === 'Ej. 00287',
       'ATC: al agregar a alguien, el ID sigue siendo obligatorio');
    await a.click('#v-per [data-cerrar]');
    await a.click('#b-importar');
    ok(await a.isVisible('#imp-ayuda') && await a.isHidden('#imp-ayuda-auto'), 'ATC: la ventana de Cargar Excel sigue pidiendo la columna del ID');
    await a.context().close();
  } catch (e) {
    fallas++; console.log('FALLA ' + (e && e.stack || e));
  } finally {
    await b.close();
  }
  console.log(fallas ? '\n' + fallas + ' FALLA(S)' : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
