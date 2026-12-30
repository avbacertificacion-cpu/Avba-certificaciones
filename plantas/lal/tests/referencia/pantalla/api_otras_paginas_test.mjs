// LAS PÁGINAS SUELTAS DE LA LAGUNA, en el servidor (cómo se ven: otras_paginas_pantalla_test.js). Lo que salió al revisarlas el 29/12/2026:
//  1) el supervisor ve la constancia DC-3 que se aprobó en Control documental (cuidado 21)  2) el servicio médico entiende «LAL-0001», como viene en el
//  carnet  3) la sesión va en el encabezado: con el enlace de un comprobante no se entra a la API  4) al omitir un día se avisa que tampoco cuenta en la
//  nómina  5) a quien se dio de baja y a la gente de una empresa desactivada no se le imprime carnet ni QR  6) aquí no hay auxiliar ni SharePoint: nadie
//  carga un Excel de personal (cuidado 61). Contra la planta LAL (plantas.sh). Empresas, personas y documentos inventados.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import listas from './lista_tipica.js';
const { listaTipica } = listas;

const LAL = 'http://localhost:8796/controlaccesos-lal/', API = LAL + 'api/index.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_lal -e "${q}"`).toString().trim();
const leer = async r => { const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch (e) {} return Object.assign(j, { http: r.status, crudo: t }); };
const post = async (a, tok, payload = {}) => leer(await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: a, payload }) }));
const get = async (a, tok, q = {}) => leer(await fetch(API + '?' + new URLSearchParams({ ...q, action: a }), { headers: { Authorization: 'Bearer ' + tok } }));
const dia = (f, n) => new Date(Date.parse(f + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' }), ayer = dia(hoy, -1);
let n = 0;
/** Sube un documento (de la empresa o de una persona) y, si se pide, lo aprueba. Su renglón en la base */
async function subir(tipo, datos, aprobar = true) {
  const uid = 'op-doc-' + String(++n).padStart(6, '0'), t = sql(`SELECT id FROM doc_tipos WHERE nombre = '${tipo}'`);
  const r = await post('DOC_SUBIR', 'tok-admin', { uid, tipo_id: +t, archivos: 1, ...datos });
  if (r.status !== 'success') ok(false, 'subir ' + tipo + ': ' + r.message);
  const fd = new FormData(); fd.append('action', 'DOC_ARCHIVO'); fd.append('uid', uid); fd.append('n', '1');
  fd.append('archivo', new Blob([Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n')], { type: 'application/pdf' }), 'doc.pdf');
  await fetch(API, { method: 'POST', headers: { Authorization: 'Bearer tok-admin' }, body: fd });
  const id = +sql(`SELECT id FROM doc_documentos WHERE uid = '${uid}'`);
  if (aprobar) { const a = await post('DOC_REVISAR', 'tok-admin', { id, accion: 'aprobar', ...(datos.fecha ? { fecha: datos.fecha } : {}) }); if (a.status !== 'success') ok(false, 'aprobar ' + tipo + ': ' + a.message); }
  return id;
}

await listaTipica(LAL);
const empresa = async (nombre, usuario) => { await post('DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre, usuario, password: 'proveedor-123' }); return +sql('SELECT MAX(id) FROM doc_empresas'); };
const E1 = await empresa('Constructora Peñalta Demo', 'penalta.prueba'), E2 = await empresa('Pinturas Río Seco Demo', 'rioseco.prueba');
const OBRA = { puesto: 'SOLDADOR', actividades: ['Trabajos en altura', 'Espacios confinados', 'Izaje y maniobras'] };
const alta = async (empresa_id, nombre) => (await post('DOC_PERSONA_GUARDAR', 'tok-admin', { empresa_id, nombre, ...OBRA })).persona;
const R = await alta(E1, 'Ramiro Esteban Villarreal Duarte'), H = await alta(E1, 'Hugo Abel Ibarra Cantu'), A = await alta(E1, 'Ana Laura Quiroz Peña'), G = await alta(E2, 'Rogelio Antonio Saldivar Treviño');
ok([R, H, A, G].map(x => x.carnet).join() === 'LAL-0001,LAL-0002,LAL-0003,LAL-0004', 'preparado: tres personas de una empresa y una de otra');
const AV = (await post('BASE_EMPRESA_GUARDAR', 'tok-planta', { nombre: 'AVBA INSPECCIONES', correos: 'avba@prueba-demo.com' })).clave;
const elsa = (await post('BASE_PERSONA_GUARDAR', 'tok-planta', { nombre: 'ELSA MARINA OCHOA TREJO', empresa: AV, area: 'AREAS OPERATIVAS', apto: 'SI' })).id;

// ══ 1) El supervisor: la constancia DC-3 aprobada ══
let r = await get('CURSOS_PERSONA', 'tok-admin', { id: '1' });
ok(r.persona[1] === 'RAMIRO ESTEBAN VILLARREAL DUARTE' && !r.persona[3], 'sin constancias aprobadas, no trae cursos');
await subir('DC-3 Trabajos en altura', { persona_id: R.id, fecha: hoy });
await subir('DC-3 Izaje y maniobras', { persona_id: R.id, fecha: hoy }, false);                       // ésta se queda en revisión
await subir('Certificado médico', { persona_id: R.id, fecha: hoy });
const vieja = await subir('DC-3 Espacios confinados', { persona_id: R.id, fecha: dia(hoy, -300) });
sql(`UPDATE doc_documentos SET vence = '${dia(hoy, -5)}' WHERE id = ${vieja}`);                         // y ésta ya venció
await post('DOC_PERSONA_GUARDAR', 'tok-admin', { id: R.id, empresa_id: E1, nombre: 'Ramiro Esteban Villarreal Duarte', ...OBRA, puesto: 'SOLDADOR A' });
r = await get('CURSOS_PERSONA', 'tok-admin', { id: 'LAL-0001' });
const cu = Object.fromEntries((r.persona[3] || []).map(c => [c[0], c[3]]));
ok(cu['DC-3 Trabajos en altura'] === dia(hoy, 365), 'su constancia aprobada sale con la fecha en que vence: ' + JSON.stringify(r.persona[3]));
ok(cu['DC-3 Espacios confinados'] === dia(hoy, -5), 'la que ya venció también, con su fecha (la pantalla dice que no cuenta)');
ok(Object.keys(cu).length === 2, 'la que está en revisión no, ni las que faltan, ni los otros documentos');
r = await get('CURSOS_CAJA', 'tok-admin');
ok(r.cursos === 2 && r.personas['1'][3].length === 2 && !r.personas['2'][3] && !r.personas[elsa][3], 'la copia para el teléfono sin internet trae lo mismo (' + r.cursos + ' constancias)');
await subir('Constancia de situación fiscal', { empresa_id: E1, fecha: hoy });
await post('DOC_TIPO_GUARDAR', 'tok-admin', { ambito: 'E', nombre: 'DC-3 de su instructor', vigencia: 'N', aunque: 1 }); await subir('DC-3 de su instructor', { empresa_id: E1 });
ok(Object.keys(Object.fromEntries(((await get('CURSOS_PERSONA', 'tok-admin', { id: '2' })).persona[3] || []))).length === 0, 'un documento de la empresa no es un curso de su gente');

// ══ 2) El servicio médico: «LAL-0001», como viene impreso ══
const toma = (codigo, hora) => post('MEDICO_REGISTRAR', 'tok-medico', { uid: 'op-toma-' + String(++n).padStart(6, '0'), codigo, nombre: '', empresa: '', sistolica: 118, diastolica: 76, frecuencia: 70, capturado: ayer + ' ' + hora, origen: 'manual' });
r = await toma('LAL-0001', '10:00:00');
ok(r.status === 'success' && r.en_base === true && r.nombre === 'RAMIRO ESTEBAN VILLARREAL DUARTE' && r.toma === 1, 'escrito como viene en el carnet, es ella: «' + r.message + '»');
r = await toma('00001', '10:20:00');
ok(r.toma === 2 && sql('SELECT COUNT(DISTINCT clave) FROM medico_tomas') === '1', 'y escaneada después, es su segunda toma, no otra persona');
r = await get('MEDICO_PERSONA', 'tok-medico', { id: 'LAL-0001' });
ok(r.status === 'success' && (r.tomas || []).length === 2, 'sus tomas también se buscan así (' + (r.tomas || []).length + ')');
ok(JSON.parse(fs.readFileSync('api/medico.json', 'utf8')).subtitulo === 'Planta La Laguna', 'la bitácora lleva el nombre de esta planta');

// ══ 3) La sesión va en el encabezado ══
r = await get('SESION', 'tok-admin'); ok(r.http === 200, 'con el encabezado, entra');
const suelta = async (url, h = {}, body) => (await fetch(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json', ...h }, body } : { headers: h })).status;
ok(await suelta(API + '?action=SESION&token=tok-admin') === 401 && await suelta(API + '?action=CUENTAS_LISTAR&token=tok-admin') === 401, 'con la sesión en la dirección (la de un enlace que alguien compartió), no');
ok(await suelta(API + '?action=SESION', { 'X-Token': 'tok-admin' }) === 401 && await suelta(API, {}, JSON.stringify({ action: 'SESION', token: 'tok-admin', payload: {} })) === 401, 'ni en otro encabezado, ni en el cuerpo');
r = await post('PADRON_EXCEL', 'tok-admin');
ok(r.status === 'success' && await suelta(LAL + r.url + '&token=tok-admin') === 200 && await suelta(LAL + r.url) === 401, 'los archivos sí se abren con su enlace, en otra pestaña (y sin sesión, no)');

// ══ 4) Omitir un día: también se le quita a la nómina ══
await post('ACCESO_REGISTRAR', 'tok-punto1', { uid: 'op-reg-000001', tipo: 'entrada', capturado: ayer + ' 07:05:00', lugar: 'ACCESO', codigo: elsa, origen: 'tarjeta', modo_equipo: '' });
r = await post('OMITIR', 'tok-admin', { fecha: ayer, aplicar: 1 });
ok(r.status === 'success' && /personal de AVBA \(Asistencia y Pagos\)/.test(r.message) && /Pase de lista/.test(r.message), 'al omitir un día se dice que tampoco cuenta como trabajado: «' + r.message + '»');
ok((await get('OMITIDOS_LISTAR', 'tok-admin')).con_fotos === false, 'y no habla de fotografías: aquí no se toman');

// ══ 5) Carnets y QR: sin quien ya no entra ══
const textos = async (a, tok, q = { quien: 'todos' }) => { const x = await post(a, tok, q); return (x.carnets || x.etiquetas || []).map(c => c.texto).join(' '); };
const TODOS = 'LAL-0001 LAL-0002 LAL-0003 LAL-0004 ' + elsa;
ok(await textos('CARNETS_INGRESO', 'tok-planta') === TODOS && await textos('QR_ETIQUETAS', 'tok-planta') === TODOS, 'con todos activos, salen todos, también a quien le faltan documentos: ' + TODOS);
await post('DOC_PERSONA_BAJA', 'tok-admin', { id: A.id, motivo: 'Ya no trabaja aquí' });
await post('DOC_EMPRESA_GUARDAR', 'tok-admin', { id: E2, nombre: 'Pinturas Río Seco Demo', activo: 0 });
const SIGUEN = 'LAL-0001 LAL-0002 ' + elsa;
ok(await textos('CARNETS_INGRESO', 'tok-planta') === SIGUEN && await textos('QR_ETIQUETAS', 'tok-planta') === SIGUEN, 'sin la que se dio de baja ni la gente de la empresa desactivada: ' + SIGUEN);
r = await post('CARNETS_INGRESO', 'tok-planta', { cuantos: 1 }); const q = await post('QR_ETIQUETAS', 'tok-planta', { quien: 'empresas' });
const cuenta = x => x.empresas.map(e => e.nombre + ' ' + e.personas).join(' · ');
ok(r.total === 3 && cuenta(r) === cuenta(q) && cuenta(r) === 'AVBA INSPECCIONES 1 · CONSTRUCTORA PEÑALTA DEMO 2', 'la cuenta por empresa, igual: ' + cuenta(r));
r = await post('CARNETS_INGRESO', 'tok-planta', { quien: 'ids', ids: 'LAL-0002, LAL-0003, LAL-0004' });
ok(r.carnets.map(c => c.texto).join() === 'LAL-0002' && r.no_estan.join() === 'LAL-0003,LAL-0004', 'pedidas por su número, dice que no se imprimen: ' + r.no_estan.join(', '));
r = await post('QR_ETIQUETAS', 'tok-planta', { buscar: 'ROGELIO' }); ok(r.status === 'success' && !r.personas.length, 'y al buscarlas por su nombre no se ofrecen');
// La empresa desactivada no puede pedir los suyos (activa, sí)
await post('DOC_EMPRESA_GUARDAR', 'tok-admin', { id: E2, nombre: 'Pinturas Río Seco Demo', activo: 1 });
const entrar = async usuario => (await post('LOGIN', '', { usuario, password: 'proveedor-123' })).token, P1 = await entrar('penalta.prueba'), P2 = await entrar('rioseco.prueba');
ok(await textos('CARNETS_INGRESO', P1) === 'LAL-0001 LAL-0002' && await textos('CARNETS_INGRESO', P2) === 'LAL-0004', 'cada empresa imprime los de su gente');
r = await post('CARNETS_INGRESO', P1, { cuantos: 1 }); ok(r.planta_publica === 'La Laguna', 'y su página dice la planta con su nombre, no con las siglas: «Planta ' + r.planta_publica + '»');
sql(`UPDATE doc_empresas SET activo = 0 WHERE id = ${E2}`);
r = await post('CARNETS_INGRESO', P2, { quien: 'todos' });
ok(!r.carnets && /desactivada/.test(r.message), 'a la que se desactivó no se le dan: «' + r.message + '»');

// ══ 6) Ni auxiliar ni SharePoint: aquí nadie carga un Excel de personal ══
r = await post('CUENTA_CREAR', 'tok-admin', { usuario: 'aux.prueba', nombre: 'Auxiliar de prueba', rol: 'AUXILIAR', password: 'auxiliar-123' });
ok(r.status === 'error', 'no se puede crear la cuenta del auxiliar que subía el Excel: «' + r.message + '»');
r = await get('SP_ENLACE', 'tok-admin'); ok(r.disponible === false, 'ni hay carga desde SharePoint');

console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO BIEN'); process.exit(fallas ? 1 : 0);
