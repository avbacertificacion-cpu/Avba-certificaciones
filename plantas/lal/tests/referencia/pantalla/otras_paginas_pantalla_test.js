// LAS PÁGINAS SUELTAS DE LA LAGUNA, en pantalla (el servidor: api_otras_paginas_test.mjs). Lo que salió al revisarlas el 29/12/2026: «Personal y permisos»
// sólo para buscar y dar permisos, la constancia DC-3 en la pantalla del supervisor, «LAL-0001» en el servicio médico, los carnets en un teléfono angosto y con el
// nombre de la planta para una empresa, y los textos de cuentas, el tablero, los días omitidos y el menú. Contra la planta LAL (plantas.sh). Todo inventado.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const { listaTipica } = require('./lista_tipica.js');
const LAL = 'http://localhost:8796/controlaccesos-lal/', API = LAL + 'api/index.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_lal -e "${q}"`).toString().trim();
const post = async (action, tok, payload = {}) => (await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: JSON.stringify({ action, payload }) })).json();
const hasta = async (f, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true; } catch (e) {} await new Promise(r => setTimeout(r, 150)); } return false; };
const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Mexico_City' });
const dia = (f, n) => new Date(Date.parse(f + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10), dmy = f => f.split('-').reverse().join('/');
const CAPTURAS = process.env.CAPTURAS || '';
const txt = async (p, s) => ((await p.textContent(s)) || '').replace(/\s+/g, ' ').trim();
const cabe = p => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
const SES = { ADMIN: { token: 'tok-admin', usuario: 'admin', rol: 'ADMIN', nombre: 'ADMINISTRACION' }, PLANTA: { token: 'tok-planta', usuario: 'planta', rol: 'PLANTA', nombre: 'ADMINISTRADOR DE PLANTA' },
              MEDICO: { token: 'tok-medico', usuario: 'medico', rol: 'MEDICO', nombre: 'ENF. LAURA MEDINA' }, CLIENTE: { token: 'tok-cliente', usuario: 'cliente', rol: 'CLIENTE', nombre: 'CLIENTE DE PRUEBA' } };
async function pagina(b, s, url, ancho = 1200) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: 900 }, timezoneId: 'America/Mexico_City' });
  await ctx.addInitScript(x => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_lal_sesion', JSON.stringify(x)); sessionStorage.setItem('ya', '1'); } }, s);
  const p = await ctx.newPage(); p.dialogos = [];
  p.on('pageerror', e => { fallas++; console.log('FALLA error en ' + url + ': ' + e.message); });
  p.on('dialog', d => { p.dialogos.push(d.message()); d.accept(); });
  p.foto = n => CAPTURAS ? p.screenshot({ path: `${CAPTURAS}/${n}.png`, fullPage: true }) : null;
  await p.goto(LAL + url);
  return p;
}

