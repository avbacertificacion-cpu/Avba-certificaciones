// API: «Reemplazar la base con este Excel» (CDU, sólo Administración AVBA; cuidado 29). Pedido del usuario, después de cargar una hoja
// ordenada: «se me ocurre hacer una sustitución completa de la información por esta nueva base, sin perder registros y todo, solo la
// información». Quien está en la base y no viene en el Excel sale de la base (su renglón y sus requisitos); sus entradas y salidas, su
// fotografía, sus permisos y su veto se quedan. Quien no venía en la base de ingreso (agregado a mano) se queda salvo que se marque. Quien
// está con un carnet que el Excel no trae y viene con otro, pasa a ese carnet con lo suyo. Contra las dos plantas (tests/referencia/
// plantas.sh): en ATC, la planta y el auxiliar no existe. Personas inventadas.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
const RAIZ = 'http://localhost:8796/';
const CDU = RAIZ + 'controlaccesos-cdu/api/index.php';
const ATC = RAIZ + 'controlaccesos/api/index.php';
const D = '/tmp/ca_reemplazar_prueba/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const get = async (api, accion, tok, q = {}) => {
  const r = await fetch(api + '?' + new URLSearchParams({ ...q, action: accion }), { headers: { Authorization: 'Bearer ' + tok } });
  return Object.assign(await r.json().catch(() => ({})), { http: r.status });
};
const post = async (api, accion, tok, payload = {}) => {
  const r = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json().catch(() => ({})), { http: r.status });
};
const sql = (base, q) => execSync(`mysql --default-character-set=utf8mb4 -N -B ${base} -e ${JSON.stringify(q)}`).toString().trim();
const B = 'ca_prueba_cdu';

/** Un Excel de la base de ingreso (con la inducción) guardado en `guardado` (UTC «…Z») */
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
const cargar = async (api, tok, archivo, modo, extra = {}) => {
  const fd = new FormData();
  fd.append('action', 'PADRON_IMPORTAR'); fd.append('modo', modo);
  fd.append('archivo', new Blob([fs.readFileSync(archivo)]), archivo.split('/').pop());
  for (const [k, v] of Object.entries(extra)) fd.append(k, typeof v === 'string' ? v : JSON.stringify(v));
  const r = await fetch(api, { method: 'POST', headers: { Authorization: 'Bearer ' + tok }, body: fd });
  return Object.assign(await r.json().catch(() => ({})), { http: r.status });
};
const IND = '15/11/2026';
const p = (n, nombre, emp = 'MONTAJES DEL GOLFO', puesto = 'SOLDADOR') => ['AVBA-' + String(n).padStart(4, '0'), nombre, emp, puesto, IND];
const RAMIRO = p(1, 'RAMIRO ESTEBAN VILLARREAL DUARTE'), LUCIA = p(2, 'LUCIA FERNANDA OCHOA MIRELES'), NORMA = p(3, 'NORMA ISELA TREVIÑO GARZA');
const JOEL = p(4, 'JOEL ARMANDO CASTRO PEÑA'), OSCAR = p(5, 'OSCAR IVAN PALOMARES LEAL', 'ANDAMIOS DEL NORTE');
const JOEL_DOBLE = p(6, 'JOEL ARMANDO CASTRO PEÑA');            // la misma persona con otro carnet (lo que dejó la hoja ordenada)
const TOMAS8 = p(8, 'TOMAS EDUARDO RIOS VALDEZ'), TOMAS9 = p(9, 'TOMAS EDUARDO RIOS VALDEZ');
const nombres = () => sql(B, 'SELECT GROUP_CONCAT(clave ORDER BY clave+0) FROM personal');

