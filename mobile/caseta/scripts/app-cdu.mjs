#!/usr/bin/env node
/**
 * Arma lo propio de cada app de planta («AVBA CDU» y «AVBA TMZ», sabores «cdu» y «tmz» de android/app/build.gradle) después de `cap sync`.
 *
 * Pedido del usuario: «La aplicación de CDU no tiene nada que ver con la de ATC, solo comparten funcionalidad… una
 * actualización para CDU no tiene por qué afectar a ATC… en CDU estamos manejando códigos QR». Lo mismo para TMZ (Quantum
 * Tamazunchale, 21/12/2026). Las apps tienen el mismo código; lo que cambia de cada una va en android/app/src/<clave> (Android
 * usa lo del sabor encima de lo de main):
 *   · assets/capacitor.config.json: abre gestion.avba.com.mx/controlaccesos-<clave>/accesos.html y agrega «AVBAPlanta/<clave>» al
 *     agente del navegador: así las pantallas (js/planta.js) saben que están en la app de esa planta (sólo esa planta; lee el QR).
 *   · assets/public/index.html y sin-conexion.html: con la dirección y el nombre de esa planta.
 * Sale de lo que `cap sync` acaba de copiar a src/main/assets (la configuración de la de ATC), así nunca se desfasan.
 * Se corre en `npm run sync` (también en la compilación de GitHub). No se sube al repositorio: se arma cada vez.
 * (El archivo conserva su nombre de cuando sólo existía la de CDU: lo nombran la compilación y la documentación.)
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
const MAIN = join(APP, 'android', 'app', 'src', 'main', 'assets');
const INICIO_ATC = '/controlaccesos/accesos.html';
// Las apps de planta: su clave (el sabor y la carpeta controlaccesos-<clave>) y su nombre en la tableta
const PLANTAS = [
  { clave: 'cdu', nombre: 'AVBA CDU' },
  { clave: 'tmz', nombre: 'AVBA TMZ' }
];

const origen = join(MAIN, 'capacitor.config.json');
if (!existsSync(origen)) { console.error('Falta ' + origen + ': corre primero `cap sync android`.'); process.exit(1); }
const config = JSON.parse(readFileSync(origen, 'utf8'));
const nombreAtc = config.appName || 'AVBA Control de Accesos';

for (const p of PLANTAS) {
  const DEST = join(APP, 'android', 'app', 'src', p.clave, 'assets');
  const inicio = '/controlaccesos-' + p.clave + '/accesos.html';
  const agente = 'AVBAPlanta/' + p.clave;
  const c = JSON.parse(JSON.stringify(config));
  c.appId = 'mx.com.avba.controlaccesos.' + p.clave;
  c.appName = p.nombre;
  c.server = Object.assign({}, c.server, { appStartPath: inicio });
  c.appendUserAgent = agente;
  c.android = Object.assign({}, c.android, { appendUserAgent: agente });
  mkdirSync(join(DEST, 'public'), { recursive: true });
  writeFileSync(join(DEST, 'capacitor.config.json'), JSON.stringify(c, null, 2) + '\n');

  // Las páginas locales (sin conexión y el respaldo) con la dirección y el nombre de la planta
  for (const f of ['index.html', 'sin-conexion.html']) {
    const ruta = join(MAIN, 'public', f);
    if (!existsSync(ruta)) continue;
    const t = readFileSync(ruta, 'utf8').split(INICIO_ATC).join(inicio).split(nombreAtc).join(p.nombre);
    if (t.indexOf(inicio) < 0) { console.error(p.clave + ' · ' + f + ': no encontré la dirección de inicio que cambiar.'); process.exit(1); }
    writeFileSync(join(DEST, 'public', f), t);
  }
  console.log('App de ' + p.clave.toUpperCase() + ' lista · ' + p.nombre + ' abre ' + (c.server.url || '') + inicio + ' · agente ' + agente);
}
