// El reporte del TURNO DE NOCHE cuadra a la perfección (pedido del usuario, 17/12/2026: «cuando hace el corte no me cuadran las
// entradas con las salidas. Si me dice que hay 0 personas en planta, me dice que entraron, por ejemplo, 10, pero las salidas no son
// 10. Y las personas distintas a veces aparecen más de 10, cuando eso es imposible»). Con las reglas de siempre: a las 05:30 se
// reinicia (quien no registró su salida deja de contar como dentro) y de varias entradas seguidas sin salida cuenta la última.
//   · Entraron = Salieron + Siguen dentro, siempre: «Salieron» son los que registraron su salida más los que no la registraron y
//     los cerró el reinicio de las 05:30. Al cerrar la noche nadie sigue dentro: entraron = salieron.
//   · Personas distintas: sólo quienes entraron en el turno (nunca más que «Entraron»).
//   · Lo que no es de esa gente va aparte y no suma en ningún número: la salida del turno de día que se leyó dos veces, la de quien
//     no registró su regreso de la comida (salidas sin entrada), la de quien entró de día (otro turno) y las entradas repetidas.
// La misma noche se ve a las 03:00 (en curso), a las 05:35 (recién cerrada, la gente todavía no sale) y a las 10:00; la pantalla,
// el Excel y el PDF dicen los mismos números. La hora del servidor se fija; base local de prueba; personas e IDs inventados.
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
const N = dia(1);                                    // la noche de ayer: de N 17:30 a H 05:30
const get = async (accion, q, ahora) => {
  const r = await fetch(A + '?' + new URLSearchParams({ ...q, action: accion }), { headers: { Authorization: 'Bearer tok-cliente', 'X-Prueba-Ahora': ahora } });
  return Object.assign(await r.json(), { http: r.status });
};
const post = async (accion, payload, ahora) => {
  const r = await fetch(A, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-cliente', 'X-Prueba-Ahora': ahora },
                             body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json(), { http: r.status });
};
let n = 0;
const reg = (tipo, cap, codigo, nombre, turno = 'N') => {
  n++;
  sql(`INSERT INTO accesos_registros (uid,tipo,fecha,capturado,recibido,lugar,usuario,usuario_nombre,turno_fecha,turno,nombre,codigo,origen)
       VALUES ('nc${n}','${tipo}','${cap.slice(0, 10)}','${cap}','${cap}','ACCESO','punto1','CASETA PUNTO 1','${cap.slice(0, 10)}','${turno}','${nombre}','${codigo}','tarjeta')`);
};
const NOCHE = { desde: N, hasta: N, horario: 'noche' };
// Lo que dicen las tarjetas de la pantalla (y el PDF): entraron, salieron (registradas + cerradas por el reinicio), siguen dentro, personas
const tarjetas = r => ({ entraron: r.kpis.entradas, salieron: r.cuadre.salieron_total, registradas: r.cuadre.salieron, reinicio: r.cuadre.sin_salida,
                         dentro: r.kpis.dentro, personas: r.kpis.personas });
const txt = t => `entraron ${t.entraron} = salieron ${t.salieron} (${t.registradas} registradas + ${t.reinicio} por el reinicio) + siguen dentro ${t.dentro} · personas ${t.personas}`;
const cuadra = t => t.entraron === t.salieron + t.dentro && t.salieron === t.registradas + t.reinicio && t.personas <= t.entraron;

// Personas del turno de noche (inventadas)
const NOCHE_P = ['00401 ALMA BEATRIZ CANTU ROBLES', '00402 BRUNO CESAR DAVILA ESPINOZA', '00403 CARMEN DELIA ELIZONDO FUENTES',
  '00404 DANIEL EFRAIN GARZA HINOJOSA', '00405 ELENA FABIOLA IBARRA JUAREZ', '00406 FAUSTO GERARDO LEAL MORENO', '00407 GLORIA HILDA NAJERA OCHOA']
  .map(x => [x.slice(0, 5), x.slice(6)]);

