// Filtro por EMPRESA en la caseta de Administración (accesos.html): el administrador de la planta (y Administración AVBA)
// elige una empresa y la lista del turno (Todos, Entradas, Salidas) y «En planta» son sólo de su gente, con sus totales;
// «Todas las empresas» es la lista general. El guardia tiene la misma lista y los mismos filtros.
// Hora fija (hoy a las 12:00) en la pantalla y en el servidor. Base local de prueba; personas, IDs y empresas inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const B = 'http://localhost:8794/controlaccesos-cdu/';
const A = B + 'api/index.php';
const D = __dirname + '/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
const post = async (accion, tok, payload = {}) => (await fetch(A, {
  method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action: accion, payload })
})).json();
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const AHORA = `${hoy} 12:00:00`;
let n = 0;
const reg = (tipo, hora, codigo) => {
  n++;
  sql(`INSERT INTO accesos_registros (uid,tipo,fecha,capturado,recibido,lugar,usuario,usuario_nombre,turno_fecha,turno,nombre,codigo,origen)
       VALUES ('ep${n}','${tipo}','${hoy}','${hoy} ${hora}','${hoy} ${hora}','ACCESO','punto1','CASETA PUNTO 1','${hoy}','D','','${codigo}','tarjeta')`);
};

async function abrir(b, s, vista = { width: 1200, height: 900 }) {
  const ctx = await b.newContext({ timezoneId: 'America/Mexico_City', viewport: vista, acceptDownloads: true, ...(vista.width < 500 ? { isMobile: true, hasTouch: true } : {}) });
  await ctx.addInitScript(s => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_cdu_sesion', JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, s);
  await ctx.setExtraHTTPHeaders({ 'X-Prueba-Ahora': AHORA });
  const p = await ctx.newPage();
  await p.clock.setFixedTime(new Date(`${hoy}T12:00:00-06:00`));
  p.errores = []; p.on('pageerror', e => p.errores.push(e.message)); p.on('dialog', d => d.accept());
  await p.goto(B + 'accesos.html'); await p.waitForTimeout(2000);
  return { ctx, p };
}
const lista = p => p.$$eval('#lista li.reg', l => l.map(x => x.innerText.replace(/\s+/g, ' ').trim()));
const tot = async p => (await p.$$eval('#totales .tot b', l => l.map(x => +x.textContent.replace(/\D/g, '')))).slice(0, 2).join('/');
const elegir = async (p, v) => { await p.selectOption('#f-empresa', v); await p.waitForTimeout(1300); };
const boton = async (p, v) => { await p.click(`#filtro [data-v="${v}"]`); await p.waitForTimeout(v === 'planta' ? 1500 : 400); };

(async () => {
  // ── La base y los registros del turno de hoy ──
  const base = [['00287', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'Aceros del Norte S.A. de C.V.'], ['00412', 'ANA SOFIA RUIZ PAEZ', 'ACEROS DEL NORTE SA DE CV'],
                ['00230', 'LUCIA MENDEZ RIOS', 'Transportes Gómez'], ['00316', 'PEDRO VEGA CRUZ', '']];
  for (const [codigo, nombre, empresa] of base) await post('PADRON_GUARDAR', 'tok-admin', { codigo, nombre, empresa });
  reg('entrada', '06:00:00', '00287'); reg('salida', '11:00:00', '00287');
  reg('entrada', '06:05:00', '00412');                                     // Aceros, sigue dentro
  reg('entrada', '06:10:00', '00230'); reg('salida', '09:00:00', '00230'); // Transportes
  reg('entrada', '06:20:00', '00316');                                     // sin empresa, sigue dentro
  reg('entrada', '06:30:00', '00999'); reg('salida', '07:00:00', '00999'); // no está en la base
  const b = await chromium.launch();

  // ══ El administrador de la planta ══
  const P = await abrir(b, { token: 'tok-planta', rol: 'PLANTA', usuario: 'planta', nombre: 'ADMINISTRADOR DE PLANTA' });
  let p = P.p;
  const opciones = await p.$$eval('#f-empresa option', l => l.map(o => o.textContent));
  ok(await p.isVisible('#f-empresa') && opciones.join(' | ') === 'Todas las empresas | ACEROS DEL NORTE S.A. DE C.V. | TRANSPORTES GOMEZ | Sin empresa o no está en la base',
     'el selector de empresa con las de la base: ' + opciones.join(' | '));
  let l = await lista(p);
  ok(l.length === 8 && await tot(p) === '5/3' && l.some(x => /RAMIRO ESTEBAN VILLARREAL DUARTE · 00287 · ACEROS DEL NORTE/.test(x)),
     `«Todas las empresas»: la lista general (8 registros, 5 entradas y 3 salidas), con la empresa de cada quien → ${l.length} · ${await tot(p)} · ${l[l.length - 1]}`);
  await elegir(p, 'ACEROS DEL NORTE SA DE CV');
  l = await lista(p);
  ok(l.length === 3 && l.every(x => /00287|00412/.test(x)) && await tot(p) === '2/1', 'eligió Aceros: sólo su gente (3 registros, 2 entradas y 1 salida) → ' + await tot(p));
  ok(/Sólo de ACEROS DEL NORTE S\.A\. DE C\.V\. En total \(todas las cuentas y empresas\): 5 entradas y 3 salidas/.test(await p.textContent('#totales')) && await p.$eval('#campo-empresa', e => e.classList.contains('activo')),
     'los números dicen que son sólo de esa empresa, con los de todas para comparar → ' + (await p.textContent('#totales')).replace(/\s+/g, ' '));
  await p.screenshot({ path: D + 'emp_lista.png' });
  await boton(p, 'entrada');
  l = await lista(p);
  ok(l.length === 2 && l.every(x => /ENTRADA \d{3}/.test(x) && /00287|00412/.test(x)), 'y «Entradas»: sólo las entradas de Aceros → ' + l.join(' | '));
  await boton(p, 'salida');
  l = await lista(p);
  ok(l.length === 1 && /SALIDA \d{3}.*00287/.test(l[0]), 'y «Salidas»: sólo las salidas de Aceros → ' + l.join(' | '));
  await boton(p, 'planta');
  l = await p.$$eval('#lista li.planta', x => x.map(y => y.innerText.replace(/\s+/g, ' ').trim()));
  ok(l.length === 1 && /^00412 ANA SOFIA RUIZ PAEZ/.test(l[0]) && /persona de ACEROS DEL NORTE S\.A\. DE C\.V\. en planta ahora · de 2 de todas las empresas/.test(await p.textContent('#planta-txt')),
     'y «En planta»: sólo las personas de Aceros → ' + (await p.textContent('#planta-txt')).trim());
  await p.screenshot({ path: D + 'emp_planta.png' });
  await elegir(p, '-');
  l = await p.$$eval('#lista li.planta', x => x.map(y => y.innerText.replace(/\s+/g, ' ').trim()));
  ok(l.length === 1 && /^00316 PEDRO VEGA CRUZ/.test(l[0]), '«Sin empresa» en planta: 00316');
  await elegir(p, 'TRANSPORTES GOMEZ');
  ok(/No hay nadie de TRANSPORTES GOMEZ en planta/.test(await p.textContent('#lista')), 'Transportes en planta: «No hay nadie de TRANSPORTES GOMEZ en planta»');
  await elegir(p, '');
  l = await p.$$eval('#lista li.planta', x => x.map(y => y.innerText.replace(/\s+/g, ' ').trim()));
  ok(l.length === 2 && l.some(x => /ANA SOFIA RUIZ PAEZ.*ACEROS DEL NORTE S\.A\. DE C\.V\. · Entró/.test(x)) && !(await p.$eval('#campo-empresa', e => e.classList.contains('activo'))),
     '«Todas las empresas» en planta: los 2, cada uno con su empresa');
  await boton(p, 'todos');
  l = await lista(p);
  ok(l.length === 8 && await tot(p) === '5/3', 'y la lista general otra vez → ' + l.length + ' · ' + await tot(p));
  ok(!p.errores.length, 'sin errores de JavaScript (planta)' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
  await P.ctx.close();

  // ══ Administración AVBA, en el teléfono ══
  const Ad = await abrir(b, { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' }, { width: 390, height: 844 });
  p = Ad.p;
  await elegir(p, 'TRANSPORTES GOMEZ');
  l = await lista(p);
  ok(l.length === 2 && l.every(x => /00230/.test(x)) && await tot(p) === '1/1', 'Administración también filtra (Transportes: 1 entrada y 1 salida)');
  const ancho = await p.evaluate(() => document.documentElement.scrollWidth);
  ok(ancho <= 390, 'en el teléfono no se sale de lado (' + ancho + ' px)');
  ok(!p.errores.length, 'sin errores de JavaScript (Administración)' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
  await Ad.ctx.close();

  // ══ El guardia: la misma lista y los mismos filtros (se arma en su teléfono, con su copia) ══
  const G = await abrir(b, { token: 'tok-punto1', rol: 'ACCESOS', usuario: 'punto1', nombre: 'CASETA PUNTO 1' }, { width: 390, height: 844 });
  ok(await G.p.isVisible('#campo-empresa') && await G.p.isVisible('#campo-cuenta'), 'el guardia también tiene los filtros «Registró» y «Empresa»');
  await G.p.selectOption('#f-empresa', { label: 'ACEROS DEL NORTE S.A. DE C.V.' }); await G.p.waitForTimeout(400);
  const lg = await lista(G.p);
  ok(lg.length === 3 && lg.every(x => /00287|00412/.test(x)) && await tot(G.p) === '2/1', 'y con Aceros ve lo mismo que Administración: 3 registros, 2 entradas y 1 salida → ' + await tot(G.p));
  ok(!G.p.errores.length, 'sin errores de JavaScript (guardia)' + (G.p.errores.length ? ': ' + G.p.errores.join(' | ') : ''));
  await G.ctx.close();

  await b.close();
  sql('DELETE FROM accesos_registros');
  console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
