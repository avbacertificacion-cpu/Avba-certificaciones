// ATC: la FECHA LÍMITE DEL IMSS (cuidado 54; regla ingreso.limiteImss; api/Requisitos.php). Pedido del usuario: «En ATC tenemos en la base
// que subimos… una columna que es fecha límite de IMSS… la columna P. Esa va a ser la fecha límite para ingreso, es decir, si ahí dice 20 de
// enero… ese día ya no se le podrá dar acceso». Se revisa: encontrar la columna al cargar el Excel (también a mano o con otros títulos), lo
// que se guarda de cada quien, lo que ve la caseta, la entrada que llega ya vencida, cambiarla a mano, cargar sólo la fecha y el Excel que
// se descarga.
// El servidor «a las 10:00 del 20/01/2027» (X-Prueba-Ahora). Personas inventadas.
import { execSync, execFileSync } from 'child_process';
import { readFileSync, mkdtempSync } from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';
import regla from './regla_imss.js';
const AQUI = path.dirname(fileURLToPath(import.meta.url));
const ATC = 'http://localhost:8796/controlaccesos/';
const AHORA = '2027-01-20 10:00:00';
let fallas = 0;
const ok = (c, m, x) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x).slice(0, 700))); };
const sql = (base, q) => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const post = async (raiz, accion, tok, payload = {}, ahora = AHORA) => {
  const r = await fetch(raiz + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok, 'X-Prueba-Ahora': ahora }, body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json(), { http: r.status });
};
const get = async (raiz, accion, tok, q = {}, ahora = AHORA) => {
  const r = await fetch(raiz + 'api/index.php?' + new URLSearchParams(Object.assign({ action: accion }, q)), { headers: { Authorization: 'Bearer ' + tok, 'X-Prueba-Ahora': ahora } });
  return Object.assign(await r.json(), { http: r.status });
};
const TMP = mkdtempSync('/tmp/ca-imss-');
let nx = 0;
const excel = (filas, una) => { const f = path.join(TMP, 'x' + (++nx) + '.xlsx'); execFileSync('python3', [path.join(AQUI, '../excel_imss_atc.py'), f, JSON.stringify(filas)].concat(una ? ['una'] : [])); return f; };
const cargar = async (raiz, archivo, mas = {}, ahora = AHORA) => {
  const fd = new FormData();
  fd.append('action', 'PADRON_IMPORTAR');
  for (const [k, v] of Object.entries(mas)) fd.append(k, typeof v === 'string' ? v : JSON.stringify(v));
  fd.append('archivo', new Blob([readFileSync(archivo)]), 'registro.xlsx');
  const r = await fetch(raiz + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer tok-admin', 'X-Prueba-Ahora': ahora }, body: fd });
  return r.json();
};
const uid = () => 'imss-prueba-' + (++nx) + '-' + Math.random().toString(36).slice(2, 8);
const req = clave => JSON.parse(sql('ca_prueba', `SELECT datos FROM personal_requisitos WHERE clave='${clave}'`) || 'null');
const entrada = (raiz, codigo, ahora) => post(raiz, 'ACCESO_REGISTRAR', 'tok-punto1', { uid: uid(), tipo: 'entrada', capturado: ahora, codigo, turno: ahora.slice(0, 10) + '-D', lugar: 'ACCESO', origen: 'tarjeta' }, ahora);

const RAM = ['00287', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO', 'SOLDADOR'], GRI = ['00412', 'GRISELDA PAOLA RENTERIA ACUÑA', 'MONTAJES DEL GOLFO', 'AYUDANTE'],
      NOR = ['01105', 'NORMA ISELA TREVIÑO GARZA', 'ANDAMIOS DEL NORTE', 'ANDAMIERO'], LUI = ['00690', 'LUIS OMAR CANTU BARRERA', 'ANDAMIOS DEL NORTE', 'ANDAMIERO'],
      SIN = ['', 'TERESA ABIGAIL MONTEMAYOR LUNA', 'ANDAMIOS DEL NORTE', 'AYUDANTE'];
try {
  regla(true);                                        // (en el proyecto está EN PAUSA: aquí se enciende y, en el 9, se vuelve a pausar)
  // ── 1) La revisión: la columna P, por sus títulos en dos renglones ──
  const reg = excel([[...RAM, '2027-01-20'], [...GRI, '2027-01-21'], [...NOR, ''], [...LUI, '2026-12-21'], [...SIN, '2027-02-20'], [...LUI, '2027-03-01']]);
  let r = await cargar(ATC, reg, { modo: 'revisar' });
  let L = r.limite || {};
  ok(r.status === 'success' && L.columna === 'P' && /ALTA DE SEGURO \(IMSS\) · FECHA VENC\.$/.test(L.titulo) && r.mapa.limite === 15, 'ATC: la fecha límite del IMSS es la columna P («' + L.titulo + '»)', r.message || L);
  ok(r.columnas_limite[15] === 'P · ALTA DE SEGURO (IMSS) · FECHA VENC.5' && r.columnas_limite[0] === 'A · ID HGP -2026', 'se puede elegir a mano: cada columna con su letra', r.columnas_limite);
  ok(L.vencidos === 1 && L.lista.length === 1 && L.lista[0].codigo === '00287' && L.lista[0].fecha === '2027-01-20' && L.dejan === 1, 'hoy 20/01/2027: quien dice 20/01/2027 ya NO puede entrar; quien dice 21/01, todavía sí', L);
  ok(L.con_fecha === 3 && L.sin_fecha === 1 && L.por_vencer === 1, 'con fecha 3 · sin fecha 1 · vence en 7 días 1', L);
  ok(!r.requisitos, 'el tipo de inducción, el resultado o la carta sindical no se toman como requisitos ni cursos');
  ok(r.problemas.some(x => x.motivo === 'Sin ID' && /TERESA/.test(x.texto)), 'quien no trae ID no se carga (como siempre)');
  ok(sql('ca_prueba', 'SELECT COUNT(*) FROM personal') === '0', 'revisar no guarda nada');

  // ── 2) Cargarla ──
  const v0 = await get(ATC, 'PADRON_CAJA', 'tok-punto1');
  r = await cargar(ATC, reg, { modo: 'aplicar' });
  ok(r.status === 'success' && /Fecha límite del IMSS: 3 personas con su fecha \(3 cambiaron\); 1 ya no puede entrar \(IMSS vencido\)/.test(r.message), 'cargada: «' + r.message + '»');
  ok(req('287').vi === '2027-01-20' && req('412').vi === '2027-01-21' && req('1105') === null, 'cada quien con su fecha; sin fecha, nada');
  ok(req('690').vi === '2027-03-01', 'la misma persona en dos renglones: vale su fecha más nueva');
  let c = await get(ATC, 'PADRON_CAJA', 'tok-punto1');
  const pc = k => c.personas[k.replace(/^0+/, '')];
  ok(c.version !== v0.version && pc('00287')[3].vi === '2027-01-20' && !pc('01105')[3], 'la copia de las tabletas la trae (sirve sin internet)', c.personas);
  const reglas = await get(ATC, 'ACCESOS_TARJETA_REGLAS', 'tok-punto1');
  ok(reglas.reglas.ingreso.limiteImss === true, 'la caseta de ATC tiene la regla');

  // ── 3) Buscar persona y registrar ──
  let p = await get(ATC, 'ACCESOS_PERSONA', 'tok-punto1', { id: '287' });
  ok(p.requisitos && p.requisitos.estado[0][0] === 'vi' && p.requisitos.estado[0][1] === 'critico' && p.requisitos.estado[0][2] === 'IMSS VENCIDO: no puede entrar desde el 20/01/2027', 'Buscar persona: «' + (p.requisitos && p.requisitos.estado[0][2]) + '»');
  p = await get(ATC, 'ACCESOS_PERSONA', 'tok-punto1', { id: '287' }, '2027-01-19 23:50:00');
  ok(p.requisitos.estado[0][1] === 'bien' && p.requisitos.estado[0][2] === 'IMSS vigente: puede entrar hasta el 19/01/2027', 'el 19 a las 23:50 todavía: «' + p.requisitos.estado[0][2] + '»');
  let e = await entrada(ATC, '00287', '2027-01-20 10:00:00');
  ok(e.status === 'success' && e.imss_vencido === 'IMSS VENCIDO: no puede entrar desde el 20/01/2027', 'una entrada de una tableta que no lo sabía: se registra (ya entró) y se avisa: «' + e.imss_vencido + '»', e);
  e = await entrada(ATC, '00412', '2027-01-20 10:01:00');
  ok(e.status === 'success' && !e.imss_vencido, 'la de quien vence mañana: sin aviso', e);
  e = await entrada(ATC, '01105', '2027-01-20 10:02:00');
  ok(e.status === 'success' && !e.imss_vencido, 'la de quien no trae fecha: como siempre');
  // el intento que anota la caseta
  const inc = tipo => ({ uid: uid(), incidencia: tipo, detalle: 'IMSS vencido: su fecha límite para entrar es el 20/01/2027', capturado: AHORA, codigo: '00287', lugar: 'ACCESO', origen: 'tarjeta' });
  r = await post(ATC, 'ACCESO_INCIDENCIA', 'tok-punto1', inc('IMSS_VENCIDO'));
  ok(r.status === 'success', 'el intento queda en las incidencias', r);
  const t = await get(ATC, 'TABLERO', 'tok-cliente', { desde: '2027-01-20', hasta: '2027-01-20' });
  ok(JSON.stringify(t.incidencias_tipo || t).includes('Intentó entrar con el IMSS vencido'), 'el tablero lo cuenta con su nombre', t.incidencias_tipo);

  // ── 4) Cambiarla a mano (Administración y la planta) ──
  let f = await get(ATC, 'PADRON_FICHA', 'tok-planta', { codigo: '287' });
  ok(f.limite_imss.fecha === '2027-01-20' && f.limite_imss.vencido === true, 'la ventana de la persona trae su fecha', f.limite_imss);
  const guarda = (d, tok = 'tok-planta') => post(ATC, 'PADRON_GUARDAR', tok, Object.assign({ id: f.persona.id, codigo: '00287', nombre: RAM[1], empresa: RAM[2], cargo: RAM[3] }, d));
  r = await guarda({ limite_imss: '2027-02-20' });
  ok(r.status === 'success' && /IMSS vigente: puede entrar hasta el 19\/02\/2027/.test(r.message) && req('287').vi === '2027-02-20', 'renovó: el administrador de la planta la cambia y ya puede entrar: «' + r.message + '»');
  r = await guarda({});
  ok(req('287').vi === '2027-02-20', 'guardar otra cosa sin mandar la fecha no la cambia');
  r = await guarda({ limite_imss: '2027-02-31' });
  ok(r.status === 'error' && /no parece una fecha/.test(r.message), 'una fecha imposible no se guarda');
  r = await guarda({ limite_imss: '' });
  ok(r.status === 'success' && !('vi' in (req('287') || {})) && /sin fecha límite/.test(r.message), 'vacía: queda sin límite');
  r = await guarda({ limite_imss: '2027-02-20' }, 'tok-punto1');
  ok(r.http === 403 || r.status === 'error', 'la caseta no la cambia');
  r = await guarda({ limite_imss: '2027-01-18' });
  let li = await get(ATC, 'PADRON_LISTAR', 'tok-planta');
  ok(li.limites_imss.vencidos === 1 && li.limites_imss.por_vencer === 1 && li.limites_imss.con === 3 && li.limites_imss.sin === 1 && li.limites_imss.lista.length === 2, 'Personal y permisos: 1 vencida, 1 por vencer', li.limites_imss);

  // ── 5) Sólo actualizar la fecha ──
  const otro = excel([['00287', 'RAMIRO VILLARREAL DUARTE', 'OTRA EMPRESA', 'OTRO PUESTO', '2027-02-20'], ['00690', 'HECTOR IVAN SALDAÑA MEDINA', 'OTRA', '', '2027-02-20'],
                      ['02001', 'MARISOL DEL CARMEN PEÑA LARA', 'OTRA', '', '2027-02-20'], [...GRI, 'PENDIENTE'], [...NOR, '2027-02-20'], ['01301', 'SAUL ERNESTO GAYTAN MORA', 'OTRA', '', '2027-02-20']]);
  r = await cargar(ATC, otro, { modo: 'revisar', solo_limite: '1' });
  ok(r.limite.solo && r.cuenta.nuevos === 0 && r.cuenta.cambian === 0 && r.limite.sin_base === 2, 'sólo la fecha: nadie nuevo, nadie cambia de nombre; 2 no están en la base', { c: r.cuenta, l: r.limite });
  ok(r.problemas.some(x => /El ID 00690 en la base es de LUIS OMAR CANTU BARRERA/.test(x.motivo)), 'un ID que en la base es de OTRA persona: no se le pone la fecha y se dice', r.problemas);
  ok(r.limite.no_fecha === 1 && r.limite.no_fecha_ej[0] === 'PENDIENTE' && r.limite.vuelven === 1, '«PENDIENTE» no es una fecha (sin límite) y 1 vuelve a entrar', r.limite);
  r = await cargar(ATC, otro, { modo: 'aplicar', solo_limite: '1' });
  ok(r.status === 'success' && req('287').vi === '2027-02-20' && req('1105').vi === '2027-02-20' && req('690').vi === '2027-03-01' && !(req('412') || {}).vi, 'aplicada: cambia sólo las fechas');
  ok(sql('ca_prueba', "SELECT CONCAT(nombre,'|',empresa) FROM personal WHERE clave='287'") === RAM[1] + '|' + RAM[2] && sql('ca_prueba', 'SELECT COUNT(*) FROM personal') === '4', 'los nombres y las empresas quedan igual y no entra nadie');

  // ── 6) Un Excel sin esa columna no la borra; otros títulos; elegirla a mano ──
  const sinCol = excel([RAM.concat('')].map(x => x), true);
  r = await cargar(ATC, sinCol, { modo: 'aplicar', mapa: { limite: -1 } });
  ok(r.status === 'success' && req('287').vi === '2027-02-20' && r.limite.columna === '', 'sin la columna (o «ninguna»), cada quien conserva la suya', r.limite);
  r = await cargar(ATC, excel([[...RAM, '2027-04-10']], true), { modo: 'revisar' });
  ok(r.limite.columna === 'E' && r.limite.titulo === 'FECHA LIMITE IMSS', 'con los títulos en un solo renglón también: «' + r.limite.titulo + '» en la ' + r.limite.columna);
  r = await cargar(ATC, reg, { modo: 'revisar', mapa: { fila: 0, id: 0, nombre: 1, paterno: -1, materno: -1, empresa: 2, cargo: 3, limite: 5 } });
  ok(r.limite.columna === 'F' && r.limite.vencidos === 0, 'elegida a mano: la columna F', r.limite);
  r = await cargar(ATC, reg, { modo: 'revisar', mapa: { limite: 7 } });
  ok(r.limite.columna === '' && /no trae fechas/.test(r.limite.aviso), 'una columna sin fechas no se toma: «' + r.limite.aviso + '»');
  // un año con un error de dedo no deja a nadie sin límite por años: se dice
  r = await cargar(ATC, excel([[...RAM, '2062-01-20'], [...GRI, '2027-02-20'], [...NOR, '2027-02-20']]), { modo: 'revisar' });
  ok(r.limite.no_fecha === 1 && r.limite.con_fecha === 2, 'un año imposible (2062) no cuenta como fecha y la revisión lo dice', r.limite);

  // ── 7) El Excel que se descarga la trae y se puede volver a cargar ──
  r = await post(ATC, 'PADRON_EXCEL', 'tok-admin');
  const baja = await fetch(ATC + r.url, { headers: { Authorization: 'Bearer tok-admin' } });
  const { writeFileSync } = await import('fs');
  writeFileSync(path.join(TMP, 'base.xlsx'), Buffer.from(await baja.arrayBuffer()));
  r = await cargar(ATC, path.join(TMP, 'base.xlsx'), { modo: 'revisar' });
  ok(r.status === 'success' && r.limite.columna === 'F' && r.limite.cambian === 0 && r.limite.con_fecha === 3, 'el Excel descargado trae «Fecha límite IMSS» y al volver a cargarlo nada cambia', r.limite || r);

  // ── 8) Con otros requisitos guardados (inducción, cursos): se conservan ──
  sql('ca_prueba', `UPDATE personal_requisitos SET datos='{\\"k\\":[\\"in\\"],\\"in\\":{\\"f\\":\\"2026-12-01\\",\\"c\\":\\"APROBADO\\"},\\"vi\\":\\"2027-02-20\\"}', huella='x' WHERE clave='287'`);
  r = await cargar(ATC, excel([[...RAM, '2027-05-20']]), { modo: 'aplicar' });
  ok(req('287').vi === '2027-05-20' && req('287').in.f === '2026-12-01', 'la inducción que ya tenía guardada se queda', req('287'));

  // ── 9) EN PAUSA (pedido del usuario: «déjalo hasta que yo te dé la indicación… no hay que eliminarla»): aunque ya haya fechas guardadas
  //       y cumplidas, a nadie se le niega ni se le menciona; al encenderla otra vez, todo como antes ──
  sql('ca_prueba', `UPDATE personal_requisitos SET datos='{\\"k\\":[],\\"vi\\":\\"2027-01-18\\"}', huella='x' WHERE clave='287'`);
  p = await get(ATC, 'ACCESOS_PERSONA', 'tok-punto1', { id: '287' });
  ok(p.requisitos.estado.some(x => x[0] === 'vi' && x[1] === 'critico'), '(encendida, a esa persona se le negaría)');
  regla(false);
  ok((await get(ATC, 'ACCESOS_TARJETA_REGLAS', 'tok-punto1')).reglas.ingreso.limiteImss === false && (await get(ATC, 'ACCESOS_ALERTAS_16H', 'tok-punto1')).limite_imss === false,
     'en pausa: la tableta lo sabe al abrir y, si ya estaba abierta, con la consulta de cada minuto');
  p = await get(ATC, 'ACCESOS_PERSONA', 'tok-punto1', { id: '287' });
  ok(!((p.requisitos || {}).estado || []).some(x => x[0] === 'vi') && !/IMSS/.test(JSON.stringify(p.requisitos || {})), 'en pausa, Buscar persona no lo menciona', p.requisitos);
  e = await entrada(ATC, '00287', '2027-01-20 11:00:00');
  ok(e.status === 'success' && !e.imss_vencido, 'en pausa, su entrada se registra sin ningún aviso', e);
  f = await get(ATC, 'PADRON_FICHA', 'tok-planta', { codigo: '287' }); li = await get(ATC, 'PADRON_LISTAR', 'tok-planta');
  ok(!f.limite_imss && !li.limites_imss, 'en pausa, Personal y permisos no la enseña');
  r = await cargar(ATC, reg, { modo: 'revisar' });
  ok(r.status === 'success' && !r.limite && !r.columnas_limite && !('limite' in (r.mapa || {})), 'en pausa, la revisión del Excel no lee ni pide esa columna', { l: r.limite, m: r.mapa });
  r = await cargar(ATC, reg, { modo: 'aplicar' });
  ok(r.status === 'success' && !/IMSS/.test(r.message) && req('287').vi === '2027-01-18', 'en pausa, el Excel se carga como siempre y lo que ya estaba guardado no se borra: «' + r.message + '»');
  r = await post(ATC, 'ACCESO_INCIDENCIA', 'tok-punto1', inc('IMSS_VENCIDO'));
  ok(r.status === 'success', 'en pausa, el intento que una tableta anotó antes sí se sube (no se queda atorado)', r);
  regla(true);
  p = await get(ATC, 'ACCESOS_PERSONA', 'tok-punto1', { id: '287' });
  ok((await get(ATC, 'ACCESOS_ALERTAS_16H', 'tok-punto1')).limite_imss === true && p.requisitos.estado.some(x => x[0] === 'vi' && x[1] === 'critico'), 'al encenderla otra vez, todo como antes');
} catch (e) { fallas++; console.log('FALLA la prueba se detuvo: ' + (e.stack || e)); }
console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTODO BIEN');
process.exit(fallas ? 1 : 0);
