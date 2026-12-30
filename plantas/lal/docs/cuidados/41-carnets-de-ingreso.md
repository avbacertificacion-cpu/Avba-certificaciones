# Cuidado 41 · Los carnets de ingreso desde la plataforma

> **En La Laguna** no se imprime el de quien se dio de baja ni el de la gente de una empresa desactivada (`Personal::sinQr`, también en las etiquetas QR). A una empresa la página le
> dice «Planta La Laguna», no las siglas del cliente.

**Los carnets de ingreso, desde la plataforma** (pedido del usuario: «Necesito que desde la plataforma se puedan generar los
carnets con el diseño que ya manejamos de manera individual, por rango de fechas, por empresa o todos. Esto desde el perfil de
administrador o el administrador de […] plantas. También desde el perfil auxiliar»; `carnets.html`, `Personal::carnetsIngreso`).
**Sólo en CDU** (la planta con carnet de ingreso, `tarjeta.qr.carnet`): en ATC cada quien entra con la credencial del cliente y la
página lo dice. Hasta ahora estos carnets se armaban fuera de la plataforma, con los datos de cada base (fuera del repositorio);
la página dibuja **el mismo carnet** (comparado contra el PDF del 9 de diciembre: mismos logos, banda azul «CARNET DE INGRESO ·
PLANTA CDU», letras, QR de 3.3 cm y número, el mismo reverso, 12 por hoja carta pegados, doble cara por el borde largo).

**Quién:**
Administración AVBA, el administrador de la planta y el auxiliar (también en la vista previa: sólo se arma para imprimir); el
guardia, el cliente y Nómina no.

**De quién:** uno o unos carnets (también de corrido, o **buscándolos por su nombre**: pedido del
usuario, 15/12/2026, «En la impresión de los QRs necesito que la impresión individual también haga una búsqueda por nombre, que
cuando se esté escribiendo un nombre aparezcan las coincidencias»; «🔎 Buscar por nombre», `js/buscar-carnet.js`: mientras se
escribe salen las coincidencias —número, nombre y empresa— y tocar una agrega su número a la lista, con su nombre abajo y «×»
para quitarla; lo mismo en «Unos IDs» de qr.html y «Unos QR» de carnet-avba.html, cada una sólo entre quienes ese perfil puede
imprimir; prueba `buscar_carnet_pantalla_test.js`), **los que entraron a la base unos días**
(la fecha en que la persona entró a la base —`personal.creado`— o **cambió de carnet**: al pasar del ID del sistema a su carnet, o
al cambiarle el ID a mano, `moverDatosDeId` pone esa fecha en ahora, porque necesita su carnet nuevo), una empresa o todos; por
número o por empresa (cada empresa en sus propias hojas, con su nombre en el pie). El personal de AVBA con su QR propio (90001…)
no va: su carnet es el verde (cuidado 38). Una empresa muy larga («… S.A. DE C.V.») pasa a 2 renglones en lugar de salirse.
**Desde dónde:** el menú (Administración y la planta), Personal y permisos («🪪 Imprimir carnets», «🪪 Imprimir su carnet» en la
ventana de cada persona y, en «Últimas cargas de la base», los de quienes entraron ese día), la página del auxiliar y, al terminar
de cargar el Excel con gente nueva, «🪪 Imprimir los carnets de hoy». Prueba: `carnets_ingreso_pantalla_test.js` (con
`plantas.sh`: quién, cada filtro, el cambio de carnet, el diseño, cada QR legible en pantalla y en el PDF a 300 ppp, el reverso
detrás de su frente, por empresa en hojas aparte, el auxiliar en un teléfono de 390 px, el enlace después de cargar y ATC).
**Lo que no se pudo probar aquí:** la impresión real (que la impresora imprima al 100 % y alinee la doble cara: para eso la regla y
las crucecitas).

**Pendiente** (decidir con el usuario): si la fecha debe ser otra (p. ej. la de la inducción) y si hace falta
marcar qué carnets ya se imprimieron.
