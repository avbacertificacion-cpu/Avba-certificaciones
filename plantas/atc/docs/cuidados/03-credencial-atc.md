# Cuidado 3 · La credencial impresa de ATC (ID, nombre, rayas de la impresora) y cómo la lee la app

**La credencial de acceso real** es vertical:

**ID** en un recuadro azul (5 dígitos con
ceros a la izquierda, **único por persona: es la llave** de entradas, salidas y en
planta; se compara sin ceros, «00287» = «287»), **NOMBRE** en uno o dos renglones,
EMPRESA, CARGO, **NSS de 11 dígitos (nunca es el ID)**, TIPO DE SANGRE, ALERGIAS y
abajo «CREDENCIAL DE ACCESO». El lector ya está ajustado a ese formato.
**Credenciales con rayas de la impresora** (rayas blancas verticales que cruzan el recuadro
del ID y parten etiquetas: «N OMBRE», «N SS»). Las rayas están siempre en el mismo lugar de la
credencial y, como los números del ID son de ancho fijo (todos miden lo mismo, también el «1»), caen en
las mismas celdas en todas: en dos fotos de credenciales reales, la 1.ª raya en la celda 2 (a 43 % de
su ancho: atraviesa el «0» o queda pegada al tallo del «1») y la 2.ª en la celda 5 (a 54–57 %: cruza el
último número); medido desde la «I» de «ID:», la 1.ª celda empieza a ~2.5 alturas de la letra y cada
celda mide ~0.66. Todavía no se usa esa posición para decidir (falta saber qué tan exactas son las
cajas que da el teléfono); hoy se decide por la forma, el texto, la base y el nombre. Con la regla
`digitosId` (5) el lector junta los pedazos del número («0 0287», «0028 7») y quita lo que
sobra: **1) por su forma**: la app manda la caja de cada carácter (`Text.Symbol` →
`AnalizadorTarjeta.Simbolo`, en `Linea.simbolos`); la raya es mucho más delgada que cualquier
número (menos de la mitad de ancho; un «1» impreso mide cerca de ¾), sirve igual para cualquier
ID y decide sin base (`rayasPorForma`); una raya delgada que completa 5 caracteres ocupa el
lugar de un número que no se leyó: no es el ID. **2) sin la forma**, por lo que se leyó: «|»
casi siempre es la raya, «I»/«l» casi, un «1» pegado a otro «1» o al final más que uno suelto
(costos en `codigoDelId`). **3)** si quedan dos números posibles (`DUDA`), decide la base
(`ids`) sólo si **una sola** opción está en ella y es de las más probables (si la más probable
no está, puede ser alguien que aún no está en la base: no se le confunde con otra persona);
sin base, no adivina.

**Nunca toma un pedazo** (sería otra persona). El número con la raya
encima se lee como la letra o el signo al que se parece («0» → «C», «Ø», «¢»; «4» → «A»;
«5» → «$»; «7» → «T»), y la etiqueta también con la raya pegada («I|D:», «IID:», «ID|:»).
`RayasSimulacionTest` lo prueba con miles de lecturas de IDs inventados, con las rayas como las de
la impresora real y en cualquier lugar: con la forma, todas bien y nunca otro ID; sin la forma,
sin base nunca otro ID (no adivina) y con la base a quien está en ella nunca se le confunde (sólo a
alguien que aún no está, muy rara vez). Se confirma con 3 lecturas iguales entre las últimas 10 imágenes (tolera las
borrosas) y, si no se distingue, la cámara dice qué lee en el recuadro («En el recuadro leo
«…»»: `Lectura.enRecuadro`). Se probó también quitar las rayas de la imagen antes de leer: a la
escala de la cámara frontal dañaba el «3» y no se usa. «N SS» partida no se toma como «N.»
de número. La página además corrige con la base una lectura de la app anterior con un dígito
de más (`corregirConBase`). La app nueva responde `rayas: true` en `disponible()`.
**El nombre desempata el ID** (app 118+, `nombres: true` y `base: true` en `disponible()`): la base del cliente
tiene casi todos los números seguidos, así que si una raya deja dos opciones (p. ej. la raya del último dígito
leída como «1»), las dos están en la base y la base sola no decide. La página manda al lector `ids` (sólo los de
números) y `nombres` (el de cada ID, mismo orden; `Reglas.ponerNombres`; **sólo a la app de la regla `nombresDesde`**, 129:
`conNombresLector` en `accesos.html`, `VERSION_APP` en `medico.html`; ver el final de este cuidado); en la lectura continua, si la base cambia
con la cámara abierta, se la vuelve a mandar (`LectorTarjeta.base`, `baseAlLector`). El nombre se compara
**completo y letra por letra** (`tira`: sin espacios ni acentos, así que «JO RGE» o «VILLA RREAL», partidos por la
raya, no importan; un nombre a medias, como sólo el primer renglón, no decide). `porNombre` se queda con la opción
cuyo nombre en la base es casi igual (1 letra distinta; 2 desde 16 letras) si la siguiente difiere al menos 2 más.
**Estricto** (`Dudas.estricto`: la persona verdadera podría no estar entre las opciones —falta un dígito por un
reflejo y se prueban los de la base con los demás, o una opción dudosa no está en la base—): el nombre debe ser
exactamente el de esa opción y el de nadie más de la base.

