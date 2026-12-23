// Llegadas por turno en CDU (api/Asistencia.php: ASIS_TURNOS, turnoDeLlegada, jornadaDe): de un día, a qué hora llegó cada quien del personal
// de AVBA al turno de día y al de noche, con su salida (aunque sea al día siguiente), quién no pasó su credencial y quién no tiene con qué
// checar. Cada quien checa con su QR de AVBA (90001…, el que recibe al darlo de alta) o con el carnet del cliente que tenga ligado: entrar con
// uno y salir con el otro es la misma jornada. Todos pasan por el mismo acceso: no sale la gente de otras empresas ni la de AVBA que sólo está
// en la base del cliente (en CDU no se agrega sola). El turno al que llegó sale de la hora, no del turno que tiene asignado (cuidado 37).
// Contra la API local, con personas inventadas; el servidor «a las 12:00» de hoy (X-Prueba-Ahora). Cuentas: nomina y admin (administran la
// asistencia), lista1 (pasa lista), cliente, planta y punto1 (caseta).
import { execSync } from 'node:child_process';
const A = 'http://localhost:8794/controlaccesos-cdu/api/index.php';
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
const turnos = (fecha, q = {}, tok = 'tok-nomina') => get('ASIS_TURNOS', tok, { fecha, ...q });
const nombres = l => (l || []).map(p => p.nombre);
const de = (l, nombre) => (l || []).filter(p => p.nombre === nombre)[0] || {};
const DIA = r => (r.turnos || []).filter(t => t.clave === 'D')[0]?.personas || [];
const NOCHE = r => (r.turnos || []).filter(t => t.clave === 'N')[0]?.personas || [];

