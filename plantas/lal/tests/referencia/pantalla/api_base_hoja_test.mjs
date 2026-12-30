// LA HOJA Y LA PLATAFORMA CONVIVEN (LAL, cuidado 54; api/BaseEmpresas.php y el script de base-empresas.html). Pedido del usuario (23/12/2026): «un
// perfil para LAL donde se pueden agregar nuevas empresas y de las ya existentes se puedan agregar nuevas personas. Y se coloque si está apto o no
// apto. Así como al agregar nuevas empresas se coloque el correo electrónico… Yo puedo agregar cosas a la plataforma y se agregan al Excel, o yo
// puedo agregar cosas al Excel y puedo consultar desde la plataforma y debe funcionar».
//  1) lo que se hace en la plataforma  2) conectar la hoja  3) de la plataforma a la hoja  4) de la hoja a la plataforma  5) los dos a la vez
//  6) quien ya sube sus documentos (cuidado 61)  7) lo que protege.  El script corre de verdad sobre una hoja simulada (hoja_falsa.mjs). Contra la planta LAL (plantas.sh). Datos inventados.
import { execSync } from 'node:child_process';
import { hojaFalsa } from './hoja_falsa.mjs';

const LAL = 'http://localhost:8796/controlaccesos-lal/', API = LAL + 'api/index.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_lal -e "${q}"`).toString().trim();
const leer = async r => { const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch (e) {} return Object.assign(j, { http: r.status, crudo: t }); };
const post = async (a, tok, payload = {}) => leer(await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: a, payload }) }));
const get = async (a, tok, q = {}) => leer(await fetch(API + '?' + new URLSearchParams({ ...q, action: a }), { headers: { Authorization: 'Bearer ' + tok } }));
const P = (a, d) => post(a, 'tok-planta', d);
const lista = async () => (await get('BASE_EMPRESAS', 'tok-planta'));
const emp = async n => (await lista()).empresas.find(e => e.nombre === n);
const per = async n => (await lista()).empresas.flatMap(e => e.personas.map(p => ({ ...p, empresa: e.nombre }))).find(p => p.nombre === n);
const uid = (n => () => 'bh-' + Date.now().toString(36) + '-' + String(++n).padStart(4, '0'))(0);
const AHORA = new Date().toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' });
const entra = async c => (await post('ACCESO_REGISTRAR', 'tok-punto1', { uid: uid(), tipo: 'entrada', capturado: AHORA, lugar: 'ACCESO', codigo: c, origen: 'tarjeta', modo_equipo: '' })).denegado || 'entra';
const version = () => sql("SELECT GROUP_CONCAT(valor) FROM ca_ajustes WHERE clave LIKE '%version%'");
const [RAMIRO, LUCIA, BRUNO, ELSA, NOE] = ['RAMIRO ESTEBAN VILLARREAL DUARTE', 'LUCIA FERNANDA MOTA ARIZPE', 'BRUNO ALEJANDRO CANTU LERMA', 'ELSA MARINA OCHOA TREJO', 'NOE ISRAEL PALMA TOVAR'];

