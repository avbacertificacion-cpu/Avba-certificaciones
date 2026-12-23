# Cuidado 35 · La plantilla de la semana, local o foráneo, apoyo e Infonavit

**La plantilla de la semana: una semana contada a mano se carga desde un Excel** (pedido del usuario: «Esta semana que pasó ya
la contabilicé, pero no se hizo con control de acceso. Es decir, no se hizo con el QR. Mándame alguna manera de que yo pueda
descargar un Excel y ponga los días laborados y tú me ayudes cargando esto de la semana que ya pasó. También las faltas y todo lo
que concierne. Esto porque me vas a ayudar a generar la nómina o el cálculo de nómina»; respuestas: por día sólo «asistió» o
«falta» —«es paro, tenemos semana corrida de 7 días»—, la semana de pago de **domingo a sábado** («La nómina es de domingo a
sábado»; primero dijo de lunes a domingo) y, por semana, **bonos o descuentos**; `api/Asistencia.php` —`plantilla`, `semanaCargar`—, `asistencia.html` —pestaña Semana—). Sirve en todas las plantas
(es el control de asistencia, el mismo código).

**Cómo se usa:** Control de asistencia → Semana → elige la semana (la fecha de
arriba —empieza en domingo—; «‹ Anterior» lleva a la pasada) y la planta → «📥 Descargar plantilla» (de domingo a sábado): un Excel con un renglón por colaborador (los
activos, también los que se dieron de alta después de esa semana), un día por columna con lo que el sistema ya sabe (A o F) y las
celdas para llenar en amarillo (los días con una lista para elegir A o F), «Días laborados» y «Faltas» que se cuentan solos, y
Bonos, Descuentos (en pesos) y Concepto. Se llena (en blanco: no cambia nada; 0 quita el bono o el descuento) y «📤 Cargar la
semana llena»: antes de guardar dice qué cambia de cada quien, con cuántos días laborados y faltas le quedan, y lo que no se
entiende («X», un monto con letras, un renglón que no es de nadie) en rojo con su renglón; «Cargar a la semana» lo guarda y
abre esa semana.

**Qué queda:** cada día que cambia es una marca a mano (como el pase de lista, con «(plantilla de la semana)» y
la hora en que se cargó: el historial del Excel de la semana lo dice) que gana a lo que haya registrado la caseta (una F donde la
caseta registró su entrada se avisa en la revisión y queda «para revisar» en la semana); los bonos y descuentos se guardan por
semana (`asis_montos`, el último cuenta) y salen en la semana (pantalla y Excel).

**Seguridad:** sólo Nómina y Administración
AVBA; cada renglón va por su Clave (el número interno del colaborador) y su nombre tiene que coincidir (si alguien mueve renglones
o pega a otra persona, ese renglón no se carga); una plantilla de la otra planta no se carga.

**Para la nómina:** con la semana
cargada, los días laborados, las faltas, los bonos y los descuentos de cada quien ya están en el sistema; el cálculo del pago
(con el Infonavit) sigue pendiente: falta el Excel del cliente con sus fórmulas. Pruebas: `api_asistencia_plantilla_test.mjs` y
`asistencia_plantilla_pantalla_test.js`.

**Lo que no se pudo probar aquí:** abrir y guardar la plantilla en Excel de Microsoft
(se probó con LibreOffice y openpyxl: abre, la lista A/F está y las fórmulas calculan) y en el teléfono (Excel o Google Sheets
del celular pueden no enseñar la lista para elegir; se escribe A o F igual).

**Pendiente** (decidir con el usuario): si hacen
falta horas extra o días festivos trabajados (hoy no: «sólo eso»).
**Local o foráneo y el apoyo** (pedido del usuario: «También necesito poner si son locales o foráneos, porque ahí aplica diferente el
monto de apoyo»; respuestas: **fijo de cada persona**, el apoyo **por día laborado** y **los locales no reciben apoyo**; el monto lo
pone Nómina en la pantalla): cada colaborador es local (si no se dice nada) o foráneo —en su ficha de Colaboradores, al aprobar su
registro por enlace o en la columna «Local o foráneo» de la plantilla; queda quién lo cambió—; en la pestaña Semana, «Apoyo a
foráneos: $… por día laborado» con «Cambiar el monto»: vale desde la semana que se ve (su domingo) en adelante y las semanas
anteriores se quedan con el que tenían; la semana calcula el **apoyo** de cada foráneo (sus días laborados × el monto; la columna
«Apoyo» y el total arriba) y lo trae su Excel; la plantilla lo calcula sola mientras se llena. Pruebas: las mismas de la plantilla y
las del registro (`api_registro_test.mjs`, `registro_pantalla_test.js`).

**Pendiente**: si el apoyo debe contar los días de descanso
o sólo los trabajados (hoy, los días con A).
**Infonavit y otro descuento** (pedido del usuario: «en el perfil de colaboradores debe especificarse si cuenta con Infonavit o con
algún otro descuento. Si habilitamos la pestaña de Infonavit, nos permita ingresar algún monto. Todavía no lo tengo claro, pero que sí
exista el botón de Infonavit»): en la ficha de cada colaborador, «🏠 Tiene Infonavit» (al encenderlo, «Monto del descuento de
Infonavit ($)», opcional) y «➖ Otro descuento» (¿de qué es? —obligatorio— y su monto, opcional); son **fijos de cada persona** y
**se restan cada semana en los pagos de nómina** (respuesta del usuario: «Sí, cada semana»; cuidado 36; sin monto no se resta nada y
su tarjeta lo avisa). Tabla
`asis_descuentos` (nace completa; cuenta el último renglón de cada colaborador, nada se borra: queda quién y cuándo —la ficha dice
«Último cambio: …»—; `descuentosFijos`, `leerDescuentos` —lo que no viene se queda; apagado, su monto no se guarda—, `ponerDescuentos`
—sólo si cambia—, `descuentosDeFila`); `ASIS_COLABORADOR_GUARDAR` acepta `infonavit`, `infonavit_monto`, `otro_descuento`,
`otro_concepto`, `otro_monto` (montos como «$1,250.50»; vacío: sin monto; negativo o con letras, error) y `ASIS_COLABORADORES` y
`ASIS_SEMANA` los responden (con `descuentos_cambio` y, en la semana, `totales.infonavit` y `totales.otro_descuento`). Se ven en la
lista de Colaboradores y en la semana (etiquetas «Infonavit $850.50» y «Descuento: …», y arriba «Con Infonavit»), y el Excel de la
semana trae «Infonavit», «Infonavit ($)», «Otro descuento» y «Otro descuento ($)» si alguien de la hoja tiene. La plantilla no los trae
(es para cargar la semana). Pruebas: las de la plantilla.

**Pendiente** (lo dirá el usuario): si el Infonavit debe calcularse (porcentaje
o factor) en lugar de un monto fijo por semana, y si hace falta su número de crédito.
