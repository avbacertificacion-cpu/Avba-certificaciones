# Los perfiles: qué ve y qué puede cada uno

**Perfiles** (`Auth::ROLES`): **ADMIN** (Administración AVBA: todo, incluidas las cuentas; si su cuenta vive en ATC puede ver todas las plantas y brincar de una a otra con la misma contraseña —cuidado 33—; en CDU, también ve el sistema como cada perfil, sólo para ver: cuidado 23),

**PLANTA** (administrador de accesos de la planta: registros, En planta, PDF, dar salida; con ADMIN, veta a una persona y quita fotografías; **aquí** no registra
entradas, salidas ni credenciales temporales —`SOLO_GUARDIA`; **ADMIN sí las registra, como el guardia: cuidado 56; y la cuenta PLANTA con la casilla «También es la caseta»: cuidado 58**— y da permisos —también de celular, computadora o tablet, radio…— desde «Buscar persona» → «+ Agregar permiso», como el guardia: cuidado 18; **con una misma cuenta puede administrar varias plantas** si Administración se las marca —«Plantas que puede ver»: cuidado 33—; ve **los reportes del turno del servicio médico**, `reportes-medico.html`: cuidado 44; en TMZ, en `documental.html`, **da de alta e invita a las empresas** —con su usuario y su contraseña automáticos—, registra a su personal, sube sus documentos y marca que uno **«sí cumple» sin el archivo**; no los revisa: cuidado 51)

**ACCESOS** (guardia: sólo registra —entradas, salidas, incidencias, observaciones con su revisión, ingresos y salidas con credencial temporal y, donde se usan, la fotografía de la persona la primera vez (`PERSONA_FOTO`; **aquí** no se toman: cuidado 59)—, **autoriza o niega la entrada de una persona (`CASETA_APTO`, cuidado 57)**, ve la lista del turno de todas las cuentas (con su copia en el equipo: `ACCESOS_COPIA`), busca y **valida** a una persona («VALIDAR PERSONA»: si tiene todo para entrar o qué le falta, sin registrar nada —cuidado 40—; sus entradas y salidas de 30 días, cuánto lleva dentro o fuera: `ACCESOS_PERSONA`), consulta la copia de la base (en CDU, con internet, lo de cada persona al servidor: `PERSONA_EN_LINEA`, cuidado 25) y agrega permisos con foto —todos, también en CDU (celular, computadora o tablet, radio, herramienta, mochila…), también desde «Buscar persona» → «+ Agregar permiso»—, cambia o quita la fotografía de una persona y **veta** a una persona (CDU, «Buscar persona»: `PERSONA_FOTO_QUITAR`, `VETO_AGREGAR`; quita sólo los vetos que él puso: `VETO_QUITAR`; cuidado 20); también quita cualquier permiso y cambia su vigencia, en ATC y en CDU (`PERMISO_VIGENCIA`, cuidado 8); en CDU también quita cualquier incidencia —queda anotado quién: cuidado 6—; manda por correo las incidencias de su turno que elige, a los correos del cliente (`INC_CORREO`, cuidado 43); el enrutador le rechaza todo lo demás; puede ser **equipo fijo**: `usuarios.modo` E sólo entradas | S sólo salidas, sin turno; en CDU no: la cuenta sólo lleva su turno y cada tableta lo elige el guardia en la caseta, cuidado 9) **CLIENTE** (el cliente: sólo el tablero —también la pestaña Servicio médico—
y sus descargas; **con una misma cuenta puede ver varias plantas** si Administración se las marca —«Plantas que puede ver», cuidado 33—; en ATC, con la casilla «Puede programar descansos», también programa el día de descanso de cada ID (`descansos.html`, `DESCANSOS_LISTAR`/`DESCANSO_AGREGAR`/`DESCANSO_QUITAR`: cuidado 39); el enrutador le rechaza todo lo demás y `descargar.php` no le da fotos) y **MEDICO** (servicio médico: una cuenta por
médico o enfermera; sólo registra y consulta tomas de tensión arterial, baja la copia de la base y las reglas del lector —en CDU, con internet,
pregunta por cada persona, `PERSONA_EN_LINEA`, y sólo recibe su nombre y su compañía: cuidado 25— y, al terminar su turno, manda su **reporte del turno**
—cuántas TA y la foto de sus hojas: `MED_REPORTE_ENVIAR`, `MED_REPORTE_ARCHIVO`, `MED_REPORTES` (sólo los suyos), `MED_REPORTE_QUITAR`; cuidado 44—; el enrutador le
rechaza todo lo demás y `descargar.php` sólo le da las hojas de sus reportes). **Control de asistencia AVBA** (`Asistencia.php`; del control de
accesos sólo lee en el servidor los registros y la base, para la asistencia automática: cuidado 15): **ASISTENCIA** (pasa lista: asistió / no asistió, hoy o ayer, en sus plantas) y **NOMINA** (administra plantas, colaboradores,
las cuentas de pase de lista, las llegadas por turno, el resumen de la semana con Excel, **los pagos de nómina** —el total de cada persona, sus datos de pago y el comprobante: cuidado 36—, **la plantilla de la semana** —descargarla y cargarla llena: cuidado 35— y, en CDU, **los registros por enlace** —el enlace, revisar, aprobar o no: cuidado 32— y **los carnets del personal de AVBA** para enmicar —cuidado 38—; con la **vista previa** ve la pantalla exactamente como la ve
cada cuenta de pase de lista —ADMIN también la de Nómina—, sin poder cambiar nada; en la planta que pone sus IDs —CDU— también les da su
credencial a los colaboradores que no tienen —`ASIS_CREDENCIAL_NUEVA`— e imprime los QR **sólo de su personal** —`QR_ETIQUETAS`—; la crea ADMIN).
El enrutador les rechaza todo lo demás.

