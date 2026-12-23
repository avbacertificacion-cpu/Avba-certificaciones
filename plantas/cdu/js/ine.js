/* ¿El texto que reconoció la cámara del teléfono es de una INE (credencial para votar)? Lo usa la caseta (accesos.html)
   para que los botones de ENTRADA, SALIDA, INCIDENCIA y OBSERVACIÓN, y la lectura continua, no registren una INE como si
   fuera una credencial de acceso. De la INE no se lee ningún dato: en el INGRESO TEMPORAL sólo se toma su foto, que se queda
   en el teléfono.

   CA_INE.esIne(texto) → true con sus letreros («INSTITUTO NACIONAL ELECTORAL», «CREDENCIAL PARA VOTAR», «CLAVE DE
   ELECTOR»), «IDMEX» del reverso o un CURP completo (la credencial de acceso no trae CURP). */
(function () {
  var MARCAS = /INSTITUTO\s*(?:NACIONAL|FEDERAL)\s*ELECTORAL|CREDENCIAL\s*PARA\s*VOTAR|(?:^|[^A-Z])I\s?D\s?M\s?E\s?X\s?\d|CLAVE\s*DE\s*ELECTOR|[A-Z]{4}\d{6}[HM][A-Z]{5}[A-Z0-9]\d/m;
  /** Mayúsculas y sin acentos (la Ñ se queda) */
  function mayus(t) {
    return String(t || '').toUpperCase().split('Ñ').map(function (x) { return x.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }).join('Ñ');
  }
  window.CA_INE = { esIne: function (texto) { return MARCAS.test(mayus(texto)); } };
})();
