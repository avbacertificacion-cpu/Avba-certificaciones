// CDU: el carnet de ingreso (regla tarjeta.qr.carnet de api/plantas/cdu.json: «AVBA-0001»). El Excel de ingreso del cliente
// (personal de GE y sus contratistas): encabezados agrupados arriba y los títulos en el renglón 5, la columna CARNET con
// «AVBA-0001» (los siguientes, con fórmula, como en el del cliente) y renglones con el carnet ya numerado pero todavía sin
// persona. El ID es el número del carnet (AVBA-0001 = ID 00001); el QR y la etiqueta que imprime el sistema llevan «AVBA-0001».
// Contra las dos plantas en el mismo dominio (tests/referencia/plantas.sh). Personas, NSS y fechas inventados.
import { execSync } from 'child_process';
import fs from 'fs';
const B = 'http://localhost:8796/';
const ATC = B + 'controlaccesos/', CDU = B + 'controlaccesos-cdu/';
const D = '/tmp/ca_carnet_prueba/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = (base, q) => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const post = async (raiz, accion, payload, tok = 'tok-admin') => (await fetch(raiz + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload })
})).json();
const get = async (raiz, accion, q = {}, tok = 'tok-admin') => (await fetch(raiz + 'api/index.php?action=' + accion + Object.entries(q).map(([k, v]) => '&' + k + '=' + encodeURIComponent(v)).join(''), {
  headers: { Authorization: 'Bearer ' + tok } })).json();
