// Cada quien entra a SU planta sin elegir (Auth::login → OTRA_PLANTA; Planta::otras/conexionDe). Pedido del usuario: «necesito que el
// personal de ATC y de CDU estén ya cada quien a su planta. Ellos no tienen por qué seleccionar una. Nosotros con antelación se las
// debemos de asignar». La cuenta se crea en su planta (ésa es su asignación) y el inicio de sesión de cualquier planta reconoce de cuál
// es. Contra las dos plantas en el mismo dominio (tests/referencia/plantas.sh); las dos tienen las cuentas de prueba de siempre con la
// misma contraseña (sembrar-cuentas.sql). Cuentas inventadas.
import { execSync, execFileSync } from 'node:child_process';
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
const get = async (raiz, accion, tok) => (await fetch(raiz + 'api/index.php?action=' + accion, { headers: { Authorization: 'Bearer ' + tok } })).json();
const entrar = (raiz, usuario, password) => post(raiz, 'LOGIN', '', { usuario, password, dispositivo_desc: 'Prueba' });
const intentos = (raiz, u) => sql(raiz, `SELECT COALESCE(SUM(intentos), 0) FROM login_intentos WHERE usuario = '${u}'`);
const hash = p => execFileSync('php', ['-r', 'echo password_hash($argv[1], PASSWORD_DEFAULT);', p]).toString();

