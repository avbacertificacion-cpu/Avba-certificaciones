# `gemini.html`

El apartado «Inteligencia artificial»: la clave, el modelo y qué hace.

**El apartado «Inteligencia artificial» (Gemini)** (sólo ADMIN; TMZ, la planta con el control documental; cuidado 51; desde el menú, `#m-gemini` —en rojo «⚠ No está leyendo: …» si falló—, y «Configurar» de `documental.html`): **cómo está** (`#estado`: Funcionando, Apagada, Con un problema o Sin conectar; el modelo en uso, «Probar ahora» —`DOC_IA_PROBAR`: lee el documento de ejemplo y, si Google cambió algo, lo arregla—, «Apagar»/«Encender»), **1 La clave** (`#f-clave`: los pasos con la facturación —la versión de paga—, la clave y una nota; se guarda sólo si lee el ejemplo; «Cambiar» y «Quitar»), **2 El modelo** (`#f-modelo`: automático básico —recomendado—, automático más preciso o uno de la lista de Google de ese momento, `DOC_IA_MODELOS`, con «Escribir otro nombre…» y «Actualizar la lista»), **3 Qué hace con cada documento** (`#f-modo`) y **4 Límite y uso** (`#f-tope`; los del mes y sus tokens, con los enlaces al consumo y a los precios de Google). `DOC_IA`, `DOC_IA_GUARDAR` {clave, eleccion, modelo, modo, activa, tope, nota, enterado, quitar}. Prueba: `gemini_pantalla_test.js`.

**En LAL** (cuidado 73), en «El modelo»: `#m-listas`, quién lee el SUA, la carta y lo médico (`lista`: `ahorro` —primero el básico y, si no basta, el preciso—, `siempre` o `mismo`); sólo sale cuando para todo se usa uno de los básicos, con el modelo preciso de hoy (`#m-hoy-lista`) o el aviso de que ninguno contesta (`#m-sin`; arriba, en ámbar, «Funcionando, pero sin el modelo preciso»). «Hoy:» de la opción que está puesta es el que de verdad se usa: uno más nuevo que cuesta más no entra solo (`pintarHoy`). Cada modelo
dice lo que cuesta una hoja (`centavos` de `DOC_IA_MODELOS`) o que no se sabe.

**En LAL** (cuidados 69 y 72), el gasto del mes en pesos con su límite. A quien no es Administración AVBA los textos no nombran al proveedor de la lectura.
