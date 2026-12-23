// API de las observaciones (botón OBSERVACIÓN de la caseta: lo que se le pidió quitarse a alguien; informativas y permanentes)
// contra la copia local con base de prueba. Personas inventadas. El servidor «a las 10:00» de hoy (X-Prueba-Ahora).
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const A = 'http://localhost:8794/controlaccesos-cdu/api/index.php';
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
  for (const [k, v] of Object.entries(campos)) fd.append(k, Array.isArray(v) ? v.join(',') : v);
  const h = { 'X-Prueba-Ahora': AHORA };
  if (tok) h.Authorization = 'Bearer ' + tok;
  const r = await fetch(A, { method: 'POST', headers: h, body: fd });
  return Object.assign(await r.json(), { http: r.status });
};
const llave = u => 'L' + createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);
let n = 0;
const uid = p => `${p}-${String(++n).padStart(10, '0')}`;
const obs = (tok, campos) => post('ACCESO_OBSERVACION', tok, { uid: uid('obs'), capturado: `${hoy} 06:10:00`, origen: 'tarjeta', ...campos });

// La base del personal (inventada)
await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'Ramiro Esteban Villarreal Duarte', empresa: 'Montajes del Golfo' });
await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00288', nombre: 'Lucia Mendez Rios', empresa: 'Montajes del Golfo' });
await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00289', nombre: 'Pedro Vega Cruz' });

// ── Validaciones ──
let r = await obs('tok-punto1', { codigo: '', articulos: ['CADENA'] });
ok(r.status === 'error' && /Falta el ID/.test(r.message), 'sin ID no hay observación: ' + r.message);
r = await obs('tok-punto1', { codigo: '00287' });
ok(r.status === 'error' && /Marca qué trae o escribe/.test(r.message), 'sin artículos ni comentario: ' + r.message);
r = await obs('tok-punto1', { codigo: '00287', articulos: ['OTRO'] });
ok(r.status === 'error' && /marcaste «Otro»/.test(r.message), '«Otro» sin decir qué es: ' + r.message);
r = await post('ACCESO_OBSERVACION', 'tok-punto1', { uid: 'x', codigo: '00287', articulos: ['CADENA'] });
ok(r.status === 'error' && /identificador/.test(r.message), 'sin identificador: ' + r.message);
r = await get('ACCESO_OBSERVACION', 'tok-punto1', { uid: uid('obs'), codigo: '00287', articulos: 'CADENA' });
ok(r.http === 405, 'por GET no se guarda (un enlace no registra nada)');
for (const tok of ['tok-cliente', 'tok-medico', 'tok-nomina', 'tok-lista1']) {
  r = await obs(tok, { codigo: '00287', articulos: ['CADENA'] });
  ok(r.http === 403 && r.status === 'error', `${tok.slice(4)} no hace observaciones`);
}

// ── El guardia de la entrada: RAMIRO trae cadena y reloj ──
const U1 = 'obs-entrada-0000000001';
r = await multipart({ action: 'ACCESO_OBSERVACION', uid: U1, codigo: '00287', articulos: ['CADENA', 'RELOJ'], comentario: 'Se quitó la cadena y el reloj y los guardó en su mochila',
                      capturado: `${hoy} 06:10:00`, origen: 'tarjeta', nombre_leido: 'RAMIRO ESTEBAN VILLARREAL DUARTE', nombre_fiable: '1', lugar: 'ACCESO' }, 'tok-punto1');
ok(r.status === 'success' && r.persona === 'RAMIRO ESTEBAN VILLARREAL DUARTE' && /Observación guardada: Cadena o collar · Reloj · RAMIRO/.test(r.message), r.message);
const fila1 = sql(`SELECT CONCAT_WS('|', codigo, clave, nombre, articulos, comentario, lugar, usuario, turno_fecha, turno, origen) FROM accesos_observaciones WHERE uid = '${U1}'`);
ok(fila1 === `00287|287|RAMIRO ESTEBAN VILLARREAL DUARTE|CADENA,RELOJ|Se quitó la cadena y el reloj y los guardó en su mochila|ACCESO|punto1|${hoy}|D|tarjeta`,
   'se guarda con el nombre de la base, los artículos, el comentario, quién y su turno: ' + fila1);
