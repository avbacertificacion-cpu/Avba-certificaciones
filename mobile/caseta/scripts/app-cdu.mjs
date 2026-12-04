#!/usr/bin/env node
/**
 * Arma lo propio de la app de CDU («AVBA CDU», sabor «cdu» de android/app/build.gradle) después de `cap sync`.
 *
 * Pedido del usuario: «La aplicación de CDU no tiene nada que ver con la de ATC, solo comparten funcionalidad… una
 * actualización para CDU no tiene por qué afectar a ATC… en CDU estamos manejando códigos QR». Las dos apps tienen el
 * mismo código; lo que cambia de la de CDU va en android/app/src/cdu (Android usa lo del sabor encima de lo de main):
 *   · assets/capacitor.config.json: abre gestion.avba.com.mx/controlaccesos-cdu/accesos.html y agrega «AVBAPlanta/cdu» al
 *     agente del navegador: así las pantallas (js/planta.js) saben que están en la app de CDU (sólo CDU; lee el QR).
 *   · assets/public/index.html y sin-conexion.html: con la dirección y el nombre de CDU.
 * Sale de lo que `cap sync` acaba de copiar a src/main/assets (la configuración de la de ATC), así nunca se desfasan.
 * Se corre en `npm run sync` (también en la compilación de GitHub). No se sube al repositorio: se arma cada vez.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = join(dirname(fileURLToPath(import.meta.url)), '..');
const MAIN = join(APP, 'android', 'app', 'src', 'main', 'assets');
const CDU = join(APP, 'android', 'app', 'src', 'cdu', 'assets');
const NOMBRE_CDU = 'AVBA CDU';
const INICIO_ATC = '/controlaccesos/accesos.html';
const INICIO_CDU = '/controlaccesos-cdu/accesos.html';
const AGENTE = 'AVBAPlanta/cdu';

const origen = join(MAIN, 'capacitor.config.json');
if (!existsSync(origen)) { console.error('Falta ' + origen + ': corre primero `cap sync android`.'); process.exit(1); }
const config = JSON.parse(readFileSync(origen, 'utf8'));
const nombreAtc = config.appName || 'AVBA Control de Accesos';
const cdu = JSON.parse(JSON.stringify(config));
cdu.appId = 'mx.com.avba.controlaccesos.cdu';
cdu.appName = NOMBRE_CDU;
cdu.server = Object.assign({}, cdu.server, { appStartPath: INICIO_CDU });
cdu.appendUserAgent = AGENTE;
cdu.android = Object.assign({}, cdu.android, { appendUserAgent: AGENTE });
mkdirSync(join(CDU, 'public'), { recursive: true });
writeFileSync(join(CDU, 'capacitor.config.json'), JSON.stringify(cdu, null, 2) + '\n');

// Las páginas locales (sin conexión y el respaldo) con la dirección y el nombre de CDU
for (const f of ['index.html', 'sin-conexion.html']) {
  const p = join(MAIN, 'public', f);
  if (!existsSync(p)) continue;
  const t = readFileSync(p, 'utf8').split(INICIO_ATC).join(INICIO_CDU).split(nombreAtc).join(NOMBRE_CDU);
  if (t.indexOf(INICIO_CDU) < 0) { console.error(f + ': no encontré la dirección de inicio que cambiar.'); process.exit(1); }
  writeFileSync(join(CDU, 'public', f), t);
}
console.log('App de CDU lista · ' + NOMBRE_CDU + ' abre ' + (cdu.server.url || '') + INICIO_CDU + ' · agente ' + AGENTE);
