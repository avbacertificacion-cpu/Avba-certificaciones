// «Copia automática desde Drive» en Personal y permisos (personal.html, api/Drive.php). Administración la activa: la ventana genera la
// clave y el script de Google con la dirección de esta planta; el script se corre AQUÍ con un Google simulado (UrlFetchApp,
// ScriptApp, PropertiesService) que habla con la plataforma de verdad, para comprobar lo que hará cada hora: instalar el activador,
// leer el archivo SÓLO con permiso de lectura, mandar la copia sólo si cambió y fallar en voz alta si la plataforma no la acepta.
// Luego la tarjeta: la copia sin cargar (base vacía), «Revisar y cargar» (la revisión de siempre con la copia del servidor), lo que
// la copia automática deja por revisar, la pausa y lo que ve la planta. Contra la planta CDU (tests/referencia/plantas.sh).
// Personas, empresas e IDs inventados.
const { chromium } = require('playwright');
const { execSync, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const B = 'http://localhost:8796/';
const CDU = B + 'controlaccesos-cdu/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_cdu -e "${q}"`).toString().trim();
const texto = async (p, sel) => ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-drive-'));

// Un .xlsx como el que exporta Google (openpyxl)
const xlsx = (filas, hoja = 'Personal') => execSync(`python3 -c "
import sys, json, io, openpyxl
wb = openpyxl.Workbook(); ws = wb.active; ws.title = sys.argv[1]
for f in json.load(sys.stdin): ws.append(f)
b = io.BytesIO(); wb.save(b); sys.stdout.buffer.write(b.getvalue())" "${hoja}"`, { input: JSON.stringify(filas) });

/**
 * Google simulado: corre el script tal como lo da la pantalla. La API de Drive responde con `drive.meta` y `drive.archivo`
 * (y anota cada llamada); la plataforma es la de verdad (curl, porque UrlFetchApp espera la respuesta).
 */
function google() {
  const g = { props: {}, activadores: [], llamadas: [], salida: [], drive: { meta: null, archivo: null } };
  const blob = bytes => ({ bytes, nombre: null, setName(n) { this.nombre = n; return this; } });
  g.sandbox = {
    console: { log: (...a) => g.salida.push(a.join(' ')) },
    ScriptApp: {
      getOAuthToken: () => 'token-de-google',
      newTrigger: fn => ({ timeBased: () => ({ everyHours: h => ({ create: () => { g.activadores.push({ fn, h }); return {}; } }) }) }),
      getProjectTriggers: () => g.activadores.map(a => ({ getHandlerFunction: () => a.fn, _a: a })),
      deleteTrigger: t => { g.activadores.splice(g.activadores.indexOf(t._a), 1); },
    },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: k => (k in g.props ? g.props[k] : null), setProperty: (k, v) => { g.props[k] = String(v); }, deleteProperty: k => { delete g.props[k]; } }) },
    UrlFetchApp: { fetch: (url, op = {}) => {
      g.llamadas.push({ url, metodo: (op.method || 'get').toLowerCase(), auth: (op.headers || {}).Authorization || '' });
      if (url.startsWith('https://www.googleapis.com/drive/v3/files/')) {
        if ((op.method || 'get').toLowerCase() !== 'get') throw new Error('El script intentó cambiar algo en Drive');
        if (/\?fields=/.test(url)) return { getContentText: () => JSON.stringify(g.drive.meta) };
        return { getBlob: () => blob(g.drive.archivo) };
      }
      // La plataforma: multipart con el archivo, o formulario sin él (como UrlFetchApp)
      const p = op.payload || {}, args = ['-s', '-w', '\n%{http_code}', '-X', 'POST'];
      for (const [k, v] of Object.entries(p)) {
        if (v && v.bytes) { const f = path.join(TMP, 'archivo-' + Date.now()); fs.writeFileSync(f, v.bytes); args.push('-F', `${k}=@${f};filename=${v.nombre || 'archivo'}`); }
        else args.push(Object.values(p).some(x => x && x.bytes) ? '--form-string' : '--data-urlencode', `${k}=${v}`);
      }
      const out = execFileSync('curl', [...args, url]).toString();
      const i = out.lastIndexOf('\n');
      return { getResponseCode: () => +out.slice(i + 1), getContentText: () => out.slice(0, i) };
    } },
  };
  vm.createContext(g.sandbox);
  g.cargar = codigo => vm.runInContext(codigo, g.sandbox);
  g.correr = fn => vm.runInContext(fn + '()', g.sandbox);
  return g;
}

