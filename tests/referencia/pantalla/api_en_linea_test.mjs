// API de la CONSULTA EN LÍNEA (cuidado 25; regla tarjeta.consultaEnLinea de api/plantas/cdu.json). Pedido del usuario: «Si el equipo
// está conectado al internet, las consultas deben de ser a la base de datos. Si el equipo no tiene internet, las consultas deben de
// ser locales». PERSONA_EN_LINEA: lo de UNA persona, al momento, con el mismo formato de la copia del equipo (la base, los permisos,
// las observaciones, la foto, el veto, las incidencias y lo último que registró); CURSOS_PERSONA: los cursos para el supervisor
// (también con su enlace especial). Contra las dos plantas (tests/referencia/plantas.sh): CDU la tiene y ATC no. Personas inventadas.
import { execSync } from 'node:child_process';
const BASE = 'http://localhost:8796/controlaccesos-cdu/';
const A = BASE + 'api/index.php';
const AT = 'http://localhost:8796/controlaccesos/api/index.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sqlIn = (q, base = 'ca_prueba_cdu') => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base}`, { input: q }).toString().trim();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const AHORA = `${hoy} 10:00:00`;
const get = async (accion, tok, q = {}, api = A, h = {}) => {
  const r = await fetch(api + '?' + new URLSearchParams({ ...q, action: accion }), { headers: Object.assign({ 'X-Prueba-Ahora': AHORA }, tok ? { Authorization: 'Bearer ' + tok } : {}, h) });
  return Object.assign(await r.json(), { http: r.status });
};
const post = async (accion, tok, payload = {}, api = A) => {
  const r = await fetch(api, { method: 'POST', headers: { 'X-Prueba-Ahora': AHORA, 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
                               body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json(), { http: r.status });
};
const JPG = Buffer.from(execSync(`php -r '$i=imagecreatetruecolor(240,320); imagefill($i,0,0,imagecolorallocate($i,90,120,160)); ob_start(); imagejpeg($i,null,85); echo base64_encode(ob_get_clean());'`).toString(), 'base64');
const subirFoto = async (campos, tok) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.append(k, v);
  fd.append('action', 'PERSONA_FOTO');
  fd.append('foto', new Blob([JPG], { type: 'image/jpeg' }), 'foto.jpg');
  const r = await fetch(A, { method: 'POST', headers: { 'X-Prueba-Ahora': AHORA, Authorization: 'Bearer ' + tok }, body: fd });
  return Object.assign(await r.json(), { http: r.status });
};
let n = 0;
const uid = p => `${p}-${String(++n).padStart(10, '0')}`;
const enLinea = (id, tok = 'tok-punto1', api = A, h = {}) => get('PERSONA_EN_LINEA', tok, { id }, api, h);

// ── La base de CDU (inventada) y los requisitos de una persona (su inducción y un curso) ──
for (const [codigo, nombre, empresa] of [['00287', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO'], ['00412', 'LUCIA FERNANDA OCHOA MIRELES', 'SERVICIOS DEL BAJIO']]) {
  const r = await post('PADRON_GUARDAR', 'tok-admin', { codigo, nombre, empresa });
  ok(r.status === 'success', 'base de CDU: ' + r.message);
}
const Q = { k: ['in'], in: { f: '2026-11-01', c: 'APROBADO' }, cu: [['TRABAJOS EN ALTURAS', 'ALTURAS', '2026-10-01', '2027-10-01']] };
await get('PADRON_CAJA', 'tok-punto1');                       // (la tabla de los requisitos nace con la primera consulta)
sqlIn(`INSERT INTO personal_requisitos (clave, codigo, datos, huella, actualizado) VALUES ('287', '00287', '${JSON.stringify(Q)}', '', NOW());`);

// ── 1) Lo de una persona, con el formato de la copia del equipo ──
let r = await enLinea('00287');
ok(r.status === 'success' && r.clave === '287' && Array.isArray(r.persona) && r.persona[0] === '00287' && r.persona[1] === 'RAMIRO ESTEBAN VILLARREAL DUARTE' && r.persona[2] === 'MONTAJES DEL GOLFO',
   'la caseta pide a una persona por su ID: su renglón de la base [ID, nombre, empresa, …] como en PADRON_CAJA');
ok(r.persona[3] && r.persona[3].in && r.persona[3].in.c === 'APROBADO' && (r.persona[3].cu || [])[0][0] === 'TRABAJOS EN ALTURAS', '…con sus requisitos de ingreso (4.º dato: inducción y cursos)');
ok(Array.isArray(r.permisos) && !r.permisos.length && Array.isArray(r.obs) && !r.obs.length && r.mov === null && r.foto === 0 && r.veto === null && Array.isArray(r.inc) && !r.inc.length,
   'sin permisos, observaciones, movimientos, foto, veto ni incidencias todavía');
const v0 = r.padron_version;
ok(typeof v0 === 'string' && v0.includes('.'), 'trae la versión de la base (si la tableta tiene otra, baja su copia): ' + v0);
r = await enLinea('287');
ok(r.status === 'success' && r.persona && r.persona[0] === '00287', 'también sin los ceros («287»)');
r = await enLinea('AVBA-0287');
ok(r.status === 'success' && r.persona && r.persona[0] === '00287', 'y con el número del carnet («AVBA-0287»)');
r = await enLinea('00999');
ok(r.status === 'success' && r.persona === null && r.clave === '999', 'un ID que no está en la base: persona null');
r = await enLinea('');
ok(r.status === 'error', 'sin ID: «' + r.message + '»');

// ── 2) Lo que cambia en el servidor se ve en la siguiente consulta, sin esperar la de cada minuto ──
r = await post('PERMISO_AGREGAR', 'tok-planta', { codigo: '287', tipos: ['CELULAR'], detalle: 'Celular Samsung A54' });
ok(r.status === 'success', 'la planta le da un permiso de celular: ' + r.message);
r = await enLinea('00287');
ok(r.permisos.length === 1 && r.permisos[0].tipos[0] === 'CELULAR' && r.permisos[0].detalle === 'Celular Samsung A54' && r.permisos[0].id > 0 && !('clave' in r.permisos[0]),
   '…y la siguiente consulta ya lo trae (como en PADRON_CAJA: tipos, detalle, id; sin la clave)');
ok(r.padron_version !== v0, '…y la versión de la base cambió (la tableta sabrá que su copia está atrasada)');
r = await post('ACCESO_OBSERVACION', 'tok-punto2', { uid: uid('obs'), capturado: `${hoy} 06:10:00`, origen: 'tarjeta', codigo: '00287', articulos: ['CADENA'], comentario: 'Se la guardó' });
ok(r.status === 'success', 'otra tableta le anota una observación');
r = await enLinea('00287');
ok(r.obs.length === 1 && r.obs[0].codigo === '00287' && String(r.obs[0].articulos).includes('CADENA') && r.obs[0].comentario === 'Se la guardó' && r.obs[0].uid,
   '…y ya viene en sus observaciones (con el formato de la lista de los teléfonos)');
r = await post('ACCESO_REGISTRAR', 'tok-punto2', { uid: uid('r'), tipo: 'entrada', capturado: `${hoy} 09:00:00`, lugar: 'ACCESO', codigo: '00287', origen: 'tarjeta' });
ok(r.status === 'success', 'otra tableta registra su ENTRADA a las 09:00');
r = await enLinea('00287');
ok(Array.isArray(r.mov) && r.mov[0] === 'E' && r.mov[1] === `${hoy} 09:00`, '…y la consulta dice lo último que registró: ' + JSON.stringify(r.mov));
ok(typeof r.ms === 'number' && r.ms >= 0 && r.ms < 10000, 'responde «ms», lo que tardó el PHP (la medición del lector de QR en la planta): ' + r.ms + ' ms');
r = await subirFoto({ uid: uid('fp'), codigo: '00287', capturado: `${hoy} 09:00:00` }, 'tok-punto2');
const foto = r.id;
r = await enLinea('00287');
ok(foto > 0 && r.foto === foto, 'su fotografía (la tomó otra tableta): el id de la foto vigente');
r = await post('VETO_AGREGAR', 'tok-planta', { codigo: '00287', motivo: 'Agresión a un guardia' });
ok(r.status === 'success', 'la planta lo veta');
r = await enLinea('00287');
ok(r.veto && r.veto.motivo === 'Agresión a un guardia' && r.veto.codigo === '00287' && r.veto.creado && 'hasta' in r.veto && r.veto.id > 0,
   '…y la consulta trae su veto (motivo, desde cuándo, hasta cuándo): la caseta le niega la entrada aunque su copia no lo tenga');
r = await post('ACCESO_INCIDENCIA', 'tok-punto2', { uid: uid('i'), incidencia: 'CONDUCTA', detalle: 'Discutió en la caseta', capturado: `${hoy} 09:30:00`, lugar: 'ACCESO', codigo: '00287', origen: 'tarjeta' });
ok(r.status === 'success', 'otra tableta le levanta una incidencia');
r = await enLinea('00287');
ok(r.inc.length === 1 && r.inc[0].tipo === 'CONDUCTA' && r.inc[0].detalle === 'Discutió en la caseta' && r.inc[0].codigo === '00287', '…y ya viene en sus incidencias');
r = await enLinea('00412');
ok(r.status === 'success' && r.persona && r.persona[1] === 'LUCIA FERNANDA OCHOA MIRELES' && !r.permisos.length && !r.obs.length && r.veto === null && !r.inc.length && r.mov === null,
   'lo de una persona no se mezcla con lo de otra');

// ── 3) Quién la puede pedir ──
r = await enLinea('00287', 'tok-admin');
ok(r.status === 'success' && r.persona && r.veto, 'Administración AVBA sí (Buscar persona, «Leer credencial»)');
r = await enLinea('00287', 'tok-planta');
ok(r.status === 'success' && r.persona && r.permisos.length === 1, 'el administrador de la planta sí');
r = await enLinea('00287', 'tok-medico');
ok(r.status === 'success' && r.persona && r.persona.length === 3 && r.persona[1] === 'RAMIRO ESTEBAN VILLARREAL DUARTE' && !('permisos' in r) && !('obs' in r) && !('veto' in r) && !('inc' in r) && !('foto' in r),
   'el servicio médico: sólo quién es (nombre y compañía), sin requisitos, permisos, observaciones, veto ni incidencias');
r = await enLinea('00287', 'tok-cliente');
ok(r.http === 403, 'el cliente no (' + r.http + ')');
r = await enLinea('00287', 'tok-nomina');
ok(r.http === 403, 'Nómina no (' + r.http + ')');
r = await enLinea('00287', 'tok-admin', A, { 'X-Vista-Previa': 'rol:ACCESOS' });
ok(r.status === 'success' && r.persona && r.veto, 'en la vista previa de los perfiles (como el guardia) también se puede: es una consulta');

// ── 4) «Buscar persona» por el nombre, con internet ──
r = await get('PERSONA_EN_LINEA', 'tok-punto1', { q: 'villarreal ramiro' });
ok(r.status === 'success' && r.personas.length === 1 && r.personas[0][0] === '00287' && r.personas[0][1] === 'RAMIRO ESTEBAN VILLARREAL DUARTE' && r.personas[0][2] === 'MONTAJES DEL GOLFO',
   'por el nombre (todas sus palabras, en cualquier orden): [ID, nombre, empresa]');
r = await get('PERSONA_EN_LINEA', 'tok-punto1', { q: 'Lucía' });
ok(r.status === 'success' && r.personas.length === 1 && r.personas[0][0] === '00412', 'sin importar acentos ni mayúsculas («Lucía» → LUCIA FERNANDA…)');
r = await get('PERSONA_EN_LINEA', 'tok-punto1', { q: 'nadie de esto' });
ok(r.status === 'success' && !r.personas.length, 'nadie con ese nombre: la lista vacía');
r = await get('PERSONA_EN_LINEA', 'tok-punto1', { q: 'a' });
ok(r.status === 'error', 'con una letra no busca: «' + r.message + '»');
r = await get('PERSONA_EN_LINEA', 'tok-punto1', { q: '100%_' });
ok(r.status === 'success' && !r.personas.length, 'el % y el _ se buscan como letras (no como comodines)');
r = await get('PERSONA_EN_LINEA', 'tok-medico', { q: 'ramiro' });
ok(r.status === 'error', 'el servicio médico no busca por nombre en la base');

// ── 5) Los cursos para el supervisor: con su cuenta, con Administración y con su enlace especial ──
r = await post('SUP_ENLACE_NUEVO', 'tok-admin', { base: BASE });
const K = String(r.url || '').split('#k=')[1] || '';
ok(r.status === 'success' && K.length >= 20, 'Administración crea el enlace de los supervisores');
r = await get('CURSOS_PERSONA', '', { id: 'AVBA-0287' }, A, { 'X-Enlace': K });
ok(r.status === 'success' && r.persona && r.persona[0] === '00287' && r.persona[1] === 'RAMIRO ESTEBAN VILLARREAL DUARTE' && r.persona[3][0][0] === 'TRABAJOS EN ALTURAS' && r.persona.length === 4,
   'con el enlace (sin cuenta): [ID, nombre, empresa, cursos] de esa persona, como su copia');
ok(!('permisos' in r) && !('q' in r) && !JSON.stringify(r).includes('APROBADO'), '…sin permisos ni la salud ni la inducción (como la copia del supervisor)');
ok(typeof r.ms === 'number' && r.ms >= 0, '…y «ms», lo que tardó el PHP: ' + r.ms + ' ms');
const vC = (await get('CURSOS_CAJA', '', {}, A, { 'X-Enlace': K })).version;
ok(r.version === vC, 'trae la versión de la base, la misma de su copia (CURSOS_CAJA): ' + r.version);
r = await get('CURSOS_PERSONA', '', { id: '00412' }, A, { 'X-Enlace': K });
ok(r.status === 'success' && r.persona && r.persona.length === 3, 'sin cursos: el renglón sin el 4.º dato');
r = await get('CURSOS_PERSONA', '', { id: '00999' }, A, { 'X-Enlace': K });
ok(r.status === 'success' && r.persona === null, 'quien no está en la base: null');
r = await get('CURSOS_PERSONA', '', { id: '00287' }, A, { 'X-Enlace': 'x'.repeat(32) });
ok(r.http === 401 && r.codigo === 'ENLACE', 'con un enlace que no sirve: 401 ENLACE');
r = await get('CURSOS_PERSONA', 'tok-admin', { id: '00287' });
ok(r.status === 'success' && r.persona && r.persona[0] === '00287', 'Administración AVBA también (para revisar la pantalla)');
r = await get('CURSOS_PERSONA', 'tok-punto1', { id: '00287' });
ok(r.http === 403, 'la caseta no (' + r.http + ')');
r = await post('CUENTA_CREAR', 'tok-admin', { usuario: 'sup.prueba', nombre: 'SUPERVISOR DE PRUEBA', rol: 'SUPERVISOR', password: 'prueba-local-9' });
const tokSup = 'tok-sup-prueba';
sqlIn(`INSERT INTO sesiones_usuario (token, usuario_id, origen, creado, expira) SELECT '${tokSup}', id, 'prueba', NOW(), NOW() + INTERVAL 1 DAY FROM usuarios WHERE usuario = 'sup.prueba';`);
r = await get('CURSOS_PERSONA', tokSup, { id: '287' });
ok(r.status === 'success' && r.persona && r.persona[3], 'con la cuenta del supervisor, igual');
r = await get('PERSONA_EN_LINEA', tokSup, { id: '287' });
ok(r.http === 403, 'el supervisor no pide lo de la caseta (permisos, salud, vetos): ' + r.http);

// ── 6) ATC no la tiene: sus consultas siguen con la copia del equipo ──
await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'MONTAJES DEL GOLFO' }, AT);
r = await enLinea('00287', 'tok-punto1', AT);
ok(r.status === 'error' && /ATC/.test(r.message), 'en ATC PERSONA_EN_LINEA no existe: «' + r.message + '»');
r = await get('ACCESOS_TARJETA_REGLAS', 'tok-punto1', {}, AT);
ok(r.status === 'success' && r.reglas && r.reglas.consultaEnLinea === undefined, 'las reglas de ATC no traen consultaEnLinea');
r = await get('ACCESOS_TARJETA_REGLAS', 'tok-punto1');
ok(r.status === 'success' && r.reglas && r.reglas.consultaEnLinea === true, 'las de CDU sí (consultaEnLinea: true)');

console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTodo bien');
process.exit(fallas ? 1 : 0);
