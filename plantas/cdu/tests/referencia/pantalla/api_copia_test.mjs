// La copia de los registros en cada tableta (ACCESOS_COPIA): la lista del turno (la misma en todos los equipos) se arma en
// el propio equipo. La primera vez baja lo de las últimas 36 h; después, sólo lo nuevo de todas las tabletas. Con «n» y
// «suma» el equipo sabe si se borró algo o se omitió un periodo (y pide todo otra vez); si cambia la base del personal, el
// servidor manda todo otra vez con los nombres nuevos. Incidencias y observaciones sólo si cambiaron. Y cuánto pesa.
// Hora del servidor fija (hoy a las 10:00). Base local de prueba; personas e IDs inventados.
import { execSync } from 'node:child_process';
import http from 'node:http';
const A = 'http://localhost:8794/controlaccesos-cdu/api/index.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const sqlLargo = q => execSync('mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba', { input: q }).toString().trim();
const MX = { timeZone: 'America/Mexico_City' };
const H = new Date().toLocaleDateString('sv-SE', MX);
const dia = n => new Date(new Date(H + 'T12:00:00Z').getTime() + n * 86400e3).toISOString().slice(0, 10);
const Y = dia(-1), Y2 = dia(-2);
const AHORA = `${H} 10:00:00`;
const DESDE = `${Y2} 22:00:00`;                                       // hoy 10:00 − 36 h = anteayer a las 22:00
const hdr = tok => ({ Authorization: 'Bearer ' + tok, 'X-Prueba-Ahora': AHORA });
const get = async (accion, tok, q = {}) => {
  const r = await fetch(A + '?' + new URLSearchParams({ ...q, action: accion }), { headers: hdr(tok) });
  return Object.assign(await r.json(), { http: r.status });
};
const post = async (accion, tok, payload = {}) => (await fetch(A, {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...hdr(tok) }, body: JSON.stringify({ action: accion, payload })
})).json();
/** Lo que de verdad viaja por la red (bytes del cuerpo, comprimido) */
const bytes = (accion, tok, q = {}) => new Promise((bien, mal) => {
  http.get(new URL(A + '?' + new URLSearchParams({ ...q, action: accion })), { headers: { ...hdr(tok), 'Accept-Encoding': 'gzip' } }, r => {
    let n = 0; r.on('data', c => { n += c.length; }); r.on('end', () => bien(n));
  }).on('error', mal);
});
const kb = n => (n / 1024).toFixed(1) + ' KB';
const NOMBRE = { punto1: 'CASETA PUNTO 1', punto2: 'CASETA PUNTO 2', noche1: 'CASETA PUNTO 1 NOCHE' };
let n = 0;
const reg = (tipo, cap, codigo, usuario, turno) => {
  n++;
  sql(`INSERT INTO accesos_registros (uid,tipo,fecha,capturado,recibido,lugar,usuario,usuario_nombre,turno_fecha,turno,nombre,codigo,origen)
       VALUES ('cp${n}','${tipo}','${cap.slice(0, 10)}','${cap}','${cap}','ACCESO','${usuario}','${NOMBRE[usuario]}','${turno.slice(0, 10)}','${turno.slice(-1)}','','${codigo}','tarjeta')`);
};
/** Lo que hace la tableta: junta lo nuevo con lo que tiene y revisa si cuadra con el servidor (n y suma) */
const juntar = (copia, r) => {
  const porId = new Map((r.desde_id ? copia.filas : []).map(f => [f[0], f]));
  for (const f of r.filas) porId.set(f[0], f);
  const filas = [...porId.values()].filter(f => f[3] >= r.desde_cap);
  const hasta = filas.filter(f => f[0] <= r.tope);
  return { filas, ultimo: r.tope, base: r.base, inc_v: r.inc_v, obs_v: r.obs_v,
           cuadra: hasta.length === r.n && hasta.reduce((s, f) => s + f[0], 0) === r.suma };
};
const pedir = (tok, c) => get('ACCESOS_COPIA', tok, { desde_cap: DESDE, desde_id: c ? c.ultimo : 0, base: c ? c.base : '', inc_v: c ? c.inc_v : '', obs_v: c ? c.obs_v : '' });
/** Lo que hace la tableta cada 30 s: lo nuevo y, si no cuadra, todo otra vez */
const sincronizar = async (tok, c) => { const u = juntar(c, await pedir(tok, c)); return u.cuadra ? u : juntar({ filas: [] }, await pedir(tok, null)); };

