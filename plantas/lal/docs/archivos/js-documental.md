# `js/documental.js`, `css/documental.css`

Los documentos de una empresa y de su personal (la pantalla).

**Los documentos de una empresa y de su personal**, un solo código para `proveedor.html` y la ficha de `documental.html` (cuidado 51): `CA_DOC.iniciar({api, postForm, token, toast, recargar, empresaId, revisa, previa})` → `{pintar(el, datos), subir(req, persona), ver(doc, titulo, i), irA(pestana, personaId), …}`. Las pestañas «Documentos de la empresa» y «Personal» (`[data-dtab]`, `[data-dpanel]`), cada requisito (`.dreq[data-estado]`: su estado, su vigencia, quién y cuándo, y «Subir», «Corregir: subir otro», «Volver a subir», «Renovar», «Ver» —`[data-ver]`—, «Quitar» —`[data-quitar]`, sólo lo que no se revisa— y lo de antes), cada persona (`.dper`, se abre con `.dper-cab`: «N faltan», sus documentos según sus actividades, «Editar», «Dar de baja»; con más de 6, «Buscar»). «+ Registrar persona» (`#dper-v`: nombre, CURP revisada al escribirla —`#dper-curp-tx`—, NSS, puesto y sus trabajos de riesgo, `#dper-acts`).

**Fase 2:** cada persona dice su carnet (`.dcarnet`) y, abierta, «✔ Puede entrar a la planta» o «⛔ Todavía no entra» con lo que le falta (`.dacceso[data-acceso=si|no]`, hasta 4 y «y N más», con «🪪 Imprimir su carnet» `[data-carnet]`); arriba de «Personal», «🪪 Imprimir carnets (N)» (`#dper-carnets` → `carnets.html?ids=…`) y «N de M personas pueden entrar hoy» (`#dper-entran`); la búsqueda también por el carnet.

**Subir** (`#dsub`): qué traer, el motivo si se corrige (`#dsub-motivo`), la fecha o «vale hasta» según su vigencia (`#dsub-fecha-tx` dice hasta cuándo vale o «ya venció»), «📷 Tomar foto» (`#dsub-af`, la cámara de atrás) o «🖼 Elegir fotos o PDF» (`#dsub-a`), cada foto achicada a 2000 px en JPEG, el PDF copiado a la memoria al elegirlo, hasta 10; se manda en partes con su avance y, si se corta, «Reintentar (sólo lo que falta)». El visor (`#dvis`). En la vista previa, sin botones que cambien algo.

**Desde el 22/12/2026:** registrar a una persona sólo pide nombre y puesto (lo demás, en «Datos para sus documentos», `#dper-mas`) y al guardar abre **su QR** (`#dqr`, `verQr`/`dibujarQr`: la imagen PNG con su nombre, su puesto, su empresa y su número, «Descargar» o «Compartir»); con el nombre de otra persona, la pregunta sola (`#dper-otra`: «Es otra persona: darle su propio QR», «Es la misma…» sólo a AVBA y la planta, o «Regresar»); «Dadas de baja» (`.dbajas`) con «Reactivar»; lo que dijo la lectura automática en cada documento (`htmlIa`, `.dia`), que se pide al terminar de subirlo (`analizar`), y «Pedir que lo revise AVBA» (`[data-pedir]`).

**La fotografía** (LAL, cuidado 61): la ventana del QR sólo dice que la caseta le tomará su fotografía donde se toma (`fotografias` de la respuesta; aquí, no).

**Cómo se ve** (LAL, cuidado 62): cada documento con el dibujo de su estado (`DIBUJO`, `.dreq-ic`) y cada persona con sus iniciales y su avance alrededor (`.dper-ini`). Al volver a pintar, el foco se queda en la
pestaña o la persona que se tocó. Los colores de noche están en `css/documental-noche.css` (`css/documental.css` sigue igual: es la de imprimir). Las ventanas (`.dventana`) sólo aparecen con opacidad, sin moverse:
las pruebas miden si caben.

