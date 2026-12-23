// «Actualizar la base desde SharePoint» en Personal y permisos (CDU, regla sharepoint; api/SharePoint.php; cuidado 27), como en un
// iPhone. Pedido del usuario: un botón para actualizar la base desde el SharePoint del cliente con su teléfono, pegando el enlace
// cada vez que cambie y escribiendo él el código en la página de Microsoft, y ver la revisión antes de cargar. La tarjeta guarda el
// enlace, «1. Abrir en SharePoint» lo abre en otra pestaña y «2. Cargar el archivo descargado» abre «Cargar Excel» con el selector de
// archivos; la revisión dice cuándo se guardó el Excel y avisa (también al confirmar) si es más viejo que el último que se cargó.
// En ATC la tarjeta no sale. Contra las dos plantas (tests/referencia/plantas.sh). Personas y enlaces inventados.
const { chromium, devices } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs');
const CDU = 'http://localhost:8796/controlaccesos-cdu/';
const ATC = 'http://localhost:8796/controlaccesos/';
const D = '/tmp/ca_sharepoint_pantalla/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const ses = (u, rol) => ({ token: 'tok-' + u, rol, usuario: u, nombre: u.toUpperCase() });
const sql = q => execSync(`mariadb -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba_cdu -e "${q}"`).toString().trim();
const ENLACE = 'https://contoso.sharepoint.com/:x:/s/Ingreso/EaBcDeFgHiJkLmNoPqRsTuVw?e=Xy12Ab';

/** Un Excel de la base de ingreso guardado (según el propio Excel, docProps/core.xml) en la fecha `guardado` (UTC). */
function excel(ruta, guardado, filas) {
  fs.mkdirSync(D, { recursive: true });
  fs.writeFileSync(D + 'filas.json', JSON.stringify(filas));
  execSync(`python3 - "${ruta}" "${D}filas.json" "${guardado}" <<'EOF'
import sys, json, re, zipfile, openpyxl
ruta, filas, guardado = sys.argv[1], json.load(open(sys.argv[2])), sys.argv[3]
wb = openpyxl.Workbook(); ws = wb.active; ws.title = 'GE Y SUS CONTRATISTAS'
ws.append(['CARNET', 'NOMBRE COMPLETO', 'EMPRESA', 'PUESTO', 'FECHA DE INDUCCION'])
for r in filas: ws.append(r)
wb.save(ruta + '.tmp')
with zipfile.ZipFile(ruta + '.tmp') as a, zipfile.ZipFile(ruta, 'w', zipfile.ZIP_DEFLATED) as b:
    for i in a.infolist():
        d = a.read(i.filename)
        if i.filename == 'docProps/core.xml':
            d = re.sub(rb'(<dcterms:modified[^>]*>)[^<]*(</dcterms:modified>)', lambda m: m.group(1) + guardado.encode() + m.group(2), d)
        b.writestr(i, d)
EOF`);
  fs.rmSync(ruta + '.tmp', { force: true });
}
async function equipo(b, url, clave, s) {
  const ctx = await b.newContext({ ...devices['iPhone 13'], timezoneId: 'America/Mexico_City' });
  await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, [clave, s]);
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.__dialogos = [];
  p.on('dialog', d => { p.__dialogos.push(d.message()); if (p.__cancelar) d.dismiss(); else d.accept(); });
  await p.goto(url + 'personal.html');
  return p;
}
const texto = async (p, sel) => ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const visible = (p, sel) => p.$eval(sel, e => !e.hidden && !e.closest('[hidden]')).catch(() => false);
/** «2. Cargar el archivo descargado»: el selector de archivos se abre en el mismo toque; se elige el Excel y sale la revisión */
async function cargarDescargado(p, archivo) {
  const [fc] = await Promise.all([p.waitForEvent('filechooser', { timeout: 5000 }), p.click('#sp-cargar')]);
  ok(await visible(p, '#v-imp'), '«2. Cargar el archivo descargado» abre «Cargar Excel» y el selector de archivos en el mismo toque');
  await fc.setFiles(archivo);
  await p.waitForSelector('#imp-res:not([hidden])', { timeout: 10000 });
  await p.waitForFunction(() => !document.getElementById('imp-aplicar').hidden, null, { timeout: 10000 });
}

