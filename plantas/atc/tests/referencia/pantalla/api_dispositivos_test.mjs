// API: el perfil «Permisos de dispositivos electrónicos» (DISPOSITIVOS, en las dos plantas; cuidado 47 de CLAUDE.md). Pedido del
// usuario (17/12/2026): «Necesito crear otro tipo de usuario para ATC. Esta persona solo podrá dar de alta o de baja dispositivos
// electrónicos. Realizar una búsqueda. Y de ahí asignar los permisos o quitarlos… CDU verifica y si no hay que implementarlo».
// Contra las dos plantas (tests/referencia/plantas.sh): busca a la persona, da y quita permisos de celular, computadora o tablet, radio
// u otro dispositivo electrónico (cualquiera, no sólo los suyos), ve sus fotos y, en ATC, también a un ID que no está en la base; ni
// herramientas ni mochilas, ni vigencias, ni la lista de Excel, ni nada más (403). Personas y equipos inventados.
import { execSync } from 'node:child_process';
const RAIZ = 'http://localhost:8796/';
const ATC = RAIZ + 'controlaccesos/api/index.php', CDU = RAIZ + 'controlaccesos-cdu/api/index.php';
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
const MSG403 = 'Esta cuenta sólo da y quita permisos de dispositivos electrónicos.';

// ══ ATC ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
let r = await get(ATC, 'CUENTAS_LISTAR', 'tok-admin');
ok(r.status === 'success' && !(r.perfiles_planta || []).includes('DISPOSITIVOS'), 'ATC: el perfil no es «de planta» (existe en las dos: la lista fija de Cuentas)');
r = await post(ATC, 'CUENTA_CREAR', 'tok-admin', { usuario: 'disp.atc', nombre: 'DANIELA PERMISOS DE PRUEBA', rol: 'DISPOSITIVOS', password: PASS });
ok(r.status === 'success', 'ATC: Administración crea la cuenta de permisos de dispositivos: ' + r.message);
r = await post(ATC, 'CUENTA_CREAR', 'tok-planta', { usuario: 'disp.otra', nombre: 'OTRA', rol: 'DISPOSITIVOS', password: PASS });
ok(r.http === 403, 'ATC: el administrador de la planta no crea cuentas (403)');
r = await get(ATC, 'CUENTAS_LISTAR', 'tok-admin');
const cta = (r.cuentas || []).find(c => c.usuario === 'disp.atc');
ok(cta && cta.rol === 'DISPOSITIVOS', 'ATC: la cuenta sale en Cuentas con su perfil');
r = await post(ATC, 'LOGIN', '', { usuario: 'disp.atc', password: PASS });
ok(r.status === 'success' && r.rol === 'DISPOSITIVOS' && !r.llave_envio && r.base_local === false, 'ATC: inicia sesión, sin llave de subida (no deja nada en una cola) ni base local');
const TOK = r.token;
r = await get(ATC, 'SESION', TOK);
ok(r.status === 'success' && r.rol === 'DISPOSITIVOS' && r.nombre_rol === 'Permisos de dispositivos electrónicos' && !('base_personal' in r) && !r.vista_perfiles,
   'ATC: SESION dice su perfil («Permisos de dispositivos electrónicos») y no cuántas personas hay en la base');

