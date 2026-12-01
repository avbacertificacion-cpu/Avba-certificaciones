// Pantalla de la asistencia automática (asistencia.html): ligar la credencial de cada colaborador, ver en el pase de
// lista lo que registró la caseta («entró a las…», «sin entrada», los avisos) y la semana con «SE». API real local,
// con personas inventadas. El reloj fijo a las 12:00 de hoy en el navegador y en el servidor (X-Prueba-Ahora).
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const B = 'http://localhost:8794/';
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
const sesion = (s) => `if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_sesion', JSON.stringify(${JSON.stringify(s)})); sessionStorage.setItem('ya', '1'); }`;
const llave = u => 'L' + require('crypto').createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);
const fila = (p, nombre) => p.locator('#lista .col', { hasText: nombre });
const liga = (p, nombre) => p.locator('#lg-res .liga', { hasText: nombre });

(async () => {
  // ── Dos plantas, sus colaboradores (dados de alta hace diez días) y la base de credenciales del cliente ──
  const NORTE = (await post('ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'Planta Norte' })).id;
  const alta = async (numero, nombre, puesto) => (await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { numero, nombre, planta_id: NORTE, puesto }, `${D10} 12:00:00`)).id;
  const N1 = await alta('101', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'Soldador');
  const N2 = await alta('102', 'LUCIA MENDEZ RIOS', '');
  const N3 = await alta('103', 'PEDRO VEGA CRUZ', 'Ayudante');
  const N4 = await alta('104', 'JOSE LUIS RAMOS', '');                    // en la base viene con su segundo apellido
  const N5 = await alta('105', 'HUGO ARMANDO SALAS PINEDA', '');          // dos credenciales con su nombre que entran los mismos días
  const N6 = await alta('106', 'CARLOS IVAN NAVA SOTO', '');              // no está en la base de credenciales
  const AV = 'AVBA INSPECCIONES';
  for (const [codigo, nombre, empresa] of [['00287', 'VILLARREAL DUARTE, RAMIRO ESTEBAN', AV], ['00288', 'LUCIA MENDEZ RIOS', AV], ['00289', 'PEDRO VEGA CRUZ', AV],
       ['00302', 'JOSE LUIS RAMOS ORTEGA', AV], ['00312', 'HUGO ARMANDO SALAS PINEDA', AV], ['00313', 'HUGO ARMANDO SALAS PINEDA', AV], ['00150', 'OCTAVIO BELTRAN MEJIA', 'MONTAJES DEL GOLFO']])
    await post('PADRON_GUARDAR', 'tok-admin', { codigo, nombre, empresa });
  for (const d of [dia(-4), dia(-3)]) for (const c of ['00312', '00313']) reg('entrada', `${d} 06:00:00`, c);
  await post('ASIS_CUENTA_EDITAR', 'tok-nomina', { id: +sql("SELECT id FROM usuarios WHERE usuario = 'lista1'"), plantas: [NORTE] });

  const b = await chromium.launch();
  const nuevo = async (ancho, alto, ses, movil, hora = '12:00:00') => {
    const ctx = await b.newContext({ viewport: { width: ancho, height: alto }, isMobile: !!movil, hasTouch: !!movil, timezoneId: 'America/Mexico_City', extraHTTPHeaders: { 'X-Prueba-Ahora': `${hoy} ${hora}` } });
    await ctx.addInitScript(sesion(ses));
    const p = await ctx.newPage();
    await p.clock.setFixedTime(new Date(`${hoy}T${hora}-06:00`));
    const errores = []; p.on('pageerror', e => errores.push(e.message));
    return { ctx, p, errores };
  };

  // ══ Computadora: quien administra la asistencia liga las credenciales ══
  const adm = await nuevo(1280, 900, { token: 'tok-nomina', rol: 'NOMINA', usuario: 'nomina', nombre: 'NOMINA AVBA', llave_envio: llave('nomina') });
  const a = adm.p;
  const dialogos = []; let aceptar = true;
  a.on('dialog', d => { dialogos.push(d.message()); aceptar ? d.accept() : d.dismiss(); });
  ok(sql('SELECT COUNT(*) FROM asis_credenciales') === '0', 'antes de abrir la asistencia nadie tiene su credencial ligada');
  await a.goto(B + 'asistencia.html'); await a.waitForTimeout(1200);
  // Al abrirla, las seguras (una sola credencial con su mismo nombre, de la empresa de la mayoría) se ligan solas
  const lunesD10 = (() => { const t = new Date(D10 + 'T12:00:00Z'); return new Date(t.getTime() - ((t.getUTCDay() + 6) % 7) * 86400e3).toISOString().slice(0, 10); })();
  ok(sql('SELECT COUNT(*) FROM asis_credenciales WHERE vigente = 1') === '3' && sql(`SELECT CONCAT(origen, '|', LEFT(desde, 10), '|', usuario) FROM asis_credenciales WHERE colaborador_id = ${N1}`) === `auto|${lunesD10}|automatica`,
     'al abrir la asistencia las 3 seguras se ligan solas, desde el inicio de la semana de su alta');
  await a.click('#pestanas button[data-v=colab]'); await a.waitForTimeout(1000);
  ok(await a.isVisible('#c-cred-aviso') && /3 colaboradores no tienen ligada su credencial de acceso/.test(await a.textContent('#c-cred-aviso')), 'Colaboradores avisa cuántos no tienen su credencial ligada y dónde ligarlas');
  ok((await a.locator('#c-lista .reng', { hasText: 'Sin credencial' }).count()) === 3 && (await a.locator('#c-lista .reng', { hasText: 'Credencial 00287' }).count()) === 1,
     'cada colaborador dice su credencial (o «Sin credencial»)');
  await a.click('#c-ligar'); await a.waitForTimeout(1200);
  const res = () => a.textContent('#lg-res');
  ok(/6 colaboradores activos · 7 personas en la base de credenciales/.test(await res()) && /3 credenciales se ligaron solas: una sola credencial con su mismo nombre, de AVBA INSPECCIONES/.test(await res())
     && /Elige tú: hay duda, marca la credencial de cada uno \(2\)/.test(await res()) && /No los encontramos en la base de credenciales[^(]*\(1\)/.test(await res())
     && /Ya tienen su credencial ligada \(3\)/.test(await res()) && !/Listos para ligar/.test(await res()),
     'la revisión: 3 se ligaron solas, 2 para elegir y 1 que no está en la base');
  await a.locator('#lg-res details', { hasText: 'Ya tienen su credencial ligada' }).locator('summary').click();
  ok(/RAMIRO ESTEBAN VILLARREAL DUARTE · credencial 00287 se ligó sola/.test(await a.locator('#lg-res details', { hasText: 'Ya tienen su credencial ligada' }).textContent()), 'cada una dice que se ligó sola');
  ok(!(await liga(a, 'JOSE LUIS').locator('input[type=checkbox]').isChecked()) && /nombre parecido/.test(await liga(a, 'JOSE LUIS').textContent()) && /no es exactamente igual/.test(await liga(a, 'JOSE LUIS').textContent())
     && /Sin lecturas en la caseta en los últimos 60 días/.test(await liga(a, 'JOSE LUIS').textContent()),
     'un nombre parecido no viene marcado y lo dice (con el ID, el nombre y la empresa de la base, y si se ha usado, sin fechas)');
  ok((await liga(a, 'HUGO').locator('input[type=radio]').count()) === 3 && await liga(a, 'HUGO').locator('input[type=radio][data-k=""]').isChecked() && /son dos personas/.test(await liga(a, 'HUGO').textContent()),
     'dos credenciales que entran los mismos días: sólo se puede elegir una (o ninguna por ahora)');
  ok(!/OCTAVIO/.test(await res()) && /CARLOS IVAN NAVA SOTO/.test(await a.locator('#lg-res details', { hasText: 'No los encontramos' }).textContent()), 'de la base del cliente no se enseña a nadie más');
  ok(await a.isHidden('#lg-guardar'), 'sin nada marcado no hay nada que guardar');
  await a.screenshot({ path: D + 'asis_ligar.png', fullPage: true });
  await liga(a, 'JOSE LUIS').locator('input[type=checkbox]').check();
  ok((await a.textContent('#lg-guardar')) === 'Guardar 1 credencial' && await a.isVisible('#lg-campo-desde') && (await a.inputValue('#lg-desde')) <= hoy,
     'al marcar al del nombre parecido el botón dice cuántas se van a ligar, y desde qué día cuentan');
  await liga(a, 'JOSE LUIS').locator('input[type=checkbox]').uncheck();
  ok(await a.isHidden('#lg-guardar'), 'y al desmarcarlo ya no hay nada que guardar');
  // Las que se ligaron solas cuentan desde el lunes de la semana del alta; si la caseta ya registraba antes de cargar la
  // lista, «Contar desde antes…» mueve ese día hacia atrás
  const ddmm = f => f.slice(8, 10) + '/' + f.slice(5, 7);
  ok(new RegExp('Lo que la caseta les registra cuenta desde el [^ ]+ ' + ddmm(lunesD10)).test(await res()) && await a.isVisible('#lg-antes') && await a.isHidden('#lg-auto'),
     'dice desde cuándo cuentan las que se ligaron solas (el lunes de la semana del alta) y ofrece contar desde antes');
  await a.click('#lg-antes');
  ok(await a.isVisible('#lg-auto') && (await a.getAttribute('#lg-auto-desde', 'max')) < lunesD10, 'al tocarlo pide el día (uno anterior al que ya cuentan)');
  await a.fill('#lg-auto-desde', dia(-20)); await a.click('#lg-auto-ok'); await a.waitForTimeout(1500);
  ok(/3 credenciales que se ligaron solas cuentan ahora desde el/.test(await a.textContent('#toast')) && sql(`SELECT LEFT(desde, 10) FROM asis_credenciales WHERE colaborador_id = ${N1} AND vigente = 1`) === dia(-20)
     && new RegExp('cuenta desde el [^ ]+ ' + ddmm(dia(-20))).test(await res()),
     'al aplicar, las tres cuentan desde ese día y la revisión lo dice: ' + await a.textContent('#toast'));
  await a.click('#lg-cerrar');
  ok(/3 colaboradores no tienen ligada su credencial/.test(await a.textContent('#c-cred-aviso')), 'al cerrar, la lista de colaboradores sigue igual');

  // ── En la ficha: el número de su credencial ──
  const editar = async nombre => { await a.locator('#c-lista .reng', { hasText: nombre }).locator('button').click(); await a.waitForTimeout(300); };
  await editar('CARLOS IVAN');
  ok(/No es su número de empleado/.test(await a.textContent('#f-colab')) && await a.isHidden('#fc-campo-desde') && await a.isHidden('#fc-quita'), 'la ficha pide el número de su credencial (no el de empleado)');
  await a.fill('#fc-cred', '150');
  ok(await a.isVisible('#fc-campo-desde'), 'al escribir una credencial pregunta desde cuándo cuenta');
  await a.click('#fc-guardar'); await a.waitForTimeout(900);
  ok(/es de otra persona en la base de credenciales/.test(await a.textContent('#fc-err')) && !/OCTAVIO/.test(await a.textContent('#fc-err')) && !dialogos.length, 'la credencial de alguien que se llama distinto no se liga (ni se dice de quién es)');
  await a.click('#fc-cancelar');
  // Un nombre parecido: pregunta enseñando los dos nombres y, al aceptar, la liga
  await editar('JOSE LUIS');
  await a.fill('#fc-cred', '00302'); await a.fill('#fc-desde', D10);
  aceptar = false;
  await a.click('#fc-guardar'); await a.waitForTimeout(1000);
  ok(dialogos.length === 1 && /«JOSE LUIS RAMOS ORTEGA» \(AVBA INSPECCIONES\)/.test(dialogos[0]) && /«JOSE LUIS RAMOS»/.test(dialogos[0]) && sql(`SELECT COUNT(*) FROM asis_credenciales WHERE colaborador_id = ${N4}`) === '0',
     'en la ficha, un nombre parecido se pregunta enseñando los dos nombres; si se cancela no se liga');
  aceptar = true;
  await a.click('#fc-guardar'); await a.waitForTimeout(1500);
  ok(dialogos.length === 2 && sql(`SELECT CONCAT(origen, '|', LEFT(desde, 10)) FROM asis_credenciales WHERE colaborador_id = ${N4}`) === `elegida|${D10}`, 'al aceptar queda ligada (anotada como elegida), desde el día que se puso');
  dialogos.length = 0;
  await editar('HUGO ARMANDO');
  await a.fill('#fc-cred', '00312'); await a.fill('#fc-desde', D10);
  await a.click('#fc-guardar'); await a.waitForTimeout(1200);
  ok(sql(`SELECT CONCAT(clave, '|', origen, '|', LEFT(desde, 10)) FROM asis_credenciales WHERE colaborador_id = ${N5}`) === `312|igual|${D10}` && !dialogos.length, 'con el mismo nombre se liga sin preguntar');
  await editar('HUGO ARMANDO');
  ok((await a.inputValue('#fc-cred')) === '00312', 'la ficha muestra su credencial');
  await a.fill('#fc-cred', '00313');
  ok(await a.isVisible('#fc-quita') && /Le quitas la credencial 00312/.test(await a.textContent('#fc-quita')) && await a.isVisible('#fc-campo-desde'), 'al cambiarla pregunta si la anterior ya no la usa o nunca fue suya');
  await a.check('input[name=fc-quita][value="1"]');
  await a.click('#fc-guardar'); await a.waitForTimeout(1200);
  ok(sql(`SELECT GROUP_CONCAT(CONCAT(clave, ':', IFNULL(vigente, 'no'), ':', nota) ORDER BY id) FROM asis_credenciales WHERE colaborador_id = ${N5}`) === '312:no:anulada,313:1:', '«nunca fue suya»: la anterior queda anulada y la nueva ligada');
  // Un colaborador nuevo con dos credenciales: la de su mismo nombre se liga; la de nombre parecido queda pendiente y su ficha se abre con las dos puestas
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00340', nombre: 'SARA INES CORTES VEGA', empresa: AV });
  await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00341', nombre: 'SARA INES CORTES VEGA MORALES', empresa: AV });
  await a.click('#c-nuevo'); await a.waitForTimeout(300);
  await a.fill('#fc-numero', '140'); await a.fill('#fc-nombre', 'SARA INES CORTES VEGA'); await a.fill('#fc-cred', '00340, 00341');
  dialogos.length = 0;
  await a.click('#fc-guardar'); await a.waitForTimeout(1800);
  const SARA = +sql("SELECT id FROM asis_colaboradores WHERE numero = '140'");
  ok(SARA > 0 && sql(`SELECT GROUP_CONCAT(clave) FROM asis_credenciales WHERE colaborador_id = ${SARA} AND vigente = 1`) === '340' && await a.isVisible('#f-colab')
     && (await a.inputValue('#fc-cred')) === '00340, 00341' && await a.isHidden('#fc-quita') && /ya se agregó, pero su credencial 00341 todavía no se ligó/.test(await a.textContent('#fc-err')) && !dialogos.length,
     'colaborador nuevo: se agrega con la credencial de su mismo nombre; la dudosa queda pendiente y su ficha se abre con las dos puestas (sin quitarle la que ya tiene)');
  await a.click('#fc-guardar'); await a.waitForTimeout(1500);
  ok(dialogos.length === 1 && /«SARA INES CORTES VEGA MORALES»/.test(dialogos[0]) && sql(`SELECT GROUP_CONCAT(CONCAT(clave, ':', origen) ORDER BY clave) FROM asis_credenciales WHERE colaborador_id = ${SARA} AND vigente = 1`) === '340:igual,341:elegida',
     'al guardar pregunta por la dudosa enseñando los dos nombres y, confirmada, quedan las dos ligadas');
  dialogos.length = 0;
  ok(!adm.errores.length, 'sin errores de JavaScript en la administración' + (adm.errores.length ? ': ' + adm.errores.join(' | ') : ''));

  // ── Lo que registra la caseta ──
  reg('entrada', `${hoy} 06:05:00`, '00287');
  reg('entrada', `${hoy} 07:10:00`, '00289', { origen: 'manual' });
  reg('entrada', `${AYER} 17:40:00`, '00288');                         // LUCIA, turno de noche de ayer
  reg('salida', `${AYER} 17:45:00`, '00302');                          // a JOSE LUIS no se le leyó la entrada

  // ══ Teléfono: quien pasa lista ══
  const tel = await nuevo(390, 844, { token: 'tok-lista1', rol: 'ASISTENCIA', usuario: 'lista1', nombre: 'LISTA PLANTA NORTE', llave_envio: llave('lista1') }, true);
  const p = tel.p; p.on('dialog', d => d.accept());
  await p.goto(B + 'asistencia.html'); await p.waitForTimeout(1500);
  ok(await p.isVisible('#nota-auto') && await p.isHidden('#aviso-cred'), 'el pase de lista explica que la caseta marca sola a quien tiene credencial');
  let t = await fila(p, 'RAMIRO').textContent();
  ok(/entró a las 06:05/.test(t) && /Por la caseta/.test(t) && await fila(p, 'RAMIRO').locator('button[data-e=A]').getAttribute('aria-pressed') === 'true', 'RAMIRO: «entró a las 06:05 · Por la caseta», ya en «Asistió»');
  ok(/entró a las 07:10/.test(await fila(p, 'PEDRO').textContent()) && /ID escrito a mano/.test(await fila(p, 'PEDRO').textContent()), 'PEDRO: lo anota si el ID se escribió a mano en la caseta');
  ok(/todavía no pasa su credencial por la caseta/.test(await fila(p, 'LUCIA').textContent()), 'LUCIA tiene credencial y hoy todavía no la pasa');
  ok(/Sin credencial: pásale lista/.test(await fila(p, 'CARLOS').textContent()), 'CARLOS no tiene credencial: hay que pasarle lista');
  ok(/2\s*Asistieron\s*0\s*No asistieron\s*5\s*Sin marcar/.test(await p.textContent('#cifras')), 'las cifras cuentan a los que marcó la caseta');
  ok(await p.evaluate(() => document.scrollingElement.scrollWidth <= 390), 'sin desplazamiento a lo ancho en el teléfono');
  await p.screenshot({ path: D + 'asis_caseta_lista.png', fullPage: true });
  // Tocar «Asistió» a quien ya marcó la caseta (sin nada que revisar) no hace nada
  await fila(p, 'RAMIRO').locator('button[data-e=A]').click(); await p.waitForTimeout(900);
  ok(sql('SELECT COUNT(*) FROM asis_marcas') === '0', 'tocar «Asistió» a quien ya marcó la caseta no crea una marca');
  // Lo regresaron: se le marca «No asistió» después de su entrada
  await fila(p, 'RAMIRO').locator('button[data-e=F]').click(); await p.waitForTimeout(2200);
  t = await fila(p, 'RAMIRO').textContent();
  ok(sql(`SELECT estado FROM asis_marcas WHERE colaborador_id = ${N1}`) === 'F' && /marcó LISTA PLANTA NORTE/.test(t) && /la caseta registró su entrada a las 06:05/.test(t)
     && /Se le marcó «No asistió» y la caseta registró su entrada a las 06:05/.test(t), 'si se le marca «No asistió» después, gana lo marcado, se sigue viendo su entrada y se avisa');
  // PEDRO trae algo que revisar (ID escrito a mano): tocar «Asistió» lo confirma a mano
  await fila(p, 'PEDRO').locator('button[data-e=A]').click(); await p.waitForTimeout(2200);
  ok(sql(`SELECT estado FROM asis_marcas WHERE colaborador_id = ${N3}`) === 'A' && /marcó LISTA PLANTA NORTE/.test(await fila(p, 'PEDRO').textContent()), 'una asistencia de la caseta con algo que revisar se puede confirmar a mano');
  // Ayer
  await p.click('.dias button[data-d="-1"]'); await p.waitForTimeout(1500);
  ok(/entró a las 17:40/.test(await fila(p, 'LUCIA').textContent()) && /salió a las 17:45/.test(await fila(p, 'JOSE LUIS').textContent()) && /sin entrada registrada/.test(await fila(p, 'JOSE LUIS').textContent()),
     'ayer: la entrada del turno de noche, y la salida de la tarde de quien no registró su entrada');
  ok(/Sin entrada/.test(await fila(p, 'RAMIRO').textContent()) && /no pasó su credencial por la caseta/.test(await fila(p, 'RAMIRO').textContent()), 'un día pasado sin nada de quien tiene credencial: «Sin entrada»');
  await p.screenshot({ path: D + 'asis_caseta_ayer.png', fullPage: true });
  // ── Sin señal: la lista del teléfono es de las 12:00 y la caseta registra a HUGO a las 12:10 ──
  await p.click('.dias button[data-d="0"]'); await p.waitForTimeout(1200);
  await tel.ctx.setOffline(true); await p.evaluate(() => window.dispatchEvent(new Event('offline')));
  ok(/sin señal: no se sabe si ya pasó su credencial por la caseta/.test(await fila(p, 'HUGO').textContent()), 'sin señal no se afirma que «todavía no pasa su credencial»: no se sabe');
  reg('entrada', `${hoy} 12:10:00`, '00313');
  await p.clock.setFixedTime(new Date(`${hoy}T12:30:00-06:00`));
  await fila(p, 'HUGO').locator('button[data-e=F]').click(); await p.waitForTimeout(600);
  ok(/Por enviar/.test(await fila(p, 'HUGO').textContent()), 'se le marca «No asistió» a ciegas (queda por enviar)');
  await tel.ctx.setExtraHTTPHeaders({ 'X-Prueba-Ahora': `${hoy} 12:30:00` });
  await tel.ctx.setOffline(false); await p.evaluate(() => window.dispatchEvent(new Event('online'))); await p.waitForTimeout(3000);
  t = await fila(p, 'HUGO').textContent();
  ok(sql(`SELECT CONCAT(m.estado, '|', v.visto) FROM asis_marcas m JOIN asis_marcas_vio v ON v.uid = m.uid WHERE m.colaborador_id = ${N5}`) === `F|${hoy} 12:00:00`
     && /entró a las 12:10/.test(t) && /Por la caseta/.test(t) && /sin tener a la vista su entrada a las 12:10/.test(t) && await fila(p, 'HUGO').locator('button[data-e=A]').getAttribute('aria-pressed') === 'true',
     'al volver la señal cuenta lo que registró la caseta (la falta se marcó sin verlo) y se avisa');
  ok(!tel.errores.length, 'sin errores de JavaScript en el teléfono' + (tel.errores.length ? ': ' + tel.errores.join(' | ') : ''));
  // Pasada la medianoche, el turno de noche de ayer sigue trabajando: la lista de «hoy» lo dice
  const noche = await nuevo(390, 844, { token: 'tok-lista1', rol: 'ASISTENCIA', usuario: 'lista1', nombre: 'LISTA PLANTA NORTE', llave_envio: llave('lista1') }, true, '00:30:00');
  await noche.p.goto(B + 'asistencia.html'); await noche.p.waitForTimeout(1500);
  ok(/entró ayer a las 17:40 por la caseta: ese turno ya contó ayer/.test(await fila(noche.p, 'LUCIA').textContent()) && !noche.errores.length, 'a las 00:30: LUCIA «entró ayer a las 17:40: ese turno ya contó ayer»');

  // ══ La semana ══
  await a.click('#pestanas button[data-v=semana]'); await a.waitForTimeout(600);
  await a.fill('#s-desde', ANTIER); await a.dispatchEvent('#s-desde', 'change'); await a.waitForTimeout(1500);
  const tabla = await a.textContent('#s-tabla');
  ok(/Sin entrada/.test(tabla) && (await a.locator('#s-tabla td.SE').count()) > 0 && (await a.locator('#s-tabla td.A.auto').count()) === 3 && /Sin entrada/.test(await a.textContent('#s-resumen')),
     'la semana: «SE» en los días sin entrada, fondo azul en lo que salió de la caseta, y su columna');
  const rev = await a.textContent('#s-revisar');
  ok(/Para revisar \(3\)/.test(rev) && /HUGO ARMANDO SALAS PINEDA: LISTA PLANTA NORTE le marcó «No asistió» a las 12:30 sin tener a la vista su entrada a las 12:10/.test(rev) && /RAMIRO ESTEBAN VILLARREAL DUARTE: Se le marcó «No asistió» y la caseta registró su entrada a las 06:05/.test(rev) && /JOSE LUIS RAMOS: Asistencia por la caseta: salió a las 17:45 · sin entrada registrada/.test(rev),
     'y debajo, lo que conviene revisar antes de pagar');
  ok((await a.locator('#s-tabla td.rev').count()) === 3, 'esas celdas van marcadas con una raya');
  await a.screenshot({ path: D + 'asis_caseta_semana.png', fullPage: true });
  // A quien administra, el pase de lista le dice cuántos siguen sin credencial
  await a.click('#pestanas button[data-v=lista]'); await a.waitForTimeout(1500);
  ok(await a.isVisible('#aviso-cred') && /1 colaborador de esta planta todavía no tiene ligada su credencial/.test(await a.textContent('#aviso-cred')), 'a quien administra, el pase de lista le recuerda cuántos siguen sin credencial');
  ok(!adm.errores.length, 'sin errores de JavaScript' + (adm.errores.length ? ': ' + adm.errores.join(' | ') : ''));

  await b.close();
  console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
