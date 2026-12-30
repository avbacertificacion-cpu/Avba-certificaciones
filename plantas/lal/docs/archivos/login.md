# `login.html`

Inicio de sesión; la cuenta dice de qué planta es; crea la primera cuenta.

Inicio de sesión propio. Con la base vacía ofrece crear la primera cuenta ADMIN con la `CLAVE_INSTALACION` de `config.php`; si una cuenta de Administración AVBA de ATC ya puede entrar (`conectada` de `INSTALAR_ESTADO`), invita a entrar con ella (`#planta-nueva`) y deja lo otro en un enlace. Dice la planta («Planta ATC», «Planta CDU») y **no pregunta de qué planta eres: la cuenta lo dice** (cuidado 18): si el servidor responde `OTRA_PLANTA`, entra con el inicio de sesión de esa planta (`CA_CONEXION.entrarEnOtraPlanta`, `js/conexion.js`), guarda la sesión con su prefijo (`CA_PLANTA.guardarDe`) y va a su pantalla; al entrar, en la app, la tableta queda de la planta de la cuenta (`CA_PLANTA.recordarEquipo(planta)`); sin `config.php` (`sin_config`), «Instalar la planta» (cuidado 18).

**Al entrar, la base local** (cuidado 22; **sólo en la planta con la regla `baseLocal`: CDU** —el inicio de sesión responde `base_local` y se guarda en la sesión—; en ATC se entra directo, como siempre): la caseta, Administración, la planta, el servicio médico y el supervisor (su propia copia: los cursos) pasan por «Preparando este equipo» (`CA_BASE.preparar`) antes de su pantalla; desde la otra planta, su primera página con `?base=1`.

**La cuenta que ve varias plantas** (cuidado 33): si su sesión trae `plantas`, con el mismo usuario y contraseña abre también su sesión en ellas (`CA_CONEXION.abrirEnLasOtras`; sólo en un navegador) antes de ir a su pantalla; lo guardado de cada sesión lo arma `CA_CONEXION.sesionDe`.

**En la app propia de CDU** (cuidado 18) una cuenta de otra planta no entra: «Tu cuenta es de la planta ATC. Esta app es sólo de la planta CDU… usa su app («AVBA Control de Accesos»)», sin abrir sesión en ninguna planta.

**El inicio de sesión de una empresa** (LAL, cuidado 61): con `?volver=proveedor.html` (la liga de su invitación) dice «Portal de proveedores», «Planta La Laguna (Gómez Palacio, Durango)» —`planta_publica` de `INSTALAR_ESTADO`, `decirPlanta`— y, abajo (`#pie`), qué hacer si perdió su contraseña. Para los demás, el nombre completo de la planta bajo el título.

**Cómo se ve** (LAL, cuidado 62): el paisaje de La Laguna en toda la pantalla y el formulario de cristal, como el inicio de sesión del menú de las plantas. Arriba, «← Elegir otra planta» (`#elegir`) regresa a ese menú; no sale en la app (es de una planta) ni a las empresas (su liga es de esta planta).

**Lo que perdona** (30/12/2026, cuidado 72): una contraseña pegada del correo con un espacio de más, con la primera en mayúscula o sin sus guiones entra igual (`Auth::comoSeGenero`); con un correo en lugar del usuario se explica
cuál es. `?cuenta=` (la liga de la invitación) escribe el usuario y `?vencio=1` dice que la sesión venció. Sólo a quien puso bien su contraseña se le dice que su cuenta está desactivada: a los demás, «Usuario o contraseña incorrectos».
