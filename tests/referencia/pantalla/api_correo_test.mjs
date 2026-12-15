// EL ENVÍO POR CORREO (api/Correo.php, cuidado 43). Pedido del usuario: «Vamos a implementar el envío de carnets por correo
// electrónico. Que el cliente nos proporcione un correo y nosotros enviemos lo que se generó. Vamos a utilizar el correo que ya está
// funcionando, el de certificaciones@avba.com.mx. Lo mismo para el perfil de guardia. Ellos también deben poder enviar el reporte de
// incidencias al terminar su turno… Ellos puedan seleccionar las incidencias que desean reportar y enviarla a un correo que nos
// proporcionen». Contra las dos plantas (tests/referencia/plantas.sh), con un servidor de correo de PRUEBA (smtp_falso.mjs) y la
// configuración del correo del «Sistema de Gestión» armada aquí igual que en el hosting: su config.php en la raíz del sitio
// (/tmp/ca-plantas/config/config.php) y su tabla avba_smtp_config (sólo se lee). Personas y correos inventados.
import { execSync, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { smtpFalso } from './smtp_falso.mjs';

const B = 'http://localhost:8796/';
const CDU = B + 'controlaccesos-cdu/', ATC = B + 'controlaccesos/';
const PUERTO_SMTP = 2526, CLAVE_SMTP = 'clave-smtp-de-prueba-9183', DE = 'certificaciones@avba.com.mx';
const CONFIG_GESTION = '/tmp/ca-plantas/config/config.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const root = q => execSync(`mysql -uroot -e "${q}"`);
const sql = (q, base = 'ca_prueba_cdu') => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const pedir = async (raiz, accion, tok, payload = {}, h = {}, metodo = 'POST') => {
  const r = metodo === 'GET'
    ? await fetch(raiz + 'api/index.php?' + new URLSearchParams({ ...payload, action: accion }), { headers: Object.assign({ Authorization: 'Bearer ' + tok }, h) })
    : await fetch(raiz + 'api/index.php', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, h), body: JSON.stringify({ action: accion, payload }) });
  const texto = await r.text();
  let j = {}; try { j = JSON.parse(texto); } catch (e) {}
  return Object.assign(j, { http: r.status, crudo: texto });
};
const post = (raiz, a, t, p, h) => pedir(raiz, a, t, p, h);
const get = (raiz, a, t, p, h) => pedir(raiz, a, t, p, h, 'GET');
const ahoraMx = (min = 0) => new Date(Date.now() - min * 60000).toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' }).replace('T', ' ');
const hoy = ahoraMx().slice(0, 10);
const D = fs.mkdtempSync(path.join(os.tmpdir(), 'correo-'));
const textoPdf = buf => { const f = path.join(D, 'x.pdf'); fs.writeFileSync(f, buf); return execFileSync('pdftotext', ['-layout', f, '-']).toString(); };
const esperar = ms => new Promise(r => setTimeout(r, ms));

