// Perfil «Personal de AVBA» (rol AVBA) y la liga automática de credenciales del control de asistencia.
//  · Asistencia (Asistencia::ligarSeguras): al consultar la asistencia, la credencial SEGURA de cada colaborador (la única
//    de la base del cliente con su mismo nombre, de la empresa de la mayoría) se liga sola; lo dudoso no, y lo que quien
//    administra quitó no se vuelve a ligar.
//  · Tablero (Tablero::soloPersonal): la cuenta AVBA sólo ve las entradas y salidas de la gente de AVBA (empresa AVBA en
//    la base del cliente o credencial ligada a un colaborador), sus reportes se llaman TABLERO_AVBA_… y no puede nada más.
// Contra la API local, con personas inventadas. El servidor «a las 15:00» de hoy (X-Prueba-Ahora).
import { execSync } from 'node:child_process';
const B = 'http://localhost:8794/';
const A = B + 'api/index.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const dia = n => new Date(new Date(hoy + 'T12:00:00Z').getTime() + n * 86400e3).toISOString().slice(0, 10);
const LUNES = dia(-((new Date(hoy + 'T12:00:00Z').getUTCDay() + 6) % 7));
const AHORA = `${hoy} 15:00:00`;
const get = async (accion, tok, q = {}) => {
  const r = await fetch(A + '?' + new URLSearchParams({ ...q, action: accion }), { headers: { 'X-Prueba-Ahora': AHORA, ...(tok ? { Authorization: 'Bearer ' + tok } : {}) } });
  return Object.assign(await r.json().catch(() => ({})), { _http: r.status });
};
const post = async (accion, tok, payload = {}) => {
  const r = await fetch(A, { method: 'POST', headers: { 'X-Prueba-Ahora': AHORA, 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) },
                             body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json().catch(() => ({})), { _http: r.status });
};
let n = 0;
const reg = (tipo, hora, codigo) => sql(`INSERT INTO accesos_registros (uid,tipo,fecha,capturado,recibido,lugar,usuario,usuario_nombre,turno_fecha,turno,nombre,codigo,origen)
  VALUES ('avba-${++n}','${tipo}','${hoy}','${hoy} ${hora}','${hoy} ${hora}','ACCESO','punto1','PUNTO 1','${hoy}','D','','${codigo}','${codigo ? 'tarjeta' : 'foto'}')`);
const inc = (codigo, nombre, detalle) => sql(`INSERT INTO accesos_incidencias (uid,tipo,detalle,fecha,capturado,recibido,turno_fecha,turno,lugar,codigo,nombre,usuario,usuario_nombre)
  VALUES ('avba-inc-${++n}','CONDUCTA','${detalle}','${hoy}','${hoy} 09:00:00','${hoy} 09:00:00','${hoy}','D','ACCESO','${codigo}','${nombre}','punto1','PUNTO 1')`);
const liga = (cid) => sql(`SELECT CONCAT_WS('|', clave, origen, LEFT(desde, 10), IFNULL(vigente, 'no'), usuario) FROM asis_credenciales WHERE colaborador_id = ${cid} ORDER BY id DESC LIMIT 1`);
const hojasXlsx = buf => JSON.parse(execSync(`python3 -c "import zipfile,sys,io,json,re; z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())); print(json.dumps(' '.join(z.read(n).decode() for n in z.namelist() if n.endswith('.xml'))))"`,
                                              { input: buf, maxBuffer: 64e6 }).toString());

