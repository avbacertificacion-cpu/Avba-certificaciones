// EL PERSONAL EXTRANJERO (cuidado 74; api/Extranjeros.php). Pedido del usuario (30/12/2026): «Recuerda que puede haber personal extranjero. Ese personal, por lo tanto, no va a aparecer en el SUA ni va a aparecer
// registrado ante el IMSS o el ISSSTE. Lo que necesitamos es una póliza de seguro vigente para esa persona en específico, y el documento de identidad pues no va a ser la INE, puede ser un pasaporte, una visa, entre otros.
// Por eso debe haber una casilla de marcar a alguien como personal extranjero para que no aplique lo mismo que los demás.»
// Se comprueba que con la casilla cambia lo que se le pide (aquí y en la caseta), que la casilla sola no abre la puerta, y lo que la haría abrirse por error: un mexicano con pasaporte, una póliza que todavía no empieza o de
// otra persona, quitarle la marca a quien nadie buscó en el SUA. Con un lector de PRUEBA. Personas, empresas y pólizas inventadas.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import { geminiFalso, bien, leidas } from './gemini_falso.mjs';
const LAL = 'http://localhost:8796/controlaccesos-lal/', PUERTO_G = 8796 + 5, CONFIG = '/tmp/ca-plantas/controlaccesos-lal/config/config.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync('mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_lal', { input: q }).toString().trim();
const pedir = async (accion, tok, payload = {}, metodo = 'POST', mas = {}) => {
  const h = { ...(tok ? { Authorization: 'Bearer ' + tok } : {}), ...mas };
  const r = metodo === 'GET' ? await fetch(LAL + 'api/index.php?' + new URLSearchParams({ ...payload, action: accion }), { headers: h })
    : await fetch(LAL + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', ...h }, body: JSON.stringify({ action: accion, payload }) });
  const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch (e) { j = { roto: t.slice(0, 300) }; }
  return Object.assign(j, { http: r.status, crudo: t });
};
const hoy = new Date().toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' }).slice(0, 10), mas = n => new Date(Date.parse(hoy + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const DIC = '0123456789ABCDEFGHIJKLMN#OPQRSTUVWXYZ', curp = c => { let s = 0; for (let i = 0; i < 17; i++) s += DIC.indexOf(c[i]) * (18 - i); return c + ((10 - (s % 10)) % 10); };
const nss = d => { let s = 0; for (let i = 0; i < 10; i++) { let x = +d[i] * (i % 2 ? 2 : 1); if (x > 9) x -= 9; s += x; } return d + ((10 - (s % 10)) % 10); };
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const orig = fs.readFileSync(CONFIG, 'utf8'); fs.writeFileSync(CONFIG, orig + `\ndefine('GEMINI_URL', 'http://127.0.0.1:${PUERTO_G}');\n`);
const g = await geminiFalso({ puerto: PUERTO_G }); let n = 0;
try {
  // ── La lista: a quién se le pide cada documento ──
  let r = await pedir('DOC_TIPOS_TIPICOS', 'tok-admin', {}); ok(r.agregados === 10, 'la lista de La Laguna: 10 documentos, con los dos del personal extranjero');
  const tipos = async () => { const T = {}; for (const t of (await pedir('DOC_TIPOS', 'tok-admin', {}, 'GET')).tipos) T[t.nombre] = t; return T; };
  let T = await tipos();
  ok(T['Pasaporte o visa'].quien === 'X' && T['Póliza de seguro'].quien === 'X' && T.INE.quien === 'N' && T.SUA.quien === 'N', 'el pasaporte y la póliza, sólo a los extranjeros; la INE y el SUA, a todos menos a ellos');
  ok(['REPSE', 'Carta responsiva', 'Certificado médico', 'Antidoping', 'DC-3', 'CV'].every(x => T[x].quien === ''), 'lo demás es igual para todos');
  sql('DELETE FROM doc_tipos_quien'); T = await tipos(); ok(T.INE.quien === 'N' && T.SUA.quien === 'N' && T.REPSE.quien === '', 'en una lista de antes de este cambio, la INE y el SUA se reconocen por su nombre');
  for (const x of ['Pasaporte o visa', 'Póliza de seguro']) await pedir('DOC_TIPO_GUARDAR', 'tok-admin', { id: T[x].id, quien: 'X' });
  T = await tipos(); ok(T['Pasaporte o visa'].quien === 'X' && T['Póliza de seguro'].quien === 'X', '…y Administración puede cambiar a quién se le pide cada uno');
  r = await pedir('DOC_TIPO_GUARDAR', 'tok-admin', { id: T.INE.id, nombre: 'Identificación oficial' }); T = await tipos(); ok(T['Identificación oficial'].quien === 'N', 'cambiarle el nombre no cambia a quién se le pide');
  await pedir('DOC_TIPO_GUARDAR', 'tok-admin', { id: T['Identificación oficial'].id, nombre: 'INE' });
  // Sin los médicos (los valida Quantum): la prueba se queda con lo que cambia
  sql("UPDATE doc_tipos SET activo = 0 WHERE nombre IN ('Certificado médico', 'Antidoping', 'CV')"); T = await tipos();

  // ── Registrar ──
  const nueva = async (nombre, usuario, x = {}) => (await pedir('DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre, usuario, password: 'Muro-Alto-26', ...x })).id, entrar = async u => (await pedir('LOGIN', '', { usuario: u, password: 'Muro-Alto-26' })).token;
  const E = await nueva('Turbinas del Norte Demo SA de CV', 'turbinas.demo'), P = await entrar('turbinas.demo');
  const guarda = (x, tok = P) => pedir('DOC_PERSONA_GUARDAR', tok, { puesto: 'Técnico', ...x }), alta = async (x, tok = P) => { const a = await guarda(x, tok); if (a.status !== 'success') ok(false, x.nombre + ': ' + a.message); return a.persona; };
  const RAMIRO = await alta({ nombre: 'Ramiro Esteban Villarreal Duarte', nss: nss('3108851190') });
  r = await guarda({ nombre: 'John Michael Carter', extranjero: 1 }); const JOHN = r.persona; const pide = p => p.req.map(x => x.nombre).join(', ');
  ok(JOHN.extranjero === true && pide(JOHN) === 'Pasaporte o visa, Póliza de seguro, DC-3', 'con la casilla se le pide su pasaporte y su póliza, no la INE: ' + pide(JOHN));
  ok(RAMIRO.extranjero === false && pide(RAMIRO) === 'INE, DC-3', 'a los demás, lo de siempre: ' + pide(RAMIRO));
  ok(r.message.includes('Como es personal extranjero, se le pide «Pasaporte o visa» y «Póliza de seguro» en lugar de «INE» y «SUA».'), 'y se le dice: «' + r.message + '»');
  const JOAO = await alta({ nombre: 'João Conceição da Silva', extranjero: 1 }), SOREN = await alta({ nombre: 'Søren Kjærgård', extranjero: 1 });
  ok(JOAO.nombre === 'JOAO CONCEICAO DA SILVA' && SOREN.nombre === 'SOREN KJAERGARD', 'los nombres con letras de otros países quedan completos: ' + JOAO.nombre + ', ' + SOREN.nombre);
  r = await guarda({ nombre: 'Suharto', extranjero: 1 }); ok(r.codigo === 'UN_NOMBRE' && r.message.includes('¿En su pasaporte sólo dice «SUHARTO»?'), 'un solo nombre se pregunta: hay pasaportes así');
  ok((await guarda({ nombre: 'Suharto' })).codigo === undefined, '…pero a quien no es extranjero se le piden sus apellidos');
  r = await guarda({ nombre: 'Suharto', extranjero: 1, un_nombre: 1 }); ok(r.status === 'success' && r.persona.nombre === 'SUHARTO', 'con su confirmación se registra'); await pedir('DOC_PERSONA_BAJA', P, { id: r.persona.id, activo: 0 });
  await pedir('DOC_PERSONA_BAJA', P, { id: SOREN.id, activo: 0 });
  ok((await guarda({ id: JOHN.id, puesto: 'Técnico de turbinas' })).persona.extranjero === true, 'corregir otra cosa no le quita la marca (una página de antes no manda la casilla)');

  // ── Subir y leer ──
  const subir = async (t, extra = {}, tok = P, archivo = '') => {
    const uid = 'ext-doc-' + String(++n).padStart(4, '0'), x = await pedir('DOC_SUBIR', tok, { uid, tipo_id: t.id, archivos: 1, ...(t.vigencia === 'D' ? { fecha: mas(-3) } : t.vigencia === 'V' ? { vence: mas(300) } : {}), ...(t.nombre === 'Póliza de seguro' ? { fecha: mas(-65) } : {}), ...extra });
    if (x.status !== 'success') return { error: x.message };
    const fd = new FormData(); fd.append('action', 'DOC_ARCHIVO'); fd.append('uid', uid); fd.append('n', '1'); fd.append('archivo', new Blob([PDF, '% ' + (archivo || uid)], { type: 'application/pdf' }), 'doc.pdf');
    await fetch(LAL + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer ' + tok }, body: fd }); return { uid, id: +sql(`SELECT id FROM doc_documentos WHERE uid='${uid}'`) };
  };
  const leer = (d, tok = P) => pedir('DOC_ANALIZAR', tok, { uid: d.uid }), mal = r => r.ia ? r.ia.veredicto + ': ' + r.ia.hallazgos.filter(h => h[0] !== 'bien').map(h => h[1]).join(' ') : JSON.stringify(r).slice(0, 200);
  const aprobar = (d, x = {}) => pedir('DOC_REVISAR', 'tok-admin', { id: d.id, accion: 'aprobar', sin_esperar: 1, ...x }), estado = d => sql(`SELECT estado FROM doc_documentos WHERE id=${d.id}`);
  const ver = async (id, tok = P) => (await pedir('DOC_PERSONA', tok, { id }, 'GET')).persona, dc = id => sql(`SELECT datos FROM personal_requisitos WHERE clave = '${+sql(`SELECT codigo FROM doc_personas WHERE id = ${id}`)}'`);
  ok((await subir(T.INE, { persona_id: JOHN.id })).error === 'A JOHN MICHAEL CARTER no se le pide «INE» (está marcada como personal extranjero).', 'su INE no se recibe: no se le pide');
  ok((await subir(T['Póliza de seguro'], { persona_id: RAMIRO.id })).error.includes('es sólo para el personal extranjero: si lo es, márcalo con «Editar»'), 'ni una póliza de quien no está marcado, y se dice qué hacer');
  r = await pedir('DOC_IA_GUARDAR', 'tok-admin', { clave: g.clave }); ok(r.status === 'success', 'la lectura automática, conectada');
  const LISTA = [{ nombre: 'VILLARREAL DUARTE RAMIRO ESTEBAN', nss: nss('3108851190'), curp: '' }, { nombre: 'PEREZ LOPEZ JUAN', nss: '', curp: '' }];
  const deE = c => bien({ titular: 'TURBINAS DEL NORTE DEMO SA DE CV', fecha_documento: mas(-3), ...c });
  g.respuesta = deE({ personas: LISTA }); let antes = leidas(g).length;
  const SUA = await subir(T.SUA); r = await leer(SUA);
  ok(r.ia.veredicto === 'bien' && r.personal.total === 1 && r.personal.extranjeros === 2 && r.personal.filas.map(f => f.nombre).join() === 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'en el SUA no se busca a los extranjeros: todo cuadra (' + mal(r) + ')');
  ok(leidas(g).length - antes === 1, 'y se lee una sola vez, con el económico: antes, por ellos se pagaba también la lectura cara');
  r = await pedir('DOC_LISTA_MARCA', 'tok-admin', { id: SUA.id, persona_id: JOHN.id, si: 1 }); ok(r.message === 'A JOHN MICHAEL CARTER no se le busca en «SUA»: es personal extranjero.', 'ni se le puede marcar «sí está»');
  g.respuesta = deE({ que_es: 'Carta responsiva', personas: [{ nombre: 'Ramiro Esteban Villarreal Duarte' }, { nombre: 'JOHN M. CARTER' }, { nombre: 'João Conceição da Silva' }] });
  const CARTA = await subir(T['Carta responsiva']); r = await leer(CARTA);
  ok(r.personal.total === 3 && r.personal.filas.every(f => f.e === 'si' || f.e === 'duda') && r.personal.extranjeros === 0, 'en la carta responsiva sí se busca a todos: ' + r.personal.filas.map(f => f.nombre.split(' ')[0] + '=' + f.e).join(' '));
  g.respuesta = deE({ que_es: 'REPSE', fecha_vencimiento: mas(300), personas: [] }); const REPSE = await subir(T.REPSE); await leer(REPSE);
  for (const d of [SUA, CARTA, REPSE]) { r = await aprobar(d); if (r.status !== 'success') ok(false, 'aprobar: ' + r.message); }

  // ── Su identificación: que de verdad sea de alguien de otro país ──
  const deJ = c => bien({ titular: 'CARTER JOHN MICHAEL', que_es: 'Pasaporte', fecha_vencimiento: mas(300), nacionalidad: 'USA', ...c });
  const pasaporte = async (c, x = {}) => { g.respuesta = deJ(c); const d = await subir(T['Pasaporte o visa'], { persona_id: JOHN.id, ...x }); return [d, await leer(d)]; };
  let d; [d, r] = await pasaporte({}); ok(r.ia.veredicto === 'bien', 'un pasaporte de Estados Unidos a su nombre: todo cuadra (' + mal(r) + ')');
  const q = g.peticiones[g.peticiones.length - 1].cuerpo, txt = JSON.stringify(q.contents[0].parts.filter(x => x.text));
  ok(/nacionalidad: la de la persona/.test(txt) && /en las de Estados Unidos, mes\/día\/año/.test(txt) && q.generationConfig.responseSchema.properties.nacionalidad && !/CARTER|JOHN/i.test(txt), 'se le pregunta de qué país es y cómo van sus fechas, sin decirle de quién debería ser');
  for (const [x, e, t] of [['MEXICANA / MEXICAN', 'mal', 'así viene en uno bilingüe'], ['Mexicana (MEX)', 'mal', 'así también'], ['MEX', 'mal', 'el código'], ['', 'duda', 'no lo dice'], ['NUEVO MÉXICO, USA', 'bien', 'Nuevo México no es México']]) {
    [d, r] = await pasaporte({ nacionalidad: x }); ok(r.ia.veredicto === e, 'nacionalidad «' + x + '»: ' + e + ' (' + t + ')' + (r.ia.veredicto === e ? '' : ' → ' + mal(r))); }
  [d, r] = await pasaporte({ nacionalidad: 'MEXICANA' }); ok(mal(r).includes('mal: Dice que la persona es mexicana: a quien es de México se le pide su INE y venir en el SUA.'), 'un pasaporte mexicano no pasa: «' + mal(r) + '»');
  [d, r] = await pasaporte({ que_es: 'Tarjeta de residente temporal', nacionalidad: 'Mexicana' }); ok(r.ia.veredicto === 'duda', 'en una tarjeta de residente, que la expide México, sólo es duda');
  [d, r] = await pasaporte({ que_es: 'Credencial para votar (INE)', nacionalidad: '' }); ok(mal(r).startsWith('mal: Es una INE, que sólo tienen los mexicanos'), 'una INE en su lugar, tampoco: «' + mal(r) + '»');
  [d, r] = await pasaporte({ es_lo_pedido: 'no', que_es: 'credencial para votar' }); ok(mal(r).includes('La INE sólo la tienen los mexicanos: si es de México, quítale la marca'), 'ni si el lector ya dijo que no es lo pedido');
  g.respuesta = bien({ titular: 'VILLARREAL DUARTE RAMIRO ESTEBAN', es_lo_pedido: 'no', que_es: 'Pasaporte de Canadá', fecha_vencimiento: mas(300) }); d = await subir(T.INE, { persona_id: RAMIRO.id }); r = await leer(d);
  ok(mal(r).includes('Si es personal extranjero sin IMSS, márcalo con «Editar», en su tarjeta: en lugar de éste se le piden los suyos.'), 'y si suben un pasaporte donde va la INE, se dice lo que falta: marcar la casilla');
  const J = c => 'CARJ850101HNE' + c; r = await guarda({ id: JOHN.id, curp: curp('CARJ850101HDGRHH0') }); ok(r.persona.nacio_aqui === true, 'su CURP dice que nació en Durango: se avisa');
  [d, r] = await pasaporte({}); ok(mal(r).includes('Su CURP dice que nació en México'), 'también a quien revisa: «' + mal(r) + '»');
  r = await guarda({ id: JOHN.id, curp: curp(J('RHH0')) }); ok(r.persona.nacio_aqui === false, 'con una de quien nació fuera (NE), no');

  // ── Con la lectura en «aprueba lo que está bien» ──
  await pedir('DOC_IA_GUARDAR', 'tok-admin', { modo: 'aprueba' });
  [d, r] = await pasaporte({}); const PAS = d; ok(r.ia.veredicto === 'bien' && r.decidio === '' && estado(PAS) === 'P', 'su identificación nunca se aprueba sola: va en lugar de la INE y del SUA');

  // ── La póliza ──
  const POL = T['Póliza de seguro'], pol = c => bien({ titular: 'JOHN MICHAEL CARTER', que_es: 'Póliza de gastos médicos', fecha_documento: mas(-65), fecha_vencimiento: mas(300), asegurados: ['JOHN MICHAEL CARTER'], ...c });
  const poliza = async (c, x = {}, archivo = '', quien = JOHN) => { g.respuesta = pol(c); const d = await subir(POL, { persona_id: quien.id, ...x }, P, archivo); return d.error ? [d, d] : [d, await leer(d)]; };
  [d, r] = await poliza({}, { fecha: '' }); ok(d.error === 'Escribe desde cuándo cubre la póliza (la fecha que dice el documento).', 'de una póliza se pide desde cuándo y hasta cuándo');
  [d, r] = await poliza({}, { fecha: mas(6), vence: mas(371) }); ok(d.error === `Esa póliza todavía no empieza: cubre desde el ${mas(6).split('-').reverse().join('/')}. Sube la que lo cubre hoy.`, 'una que todavía no empieza no se recibe: «' + d.error + '»');
  [d, r] = await poliza({}); const POLIZA = d;
  ok(r.ia.veredicto === 'bien' && r.decidio === '' && estado(d) === 'P', 'una póliza vigente a su nombre: todo cuadra, y la aprueba una persona (' + mal(r) + ')');
  ok(/asegurados: lista con el nombre completo/.test(JSON.stringify(g.peticiones[g.peticiones.length - 1].cuerpo)) && /EMPIEZA a cubrir/.test(JSON.stringify(g.peticiones[g.peticiones.length - 1].cuerpo)) && /No copies nada de la salud/.test(JSON.stringify(g.peticiones[g.peticiones.length - 1].cuerpo)), 'se le pregunta quién está asegurado y desde cuándo cubre, y que no copie nada de su salud');
  await pedir('DOC_IA_GUARDAR', 'tok-admin', { modo: 'aviso' });
  [d, r] = await poliza({ fecha_documento: mas(6) }); ok(mal(r).startsWith('mal: Todavía no empieza: cubre desde el '), 'si la hoja dice que empieza después: «' + mal(r) + '»');
  [d, r] = await poliza({ resultado: 'desfavorable', resultado_texto: 'CANCELADA' }); ok(mal(r).startsWith('mal: La póliza no está en vigor: «CANCELADA».'), 'cancelada: «' + mal(r) + '»');
  [d, r] = await poliza({ titular: 'TURBINAS DEL NORTE DEMO SA DE CV', asegurados: [] }); ok(/^duda: La póliza está a nombre de la empresa y no dice a quién asegura: hace falta el certificado o la hoja donde venga JOHN MICHAEL CARTER\./.test(mal(r)), 'a nombre de la empresa no basta, y dice qué falta: «' + mal(r) + '»');
  [d, r] = await poliza({ que_es: 'Cotización de seguro de accidentes' }); ok(mal(r).startsWith('mal: Parece ser Cotización de seguro de accidentes, no la póliza: hace falta la que dio la aseguradora.'), 'una cotización, aunque el lector la dé por buena: «' + mal(r) + '»');
  // La lectura barata no lo ve entre los asegurados: antes de decirle que no viene, lo confirma la precisa (cuidado 73). Si ya cuadra, no se paga
  antes = leidas(g).length; g.respuesta = m => pol({ titular: '', asegurados: /lite/.test(m) ? ['PIERRE DUBOIS', 'ANNA SCHULZ'] : ['PIERRE DUBOIS', 'CARTER JOHN MICHAEL'] });
  d = await subir(POL, { persona_id: JOHN.id }); r = await leer(d); const con = leidas(g).slice(antes).map(x => /lite/.test(x.modelo) ? 'barata' : 'precisa').join();
  ok(r.ia.veredicto === 'bien' && con === 'barata,precisa', 'si la lectura barata no lo ve entre los asegurados, la precisa lo confirma antes de decir que no viene: ' + con + ' → ' + mal(r));
  antes = leidas(g).length; await poliza({}); ok(leidas(g).length - antes === 1, 'y si con la barata ya cuadra, no se paga la otra');
  // Una de grupo: el mismo archivo para cada quien
  const GRUPO = { titular: '', asegurados: ['CONCEICAO DA SILVA JOAO', 'CARTER JOHN MICHAEL', 'PIERRE DUBOIS'] }; antes = leidas(g).length;
  [d, r] = await poliza(GRUPO, {}, 'grupo'); ok(r.ia.veredicto === 'bien' && !/DUBOIS|CONCEI/.test(r.crudo), 'en una de grupo se busca su nombre entre los asegurados (' + mal(r) + ')');
  const [dJ, rJ] = await poliza(GRUPO, {}, 'grupo', JOAO); ok(rJ.ia.veredicto === 'bien', 'el mismo archivo también le sirve al segundo (antes, la lectura guardada decía que era de otro): ' + mal(rJ));
  ok(leidas(g).length - antes === 2, 'se lee una vez por cada quien');
  const [d2, r2] = await poliza(GRUPO, {}, 'grupo', JOAO); ok(r2.ia.veredicto === 'bien' && leidas(g).length - antes === 2, 'y si es otra vez el de la misma persona, ya no se paga');
  const YUSUF = await alta({ nombre: 'Youssef El-Sayed', extranjero: 1 }); r = await guarda({ id: YUSUF.id, nombre: 'Youssef Elsayed' }, 'tok-admin'); ok(r.status === 'success' && r.persona.carnet === YUSUF.carnet, 'escribir su apellido junto es corregirlo, no poner a otra persona'); await pedir('DOC_PERSONA_BAJA', P, { id: YUSUF.id, activo: 0 });
  const ANNA = await alta({ nombre: 'Anna Möller', extranjero: 1 }); const [dA, rA] = await poliza(GRUPO, {}, 'grupo', ANNA);
  ok(mal(rA).startsWith('mal: ANNA MOLLER no aparece entre los 3 asegurados de la póliza.') && !/DUBOIS|CARTER|CONCEI/.test(rA.crudo + sql(`SELECT datos FROM doc_analisis WHERE documento_id=${dA.id}`)), 'quien no viene, no pasa, y no se guarda ni se dice el nombre de nadie más: «' + mal(rA) + '»');
  g.respuesta = pol({ titular: '', asegurados: ['JOAO DA SILVA', 'ANNA MUELLER'] }); await pedir('DOC_PERSONA_GUARDAR', 'tok-admin', { id: ANNA.id, nombre: 'Anna Mueller', puesto: 'Técnico', misma_persona: 1 });
  ok(sql(`SELECT COUNT(*) FROM doc_analisis WHERE documento_id=${dA.id}`) === '0', 'si le corrigen el nombre, se vuelve a buscar en la póliza'); r = await leer(dA); ok(r.ia.veredicto === 'bien', '…y ahora sí aparece: ' + mal(r));
  await pedir('DOC_PERSONA_BAJA', P, { id: ANNA.id, activo: 0 });
  // Un número de póliza que parece NSS
  [d, r] = await poliza({ nss: nss('4703881274') }); r = await aprobar(d, { fecha: mas(-65), vence: mas(300) });
  ok(r.status === 'success' && sql(`SELECT nss FROM doc_personas WHERE id=${JOHN.id}`) === '', 'el número de la póliza no se le guarda como si fuera su NSS: ' + r.message); const APROBADA = d;
  // La que sigue a la que ya tiene
  [d, r] = await poliza({ fecha_documento: mas(301), fecha_vencimiento: mas(666) }, { fecha: mas(301), vence: mas(666) }); ok(!d.error && r.ia.veredicto === 'bien', 'la renovación que empieza cuando termina la aprobada sí se recibe antes: ' + (d.error || mal(r)));
  // La que cuenta es la última aprobada, no la que vence más tarde: con ésa se aceptaba una que empieza meses después
  sql(`INSERT INTO doc_documentos (uid, empresa_id, persona_id, tipo_id, fecha, vence, esperados, estado, subido, completo, revisado) SELECT 'ext-corta', empresa_id, persona_id, tipo_id, '${mas(-5)}', '${mas(10)}', 1, 'A', subido, completo, revisado FROM doc_documentos WHERE id=${APROBADA.id}`);
  ok(((await poliza({}, { fecha: mas(200), vence: mas(565) }))[0].error || '').includes('y la que tiene aprobada termina antes, el ' + mas(10).split('-').reverse().join('/')), 'con una más corta aprobada después, cuenta ésa'); sql("DELETE FROM doc_documentos WHERE uid='ext-corta'");
  ok((await poliza({}, { fecha: mas(310), vence: mas(666) }))[0].error.includes('y la que tiene aprobada termina antes, el '), 'si queda un hueco entre las dos, no');
  r = await aprobar({ id: +sql(`SELECT MAX(id) FROM doc_documentos WHERE persona_id=${JOAO.id} AND estado='P'`) }, { fecha: mas(3), vence: mas(300) }); ok(r.status !== 'success' && r.message.startsWith('Esa póliza todavía no empieza'), 'tampoco se puede aprobar con una fecha que no ha llegado: «' + r.message + '»');

  // ── ¿Entra? ──
  let p = await ver(JOHN.id); ok(!p.acceso.entra && p.acceso.motivos.join().includes('PASAPORTE O VISA'), 'la casilla sola no abre la puerta: ' + p.acceso.motivos.join(' · '));
  r = await aprobar(PAS, { vence: mas(300) }); for (const x of [JOHN, RAMIRO, JOAO]) { d = await subir(T['DC-3'], { persona_id: x.id }); await aprobar(d, { fecha: mas(-3) }); }
  p = await ver(JOHN.id); ok(p.acceso.entra && p.resumen.completo, 'con su pasaporte y su póliza aprobados, entra' + (p.acceso.entra ? '' : ': ' + p.acceso.motivos.join(' · ')));
  ok(!/INE|SUA/.test(dc(JOHN.id)) && /Póliza de seguro/.test(dc(JOHN.id)) && /REPSE \(de la empresa\)/.test(dc(JOHN.id)), 'a la caseta tampoco le llega ni la INE ni el SUA, y sí lo demás de su empresa');
  p = await ver(RAMIRO.id); ok(!p.acceso.entra && /INE/.test(p.acceso.motivos.join()), 'a su compañero se le sigue pidiendo su INE: ' + p.acceso.motivos.join(' · '));
  g.respuesta = bien({ titular: 'VILLARREAL DUARTE RAMIRO ESTEBAN', fecha_vencimiento: mas(700) }); d = await subir(T.INE, { persona_id: RAMIRO.id }); await aprobar(d, { vence: mas(700) }); p = await ver(RAMIRO.id); ok(p.acceso.entra, 'con ella, entra' + (p.acceso.entra ? '' : ': ' + p.acceso.motivos.join(' · ')));
  // El SUA de la empresa vence: a él no lo cubre el SUA, sino su póliza
  sql(`UPDATE doc_documentos SET vence='${mas(-1)}' WHERE id=${SUA.id}`); await pedir('DOC_PERSONA_GUARDAR', 'tok-admin', { id: JOAO.id, nombre: JOAO.nombre, puesto: 'Técnico' });
  ok((await ver(JOHN.id)).acceso.entra && !(await ver(RAMIRO.id)).acceso.entra && /VENCID[OA]: SUA/.test((await ver(RAMIRO.id)).acceso.motivos.join()), 'con el SUA vencido, el extranjero entra y su compañero no');
  sql(`UPDATE doc_documentos SET vence='${mas(40)}' WHERE id=${SUA.id}`); await pedir('DOC_PERSONA_GUARDAR', 'tok-admin', { id: JOAO.id, nombre: JOAO.nombre, puesto: 'Técnico' });
  // Su póliza vence
  sql(`UPDATE doc_documentos SET vence='${mas(-1)}' WHERE id=${APROBADA.id}; UPDATE doc_documentos SET estado='X' WHERE persona_id=${JOHN.id} AND estado='P'`); p = await ver(JOHN.id); ok(!p.acceso.entra && /P[ÓO]LIZA DE SEGURO/.test(p.acceso.motivos.join()), 'con su póliza vencida ya no: ' + p.acceso.motivos.join(' · ')); sql(`UPDATE doc_documentos SET vence='${mas(300)}' WHERE id=${APROBADA.id}`);
  ok(!(await ver(JOAO.id)).acceso.entra, 'y quien no tiene su pasaporte aprobado tampoco');

  // ── Poner y quitar la marca ──
  r = await guarda({ id: JOHN.id, extranjero: 0 }); ok(r.codigo === 'CAMBIA_LO_QUE_SE_PIDE' && r.message.includes('JOHN MICHAEL CARTER hoy puede entrar. Al quitarle la marca de extranjero se le vuelve a pedir «INE» y venir en «SUA»'), 'quitarla por error a quien entra se pregunta antes: «' + r.message + '»');
  ok((await ver(JOHN.id)).extranjero && sql(`SELECT CONCAT(si, por) FROM doc_extranjeros WHERE persona_id=${JOHN.id}`).startsWith('1') && !sql(`SELECT por FROM doc_extranjeros WHERE persona_id=${JOHN.id}`).match(/^$/), 'y mientras no se confirma, no cambia nada');
  r = await guarda({ id: RAMIRO.id, extranjero: 1 }); ok(r.message === 'A RAMIRO ESTEBAN VILLARREAL DUARTE ya se le aprobó «INE», que sólo tienen los mexicanos. Si de verdad es personal extranjero, pídele a AVBA que la marque.', 'la empresa no puede marcar a quien ya tiene su INE aprobada: «' + r.message + '»');
  r = await guarda({ id: RAMIRO.id, extranjero: 1 }, 'tok-admin'); ok(r.codigo === 'CAMBIA_LO_QUE_SE_PIDE' && /se le pide «Pasaporte o visa» y «Póliza de seguro» en lugar de «INE» y «SUA»: no entra hasta que AVBA lo apruebe/.test(r.message), 'AVBA sí, con el aviso de que deja de entrar');
  r = await guarda({ id: RAMIRO.id, extranjero: 1, cambia: 1 }, 'tok-admin'); ok(r.status === 'success' && !r.persona.acceso.entra && pide(r.persona) === 'Pasaporte o visa, Póliza de seguro, DC-3' && !/INE|SUA/.test(dc(RAMIRO.id)), 'y ahí mismo cambia lo que se le pide, también en la caseta');
  r = await guarda({ id: RAMIRO.id, extranjero: 0 }, 'tok-admin'); ok(r.persona.acceso.entra && r.message.includes('Ya no está como extranjero: se le pide «INE» y venir en «SUA».'), 'al quitársela, vuelve a contar lo que ya tenía');
  // Un SUA que se aprobó a mano mientras estaba marcada: ahí nadie la buscó
  const LUIS = await alta({ nombre: 'Luis Andrés Cárdenas Rocha', extranjero: 1 }); sql(`UPDATE doc_personas SET creado='${mas(-20)} 08:00:00' WHERE empresa_id=${E}; UPDATE doc_extranjeros SET cuando='${mas(-20)} 08:00:00' WHERE persona_id=${LUIS.id}; UPDATE doc_documentos SET revisado='${mas(-10)} 08:00:00' WHERE id=${SUA.id}; DELETE FROM doc_analisis WHERE documento_id=${SUA.id}; DELETE FROM doc_lista WHERE documento_id=${SUA.id}`);
  r = await guarda({ id: LUIS.id, extranjero: 0 }); ok(r.persona.por_ver.includes('SUA') && /SU NOMBRE EN SUA/.test(r.persona.acceso.motivos.join()), 'quitársela a quien nadie buscó en el SUA no lo da por bueno: ' + r.persona.acceso.motivos.join(' · '));
  r = await pedir('DOC_COLA', 'tok-admin', {}, 'GET'); ok(r.por_buscar.some(x => x.personas.includes('LUIS ANDRES CARDENAS ROCHA')), 'y a AVBA le sale que falta buscarlo'); await pedir('DOC_PERSONA_BAJA', P, { id: LUIS.id, activo: 0 });
  ok((await ver(RAMIRO.id)).acceso.entra, 'a Ramiro, que la tuvo un momento por error y ya estaba cuando se aprobó el SUA, no lo deja afuera');
  const PABLO = await alta({ nombre: 'Pablo Antonio Rentería Loera', extranjero: 1 }); sql(`UPDATE doc_personas SET creado='${mas(-20)} 08:00:00' WHERE id=${PABLO.id}; UPDATE doc_extranjeros SET cuando='${mas(-20)} 08:00:00' WHERE persona_id=${PABLO.id}`);
  for (const v of [0, 1, 0]) r = await guarda({ id: PABLO.id, extranjero: v }); ok(r.persona.por_ver.includes('SUA'), 'y con quitarla, ponerla y quitarla otra vez no se pierde que nadie lo buscó'); await pedir('DOC_PERSONA_BAJA', P, { id: PABLO.id, activo: 0 });

  // ── La fila de AVBA ──
  const EVA = await alta({ nombre: 'Eva Marlene Strand' }); g.respuesta = bien({ titular: 'EVA MARLENE STRAND', es_lo_pedido: 'no', que_es: 'pasaporte' }); d = await subir(T.INE, { persona_id: EVA.id });
  const enFila = async id => (await pedir('DOC_COLA', 'tok-admin', {}, 'GET')).cola.find(x => x.id === id), porRev = async () => (await pedir('DOC_EMPRESA', 'tok-admin', { id: E }, 'GET')).resumen.por_revisar;
  ok(!!(await enFila(d.id)), 'una INE que espera revisión…'); const antesRev = await porRev(); await guarda({ id: EVA.id, extranjero: 1 }); antes = leidas(g).length; r = await leer(d);
  ok(!(await enFila(d.id)) && (await porRev()) === antesRev - 1 && r.ia === null && leidas(g).length === antes, '…sale de la fila al marcarla como extranjera, y no se paga leerla');
  await guarda({ id: EVA.id, extranjero: 0 }); ok(!!(await enFila(d.id)), 'si se le quita la marca, regresa'); await guarda({ id: EVA.id, extranjero: 1 });
  g.respuesta = deJ({ titular: 'STRAND EVA MARLENE' }); d = await subir(T['Pasaporte o visa'], { persona_id: EVA.id }); r = await enFila(d.id); ok(r.extranjero === true && r.nacio_aqui === false && r.desde === false && r.de_ext === 'identidad', 'en la fila se ve que es personal extranjero, y que ese documento va en lugar de su INE');

  // ── «Sí cumple», sin archivo ──
  r = await pedir('DOC_CUMPLE', 'tok-planta', { persona_id: EVA.id, tipo_id: POL.id }); ok(r.message === 'Escribe hasta cuándo vale «Póliza de seguro» (la fecha que dice).', 'marcar que su póliza cumple pide hasta cuándo: sin fecha no vencería nunca');
  r = await pedir('DOC_CUMPLE', 'tok-planta', { persona_id: EVA.id, todo: 'persona', revision: 1 }); ok(r.marcados === 1 && r.message.includes('«Pasaporte o visa» y «Póliza de seguro» no: márcalos en su renglón, con la fecha hasta la que valen.'), 'al marcar todo, lo que va en lugar de la INE y del SUA se queda aparte: «' + r.message + '»');
  ok(!(await ver(EVA.id)).acceso.entra, 'y sin eso no entra'); await pedir('DOC_CUMPLE', 'tok-planta', { persona_id: EVA.id, tipo_id: T['Pasaporte o visa'].id, vence: mas(400) }); r = await pedir('DOC_CUMPLE', 'tok-planta', { persona_id: EVA.id, tipo_id: POL.id, vence: mas(100) });
  // (no viene en la carta que se aprobó antes: se marca que sí)
  await pedir('DOC_LISTA_MARCA', 'tok-planta', { id: CARTA.id, persona_id: EVA.id, si: 1 }); p = await ver(EVA.id); ok(r.status === 'success' && p.acceso.entra, 'con su fecha, sí' + (p.acceso.entra ? '' : ': ' + p.acceso.motivos.join(' · ')));

  // ── La lista, cambiada por Administración ──
  r = await pedir('DOC_TIPO_GUARDAR', 'tok-admin', { id: POL.id, activo: 0 }); ok(r.codigo === 'DEJA_FUERA' && r.personas === 2 && r.message.startsWith('Si ya no se pide «Póliza de seguro», 2 personas extranjeras que hoy pueden entrar ya no entran'), 'quitar la póliza de la lista avisa a quién deja fuera: «' + r.message + '»');
  await pedir('DOC_TIPO_GUARDAR', 'tok-admin', { id: POL.id, activo: 0, aunque: 1 }); p = await ver(JOHN.id); ok(!p.acceso.entra && p.acceso.motivos.join() === 'FALTA: PÓLIZA DE SEGURO (FALTA QUE AVBA LO PIDA)' && (await ver(RAMIRO.id)).acceso.entra, 'sin nadie que se la pida, un extranjero no entra: ' + p.acceso.motivos.join());
  ok(/P(ó|\\u00f3)liza de seguro \(falta que AVBA lo pida\)/.test(dc(JOHN.id)), 'ni en la caseta'); await pedir('DOC_TIPO_GUARDAR', 'tok-admin', { ambito: 'P', nombre: 'Permiso migratorio', vigencia: 'V', quien: 'X', aunque: 1 });
  p = await ver(JOHN.id); ok(/PÓLIZA DE SEGURO \(FALTA QUE AVBA LO PIDA\)/.test(p.acceso.motivos.join()), 'otro documento sólo para extranjeros no hace las veces de la póliza'); sql("UPDATE doc_tipos SET activo=0 WHERE nombre='Permiso migratorio'");
  T = await tipos(); r = await pedir('DOC_TIPOS_TIPICOS', 'tok-admin', { extranjeros: 1 }); const enOrden = (await pedir('DOC_TIPOS', 'tok-admin', {}, 'GET')).tipos.filter(t => t.activo && t.ambito === 'P').map(t => t.nombre).join();
  ok(enOrden.startsWith('INE,Póliza de seguro,'), 'lo que se agrega para ellos queda junto a la INE, no hasta abajo: ' + enOrden); ok(r.agregados === 1 && !sql("SELECT nombre FROM doc_tipos WHERE activo=1 AND nombre='Antidoping'"), 'el botón de Administración agrega sólo lo que les falta a ellos, sin regresar lo que quitó de la lista: «' + r.message + '»'); sql(`UPDATE doc_tipos SET activo=0 WHERE nombre='Póliza de seguro' AND id<>${POL.id}`); r = await pedir('DOC_TIPO_GUARDAR', 'tok-admin', { id: POL.id, activo: 1 }); ok(r.status === 'success' && (await ver(JOHN.id)).acceso.entra, 'al regresarla, vuelve a contar lo aprobado');
  r = await pedir('DOC_TIPO_GUARDAR', 'tok-admin', { id: POL.id, nombre: 'Cobertura del trabajador' }); ok(r.status !== 'success' && r.message.startsWith('Deja «póliza» o «seguro» en el nombre'), 'no se le puede quitar el nombre con el que se reconoce: «' + r.message + '»');
  ok((await pedir('DOC_TIPO_GUARDAR', 'tok-admin', { id: POL.id, nombre: 'Póliza de seguro de accidentes' })).status === 'success' && (await ver(JOHN.id)).acceso.entra, '…pero sí precisarlo'); await pedir('DOC_TIPO_GUARDAR', 'tok-admin', { id: POL.id, quien: '', aunque: 1 }); r = await pedir('DOC_TIPO_GUARDAR', 'tok-admin', { id: POL.id, nombre: 'Cobertura de accidentes' }); ok(r.status !== 'success' && r.message.startsWith('Deja «póliza» o «seguro»'), '…tampoco si se le pide a todos'); await pedir('DOC_TIPO_GUARDAR', 'tok-admin', { id: POL.id, quien: 'X' }); await pedir('DOC_TIPO_GUARDAR', 'tok-admin', { id: POL.id, nombre: 'Póliza de seguro' });
  r = await pedir('DOC_TIPO_GUARDAR', 'tok-admin', { id: T['Pasaporte o visa'].id, activo: 0 }); ok(r.codigo === 'DEJA_FUERA' && r.personas === 2 && /no hay cómo saber quiénes son/.test(r.message), 'ni quitar su identificación sin saber a quién deja fuera');
  r = await pedir('DOC_TIPO_GUARDAR', 'tok-admin', { ambito: 'E', nombre: 'Póliza de todos', vigencia: 'V', quien: 'X' }); ok(r.status !== 'success' && /es de cada persona/.test(r.message), 'lo de ellos es de cada persona, no de la empresa');
  r = await pedir('DOC_TIPO_GUARDAR', 'tok-admin', { id: POL.id, quien: '', aunque: 1 }); ok((await ver(JOHN.id)).acceso.entra, 'si la póliza se le pide a todos, el extranjero que ya la tiene sigue entrando'); await pedir('DOC_TIPO_GUARDAR', 'tok-admin', { id: POL.id, quien: 'X' });
  r = await pedir('DOC_TIPO_GUARDAR', 'tok-admin', { ambito: 'P', nombre: 'Permiso de trabajo', vigencia: 'V', quien: 'X' }); ok(r.codigo === 'DEJA_FUERA' && r.personas === 2 && r.message.startsWith('Hoy pueden entrar 2 personas extranjeras.'), 'pedirles otro documento a los extranjeros cuenta sólo a ellos: «' + r.message + '»');
  r = await pedir('DOC_TIPO_GUARDAR', 'tok-admin', { id: T.INE.id, quien: '' }); ok(r.codigo === 'DEJA_FUERA' && r.personas === 2, 'y pedirles también la INE avisa que se quedan fuera');

  // ── La casilla para brincarse el SUA: AVBA lo tiene que ver ──
  const OMAR = await alta({ nombre: 'Omar Alejandro Sifuentes Carranza' }); await pedir('DOC_LISTA_MARCA', 'tok-admin', { id: SUA.id, persona_id: OMAR.id, si: -1 }); await guarda({ id: OMAR.id, extranjero: 1 }); g.respuesta = deJ({ titular: 'SIFUENTES CARRANZA OMAR ALEJANDRO' });
  d = await subir(T['Pasaporte o visa'], { persona_id: OMAR.id }); r = await enFila(d.id); ok(r.marcado && r.marcado.no_estaba === 'SUA' && /TURBINAS/i.test(r.marcado.por) && r.marcado.cuando.startsWith(hoy), 'a quien revisa se le dice que antes no venía en el SUA, y quién lo marcó y cuándo: ' + JSON.stringify(r.marcado)); await pedir('DOC_PERSONA_BAJA', P, { id: OMAR.id, activo: 0 });
  r = await guarda({ id: RAMIRO.id, nombre: 'Karl Heinz Vogel', extranjero: 1 }); ok(r.codigo === 'OTRA_PERSONA', 'escribir a otra persona, extranjera, en lugar de quien ya tiene su INE: pregunta si es otra');
  r = await guarda({ id: RAMIRO.id, nombre: 'Karl Heinz Vogel', extranjero: 1, otra_persona: 1 }); ok(r.status === 'success' && r.persona.extranjero && r.persona.nombre === 'KARL HEINZ VOGEL' && r.persona.req.every(x => !x.cumple) && r.persona.carnet !== RAMIRO.carnet, 'y la nueva queda marcada, con su propio QR y sin los documentos del otro');

  // ── Una empresa con puro personal extranjero ──
  const F = await nueva('Windkraft Demo GmbH', 'windkraft.demo'), PF = await entrar('windkraft.demo'); const mio = async tok => pedir('DOC_MIO', tok, {}, 'GET');
  r = await mio(PF); ok(r.req.map(x => x.nombre).join() === 'SUA,REPSE,Carta responsiva' && !r.no_hace_falta.length, 'antes de registrar a nadie se le pide todo');
  ok(r.extranjeros.lista.join() === 'SUA' && r.extranjeros.en.join() === 'Carta responsiva', 'y la casilla sabe dónde no se les busca y dónde sí va su nombre');
  g.respuesta = bien({ titular: 'WINDKRAFT DEMO GMBH', fecha_documento: mas(-3), personas: [] }); d = await subir(T.SUA, {}, PF); await pedir('DOC_REVISAR', 'tok-admin', { id: d.id, accion: 'observar', motivo: 'No trae la lista de tu personal' }); ok((await mio(PF)).avisos.some(x => x.tipo === 'SUA'), 'le regresan su SUA');
  const HANS = await alta({ nombre: 'Hans Jürgen Weiß', extranjero: 1 }, PF); ok(!(await mio(PF)).avisos.some(x => x.tipo === 'SUA'), 'y al ser todos extranjeros deja de pedirle que lo corrija'); r = await mio(PF); ok(r.req.map(x => x.nombre).join() === 'REPSE,Carta responsiva' && r.no_hace_falta.join() === 'SUA' && HANS.nombre === 'HANS JURGEN WEISS' && r.resumen.extranjeros === 1, 'con puros extranjeros, el SUA no hace falta (y se dice)');
  for (const x of [T.REPSE, T['Carta responsiva']]) await pedir('DOC_CUMPLE', 'tok-admin', { empresa_id: F, tipo_id: x.id }); r = await pedir('DOC_CUMPLE', 'tok-admin', { persona_id: HANS.id, todo: 'persona', vence: mas(200) });
  ok(r.marcados === 1 && /«Pasaporte o visa» y «Póliza de seguro» no: márcalos en su renglón/.test(r.message) && r.status === 'success', 'en bloque, ni con una fecha escrita se marcan su pasaporte y su póliza: nadie leyó esa fecha en ellos: «' + r.message + '»');
  for (const x of ['Pasaporte o visa', 'Póliza de seguro']) await pedir('DOC_CUMPLE', 'tok-admin', { persona_id: HANS.id, tipo_id: T[x].id, vence: mas(200) });
  r = await mio(PF); ok(r.resumen.completa && r.resumen.entran === 1, 'y queda completa sin él');
  // …que subcontrató a una mexicana
  const S = await nueva('Grúas Laguna Demo SA de CV', 'gruas.demo', { padre_id: F }), PS = await entrar('gruas.demo'), SAUL = await alta({ nombre: 'Saúl Ibarra Cano' }, PS); const falta = async id => (await ver(id, 'tok-admin')).acceso.motivos.join(' · ');
  ok(/SUA \(DE LA EMPRESA\)/.test(await falta(SAUL.id)) && !/SUA \(DE WINDKRAFT/.test(await falta(SAUL.id)), 'a la gente de la que subcontrató se le pide el suyo, no el de quien no lo necesita: ' + await falta(SAUL.id));
  ok(!/WINDKRAFT/.test(dc(SAUL.id)) || !/SUA \(de Windkraft/.test(dc(SAUL.id)), 'también en la caseta');
  const OTTO = await alta({ nombre: 'Pedro Damián Luna Ríos' }, PF); ok(/SUA \(DE WINDKRAFT DEMO GMBH\)/.test(await falta(SAUL.id)) && /SUA \(de Windkraft/i.test(dc(SAUL.id)), 'en cuanto registra a alguien que no es extranjero, sí, y la caseta lo sabe');
  await pedir('DOC_PERSONA_BAJA', PF, { id: OTTO.id, activo: 0 }); ok(!/SUA \(de Windkraft/i.test(dc(SAUL.id)), '…y si se va, otra vez no');
  sql(`UPDATE doc_personas SET baja='${mas(-2)} 09:00:00' WHERE id=${OTTO.id}`); await pedir('DOC_PERSONA_BAJA', PF, { id: HANS.id, activo: 0 }); r = await mio(PF); ok(!/SUA \(de Windkraft/i.test(dc(SAUL.id)) && r.no_hace_falta.join() === 'SUA', 'y si después se queda sin nadie (al último lo dieron de baja y era extranjero), tampoco: a la gente de la que subcontrató no se le cierra la puerta por un SUA sin a quién poner en él');
  await pedir('DOC_PERSONA_BAJA', PF, { id: HANS.id, activo: 1 });
  const INGA = await alta({ nombre: 'Inga Lindqvist', extranjero: 1 }, PS); ok(!/SUA/.test(await falta(INGA.id)) && /REPSE \(DE LA EMPRESA\)/.test(await falta(INGA.id)), 'a la extranjera de la subcontratada no la detiene ningún SUA: ' + await falta(INGA.id));
  const con1 = async () => (await mio(PS)).subcontratacion.contrato[0]; r = await con1(); ok(!r.falta.length && !r.menos_ext, 'a quien la contrató no le falta nada' + (r.falta.length ? ': ' + JSON.stringify(r) : ''));
  await pedir('DOC_PERSONA_BAJA', 'tok-admin', { id: OTTO.id, activo: 1 }); r = await con1(); ok(r.falta.length === 1 && /^SUA\b/.test(r.falta[0]) && r.menos_ext === true, 'si le falta el SUA, se dice que a su personal extranjero eso no lo detiene: ' + JSON.stringify(r)); await pedir('DOC_PERSONA_BAJA', PF, { id: OTTO.id, activo: 0 });

  // ── Entró sin internet, y la marca cambió después ──
  sql(`UPDATE doc_personas SET creado='${mas(-20)} 08:00:00' WHERE id=${JOHN.id}; UPDATE doc_extranjeros SET cuando='${mas(-20)} 08:00:00' WHERE persona_id=${JOHN.id}`);
  const codigo = sql(`SELECT codigo FROM doc_personas WHERE id=${JOHN.id}`), hora = min => new Date(Date.now() + min * 60e3).toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' }), incs = () => sql(`SELECT GROUP_CONCAT(detalle SEPARATOR ' ## ') FROM accesos_incidencias WHERE codigo='${codigo}' AND detalle LIKE 'Entró sin internet%'`).replace('NULL', '');
  const reg = min => pedir('ACCESO_REGISTRAR', 'tok-punto1', { uid: 'ext-tarde-' + String(++n).padStart(8, '0'), tipo: 'entrada', codigo, capturado: hora(min), lugar: 'ACCESO', origen: 'tarjeta', modo_equipo: 'A' });
  r = await guarda({ id: JOHN.id, extranjero: 0, cambia: 1 }); ok(!r.persona.acceso.entra, 'se le quita la marca y deja de entrar'); r = await reg(-40);
  ok(r.status === 'success' && incs() === '', 'su entrada de hace un rato, que llega tarde de una tableta sin internet, no queda como que entró sin poder' + (incs() ? ': ' + incs() : '')); await reg(1);
  ok(/FALTA: INE/.test(incs()), 'la de después, sí: «' + incs() + '»');
  ok(!/gemini|google|inteligencia artificial/i.test(JSON.stringify([await mio(P), await mio(PF)])), 'nada de lo que ve la empresa dice con qué se lee');
} finally { fs.writeFileSync(CONFIG, orig); await g.cerrar(); }
console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTodo bien'); process.exit(fallas ? 1 : 0);
