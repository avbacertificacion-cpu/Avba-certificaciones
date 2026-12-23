// La lista del turno es la MISMA para todos (LISTAR_ACCESOS): cada guardia ve lo que registran los demás (de todas las
// cuentas y tabletas), con quién lo registró; los totales son de todo; el filtro por cuenta (y por empresa) cambia la
// lista y el conteo. Lo registrado en estas horas que cuenta en otro turno (un guardia de noche que se quedó, o que llegó
// antes) también sale, con su turno y sin entrar en los totales. Cada guardia borra sólo sus entradas y salidas; las
// incidencias, también de todos, las quita cualquiera (regla tarjeta.incidenciasEliminables). Pulso: si nada cambió, la
// respuesta es pequeña y no se calcula nada.
// La hora del servidor se fija (hoy a las 17:10, todavía turno de día). Base local de prueba; personas e IDs inventados.
import { execSync } from 'node:child_process';
const A = 'http://localhost:8794/controlaccesos-cdu/api/index.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const MX = { timeZone: 'America/Mexico_City' };
const H = new Date().toLocaleDateString('sv-SE', MX);
const Y = new Date(new Date(H + 'T12:00:00Z').getTime() - 86400e3).toISOString().slice(0, 10);
const AHORA = `${H} 17:10:00`;
const get = async (accion, tok, q = {}) => {
  const r = await fetch(A + '?' + new URLSearchParams({ ...q, action: accion }), { headers: { Authorization: 'Bearer ' + tok, 'X-Prueba-Ahora': AHORA } });
  return Object.assign(await r.json(), { http: r.status, bytes: +(r.headers.get('content-length') || 0) });
};
const post = async (accion, tok, payload = {}) => (await fetch(A, {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok, 'X-Prueba-Ahora': AHORA }, body: JSON.stringify({ action: accion, payload })
})).json();
const NOMBRE = { punto1: 'CASETA PUNTO 1', punto2: 'CASETA PUNTO 2', noche1: 'CASETA PUNTO 1 NOCHE', noche2: 'CASETA PUNTO 2 NOCHE' };
let n = 0;
const reg = (tipo, cap, codigo, usuario, turno) => {
  n++;
  sql(`INSERT INTO accesos_registros (uid,tipo,fecha,capturado,recibido,lugar,usuario,usuario_nombre,turno_fecha,turno,nombre,codigo,origen)
       VALUES ('lg${n}','${tipo}','${cap.slice(0, 10)}','${cap}',NOW(),'ACCESO','${usuario}','${NOMBRE[usuario]}','${turno.slice(0, 10)}','${turno.slice(-1)}','','${codigo}','tarjeta')`);
};
const D = `${H}-D`;
const ids = r => (r.registros || []).map(x => x.id).sort((a, b) => a - b).join(',');

