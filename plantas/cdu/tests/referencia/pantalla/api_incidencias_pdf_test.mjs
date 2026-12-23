// API del PDF DE INCIDENCIAS del tablero (TABLERO_INC_PDF, Tablero::pdfIncidencias). Pedido del usuario: «Necesito poder descargar un
// pdf con las incidencias». Contra las dos plantas (tests/referencia/plantas.sh): CDU con una incidencia del supervisor con su foto de
// evidencia y ATC sin supervisores. Personas inventadas.
import { execSync } from 'node:child_process';
const BASE = 'http://localhost:8796/controlaccesos-cdu/';
const A = BASE + 'api/index.php', D = BASE + 'descargar.php';
const AT = 'http://localhost:8796/controlaccesos/api/index.php', DT = 'http://localhost:8796/controlaccesos/descargar.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = (q, base = 'ca_prueba_cdu') => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const get = async (accion, tok, q = {}, api = A, h = {}) => {
  const r = await fetch(api + '?' + new URLSearchParams({ ...q, action: accion }), { headers: Object.assign(tok ? { Authorization: 'Bearer ' + tok } : {}, h) });
  return Object.assign(await r.json(), { http: r.status });
};
const post = async (accion, tok, payload = {}, api = A, h = {}) => {
  const r = await fetch(api, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, tok ? { Authorization: 'Bearer ' + tok } : {}, h),
                               body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json(), { http: r.status });
};
const JPG = Buffer.from(execSync(`php -r '$i=imagecreatetruecolor(640,480); imagefill($i,0,0,imagecolorallocate($i,200,120,40)); imagefilledrectangle($i,200,120,440,360,imagecolorallocate($i,30,60,90)); ob_start(); imagejpeg($i,null,85); echo base64_encode(ob_get_clean());'`).toString(), 'base64');
const fecha = d => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit',
                                                     hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(d).replace('T', ' ');
const AYER = fecha(new Date(Date.now() - 86400000)).slice(0, 10);
const HACE5 = fecha(new Date(Date.now() - 5 * 86400000)).slice(0, 10);
const periodo = { desde: AYER, hasta: AYER };
/** Baja el PDF y regresa su texto (pdftotext) y cuántas imágenes trae (pdfimages) */
async function pdfDe(url, tok, dl = D) {
  const f = await fetch(dl + '?' + url.split('?')[1] + '&token=' + tok);
  const buf = Buffer.from(await f.arrayBuffer());
  const txt = f.status === 200 ? execSync('pdftotext -layout - -', { input: buf }).toString().replace(/ﬁ/g, 'fi') : '';
  const imgs = f.status === 200 ? execSync('pdfimages -list - 2>/dev/null || true', { input: buf }).toString().split('\n').filter(l => /^\s*\d+\s+\d+\s+image/.test(l)).length : 0;
  // En orden de lectura (-raw): el texto de cada celda junto aunque ocupe varios renglones
  const plano = f.status === 200 ? execSync('pdftotext -raw - -', { input: buf }).toString().replace(/\ufb01/g, 'fi').replace(/\s+/g, ' ') : '';
  return { status: f.status, tipo: f.headers.get('content-type') || '', txt, plano, imgs, bytes: buf.length };
}
/** Las incidencias de la caseta (como las deja ACCESO_INCIDENCIA), ayer */
const inc = (uid, tipo, det, hora, turno, codigo, nombre) => sql(`INSERT INTO accesos_incidencias (uid,tipo,detalle,fecha,capturado,recibido,turno_fecha,turno,lugar,codigo,nombre,usuario,usuario_nombre)
  VALUES ('${uid}','${tipo}','${det}','${AYER}','${AYER} ${hora}',NOW(),'${AYER}','${turno}','ACCESO','${codigo}','${nombre}','punto1','CASETA PUNTO 1')`);

