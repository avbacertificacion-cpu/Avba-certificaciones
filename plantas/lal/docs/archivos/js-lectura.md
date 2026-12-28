# `js/lectura.js`

La lectura validada en el teléfono (las mismas reglas del servidor).

**Lectura validada en el teléfono** (`CA_LECTURA.validar(personas, codigo, leido, manual)`): las mismas reglas de `Personal::validarLectura`, con la copia de la base (`ca_padron.personas`). La usan `accesos.html` (en `corregirLectura`, antes de todo: así «ya registrada», «¿tiene entrada?» y los permisos van con el ID corregido) y `medico.html`. `api_lecturas_test` comprueba que teléfono y servidor decidan igual. Ver cuidado 13.
