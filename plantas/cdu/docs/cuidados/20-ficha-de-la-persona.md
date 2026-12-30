# Cuidado 20 · La fotografía, las incidencias y los vetos de cada persona

**La ficha de cada persona: su fotografía, sus incidencias y si está vetada** (pedido del usuario: «Todas las personas deberán de
tener una fotografía. En el primer acceso se les tomará la fotografía para que en los consiguientes se muestre el ingreso y su
fotografía para validar que sí sea esa persona… solo la pide la primera vez cuando el usuario no tiene foto»; «al ingreso muestre
claramente si se registró alguna incidencia… que ya no sea verde de acceso normal, sino… amarillo, como de precaución… o rojo si es
una incidencia mayor, si es que se vetó a la persona… debe también existir la opción de vetar a la persona, negar el acceso»;
`api/Personas.php`, `accesos.html`, `js/lector-qr.js`).

**Sólo en CDU** (regla `tarjeta.fichaPersona` de `api/plantas/cdu.json`,
`Planta::fichaPersona`; en la página, `conFicha`) (pedido del usuario: «en ATC esos cambios no debieron suceder, por eso separamos las plantas»): en ATC la caseta sigue como
antes —no pide ni enseña la fotografía de la persona, una incidencia no pone la pantalla en amarillo, no hay vetos (un veto que haya
quedado en su base ya no se aplica) y la salida va en rojo—; las fotografías que ya se habían tomado en ATC se quedan en su servidor sin
enseñarse. Otra planta lo enciende con la regla, sin tocar código.

**Fotografía:** la caseta la toma la primera vez que pasa la credencial de
alguien **de la base** que no tiene (con los botones, la confirmación pide «Tomar su fotografía» o «Ahora no» y, sin tocarla, se quita
sola —el botón sigue en «Última credencial leída»—; en la lectura continua
con el lector de QR de la página **su foto sale de la misma lectura del QR**: el recuadro va abajo, a la altura del pecho, y la cara
queda arriba, sin tapar (pedido del usuario: «La primera vez que el código QR se lea un poquito más abajo… Cuando lo lee, toma la
fotografía y así ya no le tapamos la cara»), sin otro paso; si acercó el QR frente a la cara (no queda la cara), como antes: la
cámara pasa sola a tomarla, con un óvalo para la cara —le habla a la persona, cuenta 3, 2, 1 y la toma sola; se guarda sola a los
4 s salvo «Repetir»; «Ahora no» la salta—, y con los botones la confirmación pide «Tomar su fotografía»; con la app de la credencial —ATC— la
cámara del teléfono, desde la confirmación, «Última credencial leída» o «Buscar persona»). Va por la misma cola sin señal y se sube
**una sola vez**: una persona tiene una foto vigente; si dos tabletas la toman a la vez se queda la primera. En las siguientes
lecturas sale en grande («Verifica que sea la persona»), en «Última credencial leída», en «Buscar persona» y, en la lectura continua
de la página, a pantalla completa y lo más grande posible (sin la cámara en vivo), para comparar (cuidado 9, «La tableta sola»). Administración, la planta y el guardia la quitan si se tomó mal (se vuelve a pedir; el guardia y la caseta también la cambian ahí mismo, «📷 Cambiar la fotografía»: se toma la nueva y entonces se quita la anterior), desde «Buscar persona» de la caseta, **tocando un registro en la lista del turno** («Este registro»: su fotografía registrada junto a la de esa lectura y «🗑 Quitar su fotografía»; pedido del usuario: «al seleccionar algún ingreso pueda eliminar la fotografía para que al volver a escanear el QR pida nuevamente la fotografía… para hacerlo más ágil») o desde la ventana de la persona en «Personal y permisos» (pedido del usuario: «al buscar a una persona y seleccionarla, permita eliminar la fotografía que tiene, y la próxima vez que vuelva a escanear, iniciar el proceso desde cero»: ahí se ve su foto en grande, con «Quitar la fotografía»).

**Las fotos de un día omitido** (pruebas: «personas que no corresponden con el ID ingresaron y se tomaron fotos») tampoco cuentan: al omitir el día (`omitidos.html`) dejan de enseñarse en todas las tabletas en menos de un minuto y la caseta se las vuelve a tomar; volver a contar el día las regresa (salvo a quien ya se le tomó otra). Lo registrado ese día también deja de verse en las listas de todas las tabletas, con la foto de cada lectura (la que se queda en el teléfono), incluso lo que una tableta registre esta noche dentro del periodo omitido. La regla `fotoPersona` `false`
(en `api/accesos-tarjeta.json` o sólo en una planta) deja de pedirla, sin tocar código. No es la foto de la credencial (ésa
nunca sale del teléfono: cuidado 7).

