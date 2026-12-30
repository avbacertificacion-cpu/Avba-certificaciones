// EL CONTROL DOCUMENTAL, FASE 2 (api/Documental.php, cuidado 51): cada persona que registra su empresa recibe su carnet «LAL-0001» y queda
// en la base del personal con sus documentos (los suyos y los de su empresa) como requisitos (q.dc): la caseta le niega la ENTRADA mientras
// le falte algo, esté en revisión, por corregir o vencido; cuando AVBA aprueba lo que falta, su mismo carnet entra. «Cargar Excel» y
// Personal y permisos no tocan esos carnets. El proveedor imprime los carnets de su empresa (CARNETS_INGRESO, sólo los suyos). Contra la
// planta LAL (plantas.sh). Empresas, personas y CURP inventadas.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import listas from './lista_tipica.js';
const { listaTipica } = listas;

const LAL = 'http://localhost:8796/controlaccesos-lal/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_lal -e "${q}"`).toString().trim();
const pedir = async (raiz, accion, tok, payload = {}, metodo = 'POST') => {
  const r = metodo === 'GET'
    ? await fetch(raiz + 'api/index.php?' + new URLSearchParams({ ...payload, action: accion }), { headers: tok ? { Authorization: 'Bearer ' + tok } : {} })
    : await fetch(raiz + 'api/index.php', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, tok ? { Authorization: 'Bearer ' + tok } : {}), body: JSON.stringify({ action: accion, payload }) });
  const texto = await r.text();
  let j = {}; try { j = JSON.parse(texto); } catch (e) {}
  return Object.assign(j, { http: r.status, crudo: texto });
};
const post = (raiz, a, t, p) => pedir(raiz, a, t, p);
const get = (raiz, a, t, p) => pedir(raiz, a, t, p, 'GET');
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const hoja = async (tok, uid) => {
  const fd = new FormData();
  fd.append('action', 'DOC_ARCHIVO'); fd.append('uid', uid); fd.append('n', '1');
  fd.append('archivo', new Blob([PDF], { type: 'application/pdf' }), 'doc.pdf');
  const r = await fetch(LAL + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer ' + tok }, body: fd });
  return r.json().catch(() => ({}));
};
const login = async (usuario, password) => (await post(LAL, 'LOGIN', '', { usuario, password })).token;
const ahoraMx = () => new Date().toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' }).replace('T', ' ');
const hoy = ahoraMx().slice(0, 10);
const masDias = (f, n) => new Date(Date.parse(f + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const DIC = '0123456789ABCDEFGHIJKLMN#OPQRSTUVWXYZ';
const curp = c17 => { let s = 0; for (let i = 0; i < 17; i++) s += DIC.indexOf(c17[i]) * (18 - i); return c17 + ((10 - (s % 10)) % 10); };
const C1 = curp('VIDR850312HNLLRM0'), C2 = curp('GOPM900101MDFNRR0'), C3 = curp('LOHJ781120HTSPRN0');
let n = 0;
const uid = p => p + '-' + Date.now().toString(36) + '-' + (++n);
// Sube y aprueba lo que falta de una persona (o de la empresa: persona 0), según la vigencia de cada documento
const completar = async (tok, reqs, persona, soloTipos = null) => {
  for (const q of reqs) {
    if (q.cumple || (soloTipos && !soloTipos.includes(q.tipo_id))) continue;
    const u = uid('d');
    const datos = { uid: u, tipo_id: q.tipo_id, persona_id: persona, archivos: 1 };
    if (q.vigencia === 'V') datos.vence = masDias(hoy, 300);
    // (lo que vale 30 días o menos, de hace 20: así vence pronto y la caseta lo avisa)
    const fecha = q.dias <= 30 ? masDias(hoy, -20) : hoy;
    if (q.vigencia === 'D') datos.fecha = fecha;
    const r = await post(LAL, 'DOC_SUBIR', tok, datos);
    if (r.status !== 'success') { ok(false, 'subir ' + q.nombre + ': ' + r.message); continue; }
    await hoja(tok, u);
    const id = +sql(`SELECT id FROM doc_documentos WHERE uid = '${u}'`);
    const a = await post(LAL, 'DOC_REVISAR', 'tok-admin', { id, accion: 'aprobar', fecha: q.vigencia === 'D' ? fecha : '' });
    if (a.status !== 'success') ok(false, 'aprobar ' + q.nombre + ': ' + a.message);
  }
};
const D = fs.mkdtempSync(path.join(os.tmpdir(), 'documental2-'));

// ── 1) La lista, la empresa y su primera persona: su carnet ──
let r;
ok(await listaTipica(LAL) === 16, 'la lista típica (16)');
r = await post(LAL, 'DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'Montajes de Prueba S.A. de C.V.', usuario: 'montajes.prueba', password: 'proveedor-123' });
const E1 = r.id;
r = await post(LAL, 'DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'Andamios del Golfo', usuario: 'andamios.golfo', password: 'proveedor-456' });
const E2 = r.id;
const P1 = await login('montajes.prueba', 'proveedor-123'), P2 = await login('andamios.golfo', 'proveedor-456');
r = await post(LAL, 'DOC_PERSONA_GUARDAR', P1, { nombre: 'Ramiro Esteban Villarreal Duarte', curp: C1, puesto: 'Soldador', actividades: ['Trabajos en altura'] });
const R1 = r.persona;
ok(r.status === 'success' && R1.codigo === '00001' && R1.carnet === 'LAL-0001', 'al registrarla, su carnet: ' + R1.carnet);
ok(R1.acceso && R1.acceso.entra === false && R1.acceso.motivos.includes('FALTA: IDENTIFICACIÓN OFICIAL (INE)')
   && R1.acceso.motivos.includes('FALTA: OPINIÓN DE CUMPLIMIENTO DEL SAT (32-D) (DE LA EMPRESA)'), 'todavía no entra: ' + R1.acceso.motivos.length + ' motivos («' + R1.acceso.motivos[0] + '»)');
ok(sql("SELECT CONCAT(clave, '|', codigo, '|', nombre, '|', empresa, '|', cargo) FROM personal") === '1|00001|RAMIRO ESTEBAN VILLARREAL DUARTE|MONTAJES DE PRUEBA S.A. DE C.V.|SOLDADOR',
   'y ya está en la base del personal: ' + sql("SELECT CONCAT(clave, '|', codigo, '|', empresa) FROM personal"));
r = await post(LAL, 'DOC_PERSONA_GUARDAR', P1, { nombre: 'María Gómez Pérez', curp: C2, puesto: 'Ayudante' });
const R2 = r.persona;
ok(R2.carnet === 'LAL-0002', 'la siguiente persona: ' + R2.carnet);
r = await post(LAL, 'DOC_PERSONA_GUARDAR', P2, { nombre: 'Juan López Hernández', curp: C3, puesto: 'Andamiero' });
const R3 = r.persona;
ok(R3.carnet === 'LAL-0003', 'la de otra empresa: ' + R3.carnet);

// ── 2) La copia de la caseta y la ENTRADA ──
r = await get(LAL, 'PADRON_CAJA', 'tok-punto1');
const fila = Object.values(r.personas || {}).find(p => p[0] === '00001');
ok(fila && fila[2] === 'MONTAJES DE PRUEBA S.A. DE C.V.' && Array.isArray(fila[3].dc) && fila[3].dc.length === 13 && fila[3].dc.every(d => d[1] === 'falta'),
   'la copia de la caseta trae sus 13 documentos (5 suyos, 8 de la empresa), todos «falta»');
r = await get(LAL, 'ACCESOS_PERSONA', 'tok-punto1', { id: '00001' });
const crit = (r.requisitos && r.requisitos.estado || []).filter(x => x[0] === 'dc' && x[1] === 'critico');
ok(crit.length === 13, '«Buscar persona»: 13 documentos que le impiden entrar');
r = await post(LAL, 'ACCESO_REGISTRAR', 'tok-punto1', { uid: uid('r'), tipo: 'entrada', capturado: hoy + ' 08:00:00', lugar: 'ACCESO', codigo: 'LAL-0001', origen: 'tarjeta' });
ok(r.status === 'success' && /FALTA: IDENTIFICACIÓN OFICIAL \(INE\)/.test(r.ruta_critica || ''), 'si un teléfono sin la copia lo deja entrar, el servidor lo registra y avisa (ruta_critica)');
r = await post(LAL, 'ACCESO_INCIDENCIA', 'tok-punto1', { uid: uid('i'), incidencia: 'RUTA_CRITICA', detalle: 'Documentos: FALTA: INE', capturado: hoy + ' 08:01:00', lugar: 'ACCESO', codigo: '00001' });
ok(r.status === 'success', 'el intento de entrar se anota como incidencia (la caseta lo hace sola)');
ok(sql("SELECT tipo FROM accesos_incidencias ORDER BY id DESC LIMIT 1") === 'RUTA_CRITICA', 'como «RUTA_CRITICA» (su detalle dice qué documentos)');
r = await get(LAL, 'ACCESOS_PERSONA', 'tok-admin', { id: '00001' });
ok(JSON.stringify(r.incidencias || []).includes('sin sus documentos al día'), 'con el nombre del control documental («Intentó entrar sin sus documentos al día…»)');

// ── 3) Se va completando: en revisión no entra; aprobado todo, entra ──
r = await get(LAL, 'DOC_MIO', P1);
const ine = r.personas.find(p => p.id === R1.id).req.find(q => /INE/.test(q.nombre));
const uIne = uid('ine');
await post(LAL, 'DOC_SUBIR', P1, { uid: uIne, tipo_id: ine.tipo_id, persona_id: R1.id, vence: masDias(hoy, 500), archivos: 1 });
await hoja(P1, uIne);
r = await get(LAL, 'PADRON_CAJA', 'tok-punto1');
const dIne = Object.values(r.personas).find(p => p[0] === '00001')[3].dc.find(d => /INE/.test(d[0]));
ok(dIne[1] === 'rev', 'la INE subida: «en revisión» en la copia de la caseta');
r = await get(LAL, 'ACCESOS_PERSONA', 'tok-punto1', { id: '00001' });
ok(r.requisitos.estado.some(x => x[2] === 'EN REVISIÓN: IDENTIFICACIÓN OFICIAL (INE)'), 'y en la caseta: «EN REVISIÓN: IDENTIFICACIÓN OFICIAL (INE)» (no entra)');
const idIne = +sql(`SELECT id FROM doc_documentos WHERE uid = '${uIne}'`);
await post(LAL, 'DOC_REVISAR', 'tok-admin', { id: idIne, accion: 'observar', motivo: 'No se lee la foto' });
r = await get(LAL, 'ACCESOS_PERSONA', 'tok-punto1', { id: '00001' });
ok(r.requisitos.estado.some(x => x[2] === 'POR CORREGIR: IDENTIFICACIÓN OFICIAL (INE)'), 'observada: «POR CORREGIR»');
// Todo lo de la empresa y lo suyo, aprobado
r = await get(LAL, 'DOC_MIO', P1);
await completar(P1, r.req, 0);
await completar(P1, r.personas.find(p => p.id === R1.id).req, R1.id);
r = await get(LAL, 'DOC_MIO', P1);
const ram = r.personas.find(p => p.id === R1.id), mar = r.personas.find(p => p.id === R2.id);
ok(ram.acceso.entra === true && ram.acceso.motivos.length === 0, 'aprobado todo, Ramiro entra (el portal lo dice)');
ok(mar.acceso.entra === false && mar.acceso.motivos.every(m => !/EMPRESA/.test(m)) && mar.acceso.motivos.length === 4, 'María todavía no: sólo sus 4 documentos (los de la empresa ya están)');
ok(r.resumen.entran === 1, 'el resumen: 1 de 2 entra');
r = await get(LAL, 'ACCESOS_PERSONA', 'tok-punto1', { id: '00001' });
const est = r.requisitos.estado;
ok(!est.some(x => x[1] === 'critico') && est.some(x => x[0] === 'dc' && x[1] === 'bien' && /Documentos: \d+ al día/.test(x[2])), 'la caseta: sin nada que le impida entrar, «Documentos: N al día»');
ok(est.some(x => x[1] === 'aviso' && /Opinión de cumplimiento del SAT \(32-D\) \(de la empresa\): vence el/.test(x[2])), 'y avisa lo que vence pronto (la opinión del SAT de la empresa vale 30 días)');
r = await post(LAL, 'ACCESO_REGISTRAR', 'tok-punto1', { uid: uid('r'), tipo: 'entrada', capturado: hoy + ' 09:00:00', lugar: 'ACCESO', codigo: 'LAL-0001', origen: 'tarjeta' });
ok(r.status === 'success' && !r.ruta_critica, 'su entrada se registra sin aviso');

// ── 4) El vencimiento se revisa con el día (sirve sin internet) ──
const venc = execSync(`php -r 'require "/tmp/ca-plantas/controlaccesos-lal/api/Requisitos.php"; echo json_encode(Requisitos::estadoDocumentos(["dc" => [["INE", "ok", "2027-01-10", 15], ["Póliza", "ok", "2026-12-20", 15], ["Acta", "ok", "", 15]]], "2026-12-30"), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);'`).toString();
ok(venc === '[["dc","critico","VENCIDO: PÓLIZA (venció el 20/12/2026)"],["dc","aviso","INE: vence el 10/01/2027"],["dc","bien","Documentos: 1 al día"]]', 'la regla: vencido, por vencer y al día → ' + venc);

// ── 5) Baja y reactivar: el mismo carnet ──
r = await post(LAL, 'DOC_PERSONA_BAJA', P1, { id: R1.id, activo: 0 });
ok(r.status === 'success' && /su QR LAL-0001 ya no sirve/.test(r.message), 'la empresa lo da de baja: «' + r.message + '»');
r = await get(LAL, 'ACCESOS_PERSONA', 'tok-punto1', { id: '00001' });
ok(r.requisitos.estado[0][1] === 'critico' && /^DADO DE BAJA POR SU EMPRESA, SU QR YA NO SIRVE \(/.test(r.requisitos.estado[0][2]) && sql("SELECT COUNT(*) FROM personal WHERE clave = '1'") === '1',
   'sigue en la base con su carnet, pero no entra: «' + r.requisitos.estado[0][2] + '»');
r = await post(LAL, 'DOC_PERSONA_BAJA', P1, { id: R1.id, activo: 1 });
r = await get(LAL, 'DOC_MIO', P1);
ok(r.personas.find(p => p.id === R1.id).carnet === 'LAL-0001' && r.personas.find(p => p.id === R1.id).acceso.entra, 'reactivado: el mismo carnet, y entra');
// La empresa desactivada: su gente no entra
await post(LAL, 'DOC_EMPRESA_GUARDAR', 'tok-admin', { id: E1, activo: 0 });
r = await get(LAL, 'ACCESOS_PERSONA', 'tok-punto1', { id: '00001' });
ok(r.requisitos.estado[0][2] === 'SU EMPRESA ESTÁ DESACTIVADA EN EL CONTROL DOCUMENTAL', 'empresa desactivada: su gente no entra');
await post(LAL, 'DOC_EMPRESA_GUARDAR', 'tok-admin', { id: E1, activo: 1, nombre: 'Montajes de Prueba del Norte' });
ok(sql("SELECT empresa FROM personal WHERE clave = '1'") === 'MONTAJES DE PRUEBA DEL NORTE', 'cambiarle el nombre a la empresa lo cambia en la base');
// El nombre que corrige la revisión
await post(LAL, 'DOC_PERSONA_GUARDAR', 'tok-admin', { id: R1.id, nombre: 'Ramiro Esteban Villarreal Durán' });
ok(sql("SELECT nombre FROM personal WHERE clave = '1'") === 'RAMIRO ESTEBAN VILLARREAL DURAN', 'su nombre corregido, también en la base');

// ── 6) Un documento nuevo en la lista: lo vuelve a detener ──
r = await post(LAL, 'DOC_TIPO_GUARDAR', 'tok-admin', { ambito: 'P', nombre: 'Constancia de habilidades', vigencia: 'N' });
ok(r.codigo === 'DEJA_FUERA' && r.personas > 0 && /Hoy puede(n)? entrar/.test(r.message) && sql("SELECT COUNT(*) FROM doc_tipos WHERE nombre = 'Constancia de habilidades'") === '0', 'antes de pedirlo dice a cuántos deja afuera: «' + r.message + '»');
r = await post(LAL, 'DOC_TIPO_GUARDAR', 'tok-admin', { ambito: 'P', nombre: 'Constancia de habilidades', vigencia: 'N', aunque: 1 });
ok(r.status === 'success', 'se agrega un documento de cada persona');
r = await get(LAL, 'ACCESOS_PERSONA', 'tok-punto1', { id: '00001' });
ok(r.requisitos.estado.some(x => x[2] === 'FALTA: CONSTANCIA DE HABILIDADES'), 'y la caseta ya se lo pide: «FALTA: CONSTANCIA DE HABILIDADES»');

// ── 7) La base del personal no toca esos carnets ──
r = await post(LAL, 'PADRON_GUARDAR', 'tok-admin', { codigo: '00001', nombre: 'OTRA PERSONA', empresa: 'X' });
ok(r.status === 'error' && /control documental/.test(r.message), 'Personal y permisos no cambia un carnet del control documental');
r = await post(LAL, 'PADRON_GUARDAR', 'tok-admin', { codigo: '00050', nombre: 'ALGUIEN NUEVO', empresa: 'X' });
ok(r.status === 'error' && /control documental/.test(r.message), 'ni da uno a mano');
const idP = sql("SELECT id FROM personal WHERE clave = '1'");
r = await post(LAL, 'PADRON_ELIMINAR', 'tok-admin', { id: +idP });
ok(r.status === 'error' && /control documental/.test(r.message) && sql("SELECT COUNT(*) FROM personal WHERE clave = '1'") === '1', 'ni lo quita');
const csv = path.join(D, 'base.csv');
fs.writeFileSync(csv, 'CARNET,NOMBRE COMPLETO,EMPRESA,PUESTO\nLAL-0001,PERSONA DEL EXCEL UNO,OTRA EMPRESA,AYUDANTE\nNO,PERSONA DEL EXCEL DOS,OTRA EMPRESA,AYUDANTE\n');
const fd = new FormData();
fd.append('action', 'PADRON_IMPORTAR'); fd.append('modo', 'revisar');
fd.append('archivo', new Blob([fs.readFileSync(csv)], { type: 'text/csv' }), 'base.csv');
r = await (await fetch(LAL + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer tok-admin' }, body: fd })).json();
ok(r.status === 'error' && /no se agrega gente ni se carga un Excel/.test(r.message) && sql("SELECT COUNT(*) FROM personal WHERE nombre LIKE 'PERSONA DEL EXCEL%'") === '0', '«Cargar Excel» está cerrado aquí: quien entra es quien está en el control documental');

// ── 8) Los carnets: el proveedor imprime los de su empresa ──
r = await post(LAL, 'CARNETS_INGRESO', P1, { cuantos: 1 });
ok(r.status === 'success' && r.total === 2 && r.empresas.length === 1 && r.proveedor === true, 'el proveedor: 2 carnets, sólo su empresa');
r = await post(LAL, 'CARNETS_INGRESO', P1, { quien: 'todos' });
ok(r.status === 'success' && r.carnets.map(c => c.texto).join() === 'LAL-0001,LAL-0002' && r.carnets[0].d && r.carnets[0].n > 0, 'imprime los suyos con su QR: ' + r.carnets.map(c => c.texto).join(', '));
r = await post(LAL, 'CARNETS_INGRESO', P1, { quien: 'ids', ids: 'LAL-0003' });
ok(r.status === 'success' && r.carnets.length === 0 && r.no_estan.join() === 'LAL-0003', 'el carnet de otra empresa: «no está» (sin decir de quién es)');
r = await post(LAL, 'CARNETS_INGRESO', P1, { buscar: 'JUAN LOPEZ' });
ok(r.status === 'success' && r.personas.length === 0, 'tampoco lo encuentra por su nombre');
r = await post(LAL, 'CARNETS_INGRESO', P2, { quien: 'todos' });
ok(r.carnets.map(c => c.texto).join() === 'LAL-0003', 'la otra empresa, el suyo');
const REV = (await post(LAL, 'CUENTA_CREAR', 'tok-admin', { usuario: 'lal.revisora', nombre: 'Laura Revisora', rol: 'REVISOR', password: 'revisora-123' }), await login('lal.revisora', 'revisora-123'));
r = await post(LAL, 'CARNETS_INGRESO', REV, { quien: 'todos' });
ok(r.status === 'success' && r.carnets.length === 3, 'la revisión documental imprime todos');
r = await post(LAL, 'CARNETS_PDF', P1, { quien: 'todos' });
ok(r.http === 403, 'el proveedor no manda los carnets por correo ni en PDF del servidor (403)');

console.log(fallas ? `\n${fallas} FALLAS` : '\nTodo bien');
process.exit(fallas ? 1 : 0);
