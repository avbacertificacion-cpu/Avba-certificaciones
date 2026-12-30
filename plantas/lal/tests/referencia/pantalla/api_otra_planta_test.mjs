// UNA CUENTA DE OTRA PLANTA EN EL INICIO DE SESIÓN DE LA LAGUNA (30/12/2026, cuidado 72): aquí se perdona pegar la contraseña que genera el sistema con espacios o sin sus guiones, y una de
// 12 letras escrita por alguien de otra planta parece una de ésas: se busca allá TAL COMO la escribió. Contra ATC y LAL en el mismo dominio (PLANTAS="atc lal"). Cuentas inventadas.
import { execSync } from 'node:child_process';
const LAL = 'http://localhost:8796/controlaccesos-lal/api/index.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = (base, q) => execSync('mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ' + base, { input: q }).toString().trim();
const post = async (action, payload, tok = '') => (await fetch(LAL, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: JSON.stringify({ action, payload }) })).json();
const huella = c => execSync(`php -r 'echo password_hash("${c}", PASSWORD_DEFAULT);'`).toString();
try {
  sql('ca_prueba', `INSERT INTO usuarios (usuario, password_hash, rol, nombre, activo) VALUES ('guardia.norte', '${huella('Monterrey234')}', 'ACCESOS', 'GUARDIA NORTE', 1)`);
  let r = await post('LOGIN', { usuario: 'guardia.norte', password: 'Monterrey234' });
  ok(r.codigo === 'OTRA_PLANTA' && r.planta === 'atc' && !r.token, 'una cuenta de ATC con una contraseña de 12 letras se reconoce: «' + r.message + '»');
  ok(+sql('ca_prueba_lal', "SELECT COALESCE(SUM(intentos), 0) FROM login_intentos WHERE usuario = 'guardia.norte'") === 0, 'sin contarle un intento fallido');
  r = await post('LOGIN', { usuario: 'guardia.norte', password: 'Monterrey235' }); ok(r.status === 'error' && !r.codigo && /incorrectos/.test(r.message), 'con otra, «' + r.message + '»');

  await post('DOC_TIPO_GUARDAR', { ambito: 'P', nombre: 'INE', vigencia: 'V', aunque: 1 }, 'tok-admin');
  const i = await post('DOC_INVITAR', { empresa: 'Pegada Demo', correo: 'obra@pegada-demo.com' }, 'tok-admin'), u = i.usuario, c = i.clave || i.password || i.contrasena;
  ok(!!u && /^[A-Za-z0-9]{4}-/.test(c || ''), 'la contraseña que genera el sistema lleva guiones' + (c ? '' : ': ' + Object.keys(i).join(', ') + ' · ' + i.message));
  if (c) for (const [x, d] of [[c, 'tal cual'], [' ' + c + ' ', 'pegada con espacios'], [c.replace(/-/g, ''), 'sin sus guiones']]) { r = await post('LOGIN', { usuario: u, password: x }); ok(r.status === 'success' && !!r.token, 'la empresa entra con la suya ' + d + (r.status === 'success' ? '' : ': ' + r.message)); }
} catch (e) { fallas++; console.log('FALLA la prueba se detuvo: ' + (e.stack || e.message)); }
console.log(fallas ? `\n${fallas} FALLAS` : '\nLas cuentas de otra planta: todo pasó'); process.exit(fallas ? 1 : 0);
