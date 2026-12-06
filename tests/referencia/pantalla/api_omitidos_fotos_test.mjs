// Días omitidos y las FOTOGRAFÍAS DE PERSONAS (pedido del usuario: «al omitir el día también se omitan todas las fotografías que
// se tomaron debido a que se hicieron pruebas y personas que no corresponden con el ID ingresaron y se tomaron fotos… omitir toda
// la información del día de hoy tanto el turno de la noche como el turno de día, para retomar en el turno de mañana con todo
// limpio»). Contra la planta CDU (tests/referencia/plantas.sh: la ficha de la persona es sólo suya). Personas inventadas.
//  · «Todo el día y su turno de noche» (noche): de las 00:00 de hoy a las 05:29:59 de mañana, aunque esa hora no haya llegado.
//  · Las fotos tomadas en ese periodo no cuentan: no viajan a las tabletas, no se ven en «Buscar persona» ni se descargan; la
//    caseta las vuelve a pedir y la nueva reemplaza a la omitida (queda en el historial). Una tomada esta noche (dentro del
//    periodo) llega «omitida». Lo que se registre esta noche tampoco cuenta; lo de mañana desde las 05:30, sí.
//  · La revisión dice cuántas fotos y, sólo para avisar, los permisos y vetos que se dieron (ésos no se omiten).
//  · «Volver a contar» las vuelve a enseñar (salvo a quien ya se le tomó otra). ATC es otro sistema: no cuenta fotos ni tiene
//    el turno de noche (regla omitirTurnoNoche de api/plantas/cdu.json).
import { execSync } from 'node:child_process';
const BASE = 'http://localhost:8796/';
const A = BASE + 'controlaccesos-cdu/api/index.php', D = BASE + 'controlaccesos-cdu/descargar.php';
const AT = BASE + 'controlaccesos/api/index.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = (q, base = 'ca_prueba_cdu') => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const dia = n => new Date(new Date(hoy + 'T12:00:00Z').getTime() + n * 86400e3).toISOString().slice(0, 10);
const ayer = dia(-1), manana = dia(1);
let AHORA = `${hoy} 20:00:00`;                                  // el servidor «a las 20:00 de hoy» (sólo en pruebas)
const H = () => ({ 'X-Prueba-Ahora': AHORA });
const get = async (accion, tok, q = {}, api = A) => {
  const r = await fetch(api + '?' + new URLSearchParams({ ...q, action: accion }), { headers: { ...H(), Authorization: 'Bearer ' + tok } });
  return Object.assign(await r.json(), { http: r.status });
};
const post = async (accion, tok, payload = {}, api = A) => {
  const r = await fetch(api, { method: 'POST', headers: { ...H(), 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json(), { http: r.status });
};
const JPG = Buffer.from(execSync(`php -r '$i=imagecreatetruecolor(240,320); imagefill($i,0,0,imagecolorallocate($i,120,90,60)); ob_start(); imagejpeg($i,null,85); echo base64_encode(ob_get_clean());'`).toString(), 'base64');
let n = 0;
const uid = () => `of-${String(++n).padStart(10, '0')}`;
const subirFoto = async (codigo, capturado, tok = 'tok-punto1') => {
  const fd = new FormData();
  fd.append('uid', uid()); fd.append('codigo', codigo); fd.append('capturado', capturado); fd.append('action', 'PERSONA_FOTO');
  fd.append('foto', new Blob([JPG], { type: 'image/jpeg' }), 'foto.jpg');
  const r = await fetch(A, { method: 'POST', headers: { ...H(), Authorization: 'Bearer ' + tok }, body: fd });
  return Object.assign(await r.json(), { http: r.status });
};
const reg = (u, tipo, cap, codigo, base = 'ca_prueba_cdu') => sql(
  `INSERT INTO accesos_registros (uid,tipo,fecha,capturado,recibido,lugar,usuario,usuario_nombre,turno_fecha,turno,nombre,codigo,origen)
   VALUES ('${u}','${tipo}','${cap.slice(0, 10)}','${cap}',NOW(),'ACCESO','punto1','CASETA PUNTO 1','${cap.slice(0, 10)}','D','','${codigo}','tarjeta')`, base);
const lista = async (q = { fotos_v: '' }) => {                 // lo que recibe una tableta en su consulta de cada minuto
  const r = await get('ACCESOS_ALERTAS_16H', 'tok-punto1', q);
  return { r, fotos: Object.fromEntries(r.fotos || r.fotos_nuevas || []) };
};
const entradasHoy = async () => (await get('TABLERO', 'tok-cliente', { desde: hoy, hasta: hoy })).kpis.entradas;

// ── La base (inventada) y lo de ayer (real) y de hoy (pruebas) ──
for (const [c, nom] of [['00287', 'Ramiro Esteban Villarreal Duarte'], ['00412', 'Lucia Fernanda Ochoa Mireles'], ['00555', 'Pedro Vega Cruz'],
                        ['00316', 'Ana Sofia Rangel Pinto'], ['00600', 'Mario Alberto Saenz Lugo']])
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: c, nombre: nom, empresa: 'Montajes del Golfo' });
let r = await subirFoto('00287', `${ayer} 10:00:00`);
const fotoReal = r.id;
ok(r.status === 'success' && !r.omitida, 'ayer (real): la fotografía de 287');
r = await subirFoto('00600', `${ayer} 11:00:00`);
const fotoMover = r.id;
r = await subirFoto('00412', `${hoy} 09:00:00`);
const fotoPrueba1 = r.id;
r = await subirFoto('00555', `${hoy} 19:00:00`);
const fotoPrueba2 = r.id;
ok(fotoPrueba1 > 0 && fotoPrueba2 > 0, 'hoy (pruebas): las fotografías de 412 y 555');
reg('of-reg-0001', 'entrada', `${ayer} 10:00:00`, '00287');
reg('of-reg-0002', 'entrada', `${hoy} 09:00:00`, '00412');
reg('of-reg-0003', 'salida', `${hoy} 12:00:00`, '00412');
reg('of-reg-0004', 'entrada', `${hoy} 19:00:00`, '00555');
// Un permiso y un veto que se dieron hoy (no se omiten: sólo se avisan en la revisión)
sql(`INSERT INTO personal_permisos (uid,clave,tipos,detalle,creado,actualizado,usuario,usuario_nombre,activo,origen)
     VALUES ('of-perm-001','555','HERRAMIENTA','Pulidora','${hoy} 11:00:00','${hoy} 11:00:00','admin','ADMIN',1,'admin')`);