const cargar = async (raiz, archivo, modo) => {
  const fd = new FormData();
  fd.append('action', 'PADRON_IMPORTAR'); fd.append('modo', modo);
  fd.append('archivo', new Blob([fs.readFileSync(archivo)]), 'BASE_DE_INGRESO.xlsx');
  return (await fetch(raiz + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer tok-admin' }, body: fd })).json();
};

// El Excel como el del cliente: la columna del carnet con fórmula guarda su resultado como texto (t="str")
fs.mkdirSync(D, { recursive: true });
execSync(`python3 - "${D}ingreso.xlsx" <<'EOF'
import sys, re, zipfile, shutil, datetime, openpyxl
ruta = sys.argv[1]
wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'GE Y SUS CONTRATISTAS'
ws['A3'] = 'DATOS GENERALES'; ws.merge_cells('A3:H4')
ws['I3'] = 'SALUD (EXAMENES MEDICOS)'; ws.merge_cells('I3:J4')
ws['K3'] = 'INDUCCION INGRESO'; ws.merge_cells('K3:M4')
ws.append([])
titulos = ['CARNET', 'N° IMSS', 'SUA OCTUBRE  2026', 'NOMBRE COMPLETO', 'PUESTO', 'N° TELEFONO (Supervisor o Supervisor HSE', 'EMPRESA', 'Tipo de Trabajo',
           'CERTIFICADO APROBADO', 'Antidoping', 'FECHA INDUCCION ', 'CALIFICACIÓN INDUCCIÓN', 'VIGENCIA DE\\n INDUCCION']
for i, t in enumerate(titulos): ws.cell(5, i + 1, t)
f = datetime.datetime
ws.append(['AVBA-0001', '12-34-56-7890-1', 'OK', 'RAMIRO ESTEBAN VILLARREAL DUARTE ', None, None, 'GE VERNOVA ', 'INSPECCION C U11', f(2026, 9, 1), 'VENCIDO ', f(2026, 12, 1), 'APROBADO', f(2027, 5, 31)])
# (con los caracteres invisibles que trae un nombre copiado y pegado: U+2060 al principio, un espacio de no separación y U+200B)
ws.append(['AVBA-0002', '12345678902', 'ALTA 02-12-26', '\\u2060LUCIA\\u00a0FERNANDA OCHOA MIRELES', None, None, 'GE-ATENSA\\u200b', 'INSPECCION C U11', f(2026, 11, 3), f(2026, 11, 3)])
ws.append(['=LEFT(A7,5)&TEXT(RIGHT(A7,4)+1,"0000")', None, 'OK', 'JUAN CARLOS PEREZ LOPEZ', None, None, 'GE-OLAGUE', 'INSPECCION C U11'])
for r in range(9, 13): ws.cell(r, 1, '=LEFT(A%d,5)&TEXT(RIGHT(A%d,4)+1,"0000")' % (r - 1, r - 1))
wb.save(ruta)
# El resultado de cada fórmula, como lo guarda Excel: <c r="A8" t="str"><f>…</f><v>AVBA-0003</v></c>
tmp = ruta + '.tmp'; shutil.copy(ruta, tmp)
with zipfile.ZipFile(tmp) as zi, zipfile.ZipFile(ruta, 'w', zipfile.ZIP_DEFLATED) as zo:
    for it in zi.infolist():
        datos = zi.read(it.filename)
        if it.filename == 'xl/worksheets/sheet1.xml':
            x = datos.decode('utf-8')
            def poner(m):
                n = int(m.group(1)) - 5
                return '<c r="A%s" t="str"><f>%s</f><v>AVBA-%04d</v></c>' % (m.group(1), m.group(2), n)
            x = re.sub(r'<c r="A(\\d+)"[^>]*><f>(.*?)</f>(?:<v\\s*/>|<v></v>)?</c>', poner, x)
            datos = x.encode('utf-8')
        zo.writestr(it, datos)
EOF`);

try {
  // ── Revisar en CDU: el CARNET es el ID; los carnets sin persona no son un error ──
  let r = await cargar(CDU, D + 'ingreso.xlsx', 'revisar');
  ok(r.status === 'success' && r.renglon_titulos === 5, 'encuentra los títulos en el renglón 5, debajo de los encabezados agrupados (' + (r.message || r.renglon_titulos) + ')');
  ok(r.mapa && r.mapa.id === 0 && r.mapa.nombre === 3 && r.mapa.cargo === 4 && r.mapa.empresa === 6,
     'reconoce CARNET como la columna del ID (no el N° IMSS ni el teléfono), NOMBRE COMPLETO, PUESTO y EMPRESA');
  ok(r.renglones === 3 && r.cuenta.nuevos === 3 && !r.asignados, '3 personas nuevas con su número de carnet: el sistema no les pone otro ID');
  ok(r.solo_id === 4 && r.total_problemas === 0, 'los 4 carnets ya numerados sin persona no se cargan y no son «renglones con problema»');
  ok(r.muestra.map(x => x.codigo + ' ' + x.nombre).join(' / ') === '00001 RAMIRO ESTEBAN VILLARREAL DUARTE / 00002 LUCIA FERNANDA OCHOA MIRELES / 00003 JUAN CARLOS PEREZ LOPEZ',
     '«AVBA-0001» es el ID 00001 (también el que viene de una fórmula: AVBA-0003 → 00003): ' + r.muestra.map(x => x.codigo).join(', '));
  ok(JSON.stringify(r).indexOf('12-34-56-7890-1') < 0 && JSON.stringify(r).indexOf('12345678902') < 0, 'el N° IMSS no sale en la respuesta');

  // ── Cargar ──
  r = await cargar(CDU, D + 'ingreso.xlsx', 'aplicar');
  ok(r.status === 'success' && r.aplicado, 'se carga: ' + r.message);
  ok(sql('ca_prueba_cdu', "SELECT GROUP_CONCAT(CONCAT_WS('|', codigo, nombre, empresa) ORDER BY CAST(clave AS UNSIGNED) SEPARATOR ' / ') FROM personal") ===
     '00001|RAMIRO ESTEBAN VILLARREAL DUARTE|GE VERNOVA / 00002|LUCIA FERNANDA OCHOA MIRELES|GE-ATENSA / 00003|JUAN CARLOS PEREZ LOPEZ|GE-OLAGUE',
     'la base de CDU: cada quien con el número de su carnet y su empresa');
  ok(sql('ca_prueba_cdu', "SELECT COUNT(*) FROM personal WHERE HEX(CONCAT(nombre, empresa)) LIKE '%E281A0%' OR HEX(CONCAT(nombre, empresa)) LIKE '%E2808B%' OR HEX(CONCAT(nombre, empresa)) LIKE '%C2A0%'") === '0',
     'los caracteres invisibles del Excel (U+2060, U+200B) y el espacio de no separación no llegan a la base (el nombre queda limpio)');
  ok(sql('ca_prueba_cdu', "SELECT COUNT(*) FROM personal WHERE CONCAT_WS(' ', codigo, nombre, empresa, cargo) LIKE '%7890%' OR CONCAT_WS(' ', codigo, nombre, empresa, cargo) LIKE '%12345678902%'") === '0',
     'el N° IMSS no se guarda');

  // ── Agregar a mano: con el número del carnet escrito como va impreso, o sin ID ──
  r = await post(CDU, 'PADRON_GUARDAR', { codigo: 'AVBA-0007', nombre: 'NORMA ISELA TREVIÑO GARZA', empresa: 'GE-AURIGA' });
  ok(r.status === 'success' && r.codigo === '00007', 'escrito «AVBA-0007», queda con el ID 00007 (' + (r.message || '') + ')');
  r = await post(CDU, 'PADRON_GUARDAR', { codigo: '', nombre: 'HECTOR IVAN SALAS RUIZ', empresa: 'GE VERNOVA' });
  ok(r.status === 'success' && r.codigo === '10001', 'sin ID, el sistema le pone el siguiente de los suyos (10001): nunca choca con un carnet');
  r = await get(CDU, 'PADRON_LISTAR', { q: 'AVBA-0007', limite: 5 });
  const lista = r.personas || r.lista || [];
  ok(r.status === 'success' && lista.length >= 1 && lista[0].codigo === '00007', 'buscar «AVBA-0007» en Personal encuentra el ID 00007');

  // ── Imprimir QR: el QR y la etiqueta llevan el número como va en el carnet ──
  r = await get(CDU, 'QR_ETIQUETAS', { quien: 'ids', ids: 'AVBA-0001, 7, 10001' });
  ok(r.status === 'success' && r.etiquetas.map(e => e.texto).join(',') === 'AVBA-0001,AVBA-0007,10001',
     'el QR trae «AVBA-0001» (como el carnet); un ID de los que pone el sistema va tal cual (10001): ' + (r.etiquetas || []).map(e => e.texto).join(','));
  ok(r.etiquetas.map(e => e.titulo).join(',') === 'AVBA-0001,AVBA-0007,ID 10001' && r.etiquetas.every(e => e.n === 21),
     'la etiqueta dice «AVBA-0001» y cada QR sigue siendo el más chico (21×21)');

  // ── La caseta: el QR del carnet llega como el ID 00001 (lo lee js/lector-qr.js con qr.patron); se registra con el nombre de la base ──
  const reglas = await get(CDU, 'ACCESOS_TARJETA_REGLAS', {}, 'tok-punto1');
  const re = new RegExp(reglas.reglas ? reglas.reglas.qr.patron : reglas.qr.patron, 'i');
  const carnetRegla = (reglas.reglas || reglas).qr.carnet;
  ok(re.exec('AVBA-0001') && re.exec('AVBA-0001')[1] === '0001' && re.exec('10001')[1] === '10001' && !re.exec('CDU-0100') && !re.exec('ATC-0100'),
     'la regla del QR de CDU toma el número de «AVBA-0001» y de «10001», y no el de una credencial temporal');
  ok(carnetRegla && carnetRegla.prefijo === 'AVBA' && carnetRegla.digitos === 4, 'la caseta recibe la regla del carnet (para «Escribir ID»)');
  const hace1min = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date(Date.now() - 60000));
  r = await post(CDU, 'ACCESO_REGISTRAR', { uid: 'carnet-0001-e', tipo: 'entrada', codigo: '00001', lugar: 'ACCESO', capturado: hace1min, origen: 'tarjeta' }, 'tok-punto1');
  ok(r.status === 'success' && sql('ca_prueba_cdu', "SELECT CONCAT(codigo, '|', nombre) FROM accesos_registros WHERE uid='carnet-0001-e'") === '00001|RAMIRO ESTEBAN VILLARREAL DUARTE',
     'la entrada del carnet AVBA-0001 queda con el ID 00001 y el nombre de la base');

  // ── Quien ya está en la base con un ID que puso el SISTEMA (10001: se cargó cuando no tenía carnet, p. ej. decía «NO») y
  //    ahora trae su carnet: se le CAMBIA el ID por el de su carnet, con sus permisos, su fotografía y su veto (pedido del
  //    usuario: «escaneo los qr y me dicen que no están en la base»). Quien ya tiene un carnet y viene con otro no se carga
  //    otra vez: quedaría dos veces ──
  r = await post(CDU, 'PERMISO_AGREGAR', { codigo: '10001', tipos: ['HERRAMIENTA'], detalle: 'Pulidora angular' });
  ok(r.status === 'success', 'HECTOR (10001) tiene un permiso (' + (r.message || '') + ')');
  r = await post(CDU, 'VETO_AGREGAR', { codigo: '10001', motivo: 'Prueba: veto de una persona inventada' });
  ok(r.status === 'success', '…y un veto (' + (r.message || '') + ')');
  r = await (async () => {
    const jpg = Buffer.from(execSync(`php -r '$i=imagecreatetruecolor(240,320); imagefill($i,0,0,imagecolorallocate($i,90,120,160)); ob_start(); imagejpeg($i,null,85); echo base64_encode(ob_get_clean());'`).toString(), 'base64');
    const fd = new FormData();
    fd.append('action', 'PERSONA_FOTO'); fd.append('uid', 'carnet-foto-10001'); fd.append('codigo', '10001');
    fd.append('foto', new Blob([jpg], { type: 'image/jpeg' }), 'foto.jpg');
    return (await fetch(CDU + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer tok-punto1' }, body: fd })).json();
  })();
  ok(r.status === 'success' && sql('ca_prueba_cdu', "SELECT COUNT(*) FROM personal_fotos WHERE clave='10001' AND vigente=1") === '1', '…y su fotografía (' + (r.message || '') + ')');
  // Lo que ya sabe la tableta (su consulta de cada minuto): la foto y el veto de HECTOR con el 10001
  const tab = await get(CDU, 'ACCESOS_ALERTAS_16H', { fotos_v: '', vetos_v: '' }, 'tok-punto1');
  ok((tab.fotos || []).some(x => x[0] === '10001') && (tab.vetos || []).some(v => v.codigo === '10001'), 'la tableta ya tiene su foto y su veto con el 10001');
  execSync(`python3 - "${D}ingreso2.xlsx" <<'EOF'
import sys, openpyxl
wb = openpyxl.Workbook(); ws = wb.active
ws.append(['CARNET', 'NOMBRE COMPLETO', 'PUESTO', 'EMPRESA'])
ws.append(['AVBA-0008', 'HECTOR IVAN SALAS RUIZ', 'AYUDANTE', 'GE VERNOVA'])
ws.append(['AVBA-0009', 'PAOLA ANDREA RIOS MENDEZ', 'SOLDADORA', 'GE-OLAGUE'])
ws.append(['AVBA-0001', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'INSPECTOR', 'GE VERNOVA'])
ws.append(['AVBA-0010', 'NORMA ISELA TREVIÑO GARZA', 'SUPERVISORA', 'GE-AURIGA'])
wb.save(sys.argv[1])
EOF`);
  r = await cargar(CDU, D + 'ingreso2.xlsx', 'revisar');
  const cid = r.cambios_id || [];
  ok(r.status === 'success' && r.ids_cambian === 1 && cid.length === 1 && cid[0].nombre === 'HECTOR IVAN SALAS RUIZ' && cid[0].antes === '10001' && cid[0].ahora === 'AVBA-0008' && cid[0].renglon === 2,
     'HECTOR (en la base con el 10001 que puso el sistema) trae su carnet AVBA-0008: la revisión dice que se le cambia el ID: ' + JSON.stringify(cid));
  const dobles = (r.problemas || []).filter(x => /Ya está en la base con el ID 00007/.test(x.motivo));
  ok(dobles.length === 1 && /00010 · NORMA ISELA/.test(dobles[0].texto) && r.total_problemas === 1,
     'NORMA ya tiene su carnet (00007) y viene con otro (AVBA-0010): no se carga, quedaría dos veces (' + ((dobles[0] || {}).motivo || '') + ')');
  ok(r.cuenta.nuevos === 1 && r.cuenta.cambian === 2 && (r.cambios || []).some(x => x.codigo === '00008' && /ID: 10001 → 00008/.test(x.que)),
     'la nueva (0009) entra; HECTOR (su ID) y RAMIRO (su puesto) cambian: ' + JSON.stringify(r.cuenta));
  r = await cargar(CDU, D + 'ingreso2.xlsx', 'aplicar');
  ok(r.status === 'success' && r.aplicados.ids_cambiados === 1 && /1 persona cambió el ID que le había puesto el sistema por el de su carnet/.test(r.message),
     'al cargar: ' + r.message);
  ok(sql('ca_prueba_cdu', "SELECT GROUP_CONCAT(CONCAT_WS('|', clave, codigo, cargo)) FROM personal WHERE nombre='HECTOR IVAN SALAS RUIZ'") === '8|00008|AYUDANTE' &&
     sql('ca_prueba_cdu', "SELECT COUNT(*) FROM personal WHERE clave='10001'") === '0' &&
     sql('ca_prueba_cdu', "SELECT codigo FROM personal WHERE nombre='PAOLA ANDREA RIOS MENDEZ'") === '00009' &&
     sql('ca_prueba_cdu', "SELECT COUNT(*) FROM personal WHERE nombre='NORMA ISELA TREVIÑO GARZA'") === '1',
     '…HECTOR queda una sola vez, con el 00008 de su carnet (el 10001 ya no existe); PAOLA con el 00009 y NORMA sigue una sola vez');
  ok(sql('ca_prueba_cdu', "SELECT CONCAT_WS('|', (SELECT COUNT(*) FROM personal_permisos WHERE clave='8' AND activo=1), (SELECT COUNT(*) FROM personal_permisos WHERE clave='10001'), " +
         "(SELECT COUNT(*) FROM personal_vetos WHERE clave='8' AND vigente=1), (SELECT CONCAT(COUNT(*), codigo) FROM personal_fotos WHERE clave='8' AND vigente=1))") === '1|0|1|100008',
     '…y lo suyo pasa a su carnet: su permiso, su veto y su fotografía');
  const fotoIds = (tab.fotos || []).map(x => x[1]);
  r = await get(CDU, 'ACCESOS_ALERTAS_16H', { fotos_v: tab.fotos_v, fotos_desde: Math.max(...fotoIds), vetos_v: tab.vetos_v }, 'tok-punto1');
  ok(!r.fotos_sin_cambios && !r.vetos_sin_cambios && (r.fotos || r.fotos_nuevas || []).some(x => x[0] === '8') && !(r.fotos || []).some(x => x[0] === '10001') &&
     (r.vetos || []).some(v => v.codigo === '00008') && !(r.vetos || []).some(v => v.codigo === '10001'),
     '…y la tableta se entera en su consulta de cada minuto: su foto y su veto ya van con el 00008 (no vuelve a pedir la foto)');
  r = await post(CDU, 'ACCESO_REGISTRAR', { uid: 'carnet-0008-s', tipo: 'salida', codigo: '00008', lugar: 'ACCESO', capturado: hace1min, origen: 'tarjeta' }, 'tok-punto1');
  ok(r.status === 'success' && sql('ca_prueba_cdu', "SELECT CONCAT(codigo, '|', nombre) FROM accesos_registros WHERE uid='carnet-0008-s'") === '00008|HECTOR IVAN SALAS RUIZ',
     'el QR de su carnet (AVBA-0008) ya se reconoce en la caseta: su salida queda con su nombre de la base');
  r = await post(CDU, 'VETO_QUITAR', { id: +sql('ca_prueba_cdu', "SELECT id FROM personal_vetos WHERE clave='8' AND vigente=1"), motivo: 'Fin de la prueba' });
  ok(r.status === 'success' && /HECTOR IVAN SALAS RUIZ/.test(r.message), 'el veto se quita desde su carnet, como cualquier otro (' + r.message + ')');

  // ── Un Excel de varias hojas, como el del cliente: «GE Y SUS CONTRATISTAS» (títulos en el renglón 5), «EMERSON» y «PARO»
  //    (títulos en el renglón 4, otras columnas), cada una con sus carnets; una hoja oculta y otra que no es del personal.
  //    En CDU se leen todas las del personal; cada renglón dice de qué hoja es ──
  execSync(`python3 - "${D}ingreso3.xlsx" <<'EOF'
import sys, datetime, openpyxl
wb = openpyxl.Workbook()
ge = wb.active; ge.title = 'GE Y SUS CONTRATISTAS'
ge['A3'] = 'DATOS GENERALES'
for i, t in enumerate(['CARNET', 'N° IMSS', 'NOMBRE COMPLETO', 'PUESTO', 'EMPRESA']): ge.cell(5, i + 1, t)
ge.append(['AVBA-0021', '12345678903', 'MARCO ANTONIO LUNA PEREZ', 'SOLDADOR', 'GE VERNOVA'])
ge.append(['AVBA-0022', '12345678904', 'OSCAR IVAN MEDINA ROJAS', 'AYUDANTE', 'GE-ATENSA'])
em = wb.create_sheet('EMERSON')
em['A2'] = 'EMERSON'
for i, t in enumerate(['CARNET', 'N° IMSS', 'NOMBRE COMPLETO', 'EMPRESA', 'FECHA INDUCCION ', 'CALIFICACIÓN INDUCCIÓN', 'VIGENCIA DE\\n INDUCCION']): em.cell(4, i + 1, t)
f = datetime.datetime
em.append(['AVBA-1001', '12345678905', 'DIANA LAURA SOTO VEGA', 'EMERSON CONTRATISTA', f(2026, 11, 20), 'APROBADO', f(2027, 5, 20)])
em.append(['AVBA-0022', '12345678906', 'JULIO CESAR NAVA TORRES', 'EMERSON CONTRATISTA'])
em.append(['AVBA-1003'])
pa = wb.create_sheet('PARO')
for i, t in enumerate(['CARNET', 'N° IMSS', 'NOMBRE COMPLETO', 'EMPRESA']): pa.cell(4, i + 1, t)
pa.append(['AVBA-4001', '12345678907', 'ERIKA PAOLA RUIZ CANO', 'MONTAJES DEL BAJIO'])
pa.append(['NO', '12345678908', 'SAMUEL ALEJANDRO PINEDA LARA', 'SERVICIOS INDUSTRIALES DEL NORTE'])
pa.append(['NO', '', 'MARCO ANTONIO LUNA PEREZ', 'GE VERNOVA'])
ol = wb.create_sheet('LISTA'); ol.sheet_state = 'hidden'
for i, t in enumerate(['CARNET', 'NOMBRE COMPLETO']): ol.cell(1, i + 1, t)
ol.append(['AVBA-0900', 'NO DEBE CARGARSE OCULTA'])
re = wb.create_sheet('RESUMEN'); re.append(['EMPRESA', 'TOTAL']); re.append(['GE VERNOVA', 2])
wb.save(sys.argv[1])
EOF`);
  r = await cargar(CDU, D + 'ingreso3.xlsx', 'revisar');
  const leidas = (r.hojas || []).filter(x => x.leida), noLeidas = (r.hojas || []).filter(x => !x.leida);
  ok(r.status === 'success' && leidas.map(x => x.nombre + ':' + x.personas + ':' + x.renglon_titulos).join(' | ') === 'GE Y SUS CONTRATISTAS:2:5 | EMERSON:2:4 | PARO:3:4',
     'CDU lee las tres hojas del personal, cada una con sus títulos: ' + JSON.stringify(leidas));
  ok(noLeidas.map(x => x.nombre + ': ' + x.motivo).join(' | ') === 'LISTA: Está oculta | RESUMEN: No tiene las columnas del carnet (o ID) y del nombre',
     '…y dice cuáles no y por qué (la oculta y la que no es del personal): ' + JSON.stringify(noLeidas));
  const choque = (r.problemas || []).filter(x => /ID 00022 repetido con otra persona/.test(x.motivo));
  ok(choque.length === 2 && choque.some(x => x.hoja === 'GE Y SUS CONTRATISTAS' && x.renglon === 7 && /«EMERSON» 6/.test(x.motivo)) &&
     choque.some(x => x.hoja === 'EMERSON' && x.renglon === 6 && /«GE Y SUS CONTRATISTAS» 7/.test(x.motivo)),
     'el mismo carnet con dos personas en hojas distintas no se carga, y cada renglón dice su hoja: ' + JSON.stringify(choque));
  ok((r.muestra || []).some(x => x.codigo === '01001' && x.hoja === 'EMERSON' && x.renglon === 5) && (r.muestra || []).some(x => x.codigo === '04001' && x.hoja === 'PARO'),
     'los de EMERSON (AVBA-1001 → 01001) y PARO (AVBA-4001 → 04001) se cargan con el número de su carnet');
  ok(r.asignados === 1 && r.repetidos >= 1 && (r.muestra_asignados || []).length === 1 && r.muestra_asignados[0].hoja === 'PARO' && /SAMUEL/.test(r.muestra_asignados[0].nombre),
     'en PARO, quien dice «NO» en el carnet recibe un ID del sistema (' + r.asignado_desde + ') y quien ya viene con su carnet en otra hoja no se repite');
  ok(r.solo_id >= 1 && JSON.stringify(r).indexOf('NO DEBE CARGARSE') < 0 && JSON.stringify(r).indexOf('1234567890') < 0, 'los carnets sin persona no se cargan, la hoja oculta tampoco y el N° IMSS no sale');
  r = await cargar(CDU, D + 'ingreso3.xlsx', 'aplicar');
  ok(r.status === 'success' && sql('ca_prueba_cdu', "SELECT GROUP_CONCAT(codigo ORDER BY codigo) FROM personal WHERE codigo IN ('00021','00022','01001','04001')") === '00021,01001,04001' &&
     sql('ca_prueba_cdu', "SELECT COUNT(*) FROM personal WHERE nombre='SAMUEL ALEJANDRO PINEDA LARA' AND CAST(clave AS UNSIGNED) > 10000") === '1' &&
     sql('ca_prueba_cdu', "SELECT COUNT(*) FROM personal WHERE nombre='MARCO ANTONIO LUNA PEREZ'") === '1',
     'al cargar: entran los de las tres hojas (00021, 01001, 04001 y el de «NO» con ID del sistema), sin repetir a nadie: ' + r.message);
  ok(sql('ca_prueba_cdu', "SELECT COUNT(*) FROM personal_requisitos WHERE clave='1001'") === '1', '…y los requisitos de ingreso de la hoja EMERSON (su inducción) también');

  // ── El Excel TAL CUAL (pedido del usuario: «No puedo corregir el Excel tal cual es como me lo proporcionan, entonces debe de
  //    aceptar exactamente ese formato sin ningún cambio»). En el del cliente el primer renglón de la hoja dice «CARNET» en lugar de
  //    su número (la fórmula se rompió) y los demás siguen la cuenta: es el que le toca por su renglón. Un renglón de títulos
  //    repetido a media lista no es una persona ──
  execSync(`python3 - "${D}ingreso4.xlsx" "${D}ingreso5.xlsx" <<'EOF'
import sys, openpyxl
def hoja(ruta, filas):
    wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'GE Y SUS CONTRATISTAS'
    ws['A3'] = 'DATOS GENERALES'
    for i, t in enumerate(['CARNET', 'N° IMSS', 'NOMBRE COMPLETO', 'PUESTO', 'EMPRESA']): ws.cell(5, i + 1, t)
    for f in filas: ws.append(f)
    wb.save(ruta)
hoja(sys.argv[1], [['CARNET', '12345678931', 'GERARDO TADEO QUINTERO SALAS', 'SOLDADOR', 'MONTAJES DEL BAJIO'],
                   ['AVBA-0052', '12345678932', 'ROCIO ABIGAIL MEZA CORONA', 'AYUDANTE', 'MONTAJES DEL BAJIO'],
                   ['AVBA-0053'],
                   ['CARNET', None, 'NOMBRE COMPLETO', 'PUESTO', 'EMPRESA'],
                   ['AVBA-0055', '12345678935', 'ERNESTO JAVIER OCHOA LIMON', 'OPERADOR', 'GRUAS DEL NORTE']])
# Sin evidencia: el número de su renglón (61) ya lo trae otra persona de la hoja
hoja(sys.argv[2], [['CARNET', '12345678941', 'DAMIAN ALONSO ROBLES FIERRO', 'AYUDANTE', 'GRUAS DEL NORTE'],
                   ['AVBA-0062', '12345678942', 'KARLA PATRICIA NUNEZ VIDAL', 'SOLDADORA', 'GRUAS DEL NORTE'],
                   ['AVBA-0063'], ['AVBA-0064'],
                   ['AVBA-0061', '12345678945', 'IGNACIO RUBEN SALCEDO MORA', 'OPERADOR', 'GRUAS DEL NORTE']])
EOF`);
  r = await cargar(CDU, D + 'ingreso4.xlsx', 'revisar');
  const pr = r.carnet_por_renglon || [];
  ok(r.status === 'success' && pr.length === 1 && pr[0].renglon === 6 && pr[0].carnet === 'AVBA-0051' && pr[0].decia === 'CARNET' && /GERARDO/.test(pr[0].nombre),
     'el renglón 6 dice «CARNET»: por su renglón (el 7 es el AVBA-0052) es el AVBA-0051, y la revisión lo dice: ' + JSON.stringify(pr));
  ok(r.total_problemas === 0 && !r.asignados && r.renglones === 3 && r.solo_id === 1 && !(r.muestra || []).some(x => /NOMBRE COMPLETO/.test(x.nombre)),
     'sin renglones con problema ni IDs del sistema: 3 personas, un carnet sin persona y el renglón de títulos repetido no cuenta (' + JSON.stringify(r.cuenta) + ')');
  ok((r.muestra || []).map(x => x.codigo + ' ' + x.nombre).join(' / ') === '00051 GERARDO TADEO QUINTERO SALAS / 00052 ROCIO ABIGAIL MEZA CORONA / 00055 ERNESTO JAVIER OCHOA LIMON',
     'así se guardan: 00051, 00052 y 00055');
  r = await cargar(CDU, D + 'ingreso4.xlsx', 'aplicar');
  ok(r.status === 'success' && sql('ca_prueba_cdu', "SELECT CONCAT_WS('|', codigo, nombre) FROM personal WHERE codigo='00051'") === '00051|GERARDO TADEO QUINTERO SALAS' &&
     sql('ca_prueba_cdu', "SELECT COUNT(*) FROM personal WHERE nombre LIKE 'NOMBRE COMPLETO%'") === '0' && (r.carnet_por_renglon || []).length === 1,
     'al cargar: GERARDO queda con el 00051 (su carnet impreso le sirve) y el renglón de títulos repetido no se carga como persona');
  r = await cargar(CDU, D + 'ingreso5.xlsx', 'revisar');
  ok(r.status === 'success' && !r.carnet_por_renglon && r.asignados === 1 && /DAMIAN/.test(((r.muestra_asignados || [])[0] || {}).nombre || ''),
     'sólo con evidencia: si el número de su renglón ya lo trae otra persona, no se adivina (recibe un ID del sistema, como siempre)');
  // El renglón que dice «CARNET» es el AVBA-0001 (lo confirman los 3 de abajo: así lo pide carnetsPorRenglon), pero en la base el
  // 00001 ya es de otra persona (con IDs fijos no se carga): la revisión no debe decir «así se carga»
  execSync(`python3 - "${D}ingreso9.xlsx" <<'EOF'
import sys, openpyxl
wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'GE Y SUS CONTRATISTAS'
ws['A3'] = 'DATOS GENERALES'
for i, t in enumerate(['CARNET', 'N° IMSS', 'NOMBRE COMPLETO', 'PUESTO', 'EMPRESA']): ws.cell(5, i + 1, t)
ws.append(['CARNET', '12345678951', 'BEATRIZ ADRIANA FLORES CANTU', 'AYUDANTE', 'GE VERNOVA'])
ws.append(['AVBA-0002', '12345678952', 'LUCIA FERNANDA OCHOA MIRELES', 'AYUDANTE', 'GE-ATENSA'])
ws.append(['AVBA-0003', '12345678953', 'JUAN CARLOS PEREZ LOPEZ', 'AYUDANTE', 'GE-OLAGUE'])
ws.append(['AVBA-0004', '12345678954', 'ESTEBAN RAUL CASTRO PENA', 'AYUDANTE', 'GE-OLAGUE'])
wb.save(sys.argv[1])
EOF`);
  r = await cargar(CDU, D + 'ingreso9.xlsx', 'revisar');
  const pr9 = r.carnet_por_renglon || [];
  ok(r.status === 'success' && pr9.length === 1 && pr9[0].carnet === 'AVBA-0001' && pr9[0].no_se_carga === true && r.ids_otra_persona === 1,
     'el renglón «CARNET» (AVBA-0001) cuyo número ya es de otra persona: la revisión lo marca «no se carga» (no dice «así se carga»): ' + JSON.stringify(pr9));

  // ── Un ID nunca cambia de persona (regla ids.fijos de CDU: su carnet ya está impreso). Pedido del usuario, ya con los carnets
  //    impresos: «Lo ya impreso es lo que me has generado en PDF, eso es un hecho». Un renglón con un ID de la base y el nombre
  //    de OTRA persona no se carga; las correcciones del nombre sí (acentos, el orden, un apellido que faltaba, un error de dedo) ──
  execSync(`python3 - "${D}ingreso6.xlsx" "${D}ingreso7.xlsx" <<'EOF'
import sys, openpyxl
def hoja(ruta, filas):
    wb = openpyxl.Workbook(); ws = wb.active
    ws.append(['CARNET', 'NOMBRE COMPLETO', 'PUESTO', 'EMPRESA'])
    for f in filas: ws.append(f)
    wb.save(ruta)
hoja(sys.argv[1], [['AVBA-0021', 'BEATRIZ ADRIANA FLORES CANTU', 'AYUDANTE', 'GE VERNOVA'],             # otra persona
                   ['AVBA-4001', 'JORGE ALBERTO RUIZ CANO', 'SOLDADOR', 'MONTAJES DEL BAJIO'],          # otra persona (mismos apellidos)
                   ['AVBA-0052', 'ROCÍO ABIGAIL MEZA CORONA DE LEÓN', 'AYUDANTE', 'MONTAJES DEL BAJIO'],# acentos y un apellido más
                   ['AVBA-0055', 'ERNESTO JAVIER OCHOA LIMÓN', 'OPERADOR', 'GRUAS DEL NORTE'],          # sólo un acento
                   ['AVBA-0051', 'QUINTERO SALAS, GERARDO TADEO', 'SOLDADOR', 'MONTAJES DEL BAJIO'],     # otro orden
                   ['AVBA-1001', 'DIANA LAURA SOTO BEGA', 'INSPECTORA', 'EMERSON CONTRATISTA'],          # error de dedo
                   ['AVBA-0070', 'TOMAS EMILIO GARZA NIETO', 'OPERADOR', 'GRUAS DEL NORTE']])           # nueva
# La numeración recorrida (alguien ordenó la hoja o insertó un renglón): cada ID llega con el nombre del de al lado
hoja(sys.argv[2], [['AVBA-0001', 'LUCIA FERNANDA OCHOA MIRELES', 'AYUDANTE', 'GE-ATENSA'],
                   ['AVBA-0002', 'JUAN CARLOS PEREZ LOPEZ', 'AYUDANTE', 'GE-OLAGUE'],
                   ['AVBA-0003', 'NORMA ISELA TREVIÑO GARZA', 'AYUDANTE', 'GE-AURIGA']])
EOF`);
  r = await cargar(CDU, D + 'ingreso6.xlsx', 'revisar');
  const otra = (r.problemas || []).filter(x => /ya es de/.test(x.motivo));
  ok(r.status === 'success' && r.ids_otra_persona === 2 && otra.length === 2 &&
     otra.some(x => /El carnet AVBA-0021 ya es de MARCO ANTONIO LUNA PEREZ/.test(x.motivo) && /BEATRIZ/.test(x.texto)) &&
     otra.some(x => /El carnet AVBA-4001 ya es de ERIKA PAOLA RUIZ CANO/.test(x.motivo) && /JORGE/.test(x.texto)),
     'el carnet AVBA-0021 con BEATRIZ y el AVBA-4001 con JORGE (otra persona, aunque tenga los mismos apellidos) no se cargan: ' + JSON.stringify(otra.map(x => x.motivo)));
  ok(r.cuenta.cambian === 3 && r.cuenta.iguales === 1 && r.cuenta.nuevos === 1,
     'las correcciones del nombre sí: un apellido más (0052), otro orden (0051) y un error de dedo (1001); el que sólo cambia un acento (0055) queda igual (la base guarda los nombres sin acentos); y la nueva (0070): ' + JSON.stringify(r.cuenta));
  r = await cargar(CDU, D + 'ingreso6.xlsx', 'aplicar');
  ok(r.status === 'success' && sql('ca_prueba_cdu', "SELECT CONCAT_WS(' / ', (SELECT nombre FROM personal WHERE clave='21'), (SELECT nombre FROM personal WHERE clave='4001'))") ===
     'MARCO ANTONIO LUNA PEREZ / ERIKA PAOLA RUIZ CANO' && sql('ca_prueba_cdu', "SELECT COUNT(*) FROM personal WHERE nombre LIKE 'BEATRIZ%' OR nombre LIKE 'JORGE ALBERTO%'") === '0',
     'al cargar: el 0021 y el 4001 siguen siendo de quien eran, y BEATRIZ y JORGE no entran con un carnet ajeno (' + r.message + ')');
  ok(sql('ca_prueba_cdu', "SELECT nombre FROM personal WHERE clave='1001'") === 'DIANA LAURA SOTO BEGA' &&
     /CORONA DE LE/.test(sql('ca_prueba_cdu', "SELECT nombre FROM personal WHERE clave='52'")) && sql('ca_prueba_cdu', "SELECT codigo FROM personal WHERE nombre='TOMAS EMILIO GARZA NIETO'") === '00070',
     '…y las correcciones quedan guardadas (1001, 0052) y la nueva con su carnet (00070)');
  r = await cargar(CDU, D + 'ingreso7.xlsx', 'revisar');
  ok(r.status === 'success' && r.ids_otra_persona === 3 && r.cuenta.cambian === 0 && r.total_problemas === 3,
     'la numeración recorrida (cada ID con el nombre del de al lado): los 3 no se cargan y la revisión lo dice (' + r.ids_otra_persona + ')');
  // La copia automática de Drive (solo_seguro): lo de otra persona va a «para revisar» (la tarjeta lo enseña), no se carga
  r = await (async () => {
    const fd = new FormData();
    fd.append('action', 'PADRON_IMPORTAR'); fd.append('modo', 'aplicar'); fd.append('solo_seguro', '1');
    fd.append('archivo', new Blob([fs.readFileSync(D + 'ingreso7.xlsx')]), 'BASE_DE_INGRESO.xlsx');
    return (await fetch(CDU + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer tok-admin' }, body: fd })).json();
  })();
  ok(r.status === 'success' && (r.retenidos || []).filter(x => x.tipo === 'otra' && /ya es de/.test(x.motivo)).length === 3 &&
     sql('ca_prueba_cdu', "SELECT nombre FROM personal WHERE clave='1'") === 'RAMIRO ESTEBAN VILLARREAL DUARTE',
     'con la copia automática de Drive, los 3 quedan «para revisar» con su motivo y la base no cambia: ' + r.message);
  // El cambio del ID del sistema al carnet: la copia automática de Drive no lo hace sola (queda «para revisar»); «Revisar y
  // cargar» (o «Cargar Excel») sí. SAMUEL entró desde la hoja PARO con «NO» en el carnet (ID del sistema) y ya trae el AVBA-4002
  execSync(`python3 - "${D}ingreso8.xlsx" <<'EOF'
import sys, openpyxl
wb = openpyxl.Workbook(); ws = wb.active
ws.append(['CARNET', 'NOMBRE COMPLETO', 'PUESTO', 'EMPRESA'])
ws.append(['AVBA-4002', 'SAMUEL ALEJANDRO PINEDA LARA', 'AYUDANTE', 'SERVICIOS INDUSTRIALES DEL NORTE'])
wb.save(sys.argv[1])
EOF`);
  const samuelAntes = sql('ca_prueba_cdu', "SELECT codigo FROM personal WHERE nombre='SAMUEL ALEJANDRO PINEDA LARA'");
  r = await (async () => {
    const fd = new FormData();
    fd.append('action', 'PADRON_IMPORTAR'); fd.append('modo', 'aplicar'); fd.append('solo_seguro', '1');
    fd.append('archivo', new Blob([fs.readFileSync(D + 'ingreso8.xlsx')]), 'BASE_DE_INGRESO.xlsx');
    return (await fetch(CDU + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer tok-admin' }, body: fd })).json();
  })();
  const cambio = (r.retenidos || []).filter(x => x.tipo === 'cambio_id');
  ok(r.status === 'success' && +samuelAntes > 10000 && cambio.length === 1 && cambio[0].antes === samuelAntes &&
     new RegExp('Tenía el ID ' + samuelAntes + ' .*AVBA-4002').test(cambio[0].motivo) &&
     sql('ca_prueba_cdu', "SELECT codigo FROM personal WHERE nombre='SAMUEL ALEJANDRO PINEDA LARA'") === samuelAntes,
     'con la copia automática de Drive, el cambio de SAMUEL (' + samuelAntes + ' → AVBA-4002) queda «para revisar» y la base no cambia: ' + r.message);
  r = await cargar(CDU, D + 'ingreso8.xlsx', 'aplicar');
  ok(r.status === 'success' && r.aplicados.ids_cambiados === 1 && sql('ca_prueba_cdu', "SELECT CONCAT_WS('|', clave, codigo) FROM personal WHERE nombre='SAMUEL ALEJANDRO PINEDA LARA'") === '4002|04002',
     '…y al cargarla a mano, SAMUEL queda con el 04002 de su carnet: ' + r.message);

  // ── «Es la misma persona»: quien revisa aprueba en la carga el nombre corregido de un carnet ya impreso (pedido del usuario:
  //    «Son la misma persona solo corrigieron el nombre, no tengo manera de aprobarlo en la carga»). AVBA-0021 es de MARCO ANTONIO
  //    LUNA PEREZ y el Excel trae «MARCOS A. LUNA PEREZ»: no es una corrección de dedo, así que se detiene… salvo que se apruebe ──
  execSync(`python3 - "${D}ingreso9.xlsx" <<'EOF'
import sys, openpyxl
wb = openpyxl.Workbook(); ws = wb.active
ws.append(['CARNET', 'NOMBRE COMPLETO', 'PUESTO', 'EMPRESA'])
ws.append(['AVBA-0021', 'MARCOS A. LUNA PEREZ', 'SOLDADOR', 'GE VERNOVA'])
wb.save(sys.argv[1])
EOF`);
  const cargarCon = async (modo, extra) => {
    const fd = new FormData();
    fd.append('action', 'PADRON_IMPORTAR'); fd.append('modo', modo);
    for (const [k, v] of Object.entries(extra || {})) fd.append(k, v);
    fd.append('archivo', new Blob([fs.readFileSync(D + 'ingreso9.xlsx')]), 'BASE_DE_INGRESO.xlsx');
    return (await fetch(CDU + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer tok-admin' }, body: fd })).json();
  };
  r = await cargarCon('revisar');
  const det = (r.problemas || []).find(x => /AVBA-0021 ya es de MARCO ANTONIO LUNA PEREZ/.test(x.motivo));
  ok(r.status === 'success' && r.ids_otra_persona === 1 && det && det.misma && det.misma.c === '21' && det.misma.antes === 'MARCO ANTONIO LUNA PEREZ' &&
     det.misma.ahora === 'MARCOS A. LUNA PEREZ' && det.misma.carnet === 'AVBA-0021',
     'el renglón detenido trae lo que la revisión necesita para preguntar «¿es la misma persona?» (misma: clave, nombre de la base, nombre nuevo, carnet): ' + JSON.stringify(det && det.misma));
  const aprob = JSON.stringify([{ c: '21', antes: 'MARCO ANTONIO LUNA PEREZ', ahora: 'MARCOS A. LUNA PEREZ' }]);
  r = await cargarCon('revisar', { misma_persona: aprob });
  ok(r.status === 'success' && !r.ids_otra_persona && !r.total_problemas && r.cuenta.cambian === 1 && (r.misma_persona || []).length === 1 &&
     r.misma_persona[0].carnet === 'AVBA-0021' && r.misma_persona[0].antes === 'MARCO ANTONIO LUNA PEREZ' && r.misma_persona[0].ahora === 'MARCOS A. LUNA PEREZ' &&
     (r.cambios || []).some(x => /Nombre: MARCO ANTONIO LUNA PEREZ → MARCOS A\. LUNA PEREZ/.test(x.que)),
     'aprobado («es la misma persona»): la revisión ya no lo detiene, lo cuenta como cambio de nombre y lo dice en misma_persona');
  // Si entre la revisión y la carga cambió la base o el archivo (lo aprobado ya no es lo que hay), se vuelve a detener
  r = await cargarCon('aplicar', { misma_persona: JSON.stringify([{ c: '21', antes: 'OTRA PERSONA DISTINTA', ahora: 'MARCOS A. LUNA PEREZ' }]) });
  ok(r.status === 'error' && r.ids_otra_persona === 1 && sql('ca_prueba_cdu', "SELECT nombre FROM personal WHERE clave='21'") === 'MARCO ANTONIO LUNA PEREZ',
     'una aprobación que no corresponde a lo de ahora (otro nombre en la base) no vale: se detiene y la base no cambia');
  // La copia automática de Drive nunca lo aprueba sola (aunque llegara la aprobación)
  r = await cargarCon('aplicar', { solo_seguro: '1', misma_persona: aprob });
  ok(r.status === 'success' && (r.retenidos || []).some(x => x.tipo === 'otra' && x.codigo === '00021') && sql('ca_prueba_cdu', "SELECT nombre FROM personal WHERE clave='21'") === 'MARCO ANTONIO LUNA PEREZ',
     'la copia automática de Drive no lo aprueba sola: queda «para revisar» y la base no cambia');
  r = await cargarCon('aplicar', { misma_persona: aprob });
  ok(r.status === 'success' && sql('ca_prueba_cdu', "SELECT CONCAT_WS('|', clave, codigo, nombre) FROM personal WHERE clave='21'") === '21|00021|MARCOS A. LUNA PEREZ' &&
     /A 1 carnet se le corrigió el nombre \(la misma persona\)/.test(r.message),
     'al cargar con la aprobación: el carnet AVBA-0021 sigue siendo de la misma persona, con el nombre corregido: ' + r.message);

  // ── ATC no cambia: no tiene carnet de ingreso (su ID es el de la credencial del cliente) ──
  execSync(`python3 - "${D}atc1.xlsx" "${D}atc2.xlsx" <<'EOF'
import sys, openpyxl
for ruta, nombre in ((sys.argv[1], 'RAMIRO ESTEBAN VILLARREAL DUARTE'), (sys.argv[2], 'BEATRIZ ADRIANA FLORES CANTU')):
    wb = openpyxl.Workbook(); ws = wb.active
    ws.append(['ID', 'NOMBRE', 'EMPRESA']); ws.append(['00287', nombre, 'GE VERNOVA'])
    wb.save(ruta)
EOF`);
  r = await cargar(ATC, D + 'atc1.xlsx', 'aplicar');
  r = await cargar(ATC, D + 'atc2.xlsx', 'revisar');
  ok(r.status === 'success' && !r.ids_otra_persona && r.cuenta.cambian === 1 && !r.total_problemas,
     'en ATC, como siempre: el mismo ID con otro nombre es un cambio que se carga (allá el ID es de la credencial del cliente)');
  r = await cargar(ATC, D + 'ingreso4.xlsx', 'revisar');
  ok(r.status === 'success' && !r.carnet_por_renglon && (r.problemas || []).some(x => x.renglon === 6 && /no es un número/.test(x.motivo)),
     'en ATC, como siempre: «CARNET» en la columna del ID es un renglón con problema (no se deduce nada)');
  r = await get(ATC, 'ACCESOS_TARJETA_REGLAS', {}, 'tok-punto1');
  ok(!((r.reglas || r).qr && (r.reglas || r).qr.carnet), 'ATC no tiene la regla del carnet');
  r = await cargar(ATC, D + 'ingreso.xlsx', 'revisar');
  ok(r.status === 'success' && r.muestra && r.muestra[0].codigo === 'AVBA-0001', 'en ATC, un ID con letras se queda como viene (no se le quita nada)');
  r = await cargar(ATC, D + 'ingreso3.xlsx', 'revisar');
  ok(r.status === 'success' && !r.hojas && r.renglones === 2 && r.muestra.every(x => !x.hoja), 'en ATC, de un Excel de varias hojas se lee sólo la primera, como siempre (' + r.renglones + ' personas)');
} catch (e) {
  fallas++; console.log('FALLA ' + (e && e.stack || e));
}
console.log(fallas ? '\n' + fallas + ' FALLA(S)' : '\nTODO BIEN');
process.exit(fallas ? 1 : 0);
