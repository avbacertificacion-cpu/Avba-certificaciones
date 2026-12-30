# Cuidado 32 · El registro del personal de AVBA por enlace

> **En TMZ** el personal de AVBA de la nómina es el de «Personal por empresa», con su mismo QR: ver el [cuidado 60](60-nomina-un-solo-qr.md). El formulario no pregunta por el QR ni aparta uno: a quien es nuevo se le da al aprobarlo y lo ve en ese mismo enlace.

**El registro del personal de AVBA por enlace: cada quien manda sus datos y su QR sirve cuando Nómina lo aprueba** (pedido del usuario:
«genérame un apartado donde yo le pueda compartir este link al personal de AVBA y ellos llenen sus datos. Y ahí mismo al guardar, el
sistema los asocie con un QR. Eso para que cada persona suba sus datos como nombre completo, tipo sanguíneo, altura, peso, alguna
identificación oficial y el medio de pago, que pongan su clave interbancaria y a nombre de quién está la cuenta»; respuestas: el QR
funciona en la caseta **hasta que Nómina apruebe** y **sólo en CDU**; `registro.html`, `api/RegistroAvba.php`).

**Sólo en CDU** (la planta
con el QR propio, cuidado 31): en ATC no existe y Control de asistencia no tiene la pestaña.

**Cómo se usa:** Nómina (o Administración
AVBA) crea el enlace en Control de asistencia → Registros (con su QR) y lo manda por WhatsApp; cada quien lo abre en su teléfono, sin
cuenta, y llena en 5 pasos su nombre completo (y si ya tiene QR de AVBA, su número), su tipo de sangre, altura y peso, la foto de su
identificación oficial (INE o licencia: frente y reverso; pasaporte u otra: el frente), su CLABE interbancaria (se revisa con su dígito
de control al escribirla y dice el banco) y a nombre de quién está la cuenta, y acepta el aviso de privacidad. Al guardar, **quien no
tiene QR recibe su número y lo ve** (con «Guardar imagen de mi QR»), **pero en la caseta no sirve todavía**: el número sólo queda
apartado (nunca se le da a nadie más) y no entra a la base del personal.

**Por qué la aprobación:** el enlace circula por WhatsApp,
cualquiera que lo tenga puede mandar un registro y el personal de AVBA entra en verde aunque le falte el IMSS o el SUA (cuidado 28);
además alguien podría escribir el nombre de un compañero para cambiarle su cuenta bancaria. Nada entra solo: cada registro llega «Por
revisar» y Nómina dice **quién es** —alguien que ya está en Colaboradores (conserva su QR; si no tenía, recibe el apartado; si su cuenta
cambia, se avisa con los últimos 4 números de las dos) o **nuevo** (se da de alta en Colaboradores, en la planta que se elija, con el QR
apartado: desde ese momento sirve en la caseta y su asistencia se marca sola)— y **su puesto, de una lista desplegable obligatoria**
(pedido del usuario: «En la lista desplegable para el personal de AVBA debe aparecer control de acceso, supervisores de seguridad,
paramédicos y punto de hidratación. Antes de aprobar, me debe aparecer esa lista desplegable y poder seleccionar»; regla `puestosAvba` de
`api/plantas/cdu.json`: «Control de acceso», «Supervisores de seguridad», «Paramédicos», «Punto de hidratación», se cambian ahí sin tocar
código): sin elegirlo no se aprueba (la lista en rojo; el servidor tampoco lo acepta, `REG_APROBAR` con un puesto que no es de la lista
responde «Elige su puesto en la lista desplegable…»), también si ya era colaborador (ya elegido si su puesto es de la lista; si no, el
elegido le cambia el puesto en Colaboradores y en la base); queda guardado en mayúsculas sin acentos («PARAMEDICOS»); el campo «Puesto» de
la ficha del colaborador los sugiere (`datalist`) — o **no lo aprueba** con un motivo (se borran las fotos
de su identificación y sus datos de salud y de la cuenta). La persona ve en su teléfono cómo va («En revisión», «Aprobado: tu QR ya
sirve en la caseta» o «No se aprobó» con el motivo): el teléfono guarda sólo su nombre, su QR y una clave para preguntar, nunca la CLABE.
**Quién ve qué:** las fotos de la identificación y la CLABE completa sólo Nómina y Administración AVBA (`descargar.php`; los demás perfiles
reciben 403 o 404); en las listas, la cuenta sólo con sus últimos 4 números. Las fotos viven en `uploads/accesos/registro/` (cerrada al
acceso directo).

**Para que nadie llene la lista:** a lo más 40 registros por hora y 300 por revisar; «Cambiar el enlace» deja el anterior
sin servir (cómo va cada registro se sigue viendo). La vista previa de los perfiles y la de la asistencia sólo ven (no aprueban ni cambian
el enlace). Pruebas: `api_registro_test.mjs` (ATC sin nada, quién lo maneja, el enlace, lo que se revisa, el QR apartado que no sirve,
el mismo envío dos veces, cómo va, las fotos sólo para Nómina y ADMIN, aprobar nuevo y como alguien que ya está, el cambio de cuenta, no
aprobar, alguien de baja, la vista previa, el tope por hora y cambiar el enlace) y `registro_pantalla_test.js` (Nómina crea el enlace; en un
teléfono de 390 px sin sesión se llena, se revisa la CLABE, sin el reverso de la INE o sin aceptar el aviso no se manda, sale su QR 90001
«Todavía no sirve», el teléfono no guarda la CLABE; Nómina lo aprueba como nuevo y en el teléfono sale «Aprobado»; Colaboradores con su
registro; otro no aprobado con su motivo; el enlace anterior ya no sirve; ATC sin la pestaña).

**Lo que no se pudo probar aquí:** la cámara
y la galería de los teléfonos reales (iPhone convierte sus fotos a JPEG al elegirlas), «Guardar imagen de mi QR» en iPhone (si no la
guarda, la página dice que se tome captura) y la red de la planta con fotos grandes.

**Pendiente** (decidir con el usuario): el texto
formal del aviso de privacidad de AVBA (hoy uno breve: para qué se usan los datos y quién los ve), si la nómina debe usar la CLABE de aquí
(cuando se haga, pendiente 46) y si el tipo de sangre debe verse en la caseta.
