// Diagnóstico de la app (api/Diagnostico.php: APP_DIAGNOSTICO y APP_DIAGNOSTICOS). Lo que la app de la caseta anota cuando
// la pantalla se traba («no responde») llega al servidor con la sesión de cualquier cuenta y sólo Administración AVBA lo
// lee. Contra la copia local con base de prueba; los reportes son inventados.
import { execSync } from 'node:child_process';
const A = 'http://localhost:8794/controlaccesos-cdu/api/index.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const get = async (accion, tok, q = {}) => {
  const r = await fetch(A + '?' + new URLSearchParams({ ...q, action: accion }), { headers: { Authorization: 'Bearer ' + tok } });
  return Object.assign(await r.json(), { http: r.status });
};
const post = async (accion, tok, payload = {}) => {
  const r = await fetch(A, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json(), { http: r.status });
};
const rep = (uid, extra = {}) => ({ uid, tipo: 'watchdog', version: 127, equipo: 'Marca Tableta X · Android 13 (API 33)', pantalla: 'camara',
  cuando: '2026-12-01 09:31:00', texto: 'La pantalla lleva más de 3 s sin atender al hilo principal.\n    at mx.com.avba.caseta.Prueba.metodo(Prueba.java:1)', ...extra });

(async () => {
  let r = await post('APP_DIAGNOSTICO', 'tok-punto1', { reportes: [rep('d-1764580260000-a1b2'), rep('d-1764580261000-c3d4', { tipo: 'anr' })] });
  ok(r.status === 'success' && r.guardados === 2 && r.uids.join() === 'd-1764580260000-a1b2,d-1764580261000-c3d4', 'el guardia manda dos reportes: ' + JSON.stringify(r));
  ok(sql("SELECT CONCAT_WS('|', cuenta, rol, tipo, pantalla, version, cuando, equipo) FROM app_diagnosticos WHERE uid = 'd-1764580261000-c3d4'") === 'punto1|ACCESOS|anr|camara|127|2026-12-01 09:31:00|Marca Tableta X · Android 13 (API 33)',
     'se guarda con la cuenta y el perfil de la sesión, el equipo, la versión y la hora del equipo');
  r = await post('APP_DIAGNOSTICO', 'tok-punto1', { reportes: [rep('d-1764580260000-a1b2')] });
  ok(r.status === 'success' && r.guardados === 0 && r.uids.join() === 'd-1764580260000-a1b2' && sql('SELECT COUNT(*) FROM app_diagnosticos') === '2',
     'el mismo uid otra vez no se duplica, pero se da por entregado (el teléfono lo borra)');
  r = await post('APP_DIAGNOSTICO', 'tok-punto1', { reportes: [rep('d-1764580262000-e5f6', { texto: 'x'.repeat(70000), tipo: 'raro', cuando: 'ayer' })] });
  ok(r.status === 'success' && r.guardados === 1 && sql("SELECT CONCAT(CHAR_LENGTH(texto), '|', tipo, '|', IFNULL(cuando, 'null')) FROM app_diagnosticos WHERE uid = 'd-1764580262000-e5f6'") === '60000|otro|null',
     'un texto de 70 000 caracteres queda en 60 000; un tipo desconocido es «otro»; una fecha inválida queda vacía');
  r = await post('APP_DIAGNOSTICO', 'tok-punto1', { reportes: [rep('malo uid!'), rep('corto'), 'no es un objeto'] });
  ok(r.status === 'success' && r.guardados === 0 && r.uids.length === 0, 'un uid inválido (o algo que no es un reporte) se ignora');
  r = await post('APP_DIAGNOSTICO', 'tok-punto1', { reportes: Array.from({ length: 21 }, (_, i) => rep('d-17645803000' + String(i).padStart(2, '0') + '-0000')) });
  ok(r.status === 'error' && /demasiados/.test(r.message), 'más de 20 por llamada: ' + r.message);
  r = await post('APP_DIAGNOSTICO', 'tok-punto1', {});
  ok(r.status === 'error' && /No hay reportes/.test(r.message), 'sin reportes: ' + r.message);
  const g = await fetch(A + '?action=APP_DIAGNOSTICO', { headers: { Authorization: 'Bearer tok-punto1' } });
  ok(g.status === 405, 'sólo por POST (' + g.status + ')');
  for (const tok of ['tok-cliente', 'tok-medico', 'tok-nomina', 'tok-lista1', 'tok-planta']) {
    r = await post('APP_DIAGNOSTICO', tok, { reportes: [rep('d-1764580270000-' + tok.slice(4, 8), { tipo: 'crash', pantalla: 'pagina' })] });
    ok(r.status === 'success' && r.guardados === 1, `${tok.slice(4)} también puede mandar reportes`);
  }
  for (const tok of ['tok-punto1', 'tok-cliente', 'tok-medico', 'tok-nomina', 'tok-lista1']) {
    r = await get('APP_DIAGNOSTICOS', tok);
    ok(r.http === 403 || (r.status === 'error' && /Sólo Administración/.test(r.message)), `${tok.slice(4)} no los ve`);
  }
  r = await get('APP_DIAGNOSTICOS', 'tok-planta');
  ok(r.status === 'error' && /Sólo Administración/.test(r.message), 'ni la planta: ' + r.message);
  r = await get('APP_DIAGNOSTICOS', 'tok-admin');
  ok(r.status === 'success' && r.total === 8 && r.reportes.length === 8 && r.reportes[0].uid === 'd-1764580270000-plan' && r.reportes[0].cuenta === 'planta'
     && r.reportes[7].uid === 'd-1764580260000-a1b2' && /at mx\.com\.avba\.caseta\.Prueba/.test(r.reportes[7].texto) && r.reportes[7].rol === 'ACCESOS',
     'Administración ve todos, lo más reciente primero, con el texto completo: ' + r.total);
  r = await get('APP_DIAGNOSTICOS', 'tok-admin', { limite: 2 });
  ok(r.status === 'success' && r.reportes.length === 2 && r.total === 8, 'el límite se respeta y el total sigue siendo el de todos');

  // La medición del lector de QR (js/lector-qr.js, «QR más rápido»): su propio tipo, aparte de las fallas de la app
  const med = rep('qrm-mj4k2x1-a1b2c3d4', { tipo: 'medicion', version: '', pantalla: 'accesos.html',
    texto: 'Medición del lector de QR: sólo tiempos y capacidades del equipo (ni IDs ni nombres).\n' + JSON.stringify({ formato: 1, motor: 'zxing', sesiones: [{ gum_ms: 240 }] }) });
  r = await post('APP_DIAGNOSTICO', 'tok-punto1', { reportes: [med] });
  ok(r.status === 'success' && r.guardados === 1 && sql("SELECT tipo FROM app_diagnosticos WHERE uid = 'qrm-mj4k2x1-a1b2c3d4'") === 'medicion',
     'la medición del lector de QR se guarda con su tipo «medicion» (ya no como «otro»)');
  r = await get('APP_DIAGNOSTICOS', 'tok-admin');
  ok(r.status === 'success' && r.total === 9 && r.fallas === 8 && r.mediciones === 1, 'sin filtro, todo (como antes), y cuántas fallas y mediciones hay: ' + JSON.stringify({ total: r.total, fallas: r.fallas, mediciones: r.mediciones }));
  r = await get('APP_DIAGNOSTICOS', 'tok-admin', { tipo: 'fallas' });
  ok(r.status === 'success' && r.total === 8 && r.reportes.length === 8 && r.reportes.every(x => x.tipo !== 'medicion'), '«Fallas de la app»: sin las mediciones');
  r = await get('APP_DIAGNOSTICOS', 'tok-admin', { tipo: 'medicion' });
  ok(r.status === 'success' && r.total === 1 && r.reportes.length === 1 && r.reportes[0].tipo === 'medicion' && /"gum_ms":240/.test(r.reportes[0].texto),
     '«Medición del lector de QR»: sólo las mediciones, con su informe');
  r = await get('APP_DIAGNOSTICOS', 'tok-punto1', { tipo: 'medicion' });
  ok(r.http === 403 || (r.status === 'error' && /Sólo Administración/.test(r.message)), 'el guardia no las ve');
  console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
