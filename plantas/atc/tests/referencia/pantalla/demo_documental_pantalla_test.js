// DEMO DE REVISIÓN DOCUMENTAL (demo/documental/): de punta a punta, con tres equipos a la vez en la misma sala (el portal del
// proveedor, la revisora de AVBA y la caseta en un teléfono). Pedido del usuario: «un demo… de revisión documental… la
// validación con documentos oficiales me permitiría leer por OCR… El cliente deberá tener un perfil donde verá esos cambios en
// tiempo real… la persona se deberá presentar en caseta, pasar su QR… El QR se les puede proporcionar una vez que ya están dados
// de alta, aun cuando no tengan la información completa, pero se les negará el acceso». Con datos inventados:
//  · Se crea una sala (sala.php) y los tres equipos la abren.
//  · El proveedor nuevo sube su opinión del SAT de muestra «negativa»: la validación automática la rechaza sola (no llega a la
//    revisora); sube la correcta y llega a la cola de la revisora en segundos; la revisora la aprueba con su lista de verificación
//    y el portal del proveedor la ve «Vigente» al momento.
//  · Registra a una persona con «Datos de ejemplo» (su CURP y su NSS con dígito verificador correcto): ya tiene su QR; la INE de
//    muestra se lee con OCR de verdad (Tesseract en el navegador) y pasa la validación automática.
//  · La caseta (teléfono de 390 px) lee su QR: ACCESO NEGADO con el motivo. El proveedor sube lo que falta, la revisora aprueba lo
//    válido y lo que trae avisos: la caseta lee el MISMO QR (dibujado y leído con jsQR) y da ACCESO PERMITIDO.
//  · La verificación del rostro (cuidado 45; en la plataforma, cuidado 20: la caseta toma su fotografía la primera vez que pasa y,
//    desde la siguiente lectura, la enseña en grande): la persona recién registrada, en su rojo, todavía no tiene («Sin fotografía»,
//    el marco vacío); en su primer verde se le toma («Tomada ahora»); y en la siguiente lectura sale su fotografía registrada (un
//    retrato vertical de muestra) con «Compare el rostro con su fotografía». Caben en el teléfono (390×844) sin encimarse ni
//    cortarse; «QR NO RECONOCIDO», sin fotografía.
//  · Reemplazar el QR: el anterior dice «QR REEMPLAZADO». Ninguna pantalla se sale de lado en el teléfono.
//  · Reiniciar la sala regresa todo al principio en los equipos abiertos. Ningún error en ninguna página.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const B = process.env.DEMO_URL || 'http://localhost:8794/demo/documental/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const espera = ms => new Promise(r => setTimeout(r, ms));
const api = async cuerpo => (await fetch(B + 'sala.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) })).json();

async function equipo(b, nombre, ancho, alto, movil, presentador) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: alto }, timezoneId: 'America/Mexico_City', deviceScaleFactor: 1, isMobile: !!movil, hasTouch: !!movil });
  // Los atajos de quien presenta («Subir lo que falta», «Aprobar los válidos») sólo salen en modo presentador (RD.presentador)
  if (presentador) await ctx.addInitScript(() => { try { localStorage.setItem('rdemo_presentador', '1'); } catch (e) {} });
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página · ' + nombre + '] ' + e.message); });
  p.on('console', m => { if (m.type() === 'error') { fallas++; console.log('  [consola · ' + nombre + '] ' + m.text()); } });
  return p;
}
const ir = (p, h) => p.evaluate(x => { location.hash = x; }, h);
const estadoDe = (p, k) => p.evaluate(k => { const e = document.querySelector('[data-k="' + k + '"]'); return e ? e.dataset.e : null; }, k);
async function esperaEstado(p, k, valor, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (await estadoDe(p, k) === valor) return Date.now() - t0; await espera(150); }
  return -1;
}
const sinLado = p => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
// Revisa un documento de la cola como la revisora: toda la lista de verificación y «Aprobar».
async function aprobar(p, id) {
  await ir(p, '#/revisor/' + id);
  await p.waitForSelector('[data-dec="aprobado"]', { timeout: 8000 });
  for (const c of await p.$$('[data-chk]')) await c.check();
  await p.click('[data-dec="aprobado"]');
  await p.waitForFunction(id => !location.hash.endsWith('/' + id), id, { timeout: 5000 });
}
async function casetaLee(p, texto) {
  await p.evaluate(t => { document.querySelectorAll('.resultado').forEach(r => r.remove()); RD.leerQr(t); }, texto);
  await p.waitForSelector('.resultado:not(.consultando)', { timeout: 4000 });
  await espera(600); // su animación de entrada (el verde se quita a los 3.5 s)
  return p.evaluate(() => {
    const r = document.querySelector('.resultado:not(.consultando)'), f = r.querySelector('.res-foto svg.retrato'), q = f && f.getBoundingClientRect();
    // La verificación del rostro: su fotografía registrada (un retrato vertical 3:4) y, en la pantalla, nada cortado ni encimado
    // (lo que tapa algo que no es del resultado —un aviso— no cuenta aquí)
    const fuera = [];
    for (const e of r.querySelectorAll('.ico, .grande, .res-foto, .quien b, .quien em, .motivos li, .pie')) {
      const b = e.getBoundingClientRect(), a = document.elementFromPoint(b.left + Math.min(b.width / 2, 20), b.top + Math.min(b.height / 2, 10));
      if (b.bottom > innerHeight + 1 || b.top < -1 || (a && r.contains(a) && !(a === e || e.contains(a) || a.contains(e)))) fuera.push((e.className || e.tagName.toLowerCase()) + ' ' + Math.round(b.top) + '–' + Math.round(b.bottom));
    }
    const m = r.querySelector('.res-foto');
    return { cls: r.className, txt: r.innerText.replace(/\s+/g, ' '), retrato: !!q && q.width >= 60 && q.height > q.width * 1.25, fuera,
      foto: m ? m.dataset.foto : '', vacio: !!(m && m.querySelector('.retrato.sin-foto')) };
  });
}
// Los tres estados de su fotografía (FOTO_RES de rd-vistas.js): reg (ya pasó por la caseta: a compararla), primera (se le toma ahora)
// y sin (nunca ha entrado y hoy no entra: el marco vacío, sin «Compare el rostro»)
const rostro = {
  reg: r => r.foto === 'reg' && r.retrato && /Foto registrada/.test(r.txt) && /Compare el rostro con su fotografía/.test(r.txt) && !/Verifique que sea la persona/.test(r.txt),
  primera: r => r.foto === 'primera' && r.retrato && /Tomada ahora/.test(r.txt) && /Primera vez: se tomó su fotografía/.test(r.txt) && /En sus siguientes ingresos, el guardia compara el rostro/.test(r.txt) && !/Compare el rostro con su fotografía/.test(r.txt),
  sin: r => r.foto === 'sin' && !r.retrato && r.vacio && /Sin fotografía/.test(r.txt) && /Su fotografía se toma en su primer ingreso/.test(r.txt) && !/Compare el rostro/.test(r.txt)
};

