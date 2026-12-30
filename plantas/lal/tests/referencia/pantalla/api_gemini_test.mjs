// EL APARTADO DE GEMINI (gemini.html; api/Gemini.php; cuidado 51). Pedido del usuario (22/12/2026): «crees un apartado donde yo pueda ingresar
// los datos de Gemini a mi API y los datos adicionales sin tener que entrar en el servidor de Hostinger y editar el config… que ese apartado
// esté actualizado, ya que Gemini normalmente cambia los nombres de sus modelos… Vamos a utilizar algún modelo básico». Con un Gemini de PRUEBA:
// la lista viene de Google, el básico por omisión, cada modelo se prueba antes de usarse, el cambio diario al más nuevo, el que Google retira
// (automático y elegido a mano), la versión de paga, el límite por día, la alerta del menú y la clave que ya no se puede leer.
// Contra la planta LAL (plantas.sh). Todo inventado.
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import { geminiFalso, bien } from './gemini_falso.mjs';
import listas from './lista_tipica.js';
const { listaTipica } = listas;

const LAL = 'http://localhost:8796/controlaccesos-lal/';
const PUERTO_G = 8796 + 5, CONFIG = '/tmp/ca-plantas/controlaccesos-lal/config/config.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK    ' : 'FALLA ') + m); };
const sql = q => execSync('mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_lal', { input: q }).toString().trim();
const pedir = async (accion, tok, payload = {}, metodo = 'POST') => {
  const h = tok ? { Authorization: 'Bearer ' + tok } : {};
  const r = metodo === 'GET' ? await fetch(LAL + 'api/index.php?' + new URLSearchParams({ ...payload, action: accion }), { headers: h })
    : await fetch(LAL + 'api/index.php', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, h), body: JSON.stringify({ action: accion, payload }) });
  const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch (e) {}
  return Object.assign(j, { http: r.status, crudo: t });
};
const ia = async () => (await pedir('DOC_IA', 'tok-admin', {}, 'GET')).ia;
const guardar = p => pedir('DOC_IA_GUARDAR', 'tok-admin', p);
/** PHP vuelve a leer config.php unos segundos después de que cambia (OPcache): se pregunta hasta que lo vea */
const hasta = async f => { let r; for (let i = 0; i < 40; i++) { r = await ia(); if (f(r)) break; await new Promise(x => setTimeout(x, 250)); } return r; };
const ayer = () => sql("UPDATE ca_ajustes SET valor = '2026-01-01 00:00:00' WHERE clave = 'ia_revisado'");
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

