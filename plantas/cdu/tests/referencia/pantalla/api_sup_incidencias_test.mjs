// API de las INCIDENCIAS DEL SUPERVISOR (api/IncidenciasSupervisor.php; cuidado 24). Pedido del usuario: «desde la aplicación de
// los supervisores, el link que se habilita, ellos puedan levantar incidencias, escanear el QR de una persona y que haya opciones
// predeterminadas… un cuadro de texto… tomar una fotografía… pero prefiero que primero sea la lista y la fotografía sea opcional».
// Contra las dos plantas (tests/referencia/plantas.sh): CDU tiene supervisores y ATC no. Personas inventadas.
import { execSync } from 'node:child_process';
const BASE = 'http://localhost:8796/controlaccesos-cdu/';
const A = BASE + 'api/index.php', D = BASE + 'descargar.php';
const AT = 'http://localhost:8796/controlaccesos/api/index.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = (q, base = 'ca_prueba_cdu') => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const get = async (accion, tok, q = {}, api = A, h = {}) => {
  const r = await fetch(api + '?' + new URLSearchParams({ ...q, action: accion }), { headers: Object.assign(tok ? { Authorization: 'Bearer ' + tok } : {}, h) });
  return Object.assign(await r.json(), { http: r.status });
};
const post = async (accion, tok, payload = {}, api = A, h = {}) => {
  const r = await fetch(api, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, tok ? { Authorization: 'Bearer ' + tok } : {}, h),
                               body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json(), { http: r.status });
};
// Una foto JPEG inventada (la de la incidencia: un cuadro de color)
const JPG = Buffer.from(execSync(`php -r '$i=imagecreatetruecolor(640,480); imagefill($i,0,0,imagecolorallocate($i,200,120,40)); imagefilledrectangle($i,200,120,440,360,imagecolorallocate($i,30,60,90)); ob_start(); imagejpeg($i,null,85); echo base64_encode(ob_get_clean());'`).toString(), 'base64');
/** Con el enlace (sin cuenta): multipart, la clave en el encabezado X-Enlace, la foto si se pide */
async function conEnlace(k, campos, foto, api = A) {
  const fd = new FormData();
  for (const [c, v] of Object.entries(campos)) fd.append(c, v);
  if (foto) fd.append('foto', new Blob([foto], { type: 'image/jpeg' }), 'incidencia.jpg');
  const r = await fetch(api, { method: 'POST', headers: { 'X-Enlace': k }, body: fd });
  return Object.assign(await r.json(), { http: r.status });
}
let n = 0;
const uid = () => `sup-prueba-${String(++n).padStart(8, '0')}`;
// La hora como la tiene el teléfono de la planta (la del servidor: México)
const fecha = d => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit',
                                                     hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(d).replace('T', ' ');

// ── 1) La base de CDU, el enlace de los supervisores y la regla con las opciones ──
for (const [codigo, nombre, empresa] of [['00287', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'CONSTRUCTORA DEMO'], ['00412', 'LUCIA FERNANDA OCHOA MIRELES', 'MONTAJES EJEMPLO']]) {
  const r = await post('PADRON_GUARDAR', 'tok-admin', { codigo, nombre, empresa });
  ok(r.status === 'success', 'base de CDU: ' + r.message);
}
let r = await post('SUP_ENLACE_NUEVO', 'tok-admin', { base: BASE });
const K = String(r.url || '').split('#k=')[1] || '';
ok(r.status === 'success' && K.length >= 20, 'Administración crea el enlace de los supervisores');
r = await get('ACCESOS_TARJETA_REGLAS', '', {}, A, { 'X-Enlace': K });
const ops = (((r.reglas || {}).supervisor || {}).incidencias || []).map(x => x.clave);
ok(ops.join(',') === 'EPP,TRABAJO,EQUIPO,INSEGURO,PERMISO,SENAL,OTRO', 'la regla supervisor.incidencias llega con las reglas del lector (con el enlace): ' + ops.join(', '));
ok((r.reglas.supervisor.incidencias[0] || {}).texto === 'Mal uso del EPP' && (r.reglas.supervisor.incidencias[0] || {}).icono, '…cada una con su texto e icono («Mal uso del EPP» 🦺)');

