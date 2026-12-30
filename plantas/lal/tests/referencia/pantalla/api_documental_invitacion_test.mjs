// LAS INVITACIONES DEL CONTROL DOCUMENTAL (api/Documental.php, cuidado 51). Pedidos del usuario (21/12/2026): «para generar las invitaciones
// para subir sus documentos. Necesito que en el perfil del gestor de planta se pueda hacer que ellos ingresen un correo y se envía la
// invitación» y «cuando se mande esa invitación a través del correo electrónico se debe enviar un usuario y una contraseña… generarse
// automáticamente, preferentemente utilizando para el usuario alguna parte de la empresa… La contraseña puede ser aleatoria». El administrador
// de la planta (PLANTA) y Administración AVBA escriben el nombre y el correo; la empresa queda dada de alta con su cuenta y le llegan (desde el
// correo del Sistema de Gestión: un servidor de correo de PRUEBA, smtp_falso.mjs) la dirección del portal, su usuario y su contraseña.
// Contra la planta LAL (plantas.sh). Empresas, RFC y correos inventados.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { smtpFalso } from './smtp_falso.mjs';
import listas from './lista_tipica.js';
const { listaTipica } = listas;

const LAL = 'http://localhost:8796/controlaccesos-lal/';
const PUERTO_SMTP = 2528, DE = 'certificaciones@avba.com.mx';
const CONFIG_GESTION = '/tmp/ca-plantas/config/config.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const root = q => execSync(`mysql -uroot -e "${q}"`);
const sql = (q, base = 'ca_prueba_lal') => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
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
const correoA = (para) => smtp.mensajes.filter(m => m.para.includes(para));
const esperar = ms => new Promise(r => setTimeout(r, ms));