// ══ 1) En la plataforma ══
let r = await P('BASE_EMPRESA_GUARDAR', { nombre: 'Montajes Demo', correos: '' });
ok(r.status === 'error' && /correo/.test(r.message), 'una empresa nueva pide su correo: «' + r.message + '»');
r = await P('BASE_EMPRESA_GUARDAR', { nombre: 'Montajes Demo', correos: 'obra-montajes' }); ok(r.status === 'error' && /no es un correo válido/.test(r.message), 'y que sea un correo');
r = await P('BASE_EMPRESA_GUARDAR', { nombre: '', correos: 'a@demo.com' }); ok(r.status === 'error', 'y su nombre');
r = await P('BASE_EMPRESA_GUARDAR', { nombre: 'Montajes Demo', correos: 'Obra@Montajes-Demo.com' });
const M = r.clave; ok(r.status === 'success' && (await emp('Montajes Demo')).correos === 'obra@montajes-demo.com', '«' + r.message + '»');
r = await P('BASE_EMPRESA_GUARDAR', { nombre: 'MONTAJES  DEMO.', correos: 'x@demo.com' }); ok(r.status === 'error' && /ya está en la lista/.test(r.message), 'la misma no se repite');
r = await P('BASE_PERSONA_GUARDAR', { empresa: M, nombre: 'Ramiro', apto: 'SI' }); ok(r.status === 'error' && /nombre completo/.test(r.message), 'una persona pide su nombre completo');
r = await P('BASE_PERSONA_GUARDAR', { empresa: 'NO EXISTE', nombre: RAMIRO }); ok(r.status === 'error', 'y una empresa de la lista');
r = await P('BASE_PERSONA_GUARDAR', { empresa: M, nombre: RAMIRO, area: 'AREAS VERDES', apto: 'SI' });
const R = r.id; ok(r.status === 'success' && R === '20001' && /QR 20001/.test(r.message) && await entra(R) === 'entra', 'agregada como apta, recibe su QR y ya entra: «' + r.message + '»');
r = await P('BASE_PERSONA_GUARDAR', { empresa: M, nombre: LUCIA, apto: 'NO', nota: 'Falta su examen médico' });
const L = r.id; ok(/NO APTO · FALTA SU EXAMEN MÉDICO/.test(await entra(L)), 'agregada como no apta, no entra y dice por qué');
r = await P('BASE_PERSONA_GUARDAR', { empresa: M, nombre: BRUNO });
const B = r.id; ok(/TODAVÍA NO LA REVISA/.test(await entra(B)), 'sin elegir, no entra hasta que la revisen');
r = await P('BASE_PERSONA_APTO', { ids: [B], apto: 'SI' }); ok(r.status === 'success' && await entra(B) === 'entra' && (await per(BRUNO)).reviso === 'ADMINISTRADOR DE PLANTA', 'al aceptarla, entra; queda quién lo dijo');
r = await P('BASE_PERSONA_APTO', { ids: [L], apto: 'SI' }); ok(await entra(L) === 'entra' && (await per(LUCIA)).nota === '', 'de NO a SÍ: entra y se borra el motivo');
await P('BASE_PERSONA_APTO', { ids: [L], apto: 'NO', nota: 'Baja temporal' }); ok(/BAJA TEMPORAL/.test(await entra(L)), 'de SÍ a NO: deja de entrar');
r = await P('BASE_PERSONA_GUARDAR', { empresa: M, nombre: RAMIRO, apto: 'SI' }); ok(r.status === 'error' && /ya está en Montajes Demo/.test(r.message), 'no se repite en su empresa');
r = await P('BASE_PERSONA_GUARDAR', { id: R, empresa: M, nombre: 'RAMIRO ESTEBAN VILLAREAL DUARTE', area: 'AREAS VERDES', apto: 'SI' }); ok(r.status === 'success' && (await per('RAMIRO ESTEBAN VILLAREAL DUARTE')).id === R, 'corregir su nombre conserva su QR');
r = await P('BASE_PERSONA_GUARDAR', { id: R, empresa: M, nombre: ELSA, apto: 'SI' }); ok(r.status === 'error' && /Su QR es de/.test(r.message), 'pero no se puede poner a otra persona con ese QR');
await P('BASE_PERSONA_GUARDAR', { id: R, empresa: M, nombre: RAMIRO, area: 'AREAS VERDES', apto: 'SI' });
r = await P('BASE_EMPRESA_GUARDAR', { nombre: 'TORTILLERIA LA MUESTRA', correos: 'pedidos@tortilleria-demo.com' }); const T = r.clave;
r = await P('BASE_PERSONA_GUARDAR', { empresa: T, nombre: RAMIRO, apto: 'SI' }); ok(r.codigo === 'YA_ESTA', 'el mismo nombre en otra empresa: pregunta si es otra persona');
r = await P('BASE_PERSONA_QUITAR', { id: B }); ok(/YA NO ESTÁ/.test(await entra(B)), 'al quitarla, ya no entra');
r = await P('BASE_PERSONA_GUARDAR', { empresa: T, nombre: BRUNO, apto: 'SI' }); ok(r.id === B && /mismo QR/.test(r.message) && await entra(B) === 'entra', 'si regresa, con su mismo QR, aunque sea en otra empresa');
r = await P('BASE_EMPRESA_QUITAR', { clave: T }); ok(r.status === 'error' && /Todavía tiene 1 persona/.test(r.message), 'una empresa con gente no se quita');
r = await P('BASE_PERSONA_GUARDAR', { empresa: T, nombre: '=IMPORTXML("x") Prueba Demo', apto: 'SI' }); ok(r.status === 'success' && !/^=/.test((await emp('TORTILLERIA LA MUESTRA')).personas[1].nombre + ''), 'lo que parece una fórmula no llega a la hoja como fórmula');
await P('BASE_PERSONA_QUITAR', { id: r.id });
// Lo que se dejó por confirmar se corrige aquí, sin ir a la hoja. Pedido del usuario: «lo de la corrección de datos de observaciones en nombres también debe
// aparecer en la plataforma… no tengo que acceder al Excel»
const conf = [];
for (const [n, nota, va] of [['TOMAS VILLAREALL PONCE', 'Confirmar nombre: ¿VILLARREAL?', 'TOMAS VILLARREAL PONCE'], ['JULIETA JASSOVELA', 'Confirmar nombre: ¿JASSO VELA?', 'JULIETA JASSO VELA'], ['FABIOLA FRANCO ROJO', 'Confirmar nombre: ¿ZAMUDIO?', ''], ['GERARDO GUERRA SALAS', 'Entra por la puerta 2', null]]) {
  const x = await P('BASE_PERSONA_GUARDAR', { empresa: M, nombre: n, apto: 'SI', nota }), y = await per(n); conf.push(x.id);
  ok(y.confirmar === (va !== null) && y.sugerido === (va || ''), n + ', «' + nota + '»: ' + (va ? 'propone ' + y.sugerido : va === '' ? 'pide confirmarlo, sin adivinar' : 'no es algo por corregir'));
}
r = await P('BASE_PERSONA_GUARDAR', { id: conf[0], empresa: M, nombre: 'TOMAS VILLARREAL PONCE', tipo: 'PLANTA', apto: 'SI', nota: 'Confirmar nombre: ¿VILLARREAL?' }); let cc = await per('TOMAS VILLARREAL PONCE');
ok(r.status === 'success' && cc.id === conf[0] && cc.nota === '' && !cc.confirmar && cc.tipo === 'PLANTA' && cc.apto === 'SI', 'al corregir el nombre, con su mismo QR, se va el aviso; el tipo también se cambia aquí');
await P('BASE_PERSONA_GUARDAR', { id: conf[2], empresa: M, nombre: 'FABIOLA FRANCO ROJO', apto: 'SI', nota: '' }); ok(!(await per('FABIOLA FRANCO ROJO')).confirmar, 'y si estaba bien, se quita el aviso');
for (const x of conf) await P('BASE_PERSONA_QUITAR', { id: x });
for (const [tok, quien] of [['tok-punto1', 'el guardia'], ['tok-cliente', 'el cliente'], ['tok-nomina', 'Nómina']]) {
  const l = []; for (const a of ['BASE_EMPRESA_GUARDAR', 'BASE_EMPRESA_QUITAR', 'BASE_PERSONA_GUARDAR', 'BASE_PERSONA_APTO', 'BASE_PERSONA_QUITAR', 'BASE_HOJA_CLAVE', 'BASE_HOJA_FORZAR']) l.push((await post(a, tok, { nombre: 'X DEMO', correos: 'x@demo.com', ids: [R], apto: 'NO' })).status);
  ok(l.every(s => s === 'error'), quien + ' no cambia nada');
}
r = await get('BASE_PERSONA_APTO', 'tok-planta', { ids: R }); ok(r.http === 405, 'los cambios van sólo por POST');