// ── 2) Lo que no se acepta ──
const base = { action: 'SUP_INCIDENCIA', codigo: '287', quien: 'Juan Pérez Supervisor', capturado: fecha(new Date()) };
r = await conEnlace(K, { ...base, uid: uid() });
ok(r.status === 'error' && /Elige qué pasó/.test(r.message), 'sin elegir qué pasó: «' + r.message + '»');
r = await conEnlace(K, { ...base, uid: uid(), tipo: 'ALCOHOLIMETRO' });
ok(r.status === 'error' && /Elige qué pasó/.test(r.message), 'un tipo que no es de la lista (el de la caseta) no se acepta');
r = await conEnlace(K, { ...base, uid: uid(), tipo: 'OTRO' });
ok(r.status === 'error' && /Escribe qué pasó/.test(r.message), 'con «Otra incidencia» el comentario es obligatorio: «' + r.message + '»');
r = await conEnlace(K, { ...base, uid: uid(), tipo: 'EPP', quien: '  ' });
ok(r.status === 'error' && /Escribe tu nombre/.test(r.message), 'con el enlace (sin cuenta) se pide el nombre del supervisor: «' + r.message + '»');
r = await conEnlace(K, { ...base, uid: uid(), tipo: 'EPP', codigo: '' });
ok(r.status === 'error' && /Falta el ID/.test(r.message), 'sin el ID de la persona no se guarda');
r = await conEnlace(K, { ...base, uid: uid(), tipo: 'EPP', codigo: 'CDU-0100' });
ok(r.status === 'error' && /Falta el ID/.test(r.message), 'una credencial temporal (CDU-0100) no es de una persona: no se guarda');
r = await conEnlace(K, { ...base, uid: uid(), tipo: 'EPP', codigo: '99999' });
ok(r.status === 'error' && r.codigo === 'PRUEBA', 'el código de PRUEBA no se guarda: «' + r.message + '»');
r = await conEnlace(K, { ...base, uid: 'corto', tipo: 'EPP' });
ok(r.status === 'error' && /identificador/.test(r.message), 'sin identificador (uid) no se guarda');
r = await conEnlace('A'.repeat(32), { ...base, uid: uid(), tipo: 'EPP' });
ok(r.http === 401 && r.codigo === 'ENLACE', 'con un enlace que no es el de la planta: 401 ENLACE');
const g = await fetch(A + '?action=SUP_INCIDENCIA&uid=sup-prueba-get&codigo=287&tipo=EPP', { headers: { 'X-Enlace': K } });
ok(g.status === 405, 'por GET no (un enlace en la dirección no levanta incidencias): ' + g.status);
ok(sql("SELECT COUNT(*) FROM accesos_incidencias") === '0', 'nada de eso quedó guardado');

// ── 3) Con el enlace: elige de la lista, comentario y foto ──
const hace10 = fecha(new Date(Date.now() - 10 * 60 * 1000));
const u1 = uid();
r = await conEnlace(K, { ...base, uid: u1, codigo: 'AVBA-0287', tipo: 'EPP', detalle: 'Sin casco en el área de izaje', capturado: hace10 }, JPG);
ok(r.status === 'success' && r.con_foto === true && r.persona === 'RAMIRO ESTEBAN VILLARREAL DUARTE' && r.message === 'Incidencia guardada: Mal uso del EPP · RAMIRO ESTEBAN VILLARREAL DUARTE.',
   'con el enlace se guarda (el QR del carnet «AVBA-0287», con foto): «' + r.message + '»');
