/* ══════════════════════════════════════════════════════════════
   AVBA · Demo de revisión documental — DOCUMENTOS DE MUESTRA

   Dibuja en el navegador (canvas) documentos de MUESTRA con los datos
   ficticios de cada persona o empresa: INE (frente y reverso con su zona de
   lectura), CURP, constancia del IMSS, certificado médico, inducción, DC-3,
   licencia, constancia de situación fiscal, opiniones de cumplimiento del SAT
   y del IMSS, registro REPSE, pago del SUA, póliza de responsabilidad civil y
   contrato. Todos llevan «MUESTRA · SIN VALIDEZ OFICIAL»: no imitan el diseño
   de ningún documento oficial.

   Variantes para demostrar la validación automática: correcto, vencido, de
   otra persona, de otra empresa, borroso (ilegible), otro documento,
   resultado NO APTO u opinión NEGATIVA.

   M.params(tipo, ctx, variante) → p (los datos exactos del documento: se
   guardan con él para volver a dibujarlo igual en cualquier equipo)
   M.dibujar(p) → canvas · M.texto(p) → su texto (lo que leería un OCR
   perfecto) · M.avatar(persona) → SVG con sus iniciales · M.retrato(persona,
   ancho) → su «fotografía registrada» de muestra (vertical 3:4, una silueta
   como foto de credencial, en colores neutros).
   ══════════════════════════════════════════════════════════════ */
