// Llegadas por turno (api/Asistencia.php: ASIS_TURNOS, turnoDeLlegada, jornadaDe): de un día, a qué hora llegó cada quien
// del personal de AVBA al turno de día y al de noche, con su salida (aunque sea al día siguiente), quién no pasó su
// credencial y quién no tiene credencial. Todos pasan por el mismo acceso: la gente de otras empresas no sale. Contra la API
// local, con personas inventadas; el servidor «a las 12:00» de hoy (X-Prueba-Ahora). Cuentas: nomina y admin (administran
// la asistencia), lista1 (pasa lista), cliente y punto1 (caseta).
import { execSync } from 'node:child_process';
const A = 'http://localhost:8794/api/index.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const dia = n => new Date(new Date(hoy + 'T12:00:00Z').getTime() + n * 86400e3).toISOString().slice(0, 10);
const AYER = dia(-1), ANTIER = dia(-2), D3 = dia(-3), D14 = dia(-14), MANANA = dia(1);
const AHORA = `${hoy} 12:00:00`;
const get = async (accion, tok, q = {}, ahora = AHORA) => {
  const r = await fetch(A + '?' + new URLSearchParams({ ...q, action: accion }), { headers: { 'X-Prueba-Ahora': ahora, Authorization: 'Bearer ' + tok } });
  return Object.assign(await r.json(), { _http: r.status });
};
const post = async (accion, tok, payload = {}, ahora = AHORA) => {
  const r = await fetch(A, { method: 'POST', headers: { 'X-Prueba-Ahora': ahora, 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
                             body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json(), { _http: r.status });
};
let n = 0;
// Un registro de la caseta (como los guarda ACCESO_REGISTRAR), recibido a su hora (con señal)
const reg = (tipo, cap, codigo, origen = 'tarjeta') => {
  const u = 'turnos-reg-' + (++n);
  sql(`INSERT INTO accesos_registros (uid,tipo,fecha,capturado,recibido,lugar,usuario,usuario_nombre,turno_fecha,turno,nombre,codigo,origen)
       VALUES ('${u}','${tipo}','${cap.slice(0, 10)}','${cap}','${cap}','ACCESO','punto1','PUNTO 1','${cap.slice(0, 10)}','D','','${codigo}','${origen}')`);
};
const base = (codigo, nombre, empresa, cargo = '') => post('PADRON_GUARDAR', 'tok-admin', { codigo, nombre, empresa, cargo });
const turnos = (fecha, q = {}, tok = 'tok-nomina') => get('ASIS_TURNOS', tok, { fecha, ...q });
const nombres = l => (l || []).map(p => p.nombre);
const de = (l, nombre) => (l || []).filter(p => p.nombre === nombre)[0] || {};
const DIA = r => (r.turnos || []).filter(t => t.clave === 'D')[0]?.personas || [];
const NOCHE = r => (r.turnos || []).filter(t => t.clave === 'N')[0]?.personas || [];

(async () => {
  // ── La base del cliente: personal de AVBA y uno de otra empresa que entra por el mismo acceso ──
  await base('00801', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'AVBA INSPECTIONS', 'SUPERVISOR');
  await base('00802', 'LUCIA MENDEZ RIOS', 'AVBA INSPECTIONS', 'CONTROL DE ACCESOS');
  await base('00803', 'PEDRO VEGA CRUZ', 'AVBA ICM', 'TUM');
  await base('00804', 'ANA SOFIA TORRES LUNA', 'AVBA INSPECTIONS', 'CONTROL DE ACCESOS');
  await base('00805', 'JOSE LUIS RAMOS ORTEGA', 'AVBA INSPECTIONS', 'TUM');
  await base('00806', 'CARLOS IVAN NAVA SOTO', 'AVBA ICM', 'AYUDANTE');
  await base('00807', 'GERARDO IVAN SOLIS MEZA', 'MONTAJES DEL GOLFO', 'AYUDANTE');
  await base('00808', 'MARIA GUADALUPE REYES CANO', 'AVBA INSPECTIONS', 'TUM');
  await base('00809', 'HUGO ARMANDO SALAS PINEDA', 'AVBA INSPECTIONS', 'SUPERVISOR');
  // El personal de AVBA se agrega solo a la asistencia la primera vez que se consulta (hace dos semanas)
  let r = await get('ASIS_COLABORADORES', 'tok-nomina', {}, `${D14} 12:00:00`);
  ok(r.status === 'success' && (r.colaboradores || []).length === 8, 'los 8 de AVBA se agregaron solos a la asistencia hace dos semanas: ' + (r.colaboradores || []).length);
  const ATC = (r.colaboradores || [])[0]?.planta_id;
  const OSCAR = (await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { numero: '301', nombre: 'OSCAR DANIEL IBARRA FLORES', planta_id: ATC }, `${D14} 12:00:00`)).id;
  ok(ATC && OSCAR, 'y uno agregado a mano que no tiene credencial de acceso');
  const CDU = (await post('ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'CDU' }, `${D14} 12:00:00`)).id;

  // ── Lo que registró la caseta (el mismo acceso para todos) ──
  reg('entrada', `${D3} 17:45:00`, '00803');                                           // antier de antier, al turno de noche
  reg('entrada', `${ANTIER} 05:40:00`, '00806'); reg('salida', `${ANTIER} 17:45:00`, '00806');
  // Ayer
  reg('entrada', `${AYER} 05:38:00`, '00801'); reg('salida', `${AYER} 17:48:00`, '00801');
  reg('entrada', `${AYER} 05:55:00`, '00802'); reg('salida', `${AYER} 12:00:00`, '00802');   // salió a comer y volvió
  reg('entrada', `${AYER} 12:35:00`, '00802'); reg('salida', `${AYER} 17:50:00`, '00802');
  reg('entrada', `${AYER} 05:41:00`, '00809'); reg('salida', `${AYER} 20:00:00`, '00809', 'admin');   // la salida la dio Administración
  reg('salida', `${AYER} 17:52:00`, '00808');                                          // no se leyó su entrada
  reg('entrada', `${AYER} 17:40:00`, '00804'); reg('salida', `${hoy} 06:02:00`, '00804');      // turno de noche: sale hoy
  reg('entrada', `${AYER} 17:50:00`, '00805');                                         // turno de noche sin salida registrada
  reg('entrada', `${AYER} 05:40:00`, '00807');                                         // otra empresa
  // Hoy (son las 12:00)
  reg('entrada', `${hoy} 05:42:00`, '00801');
  reg('entrada', `${hoy} 05:50:00`, '00802'); reg('salida', `${hoy} 09:01:00`, '00802'); reg('entrada', `${hoy} 09:40:00`, '00802');
  reg('entrada', `${hoy} 04:10:00`, '00803');                                          // llegó temprano a su turno de día
  reg('entrada', `${hoy} 05:45:00`, '00807');                                          // otra empresa
  // A mano: a RAMIRO le marcaron «No asistió» ayer viendo su entrada; a OSCAR (sin credencial) «Asistió»
  r = await post('ASIS_MARCAR', 'tok-nomina', { marcas: [{ uid: 'turnos-m1', colaborador_id: de((await get('ASIS_COLABORADORES', 'tok-nomina')).colaboradores, 'RAMIRO ESTEBAN VILLARREAL DUARTE').id, fecha: AYER, estado: 'F', capturado: `${AYER} 08:00:00`, planta_id: ATC },
                                                       { uid: 'turnos-m2', colaborador_id: OSCAR, fecha: AYER, estado: 'A', capturado: `${AYER} 07:00:00`, planta_id: ATC }] });
  ok(r.status === 'success', 'dos marcas a mano de ayer');

  // ── Quién puede verlo ──
  for (const tok of ['tok-lista1', 'tok-cliente', 'tok-punto1', 'tok-planta']) {
    const x = await turnos(hoy, {}, tok);
    ok(x.status === 'error' && (x._http === 403 || /Sólo quien administra/.test(x.message)), `${tok.slice(4)} no ve las llegadas por turno`);
  }
  ok((await turnos(MANANA)).status === 'error', 'un día que todavía no llega: error');
  ok((await turnos(hoy, { planta_id: 99999 })).status === 'error', 'una planta que no existe: error');

  // ── Ayer: turno de día y turno de noche completos ──
  r = await turnos(AYER);
  ok(r.status === 'success' && r.fecha === AYER && r.accesos === true, 'ayer: responde');
  ok(nombres(DIA(r)).join('|') === 'RAMIRO ESTEBAN VILLARREAL DUARTE|HUGO ARMANDO SALAS PINEDA|LUCIA MENDEZ RIOS|MARIA GUADALUPE REYES CANO',
     'turno de día, por hora de llegada (05:38, 05:41, 05:55 y la salida sin entrada de las 17:52): ' + nombres(DIA(r)).join(', '));
  ok(nombres(NOCHE(r)).join('|') === 'ANA SOFIA TORRES LUNA|JOSE LUIS RAMOS ORTEGA', 'turno de noche (17:40 y 17:50): ' + nombres(NOCHE(r)).join(', '));
  ok(![...DIA(r), ...NOCHE(r), ...(r.sin_entrada || []), ...(r.sin_credencial || [])].some(p => /SOLIS MEZA/.test(p.nombre)),
     'quien no es de AVBA no sale, aunque entró por el mismo acceso');
  let p = de(DIA(r), 'RAMIRO ESTEBAN VILLARREAL DUARTE');
  ok(p.llego === `${AYER} 05:38:00` && p.salio === `${AYER} 17:48:00` && p.minutos === 730 && p.dentro === false && p.puesto === 'SUPERVISOR' && p.planta === 'ATC III Y IV',
     'llegó 05:38, salió 17:48: 12 h 10 min (con su puesto y su planta): ' + JSON.stringify({ llego: p.llego, salio: p.salio, minutos: p.minutos }));
  ok(p.marca?.estado === 'F' && /No asistió.*entrada a las 05:38/.test(p.aviso), 'y se ve que a mano le marcaron «No asistió» viendo su entrada: ' + p.aviso);
  p = de(DIA(r), 'LUCIA MENDEZ RIOS');
  ok(p.llego === `${AYER} 05:55:00` && p.salio === `${AYER} 17:50:00` && p.minutos === 715 && (p.movs || []).length === 4 && p.movs[1][0] === 'S' && p.movs[2][1] === `${AYER} 12:35:00`,
     'salió a comer y volvió: su salida es la última (17:50) y se ven sus cuatro movimientos: ' + JSON.stringify(p.movs));
  p = de(DIA(r), 'HUGO ARMANDO SALAS PINEDA');
  ok(p.salio === `${AYER} 20:00:00` && p.salio_admin === true && p.minutos === null, 'la salida que dio Administración se dice así (y no cuenta tiempo): ' + JSON.stringify({ salio: p.salio, admin: p.salio_admin }));
  p = de(DIA(r), 'MARIA GUADALUPE REYES CANO');
  ok(p.llego === '' && p.salio === `${AYER} 17:52:00` && (p.notas || []).includes('sin entrada registrada'), 'sin su entrada: cuenta por su salida de la tarde, en el turno de día');
  p = de(NOCHE(r), 'ANA SOFIA TORRES LUNA');
  ok(p.llego === `${AYER} 17:40:00` && p.salio === `${hoy} 06:02:00` && p.minutos === 742, 'turno de noche: llegó 17:40 y salió hoy a las 06:02 (12 h 22 min): ' + JSON.stringify({ salio: p.salio, minutos: p.minutos }));
  p = de(NOCHE(r), 'JOSE LUIS RAMOS ORTEGA');
  ok(p.llego === `${AYER} 17:50:00` && p.salio === '' && p.dentro === false, 'sin salida y pasado el reinicio de las 05:30: «sin salida registrada» (no «dentro»)');
  ok(nombres(r.sin_entrada).join('|') === 'CARLOS IVAN NAVA SOTO|PEDRO VEGA CRUZ', 'sin entrada: primero quien la última vez llegó de día, luego de noche: ' + nombres(r.sin_entrada).join(', '));
  p = de(r.sin_entrada, 'CARLOS IVAN NAVA SOTO');
  ok(p.ultima?.fecha === ANTIER && p.ultima?.turno === 'D' && p.ultima?.llego === `${ANTIER} 05:40:00` && p.ultima?.salio === `${ANTIER} 17:45:00`, 'con su última llegada (antier, de día, y su salida)');
  ok(de(r.sin_entrada, 'PEDRO VEGA CRUZ').ultima?.turno === 'N', 'la de PEDRO fue al turno de noche');
  ok(nombres(r.sin_credencial).join('|') === 'OSCAR DANIEL IBARRA FLORES' && de(r.sin_credencial, 'OSCAR DANIEL IBARRA FLORES').marca?.estado === 'A',
     'sin credencial: OSCAR, con lo que se le marcó a mano');
  ok(r.cifras?.dia === 4 && r.cifras?.noche === 2 && r.cifras?.sin_entrada === 2 && r.cifras?.sin_credencial === 1 && r.cifras?.dentro === 0,
     'las cifras de ayer: 4 de día, 2 de noche, 2 sin entrada, 1 sin credencial, nadie de ayer sigue dentro: ' + JSON.stringify(r.cifras));
  // La misma regla que la lista: quien llegó por la caseta ese día tiene asistencia
  const lista = await get('ASIS_LISTA', 'tok-nomina', { planta_id: ATC, fecha: AYER });
  const conCaseta = (lista.colaboradores || []).filter(c => c.entro || c.salio).map(c => c.nombre).sort();
  ok(conCaseta.join('|') === [...nombres(DIA(r)), ...nombres(NOCHE(r))].sort().join('|'), 'las mismas personas con registro de la caseta que el pase de lista de ayer');
  const sinCambios = await turnos(AYER, { firma: r.firma });
  ok(sinCambios.status === 'success' && sinCambios.sin_cambios === true && sinCambios.ahora === AHORA, 'sin cambios: sólo lo dice (pocos datos)');

  // ── Hoy a las 12:00: el turno de día en curso ──
  r = await turnos(hoy);
  ok(nombres(DIA(r)).join('|') === 'PEDRO VEGA CRUZ|RAMIRO ESTEBAN VILLARREAL DUARTE|LUCIA MENDEZ RIOS' && NOCHE(r).length === 0,
     'hoy: llegaron al turno de día (04:10, 05:42, 05:50); al de noche, nadie todavía: ' + nombres(DIA(r)).join(', '));
  p = de(DIA(r), 'PEDRO VEGA CRUZ');
  ok(p.llego === `${hoy} 04:10:00` && p.dentro === true, 'quien llegó a las 04:10 a su turno de día sigue dentro (el reinicio de las 05:30 no lo saca)');
  p = de(DIA(r), 'LUCIA MENDEZ RIOS');
  ok(p.dentro === true && p.salio === '' && (p.movs || []).length === 3, 'salió a las 09:01 y volvió a las 09:40: sigue dentro');
  ok(de(DIA(r), 'RAMIRO ESTEBAN VILLARREAL DUARTE').dentro === true && r.cifras?.dentro === 3, 'los tres siguen dentro: ' + r.cifras?.dentro);
  ok(nombres(r.sin_entrada).join('|') === 'CARLOS IVAN NAVA SOTO|HUGO ARMANDO SALAS PINEDA|MARIA GUADALUPE REYES CANO|ANA SOFIA TORRES LUNA|JOSE LUIS RAMOS ORTEGA',
     'todavía no pasan su credencial: los de día primero, luego los de noche de ayer: ' + nombres(r.sin_entrada).join(', '));
  p = de(r.sin_entrada, 'ANA SOFIA TORRES LUNA');
  ok(p.ultima?.fecha === AYER && p.ultima?.turno === 'N' && p.ultima?.salio === `${hoy} 06:02:00`, 'ANA: su última llegada fue anoche y salió hoy a las 06:02');
  ok(r.planta === 'Todas las plantas' && (r.turnos || [])[0]?.cambio === '05:30' && (r.turnos || [])[0]?.desde === '03:30' && (r.turnos || [])[1]?.desde === '15:30',
     'cada turno dice su cambio de turno y desde qué hora cuenta la llegada');

  // ── Hoy a las 21:00, de noche: quien sigue dentro y quien ya llegó al turno de noche ──
  reg('entrada', `${hoy} 17:44:00`, '00804');
  r = await get('ASIS_TURNOS', 'tok-nomina', { fecha: hoy }, `${hoy} 21:00:00`);
  ok(nombres(NOCHE(r)).join('|') === 'ANA SOFIA TORRES LUNA' && de(NOCHE(r), 'ANA SOFIA TORRES LUNA').dentro === true, 'a las 21:00: ANA llegó al turno de noche (17:44) y sigue dentro');
  ok(de(DIA(r), 'RAMIRO ESTEBAN VILLARREAL DUARTE').dentro === true, 'quien no registró su salida del turno de día sigue «dentro» hasta el reinicio de las 05:30 (la regla de En planta)');

  // ── Por planta: cada quien en la suya de ahora ──
  const hugo = de((await get('ASIS_COLABORADORES', 'tok-nomina')).colaboradores, 'HUGO ARMANDO SALAS PINEDA');
  ok((await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: hugo.id, nombre: hugo.nombre, planta_id: CDU })).status === 'success', 'HUGO se cambia a la planta CDU');
  r = await turnos(AYER, { planta_id: CDU });
  ok(r.status === 'success' && r.planta === 'CDU' && nombres(DIA(r)).join('|') === 'HUGO ARMANDO SALAS PINEDA' && !NOCHE(r).length && !(r.sin_entrada || []).length,
     'la planta CDU: sólo HUGO');
  r = await turnos(AYER, { planta_id: ATC });
  ok(!nombres(DIA(r)).includes('HUGO ARMANDO SALAS PINEDA') && DIA(r).length === 3, 'y en ATC III Y IV ya no sale');

  // ── Administración AVBA también lo ve ──
  r = await turnos(AYER, {}, 'tok-admin');
  ok(r.status === 'success' && r.cifras?.dia === 4, 'Administración AVBA también lo ve');

  console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
