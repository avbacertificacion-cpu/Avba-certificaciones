// Copia automática de la base del personal desde Drive (api/Drive.php). Lo que hace el script de Google cada hora se simula
// con fetch (DRIVE_COPIA sin sesión, con la clave): la clave (sólo Administración AVBA, se ve una vez, se guarda su huella, la
// anterior deja de servir), la revisión sin cambios, la primera carga (base vacía: se revisa a mano con «Revisar y cargar»),
// la carga sola de lo seguro (personas nuevas y cambios de empresa o cargo) y lo que queda por revisar (un ID que ahora trae a otra
// persona, un ID que no parece de credencial o muy arriba de los de la base), la misma copia otra vez, una carga de golpe, un archivo
// que no se lee, la pausa, «Revisar y cargar» sólo de la copia más nueva, las descargas, quién puede qué, el aviso de «sin noticias»
// y el borrado de las copias viejas. Con los IDs que pone el sistema: un nombre parecido al de alguien de la base y el mismo nombre
// con otro puesto no reciben ID solos, y los que sí, seguidos. Con la hoja del cliente ordenada (cada carnet con otra persona) no se
// carga nada.
// Contra la planta CDU (tests/referencia/plantas.sh). Personas, empresas e IDs inventados.
import { execSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
const CDU = 'http://localhost:8796/controlaccesos-cdu/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_cdu -e "${q}"`).toString().trim();
const hdr = (tok, ahora) => Object.assign(tok ? { Authorization: 'Bearer ' + tok } : {}, ahora ? { 'X-Prueba-Ahora': ahora } : {});
const get = async (raiz, accion, tok, q = {}, ahora = '') => {
  const r = await fetch(raiz + 'api/index.php?' + new URLSearchParams({ ...q, action: accion }), { headers: hdr(tok, ahora) });
  return Object.assign(await r.json(), { http: r.status });
};
const post = async (raiz, accion, tok, payload = {}) => {
  const r = await fetch(raiz + 'api/index.php', { method: 'POST', headers: { ...hdr(tok), 'Content-Type': 'application/json' }, body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json(), { http: r.status });
};
const importar = async (raiz, tok, campos) => {
  const fd = new FormData();
  fd.append('action', 'PADRON_IMPORTAR');
  for (const [k, v] of Object.entries(campos)) fd.append(k, v);
  const r = await fetch(raiz + 'api/index.php', { method: 'POST', headers: hdr(tok), body: fd });
  return Object.assign(await r.json(), { http: r.status });
};
// Lo que manda el script de Google: multipart con el archivo, o (sin cambios) sólo la revisión, como formulario
const drive = async (raiz, clave, archivo = null, { nombre = 'BASE DE PERSONAL CONTRATISTAS', ahora = '', archivoNombre = 'base.xlsx' } = {}) => {
  let body;
  if (archivo) {
    body = new FormData();
    for (const [k, v] of Object.entries({ action: 'DRIVE_COPIA', clave, nombre, modificado: '2026-12-03T15:04:05.000Z' })) body.append(k, v);
    body.append('archivo', new Blob([archivo]), archivoNombre);
  } else {
    body = new URLSearchParams({ action: 'DRIVE_COPIA', clave, nombre, modificado: '2026-12-03T15:04:05.000Z' });
  }
  const r = await fetch(raiz + 'api/index.php', { method: 'POST', headers: hdr('', ahora), body });
  return Object.assign(await r.json(), { http: r.status });
};
const bajar = async (raiz, id, tok) => {
  const r = await fetch(raiz + 'descargar.php?tipo=drive&id=' + id, { headers: hdr(tok) });
  return { http: r.status, bytes: Buffer.from(await r.arrayBuffer()) };
};
// Un .xlsx como el que exporta Google (lo arma Python con openpyxl)
const xlsx = (filas, hoja = 'Personal') => execSync(`python3 -c "
import sys, json, io, openpyxl
wb = openpyxl.Workbook(); ws = wb.active; ws.title = sys.argv[1]
for f in json.load(sys.stdin): ws.append(f)
b = io.BytesIO(); wb.save(b); sys.stdout.buffer.write(b.getvalue())" "${hoja}"`, { input: JSON.stringify(filas) });
const base = () => sql("SELECT CONCAT_WS('|', codigo, nombre, empresa, cargo) FROM personal ORDER BY CAST(clave AS UNSIGNED)").split('\n').filter(Boolean);
const version = () => sql("SELECT valor FROM ca_ajustes WHERE clave = 'padron_version'");
// La hora del servidor (X-Prueba-Ahora) va en la zona de la planta, como config.php
const ahoraMas = h => new Date(Date.now() + h * 3600e3).toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' });

const T = ['ID', 'NOMBRE', 'EMPRESA', 'PUESTO'];
const V1 = [T,
  ['00287', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO', 'SOLDADOR'],
  ['00412', 'ANA SOFIA RUIZ PAEZ', 'MONTAJES DEL GOLFO', 'AYUDANTE GENERAL'],
  ['00513', 'LUCIA FERNANDA OCHOA MIRELES', 'SERVICIOS INDUSTRIALES DEL NORTE', 'SUPERVISORA'],
  ['00600', 'JUAN CARLOS PEREZ LOPEZ', 'SERVICIOS INDUSTRIALES DEL NORTE', 'ELECTRICISTA'],
  ['00721', 'NORMA ISELA TREVIÑO GARZA', 'AVBA INSPECTIONS', 'INSPECTORA'],
  ['00845', 'HECTOR MANUEL SALINAS CANTU', 'TRANSPORTES RIO BRAVO', 'CHOFER']];
// El cliente actualiza su archivo: un puesto, una empresa, un nombre con guion (sólo la forma), otro nombre en el ID 600
// (¿otra persona?), una persona nueva y dos IDs que no parecen de credencial (un NSS en la columna del ID y uno muy alto)
const V2 = [T,
  ['00287', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO', 'SOLDADOR ESPECIALISTA'],
  ['00412', 'ANA SOFIA RUIZ PAEZ', 'MONTAJES Y PAILERIA DEL GOLFO', 'AYUDANTE GENERAL'],
  ['00513', 'LUCIA FERNANDA OCHOA-MIRELES', 'SERVICIOS INDUSTRIALES DEL NORTE', 'SUPERVISORA'],
  ['00600', 'PEDRO ALONSO GARZA RIOS', 'SERVICIOS INDUSTRIALES DEL NORTE', 'ELECTRICISTA'],
  ['00721', 'NORMA ISELA TREVIÑO GARZA', 'AVBA INSPECTIONS', 'INSPECTORA'],
  ['00845', 'HECTOR MANUEL SALINAS CANTU', 'TRANSPORTES RIO BRAVO', 'CHOFER'],
  ['00846', 'OSCAR IVAN MORENO ESQUIVEL', 'TRANSPORTES RIO BRAVO', 'CHOFER'],
  ['12345678901', 'MARIA GUADALUPE RENTERIA SOSA', 'TRANSPORTES RIO BRAVO', 'AYUDANTE'],
  ['01500', 'ERNESTO JAVIER LUNA OLVERA', 'MONTAJES DEL GOLFO', 'PINTOR']];

try {
  // Las copias de una corrida anterior (plantas.sh no borra lo que hay en uploads/accesos)
  execSync('rm -rf /tmp/ca-plantas/controlaccesos-cdu/uploads/accesos/drive');
  // ── 1) Quién puede qué; sin clave no se recibe nada ──
  let r = await get(CDU, 'DRIVE_ESTADO', 'tok-admin');
  ok(r.status === 'success' && r.activa === false && r.copias.length === 0 && r.puede_configurar === true, 'Administración: todavía no está activa');
  r = await get(CDU, 'DRIVE_ESTADO', 'tok-planta');
  ok(r.status === 'success' && r.puede_configurar === false, 'la planta ve el estado y las copias, pero no configura');
  for (const tok of ['tok-punto1', 'tok-cliente', 'tok-nomina', 'tok-lista1']) {
    r = await get(CDU, 'DRIVE_ESTADO', tok);
    ok(r.http === 403, tok + ': no ve la copia de Drive');
  }
  r = await drive(CDU, 'avba-cualquier-cosa', null);
  ok(r.http === 403 && r.codigo === 'CLAVE', 'sin clave activada, el script no puede mandar nada');

  // ── 2) La clave: sólo Administración AVBA, por POST; se guarda su huella, nunca la clave ──
  r = await post(CDU, 'DRIVE_CLAVE', 'tok-planta', {});
  ok(r.status === 'error' && !r.clave, 'la planta no activa la copia automática');
  r = await get(CDU, 'DRIVE_CLAVE', 'tok-admin');
  ok(r.http === 405, 'la clave no se pide por GET');
  r = await post(CDU, 'DRIVE_CLAVE', 'tok-admin', { enlace: 'https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit' });
  const clave = r.clave;
  ok(r.status === 'success' && /^avba-[0-9a-f]{48}$/.test(clave || '') && r.planta === 'CDU', 'Administración recibe una clave nueva para el script');
  ok(sql("SELECT valor FROM ca_ajustes WHERE clave='drive_clave'") === crypto.createHash('sha256').update(clave).digest('hex'),
     'en la base sólo queda la huella de la clave');
  r = await get(CDU, 'DRIVE_ESTADO', 'tok-admin');
  ok(r.activa === true && /1AbCdEfGhIj/.test(r.enlace) && JSON.stringify(r).indexOf(clave) < 0, 'el estado dice que está activa, guarda el enlace del archivo y no enseña la clave');

  // ── 3) La revisión de cada hora sin cambios en el archivo ──
  r = await drive(CDU, 'avba-0000', null);
  ok(r.http === 403 && r.codigo === 'CLAVE', 'una clave equivocada no entra');
  r = await fetch(CDU + 'api/index.php?action=DRIVE_COPIA&clave=' + clave).then(x => x.status);
  ok(r === 405, 'DRIVE_COPIA no se acepta por GET (la clave no viaja en la dirección)');
  r = await drive(CDU, clave, null);
  ok(r.status === 'success' && r.recibido === false, 'sin cambios, el script sólo avisa que revisó: ' + r.message);
  r = await get(CDU, 'DRIVE_ESTADO', 'tok-admin');
  ok(r.revisado !== '' && r.nombre === 'BASE DE PERSONAL CONTRATISTAS' && r.sin_noticias === false && r.copias.length === 0, 'el estado dice cuándo revisó y el nombre del archivo');

  // ── 4) La primera copia con la base vacía: no se carga sola ──
  const x1 = xlsx(V1);
  r = await drive(CDU, clave, x1);
  ok(r.status === 'success' && r.recibido === true && r.resultado === 'retenida' && /vacía/.test(r.message), 'base vacía: la primera carga se revisa a mano (' + r.message + ')');
  ok(base().length === 0, 'la base sigue vacía');
  r = await get(CDU, 'DRIVE_ESTADO', 'tok-admin');
  const c1 = r.copias[0];
  ok(r.copias.length === 1 && c1.resultado === 'retenida' && c1.hay_archivo && c1.bytes === x1.length, 'la copia queda en la lista, con su archivo');
  let d = await bajar(CDU, c1.id, 'tok-planta');
  ok(d.http === 200 && d.bytes.equals(x1), 'la planta descarga la copia tal cual llegó');
  for (const tok of ['tok-cliente', 'tok-punto1', 'tok-nomina']) {
    d = await bajar(CDU, c1.id, tok);
    ok(d.http === 403, tok + ': no descarga las copias');
  }
  ok(execSync(`ls ${'/tmp/ca-plantas/controlaccesos-cdu/uploads/accesos/drive/'}`).toString().trim().split('\n').length === 1 &&
     execSync(`cat /tmp/ca-plantas/controlaccesos-cdu/uploads/accesos/.htaccess`).toString().match(/deny/i), 'la copia se guarda en uploads/accesos/drive (cerrada al acceso directo)');
  r = await drive(CDU, clave, x1);
  ok(r.status === 'success' && r.igual === true && (await get(CDU, 'DRIVE_ESTADO', 'tok-admin')).copias.length === 1, 'la misma copia otra vez no se repite: ' + r.message);

  // «Revisar y cargar» la copia: la revisión de siempre de «Cargar Excel», con la copia del servidor
  r = await importar(CDU, 'tok-admin', { modo: 'revisar', copia_drive: String(c1.id) });
  ok(r.status === 'success' && r.cuenta.nuevos === 6 && r.aplicado === false, 'Revisar y cargar: la revisión de la copia (6 nuevos)');
  r = await importar(CDU, 'tok-punto1', { modo: 'aplicar', copia_drive: String(c1.id) });
  ok(r.http === 403, 'el guardia no carga la copia');
  r = await importar(CDU, 'tok-admin', { modo: 'aplicar', copia_drive: String(c1.id) });
  ok(r.status === 'success' && r.aplicado && base().length === 6, 'Revisar y cargar: la base queda con las 6 personas');
  r = await get(CDU, 'DRIVE_ESTADO', 'tok-admin');
  ok(r.copias[0].resultado === 'cargada' && r.copias[0].cargada_por !== '' && r.copias[0].cargada !== '', 'la copia queda «cargada», con quién y cuándo');

  // ── 5) El cliente cambia su archivo: lo seguro se carga solo, lo demás queda por revisar ──
  const v0 = version();
  const x2 = xlsx(V2);
  r = await drive(CDU, clave, x2);
  ok(r.status === 'success' && r.resultado === 'revisar', 'copia con cambios: se cargó lo seguro y queda algo por revisar (' + r.message + ')');
  ok(/1 persona nueva/.test(r.message) && /3 con cambios de empresa o cargo/.test(r.message) && /Quedan 3 por revisar/.test(r.message), 'el mensaje dice qué se cargó y cuánto queda');
  const b2 = base();
  ok(b2.includes('00287|RAMIRO ESTEBAN VILLARREAL DUARTE|MONTAJES DEL GOLFO|SOLDADOR ESPECIALISTA'), 'cambio de puesto: se carga solo');
  ok(b2.includes('00412|ANA SOFIA RUIZ PAEZ|MONTAJES Y PAILERIA DEL GOLFO|AYUDANTE GENERAL'), 'cambio de empresa: se carga solo');
  ok(b2.includes('00513|LUCIA FERNANDA OCHOA-MIRELES|SERVICIOS INDUSTRIALES DEL NORTE|SUPERVISORA'), 'el mismo nombre escrito con guion: se carga solo');
  ok(b2.includes('00846|OSCAR IVAN MORENO ESQUIVEL|TRANSPORTES RIO BRAVO|CHOFER'), 'persona nueva con un ID normal: se carga sola');
  ok(b2.includes('00600|JUAN CARLOS PEREZ LOPEZ|SERVICIOS INDUSTRIALES DEL NORTE|ELECTRICISTA'), 'otro nombre en el mismo ID: NO se cambia solo');
  ok(!b2.some(f => /12345678901|01500/.test(f)) && b2.length === 7, 'un NSS en la columna del ID y un ID muy alto: NO se cargan solos');
  ok(version() !== v0, 'las tabletas reciben la base nueva (cambió la versión)');
  r = await get(CDU, 'DRIVE_ESTADO', 'tok-admin');
  const c2 = r.copias[0], ret = c2.retenidos;
  ok(c2.resultado === 'revisar' && c2.total_retenidos === 3 && ret.length === 3, 'el estado trae lo que quedó por revisar');
  // (en CDU un ID no cambia de persona: su carnet ya está impreso)
  ok(ret.some(x => x.tipo === 'otra' && x.codigo === '00600' && x.antes === 'JUAN CARLOS PEREZ LOPEZ' && x.nombre === 'PEDRO ALONSO GARZA RIOS'), 'por revisar: el cambio de nombre, con el de antes');
  ok(ret.some(x => x.tipo === 'id' && x.codigo === '12345678901' && /no parece de credencial/.test(x.motivo)), 'por revisar: el ID de 11 números');
  ok(ret.some(x => x.tipo === 'id' && x.codigo === '01500' && /más alto que los de la base \(el más alto es el 00845\)/.test(x.motivo)), 'por revisar: el ID muy arriba del más alto de la base');
  ok(sql("SELECT actualizado_por FROM personal WHERE clave='846'") === 'COPIA AUTOMATICA DE DRIVE', 'en la base queda que lo cargó la copia automática');

  // El mismo archivo con otros bytes (otra hoja) y nada seguro que cargar: no se escribe nada ni cambia la versión
  const v2 = version();
  const x3 = xlsx(V2, 'Hoja1');
  r = await drive(CDU, clave, x3);
  ok(r.status === 'success' && r.resultado === 'revisar' && /No se cargó nada solo/.test(r.message) && version() === v2 && base().length === 7,
     'sin nada seguro que cargar: no se escribe nada y las tabletas no vuelven a bajar la base (' + r.message + ')');
  r = await get(CDU, 'DRIVE_ESTADO', 'tok-admin');
  const c3 = r.copias[0];
  ok(r.copias.length === 3 && c3.id > c2.id, 'cada copia distinta queda en la lista (la más nueva primero)');
  r = await importar(CDU, 'tok-admin', { modo: 'revisar', copia_drive: String(c2.id) });
  ok(r.status === 'error' && /más nueva/.test(r.message), 'una copia anterior ya no se carga (regresaría la base a como estaba)');
  r = await importar(CDU, 'tok-planta', { modo: 'revisar', copia_drive: String(c3.id) });
  ok(r.status === 'success' && r.problemas.length === 1 && r.problemas[0].texto === '00600 · PEDRO ALONSO GARZA RIOS' && r.cuenta.nuevos === 2, 'Revisar y cargar la más nueva: la planta ve el cambio de nombre y los 2 IDs raros');

  // ── 6) Una carga de golpe no se hace sola (¿cambiaron las columnas?) ──
  const muchos = [...V2];
  for (let i = 0; i < 40; i++) muchos.push([String(900 + i).padStart(5, '0'), 'PERSONA DE PRUEBA NUMERO ' + (i + 1), 'MONTAJES DEL GOLFO', 'AYUDANTE']);
  r = await drive(CDU, clave, xlsx(muchos));
  ok(r.resultado === 'retenida' && /42 personas nuevas de golpe/.test(r.message) && base().length === 7, 'más de 30 personas nuevas a la vez: se revisa antes (' + r.message + ')');

  // ── 7) Un archivo que no se lee ──
  r = await drive(CDU, clave, Buffer.from('esto no es un excel'));
  ok(r.status === 'success' && r.resultado === 'error' && /No se pudo leer/.test(r.message), 'un archivo que no se lee queda como error (no se reintenta el mismo): ' + r.message);
  // (en CDU basta la columna del nombre: a quien viene sin ID se lo pone el sistema; este archivo no trae ninguna de las dos)
  r = await drive(CDU, clave, Buffer.from('EMPRESA,PUESTO\nA,B\n'), { archivoNombre: 'base.csv' });
  ok(r.resultado === 'error' && /columna/.test(r.message), 'sin las columnas del ID y el nombre: error con el motivo (' + r.message + ')');

  // ── 8) La pausa ──
  r = await post(CDU, 'DRIVE_PAUSA', 'tok-planta', { pausa: 1 });
  ok(r.status === 'error', 'la planta no pausa');
  r = await post(CDU, 'DRIVE_PAUSA', 'tok-admin', { pausa: 1 });
  ok(r.status === 'success' && r.pausa === true, 'Administración pausa la copia automática');
  const nCopias = (await get(CDU, 'DRIVE_ESTADO', 'tok-admin')).copias.length;
  r = await drive(CDU, clave, xlsx(V1, 'Pausa'));
  ok(r.status === 'success' && r.pausa === true && r.recibido === false, 'en pausa no se recibe nada (y el script lo vuelve a mandar al reanudar): ' + r.message);
  r = await get(CDU, 'DRIVE_ESTADO', 'tok-admin');
  ok(r.pausa === true && r.copias.length === nCopias && base().length === 7, 'en pausa no hay copias nuevas ni cambios en la base');
  r = await post(CDU, 'DRIVE_PAUSA', 'tok-admin', { pausa: 0 });
  ok(r.status === 'success' && r.pausa === false, 'Administración la reanuda');

  // ── 9) Clave nueva: la anterior deja de servir ──
  r = await post(CDU, 'DRIVE_CLAVE', 'tok-admin', {});
  const clave2 = r.clave;
  ok(r.status === 'success' && clave2 !== clave && /1AbCdEfGhIj/.test(r.enlace), 'clave nueva (el enlace del archivo se conserva)');
  r = await drive(CDU, clave, null);
  ok(r.http === 403 && r.codigo === 'CLAVE', 'la clave anterior ya no entra');
  r = await drive(CDU, clave2, null);
  ok(r.status === 'success', 'la nueva sí');

  // ── 10) Sin noticias del script en 3 horas: la pantalla lo avisa ──
  r = await get(CDU, 'DRIVE_ESTADO', 'tok-admin', {}, ahoraMas(4));
  ok(r.sin_noticias === true, 'sin noticias en 4 horas: aviso');
  r = await get(CDU, 'DRIVE_ESTADO', 'tok-admin', {}, ahoraMas(1));
  ok(r.sin_noticias === false, 'a la hora: normal');

  // ── 11) Las copias de más de 14 días se borran (queda el renglón como historial) ──
  r = await drive(CDU, clave2, xlsx(V2, 'Dias'), { ahora: ahoraMas(15 * 24) });
  r = await get(CDU, 'DRIVE_ESTADO', 'tok-admin');
  ok(r.copias[0].hay_archivo === true && r.copias.slice(1).every(c => !c.hay_archivo), 'a los 15 días sólo queda el archivo de la copia nueva');
  d = await bajar(CDU, c1.id, 'tok-admin');
  ok(d.http === 404, 'una copia borrada ya no se descarga');
  ok(execSync('ls /tmp/ca-plantas/controlaccesos-cdu/uploads/accesos/drive/').toString().trim().split('\n').length === 1, 'en el servidor sólo queda un archivo');

  // ── 12) IDs automáticos, con la base vacía otra vez y otra clave: lo dudoso no recibe ID solo ──
  sql('DELETE FROM personal');
  r = await drive(CDU, 'avba-' + crypto.randomBytes(24).toString('hex'), null);        // con la forma de una clave, pero no la dio CDU
  ok(r.http === 403, 'la clave de otra planta no sirve en CDU (cada planta tiene la suya)');
  r = await post(CDU, 'DRIVE_CLAVE', 'tok-admin', {});
  const claveCdu = r.clave;
  ok(r.status === 'success' && r.planta === 'CDU', 'CDU: clave propia');
  const C = ['NOMBRE', 'EMPRESA', 'PUESTO'];
  r = await drive(CDU, claveCdu, xlsx([C,
    ['RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO', 'SOLDADOR'],
    ['LUCIA FERNANDA OCHOA MIRELES', 'AVBA INSPECTIONS', 'SUPERVISORA'],
    ['NORMA ISELA TREVIÑO GARZA', 'AVBA INSPECTIONS', 'INSPECTORA']]));
  ok(r.resultado === 'retenida', 'CDU con la base vacía: se revisa a mano');
  const cc1 = (await get(CDU, 'DRIVE_ESTADO', 'tok-admin')).copias[0];
  r = await importar(CDU, 'tok-admin', { modo: 'aplicar', copia_drive: String(cc1.id) });
  ok(r.status === 'success' && (r.ids_asignados || []).join(',') === '10001,10002,10003', 'Revisar y cargar en CDU: IDs del 10001 al 10003');
  r = await drive(CDU, claveCdu, xlsx([C,
    ['RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO', 'SOLDADOR ESPECIALISTA'],   // ya está: conserva su ID, cambia el puesto
    ['LUCIA FERNANDA OCHOA MIRELES', 'AVBA INSPECTIONS', 'SUPERVISORA'],
    ['NORMA ISELA TREVIÑO GARZA', 'AVBA INSPECTIONS', 'INSPECTORA'],
    ['SERGIO ADRIAN CAVAZOS TOVAR', 'MONTAJES DEL GOLFO', 'AYUDANTE'],                    // nuevo
    ['RAMIRO ESTEBAN VILLAREAL DUARTE', 'MONTAJES DEL GOLFO', 'SOLDADOR'],               // ¿el mismo de la base escrito distinto?
    ['DIANA LAURA ZAMORA ITURBE', 'AVBA INSPECTIONS', 'INSPECTORA'],                     // nueva
    ['HUGO ALBERTO MEDINA LEAL', 'TRANSPORTES RIO BRAVO', 'CHOFER'],                     // el mismo nombre con otro puesto:
    ['HUGO ALBERTO MEDINA LEAL', 'TRANSPORTES RIO BRAVO', 'MECANICO']]));                // ¿dos personas?
  ok(r.resultado === 'revisar' && /IDs nuevos: del 10004 al 10005/.test(r.message), 'CDU: los nuevos seguros reciben IDs seguidos (' + r.message + ')');
  const bc = base();
  ok(bc.join(' / ') === '10001|RAMIRO ESTEBAN VILLARREAL DUARTE|MONTAJES DEL GOLFO|SOLDADOR ESPECIALISTA / 10002|LUCIA FERNANDA OCHOA MIRELES|AVBA INSPECTIONS|SUPERVISORA / '
     + '10003|NORMA ISELA TREVIÑO GARZA|AVBA INSPECTIONS|INSPECTORA / 10004|SERGIO ADRIAN CAVAZOS TOVAR|MONTAJES DEL GOLFO|AYUDANTE / 10005|DIANA LAURA ZAMORA ITURBE|AVBA INSPECTIONS|INSPECTORA',
     'la base de CDU: el puesto cambió y entraron sólo los dos seguros');
  const rc = (await get(CDU, 'DRIVE_ESTADO', 'tok-admin')).copias[0].retenidos;
  ok(rc.length === 3 && rc.some(x => x.tipo === 'parecido' && /VILLARREAL DUARTE \(10001\)/.test(x.motivo)) && rc.filter(x => x.tipo === 'mismo').length === 2,
     'por revisar en CDU: el nombre parecido al de la base y los dos renglones del mismo nombre con otro puesto');

  // ── 13) La hoja ORDENADA (el número del carnet es una fórmula en el Excel del cliente: al ordenar, cambia de persona;
  //    pasó el 14/12/2026 con la hoja PARO). La copia automática no carga nada: queda «retenida» con el aviso ──
  const K = ['CARNET', 'NOMBRE', 'EMPRESA', 'PUESTO'];
  const GENTE = ['TERESA ISABEL ROJAS MUÑOZ', 'BRUNO ALEJANDRO SEPULVEDA RICO', 'FABIOLA ESTHER CANTU VELA', 'MAURICIO ELIAS DOMINGUEZ PAZ',
                 'CINTHIA MARLENE OROZCO LARA', 'EDGAR IVAN NAVARRO SOLIS'];
  fs.writeFileSync('/tmp/ca_drive_carnets.xlsx', xlsx([K, ...GENTE.map((n, i) => ['AVBA-' + String(201 + i).padStart(4, '0'), n, 'MONTAJES DEL GOLFO', 'AYUDANTE'])]));
  r = await importar(CDU, 'tok-admin', { modo: 'aplicar', archivo: new Blob([fs.readFileSync('/tmp/ca_drive_carnets.xlsx')]) });
  ok(r.status === 'success' && sql("SELECT COUNT(*) FROM personal WHERE clave BETWEEN 201 AND 206") === '6', 'CDU: 6 personas con su carnet (AVBA-0201 a 0206)');
  const antesOrd = base().join('/');
  const ordenada = [...GENTE].sort();                                    // ordenada de la A a la Z: los números ya no son de quien eran
  r = await drive(CDU, claveCdu, xlsx([K, ...ordenada.map((n, i) => ['AVBA-' + String(201 + i).padStart(4, '0'), n, 'MONTAJES DEL GOLFO', 'AYUDANTE'])]));
  ok(r.resultado === 'retenida' && /parece ordenada o con renglones movidos/.test(r.message) && /No se cargó nada/.test(r.message) &&
     base().join('/') === antesOrd,
     'CDU: la copia de Drive con la hoja ordenada queda retenida y la base no cambia: ' + r.message.slice(0, 120));
} catch (e) {
  fallas++;
  console.log('FALLA (error) ' + (e.stack || e));
}
console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTodo bien');
process.exit(fallas ? 1 : 0);
