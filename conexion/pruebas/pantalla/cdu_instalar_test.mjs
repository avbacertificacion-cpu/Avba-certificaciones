// Instalar una planta nueva (CDU) con instalar.php: escribe su config/config.php con los datos de SU base de datos, autorizado
// con la clave de instalación de la planta ATC. Corre contra las dos plantas en el mismo dominio (tests/referencia/plantas.sh),
// sin el config.php de CDU. Bases de prueba locales.
import { execSync } from 'child_process';
import fs from 'fs';
const B = 'http://localhost:8796/';
const ATC = B + 'controlaccesos/', CDU = B + 'controlaccesos-cdu/';
const CONFIG = '/tmp/ca-plantas/controlaccesos-cdu/config/config.php';
const INTENTOS = '/tmp/ca-plantas/controlaccesos-cdu/uploads/accesos/tmp/instalar_intentos.json';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const root = q => execSync(`mysql -uroot -e "${q}"`);
const formulario = async (datos) => (await fetch(CDU + 'instalar.php', { method: 'POST', body: new URLSearchParams(datos) })).text();
const api = async (raiz, accion, payload, tok) => (await fetch(raiz + 'api/index.php' + (payload ? '' : '?action=' + accion), {
  method: payload ? 'POST' : 'GET', headers: Object.assign({ 'Content-Type': 'application/json' }, tok ? { Authorization: 'Bearer ' + tok } : {}),
  body: payload ? JSON.stringify({ action: accion, payload }) : undefined
}).then(r => r.json()).catch(() => ({})));
const estado = async raiz => (await fetch(raiz + 'api/index.php?action=INSTALAR_ESTADO')).json();