const orig = fs.readFileSync(CONFIG, 'utf8');
fs.writeFileSync(CONFIG, orig + `\ndefine('GEMINI_URL', 'http://127.0.0.1:${PUERTO_G}');\n`);
const g = await geminiFalso({ puerto: PUERTO_G });
let n = 0;
try {
  let r;
  await listaTipica(LAL);
  const E = (await pedir('DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'Montajes Industriales Demo SA de CV', correos: '', usuario: 'montajes.demo', password: 'Muro-Alto-26' })).id;
  const ACTA = (await pedir('DOC_TIPOS', 'tok-admin', {}, 'GET')).tipos.find(t => /Acta/.test(t.nombre));
  g.respuesta = bien({ titular: 'Montajes Industriales Demo SA de CV' });
  /** Sube un acta y la lee: responde lo de DOC_ANALIZAR */
  const leer = async () => {
    const uid = 'gem-doc-' + String(++n).padStart(5, '0');
    const x = await pedir('DOC_SUBIR', 'tok-admin', { uid, empresa_id: E, tipo_id: ACTA.id, archivos: 1 });
    if (x.status !== 'success') throw new Error(x.message);
    const fd = new FormData(); fd.append('action', 'DOC_ARCHIVO'); fd.append('uid', uid); fd.append('n', '1'); fd.append('archivo', new Blob([PDF, '% ' + uid], { type: 'application/pdf' }), 'acta.pdf');
    await fetch(LAL + 'api/index.php', { method: 'POST', headers: { Authorization: 'Bearer tok-admin' }, body: fd });
    const y = await pedir('DOC_ANALIZAR', 'tok-admin', { uid });
    if (y.ia) y.ia.modelo = sql('SELECT modelo FROM doc_analisis ORDER BY documento_id DESC LIMIT 1');
    return y;
  };

  // ── Quién ──
  for (const t of ['tok-planta', 'tok-punto1'])
    for (const a of ['DOC_IA_MODELOS', 'DOC_IA_PROBAR', 'DOC_IA_GUARDAR']) ok((await pedir(a, t, {})).http === 403, `${t}: ${a} responde 403`);
  ok((await pedir('DOC_IA_PROBAR', 'tok-admin', {}, 'GET')).http === 405, 'probar sólo por POST');

  // ── Sin clave ──
  r = await ia();
  ok(!r.conectada && r.eleccion === 'basico' && r.tope === 600 && r.modelo === '', 'sin clave: el básico automático y 600 al día ya elegidos');
  ok(/pega la clave/.test((await pedir('DOC_IA_MODELOS', 'tok-admin', {}, 'GET')).message) && /pega la clave/.test((await guardar({ eleccion: 'preciso' })).message) && g.peticiones.length === 0, 'la lista y el modelo piden la clave primero');

  // ── La clave, con una cuenta sin la versión de paga ──
  g.sinCuota = [...g.modelos];
  r = await guardar({ clave: g.clave });
  ok(r.status === 'error' && /plan y la facturación/.test(r.message) && !(await ia()).conectada, 'sin cuota: no se guarda y dice que revise la facturación («' + r.message + '»)');
  g.sinCuota = [];
  g.ciegos = ['gemini-3.5-flash-lite'];
  r = await guardar({ clave: g.clave });
  ok(r.ia.modelo === 'gemini-3.8-flash', 'si el básico no lee el documento de ejemplo, sigue con el que sí: ' + r.ia.modelo);
  g.ciegos = [];
  await guardar({ quitar: 1 });
  r = await guardar({ clave: g.clave, nota: '  Proyecto   AVBA  ' });
  ok(r.status === 'success' && r.ia.modelo === 'gemini-3.5-flash-lite' && r.ia.nota === 'Proyecto AVBA' && r.ia.ok && /leyó bien/.test(r.message), 'con la de paga: ' + r.message);
  const q = g.peticiones[g.peticiones.length - 1];
  ok(/gemini-3\.5-flash-lite/.test(q.url) && q.cuerpo.contents[0].parts[0].inline_data.mime_type === 'image/png' && !/Montajes/.test(JSON.stringify(q.cuerpo)), 'la prueba manda sólo el documento de ejemplo');

  // ── La lista de Google ──
  g.modelos = ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemini-3.5-flash-lite-001', 'gemini-3.6-flash', 'gemini-3.8-flash', 'gemini-3.8-flash-preview-11-2026', 'gemini-flash-lite-latest', 'gemini-3.8-pro', 'gemini-3.8-flash-tts', 'gemini-3.1-flash-image', 'gemini-live-3.5-flash', 'text-embedding-005', 'gemma-4'];
  g.nombres = { 'gemini-3.5-flash-lite': 'Gemini 3.5 Flash-Lite' }; g.paginas = 4;
  r = await pedir('DOC_IA_MODELOS', 'tok-admin', {}, 'GET');
  const ids = r.modelos.map(m => m.id);
  ok(ids[0] === 'gemini-3.5-flash-lite' && r.modelos[0].nombre === 'Gemini 3.5 Flash-Lite' && r.auto.basico === 'gemini-3.5-flash-lite' && r.auto.preciso === 'gemini-3.8-flash', 'la lista, en vivo y completa aunque venga en páginas; hoy: ' + JSON.stringify(r.auto));
  ok(!ids.some(x => /tts|image|live|embedding|gemma/.test(x)) && ids.includes('gemini-3.8-pro') && ids[ids.length - 1] === 'gemini-3.8-pro', 'sin los de voz, dibujo o video; el caro se puede elegir, pero va al final: ' + ids.join(', '));
  ok(r.modelos.find(m => /preview/.test(m.id)).prueba && r.modelos.find(m => /latest/.test(m.id)).alias, 'dice cuáles son de prueba');
  g.paginas = 0;

  // ── Elegir ──
  r = await guardar({ eleccion: 'preciso' });
  ok(r.ia.modelo === 'gemini-3.8-flash' && r.ia.eleccion === 'preciso', 'automático preciso: ' + r.ia.modelo);
  r = await guardar({ eleccion: 'fijo', modelo: 'gemini-9-inventado' });
  ok(r.status === 'error' && /no existe o ya no se puede usar/.test(r.message) && (await ia()).modelo === 'gemini-3.8-flash', 'uno que no existe no se guarda y se queda el de antes («' + r.message + '»)');
  r = await guardar({ eleccion: 'fijo', modelo: '' });
  ok(r.status === 'error' && /Elige un modelo/.test(r.message), 'elegir uno pide cuál');
  g.ciegos = ['gemini-3.1-flash-lite'];
  r = await guardar({ eleccion: 'fijo', modelo: 'gemini-3.1-flash-lite' });
  ok(r.status === 'error' && /no leyó bien el documento de ejemplo/.test(r.message), 'uno que no lee fotos tampoco');
  g.ciegos = [];
  r = await guardar({ eleccion: 'fijo', modelo: 'models/gemini-3.6-flash' });
  ok(r.ia.eleccion === 'fijo' && r.ia.fijo === 'gemini-3.6-flash' && r.ia.modelo === 'gemini-3.6-flash', 'uno elegido a mano (también con «models/»)');
  ayer(); r = await leer();
  ok(r.ia.modelo === 'gemini-3.6-flash' && (await ia()).modelo === 'gemini-3.6-flash', 'el elegido no se cambia aunque haya uno más nuevo');

  // ── Google retira el elegido ──
  g.modelos = g.modelos.filter(x => x !== 'gemini-3.6-flash');
  r = await leer(); let c = await ia();
  ok(r.ia.estado === 'ok' && r.ia.modelo === 'gemini-3.8-flash' && c.eleccion === 'preciso' && /retiró el modelo «gemini-3\.6-flash» que habías elegido/.test(c.cambio.texto), 'el documento se lee igual y queda el aviso: «' + c.cambio.texto + '»');
  ok((await guardar({ enterado: 1 })).ia.cambio === null, '«Enterado» quita el aviso');

  // ── En automático: uno más nuevo, una vez al día ──
  await guardar({ eleccion: 'basico' });
  g.modelos.push('gemini-4-flash-lite');
  g.peticiones.length = 0; r = await leer();
  ok(r.ia.modelo === 'gemini-3.5-flash-lite' && g.peticiones.length === 1, 'el mismo día no vuelve a preguntar por la lista');
  // (cuidado 73) Uno del que no se sabe el precio: sólo se avisa, una vez, y ni se prueba. Cambiarse solo es sólo a uno que no cueste más
  ayer(); g.peticiones.length = 0; r = await leer(); c = await ia();
  ok(r.ia.modelo === 'gemini-3.5-flash-lite' && /^Google sacó «gemini-4-flash-lite»\. Se sigue con «gemini-3\.5-flash-lite», porque no se sabe cuánto cobra/.test(c.cambio.texto) && !g.peticiones.some(x => /gemini-4/.test(x.url)), 'al otro día hay uno nuevo que no se sabe cuánto cobra: sólo se avisa («' + c.cambio.texto + '»)');
  await guardar({ enterado: 1 }); ayer(); await leer(); ok((await ia()).cambio === null, 'una sola vez');
  r = await pedir('DOC_IA_MODELOS', 'tok-admin', {}, 'GET'); const centavos = id => r.modelos.find(m => m.id === id).centavos;
  ok(r.auto.basico === 'gemini-3.5-flash-lite' && centavos('gemini-3.5-flash-lite') > 1 && centavos('gemini-3.5-flash-lite') < 4 && centavos('gemini-3.8-flash') > 3 * centavos('gemini-3.5-flash-lite') && centavos('gemini-4-flash-lite') === null, 'la lista dice lo que cuesta una hoja con cada uno (' + centavos('gemini-3.5-flash-lite') + ' y ' + centavos('gemini-3.8-flash') + ' centavos), y del nuevo, que no se sabe');
  const PRECIOS = CONFIG.replace('config/config.php', 'api/precios-lectura.json'), deAntes = fs.readFileSync(PRECIOS, 'utf8'), precio = async (e, s) => { const x = JSON.parse(deAntes); x.modelos.unshift(['4-flash-lite', e, s]); x.conocidos.push('gemini-4-flash-lite'); fs.writeFileSync(PRECIOS, JSON.stringify(x)); };
  try {
    await precio(0.60, 5); sql("DELETE FROM ca_ajustes WHERE clave = 'ia_visto'"); ayer(); r = await leer(); c = await ia();
    ok(r.ia.modelo === 'gemini-3.5-flash-lite' && /que cuesta menos/.test(c.cambio.texto), 'si cuesta el doble, tampoco: «' + c.cambio.texto + '»');
    await precio(0.20, 1.2); g.ciegos = ['gemini-4-flash-lite']; await guardar({ enterado: 1 }); ayer(); r = await leer();
    ok(r.ia.modelo === 'gemini-3.5-flash-lite' && (await ia()).cambio === null, 'uno más barato que no pasa la prueba: se queda el que funciona');
    g.ciegos = []; ayer(); r = await leer(); c = await ia();
    ok(r.ia.modelo === 'gemini-4-flash-lite' && /más nuevo: ahora se usa «gemini-4-flash-lite»/.test(c.cambio.texto), 'y cuando ya sirve, se cambia solo: «' + c.cambio.texto + '»');
  } finally { fs.writeFileSync(PRECIOS, deAntes); }
  // Google les cambia el nombre por completo
  g.modelos = ['gemini-5-neon', 'gemini-5-neon-pro', 'gemini-5-ultra']; g.peticiones.length = 0; r = await leer();
  ok(r.ia.estado === 'ok' && r.ia.modelo === 'gemini-5-neon', 'si un día dejan de llamarse «Flash», sigue leyendo con el que haya (nunca uno «pro» ni «ultra»): ' + r.ia.modelo);
  g.modelos = ['gemini-3.8-flash-tts']; r = await leer(); c = await ia();
  ok(r.ia.estado === 'error' && c.falla && /ningún modelo/.test(c.falla.texto) && (await pedir('SESION', 'tok-admin', {}, 'GET')).gemini_alerta === c.falla.texto, 'si no hay ninguno, el menú de Administración lo dice: «' + c.falla.texto + '»');
  ok(!('gemini_alerta' in await pedir('SESION', 'tok-planta', {}, 'GET')), 'al administrador de la planta no');

  // ── Probar ahora ──
  g.modelos = ['gemini-4-flash-lite', 'gemini-4-flash']; r = await pedir('DOC_IA_PROBAR', 'tok-admin', {});
  ok(r.status === 'success' && /4827/.test(r.prueba.leyo) && r.prueba.modelo === 'gemini-4-flash-lite' && r.ia.falla === null && (await pedir('SESION', 'tok-admin', {}, 'GET')).gemini_alerta === '', '«Probar ahora» lo arregla solo y se quita la alerta (' + JSON.stringify(r.prueba) + ')');
  const clave = g.clave; g.clave = 'otra-clave-distinta-de-prueba-22';
  r = await pedir('DOC_IA_PROBAR', 'tok-admin', {});
  ok(r.status === 'error' && /no acepta esa clave/.test(r.message) && r.ia.falla, 'si la clave se borró en Google, lo dice: «' + r.message + '»');
  g.clave = clave; r = await pedir('DOC_IA_PROBAR', 'tok-admin', {}); ok(r.status === 'success', 'y al volver a funcionar queda bien');

  // ── El límite por día ──
  for (const t of ['0', '-3', '99999', 'muchos', '']) ok(/del 1 al 5,000/.test((await guardar({ tope: t })).message), `el límite «${t}» no se acepta`);
  const hoy = (await pedir('DOC_IA', 'tok-admin', {}, 'GET')).hoy;
  r = await guardar({ tope: String(hoy) }); g.peticiones.length = 0;
  ok(r.ia.tope === hoy && r.hoy === hoy && r.mes >= hoy && r.tokens_mes > 1000, `el límite en ${hoy}; este mes ${r.mes} documentos y ${r.tokens_mes} tokens`);
  r = await leer();
  ok(r.ia === null && /el límite que puso AVBA/.test(r.message) && g.peticiones.length === 0, 'al llegar no se gasta más: «' + r.message + '»');
  await guardar({ tope: 600 }); r = await leer(); ok(r.ia.estado === 'ok', 'al subirlo, sigue');

  // ── Encender y apagar; la clave que ya no se puede leer; quitarla ──
  r = await guardar({ activa: 0 }); ok(!r.ia.activa && r.ia.conectada && /Apagada/.test(r.message), r.message);
  r = await guardar({ activa: 1 }); ok(r.ia.activa && /Encendida/.test(r.message), r.message);
  ok(!execSync('mysqldump -uprueba -pprueba -h127.0.0.1 ca_prueba_lal').toString().includes(g.clave) && g.peticiones.every(p => !p.url.includes(g.clave)), 'la clave, cifrada en la base y nunca en la dirección');
  sql("UPDATE ca_ajustes SET valor = REVERSE(valor) WHERE clave = 'ia_clave'"); r = await ia();
  ok(r.ilegible && !r.conectada && /volver a pegar la clave/.test((await pedir('SESION', 'tok-admin', {}, 'GET')).gemini_alerta), 'si cambian los datos de la base y ya no se puede descifrar, lo dice');
  r = await guardar({ clave: g.clave }); ok(r.ia.conectada && !r.ia.ilegible, 'y se vuelve a pegar');
  fs.writeFileSync(CONFIG, orig + `\ndefine('GEMINI_URL', 'http://127.0.0.1:${PUERTO_G}');\ndefine('GEMINI_API_KEY', 'clave-del-config-de-prueba-7777');\n`);
  r = await ia(); ok(r.fin === '0001' && !r.en_config, 'con una en config.php, manda la del apartado');
  await guardar({ quitar: 1 }); r = await hasta(x => x.conectada); ok(r.fin === '7777' && r.en_config, 'sin la del apartado, se usa la de config.php');
  await guardar({ clave: g.clave }); r = await ia(); ok(r.fin === '0001' && !r.en_config, 'y si se vuelve a poner en el apartado, manda ésa');
  await guardar({ quitar: 1 });
  fs.writeFileSync(CONFIG, orig + `\ndefine('GEMINI_URL', 'http://127.0.0.1:${PUERTO_G}');\n`);
  r = await hasta(x => !x.conectada); ok(!r.conectada && r.nota === '' && r.modelo === '', 'al quitarla no queda nada suyo');
} catch (e) { fallas++; console.log('FALLA ' + (e.stack || e)); }
finally { fs.writeFileSync(CONFIG, orig); await g.cerrar(); }
console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO BIEN');
process.exit(fallas ? 1 : 0);
