// EL REPORTE DE LAS INDUCCIONES (api/ReportesInduccion.php; perfil INDUCCION; cuidado 49). Datos inventados.
// Pedido del usuario (19/12/2026): «Vamos a habilitar un perfil para inducciones. En este perfil, la persona, el encargado de dar los
// cursos de inducción, va a anotar el número de inducciones y va a tomar la evidencia fotográfica de las listas. Es algo similar a lo
// que se hace en servicio médico.»
// Con ATC en su carpeta, como en el hosting (plantas.sh), se revisa: crear la cuenta e iniciar sesión (con llave de subida), lo que el
// perfil puede y no puede (403), quién manda y quién ve, el reporte en partes (los datos y después cada lista; nada se repite), lo que se
// valida (cantidad, día, evidencia, el tipo y el tamaño de cada lista), varios reportes del mismo día, la llave de subida, lo que ve la
// planta (todos; sin comparar con la base de ingreso, que en ATC trae la fecha límite del IMSS y no las inducciones, salvo que un día las
// traiga) y el encargado (sólo lo suyo), descargar.php, quitar y la cuenta desactivada. Y que no hay vista previa de los perfiles: nadie
// ve, manda ni quita un reporte como si fuera otra cuenta.
import { execSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import regla from './regla_imss.js';
const B = 'http://localhost:8796/controlaccesos/';
const ATC = B + 'api/index.php', DESC = B + 'descargar.php';
const UP = '/tmp/ca-plantas/controlaccesos/uploads/accesos/';
const TMP = mkdtempSync(tmpdir() + '/ca-atc-ind-reporte-');
const PASS = 'clave-induccion-1';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const dia = (f, n) => new Date(new Date(f + 'T12:00:00Z').getTime() + n * 86400e3).toISOString().slice(0, 10);
const AYER = dia(hoy, -1);
const AHORA = `${hoy} 12:00:00`;
const pide = async (api, accion, tok, payload = {}, { metodo = 'POST', ahora = AHORA, extra = {} } = {}) => {
  const h = Object.assign({ 'X-Prueba-Ahora': ahora }, tok ? { Authorization: 'Bearer ' + tok } : {}, extra);
  const r = metodo === 'GET'
    ? await fetch(api + '?' + new URLSearchParams({ ...payload, action: accion }), { headers: h })
    : await fetch(api, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, h), body: JSON.stringify({ action: accion, payload }) });
  const t = await r.text();
  try { return Object.assign(JSON.parse(t), { _http: r.status }); } catch (e) { return { _http: r.status, _texto: t.slice(0, 300) }; }
};
// Una lista (multipart, como la manda inducciones.html)
const hoja = async (api, tok, uid, n, archivo, { ahora = AHORA, extra = {}, campos = {} } = {}) => {
  const fd = new FormData();
  fd.append('action', 'IND_REPORTE_ARCHIVO');
  fd.append('uid', uid); fd.append('n', String(n));
  for (const [a, b] of Object.entries(campos)) fd.append(a, b);
  if (archivo) fd.append('archivo', new Blob([archivo.datos], { type: archivo.tipo }), archivo.nombre);
  const r = await fetch(api, { method: 'POST', headers: Object.assign({ 'X-Prueba-Ahora': ahora }, tok ? { Authorization: 'Bearer ' + tok } : {}, extra), body: fd });
  const t = await r.text();
  try { return Object.assign(JSON.parse(t), { _http: r.status }); } catch (e) { return { _http: r.status, _texto: t.slice(0, 300) }; }
};
const baja = async (id, tok, mini = false, tipo = 'ind_reporte') => {
  const r = await fetch(DESC + '?tipo=' + tipo + '&id=' + id + (mini ? '&m=1' : '') + '&token=' + tok);
  return { http: r.status, tipo: r.headers.get('content-type') || '', nombre: r.headers.get('content-disposition') || '', datos: Buffer.from(await r.arrayBuffer()) };
};
// Las imágenes de prueba (listas inventadas: rayas y recuadros, sin nombres de nadie), con GD
const php = c => execSync(`php -r '${c}'`).toString();
const imagen = (archivo, w, h, tipo) => php(`$i = imagecreatetruecolor(${w}, ${h}); imagefill($i, 0, 0, imagecolorallocate($i, 250, 250, 245));
  $n = imagecolorallocate($i, 30, 30, 60); for ($y = 60; $y < ${h}; $y += 48) imageline($i, 40, $y, ${w} - 40, $y, $n);
  imagerectangle($i, 20, 20, ${w} - 21, ${h} - 21, $n); for ($k = 0; $k < 40; $k++) imagefilledrectangle($i, 60 + $k * 50 % (${w} - 120), 70 + $k * 97 % (${h} - 140), 100 + $k * 50 % (${w} - 120), 90 + $k * 97 % (${h} - 140), $n);
  ${tipo === 'png' ? `imagepng($i, "${archivo}");` : `imagejpeg($i, "${archivo}", 85);`}`);
