// Lectura validada en las pantallas (lector de la app simulado) contra la API real local: el nombre que lee la cámara
// sólo valida el ID; lo que se registra y se ve es el nombre de la base. Avisos de base vacía. Personas inventadas.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const B = 'http://localhost:8794/';
const API = B + 'api/index.php';
const D = __dirname + '/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const post = async (accion, tok, payload = {}) => (await fetch(API, {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
  body: JSON.stringify({ action: accion, payload })
})).json();
const ses = u => ({ token: 'tok-' + u, rol: u === 'admin' ? 'ADMIN' : u === 'planta' ? 'PLANTA' : 'ACCESOS', usuario: u, nombre: u.toUpperCase() });
const ANA = 'ANA SOFIA RUIZ PAEZ', LAURA = 'LAURA PATRICIA GOMEZ NAVA', RAMIRO = 'RAMIRO ESTEBAN VILLARREAL DUARTE', MARIO = 'MARIO ALBERTO SOLIS CANTU';

async function equipo(b, sesion, conLector, pagina = 'accesos.html', movil = true) {
  const ctx = await b.newContext(movil
    ? { timezoneId: 'America/Mexico_City', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
    : { timezoneId: 'America/Mexico_City', viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript(([s, conLector]) => {
    if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); }
    window.__lecturas = []; window.__opciones = [];
    if (conLector) window.Capacitor = { isNativePlatform: () => true, Plugins: { LectorTarjeta: {
      leer: (o) => { window.__opciones.push(o); return new Promise(r => setTimeout(() => r(window.__lecturas.shift() || { cancelado: true }), 150)); },
      abrir: () => Promise.resolve({})
    } } };
  }, [sesion, conLector]);
  const p = await ctx.newPage();
  p.errores = []; p.on('pageerror', e => p.errores.push(e.message)); p.on('dialog', d => d.accept());
  await p.clock.setFixedTime(new Date(new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' }) + 'T10:00:00-06:00'));
  await p.goto(B + pagina); await p.waitForTimeout(1800);
  return { ctx, p };
}
const leer = async (p, lectura, boton = '.cap.ent') => {
  await p.evaluate(l => window.__lecturas.push(l), lectura);
  await p.click(boton); await p.waitForTimeout(700);
  return p.$eval('#hecho', e => ({ vis: !e.hidden, txt: e.innerText.replace(/\s+/g, ' ') }));
};
const registro = cod => { const r = sql(`SELECT CONCAT_WS('|', a.codigo, a.nombre, COALESCE(l.resultado, ''), COALESCE(l.codigo_leido, ''), COALESCE(l.nombre_leido, ''))
  FROM accesos_registros a LEFT JOIN accesos_lecturas l ON l.clase = 'R' AND l.uid = a.uid WHERE a.codigo = '${cod}' ORDER BY a.id DESC LIMIT 1`); return r ? r.split('|') : null; };

(async () => {
  const b = await chromium.launch();

  // ── 1) Con la base vacía se avisa en grande: en el menú y en el control de accesos ──
  let M = await equipo(b, ses('admin'), false, 'index.html', false);
  ok(await M.p.isVisible('#aviso-base') && /La base del personal está vacía/.test(await M.p.textContent('#aviso-base')), 'menú de Administración: avisa que la base del personal está vacía');
  await M.p.screenshot({ path: D + 'lec_menu_vacia.png' });
  await M.ctx.close();
  let A = await equipo(b, ses('admin'), false, 'accesos.html', false);
  ok(await A.p.isVisible('#banda-base') && /La base del personal está vacía/.test(await A.p.textContent('#banda-base')) && await A.p.$('#banda-base a[href="personal.html"]') !== null,
     'control de accesos (Administración): el mismo aviso, con el enlace a Personal y permisos');
  await A.ctx.close();
  let G = await equipo(b, ses('punto1'), true);
  ok(await G.p.isVisible('#banda-base') && /no tiene la base del personal/.test(await G.p.textContent('#banda-base')), 'caseta: avisa que el equipo no tiene la base (se guarda el ID, sin nombre)');
  // Sin base, lo leído nunca se guarda como nombre: el registro queda con su ID y lo leído va aparte
  let h = await leer(G.p, { codigo: '00412', nombre: 'Ana Sofía Ruiz Páez', ms: 800 });
  ok(h.vis && /ENTRADA REGISTRADA ANA SOFÍA RUIZ PÁEZ leído por la cámara ID 00412/.test(h.txt), 'sin base: la confirmación dice que el nombre es sólo lo leído: ' + h.txt);
  await G.p.waitForTimeout(3000);
  let f = registro('00412');
  ok(f && f[1] === '' && f[2] === 'FUERA' && f[4] === 'Ana Sofía Ruiz Páez', 'sin base: el registro queda sin nombre; lo leído, aparte (' + (f || []).join(' · ') + ')');
  await G.ctx.close();

  // ── 2) Se carga la base (personas con el ID a un dígito: 00412 y 00422; 00287 y 00297) ──
  for (const [codigo, nombre, empresa] of [['00412', ANA, 'Servicios Industriales'], ['00422', LAURA, 'Montajes del Golfo'], ['00287', RAMIRO, 'Montajes del Golfo'], ['00297', MARIO, 'Andamios del Norte']]) {
    await post('PADRON_GUARDAR', 'tok-admin', { codigo, nombre, empresa });
  }
  M = await equipo(b, ses('admin'), false, 'index.html', false);
  ok(await M.p.isHidden('#aviso-base') && /4 personas en la base/.test(await M.p.textContent('#m-personal')), 'con la base cargada el aviso se quita y el menú dice cuántas personas tiene');
  await M.ctx.close();

  const K = await equipo(b, ses('punto1'), true);
  ok(await K.p.isHidden('#banda-base'), 'caseta: con la base, sin aviso');
  // a) El nombre leído confirma el ID: nombre de la base, sin avisos
  h = await leer(K.p, { codigo: '00287', nombre: 'NONBRE RAMRO ESTEBAN VILARREAL DUARTE', ms: 800 });
  ok(h.vis && /ENTRADA REGISTRADA RAMIRO ESTEBAN VILLARREAL DUARTE ID 00287/.test(h.txt) && !/leído por la cámara|La cámara leyó|⚠/.test(h.txt), 'nombre leído = el de ese ID: sale el nombre de la base, sin avisos: ' + h.txt);
  await K.p.waitForTimeout(2500);
  // b) La cámara leyó el ID de la vecina (un dígito), pero el nombre es el de Ana: se registra a Ana y se le dice al guardia
  h = await leer(K.p, { codigo: '00422', nombre: 'ANA SOFIA RUIZ PAEZ', ms: 800 }, '.cap.sal');
  ok(h.vis && /SALIDA REGISTRADA ANA SOFIA RUIZ PAEZ ID 00412/.test(h.txt) && /La cámara leyó 00422: con la base, es el 00412/.test(h.txt), 'ID de otra persona con el nombre de Ana: se registra a Ana y se avisa: ' + h.txt);
  ok(/Entró a las 10:00/.test(h.txt) && !/Sin entrada/.test(h.txt), '…y dice lo de SU entrada (la de Ana), no la de la vecina (que no tiene): ' + h.txt);
  await K.p.screenshot({ path: D + 'lec_corregido.png' });
  await K.p.waitForTimeout(3500);
  f = sql(`SELECT CONCAT_WS('|', a.codigo, a.nombre, a.tipo, l.resultado, l.motivo, l.codigo_leido, a.nota) FROM accesos_registros a JOIN accesos_lecturas l ON l.uid = a.uid WHERE a.tipo = 'salida' ORDER BY a.id DESC LIMIT 1`).split('|');
  ok(f[0] === '00412' && f[1] === ANA && f[3] === 'CORREGIDO' && f[5] === '00422' && /La cámara leyó el ID 00422/.test(f[6]), 'en el servidor: la salida es de Ana (00412) y queda anotado qué leyó la cámara (' + f.join(' · ') + ')');
  ok(sql("SELECT COUNT(*) FROM accesos_registros WHERE codigo = '00422'") === '0', '…la vecina (00422) no quedó con un registro que no es suyo');
  ok(f[4] === 'vecino', '…por número y nombre (' + f[4] + ')');
  const ultima = (await K.p.textContent('#ultima')).replace(/\s+/g, ' ');
  ok(/00412/.test(ultima) && /ANA SOFIA RUIZ PAEZ/.test(ultima) && /La cámara leyó 00422/.test(ultima), '«Última credencial leída»: la persona correcta y el aviso: ' + ultima.slice(0, 120));
  // La MISMA credencial sigue frente a la cámara y el lector la vuelve a entregar (mal leída igual): sigue siendo Ana,
  // no la vecina (aunque el nombre ya no cuente por ser el de quien acaba de pasar)
  h = await leer(K.p, { codigo: '00422', nombre: 'Ana Sofia Ruiz Paez', ms: 800 });
  ok(h.vis && /ENTRADA REGISTRADA ANA SOFIA RUIZ PAEZ ID 00412/.test(h.txt) && /La cámara leyó 00422/.test(h.txt), 'la misma credencial leída otra vez enseguida: sigue siendo Ana, no la vecina: ' + h.txt);
  await K.p.waitForTimeout(3000);
  ok(sql("SELECT COUNT(*) FROM accesos_registros WHERE codigo = '00422'") === '0', '…y la vecina sigue sin registros que no son suyos');
  // El lector puede entregar el nombre de la credencial ANTERIOR: Ramiro pasó hace un momento (leído bien) y ahora llega
  // su vecino (00297) con ese nombre, que no se leyó en la misma imagen que el ID: no es evidencia y no cambia nada
  h = await leer(K.p, { codigo: '00297', nombre: 'Ramiro Esteban Villarreal Duarte', ms: 800 });
  ok(h.vis && /ENTRADA REGISTRADA MARIO ALBERTO SOLIS CANTU ID 00297/.test(h.txt) && !/La cámara leyó|⚠ El nombre/.test(h.txt), 'el nombre de quien acaba de pasar no cambia el ID de la siguiente persona: ' + h.txt);
  await K.p.waitForTimeout(3000);
  f = registro('00297');
  ok(f && f[1] === MARIO && f[2] === 'SOLO_ID' && f[4] === '', 'en el servidor: el vecino con su ID y su nombre de la base; ese nombre ni viaja (' + (f || []).join(' · ') + ')');
  // …pero si el nombre se leyó en la MISMA imagen que el ID, sí es de esa credencial
  h = await leer(K.p, { codigo: '00297', nombre: 'Ramiro Esteban Villarreal Duarte', texto: 'CREDENCIAL DE ACCESO\nID: 00297\nNOMBRE: RAMIRO ESTEBAN\nVILLARREAL DUARTE\nEMPRESA: MONTAJES', ms: 800 }, '.cap.sal');
  ok(h.vis && /SALIDA REGISTRADA RAMIRO ESTEBAN VILLARREAL DUARTE ID 00287/.test(h.txt) && /La cámara leyó 00297/.test(h.txt), 'con el nombre en la misma imagen que el ID: es de esa credencial y se corrige: ' + h.txt);
  await K.p.waitForTimeout(3000);
  // c) ID que no está en la base: sin nombre guardado; lo leído (limpio) se muestra como «leído por la cámara»
  h = await leer(K.p, { codigo: '07002', nombre: 'NOMIBRE LUCIA FERNANDEZ SOTO', ms: 800 });
  ok(h.vis && /LUCIA FERNANDEZ SOTO leído por la cámara ID 07002/.test(h.txt) && /no está en la base/.test(h.txt) && !/NOMIBRE/.test(h.txt), 'ID fuera de la base: lo leído, limpio y marcado, y el aviso: ' + h.txt);
  await K.p.waitForTimeout(3500);
  f = registro('07002');
  ok(f && f[1] === '' && f[2] === 'FUERA', 'en el servidor: sin nombre (' + (f || []).join(' · ') + ')');
  h = await leer(K.p, { codigo: '07001', nombre: 'ALER GIAS NEGADAS', ms: 800 });
  ok(h.vis && /Nombre no leído ID 07001/.test(h.txt) && !/ALER|NEGADAS/.test(h.txt), 'lo que no es un nombre («ALER GIAS NEGADAS») no se muestra: ' + h.txt);
  await K.p.waitForTimeout(3500);
  const lista = await K.p.$$eval('#lista li.reg', l => l.map(x => x.innerText.replace(/\s+/g, ' ')));
  ok(lista.some(t => /LUCIA FERNANDEZ SOTO \(leído por la cámara\) · 07002/.test(t)) && lista.some(t => /No está en la base · 07001/.test(t)), 'lista del guardia: lo leído marcado como tal, o «No está en la base»');
  ok(lista.some(t => /ANA SOFIA RUIZ PAEZ · 00412/.test(t) && /La cámara leyó el ID 00422/i.test(t)) && !lista.some(t => /NONBRE|NOMIBRE|ALER GIAS/.test(t)), '…la corrección con su nota, y ningún resto de la credencial');
  await K.p.screenshot({ path: D + 'lec_lista.png', fullPage: true });
  ok(!K.p.errores.length, 'sin errores de JavaScript (caseta)' + (K.p.errores.length ? ': ' + K.p.errores.join(' | ') : ''));
  await K.ctx.close();

  // ── 3) Administración: la lista del turno y la lista de IDs que no están en la base ──
  A = await equipo(b, ses('admin'), false, 'accesos.html', false);
  ok(await A.p.isHidden('#banda-base'), 'control de accesos: con la base, sin aviso');
  const turno = (await A.p.$$eval('#lista li.reg', l => l.map(x => x.innerText.replace(/\s+/g, ' ')))).join(' ¦ ');
  ok(/LUCIA FERNANDEZ SOTO \(leído por la cámara\)/.test(turno) && /RAMIRO ESTEBAN VILLARREAL DUARTE · 00287/.test(turno) && !/NONBRE|NOMIBRE|ALER GIAS/.test(turno), 'lista del turno (Administración): nombres de la base y lo leído marcado');
  ok(!A.p.errores.length, 'sin errores de JavaScript (Administración)' + (A.p.errores.length ? ': ' + A.p.errores.join(' | ') : ''));
  await A.ctx.close();
  const P = await equipo(b, ses('admin'), false, 'personal.html', false);
  const faltan = (await P.p.textContent('#faltan')).replace(/\s+/g, ' ');
  ok(/07002/.test(faltan) && /LUCIA FERNANDEZ SOTO \(leído por la cámara\)/.test(faltan) && /Sin nombre leído/.test(faltan) && !/00422|NOMIBRE|ALER GIAS/.test(faltan), 'Personal y permisos: los IDs que no están en la base, con lo leído ya limpio y marcado');
  await P.p.screenshot({ path: D + 'lec_personal.png', fullPage: true });
  ok(!P.p.errores.length, 'sin errores de JavaScript (Personal)' + (P.p.errores.length ? ': ' + P.p.errores.join(' | ') : ''));

  await b.close();
  console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
