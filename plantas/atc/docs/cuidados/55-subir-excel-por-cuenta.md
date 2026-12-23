# Cuidado 55 · Una cuenta del cliente o de permisos de dispositivos que sube el Excel de la base

**ATC: una cuenta del cliente o de permisos de dispositivos que además sube el Excel de la base** (pedido del usuario, 22/12/2026: «necesito
que habilites la opción de subir Excel» en el perfil de dos personas de ATC; `api/CuentasCarga.php`, `cargar-base.html`). El perfil de la cuenta
no cambia: Administración AVBA le marca en Cuentas **«Puede subir el Excel de la base»** (la prende o la apaga cuando quiera; deja de valer en
ese momento, sin cerrar su sesión; si cambia a otro perfil se le quita sola).

**Sólo en ATC** (regla `cargaPorCuenta` de
`api/accesos-tarjeta.json`; CDU y TMZ la apagan: allá está el Auxiliar, cuidado 30).

**Qué ve:** en su página de siempre (los permisos de
dispositivos, o el tablero y el menú del cliente), «Subir el Excel de la base» → `cargar-base.html`, con la revisión completa de Personal y
permisos y «Cargar a la base» (cuando se reactive la fecha límite del IMSS, también a cuántos les niega la entrada: cuidado 54).

**El servidor sólo le abre
`PADRON_IMPORTAR`**: ni la lista del personal, ni las copias de Drive, ni «Sustituir» o «Reemplazar» la base (nunca quita a nadie). No carga la
primera base (vacía) ni **la de otra planta**: 5 personas o más con letras en su ID (`Personal::OTRA_PLANTA_MIN`; en ATC son sólo números). Ese
aviso también le sale, en rojo, a Administración y al administrador de la planta (`#imp-otra-planta`; ellos deciden): el 14/12/2026 se cargaron
en ATC 373 personas de CDU por error.

**Como ahora suben varias personas**: la revisión de ATC avisa si el archivo es **más viejo** que el último
que se cargó (regresaría las fechas de quien ya renovó: `#imp-viejo`; no lo detiene; la copia de Drive sí queda retenida) y ATC ya tiene
**«Últimas cargas de la base»** en Personal y permisos (`Personal::conHistorialCargas`), con quién la subió —«(cliente)», «(permisos de
dispositivos)»— y las fechas del IMSS que dejó. Pruebas: `api_carga_cuenta_test.mjs`, `carga_cuenta_pantalla_test.js`.

**Pendiente** (decidir con el
usuario): si la de permisos de dispositivos también debe cargar la lista de permisos en Excel (hoy sólo Administración, la planta y el auxiliar de
CDU).
