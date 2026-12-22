// TMZ: entrar con un documento oficial (INE, licencia o pasaporte) y el QR de respaldo — las reglas y el servidor (cuidado 53).
// Pedido del usuario: «Y si en TMZ validamos la entrada con documentos oficiales el principal es ine o licencia, de ahí pasaporte, con eso
// evitamos generar qr».
//  1) js/documento/mrz.js: los renglones con sus números de control y las confusiones de la cámara, la huella, qué código sirve y a quién
//     reconoce la base por su nombre.  2) api/DocumentoOficial.php: quién liga, un documento de una persona, pasarlo, quitarlo, lo que viaja
//     a las tabletas, cambiar el ID, borrar, la baja y el registro nuevo.  3) ATC y CDU no lo tienen.
// Con las TRES plantas (PLANTAS_TMZ=1 bash tests/referencia/plantas.sh). Personas y documentos inventados.
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import crypto from 'node:crypto';
const require = createRequire(import.meta.url);
const D = require('../../../js/documento/mrz.js'), M = require('../documentos_muestra.js');
const B = 'http://localhost:8796/', TMZ = B + 'controlaccesos-tmz/', CDU = B + 'controlaccesos-cdu/', ATC = B + 'controlaccesos/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = (q, base = 'ca_prueba_tmz') => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const pide = async (planta, accion, tok, payload = {}, get = false) => {
  const r = get ? await fetch(planta + 'api/index.php?' + new URLSearchParams({ action: accion, ...payload }), { headers: { Authorization: 'Bearer ' + tok } })
    : await fetch(planta + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) });
  const j = await r.json(); j.http = r.status; return j;
};
const sha = s => crypto.createHash('sha256').update(s).digest('hex');

// ══ 1) Las reglas ══
const RAM = { apellidos: 'VILLARREAL DUARTE', nombres: 'RAMIRO ESTEBAN', nac: '870315', cic: '123456789' };
const ine = D.leer(M.renglonesIne(RAM).join('\n')), pas = D.leer(M.renglonesPasaporte({ ...RAM, numero: 'G12345678' }).join('\n'));
ok(ine.ok && ine.tipo === 'INE' && ine.numero === '1234567897' && ine.apellidos === 'VILLARREAL DUARTE' && ine.nombres === 'RAMIRO ESTE' && ine.cortado, 'la INE: su número, su fecha y su nombre (cortado a 30 letras)');
ok(pas.ok && pas.tipo === 'PASAPORTE' && pas.numero === 'G12345678' && pas.nombres === 'RAMIRO ESTEBAN' && !pas.cortado, 'el pasaporte');
const l = M.renglonesIne(RAM);
const conf = D.leer([l[0].replace('IDMEX12345', 'I0MEXI2E4S'), l[1].replace('87031', 'B7O3I'), l[2]].join('\n'));
ok(conf && conf.ok && conf.numero === ine.numero && conf.nac === '870315', 'con las letras que la cámara confunde (O por 0, S por 5, I por 1, B por 8)');
ok(D.leer(['B' + l[0] + 'B', 'I' + l[1], l[2] + 'I'].join('\n')).ok, 'con la orilla de la credencial leída como una letra de más');
let falsos = 0;
for (let i = 0; i < 3000; i++) { const x = l[0].split(''); const k = 5 + (i % 10); x[k] = String((+x[k] + 1 + (i % 8)) % 10); const r = D.leer([x.join(''), l[1], l[2]].join('\n')); if (r && r.ok && r.numero !== ine.numero) falsos++; }
ok(falsos === 0, 'un número mal leído no cuadra con sus números de control');
ok(D.leer('HOLA MUNDO\nESTO NO ES UN DOCUMENTO OFICIAL\nNI SE PARECE A UNO DE ELLOS') === null, 'un texto cualquiera no es un documento');
ok(['', 'abc', 'ñandú 123', 'x'.repeat(300)].every(s => D.sha256(s) === sha(s)), 'la huella es SHA-256 (la misma cuenta que el servidor)');
const c = t => D.deCodigo(t);
ok(c('https://listanominal.ine.mx/scpln/1234567').motivo === 'ine' && c('https://qr.ine.mx/').motivo === 'ine' && c('https://www.gobierno.ejemplo/licencias').motivo === 'pagina' && c('LICENCIA DE CONDUCIR').motivo && c('LICENCIA 2025').motivo === 'texto' && c('LICENCIA DE CONDUCIR DEL ESTADO DE SAN LUIS POTOSI').motivo && c('https://licencias.ejemplo.mx/validar/licenciaconducir2025').motivo && c('https://wa.me/524811234567').motivo && c('WIFI:S:OFICINA;P:12345678;;').motivo && c('https://licencias.ejemplo.mx/app?v=20251201').motivo === 'pagina' && c('AB12').motivo,
   'no sirven: los códigos de la INE que llevan a su página, una dirección igual para todos, un texto sin número');
