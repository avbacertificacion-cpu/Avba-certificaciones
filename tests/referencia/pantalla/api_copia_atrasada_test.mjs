// API: una copia ATRASADA del Excel no regresa lo más nuevo (CDU; cuidado 48; api/HistorialCeldas.php, Personal::importar).
// Pedido del usuario (19/12/2026): «yo subí la base o el Excel actualizado, pero la otra persona no tiene esas actualizaciones. ¿Qué
// podríamos hacer para que, aunque él siga trabajando en su misma base, intente subir y sí le deje… pero no borre las actualizaciones que
// ya tenemos?». Dos cuentas (Administración y la planta) con copias distintas del mismo Excel: cada carga suma lo de cada quien. Un valor
// que ya se había tenido (el SUA que vuelve a estar al corriente) sí se carga; Administración puede pedir que una persona tome lo del
// Excel («regresar»); «Sustituir toda la base» sólo lo avisa; ATC no cambia; y el historial se puede sembrar con una copia vieja
// (api/sembrar_historial.php). Contra las dos plantas (tests/referencia/plantas.sh). Personas, carnets y fechas inventados.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
const CDU = 'http://localhost:8796/controlaccesos-cdu/api/index.php';
const ATC = 'http://localhost:8796/controlaccesos/api/index.php';
const D = '/tmp/ca_copia_atrasada_prueba/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = (base, q) => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const [Y, M, DD] = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Mexico_City' }).format(new Date()).split('-').map(Number);
const dia = n => new Date(Date.UTC(Y, M - 1, DD + n)).toISOString().slice(0, 10);
fs.mkdirSync(D, { recursive: true });

/** La base de ingreso (una hoja): [carnet, sua, nombre, empresa, alturas (fecha o '')] */
function excel(ruta, filas) {
  fs.writeFileSync(D + 'filas.json', JSON.stringify(filas));
  execSync(`python3 - "${ruta}" "${D}filas.json" "${dia(-20)}" "${dia(170)}" <<'EOF'
import sys, json, datetime, openpyxl
ruta, filas, fecha, vig = sys.argv[1], json.load(open(sys.argv[2])), sys.argv[3], sys.argv[4]
f = lambda x: datetime.datetime.strptime(x, '%Y-%m-%d')
wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'GE Y SUS CONTRATISTAS'
for col, t in ((1, 'DATOS GENERALES'), (6, 'SALUD (EXAMENES MEDICOS)'), (8, 'INDUCCION INGRESO'), (11, 'ALTURAS')): ws.cell(1, col, t)
ws.append(['CARNET', 'N° IMSS', 'SUA OCTUBRE 2026', 'NOMBRE COMPLETO', 'EMPRESA', 'CERTIFICADO APROBADO', 'Antidoping', 'FECHA INDUCCION ',
           'CALIFICACIÓN INDUCCIÓN', 'VIGENCIA DE INDUCCION', 'DC-3 TRABAJOS EN ALTURAS', 'VIGENCIA'])
for r in filas:
    alt = f(r[4]) if r[4] else None
    altv = (f(r[4]) + datetime.timedelta(days=365)) if r[4] else None
    ws.append([r[0], '12-34-56-7890-1', r[1], r[2], r[3], f(fecha), f(fecha), f(fecha), 'APROBADO', f(vig), alt, altv])
wb.save(ruta)
EOF`);
}
const cargar = async (api, tok, archivo, modo, extra = {}) => {
  const fd = new FormData();
  fd.append('action', 'PADRON_IMPORTAR'); fd.append('modo', modo);
  for (const [k, v] of Object.entries(extra)) fd.append(k, typeof v === 'string' ? v : JSON.stringify(v));
  fd.append('archivo', new Blob([fs.readFileSync(archivo)]), 'BASE_DE_INGRESO.xlsx');
  return (await fetch(api, { method: 'POST', headers: { Authorization: 'Bearer ' + tok }, body: fd })).json();
};
const req = clave => { const t = sql('ca_prueba_cdu', `SELECT datos FROM personal_requisitos WHERE clave='${clave}'`); return t ? JSON.parse(t) : null; };
const sua = clave => (req(clave)?.su || {}).e || '';
const alturas = clave => ((req(clave)?.cu || []).find(c => /ALTURAS/.test(c[0])) || [])[2] || '';
const empresa = clave => sql('ca_prueba_cdu', `SELECT empresa FROM personal WHERE clave='${clave}'`);
const nv = clave => req(clave)?.nv || '';
const A = 'tok-admin', P = 'tok-planta';

