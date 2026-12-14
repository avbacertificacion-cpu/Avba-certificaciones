// API: el perfil «Auxiliar» (AUXILIAR; sólo CDU, como el supervisor; cuidado 30). Pedido del usuario: «necesito poder crear un
// usuario que sea auxiliar, es decir, ese usuario solo podrá entrar a la pestaña para subir el Excel». Contra las dos plantas
// (tests/referencia/plantas.sh): en CDU existe y sólo sube el Excel (SharePoint y «Cargar Excel» con su revisión, también «Es la
// misma persona»), con sus guardas (un Excel más viejo, sin fecha, que no es la base de ingreso o con demasiadas personas nuevas no
// lo carga él), no baja NADA por descargar.php y cada carga queda en el historial (PADRON_CARGAS); en ATC el perfil no existe.
// Personas inventadas.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
const RAIZ = 'http://localhost:8796/';
const CDU = RAIZ + 'controlaccesos-cdu/api/index.php';
const ATC = RAIZ + 'controlaccesos/api/index.php';
const D = '/tmp/ca_auxiliar_prueba/';
const PASS = 'clave-auxiliar-1';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const get = async (api, accion, tok, q = {}, h = {}) => {
  const r = await fetch(api + '?' + new URLSearchParams({ ...q, action: accion }), { headers: { Authorization: 'Bearer ' + tok, ...h } });
  return Object.assign(await r.json().catch(() => ({})), { http: r.status });
};
const post = async (api, accion, tok, payload = {}, h = {}) => {
  const r = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}), ...h }, body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json().catch(() => ({})), { http: r.status });
};
const sql = (base, q) => execSync(`mysql --default-character-set=utf8mb4 -N -B ${base} -e ${JSON.stringify(q)}`).toString().trim();

/** Un Excel de la base de ingreso (con la columna de la inducción) guardado en `guardado` (UTC «…Z»; vacío: sin docProps/core.xml).
 *  `lista`: sin la inducción (no es la base de ingreso); `csv`: un .csv. */
function excel(ruta, guardado, filas, { lista = false, csv = false } = {}) {
  fs.mkdirSync(D, { recursive: true });
  if (csv) {
    fs.writeFileSync(ruta, ['CARNET,NOMBRE COMPLETO,EMPRESA,PUESTO,FECHA DE INDUCCION', ...filas.map(f => f.join(','))].join('\n') + '\n');
    return;
  }
  fs.writeFileSync(D + 'filas.json', JSON.stringify(filas));
  execSync(`python3 - "${ruta}" "${D}filas.json" "${guardado || ''}" "${lista ? 1 : ''}" <<'EOF'
import sys, json, re, zipfile, openpyxl
ruta, filas, guardado, lista = sys.argv[1], json.load(open(sys.argv[2])), sys.argv[3], sys.argv[4]
wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'GE Y SUS CONTRATISTAS'
ws.append(['CARNET', 'NOMBRE COMPLETO', 'EMPRESA', 'PUESTO'] + ([] if lista else ['FECHA DE INDUCCION']))
for r in filas: ws.append(r)
wb.save(ruta + '.tmp')
with zipfile.ZipFile(ruta + '.tmp') as a, zipfile.ZipFile(ruta, 'w', zipfile.ZIP_DEFLATED) as b:
    for i in a.infolist():
        d = a.read(i.filename)
        if i.filename == 'docProps/core.xml':
            if not guardado: continue
            d = re.sub(rb'(<dcterms:modified[^>]*>)[^<]*(</dcterms:modified>)', lambda m: m.group(1) + guardado.encode() + m.group(2), d)
        b.writestr(i, d)
EOF`);
  fs.rmSync(ruta + '.tmp', { force: true });
}
const cargar = async (api, tok, archivo, modo, extra = {}, h = {}) => {
  const fd = new FormData();
  fd.append('action', 'PADRON_IMPORTAR'); fd.append('modo', modo);
  if (archivo) fd.append('archivo', new Blob([fs.readFileSync(archivo)]), archivo.split('/').pop());
  for (const [k, v] of Object.entries(extra)) fd.append(k, typeof v === 'string' ? v : JSON.stringify(v));
  const r = await fetch(api, { method: 'POST', headers: { Authorization: 'Bearer ' + tok, ...h }, body: fd });
  return Object.assign(await r.json().catch(() => ({})), { http: r.status });
};
const IND = '15/11/2026';
const p = (n, nombre, emp = 'MONTAJES DEL GOLFO', puesto = 'SOLDADOR') => ['AVBA-' + String(n).padStart(4, '0'), nombre, emp, puesto, IND];
const BASE = [p(1, 'RAMIRO ESTEBAN VILLARREAL DUARTE'), p(2, 'LUCIA FERNANDA OCHOA MIRELES', 'MONTAJES DEL GOLFO', 'AYUDANTE'),
              p(3, 'NORMA ISELA TREVIÑO GARZA'), p(4, 'JOEL ARMANDO CASTRO PEÑA')];

