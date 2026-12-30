# `qr.html`

Imprimir etiquetas QR.

**Imprimir QR** (ADMIN y PLANTA; botón en `personal.html` sólo en la planta que lee QR;

**NOMINA**, sólo los de su personal: llega desde la asistencia —«Imprimir sus QR», «Imprimir QR»—, ve sólo «El personal de AVBA (control de asistencia)» y «Unos IDs» y «Regresar» vuelve a `asistencia.html`; ADMIN también tiene esa opción): de quién (todo el personal de la base, una empresa, unos IDs —avisa de los que no están; también **por su nombre**, «🔎 Buscar por nombre»: `js/buscar-carnet.js`, `QR_ETIQUETAS` con `buscar`; a Nómina, sólo su personal— o credenciales temporales: desde, hasta y 3 o 4 números) y el tamaño (chica 4.6×2.3, mediana 6×3, «Reverso de la credencial» 5×7 cm con el QR grande: se lee de más lejos); una etiqueta por credencial con el QR, el ID, el nombre, la empresa y «AVBA · Planta CDU», para imprimir, recortar por la línea punteada y pegar. Los QR los dibuja el servidor en lotes de 300 (`QR_ETIQUETAS`). Acepta IDs de corrido («10001-10050») y `?ids=` en la dirección (la hoja sale lista: así llega desde «Cargar Excel» con los IDs nuevos y desde «Darles credencial» de la asistencia) o `?quien=asistencia` (todo el personal de AVBA con credencial). Los IDs que no son del personal de Nómina se avisan aparte (`no_son`).

No salen quien se dio de baja ni la gente de una empresa desactivada (LAL; `Personal::sinQr`). La opción de las credenciales temporales está escondida (`#op-tmp`): aquí no se usan (cuidado 17).
