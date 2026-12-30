// EL CORREO DE LO QUE ESTÁ POR VENCER (api/Vencimientos.php, cuidado 70). El aviso de privacidad promete avisar «si está por vencer» y un SUA vale 45 días: el día que vence, toda la gente de
// esa empresa se queda afuera. Una vez al día, un correo por empresa. Contra la planta LAL (plantas.sh) y un servidor de correo de PRUEBA. Empresas, personas y correos inventados.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { smtpFalso } from './smtp_falso.mjs';

const LAL = 'http://localhost:8796/controlaccesos-lal/', CONFIG = '/tmp/ca-plantas/controlaccesos-lal/config/config.php', CONFIG_GESTION = '/tmp/ca-plantas/config/config.php';
const PUERTO_SMTP = 2531, DE = 'certificaciones@avba.com.mx';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const root = q => execSync(`mysql -uroot -e "${q}"`);
const sql = (q, base = 'ca_prueba_lal') => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base}`, { input: q }).toString().trim();
const api = async (accion, tok, payload = {}, h = {}, metodo = 'POST') => {
  const c = { ...(tok ? { Authorization: 'Bearer ' + tok } : {}), ...h };
  const r = metodo === 'GET' ? await fetch(LAL + 'api/index.php?' + new URLSearchParams({ ...payload, action: accion }), { headers: c })
    : await fetch(LAL + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', ...c }, body: JSON.stringify({ action: accion, payload }) });
  return r.json();
};
const HOY = '2027-03-10', mas = n => { const d = new Date(HOY + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
// Una petición de todos los días (la lista de empresas), con el reloj puesto en ese día y a esa hora; el correo sale al terminar de contestar
// (llega: se espera uno; con la computadora ocupada puede tardar más que un momento)
const dia = async (n, hora = '09:15:00', llega = false) => { const antes = smtp.mensajes.length, t0 = Date.now(); await api('DOC_EMPRESAS', 'tok-admin', {}, { 'X-Prueba-Ahora': mas(n) + ' ' + hora }, 'GET');
  do await new Promise(r => setTimeout(r, 350)); while (llega && smtp.mensajes.length === antes && Date.now() - t0 < 8000); return smtp.mensajes.slice(antes); };
const notaConfig = () => new Promise(r => setTimeout(r, 2500));      // PHP tarda hasta 2 s en ver que cambió config.php (opcache.revalidate_freq)
const smtp = await smtpFalso({ puerto: PUERTO_SMTP });
const orig = fs.readFileSync(CONFIG, 'utf8');
try {
  root(`DROP DATABASE IF EXISTS ca_prueba_gestion; CREATE DATABASE ca_prueba_gestion CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; GRANT ALL ON ca_prueba_gestion.* TO 'prueba'@'127.0.0.1'; FLUSH PRIVILEGES;`);
  sql(`CREATE TABLE avba_smtp_config (id INT PRIMARY KEY, host VARCHAR(190), port INT, encryption VARCHAR(10), username VARCHAR(190), password VARCHAR(190), from_email VARCHAR(190), from_name VARCHAR(190), firma_nombre VARCHAR(190), firma_web VARCHAR(190), firma_html TEXT);
       INSERT INTO avba_smtp_config VALUES (1, '127.0.0.1', ${PUERTO_SMTP}, 'ninguna', '${DE}', 'clave-smtp-vence', '${DE}', 'AVBA', 'AVBA Inspections de prueba', '', '')`, 'ca_prueba_gestion');
  fs.mkdirSync(path.dirname(CONFIG_GESTION), { recursive: true });
  fs.writeFileSync(CONFIG_GESTION, `<?php\ndefine('DB_HOST', '127.0.0.1');\ndefine('DB_NAME', 'ca_prueba_gestion');\ndefine('DB_USER', 'prueba');\ndefine('DB_PASS', 'prueba');\n`);

  // ── Dos empresas con su gente y sus documentos aprobados (marcados o con archivo: aquí sólo cuentan sus fechas) ──
  await api('DOC_TIPOS_TIPICOS', 'tok-admin');
  const T = Object.fromEntries((await api('DOC_TIPOS', 'tok-admin', {}, {}, 'GET')).tipos.map(t => [t.nombre, t.id]));
  const nueva = async (nombre, usuario, correos) => (await api('DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre, usuario, password: 'Muro-Alto-26', correos })).id;
  const A = await nueva('Montajes Industriales Demo SA de CV', 'montajes.demo', 'compras@demo.com, obra@demo.com'), B = await nueva('Andamios Demo', 'andamios.demo', 'hola@andamios.demo'), C = await nueva('Sin Correo Demo', 'sincorreo.demo', '');
  const gente = async (e, nombre, puesto) => (await api('DOC_PERSONA_GUARDAR', 'tok-admin', { empresa_id: e, nombre, puesto })).persona.id;
  const P1 = await gente(A, 'Ramiro Esteban Villarreal Duarte', 'Soldador'), P2 = await gente(A, 'Lucía Prado Neri', 'Paramédica'), P3 = await gente(A, 'Saúl Ibarra Cano', 'Ayudante');
  let nDoc = 0; const doc = (e, p, tipo, vence, estado = 'A') => { sql(`INSERT INTO doc_documentos (uid, empresa_id, persona_id, tipo_id, fecha, vence, esperados, estado, nota, subido, completo, usuario, usuario_nombre, rol, revisado, revisor, revisor_usuario) VALUES ('v-${++nDoc}-prueba', ${e}, ${p}, ${T[tipo]}, '2027-01-01', ${vence ? `'${vence}'` : 'NULL'}, 1, '${estado}', '', '2027-01-02 10:00:00', '2027-01-02 10:00:00', 'x', 'X', 'PROVEEDOR', '2027-01-03 10:00:00', 'AVBA', 'admin')`); return +sql('SELECT MAX(id) FROM doc_documentos'); };
  doc(A, 0, 'SUA', mas(20)); doc(A, P1, 'Antidoping', mas(16)); doc(A, P1, 'INE', mas(400)); doc(B, 0, 'SUA', mas(90)); doc(C, 0, 'SUA', mas(2));

  // ── En las pruebas de esta computadora no sale solo; aquí se prende ──
  ok((await dia(0)).length === 0, 'sin prenderlo, las demás pruebas no mandan correos');
  fs.writeFileSync(CONFIG, orig.replace("define('MODO_PRUEBAS', true);", "define('MODO_PRUEBAS', true);\ndefine('AVISOS_VENCE', true);")); await notaConfig();
  ok((await dia(0)).length === 0, 'con 16 y 20 días todavía no se avisa');
  ok((await dia(1, '07:40:00')).length === 0, 'antes de las 8:00 tampoco');
  let m = await dia(1, '09:15:00', true);
  ok(m.length === 1 && m[0].para.length === 2 && /^1 documento por vencer · Planta La Laguna$/.test(m[0].asunto), 'a los 15 días de que vence, UN correo a los correos de la empresa: «' + (m[0] || {}).asunto + '»');
  ok(/Antidoping/.test(m[0].texto) && /RAMIRO ESTEBAN/.test(m[0].texto) && /en 15 días/.test(m[0].texto) && !/SUA|\bINE\b/.test(m[0].texto) && /proveedor\.html/.test(m[0].texto), 'dice cuál, de quién, cuándo y dónde subirlo; lo que falta mucho, no');
  ok(!/gemini|google|inteligencia/i.test(m[0].crudo || m[0].texto) && !/nadie de tu personal/.test(m[0].texto), 'nada de con qué se lee; y si es de una sola persona no asusta con toda la empresa');
  ok((await dia(1, '18:20:00')).length === 0 && (await dia(2)).length === 0, 'ese día y al siguiente no se repite');
  m = await dia(5, '09:15:00', true);
  ok(m.length === 1 && /^2 documentos por vencer/.test(m[0].asunto) && /SUA es de la empresa: si vence, nadie de tu personal entra/.test(m[0].texto) && /Antidoping/.test(m[0].texto), 'el SUA entra en sus 15 días: el correo dice que ampara a toda su gente y trae también lo demás');
  m = await dia(11, '09:15:00', true); ok(m.length === 1 && /en 5 días/.test(m[0].texto), 'a 5 días del antidoping, otra vez');
  ok((await dia(12)).length === 0, 'al día siguiente no');
  m = await dia(15, '09:15:00', true); ok(m.length === 1 && /mañana es el último día/.test(m[0].texto), 'a 1 día');
  // Lo que ya tiene uno nuevo esperando no se avisa
  const nuevo = doc(A, P1, 'Antidoping', null, 'P'); m = await dia(17);
  ok(m.every(x => !/Antidoping/.test(x.texto)), 'con el nuevo en revisión ya no se avisa ése'); sql(`UPDATE doc_documentos SET estado = 'A', vence = '${mas(300)}' WHERE id = ${nuevo}`);
  m = await dia(19, '09:15:00', true); ok(m.length === 1 && /mañana es el último día/.test(m[0].texto) && !/Antidoping/.test(m[0].texto), 'el SUA, a 1 día');
  // Subcontratadas y vencido
  sql(`UPDATE doc_empresas SET padre_id = ${A} WHERE id = ${B}`);
  m = await dia(21, '09:15:00', true); ok(m.length === 1 && /^Venció 1 documento · Planta La Laguna$/.test(m[0].asunto) && /ya venció y es de la empresa: mientras no se apruebe el nuevo, nadie de tu personal entra, ni el de las empresas que subcontrataste/.test(m[0].texto), 'ya vencido: «' + (m[0] || {}).asunto + '», y que tampoco entra la gente de las que subcontrató');
  ok((await dia(22)).length === 0 && (await dia(30)).length === 0, 'una sola vez; y lo que venció hace días ya no se avisa');
  // De quien se dio de baja, o ya no se le pide
  doc(A, P3, 'INE', mas(45)); doc(A, P2, 'CV', mas(45)); await api('DOC_PERSONA_BAJA', 'tok-admin', { id: P3, activo: 0 }); sql(`UPDATE doc_personas SET puesto = 'Ayudante general', actividades = '' WHERE id = ${P2}`);
  ok((await dia(40)).length === 0, 'ni lo de quien se dio de baja, ni el CV de quien ya no es paramédica');
  // El que cuenta en la caseta es el ÚLTIMO aprobado, aunque valga menos que el de antes; y uno que se volvió a subir igual se dice una vez
  doc(A, P1, 'Certificado médico', mas(400)); doc(A, P1, 'Certificado médico', mas(55)); doc(A, 0, 'SUA', mas(55)); doc(A, 0, 'SUA', mas(55));
  m = await dia(50, '09:15:00', true); ok(m.length === 1 && /^2 documentos por vencer/.test(m[0].asunto) && /Certificado médico \(RAMIRO/.test(m[0].texto) && m[0].texto.split('SUA (de la empresa)').length === 2, 'avisa del certificado nuevo que vale menos que el anterior, y el SUA repetido sale una vez');
  ok(sql(`SELECT COUNT(*) FROM correos_envios WHERE tipo = 'vencimientos' AND resultado = 'enviado'`) === String(smtp.mensajes.length) && smtp.mensajes.every(x => !x.para.some(p => /andamios/.test(p))), 'quedan en la bitácora como «vencimientos»; a la empresa que no tiene nada por vencer no le llega nada');

  // ── El personal extranjero (cuidado 74): con puros extranjeros el SUA no hace falta; con los dos, a ellos no los detiene; su póliza sí se avisa ──
  const X = await nueva('Windkraft Demo GmbH', 'windkraft.demo', 'site@windkraft-demo.com'), Y = await nueva('Turbinas Mixtas Demo', 'turbinas.mixtas', 'obra@turbinas-demo.com');
  const deFuera = async (e, nombre) => (await api('DOC_PERSONA_GUARDAR', 'tok-admin', { empresa_id: e, nombre, puesto: 'Técnico', extranjero: 1 })).persona.id, HANS = await deFuera(X, 'Hans Jürgen Weiß'), JOHN = await deFuera(Y, 'John Michael Carter'), MARIO = await gente(Y, 'Mario Alberto Ruelas Ponce', 'Soldador');
  doc(X, 0, 'SUA', mas(58)); doc(X, HANS, 'INE', mas(58)); doc(Y, 0, 'SUA', mas(58)); m = await dia(56, '09:15:00', true); const aX = x => x.para.some(p => /windkraft/.test(p)), aY = x => x.para.some(p => /turbinas/.test(p));
  ok(m.filter(aX).length === 0, 'a la de puros extranjeros no se le avisa ni de su SUA ni de una INE que ya no se le pide');
  ok(m.filter(aY).length === 1 && /SUA es de la empresa: si vence, nadie de tu personal entra \(a tu personal extranjero eso no lo detiene\)\./.test(m.find(aY).texto), 'a la que trae de los dos se le dice que a su personal extranjero no lo detiene');
  doc(X, HANS, 'Póliza de seguro', mas(58)); m = await dia(57, '09:15:00', true); ok(m.filter(aX).length === 1 && /Póliza de seguro \(HANS JURGEN WEISS\)/.test(m.find(aX).texto) && !/SUA|INE/.test(m.find(aX).texto), 'y de su póliza, sí');
  sql(`UPDATE doc_documentos SET vence = '${mas(400)}' WHERE empresa_id IN (${X}, ${Y})`);

  // ── Muchas empresas: de a pocas por petición, y una falla del correo no detiene a las demás ──
  const varias = []; for (let i = 1; i <= 6; i++) { const e = await nueva('Contratista ' + i + ' Demo', 'contratista' + i, `c${i}@demo.com`); doc(e, 0, 'SUA', mas(62)); varias.push(e); }
  let todos = []; const partes = []; for (let i = 0; i < 4; i++) { const x = await dia(60, '10:0' + i + ':00'); partes.push(x.length); todos = todos.concat(x); }
  ok(partes[0] === 4 && todos.length === 6 && new Set(todos.map(x => x.para[0])).size === 6, 'seis empresas: ' + partes.join(' + ') + ' correos, a cada una el suyo');
  fs.writeFileSync(CONFIG, orig.replace("define('MODO_PRUEBAS', true);", "define('MODO_PRUEBAS', true);\ndefine('AVISOS_VENCE', true);\ndefine('AREA_PRUEBAS', true);")); await notaConfig();
  const area = execSync(`php -r 'require "/tmp/ca-plantas/controlaccesos-lal/config/config.php"; foreach (["helpers", "ControlAccesos", "Documental", "Vencimientos"] as $x) require_once "/tmp/ca-plantas/controlaccesos-lal/api/$x.php"; echo Vencimientos::activo() ? "sí" : "no";'`, { stdio: ['pipe', 'pipe', 'pipe'] }).toString();
  ok(area === 'no', 'en el área de pruebas no sale ninguno: sus empresas son inventadas');
} catch (e) { fallas++; console.log('FALLA la prueba se detuvo: ' + (e.stack || e.message)); }
finally { fs.writeFileSync(CONFIG, orig); await smtp.cerrar(); }
console.log(fallas ? fallas + ' FALLAS' : 'El correo de lo que está por vencer: todo pasó'); process.exit(fallas ? 1 : 0);
