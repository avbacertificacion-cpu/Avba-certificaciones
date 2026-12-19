// Una copia ATRASADA del Excel en la pantalla (CDU; cuidado 48), como en un iPhone (390 px): Administración AVBA sube su copia de la
// mañana después de que la planta cargó la suya; la revisión de «Cargar Excel» dice «📌 Este Excel está atrasado en 1 celda de 1 persona…
// Se queda lo más nuevo», qué se queda (lo de ahora → lo que dice el Excel), quién lo cargó, la casilla «Cargar lo que dice el Excel» y
// quién agregó otra carga (sin «no viene»); la confirmación y el mensaje lo dicen; el administrador de la planta no tiene la casilla.
// Contra las dos plantas (tests/referencia/plantas.sh). Personas inventadas.
const { chromium, devices } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs');
const CDU = 'http://localhost:8796/controlaccesos-cdu/';
const D = '/tmp/ca_copia_atrasada_pantalla/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_cdu -e "${q}"`).toString().trim();
const [Y, M, DD] = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Mexico_City' }).format(new Date()).split('-').map(Number);
const dia = n => new Date(Date.UTC(Y, M - 1, DD + n)).toISOString().slice(0, 10);

function excel(ruta, filas) {
  fs.mkdirSync(D, { recursive: true });
  fs.writeFileSync(D + 'filas.json', JSON.stringify(filas));
  execSync(`python3 - "${ruta}" "${D}filas.json" "${dia(-20)}" "${dia(170)}" <<'EOF'
import sys, json, datetime, openpyxl
ruta, filas, fecha, vig = sys.argv[1], json.load(open(sys.argv[2])), sys.argv[3], sys.argv[4]
f = lambda x: datetime.datetime.strptime(x, '%Y-%m-%d')
wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'GE Y SUS CONTRATISTAS'
for col, t in ((1, 'DATOS GENERALES'), (6, 'SALUD (EXAMENES MEDICOS)'), (8, 'INDUCCION INGRESO')): ws.cell(1, col, t)
ws.append(['CARNET', 'N° IMSS', 'SUA OCTUBRE 2026', 'NOMBRE COMPLETO', 'EMPRESA', 'CERTIFICADO APROBADO', 'Antidoping', 'FECHA INDUCCION ', 'CALIFICACIÓN INDUCCIÓN', 'VIGENCIA DE INDUCCION'])
for r in filas: ws.append([r[0], '12-34-56-7890-1', r[1], r[2], r[3], f(fecha), f(fecha), f(fecha), 'APROBADO', f(vig)])
wb.save(ruta)
EOF`);
}
async function cargarApi(tok, archivo) {
  const fd = new FormData();
  fd.append('action', 'PADRON_IMPORTAR'); fd.append('modo', 'aplicar'); fd.append('archivo', new Blob([fs.readFileSync(archivo)]), 'base.xlsx');
  return (await fetch(CDU + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer ' + tok }, body: fd })).json();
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
const listo = p => p.waitForFunction(() => !document.getElementById('imp-revisar').disabled, null, { timeout: 15000 });
async function elegirArchivo(p, archivo) {
  await p.click('#b-importar');
  await p.waitForSelector('#v-imp:not([hidden])');
  await p.setInputFiles('#imp-archivo', archivo);
  await p.waitForSelector('#imp-res:not([hidden])', { timeout: 15000 });
  await listo(p);
}
const sinScrollLateral = p => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

(async () => {
  // (una base limpia: las tablas que nacen solas pueden no existir todavía)
  for (const t of ['personal', 'personal_requisitos', 'personal_cargas', 'personal_celdas']) { try { execSync(`mariadb -uprueba -pprueba -h127.0.0.1 ca_prueba_cdu -e "DELETE FROM ${t}" 2>/dev/null`); } catch (e) {} }
  sql("DELETE FROM ca_ajustes WHERE clave IN ('excel_guardado_cargado','ingreso_hojas','padron_version')");
  const b = await chromium.launch();
  try {
    const v0 = [['AVBA-0287', '', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO'], ['AVBA-0288', 'OK', 'LUCIA FERNANDA OCHOA MIRELES', 'MONTAJES DEL GOLFO']];
    const vP = [['AVBA-0287', 'OK', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO'], ['AVBA-0288', 'OK', 'LUCIA FERNANDA OCHOA MIRELES', 'MONTAJES DEL GOLFO'],
                ['AVBA-0291', 'OK', 'TEODORO SAUCEDO IBARRA', 'SERVICIOS DEL NORTE']];
    const vA = [['AVBA-0287', '', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO'], ['AVBA-0288', 'OK', 'LUCIA FERNANDA OCHOA MIRELES', 'SERVICIOS INTEGRALES']];
    excel(D + 'v0.xlsx', v0); excel(D + 'vP.xlsx', vP); excel(D + 'vA.xlsx', vA);
    ok((await cargarApi('tok-admin', D + 'v0.xlsx')).aplicado, 'Administración carga la base de la mañana');
    ok((await cargarApi('tok-planta', D + 'vP.xlsx')).aplicado, 'la planta carga su copia: el SUA de 0287 y 0291 nuevo');

    // ══ Administración sube su copia de la mañana ══
    let p = await pagina(b, { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' });
    await p.goto(CDU + 'personal.html');
    await p.waitForSelector('#b-importar');
    await elegirArchivo(p, D + 'vA.xlsx');
    await p.waitForSelector('#imp-atrasado');
    const t = await texto(p, '#imp-atrasado');
    ok(/Este Excel está atrasado en 1 celda de 1 persona/.test(t) && /Se queda lo más nuevo/.test(t), 'la revisión: «' + t.slice(0, 160) + '…»');
    ok(/ADMINISTRADOR DE PLANTA/.test(t), '…dice de quién es la carga que este Excel no trae');
    const li = await texto(p, '#imp-atrasado-l li[data-atrasado="287"]');
    ok(/AVBA-0287/.test(li) && /SUA: al corriente → \(vacío\)/.test(li) && /Lo cargó ADMINISTRADOR DE PLANTA/.test(li), '…0287: «' + li + '»');
    ok(!!(await p.$('#imp-atrasado-l input[data-regresar="287"]')), '…con la casilla «Cargar lo que dice el Excel» (Administración)');
    ok(/0291 TEODORO SAUCEDO IBARRA/.test(await texto(p, '#imp-atrasado-base')), '…0291 lo agregó otra carga: se queda sin «no viene»');
    ok(await sinScrollLateral(p), '…en 390 px nada se sale de lado');
    await (await p.$('#imp-atrasado')).screenshot({ path: __dirname + '/copia_atrasada_revision.png' });
    await p.click('#imp-aplicar');
    await p.waitForFunction(() => /atrasado/.test(document.getElementById('imp-msg').textContent), null, { timeout: 15000 });
    ok(p.__dialogos.some(d => /📌 Este Excel está atrasado: en 1 persona se queda lo más nuevo/.test(d)), 'la confirmación lo dice');
    ok(/se quedó lo más nuevo/.test(await texto(p, '#imp-msg')), 'al cargar: «' + (await texto(p, '#imp-msg')).slice(0, 140) + '…»');
    ok(JSON.parse(sql("SELECT datos FROM personal_requisitos WHERE clave='287'")).su.e === 'ok', '…0287 sigue con su SUA');
    ok(sql("SELECT empresa FROM personal WHERE clave='288'") === 'SERVICIOS INTEGRALES', '…y lo nuevo de Administración (la empresa de 0288) se cargó');
    await p.context().close();

    // ══ La planta sube su copia (atrasada en la empresa de 0288): sin la casilla ══
    p = await pagina(b, { token: 'tok-planta', rol: 'PLANTA', usuario: 'planta', nombre: 'ADMINISTRADOR DE PLANTA' });
    await p.goto(CDU + 'personal.html');
    await p.waitForSelector('#b-importar');
    await elegirArchivo(p, D + 'vP.xlsx');
    await p.waitForSelector('#imp-atrasado');
    ok(/Empresa: SERVICIOS INTEGRALES → MONTAJES DEL GOLFO/.test(await texto(p, '#imp-atrasado-l')), 'la planta: su copia está atrasada en la empresa de 0288');
    ok(!(await p.$('#imp-atrasado-l input[data-regresar]')), '…y no tiene la casilla para regresar');
    await p.context().close();
  } finally { await b.close(); }
  console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
