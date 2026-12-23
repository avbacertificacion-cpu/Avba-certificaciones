// API del PDF DE INCIDENCIAS del tablero (TABLERO_INC_PDF, Tablero::pdfIncidencias). Pedido del usuario: «Necesito poder descargar un
// pdf con las incidencias». Con ATC en su carpeta, como en el hosting (tests/referencia/plantas.sh), y las incidencias de un día: las que
// levantan los guardias, las que la caseta anota sola (el intento de entrar con el IMSS vencido o en un día de descanso) y la de un
// visitante sin credencial. Se revisan las cifras, por tipo y por empresa, quién tiene más de una, los ingresos de teléfono sin permiso y
// la lista, sin fotos de evidencia (en ATC no hay supervisores), el de un turno y que el turno de cada renglón es el de la cuenta de quien
// la registró, como dice su nota. La planta y el cliente bajan el mismo PDF; las del personal de AVBA sólo salen en el suyo. También,
// quién no puede generarlo y con qué periodos no. Personas inventadas.
import { execSync } from 'node:child_process';
const BASE = 'http://localhost:8796/controlaccesos/';
const A = BASE + 'api/index.php', D = BASE + 'descargar.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const get = async (accion, tok, q = {}) => {
  const r = await fetch(A + '?' + new URLSearchParams({ ...q, action: accion }), { headers: { Authorization: 'Bearer ' + tok } });
  return Object.assign(await r.json(), { http: r.status });
};
const post = async (accion, tok, payload = {}, h = {}) => {
  const r = await fetch(A, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, tok ? { Authorization: 'Bearer ' + tok } : {}, h),
                             body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json(), { http: r.status });
};
// Los días, con la hora de México (la del servidor)
const hace = n => new Date(Date.now() - n * 86400000).toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const AYER = hace(1), HACE2 = hace(2), HACE3 = hace(3), HACE5 = hace(5);
const dmy = f => f.split('-').reverse().join('/');
const periodo = { desde: AYER, hasta: AYER };
/** Baja el PDF: su texto en orden de lectura (pdftotext -raw: el de cada celda junto aunque ocupe varios renglones) y cuántas imágenes trae */
async function pdfDe(url, tok) {
  const f = await fetch(D + '?' + String(url || '?').split('?')[1] + '&token=' + tok);
  const buf = Buffer.from(await f.arrayBuffer()), bien = f.status === 200;
  return { status: f.status, tipo: f.headers.get('content-type') || '',
           plano: bien ? execSync('pdftotext -raw - -', { input: buf }).toString().replace(/\ufb01/g, 'fi').replace(/\s+/g, ' ') : '',
           imgs: bien ? execSync('pdfimages -list - 2>/dev/null || true', { input: buf }).toString().split('\n').filter(l => /^\s*\d+\s+\d+\s+image/.test(l)).length : 0 };
}
/** Una incidencia como la manda la caseta: la que levanta el guardia o la que su tableta anota sola */
const inc = (uid, incidencia, codigo, detalle, capturado, tok = 'tok-punto1', persona = '') =>
  post('ACCESO_INCIDENCIA', tok, { uid, incidencia, codigo, persona, detalle, capturado, lugar: 'ACCESO', origen: 'tarjeta' });

// ── 1) La base de ATC y las incidencias de ayer ──
for (const [codigo, nombre, empresa] of [['00287', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'CONSTRUCTORA DEMO'], ['00412', 'LUCIA FERNANDA OCHOA MIRELES', 'MONTAJES EJEMPLO'],
                                         ['00500', 'PEDRO ALONSO GARZA TREVIÑO', 'AVBA INSPECTIONS']]) {
  const r = await post('PADRON_GUARDAR', 'tok-admin', { codigo, nombre, empresa });
  ok(r.status === 'success', 'base de ATC: ' + r.message);
}
let r = await inc('atc-pdf-imss-0001', 'IMSS_VENCIDO', '00287', 'IMSS vencido: su fecha límite para entrar es el ' + dmy(AYER), AYER + ' 09:00:00');
ok(r.status === 'success' && /Intentó entrar con el IMSS vencido · RAMIRO/.test(r.message), 'la caseta anota sola un intento de entrar con el IMSS vencido (ayer a las 09:00): ' + r.message);
const guardias = [await inc('atc-pdf-0001', 'ALCOHOLIMETRO', '00287', 'Prueba positiva 0.4', AYER + ' 10:30:00'),
                  await inc('atc-pdf-0002', 'CONDUCTA', '00412', 'Gritó al guardia', AYER + ' 14:00:00'),
                  await inc('atc-pdf-0003', 'OTRO', '', 'Discutió en la caseta', AYER + ' 22:15:00', 'tok-noche1', 'VISITANTE SIN CREDENCIAL'),
                  await inc('atc-pdf-0004', 'CONDUCTA', '00500', 'Corrió dentro del área', AYER + ' 23:00:00', 'tok-noche1'),
                  await inc('atc-pdf-viejo', 'CONDUCTA', '00412', 'Fuera del periodo', HACE5 + ' 08:00:00')];
