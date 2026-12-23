/* ══════════════════════════════════════════════════════════════
   AVBA · Demo — ICONOS PROPIOS (líneas, 24 × 24, del color del texto)

   RD.I('escudo')           → <svg class="ic">…</svg>
   RD.I('escudo', 28, 'x')  → de 28 px y con la clase «x»
   Dibujados para esta demostración (no son de una librería): trazos de
   2 px redondeados, así se ven iguales en el teléfono y en la computadora.
   En un «squircle» de su color: RD.I('pulso', 20) dentro de <span class="sq mod-med">.
   ══════════════════════════════════════════════════════════════ */
(function (G) {
  'use strict';
  const RD = G.RD = G.RD || {};
  const P = {
    escudo: '<path d="M12 3l7 3v5.5c0 4.6-3 8-7 9.5-4-1.5-7-4.9-7-9.5V6z"/><path d="M9 12l2.2 2.2L15.5 10"/>',
    candado: '<rect x="4.5" y="10.5" width="15" height="10.5" rx="2.5"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/><path d="M12 14.5v2.5"/>',
    lupa: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M20 20l-4.8-4.8"/>',
    revisar: '<path d="M13 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h3.5"/><path d="M13 3l6 6v1.5"/><path d="M13 3v6h6"/><circle cx="16" cy="16" r="3.2"/><path d="M21 21l-2.6-2.6"/>',
    documento: '<path d="M13 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9z"/><path d="M13 3v6h6"/><path d="M9 13.5h6M9 17h4"/>',
    documentos: '<path d="M8 7V5a2 2 0 0 1 2-2h6l4 4v10a2 2 0 0 1-2 2h-2"/><rect x="4" y="7" width="12" height="14" rx="2"/><path d="M7.5 12h5M7.5 15.5h5"/>',
    edificio: '<path d="M4 21V5.5A2.5 2.5 0 0 1 6.5 3h7A2.5 2.5 0 0 1 16 5.5V21"/><path d="M16 9.5h2.5A1.5 1.5 0 0 1 20 11v10"/><path d="M2.5 21h19"/><path d="M8 7.5h4M8 11.5h4M8 15.5h4"/>',
    fabrica: '<path d="M3 21V10.5l5 3v-3l5 3V5l3-2 3 2v16"/><path d="M2 21h20"/><path d="M7 17.5h2M11 17.5h2M15 17.5h2"/>',
    barrera: '<path d="M4 21V8"/><rect x="2.5" y="5" width="3" height="3" rx="1"/><path d="M5.5 6.5h15.5v3H5.5"/><path d="M9.5 6.5l-2.4 3M14 6.5l-2.4 3M18.5 6.5l-2.4 3"/><path d="M2 21h5"/>',
    pulso: '<path d="M19.6 13.2c.6-.9.9-1.9.9-3A4.7 4.7 0 0 0 12 7.4a4.7 4.7 0 0 0-8.5 2.8c0 1.1.3 2.1.9 3"/><path d="M2.5 13.5h4l1.8-3 3 6 2-3.5h3"/><path d="M8 17.5c1.6 1.5 3.4 2.6 4 3 .6-.4 2.4-1.5 4-3"/>',
    estetoscopio: '<path d="M6 3v6a4 4 0 0 0 8 0V3"/><path d="M4.5 3H7.5M12.5 3h3"/><path d="M10 13v2a5 5 0 0 0 10 0v-1.5"/><circle cx="20" cy="11.5" r="2"/>',
    casco: '<path d="M4 16.5V15a8 8 0 0 1 16 0v1.5"/><path d="M2.5 16.5h19a1 1 0 0 1 1 1v1a1 1 0 0 1-1 1h-19a1 1 0 0 1-1-1v-1a1 1 0 0 1 1-1z"/><path d="M10 7.3V12M14 7.3V12"/>',
    grafica: '<path d="M3.5 3.5v15a2 2 0 0 0 2 2h15"/><path d="M8.5 16.5v-4M13 16.5V8.5M17.5 16.5v-6"/>',
    tendencia: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
    escaner: '<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><path d="M7 12h10"/>',
    qr: '<rect x="3.5" y="3.5" width="6.5" height="6.5" rx="1.2"/><rect x="14" y="3.5" width="6.5" height="6.5" rx="1.2"/><rect x="3.5" y="14" width="6.5" height="6.5" rx="1.2"/><path d="M14 14h2.5v2.5H14zM20.5 14v.5M14 20.5h.5M18 18h2.5v2.5H18z"/>',
    usuario: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0"/>',
    usuarios: '<circle cx="9" cy="8.5" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M15.5 5.2a3.5 3.5 0 0 1 0 6.6"/><path d="M18 14.2a6.5 6.5 0 0 1 3.5 5.8"/>',
    ok: '<circle cx="12" cy="12" r="9"/><path d="M8 12.3l2.8 2.8L16.2 9.6"/>',
    mal: '<circle cx="12" cy="12" r="9"/><path d="M15 9l-6 6M9 9l6 6"/>',
    prohibido: '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
    alerta: '<path d="M10.3 4.3L2.7 17.4A2 2 0 0 0 4.4 20.4h15.2a2 2 0 0 0 1.7-3L13.7 4.3a2 2 0 0 0-3.4 0z"/><path d="M12 9.5v4.2M12 17h.01"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
    reloj: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/>',
    calendario: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
    campana: '<path d="M6 9a6 6 0 0 1 12 0c0 6.3 2.7 7.5 2.7 7.5H3.3S6 15.3 6 9"/><path d="M10.2 20a2 2 0 0 0 3.6 0"/>',
    servidor: '<rect x="3.5" y="3.5" width="17" height="7" rx="2"/><rect x="3.5" y="13.5" width="17" height="7" rx="2"/><path d="M7.5 7h.01M7.5 17h.01M11 7h5.5M11 17h5.5"/>',
    codigo: '<path d="M8 7l-5 5 5 5M16 7l5 5-5 5"/><path d="M13.5 4.5l-3 15"/>',
    cohete: '<path d="M12 2.5c3.2 2.2 5 6 5 10l-1.8 3.5H8.8L7 12.5c0-4 1.8-7.8 5-10z"/><circle cx="12" cy="10" r="2"/><path d="M8.8 16l-2.3 3.5M15.2 16l2.3 3.5M12 16v5"/>',
    refrescar: '<path d="M20 11.5A8 8 0 0 0 6 6.3L4 8.5"/><path d="M4 4v4.5h4.5"/><path d="M4 12.5a8 8 0 0 0 14 5.2l2-2.2"/><path d="M20 20v-4.5h-4.5"/>',
    rayo: '<path d="M13 2.5L4.5 13.5H11L10 21.5l8.5-11H12z"/>',
    chispa: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 15.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z"/>',
    capas: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 12.5l9 5 9-5"/><path d="M3 16.5l9 5 9-5"/>',
    manos: '<path d="M7.5 11.5l3-3a2.1 2.1 0 0 1 3 0l3 3"/><path d="M2.5 12.5l4-4.5 3 2.5"/><path d="M21.5 12.5l-4-4.5-3 2.5"/><path d="M6.5 13l4.5 4.5a1.8 1.8 0 0 0 2.5 0L18 13"/>',
    soporte: '<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="2.5" y="13.5" width="4" height="6" rx="1.5"/><rect x="17.5" y="13.5" width="4" height="6" rx="1.5"/><path d="M19.5 19.5a4 4 0 0 1-4 2.5H13"/>',
    telefono: '<rect x="6.5" y="2.5" width="11" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
    alcohol: '<path d="M9 2.5h6M10 2.5v4.5L7.5 11a3 3 0 0 0-.5 1.7V20a1.5 1.5 0 0 0 1.5 1.5h7A1.5 1.5 0 0 0 17 20v-7.3a3 3 0 0 0-.5-1.7L14 7V2.5"/><path d="M7 15h10"/>',
    conducta: '<circle cx="10" cy="8" r="4"/><path d="M3 20.5a7 7 0 0 1 11-5.8"/><path d="M17 15l4 4M21 15l-4 4"/>',
    cono: '<path d="M10.2 3.5h3.6L19 19H5z"/><path d="M8.3 10h7.4M6.7 14.5h10.6"/><path d="M3 21h18"/>',
    llave: '<path d="M14.5 6.5a4 4 0 0 0 5 5l-1.8-1.8-1.5.3.3-1.5-1.8-1.8z"/><path d="M14.5 6.5L4 17a2.1 2.1 0 0 0 3 3l10.5-10.5"/>',
    herramienta: '<path d="M14 4l6 6-2.5 2.5-6-6z"/><path d="M12.5 7.5L4 16v4h4l8.5-8.5"/>',
    permiso: '<rect x="5" y="4" width="14" height="17.5" rx="2"/><path d="M9 2.5h6v3H9z"/><path d="M9 13l2 2 4-4"/>',
    mas: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
    entrada: '<path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4"/><path d="M10 16.5l4.5-4.5L10 7.5"/><path d="M14.5 12H3.5"/>',
    salida: '<path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4"/><path d="M15.5 16.5L20 12l-4.5-4.5"/><path d="M20 12H9"/>',
    descargar: '<path d="M12 3.5v12M7 11l5 5 5-5"/><path d="M4 19.5h16"/>',
    correo: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3.5 6.5L12 13l8.5-6.5"/>',
    mensaje: '<path d="M4 18.5V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H8z"/><path d="M8 9h8M8 12.5h5"/>',
    ojo: '<path d="M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7z"/><circle cx="12" cy="12" r="3"/>',
    camara: '<path d="M4 7.5h3.2L9 5h6l1.8 2.5H20a1.5 1.5 0 0 1 1.5 1.5v9.5A1.5 1.5 0 0 1 20 20H4a1.5 1.5 0 0 1-1.5-1.5V9A1.5 1.5 0 0 1 4 7.5z"/><circle cx="12" cy="13.3" r="3.6"/>',
    ubicacion: '<path d="M12 21.5s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="9.5" r="2.5"/>',
    play: '<path d="M7 4.5v15l12.5-7.5z"/>',
    pausa: '<path d="M8.5 5v14M15.5 5v14"/>',
    flecha: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    inicio: '<path d="M3.5 11L12 4l8.5 7"/><path d="M5.5 9.5V20h13V9.5"/><path d="M10 20v-5.5h4V20"/>',
    nube: '<path d="M7 18.5a4.5 4.5 0 0 1-.5-9 6 6 0 0 1 11.5 1.5 3.8 3.8 0 0 1-.5 7.5z"/>',
    sinred: '<path d="M2.5 8.5a14 14 0 0 1 19 0M6 12.5a9 9 0 0 1 12 0M9.5 16.2a4 4 0 0 1 5 0"/><path d="M12 20h.01"/><path d="M3 3l18 18"/>',
    huella: '<path d="M7 9.5a5 5 0 0 1 10 0c0 4-1 7-2.5 9.5"/><path d="M10 11a2 2 0 0 1 4 0c0 3.5-.7 6.3-2 9"/><path d="M4.5 13.5c.3-3 .5-6 3-8.3A7.5 7.5 0 0 1 19.5 10c0 2.4-.3 4.8-1 7"/><path d="M8.5 20c.9-1.8 1.4-4 1.5-6"/>',
    excel: '<path d="M13 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9z"/><path d="M13 3v6h6"/><path d="M8.5 12.5l4 5M12.5 12.5l-4 5"/>',
    medalla: '<circle cx="12" cy="9" r="6"/><path d="M8.5 13.8L7 21.5l5-2.8 5 2.8-1.5-7.7"/><path d="M9.7 9l1.6 1.6 3-3"/>',
    filtro: '<path d="M3.5 5h17l-6.8 8.2V19l-3.4 1.8v-7.6z"/>',
    termometro: '<path d="M10 14.8V5a2 2 0 0 1 4 0v9.8a4 4 0 1 1-4 0z"/><path d="M12 9v7.5"/>',
    cerrar: '<path d="M6 6l12 12M18 6L6 18"/>',
    lista: '<path d="M9 6.5h11M9 12h11M9 17.5h11"/><path d="M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01"/>',
    enlace: '<path d="M10 14a4.5 4.5 0 0 0 6.4.4l3-3a4.5 4.5 0 0 0-6.4-6.4l-1.7 1.7"/><path d="M14 10a4.5 4.5 0 0 0-6.4-.4l-3 3a4.5 4.5 0 0 0 6.4 6.4l1.7-1.7"/>',
    // Identificación oficial (INE, licencia): la tarjeta con la foto y sus renglones
    credencial: '<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><circle cx="8" cy="11" r="2.2"/><path d="M4.8 16.2a3.4 3.4 0 0 1 6.4 0"/><path d="M13.5 9.5h5M13.5 12.5h5M13.5 15.5h3"/>',
    // Verificación del rostro: la fotografía registrada de la persona (un retrato vertical con su busto; no es el símbolo de ninguna marca)
    rostro: '<rect x="4" y="2.5" width="16" height="19" rx="3.5"/><circle cx="12" cy="9.6" r="3.4"/><path d="M6.8 21.5c.3-3.6 2.4-6.2 5.2-6.2s4.9 2.6 5.2 6.2"/>',
    // Trabajos en altura
    escalera: '<path d="M7 2.5v19M17 2.5v19"/><path d="M7 6.5h10M7 11h10M7 15.5h10M7 20h10"/>',
    // Espacio confinado: el tanque con su boca y la flecha que entra
    confinado: '<ellipse cx="12" cy="6" rx="7" ry="2.5"/><path d="M5 6v12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V6"/><path d="M12 10v6.5M9.3 13.8L12 16.5l2.7-2.7"/>',
    // Trabajo en caliente (soldadura, corte)
    fuego: '<path d="M12 21.5c-3.9 0-6.5-2.6-6.5-6.1 0-3.4 2.4-5.4 3.6-8.4.4 1.8 1.4 3 2.6 3.4-.3-3 .9-5.8 3.3-7.9.2 3.6 3.5 6.1 3.5 10.9 0 4.6-2.7 8.1-6.5 8.1z"/><path d="M12 21.5c-1.7 0-2.8-1.2-2.8-2.8 0-1.8 1.4-2.6 2-4.2.9 1 2.4 1.9 2.4 3.9 0 1.7-.6 3.1-1.6 3.1z"/>',
    // Antidoping (la muestra)
    gota: '<path d="M12 2.8s6.5 7.2 6.5 11.7a6.5 6.5 0 0 1-13 0C5.5 10 12 2.8 12 2.8z"/><path d="M9 15.2a3 3 0 0 0 3 3"/>',
    // Izaje (grúa con su gancho)
    grua: '<path d="M8 21V2.5M5 21h6"/><path d="M3.5 5.5h17"/><path d="M8 2.5l12.5 3M8 2.5L3.5 5.5"/><path d="M17 5.5V11"/><path d="M17 11a2 2 0 1 1-2 2"/>',
    // Compartir (la caja con la flecha hacia arriba, como en el teléfono)
    compartir: '<path d="M12 3.5v11"/><path d="M8 7.5l4-4 4 4"/><path d="M8.5 10.5H7A2 2 0 0 0 5 12.5v6.5A2 2 0 0 0 7 21h10a2 2 0 0 0 2-2v-6.5a2 2 0 0 0-2-2h-1.5"/>'
  };
  RD.ICONOS = P;
  RD.I = function (n, t, cls) {
    const s = t || 20;
    return '<svg class="ic' + (cls ? ' ' + cls : '') + '" width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + (P[n] || P.info) + '</svg>';
  };
})(typeof window !== 'undefined' ? window : globalThis);
