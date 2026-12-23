// La base del personal y los permisos por la API, en CDU: quién puede qué; agregar a alguien con el número de su carnet («287» → 00287),
// buscarlo, cambiarlo y quitarlo; los permisos desde Administración y desde la caseta (la foto del pase y la del equipo, sin duplicar); la
// copia de la base para las tabletas (versión); el carnet nuevo y el de antes en la caseta, si a alguien se le cambió el ID; «Cargar Excel»:
// los renglones que no se cargan (sin nombre, el mismo carnet con dos personas), la misma persona repetida, qué cambia, las columnas
// elegidas a mano, un CSV de Windows y un .xls; las fotos de los equipos y el Excel de la base.
// Lo demás: los IDs que pone el sistema (cdu_ids_test.mjs); el Excel de ingreso tal cual, con su columna CARNET (cdu_carnet_test.mjs);
// quitar un permiso o cambiarle la vigencia (api_permisos_editar_test.mjs); un permiso a un ID que no está en la base
// (permisos_fuera_base_pantalla_test.js); el QR propio del personal de AVBA (cdu_asistencia_test.mjs).
// Base local de prueba; personas e IDs inventados.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
const B = 'http://localhost:8794/controlaccesos-cdu/';
const A = B + 'api/index.php';
const D = fs.mkdtempSync(tmpdir() + '/ca-cdu-personal-') + '/';
process.on('exit', () => fs.rmSync(D, { recursive: true, force: true }));
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const get = async (accion, tok, q = {}) => {
  const r = await fetch(A + '?' + new URLSearchParams({ ...q, action: accion }), { headers: { Authorization: 'Bearer ' + tok } });
  return Object.assign(await r.json(), { http: r.status });
};
const post = async (accion, tok, payload = {}) => {
  const r = await fetch(A, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json(), { http: r.status });
};
const form = async (tok, campos, archivos = {}) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.append(k, v);
  for (const [k, [buf, nombre, tipo]] of Object.entries(archivos)) fd.append(k, new Blob([buf], { type: tipo }), nombre);
  const r = await fetch(A, { method: 'POST', headers: { Authorization: 'Bearer ' + tok }, body: fd });
  return Object.assign(await r.json(), { http: r.status });
};
// Una foto JPEG chica (la hace Python con Pillow)
const jpg = execSync(`python3 -c "
import io,sys; from PIL import Image
b=io.BytesIO(); Image.new('RGB',(640,480),(200,170,40)).save(b,'JPEG'); sys.stdout.buffer.write(b.getvalue())"`);

// ── 1) Quién puede qué ──
let r = await get('PADRON_LISTAR', 'tok-cliente');
ok(r.http === 403, 'el cliente no ve la base');
r = await get('PADRON_LISTAR', 'tok-punto1');
ok(r.http === 403, 'el guardia no ve la lista de la base');
r = await post('PADRON_GUARDAR', 'tok-punto1', { codigo: '1', nombre: 'X' });
ok(r.http === 403, 'el guardia no agrega personas');
r = await get('PADRON_CAJA', 'tok-cliente');
ok(r.http === 403, 'el cliente no recibe la copia de la caseta');
r = await get('PADRON_CAJA', 'tok-punto1');
ok(r.status === 'success' && r.total === 0, 'el guardia sí recibe la copia (vacía todavía)');
r = await get('PADRON_LISTAR', 'tok-planta');
ok(r.status === 'success' && r.total_base === 0, 'el administrador de la planta maneja la base');

// ── 2) Agregar y buscar ──
r = await post('PADRON_GUARDAR', 'tok-admin', { codigo: '287', nombre: 'Ramiro Esteban Villarreal Duarte', empresa: 'Montajes del Golfo', cargo: 'Soldador' });
ok(r.status === 'success' && r.codigo === '00287', 'agregar con el número de su carnet: queda con sus ceros (00287): ' + r.message);
const idRamiro = r.id;
r = await post('PADRON_GUARDAR', 'tok-admin', { codigo: 'AVBA-0287', nombre: 'Otra Persona' });
ok(r.status === 'error' && /ya es de RAMIRO/.test(r.message), 'el mismo carnet (escrito de otra forma) no se repite: ' + r.message);
r = await post('PADRON_GUARDAR', 'tok-admin', { codigo: '316', nombre: '' });
ok(r.status === 'error' && /nombre/.test(r.message), 'sin nombre no se agrega: ' + r.message);
r = await post('PADRON_GUARDAR', 'tok-planta', { codigo: '412', nombre: 'Ana Sofía Ruiz Páez' });
ok(r.status === 'success' && sql("SELECT nombre FROM personal WHERE clave='412'") === 'ANA SOFIA RUIZ PAEZ', 'planta agrega; el nombre queda en mayúsculas y sin acentos');
const idAna = r.id;
r = await get('PADRON_LISTAR', 'tok-admin', { q: 'ruiz' });
ok(r.total === 1 && r.personas[0].codigo === '00412', 'buscar por nombre');
r = await get('PADRON_LISTAR', 'tok-admin', { q: '287' });
ok(r.total === 1 && r.personas[0].nombre === 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'buscar por ID sin ceros');
r = await get('PADRON_LISTAR', 'tok-admin', { q: 'golfo soldador' });
ok(r.total === 1, 'buscar por empresa y cargo');

