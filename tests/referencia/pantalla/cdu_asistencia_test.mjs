// La asistencia de AVBA en CDU (la planta que pone sus IDs y lee QR), de punta a punta: el personal de AVBA de la base con
// sus IDs 10001… se agrega solo a la planta «CDU» con su credencial ligada; a quien no tiene credencial se le da una
// («Darles credencial»: ASIS_CREDENCIAL_NUEVA, siguiente ID, empresa de AVBA, ligada); su entrada por la caseta cuenta como
// asistencia; Nómina imprime los QR de su personal (y sólo ésos). ATC no cambia. Contra las dos plantas
// (tests/referencia/plantas.sh). Personas inventadas; la hora es la real (la del registro de la caseta también).
import { execSync } from 'node:child_process';
const B = 'http://localhost:8796/';
const CDU = B + 'controlaccesos-cdu/api/index.php', ATC = B + 'controlaccesos/api/index.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = (base, q) => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const cdu = q => sql('ca_prueba_cdu', q);
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const LUNES = new Date(new Date(hoy + 'T12:00:00Z').getTime() - ((new Date(hoy + 'T12:00:00Z').getUTCDay() + 6) % 7) * 86400e3).toISOString().slice(0, 10);
const pide = async (api, accion, tok, payload = {}, metodo = 'POST') => {
  const r = metodo === 'GET'
    ? await fetch(api + '?' + new URLSearchParams({ ...payload, action: accion }), { headers: { Authorization: 'Bearer ' + tok } })
    : await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) });
  const t = await r.text();
  try { return Object.assign(JSON.parse(t), { _http: r.status }); } catch (e) { return { _http: r.status, _texto: t.slice(0, 300) }; }
};
const base = (nombre, empresa, cargo) => pide(CDU, 'PADRON_GUARDAR', 'tok-admin', { codigo: '', nombre, empresa, cargo });
const nuevas = (payload, tok = 'tok-nomina', api = CDU) => pide(api, 'ASIS_CREDENCIAL_NUEVA', tok, payload);
const qr = (payload, tok = 'tok-nomina') => pide(CDU, 'QR_ETIQUETAS', tok, payload);
const colabs = (api = CDU) => pide(api, 'ASIS_COLABORADORES', 'tok-nomina', {}, 'GET');
const de = (r, nombre) => (r.colaboradores || []).filter(c => c.nombre === nombre)[0] || {};