ok(c('https://licencias.ejemplo.mx/v/9f8a7b6c5d4e3f2a1b').clave && c('https://licencias.ejemplo.mx/validar?folio=0012345678').clave && c('LIC-SLP 00123456 A').clave, 'sí sirven: los que traen algo propio de cada licencia');

const base = o => Object.fromEntries(Object.entries(o).map(([k, n]) => [k, ['TMZ-000' + k, n, 'EMPRESA']]));
const doc = (ap, no, x = {}) => ({ apellidos: ap, nombres: no, cortado: false, nac: '870315', ...x });
const q = (o, d, op) => D.quien(base(o), d, op);
ok(q({ 1: 'Ramiro Esteban Villarreal Duarte', 2: 'LUCIA OCHOA MIRELES' }, ine).codigo === 'TMZ-0001', 'por su nombre, aunque el renglón venga cortado y la base lo tenga en minúsculas');
ok(q({ 1: 'VILLARREAL DUARTE RAMIRO ESTEBAN' }, ine).codigo === 'TMZ-0001' && q({ 1: 'Norma Isela Treviño De la Garza' }, doc('TREVINO DE LA GARZA', 'NORMA ISELA')).codigo === 'TMZ-0001', 'con los apellidos antes, con «de la» y con ñ');
let r = q({ 1: 'RAMIRO VILLARREAL' }, doc('VILLARREAL DUARTE', 'RAMIRO ESTEBAN'));
ok(!r.codigo && r.candidatos.length === 1, 'sin su segundo nombre ni apellido: no se decide solo, se propone');
ok(q({ 1: 'RAMIRO VILLARREAL' }, doc('VILLARREAL DUARTE', 'RAMIRO ESTEBAN'), { nac: () => true }).codigo === 'TMZ-0001', '…salvo que su CURP registrada diga la misma fecha de nacimiento');
r = q({ 1: 'MARIA PEREZ LOPEZ' }, doc('PEREZ LOPEZ', 'MARIO'), { nac: () => true });
ok(!r.codigo && r.candidatos.length === 1, 'una letra distinta (gemelos: MARIO y MARIA) nunca se decide sola, ni con la misma fecha');
r = q({ 1: 'JUAN PEREZ LOPEZ', 2: 'JUAN PEREZ LOPEZ' }, doc('PEREZ LOPEZ', 'JUAN'));
ok(!r.codigo && r.candidatos.length === 2, 'dos personas con el mismo nombre: no se adivina');
ok(q({ 1: 'JUAN PEREZ LOPEZ', 2: 'JUAN PEREZ LOPEZ' }, doc('PEREZ LOPEZ', 'JUAN'), { nac: k => k === '2' }).codigo === 'TMZ-0002', '…con la fecha de nacimiento de su CURP, sí');
r = q({ 1: 'JUAN PEREZ LOPEZ' }, doc('PEREZ LOPEZ', 'JUAN'), { nac: () => false });
ok(!r.codigo && r.candidatos[0].nac === false, 'el mismo nombre con OTRA fecha de nacimiento: no es ella; se avisa');
const cort = (a, n) => ({ ...doc(a, n), cortado: true }), nadie = (o, d) => { const z = q(o, d); return !z.codigo && z.candidatos.length === 1; };
ok(!q({ 1: 'CESAR LUIS VILLARREAL MONTEMAYOR' }, cort('VILLARREAL MONTEMAYOR', 'CESAR E')).codigo && nadie({ 1: 'CESAR EDUARDO VILLARREAL MONTEMAYOR' }, cort('VILLARREAL MONTEMAYOR', 'CESAR E')) && nadie({ 1: 'JOSE ANTONIO LOPEZ PEREZ' }, cort('LOPEZ PEREZ', 'JOSE A')) &&
  nadie({ 1: 'JUAN MANUEL LOPEZ PEREZ' }, cort('LOPEZ PEREZ', 'JUAN M')) && nadie({ 1: 'J. CARLOS LOPEZ PEREZ' }, doc('LOPEZ PEREZ', 'JOSE CARLOS')) && nadie({ 1: 'MARIA DE LOS ANGELES LOPEZ PEREZ' }, cort('LOPEZ PEREZ', 'MARIA DE')),
  'el renglón cortado («CESAR E») o una inicial no deciden solos: puede ser su hermano; se propone y el guardia confirma');