(async () => {
  ok(DESDE === `${Y2} 22:00:00`, 'la tableta pide desde hace 36 h: ' + DESDE);
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'Aceros del Norte S.A. de C.V.' });
  reg('entrada', `${H} 06:00:00`, '00287', 'punto1', `${H}-D`);
  reg('entrada', `${H} 06:05:00`, '00412', 'punto2', `${H}-D`);            // no está en la base
  reg('salida', `${H} 09:00:00`, '00287', 'punto2', `${H}-D`);
  reg('entrada', `${Y} 18:00:00`, '00555', 'noche1', `${Y}-N`);            // anoche: dentro de las 36 h
  reg('entrada', `${Y2} 08:00:00`, '00777', 'punto1', `${Y2}-D`);          // hace 50 h: ya no
  sql(`INSERT INTO accesos_incidencias (uid,tipo,detalle,fecha,capturado,recibido,turno_fecha,turno,codigo,nombre,usuario,usuario_nombre)
       VALUES ('cpi1','CONDUCTA','Discutio en la caseta','${H}','${H} 07:00:00','${H} 07:00:00','${H}','D','00287','','punto1','CASETA PUNTO 1')`);
  let r = await post('ACCESO_OBSERVACION', 'tok-punto1', { uid: 'obs-0000000001', capturado: `${H} 06:10:00`, origen: 'tarjeta', codigo: '00287', articulos: ['CADENA'] });
  ok(r.status === 'success', 'una observación del turno: ' + (r.message || ''));

  // ── 1) La primera vez: todo lo de las últimas 36 h, de todas las cuentas ──
  r = await pedir('tok-punto2');
  ok(r.status === 'success' && r.filas.length === 4 && r.desde_cap === DESDE && r.desde_id === 0, `baja los 4 registros de las últimas 36 h (no el de hace 50 h), de todas las cuentas`);
  const f287 = r.filas.find(f => f[4] === '00287' && f[2] === 'E') || [];
  ok(f287[1] === 'cp1' && f287[3] === `${H} 06:00:00` && f287[5] === 'punto1' && f287[6] === `${H}-D` && f287[7] === 'ACCESO',
     'cada registro: id, uid, E|S, hora, ID, cuenta, turno, lugar…');
  ok(f287[9] === 'RAMIRO ESTEBAN VILLARREAL DUARTE' && f287[10] === 1 && f287[11] === 'ACEROS DEL NORTE S.A. DE C.V.', '… el nombre y la empresa de la base (como está escrita en la base)');
  const f412 = r.filas.find(f => f[4] === '00412') || [];
  ok(f412[10] === 0 && f412[11] === '', 'quien no está en la base: en_base 0, sin empresa');
  ok(r.cuentas.punto1 === 'CASETA PUNTO 1' && r.cuentas.punto2 === 'CASETA PUNTO 2' && r.cuentas.noche1 === 'CASETA PUNTO 1 NOCHE', 'el nombre de cada cuenta que registró');
  ok(r.incidencias.length === 1 && r.incidencias[0].turno === `${H}-D` && r.incidencias[0].persona === 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'las incidencias de esas horas (con su turno y el nombre de la base)');
  ok(r.observaciones.length === 1 && r.observaciones[0].codigo === '00287', 'y las observaciones');
  let c = juntar({ filas: [] }, r);
  ok(c.cuadra, 'lo que tiene la tableta cuadra con el servidor (n y suma)');

  // ── 2) Después: sólo lo nuevo ──
  r = await pedir('tok-punto2', c);
  const nada = await bytes('ACCESOS_COPIA', 'tok-punto2', { desde_cap: DESDE, desde_id: c.ultimo, base: c.base, inc_v: c.inc_v, obs_v: c.obs_v });
  ok(r.filas.length === 0 && !r.incidencias && !r.observaciones && juntar(c, r).cuadra && nada < 600, `sin nada nuevo: la respuesta pesa ${nada} bytes`);
  reg('entrada', `${H} 09:59:00`, '00999', 'punto1', `${H}-D`);
  r = await pedir('tok-punto2', c);
  ok(r.filas.length === 1 && r.filas[0][4] === '00999' && r.filas[0][5] === 'punto1', 'lo que registra otra tableta: sólo ese registro');
  c = juntar(c, r);
  ok(c.cuadra && c.filas.length === 5, 'y la copia queda con 5');

  // ── 3) Se borró un registro: no cuadra y la tableta pide todo otra vez ──
  const idBorrar = c.filas.find(f => f[4] === '00999')[0];
  let e = await post('ACCESO_ELIMINAR', 'tok-punto1', { id: idBorrar });
  r = await pedir('tok-punto2', c);
  ok(e.status === 'success' && r.filas.length === 0 && !juntar(c, r).cuadra, 'otra tableta borró uno: lo nuevo no trae nada, pero no cuadra (la tableta lo sabe)');
  r = await pedir('tok-punto2', null);
  c = juntar({ filas: [] }, r);
  ok(c.cuadra && c.filas.length === 4, 'pide todo otra vez: 4');

  // ── 4) Un periodo omitido (pruebas) también descuadra; volver a contarlo, igual ──
  r = await post('OMITIR', 'tok-admin', { fecha: Y, motivo: 'Pruebas', aplicar: true });
  const om = await pedir('tok-punto2', c);
  ok(r.status === 'success' && !juntar(c, om).cuadra, 'se omite el día de ayer: no cuadra');
  c = juntar({ filas: [] }, await pedir('tok-punto2', null));
  ok(c.cuadra && c.filas.length === 3 && !c.filas.some(f => f[4] === '00555'), 'todo otra vez: sin el registro de ayer (3)');
  const idOm = sql('SELECT id FROM accesos_omitidos ORDER BY id DESC LIMIT 1');
  await post('OMITIDO_QUITAR', 'tok-admin', { id: +idOm });
  c = await sincronizar('tok-punto2', c);
  ok(c.cuadra && c.filas.length === 4 && c.filas.some(f => f[4] === '00555'), 'al volver a contarlo, la tableta lo recupera en su siguiente actualización (4)');

  // ── 5) Cambia la base del personal: el servidor manda todo otra vez, con los nombres nuevos ──
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00412', nombre: 'ANA SOFIA RUIZ PAEZ', empresa: 'Transportes Gomez' });
  r = await pedir('tok-punto2', c);
  ok(r.desde_id === 0 && r.filas.length === 4 && (r.filas.find(f => f[4] === '00412') || [])[9] === 'ANA SOFIA RUIZ PAEZ' && r.base !== c.base,
     'otra base: baja todo otra vez, con su nombre (ANA SOFIA RUIZ PAEZ) y empresa');
  ok(r.incidencias && r.observaciones, 'y también las incidencias y observaciones (por sus nombres)');
  c = juntar({ filas: [] }, r);
  r = await pedir('tok-punto2', c);
  ok(r.filas.length === 0 && !r.incidencias, 'y luego otra vez sólo lo nuevo');

  // ── 6) Una incidencia nueva: sólo entonces bajan las incidencias ──
  sql(`INSERT INTO accesos_incidencias (uid,tipo,detalle,fecha,capturado,recibido,turno_fecha,turno,codigo,nombre,usuario,usuario_nombre)
       VALUES ('cpi2','OTRO','Olvido su casco','${H}','${H} 09:30:00','${H} 09:30:00','${H}','D','00412','','punto2','CASETA PUNTO 2')`);
  r = await pedir('tok-punto1', c);
  ok(r.incidencias && r.incidencias.length === 2 && !r.observaciones, 'una incidencia nueva: bajan las incidencias (2), no las observaciones');

  // ── 7) Quién puede pedirla ──
  for (const [tok, si] of [['tok-admin', true], ['tok-planta', true], ['tok-noche1', true], ['tok-cliente', false], ['tok-medico', false]]) {
    r = await get('ACCESOS_COPIA', tok, { desde_cap: DESDE });
    ok(si ? r.status === 'success' : r.status === 'error', tok.slice(4) + (si ? ' sí la recibe' : ' no la recibe: ' + r.message));
  }
  r = await get('ACCESOS_COPIA', 'tok-punto1', { desde_cap: `${dia(-10)} 00:00:00` });
  ok(r.desde_cap === `${Y2} 10:00:00`, 'nunca más de 48 h hacia atrás (aunque el equipo tenga mal la fecha): ' + r.desde_cap);

  // ── 8) Cuánto pesa un día de mucho movimiento: 1,200 registros ──
  const vals = [];
  for (let i = 0; i < 1200; i++) {
    const m = 330 + Math.floor(i / 3), cap = `${H} ${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}`;
    vals.push(`('gr${i}','${i % 2 ? 'salida' : 'entrada'}','${H}','${cap}','${cap}','ACCESO','punto1','CASETA PUNTO 1','${H}','D','','${String(1000 + (i >> 1)).padStart(5, '0')}','tarjeta')`);
  }
  sqlLargo(`INSERT INTO accesos_registros (uid,tipo,fecha,capturado,recibido,lugar,usuario,usuario_nombre,turno_fecha,turno,nombre,codigo,origen) VALUES ${vals.join(',')};`);
  const todo = await bytes('ACCESOS_COPIA', 'tok-punto1', { desde_cap: DESDE });
  ok(todo < 40 * 1024, `la primera vez, con 1,204 registros: ${kb(todo)} comprimido (~${Math.round(todo / 1204)} bytes cada uno)`);
  c = juntar({ filas: [] }, await pedir('tok-punto1', null));
  const vacio = await bytes('ACCESOS_COPIA', 'tok-punto1', { desde_cap: DESDE, desde_id: c.ultimo, base: c.base, inc_v: c.inc_v, obs_v: c.obs_v });
  ok(vacio < 600, `y cada 30 s sin nada nuevo: ${vacio} bytes (al día, unas 2,880 preguntas: ${kb(vacio * 2880)})`);

  sql('DELETE FROM accesos_registros; DELETE FROM accesos_incidencias; DELETE FROM accesos_observaciones; DELETE FROM accesos_omitidos');
  console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
