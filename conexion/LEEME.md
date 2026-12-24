# Lo que une a las plantas

Cada planta es un proyecto aparte con su propia base de datos. Lo único que las une son **las cuentas de quien ve varias**: entran con un solo
usuario y contraseña y pasan de una planta a otra con un toque. Pedido del dueño: «Lo que vamos a seguir manejando igual es la interconexión con
algunas cuentas de usuario, que son los clientes, quienes sí tengan permitido ver todas las plantas al mismo tiempo, y administradores, que también
pueden ir brincando de una planta a otra, tal vez utilizando el mismo usuario y la misma contraseña».

## Quién ve varias y cómo se le da

| Quién | Dónde vive su cuenta | Qué se le marca en **Cuentas** → «Plantas que puede ver» |
|---|---|---|
| Administración AVBA | siempre en **ATC** (la que se crea en otra planta es sólo de ésa) | «Todas las plantas» (también las que se agreguen después) o una por una |
| Cliente, personal de AVBA, administrador de accesos de la planta | en la planta donde se creó | cada planta, una por una (una planta nueva no se les agrega sola) |

Los demás perfiles (guardias, médico, nómina…) son de su planta. La cuenta entra desde el inicio de sesión de cualquiera de sus plantas; en su menú y en
su tablero tiene arriba un botón por planta, y «Salir» sale de todas. En las apps no: cada tableta es de una planta. Si en ese navegador otra planta está
abierta con la cuenta de **otra persona** (el guardia, con su caseta en otra pestaña), la de ella no se toca: el botón de esa planta pregunta antes.

Si a una cuenta de Administración de ATC se le marca una planta donde **ya había** otra de Administración con ese usuario, Cuentas pregunta si es la misma
persona. Si lo es, se unen la primera vez que entra ahí con la contraseña de ATC: la que tenía allá deja de servir y lo que registró sigue siendo suyo.

## Las reglas (de seguridad: no se relajan en una sola planta)

1. Una planta **sólo lee las cuentas** de las otras; nunca escribe en su base ni ve sus personas, sus registros ni sus fotos.
2. **Manda la casa** (la planta donde vive la cuenta): ahí se cambia su contraseña, su perfil, sus plantas o se desactiva. En las otras hay una copia que le
   pregunta al entrar y cada 10 minutos (Administración, cada minuto) si sigue valiendo; si no, cierra sus sesiones.
3. **Nadie da una planta que no ve**, ni le cambia la contraseña o el perfil a quien ve plantas que él no ve (con ella entraría ahí). A una cuenta de
   Administración que ve más no le cambia nada. Por eso ninguna planta puede quedarse sin Administración.
4. Administración que ve varias **sólo vive en ATC**: aunque alguien alterara la base de otra planta, no entraría a ATC ni a las demás.
5. Lo delicado (crear o cambiar cuentas, invitar, ver o dar un enlace o una clave, agregar un correo) se confirma con la casa en ese momento; sin respuesta,
   no se hace.
6. Un usuario no se repite entre plantas: el inicio de sesión lleva a cada quien a la suya sin preguntar.
7. Una planta **sin su archivo de reglas no trabaja** (contesta 503): nunca con las de otra. Las tabletas esperan; no se pierde nada.
8. Si una planta **se retira**, las cuentas que vivían ahí y veían otras siguen entrando a ésas hasta que se desactiven en cada una (Cuentas ofrece ahí
   «Desactivar» sólo en ese caso). Antes de borrar su carpeta conviene quitarles las plantas allá.

## El contrato: lo que una planta da por hecho de las otras

Una planta puede cambiar todo lo demás a su gusto. Esto, no sin cambiarlo en **todas**:

- **La carpeta**: `public_html/controlaccesos` (ATC) o `controlaccesos-<clave>`, con `config/config.php` (los `define` de `DB_HOST`, `DB_NAME`, `DB_USER` y
  `DB_PASS` y su `date_default_timezone_set`, con textos fijos: se lee sin ejecutarlo) y `api/plantas/<clave>.json` con su `nombre`. Con eso las demás la
  descubren solas.
- **Las tablas**: `usuarios` (`id`, `usuario`, `password_hash`, `rol`, `nombre`, `activo`), `login_intentos` (`usuario`, `bloqueado_hasta`) y
  `cuentas_plantas` (todas sus columnas), y los nombres de los perfiles `CLIENTE`, `AVBA`, `PLANTA` y `ADMIN`.
- **La API** (`api/index.php`): `LOGIN` {usuario, password, dispositivo_desc} → {status, token, usuario, nombre, rol, expira, plantas, base_local…}, o `codigo`
  `OTRA_PLANTA` con `planta` y `planta_nombre`, o `espera`; `LOGOUT` con el token; y `APP_ANUNCIADA` {app} → {app, version}.
- **Las páginas** `login.html`, `index.html`, `tablero.html` y `cuentas.html`, y `js/destinos.js` (`CA_DESTINOS`: a qué página va cada perfil de esa planta).
  `index.html` manda al menú de las plantas a quien nunca ha entrado y no viene de él (`?planta=`), y `login.html` deja `ca_ya_entro`.
