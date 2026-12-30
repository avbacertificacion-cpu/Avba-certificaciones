# 67 · Los documentos médicos, sólo del servicio médico de Quantum

**Pedido del usuario (29/12/2026):** «El análisis de documentos médicos quedará exclusivo para servicio médico de quantum, es decir tendremos usuarios destinados para la validación de ese tipo de documentos, Gemini analizará si el
documento pertenece a la persona que se le asignó y podrá dar recomendaciones sobre la salud de la persona para el análisis de el médico de quantum».

## Cómo quedó

- **Qué es médico:** un documento de cada persona. De la lista de La Laguna, el certificado médico y el antidoping. Administración lo dice en «Documentos que se piden» → «¿Quién lo valida?» (`doc_tipos_medico`); sin marca, por su nombre
  (`DocMedicos::esTipo`).
- **El perfil `MEDICOQUANTUM`** («Servicio médico de Quantum»; lo crea Administración en Cuentas, uno por médico). Entra a `documental.html` con dos pestañas: «Por validar» y «Revisados» (con su nota y buscador). Nada más: ni empresas,
  ni caseta, ni tablero. **No es `MEDICO`**, que toma la tensión arterial.

| | Abre la hoja | Ve lo que se leyó de salud | Decide | Ve cómo va y hasta cuándo vale |
|---|---|---|---|---|
| Servicio médico de Quantum | sí | sí | sí | sí |
| La empresa que lo subió | sí (es suyo) | no | no | sí, con el motivo |
| AVBA (también Administración) y la planta | no | no | no | sí, sin el motivo |
| La caseta | no | no | no | sólo «FALTA» o vencido: nunca que se rechazó |

- **Nunca se decide solo**, aunque la lectura automática esté en «aprueba lo que está bien», y nadie lo marca «sí cumple» sin archivo.
- **La nota médica** (`doc_medico_notas`) sólo la ve el servicio médico; al renovar, sale la de la vez pasada. **El motivo** lo ve la empresa y le llega por correo (AVBA y la planta, sólo que se regresó): la pantalla recuerda no escribir ahí nada de salud. Uno validado por error se regresa desde «Revisados» → Ver → «Ya no vale».
- **Sin ninguna cuenta de ese perfil nadie puede validar lo médico** y la persona no entra: Administración y la planta ven el aviso en Control documental.

## La lectura y las sugerencias

- **Si es de la persona, se lee y está vigente:** como en los demás documentos (`Documental::juzgar`). Eso lo ve también la empresa, al momento de subirlo.
- **Lo de salud, el lector sólo lo COPIA** (`DocMedicos::PREGUNTA`: mediciones, sustancias, restricciones, padecimientos, medicamentos): se le pide no interpretar ni aconsejar. Se guarda aparte (`datos.salud`). El certificado
  lo lee el modelo preciso, porque casi siempre viene a mano; el antidoping, el económico y, si algo no salió bien, también el preciso (cuidado 73). Sólo sale en las respuestas del servicio médico (`filaIa`).
- **Las sugerencias salen de reglas nuestras** (`DocMedicos::sugerencias`), no del lector: la presión y el pulso con los límites de `api/medico.json` (NOM-030, los mismos de la toma de tensión); glucosa, oxígeno, temperatura, vista,
  peso, sustancias positivas y padecimientos, con los suyos; y los trabajos donde pesa más, por su puesto. Siempre dicen qué ver antes de decidir, nunca un diagnóstico.
  - **Un valor que no se pudo entender se dice** («La presión viene como «…»: compruébala en la hoja»): antes se callaba, y una presión de 164/102 escrita de otra forma no salía. Se entienden «150 sobre 95», «14.5/9», °F, mmol/L y libras; de varias tomas
    cuenta la más alta. Lo que el certificado **niega** («Diabetes: negado») no es advertencia, y lo de la familia se dice aparte.
  - **Por qué así:** los términos de la API de Gemini (versiones de 2024 y 2025) no dejan usarla «in clinical practice, to provide medical advice». Los vigentes no se pudieron abrir desde aquí: hay que confirmarlos. Además, una regla
    escrita da siempre lo mismo y un médico la puede revisar. **No pedirle recomendaciones al lector** sin aclarar eso antes.
  - **Pendiente: que el médico de Quantum revise las reglas** (los límites que no son los de la presión los puso AVBA como punto de partida).
- **Embarazo, VIH y otras infecciones no se copian ni se guardan**, aunque vengan en la hoja: no se pueden pedir para trabajar.

## Al cambiar algo

- Una respuesta nueva que lleve documentos pasa por `Documental::reservar`; una que abra archivos, por `Documental::rutaHoja`. La prueba `api/medicos_quantum` busca datos de salud en lo que recibe cada perfil.
- La vista previa de Administración («Ver como el servicio médico») enseña la pantalla sin ningún documento.
- El aviso de privacidad dice quién los abre ([66](66-aviso-de-privacidad.md)): si cambia, cambia allá también.
- En el área de pruebas hay un papel más, «Servicio médico», y el ejemplo «Con algo que valorar» en el certificado y el antidoping.

Pruebas: `api/medicos_quantum` y `pantalla/medicos_quantum`. Las demás usan una lista donde el certificado lo valida AVBA (`lista_tipica.js`).
