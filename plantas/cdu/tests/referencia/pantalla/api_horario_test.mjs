// Tablero con HORARIO o por SESIÓN, POR ENTRADA: el reporte del turno de día (05:30 a 17:30), el del turno de noche
// (17:30 a 05:30 del día siguiente: la noche cuenta en el día en que empieza), otro horario (uno o varios días) o una
// sesión (inicio y fin con fecha y hora, la elige Administración). Cuenta a quien ENTRÓ entre el inicio y el fin, con su
// salida aunque sea después: así el reporte del día y el de la noche son de su gente y no se parecen. Cada turno cuadra
// solo (entraron = salieron + siguen dentro + sin salida registrada); aparte, las salidas de quien entró antes del inicio
// (son del turno anterior), las salidas sin entrada y las entradas repetidas. Excel y PDF con el horario o la sesión (en el
// nombre del archivo: _DIA, _NOCHE, _2200-0600, _SESION_1700-0600).
// La hora del servidor se fija (hoy a las 10:00) para que no dependa de a qué hora corre la prueba.
// Base local de prueba; personas e IDs inventados.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
const B = 'http://localhost:8794/controlaccesos-cdu/';
const A = B + 'api/index.php';
const D = new URL('.', import.meta.url).pathname;
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const MX = { timeZone: 'America/Mexico_City' };
const H = new Date().toLocaleDateString('sv-SE', MX);
const dia = n => new Date(new Date(H + 'T12:00:00Z').getTime() - n * 86400e3).toISOString().slice(0, 10);
const AHORA = `${H} 10:00:00`;                       // la hora del servidor en toda la prueba
const get = async (accion, q = {}, ahora = AHORA) => {
  const r = await fetch(A + '?' + new URLSearchParams({ ...q, action: accion }), { headers: { Authorization: 'Bearer tok-cliente', 'X-Prueba-Ahora': ahora } });
  return Object.assign(await r.json(), { http: r.status });
};
const post = async (accion, payload = {}) => {
  const r = await fetch(A, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-cliente', 'X-Prueba-Ahora': AHORA },
                             body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json(), { http: r.status });
};
let n = 0;
const reg = (tipo, cap, codigo, nombre, turno = 'D') => {
  n++;
  sql(`INSERT INTO accesos_registros (uid,tipo,fecha,capturado,recibido,lugar,usuario,usuario_nombre,turno_fecha,turno,nombre,codigo,origen)
       VALUES ('th${n}','${tipo}','${cap.slice(0, 10)}','${cap}','${cap}','ACCESO','punto1','CASETA PUNTO 1','${cap.slice(0, 10)}','${turno}','${nombre}','${codigo}','tarjeta')`);
};
const inc = (cap, codigo, nombre, detalle) => sql(`INSERT INTO accesos_incidencias (uid,tipo,detalle,fecha,capturado,recibido,turno_fecha,turno,codigo,nombre,usuario,usuario_nombre)
     VALUES ('ti${++n}','OTRO','${detalle}','${cap.slice(0, 10)}','${cap}','${cap}','${cap.slice(0, 10)}','D','${codigo}','${nombre}','punto1','CASETA PUNTO 1')`);
// Por entrada: entraron = salieron + siguen dentro + sin salida registrada
const cuadra = c => c && c.modo === 'entrada' && c.entradas_validas === c.salieron + c.siguen + c.sin_salida;
const ecuacion = c => c ? `${c.entradas_validas} = ${c.salieron} + ${c.siguen} + ${c.sin_salida}` : '(sin cuadre)';

