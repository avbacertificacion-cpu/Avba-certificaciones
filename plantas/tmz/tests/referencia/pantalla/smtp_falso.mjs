// Un servidor de correo (SMTP) de PRUEBA, sin cifrar, para las pruebas del envío por correo (api/Correo.php, cuidado 43): recibe lo
// que manda PHPMailer y lo guarda en memoria. Nunca manda nada a ningún lado.
//   const s = await smtpFalso({ puerto: 2525 });   s.mensajes → [{ de, para: [..], auth: {usuario, clave}, crudo, ...leer(crudo) }]
//   s.fallarAuth = true  → responde 535 a AUTH (contraseña mala);  await s.cerrar()
// leer(crudo) arma lo que se necesita revisar: { asunto, de, para, html, texto, adjuntos: [{ nombre, tipo, datos: Buffer }] }.
import net from 'node:net';

export async function smtpFalso({ puerto = 2525 } = {}) {
  const s = { mensajes: [], fallarAuth: false, conexiones: 0 };
  const servidor = net.createServer(sock => {
    s.conexiones++;
    let buf = '', datos = null, actual = { para: [], auth: null }, esperaLogin = 0, usuarioLogin = '';
    const decir = t => sock.write(t + '\r\n');
    decir('220 localhost ESMTP de prueba');
    sock.on('data', chunk => {
      buf += chunk.toString('binary');
      let i;
      while ((i = buf.indexOf('\r\n')) >= 0) {
        const linea = buf.slice(0, i); buf = buf.slice(i + 2);
        if (datos !== null) {
          if (linea === '.') {
            const crudo = Buffer.from(datos.join('\r\n'), 'binary').toString('utf8');
            s.mensajes.push(Object.assign({ de: actual.de, para: actual.para.slice(), auth: actual.auth, crudo }, leer(crudo)));
            datos = null; actual = { para: [], auth: actual.auth };
            decir('250 2.0.0 Ok: guardado');
          } else datos.push(linea.startsWith('..') ? linea.slice(1) : linea);
          continue;
        }
        if (esperaLogin === 1) { usuarioLogin = Buffer.from(linea, 'base64').toString('utf8'); esperaLogin = 2; decir('334 UGFzc3dvcmQ6'); continue; }
        if (esperaLogin === 2) {
          esperaLogin = 0;
          const clave = Buffer.from(linea, 'base64').toString('utf8');
          if (s.fallarAuth) { decir('535 5.7.8 Authentication credentials invalid'); continue; }
          actual.auth = { usuario: usuarioLogin, clave }; decir('235 2.7.0 Authentication successful'); continue;
        }
        const cmd = linea.slice(0, 4).toUpperCase();
        if (cmd === 'EHLO') { sock.write('250-localhost\r\n250-AUTH PLAIN LOGIN\r\n250-8BITMIME\r\n250 SIZE 52428800\r\n'); }
        else if (cmd === 'HELO') decir('250 localhost');
        else if (cmd === 'AUTH') {
          const [, metodo, resto] = linea.split(' ');
          if ((metodo || '').toUpperCase() === 'PLAIN') {
            if (s.fallarAuth) { decir('535 5.7.8 Authentication credentials invalid'); continue; }
            const p = Buffer.from(resto || '', 'base64').toString('utf8').split('\0');
            actual.auth = { usuario: p[1] || '', clave: p[2] || '' }; decir('235 2.7.0 Authentication successful');
          } else if ((metodo || '').toUpperCase() === 'LOGIN') { esperaLogin = 1; decir('334 VXNlcm5hbWU6'); }
          else decir('504 5.5.4 Unrecognized authentication type');
        }
        else if (cmd === 'MAIL') { actual.de = (linea.match(/<([^>]*)>/) || [])[1] || ''; decir('250 2.1.0 Ok'); }
        else if (cmd === 'RCPT') { actual.para.push((linea.match(/<([^>]*)>/) || [])[1] || ''); decir('250 2.1.5 Ok'); }
        else if (cmd === 'DATA') { datos = []; decir('354 End data with <CR><LF>.<CR><LF>'); }
        else if (cmd === 'RSET') { actual = { para: [], auth: actual.auth }; decir('250 2.0.0 Ok'); }
        else if (cmd === 'NOOP') decir('250 2.0.0 Ok');
        else if (cmd === 'QUIT') { decir('221 2.0.0 Bye'); sock.end(); }
        else decir('502 5.5.2 Error: command not recognized');
      }
    });
    sock.on('error', () => {});
  });
  await new Promise((ok, mal) => { servidor.once('error', mal); servidor.listen(puerto, '127.0.0.1', ok); });
  s.cerrar = () => new Promise(ok => servidor.close(() => ok()));
  s.vaciar = () => { s.mensajes.length = 0; };
  return s;
}

