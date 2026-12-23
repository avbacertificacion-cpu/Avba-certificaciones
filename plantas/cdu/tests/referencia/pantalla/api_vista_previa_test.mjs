// API: la vista previa de los perfiles (api/VistaPrevia.php; regla vistaPerfiles de api/plantas/cdu.json; cuidado 23). Pedido del
// usuario: «en planta CDU, en el perfil de [Administración AVBA], se pueda visualizar cómo queda el perfil del guardia, cómo queda el perfil del
// encargado de planta, y así con todos los perfiles que existen… desde ese mismo perfil poder acceder a todos».
// Administración AVBA ve como cualquier cuenta (o la de ejemplo de un perfil), con las reglas de ese perfil y sólo consultas: nada se
// registra y su sesión sigue abierta; a quien no es Administración se le rechaza. Contra la planta CDU (tests/referencia/plantas.sh).
// Cuentas de prueba.
import { execSync } from 'child_process';
import crypto from 'crypto';
const CDU = 'http://localhost:8796/controlaccesos-cdu/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = (base, q) => execSync(`mariadb -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
async function api(base, tok, action, payload, op = {}) {
  const h = {};
  if (tok) h.Authorization = 'Bearer ' + tok;
  if (op.como) h['X-Vista-Previa'] = String(op.como);
  const r = op.post
    ? await fetch(base + 'api/index.php', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, h), body: JSON.stringify({ action, payload: payload || {} }) })
    : await fetch(base + 'api/index.php?action=' + action + (payload ? '&' + new URLSearchParams(payload) : ''), { headers: h });
  const t = await r.text();
  let j = null; try { j = JSON.parse(t); } catch (e) {}
  return Object.assign({ http: r.status, texto: t }, j || {});
}
const id = (base, u) => sql(base, `SELECT id FROM usuarios WHERE usuario='${u}'`);
// La llave de subida de prueba de una cuenta (tests/referencia/sembrar-cuentas.sql)
const llave = u => 'L' + crypto.createHash('sha256').update('llave-' + u).digest('hex').slice(0, 48);