// ══ Preparación: la base con un carnet repetido (6), alguien que ya no viene (5) y uno agregado a mano (10001) ══════════════
excel(D + 'b1.xlsx', '2026-12-05T16:00:00Z', [RAMIRO, LUCIA, NORMA, JOEL, OSCAR, JOEL_DOBLE, TOMAS8]);
let r = await cargar(CDU, 'tok-admin', D + 'b1.xlsx', 'aplicar');
ok(r.status === 'success' && nombres() === '1,2,3,4,5,6,8', 'CDU: la base de antes, con el carnet 6 repetido de JOEL (el 4): ' + nombres());
r = await post(CDU, 'PADRON_GUARDAR', 'tok-admin', { nombre: 'ERNESTO JAVIER VISITANTE DE PRUEBA', empresa: 'VISITA' });
ok(r.status === 'success' && sql(B, "SELECT codigo FROM personal WHERE nombre='ERNESTO JAVIER VISITANTE DE PRUEBA'") === '10001', 'CDU: una persona agregada a mano (ID del sistema 10001, sin requisitos)');
// Lo de OSCAR (5): una entrada, un permiso, un veto y su fotografía; y la fotografía de TOMAS (8)
r = await post(CDU, 'VETO_AGREGAR', 'tok-admin', { codigo: '00005', motivo: 'Prueba de veto' });
ok(r.status === 'success', 'CDU: OSCAR (5) vetado: ' + r.message);
r = await post(CDU, 'PERMISO_AGREGAR', 'tok-admin', { codigo: '00005', tipos: 'HERRAMIENTA', detalle: 'PULIDORA DE PRUEBA' });
ok(r.status === 'success', 'CDU: OSCAR (5) con un permiso: ' + r.message);
const hace = (d) => new Date(Date.now() - d * 86400000).toISOString().slice(0, 10);
sql(B, `INSERT INTO accesos_registros (uid, tipo, fecha, capturado, recibido, codigo, nombre) VALUES ('rp-1', 'ENTRADA', '${hace(2)}', '${hace(2)} 06:10:00', '${hace(2)} 06:10:05', '00005', 'OSCAR IVAN PALOMARES LEAL')`);
sql(B, `INSERT INTO personal_fotos (uid, clave, codigo, foto, tomada, recibido, vigente) VALUES ('fp-5', '5', '00005', 'x5.jpg', NOW(), NOW(), 1), ('fp-8', '8', '00008', 'x8.jpg', NOW(), NOW(), 1)`);
const reqDe = (c) => sql(B, `SELECT COUNT(*) FROM personal_requisitos WHERE clave='${c}'`);
ok(reqDe(6) === '1' && reqDe(5) === '1' && reqDe(10001) === '0', 'CDU: el 6 y el 5 vinieron de la base de ingreso (con requisitos); el 10001 no');

// La base corregida: sin el 6 ni el 5, y TOMAS con el carnet 9 (el 8 ya no viene)
excel(D + 'b2.xlsx', '2026-12-10T16:00:00Z', [RAMIRO, LUCIA, NORMA, JOEL, TOMAS9]);

