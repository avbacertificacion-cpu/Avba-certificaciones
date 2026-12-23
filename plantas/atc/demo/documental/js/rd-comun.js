/* AVBA — DEMO de revisión documental · lo que comparten la portada (index.html)
   y la app (app.html). Va ANTES que los demás programas de la demo.

   RD.CONTACTO      a dónde escribe el cliente («Hablemos de su planta»). Se cambia
                    AQUÍ y en ningún otro lugar. whatsapp: sólo números, con la lada
                    del país (p. ej. 52 y el número a 10 dígitos); vacío = no se ofrece.
   RD.contacto      .hay() · .mailto(ctx) · .whatsapp(ctx) · .portada() ·
                    .compartir(opts) → 'compartido' | 'copiado' | 'cancelado' | 'no'
                    ctx = { planta, sala, origen } (lo que se vio, para el correo).
   RD.presentador   el modo de quien presenta: con él se ven los atajos de la
                    demostración. Se guarda en este equipo (rdemo_presentador) y pone
                    la clase «rd-presentador» en <html>. .activo() · .poner(bool) ·
                    .alCambiar(fn)
   RD.plural(n, 'aviso', 'avisos')   → «1 aviso», «2 avisos», «0 avisos»
   RD.titulo(texto)                  → «Ramiro Esteban de la Garza»
   RD.nombreVis(texto)               → el nombre de una persona, en Título
   RD.empresaVis(razon)              → el nombre comercial en Título, sin «S.A. de C.V.»
   Datos ficticios; nada de esto toca la plataforma ni sus cuentas. */