// ══ 2) Conectar la hoja ══
r = await P('BASE_HOJA_CLAVE'); ok(r.status === 'error', 'la hoja la conecta sólo Administración');
r = await post('BASE_HOJA', '', { clave: 'x', filas: [] }); ok(r.http === 403, 'sin conectarla, nadie manda nada');
r = await post('BASE_HOJA_CLAVE', 'tok-admin'); const clave = r.clave;
ok(clave.length >= 30 && !sql('SELECT clave FROM base_hoja').includes(clave), 'da una clave; en la base sólo queda su huella');
r = await post('BASE_HOJA', '', { clave: clave + 'x', filas: [] }); ok(r.http === 403 && r.codigo === 'CLAVE', 'con otra clave no se acepta');
const TIT = ['TIPO', 'EMPRESA / NOMBRE', 'CORREO DE LA EMPRESA / ÁREA', '¿APTO?', 'OBSERVACIONES / MOTIVO'], V = ['', '', '', '', ''];
const h = hojaFalsa({ url: API, clave, filas: [TIT, ['EMPRESA', 'ABARROTES DE PRUEBA', '', '', ''], ['TEMPORAL', ELSA, 'COMEDOR', '', 'Confirmar nombre'], V, V, V, ['EMPRESA', 'MONTAJES DEMO', '', '', ''], ['TEMPORAL', LUCIA, 'OBRA', '', ''], V, V] });
h.correr('instalar');
ok(h.activadores.map(a => a.tipo).sort().join() === '5 min,abrir,cambio' && h.activadores.every(a => a.fn === 'sincronizar'), 'instalar: revisa al cambiar la hoja, al abrirla y cada 5 minutos');
h.correr('instalar'); ok(h.activadores.length === 3, 'instalar dos veces no la revisa doble');
// La hoja tenía a gente suya y la plataforma a la suya: quedan todos en los dos lados
let l = await lista();
ok(l.empresas.map(e => e.nombre).join('|') === 'ABARROTES DE PRUEBA|MONTAJES DEMO|TORTILLERIA LA MUESTRA' && l.empresas.reduce((n, e) => n + e.personas.length, 0) === 4, 'la primera vez se juntan: lo de la hoja y lo de la plataforma');
ok(h.gente('MONTAJES DEMO').map(x => x[1]).join('|') === LUCIA + '|' + RAMIRO && h.filas[h.buscar('MONTAJES DEMO')][2] === 'obra@montajes-demo.com', 'en la hoja se escribió a quien faltaba, en su empresa, y el correo de la empresa');
ok(h.filas[h.buscar(RAMIRO)].join('|') === `TEMPORAL|${RAMIRO}|AREAS VERDES|SÍ|`, 'con su área y su SÍ: ' + h.filas[h.buscar(RAMIRO)].join('|'));
ok(h.gente('TORTILLERIA LA MUESTRA').map(x => x[1]).join() === BRUNO && h.filas[h.buscar('TORTILLERIA LA MUESTRA')][2] === 'pedidos@tortilleria-demo.com', 'y la empresa que sólo estaba en la plataforma, al final, con su correo y su gente');
ok(h.buscar('TORTILLERIA LA MUESTRA') - h.buscar(RAMIRO) === 4, 'dejando renglones libres antes');
ok((await per(LUCIA)).apto === 'NO' && h.filas[h.buscar(LUCIA)][3] === 'NO' && (await per(LUCIA)).id === L, 'si uno decía NO y el otro nada, queda NO en los dos');
ok(l.hoja.activa && l.hoja.revisado !== '' && l.hoja.faltan === 0 && /docs\.google\.com/.test(l.hoja.enlace), 'la página dice que está conectada y que no falta nada por escribir');
let v = version(), antes = JSON.stringify(h.filas); h.correr();
ok(h.envios === 1 && JSON.stringify(h.filas) === antes && version() === v, 'sin cambios, una sola consulta: no se escribe nada ni las tabletas vuelven a bajar la base');