ok(guardias.every(x => x.status === 'success'), 'y los guardias de día y de noche levantan las suyas (una, de hace 5 días)');
r = await get('TABLERO', 'tok-admin', periodo);
ok(r.status === 'success' && r.kpis.incidencias === 5, 'el tablero de ayer cuenta 5 incidencias (la de hace 5 días no): ' + (r.kpis || {}).incidencias);

// ── 2) Administración: el PDF con todo ──
r = await post('TABLERO_INC_PDF', 'tok-admin', periodo);
ok(r.status === 'success' && /^TABLERO_INCIDENCIAS_\d{4}-\d{2}-\d{2}_\d{4}-\d{2}-\d{2}_[a-f0-9]{12}\.pdf$/.test(r.archivo || '') && r.incidencias === 4 && r.omitidas_avba === 1 && r.fotos === 0,
   'Administración genera el PDF de incidencias: ' + r.archivo + ' (' + r.incidencias + ' incidencias —sin la de PEDRO, de AVBA INSPECTIONS: ' + r.omitidas_avba + '—, ' + r.fotos + ' fotos, ' + r.paginas + ' páginas)');
let p = await pdfDe(r.url, 'tok-admin');
ok(p.status === 200 && /application\/pdf/.test(p.tipo), 'se baja con descargar.php (PDF)');
ok(p.plano.includes('INCIDENCIAS del ' + dmy(AYER)) && !/· planta /i.test(p.plano), 'el título: «INCIDENCIAS» (sin «· PLANTA …») y abajo el periodo: del ' + dmy(AYER));
ok(/Sin las incidencias del personal de AVBA \(1 en el periodo, no se incluye\)/.test(p.plano), 'arriba dice que no trae las del personal de AVBA (1 en el periodo)');
ok(!/PEDRO ALONSO GARZA TREVIÑO/.test(p.plano) && !/AVBA INSPECTIONS/.test(p.plano) && !/Corrió dentro del área/.test(p.plano), '…y no la trae en ninguna parte (ni su nombre, ni su empresa, ni lo que pasó)');
ok(/Incidencias 4 En el periodo/.test(p.plano) && /Personas 2 Con su ID de credencial · 1 sin credencial/.test(p.plano), 'cifras: 4 incidencias, 2 personas con ID y 1 sin credencial');
ok(/Con más de una 1/.test(p.plano) && !/Del supervisor/.test(p.plano), '…1 persona con más de una y sin la cifra «Del supervisor»');
ok(/Por tipo/.test(p.plano) && /Mala conducta 1 25\.0/.test(p.plano) && /Intentó entrar con el IMSS vencido 1 25\.0/.test(p.plano) && /Alcoholímetro positivo 1 25\.0/.test(p.plano),
   'por tipo, con su porcentaje, sin la de AVBA (Mala conducta 1 · 25 %; Intentó entrar con el IMSS vencido, Alcoholímetro positivo)');
ok(!/Problema con la persona/.test(p.plano), '…sin los tipos que no tuvieron ninguna');
ok(/Por empresa/.test(p.plano) && /CONSTRUCTORA DEMO 2 1/.test(p.plano) && /Sin credencial \(con su nombre\) 1/.test(p.plano), 'por empresa: CONSTRUCTORA DEMO 2 incidencias de 1 persona; sin credencial aparte');
ok(/Personas con más de una incidencia/.test(p.plano) && /00287 RAMIRO ESTEBAN VILLARREAL DUARTE CONSTRUCTORA DEMO 2 Alcoholímetro positivo · Intentó entrar con el IMSS vencido/.test(p.plano),
   'quién tiene más de una: RAMIRO (2) y de qué tipo');