const fco = D.leer(M.renglonesIne({ apellidos: 'HERNANDEZ MARTINEZ', nombres: 'FRANCISCO JAVIER', nac: '870315', cic: '204816357' }).join('\n'));
ok(!fco.cortado && fco.justo && nadie({ 1: 'FRANCISCO JAVIER HERNANDEZ MARTINEZ' }, fco) && q({ 1: 'FRANCISCO HERNANDEZ MARTINEZ' }, fco).codigo === 'TMZ-0001', 'el renglón que se llena justo al terminar una palabra también se propone');
ok(q({ 1: 'JUAN MANUEL LOPEZ PEREZ' }, cort('LOPEZ PEREZ', 'JUAN M'), { nac: () => true }).codigo === 'TMZ-0001' && q({ 1: 'RAMIRO ESTEBAN VILLARREAL DUARTE' }, cort('VILLARREAL DUARTE', 'RAMIRO ESTE')).codigo === 'TMZ-0001' && !q({ 1: 'JUAN PEREZ LOPEZ' }, doc('PEREZ LOPEZ', 'JUAN'), { no: () => true }).codigo,
  '…con su fecha de nacimiento, o con 4 letras o más de su segundo nombre, sí; y nunca a quien el guardia se lo quitó');
ok(!q({ 1: 'JUAN LOPEZ PEREZ' }, doc('PEREZ LOPEZ', 'JUAN')).codigo && !q({ 1: 'JUAN PEREZ GOMEZ' }, doc('PEREZ LOPEZ', 'JUAN')).candidatos.length, 'los apellidos al revés no se deciden solos; otro apellido no es ella');