// ══ 3) De la plataforma a la hoja ══
r = await P('BASE_EMPRESA_GUARDAR', { nombre: 'GRUAS EJEMPLO', correos: 'ventas@gruas-demo.com' }); const G = r.clave;
r = await P('BASE_PERSONA_GUARDAR', { empresa: G, nombre: NOE, area: 'OBRA', apto: 'SI', nota: 'Entra por la puerta 2' });
await P('BASE_PERSONA_GUARDAR', { empresa: M, nombre: 'TOBIAS JAVIER QUEZADA RIOS', area: 'OBRA' });
await P('BASE_PERSONA_APTO', { ids: [L], apto: 'SI' }); await P('BASE_PERSONA_APTO', { ids: [R], apto: 'NO', nota: 'Baja' });
ok((await lista()).hoja.faltan === 5, 'la página dice cuántos cambios faltan de escribir en la hoja: ' + (await lista()).hoja.faltan);
h.correr();
ok(h.gente('GRUAS EJEMPLO')[0].join('|') === `TEMPORAL|${NOE}|OBRA|SÍ|Entra por la puerta 2`, 'una empresa nueva con su gente aparece en la hoja');
ok(h.gente('MONTAJES DEMO').map(x => x[1] + ':' + x[3]).join('|') === `${LUCIA}:SÍ|${RAMIRO}:NO|TOBIAS JAVIER QUEZADA RIOS:` && h.filas[h.buscar(RAMIRO)][4] === 'Baja' && h.filas[h.buscar(LUCIA)][4] === '', 'y una persona nueva y los cambios de apto con su motivo');
ok((await lista()).hoja.faltan === 0, 'ya no falta nada');
await P('BASE_EMPRESA_GUARDAR', { clave: G, nombre: 'GRUAS EJEMPLO DEL NORTE', correos: 'ventas@gruas-demo.com, rh@gruas-demo.com' }); await P('BASE_PERSONA_GUARDAR', { id: R, empresa: T, nombre: RAMIRO, area: 'COCINA', apto: 'SI' });
h.correr();
ok(h.filas[h.buscar('GRUAS EJEMPLO DEL NORTE')][2] === 'ventas@gruas-demo.com, rh@gruas-demo.com' && h.buscar('GRUAS EJEMPLO') < 0 && (await per(NOE)).empresa === 'GRUAS EJEMPLO DEL NORTE' && sql(`SELECT empresa FROM personal WHERE nombre = '${NOE}'`) === 'GRUAS EJEMPLO DEL NORTE', 'cambiar el nombre y el correo de una empresa, en los dos lados y en la caseta');
ok(!h.gente('MONTAJES DEMO').some(x => x[1] === RAMIRO) && h.gente('TORTILLERIA LA MUESTRA').some(x => x[1] === RAMIRO && x[2] === 'COCINA') && (await per(RAMIRO)).id === R, 'pasar a alguien de empresa: su renglón cambia de lugar y conserva su QR');
await P('BASE_PERSONA_QUITAR', { id: (await per(NOE)).id }); await P('BASE_EMPRESA_QUITAR', { clave: G }); h.correr();
ok(h.buscar(NOE) < 0 && h.buscar('GRUAS EJEMPLO DEL NORTE') < 0 && !(await emp('GRUAS EJEMPLO DEL NORTE')) && (await lista()).hoja.faltan === 0, 'quitar a su gente y a la empresa también las quita de la hoja');