**El evento `ca-subir`** (29/12/2026, cuidado 63): al abrir la ventana de subir avisa a la página, con `detail: {req, persona}`. Sólo lo escucha el área de pruebas, para ofrecer un documento de ejemplo. Y cuando el servidor no recibe los datos (uno vencido), la barra «Mandando los datos…» se quita: se quedaba junto al aviso rojo.

**El personal que trae un documento** (29/12/2026, cuidado 64): `htmlPersonal(d, marcar)` pinta quién viene y quién no («👥 Aparecen 2 de 3 personas»); con `marcar`, los botones «Sí está» y «Quitar» (`marcarLista`). Si el servidor dice `personal.segunda` (la lista la copió el modelo básico y falta alguien), `buscarMejor` pide la segunda búsqueda, una vez por visita; al terminar pinta lo que contestó y llama a `alBuscar(doc)` o a `recargar`; si se corta el internet, vuelve a preguntar al regresar (cuidado 73). Con `personal.luego`, dice que falta y no la pide; con `personal.sencilla`, a quien revisa le ofrece «Leer la lista otra vez». `personalReq`: con uno nuevo en revisión, si en el que hoy cuenta falta alguien, se enseñan los dos.
`data-lista` dice cómo salió: `bien`, `falta`, `sin` (no trae nombres) o `leer` (todavía no se lee). La tarjeta de la persona dice «No viene en SUA» (`no_viene`). `data-lista-total` dice cuántas personas trae el documento y que sólo se busca a las registradas.

**`CA_DOC.leerDocumento(api, {id | uid, otra?})`** (cuidado 64) pide la lectura y espera a que termine; también la usa `documental.html`. Si el hosting corta la respuesta (504) o alguien más ya lo está leyendo, pregunta cada 5 segundos con `sigue`.

**Lo de la revisión de punta a punta** (30/12/2026, cuidado 72): el visor (`#dvis`) acerca, gira y, a quien revisa, le da «Ya no vale: regresarlo» (`o.regresar`); en la ficha, «Revisar» (`o.revisar`). `afuera()` dice quién no entra hoy y por qué, y
`ABAJO` lo que falta de la empresa. Los avisos de la persona con veto, de quien se llama igual y de quien tiene otro QR. «✔ Sí cumple» en bloque con su casilla `#dcum-rev`. La INE: se elige el año (`anoTx`). El filtro de «Personal» se quita al cambiar
de empresa. Las hojas se abren con su llave (`k`), nunca con la sesión.

**«Atrás» y lo escrito** (30/12/2026, cuidado 72): `CA_DOC.ATRAS.abrir(id, cerrar)` y `.cerrar(id)`: cada ventana es un paso en la historia del navegador (`history.state.ca_n`, cuántos van); `emparejar` agrega o quita los que falten. `cerrar` regresa
`false` si no se deja. `sinPerder(ventana, formulario, cerrar, decir)`: con algo escrito (distinto a `dataset.antes`) no se cierra con «atrás», Esc ni tocando afuera. En la ventana del QR los botones van pegados a la imagen: en un teléfono chico
«Descargar» quedaba fuera. `htmlIgualQue(persona)`: a quién se parece de los vetados o dados de baja (sólo AVBA y la planta).

**El personal extranjero** (30/12/2026, cuidado 74): la casilla `#dper-ext` en la ventana de la persona dice ahí mismo qué cambia (`extTx`; los nombres salen de `DATOS.extranjeros`: `no`, `lista`, `en`, `si`, `faltan`), esconde el NSS y
permite un solo nombre. En su tarjeta, `[data-extranjero]`, y `[data-nacio]` si su CURP dice que nació en México. `htmlNoFalta`: el SUA que no hace falta con puros extranjeros. En la INE que le falta a quien no está marcado, `[data-si-ext]` dice dónde
marcarlo. El alta del IMSS sólo se menciona en el SUA (`personal.quien === 'N'`), no en la carta. Un documento con `req.desde` (la póliza) pide «Vale desde» y «Vale hasta»; uno con `req.con_fecha`, su fecha también en «✔ Sí cumple».
