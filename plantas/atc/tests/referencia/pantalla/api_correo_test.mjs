// EL ENVÍO POR CORREO en ATC (api/Correo.php, cuidado 43). Pedido del usuario: «Vamos a implementar el envío de carnets por correo
// electrónico. Que el cliente nos proporcione un correo y nosotros enviemos lo que se generó. Vamos a utilizar el correo que ya está
// funcionando, el de certificaciones@avba.com.mx. Lo mismo para el perfil de guardia. Ellos también deben poder enviar el reporte de
// incidencias al terminar su turno… Ellos puedan seleccionar las incidencias que desean reportar y enviarla a un correo que nos
// proporcionen». Se revisa: de qué correo sale (el del Sistema de Gestión: sólo se lee y su contraseña nunca sale del servidor); la lista
// de correos del cliente y quién la cambia, la ve y escribe otro; el correo de prueba; las incidencias que elige el guardia —el correo y
// su PDF, a quién, sólo las de sus últimas 48 horas—; cuando el servidor de correo no lo acepta; el tope por hora; la bitácora; y que
// aquí no hay carnets de ingreso (cada quien entra con la credencial del cliente) ni vista previa de los perfiles.
// Con ATC en su carpeta, como en el hosting (tests/referencia/plantas.sh), un servidor de correo de PRUEBA (smtp_falso.mjs) y el «Sistema
// de Gestión» armado aquí: su config.php en la raíz del sitio (/tmp/ca-plantas/config/config.php) y su tabla avba_smtp_config. El servidor
// «a las 12:00» de hoy (X-Prueba-Ahora). Personas y correos inventados.
import { execSync, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { smtpFalso } from './smtp_falso.mjs';

const ATC = 'http://localhost:8796/controlaccesos/';
const PUERTO_SMTP = 2526, CLAVE_SMTP = 'clave-smtp-de-prueba-9183', DE = 'certificaciones@avba.com.mx';
const CONFIG_GESTION = '/tmp/ca-plantas/config/config.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const AHORA = `${hoy} 12:00:00`;
const root = q => execSync(`mysql -uroot -e "${q}"`);
const sql = (q, base = 'ca_prueba') => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const pedir = async (accion, tok, payload = {}, extra = {}, metodo = 'POST') => {
  const h = Object.assign({ 'X-Prueba-Ahora': AHORA, Authorization: 'Bearer ' + tok }, extra);
  const r = metodo === 'GET'
    ? await fetch(ATC + 'api/index.php?' + new URLSearchParams({ ...payload, action: accion }), { headers: h })
    : await fetch(ATC + 'api/index.php', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, h), body: JSON.stringify({ action: accion, payload }) });
  const texto = await r.text();
  let j = {}; try { j = JSON.parse(texto); } catch (e) {}
  return Object.assign(j, { http: r.status, crudo: texto });
};
const post = (a, t, p, h) => pedir(a, t, p, h);
const get = (a, t, p, h) => pedir(a, t, p, h, 'GET');
const D = fs.mkdtempSync(os.tmpdir() + '/ca-atc-correo-');
const textoPdf = buf => { fs.writeFileSync(D + '/x.pdf', buf); return execFileSync('pdftotext', ['-layout', D + '/x.pdf', '-']).toString(); };
const esperar = ms => new Promise(r => setTimeout(r, ms));