// ══ 2) El servidor ══
const alta = async n => { const x = await pide(TMZ, 'PADRON_GUARDAR', 'tok-admin', { codigo: '', nombre: n, empresa: 'MONTAJES DEL GOLFO', cargo: 'AYUDANTE' }); if (x.status !== 'success') ok(false, JSON.stringify(x)); return sql(`SELECT codigo FROM personal WHERE nombre='${n}'`); };
const A = await alta('RAMIRO ESTEBAN VILLARREAL DUARTE'), N = await alta('LUCIA FERNANDA OCHOA MIRELES');
const reglas = await pide(TMZ, 'ACCESOS_TARJETA_REGLAS', 'tok-punto1', {}, true);
ok(reglas.reglas.documentoOficial === true, 'la regla de TMZ llega a la tableta');
const caja = v => pide(TMZ, 'ACCESOS_ALERTAS_16H', 'tok-punto1', { docof_v: v }, true);
let t = await caja('');
const sal = t.docof && t.docof.sal;
ok(/^[0-9a-f]{32}$/.test(sal) && !Object.keys(t.docof.ligas).length, 'la primera consulta de cada minuto trae la sal de la planta, sin ligas');
ok((await caja(t.docof_v)).docof_sin_cambios === true && !('docof_v' in (await pide(TMZ, 'ACCESOS_ALERTAS_16H', 'tok-punto1', {}, true))), 'sin cambios, no viaja nada (y a quien no lo pide, nada)');
const hIne = D.huella(D.claveMrz(ine), sal), hLic = D.huella(c('https://licencias.ejemplo.mx/validar?folio=0012345678').clave, sal);
const mil = k => { let h = sha(k); for (let i = 1; i < 1000; i++) h = sha(h); return h.slice(0, 24); };
ok(hIne === mil(sal + '|M:INE:MEX:1234567897:' + ine.nac + ':' + ine.vence), 'la huella: el número y sus fechas con la sal, mil vueltas, 24 letras');
let x = await pide(TMZ, 'DOCOF_LIGAR', 'tok-punto1', { ligas: [{ h: hIne, tipo: 'INE', codigo: A, via: 'nombre' }] });
ok(x.status === 'success' && x.ligadas === 1, 'la tableta liga la INE a su persona: ' + x.message);
x = await pide(TMZ, 'DOCOF_LIGAR', 'tok-punto1', { ligas: [{ h: hIne, tipo: 'INE', codigo: A, via: 'nombre' }] });
ok(x.status === 'success' && x.ligadas === 0 && sql('SELECT COUNT(*) FROM personal_documentos') === '1', 'mandarla otra vez no la repite');
x = await pide(TMZ, 'DOCOF_LIGAR', 'tok-punto2', { ligas: [{ h: hIne, tipo: 'INE', codigo: N, via: 'nombre' }] });
ok(x.status === 'error' && x.codigo === 'OTRA' && x.res[0].de === A, 'un documento es de una sola persona: ' + x.message);
x = await pide(TMZ, 'DOCOF_LIGAR', 'tok-punto2', { ligas: [{ h: hIne, tipo: 'INE', codigo: N, via: 'nombre', mover: 1 }] });
ok(x.status === 'error', 'y el sistema solo no lo pasa a otra');
t = await caja('');
ok(t.docof.ligas[hIne] === A && Object.keys(t.docof.ligas).length === 1 && !JSON.stringify(t.docof).includes('1234567897'), 'las tabletas lo saben (sólo la huella; el número no aparece)');
ok(!sql("SELECT GROUP_CONCAT(CONCAT_WS('|', huella, clave, codigo, tipo, via, usuario, usuario_nombre)) FROM personal_documentos").includes('123456789') , 'en la base de datos no queda el número');
ok((await pide(TMZ, 'DOCOF_BUSCAR', 'tok-punto2', { h: hIne })).codigo === A && (await pide(TMZ, 'DOCOF_BUSCAR', 'tok-punto2', { h: hLic })).codigo === '', 'otra tableta pregunta de quién es');
x = await pide(TMZ, 'DOCOF_LIGAR', 'tok-punto1', { h: hLic, tipo: 'LICENCIA', codigo: N, via: 'guardia' });
ok(x.status === 'success' && /licencia/.test(x.message), 'el guardia liga una licencia: ' + x.message);
x = await pide(TMZ, 'DOCOF_LIGAR', 'tok-punto1', { h: hLic, tipo: 'LICENCIA', codigo: A, via: 'guardia' });
ok(x.codigo === 'OTRA' && x.res[0].pasar === false, 'si ya era de alguien, lo dice: ' + x.message);
x = await pide(TMZ, 'DOCOF_LIGAR', 'tok-punto1', { h: hLic, tipo: 'LICENCIA', codigo: A, via: 'guardia', mover: 1 });
ok(x.codigo === 'OTRA', 'un código no dice el nombre: no se pasa a otra persona sin quitárselo antes');
await pide(TMZ, 'DOCOF_QUITAR', 'tok-punto1', { id: +sql(`SELECT id FROM personal_documentos WHERE huella='${hLic}' AND vigente=1`) });
x = await pide(TMZ, 'DOCOF_LIGAR', 'tok-punto1', { h: hLic, tipo: 'LICENCIA', codigo: A, via: 'guardia' });
ok(x.status === 'success' && sql(`SELECT GROUP_CONCAT(CONCAT(codigo, ':', IFNULL(vigente, 'no')) ORDER BY id) FROM personal_documentos WHERE huella='${hLic}'`) === `${N}:no,${A}:1`, 'al quitárselo, sí; lo de antes queda en el historial');
const hIne2 = D.huella('M:INE:MEX:7777777777:900101:331231', sal);
await pide(TMZ, 'DOCOF_LIGAR', 'tok-punto1', { h: hIne2, tipo: 'INE', codigo: N, via: 'guardia' });
x = await pide(TMZ, 'DOCOF_LIGAR', 'tok-punto1', { h: hIne2, tipo: 'INE', codigo: A, via: 'guardia' });
const y1 = await pide(TMZ, 'DOCOF_LIGAR', 'tok-punto1', { h: hIne2, tipo: 'INE', codigo: A, via: 'guardia', mover: 1 });
ok(x.codigo === 'OTRA' && x.res[0].pasar === true && y1.status === 'success', 'una INE sí se pasa, si el guardia lo confirma');
await pide(TMZ, 'DOCOF_QUITAR', 'tok-punto1', { id: +sql(`SELECT id FROM personal_documentos WHERE huella='${hIne2}' AND vigente=1`) });
x = await pide(TMZ, 'DOCOF_LIGAR', 'tok-punto1', { h: hIne2, tipo: 'INE', codigo: A, via: 'nombre' });
ok(x.codigo === 'QUITADA' && (await caja('')).docof.no[hIne2].join() === String(+A), 'lo que quitó el guardia no se vuelve a ligar solo (las tabletas lo saben)');
x = await pide(TMZ, 'DOCOF_LIGAR', 'tok-punto1', { h: hIne2, tipo: 'INE', codigo: A, via: 'guardia' });
ok(x.status === 'success' && !(await caja('')).docof.no[hIne2], 'sólo si él dice que sí es suyo');
await pide(TMZ, 'DOCOF_QUITAR', 'tok-punto1', { id: +sql(`SELECT id FROM personal_documentos WHERE huella='${hIne2}' AND vigente=1`) });
const per = await pide(TMZ, 'ACCESOS_PERSONA', 'tok-punto1', { id: A }, true);
ok(per.documentos_oficiales.length === 2 && per.documentos_oficiales[0].nombre === 'INE' && per.documentos_oficiales[0].via === 'nombre' && per.documentos_oficiales[1].por, '«Buscar persona» dice con qué documentos entra y quién los ligó');
for (const [mal, que] of [[{ h: 'zz', codigo: A }, 'una huella mal'], [{ h: hIne.replace(/^./, 'f'), codigo: '39999' }, 'alguien que no está en la base'], [{}, 'nada']])
  ok((await pide(TMZ, 'DOCOF_LIGAR', 'tok-punto1', mal)).status === 'error', 'no se liga con ' + que);
