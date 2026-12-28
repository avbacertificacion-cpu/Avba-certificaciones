# Cuidado 40 · «VALIDAR PERSONA» sin registrar nada

**«VALIDAR PERSONA»: el guardia ve si alguien tiene todo para entrar o qué le falta, sin registrar nada** (pedido del usuario:
«necesito que desde perfil de guardia puedan hacer una búsqueda de personas y que les muestre qué les falta o si tienen todo. Que
esta búsqueda y esta validación no cuente como entrada»; `accesos.html`; en todas las plantas). «Buscar persona» ya existía y nunca
registró nada, pero no decía en una línea si la persona podía entrar.

**Cómo se usa:** en la caseta, el botón azul «VALIDAR
PERSONA» (debajo de OBSERVACIÓN) abre la cámara («VALIDAR PERSONA · NO REGISTRA»; también «Escribir ID»), o se escribe su ID o su
nombre en «Buscar o validar persona».

**Qué dice** (arriba de su ventana, con las MISMAS reglas de una ENTRADA y, con internet en
CDU, con lo del servidor; sin internet, con la copia del equipo): rojo «⛔ NO PUEDE ENTRAR» (vetada, descanso programado de hoy, su
carnet del cliente apagado, sin IMSS o sin SUA), amarillo «⚠ LE FALTAN N REQUISITOS» (lo que tiene ✖: inducción, certificado médico,
antidoping, una sanción, «no viene en la última base») o «⚠ NO ESTÁ EN LA BASE DEL PERSONAL», verde «✔ TIENE TODO · PUEDE ENTRAR»
(con lo que vence pronto), verde «✔ PUEDE ENTRAR · PERSONAL DE AVBA» (con lo que tiene pendiente: entra en verde, cuidado 28) y gris
«✔ SIN IMPEDIMENTOS PARA ENTRAR» cuando la base no trae sus requisitos (ATC); «También»: sus condiciones de trabajo, sus incidencias
(en CDU, «su entrada sale en MORADO») y sus permisos vencidos. Abajo, «🔎 Sólo consulta: no se registró ninguna entrada ni salida».
**No cuenta como entrada:** no registra entrada ni salida ni anota el intento de entrar (aunque salga en rojo). Debajo siguen sus
requisitos completos, sus cursos, sus entradas y salidas, permisos, observaciones e incidencias. Prueba: `validar_pantalla_test.js`
(con `plantas.sh`: CDU con el QR y ATC con la app simulada; cada color, sin internet, y que la base de datos no tenga ningún registro).
En CDU, en la misma ventana, el guardia también **veta** a la persona («⛔ Vetar: negarle el acceso») y quita el veto que él puso
(cuidado 20).

**Lo que no se pudo probar aquí:** la cámara real de las tabletas (es el mismo lector de «📷 Leer credencial»).
