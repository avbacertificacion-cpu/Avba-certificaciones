// Pantalla real de control de accesos (accesos.html) con el lector de la app simulado
// y la API simulada (no toca ninguna base de datos).
const { chromium } = require('playwright');
const B = 'http://localhost:8794/';
const D = __dirname + '/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };

function api(estado) {
  return async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    let accion = url.searchParams.get('action');
    let cuerpo = req.postData() || '';
    if (!accion && cuerpo) {
      const m = /name="action"\r\n\r\n([^\r]+)/.exec(cuerpo); if (m) accion = m[1];
      try { const j = JSON.parse(cuerpo); accion = j.action; estado.ultimoJson = j; } catch (e) {}
    }
    estado.acciones.push(accion);
    const json = (o) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
    if (accion === 'ACCESO_REGISTRAR') {
      const campo = (n) => { const m = new RegExp('name="' + n + '"\\r\\n\\r\\n([^\\r]*)').exec(cuerpo); return m ? m[1] : null; };
      const uid = campo('uid');
      (estado.cuerpos = estado.cuerpos || []).push(cuerpo);
      estado.registrados.push({ uid, tipo: campo('tipo'), codigo: campo('codigo'), persona: campo('persona'), nombre_leido: campo('nombre_leido'), origen: campo('origen'), lugar: campo('lugar'), nota: campo('nota'), conFoto: /name="foto"/.test(cuerpo) });
      estado.ids[uid] = 100 + estado.registrados.length;
      return json({ status: 'success', id: estado.ids[uid] });
    }
    if (accion === 'ACCESOS_EXISTEN') {
      const uids = (estado.ultimoJson && estado.ultimoJson.payload && estado.ultimoJson.payload.uids) || [];
      const ex = {}; uids.forEach(u => { if (estado.ids[u]) ex[u] = estado.ids[u]; });
      return json({ status: 'success', existen: ex });
    }
    if (accion === 'ACCESOS_TARJETA_REGLAS' && estado.reglas) return json({ status: 'success', reglas: estado.reglas });
    if (accion === 'LISTAR_ACCESOS_LUGARES') return json({ status: 'success', lugares: ['PUNTO DE CONTROL 1', 'PUNTO DE CONTROL 2', 'PUNTO DE CONTROL 3', 'PUNTO DE CONTROL 4'] });
    if (accion === 'ACCESOS_MI_PUNTO') return json({ status: 'success', punto: 'PUNTO DE CONTROL 1', nombre_punto: 'Punto de control 1' });
    if (accion === 'ACCESOS_PUNTOS') return json({ status: 'success', puntos: [], cuentas: [], puede_editar: true });
    if (accion === 'LISTAR_ACCESOS') {
      const t = url.searchParams.get('turnos').split(',')[0];
      return json({ status: 'success', turnos: [t], mas: false, lugares: [], totales: { [t]: { entrada: 2, salida: 1 } }, registros: [
        { id: 7, uid: 'srv-1', tipo: 'salida', num: 1, turno: t, capturado: t.slice(0, 10) + ' 14:02:00', hora: '14:02:00', lugar: 'QUANTUM ENERGY CASETA 1', nota: '', usuario: 'caseta1', nombre: 'CASETA 1', persona: 'LUIS FLORES DIAZ', codigo: '7788', origen: 'tarjeta', con_foto: false, puede_borrar: true },
        { id: 6, uid: 'srv-2', tipo: 'entrada', num: 2, turno: t, capturado: t.slice(0, 10) + ' 07:00:00', hora: '07:00:00', lugar: 'QUANTUM ENERGY CASETA 1', nota: '', usuario: 'caseta1', nombre: 'CASETA 1', persona: '', codigo: '55120', origen: 'manual', con_foto: false, puede_borrar: true },
        { id: 5, uid: 'srv-3', tipo: 'entrada', num: 1, turno: t, capturado: t.slice(0, 10) + ' 06:05:00', hora: '06:05:00', lugar: 'QUANTUM ENERGY CASETA 1', nota: '', usuario: 'caseta1', nombre: 'CASETA 1', persona: '', codigo: '', origen: 'foto', con_foto: true, puede_borrar: true }
      ] });
    }
    // La copia de los registros (la lista del turno en curso se arma en el teléfono con ella): los mismos 3 registros
    if (accion === 'ACCESOS_COPIA') {
      const s = new Date().toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' }), f = s.slice(0, 10), m = +s.slice(11, 13) * 60 + +s.slice(14, 16);
      const t = m >= 330 && m < 1050 ? f + '-D' : m >= 1050 ? f + '-N' : new Date(new Date(f + 'T12:00:00Z').getTime() - 86400e3).toISOString().slice(0, 10) + '-N';
      const d = t.slice(0, 10), L = 'QUANTUM ENERGY CASETA 1';
      const filas = [
        [5, 'srv-3', 'E', d + ' 06:05:00', '', 'caseta1', t, L, '', '', null, '', d + ' 06:05:00', 1, 'foto', 0],
        [6, 'srv-2', 'E', d + ' 07:00:00', '55120', 'caseta1', t, L, '', '', null, '', d + ' 07:00:00', 0, 'manual', 0],
        [7, 'srv-1', 'S', d + ' 14:02:00', '7788', 'caseta1', t, L, '', 'LUIS FLORES DIAZ', null, '', d + ' 14:02:00', 0, 'tarjeta', 0],
      ];
      return json({ status: 'success', desde_cap: url.searchParams.get('desde_cap'), desde_id: +url.searchParams.get('desde_id') || 0, tope: 7, n: 3, suma: 18,
                    mas: false, base: 'b1', filas, cuentas: { caseta1: 'CASETA 1' }, inc_v: 'i1', obs_v: 'o1', incidencias: [], observaciones: [] });
    }
    if (accion === 'ACCESOS_PDF_DATOS') {
      estado.pdfPedido = estado.ultimoJson && estado.ultimoJson.payload;
      return json({ status: 'success', archivo: 'ACCESOS_2026-11-26-D_TODOS_datos_1.pdf', url: 'descargar.php?tipo=accesos_pdf&f=ACCESOS_2026-11-26-D_TODOS_datos_1.pdf', personas: 4, entradas: 4, salidas: 3, sin_salida: 2, sin_entrada: 1, sin_codigo: 1, renglones: 5, paginas: 1, bytes: 30000 });
    }
    return json({ status: 'success' });
  };
}

