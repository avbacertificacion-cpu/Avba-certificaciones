# Cuidado 24 · Incidencias que levanta el supervisor

**Incidencias del supervisor: escanea el QR, elige de una lista y, si quiere, comentario y foto** (pedido del usuario: «Necesito que
desde la aplicación de los supervisores, el link que se habilita, ellos puedan levantar incidencias, escanear el QR de una persona y
que haya opciones predeterminadas, mal uso de PP o alguna incidencia general como un trabajo mal ejecutado, sin el equipo adecuado,
etcétera… Podemos poner una lista de opciones o en su defecto también poner un cuadro de texto… o para hacerlo más fácil también
inclusive tomar una fotografía de la incidencia si así lo desea el supervisor, pero prefiero que primero sea la lista y la fotografía
sea opcional»; `supervisor.html`, `api/IncidenciasSupervisor.php`).

**Sólo en CDU** (la planta con supervisores; en ATC no existen).
**Cómo se usa:** en la pantalla del supervisor (con su enlace, sin cuenta), «⚠ LEVANTAR INCIDENCIA» abre la cámara; al leer el QR del
carnet (o escribir su número) sale la ventana con de quién es, **la lista primero** («¿Qué pasó?», una opción: Mal uso del EPP, Trabajo
mal ejecutado, Sin el equipo adecuado, Acto inseguro, Sin permiso de trabajo, No respeta señalamientos o barricadas u Otra incidencia),
un comentario opcional (con «Otra incidencia», obligatorio), **una foto opcional** (la cámara del teléfono) y, la primera vez, su nombre
(el teléfono lo recuerda). También desde el resultado de los cursos («Levantar incidencia a esta persona»).

**Sin internet** se guarda
en el teléfono y se manda sola cuando vuelve la señal; el supervisor ve cuáles se enviaron («Incidencias que levantaste») y la que
levantó por error la quita en sus primeras 18 h (al guardar, «Deshacer»).

**Las opciones son una regla** (`supervisor.incidencias` de
`api/accesos-tarjeta.json`): se cambian sin tocar el código.

**Dónde se ven:** van en la misma tabla que las incidencias de la caseta,
así que salen en todo lo de una persona: la tableta de la caseta la avisa en **amarillo** al leer su credencial («NO RESPETA
SEÑALAMIENTOS O BARRICADAS» · «JUAN PÉREZ (supervisor)»: cuidado 20), «Buscar persona», la lista del turno y la franja de
Administración («Supervisión en planta · …»), y el tablero del cliente con su Excel y su PDF (cada tipo con su nombre en «Incidencias
por tipo»; «Reportó: … (supervisor)»).

**La foto sí se guarda en el servidor** (la evidencia de lo que vio el supervisor; a diferencia
de la de las credenciales, cuidado 7): la ven Administración, el administrador de la planta y la caseta; no cuenta ni se borra con las
«fotos de credenciales de antes». Con el código de PRUEBA y en la vista previa de los perfiles no se guarda nada. Cualquiera con el
enlace puede levantarlas (por eso se guarda el nombre que escribe): si el enlace llega a quien no debe, «Cambiar el enlace» (cuidado
21); lo que un teléfono tenía por enviar se manda con el enlace nuevo. Pruebas: `api_sup_incidencias_test.mjs` y
`sup_incidencias_pantalla_test.js`.

**Lo que no se pudo probar aquí:** la cámara real de los teléfonos de los supervisores (el QR del
carnet y la foto) y que iPhone/Safari conserve lo que está por enviar si pasan días sin abrir la página.