ok((await pide(TMZ, 'DOCOF_LIGAR', 'tok-punto1', { h: hIne, codigo: A }, true)).http === 405, 'ligar va por POST');
for (const [tok, que] of [['tok-cliente', 'el cliente'], ['tok-medico', 'el servicio médico'], ['tok-auxiliar', 'el auxiliar']]) {
  const z = await pide(TMZ, 'DOCOF_LIGAR', tok, { h: hIne, codigo: A });
  ok(z.status === 'error' && [401, 403].includes(z.http), que + ' no liga documentos (' + z.http + ')');
}
// Cambiar el ID, quitar y borrar
const idA = sql(`SELECT id FROM personal WHERE codigo='${A}'`);
x = await pide(TMZ, 'PADRON_GUARDAR', 'tok-admin', { id: +idA, codigo: '30077', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'MONTAJES DEL GOLFO', cargo: 'AYUDANTE' });
const v1 = t.docof_v; t = await caja(v1);
ok(x.status === 'success' && t.docof && t.docof.ligas[hIne] === '30077' && t.docof.ligas[hLic] === '30077', 'si le cambian el ID, sus documentos van con ella y las tabletas se enteran');
const idLic = (await pide(TMZ, 'ACCESOS_PERSONA', 'tok-punto1', { id: '30077' }, true)).documentos_oficiales.find(z => z.tipo === 'LICENCIA').id;
x = await pide(TMZ, 'DOCOF_QUITAR', 'tok-punto1', { id: idLic });
ok(x.status === 'success' && x.h === hLic && !(hLic in (await caja('')).docof.ligas) && sql(`SELECT quitado_por <> '' FROM personal_documentos WHERE id=${idLic}`) === '1', 'el guardia quita uno: deja de abrir y queda quién lo quitó');
// Un código que ya fue de dos personas no dice de quién es
x = await pide(TMZ, 'DOCOF_LIGAR', 'tok-punto1', { h: hLic, tipo: 'LICENCIA', codigo: N, via: 'guardia', cod: 1 });
ok(x.status === 'error' && /personas distintas/.test(x.message), 'el código que ya se ligó a dos personas ya no se liga: ' + x.message);
// A su ID le ponen el nombre de otra persona: su INE deja de abrir; una corrección del nombre, no
const nombre = n => pide(TMZ, 'PADRON_GUARDAR', 'tok-admin', { id: +idA, codigo: '30077', nombre: n, empresa: 'MONTAJES DEL GOLFO', cargo: 'AYUDANTE' });
await nombre('RAMIRO ESTEBAN VILLAREAL DUARTE');
ok((await caja('')).docof.ligas[hIne] === '30077', 'corregirle el nombre no le quita su INE');
await nombre('GUSTAVO ADOLFO PINEDA ROCHA');
ok(!(await caja('')).docof.ligas[hIne] && (await pide(TMZ, 'DOCOF_BUSCAR', 'tok-punto1', { h: hIne })).codigo === '', 'con el nombre de OTRA persona en ese ID, la INE de antes ya no abre');
await nombre('RAMIRO ESTEBAN VILLARREAL DUARTE');
await pide(TMZ, 'PADRON_ELIMINAR', 'tok-admin', { id: +idA });
ok(!Object.keys((await caja('')).docof.ligas).length, 'si sale de la base, su documento ya no abre');

