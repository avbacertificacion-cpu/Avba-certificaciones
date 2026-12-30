// Un «Gemini» de PRUEBA (api/Gemini.php con GEMINI_URL, sólo con MODO_PRUEBAS): responde los modelos y lo que se le diga en «respuesta».
// Guarda cada petición para revisar qué se manda (y qué no). Nada sale de esta computadora.
import http from 'node:http';

export async function geminiFalso({ puerto, clave = 'clave-gemini-de-prueba-0001' }) {
  const g = { clave, peticiones: [], modelos: ['gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.8-flash-preview-11-2026', 'gemini-3.8-flash', 'gemini-3.8-pro', 'gemini-3.8-flash-tts', 'text-embedding-005'],
              respuesta: {}, fallar: [], sinEsquema: false, espera: 0, uso: null,
              ciegos: [], sinCuota: [], nombres: {}, paginas: 0 };   // ciegos: contestan pero no leen la foto; sinCuota: 429 (sin la versión de paga)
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
      const f = g.fallar.shift();
      if (f) return err(f, f === 429 ? 'RESOURCE_EXHAUSTED' : f === 503 ? 'UNAVAILABLE' : 'INVALID_ARGUMENT', 'fallo de prueba');
      if (g.sinEsquema && cuerpo.generationConfig && cuerpo.generationConfig.responseSchema) return err(400, 'INVALID_ARGUMENT', 'Unknown name responseSchema');
      const conHojas = cuerpo.contents[0].parts.some(p => p.inline_data);
      const ejemplo = cuerpo.contents[0].parts.some(p => /documento de ejemplo/.test(p.text || ''));
      const t = !conHojas ? 'OK' : ejemplo ? JSON.stringify(g.ciegos.includes(decodeURIComponent(m[1])) ? { folio: '', fecha: '' } : { folio: '4827', fecha: '15/12/2026' }) : typeof g.respuesta === 'string' ? g.respuesta : JSON.stringify(g.respuesta);
      di(200, { candidates: [{ content: { role: 'model', parts: [{ text: 'pensando…', thought: true }, { text: t }] }, finishReason: 'STOP' }], usageMetadata: g.uso || { totalTokenCount: 1234 } });
    });
  });
  await new Promise(x => srv.listen(puerto, '127.0.0.1', x));
  g.cerrar = () => new Promise(x => srv.close(x));
  return g;
}
/** Lo que contestaría de un documento sin nada raro; con «cambios» encima */
export const bien = (cambios = {}) => Object.assign({ es_lo_pedido: 'si', que_es: 'Documento', legible: 'si', completo: 'si', titular: '', curp: '', nss: '', rfc: '', fecha_documento: '', fecha_vencimiento: '',
  resultado: 'no_aplica', resultado_texto: '', firmado: 'si', observaciones: [] }, cambios);
