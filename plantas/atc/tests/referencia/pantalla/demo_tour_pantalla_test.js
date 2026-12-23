// VISITA GUIADA de la demo de revisión documental (demo/documental/js/rd-tour.js). Pedido del usuario: «una visita guiada
// interactiva… desde que un proveedor se da de alta… hasta el final de su trayectoria. Una manera de explicarle al cliente qué
// es lo que tiene que hacer, cuáles son las alertas que salen, cómo lo puede solucionar… muy visual… los colores de AVBA…
// súper elegante… algo similar al iOS… y no sea fácil perdernos en el sitio». Con datos inventados:
//  · La portada abre una PRÁCTICA nueva («VG…», sólo en este equipo): la sala de la demostración que el equipo ya tenía no
//    cambia y al servidor no se manda nada con el código de la práctica.
//  · En un teléfono (390 px), los 43 pasos con toques de verdad: lo resaltado se ve (si no cabe, su parte de arriba) y la
//    tarjeta no lo tapa; lo demás de la página no se puede tocar; la opinión del SAT y la INE se leen con el OCR de verdad
//    (la «negativa» la rechaza la validación automática); las notificaciones salen como en el iPhone; la caseta niega el
//    acceso con el motivo, todavía «Sin fotografía» («Su foto no la subes tú: la toma la caseta») y, al final, el mismo QR da
//    ACCESO PERMITIDO con su primera fotografía («Tomada ahora»: después, el guardia compara el rostro); la portada lo anuncia
//    (su 5.ª fila); «¿Qué pasaría si…?» en unos días. Ninguna tarjeta pasa de 25 palabras ni dice «Face ID», «facial» o
//    «reconoce»; el portal y el tablero nunca enseñan el retrato. Nada se sale de lado.
//  · Recargar la página sigue en el mismo paso; «Explorar» deja usar la práctica y «Retomar» regresa al paso; «Volver a la
//    demostración» regresa a la sala que el equipo tenía, sin cambios.
//  · En una computadora (1280 px): «Verla en automático» de principio a fin (más rápida con RD.TOUR.ritmo), «Repetir la
//    visita» con otra práctica, el índice salta al capítulo 8 (la práctica se prepara sola: verde en la caseta), las flechas
//    del teclado y Esc.
//  · En una sala de la demostración la visita no arranca sola: la invitan el menú y la pantalla de perfiles.
//  · El motor (js/rd-tour.js): la práctica se crea en la misma carga (una sola vez app.html), el guion se elige con &guion=
//    (aquí siempre el del contratista: así no depende de cuál sea el principal) y &cap= arranca en un capítulo; ninguna
//    notificación encima de lo resaltado, de la tarjeta ni del resultado (en el teléfono, una a la vez); «Desliza para ver
//    más»; el teclado no se escapa detrás del velo; si la pantalla cambia por fuera, regresa a la del paso; en la computadora
//    y en el teléfono horizontal la tarjeta va como panel a la derecha; el cierre con «Hablemos de su planta» (mailto) y
//    «Compartir con mi equipo»; dos pestañas («Seguir aquí»); el esqueleto del guion de la planta.
const { chromium } = require('playwright');
const B = process.env.DEMO_URL || 'http://localhost:8794/demo/documental/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const espera = ms => new Promise(r => setTimeout(r, ms));
const api = async cuerpo => (await fetch(B + 'sala.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) })).json();

const peticiones = [];          // todo lo que va a sala.php (la práctica no debe ir)
const notis = [];               // cada notificación que salió (como en el iPhone)
const choques = [];             // una notificación encima de lo resaltado, de la tarjeta o del resultado; o más de una en el teléfono
async function equipo(b, nombre, ancho, alto, movil, sala) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: alto }, timezoneId: 'America/Mexico_City', deviceScaleFactor: 1, isMobile: !!movil, hasTouch: !!movil });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  await ctx.exposeBinding('__choque', (src, t) => { choques.push(nombre + ': ' + t); });
  // La sala de la demostración que este equipo ya tenía (la visita no debe cambiarla)
  if (sala) await ctx.addInitScript(s => { try { if (!localStorage.getItem('rdemo_sala')) localStorage.setItem('rdemo_sala', s); } catch (e) { /* nada */ } }, sala);
  await ctx.exposeBinding('__noti', (src, t) => { notis.push(t); });
  await ctx.addInitScript(() => {
    new MutationObserver(l => { for (const m of l) for (const n of m.addedNodes) if (n.classList && n.classList.contains('vg-noti')) window.__noti(n.textContent.replace(/\s+/g, ' ')); })
      .observe(document, { childList: true, subtree: true });
    // Cada 200 ms: ninguna notificación (ya acomodada) encima de la tarjeta, de la parte de arriba de lo resaltado ni de lo principal
    // del resultado de la caseta; en el teléfono, a lo más una a la vez.
    const cruza = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2;
    let ultimo = '';
    setInterval(() => {
      try {
        const T = window.RD && RD.TOUR; if (!T || !T.activo) return;
        const ns = [...document.querySelectorAll('.vg-notis:not(.espera) .vg-noti:not(.sale)')].filter(n => Date.now() - (n.__t || (n.__t = Date.now())) > 650);
        if (!ns.length) return;
        const id = T.paso() ? T.paso().id : '';
        const quejas = [];
        if (innerWidth <= 560 && document.querySelectorAll('.vg-noti:not(.sale)').length > 1) quejas.push('más de una a la vez');
        const prot = [];
        const h = document.querySelector('.vg-hoja'); if (h && !h.hidden) prot.push(['la tarjeta', h.getBoundingClientRect()]);
        const o = T.objetivo(); if (o) { const q = o.getBoundingClientRect(); prot.push(['lo resaltado', { left: q.left, right: q.right, top: q.top, bottom: Math.min(q.bottom, q.top + 48) }]); }
        for (const e of document.querySelectorAll('.resultado .grande, .resultado .ico')) prot.push(['el resultado', e.getBoundingClientRect()]);
        for (const n of ns) { const r = n.getBoundingClientRect(); for (const [que, x] of prot) if (cruza(r, x)) quejas.push('encima de ' + que); }
        const t = quejas.length ? id + ' (' + [...new Set(quejas)].join(', ') + ')' : '';
        if (t && t !== ultimo) window.__choque(t);
        ultimo = t;
      } catch (e) { /* nada */ }
    }, 200);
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

// Toca como una persona: en el centro del elemento, y sólo si ahí está él (no la tarjeta, un aviso ni el velo). «sel» es un selector
// (o una función que regresa el elemento): se vuelve a buscar en cada intento, así un nodo que se volvió a pintar no se pierde. Con
// «paso», sólo si la visita sigue en ese paso y está lista (RD.TOUR.listo()); si ya cambió, no toca: el botón sería del siguiente.
async function tocar(p, sel, movil, conScroll, paso) {
  const buscar = async () => (typeof sel === 'string' ? p.$(sel) : typeof sel === 'function' ? (await sel()) : sel);
  let pt = null, el = null, primero = true;
  const t0 = Date.now();
  while (Date.now() - t0 < 8000) {
    el = await buscar().catch(() => null);
    if (el && el.asElement) el = el.asElement();
    if (!el) { pt = { no: 1 }; await espera(200); continue; }
    if (conScroll && primero) { primero = false; await el.evaluate(e => e.scrollIntoView({ block: 'center' })).catch(() => {}); }   // dentro de una ventana, como lo haría la persona
    pt = await el.evaluate(async (e, paso) => {
      const T = RD.TOUR;
      if (paso && (T.paso().id !== paso)) return { cambio: 1 };
      if (paso && !T.listo()) return { espera: 1 };
      if (!e.isConnected) return { no: 1 };
      const r0 = e.getBoundingClientRect();                // una persona no toca algo que todavía se está moviendo (la tarjeta al entrar)
      await new Promise(res => requestAnimationFrame(() => requestAnimationFrame(res)));
      if (paso && T.paso().id !== paso) return { cambio: 1 };
      if (!e.isConnected) return { no: 1 };
      const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + Math.min(r.height / 2, 30);
      if (Math.abs(r.top - r0.top) > 1 || Math.abs(r.left - r0.left) > 1) return { mueve: 1 };
      if (r.width < 2 || r.height < 2 || x < 0 || y < 0 || x > innerWidth || y > innerHeight) return { fuera: 1 };
      const a = document.elementFromPoint(x, y);
      return { x, y, libre: !!a && (a === e || e.contains(a)), encima: a ? String(a.className || a.tagName).slice(0, 40) : '' };
    }, paso || '').catch(() => ({ no: 1 }));
    if (pt.libre || pt.cambio) break;
    await espera(200);
  }
  if (!pt || !pt.libre) return pt || {};
  if (movil) await p.touchscreen.tap(pt.x, pt.y); else await p.mouse.click(pt.x, pt.y);
  return pt;
}
const objetivoH = p => () => p.evaluateHandle(() => RD.TOUR.objetivo());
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
// El texto de la tarjeta (sin el título ni «Para la planta»): sus palabras (a lo más 25, como en la visita de la planta) y que no diga
// «Face ID», «facial» ni «reconoce» (la verificación del rostro: el guardia compara). Sólo si la visita sigue en ese paso y la tarjeta
// está lista (RD.TOUR.listo(), como la mide la visita de la planta: no cuenta la espera «AVBA está revisando…» ni una vista especial
// —el índice, «¿Salir?»—); se queda con lo más largo que se vio de cada paso (su texto cambia con lo que pasa).
const palabras = {}, conFace = [];
async function medirTarjeta(p, id) {
  const m = await p.evaluate(() => { const h = document.querySelector('.vg-hoja'), x = RD.TOUR.paso(); return { id: x ? x.id : '', listo: !!(x && x.listo), tx: h ? ((h.querySelector('.vg-txt') || {}).innerText || '') : '', todo: h && !h.hidden ? h.innerText : '' }; }).catch(() => null);
  if (!m || m.id !== id || !m.listo) return;
  palabras[id] = Math.max(palabras[id] || 0, m.tx.split(/\s+/).filter(Boolean).length);
  if ((/face\s*-?\s*id/i.test(m.todo) || /facial|reconoc/i.test(m.todo)) && !conFace.includes(id)) conFace.push(id);
}
// Mientras «AVBA está revisando…» (la revisora de AVBA «en otro equipo»), la tarjeta dice el texto de la espera: también de 25
// palabras o menos
const esperas = {};
async function medirEspera(p, id) {
  if (id in esperas) return;
  const w = await p.evaluate(() => { const h = document.querySelector('.vg-hoja'), t = h && h.querySelector('.vg-tit'); return t && /AVBA está revisando/.test(t.textContent) ? ((h.querySelector('.vg-txt') || {}).innerText || '') : null; }).catch(() => null);
  if (w) esperas[id] = w.split(/\s+/).filter(Boolean).length;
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
    ok(/app\.html\?tour=nueva/.test(hrefVg) && /planta=Planta%20de%20prueba/.test(hrefVg), 'La portada trae la tarjeta «Visita guiada» con su QR (cada quien en su teléfono): ' + hrefVg.replace(/^.*\//, ''));
    ok(/visita guiada/i.test(await texto(tel, '#vg-ir')), 'Arriba, el botón de la visita guiada');
    // El camino del contratista (el guion que esta prueba recorre), con la planta de la sala
    const docs = [];
    tel.on('request', r => { if (r.resourceType() === 'document') docs.push(r.url()); });
    await tel.goto(B + 'app.html?tour=nueva&guion=contratista&planta=' + encodeURIComponent('Planta de prueba (demo)'));
    ok(await esperaQue(tel, () => window.RD && RD.TOUR && RD.TOUR.paso && RD.TOUR.paso() && RD.TOUR.paso().id === 'bienvenida', null, 15000), 'La visita empieza con su portada');
    const PRACT = await tel.evaluate(() => RD.S.codigo);
    const url0 = tel.url();
    ok(/^VG[A-Z0-9]{5}$/.test(PRACT) && /[?&]sala=VG[A-Z0-9]{5}&tour=1&guion=contratista#\/proveedor\/E4$/.test(url0), 'Abre una práctica nueva (' + PRACT + ') en el portal del proveedor: ' + url0.replace(/^.*\//, ''));
    ok(docs.filter(u => /app\.html/.test(u)).length === 1, 'La práctica se crea en la misma carga: app.html se pidió una sola vez (' + docs.filter(u => /app\.html/.test(u)).length + ')');
    ok(await tel.evaluate(() => RD.TOUR.guion()) === 'contratista', 'El guion: «contratista» (&guion=contratista)');
    ok(await tel.evaluate(() => RD.S.E.planta.nombre) === 'Planta de prueba (demo)', 'La práctica lleva el nombre de la planta de la sala');
    ok(await tel.evaluate(() => localStorage.getItem('rdemo_sala')) === SALA, 'La sala de la demostración del equipo no cambia');
    ok(/Visita guiada/.test(await texto(tel, '#sala')), 'Arriba dice «Visita guiada» (no el código de una sala)');
    await espera(900);                                     // que termine de subir (su animación)
    const port = await tel.evaluate(() => {
      const h = document.querySelector('.vg-hoja'), img = h.querySelector('.vg-logo img');
      return { modo: h.dataset.modo, tit: h.querySelector('.vg-tit').textContent, filas: h.querySelectorAll('.vg-lista li').length, logo: !!img && img.complete && img.naturalWidth > 0, botones: [...h.querySelectorAll('[data-vg]')].map(x => x.dataset.vg),
        caseta: ((h.querySelector('.vg-lista li:nth-child(5) small') || {}).textContent || '').replace(/\s+/g, ' ') };
    });
    ok(port.modo === 'portada' && port.tit === 'El camino del proveedor' && port.filas === 5 && port.logo, 'Portada: «El camino del proveedor», el logo de AVBA y 5 cosas que va a ver');
    ok(port.filas === 5 && /el guardia compara el rostro/.test(port.caseta), 'Su 5.ª fila, «La caseta», anuncia la verificación del rostro: «' + port.caseta + '»');
    await medirTarjeta(tel, 'bienvenida');
    ok(['comenzar', 'auto-comenzar', 'explorar'].every(x => port.botones.includes(x)), 'Con «Comenzar», «Verla en automático» y «Ahora no: explorar por mi cuenta»');
    ok((await hojaBien(tel)).ok && await sinLado(tel), 'La portada cabe en el teléfono (390 px) y nada se sale de lado');
    await tocar(tel, '.vg-hoja [data-vg="comenzar"]', true);

    const vistos = [], tapados = [], hojasMal = [], ladoMal = [];
    // Pasos en los que la página es el portal del proveedor o el tablero de la planta: ahí no se ve ninguna fotografía de una persona
    // (usan sus iniciales: M.avatar; sólo la caseta enseña su retrato, M.retrato)
    const SIN_RETRATO = ['per-estatus', 'per-qr', 'planta-ve'], retratos = {};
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
        await medirTarjeta(tel, st.id); await medirEspera(tel, st.id);
        if (SIN_RETRATO.includes(st.id)) retratos[st.id] = await tel.evaluate(() => document.querySelectorAll('.retrato').length);
        if (st.id === 'semaforo') {                         // el teclado no se escapa detrás del velo: la pantalla y la barra quedan «inert», salvo lo resaltado
          const ine = await tel.evaluate(() => { const o = RD.TOUR.objetivo(), m = document.querySelector('#main'); let x = o; while (x && x !== m && !x.inert) x = x.parentElement; return { barra: document.querySelector('header.top').inert, objLibre: !!o && x === m && !m.inert, hermano: [...m.querySelectorAll('.tabs, .kpis')].every(e => !!e.closest('[inert]')), dialog: document.querySelector('.vg-hoja').getAttribute('role') + '/' + document.querySelector('.vg-hoja').getAttribute('aria-modal') }; });
          ok(ine.barra && ine.objLibre && ine.hermano && ine.dialog === 'dialog/true', 'Con el velo, la barra y lo demás de la pantalla quedan «inert» (el teclado no se escapa); lo resaltado no; la tarjeta es un diálogo modal');
        }
        if (st.id === 'consejos') {                         // «Hay más»: el degradado y «Desliza para ver más»
          const m0 = await tel.evaluate(() => { const c = document.querySelector('.vg-hoja .vg-cont'); return { mas: document.querySelector('.vg-hoja').classList.contains('mas'), pild: !!document.querySelector('.vg-hoja .vg-mas button'), sobra: c.scrollHeight - c.clientHeight, top: c.scrollTop }; });
          if (m0.sobra > 4) {
            await tocar(tel, '.vg-hoja .vg-mas button', true);
            await espera(700);
            const m1 = await tel.evaluate(() => document.querySelector('.vg-hoja .vg-cont').scrollTop);
            ok(m0.mas && m0.pild && m1 > m0.top, '«Consejos» no cabe: la tarjeta lo dice («Desliza para ver más») y al tocarlo se desliza (' + m0.sobra + ' px de más)');
          } else ok(true, '«Consejos» cabe completo en la tarjeta');
        }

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
          await tocar(tel, '.vg-hoja [data-vg="indice"]', true);
          await esperaQue(tel, () => document.querySelectorAll('.vg-indice [data-vg="cap"]').length === 9);
          await espera(500);
          const ix = await tel.evaluate(() => { const c = document.querySelector('.vg-hoja .vg-cont'); return { cabe: c.scrollHeight <= c.clientHeight + 1, aqui: (document.querySelector('.vg-indice .act-fila') || {}).innerText || '' }; });
          ok(ix.cabe && (await hojaBien(tel)).ok && /2\. Tu portal/.test(ix.aqui) && /Aquí/.test(ix.aqui), 'Teléfono: el índice muestra los 9 capítulos sin desplazar, con «Aquí» en «2. Tu portal»');
          await tocar(tel, '.vg-hoja [data-vg="volver-paso"]', true);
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
          await tocar(tel, '.vg-hoja [data-vg="salir"]', true);
          ok(await esperaQue(tel, () => /Salir de la visita guiada/.test((document.querySelector('.vg-hoja .vg-tit') || {}).textContent || '')), '«✕» pregunta: seguir, explorar o volver a la demostración');
          await tocar(tel, '.vg-hoja [data-vg="explorar"]', true);
          const lib2 = await esperaQue(tel, () => !RD.TOUR.activo && !document.body.classList.contains('vg-on') && [...document.querySelectorAll('.vg-b')].every(x => x.hidden));
          const mini = await texto(tel, '.vg-mini');
          ok(lib2 && /Retomar la visita guiada/.test(mini) && /Capítulo 6 de 9/.test(mini), 'Explorar: la página se usa libre y abajo queda «Retomar la visita guiada · Capítulo 6 de 9»');
          await tel.evaluate(() => { location.hash = '#/proveedor/E4/empresa'; });
          await esperaQue(tel, () => !!document.querySelector('[data-k="req-E4-SUA"]'));
          ok(/Retomar la visita guiada/.test(await texto(tel, '.vg-invita')), 'En el portal del proveedor, la tarjeta «Retomar la visita guiada»');
          await tocar(tel, '.vg-invita', true, true);
          ok(await esperaQue(tel, () => RD.TOUR.activo && RD.TOUR.paso().id === 'alerta-intento' && !document.querySelector('.vg-mini') && location.hash === '#/proveedor/E4/avisos'), 'Retomar: vuelve al mismo paso («Tus alertas»), en su pantalla');
          ultimo = 'alerta-intento'; tPaso = Date.now();
          continue;
        }
        if (st.id === 'sat-rechazo' || st.id === 'sat-valida' || st.id === 'exp-ine-ok') {
          // Cómo se leyó el documento que se acaba de subir (lo guarda la práctica) y lo que dice la ventana: se lee en ESE paso
          await esperaQue(tel, id => RD.TOUR.paso().id === id && RD.TOUR.listo() && !!document.querySelector('.dlg .veredicto'), st.id, 8000);
          const v = await tel.evaluate(ine => {
            const E = RD.S.E, d = RD.D.ultimo(E, ine ? RD.TOUR.persona() : 'E4', ine ? 'INE' : 'OPINION_SAT'), r = document.querySelector('.dlg .veredicto');
            return { v: r ? (r.classList.contains('valido') ? 'valido' : r.classList.contains('observado') ? 'observado' : 'rechazado') : '', motor: d && d.ocr ? d.ocr.motor : '', ver: d && d.auto ? d.auto.veredicto : '',
              err: d && d.auto ? ((d.auto.checks.find(x => x.n === 'error') || {}).t || '') : '', hint: (document.querySelector('.dlg .proceso .hint') || {}).textContent || '', tit: document.querySelector('.vg-hoja .vg-tit').textContent };
          }, st.id === 'exp-ine-ok');
          const leido = v.motor === 'tesseract' && /Leído con OCR/.test(v.hint);
          await medirTarjeta(tel, st.id);                    // su texto, ya con el veredicto
          if (st.id === 'sat-rechazo') {
            ok(leido && v.v === 'rechazado' && v.ver === 'rechazado' && /negativ/i.test(v.err) && /no válido/.test(v.tit), 'La opinión del SAT «negativa», leída con OCR de verdad (' + v.hint + '): la validación automática la rechaza en segundos («' + v.err + '»)');
            const m = await tel.evaluate(() => ({ m: RD.TOUR.medicion('OPINION_SAT'), s: RD.TOUR.segundos(RD.TOUR.medicion('OPINION_SAT')) }));
            ok(!!m.m && m.m.ocr && m.m.ms > 0 && m.m.veredicto === 'rechazado' && /^\d+\.\d s$/.test(m.s), 'El tiempo medido de verdad, del toque al veredicto con el OCR: ' + m.s + ' (RD.TOUR.medicion)');
          }
          if (st.id === 'sat-valida') ok(leido && (v.v === 'valido' || v.v === 'observado') && v.ver === v.v, 'La opinión correcta, leída con OCR (' + v.hint + '): pasa a revisión de AVBA (' + v.v + ')');
          if (st.id === 'exp-ine-ok') ok(leido && (v.v === 'valido' || v.v === 'observado') && /INE/.test(v.tit), 'La INE de muestra, leída con OCR (también el reverso; ' + v.hint + '): «' + v.tit + '»');
        }
        if (st.id === 'caseta-rojo' || st.id === 'caseta-verde') {
          await esperaQue(tel, () => !RD.TOUR.paso().bloqueado && !!document.querySelector('.resultado:not(.consultando)'), null, 8000);
          await espera(400);
          const r = await tel.evaluate(() => {
            const x = document.querySelector('.resultado:not(.consultando)'), hh = document.querySelector('.vg-hoja'), h = hh.getBoundingClientRect();
            const ult = x && [...x.querySelectorAll('.motivos li, .grande')].pop();
            // La verificación del rostro: el marco de su fotografía (con su letrero) y lo que se le dice al guardia (su «em»), arriba de
            // la tarjeta y sin que nada los tape
            const f = x && x.querySelector('.res-foto'), em = x && x.querySelector('.quien em'), eb = em ? em.getBoundingClientRect() : null;
            const a = eb ? document.elementFromPoint(eb.left + eb.width / 2, eb.top + eb.height / 2) : null;
            return { cls: x ? x.className : '', txt: x ? x.innerText.replace(/\s+/g, ' ') : '', libre: !!ult && ult.getBoundingClientRect().bottom <= h.top + 1, tit: hh.querySelector('.vg-tit').textContent,
              foto: f ? f.dataset.foto : '', marco: f ? ((f.querySelector('small') || {}).textContent || '') : '', emTx: em ? em.textContent.replace(/\s+/g, ' ').trim() : '',
              fotoLibre: !!f && f.getBoundingClientRect().bottom <= h.top + 1, emLibre: !!eb && eb.bottom <= h.top + 1 && !!a && (a === em || em.contains(a)),
              hoja: ((hh.querySelector('.vg-txt') || {}).innerText || '').replace(/\s+/g, ' ').trim() };
          });
          await medirTarjeta(tel, st.id);                    // su texto, ya con el resultado
          if (st.id === 'caseta-rojo') {
            ok(/\bmal\b/.test(r.cls) && /ACCESO NEGADO/.test(r.txt) && /Falta: Identificación oficial/.test(r.txt) && r.libre, 'La caseta: ACCESO NEGADO con el motivo («Falta: …»), y la tarjeta no tapa los motivos');
            ok(r.foto === 'sin' && /Sin fotografía/.test(r.marco) && /Su fotografía se toma en su primer ingreso/.test(r.emTx) && r.fotoLibre && r.emLibre,
              'Todavía sin fotografía (nunca ha entrado): el marco «' + r.marco + '» y «' + r.emTx + '», arriba de la tarjeta y sin taparse');
            ok(/Su foto no la subes tú: la toma la caseta/.test(r.hoja), 'La tarjeta lo explica: «' + r.hoja + '»');
          } else {
            ok(/\bok\b/.test(r.cls) && /ACCESO PERMITIDO/.test(r.txt) && r.libre && /ahora en verde/.test(r.tit), 'El mismo QR, ahora en verde: ACCESO PERMITIDO («' + r.tit + '»)');
            ok(r.foto === 'primera' && /Tomada ahora/.test(r.marco) && /Primera vez: se tomó su fotografía/.test(r.emTx) && r.fotoLibre && r.emLibre,
              'Su primer ingreso: el marco «' + r.marco + '» y «' + r.emTx + '», arriba de la tarjeta y sin taparse');
            ok(/En su primer ingreso la caseta le toma su fotografía; después, el guardia compara el rostro/.test(r.hoja), 'La tarjeta: «' + r.hoja + '»');
          }
        }
        if (st.id === 'exp-aprobado') {
          await esperaQue(tel, () => !RD.TOUR.paso().bloqueado, null, 15000);
          const a = await tel.evaluate(() => ({ tit: document.querySelector('.vg-hoja .vg-tit').textContent, est: RD.D.estadoPersona(RD.S.E, RD.S.E.personas[RD.TOUR.persona()]).codigo, emp: RD.D.estadoEmpresa(RD.S.E, RD.S.E.empresas.E4).codigo }));
          ok(a.est === 'apto' && a.emp === 'ok' && /Apto para ingresar/.test(a.tit), 'AVBA aprobó su expediente: «' + a.tit + '» y la empresa habilitada');
          await medirTarjeta(tel, st.id);                    // su texto, ya aprobado
        }
        if (st.id === 'vence') {                            // «¿Qué pasaría si…?»: el estatus en unos días, sin cambiar la práctica
          const segs = await tel.$$eval('.vg-hoja [data-vg="seg"]', l => l.map(x => x.textContent));
          await tocar(tel, '.vg-hoja [data-vg="seg"][data-k="1"]', true); await espera(300);
          const f1 = await tel.$$eval('.vg-futuro .vg-fila', l => l.map(x => x.className + ' ' + x.innerText.replace(/\s+/g, ' ')));
          await tocar(tel, '.vg-hoja [data-vg="seg"][data-k="2"]', true); await espera(300);
          const f2 = await tel.$$eval('.vg-futuro .vg-fila', l => l.map(x => x.className + ' ' + x.innerText.replace(/\s+/g, ' ')));
          await tocar(tel, '.vg-hoja [data-vg="seg"][data-k="0"]', true); await espera(300);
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
      if (st.bloqueado || st.trabajando || st.especial || !st.listo) { if (st.bloqueado) await medirEspera(tel, st.id); await espera(200); continue; }
      await medirTarjeta(tel, st.id);                        // antes de dejar el paso: su texto ya con lo que pasó
      if (st.accion && !st.hecho) {
        let r;
        if (st.id === 'empresa-resto' || st.id === 'exp-resto') r = await tocar(tel, '.vg-hoja [data-vg="hazlo"]', true, false, st.id);   // «Subirlos por mí»
        else if (st.id === 'exp-induccion-hacer') {        // el examen, contestado como lo haría la persona
          for (let k = 0; k < 6; k++) { const x = await tel.$('.dlg [data-sig]'); if (!x || !await x.isVisible()) break; await tocar(tel, x, true, true); await espera(350); }
          const R = await tel.evaluate(() => RD.A.RESPUESTAS_INDUCCION);
          for (let k = 0; k < R.length; k++) { const x = await tel.$('.dlg input[name="q' + k + '"][value="' + R[k] + '"]'); if (x) await tocar(tel, await x.evaluateHandle(e => e.closest('label') || e), true, true); await espera(150); }
          r = await tocar(tel, '.dlg [data-calificar]', true, true);
        } else {
          const h = await tel.evaluateHandle(() => RD.TOUR.objetivo());
          if (!h.asElement()) { await espera(250); continue; }   // todavía no aparece (p. ej. «Listo» mientras se revisa)
          r = await tocar(tel, objetivoH(tel), true, false, st.id);
        }
        if (r && (r.cambio || r.espera)) continue;         // ya cambió de paso (o todavía no está lista): primero se revisa
        if (!r || !r.libre) tapados.push(st.id + ' al tocar (' + JSON.stringify(r) + ')');
        await esperaQue(tel, (id) => { const x = RD.TOUR.paso(); return x.id !== id || x.hecho; }, st.id, 2500);
        await espera(300);
        continue;
      }
      const sig = await tel.$('.vg-hoja [data-vg="sig"]:not([disabled])');
      if (sig && await sig.isVisible()) { await tocar(tel, '.vg-hoja [data-vg="sig"]:not([disabled])', true, false, st.id); await espera(450); }   // sólo el «Continuar» de este paso
      else await espera(250);
    }

    ok(vistos[vistos.length - 1] === 'fin' && vistos.length >= 42, 'Toda la visita con toques de verdad: ' + vistos.length + ' pasos, de «bienvenida» a «fin»');
    ok(!tapados.length, 'En ningún paso la tarjeta (ni otra cosa) tapa lo que hay que ver o tocar' + (tapados.length ? ': ' + tapados.join(' · ') : ''));
    ok(!hojasMal.length, 'La tarjeta cabe completa en la pantalla en todos los pasos y sin textos rotos' + (hojasMal.length ? ': ' + hojasMal.join(' · ') : ''));
    ok(!ladoMal.length, 'Ningún paso se sale de lado en el teléfono' + (ladoMal.length ? ': ' + ladoMal.join(', ') : ''));
    const largas = Object.entries(palabras).filter(([, n]) => n > 25);
    ok(Object.keys(palabras).length >= 35 && !largas.length, 'Ninguna tarjeta pasa de 25 palabras (' + Object.keys(palabras).length + ' pasos medidos; la más larga: ' + Math.max(...Object.values(palabras)) + ')' + (largas.length ? ': ' + largas.map(x => x.join('=')).join(', ') : ''));
    const esperasLargas = Object.entries(esperas).filter(([, n]) => n > 25);
    ok(Object.keys(esperas).length >= 1 && !esperasLargas.length, 'La espera «AVBA está revisando…» tampoco pasa de 25 palabras (' + Object.entries(esperas).map(x => x.join('=')).join(', ') + ')');
    ok(!conFace.length, 'Ninguna tarjeta dice «Face ID», «facial» ni «reconoce»' + (conFace.length ? ': ' + conFace.join(', ') : ''));
    ok(SIN_RETRATO.every(id => retratos[id] === 0), 'El portal del proveedor y el tablero de la planta no enseñan su fotografía (ningún retrato en ' + SIN_RETRATO.map(id => id + '=' + retratos[id]).join(', ') + ')');
    await esperaQue(tel, () => RD.TOUR.listo(), null, 5000);
    await espera(1200);                                    // el confeti
    const fin = await tel.evaluate(() => {
      const h = document.querySelector('.vg-hoja'), c = h.querySelector('[data-vg="contacto"]');
      const libre = sel => { const e = h.querySelector(sel); if (!e) return false; const r = e.getBoundingClientRect(), a = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!a && e.contains(a); };
      return { modo: h.dataset.modo, cifras: [...h.querySelectorAll('.vg-cifra')].map(x => x.innerText.replace(/\s+/g, ' ')), pilares: [...h.querySelectorAll('.vg-pilares > div')].map(x => x.innerText.trim()),
        botones: [...h.querySelectorAll('[data-vg]')].map(x => x.dataset.vg), tit: h.querySelector('.vg-tit').textContent, mail: c ? c.getAttribute('href') : '', libres: ['[data-vg="contacto"]', '[data-vg="compartir"]', '[data-vg="repetir"]'].every(libre) };
    });
    ok(fin.modo === 'portada' && fin.cifras.length >= 4 && ['explorar', 'repetir', 'demo', 'contacto', 'compartir'].every(x => fin.botones.includes(x)), 'El cierre: «' + fin.tit + '», lo que pasó en la práctica (' + fin.cifras.join(' · ') + ') y «Hablemos de su planta», «Compartir», «Explorar», «Repetir» y «Volver»');
    ok(fin.pilares.length === 4 && /Infraestructura de AVBA/.test(fin.pilares[0]) && /programadores/.test(fin.pilares[1]) && /Mejora continua/.test(fin.pilares[2]) && /tiempo récord/.test(fin.pilares[3]), 'Los 4 pilares de AVBA: ' + fin.pilares.join(' · '));
    ok(/^mailto:certificaciones@avba\.com\.mx\?subject=/.test(fin.mail) && /sala%20VG/.test(fin.mail), '«Hablemos de su planta» abre el correo a certificaciones@avba.com.mx con el asunto y la sala');
    ok(fin.libres, 'El confeti y los avisos no tapan los botones del cierre');
    ok((await hojaBien(tel)).ok, 'El final cabe completo en el teléfono');
    await tocar(tel, '.vg-hoja [data-vg="compartir"]', true);
    ok(await esperaQue(tel, () => /Enlace copiado|Compartido/.test((document.querySelector('.vg-hoja [data-vg="compartir"]') || {}).textContent || ''), null, 4000), '«Compartir con mi equipo» copia el enlace de la portada («Enlace copiado»)');
    const tn = notis.join(' | ');
    ok(/AVBA · Proveedores/i.test(tn) && /Documento no válido/.test(tn) && /Intento de ingreso negado/.test(tn) && /ya puede ingresar a planta/.test(tn) && !/WhatsApp/.test(tn), 'Las alertas salen como notificaciones del teléfono (' + notis.length + '): documento no válido, intento negado en caseta y «ya puede ingresar» (por correo, sin WhatsApp)');
    const nDoc = notis.filter(n => /Documento no válido/.test(n)), nOtras = notis.filter(n => /ya puede ingresar|Inducción/.test(n));
    ok(nDoc.length && nDoc.every(n => /También por correo/.test(n)) && nOtras.every(n => !/por correo/.test(n)), '«También por correo» sólo en lo que le llega por correo al proveedor (el documento no válido sí; «ya puede ingresar», no)');
    const chT = choques.filter(x => /^teléfono/.test(x));
    ok(!chT.length, 'En el teléfono ninguna notificación tapó lo resaltado, la tarjeta o el resultado, y salieron una a la vez' + (chT.length ? ': ' + chT.join(' · ') : ''));
    ok(!peticiones.some(x => x.includes(PRACT)), 'Nada de la práctica se mandó al servidor (' + peticiones.length + ' consultas a sala.php, ninguna con ' + PRACT + ')');

    // «Volver a la demostración»: la sala que el equipo tenía, sin nada de la práctica
    await tocar(tel, '.vg-hoja [data-vg="demo"]', true);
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
    await tocar(tel, '#perfil-btn', true);
    await esperaQue(tel, () => !!document.querySelector('.menu-perfiles'));
    const menu = await tel.evaluate(() => { const a = document.querySelector('.menu-perfiles a'); return a ? { t: a.innerText.replace(/\s+/g, ' '), href: a.getAttribute('href'), vg: a.classList.contains('vg-menu') } : null; });
    ok(!!menu && menu.vg && /Visita guiada/.test(menu.t) && /tour=nueva/.test(menu.href), 'El menú de perfiles empieza con «Visita guiada»');
    await tel.context().close();

    // ══════════════ 2. En una computadora: en automático, el índice y el teclado ══════════════
    const pc = await equipo(b, 'computadora', 1280, 800, false, SALA);
    await pc.goto(B + 'app.html?tour=nueva&guion=contratista');
    ok(await esperaQue(pc, () => window.RD && RD.TOUR && RD.TOUR.paso && RD.TOUR.paso() && RD.TOUR.paso().id === 'bienvenida', null, 15000), 'Computadora: la visita abre con su portada');
    const P1 = await pc.evaluate(() => RD.S.codigo);
    ok(await pc.evaluate(() => RD.S.E.planta.nombre) === 'Planta Monterrey (demo)', 'Sin planta, la práctica usa una de ejemplo');
    await pc.evaluate(() => { RD.TOUR.ritmo = 10; });   // la misma reproducción, más rápida para la prueba
    await tocar(pc, '.vg-hoja [data-vg="auto-comenzar"]', false);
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

    // «Repetir la visita»: otra práctica, desde cero (la anterior se borra del equipo). La tarjeta del final ya no se vuelve a pintar
    // (antes, un toque en sus primeros ~100 ms se perdía): se toca en cuanto está lista.
    await esperaQue(pc, () => RD.TOUR.listo(), null, 5000);
    await tocar(pc, '.vg-hoja [data-vg="repetir"]', false);
    ok(await esperaQue(pc, p1 => window.RD && RD.TOUR && RD.TOUR.paso && RD.TOUR.paso() && RD.TOUR.paso().id === 'bienvenida' && RD.S.codigo !== p1, P1, 15000), '«Repetir la visita» abre otra práctica desde cero');
    const rep = await pc.evaluate(p1 => ({ vieja: localStorage.getItem('rdemo_local_' + p1), docs: Object.values(RD.S.E.docs).filter(d => d.owner === 'E4').length, sala: localStorage.getItem('rdemo_sala') }), P1);
    ok(rep.vieja === null && rep.docs === 0 && rep.sala === SALA, 'La práctica anterior se borra del equipo, la nueva empieza sin documentos y la sala de la demostración sigue igual');
    await tocar(pc, '.vg-hoja [data-vg="comenzar"]', false);
    await esperaQue(pc, () => RD.TOUR.paso().id === 'correo');
    await espera(900);                                     // que la tarjeta termine de entrar
    // El índice: los 9 capítulos; el 8 se prepara solo
    await tocar(pc, '.vg-hoja [data-vg="indice"]', false);
    await esperaQue(pc, () => document.querySelectorAll('.vg-indice [data-vg="cap"]').length === 9);
    await espera(500);
    const ind = await pc.evaluate(() => [...document.querySelectorAll('.vg-indice [data-vg="cap"]')].map(x => x.innerText.replace(/\s+/g, ' ')));
    const cabeInd = await pc.evaluate(() => { const c = document.querySelector('.vg-hoja .vg-cont'); return c.scrollHeight <= c.clientHeight + 1; });
    ok(ind.length === 9 && /1\. La invitación/.test(ind[0]) && /Aquí/.test(ind[0]) && /9\. Mantente al día/.test(ind[8]) && cabeInd, 'El índice: los 9 capítulos sin desplazar, con «Aquí» en el de ahora');
    await tocar(pc, '.vg-indice [data-vg="cap"][data-c="7"]', false);
    ok(await esperaQue(pc, () => RD.TOUR.paso().id === 'caseta-verde' && !RD.TOUR.paso().bloqueado && !!document.querySelector('.resultado.ok'), null, 15000), 'Saltar al capítulo 8 prepara la práctica (documentos y expediente aprobados) y la caseta da verde');
    ok(/ACCESO PERMITIDO/.test(await texto(pc, '.resultado.ok')), 'En la caseta: ACCESO PERMITIDO');
    // El teclado: → sigue, ← regresa, Esc minimiza
    await pc.keyboard.press('ArrowRight');
    ok(await esperaQue(pc, () => RD.TOUR.paso().id === 'planta-ve' && location.hash === '#/planta/accesos'), '→ pasa al siguiente paso («La planta lo ve todo»)');
    await espera(900);
    ok((await objetivoLibre(pc) || {}).libre, 'En la computadora la tarjeta tampoco tapa lo resaltado');
    // En la laptop, la tarjeta es un panel a la derecha y la pantalla viva queda a su lado (lo resaltado, en el lado libre)
    const lado = await pc.evaluate(() => { const h = document.querySelector('.vg-hoja').getBoundingClientRect(), o = RD.TOUR.objetivo(), r = o ? o.getBoundingClientRect() : null; return { lado: RD.TOUR.paso().lado, der: Math.round(innerWidth - h.right), ancho: Math.round(h.width), alto: Math.round(h.height), libre: !!r && r.right <= h.left + 1 }; });
    ok(lado.lado && lado.der >= 8 && lado.der <= 24 && lado.ancho >= 430 && lado.ancho <= 520 && lado.libre, 'Laptop (1280 px): la tarjeta va como panel a la derecha (' + lado.ancho + ' px) y lo resaltado queda a su lado, sin tapar');
    // El teclado no se escapa detrás del velo: Tab se queda en la tarjeta (o en lo resaltado)
    const fuera = [];
    for (let k = 0; k < 8; k++) {
      await pc.keyboard.press('Tab');
      const f = await pc.evaluate(() => { const a = document.activeElement, o = RD.TOUR.objetivo(), m = document.querySelector('#main'); return !a || a === document.body || a.closest('.vg-hoja') || (o && (o.contains(a) || (a !== m && a.contains(o)))) ? '' : (a.tagName + '.' + String(a.className || '').slice(0, 30)); });
      if (f) fuera.push(f);
    }
    ok(!fuera.length, 'Con Tab el foco no sale de la tarjeta ni de lo resaltado (ni de lo que lo contiene)' + (fuera.length ? ': ' + fuera.join(', ') : ''));
    // Si la pantalla cambia por fuera de la visita (un Enter o un enlace atrás del velo), regresa a la del paso
    await pc.evaluate(() => { location.hash = '#/proveedor/E4/avisos'; });
    ok(await esperaQue(pc, () => RD.TOUR.paso().id === 'planta-ve' && location.hash === '#/planta/accesos', null, 3000), 'Si la pantalla cambia por fuera de la visita, regresa sola a la del paso');
    await pc.keyboard.press('ArrowLeft');
    ok(await esperaQue(pc, () => RD.TOUR.paso().id === 'caseta-verde'), '← regresa al paso anterior');
    await espera(600);
    await pc.keyboard.press('Escape');
    ok(await esperaQue(pc, () => RD.TOUR.paso().minimizado && document.querySelector('.vg-hoja').hidden && /Visita guiada/.test((document.querySelector('.vg-mini') || {}).innerText || '')), 'Esc la minimiza: queda el botón «Visita guiada» abajo');
    await tocar(pc, '.vg-mini', false);
    ok(await esperaQue(pc, () => !RD.TOUR.paso().minimizado && !document.querySelector('.vg-hoja').hidden && RD.TOUR.paso().id === 'caseta-verde'), 'Tocarlo la regresa al mismo paso');
    ok(await sinLado(pc), 'Nada se sale de lado en la computadora');

    // Dos pestañas: otra pestaña empieza una práctica nueva (borra la de ésta); aquí se puede seguir
    const P2 = await pc.evaluate(() => RD.S.codigo);
    const otra = await pc.context().newPage();
    await otra.goto(B + 'app.html?tour=nueva&guion=contratista');
    await esperaQue(otra, () => window.RD && RD.TOUR && RD.TOUR.paso && RD.TOUR.paso() && RD.TOUR.paso().id === 'bienvenida', null, 15000);
    ok(await esperaQue(pc, () => RD.TOUR.paso().especial === 'otra' && /otra pestaña/.test(document.querySelector('.vg-hoja .vg-tit').textContent), null, 5000), 'Si otra pestaña empieza una visita nueva, ésta lo dice: «Abrió la visita en otra pestaña»');
    await tocar(pc, '.vg-hoja [data-vg="seguir-aqui"]', false);
    ok(await esperaQue(pc, p2 => !!localStorage.getItem('rdemo_local_' + p2) && RD.TOUR.paso().id === 'caseta-verde' && !RD.TOUR.paso().especial, P2, 4000), '«Seguir aquí»: la práctica de esta pestaña se queda y la visita sigue donde iba');
    await otra.close();

    // &cap=: arranca en ese capítulo con la práctica preparada (y lo quita de la dirección)
    await pc.goto(B + 'app.html?tour=nueva&guion=contratista&cap=permitido');
    ok(await esperaQue(pc, () => window.RD && RD.TOUR && RD.TOUR.paso && RD.TOUR.paso() && RD.TOUR.paso().id === 'caseta-verde' && !RD.TOUR.paso().bloqueado && !!document.querySelector('.resultado.ok'), null, 15000), '&cap=permitido arranca en «Acceso permitido»: la práctica preparada y la caseta en verde');
    ok(!/cap=/.test(pc.url()), 'El capítulo pedido se quita de la dirección (al recargar sigue donde iba)');
    const chP = choques.filter(x => /^computadora/.test(x));
    ok(!chP.length, 'En la computadora ninguna notificación tapó lo resaltado, la tarjeta ni el resultado' + (chP.length ? ': ' + chP.join(' · ') : ''));

    // El guion de la planta: mientras sea esqueleto (portada y cierre), su cierre ofrece «Ver el camino de su contratista»
    await pc.goto(B + 'app.html?tour=nueva&guion=planta');
    await esperaQue(pc, () => window.RD && RD.TOUR && RD.TOUR.paso && RD.TOUR.paso() && RD.TOUR.paso().activo, null, 15000);
    const gp = await pc.evaluate(() => ({ g: RD.TOUR.guion(), listo: RD.TOUR.guiones().find(x => x.clave === 'planta').listo, caps: RD.TOUR.capitulos().map(c => c.k).join(','), url: location.hash }));
    ok(gp.g === 'planta' && gp.caps === 'tablero,caseta,documentos,medico,incidencias,control,porque' && gp.url === '#/planta', 'El guion de la planta abre sobre el tablero, con sus 7 capítulos (' + gp.caps + ')');
    if (!gp.listo) {
      await tocar(pc, '.vg-hoja [data-vg="comenzar"]', false);
      ok(await esperaQue(pc, () => RD.TOUR.paso().id === 'p-fin' && RD.TOUR.listo() && !!document.querySelector('.vg-hoja [data-vg="otro-guion"]'), null, 8000), 'Su cierre ofrece «Ver el camino de su contratista»');
      await tocar(pc, '.vg-hoja [data-vg="otro-guion"]', false);
      ok(await esperaQue(pc, () => window.RD && RD.TOUR && RD.TOUR.paso && RD.TOUR.paso() && RD.TOUR.paso().id === 'bienvenida' && RD.TOUR.guion() === 'contratista', null, 15000), '«Ver el camino de su contratista» abre el otro guion');
    }
    await pc.context().close();

    // ══════════════ 3. Teléfono horizontal (844 × 390): la tarjeta como panel a la derecha ══════════════
    const hz = await equipo(b, 'horizontal', 844, 390, true, SALA);
    await hz.goto(B + 'app.html?tour=nueva&guion=contratista');
    await esperaQue(hz, () => window.RD && RD.TOUR && RD.TOUR.paso && RD.TOUR.paso() && RD.TOUR.paso().id === 'bienvenida', null, 15000);
    await espera(900);
    const hb0 = await hojaBien(hz), pie0 = await hz.evaluate(() => { const r = document.querySelector('.vg-hoja .vg-pie').getBoundingClientRect(); return r.bottom <= innerHeight + 1 && r.top >= 0; });
    ok(hb0.ok && pie0 && await sinLado(hz), 'Horizontal: la portada de la visita cabe y sus botones se ven');
    await tocar(hz, '.vg-hoja [data-vg="comenzar"]', true);
    await esperaQue(hz, () => RD.TOUR.paso().id === 'correo' && RD.TOUR.listo());
    await tocar(hz, '.vg-hoja [data-vg="sig"]', true, false, 'correo');
    await esperaQue(hz, () => RD.TOUR.paso().id === 'semaforo' && RD.TOUR.listo());
    await espera(900);
    const hl = await hz.evaluate(() => { const h = document.querySelector('.vg-hoja').getBoundingClientRect(), o = RD.TOUR.objetivo(), r = o ? o.getBoundingClientRect() : null; return { lado: RD.TOUR.paso().lado, libre: !!r && r.right <= h.left + 1 && r.top >= 0 && r.top < innerHeight, ancho: Math.round(h.width) }; });
    ok(hl.lado && hl.libre && (await hojaBien(hz)).ok && await sinLado(hz), 'Horizontal: la tarjeta va como panel a la derecha (' + hl.ancho + ' px) y lo resaltado se ve a su lado');
    await hz.context().close();
  } catch (e) {
    fallas++;
    console.log('FALLA ' + (e && e.stack || e));
  } finally {
    await b.close();
  }
  console.log(fallas ? '\n' + fallas + ' falla(s)' : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