r = await post('VETO_AGREGAR', 'tok-admin', { codigo: '00316', motivo: 'Prueba del veto' });
ok(r.status === 'success', 'un veto de hoy (prueba)');

let t = await lista();
ok(t.fotos['287'] === fotoReal && t.fotos['412'] === fotoPrueba1 && t.fotos['555'] === fotoPrueba2, 'antes: la tableta tiene las fotos de 287, 412 y 555');
const fv = t.r.fotos_v, desde = Math.max(...Object.values(t.fotos));
ok(await entradasHoy() === 2, 'antes: el tablero cuenta las 2 entradas de hoy');
r = await get('ACCESOS_COPIA', 'tok-punto1', { desde_cap: `${ayer} 08:00:00` });
ok(r.status === 'success' && r.filas.length === 4 && Array.isArray(r.omitidos) && !r.omitidos.length,
   'antes: la copia de la tableta trae lo de ayer y lo de hoy (4) y ningún periodo omitido');

// ── La revisión ──
r = await post('OMITIR', 'tok-admin', { fecha: hoy });
ok(r.status === 'success' && r.hasta === `${hoy} 20:00:00` && r.hasta_ahora && !r.en_curso, 'hoy sin el turno de noche: sólo hasta ahora (' + r.hasta + ')');
r = await post('OMITIR', 'tok-admin', { fecha: hoy, desde: '08:00', hasta: '10:00', noche: true });
ok(r.status === 'error' && /día completo/.test(r.message), 'el turno de noche no va con «unas horas»: ' + r.message);
r = await post('OMITIR', 'tok-admin', { fecha: hoy, noche: true });
ok(r.status === 'success' && r.revision && r.desde === `${hoy} 00:00:00` && r.hasta === `${manana} 05:29:59` && r.noche && r.en_curso,
   `con el turno de noche: de ${r.desde} a ${r.hasta} (sigue omitiendo después de ahora)`);
ok(r.entradas === 2 && r.salidas === 1 && r.fotos === 2, `cuenta los registros y las 2 fotografías de hoy (${r.entradas}/${r.salidas}/${r.fotos})`);
ok(r.permisos === 1 && r.vetos === 1, `y avisa el permiso y el veto que se dieron hoy (${r.permisos}/${r.vetos}), que no se omiten`);
ok(sql('SELECT COUNT(*) FROM accesos_omitidos') === '0', 'la revisión no omite nada');
r = await post('OMITIR', 'tok-admin', { fecha: ayer, noche: true });
ok(r.status === 'success' && r.hasta === `${hoy} 05:29:59` && r.fotos === 2 && !r.en_curso, 'ayer con su noche: hasta las 05:29:59 de hoy (fotos de ayer: ' + r.fotos + ')');

