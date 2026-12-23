// Asistencia automática en CDU: lo que la caseta le registra a cada colaborador cuenta como «Asistió» (api/Asistencia.php:
// asis_credenciales, asistenciasDe, marcasDeAccesos, ASIS_CREDENCIALES, ASIS_CREDENCIALES_GUARDAR). Cada quien tiene su QR DE AVBA
// (90001…, origen «propia»: lo recibe al darlo de alta, al guardar su ficha o con «Darles su QR de AVBA») y también le sirve el CARNET DEL
// CLIENTE (AVBA-0287 = ID 00287) que tenga ligado: los dos son la misma persona y no cuenta dos veces. Quien llega por el Excel de altas
// todavía no tiene su QR: su carnet seguro se liga solo y lo dudoso se elige en «Ligar credenciales»; a quien ya tiene su QR no se le liga
// nada solo. Si el cliente cambia su base, el carnet deja de contar; el QR de AVBA no depende de ella.
// Contra la API local, con personas inventadas. El servidor «a las 12:00» de hoy (X-Prueba-Ahora). Cuentas: admin, nomina (administra la
// asistencia), lista1 (pasa lista). La regla de las jornadas tiene sus casos en php/asistencia_jornadas.php; dar de alta con su QR, la baja,
// «Darles su QR de AVBA» y apagar los carnets del cliente, en cdu_asistencia_test.mjs.
import { execSync } from 'node:child_process';
const A = 'http://localhost:8794/controlaccesos-cdu/api/index.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const dia = n => new Date(new Date(hoy + 'T12:00:00Z').getTime() + n * 86400e3).toISOString().slice(0, 10);
const AYER = dia(-1), ANTIER = dia(-2), MANANA = dia(1), D10 = dia(-10);
const LUNES = dia(-((new Date(hoy + 'T12:00:00Z').getUTCDay() + 6) % 7));           // el inicio de esta semana
const lunesDe = f => { const t = new Date(f + 'T12:00:00Z'); return new Date(t.getTime() - ((t.getUTCDay() + 6) % 7) * 86400e3).toISOString().slice(0, 10); };
const LUNES_D10 = lunesDe(D10);                                                     // el inicio de la semana de su alta
const dmy = f => f.slice(8, 10) + '/' + f.slice(5, 7) + '/' + f.slice(0, 4);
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
// El Excel de altas (aquí un .csv): [[número, nombre, puesto, planta]…]
const cargarAltas = async (filas, ahora) => {
  const fd = new FormData();
  fd.append('action', 'ASIS_IMPORTAR'); fd.append('modo', 'aplicar');
  fd.append('archivo', new Blob([['NOMBRE,N-ALTA,PUESTO,PLANTA', ...filas.map(([n, nombre, puesto, planta]) => `${nombre},${n},${puesto},${planta}`)].join('\n')], { type: 'text/csv' }), 'altas.csv');
  return (await fetch(A, { method: 'POST', headers: { 'X-Prueba-Ahora': ahora, Authorization: 'Bearer tok-nomina' }, body: fd })).json();
};
let n = 0;
const uid = () => 'asis-acc-' + (++n).toString().padStart(4, '0');
const marca = (colaborador_id, estado, capturado, fecha = hoy) => ({ uid: uid(), colaborador_id, estado, fecha, capturado });
// Un registro de la caseta (como los guarda ACCESO_REGISTRAR) a la hora que se diga. «recibido» es cuándo llegó al
// servidor: por omisión, a su hora (con señal).
const reg = (tipo, cap, codigo, mas = {}) => {
  const u = 'reg-' + (++n);
  sql(`INSERT INTO accesos_registros (uid,tipo,fecha,capturado,recibido,lugar,usuario,usuario_nombre,turno_fecha,turno,nombre,codigo,origen)
       VALUES ('${u}','${tipo}','${cap.slice(0, 10)}','${cap}','${mas.recibido || cap}','ACCESO','punto1','PUNTO 1','${cap.slice(0, 10)}','D','','${codigo}','${mas.origen || 'tarjeta'}')`);
  return u;
};
const fila = (r, id) => (r.colaboradores || []).filter(c => c.id === id)[0] || {};
const lista = async (planta_id, fecha = hoy, tok = 'tok-nomina', ahora = AHORA) => get('ASIS_LISTA', tok, { planta_id, fecha }, ahora);
const liga = (cid, clave) => sql(`SELECT CONCAT_WS('|', origen, LEFT(desde, 10), IFNULL(vigente, 'no'), nota) FROM asis_credenciales WHERE colaborador_id = ${cid} AND clave = '${clave}' ORDER BY id DESC LIMIT 1`);
// Los carnets del cliente que tiene ligados hoy (sin su QR de AVBA, del 90001 en adelante) y su QR de AVBA
const carnets = cid => sql(`SELECT IFNULL(GROUP_CONCAT(clave ORDER BY clave), '') FROM asis_credenciales WHERE colaborador_id = ${cid} AND vigente = 1 AND origen <> 'propia'`);
const suQr = cid => sql(`SELECT IFNULL(MAX(clave), '') FROM asis_credenciales WHERE colaborador_id = ${cid} AND vigente = 1 AND origen = 'propia'`);

