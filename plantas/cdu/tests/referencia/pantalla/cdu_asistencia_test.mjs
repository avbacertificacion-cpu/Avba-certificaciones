// El QR PROPIO del personal de AVBA en CDU (regla ids.propios de api/plantas/cdu.json; pedido del usuario: «que se pueda dar de
// alta al personal únicamente de AVBA. Se le asigne un QR automáticamente y funcione para ingresos y egresos, que sea independiente
// a lo de la base»), de punta a punta: al dar de alta a un colaborador en Control de asistencia recibe su QR (90001…), entra a la
// base con ese ID y su QR ligado (origen «propia»); «Darles su QR de AVBA» a los de antes; su entrada por la caseta es su asistencia;
// cambiarle el nombre o el puesto lo cambia en la base; darlo de baja lo saca de la base y reactivarlo lo regresa con el MISMO QR;
// la carga del Excel del cliente no los toca; Personal y permisos no los cambia ni los quita; los IDs del sistema (10001…) no
// saltan a los suyos; los carnets del cliente siguen sirviendo hasta que se apagan (PADRON_CAJA: sustituidos); Nómina imprime sólo
// los QR de AVBA. ATC no cambia. Contra las dos plantas (tests/referencia/plantas.sh). Personas inventadas.
import { execSync } from 'node:child_process';
const B = 'http://localhost:8796/';
const CDU = B + 'controlaccesos-cdu/api/index.php', ATC = B + 'controlaccesos/api/index.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = (base, q) => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const cdu = q => sql('ca_prueba_cdu', q);
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const pide = async (api, accion, tok, payload = {}, metodo = 'POST') => {
  const r = metodo === 'GET'
    ? await fetch(api + '?' + new URLSearchParams({ ...payload, action: accion }), { headers: { Authorization: 'Bearer ' + tok } })
    : await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) });
  const t = await r.text();
  try { return Object.assign(JSON.parse(t), { _http: r.status }); } catch (e) { return { _http: r.status, _texto: t.slice(0, 300) }; }
};
const cargar = async (csv, modo) => {
  const fd = new FormData();
  fd.append('action', 'PADRON_IMPORTAR'); fd.append('modo', modo);
  fd.append('archivo', new Blob([csv], { type: 'text/csv' }), 'base.csv');
  return (await fetch(CDU, { method: 'POST', headers: { Authorization: 'Bearer tok-admin' }, body: fd })).json();
};
const base = (nombre, empresa, cargo) => pide(CDU, 'PADRON_GUARDAR', 'tok-admin', { codigo: '', nombre, empresa, cargo });
const nuevas = (payload, tok = 'tok-nomina', api = CDU) => pide(api, 'ASIS_CREDENCIAL_NUEVA', tok, payload);
const colabs = (api = CDU) => pide(api, 'ASIS_COLABORADORES', 'tok-nomina', {}, 'GET');
const de = (r, nombre) => (r.colaboradores || []).filter(c => c.nombre === nombre)[0] || {};
const version = () => +cdu("SELECT valor FROM ca_ajustes WHERE clave = 'padron_version'");
const caja = async () => pide(CDU, 'PADRON_CAJA', 'tok-punto1', {}, 'GET');

