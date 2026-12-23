// El nombre que se muestra es el de la base del personal según el ID, no el que leyó la cámara: también en los
// registros que se hicieron antes de que la persona estuviera en la base. Pantallas, Excel y PDF. Datos inventados.
// El servidor «a las 12:00» de hoy (X-Prueba-Ahora).
import { execSync } from 'node:child_process';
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
const bajar = async url => Buffer.from(await (await fetch(B + url + '&token=tok-admin')).arrayBuffer());
// En orden de lectura (los nombres largos se parten en dos renglones de la celda) y con «fi» en dos letras
const textoPdf = buf => execSync('pdftotext -raw - -', { input: buf }).toString().replace(/\ufb01/g, 'fi');
const textoXlsx = buf => execSync(`python3 -c "import zipfile,sys,io; z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())); print(' '.join(z.read(n).decode() for n in z.namelist() if n.startswith('xl/worksheets/')))"`, { input: buf }).toString();
let n = 0;
const reg = (tipo, hora, codigo, nombre) => sql(`INSERT INTO accesos_registros (uid,tipo,fecha,capturado,recibido,lugar,usuario,usuario_nombre,turno_fecha,turno,nombre,codigo,origen)
  VALUES ('nom${++n}','${tipo}','${hoy}','${hoy} ${hora}',NOW(),'ACCESO','punto1','CASETA PUNTO 1','${hoy}','D','${nombre}','${codigo}','tarjeta')`);

// Lo que la cámara leyó (con las rayas de la impresora) antes de que estas personas estuvieran en la base
const LEIDO_287 = 'RAMRO ESTEBAN VILARREAL DUAR', LEIDO_412 = 'ANA SOFA RUZ PAE', LEIDO_999 = 'PERSONA NO ESTA EN BASE';
const BASE_287 = 'RAMIRO ESTEBAN VILLARREAL DUARTE', BASE_412 = 'ANA SOFIA RUIZ PAEZ';

