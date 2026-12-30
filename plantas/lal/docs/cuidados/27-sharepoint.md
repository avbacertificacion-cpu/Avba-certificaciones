# Cuidado 27 · Actualizar la base desde el SharePoint del cliente

> **En La Laguna no existe** (`sharepoint: false`): aquí nadie llega a la base con un Excel (cuidado 61).

**Actualizar la base desde el SharePoint del cliente, con el iPhone** (pedido del usuario: «Tengo el problema de que la base la tengo que
actualizar de manera manual. ¿Hay alguna otra manera de hacer ese proceso con SharePoint? Yo no tengo acceso ni para dar permisos. Solo me
compartieron el permiso de edición y de visualización. Me llega el código por correo y la autenticación. ¿Hay alguna manera de tener un
botón? Y que yo pueda ingresar los códigos manualmente»; «Me gustaría que fuera desde el teléfono» —un iPhone—; «Tal vez que yo pueda colocar
la URL, ingresar los códigos manualmente, ya que la URL cambia sin que me avisen. Los permisos son por poco tiempo»; eligió ver la revisión
antes de cargar; `api/SharePoint.php`, tarjeta `#c-sp` de `personal.html`).

**Sólo en CDU** (regla `sharepoint` de `api/plantas/cdu.json`):
en ATC la tarjeta no sale y la revisión no cambia.

**Lo que se investigó** (con fuentes de Microsoft, Apple y Android): el usuario es invitado
del SharePoint del cliente y entra con el código que Microsoft le manda por correo (Entra B2B: cada código vale 30 minutos y la sesión 24
horas, y no se puede alargar). Se descartó que nuestro servidor entre a SharePoint por él escribiendo el código en la plataforma (tendría
que imitar el inicio de sesión de Microsoft desde un centro de datos: se rompe sin aviso, la seguridad del cliente lo puede tomar como un
ataque, guardaría su acceso al SharePoint del cliente y va contra los términos de Microsoft) y una app de Microsoft 365 («Conectar con
Microsoft»: pide la aprobación del administrador del cliente). En iPhone no hay app nuestra y una página no puede recibir un archivo desde
«Compartir»; un Atajo de iPhone ahorraría un toque, pero con una clave guardada en el teléfono.

**Cómo queda:** la plataforma guarda el
ENLACE del archivo (se pega cada vez que cambia), «1. Abrir en SharePoint» lo abre en Safari (si la sesión venció, Microsoft pide el correo
y el código en SU página: la plataforma nunca los ve), el usuario descarga el Excel (queda en Archivos → Descargas) y «2. Cargar el archivo
descargado» abre «Cargar Excel» con la revisión de siempre y el selector de archivos.

**El archivo viejo:** un Excel que se quedó en
Descargas regresaría la base (también los requisitos, el IMSS y el SUA, que deciden quién entra), así que la revisión dice cuándo se guardó
el Excel —la fecha que anota el propio Excel dentro del archivo; la del teléfono es la de la descarga— y avisa en rojo (y otra vez al
confirmar) si es más viejo que el último que se cargó; la copia de Drive tampoco lo carga sola.

**Lo que no se pudo probar aquí:** nada de
Microsoft (la página de SharePoint en el iPhone: si deja DESCARGAR a un invitado o sólo ver —Microsoft dice que en el teléfono abre los
documentos «para ver»; los pasos sugieren «Solicitar sitio web de escritorio»—, el inicio de sesión con el código y qué fecha guarda Excel en
la web) ni el iPhone real (el selector de archivos). La primera prueba es en el iPhone del usuario.

**Pendiente:** si con el uso hace falta
menos toques, el Atajo de iPhone («Compartir» → «Enviar base a AVBA») con una clave propia del teléfono; y que el usuario borre de Descargas
el Excel (trae datos de las personas: la plataforma no lo puede borrar). Pruebas: `api_sharepoint_test.mjs`, `sharepoint_pantalla_test.js`.
