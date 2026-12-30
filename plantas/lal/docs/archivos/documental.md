# `documental.html`

El control documental de AVBA: por revisar, empresas, lista e invitaciones.

**El control documental de AVBA** (ADMIN, REVISOR y PLANTA; TMZ; cuidado 51): «Por revisar» (ADMIN y REVISOR), «Empresas», «Documentos que se piden» (sólo ADMIN la cambia) e «Invitaciones» (ADMIN y PLANTA) (`ca_doc_tab`).

**«Por revisar»** (`#cola`, `[data-rev]`; se pone al día cada minuto): el panel `#rev` a pantalla completa con sus hojas en grande (`#rev-hojas`; la foto se abre en el visor de `js/documental.js`, ‹ › y Esc; el PDF, «Abrir el PDF»), de quién es (`#rev-quien`: empresa, persona con su CURP, la vigencia y lo que escribió la empresa) y «Al aprobar» (`#rv-fecha`, `#rv-vence`, `#rv-aprobar`), `#rv-observar` y `#rv-rechazar` con el motivo (`#rv-motivos` de un toque, `#rv-motivo`, `#rv-confirmar`); después sigue el siguiente (‹ ›).

**«Empresas»** (`#emp-q`, `#emp-lista`; «+ Nueva empresa» `#b-emp-nueva`, ADMIN y PLANTA: «¿Quién sube sus documentos?», la empresa —se le crea su cuenta y le llega por correo— o «Yo, por ella»): la ficha `#ficha` con sus datos (`#b-emp-editar`), la dirección del portal (`#f-url`), sus cuentas (`#f-cuentas`: «Nueva contraseña», «Desactivar», «+ Otra cuenta» —`#cta-v`—; sólo ADMIN) y sus documentos y personal (`#f-doc`, `js/documental.js`: la revisión también los sube o corrige por la empresa).

**«Documentos que se piden»** (`#tipos-E`, `#tipos-P`; sólo ADMIN los cambia —`#tipos-herr`—): ↑ ↓, «Editar», «Ya no pedir»/«Volver a pedir», «+ Agregar documento» (`#tipo-v`: de la empresa o de cada persona, la actividad con su lista, la vigencia con los días —`#t-presets`—, las hojas, el aviso y qué traer) y, con la lista vacía, «Agregar la lista típica» (`#b-tipicos`). Sin la regla, «En esta planta no está el control documental». Prueba: `documental_pantalla_test.js`.

**«Invitaciones»** (`#t-inv`, `#p-inv`; ADMIN y PLANTA): «Invitar a una empresa» (`#f-inv`: el correo y el nombre de la empresa, y una nota) y la ventana con su acceso (`#acc-v`: la dirección, el usuario y la contraseña, con «Copiar» y «Mandar por WhatsApp»; sólo se ve ahí, una vez); la lista (`#inv-lista`) con cómo va cada una, «Reenviar» (contraseña nueva) y «Cancelar». En la ficha, «✉ Mandarle su acceso» (`#f-acceso`) y, a ADMIN y PLANTA, **«✔ Sí cumple»** en cada documento o de todo lo que falta (`#ic-v`, «✔ Marcar que cumple», «Quitar las marcas»).

**«🤖 Lectura automática»** (`#ia-c`, sólo ADMIN: cómo va, y `#b-ia` lleva a `gemini.html`, donde se configura), la etiqueta de cada documento de la fila (`chipIa`: «Todo cuadra», «Hay algo que revisar», «Algo no está bien»), lo que encontró junto a las hojas (`#rev-ia`: cada hallazgo, lo que dice el documento, «Usar» su fecha y «Leer otra vez»); lo que llegó sin leerse se lee al abrir la fila (`leerPendientes`). Pruebas: `documental_invitacion_pantalla_test.js`, `documental_planta_pantalla_test.js`, `documental_ia_pantalla_test.js`.

