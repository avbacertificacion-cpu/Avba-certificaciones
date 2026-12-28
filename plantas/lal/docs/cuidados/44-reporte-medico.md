# Cuidado 44 · El reporte del turno del servicio médico

**El reporte del turno del servicio médico: cuántas TA se tomaron y la foto de las hojas; lo ve el administrador de la planta**
(pedido del usuario, 16/12/2026: «necesito que el personal médico pueda subir un reporte muy sencillo que diga cantidad de TA tomadas en
el turno, anote la cantidad y adjunte evidencia. La evidencia serán los reportes que ellos llenan a diario. Pueden ser varias hojas o
varias fotografías. Y ese reporte lo tiene que ver el administrador de planta»; `api/ReportesMedico.php`, `js/reporte-medico.js`,
`reportes-medico.html`). En todas las plantas (es el mismo servicio médico; cada una con su base).

**El servicio médico** (su pantalla,
`medico.html`; también Administración AVBA): arriba, «📋 Reporte del turno» → el turno (☀ día 07:00–19:00 o 🌙 noche 19:00–07:00, y el
día en que empezó; por omisión el que acaba de terminar —si no han pasado 3 horas— o el que está en curso), **cuántas TA tomó**, la
**evidencia** —«📷 Tomar foto» (la cámara de atrás; una foto por hoja: se toca otra vez para la siguiente) o «🖼 Elegir fotos o PDF» (la
galería o un PDF escaneado), hasta 20; con 0 TA no hace falta— y una nota opcional → «Enviar reporte».

**Sin señal se queda en el
teléfono** y se manda solo cuando vuelve; **si se corta a la mitad, sigue con lo que falta** (nada se repite: el reporte por su uid, cada
hoja por su número); lo que se quedó en el teléfono sube a nombre de quien lo llenó aunque cierre su sesión (la llave de subida, cuidado
11). Cada foto se achica en el teléfono a 2000 px (una hoja escrita a mano se lee bien y pesa ~0.3–1 MB); el PDF va tal cual (a lo más
15 MB, o lo que deje subir el servidor). «Reportes que mandaste» dice cómo va cada uno («Enviando hoja 2 de 5…», «✔ Recibido» con sus
miniaturas); el que no se aceptó trae «Reintentar», «Corregir» (regresa al formulario con sus fotos) y «Descartar»; uno mandado por
error lo quita quien lo mandó en sus primeras 18 horas (después, Administración AVBA). Si ya mandó uno de ese turno, se avisa antes.
«Salir» avisa si queda alguno por enviar.

**El administrador de la planta** (y Administración AVBA): en su menú, «Reportes del servicio
médico» → los de los últimos 7 días (o el periodo y el turno que elija): cada uno con su turno, las TA en grande, quién y cuándo lo mandó,
su nota, sus hojas (la foto en grande ahí mismo, con ‹ › entre las del reporte; el PDF se abre aparte), **cuántas tomas tiene el sistema
registradas en ese turno** (las de «Servicio médico» por persona, para comparar) y los **turnos que ya terminaron sin reporte**. Sólo
Administración AVBA lo quita. Nadie más lo ve (el guardia, el cliente, Nómina: 403; `descargar.php`, 404). La vista previa de los perfiles
(CDU) lo enseña sin mandar nada. Las hojas viven en `uploads/accesos/medico/` (cerrada al acceso directo); crecen ~0.5 MB por hoja.
Pruebas: `api_medico_reporte_test.mjs` (quién manda y quién ve, lo que se valida, las partes sin repetir, la foto grande que se achica, la
llave, las tomas del sistema por turno, los turnos sin reporte, descargar.php, quitar, la vista previa y ATC) y
`medico_reporte_pantalla_test.js` (en un teléfono de 390 px: mandar con fotos y un PDF, sin internet, cortado a la mitad, rechazado y
corregido, «Quitar», el aviso al salir; la planta con su menú, la lista, la hoja en grande y los turnos sin reporte; ATC).

**Lo que no se
pudo probar aquí:** la cámara y la galería de los teléfonos reales del servicio médico (iPhone convierte sus fotos a JPEG al elegirlas;
una foto HEIC en Android que el navegador no abre se avisa) y la red de la planta con varias fotos.

**Pendiente** (decidir con el
usuario): si el reporte debe ir en el tablero del cliente o por correo, y si la cantidad del reporte debe compararse con las tomas del
sistema (hoy sólo se enseñan juntas).
