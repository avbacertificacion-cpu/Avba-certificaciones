// LAL: QUIÉN ENTRA, QUIÉN SALE Y QUÉ SE VE EN LA CASETA (cuidados 4, 6, 17, 22, 52 y 59; lo que salió de usarla de un día para otro y con dos tabletas).
//  1) Quien volvió de comer ayer y no marcó su salida, hoy ENTRA; la noche y quien llegó temprano, salen. 2) Dos tabletas: la segunda no saca a quien acaba de
//  entrar. 3) Los intentos negados, aparte y cerrados: ni entierran las incidencias ni avisan a Administración. 4) De cuándo es la copia, con su día y en rojo si
//  es vieja. 5) La salida de quien ya no puede volver a entrar por sus documentos lo dice. 6) Las credenciales temporales no se usan. 7) «LAL-0001» en Buscar.
// Con las reglas de verdad de la planta (plantas.sh). La cámara se simula. Empresas y personas inventadas.
const { chromium } = require('playwright');
const C = require('./caseta_comun.js');
const { ok, sql, post, espera, hasta, regs, pasar, txt, foto } = C;
let n = 0;
const uid = p => `${p}-${Date.now().toString(36)}-${String(++n).padStart(5, '0')}`;
const reg = (codigo, tipo, capturado, ahora = '') => post('ACCESO_REGISTRAR', 'tok-punto2', { uid: uid('r'), tipo, capturado, codigo, lugar: 'ACCESO', origen: 'tarjeta', modo_equipo: 'A' }, ahora);
const ya = p => p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));       // (la consulta de cada minuto y la lista de cada 30 s, en este momento)

