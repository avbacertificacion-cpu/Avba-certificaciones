# `base-empresas.html`

«Personal por empresa» (Administración AVBA y el administrador de la planta; cuidado 54). Se llega desde el menú (`#m-base-empresas`, con `base_empresas` de
la sesión).

Arriba, las cifras, que también filtran (`[data-filtro]`: todos, sin revisar, aptas, no aptas) y lo que falta corregir (`.pend`: `CO`, datos por confirmar; `SC`, empresas sin correo; `DO`, quien ya sube sus documentos y aquí tiene otro QR; desaparecen al terminar), y cómo va la hoja (`#h-chip`, `#h-texto`, `#h-mal`,
`#h-avisos`). Después, «+ Agregar empresa» y buscar. Cada empresa (`.emp`): su correo, «+ Agregar persona», «Enviar sus QR» y su gente (`.per`) con «Apta» /
«No apta» de un toque (`[data-apto]`; el NO pregunta el motivo, `#v-no`); tocar el nombre abre su ventana (`#v-persona`). Lo que está por confirmar (`.conf`): `[data-corregir]`, el nombre que propone el servidor, y `[data-bien]`.

«Conectar la hoja» (`#v-conectar`, sólo Administración) da el script que vive en la hoja (`scriptHoja`, `CODIGO_HOJA`) con los pasos, y se cierra sola cuando
la hoja contesta. Las pruebas corren ese mismo código (`hoja_falsa.mjs` lo saca de esta página).

**En LAL** (cuidado 61), arriba (`#sin-docs`) dice que aquí va sólo quien entra sin subir documentos —el personal de AVBA y el de la planta— y que a los contratistas se les invita. A quien su empresa registró después se le señala con «Quitar de aquí» (`[data-quitar]`) y «Es otra persona» (`[data-otra]`), y los avisos de «Subir el Excel» se quedan a la vista (`SUBIDA`).
