/* ══════════════════════════════════════════════════════════════
   AVBA · Demo de revisión documental — LA «SALA» EN TIEMPO REAL

   Cada demostración es una sala con un código (p. ej. «K7MX»). Todo lo que
   pasa (alta de proveedor, documento subido, revisión, acceso en caseta…)
   es una operación que se manda a sala.php; los demás equipos la reciben en
   1 a 2 segundos (una consulta corta cada 1.5 s con la pantalla a la vista)
   y las pestañas del mismo equipo al momento (BroadcastChannel). Cada equipo
   arma el mismo estado aplicando las mismas operaciones, en el orden del
   servidor, sobre los datos de arranque (RD.D.semilla).

   · S.ops: las que ya tiene el servidor, en su orden.
   · S.pend: las de este equipo (o de otra pestaña) que todavía no llegan;
     se aplican después de las del servidor y se reenvían si no hay señal.

   Sin sala.php (p. ej. el archivo abierto directo) la demostración funciona
   sólo en este equipo («modo local»). Todo lo que se guarda en el navegador
   lleva el prefijo «rdemo_» (la plataforma usa «ca_»: no se mezclan).
   ══════════════════════════════════════════════════════════════ */
(function (G) {
  'use strict';
  const RD = G.RD = G.RD || {};
  const D = RD.D;
  const S = RD.S = { codigo: null, info: null, ops: [], pend: [], E: null, modo: 'servidor', conexion: 'conectando', yo: { quien: 'Invitado', rol: '' } };
  const yo = document.currentScript ? document.currentScript.src : location.href;
  S.BASE = yo.replace(/js\/rd-sala\.js.*$/, '');
  const API = S.BASE + 'sala.php';
  const oyentes = [];
  let canal = null, sondeo = null, enviando = false, ultimaRespuesta = 0, semilla = null, semillaClave = '';

  const ls = {
    get(k) { try { return localStorage.getItem('rdemo_' + k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem('rdemo_' + k, v); return true; } catch (e) { return false; } },
    del(k) { try { localStorage.removeItem('rdemo_' + k); } catch (e) { /* nada */ } }
  };
  S.ls = ls;
  S.dispositivo = ls.get('dispositivo') || (function () { const d = 'd' + Math.random().toString(36).slice(2, 10); ls.set('dispositivo', d); return d; })();
  S.uid = () => (Date.now().toString(36) + Math.random().toString(36).slice(2, 12)).replace(/[^a-z0-9]/gi, '').slice(0, 24);

  async function api(cuerpo) {
    const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo), cache: 'no-store' });
    const j = await r.json().catch(() => ({ ok: false, error: 'Respuesta no válida del servidor' }));
    if (!r.ok || !j.ok) { const e = new Error(j.error || 'Error ' + r.status); e.status = r.status || 0; throw e; }
    return j;
  }
  const localLeer = () => { try { return JSON.parse(ls.get('local_' + S.codigo) || 'null'); } catch (e) { return null; } };
  const localGuardar = d => ls.set('local_' + S.codigo, JSON.stringify(d));

  /* ── Crear, abrir y reiniciar ── */
  /* La sala de PRÁCTICA de la visita guiada (js/rd-tour.js): sólo en este equipo (modo local), con un código «VG» + 5
     (7 caracteres: no choca con las del servidor, de 4, ni con las locales, «L» + 4). No se recuerda como «la sala» de la
     portada: así quien presenta no pierde la suya. Al crear una, se borran las prácticas anteriores de este equipo. */
  S.esPractica = c => /^VG[A-Z0-9]{5}$/.test(String(c || ''));
  S.practica = () => S.esPractica(S.codigo);
  S.nuevaPractica = function (planta) {
    try { for (let k = localStorage.length - 1; k >= 0; k--) { const n = localStorage.key(k); if (n && /^rdemo_local_VG/.test(n)) localStorage.removeItem(n); } } catch (e) { /* nada */ }
    let codigo = 'VG';
    while (codigo.length < 7) codigo += 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)];
    const p = String(planta || '').trim().slice(0, 80) || 'Planta Monterrey (demo)';
    ls.set('local_' + codigo, JSON.stringify({ creada: Date.now(), planta: p, epoca: 1, ops: [], practica: true }));
    return codigo;
  };
  S.crear = async function (planta) {
    try {
      const j = await api({ accion: 'crear', planta });
      ls.set('sala', j.sala);
      return j.sala;
    } catch (e) {
      if (e.status) throw e;
      const codigo = 'L' + Math.random().toString(36).slice(2, 6).toUpperCase().replace(/[^A-Z0-9]/g, 'X');
      ls.set('local_' + codigo, JSON.stringify({ creada: Date.now(), planta: planta || 'Planta Monterrey (demo)', epoca: 1, ops: [] }));
      ls.set('sala', codigo);
      return codigo;
    }
  };
  S.iniciar = async function (codigo) {
    S.codigo = String(codigo || '').toUpperCase();
    S.modo = ls.get('local_' + S.codigo) ? 'local' : 'servidor';
    try { canal = new BroadcastChannel('rdemo-' + S.codigo); canal.onmessage = alMensaje; } catch (e) { canal = null; }
    G.addEventListener('storage', ev => { if (S.modo === 'local' && ev.key === 'rdemo_local_' + S.codigo) cargarTodo().catch(() => {}); });
    await cargarTodo();
    if (!S.practica()) ls.set('sala', S.codigo);
    if (S.modo === 'servidor') {
      programar();
      document.addEventListener('visibilitychange', () => { if (!document.hidden) consultar(); });
      G.addEventListener('online', () => { reenviar(); consultar(); });
    }
    return S.E;
  };
  S.reiniciar = async function (planta) {
    if (S.modo === 'local') {
      const d = localLeer() || {};
      Object.assign(d, { creada: Date.now(), epoca: (d.epoca || 1) + 1, ops: [] }, planta ? { planta } : {});
      localGuardar(d);
    } else await api({ accion: 'reiniciar', sala: S.codigo, planta: planta || '' });
    S.pend = [];
    if (canal) canal.postMessage({ tipo: 'reinicio' });
    await cargarTodo();
  };
  async function cargarTodo() {
    if (S.modo === 'local') {
      const d = localLeer();
      if (!d) { const e = new Error('Esa demostración no está en este equipo'); e.status = 404; throw e; }
      S.info = { creada: d.creada, planta: d.planta, epoca: d.epoca || 1 };
      S.ops = d.ops || [];
      S.conexion = 'local';
    } else {
      const r = await fetch(API + '?sala=' + encodeURIComponent(S.codigo), { cache: 'no-store' }).catch(() => null);
      const j = r ? await r.json().catch(() => ({ ok: false })) : { ok: false };
      if (!r || !r.ok || !j.ok) { const e = new Error(j.error || 'No se pudo abrir la demostración (¿hay internet?)'); e.status = r ? r.status : 0; throw e; }
      S.info = { creada: j.creada, planta: j.planta, epoca: j.epoca };
      S.ops = j.ops || [];
      S.pend = S.pend.filter(p => !S.ops.some(o => o.u === p.u));
      S.conexion = 'en_vivo';
      ultimaRespuesta = Date.now();
    }
    recalcular([]);
  }

  /* ── El estado: datos de arranque + operaciones ── */
  function base() {
    const clave = S.codigo + '|' + S.info.creada + '|' + S.info.planta;
    // porOwner repite los documentos: se guarda sin él (reindexar lo vuelve a armar) y la copia de cada recálculo sale más rápida.
    if (clave !== semillaClave) { semilla = JSON.stringify(Object.assign(D.semilla({ sala: S.codigo, creada: S.info.creada, planta: S.info.planta }), { porOwner: {}, _cacheEmp: {}, _cachePer: {} })); semillaClave = clave; }
    return D.reindexar(JSON.parse(semilla));
  }
  function recalcular(nuevas) {
    const E = base(), vistas = new Set();
    for (const op of S.ops.concat(S.pend)) {
      if (vistas.has(op.u)) continue;
      vistas.add(op.u);
      try { D.aplicar(E, op); } catch (e) { console.warn('Operación no aplicada', op.k, e); }
    }
    S.E = E;
    avisar(nuevas || []);
  }
  function avisar(nuevas, soloConexion) { for (const f of oyentes) { try { f(S.E, nuevas, !!soloConexion); } catch (e) { console.error(e); } } }
  S.alCambiar = f => oyentes.push(f);

  /* ── Mandar una operación ── */
  S.emitir = function (op) {
    op.u = op.u || S.uid();
    op.t = op.t || Date.now();
    op.quien = op.quien || S.yo.quien;
    op.rol = op.rol || S.yo.rol;
    op.dev = S.dispositivo;
    if (S.modo === 'local') {
      const d = localLeer() || { ops: [] };
      d.ops.push(op);
      if (!localGuardar(d)) { S.error && S.error('El navegador ya no tiene espacio para la demostración: reiníciala.'); return op; }
      S.ops = d.ops;
      recalcular([]);
      if (canal) canal.postMessage({ tipo: 'op' });
      return op;
    }
    S.pend.push(op);
    recalcular([]);
    if (canal) canal.postMessage({ tipo: 'op', op });
    reenviar();
    return op;
  };
  async function reenviar() {
    if (enviando) return;
    enviando = true;
    try {
      for (;;) {
        const op = S.pend.find(p => !p._enviada);
        if (!op) break;
        try {
          const { _enviada, ...limpio } = op;
          await api({ accion: 'op', sala: S.codigo, op: limpio });
          op._enviada = true;
          S.conexion = 'en_vivo'; ultimaRespuesta = Date.now();
        } catch (e) {
          if (e.status >= 400 && e.status < 500 && e.status !== 404) {
            S.pend = S.pend.filter(p => p !== op);
            recalcular([]);
            if (S.error) S.error('No se guardó: ' + e.message);
            continue;
          }
          S.conexion = e.status === 404 ? 'no_existe' : 'sin_red';
          avisar([], true);
          setTimeout(reenviar, 4000);
          return;
        }
      }
    } finally { enviando = false; }
    consultar();
  }
  function alMensaje(ev) {
    const m = ev.data || {};
    if (m.tipo === 'reinicio') { S.pend = []; cargarTodo().catch(() => {}); return; }
    if (m.tipo !== 'op') return;
    if (S.modo === 'local') { const d = localLeer(); if (d) { S.ops = d.ops || []; recalcular([]); } return; }
    if (m.op && !S.ops.some(o => o.u === m.op.u) && !S.pend.some(o => o.u === m.op.u)) {
      S.pend.push(Object.assign(m.op, { _enviada: true }));      // la otra pestaña la manda
      recalcular([m.op]);
    }
  }

  /* ── Recibir lo de los demás equipos ── */
  function programar() {
    clearTimeout(sondeo);
    sondeo = setTimeout(async () => { await consultar(); programar(); }, document.hidden ? 8000 : 1500);
  }
  let enCurso = null;
  function consultar() {
    if (enCurso) return enCurso;
    if (S.modo !== 'servidor' || !S.info) return Promise.resolve();
    enCurso = consultarYa().finally(() => { enCurso = null; });
    return enCurso;
  }
  async function consultarYa() {
    try {
      const r = await fetch(API + '?sala=' + encodeURIComponent(S.codigo) + '&desde=' + S.ops.length + '&epoca=' + S.info.epoca, { cache: 'no-store' });
      const j = await r.json().catch(() => ({ ok: false }));
      if (!r.ok || !j.ok) { S.conexion = r.status === 404 ? 'no_existe' : 'sin_red'; avisar([], true); return; }
      const antes = S.conexion;
      S.conexion = 'en_vivo'; ultimaRespuesta = Date.now();
      if (j.epoca !== S.info.epoca || j.creada !== S.info.creada) { S.info = { creada: j.creada, planta: j.planta, epoca: j.epoca }; S.pend = []; }
      const llegaron = j.ops || [];
      const conocidas = new Set(S.ops.map(o => o.u).concat(S.pend.map(o => o.u)));
      const nuevas = llegaron.filter(o => !conocidas.has(o.u));
      S.ops = j.desde === 0 ? llegaron : S.ops.concat(llegaron);
      const pendAntes = S.pend.length;
      S.pend = S.pend.filter(p => !S.ops.some(o => o.u === p.u));
      if (llegaron.length || j.desde === 0 || S.pend.length !== pendAntes) recalcular(nuevas);
      else if (antes !== 'en_vivo') avisar([], true);
    } catch (e) {
      S.conexion = 'sin_red';
      avisar([], true);
    }
  }
  S.consultar = consultar;
  /* Antes de decidir algo importante (la caseta, al leer un QR): pedir lo último a la sala, a lo más «ms».
     Si ya iba una consulta, se espera y se hace otra (la que iba pudo salir antes del último cambio). */
  S.alDia = function (ms) {
    if (S.modo !== 'servidor' || !S.info) return Promise.resolve();
    const paso = (async () => { if (enCurso) await enCurso.catch(() => {}); await consultar(); })();
    return Promise.race([paso, new Promise(ok => setTimeout(ok, ms || 900))]);
  };
  S.segundosSinRespuesta = () => ultimaRespuesta ? Math.round((Date.now() - ultimaRespuesta) / 1000) : null;

  /* ── Fotos reales: se quedan en el equipo (IndexedDB «rdemo») o, si se pide, se comparten con la sala ── */
  let bd = null;
  function abrirBd() {
    if (bd) return bd;
    bd = new Promise((ok, mal) => {
      try {
        const r = indexedDB.open('rdemo', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('img');
        r.onsuccess = () => ok(r.result);
        r.onerror = () => mal(r.error);
      } catch (e) { mal(e); }
    }).catch(() => null);
    return bd;
  }
  const MEM = {};
  S.imgGuardar = async function (id, dataUrl, compartir) {
    MEM[id] = dataUrl;
    const db = await abrirBd();
    if (db) await new Promise(ok => { try { const tx = db.transaction('img', 'readwrite'); tx.objectStore('img').put(dataUrl, id); tx.oncomplete = ok; tx.onerror = ok; } catch (e) { ok(); } });
    if (compartir && S.modo === 'servidor') await api({ accion: 'img', sala: S.codigo, id, data: dataUrl });
  };
  S.imgLeer = async function (id, compartida) {
    if (MEM[id]) return MEM[id];
    const db = await abrirBd();
    if (db) {
      const v = await new Promise(ok => { try { const r = db.transaction('img').objectStore('img').get(id); r.onsuccess = () => ok(r.result || null); r.onerror = () => ok(null); } catch (e) { ok(null); } });
      if (v) { MEM[id] = v; return v; }
    }
    if (compartida && S.modo === 'servidor') return API + '?sala=' + encodeURIComponent(S.codigo) + '&img=' + encodeURIComponent(id);
    return null;
  };
})(window);
