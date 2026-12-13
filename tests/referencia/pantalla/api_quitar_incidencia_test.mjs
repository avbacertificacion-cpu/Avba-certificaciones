// Quitar una incidencia anotada por error o como PRUEBA (pedido del usuario: «Tengo un par de personas que tienen alcoholímetro
// positivo, pero eso es incorrecto, ya que los alcoholímetros se los pusimos como prueba… ¿cómo quito esos reportes? No hay una
// opción. Quiero que sea desde administrador»). En CDU (la ficha: las incidencias acompañan a la persona en cada lectura un año)
// «Buscar persona» (ACCESOS_PERSONA) trae las del último año —las mismas que pintan la caseta en amarillo— y quien puede
// (Administración AVBA; quien la registró, en sus primeras 18 h) la quita con INCIDENCIA_ELIMINAR; las tabletas dejan de avisarla
// con su consulta de cada minuto. ATC no cambia. Contra las dos plantas (tests/referencia/plantas.sh). Personas inventadas.
import { execSync } from 'node:child_process';
const CDU = 'http://localhost:8796/controlaccesos-cdu/api/index.php';
const ATC = 'http://localhost:8796/controlaccesos/api/index.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = (q, base) => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const get = async (api, accion, tok, q = {}) => (await fetch(api + '?' + new URLSearchParams({ ...q, action: accion }), { headers: { Authorization: 'Bearer ' + tok } })).json();
const post = async (api, accion, tok, payload = {}) => (await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
                                                                         body: JSON.stringify({ action: accion, payload }) })).json();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
let n = 0;
const uid = () => 'qi-prueba-' + String(++n).padStart(6, '0');

