// API de la ficha de cada persona (api/Personas.php): su FOTOGRAFÍA (se toma la primera vez y se sube UNA vez), los VETOS
// (Administración y la planta le niegan el acceso) y lo que viaja a cada teléfono en la consulta de cada minuto (quién tiene
// foto, los vetos vigentes y las incidencias del último año, sólo lo que le falta). Personas inventadas. El servidor «a las
// 10:00» de hoy (X-Prueba-Ahora). Contra la planta CDU (tests/referencia/plantas.sh). Al final, que sus reglas (api/plantas/cdu.json)
// traen la ficha de la persona (tarjeta.fichaPersona) y la base local (tarjeta.baseLocal: «Preparando este equipo» al iniciar sesión).
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const A = 'http://localhost:8796/controlaccesos-cdu/api/index.php', D = 'http://localhost:8796/controlaccesos-cdu/descargar.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_cdu -e "${q}"`).toString().trim();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const dia = n => new Date(new Date(hoy + 'T12:00:00Z').getTime() + n * 86400e3).toISOString().slice(0, 10);
const AHORA = `${hoy} 10:00:00`;
const get = async (accion, tok, q = {}) => {
  const r = await fetch(A + '?' + new URLSearchParams({ ...q, action: accion }), { headers: { 'X-Prueba-Ahora': AHORA, Authorization: 'Bearer ' + tok } });
  return Object.assign(await r.json(), { http: r.status });
};
const post = async (accion, tok, payload = {}) => {
  const r = await fetch(A, { method: 'POST', headers: { 'X-Prueba-Ahora': AHORA, 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
                             body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json(), { http: r.status });
};
// Una foto JPEG inventada (un cuadro de color), como la que manda la cola del teléfono
const JPG = Buffer.from(execSync(`php -r '$i=imagecreatetruecolor(240,320); imagefill($i,0,0,imagecolorallocate($i,90,120,160)); imagefilledellipse($i,120,140,120,160,imagecolorallocate($i,230,190,160)); ob_start(); imagejpeg($i,null,85); echo base64_encode(ob_get_clean());'`).toString(), 'base64');
const subirFoto = async (campos, tok) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.append(k, v);
  fd.append('action', 'PERSONA_FOTO');
  fd.append('foto', new Blob([JPG], { type: 'image/jpeg' }), 'foto.jpg');
  const h = { 'X-Prueba-Ahora': AHORA };
  if (tok) h.Authorization = 'Bearer ' + tok;
  const r = await fetch(A, { method: 'POST', headers: h, body: fd });
  return Object.assign(await r.json(), { http: r.status });
};
const llave = u => 'L' + createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);
let n = 0;
const uid = p => `${p}-${String(++n).padStart(10, '0')}`;
const minuto = (tok, q) => get('ACCESOS_ALERTAS_16H', tok, q);

// La base del personal (inventada)
await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'Ramiro Esteban Villarreal Duarte', empresa: 'Montajes del Golfo' });
await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00412', nombre: 'Lucia Fernanda Ochoa Mireles', empresa: 'Servicios del Bajio' });
await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00555', nombre: 'Pedro Vega Cruz', empresa: 'Montajes del Golfo' });

// ── 1) La fotografía: la toma la caseta (por la cola, también con la llave de subida), una sola vez ──
let r = await subirFoto({ uid: uid('fp'), codigo: '287', capturado: `${hoy} 06:10:00` }, 'tok-punto1');
ok(r.status === 'success' && r.id > 0 && !r.ya_tenia, 'la caseta sube la fotografía de una persona de la base (' + (r.message || '') + ')');
const foto1 = r.id;
ok(sql("SELECT CONCAT_WS('|', clave, codigo, vigente, usuario, tomada) FROM personal_fotos") === `287|00287|1|punto1|${hoy} 06:10:00`,
   'se guarda con la llave de la base (287), el ID como viene en la base, quién la tomó y a qué hora');
r = await subirFoto({ uid: 'fp-' + String(n).padStart(10, '0'), codigo: '00287' }, 'tok-punto1');
ok(r.status === 'success' && r.duplicado && r.id === foto1, 'el mismo envío dos veces (la cola reintenta) no la duplica');
r = await subirFoto({ uid: uid('fp'), codigo: '00287' }, 'tok-punto2');
ok(r.status === 'success' && r.ya_tenia && r.id === foto1 && sql("SELECT COUNT(*) FROM personal_fotos") === '1',
   'otra tableta que también se la tomó: se queda la primera («ya tenía fotografía») y el teléfono la saca de su cola');
