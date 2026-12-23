// ATC como antes: lo que se hizo para CDU no se ve en ATC. Pedido del usuario: «en ATC esos cambios no debieron suceder, por eso
// separamos las plantas». La ficha de la persona (su fotografía la primera vez y después a la vista, sus incidencias en amarillo
// al leer, los vetos en rojo con ACCESO NEGADO y la salida en azul) es sólo de CDU (regla tarjeta.fichaPersona de
// api/plantas/cdu.json), igual que la base local al iniciar sesión («Preparando este equipo»: regla tarjeta.baseLocal). En ATC:
// se entra directo, no se pide ni se enseña la fotografía de la persona, una incidencia no pinta la pantalla de amarillo, nadie
// queda vetado, la salida va en rojo (como siempre) y las fotos de los permisos se piden al servidor. Las observaciones y los
// permisos con sus fotos (de ATC desde antes) siguen igual. Contra las dos plantas (tests/referencia/plantas.sh), con el lector de
// la app de ATC simulado. Personas e IDs inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const ATC = 'http://localhost:8796/controlaccesos/';
const A = ATC + 'api/index.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const post = async (accion, tok, payload = {}) => (await fetch(A, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
                                                                    body: JSON.stringify({ action: accion, payload }) })).json();
const jpg = (r, g, b) => Buffer.from(execSync(`php -r '$i=imagecreatetruecolor(240,320); imagefill($i,0,0,imagecolorallocate($i,${r},${g},${b})); imagefilledellipse($i,120,140,120,160,imagecolorallocate($i,230,190,160)); ob_start(); imagejpeg($i,null,85); echo base64_encode(ob_get_clean());'`).toString(), 'base64');
const form = async (tok, campos, archivos = {}) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(campos)) fd.append(k, v);
  for (const [k, [buf, nombre]] of Object.entries(archivos)) fd.append(k, new Blob([buf], { type: 'image/jpeg' }), nombre);
  return (await fetch(A, { method: 'POST', headers: { Authorization: 'Bearer ' + tok }, body: fd })).json();
};
let n = 0;
const uid = p => `${p}-${String(++n).padStart(10, '0')}`;
const espera = ms => new Promise(r => setTimeout(r, ms));
const hasta = async (f, ms = 10000) => { for (let t = 0; t < ms; t += 200) { try { if (await f()) return true; } catch (e) {} await espera(200); } return false; };

/* Un teléfono de ATC con la app (su lector de la credencial, simulado) */
async function equipo(b, sesion) {
  const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, timezoneId: 'America/Mexico_City' });
  await ctx.addInitScript(() => {
    window.__lecturas = [];
    window.Capacitor = { isNativePlatform: () => true, Plugins: { LectorTarjeta: {
      leer: () => new Promise(r => setTimeout(() => r(window.__lecturas.shift() || { cancelado: true }), 120)),
      abrir: () => Promise.resolve({})
    } } };
  });
  if (sesion) await ctx.addInitScript(s => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, sesion);
  const p = await ctx.newPage();
  p.errores = []; p.pedidas = [];
  p.on('pageerror', e => p.errores.push(e.message));
  p.on('request', q => { if (q.url().includes('api/index.php')) p.pedidas.push(q.url()); });
  p.on('dialog', d => d.accept());
  return { ctx, p };
}
/** Lee una credencial con un botón (ENTRADA o SALIDA) y regresa la confirmación grande */
async function leer(p, codigo, boton) {
  await p.evaluate(() => { const h = document.getElementById('hecho'); if (h && !h.hidden) h.click(); });
  await p.evaluate(c => window.__lecturas.push({ codigo: c, nombre: '', ms: 800 }), codigo);
  await p.click('.cap.' + boton);
  await p.waitForSelector('#hecho:not([hidden])', { timeout: 6000 });
  await p.waitForTimeout(400);
  return p.evaluate(() => {
    const h = document.getElementById('hecho');
    const rojo = (() => { const x = document.createElement('div'); x.style.background = 'var(--rojo)'; document.body.appendChild(x); const c = getComputedStyle(x).backgroundColor; x.remove(); return c; })();
    return { texto: h.innerText.replace(/\s+/g, ' '), clase: h.className, fondo: getComputedStyle(h).backgroundColor, rojo,
             perFoto: !!h.querySelector('.per-foto'), pideFoto: !!h.querySelector('.pide-foto'), incCaja: !!h.querySelector('.inc-caja'),
             imgs: [...h.querySelectorAll('img:not([alt="Foto de la credencial"])')].map(i => i.getAttribute('src') || '') };
  });
}