// ══ Quién puede ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
r = await cargar(CDU, 'tok-planta', D + 'b2.xlsx', 'revisar', { reemplazar: '1' });
ok(r.status === 'success' && !r.reemplazo_disponible && !r.reemplazo, 'CDU: al administrador de la planta no se le ofrece reemplazar la base');
r = await cargar(CDU, 'tok-planta', D + 'b2.xlsx', 'aplicar', { reemplazar: '1' });
ok(r.status === 'error' && r.codigo === 'REEMPLAZO' && nombres() === '1,2,3,4,5,6,8,10001', 'CDU: …y si lo pide al cargar, no carga nada: ' + r.message);
r = await post(CDU, 'CUENTA_CREAR', 'tok-admin', { usuario: 'aux.repl', nombre: 'AUXILIAR DE PRUEBA', rol: 'AUXILIAR', password: 'clave-aux-repl-1' });
r = await post(CDU, 'LOGIN', '', { usuario: 'aux.repl', password: 'clave-aux-repl-1' });
const AUX = r.token;
r = await cargar(CDU, AUX, D + 'b2.xlsx', 'revisar', { reemplazar: '1' });
ok(r.status === 'success' && !r.reemplazo_disponible && !r.reemplazo, 'CDU: al auxiliar tampoco');
excel(D + 'atc.xlsx', '2026-12-10T16:00:00Z', [['00011', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO', 'SOLDADOR', IND]]);
r = await cargar(ATC, 'tok-admin', D + 'atc.xlsx', 'revisar', { reemplazar: '1' });
ok(r.status === 'success' && !r.reemplazo_disponible && !r.reemplazo, 'ATC: no existe');

// ══ La revisión ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
r = await cargar(CDU, 'tok-admin', D + 'b2.xlsx', 'revisar');
ok(r.status === 'success' && r.reemplazo_disponible === true && !r.reemplazo && (r.problemas || []).some(x => /Ya está en la base con el ID 00008/.test(x.motivo || '')),
   'CDU: Administración: sin marcar, se ofrece y TOMAS (carnet 9) se detiene como siempre («Ya está en la base con el ID 00008»)');
r = await cargar(CDU, 'tok-admin', D + 'b2.xlsx', 'revisar', { reemplazar: '1' });
const R = r.reemplazo || {};
const de = (c) => (R.personas || []).find(x => x.c === c) || {};
const t = (c) => (de(c).avisos || []).map(a => a.t).join(',');
ok(r.status === 'success' && R.total === 3 && R.quitan === 2 && R.bloqueo === '', 'CDU: marcado: 3 no vienen en el Excel y salen 2 (los que tienen requisitos): ' + JSON.stringify({ total: R.total, quitan: R.quitan }));
ok(de('6').quitar === true && t('6') === 'repetido' && /carnet AVBA-0004 \(renglón 5\)/.test(de('6').avisos[0].x) && R.personas[0].c === '6',
   'CDU: el 6 sale primero, con «Su nombre viene en el Excel con el carnet AVBA-0004 (renglón 5)»');
ok(de('5').quitar === true && t('5') === 'entro,foto,permisos,veto', 'CDU: el 5 sale, con lo que tiene: ' + t('5'));
ok(de('10001').quitar === false && de('10001').por_omision === false && t('10001') === 'mano', 'CDU: el 10001 (agregado a mano) se queda si no se marca');
ok((R.cambian_carnet || []).length === 1 && R.cambian_carnet[0].antes === 'AVBA-0008' && R.cambian_carnet[0].ahora === 'AVBA-0009' &&
   !(r.problemas || []).some(x => /00008/.test(x.motivo || '')), 'CDU: TOMAS pasa del carnet 8 al 9 (ya no se detiene)');
ok(!r.ya_no_vienen || r.ya_no_vienen.every(y => y.c !== '10001'), 'CDU: la lista de siempre «Ya no vienen» sigue igual (la página la esconde al reemplazar)');
// Con un Excel más viejo que el último que se cargó, no se puede
excel(D + 'viejo.xlsx', '2026-12-01T16:00:00Z', [RAMIRO, LUCIA, NORMA, JOEL, TOMAS9]);
r = await cargar(CDU, 'tok-admin', D + 'viejo.xlsx', 'revisar', { reemplazar: '1' });
ok(r.status === 'success' && /más viejo/.test((r.reemplazo || {}).bloqueo || ''), 'CDU: un Excel más viejo que el último: no se puede reemplazar');
r = await cargar(CDU, 'tok-admin', D + 'viejo.xlsx', 'aplicar', { reemplazar: '1' });
ok(r.status === 'error' && r.codigo === 'REEMPLAZO' && nombres() === '1,2,3,4,5,6,8,10001', 'CDU: …y al cargar, nada cambia: ' + r.message);

// ══ Cargar y reemplazar: el 5 se queda (se le quitó la marca) ══════════════════════════════════════════════════════════════
r = await cargar(CDU, 'tok-admin', D + 'b2.xlsx', 'aplicar', { reemplazar: '1', quitar: { 5: false } });
ok(r.status === 'success' && r.aplicado && r.aplicados.quitados === 1 && /Se quitó de la base 1 persona que no venía/.test(r.message) && /pasó al carnet que trae el Excel/.test(r.message),
   'CDU: carga y reemplaza: ' + r.message);
ok(nombres() === '1,2,3,4,5,9,10001', 'CDU: el 6 salió, el 5 y el 10001 se quedan y TOMAS ya es el 9: ' + nombres());
ok(reqDe(6) === '0', 'CDU: los requisitos del 6 salieron con él');
ok(sql(B, "SELECT CONCAT_WS('|', clave, vigente) FROM personal_fotos WHERE uid='fp-8'") === '9|1', 'CDU: la fotografía de TOMAS pasó con él al carnet 9');
let h = JSON.parse(sql(B, 'SELECT resumen FROM personal_cargas ORDER BY id DESC LIMIT 1') || '{}');
ok(h.quitados === 1 && h.quitados_lista && h.quitados_lista[0].carnet === 'AVBA-0006', 'CDU: el historial dice quién salió de la base: ' + JSON.stringify(h.quitados_lista));

// ══ Otra vez, como se propone: sale el 5 y lo suyo se queda ═══════════════════════════════════════════════════════════════
excel(D + 'b3.xlsx', '2026-12-11T16:00:00Z', [RAMIRO, LUCIA, NORMA, JOEL, TOMAS9]);
r = await cargar(CDU, 'tok-admin', D + 'b3.xlsx', 'revisar', { reemplazar: '1' });
ok(r.status === 'success' && r.reemplazo.total === 2 && r.reemplazo.quitan === 1 && !(r.reemplazo.cambian_carnet || []).length, 'CDU: ahora sólo faltan el 5 (sale) y el 10001 (se queda)');
const vPadron = sql(B, "SELECT valor FROM ca_ajustes WHERE clave='padron_version'");
r = await cargar(CDU, 'tok-admin', D + 'b3.xlsx', 'aplicar', { reemplazar: '1' });
ok(r.status === 'success' && r.aplicados.quitados === 1 && nombres() === '1,2,3,4,9,10001', 'CDU: el 5 salió de la base: ' + nombres());
ok(sql(B, "SELECT valor FROM ca_ajustes WHERE clave='padron_version'") !== vPadron, 'CDU: las tabletas bajan la base nueva (cambió su versión)');
ok(sql(B, "SELECT COUNT(*) FROM accesos_registros WHERE codigo='00005'") === '1', 'CDU: su entrada se queda');
ok(sql(B, "SELECT COUNT(*) FROM personal_permisos WHERE clave='5' AND activo=1") === '1', 'CDU: su permiso se queda (vigente)');
ok(sql(B, "SELECT COUNT(*) FROM personal_vetos WHERE clave='5' AND vigente=1") === '1', 'CDU: su veto se queda');
ok(sql(B, "SELECT COUNT(*) FROM personal_fotos WHERE clave='5' AND vigente=1") === '1', 'CDU: su fotografía se queda');
r = await get(CDU, 'PADRON_CAJA', 'tok-admin');
ok(r.status === 'success' && !JSON.stringify(r.personas || []).includes('OSCAR IVAN'), 'CDU: la copia de las tabletas ya no lo trae');
// Si vuelve en otro Excel, recupera lo suyo
excel(D + 'b4.xlsx', '2026-12-12T16:00:00Z', [RAMIRO, LUCIA, NORMA, JOEL, OSCAR, TOMAS9]);
r = await cargar(CDU, 'tok-admin', D + 'b4.xlsx', 'aplicar');
ok(r.status === 'success' && nombres() === '1,2,3,4,5,9,10001', 'CDU: OSCAR vuelve en otro Excel');
r = await get(CDU, 'PERSONA_EN_LINEA', 'tok-admin', { id: '00005' });
ok(r.status === 'success' && r.persona && r.foto && r.veto && (r.permisos || []).length === 1, 'CDU: …con su fotografía, su veto y su permiso: ' + JSON.stringify({ foto: r.foto, veto: !!r.veto, permisos: (r.permisos || []).length }));
// Todos vienen: nadie sale
r = await cargar(CDU, 'tok-admin', D + 'b4.xlsx', 'revisar', { reemplazar: '1', quitar: { 10001: false } });
ok(r.status === 'success' && r.reemplazo.total === 1 && r.reemplazo.quitan === 0, 'CDU: con el 10001 sin marcar, nadie sale');

console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTodo bien');
process.exit(fallas ? 1 : 0);