r = await subirFoto({ uid: uid('fp'), codigo: '09999' }, 'tok-punto1');
ok(r.status === 'error' && r.codigo === 'NO_BASE', 'de un ID que no está en la base no se guarda ninguna fotografía (' + r.message + ')');
r = await subirFoto({ uid: uid('fp'), codigo: '00412', llave_envio: llave('punto2') }, '');
ok(r.status === 'success' && sql("SELECT usuario FROM personal_fotos WHERE clave='412'") === 'punto2',
   'lo que quedó en la cola de un teléfono sube con la llave de quien la tomó (aunque su sesión ya no esté)');
r = await subirFoto({ uid: uid('fp'), codigo: '00555' }, 'tok-cliente');
ok(r.http === 403, 'el cliente no toma fotografías');

// Se ve sólo con sesión de la caseta, Administración o la planta (el cliente no)
let d = await fetch(`${D}?tipo=persona_foto&id=${foto1}&m=1&token=tok-punto1`);
ok(d.status === 200 && /image\/jpeg/.test(d.headers.get('content-type') || ''), 'la caseta ve la fotografía (miniatura, image/jpeg)');
d = await fetch(`${D}?tipo=persona_foto&id=${foto1}&token=tok-cliente`);
ok(d.status === 403 || d.status === 404, 'el cliente no la ve (' + d.status + ')');

// ── 2) Cada teléfono sabe quién tiene foto: sólo lo que le falta ──
r = await minuto('tok-punto1', { fotos_v: '', vetos_v: '', incp_v: '' });
const conFoto = Object.fromEntries(r.fotos || []);
ok(conFoto['287'] === foto1 && conFoto['412'] > 0 && Object.keys(conFoto).length === 2, 'la primera vez llega quién tiene foto: [clave, id] (287 y 412)');
const fv = r.fotos_v;
r = await minuto('tok-punto1', { fotos_v: fv, fotos_desde: Math.max(...Object.values(conFoto)) });
ok(r.fotos_sin_cambios && !r.fotos, 'sin cambios: sólo «sin cambios»');
r = await subirFoto({ uid: uid('fp'), codigo: '00555' }, 'tok-punto1');
const foto3 = r.id;
r = await minuto('tok-punto1', { fotos_v: fv, fotos_desde: Math.max(...Object.values(conFoto)) });
ok(r.fotos_nuevas && r.fotos_nuevas.length === 1 && r.fotos_nuevas[0][0] === '555' && r.fotos_nuevas[0][1] === foto3 && !r.fotos, 'una foto nueva: sólo ésa');
const fv2 = r.fotos_v;

// Administración (o la planta) quita una foto mal tomada: se vuelve a pedir
// (el guardia también la quita desde «Buscar persona»: guardia_foto_pantalla_test.js; el cliente no)
r = await post('PERSONA_FOTO_QUITAR', 'tok-cliente', { id: foto1 });
ok(r.http === 403 || r.status === 'error', 'el cliente no quita fotografías');
r = await post('PERSONA_FOTO_QUITAR', 'tok-planta', { id: foto1 });
ok(r.status === 'success' && sql(`SELECT vigente IS NULL FROM personal_fotos WHERE id=${foto1}`) === '1', 'la planta la quita (queda en el historial, sin vigencia)');
r = await minuto('tok-punto1', { fotos_v: fv2, fotos_desde: foto3 });
ok(Array.isArray(r.fotos) && !r.fotos.some(x => x[0] === '287'), 'al quitar una, el teléfono recibe la lista completa sin ella (se le pedirá otra)');
d = await fetch(`${D}?tipo=persona_foto&id=${foto1}&m=1&token=tok-punto1`);
ok(d.status === 404, 'la quitada ya no se descarga');
r = await subirFoto({ uid: uid('fp'), codigo: '00287' }, 'tok-punto2');
ok(r.status === 'success' && !r.ya_tenia && r.id !== foto1, 'la siguiente vez se le toma otra');

