// EL REPORTE DEL TURNO DEL SERVICIO MÉDICO (api/ReportesMedico.php; cuidado 44). Datos inventados.
// Pedido del usuario: «necesito que el personal médico pueda subir un reporte muy sencillo que diga cantidad de TA tomadas en el
// turno, anote la cantidad y adjunte evidencia. La evidencia serán los reportes que ellos llenan a diario. Pueden ser varias hojas o
// varias fotografías. Y ese reporte lo tiene que ver el administrador de planta.»
// Con ATC en su carpeta, como en el hosting (plantas.sh), se revisa: quién manda y quién ve, el reporte en partes (los datos y después
// cada hoja; nada se repite), lo que se valida (cantidad, turno, evidencia, el tipo y el tamaño de cada hoja), la foto grande que se
// achica y su miniatura, la llave de subida, lo que ve la planta (todos, las tomas del sistema en el turno —sin los días omitidos— y los
// turnos sin reporte) y el servicio médico (sólo lo suyo), descargar.php y quitarlo (quien lo mandó en 18 h, Administración cuando sea; se borran sus hojas). Y que
// no hay vista previa de los perfiles: nadie ve, manda ni quita un reporte como si fuera otra cuenta.
import { execSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
const B = 'http://localhost:8796/controlaccesos/';
const ATC = B + 'api/index.php', DESC = B + 'descargar.php';
const UP = '/tmp/ca-plantas/controlaccesos/uploads/accesos/';
const TMP = mkdtempSync(tmpdir() + '/ca-atc-med-reporte-');
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const dia = (f, n) => new Date(new Date(f + 'T12:00:00Z').getTime() + n * 86400e3).toISOString().slice(0, 10);
const AYER = dia(hoy, -1);
const AHORA = `${hoy} 12:00:00`;
const llave = u => 'L' + createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);
const pide = async (api, accion, tok, payload = {}, { metodo = 'POST', ahora = AHORA, extra = {} } = {}) => {
  const h = Object.assign({ 'X-Prueba-Ahora': ahora }, tok ? { Authorization: 'Bearer ' + tok } : {}, extra);
  const r = metodo === 'GET'
    ? await fetch(api + '?' + new URLSearchParams({ ...payload, action: accion }), { headers: h })
    : await fetch(api, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, h), body: JSON.stringify({ action: accion, payload }) });
  const t = await r.text();
  try { return Object.assign(JSON.parse(t), { _http: r.status }); } catch (e) { return { _http: r.status, _texto: t.slice(0, 300) }; }
};
// Una hoja (multipart, como la manda medico.html)
const hoja = async (api, tok, uid, n, archivo, { ahora = AHORA, extra = {}, campos = {} } = {}) => {
  const fd = new FormData();
  fd.append('action', 'MED_REPORTE_ARCHIVO');
  fd.append('uid', uid); fd.append('n', String(n));
  for (const [a, b] of Object.entries(campos)) fd.append(a, b);
  if (archivo) fd.append('archivo', new Blob([archivo.datos], { type: archivo.tipo }), archivo.nombre);
  const r = await fetch(api, { method: 'POST', headers: Object.assign({ 'X-Prueba-Ahora': ahora }, tok ? { Authorization: 'Bearer ' + tok } : {}, extra), body: fd });
  const t = await r.text();
  try { return Object.assign(JSON.parse(t), { _http: r.status }); } catch (e) { return { _http: r.status, _texto: t.slice(0, 300) }; }
};
const baja = async (id, tok, mini = false) => {
  const r = await fetch(DESC + '?tipo=med_reporte&id=' + id + (mini ? '&m=1' : '') + '&token=' + tok);
  return { http: r.status, tipo: r.headers.get('content-type') || '', nombre: r.headers.get('content-disposition') || '', datos: Buffer.from(await r.arrayBuffer()) };
};
// Las imágenes de prueba (hojas inventadas: rayas y recuadros, sin texto de nadie), con GD
const php = c => execSync(`php -r '${c}'`).toString();
const imagen = (archivo, w, h, tipo) => php(`$i = imagecreatetruecolor(${w}, ${h}); imagefill($i, 0, 0, imagecolorallocate($i, 250, 250, 245));
  $n = imagecolorallocate($i, 30, 30, 60); for ($y = 60; $y < ${h}; $y += 48) imageline($i, 40, $y, ${w} - 40, $y, $n);
  imagerectangle($i, 20, 20, ${w} - 21, ${h} - 21, $n); for ($k = 0; $k < 40; $k++) imagefilledrectangle($i, 60 + $k * 50 % (${w} - 120), 70 + $k * 97 % (${h} - 140), 100 + $k * 50 % (${w} - 120), 90 + $k * 97 % (${h} - 140), $n);
  ${tipo === 'png' ? `imagepng($i, "${archivo}");` : `imagejpeg($i, "${archivo}", 85);`}`);
