// API: el perfil «Permisos de dispositivos electrónicos» (DISPOSITIVOS; cuidado 47). Pedido del usuario: «Necesito crear otro tipo de
// usuario para ATC. Esta persona solo podrá dar de alta o de baja dispositivos electrónicos. Realizar una búsqueda. Y de ahí asignar los
// permisos o quitarlos… CDU verifica y si no hay que implementarlo». Se revisa: su cuenta; busca a la persona por su nombre o su carnet,
// le da permisos de celular, computadora o tablet, radio u otro dispositivo electrónico, se los quita (cualquiera, no sólo los suyos) y ve
// sus fotos; la caseta los recibe. Ni herramientas, ni mochilas, ni a quien no está en la base (los IDs los pone AVBA), ni vigencias, ni
// nada más: todas las demás acciones de api/index.php le responden 403 y descargar.php sólo le da las fotos de los permisos. El auxiliar no
// quita los que dio esta cuenta ni ve las fotos. La vista previa de Administración, sólo para ver. Desactivada, ya no entra. Contra la
// planta CDU (tests/referencia/plantas.sh). Personas y equipos inventados.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
const RAIZ = 'http://localhost:8796/controlaccesos-cdu/';
const CDU = RAIZ + 'api/index.php', DESC = RAIZ + 'descargar.php';
const PASS = 'clave-dispositivos-1';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const get = async (api, accion, tok, q = {}, h = {}) => {
  const r = await fetch(api + '?' + new URLSearchParams({ ...q, action: accion }), { headers: { Authorization: 'Bearer ' + tok, ...h } });
  return Object.assign(await r.json().catch(() => ({})), { http: r.status });
};
const post = async (api, accion, tok, payload = {}, h = {}) => {
  const r = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}), ...h }, body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json().catch(() => ({})), { http: r.status });
};
const sql = (base, q) => execSync(`mysql --default-character-set=utf8mb4 -N -B ${base} -e ${JSON.stringify(q)}`).toString().trim();
const JPG = Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACv/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AN//Z', 'base64');
const permiso = async (api, tok, campos, fotos = {}, h = {}) => {
  const f = new FormData();
  f.append('action', 'PERMISO_AGREGAR');
  for (const [k, v] of Object.entries(campos)) f.append(k, v);
  for (const k of Object.keys(fotos)) f.append(k, new Blob([JPG], { type: 'image/jpeg' }), k + '.jpg');
  const x = await fetch(api, { method: 'POST', headers: { Authorization: 'Bearer ' + tok, ...h }, body: f });
  return Object.assign(await x.json().catch(() => ({})), { http: x.status });
};
const bajar = async (tok, q) => {
  const x = await fetch(DESC + '?tipo=' + q + '&token=' + encodeURIComponent(tok)), tipo = x.headers.get('content-type') || '';
  return { http: x.status, imagen: /^image\//.test(tipo), texto: /^image\//.test(tipo) ? '' : await x.text() };
};
const activo = id => sql('ca_prueba_cdu', `SELECT CONCAT_WS('|', activo, quitado_por) FROM personal_permisos WHERE id=${+id}`);
const guardados = uid => +sql('ca_prueba_cdu', `SELECT COUNT(*) FROM personal_permisos WHERE uid LIKE '${uid}'`);
// Las vigencias, contadas desde hoy (una sola vez: que no cambien si la prueba pasa la medianoche)
const [EN_UN_MES, EN_SEIS_MESES, EN_UN_ANO] = [30, 180, 365].map(n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10));
const MSG403 = 'Esta cuenta sólo da y quita permisos de dispositivos electrónicos.';

// ══ Su cuenta ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
let r = await get(CDU, 'CUENTAS_LISTAR', 'tok-admin');
ok(r.status === 'success' && (r.perfiles_planta || []).includes('AUXILIAR') && !r.perfiles_planta.includes('DISPOSITIVOS'), 'CDU: el perfil es general (la lista fija de Cuentas): no va entre los que sólo tiene esta planta (' + (r.perfiles_planta || []).join(', ') + ')');
r = await post(CDU, 'CUENTA_CREAR', 'tok-admin', { usuario: 'disp.cdu', nombre: 'DIEGO PERMISOS DE PRUEBA', rol: 'DISPOSITIVOS', password: PASS });
ok(r.status === 'success', 'CDU: también existe: Administración crea la cuenta: ' + r.message);
r = await post(CDU, 'CUENTA_CREAR', 'tok-planta', { usuario: 'disp.otra', nombre: 'OTRA', rol: 'DISPOSITIVOS', password: PASS });
ok(r.http === 403 && sql('ca_prueba_cdu', "SELECT COUNT(*) FROM usuarios WHERE usuario='disp.otra'") === '0', 'CDU: el administrador de la planta no crea cuentas (403)');
r = await get(CDU, 'CUENTAS_LISTAR', 'tok-admin');
const cta = (r.cuentas || []).find(c => c.usuario === 'disp.cdu');
ok(cta && cta.rol === 'DISPOSITIVOS' && cta.activo && r.roles[cta.rol] === 'Permisos de dispositivos electrónicos', 'CDU: la cuenta sale en Cuentas con su perfil');
r = await post(CDU, 'LOGIN', '', { usuario: 'disp.cdu', password: PASS });
ok(r.status === 'success' && r.rol === 'DISPOSITIVOS' && !r.llave_envio, 'CDU: inicia sesión, sin llave de subida');
const TC = r.token;
r = await get(CDU, 'SESION', TC);
ok(r.status === 'success' && r.rol === 'DISPOSITIVOS' && r.nombre_rol === 'Permisos de dispositivos electrónicos' && !('base_personal' in r) && !r.vista_perfiles && !r.carga,
   'CDU: SESION dice su perfil («Permisos de dispositivos electrónicos») y no cuántas personas hay en la base, ni le ofrece ver otros perfiles ni la carga del auxiliar');

