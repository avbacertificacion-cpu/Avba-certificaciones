// Pantalla: la revisión de «Cargar Excel» con la base de ingreso de CDU (personal.html): cuántos y quiénes cambian en sus requisitos (antes →
// ahora, con el color de la caseta), qué color se queda en un renglón que no se carga, «Ya no vienen en este Excel» con «Es la misma persona
// que el renglón…» (marcarla liga el carnet viejo y se vuelve a revisar), la misma persona con dos carnets, el renglón sin carnet que se
// descarta y la confirmación de «Cargar a la base». En un teléfono de 390 px, sin mover la pantalla de lado. Pedido del usuario: «al subir un
// archivo de ese estilo se actualicen cada una de las celdas con la última información». ATC: la revisión no cambia. Contra las dos plantas
// (tests/referencia/plantas.sh). Personas y carnets inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs');
const B = 'http://localhost:8796/';
const ATC = B + 'controlaccesos/', CDU = B + 'controlaccesos-cdu/';
const D = '/tmp/ca_carga_ultima_pantalla/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = (base, q) => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const texto = async (p, sel) => ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const [Y, M, DD] = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Mexico_City' }).format(new Date()).split('-').map(Number);
const dia = n => new Date(Date.UTC(Y, M - 1, DD + n)).toISOString().slice(0, 10);
fs.mkdirSync(D, { recursive: true });