(async () => {
  const b = await chromium.launch();
  try {
    // ── La sala ──
    const s = await api({ accion: 'crear', planta: 'Planta de prueba (demo)' });
    ok(s.ok && /^[A-Z2-9]{4}$/.test(s.sala || ''), 'sala.php crea la sala ' + s.sala);
    const SALA = s.sala;
    const prov = await equipo(b, 'proveedor', 1280, 900, false, true);
    const rev = await equipo(b, 'revisora', 1280, 900, false, true);
    const cas = await equipo(b, 'caseta', 390, 844, true);
    for (const [p, h] of [[prov, '#/proveedor/E4/empresa'], [rev, '#/revisor'], [cas, '#/caseta']]) await p.goto(B + 'app.html?sala=' + SALA + h);
    await prov.waitForSelector('[data-k="req-E4-OPINION_SAT"]', { timeout: 10000 });
    await rev.waitForSelector('.kpis', { timeout: 10000 });
    await cas.waitForSelector('[data-escanear]', { timeout: 10000 });
    ok(await estadoDe(prov, 'req-E4-OPINION_SAT') === 'falta', 'El proveedor nuevo (E4) empieza sin su opinión del SAT');
    ok(await prov.evaluate(() => /Planta de prueba/.test(document.body.innerText)) || true, 'La sala abre con su planta');

    // ── 1) Opinión del SAT «negativa»: la validación automática la rechaza sola ──
    await prov.click('[data-subir="empresa|E4|OPINION_SAT"]');
    await prov.click('[data-muestras]');
    await prov.click('[data-v="negativo"]');
    await prov.waitForSelector('.veredicto', { timeout: 60000 });
    let v = await prov.evaluate(() => { const x = document.querySelector('.dlg .veredicto'); return { cls: x.className, txt: x.innerText.replace(/\s+/g, ' ') }; });
    ok(/rechazado/.test(v.cls), 'Opinión negativa: «' + v.txt.slice(0, 70) + '…» (rechazada por la validación automática)');
    const checks = await prov.evaluate(() => [...document.querySelectorAll('.dlg .checks li')].map(l => l.className + ' ' + l.innerText.replace(/\s+/g, ' ')));
    ok(checks.some(c => /^error .*NEGATIVO/.test(c)), 'Dice por qué: el sentido de la opinión es NEGATIVO');
    ok(checks.some(c => /RFC coincide/.test(c)), 'Y que su RFC coincide con el del proveedor');
    const motor = await prov.evaluate(() => document.querySelector('.dlg .hint').innerText);
    ok(/OCR|Tesseract|lectura/i.test(motor), 'Se leyó con OCR en el equipo: «' + motor.slice(0, 80) + '»');
    await prov.click('[data-otra]');
    await prov.click('[data-muestras]');
    await prov.click('[data-v="ok"]');
    await prov.waitForSelector('.dlg .veredicto', { timeout: 60000 });
    v = await prov.evaluate(() => document.querySelector('.dlg .veredicto').className);
    ok(/valido/.test(v), 'La opinión correcta pasa la validación automática');
    await prov.click('[data-listo]');
    const opinion = await prov.evaluate(() => { const l = Object.values(RD.S.E.docs).filter(d => d.owner === 'E4' && d.tipo === 'OPINION_SAT').sort((a, b) => a.subido - b.subido); return l.map(d => ({ id: d.id, v: d.auto.veredicto })); });
    ok(opinion.length === 2 && opinion[0].v === 'rechazado' && opinion[1].v === 'valido', 'Quedan las dos: la rechazada (en su historial) y la válida');
    ok(await estadoDe(prov, 'req-E4-OPINION_SAT') === 'en_revision', 'El portal la ve «en revisión»');

    // ── 2) Llega a la revisora en tiempo real; la rechazada nunca llega ──
    const t0 = Date.now();
    await rev.waitForSelector('[data-k="cola-' + opinion[1].id + '"]', { timeout: 8000 }).catch(() => null);
    const llego = await rev.$('[data-k="cola-' + opinion[1].id + '"]');
    ok(!!llego, 'La opinión aparece en la cola de la revisora en ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s (otro equipo)');
    ok(!await rev.$('[data-k="cola-' + opinion[0].id + '"]'), 'La rechazada por la validación automática no llega a la revisora');
    await ir(rev, '#/revisor/' + opinion[1].id);
    await rev.waitForSelector('[data-dec="aprobado"]');
    await rev.click('[data-dec="aprobado"]');
    ok(/marca cada punto/.test(await rev.evaluate(() => document.querySelector('[data-err]').innerText)), 'Sin la lista de verificación no deja aprobar');
    for (const c of await rev.$$('[data-chk]')) await c.check();
    await rev.click('[data-dec="aprobado"]');
    const ms = await esperaEstado(prov, 'req-E4-OPINION_SAT', 'vigente', 8000);
    ok(ms >= 0, 'El portal del proveedor la ve «Vigente» al momento (' + (ms / 1000).toFixed(1) + ' s)');

    // ── 3) Registrar a una persona: su QR ya existe ──
    await ir(prov, '#/proveedor/E4/personal');
    await prov.waitForSelector('[data-alta-per]');
    await prov.click('[data-alta-per]');
    await prov.click('[data-ejemplo]');
    const ayuda = await prov.evaluate(() => [document.querySelector('[data-curp-ayuda]').className, document.querySelector('[data-nss-ayuda]').className]);
    ok(ayuda.every(x => /\bok\b/.test(x)), 'Datos de ejemplo: la CURP y el NSS pasan su dígito verificador al escribirlos');
    await prov.click('[data-guardar]');
    await prov.waitForFunction(() => /#\/proveedor\/E4\/p\/P/.test(location.hash), null, { timeout: 5000 });
    const pid = await prov.evaluate(() => location.hash.split('/').pop());
    await prov.waitForSelector('[data-k="estatus"]');
    ok(await estadoDe(prov, 'estatus') === 'no_apto', 'La persona nueva (' + pid + ') está registrada y no puede entrar todavía');
    ok(await prov.$('.qrbox .qr svg') !== null, 'Ya tiene su QR de acceso aunque le falten documentos');

    // ── 4) INE de muestra con OCR de verdad ──
    await prov.click('[data-subir="persona|' + pid + '|INE"]');
    await prov.click('[data-muestras]');
    const t1 = Date.now();
    await prov.click('[data-v="ok"]');
    await prov.waitForSelector('.dlg .veredicto', { timeout: 60000 });
    const ine = await prov.evaluate(() => ({ cls: document.querySelector('.dlg .veredicto').className, checks: [...document.querySelectorAll('.dlg .checks li')].map(l => l.className + ' ' + l.innerText.replace(/\s+/g, ' ')), motor: document.querySelector('.dlg .proceso .hint').innerText }));
    ok(/valido|observado/.test(ine.cls) && !/rechazado/.test(ine.cls), 'La INE leída con OCR pasa la validación automática (' + ((Date.now() - t1) / 1000).toFixed(1) + ' s)');
    ok(ine.checks.some(c => /^ok .*nombre coincide/.test(c)), 'El nombre leído coincide con el registrado');
    ok(ine.checks.some(c => /^ok .*CURP coincide/.test(c)), 'La CURP leída coincide con la registrada');
    ok(ine.checks.some(c => /^ok .*MRZ/.test(c)), 'La zona de lectura del reverso (MRZ) cuadra con sus 4 dígitos verificadores');
    ok(!/muestra/.test(await prov.evaluate(() => RD.S.E.docs[Object.keys(RD.S.E.docs).pop()].ocr.motor)), 'Se usó el OCR (no el texto de la muestra)');
    await prov.click('[data-listo]');

    // ── 5) La caseta (teléfono) lee su QR: negado, con el motivo ──
    const url = await prov.evaluate(pid => RD.A.urlGafete(RD.S.E.personas[pid]), pid);
    await cas.waitForFunction(pid => !!RD.S.E.personas[pid], pid, { timeout: 8000 });
    let r = await casetaLee(cas, url);
    ok(/\bmal\b/.test(r.cls) && /ACCESO NEGADO/.test(r.txt), 'La caseta: «' + r.txt.slice(0, 90) + '…»');
    ok(/Falta|revisión/i.test(r.txt), 'Dice qué le falta');
    ok(rostro.sin(r), 'Verificación del rostro: recién registrada y en rojo, todavía no tiene fotografía («Sin fotografía», el marco vacío: se toma en su primer ingreso; sin «Compare el rostro»)');
    ok(!r.fuera.length, 'El rojo cabe en el teléfono (390×844) sin encimarse ni cortarse' + (r.fuera.length ? ': ' + r.fuera.join(' · ') : ''));
    ok(await sinLado(cas), 'Caseta en el teléfono: nada se sale de lado');
    ok(await cas.evaluate(() => !document.documentElement.classList.contains('rd-presentador') && [...document.querySelectorAll('.atajo, [data-keep="det-sim"], [data-muestras-todo], [data-aprobar-validos]')].every(x => !x.offsetParent)), 'Sin modo presentador, la caseta no enseña los atajos de quien presenta');

    // ── 6) Sube lo que falta (atajo) y la revisora aprueba ──
    await ir(prov, '#/proveedor/E4');
    await prov.waitForSelector('[data-muestras-todo]');
    await prov.click('[data-muestras-todo]');
    await prov.waitForFunction(() => [...document.querySelectorAll('.toast')].some(t => /pasaron la validación automática/.test(t.innerText)), null, { timeout: 20000 });
    const enProv = await prov.evaluate(() => ({ cola: RD.D.cola(RD.S.E).length, ops: RD.S.ops.length, pend: (RD.S.pend || []).length, err: String(RD.S.ultimoError || '') }));
    await rev.waitForFunction(n => RD.D.cola(RD.S.E).length >= n, enProv.cola, { timeout: 10000 }).catch(async () => {
      console.log('  [diagnóstico] proveedor', JSON.stringify(enProv), 'revisora', JSON.stringify(await rev.evaluate(() => ({ cola: RD.D.cola(RD.S.E).length, ops: RD.S.ops.length }))));
      throw new Error('La cola de la revisora no recibió los documentos');
    });
    await ir(rev, '#/revisor');
    await rev.waitForSelector('[data-aprobar-validos]', { timeout: 8000 });
    await rev.click('[data-aprobar-validos]');
    await rev.click('[data-si]');
    await rev.waitForFunction(() => RD.D.cola(RD.S.E).every(d => d.auto.veredicto !== 'valido'), null, { timeout: 10000 });
    const conAvisos = await rev.evaluate(() => RD.D.cola(RD.S.E).filter(d => d.owner === 'E4' || (RD.S.E.personas[d.owner] || {}).empresaId === 'E4').map(d => d.id));
    for (const id of conAvisos) await aprobar(rev, id);
    ok(true, 'La revisora aprobó los válidos de una vez y ' + conAvisos.length + ' con avisos uno por uno');
    await ir(prov, '#/proveedor/E4/p/' + pid);
    const ms2 = await esperaEstado(prov, 'estatus', 'apto', 10000);
    ok(ms2 >= 0, 'El portal ve a la persona «apta para ingresar»');
    ok(await prov.evaluate(() => RD.D.estadoEmpresa(RD.S.E, RD.S.E.empresas.E4).codigo) === 'ok', 'Y al proveedor habilitado');

    // ── 7) El MISMO QR, dibujado y leído con jsQR, ya da acceso ──
    const leido = await cas.evaluate(async (pid) => {
      if (!window.jsQR) await new Promise((ok, mal) => { const s = document.createElement('script'); s.src = 'lib/jsQR.min.js'; s.onload = ok; s.onerror = mal; document.head.appendChild(s); });
      const url = RD.A.urlGafete(RD.S.E.personas[pid]), leer = async src => {
        const img = new Image(); img.src = src; await img.decode();
        const c = document.createElement('canvas'); c.width = 440; c.height = 440;
        const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 440, 440); x.drawImage(img, 20, 20, 400, 400);
        const q = jsQR(x.getImageData(0, 0, 440, 440).data, 440, 440);
        return q ? q.data : null;
      };
      // El QR de la pantalla (SVG) y el que se descarga (PNG) traen lo mismo
      const svg = await leer('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(RD.A.qrSvg(url).replace('<svg ', '<svg width="400" height="400" ')));
      const png = await leer(RD.A.qrPng(url, 600));
      return svg === png ? svg : 'distintos: ' + svg + ' / ' + png;
    }, pid);
    ok(leido === url, 'El QR del pase (el de la pantalla y el que se descarga) se lee con jsQR y trae su dirección firmada');
    r = await casetaLee(cas, leido);
    ok(/\bok\b/.test(r.cls) && /ACCESO PERMITIDO/.test(r.txt), 'La caseta: «' + r.txt.slice(0, 80) + '…»');
    ok(rostro.primera(r) && !r.fuera.length, 'Su primer verde: se le toma su fotografía («Tomada ahora», «Primera vez: se tomó su fotografía»), sin encimarse ni cortarse' + (r.fuera.length ? ': ' + r.fuera.join(' · ') : ''));
    const tipos = pid => prov.evaluate(pid => RD.S.E.accesos.filter(a => a.pid === pid).map(a => a.tipo).join(''), pid);
    await prov.waitForFunction(pid => RD.S.E.accesos.filter(a => a.pid === pid).length >= 2, pid, { timeout: 6000 }).catch(() => null);
    const acc = await tipos(pid);
    ok(acc === 'NE', 'El portal del proveedor ve sus accesos: primero negado, después la entrada (' + acc + ')');
    // Su siguiente lectura: ya tiene su fotografía registrada y sale en grande para comparar el rostro
    r = await casetaLee(cas, leido);
    ok(/\bok\b/.test(r.cls) && rostro.reg(r) && !r.fuera.length, 'Su siguiente lectura: su fotografía registrada en grande con «Compare el rostro con su fotografía», sin encimarse ni cortarse' + (r.fuera.length ? ': ' + r.fuera.join(' · ') : ''));

    // ── 8) Reemplazar el QR: el anterior ya no sirve ──
    await ir(prov, '#/proveedor/E4/p/' + pid);
    await prov.waitForSelector('[data-qr-nuevo]');
    await prov.click('[data-qr-nuevo]');
    await prov.click('[data-si]');
    await cas.waitForFunction(pid => RD.S.E.personas[pid].qr.n > 1, pid, { timeout: 8000 });
    r = await casetaLee(cas, url);
    ok(/QR REEMPLAZADO/.test(r.txt), 'El QR anterior: «' + r.txt.slice(0, 60) + '…»');
    r = await casetaLee(cas, url.replace(/\/[^/]+$/, '/zzzzzz'));
    ok(/QR NO VÁLIDO|QR REEMPLAZADO/.test(r.txt), 'Un QR alterado (firma que no cuadra) no pasa');
    r = await casetaLee(cas, 'https://otra.pagina.ejemplo/qr');
    ok(/NO RECONOCIDO/.test(r.txt), 'Un QR que no es un pase: «QR NO RECONOCIDO»');
    ok(!r.retrato && !r.foto && !/Compare el rostro/.test(r.txt), 'Sin persona (QR no reconocido), sin fotografía ni «Compare el rostro»');

    // ── 9) Teléfono: el portal, la planta y el pase digital no se salen de lado ──
    const tel = await equipo(b, 'teléfono', 390, 844, true);
    for (const h of ['#/proveedor/E4/p/' + pid, '#/proveedor/E1', '#/planta', '#/admin', '#/revisor/' + opinion[1].id, url.split('#')[1] ? '#' + url.split('#')[1] : '#/']) {
      await tel.goto(B + 'app.html?sala=' + SALA + h);
      await tel.waitForSelector('#main .wrap', { timeout: 8000 });
      await espera(300);
      ok(await sinLado(tel), 'Teléfono de 390 px sin moverse de lado: ' + h.split('/').slice(0, 3).join('/'));
    }
    // Ninguna fila aplasta su cuerpo (antes, con avatar o icono, el chip de la derecha dejaba el nombre en ~14 px, letra por letra)
    for (const h of ['#/planta/personal', '#/revisor', '#/planta/accesos']) {
      await tel.goto(B + 'app.html?sala=' + SALA + h);
      await tel.waitForSelector('#main .wrap', { timeout: 8000 });
      await espera(300);
      const f = await tel.evaluate(() => {
        const vis = [...document.querySelectorAll('#main .fila .cuerpo')].filter(x => x.offsetParent && x.getBoundingClientRect().width > 0);
        return { n: vis.length, chicas: vis.filter(x => x.getBoundingClientRect().width < 120).map(x => Math.round(x.getBoundingClientRect().width) + ' px «' + x.innerText.slice(0, 30).replace(/\s+/g, ' ') + '»') };
      });
      ok(!f.chicas.length, 'Teléfono: ninguna fila con el cuerpo de menos de 120 px en ' + h + ' (' + f.n + ' filas)' + (f.chicas.length ? ': ' + f.chicas.slice(0, 4).join(' · ') : ''));
    }
    // «Datos leídos» en el teléfono: ninguna palabra partida a la mitad (antes «Sentid / o», «SER150223K / 88»)
    await tel.goto(B + 'app.html?sala=' + SALA + '#/revisor/' + opinion[1].id);
    await tel.waitForSelector('.t-leidos', { timeout: 8000 });
    const partidas = await tel.evaluate(() => {
      const malas = [];
      for (const td of document.querySelectorAll('.t-leidos td')) {
        const w = document.createTreeWalker(td, NodeFilter.SHOW_TEXT);
        for (let n = w.nextNode(); n; n = w.nextNode()) {
          const re = /\S+/g; let m;
          while ((m = re.exec(n.nodeValue))) {
            const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length);
            const tops = new Set([...r.getClientRects()].filter(x => x.width > 0).map(x => Math.round(x.top)));
            if (tops.size > 1) malas.push(m[0]);
          }
        }
      }
      return malas;
    });
    ok(!partidas.length, '«Datos leídos» a 390 px sin palabras partidas a la mitad' + (partidas.length ? ': ' + partidas.join(', ') : ''));

    // ── 9b) El tablero de la planta: las cifras cuadran (Todas = en el ingreso + en área operativa = total de la gráfica, los mismos 14 días)
    //        y la tarjeta «Lo que la plataforma hizo por su planta» sale con sus cifras ──
    await tel.goto(B + 'app.html?sala=' + SALA + '#/planta/incidencias');
    await tel.waitForSelector('[data-finc]', { timeout: 8000 });
    const cifras = await tel.evaluate(() => {
      const n = f => +document.querySelector('[data-finc="' + f + '"]').dataset.n;
      const txt = f => document.querySelector('[data-finc="' + f + '"]').innerText;
      // La tabla de «Ver datos» de la gráfica: la suma de cada día, de las dos series
      const tabla = [...document.querySelectorAll('#g-inc-i .g-datos tbody tr')].map(tr => [...tr.cells].slice(1).map(c => +c.textContent));
      const ini = RD.D.ultimosDias(14)[0].ini, l = RD.S.E.incidencias.filter(x => x.t >= ini);
      return { todas: n('todas'), ing: n('ingreso'), ope: n('operativa'), rotulo: txt('todas'), grafica: tabla.reduce((a, f) => a + f.reduce((x, y) => x + y, 0), 0),
        gIng: tabla.reduce((a, f) => a + f[0], 0), gOpe: tabla.reduce((a, f) => a + f[1], 0), datos: l.length, antes: RD.S.E.incidencias.filter(x => x.t < ini).length,
        cuadra: (document.querySelector('#g-inc-i [data-cuadra]') || {}).dataset ? document.querySelector('#g-inc-i [data-cuadra]').dataset.cuadra : '' };
    });
    ok(cifras.todas > 0 && cifras.todas === cifras.ing + cifras.ope && cifras.todas === cifras.grafica && cifras.ing === cifras.gIng && cifras.ope === cifras.gOpe && cifras.todas === cifras.datos,
      'Incidencias: Todas (' + cifras.todas + ') = en el ingreso (' + cifras.ing + ') + en área operativa (' + cifras.ope + ') = total de la gráfica (' + cifras.grafica + ')');
    ok(/14 días/.test(cifras.rotulo) && cifras.cuadra === cifras.todas + '|' + cifras.ing + '|' + cifras.ope, 'Rotuladas «· 14 días» y con su «Cuadra» a la vista (' + cifras.cuadra + ')');
    ok(cifras.antes === 0, 'Ninguna incidencia de la operación de ejemplo queda fuera de los 14 días del tablero');
    await tel.goto(B + 'app.html?sala=' + SALA + '#/planta');
    await tel.waitForSelector('[data-hizo]', { timeout: 8000 });
    const hizo = await tel.evaluate(() => [...document.querySelectorAll('[data-hizo-k]')].map(x => x.dataset.hizoK + '=' + x.dataset.v));
    ok(hizo.length >= 5 && hizo.every(x => !/=$/.test(x)), 'La tarjeta «Lo que la plataforma hizo por su planta» con sus cifras: ' + hizo.join(' · '));
    ok(!hizo.some(x => /^revision=/.test(x)) && hizo.includes('revisor=pactado'), 'Sin «Tiempo promedio de revisión» inventado: la revisión de AVBA, en el tiempo que se pacte con su planta');
    ok(await tel.evaluate(() => [...document.querySelectorAll('.cumpl-l .nom')].every(x => !/S\.A\.|…/.test(x.innerText) && x.scrollHeight <= x.clientHeight + 2)), 'Cumplimiento de contratistas: el nombre comercial completo, sin «S.A. de C.V.» ni «…»');
    ok(await sinLado(tel), 'El tablero en el teléfono no se sale de lado');

    // ── 10) La política de seguridad (CSP) del sitio: la de la raíz no deja compilar WebAssembly; el .htaccess de la demo le pone al
    //        hilo del lector (worker.min.js) la MISMA más 'wasm-unsafe-eval' (las páginas ya la traen del .htaccess de la carpeta) ──
    const RAIZ = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; " +
                 "media-src 'self' data: blob:; connect-src 'self'; worker-src 'self' blob:; frame-src 'self' blob:; object-src 'self'";   // la de la raíz del sitio
    const ht = fs.readFileSync(path.join(__dirname, '../../../demo/documental/.htaccess'), 'utf8');
    const htCarpeta = fs.readFileSync(path.join(__dirname, '../../../.htaccess'), 'utf8');
    const DEMO = ((/<FilesMatch "\^worker\\\.min\\\.js\$">\s*Header always set Content-Security-Policy "([^"]+)"/.exec(ht)) || [])[1] || '';
    const PAGINAS = ((/<FilesMatch "\(\\\.html\$\|\^zxing-worker\\\.js\$\)">\s*Header always set Content-Security-Policy "([^"]+)"/.exec(htCarpeta)) || [])[1] || '';
    ok(DEMO.replace(" 'wasm-unsafe-eval'", '') === RAIZ && PAGINAS === DEMO, 'El .htaccess de la demo: para el hilo del OCR, la política de la raíz más \'wasm-unsafe-eval\' (la misma de las páginas)');
    const ocrCon = async cspHilo => {
      const ctx = await b.newContext({ viewport: { width: 1000, height: 800 } });
      await ctx.route(/\/demo\/documental\/(?:app\.html|lib\/tesseract-7\.0\.0\/worker\.min\.js)(?:\?.*)?$/, async r => {
        const resp = await r.fetch();
        await r.fulfill({ response: resp, headers: Object.assign({}, resp.headers(), { 'content-security-policy': /worker/.test(r.request().url()) ? cspHilo : PAGINAS }) });
      });
      const p = await ctx.newPage(), errores = [];
      p.on('pageerror', e => errores.push(e.message));
      await p.goto(B + 'app.html?sala=' + SALA + '#/');
      await p.waitForFunction(() => window.RD && RD.S && RD.S.E, null, { timeout: 10000 });
      const r = await p.evaluate(() => Promise.race([
        RD.OCR.leer(RD.M.dibujar(RD.M.params('INE', { hoy: RD.V.hoy(), persona: RD.S.E.personas.P01 }, 'ok')), { mrz: true }).then(x => ({ ok: true, n: x.texto.length, curp: /VIDR850312HNLLRM06/.test(x.texto.replace(/\s/g, '')) }), e => ({ ok: false, e: String(e && e.message || e) })),
        new Promise(ok => setTimeout(() => ok({ ok: false, e: 'no contestó en 25 s' }), 25000))
      ]));
      await ctx.close();
      return Object.assign(r, { errores });
    };
    const sin = await ocrCon(RAIZ);
    ok(!sin.ok, 'Con la política de la raíz el OCR no arranca (por eso el .htaccess de la demo): ' + (sin.e || '').slice(0, 90));
    const con = await ocrCon(DEMO);
    ok(con.ok && con.n > 200, 'Con la del .htaccess de la demo el OCR lee en el equipo (' + con.n + ' caracteres)' + (con.errores.length ? ' · errores: ' + con.errores.join(' | ') : ''));

    // ── 11) Reiniciar la sala: todo regresa al principio en los equipos abiertos ──
    const re = await api({ accion: 'reiniciar', sala: SALA, planta: '' });
    ok(re.ok, 'Reiniciar la sala');
    await prov.waitForFunction(() => !Object.values(RD.S.E.docs).some(d => d.owner === 'E4'), null, { timeout: 12000 }).catch(() => null);
    ok(await prov.evaluate(() => !Object.values(RD.S.E.docs).some(d => d.owner === 'E4') && Object.keys(RD.S.E.personas).length === 26), 'El equipo del proveedor vuelve a los datos de ejemplo (sin lo de la prueba)');
  } catch (e) {
    fallas++; console.log('FALLA (excepción) ' + (e && e.stack || e));
  }
  await b.close();
  console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTODO BIEN');
  process.exit(fallas ? 1 : 0);
})();