(async () => {
  // ── 1) CDU: la lista de perfiles, sólo para Administración AVBA ──
  let r = await api(CDU, 'tok-admin', 'VISTA_PERFILES');
  const roles = (r.perfiles || []).map(p => p.rol);
  ok(r.status === 'success' && roles.join(',') === 'ACCESOS,PLANTA,CLIENTE,AVBA,MEDICO,ASISTENCIA,NOMINA,SUPERVISOR,AUXILIAR,DISPOSITIVOS,INDUCCION',
     'CDU: VISTA_PERFILES da los 11 perfiles en orden, también el supervisor, el auxiliar, el de permisos de dispositivos y el de inducciones (' + roles.join(',') + ')');
  const guardias = (r.perfiles || []).find(p => p.rol === 'ACCESOS') || {};
  ok((guardias.cuentas || []).some(c => c.usuario === 'punto1' && c.detalle === 'Turno de día') && !(r.perfiles || []).some(p => p.rol === 'ADMIN'),
     'cada perfil trae sus cuentas activas (el guardia, con su turno) y Administración AVBA no está (es quien mira)');
  ok((r.perfiles || []).find(p => p.rol === 'SUPERVISOR').cuentas.length === 0 && Array.isArray(r.acciones) && r.acciones.includes('TABLERO') && !r.acciones.includes('ACCESO_REGISTRAR'),
     'un perfil sin cuentas llega vacío (se ve con la de ejemplo) y la lista de consultas no trae ningún registro');
  r = await api(CDU, 'tok-planta', 'VISTA_PERFILES');
  ok(r.http === 403, 'el administrador de la planta no tiene la vista previa de los perfiles (403)');
  r = await api(CDU, 'tok-admin', 'SESION');
  ok(r.status === 'success' && r.vista_perfiles === true, 'SESION de Administración en CDU dice vista_perfiles (el menú ofrece «Ver como otro perfil»)');
  r = await api(CDU, 'tok-planta', 'SESION');
  ok(r.status === 'success' && !r.vista_perfiles, '…y la del administrador de la planta no');

  // ── 2) Como una cuenta de verdad: el guardia ──
  const punto1 = id('ca_prueba_cdu', 'punto1');
  r = await api(CDU, 'tok-admin', 'SESION', null, { como: punto1 });
  ok(r.status === 'success' && r.rol === 'ACCESOS' && r.usuario === 'punto1' && r.turno === 'D' && r.vista_previa === true && r.ejemplo === false,
     'como el guardia: SESION responde su cuenta (perfil, turno) y que es una vista previa');
  r = await api(CDU, 'tok-admin', 'SESION', { como: punto1 });
  ok(r.status === 'success' && r.rol === 'ACCESOS', '«como» también sirve en los datos (lo que manda asistencia.html)');
  r = await api(CDU, 'tok-admin', 'LISTAR_ACCESOS', null, { como: punto1 });
  ok(r.status === 'success' && Array.isArray(r.registros), 'como el guardia ve la lista del turno');
  r = await api(CDU, 'tok-admin', 'PADRON_LISTAR', null, { como: punto1 });
  ok(r.http === 403 && /sólo puede registrar/.test(r.message || ''), 'las reglas de su perfil siguen: lo que al guardia se le rechaza, aquí también (' + (r.message || '') + ')');
  const antes = sql('ca_prueba_cdu', 'SELECT COUNT(*) FROM accesos_registros');
  r = await api(CDU, 'tok-admin', 'ACCESO_REGISTRAR', { uid: 'vp-entrada-1', tipo: 'E', codigo: '00287', capturado: '2026-12-05 10:00:00' }, { post: true, como: punto1 });
  ok(r.http === 403 && r.codigo === 'VISTA_PREVIA' && sql('ca_prueba_cdu', 'SELECT COUNT(*) FROM accesos_registros') === antes,
     'una ENTRADA en la vista previa no se registra (403 VISTA_PREVIA) y la base sigue igual');
  r = await api(CDU, 'tok-admin', 'LLAVE_ENVIO', {}, { post: true, como: punto1 });
  ok(r.http === 403 && r.codigo === 'VISTA_PREVIA', 'tampoco se da su llave de subida');
  r = await api(CDU, 'tok-admin', 'ACCESO_REGISTRAR', { uid: 'vp-entrada-2', tipo: 'E', codigo: '00287', llave_envio: llave('punto1') }, { post: true, como: punto1 });
  ok(r.http === 403 && sql('ca_prueba_cdu', 'SELECT COUNT(*) FROM accesos_registros') === antes, 'ni con la llave de subida de la cuenta: con la vista previa no se sube nada');
  r = await api(CDU, 'tok-admin', 'LOGOUT', {}, { post: true, como: punto1 });
  ok(r.status === 'success' && r.vista_previa === true, '«Salir» en la vista previa no cierra nada…');
  r = await api(CDU, 'tok-admin', 'SESION');
  ok(r.status === 'success' && r.rol === 'ADMIN', '…la sesión de Administración sigue abierta');

  // ── 3) Las cuentas de ejemplo (un perfil sin cuentas) y cada perfil con sus reglas ──
  r = await api(CDU, 'tok-admin', 'SESION', null, { como: 'rol:SUPERVISOR' });
  ok(r.status === 'success' && r.rol === 'SUPERVISOR' && r.ejemplo === true && r.nombre === 'CUENTA DE EJEMPLO', 'como la cuenta de ejemplo del supervisor (no hay ninguna de verdad)');
  r = await api(CDU, 'tok-admin', 'CURSOS_CAJA', null, { como: 'rol:SUPERVISOR' });
  ok(r.status === 'success', 'el supervisor de ejemplo baja su copia de los cursos');
  r = await api(CDU, 'tok-admin', 'TABLERO', { periodo: 'hoy' }, { como: 'rol:CLIENTE' });
  ok(r.status === 'success', 'el cliente de ejemplo ve el tablero');
  r = await api(CDU, 'tok-admin', 'PADRON_CAJA', null, { como: 'rol:CLIENTE' });
  ok(r.http === 403, '…y no la copia de la base (al cliente se le rechaza)');
  r = await api(CDU, 'tok-admin', 'TABLERO', { periodo: 'hoy' }, { como: 'rol:AVBA' });
  ok(r.status === 'success' && r.solo_personal === true, 'el personal de AVBA de ejemplo ve el tablero sólo con su gente');
  r = await api(CDU, 'tok-admin', 'SESION', null, { como: 'rol:ACCESOS' });
  ok(r.status === 'success' && r.rol === 'ACCESOS' && /^[DN]$/.test(r.turno), 'el guardia de ejemplo trae el turno del reloj (' + r.turno + ')');
  const medico = id('ca_prueba_cdu', 'medico');
  r = await api(CDU, 'tok-admin', 'MEDICO_LISTAR', null, { como: medico });
  ok(r.status === 'success', 'como el servicio médico ve sus tomas de hoy');
  r = await api(CDU, 'tok-admin', 'MEDICO_REGISTRAR', { uid: 'vp-toma-1', codigo: '00287', sistolica: 120, diastolica: 80 }, { post: true, como: medico });
  ok(r.http === 403 && r.codigo === 'VISTA_PREVIA' && sql('ca_prueba_cdu', 'SELECT COUNT(*) FROM medico_tomas') === '0', '…y una toma no se guarda');
  const lista1 = id('ca_prueba_cdu', 'lista1'), nomina = id('ca_prueba_cdu', 'nomina');
  r = await api(CDU, 'tok-admin', 'ASIS_INICIO', null, { como: lista1 });
  ok(r.status === 'success', 'como quien pasa lista ve su inicio');
  r = await api(CDU, 'tok-admin', 'ASIS_MARCAR', { marcas: [] }, { post: true, como: lista1 });
  ok(r.http === 403 && r.codigo === 'VISTA_PREVIA', '…y no marca');
  r = await api(CDU, 'tok-admin', 'ASIS_TURNOS', null, { como: nomina });
  ok(r.status === 'success', 'como Nómina ve las llegadas por turno');
  const planta = id('ca_prueba_cdu', 'planta');
  r = await api(CDU, 'tok-admin', 'CUENTAS_LISTAR', null, { como: planta });
  ok(r.http === 403, 'como el administrador de la planta: Cuentas no (es sólo de Administración AVBA)');

  // ── 4) Lo que no se puede ver ──
  r = await api(CDU, 'tok-admin', 'SESION', null, { como: id('ca_prueba_cdu', 'admin') });
  ok(r.http === 403 && r.codigo === 'VISTA_PREVIA', 'una cuenta de Administración AVBA no se ve «como» (así la ves tú)');
  r = await api(CDU, 'tok-admin', 'SESION', null, { como: 'rol:ADMIN' });
  ok(r.http === 403, 'ni Administración de ejemplo');
  await api(CDU, 'tok-admin', 'CUENTA_CREAR', { usuario: 'cdu.baja', nombre: 'Guardia de baja', rol: 'ACCESOS', turno: 'N', password: 'clave-baja-123' }, { post: true });
  const baja = id('ca_prueba_cdu', 'cdu.baja');
  await api(CDU, 'tok-admin', 'CUENTA_EDITAR', { id: Number(baja), activo: 0 }, { post: true });
  r = await api(CDU, 'tok-admin', 'SESION', null, { como: baja });
  ok(r.http === 403 && /desactivada/.test(r.message || ''), 'una cuenta desactivada no se ve (' + (r.message || '') + ')');
  r = await api(CDU, 'tok-planta', 'SESION', null, { como: punto1 });
  ok(r.http === 403, 'quien no es Administración AVBA no puede ver como otra cuenta');
  r = await api(CDU, 'tok-admin', 'VISTA_PERFILES', null, { como: punto1 });
  ok(r.http === 403, 'dentro de la vista previa no se pide la lista de perfiles');

  console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
