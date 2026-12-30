# `api/Medico.php`

Las tomas de tensión arterial, su Excel y su PDF.

Tabla `medico_tomas` (uid, capturado, ID, nombre/compañía/cargo de la base, `en_base`, sistólica, diastólica, frecuencia, `categoria` NOM-030, `calculado` y `resultado` A/N, `toma` del día, observaciones, quién tomó). Acciones `MEDICO_REGLAS`, `MEDICO_REGISTRAR`, `MEDICO_EXISTEN`, `MEDICO_LISTAR` (hoy, todo el servicio médico), `MEDICO_PERSONA`; para el tablero `MEDICO_TABLERO`, `MEDICO_EXCEL` y `MEDICO_PDF` (ADMIN, PLANTA, CLIENTE; archivos `MEDICO_*` en reportes). Cada persona cuenta **una vez por día con su última toma**. El PDF es la bitácora en hoja horizontal (N.º, fecha, hora, ID, nombre, compañía, T. A., F. C., apto/no apto con X, observaciones, tomó) con cifras, no aptos y las gráficas de la pantalla. Los días omitidos tampoco cuentan.

El ID se entiende como viene en el carnet: «LAL-0001» es el 00001 (`Personal::limpiarId`), también al buscar las tomas de una persona.
