/* AVBA · Control de Accesos — validar lo que leyó la cámara contra la base del personal, en el teléfono.
   Las MISMAS reglas que el servidor (Personal::validarLectura, api/Personal.php); la prueba api_lecturas_test
   revisa que los dos respondan igual. El proceso: 1) la cámara lee el ID; 2) el nombre que leyó sólo sirve para
   VALIDAR ese ID contra la base; 3) el nombre que se guarda y se muestra es siempre el de la base.
   Uso: CA_LECTURA.validar(personas, codigo, leido, manual, fiable), con personas = la copia de la base del teléfono
   (ca_padron.personas: { clave: [codigo, nombre, empresa] }) y fiable = el nombre es de esta credencial. */
(function (raiz) {
  'use strict';
  var MAPA = { 'Á': 'A', 'É': 'E', 'Í': 'I', 'Ó': 'O', 'Ú': 'U', 'Ü': 'U', 'Ñ': 'N' };

  function limpiarId(v) { return String(v == null ? '' : v).trim().replace(/[^0-9A-Za-z-]/g, '').toUpperCase().slice(0, 32); }
  function claveId(c) { c = String(c || '').trim().toUpperCase(); return /^\d+$/.test(c) ? (c.replace(/^0+/, '') || '0') : c; }
  function idMostrado(id) { id = String(id); return /^\d+$/.test(id) && id.length < 5 ? ('00000' + id).slice(-5) : id; }

  /** Lo que leyó la cámara como nombre, sin la etiqueta «NOMBRE» partida por la raya; '' si es otro renglón de la
   *  credencial (alergias, tipo de sangre, empresa, NSS…) o no llega a dos palabras. */
  function nombreLeidoLimpio(s) {
    s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    if (!s) return '';
    s = s.replace(/^N\s*O\s*[MN]\s*I?\s*[BD]\s*R\s*E\b[\s:.]*/i, '').trim();
    if (/^(A\s*L\s*E\s*R|A\s*L\s*E\s*[A-Z]?\s*G\s*I\s*A|T\s*I\s*P\s*O\b|S\s*A\s*N\s*G\s*R|[ES]\s*M\s*P\s*R\s*E\s*S|C\s*A\s*R\s*G\s*O\b|N\s*\.?\s*S\s*S\b|I\s*M\s*S\s*S\b|O\s*C\s*U\s*P|C\s*R\s*E\s*D\s*E\s*N|I\s*D\s*:)/i.test(s)) return '';
    if (/\b(NEGAD[AO]S?|NINGUN[AO]S?|PENICILINA|POSITIVO|NEGATIVO|ALERGIAS?)\b/i.test(s)) return '';       // alergias y tipo de sangre
    return s.split(/\s+/).length >= 2 ? s : '';
  }
  /** Las letras de un nombre, sin acentos ni espacios. */
  function letras(s) {
    return String(s == null ? '' : s).trim().toUpperCase().replace(/[ÁÉÍÓÚÜÑ]/g, function (c) { return MAPA[c]; }).replace(/[^A-Z]/g, '');
  }
  function levenshtein(a, b) {
    if (a === b) return 0;
    if (!a.length) return b.length;
    if (!b.length) return a.length;
    var ant = [], act = [], i, j;
    for (j = 0; j <= b.length; j++) ant[j] = j;
    for (i = 1; i <= a.length; i++) {
      act = [i];
      for (j = 1; j <= b.length; j++) {
        act[j] = Math.min(ant[j] + 1, act[j - 1] + 1, ant[j - 1] + (a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1));
      }
      ant = act;
    }
    return ant[b.length];
  }
  /** Un nombre de la base como puede venir impreso: tal cual y, si está «APELLIDOS, NOMBRE», también «NOMBRE APELLIDOS». */
  function formasDeNombre(deBase) {
    deBase = String(deBase || '');
    var r = [letras(deBase)], i = deBase.indexOf(',');
    if (i >= 0) {
      var ap = deBase.slice(0, i).trim(), no = deBase.slice(i + 1).trim();
      if (ap && no) r.push(letras(no + ' ' + ap));
    }
    return r.filter(function (x, n) { return x && r.indexOf(x) === n; });
  }
  /** ¿Lo leído es este nombre de la base? Casi igual completo, o (si sólo se leyó el principio) casi igual a su principio. */
  function nombreParecido(leido, deBase) {
    var a = letras(nombreLeidoLimpio(leido));
    if (a.length < 8) return false;
    return formasDeNombre(deBase).some(function (b) {
      if (1 - levenshtein(a, b) / Math.max(a.length, b.length) >= 0.85) return true;
      return a.length >= 10 && a.length < b.length && levenshtein(a, b.slice(0, a.length)) <= Math.floor(a.length / 10);
    });
  }
  /** ¿Lo leído es, COMPLETO, este nombre de la base? (a lo más una letra distinta de cada diez) */
  function nombreCompleto(leido, deBase) {
    var a = letras(nombreLeidoLimpio(leido));
    if (a.length < 12) return false;
    return formasDeNombre(deBase).some(function (b) {
      var tol = Math.floor(Math.max(a.length, b.length) / 10);
      return Math.abs(a.length - b.length) <= tol && levenshtein(a, b) <= tol;
    });
  }
  /** Los IDs a un dígito de distancia: uno distinto (5 dígitos) o uno de más (6: la raya leída como número). */
  function vecinosId(id) {
    var r = [], i, d, c;
    id = String(id);
    if (!/^\d+$/.test(id)) return r;
    if (id.length === 6) for (i = 0; i < 6; i++) r.push(claveId(id.slice(0, i) + id.slice(i + 1)));
    if (id.length === 5) for (i = 0; i < 5; i++) for (d = 0; d <= 9; d++) {
      c = id.slice(0, i) + d + id.slice(i + 1);
      if (c !== id) r.push(claveId(c));
    }
    return r.filter(function (x, n) { return r.indexOf(x) === n; });
  }
  function quienesSeLlaman(personas, leido) {
    if (letras(nombreLeidoLimpio(leido)).length < 12) return [];
    var r = [], k;
    for (k in personas) {
      if (!Object.prototype.hasOwnProperty.call(personas, k) || !personas[k] || !personas[k][1]) continue;
      if (!nombreCompleto(leido, personas[k][1])) continue;
      r.push(String(k));
      if (r.length >= 10) break;
    }
    return r;
  }

  /**
   * ¿El nombre que entrega el lector se leyó en la MISMA imagen que el ID? (texto: todo lo que se leyó en la imagen que
   * confirmó el ID). El lector de la app puede entregar un nombre de otra imagen —en la lectura continua, hasta el de la
   * credencial anterior—: si TODAS sus palabras están en esa imagen (casi letra por letra), es de esta credencial.
   */
  function nombreEnTexto(nombre, texto) {
    function palabras(t) {
      return String(t == null ? '' : t).toUpperCase().replace(/[ÁÉÍÓÚÜÑ]/g, function (c) { return MAPA[c]; })
        .replace(/[^A-Z]+/g, ' ').trim().split(' ').filter(function (w) { return w.length >= 3; });
    }
    var del = palabras(nombreLeidoLimpio(nombre)), enImagen = palabras(texto), hallo = 0;
    if (del.length < 2 || !enImagen.length) return false;
    // Todas sus palabras, casi letra por letra: dos personas con los mismos apellidos (hermanos) o con apellidos
    // parecidos (FERNANDEZ / HERNANDEZ) no deben pasar una por la otra
    del.forEach(function (w) {
      var tol = w.length >= 8 ? 1 : 0;
      if (enImagen.some(function (t) { return Math.abs(t.length - w.length) <= tol && levenshtein(w, t) <= tol; })) hallo++;
    });
    return hallo === del.length;
  }

  /**
   * Regresa { codigo (con el que se guarda), clave, nombre y empresa (de la base, o ''), en_base, resultado, motivo,
   * sugerido, codigo_leido }. resultado: CONFIRMADO | SOLO_ID | DUDA | OTRO_NOMBRE | CORREGIDO | FUERA | MANUAL.
   * fiable: el nombre es de ESTA credencial (no el de la anterior del equipo). Las reglas, explicadas en
   * Personal::validarLectura (api/Personal.php). El teléfono no conoce las correcciones anteriores (motivo 'anterior'):
   * ésas las pone el servidor al recibir el registro.
   */
  function validar(personas, codigo, leido, manual, fiable) {
    personas = personas || {};
    codigo = limpiarId(codigo);
    var k = claveId(codigo);
    var r = { codigo: codigo, clave: k, nombre: '', empresa: '', en_base: false, resultado: 'FUERA', motivo: '', sugerido: '', codigo_leido: codigo };
    if (!k) return r;
    function esta(c) { return !!(personas[c] && personas[c][1]); }
    try {
      var enBase = esta(k);
      if (enBase) { r.nombre = String(personas[k][1]); r.empresa = String(personas[k][2] || '').trim(); r.en_base = true; }
      if (manual) { if (enBase) r.resultado = 'MANUAL'; return r; }
      var dice = letras(nombreLeidoLimpio(leido)).length >= 8;
      if (enBase) {
        r.resultado = 'SOLO_ID';
        if (!dice) return r;
        if (nombreParecido(leido, r.nombre)) { r.resultado = 'CONFIRMADO'; return r; }
      }
      if (!dice) return r;
      // Número y nombre: los IDs a un dígito del leído cuya persona se llama, COMPLETO, como lo leído (el primer renglón
      // solo —los nombres de pila— lo comparten muchas personas)
      var vecinos = vecinosId(idMostrado(codigo)).filter(function (c) { return c !== k && esta(c); });
      var cerca = vecinos.filter(function (c) { return nombreCompleto(leido, personas[c][1]); });
      if (cerca.length === 1 && fiable) {
        var c = cerca[0];
        return { codigo: idMostrado(c), clave: c, nombre: String(personas[c][1]), empresa: String(personas[c][2] || '').trim(),
                 en_base: true, resultado: 'CORREGIDO', motivo: 'vecino', sugerido: '', codigo_leido: codigo };
      }
      // Indicios que no cambian nada (a lo más, se sugiere): el número con el nombre a medias, o sólo el nombre (completo)
      var medias = cerca.length ? cerca : vecinos.filter(function (c2) { return nombreParecido(leido, personas[c2][1]); });
      var todos = quienesSeLlaman(personas, leido).filter(function (c3) { return c3 !== k; });
      r.sugerido = medias.length === 1 ? idMostrado(medias[0]) : (!medias.length && todos.length === 1 ? idMostrado(todos[0]) : '');
      if (enBase) r.resultado = fiable && (medias.length || todos.length) ? 'OTRO_NOMBRE' : 'DUDA';
    } catch (e) { /* la validación nunca impide registrar */ }
    return r;
  }

  var api = { validar: validar, nombreLeidoLimpio: nombreLeidoLimpio, nombreParecido: nombreParecido, nombreCompleto: nombreCompleto, nombreEnTexto: nombreEnTexto,
              claveId: claveId, idMostrado: idMostrado };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.CA_LECTURA = api;
})(typeof window !== 'undefined' ? window : this);