// La base (Administración) y unos permisos de otras cuentas
await post(ATC, 'PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'MONTAJES DEL GOLFO', cargo: 'SOLDADOR' });
await post(ATC, 'PADRON_GUARDAR', 'tok-admin', { codigo: '00412', nombre: 'LUCIA FERNANDA OCHOA MIRELES', empresa: 'SERVICIOS INDUSTRIALES DEL NORTE', cargo: 'AYUDANTE' });
await post(ATC, 'PADRON_GUARDAR', 'tok-admin', { codigo: '02870', nombre: 'NORMA ISELA TREVIÑO GARZA', empresa: 'MONTAJES DEL GOLFO', cargo: 'PINTORA' });
const adm1 = (await post(ATC, 'PERMISO_AGREGAR', 'tok-admin', { codigo: '00287', tipos: 'CELULAR', detalle: 'SAMSUNG A15 NEGRO', vigencia: '2027-06-30' })).id;
const adm2 = (await post(ATC, 'PERMISO_AGREGAR', 'tok-admin', { codigo: '00287', tipos: 'HERRAMIENTA', detalle: 'MANGUERA HIDRAULICA 3 M' })).id;
const adm3 = (await post(ATC, 'PERMISO_AGREGAR', 'tok-admin', { codigo: '00287', tipos: 'OTRO', detalle: 'PINZAS DE PRESION' })).id;
const adm4 = (await post(ATC, 'PERMISO_AGREGAR', 'tok-admin', { codigo: '00287', tipos: 'OTRO', detalle: 'CAMARA GOPRO HERO 11' })).id;
const gua1 = (await permiso(ATC, 'tok-punto1', { codigo: '00412', tipos: 'RADIO', detalle: 'RADIO MOTOROLA DEP450', uid: 'gua-radio-0412' }, { foto: 1 })).id;
ok(adm1 && adm2 && adm3 && adm4 && gua1, 'ATC: tres personas en la base; Administración y el guardia dan 5 permisos (celular, herramienta, dos «Otro» —unas pinzas y una cámara— y radio)');

// Buscar
r = await get(ATC, 'PERMISOS_PERSONA', TOK);
ok(r.status === 'success' && Object.keys(r.tipos || {}).join() === 'CELULAR,COMPUTADORA,RADIO,OTRO' && r.carnet === false && r.quita_todos === true &&
   r.ve_fotos === true && r.fuera_base_ok === true && !r.persona && !r.personas,
   'ATC: sin nada, lo que da esta cuenta: sólo los tipos electrónicos, quita cualquiera, ve las fotos y da a un ID que no está en la base');
r = await get(ATC, 'PERMISOS_PERSONA', TOK, { q: 'villarreal' });
ok(r.status === 'success' && (r.personas || []).length === 1 && r.personas[0].codigo === '00287' && /MONTAJES/.test(r.personas[0].empresa), 'ATC: busca por el nombre: ' + JSON.stringify(r.personas));
r = await get(ATC, 'PERMISOS_PERSONA', TOK, { q: '287' });
ok(r.status === 'success' && r.personas[0].codigo === '00287' && r.personas.some(p => p.codigo === '02870'), 'ATC: por el ID («287»): el 00287 primero (también sale el 02870, que lo contiene)');
r = await get(ATC, 'PERMISOS_PERSONA', TOK, { codigo: '287' });
ok(r.status === 'success' && r.persona && r.persona.codigo === '00287' && r.persona.carnet === '00287' && r.persona.nombre === 'RAMIRO ESTEBAN VILLARREAL DUARTE' &&
   (r.permisos || []).length === 4 && !r.fuera_base, 'ATC: abre a la persona por su ID con sus 4 permisos vigentes (de todos los tipos)');
const pm = Object.fromEntries((r.permisos || []).map(x => [x.id, x]));
ok(pm[adm1] && pm[adm1].puede_quitar === true && pm[adm1].puede_vigencia === false && pm[adm2] && pm[adm2].puede_quitar === false && pm[adm3] && pm[adm3].puede_quitar === false &&
   pm[adm4] && pm[adm4].puede_quitar === true,
   'ATC: puede quitar el celular y el «Otro» que es una cámara (de Administración); la herramienta y el «Otro» que no se sabe qué es (unas pinzas), no; la vigencia, ninguno');
r = await get(ATC, 'PERMISOS_PERSONA', TOK, { codigo: '00999' });
ok(r.status === 'success' && r.fuera_base === true && r.codigo === '00999' && r.clave === '999' && !r.persona && Array.isArray(r.permisos) && r.permisos.length === 0,
   'ATC: un ID que no está en la base (00999): se abre sólo con sus permisos (fuera_base), para darle uno');
r = await get(ATC, 'PERMISOS_PERSONA', TOK, { codigo: 'ABC' });
ok(r.status === 'error' && /ID de la credencial/.test(r.message || ''), 'ATC: algo que no es un ID, no: ' + r.message);
r = await get(ATC, 'PERMISOS_PERSONA', TOK, { codigo: '00000' });
ok(r.status === 'error', 'ATC: el ID 00000, no: ' + r.message);

// Dar
r = await permiso(ATC, TOK, { codigo: '00287', tipos: 'COMPUTADORA', detalle: 'LAPTOP DELL LATITUDE 5420 SERIE 7XK2Q53', vigencia: '2027-03-31', uid: 'dsp-lap-0287' }, { foto_equipo: 1, foto: 1 });
ok(r.status === 'success' && sql('ca_prueba', "SELECT CONCAT_WS('|', clave, tipos, origen, usuario, usuario_nombre, vigencia) FROM personal_permisos WHERE uid='dsp-lap-0287'") ===
   '287|COMPUTADORA|dispositivos|disp.atc|DANIELA PERMISOS DE PRUEBA|2027-03-31' &&
   sql('ca_prueba', "SELECT COUNT(*) FROM personal_permisos_fotos f JOIN personal_permisos p ON p.id = f.permiso_id WHERE p.uid='dsp-lap-0287' AND f.clase='E'") === '1',
   'ATC: da un permiso de computadora con sus dos fotos (queda con su nombre, origen «dispositivos»): ' + r.message);
const idLap = r.id;
r = await permiso(ATC, TOK, { codigo: '00287', tipos: 'COMPUTADORA', detalle: 'LAPTOP DELL', uid: 'dsp-lap-0287' });
ok(r.status === 'success' && r.duplicado && sql('ca_prueba', "SELECT COUNT(*) FROM personal_permisos WHERE uid='dsp-lap-0287'") === '1', 'ATC: el mismo envío otra vez no lo repite');
r = await permiso(ATC, TOK, { codigo: '00999', tipos: 'CELULAR', detalle: 'IPHONE 13 IMEI 359876543210987', uid: 'dsp-cel-0999' });
ok(r.status === 'success' && sql('ca_prueba', "SELECT CONCAT_WS('|', clave, origen) FROM personal_permisos WHERE uid='dsp-cel-0999'") === '999|dispositivos',
   'ATC: también a un ID que no está en la base (se guarda con el ID: la caseta lo ve al leer esa credencial)');
r = await permiso(ATC, TOK, { codigo: 'X12', tipos: 'CELULAR', detalle: 'IPHONE', uid: 'dsp-cel-x12' });
ok(r.status === 'error' && /no está en la base del personal: búscalo por su ID o su nombre/.test(r.message || '') && sql('ca_prueba', "SELECT COUNT(*) FROM personal_permisos WHERE uid='dsp-cel-x12'") === '0',
   'ATC: un ID con letras que no está en la base, no: ' + r.message);
r = await permiso(ATC, TOK, { codigo: '00287', tipos: 'OTRO', detalle: 'BOCINA BLUETOOTH JBL FLIP 6', uid: 'dsp-otro-0287' });
ok(r.status === 'success', 'ATC: «Otro» con un dispositivo electrónico (una bocina), sí');
const NO = [[{ tipos: 'HERRAMIENTA', detalle: 'TALADRO DEWALT' }, 'herramienta'], [{ tipos: 'CELULAR,HERRAMIENTA', detalle: 'CELULAR Y PINZAS' }, 'celular junto con herramienta'],
            [{ tipos: 'OTRO', detalle: 'MANGUERA HIDRAULICA 3 M' }, '«Otro» que es material'], [{ tipos: 'OTRO', detalle: 'TALADRO MAKITA' }, '«Otro» que es herramienta']];
const malos = [];
for (const [c, que] of NO) {
  const x = await permiso(ATC, TOK, { codigo: '00287', uid: 'dsp-no-' + Math.random().toString(36).slice(2, 10), ...c });
  if (x.status !== 'error' || x.codigo !== 'SOLO_ELECTRONICOS') malos.push(que + ':' + (x.codigo || x.status));
}
ok(!malos.length && sql('ca_prueba', "SELECT COUNT(*) FROM personal_permisos WHERE uid LIKE 'dsp-no-%'") === '0',
   'ATC: herramienta, celular junto con herramienta y un «Otro» que es material o herramienta, no (SOLO_ELECTRONICOS)' + (malos.length ? ': ' + malos.join(', ') : ''));
let nox = await permiso(ATC, TOK, { codigo: '00287', tipos: 'HERRAMIENTA', detalle: 'X', uid: 'dsp-no-msg1' });
ok(/^Esta cuenta sólo da permisos de dispositivos electrónicos/.test(nox.message || '') && !/mochila/.test(nox.message || ''), 'ATC: …y dice por qué (sin mochila: en ATC no existe): ' + nox.message);
nox = await permiso(ATC, TOK, { codigo: '00287', tipos: 'OTRO', detalle: 'TALADRO MAKITA', uid: 'dsp-no-msg2' });
ok(/«TALADRO MAKITA» parece herramienta, material o una mochila: esta cuenta sólo da permisos de dispositivos electrónicos/.test(nox.message || ''), 'ATC: «Otro» que es herramienta: ' + nox.message);

// Quitar: cualquier permiso de un dispositivo electrónico (también de Administración y del guardia), no los de herramienta
r = await post(ATC, 'PERMISO_QUITAR', TOK, { id: adm1 });
ok(r.status === 'success' && sql('ca_prueba', `SELECT CONCAT_WS('|', activo, quitado_por) FROM personal_permisos WHERE id=${adm1}`) === '0|DANIELA PERMISOS DE PRUEBA',
   'ATC: quita el celular que dio Administración (queda en el historial con su nombre): ' + r.message);
r = await post(ATC, 'PERMISO_QUITAR', TOK, { id: gua1 });
ok(r.status === 'success' && sql('ca_prueba', `SELECT activo FROM personal_permisos WHERE id=${gua1}`) === '0', 'ATC: y el radio que dio el guardia');
r = await post(ATC, 'PERMISO_QUITAR', TOK, { id: adm2 });
ok(r.status === 'error' && /^Esta cuenta sólo quita permisos de dispositivos electrónicos/.test(r.message || '') && sql('ca_prueba', `SELECT activo FROM personal_permisos WHERE id=${adm2}`) === '1',
   'ATC: la herramienta no (dice por qué): ' + r.message);
r = await post(ATC, 'PERMISO_QUITAR', TOK, { id: adm3 });
ok(r.status === 'error' && sql('ca_prueba', `SELECT activo FROM personal_permisos WHERE id=${adm3}`) === '1', 'ATC: el «Otro» que no se sabe qué es (unas pinzas) tampoco');
r = await post(ATC, 'PERMISO_QUITAR', TOK, { id: adm4 });
ok(r.status === 'success' && sql('ca_prueba', `SELECT activo FROM personal_permisos WHERE id=${adm4}`) === '0', 'ATC: el «Otro» que es una cámara, sí');
r = await post(ATC, 'PERMISO_VIGENCIA', TOK, { id: idLap, vigencia: '2026-12-31' });
ok(r.http === 403 && r.message === MSG403, 'ATC: cambiar la vigencia, no (403)');
r = await post(ATC, 'PERMISO_QUITAR', 'tok-punto1', { id: idLap });
ok(r.status === 'success', 'ATC: lo que dio esta cuenta, el guardia lo quita como cualquier permiso (regla permisosEditables)');

// La caseta lo ve: su copia de la base trae los permisos (también el del ID que no está en la base)
r = await get(ATC, 'PADRON_CAJA', 'tok-punto2', { version: '' });
const caja = JSON.stringify(r.permisos || {});
ok(r.status === 'success' && /IPHONE 13/.test(caja) && /BOCINA BLUETOOTH/.test(caja) && !/SAMSUNG A15/.test(caja), 'ATC: la caseta recibe los permisos nuevos (y ya no el celular que se quitó)');

// Todo lo demás: 403
const NO_GET = ['PADRON_LISTAR', 'PADRON_FICHA', 'PADRON_FALTANTES', 'PADRON_CAJA', 'PADRON_CARGAS', 'CURSOS_CAJA', 'CURSOS_PERSONA', 'DRIVE_ESTADO',
                'QR_ETIQUETAS', 'ACCESOS_PERSONA', 'PERSONA_EN_LINEA', 'VETOS_LISTAR', 'LISTAR_ACCESOS', 'ACCESOS_COPIA', 'ACCESOS_EN_PLANTA',
                'ACCESOS_ALERTAS_16H', 'ACCESOS_TARJETA_REGLAS', 'TABLERO', 'MEDICO_LISTAR', 'ASIS_INICIO', 'CUENTAS_LISTAR', 'OMITIDOS_LISTAR',
                'APP_DIAGNOSTICOS', 'SP_ENLACE', 'CARNETS_INGRESO', 'CORREO_DESTINOS', 'DESCANSOS_LISTAR', 'MED_REPORTES', 'VISTA_PERFILES'];
const NO_POST = ['PERMISO_VIGENCIA', 'PERMISOS_IMPORTAR', 'PADRON_IMPORTAR', 'PADRON_GUARDAR', 'PADRON_ELIMINAR', 'PADRON_EXCEL', 'PERSONA_FOTO',
                 'PERSONA_FOTO_QUITAR', 'VETO_AGREGAR', 'ACCESO_REGISTRAR', 'ACCESO_INCIDENCIA', 'ACCESO_OBSERVACION', 'ACCESO_TEMPORAL', 'LLAVE_ENVIO',
                 'CUENTA_CREAR', 'CUENTA_EDITAR', 'TABLERO_EXCEL', 'MEDICO_REGISTRAR', 'ASIS_MARCAR', 'INC_CORREO', 'DESCANSO_AGREGAR',
                 'VERIFICAR_MI_CONTRASENA', 'SP_ENLACE_GUARDAR', 'CARNETS_PDF'];
const mal403 = [];
for (const a of NO_GET) { const x = await get(ATC, a, TOK); if (x.http !== 403 || x.message !== MSG403) mal403.push(a + ':' + x.http); }
for (const a of NO_POST) { const x = await post(ATC, a, TOK, {}); if (x.http !== 403 || x.message !== MSG403) mal403.push(a + ':' + x.http); }
ok(!mal403.length, 'ATC: todo lo demás (' + (NO_GET.length + NO_POST.length) + ' acciones: la caseta, la base, el tablero, cambiar vigencias, la lista de Excel…) responde 403 «' + MSG403 + '»' +
   (mal403.length ? ': ' + mal403.join(', ') : ''));
r = await post(ATC, 'APP_DIAGNOSTICO', TOK, { reportes: [] });
ok(r.http === 200, 'ATC: APP_DIAGNOSTICO sí (la app puede abrir su página)');

// descargar.php: sólo las fotos de los permisos
const DESC = RAIZ + 'controlaccesos/descargar.php';
let d = await fetch(DESC + `?tipo=permiso_foto&id=${idLap}&m=1&token=${encodeURIComponent(TOK)}`);
let d2 = await fetch(DESC + `?tipo=permiso_foto&id=${idLap}&que=equipo&token=${encodeURIComponent(TOK)}`);
ok(d.status === 200 && /image/.test(d.headers.get('content-type') || '') && d2.status === 200, 'ATC descargar.php: ve las fotos de un permiso (la del pase y la del equipo)');
const tiposNo = ['acceso_foto&id=1', 'incidencia_foto&id=1', 'persona_foto&id=1', 'accesos_pdf&f=x.pdf', 'personal&f=x.xlsx', 'drive&id=1', 'reporte&f=TABLERO_x.xlsx', 'carnets&f=x.pdf'];
const malD = [];
for (const t of tiposNo) {
  const x = await fetch(DESC + '?tipo=' + t + '&token=' + encodeURIComponent(TOK));
  const tx = await x.text();
  if (x.status !== 403 || !/sólo ve las fotos de los permisos/.test(tx)) malD.push(t + ':' + x.status);
}
ok(!malD.length, 'ATC descargar.php: nada más (' + tiposNo.length + ' tipos, 403 «Esta cuenta sólo ve las fotos de los permisos.»)' + (malD.length ? ': ' + malD.join(', ') : ''));
d = await fetch(DESC + `?tipo=permiso_foto&id=${idLap}&token=tok-cliente`);
ok(d.status === 403, 'ATC descargar.php: el cliente sigue sin ver las fotos de los permisos');

// Cuentas: Administración la desactiva y ya no entra
r = await post(ATC, 'CUENTA_EDITAR', 'tok-admin', { id: cta.id, activo: 0 });
r = await get(ATC, 'PERMISOS_PERSONA', TOK, { q: 'villarreal' });
ok(r.http === 401, 'ATC: desactivada, su sesión ya no sirve (401)');
await post(ATC, 'CUENTA_EDITAR', 'tok-admin', { id: cta.id, activo: 1 });

// ══ CDU ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
r = await post(CDU, 'CUENTA_CREAR', 'tok-admin', { usuario: 'disp.cdu', nombre: 'DIEGO PERMISOS DE PRUEBA', rol: 'DISPOSITIVOS', password: PASS });
ok(r.status === 'success', 'CDU: también existe: Administración crea la cuenta: ' + r.message);
r = await post(CDU, 'LOGIN', '', { usuario: 'disp.cdu', password: PASS });
ok(r.status === 'success' && r.rol === 'DISPOSITIVOS' && !r.llave_envio, 'CDU: inicia sesión, sin llave de subida');
const TC = r.token;
await post(CDU, 'PADRON_GUARDAR', 'tok-admin', { codigo: '00001', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'MONTAJES DEL GOLFO', cargo: 'SOLDADOR' });
await post(CDU, 'PADRON_GUARDAR', 'tok-admin', { codigo: '00002', nombre: 'JOEL ARMANDO CASTRO PEÑA', empresa: 'MONTAJES DEL GOLFO', cargo: 'AYUDANTE' });
r = await get(CDU, 'PERMISOS_PERSONA', TC);
ok(r.status === 'success' && Object.keys(r.tipos || {}).join() === 'CELULAR,COMPUTADORA,RADIO,OTRO' && r.carnet === true && r.quita_todos === true && r.ve_fotos === true && r.fuera_base_ok === false,
   'CDU: sólo los tipos electrónicos (la mochila no), con carnet, quita cualquiera, ve las fotos y NO da a quien no está en la base (los IDs los pone AVBA)');
r = await get(CDU, 'PERMISOS_PERSONA', TC, { q: 'castro' });
ok(r.status === 'success' && (r.personas || [])[0] && r.personas[0].codigo === 'AVBA-0002', 'CDU: busca por el nombre: ' + JSON.stringify(r.personas));
r = await get(CDU, 'PERMISOS_PERSONA', TC, { codigo: 'AVBA-0999' });
ok(r.status === 'error' && r.codigo === 'NO_BASE' && /El carnet AVBA-0999 no está en la base del personal/.test(r.message || ''), 'CDU: un carnet que no está en la base: ' + r.message);
r = await permiso(CDU, TC, { codigo: 'AVBA-0999', tipos: 'CELULAR', detalle: 'IPHONE 15', uid: 'dsp-cdu-0999' });
ok(r.status === 'error' && /no está en la base del personal: búscalo por su carnet o su nombre/.test(r.message || ''), 'CDU: …y no le da un permiso: ' + r.message);
r = await permiso(CDU, TC, { codigo: 'AVBA-0002', tipos: 'MOCHILA', detalle: 'MOCHILA NEGRA', uid: 'dsp-cdu-moch' });
ok(r.status === 'error' && r.codigo === 'SOLO_ELECTRONICOS' && /y los de mochila/.test(r.message || ''), 'CDU: la mochila no: ' + r.message);
r = await permiso(CDU, TC, { codigo: 'AVBA-0002', tipos: 'CELULAR', detalle: 'MOTOROLA G84 IMEI 351111222233334', uid: 'dsp-cdu-cel' }, { foto_equipo: 1 });
ok(r.status === 'success' && sql('ca_prueba_cdu', "SELECT CONCAT_WS('|', clave, origen, usuario) FROM personal_permisos WHERE uid='dsp-cdu-cel'") === '2|dispositivos|disp.cdu',
   'CDU: da un permiso de celular por el carnet (AVBA-0002): ' + r.message);
const guaC = (await permiso(CDU, 'tok-punto1', { codigo: '00001', tipos: 'RADIO', detalle: 'RADIO KENWOOD', uid: 'gua-cdu-radio' }, { foto: 1 })).id;
const mochC = (await permiso(CDU, 'tok-punto1', { codigo: '00001', tipos: 'MOCHILA', detalle: 'MOCHILA ROJA', uid: 'gua-cdu-moch' }, { foto: 1 })).id;
ok(guaC && mochC, 'CDU: el guardia da un radio y una mochila');
r = await get(CDU, 'PERMISOS_PERSONA', TC, { codigo: 'AVBA-0001' });
const pc = Object.fromEntries((r.permisos || []).map(x => [x.id, x]));
ok(pc[guaC] && pc[guaC].puede_quitar === true && pc[mochC] && pc[mochC].puede_quitar === false, 'CDU: puede quitar el radio que dio el guardia; la mochila, no');
r = await post(CDU, 'PERMISO_QUITAR', TC, { id: guaC });
ok(r.status === 'success' && sql('ca_prueba_cdu', `SELECT CONCAT_WS('|', activo, quitado_por) FROM personal_permisos WHERE id=${guaC}`) === '0|DIEGO PERMISOS DE PRUEBA', 'CDU: quita el radio del guardia');
r = await post(CDU, 'PERMISO_QUITAR', TC, { id: mochC });
ok(r.status === 'error' && /y los de mochila los quita la caseta/.test(r.message || ''), 'CDU: la mochila no: ' + r.message);
r = await get(CDU, 'PADRON_CAJA', TC);
ok(r.http === 403 && r.message === MSG403, 'CDU: lo demás, 403 (p. ej. la copia de la base de la caseta)');

// El auxiliar de CDU sigue igual: sólo quita los suyos de sus primeras horas y no ve las fotos
await post(CDU, 'CUENTA_CREAR', 'tok-admin', { usuario: 'aux.disp', nombre: 'MARIELA AUXILIAR DE PRUEBA', rol: 'AUXILIAR', password: PASS });
const TA = (await post(CDU, 'LOGIN', '', { usuario: 'aux.disp', password: PASS })).token;
r = await get(CDU, 'PERMISOS_PERSONA', TA, { codigo: 'AVBA-0002' });
const deDisp = (r.permisos || []).find(x => /MOTOROLA/.test(x.detalle));
ok(r.status === 'success' && r.quita_todos === false && r.ve_fotos === false && r.fuera_base_ok === false && deDisp && deDisp.puede_quitar === false && deDisp.origen === 'dispositivos',
   'CDU: el auxiliar sigue igual: no quita el permiso que dio la cuenta de dispositivos ni ve las fotos');
r = await permiso(CDU, TA, { codigo: 'AVBA-0002', tipos: 'HERRAMIENTA', detalle: 'TALADRO', uid: 'aux-no-herr' });
ok(/^El auxiliar sólo da permisos de dispositivos electrónicos/.test(r.message || ''), 'CDU: el aviso del auxiliar sigue diciendo «El auxiliar…»: ' + r.message);

// La vista previa de los perfiles (CDU): el 10.º perfil (antes del de inducciones, cuidado 49), sólo para ver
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

console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTodo bien');
process.exit(fallas ? 1 : 0);