const smtp = await smtpFalso({ puerto: PUERTO_SMTP });
try {
  // ── Sin la configuración del Sistema de Gestión: no hay correo de salida (y se dice) ──
  if (fs.existsSync(CONFIG_GESTION)) fs.unlinkSync(CONFIG_GESTION);
  let r = await get(CDU, 'CORREO_ESTADO', 'tok-admin');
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
  r = await get(CDU, 'CORREO_ESTADO', 'tok-admin');
  ok(r.configurado === true && r.de === DE && r.origen === 'sistema_gestion' && r.host === '127.0.0.1' && !r.crudo.includes(CLAVE_SMTP),
     `el correo de salida es el del Sistema de Gestión (${r.de}, de su tabla avba_smtp_config) y la contraseña nunca sale del servidor`);
  r = await get(ATC, 'CORREO_ESTADO', 'tok-admin');
  ok(r.configurado === true && r.de === DE, 'ATC usa el mismo correo (la misma configuración del Sistema de Gestión)');
  r = await get(CDU, 'CORREO_ESTADO', 'tok-planta');
  ok(r.status === 'error', 'la configuración del correo sólo la ve Administración AVBA');

  // ── Los correos del cliente (Administración AVBA en Cuentas) ──
  r = await post(CDU, 'CORREO_DESTINO_GUARDAR', 'tok-planta', { correo: 'seguridad@cliente-demo.com' });
  ok(r.status === 'error', 'el administrador de la planta no registra correos del cliente');
  r = await post(CDU, 'CORREO_DESTINO_GUARDAR', 'tok-admin', { correo: 'no es un correo' });
  ok(r.status === 'error' && /correo válido/.test(r.message), 'un correo mal escrito: «' + r.message + '»');
  r = await post(CDU, 'CORREO_DESTINO_GUARDAR', 'tok-admin', { correo: 'Seguridad@Cliente-Demo.com', nombre: 'Seguridad del cliente' });
  ok(r.status === 'success' && r.destinos.length === 1 && r.destinos[0].correo === 'seguridad@cliente-demo.com', 'Administración agrega un correo (en minúsculas)');
  r = await post(CDU, 'CORREO_DESTINO_GUARDAR', 'tok-admin', { correo: 'seguridad@cliente-demo.com', nombre: 'Seguridad GE (prueba)' });
  ok(r.destinos.length === 1 && r.destinos[0].nombre === 'Seguridad GE (prueba)', 'el mismo correo otra vez sólo le cambia el nombre');
  r = await post(CDU, 'CORREO_DESTINO_GUARDAR', 'tok-admin', { correo: 'supervision@cliente-demo.com', nombre: 'Supervisión' });
  const [dSeg, dSup] = [r.destinos.find(d => d.correo.startsWith('seguridad')), r.destinos.find(d => d.correo.startsWith('supervision'))];
  ok(r.destinos.length === 2 && dSeg.creado && dSeg.por, 'dos correos; Administración ve cuándo y quién los agregó');
  r = await get(CDU, 'CORREO_DESTINOS', 'tok-punto1');
  ok(r.status === 'success' && r.destinos.length === 2 && r.puede_otros === false && !('creado' in r.destinos[0]) && r.configurado === true,
     'el guardia ve la lista para elegir (sin quién la armó) y no puede escribir otro correo');
  r = await get(CDU, 'CORREO_DESTINOS', 'tok-planta');
  ok(r.puede_otros === true, 'el administrador de la planta sí puede escribir otro correo');
  r = await get(CDU, 'CORREO_DESTINOS', 'tok-cliente');
  ok(r.http === 403, 'el cliente no (' + r.http + ')');
  r = await get(ATC, 'CORREO_DESTINOS', 'tok-punto1');
  ok(r.status === 'success' && r.destinos.length === 0, 'cada planta tiene sus correos del cliente (ATC: ninguno todavía)');

  // ── El correo de prueba ──
  smtp.vaciar();
  r = await post(CDU, 'CORREO_PRUEBA', 'tok-admin', { para: [dSeg.id] });
  await esperar(100);
  let m = smtp.mensajes[0] || {};
  ok(r.status === 'success' && smtp.mensajes.length === 1, 'correo de prueba: «' + r.message + '»');
  ok(m.de === DE && m.para.join() === 'seguridad@cliente-demo.com' && m.auth && m.auth.usuario === DE && m.auth.clave === CLAVE_SMTP,
     'sale de certificaciones@avba.com.mx, con su usuario y contraseña del Sistema de Gestión, a seguridad@cliente-demo.com');
  ok(m.asunto === 'Prueba del correo · AVBA Control de Accesos · Planta CDU' && /AVBA Control de Accesos/.test(m.deEncabezado) && /correo de prueba/.test(m.html),
     'asunto: «' + m.asunto + '»');

  // ── Las incidencias: el guardia elige cuáles y a quién ──
  await post(CDU, 'PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'CONSTRUCTORA DEMO' });
  const uids = ['co-inc-1', 'co-inc-2', 'co-inc-3'];
  r = await post(CDU, 'ACCESO_INCIDENCIA', 'tok-punto1', { uid: uids[0], incidencia: 'TELEFONO', detalle: 'Traía un celular rojo; se guardó en el locker', capturado: ahoraMx(30), lugar: 'ACCESO', codigo: '00287', origen: 'tarjeta' });
  await post(CDU, 'ACCESO_INCIDENCIA', 'tok-punto1', { uid: uids[1], incidencia: 'CONDUCTA', detalle: 'Discutió con el guardia', capturado: ahoraMx(20), lugar: 'ACCESO', codigo: '', persona: 'VISITANTE SIN CREDENCIAL', origen: 'manual' });
  await post(CDU, 'ACCESO_INCIDENCIA', 'tok-punto2', { uid: uids[2], incidencia: 'ALCOHOLIMETRO', detalle: 'De hace tres días', capturado: ahoraMx(10), lugar: 'ACCESO', codigo: '00287', origen: 'tarjeta' });
  sql(`UPDATE accesos_incidencias SET capturado = DATE_SUB(capturado, INTERVAL 3 DAY), recibido = DATE_SUB(recibido, INTERVAL 3 DAY), fecha = DATE_SUB(fecha, INTERVAL 3 DAY), turno_fecha = DATE_SUB(turno_fecha, INTERVAL 3 DAY) WHERE uid = '${uids[2]}'`);
  const ids = uids.map(u => +sql(`SELECT id FROM accesos_incidencias WHERE uid = '${u}'`));
  ok(ids.every(x => x > 0), 'tres incidencias (una de hace tres días)');

  smtp.vaciar();
  r = await post(CDU, 'INC_CORREO', 'tok-punto1', { ids: [ids[0], ids[1]], para: [dSeg.id, dSup.id], nota: 'Turno sin otras novedades.' });
  await esperar(100);
  m = smtp.mensajes[0] || {};
  ok(r.status === 'success' && r.enviadas.length === 2 && /Se enviaron 2 incidencias/.test(r.message), 'el guardia manda 2 incidencias: «' + r.message + '»');
  ok(smtp.mensajes.length === 1 && m.para.sort().join() === 'seguridad@cliente-demo.com,supervision@cliente-demo.com', 'un solo correo a los dos correos elegidos');
  ok(/^Incidencias · Planta CDU · Turno de (día|noche) del \d\d\/\d\d\/\d{4} \(2\)$/.test(m.asunto), 'asunto: «' + m.asunto + '»');
  ok(/RAMIRO ESTEBAN VILLARREAL DUARTE/.test(m.html) && /CONSTRUCTORA DEMO/.test(m.html) && /Ingreso de teléfono sin permiso/.test(m.html) &&
     /Traía un celular rojo/.test(m.html) && /Turno sin otras novedades/.test(m.html) && /CASETA PUNTO 1/.test(m.html) && !/De hace tres días/.test(m.html),
     'el correo trae cada incidencia (tipo, nombre y empresa de la base, qué pasó, quién la reportó) y la nota; no la que no se eligió');
  const adj = (m.adjuntos || [])[0] || {};
  ok((m.adjuntos || []).length === 1 && adj.nombre === `Incidencias_CDU_${hoy}.pdf` && adj.tipo === 'application/pdf' && adj.datos.slice(0, 5).toString() === '%PDF-',
     'con el PDF adjunto: ' + adj.nombre);
  const txt = adj.datos ? textoPdf(adj.datos) : '';
  ok(/REPORTE DE INCIDENCIAS · PLANTA CDU/.test(txt) && /RAMIRO ESTEBAN/.test(txt) && /2 incidencias/.test(txt) && /CASETA PUNTO 1/.test(txt), 'el PDF: «REPORTE DE INCIDENCIAS · PLANTA CDU», las 2 incidencias y quién lo envió');
  ok(!fs.readdirSync('/tmp/ca-plantas/controlaccesos-cdu/uploads/accesos/reportes').some(f => f.startsWith('CORREO_INC_')), 'el PDF no se queda en el servidor');
  r = await post(CDU, 'INC_CORREO_ESTADO', 'tok-punto1', { ids });
  ok(r.enviadas && r.enviadas[ids[0]] && r.enviadas[ids[1]] && !r.enviadas[ids[2]] && /seguridad@cliente-demo.com/.test(r.enviadas[ids[0]].para) && r.enviadas[ids[0]].quien === 'CASETA PUNTO 1',
     'INC_CORREO_ESTADO: cuáles ya se mandaron, cuándo, quién y a quién');
  r = await post(CDU, 'INC_CORREO', 'tok-punto1', { ids: [ids[0]], otros: 'alguien@otro-lado.com' });
  ok(r.status === 'error' && /sólo manda a los correos del cliente/.test(r.message), 'el guardia no manda a un correo que no está en la lista: «' + r.message + '»');
  r = await post(CDU, 'INC_CORREO', 'tok-punto1', { ids: [ids[2]], para: [dSeg.id] });
  ok(r.status === 'error' && /48 horas/.test(r.message), 'el guardia no manda una de hace más de 48 horas (ésas, Administración): «' + r.message + '»');
  r = await post(CDU, 'INC_CORREO', 'tok-punto1', { ids: [ids[0]], para: [] });
  ok(r.status === 'error' && /Elige a quién/.test(r.message), 'sin a quién: «' + r.message + '»');
  smtp.vaciar();
  r = await post(CDU, 'INC_CORREO', 'tok-admin', { ids: [ids[2]], para: [dSup.id], otros: 'auditoria@cliente-demo.com' });
  await esperar(100);
  ok(r.status === 'success' && smtp.mensajes.length === 1 && smtp.mensajes[0].para.sort().join() === 'auditoria@cliente-demo.com,supervision@cliente-demo.com',
     'Administración manda la de hace tres días y también a un correo que escribe');
  r = await post(CDU, 'INC_CORREO', 'tok-cliente', { ids: [ids[0]], para: [dSeg.id] });
  ok(r.http === 403, 'el cliente no manda incidencias (' + r.http + ')');
  r = await post(CDU, 'INC_CORREO', 'tok-admin', { ids: [ids[0]], para: [dSeg.id] }, { 'X-Vista-Previa': 'rol:ACCESOS' });
  ok(r.http === 403 && r.codigo === 'VISTA_PREVIA', 'en la vista previa del guardia no se manda nada (VISTA_PREVIA)');
  r = await get(CDU, 'CORREO_DESTINOS', 'tok-admin', {}, { 'X-Vista-Previa': 'rol:ACCESOS' });
  ok(r.status === 'success' && r.puede_otros === false && r.destinos.length === 2, '…pero sí ve a quién podría mandarlo, como el guardia');

  // ── Si el correo no sale (contraseña mala en el servidor de correo): se dice y queda anotado ──
  smtp.fallarAuth = true;
  r = await post(CDU, 'INC_CORREO', 'tok-punto1', { ids: [ids[0]], para: [dSeg.id] });
  smtp.fallarAuth = false;
  ok(r.status === 'error' && /^No se pudo enviar el correo: [^\n]+$/.test(r.message) && /autentificar/i.test(r.message) && !r.crudo.includes(CLAVE_SMTP),
     'el servidor de correo lo rechaza (un renglón, sin la contraseña): «' + r.message + '»');
  ok(sql("SELECT CONCAT(resultado, '|', tipo, '|', usuario, '|', error LIKE '%535%') FROM correos_envios ORDER BY id DESC LIMIT 1") === 'error|incidencias|punto1|1',
     'queda anotado en la bitácora como error, con lo que respondió el servidor de correo');

  // ── Un tope por hora (la caseta, 8) ──
  for (let i = 0; i < 8; i++) sql(`INSERT INTO correos_envios (cuando, usuario, tipo, para, resultado) VALUES (NOW(), 'punto2', 'incidencias', 'x@y.com', 'enviado')`);
  r = await post(CDU, 'INC_CORREO', 'tok-punto2', { ids: [ids[0]], para: [dSeg.id] });
  ok(r.status === 'error' && /8 correos desde esta cuenta en la última hora/.test(r.message), 'tope por hora: «' + r.message + '»');

  // ── Los carnets de ingreso (CDU): el PDF y el correo ──
  r = await post(CDU, 'CARNETS_PDF', 'tok-planta', { quien: 'ids', ids: '0287' });
  ok(r.status === 'success' && r.carnets === 1 && r.hojas === 1 && r.paginas === 2 && /^descargar\.php\?tipo=carnets&f=CARNETS_\d{4}-\d\d-\d\d_[a-f0-9]{12}\.pdf$/.test(r.url),
     'CARNETS_PDF: 1 carnet, 1 hoja (frente y reverso): ' + r.url);
  let d = await fetch(CDU + r.url + '&token=tok-planta');
  let pdf = Buffer.from(await d.arrayBuffer());
  ok(d.status === 200 && d.headers.get('content-type') === 'application/pdf' && /Carnets_de_ingreso_CDU_/.test(d.headers.get('content-disposition')) && pdf.slice(0, 5).toString() === '%PDF-',
     'se baja por descargar.php (application/pdf)');
  const tp = textoPdf(pdf);
  ok(/CARNET DE INGRESO/.test(tp) && /PLANTA CDU/.test(tp) && /AVBA-0287/.test(tp) && /RAMIRO ESTEBAN/.test(tp) && /CONSTRUCTORA DEMO/.test(tp) && /personal e intransferible/.test(tp),
     'el PDF trae el carnet: «CARNET DE INGRESO · PLANTA CDU», nombre, empresa, AVBA-0287 y el reverso');
  d = await fetch(CDU + r.url + '&token=tok-punto1');
  ok(d.status === 403, 'el guardia no baja los carnets (' + d.status + ')');
  d = await fetch(CDU + 'descargar.php?tipo=carnets&f=..%2F..%2Fconfig%2Fconfig.php&token=tok-admin');
  ok(d.status === 404, 'un nombre de archivo raro no baja nada (' + d.status + ')');
  r = await post(CDU, 'CARNETS_PDF', 'tok-punto1', { quien: 'todos' });
  ok(r.http === 403 || r.status === 'error', 'el guardia no arma carnets (' + r.http + ')');
  r = await post(ATC, 'CARNETS_PDF', 'tok-admin', { quien: 'todos' });
  ok(r.status === 'error', 'ATC: no hay carnets de ingreso: «' + r.message + '»');
  // El auxiliar (CDU): arma el PDF, lo baja y lo manda
  await post(CDU, 'CUENTA_CREAR', 'tok-admin', { usuario: 'aux.correo', nombre: 'AUXILIAR DE PRUEBA DEL CORREO', rol: 'AUXILIAR', password: 'clave-auxiliar-9' });
  const AUX = (await post(CDU, 'LOGIN', '', { usuario: 'aux.correo', password: 'clave-auxiliar-9' })).token;
  r = await post(CDU, 'CARNETS_PDF', AUX, { quien: 'todos' });
  d = r.url ? await fetch(CDU + r.url + '&token=' + AUX) : { status: 0 };
  ok(r.status === 'success' && d.status === 200, 'el auxiliar arma el PDF y lo baja');
  r = await get(CDU, 'CORREO_DESTINOS', AUX);
  ok(r.status === 'success' && r.puede_otros === false, 'el auxiliar elige de los correos del cliente (no escribe otro)');
  smtp.vaciar();
  r = await post(CDU, 'CARNETS_CORREO', AUX, { quien: 'ids', ids: 'AVBA-0287', para: [dSeg.id], nota: 'Carnets del día.' });
  await esperar(100);
  m = smtp.mensajes[0] || {};
  const ac = (m.adjuntos || [])[0] || {};
  ok(r.status === 'success' && /Se envió 1 carnet \(1 hoja\)/.test(r.message), 'el auxiliar manda el carnet por correo: «' + r.message + '»');
  ok(m.asunto === `Carnets de ingreso · Planta CDU · ${hoy.slice(8, 10)}/${hoy.slice(5, 7)}/${hoy.slice(0, 4)} (1)` && ac.nombre === `Carnets_de_ingreso_CDU_${hoy}.pdf` &&
     ac.datos && ac.datos.slice(0, 5).toString() === '%PDF-' && /AVBA-0287/.test(m.html) && /Carta/.test(m.html) && /doble cara/.test(m.html) && /Carnets del día/.test(m.html),
     'el correo: «' + m.asunto + '», el PDF adjunto, la lista de carnets y cómo imprimirlos');
  ok(sql("SELECT CONCAT(tipo, '|', resultado, '|', rol, '|', items) FROM correos_envios ORDER BY id DESC LIMIT 1") === 'carnets|enviado|AUXILIAR|["00287"]',
     'en la bitácora: quién, qué (los carnets, por su ID) y que salió');
  r = await post(CDU, 'CARNETS_CORREO', 'tok-planta', { quien: 'ids', ids: 'AVBA-0999', para: [dSeg.id] });
  ok(r.status === 'error', 'sin carnets que mandar: «' + r.message + '»');

  // ── Lo que se ha mandado (Administración y la planta) y quitar un correo ──
  r = await get(CDU, 'CORREOS_ENVIADOS', 'tok-admin');
  const tipos = (r.envios || []).map(e => e.tipo);
  ok(r.status === 'success' && tipos.includes('prueba') && tipos.includes('incidencias') && tipos.includes('carnets') && (r.envios || []).some(e => e.resultado === 'error' && e.error),
     'CORREOS_ENVIADOS: los últimos envíos, también los que no salieron con su motivo');
  ok(!(await get(CDU, 'CORREOS_ENVIADOS', 'tok-planta')).crudo.includes(CLAVE_SMTP) && (await get(CDU, 'CORREOS_ENVIADOS', 'tok-punto1')).http === 403, '…también la planta; el guardia no');
  r = await post(CDU, 'CORREO_DESTINO_QUITAR', 'tok-admin', { id: dSup.id });
  ok(r.status === 'success' && r.destinos.length === 1, 'Administración quita un correo de la lista');
  r = await post(CDU, 'INC_CORREO', 'tok-punto1', { ids: [ids[0]], para: [dSup.id] });
  ok(r.status === 'error' && /ya no está en la lista/.test(r.message), 'un correo quitado ya no se puede elegir: «' + r.message + '»');

  // ── Sin la tabla del Sistema de Gestión: sus constantes MAIL_* de respaldo ──
  sql("UPDATE avba_smtp_config SET host = '', username = ''", 'ca_prueba_gestion');
  r = await get(CDU, 'CORREO_ESTADO', 'tok-admin');
  ok(r.configurado === true && r.origen === 'sistema_gestion_config' && r.host === 'smtp.ejemplo-de-respaldo.com' && r.de === 'respaldo@ejemplo.com' && !r.crudo.includes('otra-clave-de-prueba'),
     'sin datos en su tabla, el correo de su config.php (MAIL_*), sin enseñar su contraseña');
} catch (e) { fallas++; console.log('FALLA ' + (e.stack || e)); }
await smtp.cerrar();
try { fs.unlinkSync(CONFIG_GESTION); } catch (e) {}
try { root('DROP DATABASE IF EXISTS ca_prueba_gestion'); } catch (e) {}
fs.rmSync(D, { recursive: true, force: true });
console.log(fallas ? `\n${fallas} falla(s)` : '\nTodo bien');
process.exit(fallas ? 1 : 0);
