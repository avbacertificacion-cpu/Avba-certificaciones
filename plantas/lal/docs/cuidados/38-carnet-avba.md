# Cuidado 38 · El carnet del personal de AVBA para enmicar

> **En TMZ** el personal de AVBA de la nómina es el de «Personal por empresa», con su mismo QR: ver el [cuidado 60](60-nomina-un-solo-qr.md). Por eso aquí no hay carnet verde.

**El carnet del personal de AVBA para enmicar, desde la plataforma** (pedido del usuario, con el PDF de los carnets de ingreso de los
contratistas: «Este es el diseño que manejamos para los QRs. Necesito que me lo mejores para el personal de AVBA y que se pueda generar
desde la propia plataforma»; `carnet-avba.html`, `Asistencia::carnets`).

**Sólo en CDU** (la planta con el QR propio, cuidado 31): en
ATC el personal de AVBA usa la credencial del cliente y la página lo dice.

**Quién:** Nómina y Administración AVBA (Control de asistencia
→ Colaboradores: «🪪 Imprimir carnets», o «🪪 Su carnet» en el renglón de cada quien; también «Imprimir su carnet» al aprobar un registro
por enlace); el administrador de la planta, no.

**Lo mismo que el carnet de ingreso** (que hasta ahora se armaba fuera de la plataforma,
con los datos de cada base): el mismo tamaño (4.8 × 7.96 cm; con 3 mm de mica alrededor, el de una INE), 12 por hoja carta pegados (un
corte separa dos), frente y reverso a doble cara volteando por el borde largo (cada reverso justo detrás de su frente), las marcas y
las líneas de corte punteadas, las crucecitas para revisar la doble cara, «Esta raya mide 5 cm» y los logos de AVBA y Quantum Energía.
**Lo que lo mejora para el personal de AVBA:** la banda **verde «PERSONAL AVBA»** (la de los contratistas es azul: se distingue de lejos),
**sin foto** (pedido del usuario, 14/12/2026: «El carnet de AVBA sin foto»; la primera versión llevaba la que tomó la caseta: ya no se
pide ni se manda), su nombre en grande, **su puesto**, **su tipo de sangre** («SANGRE O+», del registro por
enlace que aprobó Nómina; útil en una emergencia) y, si se pide, **su turno** (apagado al empezar: si le cambian el turno, el carnet ya
no estaría al día); abajo **su QR de AVBA** («AVBA 90001»: el que la caseta lee al entrar y al salir y con el que se marca su
asistencia); el reverso, las reglas («…así se registra tu asistencia»).

**Cómo se imprime:** «Preparar los carnets» arma las hojas en
la pantalla y «🖨 Imprimir» abre la ventana de impresión del navegador (carta, escala 100 %, doble cara por el borde largo, gráficos de
fondo; o «Guardar como PDF»); las letras (Inter y JetBrains Mono, licencia libre SIL OFL) y los logos son de la propia carpeta, así el
carnet sale igual en cualquier computadora y la impresora las recibe como letra normal.

**Probado aquí** (personas inventadas): cada QR
se lee con su número en la pantalla y en el PDF impreso (también como lo vería una cámara), cada reverso queda detrás de su frente con su
número, el PDF sale tamaño carta con las letras dentro, y en un teléfono de 390 px nada se sale de lado. Prueba:
`carnet_avba_pantalla_test.js`.

**Lo que no se pudo probar aquí:** la impresión real en la impresora de la oficina (que imprima al 100 %
y alinee la doble cara: para eso son la regla y las crucecitas).

**Pendiente** (decidir con el usuario): si el
carnet de ingreso de los contratistas también debe armarse desde la plataforma (el mismo dibujo, con la empresa en lugar del puesto).