(async () => {
  // ── La base del cliente: el carnet de RAMIRO, alguien de AVBA que no es colaborador y uno de otra empresa ──
  for (const [codigo, nombre, empresa, cargo] of [['AVBA-0801', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'AVBA INSPECTIONS', 'SUPERVISOR'],
       ['AVBA-0810', 'NADIA ELENA OCHOA PAZ', 'AVBA INSPECTIONS', 'TUM'], ['AVBA-0807', 'GERARDO IVAN SOLIS MEZA', 'MONTAJES DEL GOLFO', 'AYUDANTE']])
    await post('PADRON_GUARDAR', 'tok-admin', { codigo, nombre, empresa, cargo });
  // ── El personal de AVBA, dado de alta hace dos semanas: cada quien con su QR de AVBA (RAMIRO, además, con su carnet del cliente) ──
  const CDU = (await post('ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'CDU' }, `${D14} 12:00:00`)).id;
  const OFI = (await post('ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'OFICINA' }, `${D14} 12:00:00`)).id;
  const alta = (nombre, puesto, mas = {}) => post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { nombre, puesto, planta_id: CDU, ...mas }, `${D14} 12:00:00`);
  const RAMIRO = await alta('RAMIRO ESTEBAN VILLARREAL DUARTE', 'Supervisores de seguridad', { turno: 'D', credenciales: '00801', credenciales_desde: D14 });
  const LUCIA = await alta('LUCIA MENDEZ RIOS', 'Control de acceso', { turno: 'N' });              // tiene asignado el turno de noche
  const PEDRO = await alta('PEDRO VEGA CRUZ', 'Paramédicos', { turno: 'D' });
  const ANA = await alta('ANA SOFIA TORRES LUNA', 'Control de acceso', { turno: 'N' });
  const JOSE = await alta('JOSE LUIS RAMOS ORTEGA', 'Paramédicos', { turno: 'N' });
  const CARLOS = await alta('CARLOS IVAN NAVA SOTO', 'Punto de hidratación');
  const MARIA = await alta('MARIA GUADALUPE REYES CANO', 'Paramédicos', { turno: 'D' });
  const HUGO = await alta('HUGO ARMANDO SALAS PINEDA', 'Supervisores de seguridad', { turno: 'D' });
  ok(CDU && OFI && [RAMIRO, LUCIA, PEDRO, ANA, JOSE, CARLOS, MARIA, HUGO].map(x => x.qr_propio).join() === '90001,90002,90003,90004,90005,90006,90007,90008',
     'ocho de AVBA dados de alta hace dos semanas, cada uno con su QR (90001 a 90008)');
  // …y uno del Excel de altas, que todavía no recibe su QR de AVBA ni está en la base del cliente
  const fd = new FormData();
  fd.append('action', 'ASIS_IMPORTAR'); fd.append('modo', 'aplicar');
  fd.append('archivo', new Blob(['NOMBRE,N-ALTA,PUESTO,PLANTA\nOSCAR DANIEL IBARRA FLORES,301,Punto de hidratación,CDU\n'], { type: 'text/csv' }), 'altas.csv');
  let r = await (await fetch(A, { method: 'POST', headers: { 'X-Prueba-Ahora': `${D14} 12:00:00`, Authorization: 'Bearer tok-nomina' }, body: fd })).json();
  const OSCAR = +sql("SELECT IFNULL(MAX(id), 0) FROM asis_colaboradores WHERE numero = '301'");
  ok(r.status === 'success' && OSCAR > 0, 'y uno del Excel de altas que no tiene con qué checar');

  // ── Lo que registró la caseta (el mismo acceso para todos) ──
  reg('entrada', `${D3} 17:45:00`, PEDRO.qr_propio);                                       // antier de antier, al turno de noche
  reg('entrada', `${ANTIER} 05:40:00`, CARLOS.qr_propio); reg('salida', `${ANTIER} 17:45:00`, CARLOS.qr_propio);
  // Ayer
  reg('entrada', `${AYER} 05:38:00`, '00801'); reg('salida', `${AYER} 17:48:00`, RAMIRO.qr_propio);   // entró con el carnet del cliente y salió con su QR
  reg('entrada', `${AYER} 05:55:00`, LUCIA.qr_propio); reg('salida', `${AYER} 12:00:00`, LUCIA.qr_propio);   // salió a comer y volvió
  reg('entrada', `${AYER} 12:35:00`, LUCIA.qr_propio); reg('salida', `${AYER} 17:50:00`, LUCIA.qr_propio);
  reg('entrada', `${AYER} 05:41:00`, HUGO.qr_propio); reg('salida', `${AYER} 20:00:00`, HUGO.qr_propio, 'admin');   // la salida la dio Administración
  reg('salida', `${AYER} 17:52:00`, MARIA.qr_propio);                                      // no se leyó su entrada
  reg('entrada', `${AYER} 17:40:00`, ANA.qr_propio); reg('salida', `${hoy} 06:02:00`, ANA.qr_propio);        // turno de noche: sale hoy
  reg('entrada', `${AYER} 17:50:00`, JOSE.qr_propio);                                      // turno de noche sin salida registrada
  reg('entrada', `${AYER} 05:40:00`, '00807'); reg('entrada', `${AYER} 05:39:00`, '00810');        // otra empresa; de AVBA, sin ser colaboradora
  // Hoy (son las 12:00)
  reg('entrada', `${hoy} 05:42:00`, RAMIRO.qr_propio);
  reg('entrada', `${hoy} 05:50:00`, LUCIA.qr_propio); reg('salida', `${hoy} 09:01:00`, LUCIA.qr_propio); reg('entrada', `${hoy} 09:40:00`, LUCIA.qr_propio);
  reg('entrada', `${hoy} 04:10:00`, PEDRO.qr_propio);                                      // llegó temprano a su turno de día
  reg('entrada', `${hoy} 05:45:00`, '00807'); reg('entrada', `${hoy} 05:47:00`, '00810');
  // A mano: a RAMIRO le marcaron «No asistió» ayer viendo su entrada; a OSCAR (sin con qué checar) «Asistió»
  r = await post('ASIS_MARCAR', 'tok-nomina', { marcas: [{ uid: 'turnos-m1', colaborador_id: RAMIRO.id, fecha: AYER, estado: 'F', capturado: `${AYER} 08:00:00`, planta_id: CDU },
                                                       { uid: 'turnos-m2', colaborador_id: OSCAR, fecha: AYER, estado: 'A', capturado: `${AYER} 07:00:00`, planta_id: CDU }] });
  ok(r.status === 'success' && r.guardadas === 2, 'dos marcas a mano de ayer');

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
  ok(de(DIA(r), 'LUCIA MENDEZ RIOS').llego === `${AYER} 05:55:00` && !nombres(NOCHE(r)).includes('LUCIA MENDEZ RIOS'), 'LUCIA tiene asignado el turno de noche y llegó de día: sale en el de día (cuenta la hora a la que llegó)');
  ok(![...DIA(r), ...NOCHE(r), ...(r.sin_entrada || []), ...(r.sin_credencial || [])].some(p => /SOLIS MEZA|OCHOA PAZ/.test(p.nombre)),
     'no salen quien es de otra empresa ni quien es de AVBA sólo en la base del cliente, aunque entraron por el mismo acceso');
  let p = de(DIA(r), 'RAMIRO ESTEBAN VILLARREAL DUARTE');
  ok(p.llego === `${AYER} 05:38:00` && p.salio === `${AYER} 17:48:00` && p.minutos === 730 && p.dentro === false && p.puesto === 'SUPERVISORES DE SEGURIDAD' && p.planta === 'CDU',
     'llegó 05:38 con su carnet del cliente y salió 17:48 con su QR de AVBA: es la misma jornada, 12 h 10 min (con su puesto y su planta): ' + JSON.stringify({ llego: p.llego, salio: p.salio, minutos: p.minutos }));
  ok(p.marca?.estado === 'F' && /No asistió.*entrada a las 05:38/.test(p.aviso), 'y se ve que a mano le marcaron «No asistió» viendo su entrada: ' + p.aviso);
  p = de(DIA(r), 'LUCIA MENDEZ RIOS');
  ok(p.salio === `${AYER} 17:50:00` && p.minutos === 715 && (p.movs || []).length === 4 && p.movs[1][0] === 'S' && p.movs[2][1] === `${AYER} 12:35:00`,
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
     'sin con qué checar: OSCAR, con lo que se le marcó a mano');
  ok(r.cifras?.dia === 4 && r.cifras?.noche === 2 && r.cifras?.sin_entrada === 2 && r.cifras?.sin_credencial === 1 && r.cifras?.dentro === 0,
     'las cifras de ayer: 4 de día, 2 de noche, 2 sin entrada, 1 sin con qué checar, nadie de ayer sigue dentro: ' + JSON.stringify(r.cifras));
  // La misma regla que la lista: quien llegó por la caseta ese día tiene asistencia
  const lista = await get('ASIS_LISTA', 'tok-nomina', { planta_id: CDU, fecha: AYER });
  const conCaseta = (lista.colaboradores || []).filter(c => c.entro || c.salio).map(c => c.nombre).sort();
  ok(conCaseta.length === 6 && conCaseta.join('|') === [...nombres(DIA(r)), ...nombres(NOCHE(r))].sort().join('|'), 'las mismas personas con registro de la caseta que el pase de lista de ayer');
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

  // ── A OSCAR se le da hoy su QR de AVBA: desde hoy ya tiene con qué checar; ayer, no ──
  const suyo = await post('ASIS_CREDENCIAL_NUEVA', 'tok-nomina', { ids: [OSCAR], modo: 'aplicar' });
  r = await turnos(hoy);
  const ayer = await turnos(AYER);
  ok(suyo.qr === '90009' && !(r.sin_credencial || []).length && nombres(r.sin_entrada).at(-1) === 'OSCAR DANIEL IBARRA FLORES' && de(r.sin_entrada, 'OSCAR DANIEL IBARRA FLORES').ultima === null
     && nombres(ayer.sin_credencial).join() === 'OSCAR DANIEL IBARRA FLORES', 'con su QR (90009) OSCAR pasa hoy a «todavía no pasa su credencial» (al final: nunca ha llegado); ayer sigue sin con qué checar');

  // ── Hoy a las 21:00, de noche: quien sigue dentro y quien ya llegó al turno de noche ──
  reg('entrada', `${hoy} 17:44:00`, ANA.qr_propio);
  r = await get('ASIS_TURNOS', 'tok-nomina', { fecha: hoy }, `${hoy} 21:00:00`);
  ok(nombres(NOCHE(r)).join('|') === 'ANA SOFIA TORRES LUNA' && de(NOCHE(r), 'ANA SOFIA TORRES LUNA').dentro === true, 'a las 21:00: ANA llegó al turno de noche (17:44) y sigue dentro');
  ok(de(DIA(r), 'RAMIRO ESTEBAN VILLARREAL DUARTE').dentro === true, 'quien no registró su salida del turno de día sigue «dentro» hasta el reinicio de las 05:30 (la regla de En planta)');

  // ── Por planta: cada quien en la suya de ahora ──
  ok((await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: HUGO.id, planta_id: OFI })).status === 'success', 'HUGO se cambia a la planta OFICINA');
  r = await turnos(AYER, { planta_id: OFI });
  ok(r.status === 'success' && r.planta === 'OFICINA' && nombres(DIA(r)).join('|') === 'HUGO ARMANDO SALAS PINEDA' && !NOCHE(r).length && !(r.sin_entrada || []).length,
     'la planta OFICINA: sólo HUGO');
  r = await turnos(AYER, { planta_id: CDU });
  ok(!nombres(DIA(r)).includes('HUGO ARMANDO SALAS PINEDA') && DIA(r).length === 3, 'y en CDU ya no sale');

  // ── Administración AVBA también lo ve ──
  r = await turnos(AYER, {}, 'tok-admin');
  ok(r.status === 'success' && r.cifras?.dia === 4, 'Administración AVBA también lo ve');

  console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
