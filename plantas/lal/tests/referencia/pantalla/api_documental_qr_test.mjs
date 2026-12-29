// EL QR DE CADA PERSONA EN EL CONTROL DOCUMENTAL (LAL; api/Documental.php, cuidado 51). Pedido del usuario (21/12/2026): «el cliente deberá poder
// descargar el QR de su personal una vez que haya llenado los datos básicos: nombre, puesto… Aun cuando le haga falta la documentación, ya podrá
// generar su QR… el ingreso se le negará si no tiene toda la documentación… los códigos QR son únicos e intransferibles. Si… ya anexó el
// nombre de Pedro y se equivocó y lo borró y lo cambió, dame una propuesta». Con su nombre y su puesto hay QR; un número es de una sola persona
// para siempre: corregir su nombre lo conserva; el nombre de OTRA persona apaga el QR de antes y le da uno nuevo a la nueva.
// Con las TRES plantas (plantas.sh). Personas inventadas.
import { execSync } from 'node:child_process';
import listas from './lista_tipica.js';
const { listaTipica } = listas;

const B = 'http://localhost:8796/', LAL = B + 'controlaccesos-lal/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_lal -e "${q}"`).toString().trim();
const pedir = async (accion, tok, payload = {}, metodo = 'POST', extra = {}) => {
  const h = Object.assign({}, tok ? { Authorization: 'Bearer ' + tok } : {}, extra);
  const r = metodo === 'GET' ? await fetch(LAL + 'api/index.php?' + new URLSearchParams({ ...payload, action: accion }), { headers: h })
    : await fetch(LAL + 'api/index.php', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, h), body: JSON.stringify({ action: accion, payload }) });
  const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch (e) {}
  return Object.assign(j, { http: r.status });
};
const caseta = async c => { const r = await pedir('PERSONA_EN_LINEA', 'tok-punto1', { id: c }, 'GET'); const q = r.persona && r.persona[3]; return { nombre: r.persona && r.persona[1], db: q && q.db, falta: ((q && q.dc) || []).filter(x => x[1] !== 'ok').length }; };