// ══ La base (Administración) y unos permisos de otras cuentas ═════════════════════════════════════════════════════════════
await post(CDU, 'PADRON_GUARDAR', 'tok-admin', { codigo: '00001', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'MONTAJES DEL GOLFO', cargo: 'SOLDADOR' });
await post(CDU, 'PADRON_GUARDAR', 'tok-admin', { codigo: '00002', nombre: 'JOEL ARMANDO CASTRO PEÑA', empresa: 'MONTAJES DEL GOLFO', cargo: 'AYUDANTE' });
await post(CDU, 'PADRON_GUARDAR', 'tok-admin', { codigo: '01000', nombre: 'NORMA ISELA TREVIÑO GARZA', empresa: 'MONTAJES DEL GOLFO', cargo: 'PINTORA' });
r = await post(CDU, 'PADRON_GUARDAR', 'tok-admin', { nombre: 'LUCIA FERNANDA OCHOA MIRELES', empresa: 'SERVICIOS INDUSTRIALES DEL NORTE', cargo: 'AYUDANTE' });
ok(r.status === 'success' && r.codigo === '10001' && sql('ca_prueba_cdu', 'SELECT COUNT(*) FROM personal') === '4', 'CDU: cuatro personas en la base; la que no trae carnet, con el ID que le pone el sistema (' + r.codigo + ')');
const adm1 = (await post(CDU, 'PERMISO_AGREGAR', 'tok-admin', { codigo: '00001', tipos: 'CELULAR', detalle: 'SAMSUNG A15 NEGRO', vigencia: EN_UN_ANO })).id;
const adm2 = (await post(CDU, 'PERMISO_AGREGAR', 'tok-admin', { codigo: '00001', tipos: 'HERRAMIENTA', detalle: 'MANGUERA HIDRAULICA 3 M' })).id;
const adm3 = (await post(CDU, 'PERMISO_AGREGAR', 'tok-admin', { codigo: '00001', tipos: 'OTRO', detalle: 'PINZAS DE PRESION' })).id;
const adm4 = (await post(CDU, 'PERMISO_AGREGAR', 'tok-admin', { codigo: '00001', tipos: 'OTRO', detalle: 'CAMARA GOPRO HERO 11' })).id;
ok(adm1 && adm2 && adm3 && adm4, 'CDU: Administración da 4 permisos: un celular, una herramienta y dos «Otro» (unas pinzas y una cámara)');
const guaC = (await permiso(CDU, 'tok-punto1', { codigo: '00001', tipos: 'RADIO', detalle: 'RADIO KENWOOD', uid: 'gua-cdu-radio' }, { foto: 1 })).id;
const mochC = (await permiso(CDU, 'tok-punto1', { codigo: '00001', tipos: 'MOCHILA', detalle: 'MOCHILA ROJA', uid: 'gua-cdu-moch' }, { foto: 1 })).id;
ok(guaC && mochC, 'CDU: el guardia da un radio y una mochila');
await post(CDU, 'CUENTA_CREAR', 'tok-admin', { usuario: 'aux.disp', nombre: 'MARIELA AUXILIAR DE PRUEBA', rol: 'AUXILIAR', password: PASS });
const TA = (await post(CDU, 'LOGIN', '', { usuario: 'aux.disp', password: PASS })).token;
const auxC = (await permiso(CDU, TA, { codigo: '00001', tipos: 'OTRO', detalle: 'EQUIPO FLUKE 87V', uid: 'aux-cdu-otro' })).id;
ok(auxC, 'CDU: el auxiliar da un «Otro dispositivo electrónico» que no dice qué es (EQUIPO FLUKE 87V)');
const v0 = (await get(CDU, 'PADRON_CAJA', 'tok-punto2')).version;                       // la copia que ya tiene una tableta de la caseta

