// LA LISTA DE LA LAGUNA Y EL PERSONAL EN LOS DOCUMENTOS DE LA EMPRESA (cuidado 64). Pedido del usuario (29/12/2026): la lista de 8 documentos y «suba, repse y carta
// responsiva los podemos asignar directo a la empresa… vamos a analizar que el nombre de las personas que estén asignadas a esa empresa estén dentro de esos documentos».
// Con un Gemini de PRUEBA que copia la lista: el servidor busca a cada persona (por NSS, por CURP y por su nombre en cualquier orden); quien no viene en el SUA aprobado no entra, ni en
// la caseta; a quien se registra después se le busca en el que ya estaba; AVBA puede marcar «sí está»; el REPSE no detiene a nadie; el CV, sólo a seguristas y paramédicos. Todo inventado.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import { geminiFalso, bien } from './gemini_falso.mjs';
const LAL = 'http://localhost:8796/controlaccesos-lal/', PUERTO_G = 8796 + 5, CONFIG = '/tmp/ca-plantas/controlaccesos-lal/config/config.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync('mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_lal', { input: q }).toString().trim();
const pedir = async (accion, tok, payload = {}, metodo = 'POST') => {
  const h = tok ? { Authorization: 'Bearer ' + tok } : {};
  const r = metodo === 'GET' ? await fetch(LAL + 'api/index.php?' + new URLSearchParams({ ...payload, action: accion }), { headers: h })
    : await fetch(LAL + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', ...h }, body: JSON.stringify({ action: accion, payload }) });
  const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch (e) { j = { crudo: t.slice(0, 300) }; }
  return Object.assign(j, { http: r.status });
};
const hoy = new Date().toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' }).slice(0, 10), mas = n => new Date(Date.parse(hoy + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const DIC = '0123456789ABCDEFGHIJKLMN#OPQRSTUVWXYZ', curp = c => { let s = 0; for (let i = 0; i < 17; i++) s += DIC.indexOf(c[i]) * (18 - i); return c + ((10 - (s % 10)) % 10); };
const nss = d => { let s = 0; for (let i = 0; i < 10; i++) { let x = +d[i] * (i % 2 ? 2 : 1); if (x > 9) x -= 9; s += x; } return d + ((10 - (s % 10)) % 10); };
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
const orig = fs.readFileSync(CONFIG, 'utf8'); fs.writeFileSync(CONFIG, orig + `\ndefine('GEMINI_URL', 'http://127.0.0.1:${PUERTO_G}');\n`);
const g = await geminiFalso({ puerto: PUERTO_G }); let n = 0;
try {
  // ── La lista ──
  let r = await pedir('DOC_TIPOS_TIPICOS', 'tok-planta', {}); ok(r.status !== 'success', 'la lista la pone sólo Administración AVBA');
  r = await pedir('DOC_TIPOS_TIPICOS', 'tok-admin', {}); ok(r.agregados === 10, 'la lista de La Laguna: 8 documentos y los 2 del personal extranjero (cuidado 74)');
  ok((await pedir('DOC_TIPOS_TIPICOS', 'tok-admin', {})).agregados === 0, 'otra vez: no se repiten');
  const T = {}; for (const t of (await pedir('DOC_TIPOS', 'tok-admin', {}, 'GET')).tipos) T[t.nombre] = t;
  ok(['SUA', 'REPSE', 'Carta responsiva'].every(x => T[x].ambito === 'E') && ['INE', 'Certificado médico', 'Antidoping', 'DC-3', 'CV'].every(x => T[x].ambito === 'P'), 'SUA, REPSE y carta responsiva son de la empresa; lo demás, de cada persona');
  ok(T.SUA.lista === 'S' && T['Carta responsiva'].lista === 'S' && T.REPSE.lista === 'O' && T.INE.lista === '', 'en el SUA y en la carta debe venir cada persona; en el REPSE, sólo si trae nombres');

  ok((await pedir('DOC_TIPO_GUARDAR', 'tok-admin', { id: T.CV.id, ayuda: T.CV.ayuda })).status === 'success', 'los 8 se pueden editar, también el CV (dos letras)');

  // ── La empresa y su gente ──
  const E = (await pedir('DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'Montajes Industriales Demo SA de CV', usuario: 'montajes.demo', password: 'Muro-Alto-26' })).id;
  const P = (await pedir('LOGIN', '', { usuario: 'montajes.demo', password: 'Muro-Alto-26' })).token;
  const N1 = nss('3108851190'), N2 = nss('3109915520'), N4 = nss('3112960218'), C3 = curp('SICO870403HCLFRM0');
  const alta = async (nombre, puesto, x = {}) => { const a = await pedir('DOC_PERSONA_GUARDAR', P, { nombre, puesto, ...x }); if (a.status !== 'success') ok(false, nombre + ': ' + a.message); return a.persona; };
  const A1 = await alta('Ramiro Esteban Villarreal Duarte', 'Soldador', { nss: N1 }), A2 = await alta('Lucía Fernanda Ochoa Mireles', 'Supervisora de obra');
  const A3 = await alta('Omar Alejandro Sifuentes Carranza', 'Electricista', { curp: C3 }), A4 = await alta('Brenda Yamileth Olvera Treviño', 'Paramédica', { nss: N4 });
  const pide = p => p.req.map(x => x.nombre).join(',');
  ok(pide(A1) === 'INE,Certificado médico,Antidoping,DC-3', 'al soldador se le piden 4: ' + pide(A1));
  ok(pide(A4).endsWith(',CV'), 'a la paramédica, también su CV, sin que la empresa lo marque');
  ok(pide(await alta('Jorge Iván Mata Solís', 'Supervisor de seguridad')).endsWith(',CV') && !/CV/.test(pide(await alta('Raúl Peña Cano', 'Guardia de seguridad'))), 'al supervisor de seguridad también; a un guardia no');
  for (const x of sql("SELECT id FROM doc_personas WHERE nombre LIKE 'JORGE%' OR nombre LIKE 'RA_L%'").split('\n')) await pedir('DOC_PERSONA_BAJA', P, { id: +x, activo: 0 });

  // ── Subir y leer ──
  const subir = async (t, extra = {}) => {
    const uid = 'lista-doc-' + String(++n).padStart(4, '0'), x = await pedir('DOC_SUBIR', P, { uid, tipo_id: t.id, archivos: 1, ...(t.vigencia === 'D' ? { fecha: mas(-3) } : t.vigencia === 'V' ? { vence: mas(700) } : {}), ...extra });
    if (x.status !== 'success') throw new Error('subir ' + t.nombre + ': ' + x.message);
    const fd = new FormData(); fd.append('action', 'DOC_ARCHIVO'); fd.append('uid', uid); fd.append('n', '1'); fd.append('archivo', new Blob([PDF, '% ' + uid], { type: 'application/pdf' }), 'doc.pdf');
    await fetch(LAL + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer ' + P }, body: fd }); return uid;
  };
  const idDe = uid => +sql(`SELECT id FROM doc_documentos WHERE uid='${uid}'`), leer = uid => pedir('DOC_ANALIZAR', P, { uid });
  const mal = r => r.ia ? r.ia.veredicto + ': ' + r.ia.hallazgos.filter(h => h[0] !== 'bien').map(h => h[1]).join(' ') : JSON.stringify(r).slice(0, 200);
  const como = r => r.personal ? r.personal.filas.map(f => f.nombre.split(' ')[0] + '=' + f.e).sort().join(' ') : 'sin lista';
  r = await pedir('DOC_IA_GUARDAR', 'tok-admin', { clave: g.clave }); ok(r.status === 'success', 'Gemini conectado');
  const base = c => bien({ titular: 'MONTAJES INDUSTRIALES DEMO SA DE CV', fecha_documento: mas(-3), ...c });
  // El SUA: a Ramiro por su NSS (con el nombre como lo escribe el SUA), a Lucía por su nombre con los apellidos primero, a Omar por su CURP; Brenda no viene
  const RENGLONES = [{ nombre: 'VILLARREAL$DUARTE$RAMIRO E', nss: N1.replace(/(\d{2})(\d{2})(\d{2})(\d{4})(\d)/, '$1-$2-$3-$4-$5'), curp: '' }, { nombre: 'OCHOA MIRELES LUCIA FERNANDA', nss: N2, curp: '' }, { nombre: 'SIFUENTES CARRANZA OMAR A', nss: '', curp: C3 }, { nombre: 'PEREZ SOTO MARTIN', nss: nss('4703881274'), curp: '' }];
  g.respuesta = base({ personas: RENGLONES });
  let u = await subir(T.SUA); r = await leer(u);
  ok(como(r) === 'BRENDA=no LUCIA=si OMAR=si RAMIRO=si', 'el SUA: encuentra a cada quien por su NSS, su nombre en otro orden o su CURP; Brenda no viene (' + como(r) + ')');
  ok(/^duda: No aparece 1 de 4: BRENDA YAMILETH OLVERA TREVIÑO/.test(mal(r)) && r.personal.otros === 1, 'lo dice con su nombre, y que trae a otra persona que no está registrada: ' + mal(r));
  const conCual = () => /models\/([^:]+):/.exec(g.peticiones[g.peticiones.length - 1].url)[1];
  ok(conCual() === 'gemini-3.8-flash' && (await pedir('DOC_IA', 'tok-admin', {}, 'GET')).ia.modelo === 'gemini-3.5-flash-lite', 'como falta alguien, la lista se vuelve a copiar con el modelo preciso, aunque para todo se use el básico (cuidado 73)');
  const q = g.peticiones[g.peticiones.length - 1].cuerpo, txt = JSON.stringify(q.contents[0].parts.filter(x => x.text));
  ok(/personas: TODAS las personas trabajadoras/.test(txt) && q.generationConfig.responseSchema.properties.personas.type === 'ARRAY' && !/BRENDA|VILLARREAL|OCHOA/i.test(txt), 'a Google se le pide copiar la lista, sin decirle a quién se busca');
  const cola = async uid => (await pedir('DOC_COLA', 'tok-admin', {}, 'GET')).cola.find(d => d.uid === uid);
  ok((await cola(u)).personal.estan === 3 && (await cola(u)).ia.veredicto === 'duda', 'AVBA lo ve en su revisión: 3 de 4');

  // ── Un SUA de 300 personas, y sólo unas trabajan aquí («puede haber un SUA de 200, 300 personas y solo una estar laborando en Quantum») ──
  const MUCHOS = Array.from({ length: 296 }, (_, i) => ({ nombre: 'APELLIDO' + String.fromCharCode(65 + i % 26) + String.fromCharCode(65 + (i / 26 | 0)) + ' COMUN PERSONA', nss: nss(String(5000000000 + i * 7)), curp: '' }));
  g.respuesta = base({ personas: [...MUCHOS.slice(0, 150), ...RENGLONES.slice(0, 3), ...MUCHOS.slice(150), { nombre: 'OLVERA TREVI#O BRENDA YAMILETH' }] });
  u = await subir(T.SUA); r = await leer(u);
  ok(como(r) === 'BRENDA=si LUCIA=si OMAR=si RAMIRO=si' && r.personal.lista === 300 && r.personal.estan === 4 && r.ia.veredicto === 'bien', 'un SUA de 300 donde sólo 4 trabajan aquí: todo cuadra, los demás no importan (' + r.ia.veredicto + ')');
  g.sinCuota = ['gemini-3.8-flash']; r = await pedir('DOC_ANALIZAR', 'tok-admin', { uid: u, otra: 1 });
  ok(r.fallo && r.ia.estado === 'ok' && r.personal.lista === 300 && conCual() === 'gemini-3.8-flash', '«Leer otra vez» y el preciso no contesta: se queda la buena que ya había, no se cambia por la del económico'); g.sinCuota = [];
  await pedir('DOC_IA_GUARDAR', 'tok-admin', { lista: 'mismo' }); r = await pedir('DOC_ANALIZAR', 'tok-admin', { uid: u, otra: 1 }); ok(!r.fallo && conCual() === 'gemini-3.5-flash-lite', 'Administración puede dejar el mismo para todo');
  await pedir('DOC_IA_GUARDAR', 'tok-admin', { lista: 'siempre' }); g.respuesta = base({ personas: RENGLONES }); u = await subir(T.SUA); r = await leer(u);
  ok(conCual() === 'gemini-3.8-flash' && r.personal.estan === 3, 'y poner siempre el preciso'); r = await pedir('DOC_ANALIZAR', 'tok-admin', { uid: u, otra: 1 }); ok(r.personal.estan === 3 && r.personal.lista === 4, '«Leer otra vez» no cuenta dos veces a nadie');

  r = await pedir('DOC_REVISAR', 'tok-admin', { id: idDe(u), accion: 'aprobar' }); ok(r.status === 'success', 'AVBA aprueba el SUA');

  // ── Quien no viene, no entra (y la caseta lo sabe) ──
  const mio = async () => pedir('DOC_MIO', P, {}, 'GET'), per = (m, x) => m.personas.find(p => p.nombre.startsWith(x));
  let m = await mio();
  ok(per(m, 'BRENDA').acceso.motivos.includes('FALTA: SU NOMBRE EN SUA') && !per(m, 'LUCIA').acceso.motivos.some(x => /SU NOMBRE/.test(x)), 'a Brenda se le dice «FALTA: SU NOMBRE EN SUA»; a Lucía no');
  const caseta = sql("SELECT GROUP_CONCAT(codigo) FROM personal_requisitos WHERE datos LIKE '%Su nombre en SUA%'");
  ok(caseta === '00004', 'la caseta también lo sabe, y sólo de ella (' + caseta + ')');
  // Alguien que se registra después: se busca en el SUA que ya estaba, sin volver a leerlo
  const antes = g.peticiones.length; const A5 = await alta('Martín Pérez Soto', 'Tubero'), A6 = await alta('Julio César Zamarripa Escamilla', 'Tubero');
  m = await mio();
  ok(!per(m, 'MARTIN').acceso.motivos.some(x => /SU NOMBRE/.test(x)) && per(m, 'JULIO').acceso.motivos.includes('FALTA: SU NOMBRE EN SUA') && g.peticiones.length === antes, 'a quien se registra después se le busca en el SUA que ya estaba, sin gastar otra lectura');

  // ── «Sí está» ──
  const D = idDe(u);
  ok((await pedir('DOC_LISTA_MARCA', P, { id: D, persona_id: A4.id, si: 1 })).status !== 'success', 'la empresa no se puede marcar sola');
  r = await pedir('DOC_LISTA_MARCA', 'tok-planta', { id: D, persona_id: A4.id, si: 1 }); m = await mio();
  ok(r.status === 'success' && !per(m, 'BRENDA').acceso.motivos.some(x => /SU NOMBRE/.test(x)) && /Lo marcó/.test(m.req.find(x => x.nombre === 'SUA').actual.personal.filas.find(f => f.nombre.startsWith('BRENDA')).tx), 'el administrador de la planta marca «sí está» y queda anotado quién');
  await pedir('DOC_LISTA_MARCA', 'tok-admin', { id: D, persona_id: A4.id, si: 0 });
  ok(per(await mio(), 'BRENDA').acceso.motivos.includes('FALTA: SU NOMBRE EN SUA'), 'y se puede quitar');
  // El SUA nuevo ya la trae
  g.respuesta = base({ personas: RENGLONES.concat([{ nombre: 'OLVERA TREVI/O BRENDA YAMILETH', nss: '', curp: '' }, { nombre: 'ZAMARIPA ESCAMILLA JULIO C', nss: '', curp: '' }]) });
  u = await subir(T.SUA); r = await leer(u);
  ok(/BRENDA=si/.test(como(r)), 'el SUA escribe la Ñ como «/»: «TREVI/O» es Treviño');
  ok(/JULIO=duda/.test(como(r)), 'con el segundo nombre en una inicial y un error de dedo: que lo confirme AVBA, sin negarle el paso (' + como(r) + ')');
  g.respuesta = base({ personas: RENGLONES.concat([{ nombre: 'OLVERA TREVI/O BRENDA YAMILETH' }, { nombre: 'ZAMARIPA ESCAMILLA JULIO CESAR' }]) }); r = await pedir('DOC_ANALIZAR', 'tok-admin', { uid: u, otra: 1 });
  ok(/JULIO=duda/.test(como(r)) && r.personal.estan === 6, 'con una letra de menos se parece: pide confirmarlo, sin negarle el paso (' + como(r) + ')');
  await pedir('DOC_REVISAR', 'tok-admin', { id: idDe(u), accion: 'aprobar' }); m = await mio();
  ok(!m.personas.some(p => p.activo && p.acceso.motivos.some(x => /SU NOMBRE/.test(x))), 'con el SUA nuevo aprobado, ya nadie falta');

  // ── Lo que tarda más que la espera del hosting: su base cierra lo que pasa 20 s sin usarse y su servidor corta la respuesta a los 60 s ──
  const raiz = q => execSync('mariadb -uroot', { input: q });
  raiz(`SET GLOBAL init_connect = "SET SESSION wait_timeout = IF(DATABASE() = 'ca_prueba_lal', 1, 28800)"`);
  try {
    ok(sql('SELECT @@session.wait_timeout') === '1', 'para probarlo, la base cierra la conexión al segundo');
    u = await subir(T.SUA); g.espera = 3500; const antes = g.peticiones.length, larga = leer(u);
    await new Promise(x => setTimeout(x, 1500));
    r = await pedir('DOC_ANALIZAR', P, { uid: u, sigue: 1 });
    ok(r.en_proceso === true && g.peticiones.length === antes + 1, 'mientras se lee, la página pregunta y se le dice que sigue, sin leerlo doble');
    r = await larga; g.espera = 0;
    ok(r.ia && r.ia.estado === 'ok' && r.personal.estan === 6, 'aunque Gemini tarde más, la lectura no se pierde: ' + (r.message || ''));
    r = await pedir('DOC_ANALIZAR', P, { uid: u, sigue: 1 });
    ok(!r.en_proceso && r.ia.estado === 'ok' && r.personal.estan === 6 && g.peticiones.length === antes + 1, 'y al preguntar otra vez, ya está lo que se leyó');
  } finally { raiz(`SET GLOBAL init_connect = ''`); g.espera = 0; }
  u = await subir(T.SUA); r = await pedir('DOC_ANALIZAR', P, { uid: u, sigue: 1 });
  ok(r.status === 'success' && !r.ia && /No se terminó/.test(r.message), 'si nadie lo está leyendo, lo dice y no empieza otra lectura');

  // ── La carta, el REPSE y lo que no trae lista ──
  g.respuesta = base({ personas: [] }); u = await subir(T['Carta responsiva']); r = await leer(u);
  ok(/^mal: No trae la lista del personal/.test(mal(r)), 'una carta responsiva sin nombres: ' + mal(r));
  g.respuesta = base({ fecha_documento: '', fecha_vencimiento: mas(700), personas: [] }); u = await subir(T.REPSE); r = await leer(u);
  ok(r.ia.veredicto === 'bien', 'el REPSE sin nombres está bien: es de la empresa');
  g.respuesta = base({ fecha_documento: '', fecha_vencimiento: mas(700), personas: [{ nombre: 'Lucía Fernanda Ochoa Mireles' }] }); u = await subir(T.REPSE); r = await leer(u);
  await pedir('DOC_REVISAR', 'tok-admin', { id: idDe(u), accion: 'aprobar' });
  ok(r.ia.veredicto === 'duda' && !(await mio()).personas.some(p => p.acceso.motivos.some(x => /EN REPSE/.test(x))), 'si trae nombres avisa quién falta, pero no detiene a nadie');
  // Aprobar solo: nunca si falta alguien
  await pedir('DOC_IA_GUARDAR', 'tok-admin', { modo: 'aprueba' });
  g.respuesta = base({ personas: RENGLONES }); u = await subir(T.SUA); r = await leer(u);
  ok(r.decidio === '' && sql(`SELECT estado FROM doc_documentos WHERE uid='${u}'`) === 'P', 'con «aprueba solo», un SUA al que le falta alguien espera a AVBA');
  const TODOS = RENGLONES.concat([{ nombre: 'OLVERA TREVIÑO BRENDA YAMILETH', nss: N4 }, { nombre: 'ZAMARRIPA ESCAMILLA JULIO CESAR' }]);
  g.respuesta = base({ personas: TODOS }); u = await subir(T.SUA); r = await leer(u);
  ok(r.decidio === 'A', 'y si vienen todos, se aprueba solo');
  await pedir('DOC_IA_GUARDAR', 'tok-admin', { modo: 'aviso' });
  // Mismo nombre con otro NSS: homónimo
  g.respuesta = base({ personas: TODOS.map(x => /BRENDA/.test(x.nombre) ? { ...x, nss: nss('4703881275') } : x) }); u = await subir(T.SUA); r = await leer(u);
  ok(/BRENDA=duda/.test(como(r)) && /otro NSS/.test(mal(r)), 'su nombre con otro NSS puede ser un homónimo: ' + mal(r));

  // ── Aprobado antes de conectar a Gemini: se puede leer su lista después ──
  await pedir('DOC_IA_GUARDAR', 'tok-admin', { activa: 0 });
  u = await subir(T['Carta responsiva']); await leer(u); await pedir('DOC_REVISAR', 'tok-admin', { id: idDe(u), accion: 'aprobar' });
  m = await mio(); const carta = m.req.find(x => x.nombre === 'Carta responsiva').actual;
  ok(carta.personal.leida === false && !m.personas.some(p => p.acceso.motivos.some(x => /CARTA/.test(x) && /NOMBRE/.test(x))), 'sin leer, nadie se queda fuera por la lista: se busca a mano');
  // Sin lectura automática, la empresa agrega a alguien DESPUÉS: a esa persona falta buscarla; a los demás no les cambia nada
  const listaDe = (mm, n) => per(mm, n).acceso.motivos.filter(x => /SU NOMBRE EN CARTA/.test(x)).join(), otros0 = JSON.stringify(m.personas.filter(p => p.activo).map(p => [p.nombre, p.acceso.motivos]));
  await new Promise(x => setTimeout(x, 1100));
  const A9 = await alta('Hugo Abel Ibarra Cantú', 'Soldador'); m = await mio();
  ok(listaDe(m, 'HUGO') === 'EN REVISIÓN: SU NOMBRE EN CARTA RESPONSIVA' && JSON.stringify(per(m, 'HUGO').por_ver) === '["Carta responsiva"]' && JSON.stringify(m.personas.filter(p => p.activo && !/^HUGO/.test(p.nombre)).map(p => [p.nombre, p.acceso.motivos])) === otros0,
     'quien se registra después espera a que la busquen; los demás siguen igual');
  r = await pedir('DOC_COLA', 'tok-admin', {}, 'GET');
  const busca = (x, t) => x.por_buscar.filter(b => b.tipo === t).map(b => b.personas.join() + (b.leido ? ' (se leyó solo)' : '')).join();
  ok(/^HUGO[^(]*$/.test(busca(r, 'Carta responsiva')) && /HUGO.*se leyó solo/.test(busca(r, 'SUA')), 'AVBA ve en su fila a quién falta buscar: ' + r.por_buscar.map(b => b.tipo + ': ' + b.personas.join()).join(' · '));
  r = await pedir('DOC_LISTA_MARCA', 'tok-planta', { id: carta.id, persona_id: A9.id, si: -1 }); m = await mio();
  ok(listaDe(m, 'HUGO') === 'FALTA: SU NOMBRE EN CARTA RESPONSIVA' && /no viene en/.test(r.message) && per(m, 'HUGO').no_viene.includes('Carta responsiva'), '«No está»: sólo a esa persona se le niega (' + r.message + ')');
  await pedir('DOC_LISTA_MARCA', 'tok-planta', { id: carta.id, persona_id: A9.id, si: 1 }); m = await mio();
  ok(listaDe(m, 'HUGO') === '' && busca(await pedir('DOC_COLA', 'tok-admin', {}, 'GET'), 'Carta responsiva') === '', '«Sí está»: queda cubierta y sale de la fila');
  await pedir('DOC_LISTA_MARCA', 'tok-planta', { id: carta.id, persona_id: A9.id, si: 0 }); ok(/^EN REVISIÓN/.test(listaDe(await mio(), 'HUGO')), 'quitar la marca la regresa a «falta buscarla»');
  ok((await pedir('DOC_LISTA_MARCA', P, { id: carta.id, persona_id: A9.id, si: 1 })).status === 'error', 'la empresa no se puede marcar sola');
  await pedir('DOC_PERSONA_BAJA', P, { id: A9.id, activo: 0 });
  await pedir('DOC_IA_GUARDAR', 'tok-admin', { activa: 1 }); g.respuesta = base({ personas: TODOS.slice(0, 4) });
  r = await pedir('DOC_ANALIZAR', 'tok-planta', { id: carta.id, otra: 1 }); m = await mio();
  ok(r.personal && r.personal.leida && per(m, 'BRENDA').acceso.motivos.includes('FALTA: SU NOMBRE EN CARTA RESPONSIVA') && sql(`SELECT estado FROM doc_documentos WHERE id=${carta.id}`) === 'A', 'ya aprobada, se le saca la lista y sigue aprobada');

  // ── Un SUA «PAGADO» no es un resultado por revisar; «NO PAGADO», o un certificado sin resultado, sí ──
  ok(execSync('php', { input: `<?php define('DB_NAME', 'x'); foreach (glob('/tmp/ca-plantas/controlaccesos-lal/api/*.php') as $f) if (!in_array(basename($f), ['index.php', 'sembrar_historial.php'], true)) require_once $f;
    $v = function (string $tipo, string $txt): string { $d = ['es_lo_pedido' => 'si', 'que_es' => '', 'legible' => 'si', 'completo' => 'si', 'titular' => 'MONTAJES DEMO', 'curp' => '', 'nss' => '', 'rfc' => '', 'fecha_documento' => '', 'fecha_vencimiento' => '', 'resultado' => 'no_aplica', 'resultado_texto' => $txt, 'firmado' => 'no_aplica', 'observaciones' => []];
      return Documental::juzgar($d, ['nombre' => $tipo, 'vigencia' => 'N', 'dias' => 0], [], null, ['nombre' => 'MONTAJES DEMO', 'rfc' => ''], '2026-12-29')['veredicto']; };
    echo $v('SUA', 'PAGADO'), ' ', $v('REPSE', 'Registro vigente'), ' ', $v('SUA', 'NO PAGADO'), ' ', $v('REPSE', 'No vigente'), ' ', $v('Certificado médico', 'PAGADO');`, cwd: '/tmp' }).toString() === 'bien bien duda duda duda', 'un SUA que dice «PAGADO» o un REPSE «Registro vigente» salen bien; «NO PAGADO» o «No vigente», para revisar');

  // ── Antidoping: negativo es favorable ──
  ok(/antidoping es al revés/.test(JSON.stringify(g.peticiones[g.peticiones.length - 1].cuerpo.contents)), 'a Gemini se le explica que en un antidoping «negativo» es lo bueno');
  g.respuesta = bien({ titular: A1.nombre, fecha_documento: mas(-3), resultado: 'favorable' }); r = await leer(await subir(T['DC-3'], { persona_id: A1.id }));
  ok(r.ia.estado === 'ok' && conCual() === 'gemini-3.5-flash-lite', 'lo de una sola persona se lee con el básico');
  r = await leer(await subir(T.Antidoping, { persona_id: A1.id })); ok(r.ia.estado === 'ok' && conCual() !== 'gemini-3.5-flash-lite', 'menos lo médico que no quedó claro (éste no dice si viene a mano ni sus sustancias): también con el preciso (' + conCual() + ')');
  r = await pedir('DOC_TIPO_GUARDAR', 'tok-admin', { ambito: 'E', nombre: 'Relación de personal', vigencia: 'N', lista: 'S' }); ok((await pedir('DOC_TIPOS', 'tok-admin', {}, 'GET')).tipos.find(t => t.id === r.id).lista === 'S', 'Administración puede marcar otro documento que traiga nombres');
} catch (e) { ok(false, e.stack); } finally { fs.writeFileSync(CONFIG, orig); await g.cerrar(); }
console.log(fallas ? `\n${fallas} FALLARON` : '\nLA LISTA DEL PERSONAL, BIEN'); process.exit(fallas ? 1 : 0);