(async () => {
  const b = await chromium.launch();
  try {
    // Un contratista con su DC-3 aprobado y otro vencido, y una persona de AVBA que hoy entró
    await listaTipica(LAL);
    await post('DOC_EMPRESA_GUARDAR', 'tok-admin', { nombre: 'Constructora Peñalta Demo', usuario: 'penalta.prueba', password: 'proveedor-123' });
    const E = +sql('SELECT MAX(id) FROM doc_empresas');
    const R = (await post('DOC_PERSONA_GUARDAR', 'tok-admin', { empresa_id: E, nombre: 'Ramiro Esteban Villarreal Duarte', puesto: 'SOLDADOR', actividades: ['Trabajos en altura', 'Izaje y maniobras'] })).persona;
    for (const [i, nombre] of ['DC-3 Trabajos en altura', 'DC-3 Izaje y maniobras'].entries()) {
      const uid = 'op-pant-00000' + i;
      await post('DOC_SUBIR', 'tok-admin', { uid, tipo_id: +sql(`SELECT id FROM doc_tipos WHERE nombre = '${nombre}'`), persona_id: R.id, archivos: 1, fecha: hoy });
      const fd = new FormData(); fd.append('action', 'DOC_ARCHIVO'); fd.append('uid', uid); fd.append('n', '1'); fd.append('archivo', new Blob(['%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n'], { type: 'application/pdf' }), 'doc.pdf');
      await fetch(API, { method: 'POST', headers: { Authorization: 'Bearer tok-admin' }, body: fd });
      await post('DOC_REVISAR', 'tok-admin', { id: +sql(`SELECT id FROM doc_documentos WHERE uid = '${uid}'`), accion: 'aprobar', fecha: hoy });
    }
    sql(`UPDATE doc_documentos SET vence = '${dia(hoy, -5)}' WHERE uid = 'op-pant-000001'`);
    await post('DOC_PERSONA_GUARDAR', 'tok-admin', { id: R.id, empresa_id: E, nombre: 'Ramiro Esteban Villarreal Duarte', puesto: 'SOLDADOR A', actividades: ['Trabajos en altura', 'Izaje y maniobras'] });
    const AV = (await post('BASE_EMPRESA_GUARDAR', 'tok-planta', { nombre: 'AVBA INSPECCIONES', correos: 'avba@prueba-demo.com' })).clave;
    const elsa = (await post('BASE_PERSONA_GUARDAR', 'tok-planta', { nombre: 'ELSA MARINA OCHOA TREJO', empresa: AV, area: 'AREAS OPERATIVAS', apto: 'SI' })).id;
    await post('ACCESO_REGISTRAR', 'tok-punto1', { uid: 'op-pant-reg-01', tipo: 'entrada', capturado: new Date(Date.now() - 6e4).toLocaleString('sv-SE', { timeZone: 'America/Mexico_City' }), lugar: 'ACCESO', codigo: elsa, origen: 'tarjeta', modo_equipo: '' });

    // ══ «Personal y permisos»: buscar y dar permisos; lo demás se cambia en su lugar ══
    let p = await pagina(b, SES.PLANTA, 'personal.html');
    await p.waitForSelector('.per:has-text("RAMIRO")');
    ok(!(await p.locator('#c-sp:visible, #b-importar:visible, #b-nueva:visible, #b-sustituir:visible').count()) && !/SharePoint|Cargar Excel/.test(await p.innerText('main')), 'Personal y permisos: sin SharePoint, ni «Cargar Excel», ni «Agregar persona»');
    const campos = () => p.evaluate(() => ['p-codigo', 'p-nombre', 'p-empresa', 'p-cargo'].every(k => document.getElementById(k).disabled));
    await p.click('.per:has-text("RAMIRO")'); await p.waitForSelector('#v-per:not([hidden])');
    ok(await campos() && await p.isHidden('#p-guardar') && await p.isHidden('#p-eliminar') && /sus datos se cambian, y se da de baja, en Control documental/.test(await txt(p, '#per-doc')) && await p.isHidden('#per-emp'), 'un contratista: sus datos sólo se leen, sin «Guardar» ni «Quitar de la base»; dice dónde se cambian');
    ok(await p.isVisible('#sec-permisos'), 'y sí se le dan permisos'); await p.foto('otras_1_contratista');
    await p.reload(); await p.waitForSelector('.per:has-text("ELSA")'); await p.click('.per:has-text("ELSA")'); await p.waitForSelector('#v-per:not([hidden])');
    ok(await campos() && await p.isHidden('#p-guardar') && await p.isHidden('#p-eliminar') && await p.isVisible('#per-emp a[href="base-empresas.html"]') && await p.isHidden('#per-doc'), 'y alguien de «Personal por empresa», igual, con la liga a esa página');
    await p.goto(LAL + 'personal.html?id=29999');
    ok(await hasta(async () => /El ID 29999 no está en la base/.test(await txt(p, '#toast'))) && await p.isHidden('#v-per'), 'un ID que no está en la base ya no abre «Agregar persona»');
    await p.context().close();

    // ══ El supervisor ══
    p = await pagina(b, SES.ADMIN, 'supervisor.html', 390);
    await p.waitForFunction(() => /constancia/.test(document.getElementById('base-tx').textContent), null, { timeout: 12000 });
    ok(/2 personas y 2 constancias DC-3 aprobadas/.test(await txt(p, '#base-tx')), 'el supervisor: «' + (await txt(p, '#base-tx')) + '»');
    const escanear = async codigo => { await p.evaluate(c => { CA_LECTOR_QR.leer = () => Promise.resolve({ codigo: c }); document.getElementById('b-escanear').click(); }, codigo); await p.waitForFunction(c => document.querySelector('#res .carnet') && document.querySelector('#res .carnet').textContent.includes(c), codigo.replace(/^0/, ''), { timeout: 9000 }); };
    await escanear('00001');
    ok(await txt(p, '#res-nombre') === 'RAMIRO ESTEBAN VILLARREAL DUARTE' && await txt(p, '#res-resumen') === '✔1 constancia DC-3 vigente' && (await txt(p, '#res-activos')).includes('Vigente hasta ' + dmy(dia(hoy, 365))), 'la constancia aprobada, con su vigencia: «' + (await txt(p, '#res-activos')) + '»');
    ok(/1 vencida \(no cuenta\)/.test(await txt(p, '#res-vencidos')) && (await txt(p, '#res-vencidos')).includes('Venció el ' + dmy(dia(hoy, -5))), 'y la vencida aparte: «' + (await txt(p, '#res-vencidos')) + '»'); await p.foto('otras_2_supervisor');
    await escanear(elsa);
    ok(/Sin constancia DC-3 aprobada/.test(await txt(p, '#res')) && !/base de ingreso/.test(await txt(p, '#res')) && await cabe(p), 'quien no la tiene: «' + (await p.innerText('#res .nota')) + '»');
    await p.context().close();

    // ══ El servicio médico, en el teléfono ══
    p = await pagina(b, SES.MEDICO, 'medico.html', 390);
    await p.waitForSelector('#f-id'); await p.fill('#id', 'LAL-0001'); await p.press('#id', 'Enter'); await p.waitForSelector('#per:not([hidden])');
    ok(/RAMIRO ESTEBAN VILLARREAL DUARTE/.test(await txt(p, '#per')) && !/no está en la base/.test(await txt(p, '#per')) && await p.isHidden('#per-datos'), 'el servicio médico escribe «LAL-0001» y sale quién es, sin pedir su nombre'); await p.foto('otras_3_medico');
    await p.context().close();

    // ══ Los carnets ══
    for (const ancho of [360, 375]) { p = await pagina(b, SES.PLANTA, 'carnets.html', ancho); await p.waitForSelector('#controles:not([hidden])'); ok(await cabe(p) && await p.isVisible('#f-desde'), 'los carnets caben en un teléfono de ' + ancho); if (ancho === 360) await p.foto('otras_4_carnets'); await p.context().close(); }
    const prov = (await post('LOGIN', '', { usuario: 'penalta.prueba', password: 'proveedor-123' })).token;
    await post('DOC_PRIVACIDAD', prov, {});
    p = await pagina(b, { token: prov, usuario: 'penalta.prueba', rol: 'PROVEEDOR', nombre: 'CONSTRUCTORA PEÑALTA DEMO' }, 'carnets.html', 390);
    await p.waitForSelector('#controles:not([hidden])');
    ok(await txt(p, '#t-planta') === 'Planta La Laguna' && !/LAL\b/.test((await p.title()) + (await txt(p, 'header'))), 'a una empresa le dice «' + (await txt(p, '#t-planta')) + '», no las siglas del cliente (en la pestaña: «' + (await p.title()) + '»)');
    await p.context().close();

    // ══ Cuentas ══
    sql("INSERT INTO sesiones_usuario (token, usuario_id, origen, creado, expira) SELECT 'tok-planta-2', id, '', NOW(), DATE_ADD(NOW(), INTERVAL 1 DAY) FROM usuarios WHERE usuario = 'planta'");
    p = await pagina(b, SES.ADMIN, 'cuentas.html'); await p.waitForSelector('.cuenta:has-text("CLIENTE DE PRUEBA")');
    ok(/2 sesiones abiertas/.test(await txt(p, '.cuenta:has-text("ADMINISTRADOR DE PLANTA")')) && /1 sesión abierta(?!s)/.test(await txt(p, '.cuenta:has-text("CLIENTE DE PRUEBA")')), 'Cuentas: «2 sesiones abiertas» y «1 sesión abierta»');
    ok(!/auxiliar/i.test(await p.innerText('main')), 'sin hablar del auxiliar, que aquí no hay');
    const nombres = await p.evaluate(() => fetch('cuentas.html').then(r => r.text()).then(t => /var TIPO_ENVIO = (\{[\s\S]*?\});/.exec(t)[1]));
    ok(['qr_empresa', 'vencimientos', 'acceso_prueba'].every(k => nombres.includes(k + ':')), 'los envíos de QR, de vencimientos y del área de pruebas salen con su nombre');
    await p.context().close();

    // ══ Lo que se cuenta: el tablero, los días omitidos y el menú ══
    p = await pagina(b, SES.CLIENTE, 'tablero.html'); await p.waitForSelector('#cuadre:not([hidden])');
    ok(/se identifica por el número de su QR \(LAL-0001\)/.test(await txt(p, 'body')) && !/recuadro azul/.test(await p.innerText('body')), 'el tablero identifica a la gente por su QR');
    await p.click('button:has-text("7 días")'); ok(await hasta(async () => /Dentro al \d\d\/\d\d 00:00/.test(await txt(p, '#cuadre'))) && !/Dentro a las \d\d\//.test(await txt(p, '#cuadre')), 'el cuadre de varios días: «' + (/Dentro al [\d/]+ [\d:]+/.exec(await txt(p, '#cuadre')) || [''])[0] + '»');
    await p.context().close();
    p = await pagina(b, SES.ADMIN, 'omitidos.html'); await p.waitForSelector('text=Días con registros');
    ok(/día trabajado del personal de AVBA en Asistencia y en Pagos/.test(await p.innerText('main')) && !(await p.locator('#txt-fotos:visible').count()), 'Días omitidos avisa de la nómina y no habla de fotografías');
    await p.context().close();
    p = await pagina(b, SES.PLANTA, 'index.html'); await p.waitForSelector('#m-mas summary'); await p.click('#m-mas summary');
    ok(await hasta(async () => /2 personas en la base/.test(await txt(p, '#m-personal'))) && !/Excel/.test(await txt(p, '#m-personal')), 'el menú: «' + (await txt(p, '#m-personal')) + '»');
    await p.context().close();
  } catch (e) { fallas++; console.log('FALLA ' + (e && e.stack || e)); }
  await b.close();
  console.log(fallas ? `\n${fallas} FALLAS` : '\nTODO BIEN'); process.exit(fallas ? 1 : 0);
})();
