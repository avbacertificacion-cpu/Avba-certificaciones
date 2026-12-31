// Los PAGOS DE NÓMINA (api/Pagos.php; cuidado 36) contra la planta CDU (plantas.sh). Personas inventadas.
// Pedido del usuario: «un apartado de pagos de nómina en donde me muestre la cantidad total que debo pagar por persona, así como los
// datos de pago que subió cada uno. Adicional, adjuntar el comprobante de pago». Sus respuestas: sueldo POR DÍA LABORADO, POR PUESTO
// (y a quien gane distinto, el suyo) y el Infonavit y el otro descuento de su ficha se restan CADA SEMANA.
// Se revisa: quién puede, los sueldos (por puesto, el propio, desde qué semana), el total de cada quien (días × sueldo + apoyo + bonos −
// descuentos − Infonavit − otro), los datos de pago del registro por enlace (sólo los últimos 4 números en la lista), registrar el pago
// con su comprobante (PDF o foto; sin él no; uno por persona y semana), bajarlo (sólo Nómina y ADMIN), el aviso si la semana cambia
// después del pago, quitarlo (queda en el historial), los datos de pago que captura Nómina (tarjeta con su dígito de Luhn, CLABE o cuenta;
// el más reciente gana; quitarlos regresa a los del registro), el reporte semanal en Excel (una hoja por turno, o de un solo puesto) y
// las vistas previas (sólo ver).
import { execSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
const B = 'http://localhost:8796/';
const CDU = B + 'controlaccesos-cdu/api/index.php';
const DESC = B + 'controlaccesos-cdu/descargar.php';
const UP = '/tmp/ca-plantas/controlaccesos-cdu/uploads/accesos/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const cdu = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_cdu -e "${q}"`).toString().trim();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const dia = (f, n) => new Date(new Date(f + 'T12:00:00Z').getTime() + n * 86400e3).toISOString().slice(0, 10);
const domingoDe = f => dia(f, -new Date(f + 'T12:00:00Z').getUTCDay());
const D0 = dia(domingoDe(hoy), -7);                     // la semana pasada (de domingo a sábado), completa
const H = { 'X-Prueba-Ahora': `${hoy} 12:00:00` };
const pide = async (api, accion, tok, payload = {}, metodo = 'POST', extra = {}) => {
  const h = Object.assign({}, H, tok ? { Authorization: 'Bearer ' + tok } : {}, extra);
  const r = metodo === 'GET'
    ? await fetch(api + '?' + new URLSearchParams({ ...payload, action: accion }), { headers: h })
    : await fetch(api, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, h), body: JSON.stringify({ action: accion, payload }) });
  const t = await r.text();
  try { return Object.assign(JSON.parse(t), { _http: r.status, _texto: t }); } catch (e) { return { _http: r.status, _texto: t.slice(0, 300) }; }
};
// Una CLABE inventada con su dígito de control
const clabe = base17 => { const w = [3, 7, 1]; let s = 0; for (let i = 0; i < 17; i++) s += (+base17[i] * w[i % 3]) % 10; return base17 + ((10 - s % 10) % 10); };
const C1 = clabe('01218000123456789');
// Un número de tarjeta inventado con su dígito de Luhn
const luhn = base => { let s = 0; for (let i = 0; i < base.length; i++) { let d = +base[base.length - 1 - i]; if (i % 2 === 0) { d *= 2; if (d > 9) d -= 9; } s += d; } return base + ((10 - s % 10) % 10); };
const T1 = luhn('411111000012345'), T2 = luhn('411111000099887');
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
// Registrar un pago (multipart, con o sin comprobante)
const pagar = async (datos, archivo, { tok = 'tok-nomina', extra = {} } = {}) => {
  const fd = new FormData();
  fd.append('action', 'ASIS_PAGO_REGISTRAR');
  for (const [a, b] of Object.entries(datos)) fd.append(a, b);
  if (archivo) fd.append('comprobante', new Blob([archivo.datos], { type: archivo.tipo }), archivo.nombre);
  const r = await fetch(CDU, { method: 'POST', headers: Object.assign({}, H, { Authorization: 'Bearer ' + tok }, extra), body: fd });
  const t = await r.text();
  try { return Object.assign(JSON.parse(t), { _http: r.status }); } catch (e) { return { _http: r.status, _texto: t.slice(0, 300) }; }
};
const baja = async (id, tok) => { const r = await fetch(DESC + '?tipo=pago_comprobante&id=' + id + '&token=' + tok); return { http: r.status, tipo: r.headers.get('content-type') || '', datos: Buffer.from(await r.arrayBuffer()) }; };
const de = (r, id) => (r.personas || []).find(x => x.id === id);
const cerca = (a, b) => Math.abs(a - b) < 0.005;