// ── Datos: tres días (A, B y C = ayer) y hoy (H) ──
const [DA, DB, DC] = [dia(3), dia(2), dia(1)];
// Noche de A (de A 17:30 a B 05:30)
reg('entrada', `${DA} 18:00:00`, '00307', 'YOLANDA ISABEL RUIZ MORA', 'N');
reg('salida', `${DB} 05:45:00`, '00307', 'YOLANDA ISABEL RUIZ MORA', 'N');     // sale después de las 05:30: cae en el día de B
// Día de B (de B 05:30 a B 17:30)
reg('entrada', `${DB} 06:00:00`, '00305', 'WENDY PAOLA ORTIZ NAVA');
reg('salida', `${DB} 17:00:00`, '00305', 'WENDY PAOLA ORTIZ NAVA');
reg('entrada', `${DB} 16:00:00`, '00304', 'VICENTE OMAR LARA GIL');             // se queda: está dentro al empezar la noche
// Noche de B (de B 17:30 a C 05:30)
reg('entrada', `${DB} 17:40:00`, '00301', 'ROSA ELENA CAMPOS DURAN', 'N');
reg('entrada', `${DB} 17:50:00`, '00302', 'TOMAS IVAN SOLIS PENA', 'N');
reg('salida', `${DB} 18:10:00`, '00304', 'VICENTE OMAR LARA GIL');
reg('salida', `${DB} 23:00:00`, '00302', 'TOMAS IVAN SOLIS PENA', 'N');
reg('entrada', `${DC} 00:30:00`, '00303', 'URSULA MAR DELGADO RIOS', 'N');      // después de la medianoche: es de la noche de B
reg('salida', `${DC} 05:40:00`, '00301', 'ROSA ELENA CAMPOS DURAN', 'N');      // después de las 05:30: ya no es de la noche
inc(`${DB} 10:00:00`, '00305', 'WENDY PAOLA ORTIZ NAVA', 'Incidencia del turno de dia');
inc(`${DC} 02:00:00`, '00303', 'URSULA MAR DELGADO RIOS', 'Incidencia de la madrugada');

