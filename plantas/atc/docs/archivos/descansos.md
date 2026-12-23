# `descansos.html`

Programar el día de descanso de cada ID.

**Descansos programados** (ATC; el cliente con la casilla y ADMIN; cuidado 39): «Programar un descanso» —el ID o varios (`#d-ids`), «Día del descanso» (`#d-desde`, desde hoy: `min` con el día del servidor; empieza en mañana), «Hasta (opcional)» (`#d-hasta`) y el motivo (`#d-motivo`)— con la leyenda que ve la caseta (`.regla`), y «Programados» por día (`#lista`, `porDia`: «HOY: no puede entrar», nombre, ID, empresa, motivo, quién y «Quitar» —pregunta antes—), con «Buscar» (desde 6), «Días que ya pasaron» (`#c-pasados`) y «Descansos que se quitaron» (`#c-quitados`). Sin la casilla (o en CDU), `#sin-permiso` con el mensaje del servidor. Se llega desde el menú (`#m-descansos` de `index.html`) y el tablero (`#ir-descansos`), con `descansos` de la sesión (`SESION` y el inicio de sesión).