// ══ Buscar ════════════════════════════════════════════════════════════════════════════════════════════════════════════════
r = await get(CDU, 'PERMISOS_PERSONA', TC);
ok(r.status === 'success' && Object.keys(r.tipos || {}).join() === 'CELULAR,COMPUTADORA,RADIO,OTRO' && r.carnet === true && r.quita_todos === true && r.ve_fotos === true && r.fuera_base_ok === false && !r.persona && !r.personas,
   'CDU: sólo los tipos electrónicos (la mochila no), con carnet, quita cualquiera, ve las fotos y NO da a quien no está en la base (los IDs los pone AVBA)');
r = await get(CDU, 'PERMISOS_PERSONA', TC, { q: 'castro' });
ok(r.status === 'success' && (r.personas || []).length === 1 && r.personas[0].codigo === 'AVBA-0002' && /MONTAJES/.test(r.personas[0].empresa), 'CDU: busca por el nombre: ' + JSON.stringify(r.personas));
const porNumero = [];
for (const q of ['1', '0001', 'AVBA-0001', 'avba 0001']) porNumero.push(((await get(CDU, 'PERMISOS_PERSONA', TC, { q })).personas || []).map(p => p.codigo).join());
ok(porNumero.every(x => x === 'AVBA-0001,10001,AVBA-1000'), 'CDU: por el número del carnet («1», «0001», «AVBA-0001»): el AVBA-0001 primero (también salen el 10001 y el AVBA-1000, que lo contienen)' + (new Set(porNumero).size > 1 ? ': ' + porNumero.join(' / ') : ''));
r = await get(CDU, 'PERMISOS_PERSONA', TC, { codigo: 'AVBA-0001' });
const abre = [];
for (const codigo of ['1', '0001', '00001', 'AVBA-0001']) { const x = await get(CDU, 'PERMISOS_PERSONA', TC, { codigo }); abre.push([x.persona && x.persona.codigo, x.persona && x.persona.carnet, (x.permisos || []).length].join('|')); }
ok(r.status === 'success' && r.persona && r.persona.nombre === 'RAMIRO ESTEBAN VILLARREAL DUARTE' && r.persona.cargo === 'SOLDADOR' && !r.fuera_base && abre.every(x => x === '00001|AVBA-0001|7'),
   'CDU: abre a la persona por su carnet, con o sin sus letras y sus ceros, con sus 7 permisos vigentes (de todos los tipos): ' + [...new Set(abre)].join(' / '));
const pc = Object.fromEntries((r.permisos || []).map(x => [x.id, x]));
ok(pc[guaC] && pc[guaC].puede_quitar === true && pc[mochC] && pc[mochC].puede_quitar === false, 'CDU: puede quitar el radio que dio el guardia; la mochila, no');
ok([adm1, adm4, auxC].every(i => pc[i] && pc[i].puede_quitar === true) && [adm2, adm3].every(i => pc[i] && pc[i].puede_quitar === false) && (r.permisos || []).every(x => x.puede_vigencia === false),
   'CDU: también el celular y el «Otro» que es una cámara (de Administración) y el «Otro» que dio el auxiliar (él sólo da electrónicos); la herramienta y el «Otro» que no se sabe qué es (unas pinzas), no; la vigencia, ninguno');
r = await get(CDU, 'PERMISOS_PERSONA', TC, { codigo: '10001' });
ok(r.status === 'success' && r.persona && r.persona.carnet === '10001' && r.persona.nombre === 'LUCIA FERNANDA OCHOA MIRELES' && (r.permisos || []).length === 0, 'CDU: a quien no trae carnet, por el ID que le puso el sistema (10001)');
r = await get(CDU, 'PERMISOS_PERSONA', TC, { codigo: 'AVBA-0999' });
ok(r.status === 'error' && r.codigo === 'NO_BASE' && /El carnet AVBA-0999 no está en la base del personal/.test(r.message || '') && !r.fuera_base && !r.permisos, 'CDU: un carnet que no está en la base: ' + r.message);
r = await get(CDU, 'PERMISOS_PERSONA', TC, { codigo: 'ABC' });
ok(r.status === 'error' && /^Escribe el número del carnet o el nombre de la persona/.test(r.message || ''), 'CDU: algo que no es un carnet, no: ' + r.message);
r = await get(CDU, 'PERMISOS_PERSONA', TC, { codigo: '00000' });
ok(r.status === 'error' && !r.persona && !r.fuera_base, 'CDU: el carnet 00000, no: ' + r.message);

