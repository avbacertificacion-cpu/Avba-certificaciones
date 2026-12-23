// LA BASE DE PERSONAL POR EMPRESA (TMZ, cuidado 54; api/BaseEmpresas.php). Pedido del usuario (23/12/2026): una hoja que revisa la persona de la
// planta, ordenada por empresa (su nombre, su correo y abajo su gente), con apto sí o no: «si dice no, solo no lo deje entrar. Y si no aparece en
// la base de datos, obviamente no va a entrar… Al momento de enviar los QRs y yo darle enviar por empresa, que tome el correo que está frente a esa
// empresa y envíe todos los QRs que corresponden a ese segmento».
//  1) leer la hoja y lo que se avisa  2) quién entra y quién no  3) cada persona conserva su QR  4) la mitad de la gente que desaparece no se
//  aplica sola  5) la copia automática de Google  6) los QR de una empresa a su correo  7) quién puede.
// Contra la planta TMZ (plantas.sh) y un servidor de correo de prueba. Personas, empresas y correos inventados.
import { execSync, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { smtpFalso } from './smtp_falso.mjs';

const TMZ = 'http://localhost:8796/controlaccesos-tmz/';
const PUERTO_SMTP = 2528, DE = 'certificaciones@avba.com.mx';
const CONFIG_GESTION = '/tmp/ca-plantas/config/config.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = (q, base = 'ca_prueba_tmz') => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const leer = async r => { const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch (e) {} return Object.assign(j, { http: r.status, crudo: t }); };
const post = async (a, tok, payload = {}, h = {}) => leer(await fetch(TMZ + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok, ...h }, body: JSON.stringify({ action: a, payload }) }));
const get = async (a, tok, q = {}, h = {}) => leer(await fetch(TMZ + 'api/index.php?' + new URLSearchParams({ ...q, action: a }), { headers: { Authorization: 'Bearer ' + tok, ...h } }));
const esperar = ms => new Promise(r => setTimeout(r, ms));
const uid = (n => () => 'be-' + Date.now().toString(36) + '-' + String(++n).padStart(4, '0'))(0);
const AHORA = new Date().toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' });