const lista = p.plano.slice(p.plano.indexOf('Lista de incidencias'));
ok(/De la más antigua a la más reciente/.test(lista), 'la lista, de la más antigua a la más reciente');
const pos = ['IMSS vencido: su fecha límite para entrar es el ' + dmy(AYER), 'Prueba positiva 0.4', 'Gritó al guardia', 'Discutió en la caseta'].map(t => lista.indexOf(t));
ok(pos.every(x => x > 0) && pos.every((x, i) => !i || x > pos[i - 1]), '…en orden (09:00 el intento con el IMSS vencido, 10:30, 14:00, 22:15)');
ok(!/Fuera del periodo/.test(p.plano), '…sin la de hace 5 días');
ok(/Prueba positiva 0\.4 CASETA PUNTO 1 (?!NOCHE)/.test(lista) && /VISITANTE SIN CREDENCIAL Discutió en la caseta CASETA PUNTO 1 NOCHE/.test(lista), 'cada una con quién la reportó (la caseta de día, la de noche)');
ok(/10:30 Día/.test(lista) && /22:15 Noche/.test(lista), '…y su turno (Día, Noche)');
ok(!/Evidencia/.test(p.plano) && p.imgs === 1, 'sin la columna «Evidencia» ni fotos (la única imagen es el logo): ' + p.imgs);
ok(!/Las fotos de la caseta/.test(p.plano), '…ni la nota de las fotos');
ok(/Teléfono sin permiso 0 Ingresos registrados/.test(p.plano) && /Ingreso de teléfono sin permiso No se registraron ingresos de teléfono sin permiso en el periodo/.test(p.plano),
   'el apartado «Ingreso de teléfono sin permiso» sale aunque no haya ninguno (su cifra en 0 y «No se registraron…»)');

// ── 2b) El guardia registra un ingreso de teléfono sin permiso (INCIDENCIA → «Teléfono sin permiso») ──
r = await inc('atc-pdf-tel-0001', 'TELEFONO', '00412', 'Celular Samsung azul; se le pidió dejarlo en la caseta', AYER + ' 16:20:00');
ok(r.status === 'success', 'la caseta registra «TELEFONO»: ' + r.message);
r = await post('TABLERO_INC_PDF', 'tok-admin', periodo);
p = await pdfDe(r.url, 'tok-admin');
const apartado = p.plano.slice(p.plano.indexOf('Ingreso de teléfono sin permiso Fecha y hora'), p.plano.indexOf('Personas con más de una incidencia'));
ok(r.incidencias === 5 && /Teléfono sin permiso 1 Ingreso registrado/.test(p.plano), 'el PDF la cuenta: 5 incidencias y «Teléfono sin permiso 1»');
ok(/Ingreso de teléfono sin permiso 1 20\.0/.test(p.plano), 'por tipo: «Ingreso de teléfono sin permiso 1 · 20 %»');
ok(/16:20 Día 00412 LUCIA FERNANDA OCHOA MIRELES MONTAJES EJEMPLO Celular Samsung azul; se le pidió dejarlo en la caseta CASETA PUNTO 1/.test(apartado),
   'su apartado: cuándo, turno, ID, nombre, empresa, qué traía y quién la reportó');
ok(!/Discutió en la caseta/.test(apartado) && /Celular Samsung azul/.test(p.plano.slice(p.plano.indexOf('Lista de incidencias'))), '…sólo los teléfonos (las demás no) y también va en la lista completa');

// ── 2c) El intento de entrar en su día de descanso y un ID que no está en la base ──
r = await inc('atc-pdf-desc-0001', 'DESCANSO', '00412', 'Descanso programado: ' + dmy(AYER) + ' · Vacaciones', AYER + ' 06:05:00');
ok(r.status === 'success' && /Intentó entrar con descanso programado · LUCIA/.test(r.message), 'la caseta anota sola un intento de entrar en un día de descanso: ' + r.message);
r = await inc('atc-pdf-fuera-0001', 'PERSONA', '01105', 'Se negó a la revisión', AYER + ' 12:00:00', 'tok-punto1', 'NORMA ISELA TREVIÑO GARZA');
ok(r.status === 'success', 'y el guardia levanta una a un ID que no está en la base: ' + r.message);
r = await post('TABLERO_INC_PDF', 'tok-admin', periodo);
p = await pdfDe(r.url, 'tok-admin');
ok(r.incidencias === 7 && /Intentó entrar con descanso programado 1 14\.3/.test(p.plano) && /1 \d\d\/\d\d\/\d{4} 06:05 Día Intentó entrar con descanso programado 00412 LUCIA FERNANDA OCHOA MIRELES/.test(p.plano),
   'el PDF la cuenta con su nombre («Intentó entrar con descanso programado») y es la primera de la lista (06:05)');
ok(/12:00 Día Problema con la persona 01105 NORMA ISELA TREVIÑO GARZA No está en la base Se negó a la revisión/.test(p.plano) && /No está en la base 1 1/.test(p.plano),
   'quien no está en la base sale con el nombre que puso el guardia y, en la empresa, «No está en la base»');

