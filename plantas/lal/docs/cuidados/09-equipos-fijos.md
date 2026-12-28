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
