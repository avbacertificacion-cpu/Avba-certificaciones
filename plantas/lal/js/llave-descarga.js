/* ══════════════════════════════════════════════════════════════
   AVBA Control de Accesos — la llave de las descargas (LAL, cuidado 72)

   Una foto, un PDF, un Excel o un comprobante se abren en otra pestaña o como imagen, y ahí el navegador no puede mandar la sesión en su encabezado: va en la dirección (descargar.php?…&token=…). Antes iba la
   sesión completa: quien recibiera ese enlace podía entrar como esa cuenta. Ahora va una llave que sale de la sesión y de la que no se puede regresar (SHA-256): sólo sirve en descargar.php (api/helpers.php:
   sesionDeLlave), con lo que esa cuenta puede bajar, y muere al salir. (Las hojas del control documental llevan una todavía más chica, que abre sólo esa hoja: Documental::llaveHoja.)

     '…&token=' + encodeURIComponent(CA_LLAVE(ses.token))
   ══════════════════════════════════════════════════════════════ */
window.CA_LLAVE = (function () {
  'use strict';
  // SHA-256 (FIPS 180-4) de un texto sin acentos, en hexadecimal. Hecho aquí porque el del navegador (crypto.subtle) contesta después, y la dirección se arma en el momento
  var K = [], H0 = [];
  (function () {
    var n = 2, es = function (x) { for (var i = 2; i * i <= x; i++) if (x % i === 0) return false; return true; }, parte = function (x) { return ((x - Math.floor(x)) * 4294967296) | 0; };
    for (; K.length < 64; n++) if (es(n)) { if (H0.length < 8) H0.push(parte(Math.sqrt(n))); K.push(parte(Math.cbrt ? Math.cbrt(n) : Math.pow(n, 1 / 3))); }
  })();
  function sha256(t) {
    var b = [], i, j, w = [], h = H0.slice(), gira = function (x, n) { return (x >>> n) | (x << (32 - n)); };
    for (i = 0; i < t.length; i++) b.push(t.charCodeAt(i) & 255);
    var bits = b.length * 8; b.push(128); while (b.length % 64 !== 56) b.push(0);
    b.push(0, 0, 0, 0, (bits >>> 24) & 255, (bits >>> 16) & 255, (bits >>> 8) & 255, bits & 255);
    for (i = 0; i < b.length; i += 64) {
      for (j = 0; j < 64; j++) {
        if (j < 16) w[j] = (b[i + j * 4] << 24) | (b[i + j * 4 + 1] << 16) | (b[i + j * 4 + 2] << 8) | b[i + j * 4 + 3];
        else { var x = w[j - 15], y = w[j - 2]; w[j] = (w[j - 16] + (gira(x, 7) ^ gira(x, 18) ^ (x >>> 3)) + w[j - 7] + (gira(y, 17) ^ gira(y, 19) ^ (y >>> 10))) | 0; }
      }
      var a = h.slice();
      for (j = 0; j < 64; j++) {
        var e = a[4], s1 = (a[7] + (gira(e, 6) ^ gira(e, 11) ^ gira(e, 25)) + ((e & a[5]) ^ (~e & a[6])) + K[j] + w[j]) | 0,
            s2 = ((gira(a[0], 2) ^ gira(a[0], 13) ^ gira(a[0], 22)) + ((a[0] & a[1]) ^ (a[0] & a[2]) ^ (a[1] & a[2]))) | 0;
        a = [(s1 + s2) | 0, a[0], a[1], a[2], (a[3] + s1) | 0, a[4], a[5], a[6]];
      }
      for (j = 0; j < 8; j++) h[j] = (h[j] + a[j]) | 0;
    }
    return h.map(function (x) { return ('0000000' + (x >>> 0).toString(16)).slice(-8); }).join('');
  }
  var de = '', va = '';
  return function (token) {
    token = String(token || ''); if (!token) return '';
    if (token !== de) { de = token; va = 'd' + sha256('descargas ' + token); }
    return va;
  };
})();