const smtp = await smtpFalso({ puerto: PUERTO_SMTP });
try {
  // El correo de salida: el del «Sistema de Gestión», armado aquí igual que en el hosting (su config.php en la raíz del sitio y su tabla
  // avba_smtp_config)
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

  const entrar = (u, p) => post(LAL, 'LOGIN', '', { usuario: u, password: p });
  // ── Un enlace sin cuenta no existe; el menú del administrador de la planta ofrece invitar ──
  let r;
  for (const a of ['DOC_INV_VER', 'DOC_INV_ACEPTAR']) {
    r = await post(LAL, a, '', {}, { 'X-Invitacion': 'x'.repeat(32) });
    ok(r.http === 401, a + ' (el enlace sin cuenta de antes) ya no existe: pide sesión');
  }
  ok((await fetch(LAL + 'invitacion.html')).status === 404, 'ni su página');
  r = await get(LAL, 'SESION', 'tok-planta');
  ok(r.documental === true && r.documental_invita === true, 'LAL: la sesión del administrador de la planta dice que invita (su menú lo ofrece)');

  // ── Quién invita y lo que se pide ──
  const M = { correo: ' Contacto@Montajes-Demo.com ', empresa: 'Montajes Industriales del Norte, S.A. de C.V.', nota: 'Necesitamos sus documentos antes del lunes.' };
  r = await post(LAL, 'DOC_INVITAR', 'tok-planta', M);
  ok(r.codigo === 'SIN_LISTA' && sql('SELECT COUNT(*) FROM doc_empresas') === '0', 'sin documentos en la lista no se invita (SIN_LISTA: «' + r.message + '»)');
  await listaTipica(LAL);
  for (const [tok, quien] of [['tok-punto1', 'el guardia'], ['tok-cliente', 'el cliente'], ['tok-medico', 'el servicio médico'], ['tok-nomina', 'Nómina']]) {
    r = await post(LAL, 'DOC_INVITAR', tok, M);
    ok(r.http === 403, quien + ' no invita (403)');
  }
  r = await get(LAL, 'DOC_INVITAR', 'tok-planta', M);
  ok(r.http === 405, 'DOC_INVITAR sólo por POST');
  r = await post(LAL, 'DOC_INVITAR', 'tok-planta', { ...M, correo: 'no es un correo' });
  ok(r.status === 'error' && /correo válido/.test(r.message), 'un correo mal escrito no se acepta');
  r = await post(LAL, 'DOC_INVITAR', 'tok-planta', { correo: 'a@demo.com' });
  ok(r.status === 'error' && /nombre de la empresa/.test(r.message), 'sin el nombre tampoco: de ahí sale su usuario');

  // ── La invitación: la empresa, su cuenta y el correo ──
  smtp.vaciar();
  r = await post(LAL, 'DOC_INVITAR', 'tok-planta', M);
  const A = r;
  ok(r.status === 'success' && r.enviado === true && r.usuario === 'montajes' && /Se mandó la invitación a contacto@montajes-demo\.com con su usuario «montajes»/.test(r.message), 'invita: «' + r.message + '»');
  ok(/^[a-hj-km-np-z2-9]{4}-[a-hj-km-np-z2-9]{4}-[a-hj-km-np-z2-9]{4}$/.test(r.clave), 'la contraseña es al azar, en 3 grupos de 4 y sin letras que se confunden (i, l, o, 0, 1)');
  ok(r.url === 'http://localhost:8796/controlaccesos-lal/proveedor.html', 'con la dirección del portal de la planta');
  ok(sql(`SELECT nombre, correos, activo FROM doc_empresas WHERE id = ${r.empresa_id}`) === 'Montajes Industriales del Norte, S.A. de C.V.\tcontacto@montajes-demo.com\t1', 'la empresa queda dada de alta con ese correo para sus avisos');
  ok(sql(`SELECT u.rol FROM usuarios u JOIN doc_cuentas c ON c.usuario_id = u.id WHERE c.empresa_id = ${r.empresa_id}`) === 'PROVEEDOR', 'con su cuenta de proveedor');
  await esperar(200);
  let m = correoA('contacto@montajes-demo.com');
  ok(m.length === 1 && m[0].de === DE && /acceso/.test(m[0].asunto) && /La Laguna/.test(m[0].asunto), 'le llegó un correo desde ' + DE + ': «' + m[0].asunto + '»');
  ok([m[0].html, m[0].texto].every(t => t.includes(A.url) && t.includes('montajes') && t.includes(A.clave)), 'con la dirección, su usuario y su contraseña (en el correo y en su versión de texto)');
  ok(/Entrar al portal/.test(m[0].html) && /ADMINISTRADOR DE PLANTA/.test(m[0].html) && /Necesitamos sus documentos antes del lunes/.test(m[0].html) && !m[0].asunto.includes(A.clave), 'dice quién invita, su mensaje y trae el botón; la contraseña no va en el asunto');
  ok(/Opinión de cumplimiento del SAT/.test(m[0].html) && /Identificación oficial \(INE\)/.test(m[0].html) && /sólo para: trabajos en altura/.test(m[0].html) && /descargar el QR de cada quien/.test(m[0].html) && !/enseña en la caseta su INE|pasaporte/.test(m[0].html), 'y lo que se pide; entran con el QR de cada quien');
  // (cuidado 74) Con lo del personal extranjero en la lista: va aparte, y dice cómo se marca. Si no, todas creerían que hay que comprarle una póliza a su gente de México
  const de = []; for (const t of [{ ambito: 'P', nombre: 'Pasaporte o visa', vigencia: 'V', quien: 'X' }, { ambito: 'P', nombre: 'Póliza de seguro', vigencia: 'V', quien: 'X' }, { ambito: 'E', nombre: 'SUA', vigencia: 'D', dias: 45, lista: 'S', quien: 'N' }]) de.push((await post(LAL, 'DOC_TIPO_GUARDAR', 'tok-admin', { ...t, aunque: 1 })).id);
  r = await post(LAL, 'DOC_INVITAR', 'tok-planta', { empresa: 'Turbinas Demo', correo: 'contacto@turbinas-demo.com' }); await esperar(200); const mx = (correoA('contacto@turbinas-demo.com')[0] || {}).html || '', plano = mx.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  ok(/¿Alguien es extranjero ?\? Márcale la casilla «Es personal extranjero»: se le pide «Pasaporte o visa» y «Póliza de seguro» en lugar de «Identificación oficial \(INE\)», «Alta en el IMSS»/.test(plano), 'con personal extranjero, el correo explica la casilla');
  ok(/De cada persona:.*Identificación oficial \(INE\) \(al personal extranjero no\).*Sólo de tu personal extranjero: Pasaporte o visa Póliza de seguro/.test(plano) && (plano.match(/Póliza de seguro /g) || []).length === 1 && /SUA \(con el nombre de cada persona que registres; al personal extranjero no se le busca ahí\)/.test(plano), 'y lo suyo va en su propia lista');
  ok(!/gemini|google|inteligencia artificial/i.test(mx), 'sin decir con qué se lee'); sql(`UPDATE doc_tipos SET activo = 0 WHERE id IN (${de.join(',')})`); smtp.vaciar();
  const volcado = execSync('mysqldump --skip-extended-insert -uprueba -pprueba -h127.0.0.1 ca_prueba_lal').toString();
  ok(!volcado.includes(A.clave), 'la contraseña no queda escrita en ninguna tabla de la base');

  // ── El usuario sale del nombre, sin repetirse ──
  const nombres = [['Montajes del Golfo SA de CV', 'montajes.golfo'], ['Grupo Andamios y Estructuras S. de R.L.', 'andamios'], ['La Peña Ñandú', 'pena'], ['Soluciones 3M Demo', 'soluciones'], ['R y S', 'rys'], ['Planta Demo', 'planta.demo']];
  for (const [n, u] of nombres) {
    r = await post(LAL, 'DOC_INVITAR', 'tok-planta', { correo: 'c' + Math.random().toString(36).slice(2, 8) + '@demo.com', empresa: n });
    ok(r.status === 'success' && r.usuario === u, '«' + n + '» → «' + r.usuario + '»');
  }

  // ── Una que ya está ──
  r = await post(LAL, 'DOC_INVITAR', 'tok-planta', { correo: 'otro@demo.com', empresa: 'MONTAJES INDUSTRIALES DEL NORTE SA DE CV' });
  ok(r.codigo === 'YA_EMPRESA' && r.empresa_id === A.empresa_id, 'el nombre de una que ya está: YA_EMPRESA con su id');
  r = await post(LAL, 'DOC_INVITAR', 'tok-planta', { correo: 'contacto@montajes-demo.com', empresa: 'Otra Razón Demo' });
  ok(r.codigo === 'YA_CORREO', 'el correo de otra empresa: pregunta antes («' + r.message + '»)');
  r = await post(LAL, 'DOC_INVITAR', 'tok-planta', { correo: 'contacto@montajes-demo.com', empresa: 'Otra Razón Demo', aunque: 1 });
  ok(r.status === 'success' && r.usuario === 'otra', 'y con «aunque» la da de alta');

  // ── Entra, y su portal le pide cambiar la contraseña del correo ──
  r = await get(LAL, 'DOC_INVITACIONES', 'tok-planta');
  let i1 = r.invitaciones.find(x => x.id === A.id);
  ok(i1.estado === 'pendiente' && i1.cuenta === 'montajes' && i1.envio === 'enviado' && i1.por === 'ADMINISTRADOR DE PLANTA' && !r.crudo.includes(A.clave), 'la lista: todavía no entra, su usuario y quién la mandó (sin la contraseña)');
  let L = await entrar('montajes', A.clave);
  ok(L.status === 'success' && L.rol === 'PROVEEDOR', 'entra con lo que le llegó');
  r = await get(LAL, 'DOC_MIO', L.token);
  ok(r.clave_inicial === true && r.usuario === 'montajes' && !('nota' in r.empresa), 'su portal sabe que sigue con la contraseña del correo');
  r = await get(LAL, 'DOC_INVITACIONES', 'tok-planta');
  i1 = r.invitaciones.find(x => x.id === A.id);
  ok(i1.estado === 'aceptada' && i1.entro !== '' && i1.registrada.documentos.total === 8, 'la lista ya dice que entró y cómo va');
  r = await post(LAL, 'CAMBIAR_MI_CONTRASENA', L.token, { actual: A.clave, nueva: 'MontajesNorte26' }); ok(r.status === 'error' && /adivina/.test(r.message), 'una con el nombre de su empresa y un número no pasa');
  r = await post(LAL, 'CAMBIAR_MI_CONTRASENA', L.token, { actual: A.clave, nueva: 'Andamio-Azul-26' });
  L = await entrar('montajes', 'Andamio-Azul-26');
  r = await get(LAL, 'DOC_MIO', L.token);
  ok(r.clave_inicial === false, 'al cambiarla, ya no se la pide');

  // ── Completa los datos de su empresa ──
  r = await post(LAL, 'DOC_MI_EMPRESA', L.token, { rfc: 'ABC', correos: 'contacto@montajes-demo.com' });
  ok(r.status === 'error' && /formato de un RFC/.test(r.message), 'un RFC mal escrito no');
  r = await post(LAL, 'DOC_MI_EMPRESA', L.token, { rfc: 'min010203ab1', correos: '' });
  ok(r.status === 'error' && /al menos un correo/.test(r.message), 'sin correo para los avisos tampoco');
  r = await post(LAL, 'DOC_MI_EMPRESA', L.token, { rfc: 'min010203ab1', contacto: 'Laura Demo', telefono: '8180000000', correos: 'contacto@montajes-demo.com; rh@montajes-demo.com', nombre: 'Otro Nombre', id: 2, activo: 0 });
  ok(r.status === 'success' && sql(`SELECT nombre, rfc, contacto, correos, activo FROM doc_empresas WHERE id = ${A.empresa_id}`) === 'Montajes Industriales del Norte, S.A. de C.V.\tMIN010203AB1\tLaura Demo\tcontacto@montajes-demo.com, rh@montajes-demo.com\t1', 'guarda su RFC, contacto, teléfono y correos (no su nombre ni otra empresa)');
  r = await post(LAL, 'DOC_MI_EMPRESA', 'tok-planta', { rfc: 'MIN010203AB1' });
  ok(r.http === 403 || r.status === 'error', 'es sólo de la empresa');

  // ── Mandarlo otra vez ──
  r = await post(LAL, 'DOC_INVITAR', 'tok-planta', { empresa_id: A.empresa_id, correo: 'rh@montajes-demo.com' });
  ok(r.codigo === 'YA_ENTRO' && (await entrar('montajes', 'Andamio-Azul-26')).status === 'success', 'a la que ya entró, pregunta antes de cambiarle la contraseña («' + r.message.slice(0, 90) + '…»)');
  smtp.vaciar();
  r = await post(LAL, 'DOC_INVITAR', 'tok-planta', { empresa_id: A.empresa_id, correo: 'rh@montajes-demo.com', aunque: 1 });
  await esperar(200);
  m = correoA('rh@montajes-demo.com'); if (!m.length) console.log(JSON.stringify(r), smtp.mensajes.map(x => x.para));
  ok(r.status === 'success' && r.usuario === 'montajes' && r.clave !== A.clave && /contraseña nueva/i.test(m[0].asunto) && !/Lo que se pide/.test(m[0].html), 'con «aunque», le llega una contraseña nueva («' + m[0].asunto + '»)');
  ok((await entrar('montajes', 'Andamio-Azul-26')).status === 'error' && (await get(LAL, 'DOC_MIO', L.token)).http === 401 && (await entrar('montajes', r.clave)).status === 'success', 'la que usaba deja de servir, se cierran sus sesiones y entra con la nueva');
  r = await post(LAL, 'DOC_INVITAR', 'tok-planta', { correo: 'compras@golfo-demo.com', empresa: 'Pailería del Golfo' });
  const G = r;
  r = await post(LAL, 'DOC_INVITACION_REENVIAR', 'tok-planta', { id: G.id });
  ok(r.status === 'success' && r.usuario === G.usuario && r.clave !== G.clave && (await entrar(G.usuario, G.clave)).status === 'error', '«Mandar otra vez»: el mismo usuario con otra contraseña; la anterior ya no sirve');
  const G2 = r;
  r = await get(LAL, 'DOC_INVITACIONES', 'tok-planta');
  ok(r.invitaciones.filter(x => x.empresa === 'Pailería del Golfo').length === 1 && r.totales.canceladas === 0, 'en la lista sale una sola vez');

  // ── Cancelar ──
  r = await post(LAL, 'DOC_INVITACION_CANCELAR', 'tok-planta', { id: G2.id });
  ok(r.status === 'success' && (await entrar(G.usuario, G2.clave)).status === 'error' && sql(`SELECT activo FROM doc_empresas WHERE id = ${G.empresa_id}`) === '0', 'se cancela: su usuario ya no entra y la empresa, que no tenía nada, queda desactivada');
  r = await post(LAL, 'DOC_INVITACION_REENVIAR', 'tok-planta', { id: G2.id });
  ok(r.status === 'error' && /canceló/.test(r.message), 'una cancelada no se reenvía');
  r = await get(LAL, 'DOC_INVITACIONES', 'tok-planta');
  i1 = r.invitaciones.find(x => x.registrada && x.registrada.id === A.empresa_id);
  r = await post(LAL, 'DOC_INVITACION_CANCELAR', 'tok-planta', { id: i1.id });
  ok(r.status === 'error' && /ya entró al portal/.test(r.message), 'la que ya entró no se cancela (se desactiva en su ficha)');

  // ── El correo no sale ──
  smtp.fallarAuth = true;
  r = await post(LAL, 'DOC_INVITAR', 'tok-planta', { correo: 'ventas@gruas-demo.com', empresa: 'Grúas Demo' });
  smtp.fallarAuth = false;
  ok(r.status === 'success' && r.enviado === false && r.usuario === 'gruas' && (await entrar('gruas', r.clave)).status === 'success', 'si el correo no sale, el acceso queda listo para mandarlo por otro medio («' + r.message.slice(0, 80) + '…»)');

  // ── La bitácora y el tope ──
  ok(+sql(`SELECT COUNT(*) FROM correos_envios WHERE tipo = 'invitacion'`) >= 12, 'cada envío queda en la bitácora como «invitacion»');
  r = await get(LAL, 'CORREOS_ENVIADOS', 'tok-admin');
  ok(r.envios.some(e => e.tipo === 'invitacion' && e.quien === 'ADMINISTRADOR DE PLANTA') && !r.crudo.includes(A.clave), 'Administración ve los envíos, sin la contraseña');
  for (let i = 0; i < 4; i++) sql(`INSERT INTO correos_envios (cuando, usuario, usuario_nombre, rol, tipo, para, resultado) SELECT NOW(), 'planta', 'X', 'PLANTA', 'invitacion', 'x@demo.com', 'enviado' FROM doc_tipos LIMIT 16`);
  r = await post(LAL, 'DOC_INVITAR', 'tok-planta', { correo: 'tope@demo.com', empresa: 'Tope Demo' });
  ok(r.status === 'error' && /última hora/.test(r.message) && sql(`SELECT COUNT(*) FROM doc_empresas WHERE nombre = 'Tope Demo'`) === '0', 'el tope por hora: «' + r.message + '»');

  // ── La vista previa de los perfiles (LAL): sólo ver ──
  r = await get(LAL, 'DOC_INVITACIONES', 'tok-admin', {}, { 'X-Vista-Previa': 'rol:PLANTA' });
  ok(r.status === 'success' && r.invitaciones.length >= 5, 'la vista previa del administrador de la planta ve la lista');
  r = await post(LAL, 'DOC_INVITAR', 'tok-admin', { correo: 'vp@demo.com', empresa: 'VP Demo' }, { 'X-Vista-Previa': 'rol:PLANTA' });
  ok(r.http === 403 && r.codigo === 'VISTA_PREVIA', 'pero no manda invitaciones');
} finally {
  await smtp.cerrar();
}
console.log(fallas ? `\n${fallas} FALLAS` : '\nTodo bien');
process.exit(fallas ? 1 : 0);
