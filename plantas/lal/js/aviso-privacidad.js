/* EL AVISO DE PRIVACIDAD (cuidado 66; sólo LAL). El texto vive sólo aquí: lo leen privacidad.html (la página, abierta a cualquiera) y proveedor.html (la pantalla que se acepta
   la primera vez). Pedido del usuario (29/12/2026): «informar que la documentación se almacena en un servidor privado… y que las personas que tienen acceso son [autorizadas por]
   Quantum Energía… una vez validada la información y capturados los títulos y vigencias, esta queda en un archivo muerto y congelado hasta el término del proyecto donde se
   procede a su eliminación y solo se guardan los registros».

   Todo lo que dice tiene que ser verdad: si cambia cómo se guardan los documentos, quién los ve o cuándo se eliminan, cambia aquí también. Con un texto nuevo, cambia VERSION
   aquí y en api/Privacidad.php (queda anotado cuál aceptó cada cuenta). No nombra al proveedor de la lectura automática (lo decidió el usuario); sí dice que hay proveedores de tecnología. */
window.CA_PRIVACIDAD = (function () {
  'use strict';
  var VERSION = '2026-12-29', FECHA = '29 de diciembre de 2026', CORREO = 'certificaciones@avba.com.mx';
  function ico(d) { return '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>'; }
  /* Lo principal, a la vista */
  var PUNTOS = [
    ['<rect x="4" y="10" width="16" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 018 0v3"/>', 'Servidor privado y seguro', 'Los archivos viajan cifrados y no pueden abrirse sin una cuenta autorizada. Preparamos el traslado a un servidor propio de AVBA, con procesamiento local.'],
    ['<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><path d="M16 11.5l2 2 3.5-4"/>', 'Sólo personas autorizadas', 'Quantum Energía autoriza a quienes tienen acceso. Cada usuario entra con su propia cuenta.'],
    ['<path d="M3 7h18v4H3zM5 11v9h14v-9"/><path d="M10 15h4"/>', 'Archivo muerto y congelado', 'Una vez validados, los documentos quedan congelados y no se modifican.'],
    ['<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>', 'Se eliminan al terminar', 'Al término del proyecto sólo se conservan los registros necesarios.']
  ];
  /* DÓNDE ESTÁ LA PLATAFORMA (cuidado 66). false: en un hosting contratado y con la lectura automática en un servicio externo; el aviso anuncia el traslado. true: en un servidor de AVBA y
     sin mandar nada a un servicio externo; sale el texto final del usuario tal cual (su PDF del 29/12/2026). Pasarlo a true SÓLO cuando las dos cosas sean ciertas: es lo que las empresas aceptan. */
  var LOCAL = false;
  var APOYO = 'Nos apoyamos en servicios de tecnología para facilitar el acceso por internet y mantener altos estándares de calidad, con un servicio de firewall que mantiene al día la seguridad y la fiabilidad.';   // palabras del usuario (29/12/2026)
  var DONDE = LOCAL ? [
    '<b>Toda la documentación se procesa y almacena exclusivamente en un servidor privado y seguro propiedad de AVBA. No utilizamos servicios de terceros (cloud pública, proveedores de hosting externos ni plataformas de terceros) para el almacenamiento ni el procesamiento de la información.</b>', APOYO
  ] : [
    'La documentación se almacena en un servidor privado y seguro.',
    '<b>Estamos preparando el traslado de esta plataforma a un servidor propiedad de AVBA, donde toda la documentación se almacenará y procesará de manera local, sin servicios de terceros para ello.</b>',
    APOYO + ' Mientras se completa el traslado, también para almacenar y procesar la información.'
  ];
  if (LOCAL) { PUNTOS[0][1] = 'Servidor privado y exclusivo'; PUNTOS[0][2] = 'Toda la documentación se procesa y almacena únicamente en un servidor privado y seguro de AVBA. No utilizamos servicios de terceros.'; }
  /* El aviso completo: [título, párrafos (una lista va como arreglo)] */
  var TEXTO = [
    ['Quién es responsable de tus datos', ['AVBA Inspections, Certifications and Maintenance (AVBA) es el responsable del tratamiento de los datos personales. Opera el control documental y de accesos de esta planta para Quantum Energía.']],
    ['Qué datos pedimos', [[
      '<b>De tu empresa:</b> nombre, RFC, contacto, SUA, REPSE y carta responsiva.',
      '<b>De tu personal:</b> nombre, puesto, CURP, número de seguridad social, identificación oficial, constancias DC-3 y, en algunos puestos, su currículum.',
      '<b>Datos sensibles:</b> el certificado médico y el antidoping. Sólo se usan para determinar si la persona puede ingresar a la planta.',
      '<b>Registros de acceso:</b> entradas y salidas de la planta.'], 'La lista completa de documentos requeridos está siempre disponible en tu portal.']],
    ['Para qué los usamos', [[
      'Revisar que los documentos estén completos y vigentes.', 'Autorizar la entrada a la planta y registrar entradas y salidas.', 'Avisarte si falta algún documento, si hay que corregirlo o si está por vencer.'],
      '<b>No utilizamos tus datos para publicidad, marketing ni los vendemos a terceros.</b>']],
    ['Dónde se guardan y quién los ve', DONDE.concat([
      'Mantenemos altos estándares de seguridad en la transferencia y el almacenamiento: los archivos viajan cifrados y no pueden abrirse sin una cuenta autorizada. Cada persona autorizada por Quantum Energía entra con su propio usuario y contraseña, y cada empresa visualiza únicamente sus propios documentos.',
      'AVBA está comprometida con la seguridad y la privacidad de la información que nos confías. Aplicamos medidas técnicas y organizativas para protegerla contra acceso no autorizado, pérdida, alteración o divulgación indebida.',
      'Fuera de los accesos autorizados, sólo entregamos información si una autoridad competente la solicita conforme a la ley aplicable.'])],
    ['Cuánto tiempo se conservan', [
      'Una vez validada la información y capturados los títulos y las vigencias, los documentos pasan a un archivo muerto: quedan congelados, sin posibilidad de modificación, hasta el término del proyecto.',
      'Al finalizar el proyecto se eliminan los documentos y sólo se conservan los registros: de quién era cada documento, su título, su vigencia, y las entradas y salidas correspondientes.']],
    ['Tus derechos (ARCO)', [
      'Tú y tu personal pueden ejercer en cualquier momento los derechos de Acceso, Rectificación, Cancelación y Oposición (ARCO), así como retirar su consentimiento o limitar el uso de sus datos.',
      'Para ejercer estos derechos escribe a <a href="mailto:' + CORREO + '">' + CORREO + '</a> indicando tu nombre completo, el de tu empresa y la solicitud concreta.',
      '<b>Importante:</b> sin documentos vigentes, una persona no puede ingresar a la planta.']],
    ['Lo que confirma tu empresa', ['Al aceptar este aviso, tu empresa confirma que su personal conoce el contenido del mismo y que autorizó el tratamiento de sus datos personales, incluidos el certificado médico y el antidoping, para las finalidades aquí descritas.']],
    ['Si este aviso cambia', ['Cualquier modificación a este aviso se publicará en esta misma página, indicando la fecha de la nueva versión.']]
  ];
  return {
    VERSION: VERSION, FECHA: FECHA,
    puntos: function () { return '<ul class="ap-puntos">' + PUNTOS.map(function (p) { return '<li>' + ico(p[0]) + '<span><b>' + p[1] + '</b>' + p[2] + '</span></li>'; }).join('') + '</ul>'; },
    /** El aviso completo; «h» es el nivel de sus títulos (2 en su página, 3 dentro de otra) */
    texto: function (h) {
      return TEXTO.map(function (s, i) {
        return '<section><h' + h + '><span>' + (i + 1) + '</span>' + s[0] + '</h' + h + '>' + s[1].map(function (p) { return Array.isArray(p) ? '<ul>' + p.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ul>' : '<p>' + p + '</p>'; }).join('') + '</section>';
      }).join('') + '<p class="ap-fecha">Última actualización: ' + FECHA + '</p>';
    }
  };
})();