async function pagina(b, tok, rol, nombre, ancho = 1200) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: 900 }, timezoneId: 'America/Mexico_City' });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: B.slice(0, -1) });
  await ctx.addInitScript(([s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('ca_cdu_sesion', s); sessionStorage.setItem('ya', '1'); } },
                          [JSON.stringify({ token: tok, rol, usuario: rol.toLowerCase(), nombre })]);
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => d.accept());
  return p;
}
const esperarTarjeta = (p, re) => p.waitForFunction(r => new RegExp(r).test(document.getElementById('c-drive').textContent), re.source, { timeout: 10000 });

const T = ['ID', 'NOMBRE', 'EMPRESA', 'PUESTO'];
const V1 = [T,
  ['00287', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO', 'SOLDADOR'],
  ['00412', 'ANA SOFIA RUIZ PAEZ', 'MONTAJES DEL GOLFO', 'AYUDANTE GENERAL'],
  ['00600', 'JUAN CARLOS PEREZ LOPEZ', 'SERVICIOS INDUSTRIALES DEL NORTE', 'ELECTRICISTA']];
const V2 = [T,
  ['00287', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO', 'SOLDADOR ESPECIALISTA'],
  ['00412', 'ANA SOFIA RUIZ PAEZ', 'MONTAJES DEL GOLFO', 'AYUDANTE GENERAL'],
  ['00600', 'PEDRO ALONSO GARZA RIOS', 'SERVICIOS INDUSTRIALES DEL NORTE', 'ELECTRICISTA'],
  ['00601', 'OSCAR IVAN MORENO ESQUIVEL', 'TRANSPORTES RIO BRAVO', 'CHOFER']];

(async () => {
  execSync('rm -rf /tmp/ca-plantas/controlaccesos-cdu/uploads/accesos/drive');
  const b = await chromium.launch();
  try {
    const p = await pagina(b, 'tok-admin', 'ADMIN', 'ADMINISTRACION AVBA');
    await p.goto(CDU + 'personal.html');
    await esperarTarjeta(p, /Todavía no está activa/);
    ok(await texto(p, '#dr-chip') === 'Sin activar' && await p.isVisible('#dr-activar') && await p.isHidden('#dr-pausa'), 'Administración: la tarjeta dice que no está activa y ofrece «Activar»');

    // ── Activar: la clave y el script ──
    await p.click('#dr-activar');
    const ENLACE = 'https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit#gid=0';
    await p.fill('#dr-enlace', ENLACE);
    await p.click('#dr-generar');
    await p.waitForSelector('#dr-paso2:not([hidden])');
    const codigo = await p.inputValue('#dr-script'), manifiesto = JSON.parse(await p.inputValue('#dr-manifiesto'));
    const clave = (codigo.match(/var CLAVE = "(avba-[0-9a-f]+)"/) || [])[1];
    ok(!!clave && sql("SELECT valor FROM ca_ajustes WHERE clave='drive_clave'") === require('crypto').createHash('sha256').update(clave).digest('hex'),
       'el script trae la clave nueva (en la base sólo queda su huella)');
    ok(codigo.includes('var PLATAFORMA = "' + CDU + 'api/index.php"') && codigo.includes('var ARCHIVO = "' + ENLACE + '"') && /Planta CDU/.test(codigo),
       'el script trae la dirección de esta planta y el enlace del archivo');
    ok(JSON.stringify(manifiesto.oauthScopes) === JSON.stringify(['https://www.googleapis.com/auth/drive.readonly', 'https://www.googleapis.com/auth/script.external_request', 'https://www.googleapis.com/auth/script.scriptapp']),
       'el manifiesto pide sólo LEER Drive, conectarse a la plataforma y el activador de cada hora');
    ok(await p.isHidden('#dr-falta-enlace') && /sólo se ve ahora/.test(await texto(p, '#dr-paso2')), 'con el enlace puesto no pide pegarlo; avisa que la clave sólo se ve ahora');
    await p.click('[data-copiar="dr-script"]');
    ok((await p.evaluate(() => navigator.clipboard.readText())) === codigo, '«Copiar» copia el script completo');
    await p.screenshot({ path: 'tests/referencia/pantalla/drive_activar.png' });
    await p.click('#v-drive [data-cerrar]');
    await esperarTarjeta(p, /Falta pegar el script/);
    ok(await texto(p, '#dr-chip') === 'Esperando al script', 'antes de instalarlo en Google: «Esperando al script»');

    // ── El script en Google (simulado): instalar ──
    const g = google();
    g.cargar(codigo);
    g.drive.meta = { name: 'BASE DE PERSONAL CONTRATISTAS', mimeType: 'application/vnd.google-apps.spreadsheet', modifiedTime: '2026-12-03T15:04:05.000Z' };
    g.drive.archivo = xlsx(V1);
    g.correr('instalar');
    ok(g.activadores.length === 1 && g.activadores[0].fn === 'revisar' && g.activadores[0].h === 1, 'instalar: deja un activador que corre «revisar» cada hora');
    const aDrive = g.llamadas.filter(l => l.url.startsWith('https://www.googleapis.com/'));
    ok(aDrive.length === 2 && aDrive.every(l => l.metodo === 'get' && l.auth === 'Bearer token-de-google') && /1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789\?fields=/.test(aDrive[0].url)
       && /\/export\?mimeType=application%2Fvnd\.openxmlformats/.test(aDrive[1].url), 'lee los datos del archivo y lo exporta a Excel (sólo lecturas, con su permiso)');
    ok(g.props.enviada === '2026-12-03T15:04:05.000Z|' && /vacía/.test(g.salida.join(' ')), 'la copia llegó (anota qué versión mandó): ' + g.salida[0]);
    g.correr('instalar');
    ok(g.activadores.length === 1, 'instalar otra vez no duplica el activador');
    // Cada hora sin cambios: sólo avisa que revisó (no vuelve a mandar el archivo)
    g.llamadas.length = 0; g.salida.length = 0;
    g.correr('revisar');
    ok(g.llamadas.length === 2 && !g.llamadas.some(l => /export|alt=media/.test(l.url)) && /no ha cambiado/.test(g.salida[0]), 'sin cambios: no baja el archivo, sólo avisa que revisó');

    // ── La tarjeta: la copia sin cargar (base vacía) y «Revisar y cargar» ──
    await p.reload();
    await esperarTarjeta(p, /Sin cargar: revísala/);
    ok(await texto(p, '#dr-chip') === 'Activa' && /Revisa «BASE DE PERSONAL CONTRATISTAS» cada hora\. Última revisión: hoy a las \d\d:\d\d \(hace un momento\)/.test(await texto(p, '#dr-texto')),
       'activa: «Revisa … cada hora. Última revisión: hoy a las … (hace un momento)»');
    ok(/primera carga se revisa a mano/.test(await texto(p, '#dr-ultima')) && await p.isVisible('#dr-ultima [data-revisar]'), 'la primera copia espera: «Revisar y cargar»');
    const dl = await p.getAttribute('#dr-ultima a[download]', 'href');
    ok(/descargar\.php\?tipo=drive&id=\d+&token=/.test(dl), 'y se puede descargar');
    await p.click('#dr-ultima [data-revisar]');
    await p.waitForSelector('#imp-aplicar:not([hidden])');
    ok(await texto(p, '#imp-tit') === 'Revisar y cargar la copia de Drive' && await p.isHidden('#imp-campo-archivo') && /llegó hoy a las/.test(await texto(p, '#imp-ayuda-drive')),
       'la ventana de Cargar Excel, con la copia del servidor (sin elegir archivo)');
    ok(/3\s*personas en el archivo/.test(await texto(p, '#imp-cuenta')) && /3\s*nuevas/.test(await texto(p, '#imp-cuenta')), 'la revisión de siempre: 3 nuevas');
    await p.click('#imp-aplicar');
    await p.waitForFunction(() => /Base actualizada/.test(document.getElementById('imp-msg').textContent));
    await p.click('#v-imp [data-cerrar]');
    await esperarTarjeta(p, /Revisada y cargada por ADMINISTRACION/);
    ok(/✓ Cargada/.test(await texto(p, '#dr-ultima')) && await p.isHidden('#dr-ultima [data-revisar]'), 'la copia queda «✓ Cargada», con quién la revisó');
    await p.waitForFunction(() => /3 personas en la base/.test(document.getElementById('sub').textContent));
    ok(true, 'la lista ya tiene a las 3 personas');

    // ── El cliente cambia el archivo: lo seguro se carga solo, lo demás queda en la tarjeta ──
    g.drive.meta = { ...g.drive.meta, modifiedTime: '2026-12-03T18:30:00.000Z' };
    g.drive.archivo = xlsx(V2);
    g.correr('revisar');
    ok(g.props.enviada === '2026-12-03T18:30:00.000Z|' && /Queda 1 por revisar/.test(g.salida.pop()), 'cambió: manda la copia nueva');
    await p.reload();
    await esperarTarjeta(p, /Falta revisar algo/);
    const ult = await texto(p, '#dr-ultima');
    ok(/1 persona nueva y 1 con cambio de empresa o cargo/.test(ult), 'la tarjeta dice qué se cargó solo');
    const filas = await p.$$eval('#dr-ultima tbody tr', l => l.map(tr => Array.from(tr.cells, c => c.textContent.trim()).join(' | ')));
    ok(filas.length === 1 && /^4 \| 00600 \| PEDRO ALONSO GARZA RIOS \| El carnet AVBA-0600 ya es de JUAN CARLOS PEREZ LOPEZ .* para que ese carnet no cambie de dueño/.test(filas[0]),
       'y la tabla de lo que no se cargó solo, con el porqué (' + filas[0] + ')');
    ok(await p.isVisible('#dr-ultima [data-revisar]') && /Copias anteriores \(1\)/.test(await texto(p, '#dr-hist-tit')), '«Revisar y cargar» en la nueva; la anterior en «Copias anteriores»');
    await p.waitForFunction(() => /4 personas en la base/.test(document.getElementById('sub').textContent));
    ok(sql("SELECT nombre FROM personal WHERE clave='600'") === 'JUAN CARLOS PEREZ LOPEZ', 'el nombre del ID 600 no cambió solo');
    await p.locator('#c-drive').screenshot({ path: 'tests/referencia/pantalla/drive_tarjeta.png' });

    // ── La plataforma no acepta la copia: el script falla (Google le avisa a la cuenta por correo) ──
    const g2 = google();
    g2.cargar(codigo.replace(clave, 'avba-' + '0'.repeat(48)));
    g2.drive.meta = g.drive.meta; g2.drive.archivo = g.drive.archivo;
    let error = '';
    try { g2.correr('revisar'); } catch (e) { error = e.message; }
    ok(/La plataforma respondió 403: La clave no es la de esta planta/.test(error) && !g2.props.enviada, 'con una clave equivocada el script falla con el motivo y no anota nada: ' + error);
    // Sin el enlace del archivo
    const g3 = google();
    g3.cargar(codigo.replace(ENLACE, ''));
    try { g3.correr('revisar'); error = ''; } catch (e) { error = e.message; }
    ok(/Pon en ARCHIVO el enlace/.test(error), 'sin el enlace del archivo, el script lo pide');
    // Un archivo .csv (no de Google Sheets): lo baja tal cual
    const g4 = google();
    g4.cargar(codigo);
    g4.drive.meta = { name: 'base.csv', mimeType: 'text/csv', modifiedTime: '2026-12-04T10:00:00.000Z', md5Checksum: 'abc123' };
    g4.drive.archivo = Buffer.from(V2.map(f => f.join(',')).join('\n') + '\n00602,HUGO ALBERTO MEDINA LEAL,TRANSPORTES RIO BRAVO,MECANICO\n');
    g4.correr('revisar');
    ok(g4.llamadas.some(l => /alt=media/.test(l.url)) && g4.props.enviada === '2026-12-04T10:00:00.000Z|abc123' && /1 persona nueva/.test(g4.salida[0]),
       'un .csv en Drive: lo baja tal cual (sin exportar) y se carga lo seguro: ' + g4.salida[0]);

    // ── Pausa ──
    await p.reload();
    await esperarTarjeta(p, /Activa/);
    await p.click('#dr-pausa');
    await esperarTarjeta(p, /En pausa: lo que manda Drive no se carga/);
    ok(await texto(p, '#dr-chip') === 'En pausa' && await texto(p, '#dr-pausa') === 'Reanudar', 'Pausar: «En pausa» y el botón cambia a «Reanudar»');
    await p.click('#dr-pausa');
    await p.waitForFunction(() => document.getElementById('dr-chip').textContent === 'Activa');
    ok(true, 'Reanudar');

    // ── La planta: ve las copias y las revisa, pero no activa ni pausa ──
    const pl = await pagina(b, 'tok-planta', 'PLANTA', 'ADMINISTRADOR DE PLANTA', 390);
    await pl.goto(CDU + 'personal.html');
    await esperarTarjeta(pl, /Falta revisar algo|Cargada/);
    ok(await pl.isHidden('#dr-acciones') && await pl.isVisible('#dr-ultima'), 'la planta ve la tarjeta y sus copias, sin «Activar» ni «Pausar»');
    const desborda = await pl.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    ok(!desborda, 'en el teléfono (390 px) la página no se sale de lado');
    await pl.locator('#c-drive').screenshot({ path: 'tests/referencia/pantalla/drive_telefono.png' });

    // ── Sin activar, la planta no ve la tarjeta ──
    sql("DELETE FROM ca_ajustes WHERE clave LIKE 'drive_%'; DELETE FROM personal_drive");
    await pl.reload();
    await pl.waitForFunction(() => /en la base/.test(document.getElementById('sub').textContent));
    await pl.waitForTimeout(500);
    ok(await pl.isHidden('#c-drive'), 'sin activar, la planta no ve la tarjeta');
  } catch (e) {
    fallas++;
    console.log('FALLA (error) ' + (e.stack || e));
  } finally {
    await b.close();
    fs.rmSync(TMP, { recursive: true, force: true });
  }
  console.log(fallas ? `\n${fallas} FALLA(S)` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