function excel(ruta, filas) {
  fs.writeFileSync(D + 'filas.json', JSON.stringify(filas));
  execSync(`python3 - "${ruta}" "${D}filas.json" "${dia(-20)}" "${dia(170)}" <<'EOF'
import sys, json, datetime, openpyxl
ruta, filas, fecha, vig = sys.argv[1], json.load(open(sys.argv[2])), sys.argv[3], sys.argv[4]
f = lambda x: datetime.datetime.strptime(x, '%Y-%m-%d')
wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'GE Y SUS CONTRATISTAS'
for col, t in ((1, 'DATOS GENERALES'), (6, 'SALUD (EXAMENES MEDICOS)'), (8, 'INDUCCION INGRESO')): ws.cell(1, col, t)
ws.append(['CARNET', 'N° IMSS', 'SUA OCTUBRE 2026', 'NOMBRE COMPLETO', 'EMPRESA', 'CERTIFICADO APROBADO', 'Antidoping', 'FECHA INDUCCION ', 'CALIFICACIÓN INDUCCIÓN', 'VIGENCIA DE INDUCCION'])
for r in filas:
    ind = r[5] if len(r) > 5 else True
    ws.append(r[:5] + [f(fecha), f(fecha), f(fecha) if ind else None, 'APROBADO' if ind else None, f(vig) if ind else None])
wb.save(ruta)
EOF`);
}
const cargar = async (raiz, archivo, modo) => {
  const fd = new FormData();
  fd.append('action', 'PADRON_IMPORTAR'); fd.append('modo', modo);
  fd.append('archivo', new Blob([fs.readFileSync(archivo)]), 'BASE_DE_INGRESO.xlsx');
  return (await fetch(raiz + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer tok-admin' }, body: fd })).json();
};
const IMSS = '12-34-56-7890-1';
const v1 = [
  ['AVBA-0287', IMSS, '', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO'],
  ['AVBA-0288', IMSS, 'OK', 'LUCIA FERNANDA OCHOA MIRELES', 'MONTAJES DEL GOLFO', false],
  ['AVBA-0291', IMSS, 'OK', 'TEODORO SAUCEDO IBARRA', 'SERVICIOS DEL NORTE'],
  ['NO', '', '', 'MARTA ELENA QUIROZ SALAS', 'RECUBRIMIENTOS DEL SUR'],
  ['AVBA-0292', IMSS, 'OK', 'JULIAN ANDRES BECERRA OLVERA', 'MONTAJES DEL GOLFO'],     // todo en orden: verde…
  ['AVBA-0295', '', '', 'JULIAN ANDRES BECERRA OLVERA', 'MONTAJES DEL GOLFO']              // …y la misma persona con otro carnet
];
const v2 = [
  ['AVBA-0287', IMSS, 'OK', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO'],
  ['AVBA-0288', IMSS, 'OK', 'PAULINA ROSALES ESCAMILLA', 'MONTAJES DEL GOLFO'],
  ['AVBA-0291', IMSS, 'OK', 'TEODORO SAUCEDO IBARRA', 'SERVICIOS DEL NORTE'],
  ['AVBA-4001', IMSS, 'OK', 'MARTA QUIROZ SALAS', 'RECUBRIMIENTOS DEL SUR'],
  ['AVBA-0292', '', '', '', ''],
  ['AVBA-0295', IMSS, 'OK', 'JULIAN ANDRES BECERRA OLVERA', 'MONTAJES DEL GOLFO'],
  ['NO', '', '', 'TEODORO SAUCEDO IBARRA', 'AVBA'],
  ['AVBA-0296', IMSS, 'OK', 'GERARDO MONTALVO TREJO', 'MONTAJES DEL GOLFO'],
  ['AVBA-0297', '', '', 'GERARDO MONTALVO TREJO', 'MONTAJES DEL GOLFO']
];

async function pagina(b, raiz) {
  // Un teléfono de 390 px: la revisión no debe obligar a mover la pantalla de lado
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, timezoneId: 'America/Mexico_City' });
  const clave = raiz === CDU ? 'ca_cdu_sesion' : 'ca_sesion';
  await ctx.addInitScript(([k]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify({ token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION AVBA' })); sessionStorage.setItem('ya', '1'); } }, [clave]);
  const p = await ctx.newPage();
  p.on('pageerror', e => console.log('  [error de la página] ' + e.message));
  p.dialogos = [];
  p.on('dialog', d => { p.dialogos.push(d.message()); d.accept(); });
  return p;
}
const sinLado = p => p.evaluate(() => {
  const malos = [];
  if (document.documentElement.scrollWidth > window.innerWidth + 1) malos.push('la página: ' + document.documentElement.scrollWidth);
  document.querySelectorAll('ul.imp-l, .nota-req, label.misma-ok, #imp-no-vienen, #imp-cuenta').forEach(el => { if (el.scrollWidth > el.clientWidth + 1) malos.push((el.id || el.className) + ': ' + el.scrollWidth + ' > ' + el.clientWidth); });
  const v = document.querySelector('#v-imp .ventana');
  if (v && v.scrollWidth > v.clientWidth + 1) malos.push('la ventana: ' + v.scrollWidth + ' > ' + v.clientWidth);
  return malos;
});

(async () => {
  const b = await chromium.launch();
  try {
    excel(D + 'v1.xlsx', v1); excel(D + 'v2.xlsx', v2);
    let r = await cargar(CDU, D + 'v1.xlsx', 'aplicar');
    ok(r.status === 'success', 'CDU: la primera base de ingreso cargada: ' + r.message);

    const p = await pagina(b, CDU);
    await p.goto(CDU + 'personal.html');
    await p.waitForFunction(() => /en la base/.test(document.getElementById('sub').textContent));
    await p.click('#b-importar');
    await p.setInputFiles('#imp-archivo', { name: 'BASE_DE_INGRESO.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: fs.readFileSync(D + 'v2.xlsx') });
    await p.waitForSelector('#imp-aplicar:not([hidden])');
    const cuenta = await texto(p, '#imp-cuenta');
    ok(/2\s*cambian en sus requisitos de ingreso/.test(cuenta) && /2\s*ya no vienen en el Excel/.test(cuenta), 'el resumen cuenta quién cambia en sus requisitos y quién ya no viene: «' + cuenta + '»');
    // (revisión) el párrafo de los requisitos separa las nuevas de las que ya estaban: el mismo 2 de la tarjeta y del título
    const preq = await texto(p, '#imp-req');
    const mq = preq.match(/Requisitos al día de (\d+) personas \((\d+) nuevas?, 2 que ya estaban y les cambian/);
    ok(mq && /2\s*cambian en sus requisitos de ingreso/.test(cuenta) && /\(2 personas\)/.test(await texto(p, '#imp-req-cambios-t')),
       'el párrafo de los requisitos dice cuántas son nuevas y cuántas ya estaban (el mismo 2 de la tarjeta y del título): «' + (preq.match(/Requisitos al día[^.]*\./) || [preq])[0] + '»');
    const rc = await texto(p, '#imp-req-cambios');
    ok(/AVBA-0287 · RAMIRO ESTEBAN VILLARREAL DUARTE/.test(rc) && /en la caseta: ROJO: no entra → VERDE/.test(rc) && /SUA: \(vacío\) → al corriente/.test(rc),
       '«Qué cambia en sus requisitos»: la persona, el color de la caseta (antes → ahora) y lo que cambia, en palabras: «' + rc + '»');
    ok(/En la caseta cambian de color: 2 de ROJO: no entra a VERDE/.test(await texto(p, '#imp-req-cambios-nota')), '…y cuántos cambian de color');
    const nr = await texto(p, '#imp-problemas .nota-req');
    ok(/Tampoco se actualizan sus requisitos de ingreso: en la caseta sigue en AMARILLO \(SIN INDUCCIÓN\) y el Excel lo trae en VERDE/.test(nr),
       'el renglón que no se carga (otra persona en el carnet AVBA-0288) dice qué color se queda y cuál trae el Excel: «' + nr + '»');
    const nv = await texto(p, '#imp-no-vienen-l');
    ok(/10001 · MARTA ELENA QUIROZ SALAS/.test(nv) && /Es la misma persona que el renglón 6 \(carnet AVBA-4001, «MARTA QUIROZ SALAS», RECUBRIMIENTOS DEL SUR\)/.test(nv) &&
       /AVBA-0292 · JULIAN ANDRES BECERRA OLVERA/.test(nv) && /en la caseta: VERDE → AMARILLO/.test(nv),
       '«Ya no vienen en este Excel», cada uno con su renglón sugerido y el color que le queda con la marca: «' + nv.slice(0, 220) + '…»');
    ok(/la caseta les avisa en amarillo «No viene en la última base de ingreso»/.test(await texto(p, '#imp-no-vienen')), '…y explica la marca «no viene»');
    ok(/GERARDO MONTALVO TREJO/.test(await texto(p, '#imp-dos-carnets')) && /AVBA-0297 · renglón 11 · MONTAJES DEL GOLFO · en la caseta: ROJO/.test(await texto(p, '#imp-dos-carnets')),
       'la misma persona con dos carnets en el Excel, con el color de cada renglón');
    ok(/TEODORO SAUCEDO IBARRA/.test(await texto(p, '#imp-ignorados')) && /otra empresa/.test(await texto(p, '#imp-ignorados')), 'el renglón sin carnet que se descarta aunque trae otra empresa');
    let malos = await sinLado(p);
    ok(malos.length === 0, 'en 390 px no hay que mover la pantalla de lado (' + (malos.join(' · ') || 'nada se sale') + ')');
    await p.locator('#imp-req-cambios-t').scrollIntoViewIfNeeded();
    await p.evaluate(() => document.getElementById('imp-req-cambios-t').scrollIntoView({ block: 'start' }));
    await p.screenshot({ path: 'tests/referencia/pantalla/carga_ultima_revision.png', fullPage: false });

    // «Es la misma persona que el renglón…»: se revisa otra vez y pasa a «Carnets ligados a su renglón»
    await p.check('#imp-no-vienen-l input[data-misma-que*="\\"c\\":\\"10001\\""]');
    await p.waitForSelector('#imp-ligados');
    const lg = await texto(p, '#imp-ligados');
    ok(/10001 · MARTA ELENA QUIROZ SALAS/.test(lg) && /toma los datos del renglón 6 \(carnet AVBA-4001/.test(lg) && /1\s*carnet ligado a su renglón/.test(await texto(p, '#imp-cuenta')),
       'al marcarla se revisa otra vez y el 10001 pasa a «Carnets ligados a su renglón»: «' + lg + '»');
    ok(!/10001/.test(await texto(p, '#imp-no-vienen-l')), '…y deja de estar en «Ya no vienen»');
    malos = await sinLado(p);
    ok(malos.length === 0, '…también sin mover la pantalla de lado (' + (malos.join(' · ') || 'nada se sale') + ')');
    await p.evaluate(() => document.getElementById('imp-no-vienen').scrollIntoView({ block: 'start' }));
    await p.screenshot({ path: 'tests/referencia/pantalla/carga_ultima_liga.png', fullPage: false });
    await p.click('#imp-aplicar');
    await p.waitForFunction(() => /Base actualizada/.test(document.getElementById('imp-msg').textContent));
    const conf = p.dialogos[p.dialogos.length - 1] || '';
    ok(/A 2 personas que ya estaban les cambian sus requisitos de ingreso\./.test(conf) && /1 carnet ligado toma los datos de su renglón\./.test(conf) &&
       /1 persona que ya no viene se marca «no viene en la última base»/.test(conf), 'la confirmación de «Cargar a la base» lo dice: «…' + conf.slice(-230) + '»');
    const msg = await texto(p, '#imp-msg');
    ok(/1 carnet ligado tomó los datos de su renglón \(1 liga nueva\)/.test(msg) && /1 persona ya no viene en la base de ingreso/.test(msg), 'y el mensaje al cargar: «' + msg + '»');
    ok(sql('ca_prueba_cdu', "SELECT CONCAT_WS('|', clave, de_clave) FROM personal_alias WHERE vigente = 1") === '10001|4001', '…con la liga guardada');

    // (revisión) «Últimas cargas de la base» dice quién cambió de color en la caseta con esa carga
    await p.goto(CDU + 'personal.html');
    await p.waitForSelector('#cargas details[data-colores]', { timeout: 8000 }).catch(() => {});
    const dc = await texto(p, '#cargas details[data-colores]').catch(() => '');
    ok(/2 personas cambiaron de color en la caseta/.test(dc) && /AVBA-0287 · RAMIRO ESTEBAN VILLARREAL DUARTE: rojo → verde/.test(dc),
       '«Últimas cargas de la base»: quién cambió de color en la caseta: «' + dc.replace(/\s+/g, ' ').slice(0, 160) + '»');

    // ATC: la revisión de siempre
    const pa = await pagina(b, ATC);
    excel(D + 'a2.xlsx', v2.filter(x => x[0] !== 'NO' && x[3] !== '').map(x => [x[0].replace('AVBA-', '0'), ...x.slice(1)]));
    await pa.goto(ATC + 'personal.html');
    await pa.waitForFunction(() => /en la base/.test(document.getElementById('sub').textContent));
    await pa.click('#b-importar');
    await pa.setInputFiles('#imp-archivo', { name: 'BASE.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: fs.readFileSync(D + 'a2.xlsx') });
    await pa.waitForSelector('#imp-aplicar:not([hidden])');
    ok(!(await pa.$('#imp-req-cambios')) && !(await pa.$('#imp-no-vienen')) && !(await pa.$('#imp-dos-carnets')) && !/requisitos de ingreso<|ya no vienen/.test(await texto(pa, '#imp-cuenta')),
       'ATC: la revisión no enseña nada de lo nuevo');
    const preqA = await texto(pa, '#imp-req');
    ok(!/Requisitos al día de/.test(preqA) && /(personas? con cambios en sus requisitos|Sin cambios en los requisitos)\./.test(preqA), 'ATC: el párrafo de los requisitos, como siempre: «' + (preqA.match(/(\d+ personas? con cambios[^.]*|Sin cambios[^.]*)\./) || [''])[0] + '»');
  } catch (e) { fallas++; console.log('FALLA ' + e.stack); }
  await b.close();
  console.log(fallas ? `\n${fallas} falla(s)` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
