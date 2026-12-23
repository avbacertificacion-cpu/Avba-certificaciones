// CDU pone sus propios IDs: en «Personal y permisos», el Excel del cliente sin ID se revisa diciendo qué IDs se van a poner, al
// cargarlo ofrece imprimir los QR de las personas nuevas (qr.html con esos IDs, la hoja lista) y al agregar a alguien a mano el ID
// se pone solo. ATC sigue igual (el ID de la credencial del cliente). Contra las dos plantas (tests/referencia/plantas.sh).
// Personas y puestos inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs');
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
  p.dialogos = [];
  p.on('dialog', d => { p.dialogos.push(d.message()); d.accept(); });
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
    const enlace = p.locator('#imp-msg a[href^="qr.html"]');   // (junto a «🪪 Imprimir los carnets de hoy»: cuidado 41)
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

    // ── Un Excel de varias hojas, como el de ingreso del cliente (GE y sus contratistas, EMERSON, PARO): se leen todas y cada
    //    renglón dice de qué hoja es (el nombre de la hoja viene del archivo: se enseña tal cual, nunca como parte de la página) ──
    execSync(`python3 - /tmp/ca_cdu_ids_hojas.xlsx <<'EOF'
import sys, openpyxl
wb = openpyxl.Workbook(); ge = wb.active; ge.title = 'GE Y SUS CONTRATISTAS'
ge['A3'] = 'DATOS GENERALES'
for i, t in enumerate(['CARNET', 'NOMBRE COMPLETO', 'PUESTO', 'EMPRESA']): ge.cell(5, i + 1, t)
# Como en el Excel del cliente: el primer renglón dice «CARNET» en lugar de su número (la fórmula se rompió); los demás siguen la cuenta
ge.append(['CARNET', 'GERARDO TOMAS ORTIZ LEAL', 'SOLDADOR', 'GE VERNOVA'])
ge.append(['AVBA-0032', 'ALMA ROSA CAMPOS IBARRA', 'AYUDANTE', 'GE-ATENSA'])
ge.append(['AVBA-0033']); ge.append(['AVBA-0034'])
em = wb.create_sheet('EMERSON')
for i, t in enumerate(['CARNET', 'NOMBRE COMPLETO', 'EMPRESA']): em.cell(4, i + 1, t)
em.append(['AVBA-1031', 'RENE ARTURO FLORES MORA', 'EMERSON CONTRATISTA'])
pa = wb.create_sheet('PARO <b>')
for i, t in enumerate(['CARNET', 'NOMBRE COMPLETO', 'EMPRESA']): pa.cell(4, i + 1, t)
pa.append(['AVBA-4031', 'MIRNA ISABEL TAPIA RIOS', 'MONTAJES DEL BAJIO'])
pa.append(['NO', 'CESAR AUGUSTO VARGAS SOLIS', 'SERVICIOS INDUSTRIALES DEL NORTE'])
wb.save(sys.argv[1])
EOF`);
    await p.goto(CDU + 'personal.html');
    await p.waitForFunction(() => /en la base/.test(document.getElementById('sub').textContent));
    await p.click('#b-importar');
    await p.setInputFiles('#imp-archivo', { name: 'BASE_DE_INGRESO.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: fs.readFileSync('/tmp/ca_cdu_ids_hojas.xlsx') });
    await p.waitForSelector('#imp-aplicar:not([hidden])');
    ok((await texto(p, '#imp-fila')).startsWith('Se leyeron 3 hojas: «GE Y SUS CONTRATISTAS» (2 personas, títulos en el renglón 5), «EMERSON» (1 persona, títulos en el renglón 4), «PARO <b>» (2 personas, títulos en el renglón 4)'),
       'la revisión dice las hojas que se leyeron: «' + (await texto(p, '#imp-fila')) + '»');
    const filasH = await p.$$eval('#imp-detalle table tbody tr', l => l.map(tr => Array.from(tr.cells, c => c.textContent.trim()).join(' | ')));
    ok(filasH.some(f => f.startsWith('PARO <b> · 6 | 10006 | CESAR AUGUSTO VARGAS SOLIS')) && filasH.some(f => f.startsWith('EMERSON · 5 | 01031 | RENE ARTURO FLORES MORA')),
       'cada renglón dice su hoja («EMERSON · 5»), el de «NO» recibe un ID del sistema y el nombre de la hoja sale tal cual («PARO <b> · 6»): ' + filasH.slice(0, 2).join(' / '));
    ok(await p.$$eval('#imp-detalle b', l => l.every(x => !/PARO/.test(x.textContent))), '…sin volverse parte de la página (no hay negritas que no son)');
    const porRenglon = await texto(p, '#imp-por-renglon');
    ok(/Renglón GE Y SUS CONTRATISTAS · 6: el carnet dice «CARNET» en lugar de su número\. Por su lugar en la lista .* es el AVBA-0031 \(GERARDO TOMAS ORTIZ LEAL\) y así se carga\. No hay que corregir el Excel\./.test(porRenglon),
       'el Excel tal cual: el renglón que dice «CARNET» recibe el número de su renglón (AVBA-0031) y la revisión lo explica: «' + porRenglon + '»');
    ok(filasH.some(f => f.startsWith('GE Y SUS CONTRATISTAS · 6 | 00031 | GERARDO TOMAS ORTIZ LEAL')), '…y así se va a guardar: 00031');
    await p.click('#imp-aplicar');
    await p.waitForFunction(() => /Base actualizada/.test(document.getElementById('imp-msg').textContent));
    ok(sql('ca_prueba_cdu', "SELECT GROUP_CONCAT(codigo ORDER BY codigo) FROM personal WHERE codigo IN ('00031','00032','01031','04031')") === '00031,00032,01031,04031' &&
       sql('ca_prueba_cdu', "SELECT codigo FROM personal WHERE nombre='CESAR AUGUSTO VARGAS SOLIS'") === '10006',
       'al cargar entran los de las tres hojas con el número de su carnet y el de «NO» con el 10006');

    // ── Un ID nunca cambia de persona (regla ids.fijos: el carnet ya está impreso): la revisión lo dice arriba y en la lista ──
    execSync(`python3 - /tmp/ca_cdu_ids_otra.xlsx <<'EOF'
import sys, openpyxl
wb = openpyxl.Workbook(); ws = wb.active
ws.append(['CARNET', 'NOMBRE COMPLETO', 'PUESTO', 'EMPRESA'])
ws.append(['AVBA-0032', 'SILVIA ROCIO MENDEZ AGUILAR', 'AYUDANTE', 'GE-ATENSA'])
ws.append(['AVBA-1031', 'RENE ARTURO FLORES MORAN', 'SUPERVISOR', 'EMERSON CONTRATISTA'])
wb.save(sys.argv[1])
EOF`);
    await p.goto(CDU + 'personal.html');
    await p.waitForFunction(() => /en la base/.test(document.getElementById('sub').textContent));
    await p.click('#b-importar');
    await p.setInputFiles('#imp-archivo', { name: 'BASE_DE_INGRESO.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: fs.readFileSync('/tmp/ca_cdu_ids_otra.xlsx') });
    await p.waitForSelector('#imp-otra-persona');
    const avisoOtra = await texto(p, '#imp-otra-persona');
    ok(/^1 renglón trae un ID que ya es de otra persona: no se carga, porque el carnet de ese número ya está impreso/.test(avisoOtra),
       'el carnet AVBA-0032 con otra persona: la revisión lo avisa arriba: «' + avisoOtra.slice(0, 110) + '…»');
    const filasO = await p.$$eval('#imp-detalle table tbody tr', l => l.map(tr => Array.from(tr.cells, c => c.textContent.trim()).join(' | ')));
    const cuentaO = (await texto(p, '#imp-cuenta')).replace(/\s/g, '');
    ok(filasO.some(f => /El carnet AVBA-0032 ya es de ALMA ROSA CAMPOS IBARRA/.test(f) && /SILVIA ROCIO/.test(f)) && /1concambios/.test(cuentaO),
       '…con su renglón en «no se van a cargar», y la corrección del nombre de AVBA-1031 (una letra) sí cuenta como cambio (' + cuentaO + ')');
    // «Es la misma persona» (pedido del usuario: «Son la misma persona solo corrigieron el nombre, no tengo manera de aprobarlo en la
    // carga»): la casilla en su renglón; al marcarla se revisa otra vez y pasa a «La misma persona, con el nombre corregido»
    ok(/Es la misma persona \(sólo corrigieron su nombre\): cargar AVBA-0032 con el nombre «SILVIA ROCIO MENDEZ AGUILAR»/.test(await texto(p, '#imp-problemas label.misma-ok')),
       'en su renglón, la casilla «Es la misma persona (sólo corrigieron su nombre): cargar AVBA-0032 con el nombre «SILVIA ROCIO MENDEZ AGUILAR»»');
    await p.check('#imp-problemas input[data-misma]');
    await p.waitForSelector('#imp-misma');
    const filasM = await p.$$eval('#imp-misma-t tbody tr', l => l.map(tr => Array.from(tr.cells, c => c.textContent.trim()).join(' | ')));
    const cuentaM = (await texto(p, '#imp-cuenta')).replace(/\s/g, '');
    ok(filasM.length === 1 && /^2 \| AVBA-0032 \| ALMA ROSA CAMPOS IBARRA \| SILVIA ROCIO MENDEZ AGUILAR \| Es la misma persona$/.test(filasM[0]) && !(await p.$('#imp-otra-persona')) && /2concambios/.test(cuentaM),
       'al marcarla se revisa otra vez: ya no se detiene, sale en «La misma persona, con el nombre corregido» y cuenta como cambio (' + filasM[0] + ' · ' + cuentaM + ')');
    // Quitar la marca lo vuelve a detener
    await p.uncheck('#imp-misma-t input[data-misma]');
    await p.waitForSelector('#imp-otra-persona');
    ok(!(await p.$('#imp-misma')) && !(await p.$eval('#imp-problemas input[data-misma]', x => x.checked)), 'quitar la marca lo vuelve a detener');
    await p.check('#imp-problemas input[data-misma]');
    await p.waitForSelector('#imp-misma');
    await p.screenshot({ path: 'tests/referencia/pantalla/cdu_ids_misma_persona.png', fullPage: false });
    await p.click('#imp-aplicar');
    await p.waitForFunction(() => /Base actualizada/.test(document.getElementById('imp-msg').textContent));
    ok(/A 1 carnet se le corrige el nombre \(marcaste que es la misma persona: AVBA-0032 → SILVIA ROCIO MENDEZ AGUILAR\)/.test(p.dialogos[p.dialogos.length - 1] || ''),
       'la confirmación de «Cargar a la base» lo dice: «…' + (p.dialogos[p.dialogos.length - 1] || '').slice(-110) + '»');
    ok(/A 1 carnet se le corrigió el nombre \(la misma persona\)/.test(await texto(p, '#imp-msg')) &&
       sql('ca_prueba_cdu', "SELECT CONCAT_WS('|', clave, nombre) FROM personal WHERE codigo='00032'") === '32|SILVIA ROCIO MENDEZ AGUILAR',
       'al cargar, el carnet AVBA-0032 sigue siendo de la misma persona, con el nombre corregido');

    // ── Quien entró con un ID del sistema (decía «NO» en el carnet) y ya trae su carnet: la revisión dice que se le cambia el ID
    //    por el de su carnet y, al cargar, su QR ya se reconoce (pedido del usuario: «escaneo los qr y me dicen que no están en la base») ──
    execSync(`python3 - /tmp/ca_cdu_ids_carnet.xlsx <<'EOF'
import sys, openpyxl
wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'PARO'
ws.append(['CARNET', 'NOMBRE COMPLETO', 'EMPRESA'])
ws.append(['AVBA-4032', 'CESAR AUGUSTO VARGAS SOLIS', 'SERVICIOS INDUSTRIALES DEL NORTE'])
wb.save(sys.argv[1])
EOF`);
    await p.goto(CDU + 'personal.html');
    await p.waitForFunction(() => /en la base/.test(document.getElementById('sub').textContent));
    await p.click('#b-importar');
    await p.setInputFiles('#imp-archivo', { name: 'BASE_DE_INGRESO.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: fs.readFileSync('/tmp/ca_cdu_ids_carnet.xlsx') });
    await p.waitForSelector('#imp-cambios-id');
    const avisoCarnet = await texto(p, '#imp-cambios-id');
    ok(/^1 persona ya trae su carnet: estaba en la base con un ID que puso el sistema .* se le cambia por el de su carnet, con sus permisos, su fotografía y su veto\. Así el QR de su carnet ya se reconoce/.test(avisoCarnet),
       'la revisión avisa arriba que se le cambia el ID por el de su carnet: «' + avisoCarnet.slice(0, 120) + '…»');
    const filasC = await p.$$eval('#imp-cambios-id-t tbody tr', l => l.map(tr => Array.from(tr.cells, c => c.textContent.trim()).join(' | ')));
    ok(filasC.length === 1 && filasC[0] === '2 | CESAR AUGUSTO VARGAS SOLIS | 10006 | AVBA-4032', '…con la tabla: renglón, nombre, ID de antes y su carnet (' + filasC[0] + ')');
    await p.screenshot({ path: 'tests/referencia/pantalla/cdu_ids_cambio_carnet.png', fullPage: false });
    await p.click('#imp-aplicar');
    await p.waitForFunction(() => /Base actualizada/.test(document.getElementById('imp-msg').textContent));
    ok(/A 1 se le cambia el ID por el de su carnet\./.test(p.dialogos[p.dialogos.length - 1] || ''), 'al tocar «Cargar a la base», la confirmación también lo dice: «' + (p.dialogos[p.dialogos.length - 1] || '') + '»');
    ok(/1 persona cambió el ID que le había puesto el sistema por el de su carnet/.test(await texto(p, '#imp-msg')) &&
       sql('ca_prueba_cdu', "SELECT CONCAT_WS('|', clave, codigo) FROM personal WHERE nombre='CESAR AUGUSTO VARGAS SOLIS'") === '4032|04032' &&
       sql('ca_prueba_cdu', "SELECT COUNT(*) FROM personal WHERE codigo='10006'") === '0',
       'al cargar, CESAR queda con el 04032 de su carnet (una sola vez) y el mensaje lo dice');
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
