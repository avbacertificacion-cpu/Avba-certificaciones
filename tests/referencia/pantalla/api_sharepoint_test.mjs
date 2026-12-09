// API: actualizar la base desde el SharePoint del cliente (api/SharePoint.php, regla sharepoint de api/plantas/cdu.json; cuidado 27).
// Pedido del usuario: un botón para actualizar la base desde el SharePoint del cliente con su iPhone, pegando el enlace cada vez que
// cambie y escribiendo él los códigos (en la página de Microsoft). La plataforma guarda el enlace y, al cargar el Excel descargado,
// la revisión dice cuándo se guardó el archivo y avisa si es más viejo que el último que se cargó; la copia de Drive no carga sola
// uno más viejo. Contra las dos plantas (tests/referencia/plantas.sh): CDU lo tiene y ATC no. Personas y enlaces inventados.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
const CDU = 'http://localhost:8796/controlaccesos-cdu/api/index.php';
const ATC = 'http://localhost:8796/controlaccesos/api/index.php';
const D = '/tmp/ca_sharepoint_prueba/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const get = async (api, accion, tok, q = {}, h = {}) => {
  const r = await fetch(api + '?' + new URLSearchParams({ ...q, action: accion }), { headers: { Authorization: 'Bearer ' + tok, ...h } });
  return Object.assign(await r.json(), { http: r.status });
};
const post = async (api, accion, tok, payload = {}, h = {}) => {
  const r = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok, ...h }, body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json(), { http: r.status });
};
const sql = (base, q) => execSync(`mysql -N -B ${base} -e ${JSON.stringify(q)}`).toString().trim();

