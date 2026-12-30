// CUÁNTO SE LLEVA GASTADO EN LEER (cuidado 69; api/GastoLectura.php, api/Gemini.php). El usuario (29/12/2026): «Veo que ya se gastaron muchos tokens de Gemini llevo casi 70 pesos gastados en puras
// pruebas». Cada petición que Google contesta se apunta en pesos (también las pruebas y las que se repiten); hay un límite al mes: al llegar se deja de leer y AVBA revisa a mano; y las mismas hojas no se
// pagan dos veces. Con un Gemini de PRUEBA. Todo inventado.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import { geminiFalso, bien } from './gemini_falso.mjs';
const LAL = 'http://localhost:8796/controlaccesos-lal/', CONFIG = '/tmp/ca-plantas/controlaccesos-lal/config/config.php', PUERTO_G = 8796 + 5;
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
const orig = fs.readFileSync(CONFIG, 'utf8'); fs.writeFileSync(CONFIG, orig + `\ndefine('GEMINI_URL', 'http://127.0.0.1:${PUERTO_G}');\n`);
const g = await geminiFalso({ puerto: PUERTO_G }), leidas = () => g.peticiones.filter(p => /generateContent/.test(p.url)).length;
try {
  await pedir('DOC_TIPOS_TIPICOS', 'tok-admin'); const T = Object.fromEntries((await pedir('DOC_TIPOS', 'tok-admin', {}, 'GET')).tipos.map(t => [t.nombre, t]));
  g.uso = { promptTokenCount: 1000, candidatesTokenCount: 200, thoughtsTokenCount: 0, totalTokenCount: 1200 };
  let r = await pedir('DOC_IA_GUARDAR', 'tok-admin', { clave: g.clave }); ok(r.status === 'success' && r.gasto.mes.lecturas === 1 && r.gasto.en[0].que === 'Pruebas del modelo', 'conectar la clave prueba el modelo: se cobra, y se apunta aparte');
  ok(Math.abs(r.gasto.mes.pesos - (1000 * 0.30 + 200 * 2.50) / 1e6 * 18) < 0.006 && r.ia.tope_mes === 500 && r.ia.sin_saldo === false, 'con el precio del modelo económico: $' + r.gasto.mes.pesos + '; por omisión, a lo más $500 al mes');
  const E = (await pedir('DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'Montajes Gasto Demo', usuario: 'montajes.gasto', password: 'Muro-Alto-26' })).id, P = (await pedir('LOGIN', '', { usuario: 'montajes.gasto', password: 'Muro-Alto-26' })).token;
  const per = async n => (await pedir('DOC_PERSONA_GUARDAR', P, { nombre: n, puesto: 'Soldador' })).persona, R = await per('Ramiro Esteban Villarreal Duarte'), L = await per('Lucía Fernanda Ochoa Mireles');
  let n = 0; const subir = async (t, p, contenido) => {
    const uid = 'gasto-doc-' + String(++n).padStart(4, '0'), a = await pedir('DOC_SUBIR', P, { uid, tipo_id: T[t].id, persona_id: p ? p.id : 0, archivos: 1, ...(T[t].vigencia === 'D' ? { fecha: mas(-3) } : T[t].vigencia === 'V' ? { vence: mas(500) } : {}) }); if (a.status !== 'success') throw new Error(t + ': ' + a.message);
    const fd = new FormData(); fd.append('action', 'DOC_ARCHIVO'); fd.append('uid', uid); fd.append('n', '1'); fd.append('archivo', new Blob([Buffer.from('%PDF-1.4\n% ' + contenido + '\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n')], { type: 'application/pdf' }), 'a.pdf'); await fetch(LAL + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer ' + P }, body: fd }); return uid;
  };
  const leer = (uid, x = {}, tok = P) => pedir('DOC_ANALIZAR', tok, { uid, ...x }), gasto = async () => (await pedir('DOC_IA', 'tok-admin', {}, 'GET')).gasto;

  // ── Cada lectura, en pesos ──
  g.respuesta = bien({ titular: 'Ramiro Esteban Villarreal Duarte', fecha_vencimiento: mas(500) }); g.uso = { promptTokenCount: 1600, candidatesTokenCount: 250, thoughtsTokenCount: 50, totalTokenCount: 1900 };
  r = await leer(await subir('INE', R, 'ine de ramiro')); ok(r.ia.veredicto === 'bien' && sql("SELECT CONCAT(que, ' ', entrada, ' ', salida, ' ', documento_id > 0) FROM ia_lecturas ORDER BY id DESC LIMIT 1") === 'documento 1600 300 1', 'una INE: se apunta lo que se mandó y lo que contestó (lo que piensa también se cobra)');
  // Un SUA escaneado al que le falta alguien (Lucía): el económico y, para buscarla mejor, el preciso (cuidado 73). Cada uno con su precio
  g.respuesta = bien({ titular: 'Montajes Gasto Demo', fecha_documento: mas(-3), personas: ['VILLARREAL DUARTE RAMIRO ESTEBAN'] }); g.uso = { promptTokenCount: 9995, candidatesTokenCount: 10196, thoughtsTokenCount: 622, totalTokenCount: 20813 };
  const S = await subir('SUA', null, 'sua de 300'); r = await leer(S); let x = await gasto(); const lista = x.en.find(z => z.que === 'SUA y carta responsiva'), con = (e, s) => (9995 * e + 10818 * s) / 1e6 * 18;
  ok(r.ia.estado === 'ok' && lista && lista.lecturas === 2 && Math.abs(lista.pesos - con(0.3, 2.5) - con(1.5, 7.5)) < 0.01 && x.en.every((z, i) => !i || z.pesos <= x.en[i - 1].pesos), 'un SUA de 300 personas al que le falta alguien: $' + con(0.3, 2.5).toFixed(2) + ' con el económico y $' + con(1.5, 7.5).toFixed(2) + ' con el preciso; lo que más pesa va primero');
  ok(x.hoy.pesos === x.mes.pesos && x.mes.lecturas === x.en.reduce((a, z) => a + z.lecturas, 0) && x.antes.lecturas === 0 && x.desde.startsWith(hoy) && x.prueba === null, 'hoy, el mes, el pasado y desde cuándo se cuenta');
  g.fallar = [500, 500]; let antes = leidas(), filas = +sql('SELECT COUNT(*) FROM ia_lecturas'); await leer(await subir('INE', L, 'otra que falla')); ok(leidas() === antes + 2 && +sql('SELECT COUNT(*) FROM ia_lecturas') === filas, 'lo que Google no contestó no se cobra ni se apunta');

  // ── Las mismas hojas no se pagan dos veces ──
  g.respuesta = bien({ titular: 'OTRA COSA QUE NO DEBE LEERSE' }); antes = leidas();
  r = await leer(await subir('INE', L, 'ine de ramiro')); ok(leidas() === antes && r.ia.veredicto === 'mal' && /a nombre de «Ramiro Esteban Villarreal Duarte»/.test(r.ia.hallazgos[0][1]), 'la INE de Ramiro subida para Lucía: no se vuelve a pagar, y se dice que es de otra persona');
  r = await leer(await subir('SUA', null, 'sua de 300')); ok(leidas() === antes && r.personal.filas.find(f => f.id === R.id).e === 'si' && r.personal.filas.find(f => f.id === L.id).e === 'no', 'el mismo SUA otra vez: con sus nombres, sin pagar'); await leer(await subir('CV', R, 'x').catch(() => S));
  antes = leidas(); g.respuesta = bien({ titular: 'Montajes Gasto Demo', personas: ['VILLARREAL DUARTE RAMIRO ESTEBAN', 'OCHOA MIRELES LUCIA FERNANDA'] }); r = await leer(await subir('Carta responsiva', null, 'sua de 300')); ok(leidas() === antes + 1, 'las mismas hojas para otro documento sí se leen: se pregunta otra cosa');
  const I = await subir('INE', L, 'ine de lucia'); g.respuesta = bien({ titular: 'Lucía Fernanda Ochoa Mireles', fecha_vencimiento: mas(500) }); await leer(I); antes = leidas(); await leer(I); ok(leidas() === antes, 'volver a abrirlo no lo lee de nuevo'); r = await leer(I, { otra: 1 }, 'tok-admin'); ok(leidas() === antes + 1 && r.ia.veredicto === 'bien', '«Leer otra vez» sí vuelve a leer');
  await pedir('CUENTA_CREAR', 'tok-admin', { usuario: 'medico.quantum', nombre: 'Dra. Elena Robles Demo', rol: 'MEDICOQUANTUM', password: 'Servicio2026' }); const M = (await pedir('LOGIN', '', { usuario: 'medico.quantum', password: 'Servicio2026' })).token;
  g.respuesta = bien({ titular: 'Ramiro Esteban Villarreal Duarte', fecha_documento: mas(-3), resultado: 'favorable', mediciones: [{ que: 'presion_arterial', nombre: 'Presión', valor: '164/102' }], sustancias: [], menciones: [] }); await leer(await subir('Certificado médico', R, 'cert')); antes = leidas();
  const C = await subir('Certificado médico', R, 'cert'); r = await leer(C); const c = (await pedir('DOC_COLA', M, {}, 'GET')).cola.find(z => z.uid === C); ok(leidas() === antes && !/164/.test(r.crudo) && /164\/102/.test(JSON.stringify(c.ia.salud)), 'uno médico repetido conserva lo de salud, y sólo lo ve el servicio médico');

  // ── El límite al mes ──
  for (const v of ['abc', '-5', '12.5', '999999']) { r = await pedir('DOC_IA_GUARDAR', 'tok-admin', { tope_mes: v }); ok(r.status === 'error' && /número de pesos/.test(r.message), 'un límite de «' + v + '» no se guarda'); }
  r = await pedir('DOC_IA_GUARDAR', 'tok-admin', { tope_mes: '1' }); ok(r.status === 'success' && r.ia.sin_saldo === true && r.ia.activa === true, 'con un límite de $1 y más de $1 gastado, se acabó'); antes = leidas();
  const Z = await subir('INE', R, 'ine nueva'); r = await leer(Z); ok(leidas() === antes && r.ia === null && r.activa === false && !/pesos|gasto|\$/.test(r.message), 'ya no se lee; a la empresa no se le habla de dinero'); ok(sql(`SELECT estado FROM doc_documentos WHERE uid = '${Z}'`) === 'P', 'el documento espera a que AVBA lo revise a mano');
  r = await pedir('SESION', 'tok-admin', {}, 'GET'); ok(/límite de gasto del mes \(\$1\)/.test(r.gemini_alerta || ''), 'Administración lo ve en su menú: «' + r.gemini_alerta + '»'); ok(!/gemini_alerta|gasto/.test((await pedir('SESION', 'tok-planta', {}, 'GET')).crudo), 'la planta no');
  await pedir('DOC_IA_GUARDAR', 'tok-admin', { tope_mes: '0' }); r = await leer(Z); ok(leidas() === antes + 1 && r.ia.estado === 'ok', 'sin límite (0), se vuelve a leer');
  sql(`UPDATE ia_lecturas SET cuando = cuando - INTERVAL 1 MONTH`); await pedir('DOC_IA_GUARDAR', 'tok-admin', { tope_mes: '1' }); x = await pedir('DOC_IA', 'tok-admin', {}, 'GET'); ok(x.ia.sin_saldo === false && x.gasto.mes.pesos === 0 && x.gasto.antes.pesos > 1, 'con el mes nuevo empieza de cero (el pasado: $' + x.gasto.antes.pesos + ')');
  for (const t of ['tok-planta', P, M, 'tok-punto1']) ok((await pedir('DOC_IA', t, {}, 'GET')).gasto === undefined, 'el gasto lo ve sólo Administración');
} catch (e) { ok(false, e.stack); } finally { fs.writeFileSync(CONFIG, orig); await g.cerrar(); }
console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO BIEN'); process.exit(fallas ? 1 : 0);