(async () => {
  const b = await chromium.launch();
  try {
    // ── La base de ATC (inventada): una persona con una fotografía que quedó en el servidor, otra con un permiso (foto del pase y
    //    del equipo) y una incidencia, otra con una observación y un veto que hubiera quedado en la base ──
    await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00287', nombre: 'RAMIRO ESTEBAN VILLARREAL DUARTE', empresa: 'MONTAJES DEL GOLFO' });
    await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00412', nombre: 'LUCIA FERNANDA OCHOA MIRELES', empresa: 'SERVICIOS DEL BAJIO' });
    await post('PADRON_GUARDAR', 'tok-admin', { codigo: '00555', nombre: 'PEDRO VEGA CRUZ', empresa: 'MONTAJES DEL GOLFO' });
    let r = await form('tok-punto1', { action: 'PERSONA_FOTO', uid: uid('fp'), codigo: '00287', capturado: `${hoy} 06:10:00` }, { foto: [jpg(90, 120, 160), 'foto.jpg'] });
    ok(r.status === 'success' && r.id, 'una fotografía de 00287 que quedó en el servidor de ATC');
    r = await form('tok-admin', { action: 'PERMISO_AGREGAR', codigo: '00412', tipos: 'CELULAR', detalle: 'Celular Samsung A54', uid: uid('perm') },
                   { foto: [jpg(200, 200, 90), 'pase.jpg'], foto_equipo: [jpg(40, 160, 90), 'equipo.jpg'] });
    ok(r.status === 'success' && r.id, 'permiso de 00412 con la foto del pase y la del equipo');
    r = await post('ACCESO_INCIDENCIA', 'tok-punto2', { uid: uid('i'), incidencia: 'ALCOHOLIMETRO', detalle: 'Prueba positiva', capturado: `${hoy} 05:50:00`, lugar: 'ACCESO', codigo: '00412', origen: 'tarjeta' });
    ok(r.status === 'success', 'una incidencia de 00412');
    r = await post('ACCESO_OBSERVACION', 'tok-punto2', { uid: uid('obs'), capturado: `${hoy} 05:55:00`, origen: 'tarjeta', codigo: '00555', articulos: ['CADENA'], comentario: 'Cadena de oro' });
    ok(r.status === 'success', 'una observación de 00555');
    r = await post('VETO_AGREGAR', 'tok-admin', { codigo: '00555', motivo: 'Agresión a un guardia' });
    ok(r.status === 'error' && /no se usan los vetos/.test(r.message), 'en ATC no se veta a nadie: «' + r.message + '»');
    sql("INSERT INTO personal_vetos (clave, codigo, nombre, motivo, creado, usuario, usuario_nombre, vigente) VALUES ('555', '00555', '', 'De antes', NOW(), 'admin', 'ADMINISTRACION', 1)");

    // ── 1) El guardia inicia sesión: entra directo a la caseta, sin «Preparando este equipo» ──
    let { ctx, p } = await equipo(b);
    await p.goto(ATC + 'login.html'); await p.waitForSelector('#f-login:not([hidden])');
    await p.fill('#usuario', 'punto1'); await p.fill('#password', 'prueba-local');
    await p.click('#b-login');
    await p.waitForURL(/accesos\.html$/, { timeout: 10000 });
    ok(!(await p.$('#ca-base')), 'al iniciar sesión entra directo a la caseta, sin «Preparando este equipo»');
    ok((await p.evaluate(() => JSON.parse(localStorage.getItem('ca_sesion') || '{}').base_local)) === false, 'la sesión dice que ATC no tiene la base local');
    await p.waitForFunction(() => { try { return !!JSON.parse(localStorage.getItem('ca_padron') || '{}').total; } catch (e) { return false; } }, null, { timeout: 10000 });
    ok(true, 'la caseta baja la base del personal al abrir, como siempre');

    // ── 2) Al leer: sin la fotografía de la persona, sin amarillo por la incidencia, sin veto, la salida en rojo ──
    let h = await leer(p, '00287', 'ent');
    ok(/ENTRADA REGISTRADA/.test(h.texto) && /RAMIRO ESTEBAN VILLARREAL DUARTE/.test(h.texto) && h.clase === 'hecho entrada', 'ENTRADA de 00287: verde, con el nombre de la base');
    ok(!h.perFoto && !h.pideFoto && !/fotografía/i.test(h.texto), 'no enseña ni pide la fotografía de la persona (aunque haya una en el servidor)');
    h = await leer(p, '00412', 'ent');
    ok(h.clase === 'hecho entrada' && !h.incCaja && !/INCIDENCIA/.test(h.texto), 'ENTRADA de 00412: su incidencia no pinta la pantalla de amarillo (como antes)');
    ok(/PERMISO DE CELULAR/.test(h.texto) && h.imgs.length > 0 && h.imgs.every(s => /descargar\.php/.test(s)), 'su permiso con sus fotos, pedidas al servidor (sin la base local)');
    h = await leer(p, '00412', 'sal');
    ok(/SALIDA REGISTRADA/.test(h.texto) && h.clase === 'hecho salida' && h.fondo === h.rojo, 'SALIDA: en rojo, como siempre (' + h.fondo + ')');
    h = await leer(p, '00555', 'ent');
    ok(/ENTRADA REGISTRADA/.test(h.texto) && !/ACCESO NEGADO/.test(h.texto) && h.clase === 'hecho entrada', 'ENTRADA de 00555: se registra (un veto que hubiera quedado en la base no hace nada)');
    ok(/OBSERVACIÓN/.test(h.texto) && /Cadena de oro/.test(h.texto), 'sus observaciones sí, como siempre (son de ATC)');
    await p.evaluate(() => { const x = document.getElementById('hecho'); if (x && !x.hidden) x.click(); });
    const ult = await p.evaluate(() => { const u = document.getElementById('ultima'); return u ? { foto: !!u.querySelector('.ult-foto, .per-foto'), tomar: !!u.querySelector('[data-foto-per]'), inc: !!u.querySelector('.inc-caja'), veto: !!u.querySelector('.veto-caja') } : null; });
    ok(!ult || (!ult.foto && !ult.tomar && !ult.inc && !ult.veto), '«Última credencial leída»: sin fotografía de la persona, sin «tómala», sin incidencias ni veto');
    // «Buscar persona»: sin la ficha (ni su foto ni el veto)
    await p.fill('#buscar-q', '287'); await p.click('#buscar-form button[type=submit]');
    await p.waitForSelector('#v-persona:not([hidden])', { timeout: 6000 });
    await p.waitForTimeout(1200);
    ok(await p.isHidden('#per-ficha'), '«Buscar persona»: sin la ficha de la persona (ni su fotografía ni el veto)');
    ok(await p.isHidden('#base-local-txt'), 'sin la línea «En este equipo…» (la base local es de CDU)');
    // La consulta de cada minuto no pide fotos, vetos ni incidencias, y en el equipo no se guardan fotos de la base local
    ok(p.pedidas.some(u => /ACCESOS_ALERTAS_16H/.test(u)) && p.pedidas.filter(u => /ACCESOS_ALERTAS_16H/.test(u)).every(u => !/fotos_v|vetos_v|incp_v/.test(u)),
       'la consulta de cada minuto no pide fotos, vetos ni incidencias');
    const fotosEquipo = await p.evaluate(() => new Promise(fin => {
      const r = indexedDB.open('ca_base');
      r.onsuccess = () => { try { const t = r.result.transaction('fotos').objectStore('fotos').count(); t.onsuccess = () => fin(t.result); t.onerror = () => fin(0); } catch (e) { fin(0); } };
      r.onerror = () => fin(0);
    }));
    ok(fotosEquipo === 0, 'no se bajan fotografías al equipo (' + fotosEquipo + ')');
    ok(!p.errores.length, 'sin errores en la caseta' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
    await p.screenshot({ path: __dirname + '/atc_como_antes.png' });
    await ctx.close();

    // ── 3) Administración en ATC: entra directo, sin la tarjeta de vetados ni «Vetar» ──
    ({ ctx, p } = await equipo(b));
    await p.goto(ATC + 'login.html'); await p.waitForSelector('#f-login:not([hidden])');
    await p.fill('#usuario', 'admin'); await p.fill('#password', 'prueba-local');
    await p.click('#b-login');
    await p.waitForURL(/index\.html$/, { timeout: 10000 });
    ok(!(await p.$('#ca-base')), 'Administración entra directo al menú, sin «Preparando este equipo»');
    await p.goto(ATC + 'accesos.html');
    await p.waitForSelector('#buscar-q', { timeout: 10000 });
    await p.waitForTimeout(1500);
    ok(await p.isHidden('#tarjeta-vetos'), 'sin la tarjeta «Personas vetadas»');
    await p.fill('#buscar-q', '555'); await p.click('#buscar-form button[type=submit]');
    await p.waitForSelector('#v-persona:not([hidden])', { timeout: 6000 });
    await p.waitForTimeout(1200);
    ok(await p.isHidden('#per-ficha') && !(await p.$('[data-per-vetar]')), '«Buscar persona»: sin «Vetar» ni la fotografía');
    ok(!p.errores.length, 'sin errores (Administración)' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
    await ctx.close();

    // ── 4) El servicio médico de ATC: directo a su pantalla ──
    ({ ctx, p } = await equipo(b));
    await p.goto(ATC + 'login.html'); await p.waitForSelector('#f-login:not([hidden])');
    await p.fill('#usuario', 'medico'); await p.fill('#password', 'prueba-local');
    await p.click('#b-login');
    await p.waitForURL(/medico\.html$/, { timeout: 10000 });
    ok(!(await p.$('#ca-base')), 'el servicio médico entra directo, sin «Preparando este equipo»');
    await ctx.close();
  } catch (err) {
    fallas++; console.log('FALLA ' + (err && err.stack || err));
  } finally {
    await b.close();
  }
  console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
