// Quitar una incidencia anotada por error o como PRUEBA (pedido del usuario: «Tengo un par de personas que tienen alcoholímetro
// positivo, pero eso es incorrecto, ya que los alcoholímetros se los pusimos como prueba… ¿cómo quito esos reportes? No hay una
// opción. Quiero que sea desde administrador»; y después: «El guardia deberá poder eliminar incidencias», regla
// tarjeta.incidenciasEliminables de api/plantas/cdu.json). Las incidencias acompañan a la persona un año en cada lectura: «Buscar
// persona» (ACCESOS_PERSONA) trae las del último año —las mismas que la caseta avisa al leer su credencial— y Administración AVBA, la
// planta y cualquier guardia las quitan con INCIDENCIA_ELIMINAR, las de cualquier cuenta y de cualquier día, también las del
// supervisor (el cliente no). Queda anotado quién la quitó (accesos_incidencias_quitadas: lo ven Administración y la planta) y las
// tabletas dejan de avisarla con su consulta de cada minuto. Contra la planta CDU (tests/referencia/plantas.sh). Personas inventadas.
import { execSync } from 'node:child_process';
const CDU = 'http://localhost:8796/controlaccesos-cdu/api/index.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_cdu -e "${q}"`).toString().trim();
const get = async (accion, tok, q = {}) => (await fetch(CDU + '?' + new URLSearchParams({ ...q, action: accion }), { headers: { Authorization: 'Bearer ' + tok } })).json();
const post = async (accion, tok, payload = {}) => (await fetch(CDU, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
                                                                      body: JSON.stringify({ action: accion, payload }) })).json();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
let n = 0;
const uid = () => 'qi-prueba-' + String(++n).padStart(6, '0');

await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'CONSTRUCTORA DEMO' });
// Dos incidencias de PRUEBA del guardia: una de hoy y otra que se pasa a hace 200 días (las pruebas de hace tiempo)
const u1 = uid(), u2 = uid();
let r = await post('ACCESO_INCIDENCIA', 'tok-punto1', { uid: u1, incidencia: 'ALCOHOLIMETRO', detalle: 'Prueba', capturado: `${hoy} 07:00:00`, lugar: 'ACCESO', codigo: '00287', origen: 'tarjeta' });
ok(r.status === 'success', 'CDU: el guardia anota una incidencia de prueba (alcoholímetro positivo)');
await post('ACCESO_INCIDENCIA', 'tok-punto1', { uid: u2, incidencia: 'ALCOHOLIMETRO', detalle: 'Prueba vieja', capturado: `${hoy} 07:05:00`, lugar: 'ACCESO', codigo: '00287', origen: 'tarjeta' });
sql(`UPDATE accesos_incidencias SET capturado = DATE_SUB(capturado, INTERVAL 200 DAY), fecha = DATE_SUB(fecha, INTERVAL 200 DAY), recibido = DATE_SUB(recibido, INTERVAL 200 DAY) WHERE uid = '${u2}'`);

r = await get('ACCESOS_PERSONA', 'tok-admin', { id: '287' });
const uids = (r.incidencias || []).map(x => x.uid);
ok(uids.includes(u1) && uids.includes(u2) && r.dias_inc === 365, 'CDU: «Buscar persona» trae las incidencias del último año (también la de hace 200 días, la que pinta la caseta en amarillo)');
ok((r.incidencias || []).every(x => x.puede_borrar === true), 'CDU: Administración AVBA puede quitar cualquiera (puede_borrar)');
const rg = await get('ACCESOS_PERSONA', 'tok-punto2', { id: '287' });
const id1 = (r.incidencias.find(x => x.uid === u1) || {}).id;
// Pedido del usuario: «El guardia deberá poder eliminar incidencias» (regla tarjeta.incidenciasEliminables de CDU)
ok(rg.incidencias.length === 2 && rg.incidencias.every(x => x.puede_borrar === true),
   'CDU: otro guardia también puede quitarlas: las de cualquier cuenta y de cualquier día (también la de hace 200 días)');
ok(rg.incidencias_quitadas === null, 'CDU: el guardia no recibe la lista de las quitadas (sólo Administración y la planta)');
const rp = await get('ACCESOS_PERSONA', 'tok-planta', { id: '287' });
ok(rp.incidencias.every(x => x.puede_borrar === true) && Array.isArray(rp.incidencias_quitadas) && !rp.incidencias_quitadas.length,
   'CDU: el administrador de la planta también, y recibe la lista de las quitadas (todavía vacía)');
const rc = await post('INCIDENCIA_ELIMINAR', 'tok-cliente', { id: id1 });
ok(rc.status === 'error', 'CDU: el cliente no puede quitarlas');