// ══ Dar ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
r = await permiso(CDU, TC, { codigo: 'AVBA-0002', tipos: 'CELULAR', detalle: 'MOTOROLA G84 IMEI 351111222233334', uid: 'dsp-cdu-cel' }, { foto_equipo: 1 });
ok(r.status === 'success' && sql('ca_prueba_cdu', "SELECT CONCAT_WS('|', clave, origen, usuario) FROM personal_permisos WHERE uid='dsp-cdu-cel'") === '2|dispositivos|disp.cdu',
   'CDU: da un permiso de celular por el carnet (AVBA-0002): ' + r.message);
r = await permiso(CDU, TC, { codigo: 'AVBA-0001', tipos: 'COMPUTADORA', detalle: 'LAPTOP DELL LATITUDE 5420 SERIE 7XK2Q53', vigencia: EN_SEIS_MESES, uid: 'dsp-cdu-lap' }, { foto_equipo: 1, foto: 1 });
const idLap = r.id;
ok(r.status === 'success' && sql('ca_prueba_cdu', "SELECT CONCAT_WS('|', clave, tipos, origen, usuario, usuario_nombre, vigencia, foto <> '') FROM personal_permisos WHERE uid='dsp-cdu-lap'") ===
   `1|COMPUTADORA|dispositivos|disp.cdu|DIEGO PERMISOS DE PRUEBA|${EN_SEIS_MESES}|1` &&
   sql('ca_prueba_cdu', "SELECT COUNT(*) FROM personal_permisos_fotos f JOIN personal_permisos p ON p.id = f.permiso_id WHERE p.uid='dsp-cdu-lap' AND f.clase='E'") === '1',
   'CDU: da uno de computadora con sus dos fotos y su vigencia (queda con su nombre, origen «dispositivos»): ' + r.message);
r = await permiso(CDU, TC, { codigo: 'AVBA-0001', tipos: 'COMPUTADORA', detalle: 'LAPTOP DELL', uid: 'dsp-cdu-lap' });
ok(r.status === 'success' && r.duplicado && r.id === idLap && guardados('dsp-cdu-lap') === 1, 'CDU: el mismo envío otra vez no lo repite');
r = await permiso(CDU, TC, { codigo: 'AVBA-0001', tipos: 'OTRO', detalle: 'BOCINA BLUETOOTH JBL FLIP 6', uid: 'dsp-cdu-otro' });
ok(r.status === 'success' && guardados('dsp-cdu-otro') === 1, 'CDU: «Otro» con un dispositivo electrónico (una bocina), sí');
const idBoc = r.id;
r = await permiso(CDU, TC, { codigo: '10001', tipos: 'CELULAR', detalle: 'IPHONE 13 IMEI 359876543210987', uid: 'dsp-cdu-10001' });
ok(r.status === 'success' && sql('ca_prueba_cdu', "SELECT CONCAT_WS('|', clave, origen) FROM personal_permisos WHERE uid='dsp-cdu-10001'") === '10001|dispositivos', 'CDU: también a quien no trae carnet, con el ID que le puso el sistema: ' + r.message);
r = await permiso(CDU, TC, { codigo: 'AVBA-0999', tipos: 'CELULAR', detalle: 'IPHONE 15', uid: 'dsp-cdu-0999' });
ok(r.status === 'error' && /no está en la base del personal: búscalo por su carnet o su nombre/.test(r.message || '') && guardados('dsp-cdu-0999') === 0, 'CDU: a un carnet que no está en la base no le da un permiso: ' + r.message);
const fuera = [];
for (const codigo of ['999', '00999', '99998', 'X12', '00000']) { const x = await permiso(CDU, TC, { codigo, tipos: 'CELULAR', detalle: 'IPHONE 15', uid: 'dsp-fuera-' + codigo }); if (x.status !== 'error' || !/no está en la base del personal/.test(x.message || '')) fuera.push(codigo); }
ok(!fuera.length && guardados('dsp-fuera-%') === 0, 'CDU: tampoco a un número suelto que no está en la base (999, 00999, 99998, 00000) ni a uno con letras (X12): nada se guarda' + (fuera.length ? ' — se guardó: ' + fuera.join(', ') : ''));
r = await permiso(CDU, TC, { codigo: 'AVBA-0002', tipos: 'MOCHILA', detalle: 'MOCHILA NEGRA', uid: 'dsp-cdu-moch' });
ok(r.status === 'error' && r.codigo === 'SOLO_ELECTRONICOS' && /y los de mochila/.test(r.message || ''), 'CDU: la mochila no: ' + r.message);
const NO = [[{ tipos: 'HERRAMIENTA', detalle: 'TALADRO DEWALT' }, 'herramienta'], [{ tipos: 'CELULAR,HERRAMIENTA', detalle: 'CELULAR Y PINZAS' }, 'celular junto con herramienta'],
            [{ tipos: 'CELULAR,MOCHILA', detalle: 'CELULAR Y MOCHILA' }, 'celular junto con mochila'], [{ tipos: 'OTRO', detalle: 'MANGUERA HIDRAULICA 3 M' }, '«Otro» que es material'],
            [{ tipos: 'OTRO', detalle: 'TALADRO MAKITA' }, '«Otro» que es herramienta'], [{ tipos: 'OTRO', detalle: 'MOCHILA NEGRA' }, '«Otro» que es una mochila']];
