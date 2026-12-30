// LO QUE SE LEE Y LO QUE SE DECIDE (30/12/2026, cuidado 72): volver a leer y que falle no borra quién no viene; aprobar mientras se lee se pregunta; regresar uno dice si sigue contando el de antes; lo que decidió
// una persona no se deshace solo; al cambiar de puesto se deja de pedir lo del anterior; y la dirección de una descarga no lleva la sesión. Contra LAL (plantas.sh) con un lector de mentira. Todo inventado.
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { geminiFalso } from './gemini_falso.mjs';
const LAL = 'http://localhost:8796/controlaccesos-lal/', CONFIG = '/tmp/ca-plantas/controlaccesos-lal/config/config.php', PUERTO_G = 8797, RAIZ = new URL('../../../', import.meta.url).pathname;
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync('mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_lal', { input: q }).toString().trim();
const pedir = async (accion, token, payload = {}, metodo = 'POST') => {
  const h = token ? { Authorization: 'Bearer ' + token } : {};
  const r = metodo === 'GET' ? await fetch(LAL + 'api/index.php?' + new URLSearchParams({ ...payload, action: accion }), { headers: h })
                             : await fetch(LAL + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', ...h }, body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json().catch(() => ({})), { http: r.status });
};
const ver = (a, t, p) => pedir(a, t, p, 'GET'), espera = ms => new Promise(r => setTimeout(r, ms));
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' }), mas = n => { const d = new Date(hoy + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const bien = x => ({ es_lo_pedido: 'si', que_es: '', legible: 'si', completo: 'si', titular: '', curp: '', nss: '', rfc: '', fecha_documento: '', fecha_vencimiento: '', resultado: 'favorable', resultado_texto: '', firmado: 'si', observaciones: [], ...x });
const orig = fs.readFileSync(CONFIG, 'utf8'); fs.writeFileSync(CONFIG, orig + `\ndefine('GEMINI_URL', 'http://127.0.0.1:${PUERTO_G}');\n`);
const g = await geminiFalso({ puerto: PUERTO_G });
try {
  await pedir('DOC_TIPOS_TIPICOS', 'tok-admin'); const T = Object.fromEntries((await ver('DOC_TIPOS', 'tok-admin')).tipos.map(t => [t.nombre, t.id]));
  sql("UPDATE doc_tipos SET activo = 0 WHERE nombre NOT IN ('SUA', 'INE', 'CV')"); await pedir('DOC_IA_GUARDAR', 'tok-admin', { clave: g.clave });
  const id = (await pedir('DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'Montajes Demo', usuario: 'montajes.demo', password: 'Muro-Alto-26', correos: 'obra@demo.com' })).id, tok = (await pedir('LOGIN', '', { usuario: 'montajes.demo', password: 'Muro-Alto-26' })).token;
  const alta = async (nombre, puesto = 'Soldador') => (await pedir('DOC_PERSONA_GUARDAR', tok, { nombre, puesto })).persona;
  let n = 0; const FOTO = i => Buffer.concat([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'), Buffer.from('decide ' + i)]);
  const sube = async (tipo, p, x = {}) => { const uid = 'dec-doc-' + String(++n).padStart(4, '0'), r = await pedir('DOC_SUBIR', tok, { uid, tipo_id: T[tipo], persona_id: p ? p.id : 0, archivos: 1, ...(tipo === 'INE' ? { vence: mas(500) } : { fecha: mas(-3) }), ...x });
    if (r.status !== 'success') throw new Error(tipo + ': ' + r.message); const f = new FormData(); f.append('action', 'DOC_ARCHIVO'); f.append('uid', uid); f.append('n', 1); f.append('archivo', new Blob([FOTO(n)], { type: 'image/png' }), 'hoja.png');
    await fetch(LAL + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer ' + tok }, body: f }); return +sql(`SELECT id FROM doc_documentos WHERE uid = '${uid}'`); };
  const revisar = (d, accion, x = {}) => pedir('DOC_REVISAR', 'tok-admin', { id: d, accion, ...x }), estado = d => sql(`SELECT estado FROM doc_documentos WHERE id = ${d}`);
  const falta = async p => { const r = await ver('ACCESOS_PERSONA', 'tok-punto1', { id: p.codigo }); return (r.requisitos && r.requisitos.estado || []).filter(x => x[1] === 'critico').map(x => x[2]); };
  let r;

  // ── 1) «Leer otra vez» y no se pudo: se queda lo que ya se había leído (sin eso, a quien no viene en el SUA la caseta lo dejaba pasar) ──
  const P = await alta('Pedro Soto Cano'), J = await alta('Julio Casas Mena'); for (const x of [P, J]) { g.respuesta = bien({ titular: x.nombre, fecha_vencimiento: mas(500) }); await revisar(await sube('INE', x), 'aprobar', { sin_esperar: 1 }); }
  g.respuesta = bien({ titular: 'Montajes Demo', fecha_documento: mas(-3), personas: [{ nombre: 'SOTO CANO PEDRO', nss: '', curp: '' }] });
  const sua = await sube('SUA'); await pedir('DOC_ANALIZAR', tok, { id: sua }); await revisar(sua, 'aprobar', { aunque: 1, sin_esperar: 1 });
  ok((await falta(P)).length === 0 && (await falta(J)).join() === 'FALTA: SU NOMBRE EN SUA', 'Pedro viene en el SUA; Julio no');
  g.fallar = [503, 503, 503, 503]; r = await pedir('DOC_ANALIZAR', 'tok-admin', { id: sua, otra: 1 }); g.fallar = [];
  ok(r.fallo === true && r.ia.estado === 'ok' && /se queda lo que ya se había leído/.test(r.message) && +sql(`SELECT COUNT(*) FROM doc_lista WHERE documento_id = ${sua}`) === 1, '«' + r.message + '»');
  ok((await falta(J)).join() === 'FALTA: SU NOMBRE EN SUA', 'y Julio sigue sin poder entrar');

  // ── 2) Aprobar mientras se está leyendo: se pregunta (faltaba saber quién no viene), y si insiste, se aprueba ──
  const sua2 = await sube('SUA'); g.espera = 1500; const leyendo = pedir('DOC_ANALIZAR', tok, { id: sua2 }); await espera(500);
  r = await revisar(sua2, 'aprobar', { aunque: 1 }); ok(r.codigo === 'LEYENDO' && estado(sua2) === 'P', 'aprobar uno que se está leyendo: «' + r.message + '»');
  r = await revisar(sua2, 'aprobar', { aunque: 1, sin_esperar: 1 }); await leyendo; g.espera = 0;
  ok(r.status === 'success' && estado(sua2) === 'A' && (await falta(J)).join() === 'FALTA: SU NOMBRE EN SUA', 'si insiste se aprueba, y lo que se terminó de leer cuenta: Julio sigue afuera');

  // ── 3) Regresar uno cuando sigue vigente el de antes: se dice ──
  r = await revisar(sua2, 'observar', { motivo: 'No es el de este mes', regresar: 1 }); ok(r.status === 'success' && /OJO: sigue contando el que tenía aprobado antes/.test(r.message), '«' + r.message + '»');

  // ── 4) Lo que decidió una persona no se deshace al corregir el nombre; lo que se regresó solo, sí se vuelve a comparar ──
  const M = await alta('Marco Ibara Luna'); g.respuesta = bien({ titular: 'MARCO IBARRA LUNA', fecha_vencimiento: mas(500) });
  const deAvba = await sube('INE', M); await pedir('DOC_ANALIZAR', tok, { id: deAvba }); await revisar(deAvba, 'observar', { motivo: 'La foto está cortada' });
  await pedir('DOC_PERSONA_GUARDAR', tok, { id: M.id, nombre: 'Marco Ibarra Luna', puesto: 'Soldador' }); ok(estado(deAvba) === 'O', 'lo observó AVBA por la foto cortada: corregir el nombre no lo regresa a la fila');
  await pedir('DOC_IA_GUARDAR', 'tok-admin', { modo: 'observa', enterado: 1 }); const O = await alta('Omar Rivas Neri'); g.respuesta = bien({ titular: 'TOMAS RENTERIA IBAÑEZ', fecha_vencimiento: mas(500) });
  const solo = await sube('INE', O); r = await pedir('DOC_ANALIZAR', tok, { id: solo }); const antes = estado(solo);
  r = await pedir('DOC_PERSONA_GUARDAR', tok, { id: O.id, nombre: 'Tomás Rentería Ibáñez', puesto: 'Soldador' }); ok(r.codigo === 'OTRA_PERSONA' && estado(solo) === 'O', 'la empresa escribe el nombre de alguien más: se pregunta y no cambia nada'); await pedir('DOC_PERSONA_GUARDAR', 'tok-admin', { id: O.id, nombre: 'Tomás Rentería Ibáñez', puesto: 'Soldador', misma_persona: 1 }); ok(antes === 'O' && estado(solo) !== 'O', 'el que se regresó solo porque el nombre no coincidía vuelve a la fila al corregirlo (' + antes + ' → ' + estado(solo) + ')'); await pedir('DOC_IA_GUARDAR', 'tok-admin', { modo: 'aviso' });

  // ── 5) El CV se pide por el puesto: al cambiarlo, deja de pedirse (se quedaba guardado como si se hubiera marcado a mano) ──
  const pide = async p => (await ver('DOC_MIO', tok)).personas.find(x => x.id === p.id).req.map(x => x.nombre).sort().join(); const L = await alta('Lucía Prado Neri', 'Paramédico'); const uno = await pide(L);
  await pedir('DOC_PERSONA_GUARDAR', tok, { id: L.id, nombre: 'Lucía Prado Neri', puesto: 'Paramédico', nss: '47038812740', actividades: (await ver('DOC_MIO', tok)).personas.find(x => x.id === L.id).actividades }); await pedir('DOC_PERSONA_GUARDAR', tok, { id: L.id, nombre: 'Lucía Prado Neri', puesto: 'Ayudante general', nss: '47038812740', actividades: [] });
  ok(uno === 'CV,INE' && await pide(L) === 'INE', 'de paramédica se le pide el CV (' + uno + '); de ayudante ya no (' + await pide(L) + ')');

  // ── 5 b) Lo que salió de la última revisión: dos personas con la misma fila, uno ya reemplazado, el RFC corregido, lo vencido y lo que se quedó guardado ──
  const linea = async p => (await ver('PERSONA_EN_LINEA', 'tok-punto1', { id: p.codigo })).persona[3], dcDe = async (p, n) => ((await linea(p)).dc || []).find(x => x[0].startsWith(n)) || [];
  g.respuesta = bien({ titular: 'Montajes Demo', fecha_documento: mas(-3), personas: [{ nombre: 'SOTO CANO PEDRO', nss: '', curp: '' }, { nombre: 'CASAS MENA JULIO', nss: '', curp: '' }] });
  const sua3 = await sube('SUA'); await pedir('DOC_ANALIZAR', tok, { id: sua3 }); await revisar(sua3, 'aprobar', { aunque: 1, sin_esperar: 1 }); r = await revisar(sua3, 'observar', { motivo: 'Se ve borroso' });
  ok(r.status === 'error' && /ya lo revisó/.test(r.message) && estado(sua3) === 'A' && (await falta(J)).length === 0, 'otra persona, con la fila de antes, observa uno que se acaba de aprobar: «' + r.message + '»');
  r = await revisar(sua3, 'observar', { motivo: 'Es el del mes pasado', regresar: 1 }); ok(r.status === 'success' && estado(sua3) === 'O', 'con «Ya no vale» sí se regresa');
  // Uno que se regresó solo y ya se cambió por otro no vuelve a la fila al corregir el nombre
  await pedir('DOC_IA_GUARDAR', 'tok-admin', { modo: 'observa', enterado: 1 }); const E1 = await alta('Efrain Lozano Rubi'); g.respuesta = bien({ titular: 'EFREN LOZANO RUBIO', fecha_vencimiento: mas(500), curp: 'LORE900101HDGZBF09' });
  await pedir('DOC_PERSONA_GUARDAR', 'tok-admin', { id: E1.id, nombre: 'Efrain Lozano Rubi', puesto: 'Soldador', misma_persona: 1 }); const viejo = await sube('INE', E1); g.respuesta = bien({ titular: 'NORBERTO MACIAS LARA', fecha_vencimiento: mas(500) }); await pedir('DOC_ANALIZAR', tok, { id: viejo }); const a0 = estado(viejo);
  g.respuesta = bien({ titular: 'NORBERTO MACIAS LARA', fecha_vencimiento: mas(500) }); const otro = await sube('INE', E1); await revisar(otro, 'aprobar', { aunque: 1, sin_esperar: 1 }); await pedir('DOC_PERSONA_GUARDAR', 'tok-admin', { id: E1.id, nombre: 'Norberto Macías Lara', puesto: 'Soldador', misma_persona: 1 });
  ok(a0 === 'O' && estado(viejo) === 'O' && estado(otro) === 'A', 'uno ya reemplazado no regresa a la fila al corregir el nombre (' + a0 + ' → ' + estado(viejo) + ', el nuevo ' + estado(otro) + ')');
  // El RFC que corrige la empresa: la caseta y el portal dicen lo mismo
  sql("UPDATE doc_tipos SET activo = 1 WHERE nombre = 'REPSE'"); await pedir('DOC_MI_EMPRESA', tok, { rfc: 'MDE010203AB1', contacto: '', telefono: '', correos: 'obra@demo.com' }); g.respuesta = bien({ titular: 'Montajes Demo', rfc: 'MDE010203AB4', fecha_vencimiento: mas(300), personas: [] });
  const rep = await sube('REPSE', null, { vence: mas(300) }); await pedir('DOC_ANALIZAR', tok, { id: rep }); const b0 = estado(rep), c0 = (await dcDe(P, 'REPSE'))[1]; r = await pedir('DOC_MI_EMPRESA', tok, { rfc: 'MDE010203AB4', contacto: '', telefono: '', correos: 'obra@demo.com' });
  ok(b0 === 'O' && c0 === 'cor' && estado(rep) === 'P' && (await dcDe(P, 'REPSE'))[1] === 'rev', 'corrige su RFC en «Mi empresa»: la caseta también dice «EN REVISIÓN» (' + c0 + ' → ' + (await dcDe(P, 'REPSE'))[1] + ')'); await pedir('DOC_IA_GUARDAR', 'tok-admin', { modo: 'aviso' });
  // Vencido con uno nuevo observado: el mismo motivo en los dos lados
  await revisar(rep, 'aprobar', { aunque: 1, sin_esperar: 1, vence: mas(300) }); const rep2 = await sube('REPSE', null, { vence: mas(400) }); await revisar(rep2, 'observar', { motivo: 'No se lee la hoja 2' }); sql(`UPDATE doc_documentos SET vence = '${mas(-2)}' WHERE id = ${rep}`); await ver('DOC_EMPRESA', 'tok-admin', { id });
  const mot = (await ver('DOC_MIO', tok)).personas.find(x => x.id === P.id).acceso.motivos.join(); ok(/^VENCIDO: REPSE/.test(mot.split(',').find(x => /REPSE/.test(x)) || '') && (await falta(P)).some(x => /^VENCIDO: REPSE/.test(x)), 'vencido, con el nuevo observado: el portal y la caseta dicen «VENCIDO» (' + mot + ')'); sql("UPDATE doc_tipos SET activo = 0 WHERE nombre = 'REPSE'");
  // Lo que se leyó de uno reemplazado que nadie volvió a leer: se borra al día siguiente
  g.respuesta = bien({ titular: 'Montajes Demo', fecha_documento: mas(-3), personas: [{ nombre: 'SOTO CANO PEDRO', nss: '12345678903', curp: '' }] }); const s1 = await sube('SUA'); await pedir('DOC_ANALIZAR', tok, { id: s1 }); sql(`UPDATE doc_documentos SET estado = 'X' WHERE id = ${s1}; DELETE FROM doc_hojas WHERE documento_id = ${s1}`);
  const API = '/tmp/ca-plantas/controlaccesos-lal/api', GUION = '/tmp/ca-plantas-limpia.php'; fs.writeFileSync(GUION, `<?php foreach (file('${API}/index.php') as $l) if (preg_match("~^require_once __DIR__ \\. '(/[^']+)'~", $l, $m)) require_once '${API}' . $m[1]; echo (new Documental(Database::conexion()))->limpiarSustituidos();`);
  const limpia = () => execSync('php ' + GUION).toString();
  limpia(); const quedan = () => sql(`SELECT CONCAT((SELECT COUNT(*) FROM doc_lista WHERE documento_id = ${s1}), '-', (SELECT datos <> '' FROM doc_analisis WHERE documento_id = ${s1}))`), q0 = quedan(); sql(`UPDATE doc_documentos SET subido = '${mas(-2)} 10:00:00' WHERE id = ${s1}`); limpia();
  ok(q0 === '1-1' && quedan() === '0-0', 'los nombres y los NSS de uno reemplazado se guardan un día (por si es el mismo archivo) y luego se borran (' + q0 + ' → ' + quedan() + ')');
  // Quien pidió que borraran sus datos: su empresa no lo regresa
  r = await pedir('DOC_FIN', 'tok-admin', { persona_id: O.id, palabra: 'ELIMINAR', password: 'prueba-local' }); const f1 = r.status; r = await pedir('DOC_PERSONA_BAJA', tok, { id: O.id, activo: 1 }); ok(f1 === 'success' && r.status === 'error' && /AVBA/.test(r.message), 'a quien pidió que borraran sus datos no lo regresa su empresa: «' + r.message + '»');

  // ── 5 c) Al publicar otra versión de las reglas, lo que sabe la tableta se decide otra vez, una sola vez ──
  const conf = fs.readFileSync(CONFIG, 'utf8'), DOC = '/tmp/ca-plantas/controlaccesos-lal/api/ListaPersonal.php', q0J = sql(`SELECT datos FROM personal_requisitos WHERE clave = '${+J.codigo}'`); fs.writeFileSync(CONFIG, conf + "\ndefine('REGLAS_ESPERA', 0);\n");
  const vuelta = async () => { await ver('DOC_EMPRESAS', 'tok-admin'); await espera(700); }, deAntes = () => sql(`UPDATE personal_requisitos SET datos = '{"k":["dc"],"dc":[]}', huella = 'de-antes' WHERE clave = '${+J.codigo}'`), dice = () => sql(`SELECT datos FROM personal_requisitos WHERE clave = '${+J.codigo}'`);
  await espera(2600); await vuelta(); await vuelta(); deAntes();      // (PHP tarda 2 s en ver que cambió su configuración) 
  await vuelta(); ok(q0J.length > 30 && !/INE/.test(dice()), 'sin publicar nada, no se vuelve a calcular en cada petición');
  fs.utimesSync(DOC, new Date(), new Date(Date.now() + 5000)); await vuelta(); await vuelta(); ok(dice() === q0J, 'se publica otra versión: lo de Julio vuelve a ser lo que dice su ficha'); fs.writeFileSync(CONFIG, conf);

  // ── 6) Una descarga: su llave no es la sesión, no sirve para nada más y se acaba al salir ──
  const llave = t => 'd' + createHash('sha256').update('descargas ' + t).digest('hex'); r = await pedir('DOC_REGISTRO', 'tok-admin', { empresa_id: id });
  const baja = async t => (await fetch(LAL + r.url + '&token=' + t)).status; ok(r.status === 'success' && await baja(llave('tok-admin')) === 200, 'el Excel se baja con la llave');
  ok(await baja(llave(tok)) !== 200 && await baja(llave('otra')) !== 200, 'con la de la empresa, o una inventada, no'); ok((await ver('DOC_EMPRESAS', llave('tok-admin'))).http === 401, 'la llave no abre la plataforma');
  const t2 = (await pedir('LOGIN', '', { usuario: 'admin', password: 'prueba-local' })).token; const viva = await baja(llave(t2)); await pedir('LOGOUT', t2); ok(viva === 200 && await baja(llave(t2)) !== 200, 'al salir, la llave deja de servir');
  // En ninguna página la dirección lleva la sesión
  const malas = []; for (const f of [...fs.readdirSync(RAIZ).filter(x => x.endsWith('.html')), ...fs.readdirSync(RAIZ + 'js').filter(x => x.endsWith('.js')).map(x => 'js/' + x)]) fs.readFileSync(RAIZ + f, 'utf8').split('\n').forEach((l, i) => { if (/token=['"`]?\s*\+\s*encodeURIComponent\((?!CA_LLAVE)/.test(l)) malas.push(f + ':' + (i + 1)); });
  ok(malas.length === 0, 'ninguna página pone la sesión en una dirección' + (malas.length ? ': ' + malas.join(', ') : ''));
} catch (e) { fallas++; console.log('FALLA la prueba se detuvo: ' + (e.stack || e.message)); }
finally { fs.writeFileSync(CONFIG, orig); await g.cerrar(); }
console.log(fallas ? `\n${fallas} FALLAS` : '\nLo que se lee y lo que se decide: todo pasó'); process.exit(fallas ? 1 : 0);
