/* ══════════════════════════════════════════════════════════════
   AVBA Control de Accesos — los renglones de un documento oficial (INE, pasaporte) y a quién reconoce la base

   Pedido del usuario (planta TMZ, 22/12/2026): «Y si en TMZ validamos la entrada con documentos oficiales el principal es ine o
   licencia, de ahí pasaporte, con eso evitamos generar qr». Los renglones de abajo del reverso de la INE (3 de 30 letras) y los de la
   hoja de datos del pasaporte (2 de 44) están hechos para que los lea una máquina: traen el número del documento, el nombre y la fecha
   de nacimiento, con números de control. Este archivo no toca la cámara ni la pantalla: sólo reglas (se prueba solo). Lo usan la
   caseta (accesos.html) y el hilo que lee la imagen (js/documento/documento-worker.js).

   - leer(texto) → { tipo: 'INE' | 'PASAPORTE' | 'ID', numero, nac: 'AAMMDD', sexo, apellidos, nombres, cortado, ok } o null. ok: los
     números de control cuadran.
   - huella(texto, sal) → la huella del número: lo ÚNICO que se guarda (con la sal de la planta; no se puede regresar al número). El
     nombre, la fecha y el número leídos nunca salen de la tableta.
   - deCodigo(texto) → si un código de barras (el QR de una licencia…) sirve para saber de quién es: { clave } o { motivo }.
   - quien(personas, doc, opciones) → a quién reconoce por su nombre: { codigo } si es una sola persona y su nombre es el mismo (o le
     falta el segundo nombre o apellido, pero su CURP dice la misma fecha de nacimiento); { candidatos } si sólo se parece o hay varias.
   Cuidado 53.
   ══════════════════════════════════════════════════════════════ */
