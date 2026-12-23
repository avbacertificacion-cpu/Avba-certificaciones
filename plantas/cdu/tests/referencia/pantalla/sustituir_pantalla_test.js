// «Sustituir toda la base con este Excel» en la pantalla (CDU, sólo Administración AVBA; empezar de cero, sin revisión), como en un
// iPhone (390 px). Pedido del usuario: «Dame la opción de subir esta base sin que me haga una validación, solo para sustituir todo y
// empezar de cero con la información». En Personal y permisos: el botón «♻ Sustituir toda la base» abre la ventana de siempre con un solo
// resumen (cuántas quedan, nuevas, salen, carnets que toman otro nombre —primero el que pasa a OTRA persona—, los colores de la caseta y
// los avisos, que no detienen), sin columnas ni listas de aprobar; «Sustituir toda la base» pregunta una vez y la base queda como el
// Excel; el historial dice «Base sustituida». También la casilla dentro de la revisión normal y «Volver a la revisión normal». El
// administrador de la planta no tiene el botón; ATC tampoco. Contra las dos plantas (tests/referencia/plantas.sh). Personas inventadas.
const { chromium, devices } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs');
const CDU = 'http://localhost:8796/controlaccesos-cdu/';
const ATC = 'http://localhost:8796/controlaccesos/';
const D = '/tmp/ca_sustituir_pantalla/';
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
async function pagina(b, url, clave, sesion) {
  const ctx = await b.newContext({ ...devices['iPhone 13'], timezoneId: 'America/Mexico_City' });
  await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, [clave, sesion]);
  const p = await ctx.newPage();
  p.__dialogos = [];
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => { p.__dialogos.push(d.message()); d.accept(); });
  await p.goto(url + 'personal.html');
  await p.waitForSelector('#b-importar');
  return p;
}
const texto = async (p, sel) => ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const visible = (p, sel) => p.$eval(sel, e => !e.hidden && !e.closest('[hidden]')).catch(() => false);
const listo = p => p.waitForFunction(() => !document.getElementById('imp-revisar').disabled, null, { timeout: 10000 });
const sinScrollLateral = p => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const ADMIN = { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' };

(async () => {
  const b = await chromium.launch();
  try {
    const IND = '15/11/2026';
    const P = (n, nombre, emp = 'MONTAJES DEL GOLFO') => ['AVBA-' + String(n).padStart(4, '0'), nombre, emp, 'SOLDADOR', IND];
    excel(D + 'b1.xlsx', '2026-12-05T16:00:00Z', [P(1, 'RAMIRO ESTEBAN VILLARREAL DUARTE'), P(2, 'LUCIA FERNANDA OCHOA MIRELES'), P(3, 'NORMA ISELA TREVIÑO GARZA'),
                                                  P(4, 'JOEL ARMANDO CASTRO PEÑA'), P(5, 'OSCAR IVAN PALOMARES LEAL', 'ANDAMIOS DEL NORTE'), P(6, 'JOEL ARMANDO CASTRO PEÑA')]);
    // El Excel nuevo: el carnet 3 con OTRA persona, LUCIA corregida, ALAN nuevo; sin OSCAR (5) ni el carnet repetido (6)
    excel(D + 'b2.xlsx', '2026-12-10T16:00:00Z', [P(1, 'RAMIRO ESTEBAN VILLARREAL DUARTE'), P(2, 'LUCIA FERNANDA OCHOA MIRELEZ'), P(3, 'BEATRIZ ADRIANA SOTO LUNA'),
                                                  P(4, 'JOEL ARMANDO CASTRO PEÑA'), P(7, 'ALAN JESUS MORENO TAPIA')]);
    let r = await cargarComoAdmin(D + 'b1.xlsx');
    ok(r.status === 'success' && r.aplicado, 'La base de antes (con el 5 y el 6)');
    r = await api('tok-admin', 'PADRON_GUARDAR', { nombre: 'ERNESTO JAVIER VISITANTE DE PRUEBA', empresa: 'VISITA' });
    ok(r.status === 'success', '…y una persona agregada a mano (10001)');

    // ══ El administrador de la planta y ATC: sin el botón ══
    let p = await pagina(b, CDU, 'ca_cdu_sesion', { token: 'tok-planta', rol: 'PLANTA', usuario: 'planta', nombre: 'PLANTA' });
    ok(!(await visible(p, '#b-sustituir')), 'El administrador de la planta no tiene «Sustituir toda la base»');
    await p.context().close();
    p = await pagina(b, ATC, 'ca_sesion', ADMIN);
    ok(!(await visible(p, '#b-sustituir')), 'ATC: Administración no tiene el botón (sólo CDU)');
    await p.context().close();

    // ══ Administración AVBA en CDU: el botón, el resumen y sustituir ══
    p = await pagina(b, CDU, 'ca_cdu_sesion', ADMIN);
    ok(await visible(p, '#b-sustituir') && /Sustituir toda la base/.test(await texto(p, '#b-sustituir')), 'Administración ve «♻ Sustituir toda la base» junto a «Cargar Excel»');
    await p.click('#b-sustituir');
    await p.waitForSelector('#v-imp:not([hidden])');
    ok(/Sustituir toda la base con un Excel/.test(await texto(p, '#imp-tit')) && await visible(p, '#imp-ayuda-sust') && !(await visible(p, '#imp-ayuda-auto')),
       'La ventana dice «Sustituir toda la base con un Excel» y explica qué pasa');
    await p.setInputFiles('#imp-archivo', D + 'b2.xlsx');
    await p.waitForSelector('#imp-sust', { timeout: 10000 });
    await listo(p);
    const cuenta = await texto(p, '#imp-cuenta');
    ok(/5\s*personas quedan en la base/.test(cuenta) && /1\s*nueva/.test(cuenta) && /3\s*salen de la base/.test(cuenta) && /2\s*carnets toman otro nombre/.test(cuenta),
       'El resumen: 5 quedan, 1 nueva, 3 salen, 2 carnets toman otro nombre: ' + cuenta);
    ok(!(await visible(p, '#imp-cols')) && !(await visible(p, '#imp-cols-t')) && !(await p.$('#imp-req-cambios')) && !(await p.$('#imp-reemplazar')),
       'Sin columnas para elegir ni las listas de aprobar de siempre');
    ok(/el Excel manda/.test(await texto(p, '#imp-sust-avisos')) && await p.$('#imp-sust-avisos li[data-aviso="otra"]') !== null,
       'Los avisos (no detienen): un carnet pasa a OTRA persona');
    const n1 = await texto(p, '#imp-sust-nombres li:first-child');
    ok(await p.$eval('#imp-sust-nombres', d => d.open) && /AVBA-0003/.test(n1) && /pasa a OTRA persona/.test(n1) && /NORMA ISELA TREVIÑO GARZA → BEATRIZ ADRIANA SOTO LUNA/.test(n1),
       'Los carnets que toman otro nombre, abiertos y primero el que pasa a OTRA persona: ' + n1);
    ok(/VERDE 5/.test(await texto(p, '#imp-sust-colores')), 'Los colores de la caseta con sus requisitos: ' + await texto(p, '#imp-sust-colores'));
    await p.click('#imp-sust-salen summary');
    const salen = await texto(p, '#imp-sust-salen');
    ok(/AVBA-0005 · OSCAR IVAN PALOMARES LEAL/.test(salen) && /10001 · ERNESTO JAVIER VISITANTE DE PRUEBA/.test(salen) && /se agregó a mano/.test(salen),
       'Salen de la base: OSCAR, el 6 y el agregado a mano, con lo que se sabe de cada uno');
    ok(await visible(p, '#imp-aplicar') && await texto(p, '#imp-aplicar') === 'Sustituir toda la base', 'El botón dice «Sustituir toda la base»');
    ok(await sinScrollLateral(p), 'En el teléfono (390 px) nada se sale de lado');
    await p.screenshot({ path: D + 'resumen.png', fullPage: true });
    await p.click('#imp-aplicar');
    await p.waitForFunction(() => /Base sustituida/.test(document.getElementById('imp-msg').textContent), null, { timeout: 15000 });
    const conf = p.__dialogos.join('\n');
    ok(/SUSTITUIR TODA LA BASE/.test(conf) && /exactamente las 5 personas/.test(conf) && /Salen de la base 3 personas/.test(conf) && /\(1 es OTRA persona\)/.test(conf) && /⚠/.test(conf),
       'Pregunta una vez, con el resumen y los avisos');
    ok(/^Base sustituida con este Excel: quedan 5 personas \(1 nueva/.test(await texto(p, '#imp-msg')), 'Lo dice: ' + await texto(p, '#imp-msg'));
    ok(sql('SELECT GROUP_CONCAT(clave ORDER BY clave+0) FROM personal') === '1,2,3,4,7', 'La base queda exactamente como el Excel');
    await p.click('#v-imp [data-cerrar]');
    await p.waitForSelector('#c-cargas [data-sustituida]', { timeout: 10000 });
    ok(/Base sustituida con el Excel/.test(await texto(p, '#c-cargas [data-sustituida]')) && /Base sustituida: 3 personas salieron/.test(await texto(p, '#c-cargas [data-quitados] summary')),
       '«Últimas cargas de la base» lo dice: ' + await texto(p, '#c-cargas [data-sustituida]'));

    // ══ La casilla dentro de la revisión normal y «Volver a la revisión normal» ══
    excel(D + 'b3.xlsx', '2026-12-11T16:00:00Z', [P(1, 'RAMIRO ESTEBAN VILLARREAL DUARTE'), P(2, 'LUCIA FERNANDA OCHOA MIRELEZ'), P(3, 'GERARDO IVAN SOLIS MEZA'),
                                                  P(4, 'JOEL ARMANDO CASTRO PEÑA'), P(7, 'ALAN JESUS MORENO TAPIA')]);
    await p.click('#b-importar');
    await p.waitForSelector('#v-imp:not([hidden])');
    await p.setInputFiles('#imp-archivo', D + 'b3.xlsx');
    await p.waitForSelector('#imp-sustituir', { timeout: 10000 });
    await listo(p);
    ok(/Cargar Excel del personal/.test(await texto(p, '#imp-tit')) && await p.$('#imp-otra-persona') !== null, 'La revisión normal detiene el carnet 3 (otra persona) y ofrece la casilla');
    await p.check('#imp-sustituir');
    await p.waitForSelector('#imp-sust', { timeout: 10000 });
    await listo(p);
    ok(/Sustituir toda la base con un Excel/.test(await texto(p, '#imp-tit')) && await texto(p, '#imp-aplicar') === 'Sustituir toda la base',
       'Al marcarla, el mismo resumen y el botón «Sustituir toda la base»');
    await p.click('#imp-sust-volver');
    await p.waitForSelector('#imp-sustituir', { timeout: 10000 });
    await listo(p);
    ok(!(await p.$('#imp-sust')) && await texto(p, '#imp-aplicar') === 'Cargar a la base' && !(await p.$eval('#imp-sustituir', i => i.checked)),
       '«Volver a la revisión normal» regresa a la revisión de siempre');
    await p.context().close();
  } catch (e) {
    fallas++; console.log('FALLA (excepción) ' + (e && e.stack || e));
  } finally {
    await b.close();
  }
  console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
