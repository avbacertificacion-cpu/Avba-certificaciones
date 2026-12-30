/* AVBA Control de Accesos — pantalla de inicio de cada perfil.
   La usan el inicio de sesión (login.html) y el botón de regresar de
   accesos.html. Un perfil nuevo se agrega sólo aquí (y en api/Auth.php). */
window.CA_DESTINOS = {
  ADMIN:   'index.html',     // Administración AVBA: inicio con Control de accesos y Cuentas
  PLANTA:  'index.html',     // Administrador de accesos de la planta
  ACCESOS: 'accesos.html',   // Guardia de caseta: directo a registrar entradas y salidas
  CLIENTE: 'tablero.html',   // Cliente: directo al tablero (gráficas, Excel y PDF)
  MEDICO:  'medico.html',    // Servicio médico: directo a la toma de tensión arterial
  NOMINA:     'asistencia.html',   // Control de asistencia AVBA (administra): plantas, colaboradores, semana
  ASISTENCIA: 'asistencia.html',   // Control de asistencia AVBA (pasa lista): asistió / no asistió
  AVBA:    'tablero.html',   // Personal de AVBA: el tablero sólo con su gente (entradas, salidas, horas)
  SUPERVISOR: 'supervisor.html',   // Supervisor (CDU): escanea el QR del carnet y ve los cursos DC-3 vigentes
  AUXILIAR:   'cargar-base.html',  // Auxiliar (CDU): sólo sube el Excel de la base del personal
  DISPOSITIVOS: 'dispositivos.html',   // Permisos de dispositivos electrónicos: buscar a la persona, dar y quitar esos permisos
  INDUCCION:  'inducciones.html',  // Inducciones: el reporte de cada día (cuántas personas y la foto de las listas)
  MEDICOQUANTUM: 'documental.html',   // (LAL, cuidado 67) El servicio médico de Quantum: validar los documentos médicos
  REVISOR:    'documental.html',   // (TMZ) La revisión documental de AVBA: revisar los documentos de los contratistas
  PROVEEDOR:  'proveedor.html',    // (TMZ) La cuenta de una empresa: el portal de proveedores (sus documentos y su personal)
};
/* Clave de la sesión en este navegador. Con prefijo ca_: la plataforma
   comparte dominio con el Sistema de Gestión (que usa avba_session). */
window.CA_SESION = 'ca_sesion';