const smtp = await smtpFalso({ puerto: PUERTO_SMTP });
try {
  // ── Sin la configuración del Sistema de Gestión: no hay correo de salida (y se dice) ──
  if (fs.existsSync(CONFIG_GESTION)) fs.unlinkSync(CONFIG_GESTION);
  let r = await get('CORREO_ESTADO', 'tok-admin');
  ok(r.status === 'success' && r.configurado === false && /Sistema de Gestión/.test(r.message), 'sin el correo del Sistema de Gestión: «' + r.message + '»');

  // ── El Sistema de Gestión: su config.php en la raíz del sitio y su tabla avba_smtp_config (sólo se lee) ──
  root(`DROP DATABASE IF EXISTS ca_prueba_gestion; CREATE DATABASE ca_prueba_gestion CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
        GRANT ALL ON ca_prueba_gestion.* TO 'prueba'@'127.0.0.1'; FLUSH PRIVILEGES;`);
  sql(`CREATE TABLE avba_smtp_config (id INT PRIMARY KEY, host VARCHAR(190), port INT, encryption VARCHAR(10), username VARCHAR(190), password VARCHAR(190),
         from_email VARCHAR(190), from_name VARCHAR(190), firma_nombre VARCHAR(190), firma_web VARCHAR(190), firma_html TEXT);
       INSERT INTO avba_smtp_config VALUES (1, '127.0.0.1', ${PUERTO_SMTP}, 'ninguna', '${DE}', '${CLAVE_SMTP}', '${DE}', 'AVBA', 'AVBA Inspections de prueba', '', '')`, 'ca_prueba_gestion');
  fs.mkdirSync(path.dirname(CONFIG_GESTION), { recursive: true });
  fs.writeFileSync(CONFIG_GESTION, `<?php
// El config.php del Sistema de Gestión de PRUEBA (lo arma tests/referencia/pantalla/api_correo_test.mjs)
define('DB_HOST', '127.0.0.1');
define('DB_NAME', 'ca_prueba_gestion');
define('DB_USER', 'prueba');
define('DB_PASS', 'prueba');
define('MAIL_HOST', 'smtp.ejemplo-de-respaldo.com');
define('MAIL_PORT', 465);
define('MAIL_USER', 'respaldo@ejemplo.com');
define('MAIL_PASS', 'otra-clave-de-prueba');
define('MAIL_FROM', 'respaldo@ejemplo.com');
`);
  r = await get('CORREO_ESTADO', 'tok-admin');
  ok(r.configurado === true && r.de === DE && r.origen === 'sistema_gestion' && r.host === '127.0.0.1', `el correo de salida es el del Sistema de Gestión (${r.de}, de su tabla avba_smtp_config)`);
  ok(r.crudo.includes(DE) && !r.crudo.includes(CLAVE_SMTP), '…y su contraseña nunca sale del servidor');
  r = await get('CORREO_ESTADO', 'tok-planta');
  ok(r.status === 'error', 'la configuración del correo sólo la ve Administración AVBA');

  // ── Los correos del cliente (Administración AVBA en Cuentas) ──
  r = await get('CORREO_DESTINOS', 'tok-punto1');
  ok(r.status === 'success' && r.destinos.length === 0, 'la lista de correos del cliente es de la planta: empieza vacía');
  r = await post('CORREO_DESTINO_GUARDAR', 'tok-planta', { correo: 'seguridad@cliente-demo.com' });
  ok(r.status === 'error', 'el administrador de la planta no registra correos del cliente');
  r = await post('CORREO_DESTINO_GUARDAR', 'tok-admin', { correo: 'no es un correo' });
  ok(r.status === 'error' && /correo válido/.test(r.message), 'un correo mal escrito: «' + r.message + '»');
  r = await post('CORREO_DESTINO_GUARDAR', 'tok-admin', { correo: 'Seguridad@Cliente-Demo.com', nombre: 'Seguridad del cliente' });
  ok(r.status === 'success' && r.destinos.length === 1 && r.destinos[0].correo === 'seguridad@cliente-demo.com', 'Administración agrega un correo (en minúsculas)');
  r = await post('CORREO_DESTINO_GUARDAR', 'tok-admin', { correo: 'seguridad@cliente-demo.com', nombre: 'Seguridad del cliente (prueba)' });
  ok(r.destinos.length === 1 && r.destinos[0].nombre === 'Seguridad del cliente (prueba)', 'el mismo correo otra vez sólo le cambia el nombre');
  r = await post('CORREO_DESTINO_GUARDAR', 'tok-admin', { correo: 'supervision@cliente-demo.com', nombre: 'Supervisión' });
  const [dSeg, dSup] = [r.destinos.find(d => d.correo.startsWith('seguridad')), r.destinos.find(d => d.correo.startsWith('supervision'))];
  ok(r.destinos.length === 2 && dSeg.creado === AHORA && dSeg.por, 'dos correos; Administración ve cuándo y quién los agregó');
  r = await get('CORREO_DESTINOS', 'tok-punto1');
  ok(r.status === 'success' && r.destinos.length === 2 && r.puede_otros === false && !('creado' in r.destinos[0]) && r.configurado === true,
     'el guardia ve la lista para elegir (sin quién la armó) y no puede escribir otro correo');
  r = await get('CORREO_DESTINOS', 'tok-planta');
  ok(r.puede_otros === true, 'el administrador de la planta sí puede escribir otro correo');
  r = await get('CORREO_DESTINOS', 'tok-cliente');
  ok(r.http === 403, 'el cliente no (' + r.http + ')');

  // ── El correo de prueba ──
  smtp.vaciar();
  r = await post('CORREO_PRUEBA', 'tok-admin', { para: [dSeg.id] });
  await esperar(100);
  let m = smtp.mensajes[0] || {};
  ok(r.status === 'success' && smtp.mensajes.length === 1, 'correo de prueba: «' + r.message + '»');
  ok(m.de === DE && m.para.join() === 'seguridad@cliente-demo.com' && m.auth && m.auth.usuario === DE && m.auth.clave === CLAVE_SMTP,
     'sale de certificaciones@avba.com.mx, con su usuario y contraseña del Sistema de Gestión, a seguridad@cliente-demo.com');
  ok(m.asunto === 'Prueba del correo · AVBA Control de Accesos' && /AVBA Control de Accesos/.test(m.deEncabezado) && /correo de prueba/.test(m.html),
     'asunto: «' + m.asunto + '»');

  // ── Las incidencias: el guardia elige cuáles y a quién ──
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'CONSTRUCTORA DEMO' });
  const uids = ['co-inc-1', 'co-inc-2', 'co-inc-3'];
  await post('ACCESO_INCIDENCIA', 'tok-punto1', { uid: uids[0], incidencia: 'TELEFONO', detalle: 'Traía un celular rojo; se guardó en el locker', capturado: hoy + ' 11:30:00', lugar: 'ACCESO', codigo: '00287', origen: 'tarjeta' });
  await post('ACCESO_INCIDENCIA', 'tok-punto1', { uid: uids[1], incidencia: 'CONDUCTA', detalle: 'Discutió con el guardia', capturado: hoy + ' 11:40:00', lugar: 'ACCESO', codigo: '', persona: 'VISITANTE SIN CREDENCIAL', origen: 'manual' });
  await post('ACCESO_INCIDENCIA', 'tok-punto2', { uid: uids[2], incidencia: 'ALCOHOLIMETRO', detalle: 'De hace tres días', capturado: hoy + ' 11:50:00', lugar: 'ACCESO', codigo: '00287', origen: 'tarjeta' });
  sql(`UPDATE accesos_incidencias SET capturado = DATE_SUB(capturado, INTERVAL 3 DAY), recibido = DATE_SUB(recibido, INTERVAL 3 DAY), fecha = DATE_SUB(fecha, INTERVAL 3 DAY), turno_fecha = DATE_SUB(turno_fecha, INTERVAL 3 DAY) WHERE uid = '${uids[2]}'`);
  const ids = uids.map(u => +sql(`SELECT id FROM accesos_incidencias WHERE uid = '${u}'`));
  ok(ids.every(x => x > 0), 'tres incidencias (una de hace tres días)');

  smtp.vaciar();
  r = await post('INC_CORREO', 'tok-punto1', { ids: [ids[0], ids[1]], para: [dSeg.id, dSup.id], nota: 'Turno sin otras novedades.' });
  await esperar(100);
  m = smtp.mensajes[0] || {};
  ok(r.status === 'success' && r.enviadas.length === 2 && /Se enviaron 2 incidencias/.test(r.message), 'el guardia manda 2 incidencias: «' + r.message + '»');
  ok(smtp.mensajes.length === 1 && m.para.sort().join() === 'seguridad@cliente-demo.com,supervision@cliente-demo.com', 'un solo correo a los dos correos elegidos');
  ok(m.asunto === `Incidencias · Turno de día del ${hoy.split('-').reverse().join('/')} (2)`, 'asunto: «' + m.asunto + '»');
  ok(/RAMIRO ESTEBAN VILLARREAL DUARTE/.test(m.html) && /CONSTRUCTORA DEMO/.test(m.html) && /Ingreso de teléfono sin permiso/.test(m.html) &&
     /Traía un celular rojo/.test(m.html) && /Turno sin otras novedades/.test(m.html) && /CASETA PUNTO 1/.test(m.html) && !/De hace tres días/.test(m.html),
     'el correo trae cada incidencia (tipo, nombre y empresa de la base, qué pasó, quién la reportó) y la nota; no la que no se eligió');
  const adj = (m.adjuntos || [])[0] || {};
  ok((m.adjuntos || []).length === 1 && adj.nombre === `Incidencias_ATC_${hoy}.pdf` && adj.tipo === 'application/pdf' && adj.datos.slice(0, 5).toString() === '%PDF-',
     'con el PDF adjunto: ' + adj.nombre);
  const txt = adj.datos ? textoPdf(adj.datos) : '';
  ok(/REPORTE DE INCIDENCIAS/.test(txt) && /RAMIRO ESTEBAN/.test(txt) && /2 incidencias/.test(txt) && /CASETA PUNTO 1/.test(txt), 'el PDF: «REPORTE DE INCIDENCIAS», las 2 incidencias y quién lo envió');
  ok(!fs.readdirSync('/tmp/ca-plantas/controlaccesos/uploads/accesos/reportes').some(f => f.startsWith('CORREO_INC_')), 'el PDF no se queda en el servidor');
  r = await post('INC_CORREO_ESTADO', 'tok-punto1', { ids });
  ok(r.enviadas && r.enviadas[ids[0]] && r.enviadas[ids[1]] && !r.enviadas[ids[2]] && /seguridad@cliente-demo.com/.test(r.enviadas[ids[0]].para) && r.enviadas[ids[0]].quien === 'CASETA PUNTO 1',
     'INC_CORREO_ESTADO: cuáles ya se mandaron, cuándo, quién y a quién');
  r = await post('INC_CORREO', 'tok-punto1', { ids: [ids[0]], otros: 'alguien@otro-lado.com' });
  ok(r.status === 'error' && /sólo manda a los correos del cliente/.test(r.message), 'el guardia no manda a un correo que no está en la lista: «' + r.message + '»');
  r = await post('INC_CORREO', 'tok-punto1', { ids: [ids[2]], para: [dSeg.id] });
  ok(r.status === 'error' && /48 horas/.test(r.message), 'el guardia no manda una de hace más de 48 horas (ésas, Administración): «' + r.message + '»');
  r = await post('INC_CORREO', 'tok-punto1', { ids: [ids[0]], para: [] });
  ok(r.status === 'error' && /Elige a quién/.test(r.message), 'sin a quién: «' + r.message + '»');
  smtp.vaciar();
  r = await post('INC_CORREO', 'tok-admin', { ids: [ids[2]], para: [dSup.id], otros: 'auditoria@cliente-demo.com' });
  await esperar(100);
  ok(r.status === 'success' && smtp.mensajes.length === 1 && smtp.mensajes[0].para.sort().join() === 'auditoria@cliente-demo.com,supervision@cliente-demo.com',
     'Administración manda la de hace tres días y también a un correo que escribe');
  r = await post('INC_CORREO', 'tok-cliente', { ids: [ids[0]], para: [dSeg.id] });
  ok(r.http === 403, 'el cliente no manda incidencias (' + r.http + ')');

  // ── Si el correo no sale (contraseña mala en el servidor de correo): se dice y queda anotado ──
  smtp.fallarAuth = true;
  r = await post('INC_CORREO', 'tok-punto1', { ids: [ids[0]], para: [dSeg.id] });
  smtp.fallarAuth = false;
  ok(r.status === 'error' && /^No se pudo enviar el correo: [^\n]+$/.test(r.message) && /autentificar/i.test(r.message) && !r.crudo.includes(CLAVE_SMTP),
     'el servidor de correo lo rechaza (un renglón, sin la contraseña): «' + r.message + '»');
  ok(sql("SELECT CONCAT(resultado, '|', tipo, '|', usuario, '|', error LIKE '%535%') FROM correos_envios ORDER BY id DESC LIMIT 1") === 'error|incidencias|punto1|1',
     'queda anotado en la bitácora como error, con lo que respondió el servidor de correo');

  // ── Un tope por hora (la caseta, 8) ──
  for (let i = 0; i < 8; i++) sql(`INSERT INTO correos_envios (cuando, usuario, tipo, para, resultado) VALUES ('${hoy} 11:15:00', 'punto2', 'incidencias', 'x@y.com', 'enviado')`);
  r = await post('INC_CORREO', 'tok-punto2', { ids: [ids[0]], para: [dSeg.id] });
  ok(r.status === 'error' && /8 correos desde esta cuenta en la última hora/.test(r.message), 'tope por hora: «' + r.message + '»');

  // ── Lo que ATC no tiene: los carnets de ingreso y la vista previa de los perfiles ──
  r = await post('CARNETS_PDF', 'tok-admin', { quien: 'todos' });
  ok(r.status === 'error' && /ATC/.test(r.message), 'ATC: no hay carnets de ingreso: «' + r.message + '»');
  smtp.vaciar();
  r = await post('CARNETS_CORREO', 'tok-admin', { quien: 'todos', para: [dSeg.id] });
  await esperar(100);
  ok(r.status === 'error' && /no hay carnet de ingreso/.test(r.message) && !smtp.mensajes.length, '…ni se mandan por correo');
  r = await post('INC_CORREO', 'tok-admin', { ids: [ids[0]], para: [dSeg.id] }, { 'X-Vista-Previa': 'rol:ACCESOS' });
  await esperar(100);
  ok(r.http === 403 && r.codigo === 'VISTA_PREVIA' && !smtp.mensajes.length, 'aquí no se ve el sistema como otro perfil: pidiéndolo así no se manda nada (' + r.http + ')');

  // ── Lo que se ha mandado (Administración y la planta) y quitar un correo ──
  r = await get('CORREOS_ENVIADOS', 'tok-admin');
  const tipos = (r.envios || []).map(e => e.tipo);
  ok(r.status === 'success' && tipos.includes('prueba') && tipos.includes('incidencias') && !tipos.includes('carnets') && (r.envios || []).some(e => e.resultado === 'error' && e.error),
     'CORREOS_ENVIADOS: los últimos envíos, también los que no salieron con su motivo');
  r = await get('CORREOS_ENVIADOS', 'tok-planta');
  ok(r.status === 'success' && r.envios.length === tipos.length && !r.crudo.includes(CLAVE_SMTP) && (await get('CORREOS_ENVIADOS', 'tok-punto1')).http === 403, '…también la planta; el guardia no');
  r = await post('CORREO_DESTINO_QUITAR', 'tok-admin', { id: dSup.id });
  ok(r.status === 'success' && r.destinos.length === 1, 'Administración quita un correo de la lista');
  r = await post('INC_CORREO', 'tok-punto1', { ids: [ids[0]], para: [dSup.id] });
  ok(r.status === 'error' && /ya no está en la lista/.test(r.message), 'un correo quitado ya no se puede elegir: «' + r.message + '»');

  // ── Sin la tabla del Sistema de Gestión: sus constantes MAIL_* de respaldo ──
  sql("UPDATE avba_smtp_config SET host = '', username = ''", 'ca_prueba_gestion');
  r = await get('CORREO_ESTADO', 'tok-admin');
  ok(r.configurado === true && r.origen === 'sistema_gestion_config' && r.host === 'smtp.ejemplo-de-respaldo.com' && r.de === 'respaldo@ejemplo.com' && !r.crudo.includes('otra-clave-de-prueba'),
     'sin datos en su tabla, el correo de su config.php (MAIL_*), sin enseñar su contraseña');
} catch (e) { fallas++; console.log('FALLA ' + (e.stack || e)); }
await smtp.cerrar();
try { fs.unlinkSync(CONFIG_GESTION); } catch (e) {}
try { root('DROP DATABASE IF EXISTS ca_prueba_gestion'); } catch (e) {}
fs.rmSync(D, { recursive: true, force: true });
console.log(fallas ? `\n${fallas} falla(s)` : '\nTodo bien');
process.exit(fallas ? 1 : 0);
