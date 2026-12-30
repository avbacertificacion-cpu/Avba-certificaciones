// EL ADMINISTRADOR DE LA PLANTA EN EL CONTROL DOCUMENTAL (LAL; api/Documental.php, cuidado 51). Pedido del usuario (21/12/2026): «el administrador
// de planta también debe poder crear clientes y subir documentación o en su defecto marcar como que si cumple con la documentación aún cuando
// no se suba». Da de alta a la empresa (con o sin su cuenta), registra a su personal, sube los documentos por ella (los revisa AVBA) y marca que
// un documento «sí cumple» sin archivo —uno, todo lo de una persona, lo de la empresa o todo—: la caseta lo cuenta como aprobado; la marca se
// quita, vence y desaparece sola cuando AVBA aprueba el archivo. No revisa ni cambia la lista. Y el acceso de una empresa que ya se dio de alta
// sólo le crea su cuenta. Contra la planta LAL (plantas.sh). Empresas, personas y CURP inventadas.
import { execSync } from 'node:child_process';
import listas from './lista_tipica.js';
const { listaTipica } = listas;

const LAL = 'http://localhost:8796/controlaccesos-lal/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_lal -e "${q}"`).toString().trim();
const pedir = async (raiz, accion, tok, payload = {}, metodo = 'POST', extra = {}) => {
  const h = Object.assign({}, tok ? { Authorization: 'Bearer ' + tok } : {}, extra);
  const r = metodo === 'GET'
    ? await fetch(raiz + 'api/index.php?' + new URLSearchParams({ ...payload, action: accion }), { headers: h })
    : await fetch(raiz + 'api/index.php', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, h), body: JSON.stringify({ action: accion, payload }) });
  const texto = await r.text();
  let j = {}; try { j = JSON.parse(texto); } catch (e) {}
  return Object.assign(j, { http: r.status, crudo: texto });
};
const post = (a, p, t = 'tok-planta') => pedir(LAL, a, t, p);
const get = (a, p, t = 'tok-planta') => pedir(LAL, a, t, p, 'GET');
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const hoja = async (uid, tok = 'tok-planta') => {
  const fd = new FormData();
  fd.append('action', 'DOC_ARCHIVO'); fd.append('uid', uid); fd.append('n', '1');
  fd.append('archivo', new Blob([PDF], { type: 'application/pdf' }), 'doc.pdf');
  return (await fetch(LAL + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer ' + tok }, body: fd })).json();
};
const hoy = new Date().toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' }).slice(0, 10);
const masDias = (f, n) => new Date(Date.parse(f + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const DIC = '0123456789ABCDEFGHIJKLMN#OPQRSTUVWXYZ';
const curp = c17 => { let s = 0; for (let i = 0; i < 17; i++) s += DIC.indexOf(c17[i]) * (18 - i); return c17 + ((10 - (s % 10)) % 10); };
const C1 = curp('VIDR850312HNLLRM0'), C2 = curp('GOPM900101MDFNRR0'), C3 = curp('LOHJ781120HTSPRN0');
const req = (d, nombre) => d.req.find(x => x.nombre.startsWith(nombre));
// Lo que la caseta decide con la base (la MISMA regla: Requisitos::estadoDocumentos): los documentos de esa persona como viajan
const enCaseta = async codigo => {
  const r = await pedir(LAL, 'PERSONA_EN_LINEA', 'tok-punto1', { id: codigo }, 'GET');
  const q = r.persona && r.persona[3]; const dc = (q && q.dc) || [];
  return { mal: dc.filter(x => x[1] !== 'ok' || (x[2] && x[2] < hoy)).length, total: dc.length, db: q && q.db };
};

try {
  let r;
  ok(await listaTipica(LAL) === 16, 'Administración pone la lista típica');

  // ── Lo que hace y lo que no ──
  for (const a of ['DOC_TIPO_GUARDAR', 'DOC_TIPO_ORDEN', 'DOC_TIPOS_TIPICOS', 'DOC_REVISAR']) {
    r = await post(a, { id: 1, accion: 'aprobar', nombre: 'X' });
    ok(r.http === 403, 'el administrador de la planta no hace ' + a + ' (403: es de AVBA)');
  }
  r = await get('DOC_TIPOS');
  ok(r.status === 'success' && r.administra === false && r.tipos.length === 16, 'pero ve la lista de lo que se pide (sin cambiarla)');

  // ── Da de alta a una empresa, sin cuenta ──
  r = await post('DOC_EMPRESA_GUARDAR', { nombre: 'Montajes Industriales Demo', correos: 'contacto@montajes-demo.com' });
  const E = r.id;
  ok(r.status === 'success' && E > 0, 'da de alta a la empresa: «' + r.message + '»');
  ok(sql(`SELECT creado_por FROM doc_empresas WHERE id = ${E}`) === 'ADMINISTRADOR DE PLANTA', 'queda quién la dio de alta');
  r = await post('DOC_EMPRESA_GUARDAR', { nombre: 'MONTAJES INDUSTRIALES DEMO.' });
  ok(r.status === 'error' && /Ya está la empresa/.test(r.message), 'no se repite una empresa');
  r = await post('DOC_EMPRESA_GUARDAR', { nombre: 'Otra Demo', usuario: 'otra.demo', password: 'corta' });
  ok(r.status === 'error' && sql(`SELECT COUNT(*) FROM doc_empresas`) === '1', 'con una contraseña corta no queda ni la empresa ni la cuenta');
  r = await post('DOC_EMPRESA_GUARDAR', { nombre: 'Andamios Demo', usuario: 'andamios.demo', password: 'Muro-Alto-34' });
  const E2 = r.id;
  ok(r.status === 'success' && /andamios\.demo/.test(r.message), 'da de alta a otra con su cuenta');
  const PROV = (await pedir(LAL, 'LOGIN', '', { usuario: 'andamios.demo', password: 'Muro-Alto-34' })).token;
  ok(!!PROV && (await get('DOC_MIO', {}, PROV)).status === 'success', 'y esa cuenta entra a su portal');
  const cta = +sql(`SELECT usuario_id FROM doc_cuentas WHERE empresa_id = ${E2}`);
  r = await post('DOC_CUENTA_EDITAR', { id: cta, password: 'Muro-Alto-35' });
  ok(r.status === 'success' && (await pedir(LAL, 'LOGIN', '', { usuario: 'andamios.demo', password: 'Muro-Alto-35' })).status === 'success', 'le cambia la contraseña');
  const admin = +sql(`SELECT id FROM usuarios WHERE rol = 'ADMIN' LIMIT 1`);
  r = await post('DOC_CUENTA_EDITAR', { id: admin, password: 'HackeadoSi1' });
  ok(r.status === 'error' && /no es una cuenta de proveedor/.test(r.message), 'pero ninguna otra cuenta (la de Administración, no)');
  r = await post('CUENTAS_LISTAR', {});
  ok(r.http === 403 || r.status === 'error', 'sigue sin entrar a Cuentas');

  // ── Registra a su personal ──
  r = await post('DOC_PERSONA_GUARDAR', { empresa_id: E, nombre: 'Ramiro Esteban Villarreal Duarte', curp: C1, puesto: 'Soldador', actividades: ['Trabajos en altura'] });
  const P1 = r.persona && r.persona.id, K1 = r.persona && r.persona.codigo;
  ok(r.status === 'success' && r.persona.carnet === 'LAL-0001' && r.persona.req.length === 5, 'registra a una persona: recibe su carnet y se le piden 5 documentos');
  r = await post('DOC_PERSONA_GUARDAR', { empresa_id: E, nombre: 'Marta Gómez Pérez', curp: C2, puesto: 'Ayudante' });
  const P2 = r.persona.id, K2 = r.persona.codigo;
  let c = await enCaseta(K1);
  ok(c.total === 13 && c.mal === 13, 'en la caseta: no entra, le faltan sus 5 documentos y los 8 de su empresa');

  // ── Sube un documento por la empresa: lo revisa AVBA ──
  let f = await get('DOC_EMPRESA', { id: E });
  ok(f.gestiona === true && f.administra === false && f.resumen.pendientes_empresa === 8 && f.resumen.pendientes_personal === 9, 'la ficha: 8 de la empresa y 9 de su personal por cumplir');
  const acta = req(f, 'Acta'), ine = f.personas[1].req.find(x => /INE/.test(x.nombre)), csf = req(f, 'Constancia de situación'), repse = req(f, 'Registro REPSE');
  r = await post('DOC_SUBIR', { uid: 'acta-000001', empresa_id: E, tipo_id: acta.tipo_id, archivos: 1 });
  ok(r.status === 'success' && (await hoja('acta-000001')).completo === true, 'sube el acta por la empresa');
  r = await get('DOC_COLA', {}, 'tok-admin');
  ok(r.total === 1 && r.cola[0].subio === 'ADMINISTRADOR DE PLANTA' && r.cola[0].anterior === null, 'llega a la revisión de AVBA, con quién la subió');
  const idActa = r.cola[0].id, idHoja = r.cola[0].hojas[0].id;
  ok((await fetch(LAL + 'descargar.php?tipo=doc_hoja&id=' + idHoja, { headers: { Authorization: 'Bearer tok-planta' } })).status === 200, 've el archivo que subió');

  // ── Marca que un documento sí cumple, sin archivo ──
  r = await post('DOC_CUMPLE', { empresa_id: E, tipo_id: csf.tipo_id, nota: 'Lo vi en físico' });
  ok(r.status === 'success' && r.marcados === 1 && /marcado que cumple, sin archivo \(hasta el/.test(r.message), 'marca la constancia fiscal: «' + r.message + '»');
  f = await get('DOC_EMPRESA', { id: E });
  let q = req(f, 'Constancia de situación');
  ok(q.cumple && q.sin_archivo && q.estado === 'vigente' && q.vence === masDias(hoy, 90) && q.actual.nota === 'Lo vi en físico' && q.actual.revisor === 'ADMINISTRADOR DE PLANTA' && q.actual.hojas.length === 0,
     'cumple sin archivo por lo que vale ese documento (90 días), con quién y por qué: «' + q.texto + '»');
  ok(f.resumen.sin_archivo === 1 && f.resumen.pendientes_empresa === 6 && f.resumen.pendientes.E.revision === 1 && f.resumen.documentos.sin_archivo === 1, 'el resumen cuenta los marcados sin archivo, los que faltan (6) y, aparte, el que está en revisión');
  r = await post('DOC_CUMPLE', { empresa_id: E, tipo_id: repse.tipo_id });
  q = req(await get('DOC_EMPRESA', { id: E }), 'Registro REPSE');
  ok(q.cumple && q.vence === null && q.estado === 'vigente' && q.accion === false, 'uno que trae su fecha, sin escribirla, cuenta sin vencimiento');
  const hasta = masDias(hoy, 200);
  r = await post('DOC_CUMPLE', { empresa_id: E, tipo_id: repse.tipo_id, vence: hasta });
  q = req(await get('DOC_EMPRESA', { id: E }), 'Registro REPSE');
  ok(q.vence === hasta && sql(`SELECT COUNT(*) FROM doc_documentos WHERE tipo_id = ${repse.tipo_id} AND estado = 'A'`) === '1', 'se cambia la marca (la fecha) y queda una sola');
  r = await post('DOC_CUMPLE', { empresa_id: E, tipo_id: repse.tipo_id, vence: masDias(hoy, -1) });
  ok(r.status === 'error' && /ya pasó/.test(r.message), 'una fecha que ya pasó no');
  r = await post('DOC_CUMPLE', { empresa_id: E, tipo_id: ine.tipo_id });
  ok(r.status === 'error' && /de cada persona/.test(r.message), 'uno de cada persona no se marca en la empresa');
  const altura = f.personas.find(x => x.id === P1).req.find(x => /altura/.test(x.nombre));
  r = await post('DOC_CUMPLE', { persona_id: P2, tipo_id: altura.tipo_id });
  ok(r.status === 'error' && /no se le pide/.test(r.message), 'ni el DC-3 de un trabajo que esa persona no hace');

  // ── Todo lo que le falta a una persona ──
  r = await post('DOC_CUMPLE', { persona_id: P1, todo: 'persona', nota: 'Me lo mandaron por correo' });
  ok(r.status === 'success' && r.marcados === 5, 'todo lo de una persona: «' + r.message + '»');
  c = await enCaseta(K1);
  ok(c.mal === 6 && (await enCaseta(K2)).mal === 10, 'en la caseta sólo le queda lo de su empresa (6); la otra persona sigue igual');
  // ── Los de la empresa: con el acta esperando revisión ──
  r = await post('DOC_CUMPLE', { empresa_id: E, todo: 'empresa' });
  ok(r.marcados === 5 && /1 documento no: está en revisión o AVBA lo regresó/.test(r.message) && req(await get('DOC_EMPRESA', { id: E }), 'Acta').estado === 'revision', 'los de la empresa que faltan: ' + r.marcados + '; lo que AVBA está revisando no se marca en bloque sin decirlo: «' + r.message + '»');
  r = await post('DOC_CUMPLE', { empresa_id: E, todo: 'empresa', revision: 1 });
  ok(r.marcados === 1, 'pidiéndolo, también el que está en revisión');
  c = await enCaseta(K1);
  ok(c.mal === 0 && c.total === 13, 'el MISMO carnet ya entra: todo en orden, aunque no haya archivos');
  f = await get('DOC_EMPRESA', { id: E });
  ok(f.personas.find(x => x.id === P1).acceso.entra === true && f.personas.find(x => x.id === P2).acceso.entra === false && f.resumen.entran === 1, 'la ficha dice lo mismo: 1 de 2 entra');
  q = req(f, 'Acta');
  ok(q.cumple && q.sin_archivo && q.nuevo && q.nuevo.estado === 'P' && /el archivo está en revisión/.test(q.texto), 'el acta marcada y con su archivo en revisión: «' + q.texto + '»');
  r = await get('DOC_COLA', {}, 'tok-admin');
  ok(r.total === 1 && r.cola[0].id === idActa && r.cola[0].anterior && r.cola[0].anterior.sin_archivo === true, 'la revisión la sigue viendo y sabe que estaba marcada sin archivo');
  r = await post('DOC_REVISAR', { id: idActa, accion: 'aprobar' }, 'tok-admin');
  q = req(await get('DOC_EMPRESA', { id: E }), 'Acta');
  ok(r.status === 'success' && q.cumple && !q.sin_archivo && q.actual.id === idActa, 'AVBA aprueba el archivo y la marca se quita sola');
  r = await post('DOC_CUMPLE', { empresa_id: E, tipo_id: acta.tipo_id });
  ok(r.status === 'error' && /ya está aprobado con su archivo/.test(r.message), 'uno aprobado con su archivo ya no se marca');
  // Un archivo que se rechaza no quita la marca, pero se ve
  r = await post('DOC_SUBIR', { uid: 'csf-0000001', empresa_id: E, tipo_id: csf.tipo_id, archivos: 1, fecha: hoy });
  await hoja('csf-0000001');
  await post('DOC_REVISAR', { id: +sql(`SELECT id FROM doc_documentos WHERE uid = 'csf-0000001'`), accion: 'rechazar', motivo: 'No es el documento' }, 'tok-admin');
  q = req(await get('DOC_EMPRESA', { id: E }), 'Constancia de situación');
  ok(q.cumple && q.sin_archivo && /el archivo fue rechazado: No es el documento/.test(q.texto), 'un archivo rechazado se dice junto a la marca');

  // ── Todo el personal, y quitar marcas ──
  r = await post('DOC_CUMPLE', { empresa_id: E, todo: 'personal' });
  ok(r.marcados === 4 && (await enCaseta(K2)).mal === 0, 'los de su personal que faltan (4): ahora entran los dos');
  r = await post('DOC_CUMPLE', { empresa_id: E, todo: 'todos' });
  ok(r.status === 'success' && r.marcados === 0 && /ya cumple con todo/.test(r.message), 'otra vez: no hay nada que marcar');
  r = await post('DOC_CUMPLE_QUITAR', { persona_id: P2, tipo_id: ine.tipo_id });
  ok(r.quitadas === 1 && (await enCaseta(K2)).mal === 1 && (await enCaseta(K1)).mal === 0, 'quita la marca de la INE de una persona: esa ya no entra');
  r = await post('DOC_CUMPLE_QUITAR', { empresa_id: E, todo: 'todos' });
  f = await get('DOC_EMPRESA', { id: E });
  ok(r.quitadas === 15 && f.resumen.sin_archivo === 0 && f.resumen.pendientes_empresa === 6 && f.resumen.pendientes.E.regresados === 1 && req(f, 'Acta').cumple, 'quita todas (' + r.quitadas + '): sólo queda lo aprobado con archivo');
  ok((await enCaseta(K1)).mal === 12, 'y en la caseta vuelve a faltar');
  ok(+sql(`SELECT COUNT(*) FROM doc_documentos WHERE esperados = 0 AND estado = 'X' AND motivo = 'Quitó la marca ADMINISTRADOR DE PLANTA'`) === 16, 'queda en el historial quién las quitó');

  // Una marca vence sola (y lo que AVBA regresó no se marca en bloque: uno por uno, viendo por qué)
  r = await post('DOC_CUMPLE', { empresa_id: E, todo: 'todos', revision: 1, vence: masDias(hoy, 3) });
  ok(req(await get('DOC_EMPRESA', { id: E }), 'Constancia de situación').estado === 'rechazado' && /AVBA lo regresó/.test(r.message), 'lo que AVBA rechazó no se tapa marcando todo');
  await post('DOC_CUMPLE', { empresa_id: E, tipo_id: csf.tipo_id, vence: masDias(hoy, 3) });
  f = await get('DOC_EMPRESA', { id: E });
  ok(f.personas.every(x => x.acceso.entra) && req(f, 'Póliza').estado === 'por_vencer', 'todo hasta una fecha (3 días): entran y avisa que vence');
  sql(`UPDATE doc_documentos SET vence = '${masDias(hoy, -1)}' WHERE esperados = 0 AND estado = 'A'`);
  f = await get('DOC_EMPRESA', { id: E });
  ok(f.personas.every(x => !x.acceso.entra) && req(f, 'Póliza').estado === 'vencido' && /Se había marcado/.test(req(f, 'Póliza').texto), 'pasada la fecha ya no cuenta: «' + req(f, 'Póliza').texto + '»');

  // ── Quién más marca ──
  r = await post('DOC_CUMPLE', { empresa_id: E, tipo_id: csf.tipo_id }, 'tok-admin');
  ok(r.status === 'success', 'Administración AVBA también marca');
  r = await post('DOC_CUMPLE', { empresa_id: E2, tipo_id: csf.tipo_id }, (await pedir(LAL, 'LOGIN', '', { usuario: 'andamios.demo', password: 'Muro-Alto-35' })).token);
  ok(r.http === 403, 'la empresa no se marca a sí misma (403)');
  await pedir(LAL, 'CUENTA_CREAR', 'tok-admin', { usuario: 'rev.demo', nombre: 'Revisora Demo', rol: 'REVISOR', password: 'Casa-Verde-26' });
  const REV = (await pedir(LAL, 'LOGIN', '', { usuario: 'rev.demo', password: 'Casa-Verde-26' })).token;
  r = await post('DOC_CUMPLE', { empresa_id: E, tipo_id: csf.tipo_id }, REV);
  ok(r.http === 403, 'la revisión no marca sin archivo: revisa documentos (403)');
  r = await get('DOC_CUMPLE', { empresa_id: E, todo: 'todos' });
  ok(r.http === 405, 'sólo por POST');
  const MIO = (await pedir(LAL, 'LOGIN', '', { usuario: 'andamios.demo', password: 'Muro-Alto-35' })).token;
  await post('DOC_CUMPLE', { empresa_id: E2, todo: 'empresa' });
  r = await get('DOC_MIO', {}, MIO);
  ok(r.resumen.documentos.cumple === 8 && r.req[0].sin_archivo === true && r.avisos.length === 0, 'la empresa ve que cumple (sin archivo) y no le llenan sus avisos de la revisión');
  r = await post('DOC_PERSONA_GUARDAR', { empresa_id: E2, nombre: 'Jorge López Herrera', curp: C3, puesto: 'Andamiero' });
  const P3 = r.persona.id;
  await post('DOC_CUMPLE', { persona_id: P3, todo: 'persona' });
  r = await post('DOC_PERSONA_GUARDAR', { id: P3, nombre: 'Otra Persona Distinta', curp: C3 }, MIO);
  ok(r.codigo === 'OTRA_PERSONA' && /no se le pasa a nadie más/.test(r.message), 'con marcas, el nombre de otra persona no se queda con ellas ni con el QR (OTRA_PERSONA)');
  r = await post('DOC_PERSONA_GUARDAR', { id: P3, nombre: 'Jorge Lópes Herrera', curp: C3 }, MIO);
  ok(r.status === 'error' && /los corrige AVBA/.test(r.message), 'ni la empresa corrige ya su nombre: lo hace AVBA');
  r = await post('DOC_PERSONA_BAJA', { id: P3, activo: 0 });
  r = await post('DOC_CUMPLE', { persona_id: P3, todo: 'persona' });
  ok(r.status === 'error' && /dada de baja/.test(r.message), 'a quien se dio de baja no se le marca nada');

  // Dos toques a la vez: una sola marca
  await post('DOC_CUMPLE_QUITAR', { empresa_id: E2, todo: 'todos' });
  await Promise.all([1, 2, 3].map(() => post('DOC_CUMPLE', { empresa_id: E2, todo: 'empresa' })));
  ok(sql(`SELECT COUNT(*) FROM doc_documentos WHERE empresa_id = ${E2} AND persona_id = 0 AND estado = 'A'`) === '8', 'tres toques a la vez dejan una sola marca por documento');

  // ── Mandarle su acceso a una empresa que ya se dio de alta: sólo le crea su cuenta (lo demás, api_documental_invitacion_test) ──
  r = await post('DOC_INVITAR', { empresa_id: E, correo: 'rh@montajes-demo.com' });
  ok(r.status === 'success' && r.usuario === 'montajes' && r.empresa_id === E, 'le manda su acceso aunque ya esté dada de alta (usuario «' + r.usuario + '»)');
  f = await get('DOC_EMPRESA', { id: E });
  ok(f.invitacion && f.invitacion.correo === 'rh@montajes-demo.com' && f.invitacion.cuenta === 'montajes', 'su ficha dice que todavía no entra');
  const S2 = await pedir(LAL, 'LOGIN', '', { usuario: r.usuario, password: r.clave });
  r = await get('DOC_MIO', {}, S2.token);
  ok(r.resumen.personas === 2 && r.empresa.id === E && r.empresa.correos === 'contacto@montajes-demo.com, rh@montajes-demo.com', 'en su portal está lo que ya había registrado la planta y el correo se agregó a los avisos');
  r = await post('DOC_EMPRESA_GUARDAR', { id: E, activo: 0 });
  r = await post('DOC_INVITAR', { empresa_id: E, correo: 'x@montajes-demo.com' });
  ok(r.status === 'error' && /está desactivada/.test(r.message), 'a una empresa desactivada no se la invita');
  r = await post('DOC_CUMPLE', { empresa_id: E, todo: 'todos' });
  ok(r.status === 'error' && /desactivada/.test(r.message), 'ni se le marca nada');
  ok((await enCaseta(K1)).db, 'y su personal no entra');

  // ── La vista previa: se ve, no se cambia ──
  const vp = (a, p, m) => pedir(LAL, a, 'tok-admin', p, m, { 'X-Vista-Previa': 'rol:PLANTA' });
  r = await vp('DOC_EMPRESAS', {}, 'GET');
  ok(r.status === 'success' && r.empresas.length === 2, 'en la vista previa del administrador de la planta se ven las empresas');
  r = await vp('DOC_CUMPLE', { empresa_id: E2, todo: 'todos' }, 'POST');
  ok(r.http === 403, 'y no se marca nada (403)');
} catch (e) { ok(false, 'error: ' + e.stack); }
console.log(fallas ? '\n✖ ' + fallas + ' fallas' : '\n✔ Todo bien');
process.exit(fallas ? 1 : 0);
