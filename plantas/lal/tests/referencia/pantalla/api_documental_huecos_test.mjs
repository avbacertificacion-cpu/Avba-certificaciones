// LOS HUECOS DEL CONTROL DOCUMENTAL que encontró la revisión de punta a punta (30/12/2026; cuidados 51, 61, 64 y 67): caminos por los que entraba alguien que no debía, decisiones que no se podían deshacer y
// avisos que no salían. Contra la planta LAL (plantas.sh), con el lector de mentira. Empresas, personas y correos inventados.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import { geminiFalso } from './gemini_falso.mjs';

const LAL = 'http://localhost:8796/controlaccesos-lal/', CONFIG = '/tmp/ca-plantas/controlaccesos-lal/config/config.php', PUERTO_G = 8796 + 5;
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync('mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_lal', { input: q }).toString().trim();
const pedir = async (accion, tok, payload = {}, metodo = 'POST', h = {}) => {
  const c = { ...(tok ? { Authorization: 'Bearer ' + tok } : {}), ...h };
  const r = metodo === 'GET' ? await fetch(LAL + 'api/index.php?' + new URLSearchParams({ ...payload, action: accion }), { headers: c }) : await fetch(LAL + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', ...c }, body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json().catch(() => ({})), { http: r.status });
};
const ver = (a, t, p) => pedir(a, t, p, 'GET');
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' }), mas = n => { const d = new Date(hoy + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const bien = x => ({ es_lo_pedido: 'si', que_es: '', legible: 'si', completo: 'si', titular: '', curp: '', nss: '', rfc: '', fecha_documento: '', fecha_vencimiento: '', resultado: 'favorable', resultado_texto: '', firmado: 'si', observaciones: [], ...x });
const orig = fs.readFileSync(CONFIG, 'utf8'); fs.writeFileSync(CONFIG, orig + `\ndefine('GEMINI_URL', 'http://127.0.0.1:${PUERTO_G}');\n`);
const g = await geminiFalso({ puerto: PUERTO_G });
try {
  await pedir('DOC_TIPOS_TIPICOS', 'tok-admin'); const T = Object.fromEntries((await ver('DOC_TIPOS', 'tok-admin')).tipos.map(t => [t.nombre, t.id]));
  sql("UPDATE doc_tipos SET activo = 0 WHERE nombre NOT IN ('SUA', 'INE')");
  const empresa = async (nombre, usuario, x = {}) => { const r = await pedir('DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre, usuario, password: 'Empresa2026', correos: usuario + '@demo.com', ...x }); return { id: r.id, r, tok: r.id ? (await pedir('LOGIN', '', { usuario, password: 'Empresa2026' })).token : '' }; };
  const alta = async (e, nombre, puesto = 'Soldador', x = {}) => { const r = await pedir('DOC_PERSONA_GUARDAR', e.tok, { nombre, puesto, ...x }); return r.persona || r; };
  let n = 0; const FOTO = i => { const b = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'); return Buffer.concat([b, Buffer.from('hoja ' + i)]); };
  const sube = async (e, tipo, p, x = {}, tok = null) => { const uid = 'hue-doc-' + String(++n).padStart(4, '0'), r = await pedir('DOC_SUBIR', tok || e.tok, { uid, empresa_id: e.id, tipo_id: T[tipo], persona_id: p ? p.id : 0, archivos: 1, ...(tipo === 'INE' ? { vence: mas(500) } : { fecha: mas(-3) }), ...x });
    if (r.status !== 'success') throw new Error(tipo + ': ' + r.message); const f = new FormData(); f.append('action', 'DOC_ARCHIVO'); f.append('uid', uid); f.append('n', 1); f.append('archivo', new Blob([FOTO(n)], { type: 'image/png' }), 'hoja.png');
    await fetch(LAL + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer ' + (tok || e.tok) }, body: f }); return +sql(`SELECT id FROM doc_documentos WHERE uid = '${uid}'`); };
  const aprueba = (id, x = {}) => pedir('DOC_REVISAR', 'tok-admin', { id, accion: 'aprobar', ...x });
  const enCaseta = async cod => { const r = await ver('ACCESOS_PERSONA', 'tok-punto1', { id: cod }); return (r.requisitos && r.requisitos.estado || []).filter(x => x[1] === 'critico').map(x => x[2]); };
  const mio = async e => (await ver('DOC_MIO', e.tok)), per = (r, p) => r.personas.find(x => x.id === p.id);
  let r;

  // ── 1) Mandar otra vez el acceso con la cuenta de Administración (daba error 500 y la empresa se quedaba sin contraseña) ──
  r = await pedir('DOC_INVITAR', 'tok-admin', { empresa: 'Techos Demo SA de CV', correo: 'techos@demo.com' }); const inv = +sql("SELECT MAX(id) FROM doc_invitaciones"), us = r.usuario;
  r = await pedir('DOC_INVITACION_REENVIAR', 'tok-admin', { id: inv }); ok(r.http === 200 && r.clave && (await pedir('LOGIN', '', { usuario: us, password: r.clave })).status === 'success', 'Administración manda otra vez un acceso: contesta bien y la contraseña nueva sirve');
  ok((await pedir('LOGIN', '', { usuario: us, password: ' ' + r.clave.toUpperCase().replace(/-/g, ' ') + ' ' })).status === 'success' || (await pedir('LOGIN', '', { usuario: us, password: ' ' + r.clave + ' ' })).status === 'success', 'y también pegada con un espacio');
  r = await pedir('DOC_INVITAR', 'tok-planta', { empresa: 'Techos Demo', correo: 'otro@demo.com' }); ok(r.codigo === 'YA_EMPRESA', '«Techos Demo» y «Techos Demo SA de CV» son la misma: no se da de alta dos veces (' + r.codigo + ')');
  r = await pedir('DOC_INVITAR', 'tok-planta', { empresa: 'Grúas Demo', correo: 'gruas@gmial.com' }); ok(r.codigo === 'CORREO_RARO' && r.sugerido === 'gruas@gmail.com', 'un correo con el error de siempre se pregunta antes: «' + r.sugerido + '»');
  ok((await pedir('LOGIN', '', { usuario: 'techos@demo.com', password: 'x' })).message.includes('no es tu correo'), 'quien escribe su correo como usuario sabe qué va ahí');

  // ── 2) Contraseñas fáciles, y equivocarse en la actual ──
  const A = await empresa('Montajes Demo', 'montajes.demo'), B = await empresa('Pinturas Demo', 'pinturas.demo');
  for (const c of ['12345678', 'montajes.demo', 'password']) ok((await pedir('CAMBIAR_MI_CONTRASENA', A.tok, { actual: 'Empresa2026', nueva: c })).status === 'error', 'no se acepta una contraseña fácil («' + c + '»)');
  r = await pedir('DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'Montajes del Nazas Peñalta', usuario: 'mnp.obra', password: 'Nazas2026', correos: 'x@demo.com' }); const r9 = await pedir('CAMBIAR_MI_CONTRASENA', A.tok, { actual: 'Empresa2026', nueva: 'Montajes26' }); ok(r.status === 'error' && /adivina/.test(r.message) && r9.status === 'error', 'ni la que lleva el nombre de la empresa y el año: «' + r.message + '»');
  for (const c of ['montajesdelnazas', 'Nazas-Peñalta-2026', 'delNazas12345']) ok((await pedir('DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'Montajes del Nazas Peñalta', usuario: 'mnp.obra', password: c, correos: 'x@demo.com' })).status === 'error', 'ni la que junta varias palabras de su nombre («' + c + '»)');
  ok((await pedir('CAMBIAR_MI_CONTRASENA', A.tok, { actual: 'Empresa2026', nueva: 'montajes-azules-26' })).status === 'success' && (await pedir('CAMBIAR_MI_CONTRASENA', A.tok, { actual: 'montajes-azules-26', nueva: 'Empresa2026' })).status === 'success', 'una que además lleva otra palabra, sí');
  for (let i = 0; i < 5; i++) r = await pedir('CAMBIAR_MI_CONTRASENA', B.tok, { actual: 'nada', nueva: 'Obra-Norte-27' }); ok(r.espera > 0, 'equivocarse varias veces en la contraseña actual hace esperar'); sql("DELETE FROM login_intentos");

  // ── 3) Quien no viene en el SUA no entra con el NSS de un compañero ──
  await pedir('DOC_IA_GUARDAR', 'tok-admin', { clave: g.clave });
  const P = await alta(A, 'Pedro Soto Cano', 'Soldador', { nss: '12345678903' }), J = await alta(A, 'Julio Casas Mena'); const ine = {}; for (const x of [P, J]) { ine[x.id] = await sube(A, 'INE', x); await aprueba(ine[x.id]); }
  g.respuesta = bien({ titular: 'Montajes Demo', fecha_documento: mas(-3), personas: [{ nombre: 'SOTO CANO PEDRO', nss: '12345678903', curp: '' }, { nombre: 'LOPEZ PEREZ MARIA', nss: '', curp: '' }] });
  const sua = await sube(A, 'SUA'); await pedir('DOC_ANALIZAR', A.tok, { id: sua }); await aprueba(sua, { aunque: 1 });
  ok((await enCaseta(P.codigo)).length === 0 && (await enCaseta(J.codigo)).join() === 'FALTA: SU NOMBRE EN SUA', 'Pedro viene en el SUA y entra; Julio no');
  await pedir('DOC_PERSONA_GUARDAR', A.tok, { id: J.id, nombre: 'Julio Casas Mena', puesto: 'Soldador', nss: '12345678903' }); ok((await enCaseta(J.codigo)).join() === 'FALTA: SU NOMBRE EN SUA' && !per(await mio(A), J).acceso.entra, 'si la empresa le pone el NSS de Pedro, sigue afuera');
  await new Promise(x => setTimeout(x, 1100)); const M = await alta(A, 'Mario Lopez Perez'); await aprueba(await sube(A, 'INE', M)); ok((await enCaseta(M.codigo)).join() === 'EN REVISIÓN: SU NOMBRE EN SUA', 'quien se registra después y sólo se parece a alguien de la lista espera a que lo vean');
  r = await ver('DOC_COLA', 'tok-admin'); ok(r.por_buscar.some(x => x.personas.includes('MARIO LOPEZ PEREZ')) && !r.por_buscar.some(x => x.personas.includes('JULIO CASAS MENA')), 'y sale en la fila de AVBA (Julio ya estaba cuando se aprobó: no)');

  // ── 4) Dado de baja por la planta: la empresa no lo regresa ──
  await pedir('DOC_PERSONA_BAJA', 'tok-planta', { id: P.id, activo: 0 }); r = await pedir('DOC_PERSONA_BAJA', A.tok, { id: P.id, activo: 1 });
  ok(r.status === 'error' && /la dio de baja la planta/.test(r.message) && (await enCaseta(P.codigo)).join().startsWith('DADO DE BAJA POR LA PLANTA') && per(await mio(A), P).baja_ajena, 'a quien dio de baja la planta no lo reactiva su empresa: «' + r.message + '»');
  ok((await pedir('DOC_PERSONA_BAJA', 'tok-planta', { id: P.id, activo: 1 })).status === 'success', 'la planta sí'); await pedir('DOC_LISTA_MARCA', 'tok-admin', { id: sua, persona_id: P.id, si: 1 });

  // ── 5) Una aprobación equivocada se puede quitar, con su motivo ──
  r = await pedir('DOC_REVISAR', 'tok-admin', { id: ine[P.id], accion: 'observar', motivo: 'Es de otra persona', regresar: 1 });
  ok(r.status === 'success' && /Ya no vale/.test(r.message) && (await enCaseta(P.codigo)).join() === 'POR CORREGIR: INE' && per(await mio(A), P).req[0].estado === 'observado', 'se regresa un documento ya aprobado: «' + r.message.slice(0, 60) + '…»');
  ok((await pedir('DOC_REVISAR', 'tok-planta', { id: ine[J.id], accion: 'observar', motivo: 'No sé' })).status === 'error', 'la planta no');
  const nueva = await sube(A, 'INE', P); await aprueba(nueva); ok((await enCaseta(P.codigo)).length === 0, 'con el correcto vuelve a entrar');
  r = await pedir('DOC_QUITAR', 'tok-admin', { uid: sql(`SELECT uid FROM doc_documentos WHERE id = ${await sube(A, 'INE', J)}`) }); ok(r.status === 'error' && /Observar/.test(r.message), 'lo que subió la empresa AVBA no lo borra: lo regresa, que sí avisa');

  // ── 6) El veto de la caseta ──
  const V = (await pedir('VETO_AGREGAR', 'tok-planta', { codigo: P.codigo, id: P.codigo, motivo: 'Riña dentro de la planta', dias: 0 })); ok(V.status === 'success', 'la planta le niega la entrada a Pedro' + (V.status === 'success' ? '' : ': ' + V.message));
  const fA = per(await ver('DOC_EMPRESA', 'tok-planta', { id: A.id }), P), fE = per(await mio(A), P);
  ok(!fA.acceso.entra && /RIÑA/.test(fA.acceso.motivos[0]) && !fE.acceso.entra && /PREGÚNTALE/.test(fE.acceso.motivos[0]) && !/RIÑA/i.test(JSON.stringify(fE)), 'la ficha dice que no entra y por qué; a la empresa, que le pregunte a la planta');
  const P2 = (await pedir('DOC_PERSONA_GUARDAR', B.tok, { nombre: 'Pedro Soto Cano', puesto: 'Pintor', aunque: 1 })).persona, f2 = per(await ver('DOC_EMPRESA', 'tok-admin', { id: B.id }), P2);
  ok(f2.como_vetada && /Riña/.test(f2.como_vetada[1]) && per(await mio(B), P2).como_vetada === undefined, 'si lo registran con otra empresa, AVBA ve que se llama igual que alguien vetado; la empresa no');

  // ── 7) El que ya tiene otro QR en «Personal por empresa» ──
  await ver('BASE_EMPRESAS', 'tok-admin'); const dePlanta = (await pedir('BASE_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'Gente de la planta', correos: 'planta@ejemplo-planta.com' })).clave;
  sql(`INSERT INTO base_personas (clave, codigo, nombre, empresa, apto, vigente) VALUES ('20009', '20009', 'JULIO CASAS MENA', '${dePlanta}', 'SI', 1)`);
  ok(per(await ver('DOC_EMPRESA', 'tok-admin', { id: A.id }), J).otro_qr && per(await mio(A), J).otro_qr === undefined, 'la ficha avisa que también entra con un QR que no pide documentos');
  await pedir('BASE_PERSONA_GUARDAR', 'tok-admin', { id: '20009', empresa: dePlanta, nombre: 'Julio Casas Mena', apto: 'SI', otra: 1 });
  ok(per(await ver('DOC_EMPRESA', 'tok-admin', { id: A.id }), J).otro_qr === undefined, 'y si allá se dijo que es otra persona que se llama igual, ya no');

  // ── 8) Corrigen el registro: lo leído se compara otra vez, sin volver a leer (no cuesta) ──
  const C = await alta(B, 'Ramiro Villareal'); g.respuesta = bien({ titular: 'RAMIRO ESTEBAN VILLARREAL DUARTE', curp: 'VIDR850916HDGLRM04', fecha_vencimiento: mas(500) }); const d1 = await sube(B, 'INE', C); await pedir('DOC_ANALIZAR', B.tok, { id: d1 });
  const v0 = per(await mio(B), C).req[0].nuevo.ia.veredicto, pet = g.peticiones.length; await pedir('DOC_PERSONA_GUARDAR', B.tok, { id: C.id, nombre: 'Ramiro Esteban Villarreal Duarte', puesto: 'Pintor' }); const v1 = per(await mio(B), C).req[0].nuevo.ia;
  ok(v0 !== 'bien' && v1.veredicto === 'bien' && g.peticiones.length === pet, 'al corregir el nombre el aviso se quita solo: de «' + v0 + '» a «' + v1.veredicto + '», sin pagar otra lectura');
  // La misma CURP activa en dos empresas
  await aprueba(d1); const D = await alta(A, 'Ramiro Esteban Villarreal Duarte', 'Soldador'); const d2 = await sube(A, 'INE', D); await pedir('DOC_ANALIZAR', A.tok, { id: d2 }); r = per(await mio(A), D).req[0].nuevo.ia;
  ok(r.veredicto === 'duda' && /ya está activa con otra empresa/.test(JSON.stringify(r.hallazgos)) && !/Pinturas/.test(JSON.stringify(r)), 'la misma persona en dos empresas: se avisa (a la empresa, sin decir en cuál)'); r = await aprueba(d2); ok(/OJO: su CURP ya está activa en «Pinturas Demo»/.test(r.message), 'y a AVBA sí se le dice dónde: «' + r.message.slice(-120) + '»');

  // ── 9) Vale menos tiempo, y otra vigencia para la lista ──
  const s2 = await sube(B, 'SUA'); r = await aprueba(s2, { fecha: mas(-3), hasta: mas(20) }); ok(sql(`SELECT vence FROM doc_documentos WHERE id = ${s2}`) === mas(20), 'un documento que vale menos se aprueba hasta su fecha, no por los 45 días');
  r = await pedir('DOC_TIPO_GUARDAR', 'tok-admin', { id: T.SUA, dias: 30 }); ok(r.codigo === 'YA_APROBADOS' && r.cuantos === 1, 'cambiar la vigencia pregunta por los ya aprobados: «' + r.message + '»');
  await pedir('DOC_TIPO_GUARDAR', 'tok-admin', { id: T.SUA, dias: 30, aprobados: 1 }); ok(sql(`SELECT vence FROM doc_documentos WHERE id = ${sua}`) === mas(27) && sql(`SELECT vence FROM doc_documentos WHERE id = ${s2}`) === mas(20), 'se recalculan, y el que ya valía menos se queda igual'); await pedir('DOC_TIPO_GUARDAR', 'tok-admin', { id: T.SUA, dias: 45, aprobados: 0 });
  r = await pedir('DOC_TIPO_GUARDAR', 'tok-admin', { id: T.CV, activo: 1, actividad: 'Seguristas y paramédicos', aunque: 1 }); ok(r.status === 'error' && /se le pone sola/.test(r.message), 'el texto que pide el CV a los paramédicos no se cambia sin querer');

  // ── 10) La hoja se abre con su llave, no con la sesión en la dirección ──
  const h = per(await ver('DOC_EMPRESA', 'tok-admin', { id: A.id }), J).req[0].actual.hojas[0], url = (id, k) => LAL + `descargar.php?tipo=doc_hoja&id=${id}&k=${k}`; r = await fetch(url(h.id, h.k));
  ok(r.status === 200 && /no-store/.test(r.headers.get('cache-control')), 'la llave abre su hoja (y no se guarda en el navegador)'); ok((await fetch(url(h.id + 1, h.k))).status === 401 && (await pedir('SESION', h.k, {}, 'GET')).http === 401, 'no abre otra hoja ni sirve como sesión');
  const RV = (await pedir('LOGIN', '', { usuario: 'montajes.demo', password: 'Empresa2026' })).token, h2 = per(await ver('DOC_MIO', RV), J).req[0].actual.hojas[0]; ok((await fetch(url(h2.id, h2.k))).status === 200, 'la de la empresa abre'); await pedir('LOGOUT', RV); ok((await fetch(url(h2.id, h2.k))).status === 401, 'y al salir deja de servir');

  // ── 11) La fila: buscar, uno solo, y sin lo de quien ya no está ──
  const pend = await sube(B, 'INE', C); r = await ver('DOC_COLA', 'tok-admin', { q: 'ramiro villarreal' }); ok(r.cola.length === 1 && r.cola[0].id === pend && (await ver('DOC_COLA', 'tok-admin', { q: 'pinturas' })).cola.length === 1 && (await ver('DOC_COLA', 'tok-admin', { q: 'nadie así' })).cola.length === 0, 'se busca en la fila por persona o por empresa');
  ok((await ver('DOC_COLA', 'tok-admin', { id: pend })).cola.map(x => x.id).join() === String(pend), 'y se pide uno solo (el botón «Revisar» de la ficha)'); const antes = (await ver('DOC_COLA', 'tok-admin')).total;
  await pedir('DOC_PERSONA_BAJA', B.tok, { id: C.id, activo: 0 }); ok((await ver('DOC_COLA', 'tok-admin')).total === antes - 1, 'lo de quien se dio de baja ya no espera en la fila');

  // ── 12) Una imagen de dimensiones enormes ──
  execSync(`php -r '$i = imagecreate(12000, 9000); imagecolorallocate($i, 255, 255, 255); imagepng($i, "/tmp/ca-enorme.png", 9);'`); r = await pedir('DOC_SUBIR', A.tok, { uid: 'hue-enorme-01', tipo_id: T.INE, persona_id: J.id, archivos: 1, vence: mas(400) });
  const f = new FormData(); f.append('action', 'DOC_ARCHIVO'); f.append('uid', 'hue-enorme-01'); f.append('n', 1); f.append('archivo', new Blob([fs.readFileSync('/tmp/ca-enorme.png')], { type: 'image/png' }), 'enorme.png'); r = await (await fetch(LAL + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer ' + A.tok }, body: f })).json();
  ok(r.status === 'error' && /demasiado grande/.test(r.message), 'una imagen ligera de 108 megapixeles no ocupa al servidor: «' + r.message + '»'); fs.unlinkSync('/tmp/ca-enorme.png');

  // ── 13) La subcontratada que perdió su acceso ──
  r = await pedir('DOC_SUB_AGREGAR', A.tok, { empresa: 'Aislantes Demo', correo: 'aislantes@demo.com' }); const sub = (await mio(A)).subcontratacion.subcontratadas ? (await mio(A)).subcontratacion : (await mio(A)).subcontratacion, k = (sub.subs || sub.subcontratadas || [])[0] || {};
  r = await pedir('DOC_SUB_REENVIAR', A.tok, { id: k.id, correo: 'nuevo@demo.com' }); ok(r.status === 'success' && sql(`SELECT correos FROM doc_empresas WHERE id = ${k.id || 0}`) === 'nuevo@demo.com', 'a la subcontratada que no ha entrado se le manda otra vez, con el correo corregido' + (r.status === 'success' ? '' : ': ' + r.message));
  ok((await pedir('DOC_SUB_REENVIAR', B.tok, { id: k.id, correo: 'otro@demo.com' })).status === 'error', 'otra empresa no');
  await pedir('DOC_PERSONA_GUARDAR', 'tok-planta', { empresa_id: k.id, nombre: 'Teresa Rangel Ibáñez', puesto: 'Aislador' }); r = await pedir('DOC_SUB_REENVIAR', A.tok, { id: k.id, correo: 'montajes.demo@demo.com' });
  ok(r.status === 'error' && /ya tiene gente/.test(r.message) && !(await mio(A)).subcontratacion.subs[0].reenviar, 'con gente registrada por la planta, la que la contrató ya no se puede mandar a sí misma ese acceso');

  // ── 13 b) Lo que se termina de leer cuando el documento ya se quitó no se queda ──
  const Y = await alta(A, 'Mariana Beatriz Luján Soto'); g.respuesta = bien({ titular: 'MARIANA BEATRIZ LUJAN SOTO', curp: 'LUSM900101MDGLTR05', fecha_vencimiento: mas(500) }); g.espera = 1500; const dy = await sube(A, 'INE', Y), uy = sql(`SELECT uid FROM doc_documentos WHERE id = ${dy}`);
  const lee = pedir('DOC_ANALIZAR', A.tok, { id: dy }); await new Promise(x => setTimeout(x, 500)); await pedir('DOC_QUITAR', A.tok, { uid: uy }); await lee; g.espera = 0;
  ok(sql(`SELECT estado FROM doc_documentos WHERE id = ${dy}`) === 'X' && sql(`SELECT COUNT(*) FROM doc_analisis WHERE documento_id = ${dy} AND datos <> ''`) === '0' && sql(`SELECT COUNT(*) FROM doc_hojas WHERE documento_id = ${dy}`) === '0', 'quitado a media lectura: lo leído (su CURP) no se queda guardado');

  // ── 14) La misma persona registrada dos veces, y dar de baja la repetida ──
  g.respuesta = bien({ titular: 'Gemelos Demo', fecha_documento: mas(-3), personas: [{ nombre: 'MIRELES CANO LUIS', nss: '', curp: '' }] });
  const G = await empresa('Gemelos Demo', 'gemelos.demo'), L1 = await alta(G, 'Luis Mireles Cano'); await new Promise(x => setTimeout(x, 1100)); const L2 = await alta(G, 'Luis Mireles Cano', 'Soldador', { aunque: 1 }); await aprueba(await sube(G, 'INE', L2));
  const sg = await sube(G, 'SUA'); await pedir('DOC_ANALIZAR', G.tok, { id: sg }); await aprueba(sg, { aunque: 1 }); await new Promise(x => setTimeout(x, 1100)); await pedir('DOC_PERSONA_BAJA', G.tok, { id: L2.id, activo: 0 }); await pedir('DOC_PERSONA_BAJA', G.tok, { id: L2.id, activo: 1 });
  ok((await enCaseta(L2.codigo)).join() === 'EN REVISIÓN: SU NOMBRE EN SUA' && !per(await mio(G), L2).acceso.entra, 'el SUA trae a uno: la repetida que regresa espera a que AVBA la busque');
  await pedir('DOC_PERSONA_BAJA', G.tok, { id: L1.id, activo: 0 }); ok((await enCaseta(L2.codigo)).length === 0 && per(await mio(G), L2).acceso.entra, 'al dar de baja la otra, el renglón es suyo: el portal y la caseta dicen lo mismo');

  // ── 15) Pedir un documento a más gente también se pregunta ──
  await pedir('DOC_TIPO_GUARDAR', 'tok-admin', { ambito: 'P', nombre: 'Permiso de alturas', vigencia: 'N', actividad: 'Trabajos en altura', aunque: 1 }); const PA = +sql("SELECT id FROM doc_tipos WHERE nombre = 'Permiso de alturas'"); const entraP = async () => (await ver('DOC_EMPRESAS', 'tok-admin')).totales.entran, n0 = await entraP();
  r = await pedir('DOC_TIPO_GUARDAR', 'tok-admin', { id: PA, actividad: '' }); ok(n0 > 0 && r.codigo === 'DEJA_FUERA' && r.personas === n0 && r.boton && await entraP() === n0, 'pedírselo a todos: «' + r.message + '»');
  await pedir('DOC_TIPO_GUARDAR', 'tok-admin', { id: PA, activo: 0 }); r = await pedir('DOC_TIPO_GUARDAR', 'tok-admin', { id: T.SUA, nombre: 'SUA', ayuda: 'El del último mes' }); ok(r.status === 'success' && await entraP() === n0, 'un cambio que no deja afuera a nadie se guarda sin preguntar');

  // ── 16) Quien aprueba ve con quién se puede confundir ──
  await pedir('DOC_PERSONA_BAJA', 'tok-planta', { id: L2.id, activo: 0 }); r = await pedir('DOC_PERSONA_GUARDAR', B.tok, { nombre: 'Luis Mireles Cano', puesto: 'Pintor' }); const L3 = r.persona, i3 = await sube(B, 'INE', L3);
  r = (await ver('DOC_COLA', 'tok-admin', { id: i3 })).cola[0]; ok(r.como_baja && r.como_baja[0] === 'LAL-' + L2.codigo.slice(1) && r.como_baja[1] === 'la planta' && r.como_baja[3] === 'Gemelos Demo', 'al revisar sus documentos: «se llama igual que ' + (r.como_baja || []).join(' · ') + '»');
  ok(per(await ver('DOC_EMPRESA', 'tok-planta', { id: B.id }), L3).como_baja && per(await mio(B), L3).como_baja === undefined, 'también en la ficha; a la empresa no se le dice');

  // ── 17) Si la base falla justo al registrar a alguien, la caseta no la tiene como si no le faltara nada ──
  sql("CREATE TRIGGER ca_falla BEFORE INSERT ON personal_requisitos FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'a propósito'"); const Q = await alta(B, 'Omar Rivas Cano', 'Pintor'); sql('DROP TRIGGER ca_falla');
  ok(sql(`SELECT COUNT(*) FROM personal WHERE codigo = '${Q.codigo}'`) === '0', 'no queda en la base sin sus requisitos (la caseta: «no está en la base»)'); await mio(B); ok((await enCaseta(Q.codigo)).includes('FALTA: INE'), 'y al abrir su portal se compone sola');

  // ── 18) Descanso programado: el portal lo dice, como la caseta ──
  await pedir('DESCANSO_AGREGAR', 'tok-admin', { ids: P.codigo, desde: hoy }); r = per(await mio(A), P); ok(r.descansa === true && !r.acceso.entra && r.acceso.motivos.includes('HOY TIENE DESCANSO PROGRAMADO'), 'el día de su descanso el portal tampoco dice que entra');

  // ── 19) Correos y altas: la invitación de la segunda cuenta, y la empresa desactivada ──
  const Z = await empresa('Zanjas Demo', 'zanjas.demo'); await alta(Z, 'Irma Vega Soto'); await pedir('DOC_EMPRESA_GUARDAR', 'tok-admin', { id: Z.id, activo: 0 });
  r = await pedir('DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'Zanjas Demo SA de CV', correos: 'z@demo.com' }); ok(r.codigo === 'YA_INACTIVA' && r.empresa_id === Z.id && /1 persona/.test(r.message), 'dar de alta otra vez a una desactivada: «' + r.message + '»');
  r = await pedir('DOC_EMPRESA_GUARDAR', 'tok-admin', { id: r.empresa_id, activo: 1, otra: 1 }); ok(r.status === 'success' && r.id === Z.id, 'y se activa la de antes, con su gente');
  await pedir('DOC_INVITAR', 'tok-admin', { empresa: 'Dos Cuentas Demo', correo: 'uno@demo.com' }); const e2 = +sql("SELECT id FROM doc_empresas WHERE nombre = 'Dos Cuentas Demo'"); const u1 = sql(`SELECT u.usuario FROM doc_cuentas c JOIN usuarios u ON u.id = c.usuario_id WHERE c.empresa_id = ${e2}`), h1 = sql(`SELECT password_hash FROM usuarios WHERE usuario = '${u1}'`);
  await pedir('DOC_CUENTA_CREAR', 'tok-admin', { empresa_id: e2, usuario: 'dos.obra', nombre: 'Residente', password: 'Obra-Norte-27' }); const c2 = +sql("SELECT id FROM usuarios WHERE usuario = 'dos.obra'"); r = await pedir('DOC_INVITAR', 'tok-admin', { empresa_id: e2, usuario_id: c2, correo: 'obra2@demo.com', aunque: 1 }); const i2 = +sql(`SELECT MAX(id) FROM doc_invitaciones WHERE usuario_id = ${c2}`);
  r = await pedir('DOC_INVITACION_REENVIAR', 'tok-admin', { id: i2 }); ok(r.status === 'success' && r.usuario === 'dos.obra' && sql(`SELECT password_hash FROM usuarios WHERE usuario = '${u1}'`) === h1, 'mandar otra vez la de la segunda cuenta no le cambia la contraseña a la primera' + (r.status === 'success' ? '' : ': ' + r.message));

  // ── 20) Las hojas que se quedaron de un documento ya sustituido se borran solas ──
  const viejo = +sql(`SELECT documento_id FROM doc_hojas WHERE documento_id = ${await sube(A, 'INE', J)} LIMIT 1`); sql(`UPDATE doc_documentos SET estado = 'X' WHERE id = ${viejo}`);
  const php = c => execSync(`php -r '${c}'`, { cwd: '/tmp/ca-plantas/controlaccesos-lal' }).toString(), todo = `foreach (glob("api/*.php") as $f) if (!in_array(basename($f), ["index.php", "sembrar_historial.php"])) require_once $f;`;
  ok(+php(`require "config/config.php"; ${todo} $_SERVER["SCRIPT_NAME"] = ""; echo (new Documental(Database::conexion()))->limpiarSustituidos();`) === 1 && sql(`SELECT COUNT(*) FROM doc_hojas WHERE documento_id = ${viejo}`) === '0', 'una vez al día');
} catch (e) { fallas++; console.log('FALLA la prueba se detuvo: ' + (e.stack || e.message)); }
finally { fs.writeFileSync(CONFIG, orig); await g.cerrar(); }
console.log(fallas ? fallas + ' FALLAS' : 'Los huecos del control documental: todo pasó'); process.exit(fallas ? 1 : 0);
