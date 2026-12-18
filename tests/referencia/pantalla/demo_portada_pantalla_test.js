// PORTADA de la demostración (demo/documental/index.html), la que abre el comité de la planta (gerencia, Seguridad e Higiene,
// Compras, RH y TI) en una junta o cada quien en su teléfono. Datos ficticios. En 390, 768 y 1280 px:
//  · El botón principal es la visita guiada (app.html?tour=nueva): en el encabezado (en el teléfono con texto, no sólo el icono),
//    el héroe y el cierre; el secundario «Abrir la demostración en vivo» (#c-sala). Al tocar la visita se precarga el lector de
//    documentos (OCR: lib/tesseract-7.0.0) y lleva el nombre de la planta de la sala.
//  · El siguiente paso: «Hablemos de su planta» con su mailto: a certificaciones@avba.com.mx y el asunto de RD.CONTACTO (arriba y
//    al final); «Compartir con mi equipo» copia el enlace de la portada; WhatsApp no se ofrece (RD.CONTACTO.whatsapp vacío).
//  · Las secciones nuevas: lo que está en juego (responsabilidad solidaria, REPSE, SUA y opiniones), los 6 módulos con su color y
//    «Verlo en la visita ›» a su capítulo (&cap=), «Ya en operación» / «Nuevo», el camino del contratista con lo automático en
//    morado, «Funciona con lo que ya tienen», ¿Por qué AVBA? (4 pilares, beneficios, tiempo récord con fechas), «Su información no
//    sale de nuestros servidores», las preguntas de Compras, RH y TI y el cierre.
//  · Honestidad: nada de «1 o 2 segundos», WhatsApp sólo «si su planta lo pide», NOM-030-SSA2-2009 completa, «bitácora de lo
//    importante», sin precios, porcentajes de disponibilidad, certificaciones ni respaldos.
//  · Nada encimado ni cortado con «…», nada que se salga de lado, pesos de letra hasta 800, la letra Inter de la propia carpeta,
//    el ancla de la sala no queda debajo del encabezado, 0 errores de consola y nada pedido fuera de localhost.
//  · Crear la sala enciende el modo presentador en ese equipo (RD.presentador); el interruptor lo apaga.
//  · La verificación del rostro (pedido del usuario, 18/12/2026: «mencionar que manejamos ingresos por Face ID que es más seguro»):
//    en el héroe (su sello con icono y el texto principal), en el módulo «Control de accesos» (las tarjetas siguen parejas: 3 puntos
//    cada una), en «Lo que está en juego», en «Ya en operación» (junto con el QR: sigue en 6 puntos) y en la pregunta «¿Y si alguien
//    usa la credencial de otro?» (la primera vez se toma su fotografía; desde la siguiente sale en grande; si no es suya, se cambia;
//    dónde se guarda —una vigente por persona, con una copia en los equipos— y quién la ve: la caseta, el administrador de accesos
//    de la planta y Administración AVBA; el servicio médico, el contratista y el tablero, no). Su información sensible también la
//    nombra («la fotografía del rostro», en los servidores de AVBA). Nunca «Face ID» (es una marca de Apple), ni en la página ni en
//    ningún archivo de la demo, y toda frase que dice «facial» dice también «automática» y «si su planta lo pide» o está en «Para la
//    operación real»: la plataforma no reconoce caras sola.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const B = process.env.DEMO_URL || 'http://localhost:8794/demo/documental/';
const ORIGEN = new URL(B).origin;
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const espera = ms => new Promise(r => setTimeout(r, ms));

async function equipo(b, nombre, ancho, alto, movil, opts) {
  const ctx = await b.newContext(Object.assign({ viewport: { width: ancho, height: alto }, deviceScaleFactor: 1, isMobile: !!movil, hasTouch: !!movil, timezoneId: 'America/Monterrey', locale: 'es-MX' }, opts || {}));
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: ORIGEN }).catch(() => {});
  const p = await ctx.newPage();
  p.__fuera = []; p.__pedidos = [];
  p.on('pageerror', e => { fallas++; console.log('  [error de la página · ' + nombre + '] ' + e.message); });
  p.on('console', m => { if (m.type() === 'error') { fallas++; console.log('  [consola · ' + nombre + '] ' + m.text()); } });
  p.on('request', r => { const u = r.url(); p.__pedidos.push(u); if (!u.startsWith(ORIGEN + '/') && !/^(data|blob|about):/.test(u)) p.__fuera.push(u); });
  return p;
}

