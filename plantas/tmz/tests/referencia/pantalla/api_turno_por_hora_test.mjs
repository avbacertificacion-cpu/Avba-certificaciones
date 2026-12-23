// EL CORTE DE TMZ Y LA CUENTA ÚNICA DEL GUARDIA (cuidado 4). Pedido del usuario (23/12/2026): «Con un mismo usuario se gestionará todo, aquí el
// corte es a las 7 pero las personas ingresan desde las 6:30».
//  1) la cuenta «Día y noche (según la hora)»  2) de qué turno es cada entrada, salida e incidencia  3) quien llega a las 06:35 no se borra a las
//  07:00  4) el tablero del turno de día y del de noche, con su Excel y su PDF.
// Contra la planta TMZ (plantas.sh), con la hora del servidor fijada (X-Prueba-Ahora). Personas inventadas.
import { execSync } from 'node:child_process';

const TMZ = 'http://localhost:8796/controlaccesos-tmz/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_tmz -e "${q}"`).toString().trim();
const post = async (a, tok, payload = {}, ahora = '') => {
  const r = await fetch(TMZ + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}), ...(ahora ? { 'X-Prueba-Ahora': ahora } : {}) },
    body: JSON.stringify({ action: a, payload }) });
  const t = await r.text(); try { return JSON.parse(t); } catch (e) { return { status: 'roto', message: t.slice(0, 300) }; }
};
let n = 0;
const uid = p => `${p}-${Date.now().toString(36)}-${String(++n).padStart(5, '0')}`;

// ══ 1) La cuenta ══
let r = await post('CUENTA_CREAR', 'tok-admin', { usuario: 'caseta.unica', nombre: 'GUARDIA DE PRUEBA', rol: 'ACCESOS', password: 'prueba-local-1' });
ok(r.status === 'error' && /día y noche/.test(r.message), 'sin decir su turno no se crea: «' + r.message + '»');
r = await post('CUENTA_CREAR', 'tok-admin', { usuario: 'caseta.unica', nombre: 'GUARDIA DE PRUEBA', rol: 'ACCESOS', password: 'prueba-local-1', turno: 'R' });
ok(r.status === 'success' && /por la hora/.test(r.message), 'la cuenta de día y de noche: «' + r.message + '»');
const id = r.id;
ok(sql(`SELECT IFNULL(turno, 'vacio') FROM usuarios WHERE id = ${id}`) === 'vacio', 'se guarda sin turno propio');
r = await post('LOGIN', '', { usuario: 'caseta.unica', password: 'prueba-local-1' });
const G = r.token;
ok(r.status === 'success' && r.turno === '' && !!G, 'entra con su usuario y su contraseña');
r = await post('CUENTA_EDITAR', 'tok-admin', { id, turno: 'D' });
ok(/turno de día/.test(r.message) && sql(`SELECT turno FROM usuarios WHERE id = ${id}`) === 'D', 'se puede pasar a sólo día: «' + r.message + '»');
r = await post('CUENTA_EDITAR', 'tok-admin', { id, turno: 'R' });
ok(/de día y de noche/.test(r.message) && sql(`SELECT IFNULL(turno, 'vacio') FROM usuarios WHERE id = ${id}`) === 'vacio', 'y de regreso a día y noche: «' + r.message + '»');
r = await post('CUENTA_EDITAR', 'tok-admin', { id, turno: 'X' });
ok(r.status === 'error', 'un turno que no existe no se acepta');

// ══ 2) De qué turno es cada cosa, con la misma cuenta ══
const reg = async (codigo, tipo, cap) => { const x = await post('ACCESO_REGISTRAR', G, { uid: uid('r'), tipo, capturado: cap, lugar: 'ACCESO', codigo, origen: 'tarjeta', modo_equipo: 'A' }, cap); return x.status === 'success' ? x.turno : x.message; };
const caso = async (codigo, tipo, cap, turno, que) => { const t = await reg(codigo, tipo, cap); ok(t === turno, `${que}: ${cap.slice(5, 16)} → ${t}`); };
await caso('30011', 'entrada', '2026-12-09 06:35:00', '2026-12-09-D', 'llega antes de las 7 y es del turno de día');
await caso('30011', 'salida', '2026-12-09 19:05:00', '2026-12-09-D', 'y sale con el turno de día');
await caso('30012', 'entrada', '2026-12-09 18:40:00', '2026-12-09-N', 'llega 18:40 y es del turno de noche');
await caso('30013', 'entrada', '2026-12-09 18:20:00', '2026-12-09-D', 'antes de las 18:30 todavía es de día');
await caso('30013', 'salida', '2026-12-09 19:10:00', '2026-12-09-D', 'y sale con el de día');
await caso('30014', 'entrada', '2026-12-10 06:20:00', '2026-12-09-N', 'antes de las 06:30 todavía es de la noche');
await caso('30014', 'salida', '2026-12-10 06:25:00', '2026-12-09-N', 'y sale en la misma noche');
await caso('30011', 'entrada', '2026-12-10 06:35:00', '2026-12-10-D', 'al otro día llega otra vez 06:35');
await caso('30012', 'salida', '2026-12-10 07:10:00', '2026-12-09-N', 'quien entró de noche sale 07:10 y cuenta en su noche');
await caso('30015', 'entrada', '2026-12-10 07:02:00', '2026-12-10-D', 'llega 07:02');
const inc = async (cap, turno) => {
  const u = uid('i'); const x = await post('ACCESO_INCIDENCIA', G, { uid: u, incidencia: 'OTRO', capturado: cap, lugar: 'ACCESO', codigo: '30011', comentario: 'Prueba', detalle: 'Prueba' }, cap);
  const t = sql(`SELECT CONCAT(turno_fecha, '-', turno) FROM accesos_incidencias WHERE uid = '${u}'`);
  ok(x.status === 'success' && t === turno, `incidencia de las ${cap.slice(11, 16)} → ${t || x.message}`);
};
await inc('2026-12-10 06:50:00', '2026-12-09-N');
await inc('2026-12-10 07:05:00', '2026-12-10-D');

