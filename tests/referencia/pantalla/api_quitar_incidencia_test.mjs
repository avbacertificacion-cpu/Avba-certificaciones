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
  ok((rg.incidencias || []).every(x => x.puede_borrar === false), `${planta}: otro guardia no puede quitar las que no son suyas`);
  const id1 = (r.incidencias.find(x => x.uid === u1) || {}).id;
  r = await post(api, 'INCIDENCIA_ELIMINAR', 'tok-punto2', { id: id1 });
  ok(r.status === 'error', `${planta}: …y el servidor se lo rechaza: «${r.message}»`);

  if (planta === 'CDU') {
    // Lo que tiene la tableta antes de quitarla: sus incidencias con su versión
    let t = await get(api, 'ACCESOS_ALERTAS_16H', 'tok-punto1', { incp_v: '', incp_desde: 0, fotos_v: '', vetos_v: '' });
    const v0 = t.incp_v;
    ok((t.incp || []).some(x => x.uid === u1) && (t.incp || []).some(x => x.uid === u2), 'CDU: la tableta tiene las dos incidencias (pintan amarillo al leer su carnet)');
    const id2 = (await get(api, 'ACCESOS_PERSONA', 'tok-admin', { id: '287' })).incidencias.find(x => x.uid === u2).id;
    r = await post(api, 'INCIDENCIA_ELIMINAR', 'tok-admin', { id: id2 });
    ok(r.status === 'success', 'CDU: Administración quita la de hace 200 días: «' + r.message + '»');
    r = await post(api, 'INCIDENCIA_ELIMINAR', 'tok-admin', { id: id1 });
    ok(r.status === 'success', 'CDU: …y la de hoy');
    t = await get(api, 'ACCESOS_ALERTAS_16H', 'tok-punto1', { incp_v: v0, incp_desde: Math.max(id1, id2), fotos_v: '', vetos_v: '' });
    ok(Array.isArray(t.incp) && !t.incp.some(x => x.uid === u1 || x.uid === u2) && t.incp_v !== v0,
       'CDU: en su consulta de cada minuto la tableta recibe la lista completa, ya sin ellas (deja de avisarlas)');
    r = await get(api, 'ACCESOS_PERSONA', 'tok-admin', { id: '287' });
    ok(!(r.incidencias || []).length, 'CDU: «Buscar persona» ya no las enseña');
    ok(sql(`SELECT COUNT(*) FROM accesos_incidencias WHERE uid IN ('${u1}','${u2}')`, base) === '0', 'CDU: ya no están en la base (tampoco cuentan en el tablero ni en los reportes)');
  }
}
console.log(fallas ? `\n${fallas} FALLAS` : '\nTodo bien');
process.exit(fallas ? 1 : 0);
