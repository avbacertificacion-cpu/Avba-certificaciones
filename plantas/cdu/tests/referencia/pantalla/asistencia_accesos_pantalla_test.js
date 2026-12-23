// La asistencia automática de CDU, en pantalla (asistencia.html): lo que la caseta le registra a cada colaborador —con su QR DE AVBA (90001…,
// lo recibe al darlo de alta o al guardar su ficha) o con el CARNET DEL CLIENTE que tenga ligado (AVBA-0302)— sale solo en el pase de lista
// («entró a las…», «sin entrada», los avisos) y en la semana, con «SE». Quien llega por el Excel de altas todavía no tiene su QR: su carnet
// seguro se liga solo y lo dudoso se elige en «Ligar credenciales»; a quien ya tiene su QR no se le liga nada solo. En la ficha, «Carnet del
// cliente (opcional)» liga, cambia o quita un carnet sin tocar su QR.
// API real local, con personas inventadas; el reloj fijo a las 12:00 de hoy en el navegador y en el servidor (X-Prueba-Ahora). El alta con su
// QR, «Darles su QR de AVBA» y apagar los carnets: cdu_asistencia_pantalla_test.js; separado por turno: asistencia_turno_dn_pantalla_test.js.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const B = 'http://localhost:8794/controlaccesos-cdu/';
const A = B + 'api/index.php';
const D = __dirname + '/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const dia = n => new Date(new Date(hoy + 'T12:00:00Z').getTime() + n * 86400e3).toISOString().slice(0, 10);
const AYER = dia(-1), ANTIER = dia(-2), D10 = dia(-10);
const AHORA = `${hoy} 12:00:00`;
const post = async (accion, tok, payload = {}, ahora = AHORA) => (await fetch(A, {
  method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Prueba-Ahora': ahora, Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload })
})).json();
let n = 0;
const reg = (tipo, cap, codigo, mas = {}) => sql(`INSERT INTO accesos_registros (uid,tipo,fecha,capturado,recibido,lugar,usuario,usuario_nombre,turno_fecha,turno,nombre,codigo,origen)
  VALUES ('pant-${++n}','${tipo}','${cap.slice(0, 10)}','${cap}','${mas.recibido || cap}','ACCESO','punto1','PUNTO 1','${cap.slice(0, 10)}','D','','${codigo}','${mas.origen || 'tarjeta'}')`);
const sesion = (s) => `if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_cdu_sesion', JSON.stringify(${JSON.stringify(s)})); sessionStorage.setItem('ya', '1'); }`;
const llave = u => 'L' + require('crypto').createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);
const fila = (p, nombre) => p.locator('#lista .col', { hasText: nombre });
const liga = (p, nombre) => p.locator('#lg-res .liga', { hasText: nombre });
// Se espera a lo que se comprueba (hasta 10 s), no un tiempo fijo
const hasta = async (p, f, ms = 10000) => { for (const t = Date.now(); Date.now() - t < ms;) { if (await f()) return true; await p.waitForTimeout(100); } return false; };
const dice = (p, sel, re) => hasta(p, async () => re.test((await p.textContent(sel)) || ''));

