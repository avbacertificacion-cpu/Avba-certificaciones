// El guardia, el administrador de la planta y Administración quitan cualquier permiso y le cambian la vigencia, aunque lo haya dado otro
// (regla permisosEditables; api/Personal.php permisoQuitar, permisoVigencia; cuidado 8). Pedido del usuario: «En Cdu también se debe poder
// modificar el permiso de dispositivos, en cualquier perfil de los que gestionan eso».
// Se revisa: lo que dice la copia de cada tableta; el cambio con su historial (antes, ahora, quién y su perfil) y lo que responde; que las
// demás tabletas lo reciben con quién la cambió; un permiso que queda vencido o sin fecha; la consulta en línea y «Personal y permisos»
// (PADRON_FICHA); el permiso de un carnet que no está en la base; y lo que NO cambia nada: la misma fecha otra vez, una fecha mal escrita o
// que no existe, un año imposible, un enlace (GET), un permiso que ya se quitó y las cuentas que no gestionan la vigencia (el cliente, el
// servicio médico, Nómina y la de permisos de dispositivos, que los da y los quita).
// Contra la planta CDU (tests/referencia/plantas.sh). Personas y equipos inventados; las fechas se arman a partir de hoy.
import { execSync } from 'child_process';
import { randomBytes } from 'crypto';
const CDU = 'http://localhost:8796/controlaccesos-cdu/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = (base, q) => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const post = async (raiz, accion, tok, payload = {}) => {
  const r = await fetch(raiz + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
                                                  body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json(), { http: r.status });
};
const get = async (raiz, accion, tok, q = {}) => {
  const r = await fetch(raiz + 'api/index.php?' + new URLSearchParams(Object.assign({ action: accion }, q)), { headers: { Authorization: 'Bearer ' + tok } });
  return Object.assign(await r.json(), { http: r.status });
};
const permisosDe = (caja, clave) => (caja.permisos && caja.permisos[clave]) || [];
const vigencia = id => sql('ca_prueba_cdu', `SELECT IFNULL(vigencia,'-') FROM personal_permisos WHERE id=${id}`);
const cambios = id => sql('ca_prueba_cdu', `SELECT COUNT(*) FROM personal_permisos_cambios WHERE permiso_id=${id}`);
// Las vigencias, a partir de hoy (la fecha de la planta)
const [Y, M, D] = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Mexico_City' }).format(new Date()).split('-').map(Number);
const dia = n => new Date(Date.UTC(Y, M - 1, D + n)).toISOString().slice(0, 10), dmy = f => f.split('-').reverse().join('/');
const EN190 = dia(190), EN70 = dia(70), EN160 = dia(160), EN40 = dia(40), HACE20 = dia(-20);

