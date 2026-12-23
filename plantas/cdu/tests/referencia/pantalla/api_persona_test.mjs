// «Buscar persona» (ACCESOS_PERSONA): todo lo de una persona por su ID, para todos los perfiles de la caseta (también el
// guardia; el cliente no): cómo está ahora —dentro, fuera o sin salida— y desde cuándo, sus entradas y salidas (cada
// entrada con su salida) y el resumen del periodo (lecturas, visitas completas de hasta 24 h con el tiempo dentro y los
// días que entró). La hora del servidor se fija (hoy a las 10:00). Base local de prueba; personas e IDs inventados.
import { execSync } from 'node:child_process';
const A = 'http://localhost:8794/controlaccesos-cdu/api/index.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const H = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const dia = n => new Date(new Date(H + 'T12:00:00Z').getTime() + n * 86400e3).toISOString().slice(0, 10);
const AHORA = `${H} 10:00:00`;
const get = async (accion, tok, q = {}) => {
  const r = await fetch(A + '?' + new URLSearchParams({ ...q, action: accion }), { headers: { Authorization: 'Bearer ' + tok, 'X-Prueba-Ahora': AHORA } });
  return Object.assign(await r.json(), { http: r.status });
};
const post = async (accion, tok, payload = {}) => (await fetch(A, {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok, 'X-Prueba-Ahora': AHORA }, body: JSON.stringify({ action: accion, payload })
})).json();
let n = 0;
const reg = (tipo, cap, codigo, usuario = 'punto1') => {
  n++;
  sql(`INSERT INTO accesos_registros (uid,tipo,fecha,capturado,recibido,lugar,usuario,usuario_nombre,turno_fecha,turno,nombre,codigo,origen)
       VALUES ('pe${n}','${tipo}','${cap.slice(0, 10)}','${cap}','${cap}','ACCESO','${usuario}','CASETA PUNTO 1','${cap.slice(0, 10)}','D','','${codigo}','tarjeta')`);
};

(async () => {
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'ACEROS DEL NORTE' });
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00288', nombre: 'LUCIA FERNANDEZ SOTO', empresa: 'ACEROS DEL NORTE' });
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00415', nombre: 'JUAN PEREZ LOPEZ', empresa: 'SERVICIOS INDUSTRIALES' });
  reg('entrada', `${H} 06:10:00`, '00287');                                  // dentro desde las 06:10
  reg('entrada', `${dia(-3)} 06:00:00`, '00288'); reg('salida', `${dia(-3)} 14:00:00`, '00288');   // 8 h
  reg('entrada', `${H} 06:00:00`, '00288'); reg('salida', `${H} 09:00:00`, '00288');                // 3 h; fuera desde las 09:00
  reg('entrada', `${dia(-1)} 18:00:00`, '00415');                            // entró ayer y no registró su salida
  reg('entrada', `${H} 06:00:00`, '00290'); reg('entrada', `${H} 07:00:00`, '00290');                // dos entradas seguidas
  reg('entrada', `${dia(-5)} 06:00:00`, '00291'); reg('salida', `${dia(-4)} 08:00:00`, '00291');     // 26 h: no cuenta en horas

  // ── El guardia también consulta (antes sólo Administración); el cliente no ──
  let r = await get('ACCESOS_PERSONA', 'tok-punto1', { id: '287' });
  ok(r.status === 'success' && r.id === '00287' && r.nombre === 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'el guardia busca por ID (sin ceros) y le sale su nombre de la base: ' + (r.message || r.nombre));
  ok(r.estado && r.estado.tipo === 'dentro' && r.estado.desde === `${H} 06:10:00` && r.estado.minutos === 230 && r.en_planta === true,
     'dentro desde las 06:10: lleva 230 minutos (3 h 50 min) → ' + JSON.stringify(r.estado));
  ok(r.resumen && r.resumen.entradas === 1 && r.resumen.salidas === 0 && r.resumen.visitas === 0 && r.resumen.dias_con_entrada === 1, 'su resumen: 1 entrada, ninguna visita completa todavía');
  r = await get('ACCESOS_PERSONA', 'tok-cliente', { id: '287' });
  ok(r.http === 403, 'el cliente no consulta (sólo su tablero)');

  // ── Fuera: desde su última salida; el resumen con sus visitas y el tiempo dentro ──
  r = await get('ACCESOS_PERSONA', 'tok-planta', { id: '00288' });
  ok(r.estado.tipo === 'fuera' && r.estado.desde === `${H} 09:00:00` && r.estado.minutos === 60 && r.en_planta === false, 'fuera desde las 09:00: lleva 60 minutos fuera → ' + JSON.stringify(r.estado));
  ok(JSON.stringify(r.resumen) === JSON.stringify({ entradas: 2, salidas: 2, visitas: 2, minutos_dentro: 660, dias_con_entrada: 2 }), '2 visitas, 11 h dentro en total, 2 días: ' + JSON.stringify(r.resumen));
  ok(r.movimientos.length === 2 && r.movimientos[0].entrada === `${H} 06:00:00` && r.movimientos[0].minutos === 180 && r.movimientos[1].minutos === 480,
     'cada entrada con su salida, lo más reciente primero (3 h y 8 h)');

  // ── Sin salida: entró antes del reinicio de las 05:30 y no registró su salida ──
  r = await get('ACCESOS_PERSONA', 'tok-admin', { id: '415' });
  ok(r.estado.tipo === 'sin_salida' && r.estado.desde === `${dia(-1)} 18:00:00` && r.estado.minutos === 16 * 60 && r.en_planta === false,
     'entró ayer a las 18:00 sin salida: ya no cuenta como dentro (sin salida registrada) → ' + JSON.stringify(r.estado));

  // ── Dos entradas seguidas: cuenta la última (la regla de En planta) ──
  r = await get('ACCESOS_PERSONA', 'tok-punto1', { id: '290' });
  ok(r.estado.tipo === 'dentro' && r.estado.desde === `${H} 07:00:00` && r.estado.minutos === 180 && r.resumen.entradas === 2, 'dos entradas seguidas: dentro desde la última (07:00, 3 h)');

  // ── Una visita de más de 24 h no cuenta en el tiempo dentro (como el tablero) ──
  r = await get('ACCESOS_PERSONA', 'tok-punto1', { id: '291' });
  ok(r.estado.tipo === 'fuera' && r.resumen.visitas === 0 && r.resumen.minutos_dentro === 0 && r.movimientos[0].minutos === 26 * 60, 'una visita de 26 h se lista pero no suma horas');

  // ── Un ID sin lecturas ──
  r = await get('ACCESOS_PERSONA', 'tok-punto1', { id: '99999' });
  ok(r.status === 'success' && r.registros === 0 && r.estado.tipo === 'sin_registros' && r.resumen.entradas === 0 && r.movimientos.length === 0, 'un ID sin lecturas: sin registros');

  console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