**AUXILIAR** («Auxiliar · carga de la base del personal»; **sólo en CDU**, como el supervisor —`perfiles` de `api/plantas/cdu.json`—; la crea ADMIN en Cuentas; cuidado 30): sólo sube el Excel de la base del personal, imprime los carnets de ingreso (`carnets.html`, cuidado 41; también en PDF y por correo, a los correos del cliente: cuidado 43) y **da permisos de dispositivos electrónicos** —celular, computadora o tablet, radio u otro dispositivo electrónico, uno por uno o con la lista de Excel; ni herramientas ni mochilas; sólo a quien está en la base; quita los suyos de sus primeras 18 horas y no cambia vigencias: cuidado 30— (`cargar-base.html`: el enlace de SharePoint y «Cargar Excel» con su revisión completa, también las ligas y «Es la misma persona» de un carnet detenido —desde el 14/12/2026—; cada carga queda en el historial con su nombre y lo que aprobó), cambia su contraseña y sale; no ve la lista del personal, la caseta, el tablero ni la copia de Drive (en la revisión sí ve nombres, empresas y el color de quien cambia, no se carga o ya no viene), no recibe llave de subida, de `descargar.php` sólo baja el PDF de los carnets de ingreso (cuidado 43), sin la base local; no carga un Excel más viejo que el último, sin fecha o con una fecha posterior a la de ahora, que no sea la base de ingreso o con demasiadas personas nuevas, ni el cambio de alguien a o desde una empresa de AVBA (eso lo carga Administración o la planta); el enrutador le rechaza todo lo demás (`ControlAccesos::esAuxiliar`).

**AVBA** («Personal de AVBA · entradas y salidas»; la crea ADMIN en Cuentas): como el cliente, sólo el tablero de Accesos y sus descargas,
pero **sólo con la gente de AVBA** (`Asistencia::clavesPersonal`: quien tiene una empresa con la palabra `EMPRESA_PROPIA` «AVBA» en la base del
cliente —«AVBA INSPECTIONS», «AVBA ICM»; «AVBAR» no— o su credencial ligada hoy a un colaborador del control de asistencia); sin el servicio
médico; no recibe llave de subida; el enrutador le rechaza todo lo demás (`ControlAccesos::esPersonalAvba`) y `descargar.php` sólo le da
sus reportes (`TABLERO_AVBA_…`).

**DISPOSITIVOS** («Permisos de dispositivos electrónicos»; **en las dos plantas**; la crea ADMIN en Cuentas; cuidado 47): sólo busca a una
persona por su ID (en CDU, el número del carnet) o su nombre y le da o le quita permisos de celular, computadora o tablet, radio u otro
dispositivo electrónico —también los que dio otra cuenta, a cualquier hora—, y ve las fotos de sus permisos (`dispositivos.html`); en ATC también
a un ID que no está en la base; ni herramientas, ni mochilas, ni la vigencia, ni el Excel de permisos; no recibe llave de subida; el enrutador le
rechaza todo lo demás (`ControlAccesos::esDispositivos`) y `descargar.php` sólo le da las fotos de los permisos.

