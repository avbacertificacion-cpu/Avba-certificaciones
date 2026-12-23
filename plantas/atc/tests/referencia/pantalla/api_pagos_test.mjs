// Los PAGOS DE NÓMINA (api/Pagos.php; cuidado 36) en la planta ATC (plantas.sh). Personas, IDs y números inventados.
// Pedido del usuario: «un apartado de pagos de nómina en donde me muestre la cantidad total que debo pagar por persona, así como los
// datos de pago que subió cada uno. Adicional, adjuntar el comprobante de pago». Sus respuestas: sueldo POR DÍA LABORADO, POR PUESTO
// (y a quien gane distinto, el suyo) y el Infonavit y el otro descuento de su ficha se restan CADA SEMANA.
// En ATC los días salen del pase de lista y de la caseta (la credencial del cliente ligada a cada quien), nadie tiene turno de día o de
// noche (el reporte en Excel es una sola hoja, «Semana»), los puestos son los de la gente de la semana (no hay lista fija) y los datos de
// pago sólo los captura Nómina (no hay registro por enlace).
// Se revisa: los sueldos (por puesto, el propio, desde qué semana); el total de cada quien (días × sueldo + apoyo + bonos − descuentos −
// Infonavit − otro); los datos de pago que captura Nómina (tarjeta con su dígito de Luhn, CLABE o cuenta; en la lista, sólo los últimos 4
// números); registrar el pago con su comprobante (PDF o foto; sin él no; uno por persona y semana, también si llega dos veces a la vez);
// quién puede y quién no (cada perfil, cada acción, el comprobante y el reporte); el aviso si la semana cambia después del pago; quitarlo
// (queda en el historial); el reporte semanal en Excel, completo, de una planta o de un puesto; y la vista previa (sólo ver).
import { execSync, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const B = 'http://localhost:8796/controlaccesos/';
const ATC = B + 'api/index.php', DESC = B + 'descargar.php';
const UP = '/tmp/ca-plantas/controlaccesos/uploads/accesos/';
const TMP = mkdtempSync(join(tmpdir(), 'ca-atc-pagos-'));
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const dia = (f, n) => new Date(new Date(f + 'T12:00:00Z').getTime() + n * 86400e3).toISOString().slice(0, 10);
const domingoDe = f => dia(f, -new Date(f + 'T12:00:00Z').getUTCDay());
const dma = f => f.slice(8, 10) + '/' + f.slice(5, 7) + '/' + f.slice(0, 4);
const D0 = dia(domingoDe(hoy), -7);                     // la semana pasada (de domingo a sábado), completa
const H = { 'X-Prueba-Ahora': `${hoy} 12:00:00` };
const pide = async (accion, tok, payload = {}, metodo = 'POST', extra = {}) => {
  const h = Object.assign({}, H, tok ? { Authorization: 'Bearer ' + tok } : {}, extra);
  const r = metodo === 'GET'
    ? await fetch(ATC + '?' + new URLSearchParams({ ...payload, action: accion }), { headers: h })
    : await fetch(ATC, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, h), body: JSON.stringify({ action: accion, payload }) });
  const t = await r.text();
  try { return Object.assign(JSON.parse(t), { _http: r.status, _texto: t }); } catch (e) { return { _http: r.status, _texto: t.slice(0, 300) }; }
};
const multipart = async (accion, datos, campo, archivo, tok, extra = {}) => {
  const fd = new FormData();
  fd.append('action', accion);
  for (const [a, b] of Object.entries(datos)) fd.append(a, b);
  if (archivo) fd.append(campo, new Blob([archivo.datos], { type: archivo.tipo }), archivo.nombre);
  const r = await fetch(ATC, { method: 'POST', headers: Object.assign({}, H, tok ? { Authorization: 'Bearer ' + tok } : {}, extra), body: fd });
  const t = await r.text();
  try { return Object.assign(JSON.parse(t), { _http: r.status }); } catch (e) { return { _http: r.status, _texto: t.slice(0, 300) }; }
};
// Registrar un pago (con o sin comprobante)
const pagar = (datos, archivo, { tok = 'tok-nomina', extra = {} } = {}) => multipart('ASIS_PAGO_REGISTRAR', datos, 'comprobante', archivo, tok, extra);
// Los pagos de la semana pasada, como los ve Nómina
const semana = (mas = {}) => pide('ASIS_PAGOS', 'tok-nomina', { desde: D0, ...mas }, 'GET');
// Una CLABE inventada con su dígito de control
const clabe = base17 => { const w = [3, 7, 1]; let s = 0; for (let i = 0; i < 17; i++) s += (+base17[i] * w[i % 3]) % 10; return base17 + ((10 - s % 10) % 10); };
const C1 = clabe('01218000123456789'), C2 = clabe('07258000111122223');
// Un número de tarjeta inventado con su dígito de Luhn
const luhn = base => { let s = 0; for (let i = 0; i < base.length; i++) { let d = +base[base.length - 1 - i]; if (i % 2 === 0) { d *= 2; if (d > 9) d -= 9; } s += d; } return base + ((10 - s % 10) % 10); };
const T1 = luhn('411111000012345'), T2 = luhn('411111000099887'), AMEX = luhn('37111100004455');
const otroFin = n => n.slice(0, -1) + ((+n.slice(-1) + 1) % 10);      // el mismo número con el último mal copiado
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const JPG = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABsSFBcUERsXFhceHBsgKEIrKCUlKFE6PTBCYFVlZF9VXVtqeJmBanGQc1tdhbWGkJ6jq62rZ4C8ybqmx5moq6T/' +
                        'wAALCAAIAAgBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAABf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVf/Z', 'base64');
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
const pdf = (nombre = 'c.pdf') => ({ datos: PDF, tipo: 'application/pdf', nombre });
const baja = async (id, tok) => {
  const r = await fetch(DESC + '?tipo=pago_comprobante&id=' + id + '&token=' + tok);
  return { http: r.status, tipo: r.headers.get('content-type') || '', datos: Buffer.from(await r.arrayBuffer()) };
};
// Los comprobantes que hay en el servidor (los de otras corridas también: se compara antes y después)
const archivos = () => existsSync(UP + 'pagos') ? readdirSync(UP + 'pagos', { recursive: true }).filter(f => /\.(pdf|jpg|png|webp)$/.test(f)).length : 0;
const de = (r, id) => (r.personas || []).find(x => x.id === id) || {};
const aviso = (x, re) => (x.avisos || []).some(a => re.test(a));
const cerca = (a, b) => typeof a === 'number' && Math.abs(a - b) < 0.005;
// El Excel que responde ASIS_PAGOS_EXCEL, como lo baja Nómina: {http, datos, hojas: {nombre: [[celda…]…]}, texto}
const LEE = `import json, sys, openpyxl
wb = openpyxl.load_workbook(sys.argv[1], data_only=True)
print(json.dumps({w.title: [['' if c is None else str(c) for c in f] for f in w.iter_rows(values_only=True)] for w in wb.worksheets}))`;
const excel = async r => {
  const x = await fetch(B + r.url + '&token=tok-nomina'), datos = Buffer.from(await x.arrayBuffer()), ruta = join(TMP, r.archivo || 'sin_archivo.xlsx');
  writeFileSync(ruta, datos);
  const hojas = JSON.parse(execFileSync('python3', ['-I', '-c', LEE, ruta]).toString());
  return { http: x.status, datos, hojas, texto: JSON.stringify(hojas) };
};
// La tabla de una hoja (debajo de sus renglones de título): sus columnas, sus renglones y el de una persona {columna: celda}
const tabla = (x, hoja) => {
  const f = x.hojas[hoja] || [], i = f.findIndex(r => r[0] === 'N.º' || r[0] === 'Personal'), cab = f[i] || [], filas = f.slice(i + 1).filter(r => r.some(Boolean));
  const fila = (n, col = 1) => { const r = filas.find(r => r[col] === n) || []; return Object.fromEntries(cab.map((c, k) => [c, r[k] ?? ''])); };
  return { cab, filas, fila };
};