const id1 = r.id;
r = await conEnlace(K, { ...base, uid: u1, codigo: '287', tipo: 'EPP' });
ok(r.status === 'success' && r.duplicado === true && r.id === id1, 'la misma incidencia otra vez (la cola reintenta): no se repite');
const fila = sql(`SELECT tipo, origen, lugar, usuario, usuario_nombre, codigo, nombre, capturado, foto LIKE 'incidencias/%', foto_mini <> '' FROM accesos_incidencias WHERE id = ${id1}`).split('\t');
ok(fila[0] === 'S_EPP' && fila[1] === 'supervisor' && fila[2] === 'SUPERVISIÓN', 'en la misma tabla que las de la caseta: tipo S_EPP, origen supervisor, lugar SUPERVISIÓN');
ok(fila[3] === '' && fila[4] === 'JUAN PÉREZ SUPERVISOR', 'sin cuenta (usuario vacío) y con el nombre que escribió el supervisor, en mayúsculas: ' + fila[4]);
ok(fila[5] === '00287' && fila[6] === 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'el ID como en la base (00287) y el nombre de la base');
ok(fila[7] === hace10, 'la hora es la del teléfono (también lo que se guardó sin señal): ' + fila[7]);
ok(fila[8] === '1' && fila[9] === '1', 'la foto (y su miniatura) en uploads/accesos/incidencias/: ésta sí se guarda en el servidor');
r = await conEnlace(K, { ...base, uid: uid(), codigo: '10077', tipo: 'TRABAJO', capturado: '2020-01-01 08:00:00' });
ok(r.status === 'success' && r.persona === '' && r.codigo === '10077' && /ID 10077/.test(r.message), 'un ID que no está en la base se guarda con su número: «' + r.message + '»');
const cap = sql(`SELECT capturado FROM accesos_incidencias WHERE id = ${r.id}`);
ok(cap.slice(0, 4) !== '2020', 'una hora imposible del teléfono se cambia por la de llegada: ' + cap);

// ── 4) Dónde se ve: «Buscar persona», la foto, la caseta (amarillo), la lista del turno y el tablero ──
r = await get('ACCESOS_PERSONA', 'tok-admin', { id: '287' });
const ip = (r.incidencias || [])[0] || {};
ok(ip.tipo_nombre === 'Mal uso del EPP' && ip.supervisor === true && ip.lugar === 'SUPERVISIÓN' && ip.con_foto === true && ip.nombre === 'JUAN PÉREZ SUPERVISOR',
   '«Buscar persona»: Mal uso del EPP, del supervisor, con su foto y quién la levantó');
ok(ip.puede_borrar === true, '…Administración la puede eliminar');
let f = await fetch(D + '?tipo=incidencia_foto&id=' + id1 + '&m=1&token=tok-admin');
ok(f.status === 200 && /image\/jpeg/.test(f.headers.get('content-type') || ''), 'Administración ve la foto (descargar.php)');
f = await fetch(D + '?tipo=incidencia_foto&id=' + id1 + '&token=tok-planta');
ok(f.status === 200, 'el administrador de la planta también');
f = await fetch(D + '?tipo=incidencia_foto&id=' + id1 + '&m=1&token=tok-punto1');
ok(f.status === 200, 'y la caseta (es la evidencia del supervisor, no la foto de una credencial)');
f = await fetch(D + '?tipo=incidencia_foto&id=' + id1 + '&token=tok-cliente');
ok(f.status === 403, 'el cliente no (403)');
r = await get('ACCESOS_ALERTAS_16H', 'tok-punto1', { incp_v: 'x' });
const ic = (r.incp || []).find(x => x.uid === u1) || {};
ok(ic.tipo === 'S_EPP' && ic.tn === 'Mal uso del EPP' && ic.sup === 1 && ic.por === 'JUAN PÉREZ SUPERVISOR' && ic.codigo === '00287',
   'la copia de la caseta la trae con su nombre (tn) y que es del supervisor (sup): la tableta la avisa en amarillo');