ok(sql(`SELECT CONCAT(clase, '|', resultado) FROM accesos_lecturas WHERE uid = '${U1}'`) === 'O|CONFIRMADO', 'lo que leyó la cámara queda como evidencia (y confirma el ID)');
r = await multipart({ action: 'ACCESO_OBSERVACION', uid: U1, codigo: '00287', articulos: 'CADENA', capturado: `${hoy} 06:10:00` }, 'tok-punto1');
ok(r.status === 'success' && r.duplicado === true && sql(`SELECT COUNT(*) FROM accesos_observaciones`) === '1', 'el reenvío de la cola no la duplica');
r = await post('ACCESOS_EXISTEN', 'tok-punto1', { uids: [U1, 'no-existe-000001'] });
ok(r.existen && r.existen[U1] && !r.existen['no-existe-000001'], 'ACCESOS_EXISTEN la confirma (para quitarla de la cola del teléfono)');
ok(sql("SELECT COUNT(*) FROM accesos_registros") === '0', 'no es una entrada ni una salida');

// Sin señal: la sube la cola con la llave de quien la hizo, aunque su sesión se haya cerrado
const U2 = uid('obs');
r = await multipart({ action: 'ACCESO_OBSERVACION', uid: U2, codigo: '0288', articulos: 'PULSERA,GORRA', comentario: '', capturado: `${hoy} 06:20:00`,
                      origen: 'manual', llave_envio: llave('punto1') });
ok(r.status === 'success' && sql(`SELECT CONCAT_WS('|', usuario, nombre, articulos, origen) FROM accesos_observaciones WHERE uid = '${U2}'`) === 'punto1|LUCIA MENDEZ RIOS|PULSERA,GORRA|manual',
   'con la llave de subida se guarda a nombre de quien la hizo (y una clave que no está en la regla se guarda igual)');
r = await multipart({ action: 'ACCESO_OBSERVACION', uid: uid('obs'), codigo: '0288', articulos: 'PULSERA', llave_envio: 'Lno-existe' });
ok(r.http === 401 && r.codigo === 'LLAVE', 'una llave inventada no sirve');
// Alguien que no está en la base: sin nombre (lo leído queda sólo como evidencia)
const U3 = uid('obs');
r = await multipart({ action: 'ACCESO_OBSERVACION', uid: U3, codigo: '00777', articulos: 'ANILLO', capturado: `${hoy} 07:00:00`, origen: 'tarjeta',
                      nombre_leido: 'OSCAR DANIEL IBARRA FLORES', nombre_fiable: '1' }, 'tok-punto1');
ok(r.status === 'success' && r.persona === '' && sql(`SELECT nombre FROM accesos_observaciones WHERE uid = '${U3}'`) === '', 'de quien no está en la base no se guarda nombre');
// Una de AYER: las observaciones son permanentes (no se cierran ni vencen)
sql(`INSERT INTO accesos_observaciones (uid, fecha, capturado, recibido, turno_fecha, turno, lugar, codigo, clave, nombre, articulos, usuario, usuario_nombre)
     VALUES ('obs-vieja-000000001', '${AYER}', '${AYER} 14:00:00', '${AYER} 14:00:00', '${AYER}', 'D', 'ACCESO', '00289', '289', 'PEDRO VEGA CRUZ', 'RELOJ', 'punto1', 'CASETA PUNTO 1')`);

// ── Todos los teléfonos las tienen TODAS (llegan con la consulta de cada minuto; sólo viaja lo que les falta) ──
const sinc = (tok = 'tok-punto2', v = '', desde = 0) => get('ACCESOS_ALERTAS_16H', tok, { obs_v: v, obs_desde: desde });
const maxId = lista => Math.max(0, ...lista.map(x => +x.id || 0));
r = await sinc();
let l = r.observaciones || [];
const de = (lista, u) => lista.filter(x => x.uid === u)[0] || {};
ok(r.status === 'success' && l.length === 4 && l.some(x => x.uid === 'obs-vieja-000000001') && /^4\.\d+\.\d+\.\d+$/.test(r.obs_v || ''),
   'la primera vez llegan todas, también la de ayer (son permanentes): ' + l.map(x => x.codigo).join(',') + ' · versión ' + r.obs_v);
ok(de(l, U1).persona === 'RAMIRO ESTEBAN VILLARREAL DUARTE' && de(l, U1).nombre === 'CASETA PUNTO 1' && de(l, U1).comentario.startsWith('Se quitó')
   && de(l, U1).capturado === `${hoy} 06:10:00` && (de(l, U1).articulos || []).join() === 'CADENA,RELOJ' && de(l, U1).id > 0,
   'con lo que trae, quién es, quién la anotó y cuándo');
