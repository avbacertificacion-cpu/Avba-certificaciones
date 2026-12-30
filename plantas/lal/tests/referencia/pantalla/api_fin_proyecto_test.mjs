// AL TERMINAR EL PROYECTO DE UNA EMPRESA (cuidado 68; api/FinProyecto.php, Documental::fin, finVer y registro). El aviso de privacidad promete, con las palabras del usuario (29/12/2026):
// «hasta el término del proyecto donde se procede a su eliminación y solo se guardan los registros», y la cancelación de los datos de cada persona. Sólo Administración AVBA, con ELIMINAR y su
// contraseña: se borran los archivos, lo que se leyó (con lo de salud), las notas, la CURP y el NSS; queda qué documento era, de quién, hasta cuándo valía y sus entradas. Con un Gemini de
// PRUEBA. Todo inventado.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import { geminiFalso, bien } from './gemini_falso.mjs';
const LAL = 'http://localhost:8796/controlaccesos-lal/', CARPETA = '/tmp/ca-plantas/controlaccesos-lal', CONFIG = CARPETA + '/config/config.php', PUERTO_G = 8796 + 5;
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync('mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_lal', { input: q }).toString().trim();
const pedir = async (accion, tok, payload = {}, metodo = 'POST', h0 = {}) => {
  const h = { ...(tok ? { Authorization: 'Bearer ' + tok } : {}), ...h0 };
  const r = metodo === 'GET' ? await fetch(LAL + 'api/index.php?' + new URLSearchParams({ ...payload, action: accion }), { headers: h })
    : await fetch(LAL + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', ...h }, body: JSON.stringify({ action: accion, payload }) });
  const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch (e) { j = { roto: t.slice(0, 300) }; }
  return Object.assign(j, { http: r.status, crudo: t });
};
const hoy = new Date().toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' }).slice(0, 10), mas = n => new Date(Date.parse(hoy + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n'), JPG = fs.readFileSync(CARPETA + '/api/lib/gemini_ejemplo.png');
const archivos = e => +execSync(`find ${CARPETA}/uploads/accesos/documental${e ? '/' + e : ''} -type f 2>/dev/null | wc -l`).toString();
/** Las hojas de un Excel como texto, sin librerías */
const excel = b => { const f = '/tmp/ca-fin-' + process.pid + '.xlsx'; fs.writeFileSync(f, b); const n = execSync(`unzip -Z1 ${f} 'xl/worksheets/*'`).toString().trim().split('\n').sort();
  const h = n.map(x => execSync(`unzip -p ${f} ${x}`).toString().replace(/<\/row>/g, '\n').replace(/<\/c>/g, ' | ').replace(/<[^>]+>/g, '')); fs.unlinkSync(f); return h; };