// ── 2d) Con el horario del tablero (turno de noche): sólo las de esas horas ──
const todo = p.plano;
r = await post('TABLERO_INC_PDF', 'tok-admin', { ...periodo, horario: 'noche' });
p = await pdfDe(r.url, 'tok-admin');
ok(r.incidencias === 1 && r.omitidas_avba === 1 && /_NOCHE_[a-f0-9]{12}\.pdf$/.test(r.archivo || '') && p.plano.includes('INCIDENCIAS Turno de noche del ' + dmy(AYER))
   && /VISITANTE SIN CREDENCIAL/.test(p.plano) && !/RAMIRO/.test(p.plano), 'con el turno de noche: ' + r.archivo + ', sólo la de las 22:15, y se baja');

// ── 2e) El turno de cada renglón: el de la CUENTA de quien la registró, a cualquier hora (cuidado 4); sin turno (Administración), el del reloj ──
const deTurno = [await inc('atc-pdf-turno-01', 'CONDUCTA', '00287', 'Empujó la pluma', HACE2 + ' 13:00:00', 'tok-noche1'),
                 await inc('atc-pdf-turno-02', 'CONDUCTA', '00287', 'Se metió en la fila', HACE2 + ' 19:00:00'),
                 await inc('atc-pdf-turno-03', 'CONDUCTA', '00412', 'La anotó Administración', HACE2 + ' 19:30:00', 'tok-admin')];
r = await post('TABLERO_INC_PDF', 'tok-admin', { desde: HACE2, hasta: HACE2 });
p = await pdfDe(r.url, 'tok-admin');
ok(deTurno.every(x => x.status === 'success') && r.incidencias === 3 && /13:00 Noche Mala conducta 00287/.test(p.plano) && /19:00 Día Mala conducta 00287/.test(p.plano),
   'el turno es el de la cuenta: la del guardia de noche a las 13:00 dice «Noche» y la del guardia de día a las 19:00, «Día»');
ok(/19:30 Noche Mala conducta 00412/.test(p.plano), '…y la de Administración (sin turno) a las 19:30, el del reloj: «Noche»');
ok(/Turno: [^.]*cuenta[^.]*reloj \(día 05:30 a 17:30, noche 17:30 a 05:30\)/.test(p.plano), '…como dice la nota de abajo (el de la cuenta de quien la registró; sin turno, el del reloj)');
r = await post('TABLERO_INC_PDF', 'tok-admin', { desde: HACE2, hasta: AYER, horario: 'noche' });
p = await pdfDe(r.url, 'tok-admin');
ok(r.incidencias === 3 && r.omitidas_avba === 1 && /Se metió en la fila/.test(p.plano) && /La anotó Administración/.test(p.plano) && /VISITANTE SIN CREDENCIAL/.test(p.plano)
   && !/Empujó la pluma/.test(p.plano) && !/Gritó al guardia/.test(p.plano), 'el turno de noche de dos días: las de esas dos noches (19:00, 19:30 y 22:15), no las del día de en medio');

// ── 3) La planta y el cliente: el mismo PDF ──
const sinQuien = t => t.replace(/Generado el \S+ \S+ por .*? Sin las incidencias/, 'Sin las incidencias');
const deAdmin = sinQuien(todo);
r = await post('TABLERO_INC_PDF', 'tok-planta', periodo);
p = await pdfDe(r.url, 'tok-planta');
ok(r.status === 'success' && r.fotos === 0 && p.imgs === 1 && sinQuien(p.plano) === deAdmin, 'el administrador de la planta: el mismo PDF');
r = await post('TABLERO_INC_PDF', 'tok-cliente', periodo);
p = await pdfDe(r.url, 'tok-cliente');
ok(r.status === 'success' && r.fotos === 0 && p.status === 200 && p.imgs === 1 && sinQuien(p.plano) === deAdmin, 'el cliente: el mismo PDF, y lo baja');

// ── 4) Sólo el personal de AVBA ──
r = await post('TABLERO_INC_PDF', 'tok-admin', { ...periodo, personal: 'avba' });
p = await pdfDe(r.url, 'tok-admin');
ok(r.status === 'success' && /^TABLERO_AVBA_INCIDENCIAS_/.test(r.archivo) && r.incidencias === 1 && /PEDRO ALONSO GARZA TREVIÑO/.test(p.plano) && !/RAMIRO/.test(p.plano),
   'con «sólo el personal de AVBA»: TABLERO_AVBA_INCIDENCIAS_… y sólo la de PEDRO');
