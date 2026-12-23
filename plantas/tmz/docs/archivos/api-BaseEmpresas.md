# `api/BaseEmpresas.php`

La base de personal por empresa (servidor; cuidado 54).

`BaseEmpresas::disponible` (regla `basePorEmpresa`) y `puede` (ADMIN y PLANTA). Tablas: `base_empresas` (nombre, correos, vigente y su último envío) y
`base_personas` (clave —su ID—, nombre, empresa, área, `apto` SI | NO | vacío, nota, vigente, enviado); nadie se borra: `vigente = 0` es que ya no viene.

- `columnas`, `filasDe`, `leer`: reconocer la hoja por sus títulos y leerla; lo que no se entiende (un correo malo, un ¿APTO? raro, algo repetido) va en
  `avisos` con su nombre. Repetida en su empresa, una persona queda una vez con lo más estricto que digan sus renglones.
- `cargar($filas, $quien, $forzar)`: deja la base igual que la hoja, con un candado (una a la vez) → `resultado` cargada | retenida | error, `mensaje`,
  `cifras`, `avisos`. Escribe `personal` (nombre, empresa y área como cargo) y los requisitos (`q()`: `ap` o el motivo `dn`). La misma hoja otra vez no
  escribe nada: las tabletas no vuelven a bajar la base.
- `quienEsQuien`: qué ID le toca a cada quien: mismo nombre y empresa → nombre corregido (`Personal::correccionDeNombre`) → cambió de empresa → regresó.
- `clavesFuera` (carnets.html no imprime el de quien ya no viene), `gente` y `anotarEnvio` (los usa `Correo::enviarQrEmpresa`).
- Acciones: `BASE_EMPRESAS` (la lista y cómo va la hoja), `BASE_EMPRESAS_CARGAR` (`archivo`, `forzar`). La copia de Drive entra por `CopiaDrive::procesar`.
