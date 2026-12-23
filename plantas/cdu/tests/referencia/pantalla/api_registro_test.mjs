// El REGISTRO del personal de AVBA por enlace (api/RegistroAvba.php; cuidado 32; pedido del usuario: «un apartado donde yo le pueda
// compartir este link al personal de AVBA y ellos llenen sus datos. Y ahí mismo al guardar, el sistema los asocie con un QR»;
// respuestas: el QR sirve «hasta que Nómina apruebe» y sólo en CDU). De punta a punta contra las dos plantas (plantas.sh):
// el enlace (crear, cambiar, sólo con su clave), mandar un registro (lo que se revisa, las fotos, la CLABE con su dígito, el QR
// apartado que no sirve en la caseta hasta aprobarlo, el mismo envío dos veces), cómo va (REG_ESTADO), quién lo revisa (Nómina y
// Administración; nadie más ve las fotos), aprobar (nuevo con el QR apartado; alguien que ya está conserva el suyo; el cambio de
// cuenta se avisa), no aprobar (se borran fotos y datos), el tope por hora, la vista previa y ATC sin nada. Personas inventadas.
import { execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
const B = 'http://localhost:8796/';
const CDU = B + 'controlaccesos-cdu/api/index.php', ATC = B + 'controlaccesos/api/index.php';
const DESC = B + 'controlaccesos-cdu/descargar.php';
const UP = '/tmp/ca-plantas/controlaccesos-cdu/uploads/accesos/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = (base, q) => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const cdu = q => sql('ca_prueba_cdu', q);
const pide = async (api, accion, tok, payload = {}, metodo = 'POST', extra = {}) => {
  const h = Object.assign(tok ? { Authorization: 'Bearer ' + tok } : {}, extra);
  const r = metodo === 'GET'
    ? await fetch(api + '?' + new URLSearchParams({ ...payload, action: accion }), { headers: h })
    : await fetch(api, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, h), body: JSON.stringify({ action: accion, payload }) });
  const t = await r.text();
  try { return Object.assign(JSON.parse(t), { _http: r.status }); } catch (e) { return { _http: r.status, _texto: t.slice(0, 300) }; }
};
// Una CLABE inventada con su dígito de control (los 17 primeros por 3, 7, 1…; cada producto módulo 10)
const clabe = base17 => { const w = [3, 7, 1]; let s = 0; for (let i = 0; i < 17; i++) s += (+base17[i] * w[i % 3]) % 10; return base17 + ((10 - s % 10) % 10); };
const C1 = clabe('01218000123456789'), C2 = clabe('07258000987654321'), C3 = clabe('01418000555566667');
const MALA = C1.slice(0, 17) + ((+C1[17] + 1) % 10);
// Una foto (PNG de 1×1): el servidor la acepta como imagen
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
let K = '';
const azar = n => Array.from({ length: n }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'[Math.floor(Math.random() * 56)]).join('');
const envio = async (datos, { k = K, api = CDU, frente = true, reverso = true } = {}) => {
  const fd = new FormData();
  const d = Object.assign({ uid: 'reg-' + azar(16), token: azar(40), nombre: 'DIANA PAOLA ROBLES ACUÑA', qr_pedido: '', sangre: 'O+', altura: '1.65', peso: '61.5',
                            ident_tipo: 'INE', ident_otra: '', clabe: C1, titular: 'DIANA PAOLA ROBLES ACUÑA', consentimiento: '1' }, datos);
  fd.append('action', 'REG_ENVIAR');
  for (const [a, b] of Object.entries(d)) fd.append(a, b);
  if (frente) fd.append('frente', new Blob([PNG], { type: 'image/png' }), 'frente.png');
  if (reverso) fd.append('reverso', new Blob([PNG], { type: 'image/png' }), 'reverso.png');
  const r = await fetch(api, { method: 'POST', headers: k ? { 'X-Registro': k } : {}, body: fd });
  const t = await r.text();
  let j; try { j = JSON.parse(t); } catch (e) { j = { _texto: t.slice(0, 300) }; }
  return Object.assign(j, { _http: r.status, _d: d });
};
const estado = async tokens => pide(CDU, 'REG_ESTADO', '', { tokens });
const baja = async (url, tok) => { const r = await fetch(url + '&token=' + tok); return r.status; };

(async () => {
  try {
    // ── ATC: no existe ──
    let r = await pide(ATC, 'REG_LISTAR', 'tok-nomina', {}, 'GET');
    ok(r.status === 'error' && /ATC no está el registro/.test(r.message), 'ATC: no hay registro por enlace (' + r.message + ')');
    r = await pide(ATC, 'REG_FORM', '', {}, 'GET', { 'X-Registro': 'x'.repeat(32) });
    ok(r.status === 'error' && /ATC/.test(r.message), 'ATC: el formulario tampoco');
    r = await pide(ATC, 'REG_ESTADO', '', { tokens: ['x'.repeat(40)] });
    ok(r.status === 'error', 'ATC: ni preguntar cómo va');

    // ── Quién maneja el registro en CDU ──
    r = await pide(CDU, 'REG_LISTAR', 'tok-lista1', {}, 'GET');
    ok(r._http === 403, 'quien pasa lista no ve los registros');
    for (const t of ['tok-cliente', 'tok-punto1', 'tok-planta', 'tok-medico']) {
      r = await pide(CDU, 'REG_LISTAR', t, {}, 'GET');
      ok(r._http === 403, t + ' no ve los registros');
    }
    r = await pide(CDU, 'REG_ENLACE', 'tok-nomina', { base: 'http://localhost:8796/controlaccesos-cdu/' }, 'GET');
    ok(r.status === 'success' && r.activo === false, 'al principio no hay enlace');
    r = await pide(CDU, 'REG_ENLACE_NUEVO', 'tok-nomina', { base: 'http://localhost:8796/controlaccesos-cdu/' }, 'GET');
    ok(r._http === 405, 'crear el enlace sólo por POST');
    r = await pide(CDU, 'REG_ENLACE_NUEVO', 'tok-nomina', { base: 'http://localhost:8796/controlaccesos-cdu/' });
    const m = /registro\.html#k=([A-Za-z0-9_-]{32})$/.exec(r.url || '');
    ok(r.status === 'success' && m && r.qr && r.qr.d && r.por, 'Nómina crea el enlace: ' + r.url);
    K = m ? m[1] : '';
    ok(cdu("SELECT valor FROM ca_ajustes WHERE clave = 'reg_enlace'") === K, 'se guarda la clave (para volver a copiar el enlace)');

    // ── El enlace ──
    r = await pide(CDU, 'REG_FORM', '', {}, 'GET');
    ok(r._http === 401 && r.codigo === 'ENLACE', 'sin la clave del enlace no se abre el formulario');
    r = await pide(CDU, 'REG_FORM', '', {}, 'GET', { 'X-Registro': K.slice(0, -1) + (K.slice(-1) === 'A' ? 'B' : 'A') });
    ok(r._http === 401 && r.codigo === 'ENLACE', 'con una clave equivocada tampoco');
    r = await pide(CDU, 'REG_FORM', '', {}, 'GET', { 'X-Registro': K });
    ok(r.status === 'success' && r.bancos && r.bancos['012'] === 'BBVA MÉXICO' && r.sangre.includes('AB-'), 'con la clave: el formulario');
    r = await pide(CDU, 'REG_LISTAR', '', {}, 'GET', { 'X-Registro': K });
    ok(r._http === 401 && r.codigo === 'SIN_SESION', 'la clave del enlace no sirve para ver los registros');
    r = await pide(CDU, 'ASIS_COLABORADORES', '', {}, 'GET', { 'X-Registro': K });
    ok(r._http === 401, 'ni para nada más');

    // ── Lo que se revisa al mandar ──
    const malos = [
      [{ nombre: 'DIANA' }, /nombre completo/], [{ nombre: 'DIANA 123 ROBLES' }, /nombre completo/],
      [{ sangre: 'Z+' }, /tipo de sangre/], [{ altura: '3.5' }, /altura/], [{ altura: '' }, /altura/], [{ peso: '12' }, /peso/],
      [{ ident_tipo: 'CURP' }, /identificaci/], [{ ident_tipo: 'OTRA', ident_otra: '' }, /qué identificación/],
      [{ clabe: '1234' }, /18 números/], [{ clabe: MALA }, /no es correcta/], [{ titular: 'X' }, /a nombre de quién/],
      [{ consentimiento: '0' }, /aviso de privacidad/], [{ qr_pedido: '10001' }, /no es un número de QR de AVBA/],
    ];
    for (const [d, re] of malos) {
      r = await envio(d);
      ok(r.status === 'error' && re.test(r.message), 'no se acepta ' + JSON.stringify(d) + ': ' + r.message);
    }
    r = await envio({}, { frente: false });
    ok(r.status === 'error' && /foto del frente/.test(r.message), 'sin la foto del frente: ' + r.message);
    r = await envio({}, { reverso: false });
    ok(r.status === 'error' && /parte de atrás/.test(r.message), 'una INE sin su reverso: ' + r.message);
    r = await envio({ ident_tipo: 'PASAPORTE' }, { k: '' });
    ok(r._http === 401 && r.codigo === 'ENLACE', 'sin la clave del enlace no se manda');
    ok(cdu('SELECT COUNT(*) FROM asis_registros') === '0', 'nada de eso se guardó');

    // ── Un registro de alguien sin QR: se le aparta su número, que NO sirve en la caseta ──
    const verAntes = cdu("SELECT valor FROM ca_ajustes WHERE clave = 'padron_version'");
    const d1 = { uid: 'reg-' + azar(16), token: azar(40) };
    const r1 = await envio(d1);
    ok(r1.status === 'success' && r1.qr === '90001' && r1.estado === 'P' && r1.qr_d && r1.qr_d.d && /Funcionará en la caseta cuando Nómina/.test(r1.message),
       'mandado: se le aparta el QR 90001 y lo ve (con su dibujo): ' + r1.message);
    await pide(CDU, 'ASIS_PLANTAS', 'tok-nomina', {}, 'GET');            // (crea las tablas de la asistencia en esta base nueva)
    ok(cdu("SELECT COUNT(*) FROM personal WHERE clave = '90001'") === '0' && cdu("SELECT COUNT(*) FROM asis_credenciales WHERE clave = '90001'") === '0',
       'el 90001 NO está en la base ni ligado: en la caseta no sirve todavía');
    ok(cdu("SELECT valor FROM ca_ajustes WHERE clave = 'padron_version'") === verAntes, 'las tabletas no cambian (la base no cambió)');
    ok(cdu("SELECT valor FROM ca_ajustes WHERE clave = 'ids_propios_ultimo'") === '90001', 'el 90001 queda apartado (nadie más lo recibe)');
    const fila = cdu("SELECT CONCAT_WS('|', nombre, sangre, altura, peso, ident_tipo, clabe, titular, qr, estado, token) FROM asis_registros WHERE uid = '" + d1.uid + "'").split('|');
    ok(fila.slice(0, 9).join('|') === `DIANA PAOLA ROBLES ACUÑA|O+|165|61.5|INE|${C1}|DIANA PAOLA ROBLES ACUÑA|90001|P`, 'se guarda lo que mandó: ' + fila.slice(0, 9).join('|'));
    ok(fila[9] !== d1.token && fila[9].length === 64, 'de la clave del teléfono sólo queda su huella');
    const rutas = cdu("SELECT CONCAT_WS('|', ident_frente, ident_reverso) FROM asis_registros WHERE uid = '" + d1.uid + "'").split('|');
    ok(rutas.every(x => /^registro\/\d{4}\/\d{2}\/reg-/.test(x) && existsSync(UP + x)), 'las dos fotos, en uploads/accesos/registro/');
    // (el servidor de prueba de PHP no lee los .htaccess: en el hosting uploads/accesos/.htaccess cierra la carpeta)
    ok(/Require all denied/.test(readFileSync(UP + '.htaccess', 'utf8')), 'la carpeta está cerrada al acceso directo (sólo por descargar.php)');
    // El mismo envío otra vez (se cortó la señal): la misma respuesta, sin repetir ni apartar otro QR
    r = await envio(d1);
    ok(r.status === 'success' && r.duplicado === true && r.qr === '90001' && cdu('SELECT COUNT(*) FROM asis_registros') === '1', 'el mismo envío otra vez: no se repite');
    r = await envio({ uid: d1.uid, token: azar(40) });
    ok(r.status === 'error' && cdu('SELECT COUNT(*) FROM asis_registros') === '1', 'el mismo identificador con otra clave: no');
    // Cómo va, con la clave del teléfono (sin el enlace)
    r = await estado([d1.token, azar(40), 'corta']);
    ok(r.status === 'success' && r.registros[0] && r.registros[0].estado === 'P' && r.registros[0].qr === '90001' && r.registros[0].nombre === 'DIANA PAOLA ROBLES ACUÑA'
       && r.registros[1] === null && r.registros[2] === null, 'cómo va: en revisión, con su QR; otra clave no dice nada');

    // ── Mientras tanto, Nómina da de alta a alguien: recibe el 90002 (el 90001 está apartado) ──
    await pide(CDU, 'ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'CDU' });
    const PLANTA = (await pide(CDU, 'ASIS_PLANTAS', 'tok-nomina', {}, 'GET')).plantas[0].id;
    r = await pide(CDU, 'ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { nombre: 'HECTOR IVAN SALAS RUIZ', puesto: 'TUM', planta_id: PLANTA });
    const HECTOR = r.id;
    ok(r.qr_propio === '90002', 'un alta en Colaboradores recibe el 90002: el apartado no se le da a nadie más');

    // ── Lo que ve Nómina ──
    r = await pide(CDU, 'REG_LISTAR', 'tok-nomina', {}, 'GET');
    const x1 = (r.registros || [])[0] || {};
    ok(r.status === 'success' && r.cuenta.P === 1 && x1.nombre === 'DIANA PAOLA ROBLES ACUÑA' && x1.clabe_fin === C1.slice(-4) && x1.banco === 'BBVA MÉXICO'
       && x1.clabe === undefined && x1.qr === '90001' && x1.titular_distinto === false && x1.con_frente && x1.con_reverso && (x1.candidatos || []).length === 0 && r.enlace === true,
       'Nómina ve el registro: la cuenta con sus últimos 4 números y el banco (sin la CLABE completa), nadie se llama igual');
    r = await pide(CDU, 'REG_VER', 'tok-nomina', { id: x1.id }, 'GET');
    ok(r.status === 'success' && r.registro.clabe === C1, 'el detalle trae la CLABE completa');
    const fotoF = DESC + '?tipo=registro_id&id=' + x1.id + '&lado=f', fotoR = DESC + '?tipo=registro_id&id=' + x1.id + '&lado=r';
    ok(await baja(fotoF, 'tok-nomina') === 200 && await baja(fotoR, 'tok-admin') === 200, 'Nómina y Administración ven las fotos de la identificación');
    for (const t of ['tok-lista1', 'tok-cliente', 'tok-punto1', 'tok-planta', 'tok-medico']) {
      const s = await baja(fotoF, t);
      ok(s === 403 || s === 404, t + ' no ve la identificación (' + s + ')');
    }

    // ── Aprobar: es nuevo → Colaboradores con el QR apartado; ya sirve en la caseta ──
    r = await pide(CDU, 'REG_APROBAR', 'tok-nomina', { id: x1.id, colaborador_id: 0, planta_id: PLANTA, puesto: 'Control de acceso' }, 'GET');
    ok(r._http === 405, 'aprobar sólo por POST');
    // El puesto, de la lista desplegable (regla puestosAvba de CDU). Pedido del usuario: «En la lista desplegable para el personal de AVBA
    // debe aparecer control de acceso, supervisores de seguridad, paramédicos y punto de hidratación. Antes de aprobar…»
    r = await pide(CDU, 'REG_LISTAR', 'tok-nomina', {}, 'GET');
    ok(JSON.stringify(r.puestos) === '["Control de acceso","Supervisores de seguridad","Paramédicos","Punto de hidratación"]', 'REG_LISTAR trae la lista de puestos: ' + JSON.stringify(r.puestos));
    r = await pide(CDU, 'REG_APROBAR', 'tok-nomina', { id: x1.id, colaborador_id: 0, planta_id: PLANTA });
    ok(r.status === 'error' && /Elige su puesto en la lista desplegable/.test(r.message), 'sin puesto no se aprueba: ' + r.message);
    r = await pide(CDU, 'REG_APROBAR', 'tok-nomina', { id: x1.id, colaborador_id: 0, planta_id: PLANTA, puesto: 'CHOFER' });
    ok(r.status === 'error' && /Elige su puesto/.test(r.message), 'un puesto que no es de la lista, tampoco');
    ok(cdu(`SELECT estado FROM asis_registros WHERE id = ${x1.id}`) === 'P', '…y el registro sigue por revisar');
    r = await pide(CDU, 'REG_APROBAR', 'tok-nomina', { id: x1.id, colaborador_id: 0, planta_id: PLANTA, puesto: 'CONTROL DE ACCESO', foraneo: 1, turno: 'D' });
    const DIANA = r.colaborador_id;
    ok(r.foraneo === true && /\(foráneo\)/.test(r.message) && cdu(`SELECT CONCAT_WS('|', foraneo, origen) FROM asis_origen WHERE colaborador_id = ${DIANA} ORDER BY id DESC LIMIT 1`) === '1|registro',
       'al aprobarlo se elige si es local o foráneo (foráneo: recibe el apoyo por día laborado; cuidado 35)');
    ok(r.status === 'success' && r.qr === '90001' && /ya sirve en la caseta/.test(r.message) && /como Control de acceso/.test(r.message), 'aprobado como nuevo (el puesto escrito en mayúsculas también vale): ' + r.message);
    ok(cdu(`SELECT puesto FROM asis_colaboradores WHERE id = ${DIANA}`) === 'CONTROL DE ACCESO', 'en Colaboradores, con su puesto «CONTROL DE ACCESO»');
    ok(cdu("SELECT CONCAT_WS('|', codigo, nombre, empresa, cargo) FROM personal WHERE clave = '90001'") === '90001|DIANA PAOLA ROBLES ACUÑA|AVBA INSPECTIONS|CONTROL DE ACCESO'
       && cdu(`SELECT CONCAT_WS('|', colaborador_id, origen, vigente) FROM asis_credenciales WHERE clave = '90001'`) === `${DIANA}|propia|1`,
       'ahora sí: en la base con su QR 90001 (empresa de AVBA) y ligado a su colaborador');
    ok(cdu(`SELECT CONCAT_WS('|', estado, colaborador_id, qr_final, revisado_por) FROM asis_registros WHERE id = ${x1.id}`) === `A|${DIANA}|90001|NOMINA DE PRUEBA`, 'el registro queda aprobado, con quién');
    r = await estado([d1.token]);
    ok(r.registros[0].estado === 'A' && r.registros[0].qr === '90001', 'en su teléfono: aprobado, su QR ya sirve');
    r = await pide(CDU, 'REG_APROBAR', 'tok-nomina', { id: x1.id, colaborador_id: 0, planta_id: PLANTA });
    ok(r.status === 'error' && /ya se revisó/.test(r.message), 'no se aprueba dos veces');
    r = await pide(CDU, 'ASIS_COLABORADORES', 'tok-nomina', {}, 'GET');
    ok((r.colaboradores || []).some(c => c.id === DIANA && c.con_registro === true && c.qr_propio === '90001')
       && (r.colaboradores || []).some(c => c.id === HECTOR && c.con_registro === false), 'Colaboradores marca a quien tiene su registro');
    r = await pide(CDU, 'REG_VER', 'tok-nomina', { colaborador_id: DIANA }, 'GET');
    ok(r.status === 'success' && r.registro && r.registro.clabe === C1 && r.registro.sangre === 'O+', 'su ficha trae los datos de su registro');

    // ── Alguien que ya tiene QR: dice su número; conserva el suyo ──
    const d2 = { uid: 'reg-' + azar(16), token: azar(40), nombre: 'HECTOR IVAN SALAS RUIZ', titular: 'HECTOR IVAN SALAS RUIZ', qr_pedido: '90002', clabe: C2, sangre: 'AB-', ident_tipo: 'PASAPORTE' };
    r = await envio(d2, { reverso: false });
    ok(r.status === 'success' && r.qr === '' && r.qr_pedido === '90002' && /los liga a tu QR/.test(r.message), 'quien ya tiene QR: no se le aparta otro (pasaporte, sin reverso)');
    r = await pide(CDU, 'REG_LISTAR', 'tok-nomina', {}, 'GET');
    let x2 = (r.registros || []).filter(x => x.nombre === 'HECTOR IVAN SALAS RUIZ')[0] || {};
    let k2 = (x2.candidatos || [])[0] || {};
    ok(k2.id === HECTOR && k2.por === 'ambos' && k2.igual === true && k2.qr === '90002' && k2.cambia_cuenta === false, 'Nómina ve que es él: se llama igual y tiene el QR que dijo');
    r = await pide(CDU, 'REG_APROBAR', 'tok-nomina', { id: x2.id, colaborador_id: HECTOR });
    ok(r.status === 'error' && /Elige su puesto/.test(r.message), 'también si ya era colaborador: hay que elegir su puesto');
    r = await pide(CDU, 'REG_APROBAR', 'tok-nomina', { id: x2.id, colaborador_id: HECTOR, puesto: 'Paramédicos', turno: 'N' });
    ok(r.status === 'success' && r.qr === '90002' && r.colaborador_id === HECTOR, 'aprobado: conserva su QR 90002');
    ok(cdu(`SELECT puesto FROM asis_colaboradores WHERE id = ${HECTOR}`) === 'PARAMEDICOS' && cdu("SELECT cargo FROM personal WHERE clave = '90002'") === 'PARAMEDICOS',
       'su puesto pasa de «TUM» al que se eligió («PARAMEDICOS»), también en la base');
    ok(cdu('SELECT COUNT(*) FROM asis_colaboradores') === '2', 'no se duplicó a nadie');

    // ── Otro registro con su nombre y OTRA cuenta (¿alguien quiere cambiarle la cuenta?): se avisa ──
    const d3 = { uid: 'reg-' + azar(16), token: azar(40), nombre: 'HECTOR IVAN SALAS RUIZ', titular: 'JOSE LUIS PADILLA MORA', qr_pedido: '', clabe: C3 };
    const r3 = await envio(d3);
    ok(r3.status === 'success' && r3.qr === '90003', 'otro registro con el mismo nombre (sin decir su QR): se le aparta el 90003');
    r = await pide(CDU, 'REG_LISTAR', 'tok-nomina', {}, 'GET');
    const x3 = (r.registros || []).filter(x => x.id && x.qr === '90003')[0] || {};
    k2 = (x3.candidatos || [])[0] || {};
    ok(x3.titular_distinto === true && k2.id === HECTOR && k2.cambia_cuenta === true && k2.clabe_antes_fin === C2.slice(-4),
       'se avisa: la cuenta está a nombre de otra persona y le cambiaría su cuenta (···· ' + C2.slice(-4) + ' → ···· ' + C3.slice(-4) + ')');
    // No aprobar: el motivo; se borran fotos y datos
    r = await pide(CDU, 'REG_RECHAZAR', 'tok-nomina', { id: x3.id, motivo: '' });
    ok(r.status === 'error' && /por qué/.test(r.message), 'no aprobar pide el motivo');
    const rutas3 = cdu(`SELECT CONCAT_WS('|', ident_frente, ident_reverso) FROM asis_registros WHERE id = ${x3.id}`).split('|');
    r = await pide(CDU, 'REG_RECHAZAR', 'tok-nomina', { id: x3.id, motivo: 'La cuenta no es suya: habla con Nómina.' });
    ok(r.status === 'success', 'no aprobado: ' + r.message);
    ok(cdu(`SELECT CONCAT_WS('|', estado, clabe, titular, sangre, altura, ident_frente, motivo) FROM asis_registros WHERE id = ${x3.id}`) === 'R||||0||La cuenta no es suya: habla con Nómina.'
       && rutas3.every(x => !existsSync(UP + x)), 'se borran sus fotos, su cuenta y sus datos de salud; queda el motivo');
    ok(cdu("SELECT COUNT(*) FROM personal WHERE clave = '90003'") === '0', 'el 90003 nunca entró a la base');
    r = await estado([d3.token]);
    ok(r.registros[0].estado === 'R' && r.registros[0].motivo === 'La cuenta no es suya: habla con Nómina.' && r.registros[0].qr === '', 'en su teléfono: no se aprobó, con el motivo');
    r = await pide(CDU, 'REG_VER', 'tok-nomina', { colaborador_id: HECTOR }, 'GET');
    ok(r.registro && r.registro.clabe === C2, 'la cuenta de Héctor sigue siendo la suya');

    // ── Aprobar como alguien de baja: no ──
    const d4 = { uid: 'reg-' + azar(16), token: azar(40), nombre: 'NORMA ISELA TREVIÑO GARZA', titular: 'NORMA ISELA TREVIÑO GARZA', clabe: C1 };
    await envio(d4);
    r = await pide(CDU, 'ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { nombre: 'NORMA ISELA TREVIÑO GARZA', planta_id: PLANTA });
    const NORMA = r.id;
    await pide(CDU, 'ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { id: NORMA, activo: 0 });
    r = await pide(CDU, 'REG_LISTAR', 'tok-nomina', {}, 'GET');
    const x4 = (r.registros || []).filter(x => x.nombre.startsWith('NORMA ISELA'))[0] || {};
    ok((x4.candidatos || []).some(k => k.id === NORMA && k.activo === false), 'se propone aunque esté de baja (marcado así)');
    r = await pide(CDU, 'REG_APROBAR', 'tok-nomina', { id: x4.id, colaborador_id: NORMA, puesto: 'Punto de hidratación' });
    ok(r.status === 'error' && /dado de baja/.test(r.message), 'pero no se aprueba como ella hasta reactivarla: ' + r.message);

    // ── Vista previa: Administración ve como Nómina, sin aprobar nada ──
    const idNomina = cdu("SELECT id FROM usuarios WHERE usuario = 'nomina'");
    r = await pide(CDU, 'REG_LISTAR', 'tok-admin', { como: idNomina }, 'GET');
    ok(r.status === 'success' && r.cuenta.P >= 1, 'vista previa (como Nómina): ve los registros');
    r = await pide(CDU, 'REG_APROBAR', 'tok-admin', { id: x4.id, colaborador_id: 0, planta_id: PLANTA, como: idNomina });
    ok(r._http === 403 && r.codigo === 'VISTA_PREVIA', 'vista previa: no aprueba');
    r = await pide(CDU, 'REG_LISTAR', 'tok-admin', {}, 'GET', { 'X-Vista-Previa': 'rol:NOMINA' });
    ok(r.status === 'success', 'vista previa de los perfiles (Nómina de ejemplo): ve los registros');
    r = await pide(CDU, 'REG_ENLACE_NUEVO', 'tok-admin', {}, 'POST', { 'X-Vista-Previa': 'rol:NOMINA' });
    ok(r._http === 403 && r.codigo === 'VISTA_PREVIA', 'vista previa de los perfiles: no cambia el enlace');

    // ── El tope por hora ──
    cdu("INSERT INTO asis_registros (uid, token, recibido, nombre, estado, consentimiento) SELECT CONCAT('tope-', seq), REPEAT('0', 64), NOW(), 'TOPE DE PRUEBA', 'R', NOW() FROM seq_1_to_40");
    r = await envio({ nombre: 'MARIO ALBERTO SERNA LUNA', titular: 'MARIO ALBERTO SERNA LUNA' });
    ok(r.status === 'error' && r._http === 429 && /muchos registros/.test(r.message), 'más de 40 en una hora: espera (' + r.message + ')');
    cdu("DELETE FROM asis_registros WHERE uid LIKE 'tope-%'");

    // ── Cambiar el enlace: el anterior deja de servir; cómo va se sigue viendo ──
    r = await pide(CDU, 'REG_ENLACE_NUEVO', 'tok-admin', { base: 'http://localhost:8796/controlaccesos-cdu/' });
    ok(r.status === 'success' && !r.url.endsWith(K) && /el anterior ya no sirve/.test(r.message), 'Administración cambia el enlace');
    r = await pide(CDU, 'REG_FORM', '', {}, 'GET', { 'X-Registro': K });
    ok(r._http === 401 && r.codigo === 'ENLACE' && /Nómina de AVBA lo cambió/.test(r.message), 'el anterior ya no sirve');
    r = await estado([d1.token]);
    ok(r.registros[0].estado === 'A', 'cómo va se sigue viendo con la clave del teléfono');
    r = await pide(CDU, 'REG_ENLACE_QUITAR', 'tok-nomina', { base: 'http://localhost:8796/controlaccesos-cdu/' });
    ok(r.status === 'success' && r.activo === false && cdu("SELECT COUNT(*) FROM ca_ajustes WHERE clave LIKE 'reg_enlace%'") === '0', 'desactivar el enlace');
  } catch (e) { fallas++; console.log('FALLA ' + (e.stack || e)); }
  console.log(fallas ? '\n' + fallas + ' FALLA(S)' : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
