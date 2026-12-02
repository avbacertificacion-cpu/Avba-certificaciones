// El control de asistencia es sólo del personal de AVBA y sale SOLO de la base del cliente (api/Asistencia.php:
// traerDeLaBase, plantaDelPersonal, asis_desde_base): cada persona de la base con empresa AVBA es colaborador de la planta del
// personal, con su puesto y su credencial ligada, sin cargar ningún Excel. Contra la API local, con personas inventadas; el
// servidor «a las 12:00» de hoy (X-Prueba-Ahora). Cuentas: admin y nomina (administra la asistencia).
import { execSync } from 'node:child_process';
const A = 'http://localhost:8794/api/index.php';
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
const importar = async (modo, csv, plantas) => {
  const fd = new FormData();
  fd.append('action', 'ASIS_IMPORTAR'); fd.append('modo', modo);
  if (plantas) fd.append('plantas', JSON.stringify(plantas));
  fd.append('archivo', new Blob([csv], { type: 'text/csv' }), 'altas.csv');
  const r = await fetch(A, { method: 'POST', headers: { 'X-Prueba-Ahora': AHORA, Authorization: 'Bearer tok-nomina' }, body: fd });
  return r.json();
};
const base = (codigo, nombre, empresa, cargo = '') => post('PADRON_GUARDAR', 'tok-admin', { codigo, nombre, empresa, cargo });
const colabs = async () => (await get('ASIS_COLABORADORES', 'tok-nomina'));
const de = (r, nombre) => (r.colaboradores || []).filter(c => c.nombre === nombre);
const liga = clave => sql(`SELECT CONCAT_WS('|', origen, LEFT(desde, 10), IFNULL(vigente, 'no'), usuario) FROM asis_credenciales WHERE clave = '${clave}' ORDER BY id DESC LIMIT 1`);

