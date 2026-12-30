// LO QUE EL SERVIDOR HACE PARA QUE LA CASETA SEA DE FIAR (cuidados 4, 6, 9 y 11; lo que salió de usarla días seguidos, sin internet y con la hora mal puesta).
//  1) La sesión de la caseta se alarga sola mientras se usa, y sólo la suya. 2) La llave de subida dura 30 días desde su último uso. 3) Una hora que no ha llegado
//  no se guarda. 4) Quien entró sin internet cuando ya no podía deja una incidencia, una sola. 5) La última lectura se dice con segundos. 6) Quien llega de 05:00
//  a 06:30 sigue «En planta» todo su turno, y el tablero cuadra.
// Contra la planta LAL (plantas.sh). Empresas y personas inventadas.
import { execSync } from 'node:child_process';
import crypto from 'node:crypto';
import C from './caseta_comun.js';

const LAL = 'http://localhost:8796/controlaccesos-lal/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_lal`, { input: q }).toString().trim();
const pedir = async (accion, tok, payload = {}, ahora = '') => {
  const r = await fetch(LAL + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}), ...(ahora ? { 'X-Prueba-Ahora': ahora } : {}) }, body: JSON.stringify({ action: accion, payload }) });
  const t = await r.text(); try { return Object.assign(JSON.parse(t), { http: r.status }); } catch (e) { return { status: 'roto', message: t.slice(0, 300), http: r.status }; }
};
let n = 0;
const uid = p => `${p}-${Date.now().toString(36)}-${String(++n).padStart(5, '0')}`;
const mx = ms => new Date(ms).toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' });
const dentroDe = min => mx(Date.now() + min * 60000);
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48), huella = l => crypto.createHash('sha256').update(l).digest('hex');
const seg = (a, b) => Math.abs(new Date(a.replace(' ', 'T') + 'Z') - new Date(b.replace(' ', 'T') + 'Z')) / 1000;

// ══ 1) La sesión ══
const quedan = (tok, min) => sql(`UPDATE sesiones_usuario SET expira = '${dentroDe(min)}' WHERE token = '${tok}'`), vence = tok => sql(`SELECT expira FROM sesiones_usuario WHERE token = '${tok}'`);
quedan('tok-punto1', 90); let r = await pedir('ACCESOS_ALERTAS_16H', 'tok-punto1');
ok(r.status === 'success' && r.sesion_expira === vence('tok-punto1') && seg(r.sesion_expira, dentroDe(720)) < 60, 'a la caseta le quedaba hora y media: con la consulta de cada minuto se alarga a 12 horas (' + r.sesion_expira + ')');
r = await pedir('ACCESOS_ALERTAS_16H', 'tok-punto1'); const v1 = vence('tok-punto1');
ok(!('sesion_expira' in r) && v1 === vence('tok-punto1'), 'al minuto siguiente no se vuelve a escribir');
quedan('tok-punto1', 661); await pedir('ACCESOS_ALERTAS_16H', 'tok-punto1'); ok(seg(vence('tok-punto1'), dentroDe(661)) < 60, 'con más de 11 horas todavía no');
quedan('tok-punto1', 659); await pedir('ACCESOS_ALERTAS_16H', 'tok-punto1'); ok(seg(vence('tok-punto1'), dentroDe(720)) < 60, 'con menos, sí: una vez por hora');
for (const t of ['tok-admin', 'tok-planta', 'tok-cliente']) { quedan(t, 90); r = await pedir('ACCESOS_ALERTAS_16H', t); ok(!('sesion_expira' in r) && seg(vence(t), dentroDe(90)) < 60, `la de ${t.slice(4)} no se alarga`); quedan(t, 43200); }
quedan('tok-punto1', -1); r = await pedir('ACCESOS_ALERTAS_16H', 'tok-punto1'); ok(r.http === 401, 'la que ya venció no revive'); quedan('tok-punto1', 43200);
await pedir('CUENTA_CREAR', 'tok-admin', { usuario: 'porton', nombre: 'Caseta de prueba', rol: 'PLANTA', password: 'clave-simple-1', caseta: 1 });
const TP = (await pedir('LOGIN', '', { usuario: 'porton', password: 'clave-simple-1' })).token; quedan(TP, 90); r = await pedir('ACCESOS_ALERTAS_16H', TP);
ok(seg(r.sesion_expira || '2000-01-01 00:00:00', dentroDe(720)) < 60, 'la del administrador de la planta que también es la caseta, sí');

