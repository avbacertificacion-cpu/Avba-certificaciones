// VISITA GUIADA de la demo de revisión documental (demo/documental/js/rd-tour.js). Pedido del usuario: «una visita guiada
// interactiva… desde que un proveedor se da de alta… hasta el final de su trayectoria. Una manera de explicarle al cliente qué
// es lo que tiene que hacer, cuáles son las alertas que salen, cómo lo puede solucionar… muy visual… los colores de AVBA…
// súper elegante… algo similar al iOS… y no sea fácil perdernos en el sitio». Con datos inventados:
//  · La portada abre una PRÁCTICA nueva («VG…», sólo en este equipo): la sala de la demostración que el equipo ya tenía no
//    cambia y al servidor no se manda nada con el código de la práctica.
//  · En un teléfono (390 px), los 43 pasos con toques de verdad: lo resaltado se ve (si no cabe, su parte de arriba) y la
//    tarjeta no lo tapa; lo demás de la página no se puede tocar; la opinión del SAT y la INE se leen con el OCR de verdad
//    (la «negativa» la rechaza la validación automática); las notificaciones salen como en el iPhone; la caseta niega el
//    acceso con el motivo y, al final, el mismo QR da ACCESO PERMITIDO; «¿Qué pasaría si…?» en unos días. Nada se sale de lado.
//  · Recargar la página sigue en el mismo paso; «Explorar» deja usar la práctica y «Retomar» regresa al paso; «Volver a la
//    demostración» regresa a la sala que el equipo tenía, sin cambios.
//  · En una computadora (1280 px): «Verla en automático» de principio a fin (más rápida con RD.TOUR.ritmo), «Repetir la
//    visita» con otra práctica, el índice salta al capítulo 8 (la práctica se prepara sola: verde en la caseta), las flechas
//    del teclado y Esc.
//  · En una sala de la demostración la visita no arranca sola: la invitan el menú y la pantalla de perfiles.
const { chromium } = require('playwright');
const B = process.env.DEMO_URL || 'http://localhost:8794/demo/documental/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const espera = ms => new Promise(r => setTimeout(r, ms));
const api = async cuerpo => (await fetch(B + 'sala.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) })).json();

const peticiones = [];          // todo lo que va a sala.php (la práctica no debe ir)
const notis = [];               // cada notificación que salió (como en el iPhone)
async function equipo(b, nombre, ancho, alto, movil, sala) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: alto }, timezoneId: 'America/Mexico_City', deviceScaleFactor: 1, isMobile: !!movil, hasTouch: !!movil });
  // La sala de la demostración que este equipo ya tenía (la visita no debe cambiarla)
  if (sala) await ctx.addInitScript(s => { try { if (!localStorage.getItem('rdemo_sala')) localStorage.setItem('rdemo_sala', s); } catch (e) { /* nada */ } }, sala);
  await ctx.exposeBinding('__noti', (src, t) => { notis.push(t); });
  await ctx.addInitScript(() => {
    new MutationObserver(l => { for (const m of l) for (const n of m.addedNodes) if (n.classList && n.classList.contains('vg-noti')) window.__noti(n.innerText.replace(/\s+/g, ' ')); })
      .observe(document, { childList: true, subtree: true });
  });
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página · ' + nombre + '] ' + e.message); });
  p.on('console', m => { if (m.type() === 'error') { fallas++; console.log('  [consola · ' + nombre + '] ' + m.text()); } });
  p.on('request', r => { if (/sala\.php/.test(r.url())) peticiones.push(r.url() + ' ' + (r.postData() || '')); });
  return p;
}
const paso = p => p.evaluate(() => (window.RD && RD.TOUR && RD.TOUR.paso) ? RD.TOUR.paso() : null).catch(() => null);
const esperaQue = async (p, fn, arg, ms) => { try { await p.waitForFunction(fn, arg, { timeout: ms || 10000 }); return true; } catch (e) { return false; } };
const sinLado = p => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
const texto = (p, s) => p.evaluate(s => { const e = document.querySelector(s); return e ? e.innerText.replace(/\s+/g, ' ') : ''; }, s);

