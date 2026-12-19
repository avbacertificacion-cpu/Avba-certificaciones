// El TURNO DE DÍA Y DE NOCHE del personal de AVBA (cuidado 37) contra las dos plantas (plantas.sh). Personas inventadas.
// Pedido del usuario: «vamos a hacer la separación entre turno de día y turno de noche. Solo aplica para control de acceso y para
// médicos. Para hidratación es solo un turno». Respuesta: el sueldo por día es el mismo en los dos turnos.
// Se revisa: la regla de CDU (qué puestos tienen turno, también escritos distinto), el turno en la ficha (y que el primero vale desde
// siempre y un cambio sólo desde esta semana), Colaboradores, el pase de lista, la semana (separada y con sus cifras) y su Excel, la
// plantilla (la columna Turno, separada, y cargarla: cambia desde esa semana; de un solo turno no se carga), los pagos (por turno, el
// mismo sueldo), la aprobación de un registro (el turno obligatorio en Control de acceso y Paramédicos) y ATC (sin nada de esto).
import { execSync } from 'node:child_process';
import { writeFileSync, readFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
const B = 'http://localhost:8796/';
const CDU = B + 'controlaccesos-cdu/api/index.php', ATC = B + 'controlaccesos/api/index.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = (base, q) => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const cdu = q => sql('ca_prueba_cdu', q);
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const dia = (f, n) => new Date(new Date(f + 'T12:00:00Z').getTime() + n * 86400e3).toISOString().slice(0, 10);
const domingoDe = f => dia(f, -new Date(f + 'T12:00:00Z').getUTCDay());
const D1 = domingoDe(hoy);                              // esta semana de la nómina
const D0 = dia(D1, -7);                                 // la semana pasada, completa
const H = { 'X-Prueba-Ahora': `${hoy} 12:00:00` };
const pide = async (api, accion, tok, payload = {}, metodo = 'POST', extra = {}) => {
  const h = Object.assign({}, H, tok ? { Authorization: 'Bearer ' + tok } : {}, extra);
  const r = metodo === 'GET'
    ? await fetch(api + '?' + new URLSearchParams({ ...payload, action: accion }), { headers: h })
    : await fetch(api, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, h), body: JSON.stringify({ action: accion, payload }) });
  const t = await r.text();
  try { return Object.assign(JSON.parse(t), { _http: r.status, _texto: t }); } catch (e) { return { _http: r.status, _texto: t.slice(0, 300) }; }
};
const cargar = async (ruta, modo) => {
  const fd = new FormData();
  fd.append('action', 'ASIS_SEMANA_CARGAR'); fd.append('modo', modo);
  fd.append('archivo', new Blob([readFileSync(ruta)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'plantilla llena.xlsx');
  const r = await fetch(CDU, { method: 'POST', headers: { ...H, Authorization: 'Bearer tok-nomina' }, body: fd });
  return Object.assign(await r.json(), { _http: r.status });
};
const bajar = async (base, url, tok, salida) => {
  const r = await fetch(B + base + url + '&token=' + encodeURIComponent(tok));
  const datos = Buffer.from(await r.arrayBuffer());
  if (salida) writeFileSync(salida, datos);
  return r.status;
};
// Lee la hoja Semana (y la llena): {titulos, filas: {nombre: [valores]}, validaciones, arriba}; celdas: [[nombre, título, valor]]
const PY = `
import json, sys, openpyxl
d = json.load(sys.stdin)
wb = openpyxl.load_workbook(d['ruta'])
ws = wb['Semana']
tit = None
for r in range(1, 20):
    if any(str(ws.cell(r, c).value or '').upper().startswith('NOMBRE') for c in range(1, 6)):
        tit = r; break
cols = {str(ws.cell(tit, c).value): c for c in range(1, ws.max_column + 1)}
cn = next(c for t, c in cols.items() if t.upper().startswith('NOMBRE'))
filas = {}
for r in range(tit + 1, ws.max_row + 1):
    n = str(ws.cell(r, cn).value or '')
    if n: filas[n] = r
for quien, col, valor in d.get('celdas', []):
    ws.cell(filas[quien], cols[col]).value = valor
if d.get('salida'): wb.save(d['salida'])
print(json.dumps({'titulos': list(cols.keys()), 'orden': list(filas.keys()),
                  'filas': {k: [ws.cell(r, c).value for c in range(1, ws.max_column + 1)] for k, r in filas.items()},
                  'validaciones': [str(v.sqref) + '|' + str(v.formula1) for v in ws.data_validations.dataValidation],
                  'arriba': [ws.cell(r, 1).value for r in range(1, tit)]}, default=str))
`;
const DIR = mkdtempSync(join(tmpdir(), 'ca-turnos-'));
const SCRIPT = join(DIR, 'hoja.py');
writeFileSync(SCRIPT, PY);
const hoja = (ruta, salida = '', celdas = []) => JSON.parse(execSync(`python3 -I "${SCRIPT}"`, { input: JSON.stringify({ ruta, salida, celdas }) }).toString());
const de = (l, id) => (l || []).find(x => x.id === id);

(async () => {
  try {
    // ── La gente (CDU) ──
    await pide(CDU, 'ASIS_PLANTAS', 'tok-nomina', {}, 'GET');
    const PL = (await pide(CDU, 'ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'CDU' })).id;
    const alta = async (nombre, puesto, extra = {}) => pide(CDU, 'ASIS_COLABORADOR_GUARDAR', 'tok-nomina', Object.assign({ nombre, puesto, planta_id: PL }, extra));
    let r = await alta('RAMIRO ESTEBAN VILLARREAL DUARTE', 'Control de acceso', { turno: 'X' });
    ok(r.status === 'error' && /turno es de día o de noche/.test(r.message), 'un turno que no es día ni noche no se guarda: ' + r.message);
    const RAMIRO = (await alta('RAMIRO ESTEBAN VILLARREAL DUARTE', 'Control de acceso', { turno: 'D' })).id;
    const LUCIA = (await alta('LUCIA MENDEZ RIOS', 'Paramédicos', { turno: 'NOCHE' })).id;
    const ERNESTO = (await alta('ERNESTO FABIAN QUINTERO LUGO', 'CONTROL DE ACCESOS')).id;          // sin turno todavía
    const MARTHA = (await alta('MARTHA ISELA GARZA ORTIZ', 'Punto de hidratación', { turno: 'N' })).id;   // un solo turno: no se guarda
    const PEDRO = (await alta('PEDRO PABLO SOTO LEAL', 'PARAMÉDICA', { turno: 'turno de día' })).id;
    const JUAN = (await alta('JUAN CARLOS NAVA RUIZ', 'Chofer')).id;
    ok(PL && RAMIRO && LUCIA && ERNESTO && MARTHA && PEDRO && JUAN, 'una planta y seis colaboradores');
    ok(cdu(`SELECT COUNT(*) FROM asis_turnos WHERE colaborador_id = ${MARTHA}`) === '0', 'Hidratación es de un solo turno: su «N» no se guardó');
    ok(cdu(`SELECT desde FROM asis_turnos WHERE colaborador_id = ${RAMIRO}`) === '2000-01-02', 'el primer turno de cada quien vale desde siempre (2000-01-02)');

    // ── Colaboradores ──
    r = await pide(CDU, 'ASIS_COLABORADORES', 'tok-nomina', {}, 'GET');
    ok(r.turnos && r.turnos.puestos.includes('Control de acceso') && /Control de acceso, Paramédicos, Médicos y Supervisores de seguridad/.test(r.turnos.texto), 'la regla de CDU: ' + (r.turnos || {}).texto);
    const t = id => { const c = de(r.colaboradores, id); return c ? (c.con_turno ? (c.turno || 'sin') : 'uno') : '?'; };
    ok(t(RAMIRO) === 'D' && t(LUCIA) === 'N' && t(ERNESTO) === 'sin' && t(MARTHA) === 'uno' && t(PEDRO) === 'D' && t(JUAN) === 'uno',
       'Colaboradores: Ramiro día, Lucía noche, Ernesto sin turno («CONTROL DE ACCESOS»), Martha y Juan un solo turno, Pedro día («PARAMÉDICA»): '
       + [RAMIRO, LUCIA, ERNESTO, MARTHA, PEDRO, JUAN].map(t).join(','));
    ok(de(r.colaboradores, RAMIRO).turno_cambio && de(r.colaboradores, RAMIRO).turno_cambio.desde === '' && /NOMINA/.test(de(r.colaboradores, RAMIRO).turno_cambio.por),
       'su ficha dice quién le puso el turno (desde siempre: sin fecha)');

    // ── Marcas de la semana pasada (para que salgan en esa semana) ──
    const marcas = [];
    for (const cid of [RAMIRO, LUCIA, ERNESTO, MARTHA, PEDRO, JUAN]) for (let n = 0; n < 7; n++)
      marcas.push({ uid: `turno-${cid}-${n}-x`, colaborador_id: cid, estado: n === 3 && cid === LUCIA ? 'F' : 'A', fecha: dia(D0, n), capturado: `${hoy} 08:0${n}:00` });
    r = await pide(CDU, 'ASIS_MARCAR', 'tok-nomina', { marcas });
    ok(r.status === 'success' && r.guardadas === marcas.length, 'las marcas de la semana pasada: ' + r.guardadas);

    // ── Cambiar el turno en la ficha: sólo desde esta semana ──
    r = await pide(CDU, 'ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: RAMIRO, turno: 'N' });
    ok(r.status === 'success', 'Ramiro pasa al turno de noche');
    ok(cdu(`SELECT desde FROM asis_turnos WHERE colaborador_id = ${RAMIRO} ORDER BY id DESC LIMIT 1`) === D1, 'el cambio vale desde el domingo de esta semana (' + D1 + ')');
    r = await pide(CDU, 'ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: RAMIRO, turno: 'NOCHE' });
    ok(cdu(`SELECT COUNT(*) FROM asis_turnos WHERE colaborador_id = ${RAMIRO}`) === '2', 'el mismo turno otra vez no agrega nada');
    r = await pide(CDU, 'ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: RAMIRO, turno: '' });
    ok(r.status === 'success' && cdu(`SELECT COUNT(*) FROM asis_turnos WHERE colaborador_id = ${RAMIRO}`) === '2', 'en blanco se queda como estaba');

    // ── La semana: separada por turno ──
    let s0 = await pide(CDU, 'ASIS_SEMANA', 'tok-nomina', { desde: D0, planta_id: PL }, 'GET');
    let s1 = await pide(CDU, 'ASIS_SEMANA', 'tok-nomina', { desde: D1, planta_id: PL }, 'GET');
    const orden = s => s.colaboradores.map(c => c.nombre.split(' ')[0]).join(',');
    ok(s0.status === 'success' && de(s0.colaboradores, RAMIRO).turno === 'D' && de(s1.colaboradores, RAMIRO).turno === 'N',
       'la semana pasada Ramiro sigue de día y ésta ya es de noche');
    ok(orden(s0) === 'PEDRO,RAMIRO,LUCIA,ERNESTO,JUAN,MARTHA', 'la semana pasada en orden: día, noche, sin turno, un solo turno: ' + orden(s0));
    ok(orden(s1) === 'PEDRO,LUCIA,RAMIRO,ERNESTO,JUAN,MARTHA', 'esta semana: ' + orden(s1));
    ok(s0.totales.turno_dia === 2 && s0.totales.turno_noche === 1 && s0.totales.sin_turno === 1 && s0.totales.un_turno === 2,
       'las cifras de la semana pasada: 2 de día, 1 de noche, 1 sin turno, 2 de un solo turno');
    ok(s0.turnos && s0.turnos.texto, 'la semana trae la regla');

    // ── El Excel de la semana: la columna Turno ──
    r = await pide(CDU, 'ASIS_SEMANA_EXCEL', 'tok-nomina', { desde: D0, planta_id: PL });
    ok(r.status === 'success' && await bajar('controlaccesos-cdu/', r.url, 'tok-nomina', join(DIR, 'semana.xlsx')) === 200, 'el Excel de la semana');
    let h = hoja(join(DIR, 'semana.xlsx'));
    const iT = h.titulos.indexOf('Turno');
    ok(iT === 4 && h.filas['RAMIRO ESTEBAN VILLARREAL DUARTE'][iT] === 'DÍA' && h.filas['LUCIA MENDEZ RIOS'][iT] === 'NOCHE'
       && h.filas['ERNESTO FABIAN QUINTERO LUGO'][iT] === 'SIN TURNO' && h.filas['MARTHA ISELA GARZA ORTIZ'][iT] === 'UN SOLO TURNO',
       'el Excel de la semana: Turno después del puesto (DÍA, NOCHE, SIN TURNO, UN SOLO TURNO)');

    // ── La plantilla: la columna Turno para llenar ──
    r = await pide(CDU, 'ASIS_PLANTILLA', 'tok-nomina', { desde: D0, planta_id: PL });
    ok(r.status === 'success' && await bajar('controlaccesos-cdu/', r.url, 'tok-nomina', join(DIR, 'plantilla.xlsx')) === 200, 'la plantilla de la semana pasada');
    h = hoja(join(DIR, 'plantilla.xlsx'));
    ok(h.titulos.slice(0, 7).join('|') === 'Clave (no la cambies)|N.º|Nombre|Puesto|Turno|Planta|QR o credencial', 'la plantilla: Turno después del puesto: ' + h.titulos.slice(0, 7).join('|'));
    ok(h.titulos[7].startsWith('DOM '), 'los días empiezan una columna después (el domingo en H)');
    ok(h.filas['RAMIRO ESTEBAN VILLARREAL DUARTE'][4] === 'DÍA' && h.filas['ERNESTO FABIAN QUINTERO LUGO'][4] === null && h.filas['JUAN CARLOS NAVA RUIZ'][4] === 'UN SOLO TURNO',
       'Ramiro DÍA (esa semana), Ernesto en blanco para llenar, Juan UN SOLO TURNO');
    ok(h.orden[0].startsWith('PEDRO') && h.orden[2].startsWith('LUCIA'), 'la plantilla viene separada por turno: ' + h.orden.join(' / '));
    ok(h.validaciones.some(v => v.startsWith('E') && /DÍA,NOCHE/.test(v)), 'la lista DÍA,NOCHE en la columna E');
    ok(h.validaciones.some(v => v.startsWith('H') && /"A,F"/.test(v)), 'la lista A,F sigue en los días');
    ok(h.arriba.some(x => /Turno: DÍA o NOCHE, sólo Control de acceso, Paramédicos, Médicos y Supervisores de seguridad/.test(String(x))), 'arriba explica el turno');
    // Las fórmulas siguen bien con la columna de más
    ok(/COUNTIF\(H\d+:N\d+,"A"\)/.test(String(h.filas['RAMIRO ESTEBAN VILLARREAL DUARTE'][h.titulos.indexOf('Días laborados')])), 'los días laborados cuentan de H a N');

    // Se llena: Ernesto de NOCHE, Lucía a DÍA, Martha (hidratación) NOCHE (no se carga), Juan «X» (es de un solo turno: no se dice nada)
    hoja(join(DIR, 'plantilla.xlsx'), join(DIR, 'llena.xlsx'), [
      ['ERNESTO FABIAN QUINTERO LUGO', 'Turno', 'NOCHE'], ['LUCIA MENDEZ RIOS', 'Turno', 'día'],
      ['MARTHA ISELA GARZA ORTIZ', 'Turno', 'NOCHE'], ['PEDRO PABLO SOTO LEAL', 'Turno', 'TARDE']]);
    r = await cargar(join(DIR, 'llena.xlsx'), 'revisar');
    const camb = id => (r.cambios || []).find(c => c.id === id);
    ok(r.status === 'success' && r.con_turno && r.cuenta.turno === 2 && camb(ERNESTO).turno.ahora === 'N' && camb(LUCIA).turno.antes === 'N' && camb(LUCIA).turno.ahora === 'D',
       'la revisión: Ernesto a noche y Lucía a día (2 cambios de turno)');
    ok(r.problemas.some(p => /PUNTO DE HIDRATACION\) es de un solo turno/.test(p.motivo)) && r.problemas.some(p => /Turno: «TARDE» no se entiende/.test(p.motivo)),
       'no se carga: el turno de quien es de un solo turno ni «TARDE»: ' + r.problemas.map(p => p.motivo).join(' / '));
    r = await cargar(join(DIR, 'llena.xlsx'), 'aplicar');
    ok(r.status === 'success' && /el turno de 2 colaboradores \(desde esta semana\)/.test(r.message), 'se carga: ' + r.message);
    s0 = await pide(CDU, 'ASIS_SEMANA', 'tok-nomina', { desde: D0, planta_id: PL }, 'GET');
    s1 = await pide(CDU, 'ASIS_SEMANA', 'tok-nomina', { desde: D1, planta_id: PL }, 'GET');
    ok(de(s0.colaboradores, LUCIA).turno === 'D' && de(s0.colaboradores, ERNESTO).turno === 'N', 'la semana pasada: Lucía de día y Ernesto de noche');
    ok(de(s1.colaboradores, LUCIA).turno === 'D' && de(s1.colaboradores, ERNESTO).turno === 'N', 'y desde esa semana en adelante (también ésta)');
    ok(cdu(`SELECT desde FROM asis_turnos WHERE colaborador_id = ${ERNESTO}`) === '2000-01-02', 'Ernesto no tenía turno: el primero vale desde siempre');
    ok(cdu(`SELECT desde FROM asis_turnos WHERE colaborador_id = ${LUCIA} ORDER BY id DESC LIMIT 1`) === D0, 'Lucía ya tenía: su cambio vale desde la semana de la plantilla');

    // ── El pase de lista también los separa ──
    r = await pide(CDU, 'ASIS_LISTA', 'tok-nomina', { planta_id: PL, fecha: hoy }, 'GET');
    ok(r.status === 'success' && r.turnos && r.colaboradores.map(c => c.nombre.split(' ')[0]).join(',') === 'LUCIA,PEDRO,ERNESTO,RAMIRO,JUAN,MARTHA',
       'el pase de lista: día, noche, un solo turno: ' + (r.colaboradores || []).map(c => c.nombre.split(' ')[0] + ':' + (c.con_turno ? c.turno : 'U')).join(','));

    // ── Los pagos: por turno y con el mismo sueldo ──
    await pide(CDU, 'ASIS_SUELDO_GUARDAR', 'tok-nomina', { puesto: 'Control de acceso', monto: 450, desde: D0 });
    await pide(CDU, 'ASIS_SUELDO_GUARDAR', 'tok-nomina', { puesto: 'Paramédicos', monto: 520, desde: D0 });
    r = await pide(CDU, 'ASIS_PAGOS', 'tok-nomina', { desde: D0, planta_id: PL }, 'GET');
    ok(r.status === 'success' && r.turnos && de(r.personas, LUCIA).turno === 'D' && de(r.personas, ERNESTO).turno === 'N' && de(r.personas, MARTHA).con_turno === false,
       'los pagos traen el turno de cada quien');
    const pt = r.totales.por_turno || {};
    ok(pt.D && pt.D.personas === 3 && pt.N && pt.N.personas === 1 && pt.U && pt.U.personas === 2 && !pt.S, 'los pagos por turno: 3 de día, 1 de noche, 2 de un solo turno');
    const r1 = await pide(CDU, 'ASIS_PAGOS', 'tok-nomina', { desde: D1, planta_id: PL }, 'GET');
    ok(de(r.personas, RAMIRO).turno === 'D' && de(r.personas, RAMIRO).sueldo_dia === 450 && de(r1.personas, RAMIRO).turno === 'N' && de(r1.personas, RAMIRO).sueldo_dia === 450,
       'el mismo sueldo por día en los dos turnos: Ramiro de día la semana pasada y de noche ésta, 450 las dos');
    ok(Math.abs(pt.D.total - (450 * 7 + 520 * 6)) < 0.01, 'el total del turno de día (Ramiro y Lucía; Pedro, «PARAMÉDICA», no tiene sueldo): ' + pt.D.total);

    // ── La aprobación de un registro: el turno, obligatorio en Control de acceso y Paramédicos ──
    r = await pide(CDU, 'REG_LISTAR', 'tok-nomina', { estado: 'P' }, 'GET');
    ok(r.status === 'success' && JSON.stringify(r.puestos_turno) === JSON.stringify(['Control de acceso', 'Supervisores de seguridad', 'Paramédicos']), 'REG_LISTAR: los puestos con turno de la lista: ' + JSON.stringify(r.puestos_turno));
    cdu(`INSERT INTO asis_registros (uid, token, recibido, nombre, estado, consentimiento) VALUES
         ('turno-reg-1', REPEAT('0', 64), NOW(), 'OSCAR IVAN PRUEBA LEAL', 'P', NOW()), ('turno-reg-2', REPEAT('0', 64), NOW(), 'NORA ELENA PRUEBA DIAZ', 'P', NOW())`);
    const R1 = +cdu("SELECT id FROM asis_registros WHERE uid = 'turno-reg-1'"), R2 = +cdu("SELECT id FROM asis_registros WHERE uid = 'turno-reg-2'");
    r = await pide(CDU, 'REG_APROBAR', 'tok-nomina', { id: R1, colaborador_id: 0, planta_id: PL, puesto: 'Control de acceso' });
    ok(r.status === 'error' && /Elige su turno: de día o de noche/.test(r.message), 'sin turno no se aprueba: ' + r.message);
    r = await pide(CDU, 'REG_APROBAR', 'tok-nomina', { id: R1, colaborador_id: 0, planta_id: PL, puesto: 'Control de acceso', turno: 'N' });
    ok(r.status === 'success' && r.turno === 'N' && /turno de noche/.test(r.message), 'con turno sí: ' + r.message);
    r = await pide(CDU, 'ASIS_COLABORADORES', 'tok-nomina', {}, 'GET');
    const oscar = r.colaboradores.find(c => c.nombre === 'OSCAR IVAN PRUEBA LEAL');
    ok(oscar && oscar.turno === 'N' && cdu(`SELECT origen FROM asis_turnos WHERE colaborador_id = ${oscar.id}`) === 'registro', 'queda de noche en Colaboradores (origen registro)');
    r = await pide(CDU, 'REG_APROBAR', 'tok-nomina', { id: R2, colaborador_id: 0, planta_id: PL, puesto: 'Punto de hidratación' });
    ok(r.status === 'success' && !/turno/.test(r.message), 'Hidratación se aprueba sin turno: ' + r.message);

    // ── La vista previa sólo ve ──
    r = await pide(CDU, 'ASIS_COLABORADOR_GUARDAR', 'tok-admin', { id: PEDRO, turno: 'N' }, 'POST', { 'X-Vista-Previa': 'rol:NOMINA' });
    ok(r._http === 403 && de((await pide(CDU, 'ASIS_COLABORADORES', 'tok-nomina', {}, 'GET')).colaboradores, PEDRO).turno === 'D', 'en la vista previa no se cambia el turno (403)');

    // ── ATC: sin turnos ──
    await pide(ATC, 'ASIS_PLANTAS', 'tok-nomina', {}, 'GET');
    const PA = (await pide(ATC, 'ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'ATC III Y IV' })).id;
    const ra = await pide(ATC, 'ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', puesto: 'Control de acceso', planta_id: PA, turno: 'N' });
    ok(ra.status === 'success' && sql('ca_prueba', 'SELECT COUNT(*) FROM asis_turnos') === '0', 'ATC: el turno no se guarda (la planta no los separa)');
    r = await pide(ATC, 'ASIS_COLABORADORES', 'tok-nomina', {}, 'GET');
    ok(r.turnos === null && !('turno' in de(r.colaboradores, ra.id)) && !('con_turno' in de(r.colaboradores, ra.id)), 'ATC: Colaboradores sin turno');
    r = await pide(ATC, 'ASIS_SEMANA', 'tok-nomina', { desde: D1, planta_id: PA }, 'GET');
    ok(r.status === 'success' && r.turnos === null && !('turno_dia' in r.totales) && !('turno' in r.colaboradores[0]), 'ATC: la semana sin turno');
    r = await pide(ATC, 'ASIS_PLANTILLA', 'tok-nomina', { desde: D0, planta_id: PA });
    ok(r.status === 'success' && await bajar('controlaccesos/', r.url, 'tok-nomina', join(DIR, 'atc.xlsx')) === 200, 'ATC: la plantilla');
    h = hoja(join(DIR, 'atc.xlsx'));
    ok(!h.titulos.includes('Turno') && h.titulos[6].startsWith('DOM '), 'ATC: la plantilla como antes (sin Turno, el domingo en G)');
    r = await pide(ATC, 'ASIS_PAGOS', 'tok-nomina', { desde: D1, planta_id: PA }, 'GET');
    ok(r.status === 'success' && r.turnos === null && !r.totales.por_turno, 'ATC: los pagos sin turno');
  } catch (e) { fallas++; console.log('FALLA ' + (e.stack || e)); }
  console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
