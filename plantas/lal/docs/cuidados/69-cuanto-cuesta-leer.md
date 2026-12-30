# 69 · Cuánto cuesta leer los documentos, y el límite al mes

**El usuario (29/12/2026):** «Veo que ya se gastaron muchos tokens de Gemini llevo casi 70 pesos gastados en puras pruebas». Fueron 136 lecturas ese día, casi todas de quien programa: unas 14 veces un SUA inventado de 300 personas, para
comparar modelos, y se llevaron cerca de la mitad de los tokens que contesta (los caros). El sistema no lo enseñaba: sólo guardaba la última lectura de cada documento.

**Regla para quien programe:** nunca usar el Gemini de verdad en pruebas sin decirle antes cuánto costaría. Todo se prueba con el de mentira (`tests/referencia/pantalla/gemini_falso.mjs`).

## Cómo quedó (`api/GastoLectura.php`)

- **Cada petición que Google contesta se apunta** (`ia_lecturas`): modelo, lo que se mandó, lo que contestó (lo que «piensa» también se cobra) y su costo en pesos. También las que se repiten y las pruebas del modelo.
- **Administración lo ve** en «Lectura automática» → «Límite y uso» (`gemini.html`): el mes, hoy, el mes pasado, en qué se fue y lo del área de pruebas, que se cobra a la misma cuenta. Nadie más.
- **Los precios** están en `api/precios-lectura.json`, en dólares, con un tipo de cambio aproximado. Hay que revisarlos de vez en cuando: Google los cambia. Un modelo que no esté en la lista se calcula con el más caro.
- **El límite al mes, en pesos** (`ia_tope_mes`; 500 por omisión, 100 en el área de pruebas, 0 sin límite). Al llegar se deja de leer: los documentos esperan a que AVBA los revise a mano, a la empresa no se le dice nada de dinero y
  Administración lo ve en su menú. Se suma al límite de documentos por día (`ia_tope`).
- **Las mismas hojas no se pagan dos veces** (`doc_huellas`): si ya se leyeron para ese mismo tipo de documento, se usa lo que se había copiado y se compara con la persona o la empresa que toca. Se puede porque al lector nunca se le dice de
  quién debería ser. «Leer otra vez» sí vuelve a leer.

## Cuánto cuesta en uso normal (aproximado, diciembre de 2026)

| Documento | Modelo | Pesos |
|---|---|---|
| De una hoja (INE, DC-3, CV, REPSE) | económico | 2 centavos |
| Certificado médico y antidoping | preciso | 15 a 20 centavos |
| SUA o carta con 300 nombres | preciso, «piensa poco» | 2 a 5 |

Desde el 29/12/2026 La Laguna usa el económico para todo lo de una hoja; el preciso, sólo para las listas y lo médico (casi siempre a mano).

**Límite por día y por empresa:** el del día cuenta cada lectura que se hizo (también «Leer otra vez»); una sola empresa usa a lo más tres cuartas partes, para que a las demás les quede. En el área de pruebas, 100 pesos al mes si no se puso otro.
Un archivo que el lector no puede abrir (dañado, con contraseña) no gasta más intentos ni pone en rojo el menú; una falla de la conexión no cuenta como intento.

Pruebas: `api/gasto_lectura`. En las demás, cada documento lleva sus propios bytes: dos iguales ya no se leen dos veces.
