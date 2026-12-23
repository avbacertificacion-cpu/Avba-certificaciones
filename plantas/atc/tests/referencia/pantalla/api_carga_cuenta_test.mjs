// ATC: la casilla «Puede subir el Excel de la base» de una cuenta (cuidado 55; api/CuentasCarga.php). Pedido del usuario: «necesito que
// habilites la opción de subir Excel en el perfil de… ATC» (una cuenta del cliente y una de permisos de dispositivos). Se revisa: quién
// pone y quita la casilla, que sin ella no se carga nada, que la primera carga la hace Administración, la revisión y la carga con ella (una
// copia más vieja se avisa; la base de otra planta no entra), que no abre nada más (403), el historial y qué pasa al quitarla o al cambiar
// de perfil. En su carpeta del sitio, como en el hosting (tests/referencia/plantas.sh). Personas inventadas.
import { execSync, execFileSync } from 'child_process';
import { readFileSync, mkdtempSync } from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';
import regla from './regla_imss.js';
const AQUI = path.dirname(fileURLToPath(import.meta.url));
const ATC = 'http://localhost:8796/controlaccesos/';
const AHORA = '2027-01-20 10:00:00', PASS = 'Clave-prueba-1';
let fallas = 0;
const ok = (c, m, x) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m + (c || x === undefined ? '' : ' → ' + JSON.stringify(x).slice(0, 700))); };
const sql = (base, q) => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const cab = tok => Object.assign({ 'X-Prueba-Ahora': AHORA }, tok ? { Authorization: 'Bearer ' + tok } : {});
const post = async (raiz, accion, tok, payload = {}) => {
  const r = await fetch(raiz + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', ...cab(tok) }, body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json(), { http: r.status });
};
const get = async (raiz, accion, tok, q = {}) => {
  const r = await fetch(raiz + 'api/index.php?' + new URLSearchParams(Object.assign({ action: accion }, q)), { headers: cab(tok) });
  return Object.assign(await r.json(), { http: r.status });
};
const TMP = mkdtempSync('/tmp/ca-carga-'); let nx = 0;
const excel = (filas, guardado = '2026-12-20T18:00:00Z') => { const f = path.join(TMP, 'x' + (++nx) + '.xlsx'); execFileSync('python3', [path.join(AQUI, '../excel_imss_atc.py'), f, JSON.stringify(filas)], { env: { ...process.env, GUARDADO: guardado } }); return f; };
const cargar = async (raiz, tok, archivo, mas = {}) => {
  const fd = new FormData();
  fd.append('action', 'PADRON_IMPORTAR');
  for (const [k, v] of Object.entries(mas)) fd.append(k, typeof v === 'string' ? v : JSON.stringify(v));
  fd.append('archivo', new Blob([readFileSync(archivo)]), 'registro.xlsx');
  const r = await fetch(raiz + 'api/index.php', { method: 'POST', headers: cab(tok), body: fd });
  return Object.assign(await r.json(), { http: r.status });
};
const RAM = ['00287', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO', 'SOLDADOR'], GRI = ['00412', 'GRISELDA PAOLA RENTERIA ACUÑA', 'MONTAJES DEL GOLFO', 'AYUDANTE'],
      NOR = ['01105', 'NORMA ISELA TREVIÑO GARZA', 'ANDAMIOS DEL NORTE', 'ANDAMIERO'];
try {
  regla(true);                                        // (la fecha límite del IMSS: en el proyecto está EN PAUSA, cuidado 54)
  // ── 1) Cuentas ──
  let r = await get(ATC, 'CUENTAS_LISTAR', 'tok-admin');
  ok((r.carga_roles || []).join() === 'CLIENTE,DISPOSITIVOS' && r.cuentas.every(c => c.subir_excel === false), 'ATC: Cuentas ofrece la casilla al cliente y al de permisos de dispositivos; nadie la tiene', r.carga_roles);
  r = await post(ATC, 'CUENTA_CREAR', 'tok-admin', { usuario: 'disp.uno', nombre: 'TERESA ABIGAIL MONTEMAYOR LUNA', rol: 'DISPOSITIVOS', password: PASS });
  const idD = r.id;
  r = await post(ATC, 'CUENTA_CREAR', 'tok-admin', { usuario: 'cliente.uno', nombre: 'SAUL ERNESTO GAYTAN MORA', rol: 'CLIENTE', password: PASS, subir_excel: 1 });
  const idC = r.id;
  ok(/Puede subir el Excel de la base\./.test(r.message), 'crear una cuenta del cliente con la casilla: «' + r.message + '»');
  const entrar = async u => (await post(ATC, 'LOGIN', '', { usuario: u, password: PASS }));
  let sD = await entrar('disp.uno'), sC = await entrar('cliente.uno');
  ok(sD.status === 'success' && sD.subir_excel === false && sC.subir_excel === true, 'el inicio de sesión lo dice');
  const reg = excel([[...RAM, '2027-01-20'], [...GRI, '2027-03-15']]);
  // ── 2) Sin la casilla, nada ──
  r = await cargar(ATC, sD.token, reg, { modo: 'revisar' });
  ok(r.http === 403, 'sin la casilla no carga: «' + r.message + '»');
  ok((await cargar(ATC, 'tok-punto1', reg, { modo: 'revisar' })).status === 'error' && (await cargar(ATC, 'tok-medico', reg, { modo: 'revisar' })).status === 'error', 'el guardia y el servicio médico, tampoco');
  // ── 3) Marcarla ──
  r = await post(ATC, 'CUENTA_EDITAR', 'tok-admin', { id: idD, subir_excel: 1 });
  ok(/Ya puede subir el Excel de la base/.test(r.message), 'marcarla en una cuenta que ya existe: «' + r.message + '»');
  ok((await get(ATC, 'SESION', sD.token)).subir_excel === true, 'su sesión abierta ya lo sabe (sin volver a entrar)');
  ok((await get(ATC, 'SESION', sD.token)).limite_imss === true, 'y si se usa la fecha límite del IMSS');
  r = await post(ATC, 'CUENTA_EDITAR', 'tok-admin', { id: idD, nombre: 'TERESA MONTEMAYOR LUNA' });
  ok(!/Excel/.test(r.message) && sql('ca_prueba', `SELECT activo FROM cuentas_carga WHERE usuario_id = ${idD}`) === '1', 'cambiarle el nombre no se la quita');
  r = await post(ATC, 'CUENTA_EDITAR', 'tok-planta', { id: idD, subir_excel: 0 });
  ok(r.http === 403, 'sólo Administración la pone o la quita', r);
  // ── 4) La primera carga (base vacía) la hace Administración ──
  r = await cargar(ATC, sD.token, reg, { modo: 'revisar' });
  ok(r.status === 'success' && /La base del personal está vacía/.test(r.bloqueo_auxiliar || ''), 'con la base vacía: «' + r.bloqueo_auxiliar + '»');
  r = await cargar(ATC, sD.token, reg, { modo: 'aplicar' });
  ok(r.status === 'error' && r.codigo === 'CARGA_CUENTA' && sql('ca_prueba', 'SELECT COUNT(*) FROM personal') === '0', 'y no carga nada: «' + r.message + '»');
  r = await cargar(ATC, 'tok-admin', reg, { modo: 'aplicar' });
  ok(r.status === 'success', 'Administración la carga');
  // ── 5) La cuenta con la casilla carga ──
  const reg2 = excel([[...RAM, '2027-04-30'], [...GRI, '2027-03-15'], [...NOR, '2027-02-28']], '2026-12-21T15:00:00Z');
  r = await cargar(ATC, sD.token, reg2, { modo: 'revisar' });
  ok(r.status === 'success' && !r.bloqueo_auxiliar && r.cuenta.nuevos === 1 && r.limite.columna === 'P' && r.limite.vuelven === 1 && r.excel_guardado === '2026-12-21 09:00:00' && !r.excel_mas_viejo,
     'la de permisos de dispositivos revisa: 1 nueva, la fecha del IMSS y cuándo se guardó el archivo', { b: r.bloqueo_auxiliar, c: r.cuenta, l: r.limite, g: r.excel_guardado });
  r = await cargar(ATC, sD.token, reg2, { modo: 'aplicar' });
  ok(r.status === 'success' && sql('ca_prueba', "SELECT COUNT(*) FROM personal") === '3' && JSON.parse(sql('ca_prueba', "SELECT datos FROM personal_requisitos WHERE clave='287'")).vi === '2027-04-30', 'y carga: «' + r.message + '»', r.message);
  r = await cargar(ATC, sC.token, reg, { modo: 'revisar' });
  ok(r.excel_mas_viejo === '2026-12-21 09:00:00' && !r.bloqueo_auxiliar, 'la del cliente con una copia más vieja: se avisa (del ' + r.excel_mas_viejo + ')', r.message);
  // ── 6) La base de otra planta ──
  const otra = excel([1, 2, 3, 4, 5].map(n => ['AVBA-000' + n, 'PERSONA INVENTADA ' + 'ABCDE'[n - 1].repeat(3) + ' PRUEBA', 'MONTAJES DEL GOLFO', 'SOLDADOR', '2027-05-01']), '2026-12-21T15:30:00Z');
  r = await cargar(ATC, sC.token, otra, { modo: 'revisar' });
  ok(/5 personas traen un ID con letras \(AVBA-0001, AVBA-0002…\).*parece la base de otra planta/.test(r.bloqueo_auxiliar || ''), 'la base de otra planta no la carga: «' + r.bloqueo_auxiliar + '»', r);
  r = await cargar(ATC, sC.token, otra, { modo: 'aplicar' });
  ok(r.status === 'error' && sql('ca_prueba', "SELECT COUNT(*) FROM personal WHERE codigo LIKE 'AVBA%'") === '0', 'ni a la fuerza');
  r = await cargar(ATC, 'tok-planta', otra, { modo: 'revisar' });
  ok(!!r.otra_planta && !r.bloqueo_auxiliar, 'al administrador de la planta se lo avisa (él decide)');
  // ── 7) Nada más: ni la lista del personal, ni Drive, ni otras acciones ──
  for (const a of ['PADRON_LISTAR', 'PADRON_CAJA', 'PADRON_CARGAS', 'PADRON_FALTANTES', 'DRIVE_ESTADO', 'LISTAR_ACCESOS', 'ACCESOS_EN_PLANTA', 'CUENTAS_LISTAR']) {
    const x = await get(ATC, a, sD.token), y = await get(ATC, a, sC.token);
    ok(x.http === 403 && y.http === 403, a + ': 403 para las dos', { x: x.http, y: y.http });
  }
  for (const a of ['PADRON_GUARDAR', 'PADRON_ELIMINAR', 'PADRON_EXCEL', 'PERMISOS_IMPORTAR', 'SP_ENLACE_GUARDAR'])
    ok((await post(ATC, a, sC.token, {})).http === 403 && (await post(ATC, a, sD.token, {})).http === 403, a + ': 403 para las dos');
  r = await cargar(ATC, sD.token, reg2, { modo: 'aplicar', copia_drive: '1' });
  ok(r.status === 'error' && /copias de Drive/.test(r.message), 'una copia de Drive, no: «' + r.message + '»');
  ok((await cargar(ATC, sD.token, reg2, { modo: 'aplicar', solo_seguro: '1' })).status === 'error', 'ni como la copia automática');
  r = await cargar(ATC, sD.token, reg2, { modo: 'aplicar', sustituir: '1' });
  ok(r.status === 'error' && sql('ca_prueba', "SELECT COUNT(*) FROM personal") === '3', 'ni «Sustituir toda la base»: «' + r.message + '»');
  ok((await get(ATC, 'TABLERO', sC.token, { desde: '2027-01-20', hasta: '2027-01-20' })).status === 'success' && (await get(ATC, 'PERMISOS_PERSONA', sD.token, { codigo: '287' })).status === 'success', 'lo suyo sigue igual: el tablero y los permisos');
  // ── 8) El historial ──
  r = await get(ATC, 'PADRON_CARGAS', 'tok-planta');
  ok(r.cargas.length === 2 && r.cargas[0].usuario === 'disp.uno' && r.cargas[0].rol === 'DISPOSITIVOS' && r.cargas[0].resumen.limite.con_fecha === 3 && r.cargas[0].resumen.limite.cambian === 2 && r.cargas[1].rol === 'ADMIN',
     '«Últimas cargas de la base»: quién, con qué perfil y las fechas del IMSS', r.cargas);
  // …con la fecha límite del IMSS EN PAUSA (como está ATC): carga igual, sin esa columna
  regla(false);
  r = await cargar(ATC, sD.token, excel([[...RAM, '2027-01-02'], [...GRI, ''], [...NOR, '']], '2026-12-21T16:00:00Z'), { modo: 'revisar' });
  ok((await get(ATC, 'SESION', sD.token)).limite_imss === false && r.status === 'success' && !r.bloqueo_auxiliar && !r.limite, 'en pausa: sube el Excel igual, sin la fecha del IMSS', { l: r.limite, b: r.bloqueo_auxiliar, m: r.message });
  regla(true);
  // ── 9) Quitarla, y cambiar de perfil ──
  r = await post(ATC, 'CUENTA_EDITAR', 'tok-admin', { id: idD, subir_excel: 0 });
  ok(/Ya no sube el Excel/.test(r.message) && (await cargar(ATC, sD.token, reg2, { modo: 'revisar' })).http === 403 && !(await get(ATC, 'SESION', sD.token)).subir_excel, 'quitarla: deja de cargar en ese momento');
  r = await post(ATC, 'CUENTA_EDITAR', 'tok-admin', { id: idC, rol: 'MEDICO' });
  ok(sql('ca_prueba', `SELECT activo FROM cuentas_carga WHERE usuario_id = ${idC}`) === '0', 'al cambiar de perfil se le quita sola: «' + r.message + '»');
} catch (e) { fallas++; console.log('FALLA ' + e.stack); }
console.log(fallas ? '\n' + fallas + ' FALLAS' : '\nTodo bien');
process.exit(fallas ? 1 : 0);
