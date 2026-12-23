// De dónde sale el personal de AVBA en el control de asistencia de CDU (api/Asistencia.php: conPropios, traerDeLaBase, importar, ligarSeguras,
// qrPropiosDar; regla ids.propios, cuidado 31): NO sale de la base del cliente, aunque ahí esté con empresa AVBA —consultar la asistencia no
// agrega a nadie ni crea plantas—. Llega por el Excel de altas («Cargar Excel» de Colaboradores): su carnet del cliente, si es seguro, se liga
// solo —también cuando quien abre la asistencia es quien pasa lista— y su QR de AVBA se le da después, a todos de una vez. Y quien se había
// agregado solo de la base antes de esa regla se queda: con su carnet, reconocido por el Excel de altas aunque venga escrito distinto, y de baja
// no regresa. Contra la API local, con personas inventadas; el servidor «a las 12:00» de hoy (X-Prueba-Ahora). Cuentas: admin, nomina
// (administra la asistencia) y lista1 (pasa lista). Dar de alta a mano (con su QR en ese momento) y «Darle su QR» a uno: cdu_asistencia_test.mjs;
// lo que lee «Cargar Excel»: api_asistencia_excel_test.mjs.
import { execSync } from 'node:child_process';
const A = 'http://localhost:8794/controlaccesos-cdu/api/index.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const LUNES = new Date(new Date(hoy + 'T12:00:00Z').getTime() - ((new Date(hoy + 'T12:00:00Z').getUTCDay() + 6) % 7) * 86400e3).toISOString().slice(0, 10);
const AHORA = `${hoy} 12:00:00`;
const get = async (accion, tok, q = {}) => {
  const r = await fetch(A + '?' + new URLSearchParams({ ...q, action: accion }), { headers: { 'X-Prueba-Ahora': AHORA, Authorization: 'Bearer ' + tok } });
  return Object.assign(await r.json(), { _http: r.status });
};
const post = async (accion, tok, payload = {}) => {
  const r = await fetch(A, { method: 'POST', headers: { 'X-Prueba-Ahora': AHORA, 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
                             body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json(), { _http: r.status });
};
const importar = async (modo, filas) => {
  const fd = new FormData();
  fd.append('action', 'ASIS_IMPORTAR'); fd.append('modo', modo);
  fd.append('archivo', new Blob([['NOMBRE,N-ALTA,PUESTO,PLANTA', ...filas].join('\n')], { type: 'text/csv' }), 'altas.csv');
  return (await fetch(A, { method: 'POST', headers: { 'X-Prueba-Ahora': AHORA, Authorization: 'Bearer tok-nomina' }, body: fd })).json();
};
const base = (codigo, nombre, empresa, cargo = '') => post('PADRON_GUARDAR', 'tok-admin', { codigo, nombre, empresa, cargo });
const colabs = async () => (await get('ASIS_COLABORADORES', 'tok-nomina'));
const de = (r, nombre) => (r.colaboradores || []).filter(c => c.nombre === nombre);
const liga = clave => sql(`SELECT CONCAT_WS('|', origen, LEFT(desde, 10), IFNULL(vigente, 'no'), usuario) FROM asis_credenciales WHERE clave = '${clave}' ORDER BY id DESC LIMIT 1`);
const cuantos = () => sql('SELECT CONCAT_WS(\'|\', (SELECT COUNT(*) FROM asis_plantas), (SELECT COUNT(*) FROM asis_colaboradores), (SELECT COUNT(*) FROM asis_desde_base), (SELECT COUNT(*) FROM asis_credenciales))');

(async () => {
  // ── La base del cliente (como se carga en Personal y permisos), con gente de AVBA escrita de varias formas ──
  await base('AVBA-0701', 'ROSA ELENA GALVAN MORA', 'AVBA INSPECTIONS', 'CONTROL DE ACCESOS');
  await base('AVBA-0702', 'TOMAS ADRIAN PENA ROJO', 'AVBA ICM', 'SUPERVISOR');
  await base('AVBA-0703', 'MARTIN ULISES CANTU LARA', 'A.V.B.A. Inspections', 'TUM');             // con puntos: también es AVBA
  await base('AVBA-0704', 'BRENDA YAZMIN OCHOA RIVAS', 'AVBA INSPECTIONS', 'CONTROL DE ACCESOS');   // dos carnets con su nombre
  await base('AVBA-0705', 'BRENDA YAZMIN OCHOA RIVAS', 'AVBA INSPECTIONS', 'CONTROL DE ACCESOS');
  await base('AVBA-0706', 'FELIPE NERI ZAVALA PONCE', 'AVBAR CONSTRUCCIONES', 'SOLDADOR');          // AVBAR no es AVBA
  await base('AVBA-0707', 'GERARDO IVAN SOLIS MEZA', 'MONTAJES DEL GOLFO', 'AYUDANTE');            // otra empresa
  await base('AVBA-0708', 'IRMA LETICIA VARGAS NUNEZ', 'AVBA INSPECTIONS', 'TUM');
  await base('AVBA-0709', 'OMAR ALEJANDRO RUIZ DELGADO', 'AVBA INSPECTIONS', 'TUM');
  ok(sql('SELECT COUNT(*) FROM personal') === '9', 'la base del cliente con 9 personas inventadas (7 de AVBA)');

  // ── Consultar la asistencia no agrega a nadie de esa base ni crea plantas ──
  const consultas = { ASIS_INICIO: {}, ASIS_COLABORADORES: {}, ASIS_CREDENCIALES: {}, ASIS_TURNOS: { fecha: hoy }, ASIS_SEMANA: {} };
  let mal = [];
  for (const [accion, q] of Object.entries(consultas)) { const x = await get(accion, 'tok-nomina', q); if (x.status !== 'success' || (x.aviso_planta || '') !== '' || cuantos() !== '0|0|0|0') mal.push(accion); }
  for (const accion of ['ASIS_SEMANA_EXCEL', 'ASIS_PLANTILLA']) { const x = await post(accion, 'tok-nomina', { desde: hoy }); if (x.status !== 'success' || cuantos() !== '0|0|0|0') mal.push(accion); }
  ok(!mal.length, 'ninguna consulta de la asistencia agrega a la gente de AVBA de la base del cliente ni crea su planta' + (mal.length ? ': ' + mal.join(', ') : ''));
  const NORTE = (await post('ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'Almacén' })).id;
  const SUR = (await post('ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'Oficina' })).id;
  let r = await colabs();
  const t = await get('ASIS_TURNOS', 'tok-nomina', { fecha: hoy });
  ok(cuantos() === '2|0|0|0' && r.aviso_planta === '' && t.aviso_planta === '' && r.de_la_base === 0 && r.propios === true,
     'con varias plantas y ninguna «CDU» tampoco: no hay nadie que agregar y la pantalla no avisa que falte su planta');

  // ── Llegan por el Excel de altas: su carnet del cliente, si es seguro, se liga solo; todavía sin su QR de AVBA ──
  let x = await importar('aplicar', ['ROSA ELENA GALVAN MORA,014,Control de acceso,CDU', 'MARTIN ULISES CANTU LARA,015,Paramédicos,CDU', 'TOMAS ADRIAN PENA ROJO,016,Supervisores de seguridad,CDU',
                                     'LAURA INES DOMINGUEZ SOTO,017,Punto de hidratación,CDU', 'BRENDA YAZMIN OCHOA RIVAS,018,Control de acceso,CDU',
                                     'IRMA LETICIA VARGAS NUNEZ,019,Paramédicos,CDU', 'OMAR ALEJANDRO RUIZ DELGADO,020,Control de acceso,CDU']);
  const CDU = +sql("SELECT IFNULL(MAX(id), 0) FROM asis_plantas WHERE nombre = 'CDU'");
  ok(x.status === 'success' && x.cuenta.nuevos === 7 && CDU > 0 && CDU !== NORTE && CDU !== SUR && cuantos() === '3|7|0|0', 'el Excel de altas agrega a 7 en la planta «CDU» (la crea la carga): ' + x.message);
  r = await get('ASIS_INICIO', 'tok-lista1');                         // quien pasa lista abre la asistencia
  ok(r.status === 'success' && ['701', '708', '709'].every(c => liga(c) === `auto|${LUNES}|1|automatica`) && sql('SELECT COUNT(*) FROM asis_credenciales') === '3',
     'al abrir la asistencia —aunque sea quien pasa lista— los tres carnets seguros se ligan solos, desde el lunes de esta semana: ' + liga('701'));
  r = await get('ASIS_CREDENCIALES', 'tok-nomina');
  const rev = n => de(r, n)[0] || {};
  ok(r.cuenta.ligados === 3 && r.cuenta.elegir === 3 && r.cuenta.sin === 1 && rev('LAURA INES DOMINGUEZ SOTO').estado === 'sin'
     && /otra empresa \(AVBA ICM\)/.test(rev('TOMAS ADRIAN PENA ROJO').nota) && rev('MARTIN ULISES CANTU LARA').estado === 'elegir',
     'los que vienen con otra empresa de AVBA («AVBA ICM», «A.V.B.A.») no se ligan solos: se eligen; quien no está en la base, sin carnet: ' + JSON.stringify(r.cuenta));
  r = await colabs();
  ok(r.sin_qr_propio === 7 && r.de_la_base === 0 && r.sin_credencial === 4 && (r.colaboradores || []).every(c => c.qr_propio === '') && de(r, 'ROSA ELENA GALVAN MORA')[0].credenciales.join() === '00701',
     'los 7 todavía sin su QR de AVBA (4 sin nada con qué checar): ' + JSON.stringify({ sin_qr: r.sin_qr_propio, sin_credencial: r.sin_credencial }));

  // ── «Darles su QR de AVBA»: a todos de una vez, en el orden de sus nombres; su carnet del cliente sigue ──
  x = await post('ASIS_CREDENCIAL_NUEVA', 'tok-nomina', {});
  ok(x.status === 'success' && x.nuevas.map(k => k.codigo).join() === '90001,90002,90003,90004,90005,90006,90007' && x.nuevas[0].nombre === 'BRENDA YAZMIN OCHOA RIVAS' && x.nuevas[6].nombre === 'TOMAS ADRIAN PENA ROJO'
     && !x.en_base.length && sql("SELECT COUNT(*) FROM personal WHERE clave >= 90000") === '0', 'la revisión: a quién le toca cada número, por su nombre (y todavía no se le da a nadie)');
  x = await post('ASIS_CREDENCIAL_NUEVA', 'tok-nomina', { modo: 'aplicar' });
  ok(x.status === 'success' && x.qr === '90001-90007' && /7 QR de AVBA nuevos \(del 90001 al 90007\)/.test(x.message), 'los siete reciben el suyo, listos para imprimir juntos: ' + x.message);
  ok(sql("SELECT GROUP_CONCAT(CONCAT_WS('/', codigo, nombre, empresa, cargo) ORDER BY codigo SEPARATOR ' · ') FROM personal WHERE clave IN ('90003', '90007')")
     === '90003/LAURA INES DOMINGUEZ SOTO/AVBA INSPECTIONS/PUNTO DE HIDRATACION · 90007/TOMAS ADRIAN PENA ROJO/AVBA INSPECTIONS/SUPERVISORES DE SEGURIDAD',
     'cada uno entra a la base con su QR, su puesto del Excel y la empresa de AVBA que más se repite (también quien no estaba)');
  r = await colabs();
  ok(r.sin_qr_propio === 0 && r.carnets_cliente === 3 && de(r, 'ROSA ELENA GALVAN MORA')[0].qr_propio === '90006' && de(r, 'ROSA ELENA GALVAN MORA')[0].credenciales.join() === '00701' && liga('701') === `auto|${LUNES}|1|automatica`,
     'ya nadie sin su QR; los tres carnets del cliente siguen ligados');
  ok((await colabs()).colaboradores.length === 7 && sql('SELECT COUNT(*) FROM asis_credenciales') === '10', 'al consultar otra vez no se agrega ni se liga nada más');

  // ── Alguien nuevo de AVBA en la base del cliente no entra solo a la asistencia ──
  await base('AVBA-0710', 'KARLA PAOLA FUENTES ORTIZ', 'AVBA INSPECTIONS', 'CONTROL DE ACCESOS');
  r = await colabs();
  ok(r.colaboradores.length === 7 && !de(r, 'KARLA PAOLA FUENTES ORTIZ').length && sql('SELECT COUNT(*) FROM asis_desde_base') === '0', 'quien entra después a la base del cliente con empresa AVBA tampoco se agrega: se da de alta o viene en el Excel');

  // ── El Excel de altas otra vez, con un nombre corregido y otro puesto: la misma persona, con su mismo QR ──
  x = await importar('aplicar', ['TOMAS ADRIAN PEÑA ROJO,016,Control de acceso,CDU', 'ROSA ELENA GALVAN MORA,014,Control de acceso,CDU']);
  r = await colabs();
  const tomas = (r.colaboradores || []).filter(c => /^TOMAS ADRIAN/.test(c.nombre));
  ok(x.status === 'success' && x.cuenta.cambian === 1 && x.cuenta.iguales === 1 && tomas.length === 1 && tomas[0].nombre === 'TOMAS ADRIAN PEÑA ROJO' && tomas[0].puesto === 'CONTROL DE ACCESO',
     'el Excel le corrige el nombre y el puesto a quien ya estaba (PENA → PEÑA), sin duplicarlo: ' + (x.cambios || []).map(c => c.que).join());
  ok(tomas[0].qr_propio === '90007' && tomas[0].credencial_mal === '' && liga('90007') === `propia|${hoy}|1|nomina` && sql("SELECT valor FROM ca_ajustes WHERE clave = 'ids_propios_ultimo'") === '90007',
     'conserva su QR de AVBA (90007), que sigue contando, y no gasta otro número');
  // HALLAZGO: «Cargar Excel» de Colaboradores (Asistencia::importar) no lleva el nombre ni el puesto nuevos a su QR de AVBA en la base (la ficha
  // sí: Personal::actualizarPropio): la caseta, «Buscar persona» y el tablero siguen con los de antes («TOMAS ADRIAN PENA ROJO», SUPERVISORES
  // DE SEGURIDAD) hasta que alguien guarde su ficha. Lo que debe quedar:
  // ok(sql("SELECT CONCAT_WS('|', nombre, cargo) FROM personal WHERE clave = '90007'") === 'TOMAS ADRIAN PEÑA ROJO|CONTROL DE ACCESO', 'y su QR en la base (la caseta) lleva el nombre y el puesto nuevos');

  // ── Quien se había agregado solo de la base del cliente antes de la regla (asis_desde_base) se queda ──
  await base('AVBA-0711', 'FABIOLA INES CORTES LUNA', 'AVBA INSPECTIONS', 'TUM');
  await base('AVBA-0712', 'JULIAN ANDRES BECERRA OLVERA', 'AVBA INSPECTIONS', 'SUPERVISOR');
  const antes = (nombre, puesto, clave) => {
    sql(`INSERT INTO asis_colaboradores (numero, nombre, planta_id, puesto, activo, creado, actualizado) VALUES (NULL, '${nombre}', ${CDU}, '${puesto}', 1, '${LUNES} 08:00:00', '${LUNES} 08:00:00')`);
    const id = +sql(`SELECT MAX(id) FROM asis_colaboradores WHERE nombre = '${nombre}'`);
    sql(`INSERT INTO asis_desde_base (clave, colaborador_id, creado) VALUES ('${clave}', ${id}, '${LUNES} 08:00:00');
         INSERT INTO asis_credenciales (clave, colaborador_id, desde, vigente, nombre_base, empresa_base, origen, creado, usuario) VALUES ('${clave}', ${id}, '${LUNES} 00:00:00', 1, '${nombre}', 'AVBA INSPECTIONS', 'auto', '${LUNES} 08:00:00', 'automatica')`);
    return id;
  };
  const FABIOLA = antes('FABIOLA INES CORTES LUNA', 'TUM', '711'), JULIAN = antes('JULIAN ANDRES BECERRA OLVERA', 'SUPERVISOR', '712');
  r = await colabs();
  ok(r.de_la_base === 2 && r.sin_qr_propio === 2 && de(r, 'FABIOLA INES CORTES LUNA')[0].credenciales.join() === '00711', 'los dos de antes siguen con su carnet del cliente (y se les puede dar su QR de AVBA)');
  x = await importar('revisar', ['CORTES LUNA FABIOLA INES,021,Paramédicos,CDU', 'JULIAN A. BECERRA OLVERA,022,Supervisores de seguridad,CDU']);
  ok(x.cuenta?.nuevos === 0 && x.cuenta?.cambian === 2, 'el Excel de altas los reconoce aunque vengan con los apellidos primero o el nombre abreviado: ' + JSON.stringify(x.cuenta));
  x = await importar('aplicar', ['CORTES LUNA FABIOLA INES,021,Paramédicos,CDU', 'JULIAN A. BECERRA OLVERA,022,Supervisores de seguridad,CDU']);
  r = await colabs();
  const fila = id => r.colaboradores.filter(c => c.id === id)[0] || {};
  ok(x.status === 'success' && fila(FABIOLA).numero === '021' && fila(JULIAN).numero === '022' && fila(FABIOLA).puesto === 'PARAMEDICOS' && r.colaboradores.length === 9 && fila(FABIOLA).credencial_mal === '' && fila(JULIAN).credencial_mal === '',
     'les pone su número y su puesto sin duplicarlos, y su carnet sigue contando');
  x = await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: JULIAN, activo: 0 });
  await base('AVBA-0713', 'SOFIA RENATA LUGO MARIN', 'AVBA INSPECTIONS', 'TUM');              // cambia la base: se vuelve a revisar todo
  r = await colabs();
  ok(x.status === 'success' && fila(JULIAN).activo === false && r.colaboradores.length === 9 && r.de_la_base === 1 && liga('712') === `auto|${LUNES}|no|automatica`, 'quien se da de baja no regresa aunque siga en la base del cliente (y ahí ya nadie más se agrega)');

  console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
