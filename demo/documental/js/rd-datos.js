/* ══════════════════════════════════════════════════════════════
   AVBA · Demo de revisión documental — DATOS, REGLAS Y ESTATUS

   · Catálogo de documentos (empresa y persona), actividades de riesgo y
     la matriz documental (qué se pide; Administración la cambia en vivo).
   · Datos de arranque ficticios (D.semilla): 4 empresas (una subcontratista),
     12 personas y sus documentos en distintos momentos del proceso.
   · D.aplicar(E, op): cada operación de la demostración (alta de proveedor,
     persona, documento subido, revisión, acceso en caseta…) cambia el estado.
     Todos los equipos aplican las mismas operaciones en el mismo orden y ven
     lo mismo (js/rd-sala.js).
   · Estatus derivados: de cada documento (fases), de cada requisito, de cada
     persona (APTO / EN REVISIÓN / NO APTO con sus motivos) y de cada empresa
     (habilitada o no, también por su contratista principal).
   ══════════════════════════════════════════════════════════════ */
(function (G) {
  'use strict';
  const RD = G.RD = G.RD || {};
  const V = RD.V, M = RD.M;
  const D = RD.D = {};

  /* ── Catálogo ── */
  D.TIPOS = {
    CSF: { nombre: 'Constancia de situación fiscal', ambito: 'empresa', icono: '🧾', ayuda: 'Se descarga del portal del SAT. Que tenga 90 días o menos.', checklist: ['El RFC y la razón social son los de la empresa', 'Estatus en el padrón: ACTIVO', 'Domicilio fiscal y régimen completos'] },
    OPINION_SAT: { nombre: 'Opinión de cumplimiento del SAT (32-D)', ambito: 'empresa', icono: '🏛️', ayuda: 'Portal del SAT → Opinión del cumplimiento. POSITIVA y de 30 días o menos.', checklist: ['Sentido POSITIVO', 'Emitida hace 30 días o menos', 'El folio y el código QR del documento no están alterados'] },
    OPINION_IMSS: { nombre: 'Opinión de cumplimiento del IMSS', ambito: 'empresa', icono: '🏥', ayuda: 'IMSS Digital → Opinión de cumplimiento. POSITIVA y de 30 días o menos.', checklist: ['Sentido POSITIVO', 'El registro patronal es el de la empresa', 'Emitida hace 30 días o menos'] },
    REPSE: { nombre: 'Registro REPSE (STPS)', ambito: 'empresa', icono: '📋', ayuda: 'Aviso de registro en el padrón de servicios especializados (STPS). Vigente (3 años).', checklist: ['Registro vigente', 'Las actividades registradas incluyen el servicio contratado', 'El RFC es el de la empresa'] },
    SUA: { nombre: 'Pago del SUA del mes', ambito: 'empresa', icono: '💳', ayuda: 'Resumen de liquidación del SUA y su comprobante de pago bancario del último mes.', checklist: ['Es el último periodo que debía pagarse', 'Trae el comprobante de pago bancario', 'Aparece el personal que va a ingresar'] },
    POLIZA_RC: { nombre: 'Póliza de responsabilidad civil', ambito: 'empresa', icono: '🛡️', ayuda: 'Póliza vigente con la suma asegurada mínima que pide la planta.', checklist: ['Suma asegurada suficiente', 'Vigente durante el contrato', 'El asegurado es la empresa'] },
    CONTRATO: { nombre: 'Contrato u orden de compra', ambito: 'empresa', icono: '📝', ayuda: 'El contrato o la orden de compra vigente con la planta.', checklist: ['Firmado por ambas partes', 'Vigente', 'El objeto corresponde al servicio'] },
    INE: { nombre: 'Identificación oficial (INE)', ambito: 'persona', icono: '🪪', ayuda: 'Foto del frente y del reverso, completa, sin reflejos.', checklist: ['La fotografía corresponde a la persona', 'Sin alteraciones, tachaduras ni recortes', 'Frente y reverso legibles'] },
    CURP: { nombre: 'CURP', ambito: 'persona', icono: '🔤', ayuda: 'Constancia de la CURP (gob.mx/curp).', checklist: ['Es la constancia oficial', 'El nombre y la CURP coinciden con el registro'] },
    IMSS: { nombre: 'Alta en el IMSS (vigencia de derechos)', ambito: 'persona', icono: '🏥', ayuda: 'Constancia de vigencia de derechos o aviso de afiliación de 30 días o menos.', checklist: ['Documento del IMSS', 'El patrón es la empresa', 'El NSS coincide con el registro'] },
    MEDICO: { nombre: 'Certificado médico de aptitud', ambito: 'persona', icono: '🩺', ayuda: 'Examen médico con resultado APTO (vale 12 meses).', checklist: ['Firma y cédula profesional del médico', 'Resultado APTO para el puesto', 'Del último año'] },
    INDUCCION: { nombre: 'Inducción de seguridad de la planta', ambito: 'persona', icono: '🦺', ayuda: 'Constancia de la inducción (vale 6 meses). También se puede tomar en línea.', checklist: ['Constancia con la calificación aprobatoria', 'Del último semestre'] },
    DC3_ALTURA: { nombre: 'DC-3 Trabajos en altura', ambito: 'persona', icono: '🪜', ayuda: 'Constancia DC-3 del curso de trabajos en altura (NOM-009-STPS).', checklist: ['Formato DC-3 completo y firmado', 'Agente capacitador con registro STPS', 'El curso corresponde a la actividad'] },
    DC3_CONFINADOS: { nombre: 'DC-3 Espacios confinados', ambito: 'persona', icono: '🕳️', ayuda: 'Constancia DC-3 del curso de espacios confinados (NOM-033-STPS).', checklist: ['Formato DC-3 completo y firmado', 'Agente capacitador con registro STPS', 'El curso corresponde a la actividad'] },
    DC3_ELECTRICO: { nombre: 'DC-3 Trabajos eléctricos', ambito: 'persona', icono: '⚡', ayuda: 'Constancia DC-3 del curso de seguridad eléctrica (NOM-029-STPS).', checklist: ['Formato DC-3 completo y firmado', 'Agente capacitador con registro STPS', 'El curso corresponde a la actividad'] },
    DC3_SOLDADURA: { nombre: 'DC-3 Soldadura y corte', ambito: 'persona', icono: '🔥', ayuda: 'Constancia DC-3 del curso de soldadura y corte (NOM-027-STPS).', checklist: ['Formato DC-3 completo y firmado', 'Agente capacitador con registro STPS', 'El curso corresponde a la actividad'] },
    DC3_MONTACARGAS: { nombre: 'DC-3 Operación de montacargas', ambito: 'persona', icono: '🏗️', ayuda: 'Constancia DC-3 del curso de montacargas (NOM-006-STPS).', checklist: ['Formato DC-3 completo y firmado', 'Agente capacitador con registro STPS', 'El curso corresponde a la actividad'] },
    LICENCIA: { nombre: 'Licencia de conducir', ambito: 'persona', icono: '🚚', ayuda: 'Licencia vigente del tipo que pide el vehículo.', checklist: ['Tipo de licencia adecuado al vehículo', 'Vigente', 'La fotografía corresponde a la persona'] }
  };
  D.ACTIVIDADES = {
    altura: { nombre: 'Trabajos en altura', nom: 'NOM-009-STPS', icono: '🪜', docs: ['DC3_ALTURA'] },
    confinados: { nombre: 'Espacios confinados', nom: 'NOM-033-STPS', icono: '🕳️', docs: ['DC3_CONFINADOS'] },
    electrico: { nombre: 'Trabajos eléctricos', nom: 'NOM-029-STPS', icono: '⚡', docs: ['DC3_ELECTRICO'] },
    soldadura: { nombre: 'Soldadura y corte', nom: 'NOM-027-STPS', icono: '🔥', docs: ['DC3_SOLDADURA'] },
    montacargas: { nombre: 'Montacargas', nom: 'NOM-006-STPS', icono: '🏗️', docs: ['DC3_MONTACARGAS'] },
    conducir: { nombre: 'Conduce vehículos', nom: '', icono: '🚚', docs: ['LICENCIA'] }
  };
  D.MOTIVOS_OBS = ['Ilegible o incompleto', 'No corresponde a la persona o empresa', 'Vencido', 'Falta firma o sello', 'Documento equivocado', 'Posible alteración', 'Otro'];
  D.matrizBase = function () {
    return {
      empresa: { CSF: true, OPINION_SAT: true, OPINION_IMSS: true, REPSE: true, SUA: true, POLIZA_RC: true, CONTRATO: false },
      persona: { INE: true, CURP: true, IMSS: true, MEDICO: true, INDUCCION: true },
      actividades: true,
      politica: Object.assign({}, V.POLITICA)
    };
  };
  D.USUARIOS = {
    admin: 'Administración AVBA', revisor: 'Laura Méndez · Revisión documental AVBA', planta: 'Seguridad Industrial de la planta',
    caseta: 'Caseta · Acceso principal', sistema: 'Sistema (validación automática)'
  };

  /* ── Utilidades ── */
  D.id = function (pref) { return pref + Math.random().toString(36).slice(2, 8).toUpperCase(); };
  D.razonCorta = r => String(r || '').replace(/,?\s*S\.?\s*(A|C)\.?\s*(DE|P\.?I\.?)?\s*(C\.?\s*V\.?|R\.?\s*L\.?(\s*DE\s*C\.?\s*V\.?)?)?\.?$/i, '').replace(/,?\s*S\.?\s*DE\s*R\.?\s*L\.?(\s*DE\s*C\.?\s*V\.?)?\.?$/i, '').trim();
  D.nombre = p => V.nombreCompleto(p);
  D.firma = function (sala, pid, n) { return (M.hash(sala + '|' + pid + '|' + n + '|AVBA-RD-DEMO') >>> 0).toString(36).toUpperCase().padStart(7, '0').slice(-6); };
  D.qrRuta = (sala, per) => '#/g/' + sala + '/' + per.id + '/' + per.qr.n + '/' + D.firma(sala, per.id, per.qr.n);
  D.qrLeer = function (texto) {
    const m = String(texto || '').match(/#\/g\/([A-Z0-9]{4,10})\/([A-Z0-9]{2,10})\/(\d+)\/([A-Z0-9]{6})/i);
    return m ? { sala: m[1].toUpperCase(), pid: m[2].toUpperCase(), n: +m[3], firma: m[4].toUpperCase() } : null;
  };

  /* ── Estatus de un documento (fases: validación automática → revisión → vigencia) ── */
  D.estadoDoc = function (E, d) {
    if (!d) return { c: 'falta', t: 'Falta subirlo', cls: 'falta' };
    if (d.auto && d.auto.veredicto === 'rechazado') return { c: 'auto_rechazado', t: 'No válido (validación automática)', cls: 'mal' };
    if (!d.rev) return { c: 'en_revision', t: 'En revisión documental', cls: 'rev' };
    if (d.rev.decision === 'observado') return { c: 'observado', t: 'Con observaciones: corregir', cls: 'mal' };
    if (d.rev.decision === 'rechazado') return { c: 'rechazado', t: 'Rechazado en la revisión', cls: 'mal' };
    const vig = d.rev.vigencia || d.vigencia, hoy = V.hoy(), pol = E.matriz.politica;
    if (vig) {
      const n = V.dias(hoy, vig);
      if (n < 0) return { c: 'vencido', t: 'Vencido el ' + V.fmt(vig), cls: 'mal', vig, n };
      if (n <= pol.avisoDias) return { c: 'por_vencer', t: 'Vence en ' + n + (n === 1 ? ' día' : ' días') + ' (' + V.fmt(vig) + ')', cls: 'aviso', vig, n };
      return { c: 'vigente', t: 'Vigente hasta ' + V.fmt(vig), cls: 'ok', vig, n };
    }
    return { c: 'vigente', t: 'Aprobado', cls: 'ok' };
  };
  D.OK = c => c === 'vigente' || c === 'por_vencer';
  D.MAL = c => c === 'falta' || c === 'auto_rechazado' || c === 'observado' || c === 'rechazado' || c === 'vencido';
  D.docsDe = (E, owner, tipo) => (E.porOwner[owner] || []).filter(d => !tipo || d.tipo === tipo);
  D.ultimo = (E, owner, tipo) => { const l = D.docsDe(E, owner, tipo); return l.length ? l[l.length - 1] : null; };
  D.requeridos = function (E, ambito, x) {
    const m = E.matriz;
    if (ambito === 'empresa') return Object.keys(m.empresa).filter(k => m.empresa[k]);
    const r = Object.keys(m.persona).filter(k => m.persona[k]);
    if (m.actividades) for (const a of (x.actividades || [])) for (const t of (D.ACTIVIDADES[a] ? D.ACTIVIDADES[a].docs : [])) if (!r.includes(t)) r.push(t);
    return r;
  };
  D.requisitos = function (E, ambito, x) {
    return D.requeridos(E, ambito, x).map(tipo => {
      const doc = D.ultimo(E, x.id, tipo), e = D.estadoDoc(E, doc);
      return Object.assign({ tipo, nombre: D.TIPOS[tipo].nombre, doc }, e);
    });
  };
  function motivoReq(r) {
    if (r.c === 'falta') return 'Falta: ' + r.nombre;
    if (r.c === 'auto_rechazado') return r.nombre + ': no válido (' + ((r.doc.auto.checks.find(x => x.n === 'error') || {}).t || 'validación automática') + ')';
    if (r.c === 'observado' || r.c === 'rechazado') return r.nombre + ': ' + (r.doc.rev.motivo || 'corregir') + (r.doc.rev.comentario ? ' — ' + r.doc.rev.comentario : '');
    if (r.c === 'vencido') return r.nombre + ': vencido el ' + V.fmt(r.vig);
    if (r.c === 'en_revision') return r.nombre + ': en revisión';
    return r.nombre;
  }
  D.motivoReq = motivoReq;

  /* ── Empresa: habilitada si todo lo suyo está aprobado y vigente (y su contratista principal también) ── */
  D.estadoEmpresa = function (E, emp, prof) {
    if (!emp) return null;
    if (E._cacheEmp[emp.id]) return E._cacheEmp[emp.id];
    const reqs = D.requisitos(E, 'empresa', emp);
    const malos = reqs.filter(r => D.MAL(r.c)), revision = reqs.filter(r => r.c === 'en_revision'), aprobados = reqs.filter(r => D.OK(r.c));
    const padre = emp.padre && (prof || 0) < 4 ? D.estadoEmpresa(E, E.empresas[emp.padre], (prof || 0) + 1) : null;
    const motivos = malos.map(motivoReq);
    if (padre && padre.codigo === 'mal') motivos.push('Su contratista principal (' + E.empresas[emp.padre].razon + ') no está habilitado');
    let codigo = malos.length ? 'mal' : revision.length ? 'revision' : 'ok';
    if (padre && padre.codigo === 'mal') codigo = 'mal';
    else if (padre && padre.codigo === 'revision' && codigo === 'ok') codigo = 'revision';
    const r = { reqs, malos, revision, aprobados, codigo, habilitada: codigo === 'ok', motivos, padre, porVencer: reqs.filter(x => x.c === 'por_vencer'), avance: reqs.length ? aprobados.length / reqs.length : 1 };
    E._cacheEmp[emp.id] = r;
    return r;
  };
  /* ── Persona: APTO sólo con todo lo suyo y lo de su empresa aprobado y vigente ── */
  D.estadoPersona = function (E, per) {
    if (!per) return null;
    if (E._cachePer[per.id]) return E._cachePer[per.id];
    const emp = E.empresas[per.empresaId], ee = D.estadoEmpresa(E, emp);
    const reqs = D.requisitos(E, 'persona', per);
    const malos = reqs.filter(r => D.MAL(r.c)), revision = reqs.filter(r => r.c === 'en_revision'), aprobados = reqs.filter(r => D.OK(r.c));
    const veto = E.vetos[per.id];
    let codigo = malos.length ? 'no_apto' : revision.length ? 'revision' : 'apto';
    if (ee.codigo === 'mal') codigo = 'no_apto';
    else if (ee.codigo === 'revision' && codigo === 'apto') codigo = 'revision';
    if (veto) codigo = 'no_apto';
    const motivos = [];
    if (veto) motivos.push('Acceso suspendido por ' + veto.quien + ': ' + veto.motivo);
    for (const r of malos) motivos.push(motivoReq(r));
    for (const m of ee.motivos) motivos.push('Empresa ' + D.razonCorta(emp.razon) + ' — ' + m);
    if (codigo === 'revision') {
      for (const r of revision) motivos.push(motivoReq(r));
      for (const r of ee.revision) motivos.push('Empresa — ' + motivoReq(r));
    }
    const r = {
      codigo, puede: codigo === 'apto', reqs, malos, revision, aprobados, motivos, empresa: ee, veto,
      porVencer: reqs.filter(x => x.c === 'por_vencer').concat(ee.porVencer),
      avance: reqs.length ? aprobados.length / reqs.length : 1,
      faltan: malos.map(x => ({ tipo: x.tipo, nombre: x.nombre, c: x.c, t: motivoReq(x) }))
    };
    E._cachePer[per.id] = r;
    return r;
  };
  D.TXT_PERSONA = { apto: 'APTO PARA INGRESAR', revision: 'EN REVISIÓN', no_apto: 'NO PUEDE INGRESAR' };
  D.TXT_EMPRESA = { ok: 'Habilitada', revision: 'En revisión', mal: 'No habilitada' };
  /* Las fases de la revisión de una persona (para la línea de tiempo). */
  D.fases = function (E, per) {
    const st = D.estadoPersona(E, per), reqs = st.reqs;
    const subidos = reqs.filter(r => r.c !== 'falta').length, autoMal = reqs.filter(r => r.c === 'auto_rechazado').length;
    const revMal = reqs.filter(r => r.c === 'observado' || r.c === 'rechazado').length;
    const ult = [...E.accesos].reverse().find(a => a.pid === per.id);
    return [
      { n: 'Registro', e: 'ok', t: 'Dado de alta ' + V.fmtCorto(V.iso(new Date(per.alta))) },
      { n: 'Carga de documentos', e: subidos === reqs.length ? 'ok' : subidos ? 'act' : 'pend', t: subidos + ' de ' + reqs.length + ' subidos' },
      { n: 'Validación automática', e: autoMal ? 'mal' : subidos === reqs.length ? 'ok' : subidos ? 'act' : 'pend', t: autoMal ? autoMal + ' no válido' + (autoMal > 1 ? 's' : '') : (subidos - autoMal) + ' válidos' },
      { n: 'Revisión documental', e: revMal ? 'mal' : st.aprobados.length === reqs.length ? 'ok' : st.revision.length ? 'act' : 'pend', t: st.aprobados.length + ' aprobados' + (st.revision.length ? ' · ' + st.revision.length + ' en revisión' : '') + (revMal ? ' · ' + revMal + ' por corregir' : '') },
      { n: 'Dictamen', e: st.codigo === 'apto' ? 'ok' : st.codigo === 'revision' ? 'act' : 'mal', t: D.TXT_PERSONA[st.codigo] },
      { n: 'Acceso en caseta', e: ult ? (ult.tipo === 'N' ? 'mal' : 'ok') : 'pend', t: ult ? (ult.tipo === 'E' ? 'Entró ' : ult.tipo === 'S' ? 'Salió ' : 'Acceso negado ') + V.fmtCorto(V.iso(new Date(ult.t))) + ' ' + hora(ult.t) : 'Todavía no ingresa' }
    ];
  };
  const hora = t => { const d = new Date(t); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  D.hora = hora;

  /* ── Contexto para validar un documento ── */
  D.contextoValidacion = function (E, ambito, owner, hoy) {
    const per = ambito === 'persona' ? E.personas[owner] : null;
    const emp = per ? E.empresas[per.empresaId] : E.empresas[owner];
    const ctx = { hoy: hoy || V.hoy(), pol: E.matriz.politica, persona: per, empresa: emp ? Object.assign({ razonCorta: D.razonCorta(emp.razon) }, emp) : {} };
    if (emp) {
      const sua = D.docsDe(E, emp.id, 'SUA').filter(d => d.auto && d.auto.veredicto !== 'rechazado' && !(d.rev && d.rev.decision !== 'aprobado')).pop();
      if (sua && sua.campos && sua.campos.periodo) ctx.sua = { periodo: sua.campos.periodo, nssLista: sua.campos.nssLista || [] };
      ctx.personal = Object.values(E.personas).filter(p => p.empresaId === emp.id && !p.baja);
    }
    return ctx;
  };
  /* Valida un documento ya leído (campos del OCR o de la muestra) y arma el registro. */
  D.armarDoc = function (E, o) {
    const ctx = D.contextoValidacion(E, o.ambito, o.owner, o.hoy);
    const auto = V.validar(o.tipo, o.campos, ctx);
    const campos = Object.assign({}, o.campos); delete campos.texto;
    return {
      id: o.id || D.id('D'), tipo: o.tipo, ambito: o.ambito, owner: o.owner, subido: o.subido || Date.now(), por: o.por || '', rol: o.rol || 'proveedor',
      archivo: o.archivo, ocr: o.ocr || null, campos, auto: { veredicto: auto.veredicto, checks: auto.checks, resumen: auto.resumen, vigencia: auto.vigencia },
      vigencia: auto.vigencia || null, rev: null
    };
  };

  /* ══════════════════ Datos de arranque (ficticios) ══════════════════ */
  const PERSONAS = [
    ['P01', 'E1', 'RAMIRO ESTEBAN', 'VILLARREAL', 'DUARTE', 'H', '1985-03-12', 'NL', 'Supervisor de montaje', ['altura']],
    ['P02', 'E1', 'LUIS FERNANDO', 'GARZA', 'TREVIÑO', 'H', '1990-07-21', 'NL', 'Técnico mecánico', ['altura', 'montacargas']],
    ['P03', 'E1', 'ANA KAREN', 'SALINAS', 'IBARRA', 'M', '1994-02-08', 'CH', 'Soldadora', ['soldadura']],
    ['P04', 'E1', 'JORGE ALBERTO', 'CANTÚ', 'LEAL', 'H', '1988-11-30', 'NL', 'Ayudante general', []],
    ['P05', 'E1', 'MIGUEL ÁNGEL', 'ROCHA', 'PEÑA', 'H', '1979-05-17', 'CL', 'Operador de montacargas', ['montacargas', 'conducir']],
    ['P06', 'E1', 'BRENDA YANETH', 'ELIZONDO', 'GARZA', 'M', '1992-09-03', 'NL', 'Supervisora de seguridad (EHS)', []],
    ['P07', 'E2', 'ÓSCAR IVÁN', 'MEDINA', 'CASTILLO', 'H', '1987-04-25', 'NL', 'Electricista', ['electrico', 'altura']],
    ['P08', 'E2', 'DANIELA SOFÍA', 'QUINTANILLA', 'REYES', 'M', '1996-12-14', 'TS', 'Técnica eléctrica', ['electrico']],
    ['P09', 'E2', 'HÉCTOR MANUEL', 'ORTIZ', 'ZAMORA', 'H', '1983-08-02', 'NL', 'Supervisor eléctrico', ['electrico']],
    ['P10', 'E3', 'JUAN CARLOS', 'MENDOZA', 'FLORES', 'H', '1991-01-19', 'GT', 'Andamiero', ['altura']],
    ['P11', 'E3', 'KARLA PATRICIA', 'ESPINOZA', 'LUNA', 'M', '1998-06-11', 'QT', 'Ayudante de andamios', ['altura']],
    ['P12', 'E3', 'RAÚL ALEJANDRO', 'VEGA', 'MONTES', 'H', '1986-10-27', 'GT', 'Supervisor de andamios', ['altura']]
  ];
  const EMPRESAS = [
    { id: 'E1', razon: 'MONTAJES INDUSTRIALES DEL NORTE, S.A. DE C.V.', rfc: V.rfcCompleta('MIN080512A3'), registroPatronal: 'Y5412345103', tipo: 'contratista', padre: null,
      servicio: 'Montaje y mantenimiento industrial', riesgo: 'alto', contacto: 'Ing. Sofía Treviño Garza', correo: 's.trevino@montajesnorte.ejemplo.mx', tel: '81 5555 0101' },
    { id: 'E2', razon: 'SERVICIOS ELÉCTRICOS REGIOMONTANOS, S.A. DE C.V.', rfc: V.rfcCompleta('SER150223K8'), registroPatronal: 'Y5498765102', tipo: 'contratista', padre: null,
      servicio: 'Instalaciones y mantenimiento eléctrico industrial', riesgo: 'alto', contacto: 'Lic. Arturo Benavides Cruz', correo: 'compras@electricosreg.ejemplo.mx', tel: '81 5555 0202' },
    { id: 'E3', razon: 'ANDAMIOS Y ALTURAS DEL BAJÍO, S.A. DE C.V.', rfc: V.rfcCompleta('AAB170309MN'), registroPatronal: 'C1234567890', tipo: 'subcontratista', padre: 'E1',
      servicio: 'Armado y renta de andamios industriales', riesgo: 'alto', contacto: 'Arq. Patricia Lozano Vera', correo: 'operaciones@andamiosbajio.ejemplo.mx', tel: '477 555 0303' },
    { id: 'E4', razon: 'LIMPIEZA INDUSTRIAL INTEGRAL, S. DE R.L. DE C.V.', rfc: V.rfcCompleta('LII190621H5'), registroPatronal: 'Y5476543109', tipo: 'contratista', padre: null,
      servicio: 'Limpieza industrial y manejo de residuos', riesgo: 'medio', contacto: 'Lic. Mariana Saldaña Ochoa', correo: 'm.saldana@limpiezaintegral.ejemplo.mx', tel: '81 5555 0404' }
  ];
  D.nssPara = function (per, semilla) {
    const r = M.azar('nss|' + per.curp + '|' + (semilla || ''));
    const nac = (V.curpDatos(per.curp) || { nacimiento: '1990' }).nacimiento;
    const alta = String(Math.max(+nac.slice(2, 4) + 18, 8 + Math.floor(r() * 14)) % 100).padStart(2, '0');
    const n = '43' + alta + nac.slice(2, 4) + String(Math.floor(r() * 10000)).padStart(4, '0');
    return n + V.nssDigito(n);
  };

  D.semilla = function (info) {
    const creada = info.creada || Date.now(), hoy0 = V.iso(new Date(creada));
    const E = {
      sala: info.sala || 'LOCAL', creada, planta: { nombre: info.planta || 'Planta Monterrey (demo)' },
      matriz: D.matrizBase(), empresas: {}, personas: {}, docs: {}, porOwner: {}, accesos: [], avisos: [], bitacora: [], vetos: {}, leidos: {}, portal: {},
      _cacheEmp: {}, _cachePer: {}, n: 0
    };
    const atras = (dias, horas, min) => creada - ((dias || 0) * 86400000) - ((horas || 0) * 3600000) - ((min || 0) * 60000);
    for (const e of EMPRESAS) {
      E.empresas[e.id] = Object.assign({}, e, { alta: atras(e.id === 'E4' ? 1 : 150 + +e.id.slice(1) * 7), invitacion: { t: atras(e.id === 'E4' ? 1 : 150), entro: e.id === 'E4' ? null : atras(149) } });
    }
    for (const x of PERSONAS) {
      const per = { id: x[0], empresaId: x[1], nombres: x[2], paterno: x[3], materno: x[4], puesto: x[8], actividades: x[9], alta: atras(40 + +x[0].slice(1)), qr: { n: 1, t: atras(40) } };
      per.curp = V.curpEsperada({ nombres: x[2], paterno: x[3], materno: x[4], sexo: x[5], nacimiento: x[6], entidad: x[7] });
      per.nss = D.nssPara(per);
      E.personas[per.id] = per;
    }
    let seq = 0;
    const subir = (ambito, owner, tipo, variante, hace, rev, extra) => {
      const subido = hace;
      const hoyDoc = tipo === 'SUA' ? hoy0 : V.iso(new Date(subido));
      const per = ambito === 'persona' ? E.personas[owner] : null, emp = per ? E.empresas[per.empresaId] : E.empresas[owner];
      const ctxM = { hoy: hoyDoc, persona: per, empresa: emp, planta: E.planta.nombre, personal: Object.values(E.personas).filter(p => p.empresaId === emp.id), faltaEnSua: extra && extra.faltaEnSua };
      if (per && ['IMSS'].includes(tipo)) ctxM.empleador = emp;
      const p = Object.assign(M.params(tipo, ctxM, variante), (extra && extra.p) || {});
      const campos = V.extraer(M.texto(p));
      const d = D.armarDoc(E, { id: 'S' + String(++seq).padStart(3, '0'), tipo, ambito, owner, subido, por: emp.contacto, archivo: { m: p }, campos, hoy: hoyDoc, ocr: { motor: 'muestra' } });
      if (rev) d.rev = { decision: rev[0], por: D.USUARIOS.revisor, t: rev[1], motivo: rev[2] || '', comentario: rev[3] || '', checklist: {}, vigencia: d.vigencia };
      guardarDoc(E, d);
      return d;
    };
    // Revisado unas horas después de subirlo (de 2 a 7 h)
    const aprobar = (ambito, owner, tipo, diasAtras, extra) => subir(ambito, owner, tipo, 'ok', atras(diasAtras, 9), ['aprobado', atras(diasAtras, 9) + (2 + (seq % 6)) * 3600000], extra);
    const BASE = ['INE', 'CURP', 'IMSS', 'MEDICO', 'INDUCCION'];
    const diasDe = { INE: 35, CURP: 35, IMSS: 2, MEDICO: 60, INDUCCION: 25, DC3_ALTURA: 40, DC3_MONTACARGAS: 41, DC3_SOLDADURA: 42, DC3_ELECTRICO: 43, LICENCIA: 44 };
    // Empresas
    for (const id of ['E1', 'E2', 'E3']) {
      aprobar('empresa', id, 'CSF', 20);
      if (id !== 'E2') aprobar('empresa', id, 'OPINION_SAT', 6);
      aprobar('empresa', id, 'OPINION_IMSS', 6);
      if (id !== 'E3') aprobar('empresa', id, 'REPSE', 120);
      aprobar('empresa', id, 'POLIZA_RC', 60);
    }
    // E2: la opinión del SAT se venció sola (vigencia de 30 días) → la empresa quedó bloqueada
    subir('empresa', 'E2', 'OPINION_SAT', 'ok', atras(37, 3), ['aprobado', atras(36, 2)], { p: { emision: V.sumaDias(hoy0, -38) } });
    // E3: su REPSE espera la revisión y todavía no sube el SUA
    subir('empresa', 'E3', 'REPSE', 'ok', atras(1, 3), null);
    // SUA del mes (E1 con todo su personal; a E2 le falta una persona)
    for (const id of ['E1', 'E2']) aprobar('empresa', id, 'SUA', 2, id === 'E2' ? { faltaEnSua: [E.personas.P09.nss] } : null);
    // Documentos de cada persona
    for (const pid of Object.keys(E.personas)) {
      const per = E.personas[pid];
      const reqs = BASE.concat(...per.actividades.map(a => D.ACTIVIDADES[a].docs));
      for (const tipo of reqs) {
        if (pid === 'P02' && tipo === 'MEDICO') { subir('persona', pid, tipo, 'ok', atras(355, 4), ['aprobado', atras(354, 2)], { p: { fecha: V.sumaDias(V.sumaMeses(hoy0, -12), 9) } }); continue; }
        if (pid === 'P03' && tipo === 'DC3_SOLDADURA') { subir('persona', pid, tipo, 'ok', atras(0, 2, 10), null); continue; }
        if (pid === 'P04' && tipo === 'INE') { subir('persona', pid, tipo, 'vencido', atras(1, 1), null); continue; }
        if (pid === 'P05' && tipo === 'LICENCIA') continue;
        if (pid === 'P09' && tipo === 'IMSS') continue;
        if (pid === 'P10' && tipo === 'DC3_ALTURA') { subir('persona', pid, tipo, 'ok', atras(3, 2), ['observado', atras(2, 1), 'Falta firma o sello', 'La constancia no trae la firma del instructor ni la del trabajador. Sube el DC-3 firmado.']); continue; }
        if (pid === 'P11' && (tipo === 'INDUCCION' || tipo === 'DC3_ALTURA')) continue;
        aprobar('persona', pid, tipo, diasDe[tipo] || 30);
      }
    }
    // P09: su alta en el IMSS acaba de llegar y no aparece en el SUA → la validación automática lo marca para revisarlo
    subir('persona', 'P09', 'IMSS', 'ok', atras(0, 5), null);
    // Accesos de hoy
    const acc = (pid, tipo, h, m, motivos) => E.accesos.push({ u: 'seed' + E.accesos.length, pid, tipo, t: atras(0, h, m), caseta: 'Acceso principal', motivos: motivos || [] });
    acc('P01', 'E', 26, 30); acc('P01', 'S', 14, 40); acc('P02', 'E', 26, 10); acc('P02', 'S', 14, 20);
    acc('P01', 'E', 3, 5); acc('P06', 'E', 2, 50); acc('P02', 'E', 2, 40);
    acc('P05', 'N', 2, 30, ['Falta: Licencia de conducir']);
    acc('P07', 'N', 2, 20, ['Empresa SERVICIOS ELÉCTRICOS REGIOMONTANOS — Opinión de cumplimiento del SAT (32-D): vencido']);
    acc('P12', 'N', 1, 50, ['Empresa ANDAMIOS Y ALTURAS DEL BAJÍO — Falta: Pago del SUA del mes']);
    E.accesos.sort((a, b) => a.t - b.t);
    // Avisos de arranque
    const aviso = (para, tipo, titulo, texto, t) => E.avisos.push({ u: 'seedav' + E.avisos.length, para, tipo, titulo, texto, t, canal: ['portal', 'correo'] });
    aviso('E1', 'mal', 'Documento no válido (validación automática)', 'La INE de JORGE ALBERTO CANTÚ LEAL venció. Sube una identificación vigente.', atras(1, 1));
    aviso('E1', 'mal', 'Intento de ingreso negado', 'MIGUEL ÁNGEL ROCHA PEÑA intentó ingresar: falta su licencia de conducir.', atras(0, 2, 30));
    aviso('E2', 'mal', 'Acceso suspendido: se venció la opinión del SAT', 'La opinión de cumplimiento del SAT venció. Mientras no se suba una nueva, su personal no puede ingresar a la planta.', atras(7, 0));
    aviso('E2', 'mal', 'Intento de ingreso negado', 'ÓSCAR IVÁN MEDINA CASTILLO intentó ingresar: la empresa no está habilitada.', atras(0, 2, 20));
    aviso('E3', 'aviso', 'Documento con observaciones', 'DC-3 Trabajos en altura de JUAN CARLOS MENDOZA FLORES: la constancia no trae la firma del instructor ni la del trabajador.', atras(2, 1));
    aviso('E4', 'info', 'Bienvenido al portal de proveedores', 'AVBA le dio de alta como proveedor de ' + E.planta.nombre + '. Suba los documentos de su empresa y registre a su personal.', atras(1, 0));
    aviso('planta', 'mal', 'Intentos de ingreso negados hoy', '3 personas intentaron ingresar sin la documentación completa.', atras(0, 1, 50));
    // Bitácora de arranque
    E.bitacora.push({ t: atras(1, 0), quien: D.USUARIOS.admin, rol: 'admin', accion: 'Alta de proveedor', detalle: E.empresas.E4.razon + ' (invitación enviada a ' + E.empresas.E4.correo + ')' });
    E.bitacora.sort((a, b) => a.t - b.t);
    E.n = 0;
    return E;
  };
  /* Después de copiar el estado (JSON), cada lista de documentos vuelve a apuntar a los mismos objetos. */
  D.reindexar = function (E) {
    E.porOwner = {};
    for (const d of Object.values(E.docs)) (E.porOwner[d.owner] = E.porOwner[d.owner] || []).push(d);
    for (const l of Object.values(E.porOwner)) l.sort((a, b) => a.subido - b.subido);
    E._cacheEmp = {}; E._cachePer = {};
    return E;
  };
  function guardarDoc(E, d) {
    E.docs[d.id] = d;
    (E.porOwner[d.owner] = E.porOwner[d.owner] || []).push(d);
    E.porOwner[d.owner].sort((a, b) => a.subido - b.subido);
    const o = d.ambito === 'persona' ? E.personas[d.owner] : E.empresas[d.owner];
    E.bitacora.push({ t: d.subido, quien: d.por || 'Proveedor', rol: d.rol || 'proveedor', accion: 'Subió documento', detalle: D.TIPOS[d.tipo].nombre + ' · ' + (o ? (o.razon || D.nombre(o)) : d.owner) + ' → validación automática: ' + ({ valido: 'válido', observado: 'válido con observaciones', rechazado: 'NO VÁLIDO' })[d.auto.veredicto] });
    if (d.rev) E.bitacora.push({ t: d.rev.t, quien: d.rev.por, rol: 'revisor', accion: 'Revisión documental', detalle: D.TIPOS[d.tipo].nombre + ' · ' + (o ? (o.razon || D.nombre(o)) : d.owner) + ' → ' + d.rev.decision });
  }

  /* ══════════════════ Operaciones ══════════════════ */
  function limpiaCache(E) { E._cacheEmp = {}; E._cachePer = {}; }
  function fotoEstatus(E) {
    limpiaCache(E);
    const per = {}, emp = {};
    for (const p of Object.values(E.personas)) if (!p.baja) per[p.id] = D.estadoPersona(E, p).codigo;
    for (const e of Object.values(E.empresas)) emp[e.id] = D.estadoEmpresa(E, e).codigo;
    return { per, emp };
  }
  function avisar(E, para, tipo, titulo, texto, t, ref) { E.avisos.push({ u: 'av' + (++E.n), para, tipo, titulo, texto, t, canal: ['portal', 'correo', 'whatsapp'], ref: ref || null }); }
  function cambios(E, antes, t) {
    const ahora = fotoEstatus(E);
    for (const id of Object.keys(ahora.emp)) {
      const a = antes.emp[id], b = ahora.emp[id], e = E.empresas[id];
      if (a === b || a == null) continue;
      if (b === 'ok') { avisar(E, id, 'ok', 'Documentación de la empresa completa', 'Todos los documentos de ' + e.razon + ' están aprobados y vigentes.', t); avisar(E, 'planta', 'ok', 'Proveedor habilitado', e.razon + ' ya tiene su documentación completa.', t); }
      else if (a === 'ok') avisar(E, id, 'mal', 'La empresa dejó de estar habilitada', D.estadoEmpresa(E, e).motivos.join(' · '), t);
    }
    for (const id of Object.keys(ahora.per)) {
      const a = antes.per[id], b = ahora.per[id], p = E.personas[id];
      if (a === b) continue;
      if (b === 'apto') { avisar(E, p.empresaId, 'ok', D.nombre(p) + ' ya puede ingresar a planta', 'Su documentación está completa: el QR ya le da acceso en caseta.', t, id); }
      else if (a === 'apto') avisar(E, p.empresaId, 'mal', D.nombre(p) + ' ya no puede ingresar', D.estadoPersona(E, p).motivos.slice(0, 3).join(' · '), t, id);
    }
  }
  const TEXTO_DECISION = { aprobado: 'Documento aprobado', observado: 'Documento con observaciones: corrígelo', rechazado: 'Documento rechazado' };
  D.aplicar = function (E, op) {
    const t = op.t || Date.now(), quien = op.quien || '', rol = op.rol || '';
    const bit = (accion, detalle) => E.bitacora.push({ t, quien, rol, accion, detalle });
    const antes = fotoEstatus(E);
    switch (op.k) {
      case 'planta': if (op.nombre) E.planta.nombre = String(op.nombre).slice(0, 80); break;
      case 'emp_alta': {
        const e = Object.assign({}, op.e, { alta: t, invitacion: { t, entro: null } });
        if (!e.id || E.empresas[e.id]) return E;
        E.empresas[e.id] = e;
        bit('Alta de proveedor', e.razon + (e.padre ? ' (subcontratista de ' + (E.empresas[e.padre] || {}).razon + ')' : '') + ' · invitación a ' + e.correo);
        avisar(E, e.id, 'info', 'Bienvenido al portal de proveedores', (e.padre ? (E.empresas[e.padre] || {}).razon + ' le registró como subcontratista' : 'AVBA le dio de alta como proveedor') + ' de ' + E.planta.nombre + '. Suba los documentos de su empresa y registre a su personal.', t);
        if (e.padre) avisar(E, 'avba', 'info', 'Subcontratista registrado', e.razon + ' (de ' + (E.empresas[e.padre] || {}).razon + ')', t);
        break;
      }
      case 'portal': {
        const e = E.empresas[op.empresaId];
        if (e && e.invitacion && !e.invitacion.entro) { e.invitacion.entro = t; bit('Entró al portal', e.razon); }
        break;
      }
      case 'per_alta': {
        const p = Object.assign({}, op.p, { alta: t, qr: { n: 1, t } });
        if (!p.id || E.personas[p.id] || !E.empresas[p.empresaId]) return E;
        E.personas[p.id] = p;
        bit('Registró a una persona', D.nombre(p) + ' · ' + E.empresas[p.empresaId].razon);
        break;
      }
      case 'per_edit': {
        const p = E.personas[op.id];
        if (!p) return E;
        for (const k of ['puesto', 'actividades', 'tel', 'correo']) if (op.c && op.c[k] !== undefined) p[k] = op.c[k];
        bit('Cambió los datos de una persona', D.nombre(p) + (op.c && op.c.actividades ? ' · actividades: ' + (op.c.actividades.map(a => D.ACTIVIDADES[a].nombre).join(', ') || 'ninguna') : ''));
        break;
      }
      case 'per_baja': {
        const p = E.personas[op.id];
        if (!p) return E;
        p.baja = t; bit('Dio de baja a una persona', D.nombre(p));
        break;
      }
      case 'doc_sub': {
        if (!op.d || E.docs[op.d.id] || !D.TIPOS[op.d.tipo]) return E;
        const d = JSON.parse(JSON.stringify(op.d));          // copia: la operación no se toca (se vuelve a aplicar al recalcular)
        d.subido = t; d.por = quien; d.rol = rol;
        guardarDoc(E, d);
        const o = d.ambito === 'persona' ? E.personas[d.owner] : E.empresas[d.owner];
        const empId = d.ambito === 'persona' ? (o && o.empresaId) : d.owner;
        const de = D.TIPOS[d.tipo].nombre + (d.ambito === 'persona' && o ? ' de ' + D.nombre(o) : '');
        if (d.auto.veredicto === 'rechazado') avisar(E, empId, 'mal', 'Documento no válido (validación automática)', de + ': ' + (d.auto.checks.find(x => x.n === 'error') || {}).t, t, d.id);
        else avisar(E, 'avba', d.auto.veredicto === 'observado' ? 'aviso' : 'info', 'Nuevo documento en revisión', de + (d.auto.veredicto === 'observado' ? ' (con observaciones de la validación automática)' : ''), t, d.id);
        break;
      }
      case 'doc_rev': {
        const d = E.docs[op.id];
        if (!d || !['aprobado', 'observado', 'rechazado'].includes(op.decision)) return E;
        d.rev = { decision: op.decision, por: quien, t, motivo: op.motivo || '', comentario: String(op.comentario || '').slice(0, 500), checklist: op.checklist || {}, vigencia: op.vigencia || d.vigencia };
        const o = d.ambito === 'persona' ? E.personas[d.owner] : E.empresas[d.owner];
        const empId = d.ambito === 'persona' ? (o && o.empresaId) : d.owner;
        const de = D.TIPOS[d.tipo].nombre + (d.ambito === 'persona' && o ? ' de ' + D.nombre(o) : '');
        E.bitacora.push({ t, quien, rol, accion: 'Revisión documental', detalle: de + ' → ' + op.decision + (op.motivo ? ' (' + op.motivo + ')' : '') });
        avisar(E, empId, op.decision === 'aprobado' ? 'ok' : 'mal', TEXTO_DECISION[op.decision], de + (op.decision === 'aprobado' ? (d.rev.vigencia ? ' · vigente hasta ' + V.fmt(d.rev.vigencia) : '') : ': ' + (op.motivo || '') + (op.comentario ? ' — ' + op.comentario : '')), t, d.id);
        break;
      }
      case 'induccion': {
        const p = E.personas[op.pid];
        if (!p) return E;
        const emp = E.empresas[p.empresaId], hoy = V.iso(new Date(t));
        const params = M.params('INDUCCION', { hoy, persona: p, empresa: emp, planta: E.planta.nombre }, 'ok');
        params.fecha = hoy; params.calif = Math.round(100 * (op.aciertos || 0) / (op.total || 1));
        const d = D.armarDoc(E, { id: op.docId || D.id('D'), tipo: 'INDUCCION', ambito: 'persona', owner: p.id, subido: t, por: 'Inducción en línea', rol: 'sistema', archivo: { m: params }, campos: V.extraer(M.texto(params)), hoy, ocr: { motor: 'sistema' } });
        d.rev = { decision: 'aprobado', por: 'Sistema · examen en línea (' + op.aciertos + ' de ' + op.total + ')', t, motivo: '', comentario: 'Constancia generada al aprobar la inducción en línea', checklist: {}, vigencia: d.vigencia };
        guardarDoc(E, d);
        avisar(E, p.empresaId, 'ok', 'Inducción en línea aprobada', D.nombre(p) + ' aprobó la inducción de seguridad (' + op.aciertos + ' de ' + op.total + '). Vigente hasta ' + V.fmt(d.vigencia) + '.', t, p.id);
        break;
      }
      case 'qr_nuevo': {
        const p = E.personas[op.pid];
        if (!p) return E;
        p.qr = { n: p.qr.n + 1, t };
        bit('Reemplazó el QR', D.nombre(p) + ' (el anterior dejó de servir)');
        break;
      }
      case 'acceso': {
        const p = E.personas[op.pid];
        if (!p || !['E', 'S', 'N'].includes(op.tipo)) return E;
        E.accesos.push({ u: op.u, pid: p.id, tipo: op.tipo, t, caseta: op.caseta || 'Acceso principal', motivos: (op.motivos || []).slice(0, 6), quien });
        if (op.tipo === 'N') {
          avisar(E, p.empresaId, 'mal', 'Intento de ingreso negado', D.nombre(p) + ': ' + (op.motivos || []).slice(0, 2).join(' · '), t, p.id);
          avisar(E, 'planta', 'mal', 'Intento de ingreso negado', D.nombre(p) + ' (' + E.empresas[p.empresaId].razon + ')', t, p.id);
        }
        bit(op.tipo === 'E' ? 'Entrada en caseta' : op.tipo === 'S' ? 'Salida en caseta' : 'Acceso negado en caseta', D.nombre(p) + (op.tipo === 'N' ? ' · ' + (op.motivos || [])[0] : ''));
        break;
      }
      case 'veto': {
        const p = E.personas[op.pid];
        if (!p) return E;
        if (op.quitar) { delete E.vetos[p.id]; bit('Quitó la suspensión', D.nombre(p)); }
        else { E.vetos[p.id] = { motivo: String(op.motivo || '').slice(0, 200), quien, t }; bit('Suspendió el acceso', D.nombre(p) + ' · ' + op.motivo); }
        break;
      }
      case 'leido': if (op.para) E.leidos[op.para] = t; break;
      case 'matriz': {
        if (!op.m) return E;
        const m = E.matriz;
        for (const k of Object.keys(op.m.empresa || {})) if (k in m.empresa) m.empresa[k] = !!op.m.empresa[k];
        for (const k of Object.keys(op.m.persona || {})) if (k in m.persona) m.persona[k] = !!op.m.persona[k];
        if (typeof op.m.actividades === 'boolean') m.actividades = op.m.actividades;
        for (const k of Object.keys(op.m.politica || {})) if (k in m.politica && +op.m.politica[k] > 0) m.politica[k] = +op.m.politica[k];
        bit('Cambió la matriz documental', op.resumen || '');
        break;
      }
      case 'aviso_manual': {
        avisar(E, op.para, op.tipo || 'info', String(op.titulo || '').slice(0, 120), String(op.texto || '').slice(0, 2000), t);
        bit('Envió un aviso', (E.empresas[op.para] || {}).razon + ' · ' + op.titulo);
        break;
      }
      default: return E;
    }
    cambios(E, antes, t);
    limpiaCache(E);
    return E;
  };

  /* ── Consultas para los tableros ── */
  D.cola = function (E) {
    const out = [];
    for (const lista of Object.values(E.porOwner)) {
      const ult = {};
      for (const d of lista) ult[d.tipo] = d;
      for (const d of Object.values(ult)) if (d.auto.veredicto !== 'rechazado' && !d.rev) out.push(d);
    }
    return out.sort((a, b) => a.subido - b.subido);
  };
  D.dentro = function (E) {
    const ult = {};
    for (const a of E.accesos) if (a.tipo !== 'N') ult[a.pid] = a;
    const hace16 = Date.now() - 16 * 3600000;
    return Object.values(ult).filter(a => a.tipo === 'E' && a.t >= hace16).map(a => ({ a, p: E.personas[a.pid] })).filter(x => x.p);
  };
  D.kpis = function (E) {
    const per = Object.values(E.personas).filter(p => !p.baja), emp = Object.values(E.empresas);
    const st = per.map(p => D.estadoPersona(E, p));
    const docs = Object.values(E.docs), revisados = docs.filter(d => d.rev && d.rol !== 'sistema' && d.rev.por !== 'Sistema');
    const hoyIni = new Date(); hoyIni.setHours(0, 0, 0, 0);
    const cola = D.cola(E);
    const prom = revisados.length ? revisados.reduce((s, d) => s + (d.rev.t - d.subido), 0) / revisados.length : 0;
    const acHoy = E.accesos.filter(a => a.t >= +hoyIni);
    const porVencer = [];
    for (const p of per) for (const r of D.estadoPersona(E, p).reqs) if (r.c === 'por_vencer' || (r.c === 'vigente' && r.n != null && r.n <= 30)) porVencer.push({ quien: D.nombre(p), empresa: E.empresas[p.empresaId].razon, nombre: r.nombre, vig: r.vig, n: r.n, pid: p.id });
    for (const e of emp) for (const r of D.estadoEmpresa(E, e).reqs) if (r.c === 'por_vencer' || (r.c === 'vigente' && r.n != null && r.n <= 30)) porVencer.push({ quien: e.razon, empresa: e.razon, nombre: r.nombre, vig: r.vig, n: r.n, eid: e.id });
    porVencer.sort((a, b) => a.n - b.n);
    return {
      empresas: emp.length, habilitadas: emp.filter(e => D.estadoEmpresa(E, e).habilitada).length,
      personas: per.length, aptos: st.filter(s => s.codigo === 'apto').length, revision: st.filter(s => s.codigo === 'revision').length, noAptos: st.filter(s => s.codigo === 'no_apto').length,
      cola: cola.length, colaAlertas: cola.filter(d => d.auto.veredicto === 'observado').length, masVieja: cola.length ? cola[0].subido : null,
      autoRechazados: docs.filter(d => d.auto.veredicto === 'rechazado').length, docs: docs.length,
      revisadosHoy: revisados.filter(d => d.rev.t >= +hoyIni).length, promRevisionMin: Math.round(prom / 60000),
      entradasHoy: acHoy.filter(a => a.tipo === 'E').length, negadosHoy: acHoy.filter(a => a.tipo === 'N').length, dentro: D.dentro(E).length,
      porVencer
    };
  };
  D.subsDe = (E, id) => Object.values(E.empresas).filter(e => e.padre === id);
  D.personasDe = (E, id) => Object.values(E.personas).filter(p => p.empresaId === id && !p.baja).sort((a, b) => D.nombre(a).localeCompare(D.nombre(b)));
  D.avisosPara = (E, para) => E.avisos.filter(a => a.para === para).sort((a, b) => b.t - a.t);
  D.noLeidos = (E, para) => { const l = E.leidos[para] || 0; return E.avisos.filter(a => a.para === para && a.t > l).length; };
})(typeof window !== 'undefined' ? window : globalThis);