(async () => {
  try {
    // ── La gente de la semana pasada ──
    await pide('ASIS_PLANTAS', 'tok-nomina', {}, 'GET');
    const PL = (await pide('ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'ATC III Y IV' })).id;
    // Dados de alta hoy: la semana los trae porque tienen marcas. ERNESTO, desde hace un mes: sus días sin nada son «sin marcar»
    const alta = async (numero, nombre, puesto, mas = {}, cuando = '') => (await pide('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { numero, nombre, puesto, planta_id: PL, ...mas }, 'POST',
                                                                                    cuando ? { 'X-Prueba-Ahora': cuando } : {})).id;
    const RAMIRO = await alta('101', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'Guardia', { foraneo: 1 });
    const LUCIA = await alta('102', 'LUCIA MENDEZ RIOS', 'Paramédico', { infonavit: 1, infonavit_monto: '850.50', otro_descuento: 1, otro_concepto: 'Préstamo', otro_monto: '300' });
    const ERNESTO = await alta('103', 'ERNESTO FABIAN QUINTERO LUGO', 'GUARDIA', {}, `${dia(D0, -30)} 08:00:00`);
    const MARTHA = await alta('104', 'MARTHA ISELA GARZA ORTIZ', 'Chofer');
    // OSCAR no se da de alta aquí: está en la base del cliente con la empresa AVBA desde el lunes de esa semana. La asistencia lo agrega sola,
    // con el cargo de la base y su credencial ligada, y sus días son los que registra la caseta (no pasó su credencial el miércoles ni el sábado)
    const LUNES = { 'X-Prueba-Ahora': `${dia(D0, 1)} 05:00:00` };
    await pide('PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'OSCAR DANIEL IBARRA FLORES', empresa: 'AVBA INSPECCIONES', cargo: 'SUPERVISOR' }, 'POST', LUNES);
    await pide('ASIS_INICIO', 'tok-nomina', {}, 'GET', LUNES);
    const OSCAR = +sql("SELECT id FROM asis_colaboradores WHERE nombre = 'OSCAR DANIEL IBARRA FLORES'");
    for (const n of [1, 2, 4, 5]) for (const [t, h] of [['entrada', '06:05:00'], ['salida', '17:40:00']])
      sql(`INSERT INTO accesos_registros (uid, tipo, fecha, capturado, recibido, lugar, usuario, usuario_nombre, turno_fecha, turno, nombre, codigo, origen)
           VALUES ('pago-${t}-${n}', '${t}', '${dia(D0, n)}', '${dia(D0, n)} ${h}', '${dia(D0, n)} ${h}', 'ACCESO', 'punto1', 'CASETA PUNTO 1', '${dia(D0, n)}', 'D', '', '00287', 'tarjeta')`);
    ok(PL && RAMIRO && LUCIA && ERNESTO && MARTHA && OSCAR, 'una planta y cinco colaboradores (uno, el que la asistencia agregó sola de la base del cliente)');
    const marcas = [];
    const marcar = (cid, dias, estado = 'A') => dias.forEach(n => marcas.push({ uid: `pago-${cid}-${n}-${estado}`, colaborador_id: cid, estado, fecha: dia(D0, n), capturado: `${hoy} 09:0${n}:00` }));
    marcar(RAMIRO, [0, 1, 2, 3, 4, 5, 6]);
    marcar(LUCIA, [0, 1, 2, 3, 4, 5]); marcar(LUCIA, [6], 'F');
    marcar(ERNESTO, [1, 2, 3, 4, 5]);
    marcar(MARTHA, [5, 6]);
    let r = await pide('ASIS_MARCAR', 'tok-nomina', { marcas });
    ok(r.status === 'success' && r.guardadas === marcas.length, 'las marcas de la semana pasada (el pase de lista): ' + r.guardadas);
    r = await pide('ASIS_APOYO_GUARDAR', 'tok-nomina', { monto: 300, desde: D0 });
    ok(r.status === 'success', 'el apoyo a foráneos: $300 por día laborado');
    // Los bonos y descuentos de esa semana, con la plantilla (en CSV; los días en blanco no cambian nada)
    r = await multipart('ASIS_SEMANA_CARGAR', { modo: 'aplicar' }, 'archivo', { tipo: 'text/csv', nombre: 'semana.csv', datos:
      `Nombre,DOM ${dma(D0)},Bonos ($),Descuentos ($),Concepto\nRAMIRO ESTEBAN VILLARREAL DUARTE,,500,,Bono de puntualidad\nLUCIA MENDEZ RIOS,,,100,Uniforme\n` }, 'tok-nomina');
    ok(r.status === 'success' && (r.cuenta || {}).montos === 2 && r.cuenta.marcas === 0, 'la plantilla de la semana pone los bonos y descuentos de 2 personas: ' + r.message);

    // ── Sin sueldos todavía ──
    r = await pide('ASIS_PAGOS', 'tok-nomina', { desde: dia(D0, 3) }, 'GET');
    ok(r.status === 'success' && r.desde === D0 && r.hasta === dia(D0, 6), 'cualquier día de la semana da su semana de la nómina (de domingo a sábado): ' + r.desde);
    ok(r.personas.length === 5 && r.totales.sin_sueldo === 5 && de(r, RAMIRO).sueldo_dia === null && aviso(de(r, RAMIRO), /El puesto GUARDIA no tiene sueldo por día/),
       'sin sueldos: los 5 lo dicen (' + (de(r, RAMIRO).avisos || [])[0] + ')');
    ok(cerca(de(r, RAMIRO).total, 2600), 'sin sueldo, RAMIRO lleva sólo su apoyo y su bono: ' + de(r, RAMIRO).total);
    ok(cerca(de(r, LUCIA).total, -1250.5) && aviso(de(r, LUCIA), /El total sale negativo/) && r.totales.pendientes === 1 && cerca(r.totales.por_pagar, 2600),
       'y LUCIA, sólo sus descuentos: el total negativo se avisa y no le quita a lo que hay por pagar: ' + de(r, LUCIA).total);
    ok(de(r, OSCAR).dias === 4 && Object.values(de(r, OSCAR).marcas).join('|') === '|A|A|SE|A|A|SE' && aviso(de(r, OSCAR), /^2 días sin marcar o sin entrada en la semana/),
       'los días de OSCAR son los que registró la caseta con su credencial; los que no la pasó, «SE», y se avisa: ' + Object.values(de(r, OSCAR).marcas).join('|'));
    ok(de(r, ERNESTO).dias === 5 && aviso(de(r, ERNESTO), /^2 días sin marcar o sin entrada en la semana: revisa la pestaña Semana antes de pagar/),
       'ERNESTO, con dos días que nadie le marcó: se avisa antes de pagarle');
    const puestos = r.puestos.map(p => p.clave).join(', ');
    ok(puestos === 'CHOFER, GUARDIA, PARAMEDICO, SUPERVISOR', 'los puestos: sólo los de la gente de esa semana, por su nombre (ATC no tiene lista fija): ' + puestos);
    ok(r.puestos.find(p => p.clave === 'GUARDIA').personas === 2, '«Guardia» y «GUARDIA» son el mismo puesto (2 personas)');
    // Las pestañas de cada puesto (pedido del usuario: «separar supervisores, paramédicos, control de acceso y demás puestos en pestañas diferentes»)
    const titulo = k => (r.puestos.find(p => p.clave === k) || {}).titulo;
    ok(titulo('GUARDIA') === 'Guardia' && titulo('SUPERVISOR') === 'Supervisor' && titulo('CHOFER') === 'Chofer', 'cada puesto con su nombre para las pestañas: «Guardia», «Supervisor», «Chofer»');
    ok(r.turnos === null && !('por_turno' in r.totales) && r.personas.every(x => !('turno' in x) && !('con_turno' in x)), 'nadie trae turno de día o de noche, ni los totales');

    // ── Los sueldos ──
    r = await pide('ASIS_SUELDO_GUARDAR', 'tok-nomina', { puesto: 'Guardia', monto: 450, desde: D0 }, 'GET');
    ok(r._http === 405, 'el sueldo sólo se guarda por POST');
    for (const [monto, que] of [['mucho', 'con letras'], ['-450', 'negativo'], ['100001', 'de más de $100,000 por día'], ['', 'en blanco']]) {
      r = await pide('ASIS_SUELDO_GUARDAR', 'tok-nomina', { puesto: 'Guardia', monto, desde: D0 });
      ok(r.status === 'error' && /sueldo por día en pesos/.test(r.message), `un sueldo ${que} no: ` + r.message);
    }
    r = await pide('ASIS_SUELDO_GUARDAR', 'tok-nomina', { puesto: '', monto: 450, desde: D0 });
    ok(r.status === 'error' && /Elige el puesto/.test(r.message), 'sin puesto no');
    r = await pide('ASIS_SUELDO_GUARDAR', 'tok-nomina', { puesto: 'Guardia', monto: '$450', desde: dia(D0, 4) });
    ok(r.status === 'success' && r.message.includes('Desde la semana del domingo ' + dma(D0) + ', el sueldo por día de GUARDIA es de $450.00.'), 'Nómina pone el sueldo de un puesto (desde su domingo): ' + r.message);
    r = await pide('ASIS_SUELDO_GUARDAR', 'tok-nomina', { puesto: ' paramedico ', monto: '520', desde: D0 });
    ok(r.status === 'success' && /PARAMEDICO es de \$520\.00/.test(r.message), '«paramedico» = «Paramédico»');
    await pide('ASIS_SUELDO_GUARDAR', 'tok-nomina', { puesto: 'SUPERVISOR', monto: '600', desde: D0 });
    r = await pide('ASIS_SUELDO_GUARDAR', 'tok-nomina', { colaborador_id: ERNESTO, monto: '500', desde: D0 });
    ok(r.status === 'success' && /ERNESTO FABIAN QUINTERO LUGO gana \$500\.00/.test(r.message), 'ERNESTO gana distinto a su puesto: ' + r.message);
    r = await pide('ASIS_SUELDO_GUARDAR', 'tok-nomina', { colaborador_id: 999999, monto: '500', desde: D0 });
    ok(r.status === 'error' && /no existe/.test(r.message), 'un colaborador que no existe no');
    // Esta semana sube el sueldo del puesto y ERNESTO vuelve al de su puesto: la pasada se queda con los suyos
    r = await pide('ASIS_SUELDO_GUARDAR', 'tok-admin', { puesto: 'GUARDIA', monto: 480, desde: hoy });
    ok(r.status === 'success', 'Administración AVBA sube el sueldo del puesto desde esta semana');
    r = await pide('ASIS_SUELDO_GUARDAR', 'tok-nomina', { colaborador_id: ERNESTO, monto: '', desde: hoy });
    ok(r.status === 'success' && /gana el sueldo de su puesto/.test(r.message), '«Usar el de su puesto» (en blanco), desde esta semana: ' + r.message);

    // ── El total de cada quien ──
    r = await semana();
    const ra = de(r, RAMIRO), lu = de(r, LUCIA), er = de(r, ERNESTO), ma = de(r, MARTHA), os = de(r, OSCAR);
    ok(ra.dias === 7 && ra.sueldo_dia === 450 && ra.sueldo_de === 'puesto' && cerca(ra.sueldo, 3150) && ra.foraneo && cerca(ra.apoyo, 2100) && cerca(ra.bonos, 500)
       && ra.concepto === 'Bono de puntualidad' && cerca(ra.total, 5750),
       `RAMIRO: 7 días × $450 (la semana pasada; el de $480 es desde esta) + apoyo $2,100 + bono $500 = ${ra.total}`);
    ok(lu.dias === 6 && lu.faltas === 1 && lu.sueldo_dia === 520 && cerca(lu.infonavit, 850.5) && cerca(lu.otro, 300) && lu.otro_concepto === 'Préstamo'
       && cerca(lu.descuentos, 100) && cerca(lu.total, 1869.5) && !lu.avisos.length,
       `LUCIA: 6 × $520 (la falta no se paga) − descuento $100 − Infonavit $850.50 − Préstamo $300 = ${lu.total}`);
    ok(er.dias === 5 && er.sueldo_dia === 500 && er.sueldo_de === 'propio' && er.sueldo_propio.desde === D0 && cerca(er.total, 2500), `ERNESTO: 5 × $500 (el suyo) = ${er.total}`);
    ok(os.dias === 4 && os.sueldo_dia === 600 && cerca(os.total, 2400), `OSCAR: los 4 días de la caseta × $600 = ${os.total}`);
    ok(ma.sueldo_dia === null && cerca(ma.total, 0) && aviso(ma, /CHOFER no tiene sueldo/), 'MARTHA (chofer, sin sueldo): $0 y el aviso');
    ok([lu, er, ma, os].every(x => !x.foraneo && x.apoyo === 0), 'los locales no reciben apoyo');
    ok(r.totales.personas === 5 && r.totales.sin_sueldo === 1 && cerca(r.totales.total, 12519.5) && cerca(r.totales.por_pagar, 12519.5) && r.totales.pendientes === 4 && r.totales.pagados === 0,
       'los totales: $12,519.50 por pagar a 4 personas, 1 sin sueldo: ' + JSON.stringify(r.totales));
    ok(r.puestos.find(p => p.clave === 'GUARDIA').sueldo.monto === 450, 'la semana pasada el puesto vale $450');
    // Esta semana, con un día de RAMIRO y uno de ERNESTO: los sueldos nuevos
    await pide('ASIS_MARCAR', 'tok-nomina', { marcas: [RAMIRO, ERNESTO].map(c => ({ uid: `pago-esta-${c}`, colaborador_id: c, estado: 'A', fecha: dia(D0, 7), capturado: `${hoy} 09:10:00` })) });
    const r2 = await pide('ASIS_PAGOS', 'tok-nomina', { desde: hoy }, 'GET');
    ok(r2.desde === dia(D0, 7) && r2.puestos.find(p => p.clave === 'GUARDIA').sueldo.monto === 480 && cerca(de(r2, RAMIRO).sueldo, 480), 'y esta semana, $480 (las anteriores no cambian)');
    ok(de(r2, ERNESTO).sueldo_dia === 480 && de(r2, ERNESTO).sueldo_de === 'puesto' && de(r2, ERNESTO).sueldo_propio === null, 'ERNESTO, esta semana, con el de su puesto (la pasada sigue con sus $500)');
    // Infonavit u otro descuento sin monto: se avisa y no se resta
    await pide('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: ERNESTO, infonavit: 1, infonavit_monto: '', otro_descuento: 1, otro_concepto: 'Herramienta', otro_monto: '' });
    r = await semana();
    ok(cerca(de(r, ERNESTO).total, 2500) && de(r, ERNESTO).infonavit_sin_monto && aviso(de(r, ERNESTO), /Infonavit sin monto/) && aviso(de(r, ERNESTO), /«Herramienta» sin monto/),
       'Infonavit u otro descuento sin monto: no se restan y se avisa');
    const comoAdmin = await pide('ASIS_PAGOS', 'tok-admin', { desde: D0 }, 'GET');
    ok(comoAdmin.status === 'success' && JSON.stringify(comoAdmin.personas) === JSON.stringify(r.personas), 'Administración AVBA ve lo mismo que Nómina');

    // ── Los datos de pago: en ATC no hay registro por enlace, sólo los captura Nómina ──
    ok(r.con_registro === false && r.personas.every(x => x.cuenta === null) && r.totales.sin_cuenta === 4, 'nadie tiene datos de pago hasta que Nómina los captura');
    for (const [accion, metodo] of [['REG_ENLACE_NUEVO', 'POST'], ['REG_LISTAR', 'GET']]) {
      r = await pide(accion, 'tok-nomina', {}, metodo);
      ok(r.status === 'error' && /En la planta ATC no está el registro del personal de AVBA/.test(r.message), `${accion}: ${r.message}`);
    }
    const guardaCta = (datos, tok = 'tok-nomina', extra = {}) => pide('ASIS_CUENTA_PAGO_GUARDAR', tok, datos, 'POST', extra);
    r = await guardaCta({ colaborador_id: RAMIRO, tipo: 'C', numero: C1, titular: 'RAMIRO ESTEBAN VILLARREAL DUARTE' });
    ok(r.status === 'success' && r.message === `Datos de pago de RAMIRO ESTEBAN VILLARREAL DUARTE: CLABE BBVA MÉXICO ···· ${C1.slice(-4)} a nombre de RAMIRO ESTEBAN VILLARREAL DUARTE.`,
       'Nómina captura la CLABE de RAMIRO (su banco sale de ella): ' + r.message);
    r = await semana();
    const cta = de(r, RAMIRO).cuenta;
    ok(cta && cta.origen === 'manual' && cta.tipo === 'C' && cta.banco === 'BBVA MÉXICO' && cta.fin === C1.slice(-4) && cta.titular === 'RAMIRO ESTEBAN VILLARREAL DUARTE'
       && cta.titular_distinto === false && cta.por === 'NOMINA DE PRUEBA',
       'sus datos de pago: ' + JSON.stringify(cta));
    ok(!r._texto.includes(C1), 'la lista nunca trae la CLABE completa (sólo sus últimos 4 números)');
    ok(r.totales.sin_cuenta === 3, 'quedan 3 por pagar sin datos de pago');
    r = await pide('ASIS_CUENTA_PAGO', 'tok-nomina', { colaborador_id: RAMIRO }, 'GET');
    ok(r.cuenta && r.cuenta.numero === C1, '«Ver la CLABE completa» (ASIS_CUENTA_PAGO con su colaborador) la da');

    // ── Registrar un pago con su comprobante ──
    const habia = archivos();
    r = await pide('ASIS_PAGO_REGISTRAR', 'tok-nomina', { semana: D0, colaborador_id: RAMIRO }, 'GET');
    ok(r._http === 405, 'un pago sólo se registra por POST');
    r = await pagar({ semana: D0, colaborador_id: RAMIRO }, null);
    ok(r.status === 'error' && /Adjunta el comprobante/.test(r.message), 'sin comprobante no se registra: ' + r.message);
    r = await pagar({ semana: D0, colaborador_id: RAMIRO }, { datos: Buffer.from('hola, no soy un comprobante'), tipo: 'application/pdf', nombre: 'comprobante.pdf' });
    ok(r.status === 'error' && /PDF o una foto/.test(r.message), 'un archivo que no es PDF ni foto no, aunque se llame «.pdf»: ' + r.message);
    r = await pagar({ semana: dia(D0, 14), colaborador_id: RAMIRO }, pdf());
    ok(r.status === 'error' && /todavía no empieza/.test(r.message), 'una semana que no ha empezado no');
    for (const [monto, que] of [['0', 'de $0'], ['-50', 'negativo'], ['mil', 'con letras'], ['1000001', 'de más de un millón']]) {
      r = await pagar({ semana: D0, colaborador_id: RAMIRO, monto }, pdf());
      ok(r.status === 'error' && /lo que le pagaste/.test(r.message), `un pago ${que} no`);
    }
    r = await pagar({ semana: D0, colaborador_id: RAMIRO, fecha: dia(hoy, 1) }, pdf());
    ok(r.status === 'error' && /no puede ser después de hoy/.test(r.message), 'una fecha de pago que no ha llegado no');
    r = await pagar({ semana: D0, colaborador_id: MARTHA }, pdf());
    ok(r.status === 'error' && /lo que le pagaste/.test(r.message), 'a quien le sale $0 no se le registra un pago en blanco');
    r = await pagar({ semana: dia(D0, -7), colaborador_id: RAMIRO, monto: '100' }, pdf());
    ok(r.status === 'error' && /no está en la nómina de esa semana/.test(r.message), 'ni en una semana en la que no estaba: ' + r.message);
    ok(sql('SELECT COUNT(*) FROM asis_pagos') === '0' && archivos() === habia, 'nada de eso guardó un pago ni un archivo');
    r = await pagar({ semana: D0, colaborador_id: RAMIRO, monto: '', fecha: '', referencia: 'SPEI 0012345' }, pdf('Comprobante SPEI.pdf'));
    ok(r.status === 'success' && /Pago de \$5,750\.00 a RAMIRO/.test(r.message) && !/Ojo/.test(r.message), 'el pago de RAMIRO con su PDF (el monto en blanco: el total): ' + r.message);
    const P1 = r.id;
    r = await pagar({ semana: D0, colaborador_id: RAMIRO }, pdf());
    ok(r.status === 'error' && /ya tiene un pago registrado/.test(r.message), 'un segundo pago de la misma semana no: ' + r.message);
    r = await pagar({ semana: D0, colaborador_id: ERNESTO, monto: '$2,400', fecha: dia(hoy, -1) }, { datos: PNG, tipo: 'image/png', nombre: 'captura.png' });
    ok(r.status === 'success' && /Ojo: el cálculo da \$2,500\.00/.test(r.message), 'ERNESTO con una captura de pantalla y otro monto: lo dice (' + r.message + ')');
    const P2 = r.id;
    // El mismo pago dos veces a la vez (dos equipos, o un doble toque con mala señal): se registra uno solo
    const dos = await Promise.all([1, 2].map(() => pagar({ semana: D0, colaborador_id: OSCAR }, { datos: JPG, tipo: 'image/jpeg', nombre: 'foto del comprobante.jpg' })));
    const bien = dos.filter(x => x.status === 'success'), mal = dos.filter(x => x.status !== 'success');
    const P3 = (bien[0] || {}).id;
    ok(bien.length === 1 && mal.length === 1 && /ya tiene un pago registrado/.test(mal[0].message) && sql(`SELECT COUNT(*) FROM asis_pagos WHERE colaborador_id = ${OSCAR}`) === '1',
       'el pago de OSCAR mandado dos veces al mismo tiempo, con la foto: uno solo (' + (mal[0] || {}).message + ')');
    const fila = sql(`SELECT CONCAT_WS('|', monto, calculado, referencia, comprobante_tipo, comprobante_nombre, usuario_nombre, fecha_pago) FROM asis_pagos WHERE id = ${P1}`);
    ok(fila === `5750.00|5750.00|SPEI 0012345|pdf|Comprobante SPEI.pdf|NOMINA DE PRUEBA|${hoy}`, 'se guarda lo pagado, el cálculo, la referencia y el comprobante: ' + fila);
    const det = JSON.parse(sql(`SELECT detalle FROM asis_pagos WHERE id = ${P1}`));
    ok(det.dias === 7 && det.sueldo_dia === 450 && det.apoyo === 2100 && det.bonos === 500 && det.cuenta && det.cuenta.clabe_fin === C1.slice(-4) && !JSON.stringify(det).includes(C1),
       'y su desglose en ese momento (con los últimos 4 números de su cuenta, nunca la CLABE)');
    const ruta = sql(`SELECT comprobante FROM asis_pagos WHERE id = ${P1}`);
    ok(/^pagos\/\d{4}\/\d{2}\/\d{4}-\d{2}-\d{2}_\d+_[0-9a-f]{16}\.pdf$/.test(ruta) && existsSync(UP + ruta) && existsSync(UP + '.htaccess'),
       'el comprobante, en uploads/accesos/pagos/AAAA/MM/ (carpeta cerrada al acceso directo): ' + ruta);
    ok(archivos() === habia + 3, 'un archivo por pago: el del que llegó repetido no se queda');
    r = await semana();
    const pr = de(r, RAMIRO).pago;
    ok(pr && pr.id === P1 && pr.monto === 5750 && pr.tipo === 'pdf' && pr.referencia === 'SPEI 0012345' && pr.con_comprobante && !pr.cambio, 'la lista trae su pago');
    ok(r.totales.pagados === 3 && cerca(r.totales.pagado, 10550) && r.totales.pendientes === 1 && cerca(r.totales.por_pagar, 1869.5),
       'pagado $10,550 (3) y por pagar $1,869.50 (LUCIA): ' + JSON.stringify(r.totales));

    // ── El comprobante: sólo Nómina y Administración AVBA ──
    let d = await baja(P1, 'tok-nomina');
    ok(d.http === 200 && d.tipo.startsWith('application/pdf') && d.datos.equals(PDF), 'Nómina baja el PDF tal cual');
    d = await baja(P2, 'tok-admin');
    ok(d.http === 200 && d.tipo.startsWith('image/png') && d.datos.equals(PNG), 'Administración AVBA baja la captura');
    d = await baja(P3, 'tok-nomina');
    ok(d.http === 200 && d.tipo.startsWith('image/jpeg') && d.datos.equals(JPG), 'y la foto');

    // ── Nadie más: cada perfil de ATC, con cada acción (todas harían algo si pudieran) ──
    for (const u of ['avba1', 'dispositivos1', 'induccion1'])
      sql(`INSERT INTO usuarios (usuario, password_hash, rol, nombre) VALUES ('${u}', '', '${u.slice(0, -1).toUpperCase()}', 'CUENTA DE PRUEBA');
           INSERT INTO sesiones_usuario (token, usuario_id, origen, creado, expira) SELECT 'tok-${u}', id, 'prueba', NOW(), NOW() + INTERVAL 1 DAY FROM usuarios WHERE usuario = '${u}'`);
    const estado = () => ['asis_sueldos', 'asis_pagos', 'asis_cuentas_pago'].map(t => sql(`SELECT COUNT(*) FROM ${t}`)).join('|')
                         + '|' + ['asis_pagos', 'asis_cuentas_pago'].map(t => sql(`SELECT COUNT(vigente) FROM ${t}`)).join('|');
    const antes = estado(), reporte = await pide('ASIS_PAGOS_EXCEL', 'tok-nomina', { desde: D0 });
    const intentos = async tok => [
      await pide('ASIS_PAGOS', tok, { desde: D0 }, 'GET'), await pide('ASIS_PAGOS_EXCEL', tok, { desde: D0 }), await pide('ASIS_CUENTA_PAGO', tok, { colaborador_id: RAMIRO }, 'GET'),
      await pide('ASIS_SUELDO_GUARDAR', tok, { puesto: 'GUARDIA', monto: 999, desde: D0 }), await pide('ASIS_CUENTA_PAGO_GUARDAR', tok, { colaborador_id: RAMIRO, quitar: 1 }),
      await pagar({ semana: D0, colaborador_id: LUCIA }, pdf(), { tok }), await pide('ASIS_PAGO_QUITAR', tok, { id: P1, motivo: 'No debería' })];
    const ACCIONES = 'los pagos, el reporte, los números de cuenta, poner sueldos, cambiar cuentas, registrar ni quitar pagos';
    for (const [tok, quien] of [['tok-lista1', 'quien pasa lista'], ['tok-cliente', 'el cliente'], ['tok-punto1', 'el guardia'], ['tok-medico', 'el servicio médico'],
                                ['tok-avba1', 'el personal de AVBA'], ['tok-dispositivos1', 'permisos de dispositivos'], ['tok-induccion1', 'inducciones']]) {
      const x = await intentos(tok);
      ok(x.every(y => y._http === 403 && y.status === 'error'), `${quien} no puede (403): ${ACCIONES}: ` + x.map(y => y._http).join(' '));
    }
    let x = await intentos('tok-planta');
    ok(x.every(y => y.status === 'error' && /Sólo Nómina y Administración AVBA manejan los pagos/.test(y.message)), 'el administrador de la planta tampoco, en ninguna: ' + (x[0] || {}).message);
    x = await intentos('');
    ok(x.every(y => y._http === 401), 'sin sesión, nada (401)');
    ok(estado() === antes && cerca((await semana()).totales.pagado, 10550), 'y nada cambió: ni sueldos, ni cuentas, ni pagos');
    for (const [tok, quien] of [['tok-lista1', 'quien pasa lista'], ['tok-cliente', 'el cliente'], ['tok-planta', 'el administrador de la planta'], ['tok-punto1', 'el guardia'], ['tok-medico', 'el servicio médico'],
                                ['tok-avba1', 'el personal de AVBA'], ['tok-dispositivos1', 'permisos de dispositivos'], ['tok-induccion1', 'inducciones'], ['no-existe', 'sin sesión']]) {
      d = await baja(P1, tok);
      const xls = await fetch(B + reporte.url + '&token=' + tok);
      const no = tok === 'no-existe' ? [401] : [403, 404];
      ok(no.includes(d.http) && !d.datos.includes(Buffer.from('%PDF')) && no.includes(xls.status), `${quien}: no baja el comprobante (${d.http}) ni el reporte (${xls.status})`);
    }

    // ── La semana cambia después del pago: se avisa ──
    r = await pide('ASIS_MARCAR', 'tok-nomina', { marcas: [{ uid: 'pago-cambio-1', colaborador_id: RAMIRO, estado: 'F', fecha: dia(D0, 6), capturado: `${hoy} 11:00:00` }] });
    r = await semana();
    ok(cerca(de(r, RAMIRO).total, 5000), 'con una falta el sábado, RAMIRO ahora da 6 × $450 + apoyo 6 × $300 + bono $500 = $5,000: ' + de(r, RAMIRO).total);
    ok(de(r, RAMIRO).pago.cambio && aviso(de(r, RAMIRO), /Se pagó con el cálculo de \$5,750\.00 y ahora da \$5,000\.00/) && r.totales.cambiaron === 1 && cerca(r.totales.pagado, 10550),
       'y el pago dice que la semana cambió (lo pagado se queda): ' + de(r, RAMIRO).avisos.join(' | '));

    // ── Quitar un pago (queda en el historial) ──
    r = await pide('ASIS_PAGO_QUITAR', 'tok-nomina', { id: P1 }, 'GET');
    ok(r._http === 405, 'quitar sólo por POST');
    r = await pide('ASIS_PAGO_QUITAR', 'tok-nomina', { id: P1, motivo: 'Comprobante equivocado' });
    ok(r.status === 'success' && /Se quitó el pago de \$5,750\.00 a RAMIRO/.test(r.message), 'Nómina lo quita: ' + r.message);
    ok(sql(`SELECT CONCAT_WS('|', IFNULL(vigente, 'NULL'), quitado_por, quitado_motivo) FROM asis_pagos WHERE id = ${P1}`) === 'NULL|NOMINA DE PRUEBA|Comprobante equivocado' && existsSync(UP + ruta),
       'queda en el historial con quién y por qué; su archivo se queda');
    r = await pide('ASIS_PAGO_QUITAR', 'tok-nomina', { id: P1 });
    ok(r.status === 'error' && /ya no está registrado/.test(r.message), 'quitarlo otra vez: ya no está');
    r = await semana();
    ok(de(r, RAMIRO).pago === null && r.totales.pagados === 2 && r.totales.pendientes === 2 && cerca(r.totales.por_pagar, 6869.5), 'RAMIRO vuelve a «por pagar», con el total de ahora');
    r = await pagar({ semana: D0, colaborador_id: RAMIRO, referencia: 'SPEI 0012346' }, pdf('otro.pdf'));
    ok(r.status === 'success' && /\$5,000\.00/.test(r.message), 'y se registra otra vez con el comprobante correcto (el total de ahora): ' + r.message);
    ok(sql(`SELECT CONCAT(COUNT(*), '|', COUNT(vigente)) FROM asis_pagos WHERE semana = '${D0}' AND colaborador_id = ${RAMIRO}`) === '2|1', 'los dos quedan en la tabla (uno vigente)');
    r = await pagar({ semana: hoy, colaborador_id: RAMIRO }, pdf());
    ok(r.status === 'success' && /Pago de \$780\.00/.test(r.message), 'el de esta semana es otro pago (1 día × $480 + apoyo $300): ' + r.message);

    // ── El reporte semanal en Excel (ASIS_PAGOS_EXCEL): la asistencia de cada día y el monto de cada quien ──
    // Pedido del usuario: «descargar un reporte semanal de las asistencias de las personas y el monto que hay que pagarle». Sin turnos: una sola hoja
    r = await pide('ASIS_PAGOS_EXCEL', 'tok-nomina', { desde: D0 }, 'GET');
    ok(r._http === 405, 'el reporte sólo por POST');
    r = await pide('ASIS_PAGOS_EXCEL', 'tok-nomina', { desde: dia(D0, 14) });
    ok(r.status === 'error' && /todavía no empieza/.test(r.message), 'una semana que no ha empezado: ' + r.message);
    r = await pide('ASIS_PAGOS_EXCEL', 'tok-nomina', { desde: D0 });
    ok(r.status === 'success' && new RegExp(`^ASISTENCIA_PAGOS_${D0}_[0-9a-f]{12}\\.xlsx$`).test(r.archivo) && JSON.stringify(r.hojas) === '["Semana"]' && r.personas === 5 && r.puesto === null,
       'Nómina genera el reporte, con una sola hoja «Semana»: ' + r.archivo + ' ' + JSON.stringify(r.hojas));
    let XL = await excel(r);
    ok(XL.http === 200 && XL.datos.slice(0, 2).toString() === 'PK', 'Nómina lo baja (descargar.php?tipo=asistencia)');
    ok(Object.keys(XL.hojas).join('|') === 'Resumen|Semana', 'las hojas: ' + Object.keys(XL.hojas).join(', '));
    ok(XL.hojas.Resumen[0][0] === `Reporte semanal de asistencias y pagos · Semana del ${dma(D0)} al ${dma(dia(D0, 6))} (de domingo a sábado)`, 'arriba, la semana: ' + XL.hojas.Resumen[0][0]);
    ok(!/turno/i.test(XL.texto), 'nada dice «turno» en todo el archivo');
    const R = tabla(XL, 'Resumen'), todos = R.fila('Todos', 0);
    ok(R.filas.length === 1 && todos['Personas'] === '5' && todos['Días laborados'] === '23' && todos['Faltas'] === '2' && todos['Total a pagar ($)'] === '11769.5' && todos['Pagado ($)'] === '9800'
       && todos['Personas pagadas'] === '3' && todos['Por pagar ($)'] === '1869.5' && todos['Personas por pagar'] === '1',
       'Resumen, en un renglón: 5 personas, 23 días, 2 faltas, $11,769.50; pagado $9,800 (3) y por pagar $1,869.50 (1): ' + (R.filas[0] || []).join('|'));
    const S = tabla(XL, 'Semana'), dias7 = S.cab.slice(3, 10), dias = f => dias7.map(c => f[c]).join('|');
    ok(S.cab.slice(0, 3).join('|') === 'N.º|Nombre|Puesto' && dias7.join(' ') === [0, 1, 2, 3, 4, 5, 6].map(n => ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'][n] + ' ' + +dia(D0, n).slice(8)).join(' '),
       'los 7 días, de domingo a sábado: ' + dias7.join(' '));
    const [ram, luc, ern, mar, osc] = ['RAMIRO ESTEBAN VILLARREAL DUARTE', 'LUCIA MENDEZ RIOS', 'ERNESTO FABIAN QUINTERO LUGO', 'MARTHA ISELA GARZA ORTIZ', 'OSCAR DANIEL IBARRA FLORES'].map(n => S.fila(n));
    ok(ram['N.º'] === '101' && dias(ram) === 'A|A|A|A|A|A|F' && ram['Días laborados'] === '6' && ram['Faltas'] === '1', 'RAMIRO: A los 6 primeros días y F el sábado: ' + dias(ram));
    ok(dias(osc) === '|A|A|SE|A|A|SE' && osc['Sin marcar o sin entrada'] === '2' && osc['Días laborados'] === '4', 'OSCAR: lo que registró la caseta y SE los días que no pasó su credencial: ' + dias(osc));
    ok(ram['Sueldo por día ($)'] === '450' && ram['Sueldo ($)'] === '2700' && ram['Apoyo ($)'] === '1800' && ram['Bonos ($)'] === '500' && ram['Concepto'] === 'Bono de puntualidad' && ram['Total a pagar ($)'] === '5000',
       'su desglose: 6 × $450 + apoyo $1,800 + bono $500 = $5,000');
    ok(ram['Estado'] === 'PAGADO' && ram['Pagado ($)'] === '5000' && ram['Fecha de pago'].startsWith(hoy) && ram['Referencia'] === 'SPEI 0012346' && ram['Banco'] === 'BBVA MÉXICO'
       && ram['Cuenta'] === 'CLABE ···· ' + C1.slice(-4) && ram['Titular'] === 'RAMIRO ESTEBAN VILLARREAL DUARTE',
       'pagado, con su fecha, su referencia y su cuenta ···· ' + C1.slice(-4) + ': ' + [ram['Estado'], ram['Cuenta'], ram['Banco']].join(' | '));
    ok(luc['Infonavit ($)'] === '850.5' && luc['Otro descuento ($)'] === '300' && luc['Descuentos ($)'] === '100' && luc['Total a pagar ($)'] === '1869.5' && luc['Estado'] === 'POR PAGAR' && luc['Banco'] === 'SIN DATOS DE PAGO',
       'LUCIA, con su Infonavit, su otro descuento y su descuento de la semana, por pagar y sin datos de pago: ' + [luc['Total a pagar ($)'], luc['Estado'], luc['Banco']].join(' | '));
    ok(ern['Estado'] === 'PAGADO' && ern['Pagado ($)'] === '2400' && ern['Total a pagar ($)'] === '2500' && mar['Estado'] === 'NADA QUE PAGAR' && /CHOFER no tiene sueldo por día/.test(mar['Avisos']),
       'ERNESTO, lo que se le pagó y lo que daba el cálculo; MARTHA (sin sueldo), «NADA QUE PAGAR» con su aviso');
    const tot = S.fila('TOTAL (5 personas)');
    ok(tot['Días laborados'] === '23' && tot['Total a pagar ($)'] === '11769.5' && tot['Pagado ($)'] === '9800',
       'el renglón TOTAL de la hoja: ' + [tot['Días laborados'], tot['Total a pagar ($)'], tot['Pagado ($)']].join(' | '));
    r = await pide('ASIS_PAGOS_EXCEL', 'tok-admin', { desde: D0 });
    ok(r.status === 'success', 'Administración AVBA también lo genera');
    // ── El Excel de un solo puesto (la pestaña de ese puesto en Pagos) ──
    r = await pide('ASIS_PAGOS_EXCEL', 'tok-nomina', { desde: D0, puesto: 'Guardia' });
    ok(r.status === 'success' && r.puesto === 'Guardia' && r.personas === 2 && JSON.stringify(r.hojas) === '["Semana"]', 'sólo «Guardia» (con su nombre): RAMIRO y ERNESTO: ' + JSON.stringify(r.hojas));
    XL = await excel(r);
    ok(/ · Sólo Guardia$/.test(XL.hojas.Resumen[0][0]) && /RAMIRO ESTEBAN/.test(XL.texto) && /ERNESTO FABIAN/.test(XL.texto) && !/LUCIA MENDEZ|MARTHA ISELA|OSCAR DANIEL/.test(XL.texto),
       'el archivo dice «Sólo Guardia» y no trae a nadie de otro puesto: ' + XL.hojas.Resumen[0][0]);
    ok(tabla(XL, 'Resumen').fila('Todos', 0)['Personas'] === '2' && tabla(XL, 'Resumen').fila('Todos', 0)['Total a pagar ($)'] === '7500', 'su resumen: 2 personas y $7,500');
    r = await pide('ASIS_PAGOS_EXCEL', 'tok-nomina', { desde: D0, puesto: 'CHOFER' });
    ok(r.status === 'success' && r.puesto === 'Chofer' && r.personas === 1, 'por su clave también: «CHOFER»');
    for (const puesto of ['Velador', '-']) {
      r = await pide('ASIS_PAGOS_EXCEL', 'tok-nomina', { desde: D0, puesto });
      ok(r.status === 'error' && /Nadie de ese puesto/.test(r.message), `«${puesto}» (${puesto === '-' ? 'sin puesto: aquí todos tienen' : 'un puesto sin nadie esa semana'}): ` + r.message);
    }

    // ── Los datos de pago que captura Nómina (tarjeta, CLABE o número de cuenta; pedido del usuario: no todos tienen CLABE) ──
    const deErnesto = mas => ({ colaborador_id: ERNESTO, tipo: 'T', numero: T1, banco: 'BANCOPPEL', titular: 'ERNESTO FABIAN QUINTERO LUGO', ...mas });
    r = await pide('ASIS_CUENTA_PAGO_GUARDAR', 'tok-nomina', deErnesto(), 'GET');
    ok(r._http === 405, 'los datos de pago sólo se guardan por POST');
    for (const [mas, re, que] of [
      [{ numero: otroFin(T1) }, /tarjeta no es válido/, 'una tarjeta con el último número mal'],
      [{ numero: T1.slice(0, 14) }, /tiene 16 números y éste trae 14/, 'una tarjeta de 14 números'],
      [{ numero: '4111 ABCD 0001 2345' }, /sólo con números/, 'un número con letras'],
      [{ numero: '' }, /sólo con números/, 'sin número'],
      [{ banco: '' }, /elige el banco/, 'una tarjeta sin banco'],
      [{ titular: 'ERNESTO 123' }, /a nombre de quién/, 'el titular con números'],
      [{ titular: '' }, /a nombre de quién/, 'sin titular'],
      [{ tipo: 'X' }, /CLABE, tarjeta o número de cuenta/, 'otro tipo de cuenta'],
      [{ tipo: 'C', numero: otroFin(C2) }, /CLABE no es válida/, 'una CLABE que no cuadra'],
      [{ tipo: 'C', numero: C2.slice(0, 17) }, /18 números y ésta trae 17/, 'una CLABE de 17 números'],
      [{ tipo: 'N', numero: '1234567' }, /8 a 20/, 'una cuenta de 7 números'],
      [{ tipo: 'N', numero: '1'.repeat(21) }, /8 a 20/, 'una cuenta de 21 números'],
      [{ colaborador_id: 999999 }, /no existe/, 'alguien que no existe']]) {
      r = await guardaCta(deErnesto(mas));
      ok(r.status === 'error' && re.test(r.message), `${que}: no se guarda (${r.message})`);
    }
    ok(sql(`SELECT COUNT(*) FROM asis_cuentas_pago WHERE colaborador_id = ${ERNESTO}`) === '0', 'nada de eso quedó guardado');
    r = await guardaCta(deErnesto({ numero: T1.replace(/(\d{4})(?=\d)/g, '$1 '), banco: 'BanCoppel', titular: 'ernesto fabian quintero lugo' }));
    ok(r.status === 'success' && r.message.includes('Tarjeta BANCOPPEL ···· ' + T1.slice(-4)) && !/Ojo/.test(r.message), 'la tarjeta de ERNESTO (con espacios, en minúsculas): ' + r.message);
    r = await semana();
    const ce = de(r, ERNESTO).cuenta;
    ok(ce && ce.origen === 'manual' && ce.tipo === 'T' && ce.tipo_texto === 'Tarjeta' && ce.banco === 'BANCOPPEL' && ce.fin === T1.slice(-4) && ce.titular === 'ERNESTO FABIAN QUINTERO LUGO'
       && ce.por === 'NOMINA DE PRUEBA' && ce.titular_distinto === false, 'la lista trae sus datos de pago (sólo los últimos 4): ' + JSON.stringify(ce));
    ok(!r._texto.includes(T1) && Array.isArray(r.bancos) && r.bancos.includes('BANCOPPEL'), 'la lista nunca trae el número completo y trae los bancos para elegir');
    r = await pide('ASIS_CUENTA_PAGO', 'tok-nomina', { colaborador_id: ERNESTO }, 'GET');
    ok(r.status === 'success' && r.cuenta.numero === T1, '«Ver el número completo» (ASIS_CUENTA_PAGO) lo da a Nómina');
    r = await pide('ASIS_CUENTA_PAGO', 'tok-admin', { colaborador_id: RAMIRO }, 'GET');
    ok(r.cuenta && r.cuenta.numero === C1, '…y a Administración AVBA');
    r = await pide('ASIS_CUENTA_PAGO', 'tok-nomina', { colaborador_id: MARTHA }, 'GET');
    ok(r.status === 'success' && r.cuenta === null, 'de quien no tiene, nada');
    r = await guardaCta({ colaborador_id: LUCIA, tipo: 'C', numero: C2, banco: 'OTRO', titular: 'Pedro Mendez Solis', nota: 'Cuenta de su esposo' });
    ok(r.status === 'success' && /CLABE BANORTE/.test(r.message) && /Ojo: está a nombre de otra persona/.test(r.message), 'LUCIA con una CLABE (el banco sale de la CLABE) a nombre de otra persona: ' + r.message);
    r = await guardaCta({ colaborador_id: MARTHA, tipo: 'N', numero: '60-1234567-89', banco: 'Santander', titular: 'MARTHA ISELA GARZA ORTIZ' });
    ok(r.status === 'success' && /Cuenta SANTANDER ···· 6789/.test(r.message), 'MARTHA con su número de cuenta');
    r = await guardaCta({ colaborador_id: OSCAR, tipo: 'T', numero: AMEX, banco: 'banbajio', titular: 'OSCAR DANIEL IBARRA FLORES' });
    ok(r.status === 'success' && r.message.includes('Tarjeta BANBAJÍO ···· ' + AMEX.slice(-4)), 'OSCAR con una American Express (15 números); el banco, como en la lista: ' + r.message);
    r = await guardaCta(deErnesto({ numero: T2, banco: 'BBVA MÉXICO' }));
    ok(r.status === 'success', 'ERNESTO cambia de tarjeta');
    ok(sql(`SELECT CONCAT_WS('|', COUNT(*), COUNT(vigente), MAX(quitado_por)) FROM asis_cuentas_pago WHERE colaborador_id = ${ERNESTO}`) === '2|1|NOMINA DE PRUEBA', 'la anterior queda en el historial (una vigente)');
    r = await semana();
    const cl = de(r, LUCIA).cuenta;
    ok(cl.banco === 'BANORTE' && cl.tipo === 'C' && cl.titular === 'PEDRO MENDEZ SOLIS' && cl.titular_distinto === true && cl.nota === 'Cuenta de su esposo', 'LUCIA: BANORTE, a nombre de otra persona, con su nota');
    ok(de(r, ERNESTO).cuenta.fin === T2.slice(-4) && r.totales.sin_cuenta === 0, 'ERNESTO, con la nueva; nadie por pagar sin datos de pago');
    r = await guardaCta({ colaborador_id: MARTHA, quitar: 1 });
    ok(r.status === 'success' && /Se quitaron los datos de pago .* MARTHA ISELA GARZA ORTIZ\. Ya no tiene datos de pago\./.test(r.message), 'quitar lo capturado la deja sin datos de pago: ' + r.message);
    r = await guardaCta({ colaborador_id: MARTHA, quitar: 1 });
    ok(r.status === 'error' && /no tiene datos de pago capturados/.test(r.message), 'quitarlo otra vez: ya no hay');
    r = await semana();
    ok(de(r, MARTHA).cuenta === null && sql(`SELECT CONCAT_WS('|', COUNT(*), COUNT(vigente)) FROM asis_cuentas_pago WHERE colaborador_id = ${MARTHA}`) === '1|0', 'MARTHA, sin datos de pago (los de antes, en el historial)');
    XL = await excel(await pide('ASIS_PAGOS_EXCEL', 'tok-nomina', { desde: D0 }));
    const [ern2, luc2] = ['ERNESTO FABIAN QUINTERO LUGO', 'LUCIA MENDEZ RIOS'].map(n => tabla(XL, 'Semana').fila(n));
    ok(ern2['Banco'] === 'BBVA MÉXICO' && ern2['Cuenta'] === 'Tarjeta ···· ' + T2.slice(-4) && luc2['Titular'] === 'PEDRO MENDEZ SOLIS (a nombre de otra persona)',
       'en el reporte: «Tarjeta ···· ' + T2.slice(-4) + '» y la cuenta que está a nombre de otra persona');
    ok([C1, C2, T1, T2, AMEX].every(n => !XL.texto.includes(n)), 'el reporte no trae los números completos en ninguna celda');

    // ── Otra planta, alguien sin puesto y alguien de baja ──
    const SUR = (await pide('ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'PLANTA SUR' })).id;
    const KARLA = await alta('201', 'KARLA PAOLA FUENTES ORTIZ', '', { planta_id: SUR });
    await pide('ASIS_MARCAR', 'tok-nomina', { marcas: [{ uid: 'pago-karla-1', colaborador_id: KARLA, estado: 'A', fecha: dia(D0, 3), capturado: `${hoy} 11:30:00` }] });
    r = await semana();
    ok(r.personas.length === 6 && de(r, KARLA).puesto_clave === '' && aviso(de(r, KARLA), /No tiene puesto ni sueldo propio/), 'KARLA, sin puesto ni sueldo: ' + (de(r, KARLA).avisos || [])[0]);
    await pide('ASIS_SUELDO_GUARDAR', 'tok-nomina', { colaborador_id: KARLA, monto: 400, desde: D0 });
    r = await semana({ planta_id: SUR });
    ok(r.planta === 'PLANTA SUR' && r.personas.length === 1 && cerca(de(r, KARLA).total, 400) && cerca(r.totales.total, 400), 'con su propio sueldo; y los pagos de su planta son sólo los suyos: $' + r.totales.total);
    r = await semana({ planta_id: 999 });
    ok(r.status === 'error' && /Esa planta no existe/.test(r.message), 'una planta que no existe no');
    XL = await excel(await pide('ASIS_PAGOS_EXCEL', 'tok-nomina', { desde: D0 }));
    ok(tabla(XL, 'Semana').cab[3] === 'Planta' && tabla(XL, 'Semana').fila('KARLA PAOLA FUENTES ORTIZ')['Planta'] === 'PLANTA SUR', 'el reporte de todas las plantas dice la planta de cada quien');
    r = await pide('ASIS_PAGOS_EXCEL', 'tok-nomina', { desde: D0, planta_id: PL });
    XL = await excel(r);
    ok(r.personas === 5 && !tabla(XL, 'Semana').cab.includes('Planta') && !/KARLA/.test(XL.texto) && /ATC III Y IV/.test(XL.hojas.Semana[1][0]), 'el de una, sólo su gente');
    r = await pide('ASIS_PAGOS_EXCEL', 'tok-nomina', { desde: D0, puesto: '-' });
    ok(r.status === 'success' && r.puesto === 'Sin puesto' && r.personas === 1, '«-»: quien no tiene puesto');
    await pide('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: LUCIA, activo: 0 });
    r = await semana();
    ok(de(r, LUCIA).activo === false && cerca(de(r, LUCIA).total, 1869.5) && r.totales.pendientes === 2, 'LUCIA se da de baja hoy: la semana que trabajó sigue por pagar');
    r = await pagar({ semana: D0, colaborador_id: LUCIA }, pdf());
    ok(r.status === 'success' && /Pago de \$1,869\.50 a LUCIA/.test(r.message), 'y se le paga: ' + r.message);

    // ── La vista previa de la asistencia (Administración AVBA, como Nómina): sólo ver ──
    const idDe = u => sql(`SELECT id FROM usuarios WHERE usuario = '${u}'`), como = idDe('nomina'), antes2 = estado();
    r = await pide('ASIS_PAGOS', 'tok-admin', { desde: D0, como }, 'GET');
    ok(r.status === 'success' && r.personas.length === 6, 'la vista previa de la asistencia (como Nómina) ve los pagos');
    const previa = y => y._http === 403 && y.codigo === 'VISTA_PREVIA';
    ok(previa(await pide('ASIS_SUELDO_GUARDAR', 'tok-admin', { puesto: 'CHOFER', monto: 400, desde: D0, como })), '…pero no pone sueldos');
    ok(previa(await guardaCta({ colaborador_id: ERNESTO, quitar: 1, como }, 'tok-admin')), '…ni cambia datos de pago');
    ok(previa(await pagar({ semana: D0, colaborador_id: KARLA, como }, pdf(), { tok: 'tok-admin' })), '…ni registra un pago');
    ok(previa(await pide('ASIS_PAGO_QUITAR', 'tok-admin', { id: P2, como })), '…ni lo quita');
    // Ver como otro perfil (cuidado 23) no es de ATC: con su encabezado no se abre ni se hace nada (tampoco como Administración)
    const VP = { 'X-Vista-Previa': 'rol:NOMINA' };
    ok(previa(await pide('ASIS_PAGOS', 'tok-admin', { desde: D0 }, 'GET', VP)) && previa(await pide('ASIS_PAGO_QUITAR', 'tok-admin', { id: P2 }, 'POST', VP))
       && previa(await pagar({ semana: D0, colaborador_id: KARLA }, pdf(), { tok: 'tok-admin', extra: VP })), 'la vista previa de los perfiles no existe en ATC: ni ve ni cambia nada');
    r = await pide('ASIS_PAGOS', 'tok-nomina', { desde: D0, como: idDe('lista1') }, 'GET');
    ok(r._http === 403 && !r.personas, 'Nómina, viendo la pantalla como quien pasa lista, no ve los pagos: ' + r.message);
    ok(previa(await pide('ASIS_PAGOS', 'tok-nomina', { desde: D0, como: idDe('admin') }, 'GET')) && previa(await pide('ASIS_PAGOS', 'tok-planta', { desde: D0, como }, 'GET')),
       'ni Nómina se ve como Administración, ni el administrador de la planta como Nómina');
    ok(estado() === antes2, 'y nada cambió');
  } catch (e) {
    fallas++; console.log('FALLA ' + (e.stack || e));
  }
  rmSync(TMP, { recursive: true, force: true });
  console.log(fallas ? `\n${fallas} FALLAS` : '\nTODAS LAS PRUEBAS PASARON');
  process.exit(fallas ? 1 : 0);
})();