// ══ ATC: el perfil no existe ════════════════════════════════════════════════════════════════════════════════════════════
let r = await post(ATC, 'CUENTA_CREAR', 'tok-admin', { usuario: 'aux.atc', nombre: 'AUXILIAR ATC', rol: 'AUXILIAR', password: PASS });
ok(r.status === 'error' && /no existe en la planta ATC/.test(r.message || ''), 'ATC: no se crea una cuenta de auxiliar: ' + r.message);
r = await get(ATC, 'CUENTAS_LISTAR', 'tok-admin');
ok(r.status === 'success' && !(r.perfiles_planta || []).includes('AUXILIAR') && !(r.perfiles_planta || []).includes('SUPERVISOR'), 'ATC: «perfiles_planta» no trae al auxiliar');
const idPlantaAtc = +sql('ca_prueba', "SELECT id FROM usuarios WHERE usuario='planta'");
r = await post(ATC, 'CUENTA_EDITAR', 'tok-admin', { id: idPlantaAtc, rol: 'AUXILIAR' });
ok(r.status === 'error' && sql('ca_prueba', `SELECT rol FROM usuarios WHERE id=${idPlantaAtc}`) === 'PLANTA', 'ATC: tampoco se le pone a una cuenta');
// ATC no cambia: su carga no se anota en el historial (personal_cargas) ni Personal y permisos lo enseña
excel(D + 'atc.xlsx', '2026-11-20T15:00:00Z', [['00011', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO', 'SOLDADOR', IND]]);
r = await cargar(ATC, 'tok-admin', D + 'atc.xlsx', 'aplicar');
ok(r.status === 'success', 'ATC: Administración carga su Excel como siempre: ' + r.message);
r = await get(ATC, 'PADRON_CARGAS', 'tok-admin');
ok(r.status === 'success' && Array.isArray(r.cargas) && r.cargas.length === 0 && r.disponible === false &&
   sql('ca_prueba', "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'ca_prueba' AND table_name = 'personal_cargas'") === '0',
   'ATC: la carga no queda en un historial (PADRON_CARGAS vacío, sin la tabla personal_cargas): «Últimas cargas de la base» no sale');

// ══ CDU: la cuenta ═══════════════════════════════════════════════════════════════════════════════════════════════════════
r = await get(CDU, 'CUENTAS_LISTAR', 'tok-admin');
ok(r.status === 'success' && (r.perfiles_planta || []).join() === 'SUPERVISOR,AUXILIAR', 'CDU: «perfiles_planta» trae al supervisor y al auxiliar');
r = await post(CDU, 'CUENTA_CREAR', 'tok-admin', { usuario: 'aux.base', nombre: 'MARIELA AUXILIAR DE PRUEBA', rol: 'AUXILIAR', password: PASS });
ok(r.status === 'success', 'CDU: Administración crea la cuenta del auxiliar: ' + r.message);
r = await post(CDU, 'LOGIN', '', { usuario: 'aux.base', password: PASS });
ok(r.status === 'success' && r.rol === 'AUXILIAR' && !r.llave_envio, 'CDU: inicia sesión como auxiliar, sin llave de subida');
const TOK = r.token;
r = await post(ATC, 'LOGIN', '', { usuario: 'aux.base', password: PASS });
ok(r.status === 'error' && r.codigo === 'OTRA_PLANTA' && r.planta === 'cdu', 'Desde ATC: la cuenta es de CDU (OTRA_PLANTA)');
r = await get(CDU, 'SESION', TOK);
ok(r.status === 'success' && r.rol === 'AUXILIAR' && r.nombre_rol === 'Auxiliar · carga de la base del personal' && !('base_personal' in r) &&
   r.carga && r.carga.ids_automaticos === true && r.carga.sharepoint === true, 'CDU: SESION trae «carga» (IDs automáticos, SharePoint) y no cuántas personas hay');

// ══ Lo permitido ═══════════════════════════════════════════════════════════════════════════════════════════════════════
// La primera carga (base vacía) la hace Administración
excel(D + 'b1.xlsx', '2026-12-05T16:00:00Z', BASE);
r = await cargar(CDU, TOK, D + 'b1.xlsx', 'revisar');
ok(r.status === 'success' && /vacía/.test(r.bloqueo_auxiliar || ''), 'CDU: con la base vacía, la revisión dice que la primera carga la hace Administración');
r = await cargar(CDU, TOK, D + 'b1.xlsx', 'aplicar');
ok(r.status === 'error' && r.codigo === 'AUXILIAR' && sql('ca_prueba_cdu', 'SELECT COUNT(*) FROM personal') === '0', 'CDU: …y no la carga');
r = await cargar(CDU, 'tok-admin', D + 'b1.xlsx', 'aplicar');
ok(r.status === 'success' && r.aplicado && sql('ca_prueba_cdu', 'SELECT COUNT(*) FROM personal') === '4', 'CDU: Administración carga la primera base');

const ENLACE = 'https://contoso.sharepoint.com/:x:/s/Ingreso/EaBcDeFgHiJkLmNoPqRsTuVw?e=Xy12Ab';
r = await post(CDU, 'SP_ENLACE_GUARDAR', TOK, { enlace: ENLACE });
ok(r.status === 'success' && r.enlace === ENLACE && sql('ca_prueba_cdu', "SELECT valor FROM ca_ajustes WHERE clave='sp_enlace_por'") === 'MARIELA AUXILIAR DE PRUEBA',
   'CDU: el auxiliar guarda el enlace de SharePoint (queda con su nombre)');
r = await get(CDU, 'SP_ENLACE', TOK);
ok(r.status === 'success' && r.disponible && r.enlace === ENLACE && r.ultimo_guardado === '2026-12-05 10:00:00', 'CDU: el auxiliar ve la tarjeta de SharePoint');

// Una base más nueva con una persona nueva y un cambio de puesto: la carga
excel(D + 'b2.xlsx', '2026-12-07T16:00:00Z', [...BASE.slice(0, 3), p(4, 'JOEL ARMANDO CASTRO PEÑA', 'MONTAJES DEL GOLFO', 'SUPERVISOR'), p(5, 'OSCAR IVAN PALOMARES LEAL')]);
r = await cargar(CDU, TOK, D + 'b2.xlsx', 'revisar', { origen: 'sharepoint' });
ok(r.status === 'success' && !r.bloqueo_auxiliar && r.cuenta.nuevos === 1 && r.cuenta.cambian === 1, 'CDU: el auxiliar revisa: 1 nueva y 1 con cambios, sin bloqueo');
ok(!(r.no_vienen && r.no_vienen.puede_pedir), 'CDU: al auxiliar no se le ofrece marcar a muchos «no viene»');
r = await cargar(CDU, TOK, D + 'b2.xlsx', 'aplicar', { origen: 'sharepoint', marcar_no_vienen: '1' });
ok(r.status === 'success' && r.aplicado, 'CDU: …y la carga: ' + r.message);
ok(sql('ca_prueba_cdu', "SELECT actualizado_por FROM personal WHERE clave='5'") === 'MARIELA AUXILIAR DE PRUEBA', 'CDU: la persona nueva queda «actualizada por» el auxiliar');
let h = sql('ca_prueba_cdu', "SELECT CONCAT_WS('|', usuario, rol, origen, archivo, excel_guardado, LENGTH(huella)) FROM personal_cargas ORDER BY id DESC LIMIT 1");
ok(h === 'aux.base|AUXILIAR|sharepoint|b2.xlsx|2026-12-07 10:00:00|64', 'CDU: el historial guarda quién, su perfil, de dónde, el archivo, cuándo se guardó y su huella: ' + h);
ok(sql('ca_prueba_cdu', "SELECT COUNT(*) FROM personal_cargas WHERE rol='ADMIN' AND origen='excel'") === '1', 'CDU: la carga de Administración también quedó (origen «excel»)');

// «Es la misma persona»: el carnet AVBA-0003 trae otro nombre (no es una corrección): se detiene. Desde el 14/12/2026 el auxiliar
// también lo aprueba (pedido del usuario: «si no coinciden los nombres y esa persona determina que son el mismo individuo, deberá
// poder aceptar ese cambio antes de cargar la base»); queda en el historial con su nombre
excel(D + 'b3.xlsx', '2026-12-08T16:00:00Z', [...BASE.slice(0, 2), p(3, 'GRISELDA PAOLA RENTERIA ACUÑA'), p(4, 'JOEL ARMANDO CASTRO PEÑA', 'MONTAJES DEL GOLFO', 'SUPERVISOR'), p(5, 'OSCAR IVAN PALOMARES LEAL')]);
r = await cargar(CDU, TOK, D + 'b3.xlsx', 'revisar');
let det = (r.problemas || []).find(x => /AVBA-0003/.test(x.motivo || ''));
ok(r.status === 'success' && r.ids_otra_persona === 1 && det && det.misma && det.misma.c === '3' && !/avísale a Administración/.test(det.motivo),
   'CDU: el renglón con el carnet de otra persona se detiene y, también al auxiliar, trae «Es la misma persona»: «' + (det && det.motivo) + '»');
// …con otros nombres de los que le enseñó la revisión, no vale (la base o el archivo cambiaron)
r = await cargar(CDU, TOK, D + 'b3.xlsx', 'aplicar', { misma_persona: [{ c: '3', antes: 'OTRO NOMBRE CUALQUIERA', ahora: 'GRISELDA PAOLA RENTERIA ACUÑA' }] });
ok(sql('ca_prueba_cdu', "SELECT nombre FROM personal WHERE clave='3'") === 'NORMA ISELA TREVIÑO GARZA' && !(r.misma_persona || []).length,
   'CDU: con un nombre de la base que no es el de la revisión no se aplica: AVBA-0003 sigue siendo de NORMA ISELA TREVIÑO GARZA');
r = await cargar(CDU, TOK, D + 'b3.xlsx', 'revisar', { misma_persona: [{ c: det.misma.c, antes: det.misma.antes, ahora: det.misma.ahora }] });
ok(r.status === 'success' && (r.misma_persona || []).length === 1 && !(r.problemas || []).some(x => /AVBA-0003/.test(x.motivo || '')),
   'CDU: marcada, la revisión del auxiliar la pasa a «La misma persona, con el nombre corregido»');
r = await cargar(CDU, TOK, D + 'b3.xlsx', 'aplicar', { misma_persona: [{ c: det.misma.c, antes: det.misma.antes, ahora: det.misma.ahora }] });
ok(r.status === 'success' && r.aplicado && sql('ca_prueba_cdu', "SELECT nombre FROM personal WHERE clave='3'") === 'GRISELDA PAOLA RENTERIA ACUÑA',
   'CDU: el auxiliar lo aprueba y se carga con el nombre corregido: ' + r.message);
ok(/se le corrigió el nombre \(la misma persona\)/.test(r.message || ''), 'CDU: el mensaje lo dice');
h = JSON.parse(sql('ca_prueba_cdu', "SELECT resumen FROM personal_cargas ORDER BY id DESC LIMIT 1"));
let quien = sql('ca_prueba_cdu', "SELECT CONCAT_WS('|', usuario, rol) FROM personal_cargas ORDER BY id DESC LIMIT 1");
ok(quien === 'aux.base|AUXILIAR' && h.misma_persona && h.misma_persona.length === 1 && h.misma_persona[0].carnet === 'AVBA-0003' && h.misma_persona[0].ahora === 'GRISELDA PAOLA RENTERIA ACUÑA',
   'CDU: el historial dice quién la aprobó (el auxiliar) y qué «misma persona» (carnet, antes y ahora)');
// La copia automática de Drive sigue sin aprobarla sola (solo_seguro: al auxiliar ni se le acepta)
r = await cargar(CDU, TOK, D + 'b3.xlsx', 'revisar', { solo_seguro: '1' });
ok(r.status !== 'success', 'CDU: el auxiliar no puede pedir la carga «sólo lo seguro» (la de la copia de Drive)');

// (revisión) Cambiar la EMPRESA de alguien a AVBA lo volvería «personal de AVBA»: entra en verde sin IMSS ni SUA. El auxiliar no lo carga
excel(D + 'exenta.xlsx', '2026-12-08T18:00:00Z', [...BASE.slice(0, 2), p(3, 'GRISELDA PAOLA RENTERIA ACUÑA'), p(4, 'JOEL ARMANDO CASTRO PEÑA', 'AVBA INSPECTIONS', 'SUPERVISOR'), p(5, 'OSCAR IVAN PALOMARES LEAL')]);
r = await cargar(CDU, TOK, D + 'exenta.xlsx', 'revisar');
det = (r.problemas || []).find(x => /^00004 · JOEL/.test(x.texto || ''));
ok(r.status === 'success' && det && /Cambia de empresa: MONTAJES DEL GOLFO → AVBA INSPECTIONS \(pasaría a ser personal de AVBA/.test(det.motivo) && /Administración AVBA/.test(det.motivo),
   'Auxiliar: el cambio de empresa a AVBA de quien ya está no se carga y dice por qué: «' + (det && det.motivo) + '»');
r = await cargar(CDU, TOK, D + 'exenta.xlsx', 'aplicar');
ok(r.status === 'success' && sql('ca_prueba_cdu', "SELECT empresa FROM personal WHERE clave='4'") === 'MONTAJES DEL GOLFO', '…al cargar, su empresa sigue siendo MONTAJES DEL GOLFO');
r = await cargar(CDU, 'tok-admin', D + 'exenta.xlsx', 'aplicar', { solo_seguro: '1' });
ok(r.status === 'success' && (r.retenidos || []).some(x => x.tipo === 'exenta' && x.codigo === '00004') && sql('ca_prueba_cdu', "SELECT empresa FROM personal WHERE clave='4'") === 'MONTAJES DEL GOLFO',
   'La copia automática de Drive tampoco: lo deja para revisar (tipo «exenta»)');
r = await cargar(CDU, 'tok-admin', D + 'exenta.xlsx', 'revisar');
ok(r.status === 'success' && !(r.problemas || []).some(x => /Cambia de empresa/.test(x.motivo || '')) && (r.cambios || []).some(x => /Empresa: MONTAJES DEL GOLFO → AVBA INSPECTIONS/.test(x.que)),
   'Administración sí lo puede cargar (sale en «Con cambios», como siempre)');

// El historial: ADMIN y PLANTA lo ven; el auxiliar no
r = await get(CDU, 'PADRON_CARGAS', 'tok-admin');
const roles = (r.cargas || []).map(c => c.rol + ':' + c.origen).join(',');
ok(r.status === 'success' && roles === 'ADMIN:drive_auto,AUXILIAR:excel,AUXILIAR:excel,AUXILIAR:excel,AUXILIAR:sharepoint,ADMIN:excel' && r.cargas[1].auxiliar === true &&
   r.cargas[1].nombre === 'MARIELA AUXILIAR DE PRUEBA' && r.cargas[4].resumen.nuevos === 1, 'CDU: PADRON_CARGAS (Administración): las 6 cargas, la más nueva primero (' + roles + ')');
r = await get(CDU, 'PADRON_CARGAS', 'tok-planta');
ok(r.status === 'success' && r.cargas.length === 6, 'CDU: el administrador de la planta también lo ve');
r = await get(CDU, 'PADRON_CARGAS', 'tok-punto1');
ok(r.http === 403 || r.status === 'error', 'CDU: el guardia no');

// La contraseña
r = await post(CDU, 'CAMBIAR_MI_CONTRASENA', TOK, { actual: PASS, nueva: PASS + 'x' });
ok(r.status === 'success', 'CDU: el auxiliar cambia su contraseña');

// ══ Las guardas del auxiliar (Administración sí puede) ════════════════════════════════════════════════════════════════
// Un Excel más viejo que el último que se cargó
excel(D + 'viejo.xlsx', '2026-12-06T16:00:00Z', [...BASE, p(6, 'ANDREA SOFIA MALDONADO RIOS')]);
r = await cargar(CDU, TOK, D + 'viejo.xlsx', 'revisar');
ok(r.status === 'success' && r.excel_mas_viejo && /más viejo/.test(r.bloqueo_auxiliar || ''), 'Guarda: un Excel más viejo: la revisión lo dice (' + r.bloqueo_auxiliar + ')');
r = await cargar(CDU, TOK, D + 'viejo.xlsx', 'aplicar');
ok(r.status === 'error' && r.codigo === 'AUXILIAR' && /Administración/.test(r.message) && sql('ca_prueba_cdu', "SELECT COUNT(*) FROM personal WHERE clave='6'") === '0', '…y no lo carga');
// Sin la fecha en que se guardó (un .csv, o un .xlsx sin docProps/core.xml)
excel(D + 'base.csv', '', [...BASE, p(6, 'ANDREA SOFIA MALDONADO RIOS')], { csv: true });
r = await cargar(CDU, TOK, D + 'base.csv', 'aplicar');
ok(r.status === 'error' && r.codigo === 'AUXILIAR' && /cuándo se guardó/.test(r.message), 'Guarda: un .csv (sin fecha) no lo carga: ' + r.message);
excel(D + 'sinfecha.xlsx', '', [...BASE, p(6, 'ANDREA SOFIA MALDONADO RIOS')]);
r = await cargar(CDU, TOK, D + 'sinfecha.xlsx', 'revisar');
ok(/cuándo se guardó/.test(r.bloqueo_auxiliar || ''), 'Guarda: un .xlsx sin su fecha de guardado tampoco');
// No es la base de ingreso (sólo nombres): con IDs automáticos les pondría un ID nuevo a todos
excel(D + 'lista.xlsx', '2026-12-09T16:00:00Z', [['', 'PERSONA NUEVA UNO DE PRUEBA', 'X', 'Y'], ['', 'PERSONA NUEVA DOS DE PRUEBA', 'X', 'Y']], { lista: true });
r = await cargar(CDU, TOK, D + 'lista.xlsx', 'aplicar');
ok(r.status === 'error' && r.codigo === 'AUXILIAR' && /no es la base de ingreso/.test(r.message) && sql('ca_prueba_cdu', 'SELECT COUNT(*) FROM personal') === '5',
   'Guarda: una lista sin requisitos (no es la base de ingreso) no la carga');
// Demasiadas personas nuevas de golpe (la regla de la copia de Drive: más de max(30, 10 %))
const muchos = [...BASE];
for (let i = 10; i < 45; i++) muchos.push(p(i, 'PERSONA INVENTADA NUMERO ' + ['UNO', 'DOS', 'TRES', 'CUATRO', 'CINCO', 'SEIS', 'SIETE'][i % 7] + ' ' + 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[i % 26] + 'ARCIA ' + i));
excel(D + 'muchos.xlsx', '2026-12-09T16:00:00Z', muchos);
r = await cargar(CDU, TOK, D + 'muchos.xlsx', 'revisar');
ok(/personas nuevas de golpe/.test(r.bloqueo_auxiliar || '') && r.cuenta.nuevos === 35, 'Guarda: 35 personas nuevas de golpe: ' + r.bloqueo_auxiliar);
r = await cargar(CDU, TOK, D + 'muchos.xlsx', 'aplicar');
ok(r.status === 'error' && r.codigo === 'AUXILIAR', '…no las carga');
r = await cargar(CDU, 'tok-admin', D + 'muchos.xlsx', 'revisar');
ok(r.status === 'success' && !('bloqueo_auxiliar' in r), 'Administración: la misma revisión, sin bloqueo');
// La copia de Drive: sólo Administración y la planta
r = await cargar(CDU, TOK, null, 'revisar', { copia_drive: '1' });
ok(r.status === 'error' && /Drive/.test(r.message), 'El auxiliar no revisa ni carga las copias de Drive: ' + r.message);
r = await cargar(CDU, TOK, D + 'b3.xlsx', 'aplicar', { solo_seguro: '1' });
ok(r.status === 'error', 'El auxiliar no carga «sólo lo seguro» (la copia automática)');
// (revisión) La fecha de guardado la escribe el propio archivo: una en el futuro no deja bloqueados a los demás
const ESTADO = [...BASE.slice(0, 2), p(3, 'GRISELDA PAOLA RENTERIA ACUÑA'), p(4, 'JOEL ARMANDO CASTRO PEÑA', 'MONTAJES DEL GOLFO', 'SUPERVISOR'), p(5, 'OSCAR IVAN PALOMARES LEAL')];
excel(D + 'futuro.xlsx', new Date(Date.now() + 23 * 3600e3).toISOString().slice(0, 19) + 'Z', ESTADO);
r = await cargar(CDU, TOK, D + 'futuro.xlsx', 'revisar');
ok(/después de la hora de ahora/.test(r.bloqueo_auxiliar || ''), 'Guarda: un Excel que dice que se guardó dentro de 23 h no lo carga el auxiliar: ' + r.bloqueo_auxiliar);
r = await cargar(CDU, TOK, D + 'futuro.xlsx', 'aplicar');
ok(r.status === 'error' && r.codigo === 'AUXILIAR', '…y no lo carga');
const anotada = sql('ca_prueba_cdu', "SELECT valor FROM ca_ajustes WHERE clave='excel_guardado_cargado'");
r = await cargar(CDU, 'tok-admin', D + 'futuro.xlsx', 'aplicar');
ok(r.status === 'success' && sql('ca_prueba_cdu', "SELECT valor FROM ca_ajustes WHERE clave='excel_guardado_cargado'") === anotada,
   'Administración sí lo carga, pero esa fecha en el futuro no se anota (sigue la del último: ' + anotada + ')');
excel(D + 'hace1h.xlsx', new Date(Date.now() - 3600e3).toISOString().slice(0, 19) + 'Z', ESTADO);
r = await cargar(CDU, TOK, D + 'hace1h.xlsx', 'revisar');
ok(r.status === 'success' && !r.excel_mas_viejo && !r.bloqueo_auxiliar, '…así un Excel guardado hace 1 hora no sale «más viejo» y el auxiliar lo carga');
// La hoja ORDENADA (pasó el 14/12/2026: la hoja PARO del cliente se ordenó de la A a la Z y su columna CARNET, una fórmula, le
// cambió el número a casi todos). Aquí: alguien agregó a ANA arriba y ordenó; RAMIRO (AVBA-0001) quedó con el AVBA-0006, que la base
// no tiene, y su AVBA-0001 lo trae ANA. Antes RAMIRO se cargaba otra vez, repetido, con el 0006
const hace30 = new Date(Date.now() - 1800e3).toISOString().slice(0, 19) + 'Z';
const ANA = 'ANA KAREN GUTIERREZ SOLIS';
excel(D + 'ordenada.xlsx', hace30, [p(1, ANA), p(2, 'GRISELDA PAOLA RENTERIA ACUÑA'), p(3, 'JOEL ARMANDO CASTRO PEÑA', 'MONTAJES DEL GOLFO', 'SUPERVISOR'),
                                     p(4, 'LUCIA FERNANDA OCHOA MIRELES', 'MONTAJES DEL GOLFO', 'AYUDANTE'), p(5, 'OSCAR IVAN PALOMARES LEAL'),
                                     p(6, 'RAMIRO ESTEBAN VILLARREAL DUARTE')]);
r = await cargar(CDU, TOK, D + 'ordenada.xlsx', 'revisar');
const ram = (r.problemas || []).find(x => x.reorden);
ok(r.status === 'success' && r.hoja_reordenada && r.hoja_reordenada.renglones === 5 && r.hoja_reordenada.otro_numero === 1 && r.otro_numero === 1 &&
   r.ids_otra_persona === 4 && r.cuenta.nuevos === 0 && /parece ordenada o con renglones movidos: 5 renglones/.test(r.bloqueo_auxiliar || '') &&
   r.hoja_reordenada.hojas[0].hoja === 'GE Y SUS CONTRATISTAS',
   'Hoja ordenada: la revisión lo dice (5 renglones con un carnet que no es el suyo, 1 con otro número) y el auxiliar no la carga: ' + (r.bloqueo_auxiliar || '').slice(0, 90));
ok(ram && /RAMIRO/.test(ram.texto) && /Ya está en la base con el carnet AVBA-0001 y este renglón le pone el AVBA-0006, y el AVBA-0001 lo trae en este Excel otra persona \(ANA KAREN/.test(ram.motivo) &&
   /avísale a Administración AVBA/.test(ram.motivo),
   'RAMIRO no se carga otra vez con el AVBA-0006 (ya está con el AVBA-0001): ' + (ram && ram.motivo));
r = await cargar(CDU, TOK, D + 'ordenada.xlsx', 'aplicar');
ok(r.status === 'error' && r.codigo === 'AUXILIAR' && /parece ordenada/.test(r.message), '…y no la carga: ' + r.message.slice(0, 60));
r = await cargar(CDU, 'tok-admin', D + 'ordenada.xlsx', 'revisar');
ok(r.status === 'success' && !r.bloqueo_auxiliar && r.hoja_reordenada && /cámbiale el ID en «Personal y permisos»/.test(((r.problemas || []).find(x => x.reorden) || {}).motivo || ''),
   'Administración: la misma revisión con el aviso de la hoja ordenada (sin bloqueo)');
// …aun si la aprueba con la casilla «Es la misma persona» en todos, el aviso sigue (con la hoja ordenada, esa casilla pasaría cada carnet a otra persona)
const todos = (r.problemas || []).filter(x => x.misma).map(x => x.misma);
r = await cargar(CDU, TOK, D + 'ordenada.xlsx', 'revisar', { misma_persona: todos.map(m => ({ c: m.c, antes: m.antes, ahora: m.ahora })) });
ok(todos.length === 4 && r.status === 'success' && (r.misma_persona || []).length === 4 && /parece ordenada/.test(r.bloqueo_auxiliar || ''),
   '…y si el auxiliar marca «Es la misma persona» en los 4, la hoja sigue bloqueada');
r = await cargar(CDU, 'tok-admin', D + 'ordenada.xlsx', 'aplicar');
ok(r.status === 'success' && sql('ca_prueba_cdu', "SELECT COUNT(*) FROM personal WHERE nombre='RAMIRO ESTEBAN VILLARREAL DUARTE'") === '1' &&
   sql('ca_prueba_cdu', "SELECT COUNT(*) FROM personal WHERE clave IN ('6')") === '0' && sql('ca_prueba_cdu', "SELECT nombre FROM personal WHERE clave='1'") === 'RAMIRO ESTEBAN VILLARREAL DUARTE',
   'Si Administración la carga de todos modos: nadie queda repetido y el AVBA-0001 sigue siendo de RAMIRO');
// Un solo renglón así (le dieron otro carnet, o se movió un renglón): no se carga ese renglón, pero el archivo no se bloquea
excel(D + 'uno.xlsx', hace30, [...ESTADO.slice(1), p(6, 'RAMIRO ESTEBAN VILLARREAL DUARTE'), p(1, ANA)]);
r = await cargar(CDU, TOK, D + 'uno.xlsx', 'revisar');
ok(r.status === 'success' && !r.hoja_reordenada && !r.bloqueo_auxiliar && r.otro_numero === 1 && r.ids_otra_persona === 1 && r.cuenta.nuevos === 0,
   'Un solo renglón con otro número: no se carga ese renglón (ni el de ANA en el AVBA-0001), sin bloquear el archivo');

// ══ Todo lo demás: 403 ═════════════════════════════════════════════════════════════════════════════════════════════════
const NO_GET = ['PADRON_LISTAR', 'PADRON_FICHA', 'PADRON_FALTANTES', 'PADRON_CAJA', 'PADRON_CARGAS', 'CURSOS_CAJA', 'CURSOS_PERSONA',
                'DRIVE_ESTADO', 'QR_ETIQUETAS', 'ACCESOS_PERSONA', 'PERSONA_EN_LINEA', 'VETOS_LISTAR', 'LISTAR_ACCESOS', 'ACCESOS_COPIA',
                'ACCESOS_EN_PLANTA', 'ACCESOS_ALERTAS_16H', 'ACCESOS_TARJETA_REGLAS', 'TABLERO', 'MEDICO_LISTAR', 'MEDICO_TABLERO', 'ASIS_INICIO',
                'ASIS_TURNOS', 'CUENTAS_LISTAR', 'VISTA_PERFILES', 'SUP_ENLACE', 'OMITIDOS_LISTAR', 'APP_DIAGNOSTICOS', 'LISTAR_ACCESOS_LUGARES'];
const NO_POST = ['PADRON_EXCEL', 'PADRON_GUARDAR', 'PADRON_ELIMINAR', 'PERMISOS_IMPORTAR', 'PERMISO_AGREGAR', 'PERMISO_QUITAR', 'DRIVE_CLAVE',
                 'DRIVE_PAUSA', 'PERSONA_FOTO', 'PERSONA_FOTO_QUITAR', 'VETO_AGREGAR', 'VETO_QUITAR', 'ACCESO_REGISTRAR', 'ACCESO_INCIDENCIA',
                 'ACCESO_OBSERVACION', 'ACCESO_TEMPORAL', 'ACCESOS_PDF', 'TABLERO_EXCEL', 'TABLERO_PDF', 'LLAVE_ENVIO', 'CUENTA_CREAR',
                 'CUENTA_EDITAR', 'SUP_ENLACE_NUEVO', 'OMITIR', 'MEDICO_REGISTRAR', 'ASIS_MARCAR', 'SUP_INCIDENCIA', 'VERIFICAR_MI_CONTRASENA'];
let malos = [];
for (const a of NO_GET) { const x = await get(CDU, a, TOK); if (x.http !== 403 || x.message !== 'Esta cuenta sólo carga el Excel de la base del personal.') malos.push(a + ':' + x.http); }
for (const a of NO_POST) { const x = await post(CDU, a, TOK, {}); if (x.http !== 403 || x.message !== 'Esta cuenta sólo carga el Excel de la base del personal.') malos.push(a + ':' + x.http); }
ok(!malos.length, 'Todo lo demás (' + (NO_GET.length + NO_POST.length) + ' acciones) responde 403 «Esta cuenta sólo carga el Excel de la base del personal.»' + (malos.length ? ': ' + malos.join(', ') : ''));
r = await post(CDU, 'APP_DIAGNOSTICO', TOK, { reportes: [] });
ok(r.http === 200, 'APP_DIAGNOSTICO sí (la app de CDU puede abrir su página)');

// ══ descargar.php: NADA ════════════════════════════════════════════════════════════════════════════════════════════════
// (algo real que bajar: una foto de permiso de Administración)
const fd = new FormData();
fd.append('action', 'PERMISO_AGREGAR'); fd.append('codigo', '00001'); fd.append('tipos', 'HERRAMIENTA'); fd.append('detalle', 'MANGUERA HIDRAULICA'); fd.append('uid', 'aux-perm-1');
fd.append('foto', new Blob([Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACv/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AN//Z', 'base64')], { type: 'image/jpeg' }), 'pase.jpg');
r = await (await fetch(CDU, { method: 'POST', headers: { Authorization: 'Bearer tok-admin' }, body: fd })).json();
const idPerm = +sql('ca_prueba_cdu', "SELECT COALESCE(MAX(id),0) FROM personal_permisos");
ok(idPerm > 0, 'Hay un permiso con foto para probar las descargas');
const DESC = RAIZ + 'controlaccesos-cdu/descargar.php';
const tipos = [`permiso_foto&id=${idPerm}`, `permiso_foto&id=${idPerm}&m=1`, `permiso_foto&id=${idPerm}&que=equipo`, 'acceso_foto&id=1', 'incidencia_foto&id=1',
               'persona_foto&id=1', 'accesos_pdf&f=x.pdf', 'personal&f=x.xlsx', 'drive&id=1', 'reporte&f=TABLERO_x.xlsx', 'asistencia&f=x.xlsx', 'otra'];
malos = [];
for (const t of tipos) {
  const x = await fetch(DESC + '?tipo=' + t + '&token=' + encodeURIComponent(TOK));
  if (x.status !== 403) malos.push(t + ':' + x.status);
}
ok(!malos.length, 'descargar.php: el auxiliar no baja nada (' + tipos.length + ' tipos, 403)' + (malos.length ? ': ' + malos.join(', ') : ''));
let x = await fetch(DESC + `?tipo=permiso_foto&id=${idPerm}&token=tok-admin`);
ok(x.status === 200, 'descargar.php: Administración sí baja esa foto (la lista blanca no cambia a los demás)');
x = await fetch(DESC + `?tipo=permiso_foto&id=${idPerm}&token=tok-punto1`);
ok(x.status === 200, 'descargar.php: el guardia también, como siempre');
x = await fetch(DESC + `?tipo=permiso_foto&id=${idPerm}&token=tok-cliente`);
ok(x.status === 403, 'descargar.php: el cliente no, como siempre');

// ══ La vista previa (Administración, CDU) ═══════════════════════════════════════════════════════════════════════════════
r = await get(CDU, 'VISTA_PERFILES', 'tok-admin');
ok(r.status === 'success' && r.perfiles.map(q => q.rol).join() === 'ACCESOS,PLANTA,CLIENTE,AVBA,MEDICO,ASISTENCIA,NOMINA,SUPERVISOR,AUXILIAR' &&
   r.perfiles.at(-1).cuentas.some(c => c.usuario === 'aux.base') && r.acciones.includes('PADRON_IMPORTAR'), 'Vista previa: el auxiliar es el 9.º perfil, con su cuenta');
const VP = { 'X-Vista-Previa': 'rol:AUXILIAR' };
r = await get(CDU, 'SESION', 'tok-admin', {}, VP);
ok(r.status === 'success' && r.rol === 'AUXILIAR' && r.vista_previa && r.carga, 'Vista previa: SESION como el auxiliar');
r = await cargar(CDU, 'tok-admin', D + 'b3.xlsx', 'revisar', {}, VP);
ok(r.status === 'success' && r.cuenta, 'Vista previa: la revisión se ve');
const antes = sql('ca_prueba_cdu', 'SELECT COUNT(*) FROM personal_cargas');
r = await cargar(CDU, 'tok-admin', D + 'b2.xlsx', 'aplicar', {}, VP);
ok(r.http === 403 && r.codigo === 'VISTA_PREVIA' && sql('ca_prueba_cdu', 'SELECT COUNT(*) FROM personal_cargas') === antes, 'Vista previa: «Cargar a la base» no (403 VISTA_PREVIA)');
r = await cargar(CDU, 'tok-admin', D + 'b2.xlsx', 'revisar', {}, { 'X-Vista-Previa': 'rol:PLANTA' });
ok(r.status === 'success' && r.cuenta, 'Vista previa: la revisión también como la planta');
r = await get(CDU, 'PADRON_LISTAR', 'tok-admin', {}, VP);
ok(r.http === 403, 'Vista previa: como el auxiliar, la lista de la base no');
r = await get(ATC, 'SESION', 'tok-admin', {}, VP);
ok(r.status === 'error', 'ATC: no hay vista previa del auxiliar');

console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTodo bien');
process.exit(fallas ? 1 : 0);