// ── 3) Permisos desde Administración ──
r = await post('PERMISO_AGREGAR', 'tok-admin', { codigo: '287', tipos: ['CELULAR', 'COMPUTADORA'], detalle: 'Celular Samsung A54; laptop Dell 5420', vigencia: '2099-12-31' });
ok(r.status === 'success' && /guardados/.test(r.message), 'Administración: permiso de celular y computadora con los datos del equipo: ' + r.message);
r = await post('PERMISO_AGREGAR', 'tok-admin', { codigo: '287', tipos: ['HERRAMIENTA'] });
ok(r.status === 'error' && /foto del pase o del equipo, o escribe/.test(r.message), 'sin foto ni datos no se guarda');
r = await post('PERMISO_AGREGAR', 'tok-admin', { codigo: '287', tipos: [] });
ok(r.status === 'error' && /Marca qué permiso/.test(r.message), 'sin tipo no se guarda');
r = await post('PERMISO_AGREGAR', 'tok-admin', { codigo: '287', tipos: ['OTRO'] });
ok(r.status === 'error' && /Otro permiso/.test(r.message), '«Otro» pide de qué es');
r = await post('PERMISO_AGREGAR', 'tok-admin', { codigo: '412', tipos: ['HERRAMIENTA'], detalle: 'Juego de llaves', vigencia: '2020-01-31' });
ok(r.status === 'success', 'permiso con vigencia ya pasada');
r = await form('tok-admin', { action: 'PERMISO_AGREGAR', codigo: '00412', tipos: 'CELULAR', uid: 'adm-prueba-0001' }, { foto: [jpg, 'pase.jpg', 'image/jpeg'] });
ok(r.status === 'success', 'Administración: sólo con la foto del pase');
const idPermFoto = r.id;

// ── 4) Permisos desde la caseta (con la foto del pase; misma cola sin señal) ──
r = await form('tok-punto1', { action: 'PERMISO_AGREGAR', codigo: '287', tipos: 'HERRAMIENTA', uid: 'caseta-perm-0001' });
ok(r.status === 'error' && /Toma la foto/.test(r.message), 'el guardia necesita la foto del pase');
r = await form('tok-punto1', { action: 'PERMISO_AGREGAR', codigo: '287', tipos: 'HERRAMIENTA', detalle: 'Pulidora y extensión', uid: 'caseta-perm-0001' }, { foto: [jpg, 'p.jpg', 'image/jpeg'] });
ok(r.status === 'success', 'el guardia agrega un resguardo de herramienta con foto');
const idPermCaseta = r.id;
r = await form('tok-punto1', { action: 'PERMISO_AGREGAR', codigo: '287', tipos: 'HERRAMIENTA', uid: 'caseta-perm-0001' }, { foto: [jpg, 'p.jpg', 'image/jpeg'] });
ok(r.status === 'success' && r.duplicado && r.id === idPermCaseta, 'reenvío de la cola: no se duplica');
r = await post('ACCESOS_EXISTEN', 'tok-punto1', { uids: ['caseta-perm-0001', 'no-existe-0001'] });
ok(r.existen['caseta-perm-0001'] === idPermCaseta && !r.existen['no-existe-0001'], 'la cola confirma el permiso como cualquier registro');
r = await form('tok-punto1', { action: 'PERMISO_AGREGAR', codigo: '287', tipos: 'CELULAR', uid: 'caseta-perm-0003' }, { foto: [Buffer.from('no es foto'), 'p.jpg', 'image/jpeg'] });
ok(r.status === 'error' && /no es una foto/.test(r.message), 'un archivo que no es foto se rechaza');
// La foto del EQUIPO (la herramienta, el celular, la laptop), además de la del pase
r = await form('tok-punto1', { action: 'PERMISO_AGREGAR', codigo: '412', tipos: 'COMPUTADORA', detalle: 'Laptop Lenovo gris', uid: 'caseta-perm-0004' },
               { foto: [jpg, 'p.jpg', 'image/jpeg'], foto_equipo: [jpg, 'e.jpg', 'image/jpeg'] });
