# Cuidado 31 · El QR propio del personal de AVBA

> **En TMZ** el personal de AVBA de la nómina es el de «Personal por empresa», con su mismo QR: ver el [cuidado 60](60-nomina-un-solo-qr.md). Lo de este documento (un QR aparte) no pasa aquí.

**El QR propio del personal de AVBA (CDU): se da de alta en la asistencia y no depende de la base del cliente** (pedido del usuario:
«Necesito que en CDU exista personal AVBA, es decir, que se pueda dar de alta al personal únicamente de AVBA. Se le asigne un QR
automáticamente y funcione para ingresos y egresos, que sea independiente a lo de la base, porque de hecho ya no vamos a utilizar el QR
de la base para AVBA, solo vamos a utilizar el propio para tener un control total de nuestro personal»; respuestas: se da de alta en
**Control de asistencia → Colaboradores**, los carnets del cliente **siguen sirviendo por ahora** y se apagan después con un botón, y
el QR nuevo **empieza de cero** —sin fotografía ni permisos—).

**Sólo en CDU** (regla `ids.propios` de `api/plantas/cdu.json`,
`{"desde": 90001}`: `Planta::ids()['propios']` {desde, hasta 99998 —el 99999 es el código de prueba—} y `Planta::idPropio($clave)`); en
ATC nada cambia (allá el 90001 es un ID cualquiera).

**Los IDs**: del 90001 en adelante, 5 números, nunca se repiten
(`ca_ajustes.ids_propios_ultimo`; `Personal::siguientePropio`); los que pone el sistema (10001…) ya no pueden llegar ahí
(`Personal::idTope`: el de antes del primero propio; `siguienteId` y `maxIdBase` no los cuentan —`sinPropios`—, así el «ID imposible» y el
aviso del tablero no cambian).

**Alta** (`Asistencia::colaboradorGuardar`, Nómina y ADMIN): al agregar un colaborador recibe su QR
(`darQrPropio` → `Personal::agregarPropio`: entra a la tabla `personal` con ese ID, su nombre, la empresa de AVBA que más se repite en la
base —`empresaParaNuevas`, así entra en verde: cuidado 28, y es «Personal de AVBA» en el tablero— y su puesto; su liga en
`asis_credenciales` con origen **«propia»** desde hoy): la caseta, «Buscar persona», la consulta en línea, los permisos (por su ID), su
fotografía y el tablero lo conocen como a cualquiera, y su asistencia se marca sola. El mensaje y `qr_propio` lo dicen; la lista, «QR AVBA
90001» con «Imprimir su QR» (`qr.html?ids=90001`). Cambiarle el nombre o el puesto lo cambia en la base (`Personal::actualizarPropio`; la
liga «propia» no se revisa por el nombre: `estadoDeLigas`); **darlo de baja lo saca de la base** (`Personal::quitarPropio`: la caseta dice
«no está en la base»; sus permisos se quedan) y **al reactivarlo vuelve con su MISMO QR** si sigue libre. «Darles su QR de AVBA»
(`ASIS_CREDENCIAL_NUEVA` en la planta con la regla → `qrPropiosDar`, con el mismo candado: dos a la vez no dan dos) a los colaboradores de
antes; revisar no cambia nada.

**Independiente de la base del cliente**: «Cargar Excel» (a mano, SharePoint, Drive, el auxiliar) no los ve
(`importar`: `$existen` sin el rango; un renglón con un ID del rango no se carga, «es de un QR propio del personal de AVBA»; quien viene
sin carnet con el nombre de alguien de AVBA recibe un ID del sistema: es otra persona para el Excel), Personal y permisos no los cambia,
no los quita ni da uno a mano (`guardar`/`eliminar` → `TXT_PROPIO`; su ficha dice «Es personal de AVBA con su QR propio…» sin Guardar ni
Quitar, `#per-propio`, `propio` de `filaPersona`), «Ligar credenciales» no los propone (`baseDeCredenciales`) y en la ficha del colaborador
no se escriben ni se quitan (`sePuedeLigar`; `ponerCredenciales` y `credenciales_antes` los dejan aparte; el campo es «Carnet del cliente
(opcional)» y arriba «Su QR de AVBA: 90001», `#fc-qr`).

**Ya no se agrega solo** el personal de AVBA de la base del cliente (`traerDeLaBase`
no hace nada con la regla; quien ya se agregó se queda). Nómina imprime **sólo los QR de AVBA** («Imprimir los QR de AVBA»:
`clavesDeColaboradores` sin los carnets del cliente; la etiqueta dice «QR AVBA 90001», `etiquetasQr`; `qr.html`: «N con su QR de AVBA»).
**Los carnets del cliente** del personal de AVBA siguen sirviendo hasta que Nómina o Administración los apagan (`#c-propios` en
Colaboradores: «Apagar los carnets del cliente (N)» con su confirmación, y «Volver a encender»; `ASIS_CARNETS_APAGAR` {apagar} →
`ca_ajustes.asis_carnets_apagados` «fecha|quién», `Asistencia::apagadosInfo`): apagados, `PADRON_CAJA` manda `sustituidos` (carnet del
cliente ligado hoy a un colaborador activo que ya tiene su QR propio → su QR; `Asistencia::sustituidos`; sube la versión de la base al
apagar, al encender y, mientras estén apagados, con cada liga que cambia: `siApagados`) y la caseta (`sustitutoDe`, también sin internet)
**no deja ENTRAR** con ese carnet: ROJO «ESTE CARNET YA NO SIRVE · PERSONAL DE AVBA: USA TU QR DE AVBA (90002)» (`mostrarSustituido`; en la
tableta sola, el panel rojo), sin registrar y sin incidencia; su SALIDA sí se registra. El carnet sigue ligado (lo que contó, contó). Pruebas:
`cdu_asistencia_test.mjs` (alta, «Darles su QR», caseta y asistencia, nombre, baja y reactivar, Personal y permisos, el Excel del cliente,
apagar, los QR de Nómina y ATC sin cambios) y `cdu_asistencia_pantalla_test.js` (Colaboradores, la ficha, «Darle su QR de AVBA», apagar,
qr.html, la caseta con el carnet apagado y con el QR de AVBA, Personal y permisos y ATC).

**Lo que no se pudo probar aquí:** los QR impresos
en la cámara real de las tabletas (son como los del sistema: 5 números, se leen igual).

**Pendiente** (decidir con el usuario): el diseño de
la credencial con su QR de AVBA (hoy la etiqueta de `qr.html`), y si al dar de baja debe salir en rojo en la caseta en lugar de «no está en
la base».
