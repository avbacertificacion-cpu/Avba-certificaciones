// API de los ingresos con credencial temporal (botones INGRESO TEMPORAL y SALIDA TEMPORAL de la caseta): la credencial
// temporal («ATC-0427») no es de una persona; al entrar se toma la foto de la INE (se queda en el teléfono: al servidor no va
// nada de la INE, sólo que se tomó) y al salir se junta con su ingreso. Los ingresos de la primera versión traían el nombre.
// Contra la copia local con base de prueba. Personas y números inventados. El servidor «a las 10:00» de hoy (X-Prueba-Ahora).
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const B = 'http://localhost:8794/';
const A = B + 'api/index.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const dia = n => new Date(new Date(hoy + 'T12:00:00Z').getTime() + n * 86400e3).toISOString().slice(0, 10);
const AYER = dia(-1);
let AHORA = `${hoy} 10:00:00`;
const get = async (accion, tok, q = {}) => {
  const r = await fetch(A + '?' + new URLSearchParams({ ...q, action: accion }), { headers: { 'X-Prueba-Ahora': AHORA, Authorization: 'Bearer ' + tok } });
  return Object.assign(await r.json(), { http: r.status });
};
const post = async (accion, tok, payload = {}) => {
  const h = { 'X-Prueba-Ahora': AHORA, 'Content-Type': 'application/json' };
  if (tok) h.Authorization = 'Bearer ' + tok;
  const r = await fetch(A, { method: 'POST', headers: h, body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json(), { http: r.status });
};
// La cola del teléfono manda multipart, como un registro
const multipart = async (campos, tok) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.append(k, v);
  const h = { 'X-Prueba-Ahora': AHORA };
  if (tok) h.Authorization = 'Bearer ' + tok;
  const r = await fetch(A, { method: 'POST', headers: h, body: fd });
  return Object.assign(await r.json(), { http: r.status });
};
const llave = u => 'L' + createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);
const bajar = async url => Buffer.from(await (await fetch(B + url + '&token=tok-admin')).arrayBuffer());
const textoPdf = buf => execSync('pdftotext -raw - -', { input: buf }).toString().replace(/\s+/g, ' ');
let n = 0;
const uid = p => `${p}-${String(++n).padStart(10, '0')}`;
const tmp = (tok, campos) => post('ACCESO_TEMPORAL', tok, { uid: uid('tmp'), capturado: `${hoy} 06:10:00`, origen: 'tarjeta', lugar: 'ACCESO', ...campos });
const JUAN = 'JUAN CARLOS PEREZ LOPEZ', ANA = 'ANA SOFIA RUIZ PAEZ';

// ── Validaciones ──
let r = await tmp('tok-punto1', { tipo: 'entrada', credencial: '', identificacion: 'foto' });
ok(r.status === 'error' && /número de la credencial temporal \(por ejemplo ATC-0100\)/.test(r.message), 'sin número de credencial no se registra: ' + r.message);
r = await tmp('tok-punto1', { tipo: 'otro', credencial: 'ATC-0427', persona: JUAN });
ok(r.status === 'error' && /ingreso o una salida/.test(r.message), 'tipo desconocido: ' + r.message);
r = await post('ACCESO_TEMPORAL', 'tok-punto1', { uid: 'x', tipo: 'entrada', credencial: 'ATC-0427', persona: JUAN });
ok(r.status === 'error' && /identificador/.test(r.message), 'sin identificador: ' + r.message);
r = await tmp('tok-punto1', { tipo: 'entrada', credencial: 'ATC-04-27-XX', persona: JUAN });
ok(r.status === 'error', 'un número que no es de credencial temporal no se registra');
r = await get('ACCESO_TEMPORAL', 'tok-punto1', { uid: uid('tmp'), tipo: 'entrada', credencial: 'ATC-0427', persona: JUAN });
ok(r.http === 405, 'por GET no se guarda (un enlace no registra nada)');
for (const tok of ['tok-cliente', 'tok-medico', 'tok-nomina', 'tok-lista1']) {
  r = await tmp(tok, { tipo: 'entrada', credencial: 'ATC-0427', persona: JUAN });
  ok(r.http === 403 && r.status === 'error', `${tok.slice(4)} no registra ingresos temporales`);
}
ok(sql('SELECT COUNT(*) FROM accesos_temporales') === '0', 'nada de lo anterior se guardó');

// ── Ingreso: la credencial temporal y la foto de la INE (sin ningún dato de la INE: no se pide el nombre) ──
const U1 = 'tmp-ingreso-0000000001';
r = await multipart({ action: 'ACCESO_TEMPORAL', uid: U1, tipo: 'entrada', credencial: 'ATC-0427', identificacion: 'foto',
                      capturado: `${hoy} 06:10:00`, origen: 'tarjeta', lugar: 'ACCESO' }, 'tok-punto1');
