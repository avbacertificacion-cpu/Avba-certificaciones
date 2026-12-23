# `reportes-medico.html`

Los reportes del servicio médico que ve la planta.

**Reportes del servicio médico** (ADMIN y PLANTA; cuidado 44): el periodo (`#f-desde`, `#f-hasta`, «Hoy y ayer», «Últimos 7 días», «Últimos 30 días»; se recuerda en `ca_rep_medico_filtro`) y el turno (`#f-turno`); las cifras (`#r-reportes`, `#r-ta`, `#r-hojas`, `#r-sin`); cada reporte por día (`article.rep[data-rep]`): su turno con sus horas, cuántas TA en grande, quién y cuándo lo mandó, «En el sistema hay N tomas registradas en ese turno» (`tomas_sistema`), la nota y sus hojas (`.hoja`: la foto se ve en grande aquí mismo —`#visor`, con ‹ › entre las fotos del reporte, «Abrir aparte» y Esc— y el PDF se abre aparte), «⏳ Faltan N de M hojas» si todavía se están enviando y, a ADMIN, «Quitar»; «Turnos sin reporte: N» (`#d-sin`, con las tomas del sistema de cada uno). Se pone al día cada minuto. El servicio médico que la abre va a `medico.html`; los demás perfiles, `#sin-permiso`.