(async () => {
  // ── La planta y su personal, dado de alta hace diez días: tres en Colaboradores (cada quien con su QR de AVBA) y cuatro con el Excel de altas
  //    (sin su QR todavía); y la base del cliente, donde casi todos tienen también su carnet ──
  const PLANTA = (await post('ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'CDU' })).id;
  const alta = async (numero, nombre, puesto, turno) => { const r = await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { numero, nombre, planta_id: PLANTA, puesto, turno }, `${D10} 12:00:00`); return [r.id, r.qr_propio]; };
  const [N1, QR1] = await alta('101', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'Supervisores de seguridad', 'D');
  const [, QR2] = await alta('102', 'LUCIA MENDEZ RIOS', 'Control de acceso', 'N');
  const [N3, QR3] = await alta('103', 'PEDRO VEGA CRUZ', 'Punto de hidratación', '');
  const altas = new FormData();
  altas.append('action', 'ASIS_IMPORTAR'); altas.append('modo', 'aplicar');
  altas.append('archivo', new Blob([['NOMBRE,N-ALTA,PUESTO,PLANTA', 'JOSE LUIS RAMOS,104,PARAMEDICOS,CDU',          // en la base del cliente viene con su segundo apellido
    'HUGO ARMANDO SALAS PINEDA,105,CONTROL DE ACCESO,CDU',                                                              // dos carnets con su nombre que entran los mismos días
    'CARLOS IVAN NAVA SOTO,106,PUNTO DE HIDRATACION,CDU',                                                               // no está en la base del cliente
    'NORMA ISELA TREVIÑO GARZA,107,CONTROL DE ACCESO,CDU'].join('\n')], { type: 'text/csv' }), 'altas.csv');         // un solo carnet con su mismo nombre
  await fetch(A, { method: 'POST', headers: { 'X-Prueba-Ahora': `${D10} 12:00:00`, Authorization: 'Bearer tok-nomina' }, body: altas });
  const [N4, N5] = ['104', '105'].map(x => +sql(`SELECT id FROM asis_colaboradores WHERE numero = '${x}'`));
  const AV = 'AVBA INSPECTIONS';
  for (const [codigo, nombre, empresa] of [['AVBA-0287', 'VILLARREAL DUARTE, RAMIRO ESTEBAN', AV], ['AVBA-0288', 'LUCIA MENDEZ RIOS', AV], ['AVBA-0289', 'PEDRO VEGA CRUZ', AV], ['AVBA-0290', 'NORMA ISELA TREVIÑO GARZA', AV],
       ['AVBA-0302', 'JOSE LUIS RAMOS ORTEGA', AV], ['AVBA-0312', 'HUGO ARMANDO SALAS PINEDA', AV], ['AVBA-0313', 'HUGO ARMANDO SALAS PINEDA', AV], ['AVBA-0150', 'OCTAVIO BELTRAN MEJIA', 'MONTAJES DEL GOLFO']])
    await post('PADRON_GUARDAR', 'tok-admin', { codigo, nombre, empresa });
  for (const d of [dia(-4), dia(-3)]) for (const c of ['00312', '00313']) reg('entrada', `${d} 06:00:00`, c);
  await post('ASIS_CUENTA_EDITAR', 'tok-nomina', { id: +sql("SELECT id FROM usuarios WHERE usuario = 'lista1'"), plantas: [PLANTA] });

  const b = await chromium.launch();
  const nuevo = async (ancho, alto, ses, movil, hora = '12:00:00') => {
    const ctx = await b.newContext({ viewport: { width: ancho, height: alto }, isMobile: !!movil, hasTouch: !!movil, timezoneId: 'America/Mexico_City', extraHTTPHeaders: { 'X-Prueba-Ahora': `${hoy} ${hora}` } });
    await ctx.addInitScript(sesion(ses));
    const p = await ctx.newPage();
    await p.clock.setFixedTime(new Date(`${hoy}T${hora}-06:00`));
    const errores = []; p.on('pageerror', e => errores.push(e.message));
    return { ctx, p, errores };
  };

  // ══ Computadora: quien administra la asistencia ══
  const adm = await nuevo(1280, 900, { token: 'tok-nomina', rol: 'NOMINA', usuario: 'nomina', nombre: 'NOMINA AVBA', llave_envio: llave('nomina') });
  const a = adm.p;
  const dialogos = []; let aceptar = true;
  a.on('dialog', d => { dialogos.push(d.message()); aceptar ? d.accept() : d.dismiss(); });
  ok([QR1, QR2, QR3].join() === '90001,90002,90003' && sql("SELECT GROUP_CONCAT(CONCAT(clave, '|', origen, '|', LEFT(desde, 10)) ORDER BY clave) FROM asis_credenciales") === `90001|propia|${D10},90002|propia|${D10},90003|propia|${D10}`,
     'antes de abrir la asistencia: tres con su QR de AVBA, que cuenta desde su alta; los del Excel de altas, sin nada');
  await a.goto(B + 'asistencia.html'); await a.waitForSelector('#t-listas .card h2');
  // Al abrirla se liga solo el carnet seguro (uno solo con su mismo nombre, de la empresa de la mayoría) de quien no tiene su QR
  const lunesD10 = (() => { const t = new Date(D10 + 'T12:00:00Z'); return new Date(t.getTime() - ((t.getUTCDay() + 6) % 7) * 86400e3).toISOString().slice(0, 10); })();
  ok(sql("SELECT GROUP_CONCAT(CONCAT(clave, '|', origen, '|', LEFT(desde, 10), '|', usuario)) FROM asis_credenciales WHERE origen <> 'propia'") === `290|auto|${lunesD10}|automatica`,
     'al abrir la asistencia se liga solo el carnet de NORMA (AVBA-0290), desde el inicio de la semana de su alta; a los que ya tienen su QR no se les liga nada, aunque su carnet esté en la base');
  await a.click('#pestanas button[data-v=colab]'); await a.waitForSelector('#c-lista .reng');
  ok(/4 colaboradores no tienen su QR de AVBA/.test(await a.textContent('#c-cred-aviso')) && await a.textContent('#c-dar') === 'Darles su QR de AVBA (4)', 'Colaboradores avisa cuántos no tienen su QR de AVBA y dónde dárselo');
  const reng = nombre => a.locator('#c-lista .reng', { hasText: nombre });
  ok(/QR AVBA 90001/.test(await reng('RAMIRO').textContent()) && !/Carnet del cliente/.test(await reng('RAMIRO').textContent())
     && /Sin QR de AVBA · Carnet del cliente 00290/.test(await reng('NORMA').textContent()) && /Sin QR de AVBA/.test(await reng('CARLOS').textContent()), 'cada colaborador dice su QR y, aparte, su carnet del cliente');
  await a.click('#c-ligar'); await dice(a, '#lg-res', /colaboradores activos/);
  const res = () => a.textContent('#lg-res');
  ok(/7 colaboradores activos · 8 personas en la base de credenciales/.test(await res()) && /1 credencial se ligó sola: una sola credencial con su mismo nombre, de AVBA INSPECTIONS/.test(await res())
     && /Elige tú: hay duda, marca la credencial de cada uno \(2\)/.test(await res()) && /No los encontramos en la base de credenciales[^(]*\(1\)/.test(await res())
     && /Ya tienen su credencial ligada \(4\)/.test(await res()) && !/Listos para ligar/.test(await res()),
     '«Ligar credenciales», con los 8 carnets del cliente (los QR de AVBA no son de su base): 1 se ligó solo, 2 para elegir, 1 que no está y 4 que ya tienen');
  const ligados = a.locator('#lg-res details', { hasText: 'Ya tienen su credencial ligada' });
  await ligados.locator('summary').click();
  ok(/NORMA ISELA TREVIÑO GARZA · credencial 00290 se ligó sola/.test(await ligados.textContent())
     && /RAMIRO ESTEBAN VILLARREAL DUARTE · credencial 90001 — hay otra credencial con su nombre: si también es suya, agrégala en su ficha/.test(await ligados.textContent()),
     'de cada uno dice la suya; a quien tiene su QR de AVBA le avisa que en la base hay un carnet con su nombre');
  ok(!(await liga(a, 'JOSE LUIS').locator('input[type=checkbox]').isChecked()) && /nombre parecido/.test(await liga(a, 'JOSE LUIS').textContent()) && /no es exactamente igual/.test(await liga(a, 'JOSE LUIS').textContent())
     && /Sin lecturas en la caseta en los últimos 60 días/.test(await liga(a, 'JOSE LUIS').textContent()),
     'un nombre parecido no viene marcado y lo dice (con el ID, el nombre y la empresa de la base, y si se ha usado, sin fechas)');
  ok((await liga(a, 'HUGO').locator('input[type=radio]').count()) === 3 && await liga(a, 'HUGO').locator('input[type=radio][data-k=""]').isChecked() && /son dos personas/.test(await liga(a, 'HUGO').textContent()),
     'dos carnets que entran los mismos días: sólo se puede elegir uno (o ninguno por ahora)');
  ok(!/OCTAVIO/.test(await res()) && /CARLOS IVAN NAVA SOTO/.test(await a.locator('#lg-res details', { hasText: 'No los encontramos' }).textContent()), 'de la base del cliente no se enseña a nadie más');
  ok(await a.isHidden('#lg-guardar'), 'sin nada marcado no hay nada que guardar');
  await a.screenshot({ path: D + 'asis_ligar.png', fullPage: true });
  await liga(a, 'JOSE LUIS').locator('input[type=checkbox]').check();
  ok((await a.textContent('#lg-guardar')) === 'Guardar 1 credencial' && await a.isVisible('#lg-campo-desde') && (await a.inputValue('#lg-desde')) <= hoy,
     'al marcar al del nombre parecido el botón dice cuántas se van a ligar, y desde qué día cuentan');
  await liga(a, 'JOSE LUIS').locator('input[type=checkbox]').uncheck();
  ok(await a.isHidden('#lg-guardar'), 'y al desmarcarlo ya no hay nada que guardar');
  // La que se ligó sola cuenta desde el lunes de la semana del alta; si la caseta ya registraba antes de cargar la lista, «Contar desde
  // antes…» mueve ese día hacia atrás (los QR de AVBA no se mueven: cuentan desde que se dieron)
  const ddmm = f => f.slice(8, 10) + '/' + f.slice(5, 7);
  ok(new RegExp('Lo que la caseta les registra cuenta desde el [^ ]+ ' + ddmm(lunesD10)).test(await res()) && await a.isVisible('#lg-antes') && await a.isHidden('#lg-auto'),
     'dice desde cuándo cuenta la que se ligó sola (el lunes de la semana del alta) y ofrece contar desde antes');
  await a.click('#lg-antes');
  ok(await a.isVisible('#lg-auto') && (await a.getAttribute('#lg-auto-desde', 'max')) < lunesD10, 'al tocarlo pide el día (uno anterior al que ya cuenta)');
  await a.fill('#lg-auto-desde', dia(-20)); await a.click('#lg-auto-ok');
  ok(await dice(a, '#lg-res', new RegExp('cuenta desde el [^ ]+ ' + ddmm(dia(-20)))) && /1 credencial que se ligó sola cuenta ahora desde el/.test(await a.textContent('#toast'))
     && sql("SELECT GROUP_CONCAT(CONCAT(clave, '|', LEFT(desde, 10)) ORDER BY clave) FROM asis_credenciales") === `290|${dia(-20)},90001|${D10},90002|${D10},90003|${D10}`,
     'al aplicar, cuenta desde ese día y la revisión lo dice: ' + await a.textContent('#toast'));
  await a.click('#lg-cerrar');
  ok(await a.isHidden('#c-ligas') && /4 colaboradores no tienen su QR de AVBA/.test(await a.textContent('#c-cred-aviso')), 'al cerrar, la lista de colaboradores sigue igual');

  // ── En la ficha: el carnet del cliente (su QR de AVBA lo pone el sistema al guardar) ──
  const editar = async nombre => { await reng(nombre).locator('button[data-c]').click(); await a.waitForSelector('#f-colab:not([hidden])'); };
  const guardar = async (hecho) => { await a.click('#fc-guardar'); await hasta(a, hecho); };
  await editar('CARLOS IVAN');
  ok(await a.textContent('#fc-l-cred') === 'Carnet del cliente (opcional)' && /No es su número de empleado/.test(await a.textContent('#f-colab')) && /Al guardar recibe su QR de AVBA/.test(await a.textContent('#fc-qr'))
     && await a.isHidden('#fc-campo-desde') && await a.isHidden('#fc-quita'), 'la ficha pide el carnet del cliente (no el número de empleado) y dice que al guardar recibe su QR de AVBA');
  await a.fill('#fc-cred', '150');
  ok(await a.isVisible('#fc-campo-desde'), 'al escribir un carnet pregunta desde cuándo cuenta');
  await guardar(() => a.isVisible('#fc-err'));
  ok(/es de otra persona en la base de credenciales/.test(await a.textContent('#fc-err')) && !/OCTAVIO/.test(await a.textContent('#fc-err')) && !dialogos.length
     && sql("SELECT COUNT(*) FROM personal WHERE nombre = 'CARLOS IVAN NAVA SOTO'") === '0', 'el carnet de alguien que se llama distinto no se liga (ni se dice de quién es) y no se guarda nada: tampoco su QR');
  // HALLAZGO: el número escrito como viene impreso en el carnet («AVBA-0302») no lo acepta: «El ID de la credencial lleva sólo números (el del recuadro
  // azul)…». El recuadro azul es de la credencial de ATC y en CDU, en las demás pantallas, «AVBA-0302» y «0302» son lo mismo.
  //   await a.fill('#fc-cred', 'AVBA-0302'); … ok(se liga igual que con 00302)
  await a.click('#fc-cancelar');
  // Un nombre parecido: pregunta enseñando los dos nombres y, al aceptar, lo liga (y le da su QR)
  await editar('JOSE LUIS');
  await a.fill('#fc-cred', '0302'); await a.fill('#fc-desde', D10);
  aceptar = false;
  await guardar(() => a.isVisible('#fc-err'));
  ok(dialogos.length === 1 && /«JOSE LUIS RAMOS ORTEGA» \(AVBA INSPECTIONS\)/.test(dialogos[0]) && /«JOSE LUIS RAMOS»/.test(dialogos[0]) && sql(`SELECT COUNT(*) FROM asis_credenciales WHERE colaborador_id = ${N4}`) === '0',
     'un nombre parecido se pregunta enseñando los dos nombres; si se cancela no se liga');
  aceptar = true;
  await guardar(() => a.isHidden('#f-colab'));
  ok(dialogos.length === 2 && sql(`SELECT GROUP_CONCAT(CONCAT(clave, '|', origen, '|', LEFT(desde, 10)) ORDER BY clave) FROM asis_credenciales WHERE colaborador_id = ${N4}`) === `302|elegida|${D10},90004|propia|${hoy}`
     && /Su QR de AVBA es el 90004/.test(await a.textContent('#toast')), 'al aceptar queda ligado (anotado como elegido), desde el día que se puso, y al guardar su ficha recibió su QR de AVBA (90004)');
  dialogos.length = 0;
  await dice(a, '#c-lista', /QR AVBA 90004/);
  await editar('HUGO ARMANDO');
  await a.fill('#fc-cred', '00312'); await a.fill('#fc-desde', D10);
  await guardar(() => a.isHidden('#f-colab'));
  ok(sql(`SELECT GROUP_CONCAT(CONCAT(clave, '|', origen, '|', LEFT(desde, 10)) ORDER BY clave) FROM asis_credenciales WHERE colaborador_id = ${N5}`) === `312|igual|${D10},90005|propia|${hoy}` && !dialogos.length, 'con el mismo nombre se liga sin preguntar');
  await dice(a, '#c-lista', /QR AVBA 90005/);
  await editar('HUGO ARMANDO');
  ok((await a.inputValue('#fc-cred')) === '00312' && /Su QR de AVBA: 90005/.test(await a.textContent('#fc-qr')), 'la ficha muestra su QR de AVBA y, aparte, su carnet');
  await a.fill('#fc-cred', '00313');
  ok(await a.isVisible('#fc-quita') && /Le quitas la credencial 00312/.test(await a.textContent('#fc-quita')) && await a.isVisible('#fc-campo-desde'), 'al cambiar el carnet pregunta si el anterior ya no lo usa o nunca fue suyo');
  await a.check('input[name=fc-quita][value="1"]');
  await guardar(() => a.isHidden('#f-colab'));
  ok(sql(`SELECT GROUP_CONCAT(CONCAT(clave, ':', IFNULL(vigente, 'no'), ':', nota) ORDER BY id) FROM asis_credenciales WHERE colaborador_id = ${N5}`) === '312:no:anulada,90005:1:,313:1:', '«nunca fue suya»: el anterior queda anulado y el nuevo ligado; su QR de AVBA sigue igual');
  // Un colaborador nuevo con dos carnets: el de su mismo nombre se liga; el de nombre parecido queda pendiente y su ficha se abre con los dos puestos
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: 'AVBA-0340', nombre: 'SARA INES CORTES VEGA', empresa: AV });
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: 'AVBA-0341', nombre: 'SARA INES CORTES VEGA MORALES', empresa: AV });
  await a.click('#c-nuevo'); await a.waitForSelector('#f-colab:not([hidden])');
  await a.fill('#fc-numero', '140'); await a.fill('#fc-nombre', 'SARA INES CORTES VEGA'); await a.fill('#fc-puesto', 'Punto de hidratación'); await a.selectOption('#fc-planta', String(PLANTA)); await a.fill('#fc-cred', '0340, 0341');
  dialogos.length = 0;
  await guardar(() => a.isVisible('#fc-err'));
  const SARA = +sql("SELECT id FROM asis_colaboradores WHERE numero = '140'");
  ok(SARA > 0 && sql(`SELECT GROUP_CONCAT(clave ORDER BY clave) FROM asis_credenciales WHERE colaborador_id = ${SARA} AND vigente = 1`) === '340,90006' && await a.isVisible('#f-colab')
     && (await a.inputValue('#fc-cred')) === '00340, 00341' && await a.isHidden('#fc-quita') && /ya se agregó, pero su credencial 00341 todavía no se ligó/.test(await a.textContent('#fc-err')) && !dialogos.length,
     'colaborador nuevo: se agrega con su QR (90006) y el carnet de su mismo nombre; el dudoso queda pendiente y su ficha se abre con los dos puestos (sin quitarle el que ya tiene)');
  await guardar(() => a.isHidden('#f-colab'));
  ok(dialogos.length === 1 && /«SARA INES CORTES VEGA MORALES»/.test(dialogos[0]) && sql(`SELECT GROUP_CONCAT(CONCAT(clave, ':', origen) ORDER BY clave) FROM asis_credenciales WHERE colaborador_id = ${SARA} AND vigente = 1`) === '340:igual,341:elegida,90006:propia',
     'al guardar pregunta por el dudoso enseñando los dos nombres y, confirmado, quedan los dos ligados');
  dialogos.length = 0;
  ok(!adm.errores.length, 'sin errores de JavaScript en la administración' + (adm.errores.length ? ': ' + adm.errores.join(' | ') : ''));

  // ── Lo que registra la caseta ──
  reg('entrada', `${hoy} 06:05:00`, QR1);
  reg('entrada', `${hoy} 07:10:00`, QR3, { origen: 'manual' });
  reg('entrada', `${AYER} 17:40:00`, QR2);                             // LUCIA, turno de noche de ayer
  reg('salida', `${AYER} 17:45:00`, '00302');                          // JOSE LUIS, con su carnet del cliente: no se le leyó la entrada

  // ══ Teléfono: quien pasa lista ══
  const tel = await nuevo(390, 844, { token: 'tok-lista1', rol: 'ASISTENCIA', usuario: 'lista1', nombre: 'LISTA PLANTA NORTE', llave_envio: llave('lista1') }, true);
  const p = tel.p; p.on('dialog', d => d.accept());
  await p.goto(B + 'asistencia.html'); await p.waitForSelector('#lista .col');
  ok(await p.isVisible('#nota-auto') && await p.isHidden('#aviso-cred'), 'el pase de lista explica que la caseta marca sola a quien tiene credencial');
  let t = await fila(p, 'RAMIRO').textContent();
  ok(/entró a las 06:05/.test(t) && /Por la caseta/.test(t) && await fila(p, 'RAMIRO').locator('button[data-e=A]').getAttribute('aria-pressed') === 'true', 'RAMIRO, con su QR de AVBA: «entró a las 06:05 · Por la caseta», ya en «Asistió»');
  ok(/entró a las 07:10/.test(await fila(p, 'PEDRO').textContent()) && /ID escrito a mano/.test(await fila(p, 'PEDRO').textContent()), 'PEDRO: lo anota si el ID se escribió a mano en la caseta');
  ok(/todavía no pasa su credencial por la caseta/.test(await fila(p, 'LUCIA').textContent()), 'LUCIA tiene su QR y hoy todavía no lo pasa');
  ok(/Sin credencial: pásale lista/.test(await fila(p, 'CARLOS').textContent()), 'CARLOS no tiene QR ni carnet: hay que pasarle lista');
  ok(/2\s*Asistieron\s*0\s*No asistieron\s*6\s*Sin marcar/.test(await p.textContent('#cifras')), 'las cifras cuentan a los que marcó la caseta');
  ok(await p.evaluate(() => document.scrollingElement.scrollWidth <= 390), 'sin desplazamiento a lo ancho en el teléfono');
  await p.screenshot({ path: D + 'asis_caseta_lista.png', fullPage: true });
  // Tocar «Asistió» a quien ya marcó la caseta (sin nada que revisar) no hace nada
  await fila(p, 'RAMIRO').locator('button[data-e=A]').click(); await p.waitForTimeout(1200);
  ok(sql('SELECT COUNT(*) FROM asis_marcas') === '0', 'tocar «Asistió» a quien ya marcó la caseta no crea una marca');
  // Lo regresaron: se le marca «No asistió» después de su entrada
  await fila(p, 'RAMIRO').locator('button[data-e=F]').click(); await hasta(p, async () => /marcó LISTA/.test(await fila(p, 'RAMIRO').textContent()));
  t = await fila(p, 'RAMIRO').textContent();
  ok(sql(`SELECT estado FROM asis_marcas WHERE colaborador_id = ${N1}`) === 'F' && /marcó LISTA PLANTA NORTE/.test(t) && /la caseta registró su entrada a las 06:05/.test(t)
     && /Se le marcó «No asistió» y la caseta registró su entrada a las 06:05/.test(t), 'si se le marca «No asistió» después, gana lo marcado, se sigue viendo su entrada y se avisa');
  // PEDRO trae algo que revisar (ID escrito a mano): tocar «Asistió» lo confirma a mano
  await fila(p, 'PEDRO').locator('button[data-e=A]').click(); await hasta(p, async () => /marcó LISTA/.test(await fila(p, 'PEDRO').textContent()));
  ok(sql(`SELECT estado FROM asis_marcas WHERE colaborador_id = ${N3}`) === 'A' && /marcó LISTA PLANTA NORTE/.test(await fila(p, 'PEDRO').textContent()), 'una asistencia de la caseta con algo que revisar se puede confirmar a mano');
  // Ayer
  await p.click('.dias button[data-d="-1"]'); await dice(p, '#lista', /entró a las 17:40/);
  ok(/entró a las 17:40/.test(await fila(p, 'LUCIA').textContent()) && /salió a las 17:45/.test(await fila(p, 'JOSE LUIS').textContent()) && /sin entrada registrada/.test(await fila(p, 'JOSE LUIS').textContent()),
     'ayer: la entrada del turno de noche, y la salida de la tarde (con el carnet del cliente) de quien no registró su entrada');
  ok(/Sin entrada/.test(await fila(p, 'RAMIRO').textContent()) && /no pasó su credencial por la caseta/.test(await fila(p, 'RAMIRO').textContent()), 'un día pasado sin nada de quien ya tenía su QR: «Sin entrada»');
  await p.screenshot({ path: D + 'asis_caseta_ayer.png', fullPage: true });
  // ── Sin señal: la lista del teléfono es de las 12:00 y la caseta registra a HUGO a las 12:10 ──
  await p.click('.dias button[data-d="0"]'); await hasta(p, async () => /marcó LISTA/.test(await fila(p, 'RAMIRO').textContent())); await p.waitForTimeout(500);
  await tel.ctx.setOffline(true); await p.evaluate(() => window.dispatchEvent(new Event('offline')));
  ok(/sin señal: no se sabe si ya pasó su credencial por la caseta/.test(await fila(p, 'HUGO').textContent()), 'sin señal no se afirma que «todavía no pasa su credencial»: no se sabe');
  reg('entrada', `${hoy} 12:10:00`, '90005');
  await p.clock.setFixedTime(new Date(`${hoy}T12:30:00-06:00`));
  await fila(p, 'HUGO').locator('button[data-e=F]').click(); await p.waitForTimeout(600);
  ok(/Por enviar/.test(await fila(p, 'HUGO').textContent()), 'se le marca «No asistió» a ciegas (queda por enviar)');
  await tel.ctx.setExtraHTTPHeaders({ 'X-Prueba-Ahora': `${hoy} 12:30:00` });
  await tel.ctx.setOffline(false); await p.evaluate(() => window.dispatchEvent(new Event('online')));
  await hasta(p, async () => /entró a las 12:10/.test(await fila(p, 'HUGO').textContent()));
  t = await fila(p, 'HUGO').textContent();
  ok(sql(`SELECT CONCAT(m.estado, '|', v.visto) FROM asis_marcas m JOIN asis_marcas_vio v ON v.uid = m.uid WHERE m.colaborador_id = ${N5}`) === `F|${hoy} 12:00:00`
     && /entró a las 12:10/.test(t) && /Por la caseta/.test(t) && /sin tener a la vista su entrada a las 12:10/.test(t) && await fila(p, 'HUGO').locator('button[data-e=A]').getAttribute('aria-pressed') === 'true',
     'al volver la señal cuenta lo que registró la caseta (la falta se marcó sin verlo) y se avisa');
  ok(!tel.errores.length, 'sin errores de JavaScript en el teléfono' + (tel.errores.length ? ': ' + tel.errores.join(' | ') : ''));
  // Pasada la medianoche, el turno de noche de ayer sigue trabajando: la lista de «hoy» lo dice
  const noche = await nuevo(390, 844, { token: 'tok-lista1', rol: 'ASISTENCIA', usuario: 'lista1', nombre: 'LISTA PLANTA NORTE', llave_envio: llave('lista1') }, true, '00:30:00');
  await noche.p.goto(B + 'asistencia.html'); await noche.p.waitForSelector('#lista .col');
  ok(/entró ayer a las 17:40 por la caseta: ese turno ya contó ayer/.test(await fila(noche.p, 'LUCIA').textContent()) && !noche.errores.length, 'a las 00:30: LUCIA «entró ayer a las 17:40: ese turno ya contó ayer»');

  // ══ La semana ══
  await a.click('#pestanas button[data-v=semana]'); await a.waitForSelector('#s-tabla table');
  await a.fill('#s-desde', ANTIER); await a.dispatchEvent('#s-desde', 'change');
  await dice(a, '#s-revisar', /Para revisar/);
  const tabla = await a.textContent('#s-tabla');
  ok(/Sin entrada/.test(tabla) && (await a.locator('#s-tabla td.SE').count()) > 0 && (await a.locator('#s-tabla td.A.auto').count()) === 3 && /Sin entrada/.test(await a.textContent('#s-resumen')),
     'la semana: «SE» en los días sin entrada, fondo azul en lo que salió de la caseta, y su columna');
  const rev = await a.textContent('#s-revisar');
  ok(/Para revisar \(3\)/.test(rev) && /HUGO ARMANDO SALAS PINEDA: LISTA PLANTA NORTE le marcó «No asistió» a las 12:30 sin tener a la vista su entrada a las 12:10/.test(rev) && /RAMIRO ESTEBAN VILLARREAL DUARTE: Se le marcó «No asistió» y la caseta registró su entrada a las 06:05/.test(rev) && /JOSE LUIS RAMOS: Asistencia por la caseta: salió a las 17:45 · sin entrada registrada/.test(rev),
     'y debajo, lo que conviene revisar antes de pagar');
  ok((await a.locator('#s-tabla td.rev').count()) === 3, 'esas celdas van marcadas con una raya');
  await a.screenshot({ path: D + 'asis_caseta_semana.png', fullPage: true });
  // A quien administra, el pase de lista le dice cuántos siguen sin credencial
  await a.click('#pestanas button[data-v=lista]'); await a.waitForSelector('#lista .col');
  ok(await a.isVisible('#aviso-cred') && /1 colaborador de esta planta todavía no tiene ligada su credencial/.test(await a.textContent('#aviso-cred')), 'a quien administra, el pase de lista le recuerda cuántos siguen sin credencial (CARLOS)');
  ok(!adm.errores.length, 'sin errores de JavaScript' + (adm.errores.length ? ': ' + adm.errores.join(' | ') : ''));

  await b.close();
  console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
