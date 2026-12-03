// La asistencia de AVBA en CDU, en pantalla (asistencia.html con la cuenta de Nómina): «Darles credencial» a los colaboradores
// que no tienen (revisión con los IDs que se les ponen y quién se llama como alguien de la base; al darla, «Imprimir sus QR»),
// la hoja de sus QR en qr.html (Nómina sólo ve la opción de su personal) e «Imprimir QR» de todo su personal. En ATC esos
// botones no salen (el ID es el de la credencial del cliente). Contra las dos plantas (tests/referencia/plantas.sh).
// Personas inventadas.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const B = 'http://localhost:8796/';
const ATC = B + 'controlaccesos/', CDU = B + 'controlaccesos-cdu/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = (base, q) => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const texto = async (p, sel) => ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const post = async (raiz, accion, tok, payload = {}) => {
  const r = await fetch(raiz + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) });
  return r.json();
};
const get = async (raiz, accion, tok) => (await fetch(raiz + 'api/index.php?action=' + accion, { headers: { Authorization: 'Bearer ' + tok } })).json();

async function pagina(b, raiz, ancho = 1200) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: 900 }, timezoneId: 'America/Mexico_City' });
  const clave = raiz === CDU ? 'ca_cdu_sesion' : 'ca_sesion';
  await ctx.addInitScript(([k]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify({ token: 'tok-nomina', rol: 'NOMINA', usuario: 'nomina', nombre: 'NOMINA AVBA' })); sessionStorage.setItem('ya', '1'); } }, [clave]);
  const p = await ctx.newPage();
  p.on('pageerror', e => console.log('  [error de la página] ' + e.message));
  return p;
}

