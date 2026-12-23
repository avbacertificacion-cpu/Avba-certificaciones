// Filtro por EMPRESA (la de la base del personal) en la lista del turno (LISTAR_ACCESOS) y en «En planta»
// (ACCESOS_EN_PLANTA): con una empresa elegida, sólo los registros y las personas de su gente, con sus totales
// (y los de todos para comparar); «-»: sin empresa o que no está en la base. La empresa se compara sin acentos,
// puntos ni mayúsculas («S.A. de C.V.» = «SA DE CV»). El guardia no filtra.
// La hora del servidor se fija (ayer a las 12:00). Base local de prueba; personas, IDs y empresas inventados.
import { execSync } from 'node:child_process';
const A = 'http://localhost:8794/controlaccesos-cdu/api/index.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const MX = { timeZone: 'America/Mexico_City' };
const H = new Date().toLocaleDateString('sv-SE', MX);
const Y = new Date(new Date(H + 'T12:00:00Z').getTime() - 86400e3).toISOString().slice(0, 10);
const AHORA = `${Y} 12:00:00`;
const get = async (accion, tok, q = {}) => {
  const r = await fetch(A + '?' + new URLSearchParams({ ...q, action: accion }), { headers: { Authorization: 'Bearer ' + tok, 'X-Prueba-Ahora': AHORA } });
  return Object.assign(await r.json(), { http: r.status });
};
const post = async (accion, tok, payload = {}) => (await fetch(A, {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload })
})).json();
let n = 0;
const reg = (tipo, hora, codigo, usuario = 'punto1') => {
  n++;
  sql(`INSERT INTO accesos_registros (uid,tipo,fecha,capturado,recibido,lugar,usuario,usuario_nombre,turno_fecha,turno,nombre,codigo,origen)
       VALUES ('em${n}','${tipo}','${Y}','${Y} ${hora}','${Y} ${hora}','ACCESO','${usuario}','CASETA PUNTO 1','${Y}','D','','${codigo}','tarjeta')`);
};
const ids = r => (r.registros || []).map(x => x.tipo[0].toUpperCase() + x.codigo).sort().join(',');

