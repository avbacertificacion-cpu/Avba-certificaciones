# `api/BaseEmpresas.php`

La base de personal por empresa (servidor; cuidado 54).

`BaseEmpresas::disponible` (regla `basePorEmpresa`) y `puede` (ADMIN y PLANTA). Tablas: `base_empresas` y `base_personas` (la clave de la persona es su ID;
nadie se borra: `vigente = 0`), con lo último que se vio en la hoja (`h_…`, `en_hoja`), y `base_hoja` (un renglón: la huella de la clave del script, cuándo
revisó y qué pasó). `asegurar` agrega las columnas a unas tablas de antes.

- **Leer la hoja**: `columnas`, `filasDe`, `leer` (en qué renglones está cada quien; lo que no se entiende va en `avisos`). Repetida en su empresa, una
  persona queda una vez, con lo más estricto.
- **Juntarla con la plataforma**: `cargar` → `aplicar`, con un candado (`conCandado`, el mismo de los cambios de la plataforma) → `resultado` cargada |
  retenida | error, `mensaje`, `cifras`, `avisos` y `cambios`, lo que falta escribir en la hoja: `celda`, `personas` (después de un renglón), `quitar` y
  `empresa` (al final). `quienEsQuien`: qué ID le toca a cada quien.
- **La caseta**: `ponerEnCaseta` escribe `personal` y los requisitos (`q()`: `ap` o el motivo `dn`). Si nada cambió no toca la versión: las tabletas no
  vuelven a bajar la base.
- **La hoja de Google**: `BASE_HOJA` (`hoja`, sin sesión, con la clave), `BASE_HOJA_CLAVE` (`claveHoja`, sólo ADMIN), `BASE_HOJA_FORZAR` (`forzarHoja`).
- **La plataforma**: `BASE_EMPRESA_GUARDAR`, `BASE_EMPRESA_QUITAR` (sin gente), `BASE_PERSONA_GUARDAR` (`YA_ESTA`: el mismo nombre en otra empresa),
  `BASE_PERSONA_APTO` (una o varias), `BASE_PERSONA_QUITAR`; `POR_CONFIRMAR` y `sugerido`, lo que está por corregir; `BASE_EMPRESAS` (la lista, y `hoja.faltan`: cuántos cambios faltan por escribir en la hoja) y
  `BASE_EMPRESAS_CARGAR` (el Excel a mano). `gente` y `anotarEnvio` los usa `Correo::enviarQrEmpresa`; `clavesFuera`, `carnets.html`.

**El personal de AVBA de la nómina** (cuidado 60): `deAvba` (los que siguen en la empresa AVBA, por su clave) y `agregarAvba` (agrega a quien Nómina da de alta: apto SÍ y con su QR).

**En LAL** (cuidado 61), `guardarPersona` responde `YA_ESTA` también si esa persona ya está activa en el control documental (`enDocumental`): entra con sus documentos, no con un segundo QR que no los pide. Con `aunque`, es otra persona que se llama igual. `aplicar` tampoco agrega ni regresa a esa gente, ni a quien allá se dio de baja, cuando viene en el Excel o en la hoja (va en `avisos` y en `cifras.con_documentos`), y `lista` marca a quien ya estaba (`documental`), salvo que se haya dicho que es otra (`otra`: se recuerda en `ca_ajustes`, `base_otra_…`). `clavesVigentes`: quién sigue en esta base (`Personal`).
