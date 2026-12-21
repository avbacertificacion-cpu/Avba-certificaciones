// LAS INVITACIONES DEL CONTROL DOCUMENTAL en pantalla (documental.html → «Invitaciones», invitacion.html; api/Documental.php; cuidado 51).
// Pedido del usuario (21/12/2026): «en el perfil del gestor de planta se pueda hacer que ellos ingresen un correo y se envía la invitación para
// subir la documentación tanto de su empresa como de su personal». Contra las TRES plantas (PLANTAS_TMZ=1 bash tests/referencia/plantas.sh) y
// un servidor de correo de PRUEBA (smtp_falso.mjs). El administrador de la planta (en un teléfono de 390 px): su menú, la pestaña
// «Invitaciones» (sólo ésa), mandar una, el enlace para copiar y la lista. La empresa abre el enlace del correo en su teléfono (sin cuenta):
// quién la invita y lo que se pide, registra su empresa y su usuario y entra directo a su portal. La lista dice que ya se registró, con
// cómo va su empresa. Cancelar, reenviar, la misma dos veces, el enlace cancelado, sin clave y el ya usado. Administración (en una
// computadora): la pestaña con las demás y «Ver empresa». Nada se sale de lado a 390 px. Empresas, RFC y correos inventados.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const B = 'http://localhost:8796/';
const CDU = B + 'controlaccesos-cdu/', TMZ = B + 'controlaccesos-tmz/';
const PUERTO_SMTP = 2529, DE = 'certificaciones@avba.com.mx';
const CONFIG_GESTION = '/tmp/ca-plantas/config/config.php';
let fallas = 0;
const ok = (c, m) => { if (!c) fallas++; console.log((c ? 'OK   ' : 'FALLA') + ' ' + m); };
const root = q => execSync(`mysql -uroot -e "${q}"`);
const sql = (q, base = 'ca_prueba_tmz') => execSync(`mariadb --default-character-set=utf8mb4 -N -B -uprueba -pprueba -h127.0.0.1 ${base} -e "${q}"`).toString().trim();
const texto = async (p, sel) => ((await p.textContent(sel)) || '').replace(/\s+/g, ' ').trim();
const ADMIN = { token: 'tok-admin', rol: 'ADMIN', usuario: 'admin', nombre: 'ADMINISTRACION' };
const PLANTA = { token: 'tok-planta', rol: 'PLANTA', usuario: 'planta', nombre: 'ADMINISTRADOR DE PLANTA' };
const esperar = ms => new Promise(r => setTimeout(r, ms));

async function pagina(b, raiz, s, ancho = 390) {
  const ctx = await b.newContext({ viewport: { width: ancho, height: ancho > 600 ? 900 : 844 }, timezoneId: 'America/Mexico_City' });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: B.replace(/\/$/, '') });
  const clave = raiz === TMZ ? 'ca_tmz_sesion' : raiz === CDU ? 'ca_cdu_sesion' : 'ca_sesion';
  if (s) await ctx.addInitScript(([k, s]) => { if (!sessionStorage.getItem('ya')) { localStorage.setItem(k, JSON.stringify(s)); sessionStorage.setItem('ya', '1'); } }, [clave, s]);
  const p = await ctx.newPage();
  p.on('pageerror', e => { fallas++; console.log('  [error de la página] ' + e.message); });
  p.on('dialog', d => d.accept());
  return p;
}
async function toast(p, re) {
  await p.waitForFunction(r => { const t = document.getElementById('toast'); return t && !t.hidden && new RegExp(r).test(t.textContent); }, re.source, { timeout: 15000 });
  return texto(p, '#toast');
}
const CAP = process.env.CA_CAPTURAS;
const foto = async (p, n) => { if (CAP) await p.screenshot({ path: CAP + '/' + n + '.png', fullPage: true }); };
const deLado = p => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