ok(r.status === 'success' && r.credencial === 'ATC-0427' && r.persona === '' && /^Ingreso temporal registrado a las 06:10 · ATC-0427\.$/.test(r.message), r.message);
let fila = sql(`SELECT CONCAT_WS('|', tipo, credencial, clave, nombre, identificacion, lugar, usuario, usuario_nombre, turno_fecha, turno, origen) FROM accesos_temporales WHERE uid = '${U1}'`);
ok(fila === `E|ATC-0427|ATC427||foto|ACCESO|punto1|CASETA PUNTO 1|${hoy}|D|tarjeta`, 'se guarda la credencial, su llave, que se tomó la foto de la INE (sin nombre), quién y su turno: ' + fila);
r = await multipart({ action: 'ACCESO_TEMPORAL', uid: U1, tipo: 'entrada', credencial: 'ATC-0427', persona: JUAN, capturado: `${hoy} 06:10:00` }, 'tok-punto1');
ok(r.status === 'success' && r.duplicado === true && sql('SELECT COUNT(*) FROM accesos_temporales') === '1', 'el reenvío de la cola no lo duplica');
r = await post('ACCESOS_EXISTEN', 'tok-punto1', { uids: [U1, 'no-existe-000001'] });
ok(r.existen && r.existen[U1] && !r.existen['no-existe-000001'], 'ACCESOS_EXISTEN lo confirma (para quitarlo de la cola del teléfono)');
ok(sql('SELECT COUNT(*) FROM accesos_registros') === '0', 'no es una entrada con credencial de acceso: no entra en accesos_registros (ni en la base, ni en los totales)');

// Escrito a mano y sin señal (de la primera versión, con el nombre escrito): la cola lo sube con la llave de quien lo capturó; el
// número se completa con las letras de la regla
const U2 = uid('tmp');
r = await multipart({ action: 'ACCESO_TEMPORAL', uid: U2, tipo: 'entrada', credencial: '0428', persona: ANA, identificacion: 'escrito',
                      capturado: `${hoy} 07:00:00`, origen: 'manual', llave_envio: llave('punto2') });
ok(r.status === 'success' && sql(`SELECT CONCAT_WS('|', credencial, clave, usuario, nombre, identificacion, origen) FROM accesos_temporales WHERE uid = '${U2}'`) === `ATC-0428|ATC428|punto2|${ANA}|escrito|manual`,
   'con la llave de subida se guarda a nombre de quien lo capturó; «0428» → ATC-0428');
r = await multipart({ action: 'ACCESO_TEMPORAL', uid: uid('tmp'), tipo: 'entrada', credencial: 'ATC-0429', persona: ANA, llave_envio: 'Lno-existe' });
ok(r.http === 401 && r.codigo === 'LLAVE', 'una llave inventada no sirve');

// ── Salida: sólo la credencial temporal; se junta con su ingreso ──
const U3 = uid('tmp');
r = await tmp('tok-punto2', { uid: U3, tipo: 'salida', credencial: 'atc 427', capturado: `${hoy} 09:00:00` });
ok(r.status === 'success' && r.credencial === 'ATC-0427' && r.persona === '' && r.ingreso === `${hoy} 06:10:00`
   && /^Salida temporal registrada a las 09:00 · ATC-0427\.$/.test(r.message), 'la salida se junta con su ingreso («atc 427» se escribe como su ingreso, ATC-0427): ' + r.message);
r = await tmp('tok-punto2', { tipo: 'salida', credencial: 'ATC-0999', capturado: `${hoy} 09:05:00` });
ok(r.status === 'success' && r.persona === '' && r.ingreso === '' && /No tenía ingreso registrado\./.test(r.message), 'una salida sin ingreso se guarda y lo dice: ' + r.message);

// Sin turno de guardia (Administración): la salida va al turno de su ingreso (la noche de ayer)
await tmp('tok-noche1', { tipo: 'entrada', credencial: 'ATC-0430', persona: 'PEDRO VEGA CRUZ', identificacion: 'ine_frente', capturado: `${AYER} 22:00:00` });
r = await tmp('tok-admin', { tipo: 'salida', credencial: 'ATC-0430', capturado: `${hoy} 08:30:00` });
ok(r.status === 'success' && r.turno === `${AYER}-N` && r.persona === 'PEDRO VEGA CRUZ', 'sin turno de guardia, la salida va al turno de su ingreso (y lleva el nombre de un ingreso de la primera versión): ' + r.turno);
// Entró anoche y no registró su salida: después del reinicio de las 05:30 ya no cuenta como dentro
await tmp('tok-noche1', { tipo: 'entrada', credencial: 'ATC-0431', persona: 'LAURA SOTO RIOS', identificacion: 'ine_frente', capturado: `${AYER} 23:00:00` });