// Lo que se revisa de la página en cada ancho (todo en el navegador, sin animaciones de desplazamiento)
const revisar = p => p.evaluate(() => {
  const r = { encimados: [], cortados: [], pesos: [], lado: document.documentElement.scrollWidth > innerWidth + 1 };
  const visible = e => { const s = getComputedStyle(e); if (s.visibility === 'hidden' || s.display === 'none') return false; const q = e.getBoundingClientRect(); return q.width > 1 && q.height > 1 && !!e.offsetParent; };
  const nombre = e => (e.id ? '#' + e.id : e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.split(' ')[0] : '')) + ' «' + (e.innerText || '').replace(/\s+/g, ' ').slice(0, 40) + '»';
  // Dentro de un carrusel del teléfono, sólo lo que está a la vista del carrusel
  const enVistaCar = e => { const c = e.closest('.car'); if (!c || getComputedStyle(c).display !== 'flex') return true; const a = c.getBoundingClientRect(), q = e.getBoundingClientRect(); return q.left >= a.left - 1 && q.right <= a.right + 1; };
  const sel = 'main h1, body h1, h2, h3, p, li, a, button, summary, .etq, .lp-cifras-in b, .lp-cifras-in small, .lp-equipos div, time';
  const els = [...document.querySelectorAll(sel)].filter(e => !e.closest('.lp-mock') && !e.closest('#toasts') && !e.closest('details:not([open]) > :not(summary)') && visible(e) && enVistaCar(e));
  const html = document.documentElement, antes = html.style.scrollBehavior;
  html.style.scrollBehavior = 'auto';
  for (const e of els) {
    const q0 = e.getBoundingClientRect();
    const top = q0.top + scrollY;
    window.scrollTo(0, Math.max(0, top - innerHeight / 2 + Math.min(q0.height, innerHeight / 2) / 2));
    const q = e.getBoundingClientRect();
    const pts = [[q.left + q.width / 2, q.top + Math.min(q.height / 2, 14)], [q.left + Math.min(8, q.width / 2), q.top + Math.min(q.height / 2, 10)]];
    for (const [x, y] of pts) {
      if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue;
      const a = document.elementFromPoint(x, y);
      if (a && a.closest('#toasts')) continue;              // el aviso de «Compartir» se va solo
      if (!a || !(a === e || e.contains(a) || a.contains(e))) { r.encimados.push(nombre(e) + ' bajo ' + (a ? nombre(a) : '¿nada?')); break; }
    }
  }
  html.style.scrollBehavior = antes;
  for (const e of document.querySelectorAll('body *')) {
    if (e.closest('.lp-mock') || !visible(e)) continue;
    const s = getComputedStyle(e);
    if (s.textOverflow === 'ellipsis' && e.scrollWidth > e.clientWidth + 1) r.cortados.push(nombre(e));
    if (+s.fontWeight > 800) r.pesos.push(nombre(e) + ' ' + s.fontWeight);
  }
  window.scrollTo(0, 0);
  return r;
});