async function pantalla(b, rol, conLector, reglas, camaraNavegador) {
  const estado = { acciones: [], registrados: [], ids: {}, abiertos: [], reglas };
  const ctx = await b.newContext({ timezoneId: 'America/Mexico_City', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await ctx.addInitScript(([rol, conLector]) => {
    localStorage.setItem('ca_sesion', JSON.stringify({ token: 'prueba', rol, usuario: rol === 'ACCESOS' ? 'caseta1' : 'admin', nombre: rol === 'ACCESOS' ? 'Caseta 1' : 'Administración' }));
    localStorage.setItem('ca_accesos_lugar', JSON.stringify('QUANTUM ENERGY CASETA 1'));
    if (conLector) {
      window.__lecturas = []; window.__abiertos = []; window.__opciones = [];
      window.Capacitor = { isNativePlatform: () => true, Plugins: { LectorTarjeta: {
        leer: (o) => { window.__opciones.push(o); return new Promise(r => setTimeout(() => r(window.__lecturas.shift() || { cancelado: true }), 250)); },
        abrir: (o) => { window.__abiertos.push(o.url); return Promise.resolve({}); }
      } } };
    } else {
      // Cámara del navegador simulada: anota con qué cámara se pidió (frontal = 'user')
      window.__pedidas = [];
      const md = navigator.mediaDevices || {};
      md.getUserMedia = (c) => {
        window.__pedidas.push(c.video && c.video.facingMode && c.video.facingMode.ideal);
        const cv = document.createElement('canvas'); cv.width = 640; cv.height = 480;
        cv.getContext('2d').fillRect(0, 0, 10, 10);
        return Promise.resolve(cv.captureStream(5));
      };
      md.enumerateDevices = () => Promise.resolve([{ kind: 'videoinput', deviceId: 'a' }, { kind: 'videoinput', deviceId: 'b' }]);
      if (!navigator.mediaDevices) Object.defineProperty(navigator, 'mediaDevices', { value: md });
    }
  }, [rol, conLector]);
  const p = await ctx.newPage();
  p.on('pageerror', e => (estado.errores = estado.errores || []).push(e.message));
  await p.route('**/api/index.php**', api(estado));
  await p.route('**/demo/sala.php?tarjeta=1', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, reglas: { longitud: 0, noNombre: ['QUANTUM', 'ENERGY'] } }) }));
  await p.route('**/descargar.php**', r => r.fulfill({ status: 200, contentType: 'image/png', body: Buffer.alloc(0) }));
  await p.goto(B + 'accesos.html'); await p.waitForTimeout(900);
  return { ctx, p, estado };
}

