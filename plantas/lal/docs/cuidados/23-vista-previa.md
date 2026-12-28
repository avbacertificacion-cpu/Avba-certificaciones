# Cuidado 23 · Administración ve el sistema como cada perfil, sólo para ver

**Vista previa de los perfiles: Administración AVBA ve el sistema como cada perfil, sólo para ver** (pedido del usuario: «en planta CDU, en
el perfil de [Administración AVBA], se pueda visualizar cómo queda el perfil del guardia, cómo queda el perfil del encargado de planta, y así con todos los
perfiles que existen, para tener una idea cada que hagamos una modificación, desde ese mismo perfil poder acceder a todos»; `api/VistaPrevia.php`,
`perfiles.html`, `js/vista-previa.js`).

**Sólo en CDU** (regla `vistaPerfiles` de `api/plantas/cdu.json`, `Planta::vistaPerfiles`): en ATC el menú
no cambia y el servidor no lo permite (la vista previa del control de asistencia sigue igual en las dos).

**Cómo se usa:** menú de Administración
→ «Ver como otro perfil» → cada perfil de la planta (guardia de caseta, administrador de la planta, cliente, personal de AVBA, servicio médico,
pase de lista, Nómina y supervisor) con lo que ve y sus cuentas; se elige la cuenta (o, si el perfil no tiene ninguna, se ve con una **cuenta de
ejemplo**) y **esa pestaña** se abre exactamente como la ve esa cuenta: su pantalla de inicio, sus botones, lo que su perfil le deja ver y lo que
le rechaza (el servidor responde como ella, con las reglas de su perfil). Se puede navegar como esa cuenta por todas sus pantallas. Un marco
ámbar con «👁 VISTA PREVIA · <PERFIL>» arriba lo dice siempre y el botón 👁 (abajo a la izquierda) da «Ver otro perfil» y «Salir de la vista
previa».

**Sólo para ver:** el servidor sólo contesta consultas (los reportes sólo se generan); cualquier registro, marca, permiso, foto o
cambio responde «Vista previa: aquí sólo se ve…» y la página ni lo manda. Se pueden tocar sus botones —p. ej. la caseta del guardia enseña
«ENTRADA REGISTRADA»— pero nada llega al servidor.

**La sesión de Administración no se toca:** «Salir» de esa cuenta sólo termina la vista
previa; lo que esas pantallas guardan en el equipo (la copia de la base, la cola sin señal, cómo registra la tableta…) se guarda aparte, en esa
pestaña, y se borra al salir: no se mezcla con lo de la tableta ni con lo de Administración. Otra pestaña del mismo navegador sigue siendo
Administración. La base local de fotografías (cuidado 22) se comparte: es la misma de la planta. Pruebas: `api_vista_previa_test.mjs` y
`vista_previa_pantalla_test.js` (los 8 perfiles, una ENTRADA que no se registra, «Salir» que no cierra la sesión y ATC sin cambios).

**Lo que
no se pudo probar aquí:** en una tableta real (la cámara en la vista previa del guardia funciona igual que en su caseta; si se toma la
fotografía de una persona la primera vez, no se sube, pero ese equipo la enseña hasta 15 min como si la tuviera).