// ── Omitir hoy con su turno de noche ──
r = await post('OMITIR', 'tok-admin', { fecha: hoy, noche: true, motivo: 'Pruebas del piloto', aplicar: true });
ok(r.status === 'success' && /2 fotografías de personas/.test(r.message) && /tampoco contará/.test(r.message), 'Listo: ' + r.message);
ok(await entradasHoy() === 0, 'el tablero de hoy ya no cuenta las pruebas');
// La copia de cada tableta: sin lo de hoy, y con el periodo omitido para que la tableta deje de enseñar lo que ella misma registre en él
r = await get('ACCESOS_COPIA', 'tok-punto1', { desde_cap: `${ayer} 08:00:00` });
ok(r.filas.length === 1 && r.filas[0][4] === '00287' && JSON.stringify(r.omitidos) === JSON.stringify([[`${hoy} 00:00:00`, `${manana} 05:29:59`]]),
   'la copia de la tableta: sólo lo de ayer, con el periodo omitido ' + JSON.stringify(r.omitidos));

// Las tabletas: la lista cambia y llega completa, sin las fotos de hoy
t = await lista({ fotos_v: fv, fotos_desde: desde });
ok(Array.isArray(t.r.fotos) && t.fotos['287'] === fotoReal && !t.fotos['412'] && !t.fotos['555'],
   'la tableta recibe la lista completa sin las fotos de hoy (sólo 287 y 600): ' + JSON.stringify(t.r.fotos));
const fv2 = t.r.fotos_v;
// «Buscar persona» y la descarga
r = await get('ACCESOS_PERSONA', 'tok-punto1', { id: '412' });
ok(r.ficha && r.ficha.foto === null, '«Buscar persona» de 412: sin fotografía (se le volverá a tomar)');
r = await get('ACCESOS_PERSONA', 'tok-punto1', { id: '287' });
ok(r.ficha && r.ficha.foto && r.ficha.foto.id === fotoReal, '…y 287 conserva la suya (de ayer)');
let d = await fetch(`${D}?tipo=persona_foto&id=${fotoPrueba1}&m=1&token=tok-punto1`, { headers: H() });
ok(d.status === 404 || d.status === 403, 'la foto omitida ya no se descarga (' + d.status + ')');
d = await fetch(`${D}?tipo=persona_foto&id=${fotoReal}&m=1&token=tok-punto1`, { headers: H() });
ok(d.status === 200, 'la de ayer sí');
ok(sql(`SELECT COUNT(*) FROM personal_fotos WHERE vigente = 1`) === '4', 'no se borró nada: siguen las 4 fotos en el servidor');

// Esta noche (dentro del periodo): lo que se registre no cuenta y una foto nueva llega «omitida»
AHORA = `${hoy} 22:05:00`;
reg('of-reg-0005', 'entrada', `${hoy} 22:00:00`, '00412');
ok(await entradasHoy() === 0, 'una entrada de esta noche (22:00) tampoco cuenta');
r = await subirFoto('00555', `${hoy} 22:00:00`);
ok(r.status === 'success' && r.omitida && !r.ya_tenia, 'una foto que se toma esta noche se guarda pero llega «omitida»: ' + r.message);
const fotoNoche = r.id;
ok(sql(`SELECT CONCAT_WS('|', vigente IS NULL, quitada_por) FROM personal_fotos WHERE id = ${fotoPrueba2}`) === '1|DÍA OMITIDO: SE TOMÓ OTRA',
   'la omitida de la tarde deja su lugar a la nueva (queda en el historial)');
t = await lista({ fotos_v: fv2, fotos_desde: fotoMover });
ok(t.r.fotos_sin_cambios, 'la tableta no recibe nada nuevo (la de esta noche tampoco cuenta)');

// Mañana a las 06:15: la caseta le toma otra a 412 y ésa sí cuenta
AHORA = `${manana} 06:15:00`;
reg('of-reg-0006', 'entrada', `${manana} 06:10:00`, '00412');
r = await get('TABLERO', 'tok-cliente', { desde: manana, hasta: manana });
ok(r.kpis.entradas === 1, 'mañana desde las 05:30 todo cuenta: 1 entrada');
r = await subirFoto('00412', `${manana} 06:10:00`);
ok(r.status === 'success' && !r.omitida && !r.ya_tenia, 'mañana la caseta le toma otra a 412 y se guarda (no «ya tenía»): ' + r.message);
const fotoNueva = r.id;
t = await lista({ fotos_v: fv2, fotos_desde: fotoMover });
ok(t.fotos['412'] === fotoNueva && !t.r.fotos, 'la tableta recibe sólo la nueva de 412 (fotos_nuevas): ' + JSON.stringify(t.r.fotos_nuevas));
ok(sql(`SELECT CONCAT_WS('|', vigente IS NULL, quitada_por) FROM personal_fotos WHERE id = ${fotoPrueba1}`) === '1|DÍA OMITIDO: SE TOMÓ OTRA',
   'la de prueba de 412 queda en el historial');