(async () => {
  reg('entrada', '06:10:00', '00287', LEIDO_287);
  reg('salida', '10:00:00', '00287', LEIDO_287);
  reg('entrada', '06:20:00', '00412', LEIDO_412);                    // sigue dentro
  reg('entrada', '06:30:00', '00999', LEIDO_999);                    // no está en la base: se queda lo leído
  sql(`INSERT INTO accesos_incidencias (uid,tipo,detalle,fecha,capturado,recibido,turno_fecha,turno,codigo,nombre,usuario,usuario_nombre)
       VALUES ('nom-inc1','CONDUCTA','Prueba','${hoy}','${hoy} 08:00:00',NOW(),'${hoy}','D','00412','${LEIDO_412}','punto1','CASETA PUNTO 1')`);
  // Sin la base cargada, el tablero y el PDF lo avisan
  let r0 = await get('TABLERO', 'tok-cliente', { desde: hoy, hasta: hoy });
  ok(r0.kpis.base_vacia === true && r0.kpis.fuera_base === 3, 'sin la base: el tablero avisa que la base está vacía');
  r0 = await post('TABLERO_PDF', 'tok-cliente', { desde: hoy, hasta: hoy, graficas: [] });
  ok(/La base del personal está vacía/.test(textoPdf(await bajar(r0.url)).replace(/\s+/g, ' ')), '…y el PDF también');
  // Después se carga la base (o se agregan a mano en Personal y permisos)
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: BASE_287, empresa: 'Montajes del Golfo', cargo: 'Soldador' });
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '412', nombre: BASE_412, empresa: 'Servicios Industriales' });
  // Una toma del servicio médico de antes de que estuviera en la base
  sql(`INSERT INTO medico_tomas (uid,fecha,capturado,recibido,codigo,clave,nombre,empresa,en_base,sistolica,diastolica,categoria,calculado,resultado,usuario,usuario_nombre)
       VALUES ('nom-med1','${hoy}','${hoy} 07:00:00',NOW(),'00287','287','${LEIDO_287}','',0,120,80,'NORMAL','A','A','medico','ENF. LAURA MEDINA')`);

  // ── Lista del turno ──
  let r = await get('LISTAR_ACCESOS', 'tok-admin', { turnos: `${hoy}-D`, limite: 100 });
  const por = c => r.registros.filter(x => x.codigo === c).map(x => x.persona);
  ok(por('00287').length === 2 && por('00287').every(x => x === BASE_287), 'lista del turno: el nombre de la base para 00287 (entrada y salida)');
  ok(por('00412')[0] === BASE_412, 'lista del turno: 00412 con el nombre de la base (aunque el ID en la base no lleva ceros)');
  ok(por('00999')[0] === LEIDO_999, 'lista del turno: quien no está en la base conserva lo que se leyó');
  ok(r.incidencias.length === 1 && r.incidencias[0].persona === BASE_412, 'incidencias del turno: el nombre de la base');
  // ── En planta, avisos y movimientos por ID ──
  r = await get('ACCESOS_EN_PLANTA', 'tok-admin');
  const dentro = Object.fromEntries((r.personas || r.en_planta || r.dentro || []).map(x => [x.id, x.nombre]));
  ok(dentro['00412'] === BASE_412 && dentro['00999'] === LEIDO_999, 'En planta: nombre de la base (y lo leído de quien no está)');
  r = await get('ACCESOS_PERSONA', 'tok-admin', { id: '287' });
  ok(r.nombre === BASE_287, 'movimientos por ID: el nombre de la base');
  r = await get('ACCESOS_PERSONA', 'tok-admin', { id: '412' });
  ok(r.nombre === BASE_412 && r.incidencias[0].persona === BASE_412, '…también en sus incidencias');
  // ── Tablero, su Excel y su PDF ──
  r = await get('TABLERO', 'tok-cliente', { desde: hoy, hasta: hoy });
  const enTablero = JSON.stringify(r);
  ok(enTablero.includes(BASE_287) && enTablero.includes(BASE_412) && !enTablero.includes(LEIDO_287) && !enTablero.includes(LEIDO_412), 'tablero: sólo nombres de la base');
  const p287 = r.top_personas.find(x => x.id === '00287'), p999 = r.top_personas.find(x => x.id === '00999') || r.en_planta.find(x => x.id === '00999'), d412 = r.en_planta.find(x => x.id === '00412');
  ok(p287.empresa === 'MONTAJES DEL GOLFO' && p287.en_base === true && d412.empresa === 'SERVICIOS INDUSTRIALES' && p999.en_base === false && p999.empresa === '',
     'tablero: la empresa de la base (y quien no está en la base, marcado)');
  ok(r.kpis.base_vacia === false && r.kpis.fuera_base === 1 && r.incidencias[0].empresa === 'SERVICIOS INDUSTRIALES', 'tablero: 1 persona fuera de la base; las incidencias también traen la empresa');
  r = await post('TABLERO_EXCEL', 'tok-cliente', { desde: hoy, hasta: hoy });
  let t = textoXlsx(await bajar(r.url));
  ok(t.includes(BASE_287) && t.includes(BASE_412) && !t.includes(LEIDO_287) && !t.includes(LEIDO_412), 'Excel del tablero: sólo nombres de la base');
  ok(t.includes('>Empresa<') && t.includes('MONTAJES DEL GOLFO') && t.includes('No está en la base'), 'Excel del tablero: columna Empresa (y «No está en la base»)');
  r = await post('TABLERO_PDF', 'tok-cliente', { desde: hoy, hasta: hoy, graficas: [] });
  t = textoPdf(await bajar(r.url)).replace(/\s+/g, ' ');
  ok(/RAMIRO ESTEBAN/.test(t) && !/RAMRO/.test(t) && !/SOFA RUZ/.test(t), 'PDF del tablero: sólo nombres de la base');
  ok(/Empresa/.test(t) && /MONTAJES DEL GOLFO/.test(t) && /De las 3 personas del periodo, 1 no está en la base del personal/.test(t) && /PERSONA NO ESTA EN BASE \(leído por la cámara\)/.test(t), 'PDF del tablero: la empresa y el aviso de quien no está en la base');
  // ── PDF de datos del turno ──
  r = await post('ACCESOS_PDF_DATOS', 'tok-admin', { turno: `${hoy}-D` });
  t = textoPdf(await bajar(r.url)).replace(/\s+/g, ' ');
  ok(r.status === 'success' && /RAMIRO ESTEBAN/.test(t) && /ANA SOFIA RUIZ/.test(t) && !/RAMRO/.test(t) && !/SOFA RUZ/.test(t), 'PDF de datos del turno: sólo nombres de la base');
  ok(/Empresa/.test(t) && /MONTAJES DEL GOLFO/.test(t) && /SERVICIOS/.test(t) && /INDUSTRIALES/.test(t) && /No está en la base/.test(t) && /1 de 3 personas del turno no están en la base/.test(t), 'PDF de datos del turno: con la empresa de la base y el aviso');
  // ── Servicio médico ──
  r = await get('MEDICO_LISTAR', 'tok-medico', { fecha: hoy });
  const tm = r.tomas.find(x => x.uid === 'nom-med1');
  ok(tm && tm.nombre === BASE_287 && tm.empresa === 'MONTAJES DEL GOLFO' && tm.en_base === true, 'servicio médico: nombre y compañía de la base');
  r = await post('MEDICO_EXCEL', 'tok-cliente', { desde: hoy, hasta: hoy });
  t = textoXlsx(await bajar(r.url));
  ok(t.includes(BASE_287) && !t.includes(LEIDO_287), 'Excel del servicio médico: el nombre de la base');

  // ── Lo leído, limpio; IDs mal leídos identificados por número y nombre; aviso por tipo ──
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00500', nombre: 'Mario Alberto Soto Pineda', empresa: 'Gruas del Norte' });
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00501', nombre: 'Mario Alberto Soto Pineda', empresa: 'Gruas del Norte' });
  reg('entrada', '07:00:00', '00500', 'MARIO SOTO'); reg('entrada', '07:01:00', '00501', 'MARIO SOTO');    // el mismo nombre con dos IDs
  reg('entrada', '07:10:00', '04412', 'NONBRE ANA SOFIA RUIZ PAEZ');                   // el 00412 con un dígito mal leído
  reg('entrada', '07:20:00', '00550', 'NOMIBRE JULIAN ANDRES CASTANEDA OROZCO');       // alguien nuevo: ID más alto que la base
  reg('entrada', '07:30:00', '00100', 'LUCIA MENDEZ RIOS');                            // un ID que falta en la base
  reg('entrada', '07:40:00', '21100', 'ALER GIAS NEGADAS');                            // un ID que no existe; lo «leído» es el renglón de alergias
  r = await get('TABLERO', 'tok-cliente', { desde: hoy, hasta: hoy });
  const k2 = r.kpis, dd = Object.fromEntries(r.en_planta.map(x => [x.id, x]));
  ok(k2.fuera_base === 4 && k2.fuera_nuevos === 1 && k2.fuera_huecos === 1 && k2.fuera_mal === 2 && k2.corregidos === 1 && k2.max_id_base === 501,
     `por tipo: ${k2.fuera_nuevos} nuevo, ${k2.fuera_huecos} que falta en la base, ${k2.fuera_mal} mal leídos, ${k2.corregidos} identificado`);
  ok(dd['04412'].nombre === BASE_412 + ' (ID mal leído: es el 00412, que ya aparece en la lista)' && dd['04412'].empresa === 'SERVICIOS INDUSTRIALES',
     'el ID mal leído se identifica por el número y el nombre: ' + dd['04412'].nombre);
  ok(dd['00550'].nombre === 'JULIAN ANDRES CASTANEDA OROZCO' && dd['21100'].nombre === '' && dd['00550'].en_base === false,
     'lo leído sin la etiqueta «NOMBRE»; el renglón de alergias no es un nombre');
  ok(k2.dobles.length === 1 && k2.dobles[0] === '00500 y 00501', 'el mismo nombre y empresa con dos IDs: ' + k2.dobles.join(', '));
  const av = (r.aviso_base || []).join(' ');
  ok(/De las 9 personas del periodo, 4 no están/.test(av) && /falta dar de alta/.test(av) && /revisa el Excel/.test(av) && /no existe/.test(av)
     && /se identificó por el número y el nombre/.test(av) && /00500 y 00501/.test(av), 'el aviso de la pantalla: ' + av.slice(0, 120) + '…');
  r = await post('TABLERO_PDF', 'tok-cliente', { desde: hoy, hasta: hoy, graficas: [] });
  t = textoPdf(await bajar(r.url)).replace(/\s+/g, ' ');
  ok(/ID mal leído: es el 00412/.test(t) && /CASTANEDA OROZCO \(leído por la cámara\)/.test(t) && !/NONBRE|NOMIBRE|ALER GIAS/.test(t) && /falta dar de alta/.test(t),
     'PDF del tablero: el ID mal leído, lo leído marcado y limpio, y el aviso por tipo');
  r = await post('TABLERO_EXCEL', 'tok-cliente', { desde: hoy, hasta: hoy });
  t = textoXlsx(await bajar(r.url));
  ok(t.includes('falta dar de alta') && t.includes('(leído por la cámara)') && !t.includes('ALER GIAS'), 'Excel del tablero: el aviso en el Resumen y lo leído marcado');
  r = await post('ACCESOS_PDF_DATOS', 'tok-admin', { turno: `${hoy}-D` });
  t = textoPdf(await bajar(r.url)).replace(/\s+/g, ' ');
  ok(/ID mal leído: es el 00412/.test(t) && /\(leído por la cámara\)/.test(t) && !/NONBRE|NOMIBRE|ALER GIAS/.test(t) && /se identificaron por el número y el nombre/.test(t),
     'PDF de datos del turno: lo mismo');
  r = await get('LISTAR_ACCESOS', 'tok-admin', { turnos: `${hoy}-D`, limite: 100 });
  ok(r.registros.find(x => x.codigo === '21100').persona === '' && r.registros.find(x => x.codigo === '00550').persona === 'JULIAN ANDRES CASTANEDA OROZCO',
     'la lista del turno también muestra lo leído limpio');

  // Lo que se guardó no se toca: lo que leyó la cámara se queda en el registro
  ok(sql("SELECT COUNT(*) FROM accesos_registros WHERE nombre LIKE 'RAMRO%'") === '2', 'en la base de datos se conserva lo que leyó la cámara (no se reescribe)');
  console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