(function (G) {
  'use strict';
  const RD = G.RD = G.RD || {};
  const V = RD.V;
  const M = RD.M = {};

  /* ── Azar con semilla (el mismo documento en todos los equipos) ── */
  M.hash = function (s) {
    let h = 2166136261 >>> 0;
    const t = String(s);
    for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h >>> 0;
  };
  M.azar = function (semilla) {
    let a = M.hash(semilla) || 1;
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  };
  const digitos = (r, n) => { let s = ''; for (let i = 0; i < n; i++) s += Math.floor(r() * 10); return s; };
  const MAY = s => String(s == null ? '' : s).toUpperCase().replace(/\s+/g, ' ').trim();   // como va impreso (con acentos y puntos)

  M.VARIANTES = {
    ok: { t: 'Correcto', d: 'Todo en orden' },
    vencido: { t: 'Vencido', d: 'La fecha ya pasó' },
    nombre: { t: 'De otra persona', d: 'Trae el nombre de alguien más' },
    otraEmpresa: { t: 'De otra empresa', d: 'Trae otro RFC' },
    noapto: { t: 'Resultado NO APTO', d: 'El médico no lo aprobó' },
    negativo: { t: 'Opinión NEGATIVA', d: 'Tiene adeudos' },
    borroso: { t: 'Borroso', d: 'Foto movida, no se lee' },
    otro: { t: 'Otro documento', d: 'Se subió el archivo equivocado' }
  };
  M.variantesDe = function (tipo) {
    const b = V.BASE(tipo);
    if (['CSF', 'REPSE', 'SUA', 'POLIZA_RC', 'CONTRATO'].includes(b)) return ['ok', 'vencido', 'otraEmpresa', 'borroso', 'otro'];
    if (b === 'OPINION_SAT' || b === 'OPINION_IMSS') return ['ok', 'vencido', 'negativo', 'otraEmpresa', 'borroso', 'otro'];
    if (b === 'CURP') return ['ok', 'nombre', 'borroso', 'otro'];
    if (b === 'MEDICO') return ['ok', 'vencido', 'noapto', 'nombre', 'borroso', 'otro'];
    return ['ok', 'vencido', 'nombre', 'borroso', 'otro'];
  };

  /* Personas y empresas ajenas (para las variantes «de otra persona» y «de otra empresa»). */
  const OTRA_PERSONA = { nombres: 'GERARDO ISAAC', paterno: 'TOVAR', materno: 'ALANIS', sexo: 'H', nacimiento: '1980-01-15', entidad: 'SP', puesto: 'AYUDANTE' };
  OTRA_PERSONA.curp = V.curpEsperada(OTRA_PERSONA);
  OTRA_PERSONA.nss = (function () { const n = '4309801533'; return n + V.nssDigito(n); })();
  const OTRA_EMPRESA = { razon: 'COMERCIALIZADORA GENÉRICA DEL CENTRO, S.A. DE C.V.', rfc: V.rfcCompleta('CGC110907QT'), registroPatronal: 'B1198765432', servicio: 'Venta de artículos de oficina' };

  /* Datos de los documentos de cada persona (los mismos siempre: salen de su CURP). */
  M.atributos = function (per) {
    const r = M.azar('per|' + per.curp);
    const nac = V.curpDatos(per.curp) || { nacimiento: '1990-01-01', sexo: 'H', entidad: 'NL' };
    const anioNac = +nac.nacimiento.slice(0, 4);
    const registro = Math.max(anioNac + 18, 2012 + Math.floor(r() * 8));
    const calles = ['ROBLE', 'ENCINO', 'SAUCE', 'NOGAL', 'FRESNO', 'CEDRO', 'OLMO', 'PINO'];
    const cols = ['CENTRO', 'LAS FLORES', 'VALLE VERDE', 'SAN RAFAEL', 'LOS ALAMOS', 'JARDINES'];
    const ciudades = { NL: 'MONTERREY, N.L.', CH: 'CHIHUAHUA, CHIH.', CL: 'SALTILLO, COAH.', TS: 'REYNOSA, TAMPS.', GT: 'LEON, GTO.', QT: 'QUERETARO, QRO.', SP: 'SAN LUIS POTOSI, S.L.P.' };
    const nom = V.limpia(per.nombres).replace(/Ñ/g, 'X'), pat = V.limpia(per.paterno).replace(/Ñ/g, 'X'), mat = V.limpia(per.materno || 'X').replace(/Ñ/g, 'X');
    const clave = (pat.slice(0, 2) + mat.slice(0, 2) + nom.slice(0, 2)).padEnd(6, 'X') + nac.nacimiento.slice(2, 4) + nac.nacimiento.slice(5, 7) + nac.nacimiento.slice(8, 10) +
      String(19 + Math.floor(r() * 10)) + (nac.sexo === 'M' ? 'M' : 'H') + digitos(r, 3);
    return {
      cic: digitos(r, 9), ocr13: digitos(r, 13), claveElector: clave, seccion: String(1000 + Math.floor(r() * 2000)),
      registro, dom1: 'C. ' + calles[Math.floor(r() * calles.length)] + ' ' + (100 + Math.floor(r() * 900)) + ' COL. ' + cols[Math.floor(r() * cols.length)],
      dom2: (64000 + Math.floor(r() * 900)) + ' ' + (ciudades[nac.entidad] || 'MONTERREY, N.L.'),
      licencia: nac.entidad + digitos(r, 7), nac
    };
  };

  /* ── Los datos exactos de un documento ── */
  M.params = function (tipo, ctx, variante) {
    const v = variante || 'ok', hoy = ctx.hoy || V.hoy(), base = V.BASE(tipo);
    const r = M.azar(tipo + '|' + v + '|' + (ctx.persona ? ctx.persona.curp : '') + '|' + (ctx.empresa ? ctx.empresa.rfc : '') + '|' + hoy);
    let per = ctx.persona || null, emp = ctx.empresa || null;
    if (v === 'nombre' && per) per = OTRA_PERSONA;
    if (v === 'otraEmpresa' && emp) emp = OTRA_EMPRESA;
    const p = { tipo, v, hoy, planta: ctx.planta || 'PLANTA DEMO' };
    if (per) p.per = { nombres: per.nombres, paterno: per.paterno, materno: per.materno || '', curp: per.curp, nss: per.nss, puesto: per.puesto || '' };
    if (emp) p.emp = { razon: emp.razon, rfc: emp.rfc, registroPatronal: emp.registroPatronal || '', servicio: emp.servicio || '' };
    if (ctx.empleador) p.empleador = { razon: ctx.empleador.razon, rfc: ctx.empleador.rfc, registroPatronal: ctx.empleador.registroPatronal || '' };
    const atras = n => V.sumaDias(hoy, -n), y = +hoy.slice(0, 4);
    const venc = v === 'vencido';
    switch (base) {
      case 'INE': {
        const a = M.atributos(per);
        p.a = { cic: a.cic, ocr13: a.ocr13, clave: a.claveElector, seccion: a.seccion, dom1: a.dom1, dom2: a.dom2, registro: a.registro };
        p.vig = venc ? [y - 11, y - 1] : [Math.max(a.registro, y - 6), Math.max(a.registro, y - 6) + 10];
        p.nac = a.nac.nacimiento; p.sexo = a.nac.sexo;
        break;
      }
      case 'CURP': p.emision = atras(10 + Math.floor(r() * 40)); break;
      case 'IMSS': p.emision = atras(venc ? 45 + Math.floor(r() * 20) : 2 + Math.floor(r() * 8)); p.alta = atras(200 + Math.floor(r() * 900)); break;
      case 'MEDICO': p.fecha = atras(venc ? 380 + Math.floor(r() * 60) : 30 + Math.floor(r() * 120)); break;
      case 'INDUCCION': p.fecha = atras(venc ? 200 + Math.floor(r() * 40) : 10 + Math.floor(r() * 50)); p.calif = 85 + Math.floor(r() * 15); break;
      case 'DC3': {
        const fin = atras(venc ? 400 + Math.floor(r() * 60) : 20 + Math.floor(r() * 150));
        p.fin = fin; p.ini = V.sumaDias(fin, -Math.floor(r() * 2)); p.horas = 8 + Math.floor(r() * 3) * 4;
        p.curso = (RD.V.CURSOS[tipo] || RD.V.CURSOS.DC3_ALTURA).curso;
        if (v === 'otro') p.curso = 'MANEJO DEFENSIVO';
        p.stps = 'CID-180512-AB1-00' + (10 + Math.floor(r() * 80));
        break;
      }
      case 'LICENCIA': {
        const a = M.atributos(per);
        p.num = a.licencia; p.exp = atras(300 + Math.floor(r() * 600));
        p.vence = venc ? atras(15 + Math.floor(r() * 60)) : V.sumaDias(hoy, 300 + Math.floor(r() * 700));
        p.tipoLic = 'B';
        break;
      }
      case 'CSF': p.emision = atras(venc ? 120 + Math.floor(r() * 60) : 3 + Math.floor(r() * 20)); break;
      case 'OPINION_SAT': case 'OPINION_IMSS':
        p.emision = atras(venc ? 35 + Math.floor(r() * 20) : 1 + Math.floor(r() * 7));
        p.sentido = v === 'negativo' ? 'NEGATIVO' : 'POSITIVO'; p.folio = '26NA' + digitos(r, 7);
        break;
      case 'REPSE':
        p.registro = venc ? V.sumaMeses(hoy, -38) : V.sumaMeses(hoy, -(6 + Math.floor(r() * 14)));
        p.folio = 'AR' + (10000 + Math.floor(r() * 80000)) + '/' + p.registro.slice(0, 4);
        p.actividades = (emp && emp.servicio ? emp.servicio : 'SERVICIOS INDUSTRIALES').toUpperCase();
        break;
      case 'SUA': {
        // El último mes que ya terminó (pagado en los primeros días de este mes); antes del día 5, el anterior.
        const dia = +hoy.slice(8, 10);
        let m = +hoy.slice(5, 7) - 1 - (dia < 5 ? 1 : 0) - (venc ? 3 : 0), a = +hoy.slice(0, 4);
        while (m < 1) { m += 12; a -= 1; }
        p.periodo = { mes: m, anio: a };
        let mp = m + 1, ap = a; if (mp > 12) { mp = 1; ap += 1; }
        const diaPago = dia >= 5 && !venc && dia <= 17 ? Math.max(3, dia - 1 - Math.floor(r() * 2)) : 10 + Math.floor(r() * 6);
        p.pago = ap + '-' + String(mp).padStart(2, '0') + '-' + String(diaPago).padStart(2, '0');
        p.trab = (ctx.personal || []).filter(x => x.nss).map(x => ({ nss: x.nss, nombre: MAY([x.paterno, x.materno, x.nombres].join(' ')), dias: 30 }));
        if (ctx.faltaEnSua) p.trab = p.trab.filter(x => !ctx.faltaEnSua.includes(x.nss));
        p.total = (p.trab.length * (4800 + Math.floor(r() * 900))).toLocaleString('es-MX') + '.' + digitos(r, 2);
        p.linea = digitos(r, 20);
        break;
      }
      case 'POLIZA_RC':
        p.de = venc ? V.sumaMeses(hoy, -13) : V.sumaMeses(hoy, -(1 + Math.floor(r() * 5)));
        p.a = V.sumaMeses(p.de, 12); p.num = 'RC-' + p.de.slice(0, 4) + '-' + digitos(r, 6); p.suma = '5,000,000.00';
        break;
      case 'CONTRATO':
        p.de = venc ? V.sumaMeses(hoy, -14) : V.sumaMeses(hoy, -2);
        p.a = V.sumaMeses(p.de, 12); p.num = 'CPS-' + p.de.slice(0, 4) + '-' + (100 + Math.floor(r() * 800));
        break;
    }
    return p;
  };

  /* ── Plantillas: cada renglón { t, x, y, s (tamaño), b (negritas), m (monoespaciada), c (color) } ── */
  const AZUL = '#0B2545', GRIS = '#5A6475', ROJO = '#A32D2D', TINTA = '#1B2430', VERDE = '#2F6B1E';
  function encabezado(q, titulo, sub, y0) {
    const y = y0 || 70;
    q.push({ t: titulo, x: 60, y, s: 30, b: 1, c: AZUL });
    if (sub) q.push({ t: sub, x: 60, y: y + 38, s: 21, c: GRIS });
    q.push({ t: 'DOCUMENTO DE MUESTRA PARA DEMOSTRACIÓN · SIN VALIDEZ OFICIAL', x: 60, y: y + (sub ? 72 : 40), s: 17, c: ROJO });
    return y + (sub ? 72 : 40);
  }
  function campos(q, y, filas, opc) {
    const o = opc || {};
    for (const f of filas) {
      if (!f) continue;
      y += f[2] || o.paso || 48;
      q.push({ t: f[0] + (f[1] != null ? ' ' + f[1] : ''), x: o.x || 60, y, s: f[3] || o.s || 25, b: f[4], m: f[5], c: f[6] || TINTA });
    }
    return y;
  }
  const nombreDe = pe => MAY(pe.nombres + ' ' + pe.paterno + ' ' + (pe.materno || ''));
  const PLANTILLAS = {
    INE(p) {
      const q = [], cajas = [{ x: 30, y: 30, w: 1040, h: 660, f: '#EEF4FB' }, { x: 30, y: 720, w: 1040, h: 640, f: '#F4F6F9' }];
      q.push({ t: 'CREDENCIAL PARA VOTAR · MUESTRA', x: 60, y: 90, s: 32, b: 1, c: AZUL });
      q.push({ t: 'DOCUMENTO DE MUESTRA PARA DEMOSTRACIÓN · SIN VALIDEZ OFICIAL', x: 60, y: 128, s: 17, c: ROJO });
      const foto = { x: 60, y: 165, w: 220, h: 280 };
      q.push({ t: 'NOMBRE', x: 320, y: 190, s: 20, c: GRIS });
      q.push({ t: MAY(p.per.paterno), x: 320, y: 230, s: 32, b: 1 });
      q.push({ t: MAY(p.per.materno), x: 320, y: 270, s: 32, b: 1 });
      q.push({ t: MAY(p.per.nombres), x: 320, y: 310, s: 32, b: 1 });
      q.push({ t: 'DOMICILIO', x: 320, y: 358, s: 20, c: GRIS });
      q.push({ t: p.a.dom1, x: 320, y: 392, s: 23 });
      q.push({ t: p.a.dom2, x: 320, y: 424, s: 23 });
      q.push({ t: 'CLAVE DE ELECTOR ' + p.a.clave, x: 60, y: 505, s: 25, b: 1 });
      q.push({ t: 'CURP ' + p.per.curp, x: 60, y: 548, s: 25, b: 1 });
      q.push({ t: 'AÑO DE REGISTRO ' + p.a.registro + ' 01', x: 660, y: 548, s: 22 });
      q.push({ t: 'FECHA DE NACIMIENTO ' + V.fmt(p.nac), x: 60, y: 590, s: 23 });
      q.push({ t: 'SECCIÓN ' + p.a.seccion, x: 660, y: 590, s: 22 });
      q.push({ t: 'VIGENCIA ' + p.vig[0] + ' - ' + p.vig[1], x: 60, y: 638, s: 27, b: 1 });
      q.push({ t: 'SEXO ' + (p.sexo === 'M' ? 'M' : 'H'), x: 660, y: 638, s: 22 });
      q.push({ t: 'REVERSO · MUESTRA', x: 60, y: 780, s: 22, b: 1, c: GRIS });
      q.push({ t: 'Este documento de muestra sólo sirve para demostrar la lectura automática.', x: 60, y: 830, s: 21, c: GRIS });
      q.push({ t: 'No es una identificación oficial.', x: 60, y: 862, s: 21, c: GRIS });
      const mrz = V.mrzArmar({
        documento: p.a.cic, opcional: '<<' + p.a.ocr13, nacimiento: p.nac.slice(2).replace(/-/g, ''),
        sexo: p.sexo === 'M' ? 'F' : 'M', expira: String(p.vig[1]).slice(2) + '1231',
        apellidos: p.per.paterno + ' ' + (p.per.materno || ''), nombres: p.per.nombres
      });
      q.push({ t: mrz[0], x: 60, y: 1160, s: 42, b: 1, m: 2 });
      q.push({ t: mrz[1], x: 60, y: 1222, s: 42, b: 1, m: 2 });
      q.push({ t: mrz[2], x: 60, y: 1284, s: 42, b: 1, m: 2 });
      return { w: 1100, h: 1390, q, cajas, fotos: [foto] };
    },
    CURP(p) {
      const q = [];
      let y = encabezado(q, 'CONSTANCIA DE LA CLAVE ÚNICA DE', 'REGISTRO DE POBLACIÓN (CURP)');
      q.push({ t: 'CLAVE:', x: 60, y: y + 60, s: 22, c: GRIS });
      q.push({ t: p.per.curp, x: 60, y: y + 116, s: 44, b: 1, m: 1 });
      const d = V.curpDatos(p.per.curp) || {};
      y = campos(q, y + 130, [
        ['NOMBRE:', nombreDe(p.per), 56, 29, 1],
        ['FECHA DE NACIMIENTO:', V.fmt(d.nacimiento)],
        ['SEXO:', d.sexo === 'M' ? 'MUJER' : 'HOMBRE'],
        ['ENTIDAD DE NACIMIENTO:', MAY(d.entidadNombre || '')],
        ['FECHA DE EMISIÓN:', V.fmt(p.emision)]
      ]);
      q.push({ t: 'Constancia de muestra generada para la demostración de AVBA.', x: 60, y: y + 60, s: 18, c: GRIS });
      return { w: 1100, h: y + 100, q };
    },
    IMSS(p) {
      const q = [];
      let y = encabezado(q, 'CONSTANCIA DE VIGENCIA DE DERECHOS', 'SEGURO SOCIAL · DOCUMENTO DE MUESTRA');
      const pat = p.empleador || p.emp || {};
      y = campos(q, y + 10, [
        ['NOMBRE:', nombreDe(p.per), 56, 28, 1],
        ['NSS:', p.per.nss, 50, 30, 1, 1],
        ['CURP:', p.per.curp, 48, 26, 0, 1],
        ['REGISTRO PATRONAL:', pat.registroPatronal || ''],
        ['PATRÓN:', MAY(pat.razon || '')],
        ['FECHA DE ALTA:', V.fmt(p.alta)],
        ['ESTATUS:', 'VIGENTE', 48, 26, 1, 0, VERDE],
        ['FECHA DE EMISIÓN:', V.fmt(p.emision)]
      ]);
      return { w: 1100, h: y + 70, q };
    },
    MEDICO(p) {
      const q = [];
      let y = encabezado(q, 'CERTIFICADO MÉDICO DE APTITUD LABORAL', 'CLÍNICA DE SALUD OCUPACIONAL DEMO');
      y = campos(q, y + 10, [
        ['NOMBRE DEL TRABAJADOR:', nombreDe(p.per), 56, 27, 1],
        ['CURP:', p.per.curp, 48, 25, 0, 1],
        ['PUESTO:', MAY(p.per.puesto || '')],
        ['TIPO DE EXAMEN:', 'PERIÓDICO DE APTITUD FÍSICA'],
        ['RESULTADO:', p.v === 'noapto' ? 'NO APTO' : 'APTO', 62, 38, 1, 0, p.v === 'noapto' ? ROJO : VERDE],
        ['FECHA DE EXPEDICIÓN:', V.fmt(p.fecha), 56],
        ['MÉDICO RESPONSABLE:', 'DRA. LAURA FUENTES RÍOS'],
        ['CÉDULA PROFESIONAL:', '1234567']
      ]);
      return { w: 1100, h: y + 70, q };
    },
    INDUCCION(p) {
      const q = [];
      let y = encabezado(q, 'CONSTANCIA DE INDUCCIÓN DE SEGURIDAD', MAY(p.planta));
      y = campos(q, y + 10, [
        ['NOMBRE:', nombreDe(p.per), 56, 28, 1],
        ['CURP:', p.per.curp, 48, 25, 0, 1],
        ['EMPRESA:', MAY((p.emp || {}).razon || '')],
        ['CALIFICACIÓN:', p.calif + ' / 100 · APROBADO'],
        ['FECHA DE EMISIÓN:', V.fmt(p.fecha)],
        ['INSTRUCTOR:', 'ING. MARCO ANTONIO SILVA · SEGURIDAD INDUSTRIAL']
      ]);
      return { w: 1100, h: y + 70, q };
    },
    DC3(p) {
      const q = [];
      q.push({ t: 'FORMATO DC-3', x: 60, y: 70, s: 34, b: 1, c: AZUL });
      q.push({ t: 'CONSTANCIA DE COMPETENCIAS O DE HABILIDADES LABORALES', x: 60, y: 112, s: 25, b: 1, c: AZUL });
      q.push({ t: 'DOCUMENTO DE MUESTRA PARA DEMOSTRACIÓN · SIN VALIDEZ OFICIAL', x: 60, y: 148, s: 17, c: ROJO });
      let y = campos(q, 170, [
        ['DATOS DEL TRABAJADOR', null, 40, 20, 1, 0, GRIS],
        ['NOMBRE:', nombreDe(p.per), 46, 27, 1],
        ['CURP:', p.per.curp, 44, 25, 0, 1],
        ['PUESTO:', MAY(p.per.puesto || '')],
        ['DATOS DE LA EMPRESA', null, 58, 20, 1, 0, GRIS],
        ['RAZÓN SOCIAL:', MAY((p.emp || {}).razon || ''), 44],
        ['RFC:', (p.emp || {}).rfc || '', 44, 25, 0, 1],
        ['DATOS DEL PROGRAMA DE CAPACITACIÓN', null, 58, 20, 1, 0, GRIS],
        ['NOMBRE DEL CURSO:', p.curso, 46, 26, 1],
        ['DURACIÓN EN HORAS:', String(p.horas), 44],
        ['PERIODO DE EJECUCIÓN: DEL', V.fmt(p.ini) + ' AL ' + V.fmt(p.fin), 44],
        ['AGENTE CAPACITADOR:', 'CAPACITACIÓN INDUSTRIAL DEMO', 44],
        ['REGISTRO STPS:', p.stps, 44]
      ], { paso: 46 });
      return { w: 1100, h: y + 70, q };
    },
    LICENCIA(p) {
      const q = [], cajas = [{ x: 30, y: 30, w: 1040, h: 610, f: '#EEF6EE' }];
      q.push({ t: 'LICENCIA DE CONDUCIR · MUESTRA', x: 60, y: 90, s: 32, b: 1, c: AZUL });
      q.push({ t: 'DOCUMENTO DE MUESTRA PARA DEMOSTRACIÓN · SIN VALIDEZ OFICIAL', x: 60, y: 128, s: 17, c: ROJO });
      q.push({ t: 'TIPO: ' + p.tipoLic, x: 800, y: 210, s: 40, b: 1, c: AZUL });
      const foto = { x: 60, y: 170, w: 210, h: 260 };
      campos(q, 160, [
        ['NOMBRE', null, 40, 20, 0, 0, GRIS],
        [MAY(p.per.nombres), null, 40, 30, 1],
        [MAY(p.per.paterno + ' ' + (p.per.materno || '')), null, 40, 30, 1],
        ['LICENCIA NO.:', p.num, 52, 25, 0, 1],
        ['FECHA DE EXPEDICIÓN:', V.fmt(p.exp), 46],
        ['VENCE:', V.fmt(p.vence), 50, 30, 1]
      ], { x: 300 });
      q.push({ t: 'CURP ' + p.per.curp, x: 60, y: 600, s: 23, m: 1 });
      return { w: 1100, h: 670, q, cajas, fotos: [foto] };
    },
    CSF(p) {
      const q = [];
      let y = encabezado(q, 'CONSTANCIA DE SITUACIÓN FISCAL', 'CÉDULA DE IDENTIFICACIÓN FISCAL · MUESTRA');
      y = campos(q, y + 10, [
        ['RFC:', p.emp.rfc, 58, 34, 1, 1],
        ['DENOMINACIÓN O RAZÓN SOCIAL:', MAY(p.emp.razon), 52, 24],
        ['RÉGIMEN:', 'GENERAL DE LEY PERSONAS MORALES'],
        ['ESTATUS EN EL PADRÓN:', 'ACTIVO', 48, 26, 1],
        ['DOMICILIO FISCAL:', 'AV. INDUSTRIAL 1500 PARQUE INDUSTRIAL 66600 APODACA, N.L.'],
        ['LUGAR Y FECHA DE EMISIÓN:', 'MONTERREY, NUEVO LEÓN A ' + fechaLarga(p.emision), 56]
      ]);
      return { w: 1100, h: y + 70, q };
    },
    OPINION_SAT(p) {
      const q = [];
      let y = encabezado(q, 'OPINIÓN DEL CUMPLIMIENTO DE', 'OBLIGACIONES FISCALES (32-D) · MUESTRA');
      y = campos(q, y + 10, [
        ['FOLIO:', p.folio],
        ['RFC:', p.emp.rfc, 52, 30, 1, 1],
        ['RAZÓN SOCIAL:', MAY(p.emp.razon)],
        ['FECHA DE EMISIÓN:', V.fmt(p.emision)],
        ['SENTIDO:', p.sentido, 64, 40, 1, 0, p.sentido === 'POSITIVO' ? VERDE : ROJO],
        [p.sentido === 'POSITIVO' ? 'SE ENCUENTRA AL CORRIENTE EN SUS OBLIGACIONES.' : 'TIENE OBLIGACIONES PENDIENTES DE CUMPLIR.', null, 56, 22]
      ]);
      return { w: 1100, h: y + 70, q };
    },
    OPINION_IMSS(p) {
      const q = [];
      let y = encabezado(q, 'OPINIÓN DE CUMPLIMIENTO DE OBLIGACIONES', 'EN MATERIA DE SEGURIDAD SOCIAL · MUESTRA');
      y = campos(q, y + 10, [
        ['FOLIO:', p.folio],
        ['RFC:', p.emp.rfc, 52, 30, 1, 1],
        ['REGISTRO PATRONAL:', p.emp.registroPatronal],
        ['RAZÓN SOCIAL:', MAY(p.emp.razon)],
        ['FECHA DE EMISIÓN:', V.fmt(p.emision)],
        ['SENTIDO:', p.sentido, 64, 40, 1, 0, p.sentido === 'POSITIVO' ? VERDE : ROJO]
      ]);
      return { w: 1100, h: y + 70, q };
    },
    REPSE(p) {
      const q = [];
      let y = encabezado(q, 'AVISO DE REGISTRO · REPSE', 'PADRÓN PÚBLICO DE CONTRATISTAS DE SERVICIOS ESPECIALIZADOS');
      y = campos(q, y + 10, [
        ['RAZÓN SOCIAL:', MAY(p.emp.razon), 52, 24],
        ['RFC:', p.emp.rfc, 52, 30, 1, 1],
        ['FOLIO DE REGISTRO:', p.folio, 52, 28, 1],
        ['FECHA DE REGISTRO:', V.fmt(p.registro)],
        ['VIGENCIA:', '3 AÑOS A PARTIR DE LA FECHA DE REGISTRO'],
        ['ACTIVIDADES REGISTRADAS:', p.actividades, 52, 24]
      ]);
      return { w: 1100, h: y + 70, q };
    },
    SUA(p) {
      const q = [];
      let y = encabezado(q, 'SISTEMA ÚNICO DE AUTODETERMINACIÓN (SUA)', 'RESUMEN DE LIQUIDACIÓN DE CUOTAS · MUESTRA');
      y = campos(q, y + 10, [
        ['REGISTRO PATRONAL:', p.emp.registroPatronal, 52, 27, 1],
        ['RFC:', p.emp.rfc, 46, 26, 0, 1],
        ['RAZÓN SOCIAL:', MAY(p.emp.razon), 46, 23],
        ['PERIODO DE PAGO:', V.mesAnio(p.periodo.mes, p.periodo.anio).toUpperCase(), 50, 28, 1],
        ['FECHA DE PAGO:', V.fmt(p.pago), 46, 25],
        ['TRABAJADORES COTIZANTES:', String(p.trab.length), 46, 25]
      ]);
      y += 50;
      q.push({ t: 'NSS', x: 60, y, s: 20, b: 1, c: GRIS }); q.push({ t: 'NOMBRE', x: 330, y, s: 20, b: 1, c: GRIS }); q.push({ t: 'DÍAS', x: 960, y, s: 20, b: 1, c: GRIS });
      for (const t of p.trab) {
        y += 40;
        q.push({ t: t.nss, x: 60, y, s: 24, m: 1 }); q.push({ t: t.nombre.slice(0, 38), x: 330, y, s: 21 }); q.push({ t: String(t.dias), x: 975, y, s: 22 });
      }
      y = campos(q, y + 20, [
        ['TOTAL PAGADO: $', p.total, 50, 26, 1],
        ['LÍNEA DE CAPTURA:', p.linea, 44, 22, 0, 1]
      ]);
      return { w: 1100, h: y + 70, q };
    },
    POLIZA_RC(p) {
      const q = [];
      let y = encabezado(q, 'PÓLIZA DE SEGURO DE', 'RESPONSABILIDAD CIVIL GENERAL · MUESTRA');
      y = campos(q, y + 10, [
        ['ASEGURADORA:', 'SEGUROS DEMO, S.A.'],
        ['PÓLIZA NO.:', p.num],
        ['ASEGURADO:', MAY(p.emp.razon), 52, 24, 1],
        ['RFC:', p.emp.rfc, 46, 25, 0, 1],
        ['VIGENCIA: DEL', V.fmt(p.de) + ' AL ' + V.fmt(p.a), 52, 27, 1],
        ['SUMA ASEGURADA: $', p.suma + ' M.N.', 52, 27, 1],
        ['COBERTURAS:', 'RC GENERAL, PRODUCTOS Y TRABAJOS TERMINADOS']
      ]);
      return { w: 1100, h: y + 70, q };
    },
    CONTRATO(p) {
      const q = [];
      let y = encabezado(q, 'CONTRATO DE PRESTACIÓN DE SERVICIOS', 'SERVICIOS ESPECIALIZADOS · MUESTRA');
      y = campos(q, y + 10, [
        ['CONTRATO NO.:', p.num],
        ['CONTRATANTE:', MAY(p.planta)],
        ['PRESTADOR:', MAY(p.emp.razon), 52, 24, 1],
        ['RFC:', p.emp.rfc, 46, 25, 0, 1],
        ['OBJETO:', MAY(p.emp.servicio || '')],
        ['VIGENCIA: DEL', V.fmt(p.de) + ' AL ' + V.fmt(p.a), 52, 27, 1]
      ]);
      return { w: 1100, h: y + 70, q };
    }
  };
  function fechaLarga(iso) { const f = iso.split('-'); return f[2] + ' DE ' + V.MESES_LARGOS[+f[1] - 1].toUpperCase() + ' DE ' + f[0]; }
  /* «Otro documento»: se dibuja el de otro tipo con los mismos datos. */
  const OTRO = { INE: 'CURP', CURP: 'INE', IMSS: 'MEDICO', MEDICO: 'IMSS', INDUCCION: 'MEDICO', DC3: 'INDUCCION', LICENCIA: 'CURP', CSF: 'CONTRATO', OPINION_SAT: 'CSF', OPINION_IMSS: 'CSF', REPSE: 'CONTRATO', SUA: 'CSF', POLIZA_RC: 'CONTRATO', CONTRATO: 'POLIZA_RC' };
  function plantilla(p) {
    let b = V.BASE(p.tipo);
    if (p.v === 'otro' && b !== 'DC3') {
      const otro = OTRO[b];
      const p2 = Object.assign({}, p, M.params(otro, { hoy: p.hoy, persona: p.per ? Object.assign({ sexo: 'H' }, p.per) : null, empresa: p.emp, planta: p.planta }, 'ok'), { tipo: otro, v: 'ok' });
      return PLANTILLAS[otro](p2);
    }
    return PLANTILLAS[b](p);
  }

  /* Texto del documento en el orden en que se lee (renglón por renglón). */
  M.texto = function (p) {
    if (p.v === 'borroso') return '';
    const d = plantilla(p), filas = {};
    for (const e of d.q) { const k = Math.round(e.y / 8); (filas[k] = filas[k] || []).push(e); }
    return Object.keys(filas).map(Number).sort((a, b) => a - b).map(k => filas[k].sort((a, b) => a.x - b.x).map(e => e.t).join('  ')).join('\n');
  };

  /* ── Dibujo ── */
  function silueta(ctx, f, semilla) {
    const r = M.azar('foto|' + semilla);
    const tonos = ['#C9D6E8', '#D8CFE6', '#CFE3D6', '#E6D9C9', '#D3DCE3'];
    ctx.fillStyle = tonos[Math.floor(r() * tonos.length)];
    ctx.fillRect(f.x, f.y, f.w, f.h);
    ctx.fillStyle = '#8D99AB';
    ctx.beginPath(); ctx.arc(f.x + f.w / 2, f.y + f.h * 0.38, f.w * 0.22, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(f.x + f.w / 2, f.y + f.h * 0.98, f.w * 0.42, f.h * 0.36, 0, Math.PI, 0); ctx.fill();
    ctx.strokeStyle = '#9AA6B8'; ctx.lineWidth = 2; ctx.strokeRect(f.x, f.y, f.w, f.h);
  }
  M.dibujar = function (p, escala) {
    const d = plantilla(p), k = escala || 1;
    const c = document.createElement('canvas');
    c.width = Math.round(d.w * k); c.height = Math.round(d.h * k);
    const x = c.getContext('2d');
    x.scale(k, k);
    x.fillStyle = '#FFFFFF'; x.fillRect(0, 0, d.w, d.h);
    for (const b of (d.cajas || [])) {
      x.fillStyle = b.f; x.strokeStyle = '#C5D0DE'; x.lineWidth = 2;
      redondo(x, b.x, b.y, b.w, b.h, 22); x.fill(); x.stroke();
    }
    x.strokeStyle = '#D5DCE6'; x.lineWidth = 2; x.strokeRect(8, 8, d.w - 16, d.h - 16);
    for (const f of (d.fotos || [])) silueta(x, f, p.per ? p.per.curp : p.tipo);
    // Marca de agua (clara: no estorba la lectura)
    x.save(); x.translate(d.w / 2, d.h / 2); x.rotate(-0.42);
    x.fillStyle = 'rgba(200, 40, 40, 0.09)'; x.font = 'bold 120px Arial, Helvetica, sans-serif'; x.textAlign = 'center';
    x.fillText('MUESTRA', 0, 0); x.font = 'bold 54px Arial, Helvetica, sans-serif'; x.fillText('DEMO · SIN VALIDEZ', 0, 80);
    x.restore();
    for (const e of d.q) {
      x.fillStyle = e.c || TINTA;
      // Los códigos (CURP, RFC, NSS) en letra normal: en Courier el OCR confunde el 0 con la O. Sólo la MRZ es monoespaciada.
      const fuente = s => (e.b ? 'bold ' : '') + s + 'px ' + (e.m === 2 ? '"Courier New", Courier, monospace' : 'Arial, Helvetica, Roboto, sans-serif');
      // Que nada se salga del documento ni se encime con lo que sigue en el mismo renglón: si no cabe, se achica.
      const sigue = d.q.filter(o => o !== e && Math.abs(o.y - e.y) < 6 && o.x > e.x).reduce((m, o) => Math.min(m, o.x), d.w - 6);
      const cabe = sigue - e.x - (sigue >= d.w - 6 ? 28 : 22);
      let s = e.s; x.font = fuente(s);
      const ancho = x.measureText(e.t).width;
      if (ancho > cabe) { s = Math.max(11, Math.floor(s * cabe / ancho * 10) / 10); x.font = fuente(s); }
      x.fillText(e.t, e.x, e.y);
    }
    if (p.v === 'borroso') return borroso(c);
    return c;
  };
  function redondo(x, a, b, w, h, r) {
    x.beginPath(); x.moveTo(a + r, b); x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r);
    x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath();
  }
  /* Foto movida y sin contraste: se reduce mucho y se vuelve a ampliar (sirve en todos los navegadores). */
  function borroso(c) {
    const ch = document.createElement('canvas'); ch.width = Math.max(1, Math.round(c.width / 11)); ch.height = Math.max(1, Math.round(c.height / 11));
    const a = ch.getContext('2d'); a.imageSmoothingEnabled = true; a.drawImage(c, 0, 0, ch.width, ch.height);
    const o = document.createElement('canvas'); o.width = c.width; o.height = c.height;
    const b = o.getContext('2d'); b.imageSmoothingEnabled = true; b.drawImage(ch, 0, 0, o.width, o.height);
    b.fillStyle = 'rgba(235, 232, 225, 0.45)'; b.fillRect(0, 0, o.width, o.height);
    return o;
  }

  /* ── Avatar de la persona (iniciales; la demo no usa fotos reales) ── */
  const TONOS = [['#185FA5', '#E6F1FB'], ['#2F6B1E', '#E8F3E1'], ['#8A5A00', '#FFF3D6'], ['#6B21A8', '#F3E8FF'], ['#0E7490', '#E0F7FA'], ['#9F1239', '#FFE4E6']];
  const inicialesDe = per => (V.limpia(per.nombres).charAt(0) + V.limpia(per.paterno).charAt(0)) || '?';
  const tonoDe = (per, ini) => TONOS[M.hash(per.curp || per.id || ini) % TONOS.length];
  M.avatar = function (per, tam) {
    const s = tam || 44;
    const ini = inicialesDe(per), t = tonoDe(per, ini);
    return '<svg class="avatar" width="' + s + '" height="' + s + '" viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="22" fill="' + t[1] +
      '"/><text x="22" y="27.5" text-anchor="middle" font-family="system-ui,Segoe UI,Roboto,Arial" font-size="16" font-weight="800" fill="' + t[0] + '">' + ini + '</text></svg>';
  };
  /* ── Retrato de MUESTRA (vertical 3:4): la «fotografía registrada» que la caseta enseña en grande para que el guardia compare
     el rostro. Como una foto de credencial: fondo de estudio neutro con una luz suave, la silueta de una persona (cabeza y cuello
     en gris pizarra, su cabello —corto, con raya o largo— y su ropa con cuello de camisa) y nada de caras reales ni generadas.
     Los colores son los mismos para todos: el estado de la caseta lo lleva SÓLO el marco (verde, rojo o azul); de una persona a
     otra cambian el cabello y el color de la ropa, que nunca es rojo ni verde (en la caseta, rojo es «negado» y verde «permitido»).
     M.retrato(persona, ancho) → <svg class="retrato"> de ancho × ancho·4/3 (sus degradados con un id propio en cada dibujo). ── */
  const ROPA = ['#2F5F93', '#A8731A', '#5E4391', '#1F6E7A', '#46607E'];     // azul, ámbar, morado, turquesa y pizarra
  const PELO = '#343F4D', CABEZA = '#5A697E', CUELLO = '#4C5A6E';
  const PELO_FRENTE = [
    'M17.6 29.5C16.8 18.2 22.4 13.2 30 13.2s13.2 5 12.4 16.3c-1.2-5.9-5.2-9.3-12.2-9.3-6.8 0-11.2 3.2-12.6 9.3z',                      // corto
    'M17.5 30C16.5 17.8 22.4 12.9 30.4 13c8.2.1 13.5 5.6 12.1 17.2-.8-4.8-2.9-8.2-6.6-9.8-4.3 2.3-10.5 3-15.6 2.5-1.5 1.8-2.4 4.3-2.8 7.1z', // con raya
    'M17.8 28.4c.6-9.2 5.4-14.1 12.3-14.1 7.1 0 11.7 5 12 13.6-2.9-3.9-7.2-6-13.1-6.2-4.8.4-8.6 2.8-11.2 6.7z'                              // largo: el fleco
  ];
  const PELO_LARGO = 'M15.4 50C12.8 36 14 15.2 30 13s17.2 23 14.6 37c-2.6 1.6-6.4 2.3-10.2 2.3V40H25.6v12.3c-3.8 0-7.6-.7-10.2-2.3z';   // atrás (el cuello tapa su hueco)
  let nRetrato = 0;
  M.retrato = function (per, ancho) {
    const w = ancho || 60, h = Math.round(w * 4 / 3), id = 'rdr' + (++nRetrato);
    const x = M.hash(per.curp || per.id || inicialesDe(per)), ropa = ROPA[x % ROPA.length];
    // El peinado de muestra no contradice a la persona: lo dice la letra del sexo de su CURP (la 11.ª: H, M o X). Con «compare el
    // rostro» a la vista, un «Óscar» con el cabello largo se lee como otra persona. H: corto o con raya; M: largo; otra, con raya.
    const sx = String(per.curp || '').charAt(10), peinados = sx === 'H' ? [0, 1] : sx === 'M' ? [2] : [1];
    const pelo = peinados[Math.floor(x / ROPA.length) % peinados.length];
    return '<svg class="retrato" width="' + w + '" height="' + h + '" viewBox="0 0 60 80" aria-hidden="true">' +
      '<defs><linearGradient id="' + id + 'f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#E9EEF5"/><stop offset="1" stop-color="#C6D0DC"/></linearGradient>' +
      '<radialGradient id="' + id + 'l" cx=".5" cy=".36" r=".52"><stop offset="0" stop-color="#fff" stop-opacity=".6"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>' +
      '<radialGradient id="' + id + 'v" cx=".5" cy=".42" r=".74"><stop offset=".62" stop-color="#0B2545" stop-opacity="0"/><stop offset="1" stop-color="#0B2545" stop-opacity=".2"/></radialGradient></defs>' +
      '<rect width="60" height="80" fill="url(#' + id + 'f)"/><rect width="60" height="80" fill="url(#' + id + 'l)"/>' +
      (pelo === 2 ? '<path d="' + PELO_LARGO + '" fill="' + PELO + '"/>' : '') +
      '<path d="M25 41.5v12q5 4.8 10 0v-12z" fill="' + CUELLO + '"/>' +
      '<path d="M0 80C.4 66 7.6 58.4 19.4 55.8l5.6-1.6q5 4.8 10 0l5.6 1.6C52.4 58.4 59.6 66 60 80z" fill="' + ropa + '"/>' +
      '<path d="M24 53.6 30 62.6l6-9-2.1-1.1L30 57.8l-3.9-5.3z" fill="#F4F6F9" fill-opacity=".95"/>' +
      '<ellipse cx="17.5" cy="31.4" rx="2.1" ry="3.5" fill="' + CABEZA + '"/><ellipse cx="42.5" cy="31.4" rx="2.1" ry="3.5" fill="' + CABEZA + '"/>' +
      '<ellipse cx="30" cy="30.2" rx="12.4" ry="15.2" fill="' + CABEZA + '"/>' +
      '<path d="' + PELO_FRENTE[pelo] + '" fill="' + PELO + '"/>' +
      '<rect width="60" height="80" fill="url(#' + id + 'v)"/></svg>';
  };
})(typeof window !== 'undefined' ? window : globalThis);