// v0: la base de la mañana (la carga Administración)
const v0 = [
  ['AVBA-0287', '', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO', ''],    // sin SUA: rojo
  ['AVBA-0288', 'OK', 'LUCIA FERNANDA OCHOA MIRELES', 'MONTAJES DEL GOLFO', ''],
  ['AVBA-0290', 'OK', 'NORMA ISELA TREVIÑO GARZA', 'SERVICIOS DEL BAJIO', '']
];
// la copia de la planta: a 0287 ya le llegó su SUA y entra alguien nuevo (0291)
const vP = [
  ['AVBA-0287', 'OK', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO', ''],
  ['AVBA-0288', 'OK', 'LUCIA FERNANDA OCHOA MIRELES', 'MONTAJES DEL GOLFO', ''],
  ['AVBA-0290', 'OK', 'NORMA ISELA TREVIÑO GARZA', 'SERVICIOS DEL BAJIO', ''],
  ['AVBA-0291', 'OK', 'TEODORO SAUCEDO IBARRA', 'SERVICIOS DEL NORTE', '']
];
// la copia de Administración (de la mañana, sin lo de la planta): el DC-3 de alturas de 0288 y la empresa nueva de 0290
const vA = [
  ['AVBA-0287', '', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO', ''],
  ['AVBA-0288', 'OK', 'LUCIA FERNANDA OCHOA MIRELES', 'MONTAJES DEL GOLFO', dia(-30)],
  ['AVBA-0290', 'OK', 'NORMA ISELA TREVIÑO GARZA', 'SERVICIOS INTEGRALES DEL BAJIO', '']
];

// ══ CDU ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
excel(D + 'v0.xlsx', v0); excel(D + 'vP.xlsx', vP); excel(D + 'vA.xlsx', vA);
let r = await cargar(CDU, A, D + 'v0.xlsx', 'aplicar');
ok(r.aplicado, 'CDU: Administración carga la base de la mañana: ' + r.message);
ok(!r.atrasado, '…la primera carga no está atrasada en nada');
ok(Number(sql('ca_prueba_cdu', "SELECT COUNT(*) FROM personal_celdas WHERE hasta IS NULL AND campo='@base'")) === 3, '…el historial anota que entraron 3 personas');
r = await cargar(CDU, P, D + 'vP.xlsx', 'aplicar');
ok(r.aplicado && !r.atrasado, 'la planta carga su copia (SUA de 0287 y una persona nueva): ' + r.message);
ok(sua('287') === 'ok' && empresa('291') === 'SERVICIOS DEL NORTE', '…0287 ya trae su SUA y 0291 entró');

// Administración sube SU copia de la mañana (no trae lo de la planta)
r = await cargar(CDU, A, D + 'vA.xlsx', 'revisar');
ok(r.atrasado && r.atrasado.personas === 1 && r.atrasado.celdas === 1, 'la revisión dice que el Excel está atrasado en 1 celda de 1 persona: ' + JSON.stringify(r.atrasado && { c: r.atrasado.celdas, p: r.atrasado.personas }));
const l287 = (r.atrasado?.lista || []).find(x => x.carnet === 'AVBA-0287');
ok(l287 && l287.por === 'ADMINISTRADOR DE PLANTA' && l287.que.some(t => /SUA/.test(t)), '…0287: se queda su SUA, lo cargó la planta: ' + JSON.stringify(l287?.que));
ok((r.atrasado?.se_quedan_base || []).some(x => x.carnet === 'AVBA-0291'), '…0291 (lo agregó la planta) no viene en este Excel: se queda sin «no viene»');
ok(r.atrasado?.puede_regresar === true, '…Administración puede pedir que tome lo del Excel («regresar»)');
ok((r.atrasado?.cargas || []).some(c => c.por === 'ADMINISTRADOR DE PLANTA'), '…dice qué carga no conoce este Excel (la de la planta)');
r = await cargar(CDU, A, D + 'vA.xlsx', 'aplicar');
ok(r.aplicado && /atrasado en 1 celda de 1 persona/.test(r.message), 'se carga y el mensaje lo dice: ' + r.message);
ok(sua('287') === 'ok', '…0287 sigue con su SUA (no regresó a rojo)');
ok(alturas('288') === dia(-30), '…0288 ya tiene el DC-3 de alturas (lo nuevo de Administración sí se carga)');
ok(empresa('290') === 'SERVICIOS INTEGRALES DEL BAJIO', '…0290 con su empresa nueva');
ok(nv('291') === '' && empresa('291') === 'SERVICIOS DEL NORTE', '…0291 sigue en la base, sin la marca «no viene»');
const hist = JSON.parse(sql('ca_prueba_cdu', "SELECT resumen FROM personal_cargas ORDER BY id DESC LIMIT 1"));
ok(hist.atrasado === 1 && hist.atrasado_personas === 1, '«Últimas cargas de la base» lo anota (atrasado: 1 celda, 1 persona)');

// La planta vuelve a subir SU copia (no trae lo de Administración): no regresa el DC-3 ni la empresa
r = await cargar(CDU, P, D + 'vP.xlsx', 'revisar');
ok(r.atrasado && r.atrasado.personas === 2 && r.atrasado.puede_regresar === false, 'la planta sube su copia: atrasada en 2 personas (y no puede «regresar»): ' + JSON.stringify(r.atrasado?.lista?.map(x => x.carnet + ' ' + x.que.join(' / '))));
r = await cargar(CDU, P, D + 'vP.xlsx', 'aplicar', { regresar: ['290'] });
ok(r.aplicado && alturas('288') === dia(-30) && empresa('290') === 'SERVICIOS INTEGRALES DEL BAJIO', '…se carga y se queda lo de Administración (su «regresar» no cuenta: no es Administración)');

// Un cambio de verdad a un valor que ya se había tenido: 0287 pierde su SUA y días después vuelve a tenerlo
const actual = [
  ['AVBA-0287', 'OK', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO', ''],
  ['AVBA-0288', 'OK', 'LUCIA FERNANDA OCHOA MIRELES', 'MONTAJES DEL GOLFO', dia(-30)],
  ['AVBA-0290', 'OK', 'NORMA ISELA TREVIÑO GARZA', 'SERVICIOS INTEGRALES DEL BAJIO', ''],
  ['AVBA-0291', 'OK', 'TEODORO SAUCEDO IBARRA', 'SERVICIOS DEL NORTE', '']
];
const baja = actual.map(x => x[0] === 'AVBA-0287' ? [x[0], '', x[2], x[3], x[4]] : x);
excel(D + 'baja.xlsx', baja); excel(D + 'actual.xlsx', actual);
r = await cargar(CDU, A, D + 'baja.xlsx', 'aplicar');
ok(r.aplicado && !r.atrasado && sua('287') === '', 'la base al día con 0287 sin SUA: se carga (no es una copia atrasada)');
r = await cargar(CDU, A, D + 'actual.xlsx', 'aplicar');
ok(r.aplicado && !r.atrasado && sua('287') === 'ok', '…y al volver a tener su SUA también (un valor que ya se había tenido)');

// «Regresar» de Administración: la planta cambia la empresa de 0290 y Administración sube su copia (sin ese cambio)
const vP2 = actual.map(x => x[0] === 'AVBA-0290' ? [x[0], x[1], x[2], 'SERVICIOS DEL NORESTE', x[4]] : x);
excel(D + 'vP2.xlsx', vP2);
r = await cargar(CDU, P, D + 'vP2.xlsx', 'aplicar');
ok(r.aplicado && !r.atrasado && empresa('290') === 'SERVICIOS DEL NORESTE', 'la planta cambia la empresa de 0290 (con la base al día)');
r = await cargar(CDU, A, D + 'actual.xlsx', 'revisar');
const a290 = (r.atrasado?.lista || []).find(x => x.carnet === 'AVBA-0290');
ok(a290 && a290.regresar === false && a290.que.some(t => /Empresa/.test(t)), 'Administración sube su copia: atrasada en la empresa de 0290: ' + JSON.stringify(a290?.que));
r = await cargar(CDU, A, D + 'actual.xlsx', 'revisar', { regresar: ['290'] });
ok((r.atrasado?.lista || []).find(x => x.carnet === 'AVBA-0290')?.regresar === true && r.atrasado.regresan === 1, '…con «regresar» la revisión lo marca');
// «Sustituir toda la base»: el Excel manda; el resumen avisa que es una copia atrasada
r = await cargar(CDU, A, D + 'actual.xlsx', 'revisar', { sustituir: '1' });
ok((r.sustituir?.avisos || []).some(a => a.t === 'atrasado'), '«Sustituir» avisa: ' + ((r.sustituir?.avisos || []).find(a => a.t === 'atrasado')?.x || ''));
r = await cargar(CDU, A, D + 'actual.xlsx', 'aplicar', { regresar: ['290'] });
ok(r.aplicado && empresa('290') === 'SERVICIOS INTEGRALES DEL BAJIO', '…y al cargar con «regresar», 0290 toma lo del Excel');

// Sembrar el historial con una copia vieja (para lo que se cargó antes de que existiera)
sql('ca_prueba_cdu', 'DELETE FROM personal_celdas');
r = await cargar(CDU, A, D + 'vA.xlsx', 'revisar');
ok(!r.atrasado, 'sin historial, una copia vieja no se reconoce como atrasada (como antes)');
const salida = execSync(`php /tmp/ca-plantas/controlaccesos-cdu/api/sembrar_historial.php ${D}vA.xlsx "ADMINISTRADOR DE PLANTA"`).toString();
const sem = JSON.parse(salida);
ok(sem.status === 'ok' && sem.sembrado.celdas > 0, 'sembrar_historial.php con esa copia: ' + JSON.stringify(sem.sembrado));
r = await cargar(CDU, A, D + 'vA.xlsx', 'revisar');
ok(r.atrasado && r.atrasado.personas >= 1, '…después, esa copia sí sale atrasada: ' + JSON.stringify(r.atrasado?.lista?.map(x => x.carnet)));
let web = await fetch('http://localhost:8796/controlaccesos-cdu/api/sembrar_historial.php');
ok(web.status === 404, 'sembrar_historial.php no se abre desde internet (404)');

// ══ ATC: sin historial ══════════════════════════════════════════════════════════════════════════════════════════════════
fs.writeFileSync(D + 'atc.csv', 'ID,NOMBRE,EMPRESA\n00287,RAMIRO ESTEBAN VILLARREAL DUARTE,MONTAJES DEL GOLFO\n');
const fd = new FormData(); fd.append('action', 'PADRON_IMPORTAR'); fd.append('modo', 'aplicar');
fd.append('archivo', new Blob([fs.readFileSync(D + 'atc.csv')]), 'base.csv');
r = await (await fetch(ATC, { method: 'POST', headers: { Authorization: 'Bearer tok-admin' }, body: fd })).json();
ok(r.aplicado && !r.atrasado, 'ATC: carga como siempre, sin «atrasado»');
ok(sql('ca_prueba', "SHOW TABLES LIKE 'personal_celdas'") === '', 'ATC: no crea la tabla del historial');

console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTodo bien');
process.exit(fallas ? 1 : 0);