// El control documental: la marca de su fecha de nacimiento, la baja y el registro nuevo en otra empresa
await pide(TMZ, 'DOC_TIPOS_TIPICOS', 'tok-admin', {});
const e1 = (await pide(TMZ, 'DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'Andamios Uno de Prueba' })).empresa, e2 = (await pide(TMZ, 'DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'Soldaduras Dos de Prueba' })).empresa;
const ID1 = (e1 && e1.id) || +sql("SELECT id FROM doc_empresas WHERE nombre LIKE 'Andamios Uno%'"), ID2 = (e2 && e2.id) || +sql("SELECT id FROM doc_empresas WHERE nombre LIKE 'Soldaduras Dos%'");
const curpBase = 'MESJ900101HSPRFL0';
const dv = s => { const T = '0123456789ABCDEFGHIJKLMNÑOPQRSTUVWXYZ'; let n = 0; [...s].forEach((k, i) => { n += T.indexOf(k) * (18 - i); }); return String((10 - n % 10) % 10); };
const p1 = (await pide(TMZ, 'DOC_PERSONA_GUARDAR', 'tok-admin', { empresa_id: ID1, nombre: 'Julián Mercado Sifuentes', puesto: 'Andamiero', curp: curpBase + dv(curpBase) }));
ok(p1.status === 'success' && p1.persona.carnet === 'TMZ-0001', 'una persona del control documental con su CURP: ' + (p1.message || ''));
t = await caja('');
ok(t.docof.nac['1'] === sha(sal + '|N:1:900101').slice(0, 2) && !JSON.stringify(t.docof).includes('900101'), 'viaja una marca de su fecha de nacimiento, no la fecha');
const hJ = D.huella('M:INE:MEX:5555555555:900101:331231', sal);
await pide(TMZ, 'DOCOF_LIGAR', 'tok-punto1', { h: hJ, tipo: 'INE', codigo: '1', via: 'nombre' });
x = await pide(TMZ, 'DOC_PERSONA_BAJA', 'tok-admin', { id: p1.persona.id });
const p2 = await pide(TMZ, 'DOC_PERSONA_GUARDAR', 'tok-admin', { empresa_id: ID2, nombre: 'Julián Mercado Sifuentes', puesto: 'Soldador', aunque: 1 });
ok(x.status === 'success' && p2.status === 'success', 'la dan de baja y otra empresa la registra: ' + p2.persona.carnet);
ok((await pide(TMZ, 'DOCOF_BUSCAR', 'tok-punto1', { h: hJ })).libre === true, 'su INE queda libre');
x = await pide(TMZ, 'DOCOF_LIGAR', 'tok-punto1', { h: hJ, tipo: 'INE', codigo: '2', via: 'nombre' });
ok(x.status === 'success' && sql(`SELECT codigo FROM personal_documentos WHERE huella='${hJ}' AND vigente=1`).endsWith('2'), 'y pasa sola a su registro nuevo');

// ══ 3) ATC y CDU ══
for (const [pl, que, bd] of [[ATC, 'ATC', 'ca_prueba'], [CDU, 'CDU', 'ca_prueba_cdu']]) {
  const z = await pide(pl, 'DOCOF_LIGAR', 'tok-punto1', { h: hJ, codigo: '1' }), y = await pide(pl, 'ACCESOS_ALERTAS_16H', 'tok-punto1', { docof_v: '' }, true), g = await pide(pl, 'ACCESOS_TARJETA_REGLAS', 'tok-punto1', {}, true);
  ok(z.status === 'error' && /no se entra con documentos/.test(z.message) && !('docof_v' in y) && !g.reglas.documentoOficial && sql("SHOW TABLES LIKE 'personal_documentos'", bd) === '', que + ' no lo tiene (ni su tabla)');
}
console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO BIEN');
process.exit(fallas ? 1 : 0);