(async () => {
  // ── Dos plantas y trece colaboradores del Excel de altas (hace diez días, todavía sin su QR de AVBA) y la base del cliente ──
  const CDU = (await post('ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'CDU' })).id;
  const OFI = (await post('ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'OFICINA' })).id;
  const AC = 'Control de acceso', PM = 'Paramédicos', SG = 'Supervisores de seguridad', HI = 'Punto de hidratación';
  let r = await cargarAltas([
    ['101', 'RAMIRO ESTEBAN VILLARREAL DUARTE', SG, 'CDU'],
    ['102', 'LUCIA MENDEZ RIOS', PM, 'CDU'],
    ['103', 'PEDRO VEGA CRUZ', AC, 'CDU'],
    ['104', 'ANA SOFIA TORRES LUNA', AC, 'CDU'],                         // dos carnets con su nombre, uno de otra empresa
    ['105', 'JOSE LUIS RAMOS', AC, 'CDU'],                               // en la base viene con su segundo apellido
    ['106', 'CARLOS IVAN NAVA SOTO', HI, 'CDU'],                         // no está en la base del cliente
    ['107', 'MARIA GUADALUPE REYES CANO', PM, 'CDU'],                    // dos colaboradoras con el mismo nombre
    ['108', 'MARIA GUADALUPE REYES CANO', AC, 'CDU'],
    ['109', 'JUAN PEREZ LOPEZ', AC, 'CDU'],                              // en la base hay un JUAN LOPEZ PEREZ: los apellidos al revés
    ['110', 'OSCAR DANIEL IBARRA FLORES', AC, 'CDU'],                    // dos carnets de la misma empresa: sólo uno se usa
    ['111', 'HUGO ARMANDO SALAS PINEDA', SG, 'CDU'],                     // dos carnets que entran los mismos días: son dos personas
    ['112', 'LUIS GARCIA', HI, 'CDU'],                                   // un nombre corto que se parece a muchos
    ['201', 'ERNESTO FABIAN QUINTERO LUGO', SG, 'OFICINA']], `${D10} 12:00:00`);    // su único tocayo en la base es de otra empresa
  const [N1, N2, N3, N4, N5, N6, N7, N8, N9, N10, N11, N12, S1] = ['101', '102', '103', '104', '105', '106', '107', '108', '109', '110', '111', '112', '201']
    .map(x => +sql(`SELECT id FROM asis_colaboradores WHERE numero = '${x}'`));
  ok(r.status === 'success' && r.cuenta.nuevos === 13 && N1 && N12 && S1 && sql('SELECT COUNT(*) FROM asis_credenciales') === '0' && sql('SELECT COUNT(*) FROM personal') === '0',
     'trece colaboradores del Excel de altas en dos plantas: todavía sin QR de AVBA ni carnet');
  const AV = 'AVBA INSPECTIONS', MG = 'MONTAJES DEL GOLFO';
  const base = [['AVBA-0287', 'VILLARREAL DUARTE, RAMIRO ESTEBAN', AV], ['AVBA-0288', 'Lucía Méndez Ríos', AV], ['AVBA-0289', 'PEDRO VEGA CRUZ', AV],
                ['AVBA-0300', 'ANA SOFIA TORRES LUNA', AV], ['AVBA-0301', 'ANA SOFIA TORRES LUNA', MG], ['AVBA-0302', 'JOSE LUIS RAMOS ORTEGA', AV],
                ['AVBA-0303', 'MARIA GUADALUPE REYES CANO', AV], ['AVBA-0304', 'MARIA GUADALUPE REYES CANO', AV],
                ['AVBA-0305', 'ERNESTO FABIAN QUINTERO LUGO', 'GRUAS DEL NORTE'], ['AVBA-0306', 'JUAN LOPEZ PEREZ', AV],
                ['AVBA-0310', 'OSCAR DANIEL IBARRA FLORES', AV], ['AVBA-0311', 'OSCAR DANIEL IBARRA FLORES', AV],
                ['AVBA-0312', 'HUGO ARMANDO SALAS PINEDA', AV], ['AVBA-0313', 'HUGO ARMANDO SALAS PINEDA', AV],
                ['AVBA-0320', 'LUIS ALBERTO GARCIA MORA', MG], ['AVBA-0321', 'LUIS GARCIA TREJO', MG], ['AVBA-0322', 'JOSE LUIS GARCIA PONCE', MG],
                ['AVBA-0323', 'LUIS ENRIQUE GARCIA SOSA', MG], ['AVBA-0324', 'LUIS GARCIA CAMPOS', MG], ['AVBA-0325', 'LUIS MANUEL GARCIA RUIZ', MG],
                ['AVBA-0150', 'OCTAVIO BELTRAN MEJIA', MG]];
  for (const [codigo, nombre, empresa] of base) await post('PADRON_GUARDAR', 'tok-admin', { codigo, nombre, empresa });
  // Lo que ya se leyó en la caseta de esos carnets (hace tres y dos días): sirve para elegir entre dos con el mismo nombre
  for (const d of [dia(-3), ANTIER]) for (const c of ['00310', '00312', '00313']) reg('entrada', `${d} 06:00:00`, c);

  // ── Revisar: qué carnet del cliente se propone ligar (sólo quien administra la asistencia) ──
  for (const tok of ['tok-lista1', 'tok-punto1', 'tok-planta', 'tok-cliente']) {
    const x = await get('ASIS_CREDENCIALES', tok);
    ok(x.status === 'error' && (x._http === 403 || /Sólo quien administra/.test(x.message)), `${tok.slice(4)} no ve las credenciales de los colaboradores`);
  }
  r = await get('ASIS_CREDENCIALES', 'tok-nomina');
  const de = id => fila(r, id);
  ok(r.status === 'success' && r.base === base.length && r.empresa === AV && r.desde === LUNES, `revisión: ${r.base} personas en la base del cliente; la empresa de la mayoría es ${r.empresa}; se propone contar desde el lunes`);
  ok(JSON.stringify(r.cuenta) === JSON.stringify({ ligados: 3, seguros: 0, elegir: 8, sin: 2, por_revisar: 0, total: 13 }),
     'los tres carnets seguros ya se ligaron solos; ocho hay que elegirlos y dos no están: ' + JSON.stringify(r.cuenta));
  ok(de(N1).estado === 'ligado' && de(N1).ligadas.length === 1 && de(N1).ligadas[0].id === '00287' && liga(N1, '287') === `auto|${LUNES_D10}|1|`,
     'el mismo nombre con los apellidos antes («APELLIDOS, NOMBRE») es la misma persona: su carnet 00287 se ligó solo, desde el inicio de la semana de su alta');
  ok(de(N2).estado === 'ligado' && de(N2).ligadas[0].id === '00288' && de(N3).ligadas[0].id === '00289', 'los acentos no estorban (Lucía Méndez Ríos = LUCIA MENDEZ RIOS)');
  ok(de(N4).estado === 'elegir' && de(N4).candidatos.length === 2 && de(N4).candidatos.filter(c => c.marcar).map(c => c.id).join() === '00300' && /se sugiere la de AVBA INSPECTIONS/.test(de(N4).nota),
     'dos carnets con el mismo nombre: hay que elegir, y se sugiere el de la empresa de la mayoría → ' + de(N4).nota);
  ok(de(N5).estado === 'elegir' && de(N5).candidatos[0].id === '00302' && de(N5).candidatos[0].igual === false && !de(N5).candidatos[0].marcar && /no es exactamente igual/.test(de(N5).nota),
     'un nombre más corto que el de la base no se propone marcado → ' + de(N5).nota);
  ok(de(N6).estado === 'sin' && !de(N6).candidatos.length, 'quien no está en la base del cliente queda sin carnet');
  ok(de(N7).estado === 'elegir' && de(N8).estado === 'elegir' && de(N7).candidatos.length === 2 && !de(N7).candidatos.some(c => c.marcar) && /2 colaboradores con este nombre/.test(de(N7).nota),
     'dos colaboradoras con el mismo nombre: no se adivina cuál carnet es de cada una → ' + de(N7).nota);
  ok(de(S1).estado === 'elegir' && !de(S1).candidatos[0].marcar && /otra empresa \(GRUAS DEL NORTE\)/.test(de(S1).nota), 'el único tocayo es de otra empresa: tampoco se propone marcado → ' + de(S1).nota);
  ok(de(N9).estado === 'elegir' && de(N9).candidatos[0].id === '00306' && de(N9).candidatos[0].igual === false && !de(N9).candidatos[0].marcar,
     'los apellidos al revés (JUAN PEREZ LOPEZ / JUAN LOPEZ PEREZ) no son el mismo nombre: sólo «parecido»');
  ok(de(N10).estado === 'elegir' && de(N10).candidatos.filter(c => c.marcar).map(c => c.id).join() === '00310' && /Sólo la 00310 se ha usado/.test(de(N10).nota)
     && de(N10).candidatos.map(c => c.usada).join() === 'true,false', 'dos carnets de la misma empresa y sólo uno se usa en la caseta: se sugiere ése → ' + de(N10).nota);
  ok(de(N11).estado === 'elegir' && de(N11).una_sola === true && !de(N11).candidatos.some(c => c.marcar) && /son dos personas/.test(de(N11).nota),
     'dos carnets que entran los mismos días: son dos personas, se marca sólo uno → ' + de(N11).nota);
  ok(de(N12).estado === 'sin' && !de(N12).candidatos.length && /varias personas con un nombre parecido/.test(de(N12).nota), 'un nombre corto que se parece a seis personas: no se enseña media base → ' + de(N12).nota);
  ok(!JSON.stringify(r).includes('OCTAVIO') && !/"usos"|"ultima"|\d{2}:\d{2}/.test(JSON.stringify(r.colaboradores)),
     'de la base del cliente sólo se enseña a quien se llama como un colaborador, y de su uso sólo si se ha usado (sin fechas ni horas)');
  ok(sql('SELECT COUNT(*) FROM asis_credenciales') === '3' && sql("SELECT GROUP_CONCAT(DISTINCT CONCAT(origen, '/', usuario)) FROM asis_credenciales") === 'auto/automatica',
     'sólo lo seguro se liga solo (los tres), a nombre del sistema; lo dudoso no');
  r = await get('ASIS_CREDENCIALES', 'tok-nomina');
  ok(sql('SELECT COUNT(*) FROM asis_credenciales') === '3' && r.cuenta.ligados === 3, 'otra revisión sin cambios no liga nada más');
  // Lo que quien administra quitó no se vuelve a ligar solo
  r = await post('ASIS_CREDENCIALES_GUARDAR', 'tok-nomina', { quitar: [{ colaborador_id: N3, clave: '289', anular: 1 }] });
  r = await get('ASIS_INICIO', 'tok-nomina');                         // (cambiaron las ligas: se vuelve a revisar)
  ok(liga(N3, '289').endsWith('|no|anulada') && carnets(N3) === '', 'una liga automática que se quitó («nunca fue suya») no se vuelve a ligar sola');

  // ── Guardar las ligas confirmadas ──
  r = await post('ASIS_CREDENCIALES_GUARDAR', 'tok-lista1', { ligas: [{ colaborador_id: N1, clave: '287' }] });
  ok(r._http === 403, 'quien pasa lista no liga carnets');
  r = await post('ASIS_CREDENCIALES_GUARDAR', 'tok-nomina', { desde: D10, ligas: [{ colaborador_id: N1, clave: '00287' }, { colaborador_id: N2, clave: '288' }, { colaborador_id: N3, clave: '289' }, { colaborador_id: N4, clave: '300' }] });
  ok(r.status === 'success' && r.ligadas === 2 && r.message.includes('2 credenciales ligadas') && r.message.includes('desde el ' + dmy(D10)) && liga(N1, '287') === `auto|${LUNES_D10}|1|`
     && liga(N3, '289') === `igual|${D10}|1|` && liga(N4, '300') === `igual|${D10}|1|`, 'los que ya estaban ligados se quedan como están; se ligan los demás (a mano, el que se había quitado): ' + r.message);
  r = await post('ASIS_CREDENCIALES_GUARDAR', 'tok-nomina', { ligas: [{ colaborador_id: S1, clave: '305' }] });
  ok(r.status === 'success' && r.message.includes('desde el ' + dmy(LUNES)) && liga(S1, '305') === `igual|${LUNES}|1|`, 'sin decir desde cuándo, cuentan desde el lunes de esta semana: ' + r.message);
  r = await post('ASIS_CREDENCIALES_GUARDAR', 'tok-nomina', { desde: MANANA, ligas: [{ colaborador_id: N10, clave: '310' }] });
  ok(r.status === 'error' && /no puede ser futuro/.test(r.message), 'no se liga «desde mañana»: ' + r.message);
  r = await post('ASIS_CREDENCIALES_GUARDAR', 'tok-nomina', { ligas: [{ colaborador_id: N3, clave: '288' }] });
  ok(r.status === 'error' && /ya está ligada a LUCIA MENDEZ RIOS/.test(r.message), 'un carnet es de un solo colaborador: ' + r.message);
  r = await post('ASIS_CREDENCIALES_GUARDAR', 'tok-nomina', { ligas: [{ colaborador_id: N6, clave: '150' }], forzar: 1 });
  ok(r.status === 'error' && /es de otra persona/.test(r.message) && !/OCTAVIO/.test(r.message), 'nómina no liga el carnet de alguien que se llama distinto, ni «forzando» (y no se le dice de quién es): ' + r.message);
  r = await post('ASIS_CREDENCIALES_GUARDAR', 'tok-nomina', { ligas: [{ colaborador_id: N6, clave: '999' }] });
  ok(r.status === 'error' && /no está en la base de credenciales/.test(r.message), 'ni un ID que no existe: ' + r.message);
  r = await post('ASIS_CREDENCIALES_GUARDAR', 'tok-nomina', { ligas: [{ colaborador_id: N6, clave: '15A' }] });
  ok(r.status === 'error' && /sólo números/.test(r.message), 'el ID lleva sólo números: ' + r.message);
  r = await post('ASIS_CREDENCIALES_GUARDAR', 'tok-admin', { ligas: [{ colaborador_id: N6, clave: '150' }] });
  ok(r.status === 'error' && r.message.includes('«OCTAVIO BELTRAN MEJIA» (MONTAJES DEL GOLFO), no de «CARLOS IVAN NAVA SOTO»'), 'Administración sí ve de quién es y tiene que confirmarlo: ' + r.message);
  r = await post('ASIS_CREDENCIALES_GUARDAR', 'tok-admin', { ligas: [{ colaborador_id: N6, clave: '150' }], forzar: 1 });
  ok(r.status === 'success' && r.ligadas === 1 && liga(N6, '150').startsWith('forzada|'), 'Administración lo liga confirmándolo (queda anotado que fue a propósito)');
  r = await post('ASIS_CREDENCIALES_GUARDAR', 'tok-admin', { quitar: [{ colaborador_id: N6, clave: '00150', anular: 1 }] });
  ok(r.status === 'success' && r.quitadas === 1 && liga(N6, '150').endsWith('|no|anulada') && sql(`SELECT quitado_por FROM asis_credenciales WHERE colaborador_id = ${N6}`) === 'admin',
     'quitarlo no borra nada: queda cerrado, con quién lo quitó → ' + r.message);
  r = await post('ASIS_CREDENCIALES_GUARDAR', 'tok-nomina', { desde: D10, ligas: [{ colaborador_id: N5, clave: '302' }] });
  ok(r.status === 'success' && liga(N5, '302').startsWith('elegida|'), 'el nombre parecido que se eligió en la revisión se liga, y queda anotado que fue elegido');

  // ── En la ficha del colaborador: el campo «Carnet del cliente (opcional)» (credenciales) y, al guardarla, su QR de AVBA ──
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: N9, credenciales: '00306' });
  ok(r.status === 'error' && r.codigo === 'CREDENCIAL_DUDA' && r.puede_forzar === true && r.clave === '00306' && r.message.includes('«JUAN LOPEZ PEREZ»') && r.message.includes('«JUAN PEREZ LOPEZ»') && suQr(N9) === '',
     'en la ficha: un nombre parecido se pregunta enseñando los dos nombres (y no se guarda nada) → ' + r.message);
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: N9, credenciales: '00306', forzar_credencial: ['00306'], credenciales_desde: AYER });
  ok(r.status === 'success' && liga(N9, '306') === `elegida|${AYER}|1|`, '…y confirmándolo se liga, desde el día que se diga');
  ok(/Su QR de AVBA es el 90001/.test(r.message) && suQr(N9) === '90001' && liga(N9, '90001') === `propia|${hoy}|1|` && sql("SELECT nombre FROM personal WHERE clave = '90001'") === 'JUAN PEREZ LOPEZ',
     'guardar la ficha de quien no lo tenía también le da su QR de AVBA, desde hoy: ' + r.message);
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: N7, credenciales: '303, 304', credenciales_desde: D10 });
  ok(r.status === 'success' && carnets(N7) === '303,304' && suQr(N7) === '90002', 'una persona puede tener dos carnets del cliente, además de su QR de AVBA');
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: N8, credenciales: '304', credenciales_antes: '' });
  ok(r.status === 'error' && /ya está ligada a MARIA GUADALUPE REYES CANO/.test(r.message), 'el carnet de la otra MARIA no se puede tomar mientras lo tenga ella');
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: N7, credenciales: '303', credenciales_antes: '304' });
  ok(r.status === 'error' && /cambiaron mientras/.test(r.message), 'si los carnets cambiaron con la ficha abierta, no se pisan: ' + r.message);
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: N7, credenciales: '303', credenciales_antes: '303, 304', anular_credencial: 1 });
  ok(r.status === 'success' && liga(N7, '304').endsWith('|no|anulada') && carnets(N7) === '303' && suQr(N7) === '90002', 'al quitar uno de la ficha diciendo que nunca fue suyo queda anulado (no se borra); su QR de AVBA ni se toca ni cuenta como «cambió»');
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: N8, credenciales: '304', credenciales_antes: '', credenciales_desde: D10 });
  ok(r.status === 'success' && liga(N8, '304') === `igual|${D10}|1|`, '…y libre para la otra persona');
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: N6, credenciales: 'abc' });
  ok(r.status === 'error' && /sólo números/.test(r.message), 'la ficha tampoco acepta letras: ' + r.message);
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: N6, credenciales: '150' });
  ok(r.status === 'error' && r.codigo === 'CREDENCIAL_DUDA' && r.puede_forzar === false && !/OCTAVIO/.test(r.message), 'ni el carnet de otra persona: ' + r.message);
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: N1, foraneo: 1 });
  ok(r.status === 'success' && liga(N1, '287') === `auto|${LUNES_D10}|1|`, 'guardar la ficha sin el campo no toca su carnet');
  r = await get('ASIS_COLABORADORES', 'tok-nomina');
  ok(fila(r, N1).credenciales.join() === '00287' && fila(r, N1).qr_propio === suQr(N1) && suQr(N1) !== '' && fila(r, N6).credenciales.length === 0 && fila(r, N6).qr_propio === ''
     && r.sin_credencial === 4 && r.sin_qr_propio === 9 && r.por_revisar === 0 && r.base_credenciales === base.length,
     `la lista de colaboradores dice el carnet y el QR de AVBA de cada uno: ${r.sin_credencial} sin nada con qué checar, ${r.sin_qr_propio} sin su QR (los QR de AVBA no cuentan como base del cliente)`);
  ok((await get('ASIS_INICIO', 'tok-nomina')).accesos === true, 'el inicio dice que el control de accesos se pudo leer');

  // ── «Darles su QR de AVBA» a los demás, menos a CARLOS (N6): con su QR ya nadie queda por elegir ──
  r = await post('ASIS_CREDENCIAL_NUEVA', 'tok-nomina', { ids: [N2, N3, N4, N5, N10, N11, N12, S1], modo: 'aplicar' });
  const QR = Object.fromEntries([N1, N2, N3, N4, N5, N7, N8, N9, N10, N11, N12, S1].map(c => [c, suQr(c)]));
  ok(r.status === 'success' && r.nuevas.length === 8 && Object.values(QR).every(q => /^900(0[1-9]|1[0-2])$/.test(q)) && new Set(Object.values(QR)).size === 12, '«Darles su QR de AVBA»: doce con el suyo (90001 a 90012); CARLOS, todavía no');
  r = await get('ASIS_CREDENCIALES', 'tok-nomina');
  ok(JSON.stringify(r.cuenta) === JSON.stringify({ ligados: 12, seguros: 0, elegir: 0, sin: 1, por_revisar: 0, total: 13 }) && r.base === base.length
     && fila(r, N1).ligadas.map(l => l.id + ':' + l.origen).sort().join() === `00287:auto,${QR[N1]}:propia`,
     'la revisión: con su QR de AVBA ya tienen con qué checar; sólo falta CARLOS: ' + JSON.stringify(r.cuenta));
  ok(carnets(N10) === '' && fila(r, N10).candidatos.map(c => c.id).join() === '00310,00311' && fila(r, N4).candidatos.length === 1 && fila(r, N4).candidatos[0].id === '00301',
     'los carnets del cliente que nadie eligió no se ligan solos y siguen a la vista (los dos de OSCAR, el otro de ANA)');

  // ── Lo que registra la caseta es su asistencia: con su QR de AVBA o con el carnet del cliente ──
  r = await lista(CDU);
  ok(fila(r, N1).estado === '' && fila(r, N1).credencial === true && fila(r, N11).credencial === true && fila(r, N6).credencial === false && r.accesos === true,
     'sin registros todavía nadie tiene asistencia; la lista dice quién tiene con qué checar (HUGO, sólo su QR de AVBA)');
  const firma0 = r.firma;
  reg('entrada', `${hoy} 06:05:00`, QR[N1]);                          // RAMIRO, con su QR de AVBA
  reg('salida', `${hoy} 06:10:00`, QR[N2]);                           // una salida de la mañana no es asistencia
  reg('entrada', `${hoy} 06:20:00`, '0289');                          // PEDRO, con el carnet del cliente: el ID con otros ceros es el mismo
  reg('entrada', `${hoy} 06:30:00`, '00150');                         // alguien que no es colaborador
  r = await lista(CDU, hoy, 'tok-lista1');
  let f = fila(r, N1);
  ok(f.estado === 'A' && f.hora === '06:05' && f.por === 'la caseta (entrada)' && f.origen === 'accesos' && f.entro === '06:05' && f.nota === '' && f.aviso === '' && r.firma !== firma0,
     'RAMIRO pasó su QR de AVBA a las 06:05: «Asistió», por la caseta (y la lista cambió de firma)');
  ok(fila(r, N2).estado === '' && fila(r, N3).estado === 'A' && fila(r, N3).hora === '06:20' && fila(r, N6).estado === '', 'la salida de LUCIA no cuenta; la entrada de PEDRO («0289» = «00289»), sí; el carnet que se le anuló a CARLOS, no');
  r = await get('ASIS_INICIO', 'tok-lista1');
  let pn = r.plantas.filter(p => p.id === CDU)[0];
  ok(pn.asistieron === 2 && pn.faltaron === 0 && pn.sin_marcar === 10, `cifras del día en CDU: ${pn.asistieron} asistieron, ${pn.sin_marcar} sin marcar`);

  // ── Con lo marcado a mano: gana lo que se decidió sabiendo más (se compara con la hora en que LLEGÓ el registro) ──
  await post('ASIS_MARCAR', 'tok-lista1', { marcas: [marca(N1, 'F', `${hoy} 09:00:00`)] });
  reg('entrada', `${hoy} 10:30:00`, '00287');                         // vuelve a entrar, ahora con el carnet del cliente: es él; su asistencia del día es la primera
  f = fila(await lista(CDU), N1);
  ok(f.estado === 'F' && f.origen === 'lista' && f.hora === '09:00' && f.entro === '06:05' && f.aviso === 'Se le marcó «No asistió» y la caseta registró su entrada a las 06:05.',
     'le marcan «No asistió» con el registro ya en el servidor: gana lo marcado, y se avisa → ' + f.aviso);
  await post('ASIS_MARCAR', 'tok-lista1', { marcas: [marca(N2, 'F', `${hoy} 07:00:00`), marca(N4, 'F', `${hoy} 08:00:00`), marca(N6, 'A', `${hoy} 07:05:00`), marca(N3, 'A', `${hoy} 10:00:00`)] });
  reg('entrada', `${hoy} 09:30:00`, '00288');                         // LUCIA llegó tarde
  reg('entrada', `${hoy} 06:15:00`, '00300', { recibido: `${hoy} 11:00:00` });   // ANA entró a las 06:15, pero la caseta no tenía señal: llegó a las 11:00
  r = await lista(CDU);
  f = fila(r, N2);
  ok(f.estado === 'A' && f.hora === '09:30' && f.origen === 'accesos' && /^LISTA PLANTA NORTE le había marcado «No asistió» a las 07:00, antes de que llegara su entrada a las 09:30/.test(f.aviso),
     'le marcaron falta a las 07:00 y entró a las 09:30: cuenta la entrada, y se avisa → ' + f.aviso);
  f = fila(r, N4);
  ok(f.estado === 'A' && f.hora === '06:15' && f.origen === 'accesos' && /antes de que llegara su entrada a las 06:15/.test(f.aviso),
     'la falta de las 08:00 se marcó sin saber que había entrado a las 06:15 (el registro llegó a las 11:00): cuenta la entrada');
  ok(fila(r, N6).estado === 'A' && fila(r, N6).origen === 'lista', 'quien no tiene QR de AVBA ni carnet sigue con el pase de lista a mano');
  f = fila(r, N3);
  ok(f.estado === 'A' && f.origen === 'lista' && f.hora === '10:00' && f.entro === '06:20' && f.aviso === '', 'confirmar a mano un «Asistió» de la caseta no avisa nada');

  // ── Qué lectura cuenta y para qué día (la regla completa: php/asistencia_jornadas.php) ──
  reg('entrada', `${AYER} 17:40:00`, '00303');                        // MARIA (N7) entró ayer al turno de noche con el carnet del cliente…
  reg('entrada', `${hoy} 01:30:00`, QR[N7]);                          // …y volvió a entrar de madrugada con su QR de AVBA: es el mismo turno
  reg('salida', `${AYER} 17:42:00`, '00304');                         // a la otra MARIA no se le leyó la entrada, pero salió por la tarde
  reg('entrada', `${ANTIER} 06:00:00`, '00306');                      // JUAN, antes de que su carnet contara (desde ayer)
  reg('entrada', `${hoy} 06:00:00`, '00306', { recibido: `${hoy} 05:30:00` });   // la tableta de la caseta, 30 minutos adelantada
  r = await lista(CDU);
  ok(fila(r, N7).estado === '' && fila(r, N7).credencial === true && fila(r, N9).estado === '', 'hoy no cuentan: la reentrada de madrugada del turno de noche (aunque sea con su otra credencial) ni un registro con la hora adelantada');
  reg('entrada', `${hoy} 07:00:00`, QR[N9], { origen: 'manual' });
  f = fila(await lista(CDU), N9);
  ok(f.estado === 'A' && f.hora === '07:00' && f.nota === 'ID escrito a mano', 'un ID escrito a mano en la caseta cuenta, y se anota');
  r = await lista(CDU, AYER);
  f = fila(r, N8);
  ok(fila(r, N7).estado === 'A' && fila(r, N7).hora === '17:40' && f.estado === 'A' && f.salio === '17:42' && f.entro === '' && f.por === 'la caseta (salida)' && f.nota === 'sin entrada registrada',
     'ayer: la entrada del turno de noche, y la salida de la tarde de quien no registró su entrada (anotado)');
  ok(fila(await lista(CDU, ANTIER), N9).estado === '', 'una entrada anterior al día desde el que cuenta su carnet no es asistencia');

  // ── Lo que no cuenta: registros borrados, días omitidos, después de la baja ──
  const u = reg('entrada', `${hoy} 06:40:00`, QR[S1]);
  ok(fila(await lista(OFI), S1).estado === 'A', 'ERNESTO entra con su QR de AVBA');
  sql(`DELETE FROM accesos_registros WHERE uid = '${u}'`);
  ok(fila(await lista(OFI), S1).estado === '', 'si el registro se borra en el control de accesos, la asistencia se va con él (no se copia nada)');
  reg('entrada', `${ANTIER} 06:00:00`, '00287');
  ok(fila(await lista(CDU, ANTIER), N1).estado === 'A', 'antier RAMIRO entró (con el carnet del cliente: todavía no tenía su QR)');

  // ── La semana: lo mismo que la lista de cada día, «sin entrada» aparte de «sin marcar», y su Excel ──
  r = await get('ASIS_SEMANA', 'tok-nomina', { desde: ANTIER });
  const sem = id => r.colaboradores.filter(c => c.id === id)[0];
  ok(sem(N1).marcas[hoy] === 'F' && sem(N1).marcas[ANTIER] === 'A' && sem(N7).marcas[AYER] === 'A' && sem(N7).marcas[hoy] === '' && sem(N6).marcas[hoy] === 'A' && r.accesos === true,
     'la semana cuenta igual las asistencias que salieron de la caseta y las marcadas a mano');
  ok(sem(N7).caseta[AYER] === 'entró a las 17:40' && sem(N8).caseta[AYER] === 'salió a las 17:42 · sin entrada registrada' && sem(N9).caseta[hoy] === 'entró a las 07:00 · ID escrito a mano' && !sem(N6).caseta[hoy],
     'dice qué días salieron de la caseta y cómo');
  ok(sem(N7).sin_entrada === 1 && sem(N7).sin_entrada_dias.join() === ANTIER && sem(N7).sin_marcar === 1 && sem(N6).sin_entrada === 0 && sem(N6).sin_marcar === 2 && r.totales.sin_entrada > 0
     && r.dias[0].sin_entrada > 0 && r.dias[2].sin_entrada === 0,
     `un día pasado sin nada de quien tenía con qué checar es «sin entrada» (no la pasó); de quien no tenía, «sin marcar»; hoy todavía no es «sin entrada» (${r.totales.sin_entrada} en total)`);
  ok(sem(N11).sin_entrada === 0 && sem(N11).sin_marcar === 3, 'HUGO recibió su QR de AVBA hoy y no tenía carnet: antier y ayer no son «sin entrada» (no tenía con qué checar)');
  ok(sem(N1).avisos[hoy] === 'Se le marcó «No asistió» y la caseta registró su entrada a las 06:05.' && /antes de que llegara su entrada a las 09:30/.test(sem(N2).avisos[hoy])
     && sem(N8).avisos[AYER] === 'Asistencia por la caseta: salió a las 17:42 · sin entrada registrada.' && !sem(N3).avisos[hoy],
     'y lo que conviene revisar antes de pagar: faltas a mano con registro de la caseta, salidas sin entrada, IDs escritos a mano');
  let distintos = [];
  for (const d of [ANTIER, AYER, hoy]) for (const pl of [CDU, OFI]) {
    const l = await lista(pl, d);
    for (const c of l.colaboradores) if (sem(c.id) && sem(c.id).marcas[d] !== c.estado) distintos.push(`${c.nombre} ${d}`);
  }
  ok(!distintos.length, 'la lista de cada día y la semana dicen lo mismo de cada persona' + (distintos.length ? ': ' + distintos.join(', ') : ''));
  r = await post('ASIS_SEMANA_EXCEL', 'tok-nomina', { desde: ANTIER });
  const x = await fetch(`http://localhost:8794/controlaccesos-cdu/${r.url}&token=tok-nomina`);
  const hojas = JSON.parse(execSync(`python3 -c "import zipfile,sys,io,json,re; z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())); print(json.dumps([z.read(n).decode() for n in sorted(z.namelist()) if re.match(r'xl/worksheets/sheet\\d+\\.xml', n)]))"`,
                                    { input: Buffer.from(await x.arrayBuffer()), maxBuffer: 64e6 }).toString());
  ok(hojas.length === 3 && />SE</.test(hojas[0]) && /Sin entrada/.test(hojas[0]) && /SE = sin entrada/.test(hojas[0]), 'Excel, hoja «Semana»: «SE» en los días sin entrada y su columna');
  ok(/De dónde salió/.test(hojas[1]) && hojas[1].includes('Entrada con la credencial ' + QR[N1]) && /Entrada con la credencial 00287/.test(hojas[1]) && /Control de accesos · registró PUNTO 1/.test(hojas[1])
     && /Salida con la credencial 00304 · sin entrada registrada/.test(hojas[1]) && /Pase de lista/.test(hojas[1]) && /ID escrito a mano/.test(hojas[1]),
     'hoja «Marcas»: los registros de la caseta que contaron (con qué credencial —su QR de AVBA o el carnet— y quién los registró) junto a lo marcado a mano');
  ok(/Qué revisar/.test(hojas[2]) && /Se le marcó «No asistió» y la caseta registró su entrada a las 06:05/.test(hojas[2]) && /sin entrada registrada/.test(hojas[2]), 'hoja «Revisar»: lo que conviene ver antes de pagar');

  r = await post('OMITIR', 'tok-admin', { fecha: ANTIER, aplicar: 1, motivo: 'PRUEBAS' });
  ok(r.status === 'success' && fila(await lista(CDU, ANTIER), N1).estado === '', 'un día omitido (pruebas) tampoco cuenta como asistencia');
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: N3, activo: false });
  ok(r.status === 'success' && liga(N3, '289').endsWith('|no|cerrada') && liga(N3, QR[N3]).endsWith('|no|cerrada'), 'al dar de baja a PEDRO su carnet y su QR de AVBA quedan libres (cerrados, con su historial)');
  r = await lista(CDU, hoy, 'tok-nomina');
  ok(fila(r, N3).estado === 'A' && fila(r, N3).entro === '06:20' && fila(r, N3).activo === false, 'dado de baja a las 12:00: su entrada de la mañana sigue contando y la lista lo muestra');
  reg('entrada', `${MANANA} 06:00:00`, '00289'); reg('entrada', `${MANANA} 06:02:00`, QR[N3]);
  r = await lista(CDU, MANANA, 'tok-nomina', `${MANANA} 12:00:00`);
  ok(fila(r, N3).estado !== 'A', 'una entrada posterior a su baja ya no es asistencia (ni con el carnet ni con su QR)');

  // ── La planta: la que tenía a la hora del registro ──
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: N9, planta_id: OFI });
  ok(r.status === 'success' && fila(await lista(OFI), N9).estado === 'A' && !fila(await lista(CDU), N9).id, 'JUAN cambia a la OFICINA a mediodía: sale en la lista de su planta de ahora, con su asistencia de la mañana');

  // ── La base del cliente cambia sin avisar (a mano, en Personal y permisos): el carnet deja de ser suyo; su QR de AVBA, no ──
  reg('entrada', `${AYER} 06:00:00`, '00288');
  let pid = sql("SELECT id FROM personal WHERE clave = '288'");
  r = await post('PADRON_GUARDAR', 'tok-admin', { id: +pid, codigo: '00288', nombre: 'ROBERTO CARLOS DIAZ PENA', empresa: MG }, `${hoy} 08:00:00`);
  r = await lista(CDU);
  ok(r.status === 'success' && fila(r, N2).estado === 'F' && fila(await lista(CDU, AYER), N2).estado === 'A',
     'el cliente le dio el carnet 00288 a otra persona a las 08:00: la entrada de las 09:30 ya no es de LUCIA (queda su falta); la de ayer sí');
  r = await get('ASIS_COLABORADORES', 'tok-nomina');
  ok(fila(r, N2).credencial_mal === 'otra' && r.por_revisar === 1, 'y se avisa en Colaboradores');
  r = await get('ASIS_CREDENCIALES', 'tok-nomina');
  ok(r.cuenta.por_revisar === 1 && /La credencial 00288 ahora está a nombre de otra persona/.test(fila(r, N2).nota) && !/ROBERTO/.test(JSON.stringify(r)), 'y en la revisión (sin decir de quién es ahora): ' + fila(r, N2).nota);
  // El corte queda anotado la primera vez: una edición posterior de esa persona en la base no lo mueve
  const corte = sql(`SELECT CONCAT(corte, '|', corte_por) FROM asis_credenciales WHERE colaborador_id = ${N2} AND clave = '288'`);
  await post('PADRON_GUARDAR', 'tok-admin', { id: +pid, codigo: '00288', nombre: 'ROBERTO CARLOS DIAZ PENA', empresa: MG, cargo: 'OPERADOR' });
  ok(corte.endsWith('|otra') && corte <= `${hoy} 08:00:00|otra` && sql(`SELECT CONCAT(corte, '|', corte_por) FROM asis_credenciales WHERE colaborador_id = ${N2} AND clave = '288'`) === corte
     && fila(await lista(CDU), N2).estado === 'F', 'la hora desde la que dejó de contar queda anotada: editar después a esa persona en la base no la mueve');
  // ROBERTO también es colaborador: el carnet 00288 está libre para él aunque LUCIA lo siga teniendo «ligado»
  const R1 = (await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { numero: '120', nombre: 'ROBERTO CARLOS DIAZ PENA', planta_id: CDU }, `${D10} 12:00:00`)).id;
  r = await get('ASIS_CREDENCIALES', 'tok-nomina');
  ok(fila(r, R1).estado === 'ligado' && carnets(R1) === '' && fila(r, R1).candidatos.length === 1 && fila(r, R1).candidatos[0].id === '00288' && fila(r, R1).candidatos[0].de_otro === '',
     'a ROBERTO, dado de alta con su QR de AVBA, el carnet que la base ya le dio no se le liga solo: queda a la vista y libre para ligarlo');
  r = await post('ASIS_CREDENCIALES_GUARDAR', 'tok-nomina', { desde: D10, ligas: [{ colaborador_id: R1, clave: '288' }] });
  ok(r.status === 'success' && r.ligadas === 1 && liga(N2, '288').endsWith('|no|cerrada') && /contó para otra persona hasta el/.test(r.message)
     && sql(`SELECT desde FROM asis_credenciales WHERE colaborador_id = ${R1} AND clave = '288'`) === corte.split('|')[0],
     'al ligarlo, la liga anterior se cierra sola y para el nuevo cuenta desde que dejó de contar para la anterior: ' + r.message);
  r = await lista(CDU);
  ok(fila(r, R1).estado === 'A' && fila(r, R1).hora === '09:30' && fila(r, N2).estado === 'F' && fila(await lista(CDU, AYER), N2).estado === 'A' && fila(await lista(CDU, AYER), R1).estado === '',
     'la entrada de las 09:30 es de ROBERTO; la de ayer sigue siendo de LUCIA (nadie cuenta dos veces)');
  reg('entrada', `${hoy} 10:45:00`, QR[N2]);
  f = fila(await lista(CDU), N2);
  ok(f.estado === 'A' && f.hora === '10:45' && f.origen === 'accesos' && f.credencial === true, 'LUCIA pasa su QR de AVBA a las 10:45 y cuenta: no depende de la base del cliente');
  // Una liga cortada no se va con la otra persona cuando el cliente le cambia el ID
  pid = sql("SELECT id FROM personal WHERE clave = '300'");
  await post('PADRON_GUARDAR', 'tok-admin', { id: +pid, codigo: '00300', nombre: 'TERESA NUNEZ VALLE', empresa: MG }, `${hoy} 05:00:00`);
  ok(fila(await lista(CDU), N4).estado === 'F' && fila(await get('ASIS_COLABORADORES', 'tok-nomina'), N4).credencial_mal === 'otra', 'el ID 00300 pasa a otra persona a las 05:00: la entrada de las 06:15 ya no es de ANA');
  await post('PADRON_GUARDAR', 'tok-admin', { id: +pid, codigo: '00600', nombre: 'TERESA NUNEZ VALLE', empresa: MG });
  reg('entrada', `${hoy} 11:30:00`, '00600');
  ok(liga(N4, '600') === '' && liga(N4, '300').split('|')[2] === '1' && fila(await get('ASIS_COLABORADORES', 'tok-nomina'), N4).credencial_mal === 'otra' && fila(await lista(CDU), N4).estado === 'F',
     'y si a esa otra persona le cambian el ID, la liga de ANA no se va con ella (sigue cortada, aunque el 00300 ya no esté en la base)');
  // Un carnet que ya no está en la base sigue contando
  reg('entrada', `${hoy} 08:10:00`, '00302');
  pid = sql("SELECT id FROM personal WHERE clave = '302'");
  await post('PADRON_ELIMINAR', 'tok-admin', { id: +pid });
  r = await get('ASIS_COLABORADORES', 'tok-nomina');
  ok(fila(r, N5).credencial_mal === 'fuera' && fila(await lista(CDU), N5).estado === 'A' && fila(await lista(CDU), N5).hora === '08:10', 'un carnet que ya no está en la base sigue contando, con aviso');
  // Al colaborador le cambian el nombre y ya no es el de su carnet: el carnet deja de contar; su QR de AVBA, que lleva su nombre, sigue
  const cambio = await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: N8, nombre: 'MARIA FERNANDA SOLIS PRADO' });
  r = await get('ASIS_COLABORADORES', 'tok-nomina');
  reg('entrada', `${MANANA} 06:10:00`, '00304');
  const conCarnet = fila(await lista(CDU, MANANA, 'tok-nomina', `${MANANA} 06:15:00`), N8);
  reg('entrada', `${MANANA} 06:20:00`, QR[N8]);
  const conQr = fila(await lista(CDU, MANANA, 'tok-nomina', `${MANANA} 12:00:00`), N8);
  ok(cambio.status === 'success' && cambio._http === 200 && fila(r, N8).credencial_mal === 'nombre' && conCarnet.estado === '' && conQr.estado === 'A' && conQr.hora === '06:20',
     'si al colaborador le cambian el nombre y ya no es el de su carnet, deja de contar desde ese momento y se avisa; con su QR de AVBA sigue contando');
  ok(fila(await lista(CDU, AYER), N8).estado === 'A', '…lo anterior al cambio sigue contando');
  const regreso = await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: N8, nombre: 'MARIA GUADALUPE REYES CANO' });
  ok(regreso.status === 'success' && fila(await get('ASIS_COLABORADORES', 'tok-nomina'), N8).credencial_mal === ''
     && fila(await lista(CDU, MANANA, 'tok-nomina', `${MANANA} 12:00:00`), N8).hora === '06:10', 'al corregir el nombre el carnet vuelve a contar');
  // El cliente corrige el ID de una persona en su base: la liga pasa al ID nuevo
  pid = sql("SELECT id FROM personal WHERE clave = '303'");
  r = await post('PADRON_GUARDAR', 'tok-admin', { id: +pid, codigo: '00390', nombre: 'MARIA GUADALUPE REYES CANO', empresa: AV });
  ok(r.status === 'success' && liga(N7, '303').endsWith('|no|cerrada') && liga(N7, '390') === `base|${hoy}|1|` && suQr(N7) === QR[N7], 'el cliente cambia el ID 00303 por el 00390: la liga pasa sola al nuevo (su QR de AVBA no cambia)');
  reg('entrada', `${MANANA} 17:40:00`, '00390');
  r = await lista(CDU, MANANA, 'tok-nomina', `${MANANA} 20:00:00`);
  ok(fila(r, N7).estado === 'A' && fila(r, N7).hora === '17:40' && fila(await lista(CDU, AYER), N7).estado === 'A', 'sus entradas con el ID nuevo cuentan, y las de antes con el anterior también');
  r = await get('ASIS_SEMANA', 'tok-nomina', { desde: ANTIER }, `${MANANA} 20:00:00`);
  ok(sem(N7).sin_entrada_dias.includes(hoy), 'y los días sin entrada de antes del cambio siguen siendo «sin entrada»');
  reg('entrada', `${MANANA} 05:20:00`, '00303');                       // alguien más sigue pasando el carnet que ya no es suyo
  r = await lista(CDU, MANANA, 'tok-nomina', `${MANANA} 20:00:00`);
  ok(fila(r, N7).estado === 'A' && fila(r, N7).hora === '17:40', 'lo que se lea después con el carnet que ya se le quitó no le estorba al nuevo');

  // ── Quitar la liga: «ya no lo usa» conserva lo que contó; «nunca fue suyo» lo quita ──
  reg('entrada', `${hoy} 06:45:00`, '00305');
  ok(fila(await lista(OFI), S1).estado === 'A', 'ERNESTO entró hoy a las 06:45, con el carnet del cliente');
  r = await post('ASIS_CREDENCIALES_GUARDAR', 'tok-nomina', { quitar: [{ colaborador_id: S1, clave: '305' }] });
  reg('entrada', `${MANANA} 06:45:00`, '00305');
  ok(r.status === 'success' && fila(await lista(OFI), S1).estado === 'A' && fila(await lista(OFI, MANANA, 'tok-nomina', `${MANANA} 12:00:00`), S1).estado === '',
     'al quitarle el carnet (ya no lo usa) lo que ya contó se conserva; lo que se lea después, no');
  r = await post('ASIS_CREDENCIALES_GUARDAR', 'tok-nomina', { quitar: [{ colaborador_id: N8, clave: '304', anular: 1 }] });
  ok(r.status === 'success' && fila(await lista(CDU, AYER), N8).estado === '', 'si nunca fue suyo, sus registros dejan de contar también hacia atrás');
  // El carnet que ERNESTO usó hasta hoy a mediodía se le da a otra persona «desde hace diez días»: lo que ya contó para él no se cuenta dos veces
  r = await post('ASIS_CREDENCIALES_GUARDAR', 'tok-admin', { desde: D10, forzar: 1, ligas: [{ colaborador_id: N6, clave: '305' }] });
  ok(r.status === 'success' && liga(N6, '305') === `forzada|${hoy}|1|` && /contó para otra persona hasta el .* a las 12:00/.test(r.message)
     && fila(await lista(OFI), S1).estado === 'A' && fila(await lista(CDU), N6).origen === 'lista',
     'un carnet que ya contó para una persona empieza a contar para la siguiente cuando terminó para la primera: ' + r.message);
  r = await lista(CDU, MANANA, 'tok-nomina', `${MANANA} 12:00:00`);
  ok(fila(r, N6).estado === 'A' && fila(r, N6).hora === '06:45' && fila(r, N6).origen === 'accesos', '…y lo que se lea después cuenta para la nueva');
  ok(sql('SELECT COUNT(*) FROM asis_marcas') === '5', 'la asistencia automática no escribe marcas: sólo están las cinco que se hicieron a mano');
  // Apagar los carnets del cliente (la caseta ya no deja entrar con ellos) no quita lo que contó
  r = await post('ASIS_CARNETS_APAGAR', 'tok-nomina', { apagar: 1 });
  ok(r.status === 'success' && fila(await lista(CDU, AYER), N2).estado === 'A' && fila(await lista(OFI), S1).estado === 'A' && fila(await lista(CDU), N5).estado === 'A',
     'apagar los carnets del cliente no quita la asistencia que ya contó con ellos');
  await post('ASIS_CARNETS_APAGAR', 'tok-nomina', { apagar: 0 });

  // ── Un carnet dudoso, por la ficha ──
  // Cada carnet dudoso se confirma por separado
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-admin', { id: N12, credenciales: '00320, 00150' });
  ok(r.codigo === 'CREDENCIAL_DUDA' && r.clave === '00150' && r.message.includes('«OCTAVIO BELTRAN MEJIA»'), 'dos carnets en la ficha: primero pregunta por uno (el 00150)');
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-admin', { id: N12, credenciales: '00320, 00150', forzar_credencial: ['00150'] });
  ok(r.codigo === 'CREDENCIAL_DUDA' && r.clave === '00320' && r.message.includes('«LUIS ALBERTO GARCIA MORA»') && carnets(N12) === '',
     'confirmar el primero no confirma el segundo: pregunta por el 00320 (y todavía no liga nada)');
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-admin', { id: N12, credenciales: '00320, 00150', forzar_credencial: ['00320', '00150'] });
  ok(r.status === 'success' && liga(N12, '320').startsWith('elegida|') && liga(N12, '150').startsWith('forzada|'), 'con los dos confirmados se ligan, cada uno como lo que es');
  await post('ASIS_COLABORADOR_GUARDAR', 'tok-admin', { id: N12, credenciales: '', credenciales_antes: '150, 320', anular_credencial: 1 });
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: N12, credenciales: '00320' });
  ok(r.status === 'error' && r.puede_forzar === false && /varias personas con un nombre parecido/.test(r.message) && !/ALBERTO|MONTAJES/.test(r.message),
     'a nómina, de un nombre corto que se parece a muchos no se le enseña la base de uno en uno: ' + r.message);
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: N12, credenciales: '00320', forzar_credencial: ['00320'] });
  ok(r.status === 'error' && carnets(N12) === '' && suQr(N12) === QR[N12], '…ni lo liga «confirmando» (y su QR de AVBA sigue)');
  // La pregunta que enseña un nombre de la base sólo se hace con el nombre ya guardado del colaborador
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: N11, nombre: 'BELTRAN MEJIA', credenciales: '150' });
  ok(r.status === 'error' && /Guarda primero el cambio de nombre/.test(r.message) && !/OCTAVIO/.test(r.message) && sql(`SELECT nombre FROM asis_colaboradores WHERE id = ${N11}`) === 'HUGO ARMANDO SALAS PINEDA',
     'cambiar el nombre y agregar un carnet dudoso a la vez no enseña de quién es: ' + r.message);
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { numero: '130', nombre: 'BELTRAN MEJIA', planta_id: CDU, credenciales: '150' });
  ok(r.status === 'success' && /Su credencial 00150 todavía no se ligó/.test(r.message) && r.credencial_pendiente === '00150' && !/OCTAVIO/.test(r.message) && carnets(r.id) === '' && suQr(r.id) === r.qr_propio && r.qr_propio !== '',
     'un colaborador nuevo con un carnet dudoso se agrega con su QR de AVBA y sin ligarlo (ni enseñar de quién es): ' + r.message);
  // Con el mismo nombre en el orden de la base («APELLIDOS, NOMBRE») y palabras cortas: se liga y no se da por roto
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00330', nombre: 'DE LA O, MARIA', empresa: AV });
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { numero: '131', nombre: 'MARIA DE LA O', planta_id: CDU, credenciales: '00330' });
  const N14 = r.id, QR14 = r.qr_propio;
  ok(r.status === 'success' && liga(N14, '330').startsWith('igual|') && fila(await get('ASIS_COLABORADORES', 'tok-nomina'), N14).credencial_mal === '', '«MARIA DE LA O» = «DE LA O, MARIA»: se liga al agregarla y la liga queda bien');

  // ── Lo marcado a mano gana sólo si quien marcó tenía a la vista el registro de la caseta ('visto': la hora de su lista) ──
  reg('entrada', `${hoy} 06:05:00`, QR14);
  r = await lista(CDU);
  ok(r.ahora === AHORA && (await get('ASIS_LISTA', 'tok-nomina', { planta_id: CDU, fecha: hoy, firma: r.firma })).ahora === AHORA, 'la lista dice la hora del servidor (también cuando no cambió)');
  await post('ASIS_MARCAR', 'tok-lista1', { marcas: [{ ...marca(N14, 'F', `${hoy} 09:00:00`), visto: `${hoy} 06:00:00` }] });
  f = fila(await lista(CDU), N14);
  ok(f.estado === 'A' && f.origen === 'accesos' && f.hora === '06:05' && /le marcó «No asistió» a las 09:00 sin tener a la vista su entrada a las 06:05/.test(f.aviso),
     'una falta marcada a las 09:00 con la lista de las 06:00 (sin señal) no le gana a la entrada de las 06:05: ' + f.aviso);
  await post('ASIS_MARCAR', 'tok-lista1', { marcas: [{ ...marca(N14, 'F', `${hoy} 09:10:00`), visto: `${hoy} 09:09:00` }] });
  f = fila(await lista(CDU), N14);
  ok(f.estado === 'F' && f.origen === 'lista' && f.aviso === 'Se le marcó «No asistió» y la caseta registró su entrada a las 06:05.', 'la misma falta marcada viendo el registro sí gana');
  // A un dado de baja no se le liga nada
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: N3, credenciales: '289' });
  const r2 = await post('ASIS_CREDENCIALES_GUARDAR', 'tok-nomina', { ligas: [{ colaborador_id: N3, clave: '289' }] });
  const r3 = await post('ASIS_CREDENCIAL_NUEVA', 'tok-nomina', { ids: [N3], modo: 'aplicar' });
  ok(r.status === 'error' && /dado de baja/.test(r.message) && r2.status === 'error' && /dado de baja/.test(r2.message) && carnets(N3) === '' && !(r3.nuevas || []).length && /dado de baja/.test((r3.omitidos[0] || {}).motivo || '') && suQr(N3) === '',
     'a un colaborador dado de baja no se le liga un carnet ni se le da su QR: ' + r.message);
  // Turno de noche: pasada la medianoche sigue trabajando el turno que ya contó ayer
  reg('entrada', `${hoy} 17:40:00`, QR[N10]);
  const MADRUGADA = `${MANANA} 00:30:00`;
  r = await lista(CDU, MANANA, 'tok-nomina', MADRUGADA);
  ok(fila(r, N10).estado === '' && fila(r, N10).entro_ayer === '17:40' && fila(r, N1).entro_ayer === '' && fila(await lista(CDU, hoy, 'tok-nomina', MADRUGADA), N10).estado === 'A',
     'a las 00:30 la lista de «hoy» dice que OSCAR entró ayer a las 17:40 (ese turno ya contó ayer)');
  await post('ASIS_MARCAR', 'tok-nomina', { marcas: [marca(N10, 'A', MADRUGADA, MANANA)] }, MADRUGADA);
  f = fila(await lista(CDU, MANANA, 'tok-nomina', MADRUGADA), N10);
  ok(f.estado === 'A' && f.origen === 'lista' && /la caseta ya contó ese turno el día anterior \(entró a las 17:40\)/.test(f.aviso), 'y si aun así se le marca «Asistió», se avisa para que no cuente doble: ' + f.aviso);

  // ── «Contar desde antes»: los carnets que se ligaron solos (los del Excel de altas) cuentan desde el lunes de la semana del alta;
  //    si la caseta ya llevaba días registrando antes de cargar la lista, quien administra mueve ese día hacia atrás (desde_auto).
  //    Sólo los automáticos, sólo hacia atrás ──
  await cargarAltas([['203', 'TERESA ADRIANA OLVERA NIETO', PM, 'CDU']], `${D10} 12:00:00`);
  const T1 = +sql("SELECT id FROM asis_colaboradores WHERE numero = '203'");
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00440', nombre: 'TERESA ADRIANA OLVERA NIETO', empresa: AV });
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00441', nombre: 'ULISES RAMON CASTANEDA PONCE', empresa: AV });
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00442', nombre: 'IRMA LETICIA VARGAS NUNEZ', empresa: AV });
  const T2 = (await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { numero: '202', nombre: 'ULISES RAMON CASTANEDA PONCE', planta_id: OFI, credenciales: '441', credenciales_desde: D10 }, `${D10} 12:00:00`)).id;
  const T3 = (await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { numero: '204', nombre: 'IRMA LETICIA VARGAS NUNEZ', planta_id: OFI }, `${D10} 12:00:00`)).id;
  ok(liga(T2, '441') === `igual|${D10}|1|` && liga(T2, suQr(T2)) === `propia|${D10}|1|`, 'una liga hecha a mano cuenta desde el día que se dijo; su QR de AVBA, desde el día en que se le dio');
  r = await get('ASIS_CREDENCIALES', 'tok-nomina');
  ok(liga(T1, '440') === `auto|${LUNES_D10}|1|`, 'el carnet seguro de quien llega por el Excel de altas se liga solo desde el lunes de la semana de su alta');
  ok(suQr(T3) !== '' && carnets(T3) === '' && fila(r, T3).estado === 'ligado' && fila(r, T3).candidatos.map(c => c.id + ':' + c.igual).join() === '00442:true',
     'el de quien se da de alta con su QR de AVBA, aunque también sea seguro, no: queda a la vista por si lo quiere usar');
  const D20 = dia(-20);
  r = await post('ASIS_CREDENCIALES_GUARDAR', 'tok-lista1', { desde_auto: 1, desde: D20 });
  ok(r._http === 403, 'quien pasa lista no cambia desde cuándo cuentan');
  r = await post('ASIS_CREDENCIALES_GUARDAR', 'tok-nomina', { desde_auto: 1 });
  ok(r.status === 'error' && /Di desde qué día/.test(r.message), 'sin el día no hay nada que mover: ' + r.message);
  r = await post('ASIS_CREDENCIALES_GUARDAR', 'tok-nomina', { desde_auto: 1, desde: MANANA });
  ok(r.status === 'error' && /no puede ser futuro/.test(r.message), 'ni «desde mañana»: ' + r.message);
  r = await post('ASIS_CREDENCIALES_GUARDAR', 'tok-nomina', { desde_auto: 1, desde: D20 });
  ok(r.status === 'success' && r.adelantadas === 2 && r.ligadas === 0 && r.message.includes(`2 credenciales que se ligaron solas cuentan ahora desde el ${dmy(D20)}`)
     && liga(T1, '440') === `auto|${D20}|1|contaba desde el ${LUNES_D10}; desde el ${D20} por nomina` && liga(N1, '287').startsWith(`auto|${D20}|1|`),
     `los automáticos (el de TERESA y el de RAMIRO) pasan a contar desde ese día y queda anotado de dónde venían: ${r.message}`);
  ok(liga(T2, '441') === `igual|${D10}|1|` && liga(T2, suQr(T2)) === `propia|${D10}|1|` && liga(N1, QR[N1]) === `propia|${hoy}|1|`, 'la liga hecha a mano y los QR de AVBA no se tocan');
  r = await post('ASIS_CREDENCIALES_GUARDAR', 'tok-nomina', { desde_auto: 1, desde: dia(-15) });
  ok(r.status === 'success' && r.adelantadas === 0 && /ya contaban desde el .* o antes: no cambió nada/.test(r.message) && liga(T1, '440').startsWith(`auto|${D20}|1|`),
     'una fecha posterior no mueve nada hacia adelante: ' + r.message);
  r = await get('ASIS_CREDENCIALES', 'tok-nomina');
  ok(fila(r, T1).ligadas[0].desde === D20 && fila(r, T1).ligadas[0].origen === 'auto', 'la revisión ya dice el día nuevo');

  console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