try {
  // Sin la configuración de CDU (como recién publicada), una base nueva y vacía para ella y otra «de otro sistema»
  fs.rmSync(CONFIG, { force: true }); fs.rmSync(INTENTOS, { force: true });
  root("DROP DATABASE IF EXISTS ca_prueba_cdu_nueva; CREATE DATABASE ca_prueba_cdu_nueva CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; " +
       "DROP DATABASE IF EXISTS ca_prueba_otro; CREATE DATABASE ca_prueba_otro; CREATE TABLE ca_prueba_otro.clientes (id INT); " +
       "GRANT ALL ON ca_prueba_cdu_nueva.* TO 'prueba'@'127.0.0.1'; GRANT ALL ON ca_prueba_otro.* TO 'prueba'@'127.0.0.1'; FLUSH PRIVILEGES;");

  let r = await estado(CDU);
  ok(r.status === 'error' && r.sin_config === true, 'sin instalar, la API de CDU dice que falta su configuración (sin_config)');
  let h = await (await fetch(CDU + 'instalar.php')).text();
  ok(/Instalar la planta CDU/.test(h) && /clave_atc/.test(h), 'instalar.php de CDU pide los datos de su base y la clave de ATC');
  ok(/<option value="America\/Mexico_City" selected>/.test(h) && /<option value="America\/Hermosillo">Sonora/.test(h), 'y la hora de la planta: la de ATC, si no se escoge otra');
  h = await (await fetch(ATC + 'instalar.php')).text();
  ok(/ya está instalada/.test(h) && !/<form/.test(h), 'en ATC (ya instalada) instalar.php no hace nada');

  const bien = { base: 'ca_prueba_cdu_nueva', usuario: 'prueba', pass: 'prueba', host: '127.0.0.1', clave_atc: 'clave-local-prueba' };
  h = await formulario(Object.assign({}, bien, { clave_atc: 'otra-clave-cualquiera' }));
  ok(/no coincide con la de la planta ATC/.test(h) && !fs.existsSync(CONFIG), 'con otra clave no se instala');
  h = await formulario(Object.assign({}, bien, { base: 'ca_prueba' }));
  ok(/Ésa es la base de datos de la planta ATC/.test(h) && !fs.existsSync(CONFIG), 'la base de ATC no se puede usar para CDU');
  h = await formulario(Object.assign({}, bien, { base: 'ca_prueba_otro' }));
  ok(/ya tiene tablas de otro sistema/.test(h) && !fs.existsSync(CONFIG), 'una base con tablas de otro sistema no se usa');
  h = await formulario(Object.assign({}, bien, { pass: 'equivocada' }));
  ok(/No se pudo conectar a esa base de datos/.test(h) && !fs.existsSync(CONFIG), 'con la contraseña equivocada lo dice y no escribe nada');
  h = await formulario(Object.assign({}, bien, { base: "x'; phpinfo(); //" }));
  ok(/Revisa los datos de la base/.test(h) && !fs.existsSync(CONFIG), 'un nombre de base con caracteres raros se rechaza');

  // Límite de intentos: 10 fallidos en una hora
  for (let i = 0; i < 8; i++) await formulario(Object.assign({}, bien, { clave_atc: 'mala-' + i }));
  h = await formulario(bien);
  ok(/Demasiados intentos/.test(h) && !fs.existsSync(CONFIG), 'después de 10 intentos fallidos se detiene una hora (aun con la clave buena)');
  fs.rmSync(INTENTOS, { force: true });

  h = await formulario(Object.assign({}, bien, { zona: 'America/Hermosillo' }));
  ok(/quedó instalada/.test(h) && /Administración AVBA de la planta ATC/.test(h), 'con la clave de ATC y su base nueva, la planta CDU queda instalada (y dice con qué cuenta entrar)');
  const cfg = fs.existsSync(CONFIG) ? fs.readFileSync(CONFIG, 'utf8') : '';
  ok(/define\('DB_NAME', 'ca_prueba_cdu_nueva'\);/.test(cfg) && /define\('CLAVE_INSTALACION', 'clave-local-prueba'\);/.test(cfg)
     && /define\('SITE_URL', 'http:\/\/localhost:8796\/controlaccesos-cdu'\);/.test(cfg), 'config.php de CDU: su base, la clave de ATC y su dirección');
  ok(execSync(`php -l ${CONFIG}`).toString().includes('No syntax errors'), 'el config.php escrito es PHP válido');
  const horas = execSync(`php -r 'require "${CONFIG}"; require "${CONFIG.replace('config/config.php', 'api/helpers.php')}"; echo date("P"), " ", Database::conexion()->query("SELECT @@session.time_zone")->fetchColumn();'`).toString();
  ok(horas === '-07:00 -07:00', 'está en Sonora: su hora y la de su base son las de allá (' + horas + ')');
  h = await (await fetch(CDU + 'instalar.php')).text();
  ok(/ya está instalada/.test(h) && !/<form/.test(h), 'ya instalada, instalar.php ya no ofrece nada');
  h = await formulario(Object.assign({}, bien, { base: 'ca_prueba' }));
  ok(/ya está instalada/.test(h) && fs.readFileSync(CONFIG, 'utf8') === cfg, '…ni cambia la configuración aunque se le mande otra base');

  // La primera cuenta de Administración de CDU (login.html), con la misma clave
  r = await estado(CDU);
  ok(r.status === 'success' && r.instalar === true && r.con_clave === true, 'la base nueva de CDU todavía no tiene cuentas: ofrece crear la primera');
  r = await api(CDU, 'INSTALAR', { clave: 'clave-local-prueba', nombre: 'ADMINISTRACION CDU', usuario: 'admin.cdu', password: 'prueba-cdu-1234' });
  ok(r.status === 'success' && r.rol === 'ADMIN' && !!r.token, 'se crea la primera cuenta de Administración de CDU');
  const filas = execSync(`mysql -uprueba -pprueba -h127.0.0.1 -N -B ca_prueba_cdu_nueva -e "SELECT usuario FROM usuarios"`).toString().trim();
  ok(filas === 'admin.cdu', 'la cuenta quedó en la base de CDU');
  const atc = execSync(`mysql -uprueba -pprueba -h127.0.0.1 -N -B ca_prueba -e "SELECT COUNT(*) FROM usuarios WHERE usuario='admin.cdu'"`).toString().trim();
  ok(atc === '0', '…y no en la de ATC');
  r = await api(CDU, 'ACCESOS_TARJETA_REGLAS', null, r.token);
  ok(r.status === 'success' && r.reglas && r.reglas.planta && r.reglas.planta.clave === 'cdu' && r.reglas.planta.lector === 'qr', 'CDU instalada responde con sus reglas (lee QR)');
} catch (e) {
  fallas++; console.log('FALLA ' + (e && e.stack || e));
} finally {
  try { root('DROP DATABASE IF EXISTS ca_prueba_otro; DROP DATABASE IF EXISTS ca_prueba_cdu_nueva;'); } catch (e) {}
}
console.log(fallas ? '\n' + fallas + ' FALLA(S)' : '\nTODO BIEN');
process.exit(fallas ? 1 : 0);