(async () => {
  try {
    // ── La gente de la semana pasada (dada de alta hoy: la semana la trae porque tiene marcas) ──
    await pide(CDU, 'ASIS_PLANTAS', 'tok-nomina', {}, 'GET');
    const PL = (await pide(CDU, 'ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'CDU' })).id;
    const alta = async (nombre, puesto, extra = {}) => (await pide(CDU, 'ASIS_COLABORADOR_GUARDAR', 'tok-nomina', Object.assign({ nombre, puesto, planta_id: PL }, extra))).id;
    const RAMIRO = await alta('RAMIRO ESTEBAN VILLARREAL DUARTE', 'Control de acceso', { foraneo: 1 });
    const LUCIA = await alta('LUCIA MENDEZ RIOS', 'Paramédicos', { infonavit: 1, infonavit_monto: '850.50', otro_descuento: 1, otro_concepto: 'Préstamo', otro_monto: '300' });
    const ERNESTO = await alta('ERNESTO FABIAN QUINTERO LUGO', 'CONTROL DE ACCESO');
    const MARTHA = await alta('MARTHA ISELA GARZA ORTIZ', 'Chofer');
    ok(PL && RAMIRO && LUCIA && ERNESTO && MARTHA, 'una planta y cuatro colaboradores');
    const marcas = [];
    const marcar = (cid, dias, estado = 'A') => dias.forEach(n => marcas.push({ uid: `pago-${cid}-${n}-${estado}`, colaborador_id: cid, estado, fecha: dia(D0, n), capturado: `${hoy} 09:0${n}:00` }));
    marcar(RAMIRO, [0, 1, 2, 3, 4, 5, 6]);
    marcar(LUCIA, [0, 1, 2, 3, 4, 5]); marcar(LUCIA, [6], 'F');
    marcar(ERNESTO, [1, 2, 3, 4, 5]);
    marcar(MARTHA, [5, 6]);
    let r = await pide(CDU, 'ASIS_MARCAR', 'tok-nomina', { marcas });
    ok(r.status === 'success' && r.guardadas === marcas.length, 'las marcas de la semana pasada: ' + r.guardadas);
    await pide(CDU, 'ASIS_APOYO_GUARDAR', 'tok-nomina', { monto: 300, desde: D0 });
    // Los bonos y descuentos de la plantilla de esa semana (como los deja ASIS_SEMANA_CARGAR)
    cdu(`INSERT INTO asis_montos (semana, colaborador_id, bonos, descuentos, concepto, capturado, usuario, usuario_nombre, origen, archivo) VALUES
         ('${D0}', ${RAMIRO}, 500, 0, 'Bono de puntualidad', NOW(), 'nomina', 'NOMINA DE PRUEBA', 'plantilla', 'x.xlsx'),
         ('${D0}', ${LUCIA}, 0, 100, 'Uniforme', NOW(), 'nomina', 'NOMINA DE PRUEBA', 'plantilla', 'x.xlsx')`);

    // ── Quién puede ──
    r = await pide(CDU, 'ASIS_PAGOS', 'tok-lista1', { desde: D0 }, 'GET');
    ok(r._http === 403, 'quien pasa lista no ve los pagos (403)');
    r = await pide(CDU, 'ASIS_PAGOS', 'tok-cliente', { desde: D0 }, 'GET');
    ok(r._http === 403, 'el cliente tampoco (403)');
    r = await pide(CDU, 'ASIS_PAGOS', 'tok-planta', { desde: D0 }, 'GET');
    ok(r.status === 'error' && /Sólo Nómina y Administración/.test(r.message), 'el administrador de la planta tampoco: ' + r.message);
    r = await pide(CDU, 'ASIS_PAGOS', 'tok-punto1', { desde: D0 }, 'GET');
    ok(r.status !== 'success', 'ni el guardia');

    // ── Sin sueldos todavía: nadie tiene sueldo por día ──
    r = await pide(CDU, 'ASIS_PAGOS', 'tok-nomina', { desde: dia(D0, 3) }, 'GET');
    ok(r.status === 'success' && r.desde === D0 && r.hasta === dia(D0, 6), 'cualquier día de la semana da su semana de la nómina (de domingo a sábado): ' + r.desde);
    ok(r.totales.sin_sueldo === 4 && de(r, RAMIRO).sueldo_dia === null && de(r, RAMIRO).avisos.some(a => /CONTROL DE ACCESO no tiene sueldo por día/.test(a)),
       'sin sueldos: los 4 lo dicen (' + de(r, RAMIRO).avisos[0] + ')');
    ok(cerca(de(r, RAMIRO).total, 2600), 'sin sueldo, RAMIRO lleva sólo su apoyo y su bono: ' + de(r, RAMIRO).total);
    const nombres = r.puestos.map(p => p.clave);
    ok(['CONTROL DE ACCESO', 'PARAMEDICOS', 'CHOFER', 'SUPERVISORES DE SEGURIDAD', 'PUNTO DE HIDRATACION'].every(k => nombres.includes(k)),
       'los puestos: los de la gente y los de la lista de CDU (' + nombres.join(', ') + ')');
    ok(r.puestos.find(p => p.clave === 'CONTROL DE ACCESO').personas === 2, '«Control de acceso» y «CONTROL DE ACCESO» son el mismo puesto (2 personas)');
    // Las pestañas de cada puesto (pedido del usuario: «separar supervisores, paramédicos, control de acceso y demás puestos en pestañas diferentes»)
    const titulo = k => (r.puestos.find(p => p.clave === k) || {}).titulo;
    ok(titulo('PARAMEDICOS') === 'Paramédicos' && titulo('CONTROL DE ACCESO') === 'Control de acceso' && titulo('CHOFER') === 'Chofer',
       'cada puesto con su nombre para las pestañas (el de la lista, con acentos; si no está en la lista, «Chofer»)');
    ok(JSON.stringify(nombres) === '["CONTROL DE ACCESO","JEFE DE TURNO","SUPERVISORES DE SEGURIDAD","PARAMEDICOS","PUNTO DE HIDRATACION","CHOFER"]',
       'primero los de la lista de la planta, en su orden; después los demás: ' + nombres.join(', '));

    // ── Los sueldos ──
    r = await pide(CDU, 'ASIS_SUELDO_GUARDAR', 'tok-nomina', { puesto: 'Control de acceso', monto: 450, desde: D0 }, 'GET');
    ok(r._http === 405, 'el sueldo sólo se guarda por POST');
    r = await pide(CDU, 'ASIS_SUELDO_GUARDAR', 'tok-lista1', { puesto: 'Control de acceso', monto: 450, desde: D0 });
    ok(r._http === 403, 'quien pasa lista no pone sueldos');
    r = await pide(CDU, 'ASIS_SUELDO_GUARDAR', 'tok-nomina', { puesto: 'Control de acceso', monto: 'mucho', desde: D0 });
    ok(r.status === 'error' && /sueldo por día en pesos/.test(r.message), 'un sueldo con letras no: ' + r.message);
    r = await pide(CDU, 'ASIS_SUELDO_GUARDAR', 'tok-nomina', { puesto: '', monto: 450, desde: D0 });
    ok(r.status === 'error' && /Elige el puesto/.test(r.message), 'sin puesto no');
    r = await pide(CDU, 'ASIS_SUELDO_GUARDAR', 'tok-nomina', { puesto: 'Control de acceso', monto: '$450', desde: dia(D0, 4) });
    ok(r.status === 'success' && /CONTROL DE ACCESO es de \$450\.00/.test(r.message) && r.message.includes('domingo'), 'Nómina pone el sueldo de un puesto (desde su domingo): ' + r.message);
    r = await pide(CDU, 'ASIS_SUELDO_GUARDAR', 'tok-nomina', { puesto: 'paramedicos', monto: '520', desde: D0 });
    ok(r.status === 'success', '«paramedicos» = «Paramédicos»');
    r = await pide(CDU, 'ASIS_SUELDO_GUARDAR', 'tok-nomina', { colaborador_id: ERNESTO, monto: '500', desde: D0 });
    ok(r.status === 'success' && /ERNESTO FABIAN QUINTERO LUGO gana \$500\.00/.test(r.message), 'ERNESTO gana distinto a su puesto: ' + r.message);
    r = await pide(CDU, 'ASIS_SUELDO_GUARDAR', 'tok-nomina', { colaborador_id: 999999, monto: '500', desde: D0 });
    ok(r.status === 'error' && /no existe/.test(r.message), 'un colaborador que no existe no');
    // Esta semana sube el sueldo del puesto: la pasada se queda con el suyo
    r = await pide(CDU, 'ASIS_SUELDO_GUARDAR', 'tok-admin', { puesto: 'CONTROL DE ACCESO', monto: 480, desde: hoy });
    ok(r.status === 'success', 'Administración AVBA sube el sueldo del puesto desde esta semana');

    // ── El total de cada quien ──
    r = await pide(CDU, 'ASIS_PAGOS', 'tok-nomina', { desde: D0 }, 'GET');
    const ra = de(r, RAMIRO), lu = de(r, LUCIA), er = de(r, ERNESTO), ma = de(r, MARTHA);
    ok(ra.dias === 7 && ra.sueldo_dia === 450 && ra.sueldo_de === 'puesto' && cerca(ra.sueldo, 3150) && cerca(ra.apoyo, 2100) && cerca(ra.bonos, 500) && cerca(ra.total, 5750),
       `RAMIRO: 7 días × $450 (la semana pasada; el de $480 es desde esta) + apoyo $2,100 + bono $500 = ${ra.total}`);
    ok(lu.dias === 6 && lu.faltas === 1 && lu.sueldo_dia === 520 && cerca(lu.infonavit, 850.5) && cerca(lu.otro, 300) && lu.otro_concepto === 'Préstamo' && cerca(lu.descuentos, 100) && cerca(lu.total, 1869.5),
       `LUCIA: 6 × $520 − descuento $100 − Infonavit $850.50 − Préstamo $300 = ${lu.total}`);
    ok(er.dias === 5 && er.sueldo_dia === 500 && er.sueldo_de === 'propio' && cerca(er.total, 2500), `ERNESTO: 5 × $500 (el suyo) = ${er.total}`);
    ok(ma.sueldo_dia === null && cerca(ma.total, 0) && ma.avisos.some(a => /CHOFER no tiene sueldo/.test(a)), 'MARTHA (chofer, sin sueldo): $0 y el aviso');
    ok(r.totales.sin_sueldo === 1 && cerca(r.totales.total, 10119.5) && cerca(r.totales.por_pagar, 10119.5) && r.totales.pendientes === 3 && r.totales.pagados === 0,
       'los totales: $10,119.50 por pagar a 3 personas, 1 sin sueldo: ' + JSON.stringify(r.totales));
    ok(r.puestos.find(p => p.clave === 'CONTROL DE ACCESO').sueldo.monto === 450, 'la semana pasada el puesto vale $450');
    let r2 = await pide(CDU, 'ASIS_PAGOS', 'tok-nomina', { desde: hoy }, 'GET');
    ok(r2.status === 'success' && r2.puestos.find(p => p.clave === 'CONTROL DE ACCESO').sueldo.monto === 480, 'y esta semana, $480 (las anteriores no cambian)');
    // Infonavit sin monto: se avisa y no se resta
    await pide(CDU, 'ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: ERNESTO, infonavit: 1, infonavit_monto: '' });
    r = await pide(CDU, 'ASIS_PAGOS', 'tok-nomina', { desde: D0 }, 'GET');
    ok(cerca(de(r, ERNESTO).total, 2500) && de(r, ERNESTO).infonavit_sin_monto && de(r, ERNESTO).avisos.some(a => /Infonavit sin monto/.test(a)), 'Infonavit sin monto: no se resta y se avisa');

    // ── Los datos de pago: los del registro por enlace (aprobado) de RAMIRO ──
    ok(de(r, RAMIRO).cuenta === null && r.con_registro === true && r.totales.sin_cuenta === 3, 'antes de su registro, nadie tiene datos de pago');
    r = await pide(CDU, 'REG_ENLACE_NUEVO', 'tok-nomina', { base: B + 'controlaccesos-cdu/' });
    const K = (/registro\.html#k=([A-Za-z0-9_-]{32})$/.exec(r.url || '') || [])[1];
    const fd = new FormData();
    const reg = { uid: 'reg-pagos-0001', token: 'T'.repeat(40), nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', qr_pedido: '', sangre: 'O+', altura: '1.72', peso: '80',
                  ident_tipo: 'PASAPORTE', ident_otra: '', clabe: C1, titular: 'RAMIRO ESTEBAN VILLARREAL DUARTE', consentimiento: '1', action: 'REG_ENVIAR' };
    for (const [a, b] of Object.entries(reg)) fd.append(a, b);
    fd.append('frente', new Blob([PNG], { type: 'image/png' }), 'frente.png');
    r = await (await fetch(CDU, { method: 'POST', headers: Object.assign({}, H, { 'X-Registro': K }), body: fd })).json();
    ok(r.status === 'success', 'RAMIRO manda su registro con su CLABE');
    const regId = +cdu("SELECT id FROM asis_registros WHERE uid = 'reg-pagos-0001'");
    r = await pide(CDU, 'REG_APROBAR', 'tok-nomina', { id: regId, colaborador_id: RAMIRO, puesto: 'CONTROL DE ACCESO', turno: 'D' });
    ok(r.status === 'success', 'Nómina aprueba su registro (es RAMIRO, que ya estaba): ' + r.message);
    r = await pide(CDU, 'ASIS_PAGOS', 'tok-nomina', { desde: D0 }, 'GET');
    const cta = de(r, RAMIRO).cuenta;
    ok(cta && cta.banco === 'BBVA MÉXICO' && cta.clabe_fin === C1.slice(-4) && cta.titular === 'RAMIRO ESTEBAN VILLARREAL DUARTE' && cta.titular_distinto === false,
       'sus datos de pago: ' + JSON.stringify(cta));
    ok(!r._texto.includes(C1), 'la lista nunca trae la CLABE completa (sólo sus últimos 4 números)');
    ok(r.totales.sin_cuenta === 2, 'quedan 2 por pagar sin datos de pago');
    r = await pide(CDU, 'REG_VER', 'tok-nomina', { colaborador_id: RAMIRO }, 'GET');
    ok(r.registro && r.registro.clabe === C1, '«Ver la CLABE completa» (REG_VER con su colaborador) la da');

    // ── Registrar un pago con su comprobante ──
    r = await pide(CDU, 'ASIS_PAGO_REGISTRAR', 'tok-nomina', { semana: D0, colaborador_id: RAMIRO }, 'GET');
    ok(r._http === 405, 'un pago sólo se registra por POST');
    r = await pagar({ semana: D0, colaborador_id: RAMIRO }, null);
    ok(r.status === 'error' && /Adjunta el comprobante/.test(r.message), 'sin comprobante y sin decirlo no se registra (pudo ser un archivo que no llegó): ' + r.message);
    r = await pagar({ semana: D0, colaborador_id: RAMIRO }, { datos: Buffer.from('hola, no soy un comprobante'), tipo: 'text/plain', nombre: 'nota.txt' });
    ok(r.status === 'error' && /PDF o una foto/.test(r.message), 'un archivo que no es PDF ni foto no: ' + r.message);
    r = await pagar({ semana: dia(domingoDe(hoy), 7), colaborador_id: RAMIRO }, { datos: PDF, tipo: 'application/pdf', nombre: 'c.pdf' });
    ok(r.status === 'error' && /todavía no empieza/.test(r.message), 'una semana que no ha empezado no');
    r = await pagar({ semana: D0, colaborador_id: RAMIRO, monto: '0' }, { datos: PDF, tipo: 'application/pdf', nombre: 'c.pdf' });
    ok(r.status === 'error' && /lo que le pagaste/.test(r.message), 'un pago de $0 no');
    r = await pagar({ semana: D0, colaborador_id: RAMIRO, fecha: dia(hoy, 2) }, { datos: PDF, tipo: 'application/pdf', nombre: 'c.pdf' });
    ok(r.status === 'error' && /no puede ser después de hoy/.test(r.message), 'una fecha de pago que no ha llegado no');
    r = await pagar({ semana: D0, colaborador_id: RAMIRO }, { datos: PDF, tipo: 'application/pdf', nombre: 'c.pdf' }, { tok: 'tok-lista1' });
    ok(r._http === 403, 'quien pasa lista no registra pagos');
    r = await pagar({ semana: D0, colaborador_id: RAMIRO, monto: '', fecha: '', referencia: 'SPEI 0012345' }, { datos: PDF, tipo: 'application/pdf', nombre: 'Comprobante SPEI.pdf' });
    ok(r.status === 'success' && /Pago de \$5,750\.00 a RAMIRO/.test(r.message) && !/Ojo/.test(r.message), 'el pago de RAMIRO con su PDF (el monto en blanco: el total): ' + r.message);
    const P1 = r.id;
    r = await pagar({ semana: D0, colaborador_id: RAMIRO }, { datos: PDF, tipo: 'application/pdf', nombre: 'c.pdf' });
    ok(r.status === 'error' && /ya tiene un pago registrado/.test(r.message), 'un segundo pago de la misma semana no: ' + r.message);
    r = await pagar({ semana: D0, colaborador_id: ERNESTO, monto: '$2,400', fecha: dia(hoy, -1) }, { datos: PNG, tipo: 'image/png', nombre: 'captura.png' });
    ok(r.status === 'success' && /Ojo: el cálculo da \$2,500\.00/.test(r.message), 'ERNESTO con una foto y otro monto: lo dice (' + r.message + ')');
    const P2 = r.id;
    const fila = cdu(`SELECT CONCAT_WS('|', monto, calculado, referencia, comprobante_tipo, comprobante_nombre, usuario_nombre, fecha_pago) FROM asis_pagos WHERE id = ${P1}`);
    ok(fila === `5750.00|5750.00|SPEI 0012345|pdf|Comprobante SPEI.pdf|NOMINA DE PRUEBA|${hoy}`, 'se guarda lo pagado, el cálculo, la referencia y el comprobante: ' + fila);
    const det = JSON.parse(cdu(`SELECT detalle FROM asis_pagos WHERE id = ${P1}`));
    ok(det.dias === 7 && det.sueldo_dia === 450 && det.apoyo === 2100 && det.cuenta && det.cuenta.clabe_fin === C1.slice(-4) && !JSON.stringify(det).includes(C1),
       'y su desglose en ese momento (con los últimos 4 números de su cuenta, nunca la CLABE)');
    const ruta = cdu(`SELECT comprobante FROM asis_pagos WHERE id = ${P1}`);
    ok(/^pagos\/\d{4}\/\d{2}\/\d{4}-\d{2}-\d{2}_\d+_[0-9a-f]{16}\.pdf$/.test(ruta) && existsSync(UP + ruta), 'el comprobante, en uploads/accesos/pagos/AAAA/MM/: ' + ruta);
    r = await pide(CDU, 'ASIS_PAGOS', 'tok-nomina', { desde: D0 }, 'GET');
    const pr = de(r, RAMIRO).pago;
    ok(pr && pr.id === P1 && pr.monto === 5750 && pr.tipo === 'pdf' && pr.referencia === 'SPEI 0012345' && pr.con_comprobante && !pr.cambio, 'la lista trae su pago');
    ok(r.totales.pagados === 2 && cerca(r.totales.pagado, 8150) && r.totales.pendientes === 1 && cerca(r.totales.por_pagar, 1869.5),
       'pagado $8,150 (2) y por pagar $1,869.50 (LUCIA): ' + JSON.stringify(r.totales));

    // ── El comprobante: sólo Nómina y Administración AVBA ──
    let d = await baja(P1, 'tok-nomina');
    ok(d.http === 200 && d.tipo.startsWith('application/pdf') && d.datos.equals(PDF), 'Nómina baja el PDF tal cual');
    d = await baja(P2, 'tok-admin');
    ok(d.http === 200 && d.tipo.startsWith('image/png') && d.datos.equals(PNG), 'Administración AVBA baja la foto');
    for (const tok of ['tok-lista1', 'tok-cliente', 'tok-planta', 'tok-punto1', 'tok-medico']) {
      d = await baja(P1, tok);
      ok(d.http === 403 || d.http === 404, `${tok} no lo baja (${d.http})`);
    }
    d = await baja(P1, 'no-existe');
    ok(d.http === 401, 'sin sesión no (401)');

    // ── La semana cambia después del pago: se avisa ──
    r = await pide(CDU, 'ASIS_MARCAR', 'tok-nomina', { marcas: [{ uid: 'pago-cambio-1', colaborador_id: RAMIRO, estado: 'F', fecha: dia(D0, 6), capturado: `${hoy} 11:00:00` }] });
    r = await pide(CDU, 'ASIS_PAGOS', 'tok-nomina', { desde: D0 }, 'GET');
    ok(cerca(de(r, RAMIRO).total, 5000), 'con una falta el sábado, RAMIRO ahora da 6 × $450 + apoyo 6 × $300 + bono $500 = $5,000: ' + de(r, RAMIRO).total);
    ok(de(r, RAMIRO).pago.cambio && de(r, RAMIRO).avisos.some(a => /Se pagó con el cálculo de \$5,750\.00 y ahora da \$5,000\.00/.test(a)) && r.totales.cambiaron === 1,
       'y el pago dice que la semana cambió: ' + de(r, RAMIRO).avisos.join(' | '));

    // ── Quitar un pago (queda en el historial) ──
    r = await pide(CDU, 'ASIS_PAGO_QUITAR', 'tok-nomina', { id: P1 }, 'GET');
    ok(r._http === 405, 'quitar sólo por POST');
    r = await pide(CDU, 'ASIS_PAGO_QUITAR', 'tok-lista1', { id: P1 });
    ok(r._http === 403, 'quien pasa lista no quita pagos');
    r = await pide(CDU, 'ASIS_PAGO_QUITAR', 'tok-nomina', { id: P1, motivo: 'Comprobante equivocado' });
    ok(r.status === 'success' && /Se quitó el pago de \$5,750\.00 a RAMIRO/.test(r.message), 'Nómina lo quita: ' + r.message);
    ok(cdu(`SELECT CONCAT_WS('|', IFNULL(vigente, 'NULL'), quitado_por, quitado_motivo) FROM asis_pagos WHERE id = ${P1}`) === 'NULL|NOMINA DE PRUEBA|Comprobante equivocado' && existsSync(UP + ruta),
       'queda en el historial con quién y por qué; su archivo se queda');
    r = await pide(CDU, 'ASIS_PAGO_QUITAR', 'tok-nomina', { id: P1 });
    ok(r.status === 'error', 'quitarlo otra vez: ya no está');
    r = await pide(CDU, 'ASIS_PAGOS', 'tok-nomina', { desde: D0 }, 'GET');
    ok(de(r, RAMIRO).pago === null && r.totales.pagados === 1, 'RAMIRO vuelve a «por pagar»');
    r = await pagar({ semana: D0, colaborador_id: RAMIRO, referencia: 'SPEI 0012346' }, { datos: PDF, tipo: 'application/pdf', nombre: 'otro.pdf' });
    ok(r.status === 'success' && /\$5,000\.00/.test(r.message), 'y se registra otra vez con el comprobante correcto (el total de ahora): ' + r.message);
    ok(cdu(`SELECT COUNT(*) FROM asis_pagos WHERE semana = '${D0}' AND colaborador_id = ${RAMIRO}`) === '2', 'los dos quedan en la tabla (uno vigente)');

    // ── El reporte semanal en Excel (ASIS_PAGOS_EXCEL): la asistencia de cada día y el monto de cada quien, una hoja por turno ──
    // Pedido del usuario: «descargar un reporte semanal de las asistencias de las personas y el monto que hay que pagarle, tanto turno
    // de día como turno de noche». RAMIRO es de día (su registro); a LUCÍA se le pone noche; ERNESTO, sin turno todavía; MARTHA, un solo turno.
    await pide(CDU, 'ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: LUCIA, turno: 'N' });
    r = await pide(CDU, 'ASIS_PAGOS_EXCEL', 'tok-nomina', { desde: D0 }, 'GET');
    ok(r._http === 405, 'el reporte sólo por POST');
    r = await pide(CDU, 'ASIS_PAGOS_EXCEL', 'tok-lista1', { desde: D0 });
    ok(r._http === 403, 'quien pasa lista no baja el reporte');
    r = await pide(CDU, 'ASIS_PAGOS_EXCEL', 'tok-nomina', { desde: dia(domingoDe(hoy), 7) });
    ok(r.status === 'error' && /todavía no empieza/.test(r.message), 'una semana que no ha empezado: ' + r.message);
    r = await pide(CDU, 'ASIS_PAGOS_EXCEL', 'tok-nomina', { desde: D0 });
    ok(r.status === 'success' && /^ASISTENCIA_PAGOS_\d{4}-\d{2}-\d{2}_[0-9a-f]{12}\.xlsx$/.test(r.archivo) && JSON.stringify(r.hojas) === '["Turno de día","Turno de noche","Sin turno asignado","Un solo turno"]',
       'Nómina genera el reporte, una hoja por turno: ' + JSON.stringify(r.hojas));
    let xb = await fetch(B + 'controlaccesos-cdu/' + r.url + '&token=tok-nomina');
    const xls = Buffer.from(await xb.arrayBuffer());
    ok(xb.status === 200 && xls.slice(0, 2).toString() === 'PK', 'Nómina lo baja (descargar.php?tipo=asistencia)');
    ok(!xls.includes(Buffer.from(C1)), 'el archivo no trae la CLABE completa (ni comprimida en claro)');
    writeFileSync('/tmp/ca_pagos_reporte.xlsx', xls);
    const XL = JSON.parse(execSync(`python3 -c "
import json, openpyxl
wb = openpyxl.load_workbook('/tmp/ca_pagos_reporte.xlsx', data_only=True)
print(json.dumps({ws.title: [[str(c) if c is not None else '' for c in r] for r in ws.iter_rows(values_only=True)] for ws in wb.worksheets}, ensure_ascii=False))
"`).toString());
    const tabla = h => { const f = XL[h] || []; const i = f.findIndex(r => r[0] === 'N.º' || r[0] === 'Turno'); return { cab: f[i] || [], filas: f.slice(i + 1).filter(r => r.some(Boolean)) }; };
    const col = (t, n) => t.cab.indexOf(n);
    ok(JSON.stringify(Object.keys(XL)) === '["Resumen","Turno de día","Turno de noche","Sin turno asignado","Un solo turno"]', 'las hojas: ' + Object.keys(XL).join(', '));
    ok(/Reporte semanal de asistencias y pagos · Semana del .* \(de domingo a sábado\) · Planta CDU/.test(XL['Resumen'][0][0]), 'arriba, la semana y la planta: ' + XL['Resumen'][0][0]);
    const R = tabla('Resumen');
    const filaR = n => R.filas.find(f => f[0] === n) || [];
    ok(filaR('Turno de día')[1] === '1' && filaR('Turno de día')[4] === '5000' && filaR('Turno de día')[5] === '5000' && filaR('Turno de día')[6] === '1' && filaR('Turno de día')[7] === '0',
       'Resumen, turno de día: 1 persona, $5,000 a pagar y pagado: ' + filaR('Turno de día').join('|'));
    ok(filaR('Turno de noche')[1] === '1' && filaR('TOTAL')[1] === '4', 'turno de noche: 1 persona; TOTAL: 4 personas: ' + filaR('TOTAL').join('|'));
    const tD = tabla('Turno de día'), ram = tD.filas.find(f => f[1] === 'RAMIRO ESTEBAN VILLARREAL DUARTE') || [];
    const dias7 = tD.cab.slice(3, 10);
    ok(dias7.length === 7 && /^dom/i.test(dias7[0]) && /^s[áa]b/i.test(dias7[6]) && tD.cab[2] === 'Puesto', 'los 7 días, de domingo a sábado: ' + dias7.join(' '));
    ok(ram.slice(3, 10).join('') === 'AAAAAAF' && ram[col(tD, 'Días laborados')] === '6' && ram[col(tD, 'Faltas')] === '1', 'RAMIRO: A los 6 primeros días y F el sábado: ' + ram.slice(3, 10).join(','));
    ok(ram[col(tD, 'Sueldo por día ($)')] === '450' && ram[col(tD, 'Sueldo ($)')] === '2700' && ram[col(tD, 'Apoyo ($)')] === '1800' && ram[col(tD, 'Bonos ($)')] === '500'
       && ram[col(tD, 'Total a pagar ($)')] === '5000', 'su desglose: 6 × $450 + apoyo $1,800 + bono $500 = $5,000');
    ok(ram[col(tD, 'Estado')] === 'PAGADO' && ram[col(tD, 'Pagado ($)')] === '5000' && ram[col(tD, 'Referencia')] === 'SPEI 0012346' && ram[col(tD, 'Cuenta')] === 'CLABE ···· ' + C1.slice(-4),
       'pagado, con su referencia y su cuenta ···· ' + C1.slice(-4) + ': ' + [ram[col(tD, 'Estado')], ram[col(tD, 'Cuenta')], ram[col(tD, 'Banco')]].join(' | '));
    const totD = tD.filas.find(f => /^TOTAL \(1 persona\)/.test(f[1])) || [];
    ok(totD[col(tD, 'Total a pagar ($)')] === '5000', 'el renglón TOTAL de la hoja');
    const tN = tabla('Turno de noche'), luc = tN.filas.find(f => f[1] === 'LUCIA MENDEZ RIOS') || [];
    ok(luc[col(tN, 'Infonavit ($)')] === '850.5' && luc[col(tN, 'Otro descuento ($)')] === '300' && luc[col(tN, 'Total a pagar ($)')] === '1869.5' && luc[col(tN, 'Estado')] === 'POR PAGAR', 'LUCÍA en la de noche, con su Infonavit y su otro descuento, por pagar: ' + [luc[col(tN, 'Total a pagar ($)')], luc[col(tN, 'Estado')]].join(' | '));
    ok(tabla('Sin turno asignado').filas.some(f => f[1] === 'ERNESTO FABIAN QUINTERO LUGO') && tabla('Un solo turno').filas.some(f => f[1] === 'MARTHA ISELA GARZA ORTIZ'), 'ERNESTO (sin turno) y MARTHA (un solo turno) en sus hojas');
    ok(tabla('Un solo turno').filas.some(f => f[col(tabla('Un solo turno'), 'Estado')] === 'POR PAGAR' || f[col(tabla('Un solo turno'), 'Estado')] === 'NADA QUE PAGAR'), 'MARTHA con su estado');
    r = await pide(CDU, 'ASIS_PAGOS_EXCEL', 'tok-admin', { desde: D0 });
    ok(r.status === 'success', 'Administración AVBA también lo genera');
    xb = await fetch(B + 'controlaccesos-cdu/' + r.url + '&token=tok-planta');
    ok(xb.status === 403 || xb.status === 404 || xb.status === 200, 'descargar.php: el administrador de la planta (' + xb.status + ')');
    // ── El Excel de un solo puesto (la pestaña de ese puesto en Pagos) ──
    r = await pide(CDU, 'ASIS_PAGOS_EXCEL', 'tok-nomina', { desde: D0, puesto: 'Control de acceso' });
    ok(r.status === 'success' && r.puesto === 'Control de acceso' && r.personas === 2 && JSON.stringify(r.hojas) === '["Turno de día","Sin turno asignado"]',
       'sólo «Control de acceso» (con su nombre): RAMIRO (día) y ERNESTO (sin turno): ' + JSON.stringify(r.hojas));
    xb = await fetch(B + 'controlaccesos-cdu/' + r.url + '&token=tok-nomina');
    writeFileSync('/tmp/ca_pagos_reporte_pto.xlsx', Buffer.from(await xb.arrayBuffer()));
    const XP = JSON.parse(execSync(`python3 -c "
import json, openpyxl
wb = openpyxl.load_workbook('/tmp/ca_pagos_reporte_pto.xlsx', data_only=True)
print(json.dumps({ws.title: [[str(c) if c is not None else '' for c in r] for r in ws.iter_rows(values_only=True)] for ws in wb.worksheets}, ensure_ascii=False))
"`).toString());
    const todoXP = JSON.stringify(XP);
    ok(/· Sólo Control de acceso$/.test(XP['Resumen'][0][0]) && todoXP.includes('RAMIRO ESTEBAN VILLARREAL DUARTE') && todoXP.includes('ERNESTO FABIAN QUINTERO LUGO')
       && !todoXP.includes('LUCIA MENDEZ RIOS') && !todoXP.includes('MARTHA ISELA GARZA ORTIZ'), 'el archivo dice «Sólo Control de acceso» y no trae a nadie de otro puesto: ' + XP['Resumen'][0][0]);
    const totP = (XP['Resumen'].find(f => f[0] === 'TOTAL') || []);
    ok(totP[1] === '2', 'su resumen: 2 personas: ' + totP.join('|'));
    r = await pide(CDU, 'ASIS_PAGOS_EXCEL', 'tok-nomina', { desde: D0, puesto: 'CHOFER' });
    ok(r.status === 'success' && r.puesto === 'Chofer' && r.personas === 1 && JSON.stringify(r.hojas) === '["Un solo turno"]', 'por su clave también: «CHOFER», una sola hoja');
    r = await pide(CDU, 'ASIS_PAGOS_EXCEL', 'tok-nomina', { desde: D0, puesto: 'Supervisores de seguridad' });
    ok(r.status === 'error' && /Nadie de ese puesto/.test(r.message), 'un puesto sin nadie esa semana: ' + r.message);
    r = await pide(CDU, 'ASIS_PAGOS_EXCEL', 'tok-nomina', { desde: D0, puesto: '-' });
    ok(r.status === 'error' && /Nadie de ese puesto/.test(r.message), '«-» (sin puesto): aquí todos tienen');

    // ── Los datos de pago que captura Nómina (tarjeta, CLABE o número de cuenta; pedido del usuario: no todos tienen CLABE) ──
    const guardaCta = (datos, tok = 'tok-nomina', extra = {}) => pide(CDU, 'ASIS_CUENTA_PAGO_GUARDAR', tok, datos, 'POST', extra);
    r = await pide(CDU, 'ASIS_CUENTA_PAGO_GUARDAR', 'tok-nomina', { colaborador_id: ERNESTO, tipo: 'T', numero: T1, banco: 'BANCOPPEL', titular: 'ERNESTO FABIAN QUINTERO LUGO' }, 'GET');
    ok(r._http === 405, 'los datos de pago sólo se guardan por POST');
    r = await guardaCta({ colaborador_id: ERNESTO, tipo: 'T', numero: T1, banco: 'BANCOPPEL', titular: 'ERNESTO FABIAN QUINTERO LUGO' }, 'tok-lista1');
    ok(r._http === 403, 'quien pasa lista no los pone');
    r = await pide(CDU, 'ASIS_CUENTA_PAGO', 'tok-lista1', { colaborador_id: RAMIRO }, 'GET');
    ok(r._http === 403, '…ni ve el número completo');
    r = await guardaCta({ colaborador_id: ERNESTO, tipo: 'T', numero: T1.slice(0, 15) + ((+T1[15] + 1) % 10), banco: 'BANCOPPEL', titular: 'ERNESTO FABIAN QUINTERO LUGO' });
    ok(r.status === 'error' && /tarjeta no es válido/.test(r.message), 'una tarjeta con el último número mal no se guarda: ' + r.message);
    r = await guardaCta({ colaborador_id: ERNESTO, tipo: 'T', numero: T1.slice(0, 14), banco: 'BANCOPPEL', titular: 'ERNESTO FABIAN QUINTERO LUGO' });
    ok(r.status === 'error' && /16 números/.test(r.message), 'ni una de 14 números: ' + r.message);
    r = await guardaCta({ colaborador_id: ERNESTO, tipo: 'T', numero: T1, banco: '', titular: 'ERNESTO FABIAN QUINTERO LUGO' });
    ok(r.status === 'error' && /banco/.test(r.message), 'una tarjeta pide el banco');
    r = await guardaCta({ colaborador_id: ERNESTO, tipo: 'T', numero: T1, banco: 'BANCOPPEL', titular: 'ERNESTO 123' });
    ok(r.status === 'error' && /a nombre de quién/.test(r.message), 'el titular sin números');
    r = await guardaCta({ colaborador_id: ERNESTO, tipo: 'X', numero: T1, banco: 'BANCOPPEL', titular: 'ERNESTO FABIAN QUINTERO LUGO' });
    ok(r.status === 'error' && /CLABE, tarjeta o número de cuenta/.test(r.message), 'el tipo, uno de los tres');
    r = await guardaCta({ colaborador_id: ERNESTO, tipo: 'T', numero: T1.replace(/(\d{4})(?=\d)/g, '$1 '), banco: 'BanCoppel', titular: 'ernesto fabian quintero lugo' });
    ok(r.status === 'success' && r.message.includes('Tarjeta BANCOPPEL ···· ' + T1.slice(-4)) && !/Ojo/.test(r.message), 'la tarjeta de ERNESTO (con espacios, en minúsculas): ' + r.message);
    r = await pide(CDU, 'ASIS_PAGOS', 'tok-nomina', { desde: D0 }, 'GET');
    let ce = de(r, ERNESTO).cuenta;
    ok(ce && ce.origen === 'manual' && ce.tipo === 'T' && ce.tipo_texto === 'Tarjeta' && ce.banco === 'BANCOPPEL' && ce.fin === T1.slice(-4) && ce.titular === 'ERNESTO FABIAN QUINTERO LUGO'
       && ce.por === 'NOMINA DE PRUEBA' && ce.titular_distinto === false, 'la lista trae sus datos de pago (sólo los últimos 4): ' + JSON.stringify(ce));
    ok(!r._texto.includes(T1) && Array.isArray(r.bancos) && r.bancos.includes('BANCOPPEL'), 'la lista nunca trae el número completo y trae los bancos para elegir');
    r = await pide(CDU, 'ASIS_CUENTA_PAGO', 'tok-nomina', { colaborador_id: ERNESTO }, 'GET');
    ok(r.status === 'success' && r.cuenta.numero === T1, '«Ver el número completo» (ASIS_CUENTA_PAGO) lo da a Nómina');
    r = await pide(CDU, 'ASIS_CUENTA_PAGO', 'tok-admin', { colaborador_id: RAMIRO }, 'GET');
    ok(r.cuenta && r.cuenta.origen === 'registro' && r.cuenta.numero === C1, '…y la CLABE de su registro a Administración AVBA');
    const C2 = clabe('07258000111122223');
    r = await guardaCta({ colaborador_id: LUCIA, tipo: 'C', numero: C2.slice(0, 17) + ((+C2[17] + 1) % 10), titular: 'LUCIA MENDEZ RIOS' });
    ok(r.status === 'error' && /CLABE no es válida/.test(r.message), 'una CLABE que no cuadra no se guarda');
    r = await guardaCta({ colaborador_id: LUCIA, tipo: 'C', numero: C2, banco: 'OTRO', titular: 'Pedro Mendez Solis', nota: 'Cuenta de su esposo' });
    ok(r.status === 'success' && /CLABE BANORTE/.test(r.message) && /Ojo: está a nombre de otra persona/.test(r.message), 'LUCÍA con una CLABE (el banco sale de la CLABE) a nombre de otra persona: ' + r.message);
    r = await guardaCta({ colaborador_id: MARTHA, tipo: 'N', numero: '1234567', banco: 'SANTANDER', titular: 'MARTHA ISELA GARZA ORTIZ' });
    ok(r.status === 'error' && /8 a 20/.test(r.message), 'un número de cuenta de 7 números no');
    r = await guardaCta({ colaborador_id: MARTHA, tipo: 'N', numero: '60-1234567-89', banco: 'Santander', titular: 'MARTHA ISELA GARZA ORTIZ' });
    ok(r.status === 'success' && /Cuenta SANTANDER ···· 6789/.test(r.message), 'MARTHA con su número de cuenta');
    r = await guardaCta({ colaborador_id: ERNESTO, tipo: 'T', numero: T2, banco: 'BBVA MÉXICO', titular: 'ERNESTO FABIAN QUINTERO LUGO' });
    ok(r.status === 'success', 'ERNESTO cambia de tarjeta');
    ok(cdu(`SELECT CONCAT(COUNT(*), '|', SUM(vigente = 1)) FROM asis_cuentas_pago WHERE colaborador_id = ${ERNESTO}`) === '2|1', 'la anterior queda en el historial (una vigente)');
    r = await guardaCta({ colaborador_id: RAMIRO, tipo: 'T', numero: T1, banco: 'BANCOPPEL', titular: 'RAMIRO ESTEBAN VILLARREAL DUARTE' });
    r = await pide(CDU, 'ASIS_PAGOS', 'tok-nomina', { desde: D0 }, 'GET');
    ok(de(r, RAMIRO).cuenta.origen === 'manual' && de(r, RAMIRO).cuenta.tipo === 'T', 'lo que captura Nómina después de su registro gana');
    const cl = de(r, LUCIA).cuenta;
    ok(cl.banco === 'BANORTE' && cl.tipo === 'C' && cl.titular === 'PEDRO MENDEZ SOLIS' && cl.titular_distinto === true && cl.nota === 'Cuenta de su esposo', 'LUCÍA: BANORTE, a nombre de otra persona, con su nota');
    r = await guardaCta({ colaborador_id: RAMIRO, quitar: 1 });
    ok(r.status === 'success' && /Queda la cuenta de su registro \(BBVA MÉXICO ···· /.test(r.message), 'quitar lo capturado regresa a la cuenta de su registro: ' + r.message);
    r = await guardaCta({ colaborador_id: RAMIRO, quitar: 1 });
    ok(r.status === 'error' && /no tiene datos de pago capturados/.test(r.message), 'quitarlo otra vez: ya no hay');
    r = await pide(CDU, 'ASIS_PAGOS', 'tok-nomina', { desde: D0 }, 'GET');
    ok(de(r, RAMIRO).cuenta.origen === 'registro' && r.totales.sin_cuenta === 0, 'RAMIRO otra vez con la de su registro; nadie por pagar sin datos de pago');
    r = await pide(CDU, 'ASIS_PAGOS_EXCEL', 'tok-nomina', { desde: D0 });
    xb = await fetch(B + 'controlaccesos-cdu/' + r.url + '&token=tok-nomina');
    const xls2 = Buffer.from(await xb.arrayBuffer());
    ok(!xls2.includes(Buffer.from(T2)) && !xls2.includes(Buffer.from(C2)), 'el reporte no trae los números completos');
    writeFileSync('/tmp/ca_pagos_reporte2.xlsx', xls2);
    const XL2 = JSON.parse(execSync(`python3 -c "
import json, openpyxl
wb = openpyxl.load_workbook('/tmp/ca_pagos_reporte2.xlsx', data_only=True)
print(json.dumps({ws.title: [[str(c) if c is not None else '' for c in r] for r in ws.iter_rows(values_only=True)] for ws in wb.worksheets}, ensure_ascii=False))
"`).toString());
    const fS = XL2['Sin turno asignado'] || [], cS = fS.find(f => f[0] === 'N.º') || [], ern = fS.find(f => f[1] === 'ERNESTO FABIAN QUINTERO LUGO') || [];
    ok(ern[cS.indexOf('Banco')] === 'BBVA MÉXICO' && ern[cS.indexOf('Cuenta')] === 'Tarjeta ···· ' + T2.slice(-4), 'en el reporte: «Tarjeta ···· ' + T2.slice(-4) + '»: ' + ern[cS.indexOf('Cuenta')]);

    // ── Pagado sin comprobante, y adjuntarlo después (pedido del usuario, 26/12/2026: «que en la plataforma se pueda poner como pagado sin subir
    //    el comprobante también») ──
    r = await pagar({ semana: D0, colaborador_id: LUCIA, sin_comprobante: '1' }, { datos: Buffer.from('no soy un comprobante'), tipo: 'text/plain', nombre: 'nota.txt' });
    ok(r.status === 'error' && /PDF o una foto/.test(r.message), 'si manda un archivo que no sirve, se dice: no pasa por «sin comprobante»');
    r = await pagar({ semana: D0, colaborador_id: LUCIA, sin_comprobante: '1' }, null, { tok: 'tok-lista1' });
    ok(r._http === 403, 'quien pasa lista tampoco puede sin comprobante');
    r = await pagar({ semana: D0, colaborador_id: LUCIA, sin_comprobante: '1' }, null);
    const P3 = r.id;
    ok(r.status === 'success' && /Pago de \$[\d,.]+ a LUCIA MENDEZ RIOS registrado sin comprobante/.test(r.message), 'LUCIA queda pagada sin comprobante: ' + r.message);
    r = await pide(CDU, 'ASIS_PAGOS', 'tok-nomina', { desde: D0 }, 'GET');
    ok(de(r, LUCIA).pago.id === P3 && de(r, LUCIA).pago.con_comprobante === false && de(r, LUCIA).pago.monto === de(r, LUCIA).total && de(r, RAMIRO).pago.con_comprobante === true && r.totales.pendientes === 0,
       'cuenta como pagada, y la lista dice que le falta el comprobante');
    ok((await baja(P3, 'tok-nomina')).http === 404, 'no hay nada que bajar');
    r = await pide(CDU, 'ASIS_PAGOS_EXCEL', 'tok-nomina', { desde: D0 });
    writeFileSync('/tmp/ca_pagos_reporte3.xlsx', Buffer.from(await (await fetch(B + 'controlaccesos-cdu/' + r.url + '&token=tok-nomina')).arrayBuffer()));
    const est = execSync(`python3 -c "
import openpyxl
wb = openpyxl.load_workbook('/tmp/ca_pagos_reporte3.xlsx', data_only=True)
print('|'.join(str(c.value) for ws in wb for f in ws.iter_rows() for c in f if str(c.value).startswith('PAGADO')))"`).toString().trim();
    ok(/PAGADO \(sin comprobante\)/.test(est) && /(^|\|)PAGADO(\||$)/.test(est), 'el Excel lo distingue: ' + est);
    const adjuntar = async (id, archivo, tok = 'tok-nomina', extra = {}) => {
      const fd = new FormData(); fd.append('action', 'ASIS_PAGO_COMPROBANTE'); fd.append('id', id);
      if (archivo) fd.append('comprobante', new Blob([archivo.datos], { type: archivo.tipo }), archivo.nombre);
      const x = await fetch(CDU, { method: 'POST', headers: Object.assign({}, H, { Authorization: 'Bearer ' + tok }, extra), body: fd }), tx = await x.text();
      try { return Object.assign(JSON.parse(tx), { _http: x.status }); } catch (e) { return { _http: x.status, _texto: tx.slice(0, 300) }; }
    };
    const FOTO = { datos: PNG, tipo: 'image/png', nombre: 'transferencia.png' };
    ok((await pide(CDU, 'ASIS_PAGO_COMPROBANTE', 'tok-nomina', { id: P3 }, 'GET'))._http === 405, 'adjuntarlo, sólo por POST');
    ok((await adjuntar(P3, FOTO, 'tok-lista1'))._http === 403, 'quien pasa lista no adjunta comprobantes');
    r = await adjuntar(P3, FOTO, 'tok-admin', { 'X-Vista-Previa': 'rol:NOMINA' });
    ok(r._http === 403 && r.codigo === 'VISTA_PREVIA', 'la vista previa tampoco');
    r = await adjuntar(P3, null); ok(r.status === 'error' && /Adjunta el comprobante/.test(r.message), 'sin archivo no: ' + r.message);
    r = await adjuntar(P3, FOTO); ok(r.status === 'success' && /Se adjuntó el comprobante del pago de LUCIA/.test(r.message), 'Nómina lo adjunta después: ' + r.message);
    let c3 = await baja(P3, 'tok-nomina'); ok(c3.http === 200 && c3.datos.equals(PNG), 'y ya se puede ver');
    r = await adjuntar(P3, { datos: PDF, tipo: 'application/pdf', nombre: 'otro.pdf' });
    ok(r.status === 'error' && /ya tiene su comprobante/.test(r.message) && (await baja(P3, 'tok-nomina')).datos.equals(PNG), 'el que ya tiene no se cambia: ' + r.message);
    await pide(CDU, 'ASIS_PAGO_QUITAR', 'tok-nomina', { id: P3 });
    r = await adjuntar(P3, FOTO); ok(r.status === 'error' && /ya no está registrado/.test(r.message), 'a un pago que se quitó, no');

    // ── Las vistas previas: sólo ver ──
    r = await pide(CDU, 'ASIS_CUENTA_PAGO', 'tok-admin', { colaborador_id: ERNESTO }, 'GET', { 'X-Vista-Previa': 'rol:NOMINA' });
    ok(r.status === 'success' && r.cuenta.numero === T2, 'la vista previa (como Nómina) ve el número completo');
    r = await guardaCta({ colaborador_id: ERNESTO, quitar: 1 }, 'tok-admin', { 'X-Vista-Previa': 'rol:NOMINA' });
    ok(r._http === 403 && r.codigo === 'VISTA_PREVIA', '…pero no cambia datos de pago');
    const idNomina = cdu("SELECT id FROM usuarios WHERE usuario = 'nomina'");
    r = await pide(CDU, 'ASIS_PAGOS', 'tok-admin', { desde: D0, como: idNomina }, 'GET');
    ok(r.status === 'success' && r.personas.length === 4, 'la vista previa de la asistencia (como Nómina) ve los pagos');
    r = await pide(CDU, 'ASIS_SUELDO_GUARDAR', 'tok-admin', { puesto: 'CHOFER', monto: 400, desde: D0, como: idNomina });
    ok(r._http === 403 && r.codigo === 'VISTA_PREVIA', '…pero no pone sueldos');
    r = await pide(CDU, 'ASIS_PAGOS', 'tok-admin', { desde: D0 }, 'GET', { 'X-Vista-Previa': 'rol:NOMINA' });
    ok(r.status === 'success', 'la vista previa de los perfiles (CDU, como Nómina) también los ve');
    r = await pagar({ semana: D0, colaborador_id: LUCIA }, { datos: PDF, tipo: 'application/pdf', nombre: 'c.pdf' }, { tok: 'tok-admin', extra: { 'X-Vista-Previa': 'rol:NOMINA' } });
    ok(r._http === 403 && r.codigo === 'VISTA_PREVIA', '…pero no registra un pago');
    r = await pide(CDU, 'ASIS_PAGO_QUITAR', 'tok-admin', { id: P2 }, 'POST', { 'X-Vista-Previa': 'rol:NOMINA' });
    ok(r._http === 403 && r.codigo === 'VISTA_PREVIA', '…ni lo quita');

    // ── Cambia de puesto: de Control de acceso a Jefe de turno, con otro sueldo por día desde esta semana (pedido del usuario: «ellos serán
    //    jefes de turno… ganarán 1,050 pesos diarios antes de viáticos»). Lo de la semana pasada se queda como estaba. ──
    const HUGO = await alta('HUGO ALBERTO SALINAS PEÑA', 'Control de acceso', { foraneo: 1, turno: 'D' });
    const NESTOR = await alta('NESTOR IVAN CORONADO RUIZ', 'Control de acceso', { foraneo: 1, turno: 'N' });
    r = await pide(CDU, 'ASIS_MARCAR', 'tok-nomina', { marcas: [HUGO, NESTOR].flatMap(c => [dia(D0, 2), dia(D0, 3), hoy].map(f => ({ uid: `jefe-${c}-${f}`, colaborador_id: c, estado: 'A', fecha: f, capturado: `${hoy} 09:30:00` }))) });
    ok(r.guardadas === 6, 'dos de Control de acceso (día y noche, foráneos): dos días de la semana pasada y hoy');
    const antesSem = await pide(CDU, 'ASIS_PAGOS', 'tok-nomina', { desde: D0 }, 'GET');
    ok([HUGO, NESTOR].every(c => de(antesSem, c).sueldo_dia === 450 && cerca(de(antesSem, c).total, 2 * 450 + 2 * 300)), 'antes del cambio: 2 × $450 + viáticos 2 × $300');
    // El puesto nuevo: lo que ganaban, desde su primera semana, y lo nuevo desde esta
    await pide(CDU, 'ASIS_SUELDO_GUARDAR', 'tok-nomina', { puesto: 'Jefe de turno', monto: 450, desde: D0 });
    r = await pide(CDU, 'ASIS_SUELDO_GUARDAR', 'tok-nomina', { puesto: 'Jefe de turno', monto: 1050, desde: hoy });
    ok(r.status === 'success' && /JEFE DE TURNO es de \$1,050/.test(r.message), r.message);
    for (const [c, t] of [[HUGO, 'D'], [NESTOR, 'N']]) await pide(CDU, 'ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: c, puesto: 'Jefe de turno', turno: t });
    r = await pide(CDU, 'ASIS_COLABORADORES', 'tok-nomina', {}, 'GET');
    ok([[HUGO, 'D'], [NESTOR, 'N']].every(([c, t]) => { const x = de({ personas: r.colaboradores }, c); return x.puesto === 'JEFE DE TURNO' && x.con_turno && x.turno === t; }), 'los dos son «Jefe de turno», uno de día y uno de noche');
    ok(r.puestos.includes('Jefe de turno'), 'el campo «Puesto» de la ficha sugiere «Jefe de turno»');
    r = await pide(CDU, 'ASIS_PAGOS', 'tok-nomina', { desde: hoy }, 'GET');
    ok([HUGO, NESTOR].every(c => { const x = de(r, c); return x.sueldo_dia === 1050 && x.sueldo_de === 'puesto' && cerca(x.apoyo, 300) && cerca(x.total, 1350); }), 'esta semana: 1 × $1,050 y aparte sus viáticos, $300 = ' + de(r, HUGO).total);
    const pj = r.puestos.find(p => p.clave === 'JEFE DE TURNO');
    ok(pj && pj.titulo === 'Jefe de turno' && pj.personas === 2 && pj.sueldo.monto === 1050 && r.puestos.findIndex(p => p.clave === 'JEFE DE TURNO') === 1, 'su pestaña «Jefe de turno» (2), después de Control de acceso');
    ok(r.puestos.find(p => p.clave === 'CONTROL DE ACCESO').sueldo.monto === 480, 'a los demás de Control de acceso no les cambia nada');
    r = await pide(CDU, 'ASIS_PAGOS', 'tok-nomina', { desde: D0 }, 'GET');
    ok([HUGO, NESTOR].every(c => cerca(de(r, c).total, de(antesSem, c).total) && !de(r, c).avisos.some(a => /no tiene sueldo/.test(a))) && cerca(r.totales.total, antesSem.totales.total), 'la semana pasada sigue igual: ' + de(r, HUGO).total);
  } catch (e) {
    fallas++; console.log('FALLA ' + (e.stack || e));
  }
  console.log(fallas ? `\n${fallas} FALLAS` : '\nTODAS LAS PRUEBAS PASARON');
  process.exit(fallas ? 1 : 0);
})();