try {
  let r;
  await listaTipica(LAL);
  r = await pedir('DOC_EMPRESA_GUARDAR', 'tok-planta', { nombre: 'Montajes Demo', usuario: 'montajes.demo', password: 'Montajes2026' });
  const E = r.id, P = (await pedir('LOGIN', '', { usuario: 'montajes.demo', password: 'Montajes2026' })).token;
  r = await pedir('DOC_EMPRESA_GUARDAR', 'tok-planta', { nombre: 'Golfo Demo', usuario: 'golfo.demo', password: 'GolfoDemo2026' });
  const OTRA = (await pedir('LOGIN', '', { usuario: 'golfo.demo', password: 'GolfoDemo2026' })).token;
  const guardar = (p, t = P) => pedir('DOC_PERSONA_GUARDAR', t, p);

  // ── Con el nombre y el puesto basta ──
  r = await guardar({ nombre: 'Pedro Ramírez Soto' });
  ok(r.status === 'error' && /puesto/.test(r.message), 'sin puesto no se registra: «' + r.message + '»');
  r = await guardar({ nombre: 'Pedro Ramírez Soto', puesto: 'Soldador' });
  const PEDRO = r.persona;
  ok(r.status === 'success' && PEDRO.carnet === 'LAL-0001' && PEDRO.curp === '' && /ya puedes descargar su QR/.test(r.message) && !/INE|licencia|pasaporte/.test(r.message), 'con su nombre y su puesto ya tiene su QR LAL-0001: «' + r.message + '»');
  r = await pedir('DOC_QR', P, { id: PEDRO.id }, 'GET');
  ok(r.status === 'success' && r.carnet === 'LAL-0001' && r.nombre === 'PEDRO RAMÍREZ SOTO'.normalize('NFC') || r.nombre === 'PEDRO RAMIREZ SOTO', 'el QR para descargar trae su número y su nombre (' + r.nombre + ')');
  ok(r.puesto === 'SOLDADOR' && r.empresa === 'Montajes Demo' && r.planta === 'La Laguna' && r.n >= 21 && /^M/.test(r.d), 'con su puesto, su empresa y el dibujo del QR');
  let c = await caseta('00001');
  ok(/PEDRO/.test(c.nombre) && c.falta === 12, 'en la caseta: su QR se conoce, pero le faltan 12 documentos (no entra)');
  ok((await pedir('DOC_QR', OTRA, { id: PEDRO.id }, 'GET')).status === 'error', 'otra empresa no lo descarga');
  ok((await pedir('DOC_QR', 'tok-planta', { id: PEDRO.id }, 'GET')).status === 'success' && (await pedir('DOC_QR', 'tok-punto1', { id: PEDRO.id }, 'GET')).http === 403, 'el administrador de la planta sí; el guardia no (403)');
  ok((await pedir('DOC_QR', 'tok-admin', { id: PEDRO.id }, 'GET', { 'X-Vista-Previa': 'rol:PLANTA' })).status === 'success', 'en la vista previa se ve');
  r = await guardar({ id: PEDRO.id, curp: 'MALA' });
  ok(r.status === 'error', 'si se escribe una CURP, se revisa');

  // ── Corregir su nombre conserva el QR ──
  r = await guardar({ id: PEDRO.id, nombre: 'Pedro Ramires Soto', puesto: 'Soldador' });
  ok(r.status === 'success' && r.persona.id === PEDRO.id && r.persona.carnet === 'LAL-0001', 'un error de dedo en el nombre: el mismo QR');
  await guardar({ id: PEDRO.id, nombre: 'Pedro Ramírez Soto', puesto: 'Soldador' });
  r = await guardar({ id: PEDRO.id, nombre: 'Pedro Luis Ramírez Soto', puesto: 'Soldador' });
  ok(r.status === 'success' && r.persona.carnet === 'LAL-0001' && /PEDRO LUIS/.test((await caseta('00001')).nombre), 'un nombre que faltaba: el mismo QR, y la caseta ya lo dice');

  // ── El nombre de OTRA persona no se queda con el QR de Pedro ──
  r = await guardar({ id: PEDRO.id, nombre: 'Juan Carlos Mendoza Ríos', puesto: 'Pintor', curp: '' });
  ok(r.codigo === 'OTRA_PERSONA' && r.carnet === 'LAL-0001' && r.puede_misma === false && /no se le pasa a nadie más/.test(r.message), 'escribir a Juan en lugar de Pedro pregunta: «' + r.message + '»');
  ok(/PEDRO/.test((await caseta('00001')).nombre), 'y mientras no se confirme nada cambia');
  r = await guardar({ id: PEDRO.id, nombre: 'Juan Carlos Mendoza Ríos', puesto: 'Pintor', misma_persona: 1 });
  ok(r.codigo === 'OTRA_PERSONA', 'la empresa no puede decir que es la misma persona');
  await pedir('DOC_CUMPLE', 'tok-planta', { empresa_id: E, todo: 'todos' });
  ok((await caseta('00001')).falta === 0, '(Pedro ya cumple con todo: entra)');
  r = await guardar({ id: PEDRO.id, nombre: 'Pedro Luis Ramírez Sotto', puesto: 'Soldador' });
  ok(r.status === 'error' && /los corrige AVBA/.test(r.message), 'con sus documentos ya aprobados, la empresa ya no corrige su nombre: «' + r.message + '»');
  r = await guardar({ id: PEDRO.id, nombre: 'Juan Carlos Mendoza Ríos', puesto: 'Pintor', otra_persona: 1 });
  const JUAN = r.persona;
  ok(r.status === 'success' && JUAN.id !== PEDRO.id && JUAN.carnet === 'LAL-0002' && r.reemplazo.carnet === 'LAL-0001', 'al confirmar, Juan recibe su propio QR: «' + r.message + '»');
  c = await caseta('00001');
  ok(/PEDRO/.test(c.nombre) && /SU QR YA NO SIRVE/.test(c.db), 'el QR impreso de Pedro sigue siendo de Pedro y ya no abre: «' + c.db + '»');
  c = await caseta('00002');
  ok(/JUAN CARLOS/.test(c.nombre) && c.falta === 4 && JUAN.curp === '', 'y a Juan le faltan sus documentos: no hereda los de Pedro');
  r = await pedir('DOC_QR', P, { id: PEDRO.id }, 'GET');
  ok(r.status === 'error' && /ya no sirve/.test(r.message), 'el QR de Pedro ya no se descarga');
  ok(/en su lugar se registró a JUAN CARLOS/.test(sql(`SELECT baja_por FROM doc_personas WHERE id = ${PEDRO.id}`)), 'queda anotado por qué se dio de baja');

  // ── Regresa Pedro: su mismo QR ──
  r = await guardar({ nombre: 'Pedro Luis Ramírez Soto', puesto: 'Soldador' });
  ok(r.codigo === 'MISMO_NOMBRE' && /Reactivar/.test(r.message), 'registrar a Pedro otra vez avisa que está dado de baja: «' + r.message.slice(0, 90) + '…»');
  r = await pedir('DOC_PERSONA_BAJA', P, { id: PEDRO.id, activo: 1 });
  ok(r.status === 'success' && /su mismo QR \(LAL-0001\)/.test(r.message) && !(await caseta('00001')).db, 'al reactivarlo vuelve con su mismo QR');
  r = await pedir('DOC_PERSONA_BAJA', P, { id: PEDRO.id, activo: 0 });
  ok(/LAL-0001 ya no sirve/.test(r.message), 'darlo de baja lo apaga: «' + r.message + '»');
  // (revisión del 22/12) de baja tampoco cambia de dueño: ni la empresa ni la planta lo renombran para después «Reactivar»
  for (const [t, q] of [[P, 'la empresa'], ['tok-planta', 'la planta']]) {
    r = await guardar({ id: PEDRO.id, nombre: 'María López Díaz', puesto: 'Pintora' }, t);
    ok(r.codigo === 'OTRA_PERSONA' && /PEDRO/.test((await caseta('00001')).nombre), 'dado de baja, ' + q + ' no le pone el nombre de alguien más (pregunta)');
  }
  r = await guardar({ nombre: 'Rosa Elena Díaz Cruz', puesto: 'Ayudante' });
  ok(r.persona.carnet === 'LAL-0003', 'la siguiente persona recibe otro número: el de Pedro no se vuelve a usar');
  r = await guardar({ nombre: 'Rosa Elena Díaz Cruz', puesto: 'Ayudante' });
  ok(r.codigo === 'MISMO_NOMBRE', 'el mismo nombre dos veces pregunta');
  r = await guardar({ nombre: 'Rosa Elena Díaz Cruz', puesto: 'Ayudante', aunque: 1 });
  ok(r.status === 'success' && r.persona.carnet === 'LAL-0004', 'y si es otra persona que se llama igual, recibe el suyo');

  // ── Tampoco en varias correcciones seguidas: el nombre nuevo se compara con todos los que ha tenido ese QR ──
  const pasos = async (l, t = P) => { let id = 0, x; for (const nombre of l) { x = await guardar(Object.assign({ nombre, puesto: 'Ayudante' }, id ? { id } : {}), t); if (x.persona) id = x.persona.id; } return x; };
  r = await pasos(['Luis Torres Mena', 'Luis Torres Mena Ana Cruz Gil', 'Ana Cruz Gil']);
  ok(r.codigo === 'OTRA_PERSONA', 'Luis → «Luis… Ana Cruz Gil» → Ana: se detecta');
  r = await pasos(['Hugo López', 'Hugo López García', 'Hugo López', 'Hugo López Martínez']);
  ok(r.codigo === 'OTRA_PERSONA', '«López García» → «López» → «López Martínez»: también');
  r = await pasos(['Jesús Ramires', 'Jesús Ramírez', 'Jesús Ramírez Soto']);
  ok(r.status === 'success' && r.persona.nombre === 'JESUS RAMIREZ SOTO', 'corregir una letra y después completar su apellido sí es la misma persona');

  // ── Un error de captura grande que sí es la misma persona (AVBA o la planta) ──
  r = await guardar({ id: JUAN.id, nombre: 'Carlos Alberto Mejía Luna', puesto: 'Pintor' }, 'tok-planta');
  ok(r.codigo === 'OTRA_PERSONA' && r.puede_misma === true, 'a la planta le pregunta si es la misma');
  r = await guardar({ id: JUAN.id, nombre: 'Carlos Alberto Mejía Luna', puesto: 'Pintor', misma_persona: 1 }, 'tok-planta');
  ok(r.status === 'success' && r.persona.id === JUAN.id && r.persona.carnet === 'LAL-0002', 'y si lo confirma, conserva su QR');
  r = await guardar({ id: JUAN.id, nombre: 'Carlos Alberto Mejía Lunna', puesto: 'Pintor' });
  ok(r.status === 'success' && r.persona.carnet === 'LAL-0002', 'confirmado por la planta, la empresa sigue corrigiendo ese nombre');

  // ── La nota interna y la lista vacía ──
  await pedir('DOC_EMPRESA_GUARDAR', 'tok-planta', { id: E, nota: 'NOTA INTERNA de prueba' });
  r = await pedir('DOC_PERSONA', P, { id: JUAN.id }, 'GET');
  ok(r.status === 'success' && !JSON.stringify(r).includes('NOTA INTERNA') && (await pedir('DOC_PERSONA', 'tok-planta', { id: JUAN.id }, 'GET')).empresa.nota === 'NOTA INTERNA de prueba', 'la nota de la planta no le llega a la empresa');
  for (const t of (await pedir('DOC_TIPOS', 'tok-admin', {}, 'GET')).tipos) await pedir('DOC_TIPO_GUARDAR', 'tok-admin', { id: t.id, activo: 0 });
  r = await pedir('DOC_PERSONA', P, { id: JUAN.id }, 'GET');
  c = await caseta('00002');
  ok(r.persona.acceso.entra === false && /TODAVÍA NO DEFINE/.test(c.db), 'sin ningún documento en la lista nadie entra: «' + c.db + '»');
  ok(sql('SELECT COUNT(DISTINCT codigo) = COUNT(*) FROM doc_personas') === '1', 'ningún número está en dos personas');
} catch (e) { ok(false, 'error: ' + e.stack); }
console.log(fallas ? '\n✖ ' + fallas + ' fallas' : '\n✔ Todo bien');
process.exit(fallas ? 1 : 0);
