// API: «Sustituir toda la base con este Excel» (CDU, sólo Administración AVBA; empezar de cero, sin revisión). Pedido del usuario: «Dame la
// opción de subir esta base sin que me haga una validación, solo para sustituir todo y empezar de cero con la información». El Excel manda:
// la base queda con exactamente las personas del archivo, un carnet con otro nombre toma el del Excel (sin «Es la misma persona»), quien no
// viene sale (también quien se agregó a mano; nunca el QR propio de AVBA), los carnets ligados se sueltan y nada lo detiene (un archivo más
// viejo, la hoja ordenada…): se avisa. Las entradas y salidas, fotografías, permisos y vetos se quedan con su carnet. También: una hoja con
// títulos y sin nadie (la hoja TEMPORAL que el cliente preparó) no se anota como parte de la base. Contra las dos plantas (tests/referencia/
// plantas.sh): en ATC, la planta y el auxiliar no existe. Personas inventadas.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
const RAIZ = 'http://localhost:8796/';
const CDU = RAIZ + 'controlaccesos-cdu/api/index.php';
const ATC = RAIZ + 'controlaccesos/api/index.php';
const D = '/tmp/ca_sustituir_prueba/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const get = async (api, accion, tok, q = {}) => {
  const r = await fetch(api + '?' + new URLSearchParams({ ...q, action: accion }), { headers: { Authorization: 'Bearer ' + tok } });
  return Object.assign(await r.json().catch(() => ({})), { http: r.status });
};
const post = async (api, accion, tok, payload = {}) => {
  const r = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: JSON.stringify({ action: accion, payload }) });
  return Object.assign(await r.json().catch(() => ({})), { http: r.status });
};
const sql = (base, q) => execSync(`mysql --default-character-set=utf8mb4 -N -B ${base} -e ${JSON.stringify(q)}`).toString().trim();
const B = 'ca_prueba_cdu';
const TIT = ['CARNET', 'NOMBRE COMPLETO', 'EMPRESA', 'PUESTO', 'FECHA DE INDUCCION'];

/** Un Excel de la base de ingreso guardado en `guardado` (UTC «…Z»): hojas [[nombre, filas]] (cada hoja con sus títulos) */
function libro(ruta, guardado, hojas) {
  fs.mkdirSync(D, { recursive: true });
  fs.writeFileSync(D + 'hojas.json', JSON.stringify({ tit: TIT, hojas }));
  execSync(`python3 - "${ruta}" "${D}hojas.json" "${guardado}" <<'EOF'
import sys, json, re, zipfile, openpyxl
ruta, spec, guardado = sys.argv[1], json.load(open(sys.argv[2])), sys.argv[3]
wb = openpyxl.Workbook(); wb.remove(wb.active)
for nombre, filas in spec['hojas']:
    ws = wb.create_sheet(nombre); ws.append(spec['tit'])
    for r in filas: ws.append(r)
wb.save(ruta + '.tmp')
with zipfile.ZipFile(ruta + '.tmp') as a, zipfile.ZipFile(ruta, 'w', zipfile.ZIP_DEFLATED) as b:
    for i in a.infolist():
        d = a.read(i.filename)
        if i.filename == 'docProps/core.xml':
            d = re.sub(rb'(<dcterms:modified[^>]*>)[^<]*(</dcterms:modified>)', lambda m: m.group(1) + guardado.encode() + m.group(2), d)
        b.writestr(i, d)
EOF`);
  fs.rmSync(ruta + '.tmp', { force: true });
}
const excel = (ruta, guardado, filas) => libro(ruta, guardado, [['GE Y SUS CONTRATISTAS', filas]]);
const cargar = async (api, tok, archivo, modo, extra = {}) => {
  const fd = new FormData();
  fd.append('action', 'PADRON_IMPORTAR'); fd.append('modo', modo);
  fd.append('archivo', new Blob([fs.readFileSync(archivo)]), archivo.split('/').pop());
  for (const [k, v] of Object.entries(extra)) fd.append(k, typeof v === 'string' ? v : JSON.stringify(v));
  const r = await fetch(api, { method: 'POST', headers: { Authorization: 'Bearer ' + tok }, body: fd });
  return Object.assign(await r.json().catch(() => ({})), { http: r.status });
};
const IND = '15/11/2026';
const p = (n, nombre, emp = 'MONTAJES DEL GOLFO', puesto = 'SOLDADOR') => ['AVBA-' + String(n).padStart(4, '0'), nombre, emp, puesto, IND];
const RAMIRO = p(1, 'RAMIRO ESTEBAN VILLARREAL DUARTE'), LUCIA = p(2, 'LUCIA FERNANDA OCHOA MIRELES'), NORMA = p(3, 'NORMA ISELA TREVIÑO GARZA');
const JOEL = p(4, 'JOEL ARMANDO CASTRO PEÑA'), OSCAR = p(5, 'OSCAR IVAN PALOMARES LEAL', 'ANDAMIOS DEL NORTE');
const JOEL_DOBLE = p(6, 'JOEL ARMANDO CASTRO PEÑA');            // la misma persona con otro carnet (lo que dejó la hoja ordenada)
const TOMAS8 = p(8, 'TOMAS EDUARDO RIOS VALDEZ'), TOMAS9 = p(9, 'TOMAS EDUARDO RIOS VALDEZ');
const LUCIA_Z = p(2, 'LUCIA FERNANDA OCHOA MIRELEZ');           // corrección del nombre (una letra)
const BEATRIZ = p(3, 'BEATRIZ ADRIANA SOTO LUNA');              // el carnet 3 pasa a OTRA persona
const ALAN = p(7, 'ALAN JESUS MORENO TAPIA');                   // nuevo
const nombres = () => sql(B, 'SELECT GROUP_CONCAT(clave ORDER BY clave+0) FROM personal');
const reqDe = (c) => sql(B, `SELECT COUNT(*) FROM personal_requisitos WHERE clave='${c}'`);

