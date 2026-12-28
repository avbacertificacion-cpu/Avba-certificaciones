# `api/lib/xlsx.php`

Escribe archivos de Excel sin librerías.

Excel (.xlsx) propio, sin librerías ni extensión zip: hojas con títulos fijos, filtros, fechas y el ID como texto. Para una plantilla que se llena (cuidado 35): tipos `pesos` (#,##0.00), `llenar` y `llenar_pesos` (fondo amarillo con borde, también vacías), `formula` (sin «=», con `{r}` por su renglón; con alguna, `fullCalcOnLoad`: Excel y LibreOffice la calculan al abrir) una celda con su propio tipo (`['v' => valor, 'tipo' => 'texto']`: «UN SOLO TURNO» en la columna Turno, que es para llenar) y, en el 7.º parámetro de `hoja`, `listas` (columna → «A,F»: una lista para elegir, `dataValidation`) y `columnas_fijas` (las primeras columnas fijas al moverse a la derecha); `columna(i)` da la letra para armar fórmulas.
