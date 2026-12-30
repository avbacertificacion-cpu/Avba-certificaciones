// LA NÓMINA CON UN SOLO QR (planta LAL, cuidado 60; llegó de El Clérigo). Pedido del usuario (26/12/2026): «prepara todo para el módulo del pago de nómina de clérigo».
// El personal de AVBA ya tiene su QR en «Personal por empresa»: con ése pasa por la caseta, con ése se cuentan sus días y con ellos se le paga. Un
// solo QR por persona (en CDU, con dos, siguieron pasando con el de antes y la nómina no les contó sus días). De punta a punta:
//  1) los de AVBA se agregan solos a Colaboradores, con su mismo QR  2) sus entradas por la caseta son sus días  3) sueldo por puesto o propio
//  4) sus datos de pago, a mano o con el enlace del registro  5) el pago con su comprobante  6) a quien se da de alta en Nómina se le agrega a
//  «Personal por empresa», una sola vez  7) la baja y el regreso  8) quién puede.
// Contra la planta LAL (plantas.sh). El reloj del servidor se fija en un sábado, el último día de la semana de la nómina. Personas inventadas.
import { execSync } from 'node:child_process';
const B = 'http://localhost:8796/', LAL = B + 'controlaccesos-lal/', API = LAL + 'api/index.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_lal -e "${q}"`).toString().trim();
const dia = (f, n) => new Date(new Date(f + 'T12:00:00Z').getTime() + n * 86400e3).toISOString().slice(0, 10);
const real = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const SAB = dia(real, -new Date(real + 'T12:00:00Z').getUTCDay() - 1), D0 = dia(SAB, -6);      // el último sábado y el domingo de su semana
const H = { 'X-Prueba-Ahora': SAB + ' 20:30:00' };
const leer = async r => { const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch (e) {} return Object.assign(j, { http: r.status, crudo: t }); };
const post = async (a, tok, payload = {}, h = {}) => leer(await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json', ...H, Authorization: 'Bearer ' + tok, ...h }, body: JSON.stringify({ action: a, payload }) }));
const get = async (a, tok, q = {}) => leer(await fetch(API + '?' + new URLSearchParams({ ...q, action: a }), { headers: { ...H, Authorization: 'Bearer ' + tok } }));
const forma = async (datos, archivos, h) => { const f = new FormData(); for (const [k, v] of Object.entries(datos)) f.append(k, v); for (const [k, a] of Object.entries(archivos)) f.append(k, new Blob([a[0]], { type: a[1] }), a[2]); return leer(await fetch(API, { method: 'POST', headers: { ...H, ...h }, body: f })); };
let n = 0;
// (la hora en que llegó al servidor es la de verdad: se pone la de la lectura, para que no parezca atrasada)
const pasar = async (codigo, fecha, hora, tipo) => { const r = await post('ACCESO_REGISTRAR', 'tok-punto1', { uid: 'nom-' + String(++n).padStart(6, '0') + '-uid', tipo, capturado: `${fecha} ${hora}`, lugar: 'ACCESO', codigo, origen: 'tarjeta', modo_equipo: '' }, { 'X-Prueba-Ahora': `${fecha} ${hora}` }); sql('UPDATE accesos_registros SET recibido = capturado'); return r; };
const clabe = b => { const w = [3, 7, 1]; let s = 0; for (let i = 0; i < 17; i++) s += (+b[i] * w[i % 3]) % 10; return b + ((10 - s % 10) % 10); };
const C1 = clabe('01218000123456789'), C2 = clabe('07218000987654321');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
const [RAMIRO, LUCIA, BRUNO, ELSA, INES] = ['RAMIRO ESTEBAN VILLARREAL DUARTE', 'LUCIA FERNANDA MOTA ARIZPE', 'BRUNO ALEJANDRO CANTU LERMA', 'ELSA MARINA OCHOA TREJO', 'INES PAOLA MURO CANO'];

try {
  // ══ Preparar: la empresa de AVBA y la de un contratista, como las tiene la planta ══
  let r = await post('BASE_EMPRESA_GUARDAR', 'tok-planta', { nombre: 'AVBA INSPECCIONES', correos: 'avba@prueba-demo.com' }); const AV = r.clave;
  r = await post('BASE_EMPRESA_GUARDAR', 'tok-planta', { nombre: 'MONTAJES DEMO', correos: 'obra@montajes-demo.com' }); const MO = r.clave;
  const QR = {};
  for (const [nom, em] of [[RAMIRO, AV], [LUCIA, AV], [BRUNO, MO]]) QR[nom] = (await post('BASE_PERSONA_GUARDAR', 'tok-planta', { nombre: nom, empresa: em, area: 'AREAS OPERATIVAS', apto: 'SI' })).id;
  ok(AV && MO && Object.values(QR).every(c => /^200\d\d$/.test(c)), 'preparado: AVBA con dos personas y un contratista con una (' + Object.values(QR).join(', ') + ')');

  // ══ 1) Colaboradores: los de AVBA, solos y con su mismo QR ══
  // RAMIRO ya había pasado por la caseta antes de que alguien abriera la nómina
  await pasar(QR[RAMIRO], D0, '06:50:00', 'entrada'); await pasar(QR[RAMIRO], D0, '19:05:00', 'salida');
  r = await get('ASIS_COLABORADORES', 'tok-admin');
  const col = (x, nom) => (x.colaboradores || []).find(c => c.nombre === nom);
  ok(r.status === 'success' && r.colaboradores.length === 2 && r.un_solo_qr === true && r.propios === undefined, 'los dos de AVBA ya están, sin capturarlos; el contratista no');
  ok(col(r, RAMIRO).credenciales.join() === QR[RAMIRO] && col(r, LUCIA).credenciales.join() === QR[LUCIA], 'cada quien con el QR que ya tenía: ' + col(r, RAMIRO).credenciales + ' y ' + col(r, LUCIA).credenciales);
  ok(col(r, RAMIRO).puesto === '' && col(r, RAMIRO).planta === 'LA LAGUNA', 'sin puesto (el de la base es su área: lo elige Nómina) y en la planta «' + col(r, RAMIRO).planta + '»');
  ok(r.puestos.includes('Paramédicos') && r.puestos.includes('Supervisores de seguridad'), 'con los puestos para elegir: ' + r.puestos.join(', '));
  ok(sql('SELECT COUNT(*) FROM personal') === '3' && sql("SELECT COUNT(*) FROM personal WHERE CAST(clave AS UNSIGNED) >= 70001") === '0', 'nadie recibió un segundo QR');
  const PL = col(r, RAMIRO).planta_id, idR = col(r, RAMIRO).id, idL = col(r, LUCIA).id;
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-admin', { id: idR, nombre: RAMIRO, planta_id: PL, puesto: 'Supervisores de seguridad', turno: 'D', turno_desde: D0 });
  ok(r.status === 'success' && !/QR/.test(r.message), 'Administración le pone su puesto y su turno: ' + r.message);
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-admin', { id: idL, nombre: LUCIA, planta_id: PL, puesto: 'Paramédicos', turno: 'N', turno_desde: D0, foraneo: 1 });
  ok(r.status === 'success', 'y a la otra, de noche: ' + r.message);

  // ══ 2) Sus entradas por la caseta son sus días ══
  for (const d of [1, 2, 3]) { await pasar(QR[RAMIRO], dia(D0, d), '06:55:00', 'entrada'); await pasar(QR[RAMIRO], dia(D0, d), '19:10:00', 'salida'); }
  for (const d of [1, 2]) { await pasar(QR[LUCIA], dia(D0, d), '18:50:00', 'entrada'); await pasar(QR[LUCIA], dia(D0, d + 1), '07:05:00', 'salida'); }
  await pasar(QR[BRUNO], dia(D0, 1), '08:00:00', 'entrada');
  const pagos = () => get('ASIS_PAGOS', 'tok-admin', { desde: D0 });
  const de = (x, id) => (x.personas || []).find(p => p.id === id);
  r = await pagos();
  ok(r.desde === D0 && r.hasta === SAB && r.personas.length === 2, 'Pagos: la semana del domingo ' + r.desde + ' al sábado ' + r.hasta + ', con las dos personas de AVBA');
  ok(de(r, idR).dias === 4, 'RAMIRO: 4 días, también el domingo que pasó antes de que alguien abriera la nómina (' + de(r, idR).dias + ')');
  ok(de(r, idL).dias === 2, 'LUCIA: 2 noches, cada una cuenta una vez (' + de(r, idL).dias + ')');
  ok(r.totales.sin_sueldo === 2, 'y avisa que falta el sueldo por día de los dos');

  // ══ 3) El sueldo: por puesto y el propio ══
  r = await post('ASIS_SUELDO_GUARDAR', 'tok-admin', { puesto: 'Supervisores de seguridad', monto: 1000, desde: D0 }); ok(r.status === 'success', r.message);
  r = await post('ASIS_SUELDO_GUARDAR', 'tok-admin', { puesto: 'Paramédicos', monto: 700, desde: D0 }); ok(r.status === 'success', r.message);
  r = await post('ASIS_SUELDO_GUARDAR', 'tok-admin', { colaborador_id: idL, monto: 750, desde: D0 }); ok(r.status === 'success', r.message);
  await post('ASIS_APOYO_GUARDAR', 'tok-admin', { monto: 100, desde: D0 });
  r = await pagos();
  ok(de(r, idR).total === 4000 && de(r, idL).total === 1700 && r.totales.por_pagar === 5700, 'RAMIRO 4 × $1,000 = $4,000; LUCIA 2 × $750 + $100 por día de foránea = $1,700; por pagar $' + r.totales.por_pagar);

  // ══ 4) Sus datos de pago ══
  r = await post('ASIS_CUENTA_PAGO_GUARDAR', 'tok-admin', { colaborador_id: idL, tipo: 'C', numero: C2, titular: LUCIA });
  ok(r.status === 'success', 'a mano: ' + r.message);
  r = await post('REG_ENLACE_NUEVO', 'tok-admin', { base: LAL });
  const K = (/controlaccesos-lal\/registro\.html#k=([A-Za-z0-9_-]{32})$/.exec(r.url || '') || [])[1];
  ok(!!K, 'o cada quien los llena con el enlace del registro');
  r = await leer(await fetch(API + '?action=REG_FORM', { headers: { ...H, 'X-Registro': K } }));
  ok(r.status === 'success' && r.un_solo_qr === true, 'el formulario sabe que aquí no se pregunta por otro QR');
  const registro = (uid, nombre, c) => forma({ action: 'REG_ENVIAR', uid, token: uid.padEnd(40, 'T'), nombre, qr_pedido: '', sangre: 'O+', altura: '1.72', peso: '80', ident_tipo: 'PASAPORTE', ident_otra: '', clabe: c, titular: nombre, consentimiento: '1' },
                                                 { frente: [PNG, 'image/png', 'frente.png'] }, { 'X-Registro': K });
  r = await registro('reg-un-qr-0001', RAMIRO, C1);
  ok(r.status === 'success' && !r.qr && /Si ya tienes tu QR de la caseta, es el mismo\. Si eres nuevo, tu QR te aparece aquí/.test(r.message), 'RAMIRO manda los suyos: «' + r.message + '»');
  r = await get('REG_LISTAR', 'tok-admin', { estado: 'P' });
  ok(r.un_solo_qr === true && r.registros[0].candidatos.some(c => c.id === idR && c.qr === QR[RAMIRO]), 'y en Registros sale quién es, con su QR');
  r = await post('REG_APROBAR', 'tok-admin', { id: r.registros[0].id, colaborador_id: idR, puesto: 'Supervisores de seguridad', turno: 'D' });
  ok(r.status === 'success' && r.message.includes('Su QR es el ' + QR[RAMIRO]), 'al aprobarlo conserva su QR: «' + r.message + '»');
  r = await pagos();
  ok(de(r, idR).cuenta.clabe_fin === C1.slice(-4) && r.totales.sin_cuenta === 0 && !r.crudo.includes(C1) && !r.crudo.includes(C2), 'Pagos ya sabe a qué cuenta (sólo los últimos 4 números a la vista)');

  // ══ 5) El pago con su comprobante ══
  const pagar = (datos, a, tok = 'tok-admin') => forma({ action: 'ASIS_PAGO_REGISTRAR', ...datos }, a ? { comprobante: a } : {}, { Authorization: 'Bearer ' + tok });
  r = await pagar({ semana: D0, colaborador_id: idR }); ok(r.status === 'error' && /comprobante/.test(r.message), 'sin comprobante no se registra');
  r = await pagar({ semana: D0, colaborador_id: idR, referencia: 'SPEI 0001' }, [PDF, 'application/pdf', 'SPEI.pdf']);
  ok(r.status === 'success' && /\$4,000\.00/.test(r.message), 'con él, sí: «' + r.message + '»');
  const c = await fetch(LAL + 'descargar.php?tipo=pago_comprobante&id=' + r.id + '&token=tok-admin');
  ok(c.status === 200 && Buffer.from(await c.arrayBuffer()).equals(PDF), 'y el comprobante se vuelve a bajar');
  r = await pagos(); ok(r.totales.pagados === 1 && r.totales.pagado === 4000 && r.totales.por_pagar === 1700, 'queda por pagar sólo LUCIA');
  r = await post('ASIS_PAGOS_EXCEL', 'tok-admin', { desde: D0 }); ok(r.status === 'success', 'el reporte de la semana en Excel sale');

  // ══ 6) A quien se da de alta en Nómina se le agrega a «Personal por empresa» ══
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-admin', { nombre: ELSA, planta_id: PL, puesto: 'Control de acceso', turno: 'D' });
  const qE = r.qr_propio, idE = r.id;
  ok(r.status === 'success' && /^200\d\d$/.test(qE) && sql(`SELECT CONCAT(empresa, '|', apto, '|', vigente) FROM base_personas WHERE clave = '${qE}'`) === AV + '|SI|1', 'ELSA entra a la empresa AVBA, apta, con su QR ' + qE + ': «' + r.message + '»');
  r = await pasar(qE, SAB, '07:00:00', 'entrada'); ok(r.status === 'success' && !r.denegado, 'y la caseta la deja pasar');
  r = await pagos(); ok(de(r, idE).dias === 1, 'ese día ya cuenta');
  // Quien ya estaba en la base y se da de alta con el nombre escrito igual: su QR de siempre
  QR[INES] = (await post('BASE_PERSONA_GUARDAR', 'tok-planta', { nombre: INES, empresa: AV, area: '', apto: 'SI' })).id;
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-admin', { nombre: INES, planta_id: PL, puesto: 'Paramédicos', turno: 'D' });
  ok(r.status === 'success' && r.qr_propio === QR[INES] && /el que ya tiene/.test(r.message), 'INES ya estaba en la base: conserva el ' + QR[INES] + ' («' + r.message + '»)');
  r = await registro('reg-un-qr-0002', 'TOBIAS JAVIER QUEZADA RIOS', C1);
  r = await post('REG_APROBAR', 'tok-admin', { id: +sql("SELECT id FROM asis_registros WHERE uid = 'reg-un-qr-0002'"), colaborador_id: 0, puesto: 'Control de acceso', turno: 'D', planta_id: PL });
  const qT = sql("SELECT clave FROM base_personas WHERE nombre = 'TOBIAS JAVIER QUEZADA RIOS'");
  ok(r.status === 'success' && /^200\d\d$/.test(qT) && r.message.includes(qT), 'aprobar un registro de alguien nuevo también lo agrega a la base: «' + r.message + '»');
  r = await get('ASIS_COLABORADORES', 'tok-admin');
  const unico = sql("SELECT COUNT(*), COUNT(DISTINCT nombre) FROM base_personas WHERE vigente = 1").split('\t');
  ok(r.colaboradores.length === 5 && r.colaboradores.every(x => x.credenciales.length === 1) && unico[0] === unico[1] && unico[0] === '6', 'cinco colaboradores, cada uno con un solo QR, y nadie dos veces en la base');

  // ══ 7) La baja y el regreso ══
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-admin', { id: idE, nombre: ELSA, planta_id: PL, activo: 0 }); ok(r.status === 'success', 'la baja de la nómina: ' + r.message);
  r = await get('ASIS_COLABORADORES', 'tok-admin'); ok(!col(r, ELSA).activo && r.colaboradores.length === 5, 'no se vuelve a agregar sola aunque siga en la base');
  r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-admin', { id: idE, nombre: ELSA, planta_id: PL, activo: 1 });
  ok(r.status === 'success' && r.message.includes(qE) && sql(`SELECT COUNT(*) FROM base_personas WHERE nombre = '${ELSA}'`) === '1', 'si regresa, con su mismo QR: «' + r.message + '»');
  r = await pagos(); ok(de(r, idE).dias === 1, 'y sus días de la semana siguen ahí');
  // La planta agrega a alguien de AVBA después: aparece solo
  await post('BASE_PERSONA_GUARDAR', 'tok-planta', { nombre: 'ULISES ARMANDO ROBLES NAVA', empresa: AV, area: '', apto: 'SI' });
  r = await get('ASIS_COLABORADORES', 'tok-admin'); ok(!!col(r, 'ULISES ARMANDO ROBLES NAVA'), 'a quien la planta agrega después a AVBA, la nómina lo recibe solo');

  // ══ 8) Quién puede ══
  for (const [t, q] of [['tok-planta', 'el administrador de la planta'], ['tok-punto1', 'el guardia'], ['tok-cliente', 'el cliente']]) {
    r = await get('ASIS_PAGOS', t, { desde: D0 }); const r2 = await get('REG_LISTAR', t, { estado: 'P' });
    ok(r.status !== 'success' && r2.status !== 'success', q + ' no ve sueldos, pagos ni datos bancarios');
  }
  r = await get('ASIS_PAGOS', 'tok-nomina', { desde: D0 }); ok(r.status === 'success', 'una cuenta de Nómina sí');
} catch (e) { fallas++; console.log('FALLA ' + (e && e.stack || e)); }
console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO BIEN'); process.exit(fallas ? 1 : 0);
