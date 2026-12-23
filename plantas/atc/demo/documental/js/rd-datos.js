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
    CSF: { nombre: 'Constancia de situación fiscal', ambito: 'empresa', icono: 'documento', ayuda: 'Se descarga del portal del SAT. Que tenga 90 días o menos.', checklist: ['El RFC y la razón social son los de la empresa', 'Estatus en el padrón: ACTIVO', 'Domicilio fiscal y régimen completos'] },
    OPINION_SAT: { nombre: 'Opinión de cumplimiento del SAT (32-D)', ambito: 'empresa', icono: 'medalla', ayuda: 'Portal del SAT → Opinión del cumplimiento. POSITIVA y de 30 días o menos.', checklist: ['Sentido POSITIVO', 'Emitida hace 30 días o menos', 'El folio y el código QR del documento no están alterados'] },
    OPINION_IMSS: { nombre: 'Opinión de cumplimiento del IMSS', ambito: 'empresa', icono: 'estetoscopio', ayuda: 'IMSS Digital → Opinión de cumplimiento. POSITIVA y de 30 días o menos.', checklist: ['Sentido POSITIVO', 'El registro patronal es el de la empresa', 'Emitida hace 30 días o menos'] },
    REPSE: { nombre: 'Registro REPSE (STPS)', ambito: 'empresa', icono: 'lista', ayuda: 'Aviso de registro en el padrón de servicios especializados (STPS). Vigente (3 años).', checklist: ['Registro vigente', 'Las actividades registradas incluyen el servicio contratado', 'El RFC es el de la empresa'] },
    SUA: { nombre: 'Pago del SUA del mes', ambito: 'empresa', icono: 'calendario', ayuda: 'Resumen de liquidación del SUA y su comprobante de pago bancario del último mes.', checklist: ['Es el último periodo que debía pagarse', 'Trae el comprobante de pago bancario', 'Aparece el personal que va a ingresar'] },
    POLIZA_RC: { nombre: 'Póliza de responsabilidad civil', ambito: 'empresa', icono: 'escudo', ayuda: 'Póliza vigente con la suma asegurada mínima que pide la planta.', checklist: ['Suma asegurada suficiente', 'Vigente durante el contrato', 'El asegurado es la empresa'] },
    CONTRATO: { nombre: 'Contrato u orden de compra', ambito: 'empresa', icono: 'permiso', ayuda: 'El contrato o la orden de compra vigente con la planta.', checklist: ['Firmado por ambas partes', 'Vigente', 'El objeto corresponde al servicio'] },
    INE: { nombre: 'Identificación oficial (INE)', ambito: 'persona', icono: 'credencial', ayuda: 'Foto del frente y del reverso, completa, sin reflejos.', checklist: ['La fotografía corresponde a la persona', 'Sin alteraciones, tachaduras ni recortes', 'Frente y reverso legibles'] },
    CURP: { nombre: 'CURP', ambito: 'persona', icono: 'codigo', ayuda: 'Constancia de la CURP (gob.mx/curp).', checklist: ['Es la constancia oficial', 'El nombre y la CURP coinciden con el registro'] },
    IMSS: { nombre: 'Alta en el IMSS (vigencia de derechos)', ambito: 'persona', icono: 'estetoscopio', ayuda: 'Constancia de vigencia de derechos o aviso de afiliación de 30 días o menos.', checklist: ['Documento del IMSS', 'El patrón es la empresa', 'El NSS coincide con el registro'] },
    MEDICO: { nombre: 'Certificado médico de aptitud', ambito: 'persona', icono: 'pulso', ayuda: 'Examen médico con resultado APTO (vale 12 meses).', checklist: ['Firma y cédula profesional del médico', 'Resultado APTO para el puesto', 'Del último año'] },
    INDUCCION: { nombre: 'Inducción de seguridad de la planta', ambito: 'persona', icono: 'casco', ayuda: 'Constancia de la inducción (vale 6 meses). También se puede tomar en línea.', checklist: ['Constancia con la calificación aprobatoria', 'Del último semestre'] },
    DC3_ALTURA: { nombre: 'DC-3 Trabajos en altura', ambito: 'persona', icono: 'escalera', ayuda: 'Constancia DC-3 del curso de trabajos en altura (NOM-009-STPS).', checklist: ['Formato DC-3 completo y firmado', 'Agente capacitador con registro STPS', 'El curso corresponde a la actividad'] },
    DC3_CONFINADOS: { nombre: 'DC-3 Espacios confinados', ambito: 'persona', icono: 'confinado', ayuda: 'Constancia DC-3 del curso de espacios confinados (NOM-033-STPS).', checklist: ['Formato DC-3 completo y firmado', 'Agente capacitador con registro STPS', 'El curso corresponde a la actividad'] },
    DC3_ELECTRICO: { nombre: 'DC-3 Trabajos eléctricos', ambito: 'persona', icono: 'rayo', ayuda: 'Constancia DC-3 del curso de seguridad eléctrica (NOM-029-STPS).', checklist: ['Formato DC-3 completo y firmado', 'Agente capacitador con registro STPS', 'El curso corresponde a la actividad'] },
    DC3_SOLDADURA: { nombre: 'DC-3 Soldadura y corte', ambito: 'persona', icono: 'fuego', ayuda: 'Constancia DC-3 del curso de soldadura y corte (NOM-027-STPS).', checklist: ['Formato DC-3 completo y firmado', 'Agente capacitador con registro STPS', 'El curso corresponde a la actividad'] },
    DC3_MONTACARGAS: { nombre: 'DC-3 Operación de montacargas', ambito: 'persona', icono: 'grua', ayuda: 'Constancia DC-3 del curso de montacargas (NOM-006-STPS).', checklist: ['Formato DC-3 completo y firmado', 'Agente capacitador con registro STPS', 'El curso corresponde a la actividad'] },
    LICENCIA: { nombre: 'Licencia de conducir', ambito: 'persona', icono: 'llave', ayuda: 'Licencia vigente del tipo que pide el vehículo.', checklist: ['Tipo de licencia adecuado al vehículo', 'Vigente', 'La fotografía corresponde a la persona'] }
  };
  D.ACTIVIDADES = {
    altura: { nombre: 'Trabajos en altura', nom: 'NOM-009-STPS', icono: 'escalera', docs: ['DC3_ALTURA'] },
    confinados: { nombre: 'Espacios confinados', nom: 'NOM-033-STPS', icono: 'confinado', docs: ['DC3_CONFINADOS'] },
    electrico: { nombre: 'Trabajos eléctricos', nom: 'NOM-029-STPS', icono: 'rayo', docs: ['DC3_ELECTRICO'] },
    soldadura: { nombre: 'Soldadura y corte', nom: 'NOM-027-STPS', icono: 'fuego', docs: ['DC3_SOLDADURA'] },
    montacargas: { nombre: 'Montacargas', nom: 'NOM-006-STPS', icono: 'grua', docs: ['DC3_MONTACARGAS'] },
    conducir: { nombre: 'Conduce vehículos', nom: '', icono: 'llave', docs: ['LICENCIA'] }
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
    if (r.c === 'auto_rechazado') return r.nombre + ': no pasó la validación automática (' + ((r.doc.auto.checks.find(x => x.n === 'error') || {}).t || 'revísalo') + ')';
    if (r.c === 'observado' || r.c === 'rechazado') return r.nombre + ': ' + (r.doc.rev.motivo || 'corregir') + (r.doc.rev.comentario ? ' — ' + r.doc.rev.comentario : '');
    if (r.c === 'vencido') return r.nombre + ': venció el ' + V.fmt(r.vig);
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
    ['P12', 'E3', 'RAÚL ALEJANDRO', 'VEGA', 'MONTES', 'H', '1986-10-27', 'GT', 'Supervisor de andamios', ['altura']],
    // El resto del personal de la planta (todo inventado): llena los tableros de accesos, servicio médico e incidencias
    ['P13', 'E1', 'CÉSAR ALONSO', 'TAMEZ', 'GALINDO', 'H', '1989-06-14', 'NL', 'Mecánico industrial', ['altura']],
    ['P14', 'E1', 'ROSA ISELA', 'CAVAZOS', 'MONTEMAYOR', 'M', '1993-10-02', 'NL', 'Técnica en instrumentación', []],
    ['P15', 'E5', 'ARTURO DANIEL', 'GUAJARDO', 'SEPÚLVEDA', 'H', '1984-02-19', 'NL', 'Operador de grúa', ['conducir', 'altura']],
    ['P16', 'E5', 'JESÚS EDUARDO', 'BARRERA', 'ZAPATA', 'H', '1990-09-08', 'CL', 'Maniobrista', ['altura']],
    ['P17', 'E5', 'MARIO ALBERTO', 'LOZANO', 'CEPEDA', 'H', '1987-12-25', 'NL', 'Rigger', ['altura']],
    ['P18', 'E5', 'GABRIELA', 'ARREDONDO', 'OCHOA', 'M', '1995-03-30', 'NL', 'Señalera de maniobras', []],
    ['P19', 'E5', 'FRANCISCO JAVIER', 'RENDÓN', 'TREVIÑO', 'H', '1981-07-11', 'TS', 'Supervisor de maniobras', ['altura']],
    ['P20', 'E6', 'VÍCTOR HUGO', 'SALAZAR', 'DE LA FUENTE', 'H', '1988-05-05', 'NL', 'Pintor industrial', ['altura']],
    ['P21', 'E6', 'ADRIANA', 'VILLASEÑOR', 'GARZA', 'M', '1997-01-23', 'NL', 'Pintora industrial', []],
    ['P22', 'E6', 'ROBERTO CARLOS', 'MONTEMAYOR', 'LEAL', 'H', '1992-08-17', 'NL', 'Preparador de superficies', ['confinados']],
    ['P23', 'E6', 'SERGIO', 'GALINDO', 'TAMEZ', 'H', '1979-11-04', 'SP', 'Supervisor de pintura', []],
    ['P24', 'E7', 'MARÍA FERNANDA', 'CEPEDA', 'BARRERA', 'M', '1991-04-09', 'NL', 'Cocinera', []],
    ['P25', 'E7', 'PATRICIA', 'ZAPATA', 'RENDÓN', 'M', '1986-09-28', 'NL', 'Auxiliar de cocina', []],
    ['P26', 'E7', 'MANUEL', 'OCHOA', 'GUAJARDO', 'H', '1994-12-12', 'NL', 'Auxiliar de comedor', []]
  ];
  const EMPRESAS = [
    { id: 'E1', razon: 'MONTAJES INDUSTRIALES DEL NORTE, S.A. DE C.V.', rfc: V.rfcCompleta('MIN080512A3'), registroPatronal: 'Y5412345103', tipo: 'contratista', padre: null,
      servicio: 'Montaje y mantenimiento industrial', riesgo: 'alto', contacto: 'Ing. Sofía Treviño Garza', correo: 's.trevino@montajesnorte.ejemplo.mx', tel: '81 5555 0101' },
    { id: 'E2', razon: 'SERVICIOS ELÉCTRICOS REGIOMONTANOS, S.A. DE C.V.', rfc: V.rfcCompleta('SER150223K8'), registroPatronal: 'Y5498765102', tipo: 'contratista', padre: null,
      servicio: 'Instalaciones y mantenimiento eléctrico industrial', riesgo: 'alto', contacto: 'Lic. Arturo Benavides Cruz', correo: 'compras@electricosreg.ejemplo.mx', tel: '81 5555 0202' },
    { id: 'E3', razon: 'ANDAMIOS Y ALTURAS DEL BAJÍO, S.A. DE C.V.', rfc: V.rfcCompleta('AAB170309MN'), registroPatronal: 'C1234567890', tipo: 'subcontratista', padre: 'E1',
      servicio: 'Armado y renta de andamios industriales', riesgo: 'alto', contacto: 'Arq. Patricia Lozano Vera', correo: 'operaciones@andamiosbajio.ejemplo.mx', tel: '477 555 0303' },
    { id: 'E4', razon: 'LIMPIEZA INDUSTRIAL INTEGRAL, S. DE R.L. DE C.V.', rfc: V.rfcCompleta('LII190621H5'), registroPatronal: 'Y5476543109', tipo: 'contratista', padre: null,
      servicio: 'Limpieza industrial y manejo de residuos', riesgo: 'medio', contacto: 'Lic. Mariana Saldaña Ochoa', correo: 'm.saldana@limpiezaintegral.ejemplo.mx', tel: '81 5555 0404' },
    { id: 'E5', razon: 'MANIOBRAS Y GRÚAS DEL NORESTE, S.A. DE C.V.', rfc: V.rfcCompleta('MGN140317QW'), registroPatronal: 'Y5423456107', tipo: 'contratista', padre: null, altaDias: 46,
      servicio: 'Maniobras e izaje de cargas con grúa', riesgo: 'alto', contacto: 'Ing. Ramón Cantú Elizondo', correo: 'r.cantu@gruasnoreste.ejemplo.mx', tel: '81 5555 0505' },
    { id: 'E6', razon: 'RECUBRIMIENTOS INDUSTRIALES DEL NORTE, S.A. DE C.V.', rfc: V.rfcCompleta('RIN160902LP'), registroPatronal: 'Y5487654104', tipo: 'contratista', padre: null, altaDias: 38,
      servicio: 'Pintura y recubrimientos industriales', riesgo: 'medio', contacto: 'Arq. Lorena Vázquez Pérez', correo: 'l.vazquez@recubrimientosnorte.ejemplo.mx', tel: '81 5555 0606' },
    { id: 'E7', razon: 'ALIMENTOS Y COMEDORES REGIOS, S.A. DE C.V.', rfc: V.rfcCompleta('ACR180514BT'), registroPatronal: 'Y5465432108', tipo: 'contratista', padre: null, altaDias: 31,
      servicio: 'Comedor industrial', riesgo: 'bajo', contacto: 'Lic. Andrea Montes Rivera', correo: 'a.montes@comedoresregios.ejemplo.mx', tel: '81 5555 0707' }
  ];
  D.nssPara = function (per, semilla) {
    const r = M.azar('nss|' + per.curp + '|' + (semilla || ''));
    const nac = (V.curpDatos(per.curp) || { nacimiento: '1990' }).nacimiento;
    const alta = String(Math.max(+nac.slice(2, 4) + 18, 8 + Math.floor(r() * 14)) % 100).padStart(2, '0');
    const n = '43' + alta + nac.slice(2, 4) + String(Math.floor(r() * 10000)).padStart(4, '0');
    return n + V.nssDigito(n);
  };

  /* ══════════════════ Servicio médico e incidencias ══════════════════ */
  /* Tensión arterial: los límites de la plataforma (api/medico.json, NOM-030-SSA2-2009): apto de 100/60 a 139/89 mmHg. */
  D.TA = { maxSis: 139, maxDia: 89, minSis: 100, minDia: 60, fcMin: 60, fcMax: 100 };
  D.CAT_TA = [['BAJA', 'Presión baja'], ['OPTIMA', 'Óptima'], ['NORMAL', 'Normal'], ['ALTA', 'Normal alta'], ['HTA1', 'Hipertensión grado 1'], ['HTA2', 'Hipertensión grado 2'], ['HTA3', 'Hipertensión grado 3']];
  D.categoriaTA = function (s, d) {
    if (s < D.TA.minSis || d < D.TA.minDia) return 'BAJA';
    if (s >= 180 || d >= 110) return 'HTA3';
    if (s >= 160 || d >= 100) return 'HTA2';
    if (s >= 140 || d >= 90) return 'HTA1';
    if (s >= 130 || d >= 85) return 'ALTA';
    if (s >= 120 || d >= 80) return 'NORMAL';
    return 'OPTIMA';
  };
  D.aptoTA = (s, d) => s >= D.TA.minSis && s <= D.TA.maxSis && d >= D.TA.minDia && d <= D.TA.maxDia;
  D.nombreTA = c => (D.CAT_TA.find(x => x[0] === c) || [, ''])[1];
  D.MEDICOS = ['Enf. Laura Cantú Reyna', 'Dr. Ernesto Villalobos Peña'];
  /* Incidencias: en el ingreso a planta (las registra la caseta) y en área operativa (las levanta el supervisor de seguridad). */
  D.INC = {
    ingreso: { nombre: 'En el ingreso a planta', quien: 'Caseta', tipos: { TELEFONO: ['Teléfono sin permiso', 'telefono'], ALCOHOL: ['Alcoholímetro positivo', 'alcohol'], CONDUCTA: ['Mala conducta', 'conducta'], PROBLEMA: ['Problema con la persona', 'alerta'], OTRO: ['Otra incidencia en el ingreso', 'mas'] } },
    operativa: { nombre: 'En área operativa', quien: 'Supervisor de seguridad', tipos: { S_EPP: ['Mal uso del EPP', 'casco'], S_ACTO: ['Acto inseguro', 'rayo'], S_SENAL: ['No respeta señalamientos o barricadas', 'cono'], S_EQUIPO: ['Sin el equipo adecuado', 'llave'], S_TRABAJO: ['Trabajo mal ejecutado', 'herramienta'], S_PERMISO: ['Sin permiso de trabajo', 'permiso'], S_OTRO: ['Otra incidencia', 'mas'] } }
  };
  D.ambitoInc = tipo => D.INC.operativa.tipos[tipo] ? 'operativa' : 'ingreso';
  D.nombreInc = tipo => (D.INC[D.ambitoInc(tipo)].tipos[tipo] || ['Incidencia'])[0];
  D.iconoInc = tipo => (D.INC[D.ambitoInc(tipo)].tipos[tipo] || [, 'alerta'])[1];
  D.SUPERVISORES = ['Ing. Héctor Treviño · Seguridad industrial', 'Lic. Daniela Garza · EHS', 'Ing. Omar Salinas · Supervisión de obra'];
  D.LUGARES = ['Nave 1 · Ensamble', 'Nave 2 · Pintura', 'Subestación eléctrica', 'Patio de maniobras', 'Área de calderas', 'Torre de enfriamiento', 'Almacén general', 'Comedor'];
  const LUGAR_DE = { E1: [0, 4, 5, 6], E2: [2], E3: [0, 5], E5: [3], E6: [1], E7: [7] };
  const TXT_INC = {
    TELEFONO: ['Traía su teléfono sin pase de ingreso. Se quedó resguardado en caseta.', 'Intentó ingresar con su teléfono personal sin permiso autorizado.', 'Llevaba un teléfono con cámara a un área restringida.'],
    ALCOHOL: ['Prueba de alcoholímetro positiva. No se le permitió el ingreso y se avisó a su supervisor.'],
    CONDUCTA: ['Se negó a la revisión de pertenencias en el filtro de ingreso.', 'Discutió con el guardia en el filtro de ingreso.'],
    PROBLEMA: ['Llegó sin su equipo de protección completo.', 'Quiso ingresar a un compañero sin registro.'],
    OTRO: ['Olvidó su pase; se validó con su identificación oficial.', 'Llegó en un vehículo sin permiso de estacionamiento.'],
    S_EPP: ['Sin lentes de seguridad en el área de esmerilado.', 'Arnés sin línea de vida a más de 1.80 m.', 'Guantes inadecuados para la tarea.', 'Sin protección auditiva en área de ruido.'],
    S_ACTO: ['Pasó por debajo de una carga suspendida.', 'Usó el celular mientras operaba equipo.', 'Retiró la guarda de una esmeriladora.'],
    S_SENAL: ['Cruzó la barricada del área de maniobras.', 'Ignoró la señal de área restringida.'],
    S_EQUIPO: ['Escalera en mal estado.', 'Extensión eléctrica sin tierra física.', 'Herramienta hechiza.'],
    S_TRABAJO: ['Soldadura con porosidad: se pidió retrabajo.', 'Andamio armado sin rodapié.', 'Pintura aplicada sin la preparación de la superficie.'],
    S_PERMISO: ['Trabajo en caliente sin permiso vigente.', 'Ingresó a espacio confinado sin permiso de trabajo.'],
    S_OTRO: ['Área de trabajo desordenada.', 'Residuos fuera de su contenedor.']
  };
  const ACCIONES = ['Plática de seguridad de 5 minutos con la cuadrilla', 'Se corrigió en el momento', 'Retroalimentación al supervisor del contratista', 'Se detuvo la actividad hasta corregir', 'Se repuso el equipo de protección', 'Se reforzó la barricada y la señalización'];
  const pesado = (r, l) => { let t = 0; for (const x of l) t += x[1]; let v = r() * t; for (const x of l) { v -= x[1]; if (v < 0) return x[0]; } return l[l.length - 1][0]; };
  const elegir = (r, l) => l[Math.floor(r() * l.length) % l.length];

  /* ── 14 días de operación de la planta, hasta el momento en que se abre la demostración ──
     Entradas y salidas de quien estaba en regla (turno de día 05:30–18:30 o de noche), los intentos negados de quien no,
     la toma de tensión arterial al llegar (6 de cada 10) y las incidencias del ingreso y del área operativa.
     Siempre llega hasta AHORA (no hasta que se creó la sala): una sala creada ayer, o abierta de madrugada, se ve viva igual.
     Cada persona y cada día tienen su propio azar (la sala, la fecha y la persona) y su propio id: todos los equipos ven lo
     mismo de cada día —sólo cambia hasta qué hora, la de cada equipo— y un «inc_cerrar» apunta a la misma incidencia en todos.
     Sólo dentro de los 14 días del tablero (D.ultimosDias(14): de las 05:30 de hace 13 días hasta ahora): así las fichas, las
     gráficas y las listas cuentan lo mismo («Todas = en el ingreso + en área operativa = total de la gráfica»). */
  const EN_REGLA = ['P01', 'P02', 'P06', 'P13', 'P14', 'P15', 'P16', 'P17', 'P18', 'P19', 'P20', 'P21', 'P23', 'P24', 'P25', 'P26'];
  const NOCHE = { P16: 1, P20: 1, P26: 1 };
  const TA_BASE = { P15: [137, 88], P23: [144, 93], P19: [128, 83], P21: [101, 62], P05: [126, 80] };
  const MOTIVO_E2 = 'Empresa SERVICIOS ELÉCTRICOS REGIOMONTANOS — Opinión de cumplimiento del SAT (32-D): venció';
  const INTENTOS = [   // [persona, días atrás, hora, minuto, motivo]
    ['P11', 11, 6, 30, 'Falta: Inducción de seguridad de la planta'], ['P05', 9, 6, 12, 'Falta: Licencia de conducir'], ['P03', 8, 6, 15, 'Falta: DC-3 Soldadura y corte'],
    ['P08', 6, 6, 5, MOTIVO_E2], ['P12', 6, 7, 2, 'Empresa ANDAMIOS Y ALTURAS DEL BAJÍO — Falta: Pago del SUA del mes'], ['P09', 5, 6, 22, MOTIVO_E2],
    ['P05', 4, 6, 41, 'Falta: Licencia de conducir'], ['P07', 3, 5, 58, MOTIVO_E2], ['P04', 2, 6, 33, 'Identificación oficial (INE): venció'], ['P22', 1, 6, 48, 'DC-3 Espacios confinados: en revisión']
  ];
  /* La última vez que el reloj marcó hh:mm (hoy, o ayer si todavía no llega): los hechos fijos de la demostración pasan a una hora
     creíble del turno de día, a cualquier hora en que se abra (de madrugada, «ayer a las 06:12»). */
  const momento = (ahora, h, m) => { const d = new Date(ahora); d.setHours(h, m, 0, 0); if (+d > ahora - 60000) d.setDate(d.getDate() - 1); return +d; };
  function historia(E, ahora) {
    const d0 = new Date(ahora); d0.setHours(0, 0, 0, 0);
    const desde = D.ultimosDias(14, ahora)[0].ini;                // nada antes de la ventana del tablero
    const medianoche = d => { const x = new Date(d0); x.setDate(x.getDate() - d); return +x; };
    const ac = E.accesos, med = E.medico, inc = E.incidencias;
    const acceso = (u, pid, tipo, t, motivos) => ac.push({ u, pid, tipo, t: Math.round(t), caseta: 'Acceso principal', motivos: motivos || [] });
    const toma = (r, u, p, t) => {
      const b = TA_BASE[p.id] || [107 + M.hash(p.id) % 17, 67 + M.hash(p.id + 'd') % 12];
      const sis = Math.round(b[0] + (r() - 0.5) * 16), dia = Math.round(b[1] + (r() - 0.5) * 12), fc = Math.round(62 + r() * 32);
      const apto = D.aptoTA(sis, dia), cat = D.categoriaTA(sis, dia), h = new Date(t).getHours();
      med.push({ u, t: Math.round(t), pid: p.id, sis, dia, fc, apto, cat, por: D.MEDICOS[h >= 6 && h < 18 ? 0 : 1],
        obs: apto ? '' : cat === 'BAJA' ? 'Presión baja: reposo, hidratación y nueva toma en 20 min.' : 'Nueva toma en 15 min; se avisó a su supervisor.' });
    };
    // Siempre los mismos números para la misma incidencia (aunque no se cierre): su lugar, qué pasó, la foto y su cierre
    const incidencia = (r, u, p, ambito, tipo, t) => {
      const lugares = LUGAR_DE[p.empresaId] || [6];
      const v = Array.from({ length: 6 }, r);
      const x = { u, t: Math.round(t), ambito, tipo, pid: p.id, lugar: ambito === 'operativa' ? D.LUGARES[lugares[Math.floor(v[0] * lugares.length) % lugares.length]] : 'Acceso principal',
        detalle: TXT_INC[tipo][Math.floor(v[1] * TXT_INC[tipo].length) % TXT_INC[tipo].length],
        por: ambito === 'operativa' ? D.SUPERVISORES[Math.floor(v[2] * D.SUPERVISORES.length) % D.SUPERVISORES.length] : D.USUARIOS.caseta,
        foto: ambito === 'operativa' && v[3] < 0.45, estado: 'abierta', cierre: null };
      if (t < ahora - 30 * 3600000 || v[4] < 0.35) {
        const tc = Math.min(ahora - 600000, t + (1 + v[5] * 18) * 3600000);
        if (tc > t) { x.estado = 'cerrada'; x.cierre = { t: Math.round(tc), por: ambito === 'operativa' ? x.por : D.USUARIOS.planta, accion: ACCIONES[Math.floor((v[4] + v[5]) * 997) % ACCIONES.length] }; }
      }
      inc.push(x);
    };
    for (let d = 14; d >= 0; d--) {
      const b = medianoche(d), dow = new Date(b).getDay(), dia = V.iso(new Date(b)).replace(/-/g, '');
      const f = dow === 0 ? 0.12 : dow === 6 ? 0.55 : 0.93;
      const gente = EN_REGLA.concat(d >= 8 ? ['P07', 'P08', 'P09'] : []);
      for (const pid of gente) {
        const p = E.personas[pid], k = dia + pid, base = 'historia|' + E.sala + '|' + k;
        const v = Array.from({ length: 12 }, M.azar(base));
        if (v[0] > f) continue;
        const noche = !!NOCHE[pid];
        const te = b + (noche ? 17 * 60 + 35 + v[1] * 95 : 5 * 60 + 35 + v[1] * 110) * 60000;
        if (te >= ahora || te < desde) continue;
        if (v[2] < 0.012) { acceso('hn' + k, pid, 'N', te, ['Alcoholímetro positivo: no se le permitió el ingreso']); incidencia(M.azar(base + '|al'), 'hi' + k + 'a', p, 'ingreso', 'ALCOHOL', te + 60000); continue; }
        const ts = noche ? b + 86400000 + (5 * 60 + 40 + v[3] * 95) * 60000 : b + (15 * 60 + 20 + v[3] * 195) * 60000;
        acceso('he' + k, pid, 'E', te);
        if (ts < ahora) acceso('hs' + k, pid, 'S', ts);
        if (v[4] < 0.62) { const tt = te + (8 + v[5] * 32) * 60000; if (tt < ahora) toma(M.azar(base + '|ta'), 'hm' + k, p, tt); }
        if (v[6] < 0.06) {
          const ti = te + (1 + v[8] * 3) * 60000;
          if (ti < ahora) incidencia(M.azar(base + '|ii'), 'hi' + k + 'i', p, 'ingreso', pesado(() => v[7], [['TELEFONO', 46], ['PROBLEMA', 20], ['CONDUCTA', 14], ['OTRO', 20]]), ti);
        }
        if (v[9] < 0.13) {                                  // a media jornada (la hora no depende de cuándo se abrió la demostración)
          const i0 = te + 50 * 60000, i1 = ts - 30 * 60000, to = i0 + v[11] * (i1 - i0);
          if (i1 > i0 && to < ahora - 5 * 60000) incidencia(M.azar(base + '|io'), 'hi' + k + 'o', p, 'operativa', pesado(() => v[10], [['S_EPP', 30], ['S_ACTO', 18], ['S_SENAL', 14], ['S_EQUIPO', 12], ['S_TRABAJO', 12], ['S_PERMISO', 9], ['S_OTRO', 5]]), to);
        }
      }
    }
    INTENTOS.forEach((x, i) => { const t = medianoche(x[1]) + (x[2] * 60 + x[3]) * 60000; if (t < ahora && t >= desde) acceso('hq' + i + '-' + V.iso(new Date(t)).replace(/-/g, ''), x[0], 'N', t, [x[4]]); });
    // En el último turno de día (a cualquier hora en que se abra la demostración): los intentos negados que cuentan los avisos de arranque
    acceso('hx1', 'P05', 'N', momento(ahora, 6, 12), ['Falta: Licencia de conducir']);
    acceso('hx2', 'P07', 'N', momento(ahora, 6, 21), [MOTIVO_E2]);
    acceso('hx3', 'P12', 'N', momento(ahora, 6, 48), ['Empresa ANDAMIOS Y ALTURAS DEL BAJÍO — Falta: Pago del SUA del mes']);
    // Dos incidencias del área operativa todavía abiertas (el supervisor o la planta las cierran en la demostración)
    inc.push({ u: 'hia1', t: momento(ahora, 10, 55), ambito: 'operativa', tipo: 'S_EPP', pid: 'P17', lugar: D.LUGARES[3], detalle: 'Arnés sin línea de vida a más de 1.80 m.', por: D.SUPERVISORES[0], foto: false, estado: 'abierta', cierre: null });
    inc.push({ u: 'hia2', t: momento(ahora, 9, 20), ambito: 'operativa', tipo: 'S_SENAL', pid: 'P13', lugar: D.LUGARES[4], detalle: 'Cruzó la barricada del área de calderas.', por: D.SUPERVISORES[1], foto: false, estado: 'abierta', cierre: null });
    ac.sort((a, b) => a.t - b.t);
    med.sort((a, b) => a.t - b.t);
    inc.sort((a, b) => a.t - b.t);
    for (const x of inc) E.bitacora.push({ t: x.t, quien: x.por, rol: x.ambito === 'operativa' ? 'supervisor' : 'caseta', accion: 'Incidencia ' + (x.ambito === 'operativa' ? 'en área operativa' : 'en el ingreso'), detalle: D.nombreInc(x.tipo) + ' · ' + D.nombre(E.personas[x.pid]) + (x.lugar ? ' · ' + x.lugar : '') });
  }

  D.semilla = function (info) {
    const creada = info.creada || Date.now(), hoy0 = V.iso(new Date(creada));
    const E = {
      sala: info.sala || 'LOCAL', creada, planta: { nombre: info.planta || 'Planta Monterrey (demo)' },
      matriz: D.matrizBase(), empresas: {}, personas: {}, docs: {}, porOwner: {}, accesos: [], avisos: [], bitacora: [], vetos: {}, leidos: {}, portal: {},
      medico: [], incidencias: [],
      _cacheEmp: {}, _cachePer: {}, n: 0
    };
    const atras = (dias, horas, min) => creada - ((dias || 0) * 86400000) - ((horas || 0) * 3600000) - ((min || 0) * 60000);
    for (const e of EMPRESAS) {
      const dias = e.id === 'E4' ? 1 : e.altaDias || 150 + +e.id.slice(1) * 7;
      E.empresas[e.id] = Object.assign({}, e, { alta: atras(dias), invitacion: { t: atras(dias), entro: e.id === 'E4' ? null : atras(dias - 1) } });
      delete E.empresas[e.id].altaDias;
    }
    for (const x of PERSONAS) {
      const n = +x[0].slice(1), ea = (EMPRESAS.find(e => e.id === x[1]) || {}).altaDias;
      const alta = ea ? atras(ea - 1 - (n % 3), 3) : atras(40 + n);
      const per = { id: x[0], empresaId: x[1], nombres: x[2], paterno: x[3], materno: x[4], puesto: x[8], actividades: x[9], alta, qr: { n: 1, t: ea ? alta : atras(40) } };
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
    // Las contratistas que llegaron después (E5, E6, E7): su alta y sus renovaciones del mes, con algún rechazo de la validación automática
    for (const id of ['E5', 'E6', 'E7']) {
      const k = +id.slice(1), a = Math.round((creada - E.empresas[id].alta) / 86400000);
      if (id === 'E6') subir('empresa', id, 'OPINION_SAT', 'negativo', atras(10, 4), null);      // llegó NEGATIVA: regresó sola al proveedor
      if (id === 'E7') subir('empresa', id, 'SUA', 'vencido', atras(4, 12), null);               // el periodo anterior: regresó solo
      aprobar('empresa', id, 'CSF', a - 2);
      aprobar('empresa', id, 'REPSE', a - 1);
      aprobar('empresa', id, 'POLIZA_RC', a - 1);
      aprobar('empresa', id, 'OPINION_SAT', 3 + k);
      aprobar('empresa', id, 'OPINION_IMSS', 2 + k);
      aprobar('empresa', id, 'SUA', k - 3);
    }
    // Documentos de cada persona
    for (const pid of Object.keys(E.personas)) {
      const per = E.personas[pid], n = +pid.slice(1);
      const reqs = BASE.concat(...per.actividades.map(a => D.ACTIVIDADES[a].docs));
      const tope = Math.round((creada - per.alta) / 86400000) - 1;                                  // nada antes de su alta
      const dias = tipo => n > 12 ? (tipo === 'IMSS' ? 1 + (n * 5) % 12 : Math.min(diasDe[tipo] || 30, tope)) : diasDe[tipo] || 30;
      for (const tipo of reqs) {
        if (pid === 'P02' && tipo === 'MEDICO') { subir('persona', pid, tipo, 'ok', atras(355, 4), ['aprobado', atras(354, 2)], { p: { fecha: V.sumaDias(V.sumaMeses(hoy0, -12), 9) } }); continue; }
        if (pid === 'P18' && tipo === 'MEDICO') { subir('persona', pid, tipo, 'ok', atras(tope, 4), ['aprobado', atras(tope, 1)], { p: { fecha: V.sumaDias(V.sumaMeses(hoy0, -12), 12) } }); continue; }
        if (pid === 'P22' && tipo === 'DC3_CONFINADOS') { subir('persona', pid, tipo, 'ok', atras(0, 3, 20), null); continue; }
        if (pid === 'P16' && tipo === 'IMSS') { subir('persona', pid, tipo, 'nombre', atras(7, 6), null); subir('persona', pid, tipo, 'ok', atras(7, 4), ['aprobado', atras(7, 1)]); continue; }
        if (pid === 'P21' && tipo === 'IMSS') { subir('persona', pid, tipo, 'borroso', atras(5, 5), null); subir('persona', pid, tipo, 'ok', atras(5, 3), ['aprobado', atras(5, 1)]); continue; }
        if (n > 12) { aprobar('persona', pid, tipo, dias(tipo)); continue; }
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
    // 14 días de operación: entradas y salidas, tomas de tensión arterial e incidencias, hasta AHORA (no hasta que se creó la sala)
    const ahora = Math.max(Date.now(), creada), hace = (h, m) => ahora - h * 3600000 - (m || 0) * 60000;
    historia(E, ahora);
    // Avisos de arranque
    const aviso = (para, tipo, titulo, texto, t) => E.avisos.push({ u: 'seedav' + E.avisos.length, para, tipo, titulo, texto, t, canal: ['portal', 'correo'] });
    // Las incidencias y las tomas «no apto» de las últimas 36 h ya se avisaron a la planta y a su contratista
    for (const x of E.incidencias.filter(i => i.t > hace(36))) {
      const p = E.personas[x.pid], tn = D.nombreInc(x.tipo);
      aviso('planta', 'mal', 'Incidencia ' + (x.ambito === 'operativa' ? 'en área operativa' : 'en el ingreso') + ': ' + tn, D.nombre(p) + ' (' + D.razonCorta(E.empresas[p.empresaId].razon) + ')' + (x.lugar ? ' · ' + x.lugar : ''), x.t);
      aviso(p.empresaId, 'mal', 'Incidencia de su personal: ' + tn, D.nombre(p) + (x.lugar ? ' · ' + x.lugar : '') + ' — ' + x.detalle, x.t);
    }
    for (const x of E.medico.filter(m => !m.apto && m.t > hace(36))) aviso('planta', 'aviso', 'Servicio médico: NO APTO', D.nombre(E.personas[x.pid]) + ' · TA ' + x.sis + '/' + x.dia + ' (' + D.nombreTA(x.cat) + ')', x.t);
    aviso('E1', 'mal', 'Documento no válido (validación automática)', 'La INE de JORGE ALBERTO CANTÚ LEAL venció. Sube una identificación vigente.', atras(1, 1));
    aviso('E1', 'mal', 'Intento de ingreso negado', 'MIGUEL ÁNGEL ROCHA PEÑA intentó ingresar: falta su licencia de conducir.', momento(ahora, 6, 12));
    aviso('E2', 'mal', 'Acceso suspendido: se venció la opinión del SAT', 'La opinión de cumplimiento del SAT venció. Mientras no se suba una nueva, su personal no puede ingresar a la planta.', atras(7, 0));
    aviso('E2', 'mal', 'Intento de ingreso negado', 'ÓSCAR IVÁN MEDINA CASTILLO intentó ingresar: la empresa no está habilitada.', momento(ahora, 6, 21));
    aviso('E3', 'aviso', 'Documento con observaciones', 'DC-3 Trabajos en altura de JUAN CARLOS MENDOZA FLORES: la constancia no trae la firma del instructor ni la del trabajador.', atras(2, 1));
    aviso('E4', 'info', 'Bienvenido al portal de proveedores', 'AVBA le dio de alta como proveedor de ' + E.planta.nombre + '. Suba los documentos de su empresa y registre a su personal.', atras(1, 0));
    aviso('planta', 'mal', 'Intentos de ingreso negados', '3 personas intentaron ingresar sin la documentación completa.', momento(ahora, 6, 50));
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
      case 'med_toma': {
        const p = E.personas[op.pid], s = Math.round(+op.sis), d = Math.round(+op.dia), fc = op.fc ? Math.round(+op.fc) : null;
        if (!p || !(s >= 50 && s <= 260 && d >= 30 && d <= 180)) return E;
        const apto = D.aptoTA(s, d), cat = D.categoriaTA(s, d);
        (E.medico = E.medico || []).push({ u: op.u, t, pid: p.id, sis: s, dia: d, fc, apto, cat, por: quien, obs: String(op.obs || '').slice(0, 300) });
        bit('Toma de tensión arterial', D.nombre(p) + ' · ' + s + '/' + d + ' mmHg · ' + D.nombreTA(cat) + ' · ' + (apto ? 'APTO' : 'NO APTO'));
        if (!apto) avisar(E, 'planta', 'aviso', 'Servicio médico: NO APTO', D.nombre(p) + ' · TA ' + s + '/' + d + ' (' + D.nombreTA(cat) + ')', t, p.id);
        break;
      }
      case 'incidencia': {
        const p = E.personas[op.pid], amb = D.ambitoInc(op.tipo);
        if (!p || !D.INC[amb].tipos[op.tipo]) return E;
        const x = { u: op.u, t, ambito: amb, tipo: op.tipo, pid: p.id, lugar: String(op.lugar || (amb === 'ingreso' ? 'Acceso principal' : '')).slice(0, 80), detalle: String(op.detalle || '').slice(0, 500), por: quien, foto: op.foto || false, estado: 'abierta', cierre: null };
        (E.incidencias = E.incidencias || []).push(x);
        const tn = D.nombreInc(op.tipo);
        bit('Incidencia ' + (amb === 'operativa' ? 'en área operativa' : 'en el ingreso'), tn + ' · ' + D.nombre(p) + (x.lugar ? ' · ' + x.lugar : ''));
        avisar(E, 'planta', 'mal', 'Incidencia ' + (amb === 'operativa' ? 'en área operativa' : 'en el ingreso') + ': ' + tn, D.nombre(p) + ' (' + D.razonCorta(E.empresas[p.empresaId].razon) + ')' + (x.lugar ? ' · ' + x.lugar : ''), t, p.id);
        avisar(E, p.empresaId, 'mal', 'Incidencia de su personal: ' + tn, D.nombre(p) + (x.lugar ? ' · ' + x.lugar : '') + (x.detalle ? ' — ' + x.detalle : ''), t, p.id);
        break;
      }
      case 'inc_cerrar': {
        const x = (E.incidencias || []).find(i => i.u === op.id);
        if (!x || x.estado === 'cerrada') return E;
        x.estado = 'cerrada'; x.cierre = { t, por: quien, accion: String(op.accion || '').slice(0, 300) };
        bit('Cerró una incidencia', D.nombreInc(x.tipo) + ' · ' + D.nombre(E.personas[x.pid]) + (op.accion ? ' · ' + op.accion : ''));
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
    const docs = Object.values(E.docs), revisados = docs.filter(d => d.rev && d.rol !== 'sistema' && !/^Sistema/.test(d.rev.por || ''));
    // El tiempo de revisión: lo que revisó una persona de AVBA en los 14 días del tablero (de que se subió a que se revisó)
    const ini14 = D.ultimosDias(14)[0].ini, rev14 = revisados.filter(d => d.rev.t >= ini14 && d.rev.t >= d.subido);
    const hoyIni = D.inicioHoy();
    const cola = D.cola(E);
    const prom = rev14.length ? rev14.reduce((s, d) => s + (d.rev.t - d.subido), 0) / rev14.length : 0;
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
      revisadosHoy: revisados.filter(d => d.rev.t >= +hoyIni).length, promRevisionMin: Math.round(prom / 60000), revisados14: rev14.length,
      entradasHoy: acHoy.filter(a => a.tipo === 'E').length, negadosHoy: acHoy.filter(a => a.tipo === 'N').length, dentro: D.dentro(E).length,
      tomasHoy: (E.medico || []).filter(m => m.t >= +hoyIni).length, noAptosHoy: (E.medico || []).filter(m => m.t >= +hoyIni && !m.apto).length,
      incAbiertas: (E.incidencias || []).filter(i => i.estado !== 'cerrada').length, incHoy: (E.incidencias || []).filter(i => i.t >= +hoyIni).length,
      porVencer
    };
  };

  /* ── Para las gráficas de los tableros (con la hora de ahora) ── */
  D.DIAS_SEM = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  D.inicioDia = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return +d; };
  /* El día de la planta empieza a las 05:30, como en la plataforma («Turno de hoy, desde las 05:30»): antes de las 05:30, «hoy»
     sigue siendo el día que empezó ayer (el turno de noche). Así «hoy» nunca sale vacío de madrugada. */
  D.INICIO_DIA_MIN = 5 * 60 + 30;
  D.inicioHoy = function (t) {
    const ahora = t == null ? Date.now() : t, d = new Date(ahora);
    d.setHours(0, D.INICIO_DIA_MIN, 0, 0);
    if (+d > ahora) d.setDate(d.getDate() - 1);
    return +d;
  };
  /* Los últimos n días de la planta hasta hoy (cada uno de las 05:30 a las 05:30): [{ini, fin, et: 'lun 7', hoy}]; «t»: hasta esa
     hora (por omisión, ahora). */
  D.ultimosDias = function (n, t) {
    const l = [], h = new Date(D.inicioHoy(t));
    for (let i = n - 1; i >= 0; i--) {
      const x = new Date(h); x.setDate(x.getDate() - i);
      const y = new Date(x); y.setDate(y.getDate() + 1);
      l.push({ ini: +x, fin: +y, et: D.DIAS_SEM[x.getDay()] + ' ' + x.getDate(), corto: String(x.getDate()), dow: x.getDay(), hoy: i === 0 });
    }
    return l;
  };
  D.porDia = (lista, dias, f) => dias.map(d => (lista || []).filter(x => x.t >= d.ini && x.t < d.fin && (!f || f(x))).length);
  /* Personas dentro de planta cada «paso» minutos, de «desde» (por omisión, 24 horas antes) a ahora, en los cuartos de hora del
     reloj (la regla de «dentro»: su última lectura es una entrada de las últimas 16 h). */
  D.dentroCurva = function (E, paso, desde) {
    const ahora = Date.now(), ini = desde != null ? desde : ahora - 24 * 3600000, p = paso * 60000, out = [];
    const acc = E.accesos.filter(a => a.tipo !== 'N' && a.t >= ini - 16 * 3600000).sort((a, b) => a.t - b.t);
    let k = 0; const ult = {};
    const punto = t => {
      while (k < acc.length && acc[k].t <= t) { ult[acc[k].pid] = acc[k]; k++; }
      let n = 0; for (const a of Object.values(ult)) if (a.tipo === 'E' && a.t >= t - 16 * 3600000) n++;
      return n;
    };
    out.push({ t: ini, n: punto(ini) });
    for (let t = Math.floor(ini / p) * p + p; t < ahora; t += p) out.push({ t, n: punto(t) });
    out.push({ t: ahora, n: punto(ahora) });
    return out;
  };
  /* Por qué se negó un acceso, en pocas palabras (para agrupar). */
  D.motivoNegado = function (m) {
    m = String(m || '');
    if (/^Acceso suspendido/i.test(m)) return 'Acceso suspendido por la planta';
    if (/alcohol/i.test(m)) return 'Alcoholímetro positivo';
    if (/^Empresa/i.test(m)) return 'Su empresa no está habilitada';
    if (/venci[oó]|vencid/i.test(m)) return 'Documento vencido';
    if (/revisi[oó]n/i.test(m)) return 'Documento en revisión';
    if (/^Falta/i.test(m)) return 'Le falta un documento';
    if (/no v[aá]lido|no pas[oó] la validaci|no corresponde|alterad|reemplaz/i.test(m)) return 'Documento o QR no válido';
    return 'Otro motivo';
  };
  D.subsDe = (E, id) => Object.values(E.empresas).filter(e => e.padre === id);
  D.personasDe = (E, id) => Object.values(E.personas).filter(p => p.empresaId === id && !p.baja).sort((a, b) => D.nombre(a).localeCompare(D.nombre(b)));
  D.avisosPara = (E, para) => E.avisos.filter(a => a.para === para).sort((a, b) => b.t - a.t);
  D.noLeidos = (E, para) => { const l = E.leidos[para] || 0; return E.avisos.filter(a => a.para === para && a.t > l).length; };
})(typeof window !== 'undefined' ? window : globalThis);