(async () => {
  const b = await chromium.launch();
  // ── 1) Cuenta de caseta en la app (con lector) ──
  let { ctx, p, estado } = await pantalla(b, 'ACCESOS', true);
  ok((await p.inputValue('#lugar')) === 'PUNTO DE CONTROL 1', 'la caseta queda en su punto: ' + await p.inputValue('#lugar'));
  ok((await p.textContent('#lbl-ent')) === 'Leer tarjeta', 'botón ENTRADA dice «Leer tarjeta»');
  ok(await p.isHidden('#cam-apagada'), 'sin la cámara continua de la página (la hace el lector)');
  ok(await p.isHidden('#tarjeta-pdf'), 'la cuenta de caseta no ve el PDF');
  await p.evaluate(() => window.__lecturas.push({ codigo: '004512', nombre: 'Juan Pérez López', ms: 820 }));
  await p.click('.cap.ent'); await p.waitForTimeout(500);
  const hecho = await p.$eval('#hecho', e => ({ visible: !e.hidden, txt: e.innerText.replace(/\s+/g, ' '), cls: e.className }));
  ok(hecho.visible && /ENTRADA REGISTRADA JUAN PÉREZ LÓPEZ leído por la cámara ID 004512/.test(hecho.txt) && /entrada/.test(hecho.cls), 'confirmación grande: ' + hecho.txt);
  await p.screenshot({ path: D + 'acc_hecho.png' });
  await p.waitForTimeout(2500);
  const r1 = estado.registrados[0];
  ok(r1 && r1.tipo === 'entrada' && r1.codigo === '004512' && r1.persona === '' && r1.nombre_leido === 'Juan Pérez López' && r1.origen === 'tarjeta' && !r1.conFoto,
     'se envió sin foto, y lo que leyó la cámara como nombre va aparte (sólo evidencia): ' + JSON.stringify(r1));
  ok(/name="dispositivo"\r\n\r\neq-/.test(estado.cuerpos[0] || ''), 'el registro lleva el identificador del equipo');
  const op = await p.evaluate(() => window.__opciones[0]);
  ok(op && op.orientacion === 'vertical' && /credencial/.test(op.subtitulo || ''), 'la cámara recibe la credencial de pie (orientacion: ' + (op && op.orientacion) + ')');
  { const rs = (await (await fetch('http://localhost:8794/demo/sala.php?tarjeta=1')).json()).reglas || {};
    ok(rs.orientacion === 'vertical' && rs.noNombre.includes('SOLUCIONES') && rs.noNombre.includes('AYUDANTE') && rs.noNombre.includes('THE'), 'el servidor entrega las reglas de la credencial (vertical; empresa, oficios y logotipos no son nombre)'); }
  ok(op && /ENTRADA · PUNTO DE CONTROL 1/.test(op.titulo) && op.simular === false && op.minDigitos === 5 && op.digitosId === 5, 'opciones del lector (ID de 5 dígitos): ' + op.titulo);
  ok(op && op.camara === 'frontal', 'el lector se abre con la cámara frontal (camara: ' + (op && op.camara) + ')');
  ok(op && op.zoomFijo === 1.8, 'y con el zoom para una cámara de foco fijo (zoomFijo: ' + (op && op.zoomFijo) + ')');
  ok(op && Array.isArray(op.ids) && Array.isArray(op.nombres) && op.nombres.length === 0,
     'a una app que no dice su versión (anterior a la 129) no se le mandan los nombres de la base: con la base completa se trababa al abrir la cámara');
  // Un ID escrito a mano con más de 5 números no se acepta (el de la credencial tiene 5, los del recuadro azul): avisa y no registra
  await p.evaluate(() => window.__lecturas.push({ codigo: '0045121', nombre: '', manual: true, ms: 5000, leido: '0045121' }));
  await p.click('.cap.sal'); await p.waitForTimeout(500);
  ok(/tiene 5 números \(los del recuadro azul\): revisa el «0045121»/.test(await p.textContent('#toast')) && estado.registrados.length === 1 && await p.isHidden('#hecho'),
     'un ID escrito con 6 números no se registra: ' + await p.textContent('#toast'));
  // Salida con código escrito a mano (5 números): va con lo que leía la cámara en el recuadro
  await p.evaluate(() => window.__lecturas.push({ codigo: '04512', nombre: '', manual: true, ms: 5000, leido: '0045121 · 00 4512' }));
  await p.click('.cap.sal'); await p.waitForTimeout(400);
  const hecho2 = await p.$eval('#hecho', e => e.innerText.replace(/\s+/g, ' '));
  ok(/SALIDA REGISTRADA Nombre no leído ID 04512/.test(hecho2), 'salida con código a mano: ' + hecho2);
  await p.waitForTimeout(2600);
  const r2 = estado.registrados[1];
  ok(r2 && r2.tipo === 'salida' && r2.origen === 'manual', 'salida enviada como «manual»');
  ok(r2 && /ID ESCRITO A MANO · LA CÁMARA LEÍA «0045121 · 00 4512»/i.test(r2.nota || ''), 'el registro dice qué veía la cámara: ' + (r2 && r2.nota));
  // Cancelar el lector no registra nada
  await p.evaluate(() => window.__lecturas.push({ cancelado: true }));
  await p.click('.cap.ent'); await p.waitForTimeout(800);
  ok(estado.registrados.length === 2 && await p.isHidden('#hecho'), 'cancelar el lector no registra');
  // Lista: tarjetas con nombre y código, foto donde la hay
  const lista = await p.$$eval('#lista li.reg', l => l.map(x => ({ t: x.innerText.replace(/\s+/g, ' '), tarj: !!x.querySelector('.tarj'), img: !!x.querySelector('img') })));
  ok(lista.some(x => x.tarj && /LUIS FLORES DIAZ · 7788/.test(x.t)), 'lista: tarjeta con nombre y código');
  ok(lista.some(x => x.tarj && /Nombre no leído · 55120/.test(x.t)), 'lista: código sin nombre');
  ok(lista.some(x => !x.tarj && (x.img || /Foto sin señal/.test(x.t))), 'lista: el registro con foto sigue con su foto (no como tarjeta)');
  ok(lista.some(x => /JUAN PÉREZ LÓPEZ \(leído por la cámara\) · 004512/.test(x.t)), 'lista: lo recién registrado, con lo leído marcado como tal (' + lista.length + ' renglones)');
  await p.screenshot({ path: D + 'acc_lista.png', fullPage: true });
  ok(!estado.errores, 'sin errores de JavaScript' + (estado.errores ? ': ' + estado.errores.join(' | ') : ''));
  await ctx.close();

  // ── 1b) La regla «camara» del servidor decide con cuál empieza el lector (y «zoomFijo», el zoom de una cámara de foco fijo) ──
  ({ ctx, p, estado } = await pantalla(b, 'ACCESOS', true, { camara: 'trasera', zoomFijo: 2.2 }));
  await p.evaluate(() => window.__lecturas.push({ cancelado: true }));
  await p.click('.cap.ent'); await p.waitForTimeout(600);
  ok((await p.evaluate(() => window.__opciones[0] && window.__opciones[0].camara)) === 'trasera', 'con la regla del servidor en «trasera», el lector abre la trasera');
  ok((await p.evaluate(() => window.__opciones[0] && window.__opciones[0].zoomFijo)) === 2.2, 'la regla «zoomFijo» del servidor llega al lector');
  await p.evaluate(() => window.__lecturas.push({ cancelado: true }));
  await p.click('.cap.tmpe'); await p.waitForTimeout(600);
  ok((await p.evaluate(() => window.__opciones[1] && [window.__opciones[1].zoomFijo, window.__opciones[1].camara].join('|'))) === '2.2|trasera',
     'también al lector de la credencial temporal (INGRESO TEMPORAL)');
  await ctx.close();

  // ── 2) Administración en la app: PDF de datos ──
  ({ ctx, p, estado } = await pantalla(b, 'ADMIN', true));
  ok(await p.isVisible('#btn-pdf-datos'), 'administración ve «Descargar PDF de entradas y salidas»');
  await p.click('#btn-pdf-datos'); await p.waitForTimeout(800);
  const res = await p.$eval('#pdf-datos-res', e => e.innerText.replace(/\s+/g, ' '));
  ok(/4 personas · 4 entradas · 3 salidas/.test(res) && /2 sin salida/.test(res), 'resultado: ' + res);
  ok(estado.pdfPedido && /^\d{4}-\d{2}-\d{2}-[DN]$/.test(estado.pdfPedido.turno), 'pide el turno elegido: ' + JSON.stringify(estado.pdfPedido));
  await p.click('#pdf-datos-res a'); await p.waitForTimeout(400);
  const abiertos = await p.evaluate(() => window.__abiertos);
  ok(abiertos.length === 1 && /descargar\.php\?tipo=accesos_pdf&f=ACCESOS_.*_datos_1\.pdf&token=prueba/.test(abiertos[0]), 'en la app el PDF se abre fuera: ' + abiertos[0]);
  await p.screenshot({ path: D + 'acc_pdf.png', fullPage: true });
  ok(!estado.errores, 'sin errores de JavaScript (admin)' + (estado.errores ? ': ' + estado.errores.join(' | ') : ''));
  await ctx.close();

  // ── 3) En el navegador (sin lector): todo como antes ──
  ({ ctx, p, estado } = await pantalla(b, 'ACCESOS', false));
  ok((await p.textContent('#lbl-ent')) === 'Foto y escribir su ID', 'navegador (sin la app): ENTRADA toma la foto (se queda en el equipo) y pide el ID');
  ok(await p.isVisible('#cam-apagada'), 'navegador: la cámara continua sigue disponible');
  // Cámara continua del navegador: empieza con la frontal y «Cambiar cámara» pasa a la trasera (y se recuerda)
  await p.click('#btn-cam'); await p.waitForTimeout(500);
  ok((await p.evaluate(() => window.__pedidas.join(','))) === 'user' && await p.isVisible('#cam-encendida'), 'navegador: la cámara continua abre la frontal');
  ok(await p.isVisible('#btn-voltear'), 'navegador: botón «Cambiar cámara» (hay dos cámaras)');
  await p.click('#btn-voltear'); await p.waitForTimeout(500);
  ok((await p.evaluate(() => window.__pedidas.join(','))) === 'user,environment' && (await p.evaluate(() => localStorage.getItem('ca_accesos_camara'))) === '"trasera"', 'navegador: «Cambiar cámara» abre la trasera y este equipo la recuerda');
  await p.reload(); await p.waitForTimeout(900);
  await p.click('#btn-cam'); await p.waitForTimeout(500);
  ok((await p.evaluate(() => window.__pedidas.join(','))) === 'environment', 'navegador: al volver a entrar sigue con la trasera');
  // Sin la app: se toma la foto (se queda en este equipo) y la ventana pide el ID; sin ID no hay registro
  await p.click('.cap.ent'); await p.waitForTimeout(900);
  ok(await p.isVisible('#v-prev') && await p.isVisible('#prev-id'), 'navegador: después de la foto, la ventana pide el ID de la credencial');
  await p.click('#prev-guardar'); await p.waitForTimeout(500);
  ok(await p.isVisible('#v-prev') && estado.registrados.length === 0, 'navegador: sin escribir el ID no se registra nada');
  await p.fill('#prev-id', '00287'); await p.click('#prev-guardar'); await p.waitForTimeout(1800);
  const rn = estado.registrados[0];
  ok(rn && rn.tipo === 'entrada' && rn.codigo === '00287' && rn.origen === 'manual' && !rn.conFoto && !rn.nombre_leido,
     'navegador: con el ID se registra (escrito a mano) y la foto NO viaja al servidor: ' + JSON.stringify(rn));
  ok(await p.evaluate(() => new Promise(res => { const q = indexedDB.open('ca_accesos'); q.onsuccess = () => { try { const c = q.result.transaction('fotos').objectStore('fotos').count(); c.onsuccess = () => res(c.result); c.onerror = () => res(-1); } catch (e) { res(-2); } }; q.onerror = () => res(-3); })) === 1,
     'navegador: la foto quedó guardada en este equipo');
  ok(!estado.errores, 'sin errores de JavaScript (navegador)' + (estado.errores ? ': ' + estado.errores.join(' | ') : ''));
  await ctx.close();
  await b.close();
  console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