(async () => {
  try {
    // ── La base del cliente en CDU: dos de AVBA y un contratista (IDs del sistema 10001…) ──
    for (const [n, e, c] of [['RAMIRO ESTEBAN VILLARREAL DUARTE', 'AVBA INSPECTIONS', 'SUPERVISOR'], ['LUCIA FERNANDA OCHOA MIRELES', 'AVBA INSPECTIONS', 'CONTROL DE ACCESOS'],
                             ['GERARDO IVAN SOLIS MEZA', 'MONTAJES DEL GOLFO', 'AYUDANTE']]) await base(n, e, c);
    ok(cdu("SELECT GROUP_CONCAT(codigo ORDER BY codigo) FROM personal") === '10001,10002,10003', 'la base del cliente con sus IDs 10001 a 10003');

    // ── Ya no se agrega solo el personal de AVBA de la base del cliente ──
    let r = await colabs();
    ok(r.status === 'success' && !(r.colaboradores || []).length && r.propios === true && r.sin_qr_propio === 0 && r.apagados === null,
       'CDU: el personal de AVBA de la base del cliente ya no se agrega solo; la pantalla sabe que hay QR propio');
    await pide(CDU, 'ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'CDU' });
    const PLANTA = (await pide(CDU, 'ASIS_PLANTAS', 'tok-nomina', {}, 'GET')).plantas[0].id;

    // ── Dar de alta: su QR de AVBA, automáticamente ──
    const antes = version();
    const alta = (nombre, puesto) => pide(CDU, 'ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { nombre, puesto, planta_id: PLANTA });
    r = await alta('NORMA ISELA TREVIÑO GARZA', 'CONTROL DE ACCESOS');
    const NORMA = r.id;
    ok(r.status === 'success' && r.qr_propio === '90001' && /Su QR de AVBA es el 90001/.test(r.message), 'al darla de alta recibe su QR de AVBA: ' + r.message);
    ok(cdu("SELECT CONCAT_WS('|', codigo, nombre, empresa, cargo) FROM personal WHERE clave = '90001'") === '90001|NORMA ISELA TREVIÑO GARZA|AVBA INSPECTIONS|CONTROL DE ACCESOS',
       'entra a la base con ese ID, su nombre, la empresa de AVBA (la de la base) y su puesto');
    ok(cdu(`SELECT CONCAT_WS('|', colaborador_id, origen, LEFT(desde, 10), vigente) FROM asis_credenciales WHERE clave = '90001'`) === `${NORMA}|propia|${hoy}|1`,
       'y su QR queda ligado desde hoy (origen «propia»)');
    ok(version() > antes, 'las tabletas lo conocen en menos de un minuto (subió la versión de la base)');
    r = await alta('HECTOR IVAN SALAS RUIZ', 'TUM');
    const HECTOR = r.id;
    ok(r.qr_propio === '90002', 'el siguiente recibe el 90002');

    // ── Un colaborador de antes de la regla, con su carnet del cliente (10001) ──
    cdu(`INSERT INTO asis_colaboradores (numero, nombre, planta_id, puesto, activo, creado, actualizado) VALUES (NULL, 'RAMIRO ESTEBAN VILLARREAL DUARTE', ${PLANTA}, 'SUPERVISOR', 1, NOW(), NOW())`);
    const RAMIRO = +cdu("SELECT id FROM asis_colaboradores WHERE nombre = 'RAMIRO ESTEBAN VILLARREAL DUARTE'");
    cdu(`INSERT INTO asis_credenciales (clave, colaborador_id, desde, vigente, nombre_base, empresa_base, origen, creado, usuario) VALUES ('10001', ${RAMIRO}, '${hoy} 00:00:00', 1, 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'AVBA INSPECTIONS', 'auto', NOW(), 'automatica')`);
    r = await colabs();
    ok(r.sin_qr_propio === 1 && de(r, 'RAMIRO ESTEBAN VILLARREAL DUARTE').credenciales?.join() === '10001' && de(r, 'RAMIRO ESTEBAN VILLARREAL DUARTE').qr_propio === ''
       && de(r, 'NORMA ISELA TREVIÑO GARZA').qr_propio === '90001' && !(de(r, 'NORMA ISELA TREVIÑO GARZA').credenciales || []).length,
       'Colaboradores: el QR de AVBA va aparte del carnet del cliente; 1 sin QR de AVBA');

    // ── «Darles su QR de AVBA» ──
    const v1 = version();
    r = await nuevas({});
    ok(r.status === 'success' && r.propios === true && (r.nuevas || []).map(x => x.nombre + '=' + x.codigo).join() === 'RAMIRO ESTEBAN VILLARREAL DUARTE=90003' && !(r.en_base || []).length,
       'revisar: el de antes recibe el siguiente (aunque esté en la base del cliente: es independiente)');
    ok(cdu("SELECT COUNT(*) FROM personal WHERE clave = '90003'") === '0' && version() === v1, 'revisar no cambia nada');
    r = await nuevas({ modo: 'aplicar' });
    ok(r.status === 'success' && r.qr === '90003' && /ya tiene su QR de AVBA, el 90003/.test(r.message), 'se lo da: ' + r.message);
    r = await colabs();
    ok(de(r, 'RAMIRO ESTEBAN VILLARREAL DUARTE').qr_propio === '90003' && de(r, 'RAMIRO ESTEBAN VILLARREAL DUARTE').credenciales?.join() === '10001' && r.sin_qr_propio === 0 && r.carnets_cliente === 1,
       'tiene su QR de AVBA y su carnet del cliente sigue (siguen sirviendo por ahora)');
    const [x1, x2] = await Promise.all([nuevas({ modo: 'aplicar' }), nuevas({ modo: 'aplicar' })]);
    ok(cdu(`SELECT COUNT(*) FROM personal WHERE nombre = 'RAMIRO ESTEBAN VILLARREAL DUARTE'`) === '2' && [x1, x2].every(x => !(x.nuevas || []).length),
       'otra vez (dos a la vez): a nadie más se le da');

    // ── La caseta registra su QR y es su asistencia ──
    const ahora = new Date(Date.now() - 60e3).toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' }).replace('T', ' ');
    r = await pide(CDU, 'ACCESO_REGISTRAR', 'tok-punto1', { tipo: 'entrada', capturado: ahora, codigo: '90001', uid: 'cdu-propio-' + Date.now() });
    ok(r.status === 'success' && r.persona === 'NORMA ISELA TREVIÑO GARZA', 'la caseta registra la entrada de su QR (90001) con su nombre');
    r = await pide(CDU, 'ASIS_LISTA', 'tok-nomina', { planta_id: PLANTA, fecha: ahora.slice(0, 10) }, 'GET');
    ok(de(r, 'NORMA ISELA TREVIÑO GARZA').origen === 'accesos' && de(r, 'NORMA ISELA TREVIÑO GARZA').estado === 'A', 'su asistencia se marca sola, por la caseta');
    r = await caja();
    ok(r.personas?.['90001']?.[1] === 'NORMA ISELA TREVIÑO GARZA' && JSON.stringify(r.sustituidos) === '{}', 'la copia de la tableta la trae; sin carnets apagados todavía');
    r = await pide(CDU, 'PERSONA_EN_LINEA', 'tok-punto1', { id: '90001' }, 'GET');
    ok(r.persona?.[1] === 'NORMA ISELA TREVIÑO GARZA' && r.persona?.[2] === 'AVBA INSPECTIONS', 'la consulta en línea también');

    // ── Cambiarle el nombre o el puesto en la asistencia lo cambia en la base ──
    const v2 = version();
    r = await pide(CDU, 'ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: NORMA, nombre: 'NORMA ISELA TREVIÑO GARZA DE LEON', puesto: 'SUPERVISORA', planta_id: PLANTA });
    ok(r.status === 'success' && cdu("SELECT CONCAT_WS('|', nombre, cargo) FROM personal WHERE clave = '90001'") === 'NORMA ISELA TREVIÑO GARZA DE LEON|SUPERVISORA' && version() > v2,
       'el nombre y el puesto nuevos, también en la base (y en las tabletas)');
    r = await colabs();
    ok(de(r, 'NORMA ISELA TREVIÑO GARZA DE LEON').qr_propio === '90001' && de(r, 'NORMA ISELA TREVIÑO GARZA DE LEON').credencial_mal === ''
       && cdu("SELECT COUNT(*) FROM asis_credenciales WHERE clave = '90001' AND vigente = 1 AND corte IS NULL") === '1', 'su QR sigue contando (el cambio de nombre no lo corta)');
    r = await pide(CDU, 'ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: RAMIRO, nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', planta_id: PLANTA, credenciales: '10001, 90002', credenciales_antes: '10001' });
    ok(r.status === 'error' && /ya está ligada a HECTOR/.test(r.message), 'el QR de AVBA de otro no se escribe en la ficha: ' + r.message);
    cdu("INSERT INTO personal (clave, codigo, nombre, empresa, cargo, creado, actualizado, actualizado_por) VALUES ('90050', '90050', 'X', '', '', NOW(), NOW(), '')");
    cdu("DELETE FROM personal WHERE clave = '90050'");
    r = await pide(CDU, 'ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: RAMIRO, nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', planta_id: PLANTA, credenciales: '10001, 90050', credenciales_antes: '10001' });
    ok(r.status === 'error' && /es un QR de AVBA: esos los pone el sistema/.test(r.message), 'ni uno libre: ' + r.message);
    r = await pide(CDU, 'ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: RAMIRO, nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', planta_id: PLANTA, credenciales: '', credenciales_antes: '10001' });
    ok(r.status === 'success' && cdu(`SELECT COUNT(*) FROM asis_credenciales WHERE colaborador_id = ${RAMIRO} AND vigente = 1`) === '1'
       && cdu(`SELECT clave FROM asis_credenciales WHERE colaborador_id = ${RAMIRO} AND vigente = 1`) === '90003', 'quitarle el carnet del cliente en la ficha no le quita su QR de AVBA');
    r = await pide(CDU, 'ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: RAMIRO, nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', planta_id: PLANTA, credenciales: '10001', credenciales_antes: '' });
    ok(r.status === 'success' && cdu(`SELECT GROUP_CONCAT(clave ORDER BY clave) FROM asis_credenciales WHERE colaborador_id = ${RAMIRO} AND vigente = 1`) === '10001,90003',
       'y se le vuelve a ligar su carnet del cliente (los dos sirven)');

    // ── Baja: su QR sale de la base; al reactivarlo, vuelve con el MISMO ──
    r = await pide(CDU, 'ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: HECTOR, activo: 0 });
    ok(r.status === 'success' && /Su QR de AVBA ya no sirve en la caseta/.test(r.message) && cdu("SELECT COUNT(*) FROM personal WHERE clave = '90002'") === '0'
       && cdu("SELECT COUNT(*) FROM asis_credenciales WHERE clave = '90002' AND vigente = 1") === '0', 'de baja: su QR sale de la base y su liga se cierra');
    r = await alta('MARTIN ULISES CANTU LARA', 'TUM');
    ok(r.qr_propio === '90004', 'quien se da de alta después recibe el 90004 (el 90002 nunca se le da a otra persona)');
    r = await pide(CDU, 'ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: HECTOR, activo: 1 });
    ok(r.status === 'success' && /Su QR de AVBA es el 90002/.test(r.message) && cdu("SELECT CONCAT_WS('|', nombre, cargo) FROM personal WHERE clave = '90002'") === 'HECTOR IVAN SALAS RUIZ|TUM'
       && cdu("SELECT colaborador_id FROM asis_credenciales WHERE clave = '90002' AND vigente = 1") === String(HECTOR), 'reactivado: vuelve con su mismo QR (90002)');

    // ── Personal y permisos no los cambia ni los quita; los IDs del sistema siguen en 10001… ──
    const idNorma = cdu("SELECT id FROM personal WHERE clave = '90001'");
    r = await pide(CDU, 'PADRON_GUARDAR', 'tok-admin', { id: +idNorma, codigo: '90001', nombre: 'OTRO NOMBRE', empresa: 'X', cargo: '' });
    const rq = await pide(CDU, 'PADRON_ELIMINAR', 'tok-admin', { id: +idNorma });
    const rn = await pide(CDU, 'PADRON_GUARDAR', 'tok-admin', { codigo: '90077', nombre: 'ALGUIEN', empresa: '', cargo: '' });
    ok(r.status === 'error' && rq.status === 'error' && rn.status === 'error' && /Control de asistencia/.test(r.message)
       && cdu("SELECT nombre FROM personal WHERE clave = '90001'") === 'NORMA ISELA TREVIÑO GARZA DE LEON', 'Personal y permisos no los cambia, no los quita ni da uno a mano: ' + r.message);
    r = await pide(CDU, 'PADRON_FICHA', 'tok-admin', { codigo: '90001' }, 'GET');
    ok(r.persona?.propio === true, 'la ficha dice que es personal de AVBA con su QR propio');
    r = await base('SAUL ARMANDO PEREZ LUNA', 'MONTAJES DEL GOLFO', 'AYUDANTE');
    ok(r.status === 'success' && r.codigo === '10004', 'el siguiente ID del sistema es el 10004 (no salta a los de AVBA): ' + r.codigo);
    r = await pide(CDU, 'PERMISO_AGREGAR', 'tok-admin', { codigo: '90001', tipos: ['CELULAR'], detalle: 'Celular de prueba' });
    ok(r.status === 'success', 'sí se le dan permisos (por su ID)');

    // ── La carga del Excel del cliente no los toca ──
    const CSV = ['CARNET,NOMBRE COMPLETO,EMPRESA,PUESTO',
                 'AVBA-0099,PRUEBA UNO DEL CLIENTE,MONTAJES DEL GOLFO,AYUDANTE',
                 ',NORMA ISELA TREVIÑO GARZA DE LEON,AVBA INSPECTIONS,SUPERVISORA',
                 '90002,OTRA PERSONA CON ESE NUMERO,MONTAJES DEL GOLFO,AYUDANTE'].join('\n');
    r = await cargar(CSV, 'revisar');
    const prob = (r.problemas || []).map(p => p.motivo).join(' / ');
    ok(r.status === 'success' && /El ID 90002 es de un QR propio del personal de AVBA/.test(prob), 'un renglón con un ID de AVBA no se carga: ' + prob);
    ok((r.ids_asignados || []).join() === '10005', 'quien viene sin carnet con el nombre de alguien de AVBA es otra persona para el Excel: recibe un ID del sistema (10005)');
    r = await cargar(CSV, 'aplicar');
    ok(r.status === 'success' && cdu("SELECT CONCAT_WS('|', nombre, empresa, cargo) FROM personal WHERE clave = '90001'") === 'NORMA ISELA TREVIÑO GARZA DE LEON|AVBA INSPECTIONS|SUPERVISORA'
       && cdu("SELECT CONCAT_WS('|', nombre, empresa) FROM personal WHERE clave = '90002'") === 'HECTOR IVAN SALAS RUIZ|AVBA INSPECTIONS',
       'al cargar, los de AVBA se quedan como estaban');
    ok(cdu("SELECT COUNT(*) FROM asis_credenciales WHERE clave IN ('90001', '90002') AND vigente = 1") === '2', '…y sus QR siguen ligados');

    // ── Apagar los carnets del cliente ──
    const v3 = version();
    r = await pide(CDU, 'ASIS_CARNETS_APAGAR', 'tok-nomina', { apagar: 1 });
    ok(r.status === 'success' && r.cuantos === 1 && r.apagados?.fecha?.slice(0, 10) === hoy && version() > v3, 'apagados: ' + r.message);
    r = await caja();
    ok(JSON.stringify(r.sustituidos) === '{"10001":"90003"}', 'la copia de la tableta dice qué carnet ya no sirve y qué QR de AVBA usar: ' + JSON.stringify(r.sustituidos));
    r = await colabs();
    ok(r.apagados && r.apagados.por === 'NOMINA DE PRUEBA' && de(r, 'RAMIRO ESTEBAN VILLARREAL DUARTE').credenciales?.join() === '10001', 'Colaboradores lo dice (quién y cuándo); el carnet sigue ligado (sólo no deja entrar)');
    r = await pide(CDU, 'ASIS_CARNETS_APAGAR', 'tok-nomina', { apagar: 0 });
    ok(r.status === 'success' && JSON.stringify((await caja()).sustituidos) === '{}', 'vuelven a servir');
    r = await pide(CDU, 'ASIS_CARNETS_APAGAR', 'tok-lista1', { apagar: 1 });
    ok(r._http === 403, 'quien pasa lista no puede apagarlos');

    // ── Nómina imprime los QR de AVBA (no el carnet del cliente) ──
    r = await pide(CDU, 'QR_ETIQUETAS', 'tok-nomina', { quien: 'asistencia' });
    ok(r.status === 'success' && (r.etiquetas || []).map(e => e.texto).join() === '90001,90002,90003,90004' && r.etiquetas.every(e => /^QR AVBA 9000\d$/.test(e.titulo)),
       'Nómina: sólo los QR de AVBA, «QR AVBA 90001»…: ' + (r.etiquetas || []).map(e => e.titulo).join());
    r = await pide(CDU, 'QR_ETIQUETAS', 'tok-nomina', { quien: 'empresas' });
    ok(r.propios === true && r.asistencia === 4, 'qr.html sabe que son QR de AVBA (4)');

    // ── ATC no cambia ──
    r = await colabs(ATC);
    ok(r.status === 'success' && r.propios === undefined && r.qr_propio === undefined, 'ATC: sin QR propio');
    r = await pide(ATC, 'ASIS_CARNETS_APAGAR', 'tok-nomina', { apagar: 1 });
    ok(r.status === 'error', 'ATC: no hay carnets que apagar');
    r = await pide(ATC, 'PADRON_CAJA', 'tok-punto1', {}, 'GET');
    ok(r.status === 'success' && r.sustituidos === undefined, 'ATC: la copia de la tableta no cambia');
    await pide(ATC, 'PADRON_GUARDAR', 'tok-admin', { codigo: '90001', nombre: 'PERSONA DE ATC', empresa: '', cargo: '' });
    ok(sql('ca_prueba', "SELECT nombre FROM personal WHERE clave = '90001'") === 'PERSONA DE ATC', 'ATC: el 90001 es un ID cualquiera');
  } catch (e) {
    fallas++; console.log('FALLA ' + (e && e.stack || e));
  }
  console.log(fallas ? '\n' + fallas + ' FALLA(S)' : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
