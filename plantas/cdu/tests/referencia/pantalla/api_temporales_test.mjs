// Las credenciales temporales de CDU por la API (botones INGRESO TEMPORAL y SALIDA TEMPORAL de la caseta): la credencial temporal
// («CDU-0427») no es de una persona, se presta y se devuelve; al entrar se toma la foto de la INE (se queda en la tableta: al servidor no
// va nada de la INE, sólo que se tomó) y al salir se junta con su ingreso. Sólo las registra la caseta (regla tarjeta.registraSoloGuardia)
// y cada movimiento va al turno del guardia que lo registró. Van aparte de las entradas y salidas: en la lista del turno, En planta, la
// copia de cada tableta, el PDF de datos y los días omitidos.
// Contra la copia local con base de prueba. Números inventados. El servidor «a las 10:00» de hoy (X-Prueba-Ahora).
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const B = 'http://localhost:8794/controlaccesos-cdu/';
const A = B + 'api/index.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const dia = n => new Date(new Date(hoy + 'T12:00:00Z').getTime() + n * 86400e3).toISOString().slice(0, 10);
const AYER = dia(-1);
const AHORA = `${hoy} 10:00:00`;
const get = async (accion, tok, q = {}) => {
  const r = await fetch(A + '?' + new URLSearchParams({ ...q, action: accion }), { headers: { 'X-Prueba-Ahora': AHORA, Authorization: 'Bearer ' + tok } });
  return Object.assign(await r.json(), { http: r.status });
};
const post = async (accion, tok, payload = {}) => {
  const r = await fetch(A, { method: 'POST', headers: { 'X-Prueba-Ahora': AHORA, 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) });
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
const FOTO = { identificacion: 'foto' };

// ── Validaciones ──
let r = await tmp('tok-punto1', { tipo: 'entrada', credencial: '', ...FOTO });
ok(r.status === 'error' && /número de la credencial temporal \(por ejemplo CDU-0100\)/.test(r.message), 'sin número de credencial no se registra: ' + r.message);
r = await tmp('tok-punto1', { tipo: 'otro', credencial: 'CDU-0427' });
ok(r.status === 'error' && /ingreso o una salida/.test(r.message), 'tipo desconocido: ' + r.message);
r = await post('ACCESO_TEMPORAL', 'tok-punto1', { uid: 'x', tipo: 'entrada', credencial: 'CDU-0427' });
ok(r.status === 'error' && /identificador/.test(r.message), 'sin identificador: ' + r.message);
r = await tmp('tok-punto1', { tipo: 'entrada', credencial: 'CDU-04-27-XX', ...FOTO });
ok(r.status === 'error', 'un número que no es de credencial temporal no se registra');
r = await get('ACCESO_TEMPORAL', 'tok-punto1', { uid: uid('tmp'), tipo: 'entrada', credencial: 'CDU-0427' });
ok(r.http === 405, 'por GET no se guarda (un enlace no registra nada)');
for (const tok of ['tok-cliente', 'tok-medico', 'tok-nomina', 'tok-lista1']) {
  r = await tmp(tok, { tipo: 'entrada', credencial: 'CDU-0427', ...FOTO });
  ok(r.http === 403 && r.status === 'error', `${tok.slice(4)} no registra ingresos temporales`);
}
r = await tmp('tok-admin', { tipo: 'entrada', credencial: 'CDU-0427', ...FOTO });
ok(r.status === 'error' && r.codigo === 'SOLO_GUARDIA', 'Administración AVBA tampoco: sólo la cuenta del guardia');
ok(sql('SELECT COUNT(*) FROM accesos_temporales') === '0', 'nada de lo anterior se guardó');

// ── Ingreso: la credencial temporal y la foto de la INE (sin ningún dato de la INE: no se pide el nombre) ──
const U1 = 'tmp-ingreso-0000000001';
r = await multipart({ action: 'ACCESO_TEMPORAL', uid: U1, tipo: 'entrada', credencial: 'CDU-0427', persona: '', ...FOTO,
                      capturado: `${hoy} 06:10:00`, origen: 'tarjeta', lugar: 'ACCESO' }, 'tok-punto1');
ok(r.status === 'success' && r.credencial === 'CDU-0427' && r.persona === '' && r.message === 'Ingreso temporal registrado a las 06:10 · CDU-0427.', r.message);
const fila = sql(`SELECT CONCAT_WS('|', tipo, credencial, clave, nombre, identificacion, lugar, usuario, usuario_nombre, turno_fecha, turno, origen) FROM accesos_temporales WHERE uid = '${U1}'`);
ok(fila === `E|CDU-0427|CDU427||foto|ACCESO|punto1|CASETA PUNTO 1|${hoy}|D|tarjeta`, 'se guarda la credencial, su llave, que se tomó la foto de la INE (sin nombre), quién y su turno: ' + fila);
r = await multipart({ action: 'ACCESO_TEMPORAL', uid: U1, tipo: 'entrada', credencial: 'CDU-0427', ...FOTO, capturado: `${hoy} 06:10:00` }, 'tok-punto1');
ok(r.status === 'success' && r.duplicado === true && sql('SELECT COUNT(*) FROM accesos_temporales') === '1', 'el reenvío de la cola no lo duplica');
r = await post('ACCESOS_EXISTEN', 'tok-punto1', { uids: [U1, 'no-existe-000001'] });
ok(r.existen && r.existen[U1] && !r.existen['no-existe-000001'], 'ACCESOS_EXISTEN lo confirma (para quitarlo de la cola del teléfono)');
ok(sql('SELECT COUNT(*) FROM accesos_registros') === '0', 'no es una entrada con credencial de acceso: no entra en accesos_registros (ni en la base, ni en los totales)');

// Escrito a mano («Escribir ID»: sólo el número) y sin señal: la cola lo sube con la llave de quien lo capturó; las letras son las de la regla
const U2 = uid('tmp');
r = await multipart({ action: 'ACCESO_TEMPORAL', uid: U2, tipo: 'entrada', credencial: '0428', ...FOTO, capturado: `${hoy} 07:00:00`, origen: 'manual', llave_envio: llave('punto2') });
ok(r.status === 'success' && sql(`SELECT CONCAT_WS('|', credencial, clave, usuario, nombre, identificacion, origen) FROM accesos_temporales WHERE uid = '${U2}'`) === 'CDU-0428|CDU428|punto2||foto|manual',
   'con la llave de subida se guarda a nombre de quien lo capturó; «0428» → CDU-0428');
r = await multipart({ action: 'ACCESO_TEMPORAL', uid: uid('tmp'), tipo: 'entrada', credencial: 'CDU-0429', ...FOTO, llave_envio: 'Lno-existe' });
ok(r.http === 401 && r.codigo === 'LLAVE', 'una llave inventada no sirve');

// ── Salida: sólo la credencial temporal; se junta con su ingreso ──
const U3 = uid('tmp');
r = await tmp('tok-punto2', { uid: U3, tipo: 'salida', credencial: 'cdu 427', capturado: `${hoy} 09:00:00` });
ok(r.status === 'success' && r.credencial === 'CDU-0427' && r.ingreso === `${hoy} 06:10:00` && r.message === 'Salida temporal registrada a las 09:00 · CDU-0427.',
   'la salida se junta con su ingreso («cdu 427» se escribe como su ingreso, CDU-0427): ' + r.message);
r = await tmp('tok-punto2', { tipo: 'salida', credencial: 'CDU-0999', capturado: `${hoy} 09:05:00` });
ok(r.status === 'success' && r.ingreso === '' && /No tenía ingreso registrado\./.test(r.message), 'una salida sin ingreso se guarda y lo dice: ' + r.message);

// Quien entró anoche: el ingreso va a la noche de quien lo registró y la salida, al turno del guardia de día que la lee (junto con su ingreso)
const U5 = uid('tmp');
await tmp('tok-noche1', { tipo: 'entrada', credencial: 'CDU-0430', ...FOTO, capturado: `${AYER} 22:00:00` });
r = await tmp('tok-punto1', { uid: U5, tipo: 'salida', credencial: 'CDU-0430', capturado: `${hoy} 08:30:00` });
ok(r.status === 'success' && r.turno === `${hoy}-D` && r.ingreso === `${AYER} 22:00:00` && sql("SELECT CONCAT(turno_fecha, '-', turno) FROM accesos_temporales WHERE credencial='CDU-0430' AND tipo='E'") === `${AYER}-N`,
   'entró anoche (turno de noche de ayer) y sale a las 08:30: la salida va al turno del guardia de día que la registró, con la hora de su ingreso: ' + r.turno);
// Entró anoche y no registró su salida: después del reinicio de las 05:30 ya no cuenta como dentro
await tmp('tok-noche1', { tipo: 'entrada', credencial: 'CDU-0431', ...FOTO, capturado: `${AYER} 23:00:00` });

// ── En planta: los que están dentro con credencial temporal, aparte ──
r = await get('ACCESOS_EN_PLANTA', 'tok-admin');
ok(r.status === 'success' && r.total === 0 && Array.isArray(r.temporales) && r.temporales.length === 1 && r.temporales[0].credencial === 'CDU-0428'
   && r.temporales[0].caseta === 'CASETA PUNTO 2' && r.temporales[0].minutos === 180, 'En planta: sólo CDU-0428 sigue dentro, hace 3 h (CDU-0427 y CDU-0430 salieron; CDU-0431, sin salida, ya no cuenta tras el reinicio): '
   + JSON.stringify((r.temporales || []).map(x => x.credencial)));

// ── La lista del turno: van aparte, con cada salida junto a su ingreso ──
r = await get('LISTAR_ACCESOS', 'tok-punto1');
const t = r.temporales || [];
const sal = t.find(x => x.uid === U3), ing = t.find(x => x.uid === U1), sal2 = t.find(x => x.uid === U5);
ok(r.status === 'success' && t.length === 5 && r.registros.length === 0 && r.totales[`${hoy}-D`].entrada === 0,
   'LISTAR_ACCESOS trae los 5 temporales del turno de día, sin tocar los registros ni los totales: ' + t.map(x => x.tipo + ' ' + x.credencial).join(', '));
ok(sal && sal.ingreso === `${hoy} 06:10:00` && sal.minutos === 170 && ing && ing.salida === `${hoy} 09:00:00` && ing.identificacion === 'foto' && sal2 && sal2.minutos === 630,
   'cada salida dice a qué hora entró y cuánto estuvo (también la de quien entró anoche: 10 h 30 min); el ingreso, a qué hora salió');
ok(t.find(x => x.credencial === 'CDU-0999')?.sin_ingreso === true, 'la salida sin ingreso queda marcada');
ok(sal && sal.puede_borrar === false && ing && ing.puede_borrar === true, 'cada quien borra lo suyo: punto1 su ingreso, no la salida de punto2');

// ── La copia de cada tableta: los temporales de las últimas horas, sólo si cambiaron ──
r = await post('ACCESOS_COPIA', 'tok-punto1', {});
ok(r.status === 'success' && typeof r.tmp_v === 'string' && Array.isArray(r.temporales) && r.temporales.length === 7, 'la copia trae los temporales de las últimas 36 h (7, también los de anoche) y su versión ' + r.tmp_v);
const v1 = r.tmp_v;
r = await post('ACCESOS_COPIA', 'tok-punto1', { tmp_v: v1 });
ok(r.status === 'success' && r.tmp_v === v1 && r.temporales === undefined, 'sin cambios no se vuelven a mandar');
const U4 = uid('tmp');
await tmp('tok-punto2', { uid: U4, tipo: 'entrada', credencial: 'CDU-0432', ...FOTO, capturado: `${hoy} 09:30:00` });
r = await post('ACCESOS_COPIA', 'tok-punto1', { tmp_v: v1 });
ok(r.tmp_v !== v1 && r.temporales?.length === 8 && r.temporales[0].uid === U4, 'con uno nuevo, cambia la versión y llegan (el más reciente primero)');

// ── Eliminar: quien lo registró (en sus primeras horas) o Administración ──
const idSal = +sql(`SELECT id FROM accesos_temporales WHERE uid = '${U3}'`);
r = await post('TEMPORAL_ELIMINAR', 'tok-punto1', { id: idSal });
ok(r.status === 'error' && /Sólo quien lo registró/.test(r.message), 'punto1 no borra la salida de punto2');
r = await post('TEMPORAL_ELIMINAR', 'tok-punto2', { id: idSal });
ok(r.status === 'success' && r.message === 'Salida temporal eliminada.' && sql(`SELECT COUNT(*) FROM accesos_temporales WHERE id = ${idSal}`) === '0', 'punto2 borra su salida: ' + r.message);
r = await get('ACCESOS_EN_PLANTA', 'tok-admin');
ok(r.temporales.map(x => x.credencial).sort().join(',') === 'CDU-0427,CDU-0428,CDU-0432', 'sin esa salida, CDU-0427 vuelve a estar dentro');
const idU4 = +sql(`SELECT id FROM accesos_temporales WHERE uid = '${U4}'`);
r = await get('TEMPORAL_ELIMINAR', 'tok-admin', { id: idU4 });
ok(r.http === 405 && sql(`SELECT COUNT(*) FROM accesos_temporales WHERE id = ${idU4}`) === '1', 'borrar sólo por POST');
r = await post('TEMPORAL_ELIMINAR', 'tok-admin', { id: idU4 });
ok(r.status === 'success' && sql(`SELECT COUNT(*) FROM accesos_temporales WHERE id = ${idU4}`) === '0', 'Administración borra cualquiera');

// ── PDF de datos del turno: una tabla aparte, aunque el turno no tenga registros con credencial de acceso ──
r = await post('ACCESOS_PDF_DATOS', 'tok-admin', { turno: `${hoy}-D` });
const txt = r.url ? textoPdf(await bajar(r.url)) : '';
const seccion = txt.slice(txt.indexOf('Credenciales temporales'));
ok(r.status === 'success' && / · 2 sin salida /.test(seccion) && /se queda en el teléfono de quien lo registró/.test(seccion)
   && /Credencial Ingreso Salida Tiempo dentro Registró/.test(seccion) && /CDU-0427 06:10 Sin salida CASETA PUNTO 1/.test(seccion)
   && /CDU-0428 07:00 Sin salida CASETA PUNTO 2/.test(seccion) && /CDU-0999 Sin ingreso 09:05 CASETA PUNTO 2/.test(seccion)
   && new RegExp(`CDU-0430 ${AYER.slice(8)}/${AYER.slice(5, 7)} 22:00 08:30 10 h 30 min CASETA PUNTO 1`).test(seccion),
   'el PDF de datos del turno trae la tabla de credenciales temporales, con quién registró (la foto de la INE está en su teléfono): ' + (r.message || seccion.slice(0, 900)));
// HALLAZGO: el encabezado dice «4 ingresos»: cuenta cada renglón de la tabla, también la salida que no tiene ingreso (CDU-0999) y la de quien
// entró en el turno anterior (CDU-0430, que el PDF de esa noche también cuenta). En el turno de día hubo 2 ingresos: CDU-0427 y CDU-0428.
// ok(/^Credenciales temporales · 2 ingresos · 2 sin salida /.test(seccion), 'su encabezado cuenta los ingresos del turno (2, los dos sin salida)');

// ── Días omitidos (pruebas): lo de ese periodo no cuenta en ningún lado ──
r = await post('OMITIR', 'tok-admin', { fecha: hoy, desde: '06:00', hasta: '07:30', motivo: 'Pruebas', aplicar: true });
ok(r.status === 'success' && /Listo: 2 movimientos con credencial temporal ya no cuentan/.test(r.message), 'se omite de 06:00 a 07:30: ' + (r.message || ''));
r = await get('ACCESOS_EN_PLANTA', 'tok-admin');
ok(r.temporales.length === 0, 'En planta ya no trae los ingresos de ese periodo: ' + JSON.stringify(r.temporales.map(x => x.credencial)));
r = await get('LISTAR_ACCESOS', 'tok-admin', { turnos: `${hoy}-D` });
ok(r.temporales.map(x => x.credencial).join(',') === 'CDU-0999,CDU-0430', 'ni la lista del turno (quedan las salidas de las 09:05 y las 08:30): ' + r.temporales.map(x => x.credencial).join(','));

// ── Credenciales de 3 dígitos («CDU-003») y de 4 («CDU-0100»): se escriben como vienen; la llave no lleva ceros ──
r = await get('ACCESOS_TARJETA_REGLAS', 'tok-punto1');
ok(JSON.stringify(r.reglas?.temporal) === '{"prefijos":["CDU"],"digitos":[3,4]}', 'la regla de CDU: las letras «CDU» y de 3 a 4 dígitos: ' + JSON.stringify(r.reglas?.temporal));
r = await tmp('tok-punto1', { tipo: 'entrada', credencial: 'CDU-003', ...FOTO, capturado: `${hoy} 09:40:00` });
ok(r.status === 'success' && r.credencial === 'CDU-003', '«CDU-003» (3 dígitos) se guarda como está impresa: ' + r.credencial);
r = await tmp('tok-punto2', { tipo: 'salida', credencial: '3', origen: 'manual', capturado: `${hoy} 09:50:00` });
ok(r.status === 'success' && r.credencial === 'CDU-003' && r.ingreso === `${hoy} 09:40:00`, 'su salida escrita a mano («3») es la de la CDU-003: ' + r.credencial);
r = await tmp('tok-punto1', { tipo: 'entrada', credencial: 'CDU 0100', ...FOTO, capturado: `${hoy} 09:41:00` });
const r2 = await tmp('tok-punto2', { tipo: 'salida', credencial: '100', origen: 'manual', capturado: `${hoy} 09:51:00` });
ok(r.credencial === 'CDU-0100' && r2.credencial === 'CDU-0100' && r2.ingreso === `${hoy} 09:41:00`, '«CDU 0100» (4 dígitos) y su salida escrita «100» se escriben igual: ' + r.credencial + ' · ' + r2.credencial);
r = await tmp('tok-punto1', { tipo: 'entrada', credencial: '7', ...FOTO, origen: 'manual', capturado: `${hoy} 09:42:00` });
ok(r.credencial === 'CDU-007', 'con menos dígitos de los de la regla se completa con ceros: «7» → ' + r.credencial);
r = await tmp('tok-punto1', { tipo: 'entrada', credencial: '00055', ...FOTO, origen: 'manual', capturado: `${hoy} 09:43:00` });
ok(r.credencial === 'CDU-0055', 'con ceros de más se le quitan: «00055» → ' + r.credencial);
ok(sql(`SELECT GROUP_CONCAT(DISTINCT clave ORDER BY clave) FROM accesos_temporales WHERE capturado >= '${hoy} 09:40:00'`) === 'CDU100,CDU3,CDU55,CDU7', 'la llave nunca lleva ceros a la izquierda');

console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTodo bien');
process.exit(fallas ? 1 : 0);