**La raya tapa un número** (`cualquierDigito`: una raya
delgada o un «|» en el lugar de un número): puede ser cualquier dígito; con los nombres de la base ya no se supone
«1», sólo el nombre lo dice y sin él no se adivina (sin nombres, como antes). Lo que decidió la base se **rechaza**
si el nombre leído completo es exactamente el de otra persona de la base o no cabe en el de ese ID (`cabeEn`: hasta
2 letras distintas, o una de cada 4, porque las rayas también meten o quitan letras). Entre imágenes
(`Estabilizador` con `Reglas`) el nombre de otra imagen sólo cuenta si esa imagen leyó el mismo número en duda
(`huella`; la lectura que decidió el nombre lleva su duda, así confirma las demás imágenes de la misma credencial):
en la lectura continua, el de la persona anterior no decide el de la siguiente.

**El nombre exacto corrige un ID
mal leído** (`quienSeLlamaCasi`, `compatible`): si el nombre completo (3 palabras o más) es exactamente el de una
sola persona de la base (o igual sin las letras I y L, que la raya mete o borra) y lo leído en el recuadro puede
ser su ID (quitando la raya, poniendo un dígito que tapó el reflejo o cambiando uno leído como letra: «0120 1»,
«0120Z» → 01204), es ella; si lo leído es el ID de **otra persona de la base**, no se adivina (si no está en la
base, se queda: puede ser alguien nuevo que se llama igual). La etiqueta también se reconoce con la D leída como
cero («I0:», «10:», «1O:»): antes ese 0 entraba al número y salía otra persona.

**El nombre confirma el ID**
(`Estabilizador`, app 119+): una raya puede dejar LIMPIO el número de otra persona («00283» leído «00128»); un ID de la
base se confirma con 3 lecturas si junto con él se leyó su nombre (`esSuNombre`: completo, cabe en el suyo y trae 60 % de
sus letras), nunca si se leyó un nombre completo que no es el suyo (y ninguno que sí: `faltaNombre`, la cámara pide «deja
ver el NOMBRE o toca Escribir ID»), y sin un nombre que diga nada, con 2 lecturas más (`SIN_NOMBRE_EXTRA`). Medido con la
base real del cliente (sólo en la carpeta de trabajo, nunca en el repositorio), en el patrón de la foto sin la forma de
cada carácter: personas de la base leídas como otra, de 5,004 a 112 de 74,910.

**Homónimos**: `porNombre` no decide si
alguien más de toda la base se llama igual o casi igual (la base del cliente trae 27 pares con el mismo nombre). Un número
leído limpio (sus 5 dígitos, sin raya ni letras) que no está en la base no se cambia por el de quien se llama igual (puede
ser alguien nuevo).