(async () => {
  try {
    // ── La base de CDU (los IDs los pone el sistema): tres de AVBA y un contratista ──
    for (const [n, e, c] of [['RAMIRO ESTEBAN VILLARREAL DUARTE', 'AVBA INSPECTIONS', 'SUPERVISOR'], ['LUCIA FERNANDA OCHOA MIRELES', 'AVBA ICM', 'CONTROL DE ACCESOS'],
                             ['TOMAS ADRIAN PENA ROJO', 'AVBA INSPECTIONS', 'TUM'], ['GERARDO IVAN SOLIS MEZA', 'MONTAJES DEL GOLFO', 'AYUDANTE']]) await base(n, e, c);
    ok(cdu("SELECT GROUP_CONCAT(codigo ORDER BY codigo) FROM personal") === '10001,10002,10003,10004', 'la base de CDU con sus IDs 10001 a 10004 (3 de AVBA y un contratista)');

    // ── Al abrir el control de asistencia, el personal de AVBA de la base se agrega solo, en la planta «CDU» ──
    let r = await colabs();
    ok(r.status === 'success' && (r.colaboradores || []).map(c => c.nombre).sort().join('|') === 'LUCIA FERNANDA OCHOA MIRELES|RAMIRO ESTEBAN VILLARREAL DUARTE|TOMAS ADRIAN PENA ROJO',
       'los 3 de AVBA son colaboradores (el contratista no)');
    ok((r.colaboradores || []).every(c => c.planta === 'CDU') && cdu('SELECT GROUP_CONCAT(nombre) FROM asis_plantas') === 'CDU', 'en la planta «CDU» (la de las reglas de la planta), que se creó sola');
    ok(de(r, 'RAMIRO ESTEBAN VILLARREAL DUARTE').credenciales?.join() === '10001' && de(r, 'LUCIA FERNANDA OCHOA MIRELES').credenciales?.join() === '10002'
       && cdu(`SELECT CONCAT(origen, '|', LEFT(desde, 10)) FROM asis_credenciales WHERE clave = '10001'`) === `auto|${LUNES}`, 'cada uno con su credencial (su ID de CDU) ligada sola desde el lunes');
    ok(r.ids_automaticos === true && r.qr === true && r.sin_credencial === 0, 'la pantalla sabe que en CDU los IDs los pone el sistema y se leen con QR');
    const PLANTA = de(r, 'RAMIRO ESTEBAN VILLARREAL DUARTE').planta_id;
    const ra = await colabs(ATC);
    ok(ra.status === 'success' && !(ra.colaboradores || []).length && ra.ids_automaticos === false && ra.qr === false, 'ATC no ve nada de CDU (su propia base) y ahí el ID es el del cliente');

    // ── Personal de AVBA que no está en la base de CDU (del Excel de altas o agregado a mano) ──
    const alta = async (nombre, puesto) => (await pide(CDU, 'ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { nombre, puesto, planta_id: PLANTA })).id;
    const NORMA = await alta('NORMA ISELA TREVIÑO GARZA', 'CONTROL DE ACCESOS');
    const HECTOR = await alta('HECTOR IVAN SALAS RUIZ', 'TUM');
    const GERARDO = await alta('GERARDO IVAN SOLIS MEZA', 'SUPERVISOR');            // se llama como el contratista de la base
    const ROSA = await alta('ROSA ELENA GALVAN MORA', 'TUM');
    await pide(CDU, 'ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: ROSA, nombre: 'ROSA ELENA GALVAN MORA', puesto: 'TUM', planta_id: PLANTA, activo: 0 });
    r = await colabs();
    ok(r.sin_credencial === 3 && de(r, 'ROSA ELENA GALVAN MORA').activo === false, '3 colaboradores activos sin credencial (y una dada de baja)');

    // ── Revisar: quién recibe qué ID ──
    const antes = cdu("SELECT valor FROM ca_ajustes WHERE clave = 'padron_version'");
    r = await nuevas({});
    ok(r.status === 'success' && r.modo === 'revisar' && (r.nuevas || []).map(x => x.nombre + '=' + x.codigo).join('|') === 'HECTOR IVAN SALAS RUIZ=10005|NORMA ISELA TREVIÑO GARZA=10006',
       'revisar: los que no están en la base reciben los siguientes IDs, en el orden de sus nombres: ' + (r.nuevas || []).map(x => x.codigo).join());
    const g = (r.en_base || [])[0] || {};
    ok((r.en_base || []).length === 1 && g.nombre === 'GERARDO IVAN SOLIS MEZA' && g.candidatos?.[0]?.id === '10004' && g.candidatos?.[0]?.empresa === 'MONTAJES DEL GOLFO',
       'quien se llama como alguien de la base no recibe otra sola: se dice a quién se parece (ID 10004, MONTAJES DEL GOLFO)');
    ok(r.empresa === 'AVBA INSPECTIONS', 'entran con la empresa de AVBA que más se repite en la base: ' + r.empresa);
    ok(cdu('SELECT COUNT(*) FROM personal') === '4' && cdu('SELECT COUNT(*) FROM asis_credenciales') === '3' && cdu("SELECT valor FROM ca_ajustes WHERE clave = 'padron_version'") === antes,
       'revisar no cambia nada');

    // ── Darles credencial ──
    r = await nuevas({ modo: 'aplicar' });
    ok(r.status === 'success' && (r.nuevas || []).map(x => x.codigo).join() === '10005,10006' && r.qr === '10005,10006'
       && /^Listo: 2 credenciales nuevas, la 10005 y la 10006\. Imprime sus QR/.test(r.message), 'les da su credencial: ' + r.message);
    ok(cdu("SELECT CONCAT_WS('|', codigo, nombre, empresa, cargo) FROM personal WHERE clave = '10005'") === '10005|HECTOR IVAN SALAS RUIZ|AVBA INSPECTIONS|TUM'
       && cdu("SELECT CONCAT_WS('|', codigo, nombre, empresa, cargo) FROM personal WHERE clave = '10006'") === '10006|NORMA ISELA TREVIÑO GARZA|AVBA INSPECTIONS|CONTROL DE ACCESOS',
       'entran a la base del personal con su ID, su nombre, la empresa de AVBA y su puesto');
    ok(cdu(`SELECT CONCAT_WS('|', colaborador_id, origen, LEFT(desde, 10), vigente, nombre_base) FROM asis_credenciales WHERE clave = '10005'`) === `${HECTOR}|nueva|${LUNES}|1|HECTOR IVAN SALAS RUIZ`,
       'y su credencial queda ligada (origen «nueva»)');
    ok(+cdu("SELECT valor FROM ca_ajustes WHERE clave = 'padron_version'") > +antes && cdu("SELECT valor FROM ca_ajustes WHERE clave = 'ids_ultimo'") === '10006',
       'las tabletas de la caseta bajan a las personas nuevas (la base cambió) y esos IDs ya no se vuelven a dar');
    r = await colabs();
    ok(r.sin_credencial === 1 && de(r, 'HECTOR IVAN SALAS RUIZ').credenciales?.join() === '10005', 'en Colaboradores ya tienen su credencial; sólo falta quien se llama como alguien de la base');
    r = await nuevas({});
    ok(!(r.nuevas || []).length && (r.en_base || []).length === 1, 'otra vez: a nadie más se le da (sólo queda el que se parece)');

    // ── Es otra persona que se llama igual: recibe la suya ──
    r = await nuevas({ modo: 'aplicar', ids: [GERARDO], otra_persona: [GERARDO] });
    ok(r.status === 'success' && r.nuevas?.[0]?.codigo === '10007' && /GERARDO IVAN SOLIS MEZA ya tiene su credencial, la 10007/.test(r.message), 'confirmado que es otra persona, recibe la suya: ' + r.message);
    ok(cdu("SELECT GROUP_CONCAT(CONCAT(codigo, ' ', empresa) ORDER BY codigo) FROM personal WHERE nombre = 'GERARDO IVAN SOLIS MEZA'") === '10004 MONTAJES DEL GOLFO,10007 AVBA INSPECTIONS',
       'en la base quedan los dos, cada uno con su ID y su empresa');
    r = await nuevas({ modo: 'aplicar', ids: [HECTOR, ROSA] });
    ok(r.status === 'success' && !(r.nuevas || []).length && (r.omitidos || []).map(o => o.motivo).join('|') === 'Ya tiene su credencial (10005).|Está dado de baja.',
       'a quien ya tiene credencial o está de baja no se le da: ' + (r.omitidos || []).map(o => o.motivo).join(' / '));

    // ── Dos personas tocan el botón a la vez: nadie queda con dos credenciales ──
    const MARTIN = await alta('MARTIN ULISES CANTU LARA', 'TUM');
    const [x1, x2] = await Promise.all([nuevas({ modo: 'aplicar', ids: [MARTIN] }), nuevas({ modo: 'aplicar', ids: [MARTIN] })]);
    ok(cdu(`SELECT COUNT(*) FROM asis_credenciales WHERE colaborador_id = ${MARTIN}`) === '1' && cdu("SELECT COUNT(*) FROM personal WHERE nombre = 'MARTIN ULISES CANTU LARA'") === '1'
       && [x1, x2].filter(x => (x.nuevas || []).length === 1).length === 1, 'dos a la vez: una sola credencial y una sola vez en la base (la otra dice que ya la tiene)');

    // ── Quién puede ──
    r = await pide(CDU, 'ASIS_CREDENCIAL_NUEVA', 'tok-lista1', {});
    const rc = await pide(CDU, 'ASIS_CREDENCIAL_NUEVA', 'tok-cliente', {});
    ok(r._http === 403 && rc._http === 403, 'quien pasa lista y el cliente no pueden');
    r = await nuevas({}, 'tok-admin');
    ok(r.status === 'success', 'Administración sí');
    r = await nuevas({}, 'tok-nomina', ATC);
    ok(r.status === 'error' && /el ID es el de la credencial que da el cliente/.test(r.message), 'en ATC no: ahí el ID es el de la credencial del cliente');

    // ── La caseta (QR) registra su entrada: es su asistencia ──
    const ahora = new Date(Date.now() - 60e3).toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' }).replace('T', ' ');
    r = await pide(CDU, 'ACCESO_REGISTRAR', 'tok-punto1', { tipo: 'entrada', capturado: ahora, codigo: '10005', uid: 'cdu-asis-' + Date.now() });
    ok(r.status === 'success' && r.persona === 'HECTOR IVAN SALAS RUIZ', 'la caseta de CDU registra la entrada de su QR (10005) con su nombre de la base');
    r = await pide(CDU, 'ASIS_LISTA', 'tok-nomina', { planta_id: PLANTA, fecha: ahora.slice(0, 10) }, 'GET');
    const h = de(r, 'HECTOR IVAN SALAS RUIZ');
    ok(h.origen === 'accesos' && h.entro === ahora.slice(11, 16) && h.estado === 'A', 'su asistencia se marca sola: «entró a las ' + h.entro + ' · Por la caseta»');
    r = await pide(CDU, 'ASIS_TURNOS', 'tok-nomina', { fecha: ahora.slice(0, 10) }, 'GET');
    const llegada = (r.turnos || []).flatMap(t => t.personas.map(p => ({ ...p, turno: t.clave }))).filter(p => p.nombre === 'HECTOR IVAN SALAS RUIZ')[0];
    ok(llegada && llegada.llego === ahora && llegada.dentro === true, 'y sale en «Llegadas por turno» (' + (llegada ? llegada.turno + ' ' + llegada.llego : 'no') + ')');

    // ── Nómina imprime los QR de su personal, y sólo ésos ──
    r = await qr({ quien: 'empresas' });
    ok(r.status === 'success' && !(r.empresas || []).length && r.solo_asistencia === true && r.asistencia === 7, 'Nómina no ve las empresas de la base; su personal con credencial: ' + r.asistencia);
    r = await qr({ quien: 'asistencia' });
    ok(r.status === 'success' && (r.etiquetas || []).map(e => e.texto).join() === '10001,10002,10003,10005,10006,10007,10008' && r.etiquetas.every(e => e.n === 21 && e.d),
       'el QR de cada credencial de su personal (21×21): ' + (r.etiquetas || []).map(e => e.texto).join());
    ok(r.etiquetas?.[3]?.nombre === 'HECTOR IVAN SALAS RUIZ' && r.etiquetas?.[3]?.empresa === 'AVBA INSPECTIONS', 'con el nombre y la empresa de la base');
    r = await qr({ quien: 'ids', ids: '10004, 10005 99999' });
    ok(r.status === 'success' && (r.etiquetas || []).map(e => e.texto).join() === '10005' && (r.no_son || []).join() === '10004,99999' && !(r.no_estan || []).length,
       'con IDs: sólo los de su personal; los demás «no son del personal de AVBA», sin decir si están en la base');
    const t1 = await qr({ quien: 'todos' }), t2 = await qr({ quien: 'empresa', empresa: 'MONTAJES DEL GOLFO' });
    ok(t1.status === 'error' && t2.status === 'error', 'no puede imprimir toda la base ni otra empresa');
    r = await qr({ quien: 'todos' }, 'tok-admin');
    ok(r.status === 'success' && r.total === 8, 'Administración sí imprime toda la base (las 8 personas)');
    r = await qr({ quien: 'asistencia' }, 'tok-admin');
    ok(r.status === 'success' && r.total === 7, '…y también la hoja del personal de AVBA');
  } catch (e) {
    fallas++; console.log('FALLA ' + (e && e.stack || e));
  }
  console.log(fallas ? '\n' + fallas + ' FALLA(S)' : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