ok(r.status === 'success', 'el guardia agrega un permiso con la foto del pase y la del equipo');
const idPermEquipo = r.id;
ok(sql(`SELECT CONCAT(clase,'|',foto<>'',foto_mini<>'') FROM personal_permisos_fotos WHERE permiso_id=${idPermEquipo}`) === 'E|11', 'la foto del equipo se guarda aparte (con su miniatura)');
r = await form('tok-punto1', { action: 'PERMISO_AGREGAR', codigo: '412', tipos: 'CELULAR', uid: 'caseta-perm-0005' },
               { foto: [jpg, 'p.jpg', 'image/jpeg'], foto_equipo: [Buffer.from('no es foto'), 'e.jpg', 'image/jpeg'] });
ok(r.status === 'error' && /^Foto del equipo: .*no es una foto/.test(r.message) && sql("SELECT COUNT(*) FROM personal_permisos WHERE uid='caseta-perm-0005'") === '0', 'una foto del equipo que no es foto se rechaza: ' + r.message);
r = await form('tok-admin', { action: 'PERMISO_AGREGAR', codigo: '00412', tipos: 'HERRAMIENTA', uid: 'adm-prueba-0002' }, { foto_equipo: [jpg, 'e.jpg', 'image/jpeg'] });
ok(r.status === 'success', 'Administración: sólo con la foto del equipo también se guarda');

// ── 5) La copia de la base para las tabletas ──
r = await get('PADRON_CAJA', 'tok-punto1');
const v1 = r.version;
ok(r.status === 'success' && r.total === 2 && r.personas['287'][0] === '00287' && r.personas['412'][1] === 'ANA SOFIA RUIZ PAEZ', 'la copia trae IDs y nombres');
const p287 = r.permisos['287'] || [], p412 = r.permisos['412'] || [];
ok(p287.length === 2 && p287.some(x => x.tipos.join() === 'CELULAR,COMPUTADORA' && x.detalle) && p287.some(x => x.tipos.join() === 'HERRAMIENTA' && x.con_foto && x.origen === 'caseta'),
   'y los permisos de cada ID (los de Administración y los de la caseta)');
ok(p412.length === 4 && p412.filter(x => x.vencido).map(x => x.detalle).join() === 'Juego de llaves', 'el permiso con vigencia pasada viene marcado como vencido');
const pEq = p412.find(x => x.id === idPermEquipo);
ok(pEq && pEq.con_foto && pEq.con_foto_equipo === true && p287.every(x => x.con_foto_equipo === false), 'la copia dice qué permisos tienen foto del equipo');
r = await get('PADRON_CAJA', 'tok-punto1', { version: v1 });
ok(r.sin_cambios === true && !r.personas, 'con la misma versión no se manda todo otra vez');

// ── 6) Cambiarle el ID a alguien a mano se lleva sus permisos, y la caseta conoce el nuevo; quitar a la persona da de baja los suyos ──
r = await post('PADRON_GUARDAR', 'tok-admin', { id: idRamiro, codigo: '2870', nombre: 'Ramiro Esteban Villarreal Duarte' });
ok(r.status === 'success' && /cambió de 00287 a 02870/.test(r.message), 'cambiar el ID: ' + r.message);
ok(sql("SELECT COUNT(*) FROM personal_permisos WHERE clave='2870'") === '2' && sql("SELECT COUNT(*) FROM personal_permisos WHERE clave='287'") === '0', 'sus permisos pasan al ID nuevo');
r = await form('tok-punto1', { action: 'ACCESO_REGISTRAR', uid: 'reg-base-0001', tipo: 'entrada', codigo: '02870', persona: '', nombre_leido: '', origen: 'tarjeta' });
ok(r.status === 'success' && r.persona === 'RAMIRO ESTEBAN VILLARREAL DUARTE' && sql("SELECT nombre FROM accesos_registros WHERE uid='reg-base-0001'") === 'RAMIRO ESTEBAN VILLARREAL DUARTE',
   'en la caseta, el QR de su carnet nuevo (sólo trae el número) registra su entrada con su nombre de la base');