(async () => {
  // ── 1) La noche de B: la gente que entró de 17:30 a 05:30, con sus salidas aunque sean después ──
  let r = await get('TABLERO', { desde: DB, hasta: DB, horario: 'noche' });
  let c = r.cuadre || {};
  ok(r.status === 'success' && r.horario && r.horario.tipo === 'noche' && r.horario.de === '17:30' && r.horario.a === '05:30' && r.horario.cruza === true,
     'turno de noche: de las 17:30 a las 05:30 del día siguiente → ' + (r.message || JSON.stringify(r.horario)));
  ok(r.tramos === 1 && r.dias === 1 && r.corte === `${DC} 05:30:00` && r.en_curso === false, 'un turno; termina a las 05:30 del día siguiente → ' + r.corte);
  ok(c.modo === 'entrada' && c.entradas_validas === 3 && c.salieron === 2 && c.salieron_despues === 1 && c.siguen === 0 && c.sin_salida === 1 && cuadra(c),
     'por entrada: entraron 3 = salieron 2 (una a las 05:40, después del fin) + 0 siguen dentro + 1 sin salida registrada → ' + ecuacion(c));
  ok(c.salidas_antes === 1 && c.salidas_sin_entrada === 0 && c.desde === `${DB} 17:30:00` && c.hasta === `${DC} 05:30:00`,
     'aparte: la salida de las 18:10 es de quien entró en el día (es del turno de día) → ' + c.salidas_antes);
  ok(r.kpis.entradas === 3 && r.kpis.salidas === 2 && r.kpis.dentro === 0 && r.kpis.personas === 3 && r.en_planta.length === 0,
     'cifras: 3 entradas, 2 salidas (las de su gente), nadie sigue dentro');
  ok(r.por_dia.length === 1 && r.por_dia[0].fecha === DB && r.por_dia[0].entradas === 3 && r.por_dia[0].salidas === 2 && r.por_dia[0].incidencias === 1 && cuadra(r.por_dia[0].cuadre),
     'la noche cuenta en el día en que empieza (B), con su incidencia de las 02:00');
  ok(r.por_hora.length === 13 && r.por_hora[0].hora === 17 && r.por_hora[0].entradas === 2 && r.por_hora[12].hora === 5 && r.por_hora[12].salidas === 1 && r.por_hora.find(x => x.hora === 0).entradas === 1,
     'por hora: de las 17 a las 05 (13 horas); la salida de las 05:40 en las 05 → ' + r.por_hora.map(x => x.hora).join(','));
  ok(r.kpis.incidencias === 1 && (r.incidencias[0] || {}).detalle === 'Incidencia de la madrugada', 'incidencias: sólo la de la madrugada (la del día no es de la noche)');
  ok(r.movimientos_total === 3, 'movimientos: las 3 visitas que empiezan en la noche → ' + r.movimientos_total);
  // Horas hombre de su gente, completas: 00301 12 h (hasta su salida de las 05:40) + 00302 5 h 10 + 00303 5 h (sin salida: hasta el reinicio de las 05:30)
  ok(r.kpis.horas_hombre_min === 720 + 310 + 300 && r.kpis.hh_dentro_n === 0 && r.kpis.hh_sin_salida_n === 1 && r.kpis.hh_sin_salida_min === 300,
     `horas hombre de la gente de la noche: ${r.kpis.horas_hombre_min} min (esperadas ${720 + 310 + 300})`);
  const o = r.ocupacion || {};
  ok(o.nivel === 'hora' && o.puntos.length === 13 && o.puntos[0].t === `${DB} 17:00` && o.puntos[12].t === `${DC} 05:00` && o.puntos[0].n === 2,
     'personas dentro hora por hora, sólo de la gente de la noche: ' + (o.puntos || []).length + ' horas, la primera ' + (o.puntos || [{}])[0].t + ' con ' + (o.puntos || [{}])[0].n + ' (no cuenta a quien se quedó del día)');

  // ── 2) El día de B: no se parece a la noche ──
  r = await get('TABLERO', { desde: DB, hasta: DB, horario: 'dia' });
  c = r.cuadre || {};
  ok(r.status === 'success' && r.horario.tipo === 'dia' && r.horario.cruza === false && r.corte === `${DB} 17:30:00`, 'turno de día de B: hasta las 17:30 → ' + r.corte);
  ok(c.entradas_validas === 2 && c.salieron === 2 && c.salieron_despues === 1 && c.siguen === 0 && c.sin_salida === 0 && c.salidas_antes === 1 && cuadra(c),
     'entraron 2 = salieron 2 (una a las 18:10, después del fin); aparte, la salida de las 05:45 de quien entró de noche → ' + ecuacion(c) + ', aparte ' + c.salidas_antes);
  ok(r.kpis.entradas === 2 && r.kpis.salidas === 2 && r.kpis.incidencias === 1 && r.incidencias[0].detalle === 'Incidencia del turno de dia', 'el día: 2 entradas, 2 salidas y su incidencia');
  ok(r.kpis.horas_hombre_min === 660 + 130, 'horas hombre: 11 h + 2 h 10 (quien salió a las 18:10 cuenta hasta su salida) → ' + r.kpis.horas_hombre_min);
  ok(r.por_hora[0].hora === 5 && r.por_hora[r.por_hora.length - 1].hora === 18 && r.por_hora.length === 14 && r.por_hora[13].salidas === 1,
     'por hora: de las 05 a las 17, y las 18 por la salida de las 18:10 → ' + r.por_hora.map(x => x.hora).join(','));

  // ── 3) Varias noches: cada una cuadra sola ──
  r = await get('TABLERO', { desde: DA, hasta: DB, horario: 'noche' });
  c = r.cuadre || {};
  const [nA, nB] = r.por_dia || [];
  ok(r.status === 'success' && r.tramos === 2 && r.por_dia.length === 2 && nA.fecha === DA && nB.fecha === DB, 'dos noches: un renglón por noche (el día en que empieza)');
  ok(nA.cuadre.entradas_validas === 1 && nA.cuadre.salieron === 1 && nA.cuadre.salieron_despues === 1 && nA.entradas === 1 && nA.salidas === 1 && cuadra(nA.cuadre) && nA.desde === `${DA} 17:30:00` && nA.hasta === `${DB} 05:30:00`,
     'la noche de A: entró una y salió a las 05:45 (después del fin): ' + ecuacion(nA.cuadre) + ' (de ' + nA.desde + ' a ' + nA.hasta + ')');
  ok(cuadra(nB.cuadre) && nB.cuadre.entradas_validas === 3, 'la noche de B también: ' + ecuacion(nB.cuadre));
  ok(c.por_turno === 2 && c.entradas_validas === 4 && c.salieron === 3 && c.sin_salida === 1 && cuadra(c) && r.kpis.entradas === 4 && r.kpis.salidas === 3 && r.kpis.dentro === 0,
     'el periodo suma las dos noches: ' + ecuacion(c));
  ok(r.ocupacion.nivel === 'hora' && r.ocupacion.puntos.length === 26 && r.ocupacion.puntos[13].v === 1 && r.ocupacion.puntos[13].t === `${DB} 17:00`,
     'personas dentro: las horas de cada noche, sin el día de en medio (' + r.ocupacion.puntos.length + ' horas)');
  ok(r.kpis.incidencias === 1, 'la incidencia del día no entra en el reporte de las noches');

  // ── 4) Otro horario: de las 22:00 a las 06:00 ──
  r = await get('TABLERO', { desde: DB, hasta: DB, horario: 'otro', horario_de: '22:00', horario_a: '06:00' });
  c = r.cuadre || {};
  ok(r.status === 'success' && r.horario.tipo === 'otro' && r.horario.cruza && r.corte === `${DC} 06:00:00` && r.por_hora.length === 8 && r.por_hora[0].hora === 22,
     'otro horario de 22:00 a 06:00: termina al día siguiente → ' + (r.message || r.corte));
  ok(c.entradas_validas === 1 && c.salieron === 0 && c.sin_salida === 1 && c.salidas_antes === 2 && cuadra(c),
     'entró una (00:30) sin salida; las salidas de las 23:00 y las 05:40 son de quien entró antes de las 22:00 (aparte) → ' + ecuacion(c) + ', aparte ' + c.salidas_antes);
  r = await get('TABLERO', { desde: DB, hasta: DB, horario: 'otro', horario_de: '05:30', horario_a: '17:30' });
  ok(r.status === 'success' && r.horario.tipo === 'dia', 'de 05:30 a 17:30 es el turno de día');

  // ── 5) Sesión: inicio y fin con fecha y hora ──
  r = await get('TABLERO', { sesion_desde: `${DB} 17:00`, sesion_hasta: `${DC} 06:00` });
  c = r.cuadre || {};
  ok(r.status === 'success' && r.horario && r.horario.tipo === 'sesion' && r.horario.nombre === 'Sesión' && r.tramos === 1 && r.corte === `${DC} 06:00:00` && r.desde === DB && r.hasta === DC,
     'sesión del ' + DB + ' 17:00 al ' + DC + ' 06:00 → ' + (r.message || r.horario.horas));
  ok(c.entradas_validas === 3 && c.salieron === 2 && c.salieron_despues === 0 && c.sin_salida === 1 && c.salidas_antes === 2 && cuadra(c),
     'la gente que entró en la sesión: ' + ecuacion(c) + '; aparte, las salidas de las 17:00 y las 18:10 (de quienes entraron antes de las 17:00) → ' + c.salidas_antes);
  ok(r.por_dia.length === 1 && r.por_dia[0].fecha === DB && r.kpis.incidencias === 1 && r.movimientos_total === 3, 'un solo renglón (el día en que empieza), su incidencia y sus 3 visitas');
  // Hoy, en curso: quien entró y sigue dentro
  reg('entrada', `${H} 06:00:00`, '00309', 'ANGEL BRUNO SALAS TREVINO');
  reg('entrada', `${H} 07:00:00`, '00310', 'BEATRIZ CELIA ONTIVEROS PAZ');
  reg('salida', `${H} 09:00:00`, '00310', 'BEATRIZ CELIA ONTIVEROS PAZ');
  r = await get('TABLERO', { sesion_desde: `${H} 05:30`, sesion_hasta: `${H} 17:30` });
  c = r.cuadre || {};
  ok(r.status === 'success' && r.en_curso === true && c.entradas_validas === 2 && c.salieron === 1 && c.siguen === 1 && cuadra(c) && r.kpis.dentro === 1 && r.en_planta[0].id === '00309',
     'una sesión en curso (hoy de 05:30 a 17:30, son las 10:00): ' + ecuacion(c) + '; sigue dentro 00309');
  r = await get('TABLERO', { desde: H, hasta: H, horario: 'dia' });
  ok(r.status === 'success' && r.en_curso === true && r.corte === AHORA && r.cuadre.siguen === 1 && r.kpis.dentro === 1, 'el turno de día de hoy va en curso: hasta ahora (' + r.corte + '), con quien sigue dentro');
  for (const [q, re, m] of [
    [{ sesion_desde: `${DC} 06:00`, sesion_hasta: `${DC} 06:00` }, /después del inicio/, 'fin igual al inicio'],
    [{ sesion_desde: `${DC} 08:00`, sesion_hasta: `${DC} 06:00` }, /después del inicio/, 'fin antes del inicio'],
    [{ sesion_desde: `${H} 11:00`, sesion_hasta: `${H} 15:00` }, /todavía no/, 'una sesión que todavía no empieza'],
    [{ sesion_desde: `${dia(120)} 06:00`, sesion_hasta: `${H} 06:00` }, /hasta 93 días/, 'más de 3 meses'],
    [{ sesion_desde: `${DC} 25:00`, sesion_hasta: `${H} 06:00` }, /fecha y la hora/, 'hora mal escrita'],
    [{ sesion_desde: `${DC} 06:00` }, /fecha y la hora/, 'sin fin'],
  ]) {
    r = await get('TABLERO', q);
    ok(r.status === 'error' && re.test(r.message), 'sesión: ' + m + ' → ' + r.message);
  }

  // ── 6) Lo que no se puede ──
  r = await get('TABLERO', { desde: H, hasta: H, horario: 'noche' });
  ok(r.status === 'error' && /empieza a las 17:30/.test(r.message) && /Ayer/.test(r.message), 'la noche de hoy todavía no empieza (son las 10:00): ' + r.message);
  r = await get('TABLERO', { desde: dia(6), hasta: H, horario: 'noche' });
  ok(r.status === 'success' && r.tramos === 6 && r.por_dia.length === 6 && r.por_dia[5].fecha === DC, '7 días de noches a las 10:00: la de hoy todavía no empieza (6 noches)');
  r = await get('TABLERO', { desde: DB, hasta: DB, horario: 'otro', horario_de: '08:00', horario_a: '08:00' });
  ok(r.status === 'error' && /la misma/.test(r.message), 'inicio y fin iguales: ' + r.message);
  r = await get('TABLERO', { desde: DB, hasta: DB, horario: 'otro', horario_de: '25:00', horario_a: '06:00' });
  ok(r.status === 'error' && /hora de inicio/.test(r.message), 'hora mal escrita: ' + r.message);
  r = await get('TABLERO', { desde: DB, hasta: DB, horario: 'madrugada' });
  ok(r.status === 'error' && /Horario no válido/.test(r.message), 'horario que no existe: ' + r.message);
  r = await get('TABLERO', { desde: DB, hasta: DB });
  ok(r.status === 'success' && r.horario === null && r.por_hora.length === 24 && r.tramos === 1 && !r.cuadre.por_turno && r.cuadre.modo !== 'entrada',
     'sin horario: el día completo, como siempre (con su cuadre de «dentro al inicio»)');

  // ── 7) Excel y PDF con el horario o la sesión (para compartir con la planta) ──
  r = await post('TABLERO_EXCEL', { desde: DA, hasta: DB, horario: 'noche' });
  ok(r.status === 'success' && new RegExp(`^TABLERO_${DA}_${DB}_NOCHE_[a-f0-9]{12}\\.xlsx$`).test(r.archivo), 'el Excel dice que es de la noche: ' + (r.archivo || r.message));
  let d = await fetch(B + r.url + '&token=tok-cliente');
  const xlsx = Buffer.from(await d.arrayBuffer());
  ok(d.status === 200 && xlsx.slice(0, 2).toString() === 'PK', 'el Excel se descarga (' + xlsx.length + ' bytes)');
  const ruta = D + 'tablero_horario.xlsx';
  fs.writeFileSync(ruta, xlsx);
  const x = JSON.parse(execSync(`python3 - "${ruta}" <<'EOF'
import sys, json, openpyxl
wb = openpyxl.load_workbook(sys.argv[1])
pd = wb['Por día']
cols = [str(c) for c in next(pd.iter_rows(min_row=5, max_row=5, values_only=True))]
filas = [[str(c) for c in r] for r in pd.iter_rows(min_row=6, values_only=True)]
res = [str(r[0]) for r in wb['Resumen'].iter_rows(min_row=1, values_only=True) if r[0]]
hora = [str(r[0]) for r in wb['Por hora'].iter_rows(min_row=6, values_only=True)]
print(json.dumps({'cols': cols, 'filas': filas, 'res': res, 'hora': hora, 'hojas': wb.sheetnames}))
EOF`).toString());
  const ci = k => x.cols.indexOf(k);
  const SIN = 'Sin salida registrada (las cerró el reinicio)', CON = 'Salieron con su salida registrada';
  ok(['Desde', 'Hasta', 'Entraron', 'Salieron', 'Siguen dentro', CON, 'Salieron después del fin', SIN, 'Personas distintas'].every(k => ci(k) >= 0) && x.filas.length === 2,
     'hoja «Por día»: un renglón por noche, con su cuadre por entrada → ' + x.cols.slice(0, 11).join(' | '));
  // entraron = salieron + siguen dentro; salieron = con su salida registrada + sin salida (las cerró el reinicio de las 05:30)
  ok(x.filas.every(f => +f[ci('Entraron')] === +f[ci('Salieron')] + +f[ci('Siguen dentro')] && +f[ci('Salieron')] === +f[ci(CON)] + +f[ci(SIN)]),
     'cada renglón cuadra: ' + x.filas.map(f => `${f[ci('Entraron')]} = ${f[ci('Salieron')]} (${f[ci(CON)]} + ${f[ci(SIN)]}) + ${f[ci('Siguen dentro')]}`).join(' · '));
  ok(x.res.some(l => /Turno de noche del .* cada día de las 17:30 a las 05:30 del día siguiente/.test(l)) && x.res.some(l => /^Horario: Turno de noche/.test(l))
     && x.res.some(l => /por entrada/i.test(l)) && x.hojas.includes('Siguen dentro'), 'el resumen dice el horario y que cuenta por entrada; hoja «Siguen dentro»');
  ok(x.hora[0] === '17:00 a 17:59' && x.hora.length === 13, 'hoja «Por hora»: desde las 17:00 → ' + x.hora[0]);

  r = await post('TABLERO_PDF', { desde: DB, hasta: DB, horario: 'dia' });
  ok(r.status === 'success' && /_DIA_[a-f0-9]{12}\.pdf$/.test(r.archivo), 'el PDF del turno de día: ' + (r.archivo || r.message));
  d = await fetch(B + r.url + '&token=tok-cliente');
  let pdf = Buffer.from(await d.arrayBuffer());
  let txt = execSync('pdftotext -raw - - ', { input: pdf }).toString().replace(/\s+/g, ' ');
  ok(d.status === 200 && /Turno de día del \d\d\/\d\d\/\d{4}, de las 05:30 a las 17:30/.test(txt) && /Cuadre del turno \(por entrada\)/.test(txt) && /Entraron/.test(txt) && /Incidencia del turno de dia/.test(txt),
     'el PDF dice el turno y sus horas, con su cuadre por entrada');
  r = await post('TABLERO_PDF', { desde: DA, hasta: DB, horario: 'noche' });
  d = await fetch(B + r.url + '&token=tok-cliente');
  pdf = Buffer.from(await d.arrayBuffer());
  txt = execSync('pdftotext -raw - - ', { input: pdf }).toString().replace(/\s+/g, ' ');
  ok(r.status === 'success' && /_NOCHE_/.test(r.archivo) && /Cuadre de cada turno/.test(txt) && /Por turno/.test(txt) && /Los 2 turnos/.test(txt) && /Incidencia de la madrugada/.test(txt),
     'el PDF de dos noches: el cuadre de cada noche y la tabla por turno');
  r = await post('TABLERO_EXCEL', { desde: DB, hasta: DB, horario: 'otro', horario_de: '22:00', horario_a: '06:00' });
  ok(r.status === 'success' && /_2200-0600_[a-f0-9]{12}\.xlsx$/.test(r.archivo) && (await fetch(B + r.url + '&token=tok-cliente')).status === 200,
     'otro horario: el nombre del archivo lleva sus horas y se descarga → ' + r.archivo);
  r = await post('TABLERO_PDF', { sesion_desde: `${DB} 17:00`, sesion_hasta: `${DC} 06:00` });
  d = r.url ? await fetch(B + r.url + '&token=tok-cliente') : { status: 0 };
  pdf = d.status === 200 ? Buffer.from(await d.arrayBuffer()) : Buffer.from('');
  txt = pdf.length ? execSync('pdftotext -raw - - ', { input: pdf }).toString().replace(/\s+/g, ' ') : '';
  ok(r.status === 'success' && new RegExp(`^TABLERO_${DB}_${DC}_SESION_1700-0600_[a-f0-9]{12}\\.pdf$`).test(r.archivo) && /Sesión del \d\d\/\d\d\/\d{4} 17:00 al \d\d\/\d\d\/\d{4} 06:00/.test(txt) && /Cuadre de la sesión \(por entrada\)/.test(txt),
     'el PDF de la sesión, para compartirlo con la planta: ' + (r.archivo || r.message));
  r = await post('TABLERO_EXCEL', { sesion_desde: `${DB} 17:00`, sesion_hasta: `${DC} 06:00` });
  ok(r.status === 'success' && /_SESION_1700-0600_[a-f0-9]{12}\.xlsx$/.test(r.archivo) && (await fetch(B + r.url + '&token=tok-cliente')).status === 200, 'y su Excel → ' + r.archivo);

  fs.rmSync(ruta, { force: true });
  console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
