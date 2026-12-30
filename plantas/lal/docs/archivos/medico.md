# `medico.html`

El servicio médico: la toma de tensión arterial.

**Servicio médico** (perfil MEDICO; también ADMIN): toma de **tensión arterial** y, arriba, **«📋 Reporte del turno»** (`js/reporte-medico.js`, cuidado 44). 1) ¿Quién es?: escanear la credencial con la app (`LectorTarjeta.leer`, sin foto, con los `ids` de la base), escribir el ID o, sin credencial, el nombre; nombre y compañía salen de la copia de la base (`ca_padron`). 2) Sistólica/diastólica (con 3 dígitos pasa sola a la diastólica), frecuencia cardiaca, observaciones;

**APTO / NO APTO automático** con los límites de `api/medico.json` (si marcan otro, pide la razón); la hora y quién tomó se guardan solos. «Volver a tomarle» (2.ª toma). Sin señal: cola propia `ca_medico_cola` (uid, se manda sola) y las tomas de hoy en `ca_medico_hoy`. La app abre `accesos.html`, que manda aquí al perfil MEDICO. En la planta que lee QR escanea con `CA_LECTOR_QR` y no pide otra versión de la app (cuidado 18).

**Con internet, el nombre y la compañía del servidor** (la consulta en línea, cuidado 25; regla `consultaEnLinea`, CDU): al escanear o escribir el ID se le pregunta al servidor (`consultarPersona` → `PERSONA_EN_LINEA`, que al servicio médico sólo le da el nombre y la compañía; a lo más 1.5 s, «Consultando la base de datos…»); vale mientras sea más nuevo que la copia (`T_COPIA`, `enBase`); sin internet o sin respuesta, la copia del equipo, y abajo del nombre dice de dónde salió (`#per-origen`).

**QR más rápido** (CDU): en cuanto la consulta sale, «Leído: AVBA-0287 · consultando la base de datos…» al momento (`conAvisoConsulta(p, r)`, `textoCarnet`) y anota en la medición del lector la consulta y el resultado (`medirLector`).

El ID se puede escribir como viene en el carnet («LAL-0001»: `sinLetras`), también al buscar en las tomas de hoy.