// ── 1) La base de CDU y las incidencias de ayer ──
for (const [codigo, nombre, empresa] of [['00287', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'CONSTRUCTORA DEMO'], ['00412', 'LUCIA FERNANDA OCHOA MIRELES', 'MONTAJES EJEMPLO'],
                                         ['00500', 'PEDRO ALONSO GARZA TREVIÑO', 'AVBA INSPECTIONS']]) {
  const r = await post('PADRON_GUARDAR', 'tok-admin', { codigo, nombre, empresa });
  ok(r.status === 'success', 'base de CDU: ' + r.message);
}
let r = await post('SUP_ENLACE_NUEVO', 'tok-admin', { base: BASE });
const K = String(r.url || '').split('#k=')[1] || '';
const fd = new FormData();
for (const [c, v] of Object.entries({ action: 'SUP_INCIDENCIA', uid: 'pdf-sup-000000001', codigo: '287', tipo: 'EPP', detalle: 'Sin casco en el área de izaje',
                                      quien: 'Juan Pérez Supervisor', capturado: AYER + ' 09:00:00' })) fd.append(c, v);
fd.append('foto', new Blob([JPG], { type: 'image/jpeg' }), 'incidencia.jpg');
r = await (await fetch(A, { method: 'POST', headers: { 'X-Enlace': K }, body: fd })).json();
ok(r.status === 'success' && r.con_foto === true, 'el supervisor levanta una incidencia con su foto (ayer a las 09:00)');
inc('pdf-c1', 'ALCOHOLIMETRO', 'Prueba positiva 0.4', '10:30:00', 'D', '00287', 'RAMIRO ESTEBAN VILLARREAL DUARTE');
inc('pdf-c2', 'CONDUCTA', 'Gritó al guardia', '14:00:00', 'D', '00412', 'LUCIA FERNANDA OCHOA MIRELES');
inc('pdf-c3', 'OTRO', 'Discutió en la caseta', '22:15:00', 'N', '', 'VISITANTE SIN CREDENCIAL');
inc('pdf-c4', 'CONDUCTA', 'Corrió dentro del área', '23:00:00', 'N', '00500', 'PEDRO ALONSO GARZA TREVIÑO');
inc('pdf-viejo', 'CONDUCTA', 'Fuera del periodo', '08:00:00', 'D', '00412', 'LUCIA FERNANDA OCHOA MIRELES');
sql(`UPDATE accesos_incidencias SET fecha='${HACE5}', capturado='${HACE5} 08:00:00', turno_fecha='${HACE5}' WHERE uid='pdf-viejo'`);
r = await get('TABLERO', 'tok-admin', periodo);
ok(r.status === 'success' && r.kpis.incidencias === 5, 'el tablero de ayer cuenta 5 incidencias (la de hace 5 días no): ' + (r.kpis || {}).incidencias);

// ── 2) Administración: el PDF con todo y la foto de evidencia del supervisor ──
r = await post('TABLERO_INC_PDF', 'tok-admin', periodo);
ok(r.status === 'success' && /^TABLERO_INCIDENCIAS_\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}_[a-f0-9]{12}\.pdf$/.test(r.archivo || '') && r.incidencias === 4 && r.omitidas_avba === 1 && r.fotos === 1,
   'Administración genera el PDF de incidencias: ' + r.archivo + ' (' + r.incidencias + ' incidencias —sin la de PEDRO, de AVBA INSPECTIONS: ' + r.omitidas_avba + '—, ' + r.fotos + ' foto, ' + r.paginas + ' páginas)');