(async () => {
  const { smtpFalso } = await import('./smtp_falso.mjs');
  const smtp = await smtpFalso({ puerto: PUERTO_SMTP });
  const enlaceA = async correo => {
    for (let i = 0; i < 40; i++) {
      const m = smtp.mensajes.filter(x => x.para.includes(correo)).pop();
      const u = m && (/(http:\/\/\S+invitacion\.html#k=[A-Za-z0-9_-]+)/.exec(m.texto || '') || [])[1];
      if (u) return u;
      await esperar(100);
    }
    return '';
  };
  const b = await chromium.launch();
  try {
    // El correo de salida: el del «Sistema de Gestión» de prueba
    root(`DROP DATABASE IF EXISTS ca_prueba_gestion; CREATE DATABASE ca_prueba_gestion CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
          GRANT ALL ON ca_prueba_gestion.* TO 'prueba'@'127.0.0.1'; FLUSH PRIVILEGES;`);
    sql(`CREATE TABLE avba_smtp_config (id INT PRIMARY KEY, host VARCHAR(190), port INT, encryption VARCHAR(10), username VARCHAR(190), password VARCHAR(190),
           from_email VARCHAR(190), from_name VARCHAR(190), firma_nombre VARCHAR(190), firma_web VARCHAR(190), firma_html TEXT);
         INSERT INTO avba_smtp_config VALUES (1, '127.0.0.1', ${PUERTO_SMTP}, 'ninguna', '${DE}', 'clave-smtp-inv-pant', '${DE}', 'AVBA', 'AVBA Inspections de prueba', '', '')`, 'ca_prueba_gestion');
    fs.mkdirSync(path.dirname(CONFIG_GESTION), { recursive: true });
    fs.writeFileSync(CONFIG_GESTION, `<?php\ndefine('DB_HOST', '127.0.0.1');\ndefine('DB_NAME', 'ca_prueba_gestion');\ndefine('DB_USER', 'prueba');\ndefine('DB_PASS', 'prueba');\n`);
    // La lista de documentos (Administración)
    await fetch(TMZ + 'api/index.php', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok-admin' },
                                         body: JSON.stringify({ action: 'DOC_TIPOS_TIPICOS', payload: {} }) });

    // ── 1) El administrador de la planta, en su teléfono ──
    let c = await pagina(b, CDU, PLANTA);
    await c.goto(CDU + 'index.html');
    await c.waitForTimeout(900);
    ok(await c.isHidden('#m-documental'), 'en CDU el menú del administrador de la planta no tiene las invitaciones');
    const p = await pagina(b, TMZ, PLANTA);
    await p.goto(TMZ + 'index.html');
    await p.waitForSelector('#m-documental:not([hidden])');
    ok(/Invitar a los contratistas/.test(await texto(p, '#m-documental')), 'en TMZ su menú tiene «Invitar a los contratistas»');
    await Promise.all([p.waitForURL(/documental\.html/), p.click('#m-documental')]);
    await p.waitForSelector('#p-inv:not([hidden])');
    ok(await p.isVisible('#t-inv') && await p.isHidden('#t-cola') && await p.isHidden('#t-emp') && await p.isHidden('#t-tipos'), 'sólo ve la pestaña «Invitaciones»');
    ok(await p.isVisible('#b-menu'), 'con su flecha al menú');
    await p.waitForFunction(() => /Todavía no se ha mandado/.test(document.getElementById('inv-tot').textContent));
    ok(true, 'sin invitaciones todavía');
    await foto(p, 'inv-01-planta');
    ok(await deLado(p) <= 0, '390 px: nada se sale de lado');

    await p.fill('#i-correo', 'correo mal');
    await p.click('#i-ok');
    ok(/correo válido/.test(await texto(p, '#i-err')), 'un correo mal escrito se avisa en la pantalla');
    await p.fill('#i-correo', 'contacto@montajes-demo.com');
    await p.fill('#i-empresa', 'Montajes Industriales Demo');
    await p.fill('#i-nota', 'Necesitamos sus documentos antes del lunes.');
    await p.click('#i-ok');
    ok(/Se mandó la invitación a contacto@montajes-demo\.com/.test(await toast(p, /invitación/)), 'mandar la invitación: el aviso');
    await p.waitForSelector('#inv-listo:not([hidden])');
    const urlPantalla = await texto(p, '#inv-url');
    ok(/controlaccesos-tmz\/invitacion\.html#k=[A-Za-z0-9_-]{32}$/.test(urlPantalla), 'el enlace a la vista, para copiarlo');
    await p.click('#inv-copiar');
    ok(/Se copió el enlace/.test(await toast(p, /copió|copiar/)), '«Copiar el enlace»');
    ok((await p.evaluate(() => navigator.clipboard.readText())) === urlPantalla, 'el portapapeles tiene el enlace');
    await p.waitForFunction(() => document.querySelectorAll('#inv-lista [data-inv]').length === 1);
    let fila = await texto(p, '#inv-lista [data-inv]');
    ok(/contacto@montajes-demo\.com/.test(fila) && /Pendiente/.test(fila) && /Todavía no abre el enlace/.test(fila) && /Vale hasta el/.test(fila), 'la lista: «' + fila.slice(0, 140) + '…»');
    ok(await p.isVisible('#inv-lista [data-inv-re]') && await p.isVisible('#inv-lista [data-inv-x]'), 'con «Reenviar» y «Cancelar»');
    ok(await texto(p, '#n-inv') === '1', 'la pestaña dice 1 pendiente');
    await foto(p, 'inv-02-mandada');
    ok(await deLado(p) <= 0, '390 px: con la invitación y el enlace, nada se sale de lado');
    await p.click('#inv-listo-x');
    ok(await p.isHidden('#inv-listo'), '«Listo» esconde el enlace');
    const url = await enlaceA('contacto@montajes-demo.com');
    ok(url === urlPantalla, 'el enlace del correo es el mismo de la pantalla');

    // ── 2) La empresa abre el enlace del correo, en su teléfono (sin cuenta) ──
    const e = await pagina(b, TMZ, null);
    await e.goto(url);
    await e.waitForSelector('#f:not([hidden])');
    const quien = await texto(e, '#quien');
    ok(/ADMINISTRADOR DE PLANTA/.test(quien) && /Montajes Industriales Demo/.test(quien) && /TMZ/.test(quien), 'quién la invita y de qué planta: «' + quien.slice(0, 120) + '…»');
    ok(/Necesitamos sus documentos/.test(await texto(e, '#nota')) && /16 documentos/.test(await texto(e, '#que-n')) && /TMZ-0001/.test(await texto(e, '#paso-carnet')),
       'el mensaje de quien invita, lo que se pide (16 documentos) y el carnet de cada persona');
    ok(await e.inputValue('#nombre') === 'Montajes Industriales Demo' && await e.inputValue('#correo') === 'contacto@montajes-demo.com' && await e.inputValue('#usuario') === 'contacto',
       'el nombre de la empresa, el correo (fijo) y el usuario sugerido ya vienen');
    await foto(e, 'inv-03-empresa');
    ok(await deLado(e) <= 0, '390 px: la página de la invitación no se sale de lado');
    await e.fill('#nombre', 'Montajes Industriales del Golfo');
    await e.fill('#rfc', 'mig 120315ab1');
    ok(/RFC de una empresa/.test(await texto(e, '#rfc-tx')) && await e.inputValue('#rfc') === 'MIG120315AB1', 'el RFC se revisa al escribirlo');
    await e.fill('#contacto', 'Laura');
    await e.fill('#pass', 'clave-segura-1'); await e.fill('#pass2', 'clave-segura-1');
    await e.click('#b-ok');
    ok(/nombre completo/.test(await texto(e, '#err')), 'sin el nombre completo, se avisa');
    await e.fill('#contacto', 'Laura Elena Castañeda Ruiz');
    await e.fill('#usuario', 'montajes.golfo');
    await e.fill('#pass2', 'otra-clave-9');
    await e.click('#b-ok');
    ok(/no coinciden/.test(await texto(e, '#err')), 'las contraseñas que no coinciden, se avisa');
    await e.fill('#pass2', 'clave-segura-1');
    await e.check('#ver-pass');
    ok(await e.getAttribute('#pass', 'type') === 'text', '«Ver la contraseña»');
    await Promise.all([e.waitForURL(/proveedor\.html/, { timeout: 15000 }), e.click('#b-ok')]);
    await e.waitForFunction(() => /Montajes Industriales del Golfo/.test(document.getElementById('emp-nombre').textContent), null, { timeout: 15000 });
    ok(true, 'al registrarse entra directo a su portal, con su empresa');
    await foto(e, 'inv-04-portal');
    ok(sql(`SELECT COUNT(*) FROM doc_cuentas c JOIN usuarios u ON u.id = c.usuario_id WHERE u.usuario = 'montajes.golfo' AND u.rol = 'PROVEEDOR'`) === '1', 'su cuenta del portal, ligada a su empresa');
    // El mismo enlace otra vez
    const e2 = await pagina(b, TMZ, null);
    await e2.goto(url);
    await e2.waitForSelector('#no-sirve:not([hidden])');
    ok(/ya está registrada/.test(await texto(e2, '#no-sirve-tit')) && /montajes\.golfo/.test(await texto(e2, '#no-sirve-tx')) && await e2.isVisible('#no-sirve-entrar'),
       'el enlace ya usado: dice que ya se registró, con su usuario, y «Entrar al portal»');
    // Sin la clave
    await e2.goto(TMZ + 'invitacion.html');
    await e2.waitForSelector('#no-sirve:not([hidden])');
    ok(/Abre el enlace del correo/.test(await texto(e2, '#no-sirve-tit')), 'sin la clave: «Abre el enlace del correo»');
    await e2.goto(TMZ + 'invitacion.html#k=' + 'Z'.repeat(32));
    await e2.waitForSelector('#no-sirve:not([hidden])');
    ok(/no sirve/.test(await texto(e2, '#no-sirve-tit')), 'una clave inventada: «Este enlace no sirve»');

    // ── 3) La lista dice que ya se registró ──
    await p.reload();
    await p.waitForFunction(() => /ya se registró/i.test(document.getElementById('inv-lista').textContent));
    fila = await texto(p, '#inv-lista [data-inv]');
    ok(/Ya se registró/.test(fila) && /montajes\.golfo/.test(fila) && /Montajes Industriales del Golfo/.test(fila) && /documentos de la empresa 0\/8/.test(fila) && /todavía sin personal registrado/.test(fila),
       'la lista: ya se registró, su usuario y cómo va su empresa');
    ok(await p.isHidden('#inv-lista [data-inv-emp]'), 'el administrador de la planta no tiene «Ver empresa» (eso es de Administración)');

    // ── 4) Cancelar y reenviar ──
    await p.fill('#i-correo', 'seguridad@andamios-demo.com');
    await p.click('#i-ok');
    await toast(p, /Se mandó/);
    const urlCanc = await enlaceA('seguridad@andamios-demo.com');
    await p.waitForFunction(() => document.querySelectorAll('#inv-lista [data-inv]').length === 2);
    await p.click('#inv-lista [data-inv-x]');
    ok(/Se canceló la invitación a seguridad@andamios-demo\.com/.test(await toast(p, /canceló/)), 'cancelar (pregunta antes)');
    await p.waitForFunction(() => /Cancelada/.test(document.getElementById('inv-lista').textContent));
    ok(true, 'la lista la dice cancelada');
    await e2.goto(urlCanc);
    await e2.waitForSelector('#no-sirve:not([hidden])');
    ok(/se canceló/.test(await texto(e2, '#no-sirve-tit')), 'el enlace cancelado lo dice');
    await p.fill('#i-correo', 'rh@soldaduras-demo.com');
    await p.click('#i-ok');
    await toast(p, /Se mandó/);
    const urlViejo = await enlaceA('rh@soldaduras-demo.com');
    // La misma otra vez: ofrece reenviarla (la página acepta la pregunta)
    await p.fill('#i-correo', 'rh@soldaduras-demo.com');
    await p.click('#i-ok');
    ok(/Se volvió a mandar la invitación a rh@soldaduras-demo\.com/.test(await toast(p, /volvió a mandar/)), 'la misma otra vez: ofrece «Reenviar» y la reenvía');
    ok(/reenviada/.test(await texto(p, '#inv-listo-tit')), 'con su enlace nuevo a la vista');
    await e2.goto(urlViejo);
    await e2.waitForSelector('#no-sirve:not([hidden])');
    ok(/no sirve/.test(await texto(e2, '#no-sirve-tit')), 'el enlace anterior ya no sirve');
    await p.fill('#inv-q', 'soldaduras');
    ok((await p.$$('#inv-lista [data-inv]')).length === 1, 'buscar en la lista');
    await p.fill('#inv-q', '');
    ok(await deLado(p) <= 0, '390 px: con la lista llena, nada se sale de lado');
    await foto(p, 'inv-05-lista');

    // ── 5) Administración, en una computadora ──
    const a = await pagina(b, TMZ, ADMIN, 1200);
    await a.goto(TMZ + 'documental.html');
    await a.waitForSelector('#t-cola[aria-selected=true]');
    ok(await a.isVisible('#t-cola') && await a.isVisible('#t-emp') && await a.isVisible('#t-tipos') && await a.isVisible('#t-inv'), 'Administración ve las cuatro pestañas');
    await a.waitForFunction(() => document.getElementById('n-inv').textContent === '1');
    ok(true, 'la pestaña «Invitaciones» dice cuántas están pendientes');
    await a.click('#t-inv');
    await a.waitForSelector('#inv-lista [data-inv-emp]');
    await a.click('#inv-lista [data-inv-emp]');
    await a.waitForSelector('#ficha:not([hidden])');
    ok(/Montajes Industriales del Golfo/.test(await texto(a, '#f-nombre')) && /montajes\.golfo/.test(await texto(a, '#f-cuentas')) && /contacto@montajes-demo\.com/.test(await texto(a, '#f-datos')),
       '«Ver empresa» abre su ficha: su cuenta y el correo de los avisos');
    await foto(a, 'inv-06-admin');
  } finally {
    await b.close();
    await smtp.cerrar();
  }
  console.log(fallas ? `\n${fallas} FALLAS` : '\nTodo bien');
  process.exit(fallas ? 1 : 0);
})();