// …también en plural o con otro nombre (antes, «PINZAS» o «DESARMADOR» pasaban como «otro dispositivo electrónico»)
for (const d of ['PINZAS DE PRESION', '2 TALADROS', 'DESARMADORES', 'MARTILLO Y CINCEL', 'LLAVES ESPAÑOLAS', 'ESMERILADORA BOSCH']) NO.push([{ tipos: 'OTRO', detalle: d }, '«' + d + '»']);
const malos = [];
for (const [c, que] of NO) {
  const x = await permiso(CDU, TC, { codigo: 'AVBA-0001', uid: 'dsp-no-' + Math.random().toString(36).slice(2, 10), ...c });
  if (x.status !== 'error' || x.codigo !== 'SOLO_ELECTRONICOS') malos.push(que + ':' + (x.codigo || x.status));
}
ok(!malos.length && guardados('dsp-no-%') === 0 && guardados('dsp-cdu-moch') === 0,
   'CDU: herramienta, celular junto con herramienta o mochila y un «Otro» que es material, herramienta o mochila, no (SOLO_ELECTRONICOS): nada se guarda' + (malos.length ? ': ' + malos.join(', ') : ''));
let nox = await permiso(CDU, TC, { codigo: 'AVBA-0001', tipos: 'HERRAMIENTA', detalle: 'X', uid: 'dsp-no-msg1' });
ok(/^Esta cuenta sólo da permisos de dispositivos electrónicos.* Los de herramienta o material y los de mochila los da la caseta o el administrador de la planta\.$/.test(nox.message || ''), 'CDU: …y dice por qué y quién los da: ' + nox.message);
nox = await permiso(CDU, TC, { codigo: 'AVBA-0001', tipos: 'OTRO', detalle: 'TALADRO MAKITA', uid: 'dsp-no-msg2' });
ok(/«TALADRO MAKITA» parece herramienta, material o una mochila: esta cuenta sólo da permisos de dispositivos electrónicos/.test(nox.message || ''), 'CDU: «Otro» que es herramienta: ' + nox.message);
const vDar = (await get(CDU, 'PADRON_CAJA', 'tok-punto2', { version: v0 })).version;          // …y la de después de dar, antes de quitar ninguno

// ══ Quitar: cualquier permiso de un dispositivo electrónico, lo haya dado quien lo haya dado; los demás no ════════════════
r = await post(CDU, 'PERMISO_QUITAR', TC, { id: adm1 });
ok(r.status === 'success' && activo(adm1) === '0|DIEGO PERMISOS DE PRUEBA', 'CDU: quita el celular que dio Administración (queda en el historial con su nombre): ' + r.message);
r = await post(CDU, 'PERMISO_QUITAR', TC, { id: guaC });
ok(r.status === 'success' && activo(guaC) === '0|DIEGO PERMISOS DE PRUEBA', 'CDU: quita el radio del guardia');
r = await post(CDU, 'PERMISO_QUITAR', TC, { id: adm4 });
ok(r.status === 'success' && activo(adm4) === '0|DIEGO PERMISOS DE PRUEBA', 'CDU: el «Otro» que es una cámara, sí');
r = await post(CDU, 'PERMISO_QUITAR', TC, { id: auxC });
ok(r.status === 'success' && activo(auxC) === '0|DIEGO PERMISOS DE PRUEBA', 'CDU: y el «Otro» que dio el auxiliar');
r = await post(CDU, 'PERMISO_QUITAR', TC, { id: mochC });
ok(r.status === 'error' && /y los de mochila los quita la caseta/.test(r.message || '') && activo(mochC) === '1|', 'CDU: la mochila no: ' + r.message);
r = await post(CDU, 'PERMISO_QUITAR', TC, { id: adm2 });
ok(r.status === 'error' && /^Esta cuenta sólo quita permisos de dispositivos electrónicos/.test(r.message || '') && activo(adm2) === '1|', 'CDU: la herramienta no (dice por qué): ' + r.message);
r = await post(CDU, 'PERMISO_QUITAR', TC, { id: adm3 });
ok(r.status === 'error' && activo(adm3) === '1|', 'CDU: el «Otro» que no se sabe qué es (unas pinzas) tampoco');
r = await post(CDU, 'PERMISO_VIGENCIA', TC, { id: idLap, vigencia: EN_UN_MES });
ok(r.http === 403 && r.message === MSG403 && sql('ca_prueba_cdu', `SELECT vigencia FROM personal_permisos WHERE id=${idLap}`) === EN_SEIS_MESES, 'CDU: cambiar la vigencia, no (403)');
r = await get(CDU, 'PERMISO_QUITAR', TC, { id: idLap });
const enlaceDar = await get(CDU, 'PERMISO_AGREGAR', TC, { codigo: 'AVBA-0001', tipos: 'CELULAR', detalle: 'IPHONE 15', uid: 'dsp-enlace-1' });
ok(r.http === 405 && enlaceDar.http === 405 && activo(idLap) === '1|' && guardados('dsp-enlace-1') === 0, 'CDU: un enlace (GET) ni da ni quita un permiso (405)');

