// La lista de 16 documentos con la que se escribieron estas pruebas (la típica de un contratista; con un DC-3 por cada trabajo de riesgo). El botón de la planta agrega
// desde el 29/12/2026 la de La Laguna, de 8 (cuidado 64; la revisa api_lista_personal_test.mjs): aquí se crean como lo haría Administración en su pantalla.
// Con «medico: 0», el certificado médico lo valida AVBA, como antes del 29/12/2026: estas pruebas son del control documental en general. Que lo valide sólo el servicio médico de Quantum
// (cuidado 67, lo que propone la pantalla) lo revisan api_medicos_test.mjs y medicos_pantalla_test.js.
const L = [
  ['E', 'Constancia de situación fiscal', 'D', 90, 1, ''], ['E', 'Opinión de cumplimiento del SAT (32-D)', 'D', 30, 1, ''], ['E', 'Opinión de cumplimiento del IMSS', 'D', 30, 1, ''],
  ['E', 'Opinión de cumplimiento del INFONAVIT', 'D', 30, 1, ''], ['E', 'Registro REPSE', 'V', 0, 1, ''], ['E', 'Pago del SUA del mes', 'D', 45, 2, ''],
  ['E', 'Póliza de responsabilidad civil', 'V', 0, 1, ''], ['E', 'Acta constitutiva', 'N', 0, 1, ''],
  ['P', 'Identificación oficial (INE)', 'V', 0, 2, ''], ['P', 'Alta en el IMSS', 'N', 0, 1, ''], ['P', 'Certificado médico', 'D', 365, 1, ''], ['P', 'Constancia de inducción de seguridad', 'D', 180, 1, ''],
  ['P', 'DC-3 Trabajos en altura', 'D', 365, 1, 'Trabajos en altura'], ['P', 'DC-3 Espacios confinados', 'D', 365, 1, 'Espacios confinados'],
  ['P', 'DC-3 Trabajos en caliente (soldadura y corte)', 'D', 365, 1, 'Trabajos en caliente'], ['P', 'DC-3 Izaje y maniobras', 'D', 365, 1, 'Izaje y maniobras']];
/** base: la dirección de la planta («http://localhost:8796/controlaccesos-lal/»). Cuántos se agregaron */
exports.listaTipica = async (base, tok = 'tok-admin') => {
  let n = 0;
  for (const [ambito, nombre, vigencia, dias, paginas, actividad] of L) {
    const r = await (await fetch(base + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
      body: JSON.stringify({ action: 'DOC_TIPO_GUARDAR', payload: { ambito, nombre, vigencia, dias, paginas, actividad, aviso_dias: 15, ...(ambito === 'P' ? { medico: 0 } : {}), ayuda: /INE/.test(nombre) ? 'Frente y reverso.' : 'Ayuda de prueba.' } }) })).json();
    if (r.status === 'success') n++; else console.log('lista típica · ' + nombre + ': ' + r.message);
  }
  return n;
};
