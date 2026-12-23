// ATC y CDU: el guardia quita cualquier permiso y cambia su vigencia (regla permisosEditables; api/Personal.php permisoQuitar,
// permisoVigencia). Pedido del usuario: «En ATC necesito ver el tema de los permisos para poder quitar o que los guardias puedan
// quitar un permiso de teléfono o en su defecto modificar la vigencia». En CDU también (desde el 12/12/2026: «En Cdu también se
// debe poder modificar el permiso de dispositivos, en cualquier perfil de los que gestionan eso»).
// Contra las dos plantas (tests/referencia/plantas.sh). Personas y equipos inventados.
import { execSync } from 'child_process';
const EN30 = new Date(Date.now() + 30 * 864e5).toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' }), EN30_TX = EN30.split('-').reverse().join('/');   // una vigencia de dentro de 30 días
const B = 'http://localhost:8796/';
const ATC = B + 'controlaccesos/', CDU = B + 'controlaccesos-cdu/';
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
const hoy = new Date(Date.now() - 6 * 3600e3).toISOString().slice(0, 10);       // (la hora de la planta, aprox.)
const permisosDe = (caja, clave) => (caja.permisos && caja.permisos[clave]) || [];

try {
  // ── ATC ──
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

  // ── CDU: también (pedido del usuario: «En Cdu también se debe poder modificar el permiso de dispositivos, en cualquier perfil
  //    de los que gestionan eso»): el guardia, el administrador de la planta y Administración ──
  r = await post(CDU, 'PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'MONTAJES DEL GOLFO', cargo: 'SOLDADOR' });
  r = await post(CDU, 'PERMISO_AGREGAR', 'tok-admin', { codigo: '00287', tipos: 'CELULAR', detalle: 'iPhone 13', vigencia: '2027-06-30' });
  const c1 = r.id;
  r = await post(CDU, 'PERMISO_AGREGAR', 'tok-planta', { codigo: '00287', tipos: 'COMPUTADORA', detalle: 'Laptop HP ProBook', vigencia: '2027-02-28' });
  const c2 = r.id;
  r = await post(CDU, 'PERMISO_AGREGAR', 'tok-admin', { codigo: '00287', tipos: 'RADIO', detalle: 'Radio Kenwood', vigencia: '2027-05-31' });
  const c3 = r.id;
  ok(c1 && c2 && c3, 'CDU: tres permisos de dispositivos (celular, computadora y radio), de Administración y de la planta');
  caja = await get(CDU, 'PADRON_CAJA', 'tok-punto1', { version: '' });
  const vc = caja.version;
  const pc = permisosDe(caja, '287').find(x => x.id === c1);
  ok(pc && pc.puede_quitar === true && pc.puede_vigencia === true, 'CDU: la copia del guardia: puede quitarlo y cambiar su vigencia aunque lo dio Administración');
  r = await post(CDU, 'PERMISO_VIGENCIA', 'tok-punto1', { id: c1, vigencia: '2027-01-31' });
  ok(r.status === 'success' && /celular/.test(r.message) && sql('ca_prueba_cdu', `SELECT vigencia FROM personal_permisos WHERE id=${c1}`) === '2027-01-31',
     'CDU: el guardia cambia la vigencia del celular: «' + r.message + '»');
  ok(sql('ca_prueba_cdu', `SELECT CONCAT(IFNULL(antes,''),'>',IFNULL(ahora,''),'|',usuario,'|',rol) FROM personal_permisos_cambios WHERE permiso_id=${c1}`) === '2027-06-30>2027-01-31|punto1|ACCESOS',
     'CDU: …con su historial');
  caja = await get(CDU, 'PADRON_CAJA', 'tok-punto2', { version: vc });
  ok(caja.version !== vc && caja.solo_permisos === true && (permisosDe(caja, '287').find(x => x.id === c1) || {}).vigencia === '2027-01-31',
     'CDU: las demás tabletas reciben la vigencia nueva (sólo los permisos)');
  r = await post(CDU, 'PERMISO_VIGENCIA', 'tok-planta', { id: c2, vigencia: '2026-11-30' });
  ok(r.status === 'success' && /queda VENCIDO/.test(r.message), 'CDU: el administrador de la planta deja vencida la computadora: «' + r.message + '»');
  r = await post(CDU, 'PERMISO_VIGENCIA', 'tok-admin', { id: c3, vigencia: '' });
  ok(r.status === 'success' && sql('ca_prueba_cdu', `SELECT IFNULL(vigencia,'-') FROM personal_permisos WHERE id=${c3}`) === '-', 'CDU: Administración le quita la fecha al radio');
  const pl = await get(CDU, 'PERSONA_EN_LINEA', 'tok-punto1', { id: '00287' });
  const pe = (pl.permisos || []).find(x => x.id === c2);
  ok(pe && pe.vencido === true && pe.puede_vigencia === true && pe.cambio && pe.cambio.antes === '2027-02-28',
     'CDU: la consulta en línea («Buscar persona» con internet) trae el cambio y los botones');
  for (const [tok, nom] of [['tok-cliente', 'el cliente'], ['tok-medico', 'el servicio médico'], ['tok-nomina', 'Nómina']]) {
    r = await post(CDU, 'PERMISO_VIGENCIA', tok, { id: c1, vigencia: '2027-04-01' });
    ok(r.status !== 'success' && sql('ca_prueba_cdu', `SELECT vigencia FROM personal_permisos WHERE id=${c1}`) === '2027-01-31', 'CDU: ' + nom + ' no la cambia (' + (r.http || '') + ')');
  }
  r = await post(CDU, 'PERMISO_QUITAR', 'tok-punto2', { id: c1 });
  ok(r.status === 'success' && /Se quitó el permiso de celular/.test(r.message) &&
     sql('ca_prueba_cdu', `SELECT CONCAT(activo,'|',quitado_por) FROM personal_permisos WHERE id=${c1}`) === '0|CASETA PUNTO 2',
     'CDU: otro guardia quita el celular que dio Administración: «' + r.message + '»');
  r = await post(CDU, 'PERMISO_QUITAR', 'tok-planta', { id: c3 });
  ok(r.status === 'success', 'CDU: el administrador de la planta quita el radio');
  const rc = await get(CDU, 'ACCESOS_TARJETA_REGLAS', 'tok-punto1');
  const ra = await get(ATC, 'ACCESOS_TARJETA_REGLAS', 'tok-punto1');
  ok(ra.reglas.permisosEditables === true && rc.reglas.permisosEditables === true, 'las reglas: permisosEditables true en ATC y en CDU');
} catch (e) {
  fallas++; console.log('FALLA ' + (e.stack || e));
}
console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTODO BIEN');
process.exit(fallas ? 1 : 0);
