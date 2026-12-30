// LAL: LO QUE LA CASETA TIENE QUE DECIR Y SE QUEDABA CALLADO (cuidados 9, 11, 52 y 59). La tableta vive con la cámara abierta, y casi todo salía detrás de ella.
//  1) La sesión venció: se cierra la cámara, se ve «Iniciar sesión» y no se vuelve a abrir sola. 2) El QR que sigue enfrente: qué era, y sólo a quien entró en verde
//  cómo marcar su salida. 3) Los avisos se ven sobre la cámara: «se registró a quien ya no podía». 4) La hora mal puesta. 5) El equipo no puede guardar: se manda
//  directo y, si tampoco, en rojo «NO SE GUARDÓ». 6) Lo que se rechazó por la llave vieja sale con «Reintentar».
// Con las reglas de verdad de la planta (plantas.sh). La cámara se simula. Personas inventadas.
const { chromium } = require('playwright');
const C = require('./caseta_comun.js');
const { ok, sql, post, espera, hasta, regs, pasar, panel, estado, ensenar, seVe, txt, foto } = C;

(async () => {
  const b = await chromium.launch();
  try {
    const id = await C.personas({ hector: 'HECTOR IVAN LUNA TREJO', gaby: 'GABRIELA SOTO ALDAPE', norma: 'NORMA ISELA TREVIÑO GARZA', tomas: 'TOMAS ARRIAGA LEDEZMA', elisa: 'ELISA CORONADO PRUNEDA' });
    ok(Object.values(id).every(x => /^2\d{4}$/.test(x)), 'cinco personas en la base: ' + Object.values(id).join(', '));

    // ══ 1) La sesión venció con la cámara abierta ══
    let p = await C.tableta(b), x;
    sql("UPDATE sesiones_usuario SET expira = '2020-01-01 00:00:00' WHERE token = 'tok-punto1'");
    await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));                    // (la consulta de cada minuto, ya)
    ok(await hasta(async () => !await C.camaraAbierta(p), 6000) && await seVe(p, '#banda-sesion') && /Tu sesión venció.*Iniciar sesión/.test(await txt(p, '#banda-sesion')), 'la sesión venció: se cierra la cámara y se ve «' + (await txt(p, '#banda-sesion')).slice(0, 40) + '…»');
    ok(/tu sesión venció/.test(await txt(p, '#fijo-estado')) && !/Vuelve a leer sola/.test(await txt(p, '#fijo-estado')), 'el recuadro de la lectura lo dice, sin prometer que vuelve sola'); await foto(p, 'avisos_sesion');
    await espera(5500); ok(!await C.camaraAbierta(p), 'pasado el tiempo en que volvía sola, sigue cerrada: el aviso no se tapa');
    await p.click('#btn-fijo'); await espera(700); ok(!await C.camaraAbierta(p) && /inicia sesión para seguir leyendo/.test(await txt(p, '#toast')), 'a mano tampoco: «' + await txt(p, '#toast') + '»');
    sql(`UPDATE sesiones_usuario SET expira = '${C.mx(720)}' WHERE token = 'tok-punto1'`); await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    ok(await hasta(() => p.evaluate(() => document.getElementById('banda-sesion').hidden), 6000) && await hasta(() => C.camaraAbierta(p), 12000), 'en cuanto la sesión sirve otra vez, se quita y vuelve a leer sola');
    sql(`UPDATE sesiones_usuario SET expira = '${C.mx(60)}' WHERE token = 'tok-punto1'`); await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    ok(await hasta(async () => (await p.evaluate(() => JSON.parse(localStorage.getItem('ca_sesion')).expira)) === sql("SELECT expira FROM sesiones_usuario WHERE token = 'tok-punto1'") && sql("SELECT expira FROM sesiones_usuario WHERE token = 'tok-punto1'") > C.mx(700), 6000), 'y mientras se usa se alarga sola: la página guarda la hora nueva');

    // ══ 2) El QR que sigue enfrente ══
    const sigue = async (qr, re, tope) => { await C.sinPanel(p); await ensenar(p, qr); const si = await hasta(async () => !await panel(p) && re.test(await estado(p)), tope); await espera(1300); const e = await estado(p); await ensenar(p, null); return si && re.test(e) ? e : 'NO: ' + e; };
    let e = await sigue('TMZ-0001', /^\[rojo\] Ese QR no es de una credencial: «TMZ-0001»$/, 3000); ok(!/^NO/.test(e), 'el de otra planta: ' + e);
    e = await sigue('https://wa.me/5210000000', /^\[rojo\] Ese QR no es de una credencial/, 5000); ok(!/^NO/.test(e), 'el de un volante: ' + e);
    ok(await hasta(async () => /^Acerca el QR/.test(await estado(p)), 4000), 'al retirarlo, vuelve a pedir un QR');
    e = await sigue('VLAL-0100', /^Retira el QR y pasa con el guardia$/, 7000); ok(!/^NO/.test(e), 'una credencial temporal: ' + e);
    await post('CASETA_APTO', 'tok-punto2', { codigo: id.norma, apto: 'NO', motivo: 'Aliento alcohólico' });
    e = await sigue(id.norma, /^\[rojo\] No puede pasar: retira el QR y pasa con el guardia$/, 13000); ok(!/^NO/.test(e) && regs(id.norma) === '', 'quien salió en rojo: ' + e); await foto(p, 'avisos_repetido_rojo');
    e = await sigue(id.hector, /^✔ Ya se leyó este QR: retíralo\. Para marcar la salida, vuelve a pasarlo en unos segundos$/, 7000); ok(!/^NO/.test(e) && regs(id.hector) === 'entrada', 'quien entró en verde: ' + e);
    await espera(8500); e = await sigue(id.hector, /^✔ Ya se registró tu salida: retira el QR$/, 7000); ok(!/^NO/.test(e) && regs(id.hector) === 'entrada,salida', 'quien acaba de salir: ' + e);

    // ══ 3) Los avisos, sobre la cámara ══
    await C.sinPanel(p); x = await pasar(p, id.elisa); await espera(500);
    ok(x.clase === 'verde' && await p.evaluate(() => document.getElementById('toast').hidden || !/Deshacer/.test(document.getElementById('toast').textContent)), 'en cada lectura no sale un «Deshacer» sobre la cámara');
    await C.sinPanel(p); await p.context().setOffline(true); await espera(400);
    await post('CASETA_APTO', 'tok-punto2', { codigo: id.tomas, apto: 'NO', motivo: 'Terminó su contrato' }); await post('VETO_AGREGAR', 'tok-admin', { codigo: id.gaby, motivo: 'Riña en el comedor' });
    x = await pasar(p, id.tomas); const x2 = await pasar(p, id.gaby); ok(x.clase === 'verde' && x2.clase === 'verde', 'sin internet: a uno lo negaron y a otra la vetaron hace un momento, y la tableta no lo sabe (entran)');
    await p.context().setOffline(false);
    ok(await hasta(async () => /TOMAS.*que en la base tiene.*TERMINÓ SU CONTRATO.*GABRIELA.*VETADO: Riña/i.test(await txt(p, '#toast')) && await seVe(p, '#toast'), 15000), 'al volver la señal lo dice SOBRE la cámara, los dos: «' + await txt(p, '#toast') + '»'); await foto(p, 'avisos_sobre_la_camara');
    await espera(6000); ok(await p.isVisible('#toast'), 'y ahí sigue a los 6 segundos'); await espera(5000); ok(!await p.isVisible('#toast'), 'a los 10 se quita');
    ok(/^DENEGADO\|Entró sin internet cuando ya no podía/.test(sql(`SELECT CONCAT(tipo, '|', detalle) FROM accesos_incidencias WHERE codigo = '${id.tomas}'`)), 'y queda escrito como incidencia');
    sql("UPDATE personal_vetos SET vigente = 0"); sql(`DELETE FROM accesos_registros WHERE codigo = '${id.gaby}'`);
    ok(!p.errores.length, 'sin errores en la página: ' + p.errores.join(' · ')); await p.context().close();

    // ══ 4) La hora de la tableta ══
    p = await C.tableta(b, { reloj: Date.now() + 3 * 3600e3 });
    ok(await hasta(async () => /^⚠ La hora de esta tableta está mal: ponla en automática$/.test(await txt(p, '#lqr .lqr-aviso')) && await seVe(p, '#lqr .lqr-aviso'), 9000), 'tres horas adelantada: la cámara lo dice arriba');
    ok(/^La hora de esta tableta está mal: ponla en automática\. Aquí: (.+, )?\d\d:\d\d · en la planta: (.+, )?\d\d:\d\d\./.test(await txt(p, '#banda-reloj')), 'y la página, con las dos horas: ' + (await txt(p, '#banda-reloj')).slice(0, 130));
    x = await pasar(p, id.gaby); await hasta(() => regs(id.gaby) === 'entrada'); const cap = sql(`SELECT capturado FROM accesos_registros WHERE codigo = '${id.gaby}'`);
    ok(x && await seVe(p, '#lqr .lqr-aviso') && cap <= C.mx(1) && cap >= C.mx(-1), 'el letrero sigue sobre el resultado, y se guarda la hora del servidor: ' + cap); await foto(p, 'avisos_reloj');
    ok(await p.evaluate(() => document.querySelector('#lqr .lqr-p-tit').getBoundingClientRect().top >= document.querySelector('#lqr .lqr-aviso').getBoundingClientRect().bottom), 'sin tapar el resultado');
    await p.clock.setSystemTime(new Date()); await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    ok(await hasta(() => p.evaluate(() => document.querySelector('#lqr .lqr-aviso').hidden && document.getElementById('banda-reloj').hidden), 6000), 'al corregirla, se quita solo'); await p.context().close();
    p = await C.tableta(b, { reloj: Date.now() + 200e3 }); await espera(3000); ok(await p.evaluate(() => document.getElementById('banda-reloj').hidden), 'tres minutos de diferencia no molestan'); await p.context().close();

    // ══ 5) El equipo no puede guardar ══
    const LLENO = "(function () { var put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function () { if (this.name === 'cola' && window.__lleno) throw new DOMException('sin lugar', 'QuotaExceededError'); return put.apply(this, arguments); }; window.CA_DIRECTO_MS = 5000; })();";
    p = await C.tableta(b, { mas: LLENO }); await p.evaluate(() => { window.__lleno = true; }); await espera(10500);
    x = await pasar(p, id.elisa); ok(await hasta(() => regs(id.elisa) === 'entrada,salida', 6000), 'la memoria llena y con internet: se manda directo (' + x.titulo + ')');
    ok(await hasta(async () => /ya no puede guardar/.test(await txt(p, '#toast')) && await seVe(p, '#toast'), 4000), 'y avisa: «' + (await txt(p, '#toast')).slice(0, 70) + '…»');
    await p.context().setOffline(true); await espera(300); const antes = regs(id.hector); x = await pasar(p, id.hector, 'NO SE GUARDÓ');
    ok(x.clase === 'rojo' && /NO SE GUARDÓ: AVISA AL GUARDIA/.test(x.titulo) && /HECTOR/.test(x.texto) && /No quedó registrada su entrada de las \d\d:\d\d/.test(x.texto), 'ni guardar ni mandar: ' + x.texto); await foto(p, 'avisos_no_se_guardo');
    await p.context().setOffline(false); await p.evaluate(() => { window.__lleno = false; }); await espera(6500); x = await pasar(p, id.hector);
    ok(x.clase === 'verde' && /ENTRADA REGISTRADA/.test(x.titulo) && await hasta(() => regs(id.hector) === antes + ',entrada'), 'al volver a pasar sigue siendo su entrada (la que no quedó no cuenta)');
    ok(!p.errores.length, 'sin errores en la página: ' + p.errores.join(' · ')); await p.context().close();

    // … y si el sistema cerró el almacén del navegador con la página abierta (un iPad que se duerme, poca memoria), se abre otra vez: se quedaba así hasta recargar
    const CERRADO = "(function () { var de = IDBDatabase.prototype.transaction, abre = IDBFactory.prototype.open, muertos = [], mio = function (d) { return d.objectStoreNames.contains('cola'); }; window.__noabre = 0;" +
      "IDBDatabase.prototype.transaction = function () { if (mio(this) && window.__cerrar) { window.__cerrar = false; muertos.push(this); } if (muertos.indexOf(this) >= 0) throw new DOMException('The database connection is closing.', 'InvalidStateError'); return de.apply(this, arguments); };" +
      "IDBFactory.prototype.open = function (n, v) { if (window.__noabre > 0 && v === 2) { window.__noabre--; return abre.call(this, n, 1); } return abre.apply(this, arguments); }; window.CA_DIRECTO_MS = 3000; })();";
    p = await C.tableta(b, { mas: CERRADO }); await p.context().setOffline(true); await espera(400); await p.evaluate(() => { window.__cerrar = true; }); const e0 = regs(id.elisa); x = await pasar(p, id.elisa);
    ok(x.clase === 'verde' && /ENTRADA REGISTRADA/.test(x.titulo) && regs(id.elisa) === e0, 'el navegador cerró su almacén y no hay internet: lo abre otra vez y la guarda (' + x.titulo + ')');
    await p.context().setOffline(false); ok(await hasta(() => regs(id.elisa) === e0 + ',entrada', 25000), 'y sube al volver la señal');
    await C.sinPanel(p); await p.context().setOffline(true); await espera(400); await p.evaluate(() => { window.__noabre = 50; window.__cerrar = true; }); const h0 = regs(id.hector); x = await pasar(p, id.hector, 'NO SE GUARDÓ');
    ok(/NO SE GUARDÓ/.test(x.titulo), 'si de plano no lo abre, se dice'); await p.evaluate(() => { window.__noabre = 0; }); await espera(6500); x = await pasar(p, id.hector);
    ok(/SALIDA REGISTRADA/.test(x.titulo) && regs(id.hector) === h0, 'en cuanto se puede, vuelve a guardar sola (' + x.titulo + ')'); await p.context().setOffline(false); ok(await hasta(() => regs(id.hector) === h0 + ',salida', 25000), 'y sube');
    ok(!p.errores.length, 'sin errores en la página: ' + p.errores.join(' · ')); await p.context().close();

    // ══ 6) La llave vieja ══
    const vieja = 'L' + C.huella('una llave de antes').slice(0, 48), nueva = 'L' + C.huella('la de la sesion de ahora').slice(0, 48);
    sql(`INSERT INTO ca_llaves_envio (llave, usuario_id, creado) SELECT '${C.huella(vieja)}', id, '${C.mx(-60 * 24 * 45)}' FROM usuarios WHERE usuario = 'punto2'`);
    p = await C.tableta(b, { sesion: Object.assign(C.sesion('punto2'), { llave_envio: vieja }), mas: "window.CA_FIJO_VUELVE_MS = 600000;" });
    const de = regs(id.gaby); x = await pasar(p, id.gaby); ok(await hasta(async () => /1 con error/.test(await txt(p, '#chip-cola')), 8000) && regs(id.gaby) === de, 'con una llave que ya venció no sube: ' + await txt(p, '#chip-cola'));
    sql(`INSERT INTO ca_llaves_envio (llave, usuario_id, creado) SELECT '${C.huella(nueva)}', id, NOW() FROM usuarios WHERE usuario = 'punto2'`);
    await p.evaluate(n => { const s = JSON.parse(localStorage.getItem('ca_sesion')); s.llave_envio = n; localStorage.setItem('ca_sesion', JSON.stringify(s)); localStorage.setItem('ca_accesos_modo_equipo', '""'); }, nueva);
    await p.reload(); ok(await hasta(() => p.isVisible('#lista [data-reintentar]'), 5000), 'vuelve a iniciar sesión con la misma cuenta: al abrir, la lista ya lo enseña con «Reintentar»');
    await p.click('#lista [data-reintentar]'); ok(await hasta(() => regs(id.gaby) !== de, 8000) && await hasta(() => p.evaluate(() => document.getElementById('chip-cola').hidden), 5000), 'y ahora sí sube');
    await p.context().close();
  } catch (e) { C.fallas++; console.log('FALLA ' + e.stack); }
  finally { await b.close(); }
  C.fin();
})();
