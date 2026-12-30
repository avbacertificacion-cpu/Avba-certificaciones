/* ══════════════════════════════════════════════════════════════
   AVBA Control de Accesos — la BASE LOCAL del equipo

   Pedido del usuario: «al iniciar sesión se debe descargar una base de datos local para que las consultas sean
   rápidas y no dependamos del internet».

   Al iniciar sesión (login.html; desde la otra planta, en su primera página con ?base=1) el equipo baja, con su avance
   a la vista (CA_BASE.preparar), todo lo que consulta la caseta al leer una credencial:
     1) La base del personal: IDs, nombres, empresas, permisos y requisitos de ingreso (PADRON_CAJA → ca_padron).
     2) Los avisos: observaciones, incidencias del último año, personas vetadas, quién tiene fotografía y lo último de
        cada quien (si entró o salió): ACCESOS_ALERTAS_16H → ca_accesos_obs, ca_accesos_fichas, ca_accesos_movs.
     3) Las fotografías (miniaturas) de las personas y de los equipos con permiso, en IndexedDB «ca_base», almacén
        «fotos» ({k, b: Blob}; k = «p:<id>» la de una persona, «pf:<id>» la del pase de un permiso, «pe:<id>» la del
        equipo). Sólo baja las que le faltan al equipo y borra las que ya no se usan.
   Son las MISMAS claves y formatos que usan accesos.html y medico.html (que después los mantienen al día cada minuto,
   bajando sólo lo que cambió): la caseta consulta todo en el equipo, al momento y sin señal. La caseta enseña las fotos
   desde aquí (CA_BASE.urlLocal) y sigue bajando las que falten (CA_BASE.sincronizarFotos). Nada de esto se borra al
   cerrar sesión: es de la planta, no de la cuenta (en CDU, con su prefijo: js/planta.js).
   El SUPERVISOR (supervisor.html, CDU) baja su propia copia, aparte (CURSOS_CAJA → ca_cursos): de cada persona sólo su ID,
   nombre, empresa y cursos DC-3, sin permisos ni la salud; así, en un equipo que usen los dos, una copia no estorba a la otra.
   Con el enlace especial de los supervisores (sin cuenta: api/EnlaceSupervisor.php) la baja la misma pantalla, con la clave
   del enlace (bajarCursos(token, enlace)).
   ══════════════════════════════════════════════════════════════ */