// Lo que tiene la tableta antes de quitarla: sus incidencias con su versión
let t = await get('ACCESOS_ALERTAS_16H', 'tok-punto1', { incp_v: '', incp_desde: 0, fotos_v: '', vetos_v: '' });
const v0 = t.incp_v;
ok((t.incp || []).some(x => x.uid === u1) && (t.incp || []).some(x => x.uid === u2), 'CDU: la tableta tiene las dos incidencias (pintan amarillo al leer su carnet)');
const id2 = (await get('ACCESOS_PERSONA', 'tok-admin', { id: '287' })).incidencias.find(x => x.uid === u2).id;
r = await post('INCIDENCIA_ELIMINAR', 'tok-punto2', { id: id2 });
ok(r.status === 'success', 'CDU: OTRO guardia (no la registró) quita la de hace 200 días: «' + r.message + '»');
r = await post('INCIDENCIA_ELIMINAR', 'tok-admin', { id: id1 });
ok(r.status === 'success', 'CDU: …y Administración la de hoy');
// Queda anotado qué se quitó y quién: Administración y la planta lo ven en «Buscar persona»
ok(sql(`SELECT CONCAT(quitado_por, '|', quitado_rol, '|', tipo, '|', clave, '|', usuario) FROM accesos_incidencias_quitadas WHERE uid = '${u2}'`) === 'punto2|ACCESOS|ALCOHOLIMETRO|287|punto1',
   'CDU: queda anotada (accesos_incidencias_quitadas): quién la quitó, su perfil, el tipo, la persona y quién la registró');
const rq = await get('ACCESOS_PERSONA', 'tok-admin', { id: '287' });
const q2 = (rq.incidencias_quitadas || []).find(x => x.detalle === 'Prueba vieja') || {};
ok((rq.incidencias_quitadas || []).length === 2 && q2.quitado_por === 'CASETA PUNTO 2' && q2.quitado_rol === 'ACCESOS' &&
   q2.tipo_nombre === 'Alcoholímetro positivo' && q2.nombre === 'CASETA PUNTO 1',
   'CDU: «Buscar persona» de Administración trae las 2 quitadas: «La quitó CASETA PUNTO 2 (guardia)», con quién la reportó');
ok((await get('ACCESOS_PERSONA', 'tok-planta', { id: '287' })).incidencias_quitadas.length === 2, 'CDU: …también la planta');
// Una del supervisor (con su foto en el servidor) también la quita el guardia
const us = 'qi-sup-' + Date.now();
sql(`INSERT INTO accesos_incidencias (uid, tipo, detalle, fecha, capturado, recibido, turno_fecha, turno, lugar, codigo, nombre, origen, usuario, usuario_nombre)
     VALUES ('${us}', 'S_EPP', 'Sin casco', '${hoy}', '${hoy} 09:00:00', '${hoy} 09:00:00', '${hoy}', 'D', 'SUPERVISIÓN', '00287', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'supervisor', '', 'JUAN PÉREZ SUPERVISOR')`);
const ids = (await get('ACCESOS_PERSONA', 'tok-punto1', { id: '287' })).incidencias.find(x => x.uid === us) || {};
ok(ids.supervisor === true && ids.puede_borrar === true, 'CDU: el guardia también puede quitar la que levantó un supervisor');
r = await post('INCIDENCIA_ELIMINAR', 'tok-punto1', { id: ids.id });
ok(r.status === 'success' && sql(`SELECT origen FROM accesos_incidencias_quitadas WHERE uid = '${us}'`) === 'supervisor', 'CDU: …y queda anotada como del supervisor');
t = await get('ACCESOS_ALERTAS_16H', 'tok-punto1', { incp_v: v0, incp_desde: Math.max(id1, id2), fotos_v: '', vetos_v: '' });
ok(Array.isArray(t.incp) && !t.incp.some(x => x.uid === u1 || x.uid === u2) && t.incp_v !== v0,
   'CDU: en su consulta de cada minuto la tableta recibe la lista completa, ya sin ellas (deja de avisarlas)');
r = await get('ACCESOS_PERSONA', 'tok-admin', { id: '287' });
ok(!(r.incidencias || []).length, 'CDU: «Buscar persona» ya no las enseña');
ok(sql(`SELECT COUNT(*) FROM accesos_incidencias WHERE uid IN ('${u1}','${u2}')`) === '0', 'CDU: ya no están en la base (tampoco cuentan en el tablero ni en los reportes)');
console.log(fallas ? `\n${fallas} FALLAS` : '\nTodo bien');
process.exit(fallas ? 1 : 0);
