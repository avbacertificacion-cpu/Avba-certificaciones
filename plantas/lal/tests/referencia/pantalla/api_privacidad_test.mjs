// EL AVISO DE PRIVACIDAD (cuidado 66; api/Privacidad.php, api/index.php, js/aviso-privacidad.js). Pedido del usuario (29/12/2026): «Al iniciar sesión deberá pedir aceptar el aviso
// de privacidad o también podrán leerlo. Eso solamente la primera vez que acepten la invitación.» El servidor no da ni recibe nada de la cuenta de una empresa hasta que lo acepta;
// queda quién, cuándo y qué versión; no se vuelve a pedir; y lo que dice el texto es lo que hace el sistema. Con un correo de PRUEBA. Todo inventado.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { smtpFalso } from './smtp_falso.mjs';
const LAL = 'http://localhost:8796/controlaccesos-lal/', CARPETA = '/tmp/ca-plantas/controlaccesos-lal', CONFIG = CARPETA + '/config/config.php', PUERTO_SMTP = 2528, DE = 'certificaciones@avba.com.mx', CONFIG_GESTION = '/tmp/ca-plantas/config/config.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const root = q => execSync('mysql -uroot', { input: q });
const sql = (q, base = 'ca_prueba_lal') => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base}`, { input: q }).toString().trim();
const pedir = async (accion, tok, payload = {}, metodo = 'POST', h0 = {}) => {
  const h = { ...(tok ? { Authorization: 'Bearer ' + tok } : {}), ...h0 };
  const r = metodo === 'GET' ? await fetch(LAL + 'api/index.php?' + new URLSearchParams({ ...payload, action: accion }), { headers: h })
    : await fetch(LAL + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', ...h }, body: JSON.stringify({ action: accion, payload }) });
  const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch (e) { j = { roto: t.slice(0, 300) }; }
  return Object.assign(j, { http: r.status, crudo: t });
};
const orig = fs.readFileSync(CONFIG, 'utf8'); fs.writeFileSync(CONFIG, orig.replace(/^define\('SIN_AVISO_PRIVACIDAD'.*\n/m, ''));
const smtp = await smtpFalso({ puerto: PUERTO_SMTP });
try {
  ok(!/SIN_AVISO/.test(fs.readFileSync(CONFIG, 'utf8')), 'el aviso, encendido como en la planta');
  root(`DROP DATABASE IF EXISTS ca_prueba_gestion; CREATE DATABASE ca_prueba_gestion CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; GRANT ALL ON ca_prueba_gestion.* TO 'prueba'@'127.0.0.1'; FLUSH PRIVILEGES;`);
  sql(`CREATE TABLE avba_smtp_config (id INT PRIMARY KEY, host VARCHAR(190), port INT, encryption VARCHAR(10), username VARCHAR(190), password VARCHAR(190), from_email VARCHAR(190), from_name VARCHAR(190), firma_nombre VARCHAR(190), firma_web VARCHAR(190), firma_html TEXT);
       INSERT INTO avba_smtp_config VALUES (1, '127.0.0.1', ${PUERTO_SMTP}, 'ninguna', '${DE}', 'clave-smtp-privacidad', '${DE}', 'AVBA', 'AVBA de prueba', '', '')`, 'ca_prueba_gestion');
  fs.mkdirSync(path.dirname(CONFIG_GESTION), { recursive: true });
  fs.writeFileSync(CONFIG_GESTION, `<?php\ndefine('DB_HOST', '127.0.0.1');\ndefine('DB_NAME', 'ca_prueba_gestion');\ndefine('DB_USER', 'prueba');\ndefine('DB_PASS', 'prueba');\n`);

  // ── El texto: público, y dice lo que pidió el usuario y lo que de verdad pasa ──
  const pag = await fetch(LAL + 'privacidad.html'); ok(pag.status === 200, 'el aviso se lee sin cuenta (privacidad.html)');
  const w = { window: {} }; vm.runInNewContext(await (await fetch(LAL + 'js/aviso-privacidad.js')).text(), w); const A = w.window.CA_PRIVACIDAD, T = A.texto(2).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  for (const [r, q] of [[/AVBA Inspections, Certifications and Maintenance \(AVBA\)/, 'quién es responsable'], [/servidor privado y seguro/, 'servidor privado y seguro'], [/Cada persona autorizada por Quantum Energía entra con su propio usuario y contraseña/, 'quién tiene acceso'], [/altos estándares de seguridad en la transferencia y el almacenamiento/, 'altos estándares de seguridad'],
    [/validada la información y capturados los títulos y las vigencias, los documentos pasan a un archivo muerto: quedan congelados/, 'archivo muerto y congelado'], [/Al finalizar el proyecto se eliminan los documentos y sólo se conservan los registros/, 'se elimina al terminar y quedan los registros'],
    [/Datos sensibles: el certificado médico y el antidoping/, 'los datos sensibles'], [/Acceso, Rectificación, Cancelación y Oposición \(ARCO\)/, 'los derechos de cada quien'], [/Nos apoyamos en servicios de tecnología para facilitar el acceso por internet y mantener altos estándares de calidad, con un servicio de firewall/, 'el acceso por internet y el firewall'], [/Mientras se completa el traslado, también para almacenar y procesar la información/, 'que hoy esos servicios también almacenan y procesan'], [/Estamos preparando el traslado de esta plataforma a un servidor propiedad de AVBA, donde toda la documentación se almacenará y procesará de manera local, sin servicios de terceros para ello/, 'que se va a un servidor de AVBA, con proceso local']]) ok(r.test(T), 'el aviso dice: ' + q);
  ok(!/gemini|google|inteligencia artificial/i.test(T + await pag.text()) && !/totalmente segur/i.test(T), 'no nombra al proveedor de la lectura ni promete una seguridad absoluta');
  // El texto final del usuario, listo para el día del traslado (LOCAL = true, cuidado 66); mientras haya hosting contratado o lectura externa, no sale como si ya fuera así
  const NO_HAY = /no utilizamos servicios de terceros|procesa y almacena (exclusivamente|únicamente)/i; ok(!NO_HAY.test(T + A.puntos()), 'hoy no dice que ya no hay terceros');
  const w2 = { window: {} }; vm.runInNewContext((await (await fetch(LAL + 'js/aviso-privacidad.js')).text()).replace('var LOCAL = false;', 'var LOCAL = true;'), w2); const T2 = w2.window.CA_PRIVACIDAD.texto(2).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  ok(/exclusivamente en un servidor privado y seguro propiedad de AVBA\. No utilizamos servicios de terceros \(cloud pública, proveedores de hosting externos ni plataformas de terceros\)/.test(T2) && /Servidor privado y exclusivo/.test(w2.window.CA_PRIVACIDAD.puntos()) && /con un servicio de firewall/.test(T2) && !/traslado|también para almacenar/.test(T2 + w2.window.CA_PRIVACIDAD.puntos()), 'el texto final del usuario está listo para el día del traslado');
  const php = q => execSync('php', { input: `<?php ${q}` }).toString().trim(), PRI = `require '${CARPETA}/api/Privacidad.php'; `;
  ok(php(PRI + 'echo Privacidad::VERSION;') === A.VERSION, 'la misma versión en la página y en el servidor: ' + A.VERSION);
  ok(php("define('SIN_AVISO_PRIVACIDAD', true); " + PRI + 'echo Privacidad::sePide() ? 1 : 0;') === '1', 'en la planta no se puede apagar con la configuración de las pruebas'); ok(php("define('AREA_PRUEBAS', true); " + PRI + 'echo Privacidad::sePide() ? 1 : 0;') === '0', 'en el área de pruebas no se pide');

  // ── La invitación lo anuncia ──
  await pedir('DOC_TIPOS_TIPICOS', 'tok-admin'); let r = await pedir('DOC_INVITAR', 'tok-planta', { correo: 'contacto@montajes-demo.com', empresa: 'Montajes Industriales Demo SA de CV' }); const E = r.empresa_id, US = r.usuario, CL = r.clave;
  await new Promise(x => setTimeout(x, 200)); const m = smtp.mensajes.find(x => x.para.includes('contacto@montajes-demo.com'));
  ok(m && m.html.includes('controlaccesos-lal/privacidad.html') && /La primera vez se te pide aceptar el/.test(m.html) && /aviso de privacidad: http/.test(m.texto), 'el correo de la invitación avisa que se le va a pedir, con la liga para leerlo');

  // ── Antes de aceptar: nada ──
  let L = await pedir('LOGIN', '', { usuario: US, password: CL }); ok(L.status === 'success', 'entra con lo que le llegó');
  r = await pedir('DOC_MIO', L.token, {}, 'GET'); ok(r.http === 403 && r.codigo === 'AVISO_PRIVACIDAD' && /La Laguna/.test(r.planta_publica) && !('req' in r) && !('personas' in r), 'antes de aceptar no ve nada: «' + r.message + '»');
  for (const [a, p] of [['DOC_PERSONA_GUARDAR', { nombre: 'Ramiro Esteban Villarreal Duarte', puesto: 'Soldador' }], ['DOC_SUBIR', { uid: 'priv-doc-0001', tipo_id: 1, archivos: 1 }], ['DOC_MI_EMPRESA', { rfc: 'MID010203AB1', correos: 'a@demo.com' }], ['DOC_SUB_AGREGAR', { empresa: 'Otra Demo', correo: 'b@demo.com' }], ['CARNETS_INGRESO', {}]]) {
    r = await pedir(a, L.token, p); ok(r.http === 403 && r.codigo === 'AVISO_PRIVACIDAD', a + ': tampoco');
  }
  ok(sql('SELECT (SELECT COUNT(*) FROM doc_personas) + (SELECT COUNT(*) FROM doc_documentos)') === '0', 'y nada quedó guardado');
  ok((await pedir('SESION', L.token, {}, 'GET')).status === 'success', 'su sesión sí sirve (puede salir y cambiar su contraseña)');

  // ── Aceptarlo ──
  r = await pedir('DOC_PRIVACIDAD', L.token, { version: A.VERSION }); ok(r.status === 'error' && /tienes que aceptar/.test(r.message), 'sin la casilla no cuenta');
  r = await pedir('DOC_PRIVACIDAD', L.token, { acepto: 1, version: '2020-01-01' }); ok(r.codigo === 'OTRA_VERSION', 'ni con un aviso que ya no es el de hoy');
  ok((await pedir('DOC_PRIVACIDAD', L.token, { acepto: 1, version: A.VERSION }, 'GET')).http === 405, 'sólo por POST'); ok(sql('SELECT COUNT(*) FROM doc_privacidad') === '0', 'hasta aquí nada quedó aceptado');
  for (const [t, q] of [['tok-punto1', 'el guardia'], ['tok-cliente', 'el cliente'], ['tok-planta', 'el administrador de la planta']]) { r = await pedir('DOC_PRIVACIDAD', t, { acepto: 1, version: A.VERSION }); ok(r.http === 403 || r.status === 'error', q + ' no lo acepta por la empresa'); }
  r = await pedir('DOC_PRIVACIDAD', L.token, { acepto: 1, version: A.VERSION }); ok(r.status === 'success', 'lo acepta: «' + r.message + '»');
  ok(new RegExp('^' + E + '\t' + US + '\t' + A.VERSION + '\t\\d{4}-').test(sql('SELECT empresa_id, usuario, version, aceptado FROM doc_privacidad')), 'queda quién, qué versión y cuándo');
  r = await pedir('DOC_MIO', L.token, {}, 'GET'); ok(r.status === 'success' && r.empresa.id === E && r.clave_inicial === true, 'y entra a su portal');
  const cuando = sql('SELECT aceptado FROM doc_privacidad'); await new Promise(x => setTimeout(x, 1100)); await pedir('DOC_PRIVACIDAD', L.token, { acepto: 1, version: A.VERSION }); ok(sql('SELECT aceptado FROM doc_privacidad') === cuando, 'aceptarlo otra vez no cambia la fecha de la primera');

  // ── Sólo la primera vez ──
  L = await pedir('LOGIN', '', { usuario: US, password: CL }); ok((await pedir('DOC_MIO', L.token, {}, 'GET')).status === 'success', 'la siguiente vez que entra ya no se le pide');
  r = await pedir('DOC_INVITAR', 'tok-planta', { empresa_id: E, correo: 'contacto@montajes-demo.com', aunque: 1 }); L = await pedir('LOGIN', '', { usuario: r.usuario, password: r.clave }); ok(r.status === 'success' && (await pedir('DOC_MIO', L.token, {}, 'GET')).status === 'success', 'ni con una contraseña nueva');
  // Otra persona de la misma empresa, con su propia cuenta, acepta el suyo
  await pedir('DOC_CUENTA_CREAR', 'tok-admin', { empresa_id: E, usuario: 'montajes.dos', password: 'Montajes2026' }); const L2 = await pedir('LOGIN', '', { usuario: 'montajes.dos', password: 'Montajes2026' });
  ok((await pedir('DOC_MIO', L2.token, {}, 'GET')).codigo === 'AVISO_PRIVACIDAD', 'otra cuenta de la misma empresa acepta el suyo');
  const c = (await pedir('DOC_EMPRESA', 'tok-admin', { id: E }, 'GET')).cuentas; ok(c.find(x => x.usuario === US).privacidad === cuando && c.find(x => x.usuario === 'montajes.dos').privacidad === '', 'AVBA ve en la ficha quién ya lo aceptó y cuándo');
  // A los demás no se les pide
  ok((await pedir('DOC_EMPRESAS', 'tok-planta', {}, 'GET')).status === 'success' && (await pedir('PADRON_CAJA', 'tok-punto1', {}, 'GET')).status === 'success', 'a la planta y a la caseta no se les pide');
} catch (e) { fallas++; console.log('FALLA la prueba se detuvo: ' + (e.stack || e.message)); }
finally { fs.writeFileSync(CONFIG, orig); fs.rmSync(CONFIG_GESTION, { force: true }); await smtp.cerrar(); try { root('DROP DATABASE IF EXISTS ca_prueba_gestion'); } catch (e) {} }
console.log(fallas ? `${fallas} FALLAS` : 'Aviso de privacidad: todo pasó');
process.exit(fallas ? 1 : 0);