r = await post('CUENTA_CREAR', 'tok-admin', { usuario: 'avba.inc', nombre: 'PERSONAL DE AVBA DE PRUEBA', rol: 'AVBA', password: 'clave-de-prueba' });
r = await post('LOGIN', '', { usuario: 'avba.inc', password: 'clave-de-prueba' });
const tAvba = r.token;
r = await post('TABLERO_INC_PDF', tAvba, periodo);
p = await pdfDe(r.url, tAvba);
ok(r.status === 'success' && /^TABLERO_AVBA_INCIDENCIAS_/.test(r.archivo) && r.incidencias === 1 && p.status === 200 && r.fotos === 0,
   'la cuenta del personal de AVBA: sólo las de su gente, y lo baja');
const deTodos = (await post('TABLERO_INC_PDF', 'tok-admin', periodo)).archivo;
const bajaTodos = async tok => (await fetch(D + '?tipo=reporte&f=' + encodeURIComponent(deTodos) + '&token=' + tok)).status;
ok(await bajaTodos('tok-admin') === 200 && await bajaTodos(tAvba) === 403, 'el personal de AVBA no baja el de toda la planta (403; Administración sí)');

// ── 5) Lo que no se puede ──
r = await post('TABLERO_INC_PDF', 'tok-admin', { desde: hace(40), hasta: hace(39) });
ok(r.status === 'error' && /No se reportaron incidencias en este periodo/.test(r.message), 'un periodo sin incidencias: «' + r.message + '»');
await inc('atc-pdf-avba-0001', 'CONDUCTA', '00500', 'Sólo de AVBA', HACE3 + ' 09:00:00');
r = await post('TABLERO_INC_PDF', 'tok-admin', { desde: HACE3, hasta: HACE3 });
ok(r.status === 'error' && /sólo hay incidencias del personal de AVBA/.test(r.message), 'un periodo con sólo incidencias de AVBA: «' + r.message + '»');
r = await post('TABLERO_INC_PDF', 'tok-admin', { desde: HACE3, hasta: HACE3, personal: 'avba' });
ok(r.status === 'success' && r.incidencias === 1, '…y el de «sólo el personal de AVBA» sí la trae');
const omitido = await post('OMITIR', 'tok-admin', { fecha: HACE2, aplicar: 1, motivo: 'Pruebas' });
r = await post('TABLERO_INC_PDF', 'tok-admin', { desde: HACE2, hasta: HACE2 });
ok(omitido.status === 'success' && r.status === 'error' && /No se reportaron incidencias en este periodo/.test(r.message), 'un día omitido no cuenta: el de hace 2 días, que tenía 3, ya no trae ninguna');
for (const t of ['tok-punto1', 'tok-medico', 'tok-nomina']) {
  r = await post('TABLERO_INC_PDF', t, periodo);
  ok(r.http === 403, t + ': no (403)');
}
r = await get('TABLERO_INC_PDF', 'tok-admin', periodo);
ok(r.http === 405, 'por GET no (405): sólo POST');
r = await post('TABLERO_INC_PDF', 'tok-admin', { desde: hace(120), hasta: AYER });
ok(r.status === 'error' && /hasta 93 días/.test(r.message), 'más de 93 días: «' + r.message + '»');

// ── 6) Lo que ATC no tiene: los supervisores, con su foto de evidencia, y la vista previa de los perfiles ──
r = await post('SUP_ENLACE_NUEVO', 'tok-admin', { base: BASE });
ok(r.status === 'error' && !r.url && /no hay supervisores/.test(r.message), 'en ATC no hay enlace de supervisores: «' + r.message + '»');
r = await post('SUP_INCIDENCIA', 'tok-admin', { uid: 'atc-pdf-sup-0001', codigo: '287', tipo: 'EPP', detalle: 'Sin casco', quien: 'JUAN PEREZ DE PRUEBA', capturado: AYER + ' 09:00:00' });
ok(r.status === 'error' && /no hay supervisores/.test(r.message) && sql("SELECT COUNT(*) FROM accesos_incidencias WHERE origen = 'supervisor' OR foto <> ''") === '0',
   '…ni incidencias del supervisor: ninguna trae foto de evidencia');
r = await post('TABLERO_INC_PDF', 'tok-admin', periodo, { 'X-Vista-Previa': 'rol:CLIENTE' });
ok(r.http === 403 && r.codigo === 'VISTA_PREVIA' && !r.archivo, 'en ATC no hay vista previa de los perfiles: «como el cliente» no se genera (403)');

console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTODAS LAS PRUEBAS PASARON');
process.exit(fallas ? 1 : 0);