(function () {
  'use strict';
  var API = 'api/index.php';
  var CON_BASE = { ACCESOS: 1, ADMIN: 1, PLANTA: 1, MEDICO: 1, SUPERVISOR: 1 };   // los perfiles que consultan personas
  var CON_AVISOS = { ACCESOS: 1, ADMIN: 1, PLANTA: 1 };             // el servicio médico y el supervisor sólo usan la base (y no ven fotos)
  var K = { padron: 'ca_padron', obs: 'ca_accesos_obs', fichas: 'ca_accesos_fichas', movs: 'ca_accesos_movs', estado: 'ca_base_estado', cursos: 'ca_cursos' };
  var HORAS_MOVS = 48, PARALELO = 4, ESPERA_FOTOS_MS = 12000;
  /* Entre una foto y la siguiente: a lo más 6 por segundo en cada equipo. El hosting sólo acepta 20 conexiones nuevas por segundo a la base de datos,
     entre todos los equipos y todas las plantas (api/helpers.php, Database); un equipo nuevo bajaba sus mil fotos de golpe y a los demás se las negaba. */
  var CADA_FOTO_MS = 160;

  function leer(k, d) { try { var v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? d : v; } catch (e) { return d; } }
  function guardar(k, v) { localStorage.setItem(k, JSON.stringify(v)); }      // sin try: si no cabe, quien llama lo avisa
  function sesion() { return leer(window.CA_SESION || 'ca_sesion', {}) || {}; }
  function enLinea() { try { return window.AVBAApp ? AVBAApp.enLinea() : navigator.onLine !== false; } catch (e) { return navigator.onLine !== false; } }
  function miles(n) { return (+n || 0).toLocaleString('es-MX'); }
  function api(token, accion, datos) {
    var q = new URLSearchParams(datos || {}); q.set('action', accion);       // (la sesión va en el encabezado, nunca en la dirección)
    return fetch(API + '?' + q.toString(), { headers: { Authorization: 'Bearer ' + token } }).then(function (r) {
      if (r.status === 401) { var e = new Error('Tu sesión venció: vuelve a iniciar sesión.'); e.sinSesion = true; throw e; }
      return r.json().catch(function () { throw new Error('El servidor no respondió bien (' + r.status + ').'); });
    });
  }
  function mayor(l, f) { return (l || []).reduce(function (m, x) { return Math.max(m, +(f ? f(x) : x) || 0); }, 0); }
  function horaMs(c) { return new Date(+c.slice(0, 4), +c.slice(5, 7) - 1, +c.slice(8, 10), +c.slice(11, 13), +c.slice(14, 16)).getTime(); }
  function ahoraTxt() { var d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()); }

  /* ── 1) La base del personal (como actualizarPadron de accesos.html): sólo si cambió; si sólo cambiaron los permisos,
        sólo los permisos ── */
  function bajarBase(token) {
    var P = leer(K.padron, null) || { version: '', total: 0, personas: {}, permisos: {} };
    return api(token, 'PADRON_CAJA', { version: P.version || '' }).then(function (r) {
      if (!r || r.status !== 'success') throw new Error((r && r.message) || 'No se pudo descargar la base del personal.');
      if (!r.sin_cambios) {
        P = r.solo_permisos ? { version: String(r.version || ''), total: P.total, personas: P.personas || {}, permisos: r.permisos || {} }
                            : { version: String(r.version || ''), total: r.total || 0, personas: r.personas || {}, permisos: r.permisos || {} };
        if (r.sustituidos) P.sustituidos = r.sustituidos;      // (CDU) los carnets del cliente apagados (accesos.html: sustitutoDe)
        try { guardar(K.padron, P); } catch (e) { throw new Error('Este equipo no tiene espacio para guardar la base del personal.'); }
      }
      var permisos = 0;
      Object.keys(P.permisos || {}).forEach(function (c) { permisos += (P.permisos[c] || []).length; });
      PERSONAS = +P.total || Object.keys(P.personas || {}).length;
      return { personas: PERSONAS, permisos: permisos };
    });
  }

  /* ── La copia del supervisor (supervisor.html): de cada persona su ID, nombre, empresa y cursos DC-3 (CURSOS_CAJA), aparte de
        la de la caseta. Sólo baja si cambió; `cuando` dice la última vez que se revisó con el servidor. Con el enlace especial
        de los supervisores (sin cuenta: `enlace`), la clave va en el encabezado X-Enlace, nunca en la dirección; si el enlace
        ya no sirve, el error lleva `enlace` (supervisor.html borra la copia) ── */
  function apiEnlace(enlace, accion, datos) {
    var q = new URLSearchParams(datos || {}); q.set('action', accion);
    return fetch(API + '?' + q.toString(), { headers: { 'X-Enlace': enlace } }).then(function (r) {
      if (r.status === 401) return r.json().catch(function () { return {}; }).then(function (j) {
        var e = new Error((j && j.message) || 'Este enlace ya no sirve: pide el nuevo a Administración AVBA.'); e.enlace = true; throw e;
      });
      return r.json().catch(function () { throw new Error('El servidor no respondió bien (' + r.status + ').'); });
    });
  }
  function bajarCursos(token, enlace) {
    var C = leer(K.cursos, null) || { version: '', total: 0, cursos: 0, personas: {} };
    var datos = { version: C.version || '' };
    return (enlace ? apiEnlace(enlace, 'CURSOS_CAJA', datos) : api(token, 'CURSOS_CAJA', datos)).then(function (r) {
      if (!r || r.status !== 'success') throw new Error((r && r.message) || 'No se pudieron descargar los cursos del personal.');
      if (!r.sin_cambios) C = { version: String(r.version || ''), total: r.total || 0, cursos: r.cursos || 0, personas: r.personas || {} };
      C.cuando = ahoraTxt();
      try { guardar(K.cursos, C); } catch (e) { throw new Error('Este equipo no tiene espacio para guardar los cursos del personal.'); }
      return { personas: +C.total || 0, cursos: +C.cursos || 0, cambio: !r.sin_cambios };
    });
  }

  /* ── 2) Los avisos y lo último de cada quien (como revisar16, aplicarObs, aplicarFichas y aplicarMovs de accesos.html):
        el servidor manda sólo lo que le falta al equipo ── */
  function bajarAvisos(token) {
    var o = leer(K.obs, null) || {};
    var OBS = { v: o.v || '', lista: o.v ? (o.lista || []) : [], mias: o.mias || [], n: +o.n || 0 };
    var f = leer(K.fichas, null) || {};
    var F = { fotos_v: f.fotos_v || '', fotos: f.fotos || {}, vetos_v: f.vetos_v || '', vetos: f.vetos || [], incp_v: f.incp_v || '', inc: f.inc || [] };
    var M = leer(K.movs, null) || {};
    if (!M.m) M = { ultimo: 0, sinc: 0, m: {} };
    var viejo = !M.sinc || Date.now() - M.sinc > 6 * 3600000;       // cada 6 h (o la primera vez), lo último de cada quien
    var n0 = OBS.n;
    var q = { movs_desde: viejo ? 0 : M.ultimo || 0, obs_v: OBS.v, obs_desde: mayor(OBS.lista, function (x) { return x.id; }),
              fotos_v: F.fotos_v, fotos_desde: mayor(Object.keys(F.fotos).map(function (k) { return F.fotos[k]; })),
              vetos_v: F.vetos_v, incp_v: F.incp_v, incp_desde: mayor(F.inc, function (x) { return x.id; }) };
    return api(token, 'ACCESOS_ALERTAS_16H', q).then(function (r) {
      if (!r || r.status !== 'success') throw new Error((r && r.message) || 'No se pudieron descargar los avisos.');
      // Observaciones: todas, sólo las nuevas o nada (sin cambios)
      var llego = true;
      if (r.observaciones && r.obs_v) OBS.lista = r.observaciones;
      else if (r.obs_nuevas) OBS.lista = OBS.lista.concat(r.obs_nuevas);
      else if (!r.obs_sin_cambios || !r.obs_v) llego = false;
      if (llego) { OBS.v = r.obs_v; OBS.mias = OBS.mias.filter(function (x) { return x.subida > n0; }); }
      // Quién tiene fotografía, los vetos y las incidencias
      if (r.fotos_v && (r.fotos || r.fotos_nuevas || r.fotos_sin_cambios)) {
        if (r.fotos) F.fotos = {};
        (r.fotos || r.fotos_nuevas || []).forEach(function (x) { F.fotos[x[0]] = x[1]; });
        F.fotos_v = r.fotos_v;
      }
      if (r.vetos_v && (r.vetos || r.vetos_sin_cambios)) { if (r.vetos) F.vetos = r.vetos; F.vetos_v = r.vetos_v; }
      if (r.incp_v && (r.incp || r.incp_nuevas || r.incp_sin_cambios)) {
        if (r.incp) F.inc = r.incp; else if (r.incp_nuevas) F.inc = F.inc.concat(r.incp_nuevas);
        F.incp_v = r.incp_v;
      }
      // Lo último de cada quien (lo de la cola de la caseta lo suma accesos.html al abrir)
      if (r.movs) {
        if (r.movs.reinicio) M.m = {};
        (r.movs.ev || []).forEach(function (e) {
          var cap = String(e[2] || '').slice(0, 16), y = M.m[e[0]];
          if (cap && (!y || cap >= y[1])) M.m[e[0]] = [e[1], cap];
        });
        var lim = Date.now() - HORAS_MOVS * 3600000;
        Object.keys(M.m).forEach(function (k) { if (horaMs(M.m[k][1]) < lim) delete M.m[k]; });
        M.ultimo = r.movs.ultimo || M.ultimo; M.sinc = Date.now();
      }
      try { guardar(K.obs, OBS); guardar(K.fichas, F); guardar(K.movs, M); }
      catch (e) { throw new Error('Este equipo no tiene espacio para guardar los avisos.'); }
      var hoy = ahoraTxt().slice(0, 10);
      return { observaciones: OBS.lista.length, incidencias: F.inc.length,
               vetadas: F.vetos.filter(function (v) { return !v.hasta || v.hasta >= hoy; }).length,
               fotos: Object.keys(F.fotos).length, version: r.padron_version || '' };
    });
  }

  /* ── 3) Las fotografías en el equipo ── */
  var dbProm = null;
  function db() {
    if (dbProm) return dbProm;
    dbProm = new Promise(function (ok, mal) {
      if (!window.indexedDB) { mal(new Error('Este navegador no deja guardar fotos en el equipo.')); return; }
      var r;
      try { r = indexedDB.open('ca_base', 1); } catch (e) { mal(e); return; }
      r.onupgradeneeded = function () { if (!r.result.objectStoreNames.contains('fotos')) r.result.createObjectStore('fotos', { keyPath: 'k' }); };
      r.onsuccess = function () { ok(r.result); };
      r.onerror = function () { mal(r.error || new Error('No se pudo abrir la base del equipo.')); };
    });
    dbProm.catch(function () { dbProm = null; });
    return dbProm;
  }
  function tx(modo, fn) {
    return db().then(function (d) {
      return new Promise(function (ok, mal) {
        var t = d.transaction('fotos', modo), st = t.objectStore('fotos'), res, rq = fn(st);
        if (rq) rq.onsuccess = function () { res = rq.result; };
        t.oncomplete = function () { ok(res); }; t.onerror = t.onabort = function () { mal(t.error); };
      });
    });
  }
  var MEM = {};                                    // k → {b: Blob, t: cuándo llegó, u: su dirección local (se crea al usarla)}
  var PERSONAS = null;                             // cuántas personas tiene la base del equipo (se lee una vez)
  var RECIENTE_MS = 15 * 60000;                    // una foto que tomó este equipo y la lista todavía no trae: no se borra
  var cargadas = null;
  /** Lee del equipo qué fotos tiene (rápido: los Blob no se cargan en memoria hasta enseñarlos). */
  function cargarFotos() {
    if (cargadas) return cargadas;
    cargadas = tx('readonly', function (st) { return st.getAll(); }).then(function (l) {
      (l || []).forEach(function (x) {
        if (!x || !x.k || MEM[x.k]) return;
        var b = x.b || (x.a ? new Blob([x.a], { type: x.y || 'image/jpeg' }) : null);   // (x.a: un navegador que no guarda Blob)
        if (b) MEM[x.k] = { b: b, t: +x.t || 0 };
      });
      return Object.keys(MEM).length;
    }).catch(function () { return 0; });
    return cargadas;
  }
  /** La dirección local de una foto ('' si el equipo no la tiene). */
  function urlLocal(k) {
    var x = MEM[k];
    if (!x) return '';
    if (!x.u) { try { x.u = URL.createObjectURL(x.b); } catch (e) { return ''; } }
    return x.u;
  }
  function poner(k, b) {
    return tx('readwrite', function (st) { return st.put({ k: k, b: b, t: Date.now() }); }).catch(function () {
      // Algún navegador no guarda un Blob en IndexedDB: se guarda su contenido
      return b.arrayBuffer().then(function (a) { return tx('readwrite', function (st) { return st.put({ k: k, a: a, y: b.type, t: Date.now() }); }); });
    }).then(function () { if (MEM[k] && MEM[k].u) { try { URL.revokeObjectURL(MEM[k].u); } catch (e) {} } MEM[k] = { b: b, t: Date.now() }; });
  }
  /** Una foto que tomó este equipo (la de una persona, la primera vez): se queda también aquí, sin volver a bajarla. */
  function guardarFoto(k, dataUrl) {
    if (!k || !dataUrl || MEM[k]) return Promise.resolve();
    return fetch(dataUrl).then(function (r) { return r.blob(); }).then(function (b) { return poner(k, b); }).catch(function () {});
  }
  /** Qué fotos necesita el equipo: las de quien tiene fotografía y las de los permisos activos (con su dirección). */
  function necesarias() {
    var F = leer(K.fichas, {}) || {}, P = leer(K.padron, {}) || {}, l = {};
    Object.keys(F.fotos || {}).forEach(function (c) {
      var id = F.fotos[c];
      if (id) l['p:' + id] = 'descargar.php?tipo=persona_foto&id=' + encodeURIComponent(id) + '&m=1';
    });
    var pm = P.permisos || {};
    Object.keys(pm).forEach(function (c) {
      (pm[c] || []).forEach(function (p) {
        if (!p || !p.id) return;
        if (p.con_foto) l['pf:' + p.id] = 'descargar.php?tipo=permiso_foto&id=' + encodeURIComponent(p.id) + '&m=1';
        if (p.con_foto_equipo) l['pe:' + p.id] = 'descargar.php?tipo=permiso_foto&id=' + encodeURIComponent(p.id) + '&m=1&que=equipo';
      });
    });
    return l;
  }
  var FOTOS = { total: 0, hechas: 0, bajando: false };
  var faltan = {};                                 // las que el servidor ya no tiene (404): no se insiste en esta página
  var oyentes = [], sinc = null, otraVez = false;
  function avisar() { oyentes.forEach(function (f) { try { f(estado()); } catch (e) {} }); }
  /** Baja las fotos que le faltan al equipo (4 a la vez, una cada CADA_FOTO_MS) y borra las que ya no se usan. Una sola a la vez. */
  function sincronizarFotos(o) {
    o = o || {};
    if (sinc) { otraVez = true; return sinc; }    // la base cambió mientras bajaba: al terminar, se revisa otra vez
    var token = o.token || sesion().token;
    if (!token || !window.fetch) return Promise.resolve(estado());
    sinc = cargarFotos().then(function () {
      var need = necesarias(), claves = Object.keys(need);
      var sobran = Object.keys(MEM).filter(function (k) { return !need[k] && !(MEM[k].t && Date.now() - MEM[k].t < RECIENTE_MS); });
      var borrar = sobran.length ? tx('readwrite', function (st) { sobran.forEach(function (k) { st.delete(k); }); }).then(function () {
        sobran.forEach(function (k) { if (MEM[k] && MEM[k].u) { try { URL.revokeObjectURL(MEM[k].u); } catch (e) {} } delete MEM[k]; });
      }).catch(function () {}) : Promise.resolve();
      var lista = claves.filter(function (k) { return !MEM[k] && !faltan[k]; });
      FOTOS = { total: claves.length, hechas: claves.filter(function (k) { return !!MEM[k]; }).length, bajando: lista.length > 0 && enLinea() };
      avisar();
      if (!FOTOS.bajando) return borrar;
      var i = 0, parar = false, turno = 0;
      function esperarTurno() {
        var falta = turno - Date.now();
        turno = Math.max(turno, Date.now()) + CADA_FOTO_MS;
        return falta > 0 ? new Promise(function (ok) { setTimeout(ok, falta); }) : Promise.resolve();
      }
      function siguiente() {
        if (parar || i >= lista.length || !enLinea()) return Promise.resolve();
        var k = lista[i++];
        return esperarTurno().then(function () { return parar ? null : pedirFoto(k); }).then(siguiente);
      }
      function pedirFoto(k) {
        return fetch(need[k], { headers: { Authorization: 'Bearer ' + token } }).then(function (r) {
          if (r.status === 404 || r.status === 403) { faltan[k] = 1; return null; }     // ya no está (o no es para esta cuenta)
          if (r.status === 401) { parar = true; return null; }                        // la sesión venció: se sigue al volver a entrar
          if (!r.ok) throw new Error('HTTP ' + r.status);
          return r.blob();
        }).then(function (b) {
          if (!b || !b.size || !/^image\//.test(b.type || 'image/jpeg')) return;
          return poner(k, b).then(function () { FOTOS.hechas++; avisar(); });
        }).catch(function () {});
      }
      var hilos = [borrar];
      for (var h = 0; h < PARALELO; h++) hilos.push(siguiente());
      return Promise.all(hilos);
    }).then(function () {
      sinc = null; FOTOS.bajando = false;
      anotarEstado(); avisar();
      if (otraVez) { otraVez = false; return sincronizarFotos(o); }
      return estado();
    }, function () { sinc = null; FOTOS.bajando = false; avisar(); return estado(); });
    return sinc;
  }

  /* ── Lo que tiene el equipo ── */
  function anotarEstado(extra) {
    var e = leer(K.estado, {}) || {};
    if (PERSONAS == null) PERSONAS = +(leer(K.padron, {}) || {}).total || 0;
    e.personas = PERSONAS;
    e.fotos = Object.keys(MEM).length; e.fotos_total = Math.max(FOTOS.total, e.fotos);
    Object.keys(extra || {}).forEach(function (k) { e[k] = extra[k]; });
    try { guardar(K.estado, e); } catch (x) {}
    return e;
  }
  /** {personas, fotos (en el equipo), fotosTotal, bajando, hechas, cuando (la última vez que bajó la base completa)} */
  function estado() {
    var e = leer(K.estado, {}) || {};
    if (PERSONAS == null) PERSONAS = +(leer(K.padron, {}) || {}).total || 0;
    return { personas: PERSONAS, fotos: Object.keys(MEM).length, fotosTotal: Math.max(FOTOS.total, Object.keys(MEM).length),
             bajando: FOTOS.bajando, hechas: FOTOS.hechas, cuando: e.cuando || '' };
  }

  /* ── La pantalla de «Preparando este equipo» (al iniciar sesión) ── */
  var CSS = '#ca-base{position:fixed;inset:0;z-index:2147483000;background:rgba(11,37,69,.92);display:flex;align-items:center;justify-content:center;padding:16px;' +
    'font-family:"Segoe UI",system-ui,-apple-system,Roboto,sans-serif;color:#1a1a2e}' +
    '#ca-base .caja{background:#fff;border-radius:16px;max-width:460px;width:100%;padding:22px 20px 18px;box-shadow:0 10px 40px rgba(0,0,0,.35)}' +
    '#ca-base h2{font-size:19px;color:#0B2545;margin:0 0 6px}#ca-base .sub{font-size:14px;color:#5a6072;line-height:1.45;margin:0 0 14px}' +
    '#ca-base ul{list-style:none;margin:0;padding:0}#ca-base li{display:flex;gap:12px;align-items:flex-start;padding:10px 0;border-top:1px solid #e8edf4}' +
    '#ca-base li .ic{flex:none;width:26px;height:26px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:15px;background:#eef3f9;color:#185FA5}' +
    '#ca-base li.hecho .ic{background:#E8F3E1;color:#2F6B1E}#ca-base li.mal .ic{background:#FCEBEB;color:#A32D2D}' +
    '#ca-base li.esperando .ic{border:3px solid #cfdcec;border-top-color:#185FA5;background:#fff;animation:ca-base-gira .8s linear infinite}' +
    '@keyframes ca-base-gira{to{transform:rotate(360deg)}}' +
    '#ca-base li b{display:block;font-size:15px}#ca-base li small{display:block;font-size:13px;color:#5a6072;margin-top:2px;line-height:1.4}' +
    '#ca-base li.hecho small.det{color:#2F6B1E;font-weight:700}#ca-base li.mal small.det{color:#A32D2D;font-weight:700}' +
    '#ca-base .barra{height:8px;border-radius:99px;background:#e8edf4;margin-top:7px;overflow:hidden}#ca-base .barra i{display:block;height:100%;width:0;background:#185FA5;transition:width .3s}' +
    '#ca-base .pie{margin-top:14px;display:flex;gap:10px;flex-wrap:wrap}#ca-base .pie button{flex:1 1 auto;border:0;border-radius:10px;padding:12px 16px;font-weight:700;font-size:15px;font-family:inherit;cursor:pointer;background:#185FA5;color:#fff}' +
    '#ca-base .pie button.sec{background:#fff;color:#185FA5;border:1.5px solid #185FA5}#ca-base .pie button:disabled{opacity:.5;cursor:default}' +
    '#ca-base .nota{font-size:12.5px;color:#5a6072;margin-top:10px;line-height:1.4}#ca-base .err{background:#FCEBEB;color:#A32D2D;border-radius:10px;padding:10px 12px;font-size:13.5px;margin-top:12px;line-height:1.4}';
  function esc(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  /**
   * Baja la base local con su avance a la vista y llama a alTerminar (al acabar, o con «Continuar»).
   * o: {rol, token, alTerminar}. Para un perfil que no consulta personas, llama a alTerminar de inmediato.
   */
  function preparar(o) {
    o = o || {};
    var s = sesion(), rol = o.rol || s.rol, token = o.token || s.token, fin = o.alTerminar || function () {};
    if (!CON_BASE[rol] || !token) { fin(); return; }
    if (document.getElementById('ca-base')) return;    // ya está a la vista (p. ej. «Entrar» otra vez con el teclado): la primera sigue
    try { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); } catch (e) {}
    var fotos = !!CON_AVISOS[rol];
    var sup = rol === 'SUPERVISOR';                    // el supervisor: sólo su copia de los cursos (bajarCursos)
    if (!document.getElementById('ca-base-css')) {
      var st = document.createElement('style'); st.id = 'ca-base-css'; st.textContent = CSS; (document.head || document.documentElement).appendChild(st);
    }
    var el = document.createElement('div');
    el.id = 'ca-base'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'ca-base-t');
    el.innerHTML = '<div class="caja"><h2 id="ca-base-t">Preparando este equipo</h2>' +
      (sup ? '<p class="sub">Se descarga la <b>base local</b>: los cursos de cada persona salen al momento, aunque no haya internet.</p><ul>' +
             '<li id="cab-base" class="esperando"><span class="ic"></span><div><b>Cursos del personal</b><small>Nombres, empresas y cursos DC-3 de cada persona</small><small class="det"></small></div></li>'
           : '<p class="sub">Se descarga la <b>base local</b>: las consultas salen al momento y la caseta sigue funcionando aunque no haya internet.</p><ul>' +
             '<li id="cab-base" class="esperando"><span class="ic"></span><div><b>Base del personal</b><small>Nombres, empresas, permisos y requisitos de ingreso</small><small class="det"></small></div></li>') +
      (CON_AVISOS[rol] ? '<li id="cab-avisos"><span class="ic">2</span><div><b>Avisos</b><small>Observaciones, incidencias, personas vetadas y las últimas entradas y salidas</small><small class="det"></small></div></li>' : '') +
      (fotos ? '<li id="cab-fotos"><span class="ic">3</span><div><b>Fotografías</b><small>De las personas y de los equipos con permiso</small><small class="det"></small><div class="barra" hidden><i></i></div></div></li>' : '') +
      '</ul><div class="err" id="cab-err" hidden></div>' +
      '<div class="pie"><button type="button" class="sec" id="cab-otra" hidden>Reintentar</button><button type="button" id="cab-seguir" disabled>Continuar</button></div>' +
      '<p class="nota" id="cab-nota"></p></div>';
    document.body.appendChild(el);
    var $ = function (id) { return document.getElementById(id); };
    var cerrado = false, tAuto = null, quitarOyente = null;
    function cerrar() {
      if (cerrado) return; cerrado = true; clearTimeout(tAuto);
      if (quitarOyente) quitarOyente();
      el.remove(); fin();
    }
    function paso(id, clase, det) {
      var li = $(id); if (!li) return;
      li.className = clase;
      if (clase === 'esperando') li.querySelector('.ic').textContent = '';
      if (clase === 'hecho') li.querySelector('.ic').textContent = '✓';
      if (clase === 'mal') li.querySelector('.ic').textContent = '!';
      if (det != null) li.querySelector('.det').textContent = det;
    }
    function pintarFotos(e) {
      var li = $('cab-fotos'); if (!li) return;
      var b = li.querySelector('.barra'), t = e.fotosTotal;
      if (!t) { li.hidden = true; return; }          // (TMZ, cuidado 59: sin fotografías; las de los equipos con permiso, si hay)
      b.hidden = false; b.firstChild.style.width = Math.round(100 * Math.min(e.fotos, t) / t) + '%';
      if (e.fotos >= t) paso('cab-fotos', 'hecho', miles(t) + (t === 1 ? ' fotografía en el equipo' : ' fotografías en el equipo'));
      else paso('cab-fotos', e.bajando ? 'esperando' : 'mal', miles(e.fotos) + ' de ' + miles(t) + (e.bajando ? '…' : ' (las demás se bajan después)'));
    }
    $('cab-seguir').onclick = cerrar;
    $('cab-seguir').focus();
    var intento = 0;
    function correr() {
      var mio = ++intento, vale = function () { return mio === intento && !cerrado; };
      $('cab-err').hidden = true; $('cab-otra').hidden = true; $('cab-nota').textContent = '';
      $('cab-seguir').disabled = true; $('cab-seguir').textContent = 'Continuar';
      // Cada paso dice cómo le fue; el error se enseña cuando ya no queda nada bajando (así «Reintentar» no se encima con lo que sigue)
      function asentar(id, p, texto) {
        paso(id, 'esperando', '');
        return p.then(function (x) { if (vale()) paso(id, 'hecho', texto(x)); return null; },
                      function (e) { if (vale()) paso(id, 'mal', ''); return e || new Error(''); });
      }
      // La base y los avisos a la vez (no dependen uno del otro); las fotos, después (salen de los dos)
      Promise.all([
        sup ? asentar('cab-base', bajarCursos(token), function (b) {
          return miles(b.personas) + (b.personas === 1 ? ' persona' : ' personas') + ' · ' + miles(b.cursos) + (b.cursos === 1 ? ' curso' : ' cursos');
        }) : asentar('cab-base', bajarBase(token), function (b) {
          return miles(b.personas) + (b.personas === 1 ? ' persona' : ' personas') + (b.permisos ? ' · ' + miles(b.permisos) + (b.permisos === 1 ? ' permiso' : ' permisos') : '');
        }),
        !CON_AVISOS[rol] ? null : asentar('cab-avisos', bajarAvisos(token), function (a) {
          var partes = [];
          partes.push(a.observaciones ? miles(a.observaciones) + (a.observaciones === 1 ? ' observación' : ' observaciones') : 'Sin observaciones');
          partes.push(a.incidencias ? miles(a.incidencias) + (a.incidencias === 1 ? ' incidencia' : ' incidencias') : 'sin incidencias');
          if (a.vetadas) partes.push(miles(a.vetadas) + (a.vetadas === 1 ? ' persona vetada' : ' personas vetadas'));
          return partes.join(' · ');
        })
      ]).then(function (errores) {
        if (!vale()) return;
        var e = errores[0] || errores[1];
        if (e) { fallo(e); return; }
        if (!sup) anotarEstado({ cuando: ahoraTxt() });   // (la copia del supervisor anota su hora en ella misma)
        $('cab-seguir').disabled = false;
        if (!fotos) { setTimeout(cerrar, 500); return; }
        paso('cab-fotos', 'esperando', 'Revisando…');
        $('cab-nota').textContent = 'Puedes continuar: las fotografías que falten se siguen bajando solas.';
        if (!quitarOyente) quitarOyente = alCambiar(pintarFotos);
        sincronizarFotos({ token: token }).then(function (e) {
          pintarFotos(e);
          if (!cerrado) setTimeout(cerrar, 500);
        });
        tAuto = setTimeout(cerrar, ESPERA_FOTOS_MS);   // con muchas fotos y poca señal, no se espera de más: siguen bajando en la caseta
      }).catch(function (e) { if (vale()) fallo(e); });
    }
    function fallo(e) {
      var P = leer(sup ? K.cursos : K.padron, {}) || {}, est = sup ? { cuando: P.cuando || '' } : (leer(K.estado, {}) || {});
      // (un error de red del navegador viene en inglés: «Failed to fetch», «Load failed»)
      var motivo = !enLinea() ? 'sin conexión a internet.' : !e || e instanceof TypeError || /fetch|network|load failed/i.test(e.message || '') ? 'no hay conexión con el servidor.' : (e.message || 'no hay conexión con el servidor.');
      $('cab-err').innerHTML = '<b>No se pudo descargar:</b> ' + esc(motivo) + '<br>' +
        (P.total ? 'El equipo seguirá con la copia que ya tenía' + (est.cuando ? ' (del ' + esc(est.cuando.slice(8, 10) + '/' + est.cuando.slice(5, 7) + ' a las ' + est.cuando.slice(11, 16)) + ')' : '') + '.'
                 : 'Este equipo todavía no tiene la base: sin ella no puede mostrar ' + (sup ? 'los cursos' : 'nombres') + '. Reintenta con internet.');
      $('cab-err').hidden = false; $('cab-otra').hidden = false;
      $('cab-seguir').disabled = false; $('cab-seguir').textContent = P.total ? 'Continuar con la copia del equipo' : 'Continuar sin la base';
    }
    $('cab-otra').onclick = correr;
    correr();
  }
  function alCambiar(f) { oyentes.push(f); return function () { oyentes = oyentes.filter(function (x) { return x !== f; }); }; }
  /** En la primera página después de entrar desde la otra planta (?base=1): la misma pantalla, encima de la página. Al terminar
      sólo se quita: la página se pone al día sola con lo que bajó (no se recarga, para no interrumpir lo que se esté haciendo). */
  function alAbrir() {
    var q = new URLSearchParams(location.search || '');
    if (q.get('base') !== '1') return false;
    q.delete('base');
    try { history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q.toString() : '') + location.hash); } catch (e) {}
    var arrancar = function () { preparar({}); };
    if (document.body) arrancar(); else document.addEventListener('DOMContentLoaded', arrancar);
    return true;
  }
  // Que el navegador no borre la base del equipo cuando necesite espacio (donde lo permite)
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {}); } catch (e) {}

  window.CA_BASE = {
    necesita: function (rol) { return !!CON_BASE[rol]; },
    preparar: preparar,
    alAbrir: alAbrir,
    bajarBase: bajarBase,
    bajarCursos: bajarCursos,
    bajarAvisos: bajarAvisos,
    cargarFotos: cargarFotos,
    sincronizarFotos: sincronizarFotos,
    urlLocal: urlLocal,
    guardarFoto: guardarFoto,
    alCambiar: alCambiar,
    estado: estado
  };
})();
