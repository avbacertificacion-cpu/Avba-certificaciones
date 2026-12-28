// Una hoja de Google de PRUEBA para correr el script que arma base-empresas.html (CODIGO_HOJA; cuidado 54): las funciones de Google que usa,
// sobre una tabla en memoria, y su conexión de verdad con la plataforma. h.filas es la hoja (renglones de textos); h.correr() es una revisión.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import vm from 'node:vm';

const pagina = fs.readFileSync(new URL('../../../base-empresas.html', import.meta.url), 'utf8');
const CODIGO = new Function(pagina.slice(pagina.indexOf('var CODIGO_HOJA = ['), pagina.indexOf("].join('\\n');", pagina.indexOf('var CODIGO_HOJA = [')) + 13) + '\nreturn CODIGO_HOJA;')();
const ANCHO = 5;

export function hojaFalsa({ url, clave, filas, codigo }) {
  const h = { filas: filas.map(r => [...r]), activadores: [], salida: [], envios: 0, maximo: Math.max(filas.length + 20, 40), antesDeEscribir: null, antesDeEnviar: null };
  const llena = r => r.some(x => x !== '');
  const ultimo = () => { for (let i = h.filas.length; i > 0; i--) if (llena(h.filas[i - 1])) return i; return 0; };
  const fila = n => { if (n < 1 || n > h.maximo) throw new Error('Las coordenadas del intervalo están fuera de las dimensiones de la hoja: ' + n); while (h.filas.length < n) h.filas.push(Array(ANCHO).fill('')); return h.filas[n - 1]; };
  const rango = (f, c, nf = 1, nc = 1) => ({
    getDisplayValue: () => String(fila(f)[c - 1] ?? ''),
    getDisplayValues: () => Array.from({ length: nf }, (_, i) => Array.from({ length: nc }, (_, j) => String(fila(f + i)[c - 1 + j] ?? ''))),
    setValue: v => { if (/^[=+]/.test(v)) throw new Error('se escribió una fórmula: ' + v); fila(f)[c - 1] = v; } });
  const hoja = {
    getLastRow: ultimo, getLastColumn: () => ANCHO, getMaxRows: () => h.maximo, getRange: rango, getDataRange: () => rango(1, 1, ultimo(), ANCHO),
    insertRowsAfter: (n, k) => { fila(n); h.filas.splice(n, 0, ...Array.from({ length: k }, () => Array(ANCHO).fill(''))); h.maximo += k; },
    deleteRow: n => { fila(n); h.filas.splice(n - 1, 1); h.maximo--; } };
  const libro = { getSheets: () => [hoja], getUrl: () => 'https://docs.google.com/spreadsheets/d/HOJA_DE_PRUEBA_0123456789/edit' };
  const activador = (fn, tipo) => ({ create: () => { h.activadores.push({ fn, tipo }); } });
  const g = {
    console: { log: x => h.salida.push(x) },
    SpreadsheetApp: { getActiveSpreadsheet: () => libro, flush() {} },
    LockService: { getDocumentLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    ScriptApp: { newTrigger: fn => ({ forSpreadsheet: () => ({ onChange: () => activador(fn, 'cambio'), onOpen: () => activador(fn, 'abrir') }), timeBased: () => ({ everyMinutes: m => activador(fn, m + ' min') }) }),
      getProjectTriggers: () => [...h.activadores], deleteTrigger: t => { h.activadores.splice(h.activadores.indexOf(t), 1); } },
    UrlFetchApp: { fetch: (u, o) => {
      if (h.antesDeEnviar) h.antesDeEnviar(++h.envios); else h.envios++;
      const s = execFileSync('curl', ['-s', '-w', '\n%{http_code}', '-X', 'POST', '-H', 'Content-Type: ' + o.contentType, '--data-binary', '@-', u], { input: o.payload, maxBuffer: 1 << 26 }).toString(), i = s.lastIndexOf('\n');
      if (h.antesDeEscribir) { const f = h.antesDeEscribir; h.antesDeEscribir = null; f(h); }
      return { getResponseCode: () => +s.slice(i + 1), getContentText: () => s.slice(0, i) };
    } } };
  const ctx = vm.createContext(g);
  vm.runInContext(codigo || `var PLATAFORMA = ${JSON.stringify(url)}; var CLAVE = ${JSON.stringify(clave)};\n${CODIGO}`, ctx);
  h.correr = (fn = 'sincronizar') => { h.salida = []; h.envios = 0; vm.runInContext(fn + '()', ctx); return h; };
  h.buscar = n => h.filas.findIndex(r => r[1] === n);
  h.gente = e => { const i = h.filas.findIndex(r => r[0] === 'EMPRESA' && r[1] === e); if (i < 0) return null; const l = []; for (let k = i + 1; k < h.filas.length && h.filas[k][0] !== 'EMPRESA'; k++) if (h.filas[k][1]) l.push(h.filas[k]); return l; };
  return h;
}