const orig = fs.readFileSync(CONFIG, 'utf8'); fs.writeFileSync(CONFIG, orig + `\ndefine('GEMINI_URL', 'http://127.0.0.1:${PUERTO_G}');\n`);
const g = await geminiFalso({ puerto: PUERTO_G });
try {
  await pedir('DOC_TIPOS_TIPICOS', 'tok-admin'); sql("UPDATE doc_tipos SET activo = 0 WHERE nombre IN ('DC-3', 'CV')"); const T = Object.fromEntries((await pedir('DOC_TIPOS', 'tok-admin', {}, 'GET')).tipos.map(t => [t.nombre, t]));
  await pedir('DOC_IA_GUARDAR', 'tok-admin', { clave: g.clave });
  await pedir('CUENTA_CREAR', 'tok-admin', { usuario: 'medico.quantum', nombre: 'Dra. Elena Robles Demo', rol: 'MEDICOQUANTUM', password: 'Servicio2026' }); const M = (await pedir('LOGIN', '', { usuario: 'medico.quantum', password: 'Servicio2026' })).token;
  await pedir('CUENTA_CREAR', 'tok-admin', { usuario: 'revisora.demo', nombre: 'Revisora Demo', rol: 'REVISOR', password: 'Revision2026' }); const REV = (await pedir('LOGIN', '', { usuario: 'revisora.demo', password: 'Revision2026' })).token;
  const empresa = async (nombre, usuario, x = {}) => { const r = await pedir('DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre, usuario, password: 'Empresa2026', correos: usuario + '@demo.com', contacto: 'Ing. Contacto Demo', telefono: '8710000000', nota: 'Nota interna', ...x }); return { id: r.id, tok: (await pedir('LOGIN', '', { usuario, password: 'Empresa2026' })).token }; };
  const A = await empresa('Montajes Fin Demo SA de CV', 'montajes.fin'), B = await empresa('Pinturas Sigue Demo', 'pinturas.sigue', { padre_id: A.id });
  const persona = async (e, nombre) => (await pedir('DOC_PERSONA_GUARDAR', e.tok, { nombre, puesto: 'Soldador', curp: '', nss: '' })).persona;
  const R = await persona(A, 'Ramiro Esteban Villarreal Duarte'), L = await persona(A, 'Lucía Fernanda Ochoa Mireles'), O = await persona(B, 'Omar Alejandro Sifuentes Carranza');
  sql(`UPDATE doc_personas SET curp = 'VIDR850916HDGLRM04', nss = '12345678903' WHERE id = ${R.id}`);
  let n = 0; const id = u => +sql(`SELECT id FROM doc_documentos WHERE uid = '${u}'`);
  const sube = async (e, t, p, fin, x = {}) => {
    const uid = 'fin-doc-' + String(++n).padStart(4, '0'), r = await pedir('DOC_SUBIR', e.tok, { uid, tipo_id: T[t].id, persona_id: p ? p.id : 0, archivos: 2, nota: T[t].medico ? 'Toma clonazepam' : 'Va la copia', ...(T[t].vigencia === 'D' ? { fecha: mas(-3) } : T[t].vigencia === 'V' ? { vence: mas(500) } : {}), ...x });
    if (r.status !== 'success') throw new Error(t + ': ' + r.message);
    for (const [k, b, m] of [[1, PDF, 'application/pdf'], [2, JPG, 'image/png']]) { const fd = new FormData(); fd.append('action', 'DOC_ARCHIVO'); fd.append('uid', uid); fd.append('n', k); fd.append('archivo', new Blob([b], { type: m }), 'hoja'); await fetch(LAL + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer ' + e.tok }, body: fd }); }
    g.respuesta = bien({ titular: p ? p.nombre : e === A ? 'Montajes Fin Demo SA de CV' : 'Pinturas Sigue Demo', fecha_documento: mas(-3), fecha_vencimiento: mas(500), resultado: 'favorable', resultado_texto: 'APTO', mediciones: T[t].medico ? [{ que: 'presion_arterial', nombre: 'Presión arterial', valor: '164/102 mmHg' }] : [],
      personas: [{ nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', nss: '12345678903', curp: '' }, { nombre: 'LUCIA FERNANDA OCHOA MIRELES', nss: '', curp: '' }, { nombre: 'OMAR ALEJANDRO SIFUENTES CARRANZA', nss: '', curp: '' }] });
    await pedir('DOC_ANALIZAR', e.tok, { uid });
    if (fin === 'A') { const z = await pedir('DOC_REVISAR', T[t].medico ? M : 'tok-admin', { id: id(uid), accion: 'aprobar', aunque: 1, nota_medica: T[t].medico ? 'Presión controlada' : '' }); if (z.status !== 'success') throw new Error('aprobar ' + t + ': ' + z.message); }
    if (fin === 'O') await pedir('DOC_REVISAR', T[t].medico ? M : 'tok-admin', { id: id(uid), accion: 'observar', motivo: 'Está a nombre de Juan Pérez Ejemplo' });
    return uid;
  };
  for (const e of [A, B]) for (const t of ['SUA', 'REPSE', 'Carta responsiva']) await sube(e, t, null, 'A');
  await sube(A, 'INE', R); for (const t of ['INE', 'Certificado médico', 'Antidoping']) await sube(A, t, R, 'A');      // la primera INE se reemplazó antes de revisarla: su archivo también está guardado
  await sube(A, 'INE', L, 'A'); await sube(A, 'Certificado médico', L, 'O'); await sube(A, 'Antidoping', L); for (const t of ['INE', 'Certificado médico', 'Antidoping']) await sube(B, t, O, 'A');
  await pedir('DOC_LISTA_MARCA', 'tok-admin', { id: +sql(`SELECT id FROM doc_documentos WHERE empresa_id = ${A.id} AND tipo_id = ${T.SUA.id} AND estado = 'A'`), persona_id: L.id, si: 1 });
  const entra = async c => !((await pedir('ACCESOS_PERSONA', 'tok-punto1', { id: c }, 'GET')).requisitos.estado || []).some(x => x[1] === 'critico');
  ok(await entra(R.codigo) && await entra(O.codigo) && archivos(A.id) > 25, 'preparado: dos empresas, la segunda subcontratada por la primera; Ramiro y Omar entran');
  await pedir('ACCESO_REGISTRAR', 'tok-punto1', { uid: 'fin-ent-0001', tipo: 'entrada', capturado: hoy + ' 00:05:00', lugar: 'ACCESO', codigo: R.codigo, origen: 'tarjeta' });

  // ── El registro en Excel ──
  await pedir('DOC_PERSONA_GUARDAR', 'tok-admin', { id: O.id, extranjero: 1, cambia: 1 }); const xl = async () => { const q = await pedir('DOC_REGISTRO', 'tok-admin'); return excel(Buffer.from(await (await fetch(LAL + q.url + '&token=tok-admin')).arrayBuffer()))[0]; };
  const ex = (await xl()).split('\n'), celdas = q => ex.find(l => l.includes(q)).split(' | ').map(z => z.trim()); ok(celdas('Lo que le falta').filter(Boolean).pop() === 'Extranjero' && celdas('OMAR ALEJANDRO').filter(Boolean).pop() === 'Sí' && /^\d{5}$/.test(celdas('RAMIRO ESTEBAN').filter(Boolean).pop()), 'el Excel dice quién es personal extranjero, al final, sin recorrer las fechas');
  await pedir('DOC_PERSONA_GUARDAR', 'tok-admin', { id: O.id, extranjero: 0 });
  sql(`INSERT INTO doc_extranjeros (persona_id, si, cuando, por) VALUES (${R.id}, 0, NOW(), 'X')`);      // (alguna vez estuvo marcado: al terminar no debe quedar)
  let r; for (const [t, q] of [['tok-admin', 'Administración'], ['tok-planta', 'la planta'], [REV, 'la revisión de AVBA']]) { r = await pedir('DOC_REGISTRO', t); ok(r.status === 'success' && r.personas === 3 && r.documentos === 13, q + ' prepara el registro: ' + r.personas + ' personas y ' + r.documentos + ' documentos validados'); }
  for (const [t, q] of [[A.tok, 'la empresa'], [M, 'el servicio médico'], ['tok-punto1', 'el guardia'], ['tok-cliente', 'el cliente']]) ok((await pedir('DOC_REGISTRO', t)).http === 403, q + ' no (403)');
  ok((await pedir('DOC_REGISTRO', 'tok-admin', {}, 'GET')).http === 405, 'sólo por POST');
  const baja = async (u, t) => { const x = await fetch(LAL + u + '&token=' + t); return { http: x.status, b: Buffer.from(await x.arrayBuffer()) }; };
  let x = await baja(r.url, REV), h = excel(x.b); ok(x.http === 200 && /RAMIRO ESTEBAN VILLARREAL DUARTE.*SOLDADOR.*LAL-0001.*Sí/.test(h[0]) && /LUCIA FERNANDA OCHOA MIRELES.*No \| .*CERTIFICADO MÉDICO/.test(h[0]), 'dice quién puede entrar y qué le falta a quien no');
  ok(/De la empresa.*SUA/.test(h[1]) && /RAMIRO.*Antidoping/.test(h[1]) && !/12345678903|VIDR85|clonazepam|164|Presión/i.test(h.join()), 'y cada documento validado, sin NSS, CURP ni nada de salud');
  ok((await baja(r.url, A.tok)).http === 403 && (await baja('descargar.php?tipo=doc_registro&f=..%2F..%2Fconfig.php', 'tok-admin')).http === 404, 'el archivo no lo baja la empresa, ni se pide otro por su nombre');

  // ── Quién puede, y con qué confirmación ──
  for (const [t, q] of [['tok-planta', 'la planta'], [REV, 'la revisión'], [A.tok, 'la empresa'], [M, 'el servicio médico'], ['tok-punto1', 'el guardia']]) ok((await pedir('DOC_FIN_VER', t, { empresa_id: A.id }, 'GET')).status === 'error' && (await pedir('DOC_FIN', t, { empresa_id: A.id, palabra: 'ELIMINAR', password: 'prueba-local' })).status === 'error', q + ' no elimina nada');
  const antes = archivos(A.id);
  r = await pedir('DOC_FIN_VER', 'tok-admin', { empresa_id: A.id }, 'GET'); ok(r.documentos === 9 && r.hojas === 18 && r.activas === 2 && r.datos === 1 && r.subs.join() === 'Pinturas Sigue Demo' && r.ultima === null, 'Administración ve antes qué se elimina y a quién más afecta: ' + r.documentos + ' documentos, ' + r.hojas + ' hojas, ' + r.subs.join());
  for (const [p, re, q] of [[{ password: 'prueba-local' }, /escribe la palabra ELIMINAR/, 'sin la palabra'], [{ palabra: 'ELIMINAR', password: 'otra' }, /contraseña no es correcta/, 'con otra contraseña'], [{ palabra: 'ELIMINAR' }, /contraseña/, 'sin contraseña']]) { r = await pedir('DOC_FIN', 'tok-admin', { empresa_id: A.id, ...p }); ok(r.status === 'error' && re.test(r.message), q + ' no: «' + r.message + '»'); }
  ok((await pedir('DOC_FIN', 'tok-admin', { empresa_id: A.id, palabra: 'ELIMINAR', password: 'prueba-local' }, 'GET')).http === 405 && (await pedir('DOC_FIN', 'tok-admin', { empresa_id: 99999, palabra: 'ELIMINAR', password: 'prueba-local' })).status === 'error' && archivos(A.id) === antes, 'ni por un enlace, ni una empresa que no existe: todo sigue');

  // ── La cancelación de una persona ──
  const deL = +sql(`SELECT COUNT(*) FROM doc_hojas h JOIN doc_documentos d ON d.id = h.documento_id WHERE d.persona_id = ${L.id}`);
  r = await pedir('DOC_FIN', 'tok-admin', { persona_id: L.id, palabra: 'eliminar', password: 'prueba-local' }); ok(r.status === 'success' && r.eliminado.hojas === deL && r.eliminado.quedan === 0 && /LUCIA FERNANDA OCHOA MIRELES/.test(r.message), 'una persona pide que se eliminen sus datos: «' + r.message + '»');
  ok(sql(`SELECT activo, curp, nss FROM doc_personas WHERE id = ${L.id}`) === '0' && sql(`SELECT COUNT(*) FROM doc_hojas h JOIN doc_documentos d ON d.id = h.documento_id WHERE d.persona_id = ${L.id}`) === '0' && sql(`SELECT COUNT(*) FROM doc_lista_si WHERE persona_id = ${L.id}`) === '0' && !(await entra(L.codigo)), 'queda de baja, sin archivos y ya no entra');
  ok(sql(`SELECT GROUP_CONCAT(estado ORDER BY id) FROM doc_documentos WHERE persona_id = ${L.id}`) === 'E,X,X' && !/Juan Pérez/.test(sql('SELECT motivo, nota FROM doc_documentos WHERE persona_id = ' + L.id)), 'de lo validado queda el registro; de lo demás, nada (ni el motivo con el nombre de otro)');
  ok(await entra(R.codigo) && sql(`SELECT activo FROM doc_empresas WHERE id = ${A.id}`) === '1', 'su empresa y su compañero siguen igual');

  // ── La empresa terminó ──
  const deB = archivos(B.id), ids = sql(`SELECT GROUP_CONCAT(id) FROM doc_documentos WHERE empresa_id = ${A.id}`);
  r = await pedir('DOC_FIN', 'tok-admin', { empresa_id: A.id, palabra: 'ELIMINAR', password: 'prueba-local' }); ok(r.status === 'success' && r.eliminado.quedan === 0, 'Administración elimina lo de la empresa: «' + r.message + '»');
  ok(archivos(A.id) === 0 && !fs.existsSync(CARPETA + '/uploads/accesos/documental/' + A.id) && archivos(B.id) === deB, 'no queda ni un archivo suyo (tampoco del que se reemplazó); los de la otra empresa, intactos');
  ok(['doc_hojas', 'doc_analisis', 'doc_lista', 'doc_lista_si', 'doc_lista_no', 'doc_medico_notas'].every(t => sql(`SELECT COUNT(*) FROM ${t} WHERE documento_id IN (${ids})`) === '0'), 'ni lo que se leyó, ni la lista del SUA, ni las notas del médico');
  const base = execSync('mariadb-dump -uprueba -pprueba -h127.0.0.1 --skip-extended-insert ca_prueba_lal doc_empresas doc_personas doc_documentos doc_invitaciones doc_analisis doc_lista doc_medico_notas').toString().split('\n').filter(l => /^INSERT/.test(l) && !/Pinturas Sigue|OMAR|pinturas\.sigue/.test(l)).join('\n');
  ok(!/12345678903|VIDR85|clonazepam|Va la copia|Contacto Demo|8710000000|montajes\.fin@|Nota interna/.test(base.split('\n').filter(l => !new RegExp(`doc_(analisis|lista|medico_notas)`).test(l)).join('\n')), 'en la base ya no están la CURP, el NSS, el contacto ni las notas');
  ok(sql(`SELECT COUNT(*) FROM doc_extranjeros x JOIN doc_personas p ON p.id = x.persona_id WHERE p.empresa_id = ${A.id}`) === '0', 'ni queda anotado quién era extranjero (cuidado 74)');
  ok(sql(`SELECT estado, COUNT(*) FROM doc_documentos WHERE empresa_id = ${A.id} GROUP BY estado ORDER BY estado`).replace(/\s+/g, ' ') === 'E 7 X 3', 'quedan los 7 validados como registro');
  ok(sql(`SELECT CONCAT(fecha, ' ', vence, ' ', revisor) FROM doc_documentos WHERE empresa_id = ${A.id} AND persona_id = ${R.id} AND tipo_id = ${T.Antidoping.id}`) === mas(-3) + ' ' + mas(177) + ' DRA. ELENA ROBLES DEMO', 'con su fecha, hasta cuándo valía y quién lo validó');
  ok(sql(`SELECT nombre, codigo FROM personal WHERE codigo = '${R.codigo}'`).startsWith('RAMIRO') && sql("SELECT COUNT(*) FROM accesos_registros WHERE uid = 'fin-ent-0001'") === '1', 'y su nombre, su número y sus entradas');
  ok(!(await entra(R.codigo)) && !(await entra(O.codigo)), 'su gente ya no entra, ni la de la que subcontrató (la contrató una empresa que ya no está)');
  ok((await pedir('DOC_MIO', A.tok, {}, 'GET')).http === 401, 'su sesión se cerró'); r = await pedir('LOGIN', '', { usuario: 'montajes.fin', password: 'Empresa2026' }); const z = r.token ? await pedir('DOC_MIO', r.token, {}, 'GET') : r; ok(z.status !== 'success', 'y su cuenta ya no ve nada: «' + z.message + '»');
  r = await pedir('DOC_EMPRESA', 'tok-admin', { id: A.id }, 'GET'); ok(r.eliminado && r.eliminado.hojas === 12 && r.eliminado.por === 'ADMINISTRACION' && r.fin === true, 'la ficha dice cuándo se eliminó y quién'); ok((await pedir('DOC_EMPRESA', 'tok-planta', { id: A.id }, 'GET')).fin === false, 'a la planta no se le ofrece eliminar');
  const ha = r.personas.find(p => p.id === R.id).req.find(q => q.nombre === 'INE'); ok(ha.estado === 'falta' && !ha.nuevo && ha.antes.length === 1 && ha.antes[0].estado === 'E' && ha.antes[0].hojas.length === 0, 'en el historial de la persona: «' + ha.antes[0].estado_texto + '», válido hasta el ' + ha.antes[0].vence);
  r = await pedir('DOC_REGISTRO', 'tok-admin', { empresa_id: A.id }); h = excel((await baja(r.url, 'tok-admin')).b); ok(r.documentos === 7 && /Archivo eliminado/.test(h[1]) && !/Pinturas Sigue/.test(h[1]), 'y el Excel de la empresa trae sus registros');
  ok(sql('SELECT COUNT(*) FROM doc_eliminados') === '2' && sql(`SELECT usuario FROM doc_eliminados WHERE empresa_id = ${A.id} AND persona_id = 0`) === 'admin', 'queda anotado quién eliminó y cuánto');
  r = await pedir('DOC_FIN', 'tok-admin', { empresa_id: A.id, palabra: 'ELIMINAR', password: 'prueba-local' }); ok(r.status === 'success' && r.eliminado.hojas === 0 && sql(`SELECT COUNT(*) FROM doc_documentos WHERE empresa_id = ${A.id} AND estado = 'E'`) === '7', 'otra vez no hace daño: los registros siguen');

  // ── Regresa a otro proyecto ──
  await pedir('DOC_EMPRESA_GUARDAR', 'tok-admin', { id: A.id, nombre: 'Montajes Fin Demo SA de CV', activo: 1 }); await pedir('DOC_PERSONA_BAJA', 'tok-admin', { id: R.id, activo: 1 });
  const f = ((await pedir('ACCESOS_PERSONA', 'tok-punto1', { id: R.codigo }, 'GET')).requisitos.estado || []).filter(q => q[1] === 'critico').map(q => q[2]);
  ok(['FALTA: INE', 'FALTA: CERTIFICADO MÉDICO', 'FALTA: ANTIDOPING', 'FALTA: SUA (DE LA EMPRESA)'].every(q => f.includes(q)), 'si la empresa regresa, sube todo otra vez: lo eliminado ya no cuenta como aprobado'); ok(sql(`SELECT codigo FROM doc_personas WHERE id = ${R.id}`) === R.codigo, 'con el mismo QR de siempre');
} catch (e) { ok(false, e.stack); } finally { fs.writeFileSync(CONFIG, orig); await g.cerrar(); }
console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO BIEN'); process.exit(fallas ? 1 : 0);