ok((de(l, U2).articulos || []).join() === 'PULSERA,GORRA' && de(l, U3).en_base === false && de(l, U3).persona === 'OSCAR DANIEL IBARRA FLORES',
   'una clave que no está en la regla llega tal cual; de quien no está en la base, lo leído (marcado: en_base false)');
ok(!('usuario' in de(l, U1)) && !('texto' in de(l, U1)) && !('revision' in de(l, U1)) && !('salio' in de(l, U1)), 'sólo lo necesario');
let v = r.obs_v, desde = maxId(l);
r = await sinc('tok-punto2', v, desde);
ok(r.obs_sin_cambios === true && !r.observaciones && !r.obs_nuevas, 'si no cambió, sólo se dice (pocos datos)');
// Otra nueva: sólo viaja la nueva
const U4 = uid('obs');
r = await obs('tok-punto3', { uid: U4, codigo: '00289', articulos: ['ARETES'], comentario: 'Arracadas' });
r = await sinc('tok-punto2', v, desde);
ok(!r.observaciones && (r.obs_nuevas || []).length === 1 && r.obs_nuevas[0].uid === U4 && r.obs_v !== v && /^5\./.test(r.obs_v), 'llega una nueva: sólo viaja la nueva');
v = r.obs_v; desde = maxId(r.obs_nuevas);
r = await sinc('tok-admin');
ok((r.observaciones || []).length === 5, 'Administración también las recibe');
for (const tok of ['tok-cliente', 'tok-medico']) ok((await sinc(tok)).http === 403, `${tok.slice(4)} no las recibe`);
// Una página de la primera versión (manda obs_firma) se queda sin ninguna: ya no pregunta «¿cumplió?» a la salida
r = await get('ACCESOS_ALERTAS_16H', 'tok-punto2', { obs_firma: 'a1b2c3' });
ok(Array.isArray(r.observaciones) && r.observaciones.length === 0 && r.obs_firma === 'informativas', 'una página de la primera versión ya no recibe observaciones «abiertas»');
r = await get('ACCESOS_ALERTAS_16H', 'tok-punto2', { obs_firma: 'informativas' });
ok(r.obs_sin_cambios === true && !r.observaciones, '…y después sólo se le dice que no cambió');

// ── RAMIRO sale a comer y vuelve: la observación sigue (no se cierra) ──
await multipart({ action: 'ACCESO_REGISTRAR', uid: 'reg-salida-0000000001', tipo: 'salida', capturado: `${hoy} 12:00:00`, codigo: '00287', origen: 'tarjeta', lugar: 'ACCESO' }, 'tok-punto2');
await multipart({ action: 'ACCESO_REGISTRAR', uid: 'reg-entrada-000000001', tipo: 'entrada', capturado: `${hoy} 12:40:00`, codigo: '00287', origen: 'tarjeta', lugar: 'ACCESO' }, 'tok-punto2');
AHORA = `${hoy} 12:45:00`;
r = await sinc('tok-punto2', v, desde);
ok(r.obs_sin_cambios === true, 'sus salidas y entradas no cambian nada: la observación sigue para todos los teléfonos');

// ── Una revisión de un teléfono con la primera versión (quedó en su cola): se guarda y no cambia nada ──
const R1 = uid('rev');
r = await multipart({ action: 'OBSERVACION_REVISAR', uid: R1, observacion_uid: U1, resultado: 'N', nota: 'Traía el reloj puesto', capturado: `${hoy} 12:00:00`,
                      registro_uid: 'reg-salida-0000000001' }, 'tok-punto2');
ok(r.status === 'success' && sql(`SELECT COUNT(*) FROM accesos_revisiones`) === '1', 'una revisión que quedó en la cola de un teléfono se guarda (no se atora)');
r = await multipart({ action: 'OBSERVACION_REVISAR', uid: R1, observacion_uid: U1, resultado: 'C' }, 'tok-punto2');
ok(r.duplicado === true && sql(`SELECT COUNT(*) FROM accesos_revisiones`) === '1', 'su reenvío no la duplica');
r = await post('ACCESOS_EXISTEN', '', { uids: [R1], llave_envio: llave('punto2') });
ok(r.existen && r.existen[R1], 'y la cola la confirma (con la llave)');
r = await sinc('tok-punto2', v, desde);
ok(r.obs_sin_cambios === true, 'la observación sigue igual: ya no se «cierra» con una revisión');