try {
  let r = await post(CDU, 'PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'MONTAJES DEL GOLFO', cargo: 'SOLDADOR' });
  ok(r.status === 'success', 'CDU: una persona en la base');
  r = await post(CDU, 'PERMISO_AGREGAR', 'tok-admin', { codigo: '00287', tipos: 'CELULAR', detalle: 'iPhone 13', vigencia: EN190 });
  const c1 = r.id;
  r = await post(CDU, 'PERMISO_AGREGAR', 'tok-planta', { codigo: '00287', tipos: 'COMPUTADORA', detalle: 'Laptop HP ProBook', vigencia: EN70 });
  const c2 = r.id;
  r = await post(CDU, 'PERMISO_AGREGAR', 'tok-admin', { codigo: '00287', tipos: 'RADIO', detalle: 'Radio Kenwood', vigencia: EN160 });
  const c3 = r.id;
  ok(c1 && c2 && c3, 'CDU: tres permisos de dispositivos (celular, computadora y radio), de Administración y de la planta');
  r = await post(CDU, 'PERMISO_AGREGAR', 'tok-admin', { codigo: 'AVBA-0777', tipos: 'RADIO', detalle: 'Radio Motorola', vigencia: '' });
  const c4 = r.id;
  ok(c4 && sql('ca_prueba_cdu', `SELECT clave FROM personal_permisos WHERE id=${c4}`) === '777' && sql('ca_prueba_cdu', "SELECT COUNT(*) FROM personal WHERE clave='777'") === '0',
     'CDU: …y uno al carnet AVBA-0777, que no está en la base: «' + r.message + '» (se guarda con su ID, sin agregarlo a la base)');

  let caja = await get(CDU, 'PADRON_CAJA', 'tok-punto1', { version: '' });
  const vc = caja.version;
  const pc = permisosDe(caja, '287').find(x => x.id === c1);
  ok(pc && pc.puede_quitar === true && pc.puede_vigencia === true, 'CDU: la copia del guardia: puede quitarlo y cambiar su vigencia aunque lo dio Administración');
  const pf = permisosDe(caja, '777').find(x => x.id === c4);
  ok(pf && pf.puede_quitar === true && pf.puede_vigencia === true, 'CDU: …también el del carnet que no está en la base (la copia lo trae: la caseta lo ve al leerlo)');

  // ── Cambiar la vigencia (el guardia) ──
  r = await post(CDU, 'PERMISO_VIGENCIA', 'tok-punto1', { id: c1, vigencia: EN40 });
  ok(r.status === 'success' && /celular/.test(r.message) && r.message.includes('vale hasta el ' + dmy(EN40)) && vigencia(c1) === EN40,
     'CDU: el guardia cambia la vigencia del celular: «' + r.message + '»');
  ok(r.permiso && r.permiso.vigencia === EN40 && r.permiso.vencido === false && r.permiso.cambio && r.permiso.cambio.por === 'CASETA PUNTO 1' && r.permiso.cambio.antes === EN190,
     'CDU: …responde el permiso con el cambio (quién y la de antes)');
  ok(sql('ca_prueba_cdu', `SELECT CONCAT(IFNULL(antes,''),'>',IFNULL(ahora,''),'|',usuario,'|',rol) FROM personal_permisos_cambios WHERE permiso_id=${c1}`) === `${EN190}>${EN40}|punto1|ACCESOS`,
     'CDU: …con su historial');
  caja = await get(CDU, 'PADRON_CAJA', 'tok-punto2', { version: vc });
  const p2 = permisosDe(caja, '287').find(x => x.id === c1) || {};
  ok(caja.version !== vc && caja.solo_permisos === true && p2.vigencia === EN40, 'CDU: las demás tabletas reciben la vigencia nueva (sólo los permisos)');
  ok(p2.cambio && p2.cambio.por === 'CASETA PUNTO 1' && p2.cambio.antes === EN190, 'CDU: …con quién la cambió y la de antes');

  // ── Lo que no cambia nada ──
  r = await post(CDU, 'PERMISO_VIGENCIA', 'tok-punto1', { id: c1, vigencia: EN40 });
  ok(r.status === 'success' && r.sin_cambios === true, 'CDU: la misma fecha otra vez: sin cambios («' + r.message + '»)');
  ok(cambios(c1) === '1', 'CDU: …y no se anota: un solo renglón en su historial');
  r = await post(CDU, 'PERMISO_VIGENCIA', 'tok-punto1', { id: c1, vigencia: dmy(EN70) });
  ok(r.status === 'error' && /no es válida/.test(r.message), 'CDU: una fecha mal escrita (' + dmy(EN70) + '): «' + r.message + '»');
  r = await post(CDU, 'PERMISO_VIGENCIA', 'tok-punto1', { id: c1, vigencia: (Y + 1) + '-02-30' });
  ok(r.status === 'error' && /no es válida/.test(r.message), 'CDU: un día que no existe (30 de febrero): «' + r.message + '»');
  r = await post(CDU, 'PERMISO_VIGENCIA', 'tok-punto1', { id: c1, vigencia: (Y + 30) + '-01-01' });
  ok(r.status === 'error' && /año/.test(r.message), 'CDU: un año imposible (' + (Y + 30) + '): «' + r.message + '»');
  r = await post(CDU, 'PERMISO_VIGENCIA', 'tok-punto1', { id: c1, vigencia: '1999-12-31' });
  ok(r.status === 'error' && /año/.test(r.message), 'CDU: …ni uno de hace mucho (1999): «' + r.message + '»');
  const g = await get(CDU, 'PERMISO_VIGENCIA', 'tok-punto1', { id: c1, vigencia: EN70 });
  ok(g.status !== 'success' && vigencia(c1) === EN40, 'CDU: por GET (un enlace) no se cambia');
  ok(vigencia(c1) === EN40 && cambios(c1) === '1', 'CDU: después de todo eso sigue con la fecha que puso el guardia y un solo cambio en su historial');

  // ── El administrador de la planta y Administración también ──
  r = await post(CDU, 'PERMISO_VIGENCIA', 'tok-planta', { id: c2, vigencia: HACE20 });
  ok(r.status === 'success' && /queda VENCIDO/.test(r.message) && r.permiso.vencido === true, 'CDU: el administrador de la planta deja vencida la computadora: «' + r.message + '»');
  r = await post(CDU, 'PERMISO_VIGENCIA', 'tok-admin', { id: c3, vigencia: '' });
  ok(r.status === 'success' && /ya no tiene fecha de vencimiento/.test(r.message) && vigencia(c3) === '-', 'CDU: Administración le quita la fecha al radio: «' + r.message + '»');
  const pl = await get(CDU, 'PERSONA_EN_LINEA', 'tok-punto1', { id: '00287' });
  const pe = (pl.permisos || []).find(x => x.id === c2);
  ok(pe && pe.vencido === true && pe.puede_vigencia === true && pe.cambio && pe.cambio.antes === EN70,
     'CDU: la consulta en línea («Buscar persona» con internet) trae el cambio y los botones');
  let ficha = await get(CDU, 'PADRON_FICHA', 'tok-admin', { codigo: '00287' });
  const f2 = (ficha.permisos || []).find(x => x.id === c2), f3 = (ficha.permisos || []).find(x => x.id === c3);
  ok(f2 && f2.puede_vigencia === true && f2.puede_quitar === true && f2.vencido === true && f2.cambio && f2.cambio.por === 'ADMINISTRADOR DE PLANTA' && f2.cambio.antes === EN70,
     'CDU: Personal y permisos (PADRON_FICHA): la computadora, vencida, «cambiada por ADMINISTRADOR DE PLANTA (antes: ' + dmy(EN70) + ')»');
  ok(f3 && f3.vigencia === '' && f3.cambio && f3.cambio.por === 'ADMINISTRACION' && f3.cambio.antes === EN160, 'CDU: …y el radio, sin fecha, «cambiada por ADMINISTRACION (antes: ' + dmy(EN160) + ')»');

  // ── Los demás perfiles, no ──
  for (const [tok, nom] of [['tok-cliente', 'el cliente'], ['tok-medico', 'el servicio médico'], ['tok-nomina', 'Nómina']]) {
    r = await post(CDU, 'PERMISO_VIGENCIA', tok, { id: c1, vigencia: EN70 });
    ok(r.status !== 'success' && vigencia(c1) === EN40, 'CDU: ' + nom + ' no la cambia (' + (r.http || '') + ')');
  }
  const clave = 'pr-' + randomBytes(9).toString('hex');                          // (una contraseña de esta corrida)
  await post(CDU, 'CUENTA_CREAR', 'tok-admin', { usuario: 'disp.vigencia', nombre: 'DARIO PERMISOS DE PRUEBA', rol: 'DISPOSITIVOS', password: clave });
  const td = (await post(CDU, 'LOGIN', '', { usuario: 'disp.vigencia', password: clave })).token;
  r = await post(CDU, 'PERMISO_VIGENCIA', td, { id: c1, vigencia: EN70 });
  ok(td && r.status !== 'success' && vigencia(c1) === EN40, 'CDU: la cuenta de permisos de dispositivos (los da y los quita) no cambia la vigencia (' + (r.http || '') + ')');

  // ── Quitar: el guardia, cualquier permiso (no sólo los suyos de sus primeras 18 h) ──
  r = await post(CDU, 'PERMISO_QUITAR', 'tok-punto2', { id: c1 });
  ok(r.status === 'success' && /Se quitó el permiso de celular/.test(r.message) &&
     sql('ca_prueba_cdu', `SELECT CONCAT(activo,'|',quitado_por) FROM personal_permisos WHERE id=${c1}`) === '0|CASETA PUNTO 2',
     'CDU: otro guardia quita el celular que dio Administración: «' + r.message + '»');
  caja = await get(CDU, 'PADRON_CAJA', 'tok-punto1', { version: caja.version });
  ok(caja.solo_permisos === true && !permisosDe(caja, '287').some(x => x.id === c1) && permisosDe(caja, '287').some(x => x.id === c2), 'CDU: …y las tabletas ya no lo tienen (los otros, sí)');
  r = await post(CDU, 'PERMISO_VIGENCIA', 'tok-punto1', { id: c1, vigencia: EN160 });
  ok(r.status === 'error' && /ya no está activo/.test(r.message) && /CASETA PUNTO 2/.test(r.message) && vigencia(c1) === EN40 && cambios(c1) === '1',
     'CDU: a un permiso quitado no se le cambia la vigencia: «' + r.message + '»');
  r = await post(CDU, 'PERMISO_QUITAR', 'tok-punto1', { id: c1 });
  ok(r.status === 'success' && /ya no estaba activo/.test(r.message) && sql('ca_prueba_cdu', `SELECT quitado_por FROM personal_permisos WHERE id=${c1}`) === 'CASETA PUNTO 2',
     'CDU: quitarlo otra vez (otra tableta que todavía lo enseña) no cambia quién lo quitó: «' + r.message + '»');
  r = await post(CDU, 'PERMISO_QUITAR', 'tok-planta', { id: c3 });
  ok(r.status === 'success', 'CDU: el administrador de la planta quita el radio');
  r = await post(CDU, 'PERMISO_QUITAR', 'tok-punto1', { id: c4 });
  ok(r.status === 'success' && /radio/.test(r.message) && /00777/.test(r.message) && sql('ca_prueba_cdu', `SELECT CONCAT(activo,'|',quitado_por) FROM personal_permisos WHERE id=${c4}`) === '0|CASETA PUNTO 1',
     'CDU: también el de un carnet que no está en la base: «' + r.message + '»');
  ficha = await get(CDU, 'PADRON_FICHA', 'tok-admin', { codigo: '00287' });
  const f1 = (ficha.permisos || []).find(x => x.id === c1);
  ok(f1 && f1.activo === false && f1.quitado_por === 'CASETA PUNTO 2' && f1.puede_quitar === false && f1.puede_vigencia === false,
     'CDU: en Personal y permisos queda en el historial con quién lo quitó, ya sin botones');
  // Un «Otro»: antes decía «el permiso de otro permiso»
  const gopro = await post(CDU, 'PERMISO_AGREGAR', 'tok-admin', { codigo: '00287', tipos: 'OTRO', detalle: 'Cámara GoPro', vigencia: '' });
  r = await post(CDU, 'PERMISO_VIGENCIA', 'tok-punto1', { id: gopro.id, vigencia: '2027-05-01' });
  ok(r.status === 'success' && /^El permiso de otro equipo del ID 00287 /.test(r.message), 'un «Otro», al cambiarle la vigencia: «' + r.message + '»');
  r = await post(CDU, 'PERMISO_QUITAR', 'tok-punto1', { id: gopro.id });
  ok(r.status === 'success' && r.message === 'Se quitó el permiso de otro equipo del ID 00287.', '…y al quitarlo: «' + r.message + '»');

  const rc = await get(CDU, 'ACCESOS_TARJETA_REGLAS', 'tok-punto1');
  ok(rc.reglas.permisosEditables === true, 'las reglas: permisosEditables true en CDU');
} catch (e) {
  fallas++; console.log('FALLA ' + (e.stack || e));
}
console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTODO BIEN');
process.exit(fallas ? 1 : 0);
