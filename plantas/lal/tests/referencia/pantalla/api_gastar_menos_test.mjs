// GASTAR LO MENOS POSIBLE EN LEER, SIN DEJAR AFUERA A NADIE POR UN ERROR (cuidado 73). Pedido del usuario (30/12/2026): «Optimicemos Gemini para gastar lo menos posible pero que la lectura sea fiable».
// El orden: 1) la lista de un SUA en PDF con letras la lee la plataforma, sin costo; 2) lo demás, el modelo económico; 3) el preciso, sólo si ése no bastó: no aparece alguien de los registrados, la hoja viene a
// mano o alguien tocó «Leer otra vez». Con un lector de PRUEBA que contesta distinto según el modelo. Todo inventado.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import { geminiFalso, bien, leidas, comoCobra } from './gemini_falso.mjs';
import { pdfSua, pdfEscaneado, mesDe } from './pdf_falso.mjs';
const LAL = 'http://localhost:8796/controlaccesos-lal/', CONFIG = '/tmp/ca-plantas/controlaccesos-lal/config/config.php', PUERTO_G = 8796 + 5, ECO = 'gemini-3.5-flash-lite', PRE = 'gemini-3.8-flash';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync('mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_lal', { input: q }).toString().trim();
const pedir = async (accion, tok, payload = {}, metodo = 'POST') => {
  const h = tok ? { Authorization: 'Bearer ' + tok } : {};
  const r = metodo === 'GET' ? await fetch(LAL + 'api/index.php?' + new URLSearchParams({ ...payload, action: accion }), { headers: h })
    : await fetch(LAL + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', ...h }, body: JSON.stringify({ action: accion, payload }) });
  const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch (e) { j = { roto: t.slice(0, 300) }; }
  return Object.assign(j, { http: r.status, crudo: t });
};
const hoy = new Date().toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' }).slice(0, 10), mas = n => new Date(Date.parse(hoy + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const nss = d => { let s = 0; for (let i = 0; i < 10; i++) { let x = +d[i] * (i % 2 ? 2 : 1); if (x > 9) x -= 9; s += x; } return d + ((10 - (s % 10)) % 10); };
const orig = fs.readFileSync(CONFIG, 'utf8'); fs.writeFileSync(CONFIG, orig + `\ndefine('GEMINI_URL', 'http://127.0.0.1:${PUERTO_G}');\n`);
const g = await geminiFalso({ puerto: PUERTO_G });
const cuales = () => leidas(g).map(x => (x.modelo === ECO ? 'eco' : x.modelo === PRE ? 'pre' : x.modelo) + (x.sola ? '·lista' : '')).join(' '), de0 = () => { g.peticiones.length = 0; };
try {
  await pedir('DOC_TIPOS_TIPICOS', 'tok-admin'); const T = Object.fromEntries((await pedir('DOC_TIPOS', 'tok-admin', {}, 'GET')).tipos.map(t => [t.nombre, t]));
  let r = await pedir('DOC_IA_GUARDAR', 'tok-admin', { clave: g.clave }); ok(r.ia.lista === 'ahorro' && r.ia.modelo === ECO, 'al conectar queda así, sin tocar nada: primero el económico');
  await pedir('DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'Montajes Ahorro Demo', usuario: 'montajes.ahorro', password: 'Muro-Alto-26' }); const P = (await pedir('LOGIN', '', { usuario: 'montajes.ahorro', password: 'Muro-Alto-26' })).token;
  const N = [nss('3108851190'), nss('3109915520'), nss('3112960218'), nss('4703881274')], alta = async (n, x = {}) => { const a = await pedir('DOC_PERSONA_GUARDAR', P, { nombre: n, puesto: 'Soldador', ...x }); if (a.status !== 'success') throw new Error(n + ': ' + a.message); return a.persona; };
  const R = await alta('Ramiro Esteban Villarreal Duarte', { nss: N[0] }), L = await alta('Lucía Fernanda Ochoa Mireles', { nss: N[1] }), O = await alta('Omar Alejandro Sifuentes Carranza', { nss: N[2] });
  /** contenido: nada (un PDF sin letras), un PDF, o varios archivos: [[bytes, tipo]…] */
  let n = 0; const subir = async (t, p, contenido) => {
    const uid = 'ahorro-doc-' + String(++n).padStart(4, '0'), v = Array.isArray(contenido) ? contenido : [[contenido || Buffer.from('%PDF-1.4\n% ' + uid + '\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n'), 'application/pdf']];
    const a = await pedir('DOC_SUBIR', P, { uid, tipo_id: T[t].id, persona_id: p ? p.id : 0, archivos: v.length, ...(T[t].vigencia === 'D' ? { fecha: mas(-3) } : T[t].vigencia === 'V' ? { vence: mas(500) } : {}) }); if (a.status !== 'success') throw new Error(t + ': ' + a.message);
    for (const [i, [b, tipo]] of v.entries()) {
      const fd = new FormData(); fd.append('action', 'DOC_ARCHIVO'); fd.append('uid', uid); fd.append('n', String(i + 1)); fd.append('archivo', new Blob([b], { type: tipo }), /pdf/.test(tipo) ? 'a.pdf' : 'a.png');
      const z = await (await fetch(LAL + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer ' + P }, body: fd })).json(); if (z.status !== 'success') throw new Error(t + ': ' + z.message);
    }
    return uid;
  };
  const leer = (uid, x = {}, tok = P) => pedir('DOC_ANALIZAR', tok, { uid, ...x }), idDe = uid => +sql(`SELECT id FROM doc_documentos WHERE uid='${uid}'`), datos = uid => JSON.parse(sql(`SELECT a.datos FROM doc_analisis a JOIN doc_documentos d ON d.id = a.documento_id WHERE d.uid='${uid}'`)).datos;
  const como = x => x && x.personal ? x.personal.filas.map(f => f.nombre.split(' ')[0] + '=' + f.e).sort().join(' ') : 'sin lista', gasto = async () => (await pedir('DOC_IA', 'tok-admin', {}, 'GET')).gasto;
  const base = (personas, c = {}) => bien({ titular: 'MONTAJES AHORRO DEMO', fecha_documento: mas(-3), personas, ...c });
  const RR = N[0] + ' VILLARREAL DUARTE RAMIRO ESTEBAN', RL = N[1] + ' OCHOA MIRELES LUCIA FERNANDA', RO = N[2] + ' SIFUENTES CARRANZA OMAR A', RX = nss('5010101010') + ' COMUN PERSONA AJENA';

  // ── 1) Vienen todos: basta el económico, una sola vez ──
  de0(); g.respuesta = base([RX, RR, RL, RO]); let u = await subir('SUA'); r = await leer(u); let q = leidas(g)[0];
  ok(como(r) === 'LUCIA=si OMAR=si RAMIRO=si' && cuales() === 'eco', 'un SUA escaneado donde vienen todos: una lectura, con el económico (' + cuales() + ')');
  ok(q.piensa === 'minimal' && q.detalle === 'high' && q.lista && !q.sola, 'sin ponerlo a pensar (eso se cobra) y con mucho detalle: los renglones son chiquitos');
  ok(r.personal.lista === 4 && r.personal.otros === 1 && datos(u).lista_de === 'economico' && !r.personal.segunda, 'cada persona viene en un solo texto, su número y su nombre: 4 en la hoja, 1 que no es de aquí');
  await pedir('DOC_REVISAR', 'tok-admin', { id: idDe(u), accion: 'aprobar' });

  // ── 2) El económico se salta a alguien: antes de dejarlo afuera se copia otra vez con el preciso, sólo la lista ──
  de0(); g.respuesta = m => m === PRE ? { personas: [RX, RR, RL] } : base([RX, RR, RO]); let v = await subir('SUA'); r = await leer(v);
  ok(como(r) === 'LUCIA=si OMAR=si RAMIRO=si' && r.ia.veredicto === 'bien' && cuales() === 'eco pre·lista', 'se saltó a Lucía: el preciso copia otra vez la lista, y sólo ella (' + cuales() + '), y ya aparece');
  ok(leidas(g)[1].piensa === 'low' && r.personal.lista === 4 && datos(v).lista_de === 'preciso', 'y no se pierde a Omar, que el económico sí había visto y el preciso no');
  de0(); g.respuesta = m => m === PRE ? { personas: [RR, RO] } : base([RR, RO]); v = await subir('SUA'); r = await leer(v);
  ok(como(r) === 'LUCIA=no OMAR=si RAMIRO=si' && cuales() === 'eco pre·lista' && !r.personal.segunda && !r.ia.hallazgos.some(h => /lectura sencilla/.test(h[1])), 'si tampoco la ve el preciso, no viene: se dice y ya no se busca más');
  de0(); g.respuesta = m => m === PRE ? { personas: [RR] } : base([]); v = await subir('Carta responsiva'); r = await leer(v); ok(cuales() === 'eco pre·lista' && r.personal.lista === 1, 'si no copió a nadie, también se revisa con el preciso antes de decir que no trae la lista');
  de0(); g.respuesta = m => m === PRE ? { personas: [RR] } : base([RR], { es_lo_pedido: 'no', que_es: 'Recibo de luz' }); v = await subir('SUA'); r = await leer(v); ok(cuales() === 'eco' && r.ia.veredicto === 'mal', 'si ni siquiera es un SUA, no se gasta en buscar mejor');

  // ── 3) Alguien que se registra DESPUÉS: se busca en el que ya está, sin costo; si no aparece y lo copió el económico, una segunda vuelta, una sola vez ──
  const sua = async () => (await pedir('DOC_MIO', P, {}, 'GET')).req.find(x => x.nombre === 'SUA').vigente || (await pedir('DOC_MIO', P, {}, 'GET')).req.find(x => x.nombre === 'SUA').actual;
  for (const x of sql(`SELECT uid FROM doc_documentos WHERE estado='P' AND persona_id=0`).split('\n').filter(Boolean)) await pedir('DOC_REVISAR', 'tok-admin', { id: idDe(x), accion: 'rechazar', motivo: 'Es de prueba' });
  de0(); g.respuesta = base([RX, RR, RL, RO]); u = await subir('SUA'); await leer(u); await pedir('DOC_REVISAR', 'tok-admin', { id: idDe(u), accion: 'aprobar' });
  de0(); await alta('Persona Ajena Común'); let s = await sua(); ok(s.personal.estan === 4 && !s.personal.segunda && cuales() === '', 'se registra alguien que sí venía: se encuentra sin leer otra vez');
  const Z = await alta('Brenda Yamileth Olvera Treviño', { nss: N[3] }); s = await sua();
  ok(s.personal.segunda === true && s.personal.estan === 4 && cuales() === '', 'y otra que no aparece: la página sabe que conviene buscarla mejor (todavía sin gastar)');
  const otra = await pedir('DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'Otra Empresa Demo', usuario: 'otra.ahorro', password: 'Muro-Alto-26' }), Q = (await pedir('LOGIN', '', { usuario: 'otra.ahorro', password: 'Muro-Alto-26' })).token;
  ok((await pedir('DOC_ANALIZAR', Q, { id: idDe(u), segunda: 1 })).status === 'error' && cuales() === '', 'otra empresa no lo puede pedir');
  g.respuesta = m => m === PRE ? { personas: [RX, RR, RL, RO, N[3] + ' OLVERA TREVI/O BRENDA Y'] } : base([]); r = await pedir('DOC_ANALIZAR', P, { id: idDe(u), segunda: 1 });
  ok(cuales() === 'pre·lista' && /BRENDA=si/.test(como(r)) && !r.personal.segunda && sql(`SELECT estado FROM doc_documentos WHERE uid='${u}'`) === 'A', 'se busca con el preciso y aparece; el SUA sigue aprobado');
  ok(sql("SELECT COUNT(*) FROM personal_requisitos WHERE datos LIKE '%Su nombre en SUA%'") === '0', 'en la caseta ya no le falta su nombre en el SUA');
  de0(); const Y = await alta('Hugo Abel Ibarra Cantú'); s = await sua(); r = await pedir('DOC_ANALIZAR', P, { id: idDe(u), segunda: 1 }); ok(!s.personal.segunda && cuales() === '' && /HUGO=no/.test(como(s)), 'con la lista del preciso ya no se gasta otra vez: quien no aparece, no viene');
  // Si el preciso no contesta, se intenta dos veces y se dice cómo se leyó
  de0(); g.sinCuota = [PRE]; g.respuesta = base([RX, RR, RL, RO, N[3] + ' OLVERA TREVIÑO BRENDA']); u = await subir('SUA'); r = await leer(u);
  ok(r.personal.segunda === true && r.ia.veredicto === 'duda' && r.ia.hallazgos.some(h => /lectura sencilla/.test(h[1])), 'si el preciso no contesta, se avisa que se leyó con la sencilla');
  g.sinCuota = []; g.respuesta = m => m === PRE ? { personas: [RX, RR, RL, RO, RX.replace('AJENA', 'DOS'), N[3] + ' OLVERA TREVIÑO BRENDA', 'IBARRA CANTU HUGO ABEL'] } : base([]); r = await pedir('DOC_ANALIZAR', P, { id: idDe(u), segunda: 1 });
  ok(/HUGO=si/.test(como(r)) && r.ia.veredicto === 'bien' && !r.ia.hallazgos.some(h => /lectura sencilla/.test(h[1])), 'cuando vuelve, se busca otra vez y el aviso se quita');
  de0(); g.sinCuota = [PRE]; g.respuesta = base([RX, RR]); u = await subir('SUA'); await leer(u); await pedir('DOC_ANALIZAR', P, { id: idDe(u), segunda: 1 }); s = await pedir('DOC_ANALIZAR', P, { id: idDe(u), segunda: 1 }); ok(!s.personal.segunda, 'a la segunda que no contesta ya no se insiste'); g.sinCuota = [];

  // ── 4) «Leer otra vez» y las otras dos formas ──
  de0(); g.respuesta = base([RX, RR, RL, RO]); r = await leer(u, { otra: 1 }, 'tok-admin'); ok(cuales() === 'pre' && leidas(g)[0].lista && !leidas(g)[0].sola && datos(u).lista_de === 'preciso', '«Leer otra vez»: todo, con el preciso, de una vez');
  await pedir('DOC_IA_GUARDAR', 'tok-admin', { lista: 'preciso' }); de0(); r = await leer(await subir('SUA')); ok(cuales() === 'pre', 'con «Siempre el preciso», va directo a él');
  await pedir('DOC_IA_GUARDAR', 'tok-admin', { lista: 'mismo' }); de0(); g.respuesta = base([RR]); r = await leer(await subir('SUA')); ok(cuales() === 'eco' && !r.personal.segunda, 'con «Siempre el básico», nunca');
  ok((await pedir('DOC_IA_GUARDAR', 'tok-admin', { lista: 'otra' })).ia.lista === 'mismo' && (await pedir('DOC_IA_GUARDAR', 'tok-admin', { lista: 'ahorro' })).ia.lista === 'ahorro', 'y se regresa al ahorro');

  // ── 5) Lo de una hoja y lo médico ──
  de0(); g.respuesta = bien({ titular: R.nombre, fecha_vencimiento: mas(500) }); await leer(await subir('INE', R)); q = leidas(g)[0]; ok(cuales() === 'eco' && q.piensa === 'minimal' && q.detalle === '' && !q.lista, 'una INE: el económico, sin pensar y con el detalle de siempre');
  const med = (c = {}) => bien({ titular: R.nombre, fecha_documento: mas(-3), resultado: 'favorable', mediciones: [{ que: 'presion_arterial', nombre: 'Presión', valor: '118/76' }], sustancias: [{ nombre: 'THC', resultado: 'negativo' }], menciones: [], cedula: '', a_mano: 'no', ...c });
  const sinM = c => { const { mediciones, ...x } = med(c); return x; };
  de0(); g.respuesta = med(); r = await leer(await subir('Certificado médico', R)); ok(cuales() === 'pre' && r.ia.veredicto === 'bien', 'el certificado va directo al preciso: casi siempre viene a mano, y con él decide el médico');
  de0(); g.respuesta = sinM(); r = await leer(await subir('Antidoping', R)); ok(cuales() === 'eco' && r.ia.veredicto === 'bien', 'un antidoping impreso y negativo: basta el económico');
  for (const [x, dice] of [[{ a_mano: 'si' }, 'escrito a mano'], [{ legible: 'parcial' }, 'que no se lee bien'], [{ titular: '' }, 'sin el nombre de la persona'], [{ fecha_documento: '' }, 'sin fecha'], [{ sustancias: [], resultado: 'no_aplica' }, 'sin resultado'], [{ sustancias: [] }, 'sin sus sustancias'],
    [{ sustancias: [{ nombre: 'Anfetaminas', resultado: 'positivo' }], resultado: 'desfavorable' }, 'con un positivo'], [{ es_lo_pedido: 'no', que_es: 'Receta médica' }, 'que «no es un antidoping»'], [{ titular: 'JULIO CESAR ZAMARRIPA ESCAMILLA' }, 'de otra persona'], [{ fecha_documento: '1991-04-12' }, 'vencido hace años']]) {
    de0(); g.respuesta = m => m === PRE ? sinM() : sinM(x); r = await leer(await subir('Antidoping', R)); ok(cuales() === 'eco pre' && r.ia.veredicto === 'bien', 'uno ' + dice + ': antes de darlo por malo lo lee también el preciso, y vale lo de él');
  }
  de0(); g.respuesta = sinM({ titular: 'JULIO CESAR ZAMARRIPA ESCAMILLA' }); r = await leer(await subir('Antidoping', R)); ok(cuales() === 'eco pre' && r.ia.veredicto === 'mal', 'si el preciso ve lo mismo, está mal');
  // El preciso no contesta: queda lo del económico, y se dice. Una lectura buena nunca se cambia por ésa
  de0(); g.sinCuota = [PRE]; g.respuesta = sinM({ a_mano: 'si' }); u = await subir('Antidoping', R); r = await leer(u); ok(r.ia.estado === 'ok' && /^eco( pre)+$/.test(cuales()) && r.ia.veredicto === 'duda' && /lectura sencilla/.test(r.ia.hallazgos[0][1]) && /El modelo preciso no contestó/.test((await pedir('DOC_IA', 'tok-admin', {}, 'GET')).ia.falla.texto), 'si el preciso no contesta, se queda lo del económico y se dice');
  g.respuesta = med(); u = await subir('Certificado médico', R); r = await leer(u); ok(r.ia.estado === 'ok' && r.ia.veredicto === 'duda' && /lectura sencilla/.test(r.ia.hallazgos[0][1]), 'un certificado, igual'); g.sinCuota = [];
  await pedir('CUENTA_CREAR', 'tok-admin', { usuario: 'medico.quantum', nombre: 'Dra. Elena Robles Demo', rol: 'MEDICOQUANTUM', password: 'Servicio2026' }); const M = (await pedir('LOGIN', '', { usuario: 'medico.quantum', password: 'Servicio2026' })).token, presion = uid => sql(`SELECT JSON_UNQUOTE(JSON_EXTRACT(a.datos, '$.salud.mediciones[0].valor')) FROM doc_analisis a JOIN doc_documentos d ON d.id = a.documento_id WHERE d.uid='${uid}'`);
  g.respuesta = med({ mediciones: [{ que: 'presion_arterial', nombre: 'Presión', valor: '164/102' }] }); r = await leer(u, { otra: 1 }, M); ok(/164\/102/.test(presion(u)) && !r.ia.hallazgos.some(h => /lectura sencilla/.test(h[1])), '«Leer otra vez», cuando ya contesta: queda la buena (' + presion(u) + ')');
  g.sinCuota = [PRE]; g.respuesta = med({ mediciones: [{ que: 'presion_arterial', nombre: 'Presión', valor: '124/82' }] }); de0(); r = await leer(u, { otra: 1 }, M); ok(r.fallo && /se queda lo que ya se había leído/.test(r.message) && /164\/102/.test(presion(u)) && !/eco/.test(cuales()), 'y si entonces no contesta, no se cambia por la del económico'); g.sinCuota = [];
  // El económico contesta algo que no se entiende: el preciso
  de0(); g.respuesta = m => m === PRE ? sinM() : 'no es json'; r = await leer(await subir('Antidoping', R)); ok(cuales() === 'eco pre' && r.ia.veredicto === 'bien', 'si el económico contesta algo que no se entiende, lo lee el preciso');
  de0(); g.respuesta = m => m === PRE ? base([RR, RL, RO]) : 'no es json'; r = await leer(await subir('SUA')); ok(cuales() === 'eco pre' && r.personal.estan === 3, 'también la lista');
  de0(); g.respuesta = 'no es json'; u = await subir('INE', R); r = await leer(u); ok(cuales() === 'eco' && r.ia.estado === 'error', 'uno de una hoja no: queda con su error'); g.respuesta = bien({ titular: R.nombre, fecha_vencimiento: mas(500) }); de0(); r = await leer(u, { otra: 1 }, 'tok-admin'); ok(cuales() === 'pre' && r.ia.veredicto === 'bien', 'y al tocar «Leerlo ahora», el preciso');

  // ── 6) Un modelo que no acepta esas opciones: se le pide sin ellas, y se recuerda ──
  de0(); g.sinOpciones = [ECO]; g.respuesta = bien({ titular: L.nombre, fecha_vencimiento: mas(500) }); r = await leer(await subir('INE', L)); ok(r.ia.estado === 'ok' && leidas(g).length === 2 && !leidas(g)[1].piensa && leidas(g)[1].forma, 'si no acepta que se le diga cuánto pensar, se le pide sin eso');
  de0(); r = await leer(await subir('DC-3', L)); ok(r.ia.estado === 'ok' && leidas(g).length === 1, 'y desde la siguiente ya no se le pide dos veces'); g.sinOpciones = []; sql("DELETE FROM ca_ajustes WHERE clave = 'ia_sin_opciones'");

  // Un modelo que se traba repitiendo: Google cobra todo lo que contesta (hasta 65,000 tokens). Cada respuesta tiene un tope
  g.uso = comoCobra(1); g.respuesta = bien({ titular: L.nombre, observaciones: ['lo mismo '.repeat(9000)] }); de0(); sql('DELETE FROM ia_lecturas'); r = await leer(await subir('INE', L));
  ok(r.ia.estado === 'error' && /no terminó bien/.test(r.ia.error) && leidas(g).length === 1 && +sql('SELECT MAX(salida) FROM ia_lecturas') > 0 && g.peticiones.slice(-1)[0].cuerpo.generationConfig.maxOutputTokens === 8000, 'si se traba repitiendo, se corta y se dice; no se pide otra vez');
  g.respuesta = base(Array.from({ length: 5000 }, (_, i) => nss(String(5000000000 + i)) + ' APELLIDO COMUN PERSONA')); de0(); r = await leer(await subir('SUA')); ok(/demasiado larga/.test(r.ia.error || '') && cuales() === 'eco', 'una lista de 5,000 no cabe: se dice, sin gastar también en el preciso');
  de0(); u = sql('SELECT uid FROM doc_documentos ORDER BY id DESC LIMIT 1'); r = await leer(u, { otra: 1 }, 'tok-admin'); ok(cuales() === '' && /demasiado larga/.test(r.message), 'ni aunque se pida otra vez: volvería a salir cortada'); g.uso = null;

  // ── 7) El SUA en PDF con letras (el que exporta el programa del IMSS): la lista la lee la plataforma, exacta y sin costo ──
  for (const x of [Z.id, Y.id, ...sql("SELECT id FROM doc_personas WHERE nombre LIKE 'PERSONA AJENA%'").split('\n').map(Number)]) await pedir('DOC_PERSONA_BAJA', P, { id: x, activo: 0 });
  const letra = i => String.fromCharCode(65 + i % 26), DEMAS = Array.from({ length: 57 }, (_, i) => ['MUÑOZ ' + letra(i) + 'AVALA ' + ['JUAN', 'ROSA ELENA', 'JOSE LUIS'][i % 3] + ' ' + letra(i * 7 + 3) + 'ODOLFO', nss(String(5100000000 + i * 7919))]);
  const MIOS = [['VILLARREAL DUARTE RAMIRO ESTEB', N[0]], ['OCHOA MIRELES LUCIA FERNANDA', N[1]], ['SIFUENTES CARRANZA OMAR ALEJAN', N[2]]], TODOS = [...DEMAS.slice(0, 20), ...MIOS, ...DEMAS.slice(20)], FOTO = [fs.readFileSync(new URL('../../../api/lib/gemini_ejemplo.png', import.meta.url)), 'image/png'];
  const sua0 = (x = {}) => pdfSua(TODOS, { fecha: mas(-3), ...x });
  sql('DELETE FROM ia_lecturas'); de0(); g.uso = comoCobra(4); g.respuesta = (m, c) => /- personas: /.test(JSON.stringify(c.contents)) ? base(['NO SE LE DEBE PEDIR']) : base(undefined); u = await subir('SUA', null, sua0()); r = await leer(u); let x = await gasto();
  ok(como(r) === 'LUCIA=si OMAR=si RAMIRO=si' && r.personal.lista === 60 && r.ia.veredicto === 'bien' && datos(u).lista_de === 'texto', 'un SUA de 60 en PDF: la plataforma saca a los 60 (con los nombres cortados a 30 letras, como los escribe) y encuentra a los 3 (' + r.ia.veredicto + ')');
  ok(cuales() === '' && datos(u).rfc === 'MAD010203AB1' && datos(u).titular === 'MONTAJES AHORRO DEMO' && datos(u).fecha_documento === mas(-3) && /^20\d\d-\d\d$/.test(datos(u).periodo), 'también de quién es, su RFC, el mes y la fecha (' + datos(u).periodo + '): no se manda a nadie');
  ok(x.en.length === 1 && /sin costo/.test(x.en[0].que) && x.en[0].lecturas === 1 && x.mes.pesos === 0 && x.mes.lecturas === 0, 'no costó nada, y Administración lo ve: «' + x.en[0].que + '»');
  r = await leer(await subir('SUA', null, sua0({ empresa: 'ACEROS DEL SUR DEMO SA DE CV', rfc: 'ASD990101XY2' }))); ok(r.ia.veredicto !== 'bien' && /ACEROS DEL SUR DEMO/.test(r.ia.hallazgos.map(h => h[1]).join()) && cuales() === '', 'si es de otra empresa, lo dice igual, sin gastar: «' + r.ia.hallazgos.filter(h => h[0] !== 'bien').map(h => h[1]).join(' ') + '»');
  r = await leer(await subir('SUA', null, sua0({ periodo: mesDe(5) }))); ok(r.ia.veredicto === 'duda' && /Es del periodo de/.test(r.ia.hallazgos.map(h => h[1]).join()) && cuales() === '', 'y si es de hace cinco meses, también');
  u = await subir('SUA', null, sua0({ periodo: 'Nov-Dic 2026' })); r = await leer(u); q = leidas(g)[0]; x = await gasto(); ok(cuales() === 'eco' && !q.lista && q.detalle === 'low' && datos(u).lista_de === 'texto' && x.mes.pesos < 0.04, 'si algo de arriba no es claro («Nov-Dic»), eso se le pregunta al económico, sin la lista y con poco detalle: $' + x.mes.pesos);
  u = await subir('SUA', null, sua0({ periodo: mesDe(2) })); await leer(u);
  await pedir('DOC_REVISAR', 'tok-admin', { id: idDe(u), accion: 'aprobar' }); de0(); const W = await alta('Efraín Quiroga Saldívar'); s = await sua(); ok(/EFRA\S*=no/.test(como(s)) && !s.personal.segunda, 'es exacta: a quien no aparece no se le busca otra vez'); await pedir('DOC_PERSONA_BAJA', P, { id: W.id, activo: 0 });
  const V = await alta('Muñoz Aavala Juan Dodolfo'); s = await sua(); ok(s.personal.estan === 4 && cuales() === '', 'y a quien sí venía se le encuentra, aunque se registre después'); await pedir('DOC_PERSONA_BAJA', P, { id: V.id, activo: 0 });
  // Junto con la foto del comprobante de pago
  de0(); u = await subir('SUA', null, [[sua0({ porHoja: 17 }), 'application/pdf'], FOTO]); r = await leer(u); ok(cuales() === 'eco' && !leidas(g)[0].lista && leidas(g)[0].detalle === '' && como(r) === 'LUCIA=si OMAR=si RAMIRO=si' && datos(u).lista_de === 'parte', 'con la foto del pago en el mismo documento: igual, y la foto se ve con el detalle de siempre');
  g.respuesta = (m, c) => /- personas: /.test(JSON.stringify(c.contents)) ? { personas: ['QUIROGA SALDIVAR EFRAIN'] } : base(undefined); de0(); await pedir('DOC_PERSONA_BAJA', P, { id: W.id, activo: 1 }); r = await pedir('DOC_ANALIZAR', P, { id: idDe(u), segunda: 1 });
  ok(cuales() === 'pre·lista' && g.peticiones.slice(-1)[0].cuerpo.contents[0].parts.filter(p => p.inline_data).map(p => p.inline_data.mime_type).join() === 'image/png' && /EFRA\S*=si/.test(como(r)) && r.personal.lista === 61 && !r.personal.segunda, 'si falta alguien, el preciso busca sólo en la hoja que la plataforma no pudo leer'); await pedir('DOC_PERSONA_BAJA', P, { id: W.id, activo: 0 });
  // Lo que no cuadra o no trae letras: lo lee el modelo
  g.respuesta = base([RR, RL, RO]); de0(); u = await subir('SUA', null, sua0({ total: 61 })); r = await leer(u); ok(cuales() === 'eco' && leidas(g)[0].lista && leidas(g)[0].detalle === 'high' && datos(u).lista_de === 'economico' && /dice que son 61/.test(datos(u).pdf || ''), 'si dice que son 61 y salen 60, no se confía: lo lee el modelo, y queda anotado por qué («' + datos(u).pdf + '»)');
  de0(); u = await subir('SUA', null, pdfEscaneado(2)); r = await leer(u); ok(cuales() === 'eco' && leidas(g)[0].lista && datos(u).lista_de === 'economico', 'uno escaneado, también');
  de0(); u = await subir('SUA', null, sua0({ porHoja: 16 })); await leer(u); de0(); await leer(u, { otra: 1 }, 'tok-admin'); ok(cuales() === 'pre' && leidas(g)[0].lista, '«Leer otra vez» sí lo ve completo el preciso'); g.uso = null;

  // ── 8) Lo que se ahorra: lo mismo, leído como antes (todo lo de listas y lo médico con el preciso) y como ahora ──
  const MUCHOS = Array.from({ length: 297 }, (_, i) => nss(String(5000000000 + i * 7)) + ' ' + letra(i) + 'AVALA ' + letra(i / 26 | 0) + 'ARRERA ' + ['JUAN', 'ROSA ELENA', 'JOSE LUIS'][i % 3] + ' ' + letra(i * 7 + 3) + 'ODOLFO'), LARGA = [...MUCHOS, RR, RL, RO];
  const PDF300 = LARGA.map(t => [t.slice(12, 42).trim(), t.slice(0, 11)]);
  const mes = async (forma, pdf) => {
    sql('DELETE FROM ia_lecturas'); await pedir('DOC_IA_GUARDAR', 'tok-admin', { lista: forma }); g.uso = comoCobra(10); g.respuesta = (m, c) => base(/- personas: /.test(JSON.stringify(c.contents)) ? LARGA : undefined); r = await leer(await subir('SUA', null, pdf)); if (r.personal.estan !== 3) throw new Error('el SUA de 300: ' + como(r)); g.uso = comoCobra(1); g.respuesta = base([RR, RL, RO]); await leer(await subir('Carta responsiva'));
    for (const p of [R, L, O]) { g.respuesta = bien({ titular: p.nombre, fecha_vencimiento: mas(500) }); await leer(await subir('INE', p)); g.respuesta = bien({ titular: p.nombre, fecha_documento: mas(-3) }); await leer(await subir('DC-3', p)); g.respuesta = med({ titular: p.nombre }); await leer(await subir('Antidoping', p)); g.respuesta = med({ titular: p.nombre, a_mano: p === R ? 'si' : 'no' }); await leer(await subir('Certificado médico', p)); }
    return (await gasto()).mes.pesos;
  };
  const antes = await mes('preciso'), ahora = await mes('ahorro'), menos = x => Math.round(100 * (1 - x / antes));
  ok(ahora < antes * 0.5, 'una empresa con su SUA escaneado de 300 y 3 personas: de $' + antes.toFixed(2) + ' a $' + ahora.toFixed(2) + ' (' + menos(ahora) + ' % menos)');
  const pdf = await mes('ahorro', pdfSua(PDF300)); ok(pdf < antes * 0.3, 'y si el SUA viene en PDF con letras, $' + pdf.toFixed(2) + ' (' + menos(pdf) + ' % menos)');
} catch (e) { ok(false, e.stack); } finally { fs.writeFileSync(CONFIG, orig); await g.cerrar(); }
console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO BIEN'); process.exit(fallas ? 1 : 0);