let p = await pdfDe(r.url, 'tok-admin');
ok(p.status === 200 && /application\/pdf/.test(p.tipo), 'se baja con descargar.php (PDF)');
ok(/INCIDENCIAS · PLANTA CDU/.test(p.plano), 'el título: «INCIDENCIAS · PLANTA CDU»');
const [a, m, dd] = AYER.split('-');
ok(p.plano.includes('del ' + dd + '/' + m + '/' + a), 'el periodo: del ' + dd + '/' + m + '/' + a);
ok(/Sin las incidencias del personal de AVBA \(1 en el periodo, no se incluye\)/.test(p.plano), 'arriba dice que no trae las del personal de AVBA (1 en el periodo)');
ok(!/PEDRO ALONSO GARZA TREVIÑO/.test(p.plano) && !/AVBA INSPECTIONS/.test(p.plano) && !/Corrió dentro del área/.test(p.plano), '…y no la trae en ninguna parte (ni su nombre, ni su empresa, ni lo que pasó)');
ok(/Incidencias 4 En el periodo/.test(p.plano) && /Personas 2 Con su ID de credencial · 1 sin credencial/.test(p.plano), 'cifras: 4 incidencias, 2 personas con ID y 1 sin credencial');
ok(/Con más de una 1/.test(p.plano) && /Del supervisor 1 Las demás, de la caseta \(3\)/.test(p.plano), '…1 persona con más de una y 1 del supervisor (3 de la caseta)');
ok(/Por tipo/.test(p.plano) && /Mala conducta 1 25\.0/.test(p.plano) && /Mal uso del EPP 1 25\.0/.test(p.plano) && /Alcoholímetro positivo 1 25\.0/.test(p.plano),
   'por tipo, con su porcentaje, sin la de AVBA (Mala conducta 1 · 25 %; Mal uso del EPP, Alcoholímetro positivo)');
ok(!/Problema con la persona/.test(p.plano), '…sin los tipos que no tuvieron ninguna');
ok(/Por empresa/.test(p.plano) && /CONSTRUCTORA DEMO 2 1/.test(p.plano) && /Sin credencial \(con su nombre\) 1/.test(p.plano), 'por empresa: CONSTRUCTORA DEMO 2 incidencias de 1 persona; sin credencial aparte');
ok(/Personas con más de una incidencia/.test(p.plano) && /00287 RAMIRO ESTEBAN VILLARREAL DUARTE CONSTRUCTORA DEMO 2 /.test(p.plano), 'quién tiene más de una: RAMIRO (2)');
const lista = p.plano.slice(p.plano.indexOf('Lista de incidencias'));
ok(/De la más antigua a la más reciente/.test(lista), 'la lista, de la más antigua a la más reciente');
const pos = ['Sin casco en el área de izaje', 'Prueba positiva 0.4', 'Gritó al guardia', 'Discutió en la caseta'].map(t => lista.indexOf(t));
ok(pos.every(x => x > 0) && pos.every((x, i) => !i || x > pos[i - 1]), '…en orden (09:00 supervisor, 10:30, 14:00, 22:15)');
ok(!/Fuera del periodo/.test(p.plano), '…sin la de hace 5 días');
ok(/JUAN PÉREZ SUPERVISOR \(supervisor\)/.test(p.plano) && /CASETA PUNTO 1/.test(p.plano), 'cada una con quién la reportó (el supervisor, la caseta)');
ok(/Noche/.test(lista) && /Día/.test(lista), '…y su turno (Día, Noche)');
ok(/Evidencia/.test(lista) && p.imgs === 2, 'la columna «Evidencia» con la foto del supervisor (2 imágenes: el logo y la foto): ' + p.imgs);
ok(/Las fotos de la caseta se quedan en el teléfono/.test(p.plano), '…y la nota: las de la caseta se quedan en el teléfono');
ok(/Teléfono sin permiso 0 Ingresos registrados/.test(p.plano) && /Ingreso de teléfono sin permiso No se registraron ingresos de teléfono sin permiso en el periodo/.test(p.plano),
   'el apartado «Ingreso de teléfono sin permiso» sale aunque no haya ninguno (su cifra en 0 y «No se registraron…»)');

// ── 2b) El guardia registra un ingreso de teléfono sin permiso (INCIDENCIA → «Teléfono sin permiso») ──
r = await post('ACCESO_INCIDENCIA', 'tok-punto1', { uid: 'pdf-tel-000000001', incidencia: 'TELEFONO', codigo: '412', detalle: 'Celular Samsung azul; se le pidió dejarlo en la caseta',
                                                   capturado: AYER + ' 16:20:00' });
