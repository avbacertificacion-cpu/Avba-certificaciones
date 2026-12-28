# `api/HistorialCeldas.php`, `api/sembrar_historial.php`

El historial de cada celda: una copia atrasada no regresa lo nuevo.

**El historial de cada celda de la base de ingreso** (CDU; cuidado 48): `personal_celdas`, `campos`, `filas`, `evidencia`, `conoce`, `fusionar`, `anotar`, `horaNueva`, `sembrar`; `Personal::importar` lo usa para que una copia atrasada del Excel no regrese lo más nuevo (`atrasado`, `regresar`). `sembrar_historial.php <copia.xlsx> ["quién"]`: sólo desde la terminal del servidor. Pruebas: `api_copia_atrasada_test.mjs`, `copia_atrasada_pantalla_test.js`.