// ══ La caseta lo recibe ═══════════════════════════════════════════════════════════════════════════════════════════════════
r = await get(CDU, 'PADRON_CAJA', 'tok-punto2', { version: v0 });
const caja = JSON.stringify(r.permisos || {});
ok(r.status === 'success' && vDar !== v0 && r.version !== vDar && r.solo_permisos === true && !r.personas && /LAPTOP DELL/.test(caja) && /BOCINA BLUETOOTH/.test(caja) && /IPHONE 13/.test(caja) && /MANGUERA/.test(caja) &&
   !/SAMSUNG A15|KENWOOD|GOPRO|FLUKE/.test(caja), 'CDU: dar o quitar uno cambia la versión de la copia de la caseta: recibe los permisos nuevos (ya no los que se quitaron) y sólo baja los permisos, no la base otra vez');
r = await get(CDU, 'PERSONA_EN_LINEA', 'tok-punto2', { id: 'AVBA-0001' });
const enLinea = (r.permisos || []).map(x => x.detalle.split(' ')[0]).sort().join();
const lapLinea = (r.permisos || []).find(x => x.id === idLap) || {};
ok(r.status === 'success' && enLinea === 'BOCINA,LAPTOP,MANGUERA,MOCHILA,PINZAS' && lapLinea.origen === 'dispositivos' && lapLinea.por === 'DIEGO PERMISOS DE PRUEBA' && lapLinea.con_foto && lapLinea.con_foto_equipo && lapLinea.vigencia === EN_SEIS_MESES,
   'CDU: con internet, al leer el carnet la caseta ve al momento los permisos que tiene ahora, con quién dio la laptop, sus fotos y su vigencia: ' + enLinea);
r = await post(CDU, 'PERMISO_QUITAR', 'tok-punto1', { id: idBoc });
ok(r.status === 'success' && activo(idBoc) === '0|CASETA PUNTO 1', 'CDU: lo que dio esta cuenta, el guardia lo quita como cualquier permiso (regla permisosEditables)');

// ══ Todo lo demás: 403 ════════════════════════════════════════════════════════════════════════════════════════════════════
r = await get(CDU, 'PADRON_CAJA', TC);
ok(r.http === 403 && r.message === MSG403, 'CDU: lo demás, 403 (p. ej. la copia de la base de la caseta)');
// Las acciones se leen del enrutador de la planta (api/index.php): una nueva se revisa sola. Las suyas son estas seis; las que no piden
// sesión (iniciar, cerrar, instalar, la versión de la app y la copia de Drive, con su propia clave) no miran quién es
const SUYAS = ['SESION', 'CAMBIAR_MI_CONTRASENA', 'APP_DIAGNOSTICO', 'PERMISOS_PERSONA', 'PERMISO_AGREGAR', 'PERMISO_QUITAR'];
const SIN_SESION = ['LOGIN', 'LOGOUT', 'INSTALAR_ESTADO', 'INSTALAR', 'APP_ANUNCIADA', 'DRIVE_COPIA'];
const TODAS = [...new Set([...fs.readFileSync(new URL('../../../api/index.php', import.meta.url), 'utf8').matchAll(/case '([A-Z0-9_]+)'/g)].map(m => m[1]))];
const DEMAS = TODAS.filter(a => !SUYAS.includes(a) && !SIN_SESION.includes(a));
const CONOCIDAS = ['PADRON_LISTAR', 'PADRON_GUARDAR', 'PADRON_IMPORTAR', 'PERMISO_VIGENCIA', 'PERMISOS_IMPORTAR', 'PERSONA_EN_LINEA', 'ACCESO_REGISTRAR', 'LLAVE_ENVIO', 'CUENTA_CREAR', 'VISTA_PERFILES', 'CARNETS_INGRESO', 'TABLERO'];
ok(DEMAS.length > 100 && [...SUYAS, ...SIN_SESION].every(a => TODAS.includes(a)) && CONOCIDAS.every(a => DEMAS.includes(a)), 'CDU: el enrutador tiene ' + DEMAS.length + ' acciones que no son de esta cuenta (la caseta, la base, los carnets, el tablero, la asistencia, las cuentas…)');
const cuantos = () => sql('ca_prueba_cdu', "SELECT CONCAT_WS('|', (SELECT COUNT(*) FROM usuarios), (SELECT COUNT(*) FROM personal), (SELECT COUNT(*) FROM personal_permisos WHERE activo = 1))");
const antes403 = cuantos();
const mal403 = [];
for (const a of DEMAS) for (const x of [await get(CDU, a, TC), await post(CDU, a, TC)]) if (x.http !== 403 || x.message !== MSG403) mal403.push(a + ':' + x.http);
ok(!mal403.length && cuantos() === antes403,
   'CDU: todas (' + DEMAS.length + ', pedidas por GET y por POST) responden 403 «' + MSG403 + '»' + (mal403.length ? ' — NO: ' + mal403.join(', ') : ''));
