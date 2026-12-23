// Las fotos de las credenciales se guardan SÓLO en los teléfonos: el servidor no guarda ninguna (ni de entradas y salidas
// ni de incidencias), aunque un teléfono se la mande. Sin ID no hay registro. Lo único que se sube es la foto del pase de
// un permiso, que no es una credencial. Las fotos de antes que sigan en el servidor las borra Administración AVBA.
// Datos inventados.
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
const B = 'http://localhost:8794/controlaccesos-cdu/';
const A = B + 'api/index.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const get = async (accion, tok, q = {}) => {
  const r = await fetch(A + '?' + new URLSearchParams({ ...q, action: accion }), { headers: { Authorization: 'Bearer ' + tok } });
  return Object.assign(await r.json(), { http: r.status });
};
const post = async (accion, tok, payload = {}) => {
  const r = await fetch(A, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json(), { http: r.status });
};
// Una foto JPEG de verdad (la hace Python con Pillow), como la que tomaría el teléfono
const jpg = execSync(`python3 -c "
import io,sys
from PIL import Image
b=io.BytesIO(); Image.new('RGB',(480,640),(29,95,168)).save(b,'JPEG'); sys.stdout.buffer.write(b.getvalue())"`);
const conFoto = async (tok, campos) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.append(k, v);
  fd.append('foto', new Blob([jpg], { type: 'image/jpeg' }), 'credencial.jpg');
  const r = await fetch(A, { method: 'POST', headers: { Authorization: 'Bearer ' + tok }, body: fd });
  return Object.assign(await r.json(), { http: r.status });
};
const U = 'uploads/accesos/';
const archivos = sub => execSync(`find "${U}${sub}" -type f 2>/dev/null | wc -l`).toString().trim();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });

(async () => {
  execSync(`rm -rf "${U}fotos" "${U}pdf"`);            // carpeta local de pruebas
  // ── 1) Lo nuevo: ninguna foto de credencial se guarda en el servidor ──
  let r = await conFoto('tok-punto1', { action: 'ACCESO_REGISTRAR', uid: 'foto-reg-0000001', tipo: 'entrada', capturado: `${hoy} 07:00:00`, codigo: '00287', origen: 'tarjeta' });
  ok(r.status === 'success' && sql("SELECT CONCAT(codigo, '|', foto, '|', foto_mini) FROM accesos_registros WHERE uid='foto-reg-0000001'") === '00287||' && archivos('fotos') === '0',
     'una entrada que llega con la foto de la credencial: se guarda el registro, la foto NO');
  r = await conFoto('tok-punto1', { action: 'ACCESO_REGISTRAR', uid: 'foto-reg-0000002', tipo: 'entrada', capturado: `${hoy} 07:01:00` });
  ok(r.status === 'error' && r.codigo === 'SIN_ID' && /no se guardan en el servidor/.test(r.message) && sql("SELECT COUNT(*) FROM accesos_registros WHERE uid='foto-reg-0000002'") === '0' && archivos('fotos') === '0',
     'sólo la foto (sin ID) ya no es un registro: ' + r.message);
  r = await conFoto('tok-punto1', { action: 'ACCESO_INCIDENCIA', uid: 'foto-inc-0000001', incidencia: 'CONDUCTA', capturado: `${hoy} 07:02:00`, codigo: '00287' });
  ok(r.status === 'success' && sql("SELECT CONCAT(foto, '|', foto_mini) FROM accesos_incidencias WHERE uid='foto-inc-0000001'") === '|' && archivos('fotos') === '0', 'la foto de una incidencia tampoco se guarda');
  r = await conFoto('tok-punto1', { action: 'ACCESO_INCIDENCIA', uid: 'foto-inc-0000002', incidencia: 'CONDUCTA', capturado: `${hoy} 07:03:00` });
  ok(r.status === 'error' && /quién es/.test(r.message) && archivos('fotos') === '0', 'una incidencia sólo con foto no se acepta (hace falta su ID o su nombre): ' + r.message);
  r = await get('LISTAR_ACCESOS', 'tok-admin', { turnos: `${hoy}-D`, limite: 50 });
  ok(r.registros.every(x => x.con_foto === false) && r.incidencias.every(x => !x.con_foto), 'en las listas, ningún registro ni incidencia con foto');
  r = await get('ACCESOS_TARJETA_REGLAS', 'tok-punto1');
  ok(r.status === 'success' && r.reglas.subirFotos === undefined && r.reglas.diasFotosLocales > 0, 'ya no hay regla para subir las fotos (sólo cuántos días las guarda el teléfono: ' + r.reglas.diasFotosLocales + ')');
  // Lo único que se sube: la foto del pase de un permiso (no es una credencial; la deben ver los demás guardias)
  r = await conFoto('tok-punto1', { action: 'PERMISO_AGREGAR', codigo: '287', tipos: 'HERRAMIENTA', detalle: 'Pulidora', uid: 'foto-perm-0000001' });
  const pase = sql("SELECT foto FROM personal_permisos WHERE uid='foto-perm-0000001'");
  ok(r.status === 'success' && /^permisos\//.test(pase) && existsSync(U + pase) && archivos('fotos') === '0', 'la foto del pase de un permiso sí se guarda (aparte, en permisos/): ' + pase);

  // ── 2) Las fotos de ANTES (subidas cuando se permitía) y los PDF de fotos: Administración AVBA las borra ──
  mkdirSync(U + 'fotos/2026/01', { recursive: true }); mkdirSync(U + 'pdf', { recursive: true });
  for (const n of ['vieja-reg.jpg', 'vieja-reg_m.jpg', 'vieja-inc.jpg', 'vieja-inc_m.jpg', 'suelta.jpg']) writeFileSync(U + 'fotos/2026/01/' + n, jpg);
  sql(`INSERT INTO accesos_registros (uid,tipo,fecha,capturado,recibido,lugar,foto,foto_mini,usuario,usuario_nombre,turno_fecha,turno,nombre,codigo,origen)
       VALUES ('foto-vieja-0000001','entrada','2026-01-05','2026-01-05 06:10:00','2026-01-05 06:10:02','ACCESO','fotos/2026/01/vieja-reg.jpg','fotos/2026/01/vieja-reg_m.jpg','punto1','CASETA','2026-01-05','D','','','foto')`);
  sql(`UPDATE accesos_incidencias SET foto='fotos/2026/01/vieja-inc.jpg', foto_mini='fotos/2026/01/vieja-inc_m.jpg' WHERE uid='foto-inc-0000001'`);
  const pdfFotos = U + 'pdf/ACCESOS_2026-01-05-D_ACCESO_ambos_p1_1767600000.pdf', pdfDatos = U + 'pdf/ACCESOS_2026-01-05-D_ACCESO_datos_1767600000.pdf';
  writeFileSync(pdfFotos, '%PDF-1.4 fotos'); writeFileSync(pdfDatos, '%PDF-1.4 datos');
  r = await get('ACCESOS_FOTOS_SERVIDOR', 'tok-punto1');
  ok(r.http === 403, 'el guardia no consulta las fotos del servidor');
  r = await get('ACCESOS_FOTOS_SERVIDOR', 'tok-cliente');
  ok(r.http === 403, 'el cliente tampoco');
  r = await get('ACCESOS_FOTOS_SERVIDOR', 'tok-planta');
  ok(r.status === 'success' && r.total === 3 && r.puede_borrar === false, 'el administrador de la planta ve cuántas quedan, pero no las borra');
  r = await get('ACCESOS_FOTOS_SERVIDOR', 'tok-admin');
  ok(r.status === 'success' && r.registros === 1 && r.incidencias === 1 && r.pdf === 1 && r.total === 3 && r.puede_borrar === true, 'Administración AVBA: 1 registro, 1 incidencia y 1 PDF de fotos de antes');
  r = await post('ACCESOS_FOTOS_BORRAR', 'tok-planta', { confirmar: 1 });
  ok(r.status === 'error' && archivos('fotos') === '5', 'el administrador de la planta no las borra: ' + r.message);
  r = await post('ACCESOS_FOTOS_BORRAR', 'tok-punto1', { confirmar: 1 });
  ok(r.http === 403 && archivos('fotos') === '5', 'el guardia tampoco');
  r = await get('ACCESOS_FOTOS_BORRAR', 'tok-admin', { confirmar: 1 });
  ok(r.http === 405 && archivos('fotos') === '5', 'por GET no se borra nada');
  r = await post('ACCESOS_FOTOS_BORRAR', 'tok-admin', {});
  ok(r.status === 'error' && archivos('fotos') === '5', 'sin confirmar no se borra nada: ' + r.message);
  r = await post('ACCESOS_FOTOS_BORRAR', 'tok-admin', { confirmar: 1 });
  ok(r.status === 'success' && r.registros === 2 && r.pdf === 1, 'Administración AVBA las borra: ' + r.message);
  ok(archivos('fotos') === '0' && !existsSync(pdfFotos), 'ya no queda ninguna foto de credencial en el servidor, ni el PDF de fotos');
  ok(existsSync(pdfDatos) && existsSync(U + pase), 'el PDF de datos (sin fotos) y la foto del pase del permiso se quedan');
  ok(sql("SELECT COUNT(*) FROM accesos_registros WHERE foto <> '' OR foto_mini <> ''") === '0' && sql("SELECT COUNT(*) FROM accesos_incidencias WHERE foto <> '' OR foto_mini <> ''") === '0'
     && sql("SELECT COUNT(*) FROM accesos_registros WHERE uid IN ('foto-vieja-0000001', 'foto-reg-0000001')") === '2' && sql("SELECT COUNT(*) FROM accesos_incidencias WHERE uid='foto-inc-0000001'") === '1',
     'los registros y las incidencias siguen ahí, ya sin foto');
  r = await get('ACCESOS_FOTOS_SERVIDOR', 'tok-admin');
  ok(r.total === 0, 'y la cuenta queda en cero');
  const d = await fetch(B + `descargar.php?tipo=acceso_foto&id=${sql("SELECT id FROM accesos_registros WHERE uid='foto-vieja-0000001'")}&token=tok-admin`);
  ok(d.status === 404, 'la foto que ya se borró no se puede descargar');

  console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