// ── Lo que ven Administración y los guardias ──
const turno = `${hoy}-D`;
r = await get('LISTAR_ACCESOS', 'tok-admin', { turnos: turno });
let o1 = de(r.observaciones || [], U1);
ok((r.observaciones || []).length === 4 && o1.texto === 'Cadena o collar · Reloj' && o1.nombre === 'CASETA PUNTO 1' && !('revision' in o1) && !('salio' in o1),
   'Administración ve las observaciones del turno (sin «revisión»)');
r = await get('LISTAR_ACCESOS', 'tok-punto2', { turnos: turno });
ok((r.observaciones || []).length === 4 && de(r.observaciones, U1).puede_borrar === false, 'los guardias ven las de todos (no las pueden borrar si no son suyas)');
r = await get('ACCESOS_PERSONA', 'tok-admin', { id: '289' });
ok((r.observaciones || []).length === 2 && r.observaciones.some(x => x.uid === 'obs-vieja-000000001'), 'en el historial de la persona: todas (también la de ayer)');

// ── Días omitidos (pruebas) ──
AHORA = `${hoy} 18:00:00`;
await multipart({ action: 'ACCESO_REGISTRAR', uid: 'reg-prueba-00000000001', tipo: 'entrada', capturado: `${hoy} 06:21:00`, codigo: '00289', origen: 'tarjeta', lugar: 'ACCESO' }, 'tok-punto2');
r = await post('OMITIR', 'tok-admin', { fecha: hoy, desde: '06:15', hasta: '06:30', aplicar: 1, motivo: 'PRUEBAS' });
ok(r.status === 'success', 'se omite de 06:15 a 06:30 (pruebas): ' + (r.message || ''));
r = await sinc('tok-punto2', v, desde);
ok(Array.isArray(r.observaciones) && !r.observaciones.some(x => x.uid === U2) && r.observaciones.some(x => x.uid === U3) && r.observaciones.length === 4,
   'con un periodo omitido, los teléfonos reciben la lista completa otra vez, sin la omitida');
v = r.obs_v; desde = maxId(r.observaciones);
ok(!(await get('LISTAR_ACCESOS', 'tok-admin', { turnos: turno })).observaciones.some(x => x.uid === U2), 'ni sale en la lista del turno');

// ── Quitarla (sólo si se anotó por error): quien la hizo, en sus primeras horas, o Administración ──
const idU3 = +sql(`SELECT id FROM accesos_observaciones WHERE uid = '${U3}'`);
r = await post('OBSERVACION_ELIMINAR', 'tok-punto2', { id: idU3 });
ok(r.status === 'error' && /Sólo quien la hizo/.test(r.message), 'otro guardia no la elimina');
r = await get('OBSERVACION_ELIMINAR', 'tok-punto1', { id: idU3 });
ok(r.http === 405, 'por GET no se elimina');
const idU1 = +sql(`SELECT id FROM accesos_observaciones WHERE uid = '${U1}'`);
r = await post('OBSERVACION_ELIMINAR', 'tok-admin', { id: idU1 });
ok(r.status === 'success' && sql(`SELECT COUNT(*) FROM accesos_observaciones WHERE uid = '${U1}'`) === '0'
   && sql(`SELECT COUNT(*) FROM accesos_revisiones WHERE observacion_uid = '${U1}'`) === '0' && sql(`SELECT COUNT(*) FROM accesos_lecturas WHERE uid = '${U1}'`) === '0',
   'Administración la elimina (con su evidencia y lo que tenía de la primera versión)');
r = await sinc('tok-punto2', v, desde);
ok(Array.isArray(r.observaciones) && !r.observaciones.some(x => x.uid === U1) && r.observaciones.length === 3, 'al quitar una, los teléfonos reciben la lista completa sin ella');
r = await post('OBSERVACION_ELIMINAR', 'tok-punto1', { id: idU3 });
ok(r.status === 'success', 'quien la hizo la elimina');

// ── Las reglas: la lista de «¿Qué trae?» llega con las del lector (ya no hay horas ni pausa) ──
r = await get('ACCESOS_TARJETA_REGLAS', 'tok-punto1');
const ro = (r.reglas || {}).observaciones || {};
ok(Array.isArray(ro.articulos) && ro.articulos.map(x => x.clave).join() === 'CADENA,PULSERA,RELOJ,ANILLO,ARETES,CASQUILLO,OTRO' && !('horas' in ro) && !('pausarContinuo' in ro),
   'las reglas traen los artículos de «¿Qué trae?»');

console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO BIEN');
process.exit(fallas ? 1 : 0);
