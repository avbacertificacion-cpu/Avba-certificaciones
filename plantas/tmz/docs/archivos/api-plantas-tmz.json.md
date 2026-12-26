# `api/plantas/tmz.json`

Las reglas de esta planta.

Reglas propias de **TMZ** (Quantum Tamazunchale; cuidado 50): las MISMAS de CDU (lee QR, perfiles SUPERVISOR y AUXILIAR, `puestosAvba`, `puestosConTurno`, `vistaPerfiles`, `omitirTurnoNoche`, `sharepoint`, `fechasMesDia` y toda su `tarjeta`: ficha de la persona, base local, consulta en línea, ruta crítica, AVBA exentas, condiciones, acceso denegado, morado, incidencias eliminables, mochila…) **más los descansos programados de ATC** (no apaga `tarjeta.descansos`), con sus propios números para que una credencial de otra planta nunca se tome por la de otra persona: `nombre` «TMZ», `plantaDelPersonal` «EL CLÉRIGO», `avbaDeLaBase` (el personal de AVBA de la nómina es el de «Personal por empresa», con su mismo QR: cuidado 60), el carnet de ingreso **«TMZ-0001»** (`tarjeta.qr.carnet` y `qr.patron`: el «AVBA-0001» de CDU aquí no se acepta), los IDs del sistema desde el **30001** (`ids.desde`; sin `ids.propios`: no hay un QR aparte para AVBA) y las credenciales temporales **«VIS-0100»** (`tarjeta.temporal.prefijos`: no pueden empezar con TMZ, como el carnet). Cada regla está explicada en `api/plantas/cdu.json`.

**El control documental** (`documental` true, nota `_documental`; perfiles `REVISOR` y `PROVEEDOR`): sólo en TMZ (cuidado 51).

**La misma tableta para la entrada y la salida** (`tarjeta.entradaSalidaAuto` true y `tarjeta.entradaSalidaMin` 5; nota `_entradaSalida`): sólo en TMZ (cuidado 52).

**Se entra con un documento oficial** (`tarjeta.documentoOficial` true; nota `_documentoOficial`): la INE, la licencia o el pasaporte, y el QR de respaldo; sólo en TMZ (cuidado 53).