r = await form('tok-punto1', { action: 'ACCESO_REGISTRAR', uid: 'reg-base-0002', tipo: 'entrada', codigo: '00287', persona: '', nombre_leido: '', origen: 'tarjeta' });
const faltan = await get('PADRON_FALTANTES', 'tok-admin');
ok(r.status === 'success' && sql("SELECT nombre FROM accesos_registros WHERE uid='reg-base-0002'") === '' && faltan.ids.map(x => x.codigo + '|' + x.nombre + '|' + x.lecturas).join() === '00287||1',
   'el carnet de antes ya no es de nadie: su entrada queda sin nombre y sale en «Leídos en la caseta y no están en la base»: ' + faltan.ids.map(x => x.codigo).join(', '));
r = await post('PADRON_ELIMINAR', 'tok-admin', { id: idAna });
ok(r.status === 'success' && /y sus permisos/.test(r.message), 'quitar a una persona: ' + r.message);
ok(sql("SELECT CONCAT(COUNT(*), '|', SUM(activo)) FROM personal_permisos WHERE clave='412'") === '4|0', 'sus permisos quedan dados de baja (en el historial)');

// ── 7) Cargar un Excel ──
execSync(`python3 - "${D}base.xlsx" "${D}lista.csv" <<'EOF'
import sys, openpyxl
wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'PARO'
ws.append(['LISTADO DE PERSONAL CONTRATISTA'])
ws.append([])
ws.append(['CARNET', 'Nombre(s)', 'Apellido Paterno', 'Apellido Materno', 'Compañía', 'Puesto'])
ws.append(['AVBA-2870', 'Ramiro Esteban', 'Villarreal', 'Duarte', 'Montajes del Golfo', 'Soldador'])
ws.append(['AVBA-0316', 'Pedro', 'Vega', 'Cruz', 'Montajes del Golfo', 'Pailero'])
ws.append([500, 'Luis', 'Mora', 'Díaz', 'Grúas del Norte', 'Operador'])
ws.append(['AVBA-0733', None, None, None, 'X', None])
ws.append(['AVBA-0500', 'Luis Alberto', 'Mora', 'Díaz', 'Grúas del Norte', 'Operador'])
ws.append([777, 'Ana', 'Ruiz', 'Paez', 'Montajes del Golfo', 'Ayudante'])
ws.append(['AVBA-0777', 'Hugo', 'Salas', 'Tovar', 'Grúas del Norte', 'Operador'])
wb.save(sys.argv[1])
open(sys.argv[2], 'w', encoding='cp1252').write('Columna A;Columna B;Columna C\\nAVBA-0601;MARÍA FERNANDA RÍOS;Grúas del Norte\\n602;JOSUÉ IBARRA GARZA;\\n')
EOF`);
const xlsx = [fs.readFileSync(D + 'base.xlsx'), 'personal.xlsx', 'application/octet-stream'], csv = [fs.readFileSync(D + 'lista.csv'), 'personal.csv', 'text/csv'];
r = await form('tok-admin', { action: 'PADRON_IMPORTAR', modo: 'revisar' }, { archivo: xlsx });
ok(r.status === 'success' && r.renglones === 3 && r.repetidos === 1 && r.cuenta.nuevos === 2 && r.cuenta.cambian === 1 && r.asignados === 0,
   `3 personas (1 repetida), cada una con su carnet: ${r.cuenta.nuevos} nuevas y ${r.cuenta.cambian} con cambios`);
ok(r.total_problemas === 3 && r.problemas.map(x => x.renglon + ' ' + x.motivo).join(', ') ===
   '7 Sin nombre, 9 ID 00777 repetido con otra persona (renglón 10), 10 ID 00777 repetido con otra persona (renglón 9)',
   'renglones con problema, con su número de renglón de Excel (el mismo carnet con dos personas distintas: no se carga ninguna): ' + r.problemas.map(x => x.renglon + ' ' + x.motivo).join(', '));
ok(r.cambios.length === 1 && r.cambios[0].codigo === '02870' && r.cambios[0].que === 'Empresa: (vacío) → MONTAJES DEL GOLFO · Cargo: (vacío) → SOLDADOR', 'dice qué cambia: ' + r.cambios[0].que);
ok(r.muestra.some(x => x.codigo === '00500' && x.nombre === 'LUIS ALBERTO MORA DIAZ'), 'el carnet escrito 500 y AVBA-0500 es el mismo (00500): con el mismo apellido es la misma persona y queda el último renglón');
r = await form('tok-admin', { action: 'PADRON_IMPORTAR', modo: 'aplicar' }, { archivo: xlsx });
ok(r.status === 'success' && r.aplicado && sql('SELECT COUNT(*) FROM personal') === '3', 'cargar a la base: ' + r.message);
ok(sql("SELECT GROUP_CONCAT(CONCAT_WS('|', codigo, nombre, empresa, cargo) ORDER BY codigo SEPARATOR ' / ') FROM personal WHERE clave IN ('316','500')") ===
   '00316|PEDRO VEGA CRUZ|MONTAJES DEL GOLFO|PAILERO / 00500|LUIS ALBERTO MORA DIAZ|GRUAS DEL NORTE|OPERADOR', 'quedan ID, nombre, empresa y cargo');
