# `documental.html`

El control documental de AVBA: por revisar, empresas, lista e invitaciones.

**El control documental de AVBA** (ADMIN, REVISOR y PLANTA; TMZ; cuidado 51): «Por revisar» (ADMIN y REVISOR), «Empresas», «Documentos que se piden» (sólo ADMIN la cambia) e «Invitaciones» (ADMIN y PLANTA) (`ca_doc_tab`).

**«Por revisar»** (`#cola`, `[data-rev]`; se pone al día cada minuto): el panel `#rev` a pantalla completa con sus hojas en grande (`#rev-hojas`; la foto se abre en el visor de `js/documental.js`, ‹ › y Esc; el PDF, «Abrir el PDF»), de quién es (`#rev-quien`: empresa, persona con su CURP, la vigencia y lo que escribió la empresa) y «Al aprobar» (`#rv-fecha`, `#rv-vence`, `#rv-aprobar`), `#rv-observar` y `#rv-rechazar` con el motivo (`#rv-motivos` de un toque, `#rv-motivo`, `#rv-confirmar`); después sigue el siguiente (‹ ›).

**«Empresas»** (`#emp-q`, `#emp-lista`; «+ Nueva empresa» `#b-emp-nueva`, ADMIN y PLANTA: «¿Quién sube sus documentos?», la empresa —se le crea su cuenta y le llega por correo— o «Yo, por ella»): la ficha `#ficha` con sus datos (`#b-emp-editar`), la dirección del portal (`#f-url`), sus cuentas (`#f-cuentas`: «Nueva contraseña», «Desactivar», «+ Otra cuenta» —`#cta-v`—; sólo ADMIN) y sus documentos y personal (`#f-doc`, `js/documental.js`: la revisión también los sube o corrige por la empresa).

**«Documentos que se piden»** (`#tipos-E`, `#tipos-P`; sólo ADMIN los cambia —`#tipos-herr`—): ↑ ↓, «Editar», «Ya no pedir»/«Volver a pedir», «+ Agregar documento» (`#tipo-v`: de la empresa o de cada persona, la actividad con su lista, la vigencia con los días —`#t-presets`—, las hojas, el aviso y qué traer) y, con la lista vacía, «Agregar la lista típica» (`#b-tipicos`). Sin la regla, «En esta planta no está el control documental». Prueba: `documental_pantalla_test.js`.

**«Invitaciones»** (`#t-inv`, `#p-inv`; ADMIN y PLANTA): «Invitar a una empresa» (`#f-inv`: el correo y el nombre de la empresa, y una nota) y la ventana con su acceso (`#acc-v`: la dirección, el usuario y la contraseña, con «Copiar» y «Mandar por WhatsApp»; sólo se ve ahí, una vez); la lista (`#inv-lista`) con cómo va cada una, «Reenviar» (contraseña nueva) y «Cancelar». En la ficha, «✉ Mandarle su acceso» (`#f-acceso`) y, a ADMIN y PLANTA, **«✔ Sí cumple»** en cada documento o de todo lo que falta (`#ic-v`, «✔ Marcar que cumple», «Quitar las marcas»).

**«🤖 Lectura automática»** (`#ia-c`, sólo ADMIN: cómo va, y `#b-ia` lleva a `gemini.html`, donde se configura), la etiqueta de cada documento de la fila (`chipIa`: «Todo cuadra», «Hay algo que revisar», «Algo no está bien»), lo que encontró junto a las hojas (`#rev-ia`: cada hallazgo, lo que dice el documento, «Usar» su fecha y «Leer otra vez»); lo que llegó sin leerse se lee al abrir la fila (`leerPendientes`). Pruebas: `documental_invitacion_pantalla_test.js`, `documental_planta_pantalla_test.js`, `documental_ia_pantalla_test.js`.

**En LAL**, `documental.html#invitaciones` abre directo esa pestaña (el aviso del menú con la base vacía, y `base-empresas.html`; cuidado 61). El texto de «Copiar todo» y de WhatsApp dice «La Laguna (Gómez Palacio, Durango)» (`planta` de la respuesta).
