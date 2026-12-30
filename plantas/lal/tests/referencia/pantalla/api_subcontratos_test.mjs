// LAS EMPRESAS SUBCONTRATADAS (cuidado 65; api/Subcontratos.php, api/Documental.php). Pedido del usuario (29/12/2026): «las empresas pueden subcontratar empresas… debo subir el
// REPSE y la documentación del SUA de [la principal], y también la subcontratación debe cumplir con toda esa documentación para que no haya la discrepancia. La empresa subcontratada
// tendrá sus empleados y aparecerán en su SUA, y la empresa principal también tendrá a su personal y deben aparecer en su SUA». Cada una con sus documentos y su gente: a la gente
// de la subcontratada se le exigen los de las dos (aquí y en la caseta); a la de la principal no le afecta lo de la otra; a quien viene en el SUA de la otra se dice en cuál; un documento
// de la otra no se acepta; la principal registra a la suya desde su portal. Con un lector y un servidor de correo de PRUEBA. Empresas, personas y correos inventados.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { geminiFalso, bien } from './gemini_falso.mjs';
import { smtpFalso } from './smtp_falso.mjs';
const LAL = 'http://localhost:8796/controlaccesos-lal/', PUERTO_G = 8796 + 5, CONFIG = '/tmp/ca-plantas/controlaccesos-lal/config/config.php';
const PUERTO_SMTP = 2528, DE = 'certificaciones@avba.com.mx', CONFIG_GESTION = '/tmp/ca-plantas/config/config.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const root = q => execSync('mysql -uroot', { input: q });
const sql = (q, base = 'ca_prueba_lal') => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base}`, { input: q }).toString().trim();
const pedir = async (accion, tok, payload = {}, metodo = 'POST') => {
  const h = tok ? { Authorization: 'Bearer ' + tok } : {};
  const r = metodo === 'GET' ? await fetch(LAL + 'api/index.php?' + new URLSearchParams({ ...payload, action: accion }), { headers: h })
    : await fetch(LAL + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', ...h }, body: JSON.stringify({ action: accion, payload }) });
  const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch (e) { j = { roto: t.slice(0, 300) }; }
  return Object.assign(j, { http: r.status, crudo: t });
};
const hoy = new Date().toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' }).slice(0, 10), mas = n => new Date(Date.parse(hoy + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const orig = fs.readFileSync(CONFIG, 'utf8'); fs.writeFileSync(CONFIG, orig + `\ndefine('GEMINI_URL', 'http://127.0.0.1:${PUERTO_G}');\n`);
const g = await geminiFalso({ puerto: PUERTO_G }), smtp = await smtpFalso({ puerto: PUERTO_SMTP });
const esperar = ms => new Promise(x => setTimeout(x, ms));
let n = 0;
try {
  root(`DROP DATABASE IF EXISTS ca_prueba_gestion; CREATE DATABASE ca_prueba_gestion CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
        GRANT ALL ON ca_prueba_gestion.* TO 'prueba'@'127.0.0.1'; FLUSH PRIVILEGES;`);
  sql(`CREATE TABLE avba_smtp_config (id INT PRIMARY KEY, host VARCHAR(190), port INT, encryption VARCHAR(10), username VARCHAR(190), password VARCHAR(190),
         from_email VARCHAR(190), from_name VARCHAR(190), firma_nombre VARCHAR(190), firma_web VARCHAR(190), firma_html TEXT);
       INSERT INTO avba_smtp_config VALUES (1, '127.0.0.1', ${PUERTO_SMTP}, 'ninguna', '${DE}', 'clave-smtp-subcontratos', '${DE}', 'AVBA', 'AVBA de prueba', '', '')`, 'ca_prueba_gestion');
  fs.mkdirSync(path.dirname(CONFIG_GESTION), { recursive: true });
  fs.writeFileSync(CONFIG_GESTION, `<?php\ndefine('DB_HOST', '127.0.0.1');\ndefine('DB_NAME', 'ca_prueba_gestion');\ndefine('DB_USER', 'prueba');\ndefine('DB_PASS', 'prueba');\n`);

  // La lista, con un solo documento por persona para no alargar la prueba: SUA, REPSE y carta responsiva de la empresa, INE de cada quien
  await pedir('DOC_TIPOS_TIPICOS', 'tok-admin', {}); sql("UPDATE doc_tipos SET activo = 0 WHERE nombre IN ('Certificado médico', 'Antidoping', 'DC-3', 'CV')");
  const T = {}; for (const t of (await pedir('DOC_TIPOS', 'tok-admin', {}, 'GET')).tipos) if (t.activo) T[t.nombre] = t;
  ok(Object.keys(T).filter(x => T[x].quien !== 'X').sort().join() === 'Carta responsiva,INE,REPSE,SUA', 'se piden: ' + Object.keys(T).sort().join(', '));
  let r = await pedir('DOC_IA_GUARDAR', 'tok-admin', { clave: g.clave }); ok(r.status === 'success', 'la lectura automática, conectada');

  // ── Dar de alta: la principal y la que subcontrató ──
  const PN = 'Constructora Peñalta Demo, S.A. de C.V.', SN = 'Andamios Cerro Alto Demo SA de CV';
  const crear = (x, tok = 'tok-planta') => pedir('DOC_EMPRESA_GUARDAR', tok, x);
  const A = (await crear({ nombre: PN, rfc: 'CPD010203AB1', correos: 'contacto@penalta-demo.com', usuario: 'penalta.demo', password: 'Muro-Alto-36' })).id;
  r = await crear({ nombre: SN, rfc: 'ACA040506CD2', correos: 'contacto@cerroalto-demo.com', usuario: 'cerroalto.demo', password: 'Muro-Alto-37', padre_id: A }); const B = r.id;
  ok(r.status === 'success' && r.message.includes('subcontratada por «' + PN + '»'), 'el administrador de la planta da de alta a la subcontratada: «' + r.message + '»');
  const PA = (await pedir('LOGIN', '', { usuario: 'penalta.demo', password: 'Muro-Alto-36' })).token, PB = (await pedir('LOGIN', '', { usuario: 'cerroalto.demo', password: 'Muro-Alto-37' })).token;
  const empresas = async () => (await pedir('DOC_EMPRESAS', 'tok-admin', {}, 'GET')).empresas, de = async id => (await empresas()).find(e => e.id === id);
  ok((await de(B)).contrato === PN && (await de(B)).padre_id === A && (await de(A)).subs === 1 && (await de(A)).contrato === '', 'en la lista de empresas se ve quién contrató a quién');

  // ── La gente de cada una ──
  const alta = async (tok, nombre, x = {}) => { const a = await pedir('DOC_PERSONA_GUARDAR', tok, { nombre, puesto: 'Soldador', ...x }); if (a.status !== 'success') ok(false, nombre + ': ' + a.message); return a.persona; };
  const RAMIRO = await alta(PA, 'Ramiro Esteban Villarreal Duarte'), OMAR = await alta(PB, 'Omar Alejandro Sifuentes Carranza'), LUCIA = await alta(PB, 'Lucía Fernanda Ochoa Mireles');
  r = await pedir('DOC_PERSONA_GUARDAR', PB, { nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', puesto: 'Soldador' });
  ok(r.codigo === 'MISMO_NOMBRE' && r.message.includes('ya está registrado con «' + PN + '»'), 'nadie va con las dos: «' + r.message + '»');
  r = await pedir('DOC_PERSONA_GUARDAR', PB, { nombre: 'Ramiro Esteban Villarreal Duarte', puesto: 'Soldador', aunque: 1 }); const TOCAYO = r.persona;
  ok(r.status === 'success', 'si es otra persona que se llama igual, sí se puede'); await pedir('DOC_PERSONA_BAJA', PB, { id: TOCAYO.id, activo: 0 });

  const leer = (uid, tok) => pedir('DOC_ANALIZAR', tok, { uid }), idDe = uid => +sql(`SELECT id FROM doc_documentos WHERE uid='${uid}'`);
  const subir = async (tok, t, x = {}) => {
    const uid = 'subc-doc-' + String(++n).padStart(4, '0'), a = await pedir('DOC_SUBIR', tok, { uid, tipo_id: t.id, archivos: 1, ...(t.vigencia === 'D' ? { fecha: mas(-3) } : t.vigencia === 'V' ? { vence: mas(700) } : {}), ...x });
    if (a.status !== 'success') throw new Error('subir ' + t.nombre + ': ' + a.message);
    const fd = new FormData(); fd.append('action', 'DOC_ARCHIVO'); fd.append('uid', uid); fd.append('n', '1'); fd.append('archivo', new Blob([PDF, '% ' + uid], { type: 'application/pdf' }), 'doc.pdf');
    await fetch(LAL + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer ' + tok }, body: fd }); return uid;
  };
  const aprobar = async uid => { const x = await pedir('DOC_REVISAR', 'tok-admin', { id: idDe(uid), accion: 'aprobar', aunque: 1 }); if (x.status !== 'success') ok(false, 'aprobar: ' + x.message); };
  const mal = x => x.ia ? x.ia.veredicto + ': ' + x.ia.hallazgos.filter(h => h[0] !== 'bien').map(h => h[1]).join(' ') : JSON.stringify(x).slice(0, 200);
  const lee = (titular, personas, x = {}) => { g.respuesta = bien({ titular, fecha_documento: mas(-3), fecha_vencimiento: mas(700), personas: personas.map(p => ({ nombre: p, nss: '', curp: '' })), ...x }); };
  const mio = tok => pedir('DOC_MIO', tok, {}, 'GET'), per = (m, x) => m.personas.find(p => p.nombre.startsWith(x)), motivos = async (tok, x) => per(await mio(tok), x).acceso.motivos;
  // La caseta: lo que decide con su copia (la misma regla: api/Requisitos.php)
  const caseta = async codigo => ((await pedir('ACCESOS_PERSONA', 'tok-punto1', { id: codigo }, 'GET')).requisitos.estado || []).filter(x => x[0] === 'dc' && x[1] === 'critico').map(x => x[2]);
  const R1 = '00001', O1 = '00002';
  ok(sql("SELECT GROUP_CONCAT(codigo, '=', LEFT(nombre, 4) ORDER BY codigo) FROM personal") === '00001=RAMI,00002=OMAR,00003=LUCI,00004=RAMI', 'todos en la base del personal, con su número');

  // ── Lo suyo de cada quien y lo de la subcontratada: en regla. Lo de la principal: todavía no ──
  for (const [tok, p] of [[PA, RAMIRO], [PB, OMAR], [PB, LUCIA]]) await aprobar(await subir(tok, T.INE, { persona_id: p.id }));
  const DEB = ['OMAR ALEJANDRO SIFUENTES CARRANZA', 'OCHOA MIRELES LUCIA FERNANDA'];
  for (const t of [T.SUA, T['Carta responsiva'], T.REPSE]) { lee(SN, t === T.REPSE ? [] : DEB); const u = await subir(PB, t); r = await leer(u, PB); ok(r.ia.veredicto === 'bien', t.nombre + ' de la subcontratada: ' + mal(r)); await aprobar(u); }
  const DE_A = ['SUA', 'REPSE', 'CARTA RESPONSIVA'].map(x => 'FALTA: ' + x + ' (DE CONSTRUCTORA PEÑALTA DEMO)');
  ok((await motivos(PB, 'OMAR')).slice().sort().join('|') === DE_A.slice().sort().join('|'), 'con todo lo suyo en regla, a la gente de la subcontratada la detiene lo de la principal: ' + (await motivos(PB, 'OMAR')).join(' · '));
  ok((await caseta(O1)).slice().sort().join('|') === DE_A.slice().sort().join('|'), 'la caseta dice lo mismo: ' + (await caseta(O1)).join(' · '));
  r = await mio(PB);
  ok(r.subcontratacion.contrato.length === 1 && r.subcontratacion.contrato[0].nombre === PN && r.subcontratacion.contrato[0].falta.join() === 'SUA,REPSE,Carta responsiva' && !('correos' in r.subcontratacion.contrato[0]), 'su portal le dice quién la contrató y qué le falta a esa empresa (y nada más)');
  ok(!r.crudo.includes('RAMIRO ESTEBAN') || r.personas.every(p => p.nombre !== RAMIRO.nombre || !p.activo), 'no ve a la gente de la principal');

  // La principal se pone al corriente: la gente de la subcontratada entra sin que nadie haga nada más
  for (const t of [T.REPSE, T['Carta responsiva']]) { lee(PN, t === T.REPSE ? [] : ['Villarreal Duarte Ramiro Esteban']); const u = await subir(PA, t); await leer(u, PA); await aprobar(u); }
  ok((await caseta(O1)).join() === DE_A[0], 'con el REPSE y la carta de la principal aprobados, falta sólo su SUA');
  // El SUA de la principal trae a Ramiro y también a Lucía, que está registrada con la subcontratada: a la principal no le importa
  lee(PN, ['VILLARREAL$DUARTE$RAMIRO ESTEBAN', 'OCHOA MIRELES LUCIA FERNANDA']); let u = await subir(PA, T.SUA); r = await leer(u, PA);
  ok(r.ia.veredicto === 'bien' && r.personal.estan === 1 && r.personal.filas.length === 1, 'en el SUA de la principal sólo se busca a su gente: ' + mal(r)); const SUA_A = u; await aprobar(u);
  ok((await caseta(O1)).length === 0 && (await caseta(R1)).length === 0, 'las dos en regla: entra la gente de las dos');
  ok(per(await mio(PB), 'OMAR').acceso.entra !== false && (await motivos(PB, 'OMAR')).length === 0, 'y en el portal de la subcontratada también');

  // ── La discrepancia: Lucía está registrada con la subcontratada, pero la trae el SUA de la principal ──
  lee(SN, ['OMAR ALEJANDRO SIFUENTES CARRANZA']); u = await subir(PB, T.SUA); r = await leer(u, PB);
  const fL = r.personal.filas.find(f => f.nombre.startsWith('LUC'));
  ok(fL.e === 'no' && fL.otra === PN && /sí en el de «Constructora Peñalta Demo»/.test(fL.tx), 'no viene en el de su empresa, pero sí en el de la principal: «' + fL.tx + '»');
  ok(/viene en el de «Constructora Peñalta Demo, S\.A\. de C\.V\.»: regístrala con esa empresa/i.test(mal(r)), 'el hallazgo lo dice: ' + mal(r));
  let c = (await pedir('DOC_COLA', 'tok-admin', {}, 'GET')).cola.find(d => d.uid === u);
  ok(c.contrato === PN && c.personal.filas.some(f => f.otra === PN), 'AVBA lo ve al revisar, con quién la contrató');
  await aprobar(u);
  ok((await caseta('00003')).join() === 'FALTA: SU NOMBRE EN SUA' && (await caseta(O1)).length === 0 && (await caseta(R1)).length === 0, 'aprobado así, Lucía no entra; los demás sí');
  // Se arregla registrándola con la principal, que es la que la asegura
  await pedir('DOC_PERSONA_BAJA', PB, { id: LUCIA.id, activo: 0 }); const LU2 = await alta(PA, 'Lucía Fernanda Ochoa Mireles');
  ok(!(await motivos(PA, 'LUC')).some(x => /EN SUA/.test(x)) && (await motivos(PA, 'LUC')).includes('EN REVISIÓN: SU NOMBRE EN CARTA RESPONSIVA'), 'registrada con la principal, su SUA ya la trae (en la carta falta volver a buscarla: cuidado 73): ' + (await motivos(PA, 'LUC')).join(' · '));
  await pedir('DOC_PERSONA_BAJA', PA, { id: LU2.id, activo: 0 });

  // ── Un documento de la otra empresa no sirve: por el nombre o por el RFC ──
  lee(PN, [], {}); u = await subir(PB, T.REPSE); r = await leer(u, PB);
  ok(/^mal: Es de «Constructora Peñalta Demo, S\.A\. de C\.V\.»: aquí va el de «Andamios Cerro Alto Demo SA de CV»/.test(mal(r)), 'la subcontratada sube el REPSE de la principal: ' + mal(r));
  lee('', [], { rfc: 'CPD010203AB1' }); r = await pedir('DOC_ANALIZAR', 'tok-admin', { uid: u, otra: 1 }); ok(/^mal: Es de «Constructora Peñalta/.test(mal(r)), 'aunque sólo se lea el RFC');
  lee(SN, []); u = await subir(PA, T.REPSE); r = await leer(u, PA); ok(/^mal: Es de «Andamios Cerro Alto Demo SA de CV»/.test(mal(r)), 'y al revés: la principal sube el de la subcontratada');
  lee('Tuberías Ajenas Demo SA de CV', []); u = await subir(PA, T.REPSE); r = await leer(u, PA); ok(/^(mal|duda)/.test(r.ia.veredicto) && !/Es de «/.test(mal(r)), 'el de una empresa que no es de la cadena se dice como siempre: ' + mal(r));
  await pedir('DOC_REVISAR', 'tok-admin', { id: idDe(u), accion: 'rechazar', motivo: 'Es de otra empresa' });

  // ── A la principal no le afecta lo que le falte a la subcontratada; y sin la principal activa, la gente de la subcontratada no entra ──
  sql(`UPDATE doc_documentos SET vence = '${mas(-1)}' WHERE empresa_id = ${B} AND persona_id = 0 AND tipo_id = ${T.REPSE.id} AND estado = 'A'`); await pedir('DOC_EMPRESA_GUARDAR', 'tok-admin', { id: B, nombre: SN });
  ok((await caseta(O1)).join() === 'VENCIÓ: REPSE' || (await caseta(O1)).some(x => /REPSE/.test(x) && !/DE CONSTRUCTORA/.test(x)), 'se le vence el REPSE a la subcontratada: su gente no entra (' + (await caseta(O1)).join(' · ') + ')');
  ok((await caseta(R1)).length === 0, 'la de la principal sí');
  sql(`UPDATE doc_documentos SET vence = '${mas(700)}' WHERE empresa_id = ${B} AND persona_id = 0 AND tipo_id = ${T.REPSE.id} AND estado = 'A'`);
  ok((await de(B)).padre_id === A, 'guardar sus datos sin decir quién la contrató no la desliga');
  r = await pedir('DOC_EMPRESA_GUARDAR', 'tok-admin', { id: A, nombre: PN, rfc: 'CPD010203AB1', activo: 0 });
  ok(/ni el de las empresas que subcontrató/.test(r.message), 'desactivar a la principal avisa: «' + r.message + '»');
  ok((await caseta(O1)).join() === 'FALTA: QUE CONSTRUCTORA PEÑALTA DEMO, QUE LA CONTRATÓ, ESTÉ ACTIVA', 'su subcontratada tampoco entra: ' + (await caseta(O1)).join());
  r = await crear({ nombre: 'Pinturas Río Seco Demo', padre_id: A }); ok(r.status !== 'success' && /está desactivada/.test(r.message), 'y no se le pueden ligar otras: «' + r.message + '»');
  await pedir('DOC_EMPRESA_GUARDAR', 'tok-admin', { id: A, nombre: PN, rfc: 'CPD010203AB1', activo: 1 }); ok((await caseta(O1)).length === 0, 'activa otra vez, entran');
  // Con lo de la principal por vencerse, la subcontratada lo sabe desde la caseta el mismo día (la fecha viaja con la copia)
  const cop = Object.values((await pedir('PADRON_CAJA', 'tok-punto1', {}, 'GET')).personas).find(p => p[0] === O1)[3].dc.filter(d => /de Constructora/.test(d[0]));
  ok(cop.length === 3 && cop.every(d => d[1] === 'ok') && cop.find(d => /^SUA/.test(d[0]))[2] > hoy, 'la copia de la tableta trae los de la principal con su fecha: ' + JSON.stringify(cop));

  // ── La cadena: hasta 4 empresas, sin círculos ──
  const C = (await crear({ nombre: 'Pinturas Río Seco Demo', padre_id: B })).id, D = (await crear({ nombre: 'Aislantes Valle Verde Demo', padre_id: C })).id;
  ok(C > 0 && D > 0, 'la subcontratada también puede subcontratar'); r = await crear({ nombre: 'Quinta Empresa Demo', padre_id: D }); ok(/Hasta 4 empresas/.test(r.message), 'hasta 4 en la cadena: «' + r.message + '»');
  r = await crear({ id: A, nombre: PN, padre_id: D }); ok(/está subcontratada por ésta/.test(r.message), 'sin círculos: «' + r.message + '»');
  r = await crear({ id: A, nombre: PN, padre_id: A }); ok(/a sí misma/.test(r.message), 'ni ella misma'); r = await crear({ id: B, nombre: SN, padre_id: 99999 }); ok(/no existe/.test(r.message), 'ni una que no existe');
  r = await pedir('DOC_EMPRESA', 'tok-admin', { id: C }, 'GET');
  ok(r.subcontratacion.contrato.map(x => x.nombre).join('|') === SN + '|' + PN && r.subcontratacion.subs.length === 1 && r.subcontratacion.subs[0].falta.length === 3, 'su ficha: quién la contrató, quién contrató a ésa y a quién subcontrató, con lo que le falta a cada una');
  r = await crear({ id: C, nombre: 'Pinturas Río Seco Demo', padre_id: 0 }); ok(/Ya no está subcontratada/.test(r.message) && (await de(C)).contrato === '', 'y se puede desligar: «' + r.message + '»');

  // ── La principal registra a la que subcontrató, desde su portal ──
  smtp.vaciar(); r = await mio(PA); ok(r.subcontrata === true && r.subcontratacion.subs.length === 1 && !r.subcontratacion.contrato.length, 'su portal enseña a la que subcontrató');
  ok(!r.crudo.includes('OMAR ALEJANDRO'), 'con su avance, sin los nombres ni los papeles de su gente');
  const N = { empresa: 'Impermeables Loma Azul Demo SA de CV', correo: 'Contacto@LomaAzul-Demo.com' };
  r = await pedir('DOC_SUB_AGREGAR', PA, N); const L = r.empresa_id;
  ok(r.status === 'success' && r.enviado === true && !('clave' in r) && !('usuario' in r) && (await de(L)).padre_id === A, 'la registra: «' + r.message + '» (sin enseñarle la contraseña)');
  await esperar(200); let m = smtp.mensajes.filter(x => x.para.includes('contacto@lomaazul-demo.com'));
  ok(m.length === 1 && /Peñalta Demo, S\.A\. de C\.V\.<\/b> te subcontrató/.test(m[0].html) && /en tu propio SUA/.test(m[0].html) && /te subcontrató/.test(m[0].texto) && !/gemini|google|inteligencia artificial/i.test(m[0].html), 'le llega su acceso, con quién la subcontrató y que su gente va en su propio SUA');
  const cl = (/[a-hj-km-np-z2-9]{4}-[a-hj-km-np-z2-9]{4}-[a-hj-km-np-z2-9]{4}/.exec(m[0].texto) || [''])[0], us = sql(`SELECT u.usuario FROM usuarios u JOIN doc_cuentas c ON c.usuario_id = u.id WHERE c.empresa_id = ${L}`);
  const PL = await pedir('LOGIN', '', { usuario: us, password: cl }); ok(PL.status === 'success' && (await mio(PL.token)).subcontratacion.contrato[0].nombre === PN, 'y entra con eso a su propio portal');
  r = await pedir('DOC_SUB_AGREGAR', PA, { empresa: 'IMPERMEABLES LOMA AZUL DEMO', correo: 'x@demo.com' }); ok(/ya está en tu lista/.test(r.message), 'dos veces no: «' + r.message + '»');
  r = await pedir('DOC_SUB_AGREGAR', PA, { empresa: 'Aislantes Valle Verde Demo', correo: 'x@demo.com' }); ok(/pídele a AVBA que la ligue/.test(r.message) && (await de(D)).padre_id === C, 'una que ya está en la planta no la puede tomar: «' + r.message + '»');
  r = await pedir('DOC_SUB_AGREGAR', PA, { empresa: PN, correo: 'x@demo.com' }); ok(/Ésa es tu empresa/.test(r.message), 'ni ella misma');
  r = await pedir('DOC_SUB_AGREGAR', PA, { empresa: 'Cimbras del Sur Demo', correo: 'no es correo' }); ok(/correo válido/.test(r.message), 'pide un correo bien escrito');
  r = await pedir('DOC_SUB_AGREGAR', PA, { empresa: 'Cimbras del Sur Demo', correo: 'contacto@penalta-demo.com' }); ok(r.codigo === 'MI_CORREO' && sql("SELECT COUNT(*) FROM doc_empresas WHERE nombre LIKE 'Cimbras%'") === '0', 'con su propio correo pregunta antes: «' + r.message + '»');
  r = await pedir('DOC_SUB_AGREGAR', PA, { empresa: 'Cimbras del Sur Demo', correo: 'contacto@penalta-demo.com', aunque: 1 }); ok(r.status === 'success', 'y si dice que sí, la registra: ella sube los documentos de las dos');
  // Una empresa no puede cambiar quién la contrató ni tocar a otras
  await pedir('DOC_MI_EMPRESA', PB, { rfc: 'ACA040506CD2', correos: 'contacto@cerroalto-demo.com', padre_id: 0 }); ok((await de(B)).padre_id === A, 'una empresa no puede quitarse a quien la contrató');
  for (const [tok, q] of [['tok-punto1', 'el guardia'], ['tok-cliente', 'el cliente'], ['tok-medico', 'el servicio médico'], ['', 'sin sesión']]) { r = await pedir('DOC_SUB_AGREGAR', tok, N); ok(r.http === 403 || r.http === 401, q + ' no registra subcontratadas (' + r.http + ')'); }
  ok((await pedir('DOC_SUB_AGREGAR', 'tok-planta', N)).http === 403, 'el administrador de la planta tampoco: usa «Empresas» o «Invitaciones» (403)'); r = await pedir('DOC_SUB_AGREGAR', 'tok-admin', N); ok(r.status === 'error' && /en su portal/.test(r.message), 'a Administración se le dice dónde: «' + r.message + '»'); ok((await pedir('DOC_SUB_AGREGAR', PA, N, 'GET')).http === 405, 'sólo por POST');
  r = await pedir('DOC_EMPRESA', PA, { id: B }, 'GET'); ok(r.http === 403, 'la principal no abre la ficha de la subcontratada (403)');
  r = await pedir('DOC_SUBIR', PA, { uid: 'subc-ajeno-1', tipo_id: T.SUA.id, empresa_id: B, archivos: 1, fecha: mas(-3) }); ok(r.status !== 'success' || +sql("SELECT empresa_id FROM doc_documentos WHERE uid='subc-ajeno-1'") === A, 'ni sube a nombre de ella');
  // El tope por día
  sql(`INSERT INTO doc_empresas (nombre, clave, activo, padre_id, creado, creado_por) VALUES ${Array.from({ length: 8 }, (_, i) => `('Relleno ${i} Demo', 'RELLENO${i}', 1, ${A}, NOW(), 'x')`).join(',')}`);
  r = await pedir('DOC_SUB_AGREGAR', PA, { empresa: 'Una Más Demo', correo: 'mas@demo.com' }); ok(/Hoy ya registraste 10/.test(r.message), 'hasta 10 al día: «' + r.message + '»');

  // ── Desde «Invitaciones»: a una nueva o a una que ya está ──
  smtp.vaciar(); r = await pedir('DOC_INVITAR', 'tok-planta', { correo: 'hola@montedemo.com', empresa: 'Estructuras Monte Demo', padre_id: B });
  ok(r.status === 'success' && (await de(r.empresa_id)).padre_id === B, 'la invitación dice quién la subcontrató'); await esperar(200); m = smtp.mensajes.filter(x => x.para.includes('hola@montedemo.com'));
  ok(m.length === 1 && /como empresa subcontratada por <b>Andamios Cerro Alto Demo SA de CV<\/b>/.test(m[0].html), 'y su correo también');
  const X = r.empresa_id; r = await pedir('DOC_INVITACIONES', 'tok-planta', {}, 'GET'); ok(r.invitaciones.find(i => i.registrada && i.registrada.contrato === SN), 'la lista de invitaciones lo enseña');
  r = await pedir('DOC_INVITAR', 'tok-planta', { correo: 'hola@montedemo.com', empresa_id: X, aunque: 1 }); ok(r.status === 'success' && (await de(X)).padre_id === B, 'mandarla otra vez no la desliga');
  r = await pedir('DOC_INVITAR', 'tok-planta', { correo: 'hola@montedemo.com', empresa_id: X, aunque: 1, padre_id: 99999 }); ok(r.status !== 'success' && /no existe/.test(r.message), 'ni se liga a una que no existe');

  // ── Desligada: sólo lo suyo ──
  sql(`UPDATE doc_documentos SET vence = '${mas(-1)}' WHERE uid = '${SUA_A}'`); await pedir('DOC_EMPRESA_GUARDAR', 'tok-admin', { id: A, nombre: PN, rfc: 'CPD010203AB1' });
  ok((await caseta(O1)).join() === 'VENCIÓ: SUA (DE CONSTRUCTORA PEÑALTA DEMO)' || (await caseta(O1)).some(x => /SUA \(DE CONSTRUCTORA/.test(x)), 'se le vence el SUA a la principal: detiene a la gente de las dos (' + (await caseta(O1)).join() + ')'); ok((await caseta(R1)).some(x => /SUA/.test(x)), 'también a la suya');
  r = await crear({ id: B, nombre: SN, padre_id: 0 }); ok((await caseta(O1)).length === 0, 'si ya no está subcontratada, sólo cuenta lo suyo');
} catch (e) { fallas++; console.log('FALLA la prueba se detuvo: ' + (e.stack || e.message)); }
finally { fs.writeFileSync(CONFIG, orig); fs.rmSync(CONFIG_GESTION, { force: true }); await g.cerrar(); await smtp.cerrar(); try { root('DROP DATABASE IF EXISTS ca_prueba_gestion'); } catch (e) {} }
console.log(fallas ? `${fallas} FALLAS` : 'Subcontratadas: todo pasó');
process.exit(fallas ? 1 : 0);