r = await post(CDU, 'APP_DIAGNOSTICO', TC, { reportes: [{ uid: 'dsp-diag-0001', tipo: 'otro', texto: 'PRUEBA DE LA CUENTA DE DISPOSITIVOS' }] });
ok(r.http === 200 && r.status === 'success' && r.guardados === 1, 'CDU: APP_DIAGNOSTICO sí (la app de CDU puede abrir su página)');
const comoOtra = [await get(CDU, 'PADRON_LISTAR', TC, {}, { 'X-Vista-Previa': 'rol:PLANTA' }), await get(CDU, 'SESION', TC, {}, { 'X-Vista-Previa': 'rol:ACCESOS' }), await get(CDU, 'SESION', TC, { como: sql('ca_prueba_cdu', "SELECT id FROM usuarios WHERE usuario='planta'") })];
ok(comoOtra.every(x => x.http === 403 && x.codigo === 'VISTA_PREVIA' && !x.rol), 'CDU: no puede verse como otro perfil (la vista previa es de Administración AVBA: 403 VISTA_PREVIA)');

// ══ descargar.php: sólo las fotos de los permisos ═════════════════════════════════════════════════════════════════════════
const fotos = [await bajar(TC, `permiso_foto&id=${idLap}`), await bajar(TC, `permiso_foto&id=${idLap}&m=1`), await bajar(TC, `permiso_foto&id=${idLap}&que=equipo`), await bajar(TC, `permiso_foto&id=${idLap}&que=equipo&m=1`), await bajar(TC, `permiso_foto&id=${mochC}`)];
ok(fotos.every(x => x.http === 200 && x.imagen), 'CDU descargar.php: ve las fotos de un permiso (la del pase y la del equipo, en grande y en chico), también las del que dio el guardia');
const TIPOS = [...new Set([...fs.readFileSync(new URL('../../../descargar.php', import.meta.url), 'utf8').matchAll(/\$tipo === '([a-z_]+)'/g)].map(m => m[1]))].filter(t => t !== 'permiso_foto');
const tiposNo = [...TIPOS.map(t => t + '&id=1&f=x.pdf'), 'otra', ''];
const malD = [];
for (const t of tiposNo) { const x = await bajar(TC, t); if (x.http !== 403 || x.texto !== 'Esta cuenta sólo ve las fotos de los permisos.') malD.push((t || '(sin tipo)') + ':' + x.http); }
ok(TIPOS.length >= 10 && ['acceso_foto', 'incidencia_foto', 'persona_foto', 'personal', 'reporte', 'carnets'].every(t => TIPOS.includes(t)) && !malD.length,
   'CDU descargar.php: nada más (' + TIPOS.join(', ') + ': 403 «Esta cuenta sólo ve las fotos de los permisos.»)' + (malD.length ? ' — NO: ' + malD.join(', ') : ''));
const ajenas = [];
for (const [tok, quien] of [['tok-cliente', 'el cliente'], ['tok-medico', 'el servicio médico'], ['tok-nomina', 'Nómina'], ['tok-lista1', 'el pase de lista'], [TA, 'el auxiliar']]) if ((await bajar(tok, `permiso_foto&id=${idLap}`)).http !== 403) ajenas.push(quien);
ok(!ajenas.length && (await bajar('sin-sesion', `permiso_foto&id=${idLap}`)).http === 401, 'CDU descargar.php: el cliente, el servicio médico, la asistencia y el auxiliar siguen sin ver las fotos de los permisos (403); sin sesión, 401' + (ajenas.length ? ' — SÍ LAS VE: ' + ajenas.join(', ') : ''));

// ══ El auxiliar de CDU sigue igual: sólo quita los suyos de sus primeras horas y no ve las fotos ══════════════════════════
r = await get(CDU, 'PERMISOS_PERSONA', TA, { codigo: 'AVBA-0002' });
const deDisp = (r.permisos || []).find(x => /MOTOROLA/.test(x.detalle));
ok(r.status === 'success' && r.quita_todos === false && r.ve_fotos === false && r.fuera_base_ok === false && deDisp && deDisp.puede_quitar === false && deDisp.origen === 'dispositivos',
   'CDU: el auxiliar sigue igual: no quita el permiso que dio la cuenta de dispositivos ni ve las fotos');