(async () => {
  // ── El día de ayer: gente del turno de día que sale ya de noche (no es de la noche) ──
  reg('entrada', `${N} 05:35:00`, '00422', 'VALERIA XIMENA ZAMORA ACOSTA', 'D');
  reg('salida', `${N} 17:40:00`, '00422', 'VALERIA XIMENA ZAMORA ACOSTA', 'D');    // de quien entró de día: va aparte
  reg('entrada', `${N} 05:40:00`, '00420', 'SERGIO TADEO URIBE VALDEZ', 'D');
  reg('salida', `${N} 17:46:00`, '00420', 'SERGIO TADEO URIBE VALDEZ', 'D');
  reg('salida', `${N} 17:47:00`, '00420', 'SERGIO TADEO URIBE VALDEZ', 'D');       // su salida se leyó dos veces: salida sin entrada
  reg('entrada', `${N} 05:42:00`, '00421', 'TERESA URSULA VEGA ZUNIGA', 'D');
  reg('salida', `${N} 13:00:00`, '00421', 'TERESA URSULA VEGA ZUNIGA', 'D');       // salió a comer y no registró su regreso
  reg('salida', `${N} 17:50:00`, '00421', 'TERESA URSULA VEGA ZUNIGA', 'D');       // salida sin entrada
  // ── La noche ──
  NOCHE_P.forEach(([id, nom], i) => reg('entrada', `${N} 17:${String(40 + i).padStart(2, '0')}:00`, id, nom));
  reg('entrada', `${N} 17:48:00`, '00408', 'HECTOR IVAN OLVERA PADILLA');
  reg('salida', `${N} 22:00:00`, '00408', 'HECTOR IVAN OLVERA PADILLA');           // se fue temprano
  reg('entrada', `${N} 17:50:00`, '00409', 'IRMA JIMENA QUIROGA RANGEL');           // nunca registra su salida
  reg('entrada', `${N} 17:51:00`, '00410', 'JORGE LUIS SALINAS TAMEZ');             // tampoco
  reg('entrada', `${N} 18:00:00`, '00411', 'KARLA LUCIA TORRES URIBE');
  reg('entrada', `${N} 18:05:00`, '00411', 'KARLA LUCIA TORRES URIBE');             // la regresaron sin salida: cuenta la última
  reg('entrada', `${N} 19:00:00`, '00412', 'LORENZO MANUEL VARGAS YANEZ');
  reg('salida', `${N} 23:00:00`, '00412', 'LORENZO MANUEL VARGAS YANEZ');           // sale a cenar…
  reg('entrada', `${N} 23:30:00`, '00412', 'LORENZO MANUEL VARGAS YANEZ');          // …y regresa: dos entradas, una persona

  // ── 1) A las 03:00, con la noche en curso ──
  let r = await get('TABLERO', NOCHE, `${H} 03:00:00`), t = tarjetas(r);
  ok(r.status === 'success' && r.en_curso === true && r.cuadre.modo === 'entrada', 'la noche va en curso a las 03:00 → ' + (r.message || r.corte));
  ok(t.entraron === 13 && t.registradas === 2 && t.reinicio === 0 && t.dentro === 11 && t.personas === 12 && cuadra(t), 'a las 03:00: ' + txt(t));
  ok(r.cuadre.entradas_repetidas === 1 && r.cuadre.salidas_antes === 2 && r.cuadre.salidas_sin_entrada === 2,
     'aparte: 1 entrada repetida, 2 salidas de quien entró de día (otro turno) y 2 salidas sin entrada (la doble lectura y la del regreso de la comida) → '
     + [r.cuadre.entradas_repetidas, r.cuadre.salidas_antes, r.cuadre.salidas_sin_entrada].join(' / '));

  // Alguien del turno de día llega temprano, a las 05:20: antes de las 05:30 cuenta en la noche (la regla de siempre)
  reg('entrada', `${H} 05:20:00`, '00423', 'MARTHA NOEMI ARREOLA BUSTOS', 'D');
  // ── 2) A las 05:35: la noche ya cerró (el reinicio de las 05:30) y su gente todavía no sale ──
  r = await get('TABLERO', NOCHE, `${H} 05:35:00`); t = tarjetas(r);
  ok(r.status === 'success' && r.en_curso === false && t.entraron === 14 && t.dentro === 0 && t.salieron === 14 && t.registradas === 2 && t.reinicio === 12 && cuadra(t),
     'a las 05:35 (ya cerró): nadie sigue dentro y entraron = salieron → ' + txt(t));

  // La gente de la noche sale después de las 05:30 (cuenta en su noche)
  NOCHE_P.forEach(([id, nom], i) => reg('salida', `${H} 05:${String(40 + i).padStart(2, '0')}:00`, id, nom));
  reg('salida', `${H} 05:48:00`, '00411', 'KARLA LUCIA TORRES URIBE');
  reg('salida', `${H} 05:50:00`, '00412', 'LORENZO MANUEL VARGAS YANEZ');
  reg('entrada', `${H} 05:40:00`, '00424', 'NORMA OLIVIA BECERRA CORONA', 'D');      // del turno de día de hoy: no es de la noche

  // ── 3) A las 10:00: el reporte de la noche ya cerrado ──
  r = await get('TABLERO', NOCHE, `${H} 10:00:00`); t = tarjetas(r);
  const c = r.cuadre;
  ok(t.entraron === 14 && t.salieron === 14 && t.dentro === 0 && cuadra(t), 'cerrada: entraron 14 = salieron 14 + siguen dentro 0 → ' + txt(t));
  ok(t.registradas === 11 && c.salieron_despues === 9 && t.reinicio === 3,
     'salieron: 11 registraron su salida (9 después de las 05:30) y a 3 los cerró el reinicio (dos que nunca la registraron y quien llegó a las 05:20)');
  ok(t.personas === 13, 'personas distintas: 13 (14 entradas: una persona entró dos veces) — nunca más que las que entraron → ' + t.personas);
  ok(c.entradas_repetidas === 1 && c.salidas_antes === 2 && c.salidas_sin_entrada === 2 && c.sin_id === 0, 'lo de aparte no cambia ningún número de arriba');
  ok(r.kpis.salidas === 11 && r.kpis.sin_salida === 3, 'kpis: 11 salidas registradas y 3 sin salida (las del cuadre) → ' + r.kpis.salidas + ' / ' + r.kpis.sin_salida);
  const pd = r.por_dia[0];
  ok(r.por_dia.length === 1 && pd.entradas === 14 && pd.salidas === 11 && pd.personas === 13 && pd.cuadre.salieron_total === 14,
     'por turno: entraron 14, salieron 14 (11 registradas), personas 13 → ' + JSON.stringify({ e: pd.entradas, s: pd.salidas, p: pd.personas }));
  const porHora = r.por_hora.reduce((s, x) => [s[0] + x.entradas, s[1] + x.salidas], [0, 0]);
  ok(porHora[0] === 14 && porHora[1] === 11, 'por hora: 14 entradas y 11 salidas registradas (a las 3 las cerró el reinicio: no tienen hora) → ' + porHora.join(' / '));
  ok(r.en_planta.length === 0, 'la lista «Siguen dentro» está vacía');
  ok(r.movimientos_total === 16, 'movimientos: 14 visitas de la noche y las 2 salidas sin entrada, para revisarlas (en el Excel) → ' + r.movimientos_total);

  // ── 4) Varias noches: cada una cuadra sola y la suma también ──
  r = await get('TABLERO', { desde: dia(2), hasta: N, horario: 'noche' }, `${H} 10:00:00`); t = tarjetas(r);
  ok(r.status === 'success' && r.tramos === 2 && cuadra(t) && t.entraron === 14 && t.personas === 13 && r.por_dia.every(d => d.cuadre.entradas_validas === d.cuadre.salieron_total + d.cuadre.siguen && d.personas <= d.cuadre.entradas_validas),
     'dos noches (la de anteayer sin nadie): cada una cuadra → ' + txt(t));

  // ── 5) El turno de día de hoy no se lleva a la gente de la noche ──
  r = await get('TABLERO', { desde: H, hasta: H, horario: 'dia' }, `${H} 10:00:00`); t = tarjetas(r);
  ok(t.entraron === 1 && t.dentro === 1 && t.personas === 1 && cuadra(t) && r.cuadre.salidas_antes === 9,
     'el día de hoy: entró 1 y sigue dentro; las 9 salidas de la noche de después de las 05:30 van aparte → ' + txt(t) + ', aparte ' + r.cuadre.salidas_antes);

  // ── 6) El Excel dice lo mismo ──
  r = await post('TABLERO_EXCEL', NOCHE, `${H} 10:00:00`);
  let d = await fetch(B + r.url + '&token=tok-cliente');
  const ruta = D + 'tablero_noche_cuadre.xlsx';
  fs.writeFileSync(ruta, Buffer.from(await d.arrayBuffer()));
  const x = JSON.parse(execSync(`python3 - "${ruta}" <<'EOF'
import sys, json, openpyxl
wb = openpyxl.load_workbook(sys.argv[1])
pd = wb['Por día']
cols = [str(c) for c in next(pd.iter_rows(min_row=5, max_row=5, values_only=True))]
filas = [[c for c in r] for r in pd.iter_rows(min_row=6, values_only=True)]
res = [[str(r[0] or ''), r[1]] for r in wb['Resumen'].iter_rows(min_row=1, values_only=True)]
pp = sum(1 for r in wb['Por persona'].iter_rows(min_row=6, values_only=True) if r[0])
mv = [[str(r[0] or ''), str(r[3] or ''), str(r[7] or '')] for r in wb['Movimientos'].iter_rows(min_row=6, values_only=True) if r[0]]
print(json.dumps({'cols': cols, 'filas': filas, 'res': res, 'por_persona': pp, 'movs': mv}, default=str))
EOF`).toString());
  const ci = k => x.cols.indexOf(k);
  const f0 = x.filas[0] || [];
  const v = k => +f0[ci(k)];
  ok(['Entraron', 'Salieron', 'Siguen dentro', 'Salieron con su salida registrada', 'Sin salida registrada (las cerró el reinicio)', 'Personas distintas'].every(k => ci(k) >= 0),
     'hoja «Por día» con el cuadre por entrada → ' + x.cols.join(' | '));
  ok(v('Entraron') === 14 && v('Salieron') === 14 && v('Siguen dentro') === 0 && v('Salieron con su salida registrada') === 11
     && v('Sin salida registrada (las cerró el reinicio)') === 3 && v('Personas distintas') === 13, 'su renglón: 14 = 14 + 0 (11 + 3) · 13 personas');
  const fila = re => (x.res.find(([l]) => re.test(l)) || [])[1];
  ok(fila(/^CUADRE POR ENTRADA/) === 14 && fila(/^ {3}= salieron/) === 14 && fila(/con su salida registrada/) === 11 && fila(/las cerró el reinicio/) === 3
     && fila(/^ {3}\+ siguen dentro/) === 0 && fila(/^Personas distintas/) === 13,
     'el resumen: entraron 14 = salieron 14 (11 registradas + 3 por el reinicio) + 0 siguen dentro · 13 personas');
  ok(!x.res.some(([l]) => /^Salidas$|^Entradas$|^Entradas sin salida registrada$/.test(l)), 'el resumen no repite «Entradas» y «Salidas» con otros números');
  ok(x.por_persona === 13, 'hoja «Por persona»: las 13 que entraron → ' + x.por_persona);
  const sinEnt = x.movs.filter(m => !m[1] || m[1] === 'None').map(m => m[0]).sort();
  ok(x.movs.length === 16 && sinEnt.join() === '00420,00421' && x.movs.filter(m => /Sin entrada registrada/.test(m[2])).length === 2,
     'hoja «Movimientos»: las 14 visitas y, para revisarlas, las 2 salidas sin entrada → ' + x.movs.length + ' · ' + sinEnt);

  // ── 7) El PDF también ──
  r = await post('TABLERO_PDF', NOCHE, `${H} 10:00:00`);
  d = await fetch(B + r.url + '&token=tok-cliente');
  const p = execSync('pdftotext -raw - - ', { input: Buffer.from(await d.arrayBuffer()) }).toString().replace(/\s+/g, ' ');
  ok(/Entraron 14/.test(p) && /Salieron 14/.test(p) && /11 con su salida registrada/.test(p) && /3 sin salida registrada/.test(p) && /Personas distintas 13/.test(p),
     'el PDF: entraron 14, salieron 14 (11 registradas + 3 por el reinicio), 13 personas');
  ok(/Cuadre del turno \(por entrada\)/.test(p) && /14 = 11 \+ 3 \+ 0|Entraron[^=]*14[^=]*=[^+]*11[^+]*\+[^+]*3[^+]*\+[^+]*0/.test(p.replace(/\(de [^)]*\)/g, '')),
     'el cuadre del PDF: entraron = con su salida + sin salida (reinicio) + siguen dentro');

  fs.rmSync(ruta, { force: true });
  console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
