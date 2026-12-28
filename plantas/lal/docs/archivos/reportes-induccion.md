# `reportes-induccion.html`

Los reportes de inducción que ve la planta.

**Reportes de inducción** (ADMIN y PLANTA; cuidado 49; la misma página de `reportes-medico.html`, por día y sin turnos): el periodo (`#f-desde`, `#f-hasta`, «Hoy y ayer», «Últimos 7 días», «Últimos 30 días»; `ca_rep_induccion_filtro`), las cifras (`#r-reportes`, `#r-personas`, `#r-dias`, `#r-hojas`), cada día con su suma (`.dia-tit`) y, si la base trae inducciones, «En la base de ingreso: N personas con su inducción de ese día» (`.base-dia`, con `base_dia`), y cada reporte (cuántas personas en grande, quién y cuándo, la nota, sus listas —la foto en grande aquí mismo, `#visor` con ‹ ›; el PDF aparte— y, a ADMIN, «Quitar»). Se pone al día cada minuto. Se llega desde el menú (`#m-rep-induccion` de `index.html`).
