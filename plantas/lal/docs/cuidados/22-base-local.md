# Cuidado 22 · La base local: se descarga al iniciar sesión

**La base local: se descarga al iniciar sesión y las consultas se hacen en el equipo** (pedido del usuario: «al iniciar sesión se debe
descargar una base de datos local para que las consultas sean rápidas y no dependamos del internet»; `js/base-local.js`).

**Sólo en CDU**
(regla `tarjeta.baseLocal` de `api/plantas/cdu.json`, `Planta::baseLocal`; el inicio de sesión responde `base_local`) (pedido del usuario: «en ATC esos cambios no debieron suceder, por eso separamos las plantas»):
en ATC se entra directo a la pantalla, sin «Preparando este equipo», y la caseta baja la base al abrir, como antes (las fotos de los
permisos se piden al servidor). Al entrar con
una cuenta que consulta personas (caseta, Administración, la planta y el servicio médico), antes de su pantalla sale **«Preparando este
equipo»** con su avance: **1) la base del personal** (nombres, empresas, permisos y requisitos de ingreso), **2) los avisos** (observaciones,
incidencias del último año, personas vetadas, quién tiene fotografía y lo último de cada quien: si entró o salió) y **3) las fotografías**
(miniaturas) de las personas y de los equipos con permiso. Son las mismas copias que ya usaba la caseta (cuidados 8, 16 y 20), ahora
completas desde que se entra, más las fotos, que antes se pedían a internet en cada lectura: ahora salen del equipo, al momento y sin señal
(la foto en grande, con señal, sigue siendo la completa del servidor). Después **cada minuto baja sólo lo que cambió** (como siempre) y las
fotos nuevas se bajan solas. Otra cuenta en el mismo equipo no vuelve a bajar lo que ya está (es de la planta, no de la cuenta; no se borra
al cerrar sesión). Con muchas fotos y poca señal no se espera de más: con la base y los avisos ya se puede continuar y las fotos siguen en la
caseta. Si no se puede bajar, lo dice y deja reintentar (o seguir con la copia que ya tenía). Desde la otra planta (cuidado 18) se baja en su
primera página (`?base=1`).

**El supervisor** (CDU, cuidado 21) baja sólo su propia copia, aparte: los cursos de cada persona (`ca_cursos`, sin
permisos ni la salud), sin avisos ni fotos. Lo que NO está en el equipo: el historial de más de 36 h de cada persona (Buscar persona lo pide al servidor con
señal; sin señal, lo de las últimas 36 h). Medida estimada: una miniatura (la del servidor: hasta 300 px, calidad 68) pesa unos 10–20 KB, así que 1,300 personas
con foto son ~15–25 MB la primera vez en cada equipo; después, sólo las nuevas. **Se piden poco a poco, a lo más 6 por segundo** en cada equipo
(`CADA_FOTO_MS`; mil fotos, unos 3 minutos, que siguen solas en la caseta): el hosting sólo acepta 20 conexiones nuevas por segundo a la base de datos
entre todos los equipos y todas las plantas, y un equipo nuevo se las acababa a los demás (23/12/2026: 13,000 rechazos en un mes; `api/helpers.php`). Prueba: `base_local_pantalla_test.js` (entra, baja, y sin
internet: nombres, permisos con sus fotos, incidencias, vetos, observaciones y «Buscar persona» con la foto del equipo).

**Lo que no se pudo
probar aquí:** el tiempo real de la primera descarga con la base y las fotos completas en la red de la planta, y que iPhone/Safari conserve
las fotos (puede borrar lo guardado de un sitio que no se usa en 7 días; al iniciar sesión se vuelve a bajar).

**Con internet, lo de cada
persona ya no sale de esta copia sino del servidor** (la consulta en línea, cuidado 25): la base local queda para cuando no hay internet,
para las listas y para lo que el servidor no contesta a tiempo.

**De cuándo es la copia, con su día** (LAL, 30/12/2026; `BASE_AL_DIA` en `ca_accesos_al_dia`, `textoAlDia`, `copiaVieja`). Sólo decía la hora: con el internet caído desde ayer, «al día a las 09:10» parecía de hace un rato, y quien fue negado o
dado de baja desde entonces sale en verde. Dice «al día ayer a las 09:10» o «al día el mar 05/01 a las 09:10», y en rojo —en la página y en el resultado de la cámara— si tiene más de 3 horas. Se guarda en el equipo: también sirve si la
caseta se abre sin internet (cuidado 9). «Al día» es cuando la base ya bajó, no cuando se supo que había otra.