// ══ 2) La llave de subida ══
const reg = (d, tok = 'tok-punto1', ahora = '') => pedir('ACCESO_REGISTRAR', tok, { uid: uid('r'), tipo: 'entrada', capturado: dentroDe(0), lugar: 'ACCESO', origen: 'tarjeta', modo_equipo: 'A', ...d }, ahora);
await pedir('BASE_EMPRESA_GUARDAR', 'tok-planta', { nombre: 'Montajes Demo', correos: 'obra@montajes-demo.com' });
const M = sql('SELECT clave FROM base_empresas LIMIT 1'), id = {};
for (const [k, nombre] of [['hector', 'HECTOR IVAN LUNA TREJO'], ['gaby', 'GABRIELA SOTO ALDAPE'], ['norma', 'NORMA ISELA TREVIÑO GARZA'], ['tomas', 'TOMAS ARRIAGA LEDEZMA'], ['elisa', 'ELISA CORONADO PRUNEDA']]) {
  await pedir('BASE_PERSONA_GUARDAR', 'tok-planta', { empresa: M, nombre, apto: 'SI', nota: '' }); id[k] = sql(`SELECT codigo FROM personal WHERE nombre='${nombre}'`);
}
const edad = (creado, uso) => sql(`UPDATE ca_llaves_envio SET creado = '${dentroDe(-creado * 1440)}', ultimo_uso = ${uso === null ? 'NULL' : `'${dentroDe(-uso * 1440)}'`} WHERE llave = '${huella(llave('punto2'))}'`);
const conLlave = () => reg({ codigo: id.hector, llave_envio: llave('punto2') }, '');
edad(40, 5); r = await conLlave(); ok(r.status === 'success', 'una llave de hace 40 días que se usó hace 5 todavía sube');
ok(seg(sql(`SELECT ultimo_uso FROM ca_llaves_envio WHERE llave = '${huella(llave('punto2'))}'`), dentroDe(0)) < 30, 'y su último uso es ahora');
edad(40, 31); r = await conLlave(); ok(r.http === 401, 'sin usarse en 31 días, ya no'); edad(31, null); r = await conLlave(); ok(r.http === 401, 'ni la que nunca se usó, a los 31 de creada');
edad(40, 2); await pedir('LOGIN', '', { usuario: 'punto3', password: 'prueba-local' }); r = await conLlave(); ok(r.status === 'success', 'y que otra cuenta inicie sesión no borra la que se sigue usando');

// ══ 3) La hora que no ha llegado ══
const capDe = u => sql(`SELECT capturado FROM accesos_registros WHERE uid = '${u}'`);
for (const [que, min, suya] of [['3 horas adelante', 180, false], ['un año adelante', 525600, false], ['11 minutos adelante', 11, false], ['5 minutos adelante', 5, true], ['de ayer (se guardó sin internet)', -1500, true]]) {
  const u = uid('h'), cap = dentroDe(min); r = await reg({ uid: u, codigo: id.elisa, capturado: cap });
  ok(r.status === 'success' && (suya ? capDe(u) === cap : seg(capDe(u), dentroDe(0)) < 30), `${que}: se guarda ${suya ? 'la de la tableta' : 'la del servidor'}`);
}
{ // La fecha de fábrica de una tableta que se quedó sin batería: ese registro quedaba en 2015 y no aparecía en ningún día
  const u = uid('h'); await reg({ uid: u, codigo: id.elisa, capturado: '2015-01-01 00:07:12' }); ok(seg(capDe(u), dentroDe(0)) < 30, 'con la fecha de fábrica (2015) se guarda con la hora en que llegó: ' + capDe(u));
  const v = uid('h'), hace = dentroDe(-3 * 1440); await reg({ uid: v, codigo: id.elisa, capturado: hace }); ok(capDe(v) === hace, 'lo que se guardó sin internet hace 3 días llega con su hora');
}
let u = uid('i'); await pedir('ACCESO_INCIDENCIA', 'tok-punto1', { uid: u, incidencia: 'OTRO', detalle: 'Prueba', capturado: dentroDe(300), lugar: 'ACCESO', codigo: id.elisa });
ok(seg(sql(`SELECT capturado FROM accesos_incidencias WHERE uid = '${u}'`), dentroDe(0)) < 30, 'una incidencia, igual');

