// Cargar colaboradores desde el Excel de altas (ASIS_IMPORTAR, api/Asistencia.php) contra la API local.
// El Excel de las pruebas tiene la forma del real (una hoja por planta, un bloque por puesto con su renglón de títulos,
// celdas desde la columna B, una hoja con la lista de asistencia) pero todas las personas son INVENTADAS.
import { execSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const A = 'http://localhost:8794/controlaccesos-cdu/api/index.php';
const AQUI = dirname(fileURLToPath(import.meta.url));
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const post = async (accion, tok, payload = {}) => {
  const r = await fetch(A, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json(), { _http: r.status });
};
const get = async (accion, tok, q = {}) => {
  const r = await fetch(A + '?' + new URLSearchParams({ ...q, action: accion }), { headers: { Authorization: 'Bearer ' + tok } });
  return Object.assign(await r.json(), { _http: r.status });
};
const dir = mkdtempSync(join(tmpdir(), 'ca-altas-'));
const excel = (nombre, hojas, estricto = false) => {
  const ruta = join(dir, nombre);
  execSync(`python3 "${join(AQUI, 'excel_altas.py')}"`, { input: JSON.stringify({ ruta, hojas, estricto }) });
  return { nombre, datos: readFileSync(ruta) };
};
const subir = async (tok, archivo, modo = 'revisar', plantas = null, tipo = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') => {
  const fd = new FormData();
  fd.append('action', 'ASIS_IMPORTAR'); fd.append('modo', modo);
  if (plantas) fd.append('plantas', JSON.stringify(plantas));
  if (archivo) fd.append('archivo', new Blob([archivo.datos], { type: tipo }), archivo.nombre);
  const r = await fetch(A, { method: 'POST', headers: { Authorization: 'Bearer ' + tok }, body: fd });
  return Object.assign(await r.json(), { _http: r.status });
};
const csv = (nombre, texto) => ({ nombre, datos: Buffer.from(texto, 'utf8') });
const colab = nombre => { const r = sql(`SELECT CONCAT_WS('|', IFNULL(c.numero, '-'), p.nombre, c.puesto, c.activo) FROM asis_colaboradores c JOIN asis_plantas p ON p.id = c.planta_id WHERE c.nombre = '${nombre}'`); return r || null; };
const grupo = (r, clave) => (r.grupos || []).find(g => g.clave === clave) || { destino: {} };

// ── El Excel de altas (versión 1) ──
const T1 = ['CONTROL DE ACCESOS ', 'NSS', 'N-ALTA ', 'CURP', 'OBERSVACIONES ', 'SEGURO', 'ZAPATO ', 'PLAYERA '];   // el puesto va donde los nombres
const T_HSE = ['HSE', 'NSS', 'N.ALTA', 'CURP', null, null, 'ZAPATO', 'PLAYERA'];
const T_LIM = ['LIMPIEZA', 'NSS', null, null, null, null, 'ZAPATO', 'PLAYERA'];                                    // sin el título del número: sigue en su columna
const p = (n, nombre, nss, num, curp, obs = null) => [n, nombre, nss, num, curp, obs, nss ? 'ALTA ' : null, 8, 'M'];
const NORTE_1 = [
  [null, null, null, null, null, null, null, null, null, null, null, 'nota suelta 12a34'],   // una nota arriba, fuera de la tabla (columna M)
  [],
  [null, ...T1],
  p(1, 'OCTAVIO RENATO BELTRAN SOLIS ', 12345678901, '007', 'BESO800101HDFLLC01'),
  p(2, 'Marisol Ivonne Castro Nava', 12345678902, '018', 'CANM850202MDFSVR02', 'TRAMITE DE CARTA '),
  p(3, 'FAUSTO DANIEL OROZCO PINEDA ', 12345678903, '415/416', 'OOPF790303HDFRNS03'),
  p(4, 'ROSALBA EDITH TREJO LUNA', 12345678904, '104', 'TELR900404MDFRNS04'),
  p(5, 'JACINTO OMAR LEDESMA RIOS', 12345678905, '105', 'LERJ880505HDFDSC05'),
  [6, 'pendiente'],                                                    // un apunte, no una persona
  [7], [8],
  [null, null, null, null, null, null, null, null, null, null, null, 'nota suelta 12a34'],
  [],
  [null, ...T_HSE],
  p(1, 'HILARIO TOMÁS GALVÁN ROSAS', 12345678906, '220', 'GARH750606HDFLSL06'),
  p(2, 'NORMA LETICIA ZAVALA PONCE', 12345678907, '221', 'ZAPN820707MDFVNR07'),
  [3], [4],
  [null, ...T_LIM],
  p(1, 'EUSEBIO RAUL MONTES VIDAL', 12345678908, '305', 'MOVE700808HDFNDS08'),
  [2, 'CELIA MARGARITA ROBLES TAPIA', null, null, null, null, null, 5, 'S'],
];
const SUR_1 = [
  [],
  [null, 'CONTROL DE ACCESOS ', 'NSS', 'N EMPLEADO ', 'CURP', 'OBERSVACIONES ', 'SEGURO', 'ZAPATO ', 'PLAYERA '],
  p(1, 'ABELARDO JESUS FRANCO MEZA', 12345678909, '0314', 'FAMA810909HDFRZB09'),
  p(2, 'TERESA GUADALUPE IBARRA SOTO', 12345678910, '0315', 'IAST861010MDFBTR10'),
  p(3, 'LEOPOLDO MARTIN CANO RUIZ', 1234567891, '321', 'CARL771111HDFNZP11'),
  [4], [5],
];
const LISTA_1 = [[], [null, 'CONTROL DE ACCESOS ', 24, 25, 26, 27, 28, 29], [1, 'OCTAVIO RENATO BELTRAN SOLIS '], [2, 'Marisol Ivonne Castro Nava'], [null, 'HSE'], [1, 'HILARIO TOMÁS GALVÁN ROSAS']];
// Debajo de las tablas, cientos de renglones con sólo formato (bordes), como en el Excel real
const V1 = excel('altas_v1.xlsx', [{ nombre: 'PLANTA NORTE ', filas: NORTE_1, formato: [NORTE_1.length + 1, 700] }, { nombre: 'LISTA NORTE ', filas: LISTA_1, formato: [10, 600] }, { nombre: 'PLANTA SUR', desde: 2, filas: SUR_1 }]);

(async () => {
  // ── Quién puede ──
  let r = await subir('tok-lista1', V1);
  ok(r._http === 403, 'quien pasa lista no carga el Excel de colaboradores');
  r = await subir('tok-cliente', V1);
  ok(r._http === 403, 'el cliente tampoco');
  r = await get('ASIS_IMPORTAR', 'tok-nomina');
  ok(r._http === 405, 'por GET no se carga nada');
  r = await subir('tok-nomina', null);
  ok(r.status === 'error' && /Elige el archivo/.test(r.message), 'sin archivo: ' + r.message);

  // ── 1) Revisar: no guarda nada y dice qué va a pasar ──
  r = await subir('tok-nomina', V1);
  ok(r.status === 'success' && r.aplicado === false && r.archivo === 'altas_v1.xlsx', 'revisar el Excel de altas: no guarda nada todavía');
  ok(r.grupos.length === 2 && grupo(r, 'PLANTA NORTE').personas === 9 && grupo(r, 'PLANTA SUR').personas === 3
     && grupo(r, 'PLANTA NORTE').destino.tipo === 'nueva' && grupo(r, 'PLANTA SUR').destino.tipo === 'nueva' && grupo(r, 'PLANTA NORTE').hoja === 'PLANTA NORTE',
     'una hoja por planta: PLANTA NORTE (9) y PLANTA SUR (3), las dos por crear');
  ok(r.sin_leer.length === 1 && r.sin_leer[0].hoja === 'LISTA NORTE' && /No se encontró un renglón de títulos/.test(r.sin_leer[0].motivo), 'la hoja de la lista de asistencia no se carga: ' + r.sin_leer[0].motivo);
  ok(r.cuenta.nuevos === 12 && r.cuenta.cambian === 0 && r.cuenta.iguales === 0 && r.cuenta.sin_numero === 2, '12 nuevos (2 sin número de empleado): ' + JSON.stringify(r.cuenta));
  ok(r.total_problemas === 1 && r.problemas[0].renglon === 9 && r.problemas[0].hoja === 'PLANTA NORTE' && r.problemas[0].texto === 'PENDIENTE' && /No parece el nombre/.test(r.problemas[0].motivo),
     'un apunte en la columna de los nombres no es una persona: renglón ' + r.problemas[0].renglon + ' · ' + r.problemas[0].motivo);
  ok(r.total_avisos === 1 && r.avisos[0].renglon === 6 && /415\/416/.test(r.avisos[0].motivo) && /sin número/.test(r.avisos[0].motivo), 'dos números en la misma celda: se carga sin número y se avisa (' + r.avisos[0].motivo + ')');
  const n1 = Object.fromEntries(r.nuevos.map(x => [x.nombre, x]));
  ok(n1['OCTAVIO RENATO BELTRAN SOLIS'] && n1['OCTAVIO RENATO BELTRAN SOLIS'].numero === '007' && n1['OCTAVIO RENATO BELTRAN SOLIS'].puesto === 'CONTROL DE ACCESOS' && n1['OCTAVIO RENATO BELTRAN SOLIS'].planta === 'PLANTA NORTE',
     'el número conserva sus ceros (007) y el puesto es el título del bloque');
  ok(n1['HILARIO TOMAS GALVAN ROSAS'] && n1['HILARIO TOMAS GALVAN ROSAS'].puesto === 'HSE' && n1['MARISOL IVONNE CASTRO NAVA'], 'los nombres quedan en mayúsculas y sin acentos; el segundo bloque es otro puesto');
  ok(n1['EUSEBIO RAUL MONTES VIDAL'].numero === '305' && n1['EUSEBIO RAUL MONTES VIDAL'].puesto === 'LIMPIEZA' && n1['CELIA MARGARITA ROBLES TAPIA'].numero === '',
     'un bloque que no repite el título del número sigue en su columna; quien no tiene número se carga sin él');
  ok(n1['ABELARDO JESUS FRANCO MEZA'].numero === '0314' && n1['LEOPOLDO MARTIN CANO RUIZ'].numero === '321' && n1['ABELARDO JESUS FRANCO MEZA'].planta === 'PLANTA SUR', 'la otra hoja («N EMPLEADO»): 0314 y 321, en PLANTA SUR');
  const sinDatos = x => !/\d{9,}|[A-Z]{4}\d{6}[A-Z]{6}|"ALTA"|TRAMITE|"(M|S|8|5)"/.test(JSON.stringify(x));
  ok(sinDatos(r) && !sinDatos({ nss: 12345678910 }) && !sinDatos({ curp: 'CANM850202MDFSVR02' }) && !sinDatos({ seguro: 'ALTA' }), 'la respuesta no trae NSS, CURP ni las demás columnas (seguro, observaciones, tallas)');
  ok(sql('SELECT COUNT(*) FROM asis_colaboradores') === '0' && sql('SELECT COUNT(*) FROM asis_plantas') === '0', 'nada se guardó al revisar');

  // ── 2) Guardar ──
  r = await subir('tok-nomina', V1, 'aplicar');
  ok(r.status === 'success' && r.aplicado === true && /12 nuevos, 0 con cambios y 0 sin cambios\. 1 renglón no se cargó/.test(r.message), 'guardar: ' + r.message);
  ok(sql('SELECT COUNT(*) FROM asis_colaboradores WHERE activo = 1') === '12' && sql("SELECT GROUP_CONCAT(nombre ORDER BY nombre) FROM asis_plantas WHERE activo = 1") === 'PLANTA NORTE,PLANTA SUR', '12 colaboradores activos y las dos plantas creadas');
  ok(colab('OCTAVIO RENATO BELTRAN SOLIS') === '007|PLANTA NORTE|CONTROL DE ACCESOS|1' && colab('ABELARDO JESUS FRANCO MEZA') === '0314|PLANTA SUR|CONTROL DE ACCESOS|1'
     && colab('FAUSTO DANIEL OROZCO PINEDA') === '-|PLANTA NORTE|CONTROL DE ACCESOS|1' && colab('CELIA MARGARITA ROBLES TAPIA') === '-|PLANTA NORTE|LIMPIEZA|1',
     'cada quien con su número (o sin él), su planta y su puesto');
  ok(sql("SELECT COUNT(*) FROM asis_colaboradores WHERE CONCAT_WS('|', IFNULL(numero, ''), nombre, puesto) REGEXP '[0-9]{7}|[A-Z]{4}[0-9]{6}'") === '0', 'en la base no queda ningún NSS ni CURP');
  const NORTE = +sql("SELECT id FROM asis_plantas WHERE nombre = 'PLANTA NORTE'"), SUR = +sql("SELECT id FROM asis_plantas WHERE nombre = 'PLANTA SUR'");
  r = await get('ASIS_LISTA', 'tok-nomina', { planta_id: NORTE });
  ok(r.status === 'success' && r.colaboradores.length === 9 && r.colaboradores[0].numero === '007', 'ya se puede pasar lista: la planta tiene a sus 9 (el primero, el 007)');
  r = await subir('tok-nomina', V1);
  ok(r.cuenta.nuevos === 0 && r.cuenta.cambian === 0 && r.cuenta.iguales === 12 && grupo(r, 'PLANTA NORTE').destino.tipo === 'existente' && grupo(r, 'PLANTA NORTE').destino.planta_id === NORTE && r.total_faltan === 0,
     'el mismo Excel otra vez: los 12 sin cambios, y las hojas van a las plantas que ya existen');
  r = await subir('tok-nomina', V1, 'aplicar');
  ok(r.status === 'error' && /nada que guardar/.test(r.message) && sql('SELECT COUNT(*) FROM asis_colaboradores') === '12', 'guardarlo otra vez no duplica a nadie: ' + r.message);

  // ── 3) El Excel actualizado (versión 2): cambios, altas, repetidos y choques ──
  const idNorma = +sql("SELECT id FROM asis_colaboradores WHERE nombre = 'NORMA LETICIA ZAVALA PONCE'");
  await post('ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: idNorma, activo: false });               // se dio de baja en la plataforma
  const NORTE_2 = [
    [null, ...T1],
    p(1, 'OCTAVIO RENATO BELTRAN SOLIZ', 12345678901, '007', 'BESO800101HDFLLC01', 'NSS'),             // se corrigió el apellido (y en observaciones dice «NSS»: no es un renglón de títulos)
    p(2, 'FAUSTO DANIEL OROZCO PINEDA', 12345678903, null, 'OOPF790303HDFRNS03'),                       // sigue sin número: igual
    p(3, 'VIRGINIA ESTELA CORONA PAZ', 12345678921, '104', 'COPV910101MDFRZR01'),                       // el 104 es de Rosalba
    p(4, 'BRAULIO ENRIQUE SALAS VEGA', 12345678922, '0315', 'SAVB920202HDFLGR02'),                      // el 0315 también viene en la otra hoja, con Teresa
    p(5, 'EUSEBIO RAUL MONTES VIDAL', 12345678908, '399', 'MOVE700808HDFNDS08'),                        // mismo nombre que el 305, otro número
    [null, ...T_HSE],
    p(1, 'NORMA LETICIA ZAVALA PONCE', 12345678907, '221', 'ZAPN820707MDFVNR07'),                       // dada de baja en la plataforma
    p(2, 'GENARO ULISES PAREDES LARA', 12345678923, '307', 'PALG930303HDFRRN03'),                       // nuevo
    [null, ...T_LIM],
    p(1, 'HILARIO TOMAS GALVAN ROSAS', 12345678906, '220', 'GARH750606HDFLSL06'),                       // cambió de puesto
    p(2, 'CELIA MARGARITA ROBLES TAPIA', 12345678924, '306', 'ROTC940404MDFBPL04'),                     // ya tiene número
    [3, 'DOMINGA PILAR ACOSTA REY'],                                                                    // dos veces en el archivo, sin número
  ];
  const SUR_2 = [
    [null, 'CONTROL DE ACCESOS ', 'NSS', 'N EMPLEADO ', 'CURP', 'OBERSVACIONES ', 'SEGURO', 'ZAPATO ', 'PLAYERA '],
    p(1, 'ABELARDO JESUS FRANCO MEZA', 12345678909, '0314', 'FAMA810909HDFRZB09'),
    p(2, 'TERESA GUADALUPE IBARRA SOTO', 12345678910, '0315', 'IAST861010MDFBTR10'),
    p(3, 'LEOPOLDO MARTIN CANO RUIZ', 1234567891, '321', 'CARL771111HDFNZP11'),
    p(4, 'LEOPOLDO MARTIN CANO RUIZ', 1234567891, '321', 'CARL771111HDFNZP11'),                         // la misma persona dos veces
    p(5, 'MARISOL IVONNE CASTRO NAVA', 12345678902, '018', 'CANM850202MDFSVR02'),                       // cambió de planta
    [6, 'DOMINGA PILAR ACOSTA REY'],
  ];
  const V2 = excel('altas_v2.xlsx', [{ nombre: 'PLANTA NORTE ', filas: NORTE_2 }, { nombre: 'PLANTA SUR', filas: SUR_2 }]);
  r = await subir('tok-nomina', V2);
  ok(r.cuenta.nuevos === 1 && r.nuevos[0].nombre === 'GENARO ULISES PAREDES LARA' && r.nuevos[0].puesto === 'HSE', 'un nuevo: ' + r.nuevos.map(x => x.nombre).join(', '));
  const c2 = Object.fromEntries(r.cambios.map(x => [x.nombre, x.que]));
  ok(r.cuenta.cambian === 4 && /Nombre: OCTAVIO RENATO BELTRAN SOLIS → OCTAVIO RENATO BELTRAN SOLIZ/.test(c2['OCTAVIO RENATO BELTRAN SOLIZ'] || ''), 'el mismo número con el nombre corregido: cambia el nombre (' + c2['OCTAVIO RENATO BELTRAN SOLIZ'] + ')');
  ok(/Planta: PLANTA NORTE → PLANTA SUR/.test(c2['MARISOL IVONNE CASTRO NAVA'] || '') && /Puesto: HSE → LIMPIEZA/.test(c2['HILARIO TOMAS GALVAN ROSAS'] || '') && /N\.º: 306/.test(c2['CELIA MARGARITA ROBLES TAPIA'] || ''),
     'quien cambió de hoja cambia de planta, quien cambió de bloque cambia de puesto y a quien le faltaba el número se le pone');
  ok(r.cuenta.iguales === 3 && r.cuenta.de_baja === 1 && r.de_baja[0] === 'NORMA LETICIA ZAVALA PONCE' && r.repetidos === 1, '3 sin cambios, la dada de baja se avisa (no se reactiva) y la que viene dos veces cuenta una');
  const pr = r.problemas.map(x => x.texto + ' · ' + x.motivo).join(' || ');
  ok(r.total_problemas === 6 && /VIRGINIA ESTELA CORONA PAZ · El número 104 ya es de ROSALBA EDITH TREJO LUNA en la plataforma/.test(pr), 'un número que ya es de otra persona no se carga: ' + (r.problemas.find(x => /VIRGINIA/.test(x.texto)) || {}).motivo);
  ok(/BRAULIO ENRIQUE SALAS VEGA · El número 0315 está repetido con otra persona \(renglón 3 de «PLANTA SUR»\)/.test(pr) && /TERESA GUADALUPE IBARRA SOTO · El número 0315 está repetido con otra persona \(renglón 5 de «PLANTA NORTE»\)/.test(pr),
     'el mismo número con dos personas distintas en el archivo: no se carga ninguna de las dos');
  ok(/EUSEBIO RAUL MONTES VIDAL · N\.º 399 · Ya hay alguien con ese nombre y el número 305/.test(pr), 'mismo nombre con otro número: no se adivina si es la misma persona');
  ok((pr.match(/DOMINGA PILAR ACOSTA REY · Aparece más de una vez en el archivo/g) || []).length === 2, 'la misma persona en dos hojas y sin número: no se carga hasta aclararlo');
  ok(r.total_faltan === 1 && r.faltan[0] === 'JACINTO OMAR LEDESMA RIOS', 'quien ya no viene en el Excel se queda como está, y se avisa: ' + r.faltan.join(', '));
  ok(sinDatos(r), 'tampoco la revisión con cambios y problemas trae NSS, CURP ni las demás columnas');
  r = await subir('tok-admin', V2, 'aplicar');
  ok(r.status === 'success' && r.aplicado && /1 nuevo, 4 con cambios y 3 sin cambios\. 6 renglones no se cargaron/.test(r.message), 'Administración AVBA también carga: ' + r.message);
  ok(colab('OCTAVIO RENATO BELTRAN SOLIZ') === '007|PLANTA NORTE|CONTROL DE ACCESOS|1' && colab('OCTAVIO RENATO BELTRAN SOLIS') === null, 'el nombre corregido (la misma persona, no otra)');
  ok(colab('MARISOL IVONNE CASTRO NAVA') === '018|PLANTA SUR|CONTROL DE ACCESOS|1' && sql(`SELECT CONCAT(planta_anterior, '>', planta_nueva, '|', usuario) FROM asis_cambios_planta`) === `${NORTE}>${SUR}|admin`,
     'el cambio de planta queda en el historial (para las marcas hechas sin señal)');
  ok(colab('HILARIO TOMAS GALVAN ROSAS') === '220|PLANTA NORTE|LIMPIEZA|1' && colab('CELIA MARGARITA ROBLES TAPIA') === '306|PLANTA NORTE|LIMPIEZA|1' && colab('GENARO ULISES PAREDES LARA') === '307|PLANTA NORTE|HSE|1', 'puesto, número y el nuevo');
  ok(colab('NORMA LETICIA ZAVALA PONCE') === '221|PLANTA NORTE|HSE|0' && colab('JACINTO OMAR LEDESMA RIOS') === '105|PLANTA NORTE|CONTROL DE ACCESOS|1' && colab('ROSALBA EDITH TREJO LUNA') === '104|PLANTA NORTE|CONTROL DE ACCESOS|1',
     'no reactiva a la dada de baja ni da de baja a quien no viene; el 104 sigue siendo de Rosalba');
  ok(colab('VIRGINIA ESTELA CORONA PAZ') === null && colab('BRAULIO ENRIQUE SALAS VEGA') === null && colab('DOMINGA PILAR ACOSTA REY') === null && colab('EUSEBIO RAUL MONTES VIDAL') === '305|PLANTA NORTE|LIMPIEZA|1'
     && sql('SELECT COUNT(*) FROM asis_colaboradores') === '13', 'los renglones con problema no entraron: 13 colaboradores en total');

  // ── 4) A qué planta va cada hoja ──
  const OTRA = excel('otra.xlsx', [
    { nombre: 'ALMACEN', filas: [[null, 'NOMBRE', 'N.º de empleado', 'PUESTO'], [1, 'ANSELMO GABRIEL TOVAR RICO', '501', 'Montacarguista'], [2, 'JOVITA ELENA MARIN SOSA', '502', '']] },
    { nombre: 'VIEJA', oculta: true, filas: [[null, 'NOMBRE', 'N.º de empleado'], [1, 'RUTILIO ADAN PEÑA LEAL', '503']] },
    { nombre: 'BODEGA', filas: [[null, 'NOMBRE', 'N.º de empleado'], [1, 'ODILIA ROSA VERA LIRA', '504']] },
  ]);
  const BODEGA = (await post('ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'Bodega' })).id;
  await post('ASIS_PLANTA_GUARDAR', 'tok-nomina', { id: BODEGA, activo: false });                     // una planta cerrada con el nombre de una hoja
  r = await subir('tok-nomina', OTRA);
  ok(grupo(r, 'ALMACEN').destino.tipo === 'nueva' && grupo(r, 'ALMACEN').puede_nueva === true && r.nuevos.find(x => x.nombre === 'ANSELMO GABRIEL TOVAR RICO').puesto === 'MONTACARGUISTA',
     'una lista sencilla (NOMBRE, N.º de empleado, PUESTO) también sirve; su hoja es la planta');
  ok(grupo(r, 'VIEJA').destino.tipo === 'omitida' && /hoja oculta/.test(grupo(r, 'VIEJA').destino.motivo), 'una hoja oculta no se carga sola: ' + grupo(r, 'VIEJA').destino.motivo);
  ok(grupo(r, 'BODEGA').destino.tipo === 'cerrada' && /está cerrada/.test(grupo(r, 'BODEGA').destino.motivo) && grupo(r, 'BODEGA').puede_nueva === false && r.cuenta.nuevos === 2, 'una planta cerrada no recibe gente: ' + grupo(r, 'BODEGA').destino.motivo);
  r = await subir('tok-nomina', OTRA, 'aplicar');
  ok(r.status === 'error' && /BODEGA.*está cerrada/.test(r.message) && sql('SELECT COUNT(*) FROM asis_colaboradores') === '13', 'con una hoja sin planta donde cargarse no se guarda nada: ' + r.message);
  r = await subir('tok-nomina', OTRA, 'revisar', { ALMACEN: SUR, VIEJA: 0, BODEGA: 0 });
  ok(grupo(r, 'ALMACEN').destino.tipo === 'existente' && grupo(r, 'ALMACEN').destino.planta === 'PLANTA SUR' && r.nuevos.every(x => x.planta === 'PLANTA SUR') && grupo(r, 'BODEGA').destino.tipo === 'omitida', 'se puede mandar una hoja a una planta que ya existe');
  r = await subir('tok-nomina', OTRA, 'revisar', { ALMACEN: 999999, VIEJA: 0, BODEGA: 0 });
  ok(grupo(r, 'ALMACEN').destino.tipo === 'falta' && /ya no existe/.test(grupo(r, 'ALMACEN').destino.motivo), 'una planta que ya no existe: hay que elegir otra');
  r = await subir('tok-nomina', OTRA, 'aplicar', { ALMACEN: 0, VIEJA: 0, BODEGA: 0 });
  ok(r.status === 'error' && /nada que guardar/.test(r.message), 'sin cargar ninguna hoja no hay nada que guardar');
  r = await subir('tok-nomina', OTRA, 'aplicar', { ALMACEN: 'nueva', VIEJA: NORTE, BODEGA: 0 });
  ok(r.status === 'success' && r.aplicado && colab('ANSELMO GABRIEL TOVAR RICO') === '501|ALMACEN|MONTACARGUISTA|1' && colab('RUTILIO ADAN PEÑA LEAL') === '503|PLANTA NORTE||1' && colab('ODILIA ROSA VERA LIRA') === null,
     'crear la planta de una hoja, mandar otra a una planta que ya existe y no cargar la tercera: ' + r.message);

  // Quien ya está pasa a una planta que la misma carga crea (la hoja cambió de nombre): queda en la planta nueva, con su historial
  const UNA = n => [[null, 'CONTROL DE ACCESOS', 'NSS', 'N-ALTA', 'CURP'], ...n.map((x, i) => p(i + 1, x[0], 12345678950 + i, x[1], null))];
  r = await subir('tok-nomina', excel('renombrada.xlsx', [{ nombre: 'NORTE DOS', filas: UNA([['JACINTO OMAR LEDESMA RIOS', '105'], ['ZENAIDA FLOR CUEVAS HARO', '901']]) }]), 'aplicar');
  const DOS = +sql("SELECT IFNULL((SELECT id FROM asis_plantas WHERE nombre = 'NORTE DOS'), 0)");
  ok(r.status === 'success' && DOS > 0 && colab('JACINTO OMAR LEDESMA RIOS') === '105|NORTE DOS|CONTROL DE ACCESOS|1' && colab('ZENAIDA FLOR CUEVAS HARO') === '901|NORTE DOS|CONTROL DE ACCESOS|1'
     && sql(`SELECT COUNT(*) FROM asis_cambios_planta WHERE planta_anterior = ${NORTE} AND planta_nueva = ${DOS}`) === '1' && sql('SELECT COUNT(*) FROM asis_colaboradores WHERE planta_id = 0') === '0',
     'una hoja con otro nombre crea su planta y se lleva a quien ya estaba (con su renglón en el historial): ' + (r.message || ''));

  // ── 5) Un .csv: la planta sale de su columna, o se elige ──
  r = await subir('tok-nomina', csv('lista.csv', 'N.º de empleado,Nombre,Planta,Puesto\n601,SERAFIN LUIS BRAVO NIETO,Planta Norte,Vigilante\n602,PRISCILA ANA DURAN GIL,Patio,\n'), 'revisar', null, 'text/csv');
  ok(grupo(r, 'PLANTA NORTE').destino.tipo === 'existente' && grupo(r, 'PLANTA NORTE').por_columna === true && grupo(r, 'PATIO').destino.tipo === 'nueva' && r.cuenta.nuevos === 2, 'csv con columna PLANTA: cada quien a la suya (PATIO se crearía)');
  const SIN = csv('sin_planta.csv', 'Nombre;Número de empleado\nSERAFIN LUIS BRAVO NIETO;601\n');
  r = await subir('tok-nomina', SIN, 'aplicar', null, 'text/csv');
  ok(r.status === 'error' && /no dice la planta/.test(r.message) && grupo(r, '').destino.tipo === 'falta', 'csv sin planta: hay que elegirla (' + r.message + ')');
  r = await subir('tok-nomina', SIN, 'aplicar', { '': SUR }, 'text/csv');
  ok(r.status === 'success' && colab('SERAFIN LUIS BRAVO NIETO') === '601|PLANTA SUR||1', '…y con la planta elegida, se carga');
  // El mismo número escrito con otros ceros (Excel guardó la celda como número) y el mismo nombre: la misma persona
  r = await subir('tok-nomina', csv('ceros.csv', 'Nombre,N.º de empleado,Planta\nOCTAVIO RENATO BELTRAN SOLIZ,7,Planta Norte\nABELARDO JESUS FRANCO MEZA,314,Planta Sur\n'), 'revisar', null, 'text/csv');
  ok(r.cuenta.iguales === 2 && r.cuenta.nuevos === 0 && r.cuenta.cambian === 0 && r.total_problemas === 0,
     '«7» y «007» (o «314» y «0314») con el mismo nombre son la misma persona: sin cambios (conserva su número)');
  r = await subir('tok-nomina', csv('otro2.csv', 'Nombre,N.º de empleado,Planta\nXIMENA BERENICE OLMOS PARRA,7,Planta Norte\n'), 'revisar', null, 'text/csv');
  ok(r.cuenta.nuevos === 1 && r.total_problemas === 0, '…pero «7» con otro nombre es otra persona (el 007 es de Octavio): se carga como nueva');
  // El nombre de la planta se compara como lo compara la base (Ñ = N): no se intenta crear una planta que ya existe
  await post('ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'Cañada' });
  r = await subir('tok-nomina', csv('canada.csv', 'Nombre,N.º de empleado,Planta\nXIMENA BERENICE OLMOS PARRA,702,CANADA\n'), 'aplicar', null, 'text/csv');
  ok(r.status === 'success' && grupo(r, 'CANADA').destino.tipo === 'existente' && colab('XIMENA BERENICE OLMOS PARRA') === '702|CAÑADA||1', 'una hoja «CANADA» va a la planta «CAÑADA» que ya existe: ' + (r.message || ''));
  r = await subir('tok-nomina', csv('nada.csv', 'Fecha,Total\n2026-01-01,5\n'), 'revisar', null, 'text/csv');
  ok(r.status === 'error' && /No encontré colaboradores/.test(r.message), 'un archivo que no es una lista de personas: ' + r.message);

  // ── 6) Lo que no debe confundir a la carga ──
  // a) El mismo número con otra persona que comparte dos palabras del nombre: NO es la misma (no se le cambia el nombre)
  r = await subir('tok-nomina', csv('otro.csv', 'Nombre,N.º de empleado,Planta\nABELARDO JESUS TORRES LIMA,0314,Planta Sur\n'), 'revisar', null, 'text/csv');
  ok(r.cuenta.cambian === 0 && r.cuenta.nuevos === 0 && r.total_problemas === 1 && /El número 0314 ya es de ABELARDO JESUS FRANCO MEZA/.test(r.problemas[0].motivo),
     'mismo número, dos palabras en común y otros apellidos: es otra persona y no se carga (' + ((r.problemas[0] || {}).motivo || JSON.stringify(r.cuenta)) + ')');
  r = await subir('tok-nomina', csv('abreviado.csv', 'Nombre,N.º de empleado,Planta\nABELARDO FRANCO MEZA,0314,Planta Sur\n'), 'revisar', null, 'text/csv');
  ok(r.cuenta.cambian === 1 && r.total_problemas === 0, '…pero el mismo número con el nombre abreviado (todas sus palabras están en el otro) sí es la misma persona');
  r = await subir('tok-nomina', csv('dos.csv', 'Nombre,N.º de empleado,Planta\nHORTENSIA GUADALUPE IBARRA SOTO,950,Planta Sur\nHORTENSIA GUADALUPE MORENO DIAZ,950,Planta Sur\n'), 'revisar', null, 'text/csv');
  ok(r.total_problemas === 2 && r.repetidos === 0 && r.cuenta.nuevos === 0 && r.problemas.every(x => /El número 950 está repetido con otra persona/.test(x.motivo)), 'en el archivo, el mismo número con dos personas que comparten sus nombres de pila: no se carga ninguna');
  // b) Hojas con los títulos incompletos o en otro orden: nunca se toma el NSS por el nombre ni el CURP por el número
  const RAROS = excel('raros.xlsx', [{ nombre: 'PATIO', filas: [
    [null, 'LIMPIEZA', 'NSS', null, null, null, null, 'ZAPATO', 'PLAYERA'],            // el PRIMER bloque no trae todos los títulos
    p(1, 'AURELIO FIDEL NAVARRO CID', 12345678941, '801', 'NACA800101HDFVDR01'),
    [null, 'VIGILANCIA', 'IMSS', 'N-ALTA', 'CURP', 'OBSERVACIONES'],                    // «IMSS» en lugar de «NSS»
    p(1, 'BENITA CARMEN OSORIO LEAL', 12345678942, '802', 'OOLB810202MDFSLN02'),
    [2, 'CASIMIRO JOEL PRADO RUBIO', null, 'NO ALTA', null],                             // «NO ALTA» donde va el número: es su dato, no un título
    [null, 'JARDINERIA', null, 'N-ALTA', 'CURP'],                                        // no repite el título del NSS
    p(1, 'DELFINA IRMA QUIROZ VEGA', 12345678943, '803', 'QUVD820303MDFRGL03'),
    [2, 'EFRAIN SAUL REYNA TOLEDO', null, '804', null],                                  // sin NSS
    [null, 'ALMACEN', 'NSS', 'CURP', 'OBSERVACIONES'],                                   // sin columna de número: el CURP donde antes iba
    [1, 'FLORINDA LUZ SALGADO UGALDE', 12345678944, 'SAUF830404MDFLGL04', null],
  ] }]);
  r = await subir('tok-nomina', RAROS);
  const n6 = Object.fromEntries((r.nuevos || []).map(x => [x.nombre, x.numero + '|' + x.puesto]));
  ok(r.cuenta.nuevos === 6 && r.total_problemas === 0 && r.sin_leer.length === 0, 'títulos incompletos o distintos: se leen las 6 personas y ninguna se pierde (' + JSON.stringify(r.cuenta) + ')');
  ok(n6['AURELIO FIDEL NAVARRO CID'] === '801|LIMPIEZA' && n6['BENITA CARMEN OSORIO LEAL'] === '802|VIGILANCIA', 'el primer bloque sin todos sus títulos usa las columnas del siguiente; «IMSS» vale por «NSS»');
  ok(n6['CASIMIRO JOEL PRADO RUBIO'] === '|VIGILANCIA' && r.avisos.some(x => /NO ALTA/.test(x.motivo) && x.texto === 'CASIMIRO JOEL PRADO RUBIO'), '«NO ALTA» donde va el número no es un renglón de títulos: la persona se carga sin número, con aviso');
  ok(n6['DELFINA IRMA QUIROZ VEGA'] === '803|JARDINERIA' && n6['EFRAIN SAUL REYNA TOLEDO'] === '804|JARDINERIA', 'un bloque que no repite el título del NSS: los nombres siguen en su columna (también quien no tiene NSS)');
  ok(n6['FLORINDA LUZ SALGADO UGALDE'] === '|ALMACEN', 'un bloque sin columna de número: el CURP no se toma por el número');
  ok(sinDatos(r), 'y la respuesta no trae ningún NSS ni CURP');
  // …ni cuando el PRIMER bloque de la hoja no trae el título del NSS, o lo trae escrito de una forma que no se reconoce
  r = await subir('tok-nomina', excel('primero.xlsx', [
    { nombre: 'COCHERA', filas: [[null, 'JARDINERIA', null, 'N-ALTA', 'CURP', null, null, 'ZAPATO', 'PLAYERA'],
      p(1, 'JOAQUIN ELIAS ARANDA BRISEÑO', 12345678961, '821', 'AABJ800101HDFRRQ01'), [2, 'KARINA SOL BECERRA CANTU', null, '822', null], [3, 'LAZARO IVAN CEDILLO DAVILA']] },
    { nombre: 'TALLER', filas: [[null, 'MECANICA', 'No. SEGURO', 'N-ALTA', 'CURP'],
      p(1, 'MACARIO ABEL ESPARZA FARIAS', 12345678962, '823', 'EAFM810202HDFSRC02'), [2, 'NIEVES ALBA GALLEGOS HUERTA', null, '824', null]] },
  ]));
  const n7 = Object.fromEntries((r.nuevos || []).map(x => [x.nombre, x.numero + '|' + x.puesto]));
  ok(r.cuenta.nuevos === 5 && r.total_problemas === 0 && n7['JOAQUIN ELIAS ARANDA BRISEÑO'] === '821|JARDINERIA' && n7['KARINA SOL BECERRA CANTU'] === '822|JARDINERIA' && n7['LAZARO IVAN CEDILLO DAVILA'] === '|JARDINERIA',
     'el primer bloque sin el título del NSS: los nombres están donde dice el puesto, y nadie se pierde (' + JSON.stringify(r.cuenta) + ')');
  ok(n7['MACARIO ABEL ESPARZA FARIAS'] === '823|MECANICA' && n7['NIEVES ALBA GALLEGOS HUERTA'] === '824|MECANICA' && sinDatos(r), 'el NSS con un título que no se reconoce («No. SEGURO»): tampoco se toma por el nombre ni sale en la respuesta');
  // c) El libro guardado como «Open XML estricto»: se leen todas sus hojas, no sólo la primera
  r = await subir('tok-nomina', excel('estricto.xlsx', [{ nombre: 'PLANTA NORTE', filas: UNA([['GRACIELA INES TAPIA URIBE', '811']]) },
                                                       { nombre: 'PLANTA SUR', filas: UNA([['HERIBERTO NOE VALDEZ YAÑEZ', '812'], ['ISAURA PAZ ZAMORA ARCE', '813']]) }], true));
  ok(r.status === 'success' && r.grupos.length === 2 && grupo(r, 'PLANTA NORTE').personas === 1 && grupo(r, 'PLANTA SUR').personas === 2 && r.cuenta.nuevos === 3, 'libro «Open XML estricto»: sus dos hojas, cada una con su planta (' + (r.message || r.grupos.map(g => g.clave + ':' + g.personas).join(', ')) + ')');
  // d) La misma persona en dos hojas con su número escrito de dos formas («007» como texto y 7 como número): una sola
  r = await subir('tok-nomina', excel('ceros.xlsx', [{ nombre: 'PLANTA NORTE', filas: UNA([['OCTAVIO RENATO BELTRAN SOLIZ', '007']]) }, { nombre: 'PLANTA SUR', filas: UNA([['OCTAVIO RENATO BELTRAN SOLIZ', 7]]) }]));
  ok(r.repetidos === 1 && r.cuenta.nuevos === 0 && r.total_problemas === 0 && r.cuenta.cambian + r.cuenta.iguales === 1, 'la misma persona en dos hojas con «007» y «7»: cuenta una vez, no se carga dos veces (' + JSON.stringify(r.cuenta) + ')');

  console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