(async () => {
  // ── La base del cliente: gente de AVBA (dos empresas de AVBA) y de otras empresas ──
  const AV = 'AVBA INSPECTIONS';
  const base = [['00287', 'RAMIRO ESTEBAN VILLARREAL DUARTE', AV], ['00288', 'LUCIA MENDEZ RIOS', AV], ['00289', 'PEDRO VEGA CRUZ', AV],
                ['00290', 'ANA SOFIA TORRES LUNA', AV], ['00291', 'OSCAR DANIEL IBARRA FLORES', 'Avba I.C.M.'],
                ['00415', 'JUAN PEREZ LOPEZ', 'ACEROS DEL NORTE'], ['00416', 'MARIA LOPEZ SANTOS', 'GRUAS DEL PACIFICO'],
                ['00417', 'TOMAS RUIZ VEGA', 'SERVICIOS AVBAR SA'], ['00500', 'CARLOS IVAN NAVA SOTO', 'MONTAJES DEL GOLFO']];
  for (const [codigo, nombre, empresa] of base) await post('PADRON_GUARDAR', 'tok-admin', { codigo, nombre, empresa });
  // ── El personal de AVBA en el control de asistencia ──
  const NORTE = (await post('ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'Planta Norte' })).id;
  const alta = async (numero, nombre) => (await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { numero, nombre, planta_id: NORTE })).id;
  const C1 = await alta('101', 'RAMIRO ESTEBAN VILLARREAL DUARTE');
  const C2 = await alta('102', 'Lucía Méndez Ríos');
  const C3 = await alta('103', 'PEDRO VEGA CRUZ');
  const C4 = await alta('104', 'ANA SOFIA TORRES LUNA');
  const C5 = await alta('105', 'CARLOS IVAN NAVA SOTO');                 // su credencial dice otra empresa: no es segura
  const C6 = await alta('106', 'OSCAR DANIEL IBARRA FLORES');            // la suya es de la otra empresa de AVBA (no la de la mayoría)
  ok(C1 && C6 && sql('SELECT COUNT(*) FROM asis_credenciales') === '0', 'al dar de alta a los colaboradores todavía no se liga nada');

  // ══ 1) La liga automática ══
  let r = await get('ASIS_INICIO', 'tok-nomina');
  ok(r.status === 'success' && [C1, C2, C3, C4].every(c => liga(c).endsWith(`|auto|${LUNES}|1|automatica`)) && liga(C1).startsWith('287|') && liga(C2).startsWith('288|'),
     'al abrir la asistencia, las cuatro credenciales seguras se ligan solas (desde el lunes de la semana de su alta, a nombre del sistema)');
  ok(liga(C5) === '' && liga(C6) === '', 'la de otra empresa (MONTAJES) y la de la otra empresa de AVBA (no la de la mayoría) no se ligan solas: se eligen');
  r = await get('ASIS_CREDENCIALES', 'tok-nomina');
  const de = id => r.colaboradores.filter(c => c.id === id)[0] || {};
  ok(r.empresa === AV && r.cuenta.ligados === 4 && r.cuenta.seguros === 0 && de(C5).estado === 'elegir' && de(C6).estado === 'elegir' && de(C1).ligadas[0].origen === 'auto',
     'la revisión las muestra ligadas («auto») y deja a elegir las otras dos: ' + JSON.stringify(r.cuenta));
  r = await post('ASIS_CREDENCIALES_GUARDAR', 'tok-nomina', { ligas: [{ colaborador_id: C5, clave: '500' }] });
  ok(r.status === 'success' && liga(C5).startsWith('500|igual|'), 'quien administra liga a mano la de CARLOS (mismo nombre, otra empresa)');
  // Lo que se quitó no se vuelve a ligar solo
  r = await post('ASIS_CREDENCIALES_GUARDAR', 'tok-nomina', { quitar: [{ colaborador_id: C3, clave: '289', anular: 1 }] });
  await get('ASIS_INICIO', 'tok-nomina'); await get('ASIS_COLABORADORES', 'tok-nomina'); await get('ASIS_CREDENCIALES', 'tok-nomina');
  ok(liga(C3) === `289|auto|${LUNES}|no|automatica` && sql(`SELECT CONCAT(quitado_por, '|', nota) FROM asis_credenciales WHERE colaborador_id = ${C3}`) === 'nomina|anulada'
     && sql(`SELECT COUNT(*) FROM asis_credenciales WHERE colaborador_id = ${C3}`) === '1', 'la que se quitó («nunca fue suya») no se vuelve a ligar sola');
  // Un colaborador nuevo: se liga solo en cuanto alguien abre la asistencia (aunque sea quien pasa lista)
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00292', nombre: 'TERESA NUNEZ VALLE', empresa: AV });
  const C7 = await alta('107', 'TERESA NUNEZ VALLE');
  await post('ASIS_CUENTA_EDITAR', 'tok-nomina', { id: +sql("SELECT id FROM usuarios WHERE usuario = 'lista1'"), plantas: [NORTE] });
  r = await get('ASIS_INICIO', 'tok-lista1');
  ok(r.status === 'success' && liga(C7) === `292|auto|${LUNES}|1|automatica`, 'un colaborador nuevo con su credencial segura se liga solo al abrir la asistencia');
  r = await get('ASIS_LISTA', 'tok-lista1', { planta_id: NORTE, fecha: hoy });
  ok(r.status === 'success' && (r.colaboradores.filter(c => c.id === C7)[0] || {}).credencial === true, 'y en el pase de lista ya sale con su credencial');

  // ══ 2) La cuenta «Personal de AVBA» ══
  r = await post('CUENTA_CREAR', 'tok-nomina', { usuario: 'avba.super', nombre: 'Supervisor AVBA', rol: 'AVBA', password: 'clave-de-prueba' });
  ok(r._http === 403, 'sólo Administración AVBA crea cuentas');
  r = await post('CUENTA_CREAR', 'tok-admin', { usuario: 'avba.super', nombre: 'Supervisor AVBA', rol: 'AVBA', password: 'clave-de-prueba' });
  ok(r.status === 'success', 'Administración AVBA crea la cuenta con el perfil «Personal de AVBA»: ' + r.message);
  r = await post('LOGIN', null, { usuario: 'avba.super', password: 'clave-de-prueba', dispositivo_desc: 'Prueba' });
  const TOK = r.token;
  ok(r.status === 'success' && r.rol === 'AVBA' && r.llave_envio === '', 'entra con su perfil; como sólo consulta, no recibe llave de subida');
  r = await get('SESION', TOK);
  ok(r.status === 'success' && r.nombre_rol === 'Personal de AVBA · entradas y salidas' && !('base_personal' in r), 'la sesión dice su perfil');
  r = await get('CUENTAS_LISTAR', 'tok-admin');
  ok(r.cuentas.some(c => c.usuario === 'avba.super' && c.rol === 'AVBA'), 'la cuenta sale en la lista de Cuentas');

  // Lo que pasó hoy en la caseta: gente de AVBA y de otras empresas
  reg('entrada', '06:00:00', '00287'); reg('salida', '14:00:00', '00287');      // RAMIRO: 8 h
  reg('entrada', '06:30:00', '00288');                                          // LUCIA: sigue dentro
  reg('entrada', '07:00:00', '00291');                                          // OSCAR (Avba I.C.M.): no es colaborador ligado, pero es de AVBA
  reg('entrada', '06:10:00', '0500');                                           // CARLOS: su credencial está ligada en asistencia
  reg('entrada', '06:00:00', '00415'); reg('entrada', '06:20:00', '00416');      // otras empresas
  reg('entrada', '06:40:00', '00417');                                          // «SERVICIOS AVBAR»: no es AVBA
  reg('entrada', '06:50:00', '');                                               // sin ID (sólo foto)
  inc('00287', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'Incidencia de prueba de AVBA');
  inc('00415', 'JUAN PEREZ LOPEZ', 'Incidencia de otra empresa');

  const q = { desde: hoy, hasta: hoy };
  r = await get('TABLERO', TOK, q);
  const ids = l => (l || []).map(x => String(x.id)).sort().join();
  ok(r.status === 'success' && r.solo_personal === true && r.credenciales_personal === 7, `su tablero es sólo del personal de AVBA: ${r.credenciales_personal} credenciales (6 de empresas de AVBA y la ligada de CARLOS)`);
  ok(ids(r.personas) === '00287,00288,00291,0500' && r.kpis.personas === 4 && r.kpis.entradas === 4 && r.kpis.salidas === 1 && r.kpis.dentro === 3,
     'personas, entradas, salidas y quién está dentro: sólo su gente → ' + ids(r.personas));
  ok(ids(r.en_planta) === '00288,00291,0500' && r.movimientos.length === 4 && r.movimientos.every(m => ['00287', '00288', '00291', '0500'].includes(String(m.id))),
     'dentro de la planta y la lista de entradas y salidas, sólo su gente');
  const ram = r.personas.filter(x => x.id === '00287')[0] || {};
  ok(ram.horas_hombre_min === 480 && ram.dias === 1 && ram.visitas === 1 && r.movimientos.some(m => m.id === '00287' && m.minutos === 480), 'la asistencia de cada quien: días que entró, visitas y horas (RAMIRO, 8 h)');
  ok(r.incidencias.length === 1 && r.incidencias[0].id === '00287' && r.kpis.incidencias === 1, 'las incidencias, sólo las de su gente');
  ok(Array.isArray(r.aviso_base) && !r.aviso_base.length && r.kpis.sin_id === 0, 'sin el aviso de la base del cliente, y las lecturas sin ID no son de nadie');
  ok(!/JUAN PEREZ|MARIA LOPEZ|TOMAS RUIZ|ACEROS|GRUAS|AVBAR/.test(JSON.stringify(r)), 'nada de las demás empresas en la respuesta');

  // Lo único que puede hacer: su tablero y sus reportes
  for (const [acc, metodo] of [['LISTAR_ACCESOS', 'get'], ['ACCESOS_EN_PLANTA', 'get'], ['ACCESOS_PERSONA', 'get'], ['ACCESOS_COPIA', 'get'], ['PADRON_CAJA', 'get'],
                               ['MEDICO_TABLERO', 'get'], ['ASIS_INICIO', 'get'], ['ASIS_SEMANA', 'get'], ['CUENTAS_LISTAR', 'get'], ['LLAVE_ENVIO', 'post'], ['ACCESO_REGISTRAR', 'post']]) {
    const x = metodo === 'get' ? await get(acc, TOK, { id: '287' }) : await post(acc, TOK, {});
    ok(x._http === 403, `${acc}: no (${x._http})`);
  }

  // Sus reportes (Excel y PDF): sólo su gente, con su nombre de archivo, y nada más se puede bajar
  r = await post('TABLERO_EXCEL', TOK, q);
  ok(r.status === 'success' && /^TABLERO_AVBA_/.test(r.archivo) && r.movimientos === 4, 'su Excel se llama TABLERO_AVBA_… y trae sus 4 visitas: ' + r.archivo);
  let d = await fetch(B + r.url + '&token=' + TOK);
  const xml = d.status === 200 ? hojasXlsx(Buffer.from(await d.arrayBuffer())) : '';
  ok(d.status === 200 && /Personal de AVBA/.test(xml) && /RAMIRO ESTEBAN VILLARREAL DUARTE/.test(xml) && !/JUAN PEREZ|MARIA LOPEZ|TOMAS RUIZ/.test(xml),
     'lo baja, y el Excel es sólo de su gente (con el título «Personal de AVBA»)');
  r = await post('TABLERO_PDF', TOK, q);
  ok(r.status === 'success' && /^TABLERO_AVBA_.*\.pdf$/.test(r.archivo), 'su PDF también: ' + r.archivo);
  d = await fetch(B + r.url + '&token=' + TOK);
  const txt = d.status === 200 ? execSync('pdftotext -raw - -', { input: Buffer.from(await d.arrayBuffer()) }).toString().replace(/\s+/g, ' ') : '';
  ok(/Personal de AVBA/.test(txt) && /RAMIRO ESTEBAN VILLARREAL/.test(txt) && !/JUAN PEREZ|MARIA LOPEZ/.test(txt), 'el PDF dice que es del personal de AVBA y sólo trae a su gente');
  const todo = await post('TABLERO_EXCEL', 'tok-admin', q);
  ok(todo.status === 'success' && /^TABLERO_\d/.test(todo.archivo), 'el reporte de toda la planta (Administración) se llama TABLERO_…');
  d = await fetch(B + todo.url + '&token=' + TOK);
  ok(d.status === 403, 'el personal de AVBA no puede bajar el reporte de toda la planta');
  d = await fetch(B + `descargar.php?tipo=acceso_foto&id=1&token=${TOK}`);
  ok(d.status === 403, 'ni fotos ni ningún otro archivo');
  d = await fetch(B + todo.url + '&token=tok-cliente');
  ok(d.status === 200, '(el cliente sí baja el de toda la planta)');

  // ══ 3) Los demás perfiles ══
  r = await get('TABLERO', 'tok-admin', q);
  ok(r.solo_personal === false && r.kpis.personas === 7 && !r.personas, 'Administración ve toda la planta (7 personas) y sin las listas del personal');
  r = await get('TABLERO', 'tok-admin', { ...q, personal: 'avba' });
  ok(r.solo_personal === true && ids(r.personas) === '00287,00288,00291,0500', 'y puede verlo como lo ve el personal de AVBA (personal=avba)');
  r = await get('TABLERO', 'tok-cliente', { ...q, personal: 'avba' });
  ok(r.solo_personal === false && r.kpis.personas === 7, 'el cliente no cambia lo que ve con personal=avba');
  r = await get('TABLERO', 'tok-planta', q);
  ok(r.solo_personal === false && r.kpis.personas === 7, 'el administrador de la planta tampoco');

  console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
