// Las incidencias del botón INCIDENCIA de la caseta, por la API: cómo queda la que se anota al leer el QR del carnet (el QR trae sólo el
// número: el nombre es el de la base) y la de quien no trae credencial (con su nombre), que el reenvío de la cola no la duplica, que no
// cuenta como entrada ni salida, y la lista del turno, donde todos ven las de todas las cuentas y cualquiera de la caseta, el administrador
// de la planta y Administración las quitan (regla tarjeta.incidenciasEliminables). Al quitarlas: la planta, la de un guardia; un guardia, la
// que levantó el supervisor, con su fotografía, que se borra del servidor; y quitarla otra vez desde otra tableta no hace nada.
// Lo demás: las fotos de las credenciales, que no suben al servidor (api_fotos_test.mjs); «Buscar persona» y quitarlas desde ahí
// (api_quitar_incidencia_test.mjs); las del supervisor (api_sup_incidencias_test.mjs).
// Contra la copia local con base de prueba, con la hora del servidor fija (las 10:00 de hoy: X-Prueba-Ahora). Datos inventados.
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
const B = 'http://localhost:8794/controlaccesos-cdu/';
const A = B + 'api/index.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const cabeza = tok => ({ Authorization: 'Bearer ' + tok, 'X-Prueba-Ahora': `${hoy} 10:00:00` });
const get = async (accion, tok, q = {}) => {
  const r = await fetch(A + '?' + new URLSearchParams({ ...q, action: accion }), { headers: cabeza(tok) });
  return Object.assign(await r.json(), { http: r.status });
};
const post = async (accion, tok, payload = {}) => {
  const r = await fetch(A, { method: 'POST', headers: { ...cabeza(tok), 'Content-Type': 'application/json' }, body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json(), { http: r.status });
};
/** Como la cola de la tableta: multipart (y la foto, si la lleva) */
const enviar = async (accion, tok, campos, foto) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ action: accion, ...campos })) fd.append(k, v);
  if (foto) fd.append('foto', new Blob([foto], { type: 'image/jpeg' }), 'incidencia.jpg');
  const r = await fetch(A, { method: 'POST', headers: cabeza(tok), body: fd });
  return Object.assign(await r.json(), { http: r.status });
};
const incidencia = (tok, campos) => enviar('ACCESO_INCIDENCIA', tok, { lugar: 'ACCESO', ...campos });