// ── 3) Vetos: Administración, la planta y el guardia le niegan el acceso ──
// El guardia también veta (pedido del usuario: «El guardia también debe poder vetar a una persona en esa misma pantalla de búsqueda»)
// y quita el veto que él puso (para corregir un error)
r = await post('VETO_AGREGAR', 'tok-punto1', { codigo: '00287', motivo: 'Prueba del guardia' });
ok(r.status === 'success' && /quedó vetado/.test(r.message), 'el guardia veta a una persona: ' + r.message);
const vetoG = r.id;
ok(sql(`SELECT usuario FROM personal_vetos WHERE id=${vetoG}`) === 'punto1', '…queda a nombre de su cuenta');
r = await get('ACCESOS_PERSONA', 'tok-punto1', { id: '287' });
ok(r.ficha && r.ficha.puede_vetar && r.ficha.veto && r.ficha.veto.id === vetoG && r.ficha.veto.puede_quitar === true, '«Buscar persona»: el guardia puede quitar el veto que él puso');
r = await get('ACCESOS_PERSONA', 'tok-punto2', { id: '287' });
ok(r.ficha && r.ficha.puede_vetar && r.ficha.veto && r.ficha.veto.puede_quitar === false, '…otro guardia, no');
r = await post('VETO_QUITAR', 'tok-punto2', { id: vetoG });
ok(r.status === 'error' && /lo puso/.test(r.message), 'otro guardia no lo quita: ' + r.message);
r = await post('VETO_QUITAR', 'tok-punto1', { id: vetoG, motivo: 'Me equivoqué' });
ok(r.status === 'success' && sql(`SELECT CONCAT_WS('|', vigente IS NULL, quitado_motivo) FROM personal_vetos WHERE id=${vetoG}`) === '1|Me equivoqué', 'el guardia quita el veto que él puso (queda en el historial)');
r = await post('VETO_AGREGAR', 'tok-cliente', { codigo: '00287', motivo: 'Agresión a un guardia' });
ok(r.http === 403 || r.status === 'error', 'el cliente no veta');
r = await post('VETO_AGREGAR', 'tok-planta', { codigo: '00287', motivo: '' });
ok(r.status === 'error' && /motivo/i.test(r.message), 'sin motivo no se veta (lo verá la caseta)');
r = await post('VETO_AGREGAR', 'tok-planta', { codigo: '00287', motivo: 'Agresión', hasta: dia(-1) });
ok(r.status === 'error' && /ya pasó/.test(r.message), 'una fecha «hasta» que ya pasó no vale');
r = await post('VETO_AGREGAR', 'tok-planta', { codigo: '287', motivo: '  Agresión   a un guardia ' });
ok(r.status === 'success' && /quedó vetado/.test(r.message), 'la planta veta a una persona: ' + r.message);
const veto1 = r.id;
r = await post('VETO_AGREGAR', 'tok-admin', { codigo: '00287', motivo: 'Otra vez' });
ok(r.status === 'error' && /ya está vetada/.test(r.message), 'una persona tiene un solo veto vigente');
r = await minuto('tok-punto1', { vetos_v: '' });
ok(r.vetos && r.vetos.length === 1 && r.vetos[0].codigo === '00287' && r.vetos[0].motivo === 'Agresión a un guardia' && r.vetos[0].por && !r.vetos[0].hasta,
   'cada teléfono recibe los vetos vigentes: ID, motivo, quién y desde cuándo');
const vv = r.vetos_v;
r = await minuto('tok-punto1', { vetos_v: vv });
ok(r.vetos_sin_cambios && !r.vetos, 'sin cambios: sólo «sin cambios»');
// Una entrada de alguien vetado sólo llega de un teléfono que no tenía el veto (sin señal): se registra y se avisa
r = await post('ACCESO_REGISTRAR', 'tok-punto1', { uid: uid('r'), tipo: 'entrada', capturado: `${hoy} 09:00:00`, lugar: 'ACCESO', codigo: '00287', origen: 'tarjeta' });
ok(r.status === 'success' && r.vetado === 'Agresión a un guardia', 'una entrada de alguien vetado que llega de un teléfono sin el veto: se registra y la respuesta lo dice');
r = await post('ACCESO_REGISTRAR', 'tok-punto1', { uid: uid('r'), tipo: 'salida', capturado: `${hoy} 09:05:00`, lugar: 'ACCESO', codigo: '00287', origen: 'tarjeta' });
ok(r.status === 'success' && !r.vetado, 'su salida se registra como siempre');
// El intento de entrar estando vetado queda como incidencia (la anota la caseta sola)
r = await post('ACCESO_INCIDENCIA', 'tok-punto1', { uid: uid('i'), incidencia: 'VETADO', detalle: 'Veto: Agresión a un guardia', capturado: `${hoy} 09:10:00`, lugar: 'ACCESO', codigo: '00287', origen: 'tarjeta' });
ok(r.status === 'success' && /Intentó entrar estando vetado/.test(r.message), 'el intento de entrar estando vetado se anota como incidencia');
// Buscar persona: su foto y su veto
r = await get('ACCESOS_PERSONA', 'tok-punto1', { id: '287' });
ok(r.ficha && r.ficha.foto && r.ficha.foto.id > 0 && r.ficha.veto && r.ficha.veto.id === veto1 && r.ficha.veto.vigente && r.ficha.puede_vetar && r.ficha.veto.puede_quitar === false,
   '«Buscar persona» dice su fotografía y su veto (el guardia puede vetar, pero no quitar el que puso la planta)');