// ══ 4) De la hoja a la plataforma ══
const poner = (n, col, x) => { h.filas[h.buscar(n)][col] = x; };
poner(ELSA, 3, 'SÍ'); poner('ABARROTES DE PRUEBA', 2, 'compras@abarrotes-demo.com'); h.filas[h.buscar(ELSA) + 1] = ['TEMPORAL', 'HILDA HUERTA NIETO', 'COMEDOR', 'NO', 'Sin alta']; h.correr();
let e = await per(ELSA); ok(e.apto === 'SI' && e.reviso === 'LA HOJA' && await entra(e.id) === 'entra' && (await emp('ABARROTES DE PRUEBA')).correos === 'compras@abarrotes-demo.com', 'un SÍ y un correo escritos en la hoja ya están en la plataforma y en la caseta');
e = await per('HILDA HUERTA NIETO'); ok(e && /SIN ALTA/.test(await entra(e.id)), 'y una persona agregada en la hoja, con su QR');
h.filas.push(['EMPRESA', 'PAILERIA DE PRUEBA', 'p@paileria-demo.com', '', ''], ['TEMPORAL', 'KEVIN LIMON PRADO', 'TALLER', 'SÍ', '']); h.correr();
ok((await emp('PAILERIA DE PRUEBA')).personas[0].nombre === 'KEVIN LIMON PRADO', 'y una empresa nueva con su gente');
const hil = e.id; h.filas.splice(h.buscar('HILDA HUERTA NIETO'), 1); h.correr();
ok(!(await per('HILDA HUERTA NIETO')) && /YA NO ESTÁ/.test(await entra(hil)) && h.buscar('HILDA HUERTA NIETO') < 0, 'a quien se borra de la hoja también se quita de la plataforma, y no se vuelve a escribir');
const k = await per('KEVIN LIMON PRADO'); poner('KEVIN LIMON PRADO', 1, 'KEVIN LIMÓN PRADOS'); h.correr(); ok((await per('KEVIN LIMÓN PRADOS')).id === k.id, 'corregir un nombre en la hoja conserva su QR');

