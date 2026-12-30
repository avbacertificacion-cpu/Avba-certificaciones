# `descargar.php`

Fotos, PDF, Excel y comprobantes, sólo con sesión y con una lista blanca por perfil.

Fotos de credenciales, PDF y reportes del tablero, sólo con sesión (la cuenta de otra planta que ve ésta —cuidado 33—, mientras su planta la siga dejando: `CuentasPlantas::sigueValiendo`; el guardia, sólo sus fotos; el cliente, sólo los reportes del tablero; el personal de AVBA, sólo los suyos, `TABLERO_AVBA_…`; NOMINA, sólo el Excel de la semana de asistencia (y su plantilla, `ASISTENCIA_PLANTILLA_…`: cuidado 35; y el reporte semanal de pagos, `ASISTENCIA_PAGOS_…`: cuidado 36), los comprobantes de los pagos de nómina (`tipo=pago_comprobante&id=N`, también ADMIN; `PagosNomina::rutaComprobante`: cuidado 36) y, en CDU, la identificación de un registro por enlace (`tipo=registro_id&id=N&lado=f|r`, también ADMIN; `RegistroAvba::rutaIdentificacion`: cuidado 32); MEDICO, sólo las hojas de sus reportes del turno —cuidado 44—; ASISTENCIA y SUPERVISOR, nada). ADMIN y PLANTA, también las copias de la base que llegaron de Drive (`tipo=drive&id=N`; cuidado 19). La **fotografía de cada persona** (`tipo=persona_foto&id=N[&m=1]`: la caseta, ADMIN y PLANTA —el servicio médico no: su lista blanca sólo trae `med_reporte`—; cuidado 20). La foto de una incidencia (`tipo=incidencia_foto`): ADMIN y PLANTA; la caseta, las suyas y la evidencia que tomó un supervisor (cuidado 24).

**Lista blanca por perfil** (`$tiposDe`: ADMIN, PLANTA y ACCESOS todos los tipos —después cada uno revisa lo suyo—, CLIENTE y AVBA `reporte`, NOMINA `asistencia` y `registro_id`, AUXILIAR `carnets`, MEDICO `med_reporte`, DISPOSITIVOS `permiso_foto`, INDUCCION `ind_reporte` —las listas de sus reportes, cuidado 49—): un perfil que no está no baja NADA; el auxiliar (CDU), sólo el PDF de los carnets de ingreso (cuidado 30); el de permisos de dispositivos, sólo las fotos de los permisos —el pase y el equipo—, como la caseta (cuidado 47; lo demás: «Esta cuenta sólo ve las fotos de los permisos.»).

**El PDF de los carnets de ingreso** (`tipo=carnets&f=CARNETS_<fecha>_<hex>.pdf`, el de `CARNETS_PDF`: ADMIN, PLANTA y AUXILIAR —`Correo::mandaCarnets`—; `CarnetsPdf::ruta` valida el nombre; se abre en el navegador como `Carnets_de_ingreso_CDU_<fecha>.pdf`; cuidado 43).

**Las hojas del reporte del turno del servicio médico** (`tipo=med_reporte&id=<hoja>[&m=1]`: la foto o el PDF, o su miniatura; ADMIN y PLANTA, cualquiera; MEDICO —en su lista blanca: `'MEDICO' => ['med_reporte']`, lo único que baja—, las de sus reportes; los demás, 404; `ReportesMedico::rutaArchivo`, se abre en el navegador como `REPORTE_MEDICO_<fecha>_<DIA|NOCHE>_<n>.<ext>`; cuidado 44).

**Las hojas del control documental** (`tipo=doc_hoja&id=N[&m=1]`, TMZ; cuidado 51): ADMIN y REVISOR, cualquiera; PROVEEDOR, las de su empresa (`Documental::rutaHoja`; en su lista blanca sólo `doc_hoja`).

**La llave de cada hoja** (LAL, cuidado 72): `tipo=doc_hoja&id=N&k=…` abre sólo esa hoja y muere al salir de la sesión (`Documental::sesionDeHoja`); con ella no se entra a nada más. Las hojas no se guardan en el navegador (`private, no-store`).

**La dirección no lleva la sesión** (30/12/2026, cuidado 72): las páginas mandan `token=` con la llave de `js/llave-descarga.js` (`sesionDeLlave`). La sesión sola todavía se acepta, por las páginas que quedaron abiertas desde antes: no volver a ponerla.