**Nombres «APELLIDOS, NOMBRE»** (así vienen 106 en la base del cliente): se comparan también en el
orden de la credencial (`nombresAlt`) y la coma impresa no estorba (`renglonDeNombre`).

**Con la forma**, una raya delgada
nunca se queda como número (`quitar`): si además se perdió un número, no se adivina. En la foto de una credencial real
los números midieron lo mismo (letra de ancho fijo) y las rayas cruzaban siempre las celdas 2 y 5: falta confirmarlo con
más fotos antes de usarlo (con una segunda foto coincidió). Las rayas también cruzan el nombre y parten letras en
trazos delgados («JUAN» → «JUAII»): el nombre se compara también sin las letras I y L (`distanciaNombre`). Si el ID se escribe a
mano, el registro guarda en su nota, tal cual (`textoLibre`, con las rayas «|», «¢»…), qué veía la cámara («ID
escrito a mano · la cámara leía «…»»: `leido` del plugin). `RayasSimulacionTest` lo mide con nombres inventados y
la base 1–1253, como la del cliente: por credencial (hasta 12 imágenes), sin la forma de cada carácter y con la
raya siempre en el mismo lugar, de 474 a 521–535 de 600 bien y de ~10 a 0–1 mal (sólo personas que aún no están
en la base); al azar, de 578 a 591–592 y de 10 a 0.
**El ID se lee sólo dentro del recuadro azul** (app 126, `RecuadroId.java`, sin Android; pedido del usuario: «el
escáner sólo se centraría en identificar lo mejor posible el ID… el ID se encuentra en el mismo lugar»). Antes el ID
se buscaba por texto en toda la imagen: si «ID:» no se leía, cualquier número de 5 dígitos de la credencial (un pedazo
del NSS: cinco de sus once dígitos) pasaba por el ID, y los 5 dígitos ocupaban pocos píxeles. Ahora, en cada imagen:
`buscar` encuentra el recuadro por su COLOR (azul saturado, comparado con el rojo y el verde, no por el brillo) en una
copia reducida (~320 px de ancho): manchas 4-conexas, se juntan los pedazos en que una raya blanca lo parte, y el
recuadro es la mancha ancha (aspecto 2.5–9) y llena entre 45 y 92 % (los números blancos le quitan parte; una franja
azul lisa —una camisa— no; los letreros azul marino del mismo color los cruzan rayas diagonales y quedan en pedazos o
poco llenos). `conMargen` + `sinRotar` recortan de la imagen acostada de la cámara; `preparar` amplía (`escalaPara`:
hasta ×4, para un recuadro de ~140 px de alto), invierte (texto blanco → negro), pone en blanco lo de fuera del
recuadro (`mascaraDelRecuadro`: lo azul cerrado y lo que queda entre lo azul por columnas y filas, así los números y
la forma ladeada se respetan), estira el contraste y **quita las rayas** (`rayas`: columnas oscuras en las franjas de
arriba y de abajo del texto, cada franja aparte y emparejadas por si la credencial sale ladeada; `rellenar` con lo de
los lados). Ese recorte va a ML Kit aparte (`analizar` en la Activity: `recorteDelRecuadro`, las dos tareas a la vez,
`alLeer` junta los renglones con las cajas regresadas a la imagen completa) y sus renglones llegan con `Linea.recuadro`:
**el ID sale sólo de ellos** (`paraId` en `analizar`), con o sin la etiqueta «ID:» legible; sin el recorte (no se vio
el recuadro), lo que está debajo de la etiqueta «NOMBRE» no es el ID. Medido con 4 fotos reales (sólo en la carpeta de
trabajo): el recuadro se encuentra en las 4 en 1–13 ms, también reducidas a 480 px y borrosas, y las rayas caen al
55 % y al 82 % de su ancho en todas (`RecuadroIdTest` lo prueba con credenciales dibujadas, borrosas y ladeadas). Lo
que no se puede probar aquí: qué lee ML Kit del recorte en la tableta (sólo en un teléfono).

