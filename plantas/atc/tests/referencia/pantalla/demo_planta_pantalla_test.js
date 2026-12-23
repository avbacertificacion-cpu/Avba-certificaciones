// LA VISITA DE LA PLANTA de la demo de revisión documental (demo/documental/js/rd-tour.js, guion «planta»: «Un turno en su
// planta»). La visita que se le enseña al cliente: abre sobre su tablero en vivo y en 7 capítulos (tablero · caseta · documentos ·
// medico · incidencias · control · porque) le cuenta un turno, con datos inventados y en una PRÁCTICA sólo de ese equipo:
//  · En un teléfono (390 × 844), con toques de verdad en «Continuar» y «Hazlo por mí»: la bienvenida anuncia la verificación del
//    rostro; alguien entra en los primeros 20 s (la notificación «Entrada en caseta» y la tarjeta «Dentro de planta ahora» cambia);
//    la caseta niega a Óscar con su motivo (la opinión del SAT de su empresa), ya con su fotografía registrada arriba de la tarjeta
//    («El guardia compara el rostro; si entra, lo decide la evidencia»); su contratista sube una opinión NEGATIVA que el OCR de
//    verdad lee y la validación rechaza (con el tiempo medido); AVBA la aprueba y el MISMO QR sale en verde, con su fotografía
//    registrada en grande («el guardia compara el rostro»: la verificación del rostro, sin decir «Face ID»), y el tablero lo cuenta
//    («Acaba de entrar»); el servicio médico le toma 145/94 → NO APTO (la NOM-030 con los límites del médico de la planta; el
//    contratista sólo sabe apto o no apto); el supervisor levanta «Mal uso del EPP», llega al tablero por contratista y se cierra con
//    su acción; la planta suspende un acceso y la caseta lo niega (también con su fotografía registrada); «¿Qué pasaría si…?»; el
//    Excel; «¿Por qué AVBA?» y el cierre con lo que pasó en ESTA práctica, «Hablemos de su planta» (correo a
//    certificaciones@avba.com.mx con su asunto), «Compartir con mi equipo» (copia el enlace) y «Ver el camino de su contratista».
//    Ninguna tarjeta pasa de 25 palabras ni dice «WhatsApp», «Face ID», «facial» o «reconoce»; la caseta nunca sale «Sin fotografía»
//    ni «Tomada ahora» (los dos ya habían pasado) y el tablero, el servicio médico, el supervisor y la ficha nunca enseñan el retrato;
//    ninguna notificación tapa lo resaltado ni la tarjeta, recargar a media visita sigue en el mismo paso y nada se sale de lado.
//  · En una computadora (1280 × 800): «Verla en automático» de principio a fin (más rápida con RD.TOUR.ritmo; cada lectura de la
//    caseta, con su fotografía registrada); &cap=medico arranca
//    en el servicio médico con la práctica preparada; app.html?tour=nueva (sin guion) abre esta visita.
//  · En una sala de la demostración: el menú de perfiles ofrece las dos visitas y el portal del proveedor nuevo (E4) invita a la
//    del contratista (&guion=contratista).
//  · En todo: 0 errores en la consola y ninguna petición fuera de localhost; la práctica no va a sala.php.
const { chromium } = require('playwright');
const B = process.env.DEMO_URL || 'http://localhost:8794/demo/documental/';
const ORIGEN = new URL(B).origin;
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const espera = ms => new Promise(r => setTimeout(r, ms));
const api = async cuerpo => (await fetch(B + 'sala.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) })).json();

const afuera = [];              // peticiones fuera de localhost
const practicaSala = [];        // peticiones a sala.php con el código de una práctica («VG…»)
const notis = [];               // [equipo, texto] de cada notificación
const choques = [];             // una notificación encima de lo resaltado o de la tarjeta; o más de una a la vez en el teléfono
const qrs = [];                 // lo que la caseta leyó (RD.leerQr)
const fotos = [];               // [equipo, «paso data-foto»] de cada resultado de la caseta con persona (la verificación del rostro)
async function equipo(b, nombre, ancho, alto, movil, sala) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: alto }, timezoneId: 'America/Mexico_City', deviceScaleFactor: 1, isMobile: !!movil, hasTouch: !!movil });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  if (sala) await ctx.addInitScript(s => { try { if (!localStorage.getItem('rdemo_sala')) localStorage.setItem('rdemo_sala', s); } catch (e) { /* nada */ } }, sala);
  await ctx.exposeBinding('__choque', (src, t) => { choques.push(nombre + ': ' + t); });
  await ctx.exposeBinding('__noti', (src, t) => { notis.push([nombre, t]); });
  await ctx.exposeBinding('__qr', (src, t) => { qrs.push(t); });
  await ctx.exposeBinding('__foto', (src, t) => { fotos.push([nombre, t]); });
  await ctx.addInitScript(() => {
    new MutationObserver(l => {
      for (const m of l) for (const n of m.addedNodes) {
        if (!n.classList) continue;
        if (n.classList.contains('vg-noti')) window.__noti(n.textContent.replace(/\s+/g, ' '));
        // Cada resultado de la caseta con persona: en qué paso salió y qué dice su fotografía (reg | primera | sin)
        if (n.classList.contains('resultado')) {
          const f = n.querySelector('.res-foto');
          if (f) { let id = ''; try { id = (RD.TOUR.paso() || {}).id || ''; } catch (e) { /* nada */ } window.__foto(id + ' ' + f.dataset.foto); }
        }
      }
    }).observe(document, { childList: true, subtree: true });
    // Lo que lee la caseta (para comprobar que es el MISMO QR en rojo y en verde)
    const envolver = setInterval(() => {
      if (window.RD && RD.leerQr && !RD.leerQr.__env) { const o = RD.leerQr; RD.leerQr = function (u) { try { window.__qr(String(u)); } catch (e) { /* nada */ } return o.apply(this, arguments); }; RD.leerQr.__env = 1; }
    }, 50);
    setTimeout(() => clearInterval(envolver), 20000);
    const cruza = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2;
    let ultimo = '';
    setInterval(() => {
      try {
        const T = window.RD && RD.TOUR; if (!T || !T.activo) return;
        // Un aviso de la página (A.toast) encima de lo resaltado: la visita lo quita (ya avisa con su propia notificación)
        const ob = T.objetivo();
        if (ob && !document.querySelector('.vg-hoja[hidden]')) {
          const q = ob.getBoundingClientRect();
          for (const t of document.querySelectorAll('#toasts .toast')) {
            if (Date.now() - (t.__t || (t.__t = Date.now())) < 400) continue;
            if (cruza(t.getBoundingClientRect(), q)) { const tt = (T.paso() ? T.paso().id : '') + ' (un aviso de la página encima de lo resaltado: «' + t.textContent.trim().slice(0, 40) + '»)'; if (tt !== window.__ultToast) window.__choque(tt); window.__ultToast = tt; }
          }
        }
        const ns = [...document.querySelectorAll('.vg-notis:not(.espera) .vg-noti:not(.sale)')].filter(n => Date.now() - (n.__t || (n.__t = Date.now())) > 650);
        if (!ns.length) return;
        const id = T.paso() ? T.paso().id : '', quejas = [];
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
  p.on('request', r => {
    const u = r.url();
    if (!/^(data|blob):/.test(u) && !u.startsWith(ORIGEN)) afuera.push(nombre + ': ' + u);
    if (/sala\.php/.test(u) && /VG[A-Z2-9]{5}/.test(u + ' ' + (r.postData() || ''))) practicaSala.push(u);
  });
  return p;
}
const paso = p => p.evaluate(() => (window.RD && RD.TOUR && RD.TOUR.paso) ? RD.TOUR.paso() : null).catch(() => null);
const esperaQue = async (p, fn, arg, ms) => { try { await p.waitForFunction(fn, arg, { timeout: ms || 10000 }); return true; } catch (e) { return false; } };
const sinLado = p => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
const texto = (p, s) => p.evaluate(s => { const e = document.querySelector(s); return e ? e.innerText.replace(/\s+/g, ' ') : ''; }, s);
const numero = (p, s) => p.evaluate(s => { const e = document.querySelector(s + ' .num, ' + s + ' b, ' + s); const m = e ? e.textContent.match(/\d+/) : null; return m ? +m[0] : null; }, s);
// La verificación del rostro en el resultado de la caseta («sel»): su fotografía registrada (un retrato vertical) con su marco y
// «Compare el rostro…» arriba de la tarjeta, su letrero, lo que dice el resultado y las palabras de la tarjeta (con el resultado ya puesto)
const fotoCaseta = (p, sel) => p.evaluate(sel => {
  const r = document.querySelector(sel), m = r && r.querySelector('.res-foto'), f = m && m.querySelector('svg.retrato'), h = document.querySelector('.vg-hoja').getBoundingClientRect(), b = f ? f.getBoundingClientRect() : null, c = m ? m.getBoundingClientRect() : null;
  const em = r && r.querySelector('.quien em'), eb = em ? em.getBoundingClientRect() : null, a = eb ? document.elementFromPoint(eb.left + eb.width / 2, eb.top + eb.height / 2) : null;
  return { vertical: !!b && b.height > b.width * 1.25, libre: !!c && c.bottom <= h.top + 1, foto: m ? m.dataset.foto : '', ancho: b ? Math.round(b.width) : 0,
    emLibre: !!eb && eb.bottom <= h.top + 1 && !!a && (a === em || em.contains(a)),
    txt: r ? r.innerText.replace(/\s+/g, ' ') : '', hoja: document.querySelector('.vg-hoja').innerText.replace(/\s+/g, ' '),
    palabras: ((document.querySelector('.vg-hoja .vg-txt') || {}).innerText || '').split(/\s+/).filter(Boolean).length };
}, sel);
// Pasos en los que la página no es la caseta: ahí no se ve ninguna fotografía de una persona (el tablero, el servicio médico, el
// supervisor y la ficha de la persona usan sus iniciales: M.avatar; sólo la caseta enseña su retrato, M.retrato)
const SIN_RETRATO = ['p-cuenta', 'p-ta', 'p-noapto', 'p-privado', 'p-sup', 'p-inc-tablero', 'p-suspender'];

// Toca como una persona: en el centro del botón y sólo si ahí está él; con «paso», sólo si la visita sigue en ese paso y está lista.
async function tocar(p, sel, movil, paso) {
  const t0 = Date.now();
  let pt = null;
  while (Date.now() - t0 < 8000) {
    const el = await p.$(sel).catch(() => null);
    if (!el) { pt = { no: 1 }; await espera(200); continue; }
    pt = await el.evaluate(async (e, paso) => {
      const T = RD.TOUR;
      if (paso && T.paso().id !== paso) return { cambio: 1 };
      if (paso && !T.listo()) return { espera: 1 };
      const r0 = e.getBoundingClientRect();
      await new Promise(res => requestAnimationFrame(() => requestAnimationFrame(res)));
      if (paso && T.paso().id !== paso) return { cambio: 1 };
      if (!e.isConnected) return { no: 1 };
      const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + Math.min(r.height / 2, 30);
      if (Math.abs(r.top - r0.top) > 1 || Math.abs(r.left - r0.left) > 1) return { mueve: 1 };
      if (r.width < 2 || x < 0 || y < 0 || x > innerWidth || y > innerHeight) return { fuera: 1 };
      const a = document.elementFromPoint(x, y);
      return { x, y, libre: !!a && (a === e || e.contains(a)) };
    }, paso || '').catch(() => ({ no: 1 }));
    if (pt.libre || pt.cambio) break;
    await espera(200);
  }
  if (!pt || !pt.libre) return pt || {};
  if (movil) await p.touchscreen.tap(pt.x, pt.y); else await p.mouse.click(pt.x, pt.y);
  return pt;
}
// La tarjeta: completa dentro de la pantalla y sin textos rotos
const hojaBien = p => p.evaluate(() => {
  const h = document.querySelector('.vg-hoja');
  if (!h || h.hidden) return { ok: true };
  const r = h.getBoundingClientRect(), t = h.innerText;
  return { ok: r.top >= -1 && r.bottom <= innerHeight + 1 && r.left >= -1 && r.right <= innerWidth + 1 && !/undefined|NaN|\bnull\b|\[object/.test(t), t };
});
const estado = p => p.evaluate(() => {
  const E = RD.S.E, T = RD.TOUR, P = E.personas.P07, d = new Set(RD.D.dentro(E).map(x => x.p.id));
  return {
    p07: RD.D.estadoPersona(E, P).codigo,
    p07dentro: d.has('P07'),
    tomas: (E.medico || []).filter(m => m.pid === 'P07' && m.sis === 145 && m.dia === 94).map(m => m.apto),
    inc: (E.incidencias || []).filter(i => i.tipo === 'S_EPP' && i.t >= Date.now() - 15 * 60000).map(i => i.estado),
    vetos: Object.keys(E.vetos || {}),
    practica: RD.S.practica && RD.S.practica(), codigo: RD.S.codigo, med: T.medicion('OPINION_SAT')
  };
});

(async () => {
  const b = await chromium.launch();
  try {
    // ── 0. La sala de la demostración que el equipo ya tenía (la visita no debe cambiarla) ──
    const s = await api({ accion: 'crear', planta: 'Planta de prueba (demo)' });
    ok(s.ok && /^[A-Z2-9]{4}$/.test(s.sala || ''), 'sala.php crea la sala de la demostración ' + s.sala);
    const SALA = s.sala;

    // ══════════════ 1. En un teléfono (390 × 844), con toques de verdad ══════════════
    const tel = await equipo(b, 'teléfono', 390, 844, true, SALA);
    await tel.goto(B + 'app.html?tour=nueva');
    ok(await esperaQue(tel, () => window.RD && RD.TOUR && RD.TOUR.paso && RD.TOUR.paso() && RD.TOUR.paso().id === 'p-bienvenida' && RD.TOUR.listo(), null, 15000), 'app.html?tour=nueva (sin guion) abre la visita de la planta');
    const g0 = await tel.evaluate(() => ({ g: RD.TOUR.guion(), caps: RD.TOUR.capitulos().map(c => c.k).join(','), hash: location.hash, prac: RD.S.practica(), cod: RD.S.codigo, sala: localStorage.getItem('rdemo_sala') }));
    ok(g0.g === 'planta' && g0.caps === 'tablero,caseta,documentos,medico,incidencias,control,porque' && /^#\/planta/.test(g0.hash), 'Abre sobre el tablero de la planta, con sus 7 capítulos (' + g0.caps + ')');
    ok(g0.prac && /^VG/.test(g0.cod) && g0.sala === SALA, 'Es una práctica (' + g0.cod + ') y la sala del equipo sigue siendo ' + SALA);
    const dentro0 = await numero(tel, '[data-k="pk-dentro"]');
    const palabras = {}, conWa = [], conFace = [], malas = [], retratos = {};
    let t0 = 0, recargado = false;
    const visto = {}, qrRojo = [];
    for (let k = 0; k < 140; k++) {
      await esperaQue(tel, () => RD.TOUR.listo(), null, 60000);
      const x = await paso(tel); if (!x) { await espera(300); continue; }
      if (!visto[x.id]) {
        visto[x.id] = Date.now();
        await espera(500);
        const info = await tel.evaluate(() => { const h = document.querySelector('.vg-hoja'); return { tx: ((h && h.querySelector('.vg-txt')) || {}).innerText || '', todo: h ? h.innerText : '' }; });
        palabras[x.id] = info.tx.split(/\s+/).filter(Boolean).length;
        if (/whats\s*app/i.test(info.todo)) conWa.push(x.id);
        if (/face\s*-?\s*id/i.test(info.todo) || /facial|reconoc/i.test(info.todo)) conFace.push(x.id);
        if (SIN_RETRATO.includes(x.id)) retratos[x.id] = await tel.evaluate(() => document.querySelectorAll('.retrato').length);
        const hb = await hojaBien(tel); if (!hb.ok) malas.push(x.id);
        // Lo de cada paso
        if (x.id === 'p-bienvenida') ok(/la verificación del rostro/.test(info.tx), 'La bienvenida anuncia la verificación del rostro: «' + info.tx.replace(/\s+/g, ' ') + '»');
        if (x.id === 'p-vivo') {
          ok(await esperaQue(tel, () => [...document.querySelectorAll('.vg-noti')].some(n => /Entrada en caseta/.test(n.textContent)), null, 8000) || notis.some(n => /Entrada en caseta/.test(n[1])), 'En los primeros 20 s alguien entra: notificación «Entrada en caseta» (a los ' + Math.round((Date.now() - t0) / 1000) + ' s)');
          const d1 = await numero(tel, '[data-k="pk-dentro"]');
          ok(d1 !== null && d1 !== dentro0 && Date.now() - t0 < 20000, '«Dentro de planta ahora» cambió en vivo: ' + dentro0 + ' → ' + d1);
        }
        if (x.id === 'p-caseta-rojo') {
          ok(await esperaQue(tel, () => !!document.querySelector('.resultado.mal'), null, 8000), 'La caseta niega el acceso en rojo');
          const r = await texto(tel, '.resultado.mal');
          ok(/ACCESO NEGADO/.test(r) && /OPINI[ÓO]N|SAT/i.test(r) && /MEDINA/i.test(r), 'Con su motivo: ' + r.slice(0, 160));
          qrRojo.push(qrs[qrs.length - 1]);
          // La verificación del rostro desde el primer rojo: Óscar ya había pasado por la caseta (su fotografía registrada, arriba de la
          // tarjeta) y la tarjeta separa los dos papeles: el guardia compara el rostro; si entra, lo decide la evidencia
          ok(await esperaQue(tel, () => /El guardia compara el rostro; si entra, lo decide la evidencia/.test((document.querySelector('.vg-hoja .vg-txt') || {}).innerText || ''), null, 5000),
            'La tarjeta: «El guardia compara el rostro; si entra, lo decide la evidencia»');
          const rr = await fotoCaseta(tel, '.resultado.mal');
          ok(rr.vertical && rr.libre && rr.emLibre && rr.foto === 'reg' && rr.ancho >= 90 && /Foto registrada/.test(rr.txt) && /Compare el rostro con su fotografía/.test(rr.txt),
            'En el rojo, su fotografía registrada (un retrato vertical de ' + rr.ancho + ' px de ancho, con su letrero) y «Compare el rostro con su fotografía», arriba de la tarjeta');
          palabras[x.id] = Math.max(palabras[x.id] || 0, rr.palabras);   // las palabras de la tarjeta ya en rojo
        }
        if (x.id === 'p-sat-rechazo') {
          const tt = await texto(tel, '.vg-hoja .vg-tit'), e = await estado(tel);
          ok(/Rechazado/.test(tt) && e.med && e.med.veredicto === 'rechazado', 'La validación automática rechaza la opinión NEGATIVA: «' + tt + '»');
          ok(e.med && e.med.ocr ? /en \d+(\.\d)? s/.test(tt) : !/en \d/.test(tt), e.med && e.med.ocr ? 'Leída con el OCR de verdad, con el tiempo medido (' + e.med.ms + ' ms)' : 'Sin el OCR de verdad: sin tiempo en el título');
        }
        if (x.id === 'p-verde') {
          ok(await esperaQue(tel, () => !!document.querySelector('.resultado.ok'), null, 8000), 'Corregida y aprobada: la caseta da ACCESO PERMITIDO');
          const q = qrs[qrs.length - 1];
          ok(!!q && q === qrRojo[0], 'Es el MISMO QR que antes salió en rojo');
          // La verificación del rostro: la tarjeta lo dice y la caseta enseña su fotografía registrada (Óscar ya había entrado antes:
          // la caseta se la tomó en su primer ingreso), arriba de la tarjeta
          ok(await esperaQue(tel, () => { const t = document.querySelector('.vg-hoja').innerText; return /Nadie imprimió nada nuevo/.test(t) && /fotografía en grande/.test(t) && /compara el rostro/.test(t) && /el guardia confirma que es la misma persona: una credencial se presta; el rostro no/.test(t); }, null, 5000),
            'La tarjeta: «Nadie imprimió nada nuevo… su fotografía en grande y el guardia compara el rostro» y «Para su planta: el guardia confirma que es la misma persona: una credencial se presta; el rostro no»');
          const rf = await fotoCaseta(tel, '.resultado.ok');
          ok(rf.vertical && rf.libre && rf.emLibre && rf.foto === 'reg' && rf.ancho >= 90 && /Foto registrada/.test(rf.txt) && /Compare el rostro con su fotografía/.test(rf.txt),
            'En la caseta, su fotografía registrada (un retrato vertical de ' + rf.ancho + ' px de ancho, con su letrero) arriba de la tarjeta, con «Compare el rostro con su fotografía»');
          palabras[x.id] = Math.max(palabras[x.id] || 0, rf.palabras);   // las palabras de la tarjeta ya en verde
        }
        if (x.id === 'p-cuenta') {
          const f = await texto(tel, '[data-dentro-pid="P07"]');
          ok(/Acaba de entrar/i.test(f) && /Medina/i.test(f), 'Su tablero ya lo cuenta: «' + f.slice(0, 90) + '»');
          if (!recargado) {
            recargado = true;
            // Antes de recargar, como quien lee la tarjeta: la notificación «Proveedor habilitado» (de cuando AVBA aprobó) sale
            // 2 s después del verde de la caseta; recargar antes la pierde (lo pendiente vive en la página: con los toques
            // rápidos de la prueba, a veces la recarga llegaba primero y su revisión de abajo fallaba sin motivo)
            for (const t1 = Date.now(); Date.now() - t1 < 4000 && !notis.some(n => n[0] === 'teléfono' && /Proveedor habilitado/.test(n[1]));) await espera(100);
            await tel.reload();
            ok(await esperaQue(tel, () => window.RD && RD.TOUR && RD.TOUR.paso && RD.TOUR.paso() && RD.TOUR.paso().id === 'p-cuenta' && RD.TOUR.listo(), null, 15000), 'Recargar a media visita sigue en el mismo paso (p-cuenta)');
            const e = await estado(tel);
            ok(e.practica && e.codigo === g0.cod, 'Y con la misma práctica (' + e.codigo + ')');
          }
        }
        if (x.id === 'p-privado') {
          const e = await estado(tel);
          ok(e.tomas.length === 1 && e.tomas[0] === false, 'La toma 145/94 quedó NO APTO en el servicio médico');
          const tx = await texto(tel, '.vg-hoja');
          ok(/apto o no apto/i.test(tx) && /contratista/i.test(tx), 'El contratista sólo sabe apto o no apto');
        }
        if (x.id === 'p-noapto') {
          ok(await esperaQue(tel, () => /NOM-030-SSA2-2009/.test(document.querySelector('.vg-hoja').innerText) && /médico de su planta/.test(document.querySelector('.vg-hoja').innerText), null, 3000), 'NO APTO con la NOM-030-SSA2-2009 y los límites del médico de su planta');
        }
        if (x.id === 'p-inc-tablero') {
          const e = await estado(tel);
          ok(e.inc.length === 1 && e.inc[0] !== 'cerrada', 'El supervisor levantó «Mal uso del EPP» (abierta)');
          ok(!!(await tel.$('#g-inc-emp')), 'Llega al tablero: incidencias por contratista');
        }
        if (x.id === 'p-suspender') {
          const e = await estado(tel);
          ok(e.inc.length === 1 && e.inc[0] === 'cerrada', 'La incidencia se cerró con su acción tomada');
        }
        if (x.id === 'p-susp-rojo') {
          const e = await estado(tel);
          ok(e.vetos.length >= 1, 'La planta suspendió un acceso');
          ok(await esperaQue(tel, () => !!document.querySelector('.resultado.mal') && /suspendido/i.test(document.querySelector('.resultado.mal').innerText), null, 8000), 'La caseta ya lo sabe: rojo con «acceso suspendido»');
          // Quien entró en p-vivo ya pasó por la caseta: su fotografía registrada, para comparar el rostro (la tarjeta no lo repite)
          const rs = await fotoCaseta(tel, '.resultado.mal');
          ok(rs.foto === 'reg' && /Compare el rostro con su fotografía/.test(rs.txt) && rs.libre && rs.emLibre, 'Y con su fotografía registrada: «Compare el rostro con su fotografía», arriba de la tarjeta');
          palabras[x.id] = Math.max(palabras[x.id] || 0, rs.palabras);
        }
        if (x.id === 'p-futuro') {
          const tx = await texto(tel, '.vg-hoja');
          ok(/bloquea solo/i.test(tx) && !!(await tel.$('.vg-hoja [data-fut-k]')), '«Lo vencido se bloquea solo» con «¿Qué pasaría si…?»');
        }
        if (x.id === 'p-excel') ok(!!(await tel.$('[data-descargas]')), 'El Excel en un toque (lo resaltado: la descarga)');
        if (x.id === 'p-ya-opera') ok(!/[A-Z][a-z]+ S\.A\./.test(await texto(tel, '.vg-hoja')), '«Ya opera»: genérico, sin nombres de clientes');
        if (x.id === 'p-hizo') ok(!!(await tel.$('[data-hizo]')), '«Lo que la plataforma hizo por su planta»');
      }
      if (x.id === 'p-fin') break;
      if (x.id === 'p-bienvenida') { t0 = Date.now(); await tocar(tel, '.vg-hoja [data-vg="comenzar"]', true); continue; }
      if (x.accion && !x.hecho) await tocar(tel, '.vg-hoja [data-vg="hazlo"]', true, x.id);
      else if (await tel.$('.vg-hoja [data-vg="sig"]:not([disabled])')) await tocar(tel, '.vg-hoja [data-vg="sig"]', true, x.id);
      await espera(300);
    }
    const fin = await paso(tel);
    ok(fin && fin.id === 'p-fin', 'La visita llega al cierre en el teléfono');
    const pasos = Object.keys(visto);
    ok(pasos.length >= 24, 'Recorrió ' + pasos.length + ' pasos con toques de verdad');
    const largas = Object.entries(palabras).filter(([, n]) => n > 25);
    ok(!largas.length, 'Ninguna tarjeta pasa de 25 palabras (la más larga: ' + Math.max(...Object.values(palabras)) + ')' + (largas.length ? ': ' + largas.map(x => x.join('=')).join(', ') : ''));
    ok(!conWa.length && !notis.some(n => /whats\s*app/i.test(n[1])), 'Nada dice «WhatsApp» (sólo «por correo»)' + (conWa.length ? ': ' + conWa.join(', ') : ''));
    // La verificación del rostro: el guardia compara; ninguna tarjeta dice «Face ID» (una marca de Apple) ni que el sistema reconozca caras
    ok(!conFace.length, 'Ninguna tarjeta dice «Face ID», «facial» ni «reconoce»' + (conFace.length ? ': ' + conFace.join(', ') : ''));
    ok(SIN_RETRATO.every(id => retratos[id] === 0), 'El tablero, el servicio médico, el supervisor y la ficha de la persona no enseñan su fotografía (ningún retrato en ' + SIN_RETRATO.map(id => id + '=' + retratos[id]).join(', ') + ')');
    const fT = fotos.filter(f => f[0] === 'teléfono').map(f => f[1]);
    ok(['p-caseta-rojo', 'p-verde', 'p-susp-rojo'].every(id => fT.includes(id + ' reg')) && !fT.some(f => / (sin|primera)$/.test(f)),
      'La caseta enseña su fotografía registrada en cada lectura (Óscar y quien entró ya habían pasado: nunca «Sin fotografía» ni «Tomada ahora»): ' + fT.join(' · '));
    ok(!malas.length, 'Cada tarjeta cabe en la pantalla y sin textos rotos' + (malas.length ? ': ' + malas.join(', ') : ''));
    const nT = notis.filter(n => n[0] === 'teléfono').map(n => n[1]);
    ok(nT.length >= 5 && nT.every(n => /AVBA · Planta/.test(n)), 'Las notificaciones son «AVBA · <planta>» (' + nT.length + ')');
    for (const que of ['Entrada en caseta', 'Intento de ingreso negado', 'Proveedor habilitado', 'NO APTO', 'Mal uso del EPP']) ok(nT.some(n => n.includes(que)), 'Notificación: ' + que);
    // Por correo sólo lo que de verdad sale por correo (al proveedor); a la planta, nada. El NO APTO, sin la presión ni el diagnóstico.
    ok(!nT.some(n => /por correo/i.test(n)), 'Ninguna notificación de la planta promete «También por correo»' + (nT.filter(n => /por correo/i.test(n)).length ? ': ' + nT.filter(n => /por correo/i.test(n))[0].slice(0, 90) : ''));
    const nNo = nT.filter(n => /NO APTO/.test(n));
    ok(nNo.length && nNo.every(n => !/TA\s*\d|\d{2,3}\/\d{2,3}|Hipertensi|grado/i.test(n)), 'La notificación del NO APTO no trae la presión ni el diagnóstico: «' + (nNo[0] || '').slice(0, 110) + '»');
    const chT = choques.filter(x => /^teléfono/.test(x));
    ok(!chT.length, 'Ninguna notificación tapó lo resaltado ni la tarjeta (y una a la vez)' + (chT.length ? ': ' + chT.join(' · ') : ''));

    // El cierre: lo que pasó en ESTA práctica y los siguientes pasos
    const cierre = await texto(tel, '.vg-hoja');
    ok(/accesos? negados?/i.test(cierre) && /Rojo\s*→\s*verde/i.test(cierre) && /NO APTO/i.test(cierre) && /1 de 1/.test(cierre) && /suspendido/i.test(cierre), 'El cierre resume esta práctica: negados, rojo → verde, NO APTO, incidencia cerrada y acceso suspendido');
    const mail = await tel.$eval('.vg-hoja [data-vg="contacto"]', a => a.getAttribute('href')).catch(() => '');
    ok(/^mailto:certificaciones@avba\.com\.mx\?subject=.+/.test(mail), '«Hablemos de su planta» es un correo a certificaciones@avba.com.mx con su asunto');
    await tel.evaluate(() => { try { delete navigator.share; Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); } catch (e) { /* nada */ } });
    await tocar(tel, '.vg-hoja [data-vg="compartir"]', true);
    ok(await esperaQue(tel, () => /Enlace copiado/.test(document.body.innerText), null, 5000), '«Compartir con mi equipo» copia el enlace («Enlace copiado»)');
    ok(await sinLado(tel), 'Nada se sale de lado en el teléfono');
    await tocar(tel, '.vg-hoja [data-vg="otro-guion"]', true);
    ok(await esperaQue(tel, () => window.RD && RD.TOUR && RD.TOUR.paso && RD.TOUR.paso() && RD.TOUR.guion() === 'contratista' && RD.TOUR.paso().id === 'bienvenida', null, 15000), '«Ver el camino de su contratista» abre la visita del contratista');
    await tel.context().close();

    // ══════════════ 2. En una computadora (1280 × 800): en automático, de principio a fin ══════════════
    const pc = await equipo(b, 'computadora', 1280, 800, false, SALA);
    await pc.goto(B + 'app.html?tour=nueva&guion=planta');
    await esperaQue(pc, () => window.RD && RD.TOUR && RD.TOUR.paso && RD.TOUR.paso() && RD.TOUR.paso().id === 'p-bienvenida' && RD.TOUR.listo(), null, 15000);
    await pc.evaluate(() => { RD.TOUR.ritmo = 8; });
    const ta = Date.now();
    await tocar(pc, '.vg-hoja [data-vg="auto-comenzar"]', false);
    ok(await esperaQue(pc, () => RD.TOUR.paso().id === 'p-fin' && RD.TOUR.listo(), null, 150000), 'En automático llega sola al cierre (con RD.TOUR.ritmo = 8, ' + Math.round((Date.now() - ta) / 1000) + ' s)');
    const ea = await estado(pc);
    ok(ea.p07 === 'apto' && ea.tomas.length === 1 && ea.inc.length === 1 && ea.inc[0] === 'cerrada' && ea.vetos.length >= 1, 'En automático hace todo: Óscar apto, la toma NO APTO, la incidencia cerrada y el acceso suspendido');
    await espera(1800);         // la tarjeta del cierre termina de entrar
    const lado = await pc.evaluate(() => { const h = document.querySelector('.vg-hoja').getBoundingClientRect(); return h.width < 600; });
    ok(lado && (await hojaBien(pc)).ok && await sinLado(pc), 'En la computadora la tarjeta cabe (como panel) y nada se sale de lado');
    const chP = choques.filter(x => /^computadora/.test(x));
    ok(!chP.length, 'En la computadora ninguna notificación tapó lo resaltado ni la tarjeta' + (chP.length ? ': ' + chP.join(' · ') : ''));
    const fP = fotos.filter(f => f[0] === 'computadora').map(f => f[1]);
    ok(fP.length >= 3 && fP.every(f => / reg$/.test(f)), 'En automático, cada lectura de la caseta también enseña su fotografía registrada (' + fP.join(' · ') + ')');

    // &cap=medico: arranca en el servicio médico con la práctica preparada
    await pc.goto(B + 'app.html?tour=nueva&guion=planta&cap=medico');
    ok(await esperaQue(pc, () => window.RD && RD.TOUR && RD.TOUR.paso && RD.TOUR.paso() && RD.TOUR.paso().id === 'p-ta' && RD.TOUR.listo() && /^#\/medico/.test(location.hash), null, 20000), '&cap=medico arranca en «El servicio médico, con el mismo QR»');
    const em = await estado(pc);
    ok(em.p07 === 'apto' && em.p07dentro, 'Con la práctica preparada: Óscar ya está apto y dentro de la planta');
    ok(!/cap=/.test(pc.url()), 'El capítulo pedido se quita de la dirección');
    await tocar(pc, '.vg-hoja [data-vg="hazlo"]', false, 'p-ta');
    ok(await esperaQue(pc, () => RD.TOUR.paso().id === 'p-noapto' || RD.TOUR.paso().id === 'p-privado', null, 15000), 'Y sigue desde ahí: la toma 145/94');

    // Un doble toque en «Continuar» no se salta un paso (p-pilares → p-sensible → p-ya-opera no cambian de ruta)
    await pc.goto(B + 'app.html?tour=nueva&guion=planta&cap=porque');
    ok(await esperaQue(pc, () => window.RD && RD.TOUR && RD.TOUR.paso && RD.TOUR.paso() && RD.TOUR.paso().id === 'p-pilares' && RD.TOUR.listo(), null, 20000), '&cap=porque arranca en «¿Por qué AVBA?»');
    for (const ms of [120, 250]) {
      const de = await paso(pc);
      const pt = await pc.evaluate(() => { const r = document.querySelector('.vg-hoja [data-vg="sig"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
      await pc.mouse.click(pt.x, pt.y); await espera(ms); await pc.mouse.click(pt.x, pt.y);
      await espera(900);
      const a = await paso(pc);
      ok(a.i === de.i + 1, 'Doble toque (' + ms + ' ms) en «Continuar» de ' + de.id + ' → ' + a.id + ' (sin saltarse un paso)');
      await esperaQue(pc, () => RD.TOUR.listo(), null, 10000);
    }

    // Con red lenta, el lector del OCR todavía no está listo: a lo más unos segundos y sigue con la lectura de muestra, sin tiempo
    await pc.goto(B + 'app.html?tour=nueva&guion=planta&cap=documentos');
    ok(await esperaQue(pc, () => window.RD && RD.TOUR && RD.TOUR.paso && RD.TOUR.paso() && RD.TOUR.paso().id === 'p-sat' && RD.TOUR.listo(), null, 20000), '&cap=documentos arranca en la opinión del SAT');
    await pc.evaluate(() => { RD.OCR.listo = () => false; RD.OCR.preparar = () => new Promise(() => {}); RD.OCR.leer = () => new Promise(() => {}); });
    const tl = Date.now();
    await tocar(pc, '.vg-hoja [data-vg="hazlo"]', false, 'p-sat');
    ok(await esperaQue(pc, () => RD.TOUR.paso().id === 'p-sat-rechazo' && RD.TOUR.listo(), null, 20000), 'Sin el lector listo, la visita sigue con la muestra en ' + Math.round((Date.now() - tl) / 1000) + ' s (no se queda en «Preparando el lector…»)');
    const tR = await texto(pc, '.vg-hoja .vg-tit'), mR = (await estado(pc)).med;
    ok(/Rechazado/.test(tR) && !/en \d/.test(tR) && mR && !mR.ocr, 'Y sin decir tiempo: «' + tR + '»');

    await pc.context().close();

    // ══════════════ 3. En una sala de la demostración: el menú y la invitación del proveedor nuevo ══════════════
    const sl = await equipo(b, 'sala', 1280, 800, false, SALA);
    await sl.goto(B + 'app.html#/proveedor/E4');
    await esperaQue(sl, () => !!document.querySelector('.vg-invita'), null, 15000);
    const inv = await sl.$eval('.vg-invita', a => a.getAttribute('href')).catch(() => '');
    ok(/tour=nueva/.test(inv) && /guion=contratista/.test(inv), 'El portal del proveedor nuevo (E4) invita a la visita del contratista: ' + inv.replace(/^.*\?/, '?'));
    ok(!(await sl.evaluate(() => RD.TOUR && RD.TOUR.activo)), 'En una sala de la demostración la visita no arranca sola');
    await sl.click('#perfil-btn').catch(() => {});
    await esperaQue(sl, () => !!document.querySelector('.menu-perfiles'), null, 5000);
    const menu = await sl.$$eval('.menu-perfiles a', l => l.map(a => [a.getAttribute('href'), a.innerText.replace(/\s+/g, ' ')]));
    const vPlanta = menu.find(m => /tour=nueva/.test(m[0]) && !/guion=contratista/.test(m[0]));
    const vContr = menu.find(m => /guion=contratista/.test(m[0]));
    ok(!!vPlanta && !!vContr, 'El menú de perfiles ofrece las dos visitas: ' + [vPlanta, vContr].filter(Boolean).map(m => '«' + m[1].slice(0, 40) + '»').join(' y '));
    await sl.context().close();

    const sala = await (await fetch(B + 'sala.php?sala=' + SALA + '&desde=0')).json().catch(() => ({}));
    ok(!practicaSala.length, 'Ninguna petición a sala.php con el código de una práctica' + (practicaSala.length ? ': ' + practicaSala.slice(0, 2).join(' · ') : ''));
    ok(sala && (sala.ok !== false), 'La sala de la demostración sigue ahí (' + SALA + ')');
    ok(!afuera.length, 'Nada se pidió fuera de localhost' + (afuera.length ? ': ' + afuera.slice(0, 3).join(' · ') : ''));
  } catch (e) {
    fallas++;
    console.log('FALLA ' + (e && e.stack || e));
  } finally {
    await b.close();
  }
  console.log(fallas ? '\n' + fallas + ' falla(s)' : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