r = await get('ACCESOS_PERSONA', 'tok-planta', { id: '00287' });
ok(r.ficha && r.ficha.puede_vetar && r.ficha.puede_quitar_foto && r.ficha.vetos.length === 2 && r.ficha.vetos.filter(x => x.vigente).length === 1, '…la planta también (y ve el historial de vetos: el que quitó el guardia y el vigente)');
r = await get('VETOS_LISTAR', 'tok-planta');
ok(r.status === 'success' && r.vetos.length === 2 && r.vetos.every(x => /RAMIRO/i.test(x.nombre)) && r.vetos.filter(x => x.vigente).length === 1, 'la lista de vetos (el vigente y el que quitó el guardia), con el nombre de la base');
r = await get('VETOS_LISTAR', 'tok-punto1');
ok(r.http === 403, '…sólo para Administración y la planta');
// Quitar el veto
r = await post('VETO_QUITAR', 'tok-punto1', { id: veto1 });
ok(r.status === 'error' && /lo puso/.test(r.message) && sql(`SELECT vigente FROM personal_vetos WHERE id=${veto1}`) === '1', 'el guardia no quita el veto que puso la planta: ' + r.message);
r = await post('VETO_QUITAR', 'tok-admin', { id: veto1, motivo: 'Se aclaró' });
ok(r.status === 'success' && sql(`SELECT CONCAT_WS('|', vigente IS NULL, quitado_motivo) FROM personal_vetos WHERE id=${veto1}`) === '1|Se aclaró', 'Administración quita el veto (queda en el historial con el motivo)');
r = await minuto('tok-punto1', { vetos_v: vv });
ok(Array.isArray(r.vetos) && r.vetos.length === 0, 'los teléfonos lo saben en la siguiente consulta');
// Un veto con fecha de fin: al pasar la fecha deja de estar vigente solo
r = await post('VETO_AGREGAR', 'tok-planta', { codigo: '00555', motivo: 'Suspensión de una semana', hasta: dia(7) });
ok(r.status === 'success' && /hasta el/.test(r.message), 'un veto con fecha de fin: ' + r.message);
sql(`UPDATE personal_vetos SET hasta='${dia(-1)}' WHERE id=${r.id}`);
r = await minuto('tok-punto1', { vetos_v: '' });
ok(Array.isArray(r.vetos) && r.vetos.length === 0 && sql("SELECT quitado_por FROM personal_vetos WHERE clave='555'") === 'Venció', 'pasada su fecha, deja de estar vigente solo («Venció»)');
r = await post('VETO_AGREGAR', 'tok-planta', { codigo: '00555', motivo: 'Otra vez' });
ok(r.status === 'success', '…y se le puede volver a vetar');