await post('PADRON_GUARDAR', 'tok-admin', { codigo: 'AVBA-0287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'MONTAJES DEL GOLFO' });

// ── Validaciones ──
let r = await incidencia('tok-punto1', { uid: 'inc-000000000001', incidencia: 'NO_EXISTE', codigo: '00287' });
ok(r.status === 'error' && /tipo de incidencia/.test(r.message), 'tipo desconocido: ' + r.message);
r = await incidencia('tok-punto1', { uid: 'inc-000000000001', incidencia: 'OTRO', codigo: '00287' });
ok(r.status === 'error' && /Describe/.test(r.message), '«Otro» sin descripción: ' + r.message);
r = await get('ACCESO_INCIDENCIA', 'tok-punto1', { uid: 'inc-000000000001', incidencia: 'CONDUCTA', codigo: '287' });
ok(r.http === 405 && sql('SELECT COUNT(*) FROM accesos_incidencias') === '0', 'por GET no se permite; nada de esto se guardó');

// ── Registrar ──
r = await incidencia('tok-punto1', { uid: 'inc-000000000001', incidencia: 'ALCOHOLIMETRO', detalle: 'Prueba positiva 0.4', codigo: '00287', persona: '', nombre_leido: '',
  origen: 'tarjeta', capturado: `${hoy} 09:50:00` });
ok(r.status === 'success' && r.message === 'Incidencia registrada: Alcoholímetro positivo · RAMIRO ESTEBAN VILLARREAL DUARTE.', 'leído el QR del carnet (sólo su número), con el nombre de la base: ' + r.message);
const id1 = r.id;
const fila = sql("SELECT CONCAT_WS('|', tipo, codigo, nombre, lugar, usuario, origen, CONCAT(turno_fecha, '-', turno)) FROM accesos_incidencias WHERE uid='inc-000000000001'");
ok(fila === `ALCOHOLIMETRO|00287|RAMIRO ESTEBAN VILLARREAL DUARTE|ACCESO|punto1|tarjeta|${hoy}-D`, 'guardada en el acceso, en el turno de la cuenta que la reportó: ' + fila);
r = await incidencia('tok-punto1', { uid: 'inc-000000000001', incidencia: 'ALCOHOLIMETRO', codigo: '00287' });
ok(r.status === 'success' && r.duplicado && r.id === id1, 'reenvío (sin señal a medias): no se duplica');
r = await incidencia('tok-punto1', { uid: 'inc-000000000002', incidencia: 'PERSONA', persona: 'Visitante sin credencial', detalle: 'Quiso entrar sin cita' });
ok(r.status === 'success' && sql("SELECT CONCAT(codigo,'|',nombre,'|',origen) FROM accesos_incidencias WHERE uid='inc-000000000002'") === '|VISITANTE SIN CREDENCIAL|sin_id', 'sin credencial: con su nombre (origen sin_id)');
r = await incidencia('tok-punto2', { uid: 'inc-000000000003', incidencia: 'OTRO', detalle: 'Traía una herramienta sin vale', codigo: '412', origen: 'manual' });
ok(r.status === 'success' && /Otro · ID 412/.test(r.message) && sql("SELECT CONCAT(nombre,'|',origen,'|',usuario) FROM accesos_incidencias WHERE uid='inc-000000000003'") === '|manual|punto2',
   'otra tableta, «Otro» con descripción y un ID escrito a mano que no está en la base: con su número, sin nombre: ' + r.message);
ok(sql('SELECT COUNT(*) FROM accesos_registros') === '0', 'las incidencias no crean entradas ni salidas');

// ── La cola del teléfono las confirma igual que los registros ──
r = await post('ACCESOS_EXISTEN', 'tok-punto1', { uids: ['inc-000000000001', 'inc-000000000002', 'no-existe-00001'] });
ok(r.existen['inc-000000000001'] === id1 && r.existen['inc-000000000002'] && !r.existen['no-existe-00001'], 'ACCESOS_EXISTEN reconoce las incidencias');

// ── La lista del turno: la misma para todos, y todos las pueden quitar ──
const quien = {};
for (const tok of ['tok-punto1', 'tok-punto2', 'tok-planta', 'tok-admin']) {
  const l = await get('LISTAR_ACCESOS', tok, { turnos: `${hoy}-D` });
  quien[tok] = l.incidencias || [];
  if (tok === 'tok-punto1') r = l;
}
ok(Object.values(quien).every(l => l.map(x => x.uid.slice(-1)).sort().join() === '1,2,3' && new Set(l.map(x => x.usuario)).size === 2),
   'los dos guardias, la planta y Administración ven las 3 del turno, de todas las cuentas, con quién reportó cada una');
ok(Object.values(quien).every(l => l.every(x => x.puede_borrar === true)), '…y todos las pueden quitar: también el guardia las de la otra cuenta (regla incidenciasEliminables)');
const alc = r.incidencias.find(x => x.tipo === 'ALCOHOLIMETRO');
ok(alc && alc.tipo_nombre === 'Alcoholímetro positivo' && alc.detalle === 'Prueba positiva 0.4' && alc.persona === 'RAMIRO ESTEBAN VILLARREAL DUARTE' && alc.supervisor === false,
   'cada una trae su tipo, lo que se escribió y de quién es');
ok(r.registros.length === 0 && Object.values(r.totales).every(t => t.entrada === 0 && t.salida === 0), 'los contadores de entradas y salidas no cambian');
r = await get('ACCESOS_EN_PLANTA', 'tok-admin');
ok(r.total === 0, 'una incidencia no pone a nadie «en planta»');

// ── Quitar: el administrador de la planta la de un guardia; un guardia la del supervisor, con su foto ──
const id3 = +sql("SELECT id FROM accesos_incidencias WHERE uid='inc-000000000003'");
r = await get('INCIDENCIA_ELIMINAR', 'tok-planta', { id: id3 });
ok(r.http === 405 && sql(`SELECT COUNT(*) FROM accesos_incidencias WHERE id=${id3}`) === '1', 'un enlace (GET) no la quita');
r = await post('INCIDENCIA_ELIMINAR', 'tok-planta', { id: id3 });
ok(r.status === 'success' && sql(`SELECT COUNT(*) FROM accesos_incidencias WHERE id=${id3}`) === '0'
   && sql("SELECT CONCAT_WS('|', usuario, quitado_por, quitado_rol) FROM accesos_incidencias_quitadas WHERE uid='inc-000000000003'") === 'punto2|planta|PLANTA',
   'el administrador de la planta quita la que registró un guardia, y queda anotado: ' + r.message);
const JPG = Buffer.from(execSync(`php -r '$i=imagecreatetruecolor(480,360); imagefill($i,0,0,imagecolorallocate($i,200,120,40)); ob_start(); imagejpeg($i,null,85); echo base64_encode(ob_get_clean());'`).toString(), 'base64');
r = await enviar('SUP_INCIDENCIA', 'tok-admin', { uid: 'sup-000000000001', codigo: 'AVBA-0287', tipo: 'EPP', detalle: 'Sin casco' }, JPG);
const idSup = r.id, [foto, mini] = sql(`SELECT foto, foto_mini FROM accesos_incidencias WHERE id=${idSup}`).split('\t').map(x => 'uploads/accesos/' + x);
ok(r.status === 'success' && r.con_foto === true && existsSync(foto) && existsSync(mini), 'una del supervisor, con la fotografía de lo que vio (en el servidor): ' + r.message);
r = await post('INCIDENCIA_ELIMINAR', 'tok-punto2', { id: idSup });
ok(r.status === 'success' && sql(`SELECT CONCAT_WS('|', quitado_por, origen, con_foto) FROM accesos_incidencias_quitadas WHERE inc_id=${idSup}`) === 'punto2|supervisor|1',
   'un guardia la quita: queda anotado que era del supervisor y que tenía foto');
ok(!existsSync(foto) && !existsSync(mini) && (await fetch(B + `descargar.php?tipo=incidencia_foto&id=${idSup}&token=tok-admin`)).status === 404, '…y su foto (y la miniatura) se borran del servidor');
r = await post('INCIDENCIA_ELIMINAR', 'tok-punto1', { id: idSup });
ok(r.status === 'success' && /ya no existía/.test(r.message) && sql('SELECT COUNT(*) FROM accesos_incidencias_quitadas') === '2', 'otra tableta que todavía la enseña y también la quita: no pasa nada («' + r.message + '») ni se anota dos veces');

console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN');
process.exit(fallas ? 1 : 0);