(async () => {
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'ACEROS DEL NORTE' });
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00412', nombre: 'ANA SOFIA RUIZ PAEZ', empresa: 'TRANSPORTES GOMEZ' });
  // El turno de día de hoy: punto1 en la ENTRADA y punto2 en la SALIDA (dos tabletas)
  reg('entrada', `${H} 06:00:00`, '00287', 'punto1', D);
  reg('entrada', `${H} 06:05:00`, '00412', 'punto1', D);
  reg('entrada', `${H} 06:10:00`, '00230', 'punto1', D);
  reg('salida', `${H} 14:00:00`, '00287', 'punto2', D);
  reg('salida', `${H} 15:00:00`, '00412', 'punto2', D);
  // Fuera de su horario: el guardia de noche que se quedó hasta las 08:00 (cuenta en la noche de ayer) y el otro, que
  // llegó a las 17:05 (cuenta en la noche de hoy)
  reg('entrada', `${H} 08:00:00`, '00555', 'noche1', `${Y}-N`);
  reg('entrada', `${H} 17:05:00`, '00556', 'noche2', `${H}-N`);
  sql(`INSERT INTO accesos_incidencias (uid,tipo,detalle,fecha,capturado,recibido,turno_fecha,turno,codigo,nombre,usuario,usuario_nombre)
       VALUES ('lgi1','CONDUCTA','Discutio en la caseta','${H}','${H} 07:00:00',NOW(),'${H}','D','00230','','punto1','CASETA PUNTO 1')`);

  // ── 1) Las dos tabletas y Administración ven lo mismo ──
  const r1 = await get('LISTAR_ACCESOS', 'tok-punto1'), r2 = await get('LISTAR_ACCESOS', 'tok-punto2'), ra = await get('LISTAR_ACCESOS', 'tok-admin');
  ok(r1.status === 'success' && r1.turnos.join() === D && r2.turnos.join() === D && ra.turnos.join() === D, 'todos ven el turno en curso por la hora (el de día): ' + r1.turnos);
  ok(r1.registros.length === 7 && ids(r1) === ids(r2) && ids(r1) === ids(ra), `la misma lista en las dos tabletas y en Administración: ${r1.registros.length} registros de todas las cuentas`);
  ok(r1.totales[D].entrada === 3 && r1.totales[D].salida === 2 && JSON.stringify(r1.totales) === JSON.stringify(r2.totales), 'y los mismos totales (de todo): 3 entradas y 2 salidas');
  const s287 = r1.registros.find(x => x.codigo === '00287' && x.tipo === 'salida') || {};
  ok(s287.usuario === 'punto2' && s287.nombre === 'CASETA PUNTO 2' && s287.empresa === 'ACEROS DEL NORTE', 'cada registro dice quién lo registró (la salida de 00287: CASETA PUNTO 2)');
  ok(!s287.puede_borrar && r1.registros.find(x => x.codigo === '00287' && x.tipo === 'entrada').puede_borrar, 'cada guardia borra sólo lo suyo (no lo de la otra tableta)');
  const tarde = r1.registros.find(x => x.codigo === '00555') || {}, temprano = r1.registros.find(x => x.codigo === '00556') || {};
  ok(tarde.otro_turno === true && tarde.turno === `${Y}-N` && tarde.num === 0 && temprano.otro_turno === true && temprano.turno === `${H}-N`,
     'lo registrado fuera del horario de su turno (de noche, a las 08:00 y a las 17:05) también sale, con su turno y sin número');
  ok(r1.registros.filter(x => !x.otro_turno).length === 5, 'y no entra en los totales del turno de día');
  const c = r1.cuentas || [];
  ok(c.map(x => `${x.usuario}:${x.entrada}/${x.salida}`).join(' ') === 'punto1:3/0 punto2:0/2', 'las cuentas que registraron en el turno, con su conteo: ' + c.map(x => `${x.nombre} ${x.entrada}/${x.salida}`).join(' · '));
  ok(r2.incidencias.length === 1 && r2.incidencias[0].nombre === 'CASETA PUNTO 1' && r2.incidencias[0].puede_borrar === true, 'la incidencia de punto1 también la ve la otra tableta, y la puede quitar');

  // ── 2) Filtro por cuenta: cambia la lista y el conteo ──
  let r = await get('LISTAR_ACCESOS', 'tok-punto1', { usuario: 'punto2' });
  ok(r.registros.length === 2 && r.registros.every(x => x.usuario === 'punto2') && r.totales[D].entrada === 0 && r.totales[D].salida === 2 && r.totales_todas[D].entrada === 3 && r.usuario === 'punto2',
     'sólo lo de CASETA PUNTO 2: 0 entradas y 2 salidas (de 3 y 2 en total)');
  r = await get('LISTAR_ACCESOS', 'tok-punto2', { usuario: 'punto1', empresa: 'ACEROS DEL NORTE' });
  ok(r.registros.length === 1 && r.registros[0].codigo === '00287' && r.totales[D].entrada === 1, 'y junto con el de empresa: lo de punto1 de Aceros (1 entrada)');
  r = await get('LISTAR_ACCESOS', 'tok-punto1', { usuario: 'noche1' });
  ok(r.registros.length === 1 && r.registros[0].codigo === '00555' && r.totales[D].entrada === 0, 'la cuenta de noche que se quedó: su registro, que cuenta en su noche');

  // ── 3) Un turno anterior (el historial de Administración): ahí sí cuenta lo que se registró fuera de su horario ──
  r = await get('LISTAR_ACCESOS', 'tok-admin', { turnos: `${Y}-N` });
  ok(r.turnos.join() === `${Y}-N` && r.registros.some(x => x.codigo === '00555' && !x.otro_turno) && r.totales[`${Y}-N`].entrada === 1,
     'Administración ve la noche de ayer, con su registro de las 08:00 contado en ella');

  // ── 4) Pulso: preguntar seguido cuesta poco; lo nuevo de otra tableta llega en la siguiente pregunta ──
  r = await get('LISTAR_ACCESOS', 'tok-punto2', { turnos: D, pulso: r2.pulso });
  ok(r.sin_cambios === true && r.pulso === r2.pulso && !r.registros, 'sin cambios: sólo «sin_cambios» (' + JSON.stringify(r).length + ' caracteres)');
  reg('entrada', `${H} 17:08:00`, '00999', 'punto1', D);
  r = await get('LISTAR_ACCESOS', 'tok-punto2', { turnos: D, pulso: r2.pulso });
  ok(!r.sin_cambios && r.pulso !== r2.pulso && r.registros.some(x => x.codigo === '00999' && x.nombre === 'CASETA PUNTO 1') && r.totales[D].entrada === 4,
     'punto1 registra una entrada: la tableta de punto2 la recibe en su siguiente pregunta, con quién la registró');
  const idNuevo = r.registros.find(x => x.codigo === '00999').id;
  const p3 = r.pulso;
  let e = await post('ACCESO_ELIMINAR', 'tok-punto1', { id: idNuevo });
  r = await get('LISTAR_ACCESOS', 'tok-punto2', { turnos: D, pulso: p3 });
  ok(e.status === 'success' && !r.sin_cambios && !r.registros.some(x => x.codigo === '00999') && r.totales[D].entrada === 3, 'si se borra, también se entera');
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00230', nombre: 'LUCIA MENDEZ RIOS', empresa: 'TRANSPORTES GOMEZ' });
  r = await get('LISTAR_ACCESOS', 'tok-punto2', { turnos: D, pulso: r.pulso });
  ok(!r.sin_cambios && (r.registros.find(x => x.codigo === '00230') || {}).persona === 'LUCIA MENDEZ RIOS', 'si cambia la base del personal (un nombre nuevo), también');
  const pf = (await get('LISTAR_ACCESOS', 'tok-punto2', { turnos: D })).pulso;
  r = await get('LISTAR_ACCESOS', 'tok-punto2', { turnos: D, pulso: pf, usuario: 'punto1' });
  ok(!r.sin_cambios && r.registros.every(x => x.usuario === 'punto1'), 'con otro filtro no sirve el pulso de antes: responde lo filtrado');

  sql('DELETE FROM accesos_registros'); sql('DELETE FROM accesos_incidencias');
  console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
