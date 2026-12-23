// ATC: la fecha límite del IMSS está EN PAUSA (cuidado 54). Las pruebas de esa función encienden o apagan su regla SÓLO en la copia del
// laboratorio (la que arma plantas.sh), nunca en el proyecto: así sigue probada para el día que se reactive.
const fs = require('fs');
const F = '/tmp/ca-plantas/controlaccesos/api/accesos-tarjeta.json';
module.exports = si => {
  const n = fs.readFileSync(F, 'utf8').replace(/("limiteImss": )(?:true|false)/, '$1' + (si ? 'true' : 'false'));
  if (JSON.parse(n).ingreso.limiteImss !== !!si) throw new Error('No se pudo cambiar la regla limiteImss del laboratorio');
  fs.writeFileSync(F, n);
};