// ══ 5) Los dos a la vez ══
const tob = await per('TOBIAS JAVIER QUEZADA RIOS');
await P('BASE_PERSONA_APTO', { ids: [tob.id], apto: 'SI' }); poner('TOBIAS JAVIER QUEZADA RIOS', 2, 'ALMACEN'); poner(BRUNO, 3, 'NO'); h.correr();
e = await per('TOBIAS JAVIER QUEZADA RIOS'); ok(e.apto === 'SI' && e.area === 'ALMACEN' && h.filas[h.buscar(e.nombre)].slice(2, 4).join() === 'ALMACEN,SÍ' && (await per(BRUNO)).apto === 'NO', 'cada lado cambió algo distinto: valen los dos');
await P('BASE_PERSONA_APTO', { ids: [B], apto: 'SI' }); h.correr(); ok(h.filas[h.buscar(BRUNO)][3] === 'SÍ', 'la plataforma cambia lo que ya se había visto en la hoja: vale lo nuevo');
await P('BASE_PERSONA_APTO', { ids: [tob.id], apto: '' }); h.correr();
await P('BASE_PERSONA_APTO', { ids: [tob.id], apto: 'SI' }); poner(tob.nombre, 3, 'NO'); poner(tob.nombre, 4, 'No pasó'); h.correr();
e = await per(tob.nombre); ok(e.apto === 'NO' && h.filas[h.buscar(tob.nombre)][3] === 'NO' && /NO PASÓ/.test(await entra(tob.id)), 'uno dice SÍ y el otro NO al mismo tiempo: vale el NO');
// Alguien mueve los renglones justo cuando se va a escribir: no se escribe encima de otra persona
await P('BASE_PERSONA_APTO', { ids: [B], apto: 'NO', nota: 'Prueba' });
h.antesDeEscribir = x => { x.filas.splice(1, 0, [...V]); x.maximo++; }; h.correr();
ok(h.filas[h.buscar(BRUNO)][3] === 'NO' && h.filas.filter(x => x[4] === 'Prueba').length === 1 && h.filas[h.buscar(ELSA)][3] === 'SÍ', 'si alguien inserta un renglón en ese momento, no se escribe en el de otra persona y se termina en la siguiente vuelta');
antes = JSON.stringify(h.filas); await P('BASE_PERSONA_GUARDAR', { empresa: M, nombre: 'IVAN IBARRA COTA', apto: 'SI' }); h.correr(); h.correr(); h.correr();
ok(h.filas.filter(x => x[1] === 'IVAN IBARRA COTA').length === 1 && sql("SELECT COUNT(*) FROM base_personas WHERE nombre = 'IVAN IBARRA COTA'") === '1', 'nadie se escribe dos veces');
// Mover bloques y ordenar la hoja no cambia nada
const ids = async () => (await lista()).empresas.flatMap(x => x.personas.map(p => p.id + p.nombre + x.nombre + p.apto)).sort().join();
const era = await ids(), cab = h.filas.shift(), bloques = []; h.filas.forEach(f => { if (f[0] === 'EMPRESA') bloques.push([]); if (bloques.length && f[1]) bloques[bloques.length - 1].push(f); });
h.filas = [cab, ...bloques.reverse().flatMap(b => [b[0], ...b.slice(1).reverse(), V.slice()])]; h.correr(); ok(await ids() === era && h.envios === 1, 'cambiar de orden las empresas y a su gente no cambia nada');