(async () => {
  const b = await chromium.launch();
  try {
    const id = await C.personas({ hector: 'HECTOR IVAN LUNA TREJO', gaby: 'GABRIELA SOTO ALDAPE', norma: 'NORMA ISELA TREVIÑO GARZA', tomas: 'TOMAS ARRIAGA LEDEZMA', elisa: 'ELISA CORONADO PRUNEDA', jorge: 'JORGE ALBERTO CANTU SALAZAR' });
    ok(Object.values(id).every(x => /^2\d{4}$/.test(x)), 'seis personas en la base: ' + Object.values(id).join(', '));

    // ══ 1) Al otro día, a las 07:05 ══
    const H = '2027-01-06 07:05:00';
    for (const [k, cap] of [['hector', '2027-01-05 15:10:00'], ['gaby', '2027-01-05 18:40:00'], ['tomas', '2027-01-05 17:40:00'], ['elisa', '2027-01-06 06:20:00'], ['norma', '2027-01-05 16:59:00']]) await reg(id[k], 'entrada', cap, H);
    let p = await C.tableta(b, { reloj: '2027-01-06T07:05:00-06:00', ahora: H }), x; await espera(1500);
    x = await pasar(p, id.hector); ok(x.clase === 'verde' && /ENTRADA REGISTRADA/.test(x.titulo) && !/Ya tenía entrada/.test(x.texto) && await hasta(() => regs(id.hector) === 'entrada,entrada'), 'entró ayer a las 15:10 y olvidó marcar su salida: hoy es su ENTRADA, y se revisa como cualquiera');
    x = await pasar(p, id.gaby); ok(x.clase === 'azul' && /SALIDA REGISTRADA/.test(x.titulo), 'la noche (entró 18:40) sale: ' + x.titulo);
    x = await pasar(p, id.tomas); ok(x.clase === 'azul', 'quien llegó temprano a la noche (17:40) también');
    x = await pasar(p, id.elisa); ok(x.clase === 'azul' && /Entró a las 06:20 · 45 min dentro/.test(x.texto), 'quien llegó hoy a las 06:20 sigue dentro: ahora sale (' + x.lineas.join(' · ') + ')');
    await p.context().setOffline(true); await espera(400); x = await pasar(p, id.norma); ok(x.clase === 'verde', 'sin internet decide igual (entró ayer 16:59: hoy entra)');
    await p.context().setOffline(false); await hasta(() => regs(id.norma) === 'entrada,entrada', 25000); await p.context().close();
    // «En planta» y «Buscar persona», también en el equipo
    sql('DELETE FROM accesos_registros'); await reg(id.elisa, 'entrada', '2027-01-06 06:20:00', '2027-01-06 10:00:00'); await reg(id.gaby, 'entrada', '2027-01-06 06:40:00', '2027-01-06 10:00:00');
    p = await C.tableta(b, { sesion: C.sesion('admin', 'ADMIN'), modo: '', ancho: 1100, reloj: '2027-01-06T10:00:00-06:00', ahora: '2027-01-06 10:00:00' }); await espera(2500);
    await p.context().setOffline(true); await p.fill('#buscar-q', id.elisa); await p.press('#buscar-q', 'Enter'); await espera(900);
    ok(/DENTRO · lleva 3 h 40 min/.test(await txt(p, '#per-ahora')), 'sin internet, «Buscar persona» también la da por dentro: ' + (await txt(p, '#per-ahora')).slice(0, 60)); await p.context().close(); sql('DELETE FROM accesos_registros');

    // ══ 2) Dos tabletas ══
    const A = await C.tableta(b), B = await C.tableta(b, { sesion: C.sesion('punto2') }); await espera(1200);
    x = await pasar(A, id.jorge); ok(x.clase === 'verde' && await hasta(() => regs(id.jorge) === 'entrada'), 'entra en la tableta A');
    x = await pasar(B, id.jorge, 'REGISTRADA'); ok(/^ENTRADA YA REGISTRADA$/.test(x.titulo) && regs(id.jorge) === 'entrada', 'y enseguida pasa por la B: «' + x.titulo + '», no lo saca');
    await espera(12000); x = await pasar(B, id.jorge); ok(/SALIDA REGISTRADA/.test(x.titulo) && await hasta(() => regs(id.jorge) === 'entrada,salida'), 'pasados los 10 segundos, sí es su salida: ' + x.titulo + ' (' + regs(id.jorge) + ')'); await B.context().close();

    // ══ 3) Los intentos negados ══
    const adm = await C.tableta(b, { sesion: C.sesion('admin', 'ADMIN'), modo: '', ancho: 1100 }); await espera(2500);
    const inc = (tipo, codigo, detalle) => post('ACCESO_INCIDENCIA', 'tok-punto2', { uid: uid('i'), incidencia: tipo, detalle, capturado: C.mx(0), lugar: 'ACCESO', codigo, origen: 'tarjeta' });
    for (let k = 0; k < 6; k++) await inc(['RUTA_CRITICA', 'DENEGADO', 'VETADO'][k % 3], id.norma, 'Documentos: FALTA: IDENTIFICACIÓN OFICIAL (INE)');
    await ya(adm); await espera(2500); ok(await adm.isHidden('#banda-inc'), 'seis QR en rojo no le sacan la franja naranja a Administración');
    ok(/^Incidencias .*0$/.test(await txt(adm, '#tit-inc')) && /^Intentos negados \(6\)$/.test(await txt(adm, '#tit-intentos')) && !await adm.isVisible('#lista-intentos'), 'están aparte y cerrados: «' + await txt(adm, '#tit-intentos') + '»');
    await inc('ALCOHOLIMETRO', id.tomas, 'Se negó a la prueba'); await post('CASETA_APTO', 'tok-punto2', { codigo: id.tomas, apto: 'NO', motivo: 'Terminó su contrato' }); await reg(id.tomas, 'entrada', C.mx(0));
    await ya(adm); ok(await hasta(() => adm.isVisible('#banda-inc'), 6000) && /2 incidencias nuevas|Entró cuando ya no podía/.test(await txt(adm, '#banda-inc-txt')), 'la de verdad, y la de quien sí entró cuando ya no podía, sí: «' + await txt(adm, '#banda-inc-txt') + '»');
    let l = await adm.$$eval('#lista-inc .badge.incidencia', e => e.map(i => i.textContent)); ok(l.length === 2 && l.includes('ALCOHOLÍMETRO POSITIVO') && l.includes('ENTRÓ CUANDO YA NO PODÍA'), 'arriba quedan sólo las dos: ' + l.join(' · ')); await foto(adm, 'quien_intentos', true);
    await adm.click('#tit-intentos'); ok(await hasta(async () => (await adm.$$('#lista-intentos li')).length === 6, 3000), 'al tocarlo se abren los seis'); await ya(adm); await espera(1500); ok(await adm.isVisible('#lista-intentos li'), 'y siguen abiertos cuando la lista se actualiza');
    await adm.click('#lista-intentos [data-persona]'); ok(await hasta(() => adm.isVisible('#v-persona'), 3000), 'tocar el ID abre a la persona, como en las demás'); ok(!adm.errores.length, 'sin errores: ' + adm.errores.join(' · ')); await adm.context().close();

    // ══ 5 y 6) La salida de quien ya no puede volver a entrar; las credenciales temporales ══
    const c = await C.contratista('Brenda Yamileth Olvera Tamez', 'OETB950214MNLLMR0'); ok(/^LAL-\d{4}$/.test(c.carnet || ''), 'una contratista con sus documentos aprobados: ' + c.carnet);
    await ya(A); x = await pasar(A, c.carnet); ok(x.clase === 'verde' && await hasta(() => regs(c.codigo) === 'entrada'), 'entra en verde');
    const baja = await post('DOC_PERSONA_BAJA', c.T, { id: c.id }); if (baja.status !== 'success') console.log('  [baja] ' + baja.message); await espera(10500);
    x = await pasar(A, c.carnet); ok(x.clase === 'rojo' && /SALIDA REGISTRADA/.test(x.titulo) && x.lineas.some(t => /^⛔ YA NO ESTÁ AUTORIZADO PARA ENTRAR: .*BAJA/.test(t)) && await hasta(() => regs(c.codigo) === 'entrada,salida'), 'la dan de baja estando adentro: su salida se registra y sale en rojo «' + x.lineas[0] + '»'); await foto(A, 'quien_salida_roja');
    await espera(6500); x = await pasar(A, c.carnet, 'NO AUTORIZADO|YA REGISTRADA'); ok(x.clase === 'rojo', 'y si regresa, no entra');
    x = await pasar(A, 'VLAL-0100', 'TEMPORAL'); ok(x.clase === 'amarillo' && /Las credenciales temporales no se usan en esta planta: avisa a AVBA\./.test(x.texto) && !/INGRESO TEMPORAL/.test(x.texto), 'una credencial temporal: ' + x.lineas.join(' · '));
    ok(!A.errores.length, 'sin errores en la tableta: ' + A.errores.join(' · ')); await A.context().close();
    p = await C.tableta(b, { sesion: C.sesion('admin', 'ADMIN'), modo: '', ancho: 1100, pagina: 'qr.html' }); await p.waitForSelector('#f-qr:visible'); ok(await p.isHidden('#op-tmp') && await p.isVisible('#op-empresa'), 'y ya no se ofrece imprimirlas'); await p.context().close();

    // ══ 4) De cuándo es la copia ══
    p = await C.tableta(b, { reloj: '2027-01-05T09:10:00-06:00', ahora: '2027-01-05 09:10:00' }); await hasta(async () => /al día a las 09:1\d$/.test(await txt(p, '#base-local-txt')), 8000);
    ok(/al día a las 09:1\d$/.test(await txt(p, '#base-local-txt')) && !await p.evaluate(() => document.getElementById('base-local-txt').classList.contains('vieja')), 'al día: ' + (await txt(p, '#base-local-txt')).slice(-20));
    await p.context().setOffline(true); await p.clock.setSystemTime(new Date('2027-01-05T10:00:00-06:00')); x = await pasar(p, id.gaby); ok(x.lineas.some(t => /^📦 Sin internet: .*\(al día a las 09:1\d\)$/.test(t)), 'hace 50 minutos: sin rojo');
    await p.clock.setSystemTime(new Date('2027-01-06T10:00:00-06:00')); await ya(p); x = await pasar(p, id.elisa); ok(x.lineas.some(t => /^\[rojo\] 📦 Sin internet: .*\(al día ayer a las 09:1\d\)$/.test(t)), 'al otro día: ' + x.lineas.slice(-1)); await foto(p, 'quien_copia_vieja');
    ok(/al día ayer a las 09:1\d$/.test(await txt(p, '#base-local-txt')) && await p.evaluate(() => document.getElementById('base-local-txt').classList.contains('vieja')), 'la página también, en rojo');
    await p.clock.setSystemTime(new Date('2027-01-08T10:00:00-06:00')); await ya(p); ok(/al día el mar 05\/01 a las 09:1\d$/.test(await txt(p, '#base-local-txt')), 'y a los tres días: ' + (await txt(p, '#base-local-txt')).slice(-32)); await p.context().close();

    // ══ 7) «Buscar persona» ══
    p = await C.tableta(b, { modo: '' }); await espera(2000);
    for (const q of ['LAL', 'LAL-', 'LAL-0', c.carnet]) { await p.fill('#buscar-q', q); await espera(900); if (!await p.isHidden('#buscar-res')) ok(false, `«${q}»: ` + await txt(p, '#buscar-res')); }
    ok(await p.isHidden('#buscar-res'), 'mientras se escribe el número del carnet no dice «Nadie en la base se llama…»');
    await p.press('#buscar-q', 'Enter'); ok(await hasta(async () => await p.isVisible('#v-persona') && /BRENDA/.test(await txt(p, '#v-persona')), 5000), 'y al buscar abre a la persona');
    await espera(1200); ok(!/Sin cursos registrados/.test(await txt(p, '#v-persona')) && /DADA DE BAJA|DADO DE BAJA|BAJA/i.test(await txt(p, '#per-vered')), 'sin hablar de cursos de una base que aquí no hay');
    await p.click('#per-cerrar'); await p.fill('#buscar-q', 'GABRIELA'); ok(await hasta(async () => /GABRIELA SOTO/.test(await txt(p, '#buscar-res')), 5000), 'por su nombre sigue igual'); ok(!p.errores.length, 'sin errores: ' + p.errores.join(' · ')); await p.context().close();
  } catch (e) { C.fallas++; console.log('FALLA ' + e.stack); }
  finally { await b.close(); }
  C.fin();
})();