(async () => {
  // ── La base: dos empresas (una escrita de dos formas), alguien sin empresa y alguien que no está ──
  const base = [['00287', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'Aceros del Norte S.A. de C.V.'], ['00412', 'ANA SOFIA RUIZ PAEZ', 'ACEROS DEL NORTE SA DE CV'],
                ['00230', 'LUCIA MENDEZ RIOS', 'Transportes Gómez'], ['00316', 'PEDRO VEGA CRUZ', '']];
  for (let i = 1; i <= 6; i++) base.push([`0050${i}`, `CHOFER ${['UNO', 'DOS', 'TRES', 'CUATRO', 'CINCO', 'SEIS'][i - 1]} DE PRUEBA`, 'TRANSPORTES GOMEZ']);
  for (const [codigo, nombre, empresa] of base) await post('PADRON_GUARDAR', 'tok-admin', { codigo, nombre, empresa });
  // ── Registros del turno de día de ayer ──
  reg('entrada', '06:00:00', '00287'); reg('salida', '11:00:00', '00287');
  reg('entrada', '06:05:00', '00412');                                    // sigue dentro
  reg('entrada', '06:10:00', '00230'); reg('salida', '09:00:00', '230');  // el ID sin ceros
  reg('entrada', '06:20:00', '00316');                                    // sin empresa, sigue dentro
  reg('entrada', '06:30:00', '00999'); reg('salida', '07:00:00', '00999'); // no está en la base
  for (let i = 1; i <= 6; i++) { reg('entrada', `07:0${i}:00`, `0050${i}`); reg('salida', `08:0${i}:00`, `0050${i}`); }
  const T = `${Y}-D`;

  // ── 1) Todas las empresas ──
  let r = await get('LISTAR_ACCESOS', 'tok-admin', { turnos: T, limite: 60 });
  const e = r.empresas || [];
  ok(r.status === 'success' && e.length === 2 && e[0].clave === 'ACEROS DEL NORTE SA DE CV' && e[0].personas === 2 && e[1].clave === 'TRANSPORTES GOMEZ' && e[1].personas === 7,
     'la lista de empresas de la base (una sola «Aceros» aunque se escribió de dos formas): ' + e.map(x => `${x.nombre} (${x.personas})`).join(' · '));
  ok(r.registros.length === 20 && r.totales[T].entrada === 11 && r.totales[T].salida === 9 && r.empresa === '' && !('totales_todas' in r),
     `todas: 20 registros, 11 entradas y 9 salidas → ${r.registros.length} · ${r.totales[T].entrada} · ${r.totales[T].salida}`);
  const ramiro = r.registros.find(x => x.codigo === '00287') || {};
  ok(ramiro.empresa === e[0].nombre && (r.registros.find(x => x.codigo === '00316') || {}).empresa === '' && (r.registros.find(x => x.codigo === '00999') || {}).empresa === '',
     'cada registro trae la empresa de la base: ' + ramiro.empresa);

  // ── 2) Una empresa ──
  r = await get('LISTAR_ACCESOS', 'tok-admin', { turnos: T, limite: 60, empresa: 'ACEROS DEL NORTE SA DE CV' });
  ok(ids(r) === 'E00287,E00412,S00287' && r.totales[T].entrada === 2 && r.totales[T].salida === 1 && r.totales_todas[T].entrada === 11 && r.empresa === 'ACEROS DEL NORTE SA DE CV',
     'Aceros: sólo su gente (2 entradas y 1 salida) y, para comparar, los de todos → ' + ids(r));
  ok(r.registros.find(x => x.codigo === '00287' && x.tipo === 'entrada').num === 1 && r.registros.find(x => x.codigo === '00412').num === 2,
     'la numeración (ENTRADA 001…) sigue siendo la del turno, la del PDF');
  r = await get('LISTAR_ACCESOS', 'tok-planta', { turnos: T, limite: 60, empresa: 'Aceros del Norte, S.A. de C.V.' });
  ok(ids(r) === 'E00287,E00412,S00287', 'el administrador de la planta también, y la empresa escrita de otra forma es la misma');
  r = await get('LISTAR_ACCESOS', 'tok-admin', { turnos: T, limite: 60, empresa: '-' });
  ok(ids(r) === 'E00316,E00999,S00999' && r.totales[T].entrada === 2 && r.totales[T].salida === 1, '«Sin empresa»: quien no tiene empresa y quien no está en la base → ' + ids(r));
  const tg = (await get('LISTAR_ACCESOS', 'tok-admin', { turnos: T, limite: 60, empresa: 'TRANSPORTES GOMEZ' })).totales[T];
  ok(tg.entrada === 7 && tg.salida === 7 && 2 + 7 + 2 === 11, 'Transportes: 7 y 7; las tres opciones suman lo de todos (2 + 7 + 2 = 11 entradas)');
  r = await get('LISTAR_ACCESOS', 'tok-admin', { turnos: T, limite: 60, empresa: 'NO EXISTE' });
  ok(r.status === 'success' && r.registros.length === 0 && r.totales[T].entrada === 0, 'una empresa sin gente: lista vacía');

  // ── 3) Ver anteriores, con la empresa elegida ──
  r = await get('LISTAR_ACCESOS', 'tok-admin', { turnos: T, limite: 10, empresa: 'TRANSPORTES GOMEZ' });
  const ult = r.registros[r.registros.length - 1] || {};
  ok(r.registros.length === 10 && r.mas === true && r.registros.every(x => x.empresa === e[1].nombre), 'página de 10, todos de Transportes, y hay más');
  const r2 = await get('LISTAR_ACCESOS', 'tok-admin', { turnos: T, limite: 10, empresa: 'TRANSPORTES GOMEZ', antes_cap: ult.capturado, antes_id: ult.id });
  ok(r2.registros.length === 4 && r2.mas === false && r2.registros.every(x => x.empresa === e[1].nombre), '«Ver anteriores»: los 4 que faltan, también de Transportes');

  // ── 4) En planta (a las 12:00 de ayer: siguen dentro 00412 de Aceros y 00316 sin empresa) ──
  r = await get('ACCESOS_EN_PLANTA', 'tok-admin');
  ok(r.total === 2 && !('total_todas' in r) && (r.personas.find(x => x.id === '00412') || {}).empresa === e[0].nombre && (r.empresas || []).length === 2,
     'en planta: 2, cada quien con su empresa → ' + r.personas.map(x => x.id + ' ' + (x.empresa || '(sin empresa)')).join(' · '));
  r = await get('ACCESOS_EN_PLANTA', 'tok-planta', { empresa: 'ACEROS DEL NORTE SA DE CV' });
  ok(r.total === 1 && r.total_todas === 2 && r.personas[0].id === '00412', 'en planta de Aceros: 1 de 2');
  r = await get('ACCESOS_EN_PLANTA', 'tok-admin', { empresa: '-' });
  ok(r.total === 1 && r.personas[0].id === '00316', 'en planta sin empresa: 00316');
  r = await get('ACCESOS_EN_PLANTA', 'tok-admin', { empresa: 'TRANSPORTES GOMEZ' });
  ok(r.total === 0 && r.total_todas === 2, 'en planta de Transportes: nadie (ya salieron)');

  // ── 5) El guardia también filtra por empresa (todos tienen la misma lista y los mismos filtros) ──
  const ra = await get('LISTAR_ACCESOS', 'tok-admin', { turnos: T, empresa: 'ACEROS DEL NORTE SA DE CV' });
  r = await get('LISTAR_ACCESOS', 'tok-punto1', { turnos: T, empresa: 'ACEROS DEL NORTE SA DE CV' });
  ok(r.status === 'success' && Array.isArray(r.empresas) && r.empresas.length > 0 && r.empresa === 'ACEROS DEL NORTE SA DE CV' &&
     JSON.stringify(r.totales) === JSON.stringify(ra.totales) && r.registros.map(x => x.id).join() === ra.registros.map(x => x.id).join(),
     'el guardia filtra igual que Administración (la misma lista y los mismos totales de la empresa)');

  sql('DELETE FROM accesos_registros');
  console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