// La lista de días omitidos
r = await get('OMITIDOS_LISTAR', 'tok-admin');
const o = r.omitidos[0], diaHoy = r.dias.find(x => x.fecha === hoy);
ok(r.omitidos.length === 1 && o.noche && !o.dia_completo && o.hasta === `${manana} 05:29:59` && o.motivo === 'Pruebas del piloto', '«Omitidos ahora»: hoy con su turno de noche');
ok(!o.en_curso, '…a las 06:15 de mañana ya terminó (en_curso: false)');
ok(r.con_fotos === true && diaHoy && diaHoy.fotos === 1 && diaHoy.fotos_omitidas === 1, 'los días dicen sus fotografías (hoy: ' + JSON.stringify(diaHoy && [diaHoy.fotos, diaHoy.fotos_omitidas]) + ')');

// Cambiar el ID de una persona (su foto, válida, va con ella) a un ID que tenía una foto de prueba: la válida toma su lugar
sql(`INSERT INTO personal_fotos (uid,clave,codigo,foto,foto_mini,tomada,recibido,usuario,usuario_nombre,vigente)
     VALUES ('of-mover-0001','601','00601','x.jpg','','${hoy} 15:00:00',NOW(),'punto1','CASETA PUNTO 1',1)`);
const filaPer = sql(`SELECT id FROM personal WHERE clave = '600'`);
r = await post('PADRON_GUARDAR', 'tok-admin', { id: +filaPer, codigo: '00601', nombre: 'Mario Alberto Saenz Lugo', empresa: 'Montajes del Golfo' });
ok(r.status === 'success' && /cambió de 00600 a 00601/.test(r.message), 'cambiar el ID: ' + r.message);
ok(sql(`SELECT COUNT(*) FROM personal_fotos WHERE clave = '601' AND vigente = 1 AND tomada = '${ayer} 11:00:00'`) === '1'
   && sql(`SELECT quitada_por FROM personal_fotos WHERE uid = 'of-mover-0001'`) === 'DÍA OMITIDO: SE TOMÓ OTRA',
   'su foto válida (de ayer) se va con ella y la de prueba que tenía el ID nuevo queda en el historial');

// ── Volver a contar ──
r = await post('OMITIDO_QUITAR', 'tok-admin', { id: o.id });
ok(r.status === 'success' && /fotografía de la persona que se tomó en ese periodo se vuelve a enseñar/.test(r.message), 'Volver a contar: ' + r.message);
t = await lista();
ok(t.fotos['555'] === fotoNoche && t.fotos['412'] === fotoNueva && t.fotos['287'] === fotoReal,
   'vuelve a enseñarse la de 555 (la última que se le tomó); a 412 se le queda la nueva');
r = await get('ACCESOS_COPIA', 'tok-punto1', { desde_cap: `${hoy} 06:00:00` });
ok(Array.isArray(r.omitidos) && !r.omitidos.length && r.filas.some(f => f[1] === 'of-reg-0004'),
   'al volver a contar, la copia vuelve a traer lo de hoy y ya no trae el periodo omitido');

// ── ATC (sin la ficha de la persona): no cuenta fotos ──
reg('of-atc-0001', 'entrada', `${manana} 06:00:00`, '00287', 'ca_prueba');
AHORA = `${manana} 07:00:00`;
r = await post('OMITIR', 'tok-admin', { fecha: manana, noche: true }, AT);
ok(r.status === 'error' && /planta ATC/.test(r.message), 'ATC (otro sistema): no tiene «Todo el día y su turno de noche»: ' + r.message);
r = await post('OMITIR', 'tok-admin', { fecha: manana }, AT);
ok(r.status === 'success' && r.fotos === undefined && r.permisos === undefined && r.hasta === `${manana} 07:00:00` && r.hasta_ahora,
   'ATC: como siempre, el día de hoy hasta ahora y sin contar fotografías');
r = await post('OMITIR', 'tok-admin', { fecha: manana, aplicar: true }, AT);
r = await get('ACCESOS_COPIA', 'tok-punto1', {}, AT);
ok(r.status === 'success' && !('omitidos' in r), 'ATC: con un día omitido, su copia sigue igual (no manda los periodos omitidos)');
r = await get('OMITIDOS_LISTAR', 'tok-admin', {}, AT);
ok(r.con_fotos === false && r.turno_noche === false, 'ATC: la pantalla no habla de fotografías ni del turno de noche');
r = await get('OMITIDOS_LISTAR', 'tok-admin');
ok(r.turno_noche === true, 'CDU sí tiene el turno de noche (regla omitirTurnoNoche)');

console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO BIEN');
process.exit(fallas ? 1 : 0);