r = await post(CDU, 'PERMISO_QUITAR', TA, { id: deDisp && deDisp.id });
ok(r.status === 'error' && deDisp && activo(deDisp.id) === '1|', 'CDU: …y si lo intenta, el servidor no lo deja: ' + r.message);
r = await permiso(CDU, TA, { codigo: 'AVBA-0002', tipos: 'HERRAMIENTA', detalle: 'TALADRO', uid: 'aux-no-herr' });
ok(/^El auxiliar sólo da permisos de dispositivos electrónicos/.test(r.message || ''), 'CDU: el aviso del auxiliar sigue diciendo «El auxiliar…»: ' + r.message);

// ══ La vista previa de los perfiles: el 10.º perfil (antes del de inducciones, cuidado 49), sólo para ver ═════════════════
r = await get(CDU, 'VISTA_PERFILES', 'tok-admin');
const pd = (r.perfiles || []).find(q => q.rol === 'DISPOSITIVOS');
ok(r.status === 'success' && r.perfiles.at(-2).rol === 'DISPOSITIVOS' && pd.nombre === 'Permisos de dispositivos electrónicos' && pd.cuentas.some(c => c.usuario === 'disp.cdu') &&
   /le da o le quita permisos de dispositivos electrónicos/.test(pd.ve || ''), 'CDU vista previa: el perfil sale con su cuenta y qué ve');
const VP = { 'X-Vista-Previa': 'rol:DISPOSITIVOS' };
r = await get(CDU, 'SESION', 'tok-admin', {}, VP);
ok(r.status === 'success' && r.rol === 'DISPOSITIVOS' && r.vista_previa, 'CDU vista previa: SESION como la cuenta de dispositivos');
r = await get(CDU, 'PERMISOS_PERSONA', 'tok-admin', { q: 'castro' }, VP);
ok(r.status === 'success' && r.personas.length === 1 && r.quita_todos === true, 'CDU vista previa: busca como ella');
const antes = sql('ca_prueba_cdu', 'SELECT COUNT(*) FROM personal_permisos');
r = await permiso(CDU, 'tok-admin', { codigo: 'AVBA-0002', tipos: 'RADIO', detalle: 'RADIO DE PRUEBA', uid: 'vp-radio-1' }, {}, VP);
ok(r.http === 403 && r.codigo === 'VISTA_PREVIA' && sql('ca_prueba_cdu', 'SELECT COUNT(*) FROM personal_permisos') === antes, 'CDU vista previa: dar un permiso, no (403 VISTA_PREVIA)');
r = await post(CDU, 'PERMISO_QUITAR', 'tok-admin', { id: mochC }, VP);
ok(r.http === 403 && r.codigo === 'VISTA_PREVIA', 'CDU vista previa: quitar, no');
r = await get(CDU, 'PADRON_LISTAR', 'tok-admin', {}, VP);
ok(r.http === 403 && r.message === MSG403, 'CDU vista previa: lo que su perfil no puede, tampoco (la lista de la base, 403)');

// ══ Administración la desactiva y ya no entra ═════════════════════════════════════════════════════════════════════════════
r = await post(CDU, 'CUENTA_EDITAR', 'tok-admin', { id: cta && cta.id, activo: 0 });
const sinCuenta = [await get(CDU, 'PERMISOS_PERSONA', TC, { q: 'villarreal' }), await post(CDU, 'PERMISO_QUITAR', TC, { id: idLap }), await bajar(TC, `permiso_foto&id=${idLap}`)];
ok(r.status === 'success' && sinCuenta.every(x => x.http === 401) && !sinCuenta[0].personas && activo(idLap) === '1|', 'CDU: desactivada, su sesión ya no sirve (401): ni busca, ni quita, ni ve las fotos');
r = await post(CDU, 'LOGIN', '', { usuario: 'disp.cdu', password: PASS });
ok(r.status === 'error' && !r.token, 'CDU: …ni vuelve a entrar con su contraseña: ' + r.message);
await post(CDU, 'CUENTA_EDITAR', 'tok-admin', { id: cta && cta.id, activo: 1 });
r = await get(CDU, 'PERMISOS_PERSONA', TC, { q: 'villarreal' });
const otraVez = await post(CDU, 'LOGIN', '', { usuario: 'disp.cdu', password: PASS });
ok(r.http === 401 && otraVez.status === 'success' && otraVez.rol === 'DISPOSITIVOS', 'CDU: activada otra vez, inicia sesión de nuevo; la sesión de antes no revive');

console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTodo bien');
process.exit(fallas ? 1 : 0);