// Toca como una persona: en el centro del elemento, y sólo si ahí está él (no la tarjeta, un aviso ni el velo). Con «paso», sólo si
// la visita sigue en ese paso (si ya cambió, no toca: el botón sería del paso siguiente).
async function tocar(p, el, movil, conScroll, paso) {
  if (!el) return { no: 1 };
  if (conScroll) await el.evaluate(e => e.scrollIntoView({ block: 'center' })).catch(() => {});   // dentro de una ventana, como lo haría la persona
  let pt = null;
  const t0 = Date.now();
  while (Date.now() - t0 < 8000) {
    pt = await el.evaluate(async (e, paso) => {
      if (paso && RD.TOUR.paso().id !== paso) return { cambio: 1 };
      if (!e.isConnected) return { no: 1 };
      const r0 = e.getBoundingClientRect();                // una persona no toca algo que todavía se está moviendo (la tarjeta al entrar)
      await new Promise(res => requestAnimationFrame(() => requestAnimationFrame(res)));
      if (paso && RD.TOUR.paso().id !== paso) return { cambio: 1 };
      const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + Math.min(r.height / 2, 30);
      if (Math.abs(r.top - r0.top) > 1 || Math.abs(r.left - r0.left) > 1) return { mueve: 1 };
      if (r.width < 2 || r.height < 2 || x < 0 || y < 0 || x > innerWidth || y > innerHeight) return { fuera: 1 };
      const a = document.elementFromPoint(x, y);
      return { x, y, libre: !!a && (a === e || e.contains(a)), encima: a ? String(a.className || a.tagName).slice(0, 40) : '' };
    }, paso || '').catch(() => ({ no: 1 }));
    if (pt.libre || pt.no || pt.cambio) break;
    await espera(200);
  }
  if (!pt || !pt.libre) return pt || {};
  if (movil) await p.touchscreen.tap(pt.x, pt.y); else await p.mouse.click(pt.x, pt.y);
  return pt;
}
// Lo resaltado del paso: se ve (al menos su parte de arriba) y nada lo tapa (se espera a que pase un aviso)
async function objetivoLibre(p) {
  const t0 = Date.now();
  let r = null;
  while (Date.now() - t0 < 7000) {
    r = await p.evaluate(() => {
      const o = RD.TOUR.objetivo(); if (!o) return null;
      const q = o.getBoundingClientRect(), x = q.left + q.width / 2, y = q.top + Math.min(q.height / 2, 24);
      if (y < 0 || y > innerHeight) return { libre: false, encima: 'fuera de la pantalla (' + Math.round(q.top) + ')' };
      const a = document.elementFromPoint(x, y);
      return { libre: !!a && (a === o || o.contains(a)), encima: a ? String(a.className || a.tagName).slice(0, 40) : '' };
    }).catch(() => null);
    if (!r || r.libre) return r;
    await espera(250);
  }
  return r;
}
// La tarjeta: completa dentro de la pantalla y sin textos rotos
const hojaBien = p => p.evaluate(() => {
  const h = document.querySelector('.vg-hoja');
  if (!h || h.hidden) return { ok: true, oculta: true };
  const r = h.getBoundingClientRect(), t = h.innerText;
  return { ok: r.top >= -1 && r.bottom <= innerHeight + 1 && r.left >= -1 && r.right <= innerWidth + 1 && !/undefined|NaN|\bnull\b|\[object/.test(t), top: Math.round(r.top), bottom: Math.round(r.bottom) };
});

(async () => {
  const b = await chromium.launch();
  try {
    // ── 0. La sala de la demostración que el equipo ya tenía ──
    const s = await api({ accion: 'crear', planta: 'Planta de prueba (demo)' });
    ok(s.ok && /^[A-Z2-9]{4}$/.test(s.sala || ''), 'sala.php crea la sala de la demostración ' + s.sala);
    const SALA = s.sala;

    // ══════════════ 1. En un teléfono, con toques de verdad ══════════════
    const tel = await equipo(b, 'teléfono', 390, 844, true, SALA);
    await tel.goto(B + 'index.html');
    ok(await esperaQue(tel, s => (document.querySelector('#codigo') || {}).textContent === s, SALA), 'La portada abre la sala que el equipo ya tenía (' + SALA + ')');
    const hrefVg = await tel.$eval('.pq.vg a', a => a.getAttribute('href')).catch(() => '');
    ok(/app\.html\?tour=nueva&planta=Planta%20de%20prueba/.test(hrefVg), 'La portada trae la tarjeta «Visita guiada» con su QR (cada quien en su teléfono): ' + hrefVg.replace(/^.*\//, ''));
    ok(/Visita guiada/.test(await texto(tel, '#vg-ir')), 'Arriba, el botón «▶ Visita guiada»');
    await tocar(tel, await tel.$('#vg-ir'), true);
    ok(await esperaQue(tel, () => window.RD && RD.TOUR && RD.TOUR.paso && RD.TOUR.paso() && RD.TOUR.paso().id === 'bienvenida', null, 15000), 'La visita empieza con su portada');
    const PRACT = await tel.evaluate(() => RD.S.codigo);
    const url0 = tel.url();
    ok(/^VG[A-Z0-9]{5}$/.test(PRACT) && /[?&]sala=VG[A-Z0-9]{5}&tour=1#\/proveedor\/E4$/.test(url0), 'Abre una práctica nueva (' + PRACT + ') en el portal del proveedor: ' + url0.replace(/^.*\//, ''));
    ok(await tel.evaluate(() => RD.S.E.planta.nombre) === 'Planta de prueba (demo)', 'La práctica lleva el nombre de la planta de la sala');
    ok(await tel.evaluate(() => localStorage.getItem('rdemo_sala')) === SALA, 'La sala de la demostración del equipo no cambia');
    ok(/Práctica/.test(await texto(tel, '#sala')), 'Arriba dice «Práctica» (no el código de una sala)');
    await espera(900);                                     // que termine de subir (su animación)
    const port = await tel.evaluate(() => {
      const h = document.querySelector('.vg-hoja'), img = h.querySelector('.vg-logo img');
      return { modo: h.dataset.modo, tit: h.querySelector('.vg-tit').textContent, filas: h.querySelectorAll('.vg-lista li').length, logo: !!img && img.complete && img.naturalWidth > 0, botones: [...h.querySelectorAll('[data-vg]')].map(x => x.dataset.vg) };
    });
    ok(port.modo === 'portada' && port.tit === 'El camino del proveedor' && port.filas === 5 && port.logo, 'Portada: «El camino del proveedor», el logo de AVBA y 5 cosas que va a ver');
    ok(['comenzar', 'auto-comenzar', 'explorar'].every(x => port.botones.includes(x)), 'Con «Comenzar», «Verla en automático» y «Ahora no: explorar por mi cuenta»');
    ok((await hojaBien(tel)).ok && await sinLado(tel), 'La portada cabe en el teléfono (390 px) y nada se sale de lado');
    await tocar(tel, await tel.$('.vg-hoja [data-vg="comenzar"]'), true);

    const vistos = [], tapados = [], hojasMal = [], ladoMal = [];
    let ultimo = null, tPaso = Date.now(), recargado = false, explorado = false, bloqueoProbado = false;
    let pidAntes = null;
    for (let n = 0; n < 3000; n++) {
      const st = await paso(tel);
      if (!st) { await espera(200); continue; }
      if (st.id !== ultimo) {
        ultimo = st.id; tPaso = Date.now(); vistos.push(st.id);
        await espera(800);                                  // que termine de acomodarse
        if (!await sinLado(tel)) ladoMal.push(st.id);
        const hb = await hojaBien(tel);
        if (!hb.ok && ((await paso(tel)) || {}).id === st.id) hojasMal.push(st.id + ' ' + JSON.stringify(hb));   // (si ya cambió de paso, la tarjeta del siguiente apenas va entrando)
        const lib = await objetivoLibre(tel); if (lib && !lib.libre) tapados.push(st.id + ' (encima: ' + lib.encima + ')');

        // Lo demás de la página no se puede tocar: el «Subir» de otro documento no abre nada
        if (st.id === 'sat-subir' && !bloqueoProbado) {
          bloqueoProbado = true;
          const pt = await tel.evaluate(() => {
            const e = document.querySelector('[data-subir="empresa|E4|CSF"]'); if (!e) return null;
            const r = e.getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height / 2;
            if (y < 0 || y > innerHeight) return null;
            const a = document.elementFromPoint(x, y);
            return { x, y, velo: !!a && a.classList.contains('vg-b') };
          });
          if (pt) {
            await tel.touchscreen.tap(pt.x, pt.y);
            await espera(500);
            const tras = await tel.evaluate(() => ({ abiertas: RD.A.abiertas().length, id: RD.TOUR.paso().id }));
            ok(pt.velo && tras.abiertas === 0 && tras.id === 'sat-subir', 'Lo que no se resalta no se puede tocar: el «Subir» de la constancia fiscal no abre nada (lo tapa el velo)');
          } else ok(false, 'No se encontró el «Subir» de la constancia fiscal en la pantalla');
        }
        if (st.id === 'numeros') {                          // el índice (tocar la barra de avance): los 9 capítulos caben sin desplazar
          await tocar(tel, await tel.$('.vg-hoja [data-vg="indice"]'), true);
          await esperaQue(tel, () => document.querySelectorAll('.vg-indice [data-vg="cap"]').length === 9);
          await espera(500);
          const ix = await tel.evaluate(() => { const c = document.querySelector('.vg-hoja .vg-cont'); return { cabe: c.scrollHeight <= c.clientHeight + 1, aqui: (document.querySelector('.vg-indice .act-fila') || {}).innerText || '' }; });
          ok(ix.cabe && (await hojaBien(tel)).ok && /2\. Tu portal/.test(ix.aqui) && /Aquí/.test(ix.aqui), 'Teléfono: el índice muestra los 9 capítulos sin desplazar, con «Aquí» en «2. Tu portal»');
          await tocar(tel, await tel.$('.vg-hoja [data-vg="volver-paso"]'), true);
          ok(await esperaQue(tel, () => RD.TOUR.paso().id === 'numeros' && !RD.TOUR.paso().especial), '«‹ Volver al paso» regresa a donde iba');
        }
        if (st.id === 'per-qr' && !recargado) {           // recargar la página: sigue en el mismo paso, con lo que ya hizo
          recargado = true;
          pidAntes = await tel.evaluate(() => RD.TOUR.persona());
          await tel.reload();
          const sigue = await esperaQue(tel, () => window.RD && RD.TOUR && RD.TOUR.paso && RD.TOUR.paso() && RD.TOUR.paso().id === 'per-qr' && RD.TOUR.paso().activo, null, 15000);
          const tras = await tel.evaluate(() => ({ pid: RD.TOUR.persona(), codigo: RD.S.codigo }));
          ok(sigue && tras.pid === pidAntes && tras.codigo === PRACT, 'Al recargar la página sigue en el mismo paso («Su QR y su pase»), con la misma persona y la misma práctica');
          ultimo = 'per-qr'; tPaso = Date.now();
          continue;
        }
        if (st.id === 'alerta-intento' && !explorado) {   // «✕» → «Explorar la práctica»: se usa libre y se retoma donde iba
          explorado = true;
          await tocar(tel, await tel.$('.vg-hoja [data-vg="salir"]'), true);
          ok(await esperaQue(tel, () => /Salir de la visita guiada/.test((document.querySelector('.vg-hoja .vg-tit') || {}).textContent || '')), '«✕» pregunta: seguir, explorar o volver a la demostración');
          await tocar(tel, await tel.$('.vg-hoja [data-vg="explorar"]'), true);
          const lib2 = await esperaQue(tel, () => !RD.TOUR.activo && !document.body.classList.contains('vg-on') && [...document.querySelectorAll('.vg-b')].every(x => x.hidden));
          const mini = await texto(tel, '.vg-mini');
          ok(lib2 && /Retomar la visita guiada/.test(mini) && /Capítulo 6 de 9/.test(mini), 'Explorar: la página se usa libre y abajo queda «Retomar la visita guiada · Capítulo 6 de 9»');
          await tel.evaluate(() => { location.hash = '#/proveedor/E4/empresa'; });
          await esperaQue(tel, () => !!document.querySelector('[data-k="req-E4-SUA"]'));
          ok(/Retomar la visita guiada/.test(await texto(tel, '.vg-invita')), 'En el portal del proveedor, la tarjeta «Retomar la visita guiada»');
          await tocar(tel, await tel.$('.vg-invita'), true, true);
          ok(await esperaQue(tel, () => RD.TOUR.activo && RD.TOUR.paso().id === 'alerta-intento' && !document.querySelector('.vg-mini') && location.hash === '#/proveedor/E4/avisos'), 'Retomar: vuelve al mismo paso («Tus alertas»), en su pantalla');
          ultimo = 'alerta-intento'; tPaso = Date.now();
          continue;
        }
        if (st.id === 'sat-rechazo' || st.id === 'sat-valida' || st.id === 'exp-ine-ok') {
          // Cómo se leyó el documento que se acaba de subir (lo guarda la práctica) y lo que dice la ventana
          const v = await tel.evaluate(ine => {
            const E = RD.S.E, d = RD.D.ultimo(E, ine ? RD.TOUR.persona() : 'E4', ine ? 'INE' : 'OPINION_SAT'), r = document.querySelector('.dlg .veredicto');
            return { v: r ? (r.classList.contains('valido') ? 'valido' : r.classList.contains('observado') ? 'observado' : 'rechazado') : '', motor: d && d.ocr ? d.ocr.motor : '', ver: d && d.auto ? d.auto.veredicto : '',
              err: d && d.auto ? ((d.auto.checks.find(x => x.n === 'error') || {}).t || '') : '', hint: (document.querySelector('.dlg .proceso .hint') || {}).textContent || '', tit: document.querySelector('.vg-hoja .vg-tit').textContent };
          }, st.id === 'exp-ine-ok');
          const leido = v.motor === 'tesseract' && /Leído con OCR/.test(v.hint);
          if (st.id === 'sat-rechazo') ok(leido && v.v === 'rechazado' && v.ver === 'rechazado' && /negativ/i.test(v.err) && /no válido/.test(v.tit), 'La opinión del SAT «negativa», leída con OCR de verdad (' + v.hint + '): la validación automática la rechaza en segundos («' + v.err + '»)');
          if (st.id === 'sat-valida') ok(leido && (v.v === 'valido' || v.v === 'observado') && v.ver === v.v, 'La opinión correcta, leída con OCR (' + v.hint + '): pasa a revisión de AVBA (' + v.v + ')');
          if (st.id === 'exp-ine-ok') ok(leido && (v.v === 'valido' || v.v === 'observado') && /INE/.test(v.tit), 'La INE de muestra, leída con OCR (también el reverso; ' + v.hint + '): «' + v.tit + '»');
        }
        if (st.id === 'caseta-rojo' || st.id === 'caseta-verde') {
          await esperaQue(tel, () => !RD.TOUR.paso().bloqueado && !!document.querySelector('.resultado:not(.consultando)'), null, 8000);
          await espera(400);
          const r = await tel.evaluate(() => {
            const x = document.querySelector('.resultado:not(.consultando)'), h = document.querySelector('.vg-hoja').getBoundingClientRect();
            const ult = x && [...x.querySelectorAll('.motivos li, .grande')].pop();
            return { cls: x ? x.className : '', txt: x ? x.innerText.replace(/\s+/g, ' ') : '', libre: !!ult && ult.getBoundingClientRect().bottom <= h.top + 1, tit: document.querySelector('.vg-hoja .vg-tit').textContent };
          });
          if (st.id === 'caseta-rojo') ok(/\bmal\b/.test(r.cls) && /ACCESO NEGADO/.test(r.txt) && /Falta: Identificación oficial/.test(r.txt) && r.libre, 'La caseta: ACCESO NEGADO con el motivo («Falta: …»), y la tarjeta no tapa los motivos');
          else ok(/\bok\b/.test(r.cls) && /ACCESO PERMITIDO/.test(r.txt) && r.libre && /ahora en verde/.test(r.tit), 'El mismo QR, ahora en verde: ACCESO PERMITIDO («' + r.tit + '»)');
        }
        if (st.id === 'exp-aprobado') {
          await esperaQue(tel, () => !RD.TOUR.paso().bloqueado, null, 15000);
          const a = await tel.evaluate(() => ({ tit: document.querySelector('.vg-hoja .vg-tit').textContent, est: RD.D.estadoPersona(RD.S.E, RD.S.E.personas[RD.TOUR.persona()]).codigo, emp: RD.D.estadoEmpresa(RD.S.E, RD.S.E.empresas.E4).codigo }));
          ok(a.est === 'apto' && a.emp === 'ok' && /Apto para ingresar/.test(a.tit), 'AVBA aprobó su expediente: «' + a.tit + '» y la empresa habilitada');
        }
        if (st.id === 'vence') {                            // «¿Qué pasaría si…?»: el estatus en unos días, sin cambiar la práctica
          const segs = await tel.$$eval('.vg-hoja [data-vg="seg"]', l => l.map(x => x.textContent));
          await tocar(tel, await tel.$('.vg-hoja [data-vg="seg"][data-k="1"]'), true); await espera(300);
          const f1 = await tel.$$eval('.vg-futuro .vg-fila', l => l.map(x => x.className + ' ' + x.innerText.replace(/\s+/g, ' ')));
          await tocar(tel, await tel.$('.vg-hoja [data-vg="seg"][data-k="2"]'), true); await espera(300);
          const f2 = await tel.$$eval('.vg-futuro .vg-fila', l => l.map(x => x.className + ' ' + x.innerText.replace(/\s+/g, ' ')));
          await tocar(tel, await tel.$('.vg-hoja [data-vg="seg"][data-k="0"]'), true); await espera(300);
          const f0 = await tel.$$eval('.vg-futuro .vg-fila', l => l.map(x => x.className));
          const real = await tel.evaluate(() => ({ hoy: RD.HOY || null, est: RD.D.estadoPersona(RD.S.E, RD.S.E.personas[RD.TOUR.persona()]).codigo }));
          ok(segs.length === 3 && segs[0] === 'Hoy' && /^En \d+ días?$/.test(segs[1]) && /^En \d+ días?$/.test(segs[2]), '«¿Qué pasaría si…?»: ' + segs.join(' · '));
          ok(f1.some(x => /\baviso\b/.test(x) && /vence el/.test(x)), segs[1] + ': avisa qué vence y cuándo (' + (f1.find(x => /aviso/.test(x)) || '').replace(/^vg-fila \w+ /, '').slice(0, 90) + ')');
          ok(f2.some(x => /\bmal\b/.test(x) && /NO (habilitada|puede entrar)/.test(x)), segs[2] + ': si no lo renueva, el acceso se bloquea solo');
          ok(f0.every(x => /\bok\b/.test(x)) && !real.hoy && real.est === 'apto', 'Hoy: todo vigente; la práctica no cambió (sigue apto)');
        }
        continue;
      }
      if (Date.now() - tPaso > 100000) { ok(false, 'El paso «' + st.id + '» se quedó atorado'); break; }
      if (st.id === 'fin') break;
      if (st.bloqueado || st.trabajando || st.especial) { await espera(200); continue; }
      if (st.accion && !st.hecho) {
        let r;
        if (st.id === 'empresa-resto' || st.id === 'exp-resto') r = await tocar(tel, await tel.$('.vg-hoja [data-vg="hazlo"]'), true, false, st.id);   // «Subirlos por mí»
        else if (st.id === 'exp-induccion-hacer') {        // el examen, contestado como lo haría la persona
          for (let k = 0; k < 6; k++) { const x = await tel.$('.dlg [data-sig]'); if (!x || !await x.isVisible()) break; await tocar(tel, x, true, true); await espera(350); }
          const R = await tel.evaluate(() => RD.A.RESPUESTAS_INDUCCION);
          for (let k = 0; k < R.length; k++) { const x = await tel.$('.dlg input[name="q' + k + '"][value="' + R[k] + '"]'); if (x) await tocar(tel, await x.evaluateHandle(e => e.closest('label') || e), true, true); await espera(150); }
          r = await tocar(tel, await tel.$('.dlg [data-calificar]'), true, true);
        } else {
          const h = await tel.evaluateHandle(() => RD.TOUR.objetivo());
          const el = h.asElement();
          if (!el) { await espera(250); continue; }       // todavía no aparece (p. ej. «Listo» mientras se revisa)
          r = await tocar(tel, el, true, false, st.id);
        }
        if (r && r.cambio) continue;                       // ya cambió de paso: primero se revisa el nuevo
        if (!r || !r.libre) tapados.push(st.id + ' al tocar (' + JSON.stringify(r) + ')');
        await esperaQue(tel, (id) => { const x = RD.TOUR.paso(); return x.id !== id || x.hecho; }, st.id, 2500);
        await espera(300);
        continue;
      }
      const sig = await tel.$('.vg-hoja [data-vg="sig"]:not([disabled])');
      if (sig && await sig.isVisible()) { await tocar(tel, sig, true, false, st.id); await espera(450); }   // sólo el «Continuar» de este paso
      else await espera(250);
    }

    ok(vistos[vistos.length - 1] === 'fin' && vistos.length >= 42, 'Toda la visita con toques de verdad: ' + vistos.length + ' pasos, de «bienvenida» a «fin»');
    ok(!tapados.length, 'En ningún paso la tarjeta (ni otra cosa) tapa lo que hay que ver o tocar' + (tapados.length ? ': ' + tapados.join(' · ') : ''));
    ok(!hojasMal.length, 'La tarjeta cabe completa en la pantalla en todos los pasos y sin textos rotos' + (hojasMal.length ? ': ' + hojasMal.join(' · ') : ''));
    ok(!ladoMal.length, 'Ningún paso se sale de lado en el teléfono' + (ladoMal.length ? ': ' + ladoMal.join(', ') : ''));
    const fin = await tel.evaluate(() => {
      const h = document.querySelector('.vg-hoja');
      return { modo: h.dataset.modo, caps: h.querySelectorAll('.vg-fin > span').length, botones: [...h.querySelectorAll('[data-vg]')].map(x => x.dataset.vg), tit: h.querySelector('.vg-tit').textContent };
    });
    ok(fin.modo === 'portada' && fin.caps === 9 && ['explorar', 'repetir', 'demo'].every(x => fin.botones.includes(x)), 'El final: «' + fin.tit + '», los 9 capítulos y «Explorar», «Repetir» y «Volver a la demostración»');
    ok((await hojaBien(tel)).ok, 'El final cabe completo en el teléfono');
    const tn = notis.join(' | ');
    ok(/AVBA · Proveedores/i.test(tn) && /Documento no válido/.test(tn) && /Intento de ingreso negado/.test(tn) && /ya puede ingresar a planta/.test(tn), 'Las alertas salen como notificaciones del teléfono (' + notis.length + '): documento no válido, intento negado en caseta y «ya puede ingresar»');
    ok(!peticiones.some(x => x.includes(PRACT)), 'Nada de la práctica se mandó al servidor (' + peticiones.length + ' consultas a sala.php, ninguna con ' + PRACT + ')');

    // «Volver a la demostración»: la sala que el equipo tenía, sin nada de la práctica
    await tocar(tel, await tel.$('.vg-hoja [data-vg="demo"]'), true);
    ok(await esperaQue(tel, s => window.RD && RD.S && RD.S.codigo === s && !!RD.S.E && !!document.querySelector('.perfiles'), SALA, 15000), '«Volver a la demostración» abre la sala que el equipo tenía (' + SALA + ')');
    const real = await tel.evaluate(() => ({ practica: RD.S.practica(), activo: !!(RD.TOUR && RD.TOUR.activo), docsE4: Object.values(RD.S.E.docs).filter(d => d.owner === 'E4').length, invita: (document.querySelector('.vg-invita') || {}).getAttribute && document.querySelector('.vg-invita').getAttribute('href'), ind: document.querySelector('#sala-txt').textContent }));
    ok(!real.practica && !real.activo && real.docsE4 === 0 && /Sala [A-Z2-9]{4}/.test(real.ind), 'En la sala de la demostración no quedó nada de la práctica (el proveedor nuevo sigue sin documentos) y la visita no arranca sola');
    ok(/^app\.html\?tour=nueva&planta=Planta%20de%20prueba/.test(real.invita || ''), 'Su pantalla de perfiles invita a la visita guiada (abre otra práctica)');
    await tel.evaluate(() => { location.hash = '#/proveedor/E4'; });
    await esperaQue(tel, () => !!document.querySelector('.kpis'));
    const enResumen = !!(await tel.$('.vg-invita'));
    await tel.evaluate(() => { location.hash = '#/proveedor/E4/empresa'; });
    await esperaQue(tel, () => !!document.querySelector('[data-k="req-E4-CSF"]'));
    ok(enResumen && !(await tel.$('.vg-invita')), 'En la sala de la demostración, el portal del proveedor nuevo invita a la visita sólo en su resumen');
    await tocar(tel, await tel.$('#perfil-btn'), true);
    await esperaQue(tel, () => !!document.querySelector('.menu-perfiles'));
    const menu = await tel.evaluate(() => { const a = document.querySelector('.menu-perfiles a'); return a ? { t: a.innerText.replace(/\s+/g, ' '), href: a.getAttribute('href'), vg: a.classList.contains('vg-menu') } : null; });
    ok(!!menu && menu.vg && /Visita guiada/.test(menu.t) && /tour=nueva/.test(menu.href), 'El menú de perfiles empieza con «🧭 Visita guiada»');
    await tel.context().close();

    // ══════════════ 2. En una computadora: en automático, el índice y el teclado ══════════════
    const pc = await equipo(b, 'computadora', 1280, 800, false, SALA);
    await pc.goto(B + 'app.html?tour=nueva');
    ok(await esperaQue(pc, () => window.RD && RD.TOUR && RD.TOUR.paso && RD.TOUR.paso() && RD.TOUR.paso().id === 'bienvenida', null, 15000), 'Computadora: la visita abre con su portada');
    const P1 = await pc.evaluate(() => RD.S.codigo);
    ok(await pc.evaluate(() => RD.S.E.planta.nombre) === 'Planta Monterrey (demo)', 'Sin planta, la práctica usa una de ejemplo');
    await pc.evaluate(() => { RD.TOUR.ritmo = 10; });   // la misma reproducción, más rápida para la prueba
    await tocar(pc, await pc.$('.vg-hoja [data-vg="auto-comenzar"]'), false);
    const auto = [];
    const t0 = Date.now();
    let ultimoAuto = null;
    while (Date.now() - t0 < 240000) {
      const st = await paso(pc);
      if (st && st.id !== ultimoAuto) { ultimoAuto = st.id; auto.push(st.id); }
      if (st && st.id === 'fin') break;
      await espera(150);
    }
    const finAuto = await pc.evaluate(() => { const E = RD.S.E, pid = RD.TOUR.persona(); return { est: pid ? RD.D.estadoPersona(E, E.personas[pid]).codigo : '', emp: RD.D.estadoEmpresa(E, E.empresas.E4).codigo, induccion: pid ? RD.D.estadoDoc(E, RD.D.ultimo(E, pid, 'INDUCCION')).c : '' }; });
    ok(auto[auto.length - 1] === 'fin' && auto.length >= 35, '«Verla en automático» llega sola hasta el final (' + auto.length + ' pasos en ' + Math.round((Date.now() - t0) / 1000) + ' s con ritmo ×10)');
    ok(finAuto.est === 'apto' && finAuto.emp === 'ok' && /vigente/.test(finAuto.induccion), 'En automático también se hace todo: la persona apta, la empresa habilitada y la inducción contestada');
    ok(['sat-rechazo', 'caseta-rojo', 'caseta-verde', 'vence'].every(x => auto.includes(x)), 'Pasa por el rechazo automático, la caseta en rojo, la caseta en verde y «¿Qué pasaría si…?»');

    // «Repetir la visita»: otra práctica, desde cero (la anterior se borra del equipo)
    await tocar(pc, await pc.$('.vg-hoja [data-vg="repetir"]'), false);
    ok(await esperaQue(pc, p1 => window.RD && RD.TOUR && RD.TOUR.paso && RD.TOUR.paso() && RD.TOUR.paso().id === 'bienvenida' && RD.S.codigo !== p1, P1, 15000), '«Repetir la visita» abre otra práctica desde cero');
    const rep = await pc.evaluate(p1 => ({ vieja: localStorage.getItem('rdemo_local_' + p1), docs: Object.values(RD.S.E.docs).filter(d => d.owner === 'E4').length, sala: localStorage.getItem('rdemo_sala') }), P1);
    ok(rep.vieja === null && rep.docs === 0 && rep.sala === SALA, 'La práctica anterior se borra del equipo, la nueva empieza sin documentos y la sala de la demostración sigue igual');
    await tocar(pc, await pc.$('.vg-hoja [data-vg="comenzar"]'), false);
    await esperaQue(pc, () => RD.TOUR.paso().id === 'correo');
    await espera(900);                                     // que la tarjeta termine de entrar
    // El índice: los 9 capítulos; el 8 se prepara solo
    await tocar(pc, await pc.$('.vg-hoja [data-vg="indice"]'), false);
    await esperaQue(pc, () => document.querySelectorAll('.vg-indice [data-vg="cap"]').length === 9);
    await espera(500);
    const ind = await pc.evaluate(() => [...document.querySelectorAll('.vg-indice [data-vg="cap"]')].map(x => x.innerText.replace(/\s+/g, ' ')));
    const cabeInd = await pc.evaluate(() => { const c = document.querySelector('.vg-hoja .vg-cont'); return c.scrollHeight <= c.clientHeight + 1; });
    ok(ind.length === 9 && /1\. La invitación/.test(ind[0]) && /Aquí/.test(ind[0]) && /9\. Mantente al día/.test(ind[8]) && cabeInd, 'El índice: los 9 capítulos sin desplazar, con «Aquí» en el de ahora');
    await tocar(pc, await pc.$('.vg-indice [data-vg="cap"][data-c="7"]'), false);
    ok(await esperaQue(pc, () => RD.TOUR.paso().id === 'caseta-verde' && !RD.TOUR.paso().bloqueado && !!document.querySelector('.resultado.ok'), null, 15000), 'Saltar al capítulo 8 prepara la práctica (documentos y expediente aprobados) y la caseta da verde');
    ok(/ACCESO PERMITIDO/.test(await texto(pc, '.resultado.ok')), 'En la caseta: ACCESO PERMITIDO');
    // El teclado: → sigue, ← regresa, Esc minimiza
    await pc.keyboard.press('ArrowRight');
    ok(await esperaQue(pc, () => RD.TOUR.paso().id === 'planta-ve' && location.hash === '#/planta/accesos'), '→ pasa al siguiente paso («La planta lo ve todo»)');
    ok((await objetivoLibre(pc) || {}).libre, 'En la computadora la tarjeta tampoco tapa lo resaltado');
    await pc.keyboard.press('ArrowLeft');
    ok(await esperaQue(pc, () => RD.TOUR.paso().id === 'caseta-verde'), '← regresa al paso anterior');
    await espera(600);
    await pc.keyboard.press('Escape');
    ok(await esperaQue(pc, () => RD.TOUR.paso().minimizado && document.querySelector('.vg-hoja').hidden && /Visita guiada/.test((document.querySelector('.vg-mini') || {}).innerText || '')), 'Esc la minimiza: queda el botón «Visita guiada» abajo');
    await tocar(pc, await pc.$('.vg-mini'), false);
    ok(await esperaQue(pc, () => !RD.TOUR.paso().minimizado && !document.querySelector('.vg-hoja').hidden && RD.TOUR.paso().id === 'caseta-verde'), 'Tocarlo la regresa al mismo paso');
    ok(await sinLado(pc), 'Nada se sale de lado en la computadora');
    await pc.context().close();
  } catch (e) {
    fallas++;
    console.log('FALLA ' + (e && e.stack || e));
  } finally {
    await b.close();
  }
  console.log(fallas ? '\n' + fallas + ' falla(s)' : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
