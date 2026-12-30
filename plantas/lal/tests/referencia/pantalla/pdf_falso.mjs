// PDF inventados para probar lo que lee la plataforma sola (api/LectorPdf.php, cuidado 73): el SUA como lo exporta el programa del IMSS (letras de verdad, cada texto en su lugar, comprimido) y uno escaneado
// (sólo una imagen, sin letras). Sin librerías. Nada es de nadie.
import zlib from 'node:zlib';
const lat = t => Buffer.from(t, 'latin1'), num = x => String(Math.round(x * 1000) / 1000);
/** objetos: [texto o {dic, datos}]; el primero es el catálogo */
function arma(objetos) {
  const partes = [lat('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n')], en = []; let n = partes[0].length;
  const mete = b => { partes.push(b); n += b.length; };
  objetos.forEach((o, i) => {
    en.push(n); mete(lat(`${i + 1} 0 obj\n`));
    if (typeof o === 'string') mete(lat(o)); else { mete(lat(`<< ${o.dic} /Length ${o.datos.length} >>\nstream\n`)); mete(o.datos); mete(lat('\nendstream')); }
    mete(lat('\nendobj\n'));
  });
  const x = n; mete(lat(`xref\n0 ${objetos.length + 1}\n0000000000 65535 f \n` + en.map(e => String(e).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<< /Size ${objetos.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`));
  return Buffer.concat(partes);
}
function conHojas(hojas, recursos, extra = []) {
  // 1 catálogo · 2 páginas · 3.. extra (fuentes, imagen) · después cada página con su contenido
  const o = ['<< /Type /Catalog /Pages 2 0 R >>', '', ...extra], kids = [];
  for (const h of hojas) { const p = o.length + 1; kids.push(p + ' 0 R'); o.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 792 612] /Resources ${recursos} /Contents ${p + 1} 0 R >>`, { dic: '/Filter /FlateDecode', datos: zlib.deflateSync(lat(h)) }); }
  o[1] = `<< /Type /Pages /Count ${kids.length} /Kids [${kids.join(' ')}] >>`; return arma(o);
}
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
/** El mes de hace n meses, como lo escribe el SUA («Noviembre-2026»), y una fecha AAAA-MM-DD como «10/dic/2026» */
export const mesDe = (n = 1, hoy = new Date()) => { const d = new Date(hoy.getFullYear(), hoy.getMonth() - n, 15); return MESES[d.getMonth()] + '-' + d.getFullYear(); };
export const diaDe = f => f.slice(8, 10) + '/' + MESES[+f.slice(5, 7) - 1].slice(0, 3).toLowerCase() + '/' + f.slice(0, 4);
/** gente: [[nombre como lo escribe el SUA, nss de 11 números, curp]…]; total: lo que dice «Total de Cotizantes»; fecha: la de proceso, AAAA-MM-DD; pago: con el comprobante de pago al final */
export function pdfSua(gente, { empresa = 'MONTAJES AHORRO DEMO', rfc = 'MAD010203AB1', fecha = new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10), periodo = mesDe(1, new Date(fecha + 'T12:00:00')), total = gente.length, porHoja = 18, pago = true, pagado = fecha, extra = [], pegada = false, otra = null, oculto = null } = {}) {
  const FUENTES = '<< /Font << /F1 3 0 R /F2 4 0 R >> >>', hojas = [], s = 6.5; let h = '', y = 0;
  const t = (x, yy, txt, f = 1) => { h += `BT /F${f} ${s} Tf 1 0 0 1 ${num(x)} ${num(612 - yy)} Tm (${String(txt).replace(/[\\()]/g, '\\$&')}) Tj ET\n`; };
  let quien = [empresa, rfc, 'Y12-34567-10-3']; const nueva = n => {
    h = ''; y = 28; t(300, y, 'INSTITUTO MEXICANO DEL SEGURO SOCIAL', 2); y += 12; t(300, y, 'CÉDULA DE DETERMINACIÓN DE CUOTAS', 2); y += 13;
    t(20, y, 'Registro Patronal:', 2); t(90, y, quien[2]); t(210, y, 'RFC:', 2); t(232, y, quien[1]); t(622, y, 'Período de Proceso:', 2); t(694, y, periodo); y += 8;
    t(20, y, 'Nombre o Razón Social:', 2); t(104, y, quien[0]); t(622, y, 'Fecha de Proceso:', 2); t(694, y, diaDe(fecha)); y += 8; t(20, y, 'Hoja:', 2); t(104, y, n); y += 14;
    t(20, y, 'No. de Seguridad Social', 2); t(110, y, 'N O M B R E', 2); t(290, y, 'RFC/CURP', 2); t(421, y, 'CLAVE DE UBICACIÓN', 2); y += 8; ['Clave', 'Fecha', 'Días', 'S.D.I.', 'Lic.', 'Inc.', 'Aus.', 'Cuota Fija', 'Patronal', 'Obrera'].forEach((c, i) => t(94 + i * 58, y, c, 2)); y += 12;
  };
  if (otra) {      // en el mismo archivo, antes, la cédula de OTRA empresa: { gente, empresa, rfc, registro }
    quien = [otra.empresa, otra.rfc, otra.registro || 'B98-76543-21-0']; nueva(1); for (const [nombre, nss] of otra.gente) { t(20, y, nss.replace(/(\d\d)(\d\d)(\d\d)(\d{4})(\d)/, '$1-$2-$3-$4-$5')); t(110, y, nombre); t(421, y, 'OBRA'); y += 17; }
    t(20, y + 8, 'Total de Cotizantes: ' + otra.gente.length, 2); hojas.push(h); h = ''; quien = [empresa, rfc, 'Y12-34567-10-3'];
  }
  gente.forEach(([nombre, nss, curp = ''], i) => {
    if (i % porHoja === 0) { if (h) hojas.push(h); nueva(hojas.length + 1); }
    t(20, y, nss.replace(/(\d\d)(\d\d)(\d\d)(\d{4})(\d)/, '$1-$2-$3-$4-$5')); t(110, y, nombre); if (curp) t(290, y, curp.slice(0, 10) + 'AB1 / ' + curp); t(421, y, 'OBRA'); y += 8;
    ['', '', '30', '312.45', '0', '0', '0', '512.33', '1,204.10', '98.71'].forEach((c, k) => c && t(94 + k * 58, y, c)); y += 9;
  });
  if (!h) nueva(1);
  if (oculto) { h += '1 g\n'; t(20, y, oculto[1]); t(110, y, oculto[0]); h += '0 g\n'; y += 9; }      // alguien escrito en blanco: por dentro sí está
  y += 8; t(20, y, 'Total de Cotizantes: ' + total, 2); t(200, y, 'Total de Días Cotizados: ' + 30 * gente.length, 2);
  if (pago) { y += 14; t(20, y, 'COMPROBANTE DE PAGO', 2); y += 9; t(20, y, 'Importe pagado: $ 123,456.78'); t(200, y, 'Fecha de pago: ' + diaDe(pagado)); } hojas.push(h);
  for (const l of extra) { h = ''; let yy = 60; for (const x of l) { t(60, yy, x); yy += 14; } hojas.push(h); }      // hojas aparte, en el mismo PDF: [[renglón…]…]
  const f = n => `<< /Type /Font /Subtype /Type1 /BaseFont /${n} /Encoding /WinAnsiEncoding >>`;
  if (pegada) { hojas[hojas.length - 1] += 'q 420 0 0 190 330 20 cm /I1 Do Q\n'; const w = 40, a = 20; return conHojas(hojas, FUENTES.replace(/>>\s*$/, '/XObject << /I1 5 0 R >> >>'), [f('Helvetica'), f('Helvetica-Bold'), { dic: `/Type /XObject /Subtype /Image /Width ${w} /Height ${a} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode`, datos: zlib.deflateSync(Buffer.alloc(w * a, 205)) }]); }      // con una captura pegada
  return conHojas(hojas, FUENTES, [f('Helvetica'), f('Helvetica-Bold')]);
}
/** El comprobante de pago del banco, en su propio PDF con letras */
export function pdfPago({ registro = 'Y1234567103', rfc = '', fecha = new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10), mas = [] } = {}) {
  let h = '', y = 80; for (const x of ['BANCO DE PRUEBA', 'COMPROBANTE DE PAGO SUA', 'Registro patronal: ' + registro, ...(rfc ? ['RFC: ' + rfc] : []), 'Importe pagado: $ 123,456.78', ...(fecha ? ['Fecha de pago: ' + diaDe(fecha)] : []), ...mas, 'Folio de operacion: 998877']) { h += `BT /F1 11 Tf 1 0 0 1 60 ${612 - y} Tm (${x}) Tj ET\n`; y += 22; }
  return conHojas([h], '<< /Font << /F1 3 0 R >> >>', ['<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>']);
}
/** Un PDF escaneado: cada hoja es sólo una imagen */
export function pdfEscaneado(hojas = 1, semilla = 1) {
  const w = 160, a = 120, px = Buffer.alloc(w * a); for (let i = 0; i < px.length; i++) px[i] = 235 + ((i * 7 + semilla * 13) % 17);
  return conHojas(Array.from({ length: hojas }, () => 'q 792 0 0 612 0 0 cm /I1 Do Q'), '<< /XObject << /I1 3 0 R >> >>', [{ dic: `/Type /XObject /Subtype /Image /Width ${w} /Height ${a} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode`, datos: zlib.deflateSync(px) }]);
}