// ── Una hoja como la de la planta: [empresa, correo] abre un bloque y [nombre, área, apto, nota, tipo] es su gente ──
const TITULOS = ['TIPO', 'EMPRESA / NOMBRE', 'CORREO DE LA EMPRESA / ÁREA', '¿APTO?', 'OBSERVACIONES / MOTIVO'];
function excel(bloques, titulos = TITULOS) {
  const filas = [];
  for (const [emp, correo, gente] of bloques) {
    filas.push(['EMPRESA', emp, correo, '', '']);
    for (const [n, area, apto, nota, tipo] of gente) filas.push([tipo ?? 'CONTRATISTA', n, area ?? '', apto ?? '', nota ?? '']);
    filas.push(['', '', '', '', '']);
  }
  const f = `/tmp/ca-base-emp-${process.pid}.xlsx`;
  execFileSync('php', ['-r', 'require "api/lib/xlsx.php"; [$t, $f] = json_decode(stream_get_contents(STDIN), true); $x = new XlsxSimple(); $x->hoja("PERSONAL", $t, $f, [], [], ["Personal por empresa", "Una línea de ayuda"]); $x->hoja("CÓMO SE LLENA", ["REGLA"], [["Escribe SÍ o NO"]]); $x->guardar($argv[1]);', f], { input: JSON.stringify([titulos, filas]) });
  const b = fs.readFileSync(f); fs.unlinkSync(f); return b;
}
async function subir(b, tok = 'tok-planta', extra = {}, h = {}) {
  const fd = new FormData(); fd.append('action', 'BASE_EMPRESAS_CARGAR');
  for (const k in extra) fd.append(k, extra[k]);
  if (b) fd.append('archivo', new Blob([b]), 'BASE.xlsx');
  return leer(await fetch(TMZ + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer ' + tok, ...h }, body: fd }));
}
const qrDe = n => sql(`SELECT codigo FROM base_personas WHERE nombre = '${n}'`);
const q = c => JSON.parse(sql(`SELECT datos FROM personal_requisitos WHERE clave = '${c}'`) || '{}').q || JSON.parse(sql(`SELECT datos FROM personal_requisitos WHERE clave = '${c}'`) || '{}');
const entrada = async (codigo, tipo = 'entrada') => post('ACCESO_REGISTRAR', 'tok-punto1', { uid: uid(), tipo, capturado: AHORA, lugar: 'ACCESO', codigo, origen: 'tarjeta', modo_equipo: '' });

const [RAMIRO, LUCIA, BRUNO, ELSA, TOBIAS] = ['RAMIRO ESTEBAN VILLARREAL DUARTE', 'LUCIA FERNANDA MOTA ARIZPE', 'BRUNO ALEJANDRO CANTU LERMA', 'ELSA MARINA OCHOA TREJO', 'TOBIAS JAVIER QUEZADA RIOS'];
const montajes = gente => ['Montajes Demo, S.A. de C.V.', 'Obra@Montajes-Demo.com ; rh@montajes-demo.com', gente];
const base = [montajes([[RAMIRO, 'AREAS VERDES', 'SÍ'], [LUCIA, 'MANTENIMIENTO', 'NO', 'Falta su examen médico']]),
              ['TORTILLERIA LA MUESTRA', '', [[BRUNO, 'COCINA', '', '', 'TEMPORAL'], [ELSA, 'COCINA', 'si', '', 'TEMPORAL']]]];

const smtp = await smtpFalso({ puerto: PUERTO_SMTP });
try {
  // ══ 1) Leer la hoja ══
  let r = await get('BASE_EMPRESAS', 'tok-planta');
  ok(r.status === 'success' && r.empresas.length === 0 && r.escribe === true && r.drive.activa === false, 'antes de cargarla, la página está vacía');
  r = await entrada('30555');
  ok(r.status === 'success' && !r.denegado, 'con la base vacía no se le niega la entrada a nadie');
  r = await subir(excel(base));
  ok(r.status === 'success' && r.resultado === 'cargada' && r.cifras.personas === 4 && r.cifras.empresas === 2 && r.cifras.aptas === 2 && r.cifras.no_aptas === 1 && r.cifras.sin_revisar === 1 && r.cifras.sin_correo === 1 && r.cifras.nuevas === 4, 'se lee con sus títulos aunque arriba traiga renglones: «' + r.message + '»');
  const ID = Object.fromEntries([RAMIRO, LUCIA, BRUNO, ELSA].map(n => [n, qrDe(n)]));
  ok(Object.values(ID).every(c => /^300\d\d$/.test(c)) && new Set(Object.values(ID)).size === 4, 'cada persona recibe su número, desde el 30001: ' + Object.values(ID).join(', '));
  r = await get('BASE_EMPRESAS', 'tok-planta');
  const M = r.empresas.find(e => /^Montajes/.test(e.nombre)), T = r.empresas.find(e => /^TORT/.test(e.nombre));
  ok(M.correos === 'obra@montajes-demo.com, rh@montajes-demo.com' && T.correos === '' && M.personas.length === 2 && M.sin_enviar === 2 && M.enviado === '', 'cada empresa con su correo (puede traer varios) y su gente');
  ok(sql(`SELECT CONCAT(empresa, '|', cargo) FROM personal WHERE clave = '${ID[RAMIRO]}'`) === 'MONTAJES DEMO, S.A. DE C.V.|AREAS VERDES', 'y queda en la base de la caseta con su empresa y su área');
  const ver = sql("SELECT valor FROM ca_ajustes WHERE clave LIKE '%personal%version%' OR clave LIKE '%base%version%' LIMIT 1");
  r = await subir(excel(base));
  ok(r.resultado === 'cargada' && r.cifras.nuevas === 0 && r.cifras.fuera === 0 && ver === sql("SELECT valor FROM ca_ajustes WHERE clave LIKE '%personal%version%' OR clave LIKE '%base%version%' LIMIT 1"), 'la misma hoja otra vez no cambia nada');
  r = await subir(excel([['X DEMO', 'no-es-correo', [[TOBIAS, '', 'TAL VEZ']]], ...base, ['X DEMO', 'x@demo.com', [[TOBIAS, '', 'SI']]]]));
  ok(r.avisos.some(a => /no-es-correo.*no es un correo válido/.test(a)) && r.avisos.some(a => /dice «TAL VEZ»/.test(a)) && r.avisos.some(a => /X DEMO viene dos veces/.test(a)) && r.avisos.some(a => new RegExp(TOBIAS + ' viene dos veces').test(a)), 'avisa lo que no se entiende: un correo malo, un apto raro, una empresa y una persona repetidas');
  const IDT = qrDe(TOBIAS);
  ok(sql(`SELECT apto FROM base_personas WHERE clave = '${IDT}'`) === '' && sql("SELECT correos FROM base_empresas WHERE nombre = 'X DEMO'") === 'x@demo.com', 'y con una persona repetida vale lo más estricto');
  r = await subir(excel(base));
  ok(r.cifras.fuera === 1 && r.cifras.empresas === 2, 'los que se quitan dejan de venir');
  r = await subir(excel([[RAMIRO, '', []]].map(() => ['', '', [[RAMIRO, '', 'SI']]])));
  ok(r.status === 'error' && /ninguna persona/.test(r.message) && sql('SELECT COUNT(*) FROM base_personas WHERE vigente = 1') === '4', 'una hoja sin nadie debajo de una empresa no borra la base');
  r = await subir(excel(base, ['ID', 'NOMBRE', 'EMPRESA', 'CARGO', 'NOTA']));
  ok(r.status === 'error' && /No es la base por empresa/.test(r.message), 'otro Excel no se acepta aquí');
  const fd = new FormData(); fd.append('action', 'PADRON_IMPORTAR'); fd.append('modo', 'revisar'); fd.append('archivo', new Blob([excel(base)]), 'BASE.xlsx');
  r = await leer(await fetch(TMZ + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer tok-admin' }, body: fd }));
  ok(r.status === 'error' && /Personal por empresa/.test(r.message), 'y ésta no se carga por «Cargar Excel»: manda a su página («' + r.message + '»)');

  // ══ 2) Quién entra ══
  ok(q(ID[RAMIRO]).ap === 1 && q(ID[RAMIRO]).dn === undefined, 'apto SÍ: sin motivo para negarle');
  r = await entrada(ID[RAMIRO]); ok(r.status === 'success' && !r.denegado, 'entra');
  r = await entrada(ID[LUCIA]); ok(r.denegado === 'ACCESO DENEGADO: NO APTO · FALTA SU EXAMEN MÉDICO', 'apto NO: «' + r.denegado + '»');
  r = await entrada(ID[BRUNO]); ok(/TODAVÍA NO LA REVISA/.test(r.denegado), 'sin revisar (¿APTO? vacío): «' + r.denegado + '»');
  r = await entrada('30555'); ok(/NO ESTÁ EN LA BASE DE PERSONAL DE LA PLANTA/.test(r.denegado), 'quien no está en la base: «' + r.denegado + '»');
  r = await entrada('30555', 'salida'); ok(r.status === 'success' && !r.denegado, 'su salida sí se registra');
  r = await get('PERSONA_EN_LINEA', 'tok-punto1', { id: ID[LUCIA] });
  ok(/NO APTO · FALTA SU EXAMEN/.test(r.crudo.normalize('NFC')) || /NO APTO/.test(r.crudo), 'la consulta en línea de la tableta también lo sabe');
  // Personal de AVBA con su QR propio: no depende de la hoja
  sql(`INSERT INTO personal (clave, codigo, nombre, empresa, cargo, creado, actualizado, actualizado_por) VALUES ('70001', '70001', 'INES PAOLA MURO CANO', 'AVBA', 'PARAMEDICO', NOW(), NOW(), 'PRUEBA')`);
  await subir(excel(base));
  r = await entrada('70001'); ok(r.status === 'success' && !r.denegado, 'el personal de AVBA con su QR propio (70001) entra aunque no venga en la hoja');

  // ══ 3) Cada quien conserva su QR ══
  const cambiada = [montajes([['RAMIRO ESTEVAN VILLARREAL DUARTE', 'AREAS VERDES', 'SI'], [BRUNO, 'COCINA', 'SI']]), ['TORTILLERIA LA MUESTRA', 'pedidos@tortilleria-demo.com', [[ELSA, 'COCINA', 'SI']]]];
  r = await subir(excel(cambiada));
  ok(qrDe('RAMIRO ESTEVAN VILLARREAL DUARTE') === ID[RAMIRO] && r.avisos.some(a => /Nombre corregido, con su mismo QR/.test(a)), 'corregir una letra de su nombre: su mismo QR, y lo dice');
  ok(qrDe(BRUNO) === ID[BRUNO] && sql(`SELECT empresa FROM personal WHERE clave = '${ID[BRUNO]}'`) === 'MONTAJES DEMO, S.A. DE C.V.', 'pasar de una empresa a otra: su mismo QR');
  r = await entrada(ID[LUCIA]); ok(/YA NO ESTÁ EN LA BASE DE PERSONAL/.test(r.denegado), 'a quien se borra de la hoja: «' + r.denegado + '»');
  r = await subir(excel(base));
  ok(qrDe(LUCIA) === ID[LUCIA] && qrDe(RAMIRO) === ID[RAMIRO] && r.cifras.nuevas === 0, 'si regresa, es la misma, con su QR de siempre');
  r = await subir(excel([montajes([[TOBIAS, 'AREAS VERDES', 'SI'], [LUCIA, 'MANTENIMIENTO', 'SI']]), base[1]]));
  ok(qrDe(TOBIAS) === IDT && IDT !== ID[RAMIRO], 'quien se había ido y regresa con otra empresa: su mismo QR; y escribirla encima de otra persona nunca le da el de ella');
  r = await entrada(ID[LUCIA]); ok(!r.denegado, 'al cambiar su NO por un SÍ, ya entra');
  await subir(excel(base));

  // ══ 4) La mitad de la gente que desaparece ══
  const NOM = ['ADRIAN', 'BEATRIZ', 'CARLOS', 'DANIELA', 'ERNESTO', 'FABIOLA', 'GERARDO', 'HILDA', 'IVAN', 'JULIETA', 'KEVIN', 'LORENA'], APE = ['ACOSTA RUEDA', 'BRAVO SOLIS', 'CASAS MEZA', 'DELGADO PUGA', 'ESPINO LARA', 'FRANCO ROJO', 'GUERRA SALAS', 'HUERTA NIETO', 'IBARRA COTA', 'JASSO VELA', 'LIMON PRADO', 'MACIAS OROZCO'];
  const doce = NOM.map((n, i) => [n + ' ' + APE[i], 'OBRA', 'SI']);
  const grande = [...base, ['CONSTRUCTORA EJEMPLO', 'obra@constructora-demo.com', doce]];
  r = await subir(excel(grande)); ok(r.cifras.personas === 16, 'la base con 16 personas');
  r = await subir(excel([['CONSTRUCTORA EJEMPLO', 'obra@constructora-demo.com', doce.slice(0, 5)]]));
  ok(r.status === 'success' && r.resultado === 'retenida' && sql('SELECT COUNT(*) FROM base_personas WHERE vigente = 1') === '16', 'si de pronto trae menos de la mitad, no se aplica: «' + r.message + '»');
  r = await subir(excel([['CONSTRUCTORA EJEMPLO', 'obra@constructora-demo.com', doce.slice(0, 5)]]), 'tok-planta', { forzar: 1 });
  ok(r.resultado === 'cargada' && r.cifras.fuera === 11, 'y si es a propósito, se carga de todos modos');

  // ══ 5) La copia automática de Google ══
  r = await post('DRIVE_CLAVE', 'tok-admin', {});
  const clave = r.clave;
  const copia = async (b, mod) => { const f = new FormData(); f.append('action', 'DRIVE_COPIA'); f.append('clave', clave); f.append('nombre', 'BASE DE PERSONAL TAMAZUNCHALE'); f.append('modificado', mod); if (b) f.append('archivo', new Blob([b]), 'base.xlsx');
    return leer(await fetch(TMZ + 'api/index.php', { method: 'POST', body: f })); };
  r = await copia(excel(grande), '2026-12-23T18:00:00Z');
  ok(r.status === 'success' && r.recibido === true && r.resultado === 'cargada' && sql('SELECT COUNT(*) FROM base_personas WHERE vigente = 1') === '16', 'la hoja llega sola y se carga completa, también la primera vez: «' + r.message + '»');
  const conNo = grande.map(([e, c, g]) => [e, c, g.map(p => p[0] === ELSA ? [ELSA, 'COCINA', 'NO', 'Baja temporal', 'TEMPORAL'] : p)]);
  r = await copia(excel(conNo), '2026-12-23T18:05:00Z');
  ok(r.resultado === 'cargada' && /NO APTO · BAJA TEMPORAL/.test((await entrada(ID[ELSA])).denegado), 'un NO escrito en la hoja la detiene en la caseta con la siguiente copia');
  r = await copia(excel([['CONSTRUCTORA EJEMPLO', '', doce.slice(0, 3)]]), '2026-12-23T18:10:00Z');
  ok(r.resultado === 'retenida' && sql('SELECT COUNT(*) FROM base_personas WHERE vigente = 1') === '16', 'una copia con menos de la mitad se detiene');
  r = await get('BASE_EMPRESAS', 'tok-planta');
  ok(r.drive.activa === true && r.drive.ultima.resultado === 'retenida' && r.drive.ultima.por_empresa === true && /parece que se borraron renglones/.test(r.drive.ultima.mensaje) && r.drive.puede_configurar === false, 'y la página lo dice');
  await copia(excel(grande), '2026-12-23T18:15:00Z');

  // ══ 6) Los QR de una empresa, a su correo ══
  execSync(`mysql -uroot -e "DROP DATABASE IF EXISTS ca_prueba_gestion; CREATE DATABASE ca_prueba_gestion CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci; GRANT ALL ON ca_prueba_gestion.* TO 'prueba'@'127.0.0.1'; FLUSH PRIVILEGES;"`);
  sql(`CREATE TABLE avba_smtp_config (id INT PRIMARY KEY, host VARCHAR(190), port INT, encryption VARCHAR(10), username VARCHAR(190), password VARCHAR(190),
         from_email VARCHAR(190), from_name VARCHAR(190), firma_nombre VARCHAR(190), firma_web VARCHAR(190), firma_html TEXT);
       INSERT INTO avba_smtp_config VALUES (1, '127.0.0.1', ${PUERTO_SMTP}, 'ninguna', '${DE}', 'clave-smtp-prueba', '${DE}', 'AVBA', 'AVBA Inspections de prueba', '', '')`, 'ca_prueba_gestion');
  fs.mkdirSync(path.dirname(CONFIG_GESTION), { recursive: true });
  fs.writeFileSync(CONFIG_GESTION, `<?php\ndefine('DB_HOST', '127.0.0.1');\ndefine('DB_NAME', 'ca_prueba_gestion');\ndefine('DB_USER', 'prueba');\ndefine('DB_PASS', 'prueba');\n`);
  const lista = async () => (await get('BASE_EMPRESAS', 'tok-planta')).empresas;
  const claveM = (await lista()).find(e => /^Montajes/.test(e.nombre)).clave, claveT = (await lista()).find(e => /^TORT/.test(e.nombre)).clave;
  r = await post('BASE_EMPRESAS_ENVIAR', 'tok-planta', { empresa: claveT });
  ok(r.status === 'error' && /no tiene correo/.test(r.message) && smtp.mensajes.length === 0, 'sin correo frente a la empresa no se manda: «' + r.message + '»');
  r = await post('BASE_EMPRESAS_ENVIAR', 'tok-planta', { empresa: claveM, para: ['otro@demo.com'], correo: 'otro@demo.com' });
  await esperar(200);
  const c = smtp.mensajes[0];
  ok(r.status === 'success' && r.n === 2 && smtp.mensajes.length === 1, '«' + r.message + '»');
  ok([...c.para].sort().join() === 'obra@montajes-demo.com,rh@montajes-demo.com', 'va a los correos que están frente a esa empresa (no a otro aunque se mande en la petición)');
  ok(c.de === DE && /QR de ingreso · Montajes Demo.*TMZ.*\(2\)/.test(c.asunto) && c.html.includes(RAMIRO) && c.html.includes(LUCIA) && !c.html.includes(BRUNO) && !c.html.includes(ADRI()), 'con su gente y nadie más: «' + c.asunto + '»');
  function ADRI() { return doce[0][0]; }
  ok(c.adjuntos.length === 1 && c.adjuntos[0].nombre.startsWith('QR_MONTAJES_DEMO') && c.adjuntos[0].datos.subarray(0, 5).toString() === '%PDF-', 'y el PDF de sus QR adjunto (' + c.adjuntos[0].nombre + ')');
  let em = (await lista()).find(e => e.clave === claveM);
  ok(em.enviado !== '' && em.enviado_n === 2 && em.sin_enviar === 0 && /obra@/.test(em.enviado_a), 'queda anotado cuándo, cuántos y a dónde');
  const mas = grande.map(([e, k, g]) => /^Montajes/.test(e) ? [e, k, [...g, ['NOE ISRAEL PALMA TOVAR', 'AREAS VERDES', 'SI']]] : [e, k, g]);
  await subir(excel(mas));
  em = (await lista()).find(e => e.clave === claveM); ok(em.sin_enviar === 1 && em.personas.length === 3, 'al agregarle a alguien, le falta un QR por mandar');
  smtp.vaciar();
  r = await post('BASE_EMPRESAS_ENVIAR', 'tok-admin', { empresa: claveM, solo_nuevos: 1 }); await esperar(200);
  ok(r.n === 1 && smtp.mensajes[0].html.includes('NOE ISRAEL') && !smtp.mensajes[0].html.includes(RAMIRO), 'y se puede mandar sólo el nuevo');
  r = await post('BASE_EMPRESAS_ENVIAR', 'tok-admin', { empresa: claveM, solo_nuevos: 1 }); ok(r.status === 'error' && /ya se mandaron todos/.test(r.message), 'sin nadie nuevo no se repite');
  smtp.fallarAuth = true;
  const claveC = (await lista()).find(e => /^CONST/.test(e.nombre)).clave;
  r = await post('BASE_EMPRESAS_ENVIAR', 'tok-planta', { empresa: claveC }); smtp.fallarAuth = false;
  ok(r.status === 'error' && (await lista()).find(e => e.clave === claveC).enviado === '', 'si el correo no sale, no se anota como enviado: «' + r.message + '»');
  ok(sql("SELECT COUNT(*) FROM correos_envios WHERE tipo = 'qr_empresa' AND resultado = 'enviado'") === '2', 'los envíos quedan en la bitácora');
  // Quien ya no viene no lleva QR
  await subir(excel(grande)); smtp.vaciar();
  r = await post('BASE_EMPRESAS_ENVIAR', 'tok-planta', { empresa: claveM }); await esperar(200);
  ok(r.n === 2 && !smtp.mensajes[0].html.includes('NOE ISRAEL'), 'a quien ya no viene en la hoja no se le manda QR');
  r = await get('CARNETS_INGRESO', 'tok-admin', { quien: 'todos' });
  ok(!r.crudo.includes('NOE ISRAEL') && r.crudo.includes(RAMIRO), 'ni sale en «Carnets de ingreso»');

  // ══ 7) Quién puede ══
  for (const [tok, quien] of [['tok-punto1', 'el guardia'], ['tok-cliente', 'el cliente'], ['tok-medico', 'el servicio médico'], ['tok-nomina', 'Nómina']]) {
    const a = await get('BASE_EMPRESAS', tok), b = await post('BASE_EMPRESAS_ENVIAR', tok, { empresa: claveM }), d = await subir(excel(base), tok);
    ok([a, b, d].every(x => x.status === 'error'), quien + ' no la ve, no la carga ni manda QR (' + [a, b, d].map(x => x.http).join(', ') + ')');
  }
  r = await get('BASE_EMPRESAS_ENVIAR', 'tok-planta', { empresa: claveM }); ok(r.http === 405, 'se manda sólo por POST');
  r = await get('SESION', 'tok-planta'); const s2 = await get('SESION', 'tok-punto1');
  ok(r.base_empresas === true && !s2.base_empresas, 'el menú lo ofrece a la planta y no al guardia');
  r = await leer(await fetch(TMZ + 'api/index.php?action=BASE_EMPRESAS')); ok(r.http === 401, 'sin sesión no se ve');
} finally { await smtp.cerrar(); try { fs.unlinkSync(CONFIG_GESTION); } catch (e) {} }
console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO BIEN'); process.exit(fallas ? 1 : 0);
