# `api/Gemini.php`

La conexión con Gemini, que lee los documentos.

**La conexión con Gemini, de Google** (`Gemini`; sólo la usa `api/Documental.php`; cuidado 51). Pedido del usuario: «Debemos conectar la API de Gemini para que analice los documentos de manera automática» y, el 22/12/2026, «crees un apartado donde yo pueda ingresar los datos de Gemini a mi API… sin tener que entrar en el servidor de Hostinger y editar el config… actualizado, ya que Gemini normalmente cambia los nombres de sus modelos».

**La clave** la pega Administración AVBA en `gemini.html` (nunca en el repositorio ni en el chat): cifrada con AES-256-GCM en `ca_ajustes.ia_clave` con una llave que sale de los datos de la base en `config.php` (si cambian, `ilegible`: se vuelve a pegar); a la página sólo le llegan sus últimos 4 caracteres y a Google va en el encabezado `x-goog-api-key`, nunca en la dirección; `GEMINI_API_KEY` de `config.php` sólo cuenta si ahí no hay ninguna.

**Ningún nombre de modelo está escrito en el código**: `modelos` le pide la lista a Google en ese momento (con sus páginas; sin los de voz, dibujo, video…), `ordenar` pone primero el de la elección (`ia_eleccion`: `basico` —por omisión, el Flash-Lite más nuevo—, `preciso` —el Flash— o `fijo` con `ia_fijo`; los «pro» y «ultra» nunca salen solos; si un día dejan de llamarse «Flash», cualquier otro) y **sólo se usa el que pasa la prueba** (`probar`: leer la foto de `api/lib/gemini_ejemplo.png`, inventada, folio 4827). En automático, `revisarModelo` ve una vez al día si hay uno más nuevo; si Google retira el que se usa (404: `retirado`), `reemplazar` lo cambia en ese momento, también el fijo, y la lectura sigue (`ia_cambio`: el aviso con «Enterado»). `ia_ok`/`ia_falla` (la última falla sin resolver: `alerta` la lleva al menú, `gemini_alerta` de `SESION`), `ia_tope` (documentos por día, `TOPE` 600), `ia_nota`. `leer` manda las hojas (fotos o PDF) y pide la respuesta en JSON con su esquema (reintenta una vez si Google está saturado; sin esquema si no lo acepta) y los errores los dice en español sin la clave. `modo`: `aviso` (así empieza: sólo avisa), `observa` (regresa solo lo que está claramente mal) y `aprueba` (además aprueba solo lo que está claramente bien). `GEMINI_URL` sólo cuenta con `MODO_PRUEBAS` (las pruebas usan `gemini_falso.mjs`). Prueba: `api_gemini_test.mjs`.

**En LAL** (cuidado 61), `alerta` también dice que falta la clave: aquí leer los documentos es lo principal. Si Administración apagó la lectura, no avisa.

**Las listas de personal** (cuidado 64): `leer(…, $lista)` en `true` (el SUA, la carta responsiva) usa el modelo **preciso** aunque la elección sea el básico: `paraListas` (`ia_lista`: `preciso`, por omisión, o `mismo`) y
`modeloLista` (`ia_modelo_lista`; lo elige con la misma prueba y lo revisa una vez al día, `ia_lista_rev`). Se le pide que «piense poco» (`thinkingLevel: low`; si no lo acepta, sin eso) y se le espera hasta 170 s
(`ESPERA_LISTA`). Si no contesta, se lee con el de siempre. En la familia «preciso» cuentan los que se llaman «flash» o «hydrogen». `estado` regresa `lista` y `modelo_lista`; «Probar ahora» también lo vuelve a elegir. `paciencia`: la conexión a la base espera mientras Gemini lee (el hosting la cierra a los 20 s). `prestar`: la clave de la planta para el área de pruebas, si Administración la enciende (cuidado 63).

**El límite del mes, en pesos** (cuidado 69): `topeMes` (`ca_ajustes.ia_tope_mes`; 500, y 100 en el área de pruebas). Al llegar, no se lee más hasta el mes siguiente: los documentos los revisa AVBA a mano.

Una clave rechazada (`clave`: 400 «API key…» o 401) es del servicio, no del documento: no gasta uno de sus intentos y, al arreglarla, se lee solo (30/12/2026).