**INDUCCION** («Inducciones · reporte de los cursos»; **en las dos plantas**; la crea ADMIN en Cuentas; cuidado 49): el encargado de dar los
cursos de inducción; sólo manda, de cada día, cuántas personas tomaron la inducción y la foto de las listas (`inducciones.html`), ve y quita
(en 18 h) los suyos; sí recibe llave de subida (lo que se queda en el teléfono sin señal sube a su nombre); el enrutador le rechaza todo lo
demás («Esta cuenta sólo manda el reporte de las inducciones.») y `descargar.php` sólo le da las listas de sus reportes.

**MEDICOQUANTUM** («Servicio médico de Quantum · documentos médicos»; sólo LAL, cuidado [67](cuidados/67-documentos-medicos.md); la crea Administración en Cuentas): valida los documentos médicos del personal de las empresas en
`documental.html` («Por validar» y «Revisados») y es el único que los abre, con lo que se leyó de salud, las sugerencias y su nota. Nada más. Ni AVBA ni la planta ven esos documentos, sólo cómo van.

**REVISOR** («Revisión documental (AVBA)»; **sólo en las plantas con el control documental**: LAL y TMZ —`perfiles` de `api/plantas/lal.json`—; la crea
ADMIN en Cuentas; cuidado 51): revisa los documentos de los contratistas (`documental.html`): los aprueba, los observa o los rechaza con su motivo
(a la empresa le llega el aviso por correo), ve las empresas con su personal y la lista de documentos (sin cambiarla) y sube o corrige un
documento por la empresa; no da de alta empresas ni cuentas; sin llave de subida; el enrutador le rechaza todo lo demás y `descargar.php` sólo
le da las hojas de los documentos.

**PROVEEDOR** («Proveedor · control documental»; **sólo en LAL y TMZ**; cuidado 51): la cuenta de una empresa contratista, **ligada a su empresa**
(`doc_cuentas`); **se crea sola al invitarla** (su usuario sale del nombre de la empresa y le llega por correo con su contraseña) y se cambia sólo en
Control documental (Cuentas no la ofrece y la enseña sin «Editar»): registra a su personal —con nombre y puesto ya descarga su QR— y sube sus
documentos y los de su gente (`proveedor.html`); sólo ve lo de su empresa; sin llave de subida; el enrutador le rechaza todo
lo demás y `descargar.php` sólo le da las hojas de los documentos de su empresa.

**SUPERVISOR** («Supervisor · cursos DC-3»; **ya no hace falta una cuenta por supervisor: entran sin usuario ni contraseña con el enlace especial** que crea Administración en Cuentas —`api/EnlaceSupervisor.php`, cuidado 21—; la cuenta sigue funcionando; **sólo en la planta que lo tiene en su archivo** —`perfiles` de `api/plantas/cdu.json`: CDU; también LAL, donde los cursos son las constancias DC-3 aprobadas en Control documental—, la crea ADMIN
en Cuentas; en ATC el perfil no existe: `Auth::perfilDisponible`): una pantalla con un solo botón muy grande que lee el QR del carnet y enseña los
cursos DC-3 vigentes de la persona (`supervisor.html`), también sin internet; sólo `SESION`, `CAMBIAR_MI_CONTRASENA`, `ACCESOS_TARJETA_REGLAS`,
`CURSOS_CAJA` (su copia: nombre, empresa y cursos, sin permisos ni la salud), `CURSOS_PERSONA` (con internet, los de la persona leída: cuidado 25), `APP_DIAGNOSTICO` y **sus incidencias** (`SUP_INCIDENCIA`, `SUP_INCIDENCIA_QUITAR`: cuidado 24); no registra entradas ni salidas, no recibe llave de subida, el
enrutador le rechaza todo lo demás (`ControlAccesos::esSupervisor`) y `descargar.php` no le da nada. Cada guardia tiene su **turno**
(`usuarios.turno`: D día | N noche | vacío, día y noche según la hora: la cuenta única de TMZ, cuidado 4), que se elige en Cuentas.