/* ── Leer un correo (MIME) lo suficiente para revisarlo ── */
function encabezados(texto) {
  const h = {};
  texto.replace(/\r\n[ \t]+/g, ' ').split('\r\n').forEach(l => {
    const i = l.indexOf(':'); if (i <= 0) return;
    const k = l.slice(0, i).trim().toLowerCase();
    h[k] = (h[k] ? h[k] + ', ' : '') + l.slice(i + 1).trim();
  });
  return h;
}
export function palabras(v) {   // RFC 2047: =?UTF-8?B?…?= y =?UTF-8?Q?…?=
  return String(v || '').replace(/\?=\s+=\?/g, '?==?').replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (_, cs, enc, t) => enc.toUpperCase() === 'B'
    ? Buffer.from(t, 'base64').toString('utf8')
    : Buffer.from(t.replace(/_/g, ' ').replace(/=([0-9A-Fa-f]{2})/g, (m, x) => String.fromCharCode(parseInt(x, 16))), 'binary').toString('utf8'));
}
function parametro(v, nombre) {
  const m = String(v || '').match(new RegExp(nombre + '\\*?="?([^";]+)"?', 'i'));
  return m ? palabras(m[1]) : '';
}
function decodificar(cuerpo, cte) {
  cte = String(cte || '').toLowerCase();
  if (cte === 'base64') return Buffer.from(cuerpo.replace(/\s+/g, ''), 'base64');
  if (cte === 'quoted-printable') return Buffer.from(cuerpo.replace(/=\r\n/g, '').replace(/=([0-9A-Fa-f]{2})/g, (m, x) => String.fromCharCode(parseInt(x, 16))), 'binary');
  return Buffer.from(cuerpo, 'utf8');
}
function partes(texto, out) {
  const i = texto.indexOf('\r\n\r\n');
  const h = encabezados(i >= 0 ? texto.slice(0, i) : texto), cuerpo = i >= 0 ? texto.slice(i + 4) : '';
  const tipo = String(h['content-type'] || 'text/plain').toLowerCase();
  const limite = parametro(h['content-type'], 'boundary');
  if (/^multipart\//.test(tipo) && limite) {
    cuerpo.split('--' + limite).slice(1).forEach(p => { if (!/^--/.test(p)) partes(p.replace(/^\r\n/, ''), out); });
    return out;
  }
  const datos = decodificar(cuerpo, h['content-transfer-encoding']);
  const nombre = parametro(h['content-disposition'], 'filename') || parametro(h['content-type'], 'name');
  if (nombre) out.adjuntos.push({ nombre, tipo: tipo.split(';')[0], datos });
  else if (/^text\/html/.test(tipo)) out.html += datos.toString('utf8');
  else if (/^text\/plain/.test(tipo)) out.texto += datos.toString('utf8');
  return out;
}
export function leer(crudo) {
  const i = crudo.indexOf('\r\n\r\n');
  const h = encabezados(crudo.slice(0, i));
  const out = partes(crudo, { html: '', texto: '', adjuntos: [] });
  return Object.assign(out, { asunto: palabras(h.subject), deEncabezado: palabras(h.from), paraEncabezado: palabras(h.to), encabezados: h });
}
