// Entrar, salir y el inicio de cada perfil en CDU (copia local, base de prueba): crear la primera cuenta con la base vacía, el menú de
// Administración AVBA y el del administrador de la planta (sin lo que CDU no tiene: la maqueta, los descansos programados, el control
// documental ni la inteligencia artificial), dar de alta y cambiar cuentas, la espera tras varias contraseñas equivocadas, el guardia (de
// «Preparando este equipo» pasa directo a su caseta, en el turno de su cuenta), «Salir», una sesión vencida y que nada toque la sesión
// del Sistema de Gestión, que está en el mismo dominio: todo lo que CDU guarda en el navegador lleva su prefijo («ca_cdu_»).
// Lo que baja «Preparando este equipo» lo revisa base_local_pantalla_test.js; las cuentas de otra planta, conexion/pruebas. Cuentas inventadas.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const B = 'http://localhost:8794/controlaccesos-cdu/';
const D = __dirname + '/';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const sql = q => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ca_prueba -e "${q}"`).toString().trim();
// La sesión del Sistema de Gestión (mismo dominio): esta plataforma no debe tocarla
const SESION_PRINCIPAL = JSON.stringify({ token: 'token-del-sistema-de-gestion', rol: 'INSPECTOR', usuario: 'otro' });
// Los mosaicos de lo que sólo tienen otras plantas (en ATC, la maqueta y los descansos; en TMZ, el control documental y Gemini)
const DE_OTRAS = ['#m-maqueta', '#m-descansos', '#m-documental', '#m-gemini'];
// …y los que en CDU son sólo de Administración AVBA
const SOLO_ADMIN = ['#m-cuentas', '#m-omitidos', '#m-diagnostico', '#m-perfiles', '#m-medico', '#m-asistencia'];

async function navegador(b, movil = true) {
  const ctx = await b.newContext(movil
    ? { timezoneId: 'America/Mexico_City', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
    : { timezoneId: 'America/Mexico_City', viewport: { width: 1280, height: 860 } });
  // (una sola vez: si la plataforma la borrara, no vuelve a aparecer)
  await ctx.addInitScript(s => { if (!sessionStorage.getItem('ya')) { localStorage.setItem('avba_session', s); sessionStorage.setItem('ya', '1'); } }, SESION_PRINCIPAL);
  const p = await ctx.newPage();
  p.errores = [];
  p.on('pageerror', e => p.errores.push(e.message));
  p.on('dialog', d => d.accept());
  return { ctx, p };
}
const sinScrollLateral = p => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const visibles = async (p, sels) => { const l = []; for (const s of sels) if (await p.isVisible(s)) l.push(s); return l; };
/** Lo guardado en el navegador, con su nombre tal cual (js/planta.js le pone el prefijo de la planta a lo que piden las páginas) */
const guardado = p => p.evaluate(() => Object.fromEntries(Object.keys(localStorage).map(k => [k, localStorage.getItem(k)])));
async function entrar(p, usuario, password) {
  await p.goto(B + 'login.html'); await p.waitForSelector('#f-login:not([hidden])');
  await p.fill('#usuario', usuario); await p.fill('#password', password);
  await p.click('#b-login');
}
/** Después de «Preparando este equipo» (la base local se baja antes de entrar), llega a su pantalla */
const llega = (p, pagina) => p.waitForURL(u => u.pathname.endsWith('/' + pagina), { timeout: 30000 }).then(() => true, () => false);
const contesto = p => p.waitForFunction(() => !/Entrando/.test(document.getElementById('b-login').textContent), null, { timeout: 10000 });

(async () => {
  const b = await chromium.launch();

  // ── 1) Base vacía: el inicio de sesión ofrece crear la primera cuenta ──
  sql('DELETE FROM sesiones_usuario; DELETE FROM usuarios; DELETE FROM login_intentos');
  let { ctx, p } = await navegador(b);
  await p.goto(B + 'login.html'); await p.waitForSelector('#cargando', { state: 'hidden', timeout: 10000 });
  ok(await p.isVisible('#f-instalar') && await p.isHidden('#f-login') && /Planta CDU/.test(await p.textContent('h1')), 'base vacía: formulario «Crear la primera cuenta de Administración» de la planta CDU');
  await p.screenshot({ path: D + 'ses_instalar.png' });
  await p.fill('#i-clave', 'equivocada'); await p.fill('#i-nombre', 'Lucía Prueba'); await p.fill('#i-usuario', 'jefa.avba');
  await p.fill('#i-pass', 'contrasena-larga'); await p.fill('#i-pass2', 'otra-cosa');
  await p.click('#b-instalar'); await p.waitForTimeout(400);
  ok(/no coinciden/.test(await p.textContent('#err-instalar')), 'contraseñas distintas: aviso');
  await p.fill('#i-pass2', 'contrasena-larga');
  await p.click('#b-instalar'); await p.waitForFunction(() => /config/.test(document.getElementById('err-instalar').textContent), null, { timeout: 10000 }).catch(() => {});
  ok(/no coincide con la de config/.test(await p.textContent('#err-instalar')), 'clave de instalación equivocada: aviso');
  await p.fill('#i-clave', 'clave-local-prueba');
  await p.click('#b-instalar');
  ok(await llega(p, 'index.html'), 'cuenta creada: entra al inicio (' + p.url().replace(B, '') + ')');
  await p.waitForSelector('#dentro:not([hidden])');
  let g = await guardado(p);
  const sesion = JSON.parse(g.ca_cdu_sesion || '{}');
  ok(sesion.rol === 'ADMIN' && sesion.usuario === 'jefa.avba' && /^[0-9a-f]{64}$/.test(sesion.token) && !('ca_sesion' in g), 'sesión guardada en «ca_cdu_sesion» (no en «ca_sesion», que es de la planta ATC)');
  ok(g.avba_session === SESION_PRINCIPAL, 'la sesión del Sistema de Gestión (avba_session) quedó intacta');
  ok(/LUCIA PRUEBA · Administración AVBA/.test(await p.textContent('#saludo')) && /Planta CDU/.test(await p.textContent('h1')), 'saludo: ' + await p.textContent('#saludo') + ', en la planta CDU');
  await p.waitForSelector('#m-perfiles:not([hidden])', { timeout: 10000 }).catch(() => {});      // (lo dice el servidor al confirmar la sesión)
  let ve = await visibles(p, SOLO_ADMIN);
  ok(ve.length === SOLO_ADMIN.length, 'Administración ve los mosaicos que sólo son suyos: Cuentas, Días omitidos, Diagnóstico, Ver como otro perfil, Servicio médico y Control de asistencia (' + ve.length + ')');
  ve = await visibles(p, DE_OTRAS);
  ok(!ve.length, '…y ninguno de lo que CDU no tiene (la maqueta, los descansos, el control documental, la inteligencia artificial)' + (ve.length ? ': ' + ve.join(', ') : ''));
  ok(await sinScrollLateral(p), 'inicio sin desplazamiento lateral en teléfono');
  await p.screenshot({ path: D + 'ses_inicio_admin.png' });

  // ── 2) Cuentas: dar de alta al administrador de la planta y a un guardia ──
  await p.click('#m-cuentas'); await p.waitForSelector('#lista .cuenta', { timeout: 10000 });
  ok(p.url().endsWith('/cuentas.html') && (await p.$$('#lista .cuenta')).length === 1, 'cuentas: sólo la mía');
  const alta = async (nombre, usuario, rol, pass, turno) => {
    await p.click('#b-nueva'); await p.fill('#c-nombre', nombre); await p.fill('#c-usuario', usuario);
    await p.selectOption('#c-rol', rol); await p.fill('#c-pass', pass);
    if (turno) await p.selectOption('#c-turno', turno);
    await p.click('#b-guardar'); await p.waitForTimeout(1000);
  };
  await alta('Administrador Planta Norte', 'planta.norte', 'PLANTA', 'planta-norte-1');
  ok(await p.isHidden('#campos-guardia'), 'el turno sólo aparece para el perfil «Guardia de caseta»');
  // Guardia sin elegir turno: no se guarda
  await alta('Caseta punto 1', 'punto1', 'ACCESOS', 'caseta-punto-1');
  ok(await p.isVisible('#campos-guardia') && /turno del guardia/.test(await p.textContent('#f-err')), 'guardia sin turno: «' + await p.textContent('#f-err') + '»');
  await p.click('#b-cancelar');
  await alta('Caseta punto 1', 'punto1', 'ACCESOS', 'caseta-punto-1', 'D');
  await alta('Repetida', 'punto1', 'ACCESOS', 'caseta-punto-1', 'D');
  ok(/Ya existe/.test(await p.textContent('#f-err')), 'usuario repetido: «' + await p.textContent('#f-err') + '»');
  await p.click('#b-cancelar');
  const filas = await p.$$eval('#lista .cuenta', l => l.map(x => x.innerText.replace(/\s+/g, ' ')));
  ok(filas.length === 3 && filas.some(t => /CASETA PUNTO 1 punto1 Guardia de caseta Turno de día ·/.test(t)) && filas.some(t => /ADMINISTRADOR PLANTA NORTE planta.norte Administrador de la planta/.test(t)),
     'lista con las 3 cuentas y sus perfiles');
  ok(await sinScrollLateral(p), 'cuentas sin desplazamiento lateral en teléfono');
  await p.screenshot({ path: D + 'ses_cuentas.png', fullPage: true });
  // Editar: contraseña nueva al guardia
  await p.click('#lista .cuenta:has-text("punto1") [data-editar]');
  ok((await p.inputValue('#c-usuario')) === 'punto1' && await p.$eval('#c-usuario', e => e.disabled), 'editar: el usuario no se cambia');
  await p.fill('#c-pass', 'caseta-punto-1b'); await p.click('#b-guardar');
  await p.waitForFunction(() => /actualizada/.test(document.getElementById('toast').textContent), null, { timeout: 10000 }).catch(() => {});
  ok(/actualizada/.test(await p.textContent('#toast')), 'contraseña nueva guardada');
  ok(await p.$$eval('#lista .cuenta:has-text("tú") [data-activo]', l => l.length) === 0, 'mi propia cuenta no tiene «Desactivar»');
  ok(!p.errores.length, 'sin errores de JavaScript (Administración)' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));

  // ── 3) Cerrar sesión ──
  await p.goto(B + 'index.html'); await p.waitForSelector('#dentro:not([hidden])');
  await p.click('#b-salir');
  ok(await llega(p, 'login.html') && !('ca_cdu_sesion' in (await guardado(p))), 'cerrar sesión: vuelve al inicio de sesión y borra «ca_cdu_sesion»');
  ok(sql(`SELECT COUNT(*) FROM sesiones_usuario WHERE token='${sesion.token}'`) === '0', 'y la sesión ya no existe en el servidor');
  ok((await guardado(p)).avba_session === SESION_PRINCIPAL, 'la sesión del Sistema de Gestión sigue intacta');
  await ctx.close();

  // ── 4) Contraseña equivocada varias veces: cuenta regresiva ──
  ({ ctx, p } = await navegador(b));
  await p.goto(B + 'login.html'); await p.waitForSelector('#f-login:not([hidden])');
  await p.fill('#usuario', 'planta.norte');
  for (let i = 0; i < 5; i++) { await p.fill('#password', 'mala' + i); await p.click('#b-login'); await contesto(p); }
  ok(/Demasiados intentos/.test(await p.textContent('#err-login')) && /Espera \d+ s/.test(await p.textContent('#b-login')) && await p.$eval('#b-login', e => e.disabled),
     'tras 5 fallos: «' + await p.textContent('#err-login') + '» y el botón cuenta hacia atrás');
  await p.screenshot({ path: D + 'ses_espera.png' });
  sql("DELETE FROM login_intentos");
  await ctx.close();

  // ── 5) Administrador de la planta: su menú, sin lo de Administración AVBA; en Control de accesos, un solo acceso ──
  ({ ctx, p } = await navegador(b, false));
  await entrar(p, 'planta.norte', 'planta-norte-1');
  ok(await llega(p, 'index.html') && await p.isHidden('#m-cuentas'), 'planta entra al inicio, sin el mosaico «Cuentas»');
  await p.waitForLoadState('networkidle').catch(() => {});                                        // (el servidor ya confirmó la sesión)
  ve = await visibles(p, SOLO_ADMIN.concat(DE_OTRAS));
  ok(!ve.length && (await visibles(p, ['#m-tablero', '#m-accesos', '#m-personal', '#m-carnets'])).length === 4,
     'planta ve Tablero, Control de accesos, Personal y permisos y Carnets de ingreso; nada de lo que es sólo de Administración ni de otras plantas' + (ve.length ? ': ' + ve.join(', ') : ''));
  await p.goto(B + 'cuentas.html'); await p.waitForSelector('#sin-permiso:not([hidden])', { timeout: 8000 }).catch(() => {});
  ok(await p.isVisible('#sin-permiso') && await p.isHidden('#todo'), 'planta en cuentas.html: «Sólo Administración AVBA…»');
  await p.goto(B + 'accesos.html'); await p.waitForSelector('#f-planta', { timeout: 10000 }).catch(() => {});
  ok(!(await p.$('#tarjeta-puntos')) && await p.isHidden('#tarjeta-lugar'), 'un solo acceso: sin tarjeta de puntos de control ni selector de punto');
  ok(await p.isVisible('#f-planta'), 'planta tiene el filtro «En planta»');
  ok((await p.getAttribute('#atras', 'href')) === 'index.html', 'el botón de regresar lleva al inicio');
  await p.screenshot({ path: D + 'ses_planta_accesos.png' });
  ok(!p.errores.length, 'sin errores de JavaScript (planta)' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
  await ctx.close();

  // ── 6) Guardia: entra directo a accesos.html; «Salir» cierra la sesión ──
  ({ ctx, p } = await navegador(b));
  await entrar(p, 'punto1', 'caseta-punto-1'); await contesto(p);
  ok(p.url().endsWith('/login.html') && /incorrectos/.test(await p.textContent('#err-login')), 'con la contraseña vieja ya no entra: «' + await p.textContent('#err-login') + '»');
  await p.fill('#password', 'caseta-punto-1b'); await p.click('#b-login');
  ok(await llega(p, 'accesos.html'), 'el guardia entra directo a registrar (ya con la base local en su equipo)');
  await p.waitForFunction(() => /Turno de/.test(document.getElementById('sub-usuario').textContent), null, { timeout: 8000 }).catch(() => {});
  ok(await p.isHidden('#banda-punto') && /^Acceso · Turno de día · /.test(await p.textContent('#sub-usuario')) && await p.isVisible('.cap.ent') && !(await p.$eval('.cap.ent', e => e.disabled)),
     'el guardia registra de inmediato en el acceso, sin que le asignen nada y en el turno de su cuenta: «' + await p.textContent('#sub-usuario') + '»');
  await p.goto(B + 'index.html');
  ok(await llega(p, 'accesos.html'), 'el guardia en el inicio: lo regresa a accesos.html');
  const tokGuardia = JSON.parse((await guardado(p)).ca_cdu_sesion).token;
  await p.waitForTimeout(1200);                                                                   // (que la caseta termine de abrir y guarde lo suyo)
  await p.click('#atras');
  ok(await llega(p, 'login.html') && sql(`SELECT COUNT(*) FROM sesiones_usuario WHERE token='${tokGuardia}'`) === '0', '«Salir» del guardia cierra la sesión también en el servidor');
  // Lo que queda en el navegador lleva el prefijo de CDU: el dominio es el mismo del Sistema de Gestión y de las otras plantas
  g = await guardado(p);
  const claves = Object.keys(g).filter(k => k !== 'avba_session');
  ok(claves.length > 3 && claves.every(k => k.startsWith('ca_cdu_')), 'todas las claves propias llevan ca_cdu_: ' + claves.join(', '));
  ok(g.avba_session === SESION_PRINCIPAL, '…y la sesión del Sistema de Gestión, intacta');
  const bases = await p.evaluate(() => indexedDB.databases().then(l => l.map(x => x.name)));
  ok(bases.includes('ca_cdu_accesos') && bases.every(x => x.startsWith('ca_cdu_')), 'la cola y las fotos, en sus propias bases del navegador: ' + (bases.join(', ') || '(ninguna)'));
  ok(!p.errores.length, 'sin errores de JavaScript (guardia)' + (p.errores.length ? ': ' + p.errores.join(' | ') : ''));
  await ctx.close();

  // ── 7) Sesión vencida en el inicio: se ofrece entrar ──
  ({ ctx, p } = await navegador(b));
  await p.goto(B + 'index.html?planta=cdu');                                                   // (como llega del menú de las plantas)
  await p.evaluate(() => localStorage.setItem('ca_cdu_sesion', JSON.stringify({ token: 'vencido', rol: 'ADMIN', usuario: 'x', nombre: 'X' })));
  await p.reload(); await p.waitForFunction(() => !localStorage.getItem('ca_cdu_sesion'), null, { timeout: 8000 }).catch(() => {});
  ok(await p.isVisible('#fuera') && await p.isHidden('#dentro') && !('ca_cdu_sesion' in (await guardado(p))), 'sesión vencida: el inicio vuelve a «Iniciar sesión»');
  await p.screenshot({ path: D + 'ses_inicio_fuera.png' });
  await ctx.close();

  await b.close();
  console.log(fallas ? fallas + ' FALLAS' : 'TODO BIEN');
  process.exit(fallas ? 1 : 0);
})().catch(e => { console.error('FALLO', e); process.exit(1); });
