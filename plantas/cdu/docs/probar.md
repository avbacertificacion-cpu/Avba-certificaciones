# Cómo probar CDU

```bash
bash herramientas/probar.sh cdu                     # desde la raíz: todas las de CDU, varias a la vez
bash herramientas/probar.sh cdu pantalla/tablero    # sólo ésas (por su nombre, completo o una parte)
bash tests/referencia/correr.sh pantalla/tablero    # desde esta carpeta: una por una, con lo que va diciendo a la vista
```

- **Nunca se tocan los datos del servidor**: todo corre aquí, en una COPIA del proyecto (el «laboratorio», `/tmp/ca-lab-cdu…`), con MariaDB local
  (`127.0.0.1`, bases `ca_prueba…`), PHP sólo en `localhost` y un `config/config.php` de prueba que se escribe en la copia. Personas inventadas.
- Con la identidad de CDU (`tests/referencia/planta.env`). Se sirven en `localhost:8794/controlaccesos-cdu/`, como en el sitio: la página y el servidor se saben CDU. La cámara que lee el QR se simula con un
  video dibujado (`cdu_qr_pantalla_test.js`).
- Algunas comparan con otra planta o pasan de una a otra: `con_plantas` (`tests/referencia/plantas.sh`) levanta las que hagan falta en
  `localhost:8796/`, cada una desde SU proyecto. Las de las cuentas que ven varias plantas están en `conexion/pruebas`.
- **Una planta recién instalada nace SIN tablas** (`instalar.php` no carga `sql/esquema-inicial.sql`: cada una se crea la primera vez que se usa) y
  las demás pruebas empiezan con el esquema completo: lo que lea una tabla de otra clase debe asegurarla antes (`Personal::asegurarTablas` para
  `personal` y `ca_ajustes`, `Asistencia::asegurar`…). `api_planta_vacia_test.mjs` pide cada acción de la API en una base así.
- Las pantallas, con Playwright (Chromium ya viene instalado). Las capturas quedan junto a la prueba y no se suben.
- Una prueba que no comprueba nada cuenta como falla. Si una se queda corta para un cambio que se pidió para CDU, se cambia o se borra aquí; nunca se
  agrega código a la planta para que una prueba pase.
- Antes de publicar, correr todas las de CDU y decirle al usuario qué se probó y qué no: la cámara real, la impresora y un iPhone no se pueden probar
  aquí.

Qué cubre cada una: los comentarios de [`tests/referencia/correr.sh`](../tests/referencia/correr.sh) y [`tests/referencia/README.md`](../tests/referencia/README.md).
