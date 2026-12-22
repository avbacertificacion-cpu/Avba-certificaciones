// EL CONTROL DOCUMENTAL (fase 1; api/Documental.php, cuidado 51). Pedido del usuario (21/12/2026): «Necesito que prepares todo para una
// nueva planta, quantum tamazunchale, todo lo que ya tenemos inclusive el control documental»; la revisión la hace AVBA. Sólo en la planta
// con la regla documental (TMZ): Administración AVBA da de alta a cada empresa con su cuenta (PROVEEDOR) y la lista de documentos que se
// piden; la empresa registra a su personal y sube sus documentos en partes; la revisión documental (REVISOR) los aprueba, observa o rechaza y
// a la empresa le llega un aviso por correo (un servidor de correo de PRUEBA: smtp_falso.mjs). Con las TRES plantas
// (PLANTAS_TMZ=1 bash tests/referencia/plantas.sh). Empresas, personas, CURP y correos inventados.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { smtpFalso } from './smtp_falso.mjs';

const B = 'http://localhost:8796/';
const ATC = B + 'controlaccesos/', CDU = B + 'controlaccesos-cdu/', TMZ = B + 'controlaccesos-tmz/';
const PUERTO_SMTP = 2527, DE = 'certificaciones@avba.com.mx';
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
const hoja = async (tok, uid, n, archivo, nombre = 'hoja.jpg', tipo = 'image/jpeg') => {
  const fd = new FormData();
  fd.append('action', 'DOC_ARCHIVO'); fd.append('uid', uid); fd.append('n', String(n));
  fd.append('archivo', new Blob([archivo], { type: tipo }), nombre);
  const r = await fetch(TMZ + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer ' + tok }, body: fd });
  return Object.assign(await r.json().catch(() => ({})), { http: r.status });
};
const login = async (raiz, usuario, password) => post(raiz, 'LOGIN', '', { usuario, password });
const ahoraMx = () => new Date().toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' }).replace('T', ' ');
const hoy = ahoraMx().slice(0, 10);
const masDias = (f, n) => new Date(Date.parse(f + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const D = fs.mkdtempSync(path.join(os.tmpdir(), 'documental-'));
const imagen = (w, h, nombre) => { const f = path.join(D, nombre); execSync(`php -r '$i=imagecreatetruecolor(${w},${h});imagefill($i,0,0,imagecolorallocate($i,240,240,240));imagestring($i,5,20,20,"DOCUMENTO DE PRUEBA",0);imagejpeg($i,"${f}",85);'`); return fs.readFileSync(f); };
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
// La CURP inventada con su dígito verificador (la regla de RENAPO) y un NSS inventado con el suyo
const DIC = '0123456789ABCDEFGHIJKLMN#OPQRSTUVWXYZ';
const curp = c17 => { let s = 0; for (let i = 0; i < 17; i++) s += DIC.indexOf(c17[i]) * (18 - i); return c17 + ((10 - (s % 10)) % 10); };
const nss = n10 => { let s = 0; for (let i = 0; i < 10; i++) { let d = +n10[i]; if (i % 2) { d *= 2; if (d > 9) d -= 9; } s += d; } return n10 + ((10 - (s % 10)) % 10); };
const C1 = curp('VIDR850312HNLLRM0'), C2 = curp('GOPM900101MDFNRR0'), C3 = curp('LOHJ781120HTSPRN0');
const C1_MAL = C1.slice(0, 17) + ((+C1[17] + 1) % 10);

const smtp = await smtpFalso({ puerto: PUERTO_SMTP });
try {
  // El correo de salida: el del «Sistema de Gestión» de prueba (como api_correo_test.mjs)
  root(`DROP DATABASE IF EXISTS ca_prueba_gestion; CREATE DATABASE ca_prueba_gestion CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
        GRANT ALL ON ca_prueba_gestion.* TO 'prueba'@'127.0.0.1'; FLUSH PRIVILEGES;`);
  sql(`CREATE TABLE avba_smtp_config (id INT PRIMARY KEY, host VARCHAR(190), port INT, encryption VARCHAR(10), username VARCHAR(190), password VARCHAR(190),
         from_email VARCHAR(190), from_name VARCHAR(190), firma_nombre VARCHAR(190), firma_web VARCHAR(190), firma_html TEXT);
       INSERT INTO avba_smtp_config VALUES (1, '127.0.0.1', ${PUERTO_SMTP}, 'ninguna', '${DE}', 'clave-smtp-documental', '${DE}', 'AVBA', 'AVBA Inspections de prueba', '', '')`, 'ca_prueba_gestion');
  fs.mkdirSync(path.dirname(CONFIG_GESTION), { recursive: true });
  fs.writeFileSync(CONFIG_GESTION, `<?php\ndefine('DB_HOST', '127.0.0.1');\ndefine('DB_NAME', 'ca_prueba_gestion');\ndefine('DB_USER', 'prueba');\ndefine('DB_PASS', 'prueba');\n`);

  // ── 1) Sólo en TMZ ──
  let r = await get(ATC, 'DOC_TIPOS', 'tok-admin');
  ok(r.status === 'error' && /ATC no está el control documental/.test(r.message), 'ATC no tiene el control documental: «' + r.message + '»');
  r = await get(CDU, 'DOC_MIO', 'tok-admin');
  ok(r.status === 'error' && /CDU no está/.test(r.message), 'CDU tampoco');
  r = await post(CDU, 'CUENTA_CREAR', 'tok-admin', { usuario: 'cdu.revision', nombre: 'Revisión', rol: 'REVISOR', password: 'revision-123' });
  ok(r.status === 'error' && /no existe en la planta CDU/.test(r.message), 'el perfil de la revisión documental no existe en CDU');
  r = await get(TMZ, 'CUENTAS_LISTAR', 'tok-admin');
  ok(r.perfiles_planta.includes('REVISOR') && r.perfiles_planta.includes('PROVEEDOR'), 'en TMZ existen la revisión documental y el proveedor');

  // ── 2) Las cuentas: la revisión se crea en Cuentas; el proveedor, en el control documental ──
  r = await post(TMZ, 'CUENTA_CREAR', 'tok-admin', { usuario: 'tmz.proveedor', nombre: 'Proveedor', rol: 'PROVEEDOR', password: 'proveedor-123' });
  ok(r.status === 'error' && /Control documental → Empresas/.test(r.message), 'una cuenta de proveedor no se crea en Cuentas: «' + r.message + '»');
  r = await post(TMZ, 'CUENTA_CREAR', 'tok-admin', { usuario: 'tmz.revisora', nombre: 'Laura Revisora', rol: 'REVISOR', password: 'revisora-123' });
  ok(r.status === 'success', 'la cuenta de la revisión documental se crea en Cuentas');
  r = await login(TMZ, 'tmz.revisora', 'revisora-123');
  const REV = r.token;
  ok(r.status === 'success' && r.rol === 'REVISOR' && r.llave_envio === '', 'la revisión entra (sin llave de subida)');

  // ── 3) La lista de documentos que se piden ──
  r = await post(TMZ, 'DOC_TIPOS_TIPICOS', REV, {});
  ok(r.http === 403, 'la lista la cambia sólo Administración AVBA (la revisión: 403)');
  r = await post(TMZ, 'DOC_TIPOS_TIPICOS', 'tok-admin', {});
  ok(r.status === 'success' && r.agregados === 16, 'la lista típica: 16 documentos (' + r.message + ')');
  r = await post(TMZ, 'DOC_TIPOS_TIPICOS', 'tok-admin', {});
  ok(r.status === 'success' && r.agregados === 0, 'otra vez: no se repiten');
  r = await post(TMZ, 'DOC_TIPO_GUARDAR', 'tok-admin', { ambito: 'P', nombre: 'Certificado médico', vigencia: 'N' });
  ok(r.status === 'error' && /Ya está/.test(r.message), 'un documento con el mismo nombre no se repite');
  r = await post(TMZ, 'DOC_TIPO_GUARDAR', 'tok-admin', { ambito: 'P', nombre: 'Licencia de operador de montacargas', vigencia: 'D' });
  ok(r.status === 'error' && /cuántos días/.test(r.message), 'si vale un tiempo, cuántos días');
  r = await post(TMZ, 'DOC_TIPO_GUARDAR', 'tok-admin', { ambito: 'P', nombre: 'Licencia de operador de montacargas', vigencia: 'V', actividad: 'operación de montacargas', paginas: 1 });
  ok(r.status === 'success', 'un documento nuevo, sólo para una actividad');
  r = await post(TMZ, 'DOC_TIPO_GUARDAR', 'tok-admin', { ambito: 'P', nombre: 'Licencia federal de conducir', vigencia: 'V', actividad: 'TRABAJOS  EN ALTURA', paginas: 2 });
  r = await get(TMZ, 'DOC_TIPOS', REV);
  const T = Object.fromEntries(r.tipos.map(t => [t.nombre, t]));
  ok(r.status === 'success' && r.tipos.length === 18 && r.administra === false, 'la revisión ve la lista (sin cambiarla): ' + r.tipos.length);
  ok(T['Licencia federal de conducir'].actividad === 'Trabajos en altura', 'la actividad se escribe como la que ya existe («Trabajos en altura»)');
  ok(r.actividades.join('|') === 'Espacios confinados|Izaje y maniobras|operación de montacargas|Trabajos en altura|Trabajos en caliente', 'las actividades: ' + r.actividades.join(', '));
  ok(T['Opinión de cumplimiento del SAT (32-D)'].vigencia_texto === 'Vale 30 días desde su fecha' && T['Constancia de situación fiscal'].vigencia_texto === 'Vale 3 meses desde su fecha'
     && T['Certificado médico'].vigencia_texto === 'Vale 1 año desde su fecha', 'cuánto vale cada uno, en palabras');
  r = await post(TMZ, 'DOC_TIPO_GUARDAR', 'tok-admin', { id: T['Licencia federal de conducir'].id, activo: 0 });
  ok(r.status === 'success' && /Ya no se pide/.test(r.message), 'un documento se deja de pedir');

  // ── 4) Las empresas y su cuenta ──
  r = await post(TMZ, 'DOC_EMPRESA_GUARDAR', REV, { nombre: 'Montajes de Prueba' });
  ok(r.status === 'error', 'las empresas las da de alta sólo Administración AVBA');
  r = await post(TMZ, 'DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'Montajes de Prueba', rfc: 'ABC12', correos: '' });
  ok(r.status === 'error' && /RFC/.test(r.message), 'un RFC mal escrito');
  r = await post(TMZ, 'DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'Montajes de Prueba', correos: 'no-es-correo' });
  ok(r.status === 'error' && /no es un correo/.test(r.message), 'un correo mal escrito');
  r = await post(TMZ, 'DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'Montajes de Prueba', usuario: 'montajes.prueba', password: 'corta' });
  ok(r.status === 'error' && /8 caracteres/.test(r.message) && sql("SELECT COUNT(*) FROM doc_empresas") === '0', 'si la cuenta no se puede crear, la empresa tampoco (las dos o ninguna)');
  r = await post(TMZ, 'DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'Montajes de Prueba S.A. de C.V.', rfc: 'MDP010203AB1', correos: 'documentos@montajes-prueba.com, rh@montajes-prueba.com',
                                                            contacto: 'Ana Contreras', usuario: 'montajes.prueba', password: 'proveedor-123' });
  const E1 = r.id;
  ok(r.status === 'success' && /montajes\.prueba/.test(r.message), 'la empresa con su cuenta: «' + r.message + '»');
  r = await post(TMZ, 'DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'MONTAJES DE PRUEBA SA DE CV' });
  ok(r.status === 'error' && /Ya está la empresa/.test(r.message), 'la misma empresa escrita distinto no se repite');
  r = await post(TMZ, 'DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'Andamios del Golfo', usuario: 'andamios.golfo', password: 'proveedor-456' });
  const E2 = r.id;
  r = await login(TMZ, 'montajes.prueba', 'proveedor-123');
  const P1 = r.token;
  ok(r.status === 'success' && r.rol === 'PROVEEDOR' && r.llave_envio === '', 'el proveedor entra (sin llave de subida)');
  const P2 = (await login(TMZ, 'andamios.golfo', 'proveedor-456')).token;
  r = await post(ATC, 'LOGIN', '', { usuario: 'montajes.prueba', password: 'proveedor-123' });
  ok(r.status === 'error' && r.codigo === 'OTRA_PLANTA' && r.planta === 'tmz', 'desde otra planta, el inicio de sesión lo lleva a TMZ');

  // ── 5) Lo que no puede pedir cada perfil ──
  for (const a of ['DOC_EMPRESAS', 'DOC_COLA', 'DOC_TIPOS', 'PADRON_CAJA', 'ACCESOS_PERSONA', 'TABLERO', 'LLAVE_ENVIO'])
    { r = await get(TMZ, a, P1); if (r.http !== 403) ok(false, 'el proveedor no pide ' + a + ' (' + r.http + ')'); }
  ok(true, 'el proveedor sólo pide lo suyo (las demás acciones: 403)');
  for (const a of ['DOC_EMPRESA_GUARDAR', 'DOC_TIPO_GUARDAR', 'DOC_CUENTA_CREAR', 'PADRON_CAJA', 'CUENTAS_LISTAR', 'ACCESO_REGISTRAR', 'DOC_MIO'])
    { r = await post(TMZ, a, REV, {}); if (r.http !== 403 && r.status !== 'error') ok(false, 'la revisión no hace ' + a); }
  ok(true, 'la revisión no crea empresas, cuentas ni la lista, ni toca la caseta');
  r = await get(TMZ, 'DOC_EMPRESAS', 'tok-planta');
  ok(r.status === 'success' && r.gestiona === true && r.administra === false, 'el administrador de la planta ve las empresas (y las lleva: api_documental_planta_test.mjs)');
  r = await get(TMZ, 'DOC_COLA', 'tok-planta');
  ok(r.http === 403 && /son de AVBA/.test(r.message), 'pero la revisión es de AVBA (403)');
  r = await get(TMZ, 'DOC_REVISAR', 'tok-admin', { id: 1 });
  ok(r.http === 405, 'revisar va sólo por POST');

  // ── 6) Su personal ──
  r = await get(TMZ, 'DOC_MIO', P1);
  ok(r.status === 'success' && r.empresa.nombre === 'Montajes de Prueba S.A. de C.V.' && r.req.length === 8 && r.personas.length === 0 && r.resumen.documentos.faltan === 8,
     'el portal: su empresa, 8 documentos que faltan, sin personal');
  r = await post(TMZ, 'DOC_PERSONA_GUARDAR', P1, { nombre: 'Ramiro Esteban Villarreal Duarte', curp: C1_MAL, puesto: 'Soldador' });
  ok(r.status === 'error' && /dígito verificador/.test(r.message), 'una CURP con el último número mal: «' + r.message + '»');
  r = await post(TMZ, 'DOC_PERSONA_GUARDAR', P1, { nombre: 'Ramiro Esteban Villarreal Duarte', curp: C1, puesto: 'Soldador', nss: '12345678901' });
  ok(r.status === 'error' && /NSS/.test(r.message), 'un NSS con el último número mal');
  r = await post(TMZ, 'DOC_PERSONA_GUARDAR', P1, { nombre: 'Ramiro', curp: C1, puesto: 'Soldador' });
  ok(r.status === 'error' && /nombre completo/.test(r.message), 'el nombre completo');
  r = await post(TMZ, 'DOC_PERSONA_GUARDAR', P1, { nombre: 'Ramiro Esteban Villarreal Duarte', curp: C1, puesto: 'Soldador', actividades: ['Buceo'] });
  ok(r.status === 'error' && /actividades/.test(r.message), 'una actividad que no pide documentos');
  r = await post(TMZ, 'DOC_PERSONA_GUARDAR', P1, { nombre: 'Ramiro Esteban Villarreal Duarte', curp: C1.toLowerCase(), nss: nss('1234567890'), puesto: 'Soldador', actividades: ['trabajos en altura'] });
  const R1 = r.persona;
  ok(r.status === 'success' && R1.nombre === 'RAMIRO ESTEBAN VILLARREAL DUARTE' && R1.curp === C1 && R1.actividades.join() === 'Trabajos en altura' && R1.req.length === 5,
     'se registra (5 documentos: los 4 de todos y el DC-3 de alturas)');
  r = await post(TMZ, 'DOC_PERSONA_GUARDAR', P1, { nombre: 'Otro Nombre Igual', curp: C1, puesto: 'Soldador' });
  ok(r.status === 'error' && /Ya está registrada esa CURP/.test(r.message), 'la misma CURP en la misma empresa');
  r = await post(TMZ, 'DOC_PERSONA_GUARDAR', P2, { nombre: 'Ramiro Esteban Villarreal Duarte', curp: C1, puesto: 'Soldador' });
  ok(r.status === 'error' && /otra empresa: comunícate con AVBA/.test(r.message) && !/Montajes/.test(r.message), 'la misma CURP en otra empresa (sin decir cuál)');
  r = await post(TMZ, 'DOC_PERSONA_GUARDAR', 'tok-admin', { empresa_id: E2, nombre: 'Ramiro Esteban Villarreal Duarte', curp: C1, puesto: 'Soldador' });
  ok(r.status === 'error' && /Montajes de Prueba/.test(r.message), 'a Administración sí le dice en cuál');
  r = await post(TMZ, 'DOC_PERSONA_GUARDAR', P1, { nombre: 'María Gómez Pérez', curp: C2, puesto: 'Soldador' });
  const R2 = r.persona;
  r = await get(TMZ, 'DOC_PERSONA', P2, { id: R1.id });
  ok(r.status === 'error' && /otra empresa/.test(r.message), 'una empresa no ve el personal de otra');

  // ── 7) Subir: los datos y después cada hoja ──
  const INE = T['Identificación oficial (INE)'], SAT = T['Opinión de cumplimiento del SAT (32-D)'], DC3 = T['DC-3 Trabajos en altura'], ACTA = T['Acta constitutiva'];
  r = await post(TMZ, 'DOC_SUBIR', P1, { uid: 'u-dc3-maria-01', persona_id: R2.id, tipo_id: DC3.id, fecha: hoy, archivos: 1 });
  ok(r.status === 'error' && /no se le pide/.test(r.message), 'a quien no hace trabajos en altura no se le pide su DC-3');
  r = await post(TMZ, 'DOC_SUBIR', P1, { uid: 'u-ine-ramiro-01', persona_id: R1.id, tipo_id: INE.id, archivos: 2 });
  ok(r.status === 'error' && /hasta cuándo vale/.test(r.message), 'la INE: hasta cuándo vale');
  r = await post(TMZ, 'DOC_SUBIR', P1, { uid: 'u-ine-ramiro-01', persona_id: R1.id, tipo_id: INE.id, vence: masDias(hoy, -1), archivos: 2 });
  ok(r.status === 'error' && /ya venció/.test(r.message), 'una INE vencida no se sube');
  r = await post(TMZ, 'DOC_SUBIR', P1, { uid: 'u-sat-01', tipo_id: SAT.id, fecha: masDias(hoy, -40), archivos: 1 });
  ok(r.status === 'error' && /ya venció/.test(r.message), 'una opinión del SAT de hace 40 días ya venció (vale 30)');
  r = await post(TMZ, 'DOC_SUBIR', P1, { uid: 'u-sat-01', tipo_id: SAT.id, fecha: masDias(hoy, 1), archivos: 1 });
  ok(r.status === 'error' && /después de hoy/.test(r.message), 'ni con fecha de mañana');
  r = await post(TMZ, 'DOC_SUBIR', P1, { uid: 'u-ine-ramiro-01', persona_id: R1.id, tipo_id: INE.id, vence: masDias(hoy, 900), archivos: 2, nota: 'Frente y reverso' });
  ok(r.status === 'success' && r.esperados === 2 && r.faltan.join() === '1,2', 'la INE: primero los datos (faltan sus 2 hojas)');
  r = await hoja(P1, 'u-ine-ramiro-01', 1, imagen(3000, 2000, 'ine1.jpg'), 'ine1.jpg');
  ok(r.status === 'success' && r.faltan.join() === '2' && !r.completo, 'la hoja 1 (una foto muy grande se achica)');
  r = await get(TMZ, 'DOC_COLA', REV);
  ok(r.total === 0, 'a medias no llega a la revisión');
  r = await hoja(P2, 'u-ine-ramiro-01', 2, imagen(800, 600, 'x.jpg'));
  ok(r.status === 'error' && /otra empresa/.test(r.message), 'otra empresa no le sube hojas');
  r = await hoja(P1, 'u-ine-ramiro-01', 2, Buffer.from('esto no es una foto'), 'nota.txt', 'text/plain');
  ok(r.status === 'error' && /foto .* o un PDF/.test(r.message), 'un archivo que no es foto ni PDF');
  r = await hoja(P1, 'u-ine-ramiro-01', 2, imagen(1600, 1000, 'ine2.jpg'), 'ine2.jpg');
  ok(r.status === 'success' && r.completo && /en revisión/.test(r.message), 'la hoja 2: completo, ya está en revisión');
  r = await hoja(P1, 'u-ine-ramiro-01', 2, imagen(1600, 1000, 'ine2.jpg'), 'ine2.jpg');
  ok(r.status === 'success' && r.ya, 'la misma hoja otra vez no se repite');
  r = await post(TMZ, 'DOC_SUBIR', P1, { uid: 'u-ine-ramiro-01', persona_id: R1.id, tipo_id: INE.id, vence: masDias(hoy, 900), archivos: 2 });
  ok(r.status === 'success' && r.ya && r.completo, 'el mismo documento otra vez (la pantalla reintenta): ya estaba');
  const dims = sql("SELECT ruta FROM doc_hojas ORDER BY id LIMIT 1");
  const tam = execSync(`php -r 'print_r(getimagesize("/tmp/ca-plantas/controlaccesos-tmz/uploads/accesos/${dims}")[0]);'`).toString();
  ok(+tam <= 2400, 'la foto de 3000 px quedó de ' + tam + ' px');
  r = await post(TMZ, 'DOC_SUBIR', P1, { uid: 'u-sat-02', tipo_id: SAT.id, fecha: masDias(hoy, -5), archivos: 1 });
  await hoja(P1, 'u-sat-02', 1, PDF, 'opinion.pdf', 'application/pdf');
  r = await post(TMZ, 'DOC_SUBIR', P1, { uid: 'u-acta-01', tipo_id: ACTA.id, archivos: 1 });
  await hoja(P1, 'u-acta-01', 1, imagen(900, 1200, 'acta.jpg'), 'acta.jpg');
  r = await get(TMZ, 'DOC_MIO', P1);
  const reqSat = r.req.find(x => x.tipo_id === SAT.id);
  ok(reqSat.estado === 'revision' && reqSat.nuevo.vence === masDias(hoy, 25), 'el SAT: en revisión, con su vencimiento calculado (su fecha + 30 días)');

  // ── 8) Las hojas en descargar.php ──
  const idHoja = +sql("SELECT h.id FROM doc_hojas h JOIN doc_documentos d ON d.id = h.documento_id WHERE d.uid = 'u-ine-ramiro-01' AND h.n = 1");
  const baja = async (tok, extra = '') => (await fetch(TMZ + 'descargar.php?tipo=doc_hoja&id=' + idHoja + extra + '&token=' + tok)).status;
  ok(await baja(P1) === 200 && await baja(P1, '&m=1') === 200, 'el proveedor ve sus hojas (y su miniatura)');
  ok(await baja(P2) === 404, 'otra empresa no');
  ok(await baja(REV) === 200 && await baja('tok-admin') === 200, 'la revisión y Administración sí');
  ok(await baja('tok-planta') === 200 && await baja('tok-punto1') === 404, 'el administrador de la planta también (sube por las empresas); el guardia no');
  ok(await baja('tok-cliente') === 403, 'el cliente no baja nada');

  // ── 9) La revisión ──
  r = await get(TMZ, 'DOC_COLA', REV);
  const cola = r.cola;
  ok(r.total === 3 && cola[0].uid === 'u-ine-ramiro-01' && cola[0].persona === 'RAMIRO ESTEBAN VILLARREAL DUARTE' && cola[0].curp === C1 && cola[0].hojas.length === 2,
     'la fila: 3 documentos, lo más viejo primero, con la persona y sus hojas');
  const dIne = cola.find(x => x.uid === 'u-ine-ramiro-01'), dSat = cola.find(x => x.uid === 'u-sat-02'), dActa = cola.find(x => x.uid === 'u-acta-01');
  r = await post(TMZ, 'DOC_REVISAR', REV, { id: dIne.id, accion: 'observar', motivo: 'No' });
  ok(r.status === 'error' && /motivo/.test(r.message), 'observar pide el motivo');
  smtp.mensajes.length = 0;
  r = await post(TMZ, 'DOC_REVISAR', REV, { id: dIne.id, accion: 'observar', motivo: 'No se lee el reverso' });
  ok(r.status === 'success' && r.estado === 'O' && r.aviso === 'enviado', 'observado y avisado: «' + r.message + '»');
  await new Promise(x => setTimeout(x, 300));
  const m = smtp.mensajes[0] || {};
  ok(smtp.mensajes.length === 1 && m.para.sort().join() === 'documentos@montajes-prueba.com,rh@montajes-prueba.com' && /Documento observado/.test(m.asunto)
     && /Planta TMZ/.test(m.asunto) && /No se lee el reverso/.test(m.html) && /proveedor\.html/.test(m.html) && m.de === DE,
     'el correo a la empresa: «' + m.asunto + '»');
  ok(sql("SELECT tipo, resultado FROM correos_envios ORDER BY id DESC LIMIT 1") === 'documental\tenviado', 'queda en la bitácora del correo como «documental»');
  r = await post(TMZ, 'DOC_REVISAR', 'tok-admin', { id: dIne.id, accion: 'aprobar' });
  ok(r.status === 'error' && /ya lo revisó LAURA REVISORA/.test(r.message), 'no se revisa dos veces');
  r = await post(TMZ, 'DOC_REVISAR', REV, { id: dSat.id, accion: 'aprobar', fecha: '' });
  ok(r.status === 'error' && /fecha/.test(r.message), 'aprobar un documento que vale un tiempo pide su fecha');
  r = await post(TMZ, 'DOC_REVISAR', REV, { id: dSat.id, accion: 'aprobar', fecha: masDias(hoy, -35) });
  ok(r.status === 'error' && /ya venció/.test(r.message), 'con una fecha de hace 35 días ya venció: no se aprueba');
  r = await post(TMZ, 'DOC_REVISAR', REV, { id: dSat.id, accion: 'aprobar', fecha: masDias(hoy, -20) });
  ok(r.status === 'success' && r.estado === 'A' && r.message.includes(masDias(hoy, 10).split('-').reverse().join('/')), 'aprobado con la fecha corregida por la revisión: «' + r.message + '»');
  r = await post(TMZ, 'DOC_REVISAR', REV, { id: dActa.id, accion: 'aprobar' });
  ok(r.status === 'success', 'el acta: no vence');
  r = await get(TMZ, 'DOC_MIO', P1);
  const q = Object.fromEntries(r.req.map(x => [x.tipo_id, x]));
  const ram = r.personas.find(p => p.id === R1.id);
  const qIne = ram.req.find(x => x.tipo_id === INE.id);
  ok(q[SAT.id].estado === 'por_vencer' && q[SAT.id].cumple && /Vence el .* \(en 10 días\)/.test(q[SAT.id].texto), 'el SAT: por vencer, en 10 días');
  ok(q[ACTA.id].estado === 'vigente' && q[ACTA.id].texto === 'Aprobado (no vence)', 'el acta: aprobada, no vence');
  ok(qIne.estado === 'observado' && qIne.texto === 'Observado: No se lee el reverso' && qIne.accion, 'la INE: observada, con su motivo (hay que corregirla)');
  ok(r.avisos.length === 3 && r.avisos.some(a => a.estado === 'O' && a.motivo === 'No se lee el reverso' && a.persona === 'RAMIRO ESTEBAN VILLARREAL DUARTE'), 'los avisos del portal');
  ok(r.resumen.documentos.cumple === 2 && r.resumen.corregir === 1, 'cómo va: 2 documentos de la empresa vigentes, 1 por corregir');

  // ── 10) Corregir, renovar y quitar ──
  await post(TMZ, 'DOC_SUBIR', P1, { uid: 'u-ine-ramiro-02', persona_id: R1.id, tipo_id: INE.id, vence: masDias(hoy, 900), archivos: 1 });
  await hoja(P1, 'u-ine-ramiro-02', 1, imagen(1600, 1000, 'ine3.jpg'));
  r = await get(TMZ, 'DOC_COLA', REV);
  const dIne2 = r.cola.find(x => x.uid === 'u-ine-ramiro-02');
  r = await post(TMZ, 'DOC_REVISAR', REV, { id: dIne2.id, accion: 'aprobar' });
  ok(r.status === 'success' && r.message.includes(masDias(hoy, 900).split('-').reverse().join('/')), 'la INE corregida: aprobada con la vigencia que escribió la empresa');
  r = await post(TMZ, 'DOC_PERSONA_GUARDAR', P1, { id: R1.id, nombre: 'Ramiro Villarreal' });
  ok(r.status === 'error' && /los corrige AVBA/.test(r.message), 'con un documento aprobado, el proveedor ya no le cambia el nombre');
  r = await post(TMZ, 'DOC_PERSONA_GUARDAR', P1, { id: R1.id, puesto: 'Soldador especialista' });
  ok(r.status === 'success' && r.persona.puesto === 'SOLDADOR ESPECIALISTA', 'su puesto sí');
  r = await post(TMZ, 'DOC_PERSONA_GUARDAR', REV, { id: R1.id, nombre: 'Ramiro Esteban Villarreal Duarte Jr' });
  ok(r.status === 'success', 'la revisión sí corrige su nombre');
  // La renovación del SAT mientras el aprobado sigue vigente; uno nuevo deja fuera al que esperaba revisión
  await post(TMZ, 'DOC_SUBIR', P1, { uid: 'u-sat-03', tipo_id: SAT.id, fecha: hoy, archivos: 1 });
  await hoja(P1, 'u-sat-03', 1, PDF, 'sat.pdf', 'application/pdf');
  await post(TMZ, 'DOC_SUBIR', P1, { uid: 'u-sat-04', tipo_id: SAT.id, fecha: hoy, archivos: 1 });
  await hoja(P1, 'u-sat-04', 1, PDF, 'sat2.pdf', 'application/pdf');
  ok(sql("SELECT estado FROM doc_documentos WHERE uid = 'u-sat-03'") === 'X', 'el nuevo deja fuera al que esperaba revisión (se revisa el más nuevo)');
  r = await get(TMZ, 'DOC_MIO', P1);
  const sat = r.req.find(x => x.tipo_id === SAT.id);
  ok(sat.cumple && sat.estado === 'por_vencer' && /el nuevo está en revisión/.test(sat.texto) && sat.nuevo.uid === 'u-sat-04' && sat.actual, 'mientras se revisa la renovación, el aprobado sigue contando');
  r = await post(TMZ, 'DOC_QUITAR', P2, { uid: 'u-sat-04' });
  ok(r.status === 'error' && /otra empresa/.test(r.message), 'otra empresa no lo quita');
  r = await post(TMZ, 'DOC_QUITAR', P1, { uid: 'u-sat-04' });
  ok(r.status === 'success' && sql("SELECT COUNT(*) FROM doc_hojas h JOIN doc_documentos d ON d.id = h.documento_id WHERE d.uid = 'u-sat-04'") === '0', 'la empresa quita el que todavía no se revisa (con sus hojas)');
  r = await post(TMZ, 'DOC_QUITAR', P1, { uid: 'u-acta-01' });
  ok(r.status === 'error' && /ya se revisó/.test(r.message), 'uno revisado no se quita');
  // Rechazar a una empresa sin correo: sin aviso (lo ve en su portal)
  await post(TMZ, 'DOC_SUBIR', P2, { uid: 'u-acta-golfo', tipo_id: ACTA.id, archivos: 1 });
  await hoja(P2, 'u-acta-golfo', 1, imagen(900, 1200, 'actag.jpg'));
  r = await get(TMZ, 'DOC_COLA', 'tok-admin');
  r = await post(TMZ, 'DOC_REVISAR', 'tok-admin', { id: r.cola.find(x => x.uid === 'u-acta-golfo').id, accion: 'rechazar', motivo: 'Es de otra empresa' });
  ok(r.status === 'success' && r.estado === 'R' && r.aviso === 'sin_correo' && /no tiene correo/.test(r.message), 'rechazar a una empresa sin correo: «' + r.message + '»');

  // ── 11) Dar de baja, la ficha y las cuentas ──
  r = await post(TMZ, 'DOC_PERSONA_BAJA', P1, { id: R2.id, activo: 0 });
  ok(r.status === 'success', 'la empresa da de baja a una persona');
  r = await post(TMZ, 'DOC_SUBIR', P1, { uid: 'u-ine-maria', persona_id: R2.id, tipo_id: INE.id, vence: masDias(hoy, 100), archivos: 1 });
  ok(r.status === 'error' && /dada de baja/.test(r.message), 'a una persona dada de baja no se le suben documentos');
  r = await post(TMZ, 'DOC_PERSONA_GUARDAR', P2, { nombre: 'María Gómez Pérez', curp: C2, puesto: 'Soldador' });
  ok(r.status === 'success', 'dada de baja, su CURP ya se puede registrar en otra empresa');
  r = await post(TMZ, 'DOC_PERSONA_BAJA', P1, { id: R2.id, activo: 1 });
  ok(r.status === 'error' && /otra vez/.test(r.message), 'y entonces ya no se reactiva aquí');
  r = await get(TMZ, 'DOC_EMPRESAS', REV);
  const e1 = r.empresas.find(e => e.id === E1);
  ok(r.status === 'success' && r.empresas.length === 2 && e1.cuentas === 1 && e1.resumen.personas === 1 && r.administra === false, 'las empresas con cómo va cada una ' + JSON.stringify([r.empresas.length, e1 && e1.cuentas, e1 && e1.resumen.personas, r.administra]));
  r = await get(TMZ, 'DOC_EMPRESA', 'tok-admin', { id: E1 });
  ok(r.status === 'success' && r.cuentas.length === 1 && r.cuentas[0].usuario === 'montajes.prueba' && r.personas.length === 2 && r.req.find(x => x.tipo_id === INE.id) === undefined
     && r.personas.find(p => p.id === R1.id).req.find(x => x.tipo_id === INE.id).antes.length === 1, 'la ficha: su cuenta, su personal y el historial de cada documento');
  r = await post(TMZ, 'CUENTA_EDITAR', 'tok-admin', { id: r.cuentas[0].id, password: 'otra-clave-123' });
  ok(r.status === 'error' && /Control documental/.test(r.message), 'en Cuentas no se cambia una cuenta de proveedor');
  const idCta = (await get(TMZ, 'DOC_EMPRESA', 'tok-admin', { id: E1 })).cuentas[0].id;
  r = await post(TMZ, 'DOC_CUENTA_EDITAR', 'tok-admin', { id: idCta, password: 'nueva-clave-123' });
  ok(r.status === 'success' && (await login(TMZ, 'montajes.prueba', 'nueva-clave-123')).status === 'success', 'en el control documental, sí (nueva contraseña)');
  const P1b = (await login(TMZ, 'montajes.prueba', 'nueva-clave-123')).token;
  r = await post(TMZ, 'DOC_CUENTA_CREAR', 'tok-admin', { empresa_id: E1, usuario: 'montajes.rh', password: 'proveedor-789' });
  ok(r.status === 'success' && (await get(TMZ, 'DOC_EMPRESA', 'tok-admin', { id: E1 })).cuentas.length === 2, 'otra cuenta para la misma empresa');
  r = await post(TMZ, 'DOC_CUENTA_EDITAR', 'tok-admin', { id: 1 });
  ok(r.status === 'error' && /no es una cuenta de proveedor/.test(r.message), 'DOC_CUENTA_EDITAR sólo cambia cuentas de proveedor');
  // Una empresa desactivada: su cuenta ya no ve el portal ni sus hojas
  await post(TMZ, 'DOC_EMPRESA_GUARDAR', 'tok-admin', { id: E1, activo: 0 });
  r = await get(TMZ, 'DOC_MIO', P1b);
  ok(r.status === 'error' && /desactivada/.test(r.message), 'empresa desactivada: «' + r.message + '»');
  ok(await baja(P1b) === 404, 'ni sus hojas');
  await post(TMZ, 'DOC_EMPRESA_GUARDAR', 'tok-admin', { id: E1, activo: 1 });

  // ── 12) La vista previa de los perfiles (TMZ la tiene): sólo ver ──
  r = await get(TMZ, 'VISTA_PERFILES', 'tok-admin');
  ok(r.status === 'success' && r.perfiles.some(p => p.rol === 'REVISOR') && r.perfiles.some(p => p.rol === 'PROVEEDOR' && p.cuentas.length === 3), 'la vista previa trae la revisión y el proveedor (con sus cuentas)');
  r = await get(TMZ, 'DOC_MIO', 'tok-admin', {}, { 'X-Vista-Previa': String(idCta) });
  ok(r.status === 'success' && r.empresa.id === E1, 'Administración ve el portal como la empresa');
  r = await post(TMZ, 'DOC_SUBIR', 'tok-admin', { uid: 'u-vp-0001', tipo_id: ACTA.id, archivos: 1 }, { 'X-Vista-Previa': String(idCta) });
  ok(r.http === 403 && r.codigo === 'VISTA_PREVIA', 'y no sube nada');
  r = await get(TMZ, 'DOC_MIO', 'tok-admin', {}, { 'X-Vista-Previa': 'rol:PROVEEDOR' });
  ok(r.status === 'error' && /cuenta de ejemplo/.test(r.message), 'la cuenta de ejemplo de un proveedor no tiene empresa (lo dice)');
  r = await get(TMZ, 'DOC_COLA', 'tok-admin', {}, { 'X-Vista-Previa': 'rol:REVISOR' });
  ok(r.status === 'success', 'como la revisión: la fila');
  r = await post(TMZ, 'DOC_REVISAR', 'tok-admin', { id: 1, accion: 'aprobar' }, { 'X-Vista-Previa': 'rol:REVISOR' });
  ok(r.http === 403 && r.codigo === 'VISTA_PREVIA', 'sin revisar nada');
  r = await get(TMZ, 'SESION', REV);
  ok(r.documental === true && r.nombre_rol === 'Revisión documental (AVBA)', 'la sesión de la revisión dice que hay control documental');
  r = await get(TMZ, 'SESION', 'tok-admin');
  ok(r.documental === true, 'y la de Administración (su menú)');
  r = await get(CDU, 'SESION', 'tok-admin');
  ok(!r.documental, 'en CDU no');
} finally {
  await smtp.cerrar();
  try { fs.unlinkSync(CONFIG_GESTION); } catch (e) {}
  try { root('DROP DATABASE IF EXISTS ca_prueba_gestion'); } catch (e) {}
}
console.log(fallas ? `\n${fallas} FALLAS` : '\nTodo bien');
process.exit(fallas ? 1 : 0);