// ══ 6) Quien ya sube sus documentos: la hoja no le da otro QR (cuidado 61) ══
const OMAR = 'OMAR ALEJANDRO SIFUENTES CARRANZA', IVAN = 'IVAN IBARRA COTA';
await post('DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'Andamios Cerro Alto Demo' });
const contratista = async nombre => (await post('DOC_PERSONA_GUARDAR', 'tok-admin', { empresa_id: +sql('SELECT MAX(id) FROM doc_empresas'), nombre, puesto: 'ANDAMIERO' })).persona.carnet;
const qrO = await contratista(OMAR);
h.filas[h.buscar('MONTAJES DEMO') + h.gente('MONTAJES DEMO').length + 1] = ['TEMPORAL', OMAR, 'OBRA', 'SÍ', '']; h.correr();
l = await lista();
ok(!(await per(OMAR)) && sql(`SELECT COUNT(*) FROM base_personas WHERE nombre = '${OMAR}'`) === '0' && l.hoja.avisos.some(a => a.includes(OMAR) && a.includes(qrO)) && h.filas[h.buscar(OMAR)][3] === 'SÍ', 'el contratista que alguien escribe en la hoja no se agrega: la página lo avisa y su renglón no se toca');
v = version(); antes = JSON.stringify(h.filas); h.correr(); ok(h.envios === 1 && JSON.stringify(h.filas) === antes && version() === v, 'y no se queda dando vueltas: una sola consulta, sin escribir nada');
await post('DOC_PERSONA_BAJA', 'tok-admin', { id: +sql(`SELECT id FROM doc_personas WHERE nombre = '${OMAR}'`), motivo: 'Ya no trabaja aquí' }); h.correr();
ok(!(await per(OMAR)) && (await lista()).hoja.avisos.some(a => a.includes(OMAR) && /se dio de baja/.test(a)), 'si su empresa la da de baja, la hoja (que se revisa sola) tampoco la vuelve a dejar entrar');
await contratista(IVAN); const iv = await per(IVAN);
ok(iv.documental && h.buscar(IVAN) > 0, 'quien ya estaba en los dos lados y ahora sube documentos sale marcada: ' + JSON.stringify(iv.documental));
await P('BASE_PERSONA_QUITAR', { id: iv.id }); h.correr();
ok(h.buscar(IVAN) < 0 && !(await per(IVAN)) && /YA NO ESTÁ/.test(await entra(iv.id)), 'al quitarla en la plataforma también se quita de la hoja, y su QR de aquí ya no entra');
h.filas[h.buscar(OMAR)] = ['TEMPORAL', IVAN, 'OBRA', 'SÍ', '']; h.correr();
ok(!(await per(IVAN)) && (await lista()).hoja.avisos.some(a => a.includes(IVAN)), 'y si la vuelven a escribir en la hoja, no regresa');
h.filas.splice(h.buscar(IVAN), 1); h.correr();

// ══ 7) Lo que protege ══
for (let i = 0; i < 12; i++) await P('BASE_PERSONA_GUARDAR', { empresa: M, nombre: 'PERSONA DE RELLENO ' + 'ABCDEFGHIJKL'[i].repeat(4), apto: 'SI' });
h.correr(); const guardada = h.filas.map(f => [...f]), n = (await lista()).empresas.reduce((s, x) => s + x.personas.length, 0);
h.filas = h.filas.slice(0, 6); h.correr();
l = await lista(); ok(l.hoja.resultado === 'retenida' && /parece que se borraron renglones/.test(l.hoja.mensaje) && l.empresas.reduce((s, x) => s + x.personas.length, 0) === n, 'si alguien borra media hoja, no se aplica y la página lo dice: «' + l.hoja.mensaje + '»');
h.filas = guardada.map(f => [...f]); h.correr(); ok((await lista()).hoja.resultado === 'cargada', 'al deshacerlo en la hoja, todo sigue igual');
h.filas = guardada.slice(0, 6).map(f => [...f]); h.correr(); r = await P('BASE_HOJA_FORZAR'); h.correr();
ok((await lista()).hoja.resultado === 'cargada' && (await lista()).empresas.reduce((s, x) => s + x.personas.length, 0) < n / 2, 'y si era a propósito, se dice y se aplica');
h.filas[0] = [...V]; h.correr(); l = await lista(); ok(l.hoja.resultado === 'error' && /títulos/.test(l.hoja.mensaje) && l.empresas.length > 0, 'sin los títulos no se toca nada: «' + l.hoja.mensaje + '»');
h.filas[0] = [...TIT]; h.correr();
r = await post('BASE_HOJA_CLAVE', 'tok-admin'); let mal = ''; try { h.correr(); } catch (x) { mal = x.message; } ok(/403/.test(mal), 'al generar otro código, el de antes deja de servir');
r = await post('BASE_HOJA', '', { clave: r.clave, filas: 'nada' }); ok(r.resultado === 'error' && (await lista()).empresas.length > 0, 'algo que no es una hoja no cambia nada');
r = await get('BASE_HOJA', '', { clave: 'x' }); ok(r.http === 405, 'la hoja se manda sólo por POST');
console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO BIEN'); process.exit(fallas ? 1 : 0);
