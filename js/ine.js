/* El NOMBRE de una INE (credencial para votar), sacado del texto que reconoció la cámara del teléfono (la app manda
   «texto»: los renglones de la imagen, de arriba abajo). Lo usa el INGRESO TEMPORAL de la caseta (accesos.html): de la INE
   sólo se guarda el nombre. Nada más sale del teléfono: ni la imagen ni los demás datos de la INE (domicilio, CURP, clave de
   elector, fecha de nacimiento).

   Reverso: la zona de lectura mecánica (3 renglones de 30 caracteres con «<»). El tercero es
     APELLIDO1<APELLIDO2<<NOMBRE1<NOMBRE2<<<<<<   (sin acentos; la Ñ va como N; si no cabe, se corta en 30)
   y el segundo trae la fecha en que vence (AAMMDD, después de la fecha de nacimiento y del sexo).
   Frente: después de la etiqueta «NOMBRE» van el apellido paterno, el materno y los nombres, uno por renglón (a la derecha
   puede haber otra columna: SEXO, FECHA DE NACIMIENTO… se quitan); «VIGENCIA 2023 - 2033».

   CA_INE.leer(texto) → { esIne, lado: 'reverso' | 'frente' | '', nombre: 'NOMBRES APELLIDOS', cortado (el reverso cortó el
                          nombre), vence: 'AAAA-MM-DD' | 'AAAA' | '', vencida }
   CA_INE.esIne(texto) → true si el texto es de una INE (o de una IFE anterior). */
(function () {
  // Sus letreros, «IDMEX» del reverso o un CURP completo (la credencial de acceso no trae CURP)
  var MARCAS = /INSTITUTO\s*(?:NACIONAL|FEDERAL)\s*ELECTORAL|CREDENCIAL\s*PARA\s*VOTAR|(?:^|[^A-Z])I\s?D\s?M\s?E\s?X\s?\d|CLAVE\s*DE\s*ELECTOR|[A-Z]{4}\d{6}[HM][A-Z]{5}[A-Z0-9]\d/m;
  /* Etiquetas del frente (y de su otra columna): no son parte del nombre */
  var ETIQUETAS = /^(NOMBRE|NOMBRES|DOMICILIO|SEXO|FECHA|NACIMIENTO|CLAVE|ELECTOR|CURP|VIGENCIA|SECCION|AÑO|ANO|REGISTRO|EMISION|ESTADO|MUNICIPIO|LOCALIDAD|INSTITUTO|NACIONAL|FEDERAL|ELECTORAL|MEXICO|CREDENCIAL|PARA|VOTAR)$/;

  /** Mayúsculas y sin acentos (la Ñ se queda) */
  function mayus(t) {
    return String(t || '').toUpperCase().split('Ñ').map(function (x) { return x.normalize('NFD').replace(/[̀-ͯ]/g, ''); }).join('Ñ');
  }
  function renglones(texto) {
    return String(texto || '').split(/\r?\n/).map(function (l) { return mayus(l).replace(/\s+/g, ' ').trim(); }).filter(Boolean);
  }
  function esIne(texto) { return MARCAS.test(mayus(texto)); }

  /* ── Reverso ── */
  /** Un renglón de la zona de lectura mecánica, sin espacios («« » se lee a veces en lugar de «<<») */
  function mrz(l) { return l.replace(/«/g, '<<').replace(/‹/g, '<').replace(/\s+/g, ''); }
  function nombreMrz(ls) {
    for (var i = 0; i < ls.length; i++) {
      var m = mrz(ls[i]);
      if (!/^[A-ZÑ<]{8,}$/.test(m) || m.indexOf('<<') < 1 || /^[I1L]?DMEX/.test(m)) continue;
      var p = m.replace(/<+$/, '').split('<<');                           // apellidos << nombres (los «<» del final son relleno)
      var ap = p[0].split('<').filter(Boolean), no = p.slice(1).join('<').split('<').filter(Boolean);
      if (!ap.length || !no.length) continue;
      return { nombre: no.concat(ap).join(' '), cortado: m.length >= 29 && m.charAt(m.length - 1) !== '<' };
    }
    return null;
  }
  function venceMrz(ls) {
    for (var i = 0; i < ls.length; i++) {
      var v = /^\d{6}\d[A-Z<](\d{2})(\d{2})(\d{2})\d/.exec(mrz(ls[i]));
      if (v && +v[2] >= 1 && +v[2] <= 12) return '20' + v[1] + '-' + v[2] + '-' + v[3];
    }
    return '';
  }

  /* ── Frente ── */
  /** Las palabras del nombre en un renglón: lo que sigue a una etiqueta de la otra columna («PEREZ SEXO H») no es suyo */
  function palabrasNombre(l) {
    var pal = l.replace(/[^A-ZÑ ]/g, ' ').split(' ').filter(Boolean), out = [];
    for (var i = 0; i < pal.length; i++) { if (ETIQUETAS.test(pal[i])) break; out.push(pal[i]); }
    return out.join(' ');
  }
  function nombreFrente(ls) {
    for (var i = 0; i < ls.length; i++) {
      if (!/^NOMBRE\b/.test(ls[i])) continue;
      var partes = [], mismo = palabrasNombre(ls[i].replace(/^NOMBRE\S*\s*/, ''));   // «NOMBRE PEREZ» en el mismo renglón
      if (mismo.replace(/ /g, '').length >= 2) partes.push(mismo);
      for (var j = i + 1; j < ls.length && partes.length < 3; j++) {
        if (/^DOMICILIO\b/.test(ls[j])) break;
        if (/\d/.test(ls[j])) continue;                                    // fechas, sección… de la otra columna
        var x = palabrasNombre(ls[j]);
        if (x.replace(/ /g, '').length >= 2) partes.push(x);
      }
      // Paterno, materno y nombres → «NOMBRES PATERNO MATERNO» (con un solo apellido: paterno y nombres)
      if (partes.length === 3) return partes[2] + ' ' + partes[0] + ' ' + partes[1];
      if (partes.length === 2) return partes[1] + ' ' + partes[0];
      if (partes.length === 1) return partes[0];
    }
    return '';
  }

  function hoy() { var d = new Date(), z = function (n) { return (n < 10 ? '0' : '') + n; }; return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()); }

  function leer(texto) {
    var ls = renglones(texto), t = mayus(texto);
    var r = { esIne: esIne(texto), lado: '', nombre: '', cortado: false, vence: '', vencida: false };
    var a = nombreMrz(ls);
    if (a) { r.lado = 'reverso'; r.nombre = a.nombre; r.cortado = a.cortado; r.vence = venceMrz(ls); }
    else if (/(?:^|[^A-Z])I\s?D\s?M\s?E\s?X/m.test(t)) r.lado = 'reverso';         // el reverso, sin el renglón del nombre
    else if (r.esIne) { r.lado = 'frente'; r.nombre = nombreFrente(ls); }
    if (r.lado === 'reverso' && !r.vence) r.vence = venceMrz(ls);
    if (!r.vence) { var v = /VIGENCIA\D{0,12}(\d{4})(?:\D{1,5}(\d{4}))?/.exec(t); if (v) r.vence = v[2] || v[1]; }
    if (r.vence.length === 10) r.vencida = r.vence < hoy();
    else if (r.vence.length === 4) r.vencida = +r.vence < new Date().getFullYear();
    r.nombre = r.nombre.replace(/\s+/g, ' ').trim();
    return r;
  }

  window.CA_INE = { leer: leer, esIne: esIne };
})();
