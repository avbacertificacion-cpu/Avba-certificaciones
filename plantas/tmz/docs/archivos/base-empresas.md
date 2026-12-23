# `base-empresas.html`

«Personal por empresa» (Administración AVBA y el administrador de la planta; cuidado 54). Se llega desde el menú (`#m-base-empresas`, con `base_empresas` de
la sesión).

Arriba, las cifras, que también filtran (`[data-filtro]`: todos, sin revisar, aptas, no aptas), y cómo va la hoja (`#h-chip`, `#h-texto`, `#h-mal`,
`#h-avisos`). Después, «+ Agregar empresa» y buscar. Cada empresa (`.emp`): su correo, «+ Agregar persona», «Enviar sus QR» y su gente (`.per`) con «Apta» /
«No apta» de un toque (`[data-apto]`; el NO pregunta el motivo, `#v-no`); tocar el nombre abre su ventana (`#v-persona`).

«Conectar la hoja» (`#v-conectar`, sólo Administración) da el script que vive en la hoja (`scriptHoja`, `CODIGO_HOJA`) con los pasos, y se cierra sola cuando
la hoja contesta. Las pruebas corren ese mismo código (`hoja_falsa.mjs` lo saca de esta página).
