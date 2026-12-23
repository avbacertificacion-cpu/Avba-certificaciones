// Control de asistencia (api/Asistencia.php) contra la API local. Datos inventados.
// El servidor «a las 12:00» de hoy (X-Prueba-Ahora). Cuentas: nomina (administra), lista1 y lista2 (pasan lista).
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const A = 'http://localhost:8794/controlaccesos-cdu/api/index.php';
const D = 'http://localhost:8794/controlaccesos-cdu/descargar.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const dia = n => new Date(new Date(hoy + 'T12:00:00Z').getTime() + n * 86400e3).toISOString().slice(0, 10);
const AYER = dia(-1), ANTIER = dia(-2), MANANA = dia(1);
const H = { 'X-Prueba-Ahora': `${hoy} 12:00:00` };
const llave = u => 'L' + createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);
const get = async (accion, tok, q = {}) => {
  const r = await fetch(A + '?' + new URLSearchParams({ ...q, action: accion }), { headers: { ...H, Authorization: 'Bearer ' + tok } });
  return Object.assign(await r.json(), { _http: r.status });
};
const post = async (accion, tok, payload = {}, ahora = `${hoy} 12:00:00`) => {
  const r = await fetch(A, { method: 'POST', headers: { 'X-Prueba-Ahora': ahora, 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) },
                             body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json(), { _http: r.status });
};
let n = 0;
const uid = () => 'asis-prueba-' + (++n).toString().padStart(4, '0');
const marca = (colaborador_id, estado, capturado, fecha = hoy) => ({ uid: uid(), colaborador_id, estado, fecha, capturado });