// ══ Preparación: la base de antes, alguien agregado a mano, lo de OSCAR, una liga y el QR propio de AVBA ════════════════════
excel(D + 'b1.xlsx', '2026-12-05T16:00:00Z', [RAMIRO, LUCIA, NORMA, JOEL, OSCAR, JOEL_DOBLE, TOMAS8]);
let r = await cargar(CDU, 'tok-admin', D + 'b1.xlsx', 'aplicar');
ok(r.status === 'success' && nombres() === '1,2,3,4,5,6,8', 'CDU: la base de antes: ' + nombres());
r = await post(CDU, 'PADRON_GUARDAR', 'tok-admin', { nombre: 'ERNESTO JAVIER VISITANTE DE PRUEBA', empresa: 'VISITA' });
ok(r.status === 'success' && sql(B, "SELECT codigo FROM personal WHERE nombre='ERNESTO JAVIER VISITANTE DE PRUEBA'") === '10001', 'CDU: una persona agregada a mano (ID del sistema 10001)');
r = await post(CDU, 'VETO_AGREGAR', 'tok-admin', { codigo: '00005', motivo: 'Prueba de veto' });
ok(r.status === 'success', 'CDU: OSCAR (5) vetado');
r = await post(CDU, 'PERMISO_AGREGAR', 'tok-admin', { codigo: '00005', tipos: 'HERRAMIENTA', detalle: 'PULIDORA DE PRUEBA' });
ok(r.status === 'success', 'CDU: OSCAR (5) con un permiso');
const hace = (d) => new Date(Date.now() - d * 86400000).toISOString().slice(0, 10);
sql(B, `INSERT INTO accesos_registros (uid, tipo, fecha, capturado, recibido, codigo, nombre) VALUES ('sb-1', 'ENTRADA', '${hace(2)}', '${hace(2)} 06:10:00', '${hace(2)} 06:10:05', '00005', 'OSCAR IVAN PALOMARES LEAL')`);
sql(B, `INSERT INTO personal_fotos (uid, clave, codigo, foto, tomada, recibido, vigente) VALUES ('sf-5', '5', '00005', 'x5.jpg', NOW(), NOW(), 1), ('sf-8', '8', '00008', 'x8.jpg', NOW(), NOW(), 1)`);
sql(B, `INSERT INTO personal_alias (clave, codigo, nombre, de_clave, codigo_de, nombre_de, creado, creado_por, vigente) VALUES ('6', '00006', 'JOEL ARMANDO CASTRO PEÑA', '4', '00004', 'JOEL ARMANDO CASTRO PEÑA', NOW(), 'PRUEBA', 1)`);
await post(CDU, 'ASIS_PLANTA_GUARDAR', 'tok-nomina', { nombre: 'CDU' });
const PLANTA = (await get(CDU, 'ASIS_PLANTAS', 'tok-nomina')).plantas[0].id;
r = await post(CDU, 'ASIS_COLABORADOR_GUARDAR', 'tok-nomina', { nombre: 'PATRICIA ELENA GUERRA SALAS', puesto: 'CONTROL DE ACCESOS', planta_id: PLANTA });
ok(r.status === 'success' && r.qr_propio === '90001', 'CDU: el personal de AVBA con su QR propio (90001)');
ok(nombres() === '1,2,3,4,5,6,8,10001,90001', 'CDU: la base antes de sustituir: ' + nombres());

