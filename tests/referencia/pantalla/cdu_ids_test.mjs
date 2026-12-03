// CDU pone sus propios IDs (regla ids de api/plantas/cdu.json: automáticos desde el 10001). Contra las dos plantas en el mismo
// dominio (tests/referencia/plantas.sh). El Excel del cliente sin ID (nombres y apellidos en columnas, puesto, NSS): a quien
// viene sin ID se le pone el siguiente en el orden del archivo, quien ya está en la base por su nombre conserva el suyo, un
// ID nunca se repite (aunque se quite a la persona) y dos cargas a la vez no ponen el mismo. ATC sigue pidiendo el ID.
// Personas, puestos y NSS inventados.
import { execSync } from 'child_process';
const B = 'http://localhost:8796/';
const ATC = B + 'controlaccesos/', CDU = B + 'controlaccesos-cdu/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = (base, q) => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const post = async (raiz, accion, payload, tok = 'tok-admin') => (await fetch(raiz + 'api/index.php', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload })
})).json();
const get = async (raiz, accion, q = {}, tok = 'tok-admin') => (await fetch(raiz + 'api/index.php?action=' + accion + Object.entries(q).map(([k, v]) => '&' + k + '=' + encodeURIComponent(v)).join(''), {
  headers: { Authorization: 'Bearer ' + tok } })).json();