**Una letra en el número**
(`convertido` en `codigoDelId`: el 0 con la raya encima leído «G» vale 6: «0G41O», 06410 por 00416) sólo vale si así el ID está
en la base; con la base y sin estar en ella, no se adivina (null: se vuelve a leer).

**Un número imposible**
(`Reglas.imposible`: más alto que el último ID de la base + `MARGEN_NUEVOS` 300) nunca se confirma (la cámara dice que
no existe). Simulación con nombres tras el cambio: credencial completa, de 556–586 de 600 bien y 0 mal.
**La 126 dejó de responder en todas las tabletas** (el usuario: «al iniciar el escaneo… no responde… con la cámara abierta lo sigue
mandando continuamente»): convertía CADA imagen de la cámara a mapa de bits completo (`ImageProxy.toBitmap`, 1920×1080 → 8 MB) más
las copias reducida, recortada y ampliada: más de 100 MB por segundo de memoria nueva, y la recolección de basura dejaba al hilo
principal sin responder.

**Desde la 128** (la compilación 127 falló por la red de GitHub y nunca se publicó) el recuadro se
busca leyendo los planos YUV (`RecuadroId.Yuv.argb`: BT.601 de rango
limitado, los pasos de fila y de píxel de cada plano, U y V entrelazados o no; `reducida` con un búfer reutilizado y `region` sólo
del recuadro con su margen, ya derechos: `xAcostada`/`yAcostada` para 0, 90, 180 y 270 grados) y la foto de la credencial sigue
siendo a lo más una por segundo (`jpeg(ImageProxy)`). `RecuadroIdTest` lo prueba con planos armados desde las credenciales dibujadas
(también acostadas y con U y V entrelazados). Qué estaba haciendo la app cuando se traba ya queda anotado (`Vigilante.java`,
`diagnostico.html`): si vuelve a pasar, el reporte dice en qué parte del código estaba el hilo principal.
**Con la 128 siguió** (el usuario: «el error continúa»; también pasaba con la 124): la causa de fondo era la **base completa del
cliente** (1,307 personas, cargada esos días). Al abrir la cámara la app indexaba todos los nombres (`ponerNombres`) y comparaba cada
imagen contra todos ellos (`porNombre`, `casiDeOtra`), todo en el hilo de la pantalla: con el intérprete (como una tableta recién
abierta), ~1.2 s al abrir y hasta 230 ms por imagen en una computadora, varias veces más en una tableta.

**Arreglo inmediato:** la
página sólo le manda los nombres a la app de la regla `nombresDesde` (129); a las anteriores, sólo los IDs (basta cerrar y abrir la
app; el servidor sigue validando el ID con el nombre leído).

**Desde la 129** todo lo que analiza una imagen corre en el hilo del
análisis (`procesar`, `paraEntregar`; la pantalla sólo recibe un `Paso` y lo pinta en `aplicar`). La base se prepara ahí antes de
la primera imagen, y también la que llega con la cámara abierta (`cambiarBase`). La imagen se cierra al terminar de analizarla, así
nunca se juntan imágenes. Un error al analizar una imagen queda en el diagnóstico (`anotarFalla`, sin su mensaje) y la cámara sigue.
La comparación de nombres también es más rápida: `distanciaBase` usa la tira sin I/L de la base, calculada una vez (`sinILDe`);
`sinCeros`, `tira` y `sinIL` ya no usan expresiones regulares; y ya no se revisa cada nombre de la base con `nombreValido` (era el 80 % de
la carga y no se usaba). Medido con la base real (sólo en local): abrir la cámara bajó de ~1,170 a 162 ms con el intérprete (45 ms
normal) y cada imagen, en el peor caso, de 232 a 60 ms; las pruebas y la simulación dan lo mismo. La pantalla de la 129 se compiló
aquí contra el Android real (el jar de Robolectric) con sustitutos de CameraX, ML Kit y Capacitor (Google Maven no es accesible);
el usuario la probó en una tableta («ya funciona») y quedó anunciada (`appMinima` 129). Si una versión nueva se trabara, subir
`nombresDesde` la deja leer sólo con los IDs.
