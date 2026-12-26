/**
 * AVBA Certificaciones — Motor de guardado offline
 *
 * Dos piezas:
 *  1. Borradores: autoguarda el formulario en curso (uno por tipo) en
 *     IndexedDB, para que un cierre accidental de la app/pestaña o un
 *     reinicio del teléfono no pierda el avance.
 *  2. Cola de pendientes: si al enviar no hay conexión, el envío completo
 *     se guarda en IndexedDB y se reintenta automáticamente en cuanto
 *     vuelve la señal — el inspector no tiene que repetir nada.
 *     Si el servidor contesta pero RECHAZA el envío (un dato que no pasa la
 *     validación), reintentarlo no sirve de nada: se marca como rechazado,
 *     con el mensaje del servidor, y deja de reintentarse hasta que el
 *     inspector lo corrija o lo descarte. Antes se quedaba en la cola y se
 *     reenviaba cada 45 s para siempre, sin que nadie se enterara.
 *
 * Sin dependencias externas. Degrada de forma segura si IndexedDB no
 * está disponible (los métodos devuelven null/false/[] en vez de tronar).
 */
const AvbaOffline = (() => {
  const DB_NAME    = 'avba_offline';
  const DB_VERSION = 1;
  const ST_DRAFTS  = 'drafts';
  const ST_PENDING = 'pending';

  let dbPromise = null;

  function abrirDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) { reject(new Error('IndexedDB no disponible')); return; }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(ST_DRAFTS)) {
          db.createObjectStore(ST_DRAFTS, { keyPath: 'tipo' });
        }
        if (!db.objectStoreNames.contains(ST_PENDING)) {
          const st = db.createObjectStore(ST_PENDING, { keyPath: 'id' });
          st.createIndex('tipo', 'tipo', { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror   = () => reject(req.error);
    });
    return dbPromise;
  }

  async function store(nombre, modo) {
    const db = await abrirDB();
    return db.transaction(nombre, modo).objectStore(nombre);
  }

  function prom(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror   = () => reject(req.error);
    });
  }

  /* Lo escrito sólo está a salvo cuando la transacción termina. La cuota llena
     (un borrador o un envío con muchas fotos) se avisa al confirmarla, no en la
     petición: antes se daba por guardado algo que el teléfono había descartado,
     y quien llamaba borraba la otra copia (el borrador, o la entrada de la cola). */
  async function escribir(nombre, operacion) {
    const db = await abrirDB();
    const tx = db.transaction(nombre, 'readwrite');
    const fin = new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror    = () => reject(tx.error);
      tx.onabort    = () => reject(tx.error || new Error('Transacción cancelada'));
    });
    operacion(tx.objectStore(nombre));
    await fin;
  }

  function uid() {
    return Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 9);
  }

  /* Espera antes de volver a intentar un envío que el servidor no pudo
     atender (error 5xx, respuesta que no es JSON, error interno marcado como
     reintentable): 1, 2, 4… minutos, hasta media hora. La falta de señal no
     cuenta aquí: ésa se reintenta en cuanto vuelve. */
  function espera(intentos) {
    return Math.min(30 * 60000, 60000 * Math.pow(2, Math.max(0, intentos - 1)));
  }

  const esRechazado = x => x && x.estado === 'rechazado';

  /* Tiempo límite de cada envío de la cola. Sin él, un POST que conecta y no
     contesta (señal móvil que «está» pero no pasa nada) dejaba tomado el
     candado de abajo y la cola no volvía a salir hasta recargar la app. Son
     2 minutos más uno por cada 16 KB del envío: con fotos y señal mala una
     inspección tarda en subir, y cortarla a media subida la dejaría sin salir
     nunca por esa señal. Vencido, cuenta como falta de señal: se queda en la
     cola y se reintenta; si el servidor sí la guardó, el id_envio hace que el
     reintento reciba el mismo folio en vez de registrarla otra vez. */
  const TIEMPO_BASE    = 120000;
  const BYTES_POR_SEG  = 16384;
  const TIEMPO_MAXIMO  = 15 * 60000;
  const MARGEN_CANDADO = 60000;
  function tiempoEnvio(cuerpo) {
    return Math.min(TIEMPO_MAXIMO, TIEMPO_BASE + Math.ceil((cuerpo || '').length / BYTES_POR_SEG) * 1000);
  }

  // Una sola pasada a la vez: el reintento periódico, el evento 'online' y el
  // botón «Reintentar ahora» podían mandar el mismo envío dos veces a la par.
  // El candado vence (candadoVence): si la pasada se queda colgada en algo que
  // el tiempo límite no alcanza (un navegador sin AbortController, una base
  // que no contesta), la siguiente ya no la espera. La colgada, si despierta,
  // ve que dejó de ser la vigente (pasada) y no vuelve a tocar la cola.
  let procesando   = false;
  let candadoVence = 0;
  let pasada       = 0;

  return {
    // ── Borrador en curso (uno por tipo de formulario) ──────────────
    /** true sólo si el borrador quedó guardado de verdad (ver escribir). */
    async guardarBorrador(tipo, data) {
      try {
        await escribir(ST_DRAFTS, s => s.put({ tipo, data, actualizado: Date.now() }));
        return true;
      } catch (e) { console.warn('[AvbaOffline] guardarBorrador:', e); return false; }
    },
    async obtenerBorrador(tipo) {
      try {
        const s = await store(ST_DRAFTS, 'readonly');
        const row = await prom(s.get(tipo));
        return row ? row.data : null;
      } catch (e) { console.warn('[AvbaOffline] obtenerBorrador:', e); return null; }
    },
    async borrarBorrador(tipo) {
      try {
        const s = await store(ST_DRAFTS, 'readwrite');
        await prom(s.delete(tipo));
      } catch (e) { console.warn('[AvbaOffline] borrarBorrador:', e); }
    },

    // ── Cola de envíos pendientes (varios, se procesan en orden) ────
    async encolar(tipo, url, body) {
      const id = uid();
      try {
        // Quien llama borra el borrador en cuanto esto responde: tiene que
        // haber quedado escrito de verdad (ver escribir).
        await escribir(ST_PENDING, s => s.put({ id, tipo, url, body, creado: Date.now(), intentos: 0 }));
        return id;
      } catch (e) { console.warn('[AvbaOffline] encolar:', e); return null; }
    },
    /** Todo lo que hay en la cola del tipo, rechazados incluidos. */
    async listarPendientes(tipo) {
      try {
        const s = await store(ST_PENDING, 'readonly');
        const all = await prom(s.getAll());
        return tipo ? all.filter(x => x.tipo === tipo) : all;
      } catch (e) { console.warn('[AvbaOffline] listarPendientes:', e); return []; }
    },
    /** Los que el servidor rechazó: esperan a que el inspector los corrija o descarte. */
    async listarRechazados(tipo) {
      return (await this.listarPendientes(tipo)).filter(esRechazado);
    },
    /** Cuántos siguen por enviarse solos (los rechazados no cuentan). */
    async contarPendientes(tipo) {
      const items = await this.listarPendientes(tipo);
      return items.filter(x => !esRechazado(x)).length;
    },
    async eliminarPendiente(id) {
      try {
        const s = await store(ST_PENDING, 'readwrite');
        await prom(s.delete(id));
      } catch (e) { console.warn('[AvbaOffline] eliminarPendiente:', e); }
    },
    async actualizarPendiente(item) {
      try {
        await escribir(ST_PENDING, s => s.put(item));
        return true;
      } catch (e) { console.warn('[AvbaOffline] actualizarPendiente:', e); return false; }
    },

    /**
     * Intenta enviar cada pendiente del tipo indicado, en orden.
     * onItem(item, status, data) se llama por cada intento:
     *   status = 'ok'        → se envió y se quitó de la cola
     *   status = 'rechazado' → el servidor contestó que los datos no pasan
     *                          (status 'error'): se marca, se guarda su mensaje
     *                          y ya no se reintenta solo
     *   status = 'error'     → el servidor no pudo atenderlo (5xx, respuesta que
     *                          no es JSON o error interno reintentable): se
     *                          reintenta más tarde, cada vez más espaciado
     *   status = 'network'   → sigue sin haber conexión (o el servidor no
     *                          contestó dentro del tiempo límite); se detiene el resto
     * opciones.forzar: no respetar la espera entre reintentos (botón «Reintentar ahora»).
     * Devuelve cuántos se enviaron con éxito.
     */
    async procesarPendientes(tipo, onItem, opciones) {
      if (procesando && Date.now() < candadoVence) return 0;
      if (procesando) console.warn('[AvbaOffline] la pasada anterior dejó de responder; se sigue sin ella');
      procesando   = true;
      candadoVence = Date.now() + MARGEN_CANDADO;
      const mia     = ++pasada;
      const vigente = () => mia === pasada;
      const forzar = !!(opciones && opciones.forzar);
      let enviados = 0;
      try {
        const items = (await this.listarPendientes(tipo)).filter(x => !esRechazado(x));
        for (const item of items) {
          if (!vigente()) break;   // otra pasada tomó el candado: ella sigue
          if (!forzar && item.proximo && item.proximo > Date.now()) continue;
          let resp, data = null;
          // Con el token de la sesión de AHORA: el guardado pudo capturarse
          // con uno que ya venció (en campo, sin señal, pasan horas).
          let tk = '';
          try { tk = (JSON.parse(localStorage.getItem('avba_session') || '{}') || {}).token || ''; } catch (_) {}
          const cuerpo = Object.assign({}, item.body);
          if (tk) cuerpo.token = tk;
          const texto  = JSON.stringify(cuerpo);
          const limite = tiempoEnvio(texto);
          const ctrl   = (typeof AbortController === 'function') ? new AbortController() : null;
          const reloj  = ctrl ? setTimeout(() => ctrl.abort(), limite) : null;
          candadoVence = Date.now() + limite + MARGEN_CANDADO;
          try {
            const init = {
              method:  'POST',
              headers: Object.assign({ 'Content-Type': 'text/plain' }, tk ? { 'Authorization': 'Bearer ' + tk, 'X-Token': tk } : {}),
              body:    texto
            };
            if (ctrl) init.signal = ctrl.signal;
            resp = await fetch(item.url, init);
            // La respuesta también se lee dentro del tiempo límite: un servidor
            // que manda la cabecera y se queda callado atoraba igual. Un cuerpo
            // que no es JSON sigue siendo falla del servidor (data = null).
            if (resp.status !== 401) {
              data = await resp.json().catch(e => { if (ctrl && ctrl.signal.aborted) throw e; return null; });
            }
          } catch (netErr) {
            if (reloj) clearTimeout(reloj);
            if (!vigente()) break;
            const motivo = (ctrl && ctrl.signal.aborted)
              ? new Error('El servidor no contestó a tiempo; se reintentará.') : netErr;
            // Lo que la detiene ahora es la señal: la falla del servidor de un
            // intento anterior ya no aplica (la pantalla la menciona aparte).
            if (item.ultimo_error) { delete item.ultimo_error; await this.actualizarPendiente(item); }
            if (onItem) onItem(item, 'network', motivo);
            break;
          }
          if (reloj) clearTimeout(reloj);
          if (vigente()) candadoVence = Date.now() + MARGEN_CANDADO;
          else {
            // Otra pasada tomó el candado mientras ésta esperaba. Si el envío
            // sí entró se quita de la cola (el servidor ya lo tiene); lo demás
            // lo decide la pasada vigente.
            if (data && data.status === 'success') {
              await this.eliminarPendiente(item.id);
              enviados++;
              if (onItem) onItem(item, 'ok', data);
            }
            break;
          }
          if (resp.status === 401) {
            // Sesión vencida: se queda en la cola y se envía al volver a entrar
            if (item.ultimo_error) { delete item.ultimo_error; await this.actualizarPendiente(item); }
            if (onItem) onItem(item, 'network', new Error('Sesión vencida'));
            break;
          }
          if (data && data.status === 'success') {
            await this.eliminarPendiente(item.id);
            enviados++;
            if (onItem) onItem(item, 'ok', data);
            continue;
          }
          item.intentos = (item.intentos || 0) + 1;
          // 408/425/429 (tiempo agotado, demasiadas peticiones) son de paso aunque sean 4xx.
          const dePaso = resp.status >= 500 || [408, 425, 429].includes(resp.status);
          if (!dePaso && data && data.status === 'error' && !data.reintentable) {
            // El servidor sí lo leyó y dijo que no: repetirlo daría lo mismo.
            item.estado       = 'rechazado';
            item.mensaje      = String(data.message || 'El servidor rechazó el envío.');
            item.rechazado_en = Date.now();
            await this.actualizarPendiente(item);
            if (onItem) onItem(item, 'rechazado', data);
            continue;
          }
          // Falla del servidor, no de los datos: se vuelve a intentar más tarde.
          item.proximo      = Date.now() + espera(item.intentos);
          item.ultimo_error = (data && data.message) ? String(data.message) : ('HTTP ' + resp.status);
          await this.actualizarPendiente(item);
          if (onItem) onItem(item, 'error', data);
          break;   // si el servidor está fallando, los demás también fallarían
        }
      } finally {
        // Sólo suelta el candado quien todavía lo tiene: una pasada que se
        // colgó y despierta tarde no deja entrar a otra junto a la vigente.
        if (vigente()) procesando = false;
      }
      return enviados;
    }
  };
})();
window.AvbaOffline = AvbaOffline;