**En LAL**, `documental.html#invitaciones` abre directo esa pestaña (el aviso del menú con la base vacía, y `base-empresas.html`; cuidado 61). El texto de «Copiar todo» y de WhatsApp dice «La Laguna (Gómez Palacio, Durango)» (`planta` de la respuesta).

**Cómo se ve** (LAL, cuidado 62):

- **La portada**, con tres cifras (`#cifras`): empresas al día, personas que pueden entrar hoy y «revisados por ti hoy» (para el administrador de la planta, «documentos por revisar»). Salen de lo que la página ya
  pide para las pestañas; sólo se vuelve a pedir `DOC_EMPRESAS` al cerrar la revisión si se decidió algo. Si no se pudo leer sale «—».
- **Las pestañas** llevan su número en grande; `data-n` es cuántas ve cada quien. En «Empresas», cada tarjeta trae el anillo de sus documentos, la barra de su gente que puede entrar y lo que falta: por revisar,
  por corregir y por subir. La ficha tiene sus dos anillos en `#f-avance`.
- **La revisión** (`#rev`): las hojas sobre blanco; en pantallas de más de 820 px de ancho y 560 de alto la decisión (`.rev-decide`) queda fija abajo. El motivo se pinta en ámbar al observar y en rojo al
  rechazar. Si cambia la altura de `.rev-decide`, ajusta el `scroll-margin-bottom` de los botones de `.rev-datos`: evita que queden debajo de ella al usar el teclado.

- **El personal en el documento** (cuidado 64): `#rev-personal`, junto a la lectura, lo pinta `DOC.htmlPersonal(d, true)`; al aprobar con alguien fuera se pregunta con su nombre. En el tipo, `#t-lista` («¿Trae los
  nombres del personal?») sólo sale en los de la empresa.
- **La subcontratación** (cuidado 65): `#f-sub` en la ficha (`pintarSub`): quién la contrató, con lo que le falta, y a quiénes subcontrató; «+ Empresa subcontratada» abre el alta con `#e-padre` ya puesto. En «Invitaciones», `#i-padre`.

**Lo de la revisión de punta a punta** (30/12/2026, cuidado 72): el buscador de la fila (`#cola-q`, sin acentos), «Revisar» desde la ficha (`revisarUno`), regresar un aprobado (`abrirRegresar`, `#reg-v`), las preguntas en una ventana propia (`preguntar`,
`#preg-v`, por encima de las demás) y los motivos de un toque (`chipsMotivo`). Al cambiar de documento los botones se encienden 800 ms después: un doble clic aprobaba el siguiente. «Vale hasta» también sale en los documentos que valen por días, para
acortarlo. El PDF se ve dentro de la revisión en pantallas de más de 820 px. Al regresar de una ficha, la lista queda donde estaba. Las ventanas se abren y se cierran con `abrirV`/`cerrarV`; `salirV` es la salida con «atrás», Esc o tocando afuera: no cierra
si hay algo escrito (`conAlgo`), ni la revisión con un motivo a medias (`conMotivo`), ni la del acceso recién creado (`CIERRA['acc-v']`). La fila que se lee sola (`leerPendientes`) deja para dentro de 10 minutos al que no se pudo leer (`FALLO`) y sigue con los
demás; con dos seguidos espera a la siguiente vuelta. Aprobar uno que se está leyendo se pregunta (`LEYENDO`). La tarjeta de la empresa dice cuántos están con el servicio médico.

**El personal extranjero** (30/12/2026, cuidado 74): en la fila y en la revisión se ve quién lo es, quién lo marcó y cuándo (`[data-marcado]`), si antes se había dicho que no viene en el SUA (`[data-no-estaba]`) o si su CURP dice que nació en México
(`[data-nacio]`). En su pasaporte y su póliza (`de_ext`), `[data-rev-ext]` dice qué comprobar antes de aprobarlos. En el tipo, `#t-quien`: a quién se le pide. «Agregar lo del personal extranjero» (`#b-extranjeros`) pone los que falten.
