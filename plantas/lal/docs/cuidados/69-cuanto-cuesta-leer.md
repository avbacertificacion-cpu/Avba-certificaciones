# 69 · Cuánto cuesta leer los documentos, y el límite al mes

**El usuario (29/12/2026):** «Veo que ya se gastaron muchos tokens de Gemini llevo casi 70 pesos gastados en puras pruebas». Fueron 136 lecturas ese día, casi todas de quien programa: unas 14 veces un SUA inventado de 300 personas, para
comparar modelos, y se llevaron cerca de la mitad de los tokens que contesta (los caros). El sistema no lo enseñaba: sólo guardaba la última lectura de cada documento.

**Regla para quien programe:** nunca usar el Gemini de verdad en pruebas sin decirle antes cuánto costaría. Todo se prueba con el de mentira (`tests/referencia/pantalla/gemini_falso.mjs`).

## Cómo quedó (`api/GastoLectura.php`)

- **Cada petición que Google contesta se apunta** (`ia_lecturas`): modelo, lo que se mandó, lo que contestó (lo que «piensa» también se cobra) y su costo en pesos. También las que se repiten y las pruebas del modelo.
- **Administración lo ve** en «Lectura automática» → «Límite y uso» (`gemini.html`): el mes, hoy, el mes pasado, en qué se fue y lo del área de pruebas, que se cobra a la misma cuenta. Nadie más.
- **Los precios** están en `api/precios-lectura.json`, en dólares, con un tipo de cambio aproximado. Hay que revisarlos de vez en cuando: Google los cambia. Un modelo que no esté en la lista se calcula con el más caro.
  En `conocidos` van, con su nombre completo, los que sí se sabe cuánto cobran: el sistema sólo se cambia solo a uno de ésos (cuidado 73).
- **La lista que leyó la plataforma** se apunta en cero (`que = 'gratis'`): se ve en qué se ahorró y no cuenta para el límite del día.
- **El límite al mes, en pesos** (`ia_tope_mes`; 500 por omisión, 100 en el área de pruebas, 0 sin límite). Al llegar se deja de leer: los documentos esperan a que AVBA los revise a mano, a la empresa no se le dice nada de dinero y
  Administración lo ve en su menú. Se suma al límite de documentos por día (`ia_tope`).
- **Las mismas hojas no se pagan dos veces** (`doc_huellas`): si ya se leyeron para ese mismo tipo de documento, se usa lo que se había copiado y se compara con la persona o la empresa que toca. Se puede porque al lector nunca se le dice de
  quién debería ser. «Leer otra vez» sí vuelve a leer.

## Cuánto cuesta en uso normal (aproximado, diciembre de 2026)

| Documento | Quién lo lee | Pesos |
|---|---|---|
| De una hoja (INE, DC-3, CV, REPSE) | el económico | 2 centavos |
| SUA en el PDF que da el programa del IMSS | la plataforma | nada |
| SUA escaneado de 300 nombres | el económico; si falta alguien, también el preciso | 35 centavos; con el preciso, 1.50 |
| Certificado médico | el preciso | 10 a 15 centavos |
| Antidoping | el económico; si algo no sale bien, también el preciso | 2 centavos; con el preciso, 12 |

Hasta el 29/12/2026 las listas y lo médico iban siempre con el preciso (2 a 5 pesos un SUA de 300). Cómo se decide quién lee: [cuidado 73](73-gastar-menos-en-leer.md).

**Límite por día y por empresa:** el del día cuenta cada lectura que se hizo (también «Leer otra vez»); una sola empresa usa a lo más tres cuartas partes, para que a las demás les quede. En el área de pruebas, 100 pesos al mes si no se puso otro.
Un archivo que el lector no puede abrir (dañado, con contraseña) no gasta más intentos ni pone en rojo el menú; una falla de la conexión no cuenta como intento.

Pruebas: `api/gasto_lectura`. En las demás, cada documento lleva sus propios bytes: dos iguales ya no se leen dos veces.