/** Un Excel de la base de ingreso guardado (según el propio Excel, docProps/core.xml) en la fecha `guardado` (UTC, «…Z»). */
// (con la columna de la inducción: sólo la base de ingreso —con requisitos— cuenta como «la base»; `lista`: sin ella; `bzip2`: su
//  docProps/core.xml comprimido con un método que el lector no abre)
function excel(ruta, guardado, filas, { lista = false, bzip2 = false } = {}) {
  fs.mkdirSync(D, { recursive: true });
  fs.writeFileSync(D + 'filas.json', JSON.stringify(filas));
  execSync(`python3 - "${ruta}" "${D}filas.json" "${guardado || ''}" "${lista ? 1 : ''}" "${bzip2 ? 1 : ''}" <<'EOF'
import sys, json, re, zipfile, shutil, openpyxl
ruta, filas, guardado, lista, bz = sys.argv[1], json.load(open(sys.argv[2])), sys.argv[3], sys.argv[4], sys.argv[5]
wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'GE Y SUS CONTRATISTAS'
ws.append(['CARNET', 'NOMBRE COMPLETO', 'EMPRESA', 'PUESTO'] + ([] if lista else ['FECHA DE INDUCCION']))
for r in filas: ws.append(r)
wb.save(ruta + '.tmp')
# openpyxl pone la hora de ahora al guardar: se cambia por la del «archivo del cliente» (o se quita docProps/core.xml)
with zipfile.ZipFile(ruta + '.tmp') as a, zipfile.ZipFile(ruta, 'w', zipfile.ZIP_DEFLATED) as b:
    for i in a.infolist():
        d = a.read(i.filename)
        if i.filename == 'docProps/core.xml':
            if not guardado: continue
            d = re.sub(rb'(<dcterms:modified[^>]*>)[^<]*(</dcterms:modified>)', lambda m: m.group(1) + guardado.encode() + m.group(2), d)
            if bz: b.writestr(i.filename, d, compress_type=zipfile.ZIP_BZIP2); continue
        b.writestr(i, d)
EOF`);
  fs.rmSync(ruta + '.tmp', { force: true });
}
const cargar = async (api, archivo, modo, nombre = 'base_ingreso.xlsx') => {
  const fd = new FormData();
  fd.append('action', 'PADRON_IMPORTAR'); fd.append('modo', modo);
  fd.append('archivo', new Blob([fs.readFileSync(archivo)]), nombre);
  return (await fetch(api, { method: 'POST', headers: { Authorization: 'Bearer tok-admin' }, body: fd })).json();
};
const GENTE = [['AVBA-0001', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO', 'SOLDADOR'],
               ['AVBA-0002', 'LUCIA FERNANDA OCHOA MIRELES', 'MONTAJES DEL GOLFO', 'AYUDANTE']];
const ENLACE = 'https://contoso.sharepoint.com/:x:/s/Ingreso/EaBcDeFgHiJkLmNoPqRsTuVw?e=Xy12Ab';

// ══ ATC: no existe ════════════════════════════════════════════════════════════════════════════════════════════════════════
let r = await get(ATC, 'SP_ENLACE', 'tok-admin');
ok(r.status === 'success' && r.disponible === false && r.enlace === undefined, 'ATC: no hay actualización desde SharePoint (disponible: false)');
r = await post(ATC, 'SP_ENLACE_GUARDAR', 'tok-admin', { enlace: ENLACE });
ok(r.status === 'error', 'ATC: no se guarda un enlace: ' + r.message);
excel(D + 'atc.xlsx', '2026-12-05T16:00:00Z', [['00001', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO', 'SOLDADOR']]);
r = await cargar(ATC, D + 'atc.xlsx', 'revisar');
ok(r.status === 'success' && !('excel_guardado' in r) && !('excel_mas_viejo' in r), 'ATC: la revisión de «Cargar Excel» no cambia (sin la fecha del Excel)');

// ══ CDU ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
r = await get(CDU, 'SP_ENLACE', 'tok-admin');
ok(r.status === 'success' && r.disponible === true && r.enlace === '' && r.ultimo_guardado === '', 'CDU: disponible, todavía sin enlace');
r = await get(CDU, 'SP_ENLACE_GUARDAR', 'tok-admin', { enlace: ENLACE });
ok(r.http === 405, 'CDU: el enlace no se guarda por GET');
for (const malo of ['http://contoso.sharepoint.com/x', 'https://ejemplo.com/x', 'https://contoso.sharepoint.com.ejemplo.com/x', 'javascript:alert(1)',
                    'https://usuario:clave@contoso.sharepoint.com/x', 'https://contoso.sharepoint.com/x y', 'contoso.sharepoint.com/x']) {
  r = await post(CDU, 'SP_ENLACE_GUARDAR', 'tok-admin', { enlace: malo });
  ok(r.status === 'error' && /SharePoint/.test(r.message || ''), 'CDU: no acepta «' + malo + '»');
}
r = await post(CDU, 'SP_ENLACE_GUARDAR', 'tok-punto1', { enlace: ENLACE });
ok(r.status === 'error', 'CDU: el guardia no lo cambia');
r = await get(CDU, 'SP_ENLACE', 'tok-punto1');
ok(r.status === 'error' && r.enlace === undefined, 'CDU: el guardia no lo ve');
r = await get(CDU, 'SP_ENLACE', 'tok-cliente');
ok(r.status === 'error' || r.http === 403, 'CDU: el cliente no lo ve');
r = await post(CDU, 'SP_ENLACE_GUARDAR', 'tok-admin', { enlace: '  ' + ENLACE + '  ' });
ok(r.status === 'success' && r.enlace === ENLACE && r.fecha && r.por, 'CDU: Administración guarda el enlace (sin espacios), con cuándo y quién');
r = await get(CDU, 'SP_ENLACE', 'tok-planta');
ok(r.status === 'success' && r.enlace === ENLACE, 'CDU: el administrador de la planta lo ve');
const ENLACE2 = 'https://contoso-my.sharepoint.com/:x:/g/personal/ana_contoso_com/EZyXwVuTsRq?e=Ab34Cd';
r = await post(CDU, 'SP_ENLACE_GUARDAR', 'tok-planta', { enlace: ENLACE2 });
ok(r.status === 'success' && r.enlace === ENLACE2, 'CDU: la planta pega otro enlace (también del OneDrive del cliente, «-my»)');
r = await get(CDU, 'SP_ENLACE', 'tok-admin', {}, { 'X-Vista-Previa': 'rol:PLANTA' });
ok(r.status === 'success' && r.enlace === ENLACE2, 'CDU: la vista previa del administrador de la planta lo ve');
r = await post(CDU, 'SP_ENLACE_GUARDAR', 'tok-admin', { enlace: ENLACE }, { 'X-Vista-Previa': 'rol:PLANTA' });
ok(r.http === 403 && sql('ca_prueba_cdu', "SELECT enlace FROM sp_enlace WHERE id=1") === ENLACE2, 'CDU: en la vista previa no se cambia');
// El enlace que se copia de la barra de direcciones (Doc.aspx…) pasa de 255 caracteres: se guarda completo
const LARGO = 'https://contoso.sharepoint.com/:x:/r/sites/Ingreso/_layouts/15/Doc.aspx?sourcedoc=%7B0A1B2C3D-4E5F-6A7B-8C9D-0E1F2A3B4C5D%7D&file=BASE_DE_DATOS_DE_PRUEBA.xlsx&action=default&mobileredirect=true&' + 'x='.padEnd(400, 'a');
r = await post(CDU, 'SP_ENLACE_GUARDAR', 'tok-admin', { enlace: LARGO });
ok(r.status === 'success' && r.enlace === LARGO, 'CDU: un enlace de ' + LARGO.length + ' caracteres se guarda completo');
r = await get(CDU, 'SP_ENLACE', 'tok-admin');
ok(r.enlace === LARGO, 'CDU: y se lee completo');
r = await post(CDU, 'SP_ENLACE_GUARDAR', 'tok-admin', { enlace: LARGO + 'b'.repeat(2000) });
ok(r.status === 'error' && /muy largo/.test(r.message || '') && r.http === 200, 'CDU: uno de más de 2000 caracteres se rechaza con un mensaje claro: ' + r.message);
r = await post(CDU, 'SP_ENLACE_GUARDAR', 'tok-admin', { enlace: '' });
ok(r.status === 'success' && r.enlace === '' && r.fecha === '', 'CDU: se puede quitar');
await post(CDU, 'SP_ENLACE_GUARDAR', 'tok-admin', { enlace: ENLACE });

// La fecha del Excel: la revisión la dice y avisa si el archivo es más viejo que el último que se cargó
excel(D + 'a.xlsx', '2026-12-05T16:00:00Z', GENTE);                      // 10:00 de la planta (UTC−6)
r = await cargar(CDU, D + 'a.xlsx', 'revisar');
ok(r.status === 'success' && r.excel_guardado === '2026-12-05 10:00:00' && !r.excel_mas_viejo, 'CDU: la revisión dice cuándo se guardó el Excel (hora de la planta)');
r = await cargar(CDU, D + 'a.xlsx', 'aplicar');
ok(r.status === 'success' && r.aplicado, 'CDU: se carga: ' + r.message);
ok(sql('ca_prueba_cdu', "SELECT valor FROM ca_ajustes WHERE clave='excel_guardado_cargado'") === '2026-12-05 10:00:00', 'CDU: queda anotada la fecha del Excel que se cargó');
r = await get(CDU, 'SP_ENLACE', 'tok-admin');
ok(r.ultimo_guardado === '2026-12-05 10:00:00', 'CDU: la tarjeta sabe cuándo se guardó la última base que se cargó');
excel(D + 'viejo.xlsx', '2026-12-01T16:00:00Z', [...GENTE, ['AVBA-0003', 'NORMA ISELA TREVIÑO GARZA', 'MONTAJES DEL GOLFO', 'AYUDANTE']]);
r = await cargar(CDU, D + 'viejo.xlsx', 'revisar');
ok(r.status === 'success' && r.excel_guardado === '2026-12-01 10:00:00' && r.excel_mas_viejo === '2026-12-05 10:00:00',
   'CDU: un Excel guardado antes que el último que se cargó se avisa (excel_mas_viejo)');
excel(D + 'nuevo.xlsx', '2026-12-07T16:00:00Z', [...GENTE, ['AVBA-0003', 'NORMA ISELA TREVIÑO GARZA', 'MONTAJES DEL GOLFO', 'AYUDANTE']]);
r = await cargar(CDU, D + 'nuevo.xlsx', 'revisar');
ok(r.status === 'success' && r.excel_guardado === '2026-12-07 10:00:00' && !r.excel_mas_viejo, 'CDU: uno más nuevo no se avisa');
excel(D + 'sin_fecha.xlsx', '', GENTE);
r = await cargar(CDU, D + 'sin_fecha.xlsx', 'revisar');
ok(r.status === 'success' && r.excel_guardado === null && !r.excel_mas_viejo, 'CDU: un Excel sin su fecha (docProps/core.xml) no se avisa');
fs.writeFileSync(D + 'base.csv', 'CARNET,NOMBRE COMPLETO,EMPRESA,FECHA DE INDUCCION\nAVBA-0001,RAMIRO ESTEBAN VILLARREAL DUARTE,MONTAJES DEL GOLFO,\n');
r = await cargar(CDU, D + 'base.csv', 'revisar', 'base.csv');
ok(r.status === 'success' && r.excel_guardado === null, 'CDU: un .csv no trae fecha');

// Una fecha en el futuro (el reloj de esa computadora estaba mal) no cuenta
excel(D + 'futuro.xlsx', '2031-01-01T00:00:00Z', GENTE);
r = await cargar(CDU, D + 'futuro.xlsx', 'revisar');
ok(r.status === 'success' && r.excel_guardado === null && !r.excel_mas_viejo, 'CDU: un Excel con la fecha en el futuro no trae fecha (no avisa)');
r = await cargar(CDU, D + 'futuro.xlsx', 'aplicar');
ok(r.status === 'success' && sql('ca_prueba_cdu', "SELECT valor FROM ca_ajustes WHERE clave='excel_guardado_cargado'") === '2026-12-05 10:00:00', 'CDU: y al cargarlo no se anota');
// Una lista que no es la base de ingreso (sin requisitos) no cuenta como «la base»
excel(D + 'lista.xlsx', '2026-11-01T16:00:00Z', GENTE, { lista: true });
r = await cargar(CDU, D + 'lista.xlsx', 'revisar');
ok(r.status === 'success' && !('excel_guardado' in r) && !r.excel_mas_viejo, 'CDU: una lista sin requisitos no dice la fecha ni avisa');
r = await cargar(CDU, D + 'lista.xlsx', 'aplicar');
ok(r.status === 'success' && sql('ca_prueba_cdu', "SELECT valor FROM ca_ajustes WHERE clave='excel_guardado_cargado'") === '2026-12-05 10:00:00', 'CDU: y al cargarla no cambia la fecha de la última base');
// docProps/core.xml que no se puede abrir: el libro se lee igual (también en ATC), sin la fecha
excel(D + 'bz.xlsx', '2026-12-05T16:00:00Z', GENTE, { bzip2: true });
r = await cargar(CDU, D + 'bz.xlsx', 'revisar');
ok(r.status === 'success' && r.excel_guardado === null && r.renglones === 2, 'CDU: con la fecha ilegible, el Excel se lee igual (sin fecha): ' + r.renglones + ' renglones');
excel(D + 'atc_bz.xlsx', '2026-12-05T16:00:00Z', [['00001', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO', 'SOLDADOR']], { bzip2: true });
r = await cargar(ATC, D + 'atc_bz.xlsx', 'revisar');
ok(r.status === 'success' && r.renglones === 1, 'ATC: también se lee igual: ' + (r.renglones || r.message));

// La copia automática de Drive no carga sola un archivo más viejo que el último que se cargó
r = await post(CDU, 'DRIVE_CLAVE', 'tok-admin', {});
const clave = r.clave;
const mandar = async (archivo) => {
  const fd = new FormData();
  fd.append('action', 'DRIVE_COPIA'); fd.append('clave', clave); fd.append('nombre', 'BASE.xlsx');
  fd.append('archivo', new Blob([fs.readFileSync(archivo)]), 'BASE.xlsx');
  return (await fetch(CDU, { method: 'POST', body: fd })).json();
};
r = await mandar(D + 'viejo.xlsx');
ok(r.status === 'success' && r.resultado === 'retenida' && /más viejo/.test(r.message || ''), 'CDU: la copia de Drive retiene un archivo más viejo: ' + r.message);
ok(sql('ca_prueba_cdu', "SELECT COUNT(*) FROM personal WHERE clave='3'") === '0', 'CDU: y no carga a nadie de él');
r = await mandar(D + 'nuevo.xlsx');
ok(r.status === 'success' && r.resultado === 'cargada', 'CDU: uno más nuevo sí se carga solo: ' + r.message);
ok(sql('ca_prueba_cdu', "SELECT valor FROM ca_ajustes WHERE clave='excel_guardado_cargado'") === '2026-12-07 10:00:00', 'CDU: y queda anotada su fecha');
// Cargar uno más viejo a propósito (aceptando el aviso) no baja la fecha: el siguiente viejo se sigue avisando
r = await cargar(CDU, D + 'viejo.xlsx', 'aplicar');
ok(r.status === 'success' && sql('ca_prueba_cdu', "SELECT valor FROM ca_ajustes WHERE clave='excel_guardado_cargado'") === '2026-12-07 10:00:00', 'CDU: cargar uno más viejo no baja la fecha anotada');

console.log(fallas ? `\n${fallas} FALLAS` : '\nTodo bien');
process.exit(fallas ? 1 : 0);
