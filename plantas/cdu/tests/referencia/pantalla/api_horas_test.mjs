// Horas hombre del tablero («Horas en planta») con resultado calculado a mano. El servidor «a las 17:00» de ayer (Y);
// el día anterior es Z. Base local de prueba; personas e IDs inventados.
//  - 00701 dobla turno: entra Z 17:30 y sale Y 09:31 (16 h 01 min): cuenta hasta su salida, aunque cruce las 05:30.
//  - 00702 no registró su salida: entra Z 06:00; cuenta hasta el reinicio de las 05:30 de Y (23 h 30 min).
//  - 00703 sigue dentro: entra Y 08:00 (9 h a las 17:00), menos la hora omitida de las 13:00 (pruebas).
//  - 00704 lo regresaron: entradas Y 07:00, 07:10 y 07:50, salida 12:00: cuenta desde la última (4 h 10 min).
import { execSync } from 'node:child_process';
const A = 'http://localhost:8794/controlaccesos-cdu/api/index.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const dia = n => new Date(new Date(hoy + 'T12:00:00Z').getTime() - n * 86400e3).toISOString().slice(0, 10);
const Y = dia(1), Z = dia(2);
const AHORA = `${Y} 17:00:00`;
const get = async (accion, tok, q = {}) => (await fetch(A + '?' + new URLSearchParams({ ...q, action: accion }), { headers: { Authorization: 'Bearer ' + tok, 'X-Prueba-Ahora': AHORA } })).json();
let n = 0;
const reg = (tipo, cap, codigo, nombre) => {
  n++;
  sql(`INSERT INTO accesos_registros (uid,tipo,fecha,capturado,recibido,lugar,usuario,usuario_nombre,turno_fecha,turno,nombre,codigo,origen)
       VALUES ('hh${n}','${tipo}','${cap.slice(0, 10)}','${cap}',NOW(),'ACCESO','punto1','PUNTO 1','${cap.slice(0, 10)}','D','${nombre}','${codigo}','tarjeta')`);
};

(async () => {
  sql('DELETE FROM accesos_registros');
  reg('entrada', `${Z} 17:30:00`, '00701', 'JULIAN ANDRES CASTANEDA OROZCO');
  reg('salida', `${Y} 09:31:00`, '00701', 'JULIAN ANDRES CASTANEDA OROZCO');
  reg('entrada', `${Z} 06:00:00`, '00702', 'ERNESTO FABIAN QUINTERO LUGO');
  reg('entrada', `${Y} 08:00:00`, '00703', 'LUCIA MENDEZ RIOS');
  reg('entrada', `${Y} 07:00:00`, '00704', 'PEDRO VEGA CRUZ');
  reg('entrada', `${Y} 07:10:00`, '00704', 'PEDRO VEGA CRUZ');
  reg('entrada', `${Y} 07:50:00`, '00704', 'PEDRO VEGA CRUZ');
  reg('salida', `${Y} 12:00:00`, '00704', 'PEDRO VEGA CRUZ');
  sql(`INSERT INTO accesos_omitidos (desde,hasta,motivo,usuario,usuario_nombre,creado,activo) VALUES ('${Y} 13:00:00','${Y} 13:59:59','Pruebas','admin','ADMINISTRACION',NOW(),1)`);

  // Los dos días hasta las 17:00
  let r = await get('TABLERO', 'tok-cliente', { desde: Z, hasta: Y });
  let k = r.kpis;
  const pd = Object.fromEntries(r.por_dia.map(x => [x.fecha, x.horas_hombre_min]));
  ok(k.horas_hombre_min === 961 + 1410 + 480 + 250, `total: 961 + 1410 + 480 + 250 = ${k.horas_hombre_min}`);
  ok(pd[Z] === 390 + 1080 && pd[Y] === 571 + 330 + 480 + 250, `por día: ${Z} ${pd[Z]} (390 + 1080), ${Y} ${pd[Y]} (571 + 330 + 480 + 250)`);
  ok(k.hh_dentro_n === 1 && k.hh_dentro_min === 480 && k.hh_sin_salida_n === 1 && k.hh_sin_salida_min === 1410,
     `desglose: ${k.hh_dentro_min} min de ${k.hh_dentro_n} dentro (sin la hora omitida), ${k.hh_sin_salida_min} de ${k.hh_sin_salida_n} sin salida`);
  const t = Object.fromEntries(r.top_personas.map(x => [x.id, x.horas_hombre_min]));
  ok(r.top_personas[0].id === '00702' && t['00701'] === 961 && t['00704'] === 250 && t['00703'] === 480,
     'más horas (horas hombre): ' + r.top_personas.map(x => x.id + ' ' + x.horas_hombre_min).join(', '));
  ok(t['00701'] >= 961 && k.minutos >= 961, 'quien dobla turno no queda con menos horas hombre que su visita completa');

  // Un periodo pasado (el día Z completo): «dentro al corte» los que seguían dentro a las 23:59
  r = await get('TABLERO', 'tok-cliente', { desde: Z, hasta: Z });
  k = r.kpis;
  ok(k.horas_hombre_min === 390 + 1080 && k.hh_dentro_n === 2 && k.hh_dentro_n === k.dentro && k.hh_sin_salida_n === 0,
     `el día ${Z}: ${k.horas_hombre_min} min, ${k.hh_dentro_n} dentro al corte (como «Dentro de la planta»: ${k.dentro})`);

  // El turno de hoy (desde 05:30 de Y): 00702 ya no cuenta (el reinicio lo sacó)
  r = await get('TABLERO', 'tok-cliente', { desde: Y, hasta: Y, hora_desde: '05:30', hora_hasta: '17:00' });
  ok(r.kpis.horas_hombre_min === (571 - 330) + 480 + 250 && r.kpis.hh_sin_salida_n === 0,
     `turno de hoy desde las 05:30: ${r.kpis.horas_hombre_min} min (241 + 480 + 250)`);

  console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