ok(r.status === 'success', 'la caseta registra «TELEFONO»: ' + r.message);
r = await post('TABLERO_INC_PDF', 'tok-admin', periodo);
p = await pdfDe(r.url, 'tok-admin');
const apartado = p.plano.slice(p.plano.indexOf('Ingreso de teléfono sin permiso Fecha y hora'), p.plano.indexOf('Personas con más de una incidencia'));
ok(r.incidencias === 5 && /Teléfono sin permiso 1 Ingreso registrado/.test(p.plano), 'el PDF la cuenta: 5 incidencias y «Teléfono sin permiso 1»');
ok(/Ingreso de teléfono sin permiso 1 20\.0/.test(p.plano), 'por tipo: «Ingreso de teléfono sin permiso 1 · 20 %»');
ok(/16:20 Día (00)?412 LUCIA FERNANDA OCHOA MIRELES MONTAJES EJEMPLO Celular Samsung azul; se le pidió dejarlo en la caseta CASETA PUNTO 1/.test(apartado),
   'su apartado: cuándo, turno, ID, nombre, empresa, qué traía y quién la reportó');
ok(!/Discutió en la caseta/.test(apartado) && /Celular Samsung azul/.test(p.plano.slice(p.plano.indexOf('Lista de incidencias'))), '…sólo los teléfonos (las demás no) y también va en la lista completa');

// ── 3) La planta también con la foto; el cliente sin ella ──
r = await post('TABLERO_INC_PDF', 'tok-planta', periodo);
p = await pdfDe(r.url, 'tok-planta');
ok(r.status === 'success' && r.fotos === 1 && p.imgs === 2, 'el administrador de la planta: con la foto de evidencia');
r = await post('TABLERO_INC_PDF', 'tok-cliente', periodo);
p = await pdfDe(r.url, 'tok-cliente');
ok(r.status === 'success' && r.fotos === 0 && p.status === 200 && p.imgs === 1 && !/Evidencia/.test(p.plano) && /Mal uso del EPP/.test(p.plano),
   'el cliente: el mismo PDF sin la foto (sólo el logo; descargar.php no le da las fotos)');

// ── 4) Sólo el personal de AVBA ──
r = await post('TABLERO_INC_PDF', 'tok-admin', { ...periodo, personal: 'avba' });
p = await pdfDe(r.url, 'tok-admin');
ok(r.status === 'success' && /^TABLERO_AVBA_INCIDENCIAS_/.test(r.archivo) && r.incidencias === 1 && /PEDRO ALONSO GARZA TREVIÑO/.test(p.plano) && !/RAMIRO/.test(p.plano),
   'con «sólo el personal de AVBA»: TABLERO_AVBA_INCIDENCIAS_… y sólo la de PEDRO');
r = await post('CUENTA_CREAR', 'tok-admin', { usuario: 'avba.inc', nombre: 'Supervisor AVBA', rol: 'AVBA', password: 'clave-de-prueba' });
r = await post('LOGIN', '', { usuario: 'avba.inc', password: 'clave-de-prueba' });
const tAvba = r.token;
r = await post('TABLERO_INC_PDF', tAvba, periodo);
p = await pdfDe(r.url || '?', tAvba);
ok(r.status === 'success' && /^TABLERO_AVBA_INCIDENCIAS_/.test(r.archivo) && r.incidencias === 1 && p.status === 200 && r.fotos === 0,
   'la cuenta del personal de AVBA: sólo las de su gente, y lo baja');
const deTodos = (await post('TABLERO_INC_PDF', 'tok-admin', periodo)).archivo;
const f = await fetch(D + '?tipo=reporte&f=' + encodeURIComponent(deTodos) + '&token=' + tAvba);
ok(f.status === 403, 'el personal de AVBA no baja el de toda la planta (403)');

