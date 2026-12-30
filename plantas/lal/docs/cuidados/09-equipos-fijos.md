# Cuidado 9 · Lectura continua, equipos fijos y la tableta sola

**Equipos fijos (lectura continua):** el acceso tiene **4 equipos fijos** y **el guardia
elige en cada equipo** si está en la ENTRADA o en la SALIDA (tarjeta «Lectura continua»
de `accesos.html`, para cualquier guardia con la app nueva): la cámara queda abierta y
cada credencial se registra sola **con su cuenta y su turno**. El equipo recuerda la
elección (`ca_accesos_carril`): si la app se reinicia vuelve a leer solo; al salir de la
cámara a propósito (evento `cerrado`) se olvida y se vuelve a elegir. En la cámara, «Escribir
ID» registra una credencial que no se lee (`manual`) sin cerrarla. Sus botones
ENTRADA/SALIDA/INCIDENCIA siguen. Opcional: una cuenta de modo **E**/**S** (Cuentas,
«Siempre ENTRADA/SALIDA») no elige, abre sola su tipo, no tiene turno (va por el **reloj**)
y el servidor rechaza el otro tipo (`MODO_FIJO`). Cada `lectura` se registra (misma cola
sin señal) salvo si esa persona ya se registró **del mismo tipo** en ese equipo hace menos
de `repetirSeg` (120 s, en `api/accesos-tarjeta.json`): «YA REGISTRADA» en amarillo (sólo cuenta lo de esa cuenta: la lista trae lo de todas las tabletas). A la
app le manda `mostrar` (verde entrada, azul salida, amarillo con observación —en la app anterior—, permiso vencido o ID
fuera de la base). La app vieja (sin `continuo`) pide instalar la nueva y deja los botones.
**En CDU lo decide el guardia en cada tableta** (regla `tarjeta.modoEquipo`; pedido del usuario: «Esta opción se deberá poder cambiar aún cuando ya se inició sesión, eso lo decide el guardia»): «Cómo registra este equipo» (Normal, Siempre ENTRADA o Siempre SALIDA) se cambia en la caseta ya con la sesión abierta y cada tableta recuerda el suyo, aunque entre otra cuenta.

**Cuentas ya no lo pide** (pedido del usuario: «que ya no pida el cómo registra, que sea decisión del guardia desde su perfil»): la cuenta del guardia sólo lleva su turno, el servidor no guarda «Cómo registra» y al editar una cuenta de antes que lo tenía se le quita; una tableta que nunca eligió y entró con una de esas cuentas de antes se queda como estaba (lo guarda como suyo) y una nueva empieza en Normal. Una tableta «Siempre…» funciona como el equipo fijo y lo que registra va con el turno del reloj (el servidor usa el `modo_equipo` de cada lectura). Para quitar «Siempre…» se pide la contraseña del guardia, así nadie que pase por la tableta sola lo cambia; sin internet no se puede quitar. ATC no cambia: lo decide la cuenta.
**La tableta sola** (CDU, lector de QR de la página; pedido del usuario: «entrada continua para que cuando la tablet se quede sola,
ellos mismos puedan ir haciendo su registro. Es tomar QR, tomar la foto, y las nuevas veces que intenten ingresar, muestre la
primera foto que se le tomó para que la persona pueda hacer el comparativo. Toda la pantalla debe aparecer en verde si está
autorizado, en amarillo si tenemos alguna observación, o en rojo si está vetado»): con una cuenta «Siempre ENTRADA» la cámara se
abre sola; cada persona pasa su QR y **toda la pantalla** se pone verde (registrada), amarillo (cualquier cosa que ver:
observación, incidencia, requisito vencido, permiso vencido, fuera de la base) o rojo (vetada: «ACCESO NEGADO», no se
registra), con **sólo la foto registrada, lo más grande posible**, para comparar (pedido del usuario: «solo la fotografía tomada en el primer ingreso en grande… lo más grande posible, para que la comparación sea sencilla»; antes iba junto a la cámara en vivo); la primera vez **su foto sale de la misma
lectura del QR**: el recuadro va abajo, a la altura del pecho, y la cara queda arriba, sin tapar (si acercó el QR frente a la cara,
la cámara la toma sola tras contar 3, 2, 1; «Repetir» o «Ahora no»). Si alguien sale de la cámara, **al minuto vuelve a leer sola**
(sólo con el lector de QR de la página, CDU: en ATC el equipo fijo sigue como siempre, «Toca el botón para que el equipo vuelva a leer
solo»).
Con la app de ATC (su lector nativo) el panel sigue siendo el de la app.

## La tableta que vive abierta (LAL, 30/12/2026)

La caseta de La Laguna es una sola tableta que se queda días con la cámara abierta. Se revisó así, de un día para otro, sin internet y con la hora mal puesta; de ahí salieron estas reglas. **Lo que se ve es la cámara:**
cualquier aviso que salga sólo en la página de atrás no lo ve nadie.

**La sesión se alarga sola mientras se usa** (`api/index.php`, `ACCESOS_ALERTAS_16H`; `sesionViva` en `accesos.html`). Duraba 12 horas desde que se entró: quien inició a las 06:30 la tenía vencida justo cuando llegaba la noche. La
cámara seguía abierta y decidiendo con la copia que tenía: dejaba pasar a quien se acababa de negar y negaba a quien se acababa de aprobar, y las entradas seguían subiendo (con la llave de subida), así que todo parecía normal. Con la
consulta de cada minuto, si le quedan menos de 11 horas se alarga a 12: sólo las cuentas de la caseta. Si de verdad se cierra (le cambian la contraseña), se cierra la cámara, se ve «Tu sesión venció · Iniciar sesión» y no se vuelve a
abrir sola mientras eso esté a la vista (`sesionVencida`, `sinSesion`); a mano, sólo sin internet, donde no hay cómo iniciar sesión. Con el wifi conectado pero sin internet el navegador dice que hay línea: se le pregunta al sitio (`haySitio`).
La lectura que va en camino cuando el servidor cierra la sesión no se registra: nadie vería el resultado.

**Los avisos se ven encima de la cámara** (`.toast`; los de error, 10 segundos, y si llegan dos casi juntos se ven los dos). El «Entrada guardada · Deshacer» de cada lectura no sale ahí: es de quien pasa, no del guardia.

**La hora de la tableta** (`revisarReloj`, `LECTOR.aviso`). De ella salen los vencimientos, el turno y si es entrada o salida. Con la fecha atrasada entraban personas con documentos vencidos. Si difiere más de 5 minutos de la del
servidor, un letrero arriba de la cámara y de la página hasta que se corrija. El servidor no guarda una hora a más de 10 minutos en el futuro: pone la suya (`ControlAccesos::horaCapturada`). Una atrasada sí la acepta, hasta 30 días: así llega lo
que se registró sin internet. Más vieja es la fecha de fábrica de una tableta que se quedó sin batería (2015): también pone la suya, porque ese registro no aparecía en ningún día.

**Sin internet no hay quién diga la hora**, pero si marca una anterior a la última vez que se puso al día la base, está mal (`relojAtras`): así regresa una tableta que se quedó sin batería en un corte de luz. Se ve el mismo letrero. Los
vencimientos, los vetos y los descansos se revisan con `hoyReq()`: la fecha de la planta o, por lo menos, el día en que se puso al día la base. Y lo que se registra se manda con la hora de la planta (`DESFASE`) o, si no se sabe, sin hora: el
servidor pone la de cuando llega (`horaDe`). También el intento de quien no pudo entrar y las observaciones; la incidencia que alguien anota con otra hora («¿Cuándo pasó?») se queda como la escribió.

**Si el equipo no puede guardar** (memoria llena o dañada; `guardarRegistro`, `mandarDirecto`, `noSeGuardo`), el registro se manda directo al servidor. Si tampoco se puede, pantalla roja «NO SE GUARDÓ: AVISA AL GUARDIA» y esa lectura no
cuenta: su siguiente QR vuelve a ser lo mismo. Antes salía verde y se perdía. Si lo que no cabe es la base, se avisa y no se anota como «al día» (`guardarPadron`).
Si el sistema cierra el almacén del navegador con la página abierta (un iPad que se duerme, poca memoria), se abre otra vez y se repite (`tx`, `soltarDb`): se quedaba así hasta recargarla. Si no abre, se vuelve a intentar con el siguiente registro y cada 20 segundos.

**Abre sin internet** ([`sw-caseta.js`](../archivos/sw-caseta.md)). La base y la cola ya vivían en el equipo, pero la página no: reiniciada en un corte de luz, la tableta enseñaba el error del navegador. La dirección que hay que dejar abierta
(o en la pantalla de inicio) es **…/controlaccesos-lal/accesos.html**: el menú y el inicio de sesión no abren sin internet. Con la sesión de siempre no se pide entrar otra vez.

**Se entera sola de lo que se publica** (`revisarVersion`, `intentarRecarga`). Cada 10 minutos lee `publicado.json`; si la huella no es la de la página, se recarga: con internet, con la pantalla encendida, sin nada por enviar, sin una ventana abierta y sin que nadie
la haya tocado ni pasado un QR en 2 minutos. La cámara vuelve sola (hay que darle el permiso de la cámara «siempre», no «sólo esta vez»; si el navegador la fuera a preguntar otra vez, no se recarga hasta que alguien la cierre) y el tono
sigue sonando. A media publicación («en camino») no hace nada. Por cada versión se recarga a lo más 3 veces, con media hora entre una y otra, y 12 al día en total (`ca_accesos_recarga`), para que nunca se quede dando vueltas.

**Si se abrió a medias, lo vuelve a intentar sola** (`otraVez`, arriba de `accesos.html`). Al recargarse sola no hay nadie enfrente: si la señal fallaba justo entonces (un programa que no llegó, la página cortada) se quedaba en «no terminó de abrir»
sin leer ningún QR. Con su copia guardada casi nunca pasa: `sw-caseta.js` espera la página COMPLETA y, si no llega, abre con la copia; un programa que falte sale de la copia sólo si es de esa misma
versión. Si aun así queda a medias, lo intenta a los 20 segundos, al minuto y luego cada 5 minutos, si nadie la toca (a la segunda, con la copia); nunca con el sitio caído y sin copia, que dejaría la pantalla de error del navegador.
Si la señal es lenta y la página sólo tardó, al terminar se quita el aviso y ya no se vuelve a abrir (`CA_ARRANCO`): se recargaba con la cámara leyendo.

Pruebas: `api_caseta_firme_test.mjs`, `caseta_a_medias_pantalla_test.js`, `caseta_corta_pantalla_test.js`, `caseta_avisos_pantalla_test.js`, `caseta_quien_pantalla_test.js`, `caseta_sin_internet_pantalla_test.js`. **No se pudo probar aquí:** la tableta de verdad (su cámara, cuánto guarda Android de la página
si se queda sin espacio) ni un iPhone.