r = await get('ACCESOS_COPIA', 'tok-punto1', { desde_id: 0 });
const enCopia = (r.incidencias || []).find(x => x.uid === u1) || {};
ok(enCopia.tipo_nombre === 'Mal uso del EPP' && enCopia.supervisor === true, 'la lista del turno de las tabletas también (ACCESOS_COPIA)');
r = await get('TABLERO', 'tok-admin', { periodo: 'hoy' });
const tt = (r.incidencias_tipo || []).find(x => x.tipo === 'S_EPP') || {};
ok(r.status === 'success' && tt.nombre === 'Mal uso del EPP' && tt.n === 1, 'el tablero las cuenta con su propio tipo («Mal uso del EPP»: 1)');
const it0 = (r.incidencias || []).find(x => x.tipo === 'S_EPP') || {};
ok(it0.reporto === 'JUAN PÉREZ SUPERVISOR (supervisor)' && it0.nombre_tipo === 'Mal uso del EPP', '…y en su lista dice quién la levantó: «' + it0.reporto + '»');
ok((r.incidencias_tipo || []).some(x => x.tipo === 'ALCOHOLIMETRO'), '…los tipos de la caseta siguen ahí');
r = await post('TABLERO_EXCEL', 'tok-admin', { periodo: 'hoy' });
ok(r.status === 'success', 'el Excel del tablero se genera con ellas');

// ── 5) Las «fotos de credenciales de antes» no las cuentan ni las borran ──
r = await get('ACCESOS_FOTOS_SERVIDOR', 'tok-admin');
ok(r.status === 'success' && r.incidencias === 0 && r.total === 0, 'no cuentan como fotos de credenciales de antes (total 0)');
r = await post('ACCESOS_FOTOS_BORRAR', 'tok-admin', { confirmar: 1 });
ok(r.status === 'success' && sql(`SELECT foto <> '' FROM accesos_incidencias WHERE id = ${id1}`) === '1', 'borrar las fotos de credenciales de antes no toca la evidencia del supervisor');
f = await fetch(D + '?tipo=incidencia_foto&id=' + id1 + '&token=tok-admin');
ok(f.status === 200, '…su archivo sigue');

// ── 6) Con la cuenta del supervisor (o de Administración); los demás perfiles no ──
r = await post('CUENTA_CREAR', 'tok-admin', { usuario: 'sup.izajes', nombre: 'SUPERVISOR DE IZAJES', rol: 'SUPERVISOR', password: 'prueba-local-9' });
ok(r.status === 'success', 'se crea una cuenta de supervisor');
r = await post('LOGIN', '', { usuario: 'sup.izajes', password: 'prueba-local-9' });
const tokSup = r.token;
const u2 = uid();
r = await post('SUP_INCIDENCIA', tokSup, { uid: u2, codigo: '412', tipo: 'INSEGURO', detalle: 'Trabaja sobre la escalera sin arnés' });
ok(r.status === 'success' && /Acto inseguro · LUCIA/.test(r.message), 'con la cuenta del supervisor (sin foto): «' + r.message + '»');
ok(sql(`SELECT CONCAT(usuario, '|', usuario_nombre) FROM accesos_incidencias WHERE uid = '${u2}'`) === 'sup.izajes|SUPERVISOR DE IZAJES', '…a nombre de su cuenta');
r = await conEnlace(K, { action: 'SUP_INCIDENCIA_QUITAR', uid: u2 });
ok(r.status === 'error' && /primeras 18 horas/.test(r.message), 'con el enlace no se quita la que levantó una cuenta');
r = await post('SUP_INCIDENCIA', 'tok-admin', { uid: uid(), codigo: '287', tipo: 'SENAL' });
ok(r.status === 'success', 'Administración AVBA también puede (para probarla)');
r = await post('SUP_INCIDENCIA', 'tok-punto1', { uid: uid(), codigo: '287', tipo: 'EPP' });
ok(r.http === 403, 'el guardia no (403): ' + r.message);
r = await post('SUP_INCIDENCIA', 'tok-planta', { uid: uid(), codigo: '287', tipo: 'EPP' });
ok(r.http === 403 && /pantalla del supervisor/.test(r.message), 'el administrador de la planta tampoco (tiene la INCIDENCIA de la caseta): ' + r.message);
r = await post('SUP_INCIDENCIA', 'tok-cliente', { uid: uid(), codigo: '287', tipo: 'EPP' });
ok(r.http === 403, 'el cliente no (403)');
r = await post('ACCESO_INCIDENCIA', 'tok-punto1', { uid: uid(), codigo: '287', incidencia: 'S_EPP' });
ok(r.status === 'error' && /tipo de incidencia/.test(r.message), 'la caseta no puede mandar un tipo del supervisor');
r = await post('SUP_INCIDENCIA', 'tok-admin', { uid: uid(), codigo: '287', tipo: 'EPP' }, A, { 'X-Vista-Previa': 'rol:SUPERVISOR' });
ok(r.http === 403 && r.codigo === 'VISTA_PREVIA', 'en la vista previa de los perfiles no se guarda (403 VISTA_PREVIA)');
r = await get('CURSOS_CAJA', tokSup);
ok(r.status === 'success', 'el supervisor sigue consultando sus cursos');
r = await get('LISTAR_ACCESOS', tokSup);
ok(r.http === 403 && /cursos de cada persona y levanta incidencias/.test(r.message), '…y nada más (403): ' + r.message);

