// API: «Cargar Excel» deja CADA CELDA con la última información de la base de ingreso (CDU; api/Personal.php importar, api/Requisitos.php).
// Pedido del usuario: «ajusta lo necesario para que al subir un archivo de ese estilo se actualicen cada una de las celdas con la última
// información, porque me parece que hay algunas inconsistencias». La revisión dice qué cambia de los requisitos de cada persona (antes →
// ahora, con el color de la caseta), qué color se queda en un renglón que no se carga, quién YA NO VIENE en el Excel (con su renglón
// sugerido: «Es la misma persona que…» liga su carnet viejo a ese renglón, tabla personal_alias) y la marca «no viene en la última base»
// (amarillo en la caseta), la misma persona con dos carnets dentro del Excel y el renglón sin carnet que se descarta aunque trae otros
// datos. Una empresa vacía en el Excel deja vacía la de antes; un nombre con los acentos descompuestos (NFD) se junta; cambiar el ID a
// mano se lleva sus requisitos y quitar a alguien los borra. Contra las dos plantas (tests/referencia/plantas.sh): ATC no cambia.
// Personas, carnets y fechas inventados.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
const CDU = 'http://localhost:8796/controlaccesos-cdu/api/index.php';
const ATC = 'http://localhost:8796/controlaccesos/api/index.php';
const D = '/tmp/ca_carga_ultima_prueba/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = (base, q) => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const get = async (api, accion, q = {}) => (await fetch(api + '?' + new URLSearchParams({ ...q, action: accion }), { headers: { Authorization: 'Bearer tok-admin' } })).json();
const post = async (api, accion, payload = {}) => (await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-admin' },
  body: JSON.stringify({ action: accion, payload }) })).json();
const [Y, M, DD] = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Mexico_City' }).format(new Date()).split('-').map(Number);
const dia = n => new Date(Date.UTC(Y, M - 1, DD + n)).toISOString().slice(0, 10);
const dmy = f => f.slice(8, 10) + '/' + f.slice(5, 7) + '/' + f.slice(0, 4);
fs.mkdirSync(D, { recursive: true });

/** La base de ingreso como la del cliente (una hoja «GE Y SUS CONTRATISTAS»): [carnet, imss, sua, nombre, empresa, conInduccion] */
function excel(ruta, filas, emerson = null) {
  fs.writeFileSync(D + 'filas.json', JSON.stringify(emerson ? { GE: filas, EMERSON: emerson } : { GE: filas }));
  execSync(`python3 - "${ruta}" "${D}filas.json" "${dia(-20)}" "${dia(170)}" <<'EOF'
import sys, json, datetime, openpyxl
ruta, filas, fecha, vig = sys.argv[1], json.load(open(sys.argv[2])), sys.argv[3], sys.argv[4]
f = lambda x: datetime.datetime.strptime(x, '%Y-%m-%d')
wb = openpyxl.Workbook(); ws = wb.active
for hoja, lista in filas.items():
    ws = ws if hoja == 'GE' else wb.create_sheet()
    ws.title = 'GE Y SUS CONTRATISTAS' if hoja == 'GE' else hoja
    for col, t in ((1, 'DATOS GENERALES'), (6, 'SALUD (EXAMENES MEDICOS)'), (8, 'INDUCCION INGRESO')): ws.cell(1, col, t)
    ws.append(['CARNET', 'N° IMSS', 'SUA OCTUBRE 2026', 'NOMBRE COMPLETO', 'EMPRESA', 'CERTIFICADO APROBADO', 'Antidoping', 'FECHA INDUCCION ', 'CALIFICACIÓN INDUCCIÓN', 'VIGENCIA DE INDUCCION'])
    for r in lista:
        ind = r[5] if len(r) > 5 else True
        ws.append(r[:5] + [f(fecha), f(fecha), f(fecha) if ind else None, 'APROBADO' if ind else None, f(vig) if ind else None])
wb.save(ruta)
EOF`);
}
const cargar = async (api, archivo, modo, extra = {}) => {
  const fd = new FormData();
  fd.append('action', 'PADRON_IMPORTAR'); fd.append('modo', modo);
  for (const [k, v] of Object.entries(extra)) fd.append(k, typeof v === 'string' ? v : JSON.stringify(v));
  fd.append('archivo', new Blob([fs.readFileSync(archivo)]), 'BASE_DE_INGRESO.xlsx');
  return (await fetch(api, { method: 'POST', headers: { Authorization: 'Bearer tok-admin' }, body: fd })).json();
};
const req = (base, clave) => { const t = sql(base, `SELECT datos FROM personal_requisitos WHERE clave='${clave}'`); return t ? JSON.parse(t) : null; };
const sinR = q => { if (!q) return q; const c = JSON.parse(JSON.stringify(q)); for (const k of ['me', 'ad']) if (c[k]) delete c[k].r; return c; };