(async () => {
  const b = await chromium.launch();
  try {
    // ── CDU: la base (IDs que pone el sistema) y el personal de AVBA que todavía no tiene credencial ──
    await post(CDU, 'PADRON_GUARDAR', 'tok-admin', { codigo: '', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'AVBA INSPECTIONS', cargo: 'SUPERVISOR' });   // 10001
    await post(CDU, 'PADRON_GUARDAR', 'tok-admin', { codigo: '', nombre: 'GERARDO IVAN SOLIS MEZA', empresa: 'MONTAJES DEL GOLFO', cargo: 'AYUDANTE' });          // 10002
    const r0 = await get(CDU, 'ASIS_COLABORADORES', 'tok-nomina');            // RAMIRO se agrega solo, en la planta «CDU»
    const PLANTA = r0.colaboradores[0].planta_id;
    for (const [nombre, puesto] of [['NORMA ISELA TREVIÑO GARZA', 'CONTROL DE ACCESOS'], ['HECTOR IVAN SALAS RUIZ', 'TUM'], ['GERARDO IVAN SOLIS MEZA', 'SUPERVISOR']]) {
      await post(CDU, 'ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { nombre, puesto, planta_id: PLANTA });
    }

    const p = await pagina(b, CDU);
    await p.goto(CDU + 'asistencia.html');
    await p.click('#pestanas button[data-v=colab]');
    await p.waitForFunction(() => /4 colaboradores activos/.test(document.getElementById('c-n').textContent));
    ok(/3 colaboradores no tienen ligada su credencial de acceso.*Toca «Darles credencial»: el sistema les pone su ID y después imprimes sus QR/.test(await texto(p, '#c-cred-aviso')),
       'CDU: el aviso dice cuántos no tienen credencial y que «Darles credencial» les pone su ID');
    ok(await p.isVisible('#c-dar') && await texto(p, '#c-dar') === 'Darles credencial (3)' && await p.isVisible('#c-qr'), 'botones «Darles credencial (3)» e «Imprimir QR»');
    ok(await p.locator('#c-lista button[data-dar]').count() === 3, 'cada colaborador sin credencial tiene su botón «Darle credencial»');

    // ── La revisión ──
    await p.click('#c-dar');
    await p.waitForSelector('#cn-guardar:not([hidden])');
    const rev = await texto(p, '#cn-res');
    ok(/2 colaboradores reciben credencial nueva: la 10003 y la 10004, con la empresa AVBA INSPECTIONS/.test(rev), 'la revisión dice quiénes reciben credencial y cuáles: «la 10003 y la 10004»');
    const filas = await p.$$eval('#cn-res .tabla tbody tr', l => l.map(tr => Array.from(tr.cells, c => c.textContent.trim()).join(' | ')));
    ok(filas.join(' / ') === '10003 | HECTOR IVAN SALAS RUIZ | CDU | TUM / 10004 | NORMA ISELA TREVIÑO GARZA | CDU | CONTROL DE ACCESOS', '…con la tabla de quién recibe cuál: ' + filas.join(' / '));
    ok(/Se llaman como alguien de la base del personal \(1\).*GERARDO IVAN SOLIS MEZA.*En la base: ID 10002 · GERARDO IVAN SOLIS MEZA · MONTAJES DEL GOLFO/.test(rev),
       'quien se llama como alguien de la base no recibe una sola: dice a quién se parece');
    ok(await texto(p, '#cn-guardar') === 'Darles credencial (2)' && sql('ca_prueba_cdu', 'SELECT COUNT(*) FROM personal') === '2', 'el botón dice a cuántos; nada ha cambiado todavía');
    await p.check('#cn-res input[data-otra]');
    ok(await texto(p, '#cn-guardar') === 'Darles credencial (3)', 'al marcar «Es otra persona», también recibe la suya');
    await p.screenshot({ path: 'tests/referencia/pantalla/cdu_asis_dar.png' });

    // ── Darles credencial ──
    await p.click('#cn-guardar');
    await p.waitForSelector('#cn-imprimir:not([hidden])');
    ok(/Listo: 3 credenciales nuevas, de la 10003 a la 10005\. Imprime sus QR/.test(await texto(p, '#cn-res .aviso')), 'listo: «3 credenciales nuevas, de la 10003 a la 10005»');
    ok(await p.getAttribute('#cn-imprimir', 'href') === 'qr.html?ids=10003-10005' && await p.isHidden('#cn-guardar'), 'y el botón «Imprimir sus QR» con esos IDs');
    ok(sql('ca_prueba_cdu', "SELECT GROUP_CONCAT(CONCAT(codigo, ' ', nombre, ' ', empresa) ORDER BY codigo SEPARATOR ' | ') FROM personal WHERE clave >= '10003'")
       === '10003 HECTOR IVAN SALAS RUIZ AVBA INSPECTIONS | 10004 NORMA ISELA TREVIÑO GARZA AVBA INSPECTIONS | 10005 GERARDO IVAN SOLIS MEZA AVBA INSPECTIONS'
       && sql('ca_prueba_cdu', "SELECT COUNT(*) FROM asis_credenciales WHERE origen = 'nueva' AND vigente = 1") === '3',
       'en la base con la empresa de AVBA y ligadas; cada uno con el ID que dijo la revisión (el que se marcó después, al final)');
    await p.waitForFunction(() => document.getElementById('c-dar').hidden);
    ok(await p.isHidden('#c-cred-aviso') && await p.locator('#c-lista button[data-dar]').count() === 0 && /Credencial 10003/.test(await texto(p, '#c-lista')),
       'en la lista ya tienen su credencial y ya no hay a quién darle');

    // ── La hoja de sus QR (Nómina) ──
    await p.click('#cn-imprimir');
    await p.waitForURL(/qr\.html\?ids=/);
    await p.waitForFunction(() => /3 etiquetas listas/.test(document.getElementById('estado').textContent), null, { timeout: 15000 });
    ok((await p.$$eval('#hoja .etq', l => l.map(e => e.dataset.qr))).join() === '10003,10004,10005', 'qr.html: la hoja de las 3 credenciales nuevas, lista para imprimir');
    ok(await p.isHidden('#op-todos') && await p.isHidden('#op-empresa') && await p.isHidden('#op-tmp') && await p.isVisible('#op-asis') && await p.getAttribute('#atras', 'href') === 'asistencia.html',
       'Nómina sólo ve «El personal de AVBA» y «Unos IDs»; «Regresar» vuelve a la asistencia');
    ok(/NORMA ISELA TREVIÑO GARZA/.test(await texto(p, '#hoja')) && /AVBA · Planta CDU/.test(await texto(p, '#hoja')), 'cada etiqueta con su nombre y la planta');
    await p.screenshot({ path: 'tests/referencia/pantalla/cdu_asis_qr.png' });

    // ── «Imprimir QR» de todo su personal ──
    await p.goto(CDU + 'asistencia.html');
    await p.click('#pestanas button[data-v=colab]');
    await p.waitForSelector('#c-qr:not([hidden])');
    await p.click('#c-qr');
    await p.waitForURL(/qr\.html\?quien=asistencia/);
    await p.waitForFunction(() => /4 etiquetas listas/.test(document.getElementById('estado').textContent), null, { timeout: 15000 });
    ok((await p.$$eval('#hoja .etq', l => l.map(e => e.dataset.qr))).join() === '10001,10003,10004,10005' && /4 credenciales ligadas/.test(await texto(p, '#c-asis')),
       '«Imprimir QR»: la hoja de todo su personal con credencial');
    await p.check('#opciones input[value=ids]');
    await p.fill('#ids', '10002, 10004');
    await p.click('#b-preparar');
    await p.waitForFunction(() => /1 etiqueta lista/.test(document.getElementById('estado').textContent));
    ok(/No son credenciales del personal de AVBA \(no se imprimen\): 10002\./.test(await texto(p, '#no-estan')), 'con IDs, el que no es de su personal no se imprime');
    await p.context().close();

    // ── ATC: el ID es el de la credencial del cliente; esos botones no salen ──
    await post(ATC, 'ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'ATC III Y IV' });
    const pa = (await get(ATC, 'ASIS_PLANTAS', 'tok-nomina')).plantas[0].id;
    await post(ATC, 'ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { nombre: 'LUCIA FERNANDA OCHOA MIRELES', planta_id: pa });
    const a = await pagina(b, ATC);
    await a.goto(ATC + 'asistencia.html');
    await a.click('#pestanas button[data-v=colab]');
    await a.waitForFunction(() => /1 colaborador activo/.test(document.getElementById('c-n').textContent));
    ok(await a.isHidden('#c-dar') && await a.isHidden('#c-qr') && await a.locator('#c-lista button[data-dar]').count() === 0, 'ATC: sin «Darles credencial» ni «Imprimir QR»');
    await a.context().close();
  } catch (e) {
    fallas++; console.log('FALLA ' + (e && e.stack || e));
  } finally {
    await b.close();
  }
  console.log(fallas ? '\n' + fallas + ' FALLA(S)' : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