- **En el navegador**: su sesión en `ca_sesion` con el prefijo de su planta (`ca_cdu_sesion`), con `usuario`, `nombre`, `token` y `expira`; `caeq_planta` (de qué
  planta es una tableta con la app de ATC).
- **De ATC**, además: `descargas/` con las APK de todas y su `.json`, y en su `config.php` la `CLAVE_INSTALACION` (con ella se instala cada planta nueva; no se
  borra), `TOKEN_TTL` y `SITE_URL` (`instalar.php`). Y `plantas.php`, el menú que abre la dirección corta ([detalle](../plantas/atc/docs/archivos/plantas.php.md)): lee el
  nombre de cada planta y, en el navegador, si hay sesión de alguna.

## Cambiar algo de esto

Los archivos de [`iguales.txt`](iguales.txt) son el mismo en todas; la revisión no deja publicar una planta donde sean otros.

1. Cambiarlo en una y copiarlo: `node herramientas/conexion.mjs <planta>`. Si también cambian `api/Auth.php`, `login.html`, `index.html`, `cuentas.html` o el
   «Salir» de una página: `node herramientas/llevar.mjs`.
2. `bash herramientas/probar.sh conexion` y las de cada planta.
3. Publicar de una en una, con el título «TODAS: …»: `[publicar: tmz]`, luego `[publicar: cdu]` y al final `[publicar: atc]`, comprobando que en cada una se
   entra; las que faltan quedan apartadas hasta que les toque ([publicar.md](../docs/publicar.md)). Mientras tanto conviven plantas con lo nuevo y con lo de
   antes: el contrato de arriba tiene que valer para las dos.

## La primera cuenta que ve todas (o si se pierde la marca)

Nadie puede dar una planta que no ve, así que la primera «Todas las plantas» no se puede marcar en Cuentas: se pone en la base de **ATC**, a una cuenta de
Administración que ya existe ahí. Ésa ya se la da a las demás desde Cuentas. Sirve igual si la marca se perdió (por ejemplo, al restaurar una copia de la base
de ATC de antes). Conviene que siempre haya **dos** cuentas de Administración con «todas», de dos personas.

```sql
INSERT INTO cuentas_plantas (usuario_id, plantas, origen, actualizado, por)
SELECT id, 'todas', '', NOW(), 'AVBA' FROM usuarios WHERE usuario = '<usuario>' AND rol = 'ADMIN' AND activo = 1
ON DUPLICATE KEY UPDATE plantas = VALUES(plantas), origen = '', actualizado = VALUES(actualizado);
```

## Regresar a una versión de antes del 23/12/2026

La versión anterior no conoce a Administración en varias plantas: al entrar **apagaría su copia y la dejaría afuera** de esa planta (también si se regresa sólo
ATC: al corregir su nombre en Cuentas se borraría la marca). Antes de publicar el regreso (`git revert`) se separan las cuentas, en este orden; cada planta
conserva la suya de Administración, con la contraseña de ATC:

```sql
-- 1) en la base de ATC, por cada planta de las demás ('tmz', luego 'cdu'): ¿quiénes la ven y siguen activas? (copiar cada resultado)
SELECT GROUP_CONCAT(QUOTE(u.usuario)) FROM usuarios u JOIN cuentas_plantas c ON c.usuario_id = u.id AND c.origen = ''
 WHERE u.rol = 'ADMIN' AND u.activo = 1 AND (FIND_IN_SET('todas', c.plantas) OR FIND_IN_SET('tmz', c.plantas));
-- 2) en la base de ESA planta, sólo con las suyas (la que se dio de baja o ya no la ve se queda apagada)
DELETE c FROM cuentas_plantas c JOIN usuarios u ON u.id = c.usuario_id WHERE c.origen <> '' AND u.rol = 'ADMIN' AND u.usuario IN (<las de 1>);
-- 3) al final, en la base de ATC
DELETE c FROM cuentas_plantas c JOIN usuarios u ON u.id = c.usuario_id WHERE c.origen = '' AND u.rol = 'ADMIN';
-- 4) otra vez en cada una, por si alguien entró mientras tanto y se volvió a unir (y al quitar la marca se apagó): primero esto, luego el 2
UPDATE usuarios u JOIN cuentas_plantas c ON c.usuario_id = u.id SET u.activo = 1 WHERE c.origen <> '' AND u.rol = 'ADMIN' AND u.usuario IN (<las de 1>);
-- 5) que en cada planta quede al menos una de Administración activa
SELECT usuario, activo FROM usuarios WHERE rol = 'ADMIN';
```

(Se ensayó: sin esto, «Tu cuenta es de la planta ATC» y la copia queda apagada; con esto, entra. Al volver a la versión nueva se pone otra vez la marca, como
arriba, y se unen solas.) Los clientes y administradores de planta que ya veían varias no necesitan nada: la versión anterior ya los conocía.
