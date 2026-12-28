# Una planta nueva

```
node herramientas/planta-nueva.mjs qro QRO --largo "Quantum Querétaro"
```

Copia el proyecto de la planta que más se le parezca y le pone su nombre, sus letras y sus números:

- `--de tmz` (por omisión): se entra con QR y quien decide es «Personal por empresa», un SÍ o NO puesto a mano; trae todo lo demás.
- `--de lal`: como TMZ, pero **los documentos deciden** ([cuidado 61](../plantas/lal/docs/cuidados/61-los-documentos-deciden.md)): se invita a las empresas, suben sus documentos, Gemini los lee y
  AVBA los aprueba. Es la que conviene si la planta va a trabajar con el control documental; cambia sus textos «La Laguna» por los de la nueva (`nombreCompleto` y `lugar`, y las pruebas que los revisan).
- `--de cdu`, QR con la base del cliente en Excel; `--de atc`, la credencial impresa del cliente, con la app.

Los números, diez mil para cada una (los IDs que pone el sistema desde 20001 y, si la de origen lo tiene, el QR propio de AVBA desde 25001), no los usa ninguna otra: así una credencial de otra planta nunca se toma por la de alguien de ésta. Cuando ya no
queden libres, la herramienta lo dice y pide escogerlos. Deja lista `plantas/qro` con sus reglas, sus pruebas y su `CLAUDE.md`, y la agrega al índice de la raíz. A las
otras plantas no les cambia nada.

**Antes, preguntarle al usuario**: cuál de las 12 del cliente es (su clave son sus siglas en minúsculas: `atv`, `etk`, `tmh`…; la lista, en
[`plantas.php`](../plantas/atc/docs/archivos/plantas.php.md)) o cómo se llama (corto y completo), a cuál se parece más, con qué se entra (INE, QR o la credencial del cliente) y qué
perfiles va a usar.

**Después:**

1. `bash herramientas/probar.sh qro`. Copiada de TMZ pasan todas desde el principio (si `pantalla/entrada_salida_auto` falla con varias a la vez, correrla sola); de CDU o de ATC, sus pruebas traen las letras y los números de allá: hay que
   ajustarlas a los de aquí.
2. Lo suyo: las reglas de `plantas/qro/api/plantas/qro.json` (cada una con su nota; `plantaDelPersonal`, la planta de la nómina, queda con las siglas), los puestos, los logos de los carnets, lo que haya pedido el usuario. Lo que
   no use se queda apagado o se quita de su carpeta.
3. En hPanel, una base de datos MySQL **nueva y vacía** con su usuario (Bases de datos → Administración).
4. Commit «QRO: planta nueva…» y push: se publica sola en `controlaccesos-qro` (no hay que tocar los flujos).
5. Abrir `gestion.avba.com.mx/controlaccesos-qro/instalar.php`, escribir los datos de esa base y la clave de instalación (la de ATC) y escoger la hora de la
   planta, si está en otra zona. Escribe `config/config.php` en el servidor; las tablas se crean solas.
6. Entrar en `controlaccesos-qro/login.html` con la cuenta de Administración AVBA de ATC que ve **todas** las plantas: ya la ve, no hay que crear otra. En
   «Cuentas» se da de alta a su personal; a un cliente que ya tiene cuenta en otra planta se le marca la nueva allá («Plantas que puede ver»).
   También a quien no es Administración y ya ve **todas** las demás (el usuario, 24/12/2026: hay una administradora de la planta que «con el mismo usuario debe poder
   entrar a todas las plantas»): sólo Administración tiene la marca «todas».
7. Las demás plantas la descubren solas (`../conexion/LEEME.md`): sale en el menú de gestion.avba.com.mx/controlaccesos con su `nombreCompleto`, el botón «Planta QRO», las casillas de Cuentas y el inicio de sesión que lleva a cada quien a
   la suya.

Una app propia es aparte y opcional ([app-android.md](app-android.md)): sin ella, su tableta usa el navegador o la app de ATC (al entrar con una cuenta de QRO, la
tableta queda de QRO).
