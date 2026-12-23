/* ══════════════════════════════════════════════════════════════
   AVBA · Demo de revisión documental — VALIDACIÓN AUTOMÁTICA

   Lo que se revisa solo, antes de que el documento llegue a una persona:
   · CURP: estructura, entidad, dígito verificador y que sus letras
     correspondan al nombre (reglas de RENAPO: partículas, JOSÉ/MARÍA,
     Ñ → X, palabras inconvenientes).
   · NSS (IMSS): 11 dígitos con su dígito verificador (Luhn) y el año de
     nacimiento que trae dentro.
   · RFC: estructura y dígito verificador (persona física y moral).
   · INE: la zona de lectura mecánica del reverso (MRZ, ICAO 9303 TD1) con
     sus dígitos verificadores, la vigencia y la CURP del frente.
   · Fechas: vigencias, antigüedad de la emisión, periodos del SUA.
   · Nombres: que el documento traiga el nombre registrado (tolerante a
     errores de lectura del OCR).
   · Extracción: del texto que leyó el OCR saca CURP, NSS, RFC, fechas,
     folios, periodos, resultados…, corrigiendo las confusiones típicas
     (O/0, I/1, S/5, B/8).

   V.validar(tipo, campos, ctx) → { veredicto: valido | observado |
   rechazado, checks: [{ n: ok|aviso|error|info, t, f: ocr|regla|oficial }],
   vigencia, resumen }. Sin dependencias: corre igual en el navegador y en
   Node (pruebas).
   ══════════════════════════════════════════════════════════════ */