const medida = archivo => php(`$s = getimagesize("${archivo}"); echo $s[0], "x", $s[1];`).trim();
const TXT = { datos: Buffer.from('esto no es una foto'), tipo: 'text/plain', nombre: 'notas.txt' };
const PDF = { datos: Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n'), tipo: 'application/pdf', nombre: 'Bitácora del turno.pdf' };

(async () => {
  try {
    imagen(TMP + '/hoja1.jpg', 1500, 2000, 'jpg');     // como la manda la pantalla (ya achicada)
    imagen(TMP + '/grande.jpg', 3000, 2250, 'jpg');    // una foto sin achicar: el servidor la deja de 2400
    imagen(TMP + '/hoja3.png', 900, 1200, 'png');
    const JPG1 = { datos: readFileSync(TMP + '/hoja1.jpg'), tipo: 'image/jpeg', nombre: 'hoja 1.jpg' };
    const GRANDE = { datos: readFileSync(TMP + '/grande.jpg'), tipo: 'image/jpeg', nombre: 'IMG_0001.jpg' };
    const PNG3 = { datos: readFileSync(TMP + '/hoja3.png'), tipo: 'image/png', nombre: 'hoja3.png' };
    const idMedico = +sql("SELECT id FROM usuarios WHERE usuario = 'medico'");
    const idPlanta = +sql("SELECT id FROM usuarios WHERE usuario = 'planta'");
    await pide(ATC, 'MEDICO_LISTAR', 'tok-medico', {}, { metodo: 'GET' });   // su tabla de tomas

    // ── Quién manda y quién ve ──
    let r = await pide(ATC, 'MED_REPORTES', 'tok-cliente', {}, { metodo: 'GET' });
    ok(r._http === 403, 'el cliente no ve los reportes del servicio médico (403)');
    r = await pide(ATC, 'MED_REPORTES', 'tok-punto1', {}, { metodo: 'GET' });
    ok(r._http === 403, 'el guardia tampoco (403)');
    r = await pide(ATC, 'MED_REPORTES', 'tok-nomina', {}, { metodo: 'GET' });
    ok(r._http === 403, 'Nómina tampoco (403)');
    r = await pide(ATC, 'MED_REPORTE_ENVIAR', 'tok-punto1', { uid: 'rep-guardia-0001', fecha: hoy, turno: 'D', cantidad: '3', archivos: 1 });
    ok(r._http === 403, 'el guardia no manda reportes (403)');
    r = await pide(ATC, 'MED_REPORTE_ENVIAR', 'tok-planta', { uid: 'rep-planta-0001', fecha: hoy, turno: 'D', cantidad: '3', archivos: 1 });
    ok(r.status === 'error' && /servicio médico/.test(r.message), 'el administrador de la planta los ve pero no los manda: ' + r.message);
    r = await pide(ATC, 'MED_REPORTES', 'tok-planta', {}, { metodo: 'GET' });
    ok(r.status === 'success' && r.todos === true && r.reportes.length === 0, 'el administrador de la planta: la lista (vacía)');
    ok(r.max_archivos === 20 && r.horas_quitar === 18 && r.max_bytes > 0, 'la lista dice los límites (20 hojas, 18 h, ' + r.max_bytes + ' bytes por hoja)');
    const MAX = r.max_bytes;

    // ── Lo que se valida antes de guardar ──
    const base = { uid: 'rep-atc-dia-0001', fecha: hoy, turno: 'D', cantidad: '35', archivos: 3, nota: 'Dos hojas y el PDF de la bitácora', creado: `${hoy} 11:58:00` };
    const mal = async (cambia, re, m) => { const x = await pide(ATC, 'MED_REPORTE_ENVIAR', 'tok-medico', Object.assign({}, base, cambia)); ok(x.status === 'error' && re.test(x.message || ''), m + ': ' + x.message); };
    await mal({ cantidad: 'treinta' }, /cuántas tomas/, 'la cantidad con letras no');
    await mal({ cantidad: '-4' }, /cuántas tomas/, 'una cantidad negativa no');
    await mal({ cantidad: '2001' }, /de 0 a 2000/, 'más de 2000 no');
    await mal({ cantidad: '' }, /cuántas tomas/, 'sin cantidad no');
    await mal({ archivos: 0 }, /Adjunta la evidencia/, 'con TA y sin evidencia no');
    await mal({ archivos: 21 }, /20 fotos/, 'más de 20 hojas no');
    await mal({ turno: 'X' }, /Elige el turno/, 'un turno que no es día ni noche no');
    await mal({ fecha: '2026-02-30' }, /Elige el turno/, 'una fecha que no existe no');
    await mal({ turno: 'N' }, /todavía no empieza/, 'el turno de noche de hoy, a las 12:00, todavía no empieza');
    await mal({ fecha: dia(hoy, 1) }, /todavía no empieza/, 'mañana tampoco');
    await mal({ fecha: dia(hoy, -8) }, /últimos 7 días/, 'un turno de hace 8 días no');
    await mal({ uid: 'x' }, /identificador/, 'sin un identificador del reporte no');
    ok(+sql('SELECT COUNT(*) FROM medico_reportes') === 0, 'nada de eso se guardó');

    // ── El reporte en partes: los datos y después cada hoja ──
    r = await pide(ATC, 'MED_REPORTE_ENVIAR', 'tok-medico', base);
    ok(r.status === 'success' && r.esperados === 3 && r.recibidos === 0 && JSON.stringify(r.faltan) === '[1,2,3]' && r.completo === false,
       'el servicio médico manda el reporte: espera 3 hojas — ' + r.message);
    ok(/Turno de día del .* 35 TA · 3 hojas/.test(r.message), 'el mensaje dice el turno, las TA y las hojas');
    const R1 = r.uid;
    r = await pide(ATC, 'MED_REPORTE_ENVIAR', 'tok-medico', Object.assign({}, base, { cantidad: '99' }));
    ok(r.status === 'success' && r.ya === true && JSON.stringify(r.faltan) === '[1,2,3]', 'el mismo reporte otra vez (la cola lo reenvía): no se repite y dice las hojas que faltan');
    ok(+sql("SELECT cantidad FROM medico_reportes WHERE uid = 'rep-atc-dia-0001'") === 35, 'y no cambia lo que ya estaba (35 TA)');
    r = await pide(ATC, 'MED_REPORTE_ENVIAR', 'tok-medico2', base);
    ok(r.status === 'error' && /otra cuenta/.test(r.message), 'otro médico no puede usar ese reporte: ' + r.message);

    r = await hoja(ATC, 'tok-medico', R1, 1, JPG1);
    ok(r.status === 'success' && r.n === 1 && r.recibidos === 1 && JSON.stringify(r.faltan) === '[2,3]', 'la hoja 1 (una foto ya achicada): ' + r.message);
    r = await hoja(ATC, 'tok-medico', R1, 1, JPG1);
    ok(r.status === 'success' && r.ya === true && r.recibidos === 1, 'la hoja 1 otra vez: no se repite');
    r = await hoja(ATC, 'tok-medico', R1, 4, JPG1);
    ok(r.status === 'error' && /trae 3 hojas/.test(r.message), 'una hoja 4 en un reporte de 3 no: ' + r.message);
    r = await hoja(ATC, 'tok-medico', R1, 0, JPG1);
    ok(r.status === 'error' && /trae 3 hojas/.test(r.message), 'la hoja 0 no');
    r = await hoja(ATC, 'tok-medico', R1, 2, TXT);
    ok(r.status === 'error' && /foto .* o un PDF/.test(r.message), 'un archivo de texto no es evidencia: ' + r.message);
    r = await hoja(ATC, 'tok-medico', R1, 2, { datos: Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(MAX + 1000, 32)]), tipo: 'application/pdf', nombre: 'enorme.pdf' });
    ok(r.status === 'error' && /pesa demasiado \(máximo .*MB\)/.test(r.message), 'una hoja de más del máximo no: ' + r.message);
    r = await hoja(ATC, 'tok-medico', R1, 2, null);
    ok(r.status === 'error' && /Falta la foto/.test(r.message), 'sin el archivo no: ' + r.message);
    r = await hoja(ATC, 'tok-medico2', R1, 2, JPG1);
    ok(r.status === 'error' && /otra cuenta/.test(r.message), 'otro médico no le agrega hojas: ' + r.message);
    r = await hoja(ATC, 'tok-medico', 'rep-no-existe-0001', 1, JPG1);
    ok(r.status === 'error' && /Primero se manda el reporte/.test(r.message), 'una hoja de un reporte que no llegó no: ' + r.message);
    r = await hoja(ATC, 'tok-medico', R1, 2, GRANDE);
    ok(r.status === 'success' && r.recibidos === 2, 'la hoja 2 (una foto grande, sin achicar)');
    r = await hoja(ATC, 'tok-medico', R1, 3, PDF);
    ok(r.status === 'success' && r.completo === true && /Reporte completo: llegaron sus 3 hojas/.test(r.message), 'la hoja 3 (un PDF): ' + r.message);
    r = await pide(ATC, 'MED_REPORTE_ENVIAR', 'tok-medico', base);
    ok(r.status === 'success' && r.ya === true && r.completo === true && r.faltan.length === 0, 'el reporte otra vez: ya está completo');

    // Lo que quedó guardado
    const filas = sql("SELECT n, tipo, ruta, mini, nombre FROM medico_reportes_archivos ORDER BY n").split('\n').map(l => l.split('\t'));
    ok(filas.length === 3 && filas[0][1] === 'jpg' && filas[1][1] === 'jpg' && filas[2][1] === 'pdf', 'tres hojas: foto, foto y PDF');
    ok(filas.every(f => /^medico\/\d{4}\/\d{2}\//.test(f[2]) && existsSync(UP + f[2])), 'en uploads/accesos/medico/AAAA/MM/');
    ok(filas[0][3] !== '' && filas[1][3] !== '' && filas[2][3] === '', 'las fotos con su miniatura; el PDF sin ella');
    ok(medida(UP + filas[0][2]) === '1500x2000', 'la foto ya achicada se guarda tal cual (1500×2000)');
    ok(medida(UP + filas[1][2]) === '2400x1800', 'la foto grande se guarda de 2400 px (' + medida(UP + filas[1][2]) + ')');
    ok(Math.max(...medida(UP + filas[0][3]).split('x').map(Number)) === 360, 'la miniatura, de 360 px');
    ok(filas[2][4] === 'Bitácora del turno.pdf', 'se recuerda el nombre del archivo: ' + filas[2][4]);
    ok(existsSync(UP + '.htaccess') && /denied/i.test(readFileSync(UP + '.htaccess', 'utf8')), 'la carpeta no se sirve directo (sólo por descargar.php)');

    // ── Un turno sin TA: sin evidencia también ──
    r = await pide(ATC, 'MED_REPORTE_ENVIAR', 'tok-medico2', { uid: 'rep-atc-noche-0001', fecha: dia(hoy, -2), turno: 'N', cantidad: '0', archivos: 0, nota: 'No hubo tomas' });
    ok(r.status === 'success' && r.completo === true && r.esperados === 0, 'un turno sin tomas (0 TA) se manda sin evidencia');

    // ── La llave de subida: lo que se quedó en el teléfono sube a nombre de quien lo llenó ──
    r = await pide(ATC, 'MED_REPORTE_ENVIAR', null, { uid: 'rep-atc-llave-0001', fecha: AYER, turno: 'N', cantidad: '12', archivos: 1, llave_envio: llave('medico') });
    ok(r.status === 'success' && r.esperados === 1, 'con la llave, sin sesión: el reporte de la noche de ayer');
    r = await hoja(ATC, null, 'rep-atc-llave-0001', 1, PNG3, { campos: { llave_envio: llave('medico') } });
    ok(r.status === 'success' && r.completo === true, 'con la llave, su hoja (PNG)');
    ok(sql("SELECT usuario_nombre FROM medico_reportes WHERE uid = 'rep-atc-llave-0001'") === 'ENF. LAURA MEDINA', 'quedó a nombre de quien lo llenó');
    r = await pide(ATC, 'MED_REPORTE_ENVIAR', null, { uid: 'rep-atc-llave-0002', fecha: AYER, turno: 'D', cantidad: '1', archivos: 1, llave_envio: llave('punto1') });
    ok(r._http === 403 && +sql("SELECT COUNT(*) FROM medico_reportes WHERE uid = 'rep-atc-llave-0002'") === 0, 'con la llave de un guardia no (403)');
    r = await pide(ATC, 'MED_REPORTE_ENVIAR', null, { uid: 'rep-atc-llave-0003', fecha: AYER, turno: 'D', cantidad: '1', archivos: 1, llave_envio: 'Linventada' });
    ok(r._http === 401, 'con una llave inventada no (401)');

    // ── Lo que ve la planta: todos, las tomas del sistema en cada turno y los turnos sin reporte ──
    const toma = (uid, cuando) => `('${uid}', '${cuando.slice(0, 10)}', '${cuando}', '${cuando}', '00287', '287', 120, 80, 'medico', 'ENF. LAURA MEDINA')`;
    sql(`INSERT INTO medico_tomas (uid, fecha, capturado, recibido, codigo, clave, sistolica, diastolica, usuario, usuario_nombre) VALUES
         ${toma('t-1', `${hoy} 06:10:00`)}, ${toma('t-2', `${hoy} 08:45:00`)}, ${toma('t-3', `${hoy} 11:30:00`)},
         ${toma('t-4', `${AYER} 21:00:00`)}, ${toma('t-5', `${hoy} 05:10:00`)}, ${toma('t-6', `${AYER} 10:00:00`)}`);
    r = await pide(ATC, 'MED_REPORTES', 'tok-planta', {}, { metodo: 'GET' });
    ok(r.status === 'success' && r.reportes.length === 3 && r.desde === dia(hoy, -6) && r.hasta === hoy, 'la planta ve los 3 reportes de los últimos 7 días');
    const dD = r.reportes.find(x => x.uid === R1), nA = r.reportes.find(x => x.uid === 'rep-atc-llave-0001');
    ok(dD && dD.cantidad === 35 && dD.reporto === 'ENF. LAURA MEDINA' && dD.completo && dD.archivos.length === 3 && dD.nota === 'Dos hojas y el PDF de la bitácora',
       'cada reporte con quién, cuántas TA, la nota y sus hojas');
    ok(dD && dD.tomas_sistema === 3, 'el turno de día de hoy: el sistema tiene 3 tomas registradas (' + (dD && dD.tomas_sistema) + ')');
    ok(nA && nA.tomas_sistema === 2, 'la noche de ayer: 2 (de las 21:00 y de las 05:10 de hoy) (' + (nA && nA.tomas_sistema) + ')');
    ok(dD.turno_texto.startsWith('Turno de día del ') && nA.turno_texto.startsWith('Turno de noche del '), 'el turno en palabras: ' + dD.turno_texto);
    ok(r.totales.reportes === 3 && r.totales.ta === 47 && r.totales.hojas === 4, 'los totales: 3 reportes, 47 TA, 4 hojas');
    ok(dD.archivos[0].mini === true && dD.archivos[2].tipo === 'pdf' && dD.archivos[2].mini === false, 'cada hoja dice si tiene miniatura');
    ok(dD.puede_quitar === false && dD.propio === false, 'el administrador de la planta no los quita');
    const sin = r.sin_reporte || [];
    ok(sin.length === 10, 'turnos que ya terminaron sin reporte: 10 de los 12 de la semana (' + sin.length + ')');
    ok(!sin.some(s => s.fecha === hoy), 'el turno de día de hoy todavía no termina: no cuenta como «sin reporte»');
    const ayerD = sin.find(s => s.fecha === AYER && s.turno === 'D');
    ok(ayerD && ayerD.tomas_sistema === 1 && /Turno de día del/.test(ayerD.texto), 'el día de ayer sin reporte, con 1 toma en el sistema');
    r = await pide(ATC, 'MED_REPORTES', 'tok-planta', { turno: 'N' }, { metodo: 'GET' });
    ok(r.reportes.length === 2 && r.reportes.every(x => x.turno === 'N') && r.sin_reporte.every(x => x.turno === 'N'), 'sólo los turnos de noche');
    r = await pide(ATC, 'MED_REPORTES', 'tok-planta', { desde: hoy, hasta: hoy }, { metodo: 'GET' });
    ok(r.reportes.length === 1 && r.reportes[0].uid === R1 && r.sin_reporte.length === 0, 'sólo hoy');
    r = await pide(ATC, 'MED_REPORTES', 'tok-admin', {}, { metodo: 'GET' });
    ok(r.status === 'success' && r.reportes.length === 3 && r.reportes.every(x => x.puede_quitar), 'Administración AVBA los ve todos y los puede quitar');

    // Un día omitido (omitidos.html: pruebas que no cuentan): sus tomas dejan de sumar en los turnos. Para omitirlo hace falta algo registrado
    await pide(ATC, 'ACCESO_REGISTRAR', 'tok-punto1', { uid: 'rep-atc-omitido-1', tipo: 'entrada', codigo: '00287', capturado: `${AYER} 09:00:00`, origen: 'manual' });
    const omitido = await pide(ATC, 'OMITIR', 'tok-admin', { fecha: AYER, aplicar: 1, motivo: 'Pruebas' });
    r = await pide(ATC, 'MED_REPORTES', 'tok-planta', {}, { metodo: 'GET' });
    const nO = (r.reportes || []).find(x => x.uid === 'rep-atc-llave-0001'), dO = (r.sin_reporte || []).find(s => s.fecha === AYER && s.turno === 'D');
    ok(omitido.status === 'success' && nO && nO.tomas_sistema === 1 && dO && dO.tomas_sistema === 0,
       'omitido el día de ayer, sus tomas ya no cuentan: en su noche queda 1 (la de las 05:10 de hoy) y en su día, ninguna');

    // ── Lo que ve el servicio médico: sólo lo suyo ──
    r = await pide(ATC, 'MED_REPORTES', 'tok-medico', {}, { metodo: 'GET' });
    ok(r.status === 'success' && r.todos === false && r.reportes.length === 2 && r.reportes.every(x => x.propio) && !('sin_reporte' in r),
       'el médico ve sólo sus 2 reportes, sin los turnos sin reporte');
    ok(r.reportes.every(x => !('tomas_sistema' in x)), 'ni las tomas del sistema de cada turno');
    ok(r.reportes.every(x => x.puede_quitar), 'los puede quitar en sus primeras 18 h');
    r = await pide(ATC, 'MED_REPORTES', 'tok-medico2', {}, { metodo: 'GET' });
    ok(r.reportes.length === 1 && r.reportes[0].uid === 'rep-atc-noche-0001', 'el otro médico, sólo el suyo');

    // ── descargar.php ──
    const idH = n => +sql(`SELECT a.id FROM medico_reportes_archivos a JOIN medico_reportes r ON r.id = a.reporte_id WHERE r.uid = '${R1}' AND a.n = ${n}`);
    let d = await baja(idH(1), 'tok-planta');
    ok(d.http === 200 && d.tipo === 'image/jpeg' && d.datos.length > 1000 && /REPORTE_MEDICO_.*_DIA_1\.jpg/.test(d.nombre), 'la planta ve la foto de la hoja 1: ' + d.nombre);
    writeFileSync(TMP + '/mini.jpg', (await baja(idH(1), 'tok-planta', true)).datos);
    ok(Math.max(...medida(TMP + '/mini.jpg').split('x').map(Number)) === 360, 'y su miniatura (&m=1)');
    d = await baja(idH(3), 'tok-admin');
    ok(d.http === 200 && d.tipo === 'application/pdf' && d.datos.toString().startsWith('%PDF-'), 'Administración ve el PDF');
    d = await baja(idH(2), 'tok-medico');
    ok(d.http === 200 && d.tipo === 'image/jpeg', 'el médico ve las hojas de su reporte');
    d = await baja(idH(2), 'tok-medico2');
    ok(d.http === 404, 'el otro médico no (404)');
    d = await baja(idH(2), 'tok-punto1');
    ok(d.http === 404, 'el guardia no (404)');
    d = await baja(idH(2), 'tok-cliente');
    ok(d.http === 403, 'el cliente no (403)');
    d = await baja(idH(2), 'tok-nomina');
    ok(d.http === 403, 'Nómina no (403)');
    const fotoMed = await fetch(DESC + '?tipo=persona_foto&id=1&token=tok-medico');
    ok(fotoMed.status === 403, 'el médico sigue sin bajar lo demás (persona_foto: 403)');

    // ── En ATC no hay vista previa de los perfiles: ni ver, ni mandar, ni quitar como otra cuenta ──
    const como = id => ({ 'X-Vista-Previa': String(id) });
    r = await pide(ATC, 'MED_REPORTES', 'tok-admin', {}, { metodo: 'GET', extra: como(idMedico) });
    ok(r._http === 403 && r.codigo === 'VISTA_PREVIA' && !r.reportes, 'en ATC no hay vista previa de los perfiles: como el médico no se ve nada (403)');
    r = await pide(ATC, 'MED_REPORTES', 'tok-admin', {}, { metodo: 'GET', extra: como(idPlanta) });
    ok(r._http === 403 && r.codigo === 'VISTA_PREVIA' && !r.reportes, 'como la planta tampoco (403)');
    r = await pide(ATC, 'MED_REPORTE_ENVIAR', 'tok-admin', { uid: 'rep-vp-0001', fecha: hoy, turno: 'D', cantidad: '0', archivos: 0 }, { extra: como(idMedico) });
    ok(r._http === 403 && r.codigo === 'VISTA_PREVIA' && +sql("SELECT COUNT(*) FROM medico_reportes WHERE uid = 'rep-vp-0001'") === 0, 'ni manda un reporte a nombre de otra cuenta (403)');
    r = await pide(ATC, 'MED_REPORTE_QUITAR', 'tok-admin', { uid: R1 }, { extra: como(idPlanta) });
    ok(r._http === 403 && r.codigo === 'VISTA_PREVIA' && +sql(`SELECT COUNT(*) FROM medico_reportes WHERE uid = '${R1}'`) === 1, 'ni lo quita (403)');

    // ── Quitar ──
    r = await pide(ATC, 'MED_REPORTE_QUITAR', 'tok-medico2', { uid: R1 });
    ok(r.status === 'error' && /quien lo mandó/.test(r.message), 'otro médico no lo quita: ' + r.message);
    r = await pide(ATC, 'MED_REPORTE_QUITAR', 'tok-planta', { uid: R1 });
    ok(r.status === 'error' && /quien lo mandó/.test(r.message), 'el administrador de la planta tampoco');
    r = await pide(ATC, 'MED_REPORTE_QUITAR', 'tok-medico', { uid: R1 }, { ahora: `${dia(hoy, 1)} 07:00:00` });
    ok(r.status === 'error' && /18 horas/.test(r.message), 'quien lo mandó, después de 18 horas, no: ' + r.message);
    const rutas = filas.flatMap(f => [f[2], f[3]]).filter(Boolean);
    r = await pide(ATC, 'MED_REPORTE_QUITAR', 'tok-medico', { uid: R1 });
    ok(r.status === 'success' && /Se quitó el reporte/.test(r.message), 'quien lo mandó lo quita en sus primeras 18 h: ' + r.message);
    ok(rutas.every(f => !existsSync(UP + f)) && +sql(`SELECT COUNT(*) FROM medico_reportes WHERE uid = '${R1}'`) === 0, 'se borran sus hojas y sus miniaturas');
    r = await pide(ATC, 'MED_REPORTE_QUITAR', 'tok-medico', { uid: R1 });
    ok(r.status === 'success' && r.ya === true, 'quitarlo otra vez no falla');
    const rutasLlave = sql("SELECT CONCAT(a.ruta, ' ', a.mini) FROM medico_reportes_archivos a JOIN medico_reportes r ON r.id = a.reporte_id WHERE r.uid = 'rep-atc-llave-0001'").split(/\s+/).filter(Boolean);
    ok(rutasLlave.length === 2 && rutasLlave.every(f => existsSync(UP + f)), 'el reporte de la noche de ayer: su hoja PNG y su miniatura en la carpeta');
    r = await pide(ATC, 'MED_REPORTE_QUITAR', 'tok-admin', { uid: 'rep-atc-llave-0001' }, { ahora: `${dia(hoy, 5)} 07:00:00` });
    ok(r.status === 'success', 'Administración AVBA lo quita cuando sea');
    ok(rutasLlave.every(f => !existsSync(UP + f)), 'y sus hojas se borran de la carpeta');
    r = await pide(ATC, 'MED_REPORTE_ENVIAR', 'tok-medico', base);
    ok(r.status === 'success' && !r.ya && r.esperados === 3, 'quitado, se puede volver a mandar');
  } catch (e) { fallas++; console.log('FALLA', e.stack || e); }
  rmSync(TMP, { recursive: true, force: true });
  console.log(fallas ? `\n${fallas} FALLAS` : '\nTODAS LAS PRUEBAS PASARON');
  process.exit(fallas ? 1 : 0);
})();
