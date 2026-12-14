// ATC: los descansos programados (api/Descansos.php). Pedido del usuario: «Para ATC, en el perfil de cliente, necesito poder
// activar un check desde administrador… que ese cliente registre IDs para descanso… cuando el usuario pase su ID en el ingreso,
// mande la leyenda en rojo que diga persona no puede ingresar porque tiene descanso programado. Y ese descanso programado dura
// 24 horas, desde la hora 0 hasta el final del día». Contra las dos plantas (tests/referencia/plantas.sh): en CDU no existe.
// El servidor «a las 10:00 del 14/12/2026» (X-Prueba-Ahora). Personas inventadas.
import { execSync } from 'child_process';
const B = 'http://localhost:8796/';
const ATC = B + 'controlaccesos/', CDU = B + 'controlaccesos-cdu/';
const AHORA = '2026-12-14 10:00:00';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = (base, q) => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const post = async (raiz, accion, tok, payload = {}, ahora = AHORA) => {
  const r = await fetch(raiz + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok, 'X-Prueba-Ahora': ahora },
                                                  body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json(), { http: r.status });
};
const get = async (raiz, accion, tok, q = {}, ahora = AHORA) => {
  const r = await fetch(raiz + 'api/index.php?' + new URLSearchParams(Object.assign({ action: accion }, q)), { headers: { Authorization: 'Bearer ' + tok, 'X-Prueba-Ahora': ahora } });
  return Object.assign(await r.json(), { http: r.status });
};
let n = 0;
const uid = () => 'desc-prueba-' + (++n) + '-' + Math.random().toString(36).slice(2, 8);

