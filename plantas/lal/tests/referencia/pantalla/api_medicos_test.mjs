// LOS DOCUMENTOS MÉDICOS (cuidado 67; api/DocMedicos.php, api/Documental.php, descargar.php). Pedido del usuario (29/12/2026): «El análisis de documentos médicos quedará exclusivo para
// servicio médico de quantum, es decir tendremos usuarios destinados para la validación de ese tipo de documentos, Gemini analizará si el documento pertenece a la persona que se le asignó y
// podrá dar recomendaciones sobre la salud de la persona para el análisis de el médico de quantum». Sólo ese perfil los abre y los decide; a los demás no les llega nada de la salud de nadie;
// la lectura copia y las sugerencias salen de reglas del servidor. Con un Gemini y un correo de PRUEBA. Todo inventado.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { geminiFalso, bien } from './gemini_falso.mjs';
import { smtpFalso } from './smtp_falso.mjs';
const LAL = 'http://localhost:8796/controlaccesos-lal/', CARPETA = '/tmp/ca-plantas/controlaccesos-lal', CONFIG = CARPETA + '/config/config.php', PUERTO_G = 8796 + 5, PUERTO_SMTP = 2529, DE = 'certificaciones@avba.com.mx', CONFIG_GESTION = '/tmp/ca-plantas/config/config.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const root = q => execSync('mysql -uroot', { input: q });
const sql = (q, base = 'ca_prueba_lal') => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base}`, { input: q }).toString().trim();
const pedir = async (accion, tok, payload = {}, metodo = 'POST', h0 = {}) => {
  const h = { ...(tok ? { Authorization: 'Bearer ' + tok } : {}), ...h0 };
  const r = metodo === 'GET' ? await fetch(LAL + 'api/index.php?' + new URLSearchParams({ ...payload, action: accion }), { headers: h })
    : await fetch(LAL + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', ...h }, body: JSON.stringify({ action: accion, payload }) });
  const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch (e) { j = { roto: t.slice(0, 300) }; }
  return Object.assign(j, { http: r.status, crudo: t });
};
const hoy = new Date().toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' }).slice(0, 10), mas = n => new Date(Date.parse(hoy + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const php = (q, extra = {}) => execSync('php', { input: `<?php require '${CARPETA}/api/helpers.php'; require '${CARPETA}/api/DocMedicos.php'; ${q}`, ...extra }).toString();
const SALUD = /164|102|hipertensi|epilep|clonazepam|anfetamina|restricci|«?apto con|glucosa|marihuana|sugerenc|presión arterial/i;      // nada de esto le llega a quien no es el servicio médico
const orig = fs.readFileSync(CONFIG, 'utf8'); fs.writeFileSync(CONFIG, orig + `\ndefine('GEMINI_URL', 'http://127.0.0.1:${PUERTO_G}');\n`);
const g = await geminiFalso({ puerto: PUERTO_G }), smtp = await smtpFalso({ puerto: PUERTO_SMTP });
try {
  root(`DROP DATABASE IF EXISTS ca_prueba_gestion; CREATE DATABASE ca_prueba_gestion CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; GRANT ALL ON ca_prueba_gestion.* TO 'prueba'@'127.0.0.1'; FLUSH PRIVILEGES;`);
  sql(`CREATE TABLE avba_smtp_config (id INT PRIMARY KEY, host VARCHAR(190), port INT, encryption VARCHAR(10), username VARCHAR(190), password VARCHAR(190), from_email VARCHAR(190), from_name VARCHAR(190), firma_nombre VARCHAR(190), firma_web VARCHAR(190), firma_html TEXT);
       INSERT INTO avba_smtp_config VALUES (1, '127.0.0.1', ${PUERTO_SMTP}, 'ninguna', '${DE}', 'clave-smtp-medicos', '${DE}', 'AVBA', 'AVBA de prueba', '', '')`, 'ca_prueba_gestion');
  fs.mkdirSync(path.dirname(CONFIG_GESTION), { recursive: true });
  fs.writeFileSync(CONFIG_GESTION, `<?php\ndefine('DB_HOST', '127.0.0.1');\ndefine('DB_NAME', 'ca_prueba_gestion');\ndefine('DB_USER', 'prueba');\ndefine('DB_PASS', 'prueba');\n`);

  // ── La lista: qué es médico ──
  await pedir('DOC_TIPOS_TIPICOS', 'tok-admin'); let r = await pedir('DOC_TIPOS', 'tok-admin', {}, 'GET'); const T = Object.fromEntries(r.tipos.map(t => [t.nombre, t]));
  ok(r.tipos.filter(t => t.medico).map(t => t.nombre).join() === 'Certificado médico,Antidoping', 'de la lista de La Laguna, son médicos el certificado médico y el antidoping; los otros 6, no');
  r = await pedir('DOC_TIPO_GUARDAR', 'tok-admin', { ambito: 'P', nombre: 'Tarjeta de vacunación', vigencia: 'N', medico: 0 }); const VAC = r.id;
  await pedir('DOC_TIPO_GUARDAR', 'tok-admin', { ambito: 'P', nombre: 'Prueba de esfuerzo', vigencia: 'N', medico: 1 }); await pedir('DOC_TIPO_GUARDAR', 'tok-admin', { ambito: 'E', nombre: 'Plan médico de la empresa', vigencia: 'N', medico: 1 });
  r = Object.fromEntries((await pedir('DOC_TIPOS', 'tok-admin', {}, 'GET')).tipos.map(t => [t.nombre, t.medico]));
  ok(r['Prueba de esfuerzo'] === true && r['Tarjeta de vacunación'] === false && r['Plan médico de la empresa'] === false, 'Administración dice quién valida cada uno; uno de la empresa nunca es médico');
  sql("UPDATE doc_tipos SET activo = 0 WHERE nombre IN ('Tarjeta de vacunación', 'Prueba de esfuerzo', 'Plan médico de la empresa', 'DC-3', 'CV')");
  ok(php("foreach (['Cédula del médico','CV del médico','Póliza de gastos médicos','Curso de primeros auxilios','Examen Médico de ingreso','Anti-doping','Prueba toxicológica'] as $n) echo DocMedicos::esTipo(['ambito'=>'P','nombre'=>$n]) ? 1 : 0;") === '0000111', 'por su nombre no confunde la cédula, el CV ni una póliza');

  // ── La cuenta: la crea Administración; sólo hace eso ──
  r = await pedir('DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'Montajes Industriales Demo SA de CV', correos: 'contacto@montajes-demo.com', usuario: 'montajes.demo', password: 'Muro-Alto-26' }); const E = r.id, P = (await pedir('LOGIN', '', { usuario: 'montajes.demo', password: 'Muro-Alto-26' })).token;
  r = await pedir('DOC_EMPRESAS', 'tok-planta', {}, 'GET'); ok(r.medico.tipos === 3 && r.medico.cuentas === 0, 'sin cuenta del servicio médico, se avisa (la planta y Administración)');
  r = await pedir('CUENTA_CREAR', 'tok-admin', { usuario: 'medico.quantum', nombre: 'Dra. Elena Robles Demo', rol: 'MEDICOQUANTUM', password: 'Servicio2026' }); ok(r.status === 'success', 'Administración crea la cuenta: «' + r.message + '»');
  ok((await pedir('CUENTA_CREAR', 'tok-planta', { usuario: 'otra.medica', nombre: 'Otra', rol: 'MEDICOQUANTUM', password: 'Servicio2026' })).status !== 'success', 'la planta no');
  r = await pedir('LOGIN', '', { usuario: 'medico.quantum', password: 'Servicio2026' }); const M = r.token; ok(r.status === 'success' && !r.llave_envio, 'entra, sin llave de subida');
  for (const a of ['DOC_EMPRESAS', 'DOC_EMPRESA', 'DOC_PERSONA', 'DOC_TIPOS', 'DOC_SUBIR', 'DOC_CUMPLE', 'DOC_IA', 'LISTAR_ACCESOS', 'PADRON_LISTAR', 'CUENTAS', 'MEDICO_LISTAR', 'TABLERO', 'ACCESO_REGISTRAR', 'CARNETS_INGRESO', 'PADRON_CAJA'])
    ok((await pedir(a, M, { id: E })).http === 403, a + ': la cuenta del servicio médico no (403)');
  ok((await pedir('DOC_MEDICOS', 'tok-admin', {}, 'GET')).status === 'error' && (await pedir('DOC_MEDICOS', P, {}, 'GET')).http === 403, 'y los validados sólo los ve ella');

  // ── La empresa sube; la lectura copia ──
  await pedir('DOC_IA_GUARDAR', 'tok-admin', { clave: g.clave, modo: 'aprueba' });
  const R1 = (await pedir('DOC_PERSONA_GUARDAR', P, { nombre: 'Ramiro Esteban Villarreal Duarte', puesto: 'Andamiero' })).persona; let n = 0;
  const subir = async (t, extra = {}, tok = P) => {
    const uid = 'medico-doc-' + String(++n).padStart(4, '0'), x = await pedir('DOC_SUBIR', tok, { uid, tipo_id: T[t].id, persona_id: T[t].ambito === 'P' ? R1.id : 0, empresa_id: E, archivos: 1, ...(T[t].vigencia === 'D' ? { fecha: mas(-3) } : T[t].vigencia === 'V' ? { vence: mas(500) } : {}), nota: T[t].medico ? 'Está tomando clonazepam' : '', ...extra });
    if (x.status !== 'success') throw new Error('subir ' + t + ': ' + x.message);
    const fd = new FormData(); fd.append('action', 'DOC_ARCHIVO'); fd.append('uid', uid); fd.append('n', '1'); fd.append('archivo', new Blob([Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n% ' + uid)], { type: 'application/pdf' }), 'doc.pdf');
    const f = await (await fetch(LAL + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer ' + tok }, body: fd })).json();
    return Object.assign(uid + '', { texto: f.message, id: +sql(`SELECT id FROM doc_documentos WHERE uid = '${uid}'`), hoja: +sql(`SELECT h.id FROM doc_hojas h JOIN doc_documentos d ON d.id = h.documento_id WHERE d.uid = '${uid}'`), uid });
  };
  const LEIDO = (c = {}) => bien({ que_es: 'Certificado médico', titular: 'Ramiro Esteban Villarreal Duarte', fecha_documento: mas(-3), resultado: 'favorable', resultado_texto: 'APTO CON RESTRICCIONES', cedula: '0000000', observaciones: ['La presión arterial está tachada'],
    mediciones: [{ que: 'presion_arterial', nombre: 'Presión arterial', valor: '164/102 mmHg' }, { que: 'glucosa', nombre: 'Glucosa', valor: '131 mg/dL', ayuno: 'si' }, { que: 'frecuencia_cardiaca', nombre: 'FC', valor: '72 lpm' }, { que: 'otro', nombre: 'Prueba de embarazo', valor: 'Negativa' }],
    sustancias: [], menciones: [{ tipo: 'restriccion', texto: 'Usar lentes' }, { tipo: 'padecimiento', texto: 'Epilepsia controlada' }, { tipo: 'medicamento', texto: 'Clonazepam 0.5 mg' }, { tipo: 'padecimiento', texto: 'VIH positivo' }, { tipo: 'alergia', texto: 'Negadas' }], ...c });
  g.peticiones.length = 0; g.respuesta = LEIDO(); const d1 = await subir('Certificado médico'); ok(/lo revisa el servicio médico de Quantum/.test(d1.texto), 'al subirlo se le dice quién lo revisa: «' + d1.texto + '»');
  r = await pedir('DOC_ANALIZAR', P, { uid: d1.uid });
  ok(r.ia.veredicto === 'bien' && r.decidio === '' && !('salud' in r.ia) && !SALUD.test(JSON.stringify(r.ia)), 'la empresa ve si es de la persona, sin nada de su salud: «' + r.ia.hallazgos.map(h => h[1]).join(' ') + '»');
  ok(sql(`SELECT estado FROM doc_documentos WHERE id = ${d1.id}`) === 'P', 'con «aprueba lo que está bien» encendido, un documento médico no se aprueba solo');
  const tx = g.peticiones.at(-1).cuerpo.contents[0].parts.at(-1).text, q = JSON.stringify(g.peticiones.at(-1).cuerpo);
  ok(/no interpretes, no diagnostiques y no des consejos ni recomendaciones/.test(tx) && !/RAMIRO|VILLARREAL|Montajes|Andamiero|clonazepam/i.test(q.replace(/"data":"[^"]*"/, '')) && /mediciones/.test(q), 'al lector sólo se le pide copiar: ni el nombre, ni el puesto, ni la nota de la empresa');
  g.respuesta = LEIDO({ titular: 'Julio César Zamarripa Escamilla' }); const otro = await subir('Antidoping'); r = await pedir('DOC_ANALIZAR', P, { uid: otro.uid });
  ok(r.ia.veredicto === 'mal' && r.decidio === '' && /a nombre de «Julio César Zamarripa Escamilla»/.test(r.ia.hallazgos[0][1]) && sql(`SELECT estado FROM doc_documentos WHERE id = ${otro.id}`) === 'P', 'uno de otra persona: se dice al momento, y tampoco se regresa solo');
  const ine = await subir('INE'); g.respuesta = bien({ que_es: 'INE', titular: 'Ramiro Esteban Villarreal Duarte', fecha_vencimiento: mas(500) }); r = await pedir('DOC_ANALIZAR', P, { uid: ine.uid });
  ok(r.decidio === 'A' && !/mediciones/.test(JSON.stringify(g.peticiones.at(-1).cuerpo)), 'los demás siguen igual: la INE correcta se aprueba sola, y no se le pregunta nada médico');

  // ── Quién lo ve ──
  const hoja = async (tok, id, m = '') => (await fetch(LAL + 'descargar.php?tipo=doc_hoja&id=' + id + m + '&token=' + tok)).status;
  const REV = (await pedir('CUENTA_CREAR', 'tok-admin', { usuario: 'revisora.demo', nombre: 'Revisora Demo', rol: 'REVISOR', password: 'Revision2026' })) && (await pedir('LOGIN', '', { usuario: 'revisora.demo', password: 'Revision2026' })).token;
  ok(await hoja(M, d1.hoja) === 200 && await hoja(P, d1.hoja) === 200, 'el archivo lo abren el servicio médico y la empresa que lo subió');
  for (const [t, q] of [['tok-admin', 'Administración'], [REV, 'la revisión de AVBA'], ['tok-planta', 'la planta'], ['tok-caseta', 'la caseta']]) ok(await hoja(t, d1.hoja) >= 400 && await hoja(t, d1.hoja, '&m=1') >= 400, q + ' no abre el archivo');
  ok(await hoja(M, ine.hoja) >= 400 && await hoja('tok-admin', ine.hoja) === 200, 'y el servicio médico no abre la INE (Administración sí)');
  for (const [t, q] of [['tok-admin', 'Administración'], [REV, 'la revisión'], ['tok-planta', 'la planta']]) {
    const f = await pedir('DOC_EMPRESA', t, { id: E }, 'GET'), pe = await pedir('DOC_PERSONA', t, { id: R1.id }, 'GET'), x = f.personas[0].req.find(z => z.nombre === 'Certificado médico');
    ok(!SALUD.test(f.crudo.replace(/Certificado médico|Antidoping/g, '')) && !SALUD.test(pe.crudo) && x.nuevo.hojas.length === 0 && x.nuevo.reservado === 1 && x.nuevo.nota === '' && !x.nuevo.ia && x.texto === 'Lo revisa el servicio médico de Quantum', q + ' ve cómo va («' + x.texto + '») y nada más: ni hojas, ni nota, ni lectura');
    if (t !== 'tok-planta') { const c = await pedir('DOC_COLA', t, {}, 'GET'); ok(!c.cola.some(z => /médico|Antidoping/.test(z.tipo)) && c.total === c.cola.length && c.medico.esperan === 2 && c.medico.cuentas === 1 && !SALUD.test(JSON.stringify(c.cola)), 'en la fila de ' + q + ' no están; se le dice cuántos esperan (' + c.medico.esperan + ')'); }
    r = await pedir('DOC_ANALIZAR', t, { id: d1.id, otra: 1 }); ok(r.ia === null && !SALUD.test(r.crudo), 'ni pidiendo que se lea otra vez');
  }
  for (const [t, q] of [['tok-admin', 'Administración'], [REV, 'la revisión de AVBA']]) { r = await pedir('DOC_REVISAR', t, { id: d1.id, accion: 'aprobar', fecha: mas(-3) }); ok(r.status === 'error' && /valida sólo el servicio médico de Quantum/.test(r.message), q + ' no lo aprueba: «' + r.message + '»'); }
  r = await pedir('DOC_MIO', P, {}, 'GET'); if (!r.personas) console.log(r.crudo.slice(0, 600)); let x = r.personas[0].req.find(z => z.nombre === 'Certificado médico'); ok(x.medico && x.nuevo.hojas.length === 1 && x.nuevo.ia.veredicto === 'bien' && !('salud' in x.nuevo.ia) && !SALUD.test(JSON.stringify(x.nuevo.ia)) && r.resumen.en_medico === 2 && r.resumen.por_revisar === 0, 'la empresa ve el suyo, sin lo que se copió de salud');
  ok(!/Usar lentes|164/.test(sql("SELECT JSON_EXTRACT(datos, '$.datos'), JSON_EXTRACT(datos, '$.hallazgos') FROM doc_analisis")) && !/embaraz|VIH/i.test(sql('SELECT datos FROM doc_analisis')), 'en la base, lo de salud va aparte; lo que la ley no deja pedir (embarazo, VIH) ni se guarda');

  // ── Lo que ve el médico ──
  r = await pedir('DOC_COLA', M, {}, 'GET'); if (!r.cola) console.log(r.http, r.crudo.slice(0, 900)); let c = r.cola.find(z => z.id === d1.id);
  ok(r.total === 2 && r.cola.every(z => ['Certificado médico', 'Antidoping'].includes(z.tipo)) && r.motivos.includes('La persona debe presentarse en el servicio médico de la planta') && !r.medico, 'su fila: sólo los 2 médicos, con sus propios motivos');
  const pt = c.ia.salud.puntos.map(p => p.join(' | ')), hay = (re, m) => ok(pt.some(p => re.test(p)), m + ': ' + (pt.find(p => re.test(p)) || 'no está'));
  hay(/^mal \| Presión arterial 164\/102: hipertensión grado 2\. \| Repite la toma en reposo.*100\/60 a 139\/89/, 'la presión, con los límites de la planta'); hay(/^duda \| Glucosa 131 mg\/dL en ayuno/, 'la glucosa'); hay(/^duda \| Trae una restricción: «Usar lentes»\. \| Confirma que su trabajo \(andamiero\)/, 'la restricción, contra su puesto');
  hay(/Epilepsia controlada.*trabajar en altura/, 'el padecimiento'); hay(/Clonazepam.*Puede dar sueño/, 'el medicamento'); hay(/tachada.*Compruébalo/, 'lo raro de la hoja');
  ok(c.ia.salud.riesgo === 'trabajo en altura' && c.ia.salud.puntos[0][0] === 'mal' && !/embaraz|VIH/i.test(r.crudo) && c.ia.salud.valores.find(v => v.nombre === 'FC').n === 'bien' && c.nota === 'Está tomando clonazepam', 'lo más importante primero, su trabajo a la vista y la nota de la empresa');
  ok(!/gemini|google/i.test(r.crudo), 'no se nombra a quien lee');
  r = await pedir('DOC_REVISAR', M, { id: ine.id, accion: 'observar', motivo: 'No me toca' }); ok(r.status === 'error' && /sólo los documentos médicos/.test(r.message), 'el servicio médico no decide los demás');
  g.respuesta = LEIDO(); r = await pedir('DOC_ANALIZAR', M, { id: d1.id, otra: 1 }); ok(r.ia.salud && r.ia.salud.puntos.length > 3, 'y puede pedir que se lea otra vez'); r = await pedir('DOC_ANALIZAR', M, { id: ine.id }); ok(r.status === 'error', 'de los demás, no');

  // ── Decide ──
  r = await pedir('DOC_REVISAR', M, { id: otro.id, accion: 'observar', motivo: 'No es de esta persona', nota_medica: 'El laboratorio lo mandó con otro nombre; positivo a anfetaminas' }); ok(r.status === 'success' && r.aviso === 'enviado', 'lo regresa con su motivo: «' + r.message + '»');
  const co = JSON.stringify(smtp.mensajes || smtp.correos || smtp); ok(!/anfetaminas/i.test(co), 'el correo a la empresa no lleva la nota médica');
  r = await pedir('DOC_MIO', P, {}, 'GET'); x = r.personas[0].req.find(z => z.nombre === 'Antidoping'); ok(x.estado === 'observado' && /No es de esta persona/.test(x.texto) && !/anfetaminas|laboratorio lo mandó/i.test(r.crudo), 'la empresa ve el motivo, no la nota');
  const af = await pedir('DOC_EMPRESA', 'tok-admin', { id: E }, 'GET'); ok(!/anfetaminas/i.test(af.crudo) && af.personas[0].acceso.motivos.some(m => m === 'FALTA: ANTIDOPING') && !/POR CORREGIR: ANTIDOPING|RECHAZADO/.test(af.crudo), 'en la caseta sólo dice «FALTA: ANTIDOPING», no que se regresó');
  g.respuesta = LEIDO({ que_es: 'Antidoping', resultado_texto: 'NEGATIVO', mediciones: [], menciones: [], observaciones: [], sustancias: [{ nombre: 'Marihuana', resultado: 'negativo' }, { nombre: 'Cocaína', resultado: 'negativo' }] });
  const d3 = await subir('Antidoping'); await pedir('DOC_ANALIZAR', P, { uid: d3.uid }); r = await pedir('DOC_COLA', M, {}, 'GET'); c = r.cola.find(z => z.id === d3.id); ok(c.ia.salud.puntos.length === 0 && c.ia.salud.sustancias.length === 2, 'un antidoping negativo: nada que ver con calma');
  for (const id of [d1.id, d3.id]) { r = await pedir('DOC_REVISAR', M, { id, accion: 'aprobar', fecha: mas(-3), nota_medica: id === d1.id ? 'Repetí la toma: 128/82. Con lentes.' : '' }); ok(r.status === 'success', 'lo valida: «' + r.message + '»'); }
  r = await pedir('DOC_MEDICOS', M, {}, 'GET'); ok(r.documentos.length === 3 && r.documentos.find(z => z.id === d1.id).nota_medica === 'Repetí la toma: 128/82. Con lentes.' && r.documentos.every(z => z.revisor === 'DRA. ELENA ROBLES DEMO' || /Elena/i.test(z.revisor)), 'en «Revisados» quedan los 3, con su nota y quién los decidió');
  ok((await pedir('DOC_MEDICOS', M, { q: 'villarreal ramiro' }, 'GET')).documentos.length === 3 && (await pedir('DOC_MEDICOS', M, { q: 'nadie' }, 'GET')).documentos.length === 0 && (await pedir('DOC_MEDICOS', M, { q: "%' OR 1=1" }, 'GET')).documentos.length === 0, 'y se buscan por el nombre');
  g.respuesta = LEIDO(); const d4 = await subir('Certificado médico'); r = await pedir('DOC_COLA', M, {}, 'GET'); ok(r.cola.find(z => z.id === d4.id).anterior.nota_medica === 'Repetí la toma: 128/82. Con lentes.', 'al renovar, el médico ve su nota de la vez pasada');

  // ── Cambiando la lista tampoco se abren ──
  r = await pedir('DOC_TIPO_GUARDAR', 'tok-admin', { id: T['Certificado médico'].id, medico: 0 }); ok(r.status === 'error' && /no pueden pasar a AVBA/.test(r.message), 'Administración no pasa a AVBA un documento médico que ya tiene archivos: «' + r.message + '»');
  await pedir('DOC_TIPO_GUARDAR', 'tok-admin', { id: T['Certificado médico'].id, nombre: 'Hoja de ingreso' }); ok((await pedir('DOC_TIPOS', 'tok-admin', {}, 'GET')).tipos.find(t => t.id === T['Certificado médico'].id).medico === true && await hoja('tok-admin', d1.hoja) >= 400 && await hoja(M, d1.hoja) === 200, 'ni cambiándole el nombre: sigue siendo médico'); await pedir('DOC_TIPO_GUARDAR', 'tok-admin', { id: T['Certificado médico'].id, nombre: 'Certificado médico' });
  r = await pedir('DOC_PERSONA_GUARDAR', 'tok-admin', { id: R1.id, nombre: 'Ramiro Esteban Villarreal Duarte', puesto: 'Andamiero de primera' }); ok(r.status === 'success' && !SALUD.test(r.crudo) && !new RegExp('"id":' + d1.hoja + ',"n":1').test(r.crudo), 'al corregir a la persona, la respuesta tampoco trae sus hojas médicas');

  // ── «Sí cumple» sin archivo ──
  const R2 = (await pedir('DOC_PERSONA_GUARDAR', P, { nombre: 'Lucía Fernanda Ochoa Mireles', puesto: 'Supervisora' })).persona;
  r = await pedir('DOC_CUMPLE', 'tok-planta', { persona_id: R2.id, tipo_id: T['Antidoping'].id }); ok(r.status === 'error' && /no se marca sin archivo/.test(r.message), 'la planta no marca «sí cumple» en uno médico');
  r = await pedir('DOC_CUMPLE', 'tok-planta', { persona_id: R2.id, todo: 'persona' }); ok(r.marcados === 1 && /Los médicos no: los valida el servicio médico de Quantum/.test(r.message), 'marcar todo lo de la persona deja fuera los médicos: «' + r.message + '»');
  ok((await pedir('DOC_EMPRESA', 'tok-planta', { id: E }, 'GET')).resumen.pendientes_personal === 0, 'y ya no cuentan como algo que marcar');

  // ── La vista previa de Administración: la pantalla, sin documentos ──
  r = await pedir('DOC_COLA', 'tok-admin', {}, 'GET', { 'X-Vista-Previa': 'rol:MEDICOQUANTUM' }); const v = await pedir('DOC_MEDICOS', 'tok-admin', {}, 'GET', { 'X-Vista-Previa': 'rol:MEDICOQUANTUM' });
  ok((r.status === 'error' || r.total === 0 && r.cola.length === 0) && (v.status === 'error' || v.documentos.length === 0), 'con «Ver como el servicio médico», Administración no ve ningún documento');

  // ── Las sugerencias, una por una ──
  const sug = (s, tipo = 'Certificado médico', pe = { puesto: 'AUXILIAR', actividades: '' }) => JSON.parse(php(`echo json_encode(DocMedicos::sugerencias(json_decode(base64_decode('${Buffer.from(JSON.stringify({ mediciones: [], sustancias: [], menciones: [], cedula: '1', resultado: 'favorable', resultado_texto: 'Apto', raro: [], ...s })).toString('base64')}'), true), '${tipo}', json_decode(base64_decode('${Buffer.from(JSON.stringify(pe)).toString('base64')}'), true)));`));
  const ta = v => { const z = sug({ mediciones: [{ que: 'presion_arterial', nombre: 'TA', valor: v, ayuno: '' }] }); return (z.puntos[0] || ['nada'])[0]; };
  ok(ta('118/76') === 'nada' && ta('100/60 mmHg') === 'nada' && ta('139 / 89') === 'info' && ta('140/90') === 'duda' && ta('160/95') === 'mal' && ta('185/112') === 'mal' && ta('92/58') === 'duda', 'la presión: dentro del límite, nada; arriba o abajo, avisa (los mismos límites que la toma de tensión)');
  ok(ta('ilegible') === 'duda' && ta('76/118') === 'nada' && ta('150 sobre 95') === 'duda' && ta('16.4/10.2') === 'mal' && ta('110/70 y 164/102') === 'mal' && ta('1120/80') === 'duda', 'una presión escrita de otra forma se entiende; si no se puede, lo dice (y no que falta)');
  const gl = (v, a) => (sug({ mediciones: [{ que: 'presion_arterial', nombre: 'TA', valor: '118/76', ayuno: '' }, { que: 'glucosa', nombre: 'Glucosa', valor: v, ayuno: a }] }).puntos[0] || ['nada'])[0];
  ok(gl('92 mg/dL', 'si') === 'nada' && gl('112', 'si') === 'info' && gl('126', 'si') === 'duda' && gl('126', '') === 'duda' && gl('110', '') === 'nada' && gl('15 mmol/L', '') === 'mal' && gl('2 h posprandial: 150', 'no') === 'duda' && gl('145', '') === 'duda' && gl('60', '') === 'mal' && gl('240', 'no') === 'mal' && gl('5.4 mmol/L', 'si') === 'nada', 'la glucosa, según si fue en ayuno');
  let z = sug({ resultado: 'desfavorable', resultado_texto: 'POSITIVO', sustancias: [{ nombre: 'Anfetaminas', resultado: 'positivo' }, { nombre: 'Cocaína', resultado: 'negativo' }] }, 'Antidoping'); ok(z.puntos.length === 1 && z.puntos[0][0] === 'mal' && /Anfetaminas: positivo/.test(z.puntos[0][1]) && /prueba confirmatoria/.test(z.puntos[0][2]), 'un positivo: pide confirmarlo, no lo condena');
  z = sug({ resultado: 'no_aplica', resultado_texto: '', sustancias: [] }, 'Antidoping'); ok(z.puntos.length === 1 && /No se encontraron las sustancias/.test(z.puntos[0][1]), 'sin sustancias, manda a verlas en la hoja');
  z = sug({ resultado: 'desfavorable', resultado_texto: 'No apto' }); ok(/El documento dice «No apto»/.test(z.puntos[0][1]), 'un «no apto» sale primero');
  z = sug({ mediciones: [{ que: 'peso', nombre: 'Peso', valor: '118 kg', ayuno: '' }, { que: 'talla', nombre: 'Talla', valor: '1.70 m', ayuno: '' }, { que: 'vision_derecho', nombre: 'OD', valor: '20/80', ayuno: '' }, { que: 'saturacion_oxigeno', nombre: 'SpO2', valor: '88 %', ayuno: '' }] }, 'Certificado médico', { puesto: 'OPERADOR DE GRÚA', actividades: 'Trabajos en altura' });
  ok(z.puntos.some(p => /corporal 40\.8/.test(p[1])) && z.puntos.some(p => /ojo derecho: 20\/80/.test(p[1])) && z.puntos[0][0] === 'mal' && /88/.test(z.puntos[0][1]) && z.riesgo === 'trabajo en altura y manejo o maquinaria', 'peso y talla, vista y oxígeno; y los trabajos donde pesa más: ' + z.riesgo);
  ok(!/\bdiagn[oó]stico de|usted tiene|receta(r|mos)\b/i.test(fs.readFileSync(CARPETA + '/api/DocMedicos.php', 'utf8').split('sugerencias(array')[1]), 'ninguna sugerencia diagnostica ni receta');

  // ── Lo que contesta mal el lector no rompe nada ──
  const lim = x => JSON.parse(php(`echo json_encode(DocMedicos::limpiar(json_decode(base64_decode('${Buffer.from(JSON.stringify(x)).toString('base64')}'), true) ?: [], ['resultado' => 'no_aplica', 'resultado_texto' => '', 'observaciones' => []]));`));
  ok(lim({ mediciones: 'nada', sustancias: [1, { nombre: 'X' }], menciones: [{ tipo: 'otro', texto: 'z' }, null] }).sustancias.length === 1 && lim({}).mediciones.length === 0, 'una respuesta con otra forma se limpia sin fallar');
} catch (e) { fallas++; console.log('FALLA la prueba se detuvo: ' + (e.stack || e.message)); }
finally { fs.writeFileSync(CONFIG, orig); try { fs.unlinkSync(CONFIG_GESTION); } catch (e) {} await g.cerrar(); if (smtp.cerrar) await smtp.cerrar(); }
console.log(fallas ? fallas + ' FALLAS' : 'Documentos médicos: todo pasó'); process.exit(fallas ? 1 : 0);