// El Excel nuevo: LUCIA con el nombre corregido, el carnet 3 con OTRA persona, TOMAS con el carnet 9, ALAN nuevo; sin OSCAR, sin el 6 ni el 10001
excel(D + 'b2.xlsx', '2026-12-10T16:00:00Z', [RAMIRO, LUCIA_Z, BEATRIZ, JOEL, ALAN, TOMAS9]);

// ══ Quién puede ═════════════════════════════════════════════════════════════════════════════════════════════════════════════
r = await cargar(CDU, 'tok-planta', D + 'b2.xlsx', 'revisar', { sustituir: '1' });
ok(r.status === 'error' && r.codigo === 'SUSTITUIR' && !r.sustituir, 'CDU: el administrador de la planta no puede: ' + r.message);
r = await cargar(CDU, 'tok-planta', D + 'b2.xlsx', 'aplicar', { sustituir: '1' });
ok(r.status === 'error' && r.codigo === 'SUSTITUIR' && nombres() === '1,2,3,4,5,6,8,10001,90001', 'CDU: …y al cargar no cambia nada');
r = await post(CDU, 'CUENTA_CREAR', 'tok-admin', { usuario: 'aux.sust', nombre: 'AUXILIAR DE PRUEBA', rol: 'AUXILIAR', password: 'clave-aux-sust-1' });
r = await post(CDU, 'LOGIN', '', { usuario: 'aux.sust', password: 'clave-aux-sust-1' });
const AUX = r.token;
r = await cargar(CDU, AUX, D + 'b2.xlsx', 'aplicar', { sustituir: '1' });
ok(r.status === 'error' && r.codigo === 'SUSTITUIR' && nombres() === '1,2,3,4,5,6,8,10001,90001', 'CDU: el auxiliar tampoco');
excel(D + 'atc.xlsx', '2026-12-10T16:00:00Z', [['00011', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO', 'SOLDADOR', IND]]);
r = await cargar(ATC, 'tok-admin', D + 'atc.xlsx', 'revisar', { sustituir: '1' });
ok(r.status === 'error' && r.codigo === 'SUSTITUIR', 'ATC: no existe');

// ══ La revisión normal sigue igual (detiene el carnet 3) y el resumen de «Sustituir» ═════════════════════════════════════════
r = await cargar(CDU, 'tok-admin', D + 'b2.xlsx', 'revisar');
ok(r.status === 'success' && !r.sustituir && (r.problemas || []).some(x => /ya es de NORMA ISELA/.test(x.motivo || '')), 'CDU: sin «sustituir», la revisión de siempre detiene el carnet 3 (otra persona)');
r = await cargar(CDU, 'tok-admin', D + 'b2.xlsx', 'revisar', { sustituir: '1' });
const S = r.sustituir || {};
ok(r.status === 'success' && S.quedan === 6 && S.entran === 1 && S.cambian === 3 && S.iguales === 2, 'CDU: quedan 6 personas (1 nueva, 3 con cambios, 2 iguales): ' + JSON.stringify({ q: S.quedan, e: S.entran, c: S.cambian, i: S.iguales }));
ok(S.salen === 3 && (S.salen_lista || []).map(x => x.carnet).sort().join(',') === '10001,AVBA-0005,AVBA-0006' &&
   (S.salen_lista || []).some(x => x.carnet === '10001' && x.avisos.some(a => /se agregó a mano/.test(a))), 'CDU: salen 3, también el agregado a mano (nunca el 90001)');
ok(S.pasan_carnet === 1 && S.pasan_lista[0].antes === 'AVBA-0008' && S.pasan_lista[0].ahora === 'AVBA-0009', 'CDU: TOMAS pasa del carnet 8 al 9');
ok(S.renombres_total === 2 && S.renombres_otra === 1 && S.renombres[0].carnet === 'AVBA-0003' && S.renombres[0].otra === true && S.renombres[1].otra === false,
   'CDU: 2 carnets toman otro nombre, primero el que pasa a OTRA persona: ' + JSON.stringify(S.renombres));
ok((S.avisos || []).some(a => a.t === 'otra') && !(S.avisos || []).some(a => a.t === 'viejo'), 'CDU: el aviso de que un carnet pasa a otra persona (informa, no detiene)');
ok(S.propios === 1 && S.ligas === 1 && S.no_se_cargan === 0 && (S.colores || {}).verde + (S.colores || {}).amarillo + (S.colores || {}).rojo + (S.colores || {}).sin === 6,
   'CDU: el QR propio no se toca, la liga se suelta, nada se queda sin cargar y los colores de la caseta: ' + JSON.stringify(S.colores));
ok(!(r.problemas || []).length && (r.reemplazo || {}).bloqueo === '', 'CDU: nada se detiene');
ok(nombres() === '1,2,3,4,5,6,8,10001,90001', 'CDU: revisar no cambia nada');

// ══ Sustituir ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
const vPadron = sql(B, "SELECT valor FROM ca_ajustes WHERE clave='padron_version'");
r = await cargar(CDU, 'tok-admin', D + 'b2.xlsx', 'aplicar', { sustituir: '1' });
ok(r.status === 'success' && r.aplicado && /^Base sustituida con este Excel: quedan 6 personas/.test(r.message) && /2 carnets tomaron el nombre que trae el Excel/.test(r.message) &&
   /Se quitaron de la base 3 personas/.test(r.message), 'CDU: sustituye: ' + r.message);
ok(nombres() === '1,2,3,4,7,9,90001', 'CDU: la base queda con las del Excel y el QR propio: ' + nombres());
ok(sql(B, "SELECT nombre FROM personal WHERE clave='3'") === 'BEATRIZ ADRIANA SOTO LUNA' && sql(B, "SELECT nombre FROM personal WHERE clave='2'") === 'LUCIA FERNANDA OCHOA MIRELEZ',
   'CDU: el carnet 3 tomó el nombre del Excel y LUCIA el corregido (sin aprobar nada)');
ok(sql(B, "SELECT CONCAT_WS('|', clave, vigente) FROM personal_fotos WHERE uid='sf-8'") === '9|1', 'CDU: la fotografía de TOMAS pasó con él al carnet 9');
ok(sql(B, "SELECT COUNT(*) FROM accesos_registros WHERE codigo='00005'") === '1' && sql(B, "SELECT COUNT(*) FROM personal_permisos WHERE clave='5' AND activo=1") === '1' &&
   sql(B, "SELECT COUNT(*) FROM personal_vetos WHERE clave='5' AND vigente=1") === '1' && sql(B, "SELECT COUNT(*) FROM personal_fotos WHERE clave='5' AND vigente=1") === '1',
   'CDU: la entrada, el permiso, el veto y la fotografía de OSCAR se quedan con su carnet');
ok(reqDe(5) === '0' && reqDe(6) === '0' && reqDe(7) === '1', 'CDU: los requisitos de quien salió salieron con él; ALAN tiene los suyos');
ok(sql(B, "SELECT COUNT(*) FROM personal_alias WHERE vigente=1") === '0', 'CDU: la liga se soltó');
ok(sql(B, "SELECT valor FROM ca_ajustes WHERE clave='padron_version'") !== vPadron, 'CDU: las tabletas bajan la base nueva (cambió su versión)');
const h = JSON.parse(sql(B, 'SELECT resumen FROM personal_cargas ORDER BY id DESC LIMIT 1') || '{}');
ok(h.sustituida === true && h.renombres_total === 2 && h.quitados === 3 && (h.renombres || []).some(x => x.carnet === 'AVBA-0003' && x.ahora === 'BEATRIZ ADRIANA SOTO LUNA'),
   'CDU: el historial lo dice: base sustituida, quién tomó otro nombre y quién salió');

// ══ Un Excel más viejo que el último: se avisa y se sustituye igual (el Excel manda); OSCAR vuelve y recupera lo suyo ════════
excel(D + 'viejo.xlsx', '2026-12-08T16:00:00Z', [RAMIRO, LUCIA_Z, BEATRIZ, JOEL, OSCAR, ALAN, TOMAS9]);
r = await cargar(CDU, 'tok-admin', D + 'viejo.xlsx', 'revisar', { sustituir: '1' });
ok(r.status === 'success' && ((r.sustituir || {}).avisos || []).some(a => a.t === 'viejo' && /antes que el último que se cargó/.test(a.x)), 'CDU: un Excel más viejo: se avisa');
r = await cargar(CDU, 'tok-admin', D + 'viejo.xlsx', 'aplicar', { sustituir: '1' });
ok(r.status === 'success' && nombres() === '1,2,3,4,5,7,9,90001', 'CDU: …y se sustituye igual (no lo detiene): ' + nombres());
r = await get(CDU, 'PERSONA_EN_LINEA', 'tok-admin', { id: '00005' });
ok(r.status === 'success' && r.persona && r.foto && r.veto && (r.permisos || []).length === 1, 'CDU: OSCAR vuelve con su fotografía, su veto y su permiso');

// ══ Una hoja con títulos y sin nadie no se anota como parte de la base ═══════════════════════════════════════════════════════
const hojas = () => sql(B, "SELECT valor FROM ca_ajustes WHERE clave='ingreso_hojas'").replace(/\\n|\n/g, ' | ');
libro(D + 'con_temporal.xlsx', '2026-12-12T16:00:00Z', [['GE Y SUS CONTRATISTAS', [RAMIRO, LUCIA_Z, BEATRIZ, JOEL, OSCAR, ALAN, TOMAS9]],
                                                      ['TEMPORAL', [['AVBA-1001', '', '', '', ''], ['AVBA-1002', '', '', '', '']]]]);
r = await cargar(CDU, 'tok-admin', D + 'con_temporal.xlsx', 'aplicar');
ok(r.status === 'success' && (r.hojas || []).some(x => x.nombre === 'TEMPORAL' && x.leida && x.personas === 0) && hojas() === 'GE Y SUS CONTRATISTAS',
   'CDU: la hoja TEMPORAL (sólo números, sin nadie) se lee pero no se anota como parte de la base: ' + hojas());
excel(D + 'sin_temporal.xlsx', '2026-12-13T16:00:00Z', [RAMIRO, LUCIA_Z, BEATRIZ, JOEL, OSCAR, ALAN, TOMAS9]);
r = await cargar(CDU, 'tok-admin', D + 'sin_temporal.xlsx', 'revisar');
ok(r.status === 'success' && !r.hojas_faltan, 'CDU: el siguiente Excel sin la hoja TEMPORAL no «le falta una hoja»');
sql(B, "UPDATE ca_ajustes SET valor = CONCAT(valor, '\\nTEMPORAL') WHERE clave = 'ingreso_hojas'");
r = await cargar(CDU, 'tok-admin', D + 'con_temporal.xlsx', 'revisar');
ok(r.status === 'success' && !r.hojas_faltan, 'CDU: si ya estaba anotada (una carga de antes), basta con que venga aunque esté vacía');
r = await cargar(CDU, 'tok-admin', D + 'sin_temporal.xlsx', 'revisar');
ok(r.status === 'success' && (r.hojas_faltan || []).join() === 'TEMPORAL', 'CDU: …y si ya estaba anotada y no viene, se avisa como siempre');

// ══ Una hoja copiada encima de otra (15/12/2026: la hoja EMERSON del cliente llegó con la gente de PARO) ═════════════════════
// Se dice en rojo (la revisión normal, el resumen de «Sustituir» y el auxiliar, que no lo carga); con «Sustituir», la gente que sólo
// venía en esa hoja sale de la base
const PARO = Array.from({ length: 12 }, (_, i) => p(4001 + i, 'PERSONA DE PRUEBA PARO NUMERO ' + (i + 1), 'PARO PRUEBA'));
const EMERSON = Array.from({ length: 12 }, (_, i) => p(1001 + i, 'PERSONA DE PRUEBA EMERSON NUMERO ' + (i + 1), 'EMERSON PRUEBA'));
const GE = [RAMIRO, LUCIA_Z, BEATRIZ, JOEL, OSCAR, ALAN, TOMAS9];
libro(D + 'tres.xlsx', '2026-12-14T16:00:00Z', [['GE Y SUS CONTRATISTAS', GE], ['EMERSON', EMERSON], ['PARO', PARO]]);
r = await cargar(CDU, 'tok-admin', D + 'tres.xlsx', 'aplicar');
ok(r.status === 'success' && !r.hojas_iguales && sql(B, "SELECT COUNT(*) FROM personal WHERE empresa='EMERSON PRUEBA'") === '12', 'CDU: la base con sus tres hojas (sin aviso de hojas iguales)');
libro(D + 'copiada.xlsx', '2026-12-15T16:00:00Z', [['GE Y SUS CONTRATISTAS', GE], ['EMERSON', PARO], ['PARO', PARO]]);
r = await cargar(CDU, 'tok-admin', D + 'copiada.xlsx', 'revisar');
const HI = (r.hojas_iguales || [])[0] || {};
ok(r.status === 'success' && HI.iguales === 12 && HI.hojas.join() === 'EMERSON,PARO' && /mismas 12 personas/.test(HI.mensaje || ''), 'CDU: la revisión dice que EMERSON y PARO traen a las mismas personas: ' + HI.mensaje);
r = await cargar(CDU, 'tok-admin', D + 'copiada.xlsx', 'revisar', { sustituir: '1' });
const SC = r.sustituir || {};
ok(r.status === 'success' && (SC.avisos || [])[0] && SC.avisos[0].t === 'copia' && SC.salen === 12 && !('EMERSON' in (SC.por_hoja || {})),
   'CDU: el resumen de «Sustituir» lo dice primero y salen las 12 de EMERSON: ' + JSON.stringify({ salen: SC.salen, por_hoja: SC.por_hoja }));
r = await cargar(CDU, AUX, D + 'copiada.xlsx', 'aplicar');
ok(r.status === 'error' && r.codigo === 'AUXILIAR' && /copió encima/.test(r.message || '') && sql(B, "SELECT COUNT(*) FROM personal WHERE empresa='EMERSON PRUEBA'") === '12',
   'CDU: el auxiliar no lo carga: ' + r.message);

// ══ Un error del servidor: Administración ve el motivo y queda en el «Diagnóstico de la app» con su referencia ════════════════
const conFalla = async (tok, accion) => {
  const r2 = await fetch(CDU + '?' + new URLSearchParams({ action: accion }), { headers: { Authorization: 'Bearer ' + tok, 'X-Prueba-Excepcion': accion } });
  return Object.assign(await r2.json().catch(() => ({})), { http: r2.status });
};
r = await conFalla('tok-admin', 'PADRON_CARGAS');
ok(r.http === 500 && r.codigo === 'SERVIDOR' && /^S-[0-9A-F]{6}$/.test(r.referencia || '') && /Motivo: RuntimeException: Error de prueba en PADRON_CARGAS/.test(r.message || ''),
   'Administración ve la referencia y el motivo: ' + r.message);
const diag = sql(B, `SELECT CONCAT_WS('|', tipo, pantalla, cuenta) FROM app_diagnosticos WHERE texto LIKE '%${r.referencia}%'`);
ok(diag === 'otro|servidor: PADRON_CARGAS|admin', 'CDU: quedó en el diagnóstico de la app: ' + diag);
r = await get(CDU, 'APP_DIAGNOSTICOS', 'tok-admin', { tipo: 'fallas' });
ok(r.status === 'success' && (r.reportes || []).some(x => /Error del servidor · referencia S-/.test(x.texto || '')), 'CDU: «Diagnóstico de la app» lo enseña');
r = await conFalla('tok-punto1', 'ACCESOS_COPIA');
ok(r.http === 500 && /^S-[0-9A-F]{6}$/.test(r.referencia || '') && !/Motivo/.test(r.message || ''), 'El guardia sólo ve la referencia (sin el detalle): ' + r.message);

console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTodo bien');
process.exit(fallas ? 1 : 0);
