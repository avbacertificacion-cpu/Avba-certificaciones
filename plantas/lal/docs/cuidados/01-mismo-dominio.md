# Cuidado 1 · Mismo dominio que el Sistema de Gestión y entre plantas: todo lo del navegador lleva el prefijo de la planta (ca_, ca_cdu_…)

**Mismo dominio que el Sistema de Gestión.** El navegador comparte `localStorage`,
IndexedDB y cookies entre `/` y `/controlaccesos/`. Todas las claves de esta
plataforma llevan el prefijo **`ca_`** (p. ej. `ca_sesion`). Ya renombradas en la fase 1:
`ca_sesion`, `ca_accesos_*`, `ca_tarjeta_reglas` y la base IndexedDB `ca_accesos`
(las `avba_*` son del sistema principal: no tocarlas). El service worker del
sistema principal (alcance `/`) deja pasar lo que va a `/api/` y pide lo demás a la
red. **LAL ya tiene el suyo** (`sw-caseta.js`, cuidado 9), con alcance `/controlaccesos-lal/`: el navegador le da a éste las páginas de esa carpeta y al del
sistema principal, las demás. Sólo contesta por `accesos.html` y sus archivos, y sólo cuando no hay red. Las copias (Cache Storage) también son de todo el
dominio: las suyas empiezan con `ca_lal_caseta-` y sólo abre y borra ésas. Nunca borrar «las que no se reconozcan»: serían las del Sistema de Gestión.
**Las plantas también comparten el dominio** (`/controlaccesos/` y `/controlaccesos-cdu/`): en las demás plantas
`js/planta.js` guarda todo lo `ca_` con el prefijo de la planta (`ca_cdu_sesion`, `ca_cdu_padron`, IndexedDB
`ca_cdu_accesos`) sin tocar el código de cada pantalla; ATC sigue con `ca_` (cuidado 18). Una clave que deban leer
todas las plantas no empieza con `ca_` (`caeq_planta`).
