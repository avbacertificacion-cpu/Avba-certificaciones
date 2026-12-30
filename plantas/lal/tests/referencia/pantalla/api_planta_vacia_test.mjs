// UNA PLANTA RECIÉN INSTALADA (cuidado 18): instalar.php no carga sql/esquema-inicial.sql; cada tabla nace la primera vez que se usa.
// Las demás pruebas empiezan con el esquema completo, así que no veían una acción que lee una tabla que en la planta nueva todavía no
// existe (pasó en LAL el 22/12/2026: «Por revisar» del control documental leía ca_ajustes antes de que nadie la creara). Aquí cada acción
// de la API se pide en una base donde sólo está lo que crea el inicio de sesión: ninguna puede responder un error del servidor ni dejar en
// el registro de PHP que le falta una tabla. Uso: node api_planta_vacia_test.mjs LAL
// (sin nada, las tres plantas). Todo inventado.
import { execSync } from 'node:child_process';
import fs from 'node:fs';

const B = 'http://localhost:8796/', LOG = '/tmp/ca-php-8796.log';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const PLANTAS = [['ATC', 'controlaccesos', 'ca_prueba'], ['CDU', 'controlaccesos-cdu', 'ca_prueba_cdu'], ['LAL', 'controlaccesos-lal', 'ca_prueba_lal']].filter(x => !process.argv[2] || x[0] === process.argv[2]);
const hoy = new Date().toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' }).slice(0, 10);
// Lo que cada acción necesita para llegar a su consulta (sin esto sólo dirían «falta…»)
const DATOS = {
  TABLERO: { desde: hoy, hasta: hoy }, TABLERO_EXCEL: { desde: hoy, hasta: hoy }, TABLERO_PDF: { desde: hoy, hasta: hoy }, TABLERO_INC_PDF: { desde: hoy, hasta: hoy },
  MEDICO_TABLERO: { desde: hoy, hasta: hoy }, MEDICO_EXCEL: { desde: hoy, hasta: hoy }, MEDICO_PDF: { desde: hoy, hasta: hoy }, MEDICO_PERSONA: { id: '287' }, MEDICO_EXISTEN: { uids: 'a1' },
  ACCESOS_PERSONA: { id: '287' }, PERSONA_EN_LINEA: { id: '287' }, CURSOS_PERSONA: { id: '287' }, PERMISOS_PERSONA: { q: 'RAMIRO' }, PADRON_FICHA: { id: '1' }, ACCESOS_EXISTEN: { uids: 'a1' },
  ACCESOS_ALERTAS_16H: { movs_desde: 0, obs_v: '', fotos_v: '', vetos_v: '', incp_v: '', desc_v: '' }, ACCESOS_PDF: { fecha: hoy, turno: 'D' }, ACCESOS_PDF_DATOS: { fecha: hoy, turno: 'D' },
  ASIS_LISTA: { fecha: hoy, planta_id: 1 }, ASIS_TURNOS: { fecha: hoy }, ASIS_SEMANA: { desde: hoy }, ASIS_SEMANA_EXCEL: { desde: hoy }, ASIS_PLANTILLA: { desde: hoy }, ASIS_PAGOS: { desde: hoy }, ASIS_PAGOS_EXCEL: { desde: hoy },
  ASIS_CUENTA_PAGO: { colaborador_id: 1 }, ASIS_COLABORADOR_GUARDAR: { nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', planta_id: 1, puesto: 'Paramédicos', turno: 'D' }, ASIS_PLANTA_GUARDAR: { nombre: 'Planta Norte' },
  ASIS_SUELDO_GUARDAR: { puesto: 'Paramédicos', monto: 500, desde: hoy }, ASIS_APOYO_GUARDAR: { monto: 350, desde: hoy }, ASIS_CARNETS_APAGAR: { apagar: 1 }, ASIS_CREDENCIAL_NUEVA: { modo: 'revisar' },
  QR_ETIQUETAS: { quien: 'todos' }, CARNETS_INGRESO: { cuantos: 1 }, CARNETS_AVBA: { cuantos: 1 }, CARNETS_PDF: { quien: 'todos' }, REG_LISTAR: { estado: 'P' }, REG_VER: { id: 1 }, INC_CORREO_ESTADO: { ids: '1' },
  PADRON_GUARDAR: { codigo: '287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'MONTAJES DEMO', cargo: 'SOLDADOR' }, PERMISO_AGREGAR: { uid: 'p1', codigo: '287', tipos: 'HERRAMIENTA', detalle: 'TALADRO' },
  VETO_AGREGAR: { codigo: '287', motivo: 'Prueba' }, OMITIR: { fecha: hoy, motivo: 'Prueba' }, CUENTA_CREAR: { usuario: 'caseta.demo', nombre: 'Caseta demo', rol: 'ACCESOS', turno: 'D', password: 'Muro-Alto-38' },
  ACCESO_REGISTRAR: { uid: 'r1', tipo: 'E', codigo: '287', capturado: hoy + ' 06:00:00' }, ACCESO_INCIDENCIA: { uid: 'i1', tipo: 'CONDUCTA', codigo: '287', detalle: 'Prueba' }, ACCESO_OBSERVACION: { uid: 'o1', codigo: '287', articulos: 'RELOJ' },
  ACCESO_TEMPORAL: { uid: 't1', tipo: 'E', credencial: 'VLAL-0100' }, ACCESOS_DAR_SALIDA: { codigo: '287' }, MEDICO_REGISTRAR: { uid: 'm1', id: '287', sistolica: 120, diastolica: 80 }, DESCANSO_AGREGAR: { ids: '287', desde: hoy },
  MED_REPORTE_ENVIAR: { uid: 'mr1', fecha: hoy, turno: 'D', cantidad: 0, archivos: 0 }, IND_REPORTE_ENVIAR: { uid: 'ir1', fecha: hoy, cantidad: 0, archivos: 0 }, CORREO_DESTINO_GUARDAR: { nombre: 'Demo', correo: 'demo@ejemplo.com' },
  SP_ENLACE_GUARDAR: { enlace: 'https://demo.sharepoint.com/x' }, SUP_ENLACE: { base: B }, SUP_ENLACE_NUEVO: { base: B }, REG_ENLACE: { base: B }, REG_ENLACE_NUEVO: { base: B }, APP_DIAGNOSTICO: { reportes: [{ uid: 'd1', tipo: 'otro', texto: 'prueba' }] },
  SUP_INCIDENCIA: { uid: 's1', codigo: '287', tipo: 'EPP', quien: 'JUAN' }, DOC_EMPRESA_GUARDAR: { nombre: 'Montajes Demo', sin_cuenta: 1, usuario: 'montajes', password: 'Muro-Alto-26' }, DOC_INVITAR: { correo: 'demo@ejemplo.com', empresa: 'Montajes Demo', aunque: 1 },
  DOC_TIPO_GUARDAR: { nombre: 'Constancia', ambito: 'E', vigencia: 'N' }, DOC_EMPRESA: { id: 1 }, DOC_PERSONA: { id: 1 }, DOC_QR: { id: 1 }, DOC_CUMPLE: { empresa_id: 1, todo: 'todos' }, DOC_IA_GUARDAR: { modo: 'aviso', activa: 1 },
  DOC_PERSONA_GUARDAR: { empresa_id: 1, nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', puesto: 'SOLDADOR' }, DRIVE_PAUSA: { pausa: 1 }, VERIFICAR_MI_CONTRASENA: { password: 'Admin2026xx' }, PADRON_LISTAR: { q: '' },
};
// Con el despliegue de cada acción: las consultas también se piden por GET; éstas no se prueban aquí (cambian la sesión de la prueba)
const FUERA = ['LOGIN', 'LOGOUT', 'INSTALAR', 'INSTALAR_ESTADO', 'CAMBIAR_MI_CONTRASENA', 'CORREO_PRUEBA'];
const ACCIONES = [...new Set([...fs.readFileSync('api/index.php', 'utf8').matchAll(/case '([A-Z0-9_]+)'/g)].map(m => m[1]))].filter(a => !FUERA.includes(a));
ok(ACCIONES.length > 140, `Las acciones de la API: ${ACCIONES.length}`);

for (const [nombre, carpeta, base] of PLANTAS) {
  const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base}`, { input: q }).toString().trim();
  const pedir = async (accion, tok, payload = {}, metodo = 'POST') => {
    const h = tok ? { Authorization: 'Bearer ' + tok } : {};
    const r = metodo === 'GET' ? await fetch(B + carpeta + '/api/index.php?' + new URLSearchParams({ ...payload, action: accion }), { headers: h })
      : await fetch(B + carpeta + '/api/index.php', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, h), body: JSON.stringify({ action: accion, payload }) });
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (e) {}
    return { http: r.status, j, crudo: t };
  };
  sql(`DROP DATABASE ${base}; CREATE DATABASE ${base} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`);
  let r = await pedir('INSTALAR', '', { clave: 'clave-local-prueba', usuario: 'admin', nombre: 'Administración', password: 'Admin2026xx' });
  r = await pedir('LOGIN', '', { usuario: 'admin', password: 'Admin2026xx' });
  const tok = r.j?.token;
  ok(!!tok, `${nombre}: la planta recién instalada, con su primera cuenta (${r.j?.message || ''})`);
  const deBase = sql('SHOW TABLES').split('\n');
  const limpiar = () => { const t = sql('SHOW TABLES').split('\n').filter(x => x && !deBase.includes(x)); if (t.length) sql('SET FOREIGN_KEY_CHECKS=0;' + t.map(x => `DROP TABLE \`${x}\`;`).join('')); };
  const errores = [], avisos = [];
  for (const a of ACCIONES) for (const metodo of ['GET', 'POST']) {
    limpiar();
    const ini = fs.statSync(LOG).size;
    r = await pedir(a, tok, DATOS[a] || {}, metodo);
    const fd = fs.openSync(LOG, 'r'), n = fs.fstatSync(fd).size - ini, buf = Buffer.alloc(Math.max(0, n)); if (n > 0) fs.readSync(fd, buf, 0, n, ini); fs.closeSync(fd);
    const falta = [...buf.toString().matchAll(/Table '[^']+\.([^'.]+)' doesn't exist/g)].map(m => m[1]);
    if (!r.j || r.http >= 500 || r.j.codigo === 'SERVIDOR') errores.push(`${a} (${metodo}): ${r.j ? r.j.message : r.crudo.slice(0, 200)}`);
    else if (falta.length) avisos.push(`${a} (${metodo}): falta ${[...new Set(falta)].join(', ')}`);
  }
  ok(!errores.length, `${nombre}: ninguna acción responde un error del servidor en una base recién nacida${errores.length ? '\n        ' + errores.join('\n        ') : ''}`);
  ok(!avisos.length, `${nombre}: ninguna se topa con una tabla que todavía no existe${avisos.length ? '\n        ' + avisos.join('\n        ') : ''}`);
}
console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO BIEN');
process.exit(fallas ? 1 : 0);