// ── En planta: los que están dentro con credencial temporal, aparte ──
r = await get('ACCESOS_EN_PLANTA', 'tok-admin');
ok(r.status === 'success' && r.total === 0 && Array.isArray(r.temporales) && r.temporales.length === 1 && r.temporales[0].credencial === 'ATC-0428'
   && r.temporales[0].persona === ANA && r.temporales[0].minutos === 180, 'En planta: sólo ATC-0428 sigue dentro (ATC-0427 y ATC-0430 salieron; ATC-0431, sin salida, ya no cuenta tras el reinicio): '
   + JSON.stringify((r.temporales || []).map(x => x.credencial)));
r = await get('ACCESOS_EN_PLANTA', 'tok-punto1');
ok(r.status === 'error', 'la caseta no consulta En planta (ve los temporales en su copia)');

// ── La lista del turno: van aparte, con cada salida junto a su ingreso ──
r = await get('LISTAR_ACCESOS', 'tok-punto1');
const t = r.temporales || [];
const sal = t.find(x => x.uid === U3), ing = t.find(x => x.uid === U1);
ok(r.status === 'success' && t.length === 4 && r.registros.length === 0 && r.totales[`${hoy}-D`].entrada === 0,
   'LISTAR_ACCESOS trae los 4 temporales del turno de día, sin tocar los registros ni los totales: ' + t.map(x => x.tipo + ' ' + x.credencial).join(', '));
ok(sal && sal.ingreso === `${hoy} 06:10:00` && sal.minutos === 170 && sal.persona === '' && ing && ing.salida === `${hoy} 09:00:00` && ing.identificacion === 'foto',
   'la salida dice a qué hora entró y cuánto estuvo; el ingreso, a qué hora salió');
ok(t.find(x => x.credencial === 'ATC-0999')?.sin_ingreso === true, 'la salida sin ingreso queda marcada');
ok(sal && sal.puede_borrar === false && ing && ing.puede_borrar === true, 'cada quien borra lo suyo: punto1 su ingreso, no la salida de punto2');

// ── La copia de cada tableta: los temporales de las últimas horas, sólo si cambiaron ──
r = await post('ACCESOS_COPIA', 'tok-punto1', {});
ok(r.status === 'success' && typeof r.tmp_v === 'string' && Array.isArray(r.temporales) && r.temporales.length === 7, 'la copia trae los temporales de las últimas 36 h (7, también los de anoche) y su versión ' + r.tmp_v);
const v1 = r.tmp_v;
r = await post('ACCESOS_COPIA', 'tok-punto1', { tmp_v: v1 });
ok(r.status === 'success' && r.tmp_v === v1 && r.temporales === undefined, 'sin cambios no se vuelven a mandar');
const U4 = uid('tmp');
await tmp('tok-punto2', { uid: U4, tipo: 'entrada', credencial: 'ATC-0432', persona: 'MARIO DIAZ LUNA', identificacion: 'ine_frente', capturado: `${hoy} 09:30:00` });
r = await post('ACCESOS_COPIA', 'tok-punto1', { tmp_v: v1 });
ok(r.tmp_v !== v1 && r.temporales?.length === 8 && r.temporales[0].uid === U4, 'con uno nuevo, cambia la versión y llegan (el más reciente primero)');

// ── Eliminar: quien lo registró (en sus primeras horas) o Administración ──
const idSal = +sql(`SELECT id FROM accesos_temporales WHERE uid = '${U3}'`);
r = await post('TEMPORAL_ELIMINAR', 'tok-punto1', { id: idSal });
ok(r.status === 'error' && /Sólo quien lo registró/.test(r.message), 'punto1 no borra la salida de punto2');
r = await post('TEMPORAL_ELIMINAR', 'tok-punto2', { id: idSal });
ok(r.status === 'success' && r.message === 'Salida temporal eliminada.' && sql(`SELECT COUNT(*) FROM accesos_temporales WHERE id = ${idSal}`) === '0', 'punto2 borra su salida: ' + r.message);
r = await get('ACCESOS_EN_PLANTA', 'tok-admin');
ok(r.temporales.map(x => x.credencial).sort().join(',') === 'ATC-0427,ATC-0428,ATC-0432', 'sin esa salida, ATC-0427 vuelve a estar dentro');
const idU4 = +sql(`SELECT id FROM accesos_temporales WHERE uid = '${U4}'`);
r = await post('TEMPORAL_ELIMINAR', 'tok-admin', { id: idU4 });
ok(r.status === 'success', 'Administración borra cualquiera');
r = await get('TEMPORAL_ELIMINAR', 'tok-admin', { id: idU4 });
ok(r.http === 405, 'borrar sólo por POST');

