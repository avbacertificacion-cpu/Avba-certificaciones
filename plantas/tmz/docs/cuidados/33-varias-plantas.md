# Cuidado 33 · Una misma cuenta que ve varias plantas

**Una misma cuenta del cliente que ve ATC y CDU** (pedido del usuario: «necesito que desde un perfil del cliente… con una misma
cuenta pueda revisar ATC y CDU, que le aparezcan ambas plantas en su perfil… O habría alguna manera de vincular, de habilitar
algunas casillas y decir qué plantas puede ver»; se eligió esto, las casillas, en lugar de crear la misma cuenta en las dos plantas:
así hay una sola contraseña y un solo lugar donde administrarla; `api/CuentasPlantas.php`).

**Quién:** el cliente y el personal de
AVBA (sólo consultan el tablero) y **el administrador de accesos de la planta** (pedido del usuario: «También debe funcionar para
administrador de accesos de planta»); los demás perfiles son de su planta.

**El administrador de la planta** hace en cada planta que
ve lo mismo que en la suya, **con las reglas de esa planta** (en CDU: la base local, «Preparando este equipo», la primera vez que llega
a ese equipo —su menú agrega `?base=1`—; no registra entradas ni salidas; Personal y permisos con SharePoint…), con su propia sesión y
su propia **llave de subida** en cada una (lo que deja en la cola sin señal de CDU sube a CDU, a su nombre); su menú tiene arriba
«Planta ATC · Planta CDU» (`#plantas-sel` de `index.html`) para cambiar de una a otra sin volver a entrar. La revisión cada 10 minutos
también vale para lo que sube con su llave y para `descargar.php`: si en su planta le quitan CDU, la desactivan o cambia su
contraseña, en CDU ya no consulta, no baja nada y su llave deja de servir.

**Cómo se usa:** Administración AVBA crea la cuenta en
una planta (ésa es la suya) y en Cuentas marca «Plantas que puede ver» (la de aquí fija y una casilla por cada otra planta instalada);
se puede marcar o quitar después. El cliente entra con su usuario y su contraseña en cualquiera de las dos: se abre su sesión en las
dos y en su tablero, arriba, «Planta ATC · Planta CDU» cambia de una a otra sin volver a entrar (con el mismo periodo); su menú tiene
un mosaico por planta; «Salir» cierra las dos.

**Cómo funciona:** cada planta sigue con su base y sus cuentas (cuidado 18) y sólo
escribe en la suya; la otra planta, cuando la cuenta entra ahí, le pregunta a la planta de la cuenta (sólo lectura, como
`OTRA_PLANTA`) si la contraseña es la suya, si sigue activa y si puede verla, y hace ahí su **copia** («espejo»: el mismo usuario,
la misma huella de la contraseña, su perfil y su nombre). Esa copia no se administra en esa planta (Cuentas la enseña como «Cuenta de
la planta ATC», sin editar) y su contraseña se cambia en su planta (en la otra, «Mi contraseña» lleva ahí). Cada 10 minutos (con
sesión) y al entrar, la copia le vuelve a preguntar a su planta: si le quitaron la planta, la desactivaron, cambió de perfil o
cambió su contraseña, su sesión de ahí se cierra (y, si ya no puede verla, el inicio de sesión la lleva a su planta). Si la planta
de la cuenta no responde, sigue con lo último que se supo. No se puede marcar una planta donde ya hay otra cuenta con ese usuario
(de esa planta). Sólo en un navegador: en las apps (cada una es de una planta) no salen los botones de planta. Cada planta sigue con
sus datos: el tablero, el Excel y el PDF de CDU son los de CDU. Pruebas: `api_multiplanta_test.mjs` y `multiplanta_pantalla_test.js`
(con `plantas.sh`; el administrador de la planta: su sesión y su llave en las dos, CUENTAS_LISTAR sigue sólo para ADMIN, al
quitarle CDU dejan de servir su sesión, su llave y `descargar.php`; en pantalla, su menú con «Planta ATC · Planta CDU», la base local
de CDU al llegar, la caseta de CDU con sus reglas y Personal y permisos).

**Con más plantas** (el usuario: «porque vamos a agregar más plantas»): nada está amarrado a ATC y CDU: Cuentas
pone una casilla por cada planta instalada (`Planta::otras`), la sesión trae todas las que ve, el tablero pone un botón por planta
(en el teléfono se acomodan en renglones) y su menú un mosaico por planta; las pantallas encuentran la carpeta de una planta que
`js/planta.js` todavía no tiene en su lista (`plantaDe`: «controlaccesos-<clave>», con su nombre en mayúsculas). Se probó una vez
con una tercera planta inventada («TRES», en `/tmp`, sin subirla): el cliente creado en ATC con CDU y TRES entra a las tres, su
tablero ofrece las tres (390 px sin moverse de lado) y «Salir» cierra las tres.

**Agregar una planta** (lo de siempre, cuidado 18):
su archivo `api/plantas/<clave>.json` (al menos su nombre), su carpeta en `matrix.carpeta` de `deploy-control-accesos.yml`, su base
nueva en hPanel e `instalar.php`; y en `js/planta.js`, su renglón en `PLANTAS` (su lector y su app; sin él funciona, con lo de
ATC).

**Lo que no se pudo probar aquí:** el hosting real (las bases en el mismo servidor de MariaDB, como ya lo usa el inicio de
sesión por planta).
