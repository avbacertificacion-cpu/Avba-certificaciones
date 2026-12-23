#!/usr/bin/env node
/* La huella de lo que se publica de una planta (la que queda en su publicado.json): node herramientas/huella.mjs cdu [versión] */
import { huella, plantas } from './plantas.mjs';
const [p, v] = process.argv.slice(2);
if (!plantas().includes(p)) { console.error('Uso: node herramientas/huella.mjs <' + plantas().join('|') + '> [versión del repositorio]'); process.exit(1); }
console.log(huella(p, v || 'HEAD'));
