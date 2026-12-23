# Cuidado 33 · Una misma cuenta que ve varias plantas

**Una sola cuenta para varias plantas**, con el mismo usuario y la misma contraseña (`api/CuentasPlantas.php`, `js/conexion.js`; quién, las reglas de
seguridad y lo que cada planta da por hecho de las otras: [`conexion/LEEME.md`](../../../../conexion/LEEME.md)). Pedidos del usuario: «necesito que desde un perfil
del cliente… con una misma cuenta pueda revisar ATC y CDU, que le aparezcan ambas plantas en su perfil… habilitar algunas casillas y decir qué plantas puede
ver»; «También debe funcionar para administrador de accesos de planta»; y, al dividir los proyectos (23/12/2026), «los clientes, quienes sí tengan permitido
ver todas las plantas al mismo tiempo, y administradores, que también pueden ir brincando de una planta a otra, tal vez utilizando el mismo usuario y la
misma contraseña».

**Cómo se usa:** en Cuentas de la planta donde vive la cuenta se marca «Plantas que puede ver»: una casilla por cada otra planta instalada y, para
Administración AVBA (que vive en ATC), «Todas las plantas (también las que se agreguen después)». Quien marca sólo puede dar las que él ve. La cuenta entra
una vez y se abre su sesión en todas; arriba de su menú y de su tablero hay un botón por planta (el tablero conserva el periodo) y, si ve varias, cada página
dice en cuál está, también en ATC. «Salir», en cualquier página, sale de todas. En las apps no salen los botones: cada tableta es de una planta.

**Lo de otra persona no se toca:** si en ese navegador otra planta está abierta con la cuenta de alguien más (el guardia, con su caseta en otra pestaña), ni
entrar ni «Salir» le quitan su sesión: sus registros saldrían a nombre de quien entró, y en CDU y TMZ ni se aceptarían. El botón de esa planta lo dice y
pregunta antes de cerrarla (`CA_PLANTA.deOtraPersona`, `cambiarA`).

**En cada planta hace lo mismo que en la suya, con las reglas de esa planta** y con su propia sesión y su propia llave de subida (lo que deja en la cola sin
señal de CDU sube a CDU, a su nombre). La primera vez que llega a una planta con base local en ese equipo, baja la base (`?base=1`).

**Cómo funciona:** cada planta escribe sólo en su base. Cuando la cuenta entra a otra, esa planta le pregunta a su casa (sólo lectura) si la contraseña es la
suya, si sigue activa y si puede verla, y hace ahí su **copia** («espejo»: el usuario, la huella de su contraseña, su perfil y su nombre). La copia no se
administra ahí (Cuentas dice «Cuenta de la planta ATC») ni se le cambia la contraseña («Mi contraseña» lleva a su casa). Al entrar, y cada 10 minutos con
sesión —Administración, cada minuto; y antes de crear cuentas, invitar o dar un enlace o una clave, en ese momento—, le vuelve a preguntar: si le quitaron la
planta, la desactivaron, cambió de perfil o de contraseña, su sesión se cierra (también en `descargar.php`; y la que se estuviera abriendo en ese instante con
la contraseña anterior). Su llave de subida deja de servir sólo si ya no
puede ver la planta o la desactivaron: si nada más cambió su contraseña, lo que guardó sin señal entra igual. Si la casa no contesta, sigue con lo último que
se supo.

**La cuenta de Administración que ya había en la otra planta** (la misma persona, con otra contraseña): Cuentas de ATC pregunta si es la misma; si lo es, se
unen cuando entra ahí con la contraseña de ATC (`unirSiToca`). Conserva su número en esa base, así que lo que registró sigue siendo suyo. Mientras no entre
con ella, la contraseña de allá sigue sirviendo (nadie se queda afuera), salvo que en ATC la desactiven: entonces se une y se apaga al primer intento.

**Una planta que se retira** del hosting: las cuentas que vivían ahí y veían ésta ya no se pueden administrar allá; Cuentas dice «Su planta ya no está
instalada» y sólo entonces deja desactivarlas aquí.

**Una planta nueva** se descubre sola (su carpeta con `config.php` y su archivo de reglas) y se abre con la cuenta que ve todas, sin crear otra.

Pruebas (`bash herramientas/probar.sh conexion`): `api_multiplanta_test.mjs`, `multiplanta_pantalla_test.js` (el cliente y el administrador de la planta),
`api_admin_plantas_test.mjs`, `admin_plantas_pantalla_test.js` (Administración: unirse, quién puede dar qué, lo que no se puede, la planta que nace),
`api_plantas_login_test.mjs` y `plantas_login_pantalla_test.js` (cada quien a la suya).