r = await form('tok-admin', { action: 'PADRON_IMPORTAR', modo: 'revisar' }, { archivo: xlsx });
ok(r.cuenta.iguales === 3 && r.cuenta.nuevos === 0 && r.cuenta.cambian === 0, 'el mismo Excel otra vez: todos sin cambios');
r = await form('tok-planta', { action: 'PADRON_IMPORTAR', modo: 'revisar' }, { archivo: csv });
ok(r.status === 'error' && r.necesita_columnas && r.titulos.length === 3 && /No encontré la columna del nombre/.test(r.message), 'CSV con títulos que no reconoce: pide elegir las columnas: ' + r.message);
r = await form('tok-planta', { action: 'PADRON_IMPORTAR', modo: 'aplicar', mapa: JSON.stringify({ id: 0, nombre: 1, empresa: 2 }) }, { archivo: csv });
ok(r.status === 'success' && r.aplicado && sql("SELECT GROUP_CONCAT(CONCAT_WS('|', codigo, nombre, actualizado_por) ORDER BY codigo SEPARATOR ' / ') FROM personal WHERE clave IN ('601','602')") ===
   '00601|MARIA FERNANDA RIOS|ADMINISTRADOR DE PLANTA / 00602|JOSUE IBARRA GARZA|ADMINISTRADOR DE PLANTA',
   'CSV de Excel en Windows (acentos) con las columnas elegidas a mano: lo carga el administrador de la planta');
r = await form('tok-admin', { action: 'PADRON_IMPORTAR', modo: 'revisar' }, { archivo: [Buffer.from('nada'), 'viejo.xls', 'application/vnd.ms-excel'] });
ok(r.status === 'error' && /\.xls/.test(r.message), 'Excel antiguo (.xls): pide guardarlo como .xlsx');
r = await form('tok-punto1', { action: 'PADRON_IMPORTAR', modo: 'aplicar' }, { archivo: xlsx });
ok(r.http === 403, 'el guardia no carga Excel');

// ── 8) Las fotos de los equipos y el Excel de la base ──
let d = await fetch(B + `descargar.php?tipo=permiso_foto&id=${idPermEquipo}&m=1&que=equipo&token=tok-punto2`);
ok(d.status === 200 && /image\/jpeg/.test(d.headers.get('content-type')), 'los guardias ven la foto del equipo de un permiso (que=equipo), también del que dio otra cuenta');
d = await fetch(B + `descargar.php?tipo=permiso_foto&id=${idPermFoto}&que=equipo&token=tok-punto1`);
ok(d.status === 404, 'un permiso sin foto del equipo: no hay');
r = await post('PADRON_EXCEL', 'tok-admin');
ok(r.status === 'success' && r.personas === 5, 'Excel de la base: ' + r.archivo);
fs.writeFileSync(D + 'descarga.xlsx', Buffer.from(await (await fetch(B + r.url + '&token=tok-admin')).arrayBuffer()));
const hojas = JSON.parse(execSync(`python3 -c "
import json,openpyxl; wb=openpyxl.load_workbook('${D}descarga.xlsx'); f=lambda h: list(wb[h].iter_rows(min_row=5,values_only=True))
print(json.dumps({'hojas':wb.sheetnames,'ids':[x[0] for x in f('Personal')],'permisos':sorted([x[0],x[2],x[7]] for x in f('Permisos'))}))"`).toString());
ok(hojas.hojas.join() === 'Personal,Permisos' && hojas.ids.slice().sort().join() === '00316,00500,00601,00602,02870'
   && hojas.permisos.map(x => x.join('|')).join(' / ') === '02870|Herramienta o material|Caseta / 02870|Permiso de celular, Permiso de computadora o tablet|Administración',
   'el Excel trae la base (ID con ceros, como texto) y los permisos vigentes, con quién los dio: ' + hojas.ids.join(', ') + ' · ' + JSON.stringify(hojas.permisos));
d = await fetch(B + r.url + '&token=tok-punto1');
ok(d.status === 403, 'el guardia no baja el Excel de la base');
d = await fetch(B + r.url + '&token=tok-cliente');
ok(d.status === 403, 'el cliente tampoco');

console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN');
process.exit(fallas ? 1 : 0);
