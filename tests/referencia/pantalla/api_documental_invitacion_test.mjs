// LAS INVITACIONES DEL CONTROL DOCUMENTAL (api/Documental.php, cuidado 51). Pedido del usuario (21/12/2026): «para generar las invitaciones
// para subir sus documentos. Necesito que en el perfil del gestor de planta se pueda hacer que ellos ingresen un correo y se envía la
// invitación para subir la documentación tanto de su empresa como de su personal». El administrador de la planta (PLANTA) y Administración AVBA
// escriben un correo; a la empresa le llega (desde el correo del Sistema de Gestión: un servidor de correo de PRUEBA, smtp_falso.mjs) el enlace
// invitacion.html#k=<clave>; con él (sin cuenta, la clave en el encabezado X-Invitacion) registra su empresa y su cuenta PROVEEDOR una sola
// vez y entra a su portal. Con las TRES plantas (PLANTAS_TMZ=1 bash tests/referencia/plantas.sh). Empresas, RFC y correos inventados.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { smtpFalso } from './smtp_falso.mjs';

const B = 'http://localhost:8796/';
const ATC = B + 'controlaccesos/', CDU = B + 'controlaccesos-cdu/', TMZ = B + 'controlaccesos-tmz/';
const PUERTO_SMTP = 2528, DE = 'certificaciones@avba.com.mx';
const CONFIG_GESTION = '/tmp/ca-plantas/config/config.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const root = q => execSync(`mysql -uroot -e "${q}"`);
const sql = (q, base = 'ca_prueba_tmz') => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const pedir = async (raiz, accion, tok, payload = {}, h = {}, metodo = 'POST') => {
  const r = metodo === 'GET'
    ? await fetch(raiz + 'api/index.php?' + new URLSearchParams({ ...payload, action: accion }), { headers: Object.assign(tok ? { Authorization: 'Bearer ' + tok } : {}, h) })
    : await fetch(raiz + 'api/index.php', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, tok ? { Authorization: 'Bearer ' + tok } : {}, h), body: JSON.stringify({ action: accion, payload }) });
  const texto = await r.text();
  let j = {}; try { j = JSON.parse(texto); } catch (e) {}
  return Object.assign(j, { http: r.status, crudo: texto });
};
const post = (raiz, a, t, p, h) => pedir(raiz, a, t, p, h);
const get = (raiz, a, t, p, h) => pedir(raiz, a, t, p, h, 'GET');
const inv = (k, accion, p, metodo = 'POST') => pedir(TMZ, accion, '', p, { 'X-Invitacion': k }, metodo);
const claveDe = url => (/#k=([A-Za-z0-9_-]+)/.exec(url || '') || [])[1] || '';
const correoA = (para) => smtp.mensajes.filter(m => m.para.includes(para));
const esperar = ms => new Promise(r => setTimeout(r, ms));

const smtp = await smtpFalso({ puerto: PUERTO_SMTP });
try {
  // El correo de salida: el del «Sistema de Gestión» de prueba (como api_correo_test.mjs)
  root(`DROP DATABASE IF EXISTS ca_prueba_gestion; CREATE DATABASE ca_prueba_gestion CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
        GRANT ALL ON ca_prueba_gestion.* TO 'prueba'@'127.0.0.1'; FLUSH PRIVILEGES;`);
  sql(`CREATE TABLE avba_smtp_config (id INT PRIMARY KEY, host VARCHAR(190), port INT, encryption VARCHAR(10), username VARCHAR(190), password VARCHAR(190),
         from_email VARCHAR(190), from_name VARCHAR(190), firma_nombre VARCHAR(190), firma_web VARCHAR(190), firma_html TEXT);
       INSERT INTO avba_smtp_config VALUES (1, '127.0.0.1', ${PUERTO_SMTP}, 'ninguna', '${DE}', 'clave-smtp-invitacion', '${DE}', 'AVBA', 'AVBA Inspections de prueba', '', '')`, 'ca_prueba_gestion');
  fs.mkdirSync(path.dirname(CONFIG_GESTION), { recursive: true });
  fs.writeFileSync(CONFIG_GESTION, `<?php
define('DB_HOST', '127.0.0.1');
define('DB_NAME', 'ca_prueba_gestion');
define('DB_USER', 'prueba');
define('DB_PASS', 'prueba');
`);

  // ── Sólo donde está el control documental (TMZ) ──
  let r = await post(ATC, 'DOC_INVITAR', 'tok-planta', { correo: 'contacto@montajes-demo.com' });
  ok(r.status === 'error' && /no está el control documental/.test(r.message), 'ATC: no hay invitaciones («' + r.message + '»)');
  r = await get(CDU, 'DOC_INVITACIONES', 'tok-planta');
  ok(r.status === 'error' && /no está el control documental/.test(r.message), 'CDU: tampoco');
  r = await inv('x'.repeat(32), 'DOC_INV_VER', {}, 'GET');
  r = await pedir(ATC, 'DOC_INV_VER', '', {}, { 'X-Invitacion': 'x'.repeat(32) }, 'GET');
  ok(r.status === 'error' && /no está el control documental/.test(r.message), 'ATC: la página de la invitación dice que ahí no hay control documental');
  r = await get(TMZ, 'SESION', 'tok-planta');
  ok(r.documental === true && r.documental_invita === true, 'TMZ: la sesión del administrador de la planta dice que invita (su menú lo ofrece)');
  r = await get(CDU, 'SESION', 'tok-planta');
  ok(!r.documental, 'CDU: la sesión del administrador de la planta no trae el control documental');

  // ── Quién invita ──
  r = await post(TMZ, 'DOC_INVITAR', 'tok-planta', { correo: 'contacto@montajes-demo.com' });
  ok(r.status === 'error' && r.codigo === 'SIN_LISTA', 'sin documentos en la lista no se invita (SIN_LISTA: «' + r.message + '»)');
  r = await post(TMZ, 'DOC_TIPOS_TIPICOS', 'tok-planta', {});
  ok(r.http === 403, 'el administrador de la planta no arma la lista de documentos (403)');
  r = await post(TMZ, 'DOC_TIPOS_TIPICOS', 'tok-admin', {});
  ok(r.status === 'success', 'Administración agrega la lista típica');
  for (const [tok, quien] of [['tok-punto1', 'el guardia'], ['tok-cliente', 'el cliente'], ['tok-medico', 'el servicio médico'], ['tok-nomina', 'Nómina']]) {
    r = await post(TMZ, 'DOC_INVITAR', tok, { correo: 'otro@demo.com' });
    ok(r.http === 403, quien + ' no invita (403)');
  }
  for (const a of ['DOC_EMPRESAS', 'DOC_COLA', 'DOC_TIPOS', 'DOC_MIO']) {
    r = await get(TMZ, a, 'tok-planta');
    ok(r.http === 403, 'el administrador de la planta no ve ' + a + ' (sólo las invitaciones)');
  }
  r = await get(TMZ, 'DOC_INVITAR', 'tok-planta', { correo: 'x@demo.com' });
  ok(r.http === 405, 'DOC_INVITAR sólo por POST');
  r = await post(TMZ, 'DOC_INVITAR', 'tok-planta', { correo: 'no es un correo' });
  ok(r.status === 'error' && /correo válido/.test(r.message), 'un correo mal escrito no se acepta');

  // ── La invitación y su correo ──
  smtp.vaciar();
  r = await post(TMZ, 'DOC_INVITAR', 'tok-planta', { correo: ' Contacto@Montajes-Demo.com ', empresa: 'Montajes Industriales Demo', nota: 'Necesitamos sus documentos antes del lunes.' });
  ok(r.status === 'success' && r.enviado === true && /Se mandó la invitación a contacto@montajes-demo\.com/.test(r.message), 'el administrador de la planta invita: «' + r.message + '»');
  const url1 = r.url, k1 = claveDe(url1), id1 = r.id;
  ok(url1.startsWith('http://localhost:8796/controlaccesos-tmz/invitacion.html#k=') && k1.length === 32, 'responde el enlace de la planta (SITE_URL) con la clave en el fragmento');
  ok(sql(`SELECT COUNT(*) FROM doc_invitaciones WHERE token = '${k1}'`) === '0' && sql(`SELECT token FROM doc_invitaciones WHERE id = ${id1}`).length === 64,
     'en la base sólo queda la huella de la clave (no la clave)');
  await esperar(200);
  let m = correoA('contacto@montajes-demo.com');
  ok(m.length === 1 && m[0].de === DE, 'le llegó un correo, desde ' + DE);
  ok(/Invitación/.test(m[0].asunto) && /Montajes Industriales Demo/.test(m[0].asunto) && /TMZ/.test(m[0].asunto), 'asunto: «' + m[0].asunto + '»');
  ok(m[0].html.includes(url1.replace(/&/g, '&amp;')) && m[0].texto.includes(url1), 'el correo trae el enlace (en el botón y en el texto)');
  ok(/Registrar a mi empresa/.test(m[0].html) && /ADMINISTRADOR DE PLANTA/.test(m[0].html) && /Necesitamos sus documentos antes del lunes/.test(m[0].html),
     'el correo dice quién invita, trae el botón y el mensaje de quien invita');
  ok(/Opinión de cumplimiento del SAT/.test(m[0].html) && /Identificación oficial \(INE\)/.test(m[0].html) && /sólo de quien hace trabajos en altura/.test(m[0].html),
     'el correo trae lo que se pide (de la empresa y de cada persona, con su actividad)');
  ok(/TMZ-0001/.test(m[0].html) && /vale hasta el/.test(m[0].html), 'el correo dice el carnet que recibe cada persona y hasta cuándo vale');
  r = await post(TMZ, 'DOC_INVITAR', 'tok-planta', { correo: 'contacto@montajes-demo.com' });
  ok(r.status === 'error' && r.codigo === 'YA_INVITADA' && r.id === id1, 'otra al mismo correo pendiente: YA_INVITADA con su id («Reenviar»)');
  r = await post(TMZ, 'DOC_INVITAR', 'tok-planta', { correo: 'contacto@montajes-demo.com', aunque: 1 });
  ok(r.codigo === 'YA_INVITADA', '…aunque se insista (se usa «Reenviar»)');

  // ── La lista ──
  r = await get(TMZ, 'DOC_INVITACIONES', 'tok-planta');
  let i1 = (r.invitaciones || []).find(x => x.id === id1);
  ok(r.status === 'success' && r.totales.pendientes === 1 && i1 && i1.estado === 'pendiente' && i1.envio === 'enviado' && i1.abierta === '' && i1.por === 'ADMINISTRADOR DE PLANTA',
     'la lista: pendiente, enviada, todavía no abre el enlace, quién la mandó');
  ok(!r.crudo.includes(k1), 'la lista no trae la clave');
  r = await get(TMZ, 'DOC_INVITACIONES', 'tok-punto1');
  ok(r.http === 403, 'el guardia no ve las invitaciones');

  // ── La página de la invitación (sin cuenta) ──
  let t0 = Date.now();
  r = await inv('A'.repeat(32), 'DOC_INV_VER', {}, 'GET');
  ok(r.http === 401 && r.codigo === 'INVITACION' && Date.now() - t0 >= 280, 'una clave inventada: 401 y espera (frena a quien quiera adivinar)');
  r = await pedir(TMZ, 'DOC_INV_VER', '', {}, {}, 'GET');
  ok(r.http === 401, 'sin clave: 401');
  r = await inv(k1, 'DOC_INV_VER', {}, 'GET');
  ok(r.status === 'success' && r.correo === 'contacto@montajes-demo.com' && r.empresa === 'Montajes Industriales Demo' && r.por === 'ADMINISTRADOR DE PLANTA' && r.planta === 'TMZ',
     'con la clave: para quién es, de quién y de qué planta');
  ok(r.lista && r.lista.E.length === 8 && r.lista.P.length === 8 && r.usuario_sugerido === 'contacto' && r.carnet === 'TMZ-0001', 'lo que se pide, el usuario que se sugiere y el carnet');
  r = await get(TMZ, 'DOC_INVITACIONES', 'tok-planta');
  i1 = r.invitaciones.find(x => x.id === id1);
  ok(i1.abierta !== '', 'la lista ya dice que abrió el enlace');
  r = await inv(k1, 'DOC_INV_ACEPTAR', {}, 'GET');
  ok(r.http === 405, 'registrarse sólo por POST');
  const base = { nombre: 'Montajes Industriales del Golfo', rfc: 'MIG120315AB1', contacto: 'Laura Elena Castañeda Ruiz', telefono: '8112345678', usuario: 'montajes.golfo', password: 'clave-segura-1', password2: 'clave-segura-1' };
  r = await inv(k1, 'DOC_INV_ACEPTAR', { ...base, rfc: 'ABC' });
  ok(r.status === 'error' && /RFC/.test(r.message), 'un RFC sin formato: «' + r.message + '»');
  r = await inv(k1, 'DOC_INV_ACEPTAR', { ...base, contacto: 'Laura' });
  ok(r.status === 'error' && /nombre completo/.test(r.message), 'sin el nombre completo de quien la atiende');
  r = await inv(k1, 'DOC_INV_ACEPTAR', { ...base, password2: 'otra-cosa-9' });
  ok(r.status === 'error' && /no coinciden/.test(r.message), 'las contraseñas no coinciden');
  r = await inv(k1, 'DOC_INV_ACEPTAR', { ...base, password: 'corta', password2: 'corta' });
  ok(r.status === 'error' && /8 caracteres/.test(r.message), 'una contraseña corta (la regla de las cuentas)');
  const empresasAntes = sql('SELECT COUNT(*) FROM doc_empresas');
  r = await inv(k1, 'DOC_INV_ACEPTAR', { ...base, usuario: 'planta' });
  ok(r.status === 'error' && /Ya existe la cuenta/.test(r.message) && sql('SELECT COUNT(*) FROM doc_empresas') === empresasAntes && sql(`SELECT estado FROM doc_invitaciones WHERE id = ${id1}`) === 'P',
     'un usuario que ya existe: no se crea la empresa (las dos o ninguna) y la invitación sigue sirviendo');
  r = await inv(k1, 'DOC_INV_ACEPTAR', base);
  ok(r.status === 'success' && r.sesion && r.sesion.rol === 'PROVEEDOR' && r.sesion.token && r.usuario === 'montajes.golfo', 'la empresa se registra y queda con su sesión: «' + r.message + '»');
  const tokProv = r.sesion.token, empId = r.empresa_id;
  ok(sql(`SELECT CONCAT(nombre, '|', rfc, '|', correos, '|', contacto) FROM doc_empresas WHERE id = ${empId}`) === 'Montajes Industriales del Golfo|MIG120315AB1|contacto@montajes-demo.com|Laura Elena Castañeda Ruiz',
     'su empresa: nombre, RFC, el correo de la invitación para los avisos y quién la atiende');
  ok(sql(`SELECT COUNT(*) FROM doc_cuentas c JOIN usuarios u ON u.id = c.usuario_id WHERE c.empresa_id = ${empId} AND u.usuario = 'montajes.golfo' AND u.rol = 'PROVEEDOR'`) === '1',
     'su cuenta PROVEEDOR, ligada a su empresa');
  r = await get(TMZ, 'DOC_MIO', tokProv);
  ok(r.status === 'success' && r.empresa.nombre === 'Montajes Industriales del Golfo' && r.req.length === 8, 'con esa sesión entra a su portal (sus documentos por subir)');
  r = await post(TMZ, 'LOGIN', '', { usuario: 'montajes.golfo', password: 'clave-segura-1' });
  ok(r.status === 'success' && r.rol === 'PROVEEDOR', 'después entra con su usuario y su contraseña');
  r = await inv(k1, 'DOC_INV_ACEPTAR', { ...base, nombre: 'Otra Empresa Demo', usuario: 'otra.demo' });
  ok(r.status === 'error' && r.codigo === 'ACEPTADA' && sql(`SELECT COUNT(*) FROM usuarios WHERE usuario = 'otra.demo'`) === '0', 'la invitación sirve una vez (ACEPTADA)');
  r = await inv(k1, 'DOC_INV_VER', {}, 'GET');
  ok(r.codigo === 'ACEPTADA' && r.usuario === 'montajes.golfo', 'abrirla otra vez dice que ya se registró y con qué usuario');
  r = await get(TMZ, 'DOC_INVITACIONES', 'tok-planta');
  i1 = r.invitaciones.find(x => x.id === id1);
  ok(i1.estado === 'aceptada' && i1.cuenta === 'montajes.golfo' && i1.registrada && i1.registrada.nombre === 'Montajes Industriales del Golfo' && i1.registrada.documentos.total === 8 && i1.registrada.personas === 0,
     'la lista: ya se registró, con su usuario y cómo va su empresa (documentos 0/8, sin personal)');
  r = await post(TMZ, 'DOC_INVITACION_REENVIAR', 'tok-planta', { id: id1 });
  ok(r.status === 'error' && /ya se registró/.test(r.message), 'una usada no se reenvía');
  r = await post(TMZ, 'DOC_INVITACION_CANCELAR', 'tok-planta', { id: id1 });
  ok(r.status === 'error' && /Administración AVBA/.test(r.message), 'una usada no se cancela (la empresa la desactiva Administración)');

  // ── Ese correo y ese nombre ya son de una empresa ──
  r = await post(TMZ, 'DOC_INVITAR', 'tok-planta', { correo: 'contacto@montajes-demo.com' });
  ok(r.status === 'error' && r.codigo === 'YA_EMPRESA' && /Montajes Industriales del Golfo/.test(r.message), 'el correo ya es de una empresa: YA_EMPRESA');
  r = await post(TMZ, 'DOC_INVITAR', 'tok-planta', { correo: 'compras@golfo-demo.com', empresa: 'MONTAJES INDUSTRIALES DEL GOLFO' });
  ok(r.status === 'error' && r.codigo === 'YA_EMPRESA', 'el nombre ya es de una empresa: YA_EMPRESA');
  smtp.vaciar();
  r = await post(TMZ, 'DOC_INVITAR', 'tok-admin', { correo: 'compras@golfo-demo.com', empresa: 'Montajes Industriales del Golfo', aunque: 1 });
  ok(r.status === 'success' && r.enviado, 'con «aunque» sí se manda (Administración AVBA también invita)');
  const k2 = claveDe(r.url);
  await esperar(200);
  ok(correoA('compras@golfo-demo.com').length === 1 && /Administración AVBA/.test(correoA('compras@golfo-demo.com')[0].html), 'el correo de Administración dice «Administración AVBA»');
  r = await inv(k2, 'DOC_INV_ACEPTAR', { ...base, usuario: 'golfo.compras' });
  ok(r.status === 'error' && /Ya está registrada la empresa/.test(r.message), 'al registrarse, una empresa con el mismo nombre no se repite');

  // ── Reenviar y cancelar ──
  smtp.vaciar();
  r = await post(TMZ, 'DOC_INVITAR', 'tok-planta', { correo: 'seguridad@andamios-demo.com' });
  const id3 = r.id, k3 = claveDe(r.url);
  r = await post(TMZ, 'DOC_INVITACION_REENVIAR', 'tok-planta', { id: id3 });
  const k3b = claveDe(r.url);
  ok(r.status === 'success' && k3b && k3b !== k3 && /ya no sirve/.test(r.message), 'reenviar: otra clave («' + r.message + '»)');
  await esperar(200);
  ok(correoA('seguridad@andamios-demo.com').length === 2, 'le llegaron los dos correos');
  r = await inv(k3, 'DOC_INV_VER', {}, 'GET');
  ok(r.http === 401, 'el enlace anterior ya no sirve');
  r = await inv(k3b, 'DOC_INV_VER', {}, 'GET');
  ok(r.status === 'success', 'el nuevo sí');
  r = await get(TMZ, 'DOC_INVITACIONES', 'tok-planta');
  ok(r.invitaciones.find(x => x.id === id3).envios === 2, 'la lista cuenta los envíos');
  r = await post(TMZ, 'DOC_INVITACION_CANCELAR', 'tok-planta', { id: id3 });
  ok(r.status === 'success' && /ya no sirve/.test(r.message), 'cancelar: «' + r.message + '»');
  r = await inv(k3b, 'DOC_INV_VER', {}, 'GET');
  ok(r.codigo === 'CANCELADA', 'la cancelada dice que se canceló');
  r = await inv(k3b, 'DOC_INV_ACEPTAR', { ...base, nombre: 'Andamios Demo', usuario: 'andamios.demo' });
  ok(r.codigo === 'CANCELADA' && sql(`SELECT COUNT(*) FROM usuarios WHERE usuario = 'andamios.demo'`) === '0', 'con una cancelada no se registra nadie');
  r = await post(TMZ, 'DOC_INVITACION_REENVIAR', 'tok-planta', { id: id3 });
  ok(r.status === 'error' && /canceló/.test(r.message), 'una cancelada no se reenvía');

  // ── Vencida ──
  r = await post(TMZ, 'DOC_INVITAR', 'tok-planta', { correo: 'rh@soldaduras-demo.com', empresa: 'Soldaduras Demo' });
  const id4 = r.id, k4 = claveDe(r.url);
  sql(`UPDATE doc_invitaciones SET vence = '2020-01-01 00:00:00' WHERE id = ${id4}`);
  r = await inv(k4, 'DOC_INV_VER', {}, 'GET');
  ok(r.codigo === 'VENCIDA' && /venció/.test(r.message), 'la vencida: «' + r.message + '»');
  r = await get(TMZ, 'DOC_INVITACIONES', 'tok-planta');
  ok(r.invitaciones.find(x => x.id === id4).estado === 'vencida' && r.totales.vencidas === 1, 'la lista la dice vencida');
  r = await post(TMZ, 'DOC_INVITAR', 'tok-planta', { correo: 'rh@soldaduras-demo.com' });
  ok(r.status === 'success', 'a un correo con una vencida se le puede mandar otra');
  sql(`UPDATE doc_invitaciones SET estado = 'X' WHERE id = ${r.id}`);
  r = await post(TMZ, 'DOC_INVITACION_REENVIAR', 'tok-planta', { id: id4 });
  const k4b = claveDe(r.url);
  ok(r.status === 'success', 'la vencida se reenvía');
  r = await inv(k4b, 'DOC_INV_VER', {}, 'GET');
  ok(r.status === 'success', '…y vuelve a servir');

  // ── El correo no sale ──
  smtp.fallarAuth = true;
  r = await post(TMZ, 'DOC_INVITAR', 'tok-planta', { correo: 'ventas@grúas-demo.com'.replace('ú', 'u') });
  smtp.fallarAuth = false;
  ok(r.status === 'success' && r.enviado === false && /no salió/.test(r.message) && claveDe(r.url), 'si el correo no sale: queda lista con su enlace para mandarlo por otro medio («' + r.message.slice(0, 80) + '…»)');
  r = await get(TMZ, 'DOC_INVITACIONES', 'tok-planta');
  ok(r.invitaciones.find(x => x.correo === 'ventas@gruas-demo.com').envio === 'error', 'la lista dice que el correo no salió');

  // ── La bitácora del correo ──
  ok(+sql(`SELECT COUNT(*) FROM correos_envios WHERE tipo = 'invitacion'`) >= 7 && sql(`SELECT COUNT(*) FROM correos_envios WHERE resumen LIKE '%${k1}%' OR items LIKE '%${k1}%' OR asunto LIKE '%${k1}%'`) === '0',
     'cada envío queda en la bitácora como «invitacion» (sin la clave)');
  r = await get(TMZ, 'CORREOS_ENVIADOS', 'tok-admin');
  ok(r.envios.some(e => e.tipo === 'invitacion' && e.quien === 'ADMINISTRADOR DE PLANTA'), 'Administración ve los envíos en «Últimos envíos»');

  // ── El tope por hora ──
  const yo = sql(`SELECT usuario FROM usuarios WHERE usuario = 'planta'`);
  sql(`INSERT INTO correos_envios (cuando, usuario, usuario_nombre, rol, tipo, para, resultado) SELECT NOW(), '${yo}', 'X', 'PLANTA', 'invitacion', 'x@demo.com', 'enviado' FROM doc_tipos LIMIT 16`);
  sql(`INSERT INTO correos_envios (cuando, usuario, usuario_nombre, rol, tipo, para, resultado) SELECT NOW(), '${yo}', 'X', 'PLANTA', 'invitacion', 'x@demo.com', 'enviado' FROM doc_tipos LIMIT 16`);
  r = await post(TMZ, 'DOC_INVITAR', 'tok-planta', { correo: 'tope@demo.com' });
  ok(r.status === 'error' && /última hora/.test(r.message), 'el tope por hora: «' + r.message + '»');
  sql(`DELETE FROM correos_envios WHERE usuario_nombre = 'X'`);

  // ── La vista previa de los perfiles (TMZ): sólo ver ──
  r = await get(TMZ, 'DOC_INVITACIONES', 'tok-admin', {}, { 'X-Vista-Previa': 'rol:PLANTA' });
  ok(r.status === 'success' && r.invitaciones.length >= 5, 'la vista previa del administrador de la planta ve la lista');
  r = await post(TMZ, 'DOC_INVITAR', 'tok-admin', { correo: 'vp@demo.com' }, { 'X-Vista-Previa': 'rol:PLANTA' });
  ok(r.http === 403 && r.codigo === 'VISTA_PREVIA', 'pero no manda invitaciones');
} finally {
  await smtp.cerrar();
}
console.log(fallas ? `\n${fallas} FALLAS` : '\nTodo bien');
process.exit(fallas ? 1 : 0);