const cargar = async (raiz, csv, modo, tok = 'tok-admin') => {
  const fd = new FormData();
  fd.append('action', 'PADRON_IMPORTAR'); fd.append('modo', modo);
  fd.append('archivo', new Blob([csv], { type: 'text/csv' }), 'personal.csv');
  return (await fetch(raiz + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer ' + tok }, body: fd })).json();
};
const base = () => sql('ca_prueba_cdu', "SELECT CONCAT_WS('|', codigo, nombre, cargo) FROM personal ORDER BY CAST(clave AS UNSIGNED)").split('\n').filter(Boolean);

const EXCEL = [
  'NOMBRE(S),APELLIDO PATERNO,APELLIDO MATERNO,PUESTO,NSS,CURP',
  'Ramiro Esteban,Villarreal,Duarte,Soldador,12345678901,VIDR800101HNLLRM01',
  'LUCÍA FERNANDA,OCHOA,MIRELES,AYUDANTE GENERAL,12345678902,OOML900202MNLCRC02',
  'JUAN CARLOS,PEREZ,LOPEZ,ELECTRICISTA,12345678903,PELJ850303HNLRPN03',
  'JUAN CARLOS,PEREZ,LOPEZ,ELECTRICISTA,12345678903,PELJ850303HNLRPN03',
  'JUAN CARLOS,PEREZ,LOPEZ,SUPERVISOR,12345678904,PELJ700404HNLRPN04',
  ',,,,,',
  'NORMA ISELA,TREVIÑO,GARZA,INGENIERA DE CALIDAD,12345678905,TEGN950505MNLRRR05'
].join('\n');

try {
  // ── Revisar: qué IDs se van a poner, sin cambiar nada ──
  let r = await cargar(CDU, EXCEL, 'revisar');
  ok(r.status === 'success' && r.ids_automaticos === true && r.mapa.id === -1 && r.mapa.nombre === 0 && r.mapa.paterno === 1 && r.mapa.materno === 2 && r.mapa.cargo === 3,
     'CDU: el Excel sin columna de ID se acepta (nombre, apellidos y puesto reconocidos)');
  ok(r.asignados === 5 && r.asignado_desde === '10001' && r.asignado_hasta === '10005', 'la revisión dice los IDs que se van a poner: del 10001 al 10005');
  ok(r.repetidos === 1 && r.homonimos.length === 1 && r.homonimos[0].otro === '10003', 'el mismo renglón dos veces se carga una vez; el mismo nombre con otro puesto es otra persona (con aviso)');
  ok(JSON.stringify(r).indexOf('12345678901') < 0 && JSON.stringify(r).indexOf('VIDR800101') < 0, 'ni el NSS ni el CURP salen en la respuesta');
  ok(r.muestra_asignados[0].codigo === '10001' && r.muestra_asignados[0].nombre === 'RAMIRO ESTEBAN VILLARREAL DUARTE' && r.muestra_asignados[0].cargo === 'SOLDADOR',
     'el nombre se arma «nombres apellidos» y en mayúsculas');
  ok(sql('ca_prueba_cdu', 'SELECT COUNT(*) FROM personal') === '0', 'revisar no cambia la base');

  // ── Cargar ──
  r = await cargar(CDU, EXCEL, 'aplicar');
  ok(r.status === 'success' && r.aplicado && /IDs nuevos: del 10001 al 10005/.test(r.message) && r.ids_asignados.join(',') === '10001,10002,10003,10004,10005',
     'al cargar: «IDs nuevos: del 10001 al 10005» (' + r.message + ')');
  ok(base().join(' / ') === '10001|RAMIRO ESTEBAN VILLARREAL DUARTE|SOLDADOR / 10002|LUCIA FERNANDA OCHOA MIRELES|AYUDANTE GENERAL / 10003|JUAN CARLOS PEREZ LOPEZ|ELECTRICISTA / 10004|JUAN CARLOS PEREZ LOPEZ|SUPERVISOR / 10005|NORMA ISELA TREVIÑO GARZA|INGENIERA DE CALIDAD',
     'la base de CDU: cada quien con su ID, en el orden del archivo');
  ok(sql('ca_prueba_cdu', "SELECT COUNT(*) FROM personal WHERE CONCAT_WS(' ', codigo, nombre, empresa, cargo) LIKE '%1234567890%' OR CONCAT_WS(' ', nombre, empresa, cargo) LIKE '%VIDR8%'") === '0',
     'el NSS y el CURP no se guardan');

  // ── El cliente manda la lista otra vez, con cambios ──
  const EXCEL2 = [
    'NOMBRE COMPLETO,PUESTO',
    'RAMIRO ESTEBAN VILLARREAL DUARTE,SOLDADOR ESPECIALISTA',     // ya está: conserva el 10001 y cambia su puesto
    'HECTOR IVAN SALAS RUIZ,PINTOR',                              // nuevo
    'RAMIRO ESTEBAN VILLAREAL DUARTE,SOLDADOR'                    // escrito distinto: nuevo, pero se avisa que se parece
  ].join('\n');
  r = await cargar(CDU, EXCEL2, 'revisar');
  ok(r.por_nombre === 1 && r.cuenta.cambian === 1 && r.asignados === 2 && r.asignado_desde === '10006', 'otra vez la lista: quien ya está conserva su ID y sólo los nuevos reciben uno (desde el 10006)');
  ok(r.parecidos.length === 1 && r.parecidos[0].base_codigo === '10001' && r.parecidos[0].codigo === '10007', 'un nombre parecido al de alguien de la base se avisa antes de cargar («¿es la misma persona?»)');

  // ── Agregar a mano sin ID ──
  r = await post(CDU, 'PADRON_GUARDAR', { codigo: '', nombre: 'Hector Ivan Salas Ruiz', cargo: 'Pintor' });
  ok(r.status === 'success' && r.codigo === '10006' && r.asignado === true && /con el ID 10006/.test(r.message), 'agregar a alguien sin ID: el sistema le pone el siguiente (10006)');
  r = await post(CDU, 'PADRON_GUARDAR', { codigo: '', nombre: 'LUCIA FERNANDA OCHOA MIRELES' });
  ok(r.status === 'error' && r.mismo_nombre && r.mismo_nombre.codigo === '10002', 'con el nombre de alguien que ya está, pregunta antes de darle otro ID');
  r = await post(CDU, 'PADRON_GUARDAR', { codigo: '', nombre: 'LUCIA FERNANDA OCHOA MIRELES', aunque_exista: 1 });
  ok(r.status === 'success' && r.codigo === '10007', '…y si es otra persona, se agrega con su propio ID (10007)');
  r = await get(CDU, 'PADRON_LISTAR', { limite: 1 });
  ok(r.ids && r.ids.automaticos === true && r.ids.siguiente === '10008', 'la lista dice cuál ID sigue (10008)');

  // ── Un ID nunca se repite: aunque se quite a la persona, el siguiente no es el suyo ──
  const id7 = +sql('ca_prueba_cdu', "SELECT id FROM personal WHERE codigo = '10007'");
  r = await post(CDU, 'PADRON_ELIMINAR', { id: id7 });
  ok(r.status === 'success', 'se quita de la base a la del 10007');
  r = await post(CDU, 'PADRON_GUARDAR', { codigo: '', nombre: 'MARCO ANTONIO RIOS VEGA' });
  ok(r.codigo === '10008', 'el siguiente es el 10008, no el 10007 (sus entradas y salidas siguen con él)');

  // ── Un Excel con unos IDs escritos y otros no: los automáticos no chocan con los escritos ──
  r = await cargar(CDU, ['ID,NOMBRE,PUESTO', '10009,ANA SOFIA DELGADO PAZ,OPERADORA', ',PEDRO PABLO NUÑEZ ORTA,OPERADOR', 'PENDIENTE,ELSA MARIA CRUZ LARA,ALMACENISTA'].join('\n'), 'aplicar');
  ok(r.status === 'success' && r.ids_asignados.join(',') === '10010,10011' && sql('ca_prueba_cdu', "SELECT nombre FROM personal WHERE codigo = '10009'") === 'ANA SOFIA DELGADO PAZ',
     'con IDs escritos en el Excel se respetan y los automáticos siguen después (10010, 10011; «PENDIENTE» cuenta como sin ID)');

  // ── Dos cargas a la vez no ponen el mismo ID ──
  const a1 = ['NOMBRE', ...Array.from({ length: 25 }, (_, i) => 'PERSONA PRUEBA UNO ' + String.fromCharCode(65 + i) + 'A')].join('\n');
  const a2 = ['NOMBRE', ...Array.from({ length: 25 }, (_, i) => 'PERSONA PRUEBA DOS ' + String.fromCharCode(65 + i) + 'B')].join('\n');
  const [x1, x2] = await Promise.all([cargar(CDU, a1, 'aplicar'), cargar(CDU, a2, 'aplicar')]);
  const todos = (x1.ids_asignados || []).concat(x2.ids_asignados || []);
  ok(x1.status === 'success' && x2.status === 'success' && todos.length === 50 && new Set(todos).size === 50 && sql('ca_prueba_cdu', 'SELECT COUNT(*) FROM personal') === '60',
     'dos cargas al mismo tiempo: 50 IDs distintos, nadie encima de nadie');

  // ── Imprimir los QR de los nuevos: «10001-10003» de corrido ──
  r = await post(CDU, 'QR_ETIQUETAS', { quien: 'ids', ids: '10001-10003' }, 'tok-planta');
  ok(r.status === 'success' && r.etiquetas.map(e => e.texto).join(',') === '10001,10002,10003' && r.etiquetas.every(e => e.n === 21),
     'Imprimir QR acepta «10001-10003» y cada QR es el más chico (21×21: el ID de 5 números)');

  // ── ATC no cambia: el ID es el de la credencial del cliente ──
  r = await cargar(ATC, EXCEL, 'revisar');
  ok(r.status === 'error' && r.necesita_columnas && !r.ids_automaticos, 'ATC: un Excel sin ID sigue pidiendo la columna del ID');
  r = await cargar(ATC, ['ID,NOMBRE', ',SIN ID PRUEBA', '287,RAMIRO ESTEBAN VILLARREAL DUARTE'].join('\n'), 'revisar');
  ok(r.status === 'success' && r.total_problemas === 1 && r.problemas[0].motivo === 'Sin ID' && !r.asignados, 'ATC: un renglón sin ID sigue sin cargarse');
  r = await post(ATC, 'PADRON_GUARDAR', { codigo: '', nombre: 'SIN ID PRUEBA' });
  ok(r.status === 'error' && /Escribe el ID/.test(r.message), 'ATC: agregar a alguien sigue pidiendo su ID');
  r = await get(ATC, 'PADRON_LISTAR', { limite: 1 });
  ok(r.ids && r.ids.automaticos === false, 'ATC: la lista dice que los IDs no son automáticos');
} catch (e) {
  fallas++; console.log('FALLA ' + (e && e.stack || e));
}
console.log(fallas ? '\n' + fallas + ' FALLA(S)' : '\nTODO BIEN');
process.exit(fallas ? 1 : 0);