// ── 3b) Modificar un veto (pedido del 30/12/2026): «yo le puse 2 o 3 años… me arrepentí y solo le voy a poner unos días… y que ya después solito el sistema los libere» ──
sql(`UPDATE personal_vetos SET hasta='${dia(900)}' WHERE id=${r.id}`); const vetoE = r.id, veto = () => sql(`SELECT CONCAT_WS('|', COALESCE(hasta, '-'), motivo, COALESCE(vigente, 0)) FROM personal_vetos WHERE id=${vetoE}`), dmy = f => f.split('-').reverse().join('/');
r = await minuto('tok-punto1', { vetos_v: '' }); const ve1 = r.vetos_v; ok(r.vetos[0].hasta === dia(900) && r.vetos[0].cambio === null, 'un veto de más de dos años');
r = await post('VETO_EDITAR', 'tok-cliente', { id: vetoE, hasta: dia(2) }); ok(r.status !== 'success' && veto().startsWith(dia(900)), 'el cliente no lo modifica');
r = await post('VETO_EDITAR', 'tok-punto1', { id: vetoE, hasta: dia(2) }); ok(r.status === 'error' && /lo puso/.test(r.message) && veto().startsWith(dia(900)), 'el guardia no modifica el que puso la planta: ' + r.message);
r = await post('VETO_EDITAR', 'tok-planta', { id: vetoE, hasta: dia(-1) }); ok(r.status === 'error' && /ya pasó\. Para que entre desde hoy, quita el veto/.test(r.message) && veto().startsWith(dia(900)), 'una fecha que ya pasó no se acepta: ' + r.message);
for (const x of ['2027-02-31', '31/12/2027', 'mañana']) { r = await post('VETO_EDITAR', 'tok-planta', { id: vetoE, hasta: x }); if (r.status !== 'error') ok(false, 'fecha mala aceptada: ' + x); }
r = await post('VETO_EDITAR', 'tok-planta', { id: vetoE }); ok(r.status === 'error' && veto().startsWith(dia(900)), 'sin decir la fecha no se le quita');
r = await get('VETO_EDITAR', 'tok-planta', { id: vetoE, hasta: dia(1) }); ok(r.status !== 'success' && veto().startsWith(dia(900)), 'un enlace no lo cambia (sólo por POST)');
r = await post('VETO_EDITAR', 'tok-planta', { id: vetoE, hasta: dia(1) }); ok(r.status === 'success' && r.message.includes('no puede entrar hasta el ' + dmy(dia(1)) + '. El ' + dmy(dia(2)) + ' ya entra') && veto() === dia(1) + '|Otra vez|1', 'de años a dos días: «' + r.message + '»');
ok(sql(`SELECT CONCAT_WS('|', antes_hasta, antes_motivo, usuario) FROM personal_vetos_cambios WHERE veto_id=${vetoE}`) === dia(900) + '|Otra vez|planta', 'queda lo que decía antes y quién lo cambió');
r = await minuto('tok-punto1', { vetos_v: ve1 }); ok(Array.isArray(r.vetos) && r.vetos[0].hasta === dia(1) && r.vetos[0].cambio.antes === dia(900), 'las tabletas reciben la fecha nueva en la siguiente consulta (la versión cambia)'); const ve2 = r.vetos_v;
r = await minuto('tok-punto1', { vetos_v: ve2 }); ok(r.vetos_sin_cambios === true, '…y ya con ella, sólo «sin cambios»');
r = await post('VETO_EDITAR', 'tok-planta', { id: vetoE, hasta: dia(1), motivo: 'Otra vez' }); ok(r.status === 'success' && /ya estaba así/.test(r.message) && sql(`SELECT COUNT(*) FROM personal_vetos_cambios WHERE veto_id=${vetoE}`) === '1', 'guardar sin cambiar nada no deja otro renglón');
r = await post('VETO_EDITAR', 'tok-admin', { id: vetoE, hasta: '', motivo: 'Agresión' }); ok(r.status === 'success' && veto() === '-|Agresión|1', 'también se puede dejar sin fecha y cambiar el motivo: «' + r.message + '»');
await post('VETO_EDITAR', 'tok-admin', { id: vetoE, hasta: dia(1) });
// El último día todavía no entra; al siguiente, solo
const ese = async (accion, q, cuando) => (await fetch(A + '?' + new URLSearchParams({ ...q, action: accion }), { headers: { 'X-Prueba-Ahora': cuando, Authorization: 'Bearer tok-punto1' } })).json();
let l = await ese('PERSONA_EN_LINEA', { id: '00555' }, `${dia(1)} 23:50:00`); ok(l.veto && l.veto.hasta === dia(1), 'el último día, a las 23:50, todavía no entra');
l = await ese('PERSONA_EN_LINEA', { id: '00555' }, `${dia(2)} 00:05:00`); ok(l.status === 'success' && 'foto' in l && l.veto === null, 'al día siguiente ya entra, sin que nadie haga nada');
l = await ese('ACCESOS_ALERTAS_16H', { vetos_v: '' }, `${dia(2)} 06:00:00`); ok(Array.isArray(l.vetos) && !l.vetos.some(x => x.id === vetoE) && sql(`SELECT quitado_por FROM personal_vetos WHERE id=${vetoE}`) === 'Venció', '…y las tabletas dejan de tenerlo');
r = await post('VETO_EDITAR', 'tok-planta', { id: vetoE, hasta: dia(5) }); ok(r.status === 'error' && /ya no está vigente/.test(r.message), 'uno que ya se levantó no se revive: ' + r.message);
// El guardia, el suyo
r = await post('VETO_AGREGAR', 'tok-punto1', { codigo: '00555', motivo: 'Prueba del guardia' }); const vg = r.id; r = await post('VETO_EDITAR', 'tok-punto1', { id: vg, hasta: dia(1) }); ok(r.status === 'success' && sql(`SELECT hasta FROM personal_vetos WHERE id=${vg}`) === dia(1), 'el guardia sí modifica el que él puso');
r = await get('ACCESOS_PERSONA', 'tok-planta', { id: '00555' }); ok(r.ficha.veto.id === vg && r.ficha.veto.cambio && r.ficha.veto.cambio.antes === '', 'en la persona se ve que se modificó y cómo estaba');

