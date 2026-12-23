// Lectura validada: 1) la cámara lee el ID; 2) el nombre que leyó sólo sirve para VALIDAR ese ID contra la base;
// 3) el nombre que se guarda y se muestra es siempre el de la base. Lo leído queda aparte, como evidencia
// (accesos_lecturas), y nunca como el nombre de nadie. El teléfono (js/lectura.js) decide igual que el servidor.
// Personas inventadas. El servidor «a las 12:00» de hoy (X-Prueba-Ahora).
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
const L = createRequire(import.meta.url)('../../../js/lectura.js');
const A = 'http://localhost:8794/controlaccesos-cdu/api/index.php';
const B = 'http://localhost:8794/controlaccesos-cdu/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const H = { 'X-Prueba-Ahora': `${hoy} 12:00:00` };
const get = async (accion, tok, q = {}) => (await fetch(A + '?' + new URLSearchParams({ ...q, action: accion }), { headers: { ...H, Authorization: 'Bearer ' + tok } })).json();
const post = async (accion, tok, payload = {}) => (await fetch(A, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
                                                                    body: JSON.stringify({ action: accion, payload }) })).json();
const form = async (tok, campos) => { const fd = new FormData(); for (const [k, v] of Object.entries(campos)) fd.append(k, v);
  return (await fetch(A, { method: 'POST', headers: { ...H, Authorization: 'Bearer ' + tok }, body: fd })).json(); };
const bajar = async url => Buffer.from(await (await fetch(B + url + '&token=tok-admin')).arrayBuffer());
const textoPdf = buf => execSync('pdftotext -raw - -', { input: buf }).toString().replace(/ﬁ/g, 'fi').replace(/\s+/g, ' ');
const textoXlsx = buf => execSync(`python3 -c "import zipfile,sys,io; z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())); print(' '.join(z.read(n).decode() for n in z.namelist() if n.startswith('xl/')))"`, { input: buf }).toString();

const RAMIRO = 'RAMIRO ESTEBAN VILLARREAL DUARTE', ANA = 'ANA SOFIA RUIZ PAEZ', CARLOS = 'CARLOS ALBERTO MENDEZ RIOS';
const MARIA = 'DUARTE VILLARREAL, MARIA ELENA', JOSE = 'JOSE LUIS HERNANDEZ GARCIA';
let n = 0, minuto = 0;
/** Registra una lectura como la manda la página nueva (que responde de que el nombre es de esa credencial: nombre_fiable);
 *  regresa la respuesta, el registro guardado y su lectura. */
const leer = async (codigo, nombreLeido, extra = {}) => {
  const uid = 'lec-' + String(++n).padStart(8, '0');
  const cap = `${hoy} 06:${String(10 + (minuto++ % 45)).padStart(2, '0')}:00`;
  const campos = { action: 'ACCESO_REGISTRAR', uid, tipo: 'entrada', capturado: cap, lugar: 'ACCESO', origen: 'tarjeta', codigo, persona: '', nombre_leido: nombreLeido, nombre_fiable: '1', ...extra };
  for (const k of Object.keys(campos)) if (campos[k] === undefined) delete campos[k];
  const r = await form('tok-punto1', campos);
  const [cod, nom, nota, origen] = sql(`SELECT codigo, nombre, nota, origen FROM accesos_registros WHERE uid = '${uid}'`).split('\t');
  const [res, motivo, cl, nl, sug, clave] = sql(`SELECT resultado, motivo, codigo_leido, nombre_leido, sugerido, clave FROM accesos_lecturas WHERE clase = 'R' AND uid = '${uid}'`).split('\t');
  return { r, uid, codigo: cod, nombre: nom ?? '', nota: nota ?? '', origen, resultado: res, motivo: motivo ?? '', codigo_leido: cl, nombre_leido: nl, sugerido: sug ?? '', clave };
};