**Incidencias:** cada teléfono tiene las de todas las casetas del último año (como las
observaciones, sólo lo que le falta cada minuto, y sirve sin señal) y en cada lectura de esa persona la pantalla va en **amarillo**
con «TIENE UNA INCIDENCIA», qué pasó, cuándo y quién (hasta 3); también «Última credencial leída» y el panel de la lectura continua.
**Modificar un veto** (30/12/2026; pedido del usuario: «Imagina que yo le puse 2 o 3 años… Pero me arrepentí y solo le voy a poner unos días… que pueda entrar al veto de esa persona o a una sección donde me aparezcan todos los vetos
y pueda modificar esas fechas… y que ya después solito el sistema los libere»): «Modificar el veto» en la persona y «Modificar» en cada renglón de «Personas vetadas», que ahora siempre se ve y se abre directo con el mosaico **«Vetos»**
del menú (`accesos.html#vetos`; Administración y la planta). Los días, de un toque («2 días» son hoy y mañana), una fecha o sin fecha. Lo puede modificar quien lo puede quitar. `VETO_EDITAR` guarda lo que decía antes en `personal_vetos_cambios`
(quién y cuándo) y ese número entra en `vetos_v`: sin eso las tabletas seguían con la fecha de antes. «Hasta» es el **último día que no entra**; al siguiente entra solo, también en una tableta sin internet (la fecha viaja con la copia).
Uno que ya se levantó no se revive: se veta otra vez.

**Vetos:** Administración, la planta y **el guardia** (desde el 14/12/2026; pedido del usuario: «El guardia también debe poder vetar
a una persona en esa misma pantalla de búsqueda»; el equipo fijo no) vetan desde «Buscar persona» (motivo obligatorio; «hasta»
opcional: sin fecha, hasta que se quite; el veto queda a nombre de la cuenta que lo puso) y lo quitan ahí mismo (queda el historial
con quién y por qué): Administración y la planta, cualquiera; el guardia, sólo los que él puso (`Personas::puedeQuitarVeto`; el de
otra cuenta responde «Ese veto lo puso …»); la tarjeta «Personas vetadas» (Administración y la planta) los lista. Todas las
tabletas lo saben en menos de un minuto. Al leer la credencial de alguien vetado en una **ENTRADA**, la pantalla se pone en **rojo**
«ACCESO NEGADO» con su foto y el motivo, **su entrada no se registra** y el intento queda como incidencia «Intentó entrar estando
vetado» (una vez cada 2 min por persona); su **SALIDA** sí se registra, en rojo con el veto a la vista. Si un teléfono sin señal
(sin el veto) lo deja entrar, el servidor lo registra (ya entró) y responde `vetado`: el teléfono lo avisa.

**Colores:** entrada
normal verde, salida normal **azul** (antes roja: el rojo quedó para el veto), con incidencias amarillo, vetada rojo.

**La ENTRADA
de quien tiene una incidencia, en MORADO** (pedido del usuario: «a las personas que se les haya detectado una incidencia real, no
observación, se muestre en color morado, toda la pantalla en color morado, para que se dé como constancia de que incurrió en algo.
Eso solo en la entrada, y preferentemente muestre un sonido diferente»; regla `tarjeta.incidenciaMorado`, sólo CDU): toda la
pantalla morada (con los botones y en la tableta sola), con su propio sonido —tres tonos que bajan, más graves y largos— y una
vibración más larga; entra y se registra. Cuentan las incidencias de la caseta y las del supervisor del último año (las mismas que
antes la ponían en amarillo); no las observaciones ni el intento de entrar sin IMSS o SUA. El rojo gana (vetada, sin su ruta
crítica: no entra); el morado gana al amarillo (los requisitos, las observaciones y los permisos siguen en sus recuadros). La SALIDA
sigue como antes. El panel de la app de ATC no tiene morado (en ATC no hay incidencias a la vista). Quitar la incidencia (Buscar
persona, Administración) quita el morado. Prueba: `incidencia_morado_pantalla_test.js`.

**Lo que no se
pudo probar aquí:** la foto con la cámara real (luz, distancia a la cara) y, en ATC con la app, la cámara del teléfono desde la
página; el panel de la app de ATC en la lectura continua no enseña la foto (es de la app: sólo dice «Falta su fotografía» en un
renglón, y la incidencia y el veto en renglones con el panel en amarillo o rojo).

**Pendiente:** verlos en el tablero y su Excel.