(async () => {
  const b = await chromium.launch();
  try {
    // Ningún archivo de la demo dice «Face ID» (la portada, la app, la visita guiada, sus estilos ni la sala)
    const DIR = path.join(__dirname, '../../../demo/documental');
    const archivos = ['index.html', 'app.html', 'sala.php'].concat(fs.readdirSync(path.join(DIR, 'js')).map(f => 'js/' + f), fs.readdirSync(path.join(DIR, 'css')).map(f => 'css/' + f));
    const conFaceId = archivos.filter(f => /face\s*-?\s*id/i.test(fs.readFileSync(path.join(DIR, f), 'utf8')));
    ok(!conFaceId.length, 'Ningún archivo de la demo dice «Face ID» (' + archivos.length + ' archivos revisados)' + (conFaceId.length ? ': ' + conFaceId.join(', ') : ''));
    const TAM = [['teléfono', 390, 844, true], ['tableta', 768, 1024, true], ['computadora', 1280, 800, false]];
    for (const [nombre, w, h, movil] of TAM) {
      const p = await equipo(b, nombre, w, h, movil);
      await p.goto(B + 'index.html', { waitUntil: 'networkidle' });
      await p.evaluate(() => document.fonts.ready);
      const d = await p.evaluate(() => {
        const t = s => { const e = document.querySelector(s); return e ? e.innerText.replace(/\s+/g, ' ').trim() : ''; };
        const href = s => { const e = document.querySelector(s); return e ? e.getAttribute('href') : ''; };
        const mods = [...document.querySelectorAll('#modulos .lp-mod')].map(m => ({ h: m.querySelector('h3').innerText, ver: m.querySelector('.lp-ver').getAttribute('href'), ic: Math.round(m.querySelector('.ic-g').getBoundingClientRect().width), borde: getComputedStyle(m).borderTopColor }));
        const pil = [...document.querySelectorAll('#porque .lp-pilares > div')].map(x => ({ h: x.querySelector('h3').innerText, ic: Math.round(x.querySelector('.ic-g').getBoundingClientRect().width) }));
        const visibleTop = document.querySelector('#top-vg');
        return {
          topVg: t('#top-vg'), topVgHref: href('#top-vg'), topVgW: Math.round(visibleTop.getBoundingClientRect().width),
          vgIr: t('#vg-ir'), vgIrHref: href('#vg-ir'), vgFin: href('#vg-fin'),
          sec: [...document.querySelectorAll('.lp-hero .lp-btn.borde')].map(a => a.getAttribute('href') + ' ' + a.innerText.trim()),
          contactos: [...document.querySelectorAll('[data-contacto]')].map(a => a.getAttribute('href')),
          hablemos: href('#hablemos'), wa: document.querySelector('#whatsapp').hidden, asunto: RD.CONTACTO.asunto,
          juego: t('#en-juego'), opera: t('#ya-opera'), integra: t('#integra'), porque: t('#porque'), seg: t('#seguridad'),
          faq: document.querySelectorAll('#preguntas details').length, faqT: [...document.querySelectorAll('#preguntas summary')].map(s => s.innerText.trim()),
          cierre: t('#cierre'), mods, pil, beneficios: document.querySelectorAll('#porque .lp-mas li').length,
          record: [...document.querySelectorAll('#tiempo-record time')].map(x => x.getAttribute('datetime')),
          flujo: document.querySelectorAll('#flujo .lp-flujo li').length, auto: [...document.querySelectorAll('#flujo li.auto .n')].map(n => getComputedStyle(n, '::before').backgroundColor),
          contratista: href('#flujo .lp-flujo-pie a'),
          fuente: document.fonts.check('800 16px "AVBA Inter"') && document.fonts.check('400 16px "AVBA Inter"') && getComputedStyle(document.body).fontFamily.includes('AVBA Inter'),
          texto: document.body.innerText, todo: (() => { const c = document.body.cloneNode(true); c.querySelectorAll('script, style, [hidden]').forEach(x => x.remove()); return c.textContent.replace(/\s+/g, ' '); })(),
          alto: document.documentElement.scrollHeight, comentario: /BLOQUE «Ya en operación \/ Nuevo para su planta»[\s\S]*Para quitarlo[\s\S]*<section id="ya-opera"/.test(document.documentElement.innerHTML),
          scrollPad: getComputedStyle(document.documentElement).scrollPaddingTop,
          // La verificación del rostro, en cada lugar donde se menciona (textContent: el sello del héroe no se ve en el teléfono)
          rostro: (() => {
            const tc = s => { const e = document.querySelector(s); return e ? e.textContent.replace(/\s+/g, ' ').trim() : ''; };
            const sello = [...document.querySelectorAll('.lp-hero .lp-confianza > span')].find(x => /Verificación del rostro/.test(x.textContent));
            const faq = [...document.querySelectorAll('#preguntas details')].find(x => /credencial de otro/.test(x.querySelector('summary').textContent));
            return { sello: sello ? sello.textContent.trim() : '', selloIc: !!(sello && sello.querySelector('svg.ic')), selloAncho: sello ? Math.round(sello.getBoundingClientRect().width) : 0,
              lead: tc('.lp-hero p.lead'), modulo: tc('#modulos .lp-mod.m-acc'), puntos: [...document.querySelectorAll('#modulos .lp-mod')].map(m => m.querySelectorAll('li').length),
              juego: tc('#en-juego'), opera: tc('#ya-opera .ya'), operaN: document.querySelectorAll('#ya-opera .ya li').length, faq: faq ? faq.textContent.replace(/\s+/g, ' ').trim() : '', faqIc: !!(faq && faq.querySelector('summary svg.ic')),
              seg: tc('#seguridad'), incluye: tc('#presenta ul.incluye:not(.prod)'),
              guion: tc('#presenta ol.guion'), real: (() => { const h = [...document.querySelectorAll('h3')].find(x => /Para la operación real/.test(x.textContent)); return h && h.nextElementSibling ? h.nextElementSibling.textContent.replace(/\s+/g, ' ') : ''; })() };
          })(),
          // Cada frase que dice «facial» (en todo el cuerpo, también lo plegado y lo oculto): dónde está y si cumple la regla
          faciales: (() => {
            const h = [...document.querySelectorAll('h3')].find(x => /Para la operación real/.test(x.textContent));
            const real = h && h.nextElementSibling, bloques = new Set(), r = [];
            const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
            for (let n = w.nextNode(); n; n = w.nextNode()) if (/facial/i.test(n.nodeValue) && !n.parentElement.closest('script, style')) bloques.add(n.parentElement.closest('p, li, summary, h1, h2, h3, td, dd') || n.parentElement);
            for (const b of bloques) {
              const enReal = !!real && real.contains(b);
              for (const s of b.textContent.replace(/\s+/g, ' ').split(/(?<=[.!?;])\s+/)) if (/facial/i.test(s)) r.push({ s: s.trim(), real: enReal, ok: enReal || (/automátic/i.test(s) && /si su planta lo pide/i.test(s)) });
            }
            return r;
          })(),
          html: document.documentElement.outerHTML
        };
      });
      const tag = ' (' + w + ' px)';
      ok(/visita guiada/i.test(d.topVg) && /app\.html\?tour=nueva$/.test(d.topVgHref) && d.topVgW > 90, 'Encabezado: «' + d.topVg + '» con texto (' + d.topVgW + ' px) → app.html?tour=nueva' + tag);
      ok(/Visita guiada/.test(d.vgIr) && /app\.html\?tour=nueva$/.test(d.vgIrHref) && /app\.html\?tour=nueva$/.test(d.vgFin), 'El héroe («' + d.vgIr + '») y el cierre: la visita guiada → app.html?tour=nueva' + tag);
      ok(d.sec.length === 1 && /^#c-sala Abrir la demostración en vivo/.test(d.sec[0]), 'Secundario: «Abrir la demostración en vivo» → #c-sala' + tag);
      const asuntoOk = u => { try { const q = new URL(u); return q.protocol === 'mailto:' && q.pathname === 'certificaciones@avba.com.mx' && q.searchParams.get('subject') === d.asunto && /portada/.test(q.searchParams.get('body')); } catch (e) { return false; } };
      ok(d.contactos.length >= 3 && d.contactos.every(asuntoOk) && asuntoOk(d.hablemos), '«Hablemos de su planta» (arriba y al final): mailto: a certificaciones@avba.com.mx con el asunto «' + d.asunto + '» (' + d.contactos.length + ' enlaces)' + tag);
      ok(d.wa === true, 'Sin número de WhatsApp en RD.CONTACTO, no se ofrece WhatsApp' + tag);
      ok(/responder solidariamente/.test(d.juego) && ['REPSE', 'SUA', 'SAT', 'IMSS'].every(x => d.juego.includes(x)) && /IMSS o su SUA/.test(d.juego) && !/evita multas/i.test(d.juego), '«Lo que está en juego»: responsabilidad solidaria, REPSE, SUA, SAT e IMSS, y la caseta sin IMSS o SUA' + tag);
      ok(/Ya en operación/.test(d.opera) && /Nuevo/.test(d.opera) && /Revisión documental/.test(d.opera) && /simuladas en la demostración/.test(d.opera) && d.comentario, '«Ya en operación» y «Nuevo para su planta» en un solo bloque (#ya-opera) con su comentario para quitarlo' + tag);
      ok(['Excel, tal cual', 'Drive cada hora', 'SharePoint', 'Su credencial actual: se evalúa', 'QR impreso desde la plataforma', 'Torniquetes: se evalúan'].every(x => d.integra.includes(x)), '«Funciona con lo que ya tienen»: Excel, Drive, SharePoint, la credencial (se evalúa con una muestra) y los torniquetes (se evalúan)' + tag);
      const capOk = d.mods.length === 6 && d.mods.every(m => /^app\.html\?tour=nueva&cap=(tablero|caseta|documentos|medico|incidencias|control|porque)$/.test(m.ver) && m.ic >= 48) && new Set(d.mods.map(m => m.borde)).size === 6;
      ok(capOk, 'Los 6 módulos con su color, su icono de 48 px o más y «Verlo en la visita ›» a su capítulo: ' + d.mods.map(m => m.ver.replace(/^.*cap=/, '')).join(', ') + tag);
      ok(d.flujo === 8 && d.auto.length === 3 && d.auto.every(c => c === 'rgb(107, 33, 168)') && /guion=contratista/.test(d.contratista), 'El camino del contratista: 8 pasos, lo automático en morado y «Ver el camino de su contratista»' + tag);
      ok(d.pil.length === 4 && ['Infraestructura de AVBA', 'Somos los programadores', 'Mejora continua', 'Adaptaciones en tiempo récord'].every((x, i) => d.pil[i].h === x) && d.pil.every(x => x.ic >= 48) && d.beneficios >= 8, '¿Por qué AVBA?: los 4 pilares con su icono de 48 px y ' + d.beneficios + ' beneficios' + tag);
      ok(d.record.length === 5 && d.record.every(x => /^2026-12-1[5-7]$/.test(x)) && /hospedaje que contrata y administra AVBA/.test(d.porque) && /base de datos propia/.test(d.porque), 'Tiempo récord con fechas (' + d.record.join(', ') + ') y la infraestructura explicada con precisión (el hospedaje de AVBA, una base de datos propia)' + tag);
      ok(/no sale de nuestros servidores/i.test(d.seg) && /HTTPS/.test(d.seg) && /se lee en el equipo/.test(d.seg), '«Su información no sale de nuestros servidores» con su dibujo' + tag);
      ok(d.faq >= 9 && ['cotiza', 'empezar', 'soporte', 'datos', 'internet', 'credencial de otro', 'servidores privados'].every(x => d.faqT.some(s => s.toLowerCase().includes(x))), 'Preguntas de Compras, RH y TI: ' + d.faq + tag);
      // La verificación del rostro (la fotografía de la ficha de cada persona: el guardia compara el rostro; no es «Face ID»)
      const R = d.rostro;
      ok(R.sello === 'Verificación del rostro en cada ingreso' && R.selloIc && (w <= 560 || R.selloAncho > 150) && /Control de accesos con verificación del rostro/.test(R.lead),
        'Héroe: el sello «' + R.sello + '» con su icono' + (w <= 560 ? ' (en el teléfono los sellos no se ven)' : ' (' + R.selloAncho + ' px)') + ' y «Control de accesos con verificación del rostro» en el texto principal' + tag);
      ok(/Su fotografía en grande en cada ingreso: el guardia compara el rostro/.test(R.modulo) && !/sólo escanea/.test(R.modulo) && R.puntos.length === 6 && R.puntos.every(n => n === 3),
        'Módulo «Control de accesos»: «Su fotografía en grande en cada ingreso: el guardia compara el rostro», y las 6 tarjetas parejas (' + R.puntos.join(', ') + ' puntos)' + tag);
      ok(/con su fotografía, el guardia confirma que es la misma persona/.test(R.juego), '«Nadie entra sin sus papeles»: con su fotografía, el guardia confirma que es la misma persona' + tag);
      ok(/Control de accesos con QR y verificación del rostro, o con la credencial impresa de la planta/.test(R.opera) && R.operaN === 6,
        '«Ya en operación»: «Control de accesos con QR y verificación del rostro, o con la credencial impresa de la planta» (' + R.operaN + ' puntos, como antes)' + tag);
      ok(R.faqIc && /La primera vez que entra, la caseta toma su fotografía/.test(R.faq) && /Desde su siguiente ingreso aparece en grande para que el guardia compare el rostro con quien tiene enfrente/.test(R.faq) &&
        /una credencial se presta; el rostro no/.test(R.faq) && /Si la de la primera vez no es suya, el guardia o la planta la cambian/.test(R.faq) &&
        /Se guarda en los servidores de AVBA \(una vigente por persona\)/.test(R.faq) && /guardan una copia para seguir trabajando sin internet/.test(R.faq) &&
        /La ven la caseta, el administrador de accesos de su planta y Administración AVBA \(el servicio médico, el contratista y el tablero, no\)/.test(R.faq) &&
        /Cuánto tiempo se conserva y el aviso de privacidad se acuerdan con su planta/.test(R.faq) && /comparación facial automática \(al registrarlo[^.]*se integra si su planta lo pide/i.test(R.faq) &&
        !/servicio médico y quienes administran|una sola vez|antes de dejarlo pasar/.test(R.faq),
        'La pregunta «¿Y si alguien usa la credencial de otro?»: la primera vez se toma, desde la siguiente se compara, si no es suya se cambia, dónde se guarda, quién la ve (el servicio médico no) y la comparación automática sólo si su planta lo pide' + tag);
      ok(/Credenciales, la fotografía del rostro, datos médicos/.test(R.seg) && /La fotografía del rostro sí va a los servidores de AVBA/.test(R.seg) && /la fotografía del rostro, en los servidores de AVBA/.test(d.todo),
        'Su información sensible nombra la fotografía del rostro (en los servidores de AVBA), aparte de las fotos de las credenciales (en la caseta)' + tag);
      ok(/su fotografía se toma en su primer ingreso y, desde la siguiente lectura, sale en grande para comparar el rostro/.test(R.incluye),
        '«Todo lo que incluye»: la fotografía se toma en su primer ingreso y, desde la siguiente lectura, sale en grande' + tag);
      ok(/Comparación facial automática/.test(R.real) && /hoy, el guardia compara el rostro con la fotografía que se le tomó en su primer ingreso/.test(R.real) &&
        /Es su primer ingreso: la caseta le toma su fotografía y, desde la siguiente lectura, sale en grande para comparar el rostro/.test(R.guion),
        '«Para la operación real»: la comparación facial AUTOMÁTICA (hoy compara el guardia); el guion: VERDE, su primer ingreso le toma su fotografía' + tag);
      ok(/¿Lo vemos con los datos de su planta\?/.test(d.cierre) && /Hablemos de su planta/.test(d.cierre) && /Compartir con mi equipo/.test(d.cierre), 'El cierre con el siguiente paso' + tag);
      // Honestidad (todo el texto, también lo plegado)
      const tx = d.todo;
      ok(!/1 o 2 segundos/.test(tx), 'Ningún «1 o 2 segundos»' + tag);
      const was = tx.split(/(?<=[.!?;])\s+/).filter(s => /WhatsApp/.test(s));
      ok(was.length >= 1 && was.every(s => /si su planta lo pide/.test(s)), 'WhatsApp sólo como «se integra si su planta lo pide» (' + was.length + ')' + tag + (was.every(s => /si su planta lo pide/.test(s)) ? '' : ': ' + was.filter(s => !/si su planta lo pide/.test(s)).join(' · ')));
      ok((tx.match(/NOM-030/g) || []).length === (tx.match(/NOM-030-SSA2-2009/g) || []).length, 'NOM-030 siempre como NOM-030-SSA2-2009' + tag);
      ok(!/plataforma compartida de terceros/.test(tx) && /proveedor de hospedaje y su ubicación se informan a su área de TI/.test(tx), 'Sin «plataforma compartida de terceros»: el proveedor de hospedaje se informa a TI y se acuerda en el contrato' + tag);
      const correos = tx.split(/(?<=[.!?;])\s+/).filter(s => /\b(reportes?|tablero)\b/i.test(s) && /por correo/.test(s));
      ok(correos.every(s => !/(Excel y PDF en un toque, y por correo|Reportes por periodo, y por correo)/.test(s)), 'Los reportes del tablero no se prometen por correo (sólo las incidencias del turno y los carnets)' + tag);
      ok(!/credencial que ya traen|lee su credencial impresa actual/.test(tx), 'La credencial actual no se promete: se evalúa con una muestra o un QR impreso' + tag);
      ok(!/auténtica|bitácora de cada cambio|tiempo real en|\bISO \d|respaldo|99[.,]\d|\$\s?\d|testimonio|evita multas/i.test(tx) && !/\bSLA\b/.test(tx), 'Sin promesas de más: ni «auténtica», ni «bitácora de cada cambio», SLA, certificaciones, respaldos ni precios' + tag);
      ok(!/face\s*-?\s*id/i.test(tx) && !/face\s*-?\s*id/i.test(d.html), 'Nunca «Face ID» (ni «FaceID»: es una marca de Apple), ni en el texto ni en el código de la página: se dice «verificación del rostro»' + tag);
      const malF = d.faciales.filter(x => !x.ok);
      ok(d.faciales.length >= 2 && !malF.length && d.faciales.some(x => x.real) && d.faciales.some(x => !x.real),
        'Toda frase con «facial» dice «automática» y «si su planta lo pide» o está en «Para la operación real» (' + d.faciales.length + ' frases)' + tag + (malF.length ? ': ' + malF.map(x => '«' + x.s.slice(0, 80) + '»').join(' · ') : ''));
      ok(d.fuente, 'La letra Inter de la propia carpeta (400 y 800) en el cuerpo' + tag);
      ok(d.scrollPad === '72px', 'scroll-padding-top: 72px (el ancla no queda bajo el encabezado)' + tag);
      const rv = await revisar(p);
      ok(!rv.lado, 'Nada se sale de lado' + tag);
      ok(!rv.encimados.length, 'Nada encimado' + tag + (rv.encimados.length ? ': ' + rv.encimados.slice(0, 6).join(' · ') : ''));
      ok(!rv.cortados.length, 'Nada cortado con «…»' + tag + (rv.cortados.length ? ': ' + rv.cortados.join(' · ') : ''));
      ok(!rv.pesos.length, 'Pesos de letra hasta 800' + tag + (rv.pesos.length ? ': ' + rv.pesos.slice(0, 5).join(' · ') : ''));
      console.log('     alto de la página: ' + d.alto + ' px ≈ ' + (d.alto / h).toFixed(1) + ' pantallas' + tag);
      if (w === 390) ok(d.alto / h <= 9, 'En el teléfono la portada mide menos de 9 pantallas (antes ~11.4)');

      // El ancla de la sala no queda debajo del encabezado (y el bloque de quien presenta se abre)
      await p.evaluate(() => { document.documentElement.style.scrollBehavior = 'auto'; });
      await p.click('.lp-hero .lp-btn.borde');
      await espera(300);
      const ancla = await p.evaluate(() => ({ top: document.querySelector('#c-sala').getBoundingClientRect().top, cab: document.querySelector('header.top').getBoundingClientRect().bottom, abierto: document.querySelector('#presenta-d').open }));
      ok(ancla.abierto && ancla.top >= ancla.cab - 1, '«Abrir la demostración en vivo» lleva a la sala, abierta y debajo del encabezado (' + Math.round(ancla.top) + ' ≥ ' + Math.round(ancla.cab) + ')' + tag);

      // «Compartir con mi equipo»: copia el enlace de la portada y lo dice
      await p.evaluate(() => { try { delete navigator.share; } catch (e) { /* nada */ } Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); });
      await p.click('#compartir');
      const aviso = await p.waitForFunction(() => { const t = document.querySelector('#toasts .toast'); return t && t.textContent; }, null, { timeout: 4000 }).then(x => x.jsonValue()).catch(() => '');
      const copiado = await p.evaluate(() => navigator.clipboard.readText()).catch(() => '');
      ok(/Enlace copiado/.test(aviso) && copiado === B + 'index.html', '«Compartir con mi equipo» copia el enlace de la portada (' + copiado.replace(/^.*\/demo/, '…/demo') + ') y avisa «' + aviso.slice(0, 30) + '…»' + tag);

      // Crear la sala enciende el modo presentador (sólo en el teléfono y la computadora: es la misma página)
      if (w !== 768) {
        ok(!(await p.evaluate(() => document.documentElement.classList.contains('rd-presentador'))), 'Antes de crear la sala, este equipo no está en modo presentador' + tag);
        await p.fill('#planta', 'Planta de prueba (demo)');
        await p.click('#crear');
        await p.waitForFunction(() => /^[A-Z0-9]{4,6}$/.test(document.querySelector('#codigo').textContent), null, { timeout: 8000 }).catch(() => {});
        const s = await p.evaluate(() => ({ cod: document.querySelector('#codigo').textContent, ls: localStorage.getItem('rdemo_presentador'), cls: document.documentElement.classList.contains('rd-presentador'), sw: document.querySelector('#presentador').checked, vg: document.querySelector('.pq.vg a').getAttribute('href'), mail: document.querySelector('#hablemos').getAttribute('href') }));
        ok(s.ls === '1' && s.cls && s.sw, 'Crear la sala (' + s.cod + ') enciende el modo presentador: rdemo_presentador, la clase rd-presentador y el interruptor' + tag);
        ok(/app\.html\?tour=nueva&planta=Planta%20de%20prueba/.test(s.vg), 'La tarjeta «Visita guiada» de la sala, con su QR y la planta' + tag);
        const cuerpo = new URL(s.mail).searchParams.get('body') || '';
        ok(cuerpo.includes('Planta de prueba (demo)') && cuerpo.includes('sala ' + s.cod) && cuerpo.includes('portada'), 'El correo lleva la planta, la sala y «portada»' + tag);
        const rvS = await revisar(p);
        ok(!rvS.lado && !rvS.encimados.length && !rvS.cortados.length, 'Con la sala abierta, nada encimado, cortado ni de lado' + tag + (rvS.encimados.length ? ': ' + rvS.encimados.slice(0, 4).join(' · ') : '') + (rvS.cortados.length ? ' cortados: ' + rvS.cortados.join(' · ') : ''));
        await p.click('#presentador');
        ok(await p.evaluate(() => !document.documentElement.classList.contains('rd-presentador') && !localStorage.getItem('rdemo_presentador')), 'El interruptor apaga el modo presentador' + tag);
        await p.click('#presentador');
      }

      // La visita: precarga el OCR al tocarla y lleva la planta de la sala
      if (w === 1280) {
        const antes = p.__pedidos.length, docs = [];
        p.on('request', r => { if (r.resourceType() === 'document') docs.push(r.url()); });
        await p.evaluate(() => { document.documentElement.style.scrollBehavior = 'auto'; window.scrollTo(0, 0); });
        await Promise.all([p.waitForURL(/app\.html\?tour=nueva/, { timeout: 10000 }).catch(() => {}), p.click('#vg-ir')]);
        await espera(600);
        const ocr = p.__pedidos.slice(antes).filter(u => /lib\/tesseract-7\.0\.0\/(tesseract\.min\.js|worker\.min\.js|tesseract-core-simd-lstm\.(js|wasm)|spa\.traineddata\.gz)$/.test(u));
        ok(docs.length >= 1 && /app\.html\?tour=nueva&planta=Planta(\+|%20)de(\+|%20)prueba/.test(docs[0]), 'La visita abre con la planta de la sala: ' + (docs[0] || '').replace(/^.*\//, ''));
        ok(new Set(ocr.map(u => u.replace(/^.*\//, ''))).size === 5, 'Al tocar la visita se precarga el lector de documentos (' + new Set(ocr.map(u => u.replace(/^.*\//, ''))).size + ' de 5 archivos de lib/tesseract-7.0.0)');
      }
      ok(!p.__fuera.length, 'Nada pedido fuera de ' + ORIGEN + tag + (p.__fuera.length ? ': ' + p.__fuera.slice(0, 3).join(' · ') : ''));
      await p.context().close();
    }

    // 1440 px: nada encimado ni de lado
    const g = await equipo(b, 'pantalla grande', 1440, 900, false);
    await g.goto(B + 'index.html', { waitUntil: 'networkidle' });
    const rg = await revisar(g);
    ok(!rg.lado && !rg.encimados.length && !rg.cortados.length, '1440 px: nada encimado, cortado ni de lado' + (rg.encimados.length ? ': ' + rg.encimados.slice(0, 4).join(' · ') : ''));
    await g.context().close();

    // Con «reducir movimiento», nada se mueve solo
    const rm = await equipo(b, 'sin movimiento', 1280, 800, false, { reducedMotion: 'reduce' });
    await rm.goto(B + 'index.html', { waitUntil: 'networkidle' });
    const anim = await rm.evaluate(() => [...document.querySelectorAll('.lp-btn .pl, .lp-chip, .lp-tubo .linea')].map(e => getComputedStyle(e).animationName).filter(n => n && n !== 'none'));
    ok(!anim.length, 'Con «reducir movimiento» se detienen las animaciones de la portada' + (anim.length ? ': ' + anim.join(', ') : ''));
    await rm.context().close();
  } catch (e) {
    fallas++;
    console.log('FALLA ' + (e && e.stack || e));
  } finally {
    await b.close();
  }
  console.log(fallas ? '\n' + fallas + ' falla(s)' : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
