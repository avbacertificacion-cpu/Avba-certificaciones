// ATC: el guardia quita cualquier permiso y cambia su vigencia (regla permisosEditables; api/Personal.php permisoQuitar,
// permisoVigencia). Pedido del usuario: «En ATC necesito ver el tema de los permisos para poder quitar o que los guardias puedan
// quitar un permiso de teléfono o en su defecto modificar la vigencia». También el administrador de la planta; el cliente, el servicio
// médico y Nómina no. Cada cambio queda en su historial, llega a las demás tabletas y se ve en «Personal y permisos».
// Con ATC en su carpeta, como en el hosting (tests/referencia/plantas.sh). Personas y equipos inventados.
import { execSync } from 'child_process';
const EN30 = new Date(Date.now() + 30 * 864e5).toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' }), EN30_TX = EN30.split('-').reverse().join('/');   // una vigencia de dentro de 30 días
const ATC = 'http://localhost:8796/controlaccesos/';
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

try {
  let r = await post(ATC, 'PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'MONTAJES DEL GOLFO', cargo: 'SOLDADOR' });
  ok(r.status === 'success', 'ATC: una persona en la base');
  r = await post(ATC, 'PERMISO_AGREGAR', 'tok-admin', { codigo: '00287', tipos: 'CELULAR', detalle: 'Samsung A15 negro', vigencia: '2027-06-30' });
  const id1 = r.id;
  r = await post(ATC, 'PERMISO_AGREGAR', 'tok-admin', { codigo: '00287', tipos: 'COMPUTADORA', detalle: 'Laptop Dell Latitude', vigencia: '2027-01-15' });
  const id2 = r.id;
  r = await post(ATC, 'PERMISO_AGREGAR', 'tok-admin', { codigo: '54321', tipos: 'RADIO', detalle: 'Radio Motorola', vigencia: '' });  // un ID fuera de la base
  const id3 = r.id;
  ok(id1 && id2 && id3, 'Administración agrega tres permisos (uno a un ID que no está en la base)');

  let caja = await get(ATC, 'PADRON_CAJA', 'tok-punto1', { version: '' });
  const v0 = caja.version;
  let p1 = permisosDe(caja, '287').find(x => x.id === id1);
  ok(p1 && p1.puede_quitar === true && p1.puede_vigencia === true, 'la copia del guardia: puede quitarlo y cambiar su vigencia aunque lo dio Administración');

  // Cambiar la vigencia (el guardia)
  r = await post(ATC, 'PERMISO_VIGENCIA', 'tok-punto1', { id: id1, vigencia: EN30 });
  ok(r.status === 'success' && r.message.includes('vale hasta el ' + EN30_TX) && /celular/.test(r.message), 'el guardia cambia la vigencia: «' + r.message + '»');
  ok(r.permiso && r.permiso.vigencia === EN30 && r.permiso.cambio && r.permiso.cambio.por === 'CASETA PUNTO 1' && r.permiso.cambio.antes === '2027-06-30',
     '…responde el permiso con el cambio (quién y la de antes)');
  ok(sql('ca_prueba', `SELECT vigencia FROM personal_permisos WHERE id=${id1}`) === EN30, '…queda en la base');
  ok(sql('ca_prueba', `SELECT CONCAT(IFNULL(antes,''),'>',IFNULL(ahora,''),'|',usuario,'|',rol) FROM personal_permisos_cambios WHERE permiso_id=${id1}`) === `2027-06-30>${EN30}|punto1|ACCESOS`,
     '…con su historial (antes, ahora, quién y su perfil)');
  caja = await get(ATC, 'PADRON_CAJA', 'tok-punto2', { version: v0 });
  ok(caja.version !== v0 && caja.solo_permisos === true, 'las demás tabletas: cambió la versión de los permisos (bajan sólo los permisos)');
  p1 = permisosDe(caja, '287').find(x => x.id === id1);
  ok(p1 && p1.vigencia === EN30 && p1.cambio && /CASETA PUNTO 1/.test(p1.cambio.por), '…y ven la vigencia nueva con quién la cambió');

  r = await post(ATC, 'PERMISO_VIGENCIA', 'tok-punto1', { id: id1, vigencia: EN30 });
  ok(r.status === 'success' && r.sin_cambios === true, 'la misma fecha otra vez: sin cambios (no se anota)');
  ok(sql('ca_prueba', `SELECT COUNT(*) FROM personal_permisos_cambios WHERE permiso_id=${id1}`) === '1', '…un solo renglón en el historial');
  r = await post(ATC, 'PERMISO_VIGENCIA', 'tok-punto1', { id: id1, vigencia: EN30_TX });
  ok(r.status === 'error' && /no es válida/.test(r.message), 'una fecha mal escrita: «' + r.message + '»');
  r = await post(ATC, 'PERMISO_VIGENCIA', 'tok-punto1', { id: id1, vigencia: '2099-01-01' });
  ok(r.status === 'error' && /año/.test(r.message), 'un año imposible: «' + r.message + '»');
  r = await post(ATC, 'PERMISO_VIGENCIA', 'tok-punto1', { id: id1, vigencia: '' });
  ok(r.status === 'success' && /ya no tiene fecha de vencimiento/.test(r.message) && sql('ca_prueba', `SELECT IFNULL(vigencia,'-') FROM personal_permisos WHERE id=${id1}`) === '-',
     'sin fecha: «' + r.message + '»');
  r = await post(ATC, 'PERMISO_VIGENCIA', 'tok-punto1', { id: id1, vigencia: '2026-01-10' });
  ok(r.status === 'success' && /queda VENCIDO/.test(r.message) && r.permiso.vencido === true, 'una fecha que ya pasó: el permiso queda vencido: «' + r.message + '»');
  const g = await get(ATC, 'PERMISO_VIGENCIA', 'tok-punto1', { id: id1, vigencia: '2027-01-01' });
  ok(g.status !== 'success' && sql('ca_prueba', `SELECT vigencia FROM personal_permisos WHERE id=${id1}`) === '2026-01-10', 'por GET (un enlace) no se cambia');

  // El administrador de la planta y Administración también; y en «Personal y permisos» (PADRON_FICHA) se ve el cambio
  r = await post(ATC, 'PERMISO_VIGENCIA', 'tok-planta', { id: id2, vigencia: '2027-03-01' });
  ok(r.status === 'success', 'el administrador de la planta cambia la vigencia');
  const ficha = await get(ATC, 'PADRON_FICHA', 'tok-admin', { codigo: '00287' });
  const f2 = ficha.permisos.find(x => x.id === id2);
  ok(f2 && f2.puede_vigencia && f2.cambio && f2.cambio.por === 'ADMINISTRADOR DE PLANTA' && f2.cambio.antes === '2027-01-15', 'Personal y permisos: «Vigencia cambiada … por ADMINISTRADOR DE PLANTA (antes: 15/01/2027)»');

  // Otros perfiles: no
  for (const [tok, nom] of [['tok-cliente', 'el cliente'], ['tok-medico', 'el servicio médico'], ['tok-nomina', 'Nómina']]) {
    r = await post(ATC, 'PERMISO_VIGENCIA', tok, { id: id2, vigencia: '2027-04-01' });
    ok(r.status !== 'success' && sql('ca_prueba', `SELECT vigencia FROM personal_permisos WHERE id=${id2}`) === '2027-03-01', nom + ' no la cambia (' + (r.http || '') + ')');
  }

  // Quitar: el guardia, cualquier permiso (no sólo los suyos de sus primeras 18 h)
  r = await post(ATC, 'PERMISO_QUITAR', 'tok-punto2', { id: id2 });
  ok(r.status === 'success' && /Se quitó el permiso de computadora/.test(r.message), 'otro guardia quita un permiso que dio Administración: «' + r.message + '»');
  ok(sql('ca_prueba', `SELECT CONCAT(activo,'|',quitado_por) FROM personal_permisos WHERE id=${id2}`) === '0|CASETA PUNTO 2', '…queda en el historial con quién lo quitó');
  caja = await get(ATC, 'PADRON_CAJA', 'tok-punto1', { version: '' });
  ok(!permisosDe(caja, '287').some(x => x.id === id2), '…y las tabletas ya no lo tienen');
  r = await post(ATC, 'PERMISO_VIGENCIA', 'tok-punto1', { id: id2, vigencia: '2027-05-01' });
  ok(r.status === 'error' && /ya no está activo/.test(r.message), 'a un permiso quitado no se le cambia la vigencia: «' + r.message + '»');
  r = await post(ATC, 'PERMISO_QUITAR', 'tok-punto1', { id: id3 });
  ok(r.status === 'success' && /radio/.test(r.message) && /54321/.test(r.message), 'también el de un ID que no está en la base: «' + r.message + '»');

  // Un «Otro»: antes decía «el permiso de otro permiso»
  const gopro = await post(ATC, 'PERMISO_AGREGAR', 'tok-admin', { codigo: '00287', tipos: 'OTRO', detalle: 'Cámara GoPro', vigencia: '' });
  r = await post(ATC, 'PERMISO_VIGENCIA', 'tok-punto1', { id: gopro.id, vigencia: '2027-05-01' });
  ok(r.status === 'success' && /^El permiso de otro equipo del ID 00287 /.test(r.message), 'un «Otro», al cambiarle la vigencia: «' + r.message + '»');
  r = await post(ATC, 'PERMISO_QUITAR', 'tok-punto1', { id: gopro.id });
  ok(r.status === 'success' && r.message === 'Se quitó el permiso de otro equipo del ID 00287.', '…y al quitarlo: «' + r.message + '»');

  const ra = await get(ATC, 'ACCESOS_TARJETA_REGLAS', 'tok-punto1');
  ok(ra.reglas.permisosEditables === true, 'las reglas: permisosEditables true en ATC');
} catch (e) {
  fallas++; console.log('FALLA ' + (e.stack || e));
}
console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTODO BIEN');
process.exit(fallas ? 1 : 0);