try {
  // ── Cuentas propias de cada planta: así Administración las asigna ──
  let r = await post(CDU, 'CUENTA_CREAR', 'tok-admin', { usuario: 'cdu.guardia', nombre: 'Guardia de prueba CDU', rol: 'ACCESOS', turno: 'D', password: 'clave-cdu-123' });
  ok(r.status === 'success', 'CDU: Administración crea la cuenta de su guardia (' + r.message + ')');
  r = await post(ATC, 'CUENTA_CREAR', 'tok-admin', { usuario: 'atc.guardia', nombre: 'Guardia de prueba ATC', rol: 'ACCESOS', turno: 'N', password: 'clave-atc-123' });
  ok(r.status === 'success', 'ATC: la de su guardia');

  // ── 1) La cuenta de CDU en el inicio de sesión de ATC: el sistema dice que es de CDU (y la página entra ahí) ──
  r = await entrar(ATC, 'cdu.guardia', 'clave-cdu-123');
  ok(r.status === 'error' && r.codigo === 'OTRA_PLANTA' && r.planta === 'cdu' && r.planta_nombre === 'CDU' && !r.token,
     'ATC reconoce que la cuenta es de la planta CDU (sin abrir sesión en ATC): ' + r.message);
  ok(intentos(ATC, 'cdu.guardia') === '0', '…y no cuenta como intento fallido en ATC');
  r = await entrar(ATC, 'cdu.guardia', 'clave-cdu-123');
  ok(r.codigo === 'OTRA_PLANTA' && intentos(CDU, 'cdu.guardia') === '0', 'revisarla no toca nada en CDU (ni cuenta intentos allá)');
  r = await entrar(CDU, 'atc.guardia', 'clave-atc-123');
  ok(r.codigo === 'OTRA_PLANTA' && r.planta === 'atc' && r.planta_nombre === 'ATC', 'y al revés: CDU reconoce una cuenta de ATC');
  // La sesión se abre en su planta (con su turno y su llave de subida)
  r = await entrar(CDU, 'cdu.guardia', 'clave-cdu-123');
  ok(r.status === 'success' && r.rol === 'ACCESOS' && r.turno === 'D' && /^L?[0-9a-f]{20,}/i.test(r.llave_envio || '') && r.token, 'en CDU entra con su turno y su llave de subida');
  ok(sql(ATC, "SELECT COUNT(*) FROM sesiones_usuario s JOIN usuarios u ON u.id = s.usuario_id WHERE u.usuario = 'cdu.guardia'") === '0', 'ATC nunca abrió una sesión para ella');

  // ── 2) Contraseña equivocada: el mensaje de siempre, sin decir si la cuenta existe en otra planta ──
  r = await entrar(ATC, 'cdu.guardia', 'no-es-su-clave');
  ok(r.status === 'error' && !r.codigo && r.message === 'Usuario o contraseña incorrectos.', 'contraseña equivocada: «Usuario o contraseña incorrectos.» (no delata la otra planta)');
  ok(intentos(ATC, 'cdu.guardia') === '1' && intentos(CDU, 'cdu.guardia') === '0', 'cuenta como intento fallido sólo donde se intentó');
  r = await entrar(ATC, 'nadie.existe', 'clave-cualquiera');
  ok(r.message === 'Usuario o contraseña incorrectos.' && !r.codigo, 'una cuenta que no existe en ninguna: el mismo mensaje');

  // ── 3) El mismo usuario en las dos plantas (como las cuentas de prueba): manda la contraseña ──
  r = await entrar(ATC, 'punto3', 'prueba-local');
  ok(r.status === 'success', 'con la misma contraseña en las dos, entra a la planta de la página (o de la tableta)');
  sql(CDU, `UPDATE usuarios SET password_hash = '${hash('clave-cdu-punto3')}' WHERE usuario = 'punto3'`);
  let todas = true;
  for (let i = 0; i < 7; i++) { r = await entrar(ATC, 'punto3', 'clave-cdu-punto3'); todas = todas && r.codigo === 'OTRA_PLANTA' && r.planta === 'cdu'; }
  ok(todas, 'con la contraseña de su cuenta de CDU, siete veces seguidas: es la de CDU');
  ok(intentos(ATC, 'punto3') === '0', '…y a la cuenta de ATC que se llama igual no se le cuentan intentos (no se le bloquea a su guardia)');
  r = await entrar(ATC, 'punto3', 'prueba-local');
  ok(r.status === 'success', 'la de ATC sigue entrando normal');

  // ── 4) Bloqueada o desactivada en su planta: no se salta nada ──
  sql(CDU, "INSERT INTO login_intentos (usuario, intentos, bloqueado_hasta) VALUES ('cdu.guardia', 5, DATE_ADD(NOW(), INTERVAL 10 MINUTE))");
  r = await entrar(ATC, 'cdu.guardia', 'clave-cdu-123');
  ok(r.status === 'error' && !r.codigo, 'bloqueada en CDU por intentos fallidos: ATC no la revisa (no se salta la espera de CDU)');
  sql(CDU, "DELETE FROM login_intentos WHERE usuario = 'cdu.guardia'"); sql(ATC, "DELETE FROM login_intentos WHERE usuario = 'cdu.guardia'");
  sql(CDU, "UPDATE usuarios SET activo = 0 WHERE usuario = 'cdu.guardia'");
  r = await entrar(ATC, 'cdu.guardia', 'clave-cdu-123');
  ok(r.status === 'error' && !r.codigo, 'desactivada en CDU: no entra por ningún lado');
  sql(CDU, "UPDATE usuarios SET activo = 1 WHERE usuario = 'cdu.guardia'"); sql(ATC, "DELETE FROM login_intentos WHERE usuario = 'cdu.guardia'");

  // ── 5) Un usuario no se repite entre plantas ──
  r = await post(CDU, 'CUENTA_CREAR', 'tok-admin', { usuario: 'atc.guardia', nombre: 'Otro guardia', rol: 'ACCESOS', turno: 'D', password: 'clave-otra-123' });
  ok(r.status === 'error' && /Ya existe la cuenta «atc\.guardia» en la planta ATC/.test(r.message) && /cdu\.atc\.guardia/.test(r.message),
     'CDU no crea un usuario que ya es de ATC (sugiere otro): ' + r.message);
  r = await post(ATC, 'CUENTA_CREAR', 'tok-admin', { usuario: 'cdu.guardia', nombre: 'Cliente', rol: 'CLIENTE', password: 'clave-otra-123' });
  ok(r.status === 'error' && /en la planta CDU/.test(r.message) && /atc\.cdu\.guardia/.test(r.message), 'ni ATC uno que ya es de CDU');
  r = await post(CDU, 'ASIS_CUENTA_CREAR', 'tok-admin', { usuario: 'atc.guardia', nombre: 'Pase de lista', rol: 'ASISTENCIA', password: 'clave-otra-123', plantas: [] });
  ok(r.status === 'error' && /en la planta ATC/.test(r.message), 'tampoco desde el control de asistencia');
  r = await post(ATC, 'CUENTA_CREAR', 'tok-admin', { usuario: 'jefe.avba', nombre: 'Jefe AVBA', rol: 'ADMIN', password: 'clave-jefe-123' });
  const r2 = await post(CDU, 'CUENTA_CREAR', 'tok-admin', { usuario: 'jefe.avba', nombre: 'Jefe AVBA', rol: 'ADMIN', password: 'clave-jefe-123' });
  ok(r.status === 'success' && r2.status === 'error' && /ya es una cuenta de Administración en la planta ATC/.test(r2.message) && /márcale esta planta/.test(r2.message),
     'Administración AVBA tampoco se crea dos veces: en ATC se le marca la otra planta (' + r2.message + ')');

  // ── 6) Cuentas avisa los usuarios que se repiten en otra planta ──
  r = await get(ATC, 'CUENTAS_LISTAR', 'tok-admin');
  const de = u => r.cuentas.find(c => c.usuario === u) || {};
  ok(r.planta === 'ATC' && de('punto1').otra_planta === 'CDU' && de('atc.guardia').otra_planta === '' && !r.cuentas.some(c => c.usuario === 'cdu.guardia'),
     'la lista de cuentas de ATC dice cuáles también existen en CDU (y no enseña las de CDU)');

  // ── 7) Si la otra planta todavía no está instalada (sin su config.php), todo sigue como antes ──
  const cfg = '/tmp/ca-plantas/controlaccesos-cdu/config/config.php';
  fs.renameSync(cfg, cfg + '.bak');
  try {
    r = await entrar(ATC, 'cdu.guardia', 'clave-cdu-123');
    ok(r.status === 'error' && !r.codigo && r.message === 'Usuario o contraseña incorrectos.', 'sin la otra planta instalada: el mensaje de siempre, sin errores');
    r = await entrar(ATC, 'atc.guardia', 'clave-atc-123');
    ok(r.status === 'success', '…y las cuentas de ATC entran normal');
  } finally { fs.renameSync(cfg + '.bak', cfg); }
} catch (e) {
  fallas++;
  console.log('FALLA (error) ' + (e.stack || e));
}
console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTodo bien');
process.exit(fallas ? 1 : 0);