try {
  // ── La base y la cuenta del cliente ──
  for (const [codigo, nombre] of [['00287', 'RAMIRO ESTEBAN VILLARREAL DUARTE'], ['00412', 'GRISELDA PAOLA RENTERIA ACUÑA'], ['01105', 'NORMA ISELA TREVIÑO GARZA']]) {
    const r = await post(ATC, 'PADRON_GUARDAR', 'tok-admin', { codigo, nombre, empresa: 'MONTAJES DEL GOLFO', cargo: 'SOLDADOR' });
    ok(r.status === 'success', 'ATC: ' + nombre + ' en la base');
  }

  // 1) Sin la casilla, el cliente no programa
  let s = await get(ATC, 'SESION', 'tok-cliente');
  ok(s.status === 'success' && !s.descansos, 'el cliente sin la casilla: SESION no dice «descansos»');
  let r = await get(ATC, 'DESCANSOS_LISTAR', 'tok-cliente');
  ok(r.http === 403 && /Administración AVBA/.test(r.message), 'sin la casilla no ve la lista (403): «' + r.message + '»');
  r = await post(ATC, 'DESCANSO_AGREGAR', 'tok-cliente', { ids: '287', desde: '2026-12-15' });
  ok(r.http === 403, 'sin la casilla no programa (403)');

  // 2) Administración le pone la casilla en Cuentas
  let c = await get(ATC, 'CUENTAS_LISTAR', 'tok-admin');
  const cli = c.cuentas.find(x => x.usuario === 'cliente');
  ok(c.descansos_disponible === true && cli && cli.descansos === false, 'Cuentas (ATC): la casilla existe y el cliente no la tiene');
  r = await post(ATC, 'CUENTA_EDITAR', 'tok-admin', { id: cli.id, descansos: 1 });
  ok(r.status === 'success' && /Ya puede programar descansos/.test(r.message), 'Administración le marca «Puede programar descansos»: «' + r.message + '»');
  c = await get(ATC, 'CUENTAS_LISTAR', 'tok-admin');
  ok(c.cuentas.find(x => x.usuario === 'cliente').descansos === true, '…y la lista de Cuentas lo dice');
  r = await post(ATC, 'CUENTA_EDITAR', 'tok-admin', { id: cli.id, descansos: 1 });
  ok(r.status === 'success' && /Sin cambios/.test(r.message), 'marcarla otra vez: sin cambios');
  // Sólo el cliente: a una cuenta de otro perfil no se le guarda
  const plantaId = c.cuentas.find(x => x.usuario === 'planta').id;
  r = await post(ATC, 'CUENTA_EDITAR', 'tok-admin', { id: plantaId, descansos: 1 });
  ok(sql('ca_prueba', `SELECT COUNT(*) FROM cuentas_descansos WHERE usuario_id=${plantaId} AND activo=1`) === '0', 'a la cuenta de la planta no se le pone (sólo el cliente)');
  s = await get(ATC, 'SESION', 'tok-cliente');
  ok(s.descansos === true, 'el cliente con la casilla: SESION dice «descansos» (su menú y su tablero lo ofrecen)');
  // Un cliente nuevo con la casilla desde que se crea
  r = await post(ATC, 'CUENTA_CREAR', 'tok-admin', { usuario: 'cliente.rh', nombre: 'RECURSOS HUMANOS CLIENTE', rol: 'CLIENTE', password: 'prueba-local-1', descansos: 1 });
  ok(r.status === 'success' && /Puede programar descansos/.test(r.message), 'una cuenta nueva del cliente con la casilla: «' + r.message + '»');

  // 3) Programar
  r = await post(ATC, 'DESCANSO_AGREGAR', 'tok-cliente', { ids: '', desde: '2026-12-15' });
  ok(r.status === 'error' && /Escribe el ID/.test(r.message), 'sin ID: «' + r.message + '»');
  r = await post(ATC, 'DESCANSO_AGREGAR', 'tok-cliente', { ids: '287', desde: '2026-12-13' });
  ok(r.status === 'error' && /ya pasó/.test(r.message), 'un día que ya pasó: «' + r.message + '»');
  r = await post(ATC, 'DESCANSO_AGREGAR', 'tok-cliente', { ids: '287', desde: '2026-12-20', hasta: '2026-12-18' });
  ok(r.status === 'error' && /antes/.test(r.message), '«hasta» antes del inicio: «' + r.message + '»');
  r = await post(ATC, 'DESCANSO_AGREGAR', 'tok-cliente', { ids: '287', desde: '2026-12-15', hasta: '2027-02-15' });
  ok(r.status === 'error' && /31 días/.test(r.message), 'más de 31 días de una vez: «' + r.message + '»');
  r = await post(ATC, 'DESCANSO_AGREGAR', 'tok-cliente', { ids: '287', desde: '2026-12-14', motivo: 'Descanso semanal' });
  ok(r.status === 'success' && r.nuevos === 1 && /RAMIRO ESTEBAN VILLARREAL DUARTE/.test(r.message) && /lun 14\/12\/2026/.test(r.message),
     'hoy, a un ID: «' + r.message + '»');
  ok(sql('ca_prueba', `SELECT CONCAT(codigo,'|',fecha,'|',motivo,'|',usuario,'|',rol) FROM accesos_descansos WHERE clave='287'`) === '00287|2026-12-14|Descanso semanal|cliente|CLIENTE',
     '…queda en la base con el ID como viene en la base, el día, el motivo y quién');
  r = await post(ATC, 'DESCANSO_AGREGAR', 'tok-cliente', { ids: '287', desde: '2026-12-14' });
  ok(r.status === 'success' && r.nuevos === 0 && /Ya estaba programado/.test(r.message), 'el mismo otra vez no se repite: «' + r.message + '»');
  r = await post(ATC, 'DESCANSO_AGREGAR', 'tok-cliente', { ids: '412, 1105 99999', desde: '2026-12-16', hasta: '2026-12-17' });
  ok(r.status === 'success' && r.nuevos === 6 && r.dias === 2 && /3 personas/.test(r.message) && /99999 no está en la base/.test(r.message),
     'varios IDs, dos días (uno no está en la base, se programa igual): «' + r.message + '»');

  // 4) La lista
  let l = await get(ATC, 'DESCANSOS_LISTAR', 'tok-cliente');
  ok(l.status === 'success' && l.proximos.length === 7 && l.proximos[0].hoy === true && l.proximos[0].nombre === 'RAMIRO ESTEBAN VILLARREAL DUARTE',
     'la lista: 7 próximos, el de hoy primero con su nombre de la base');
  ok(l.proximos.every(x => x.puede_quitar) && l.proximos.find(x => x.codigo === '99999').en_base === false, '…cada uno se puede quitar; el de fuera de la base lo dice');

  // 5) Los teléfonos: la consulta de cada minuto
  let a = await get(ATC, 'ACCESOS_ALERTAS_16H', 'tok-punto1', { desc_v: '' });
  ok(Array.isArray(a.descansos) && a.descansos.length === 7 && a.descansos.some(x => x[0] === '287' && x[1] === '2026-12-14'), 'la caseta recibe los 7 descansos (clave, día…)');
  const v = a.desc_v;
  a = await get(ATC, 'ACCESOS_ALERTAS_16H', 'tok-punto1', { desc_v: v });
  ok(a.desc_sin_cambios === true && !a.descansos, 'con la misma versión: sin cambios (no viaja la lista)');
  a = await get(ATC, 'ACCESOS_ALERTAS_16H', 'tok-punto1', {});
  ok(a.descansos === undefined && a.desc_v === undefined, 'una página de antes (sin desc_v) no recibe nada');

  // 6) «Buscar persona»
  let per = await get(ATC, 'ACCESOS_PERSONA', 'tok-punto1', { id: '00287' });
  ok(Array.isArray(per.descansos) && per.descansos.length === 1 && per.descansos[0].fecha === '2026-12-14', '«Buscar persona»: su descanso de hoy');

  // 7) La entrada que llega de un teléfono que no lo sabía: se registra (ya entró) y avisa
  r = await post(ATC, 'ACCESO_REGISTRAR', 'tok-punto1', { uid: uid(), tipo: 'entrada', codigo: '00287', capturado: '2026-12-14 06:10:00', origen: 'manual' });
  ok(r.status === 'success' && r.descanso === 'lun 14/12/2026', 'una entrada de hoy: se registra y responde «descanso» (' + r.descanso + ')');
  r = await post(ATC, 'ACCESO_REGISTRAR', 'tok-punto1', { uid: uid(), tipo: 'entrada', codigo: '00287', capturado: '2026-12-13 23:50:00', origen: 'manual' });
  ok(r.status === 'success' && !r.descanso, 'la de ayer a las 23:50 (antes de las 00:00 de su descanso): sin aviso');
  r = await post(ATC, 'ACCESO_REGISTRAR', 'tok-punto1', { uid: uid(), tipo: 'salida', codigo: '00287', capturado: '2026-12-14 07:00:00', origen: 'manual' });
  ok(r.status === 'success' && !r.descanso, 'su SALIDA se registra sin aviso');

  // 8) El intento que anota la caseta: una incidencia con su nombre
  r = await post(ATC, 'ACCESO_INCIDENCIA', 'tok-punto1', { uid: uid(), incidencia: 'DESCANSO', detalle: 'Descanso programado: lun 14/12/2026', codigo: '00287', capturado: '2026-12-14 06:11:00', origen: 'tarjeta' });
  ok(r.status === 'success' && /Intentó entrar con descanso programado/.test(r.message), 'el intento queda como incidencia: «' + r.message + '»');
  const t = await get(ATC, 'TABLERO', 'tok-admin', { desde: '2026-12-14', hasta: '2026-12-14' });
  ok(t.status === 'success' && (t.incidencias_tipo || []).some(x => x.tipo === 'DESCANSO' && x.nombre === 'Intentó entrar con descanso programado'),
     'el tablero la cuenta con su nombre («Incidencias por tipo»)');

  // 9) Quitar
  const deHoy = l.proximos.find(x => x.codigo === '00287');
  r = await post(ATC, 'DESCANSO_QUITAR', 'tok-cliente', { id: deHoy.id });
  ok(r.status === 'success' && /ese día puede entrar/.test(r.message), 'el cliente lo quita: «' + r.message + '»');
  ok(sql('ca_prueba', `SELECT CONCAT(IFNULL(vigente,'-'),'|',quitado_por) FROM accesos_descansos WHERE id=${deHoy.id}`) === '-|CLIENTE DE PRUEBA', '…queda en el historial (quién lo quitó)');
  a = await get(ATC, 'ACCESOS_ALERTAS_16H', 'tok-punto1', { desc_v: v });
  ok(a.desc_v !== v && a.descansos.length === 6 && !a.descansos.some(x => x[0] === '287'), 'la caseta: la versión cambió y ya no lo trae');
  r = await post(ATC, 'ACCESO_REGISTRAR', 'tok-punto1', { uid: uid(), tipo: 'entrada', codigo: '00287', capturado: '2026-12-14 08:00:00', origen: 'manual' });
  ok(r.status === 'success' && !r.descanso, '…y su entrada ya no avisa');
  r = await post(ATC, 'DESCANSO_QUITAR', 'tok-cliente', { id: deHoy.id });
  ok(r.status === 'error' && /ya no está programado/.test(r.message), 'quitarlo otra vez: «' + r.message + '»');
  // Uno de un día que ya pasó no se quita (al día siguiente)
  const del16 = l.proximos.find(x => x.codigo === '00412' && x.fecha === '2026-12-16');
  r = await post(ATC, 'DESCANSO_QUITAR', 'tok-cliente', { id: del16.id }, '2026-12-17 09:00:00');
  ok(r.status === 'error' && /ya pasó/.test(r.message), 'un día que ya pasó no se quita: «' + r.message + '»');
  r = await get(ATC, 'DESCANSO_QUITAR', 'tok-cliente', { id: del16.id });
  ok(r.status !== 'success', 'por GET (un enlace) no se quita');

  // 10) Administración también; otros perfiles no
  r = await post(ATC, 'DESCANSO_AGREGAR', 'tok-admin', { ids: '1105', desde: '2026-12-20' });
  ok(r.status === 'success' && r.nuevos === 1, 'Administración AVBA también programa');
  for (const [tok, nom] of [['tok-planta', 'el administrador de la planta'], ['tok-punto1', 'el guardia'], ['tok-nomina', 'Nómina'], ['tok-medico', 'el servicio médico']]) {
    r = await post(ATC, 'DESCANSO_AGREGAR', tok, { ids: '287', desde: '2026-12-21' });
    ok(r.status !== 'success' && sql('ca_prueba', `SELECT COUNT(*) FROM accesos_descansos WHERE fecha='2026-12-21'`) === '0', nom + ' no programa (' + r.http + ')');
  }
  // Quitarle la casilla: ya no puede (y si deja de ser cliente, también se le quita)
  r = await post(ATC, 'CUENTA_EDITAR', 'tok-admin', { id: cli.id, descansos: 0 });
  ok(r.status === 'success' && /Ya no programa descansos/.test(r.message), 'Administración le quita la casilla: «' + r.message + '»');
  r = await get(ATC, 'DESCANSOS_LISTAR', 'tok-cliente');
  ok(r.http === 403, '…y ya no ve la lista');
  const rh = (await get(ATC, 'CUENTAS_LISTAR', 'tok-admin')).cuentas.find(x => x.usuario === 'cliente.rh');
  r = await post(ATC, 'CUENTA_EDITAR', 'tok-admin', { id: rh.id, rol: 'AVBA' });
  ok(r.status === 'success' && /Ya no programa descansos/.test(r.message), 'una cuenta que deja de ser cliente pierde la casilla: «' + r.message + '»');

  // 11) CDU: no existe
  c = await get(CDU, 'CUENTAS_LISTAR', 'tok-admin');
  ok(c.descansos_disponible === false && c.cuentas.every(x => x.descansos === false), 'CDU: Cuentas no ofrece la casilla');
  const cliCdu = c.cuentas.find(x => x.usuario === 'cliente');
  await post(CDU, 'CUENTA_EDITAR', 'tok-admin', { id: cliCdu.id, descansos: 1 });
  s = await get(CDU, 'SESION', 'tok-cliente');
  ok(!s.descansos, 'CDU: aunque llegue la casilla, el cliente no programa');
  r = await post(CDU, 'DESCANSO_AGREGAR', 'tok-admin', { ids: '287', desde: '2026-12-15' });
  ok(r.status === 'error' && /no se programan descansos/.test(r.message), 'CDU: «' + r.message + '»');
  a = await get(CDU, 'ACCESOS_ALERTAS_16H', 'tok-punto1', { desc_v: '' });
  ok(a.descansos === undefined, 'CDU: la caseta no recibe descansos');
  r = await post(CDU, 'ACCESO_INCIDENCIA', 'tok-punto1', { uid: uid(), incidencia: 'DESCANSO', detalle: 'x', codigo: '00287', capturado: '2026-12-14 06:11:00', origen: 'tarjeta' });
  ok(r.status === 'error', 'CDU: la incidencia «DESCANSO» no se acepta');
} catch (e) {
  fallas++;
  console.log('FALLA ' + (e && e.stack || e));
}
console.log(fallas ? `\n${fallas} falla(s)` : '\nTodo bien');
process.exit(fallas ? 1 : 0);