// ── 5) Lo que no se puede ──
r = await post('TABLERO_INC_PDF', 'tok-admin', { desde: fecha(new Date(Date.now() - 40 * 86400000)).slice(0, 10), hasta: fecha(new Date(Date.now() - 39 * 86400000)).slice(0, 10) });
ok(r.status === 'error' && /No se reportaron incidencias en este periodo/.test(r.message), 'un periodo sin incidencias: «' + r.message + '»');
const HACE3 = fecha(new Date(Date.now() - 3 * 86400000)).slice(0, 10);
sql(`INSERT INTO accesos_incidencias (uid,tipo,detalle,fecha,capturado,recibido,turno_fecha,turno,lugar,codigo,nombre,usuario,usuario_nombre)
     VALUES ('pdf-avba-sola','CONDUCTA','Sólo de AVBA','${HACE3}','${HACE3} 09:00:00',NOW(),'${HACE3}','D','ACCESO','00500','PEDRO ALONSO GARZA TREVIÑO','punto1','CASETA PUNTO 1')`);
r = await post('TABLERO_INC_PDF', 'tok-admin', { desde: HACE3, hasta: HACE3 });
ok(r.status === 'error' && /sólo hay incidencias del personal de AVBA/.test(r.message), 'un periodo con sólo incidencias de AVBA: «' + r.message + '»');
r = await post('TABLERO_INC_PDF', 'tok-admin', { desde: HACE3, hasta: HACE3, personal: 'avba' });
ok(r.status === 'success' && r.incidencias === 1, '…y el de «sólo el personal de AVBA» sí la trae');
for (const t of ['tok-punto1', 'tok-medico', 'tok-nomina']) {
  r = await post('TABLERO_INC_PDF', t, periodo);
  ok(r.http === 403, t + ': no (403)');
}
r = await get('TABLERO_INC_PDF', 'tok-admin', periodo);
ok(r.http === 405, 'por GET no (405): sólo POST');
r = await post('TABLERO_INC_PDF', 'tok-admin', { desde: '2026-01-01', hasta: '2026-12-01' });
ok(r.status === 'error' && /hasta 93 días/.test(r.message), 'más de 93 días: «' + r.message + '»');

// ── 6) La vista previa de los perfiles (CDU): como el cliente, se genera ──
r = await post('TABLERO_INC_PDF', 'tok-admin', periodo, A, { 'X-Vista-Previa': 'rol:CLIENTE' });
ok(r.status === 'success' && r.fotos === 0, 'en la vista previa «como el cliente» se genera, sin la foto (como lo vería el cliente)');

// ── 7) ATC: sin supervisores, el mismo PDF ──
sql(`INSERT INTO accesos_incidencias (uid,tipo,detalle,fecha,capturado,recibido,turno_fecha,turno,lugar,codigo,nombre,usuario,usuario_nombre)
     VALUES ('atc-pdf-1','ALCOHOLIMETRO','Prueba positiva en ATC','${AYER}','${AYER} 07:10:00',NOW(),'${AYER}','D','ACCESO','00287','RAMIRO ESTEBAN VILLARREAL DUARTE','punto1','CASETA PUNTO 1')`, 'ca_prueba');
r = await post('TABLERO_INC_PDF', 'tok-admin', periodo, AT);
p = await pdfDe(r.url || '?', 'tok-admin', DT);
ok(r.status === 'success' && r.incidencias === 1 && r.fotos === 0 && p.status === 200 && /INCIDENCIAS/.test(p.plano)
   && !/PLANTA CDU/.test(p.plano) && /Prueba positiva en ATC/.test(p.plano) && !/Del supervisor/.test(p.plano) && !/Evidencia/.test(p.plano),
   'ATC: su PDF con su incidencia, sin «Planta CDU», sin supervisor ni evidencia');

console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTODAS LAS PRUEBAS PASARON');
process.exit(fallas ? 1 : 0);