// ── 4) Las incidencias de cada persona: los teléfonos las tienen (se ven en cada lectura) ──
r = await post('ACCESO_INCIDENCIA', 'tok-punto2', { uid: uid('i'), incidencia: 'ALCOHOLIMETRO', detalle: 'Prueba positiva', capturado: `${hoy} 07:00:00`, lugar: 'ACCESO', codigo: '00412', origen: 'tarjeta' });
ok(r.status === 'success', 'una incidencia de otra persona');
await post('ACCESO_INCIDENCIA', 'tok-punto2', { uid: uid('i'), incidencia: 'OTRO', detalle: 'Sin credencial', capturado: `${hoy} 07:05:00`, lugar: 'ACCESO', persona: 'Visitante sin credencial', origen: 'manual' });
r = await minuto('tok-punto1', { incp_v: '' });
const inc = r.incp || [];
ok(inc.length === 2 && inc.every(x => x.codigo) && inc.some(x => x.codigo === '00412' && x.tipo === 'ALCOHOLIMETRO' && x.detalle === 'Prueba positiva' && x.por) && inc.some(x => x.tipo === 'VETADO'),
   'llegan las incidencias con ID (no las de quien no traía credencial): tipo, detalle, cuándo y quién');
const iv = r.incp_v, idesde = Math.max(...inc.map(x => x.id));
r = await minuto('tok-punto1', { incp_v: iv, incp_desde: idesde });
ok(r.incp_sin_cambios, 'sin cambios: sólo «sin cambios»');
r = await post('ACCESO_INCIDENCIA', 'tok-punto2', { uid: uid('i'), incidencia: 'CONDUCTA', capturado: `${hoy} 08:00:00`, lugar: 'ACCESO', codigo: '00555', origen: 'tarjeta' });
const inc3 = r.id;
r = await minuto('tok-punto1', { incp_v: iv, incp_desde: idesde });
ok(r.incp_nuevas && r.incp_nuevas.length === 1 && r.incp_nuevas[0].codigo === '00555' && !r.incp, 'una nueva: sólo ésa');
const iv2 = r.incp_v;
r = await post('INCIDENCIA_ELIMINAR', 'tok-punto2', { id: inc3 });
ok(r.status === 'success', 'quien la anotó la quita (anotada por error)');
r = await minuto('tok-punto1', { incp_v: iv2, incp_desde: inc3 });
ok(Array.isArray(r.incp) && !r.incp.some(x => x.id === inc3), 'al quitar una, el teléfono recibe la lista completa sin ella');
// Una página anterior (no pregunta por las fichas) no recibe nada de esto
r = await minuto('tok-punto1', {});
ok(r.status === 'success' && !('fotos' in r) && !('vetos' in r) && !('incp' in r), 'una página anterior (sin fotos_v, vetos_v, incp_v) no recibe nada de esto');

// ── 5) Las reglas de la planta: la ficha de la persona y la base local ──
r = await get('ACCESOS_TARJETA_REGLAS', 'tok-punto1');
ok(r.status === 'success' && r.reglas.fichaPersona === true && r.reglas.baseLocal === true, 'CDU: las suyas sí (fichaPersona y baseLocal)');
// El inicio de sesión dice que la planta baja la base local («Preparando este equipo»)
r = await (await fetch(A, { method: 'POST', headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ action: 'LOGIN', payload: { usuario: 'punto2', password: 'prueba-local' } }) })).json();
ok(r.status === 'success' && r.base_local === true, 'CDU: al iniciar sesión sí (base_local: true)');

console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTODO BIEN');
process.exit(fallas ? 1 : 0);