// ── PDF de datos del turno: una tabla aparte, aunque el turno no tenga registros con credencial de acceso ──
r = await post('ACCESOS_PDF_DATOS', 'tok-admin', { turno: `${hoy}-D` });
let txt = r.url ? textoPdf(await bajar(r.url)) : '';
const seccion = txt.slice(txt.indexOf('Credenciales temporales'));
ok(r.status === 'success' && /Credenciales temporales · 3 ingresos · 2 sin salida/.test(seccion) && /se queda en el teléfono de quien lo registró/.test(seccion)
   && /Credencial Ingreso Salida Tiempo dentro Registró/.test(seccion) && /ATC-0427 06:10 Sin salida CASETA PUNTO 1/.test(seccion)
   && /ATC-0428 ANA SOFIA RUIZ PAEZ 07:00 Sin salida CASETA PUNTO 2/.test(seccion) && /Sin ingreso/.test(seccion),
   'el PDF de datos del turno trae la tabla de credenciales temporales, con quién registró (la foto de la INE está en su teléfono): ' + (r.message || seccion.slice(0, 600)));

// ── Días omitidos (pruebas): lo de ese periodo no cuenta en ningún lado ──
r = await post('OMITIR', 'tok-admin', { fecha: hoy, desde: '06:00', hasta: '07:30', motivo: 'Pruebas', aplicar: true });
ok(r.status === 'success' && /Listo: 2 movimientos con credencial temporal ya no cuentan/.test(r.message), 'se omite de 06:00 a 07:30: ' + (r.message || ''));
r = await get('ACCESOS_EN_PLANTA', 'tok-admin');
ok(r.temporales.length === 0, 'En planta ya no trae los ingresos de ese periodo: ' + JSON.stringify(r.temporales.map(x => x.credencial)));
r = await get('LISTAR_ACCESOS', 'tok-admin', { turnos: `${hoy}-D` });
ok(r.temporales.length === 1 && r.temporales[0].credencial === 'ATC-0999', 'ni la lista del turno (queda sólo la salida de las 09:05): ' + r.temporales.map(x => x.credencial).join(','));

// ── Credenciales de 3 dígitos («ATC-003») y de 4 («ATC-0100»): se escriben como vienen; la llave no lleva ceros ──
r = await get('ACCESOS_TARJETA_REGLAS', 'tok-punto1');
ok(JSON.stringify(r.reglas?.temporal?.digitos) === '[3,4]', 'la regla dice de 3 a 4 dígitos: ' + JSON.stringify(r.reglas?.temporal));
r = await tmp('tok-punto1', { tipo: 'entrada', credencial: 'ATC-003', identificacion: 'foto', capturado: `${hoy} 09:40:00` });
ok(r.status === 'success' && r.credencial === 'ATC-003', '«ATC-003» (3 dígitos) se guarda como está impresa: ' + r.credencial);
r = await tmp('tok-punto2', { tipo: 'salida', credencial: '3', origen: 'manual', capturado: `${hoy} 09:50:00` });
ok(r.status === 'success' && r.credencial === 'ATC-003' && r.ingreso === `${hoy} 09:40:00`, 'su salida escrita a mano («3») es la de la ATC-003: ' + r.credencial);
r = await tmp('tok-punto1', { tipo: 'entrada', credencial: 'ATC 0100', identificacion: 'foto', capturado: `${hoy} 09:41:00` });
const r2 = await tmp('tok-punto2', { tipo: 'salida', credencial: '100', origen: 'manual', capturado: `${hoy} 09:51:00` });
ok(r.credencial === 'ATC-0100' && r2.credencial === 'ATC-0100' && r2.ingreso === `${hoy} 09:41:00`, '«ATC 0100» (4 dígitos) y su salida escrita «100» se escriben igual: ' + r.credencial + ' · ' + r2.credencial);
r = await tmp('tok-punto1', { tipo: 'entrada', credencial: '7', identificacion: 'foto', capturado: `${hoy} 09:42:00` });
ok(r.credencial === 'ATC-007', 'con menos dígitos de los de la regla se completa con ceros: «7» → ' + r.credencial);
r = await tmp('tok-punto1', { tipo: 'entrada', credencial: '00055', identificacion: 'foto', capturado: `${hoy} 09:43:00` });
ok(r.credencial === 'ATC-0055', 'con ceros de más se le quitan: «00055» → ' + r.credencial);
ok(sql(`SELECT GROUP_CONCAT(DISTINCT clave ORDER BY clave) FROM accesos_temporales WHERE capturado >= '${hoy} 09:40:00'`) === 'ATC100,ATC3,ATC55,ATC7', 'la llave nunca lleva ceros a la izquierda');

console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTodo bien');
process.exit(fallas ? 1 : 0);
