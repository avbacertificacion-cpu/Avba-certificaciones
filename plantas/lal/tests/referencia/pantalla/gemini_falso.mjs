// Un «Gemini» de PRUEBA (api/Gemini.php con GEMINI_URL, sólo con MODO_PRUEBAS): responde los modelos y lo que se le diga en «respuesta».
// Guarda cada petición para revisar qué se manda (y qué no). Nada sale de esta computadora.
// «respuesta» puede ser también una función (modelo, cuerpo) → lo que contesta ESE modelo (el económico se salta a alguien y el preciso no), y «uso» otra: (modelo, cuerpo, texto) → lo que cobra.
import http from 'node:http';

export async function geminiFalso({ puerto, clave = 'clave-gemini-de-prueba-0001' }) {
  const g = { clave, peticiones: [], modelos: ['gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.8-flash-preview-11-2026', 'gemini-3.8-flash', 'gemini-3.8-pro', 'gemini-3.8-flash-tts', 'text-embedding-005'],
              respuesta: {}, fallar: [], sinEsquema: false, espera: 0, uso: null,
              ciegos: [], sinCuota: [], sinOpciones: [], sinLista: false, cuelga: {}, nombres: {}, paginas: 0 };   // sinLista: 500 al pedir los modelos; cuelga: {modelo: ms} corta la conexión a los ms, sin contestar; ciegos: contestan pero no leen la foto; sinCuota: 429 (sin la versión de paga); sinOpciones: no aceptan cuánto pensar ni el detalle (400)
  const srv = http.createServer((q, r) => {
    let b = '';
    q.on('data', d => b += d);
    q.on('end', async () => {
      const u = new URL(q.url, 'http://x'), di = (c, o) => { r.writeHead(c, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(o)); };
      const err = (c, st, m) => di(c, { error: { code: c, status: st, message: m } });
      const cuerpo = b ? JSON.parse(b) : null;
      g.peticiones.push({ metodo: q.method, url: q.url, clave: q.headers['x-goog-api-key'] || '', cuerpo });
      if (q.headers['x-goog-api-key'] !== g.clave) return err(400, 'INVALID_ARGUMENT', 'API key not valid. Please pass a valid API key.');
      if (u.pathname === '/v1beta/models') {
        if (g.sinLista) return err(500, 'INTERNAL', 'Internal error');
        const todos = g.modelos.map(n => ({ name: 'models/' + n, displayName: g.nombres[n] || n.replace(/-/g, ' ').replace(/\b[a-z]/g, x => x.toUpperCase()), description: 'Modelo de prueba ' + n, inputTokenLimit: 1048576,
          supportedGenerationMethods: n.includes('embedding') ? ['embedContent'] : ['generateContent', 'countTokens'] }));
        const i = +(u.searchParams.get('pageToken') || 0), n = g.paginas || todos.length;
        return di(200, Object.assign({ models: todos.slice(i, i + n) }, i + n < todos.length ? { nextPageToken: String(i + n) } : {}));
      }
      const m = /^\/v1beta\/models\/([^:]+):generateContent$/.exec(u.pathname);
      if (!m) return err(404, 'NOT_FOUND', 'no');
      if (!g.modelos.includes(decodeURIComponent(m[1]))) return err(404, 'NOT_FOUND', 'models/' + m[1] + ' is not found');
      if (g.sinCuota.includes(decodeURIComponent(m[1]))) return err(429, 'RESOURCE_EXHAUSTED', 'You exceeded your current quota');
      if (g.espera) await new Promise(x => setTimeout(x, g.espera));
      if (g.cuelga[decodeURIComponent(m[1])]) { await new Promise(x => setTimeout(x, g.cuelga[decodeURIComponent(m[1])])); return q.socket.destroy(); }
      const f = g.fallar.shift();
      if (f) return err(f, f === 429 ? 'RESOURCE_EXHAUSTED' : f === 503 ? 'UNAVAILABLE' : 'INVALID_ARGUMENT', 'fallo de prueba');
      const modelo = decodeURIComponent(m[1]), gc = cuerpo.generationConfig || {};
      if (g.sinOpciones.includes(modelo) && (gc.thinkingConfig || gc.mediaResolution)) return err(400, 'INVALID_ARGUMENT', 'Thinking level is not supported for this model.');
      if (g.sinEsquema && gc.responseSchema) return err(400, 'INVALID_ARGUMENT', 'Unknown name responseSchema');
      const conHojas = cuerpo.contents[0].parts.some(p => p.inline_data);
      const ejemplo = cuerpo.contents[0].parts.some(p => /documento de ejemplo/.test(p.text || ''));
      const resp = ejemplo || !conHojas ? null : typeof g.respuesta === 'function' ? g.respuesta(modelo, cuerpo) : g.respuesta;
      const t = !conHojas ? 'OK' : ejemplo ? JSON.stringify(g.ciegos.includes(modelo) ? { folio: '', fecha: '' } : { folio: '4827', fecha: '15/12/2026' }) : typeof resp === 'string' ? resp : JSON.stringify(resp);
      const corta = gc.maxOutputTokens && t.length / 2.2 > gc.maxOutputTokens;      // llegó al tope: la respuesta sale cortada
      const sale = corta ? t.slice(0, gc.maxOutputTokens * 2.2) : t;      // y se cobra sólo hasta ahí
      di(200, { candidates: [{ content: { role: 'model', parts: [{ text: 'pensando…', thought: true }, { text: sale }] }, finishReason: corta ? 'MAX_TOKENS' : 'STOP' }], usageMetadata: (typeof g.uso === 'function' ? g.uso(modelo, cuerpo, sale) : g.uso) || { totalTokenCount: 1234 } });
    });
  });
  await new Promise(x => srv.listen(puerto, '127.0.0.1', x));
  g.cerrar = () => new Promise(x => srv.close(x));
  return g;
}
/** Lo que se le mandó a leer (sin las pruebas del modelo): [{modelo, lista (¿pidió nombres?), sola (¿sólo la lista?), piensa, detalle}…] */
export const leidas = g => g.peticiones.filter(p => /generateContent/.test(p.url) && !/documento de ejemplo/.test(JSON.stringify(p.cuerpo.contents[0].parts.filter(x => x.text)))).map(p => {
  const gc = p.cuerpo.generationConfig || {}, q = JSON.stringify(p.cuerpo.contents[0].parts.filter(x => x.text));
  return { modelo: /models\/([^:]+):/.exec(p.url)[1], lista: /- personas: /.test(q), sola: /sólo con un objeto JSON con este campo/.test(q), piensa: (gc.thinkingConfig || {}).thinkingLevel || '', detalle: (gc.mediaResolution || '').replace('MEDIA_RESOLUTION_', '').toLowerCase(), forma: !!gc.responseSchema };
});
/**
 * Lo que cobraría Google, según sus reglas (dic 2026): 1,120 por foto, 560 por hoja de PDF (280 con poco detalle, 1,120 con mucho), el texto que se le escribe y lo que contesta. Medido el 29/12/2026: el SUA de
 * 300 personas contestó 10,196 tokens, unas 2.2 letras por token. «hojas»: cuántas trae el PDF
 */
export const comoCobra = (hojas = 1) => (modelo, cuerpo, texto) => {
  const d = (cuerpo.generationConfig || {}).mediaResolution || '', partes = cuerpo.contents[0].parts;
  const e = partes.reduce((a, p) => a + (p.inline_data ? (/pdf/.test(p.inline_data.mime_type) ? hojas * (/LOW/.test(d) ? 280 : /HIGH/.test(d) ? 1120 : 560) : 1120) : (p.text || '').length / 4), 0) + ((((cuerpo.systemInstruction || {}).parts || [])[0] || {}).text || '').length / 4;
  const s = texto.length / 2.2; return { promptTokenCount: Math.round(e), candidatesTokenCount: Math.round(s), thoughtsTokenCount: 0, totalTokenCount: Math.round(e + s) };
};
/** Lo que contestaría de un documento sin nada raro; con «cambios» encima */
export const bien = (cambios = {}) => Object.assign({ es_lo_pedido: 'si', que_es: 'Documento', legible: 'si', completo: 'si', titular: '', curp: '', nss: '', rfc: '', fecha_documento: '', fecha_vencimiento: '',
  resultado: 'no_aplica', resultado_texto: '', firmado: 'si', observaciones: [] }, cambios);