(async () => {
  const b = await chromium.launch();
  try {
    const GENTE = [['AVBA-0001', 'RAMIRO ESTEBAN VILLARREAL DUARTE', 'MONTAJES DEL GOLFO', 'SOLDADOR'],
                   ['AVBA-0002', 'LUCIA FERNANDA OCHOA MIRELES', 'MONTAJES DEL GOLFO', 'AYUDANTE']];
    excel(D + 'nuevo.xlsx', '2026-12-05T16:00:00Z', GENTE);                                // 05/12/2026 10:00 en la planta
    excel(D + 'viejo.xlsx', '2026-12-01T16:00:00Z', [...GENTE, ['AVBA-0003', 'NORMA ISELA TREVIÑO GARZA', 'MONTAJES DEL GOLFO', 'AYUDANTE']]);

    // ══ CDU, Administración en un iPhone ══
    let p = await equipo(b, CDU, 'ca_cdu_sesion', ses('admin', 'ADMIN'));
    await p.waitForSelector('#c-sp:not([hidden])', { timeout: 8000 }).catch(() => {});
    ok(await visible(p, '#c-sp'), 'CDU: sale la tarjeta «Actualizar la base desde SharePoint»');
    ok(!(await visible(p, '#sp-abrir')) && /Pega el enlace/.test(await texto(p, '#sp-info')), 'CDU: sin enlace todavía, no hay «Abrir» y pide pegarlo');
    // Un enlace que no es de SharePoint no se guarda
    await p.fill('#sp-enlace', 'https://ejemplo.com/archivo.xlsx');
    ok(await visible(p, '#sp-guardar'), 'al escribir sale «Guardar el enlace»');
    await p.click('#sp-guardar');
    await p.waitForSelector('#toast:not([hidden])');
    ok(/SharePoint/.test(await texto(p, '#toast')) && (await p.getAttribute('#toast', 'class')).includes('err'), 'un enlace que no es de SharePoint no se guarda: ' + await texto(p, '#toast'));
    ok(sql("SELECT COUNT(*) FROM ca_ajustes WHERE clave='sp_enlace' AND valor<>''") === '0', '…y no queda en la base');
    // El bueno (pegado con espacios, como sale al copiar de un correo)
    await p.fill('#sp-enlace', '  ' + ENLACE + ' ');
    await p.click('#sp-guardar');
    await p.waitForFunction(() => /Enlace guardado/.test(document.getElementById('toast').textContent));
    ok(true, 'el enlace se guarda: «Enlace guardado.»');
    ok(await visible(p, '#sp-abrir') && !(await visible(p, '#sp-guardar')), 'sale «1. Abrir en SharePoint» y se esconde «Guardar»');
    ok(await p.getAttribute('#sp-abrir', 'href') === ENLACE && await p.getAttribute('#sp-abrir', 'target') === '_blank' &&
       /noopener/.test(await p.getAttribute('#sp-abrir', 'rel')) && /noreferrer/.test(await p.getAttribute('#sp-abrir', 'rel')),
       '«Abrir en SharePoint» abre ESE enlace en otra pestaña (sin decirle a SharePoint de dónde viene)');
    await p.reload();
    await p.waitForSelector('#c-sp:not([hidden])');
    ok(await p.inputValue('#sp-enlace') === ENLACE && /Enlace guardado el \d\d\/\d\d\/\d{4} a las \d\d:\d\d por ADMIN/.test(await texto(p, '#sp-info')),
       'al volver a abrir, el enlace sigue ahí, con cuándo y quién lo guardó: ' + await texto(p, '#sp-info'));
    // Los pasos para el iPhone
    await p.click('#sp-pasos summary');
    const pasos = await texto(p, '#sp-pasos');
    ok(/código/.test(pasos) && /Microsoft/.test(pasos) && /Descargas/.test(pasos) && /borra el archivo/.test(pasos), 'los pasos para el iPhone: el código en la página de Microsoft, Descargas y borrar el archivo al terminar');
    await p.screenshot({ path: 'tests/referencia/pantalla/sharepoint_tarjeta.png', fullPage: false });

    // 2) «Cargar el archivo descargado» con la revisión de siempre y la fecha del Excel
    await cargarDescargado(p, D + 'nuevo.xlsx');
    ok(/se guardó en Excel el 05\/12\/2026 a las 10:00/.test(await texto(p, '#imp-detalle')) && !(await p.$('#imp-viejo')),
       'la revisión dice cuándo se guardó el Excel (05/12/2026 a las 10:00) y no avisa nada más');
    await p.click('#imp-aplicar');
    await p.waitForFunction(() => /Base actualizada/.test(document.getElementById('imp-msg').textContent), null, { timeout: 10000 });
    ok(!/MÁS VIEJO/.test(p.__dialogos.join(' ')), 'al cargar, la confirmación de siempre (sin aviso de archivo viejo)');
    ok(sql("SELECT COUNT(*) FROM personal") === '2', 'la base se carga (2 personas)');
    await p.waitForFunction(() => /última base que se cargó se guardó en Excel el 05\/12\/2026 a las 10:00/.test(document.getElementById('sp-info').textContent), null, { timeout: 8000 }).catch(() => {});
    ok(/última base que se cargó se guardó en Excel el 05\/12\/2026 a las 10:00/.test(await texto(p, '#sp-info')), 'la tarjeta dice cuándo se guardó la última base que se cargó');
    await p.click('#v-imp [data-cerrar]');

    // 3) Un archivo más viejo (el que se quedó en Descargas): la revisión lo avisa en rojo y la confirmación también
    await cargarDescargado(p, D + 'viejo.xlsx');
    const viejo = await texto(p, '#imp-viejo').catch(() => '');
    ok(/más viejo que el último que se cargó/.test(viejo) && /01\/12\/2026 a las 10:00/.test(viejo) && /05\/12\/2026 a las 10:00/.test(viejo) && /IMSS y el SUA/.test(viejo),
       'un Excel más viejo que el último que se cargó: la revisión lo avisa con las dos fechas: ' + viejo.slice(0, 160));
    ok((await p.getAttribute('#imp-viejo', 'class')).includes('mal'), '…en rojo');
    await p.screenshot({ path: 'tests/referencia/pantalla/sharepoint_viejo.png', fullPage: false });
    p.__dialogos = []; p.__cancelar = true;
    await p.click('#imp-aplicar');
    await p.waitForTimeout(300);
    ok(/MÁS VIEJO/.test(p.__dialogos.join(' ')), 'al tocar «Cargar a la base», la confirmación vuelve a decir que es MÁS VIEJO');
    ok(sql("SELECT COUNT(*) FROM personal") === '2', '…y si se cancela no se carga nada');
    p.__cancelar = false;
    await p.context().close();

    // ══ CDU, el administrador de la planta: también la tiene ══
    p = await equipo(b, CDU, 'ca_cdu_sesion', ses('planta', 'PLANTA'));
    await p.waitForSelector('#c-sp:not([hidden])', { timeout: 8000 }).catch(() => {});
    ok(await visible(p, '#c-sp') && await p.getAttribute('#sp-abrir', 'href') === ENLACE, 'CDU: el administrador de la planta ve la tarjeta con el enlace guardado');
    await p.context().close();

    // ══ ATC: no existe ══
    p = await equipo(b, ATC, 'ca_sesion', ses('admin', 'ADMIN'));
    await p.waitForSelector('#b-importar', { timeout: 8000 });
    await p.waitForTimeout(800);
    ok(!(await visible(p, '#c-sp')), 'ATC: la tarjeta no sale (todo como siempre)');
    await p.context().close();
  } catch (e) { fallas++; console.log('FALLA ' + e.stack); }
  await b.close();
  console.log(fallas ? `\n${fallas} FALLAS` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