(async () => {
  // ── La base del cliente (inventada): una con «APELLIDOS, NOMBRE» y dos personas que se llaman igual ──
  for (const [codigo, nombre, empresa] of [['00287', RAMIRO, 'Montajes del Golfo'], ['00412', ANA, 'Servicios Industriales'], ['00128', CARLOS, 'Montajes del Golfo'],
                                           ['00990', MARIA, 'Limpieza Total'], ['00500', JOSE, 'Andamios del Norte'], ['00777', JOSE, 'Servicios Industriales'],
                                           ['00422', 'LAURA PATRICIA GOMEZ NAVA', 'Montajes del Golfo']]) {
    const r = await post('PADRON_GUARDAR', 'tok-admin', { codigo, nombre, empresa });
    if (r.status !== 'success') ok(false, 'alta de ' + codigo + ': ' + r.message);
  }
  const copia = (await get('PADRON_CAJA', 'tok-punto1')).personas;               // la copia de la base que baja el teléfono
  /** Lo que decide el teléfono (js/lectura.js) con esa copia: debe ser lo mismo que guarda el servidor. */
  const tel = (codigo, leido, manual, fiable = true) => L.validar(copia, codigo, leido, !!manual, fiable);
  const igual = (x, t) => x.resultado === t.resultado && L.claveId(x.codigo) === t.clave;

  // 1. El nombre leído es el de ese ID: confirmado, y se guarda el nombre de la BASE (no lo leído, con su etiqueta partida)
  let x = await leer('00287', 'NONBRE RAMRO ESTEBAN VILARREAL DUARTE');
  ok(x.resultado === 'CONFIRMADO' && x.nombre === RAMIRO && x.codigo === '00287' && x.nota === '', 'el nombre leído confirma el ID: se guarda el nombre de la base');
  ok(x.nombre_leido === 'NONBRE RAMRO ESTEBAN VILARREAL DUARTE', '…y lo que leyó la cámara queda aparte, tal cual, como evidencia');
  ok(x.r.persona === RAMIRO && x.r.validacion === 'CONFIRMADO', '…la respuesta dice el nombre de la base y cómo se validó');
  ok(igual(x, tel('00287', 'NONBRE RAMRO ESTEBAN VILARREAL DUARTE')), '…y el teléfono decide lo mismo');
  // 2. Sólo el ID (no se leyó el nombre): vale el ID
  x = await leer('00412', '');
  ok(x.resultado === 'SOLO_ID' && x.nombre === ANA, 'sin nombre leído vale el ID: nombre de la base');
  // 3. «APELLIDOS, NOMBRE» en la base, «NOMBRE APELLIDOS» en la credencial: es la misma persona
  x = await leer('00990', 'MARIA ELENA DUARTE VILLARREAL');
  ok(x.resultado === 'CONFIRMADO' && x.nombre === MARIA && igual(x, tel('00990', 'MARIA ELENA DUARTE VILLARREAL')), 'un nombre «APELLIDOS, NOMBRE» de la base se confirma en el orden de la credencial');

  // 4. ID que no existe, a un dígito de alguien de la base que se llama como lo leído: es esa persona (número y nombre)
  x = await leer('06287', 'RAMIRO ESTEBAN VILLARREAL DUARTE');
  ok(x.resultado === 'CORREGIDO' && x.motivo === 'vecino' && x.codigo === '00287' && x.nombre === RAMIRO && x.codigo_leido === '06287', 'ID mal leído (06287) con su nombre: se registra a la persona correcta (00287)');
  ok(/La cámara leyó el ID 06287: por el número y el nombre es el 00287\./.test(x.nota), '…y el registro dice qué se leyó: ' + x.nota);
  ok(x.r.codigo === '00287' && igual(x, tel('06287', 'RAMIRO ESTEBAN VILLARREAL DUARTE')), '…la respuesta trae el ID correcto y el teléfono decide lo mismo');
  // 5. Sólo por el nombre NUNCA se cambia un ID: el ID leído es de Carlos y el nombre, completo, el de Ana (lejos de ese
  //    número). Se guarda con el ID leído, la nota pide revisarlo (con la sugerencia) y el guardia ve el aviso
  x = await leer('00128', 'ANA SOFIA RUIZ PAEZ');
  ok(x.resultado === 'OTRO_NOMBRE' && x.codigo === '00128' && x.nombre === CARLOS && x.sugerido === '00412', 'ID de una persona y nombre de otra, lejos de ese número: NO se cambia; queda por revisar, con la sugerencia');
  ok(/Revisar: el nombre que leyó la cámara es de otra persona \(ID 00412\)\./.test(x.nota) && x.r.validacion === 'OTRO_NOMBRE' && igual(x, tel('00128', 'ANA SOFIA RUIZ PAEZ')), '…el registro lo dice y el teléfono decide lo mismo: ' + x.nota);
  // 6. …igual si así se llaman dos personas (homónimos): se avisa, sin sugerir a nadie
  x = await leer('00128', JOSE);
  ok(x.resultado === 'OTRO_NOMBRE' && x.codigo === '00128' && x.nombre === CARLOS && x.sugerido === '' && /Revisar: el nombre que leyó la cámara es de otra persona\.$/.test(x.nota), 'homónimos: no se adivina; el ID se queda y el registro pide revisarlo');
  ok(igual(x, tel('00128', JOSE)), '…y el teléfono decide lo mismo');
  // 7. …y con homónimos, si uno solo tiene el ID a un dígito del leído, es él (número y nombre)
  x = await leer('00508', JOSE);
  ok(x.resultado === 'CORREGIDO' && x.motivo === 'vecino' && x.codigo === '00500' && igual(x, tel('00508', JOSE)), 'homónimos: decide el número (00508 → 00500)');
  // 8. Un nombre leído que no se parece al de ese ID ni es el de nadie: vale el ID, queda la duda anotada (sin avisos)
  x = await leer('00128', 'PEDRO PARAMO GOMEZ SOLIS');
  ok(x.resultado === 'DUDA' && x.codigo === '00128' && x.nombre === CARLOS && x.nota === '' && igual(x, tel('00128', 'PEDRO PARAMO GOMEZ SOLIS')), 'nombre leído que no es de nadie: vale el ID y no se cambia nada');
  // 9. El nombre a medias (sólo el primer renglón: los nombres de pila) confirma su ID, pero NO alcanza para cambiar un ID:
  //    muchas personas comparten sus nombres de pila. Queda la sugerencia.
  x = await leer('00287', 'RAMIRO ESTEBAN');
  ok(x.resultado === 'CONFIRMADO', 'el nombre a medias de ese ID lo confirma');
  x = await leer('06412', 'ANA SOFIA RU');
  ok(x.resultado === 'FUERA' && x.codigo === '06412' && x.nombre === '' && x.sugerido === '00412' && igual(x, tel('06412', 'ANA SOFIA RU')), 'número a un dígito y el nombre a medias: NO se cambia (queda la sugerencia)');
  x = await leer('00128', 'RAMIRO ESTEBAN');
  ok(x.resultado === 'DUDA' && x.codigo === '00128' && igual(x, tel('00128', 'RAMIRO ESTEBAN')), 'un nombre a medias de alguien lejos de ese número: nada cambia');
  x = await leer('07499', 'ANA SOFIA RU');
  ok(x.resultado === 'FUERA' && x.codigo === '07499' && x.nombre === '' && x.sugerido === '', '…ni el de un ID que no existe, lejos de ese número');
  x = await leer('00413', 'ANA SOFIA RUIZ PAEZ');
  ok(x.resultado === 'CORREGIDO' && x.codigo === '00412' && x.nombre === ANA, 'un ID que no existe, a un dígito, con su nombre completo: es ella');
  // Lo más común con números seguidos: la cámara confunde un dígito (5 por 6, 1 por 2…) y ese ID es de OTRA persona de la base.
  // El nombre completo dice de quién es la credencial: número y nombre → es ella, no la vecina
  x = await leer('00422', 'ANA SOFIA RUIZ PAEZ');
  ok(x.resultado === 'CORREGIDO' && x.motivo === 'vecino' && x.codigo === '00412' && x.nombre === ANA && x.codigo_leido === '00422' && igual(x, tel('00422', 'ANA SOFIA RUIZ PAEZ')),
     'el ID leído es el de la vecina (00422) y el nombre el de Ana: se registra a Ana (00412), no a la vecina');
  x = await leer('00422', 'LAURA PATRICIA GOMEZ NAVA');
  ok(x.resultado === 'CONFIRMADO' && x.codigo === '00422', '…y la vecina, con su propio nombre, queda con su ID');
  // …con el nombre a medias no se cambia: se guarda con el ID leído y se pide revisarlo (con la sugerencia)
  x = await leer('00422', 'ANA SOFIA RUIZ');
  ok(x.resultado === 'OTRO_NOMBRE' && x.codigo === '00422' && x.sugerido === '00412' && /Revisar: .* \(ID 00412\)/.test(x.nota) && igual(x, tel('00422', 'ANA SOFIA RUIZ')), 'ID de la vecina con el nombre de Ana a medias: no se cambia; queda por revisar');
  // El lector de la app puede entregar el nombre de la credencial ANTERIOR: si la página no responde de que el nombre es de
  // esta credencial (una página anterior, o la nueva cuando duda), el nombre no cambia nada
  x = await leer('00422', 'ANA SOFIA RUIZ PAEZ', { nombre_fiable: undefined });
  ok(x.resultado === 'DUDA' && x.codigo === '00422' && x.nombre === 'LAURA PATRICIA GOMEZ NAVA' && x.sugerido === '00412' && x.nota === '' && igual(x, tel('00422', 'ANA SOFIA RUIZ PAEZ', false, false)),
     'un nombre del que no se responde (pudo ser el de quien pasó antes) NO cambia el ID ni avisa: queda la duda anotada');
  // 10. ID que no está en la base: NO se guarda lo leído como nombre (queda vacío) y lo leído está aparte
  x = await leer('07001', 'ALER GIAS NEGADAS');
  ok(x.resultado === 'FUERA' && x.nombre === '' && x.codigo === '07001' && x.nombre_leido === '', 'ID fuera de la base: el registro queda SIN nombre, y lo leído que no es un nombre (el renglón de las alergias) no se guarda');
  const fuera = await leer('07002', 'NOMIBRE LUCIA FERNANDEZ SOTO');
  ok(fuera.resultado === 'FUERA' && fuera.nombre === '' && igual(fuera, tel('07002', 'NOMIBRE LUCIA FERNANDEZ SOTO')), 'persona nueva (no está en la base): sin nombre guardado');
  // 11. Sólo por el nombre NO se cambia un ID que no existe (puede ser alguien nuevo que se llama igual): se sugiere
  x = await leer('07003', CARLOS);
  ok(x.resultado === 'FUERA' && x.codigo === '07003' && x.nombre === '' && x.sugerido === '00128' && igual(x, tel('07003', CARLOS)), 'ID que no existe con el nombre de alguien de la base, lejos de su número: no se cambia, se sugiere');
  // 12. Un ID escrito a mano no se corrige solo
  x = await leer('00287', 'ANA SOFIA RUIZ PAEZ', { origen: 'manual', nota: 'ID escrito a mano · la cámara leía «0|0287»' });
  ok(x.resultado === 'MANUAL' && x.codigo === '00287' && x.nombre === RAMIRO && x.nota === 'ID escrito a mano · la cámara leía «0|0287»' && igual(x, tel('00287', 'ANA SOFIA RUIZ PAEZ', true)), 'ID escrito a mano: se respeta (nombre de la base de ese ID)');
  x = await leer('06412', 'ANA SOFIA RUIZ PAEZ', { origen: 'manual' });
  ok(x.resultado === 'FUERA' && x.codigo === '06412' && x.nombre === '', 'ID escrito a mano que no está en la base: tampoco se cambia');

  // 13. La misma credencial se lee mal igual: si ese ID leído ya se corrigió (número y nombre), después vale aunque no se lea el nombre
  x = await leer('06287', '', { tipo: 'salida' });
  ok(x.resultado === 'CORREGIDO' && x.motivo === 'anterior' && x.codigo === '00287' && /como en sus lecturas anteriores/.test(x.nota), 'la salida del mismo ID mal leído, sin nombre: va a la misma persona que su entrada');
  x = await leer('06999', '');
  ok(x.resultado === 'FUERA' && x.codigo === '06999', '…un ID que nunca se ha corregido no se toca');
  x = await leer('06287', 'PEDRO PARAMO GOMEZ SOLIS', { tipo: 'salida' });
  ok(x.resultado === 'FUERA' && x.codigo === '06287' && x.nombre === '', '…y si ahora se lee el nombre de alguien más, tampoco: ya no es la misma credencial');
  // Un ID que SÍ puede ser de alguien nuevo (un poco arriba de los de la base) no hereda una corrección: puede ser otra persona
  x = await leer('01128', CARLOS);
  ok(x.resultado === 'CORREGIDO' && x.motivo === 'vecino' && x.codigo === '00128', 'ID un poco arriba de los de la base, con el nombre completo de su vecino: número y nombre');
  x = await leer('01128', '');
  ok(x.resultado === 'FUERA' && x.codigo === '01128', '…pero ese mismo ID sin nombre no se supone de nadie: puede ser una persona nueva');

  // 14. El teléfono ya había corregido el ID con su copia de la base: queda anotado qué leyó la cámara
  x = await leer('00287', '', { codigo_leido: '010287' });
  ok(x.resultado === 'CORREGIDO' && x.motivo === 'telefono' && x.codigo === '00287' && x.codigo_leido === '010287' && /La cámara leyó el ID 010287: con la base, es el 00287\./.test(x.nota), 'corrección hecha en el teléfono: se guarda con el ID correcto y lo que leyó la cámara');
  // …pero si el ID que leyó la cámara existe en la base de ahora (la copia del teléfono era vieja), decide el servidor
  x = await leer('00287', 'ANA SOFIA RUIZ PAEZ', { codigo_leido: '00412' });
  ok(x.resultado === 'CONFIRMADO' && x.codigo === '00412' && x.nombre === ANA && x.r.codigo === '00412', 'copia vieja en el teléfono: el servidor decide con su base');

  // 15. Una página anterior (sin «nombre_leido») manda lo leído en «persona»: se valida igual y tampoco se guarda como nombre
  x = await leer('07005', undefined, { persona: 'NONBRE OCTAVIO RENATO', nombre_leido: undefined, nombre_fiable: undefined });
  ok(x.resultado === 'FUERA' && x.nombre === '' && x.nombre_leido === 'NONBRE OCTAVIO RENATO', 'página anterior, ID fuera de la base: lo leído ya no queda como nombre');
  x = await leer('06128', undefined, { persona: CARLOS, nombre_leido: undefined, nombre_fiable: undefined });
  ok(x.resultado === 'FUERA' && x.codigo === '06128' && x.nombre === '' && x.sugerido === '00128', 'página anterior, ID mal leído con su nombre: al registrar no se cambia (queda la sugerencia; los reportes lo identifican)');
  x = await leer('00412', undefined, { persona: ANA, nombre_leido: undefined, nombre_fiable: undefined });
  ok(x.resultado === 'SOLO_ID' && x.nombre === ANA && x.nombre_leido === '', 'página anterior, ID de la base con el nombre de la base: no es evidencia (vale el ID)');

  // ── Lo que se ve ──
  let r = await get('LISTAR_ACCESOS', 'tok-admin', { turnos: `${hoy}-D`, limite: 200 });
  const fila = uid => r.registros.find(z => z.uid === uid) || {};
  ok(fila(fuera.uid).persona === 'LUCIA FERNANDEZ SOTO' && fila(fuera.uid).en_base === false, 'lista del turno: quien no está en la base sale con lo leído (limpio) y marcado como «no está en la base»');
  ok(r.registros.filter(z => z.codigo === '07001').every(z => z.persona === '' && z.en_base === false), '…y lo que no es un nombre («ALER GIAS…») no sale');
  ok(r.registros.filter(z => z.codigo === '00287').every(z => z.persona === RAMIRO && z.en_base === true), '…los de la base, con su nombre de la base');
  ok(!JSON.stringify(r.registros.map(z => z.persona)).match(/NONBRE|NOMIBRE|ALER GIAS/), '…ningún nombre con restos de la credencial');
  r = await get('ACCESOS_EN_PLANTA', 'tok-admin');
  const dentro = id => (r.personas || []).find(z => z.id === id) || {};
  ok(dentro('07002').nombre === 'LUCIA FERNANDEZ SOTO' && dentro('07002').en_base === false && dentro('00412').nombre === ANA && dentro('00412').en_base === true, 'En planta: nombre de la base, o lo leído marcado');
  ok(!(r.personas || []).some(z => z.id === '06287'), '…el ID mal leído no aparece como otra persona dentro: su entrada quedó en el 00287');
  r = await get('ACCESOS_PERSONA', 'tok-admin', { id: '07002' });
  ok(r.nombre === 'LUCIA FERNANDEZ SOTO' && r.en_base === false, 'movimientos por ID de quien no está en la base: lo leído, marcado');
  r = await get('PADRON_FALTANTES', 'tok-admin');
  const falta = c => (r.ids || []).find(z => z.codigo === c) || {};
  ok(falta('07002').nombre === 'LUCIA FERNANDEZ SOTO' && falta('07001').nombre === '' && falta('07005').nombre === 'OCTAVIO RENATO', 'IDs leídos que no están en la base: lo leído ya limpio');
  ok(falta('07003').sugerido === '00128' && falta('07003').parece === CARLOS && falta('07003').es === '', '…con la sugerencia de quién podría ser (sólo por el nombre)');
  ok(!(r.ids || []).some(z => z.codigo === '00508' || z.codigo === '00413'), '…los IDs que se corrigieron al registrar ya no están en esa lista');
  ok(falta('06128').es === '00128' && falta('06128').parece === CARLOS, '…y el ID mal leído que no se cambió al registrar sale como «es el 00128» (número y nombre)');
  r = await get('TABLERO', 'tok-cliente', { desde: hoy, hasta: hoy });
  ok(r.status === 'success' && r.kpis.fuera_base >= 4, 'tablero: cuenta a quienes no están en la base (' + r.kpis.fuera_base + ')');
  // …y las lecturas que se corrigieron al registrar y las que quedaron por revisar (las cifras exactas del día, sólo registros)
  const nLec = res => Number(sql(`SELECT COUNT(*) FROM accesos_lecturas WHERE clase = 'R' AND resultado = '${res}' AND capturado LIKE '${hoy}%'`));
  const nCorr = nLec('CORREGIDO'), nRev = nLec('OTRO_NOMBRE'), aviso = [].concat(r.aviso_base || []).join(' ');
  ok(nCorr >= 2 && nRev >= 1 && r.kpis.lecturas_corregidas === nCorr && r.kpis.lecturas_revisar === nRev, `tablero: ${r.kpis.lecturas_corregidas} lecturas corregidas y ${r.kpis.lecturas_revisar} por revisar (en la base: ${nCorr} y ${nRev})`);
  ok(new RegExp('En ' + nCorr + ' lecturas la cámara leyó mal el ID y se corrigieron').test(aviso) && new RegExp(nRev + (nRev === 1 ? ' lectura queda' : ' lecturas quedan') + ' por revisar').test(aviso), 'tablero: el aviso lo dice: ' + aviso.slice(0, 400));
  r = await post('TABLERO_EXCEL', 'tok-cliente', { desde: hoy, hasta: hoy });
  let t = textoXlsx(await bajar(r.url));
  ok(/LUCIA FERNANDEZ SOTO \(leído por la cámara\)/.test(t) && !/NONBRE|NOMIBRE|ALER GIAS/.test(t), 'Excel del tablero: lo leído, limpio y con su nota');
  r = await post('ACCESOS_PDF_DATOS', 'tok-admin', { turno: `${hoy}-D` });
  t = textoPdf(await bajar(r.url));
  ok(/LUCIA FERNANDEZ SOTO \(leído por la cámara\)/.test(t) && /RAMIRO ESTEBAN VILLARREAL DUARTE/.test(t) && !/NONBRE|NOMIBRE|ALER GIAS/.test(t), 'PDF de datos del turno: nombres de la base; lo leído, limpio y con su nota');

  // ── Incidencias: la misma validación con ID; sin ID, el nombre que escribió el guardia ──
  // En una incidencia el guardia ve el ID en la ventana (su teléfono ya lo validó) y lo acepta: el servidor NO lo cambia
  r = await form('tok-punto1', { action: 'ACCESO_INCIDENCIA', uid: 'lec-inc-0001', incidencia: 'CONDUCTA', capturado: `${hoy} 09:00:00`, codigo: '00412', codigo_leido: '06412', persona: ANA, nombre_leido: 'ANA SOFIA RUIZ PAEZ', nombre_fiable: '1', origen: 'tarjeta' });
  ok(r.status === 'success' && sql("SELECT CONCAT(codigo, '|', nombre) FROM accesos_incidencias WHERE uid = 'lec-inc-0001'") === '00412|' + ANA
     && sql("SELECT CONCAT(resultado, '|', codigo_leido) FROM accesos_lecturas WHERE clase = 'I' AND uid = 'lec-inc-0001'") === 'CORREGIDO|06412', 'incidencia que el teléfono ya corrigió (06412 → 00412): queda en esa persona, con lo que leyó la cámara');
  r = await form('tok-punto1', { action: 'ACCESO_INCIDENCIA', uid: 'lec-inc-0004', incidencia: 'CONDUCTA', capturado: `${hoy} 09:02:00`, codigo: '00413', persona: '', nombre_leido: 'ANA SOFIA RUIZ PAEZ', nombre_fiable: '1', origen: 'tarjeta' });
  ok(r.status === 'success' && sql("SELECT CONCAT(codigo, '|', nombre) FROM accesos_incidencias WHERE uid = 'lec-inc-0004'") === '00413|'
     && sql("SELECT CONCAT(resultado, '|', sugerido) FROM accesos_lecturas WHERE clase = 'I' AND uid = 'lec-inc-0004'") === 'FUERA|00412', 'el servidor no cambia el ID de una incidencia (el guardia vio otro): sólo deja la sugerencia');
  r = await form('tok-punto1', { action: 'ACCESO_INCIDENCIA', uid: 'lec-inc-0002', incidencia: 'CONDUCTA', capturado: `${hoy} 09:05:00`, codigo: '07002', persona: 'LUCIA FERNANDEZ', nombre_leido: '', origen: 'manual' });
  ok(r.status === 'success' && sql("SELECT nombre FROM accesos_incidencias WHERE uid = 'lec-inc-0002'") === 'LUCIA FERNANDEZ', 'incidencia de quien no está en la base: se queda el nombre que escribió el guardia');
  r = await form('tok-punto1', { action: 'ACCESO_INCIDENCIA', uid: 'lec-inc-0003', incidencia: 'CONDUCTA', capturado: `${hoy} 09:10:00`, persona: 'VISITANTE SIN CREDENCIAL' });
  ok(r.status === 'success' && sql("SELECT nombre FROM accesos_incidencias WHERE uid = 'lec-inc-0003'") === 'VISITANTE SIN CREDENCIAL'
     && sql("SELECT COUNT(*) FROM accesos_lecturas WHERE uid = 'lec-inc-0003'") === '0', 'incidencia sin credencial: el nombre escrito, sin lectura');

  // ── Lo que no cambia ──
  // Un reenvío (mismo uid) no vuelve a validar ni duplica la lectura
  r = await form('tok-punto1', { action: 'ACCESO_REGISTRAR', uid: fuera.uid, tipo: 'entrada', codigo: '07002', persona: '', nombre_leido: 'OTRA COSA DISTINTA', origen: 'tarjeta' });
  ok(r.duplicado === true && sql(`SELECT COUNT(*) FROM accesos_lecturas WHERE uid = '${fuera.uid}'`) === '1', 'un reenvío no duplica el registro ni su lectura');
  // Al eliminar el registro se va su lectura
  const idFuera = sql(`SELECT id FROM accesos_registros WHERE uid = '${fuera.uid}'`);
  r = await post('ACCESO_ELIMINAR', 'tok-admin', { id: +idFuera });
  ok(r.status === 'success' && sql(`SELECT COUNT(*) FROM accesos_lecturas WHERE uid = '${fuera.uid}'`) === '0', 'al eliminar un registro se elimina su lectura');
  // La salida que da Administración no pasa por la cámara: nombre de la base, sin lectura
  r = await post('ACCESOS_DAR_SALIDA', 'tok-admin', { id: '00412' });
  ok(r.status === 'success' && sql("SELECT CONCAT(nombre, '|', origen) FROM accesos_registros WHERE codigo = '00412' AND tipo = 'salida' ORDER BY id DESC LIMIT 1") === ANA + '|admin'
     && sql("SELECT COUNT(*) FROM accesos_lecturas l JOIN accesos_registros a ON a.uid = l.uid WHERE a.origen = 'admin'") === '0', 'salida dada por Administración: nombre de la base y sin lectura');
  // Cuando la persona nueva se da de alta, todo lo suyo (también lo de antes) sale con su nombre de la base
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '07003', nombre: 'CARLOS ALBERTO MENDEZ RIOS', empresa: 'Andamios del Norte' });
  r = await get('LISTAR_ACCESOS', 'tok-admin', { turnos: `${hoy}-D`, limite: 200 });
  ok(r.registros.filter(z => z.codigo === '07003').every(z => z.persona === 'CARLOS ALBERTO MENDEZ RIOS' && z.en_base === true), 'al dar de alta a la persona nueva, sus registros de antes salen con su nombre de la base');
  // La sesión de Administración sabe cuántas personas tiene la base (para avisar si está vacía); la caseta no
  r = await get('SESION', 'tok-admin');
  ok(r.base_personal === 8, 'la sesión de Administración dice cuántas personas tiene la base (' + r.base_personal + ')');
  r = await get('SESION', 'tok-punto1');
  ok(r.base_personal === undefined, '…la del guardia no');

  console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
