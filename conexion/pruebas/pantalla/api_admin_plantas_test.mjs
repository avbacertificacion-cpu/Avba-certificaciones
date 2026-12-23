// Administración AVBA brinca de una planta a otra con el mismo usuario y la misma contraseña (api/CuentasPlantas.php). Pedido del usuario:
// «administradores, que también pueden ir brincando de una planta a otra, tal vez utilizando el mismo usuario y la misma contraseña». La
// cuenta vive en ATC y puede ver «todas», también las plantas que se agreguen después; la que ya había en otra planta con ese usuario se
// une. Y lo que no se puede: dar una planta que uno no ve, tocar la cuenta de quien ve más, entrar a ATC con una cuenta de Administración de
// otra planta. Con ATC, CDU y TMZ en el mismo dominio y una planta nueva que nace a media prueba. Cuentas inventadas.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
const B = 'http://localhost:8796/', DIR = '/tmp/ca-plantas/';
const P = { atc: 'controlaccesos', cdu: 'controlaccesos-cdu', tmz: 'controlaccesos-tmz', xyz: 'controlaccesos-xyz' };
const base = p => p === 'atc' ? 'ca_prueba' : 'ca_prueba_' + p;
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const maria = (args) => execFileSync('mariadb', ['--default-character-set=utf8mb4', '-N', '-B', '-uprueba', '-pprueba', '-h127.0.0.1', ...args]).toString().trim();
const sql = (p, q) => maria([base(p), '-e', q]);
const post = async (p, accion, tok, payload = {}) => {
  const r = await fetch(B + P[p] + '/api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: JSON.stringify({ action: accion, payload }) });
  const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch { j = { texto: t }; }
  return Object.assign(j, { http: r.status });
};
const get = async (p, accion, tok) => { const r = await fetch(B + P[p] + '/api/index.php?action=' + accion, { headers: tok ? { Authorization: 'Bearer ' + tok } : {} }); const t = await r.text(); try { return Object.assign(JSON.parse(t), { http: r.status }); } catch { return { texto: t, http: r.status }; } };
const entrar = (p, usuario, password) => post(p, 'LOGIN', '', { usuario, password, dispositivo_desc: 'Prueba' });
const huella = c => execFileSync('php', ['-r', 'echo password_hash($argv[1], PASSWORD_DEFAULT);', c]).toString();
const nueva = (p, u, rol, clave) => { sql(p, `INSERT INTO usuarios (usuario, password_hash, rol, nombre, activo) VALUES ('${u}', '${huella(clave)}', '${rol}', '${u.toUpperCase()}', 1)`); return +sql(p, `SELECT id FROM usuarios WHERE usuario = '${u}'`); };
const claves = r => (r.plantas || []).map(x => x.clave).join();
const espejo = (p, u) => sql(p, `SELECT CONCAT(u.id, '|', u.rol, '|', u.activo, '|', c.origen, '|', c.plantas) FROM usuarios u JOIN cuentas_plantas c ON c.usuario_id = u.id WHERE u.usuario = '${u}'`);
// Hace tantos segundos que el espejo le preguntó a su casa (la hora de la planta, no la de MariaDB)
const revisadoHace = (p, u, seg) => sql(p, `UPDATE cuentas_plantas c JOIN usuarios x ON x.id = c.usuario_id SET c.revisado = '${new Date(Date.now() - seg * 1000).toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' })}' WHERE x.usuario = '${u}'`);
const cuentaDe = async (p, u, tok = 'tok-admin') => ((await get(p, 'CUENTAS_LISTAR', tok)).cuentas || []).find(c => c.usuario === u);

try {
  let r, c;
  // ── 0) Como está hoy: la misma persona con una cuenta de Administración aparte en cada planta (en CDU, con otra contraseña) ──
  const idAtc = nueva('atc', 'jefe', 'ADMIN', 'clave-de-atc-1'), idCdu = nueva('cdu', 'jefe', 'ADMIN', 'clave-de-cdu-1'), idTmz = nueva('tmz', 'jefe', 'ADMIN', 'clave-de-atc-1');
  nueva('cdu', 'solo.cdu', 'ADMIN', 'clave-solo-cdu');
  r = await entrar('atc', 'jefe', 'clave-de-atc-1');
  const tSolo = r.token;
  ok(r.status === 'success' && r.rol === 'ADMIN' && r.plantas.length === 0, 'sin marcarle plantas, en ATC entra y sólo ve ATC');
  r = await entrar('cdu', 'jefe', 'clave-de-cdu-1');
  const tViejo = r.token;
  ok(r.status === 'success' && r.plantas.length === 0, 'y a CDU con la contraseña que tiene allá');

  // ── 1) Quién puede dar qué ──
  r = await post('atc', 'CUENTA_EDITAR', tSolo, { id: idAtc, plantas: ['todas'] });
  ok(r.status === 'error' && !sql('atc', `SELECT COUNT(*) FROM cuentas_plantas WHERE usuario_id = ${idAtc}`).match(/[1-9]/), 'nadie se da plantas a sí mismo: ' + r.message);
  r = await post('atc', 'CUENTA_CREAR', tSolo, { usuario: 'cliente.x', nombre: 'Cliente', rol: 'CLIENTE', password: 'clave-cliente-1', plantas: ['cdu'] });
  ok(r.status === 'error' && /Tu cuenta no ve la planta CDU/.test(r.message) && !(await cuentaDe('atc', 'cliente.x')), 'ni da una que no ve: ' + r.message);
  r = await post('atc', 'CUENTA_CREAR', 'tok-admin', { usuario: 'cliente.x', nombre: 'Cliente', rol: 'CLIENTE', password: 'clave-cliente-1', plantas: ['cdu', 'tmz'] });
  ok(r.status === 'success' && /las plantas CDU y TMZ/.test(r.message), 'quien ve todas, sí: ' + r.message);
  const idCli = (await cuentaDe('atc', 'cliente.x')).id;
  r = await post('atc', 'CUENTA_EDITAR', tSolo, { id: idCli, password: 'otra-clave-123' });
  ok(r.status === 'error' && /que tu cuenta no ve/.test(r.message) && (await entrar('cdu', 'cliente.x', 'clave-cliente-1')).status === 'success', 'ni le cambia la contraseña a quien ve plantas que él no (con ella entraría ahí): ' + r.message);
  r = await post('atc', 'CUENTA_EDITAR', tSolo, { id: idCli, rol: 'PLANTA' });
  ok(r.status === 'error', 'ni el perfil');
  r = await post('atc', 'CUENTA_EDITAR', tSolo, { id: idCli, activo: false });
  ok(r.status === 'success' && (await entrar('cdu', 'cliente.x', 'clave-cliente-1')).status === 'error', 'desactivarla sí puede (y deja de entrar a todas)');
  r = await post('atc', 'CUENTA_EDITAR', tSolo, { id: idCli, activo: true });
  ok(r.status === 'error', '…pero no volverla a activar');
  r = await post('atc', 'CUENTA_EDITAR', tSolo, { id: idCli, plantas: ['cdu'], password: 'otra-clave-123', activo: true });
  ok(r.status === 'error', '…ni quitándole sólo una de las dos');
  r = await post('atc', 'CUENTA_EDITAR', tSolo, { id: idCli, plantas: [], password: 'otra-clave-123', activo: true });
  ok(r.status === 'success' && (await entrar('atc', 'cliente.x', 'otra-clave-123')).status === 'success' && (await entrar('cdu', 'cliente.x', 'otra-clave-123')).codigo === 'OTRA_PLANTA',
     'quitándole las plantas que él no ve, ya es sólo de aquí y la administra');
  const idAdmin = (await cuentaDe('atc', 'admin')).id;
  for (const [q, cambio] of [['la contraseña', { password: 'intruso-12345' }], ['nada (desactivarla)', { activo: false }], ['las plantas', { plantas: [] }], ['ni el nombre', { nombre: 'OTRO' }]]) {
    r = await post('atc', 'CUENTA_EDITAR', tSolo, { id: idAdmin, ...cambio });
    ok(r.status === 'error' && /todas las plantas/.test(r.message), 'a la de Administración que ve más no le cambia ' + q);
  }
  r = await post('atc', 'CUENTA_CREAR', 'tok-admin', { usuario: 'cliente.todas', nombre: 'Cliente', rol: 'CLIENTE', password: 'clave-cliente-1', plantas: ['todas'] });
  ok(r.status === 'error' && /sólo para Administración AVBA/.test(r.message), '«todas» no se le da a un cliente: ' + r.message);
  r = await post('cdu', 'CUENTA_CREAR', 'tok-admin', { usuario: 'otro.jefe', nombre: 'Otro', rol: 'ADMIN', password: 'clave-otro-12', plantas: ['atc'] });
  ok(r.status === 'error' && /se crea en la planta ATC/.test(r.message), 'la de Administración que ve varias se crea en ATC: ' + r.message);

  // ── 2) A «jefe» se le marcan todas: como ya tenía cuenta en CDU y TMZ, primero se pregunta si es la misma persona ──
  r = await post('atc', 'CUENTA_EDITAR', 'tok-admin', { id: idAtc, plantas: ['todas'] });
  ok(r.status === 'error' && r.codigo === 'UNIR' && /CDU y TMZ/.test(r.message) && (await cuentaDe('atc', 'jefe')).plantas.length === 0, 'avisa antes de unirlas y no guarda nada: ' + r.message);
  r = await post('atc', 'CUENTA_EDITAR', 'tok-admin', { id: idAtc, plantas: ['todas'], unir: 1 });
  ok(r.status === 'success' && /todas las plantas/.test(r.message) && (await cuentaDe('atc', 'jefe')).plantas.join() === 'todas', 'con la confirmación: ' + r.message);
  r = await entrar('cdu', 'jefe', 'clave-de-cdu-1');
  ok(r.status === 'success' && espejo('cdu', 'jefe') === '', 'mientras no entra con la de ATC, la de CDU sigue como estaba (nadie se queda afuera)');

  // …pero si en ATC la desactivan antes de que se una, tampoco entra ya a CDU con la de CDU
  const idBaja = nueva('atc', 'exjefe', 'ADMIN', 'clave-baja-atc'); nueva('cdu', 'exjefe', 'ADMIN', 'clave-baja-cdu');
  await post('atc', 'CUENTA_EDITAR', 'tok-admin', { id: idBaja, plantas: ['cdu'], unir: 1 });
  const tBaja = (await entrar('cdu', 'exjefe', 'clave-baja-cdu')).token;
  await post('atc', 'CUENTA_EDITAR', 'tok-admin', { id: idBaja, activo: false });
  r = await entrar('cdu', 'exjefe', 'clave-baja-cdu');
  ok(!!tBaja && r.status === 'error' && !r.token && (await get('cdu', 'SESION', tBaja)).http === 401 && espejo('cdu', 'exjefe').split('|')[2] === '0', 'dada de baja en ATC antes de unirse: la contraseña vieja de CDU ya no abre, y se cierran sus sesiones de allá');
  // (con una sola activa, a la desactivada sí se le puede quitar lo que tenía)
  r = await post('atc', 'CUENTA_EDITAR', 'tok-admin', { id: idBaja, rol: 'CLIENTE', plantas: [] });
  ok(r.status === 'success' && (await cuentaDe('atc', 'exjefe')).rol === 'CLIENTE', 'y a la que ya está desactivada se le puede quitar el perfil y las plantas: ' + r.message);

  // ── 3) Entra en ATC y con la MISMA contraseña a CDU y a TMZ: sus cuentas de allá se unen ──
  r = await entrar('atc', 'jefe', 'clave-de-atc-1');
  ok(claves(r) === 'cdu,tmz', 'en ATC su sesión trae las otras plantas: ' + claves(r));
  r = await entrar('cdu', 'jefe', 'clave-de-atc-1');
  let tCdu = r.token;
  ok(r.status === 'success' && r.rol === 'ADMIN' && claves(r) === 'atc,tmz' && espejo('cdu', 'jefe') === idCdu + '|ADMIN|1|atc|todas', 'en CDU entra con la de ATC; es la misma cuenta de antes (su número no cambia: lo que registró sigue siendo suyo)');
  ok((await get('cdu', 'SESION', tViejo)).http === 401, 'las sesiones que tenía abiertas con la contraseña vieja se cierran');
  r = await entrar('cdu', 'jefe', 'clave-de-cdu-1');
  ok(r.status === 'error' && !r.codigo, 'y la contraseña vieja de CDU ya no sirve');
  sql('cdu', "DELETE FROM login_intentos");
  r = await entrar('tmz', 'jefe', 'clave-de-atc-1');
  ok(r.status === 'success' && claves(r) === 'atc,cdu' && espejo('tmz', 'jefe').startsWith(idTmz + '|ADMIN|1|atc'), 'TMZ (tenía la misma contraseña): también se une al entrar');
  r = await get('cdu', 'SESION', tCdu);
  ok(r.cuenta_de && r.cuenta_de.clave === 'atc' && r.plantas_instaladas.map(x => x.clave).join() === 'atc,tmz', 'su sesión de CDU dice que su cuenta es de ATC (allá se cambia la contraseña)');
  r = await post('cdu', 'CAMBIAR_MI_CONTRASENA', tCdu, { actual: 'clave-de-atc-1', nueva: 'clave-nueva-123' });
  ok(r.codigo === 'EN_SU_PLANTA', 'en CDU no se cambia: ' + r.message);

  // ── 4) En CDU administra como siempre, y puede dar las plantas que ve ──
  r = await post('cdu', 'CUENTA_CREAR', tCdu, { usuario: 'guardia.nuevo', nombre: 'Guardia', rol: 'ACCESOS', turno: 'D', password: 'clave-guardia-1' });
  ok(r.status === 'success', 'crea al guardia de CDU');
  r = await post('cdu', 'CUENTA_CREAR', tCdu, { usuario: 'cliente.cdu', nombre: 'Cliente de CDU', rol: 'CLIENTE', password: 'clave-cliente-2', plantas: ['atc', 'tmz'] });
  ok(r.status === 'success' && (await entrar('tmz', 'cliente.cdu', 'clave-cliente-2')).status === 'success', 'y a un cliente de CDU que también ve ATC y TMZ');
  const tLocal = (await entrar('cdu', 'solo.cdu', 'clave-solo-cdu')).token;
  r = await get('cdu', 'CUENTAS_LISTAR', tLocal);
  ok(r.mis_plantas.length === 0 && r.veo_todas === false && !r.roles_plantas.includes('ADMIN'), 'la de Administración que sólo es de CDU no puede dar otras plantas');
  r = await post('cdu', 'CUENTA_CREAR', tLocal, { usuario: 'espia', nombre: 'Espía', rol: 'PLANTA', password: 'clave-espia-12', plantas: ['atc'] });
  ok(r.status === 'error' && /no ve la planta ATC/.test(r.message), '…ni crearse una para entrar a ATC: ' + r.message);
  r = await post('cdu', 'CUENTA_EDITAR', tLocal, { id: idCdu, password: 'intruso-12345' });
  ok(r.status === 'error' && /es de la planta ATC/.test(r.message), '…ni cambiar la de quien vive en ATC');
  r = await entrar('atc', 'solo.cdu', 'clave-solo-cdu');
  ok(r.codigo === 'OTRA_PLANTA' && r.planta === 'cdu' && !r.token, 'y en ATC no entra: su cuenta es de CDU');
  // …aunque alguien escribiera en la base de CDU que ve todas: Administración que ve varias sólo vive en ATC
  sql('cdu', "INSERT INTO cuentas_plantas (usuario_id, plantas, origen, actualizado) SELECT id, 'atc,tmz,todas', '', NOW() FROM usuarios WHERE usuario = 'solo.cdu'");
  r = await entrar('atc', 'solo.cdu', 'clave-solo-cdu');
  ok(r.codigo === 'OTRA_PLANTA' && sql('atc', "SELECT COUNT(*) FROM usuarios WHERE usuario = 'solo.cdu'") === '0', '…ni con su base alterada: ATC sólo reconoce a las que viven en ATC');
  ok((await entrar('tmz', 'solo.cdu', 'clave-solo-cdu')).codigo === 'OTRA_PLANTA' && claves(await entrar('cdu', 'solo.cdu', 'clave-solo-cdu')) === '', '…ni TMZ, ni su sesión de CDU ofrece otras');

  // ── 5) Cambia su contraseña en ATC: en las otras se cierran sus sesiones (Administración se revisa cada minuto) ──
  revisadoHace('cdu', 'jefe', 5);
  sql('atc', `UPDATE usuarios SET password_hash = '${huella('clave-de-atc-2')}' WHERE id = ${idAtc}`);
  ok((await get('cdu', 'SESION', tCdu)).status === 'success', 'a los 5 segundos todavía no se le ha preguntado a ATC');
  revisadoHace('cdu', 'jefe', 61);
  ok((await get('cdu', 'SESION', tCdu)).http === 401, 'al minuto, CDU ve que cambió y cierra su sesión');
  const tA = (await entrar('cdu', 'jefe', 'clave-de-atc-2')).token;
  sql('atc', `UPDATE usuarios SET password_hash = '${huella('clave-de-atc-3')}' WHERE id = ${idAtc}`);
  tCdu = (await entrar('cdu', 'jefe', 'clave-de-atc-3')).token;
  ok(tCdu && (await get('cdu', 'SESION', tA)).http === 401, 'entrar con la nueva en un equipo cierra en ese momento las que quedaban con la anterior');

  // Quien esté entrando con la anterior justo cuando se cambia no se queda con una sesión (comprobar una contraseña tarda; la sesión se abre después)
  let coladas = 0;
  for (let v = 0; v < 5; v++) {
    const a = 'clave-carrera-' + v, b = 'clave-carrera-' + (v + 1), abiertas = [];
    if (!v) { nueva('atc', 'carrera', 'PLANTA', a); }
    const t0 = (await entrar('atc', 'carrera', a)).token;
    let sigue = true;
    const intruso = (async () => { while (sigue) { const x = await entrar('atc', 'carrera', a); if (x.token) abiertas.push(x.token); } })();
    await new Promise(z => setTimeout(z, 60 + v * 17));
    const c1 = await post('atc', 'CAMBIAR_MI_CONTRASENA', t0, { actual: a, nueva: b });
    sigue = false; await intruso; sql('atc', "DELETE FROM login_intentos");
    if (c1.status !== 'success') { fallas++; console.log('FALLA no se cambió la contraseña: ' + c1.message); }
    for (const t of abiertas) if ((await get('atc', 'SESION', t)).status === 'success') coladas++;
  }
  ok(coladas === 0, 'cambiar la contraseña cierra también la sesión que se estaba abriendo en ese momento con la anterior (' + coladas + ' de 5)');

  // Lo que guardó sin señal en CDU entra aunque en ese rato haya cambiado su contraseña (la llave de subida es de su cuenta, que sigue activa)
  const llave = (await entrar('cdu', 'jefe', 'clave-de-atc-3')).llave_envio;
  tCdu = (await entrar('cdu', 'jefe', 'clave-de-atc-3')).token;
  sql('atc', `UPDATE usuarios SET password_hash = '${huella('clave-de-atc-4')}' WHERE id = ${idAtc}`); revisadoHace('cdu', 'jefe', 61);
  r = await post('cdu', 'ACCESOS_EXISTEN', '', { llave_envio: llave, uids: ['u-prueba-1'] });
  ok(llave && r.status === 'success' && (await get('cdu', 'SESION', tCdu)).http === 401, 'cambió su contraseña en ATC: lo que tenía guardado sin señal sube a la primera, y su sesión se cierra');
  sql('atc', `UPDATE cuentas_plantas SET plantas = 'tmz' WHERE usuario_id = ${idAtc}`); revisadoHace('cdu', 'jefe', 61);
  r = await post('cdu', 'ACCESOS_EXISTEN', '', { llave_envio: llave, uids: ['u-prueba-1'] });
  ok(r.http === 401 && r.codigo === 'LLAVE', '…pero si en ATC le quitan CDU, su llave ya no sirve ahí');
  sql('atc', `UPDATE cuentas_plantas SET plantas = 'todas' WHERE usuario_id = ${idAtc}; UPDATE usuarios SET password_hash = '${huella('clave-de-atc-3')}' WHERE id = ${idAtc}`);
  tCdu = (await entrar('cdu', 'jefe', 'clave-de-atc-3')).token;

  // Los intentos se cuentan por cuenta, se escriba como se escriba (para MariaDB «púnto1» y «punto1» son el mismo usuario)
  for (const u of ['punto1', 'PÚNTO1', 'punt\u200bo1', 'punto\u03011']) r = await entrar('cdu', u, 'no-es-esta-1');
  ok(r.status === 'error' && !r.espera, 'cuatro contraseñas equivocadas, cada una con el usuario escrito de otra forma');
  r = await entrar('cdu', ' puntó1 ', 'no-es-esta-1');
  ok(r.espera > 0 && (await entrar('cdu', 'punto1', 'prueba-local')).espera > 0, 'a la quinta la cuenta espera: ' + r.message);
  ok(sql('cdu', "SELECT CONCAT(usuario, intentos) FROM login_intentos WHERE usuario LIKE 'p%'") === 'punto15', '(un solo renglón, con sus cinco intentos)');
  r = await entrar('cdu', 'ｐunto1', 'no-es-esta-1');
  ok(r.status === 'error' && !r.espera && r.message === 'Usuario o contraseña incorrectos.', 'con letras que ningún usuario lleva: no hay tal cuenta');
  sql('cdu', 'DELETE FROM login_intentos');

  // ── 6) Lo delicado se confirma con ATC en ese momento ──
  revisadoHace('cdu', 'jefe', 1);
  const cfg = DIR + P.atc + '/config/config.php';
  fs.renameSync(cfg, cfg + '.fuera');
  try {
    ok((await get('cdu', 'SESION', tCdu)).status === 'success', 'si ATC no contesta, su sesión de CDU sigue');
    r = await post('cdu', 'CUENTA_CREAR', tCdu, { usuario: 'a.ciegas', nombre: 'A ciegas', rol: 'ACCESOS', turno: 'D', password: 'clave-ciegas-1' });
    ok(r.http === 503 && /No se pudo confirmar tu cuenta/.test(r.message) && !sql('cdu', "SELECT COUNT(*) FROM usuarios WHERE usuario = 'a.ciegas'").match(/[1-9]/), '…pero crear una cuenta, no: ' + r.message);
    const h = [(await get('cdu', 'SUP_ENLACE', tCdu)).http, (await get('cdu', 'REG_ENLACE', tCdu)).http, (await post('cdu', 'CORREO_DESTINO_GUARDAR', tCdu, { nombre: 'X', correo: 'x@example.com' })).http, (await post('cdu', 'SP_ENLACE_GUARDAR', tCdu, { url: 'https://example.sharepoint.com/x' })).http];
    ok(h.join() === '503,503,503,503', '…ni ver los enlaces que sirven sin cuenta, ni cambiar el del Excel, ni agregar un correo: ' + h.join());
    r = await post('cdu', 'CUENTA_CREAR', tLocal, { usuario: 'de.local', nombre: 'De local', rol: 'ACCESOS', turno: 'D', password: 'clave-local-1' });
    ok(r.status === 'success', 'la Administración que sólo es de CDU no depende de ATC para nada');
  } finally { fs.renameSync(cfg + '.fuera', cfg); }
  sql('atc', `UPDATE usuarios SET activo = 0 WHERE id = ${idAtc}`);
  revisadoHace('cdu', 'jefe', 1);
  r = await post('cdu', 'CUENTA_CREAR', tCdu, { usuario: 'a.deshoras', nombre: 'A deshoras', rol: 'ACCESOS', turno: 'D', password: 'clave-deshoras' });
  ok(r.http === 401 && !sql('cdu', "SELECT COUNT(*) FROM usuarios WHERE usuario = 'a.deshoras'").match(/[1-9]/) && espejo('cdu', 'jefe').split('|')[2] === '0', 'desactivada en ATC hace un segundo: ya no crea nada en CDU y su copia se apaga');
  sql('atc', `UPDATE usuarios SET activo = 1 WHERE id = ${idAtc}`);

  // ── 7) Un usuario de Administración no se crea dos veces ──
  r = await post('atc', 'CUENTA_CREAR', 'tok-admin', { usuario: 'solo.cdu', nombre: 'Solo CDU', rol: 'ADMIN', password: 'clave-atc-solo' });
  ok(r.status === 'error' && /marca también la planta CDU/.test(r.message), 'en ATC, con el usuario de una que ya hay en CDU: ' + r.message);
  r = await post('atc', 'CUENTA_CREAR', 'tok-admin', { usuario: 'solo.cdu', nombre: 'Solo CDU', rol: 'ADMIN', password: 'clave-atc-solo', plantas: ['cdu'] });
  ok(r.codigo === 'UNIR' && sql('atc', "SELECT COUNT(*) FROM usuarios WHERE usuario = 'solo.cdu'") === '0', 'marcándole CDU, pregunta si es la misma persona');
  sql('cdu', "DELETE c FROM cuentas_plantas c JOIN usuarios u ON u.id = c.usuario_id WHERE u.usuario = 'solo.cdu'");
  r = await post('atc', 'CUENTA_CREAR', 'tok-admin', { usuario: 'solo.cdu', nombre: 'Solo CDU', rol: 'ADMIN', password: 'clave-atc-solo', plantas: ['cdu'], unir: 1 });
  ok(r.status === 'success' && claves(await entrar('cdu', 'solo.cdu', 'clave-atc-solo')) === 'atc' && (await entrar('tmz', 'solo.cdu', 'clave-atc-solo')).codigo === 'OTRA_PLANTA', 'y ya entra a ATC y a CDU con una sola contraseña (a TMZ no: no se le marcó)');
  r = await post('atc', 'CUENTA_CREAR', 'tok-admin', { usuario: 'punto1', nombre: 'Otra persona', rol: 'ADMIN', password: 'clave-atc-solo', plantas: ['cdu'], unir: 1 });
  ok(r.status === 'error', 'con el usuario de un guardia no se une nada: ' + r.message);
  sql('atc', "DELETE FROM usuarios WHERE usuario = 'punto2'");
  r = await post('atc', 'CUENTA_CREAR', 'tok-admin', { usuario: 'punto2', nombre: 'Otra persona', rol: 'ADMIN', password: 'clave-atc-solo', plantas: ['todas'], unir: 1 });
  ok(r.status === 'error' && /ya hay otra cuenta «punto2» \(de esa planta\)/.test(r.message), '…tampoco si en ATC no existe: ' + r.message);

  // ── 8) Nace una planta (XYZ): con copiar su carpeta y su config.php las demás ya la ven, y se abre con la cuenta de ATC ──
  execFileSync('mysql', ['-uroot', '-e', "DROP DATABASE IF EXISTS ca_prueba_xyz; CREATE DATABASE ca_prueba_xyz CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; GRANT ALL ON ca_prueba_xyz.* TO 'prueba'@'127.0.0.1'; FLUSH PRIVILEGES"]);
  const X = DIR + P.xyz + '/';
  execFileSync('cp', ['-a', DIR + P.tmz, DIR + P.xyz]);
  // (está en Quintana Roo: una hora más)
  fs.writeFileSync(X + 'config/config.php', fs.readFileSync(X + 'config/config.php', 'utf8').replace(/ca_prueba_tmz/g, 'ca_prueba_xyz').replace(/controlaccesos-tmz/g, P.xyz).replace('America/Mexico_City', 'America/Cancun'));
  // Todavía sin SUS reglas (sólo trae las de TMZ): no trabaja, y nadie la ve
  r = await get('xyz', 'INSTALAR_ESTADO', '');
  ok(r.http === 503 && /no está completa/.test(r.texto || ''), 'sin su archivo de reglas la planta no contesta (503 en texto), en vez de trabajar con las de ATC');
  ok((await fetch(B + P.xyz + '/descargar.php?tipo=reporte&f=x')).status === 503, '…ni descargar.php');
  ok((await get('atc', 'CUENTAS_LISTAR', 'tok-admin')).plantas_otras.map(x => x.clave).join() === 'cdu,tmz', '…y las demás no la ofrecen');
  const reglas = JSON.parse(fs.readFileSync(X + 'api/plantas/tmz.json', 'utf8')); reglas.nombre = 'XYZ';
  fs.writeFileSync(X + 'api/plantas/xyz.json', JSON.stringify(reglas)); fs.rmSync(X + 'api/plantas/tmz.json');
  for (const p of ['atc', 'cdu', 'tmz']) ok((await get(p, 'CUENTAS_LISTAR', 'tok-admin')).plantas_otras.some(x => x.clave === 'xyz' && x.nombre === 'XYZ'), p.toUpperCase() + ' ya la ofrece, sin haberle tocado nada');
  r = await get('xyz', 'INSTALAR_ESTADO', '');
  ok(r.instalar === true && r.conectada === true, 'recién instalada, sin cuentas: ofrece entrar con la de Administración AVBA de ATC');
  for (let i = 0; i < 5; i++) r = await post('xyz', 'INSTALAR', '', { clave: 'no-es-la-clave', nombre: 'Intruso', usuario: 'intruso', password: 'intruso-1234' });
  await post('xyz', 'INSTALAR', '', { clave: 'no-es-la-clave', nombre: 'Intruso', usuario: 'intruso', password: 'intruso-1234' });
  r = await post('xyz', 'INSTALAR', '', { clave: 'clave-local-prueba', nombre: 'Intruso', usuario: 'intruso', password: 'intruso-1234' });
  ok(r.status === 'error' && r.espera > 0 && sql('xyz', 'SELECT COUNT(*) FROM usuarios') === '0', 'la clave de instalación tampoco se puede adivinar probando: ' + r.message);
  // En espera en ATC por contraseñas equivocadas: aquí tampoco entra, aunque los relojes de las dos plantas no digan la misma hora
  const enHora = (z, min) => new Date(Date.now() + min * 60000).toLocaleString('sv-SE', { timeZone: z });
  sql('atc', `INSERT INTO login_intentos (usuario, intentos, bloqueado_hasta) VALUES ('jefe', 9, '${enHora('America/Mexico_City', 10)}')`);
  r = await entrar('xyz', 'jefe', 'clave-de-atc-3');
  ok(r.status === 'error' && sql('xyz', 'SELECT COUNT(*) FROM usuarios') === '0', 'en espera en ATC (contraseñas equivocadas): en la nueva tampoco entra');
  sql('atc', "DELETE FROM login_intentos WHERE usuario = 'jefe'");
  r = await entrar('xyz', 'jefe', 'clave-de-atc-3');
  ok(Math.abs(new Date(sql('xyz', "SELECT ultimo_acceso FROM usuarios WHERE usuario = 'jefe'") + 'Z') - new Date(enHora('America/Cancun', 0) + 'Z')) < 60000, 'y la hora de la planta es la suya: ' + sql('xyz', "SELECT ultimo_acceso FROM usuarios WHERE usuario = 'jefe'"));
  ok(r.status === 'success' && r.rol === 'ADMIN' && claves(r) === 'atc,cdu,tmz' && espejo('xyz', 'jefe').endsWith('|ADMIN|1|atc|todas'), 'entra quien ve todas: es su primera cuenta');
  r = await post('xyz', 'CUENTA_CREAR', r.token, { usuario: 'guardia.xyz', nombre: 'Guardia', rol: 'ACCESOS', turno: 'D', password: 'clave-xyz-123' });
  ok(r.status === 'success' && (await entrar('atc', 'guardia.xyz', 'clave-xyz-123')).planta === 'xyz', 'da de alta a su guardia, y ATC ya sabe a qué planta llevarlo');
  ok((await entrar('xyz', 'cliente.cdu', 'clave-cliente-2')).codigo === 'OTRA_PLANTA', 'el cliente que sólo tenía ATC, CDU y TMZ no la ve (se le marca aparte)');
  ok(claves(await entrar('atc', 'jefe', 'clave-de-atc-3')) === 'cdu,tmz,xyz', 'y a quien ve todas, ATC ya se la ofrece');
  // Una copia guardada en otra carpeta no es una planta
  execFileSync('cp', ['-a', DIR + P.cdu, DIR + 'controlaccesos-viejo']);
  ok(!(await get('atc', 'CUENTAS_LISTAR', 'tok-admin')).plantas_otras.some(x => x.clave === 'viejo'), 'una copia de respaldo («controlaccesos-viejo») no cuenta como planta');
  // Una planta mal configurada con la base de otra: ni la suya propia ni se confunde
  fs.writeFileSync(X + 'config/config.php', fs.readFileSync(X + 'config/config.php', 'utf8').replace(/ca_prueba_xyz/g, 'ca_prueba'));
  r = await entrar('atc', 'jefe', 'clave-de-atc-3');
  ok(r.status === 'success', 'una planta con la base de ATC por error no estorba para entrar a ATC');

  // ── 8 bis) Una planta que se retira del hosting (o que en ese momento está a media publicación) no deja cuentas sin dueño ──
  const idAna = nueva('atc', 'ana', 'ADMIN', 'clave-ana-1234');
  sql('atc', `INSERT INTO cuentas_plantas (usuario_id, plantas, origen, actualizado) VALUES (${idAna}, 'cdu,tmz', '', NOW())`);
  r = await post('cdu', 'CUENTA_CREAR', 'tok-admin', { usuario: 'gerente.cdu', nombre: 'Gerente', rol: 'PLANTA', password: 'clave-gerente-1', plantas: ['tmz'] });
  ok(r.status === 'success' && (await entrar('tmz', 'gerente.cdu', 'clave-gerente-1')).status === 'success', '(una cuenta de CDU que también ve TMZ)');
  const fuera = p => fs.renameSync(DIR + P[p] + '/config/config.php', DIR + P[p] + '/config/config.fuera'), regresa = p => fs.renameSync(DIR + P[p] + '/config/config.fuera', DIR + P[p] + '/config/config.php');
  fuera('tmz');
  try {
    r = await post('atc', 'CUENTA_EDITAR', 'tok-admin', { id: idAna, activo: false });
    ok(r.status === 'success' && (await entrar('atc', 'ana', 'clave-ana-1234')).status === 'error', 'sin TMZ en el hosting, quien ve todas sí puede dar de baja a la que la tenía marcada: ' + r.message);
  } finally { regresa('tmz'); }
  c = (await get('tmz', 'CUENTAS_LISTAR', 'tok-admin')).cuentas.find(x => x.usuario === 'gerente.cdu');
  r = await post('tmz', 'CUENTA_EDITAR', 'tok-admin', { id: c.id, activo: false });
  ok(r.status === 'error' && c.espejo.retirada === false, 'con CDU instalada, su cuenta se administra allá: ' + r.message);
  fuera('cdu');
  try {
    c = (await get('tmz', 'CUENTAS_LISTAR', 'tok-admin')).cuentas.find(x => x.usuario === 'gerente.cdu');
    ok(c.espejo.retirada === true, 'si CDU se retira, Cuentas de TMZ lo dice');
    r = await post('tmz', 'CUENTA_EDITAR', 'tok-admin', { id: c.id, password: 'otra-clave-123' });
    ok(r.status === 'error', '…no se le cambia nada más');
    r = await post('tmz', 'CUENTA_EDITAR', 'tok-admin', { id: c.id, activo: false });
    ok(r.status === 'success' && (await entrar('tmz', 'gerente.cdu', 'clave-gerente-1')).status === 'error', '…pero se puede desactivar ahí: ' + r.message);
  } finally { regresa('cdu'); }

  // ── 9) Le quitan TMZ: sale de ahí ──
  c = await cuentaDe('atc', 'jefe');
  r = await post('atc', 'CUENTA_EDITAR', 'tok-admin', { id: c.id, plantas: ['cdu'] });
  revisadoHace('tmz', 'jefe', 61);
  ok(r.status === 'success' && (await entrar('tmz', 'jefe', 'clave-de-atc-3')).codigo === 'OTRA_PLANTA' && espejo('tmz', 'jefe').split('|')[2] === '0' && claves(await entrar('atc', 'jefe', 'clave-de-atc-3')) === 'cdu', 'al dejarle sólo CDU, en TMZ su copia se apaga: ' + r.message);
} catch (e) {
  fallas++; console.log('FALLA ' + (e.stack || e));
} finally {
  for (const x of [P.xyz, 'controlaccesos-viejo']) fs.rmSync(DIR + x, { recursive: true, force: true });
  try { execFileSync('mysql', ['-uroot', '-e', 'DROP DATABASE IF EXISTS ca_prueba_xyz']); } catch { /* ya no está */ }
}
console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTODO BIEN');
process.exit(fallas ? 1 : 0);