// ══ 4) Entró sin internet cuando ya no podía ══
const incs = c => sql(`SELECT GROUP_CONCAT(CONCAT(tipo, '|', detalle) SEPARATOR ' ## ') FROM accesos_incidencias WHERE codigo = '${c}' AND detalle LIKE 'Entró sin internet%'`).replace('NULL', '');
await pedir('VETO_AGREGAR', 'tok-admin', { codigo: id.gaby, motivo: 'Se le encontró herramienta ajena' });
const antes = dentroDe(-10); u = uid('v'); r = await reg({ uid: u, codigo: id.gaby });
ok(r.status === 'success' && r.vetado && incs(id.gaby) === 'VETADO|Entró sin internet cuando ya no podía: Veto: Se le encontró herramienta ajena', 'vetada: su entrada se guarda y queda la incidencia «' + incs(id.gaby) + '»');
await reg({ uid: u, codigo: id.gaby }); await reg({ uid: u, codigo: id.gaby }); ok(!incs(id.gaby).includes('##'), 'si la tableta lo vuelve a mandar, no se repite');
await pedir('VETO_AGREGAR', 'tok-admin', { codigo: id.norma, motivo: 'Aliento alcohólico' }); r = await reg({ codigo: id.norma, capturado: antes });
ok(r.status === 'success' && incs(id.norma) === '', 'entró 10 minutos antes de que la vetaran: no hizo nada mal, no se anota');
await reg({ codigo: id.norma, tipo: 'salida' }); ok(incs(id.norma) === '', 'su salida tampoco');
await pedir('CASETA_APTO', 'tok-punto2', { codigo: id.tomas, apto: 'NO', motivo: 'Terminó su contrato' }); r = await reg({ codigo: id.tomas });
ok(/^DENEGADO\|Entró sin internet cuando ya no podía: .*Terminó su contrato/i.test(incs(id.tomas)), 'la negó la otra caseta: «' + incs(id.tomas) + '»');
r = await pedir('LISTAR_ACCESOS', 'tok-admin', { fecha: dentroDe(0).slice(0, 10), turnos: sql(`SELECT GROUP_CONCAT(DISTINCT CONCAT(turno_fecha, '-', turno)) FROM accesos_incidencias`) });
const fila = (r.incidencias || []).find(x => x.codigo === id.tomas) || {};
ok(fila.tipo_nombre === 'Entró cuando ya no podía', 'en la lista no dice «Intentó entrar»: «' + fila.tipo_nombre + '»');
await pedir('CASETA_APTO', 'tok-punto2', { codigo: id.tomas, apto: 'SI', motivo: '', password: 'prueba-local' }); r = await pedir('PERSONA_EN_LINEA', 'tok-punto1', { id: id.tomas });
ok(Array.isArray(r.inc) && !r.inc.length && !((r.persona || [])[3] || {}).dn, 'y a quien después ya puede entrar no se le enseña al pasar su QR');
// Los contratistas: sus documentos y su baja, y lo que pasó DESPUÉS de que entraron
let c = await C.contratista('Brenda Yamileth Olvera Tamez', 'OETB950214MNLLMR0', false); await reg({ codigo: c.codigo });
ok(incs(c.codigo) === 'RUTA_CRITICA|Entró sin internet cuando ya no podía: FALTA: IDENTIFICACIÓN OFICIAL (INE)', 'le falta un documento: «' + incs(c.codigo) + '»');
c = await C.contratista('Ramiro Esteban Villarreal Duarte', 'VIDR850312HNLLRM0'); await reg({ codigo: c.codigo }); ok(/^\d{5}$/.test(c.codigo) && incs(c.codigo) === '', 'con todo aprobado, nada');
await pedir('DOC_PERSONA_BAJA', c.T, { id: c.id }); await reg({ codigo: c.codigo, capturado: antes }); ok(incs(c.codigo) === '', 'lo dan de baja y después sube su entrada de hace un rato: entró cuando podía');
await reg({ codigo: c.codigo, capturado: dentroDe(1) }); ok(/^RUTA_CRITICA\|Entró sin internet cuando ya no podía: .*BAJA/.test(incs(c.codigo)), 'la de después de su baja, sí: «' + incs(c.codigo) + '»');
c = await C.contratista('Pedro Gómez Mora', 'GOMP900101HDFMRD0'); r = await pedir('DOC_REVISAR', 'tok-admin', { id: c.doc, accion: 'observar', motivo: 'No se lee el reverso', regresar: 1 }); await reg({ codigo: c.codigo, capturado: antes });
ok(r.status === 'success' && incs(c.codigo) === '', 'le regresan un documento: su entrada de antes no se anota'); await reg({ codigo: c.codigo, capturado: dentroDe(1) });
ok(/POR CORREGIR: IDENTIFICACIÓN OFICIAL/.test(incs(c.codigo)), 'la de después, sí: «' + incs(c.codigo) + '»');
c = await C.contratista('Norberto Macías Lara', 'MALN900101HDGCRR0'); await pedir('DOC_TIPO_GUARDAR', 'tok-admin', { ambito: 'P', nombre: 'Constancia de inducción', vigencia: 'N', aunque: 1 }); await reg({ codigo: c.codigo, capturado: antes });
ok(incs(c.codigo) === '', 'AVBA agrega un documento a la lista: a quien entró antes no se le acusa'); await reg({ codigo: c.codigo, capturado: dentroDe(1) }); ok(/CONSTANCIA DE INDUCCI/.test(incs(c.codigo)), 'a quien entra después, sí: «' + incs(c.codigo) + '»');

