# Cuidado 49 · El perfil «Inducciones»

**El perfil «Inducciones»: cuántas personas tomaron la inducción y la foto de las listas** (pedido del usuario, 19/12/2026: «Vamos a
habilitar un perfil para inducciones. En este perfil, la persona, el encargado de dar los cursos de inducción, va a anotar el número de
inducciones y va a tomar la evidencia fotográfica de las listas. Es algo similar a lo que se hace en servicio médico.»;
`api/ReportesInduccion.php`, `inducciones.html`, `js/reporte-induccion.js`, `reportes-induccion.html`).

**En todas las plantas** (cada una con
su base). Se eligió por omisión (decirlo al usuario si pregunta): lo ven el administrador de la planta y Administración AVBA; el reporte es
**por día** y se pueden mandar varios del mismo día (uno por grupo); sin internet se guarda en el teléfono y se manda solo.

**Cómo se usa:**
Administración crea la cuenta en Cuentas («Inducciones (manda cuántas personas tomaron la inducción y la foto de las listas)», con su nota
`#nota-ind`); el encargado entra con su usuario y llega a su pantalla: elige el día (Hoy, Ayer u otro de los últimos 7), escribe cuántas
personas tomaron la inducción, toma la foto de cada lista (o elige varias fotos o un PDF; con 0 personas no hace falta) y una nota opcional,
y «Enviar reporte». Lo demás es el reporte del turno del servicio médico (cuidado 44) por día: se guarda primero en el teléfono, se manda en
partes (los datos y cada foto; nada se repite si se corta), a nombre de quien lo llenó aunque cierre su sesión, «Corregir» si no se acepta y
«Quitar» en sus primeras 18 horas (después, Administración AVBA).

**El administrador de la planta** (y Administración): en su menú,
«Reportes de inducción»: los de los últimos 7 días (o el periodo que elija), por día con su suma, cada uno con cuántas personas, quién y
cuándo, su nota y sus listas (en grande ahí mismo) y, para comparar, **cuántas personas tiene la base de ingreso con su inducción de ese
día** (sólo si la base trae inducciones: CDU; el cliente puede tardar días en anotarla en su Excel, así que sólo se enseña junto, no se
compara). Nadie más los ve (el guardia, el cliente, el servicio médico, Nómina: 403; `descargar.php`, 403 o 404). La vista previa de los
perfiles (CDU) lo enseña como el 11.º perfil, 📋 «Ver como el encargado de inducciones», sin mandar nada. Las fotos viven en
`uploads/accesos/inducciones/` (cerrada al acceso directo). Pruebas: `api_induccion_reporte_test.mjs` (crear la cuenta, 15 acciones con
403, lo que se valida, las partes sin repetir, la foto grande que se achica, varios del mismo día, la llave, la base de ingreso, descargar,
la vista previa, quitar, la cuenta desactivada y ATC) y `induccion_reporte_pantalla_test.js` (Cuentas, entrar en un teléfono de 390 px,
mandar con fotos y un PDF, otro grupo del mismo día, sin internet, cortado a la mitad, rechazado y corregido, «Quitar», el aviso al salir,
las otras páginas lo mandan a la suya; la planta con su menú, la lista, la foto en grande y la base de ingreso; Administración quita uno;
el guardia no lo ve; ATC).

**Lo que no se pudo probar aquí:** la cámara y la galería de los teléfonos reales del encargado.

**Pendiente**
(decidir con el usuario): si debe saberse a quién se le dio la inducción (nombre o carnet de cada persona: hoy sólo cuántas), si el reporte
debe llegar por correo o al tablero del cliente, y si el cliente debe verlo.