const medida = archivo => php(`$s = getimagesize("${archivo}"); echo $s[0], "x", $s[1];`).trim();
const TXT = { datos: Buffer.from('esto no es una foto'), tipo: 'text/plain', nombre: 'notas.txt' };
const PDF = { datos: Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n'), tipo: 'application/pdf', nombre: 'Lista de asistencia.pdf' };

(async () => {
  try {
    imagen(TMP + '/lista1.jpg', 1500, 2000, 'jpg');     // como la manda la pantalla (ya achicada)
    imagen(TMP + '/grande.jpg', 3000, 2250, 'jpg');     // una foto sin achicar: el servidor la deja de 2400
    imagen(TMP + '/lista3.png', 900, 1200, 'png');
    const JPG1 = { datos: readFileSync(TMP + '/lista1.jpg'), tipo: 'image/jpeg', nombre: 'lista 1.jpg' };
    const GRANDE = { datos: readFileSync(TMP + '/grande.jpg'), tipo: 'image/jpeg', nombre: 'IMG_0001.jpg' };
    const PNG3 = { datos: readFileSync(TMP + '/lista3.png'), tipo: 'image/png', nombre: 'lista3.png' };

    // ── La cuenta ──
    let r = await pide(ATC, 'CUENTA_CREAR', 'tok-admin', { usuario: 'induccion', nombre: 'ING. SOFIA RANGEL DE PRUEBA', rol: 'INDUCCION', password: PASS });
    ok(r.status === 'success', 'Administración crea la cuenta de inducciones en ATC: ' + r.message);
    r = await pide(ATC, 'CUENTA_CREAR', 'tok-admin', { usuario: 'induccion2', nombre: 'LIC. TOMAS ARRIAGA DE PRUEBA', rol: 'INDUCCION', password: PASS });
    ok(r.status === 'success', 'y una segunda (otro encargado)');
    r = await pide(ATC, 'CUENTA_CREAR', 'tok-planta', { usuario: 'induccion3', nombre: 'OTRA', rol: 'INDUCCION', password: PASS });
    ok(r._http === 403, 'el administrador de la planta no crea cuentas (403)');
    r = await pide(ATC, 'CUENTAS_LISTAR', 'tok-admin', {}, { metodo: 'GET' });
    const cta = (r.cuentas || []).find(c => c.usuario === 'induccion');
    ok(cta && cta.rol === 'INDUCCION', 'la cuenta sale en Cuentas con su perfil');
    r = await pide(ATC, 'LOGIN', '', { usuario: 'induccion', password: PASS });
    ok(r.status === 'success' && r.rol === 'INDUCCION' && /^L[0-9a-f]{48}$/.test(r.llave_envio || ''), 'inicia sesión con su llave de subida (lo que se queda en el teléfono sube a su nombre)');
    const TOK = r.token, LLAVE = r.llave_envio;
    r = await pide(ATC, 'LOGIN', '', { usuario: 'induccion2', password: PASS });
    const TOK2 = r.token, LLAVE2 = r.llave_envio;
    r = await pide(ATC, 'SESION', TOK, {}, { metodo: 'GET' });
    ok(r.status === 'success' && r.rol === 'INDUCCION' && r.nombre_rol === 'Inducciones · reporte de los cursos', 'SESION dice su perfil: ' + r.nombre_rol);
    const idInd = +sql("SELECT id FROM usuarios WHERE usuario = 'induccion'");
    const idPlanta = +sql("SELECT id FROM usuarios WHERE usuario = 'planta'");

    // ── Lo que el perfil no puede (403) ──
    const NO = [['ACCESO_REGISTRAR', 'POST'], ['LISTAR_ACCESOS', 'GET'], ['PADRON_LISTAR', 'GET'], ['PADRON_CAJA', 'GET'], ['TABLERO', 'GET'],
                ['MED_REPORTES', 'GET'], ['MED_REPORTE_ENVIAR', 'POST'], ['MEDICO_REGISTRAR', 'POST'], ['PERMISO_AGREGAR', 'POST'], ['CUENTAS_LISTAR', 'GET'],
                ['ASIS_INICIO', 'GET'], ['ACCESOS_PERSONA', 'GET'], ['PERSONA_EN_LINEA', 'GET'], ['INC_CORREO', 'POST'], ['VISTA_PERFILES', 'GET'],
                ['PADRON_IMPORTAR', 'POST'], ['DESCANSOS_LISTAR', 'GET'], ['DESCANSO_AGREGAR', 'POST']];
    let todos403 = true;
    for (const [a, m] of NO) {
      const x = await pide(ATC, a, TOK, {}, { metodo: m });
      if (x._http !== 403 || !/sólo manda el reporte de las inducciones/.test(x.message || '')) { todos403 = false; console.log('   ' + a + ' → ' + x._http + ' ' + x.message); }
    }
    ok(todos403, 'el encargado de las inducciones no hace nada más: ' + NO.length + ' acciones con 403 «Esta cuenta sólo manda el reporte de las inducciones.»');
    r = await pide(ATC, 'CAMBIAR_MI_CONTRASENA', TOK, { actual: 'otra-mala', nueva: 'nueva-clave-99' });
    ok(r._http === 200 && /contraseña actual no es correcta/.test(r.message || ''), 'cambiar su contraseña sí (la acción le llega: ' + r.message + ')');

    // ── Quién manda y quién ve ──
    r = await pide(ATC, 'IND_REPORTES', 'tok-cliente', {}, { metodo: 'GET' });
    ok(r._http === 403, 'el cliente no ve los reportes de inducción (403)');
    r = await pide(ATC, 'IND_REPORTES', 'tok-punto1', {}, { metodo: 'GET' });
    ok(r._http === 403, 'el guardia tampoco (403)');
    r = await pide(ATC, 'IND_REPORTES', 'tok-medico', {}, { metodo: 'GET' });
    ok(r._http === 403, 'el servicio médico tampoco (403)');
    r = await pide(ATC, 'IND_REPORTES', 'tok-nomina', {}, { metodo: 'GET' });
    ok(r._http === 403, 'Nómina tampoco (403)');
    r = await pide(ATC, 'IND_REPORTE_ENVIAR', 'tok-medico', { uid: 'ind-medico-0001', fecha: hoy, cantidad: '3', archivos: 1 });
    ok(r._http === 403, 'el servicio médico no manda reportes de inducción (403)');
    r = await pide(ATC, 'IND_REPORTE_ENVIAR', 'tok-planta', { uid: 'ind-planta-0001', fecha: hoy, cantidad: '3', archivos: 1 });
    ok(r.status === 'error' && /encargado de las inducciones/.test(r.message), 'el administrador de la planta los ve pero no los manda: ' + r.message);
    r = await pide(ATC, 'IND_REPORTES', 'tok-planta', {}, { metodo: 'GET' });
    ok(r.status === 'success' && r.todos === true && r.reportes.length === 0, 'el administrador de la planta: la lista (vacía)');
    ok(r.max_archivos === 20 && r.horas_quitar === 18 && r.max_bytes > 0 && r.dias_atras === 7, 'la lista dice los límites (20 fotos, 18 h, 7 días atrás)');
    const MAX = r.max_bytes;

    // ── Lo que se valida antes de guardar ──
    const base = { uid: 'ind-atc-hoy-0001', fecha: hoy, cantidad: '24', archivos: 3, nota: 'Grupo de la mañana: dos listas y el PDF', creado: `${hoy} 11:58:00` };
    const mal = async (cambia, re, m) => { const x = await pide(ATC, 'IND_REPORTE_ENVIAR', TOK, Object.assign({}, base, cambia)); ok(x.status === 'error' && re.test(x.message || ''), m + ': ' + x.message); };
    await mal({ cantidad: 'veinte' }, /cuántas personas/, 'la cantidad con letras no');
    await mal({ cantidad: '-4' }, /cuántas personas/, 'una cantidad negativa no');
    await mal({ cantidad: '2001' }, /de 0 a 2000/, 'más de 2000 no');
    await mal({ cantidad: '' }, /cuántas personas/, 'sin cantidad no');
    await mal({ archivos: 0 }, /Adjunta la evidencia/, 'con personas y sin la foto de las listas no');
    await mal({ archivos: 21 }, /20 fotos/, 'más de 20 fotos no');
    await mal({ fecha: '2026-02-30' }, /Elige el día/, 'un día que no existe no');
    await mal({ fecha: dia(hoy, 1) }, /todavía no llega/, 'mañana no');
    await mal({ fecha: dia(hoy, -8) }, /últimos 7 días/, 'hace 8 días no');
    await mal({ uid: 'x' }, /identificador/, 'sin un identificador del reporte no');
    ok(+sql('SELECT COUNT(*) FROM induccion_reportes') === 0, 'nada de eso se guardó');

    // ── El reporte en partes: los datos y después cada lista ──
    r = await pide(ATC, 'IND_REPORTE_ENVIAR', TOK, base);
    ok(r.status === 'success' && r.esperados === 3 && r.recibidos === 0 && JSON.stringify(r.faltan) === '[1,2,3]' && r.completo === false,
       'el encargado manda el reporte: espera 3 fotos — ' + r.message);
    ok(/Inducciones del .* 24 personas · 3 hojas/.test(r.message), 'el mensaje dice el día, las personas y las hojas');
    const R1 = r.uid;
    r = await pide(ATC, 'IND_REPORTE_ENVIAR', TOK, Object.assign({}, base, { cantidad: '99' }));
    ok(r.status === 'success' && r.ya === true && JSON.stringify(r.faltan) === '[1,2,3]', 'el mismo reporte otra vez (la cola lo reenvía): no se repite y dice lo que falta');
    ok(+sql("SELECT cantidad FROM induccion_reportes WHERE uid = 'ind-atc-hoy-0001'") === 24, 'y no cambia lo que ya estaba (24 personas)');
    r = await pide(ATC, 'IND_REPORTE_ENVIAR', TOK2, base);
    ok(r.status === 'error' && /otra cuenta/.test(r.message), 'otro encargado no puede usar ese reporte: ' + r.message);

    r = await hoja(ATC, TOK, R1, 1, JPG1);
    ok(r.status === 'success' && r.n === 1 && r.recibidos === 1 && JSON.stringify(r.faltan) === '[2,3]', 'la lista 1 (una foto ya achicada): ' + r.message);
    r = await hoja(ATC, TOK, R1, 1, JPG1);
    ok(r.status === 'success' && r.ya === true && r.recibidos === 1, 'la lista 1 otra vez: no se repite');
    r = await hoja(ATC, TOK, R1, 4, JPG1);
    ok(r.status === 'error' && /trae 3 hojas/.test(r.message), 'una foto 4 en un reporte de 3 no: ' + r.message);
    r = await hoja(ATC, TOK, R1, 2, TXT);
    ok(r.status === 'error' && /foto .* o un PDF/.test(r.message), 'un archivo de texto no es evidencia: ' + r.message);
    r = await hoja(ATC, TOK, R1, 2, { datos: Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(MAX + 1000, 32)]), tipo: 'application/pdf', nombre: 'enorme.pdf' });
    ok(r.status === 'error' && /pesa demasiado/.test(r.message), 'una hoja de más del máximo no: ' + r.message);
    r = await hoja(ATC, TOK, R1, 2, null);
    ok(r.status === 'error' && /Falta la foto/.test(r.message), 'sin el archivo no: ' + r.message);
    r = await hoja(ATC, TOK2, R1, 2, JPG1);
    ok(r.status === 'error' && /otra cuenta/.test(r.message), 'otro encargado no le agrega fotos: ' + r.message);
    r = await hoja(ATC, TOK, 'ind-no-existe-0001', 1, JPG1);
    ok(r.status === 'error' && /Primero se manda el reporte/.test(r.message), 'una foto de un reporte que no llegó no: ' + r.message);
    r = await hoja(ATC, TOK, R1, 2, GRANDE);
    ok(r.status === 'success' && r.recibidos === 2, 'la lista 2 (una foto grande, sin achicar)');
    r = await hoja(ATC, TOK, R1, 3, PDF);
    ok(r.status === 'success' && r.completo === true && /Reporte completo: llegaron sus 3 hojas/.test(r.message), 'la lista 3 (un PDF): ' + r.message);

    const filas = sql("SELECT n, tipo, ruta, mini, nombre FROM induccion_reportes_archivos ORDER BY n").split('\n').map(l => l.split('\t'));
    ok(filas.length === 3 && filas[0][1] === 'jpg' && filas[1][1] === 'jpg' && filas[2][1] === 'pdf', 'tres listas: foto, foto y PDF');
    ok(filas.every(f => /^inducciones\/\d{4}\/\d{2}\//.test(f[2]) && existsSync(UP + f[2])), 'en uploads/accesos/inducciones/AAAA/MM/');
    ok(filas[0][3] !== '' && filas[1][3] !== '' && filas[2][3] === '', 'las fotos con su miniatura; el PDF sin ella');
    ok(medida(UP + filas[0][2]) === '1500x2000', 'la foto ya achicada se guarda tal cual (1500×2000)');
    ok(medida(UP + filas[1][2]) === '2400x1800', 'la foto grande se guarda de 2400 px (' + medida(UP + filas[1][2]) + ')');
    ok(Math.max(...medida(UP + filas[0][3]).split('x').map(Number)) === 360, 'la miniatura, de 360 px');
    ok(filas[2][4] === 'Lista de asistencia.pdf', 'se recuerda el nombre del archivo: ' + filas[2][4]);

    // ── Varios del mismo día (un reporte por grupo) y un día sin inducciones ──
    r = await pide(ATC, 'IND_REPORTE_ENVIAR', TOK, { uid: 'ind-atc-hoy-0002', fecha: hoy, cantidad: '6', archivos: 1, nota: 'Grupo de la tarde' });
    ok(r.status === 'success' && !r.ya && r.esperados === 1, 'otro reporte del mismo día (otro grupo) se guarda aparte');
    r = await hoja(ATC, TOK, 'ind-atc-hoy-0002', 1, PNG3);
    ok(r.status === 'success' && r.completo, 'con su lista (PNG)');
    r = await pide(ATC, 'IND_REPORTE_ENVIAR', TOK2, { uid: 'ind-atc-cero-0001', fecha: dia(hoy, -3), cantidad: '0', archivos: 0, nota: 'No hubo inducciones' });
    ok(r.status === 'success' && r.completo === true && r.esperados === 0, 'un día sin inducciones (0 personas) se manda sin evidencia');

    // ── La llave de subida: lo que se quedó en el teléfono sube a nombre de quien lo llenó ──
    r = await pide(ATC, 'IND_REPORTE_ENVIAR', null, { uid: 'ind-atc-llave-0001', fecha: AYER, cantidad: '12', archivos: 1, llave_envio: LLAVE });
    ok(r.status === 'success' && r.esperados === 1, 'con la llave, sin sesión: el reporte de ayer');
    r = await hoja(ATC, null, 'ind-atc-llave-0001', 1, JPG1, { campos: { llave_envio: LLAVE } });
    ok(r.status === 'success' && r.completo === true, 'con la llave, su lista');
    ok(sql("SELECT usuario_nombre FROM induccion_reportes WHERE uid = 'ind-atc-llave-0001'") === 'ING. SOFIA RANGEL DE PRUEBA', 'quedó a nombre de quien lo llenó');
    r = await pide(ATC, 'IND_REPORTE_ENVIAR', null, { uid: 'ind-atc-llave-0002', fecha: AYER, cantidad: '1', archivos: 1, llave_envio: 'Linventada' });
    ok(r._http === 401, 'con una llave inventada no (401)');

    // ── Lo que ve la planta: todos ──
    r = await pide(ATC, 'IND_REPORTES', 'tok-planta', {}, { metodo: 'GET' });
    ok(r.status === 'success' && r.reportes.length === 4 && r.desde === dia(hoy, -6) && r.hasta === hoy, 'la planta ve los 4 reportes de los últimos 7 días');
    const h1 = r.reportes.find(x => x.uid === R1), ay = r.reportes.find(x => x.uid === 'ind-atc-llave-0001');
    ok(h1 && h1.cantidad === 24 && h1.reporto === 'ING. SOFIA RANGEL DE PRUEBA' && h1.completo && h1.archivos.length === 3 && h1.nota === 'Grupo de la mañana: dos listas y el PDF',
       'cada reporte con quién, cuántas personas, la nota y sus listas');
    ok(r.reportes[0].fecha === hoy && r.reportes[r.reportes.length - 1].fecha === dia(hoy, -3), 'del día más reciente al más viejo');
    ok(r.totales.reportes === 4 && r.totales.personas === 42 && r.totales.hojas === 5 && r.totales.dias === 3, 'los totales: 4 reportes, 42 personas, 5 listas, 3 días');
    ok(h1.archivos[0].mini === true && h1.archivos[2].tipo === 'pdf' && h1.archivos[2].mini === false, 'cada lista dice si tiene miniatura');
    ok(h1.puede_quitar === false && h1.propio === false, 'el administrador de la planta no los quita');
    ok(ay && ay.dia_texto && /\d{2}\/\d{2}\/\d{4}/.test(ay.dia_texto), 'el día en palabras: ' + ay.dia_texto);
    r = await pide(ATC, 'IND_REPORTES', 'tok-planta', { desde: hoy, hasta: hoy }, { metodo: 'GET' });
    ok(r.reportes.length === 2 && r.reportes.every(x => x.fecha === hoy), 'sólo hoy: sus 2 reportes');
    r = await pide(ATC, 'IND_REPORTES', 'tok-admin', {}, { metodo: 'GET' });
    ok(r.status === 'success' && r.reportes.length === 4 && r.reportes.every(x => x.puede_quitar), 'Administración AVBA los ve todos y los puede quitar');

    // ── La base de ingreso: en ATC trae la fecha límite del IMSS de cada persona, no las inducciones: no se compara ──
    regla(true);                                    // (la fecha límite está en pausa en ATC: aquí se enciende sólo en el laboratorio)
    r = await pide(ATC, 'PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'CONSTRUCTORA DEMO', limite_imss: dia(hoy, 30) });
    const conLimite = r.status === 'success' && sql("SELECT datos FROM personal_requisitos WHERE clave = '287'").includes(dia(hoy, 30));
    r = await pide(ATC, 'IND_REPORTES', 'tok-planta', {}, { metodo: 'GET' });
    ok(conLimite && r.base_ingreso === false && Object.keys(r.base_dia).length === 0, 'la base de ATC no trae inducciones (sólo la fecha límite del IMSS): no se compara');
    regla(false);
    r = await pide(ATC, 'IND_REPORTES', 'tok-planta', {}, { metodo: 'GET' });
    ok(r.base_ingreso === false && Object.keys(r.base_dia).length === 0, '…y con la fecha límite en pausa, tampoco');
    // Si el Excel del cliente trae la columna (Requisitos la lee: api_requisitos_test.mjs), cuántas personas la tomaron cada día
    // (las comillas del JSON van escapadas: la consulta viaja entre comillas dobles en la línea de mariadb)
    const req = (clave, f) => `('${clave}', '${clave}', '{\\"k\\":[\\"in\\"],\\"in\\":{\\"f\\":\\"${f}\\",\\"c\\":\\"APROBADO\\"}}', '', NOW())`;
    sql(`INSERT INTO personal_requisitos (clave, codigo, datos, huella, actualizado) VALUES ${req('91001', hoy)}, ${req('91002', hoy)}, ${req('91003', AYER)}, ${req('91004', dia(hoy, -40))}`);
    r = await pide(ATC, 'IND_REPORTES', 'tok-planta', {}, { metodo: 'GET' });
    ok(r.base_ingreso === true && r.base_dia[hoy] === 2 && r.base_dia[AYER] === 1 && !(dia(hoy, -40) in r.base_dia), 'si un día las trae, para comparar: 2 personas con su inducción de hoy y 1 de ayer');

    // ── Lo que ve el encargado: sólo lo suyo ──
    r = await pide(ATC, 'IND_REPORTES', TOK, {}, { metodo: 'GET' });
    ok(r.status === 'success' && r.todos === false && r.reportes.length === 3 && r.reportes.every(x => x.propio) && !('base_dia' in r),
       'el encargado ve sólo sus 3 reportes, sin la base de ingreso');
    ok(r.reportes.every(x => x.puede_quitar), 'los puede quitar en sus primeras 18 h');
    r = await pide(ATC, 'IND_REPORTES', TOK2, {}, { metodo: 'GET' });
    ok(r.reportes.length === 1 && r.reportes[0].uid === 'ind-atc-cero-0001', 'el otro encargado, sólo el suyo');

    // ── descargar.php ──
    const idH = n => +sql(`SELECT a.id FROM induccion_reportes_archivos a JOIN induccion_reportes r ON r.id = a.reporte_id WHERE r.uid = '${R1}' AND a.n = ${n}`);
    let d = await baja(idH(1), 'tok-planta');
    ok(d.http === 200 && d.tipo === 'image/jpeg' && d.datos.length > 1000 && /INDUCCIONES_.*_1\.jpg/.test(d.nombre), 'la planta ve la foto de la lista 1: ' + d.nombre);
    writeFileSync(TMP + '/mini.jpg', (await baja(idH(1), 'tok-planta', true)).datos);
    ok(Math.max(...medida(TMP + '/mini.jpg').split('x').map(Number)) === 360, 'y su miniatura (&m=1)');
    d = await baja(idH(3), 'tok-admin');
    ok(d.http === 200 && d.tipo === 'application/pdf' && d.datos.toString().startsWith('%PDF-'), 'Administración ve el PDF');
    d = await baja(idH(2), TOK);
    ok(d.http === 200 && d.tipo === 'image/jpeg', 'el encargado ve las listas de su reporte');
    d = await baja(idH(2), TOK2);
    ok(d.http === 404, 'el otro encargado no (404)');
    d = await baja(idH(2), 'tok-punto1');
    ok(d.http === 404, 'el guardia no (404)');
    d = await baja(idH(2), 'tok-cliente');
    ok(d.http === 403, 'el cliente no (403)');
    d = await baja(idH(2), 'tok-medico');
    ok(d.http === 403, 'el servicio médico no (403)');
    d = await baja(1, TOK, false, 'persona_foto');
    ok(d.http === 403, 'el encargado no baja nada más (persona_foto: 403)');
    d = await baja(1, TOK, false, 'med_reporte');
    ok(d.http === 403, 'ni las hojas del servicio médico (403)');

    // ── En ATC no hay vista previa de los perfiles: ni ver, ni mandar, ni quitar como otra cuenta ──
    const como = id => ({ 'X-Vista-Previa': String(id) });
    r = await pide(ATC, 'VISTA_PERFILES', 'tok-admin', {}, { metodo: 'GET' });
    ok(r.status === 'error' && !r.perfiles && /no está la vista previa/.test(r.message), 'en ATC no hay vista previa de los perfiles: ' + r.message);
    r = await pide(ATC, 'IND_REPORTES', 'tok-admin', {}, { metodo: 'GET', extra: como(idInd) });
    ok(r._http === 403 && r.codigo === 'VISTA_PREVIA' && !r.reportes, 'como el encargado no se ve nada (403)');
    r = await pide(ATC, 'IND_REPORTES', 'tok-admin', {}, { metodo: 'GET', extra: como(idPlanta) });
    ok(r._http === 403 && r.codigo === 'VISTA_PREVIA' && !r.reportes, 'como la planta tampoco (403)');
    r = await pide(ATC, 'IND_REPORTE_ENVIAR', 'tok-admin', { uid: 'ind-vp-0001', fecha: hoy, cantidad: '0', archivos: 0 }, { extra: como(idInd) });
    ok(r._http === 403 && r.codigo === 'VISTA_PREVIA' && +sql("SELECT COUNT(*) FROM induccion_reportes WHERE uid = 'ind-vp-0001'") === 0, 'ni manda un reporte a nombre de otra cuenta (403)');
    r = await pide(ATC, 'IND_REPORTE_QUITAR', 'tok-admin', { uid: R1 }, { extra: como(idPlanta) });
    ok(r._http === 403 && r.codigo === 'VISTA_PREVIA' && +sql(`SELECT COUNT(*) FROM induccion_reportes WHERE uid = '${R1}'`) === 1, 'ni lo quita (403)');

    // ── Quitar ──
    r = await pide(ATC, 'IND_REPORTE_QUITAR', TOK2, { uid: R1 });
    ok(r.status === 'error' && /quien lo mandó/.test(r.message), 'otro encargado no lo quita: ' + r.message);
    r = await pide(ATC, 'IND_REPORTE_QUITAR', 'tok-planta', { uid: R1 });
    ok(r.status === 'error' && /quien lo mandó/.test(r.message), 'el administrador de la planta tampoco');
    r = await pide(ATC, 'IND_REPORTE_QUITAR', TOK, { uid: R1 }, { ahora: `${dia(hoy, 1)} 07:00:00` });
    ok(r.status === 'error' && /18 horas/.test(r.message), 'quien lo mandó, después de 18 horas, no: ' + r.message);
    const rutas = filas.flatMap(f => [f[2], f[3]]).filter(Boolean);
    r = await pide(ATC, 'IND_REPORTE_QUITAR', TOK, { uid: R1 });
    ok(r.status === 'success' && /Se quitó el reporte/.test(r.message), 'quien lo mandó lo quita en sus primeras 18 h: ' + r.message);
    ok(rutas.every(f => !existsSync(UP + f)) && +sql(`SELECT COUNT(*) FROM induccion_reportes WHERE uid = '${R1}'`) === 0, 'se borran sus listas y sus miniaturas');
    r = await pide(ATC, 'IND_REPORTE_QUITAR', TOK, { uid: R1 });
    ok(r.status === 'success' && r.ya === true, 'quitarlo otra vez no falla');
    r = await pide(ATC, 'IND_REPORTE_QUITAR', 'tok-admin', { uid: 'ind-atc-llave-0001' }, { ahora: `${dia(hoy, 5)} 07:00:00` });
    ok(r.status === 'success' && +sql("SELECT COUNT(*) FROM induccion_reportes WHERE uid = 'ind-atc-llave-0001'") === 0, 'Administración AVBA lo quita cuando sea');

    // ── Desactivada, la cuenta ya no manda nada ──
    const idInd2 = +sql("SELECT id FROM usuarios WHERE usuario = 'induccion2'");
    r = await pide(ATC, 'CUENTA_EDITAR', 'tok-admin', { id: idInd2, activo: 0 });
    r = await pide(ATC, 'IND_REPORTES', TOK2, {}, { metodo: 'GET' });
    ok(r._http === 401 || r.codigo === 'SIN_SESION', 'desactivada, su sesión ya no sirve');
    r = await pide(ATC, 'IND_REPORTE_ENVIAR', null, { uid: 'ind-atc-baja-0001', fecha: hoy, cantidad: '0', archivos: 0, llave_envio: LLAVE2 });
    ok(r._http === 401 && +sql("SELECT COUNT(*) FROM induccion_reportes WHERE uid = 'ind-atc-baja-0001'") === 0, 'ni su llave de subida: ' + r.message);
  } catch (e) { fallas++; console.log('FALLA', e.stack || e); }
  rmSync(TMP, { recursive: true, force: true });
  console.log(fallas ? `\n${fallas} FALLAS` : '\nTODAS LAS PRUEBAS PASARON');
  process.exit(fallas ? 1 : 0);
})();