const IMSS = '12-34-56-7890-1';
// El nombre con los acentos «descompuestos» (NFD), como lo dejan algunas computadoras: «AVENDAÑO» = N + tilde suelta
const NFD = 'OSCAR DANIEL AVENDAÑO RÍOS';
const v1 = [
  ['AVBA-0287', IMSS, '', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO'],     // sin SUA: rojo
  ['AVBA-0288', IMSS, 'OK', 'LUCIA FERNANDA OCHOA MIRELES', 'MONTAJES DEL GOLFO', false],  // sin inducción: amarillo
  ['AVBA-0290', IMSS, 'OK', 'NORMA ISELA TREVIÑO GARZA', 'SERVICIOS DEL BAJIO'],
  ['AVBA-0291', IMSS, 'OK', 'TEODORO SAUCEDO IBARRA', 'SERVICIOS DEL NORTE'],
  ['NO', '', '', 'MARTA ELENA QUIROZ SALAS', 'RECUBRIMIENTOS DEL SUR'],                    // sin carnet: ID del sistema 10001
  ['AVBA-0292', IMSS, 'OK', 'JULIAN ANDRES BECERRA OLVERA', 'MONTAJES DEL GOLFO'],     // todo en orden: verde…
  ['AVBA-0295', '', '', 'JULIAN ANDRES BECERRA OLVERA', 'MONTAJES DEL GOLFO'],             // …y la misma persona con otro carnet
  ['AVBA-0293', IMSS, 'OK', NFD, 'MONTAJES DEL GOLFO']
];
const v2 = [
  ['AVBA-0287', IMSS, 'OK', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO'],   // ya trae su SUA: verde
  ['AVBA-0288', IMSS, 'OK', 'PAULINA ROSALES ESCAMILLA', 'MONTAJES DEL GOLFO'],          // OTRA persona en ese carnet: no se carga
  ['AVBA-0290', IMSS, 'OK', 'NORMA ISELA TREVIÑO GARZA', ''],                           // la empresa vacía: queda vacía
  ['AVBA-0291', IMSS, 'OK', 'TEODORO SAUCEDO IBARRA', 'SERVICIOS DEL NORTE'],
  ['AVBA-4001', IMSS, 'OK', 'MARTA QUIROZ SALAS', 'RECUBRIMIENTOS DEL SUR'],             // la del 10001, ahora con carnet y el nombre corto
  ['AVBA-0292', '', '', '', ''],                                                        // el cliente vació el renglón
  ['AVBA-0295', IMSS, 'OK', 'JULIAN ANDRES BECERRA OLVERA', 'MONTAJES DEL GOLFO'],      // la del 0292 con otro carnet
  ['AVBA-0293', IMSS, 'OK', NFD, 'MONTAJES DEL GOLFO'],
  ['NO', '', '', 'TEODORO SAUCEDO IBARRA', 'AVBA'],                                      // sin carnet, otra empresa: se descarta y se dice
  ['AVBA-0296', IMSS, 'OK', 'GERARDO MONTALVO TREJO', 'MONTAJES DEL GOLFO'],             // la misma persona con dos carnets…
  ['AVBA-0297', '', '', 'GERARDO MONTALVO TREJO', 'MONTAJES DEL GOLFO']                  // …y con otros datos
];

// ══ CDU ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
excel(D + 'v1.xlsx', v1);
let r = await cargar(CDU, D + 'v1.xlsx', 'aplicar');
ok(r.status === 'success' && r.aplicado, 'CDU: la primera base de ingreso se carga: ' + r.message);
ok(sql('ca_prueba_cdu', "SELECT nombre FROM personal WHERE clave='293'") === 'OSCAR DANIEL AVENDAÑO RIOS',
   'los acentos descompuestos (NFD) se juntan al leer la celda: «OSCAR DANIEL AVENDAÑO RIOS» (no «AVENDAN O RI OS»)');
ok(sql('ca_prueba_cdu', "SELECT codigo FROM personal WHERE nombre='MARTA ELENA QUIROZ SALAS'") === '10001', 'sin carnet: el ID del sistema 10001');
// …una base cargada con el nombre mal (antes del arreglo): la siguiente carga lo corrige como corrección del nombre (IDs fijos)
sql('ca_prueba_cdu', "UPDATE personal SET nombre='OSCAR DANIEL AVENDAN O RI OS' WHERE clave='293'");

excel(D + 'v2.xlsx', v2);
r = await cargar(CDU, D + 'v2.xlsx', 'revisar');
ok(r.status === 'success' && r.cuenta && r.cuenta.requisitos >= 1 && r.requisitos.cambian_visibles === r.cuenta.requisitos,
   'la revisión cuenta a quien cambia en sus requisitos aunque su nombre y empresa sean iguales (' + JSON.stringify(r.cuenta) + ')');
const c287 = (r.req_cambios || []).find(x => x.codigo === '00287');
ok(c287 && c287.carnet === 'AVBA-0287' && c287.antes === 'rojo' && c287.ahora === 'verde' && c287.que.includes('SUA: (vacío) → al corriente'),
   '…y dice qué cambia, en palabras, y el color de la caseta: ' + JSON.stringify(c287 && [c287.antes, c287.ahora, c287.que]));
ok((r.requisitos.transiciones || {})['rojo>verde'] >= 1, '…y cuántos cambian de color (rojo>verde: ' + JSON.stringify(r.requisitos.transiciones) + ')');
const p288 = (r.problemas || []).find(x => x.misma && x.misma.c === '288');
ok(p288 && p288.req && p288.req.hoy === 'amarillo' && /SIN INDUCCIÓN/.test(p288.req.hoy_por) && p288.req.excel === 'verde' && p288.req.cambia === true,
   'el renglón que no se carga (otra persona en el carnet AVBA-0288) dice que su color se queda AMARILLO y el Excel lo trae en VERDE: ' + JSON.stringify(p288 && p288.req));
const ya = r.ya_no_vienen || [];
const y10001 = ya.find(y => y.c === '10001'), y292 = ya.find(y => y.c === '292');
ok(ya.length === 2 && y10001 && y292 && r.no_vienen && r.no_vienen.total === 2,
   'YA NO VIENEN: el 10001 (su renglón trae otro carnet y el nombre corto) y el AVBA-0292 (el cliente vació su renglón): ' + ya.map(y => y.carnet).join(', '));
ok(y10001 && y10001.parece.length === 1 && y10001.parece[0].carnet === 'AVBA-4001' && y10001.parece[0].misma.de === '4001' &&
   y292 && y292.parece.length === 1 && y292.parece[0].carnet === 'AVBA-0295' && y292.color === 'verde' && y292.queda === 'amarillo' && y292.parece[0].color === 'verde',
   '…cada uno con su renglón sugerido («Es la misma persona que…») y los colores: 0292 VERDE en la caseta y AMARILLO con la marca «no viene»; su renglón 0295, VERDE');
ok(r.no_vienen.se_marcan === true && r.no_vienen.completa === true && r.no_vienen.limite === 10 && r.no_vienen.por_marcar === 2,
   'son pocos (≤ 10) y el archivo es la base completa: se marcarían solos «no viene en la última base» (' + JSON.stringify(r.no_vienen) + ')');
const dos = (r.dos_carnets || []).find(g => g.nombre === 'GERARDO MONTALVO TREJO');
ok(dos && dos.distintos && dos.carnets.map(c => c.carnet).join(',') === 'AVBA-0296,AVBA-0297' && dos.carnets[0].color === 'verde' && dos.carnets[1].color === 'rojo',
   'la MISMA PERSONA con dos carnets dentro del Excel, con el color de cada renglón: ' + JSON.stringify(dos && dos.carnets.map(c => [c.carnet, c.color])));
const ign = (r.renglones_ignorados || [])[0];
ok(ign && ign.nombre === 'TEODORO SAUCEDO IBARRA' && ign.empresa === 'AVBA' && ign.otra_empresa && ign.con === 'AVBA-0291',
   'el renglón sin carnet que se descarta como repetido aunque trae OTRA empresa (AVBA) se dice: ' + JSON.stringify(ign));
const cam290 = (r.cambios || []).find(x => x.codigo === '00290');
ok(cam290 && /Empresa: SERVICIOS DEL BAJIO → \(vacío\)/.test(cam290.que), 'la empresa vacía en el Excel cuenta como cambio: ' + (cam290 && cam290.que));
const cam293 = (r.cambios || []).find(x => x.codigo === '00293');
ok(cam293 && /Nombre: OSCAR DANIEL AVENDAN O RI OS → OSCAR DANIEL AVENDAÑO RIOS/.test(cam293.que), 'el nombre que había quedado con los acentos sueltos se corrige: ' + (cam293 && cam293.que));

// Aplicar aprobando que el 10001 es la misma persona que el renglón de AVBA-4001 (el 0292 no: se marca «no viene»)
r = await cargar(CDU, D + 'v2.xlsx', 'aplicar', { misma_que: [y10001.parece[0].misma] });
ok(r.status === 'success' && r.aplicado && /1 carnet ligado tomó los datos de su renglón \(1 liga nueva\)/.test(r.message) &&
   /1 persona ya no viene en la base de ingreso: la caseta lo avisa en amarillo/.test(r.message) && /les cambian sus requisitos/.test(r.message),
   'al cargar, el mensaje lo dice: ' + r.message);
let cg = await get(CDU, 'PADRON_CARGAS');
const col = ((cg.cargas || [])[0] || {}).resumen || {};
ok((col.colores || []).some(x => x.carnet === 'AVBA-0287' && x.antes === 'rojo' && x.ahora === 'verde') && col.colores_total === (col.colores || []).length,
   '(revisión) el historial de la carga dice quién cambió de color en la caseta: ' + JSON.stringify(col.colores));
ok(sql('ca_prueba_cdu', "SELECT CONCAT_WS('|', clave, de_clave, nombre, nombre_de, vigente) FROM personal_alias") === '10001|4001|MARTA ELENA QUIROZ SALAS|MARTA QUIROZ SALAS|1',
   'la liga queda guardada (personal_alias: el carnet viejo, su renglón y los dos nombres aprobados)');
ok(sql('ca_prueba_cdu', "SELECT CONCAT_WS('|', codigo, nombre, empresa) FROM personal WHERE clave='10001'") === '10001|MARTA ELENA QUIROZ SALAS|RECUBRIMIENTOS DEL SUR' &&
   JSON.stringify(sinR(req('ca_prueba_cdu', '10001'))) === JSON.stringify(sinR(req('ca_prueba_cdu', '4001'))),
   '…y el 10001 conserva su ID y su nombre y toma los requisitos de su renglón (los mismos del AVBA-4001)');
const q292 = req('ca_prueba_cdu', '292');
ok(q292 && /^\d{4}-\d{2}-\d{2}$/.test(q292.nv || ''), 'a quien ya no viene (0292) se le marca «no viene» (nv: ' + (q292 && q292.nv) + ')');
let per = await get(CDU, 'ACCESOS_PERSONA', { id: '292' });
const nvEst = ((per.requisitos || {}).estado || []).find(e => e[0] === 'nv');
ok(nvEst && nvEst[1] === 'mal' && /^NO VIENE EN LA ÚLTIMA BASE DE INGRESO \(desde el /.test(nvEst[2]), '«Buscar persona» lo dice en amarillo: ' + (nvEst && nvEst[2]));
ok(sql('ca_prueba_cdu', "SELECT empresa FROM personal WHERE clave='290'") === '', 'la empresa vacía en el Excel dejó vacía la de antes (la última información)');
ok(sql('ca_prueba_cdu', "SELECT nombre FROM personal WHERE clave='293'") === 'OSCAR DANIEL AVENDAÑO RIOS', 'el nombre con los acentos se corrigió');
ok(sql('ca_prueba_cdu', "SELECT nombre FROM personal WHERE clave='288'") === 'LUCIA FERNANDA OCHOA MIRELES' && !req('ca_prueba_cdu', '288').in,
   'el renglón detenido no cambió nada (ni el nombre ni los requisitos del AVBA-0288)');

// La siguiente carga: la liga se usa sola (también sin volver a aprobarla) y nadie más «ya no viene»
r = await cargar(CDU, D + 'v2.xlsx', 'revisar');
const lig = (r.ligados || [])[0];
ok(r.ligados && r.ligados.length === 1 && lig.c === '10001' && lig.nueva === false && lig.con.carnet === 'AVBA-4001' && r.cuenta.ligados === 1,
   'la siguiente revisión: el 10001 sigue ligado al renglón de AVBA-4001 (sin volver a aprobarlo)');
ok((r.ya_no_vienen || []).length === 1 && r.ya_no_vienen[0].c === '292' && r.ya_no_vienen[0].marcado === q292.nv && r.no_vienen.por_marcar === 0,
   '…y el 0292 sigue «ya no viene», ya marcado (no se vuelve a marcar)');
ok(r.requisitos.cambian === 0 && r.cuenta.requisitos === 0, '…y el mismo archivo otra vez: nada cambia en los requisitos');
// La copia de Drive (solo_seguro) nunca aprueba una liga sola
r = await cargar(CDU, D + 'v2.xlsx', 'aplicar', { solo_seguro: 1, misma_que: [r.ya_no_vienen[0].parece[0].misma] });
ok(r.status === 'success' && sql('ca_prueba_cdu', "SELECT COUNT(*) FROM personal_alias WHERE clave='292'") === '0', 'la copia automática de Drive no aprueba una liga');
// Quitar la liga: el 10001 vuelve a «ya no viene»
r = await cargar(CDU, D + 'v2.xlsx', 'revisar', { quitar_liga: ['10001'] });
ok(!r.ligados && (r.ya_no_vienen || []).some(y => y.c === '10001' && y.se_quita), 'quitar la liga (revisión): el 10001 vuelve a «ya no viene», con su sugerencia');
r = await cargar(CDU, D + 'v2.xlsx', 'aplicar', { quitar_liga: ['10001'] });
ok(sql('ca_prueba_cdu', "SELECT CONCAT_WS('|', vigente IS NULL, quitado IS NOT NULL) FROM personal_alias WHERE clave='10001'") === '1|1' && /Se quitó 1 liga/.test(r.message),
   '…al cargar se quita (queda en el historial): ' + r.message);
// Volver a venir quita la marca sola
excel(D + 'v3.xlsx', v2.map(f => f[0] === 'AVBA-0292' ? ['AVBA-0292', IMSS, 'OK', 'JULIAN ANDRES BECERRA OLVERA', 'MONTAJES DEL GOLFO'] : f));
r = await cargar(CDU, D + 'v3.xlsx', 'revisar');
const c292 = (r.req_cambios || []).find(x => x.codigo === '00292');
ok(c292 && c292.que.includes('Vuelve a venir en la base de ingreso'), 'cuando vuelve a venir, la revisión lo dice: ' + JSON.stringify(c292 && c292.que));
r = await cargar(CDU, D + 'v3.xlsx', 'aplicar', { quitar_liga: [] });
ok(!req('ca_prueba_cdu', '292').nv, '…y al cargar se le quita la marca «no viene»');

// Muchos que ya no vienen (un archivo con una parte de la base): no se marcan solos; Administración lo puede pedir
excel(D + 'parcial.xlsx', [['AVBA-0287', IMSS, 'OK', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO']]);
for (let k = 500; k < 512; k++) sql('ca_prueba_cdu', `INSERT INTO personal (clave, codigo, nombre, empresa, cargo, creado, actualizado) VALUES ('${k}', '00${k}', 'PERSONA INVENTADA ${k}', 'MONTAJES DEL GOLFO', '', NOW(), NOW())`
  + `; INSERT INTO personal_requisitos (clave, codigo, datos, huella, actualizado) VALUES ('${k}', '00${k}', '{\\"k\\":[\\"in\\"]}', 'x', NOW())`);
r = await cargar(CDU, D + 'parcial.xlsx', 'revisar');
ok(r.no_vienen && r.no_vienen.total > 10 && r.no_vienen.se_marcan === false && r.no_vienen.puede_pedir === true,
   'con más de los que se marcan solos (' + (r.no_vienen && r.no_vienen.total) + ' > ' + (r.no_vienen && r.no_vienen.limite) + '): no se marcan y Administración lo puede pedir');
r = await cargar(CDU, D + 'parcial.xlsx', 'revisar', { marcar_no_vienen: '1' });
ok(r.no_vienen.se_marcan === true && r.no_vienen.pedido === true, '…con la casilla, sí');

// (revisión) Un Excel al que le falta una HOJA que traía la última base no es la base completa: su gente no se marca «no viene»
for (let k = 500; k < 512; k++) sql('ca_prueba_cdu', `DELETE FROM personal WHERE clave='${k}'; DELETE FROM personal_requisitos WHERE clave='${k}'`);
const v3 = v2.map(f => f[0] === 'AVBA-0292' ? ['AVBA-0292', IMSS, 'OK', 'JULIAN ANDRES BECERRA OLVERA', 'MONTAJES DEL GOLFO'] : f);
const EM = [['AVBA-1001', IMSS, 'OK', 'ROGELIO ANTONIO CAVAZOS LUNA', 'EMERSON'], ['AVBA-1002', IMSS, 'OK', 'DIANA PATRICIA ESQUIVEL MORA', 'EMERSON']];
excel(D + 'hojas2.xlsx', v3, EM);
r = await cargar(CDU, D + 'hojas2.xlsx', 'aplicar', { quitar_liga: [] });
ok(r.status === 'success' && (r.hojas || []).filter(h => h.leida).length === 2 && !r.hojas_faltan &&
   sql('ca_prueba_cdu', "SELECT REPLACE(valor, '\\n', ' + ') FROM ca_ajustes WHERE clave='ingreso_hojas'") === 'GE Y SUS CONTRATISTAS + EMERSON',
   'la base de ingreso con dos hojas (GE y EMERSON) se carga y se anotan sus hojas: ' + sql('ca_prueba_cdu', "SELECT REPLACE(valor, '\n', ' + ') FROM ca_ajustes WHERE clave='ingreso_hojas'"));
excel(D + 'sin_emerson.xlsx', v3);
r = await cargar(CDU, D + 'sin_emerson.xlsx', 'revisar');
ok(r.status === 'success' && JSON.stringify(r.hojas_faltan) === '["EMERSON"]' && r.no_vienen && ['1001', '1002'].every(c => (r.ya_no_vienen || []).some(y => y.c === c)) && r.no_vienen.completa === false &&
   r.no_vienen.se_marcan === false && r.no_vienen.puede_pedir === false && /no trae la hoja «EMERSON», que traía la última base que se cargó/.test(r.no_vienen.motivo),
   'el mismo Excel sin la hoja EMERSON: lo dice (hojas_faltan) y no es la base completa: nadie se marca solo ni se ofrece la casilla (' + JSON.stringify(r.no_vienen) + ')');
r = await cargar(CDU, D + 'sin_emerson.xlsx', 'revisar', { marcar_no_vienen: '1' });
ok(r.no_vienen.se_marcan === false, '…ni pidiéndolo con la casilla');
r = await cargar(CDU, D + 'sin_emerson.xlsx', 'aplicar', { solo_seguro: 1 });
ok(r.status === 'success' && !(req('ca_prueba_cdu', '1001') || {}).nv && !(req('ca_prueba_cdu', '1002') || {}).nv &&
   sql('ca_prueba_cdu', "SELECT REPLACE(valor, '\\n', ' + ') FROM ca_ajustes WHERE clave='ingreso_hojas'") === 'GE Y SUS CONTRATISTAS + EMERSON',
   'la copia de Drive con ese archivo no marca «no viene» a la gente de EMERSON y sigue esperando su hoja');
r = await cargar(CDU, D + 'sin_emerson.xlsx', 'revisar');
ok(JSON.stringify(r.hojas_faltan) === '["EMERSON"]' && r.no_vienen.se_marcan === false, '…así la siguiente copia sin esa hoja tampoco los marca');

// Cambiar el ID a mano se lleva sus requisitos; quitar a la persona los borra
const id291 = sql('ca_prueba_cdu', "SELECT id FROM personal WHERE clave='291'");
const q291 = req('ca_prueba_cdu', '291');
r = await post(CDU, 'PADRON_GUARDAR', { id: +id291, codigo: '00299', nombre: 'TEODORO SAUCEDO IBARRA', empresa: 'SERVICIOS DEL NORTE', cargo: '' });
ok(r.status === 'success' && !req('ca_prueba_cdu', '291') && JSON.stringify(req('ca_prueba_cdu', '299')) === JSON.stringify(q291),
   'cambiar el ID a mano (00291 → 00299) se lleva sus requisitos (antes se quedaban en el ID de antes y la caseta ya no le revisaba nada)');
r = await post(CDU, 'PADRON_ELIMINAR', { id: +id291 });
ok(r.status === 'success' && !req('ca_prueba_cdu', '299'), 'quitar a la persona de la base borra sus requisitos');

// ══ ATC: como siempre ═══════════════════════════════════════════════════════════════════════════════════════════════════════
const atc = f => f.map(x => [x[0] === 'NO' ? '' : x[0].replace('AVBA-', '0'), ...x.slice(1)]);
excel(D + 'a1.xlsx', atc(v1.filter(x => x[0] !== 'NO')));
r = await cargar(ATC, D + 'a1.xlsx', 'aplicar');
ok(r.status === 'success', 'ATC: se carga: ' + r.message);
excel(D + 'a2.xlsx', atc(v2.filter(x => x[0] !== 'NO' && x[3] !== '')));
r = await cargar(ATC, D + 'a2.xlsx', 'revisar');
ok(r.status === 'success' && !('req_cambios' in r) && !('ya_no_vienen' in r) && !('no_vienen' in r) && !('dos_carnets' in r) && r.cuenta.requisitos === undefined,
   'ATC: la revisión no trae nada de lo nuevo (ni requisitos que cambian, ni «ya no vienen», ni dos carnets)');
r = await cargar(ATC, D + 'a2.xlsx', 'aplicar');
ok(sql('ca_prueba', "SELECT empresa FROM personal WHERE clave='290'") === 'SERVICIOS DEL BAJIO', 'ATC: una empresa vacía en el Excel no borra la de antes (como siempre)');
ok(sql('ca_prueba', "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='ca_prueba' AND table_name='personal_alias'") === '0', 'ATC: no se crea la tabla de las ligas');

console.log(fallas ? `\n${fallas} falla(s)` : '\nTodo bien');
process.exit(fallas ? 1 : 0);