(function (raiz) {
  'use strict';
  /* ── Las letras que la cámara confunde, según lo que va en ese lugar ── */
  var A_NUM = { O: '0', Q: '0', D: '0', U: '0', I: '1', L: '1', J: '1', Z: '2', E: '3', A: '4', S: '5', G: '6', T: '7', B: '8' };
  var A_LETRA = { '0': 'O', '1': 'I', '2': 'Z', '4': 'A', '5': 'S', '6': 'G', '8': 'B' };
  function num(s) { return s.replace(/[A-Z]/g, function (c) { return A_NUM[c] || c; }); }
  function letras(s) { return s.replace(/[0-9]/g, function (c) { return A_LETRA[c] || c; }); }
  function valor(c) { return c === '<' ? 0 : c >= '0' && c <= '9' ? +c : c.charCodeAt(0) - 55; }
  /** El número de control (ICAO 9303): pesos 7, 3, 1 */
  function control(s) {
    var t = 0, w = [7, 3, 1];
    for (var i = 0; i < s.length; i++) t += valor(s[i]) * w[i % 3];
    return String(t % 10);
  }
  function relleno(s, n) { while (s.length < n) s += '<'; return s.slice(0, n); }
  function fechaOk(f) { return /^\d{6}$/.test(f) && +f.slice(2, 4) >= 1 && +f.slice(2, 4) <= 12 && +f.slice(4) >= 1 && +f.slice(4) <= 31; }

  /** Los nombres del renglón: «VILLARREAL<DUARTE<<RAMIRO<ESTEBAN». cortado: el renglón se llenó (el nombre puede seguir) · justo: se llenó al
      terminar una palabra («…<<FRANCISCO<»: puede faltar JAVIER) */
  function nombres(l) {
    var lleno = !/<$/.test(l), t = letras(l).replace(/<+$/, ''), k = t.indexOf('<<');
    var ap = k < 0 ? t : t.slice(0, k), no = k < 0 ? '' : t.slice(k + 2);
    var limpio = function (x) { return x.replace(/[^A-Z<]/g, '').replace(/NXX/g, 'N').replace(/<+/g, ' ').trim(); };
    return { apellidos: limpio(ap), nombres: limpio(no), cortado: lleno, justo: /[^<]<$/.test(l) };
  }
  /** Tres renglones de 30 (INE, credenciales de identidad) */
  function td1(a, b, c) {
    a = relleno(a, 30); b = relleno(b, 30); c = relleno(c, 30);
    var pais = letras(a.slice(2, 5)), ine = /^[I1][DO0]/.test(a) && /^(MEX|NEX|HEX|MFX|MEK)$/.test(pais);
    var doc = a.slice(5, 14), dv = num(a[14]);
    if (ine) { pais = 'MEX'; doc = num(doc); }
    var f = num(b.slice(0, 7)) + b[7] + num(b.slice(8, 15)), nac = f.slice(0, 6), exp = f.slice(8, 14);
    if (!fechaOk(nac) || !/^\d{6}$/.test(exp)) return null;
    if (ine && !/^\d{9}$/.test(doc)) return null;
    var n = nombres(c), docOk = control(doc) === dv, fOk = control(nac) === f[6] && control(exp) === f[14];
    var comp = control(a.slice(5, 14) === doc ? a.slice(5, 30) + f.slice(0, 7) + f.slice(8, 15) + b.slice(18, 29)
                                              : doc + dv + a.slice(15, 30) + f.slice(0, 7) + f.slice(8, 15) + b.slice(18, 29)) === num(b[29]);
    // El número de la INE son los 10 que siguen a «IDMEX» (el CIC con su último número)
    var numero = ine ? doc + dv : doc.replace(/<+$/, '');
    if (numero.length < 5 || !/\d/.test(numero)) return null;
    return { tipo: ine ? 'INE' : 'ID', pais: pais, numero: numero, nac: nac, vence: exp, sexo: f[7], apellidos: n.apellidos, nombres: n.nombres, cortado: n.cortado, justo: n.justo,
             fechas: fOk, doc: docOk, comp: comp, ok: fOk && (docOk || comp), renglones: 3 };
  }
  /** Dos renglones de 44 (pasaporte) */
  function td3(a, b) {
    a = relleno(a, 44); b = relleno(b, 44);
    if (!/^P/.test(a)) return null;
    var doc = b.slice(0, 9), dv = num(b[9]), pais = letras(a.slice(2, 5)), nac = num(b.slice(13, 19)), exp = num(b.slice(21, 27));
    if (!fechaOk(nac) || !/^\d{6}$/.test(exp)) return null;
    // El pasaporte mexicano: una letra y 8 números (los de antes, 10 u 11 números)
    var op = [doc, letras(doc[0]) + num(doc.slice(1)), num(doc)], d = doc;
    for (var i = 0; i < op.length; i++) if (control(op[i]) === dv) { d = op[i]; break; }
    var n = nombres(a.slice(5)), docOk = control(d) === dv, fOk = control(nac) === num(b[19]) && control(exp) === num(b[27]);
    var comp = control(d + dv + nac + num(b[19]) + exp + num(b[27]) + b.slice(28, 43)) === num(b[43]);
    var numero = d.replace(/<+$/, '');
    if (numero.length < 5 || !/\d/.test(numero)) return null;
    return { tipo: 'PASAPORTE', pais: pais, numero: numero, nac: nac, vence: exp, sexo: b[20], apellidos: n.apellidos, nombres: n.nombres, cortado: n.cortado, justo: n.justo,
             fechas: fOk, doc: docOk, comp: comp, ok: fOk && docOk, renglones: 2 };
  }
  /** Los renglones de un texto (lo que dijo el lector): sin espacios, sólo letras, números y «<» */
  function renglones(texto) {
    return String(texto || '').toUpperCase().replace(/[«‹]/g, '<').split(/\r?\n/)
      .map(function (l) { return l.replace(/[^A-Z0-9<]/g, ''); }).filter(function (l) { return l.length >= 20; });
  }
  /** Un renglón que trae una letra de más (la orilla de la credencial leída como «B» o «I»): sus pedazos del largo que debe tener */
  function pedazos(l, n, re) {
    if (l.length <= n) return [l];
    var r = [], i;
    for (i = 0; i <= l.length - n && i < 5; i++) if (!re || re.test(l.slice(i))) r.push(l.slice(i, i + n));
    return r;
  }
  function leer(texto) {
    var l = Array.isArray(texto) ? texto : renglones(texto), mejor = null, i;
    var ver = function (r) { if (r && (!mejor || (r.ok && !mejor.ok) || (r.ok === mejor.ok && r.comp && !mejor.comp))) mejor = r; };
    var pares = function (a, b, re, n, f) { pedazos(a, n, re).forEach(function (x) { pedazos(b, n).forEach(function (y) { if (!mejor || !mejor.comp) f(x, y); }); }); };
    for (i = 0; i < l.length - 1; i++) {
      if (l[i].length >= 36 && l[i].length <= 48 && l[i + 1].length >= 36 && l[i + 1].length <= 48 && /^.{0,4}P/.test(l[i]))
        pares(l[i], l[i + 1], /^P/, 44, function (x, y) { ver(td3(x, y)); });
      if (l[i + 2] && l[i].length >= 26 && l[i].length <= 34 && l[i + 1].length >= 26 && l[i + 1].length <= 34 && /^.{0,4}[IAC1]/.test(l[i]))
        pares(l[i], l[i + 1], /^[IAC1][A-Z0-9<]/, 30, function (x, y) { ver(td1(x, y, l[i + 2])); });
    }
    return mejor;
  }

  /* ── La huella: SHA-256 (al momento y sin internet: crypto.subtle es asíncrono y no existe sin https) ── */
  var K = (function () {
    var k = [], n = 2, p;
    var frac = function (x) { return ((x - Math.floor(x)) * 4294967296) | 0; };
    while (k.length < 64) { for (p = 2; p * p <= n && n % p; p++) {} if (p * p > n) k.push(frac(Math.pow(n, 1 / 3))); n++; }
    return k;
  })();
  function sha256(s) {
    var b = unescape(encodeURIComponent(s)), l = b.length, n = ((l + 8) >> 6) + 1, M = new Array(n * 16), i, j;
    for (i = 0; i < M.length; i++) M[i] = 0;
    for (i = 0; i < l; i++) M[i >> 2] |= b.charCodeAt(i) << (24 - (i % 4) * 8);
    M[l >> 2] |= 0x80 << (24 - (l % 4) * 8);
    M[n * 16 - 1] = l * 8;
    var H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19], W = new Array(64);
    var r = function (x, k) { return (x >>> k) | (x << (32 - k)); };
    for (i = 0; i < n; i++) {
      var h = H.slice();
      for (j = 0; j < 64; j++) {
        if (j < 16) W[j] = M[i * 16 + j] | 0;
        else {
          var x = W[j - 15], y = W[j - 2];
          W[j] = (W[j - 16] + (r(x, 7) ^ r(x, 18) ^ (x >>> 3)) + W[j - 7] + (r(y, 17) ^ r(y, 19) ^ (y >>> 10))) | 0;
        }
        var t1 = (h[7] + (r(h[4], 6) ^ r(h[4], 11) ^ r(h[4], 25)) + ((h[4] & h[5]) ^ (~h[4] & h[6])) + K[j] + W[j]) | 0;
        var t2 = ((r(h[0], 2) ^ r(h[0], 13) ^ r(h[0], 22)) + ((h[0] & h[1]) ^ (h[0] & h[2]) ^ (h[1] & h[2]))) | 0;
        h.pop(); h.unshift((t1 + t2) | 0); h[4] = (h[4] + t1) | 0;
      }
      for (j = 0; j < 8; j++) H[j] = (H[j] + h[j]) | 0;
    }
    return H.map(function (v) { return ('0000000' + (v >>> 0).toString(16)).slice(-8); }).join('');
  }
  /** La huella que se guarda: 24 letras de la SHA-256 de la sal de la planta y lo que identifica al documento, repetida VUELTAS veces
      (así probar números uno por uno hasta dar con el bueno costaría años). El servidor nunca la calcula: sólo la recibe */
  var VUELTAS = 1000, YA = {}, nYa = 0;
  function huella(clave, sal) {
    if (!sal || !clave) return '';
    var k = sal + '|' + clave, h = YA[k];
    if (h) return h;
    h = sha256(k);
    for (var i = 1; i < VUELTAS; i++) h = sha256(h);
    if (++nYa > 30) { YA = {}; nYa = 1; }          // (el mismo documento se ve varias veces seguidas; en la memoria, nunca guardado)
    return (YA[k] = h.slice(0, 24));
  }
  /** Lo que identifica al documento leído por sus renglones: «M:INE:MEX:1234567890:870315:331231» (con las fechas, ya comprobadas) */
  function claveMrz(d) { return d ? ['M', d.tipo, d.pais, d.numero, d.nac, d.vence].join(':') : ''; }

  /* ── Un código de barras (el QR de la licencia, un PDF417…) ── Sirve sólo si es distinto en cada documento. El QR que lleva a una
     página (una dirección igual para todos) reconocería a cualquiera como la primera persona que se ligó: ésos no. */
  var AJENO = /^\s*(wifi|tel|mailto|sms|smsto|geo|begin|mecard|market|intent):/i;                 // la red de la oficina, un teléfono, una tarjeta…
  var SITIOS = /(^|\.)(wa\.me|whatsapp\.com|play\.google\.com|apps\.apple\.com|maps\.google\.com|goo\.gl|facebook\.com|instagram\.com|youtube\.com|youtu\.be|tiktok\.com|x\.com|twitter\.com|google\.com)$/i;
  function esFecha(n) {
    return /^(19|20)\d\d(0[1-9]|1[0-2])([0-2]\d|3[01])$/.test(n) || /^([0-2]\d|3[01])(0[1-9]|1[0-2])(19|20)\d\d$/.test(n) || /^(0[1-9]|1[0-2])(19|20)\d\d$/.test(n) || /^(19|20)\d\d(0[1-9]|1[0-2])$/.test(n);
  }
  /** ¿Trae algo propio de ese documento? Un folio (6 números seguidos o más, que no sean una fecha) o una clave al azar */
  function propio(x) {
    if ((x.match(/\d+/g) || []).some(function (n) { return n.length >= 6 && !esFecha(n); })) return true;
    if (x.length < 12) return false;
    var c = function (l) { return /\d/.test(l) ? 'n' : /[a-z]/.test(l) ? 'a' : /[A-Z]/.test(l) ? 'A' : ''; }, saltos = 0;
    for (var i = 1; i < x.length; i++) if (c(x[i]) && c(x[i - 1]) && c(x[i]) !== c(x[i - 1])) saltos++;
    return saltos >= 5;
  }
  function deCodigo(texto) {
    var t = String(texto || '').trim();
    if (t.length < 8) return { motivo: 'corto' };
    if (AJENO.test(t)) return { motivo: 'texto' };
    var u = /^\s*(?:https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?::\d+)?([\/?#]\S*)?$/i.exec(t);
    if (u) {
      if (/(^|\.)ine\.(mx|org\.mx|gob\.mx)$/i.test(u[1])) return { motivo: 'ine' };       // el de la INE lleva a su página: se leen sus renglones
      if (SITIOS.test(u[1]) || !String(u[2] || '').split(/[\/?&=#.;:,_%+]+/).some(propio)) return { motivo: 'pagina' };      // la misma dirección para todos
    } else if (!t.split(/[\s|;,:]+/).some(propio)) return { motivo: 'texto' };              // «LICENCIA 2025» no dice de quién es
    return { clave: 'C:' + t };
  }

  /* ── ¿De quién es? Por su nombre, contra la base del personal ── */
  var NADA = { DE: 1, LA: 1, DEL: 1, LOS: 1, LAS: 1, Y: 1, E: 1 };
  var MEMO = {}, nMemo = 0;                 // (los nombres de la base no cambian entre una lectura y otra)
  function palabras(s) {
    var k = String(s || '');
    if (MEMO[k]) return MEMO[k];
    if (nMemo > 20000) { MEMO = {}; nMemo = 0; }
    nMemo++;
    return (MEMO[k] = separar(k));
  }
  function enPalabras(s) { return s.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z ]+/g, ' ').split(/\s+/).filter(Boolean); }
  function deBase(l) { return l.filter(function (w) { return !NADA[w]; }).map(function (w) { return w === 'MA' ? 'MARIA' : w; }); }
  function separar(s) { return deBase(enPalabras(s)); }
  function dist(a, b) {
    if (a === b) return 0;
    var p = [], q, i, j;
    for (j = 0; j <= b.length; j++) p[j] = j;
    for (i = 1; i <= a.length; i++) {
      q = [i];
      for (j = 1; j <= b.length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      p = q;
    }
    return p[b.length];
  }
  function casi(a, b) { return a === b || dist(a, b) <= (Math.min(a.length, b.length) >= 8 ? 2 : Math.min(a.length, b.length) >= 4 ? 1 : 0); }
  function inicial(a, b) { return a !== b && (a.length === 1 || b.length === 1) && a[0] === b[0]; }          // «J. CARLOS» y «JOSE CARLOS»
  /**
   * ¿Las palabras de la base (r) son las del documento (d) en ese orden? 3: sí · 2: podría (sólo se ve el principio de la última, o hay una
   * inicial) · 0: no. cortado: el renglón de la INE sólo trae 30 letras, la última palabra puede venir incompleta y faltar las que siguen:
   * «CESAR E» es César Eduardo, César Enrique…: con menos de 4 letras, o si a la base le siguen palabras, no se decide solo.
   */
  function igual(r, d, cortado, f) {
    if (cortado ? r.length < d.length : r.length !== d.length) return 0;
    var g = r.length > d.length ? 2 : 3;
    for (var i = 0; i < d.length; i++) {
      var ult = cortado && i === d.length - 1;
      if (ult && d[i].length < 4) g = 2;
      if (f(r[i], d[i])) { if (r[i].length === 1) g = 2; continue; }
      if (ult && r[i].indexOf(d[i]) === 0) continue;
      if (inicial(r[i], d[i])) { g = 2; continue; }
      return 0;
    }
    return g;
  }
  var eq = function (a, b) { return a === b; };
  /** Qué tanto se parece el nombre de la base al del documento: 3 el mismo · 2 podría ser (le falta el segundo nombre o apellido, trae una
      inicial, o el renglón cortado no deja ver el final) · 1 alguna letra distinta o las palabras en otro orden · 0 no es */
  function parecido(nombre, d) {
    var r = palabras(nombre), a = palabras(d.apellidos), todasN = enPalabras(String(d.nombres || '')), n = palabras(d.nombres);
    if (r.length < 2 || !a.length || !todasN.length) return 0;
    if (!d.cortado) return !n.length ? 0 : comparar(r, a, n, false) || (d.justo ? Math.min(2, comparar(r, a, n, true)) : 0);
    // La última palabra del renglón cortado va tal cual: «E» puede ser EDUARDO y «MA», MANUEL (no «y», ni MARIA)
    var u = todasN[todasN.length - 1], antes = deBase(todasN.slice(0, -1)), g = comparar(r, a, antes.concat([u]), true);
    // …o ser una de las que no cuentan: «MARIA DE» (los Ángeles)
    return NADA[u] && u.length > 1 && antes.length ? Math.max(g, Math.min(2, comparar(r, a, antes, true))) : g;
  }
  function comparar(r, a, n, cortado) {
    // La base trae «NOMBRES APELLIDOS» o «APELLIDOS NOMBRES». El renglón cortado sólo corta los nombres (van al final)
    var probar = function (f) {
      var g = igual(r, a.concat(n), cortado, f), k = r.length - a.length;
      if (k >= n.length && (cortado || k === n.length)) {
        var x = igual(r.slice(0, k), n, cortado, f), y = x && igual(r.slice(k), a, false, f);
        g = Math.max(g, y ? Math.min(x, y) : 0);
      }
      return g;
    };
    var g = probar(eq);
    if (g) return g;
    if (probar(casi)) return 1;
    // Sin el segundo nombre o el segundo apellido: el primer apellido y un nombre, y nada que no venga en el documento
    var todas = a.concat(n), esDe = function (f) {
      if (r.some(function (w) { return !todas.some(function (x) { return f(w, x) || (cortado && x === n[n.length - 1] && w.indexOf(x) === 0); }); })) return false;
      var tiene = function (w) { return r.some(function (x) { return f(x, w); }); };
      return tiene(a[0]) && n.some(tiene);
    };
    return r.length < todas.length && esDe(eq) ? 2 : esDe(casi) ? 1 : 0;
  }
  /**
   * A quién reconoce la base. personas: { clave: [codigo, nombre, empresa, requisitos] }. o.activa(clave): false si está dada de baja.
   * o.nac(clave): true si su fecha de nacimiento es la del documento, false si es otra, null si no se sabe.
   * o.no(clave): true si el guardia dijo que ese documento NO es de esa persona (se lo quitó): nunca sola.
   */
  function quien(personas, d, o) {
    o = o || {};
    var mismas = [], casis = [];
    Object.keys(personas || {}).forEach(function (k) {
      var x = personas[k], g = x ? parecido(x[1], d) : 0;
      if (!g || (o.activa && !o.activa(k))) return;
      var nac = o.nac ? o.nac(k) : null;
      if (nac === false) { if (g === 3) casis.push({ clave: k, codigo: x[0], nombre: x[1], empresa: x[2] || '', nac: false, g: g }); return; }
      (!(o.no && o.no(k)) && (g === 3 || (g === 2 && nac === true)) ? mismas : casis).push({ clave: k, codigo: x[0], nombre: x[1], empresa: x[2] || '', nac: nac, g: g });
    });
    // Con su fecha de nacimiento confirmada gana a quien sólo se llama igual
    var conf = mismas.filter(function (x) { return x.nac === true; });
    if (conf.length === 1) return { codigo: conf[0].codigo, clave: conf[0].clave, nac: true };
    if (!conf.length && mismas.length === 1) return { codigo: mismas[0].codigo, clave: mismas[0].clave, nac: null };
    return { candidatos: mismas.concat(casis).sort(function (a, b) { return b.g - a.g || (a.nombre < b.nombre ? -1 : 1); }).slice(0, 8) };
  }

  var API = { leer: leer, renglones: renglones, control: control, sha256: sha256, huella: huella, claveMrz: claveMrz, deCodigo: deCodigo, parecido: parecido, quien: quien };
  raiz.CA_DOCUMENTO = API;
  if (typeof module === 'object' && module.exports) module.exports = API;
})(typeof self !== 'undefined' ? self : this);
