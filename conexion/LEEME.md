# Lo que une a las plantas

Cada planta es un proyecto aparte con su propia base de datos. Lo único que las une son **las cuentas de quien ve varias**: entran con un solo usuario y
contraseña y pasan de una a otra. Cada cuenta vive en UNA planta (su casa: ahí se cambia su contraseña, su perfil y qué plantas ve); en las otras hay una
copia suya que le pregunta a su casa si sigue valiendo. Una planta sólo LEE las cuentas de las otras; nunca escribe en su base ni ve sus personas.

- El código: `api/CuentasPlantas.php`, `api/Planta.php` (`otras`, `conexionDe`), `api/Auth.php`, `login.html` y `js/planta.js` de cada planta.
- Las tablas que se leen de la otra: `usuarios`, `login_intentos` y `cuentas_plantas`. **No les cambies los nombres ni las columnas en una sola planta.**
- Las pruebas: `bash herramientas/probar.sh conexion` (cada planta se monta desde su proyecto).
