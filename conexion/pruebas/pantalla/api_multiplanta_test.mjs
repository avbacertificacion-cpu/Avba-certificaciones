// Una misma cuenta del cliente (o del personal de AVBA) que ve VARIAS plantas (api/CuentasPlantas.php, Auth). Pedido del usuario: «que
// con una misma cuenta pueda revisar ATC y CDU, que le aparezcan ambas plantas en su perfil… habilitar algunas casillas y decir qué
// plantas puede ver». La cuenta se crea en su planta con «Plantas que puede ver»; al entrar a la otra con su mismo usuario y su misma
// contraseña, esa planta le pregunta a la suya y crea su copia (espejo). Contra las dos plantas en el mismo dominio
// (tests/referencia/plantas.sh). Cuentas inventadas.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
const B = 'http://localhost:8796/';
const ATC = B + 'controlaccesos/', CDU = B + 'controlaccesos-cdu/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const base = raiz => raiz === CDU ? 'ca_prueba_cdu' : 'ca_prueba';
const sql = (raiz, q) => execFileSync('mariadb', ['--default-character-set=utf8mb4', '-N', '-B', '-uprueba', '-pprueba', '-h127.0.0.1', base(raiz), '-e', q]).toString().trim();
const post = async (raiz, accion, tok, payload = {}) => {
  const r = await fetch(raiz + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) },
                                                  body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json(), { http: r.status });
};
const get = async (raiz, accion, tok) => {
  const r = await fetch(raiz + 'api/index.php?action=' + accion, { headers: { Authorization: 'Bearer ' + tok } });
  return Object.assign(await r.json(), { http: r.status });
};
const entrar = (raiz, usuario, password) => post(raiz, 'LOGIN', '', { usuario, password, dispositivo_desc: 'Prueba' });
// Que el espejo le vuelva a preguntar a su planta en la siguiente petición (sin esperar los 10 minutos; una fecha fija: la hora de
// MariaDB no es la de la planta)
const envejecer = u => sql(CDU, `UPDATE cuentas_plantas c JOIN usuarios x ON x.id = c.usuario_id SET c.revisado = '2020-01-01 00:00:00' WHERE x.usuario = '${u}'`);
const cuenta = async (raiz, u) => ((await get(raiz, 'CUENTAS_LISTAR', 'tok-admin')).cuentas || []).filter(c => c.usuario === u)[0];
const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
const tablero = (raiz, tok) => get(raiz, `TABLERO&desde=${hoy}&hasta=${hoy}`, tok);
const CFG_ATC = '/tmp/ca-plantas/controlaccesos/config/config.php';