// ══ 3) En planta ══
const dentro = async h => ((await post('ACCESOS_EN_PLANTA', 'tok-admin', {}, h)).personas || []).map(x => String(x.id)).sort().join(',');
ok((await dentro('2026-12-10 06:59:00')).split(',').includes('30011'), 'a las 06:59 ya está dentro quien llegó 06:35');
ok(await dentro('2026-12-10 07:05:00') === '30011,30015', 'a las 07:05 sigue dentro: el corte de las 7 no lo borra');
ok(await dentro('2026-12-10 23:00:00') === '30011,30015', 'y en la noche, quien no ha salido');
ok(await dentro('2026-12-11 06:31:00') === '', 'al día siguiente, desde las 06:30, ya no cuenta quien no registró su salida');

// ══ 4) El tablero ══
const T = q => post('TABLERO', 'tok-admin', q, '2026-12-10 10:00:00');
let d = await T({ desde: '2026-12-09', hasta: '2026-12-09', horario: 'dia' });
ok(d.turnos.dia.de === '07:00' && d.turnos.dia.a === '19:00' && d.turnos.noche.de === '19:00' && d.turnos.noche.a === '07:00', 'los turnos: de 07:00 a 19:00 y de 19:00 a 07:00');
ok(d.horario.horas === 'de las 07:00 a las 19:00 (cuenta a quien entró desde las 06:30)', 'el turno de día: «' + d.horario.horas + '»');
ok(d.kpis.entradas === 2 && d.cuadre.salieron === 2 && d.cuadre.siguen === 0, `día 9 de día: entraron ${d.kpis.entradas} y salieron ${d.cuadre.salieron} (con quien llegó 06:35)`);
d = await T({ desde: '2026-12-09', hasta: '2026-12-09', horario: 'noche' });
ok(d.horario.horas === 'de las 19:00 a las 07:00 del día siguiente (cuenta a quien entró desde las 18:30)', 'el de noche: «' + d.horario.horas + '»');
ok(d.kpis.entradas === 2 && d.cuadre.salieron === 2 && d.cuadre.salieron_despues === 1, `noche del 9: entraron ${d.kpis.entradas} y salieron ${d.cuadre.salieron}, uno a las 07:10`);
d = await T({ desde: '2026-12-10', hasta: '2026-12-10', horario: 'dia' });
ok(d.kpis.entradas === 2 && d.cuadre.siguen === 2 && d.en_curso === true, 'el día 10, en curso: 2 entraron y siguen dentro');
d = await T({ desde: '2026-12-10', hasta: '2026-12-10', hora_desde: '06:30' });
ok(d.kpis.entradas === 2 && d.cuadre.inicio + d.cuadre.entradas_validas - d.cuadre.salidas_validas - d.cuadre.vencidas === d.cuadre.fin, 'el turno de hoy (desde las 06:30) cuadra: dentro al corte ' + d.cuadre.fin);
r = await post('TABLERO', 'tok-admin', { desde: '2026-12-10', hasta: '2026-12-10', horario: 'dia' }, '2026-12-10 06:10:00');
ok(r.status === 'error' && /empieza a las 06:30/.test(r.message), 'antes de las 06:30: «' + r.message + '»');
r = await post('TABLERO', 'tok-admin', { desde: '2026-12-10', hasta: '2026-12-10', horario: 'dia' }, '2026-12-10 06:40:00');
ok(r.status === 'success' && r.kpis.entradas === 1, 'a las 06:40 ya se ve quien llegó 06:35');
for (const a of ['TABLERO_EXCEL', 'TABLERO_PDF']) for (const h of ['dia', 'noche']) {
  r = await post(a, 'tok-admin', { desde: '2026-12-09', hasta: '2026-12-09', horario: h }, '2026-12-10 10:00:00');
  ok(r.status === 'success' && /_(DIA|NOCHE)_/.test(JSON.stringify(r)), `${a} del turno de ${h === 'dia' ? 'día' : 'noche'}`);
}
r = await post('ACCESOS_PDF_DATOS', 'tok-admin', { turno: '2026-12-09-N' }, '2026-12-10 10:00:00');
ok(r.status === 'success', 'el PDF del turno de noche' + (r.status === 'success' ? '' : ': ' + r.message));
// Días omitidos: el día y su noche, hasta que empieza a llegar el turno de día
r = await post('OMITIR', 'tok-admin', { fecha: '2026-12-09', noche: 1 }, '2026-12-10 10:00:00');
ok(r.status === 'success' && r.hasta === '2026-12-10 06:29:59', 'omitir el día y su noche: hasta ' + r.hasta + ' (quien llegó 06:35 sí cuenta)');
r = await post('OMITIDOS_LISTAR', 'tok-admin', {}, '2026-12-10 10:00:00');
ok(r.fin_noche === '06:30', 'y la página dice «hasta las ' + r.fin_noche + '»');
console.log(fallas ? `${fallas} FALLAS` : 'TODO BIEN');
process.exit(fallas ? 1 : 0);