// ── 7) Una opción que se quitó de la regla: lo levantado sale «Reporte del supervisor» ──
sql(`INSERT INTO accesos_incidencias (uid, tipo, detalle, fecha, capturado, recibido, turno_fecha, turno, lugar, codigo, nombre, origen, usuario, usuario_nombre)
     VALUES ('sup-prueba-vieja', 'S_RUIDO', 'Opción que ya no está', CURDATE(), NOW(), NOW(), CURDATE(), 'D', 'SUPERVISIÓN', '00412', 'LUCIA FERNANDA OCHOA MIRELES', 'supervisor', '', 'X')`);
r = await get('ACCESOS_PERSONA', 'tok-admin', { id: '412' });
ok((r.incidencias || []).some(x => x.uid === 'sup-prueba-vieja' && x.tipo_nombre === 'Reporte del supervisor'), 'una opción que ya no está en la regla: «Reporte del supervisor»');

// ── 8) Quitar (lo anotado por error): con el enlace, la que se levantó con el enlace; su foto se borra ──
const archivo = sql(`SELECT foto FROM accesos_incidencias WHERE id = ${id1}`);
r = await conEnlace(K, { action: 'SUP_INCIDENCIA_QUITAR', uid: u1 });
ok(r.status === 'success' && sql(`SELECT COUNT(*) FROM accesos_incidencias WHERE uid = '${u1}'`) === '0', 'el supervisor la quita (sus primeras 18 h): «' + r.message + '»');
ok(!execSync(`ls /tmp/ca-plantas/controlaccesos-cdu/uploads/accesos/${archivo} 2>/dev/null || true`).toString().trim(), '…y su foto se borra del servidor');
r = await conEnlace(K, { action: 'SUP_INCIDENCIA_QUITAR', uid: u1 });
ok(r.status === 'success' && r.ya_no_estaba === true, 'quitarla otra vez: «ya no estaba»');
r = await post('INCIDENCIA_ELIMINAR', 'tok-admin', { id: +sql(`SELECT id FROM accesos_incidencias WHERE uid = '${u2}'`) });
ok(r.status === 'success', 'Administración elimina cualquiera (como las de la caseta)');

// ── 9) ATC no tiene supervisores ──
r = await post('SUP_INCIDENCIA', 'tok-admin', { uid: uid(), codigo: '287', tipo: 'EPP' }, AT);
ok(r.status === 'error' && /En la planta ATC no hay supervisores/.test(r.message), 'ATC: «' + r.message + '»');
r = await conEnlace(K, { ...base, uid: uid(), tipo: 'EPP' }, null, AT);
ok(r.http === 401 && r.codigo === 'ENLACE', 'ATC: el enlace de CDU no sirve ahí (401)');
ok(sql('SELECT COUNT(*) FROM accesos_incidencias', 'ca_prueba') === '0', 'ATC: nada guardado');

console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTODO BIEN');
process.exit(fallas ? 1 : 0);
