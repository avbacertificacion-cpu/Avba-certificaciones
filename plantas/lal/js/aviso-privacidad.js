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
    ['<rect x="4" y="10" width="16" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 018 0v3"/>', 'Servidor privado y seguro', 'Tus documentos viajan cifrados y no se abren sin una cuenta autorizada.'],
    ['<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><path d="M16 11.5l2 2 3.5-4"/>', 'Sólo personas autorizadas', 'Quantum Energía autoriza a quienes tienen acceso.'],
    ['<path d="M3 7h18v4H3zM5 11v9h14v-9"/><path d="M10 15h4"/>', 'Archivo muerto y congelado', 'Ya validados, los documentos no se cambian.'],
    ['<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>', 'Se eliminan al terminar', 'Al término del proyecto sólo quedan los registros.']
  ];
  /* El aviso completo: [título, párrafos (una lista va como arreglo)] */
  var TEXTO = [
    ['Quién es responsable de tus datos', ['AVBA Inspections, Certifications and Maintenance (AVBA). Opera el control documental y de accesos de esta planta para Quantum Energía.']],
    ['Qué datos pedimos', [[
      '<b>De tu empresa:</b> nombre, RFC, contacto, SUA, REPSE y carta responsiva.',
      '<b>De tu personal:</b> nombre, puesto, CURP, número de seguridad social, identificación oficial, constancias DC-3 y, en algunos puestos, su currículum.',
      '<b>Datos sensibles:</b> el certificado médico y el antidoping. Sólo se usan para saber si la persona puede entrar a la planta.',
      '<b>Sus entradas y salidas</b> de la planta.'], 'La lista de documentos que se te piden está siempre en tu portal.']],
    ['Para qué los usamos', [[
      'Revisar que los documentos estén completos y vigentes.', 'Autorizar la entrada a la planta y registrar entradas y salidas.', 'Avisarte si falta algo, si hay que corregirlo o si está por vencer.'],
      'No los usamos para publicidad ni los vendemos.']],
    ['Dónde se guardan y quién los ve', [
      'La documentación se almacena en un servidor privado y seguro. Mantenemos altos estándares de seguridad en la transferencia y en el almacenamiento: los archivos viajan cifrados y no se pueden abrir sin una cuenta autorizada.',
      'Las personas que tienen acceso están autorizadas por Quantum Energía. Cada una entra con su propio usuario y contraseña, y cada empresa ve sólo sus propios documentos.',
      'Para guardar y procesar la información nos apoyamos en proveedores de servicios de tecnología, que la tratan por encargo nuestro y sólo para estos fines. Fuera de eso, sólo la entregamos si una autoridad la pide conforme a la ley.']],
    ['Cuánto tiempo se conservan', [
      'Una vez validada la información y capturados los títulos y las vigencias, los documentos pasan a un archivo muerto: quedan congelados, sin cambios, hasta el término del proyecto.',
      'Entonces se eliminan y sólo se guardan los registros: de quién era cada documento, su título, su vigencia, y las entradas y salidas.']],
    ['Tus derechos', [
      'Tú y tu personal pueden pedir ver, corregir o eliminar sus datos, oponerse a que se usen o retirar su autorización. Escribe a <a href="mailto:' + CORREO + '">' + CORREO + '</a> con tu nombre, el de tu empresa y lo que necesitas.',
      'Sin sus documentos vigentes, una persona no puede entrar a la planta.']],
    ['Lo que confirma tu empresa', ['Al aceptar, tu empresa confirma que su personal conoce este aviso y que autorizó compartir sus documentos, incluidos el certificado médico y el antidoping.']],
    ['Si este aviso cambia', ['Publicaremos la versión nueva en esta misma página, con su fecha.']]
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