(function (G) {
  'use strict';
  const RD = G.RD = G.RD || {};
  const V = RD.V = {};

  /* ───────────────────────── Texto ───────────────────────── */
  V.limpia = function (s) {
    return String(s == null ? '' : s).toUpperCase()
      .replace(/Ñ/g, '\u0001').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\u0001/g, 'Ñ')
      .replace(/[^A-ZÑ0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  };
  V.norm = function (s) { return V.limpia(s).replace(/Ñ/g, 'N'); };
  V.lev = function (a, b) {
    a = String(a); b = String(b);
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;
    let prev = new Array(b.length + 1), cur = new Array(b.length + 1);
    for (let j = 0; j <= b.length; j++) prev[j] = j;
    for (let i = 1; i <= a.length; i++) {
      cur[0] = i;
      for (let j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
      const t = prev; prev = cur; cur = t;
    }
    return prev[b.length];
  };
  V.similar = function (a, b) {
    const m = Math.max(String(a).length, String(b).length);
    return m ? 1 - V.lev(a, b) / m : 1;
  };

  /* ───────────────────────── Fechas ───────────────────────── */
  const pad = (n, l) => String(n).padStart(l || 2, '0');
  V.iso = function (d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  V.hoy = function () { return RD.HOY || V.iso(new Date()); };
  V.aFecha = function (iso) { const p = String(iso).split('-'); return new Date(+p[0], +p[1] - 1, +p[2], 12); };
  V.sumaDias = function (iso, n) { const d = V.aFecha(iso); d.setDate(d.getDate() + n); return V.iso(d); };
  V.sumaMeses = function (iso, n) {
    const d = V.aFecha(iso), dia = d.getDate();
    d.setDate(1); d.setMonth(d.getMonth() + n);
    const ult = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(dia, ult));
    return V.iso(d);
  };
  V.dias = function (a, b) { return Math.round((V.aFecha(b) - V.aFecha(a)) / 86400000); };
  V.valida = function (a, m, d) {
    if (!(a >= 1900 && a <= 2100 && m >= 1 && m <= 12 && d >= 1)) return false;
    return d <= new Date(a, m, 0).getDate();
  };
  V.fmt = function (iso) { if (!iso) return ''; const p = String(iso).split('-'); return p[2] + '/' + p[1] + '/' + p[0]; };
  const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const MESES_LARGOS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  V.MESES_LARGOS = MESES_LARGOS;
  V.fmtCorto = function (iso) { if (!iso) return ''; const p = String(iso).split('-'); return (+p[2]) + ' ' + MESES_CORTOS[+p[1] - 1] + ' ' + p[0]; };
  V.mesAnio = function (m, a) { return MESES_LARGOS[m - 1] + ' ' + a; };
  const MESES = {
    ENE: 1, ENERO: 1, FEB: 2, FEBRERO: 2, MAR: 3, MARZO: 3, ABR: 4, ABRIL: 4, MAY: 5, MAYO: 5, JUN: 6, JUNIO: 6,
    JUL: 7, JULIO: 7, AGO: 8, AGOSTO: 8, SEP: 9, SEPT: 9, SEPTIEMBRE: 9, SETIEMBRE: 9, OCT: 10, OCTUBRE: 10,
    NOV: 11, NOVIEMBRE: 11, DIC: 12, DICIEMBRE: 12
  };
  const RE_MES = 'ENERO|FEBRERO|MARZO|ABRIL|MAYO|JUNIO|JULIO|AGOSTO|SEPTIEMBRE|SETIEMBRE|OCTUBRE|NOVIEMBRE|DICIEMBRE|ENE|FEB|MAR|ABR|MAY|JUN|JUL|AGO|SEPT|SEP|OCT|NOV|DIC';
  /* Todas las fechas de un texto (día/mes/año como en México, aaaa-mm-dd o con el mes en letra). */
  V.buscarFechas = function (texto) {
    const t = V.limpiaOcr(texto), out = [];
    const agrega = (a, m, d, i, j) => { if (V.valida(a, m, d)) out.push({ iso: a + '-' + pad(m) + '-' + pad(d), i, j }); };
    let r;
    const re1 = /(\d{1,2})\s?[\/\-.]\s?(\d{1,2})\s?[\/\-.]\s?(\d{4})/g;
    while ((r = re1.exec(t))) agrega(+r[3], +r[2], +r[1], r.index, re1.lastIndex);
    const re2 = /(\d{4})-(\d{2})-(\d{2})/g;
    while ((r = re2.exec(t))) agrega(+r[1], +r[2], +r[3], r.index, re2.lastIndex);
    const re3 = new RegExp('(\\d{1,2})\\s*(?:DE\\s+|[\\/\\-.]\\s*)?(' + RE_MES + ')\\.?\\s*(?:DE\\s+|DEL\\s+|[\\/\\-.]\\s*)?(\\d{4})', 'g');
    while ((r = re3.exec(t))) agrega(+r[3], MESES[r[2]], +r[1], r.index, re3.lastIndex);
    out.sort((x, y) => x.i - y.i);
    return out.filter((f, k) => !out.some((g, q) => q !== k && g.i <= f.i && g.j >= f.j && (g.j - g.i) > (f.j - f.i)));
  };
  /* La primera fecha que sigue a una etiqueta (en su renglón o el siguiente). */
  V.fechaTras = function (texto, reEtiqueta, opc) {
    const t = V.limpiaOcr(texto), fechas = V.buscarFechas(t), o = opc || {};
    const re = new RegExp(reEtiqueta.source, 'g');
    let r;
    while ((r = re.exec(t))) {
      const desde = r.index + r[0].length;
      const cerca = fechas.filter(f => f.i >= desde - 1 && f.i - desde <= (o.alcance || 90));
      if (cerca.length) return (o.ultima ? cerca[cerca.length - 1] : cerca[0]).iso;
    }
    return null;
  };

  /* ───────────────────────── OCR: limpieza y confusiones ───────────────────────── */
  V.limpiaOcr = function (s) {
    return String(s == null ? '' : s).toUpperCase()
      .replace(/Ñ/g, '\u0001').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\u0001/g, 'Ñ')
      .replace(/[«‹≤]/g, '<').replace(/[“”"]/g, '"').replace(/[|]/g, 'I').replace(/\r/g, '');
  };
  const A_DIGITO = { O: '0', Q: '0', D: '0', U: '0', I: '1', L: '1', T: '1', Z: '2', S: '5', B: '8', G: '6' };
  const A_LETRA = { 0: 'O', 1: 'I', 2: 'Z', 5: 'S', 8: 'B', 6: 'G', 4: 'A', 7: 'T' };
  const digito = c => /\d/.test(c) ? c : (A_DIGITO[c] || c);
  const letra = c => /[A-ZÑ]/.test(c) ? c : (A_LETRA[c] || c);
  /* Corrige un candidato posición por posición: 'L' letra, 'D' dígito, 'X' cualquiera. */
  function corrige(s, forma) {
    let o = '';
    for (let i = 0; i < forma.length; i++) o += forma[i] === 'D' ? digito(s[i]) : forma[i] === 'L' ? letra(s[i]) : s[i];
    return o;
  }
  /* Renglones del texto sin espacios: un código partido por el OCR («VIDR850312 HNLLRM07») se vuelve a juntar. */
  function compactos(texto) {
    const t = V.limpiaOcr(texto);
    return t.split('\n').map(l => l.replace(/[^A-ZÑ0-9<]/g, '')).filter(Boolean).concat([t.replace(/[^A-ZÑ0-9<]/g, '')]);
  }

  /* ───────────────────────── CURP ───────────────────────── */
  const DIC_CURP = '0123456789ABCDEFGHIJKLMNÑOPQRSTUVWXYZ';
  V.ENTIDADES = {
    AS: 'Aguascalientes', BC: 'Baja California', BS: 'Baja California Sur', CC: 'Campeche', CL: 'Coahuila', CM: 'Colima',
    CS: 'Chiapas', CH: 'Chihuahua', DF: 'Ciudad de México', DG: 'Durango', GT: 'Guanajuato', GR: 'Guerrero', HG: 'Hidalgo',
    JC: 'Jalisco', MC: 'Estado de México', MN: 'Michoacán', MS: 'Morelos', NT: 'Nayarit', NL: 'Nuevo León', OC: 'Oaxaca',
    PL: 'Puebla', QT: 'Querétaro', QR: 'Quintana Roo', SP: 'San Luis Potosí', SL: 'Sinaloa', SR: 'Sonora', TC: 'Tabasco',
    TS: 'Tamaulipas', TL: 'Tlaxcala', VZ: 'Veracruz', YN: 'Yucatán', ZS: 'Zacatecas', NE: 'Nacido en el extranjero'
  };
  const RE_CURP = new RegExp('^[A-Z][AEIOUX][A-Z]{2}\\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\\d|3[01])[HMX](' +
    Object.keys(V.ENTIDADES).join('|') + ')[B-DF-HJ-NP-TV-Z]{3}[A-Z\\d]\\d$');
  V.curpDigito = function (c17) {
    let s = 0;
    for (let i = 0; i < 17; i++) s += DIC_CURP.indexOf(c17[i]) * (18 - i);
    return String((10 - (s % 10)) % 10);
  };
  V.curpFormato = c => RE_CURP.test(String(c || ''));
  V.curpValida = function (c) {
    c = String(c || '').toUpperCase().trim();
    if (!RE_CURP.test(c)) return { ok: false, formato: false, motivo: 'no tiene el formato de una CURP (18 caracteres)' };
    const anio = +c.slice(4, 6), mes = +c.slice(6, 8), dia = +c.slice(8, 10), siglo = /\d/.test(c[16]) ? 1900 : 2000;
    if (!V.valida(siglo + anio, mes, dia)) return { ok: false, formato: false, motivo: 'la fecha de nacimiento no existe' };
    // La posición 17 dice el siglo (número: 1900; letra: 2000). Nacer en el futuro no se puede (así el OCR no cambia «0» por «O»).
    if ((siglo + anio) + '-' + c.slice(6, 8) + '-' + c.slice(8, 10) > V.hoy()) return { ok: false, formato: false, motivo: 'la fecha de nacimiento sería futura' };
    if (V.curpDigito(c) !== c[17]) return { ok: false, formato: true, motivo: 'el dígito verificador no corresponde' };
    return { ok: true, formato: true };
  };
  V.curpDatos = function (c) {
    c = String(c || '').toUpperCase();
    if (!RE_CURP.test(c)) return null;
    const siglo = /\d/.test(c[16]) ? 1900 : 2000;
    return {
      nacimiento: (siglo + +c.slice(4, 6)) + '-' + c.slice(6, 8) + '-' + c.slice(8, 10),
      sexo: c[10], entidad: c.slice(11, 13), entidadNombre: V.ENTIDADES[c.slice(11, 13)] || ''
    };
  };
  const PARTICULAS = new Set(['DA', 'DAS', 'DE', 'DEL', 'DER', 'DI', 'DIE', 'DD', 'EL', 'LA', 'LOS', 'LAS', 'LE', 'LES', 'MAC', 'MC', 'VAN', 'VON', 'Y']);
  const INCONVENIENTES = new Set(('BACA BAKA BUEI BUEY CACA CACO CAGA CAGO CAKA CAKO COGE COGI COJA COJE COJI COJO COLA CULO FALO FETO GETA GUEI GUEY JETA JOTO ' +
    'KACA KACO KAGA KAGO KAKA KAKO KOGE KOGI KOJA KOJE KOJI KOJO KOLA KULO LILO LOCA LOCO LOKA LOKO MAME MAMO MEAR MEAS MEON MIAR MION MOCO MOKO MULA MULO ' +
    'NACA NACO PEDA PEDO PENE PIPI PITO POPO PUTA PUTO QULO RATA ROBA ROBE ROBO RUIN SENO TETA VACA VAGA VAGO VAKA VUEI VUEY WUEI WUEY').split(' '));
  function palabrasNombre(s) {
    const p = V.limpia(s).replace(/[0-9]/g, '').split(' ').filter(Boolean);
    const q = p.filter(w => !PARTICULAS.has(w));
    return q.length ? q : p;
  }
  const primera = w => (w && w[0] === 'Ñ') ? 'X' : (w ? w[0] : 'X');
  function vocalInterna(w) { for (let i = 1; i < (w || '').length; i++) if ('AEIOU'.includes(w[i])) return w[i]; return 'X'; }
  function consonanteInterna(w) {
    for (let i = 1; i < (w || '').length; i++) { const c = w[i]; if (/[A-ZÑ]/.test(c) && !'AEIOU'.includes(c)) return c === 'Ñ' ? 'X' : c; }
    return 'X';
  }
  /* La CURP que le corresponde a un nombre (homoclave 0/A y su dígito). */
  V.curpEsperada = function (p) {
    const pat = palabrasNombre(p.paterno)[0] || '', mat = palabrasNombre(p.materno)[0] || '';
    let noms = palabrasNombre(p.nombres);
    if (noms.length > 1 && ['MARIA', 'MA', 'M', 'JOSE', 'J'].includes(noms[0])) noms = noms.slice(1);
    const nom = noms[0] || '';
    let ini = primera(pat) + vocalInterna(pat) + (mat ? primera(mat) : 'X') + primera(nom);
    if (INCONVENIENTES.has(ini)) ini = ini[0] + 'X' + ini.slice(2);
    const f = String(p.nacimiento || '').split('-');
    const fecha = (f[0] || '0000').slice(2) + (f[1] || '00') + (f[2] || '00');
    const c16 = ini + fecha + (p.sexo || 'H') + (p.entidad || 'NL') +
      consonanteInterna(pat) + (mat ? consonanteInterna(mat) : 'X') + consonanteInterna(nom);
    const homo = p.homoclave != null ? String(p.homoclave) : (+(f[0] || 0) >= 2000 ? 'A' : '0');
    const c17 = c16 + homo;
    return c17 + V.curpDigito(c17);
  };
  /* ¿Las letras de la CURP corresponden al nombre? (la fecha, el sexo y la entidad salen de la propia CURP) */
  V.curpVsNombre = function (curp, persona) {
    const d = V.curpDatos(curp);
    if (!d) return { ok: false, esperada: '' };
    const esp = V.curpEsperada({ paterno: persona.paterno, materno: persona.materno, nombres: persona.nombres, nacimiento: d.nacimiento, sexo: d.sexo, entidad: d.entidad });
    const ini = curp.slice(0, 4) === esp.slice(0, 4), cons = curp.slice(13, 16) === esp.slice(13, 16);
    return { ok: ini && cons, iniciales: ini, consonantes: cons, esperada: esp.slice(0, 4) + '…' + esp.slice(13, 16) };
  };
  /* Lo que el OCR suele confundir en una posición que puede ser letra o número (la homoclave de la CURP). */
  const PAR_OCR = { O: '0', 0: 'O', Q: '0', D: '0', I: '1', 1: 'I', L: '1', Z: '2', 2: 'Z', S: '5', 5: 'S', B: '8', 8: 'B', G: '6', 6: 'G' };
  function buscarCurp(texto) {
    const forma = 'LLLLDDDDDDLLLLLLXD', validas = [], otras = [];
    const poner = c => {
      if (!RE_CURP.test(c) || validas.includes(c) || otras.includes(c)) return;
      (V.curpValida(c).ok ? validas : otras).push(c);
    };
    // La homoclave (posición 17) es letra o número: si el OCR la confundió, también se prueba la otra; manda el dígito verificador.
    const probar = w => { const c = corrige(w, forma); poner(c); if (PAR_OCR[c[16]]) poner(c.slice(0, 16) + PAR_OCR[c[16]] + c[17]); };
    const lineas = compactos(texto);
    for (const l of lineas) for (let i = 0; i + 18 <= l.length; i++) probar(l.substr(i, 18));
    // Un carácter de más metido por el OCR («…RMO06»): se quita uno a uno; sólo cuenta si el dígito verificador cuadra.
    if (!validas.length) {
      for (const l of lineas) for (let i = 0; i + 19 <= l.length; i++) {
        const w = l.substr(i, 19);
        for (let k = 4; k < 19; k++) {
          const c = corrige(w.slice(0, k) + w.slice(k + 1), forma);
          const alt = PAR_OCR[c[16]] ? c.slice(0, 16) + PAR_OCR[c[16]] + c[17] : null;
          for (const x of [c, alt]) if (x && RE_CURP.test(x) && V.curpValida(x).ok && !validas.includes(x)) validas.push(x);
        }
      }
    }
    return validas.concat(otras);
  }
  /* ¿El texto del OCR trae este código (CURP, RFC, NSS) aunque haya confundido letras con números («O» por «0», «G» por «6»)
     o metido o perdido un carácter? Se usa para comparar con lo REGISTRADO (sabemos qué buscar), nunca para inventar uno. */
  // La «J» también: el OCR la lee «I» (GUAJARDO → «…MCLIRB…» en la CURP), y con otro error en el mismo código ya no se reconocía.
  const FORMA_OCR = { O: '0', Q: '0', D: '0', U: '0', I: '1', J: '1', L: '1', T: '1', Z: '2', S: '5', B: '8', G: '6' };
  const forma = s => s.split('').map(ch => FORMA_OCR[ch] || ch).join('');
  V.codigoEnTexto = function (texto, codigo) {
    const cod = V.limpiaOcr(codigo).replace(/[^A-ZÑ0-9]/g, ''), fc = forma(cod), n = fc.length;
    if (n < 10) return null;
    const lineas = compactos(texto);
    for (const l of lineas) if (l.includes(cod)) return { exacto: true, leido: cod };
    // Primero lo que sólo cambió letras por números; después, con un carácter de más, de menos o distinto.
    for (const l of lineas) { const p = forma(l).indexOf(fc); if (p >= 0) return { exacto: false, leido: l.substr(p, n) }; }
    for (const l of lineas) {
      const fl = forma(l);
      for (const largo of [n, n + 1, n - 1])
        for (let i = 0; i + largo <= fl.length; i++)
          if (V.lev(fl.substr(i, largo), fc) <= 1) return { exacto: false, leido: l.substr(i, largo) };
    }
    // El OCR también repite un carácter («O0» por «0», «IJ» por «J»): sin los repetidos seguidos, a lo más una diferencia más.
    const sinRep = x => x.replace(/(.)\1+/g, '$1'), fcr = sinRep(fc), m = fcr.length;
    for (const l of lineas) {
      const fl = forma(l);
      for (const largo of [n + 1, n + 2, n, n - 1])
        for (let i = 0; i + largo <= fl.length; i++) {
          const w = sinRep(fl.substr(i, largo));
          if (Math.abs(w.length - m) <= 1 && V.lev(w, fcr) <= 1) return { exacto: false, leido: l.substr(i, largo) };
        }
    }
    return null;
  };

  /* ───────────────────────── NSS (IMSS) ───────────────────────── */
  V.nssDigito = function (n10) {
    let s = 0;
    for (let i = 0; i < 10; i++) { let d = +n10[i]; if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; } s += d; }
    return String((10 - (s % 10)) % 10);
  };
  V.nssValido = n => /^\d{11}$/.test(String(n || '')) && V.nssDigito(String(n)) === String(n)[10];
  function buscarNss(texto) {
    const t = V.limpiaOcr(texto), out = [];
    const re = /(?:^|[^\dA-Z])([\dOISB][\dOISB\- ]{9,15}[\dOISB])(?![\dA-Z])/g;
    let r;
    while ((r = re.exec(t))) {
      const s = r[1].replace(/[\- ]/g, '');
      if (s.length !== 11) continue;
      const n = s.split('').map(digito).join('');
      if (/^\d{11}$/.test(n) && V.nssValido(n) && !out.includes(n)) out.push(n);
    }
    return out;
  }

  /* ───────────────────────── RFC (SAT) ───────────────────────── */
  const DIC_RFC = '0123456789ABCDEFGHIJKLMN&OPQRSTUVWXYZ Ñ';
  V.rfcDigito = function (sinDigito) {
    const len = sinDigito.length, idx = len + 1;
    let s = len === 12 ? 0 : 481;
    for (let i = 0; i < len; i++) s += DIC_RFC.indexOf(sinDigito[i]) * (idx - i);
    const d = 11 - (s % 11);
    return d === 11 ? '0' : d === 10 ? 'A' : String(d);
  };
  const RE_RFC = /^([A-ZÑ&]{3,4})(\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01]))([A-Z\d]{2})([A\d])$/;
  V.rfcValido = function (rfc) {
    const r = String(rfc || '').toUpperCase().trim().match(RE_RFC);
    if (!r) return { ok: false, formato: false, motivo: 'no tiene el formato de un RFC' };
    if (V.rfcDigito(r[1] + r[2] + r[3]) !== r[4]) return { ok: false, formato: true, motivo: 'el dígito verificador no corresponde' };
    return { ok: true, formato: true, moral: r[1].length === 3 };
  };
  V.rfcCompleta = function (sinDigito) { return sinDigito + V.rfcDigito(sinDigito); };
  function buscarRfc(texto) {
    const out = [];
    for (const l of compactos(texto)) {
      for (const len of [13, 12]) {
        const forma = len === 13 ? 'LLLLDDDDDDXXX' : 'LLLDDDDDDXXX';
        for (let i = 0; i + len <= l.length; i++) {
          const c = corrige(l.substr(i, len), forma);
          if (RE_RFC.test(c) && V.rfcValido(c).ok && !out.includes(c)) out.push(c);
        }
      }
    }
    return out;
  }

  /* ───────────────────────── INE: zona de lectura (MRZ, ICAO 9303 TD1) ───────────────────────── */
  const valMrz = c => c === '<' ? 0 : /\d/.test(c) ? +c : (c.charCodeAt(0) - 55);
  V.mrzDigito = function (s) { const w = [7, 3, 1]; let t = 0; for (let i = 0; i < s.length; i++) t += valMrz(s[i]) * w[i % 3]; return String(t % 10); };
  const relleno = (s, n) => (s + '<'.repeat(n)).slice(0, n);
  V.mrzArmar = function (o) {
    const doc = relleno(o.documento, 9);
    const l1 = 'IDMEX' + doc + V.mrzDigito(doc) + relleno(o.opcional || '', 15);
    const cuerpo = o.nacimiento + V.mrzDigito(o.nacimiento) + (o.sexo || '<') + o.expira + V.mrzDigito(o.expira) + 'MEX' + relleno(o.opcional2 || '', 11);
    const comp = V.mrzDigito(l1.slice(5, 30) + cuerpo.slice(0, 7) + cuerpo.slice(8, 15) + cuerpo.slice(18, 29));
    const l2 = cuerpo + comp;
    const nom = V.limpia(o.apellidos).replace(/Ñ/g, 'N').split(' ').join('<') + '<<' + V.limpia(o.nombres).replace(/Ñ/g, 'N').split(' ').join('<');
    return [l1, l2, relleno(nom, 30)];
  };
  V.mrzLeer = function (texto) {
    const lineas = V.limpiaOcr(texto).split('\n').map(l => l.replace(/\s+/g, '').replace(/[^A-Z0-9<]/g, ''));
    for (let i = 0; i + 2 < lineas.length + 1; i++) {
      const l1 = lineas[i] || '';
      const p = l1.search(/[I1][DO0][MN]EX/);
      if (p < 0) continue;
      let a = ('ID' + l1.slice(p + 2)).replace(/^ID[MN]EX/, 'IDMEX');
      let b = (lineas[i + 1] || ''), c = (lineas[i + 2] || '');
      if (a.length < 28 || b.length < 28) continue;
      a = relleno(a, 30); b = relleno(b, 30); c = relleno(c, 30);
      const docNum = corrige(a.slice(5, 14), 'DDDDDDDDD'), docDv = digito(a[14]);
      b = corrige(b.slice(0, 15), 'DDDDDDDXDDDDDDD') + b.slice(15);
      const nac = b.slice(0, 6), nacDv = b[6], sexo = b[7], exp = b.slice(8, 14), expDv = b[14];
      const comp = V.mrzDigito(a.slice(5, 30).replace(a.slice(5, 14), docNum) + b.slice(0, 7) + b.slice(8, 15) + b.slice(18, 29));
      const partes = c.replace(/<+$/, '').split('<<');
      const r = {
        lineas: [a, b, c], documento: docNum,
        docOk: V.mrzDigito(docNum) === docDv, nacOk: V.mrzDigito(nac) === nacDv, expOk: V.mrzDigito(exp) === expDv,
        compOk: comp === b[29], nacimiento: nac, sexo, expira: exp,
        apellidos: (partes[0] || '').replace(/</g, ' ').trim(), nombres: (partes[1] || '').replace(/</g, ' ').trim()
      };
      r.ok = r.docOk && r.nacOk && r.expOk && r.compOk;
      return r;
    }
    return null;
  };
  V.yymmdd = function (s, futuro) {
    if (!/^\d{6}$/.test(s || '')) return null;
    let a = 2000 + +s.slice(0, 2);
    const hoy = +V.hoy().slice(0, 4);
    if (futuro ? a > hoy + 30 : a > hoy) a -= 100;
    const iso = a + '-' + s.slice(2, 4) + '-' + s.slice(4, 6);
    return V.valida(a, +s.slice(2, 4), +s.slice(4, 6)) ? iso : null;
  };

  /* ───────────────────────── Nombres ───────────────────────── */
  V.nombreCompleto = p => [p.nombres, p.paterno, p.materno].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
  /* ¿El texto trae el nombre de la persona? Cada palabra del nombre se busca entre las del texto (tolerante al OCR). */
  V.nombreEnTexto = function (persona, texto) {
    const nombre = V.norm(V.nombreCompleto(persona)).split(' ').filter(w => w.length > 1 && !PARTICULAS.has(w));
    const tokens = V.norm(V.limpiaOcr(texto).replace(/</g, ' ')).split(' ').filter(w => w.length > 1);
    const set = new Set(tokens), faltan = [];
    let encontrados = 0;
    for (const w of nombre) {
      if (set.has(w)) { encontrados++; continue; }
      const umbral = w.length <= 4 ? 0.74 : 0.8;
      if (tokens.some(t => Math.abs(t.length - w.length) <= 2 && V.similar(t, w) >= umbral)) encontrados++;
      else faltan.push(w);
    }
    return { total: nombre.length, encontrados, faltan, ok: nombre.length > 0 && !faltan.length };
  };
  /* Compara dos nombres escritos (p. ej. el de la MRZ y el registrado). */
  V.mismoNombre = function (a, b) {
    const x = V.norm(a).split(' ').filter(Boolean), y = V.norm(b).split(' ').filter(Boolean);
    if (!x.length || !y.length) return 0;
    let n = 0;
    for (const w of x) if (y.some(t => V.similar(t, w) >= 0.8 || (w.length >= 4 && t.startsWith(w)) || (t.length >= 4 && w.startsWith(t)))) n++;
    return n / x.length;
  };

  /* ───────────────────────── Extracción de campos del texto del OCR ───────────────────────── */
  V.extraer = function (texto) {
    const t = V.limpiaOcr(texto || '');
    const letras = (t.match(/[A-ZÑ]/g) || []).length;
    const c = { texto: String(texto || '').slice(0, 6000), letras };
    const curps = buscarCurp(t); if (curps.length) { c.curp = curps[0]; c.curps = curps; }
    const nss = buscarNss(t); if (nss.length) { c.nss = nss[0]; c.nssLista = nss; }
    const rfcs = buscarRfc(t); if (rfcs.length) { c.rfc = rfcs[0]; c.rfcs = rfcs; }
    let r;
    for (const l of compactos(t)) {
      const m = l.match(/[A-Z]{6}\d{8}[HM]\d{3}/);
      if (m) { c.claveElector = m[0]; break; }
    }
    if ((r = t.match(/REGISTRO\s+PATRONAL[^A-Z0-9\n]{0,12}([A-Z][\d\- ]{10,14})/))) {
      const rp = r[1].replace(/[\- ]/g, '');
      if (/^[A-Z]\d{10}$/.test(rp)) c.registroPatronal = rp;
    }
    if ((r = t.match(/VIGENCIA\s*:?\s*(\d{4})\s*[-–—A]\s*(\d{4})/))) c.vigenciaAnios = [+r[1], +r[2]];
    c.fechas = V.buscarFechas(t).map(f => f.iso);
    c.fExpedicion = V.fechaTras(t, /EXPEDICI[OÓ]N|EXPEDID[OA]|FECHA DE EMISI[OÓ]N|EMITID[OA]|LUGAR Y FECHA DE EMISI[OÓ]N|FECHA DEL EXAMEN/);
    c.fVigencia = V.fechaTras(t, /V[AÁ]LID[OA] HASTA|VIGENTE HASTA|VENCE|VENCIMIENTO|FECHA DE VIGENCIA|VIGENCIA HASTA/);
    c.fNacimiento = V.fechaTras(t, /NACIMIENTO/);
    c.fPago = V.fechaTras(t, /FECHA DE PAGO|PAGAD[OA] EL/);
    c.fAlta = V.fechaTras(t, /FECHA DE ALTA/);
    c.fRegistro = V.fechaTras(t, /FECHA DE REGISTRO/);
    if ((r = t.match(new RegExp('DEL?\\s+(\\d{1,2}\\s?[\\/\\-.]\\s?\\d{1,2}\\s?[\\/\\-.]\\s?\\d{4}|\\d{1,2}\\s+DE\\s+(?:' + RE_MES + ')\\s+DE\\s+\\d{4})\\s+AL\\s+(\\d{1,2}\\s?[\\/\\-.]\\s?\\d{1,2}\\s?[\\/\\-.]\\s?\\d{4}|\\d{1,2}\\s+DE\\s+(?:' + RE_MES + ')\\s+DE\\s+\\d{4})')))) {
      const a = V.buscarFechas(r[1])[0], b = V.buscarFechas(r[2])[0];
      if (a && b) c.rango = { de: a.iso, a: b.iso };
    }
    const mrz = V.mrzLeer(t); if (mrz) c.mrz = mrz;
    if ((r = t.match(new RegExp('PERIODO[^\\n]{0,30}?(' + RE_MES + ')\\.?\\s*(?:DE\\s+|DEL\\s+|[\\/\\-]\\s*)?(\\d{4})')))) c.periodo = { mes: MESES[r[1]], anio: +r[2] };
    else if ((r = t.match(/PERIODO[^\n]{0,30}?\b(\d{1,2})\s*[\/\-]\s*(\d{4})\b/))) c.periodo = { mes: +r[1], anio: +r[2] };
    if ((r = t.match(/SENTIDO[^A-Z\n]{0,6}(POSITIV[OA]|NEGATIV[OA])/)) || (r = t.match(/\b(POSITIV[OA]|NEGATIV[OA])\b/))) c.sentido = r[1].startsWith('POS') ? 'POSITIVO' : 'NEGATIVO';
    if (/\bNO\s+APTO\b/.test(t)) c.resultado = 'NO APTO'; else if (/\bAPTO\b/.test(t)) c.resultado = 'APTO';
    if ((r = t.match(/AR\s?(\d{3,6})\s?\/\s?(\d{4})/))) c.folioRepse = 'AR' + r[1] + '/' + r[2];
    if ((r = t.match(/NOMBRE DEL CURSO\s*:?\s*([^\n]+)/))) c.curso = r[1].trim();
    if ((r = t.match(/TIPO\s*:?\s*([A-E])\b/))) c.tipoLicencia = r[1];
    if ((r = t.match(/SUMA ASEGURADA[^$\d\n]{0,20}\$?\s?([\d,]{5,})(?:\.\d\d)?/))) c.suma = +r[1].replace(/,/g, '');
    if ((r = t.match(/ESTATUS[^\n]{0,30}?(ACTIVO|SUSPENDIDO|CANCELADO|BAJA)/))) c.estatus = r[1];
    if ((r = t.match(/(?:ACTIVIDADES|SERVICIOS) REGISTRAD[OA]S\s*:?\s*([^\n]+)/))) c.servicios = r[1].trim();
    if ((r = t.match(/C[EÉ]DULA[^\d\n]{0,30}(\d{7,8})/))) c.cedula = r[1];
    if ((r = t.match(/REGISTRO\s+STPS\s*:?\s*([A-Z0-9\-]{8,25})/))) c.stps = r[1];
    if ((r = t.match(/LICENCIA\s+(?:NO\.?|N[UÚ]MERO)\s*:?\s*([A-Z0-9\-]{6,16})/))) c.noLicencia = r[1];
    c.legible = letras >= 40;
    return c;
  };

  /* ───────────────────────── Reglas de cada documento ───────────────────────── */
  V.POLITICA = { avisoDias: 15, opinionDias: 30, csfDias: 90, imssDias: 30, medicoMeses: 12, induccionMeses: 6, dc3Meses: 12, repseAnios: 3, polizaMin: 1000000, ineAvisoDias: 60 };
  const T = {
    INE: { nombre: 'la credencial para votar (INE)', re: /CREDENCIAL PARA VOTAR|INSTITUTO NACIONAL ELECTORAL|IDMEX|CLAVE DE ELECTOR/ },
    CURP: { nombre: 'la constancia de la CURP', re: /CLAVE UNICA DE REGISTRO DE POBLACION|REGISTRO DE POBLACION \(CURP\)|CONSTANCIA DE LA CURP|RENAPO/ },
    IMSS: { nombre: 'una constancia del IMSS', re: /SEGURO SOCIAL|IMSS|VIGENCIA DE DERECHOS|AFILIACI[OÓ]N/ },
    MEDICO: { nombre: 'un certificado médico', re: /CERTIFICADO M[EÉ]DICO|APTITUD|EXAMEN M[EÉ]DICO/ },
    INDUCCION: { nombre: 'la constancia de inducción', re: /INDUCCI[OÓ]N/ },
    DC3: { nombre: 'un formato DC-3', re: /DC-?3|HABILIDADES LABORALES|COMPETENCIAS O DE HABILIDADES/ },
    LICENCIA: { nombre: 'una licencia de conducir', re: /LICENCIA (DE|PARA) CONDUCIR|LICENCIA DE CHOFER|LICENCIA FEDERAL/ },
    CSF: { nombre: 'la constancia de situación fiscal', re: /SITUACI[OÓ]N FISCAL|C[EÉ]DULA DE IDENTIFICACI[OÓ]N FISCAL/ },
    OPINION_SAT: { nombre: 'la opinión de cumplimiento del SAT', re: /OPINI[OÓ]N DEL? CUMPLIMIENTO DE OBLIGACIONES FISCALES|32-D/ },
    OPINION_IMSS: { nombre: 'la opinión de cumplimiento del IMSS', re: /OPINI[OÓ]N DE CUMPLIMIENTO[^\n]*SEGURIDAD SOCIAL|MATERIA DE SEGURIDAD SOCIAL/ },
    REPSE: { nombre: 'el registro REPSE', re: /REPSE|SERVICIOS ESPECIALIZADOS U OBRAS ESPECIALIZADAS|PADR[OÓ]N P[UÚ]BLICO DE CONTRATISTAS/ },
    SUA: { nombre: 'el pago del SUA', re: /SUA|AUTODETERMINACI[OÓ]N|LIQUIDACI[OÓ]N DE CUOTAS|C[EÉ]DULA DE DETERMINACI[OÓ]N/ },
    POLIZA_RC: { nombre: 'la póliza de responsabilidad civil', re: /RESPONSABILIDAD CIVIL|P[OÓ]LIZA/ },
    CONTRATO: { nombre: 'el contrato de servicios', re: /CONTRATO|ORDEN DE COMPRA/ }
  };
  V.BASE = function (tipo) { return /^DC3_/.test(tipo) ? 'DC3' : tipo; };
  const CURSOS = {
    DC3_ALTURA: { re: /ALTURA/, nombre: 'Trabajos en altura (NOM-009-STPS)', curso: 'TRABAJOS EN ALTURA (NOM-009-STPS-2011)' },
    DC3_CONFINADOS: { re: /CONFINAD/, nombre: 'Espacios confinados (NOM-033-STPS)', curso: 'ESPACIOS CONFINADOS (NOM-033-STPS-2015)' },
    DC3_ELECTRICO: { re: /EL[EÉ]CTRIC/, nombre: 'Trabajos eléctricos (NOM-029-STPS)', curso: 'TRABAJOS ELÉCTRICOS (NOM-029-STPS-2011)' },
    DC3_SOLDADURA: { re: /SOLDADURA|CORTE/, nombre: 'Soldadura y corte (NOM-027-STPS)', curso: 'SOLDADURA Y CORTE (NOM-027-STPS-2008)' },
    DC3_MONTACARGAS: { re: /MONTACARGA|MAQUINARIA|EQUIPO DE CARGA/, nombre: 'Operación de montacargas (NOM-006-STPS)', curso: 'OPERACIÓN DE MONTACARGAS (NOM-006-STPS-2014)' }
  };
  V.CURSOS = CURSOS;

  /* Vigencia contra hoy: error si venció, aviso si vence pronto. */
  function vigente(add, que, fin, ctx, avisoDias) {
    const d = V.dias(ctx.hoy, fin);
    if (d < 0) { add('error', que + ' venció el ' + V.fmt(fin) + ' (hace ' + (-d) + (d === -1 ? ' día)' : ' días)')); return false; }
    if (d <= (avisoDias != null ? avisoDias : ctx.pol.avisoDias)) { add('aviso', que + ' vence el ' + V.fmt(fin) + ' (en ' + d + (d === 1 ? ' día)' : ' días)')); return true; }
    add('ok', que + ' está vigente hasta el ' + V.fmt(fin));
    return true;
  }
  function nombre(add, c, ctx, que) {
    const n = V.nombreEnTexto(ctx.persona, c.texto);
    if (n.ok) add('ok', 'El nombre coincide con el registrado (' + V.nombreCompleto(ctx.persona) + ')', 'ocr');
    else if (n.encontrados >= Math.max(2, Math.ceil(n.total * 0.6))) add('aviso', 'El nombre coincide sólo en parte: no se leyó «' + n.faltan.join(' ') + '»', 'ocr');
    else add('error', (que || 'El documento') + ' no trae el nombre de ' + V.nombreCompleto(ctx.persona) + ': puede ser de otra persona', 'ocr');
    return n.ok;
  }
  function curpIgual(add, c, ctx, obligatoria) {
    const reg = ctx.persona.curp;
    if (c.curps && c.curps.includes(reg)) { add('ok', 'La CURP coincide con la registrada (' + reg + ')', 'ocr'); return; }
    // El OCR confundió algún carácter, pero lo leído es la CURP registrada: se corrige y se dice.
    const f = reg ? V.codigoEnTexto(c.texto, reg) : null;
    if (f) { add('ok', 'La CURP coincide con la registrada (' + reg + ')' + (f.exacto ? '' : ' · el OCR leyó «' + f.leido + '» y se corrigió'), 'ocr'); c.curp = reg; c.curps = [reg].concat(c.curps || []); return; }
    if (!c.curp) { if (obligatoria) add('aviso', 'No se pudo leer la CURP en el documento', 'ocr'); return; }
    add('error', 'La CURP del documento (' + c.curp + ') no es la registrada (' + reg + ')', 'ocr');
  }
  function rfcIgual(add, c, ctx) {
    const rfc = ctx.empresa.rfc;
    if (c.rfcs && c.rfcs.includes(rfc)) { add('ok', 'El RFC coincide con el de la empresa (' + rfc + ') y su dígito verificador es correcto', 'ocr'); return true; }
    const f = rfc ? V.codigoEnTexto(c.texto, rfc) : null;
    if (f) {
      c.rfc = rfc; c.rfcs = [rfc].concat(c.rfcs || []);
      add('ok', 'El RFC coincide con el de la empresa (' + rfc + ')' + (f.exacto ? '' : ' · el OCR leyó «' + f.leido + '» y se corrigió'), 'ocr');
      return true;
    }
    if (c.rfc) { add('error', 'El RFC del documento (' + c.rfc + ') no es el de la empresa (' + rfc + ')', 'ocr'); return false; }
    add('error', 'No se encontró el RFC de la empresa (' + rfc + ') en el documento', 'ocr');
    return false;
  }
  function emitidoHace(add, c, ctx, dias, que, error) {
    const f = c.fExpedicion || c.fechas[0];
    if (!f) { add('aviso', 'No se pudo leer la fecha de emisión', 'ocr'); return null; }
    const d = V.dias(f, ctx.hoy);
    if (d < 0) { add('error', 'La fecha de emisión (' + V.fmt(f) + ') es posterior a hoy'); return null; }
    if (d > dias) { add(error ? 'error' : 'aviso', que + ' se emitió hace ' + d + ' días (' + V.fmt(f) + '): se pide de ' + dias + ' días o menos'); return V.sumaDias(f, dias); }
    add('ok', 'Emitida el ' + V.fmt(f) + ' (hace ' + d + (d === 1 ? ' día' : ' días') + '; vale ' + dias + ' días)');
    return V.sumaDias(f, dias);
  }
  /* Consulta a fuentes oficiales: SIMULADA en la demo (en producción, por API con un proveedor autorizado). */
  function oficial(add, texto, ok) { add(ok === false ? 'error' : 'info', texto, 'oficial'); }
  function periodoEsperado(hoy) {
    // El SUA de un mes se paga a más tardar el día 17 del siguiente: hasta ese día se acepta el del mes anterior.
    const d = V.aFecha(hoy);
    let m = d.getMonth() + 1 - 1, a = d.getFullYear();
    if (d.getDate() <= 17) m -= 1;
    while (m < 1) { m += 12; a -= 1; }
    return { mes: m, anio: a };
  }
  V.periodoEsperado = periodoEsperado;

  const REGLAS = {
    INE(c, ctx, add) {
      nombre(add, c, ctx, 'La credencial');
      curpIgual(add, c, ctx, true);
      let fin = null;
      if (c.vigenciaAnios) fin = c.vigenciaAnios[1] + '-12-31';
      else if (c.mrz && c.mrz.expOk) fin = V.yymmdd(c.mrz.expira, true);
      if (fin) vigente(add, 'La credencial', fin, ctx, ctx.pol.ineAvisoDias);
      else add('aviso', 'No se pudo leer la vigencia de la credencial', 'ocr');
      if (c.mrz) {
        if (c.mrz.ok) {
          add('ok', 'Zona de lectura del reverso (MRZ): los 4 dígitos verificadores son correctos', 'ocr');
          const nac = V.yymmdd(c.mrz.nacimiento), d = V.curpDatos(ctx.persona.curp);
          if (d && nac) {
            if (nac === d.nacimiento) add('ok', 'La fecha de nacimiento del reverso (' + V.fmt(nac) + ') coincide con la CURP');
            else add('error', 'La fecha de nacimiento del reverso (' + V.fmt(nac) + ') no coincide con la de la CURP (' + V.fmt(d.nacimiento) + ')');
          }
          if (c.mrz.apellidos && V.mismoNombre(c.mrz.apellidos, ctx.persona.paterno + ' ' + (ctx.persona.materno || '')) < 0.5)
            add('error', 'El nombre del reverso (' + c.mrz.apellidos + ') no corresponde a la persona');
        } else add('aviso', 'La zona de lectura del reverso no se pudo confirmar (dígitos verificadores): revisar a mano', 'ocr');
      } else add('info', 'No se leyó el reverso de la credencial (zona de lectura MRZ)', 'ocr');
      const d = V.curpDatos(ctx.persona.curp);
      if (d) {
        const edad = Math.floor(V.dias(d.nacimiento, ctx.hoy) / 365.25);
        if (edad < 18) add('error', 'La persona es menor de edad (' + edad + ' años)');
      }
      if (fin && V.dias(ctx.hoy, fin) < 0) oficial(add, 'Lista nominal del INE: la credencial ya no está vigente (consulta simulada)', false);
      else oficial(add, 'Lista nominal del INE: credencial vigente (consulta simulada)', fin ? true : null);
      return fin;
    },
    CURP(c, ctx, add) {
      const reg = ctx.persona.curp;
      if (reg && !(c.curps || []).includes(reg)) {
        const f = V.codigoEnTexto(c.texto, reg);
        if (f) { c.curp = reg; c.curps = [reg].concat(c.curps || []); if (!f.exacto) add('info', 'El OCR leyó «' + f.leido + '»: se corrigió a la CURP registrada', 'ocr'); }
      }
      if (!c.curp) { add('error', 'No se encontró una CURP válida en el documento', 'ocr'); return null; }
      const v = V.curpValida(c.curp);
      if (!v.ok) add('error', 'La CURP ' + c.curp + ' no es válida: ' + v.motivo);
      else add('ok', 'CURP ' + c.curp + ': estructura, entidad y dígito verificador correctos');
      curpIgual(add, c, ctx, true);
      const vs = V.curpVsNombre(ctx.persona.curp, ctx.persona);
      if (vs.ok) add('ok', 'Las letras de la CURP corresponden al nombre registrado (reglas de RENAPO)');
      else add('aviso', 'Las letras de la CURP no corresponden al nombre registrado (se esperaba ' + vs.esperada + '): revisar a mano');
      nombre(add, c, ctx, 'La constancia');
      const d = V.curpDatos(ctx.persona.curp);
      if (d) add('info', 'Nacimiento ' + V.fmt(d.nacimiento) + ' · ' + (d.sexo === 'H' ? 'Hombre' : d.sexo === 'M' ? 'Mujer' : 'No binario') + ' · ' + d.entidadNombre);
      oficial(add, v.ok ? 'RENAPO: la CURP existe y está vigente (consulta simulada)' : 'RENAPO: la CURP no existe (consulta simulada)', v.ok);
      return null;
    },
    IMSS(c, ctx, add) {
      nombre(add, c, ctx, 'La constancia');
      const nssReg = ctx.persona.nss;
      if (nssReg && !(c.nssLista || []).includes(nssReg)) {
        const f = V.codigoEnTexto(c.texto, nssReg);
        if (f) { c.nss = nssReg; c.nssLista = [nssReg].concat(c.nssLista || []); if (!f.exacto) add('info', 'El OCR leyó el NSS como «' + f.leido + '»: se corrigió al registrado', 'ocr'); }
      }
      if (!c.nss) add('error', 'No se encontró un número de seguridad social (NSS) válido en el documento', 'ocr');
      else if (c.nssLista.includes(ctx.persona.nss)) {
        add('ok', 'NSS ' + ctx.persona.nss + ': dígito verificador correcto y coincide con el registrado', 'ocr');
        const d = V.curpDatos(ctx.persona.curp);
        if (d && ctx.persona.nss.slice(4, 6) !== d.nacimiento.slice(2, 4)) add('aviso', 'El año de nacimiento que trae el NSS (' + ctx.persona.nss.slice(4, 6) + ') no coincide con la CURP (' + d.nacimiento.slice(2, 4) + ')');
      } else add('error', 'El NSS del documento (' + c.nss + ') no es el registrado (' + ctx.persona.nss + ')', 'ocr');
      curpIgual(add, c, ctx, false);
      if (ctx.empresa.registroPatronal) {
        if (c.registroPatronal === ctx.empresa.registroPatronal) add('ok', 'El patrón es la empresa (registro patronal ' + c.registroPatronal + ')', 'ocr');
        else if (c.registroPatronal) add('aviso', 'El registro patronal (' + c.registroPatronal + ') no es el de ' + ctx.empresa.razon + ' (' + ctx.empresa.registroPatronal + ')', 'ocr');
        else add('aviso', 'No se pudo leer el registro patronal', 'ocr');
      }
      const fin = emitidoHace(add, c, ctx, ctx.pol.imssDias, 'La constancia', true);
      if (ctx.sua) {
        if (ctx.sua.nssLista.includes(ctx.persona.nss)) add('ok', 'Aparece en el pago del SUA de ' + V.mesAnio(ctx.sua.periodo.mes, ctx.sua.periodo.anio) + ' de la empresa');
        else add('aviso', 'No aparece en el pago del SUA de ' + V.mesAnio(ctx.sua.periodo.mes, ctx.sua.periodo.anio) + ' de la empresa');
      } else add('info', 'Todavía no hay un pago del SUA de la empresa para cruzar su NSS');
      if (c.nss && c.nssLista.includes(ctx.persona.nss)) oficial(add, 'IMSS: vigencia de derechos confirmada (consulta simulada)', true);
      return fin;
    },
    MEDICO(c, ctx, add) {
      nombre(add, c, ctx, 'El certificado');
      if (c.resultado === 'NO APTO') add('error', 'El resultado del examen es NO APTO');
      else if (c.resultado === 'APTO') add('ok', 'Resultado: APTO', 'ocr');
      else add('aviso', 'No se pudo leer el resultado del examen (APTO / NO APTO)', 'ocr');
      if (c.cedula) add('ok', 'Firma un médico con cédula profesional ' + c.cedula, 'ocr');
      else add('aviso', 'No se encontró la cédula profesional del médico', 'ocr');
      const f = c.fExpedicion || c.fechas[0];
      if (!f) { add('error', 'No se pudo leer la fecha del examen', 'ocr'); return null; }
      if (V.dias(f, ctx.hoy) < 0) { add('error', 'La fecha del examen (' + V.fmt(f) + ') es posterior a hoy'); return null; }
      const fin = V.sumaMeses(f, ctx.pol.medicoMeses);
      vigente(add, 'El examen médico del ' + V.fmt(f), fin, ctx);
      return fin;
    },
    INDUCCION(c, ctx, add) {
      nombre(add, c, ctx, 'La constancia');
      const f = c.fExpedicion || c.fechas[0];
      if (!f) { add('error', 'No se pudo leer la fecha de la inducción', 'ocr'); return null; }
      const fin = V.sumaMeses(f, ctx.pol.induccionMeses);
      vigente(add, 'La inducción del ' + V.fmt(f), fin, ctx);
      return fin;
    },
    DC3(c, ctx, add, tipo) {
      nombre(add, c, ctx, 'La constancia DC-3');
      curpIgual(add, c, ctx, true);
      const k = CURSOS[tipo];
      const curso = (c.curso || '') + ' ' + V.limpiaOcr(c.texto);
      if (k && k.re.test(c.curso || '')) add('ok', 'El curso corresponde: ' + (c.curso || k.nombre), 'ocr');
      else if (k && k.re.test(curso)) add('aviso', 'El documento menciona el curso de ' + k.nombre + ', pero no se leyó como «Nombre del curso»', 'ocr');
      else add('error', 'El curso no corresponde: se pide ' + (k ? k.nombre : 'el curso de la actividad'), 'ocr');
      if (c.stps) add('ok', 'Agente capacitador con registro STPS ' + c.stps, 'ocr');
      else add('aviso', 'No se encontró el registro STPS del agente capacitador', 'ocr');
      const f = (c.rango && c.rango.a) || c.fechas[c.fechas.length - 1];
      if (!f) { add('error', 'No se pudo leer la fecha del curso', 'ocr'); return null; }
      const fin = V.sumaMeses(f, ctx.pol.dc3Meses);
      vigente(add, 'La constancia del ' + V.fmt(f) + ' (vale ' + ctx.pol.dc3Meses + ' meses)', fin, ctx);
      return fin;
    },
    LICENCIA(c, ctx, add) {
      nombre(add, c, ctx, 'La licencia');
      if (c.tipoLicencia) add('ok', 'Licencia tipo ' + c.tipoLicencia, 'ocr');
      else add('aviso', 'No se pudo leer el tipo de licencia', 'ocr');
      const fin = c.fVigencia || (c.rango && c.rango.a);
      if (!fin) { add('error', 'No se pudo leer la vigencia de la licencia', 'ocr'); return null; }
      vigente(add, 'La licencia', fin, ctx);
      if (V.dias(ctx.hoy, fin) >= 0) oficial(add, 'Registro estatal de licencias: licencia vigente (consulta simulada)', true);
      return fin;
    },
    CSF(c, ctx, add) {
      const ok = rfcIgual(add, c, ctx);
      if (V.mismoNombre(ctx.empresa.razonCorta || ctx.empresa.razon, c.texto) >= 0.7) add('ok', 'La razón social coincide (' + ctx.empresa.razon + ')', 'ocr');
      else add('aviso', 'No se leyó la razón social completa de ' + ctx.empresa.razon, 'ocr');
      if (c.estatus && c.estatus !== 'ACTIVO') add('error', 'Estatus en el padrón del SAT: ' + c.estatus);
      else if (c.estatus) add('ok', 'Estatus en el padrón: ACTIVO', 'ocr');
      const fin = emitidoHace(add, c, ctx, ctx.pol.csfDias, 'La constancia', false);
      oficial(add, ctx.empresa.lista69b ? 'SAT: el RFC aparece en la lista del artículo 69-B (operaciones inexistentes) (consulta simulada)' : 'SAT: RFC activo y fuera de la lista del artículo 69-B (consulta simulada)', ctx.empresa.lista69b ? false : (ok || null));
      return fin;
    },
    OPINION_SAT(c, ctx, add) { return opinion(c, ctx, add, 'SAT'); },
    OPINION_IMSS(c, ctx, add) { return opinion(c, ctx, add, 'IMSS'); },
    REPSE(c, ctx, add) {
      rfcIgual(add, c, ctx);
      if (c.folioRepse) add('ok', 'Folio de registro ' + c.folioRepse, 'ocr');
      else add('aviso', 'No se pudo leer el folio de registro', 'ocr');
      const f = c.fRegistro || c.fExpedicion || c.fechas[0];
      let fin = c.fVigencia || null;
      if (!fin && f) fin = V.sumaMeses(f, ctx.pol.repseAnios * 12);
      if (fin) vigente(add, 'El registro REPSE', fin, ctx);
      else add('aviso', 'No se pudo leer la fecha del registro', 'ocr');
      const serv = V.norm(c.servicios || ''), contratado = V.norm(ctx.empresa.servicio || '').split(' ').filter(w => w.length > 5);
      if (contratado.length && contratado.some(w => serv.includes(w.slice(0, 6)))) add('ok', 'Los servicios registrados incluyen el contratado (' + ctx.empresa.servicio + ')', 'ocr');
      else add('aviso', 'Los servicios registrados no mencionan el servicio contratado (' + (ctx.empresa.servicio || '—') + '): revisar a mano', 'ocr');
      if (fin && V.dias(ctx.hoy, fin) >= 0) oficial(add, 'STPS (padrón REPSE): registro vigente (consulta simulada)', true);
      return fin;
    },
    SUA(c, ctx, add) {
      if (ctx.empresa.registroPatronal) {
        if (c.registroPatronal === ctx.empresa.registroPatronal) add('ok', 'Registro patronal ' + c.registroPatronal + ' de la empresa', 'ocr');
        else add('error', 'El registro patronal del pago (' + (c.registroPatronal || 'no se leyó') + ') no es el de la empresa (' + ctx.empresa.registroPatronal + ')', 'ocr');
      }
      const esp = periodoEsperado(ctx.hoy);
      let fin = null;
      if (!c.periodo) add('error', 'No se pudo leer el periodo del pago', 'ocr');
      else {
        const p = c.periodo, txt = V.mesAnio(p.mes, p.anio);
        const atras = (esp.anio - p.anio) * 12 + (esp.mes - p.mes);
        if (atras > 0) add('error', 'Es el pago de ' + txt + ': se pide el de ' + V.mesAnio(esp.mes, esp.anio));
        else add('ok', 'Periodo de pago: ' + txt, 'ocr');
        let m = p.mes + 2, a = p.anio;           // vale hasta el día 17 del segundo mes siguiente (el siguiente pago)
        while (m > 12) { m -= 12; a += 1; }
        fin = a + '-' + pad(m) + '-17';
        if (c.fPago) {
          let mp = p.mes + 1, ap = p.anio; if (mp > 12) { mp = 1; ap += 1; }
          const limite = ap + '-' + pad(mp) + '-17';
          if (V.dias(limite, c.fPago) > 0) add('aviso', 'Se pagó el ' + V.fmt(c.fPago) + ', después del día 17 (fuera de tiempo)');
          else add('ok', 'Pagado el ' + V.fmt(c.fPago) + ' (en tiempo)', 'ocr');
        } else add('aviso', 'No se leyó la fecha del pago (comprobante bancario)', 'ocr');
      }
      const personal = (ctx.personal || []).filter(p => p.nss);
      if (personal.length) {
        const lista = c.nssLista || [];
        // Un NSS mal leído por el OCR (un dígito) sigue siendo el de esa persona: dos NSS válidos siempre difieren en 2 o más.
        for (const p of personal) if (!lista.includes(p.nss) && V.codigoEnTexto(c.texto, p.nss)) lista.push(p.nss);
        c.nssLista = lista; if (!c.nss && lista.length) c.nss = lista[0];
        const faltan = personal.filter(p => !lista.includes(p.nss));
        if (!faltan.length) add('ok', 'Aparece todo su personal registrado (' + personal.length + ' de ' + personal.length + ' NSS)');
        else add('aviso', 'Aparecen ' + (personal.length - faltan.length) + ' de ' + personal.length + ' de su personal: falta ' + faltan.slice(0, 4).map(p => V.nombreCompleto(p)).join(', ') + (faltan.length > 4 ? '…' : ''));
      }
      if (c.periodo) oficial(add, 'IMSS: pago de cuotas registrado (consulta simulada)', true);
      return fin;
    },
    POLIZA_RC(c, ctx, add) {
      if (V.mismoNombre(ctx.empresa.razonCorta || ctx.empresa.razon, c.texto) >= 0.7) add('ok', 'El asegurado es ' + ctx.empresa.razon, 'ocr');
      else add('aviso', 'No se leyó el nombre del asegurado (' + ctx.empresa.razon + ')', 'ocr');
      if (c.suma) {
        if (c.suma < ctx.pol.polizaMin) add('error', 'Suma asegurada de $' + c.suma.toLocaleString('es-MX') + ': se pide al menos $' + ctx.pol.polizaMin.toLocaleString('es-MX'));
        else add('ok', 'Suma asegurada: $' + c.suma.toLocaleString('es-MX'), 'ocr');
      } else add('aviso', 'No se pudo leer la suma asegurada', 'ocr');
      const fin = (c.rango && c.rango.a) || c.fVigencia;
      if (!fin) { add('error', 'No se pudo leer la vigencia de la póliza', 'ocr'); return null; }
      vigente(add, 'La póliza', fin, ctx);
      return fin;
    },
    CONTRATO(c, ctx, add) {
      if (V.mismoNombre(ctx.empresa.razonCorta || ctx.empresa.razon, c.texto) >= 0.7) add('ok', 'El contrato es con ' + ctx.empresa.razon, 'ocr');
      else add('aviso', 'No se leyó el nombre de la empresa en el contrato', 'ocr');
      const fin = (c.rango && c.rango.a) || c.fVigencia;
      if (!fin) { add('aviso', 'No se pudo leer la vigencia del contrato', 'ocr'); return null; }
      vigente(add, 'El contrato', fin, ctx);
      return fin;
    }
  };
  function opinion(c, ctx, add, quien) {
    rfcIgual(add, c, ctx);
    if (c.sentido === 'NEGATIVO') add('error', 'El sentido de la opinión es NEGATIVO: la empresa tiene adeudos u obligaciones pendientes ante el ' + quien);
    else if (c.sentido === 'POSITIVO') add('ok', 'Sentido: POSITIVO', 'ocr');
    else add('error', 'No se pudo leer el sentido de la opinión (positivo o negativo)', 'ocr');
    const fin = emitidoHace(add, c, ctx, ctx.pol.opinionDias, 'La opinión', true);
    if (c.sentido === 'POSITIVO') oficial(add, quien + ': opinión de cumplimiento verificada con su folio (consulta simulada)', true);
    return fin;
  }

  /* El veredicto: un error = no válido (regresa solo al proveedor); avisos = válido con observaciones. */
  V.validar = function (tipo, campos, ctx) {
    const checks = [], c = campos || {};
    const add = (n, t, f) => checks.push({ n, t, f: f || 'regla' });
    ctx = Object.assign({ hoy: V.hoy(), pol: V.POLITICA }, ctx || {});
    ctx.pol = Object.assign({}, V.POLITICA, ctx.pol || {});
    const base = V.BASE(tipo), def = T[base];
    let vigencia = null;
    if (!c.legible) {
      add('error', 'No se pudo leer el documento: tómale foto de frente, con buena luz, sin reflejos y que se vea completo', 'ocr');
    } else if (def && !def.re.test(V.limpiaOcr(c.texto).replace(/\s+/g, ' '))) {
      add('error', 'El archivo no parece ser ' + def.nombre + ': ¿subiste el documento correcto?', 'ocr');
    } else {
      if (def) add('ok', 'Se reconoce ' + def.nombre, 'ocr');
      try { vigencia = REGLAS[base](c, ctx, add, tipo) || null; }
      catch (e) { add('aviso', 'No se pudo terminar la revisión automática: revisar a mano'); }
    }
    const errores = checks.filter(x => x.n === 'error').length, avisos = checks.filter(x => x.n === 'aviso').length;
    const veredicto = errores ? 'rechazado' : avisos ? 'observado' : 'valido';
    const primero = checks.find(x => x.n === 'error') || checks.find(x => x.n === 'aviso');
    return {
      veredicto, checks, vigencia, errores, avisos,
      resumen: veredicto === 'valido' ? 'Documento válido: pasa a revisión documental'
        : veredicto === 'observado' ? 'Válido con observaciones: pasa a revisión documental (' + primero.t + ')'
          : 'Documento no válido: ' + primero.t
    };
  };
})(typeof window !== 'undefined' ? window : globalThis);
