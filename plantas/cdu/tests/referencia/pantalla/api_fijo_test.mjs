// La tableta «Siempre ENTRADA» o «Siempre SALIDA» por la API. En CDU cómo registra cada tableta lo decide el guardia en la caseta (regla
// tarjeta.modoEquipo; la cuenta sólo lleva su turno) y cada lectura dice cómo estaba la tableta (modo_equipo): la de una tableta «Siempre…»
// va con el turno del RELOJ a la hora justa, no con el de la cuenta que la dejó puesta —la salida de quien tiene su entrada abierta, con el
// de esa entrada—, sólo registra su tipo, y lo que leyó sin señal sube igual con la llave de esa cuenta. Una tableta en «Normal», o con un
// modo que CDU no tiene, va con el turno del guardia.
// Elegir el modo en la tableta, la contraseña para quitarlo y que Cuentas no lo pide ni lo guarda: cdu_modo_equipo_pantalla_test.js.
// Base local de prueba; personas e IDs inventados. Las lecturas son de un día fijo (el servidor toma la hora de cada lectura).
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const A = 'http://localhost:8794/controlaccesos-cdu/api/index.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const llave = u => 'L' + createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);       // ver sembrar-cuentas.sql
let n = 0;
/** Una lectura de la caseta (la cola manda multipart): el ID del QR, la hora y cómo estaba la tableta ('' = Normal) */
const leer = async (tok, tipo, codigo, hora, modo, extra = {}) => {
  const fd = new FormData();
  const campos = { action: 'ACCESO_REGISTRAR', uid: 'tableta-' + String(++n).padStart(8, '0'), tipo, codigo, origen: 'tarjeta', capturado: hora, modo_equipo: modo, ...extra };
  for (const [k, v] of Object.entries(campos)) fd.append(k, v);
  return (await fetch(A, { method: 'POST', headers: tok ? { Authorization: 'Bearer ' + tok } : {}, body: fd })).json();
};
const DIA = '2026-11-26', NOCHE_ANTES = '2026-11-25-N';

// ── «Siempre ENTRADA»: el turno del reloj, a la hora justa (el día empieza a las 05:30 y la noche a las 17:30) ──
let r = await leer('tok-punto1', 'entrada', '00286', `${DIA} 05:29:00`, 'E');
ok(r.status === 'success' && r.turno === NOCHE_ANTES, 'a las 05:29, con la cuenta de un guardia de día: todavía es la noche anterior: ' + r.turno);
r = await leer('tok-noche1', 'entrada', '00287', `${DIA} 05:35:00`, 'E');
ok(r.status === 'success' && r.turno === `${DIA}-D`, 'a las 05:35, con la de un guardia de noche: turno de día: ' + r.turno);
r = await leer('tok-punto1', 'entrada', '00412', `${DIA} 17:40:00`, 'E');
ok(r.status === 'success' && r.turno === `${DIA}-N`, 'a las 17:40, con la de un guardia de día: turno de noche: ' + r.turno);
ok(sql("SELECT GROUP_CONCAT(CONCAT(codigo, ':', usuario) ORDER BY codigo) FROM accesos_registros") === '00286:punto1,00287:noche1,00412:punto1',
   'cada una queda a nombre de la cuenta con la que se dejó la tableta');

// ── «Siempre SALIDA»: con el turno de su entrada; sin entrada, el del reloj ──
r = await leer('tok-noche2', 'salida', '287', `${DIA} 20:15:00`, 'S');
ok(r.status === 'success' && r.turno === `${DIA}-D`, 'salida a las 20:15 de quien entró a las 05:35: a su turno de día (por su entrada abierta), con la cuenta de un guardia de noche: ' + r.turno);
r = await leer('tok-punto2', 'salida', '00555', `${DIA} 20:15:00`, 'S');
ok(r.status === 'success' && r.turno === `${DIA}-N`, 'la de quien no tiene entrada, a la misma hora: turno de noche por el reloj, con la cuenta de un guardia de día: ' + r.turno);

// ── Sólo su tipo ──
r = await leer('tok-punto2', 'entrada', '00316', `${DIA} 08:00:00`, 'S');
ok(r.status === 'error' && r.codigo === 'MODO_FIJO' && sql("SELECT COUNT(*) FROM accesos_registros WHERE codigo='00316'") === '0',
   'una tableta «Siempre SALIDA» no registra entradas (y no queda nada): ' + r.message);

// ── Lo que la tableta leyó sin señal sube con la llave de la cuenta que la dejó puesta y conserva cómo estaba ──
r = await leer(null, 'entrada', '00600', `${DIA} 18:05:00`, 'E', { llave_envio: llave('punto1') });
ok(r.status === 'success' && r.turno === `${DIA}-N` && sql("SELECT usuario FROM accesos_registros WHERE codigo='00600'") === 'punto1',
   'lo que quedó en la cola de una tableta «Siempre ENTRADA» (18:05): con el turno del reloj y a nombre de la cuenta que la dejó puesta: ' + r.turno);

// ── «Normal», o un modo que CDU no tiene: el turno del guardia, los dos tipos ──
r = await leer('tok-punto1', 'entrada', '00601', `${DIA} 17:40:00`, '');
ok(r.status === 'success' && r.turno === `${DIA}-D`, 'en «Normal», la misma hora (17:40) va con el turno del guardia, el de día: ' + r.turno);
r = await leer('tok-punto1', 'entrada', '00602', `${DIA} 17:41:00`, 'A');
const r2 = await leer('tok-punto1', 'salida', '00602', `${DIA} 17:45:00`, 'A');
ok(r.status === 'success' && r.turno === `${DIA}-D` && r2.status === 'success' && r2.turno === `${DIA}-D`,
   '«ENTRADA Y SALIDA» en la misma tableta no existe en CDU: cuenta como «Normal» (el turno del guardia): ' + r.turno + ' · ' + r2.turno);

console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN');
process.exit(fallas ? 1 : 0);