// ══ 5) La última lectura, con segundos ══
const cap = dentroDe(-3); await reg({ codigo: id.tomas, tipo: 'salida', capturado: cap }); r = await pedir('PERSONA_EN_LINEA', 'tok-punto1', { id: id.tomas });
ok(r.mov && r.mov[0] === (sql(`SELECT IF(tipo = 'salida', 'S', 'E') FROM accesos_registros WHERE codigo = '${id.tomas}' ORDER BY capturado DESC, id DESC LIMIT 1`)) && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(r.mov[1]), 'lo último que registró: ' + JSON.stringify(r.mov) + ' (de los segundos depende la pausa del mismo QR en otra tableta)');

// ══ 6) Quien llega temprano al turno de día ══
sql('DELETE FROM accesos_registros');
const en = (codigo, tipo, cap) => reg({ codigo, tipo, capturado: cap }, 'tok-punto1', cap);
await en(id.hector, 'entrada', '2026-12-09 18:40:00'); await en(id.elisa, 'entrada', '2026-12-10 04:59:00'); await en(id.tomas, 'entrada', '2026-12-10 05:00:00');
await en(id.gaby, 'entrada', '2026-12-10 06:20:00');
const dentro = async h => ((await pedir('ACCESOS_EN_PLANTA', 'tok-admin', {}, h)).personas || []).map(x => String(x.id)).sort().join(','), son = (...l) => l.sort().join(',');
ok(await dentro('2026-12-10 06:25:00') === son(id.hector, id.elisa, id.tomas, id.gaby), 'a las 06:25 están la noche y quienes ya llegaron');
ok(await dentro('2026-12-10 06:31:00') === son(id.tomas, id.gaby), 'con el reinicio de las 06:30 sale la noche (y quien llegó 04:59), no quien llegó 05:00 ni 06:20');
await en(id.norma, 'entrada', '2026-12-10 06:40:00');
for (const h of ['06:45', '10:00', '16:30', '23:00']) ok(await dentro(`2026-12-10 ${h}:00`) === son(id.tomas, id.gaby, id.norma), `a las ${h} siguen dentro, con quien llegó 06:40`);
ok(await dentro('2026-12-11 06:31:00') === '', 'al otro día, con el reinicio, ya no');
r = await pedir('ACCESOS_PERSONA', 'tok-admin', { id: id.gaby }, '2026-12-10 10:00:00'); ok(r.estado && r.estado.tipo === 'dentro' && r.estado.minutos === 220, '«Buscar persona»: dentro, lleva 3 h 40 min');
r = await pedir('TABLERO', 'tok-admin', { desde: '2026-12-10', hasta: '2026-12-10', hora_desde: '06:30' }, '2026-12-10 10:00:00');
ok(r.cuadre && r.cuadre.fin === 3 && r.cuadre.inicio + r.cuadre.entradas_validas - r.cuadre.salidas_validas - r.cuadre.vencidas === r.cuadre.fin, 'el tablero también dice 3 y cuadra: ' + JSON.stringify(r.cuadre && { inicio: r.cuadre.inicio, entradas: r.cuadre.entradas_validas, salidas: r.cuadre.salidas_validas, vencidas: r.cuadre.vencidas, fin: r.cuadre.fin }));
ok(sql(`SELECT CONCAT(turno_fecha, '-', turno) FROM accesos_registros WHERE codigo = '${id.gaby}'`) === '2026-12-09-N', 'a qué turno pertenece su entrada no cambió (antes de las 06:30, la noche)');
await en(id.gaby, 'salida', '2026-12-10 19:05:00'); r = await pedir('ACCESOS_PERSONA', 'tok-admin', { id: id.gaby }, '2026-12-10 19:10:00');
ok(r.movimientos && r.movimientos[0].minutos === 765 && await dentro('2026-12-10 19:10:00') === son(id.tomas, id.norma), 'sale 19:05: 12 h 45 min dentro, completas');

console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO BIEN');
process.exit(fallas ? 1 : 0);