for (const [api, base, planta] of [[CDU, 'ca_prueba_cdu', 'CDU'], [ATC, 'ca_prueba', 'ATC']]) {
  await post(api, 'PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'CONSTRUCTORA DEMO' });
  // Dos incidencias de PRUEBA del guardia: una de hoy y otra que se pasa a hace 200 días (las pruebas de hace tiempo)
  const u1 = uid(), u2 = uid();
  let r = await post(api, 'ACCESO_INCIDENCIA', 'tok-punto1', { uid: u1, incidencia: 'ALCOHOLIMETRO', detalle: 'Prueba', capturado: `${hoy} 07:00:00`, lugar: 'ACCESO', codigo: '00287', origen: 'tarjeta' });
  ok(r.status === 'success', `${planta}: el guardia anota una incidencia de prueba (alcoholímetro positivo)`);
  await post(api, 'ACCESO_INCIDENCIA', 'tok-punto1', { uid: u2, incidencia: 'ALCOHOLIMETRO', detalle: 'Prueba vieja', capturado: `${hoy} 07:05:00`, lugar: 'ACCESO', codigo: '00287', origen: 'tarjeta' });
  sql(`UPDATE accesos_incidencias SET capturado = DATE_SUB(capturado, INTERVAL 200 DAY), fecha = DATE_SUB(fecha, INTERVAL 200 DAY), recibido = DATE_SUB(recibido, INTERVAL 200 DAY) WHERE uid = '${u2}'`, base);

  r = await get(api, 'ACCESOS_PERSONA', 'tok-admin', { id: '287' });
  const uids = (r.incidencias || []).map(x => x.uid);
  if (planta === 'CDU') {
    ok(uids.includes(u1) && uids.includes(u2) && r.dias_inc === 365, 'CDU: «Buscar persona» trae las incidencias del último año (también la de hace 200 días, la que pinta la caseta en amarillo)');
  } else {
    ok(uids.includes(u1) && !uids.includes(u2) && r.dias_inc === 30, 'ATC: como siempre, sólo las de los 30 días que se consultan');
  }
  ok((r.incidencias || []).every(x => x.puede_borrar === true), `${planta}: Administración AVBA puede quitar cualquiera (puede_borrar)`);
  const rg = await get(api, 'ACCESOS_PERSONA', 'tok-punto2', { id: '287' });
  const id1 = (r.incidencias.find(x => x.uid === u1) || {}).id;
  if (planta === 'ATC') {
    ok((rg.incidencias || []).every(x => x.puede_borrar === false), 'ATC: otro guardia no puede quitar las que no son suyas (como siempre)');
    const rp = await get(api, 'ACCESOS_PERSONA', 'tok-planta', { id: '287' });
    ok((rp.incidencias || []).every(x => x.puede_borrar === false), 'ATC: el administrador de la planta tampoco (como siempre)');
    const r2 = await post(api, 'INCIDENCIA_ELIMINAR', 'tok-punto2', { id: id1 });
    ok(r2.status === 'error' && /primeras 18 horas/.test(r2.message), `ATC: …y el servidor se lo rechaza: «${r2.message}»`);
    ok(r.incidencias_quitadas === null && rp.incidencias_quitadas === null, 'ATC: sin la lista de incidencias quitadas');
  } else {
    // Pedido del usuario: «El guardia deberá poder eliminar incidencias» (regla tarjeta.incidenciasEliminables de CDU)
    ok(rg.incidencias.length === 2 && rg.incidencias.every(x => x.puede_borrar === true),
       'CDU: otro guardia también puede quitarlas: las de cualquier cuenta y de cualquier día (también la de hace 200 días)');
    ok(rg.incidencias_quitadas === null, 'CDU: el guardia no recibe la lista de las quitadas (sólo Administración y la planta)');
    const rp = await get(api, 'ACCESOS_PERSONA', 'tok-planta', { id: '287' });
    ok(rp.incidencias.every(x => x.puede_borrar === true) && Array.isArray(rp.incidencias_quitadas) && !rp.incidencias_quitadas.length,
       'CDU: el administrador de la planta también, y recibe la lista de las quitadas (todavía vacía)');
    const rc = await post(api, 'INCIDENCIA_ELIMINAR', 'tok-cliente', { id: id1 });
    ok(rc.status === 'error', 'CDU: el cliente no puede quitarlas');
  }

  if (planta === 'CDU') {
    // Lo que tiene la tableta antes de quitarla: sus incidencias con su versión
    let t = await get(api, 'ACCESOS_ALERTAS_16H', 'tok-punto1', { incp_v: '', incp_desde: 0, fotos_v: '', vetos_v: '' });
    const v0 = t.incp_v;
    ok((t.incp || []).some(x => x.uid === u1) && (t.incp || []).some(x => x.uid === u2), 'CDU: la tableta tiene las dos incidencias (pintan amarillo al leer su carnet)');
    const id2 = (await get(api, 'ACCESOS_PERSONA', 'tok-admin', { id: '287' })).incidencias.find(x => x.uid === u2).id;
    r = await post(api, 'INCIDENCIA_ELIMINAR', 'tok-punto2', { id: id2 });
    ok(r.status === 'success', 'CDU: OTRO guardia (no la registró) quita la de hace 200 días: «' + r.message + '»');
    r = await post(api, 'INCIDENCIA_ELIMINAR', 'tok-admin', { id: id1 });
    ok(r.status === 'success', 'CDU: …y Administración la de hoy');
    // Queda anotado qué se quitó y quién: Administración y la planta lo ven en «Buscar persona»
    ok(sql(`SELECT CONCAT(quitado_por, '|', quitado_rol, '|', tipo, '|', clave, '|', usuario) FROM accesos_incidencias_quitadas WHERE uid = '${u2}'`, base) === 'punto2|ACCESOS|ALCOHOLIMETRO|287|punto1',
       'CDU: queda anotada (accesos_incidencias_quitadas): quién la quitó, su perfil, el tipo, la persona y quién la registró');
    const rq = await get(api, 'ACCESOS_PERSONA', 'tok-admin', { id: '287' });
    const q2 = (rq.incidencias_quitadas || []).find(x => x.detalle === 'Prueba vieja') || {};
    ok((rq.incidencias_quitadas || []).length === 2 && q2.quitado_por === 'CASETA PUNTO 2' && q2.quitado_rol === 'ACCESOS' &&
       q2.tipo_nombre === 'Alcoholímetro positivo' && q2.nombre === 'CASETA PUNTO 1',
       'CDU: «Buscar persona» de Administración trae las 2 quitadas: «La quitó CASETA PUNTO 2 (guardia)», con quién la reportó');
    ok((await get(api, 'ACCESOS_PERSONA', 'tok-planta', { id: '287' })).incidencias_quitadas.length === 2, 'CDU: …también la planta');
    // Una del supervisor (con su foto en el servidor) también la quita el guardia
    const us = 'qi-sup-' + Date.now();
    sql(`INSERT INTO accesos_incidencias (uid, tipo, detalle, fecha, capturado, recibido, turno_fecha, turno, lugar, codigo, nombre, origen, usuario, usuario_nombre)
         VALUES ('${us}', 'S_EPP', 'Sin casco', '${hoy}', '${hoy} 09:00:00', '${hoy} 09:00:00', '${hoy}', 'D', 'SUPERVISIÓN', '00287', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'supervisor', '', 'JUAN PÉREZ SUPERVISOR')`, base);
    const ids = (await get(api, 'ACCESOS_PERSONA', 'tok-punto1', { id: '287' })).incidencias.find(x => x.uid === us) || {};
    ok(ids.supervisor === true && ids.puede_borrar === true, 'CDU: el guardia también puede quitar la que levantó un supervisor');
    r = await post(api, 'INCIDENCIA_ELIMINAR', 'tok-punto1', { id: ids.id });
    ok(r.status === 'success' && sql(`SELECT origen FROM accesos_incidencias_quitadas WHERE uid = '${us}'`, base) === 'supervisor', 'CDU: …y queda anotada como del supervisor');
    t = await get(api, 'ACCESOS_ALERTAS_16H', 'tok-punto1', { incp_v: v0, incp_desde: Math.max(id1, id2), fotos_v: '', vetos_v: '' });
    ok(Array.isArray(t.incp) && !t.incp.some(x => x.uid === u1 || x.uid === u2) && t.incp_v !== v0,
       'CDU: en su consulta de cada minuto la tableta recibe la lista completa, ya sin ellas (deja de avisarlas)');
    r = await get(api, 'ACCESOS_PERSONA', 'tok-admin', { id: '287' });
    ok(!(r.incidencias || []).length, 'CDU: «Buscar persona» ya no las enseña');
    ok(sql(`SELECT COUNT(*) FROM accesos_incidencias WHERE uid IN ('${u1}','${u2}')`, base) === '0', 'CDU: ya no están en la base (tampoco cuentan en el tablero ni en los reportes)');
  } else {
    ok(sql(`SHOW TABLES LIKE 'accesos_incidencias_quitadas'`, base) === '', 'ATC: no se crea la tabla de las quitadas (ATC no cambia)');
  }
}
console.log(fallas ? `\n${fallas} FALLAS` : '\nTodo bien');
process.exit(fallas ? 1 : 0);