try {
  // ── 1) Cuentas ofrece las otras plantas (sólo al cliente y al personal de AVBA) ──
  let r = await get(ATC, 'CUENTAS_LISTAR', 'tok-admin');
  ok(JSON.stringify(r.plantas_otras) === JSON.stringify([{ clave: 'cdu', nombre: 'CDU' }]) && r.planta_clave === 'atc' && r.roles_plantas.join() === 'CLIENTE,AVBA,PLANTA,ADMIN',
     'Cuentas de ATC: las otras plantas instaladas (CDU) y los perfiles que pueden ver varias (también Administración AVBA)');
  ok(r.mis_plantas.join() === 'cdu' && r.veo_todas === true, '…y las que puede dar quien está aquí: las que él ve (todas)');
  r = await get(CDU, 'CUENTAS_LISTAR', 'tok-admin');
  ok(JSON.stringify(r.plantas_otras) === JSON.stringify([{ clave: 'atc', nombre: 'ATC' }]) && r.planta_clave === 'cdu', 'y en CDU, ATC');
  ok(r.roles_plantas.join() === 'CLIENTE,AVBA,PLANTA', '…y el administrador de accesos de la planta (Administración AVBA que ve varias vive en ATC)');
  r = await post(ATC, 'CUENTA_CREAR', 'tok-admin', { usuario: 'guardia.multi', nombre: 'Guardia varias', rol: 'ACCESOS', turno: 'D', password: 'clave-multi-1', plantas: ['cdu'] });
  ok(r.status === 'error' && /los demás perfiles son de su planta/.test(r.message), 'un guardia no ve varias plantas: ' + r.message);
  ok(sql(ATC, "SELECT COUNT(*) FROM usuarios WHERE usuario = 'guardia.multi'") === '0', '…y la cuenta no se crea a medias');
  r = await post(ATC, 'CUENTA_CREAR', 'tok-admin', { usuario: 'cliente.mal', nombre: 'Cliente', rol: 'CLIENTE', password: 'clave-multi-1', plantas: ['xyz'] });
  ok(r.status === 'error' && /no está instalada/.test(r.message), 'una planta que no existe: ' + r.message);

  // ── 2) Se crea en ATC con la casilla de CDU ──
  r = await post(ATC, 'CUENTA_CREAR', 'tok-admin', { usuario: 'cliente.multi', nombre: 'Cliente de las dos plantas', rol: 'CLIENTE', password: 'clave-multi-1', plantas: ['cdu', 'atc'] });
  ok(r.status === 'success' && /También ve la planta CDU/.test(r.message), 'ATC crea al cliente que también ve CDU: ' + r.message);
  let c = await cuenta(ATC, 'cliente.multi');
  ok(c && c.plantas.join() === 'cdu' && !c.espejo && c.otra_planta === '', 'en la lista de ATC: ve CDU (la de aquí no se guarda dos veces)');
  ok(sql(CDU, "SELECT COUNT(*) FROM usuarios WHERE usuario = 'cliente.multi'") === '0', 'CDU todavía no tiene nada: cada planta escribe sólo en su base');
  c = await cuenta(CDU, 'cliente.multi');
  ok(c && c.id === 0 && c.pendiente && c.espejo.clave === 'atc' && c.espejo.nombre === 'ATC', 'Cuentas de CDU ya la enseña: «Cuenta de la planta ATC», todavía no entra aquí');

  // ── 3) Entra en ATC: la sesión dice que también ve CDU ──
  r = await entrar(ATC, 'cliente.multi', 'clave-multi-1');
  const tAtc = r.token;
  ok(r.status === 'success' && r.rol === 'CLIENTE' && JSON.stringify(r.plantas) === JSON.stringify([{ clave: 'cdu', nombre: 'CDU' }]) && !r.llave_envio,
     'en ATC entra como cliente y su sesión trae la planta CDU (sin llave de subida: sólo consulta)');
  r = await get(ATC, 'SESION', tAtc);
  ok(r.plantas.length === 1 && r.plantas[0].clave === 'cdu' && r.cuenta_de === null, 'SESION de ATC: ve CDU; su cuenta es de aquí');

  // ── 4) Entra en CDU con el mismo usuario y contraseña: CDU le pregunta a ATC y hace su copia ──
  r = await entrar(CDU, 'cliente.multi', 'clave-multi-1');
  let tCdu = r.token;
  ok(r.status === 'success' && r.rol === 'CLIENTE' && r.nombre === 'CLIENTE DE LAS DOS PLANTAS' && JSON.stringify(r.plantas) === JSON.stringify([{ clave: 'atc', nombre: 'ATC' }]),
     'en CDU entra directo (no «tu cuenta es de ATC»): su sesión trae la planta ATC');
  ok(sql(CDU, "SELECT CONCAT(u.rol, '|', u.activo, '|', c.origen, '|', c.plantas) FROM usuarios u JOIN cuentas_plantas c ON c.usuario_id = u.id WHERE u.usuario = 'cliente.multi'") === 'CLIENTE|1|atc|cdu',
     'CDU guardó su copia: cliente, activa, de la planta ATC');
  ok(sql(CDU, "SELECT password_hash FROM usuarios WHERE usuario = 'cliente.multi'") === sql(ATC, "SELECT password_hash FROM usuarios WHERE usuario = 'cliente.multi'"),
     'con la MISMA contraseña (su huella, no la contraseña)');
  r = await tablero(CDU, tCdu);
  ok(r.status === 'success' && r.kpis, 've el tablero de CDU');
  r = await tablero(ATC, tAtc);
  ok(r.status === 'success' && r.kpis, 'y el de ATC');
  r = await get(CDU, 'CUENTAS_LISTAR', tCdu);
  ok(r.http === 403, 'en CDU sigue siendo cliente: sólo el tablero (Cuentas: 403)');
  r = await get(CDU, 'SESION', tCdu);
  ok(r.plantas[0].clave === 'atc' && r.cuenta_de && r.cuenta_de.clave === 'atc' && r.cuenta_de.nombre === 'ATC', 'SESION de CDU: ve ATC y su cuenta es de ATC');
  r = await entrar(CDU, 'cliente.multi', 'clave-multi-1');
  ok(r.status === 'success' && sql(CDU, "SELECT COUNT(*) FROM usuarios WHERE usuario = 'cliente.multi'") === '1', 'la segunda vez usa la misma copia');

  // ── 5) Contraseña equivocada en CDU ──
  r = await entrar(CDU, 'cliente.multi', 'no-es-su-clave');
  ok(r.status === 'error' && !r.codigo && r.message === 'Usuario o contraseña incorrectos.', 'contraseña equivocada en CDU: el mensaje de siempre');
  ok(sql(CDU, "SELECT COALESCE(SUM(intentos), 0) FROM login_intentos WHERE usuario = 'cliente.multi'") === '1', '…y cuenta como intento fallido en CDU');
  sql(CDU, "DELETE FROM login_intentos WHERE usuario = 'cliente.multi'");

  // ── 6) En CDU se administra en ATC ──
  c = await cuenta(CDU, 'cliente.multi');
  ok(c && c.id > 0 && c.espejo && c.espejo.clave === 'atc' && c.espejo.ve === true && !c.pendiente && c.otra_planta === '',
     'Cuentas de CDU: «Cuenta de la planta ATC» (sin el aviso de usuario repetido)');
  r = await post(CDU, 'CUENTA_EDITAR', 'tok-admin', { id: c.id, nombre: 'Otro nombre' });
  ok(r.status === 'error' && /es de la planta ATC/.test(r.message), 'CDU no la cambia: ' + r.message);
  r = await post(CDU, 'CUENTA_EDITAR', 'tok-admin', { id: c.id, activo: false });
  ok(r.status === 'error' && sql(CDU, "SELECT activo FROM usuarios WHERE usuario = 'cliente.multi'") === '1', 'ni la desactiva');
  r = await post(CDU, 'CAMBIAR_MI_CONTRASENA', tCdu, { actual: 'clave-multi-1', nueva: 'clave-multi-2' });
  ok(r.status === 'error' && r.codigo === 'EN_SU_PLANTA' && r.planta === 'atc' && r.planta_nombre === 'ATC', 'su contraseña no se cambia en CDU: ' + r.message);
  r = await post(CDU, 'CUENTA_CREAR', 'tok-admin', { usuario: 'cliente.multi', nombre: 'Otro', rol: 'CLIENTE', password: 'clave-otra-123' });
  ok(r.status === 'error', 'CDU no crea otra cuenta con ese usuario');
  ok((await cuenta(ATC, 'cliente.multi')).otra_planta === '', 'ATC tampoco avisa «También existe en la planta CDU» (es su copia)');

  // ── 7) Cambia su contraseña en ATC: la sesión de CDU se cierra (al revisarla) y entra con la nueva ──
  r = await post(ATC, 'CAMBIAR_MI_CONTRASENA', tAtc, { actual: 'clave-multi-1', nueva: 'clave-multi-2' });
  ok(r.status === 'success' && /planta CDU entra con la contraseña nueva/.test(r.message), 'en ATC sí: ' + r.message);
  r = await get(CDU, 'SESION', tCdu);
  ok(r.status === 'success', 'antes de 10 minutos, su sesión de CDU sigue (no se le pregunta a ATC en cada petición)');
  envejecer('cliente.multi');
  r = await tablero(CDU, tCdu);
  ok(r.http === 401 && r.codigo === 'SIN_SESION', 'al revisarla, CDU ve que la contraseña cambió: su sesión se cierra');
  r = await entrar(CDU, 'cliente.multi', 'clave-multi-1');
  ok(r.status === 'error', 'con la contraseña de antes ya no entra a CDU');
  r = await entrar(CDU, 'cliente.multi', 'clave-multi-2');
  tCdu = r.token;
  ok(r.status === 'success', 'con la nueva, sí');

  // ── 8) Administración le quita CDU en ATC ──
  c = await cuenta(ATC, 'cliente.multi');
  r = await post(ATC, 'CUENTA_EDITAR', 'tok-admin', { id: c.id, plantas: [] });
  ok(r.status === 'success' && /Ya sólo ve esta planta/.test(r.message), 'ATC le quita CDU: ' + r.message);
  ok((await cuenta(CDU, 'cliente.multi')).espejo.ve === false, 'Cuentas de CDU ya dice que no la ve');
  envejecer('cliente.multi');
  r = await get(CDU, 'SESION', tCdu);
  ok(r.http === 401 && sql(CDU, "SELECT activo FROM usuarios WHERE usuario = 'cliente.multi'") === '0', 'su sesión de CDU se cierra y su copia queda desactivada');
  r = await entrar(CDU, 'cliente.multi', 'clave-multi-2');
  ok(r.status === 'error' && r.codigo === 'OTRA_PLANTA' && r.planta === 'atc', 'en el inicio de sesión de CDU: «tu cuenta es de ATC» (la página la lleva ahí)');
  r = await entrar(ATC, 'cliente.multi', 'clave-multi-2');
  ok(r.status === 'success' && r.plantas.length === 0, 'en ATC entra y ya no ve otra planta');

  // ── 9) Se la vuelve a marcar: la misma copia se reactiva ──
  const idCopia = sql(CDU, "SELECT id FROM usuarios WHERE usuario = 'cliente.multi'");
  r = await post(ATC, 'CUENTA_EDITAR', 'tok-admin', { id: c.id, plantas: ['cdu'] });
  ok(r.status === 'success' && /Ve también la planta CDU/.test(r.message), 'ATC se la vuelve a marcar');
  r = await entrar(CDU, 'cliente.multi', 'clave-multi-2');
  tCdu = r.token;
  ok(r.status === 'success' && sql(CDU, "SELECT CONCAT(id, '|', activo) FROM usuarios WHERE usuario = 'cliente.multi'") === idCopia + '|1', 'entra a CDU con la misma copia, otra vez activa');

  // ── 10) Desactivada en ATC: no entra a ninguna ──
  r = await post(ATC, 'CUENTA_EDITAR', 'tok-admin', { id: c.id, activo: false });
  ok(r.status === 'success', 'ATC la desactiva');
  r = await entrar(CDU, 'cliente.multi', 'clave-multi-2');
  ok(r.status === 'error' && !r.codigo && r.message === 'Usuario o contraseña incorrectos.', 'CDU tampoco la deja entrar');
  r = await get(CDU, 'SESION', tCdu);
  ok(r.http === 401, 'y su sesión de CDU ya no sirve');
  await post(ATC, 'CUENTA_EDITAR', 'tok-admin', { id: c.id, activo: true });

  // ── 11) Si la planta de la cuenta no responde, CDU sigue con lo último que supo ──
  r = await entrar(CDU, 'cliente.multi', 'clave-multi-2');
  tCdu = r.token;
  ok(r.status === 'success', 'reactivada en ATC: entra otra vez a CDU');
  fs.renameSync(CFG_ATC, CFG_ATC + '.fuera');
  try {
    r = await entrar(CDU, 'cliente.multi', 'clave-multi-2');
    ok(r.status === 'success', 'sin ATC (su configuración no está): entra a CDU con la contraseña que se supo la última vez');
    r = await entrar(CDU, 'cliente.multi', 'no-es-su-clave');
    ok(r.status === 'error', '…y una contraseña equivocada sigue sin entrar');
    envejecer('cliente.multi');
    r = await tablero(CDU, tCdu);
    ok(r.status === 'success', 'con sesión, sin poder preguntarle a ATC: sigue (no se le cierra)');
  } finally { fs.renameSync(CFG_ATC + '.fuera', CFG_ATC); }

  // ── 12) El personal de AVBA también; la cuenta de AVBA que todavía no entra a CDU ──
  r = await post(CDU, 'CUENTA_CREAR', 'tok-admin', { usuario: 'avba.multi', nombre: 'Personal AVBA de las dos', rol: 'AVBA', password: 'clave-avba-1', plantas: ['atc'] });
  ok(r.status === 'success' && /También ve la planta ATC/.test(r.message), 'CDU crea al personal de AVBA que también ve ATC (al revés también)');
  r = await entrar(ATC, 'avba.multi', 'clave-avba-1');
  ok(r.status === 'success' && r.rol === 'AVBA' && r.plantas[0].clave === 'cdu', 'entra a ATC con su copia: ve CDU');
  r = await tablero(ATC, r.token);
  ok(r.status === 'success' && r.solo_personal, 'y en ATC ve el tablero sólo de la gente de AVBA');

  // ── 13) Otra cuenta con ese usuario en la otra planta: no se puede ──
  c = await cuenta(ATC, 'cliente');
  r = await post(ATC, 'CUENTA_EDITAR', 'tok-admin', { id: c.id, plantas: ['cdu'] });
  ok(r.status === 'error' && /En la planta CDU ya hay otra cuenta «cliente»/.test(r.message), 'si CDU ya tiene su propia cuenta «cliente»: ' + r.message);
  ok(sql(ATC, `SELECT COUNT(*) FROM cuentas_plantas WHERE usuario_id = ${c.id}`) === '0', '…y no se guarda nada');

  // ── 14) Deja de ser cliente: ya sólo ve su planta ──
  c = await cuenta(ATC, 'cliente.multi');
  r = await post(ATC, 'CUENTA_EDITAR', 'tok-admin', { id: c.id, rol: 'MEDICO' });
  ok(r.status === 'success' && (await cuenta(ATC, 'cliente.multi')).plantas.length === 0, 'al pasar al servicio médico, sus otras plantas se quitan solas: ' + r.message);
  r = await entrar(CDU, 'cliente.multi', 'clave-multi-2');
  ok(r.codigo === 'OTRA_PLANTA' && sql(CDU, "SELECT activo FROM usuarios WHERE usuario = 'cliente.multi'") === '0', 'en CDU: su copia se desactiva y la página la lleva a ATC');

  // ── 15) El administrador de accesos de la planta («También debe funcionar para administrador de accesos de planta») ──
  r = await post(ATC, 'CUENTA_CREAR', 'tok-admin', { usuario: 'planta.multi', nombre: 'Administrador de las dos', rol: 'PLANTA', password: 'clave-planta-1', plantas: ['cdu'] });
  ok(r.status === 'success' && /También ve la planta CDU/.test(r.message), 'ATC crea al administrador de la planta que también ve CDU');
  r = await entrar(ATC, 'planta.multi', 'clave-planta-1');
  ok(r.status === 'success' && r.rol === 'PLANTA' && r.plantas[0].clave === 'cdu' && r.llave_envio, 'en ATC entra como administrador de la planta (con su llave de subida) y ve CDU');
  r = await entrar(CDU, 'planta.multi', 'clave-planta-1');
  const tPl = r.token, llPl = r.llave_envio;
  ok(r.status === 'success' && r.rol === 'PLANTA' && r.base_local === true && /^L[0-9a-f]{48}$/.test(llPl || '') && r.plantas[0].clave === 'atc',
     'en CDU entra con su copia: administrador de la planta, con la base local de CDU y su propia llave de subida');
  r = await get(CDU, 'PADRON_LISTAR', tPl);
  ok(r.status === 'success', 'en CDU administra Personal y permisos');
  r = await get(CDU, 'CUENTAS_LISTAR', tPl);
  ok(r.http === 403, '…pero no las cuentas (sigue siendo administrador de la planta, no Administración AVBA)');
  r = await post(CDU, 'ACCESOS_EXISTEN', null, { uids: ['multi-000000000001'], llave_envio: llPl });
  ok(r.status === 'success', 'lo que deja en la cola de una tableta de CDU se sube con su llave');
  // Le quitan CDU en ATC: ni sus descargas ni su llave de CDU sirven (al revisarlas)
  c = await cuenta(ATC, 'planta.multi');
  r = await post(ATC, 'CUENTA_EDITAR', 'tok-admin', { id: c.id, plantas: [] });
  ok(r.status === 'success', 'ATC le quita CDU');
  envejecer('planta.multi');
  let d = await fetch(CDU + 'descargar.php?tipo=reporte&f=TABLERO_X.xlsx&token=' + tPl);
  ok(d.status === 401, 'descargar.php de CDU ya no le da nada (' + d.status + ')');
  r = await post(CDU, 'ACCESOS_EXISTEN', null, { uids: ['multi-000000000001'], llave_envio: llPl });
  ok(r.http === 401 && r.codigo === 'LLAVE', 'y su llave de subida de CDU tampoco');
  r = await get(CDU, 'SESION', tPl);
  ok(r.http === 401, 'ni su sesión');
} catch (e) {
  fallas++; console.log('FALLA ' + (e.stack || e));
}
console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTODO BIEN');
process.exit(fallas ? 1 : 0);