(function (G) {
  'use strict';
  const RD = G.RD = G.RD || {};

  RD.CONTACTO = {
    correo: 'certificaciones@avba.com.mx',
    asunto: 'Demostración AVBA · Quiero verlo en mi planta',
    whatsapp: ''
  };

  const carpeta = () => G.location.origin + G.location.pathname.replace(/[^/]*$/, '');

  function cuerpo(ctx) {
    ctx = ctx || {};
    return [
      'Hola, equipo de AVBA:',
      '',
      'Vimos la demostración' + (ctx.planta ? ' (' + ctx.planta + ')' : '') + ' y queremos platicar de nuestra planta.',
      '',
      'Planta y ciudad: ',
      'Contratistas que trabajan con nosotros (aprox.): ',
      'Casetas o accesos: ',
      'Nombre, puesto y teléfono de contacto: ',
      '',
      'Enviado desde la demostración' + (ctx.sala ? ' · sala ' + ctx.sala : '') + (ctx.origen ? ' · ' + ctx.origen : '') + '.'
    ].join('\n');
  }

  RD.contacto = {
    hay: () => !!(RD.CONTACTO.correo || String(RD.CONTACTO.whatsapp || '').replace(/\D/g, '')),
    mailto(ctx) {
      const c = RD.CONTACTO;
      if (!c.correo) return '';
      return 'mailto:' + c.correo + '?subject=' + encodeURIComponent(c.asunto || '') + '&body=' + encodeURIComponent(cuerpo(ctx));
    },
    whatsapp(ctx) {
      const n = String(RD.CONTACTO.whatsapp || '').replace(/\D/g, '');
      if (!n) return '';
      return 'https://wa.me/' + n + '?text=' + encodeURIComponent('Hola, vimos la demostración de AVBA' + (ctx && ctx.planta ? ' (' + ctx.planta + ')' : '') + ' y queremos platicar de nuestra planta.');
    },
    portada: () => carpeta() + 'index.html',
    async compartir(opts) {
      opts = opts || {};
      const url = opts.url || RD.contacto.portada();
      const datos = {
        title: opts.titulo || 'AVBA · Seguridad y cumplimiento en planta',
        text: opts.texto || 'Vean esta demostración de AVBA: control de accesos, servicio médico, incidencias y revisión documental de contratistas.',
        url: url
      };
      if (G.navigator && G.navigator.share) {
        try { await G.navigator.share(datos); return 'compartido'; } catch (e) { if (e && e.name === 'AbortError') return 'cancelado'; }
      }
      try { await G.navigator.clipboard.writeText(url); return 'copiado'; } catch (e) { /* sigue con el respaldo */ }
      try {
        const t = document.createElement('textarea');
        t.value = url; t.setAttribute('readonly', ''); t.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
        document.body.appendChild(t); t.select();
        const ok = document.execCommand('copy'); t.remove();
        if (ok) return 'copiado';
      } catch (e) { /* nada */ }
      return 'no';
    }
  };

  /* ── Modo presentador ── */
  const CLAVE_P = 'rdemo_presentador';
  const oyentes = [];
  const leerP = () => { try { return G.localStorage.getItem(CLAVE_P) === '1'; } catch (e) { return false; } };
  const aplicarP = () => { const h = document.documentElement; if (h) h.classList.toggle('rd-presentador', leerP()); };
  RD.presentador = {
    activo: leerP,
    poner(si) {
      try { if (si) G.localStorage.setItem(CLAVE_P, '1'); else G.localStorage.removeItem(CLAVE_P); } catch (e) { /* nada */ }
      aplicarP();
      oyentes.forEach(f => { try { f(!!si); } catch (e) { /* nada */ } });
    },
    alCambiar(f) { if (typeof f === 'function') oyentes.push(f); }
  };
  aplicarP();
  G.addEventListener('storage', ev => { if (ev.key === CLAVE_P) { aplicarP(); oyentes.forEach(f => { try { f(leerP()); } catch (e) { /* nada */ } }); } });

  /* ── Textos ── */
  RD.plural = (n, uno, varios) => n + ' ' + (Math.abs(Number(n)) === 1 ? uno : (varios || uno + 's'));

  const MINUS = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'e', 'o', 'u', 'a', 'al', 'el', 'en', 'con', 'por', 'para', 'van', 'von', 'da', 'di', 'do', 'dos']);
  const SIGLAS = new Set(['AVBA', 'CFE', 'GE', 'IMSS', 'SAT', 'SUA', 'REPSE', 'RFC', 'CURP', 'NSS', 'INE', 'DC-3', 'DC3', 'NOM', 'STPS', 'EHS', 'TI', 'RH', 'ICM', 'MTY', 'HVAC', 'ATC', 'CDU', 'QR', 'PDF', 'II', 'III', 'IV', 'VI', 'VII', 'VIII', 'IX', 'XI', 'XII']);
  function palabra(w, i) {
    if (!w) return w;
    const limpia = w.toUpperCase().replace(/[.,;:()]/g, '');
    if (SIGLAS.has(limpia)) return w.toUpperCase();
    const low = w.toLowerCase();
    if (i > 0 && MINUS.has(low)) return low;
    if (w.length <= 4 && !/[AEIOUÁÉÍÓÚÜaeiouáéíóúü]/.test(w) && /[A-ZÑ]{2,}/.test(w)) return w.toUpperCase();
    return low.replace(/(^|[-'’(/.])([a-záéíóúñü])/g, (m, a, b) => a + b.toUpperCase());
  }
  RD.titulo = s => String(s == null ? '' : s).trim().split(/\s+/).filter(Boolean).map(palabra).join(' ');
  RD.nombreVis = s => RD.titulo(s);
  RD.empresaVis = function (razon) {
    const r = String(razon == null ? '' : razon).trim()
      .replace(/(?:,\s*|\s+)S\.?\s*A\.?\s*P\.?\s*I\.?(?:\s*DE\s*C\.?\s*V\.?)?\.?$/i, '')
      .replace(/(?:,\s*|\s+)S\.?\s*A\.?\s*B\.?(?:\s*DE\s*C\.?\s*V\.?)?\.?$/i, '')
      .replace(/(?:,\s*|\s+)S\.?\s*A\.?(?:\s*DE\s*C\.?\s*V\.?)?\.?$/i, '')
      .replace(/(?:,\s*|\s+)S\.?\s*DE\s*R\.?\s*L\.?(?:\s*(?:DE|MI)\s*C\.?\s*V\.?)?\.?$/i, '')
      .replace(/(?:,\s*|\s+)S\.?\s*C\.?(?:\s*DE\s*R\.?\s*L\.?)?\.?$/i, '')
      .replace(/(?:,\s*|\s+)A\.?\s*C\.?$/i, '')
      .trim();
    return RD.titulo(r);
  };
})(window);