(async () => {
  // ── Perfiles: cada quien sólo lo suyo ──
  for (const [tok, accion] of [['tok-lista1', 'LISTAR_ACCESOS'], ['tok-lista1', 'TABLERO'], ['tok-lista1', 'PADRON_CAJA'], ['tok-lista1', 'ASIS_COLABORADORES'],
                               ['tok-lista1', 'ASIS_SEMANA'], ['tok-nomina', 'CUENTAS_LISTAR'], ['tok-nomina', 'TABLERO'], ['tok-nomina', 'LISTAR_ACCESOS'],
                               ['tok-planta', 'ASIS_INICIO'], ['tok-cliente', 'ASIS_INICIO'], ['tok-punto1', 'ASIS_LISTA'], ['tok-medico', 'ASIS_INICIO']]) {
    const r = await get(accion, tok);
    ok(r.status === 'error' && (r._http === 403 || /asistencia|sólo|Sólo/.test(r.message)), `${tok.slice(4)} no puede ${accion}: ${r.message}`);
  }
  let r = await post('ACCESO_REGISTRAR', 'tok-lista1', { uid: 'acc-prueba-0001', tipo: 'entrada', capturado: `${hoy} 08:00:00` });
  ok(r._http === 403, 'quien pasa lista no registra entradas de la caseta');
  r = await get('SESION', 'tok-lista1');
  ok(r.status === 'success' && r.rol === 'ASISTENCIA' && /pase de lista/.test(r.nombre_rol), 'SESION: ' + r.nombre_rol);

  // ── Plantas ──
  r = await post('ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'planta norte' });
  const NORTE = r.id;
  ok(r.status === 'success' && NORTE > 0, r.message);
  const SUR = (await post('ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'Planta Sur' })).id;
  r = await post('ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'PLANTA NORTE' });
  ok(r.status === 'error' && /Ya hay/.test(r.message), 'no se repite una planta: ' + r.message);
  r = await post('ASIS_PLANTA_GUARDAR', 'tok-lista1', { nombre: 'OTRA' });
  ok(r._http === 403, 'quien pasa lista no agrega plantas');

  // ── Colaboradores ──
  const alta = async (numero, nombre, planta_id, puesto = '') => (await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { numero, nombre, planta_id, puesto })).id;
  const N1 = await alta('101', 'ramiro esteban villarreal duarte', NORTE, 'Soldador');
  const N2 = await alta('102', 'LUCIA MENDEZ RIOS', NORTE);
  const N3 = await alta('9', 'PEDRO VEGA CRUZ', NORTE);
  const S1 = await alta('201', 'ERNESTO FABIAN QUINTERO LUGO', SUR);
  ok(N1 && N2 && N3 && S1, 'cuatro colaboradores dados de alta');
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { numero: '101', nombre: 'OTRA PERSONA', planta_id: SUR });
  ok(r.status === 'error' && /ya es de RAMIRO/.test(r.message), 'el número de empleado no se repite: ' + r.message);
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { nombre: 'SIN PLANTA', planta_id: 9999 });
  ok(r.status === 'error', 'sin planta válida no se agrega: ' + r.message);
  r = await post('ASIS_PLANTA_GUARDAR', 'tok-nomina', { id: SUR, activo: false });
  ok(r.status === 'error' && /1 colaborador activo/.test(r.message), 'no se cierra una planta con gente: ' + r.message);
  r = await get('ASIS_COLABORADORES', 'tok-nomina');
  ok(r.colaboradores.map(c => c.numero).join(',') === '9,101,102,201', 'colaboradores en orden de número: ' + r.colaboradores.map(c => c.numero).join(','));

  // ── Cuentas de pase de lista ──
  const id1 = +sql("SELECT id FROM usuarios WHERE usuario = 'lista1'");
  r = await post('ASIS_CUENTA_EDITAR', 'tok-nomina', { id: id1, plantas: [NORTE] });
  ok(r.status === 'success' && /1 planta/.test(r.message), 'lista1 sólo en la planta norte: ' + r.message);
  r = await post('ASIS_CUENTA_CREAR', 'tok-nomina', { usuario: 'lista.sur', nombre: 'Lista Sur', password: 'prueba-local', plantas: [SUR] });
  ok(r.status === 'success', 'nómina crea una cuenta de pase de lista: ' + r.message);
  ok(sql("SELECT rol FROM usuarios WHERE usuario = 'lista.sur'") === 'ASISTENCIA', '…con el perfil de pase de lista');
  r = await post('ASIS_CUENTA_CREAR', 'tok-nomina', { usuario: 'otra.nomina', nombre: 'Otra', password: 'prueba-local', rol: 'NOMINA' });
  ok(r.status === 'error', 'nómina no crea cuentas de nómina: ' + r.message);
  r = await post('ASIS_CUENTA_CREAR', 'tok-nomina', { usuario: 'otro.admin', nombre: 'Otro', password: 'prueba-local', rol: 'ADMIN' });
  ok(r.status === 'error' && !sql("SELECT COUNT(*) FROM usuarios WHERE usuario = 'otro.admin'").startsWith('1'), 'nómina no crea cuentas de Administración');
  const idAdmin = +sql("SELECT id FROM usuarios WHERE usuario = 'admin'");
  r = await post('ASIS_CUENTA_EDITAR', 'tok-nomina', { id: idAdmin, password: 'otra-clave-123' });
  ok(r.status === 'error', 'nómina no cambia la contraseña de Administración: ' + r.message);
  const idNomina = +sql("SELECT id FROM usuarios WHERE usuario = 'nomina'");
  r = await post('ASIS_CUENTA_EDITAR', 'tok-nomina', { id: id1, rol: 'NOMINA' });
  ok(r.status === 'error' && sql(`SELECT rol FROM usuarios WHERE id = ${id1}`) === 'ASISTENCIA', 'nómina no sube de perfil a quien pasa lista');
  r = await post('ASIS_CUENTA_CREAR', 'tok-admin', { usuario: 'nomina.dos', nombre: 'Nomina Dos', password: 'prueba-local', rol: 'NOMINA' });
  ok(r.status === 'success' && sql("SELECT rol FROM usuarios WHERE usuario = 'nomina.dos'") === 'NOMINA', 'Administración sí crea cuentas de nómina');
  r = await get('ASIS_CUENTAS', 'tok-nomina');
  ok(r.cuentas.every(c => c.rol === 'ASISTENCIA') && r.cuentas.some(c => c.usuario === 'lista1' && c.plantas.join() === String(NORTE)), 'nómina sólo ve las cuentas de pase de lista');
  r = await get('ASIS_CUENTAS', 'tok-admin');
  ok(r.cuentas.some(c => c.id === idNomina), 'Administración ve también las de nómina');

  // ── Inicio y lista ──
  r = await get('ASIS_INICIO', 'tok-lista1');
  ok(r.plantas.length === 1 && r.plantas[0].id === NORTE && r.plantas[0].total === 3 && r.administra === false, 'lista1 ve sólo su planta, con 3 colaboradores');
  r = await get('ASIS_INICIO', 'tok-lista2');
  ok(r.plantas.length === 2 && r.todas === true, 'lista2 (sin plantas asignadas) ve todas');
  r = await get('ASIS_LISTA', 'tok-lista1', { planta_id: SUR });
  ok(r.status === 'error' && /no pasa lista/.test(r.message), 'lista1 no abre la planta sur: ' + r.message);
  r = await get('ASIS_LISTA', 'tok-lista1', { planta_id: NORTE, fecha: ANTIER });
  ok(r.status === 'error' && /hoy o de ayer/.test(r.message), 'quien pasa lista no abre listas de antier');
  r = await get('ASIS_LISTA', 'tok-nomina', { planta_id: NORTE, fecha: MANANA });
  ok(r.status === 'error', 'nadie abre la lista de mañana');
  r = await get('ASIS_LISTA', 'tok-lista1', { planta_id: NORTE });
  ok(r.status === 'success' && r.colaboradores.length === 3 && r.colaboradores.every(c => c.estado === ''), 'la lista de hoy: 3 sin marcar');

  // ── Marcar (como la cola del teléfono: varias a la vez) ──
  const m1 = marca(N1, 'A', `${hoy} 07:05:00`), m2 = marca(N2, 'F', `${hoy} 07:06:00`), m3 = marca(S1, 'A', `${hoy} 07:07:00`);
  const m4 = marca(N3, 'A', `${hoy} 07:08:00`, ANTIER), m5 = marca(N3, 'A', `${hoy} 07:09:00`, MANANA), m6 = marca(N3, 'X', `${hoy} 07:10:00`);
  const m7 = marca(N3, 'A', `${hoy} 07:11:00`, AYER);
  r = await post('ASIS_MARCAR', 'tok-lista1', { marcas: [m1, m2, m3, m4, m5, m6, m7] });
  const R = r.resultados || {};
  ok(R[m1.uid]?.ok && R[m2.uid]?.ok, 'marca asistió y no asistió');
  ok(/no pasa lista en la planta/.test(R[m3.uid]?.error || '') && !/ERNESTO/.test(R[m3.uid]?.error || ''), 'en otra planta se rechaza (sin decir de quién es el número): ' + R[m3.uid]?.error);
  ok(/hoy o de ayer/.test(R[m4.uid]?.error || '') && R[m5.uid]?.error && R[m6.uid]?.error, 'antier, mañana y una marca inventada se rechazan');
  ok(R[m7.uid]?.ok, 'la de ayer (que se olvidó) sí se guarda');
  r = await post('ASIS_MARCAR', 'tok-lista1', { marcas: [m1] });
  ok(r.resultados[m1.uid].ok && r.resultados[m1.uid].repetida && sql(`SELECT COUNT(*) FROM asis_marcas WHERE uid = '${m1.uid}'`) === '1', 'la misma marca dos veces no se duplica');

  // La última marca es la que cuenta (por la hora en que se marcó, aunque llegue después)
  const corr = marca(N1, 'F', `${hoy} 09:00:00`);
  await post('ASIS_MARCAR', 'tok-lista2', { marcas: [corr] });
  const vieja = marca(N1, 'A', `${hoy} 08:00:00`);                       // capturada sin señal antes, llega después
  await post('ASIS_MARCAR', 'tok-lista1', { marcas: [vieja] });
  r = await get('ASIS_LISTA', 'tok-lista1', { planta_id: NORTE });
  const porId = Object.fromEntries(r.colaboradores.map(c => [c.id, c]));
  ok(porId[N1].estado === 'F' && porId[N1].por === 'LISTA TODAS' && porId[N1].hora === '09:00', `cuenta la última por hora: ${porId[N1].estado} de ${porId[N1].por} a las ${porId[N1].hora}`);
  ok(porId[N2].estado === 'F' && porId[N3].estado === '', 'N2 no asistió, N3 sin marcar hoy');
  ok(+sql(`SELECT COUNT(*) FROM asis_marcas WHERE colaborador_id = ${N1}`) === 3, 'el historial guarda las 3 marcas de N1');
  const firma = r.firma;
  r = await get('ASIS_LISTA', 'tok-lista1', { planta_id: NORTE, firma });
  ok(r.sin_cambios === true, 'sin cambios: sólo se dice (pocos datos)');
  r = await get('ASIS_INICIO', 'tok-lista1');
  ok(r.plantas[0].asistieron === 0 && r.plantas[0].faltaron === 2 && r.plantas[0].sin_marcar === 1, 'cifras de hoy en el inicio: 0 asistieron, 2 no, 1 sin marcar');

  // ── Llave de subida: lo del teléfono se sube a nombre de quien marcó, aunque su sesión ya no esté ──
  const mL = marca(N3, 'A', `${hoy} 10:00:00`);
  r = await post('ASIS_MARCAR', null, { marcas: [mL], llave_envio: llave('lista1') });
  ok(r.status === 'success' && r.resultados[mL.uid].ok && sql(`SELECT usuario FROM asis_marcas WHERE uid = '${mL.uid}'`) === 'lista1', 'con la llave, sin sesión, a nombre de lista1');
  r = await post('ASIS_MARCAR', null, { marcas: [marca(N3, 'A', `${hoy} 10:01:00`)], llave_envio: 'L' + '0'.repeat(48) });
  ok(r._http === 401 && r.codigo === 'LLAVE', 'una llave inventada no sirve');
  r = await post('ASIS_INICIO', null, { llave_envio: llave('lista1') });
  ok(r._http === 401, 'la llave sólo sirve para mandar marcas');
  // Nómina marca cualquier día (no del futuro)
  const mN = marca(S1, 'A', `${hoy} 11:00:00`, ANTIER);
  r = await post('ASIS_MARCAR', 'tok-nomina', { marcas: [mN] });
  ok(r.resultados[mN.uid].ok, 'nómina corrige la lista de antier');

  // ── Semana ──
  const lunes = sql(`SELECT DATE_SUB('${hoy}', INTERVAL WEEKDAY('${hoy}') DAY)`);
  r = await get('ASIS_SEMANA', 'tok-nomina', { desde: ANTIER });
  const f1 = r.colaboradores.find(c => c.id === N1), fS = r.colaboradores.find(c => c.id === S1), f3 = r.colaboradores.find(c => c.id === N3);
  ok(r.dias.length === 7 && r.desde === ANTIER && r.dias[0].fecha === ANTIER, 'la semana son 7 días desde la fecha elegida');
  ok(f1.marcas[hoy] === 'F' && f1.faltas === 1 && f1.asistencias === 0 && f1.sin_marcar === 0, `N1: falta hoy; antier y ayer no cuentan como sin marcar (se dio de alta hoy): ${f1.sin_marcar}`);
  sql(`UPDATE asis_colaboradores SET creado = '${ANTIER} 08:00:00' WHERE id = ${N1}`);
  r = await get('ASIS_SEMANA', 'tok-nomina', { desde: ANTIER });
  ok(r.colaboradores.find(c => c.id === N1).sin_marcar === 2, 'dado de alta antier: antier y ayer sin marcar');
  ok(f3.marcas[AYER] === 'A' && f3.marcas[hoy] === 'A' && f3.asistencias === 2, 'N3: asistió ayer y hoy');
  ok(fS.marcas[ANTIER] === 'A' && fS.asistencias === 1, 'S1: asistió antier (la corrigió nómina)');
  ok(r.dias.filter(d => d.futuro).length === 4 && r.totales.asistencias === 3 && r.totales.faltas === 2, `totales: ${r.totales.asistencias} asistencias, ${r.totales.faltas} faltas`);
  r = await get('ASIS_SEMANA', 'tok-nomina', {});
  // La semana de la nómina es de domingo a sábado (respuesta del usuario; INICIO_NOMINA)
  const domingo = sql(`SELECT DATE_SUB('${hoy}', INTERVAL DAYOFWEEK('${hoy}') - 1 DAY)`);
  ok(r.desde === domingo, `sin fecha, la semana empieza el domingo, la de la nómina (${r.desde})`);
  r = await get('ASIS_SEMANA', 'tok-nomina', { desde: ANTIER, planta_id: SUR });
  ok(r.colaboradores.length === 1 && r.colaboradores[0].id === S1, 'semana de una sola planta');

  // Baja: ya no sale en la lista, pero su historial sí en la semana
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: N2, activo: false });
  ok(r.status === 'success' && /baja/.test(r.message), r.message);
  r = await get('ASIS_LISTA', 'tok-lista1', { planta_id: NORTE, fecha: AYER });
  ok(!r.colaboradores.some(c => c.id === N2), 'dado de baja: no sale en la lista de ayer (no tenía marca)');
  r = await get('ASIS_LISTA', 'tok-lista1', { planta_id: NORTE });
  ok(r.colaboradores.some(c => c.id === N2 && c.estado === 'F' && c.activo === false), '…pero sí en la de hoy, donde ya tenía marca');
  r = await get('ASIS_SEMANA', 'tok-nomina', { desde: ANTIER });
  ok(r.colaboradores.some(c => c.id === N2 && !c.activo && c.faltas === 1 && c.sin_marcar === 0), 'en la semana sale con su falta (y sin contarle días sin marcar)');

  // ── Excel de la semana ──
  r = await post('ASIS_SEMANA_EXCEL', 'tok-nomina', { desde: ANTIER });
  ok(r.status === 'success' && /^descargar\.php\?tipo=asistencia&f=ASISTENCIA_/.test(r.url), 'Excel de la semana: ' + r.archivo);
  let x = await fetch(`http://localhost:8794/controlaccesos-cdu/${r.url}&token=tok-nomina`);
  const bytes = Buffer.from(await x.arrayBuffer());
  ok(x.status === 200 && bytes.slice(0, 2).toString() === 'PK', 'nómina lo descarga (.xlsx)');
  x = await fetch(`http://localhost:8794/controlaccesos-cdu/${r.url}&token=tok-lista1`);
  ok(x.status === 403, 'quien pasa lista no lo descarga');
  x = await fetch(`${D}?tipo=personal&f=x.xlsx&token=tok-nomina`);
  ok(x.status === 403, 'nómina no descarga nada más');
  const xml = execSync(`python3 -c "import zipfile,sys,io; z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())); print(z.read('xl/worksheets/sheet1.xml').decode()); print(z.read('xl/worksheets/sheet2.xml').decode())"`, { input: bytes }).toString();
  ok(/RAMIRO ESTEBAN VILLARREAL DUARTE/.test(xml) && /LUCIA MENDEZ RIOS \(BAJA\)/.test(xml) && /No asistió/.test(xml) && /LISTA TODAS/.test(xml) && />Llegó</.test(xml), 'el Excel trae la semana y el historial de marcas (con cuándo llegó cada una)');

  // ── Con la llave (sin sesión) nadie reescribe días pasados: tampoco nómina ──
  const mLN = marca(S1, 'F', `${hoy} 11:30:00`, ANTIER);
  r = await post('ASIS_MARCAR', null, { marcas: [mLN], llave_envio: llave('nomina') });
  ok(/hoy o de ayer/.test(r.resultados[mLN.uid]?.error || ''), 'con la llave, nómina tampoco cambia la lista de antier');
  // Un reloj adelantado no le gana a una corrección: la hora se queda en la de llegada
  const mF = marca(N3, 'A', `${hoy} 12:10:00`);
  await post('ASIS_MARCAR', 'tok-lista1', { marcas: [mF] });
  ok(sql(`SELECT capturado FROM asis_marcas WHERE uid = '${mF.uid}'`) === `${hoy} 12:00:00`, 'una hora en el futuro se queda en la hora en que llegó');
  // Una marca que ya llegó se reconoce aunque ahora se rechazaría
  r = await post('ASIS_MARCAR', 'tok-lista1', { marcas: [m1] }, `${hoy} 12:05:00`);
  ok(r.resultados[m1.uid].repetida === true, 'la que ya llegó responde «ya estaba» antes de revisar nada más');

  // Dado de baja (a las 12:00): lo marcado antes de la baja (sin señal) sí llega; lo de después, no
  const b1 = marca(N2, 'A', `${hoy} 11:40:00`), b2 = marca(N2, 'A', `${hoy} 12:20:00`);
  r = await post('ASIS_MARCAR', 'tok-lista1', { marcas: [b1, b2] }, `${hoy} 12:30:00`);
  ok(r.resultados[b1.uid].ok && /dada de baja/.test(r.resultados[b2.uid].error || ''), 'de baja: llega lo de antes de la baja, no lo de después');

  // Lo cambiaron de planta mientras el teléfono estaba sin señal: la marca va a la planta donde estaba a esa hora
  const N4 = await alta('104', 'JULIAN ANDRES CASTANEDA OROZCO', NORTE);
  await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: N4, planta_id: SUR }, `${hoy} 12:00:00`);
  const p1 = { ...marca(N4, 'A', `${hoy} 11:50:00`), planta_id: NORTE }, p2 = { ...marca(N4, 'F', `${hoy} 12:20:00`), planta_id: NORTE };
  r = await post('ASIS_MARCAR', 'tok-lista1', { marcas: [p1, p2] }, `${hoy} 12:30:00`);
  ok(r.resultados[p1.uid].ok && sql(`SELECT planta_id FROM asis_marcas WHERE uid = '${p1.uid}'`) === String(NORTE), 'marcado antes del cambio: llega y queda en la planta norte');
  ok(/no pasa lista/.test(r.resultados[p2.uid].error || ''), 'marcado después del cambio: ya no es de su planta');
  const p3 = { ...marca(N4, 'A', `${hoy} 11:55:00`), planta_id: 99999 };
  r = await post('ASIS_MARCAR', 'tok-lista2', { marcas: [p3] }, `${hoy} 12:30:00`);
  ok(r.resultados[p3.uid].ok && sql(`SELECT planta_id FROM asis_marcas WHERE uid = '${p3.uid}'`) === String(NORTE), 'la planta que diga el teléfono no cuenta: queda la que tenía a esa hora');
  // Editar a alguien de otra planta (sin cambiarlo de planta) no le abre la puerta a quien pasa lista en otra
  await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: S1, puesto: 'Montador' }, `${hoy} 12:00:00`);
  const p4 = { ...marca(S1, 'F', `${hoy} 11:00:00`), planta_id: NORTE };
  r = await post('ASIS_MARCAR', 'tok-lista1', { marcas: [p4] }, `${hoy} 12:30:00`);
  ok(/no pasa lista/.test(r.resultados[p4.uid].error || ''), 'una hora atrasada y otra planta en la marca no sirven para marcar a gente de otra planta');
  // Cada quien sale en una sola lista: el que se cambió hoy, en la de ahora (con la marca que trae)
  r = await get('ASIS_LISTA', 'tok-nomina', { planta_id: NORTE });
  const enNorte = r.colaboradores.some(c => c.id === N4);
  r = await get('ASIS_LISTA', 'tok-nomina', { planta_id: SUR });
  const n4Sur = r.colaboradores.find(c => c.id === N4);
  ok(!enNorte && n4Sur && n4Sur.estado === 'A', 'quien se cambió de planta hoy sale sólo en la de ahora, con su marca');
  r = await get('ASIS_INICIO', 'tok-nomina');
  const cuenta = Object.fromEntries(r.plantas.map(p => [p.id, p.total]));
  r = await get('ASIS_LISTA', 'tok-nomina', { planta_id: NORTE });
  const largoNorte = r.colaboradores.length;
  ok(cuenta[NORTE] === 3 && largoNorte === 3 && cuenta[SUR] === 2, `el inicio cuenta lo mismo que las listas: norte ${cuenta[NORTE]} (2 activos + 1 de baja con marca hoy), sur ${cuenta[SUR]}`);

  // Plantas de una cuenta: una que no existe no se guarda como «todas»
  r = await post('ASIS_CUENTA_EDITAR', 'tok-nomina', { id: id1, plantas: [99999] });
  ok(r.status === 'error' && sql(`SELECT GROUP_CONCAT(planta_id) FROM asis_cuenta_plantas WHERE usuario_id = ${id1}`) === String(NORTE), 'una planta que no existe: error y se queda como estaba');
  r = await post('ASIS_CUENTA_CREAR', 'tok-nomina', { usuario: 'lista.mal', nombre: 'Lista Mal', password: 'prueba-local', plantas: ['x'] });
  ok(r.status === 'error' && sql("SELECT COUNT(*) FROM usuarios WHERE usuario = 'lista.mal'") === '0', '…y al crear, no se crea la cuenta');

  // La semana con bajas: se cuentan sin marcar los días entre el alta y la baja
  sql(`UPDATE asis_colaboradores SET creado = '${ANTIER} 08:00:00' WHERE id = ${N2}`);
  const N5 = await alta('105', 'MARIO ALBERTO SOTO PINEDA', NORTE);
  sql(`UPDATE asis_colaboradores SET creado = '${ANTIER} 08:00:00' WHERE id = ${N5}`);
  await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: N5, activo: false }, `${AYER} 12:00:00`);      // baja ayer
  await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: N5, nombre: 'MARIO ALBERTO SOTO PINEDA JR' });   // hoy le corrigen el nombre
  ok(sql(`SELECT DATE(actualizado) FROM asis_colaboradores WHERE id = ${N5}`) === AYER, 'corregir a alguien de baja no le mueve la fecha de baja');
  r = await get('ASIS_SEMANA', 'tok-nomina', { desde: ANTIER });
  const s2 = r.colaboradores.find(c => c.id === N2), s5 = r.colaboradores.find(c => c.id === N5);
  ok(s2 && s2.sin_marcar === 2 && s2.marcas[hoy] === 'A', `de baja hoy con alta antier: antier y ayer sin marcar (${s2 && s2.sin_marcar}); hoy su última marca`);
  ok(s5 && s5.sin_marcar === 1 && s5.baja === AYER, `dado de baja ayer sin ninguna marca: sólo antier sin marcar (${s5 && s5.sin_marcar})`);
  // Quien administra lo ve en la lista de antier para corregirlo; quien pasa lista, no (ya está de baja)
  r = await get('ASIS_LISTA', 'tok-nomina', { planta_id: NORTE, fecha: ANTIER });
  ok(r.colaboradores.some(c => c.id === N5 && c.activo === false), 'nómina ve en la lista de antier a quien se dio de baja después, para corregir');
  r = await get('ASIS_LISTA', 'tok-lista1', { planta_id: NORTE, fecha: AYER });
  ok(!r.colaboradores.some(c => c.id === N5), 'quien pasa lista no lo ve');
  const c5 = marca(N5, 'A', `${hoy} 11:30:00`, ANTIER);
  r = await post('ASIS_MARCAR', 'tok-nomina', { marcas: [c5] });
  r = await get('ASIS_SEMANA', 'tok-nomina', { desde: ANTIER });
  ok(r.colaboradores.find(c => c.id === N5).sin_marcar === 0, 'nómina le corrige antier y ya no queda sin marcar');
  r = await get('ASIS_SEMANA', 'tok-nomina', { desde: dia(-14) });
  ok(!r.colaboradores.some(c => c.id === N5), '…pero no en una semana anterior a su alta');

  // ── La planta norte se cierra cuando ya no tiene gente ──
  for (const id of [N1, N3]) await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id, planta_id: SUR });
  r = await get('ASIS_LISTA', 'tok-lista2', { planta_id: NORTE });
  ok(r.status === 'success', 'antes de cerrarla, lista2 (todas) abre la norte');
  r = await post('ASIS_PLANTA_GUARDAR', 'tok-nomina', { id: NORTE, activo: false });
  ok(r.status === 'success' && /cerrada/.test(r.message), r.message);
  r = await get('ASIS_INICIO', 'tok-lista1');
  ok(r.plantas.length === 0, 'lista1 ya no tiene plantas abiertas para pasar lista');
  r = await get('ASIS_LISTA', 'tok-lista2', { planta_id: NORTE });
  ok(r.status === 'error' && /cerrada/.test(r.message), 'una planta cerrada no se abre para pasar lista: ' + r.message);
  r = await get('ASIS_LISTA', 'tok-nomina', { planta_id: NORTE });
  ok(r.status === 'success', '…nómina sí la consulta (su historial)');
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: N2, activo: true });
  ok(r.status === 'error' && /cerrada/.test(r.message), 'no se reactiva a alguien en una planta cerrada: ' + r.message);
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: N2, activo: true, planta_id: SUR });
  ok(r.status === 'success', '…sí cambiándolo a una planta abierta');

  console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