(async () => {
  // ── La base del cliente (como se carga en Personal y permisos), sin plantas ni colaboradores en la asistencia ──
  await base('00701', 'ROSA ELENA GALVAN MORA', 'AVBA INSPECTIONS', 'CONTROL DE ACCESOS');
  await base('00702', 'TOMAS ADRIAN PENA ROJO', 'AVBA ICM', 'SUPERVISOR');
  await base('00703', 'MARTIN ULISES CANTU LARA', 'A.V.B.A. Inspections', 'TUM');             // con puntos: también es AVBA
  await base('00704', 'BRENDA YAZMIN OCHOA RIVAS', 'AVBA INSPECTIONS', 'CONTROL DE ACCESOS');   // dos credenciales con su nombre
  await base('00705', 'BRENDA YAZMIN OCHOA RIVAS', 'AVBA INSPECTIONS', 'CONTROL DE ACCESOS');
  await base('00706', 'FELIPE NERI ZAVALA PONCE', 'AVBAR CONSTRUCCIONES', 'SOLDADOR');          // AVBAR no es AVBA
  await base('00707', 'GERARDO IVAN SOLIS MEZA', 'MONTAJES DEL GOLFO', 'AYUDANTE');            // otra empresa
  ok(sql('SELECT COUNT(*) FROM personal') === '7', 'la base del cliente con 7 personas inventadas (5 de AVBA)');
  let r = await get('ASIS_PLANTAS', 'tok-nomina');
  ok(r.status === 'success' && (r.plantas || []).length === 0, 'al principio la asistencia no tiene plantas');
  // La asistencia ya se había consultado con una versión anterior de la plataforma (antes de que el personal saliera solo de
  // la base): quedó guardada la «firma» de entonces (la base, los colaboradores y las ligas) y desde entonces nada cambió. Así
  // pasó en producción («aún no veo nada»): sin esto la firma era igual y el personal nunca se agregaba.
  const firmaVieja = sql(`SELECT SHA1(CONCAT(
      CONCAT(IFNULL((SELECT valor FROM ca_ajustes WHERE clave = 'padron_version'), '0'), '.', IFNULL((SELECT valor FROM ca_ajustes WHERE clave = 'permisos_version'), '0')),
      '#', (SELECT CONCAT(COUNT(*), '|', IFNULL(MAX(actualizado), '')) FROM personal),
      '#', (SELECT CONCAT(COUNT(*), '|', IFNULL(MAX(id), ''), '|', IFNULL(MAX(actualizado), ''), '|', IFNULL(SUM(activo), '')) FROM asis_colaboradores),
      '#', (SELECT CONCAT(COUNT(*), '|', IFNULL(MAX(id), ''), '|', COUNT(vigente)) FROM asis_credenciales)))`);
  sql(`INSERT INTO ca_ajustes (clave, valor, actualizado) VALUES ('asis_liga_auto', '${firmaVieja}', NOW()) ON DUPLICATE KEY UPDATE valor = VALUES(valor)`);

  // ── Al consultar la asistencia, el personal de AVBA de la base se agrega solo ──
  r = await colabs();
  const nombres = (r.colaboradores || []).map(c => c.nombre).sort();
  ok(r.status === 'success' && nombres.join('|') === 'BRENDA YAZMIN OCHOA RIVAS|MARTIN ULISES CANTU LARA|ROSA ELENA GALVAN MORA|TOMAS ADRIAN PENA ROJO',
     'los 4 de AVBA (AVBA INSPECTIONS, AVBA ICM, «A.V.B.A. Inspections») son colaboradores; los de AVBAR y otra empresa no: ' + nombres.join(', '));
  ok(r.de_la_base === 4, 'y la pantalla sabe que se agregaron solos de la base: ' + r.de_la_base);
  ok((r.colaboradores || []).every(c => c.planta === 'ATC III Y IV' && c.activo) && sql("SELECT GROUP_CONCAT(nombre) FROM asis_plantas") === 'ATC III Y IV',
     'en la planta «ATC III Y IV», que se creó sola');
  ok(de(r, 'ROSA ELENA GALVAN MORA')[0]?.puesto === 'CONTROL DE ACCESOS' && de(r, 'TOMAS ADRIAN PENA ROJO')[0]?.puesto === 'SUPERVISOR' && de(r, 'MARTIN ULISES CANTU LARA')[0]?.numero === '',
     'su puesto es el cargo de la base (y no tienen número de empleado)');
  ok(liga('701') === `auto|${LUNES}|1|automatica` && liga('702') === `auto|${LUNES}|1|automatica` && liga('703') === `auto|${LUNES}|1|automatica`,
     'cada uno con su credencial ligada sola, desde el lunes de esta semana: ' + liga('701'));
  ok(de(r, 'BRENDA YAZMIN OCHOA RIVAS').length === 1 && (de(r, 'BRENDA YAZMIN OCHOA RIVAS')[0]?.credenciales || []).length === 0 && r.sin_credencial === 1,
     'dos credenciales con el mismo nombre: un solo colaborador, sin ligar');
  const cred = await get('ASIS_CREDENCIALES', 'tok-nomina');
  const brenda = (cred.colaboradores || []).filter(f => f.nombre === 'BRENDA YAZMIN OCHOA RIVAS')[0] || {};
  ok(brenda.estado === 'elegir' && (brenda.candidatos || []).map(c => c.id).sort().join() === '00704,00705', 'y en «Ligar credenciales» se elige cuál es la suya: ' + brenda.estado);
  ok(sql('SELECT COUNT(*) FROM asis_desde_base') === '5', 'las 5 credenciales de AVBA quedan anotadas (una sola vez cada una)');

  // ── No se duplica ──
  r = await colabs();
  ok((r.colaboradores || []).length === 4 && sql('SELECT COUNT(*) FROM asis_credenciales') === '3', 'al consultar otra vez no se agrega a nadie más');

  // ── Quien se da de baja no vuelve; quien entra a la base después, se agrega solo ──
  const rosa = de(r, 'ROSA ELENA GALVAN MORA')[0];
  let x = await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: rosa.id, activo: 0 });
  ok(x.status === 'success', 'se da de baja a una colaboradora que se agregó sola: ' + (x.message || ''));
  await base('00708', 'IRMA LETICIA VARGAS NUNEZ', 'AVBA INSPECTIONS', 'TUM');
  r = await colabs();
  ok(de(r, 'IRMA LETICIA VARGAS NUNEZ').length === 1 && liga('708') === `auto|${LUNES}|1|automatica`, 'alguien nuevo de AVBA en la base se agrega solo, con su credencial');
  ok(de(r, 'ROSA ELENA GALVAN MORA').length === 1 && !de(r, 'ROSA ELENA GALVAN MORA')[0].activo && r.de_la_base === 4,
     'y la de baja no vuelve (sigue de baja, una sola vez): de la base activos ' + r.de_la_base);

  // ── Alguien que ya es colaborador (a mano o del Excel) con un nombre parecido: no se duplica ──
  const planta = (await get('ASIS_PLANTAS', 'tok-nomina')).plantas[0].id;
  const karla = (await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { numero: '310', nombre: 'KARLA PAOLA FUENTES', planta_id: planta })).id;
  await base('00710', 'KARLA PAOLA FUENTES ORTIZ', 'AVBA INSPECTIONS', 'CONTROL DE ACCESOS');
  r = await colabs();
  ok((r.colaboradores || []).filter(c => /KARLA PAOLA FUENTES/.test(c.nombre)).length === 1 && karla, 'quien ya es colaboradora con un nombre parecido no se agrega otra vez');

  // ── El Excel de altas encima: reconoce a los que se agregaron solos (también con el nombre escrito distinto) ──
  const csv = 'NOMBRE,N-ALTA,PUESTO,PLANTA\nMARTIN ULISES CANTU LARA,015,TUM,ATC III Y IV\nTOMAS ADRIAN PEÑA ROJO,016,SUPERVISOR,ATC III Y IV\nLAURA INES DOMINGUEZ SOTO,017,TUM,ATC III Y IV\n';
  x = await importar('revisar', csv);
  ok(x.status === 'success' && x.cuenta?.nuevos === 1 && x.cuenta?.cambian === 2, 'la revisión del Excel: 1 nueva y 2 que ya estaban (con su número): ' + JSON.stringify(x.cuenta));
  const mapa = {}; for (const g of x.grupos || []) mapa[g.hoja] = g.destino.tipo === 'nueva' ? 'nueva' : g.destino.planta_id;
  x = await importar('aplicar', csv, mapa);
  r = await colabs();
  const tomas = (r.colaboradores || []).filter(c => /^TOMAS ADRIAN/.test(c.nombre));
  ok(x.status === 'success' && tomas.length === 1 && tomas[0].numero === '016' && tomas[0].nombre === 'TOMAS ADRIAN PEÑA ROJO' && de(r, 'MARTIN ULISES CANTU LARA')[0]?.numero === '015',
     'el Excel le pone su número y su nombre completo al que ya estaba (PENA → PEÑA), sin duplicarlo');
  ok(liga('702') === `auto|${LUNES}|1|automatica` && !tomas[0].credencial_mal, 'y su credencial sigue contando');

  // ── Si se le cambia el nombre a la planta, los nuevos siguen yendo a ella ──
  x = await post('ASIS_PLANTA_GUARDAR', 'tok-nomina', { id: planta, nombre: 'ATC UNIDADES III Y IV' });
  ok(x.status === 'success', 'se le cambia el nombre a la planta');
  await base('00709', 'OMAR ALEJANDRO RUIZ DELGADO', 'AVBA INSPECTIONS', 'TUM');
  r = await colabs();
  ok(de(r, 'OMAR ALEJANDRO RUIZ DELGADO')[0]?.planta_id === planta && sql('SELECT COUNT(*) FROM asis_plantas') === '1', 'el siguiente nuevo va a la misma planta (no se crea otra)');

  // ── Lo que registra la caseta ya es su asistencia ──
  sql(`INSERT INTO accesos_registros (uid,tipo,fecha,capturado,recibido,lugar,usuario,usuario_nombre,turno_fecha,turno,nombre,codigo,origen)
       VALUES ('base-reg-1','entrada','${hoy}','${hoy} 06:05:00','${hoy} 06:05:00','ACCESO','punto1','PUNTO 1','${hoy}','D','','00709','tarjeta')`);
  r = await get('ASIS_LISTA', 'tok-nomina', { planta_id: planta, fecha: hoy });
  const omar = (r.colaboradores || []).filter(c => c.nombre === 'OMAR ALEJANDRO RUIZ DELGADO')[0] || {};
  ok(r.status === 'success' && omar.origen === 'accesos' && /06:05/.test(String(omar.entro || '')), 'su entrada de las 06:05 por la caseta ya cuenta como asistencia: ' + JSON.stringify({ origen: omar.origen, entro: omar.entro }));

  // ── El perfil «Personal de AVBA» sigue contando a la misma gente ──
  r = await get('TABLERO', 'tok-admin', { periodo: '7d', personal: 'avba' });
  ok(r.status === 'success' && r.credenciales_personal === 8, 'el tablero del personal de AVBA: las 8 credenciales de AVBA de la base: ' + r.credenciales_personal);

  // ── Varias plantas y ninguna es la del personal: no se adivina, pero la pantalla lo dice (y se vuelve a intentar) ──
  sql(`DELETE FROM asis_credenciales; DELETE FROM asis_desde_base; DELETE FROM asis_marcas; DELETE FROM asis_cambios_planta; DELETE FROM asis_colaboradores;
       DELETE FROM asis_plantas; DELETE FROM ca_ajustes WHERE clave IN ('asis_planta_base', 'asis_liga_auto')`);
  const NORTE = (await post('ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'Planta Norte' })).id;
  await post('ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'Planta Sur' });
  r = await get('ASIS_TURNOS', 'tok-nomina', { fecha: hoy });
  ok(r.status === 'success' && /personas de AVBA en la base del cliente que no se pudieron agregar/.test(r.aviso_planta || '') && /ATC III Y IV/.test(r.aviso_planta || '')
     && sql('SELECT COUNT(*) FROM asis_colaboradores') === '0', '«Llegadas por turno» avisa por qué no salen: ' + r.aviso_planta);
  r = await colabs();
  ok(/no se pudieron agregar/.test(r.aviso_planta || '') && (r.colaboradores || []).length === 0, 'y «Colaboradores» también');
  x = await post('ASIS_PLANTA_GUARDAR', 'tok-nomina', { id: NORTE, nombre: 'ATC III Y IV' });
  r = await colabs();
  ok(x.status === 'success' && (r.colaboradores || []).length >= 6 && (r.colaboradores || []).every(c => c.planta_id === NORTE) && !r.aviso_planta,
     'al ponerle «ATC III Y IV» a la suya, en la siguiente consulta se agregan solos y el aviso se quita: ' + (r.colaboradores || []).length);

  console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
