# AVBA · Control de Accesos — instrucciones del proyecto

Plataforma **independiente** de AVBA para el control de accesos de planta: entradas y
salidas del personal (contratistas y planta) con la **credencial de acceso** (y de las visitas con **credencial temporal** y la foto de su INE), leída por
los teléfonos de los guardias en el **único acceso** de la planta, el panel del administrador y el
**tablero del cliente** (gráficas, Excel y PDF); la base del personal del cliente se puede copiar sola de Drive cada hora (cuidado 19). Con el mismo inicio de sesión: el **servicio médico**
(tensión arterial) y el **control de asistencia AVBA** (plantas, colaboradores, pase de lista diario,
**asistencia automática** con la credencial de acceso —cuidado 15— y, pendiente, la nómina con Infonavit) y el perfil
**«Personal de AVBA»** (el tablero de entradas y salidas sólo con la gente de AVBA).

Está separada del **Sistema de Gestión** (certificaciones, raíz de
gestion.avba.com.mx) igual que **Extintores** (`/extintores/`) y **Socios Comerciales**
(`/socioscomerciales/`): **rama propia, carpeta propia en el hosting, base de datos
propia y cuentas propias**. La aplicación es esta rama; el sistema principal no se toca.

- **Dirección:** https://gestion.avba.com.mx/controlaccesos/ (planta **ATC**) y
  https://gestion.avba.com.mx/controlaccesos-cdu/ (planta **CDU**, lee el **QR** de la credencial): el mismo código, una
  carpeta, una base de datos y unas cuentas por planta (cuidado 18).
- **Rama:** `claude/control-accesos` (aquí se trabaja y de aquí se publica).
- **Plan de trabajo:** `docs/PLAN.md` (de la maqueta a lo real, por fases).

## Reglas de trabajo

- **Todo en español**: lo que se le dice al usuario, los textos de las pantallas y los
  mensajes de commit. Al usuario, explicaciones claras y concretas, sin jerga.
- **Sólo esta rama.** No hacer push a ninguna otra. En especial:
  `claude/continue-avba-project-bU5LX` publica el Sistema de Gestión en producción y
  `main` es la rama por omisión. Leer de ellas sí se puede
  (`git fetch origin <rama>` y `git show origin/<rama>:ruta`).
- No crear pull requests salvo que el usuario lo pida.
- No poner nombres de modelos de IA en commits ni en archivos del repositorio.

## Privacidad (el repositorio es PÚBLICO)

- **Nunca** subir datos reales de personas: nombres, IDs de credencial, NSS, fotos,
  firmas, teléfonos, correos. En pruebas y ejemplos, siempre datos inventados
  (p. ej. «RAMIRO ESTEBAN VILLARREAL DUARTE», ID «00287», NSS «12345678901»).
- **Nunca** subir contraseñas, `config/config.php`, llaves de firma (`*.jks`) ni tokens.
- Si el usuario comparte una foto o un dato real para ajustar algo, usarlo sólo para
  entender el formato. Antes de cada commit, revisar el diff buscando datos reales.

## Cómo está armado

| Ruta | Qué es |
|---|---|
| `index.html` | Entrada: sin sesión, «Iniciar sesión»; con sesión, el menú del perfil (Tablero, Control de accesos, Cuentas, Servicio médico, Control de asistencia, Días omitidos, Diagnóstico de la app, Mi contraseña, Maqueta; Cuentas, Servicio médico, Control de asistencia, Días omitidos, Diagnóstico de la app y la Maqueta sólo para ADMIN; el cliente y el personal de AVBA sólo Tablero y Mi contraseña; el servicio médico va directo a `medico.html` y las cuentas de asistencia a `asistencia.html`). A ADMIN y PLANTA, si **la base del personal está vacía**, un aviso rojo arriba con el enlace a Personal y permisos (`SESION` les manda `base_personal`, cuántas personas tiene); con gente, el mosaico dice cuántas. El mismo aviso sale en `accesos.html` (`#banda-base`; a la caseta le dice que el equipo no tiene la base). El título dice la planta (cuidado 18). A ADMIN, abajo, «Esta tableta es de la planta ATC. Pasarla a la planta CDU» (en la app) o «Ir a la planta CDU» (`#otra-planta` → `login.html?cambiar=1` de la otra): así Administración prepara cada tableta; el personal nunca elige (su cuenta lo dice). |
| `login.html` | Inicio de sesión propio. Con la base vacía ofrece crear la primera cuenta ADMIN con la `CLAVE_INSTALACION` de `config.php`. Dice la planta («Planta ATC», «Planta CDU») y **no pregunta de qué planta eres: la cuenta lo dice** (cuidado 18): si el servidor responde `OTRA_PLANTA`, entra con el inicio de sesión de esa planta (su API abre su sesión: `entrarEnOtraPlanta`), guarda la sesión con su prefijo (`CA_PLANTA.guardarDe`) y va a su pantalla; al entrar, en la app, la tableta queda de la planta de la cuenta (`CA_PLANTA.recordarEquipo(planta)`); sin `config.php` (`sin_config`), «Instalar la planta» (cuidado 18). |
| `cuentas.html` | Cuentas (sólo ADMIN): alta, nombre, perfil, contraseña, desactivar. Avisa el usuario que también existe en otra planta («⚠ También existe en la planta CDU», `otra_planta`; salvo Administración AVBA): mejor que no se repita (cuidado 18). |
| `descargar.php` | Fotos de credenciales, PDF y reportes del tablero, sólo con sesión (el guardia, sólo sus fotos; el cliente, sólo los reportes del tablero; el personal de AVBA, sólo los suyos, `TABLERO_AVBA_…`; NOMINA, sólo el Excel de la semana de asistencia; ASISTENCIA y MEDICO, nada). ADMIN y PLANTA, también las copias de la base que llegaron de Drive (`tipo=drive&id=N`; cuidado 19). La **fotografía de cada persona** (`tipo=persona_foto&id=N[&m=1]`: la caseta, ADMIN, PLANTA y el servicio médico; cuidado 20). |
| `api/index.php` | Enrutador propio: sesión, cuentas y las acciones de `accesos.html`. |
| `api/Auth.php`, `api/helpers.php` | Cuentas, sesiones por equipo, límite de intentos; conexión a la base propia y utilidades. **La cuenta dice la planta** (cuidado 18): `login`, si la cuenta y su contraseña no valen aquí pero sí en otra planta (`plantaDeLaCuenta`: sólo lectura en su base; si allá está bloqueada por intentos, no se revisa), responde `OTRA_PLANTA` (`planta` atc \| cdu, `planta_nombre`) sin contarlo como intento fallido aquí (así no se bloquea a quien se llama igual en esta planta); `crear` no repite un usuario de otra planta salvo ADMIN (`usuarioEnOtraPlanta`; sugiere «cdu.usuario»); `listar` responde `planta` y, por cuenta, `otra_planta`. Pruebas: `api_plantas_login_test.mjs`, `plantas_login_pantalla_test.js`. |
| `js/destinos.js` | Pantalla de inicio de cada perfil y la clave de la sesión (`ca_sesion`). |
| `js/pendientes.js` | Sube lo que quedó guardado en el teléfono (cola de la caseta en IndexedDB —también observaciones, sus revisiones e ingresos temporales—, `ca_medico_cola` y `ca_asis_cola`) desde las pantallas que no son la suya: inicio de sesión, menú, caseta, servicio médico y asistencia. Las marcas de asistencia van varias por envío: las de la cuenta en sesión con su sesión (si venció, con su llave) y las de otras cuentas agrupadas por su llave (`subirAsistencia`, que también usa `asistencia.html`). Ver cuidado 11. |
| `js/ine.js` | **¿Es una INE?** (cuidado 17): `CA_INE.esIne(texto)` con el texto que reconoció la cámara: sus letreros («INSTITUTO NACIONAL ELECTORAL», «CREDENCIAL PARA VOTAR», «CLAVE DE ELECTOR»), «IDMEX» del reverso o un CURP completo. Sólo para que ENTRADA, SALIDA, INCIDENCIA, OBSERVACIÓN y la lectura continua no registren una INE como credencial de acceso. **De la INE no se lee ningún dato** (pedido del cliente): en el INGRESO TEMPORAL sólo se toma su foto, que se queda en el teléfono. |
| `js/lectura.js` | **Lectura validada en el teléfono** (`CA_LECTURA.validar(personas, codigo, leido, manual)`): las mismas reglas de `Personal::validarLectura`, con la copia de la base (`ca_padron.personas`). La usan `accesos.html` (en `corregirLectura`, antes de todo: así «ya registrada», «¿tiene entrada?» y los permisos van con el ID corregido) y `medico.html`. `api_lecturas_test` comprueba que teléfono y servidor decidan igual. Ver cuidado 13. |
| `js/app-actualizar.js` | **La app avisa de una versión nueva y se actualiza con un botón** (sólo hace algo dentro de la app; la cargan `accesos.html`, `medico.html`, `asistencia.html`, `index.html` y `login.html`). **Aviso fijo y discreto arriba** (`#app-aviso`; pedido del usuario: «una leyenda fija en la parte superior, un tanto discreta… pero que sí sea fija»): una línea «⬆ Versión nueva de la app (N) [Actualizar]» que no se va con el scroll ni se quita; en la caseta va dentro de su encabezado fijo (`<div id="app-aviso" hidden>` en `.barra`), en las demás pantallas es una franja fija arriba. «Actualizar» la abre (`#app-nueva`: lo que pesa, «Actualizar ahora», el permiso, el avance, los errores); «Después» la regresa a una línea. Sin nada que actualizar, en el encabezado de la caseta queda «App versión N · Buscar actualización» (`#app-al-dia`); abajo, `#app-version` igual. La versión anunciada se le pregunta al servidor (`APP_ANUNCIADA`, sin sesión) al abrir, **cada 10 minutos** y al volver a la app. `CA_APP.pendiente()`: en la lectura continua la caseta agrega un renglón al panel de cada lectura. Ver cuidado 14. También **manda al servidor el diagnóstico** que la app anotó al trabarse (`subirDiagnosticos`, con la sesión que haya; ver `api/Diagnostico.php`). Desde otra planta (`controlaccesos-cdu`), la APK y su `.json` se bajan de la carpeta de ATC (`DESCARGAS`). |
| `accesos.html` | Módulo real que ya funcionaba en el Sistema de Gestión: pantalla del guardia (lee la credencial con la app, ENTRADA/SALIDA, cola sin señal, foto de la credencial que se queda en el teléfono; sin la app, toma la foto —también se queda en el equipo— y pide escribir el ID) y del administrador (registros por turno, **En planta**, movimientos por ID, dar salida, incidencias, PDF). **Buscar persona** (pedido del usuario: «desde cualquier perfil»; tarjeta `#tarjeta-buscar`, también el guardia): por ID o por nombre (con la copia de la base, todas sus palabras; desde 3 letras sugiere mientras se escribe y, si sólo una persona coincide, la abre), tocando el ID en cualquier lista (registros, incidencias, observaciones) o «Ver sus entradas y salidas ›» en «Última credencial leída». La ventana `#v-persona` (`abrirPersona`) dice cómo está ahora (`#per-ahora`: «DENTRO · lleva 3 h 50 min» y a qué hora entró, «FUERA · lleva 1 h fuera» o «sin salida registrada» si entró antes del reinicio de las 05:30; con el aviso de 16 h), el resumen de 30 días (`#per-resumen`: entradas, salidas, tiempo dentro en visitas completas con su promedio y días que entró), cada entrada con su salida y lo que estuvo dentro, entre una visita y la siguiente lo que estuvo fuera (`mov-fuera`), sus permisos, observaciones e incidencias. Primero pinta lo que sabe el equipo (sirve sin señal: la base, `ca_accesos_movs` y la copia de 36 h con la cola: `lecturasLocales`, `estadoLocal`, `paresLocales`) y luego lo del servidor (`ACCESOS_PERSONA`). Dar salida y abrir su ficha en Personal siguen sólo para quien administra. Prueba: `persona_pantalla_test.js`. **La lista del turno es la MISMA en todas las tabletas** (guardias, la planta y Administración): lo que registran todas las cuentas en los turnos en curso por la hora (uno, o dos en el cambio de turno), cada renglón con «Registró: …» (la cuenta); lo que alguien registra antes o después del horario de su turno también sale («cuenta en el turno de …», sin número). **Se arma en el propio equipo con su copia** (`ca_accesos_copia`, por cuenta: los registros de las últimas 36 h de todas las tabletas, con el nombre y la empresa de la base, las cuentas, incidencias y observaciones; `COPIA`, `sincronizarCopia`/`pedirCopia`, `armarDesdeCopia`, `clasificarLocal` —la misma regla de `ControlAccesos::clasificar`—, `fueraDeSuTurno`): sin señal se sigue viendo, los filtros son al momento y cada `sincSeg` segundos (30, regla de `accesos-tarjeta.json`; con `performance.now()`, no con el reloj del equipo) pide sólo lo nuevo (`ACCESOS_COPIA`); si se borró algo, se omitió un periodo o cambió la base, baja todo otra vez. Abajo de los totales dice «Lo de todas las tabletas, al día a las … · se actualiza cada 30 s» (`#sinc-lista`). El historial (turnos anteriores, Administración y la planta) sigue con `LISTAR_ACCESOS`. **Filtros** (todos los perfiles, también el guardia): «Registró» (`#f-cuenta`: cada cuenta con lo que lleva en el turno; «(tú)» la propia) y «Empresa» (`#f-empresa`, la de la base del personal de cada ID; no se recuerdan: cada vez empiezan en «Todas», la lista general); con uno elegido, la lista (Todos, Entradas, Salidas, con «Ver anteriores»), sus totales («Sólo … En total (todas las cuentas y empresas): …» para comparar) y, con la empresa, En planta (y su Excel, con la columna Empresa) son sólo de lo filtrado; «Sin empresa o no está en la base»; sin filtro de empresa, cada renglón dice la empresa; lo de la cola del equipo se filtra con la copia de la base. Cada quien borra sólo lo suyo (Administración, todo). Incidencias, observaciones y el PDF del turno no se filtran. Botones **INGRESO TEMPORAL** y **SALIDA TEMPORAL** (cuidado 17: la credencial temporal y la foto de la INE, ventana `#v-tmp`, tarjeta «Credenciales temporales» con quién está dentro, y en «En planta» de Administración aparte; ENTRADA, SALIDA, INCIDENCIA, OBSERVACIÓN y la lectura continua rechazan una credencial temporal o una INE: `documentoAjeno`). Botón **OBSERVACIÓN** (cuidado 16): lee la credencial (o se escribe el ID; escrito, **varios a la vez**: una observación a cada uno), «¿Qué trae?» (con iconos) y comentario; **informativa y permanente**: sale en grande en cada lectura de esa persona (entrada y salida, botones y lectura continua) y en «Última credencial leída»; tarjeta «Observaciones del turno»; «En planta» marca a quien tiene una. La confirmación grande (`#hecho`) muestra sus observaciones (recuadro ámbar con iconos) y sus permisos uno por renglón con la **foto del equipo** (o su icono) y lo que dice el permiso; con algo de eso dura 5.5 s (tocarla la quita). **Pitido** al leer cada credencial (`pitidoLectura`: uno; dos tonos si hay algo que ver —observación, permiso vencido, fuera de la base—), con Web Audio; la app que pita sola (`disponible().pitido`) ya dio el normal. **Planta que lee QR** (CDU, cuidado 18): `LECTOR` es `CA_LECTOR_QR` (`js/lector-qr.js`), también sin la app; `opcionesLector`/`opcionesTmp` le pasan `qr` y `prefijosTmp` (con `tmp` en la temporal) y un QR no pasa por `corregirConBase` (`r.qr`). **La ficha de cada persona** (cuidado 20; `FICHAS` en `ca_accesos_fichas`, al día con la consulta de cada minuto: `paramsFichas`/`aplicarFichas`): en cada lectura, **su fotografía** para validar que sea ella (`htmlFotoPersona`; «Última credencial leída», «Buscar persona» y el panel de la lectura continua: `foto`); **la primera vez** (persona de la base sin foto: `faltaFoto`) la confirmación pide «Tomar su fotografía» / «Ahora no» y se queda al menos 4.5 s (no tapa la caseta: si no se toca, se quita sola y el botón sigue en «Última credencial leída»), y en la lectura continua con el lector de la página la cámara pasa sola a tomarla (`tomarFotoPersona`: `LECTOR.foto` de la página o, si no, la cámara del teléfono —`#per-archivo`, `capture=user`—; `guardarFotoPersona` la achica y va por la cola como `fotopersona` → `PERSONA_FOTO`; `FOTOS_SUBIDAS` la recuerda hasta que la lista la traiga); con **incidencias** (`incidenciasDe`: las de todas las casetas del último año y las de la cola) la pantalla va en **amarillo** (`.hecho.atencion`, `htmlIncidencias`; panel `amarillo` con `incTitulo`/`incTexto`/`incDetalle` en el lector de la página o renglones en la app: `incParaPanel`); **vetada** (`vetoDe`): su ENTRADA no se registra, la pantalla en **rojo** «ACCESO NEGADO» (`mostrarVetado`, también con los botones: `registrarTarjeta`) y el intento queda como incidencia `VETADO` (`anotarIntentoVetado`, una vez cada 2 min por persona); su SALIDA sí se registra, en rojo con el veto a la vista. La salida normal va en **azul** (el rojo es del veto). «Buscar persona» (`#per-ficha`, `pintarFichaPersona`): la foto (tomarla; ADMIN y PLANTA la quitan) y el veto («⛔ Vetar: negarle el acceso» → `#v-veto` con motivo y «hasta» opcional; «Quitar el veto»). Tarjeta **«Personas vetadas»** (`#tarjeta-vetos`, ADMIN y PLANTA). |
| `api/ControlAccesos.php` | Lógica del servidor del módulo (registros, turnos, puntos y equipos, en planta, PDF con mPDF). **`LISTAR_ACCESOS`**: la lista de todas las cuentas para todos (el guardia sólo turnos de estos días; sin turnos pedidos, los en curso por la hora: `turnosEnCurso`), con `cuentas` (quién registró y cuánto lleva), renglones `otro_turno` (registrados en las horas de la vista —`inicioTurno` a `cierreTurno`— que cuentan en otro turno) y `pulso` (si nada cambió, `sin_cambios` sin calcular). `LISTAR_ACCESOS` y `ACCESOS_EN_PLANTA` aceptan `empresa` (la clave de la empresa, o `-`: sin empresa o fuera de la base) y `LISTAR_ACCESOS` también `usuario` (`filtroUsuario`: la cuenta que registró): sólo lo filtrado, con `totales`/`total` de ello y `totales_todas`/`total_todas` de todo; la numeración (ENTRADA 015) sigue siendo la del turno; responden `empresas` (las de la base) y la `empresa` de cada renglón. **`ACCESOS_COPIA`** (`copia`, también el guardia; no el cliente ni el médico): la copia de cada tableta, los registros de las últimas 36 h (`HORAS_COPIA`; nunca más de 48) con `id` mayor que `desde_id`, como arreglos cortos `[id, uid, E\|S, capturado, ID, cuenta, turno, lugar, nota, nombre, en_base, empresa, recibido, con_foto, origen, nombre leído]`, con `n` y `suma` (cuántos y la suma de sus id hasta `tope`: si al equipo no le cuadra, pide todo), `base` (otra versión de la base: todo otra vez), `cuentas`, y las incidencias y observaciones de esas horas sólo si cambiaron (`inc_v`, `obs_v`). 1,204 registros: 17.5 KB la primera vez; sin nada nuevo, ~230 bytes. Pruebas: `api_empresas_test.mjs`, `api_lista_general_test.mjs`, `api_copia_test.mjs`. **`ACCESOS_PERSONA`** (`persona`, «Buscar persona»; también el guardia, no el cliente ni el médico): de un ID (con o sin ceros), sus lecturas de los últimos `dias` (30; hasta 180) con cada entrada y su salida (`emparejar`), `estado` (`tipo` dentro \| fuera \| sin_salida \| sin_registros, `desde`, `minutos`: la regla de En planta —dentro si su última lectura es una entrada de después del reinicio de las 05:30; con varias entradas seguidas, la última—), `resumen` (`entradas`, `salidas`, `visitas` completas de hasta 24 h como el tablero, `minutos_dentro`, `dias_con_entrada`), `ahora`, incidencias y observaciones. Prueba: `api_persona_test.mjs`. |
| `api/Observaciones.php` | **Observaciones** del botón OBSERVACIÓN (cuidado 16): informativas y permanentes. Tabla `accesos_observaciones` (uid, capturado, recibido, turno, lugar, ID y su clave, nombre de la base, origen, `articulos` —claves separadas por coma—, comentario, quién); nace completa (sin ALTER). Acciones `ACCESO_OBSERVACION` (con la llave de subida) y `OBSERVACION_ELIMINAR` (sólo para lo anotado por error: Administración AVBA, o quien la hizo en sus primeras 18 h). `paraTelefono` viaja en `ACCESOS_ALERTAS_16H` (`obs_v`, `obs_desde`): **todas**, pero sólo lo que le falta al teléfono (`obs_sin_cambios`, `obs_nuevas` o, si se quitó alguna o cambiaron los días omitidos, la lista completa `observaciones`); `deTurnos` en `LISTAR_ACCESOS` (las hechas en el turno, de todos los guardias) y `dePersona` en `ACCESOS_PERSONA` (todas). De la primera versión (se revisaba a la salida si cumplió) queda `accesos_revisiones` con `OBSERVACION_REVISAR`/`REVISION_ELIMINAR`, sólo para que lo que quedó en la cola de un teléfono no se atore; una página de entonces (manda `obs_firma`) recibe la lista vacía. Prueba: `api_observaciones_test.mjs`. |
| `api/Temporales.php` | **Credenciales temporales** (cuidado 17): tabla `accesos_temporales` (uid, `tipo` E\|S, `credencial` «ATC-0100», `clave` «ATC100» —la llave, sin guion ni ceros—, `nombre` —vacío: de la INE ya no se lee nada; lo traen sólo los de la primera versión—, `identificacion` foto (la foto de la INE, en el teléfono de quien registró) \| ine_reverso \| ine_frente \| escrito (los de la primera versión), origen, turno, lugar, quién; nace completa). Acciones `ACCESO_TEMPORAL` (también con la llave de subida; el nombre es opcional; la salida toma el nombre de su ingreso, si lo tiene, —la lectura anterior de esa credencial, de las últimas 16 h, es un ingreso— y, sin turno de guardia, su turno) y `TEMPORAL_ELIMINAR` (quien lo registró en sus primeras 18 h, o ADMIN). `Temporales::reglas` lee `temporal` de `api/accesos-tarjeta.json` (letras y de 3 a 4 dígitos: se escribe como viene —«0100» → ATC-0100, «3» → ATC-003— y la llave no lleva ceros, así «ATC-003» y «ATC-0003» son la misma; la salida se escribe como su ingreso). Van en `ACCESOS_EXISTEN`, `ACCESOS_COPIA` (`tmp_v` y `temporales`: los de las últimas 36 h, sólo si cambiaron), `LISTAR_ACCESOS` (`temporales` de los turnos, cada salida con su `ingreso` y cada ingreso con su `salida`; también en el pulso), `ACCESOS_EN_PLANTA` (`temporales`: dentro desde el reinicio de las 05:30), el PDF de datos del turno (tabla «Credenciales temporales» aparte) y los días omitidos (`Omitidos` también los cuenta). Prueba: `api_temporales_test.mjs`. |
| `api/Personas.php` | **La ficha de cada persona** (cuidado 20): su **fotografía** (tabla `personal_fotos`: uid, clave, codigo como viene en la base, `foto`/`foto_mini` en `uploads/accesos/personas/`, `tomada`, quién, `vigente` 1 \| NULL con llave única clave + vigente: **una sola** por persona; nace completa), sus **vetos** (tabla `personal_vetos`: motivo obligatorio, `hasta` opcional, quién, `vigente` 1 \| NULL —uno vigente por persona—, `quitado`/`quitado_por`/`quitado_motivo`; pasada su fecha `vencidos()` lo cierra con «Venció») y, para los teléfonos, sus incidencias. `PERSONA_FOTO` (caseta, Administración y la planta; por la cola, también con la llave de subida; sólo de IDs de la base —`NO_BASE`—; si ya tiene, `ya_tenia` y se queda la primera; un reenvío del mismo uid no la duplica), `PERSONA_FOTO_QUITAR` (ADMIN y PLANTA: una mal tomada; se vuelve a pedir), `VETO_AGREGAR`/`VETO_QUITAR`/`VETOS_LISTAR` (ADMIN y PLANTA), `rutaFoto` (`descargar.php?tipo=persona_foto&id=N[&m=1]`: caseta, ADMIN, PLANTA y servicio médico; sólo la vigente), `dePersona` (en `ACCESOS_PERSONA` como `ficha`: `foto`, `veto`, `vetos`, `puede_vetar`), `vetoDe` (`ACCESO_REGISTRAR` responde `vetado` si entra alguien vetado desde un teléfono que no tenía el veto: se registra —ya entró— y se avisa) y `paraTelefono` (en `ACCESOS_ALERTAS_16H`, sólo si la página manda `fotos_v`/`vetos_v`/`incp_v`: `fotos` [clave, id] o `fotos_nuevas`, `vetos` completos si cambiaron, `incp` o `incp_nuevas` —las incidencias con ID de los últimos `DIAS_INC` 365 días—, cada uno con su `_v` «cuántas.mayor id.suma» y `_sin_cambios`, como las observaciones). `ACCESOS_EXISTEN` también confirma las fotografías de la cola. Pruebas: `api_fichas_test.mjs`, `fichas_pantalla_test.js`. |
| `tablero.html` | **Tablero** (perfil CLIENTE; también PLANTA y ADMIN), con dos pestañas: **Accesos** y **Servicio médico** (`ca_tablero_vista`; ver `Medico.php`). **Personal de AVBA** (perfil AVBA; pedido del usuario: «un perfil únicamente para asistencia de AVBA»): el mismo tablero de Accesos **sólo con la gente de AVBA** (lo filtra el servidor: `Tablero::soloPersonal`), sin la pestaña Servicio médico, y además **«Asistencia por persona»** (`#c-personas`: días que entró, visitas, horas en planta, última lectura) y **«Entradas y salidas»** (`#c-movs`: cada entrada con su salida y el tiempo dentro, lo más reciente primero, de 200 en 200, con búsqueda); arriba, «Sólo el personal de AVBA · N credenciales». ADMIN lo ve igual con el selector **«Personas: sólo el personal de AVBA»** (`#personal`, `personal=avba`; también en las descargas). Accesos: periodo (turno de hoy, hoy, ayer, 7 y 30 días, mes, otras fechas; hasta 93 días), **«Sesión (inicio y fin)»** (`#f-sesion`: fecha y hora de inicio y de fin —por omisión la noche pasada—, la pide Administración para compartir con la planta el reporte de un turno; `sesion_desde`/`sesion_hasta`) y **horario** de cada día («Todo el día», «Turno de día» 05:30–17:30, «Turno de noche» 17:30–05:30 del día siguiente, «Otro horario» de… a…; no aplica a «Turno de hoy», a la sesión ni al servicio médico; el periodo, la sesión y el horario se recuerdan en `ca_tablero_periodo`; ver `Tablero.php`). **Con horario o sesión el reporte es POR ENTRADA** (`porEntrada`): la gente que entró en esas horas, con su salida aunque sea después (así el del día y el de la noche no se parecen): cifras «Siguen dentro», «Entraron», «Salieron», «Cuadre … (por entrada)» (entraron = salieron + siguen dentro + sin salida registrada; con varios días, una tabla por turno) y la gráfica de personas dentro «sólo quienes entraron»; cifras, gráficas con Chart.js (`js/chart/`, colores validados: entradas azul `#257de0`, salidas naranja `#f47230`, tiempo dentro en escala de azules), «Ver datos» de cada gráfica, quién está dentro e incidencias. Descarga Excel y PDF (el PDF lleva las gráficas que dibuja la pantalla). **Turno de hoy (desde 05:30)** (`hora_desde`; antes de las 05:30 el turno de hoy empezó ayer; la API sigue aceptando `hora_desde`/`hora_hasta`: un solo tramo del primer día al último): el **corte** es el fin o ahora. Con horario, el texto del periodo, «Cuadre de cada turno» (tabla, con varios días), la gráfica de personas dentro cortada entre turnos (con el día de cada uno) y por hora sólo las horas del horario; las descargas piden lo mismo que se ve. **Cuadre** sin horario (`Tablero::cuadre`, con la regla de En planta): dentro al inicio + entradas − salidas − sin salida al reinicio de las 05:30 = dentro al corte; aparte, entradas repetidas (ya estaba dentro), salidas de quien entró antes del reinicio (cuentan en su turno), salidas sin entrada y lecturas sin ID. Las cifras de las otras pantallas cuentan distinto: la lista por turno usa el turno de cada guardia y sus márgenes de 2 h, y «Hoy» empieza a las 00:00. |
| `api/Tablero.php` | Cálculos del tablero (acciones `TABLERO`, `TABLERO_EXCEL`, `TABLERO_PDF`): entradas, salidas, personas por ID, visitas (entrada con su salida; más de 24 h no cuenta en horas), personas dentro hora por hora o máximo por día, tiempo dentro, más horas, incidencias. **Horas en planta = horas hombre hasta el corte** (`horas_hombre_min`, `intervalos`): el tiempo dentro de cada persona en el periodo (el área bajo «personas dentro»): con su salida (si fue en las 24 h siguientes, como las visitas: quien dobla turno cuenta hasta que sale, aunque cruce las 05:30); quien sigue dentro, hasta el corte (ahora); sin salida registrada, hasta el reinicio de las 05:30 o su siguiente entrada (la regla de «En planta»); de varias entradas seguidas sin salida, desde la última; quien entró antes del periodo suma sólo lo de dentro del periodo; los periodos omitidos no suman. La caja dice cuánto es de quienes estaban dentro al corte (`hh_dentro_*`) y de entradas sin salida (`hh_sin_salida_*`); también por día y por persona (Excel y PDF), y «Personas con más horas en planta» (gráfica y PDF) va por horas hombre. El promedio por visita y «Tiempo dentro» siguen con las visitas completas. Prueba: `api_horas_test.mjs`. **Horario** (`horario` dia | noche | otro con `horario_de`/`horario_a`: `Tablero::horario`, `ventanas`): las horas se repiten cada día del periodo, un **tramo** `[s, e)` por día; el de noche (o uno que cruza la medianoche) termina al día siguiente y **cuenta en el día en que empieza**; los que todavía no empiezan no cuentan y, si el primero no ha empezado (la noche de hoy antes de las 17:30), es error y sugiere «Ayer». **Sesión** (`sesion_desde`/`sesion_hasta`, «AAAA-MM-DD HH:MM»: `Tablero::sesion`, tipo `sesion`, un solo tramo; el fin después del inicio, que ya haya empezado, hasta 93 días; `horario` responde `inicio` y `fin` para las descargas). **Con horario o sesión se cuenta POR ENTRADA** (pedido del cliente: el reporte del día y el de la noche salían casi iguales con el rango literal): `referencias` pone a cada salida la hora de su entrada (`_tr`; si su lectura anterior es una entrada de las últimas 16 h, la regla de `clasificar`) y todo va al tramo de su entrada; **`cuadreEntrada`** de cada tramo: `entradas_validas` (entraron, sin las repetidas) = `salieron` (con su salida aunque sea después del fin; `salieron_despues`) + `siguen` (su entrada es su última lectura y es de después del último reinicio, vista ahora) + `sin_salida`; aparte `entradas_repetidas`, `salidas_antes` (de quien entró antes del inicio: son del turno anterior), `salidas_sin_entrada`, `sin_id`; `modo` «entrada», `desde`/`hasta` (el tramo), `corte` (ahora) y las claves del otro cuadre para lo que las lea. Las horas hombre son las de su gente completas (hasta su salida; quien sigue dentro, hasta ahora), «personas dentro» cuenta sólo a su gente, `por_hora` agrega las horas después del fin en que salió, `en_planta` son los que siguen dentro (de todos los tramos), las incidencias y lecturas corregidas siguen por la hora en que se registraron; varios tramos: `por_dia[].cuadre` y `sumaCuadres` (todo se suma). Respuesta: `horario` (con `nombre` y `horas`), `turnos` (las horas de la planta), `tramos`, `en_curso`. Excel (Resumen «CUADRE POR ENTRADA», «Por día» con Entraron, Salieron, después del fin, Siguen dentro, Sin salida, de quien entró antes y sin entrada; hoja «Siguen dentro») y PDF («Cuadre del turno/de la sesión (por entrada)» o «Cuadre de cada turno», «Por turno»/«La sesión», «Siguen dentro»); el archivo lleva `_DIA`, `_NOCHE`, `_2200-0600` o `_SESION_1730-0530` (`rutaReporte` lo acepta). Sin horario (días completos o «Turno de hoy») sigue el cuadre de siempre. Prueba: `api_horario_test.mjs`. Archivos en `uploads/accesos/reportes/` (se borran al día). **Sólo el personal de AVBA** (`soloPersonal`: el perfil AVBA siempre; ADMIN con `personal=avba`; el cliente y la planta no cambian): `calcular` filtra las lecturas, las incidencias y las lecturas corregidas por las claves de `Asistencia::clavesPersonal` (sin ID no es de nadie), así todo lo que sale de ellas —cifras, cuadre, gráficas, dentro, horas hombre, Excel, PDF— es sólo de esa gente; responde `solo_personal` y `credenciales_personal`, `TABLERO` agrega `personas` (todas, por nombre) y `movimientos` (hasta `MOVS_PANTALLA` 3000, lo más reciente primero), `avisoBase` no dice nada (es de la base del cliente), el Excel y el PDF dicen «Personal de AVBA» y se llaman `TABLERO_AVBA_…` (`PREFIJO_PERSONAL`; `descargar.php` sólo le da ésos). Pruebas: `api_personal_avba_test.mjs`, `personal_avba_pantalla_test.js`. |
| `api/lib/xlsx.php` | Excel (.xlsx) propio, sin librerías ni extensión zip: hojas con títulos fijos, filtros, fechas y el ID como texto. |
| `personal.html` | **Personal y permisos** (ADMIN y PLANTA): la base de IDs y nombres (buscar, agregar, cambiar —cambiar el ID se lleva sus permisos—, quitar), **cargar Excel** (revisa primero: columnas reconocidas o elegidas a mano, nuevos, con cambios, renglones con problema —sin ID, sin nombre, un ID sin número (un nombre en la columna del ID) o el mismo ID con dos personas distintas: no se cargan—; el mismo ID con la misma persona queda el último renglón; no quita a nadie), descargar Excel, IDs leídos en la caseta que no están en la base, y **permisos** por ID con checklist (**herramienta o material** —lo que trae o saca; «qué es» es opcional: de herramienta común o un juego basta la casilla y la foto, de una o dos piezas se escribe, p. ej. «manguera hidráulica»—, celular, computadora, **radio**, otro), **foto del permiso** (pase o resguardo), **foto del equipo** (la herramienta, el celular, la laptop, el radio: `foto_equipo`, tabla `personal_permisos_fotos`) y/o datos del equipo, y vigencia. **Varios equipos de una vez** (pedido del usuario: «hay personas que tienen varios permisos, de radio, teléfono, computadora… y necesitamos la evidencia»): una sola foto del pase y, por equipo (`#pm-eqs`, «+ Agregar otro equipo», hasta 8), su tipo, su foto y sus datos; se guarda **un permiso por equipo** (cada uno con la foto del pase y la suya, uno tras otro); si uno falla a medio camino, los que ya quedaron dicen «✓ ya guardado» y al volver a guardar no se repiten (`marcarGuardado`). Un permiso «Otro» cuyos datos dicen radio (los de antes) se ve como radio (`tipoVisto`). Prueba: `permisos_equipos_pantalla_test.js`. **Cargar permisos** (`PERMISOS_IMPORTAR`, `Personal::importarPermisos`): una lista de equipos ya autorizados en Excel, un renglón por equipo (ID, nombre —debe ser el del ID—, tipo de equipo, marca, modelo, serie; vigencia y referencia opcionales); revisa antes de guardar, no repite un equipo que la persona ya tiene (misma serie) y cada renglón queda como un permiso (`origen` «excel»). `personal.html?id=287` abre a esa persona. En la planta que lee QR, «Imprimir QR» (`#b-qr` → `qr.html`). Con IDs automáticos (CDU): «Cargar Excel» explica que basta el nombre (`#imp-ayuda-auto`), la revisión dice «Se les va a poner ID a N personas: del 10001 al …» con la tabla de quién recibe cuál, los parecidos («¿Es la misma persona?») y los del mismo nombre con otro puesto, y al cargar ofrece «Imprimir los QR de las N personas nuevas» (`rangoIds` → `qr.html?ids=10001-10245`); «+ Agregar persona» deja el ID vacío («Lo pone el sistema (10006)», `IDS`) y, si ya hay alguien con ese nombre, el segundo «Guardar» lo agrega (`mismoNombre` → `aunque_exista`). **Copia automática desde Drive** (tarjeta `#c-drive`, cuidado 19): el estado («Activa», «En pausa», «Sin noticias», «Esperando al script»), la última revisión del script de Google, la copia más nueva con lo que se cargó solo y la tabla de lo que no y por qué, «Revisar y cargar» (`abrirImp(copia)`: la ventana de «Cargar Excel» con `copia_drive` en lugar del archivo), «Descargar», «Copias anteriores»; ADMIN la activa (`#v-drive`: genera la clave y el script de Google —`scriptDrive`, con la dirección de la planta— y el manifiesto `MANIFIESTO_DRIVE`, con «Copiar» y los pasos), cambia la clave y la pausa. Se pone al día cada minuto. Prueba: `drive_pantalla_test.js`. |
| `api/Personal.php` | La base del personal (`personal`, llave = ID sin ceros) y sus permisos (`personal_permisos`; tipos `Personal::TIPOS`: HERRAMIENTA («Herramienta o material»; antes «Resguardo de herramienta»; en el Excel también «material», «manguera», «pulidora»), CELULAR, COMPUTADORA, RADIO —el radio portátil, en el Excel también «walkie talkie», «radiocomunicador» o «handy»: `tipoDeEquipo`—, OTRO; quitar = `activo` 0, queda historial; la foto del pase en `foto` y la del equipo en `personal_permisos_fotos`, clase E: `con_foto_equipo`, `descargar.php?tipo=permiso_foto&que=equipo`). Acciones `PADRON_*` y `PERMISO_AGREGAR`/`PERMISO_QUITAR`. **Empresas** (filtro por empresa): `Personal::empresas` (la de cada ID y la lista `{clave, nombre, personas}`, el nombre como más veces viene escrito), `claveEmpresa` (mayúsculas, sin acentos, puntos ni comas: «S.A. de C.V.» = «SA DE CV»; la página usa la misma regla), `filtroEmpresa` y `deEmpresa` (sin ID no es de ninguna). `PADRON_CAJA`: la copia para el teléfono de la caseta, con versión (`ca_ajustes.padron_version`). `registrar` e incidencias guardan el **nombre de la base** si el ID está (`Personal::nombreDe`). **Lo que se guarda y se muestra es siempre el nombre de la base por ID** (al registrar: lectura validada, cuidado 13; al consultar: `Personal::datosDeBase`/`conNombresDeBase`, que además pone `en_base`): lista del turno, PDF de fotos y de datos, En planta y avisos de 16 h, movimientos por ID, incidencias, tablero con su Excel y PDF, y servicio médico (también compañía y cargo), aun en registros hechos antes de que la persona estuviera en la base. De quien no está en la base no hay nombre: se muestra lo que leyó la cámara (`accesos_lecturas`, por el uid del renglón o lo más leído de ese ID; en registros de antes, lo que quedó en `nombre`), limpio, en mayúsculas y **siempre marcado «(leído por la cámara)»** (también en las pantallas de `accesos.html`: `en_base === false`). **Empresa** (de la base) en el tablero (pantalla: personas con más horas, quién está dentro, incidencias; Excel: Movimientos, Por persona, Incidencias, En planta; PDF: las mismas tablas) y en el PDF de datos del turno; quien no está en la base sale «No está en la base», con lo leído y la nota «(leído por la cámara)» (`nombreLeidoLimpio`: sin la etiqueta «NOMBRE» partida —«NONBRE», «NOMIBRE»— y vacío si lo leído es otro renglón de la credencial —alergias (también «ALEF GIAS», «NEGADAS», «PENICILINA»), tipo de sangre, empresa, NSS— o no llega a dos palabras; también en la lista del turno, En planta y la lista de IDs que no están en la base, que además dice de quién parece ser: `es`/`sugerido`/`parece` en `PADRON_FALTANTES`). **ID mal leído** (`Personal::identificarMalLeidos`, tablero y PDF de datos del turno): quien no está en la base y tiene el ID a un dígito (uno distinto o uno de más) del de una persona de la base cuyo nombre coincide con el leído (`nombreParecido`) es ella: su nombre y empresa con la nota «ID mal leído: es el X» (y si ya aparece en la lista, lo dice); sin el nombre no se adivina. **Aviso** arriba (pantalla, Resumen del Excel y PDF: `Tablero::avisoBase`, renglones; `aviso_base` en `TABLERO`): base vacía, o cuántas personas del periodo no están, por tipo —IDs más altos que el más alto de la base hasta `MARGEN_NUEVOS` (300): personas nuevas que dar de alta; IDs dentro de sus números que faltan: revisar el Excel; los demás: ID que no existe, mal leído—, cuántas se identificaron por número y nombre, y los IDs con el mismo nombre y empresa en la base que aparecen los dos (`kpis.fuera_*`, `corregidos`, `dobles`, `max_id_base`). **Nunca se le pone a un ID el nombre de otra persona sin esa evidencia.** Prueba: `api_nombres_test.mjs`. **`QR_ETIQUETAS`** (`etiquetasQr`, ADMIN y PLANTA; NOMINA sólo `asistencia` o IDs de su personal —los demás en `no_son`, sin decir si están en la base; `empresas` le responde la lista vacía y `solo_asistencia`—): las etiquetas QR para imprimir (`quien` todos \| empresa \| ids \| temporales \| asistencia —el personal de AVBA: las credenciales ligadas a colaboradores activos, `Asistencia::clavesDeColaboradores`, opcional `planta_id`— \| empresas —la lista para elegir, con `asistencia`: cuántas—), de 300 en 300 (`QR_LOTE`, `desde_n`/`siguiente`), cada una con `texto`, `titulo`, `nombre`, `empresa`, `n` y `d` (el QR en un path de SVG, corrección H); los IDs que no están, en `no_estan`. **IDs que pone el sistema** (la planta con `ids.automaticos`, CDU; cuidado 18): `siguienteId` (después del más alto de la base y de `ca_ajustes.ids_ultimo`, desde el de la regla: un ID nunca se repite aunque se quite a la persona), `anotarUltimoId`, `candadoIds`/`soltarCandado` (`GET_LOCK` por base: dos cargas a la vez no ponen el mismo); `importar` también carga una copia de Drive guardada (`copia_drive`, sólo la más nueva; al aplicar la marca «cargada») y, con `solo_seguro` (la copia automática, cuidado 19), guarda sólo lo seguro y responde `retenidos` (`motivoParaRevisar`: un cambio de nombre —salvo acentos, espacios o puntos—, de cómo se escribe el ID, un ID nuevo con letras, de más de 6 números o más de `MARGEN_NUEVOS` arriba del más alto de la base; con IDs automáticos, un nombre parecido al de la base o el mismo nombre con otro puesto, antes de darle ID) y `aplicados`; sólo si escribió algo sube la versión de la base. `importar` acepta el Excel sin columna de ID (`ids_automaticos`): quien viene sin ID (o con algo sin números, como «PENDIENTE») y ya está en la base con ese nombre (`letras`/`formasDeNombre`) conserva su ID —con dos personas de ese nombre en la base no se carga: «escribe su ID»—, el mismo renglón dos veces se carga una vez, el mismo nombre con otro puesto o empresa es otra persona (`homonimos`), los demás reciben el siguiente en el orden del archivo (después de los IDs que traiga el mismo archivo; los nuevos entran con `INSERT`, nunca encima de alguien) y un nombre parecido al de alguien de la base se avisa (`parecidos`, con `nombreParecido`); responde `asignados`, `asignado_desde`/`asignado_hasta`, `ids_asignados`, `por_nombre`, `muestra_asignados`. `agregarConIdsNuevos` (personas nuevas con los siguientes IDs, en orden y con el candado, y lo que haya que hacer con cada una —ligarla— en cuanto entra; sube la versión de la base): lo usa «Darles credencial» de la asistencia. `guardar` sin ID en esa planta le pone el siguiente (`asignado`); con el nombre de alguien que ya está responde `mismo_nombre` y sólo con `aunque_exista` lo agrega. `listar` responde `ids` {automaticos, siguiente}. `QR_ETIQUETAS` acepta IDs de corrido («10001-10050»). |
| `api/Drive.php` | **Copia automática de la base del personal desde Drive** (`CopiaDrive`, cuidado 19). `DRIVE_COPIA` (sin sesión, sólo POST, con la clave: la manda el script de Google cada hora; sin archivo sólo anota la revisión; con archivo lo guarda en `uploads/accesos/drive/` como `BASE_DRIVE_<fecha>_<huella>.xlsx`, `DIAS_COPIAS` 14, y lo carga con `procesar`). Tabla `personal_drive` (recibido, archivo, nombre, modificado, bytes, huella sha256, `resultado` cargada \| revisar \| retenida \| error, `resumen` JSON con el mensaje, las cifras y los `retenidos`, `cargada`/`cargada_por`; nace completa); en `ca_ajustes`: `drive_clave` (sólo la huella sha256 de la clave), `drive_clave_fecha`, `drive_pausa`, `drive_revisado`, `drive_modificado`, `drive_nombre`, `drive_enlace`. `procesar`: «Cargar Excel» (`Personal::importar`) a nombre de «COPIA AUTOMATICA DE DRIVE»: revisa; con la base vacía o más personas nuevas que `NUEVOS_MIN` 30 o el 10 % de la base, `retenida` (no carga nada); si no, aplica con `solo_seguro`. `DRIVE_ESTADO` (ADMIN y PLANTA: el estado, `sin_noticias` a las `HORAS_SIN_NOTICIAS` 3, las últimas 30 copias), `DRIVE_CLAVE` (ADMIN, POST: clave nueva, la anterior deja de servir; guarda el enlace) y `DRIVE_PAUSA` (ADMIN, POST; en pausa lo que llega no se recibe: `recibido` false, el script lo vuelve a mandar). Sólo la copia más nueva se carga a mano (`esLaUltima`). Pruebas: `api_drive_test.mjs`, `drive_pantalla_test.js`. |
| `medico.html` | **Servicio médico** (perfil MEDICO; también ADMIN): toma de **tensión arterial**. 1) ¿Quién es?: escanear la credencial con la app (`LectorTarjeta.leer`, sin foto, con los `ids` de la base), escribir el ID o, sin credencial, el nombre; nombre y compañía salen de la copia de la base (`ca_padron`). 2) Sistólica/diastólica (con 3 dígitos pasa sola a la diastólica), frecuencia cardiaca, observaciones; **APTO / NO APTO automático** con los límites de `api/medico.json` (si marcan otro, pide la razón); la hora y quién tomó se guardan solos. «Volver a tomarle» (2.ª toma). Sin señal: cola propia `ca_medico_cola` (uid, se manda sola) y las tomas de hoy en `ca_medico_hoy`. La app abre `accesos.html`, que manda aquí al perfil MEDICO. En la planta que lee QR escanea con `CA_LECTOR_QR` y no pide otra versión de la app (cuidado 18). |
| `api/Medico.php` | Tabla `medico_tomas` (uid, capturado, ID, nombre/compañía/cargo de la base, `en_base`, sistólica, diastólica, frecuencia, `categoria` NOM-030, `calculado` y `resultado` A/N, `toma` del día, observaciones, quién tomó). Acciones `MEDICO_REGLAS`, `MEDICO_REGISTRAR`, `MEDICO_EXISTEN`, `MEDICO_LISTAR` (hoy, todo el servicio médico), `MEDICO_PERSONA`; para el tablero `MEDICO_TABLERO`, `MEDICO_EXCEL` y `MEDICO_PDF` (ADMIN, PLANTA, CLIENTE; archivos `MEDICO_*` en reportes). Cada persona cuenta **una vez por día con su última toma**. El PDF es la bitácora en hoja horizontal (N.º, fecha, hora, ID, nombre, compañía, T. A., F. C., apto/no apto con X, observaciones, tomó) con cifras, no aptos y las gráficas de la pantalla. Los días omitidos tampoco cuentan. |
| `asistencia.html` | **Control de asistencia AVBA** (perfiles ASISTENCIA y NOMINA; también ADMIN). **Pase de lista**: planta (si la cuenta tiene una sola, fija) y día (quien pasa lista: «Hoy / Ayer»; quien administra: cualquier día), cifras (asistieron, no asistieron, sin marcar), buscar, filtros, y por colaborador dos botones grandes **Asistió / No asistió** (el último toque cuenta; dice quién marcó y a qué hora). Sin señal: las marcas esperan en `ca_asis_cola` (uid, `planta_id`, llave de subida; reemplaza lo que esa cuenta no ha mandado de la misma persona y día; lo propio se manda con la sesión —también desde las otras pantallas (`pendientes.js` usa la sesión del teléfono) y, si venció, con la llave— y lo de otras cuentas con su llave; lo que ya llegó se pone en la lista guardada para que sin señal no regrese a «Sin marcar»; si la memoria está llena suelta primero las listas guardadas y, si aun así no cabe, avisa; lo rechazado no cuenta como marcado, se avisa en el renglón y se quita a la semana) y la lista de cada planta y día en `ca_asis_cache` (por cuenta; sin la del día, la última de la planta sin sus marcas). «Hoy / Ayer» es relativo: pasada la medianoche con la pantalla abierta cambia solo, y si la fecha del teléfono no es la del servidor lo avisa. Administración (pestañas; empieza en la primera, «Llegadas por turno», o en la última que usó: `ca_asis_vista`): **Llegadas por turno** (pedido del usuario: «a qué hora llegaron quienes llegaron en el turno de la mañana, en el turno de la noche… sólo del personal de AVBA. Todos checan en el mismo ingreso»; `ASIS_TURNOS`, `#v-turnos`, `cargarTurnos`/`pintarTurnos`): día (anterior, hoy, siguiente; no se mueve solo a la medianoche: el turno de noche sigue) y planta (o todas), cifras (turno de día, turno de noche, «Todavía no pasan su credencial» —un día pasado, «Sin entrada»—, sin credencial y, hoy, «Dentro ahora»), buscar, y una tarjeta por turno con cada quien por hora de llegada: la hora en grande, nombre, N.º, puesto y planta, «Salió a las 17:48 · 12 h 10 min en planta» (con el día si fue al siguiente), «● Sigue dentro · lleva …» (contado con la hora del servidor), «Sin salida registrada» o «Administración le dio salida…», sus movimientos si salió y volvió, lo marcado a mano y el aviso; después quien no pasó su credencial con su última llegada (de qué turno, a qué hora y su salida; primero los de día) y, cerrado, quien no tiene credencial. Hoy, antes de las 15:30, el turno de noche dice «El turno de noche de anoche está en el día de ayer · Ver ayer ›». Se pone al día cada minuto (con `firma`: si nada cambió el servidor sólo lo dice). Prueba: `asistencia_turnos_pantalla_test.js`. **Semana** (7 días desde la fecha elegida —por omisión el lunes—, por planta, ✓ ✗ ·, totales y Excel), **Colaboradores** (N.º de empleado opcional y único, nombre, planta, puesto; dar de baja conserva el historial; **«Cargar Excel»**: la base de altas tal cual —ver `ASIS_IMPORTAR`—: se elige el archivo, se revisa —a qué planta va cada hoja, con un selector: crear la planta, una que ya existe o no cargar; nuevos, con cambios, renglones que no se cargan con su hoja y renglón, avisos— y se guarda; el archivo se copia a la memoria al elegirlo (`CARGA.archivo`: lo que se revisa es lo que se guarda aunque después cambie en el disco; para cargar lo corregido se elige otra vez) y viaja en la revisión y otra vez al guardar; mientras se guarda no se puede cancelar ni cambiar plantas, y lo guardado siempre se avisa; al volver de otra pestaña con la revisión abierta se revisa de nuevo; las listas largas dicen cuántos más hay), **Plantas** (agregar, cambiar nombre, cerrar sólo sin gente activa) y **Cuentas** (las de pase de lista con sus plantas; ADMIN también crea las de NOMINA). **Asistencia automática** (cuidado 15): en el pase de lista, quien tiene su credencial ligada sale solo con «entró a las 06:05 · Por la caseta» (o «salió a las… · sin entrada registrada»), «todavía no pasa su credencial por la caseta» (hoy) o «Sin entrada» (un día pasado); quien no, «Sin credencial: pásale lista». Lo que se marque a mano después gana y, si es una falta con registro de la caseta, se avisa (⚠ `aviso`); tocar «Asistió» a quien ya marcó la caseta no hace nada, salvo confirmar a mano una que trae algo que revisar. La lista y las cifras se refrescan cada minuto. Semana: «SE» (sin entrada) con su columna, fondo azul lo que salió de la caseta, raya ámbar y la lista «Para revisar». Colaboradores: arriba, cuántos «se agregaron solos» de la base del cliente (`#c-base`: el personal con empresa AVBA, cuidado 15; quien entre después a la base se agrega solo y a quien se dé de baja no se le vuelve a agregar), la credencial de cada uno, **«Ligar credenciales»** (la revisión por nombre contra la base del cliente: cuántas «se ligaron solas» —las seguras, marcadas así en los ya ligados—, «Listos para ligar» —ya marcados; con la liga automática casi nunca hay—, «Elige tú» —casillas, o sólo una si son dos personas—, «No los encontramos» y los ya ligados; «Contar sus entradas desde» y, de las que se ligaron solas, desde cuándo cuentan con «Contar desde antes…» —`desde_auto` en `ASIS_CREDENCIALES_GUARDAR`: mueve ese día hacia atrás, sólo las automáticas, nunca hacia adelante ni antes de lo que la credencial contó para otra persona; para cuando la caseta ya llevaba días registrando antes de cargar la lista—) y, en la ficha, «Número de su credencial de acceso» (no es el de empleado; al agregar una pregunta desde cuándo cuenta y al quitarla, «ya no la usa» o «nunca fue suya»; viaja sólo si cambió, con `credenciales_antes`; cada credencial dudosa se pregunta por separado). En la planta que pone sus IDs (CDU; cuidado 18), **«Darles credencial (N)»** (`#c-dar`, panel `#c-nuevas`: la revisión con la tabla de quién recibe qué ID, «Se llaman como alguien de la base del personal» —a quién se parece; «Es otra persona: darle su propia credencial»— y «No se les da»; al darla, «Listo…» con la tabla e «Imprimir sus QR») y «Darle credencial» en el renglón de quien no tiene; el aviso de los que no tienen credencial lo dice; en la que lee QR, «Imprimir QR» (`#c-qr`, `qr.html?quien=asistencia`). Prueba: `cdu_asistencia_pantalla_test.js`. Los errores de red se dicen en español (`msgError`). Sin otro menú: «Cambiar mi contraseña» y «Salir» en la misma pantalla. **Vista previa** (pedido del usuario: «ver exactamente cómo lo vería la persona que ve todos los temas de asistencia por planta»; ADMIN y NOMINA): «👁 Ver la pantalla como la ve:» (`#vp-elegir`, las cuentas activas que maneja, agrupadas por planta —«Pasa lista en Planta Norte», «…en todas las plantas», «Administración de asistencia (Nómina)», ésta sólo para ADMIN—) o «👁 Ver como» en cada cuenta de la pestaña Cuentas: la página se vuelve a abrir como `asistencia.html?como=<id>` (la cuenta elegida, con su nombre y perfil, en `sessionStorage` `ca_asis_como`; con la dirección sola se le pregunta al servidor con `SESION`) y se arma **exactamente como la de esa cuenta** (sus pestañas, sus plantas, «Hoy / Ayer» o cualquier día; cada consulta lleva `como` y el servidor responde como ella), con la franja fija «👁 Vista previa: así ve la asistencia … Aquí sólo se ve» (`#previa`) y «Salir de la vista previa» (regresa a la pantalla de quien administra, en su pestaña). **Aquí sólo se ve**: `api()` no manda nada que no sea consulta (`CONSULTAS`), tocar «Asistió» lo dice y no marca, no se sube la cola (`enviar`) ni se carga un Excel (`enviarCarga`), y lo de la asistencia no se lee ni se guarda en el equipo (`leer`/`guardar`/`poner`/`quitar` usan la memoria de la página: no se mezcla con lo de quien administra ni con lo de esa cuenta); «Salir» y «Cambiar mi contraseña» no salen (serían de quien administra). Prueba: `asistencia_vista_previa_pantalla_test.js`. |
| `api/Asistencia.php` | Tablas `asis_plantas`, `asis_colaboradores` (`numero` único o NULL, `planta_id`, `activo`, `creado`), `asis_marcas` (uid único, `fecha` de la lista, colaborador, planta, `estado` A/F, `capturado`, quién: **cuenta la última por `capturado` y luego id**; nada se borra) `asis_cuenta_plantas` (sin renglones = todas) y `asis_cambios_planta` (cada cambio de planta de un colaborador, con la hora: así se sabe en qué planta estaba a la hora de una marca; sin ALTER, que el hosting no deja). Acciones `ASIS_INICIO` (plantas de la cuenta con las cifras del día), `ASIS_LISTA` (con `firma`: `sin_cambios`; una planta cerrada sólo la consulta quien administra; **cada quien sale en una sola lista**, la misma regla del inicio y la semana: el activo en su planta de ahora, el de baja en la de su marca de ese día; quien administra ve además a quien se dio de baja después de ese día, para corregir sus días sin marcar), `ASIS_MARCAR` (varias a la vez, responde por uid; un uid que ya llegó responde «ya estaba» antes de revisar nada; la hora de la marca nunca es posterior a su llegada; quien pasa lista —y cualquier marca que llega con la llave de subida, también de NOMINA—: la fecha es el día de la captura o el anterior, nunca futura; NOMINA y ADMIN con su sesión, cualquier fecha; sólo en las plantas de la cuenta: la planta es la que tenía el colaborador a la hora de la marca (`asis_cambios_planta`; la que diga el teléfono no cuenta); de un dado de baja sólo llega lo marcado antes de la baja; el error no dice de quién es el número), `ASIS_PLANTAS`, `ASIS_PLANTA_GUARDAR`, `ASIS_COLABORADORES`, `ASIS_COLABORADOR_GUARDAR`, `ASIS_IMPORTAR` (`Asistencia::importar`, NOMINA y ADMIN, por POST con el archivo: **carga a los colaboradores desde el Excel de altas**. El Excel real trae **una hoja por planta** y, en cada hoja, **un bloque por puesto**: el renglón de títulos de cada bloque dice el puesto donde van los nombres («PUESTO | NSS | N-ALTA | CURP | OBSERVACIONES | SEGURO | ZAPATO | PLAYERA», celdas desde la columna B; un bloque puede no repetir todos los títulos y sigue con las columnas del anterior —o, si es el primero de la hoja, con las del primer renglón de títulos completo—, salvo las que ya ocupa con otra cosa: así el CURP nunca queda como número) y hay una hoja con la lista de asistencia, que no se reconoce y no se carga. **Renglón de títulos** (`esTitulos`): trae el NSS, el número o «NOMBRE» y además otro título (de los que se usan o de los demás de una base de altas, `otrosTitulos`: ZAPATO, PLAYERA, SEGURO, OBSERVACIONES…); con un solo título y nada más, sólo si está en la misma columna que en el bloque anterior y el renglón no trae números: una persona con «NSS» en sus observaciones o con «NO ALTA» donde va su número no es un renglón de títulos. **Columna de los nombres** (`columnaDelNombre`): «NOMBRE» o la que está justo antes del NSS, el número o el CURP; si el bloque repite esos títulos en las mismas columnas o esa celda viene vacía, sigue la del bloque anterior (nunca se toma el NSS por el nombre; si aun así donde van los nombres hay un número, el renglón no se carga y el dato no se repite en la respuesta). Un libro guardado como «Open XML estricto» también se lee completo. `titulosDe` reconoce NSS (también «IMSS», «SEGURO SOCIAL», «AFILIACIÓN»), CURP, el número («N-ALTA», «N.ALTA», «N EMPLEADO», «N.º de empleado»…; un «No.» solo es un consecutivo y «NO ALTA» es un dato: no cuentan), NOMBRE, PUESTO y PLANTA; también sirve una lista sencilla o un .csv con esas columnas. De cada persona se toman **nombre, número, planta (columna PLANTA o la hoja) y puesto (columna PUESTO o el título del bloque)**; **NSS, CURP y lo demás no se guardan ni salen en la respuesta**. `modo` revisar | aplicar; `plantas` {hoja o planta del Excel: id \| 'nueva' \| 0}: por omisión, la planta con el mismo nombre (`clavePlanta`: comparado como lo compara la llave única de la base, Ñ = N) o crearla; una hoja oculta no se carga sola; una planta cerrada o un archivo sin planta detienen el guardado. A quien ya está (por su número, con un nombre que coincida —`mismoNombre`: iguales, o todas las palabras del más corto están en el otro, o una sola palabra distinta y parecida como SOLIS/SOLIZ; **compartir dos palabras no basta**, dos personas con los mismos nombres de pila no son la misma—; por el mismo número escrito con otros ceros, «7» y «007», si el nombre coincide, también entre dos hojas del mismo archivo; o por su nombre exacto) sólo le actualiza nombre, el número que le falte, puesto y planta —con su renglón en `asis_cambios_planta`—. **No da de baja ni reactiva a nadie**: los dados de baja que vienen y los activos que no vienen sólo se avisan. No se cargan (con su hoja y renglón): lo que no parece un nombre, el mismo número con dos personas distintas, un número que ya es de otra persona, el mismo nombre con otro número, un nombre repetido sin número. Un número que no es un solo número («415/416», «NO ALTA») o que parece un CURP o un NSS se carga sin número, con aviso. Los números se guardan tal cual, con sus ceros), `ASIS_CUENTAS`, **vista previa** (`vistaPrevia`: con `como` = el id de una cuenta activa que maneja quien pregunta —`rolesQueManeja`: ADMIN las de pase de lista y Nómina, NOMINA las de pase de lista—, el enrutador responde como esa cuenta, con sus mismas reglas y lo que su perfil le rechaza; sólo las consultas de `VISTA_PREVIA` —`SESION`, `ASIS_INICIO`, `ASIS_LISTA`, `ASIS_TURNOS`, `ASIS_SEMANA`, `ASIS_PLANTAS`, `ASIS_COLABORADORES`, `ASIS_CREDENCIALES`, `ASIS_CUENTAS`—; lo demás, y `como` de quien no administra o de una cuenta desactivada, 403 `VISTA_PREVIA`), `ASIS_CUENTA_CREAR`/`ASIS_CUENTA_EDITAR` (con `Auth::crear`/`editar`: NOMINA sólo cuentas ASISTENCIA y no cambia perfiles; ADMIN, ASISTENCIA y NOMINA; la cuenta y sus plantas se guardan juntas —transacción— y una planta que no existe es error, nunca «todas»), `ASIS_TURNOS` (`turnos`, sólo NOMINA y ADMIN, por GET: **llegadas por turno** de un día —`fecha`, por omisión hoy; nunca futura— y una planta —`planta_id`, 0 todas—: cada colaborador cuya asistencia de ese día salió de la caseta —la MISMA regla de la lista y la semana: `asistenciasDe` con `lecturasDeLigas`/`plantaDeAsistencia`, que también usa `asistenciasDeAccesos`— va en `turnos[]` (`clave` D \| N, `nombre`, `cambio` 05:30 \| 17:30, `desde` 03:30 \| 15:30, `personas`) según `turnoDeLlegada`: una entrada cuenta en el turno que empieza hasta `LLEGA_ANTES_MIN` (120) minutos después —quien llega temprano llega a ese turno: de 03:30 a 15:29 el de día; lo demás, el de noche; lo de 00:00 a 03:29 queda en su día de calendario, «entró de madrugada», como la asistencia—; una asistencia que salió de una salida sin entrada, en el turno de esa salida (`ControlAccesos::turnoDe`). Cada persona con `llego` y `salio` (fecha y hora completas: la salida del turno de noche es del día siguiente), `salio_admin`, `dentro`, `minutos` (de su llegada a su salida), `notas`, `movs` (sólo si salió y volvió) —`jornadaDe`: las lecturas SUYAS que siguen hasta que se va y vuelve a otro turno —una entrada `SALIO_Y_VOLVIO_H` horas o más después de su última salida—, su siguiente asistencia o 24 h; la salida es la última si después no volvió a entrar; sin salida, `dentro` hasta el reinicio de las 05:30 que sigue al inicio de su turno (la regla de En planta, salvo que a quien llega de 03:30 a 05:29 el reinicio de esa mañana no lo saca)—, `marca` (lo marcado a mano ese día) y `aviso` (`ultimasMarcas`). `sin_entrada`: credencial ligada ese día (`diasConCredencial`) sin asistencia de la caseta, con `ultima` (su última llegada de las dos semanas anteriores: `fecha`, `turno` y su jornada), primero los de día; `sin_credencial`. Cada quien en una sola planta, la regla de la lista; un dado de baja sólo con algo ese día o si se dio de baja después. `cifras` (`dia`, `noche`, `sin_entrada`, `sin_credencial`, `dentro`), `accesos`, `firma` —`sin_cambios`— y `ahora`, la hora del servidor (fuera de la firma). Pruebas: `api_asistencia_turnos_test.mjs` y `asistencia_turnos_pantalla_test.js`), `ASIS_SEMANA` (`INICIO_SEMANA` 1 = lunes; cada quien en su planta de ahora —de baja, la de su última marca—; «sin marcar» sólo días pasados desde el alta y, de quien se dio de baja, hasta el día anterior a la baja —`actualizado`, que no se mueve si se edita a alguien que sigue de baja—; no se reactiva a nadie en una planta cerrada) y `ASIS_SEMANA_EXCEL` (hojas Semana y Marcas —el historial con quién, la planta donde se marcó y cuándo llegó cada marca, de las mismas personas—; `ASISTENCIA_*.xlsx` en reportes, se borra al día). La hora del servidor es `ControlAccesos::ahora()` (las pruebas la fijan). **El personal de AVBA sale solo de la base del cliente** (cuidado 15: `traerDeLaBase`, `plantaDelPersonal`, `esEmpresaPropia`, tabla `asis_desde_base`; `ASIS_COLABORADORES` responde `de_la_base`, cuántos activos se agregaron así). **Asistencia automática** (cuidado 15): tabla `asis_credenciales` (la liga colaborador ↔ credencial de acceso, con su historial), acciones `ASIS_CREDENCIALES` (revisar: antes liga sola lo seguro —`ligarSeguras`— y propone lo demás por nombre: `propuestas`) y `ASIS_CREDENCIALES_GUARDAR` (ligar y quitar), `credenciales` en `ASIS_COLABORADOR_GUARDAR` y en `ASIS_COLABORADORES` (`credencial_mal`, `sin_credencial`, `por_revisar`; también `ids_automaticos` y `qr`, de la planta). **`ASIS_CREDENCIAL_NUEVA`** (`credencialesNuevas`, POST, NOMINA y ADMIN, sólo en la planta con IDs automáticos —CDU, cuidado 18—: `modo` revisar \| aplicar, `ids`, `otra_persona`; responde `nuevas`, `en_base`, `omitidos`, `empresa` y, al aplicar, `qr`) y `clavesDeColaboradores` (las credenciales de su personal, para sus QR). Prueba: `cdu_asistencia_test.mjs`. `ASIS_INICIO` (`accesos`), `ASIS_LISTA` (`ahora`, y por colaborador `origen` lista | accesos, `entro`, `salio`, `nota`, `aviso`, `credencial`, `entro_ayer`), `ASIS_MARCAR` (`visto` de cada marca, en `asis_marcas_vio`), `ASIS_SEMANA` (`caseta`, `avisos`, `sin_entrada_dias`, `sin_entrada`) y su Excel («SE», columna «Sin entrada», en «Marcas» los registros de la caseta que contaron con «De dónde salió», y la hoja «Revisar») ya cuentan lo que registra la caseta. **Falta la nómina**: pago e Infonavit con las fórmulas del Excel del cliente (y qué días forman la semana de pago). Pruebas: `api_asistencia_test.mjs`, `asistencia_pantalla_test.js`, `api_asistencia_excel_test.mjs`, `asistencia_excel_pantalla_test.js` y, de la asistencia automática, `php/asistencia_jornadas.php`, `api_asistencia_accesos_test.mjs` y `asistencia_accesos_pantalla_test.js` (arman su Excel con `excel_altas.py`, con personas inventadas: **el Excel de altas real trae NSS y CURP y nunca va al repositorio**). |
| `api/medico.json` | Reglas del servicio médico (sin tocar código): límites **139/89 a 100/60 mmHg** (NOM-030), frecuencia que sólo se avisa (60–100 lpm), título y subtítulo de la bitácora. |
| `omitidos.html` | **Días omitidos** (sólo ADMIN): los días con registros de los últimos 60 (cuántos, de qué hora a qué hora, con qué cuentas) para reconocer los de **prueba**; omitir un día completo o unas horas (antes dice cuánto se deja de contar; **hoy sólo hasta ahora**), volver a contar e historial. |
| `api/Omitidos.php` | Tabla `accesos_omitidos` (desde, hasta, motivo, quién; volver a contar = `activo` 0). **No borra nada:** `Omitidos::fuera($pdo, 'col')` es la condición SQL que deja fuera lo leído (`capturado`) en un periodo omitido y va en **todas** las consultas que cuentan: turnos y su PDF, `listar` (totales y numeración), En planta, movimientos por ID, incidencias, tablero y sus descargas, IDs fuera de la base, entrada abierta, observaciones. **No** se filtra `ACCESOS_EXISTEN` ni la búsqueda por uid (la cola del teléfono). Acciones `OMITIDOS_LISTAR`, `OMITIR` (sin `aplicar` sólo revisa), `OMITIDO_QUITAR`. |
| `diagnostico.html` | **Diagnóstico de la app** (sólo ADMIN): lo que las tabletas anotaron cuando la app se trabó («AVBA Control de Accesos no responde») o se cerró sola (`Vigilante.java`, app 128+): cuándo, cuenta, equipo, versión de la app, tipo (no respondía / pantalla trabada / se cerró por un error), si estaba la cámara abierta, y el texto (la pila del hilo principal y la memoria) con «Ver» y «Copiar» para mandarlo. Sin datos de personas. |
| `api/Diagnostico.php` | Tabla `app_diagnosticos` (uid único, cuenta, rol, equipo, version, tipo anr \| watchdog \| crash \| otro, pantalla, `cuando` —hora del equipo—, recibido, texto hasta 60 000; nace completa; se conservan 2 000). `APP_DIAGNOSTICO` (POST, **cualquier perfil con sesión**: `{reportes: [{uid, tipo, version, equipo, pantalla, cuando, texto}]}`, hasta 20; un uid repetido no se duplica pero sí viene en `uids`, así el teléfono lo borra) y `APP_DIAGNOSTICOS` (GET, sólo ADMIN; `limite`). La página los manda desde `js/app-actualizar.js` (`subirDiagnosticos`: `LectorTarjeta.diagnosticos` → API → `diagnosticosEnviados`). Prueba: `api_diagnostico_test.mjs`. |
| `api/lib/xlsx_lector.php` | Lee .xlsx (abre el ZIP con zlib, sin extensión zip) y .csv (también los de Excel en Windows); regresa los renglones con su número de Excel. `LectorTabla::leer` da la primera hoja; `leerHojas`, todas con su nombre y si están ocultas (la carga de colaboradores de asistencia: una hoja por planta). |
| `api/accesos-tarjeta.json` | Reglas del lector de la credencial (se ajustan sin reinstalar la app). `camara`: con cuál empieza el lector, **frontal** (la que se usa) o trasera. `digitosId` 5 y `minDigitos` 5: el ID impreso trae 5 dígitos (corrige las rayas de la impresora y nunca toma un pedazo del número). `diasFotosLocales` (7): días que el teléfono guarda las fotos de las credenciales (nunca se suben; ya no existe la regla `subirFotos`). `sincSeg` (30): cada cuántos segundos cada tableta pide los registros nuevos de las demás (10 a 600). `fotoPersona` (cuidado 20): `false` deja de pedir la fotografía de cada persona la primera vez (lo que ya está se sigue enseñando); sin la regla, se pide; se puede poner sólo en una planta (`tarjeta` de `api/plantas/<clave>.json`). `zoomFijo` (1.8): cuánto amplía la app (la que responde `enfoque: true`) la imagen de una cámara de **foco fijo** para que la credencial se ponga más lejos, donde se ve nítida (1 = nada; hasta 4; sin la regla, 1.8). `appMinima`: la versión de la app **anunciada** (desde la que el lector trae lo último): a quien tenga una menor le sale sola la franja para actualizar (cuidado 14); se sube **después** de probar esa versión en un teléfono. `nombresDesde` (129): la versión de la app desde la que la página le manda al lector, además de los IDs, los **nombres** de la base (desempatan un ID dudoso); las anteriores los procesaban en el hilo de la pantalla y, con la base completa, Android las cerraba con «no responde» (cuidado 3). `observaciones` (no va al lector; cuidado 16): las opciones de «¿Qué trae?» (`articulos`: clave y texto; se agregan o quitan sin tocar el código). `temporal` (no va al lector de la credencial de acceso; cuidado 17): `prefijos` (las letras del número de la credencial temporal, «ATC») y `digitos` (`[3, 4]`: de 3 a 4, hay credenciales impresas «ATC-003» y «ATC-0100»; o un solo número si todas traen los mismos); opcional `patron` (lo que busca el lector en la credencial temporal). De la INE no se lee nada (sólo su foto). |
| `api/lib/qrcode.php` | Generador de códigos QR (lo usan la portada de la maqueta y las etiquetas de `qr.html`). |
| `js/planta.js` | **¿De qué planta es esta página?** (cuidado 18), va PRIMERO en `<head>` de cada página: la carpeta dice cuál (`controlaccesos` = ATC, `controlaccesos-cdu` = CDU; `CA_PLANTA` {clave, nombre, lector ocr \| qr, prefijo, plantas}). Fuera de ATC, todo lo que la página guarda con `ca_` se guarda con el de su planta (`ca_cdu_…`: `Storage.prototype` getItem/setItem/removeItem e `IDBFactory` open/deleteDatabase; ATC sin cambios). En la app, la tableta recuerda su planta (`caeq_planta`, sin `ca_` a propósito: lo leen las dos; lo pone login.html al entrar, con la planta de la cuenta; `?cambiar=1` —«Pasarla a la planta …» del menú de Administración— la deja de esa planta) y una página de la otra planta se cambia sola a la suya (antes de que corra nada más: `document.write('<plaintext>')`). Pinta `[data-planta]` («Planta CDU»; con `="siempre"` también «Planta ATC») y, fuera de ATC, manda los enlaces `descargas/` a los de ATC. |
| `api/Planta.php` | La planta del lado del servidor: `otras()` (las demás plantas instaladas junto a ésta: su carpeta hermana con su config.php) y `conexionDe()` (su base, con los datos de su config.php leídos SIN ejecutarlo —`token_get_all`, sólo `define` con textos—; sólo lectura de `usuarios` y `login_intentos`: cuidado 18); `clave()` (`PLANTA` de config.php, o la carpeta `controlaccesos-xxx`, o la ruta del script), `datos()` (`api/plantas/<clave>.json`), `nombre()`, `lector()`, `plantaDelPersonal()` (control de asistencia), `enTitulo()` (« · Planta CDU» en los títulos de los PDF y el Excel del tablero; ATC no cambia) y `conReglas()` (las reglas del lector con las de la planta encima; agrega `planta`). |
| `api/plantas/cdu.json` | Reglas propias de **CDU**: `nombre`, `lector` qr, `plantaDelPersonal` «CDU» y `tarjeta` (encima de `accesos-tarjeta.json`): `qr.patron` (qué trae el QR de la credencial: el ID es su primer grupo; con menos números que `digitosId` se completa con ceros) y `temporal.prefijos` «CDU» («CDU-0100»). `ids` (`automaticos` true, `desde` 10001): **los IDs los pone el sistema** (ver cuidado 18 y `Planta::ids`). |
| `js/lector-qr.js`, `js/qr/` | **Lector de QR en la página** (cuidado 18): `CA_LECTOR_QR`, con la misma forma que el lector de la app (`disponible`, `leer`, `continuo` con los eventos `lectura`/`cerrado`, `mostrar`, `base`, `detener`, `addListener`, `abrir`), así `accesos.html` y `medico.html` lo usan como `LECTOR` en la planta que lee QR. Cámara del equipo (getUserMedia: también dentro de la app, que ya tiene permiso de cámara) a pantalla completa (`#lqr`: recuadro, «Escribir ID», «Cambiar cámara» —se recuerda en `ca_qr_camara` mientras la regla `camara` no cambie—, «Cancelar» o «Mantén para salir» 3 s —en iPhone y iPad (Safari y Chrome) mantener el dedo seleccionaba texto, el de la página de atrás, y el sistema cancelaba el toque: el botón se queda con el toque (`touchstart` no pasivo con `preventDefault`), con la cámara abierta nada se puede seleccionar salvo el campo del ID (`html.lqr-abierto`), dice «Sigue presionando…» con la barra verde (como la app) y, si se suelta antes, cómo se sale: `empiezaSalir`/`sueltaSalir`—; con la cámara abierta la pantalla no se apaga: la app ya lo hace sola y en el navegador, p. ej. un iPhone, se le pide —`navigator.wakeLock`, `pantallaEncendida`/`pantallaLibre`; el navegador la suelta al ocultarse la página y se vuelve a pedir al volver—), cada ~90 ms una imagen de hasta 960 px a jsQR (`js/qr/jsQR.min.js` 1.4.0, Apache-2.0, `LICENSE-jsQR.txt`; se baja al abrir la página para que después sirva sin señal). `clasificar`: credencial temporal (sus letras y su número) \| ID (`qr.patron`) \| otro (no se entrega: la cámara dice «Ese QR no es de una credencial» y sigue). En la lectura continua la misma credencial frente a la cámara no se reenvía (6 s desde la última vez que se vio), panel con lo que manda la página (color, nombre, renglones, iconos grandes y la observación en su recuadro, con su tono) o «LEÍDA» si no dice nada en 2.5 s. La foto (la misma imagen del QR, JPEG en base64 como la de la app) se queda en el equipo. **`foto(o)`** (cuidado 20): la fotografía de la persona con la misma cámara —un óvalo para la cara (`#lqr.modo-foto`), «Tomar foto» congela un recorte vertical 3:4 del centro de hasta 720 px (`.congelada`), «Guardar» o «Repetir», «Ahora no»— → `{ foto }` o `{ cancelado }`; en la lectura continua la lectura se pausa (`s.foto`) y sigue sola al terminar, y si nadie hace nada en `FOTO_ESPERA_MS` (45 s) se sigue leyendo sin foto; `disponible()` responde `foto: true`. El panel pinta `foto` (la de la persona) y las incidencias en su recuadro (`incTitulo`, `incTexto`, `incDetalle`). Revisa primero el **centro** de la imagen (el 80 % del lado corto, donde va el recuadro) a su tamaño real y cada tercera imagen la imagen completa: medido en la computadora, ~10 ms por imagen contra ~20 ms de la completa, y con más detalle en cada cuadrito del QR. |
| `instalar.php` | **Instalar una planta nueva** (cuidado 18): sin `config/config.php`, pide los datos de la base NUEVA de la planta (hPanel) y la `CLAVE_INSTALACION` de ATC (la lee cargando `../controlaccesos/config/config.php`); prueba la conexión, no acepta la base de ATC ni una con tablas de otro sistema (vacía, o ya de esta plataforma), limita los intentos (10 por hora, `uploads/accesos/tmp/instalar_intentos.json`) y escribe `config/config.php` (con `var_export`) con su base, la clave de ATC, su `SITE_URL` y lo demás de ATC. Con `config.php` ya no hace nada. Después login.html crea la primera cuenta de Administración con la misma clave. La API sin config responde `sin_config` y login.html ofrece «Instalar la planta». |
| `qr.html` | **Imprimir QR** (ADMIN y PLANTA; botón en `personal.html` sólo en la planta que lee QR; **NOMINA**, sólo los de su personal: llega desde la asistencia —«Imprimir sus QR», «Imprimir QR»—, ve sólo «El personal de AVBA (control de asistencia)» y «Unos IDs» y «Regresar» vuelve a `asistencia.html`; ADMIN también tiene esa opción): de quién (todo el personal de la base, una empresa, unos IDs —avisa de los que no están— o credenciales temporales: desde, hasta y 3 o 4 números) y el tamaño (chica 4.6×2.3, mediana 6×3, «Reverso de la credencial» 5×7 cm con el QR grande: se lee de más lejos); una etiqueta por credencial con el QR, el ID, el nombre, la empresa y «AVBA · Planta CDU», para imprimir, recortar por la línea punteada y pegar. Los QR los dibuja el servidor en lotes de 300 (`QR_ETIQUETAS`). Acepta IDs de corrido («10001-10050») y `?ids=` en la dirección (la hoja sale lista: así llega desde «Cargar Excel» con los IDs nuevos y desde «Darles credencial» de la asistencia) o `?quien=asistencia` (todo el personal de AVBA con credencial). Los IDs que no son del personal de Nómina se avisan aparte (`no_son`). |
| `demo/` | **La maqueta** que hay que volver real: `control-accesos.html` (panel), `caseta.html` (guardia), `demo-datos.js` (datos ficticios y reglas), `index.html` (portada), `sala.php` (sincroniza la demo entre equipos). **Sólo Administración:** `solo-admin.js` regresa a su inicio a quien entre con otro perfil (sin sesión sí abre, para el teléfono que entra con el QR de la portada). |
| `mobile/caseta/` | App Android «AVBA Control de Accesos» (Capacitor): abre `accesos.html` y agrega el lector nativo de la credencial (CameraX + ML Kit sin internet, `AnalizadorTarjeta.java` con sus pruebas). Cámara frontal o trasera según la regla `camara`; el botón «Cambiar cámara» pasa a la otra y el teléfono la recuerda mientras la regla no cambie. **Enfoque** (app 125 o la que siga, `disponible().enfoque`; el usuario reportó «la cámara en todos los lectores no está enfocando»): casi todas las frontales son de **foco fijo** (sólo ven nítido de ~30 cm en adelante) y con el recuadro la credencial quedaba a ~18 cm. La app lo sabe por la cámara (`prepararEnfoque`: `CONTROL_AF_AVAILABLE_MODES` sin enfoque automático o `LENS_INFO_MINIMUM_FOCUS_DISTANCE` 0; sin esos datos, `isFocusMeteringSupported`) y en ésas **amplía la imagen** (zoom digital, regla `zoomFijo`, 1.8): la credencial llena el recuadro desde más lejos, donde sí se ve nítida (y con un sensor de más de 1080p hasta gana detalle), y arriba dice «Esta cámara no enfoca de cerca: no acerques la credencial, ponla a unos 30 cm». Con **enfoque automático** (la trasera y algunas frontales): si en ~2 s no se lee nada de la credencial, enfoca al centro del recuadro (`vigilarEnfoque`, cada 2.8 s a lo más, no justo después de un toque) y, si no enfoca de cerca (distancia mínima de más de 11 cm, calibrada), un poco de zoom (hasta 1.8: con 2 o más algunos teléfonos pasan al lente de acercamiento, que enfoca más lejos). Tocar la pantalla enfoca ahí. **Con dos dedos el guardia cambia el zoom** y el teléfono lo recuerda por cámara mientras no cambie el que le toca (`zoom_` y `zoom_base_` en las preferencias). Los consejos de la cámara ya no dicen «acércala» a una de foco fijo (`consejo`). Sólo se puede probar en un teléfono. **El ID se lee sólo dentro del recuadro azul** (app 126, `RecuadroId.java`, `disponible().recuadro`; cuidado 3): en cada imagen la app encuentra el recuadro por su color, lo recorta, lo amplía, lo pasa a negro sobre blanco sin las rayas y le corre el reconocimiento aparte; sus renglones llegan al analizador marcados (`Linea.recuadro`) y el ID sale sólo de ellos. **Desde la app 128 el recuadro se lee de los planos YUV de la cámara** (`RecuadroId.Yuv`, `reducida`, `region`): la 126 convertía cada imagen completa a mapa de bits (`toBitmap`, 8 MB por imagen, 10 y más por segundo) y en las tabletas la app dejaba de responder («no responde») al abrir la cámara; ahora sólo se leen los píxeles que hacen falta (la copia reducida reutiliza su búfer) y la foto de la credencial sigue siendo a lo más una por segundo. **El nombre nunca frena el ID** (cuidado 13): se confirma con 3 lecturas; lo que dijo el nombre viaja como evidencia (`nombreConId`, también con los botones; `nombreConfirma`, `nombreAjeno`; `recuadro`: en cuántas imágenes se leyó el recuadro aparte). `esperaNombre` es 0 siempre (la página ya no manda 1500 sin la base). «Escribir ID» sólo acepta los 5 números del recuadro (`digitosId`; por omisión 5 en el plugin). **Lectura continua** (`continuo`, eventos `lectura`/`cerrado`, `mostrar`, `detener`; `disponible()` responde `continuo: true`): la cámara no se cierra, cada credencial se avisa a la página, la misma credencial frente a la cámara no se reenvía (6 s), muestra en grande lo que dice la página (o «Leída» si no contesta en 2.5 s), con tono; `mostrar` pinta también `grande` (los iconos de los permisos de la persona, a 64 sp) y `grandeTexto` (su letrero), y `disponible()` responde `grande: true`; salir = mantener 3 s. **Pitido** en cada credencial leída (botones y lectura continua; por el volumen de medios: `pitar`) y la observación en un recuadro ámbar del panel (`obsTitulo`, `obsIconos`, `obsTexto`, `obsDetalle`); `disponible()` responde `pitido: true` y `observaciones: true` (cuidado 16). **Se actualiza desde la propia app** (`Actualizador.java`, `ActualizacionReceiver.java`; `actualizar()`, evento `actualizacion`; `disponible()` responde `actualiza`, `instala`, `firma`, `sdk`): cuidado 14. **Diagnóstico** (`Vigilante.java`, app 128+; `disponible().diagnostico`): un hilo le manda un recado al hilo principal cada segundo y, si en 3.5 s no lo atiende, guarda la pila del hilo principal y de los demás hilos con la memoria y si la cámara está abierta (a lo más uno por minuto); al abrir la app también recoge lo que Android anotó de las veces que la cerró por no responder o por un error (`ApplicationExitInfo`, Android 11+, con la pila del hilo principal). Quedan en `filesDir/diagnostico` (30 a lo más); `diagnosticos()` los entrega a la página y `diagnosticosEnviados({uids})` los borra; la página los sube (`APP_DIAGNOSTICO`) y Administración los lee en `diagnostico.html`. **Hilos (app 129):** todo lo que analiza una imagen (lo leído por ML Kit, la base con sus nombres, el estabilizador, las fotos) corre sólo en el hilo del análisis (`lector-analisis`) y la pantalla sólo en el principal (`Paso`, `aplicar`): con la base completa, la 128 y anteriores se trababan (cuidado 3). `scripts/llave-firma.sh` (y su prueba `probar-llave-firma.sh`) cuida la llave de firma en la compilación. |
| `config/config.example.php` | Plantilla de la configuración (base propia). `config.php` vive sólo en el servidor (el de una planta nueva lo escribe `instalar.php`). |
| `sql/esquema-inicial.sql` | Tablas de la base propia (cuentas, sesiones, registros, puntos). |
| `tests/referencia/` | Pruebas (PHP, API y pantallas con Playwright) contra la API propia. Todas: `bash tests/referencia/correr.sh` (una: `… correr.sh pantalla/sesion`). `plantas.sh`: las dos plantas en el mismo dominio (puerto 8796, `controlaccesos` con `ca_prueba` y `controlaccesos-cdu` con `ca_prueba_cdu`), para `cdu_qr_pantalla_test.js` y `cdu_instalar_test.mjs`. |
| `.github/workflows/` | `deploy-control-accesos.yml` (publica en cada push a esta rama, una carpeta por planta: `matrix.carpeta` `controlaccesos` y `controlaccesos-cdu`, una después de la otra y, si una falla, la otra sigue) y `app-caseta.yml` (compila y publica la app cuando cambia `mobile/caseta/`: la APK y, junto a ella, `descargas/avba-control-accesos.json` con su versión; firma siempre con la misma llave, cuidado 14). **Encendidos** desde la fase 1. |

**Perfiles** (`Auth::ROLES`): **ADMIN** (Administración AVBA: todo, incluidas las cuentas),
**PLANTA** (administrador de accesos de la planta: registros, En planta, PDF, dar salida; con ADMIN, veta a una persona y quita fotografías)
**ACCESOS** (guardia: sólo registra —entradas, salidas, incidencias, observaciones con su revisión, ingresos y salidas con credencial temporal y la fotografía de la persona la primera vez (`PERSONA_FOTO`)—, ve la lista del turno de todas las cuentas (con su copia en el equipo: `ACCESOS_COPIA`), busca a una persona (sus entradas y salidas de 30 días, cuánto lleva dentro o fuera: `ACCESOS_PERSONA`), consulta la copia de la base y agrega permisos con foto; el enrutador le rechaza todo lo demás; puede ser **equipo fijo**: `usuarios.modo` E sólo entradas | S sólo salidas, sin turno) **CLIENTE** (el cliente: sólo el tablero —también la pestaña Servicio médico—
y sus descargas; el enrutador le rechaza todo lo demás y `descargar.php` no le da fotos) y **MEDICO** (servicio médico: una cuenta por
médico o enfermera; sólo registra y consulta tomas de tensión arterial, baja la copia de la base y las reglas del lector; el enrutador le
rechaza todo lo demás y `descargar.php` no le da nada). **Control de asistencia AVBA** (`Asistencia.php`; del control de
accesos sólo lee en el servidor los registros y la base, para la asistencia automática: cuidado 15): **ASISTENCIA** (pasa lista: asistió / no asistió, hoy o ayer, en sus plantas) y **NOMINA** (administra plantas, colaboradores,
las cuentas de pase de lista, las llegadas por turno y el resumen de la semana con Excel; con la **vista previa** ve la pantalla exactamente como la ve
cada cuenta de pase de lista —ADMIN también la de Nómina—, sin poder cambiar nada; en la planta que pone sus IDs —CDU— también les da su
credencial a los colaboradores que no tienen —`ASIS_CREDENCIAL_NUEVA`— e imprime los QR **sólo de su personal** —`QR_ETIQUETAS`—; la crea ADMIN).
El enrutador les rechaza todo lo demás.
**AVBA** («Personal de AVBA · entradas y salidas»; la crea ADMIN en Cuentas): como el cliente, sólo el tablero de Accesos y sus descargas,
pero **sólo con la gente de AVBA** (`Asistencia::clavesPersonal`: quien tiene una empresa con la palabra `EMPRESA_PROPIA` «AVBA» en la base del
cliente —«AVBA INSPECTIONS», «AVBA ICM»; «AVBAR» no— o su credencial ligada hoy a un colaborador del control de asistencia); sin el servicio
médico; no recibe llave de subida; el enrutador le rechaza todo lo demás (`ControlAccesos::esPersonalAvba`) y `descargar.php` sólo le da
sus reportes (`TABLERO_AVBA_…`). Cada guardia tiene su **turno**
(`usuarios.turno`: D día | N noche), que se elige en Cuentas.

## Cuidados importantes

1. **Mismo dominio que el Sistema de Gestión.** El navegador comparte `localStorage`,
   IndexedDB y cookies entre `/` y `/controlaccesos/`. Todas las claves de esta
   plataforma llevan el prefijo **`ca_`** (p. ej. `ca_sesion`). Ya renombradas en la fase 1:
   `ca_sesion`, `ca_accesos_*`, `ca_tarjeta_reglas` y la base IndexedDB `ca_accesos`
   (las `avba_*` son del sistema principal: no tocarlas). El service worker del
   sistema principal (alcance `/`) deja pasar lo que va a `/api/` y pide lo demás a la
   red; si esta plataforma necesita uno propio, registrarlo con alcance `/controlaccesos/`.
   **Las plantas también comparten el dominio** (`/controlaccesos/` y `/controlaccesos-cdu/`): en las demás plantas
   `js/planta.js` guarda todo lo `ca_` con el prefijo de la planta (`ca_cdu_sesion`, `ca_cdu_padron`, IndexedDB
   `ca_cdu_accesos`) sin tocar el código de cada pantalla; ATC sigue con `ca_` (cuidado 18). Una clave que deban leer
   todas las plantas no empieza con `ca_` (`caeq_planta`).
2. **Dos apps distintas.** «AVBA Caseta» (`mx.com.avba.caseta`) abre el control de
   accesos del sistema principal; «AVBA Control de Accesos»
   (`mx.com.avba.controlaccesos`) abre esta plataforma. Firmas distintas (cada una con su llave;
   la de esta app: cuidado 14), así que se instalan una junto a la
   otra durante el cambio. El paquete Java sigue siendo `mx.com.avba.caseta`.
3. **La credencial de acceso real** es vertical: **ID** en un recuadro azul (5 dígitos con
   ceros a la izquierda, **único por persona: es la llave** de entradas, salidas y en
   planta; se compara sin ceros, «00287» = «287»), **NOMBRE** en uno o dos renglones,
   EMPRESA, CARGO, **NSS de 11 dígitos (nunca es el ID)**, TIPO DE SANGRE, ALERGIAS y
   abajo «CREDENCIAL DE ACCESO». El lector ya está ajustado a ese formato.
   **Credenciales con rayas de la impresora** (rayas blancas verticales que cruzan el recuadro
   del ID y parten etiquetas: «N OMBRE», «N SS»). Las rayas están siempre en el mismo lugar de la
   credencial y, como los números del ID son de ancho fijo (todos miden lo mismo, también el «1»), caen en
   las mismas celdas en todas: en dos fotos de credenciales reales, la 1.ª raya en la celda 2 (a 43 % de
   su ancho: atraviesa el «0» o queda pegada al tallo del «1») y la 2.ª en la celda 5 (a 54–57 %: cruza el
   último número); medido desde la «I» de «ID:», la 1.ª celda empieza a ~2.5 alturas de la letra y cada
   celda mide ~0.66. Todavía no se usa esa posición para decidir (falta saber qué tan exactas son las
   cajas que da el teléfono); hoy se decide por la forma, el texto, la base y el nombre. Con la regla
   `digitosId` (5) el lector junta los pedazos del número («0 0287», «0028 7») y quita lo que
   sobra: **1) por su forma**: la app manda la caja de cada carácter (`Text.Symbol` →
   `AnalizadorTarjeta.Simbolo`, en `Linea.simbolos`); la raya es mucho más delgada que cualquier
   número (menos de la mitad de ancho; un «1» impreso mide cerca de ¾), sirve igual para cualquier
   ID y decide sin base (`rayasPorForma`); una raya delgada que completa 5 caracteres ocupa el
   lugar de un número que no se leyó: no es el ID. **2) sin la forma**, por lo que se leyó: «|»
   casi siempre es la raya, «I»/«l» casi, un «1» pegado a otro «1» o al final más que uno suelto
   (costos en `codigoDelId`). **3)** si quedan dos números posibles (`DUDA`), decide la base
   (`ids`) sólo si **una sola** opción está en ella y es de las más probables (si la más probable
   no está, puede ser alguien que aún no está en la base: no se le confunde con otra persona);
   sin base, no adivina. **Nunca toma un pedazo** (sería otra persona). El número con la raya
   encima se lee como la letra o el signo al que se parece («0» → «C», «Ø», «¢»; «4» → «A»;
   «5» → «$»; «7» → «T»), y la etiqueta también con la raya pegada («I|D:», «IID:», «ID|:»).
   `RayasSimulacionTest` lo prueba con miles de lecturas de IDs inventados, con las rayas como las de
   la impresora real y en cualquier lugar: con la forma, todas bien y nunca otro ID; sin la forma,
   sin base nunca otro ID (no adivina) y con la base a quien está en ella nunca se le confunde (sólo a
   alguien que aún no está, muy rara vez). Se confirma con 3 lecturas iguales entre las últimas 10 imágenes (tolera las
   borrosas) y, si no se distingue, la cámara dice qué lee en el recuadro («En el recuadro leo
   «…»»: `Lectura.enRecuadro`). Se probó también quitar las rayas de la imagen antes de leer: a la
   escala de la cámara frontal dañaba el «3» y no se usa. «N SS» partida no se toma como «N.»
   de número. La página además corrige con la base una lectura de la app anterior con un dígito
   de más (`corregirConBase`). La app nueva responde `rayas: true` en `disponible()`.
   **El nombre desempata el ID** (app 118+, `nombres: true` y `base: true` en `disponible()`): la base del cliente
   tiene casi todos los números seguidos, así que si una raya deja dos opciones (p. ej. la raya del último dígito
   leída como «1»), las dos están en la base y la base sola no decide. La página manda al lector `ids` (sólo los de
   números) y `nombres` (el de cada ID, mismo orden; `Reglas.ponerNombres`; **sólo a la app de la regla `nombresDesde`**, 129:
   `conNombresLector` en `accesos.html`, `VERSION_APP` en `medico.html`; ver el final de este cuidado); en la lectura continua, si la base cambia
   con la cámara abierta, se la vuelve a mandar (`LectorTarjeta.base`, `baseAlLector`). El nombre se compara
   **completo y letra por letra** (`tira`: sin espacios ni acentos, así que «JO RGE» o «VILLA RREAL», partidos por la
   raya, no importan; un nombre a medias, como sólo el primer renglón, no decide). `porNombre` se queda con la opción
   cuyo nombre en la base es casi igual (1 letra distinta; 2 desde 16 letras) si la siguiente difiere al menos 2 más.
   **Estricto** (`Dudas.estricto`: la persona verdadera podría no estar entre las opciones —falta un dígito por un
   reflejo y se prueban los de la base con los demás, o una opción dudosa no está en la base—): el nombre debe ser
   exactamente el de esa opción y el de nadie más de la base. **La raya tapa un número** (`cualquierDigito`: una raya
   delgada o un «|» en el lugar de un número): puede ser cualquier dígito; con los nombres de la base ya no se supone
   «1», sólo el nombre lo dice y sin él no se adivina (sin nombres, como antes). Lo que decidió la base se **rechaza**
   si el nombre leído completo es exactamente el de otra persona de la base o no cabe en el de ese ID (`cabeEn`: hasta
   2 letras distintas, o una de cada 4, porque las rayas también meten o quitan letras). Entre imágenes
   (`Estabilizador` con `Reglas`) el nombre de otra imagen sólo cuenta si esa imagen leyó el mismo número en duda
   (`huella`; la lectura que decidió el nombre lleva su duda, así confirma las demás imágenes de la misma credencial):
   en la lectura continua, el de la persona anterior no decide el de la siguiente. **El nombre exacto corrige un ID
   mal leído** (`quienSeLlamaCasi`, `compatible`): si el nombre completo (3 palabras o más) es exactamente el de una
   sola persona de la base (o igual sin las letras I y L, que la raya mete o borra) y lo leído en el recuadro puede
   ser su ID (quitando la raya, poniendo un dígito que tapó el reflejo o cambiando uno leído como letra: «0120 1»,
   «0120Z» → 01204), es ella; si lo leído es el ID de **otra persona de la base**, no se adivina (si no está en la
   base, se queda: puede ser alguien nuevo que se llama igual). La etiqueta también se reconoce con la D leída como
   cero («I0:», «10:», «1O:»): antes ese 0 entraba al número y salía otra persona. **El nombre confirma el ID**
   (`Estabilizador`, app 119+): una raya puede dejar LIMPIO el número de otra persona («00283» leído «00128»); un ID de la
   base se confirma con 3 lecturas si junto con él se leyó su nombre (`esSuNombre`: completo, cabe en el suyo y trae 60 % de
   sus letras), nunca si se leyó un nombre completo que no es el suyo (y ninguno que sí: `faltaNombre`, la cámara pide «deja
   ver el NOMBRE o toca Escribir ID»), y sin un nombre que diga nada, con 2 lecturas más (`SIN_NOMBRE_EXTRA`). Medido con la
   base real del cliente (sólo en la carpeta de trabajo, nunca en el repositorio), en el patrón de la foto sin la forma de
   cada carácter: personas de la base leídas como otra, de 5,004 a 112 de 74,910. **Homónimos**: `porNombre` no decide si
   alguien más de toda la base se llama igual o casi igual (la base del cliente trae 27 pares con el mismo nombre). Un número
   leído limpio (sus 5 dígitos, sin raya ni letras) que no está en la base no se cambia por el de quien se llama igual (puede
   ser alguien nuevo). **Nombres «APELLIDOS, NOMBRE»** (así vienen 106 en la base del cliente): se comparan también en el
   orden de la credencial (`nombresAlt`) y la coma impresa no estorba (`renglonDeNombre`). **Con la forma**, una raya delgada
   nunca se queda como número (`quitar`): si además se perdió un número, no se adivina. En la foto de una credencial real
   los números midieron lo mismo (letra de ancho fijo) y las rayas cruzaban siempre las celdas 2 y 5: falta confirmarlo con
   más fotos antes de usarlo (con una segunda foto coincidió). Las rayas también cruzan el nombre y parten letras en
   trazos delgados («JUAN» → «JUAII»): el nombre se compara también sin las letras I y L (`distanciaNombre`). Si el ID se escribe a
   mano, el registro guarda en su nota, tal cual (`textoLibre`, con las rayas «|», «¢»…), qué veía la cámara («ID
   escrito a mano · la cámara leía «…»»: `leido` del plugin). `RayasSimulacionTest` lo mide con nombres inventados y
   la base 1–1253, como la del cliente: por credencial (hasta 12 imágenes), sin la forma de cada carácter y con la
   raya siempre en el mismo lugar, de 474 a 521–535 de 600 bien y de ~10 a 0–1 mal (sólo personas que aún no están
   en la base); al azar, de 578 a 591–592 y de 10 a 0.
   **El ID se lee sólo dentro del recuadro azul** (app 126, `RecuadroId.java`, sin Android; pedido del usuario: «el
   escáner sólo se centraría en identificar lo mejor posible el ID… el ID se encuentra en el mismo lugar»). Antes el ID
   se buscaba por texto en toda la imagen: si «ID:» no se leía, cualquier número de 5 dígitos de la credencial (un pedazo
   del NSS: cinco de sus once dígitos) pasaba por el ID, y los 5 dígitos ocupaban pocos píxeles. Ahora, en cada imagen:
   `buscar` encuentra el recuadro por su COLOR (azul saturado, comparado con el rojo y el verde, no por el brillo) en una
   copia reducida (~320 px de ancho): manchas 4-conexas, se juntan los pedazos en que una raya blanca lo parte, y el
   recuadro es la mancha ancha (aspecto 2.5–9) y llena entre 45 y 92 % (los números blancos le quitan parte; una franja
   azul lisa —una camisa— no; los letreros azul marino del mismo color los cruzan rayas diagonales y quedan en pedazos o
   poco llenos). `conMargen` + `sinRotar` recortan de la imagen acostada de la cámara; `preparar` amplía (`escalaPara`:
   hasta ×4, para un recuadro de ~140 px de alto), invierte (texto blanco → negro), pone en blanco lo de fuera del
   recuadro (`mascaraDelRecuadro`: lo azul cerrado y lo que queda entre lo azul por columnas y filas, así los números y
   la forma ladeada se respetan), estira el contraste y **quita las rayas** (`rayas`: columnas oscuras en las franjas de
   arriba y de abajo del texto, cada franja aparte y emparejadas por si la credencial sale ladeada; `rellenar` con lo de
   los lados). Ese recorte va a ML Kit aparte (`analizar` en la Activity: `recorteDelRecuadro`, las dos tareas a la vez,
   `alLeer` junta los renglones con las cajas regresadas a la imagen completa) y sus renglones llegan con `Linea.recuadro`:
   **el ID sale sólo de ellos** (`paraId` en `analizar`), con o sin la etiqueta «ID:» legible; sin el recorte (no se vio
   el recuadro), lo que está debajo de la etiqueta «NOMBRE» no es el ID. Medido con 4 fotos reales (sólo en la carpeta de
   trabajo): el recuadro se encuentra en las 4 en 1–13 ms, también reducidas a 480 px y borrosas, y las rayas caen al
   55 % y al 82 % de su ancho en todas (`RecuadroIdTest` lo prueba con credenciales dibujadas, borrosas y ladeadas). Lo
   que no se puede probar aquí: qué lee ML Kit del recorte en la tableta (sólo en un teléfono). **Una letra en el número**
   (`convertido` en `codigoDelId`: el 0 con la raya encima leído «G» vale 6: «0G41O», 06410 por 00416) sólo vale si así el ID está
   en la base; con la base y sin estar en ella, no se adivina (null: se vuelve a leer). **Un número imposible**
   (`Reglas.imposible`: más alto que el último ID de la base + `MARGEN_NUEVOS` 300) nunca se confirma (la cámara dice que
   no existe). Simulación con nombres tras el cambio: credencial completa, de 556–586 de 600 bien y 0 mal.
   **La 126 dejó de responder en todas las tabletas** (el usuario: «al iniciar el escaneo… no responde… con la cámara abierta lo sigue
   mandando continuamente»): convertía CADA imagen de la cámara a mapa de bits completo (`ImageProxy.toBitmap`, 1920×1080 → 8 MB) más
   las copias reducida, recortada y ampliada: más de 100 MB por segundo de memoria nueva, y la recolección de basura dejaba al hilo
   principal sin responder. **Desde la 128** (la compilación 127 falló por la red de GitHub y nunca se publicó) el recuadro se
   busca leyendo los planos YUV (`RecuadroId.Yuv.argb`: BT.601 de rango
   limitado, los pasos de fila y de píxel de cada plano, U y V entrelazados o no; `reducida` con un búfer reutilizado y `region` sólo
   del recuadro con su margen, ya derechos: `xAcostada`/`yAcostada` para 0, 90, 180 y 270 grados) y la foto de la credencial sigue
   siendo a lo más una por segundo (`jpeg(ImageProxy)`). `RecuadroIdTest` lo prueba con planos armados desde las credenciales dibujadas
   (también acostadas y con U y V entrelazados). Qué estaba haciendo la app cuando se traba ya queda anotado (`Vigilante.java`,
   `diagnostico.html`): si vuelve a pasar, el reporte dice en qué parte del código estaba el hilo principal.
   **Con la 128 siguió** (el usuario: «el error continúa»; también pasaba con la 124): la causa de fondo era la **base completa del
   cliente** (1,307 personas, cargada esos días). Al abrir la cámara la app indexaba todos los nombres (`ponerNombres`) y comparaba cada
   imagen contra todos ellos (`porNombre`, `casiDeOtra`), todo en el hilo de la pantalla: con el intérprete (como una tableta recién
   abierta), ~1.2 s al abrir y hasta 230 ms por imagen en una computadora, varias veces más en una tableta. **Arreglo inmediato:** la
   página sólo le manda los nombres a la app de la regla `nombresDesde` (129); a las anteriores, sólo los IDs (basta cerrar y abrir la
   app; el servidor sigue validando el ID con el nombre leído). **Desde la 129** todo lo que analiza una imagen corre en el hilo del
   análisis (`procesar`, `paraEntregar`; la pantalla sólo recibe un `Paso` y lo pinta en `aplicar`). La base se prepara ahí antes de
   la primera imagen, y también la que llega con la cámara abierta (`cambiarBase`). La imagen se cierra al terminar de analizarla, así
   nunca se juntan imágenes. Un error al analizar una imagen queda en el diagnóstico (`anotarFalla`, sin su mensaje) y la cámara sigue.
   La comparación de nombres también es más rápida: `distanciaBase` usa la tira sin I/L de la base, calculada una vez (`sinILDe`);
   `sinCeros`, `tira` y `sinIL` ya no usan expresiones regulares; y ya no se revisa cada nombre de la base con `nombreValido` (era el 80 % de
   la carga y no se usaba). Medido con la base real (sólo en local): abrir la cámara bajó de ~1,170 a 162 ms con el intérprete (45 ms
   normal) y cada imagen, en el peor caso, de 232 a 60 ms; las pruebas y la simulación dan lo mismo. La pantalla de la 129 se compiló
   aquí contra el Android real (el jar de Robolectric) con sustitutos de CameraX, ML Kit y Capacitor (Google Maven no es accesible);
   el usuario la probó en una tableta («ya funciona») y quedó anunciada (`appMinima` 129). Si una versión nueva se trabara, subir
   `nombresDesde` la deja leer sólo con los IDs.
4. **Turnos por cuenta:** lo que registra un guardia va a **su** turno (el de su cuenta), a
   cualquier hora (`turnoDeGuardia`; en la pantalla `turnoGuardia`): el de día con la fecha
   del día; el de noche con la fecha en que empezó su noche (antes del mediodía es la noche
   del día anterior). La lista que ven todos (también el guardia) es la de los turnos en curso por el reloj, con lo de todas las
   cuentas (ver `accesos.html`); lo que registra cada guardia sigue contando en SU turno. El reloj (jornadas continuas: día
   **05:30–17:30**, noche **17:30–05:30**; `CAMBIO_DIA`/`CAMBIO_NOCHE`, recorridos media hora porque
   hay quien entra unos minutos antes) queda de respaldo para Administración y para guardias sin
   turno: una entrada cuenta para el turno que empieza desde su inicio (`MARGEN_ENTRADA` 0: de las
   05:30 en adelante es el de día), una salida para el que termina (hasta 2 h después), y la salida
   de quien tiene su entrada abierta (últimas 16 h) va al turno de esa entrada
   (`turnoDeEntradaAbierta`: quien entró de noche y sale a las 05:45 cuenta en su noche).
   Administración ve los turnos en curso por reloj. **Reinicio diario a las 05:30** (`REINICIO`,
   `reinicioAntes`/`reinicioDespues`): quien no registró su salida deja de contar como dentro (En
   planta, aviso de 16 h, cuadre y gráfica del tablero, «Ya tenía entrada» de la caseta).
5. **Un solo acceso, varios teléfonos a la vez:** todo se registra en `ACCESO`
   (`ControlAccesos::ACCESO`, se muestra «Acceso»). No hay puntos que asignar ni teléfono
   ligado: cualquier cuenta de guardia registra desde cualquier teléfono, varias al mismo
   tiempo, y cada registro guarda qué cuenta lo capturó: todos ven la lista de todas las cuentas, con quién registró cada
   renglón y el filtro «Registró» (cada guardia borra sólo lo suyo). Los
   registros de antes conservan su «PUNTO DE CONTROL n»; la tabla `accesos_puntos` de una
   base vieja queda sin uso. Con un solo punto, la pantalla esconde el selector de punto.
6. **Incidencias (botón INCIDENCIA de la caseta):** el guardia lee la credencial como en
   una entrada y dice qué pasó: Alcoholímetro positivo, Mala conducta, Problema con la
   persona u Otro (con descripción). Tabla propia `accesos_incidencias` (no cuentan como
   entrada ni salida, ni en «En planta» ni en los PDF), misma cola sin señal, foto como
   evidencia, turno del reloj (sin el margen de 2 h). Sin credencial se reporta con el
   nombre. Si el guardia corrige el ID en la ventana y está en la base, el nombre cambia al de la base. Administración ve una franja naranja con las nuevas y el historial por ID.
   **Varios IDs a la vez** (separados por coma o espacio, como en OBSERVACIÓN: `idsDe`, hasta `MAX_IDS_INC` 60): una incidencia a cada
   persona (el nombre de cada una, de la base), cada una por la cola, con un solo aviso y «Deshacer» (`guardarVariasInc`).
   **Incidencias de un turno anterior** (pedido del usuario: «agregar incidencias del turno de ayer»): Administración y la planta
   (`GESTOR_INC`) dicen «¿Cuándo pasó?» (`#inc-cuando`: fecha y hora de los últimos `DIAS_INC_ATRAS` 31 días, nunca una hora que no ha
   llegado: `problemaCuando`; dice en qué turno cuenta) y la incidencia cuenta en el turno de esa hora (`turnoReloj`; el servidor ya
   tomaba el `capturado` que manda la página). Viendo un turno anterior, INCIDENCIA sigue activa para ellos (las demás no; el aviso lo
   dice: `#aviso-dia-inc`) y propone el inicio de ese turno (`horaPropuestaInc`); al guardarla la pantalla abre su turno
   (`verTurnoDeInc`). Sin la app (en la computadora) su ventana se abre directo y la foto es opcional («📷 Agregar foto»: `ponerFotoInc`);
   el guardia sigue igual (foto primero, la hora es la de ahora). La que llegó al sistema más de 1 h después de su hora dice «Anotada en el
   sistema el …» (`recibido` en `filaIncidencia`; `anotadaDespues`). Prueba: `incidencias_anteriores_pantalla_test.js`.
7. **Las fotos de las credenciales se guardan SÓLO en los teléfonos, nunca en el servidor** (decisión del cliente). Cada
   lectura toma la foto de la credencial (de la misma imagen en la que se leyó el ID) y se queda en el equipo (IndexedDB
   `ca_accesos`, almacén `fotos`, `diasFotosLocales` días, luego se borra sola); el guardia la ve en su lista
   (`img[data-local]`, «foto guardada sólo en este equipo»). Lo mismo en las incidencias. Al servidor sólo va la
   información (ID, hora, tipo y, como evidencia para validar el ID, el nombre que leyó la cámara: cuidado 13). **No hay forma de subirlas**: `subeFoto(it)` (en `accesos.html` y `js/pendientes.js`) sólo
   deja pasar las fotos de un **permiso**: la del pase y la del equipo (`datos2` → `foto_equipo`) (no son credenciales: los
   demás guardias deben verlas; van en `uploads/accesos/permisos/`); ya no existe la regla `subirFotos` y `registrar`/`registrarIncidencia` **ignoran** la foto
   aunque llegue (una página anterior). **Sin ID no hay registro** (`SIN_ID`): la foto ya no hace de registro; sin la app
   (cámara del navegador), la ventana de la foto pide escribir el ID y la foto se queda en ese equipo. Una incidencia
   necesita ID o nombre. **Fotos de antes**: las que se subieron cuando se permitía siguen en `uploads/accesos/fotos/`
   (y los PDF de fotos ya generados en `uploads/accesos/pdf/`) hasta que **Administración AVBA** las borre:
   `ACCESOS_FOTOS_SERVIDOR` (cuántas quedan; ADMIN y PLANTA) y `ACCESOS_FOTOS_BORRAR` (sólo ADMIN, por POST y con
   `confirmar`): quita los archivos y deja `foto`/`foto_mini` vacíos; los registros no se tocan. En `accesos.html` la
   sección «Fotos de credenciales de registros anteriores» (aviso, botón de borrar y el PDF de fotos) sólo aparece mientras
   queden. Pruebas: `api_fotos_test.mjs`, `evidencia_test.js`. **La fotografía de la PERSONA** (no la de su credencial) sí se sube, UNA vez,
   para que todas las tabletas la vean al validar a quien pasa: cuidado 20.
8. **Base del personal y permisos en la caseta:** la base es **sólo la del cliente** (su Excel,
   cargado en Personal y permisos, o lo que se agregue ahí a mano); lo que se escanea en la caseta
   son entradas y salidas y **nunca** entra a la base. El teléfono guarda una copia de la base
   (`ca_padron`) y funciona sin señal. Se actualiza al entrar, al volver la señal y **cada minuto**
   con la consulta de los avisos de 16 h (`ACCESOS_ALERTAS_16H` trae `padron_version`
   «base.permisos»): baja sólo si cambió, y si sólo cambiaron los permisos baja sólo los permisos
   (`PADRON_CAJA` con `solo_permisos`); así un permiso que agrega otro guardia llega a los demás
   teléfonos en menos de un minuto (la misma consulta trae las observaciones abiertas: cuidado 16). **Datos móviles:** las respuestas de más de 1 KB van con gzip
   (`respuesta()` en `helpers.php`); la lista del turno en curso se arma en el equipo con su copia (`ACCESOS_COPIA`, sólo lo
   nuevo cada 30 s); el historial (`LISTAR_ACCESOS`, con `pulso`) y las tomas del
   servicio médico (`MEDICO_LISTAR`) llevan `firma`: si no cambió, el servidor sólo responde
   `sin_cambios` (unos 100 bytes). Las fotos de credenciales no se suben (ver 7).
   `api_datos_test` mide lo que viaja (1,200 personas: la base 7 KB comprimida).
   **¿Tiene entrada?** El teléfono guarda lo último de cada persona de todas las casetas
   (`ca_accesos_movs`: clave → ['E'|'S', hora], últimas 48 h). La misma consulta de cada minuto
   manda `movs_desde` (el último id que tiene) y baja sólo las lecturas nuevas
   (`ControlAccesos::movimientos`, unos 30 bytes cada una); cada 6 h, o la primera vez, lo último de
   cada quien. Al escanear una SALIDA la confirmación (y la lectura continua) dice «Entró a las 06:10 ·
   2 h dentro» o «⚠ Sin entrada registrada»; en una ENTRADA, «⚠ Ya tenía entrada a las … sin salida».
   Funciona sin señal con lo último que bajó (`previo`, `textoPrevio` en `accesos.html`). **Permisos muy a la vista** (pedido del
   cliente): en la confirmación de ENTRADA/SALIDA, un renglón por permiso con la **foto del equipo** en grande (o, si no
   tiene o no hay señal para bajarla, su **icono grande**), lo que dice el permiso y su vigencia (`htmlPermisosHecho`; en
   rojo y con «VENCIDO» si venció); de una **herramienta o material** (pedido del usuario: «que aparezca qué herramienta o qué
   material sacan… una manguera hidráulica… y la foto»; `esHerramienta`) lo primero del renglón es QUÉ es («MANGUERA HIDRÁULICA»),
   abajo «Herramienta o material autorizado» y cuándo se autorizó («Autorizado hoy a las 12:30 · quién»: `cuandoAutorizado`); en la
   lectura continua va como renglón «🔧 MANGUERA HIDRÁULICA» (también a la app nueva) y en «Última credencial leída», en grande;
   «qué es» es **opcional** (el usuario: «no debe ser obligatorio… si es herramienta común, se habilita esa casillita y que muestre
   todo»): sin él, el renglón dice «HERRAMIENTA O MATERIAL» con su foto y cuándo se autorizó (`deHerramienta`); en «Última credencial leída», un cuadro por clase de permiso con su icono
   (`htmlPermisosGrandes`, `clasesDePermiso`: herramienta, celular, computadora, tablet —se reconoce por lo que dice el
   permiso—, radio —también un «Otro» de antes cuyos datos dicen radio: `tipoVisto`— y otro) y cada permiso con sus dos fotos (`htmlPermisoCaseta`). En la lectura continua la página manda a la app `grande`
   (los iconos) y `grandeTexto` (el letrero): la app que responde `grande: true` en `disponible()` los pinta en grande en su
   panel; a la anterior le llegan como renglones, igual que antes. «Cargar permisos» pone las tablets con las computadoras
   y los radios en su propio tipo (`tipoDeEquipo`). Al leer: nombre de la base, sus observaciones y sus permisos en la confirmación (dura 5.5 s con
   observaciones o permisos; 3.5 s con otro aviso) y en «Última credencial leída», o «no está en la base». El guardia agrega
   un permiso con **dos fotos obligatorias, la del permiso (pase o resguardo) y la del equipo**, desde esa tarjeta (el
   servidor no exige la del equipo, para no atorar lo que quedó en la cola de la página anterior). **Varios equipos de la misma
   persona de una vez** (radio, celular, computadora…; pedido del usuario): una sola foto del pase y, por equipo (`#perm-eqs`,
   «+ Agregar otro equipo», hasta 8; «Quitar»), su tipo, **su foto** (obligatoria en la caseta; la del equipo 2 en adelante con
   `#perm-archivo-extra`) y sus datos; se guarda **un permiso por equipo**, cada uno con la foto del pase y la suya, como si se
   hubieran hecho uno por uno (juntos a la cola: `sinEnviar`), con un solo aviso y «Deshacer» para todos. Va por la **misma cola**
   que los registros (`clase: 'permiso'`, acción `PERMISO_AGREGAR`, confirmado por
   `ACCESOS_EXISTEN`); en las listas sólo cuentan los registros (`esRegistro`). La base es
   de datos reales: **nunca** al repositorio; las pruebas usan personas inventadas.
9. **Equipos fijos (lectura continua):** el acceso tiene **4 equipos fijos** y **el guardia
   elige en cada equipo** si está en la ENTRADA o en la SALIDA (tarjeta «Lectura continua»
   de `accesos.html`, para cualquier guardia con la app nueva): la cámara queda abierta y
   cada credencial se registra sola **con su cuenta y su turno**. El equipo recuerda la
   elección (`ca_accesos_carril`): si la app se reinicia vuelve a leer solo; al salir de la
   cámara a propósito (evento `cerrado`) se olvida y se vuelve a elegir. En la cámara, «Escribir
   ID» registra una credencial que no se lee (`manual`) sin cerrarla. Sus botones
   ENTRADA/SALIDA/INCIDENCIA siguen. Opcional: una cuenta de modo **E**/**S** (Cuentas,
   «Siempre ENTRADA/SALIDA») no elige, abre sola su tipo, no tiene turno (va por el **reloj**)
   y el servidor rechaza el otro tipo (`MODO_FIJO`). Cada `lectura` se registra (misma cola
   sin señal) salvo si esa persona ya se registró **del mismo tipo** en ese equipo hace menos
   de `repetirSeg` (120 s, en `api/accesos-tarjeta.json`): «YA REGISTRADA» en amarillo (sólo cuenta lo de esa cuenta: la lista trae lo de todas las tabletas). A la
   app le manda `mostrar` (verde entrada, azul salida, amarillo con observación —en la app anterior—, permiso vencido o ID
   fuera de la base). La app vieja (sin `continuo`) pide instalar la nueva y deja los botones.
10. **Aviso de las 16 h en planta** (`ControlAccesos::HORAS_LIMITE` 16, `HORAS_AVISO` 2,
   `alerta16`): quien cumple 16 h dentro en menos de 2 h sale con `alerta` «aviso» y quien ya
   las cumplió con «limite» (con `limite`, la hora en que las cumple). Franja `#banda-16` en
   `accesos.html` para la caseta y Administración (acción `ACCESOS_ALERTAS_16H`, permitida a la
   caseta: sólo ID, nombre y horas; se revisa cada minuto); En planta los pone primero y
   marcados; el tablero, su Excel y su PDF también.
11. **Todo lo guardado en el teléfono se sube, esté quien esté** (llave de subida,
   `Auth::usuarioDeLlave`, tabla `ca_llaves_envio`): al iniciar sesión el servidor da una
   `llave_envio` (se guarda en `ca_sesion`; en la base sólo su huella sha256; dura `DIAS_LLAVE` 30
   días, no se borra al cerrar sesión; el cliente no recibe). Cada registro de la cola (entradas,
   salidas, incidencias, observaciones y sus revisiones, permisos, tomas médicas y marcas de asistencia) la guarda (`it.llave`) y la manda
   (`llave_envio`): el enrutador lo sube **a nombre de la cuenta que lo capturó, con su turno**,
   aunque su sesión se haya cerrado o vencido (12 h) o en el teléfono esté otra cuenta. La llave
   sólo sirve para `ACCESO_REGISTRAR`, `ACCESO_INCIDENCIA`, `ACCESO_OBSERVACION`, `OBSERVACION_REVISAR`, `ACCESO_TEMPORAL`, `PERMISO_AGREGAR`, `ACCESOS_EXISTEN`,
   `MEDICO_REGISTRAR`, `MEDICO_EXISTEN` y `ASIS_MARCAR` (y con las reglas del perfil de esa cuenta); llave inventada,
   vencida o de una cuenta desactivada: 401 `LLAVE` (el registro queda marcado con el error). En
   `accesos.html` `cola` es lo de la cuenta en pantalla y `colaTodo` todo lo del equipo («· N de
   otra cuenta» en el indicador); `js/pendientes.js` sube desde la pantalla de inicio de sesión aun
   sin nadie dentro. Lo de antes de la llave (sin `llave`) de otra cuenta espera a esa cuenta.
12. **Todo cuadra: entradas − salidas = personal en planta** (`ControlAccesos::clasificar`, la misma
   regla en la lista del turno —totales, numeración, «no_cuenta» de cada renglón—, el tablero —cifras,
   gráficas por día y hora, Excel y PDF—, el PDF de datos del turno —`emparejar`— y «En planta»):
   **varias entradas seguidas del mismo ID sin salida** (lo regresaron sin pasar su salida): cuenta sólo
   la **última** y su hora es la de esa última (si entre una y otra pasó el reinicio de las 05:30, las
   dos cuentan); una **salida sin entrada** (su lectura anterior no es una entrada de las últimas 16 h)
   va **aparte**, se lista para revisarla y **no se resta**. En el tablero (`Tablero::cuadre`, que da qué
   cuenta de cada lectura) la salida de quien entró de noche y sale después de las 05:30 cuenta como
   salida si el reinicio cayó dentro del periodo (y ya no como «sin salida al reinicio»); si el periodo
   empieza después del reinicio (Turno de hoy desde 05:30) va aparte como «de quien entró antes del
   reinicio». Las lecturas sin ID no entran en las cifras del tablero.

13. **Lectura validada: el ID se valida con el nombre leído y el nombre es sólo el de la base** (`Personal::validarLectura`,
   `ControlAccesos::validarLeido`; en el teléfono `js/lectura.js`; evidencia en `accesos_lecturas`). El proceso: 1) la
   cámara lee el ID; 2) el nombre que leyó **sólo sirve para validar** ese ID contra la base; 3) el nombre que se guarda
   (`accesos_registros.nombre`) es el de la base, o **vacío** si el ID no está en ella: lo leído **nunca** es el nombre de
   nadie. Una credencial trae un solo ID y un solo nombre: si el nombre leído es el de otra persona, lo que se leyó mal es
   el ID. Resultados (`accesos_lecturas.resultado`):
   **CONFIRMADO** (el nombre leído es el de ese ID: `nombreParecido`, 85 % de las letras o su principio; compara también
   «NOMBRE APELLIDOS» si la base dice «APELLIDOS, NOMBRE»); **SOLO_ID** (no se leyó un nombre útil: vale el ID);
   **CORREGIDO** (se registra a otra persona de la base y la nota del registro dice «La cámara leyó el ID X: … es el Y»).
   **Lo único que cambia un ID es NÚMERO Y NOMBRE** (`motivo` `vecino`): el nombre leído no es el de ese ID —o el ID no
   existe— y sí, **completo** (`nombreCompleto`: a lo más una letra distinta de cada diez; el primer renglón solo —los
   nombres de pila— no vale, lo comparten muchas personas), el de **una sola** persona cuyo ID está **a un dígito** del
   leído, y sólo si el nombre es **fiable** (abajo). Otros motivos: `anterior` (un ID que **no puede ser de nadie**
   —`idImposible`: más alto que los de la base más `MARGEN_NUEVOS` 300— ya se corrigió por número y nombre en los últimos
   `DIAS_PRECEDENTE` 30 días, siempre a la misma persona, y ahora no se leyó el nombre de alguien más: así su entrada y
   su salida quedan juntas aunque en una no se lea el nombre; sólo el servidor; un ID que sí puede ser de una persona
   nueva nunca hereda una corrección) y `telefono` (lo corrigió el teléfono con su copia: `corregirConBase`). **Sólo por el nombre nunca se cambia un ID**: **OTRO_NOMBRE** (el ID es de alguien de la base y el
   nombre, fiable, es de otra persona —su vecina de número con el nombre a medias, o alguien de toda la base con el nombre
   completo— o de varias: se guarda con el ID leído, la nota dice «Revisar…» con la sugerencia y el guardia ve el aviso); **DUDA** (un nombre
   leído que no se parece al de ese ID ni es de nadie, o que no es fiable: vale el ID, sin avisos); **FUERA** (el ID no
   está en la base: sin nombre; queda `sugerido` si lo hay) y **MANUAL** (ID escrito a mano o salida dada por
   Administración: no se corrige solo).
   **Nombre fiable** (`nombre_fiable`): el lector de la app entrega en `nombre` lo más leído, que **puede no ser de esa
   credencial** (en la lectura continua la cámara no se cierra entre una persona y otra: puede ser el de la anterior, aunque
   no se haya registrado en ese equipo: `nombreProbable`). La página (`corregirLectura`) sabe si el nombre se leyó **junto
   con el ID**: la app nueva lo dice (`nombreConId` en el evento `lectura`: salió de `Estabilizador.nombreDe`) y, con la
   anterior, se busca en el texto de la imagen del ID (`CA_LECTURA.nombreEnTexto(nombre, r.texto)`: **todas** sus palabras,
   casi letra por letra, para que dos hermanos o FERNANDEZ/HERNANDEZ no pasen uno por otro; `texto` no se manda al
   servidor: trae NSS y alergias). **Sólo es fiable el nombre leído junto con el ID** (la app 126 manda `nombreConId` también
   con los botones; con la anterior, cada lectura con los botones abría la cámara de nuevo y el nombre era de esa credencial). Un nombre no fiable viaja sin
   `nombre_fiable` (`it.nombre_fiable = 0`): queda como evidencia (DUDA, con `sugerido`) y no cambia nada. Además se
   descarta el nombre que no se leyó con el ID si es el de alguien que acaba de pasar por ese equipo (`RECIENTES`, 10 min:
   lo leído y a quién se registró) o si la imagen trae completo el nombre del dueño del ID leído (el ID está bien leído).
   Si la misma credencial se vuelve a entregar mal leída igual y sin nombre, vale la corrección de hace un momento
   (`CORRECCIONES`, 20 s que no se alargan al usarla; nunca si la imagen trae el nombre del dueño de ese ID).
   **De lo leído sólo se guarda lo que puede ser un nombre** (`Personal::leidoParaGuardar`, `soloNombre` en la página): tal
   cual, con sus errores, pero nada si es otro renglón de la credencial (alergias, tipo de sangre, NSS, empresa) y sin
   números largos. Una **página anterior** (un equipo fijo puede pasar días sin recargar) no manda
   `nombre_fiable` ni `nombre_leido` (lo leído va en `persona`): el servidor lo toma como evidencia, **no cambia ningún ID
   con él** y tampoco lo guarda como nombre; los reportes siguen identificando esos casos (`identificarMalLeidos`).
   El servidor decide siempre con su base (si el teléfono corrigió con una copia vieja y el ID que leyó la cámara
   —`codigo_leido`— llega a alguien de la base, vale eso) y responde `codigo`, `persona` y `validacion`. **Incidencias**: el
   servidor **no cambia el ID** (el guardia lo vio en la ventana, ya validado por su teléfono, y lo aceptó): pone el nombre
   de la base, guarda la evidencia y, si él habría decidido otra cosa, lo deja como `sugerido`; de quien no está en la
   base se guarda el nombre sólo si lo escribió el guardia (`leido` en la lista: la nota «leído por la cámara» sólo cuando
   el nombre viene de una lectura). Borrar un
   registro borra su lectura. La validación nunca impide registrar. `medico.html` valida igual al escanear.
   Medido en local con la base real del cliente y las 559 personas de un día real (sin la base cargada en los teléfonos):
   367 confirmadas, 58 sólo ID, 62 dudas, 60 fuera de la base, **9 corregidas (8 habían quedado registradas con el ID de
   OTRA persona de la base**: la cámara confunde 5 y 6, y con números seguidos el ID equivocado casi siempre existe) y 3
   por revisar (el nombre a medias de la vecina de número). Pruebas: `api_lecturas_test.mjs`, `lecturas_pantalla_test.js`.
   **El nombre nunca frena el ID en el teléfono** (app 126, pedido del usuario; `Estabilizador`): un ID de la base se confirma
   con sus 3 lecturas aunque no se lea el nombre (`SIN_NOMBRE_EXTRA` 0; antes exigía 2 más y la cámara pedía «deja ver el
   NOMBRE»); si junto con el ID se leyó un nombre completo que no cabe en el suyo (basura como «CAEDENCIAL DE AKEESO», o la
   raya que dejó limpio el número de otra persona), 2 lecturas más y se confirma de todos modos marcado `nombreAjeno`
   (el servidor lo revisa con su base: OTRO_NOMBRE); sólo si ese nombre es (casi) exactamente el de OTRA persona de la base
   (`casiDeOtra`: a lo más 1 letra distinta, 2 desde 16, y de una sola persona) no se confirma (`faltaNombre`: «el NOMBRE
   leído es de otra persona»). Un ID que no está en la base (alguien nuevo), 2 lecturas más (`FUERA_DE_BASE_EXTRA`,
   `esperando`/`motivoEspera` «fuera»); uno imposible (cuidado 3), nunca. `esperaNombre` es 0 siempre: la página y el
   servidor validan con lo que haya.
   **Pendiente**: que el lector de la app decida «número y nombre» cuando los lee en la misma imagen (hoy descarta esas
   imágenes y puede entregar el ID del vecino sin nombre; ya le dice a la página si el nombre se leyó con el ID:
   `nombreConId`), y que Administración pueda corregir a mano el ID de un registro
   ya guardado (habría que mover también incidencias, permisos y tomas, y recalcular su turno).

14. **Actualizar la app: avisa sola y se instala con un botón; la llave de firma es lo que hay que cuidar.** La app es un
   cascarón que abre las pantallas del sitio: **casi todos los cambios llegan solos**, sin instalar nada; sólo hay versión
   nueva cuando cambia el lector (lo que está en `mobile/caseta/`). Fuera de Google Play (o de un administrador de
   dispositivos) Android **no permite** instalar sin que una persona lo acepte: lo más que se puede es avisar y dejarlo en
   un botón. **Publicada ≠ anunciada:** cada compilación publica en el sitio la APK y `descargas/avba-control-accesos.json`
   (`version`, `bytes`, `sha256`, `firma`, `fecha`), pero el aviso (`#app-aviso`, `js/app-actualizar.js`) sólo
   sale solo cuando la versión instalada es menor que la **anunciada**: la regla `appMinima` de `api/accesos-tarjeta.json`,
   que la app le pregunta al servidor (acción `APP_ANUNCIADA`, sin sesión: cualquier cuenta y el inicio de sesión) al abrir,
   cada 10 minutos y al volver a la app —antes sólo llegaba con las reglas del lector al abrir la caseta, y una tableta abierta
   por días no se enteraba—; sin señal, la última que supo (`ca_app_anunciada`) o `ca_tarjeta_reglas`. El orden es: publicar
   la versión → probarla en UN teléfono con «Buscar actualización» (arriba, en el encabezado de la caseta, `#app-al-dia`, o
   abajo de la página, `#app-version`: ése ofrece la última publicada) → subir `appMinima`. Nunca se ofrece una versión que no
   esté publicada; sin el `.json`, vale sólo la regla. **El aviso es fijo y discreto** (pedido del usuario): una línea arriba
   («⬆ Versión nueva de la app (N) [Actualizar]») que no se quita ni se va con el scroll; «Actualizar» la abre con lo que hay
   que saber y los pasos, y «Después» la regresa a una línea (`ca_app_despues`, 8 h, ya sólo hace que la cámara no espere). **La app que sabe actualizarse** (`disponible().actualiza`, desde la primera
   versión con `Actualizador.java`): «Actualizar ahora» → `LectorTarjeta.actualizar()` (sin parámetros: las direcciones
   están fijas en el código nativo, la página no decide qué se instala): lee el `.json` (si no hay una más nueva: `al_dia`
   sin bajar nada), baja la APK a la caché de la app (una descarga cortada sigue donde se quedó; revisa espacio), comprueba
   tamaño y suma, que sea esta app, una versión **mayor** y la misma firma, y la entrega al instalador de Android
   (`PackageInstaller`; el resultado llega a `ActualizacionReceiver`). **Android siempre pide confirmar** («¿Actualizar
   esta app?»): a propósito NO se usa la instalación sin confirmación de Android 12+ (`UPDATE_PACKAGES_WITHOUT_USER_ACTION`),
   porque esa ventana es lo único que la página no controla. Al instalarse la app se cierra y hay que abrirla (dice «App
   actualizada a la versión N», `ca_app_version`); lo guardado en el teléfono se conserva. El avance llega con el evento
   `actualizacion` (`descargando` con porcentaje o -1, `verificando`, `instalando`, `al_dia`, `error` con mensaje); sin
   noticias en 2 min la franja deja reintentar o bajarla con el navegador. **Permiso de instalar** (`disponible().instala`
   false, Android 8+): la franja explica qué activar («Permitir de esta fuente») y la app abre ese ajuste; al volver sigue
   sola; Android 11 cierra la app al permitirlo: al abrirla sigue (`ca_app_actualizar`, 10 min). Si la ventana de confirmar
   llega con la app atrás, se abre al volver (`ventanaPendiente`). **La app anterior** (sin `actualiza`): «Descargar la
   versión nueva» abre la APK en el navegador (`LectorTarjeta.abrir`); esa salida queda siempre a la mano. **Equipos
   fijos:** con una versión anunciada, `accesos.html` no abre sola la lectura continua (la cámara taparía el aviso):
   espera a «Después» o un minuto, y por 8 horas ya no espera (`CA_APP.antesDeLeer`, `antesDeLeerSolo`); con la cámara
   abierta, el panel de cada lectura lleva el renglón «⬆ Hay una versión nueva de la app (N): sal de la cámara y toca
   «Actualizar» arriba» (`mostrarEnApp`, `CA_APP.pendiente()`). **La llave de firma:** Android sólo instala
   encima una APK firmada con la misma llave; si cambiara, habría que desinstalar y se perdería lo guardado en cada
   teléfono (registros sin subir, fotos). La huella de la llave está fijada en `app-caseta.yml` (`AVBA_HUELLA_FIRMA`, es
   pública). La llave llega de la caché de GitHub (se borra a los 7 días sin usarla: es sólo un atajo) y su copia duradera
   está **cifrada en el servidor, fuera de `public_html`** (`~/avba-privado/control-accesos-firma/`; se cifra con el
   secreto opcional `AVBA_FIRMA_FRASE` o, si no existe, con la contraseña SSH). `mobile/caseta/scripts/llave-firma.sh`
   la comprueba en cada compilación, la respalda si falta, la recupera del servidor si la caché ya no la tiene y **nunca
   crea una llave nueva** (si no consigue la de la huella, la compilación se detiene); otro paso comprueba la firma de la
   APK antes de publicarla, y la versión nunca es menor o igual a la publicada. **Nunca** subir la llave (`*.jks`) al
   repositorio. Con la llave y el hosting alguien podría publicar una versión falsa: por eso la confirmación de Android
   se queda. Pruebas: `pantalla/app_actualizar` y `app/llave_firma` (servidor simulado); la descarga del actualizador se
   probó aparte en la computadora (cortes, reanudar, archivo que no coincide). **Sólo en un teléfono** se puede probar el
   instalador de Android (la confirmación, el permiso, Play Protect y los bloqueos de cada marca).

15. **Asistencia automática: lo que registra la caseta es la asistencia de quien tiene su credencial ligada** (pedido del
   cliente: no pasar lista a mano; `Asistencia.php`). **La liga** (`asis_credenciales`: `clave` = ID de la credencial sin
   ceros, `colaborador_id`, `desde`, `hasta`, `vigente` 1 | NULL —llave única `clave`+`vigente`: una credencial es de un solo
   colaborador a la vez—, `nombre_base`/`empresa_base` —cómo se llamaba en la base al ligarla—, `origen` igual | elegida |
   forzada | base | auto | nueva —la credencial que el sistema le dio en CDU: `credencialesNuevas`, cuidado 18—, quién y cuándo, y `corte`/`corte_por`; la tabla nace completa: el hosting no deja ALTER). El Excel de altas no trae el ID de la
   credencial: se busca por **nombre** en la base del cliente (`personal`). **Sólo lo seguro se liga solo** (pedido del usuario:
   «valida y filtra todos esos ID para que funcione como asistencia»; `ligarSeguras`): al consultar la asistencia (`ASIS_INICIO`,
   `ASIS_LISTA`, `ASIS_SEMANA` y su Excel, `ASIS_COLABORADORES`, `ASIS_CREDENCIALES`; también quien pasa lista) y sólo si cambió la
   base del cliente, los colaboradores o las ligas (`firmaLigas`, guardada en `ca_ajustes.asis_liga_auto`; lleva la versión de las reglas,
   `REGLAS_LIGAS`: al publicar reglas nuevas la firma de antes ya no coincide y corren aunque nada más haya cambiado —en producción el
   personal de AVBA nunca se agregó porque la asistencia se había consultado antes de publicar `traerDeLaBase` y nada cambió después—;
   subirla cada vez que cambien), la credencial `seguro` de
   cada colaborador se liga con `origen` «auto», usuario «automatica» y `desde` el inicio de la semana de su alta; sólo si la
   empresa de la mayoría se conoce y es la suya, a quien **nunca** ha tenido una liga y con una credencial que **nunca** se ha ligado a
   nadie: lo que quien administra ligó, quitó o anuló no se vuelve a tocar. Lo demás, `ASIS_CREDENCIALES` (`credencialesRevisar`,
   `propuestas`) lo propone y quien administra confirma (`ASIS_CREDENCIALES_GUARDAR`, o el número en la ficha); la pantalla dice
   cuántas «se ligaron solas». Con el Excel de altas y la base reales (sólo en local): de 58 colaboradores, las 47 seguras se ligan
   solas en la primera consulta (~50 ms; las siguientes, sin cambios, ~8 ms).
   **El personal de AVBA sale SOLO de la base del cliente, sin Excel** (pedido del usuario: «el archivo no me funcionó… tengo la
   información arriba, pero no me está haciendo el filtrado… Todo este control es únicamente de AVBA. Vamos a separarlo de lo
   general»; `traerDeLaBase`, desde `ligarSeguras`, con la misma firma): cada persona de la base con empresa de AVBA
   (`esEmpresaPropia`, la regla del perfil AVBA) es colaborador de la planta del personal (`plantaDelPersonal`:
   `PLANTA_DEL_PERSONAL` «ATC III Y IV», que se crea si no hay ninguna planta; su id queda en `ca_ajustes.asis_planta_base`, así
   cambiarle el nombre no crea otra; con varias plantas y ninguna de ésas, no se adivina: la pantalla lo dice —`aviso_planta` en
   `ASIS_TURNOS` y `ASIS_COLABORADORES`, «ponle ese nombre a la suya»— y se reintenta en cada consulta: la firma no se guarda, ni si no se
   pudo tomar el candado o hubo un error, `reintentarBase`), con su puesto (el cargo de la base) y su
   credencial ligada desde el lunes de la semana (origen «auto», usuario «automatica»: «Contar desde antes…» la mueve). **Una sola vez
   por credencial** (tabla `asis_desde_base`: clave → colaborador; nace completa): a quien se da de baja, se le cambia el nombre o se le
   quita la credencial no se le vuelve a agregar, ni a una credencial que ya se ligó alguna vez. No se agrega a quien ya es colaborador
   con un nombre igual o parecido (`mismoNombre`: el del Excel o uno agregado a mano; su credencial se liga como siempre). Dos
   credenciales de AVBA con el mismo nombre: un solo colaborador sin ligar (se elige en «Ligar credenciales»). Dos consultas a la vez no
   agregan dos veces (`GET_LOCK`). **El Excel de altas encima** reconoce a quien se agregó solo (todavía sin número) también con el
   nombre escrito distinto (`esLaMisma`, si es el único que se parece: «ROSA E. GALVAN» / «ROSA ELENA GALVAN», PENA / PEÑA): le pone su número,
   nombre y puesto sin duplicarlo, y su credencial sigue contando. Con la base real (sólo en local): 62 personas de AVBA → 60
   colaboradores en «ATC III Y IV» (0.6 s la primera vez, ~14 ms después), 58 ligados solos y 2 nombres con dos credenciales por
   elegir; el Excel de altas encima reconoce a los 50 de su hoja y sólo agrega los 8 de CDU. Prueba: `api_asistencia_base_test.mjs`.
   `seguro`: una sola credencial con el **mismo nombre** (`nombreIgual`: las mismas palabras en el mismo orden, con los
   apellidos antes o después —`claveDeRotacion`—; «JUAN PEREZ LOPEZ» no es «JUAN LOPEZ PEREZ»), de la empresa de la mayoría y
   sin otro colaborador que se llame igual: se liga sola (o, si no se pudo, viene marcada). `elegir`: dos credenciales con ese nombre (se sugiere la de la
   empresa de la mayoría o, de la misma empresa, la única que se ha usado en la caseta en 60 días —`diasDeUso`—; si las dos
   entran los mismos días son dos personas: `una_sola`, sólo se marca una), un nombre parecido (`mismoNombre`; a lo más
   `MAX_PARECIDOS` 5), otra empresa, o dos colaboradores que se llaman igual. `sin`: nadie con ese nombre. `sePuedeLigar`:
   nombre igual → se liga; parecido → se confirma viendo los dos nombres (`CREDENCIAL_DUDA` con su `clave` y
   `puede_forzar`; queda `elegida`); distinto o fuera de la base → sólo Administración AVBA con `forzar` (`forzada`). En
   la ficha **cada credencial se confirma por separado** (`forzar_credencial`: la lista de IDs ya confirmados) y la
   pregunta que enseña un nombre de la base sólo se hace con el **nombre ya guardado** del colaborador (cambiar el nombre y
   agregar una credencial dudosa a la vez: «guarda primero el nombre»; un colaborador nuevo se agrega sin ligarla y la
   pantalla abre su ficha con el número puesto: `credencial_pendiente`). **A NOMINA, de la base del cliente sólo se le
   enseña a quien se llama como sus colaboradores** (ID, nombre, empresa y si se ha usado; nunca fechas ni horas, ni de
   quién es una credencial con otro nombre, ni —de un nombre corto que se parece a más de 5— uno por uno). `desde` (por
   omisión el lunes de la semana; nunca futuro): lo anterior no cuenta. Las automáticas cuentan desde el lunes de la semana del
   alta del colaborador; «Contar desde antes…» (`desde_auto`, `adelantarAutomaticas`) mueve ese día hacia atrás —nunca hacia adelante ni
   antes de lo que esa credencial contó para otra persona— y anota en `nota` de dónde venía y quién lo pidió. A un dado de baja no se le liga nada. **Quitar no
   borra:** «ya no la usa» la cierra (`hasta` = ahora: lo que contó se queda) y «nunca fue suya» la anula (`hasta` =
   `desde`); dar de baja cierra sus ligas. **Nadie cuenta dos veces:** una credencial que ya contó para una persona empieza
   a contar para la siguiente cuando DEJÓ de contar para la primera (`finDeLiga`: lo primero entre que se quitó y su corte);
   lo leído mientras fue de otra, o después de que se le quitó, no entra en sus jornadas (`asistenciasDeAccesos`: el
   «dueño» de cada lectura). **La base del cliente cambia sin avisar** (`estadoDeLigas`): `fuera` (el ID ya no está: sigue
   contando, se avisa), `otra` (ese ID ahora tiene un nombre que no es el de la liga ni el del colaborador: deja de contar)
   y `nombre` (al colaborador le cambiaron el nombre y ya no es el de su credencial; no aplica a una liga `forzada`).
   **El corte se guarda la primera vez que se ve** (`corte`, `corte_por`; lo anotan al momento `Asistencia::alCambiarBase`
   —desde `Personal::guardar` e `importar`— y `colaboradorGuardar`) **y ya no se mueve**: lo que dejó de contar no vuelve a
   contar porque después editen a esa persona o el cliente la quite de su base; sólo se quita si el nombre vuelve a
   coincidir. Una credencial con la liga cortada (`otra`) está libre para su dueño de ahora: al ligársela, la anterior se
   cierra sola. Si el cliente cambia el ID de la persona, la liga pasa sola al nuevo (`Asistencia::alCambiarId`: sólo si
   seguía siendo de esa persona; una `forzada` sigue `forzada`).
   **Qué cuenta** (`asistenciasDe`, una función sin base de datos; se calcula al consultar y **no se copia nada a
   `asis_marcas`**: un registro borrado o un día omitido se reflejan solos): la **ENTRADA que empieza una jornada**, para su
   día de calendario: sin lecturas antes, `JORNADA_H` (16) horas o más desde la última entrada que contó, o tras una salida
   de hace `SALIO_Y_VOLVIO_H` (3) horas o más. El personal trabaja turnos de 12 h de día (entra ~05:40) o de noche (~17:40):
   así la noche cuenta el día en que empieza y no gana el siguiente por reentrar de madrugada o porque su salida se leyó en
   el carril de entrada, y quien llega antes de las 05:30 a su turno de día sí cuenta ese día. Una **SALIDA sin entrada**
   cuenta si es de `SALIDA_SOLA_DESDE` (12:00) en adelante («sin entrada registrada»). Una por día (la primera). No cuentan:
   las lecturas `OTRO_NOMBRE` (cuidado 13), la salida que da Administración, ni una hora no creíble frente a `recibido`
   (más de 15 min adelantada o de 7 días atrasada). Cada día se calcula siempre con las lecturas de su semana y de la
   anterior (`porSemanas`): la lista de un día, la semana y el Excel dicen lo mismo. La planta es la que tenía a esa hora.
   **Con lo marcado a mano** (`ultimasMarcas`): gana lo marcado si quien marcó **tenía a la vista** el registro de la
   caseta; si no (el registro llegó después —la caseta sin señal, o llegó tarde—, o se marcó sin señal con una lista
   vieja), cuenta el registro. Se compara `recibido` (la hora en que el registro LLEGÓ al servidor, no el reloj del
   teléfono de la caseta) con `visto`: la hora del servidor de la lista que el teléfono tenía al marcar (`ASIS_LISTA`
   responde `ahora`, fuera de la `firma`; viaja con cada marca —también en `js/pendientes.js`— y se guarda en la tabla
   `asis_marcas_vio`, aparte porque a `asis_marcas` no se le pueden agregar columnas; una página anterior no lo manda y
   vale la hora de la marca). Una falta a mano con registro de la caseta el mismo día lleva `aviso` (lista, semana y hoja
   «Revisar» del Excel): nunca se resuelve en silencio. Sin señal, o con la lista de hace más de 3 minutos, la pantalla
   no afirma «todavía no pasa su credencial» («no se sabe»), y una lista prestada de otro día no dice nada de la caseta.
   **Turno de noche y medianoche:** quien entró ayer por la tarde y sigue en ese turno sale en la lista de «hoy» como
   «entró ayer a las 17:40: ese turno ya contó ayer» (`entro_ayer`), y si aun así se le marca «Asistió» se avisa para que
   no cuente doble. **A nadie se le pone falta sola:** un
   día pasado sin nada de quien tenía credencial (`diasConCredencial`, con el historial de sus ligas) es «sin entrada»
   (`sin_entrada`, «SE»), aparte de «sin marcar». Si no se puede leer el control de accesos, `accesos` es false, la pantalla
   y el Excel lo dicen (sólo se ven las marcas a mano) y nadie queda «sin entrada». Lo que la regla no ve y se corrige a mano: quien dobla turno sin salir cuenta un
   solo día salvo que su salida sea de tarde; una visita corta en su descanso cuenta como asistencia. Medido en local con el
   Excel de altas y la base reales (sólo en la carpeta de trabajo, nunca en el repositorio): de 58 colaboradores, 47 listos
   para ligar, 5 para elegir a mano y 6 que no están en la base de credenciales (los de la otra planta: siguen con pase de
   lista); en un día real, 32 de 50 con asistencia por la caseta. Pruebas: `php/asistencia_jornadas.php` (la regla),
   `api_asistencia_accesos_test.mjs` y `asistencia_accesos_pantalla_test.js`. **Pendiente** (decidir con el cliente): si «sin
   entrada» pasa a falta al cerrar la semana, las horas trabajadas, y una columna con el ID de la credencial en el Excel de
   altas.

16. **Observaciones: informativas y permanentes** (pedido del cliente; botón OBSERVACIÓN de `accesos.html`,
   `api/Observaciones.php`). La persona trae algo que no se permite dentro (cadena, pulsera, reloj…): el guardia le pide
   quitárselo y guardarlo, y lo anota **para que todos los guardias sepan quién podría volver a ponérselo dentro de planta**.
   **No se revisa ni se cierra:** si no cumple, es otro proceso (el guardia levanta una INCIDENCIA). Sólo se quita si se
   anotó por error (quien la hizo, en sus primeras horas, o Administración AVBA). **Es independiente de la entrada y la
   salida:** el botón abre el lector (título «OBSERVACIÓN»; sin la app, o si el lector se cierra sin leer, se escribe el ID;
   «+ Agregar observación» en «Última credencial leída» usa la última leída), la ventana dice de quién es (nombre y empresa
   de la base; de quien no está, lo leído con su nota) y las que ya tiene, y se marca «¿Qué trae?» (varias, con su icono;
   las de la regla `observaciones.articulos`, entre ellas «Calzado con casquillo metálico», `CASQUILLO`, con una bota —🥾 en
   la app—) y/o un comentario (con «Otro», obligatorio). **Lo mismo a varias personas** (pedido del usuario: una lista de IDs
   con calzado de casquillo): al escribir el ID (no al leer una credencial) se pueden poner varios separados por coma o espacio
   («287, 412 1105»; `idsObs`: sin repetir —00287 = 287— ni los que son sólo ceros, hasta `MAX_IDS_OBS` 60): la ventana enseña a
   cada persona (nombre y empresa de la base, «no está en la base», cuántas ya tiene) y se anota una observación a cada una,
   cada una por la cola como si se hubiera hecho una por una (se mandan juntas al final: `sinEnviar`), con un solo aviso y
   «Deshacer» para todas. Un ID escrito queda como viene en la base («287» → «00287»). No cuenta como entrada ni salida
   en ningún lado. Va por la **misma cola sin señal** (`clase: 'observacion'`, con la llave de subida, confirmada con
   `ACCESOS_EXISTEN`, también desde `js/pendientes.js`); el ID se valida con lo leído como en una incidencia (evidencia en
   `accesos_lecturas` con clase «O»; el servidor no cambia el ID que el guardia aceptó). **Todos los teléfonos las tienen
   todas** para avisar sin señal: llegan con la consulta de cada minuto (también al volver la señal y al volver la app al
   frente), sólo lo que falta (`obs_v`: «cuántas.última.suma.recibida»; `obs_desde`: el id más alto que tiene; el servidor
   manda `obs_nuevas` si su versión más las nuevas da la de ahora, si no la lista completa) y se guardan en `ca_accesos_obs`
   (con lo suyo que el servidor todavía no refleja: `mias`, con un contador, no con la hora). **Se ven en cada lectura de
   esa persona**, entrada y salida: en la confirmación grande, un recuadro ámbar «⚠ OBSERVACIÓN» con un icono por artículo,
   el comentario y «Anotada hoy 06:10 · CASETA PUNTO 1» (o la fecha; hasta 3); en «Última credencial leída» igual; en la
   lectura continua, la app nueva (`disponible().observaciones`) la pinta en su propio recuadro ámbar del panel
   (`obsTitulo`, `obsIconos` —emoji—, `obsTexto`, `obsDetalle`) con el panel de su color, y a la anterior le llega arriba de
   todo en renglones con el panel en amarillo; el panel dura 6 s con observación o permisos (8 es lo más que acepta la
   app; la siguiente credencial lo reemplaza) y suena el tono de aviso. Tarjeta «Observaciones del turno» (las hechas en el
   turno, de todos los guardias; las de este teléfono por enviar arriba), «En planta» marca a quien tiene una e historial de
   la persona (todas). El equipo de modo fijo (E/S) no tiene el botón. Los días omitidos no cuentan. **Pitido:** cada
   credencial leída suena (con los botones, la cámara del navegador y la lectura continua): la app nueva pita sola al leer
   (`disponible().pitido`, por el volumen de medios); la anterior y el navegador, la página (Web Audio: `pitidoLectura`); si
   hay algo que ver (observación, permiso vencido, fuera de la base), dos tonos. La **primera versión** (se revisaba a la
   salida si cumplió, con una pausa del equipo fijo) ya no existe; sólo queda `accesos_revisiones`/`OBSERVACION_REVISAR`
   para lo que haya quedado en una cola. Pruebas: `api_observaciones_test.mjs` y `observaciones_pantalla_test.js`.
   **Pendiente**: verlas en el tablero y su Excel; el panel de la app nueva sólo se puede probar en un teléfono.

17. **Credenciales temporales: INGRESO TEMPORAL y SALIDA TEMPORAL** (pedido del cliente; `accesos.html`, `api/Temporales.php`,
   `js/ine.js`). Quien todavía no tiene credencial de acceso (visitas, inducción) entra con una **credencial temporal** («ID:
   ATC-0100» o «ID: ATC-003»: unas traen 4 dígitos y otras 3, regla `temporal.digitos` [3, 4]; con letras; con las mismas
   rayas de la impresora): no es de una persona, se presta y se devuelve. **Nunca se lee
   con ENTRADA y SALIDA** (pedido del cliente, «para no equivocarnos»): el lector de la credencial de acceso puede tomar
   «ATC-0100» con la raya leída como «1» por «01100», el ID de un trabajador. **Ingreso:** 1) el lector lee la credencial
   temporal: la app ya instalada, en su modo «patrón» (`opcionesTmp`: las letras de `temporal.prefijos` con la raya quizá
   pegada y los dígitos; una raya leída «|» o «I» se quita y, desde la app que enfoca sola, también un «1» que mide menos de
   la mitad que los otros números —la raya por su forma: `digitosSinRayas`, prueba `credencialTemporalConRaya`—; en la página,
   lo leído con 3 o 4 dígitos que empieza con 0 —así vienen impresas— es ése; si no —la raya leída «1» con la app anterior:
   «ATC-003» leída «1003»—, arma las opciones: lo leído y lo que queda sin uno o dos «1» con 3 o 4 dígitos, primero las que
   empiezan con 0: `credDeLectura`; con más de una, «Revisa el número»); con el modo normal no se leía (las letras pegadas al número se toman como dígitos). Se probó
   en la computadora con el analizador de la app. 2) La ventana `#v-tmp` deja revisar o escribir el número (sin la app, si no
   se lee o con «Escribir ID» —sólo números: lleva las letras de la regla—) y avisa si esa credencial ya tiene un ingreso sin
   salida. 3) **La INE: sólo su FOTO** (pedido del cliente: «para la INE sólo debe tomar la foto, no necesito información»):
   el botón «📷 Tomar foto de la INE y registrar» (`#tmp-foto`) abre la **cámara normal del teléfono** (`#tmp-archivo`, un
   `input type=file capture=environment`: enfoca sola, y la página no la puede abrir sin que el guardia toque; sin número no
   se abre) y **con la foto se registra**; si cierra la cámara sin foto, no se registra nada y la ventana sigue. **No se lee
   ningún dato de la INE** (ni el nombre): la foto se queda en ese teléfono como las de las credenciales (cuidado 7,
   `diasFotosLocales`) y al servidor va sólo el número de la credencial temporal y la hora (`identificacion` «foto», `nombre`
   vacío). Por eso la lista dice «Foto de la INE en este equipo» o «…en el teléfono de» quien la registró (también «En
   planta», su Excel y el PDF de datos del turno). Lo de la primera versión (que leía el nombre de la INE: `ine_reverso`, `ine_frente`, `escrito`) se
   sigue mostrando con su nombre. **Salida:** sólo la credencial temporal, sin foto; leída sin duda se registra al momento
   («Entró a las 08:10 · 2 h dentro» o «⚠ Sin ingreso temporal registrado»); con duda, si sólo una de las opciones está
   dentro es ella; si ninguna, la de dentro que se registró con una raya leída «1» de más (`clavesParecidas`, con una nota en
   el registro); si no, la ventana. Misma
   **cola sin señal** (`clase: 'temporal'`, llave de subida, confirmada con `ACCESOS_EXISTEN`; también desde `js/pendientes.js`).
   **Los demás botones las rechazan** (`documentoAjeno`, con el texto de la imagen: «Es una CREDENCIAL TEMPORAL: usa los botones
   INGRESO TEMPORAL o SALIDA TEMPORAL», «Es una INE…»; nunca una imagen con los letreros de la credencial de acceso —NSS,
   EMPRESA, CARGO, TIPO DE SANGRE, ALERGIAS—, aunque el nombre de su empresa empiece con esas letras: `MARCAS_ACCESO`); la INCIDENCIA de quien trae credencial temporal abre su ventana sin ID
   y pide escribir su nombre (o pone el de su ingreso, si lo tiene); la lectura continua pinta «CREDENCIAL TEMPORAL» en amarillo y no registra nada. **Van
   aparte**: no entran en `accesos_registros`, ni en los totales, el cuadre, la base del personal o la asistencia. Tarjeta
   «Credenciales temporales» (quién está dentro —la regla de En planta: su última lectura desde las 05:30 es un ingreso— y los
   movimientos del turno, armada con la copia de cada tableta: `movsTmp`, `emparejarTmp`, `dentroTmp`), «En planta» de
   Administración («y N con credencial temporal», aparte, también en su Excel) y el PDF de datos del turno (tabla aparte). El
   equipo fijo de modo E/S no tiene los botones. Pruebas: `api_temporales_test.mjs` y `temporales_pantalla_test.js`.
   **Pendiente**: verlos en el tablero del cliente y su Excel; probar con la cámara real cómo se lee la credencial temporal
   (con sus rayas) y la foto de la INE en los teléfonos de la caseta.

18. **Plantas: el mismo sistema, una copia por planta; CDU lee QR** (pedido del usuario: «generar este sistema por módulos,
   tal como funciona es para planta ATC, ahora necesito otro módulo para CDU, una planta diferente donde vamos a
   implementar QR»). Cada planta es una **carpeta propia en el hosting** (`public_html/controlaccesos` = ATC,
   `public_html/controlaccesos-cdu` = CDU) con el **mismo código** (el despliegue lo sube a las dos), **su propia base de
   datos** (su `config/config.php`) y **sus propias cuentas, base del personal, registros, tablero y reportes**: no se
   mezcla nada y una mejora llega a las dos. Se eligió así porque el hosting no deja ALTER (no se le puede agregar la
   planta a las tablas que ya existen) y porque así una planta no puede tocar los datos de la otra.
   **¿Cuál es?** La carpeta: `api/Planta.php` en el servidor y `js/planta.js` en la página (`PLANTA` en config.php la puede
   fijar). Lo propio de cada planta va en `api/plantas/<clave>.json` (CDU: nombre, `lector` qr, la planta del personal de
   AVBA para la asistencia, el patrón de su QR y las letras de sus credenciales temporales «CDU-…»); ATC no tiene archivo
   y no cambia en nada (sus reglas sólo agregan `planta`).
   **En el navegador** las dos comparten el dominio: en CDU, `js/planta.js` guarda todo con `ca_cdu_` (sesión, copia de la
   base, cola sin señal, fotos) para que nada se suba al servidor de la otra planta; cerrar sesión en una no cierra la otra.
   **La app** (una sola: su dirección fija abre ATC) sirve para las dos: la página de CDU usa el lector de QR de la página
   (no hace falta otra versión de la app); al entrar con una cuenta de CDU la tableta recuerda que es de CDU
   (`caeq_planta`) y, al abrir la app, la página de ATC se cambia sola a la de CDU (sólo dentro de la app). **Nadie elige
   planta** (pedido del usuario: «necesito que el personal de ATC y de CDU estén ya cada quien a su planta. Ellos no tienen por qué
   seleccionar una. Nosotros con antelación se las debemos de asignar»): la cuenta se crea en su planta —ésa es su asignación— y el
   inicio de sesión de cualquier planta la reconoce (`Auth::login` → `OTRA_PLANTA`, con `Planta::otras`/`conexionDe`: sólo lectura
   de las cuentas de la otra): la persona escribe su usuario y su contraseña y entra directo a la suya, y la tableta queda de esa
   planta. Ya no hay enlace «¿Tu cuenta es de otra planta?». Los usuarios no se repiten entre plantas (`Auth::crear`; Administración
   AVBA sí puede llamarse igual en las dos: entra a la planta de la dirección o de la tableta; Cuentas avisa los repetidos de antes).
   Administración prepara una tableta de antemano con «Pasarla a la planta …» en su menú (`#otra-planta` de `index.html`). Si la
   otra planta no está instalada (sin su config.php) o su base no responde, todo sigue como antes. Pruebas: `api_plantas_login_test.mjs`
   y `plantas_login_pantalla_test.js`. La app se sigue publicando sólo en la carpeta de ATC
   (`descargas/`): desde CDU los enlaces y la actualización van ahí.
   **QR** (`js/lector-qr.js`, jsQR): la caseta (ENTRADA, SALIDA, INCIDENCIA, OBSERVACIÓN, INGRESO/SALIDA TEMPORAL y la
   lectura continua de los equipos fijos) y el servicio médico leen el QR con la cámara del equipo; el QR de la credencial
   trae el ID (`qr.patron`), se lee exacto (no pasa por la corrección de rayas: `r.qr`) y se valida con la base como siempre
   (sin nombre leído: SOLO_ID); el de una credencial temporal trae sus letras y su número y sólo vale con INGRESO/SALIDA
   TEMPORAL; otro QR no se registra. **Imprimir QR** (`qr.html`, desde Personal y permisos): las etiquetas para pegar en las
   credenciales, del personal de la base o de credenciales temporales; entre más grande, de más lejos se lee.
   **Instalar** (`instalar.php`): el usuario crea en hPanel la base nueva y vacía; la página escribe el config.php de la
   planta con la clave de instalación de ATC; luego login.html crea la primera cuenta de Administración.
   **Los IDs de CDU los pone AVBA con el sistema** (pedido del usuario: «nos van a compartir una base de datos donde vienen los
   nombres, los puestos… nosotros vamos a generar un ID para vincularlo… vamos a tener control de los IDs. Que sean lo más
   claros, lo más sencillos, para que al analizar el QR sea muy rápido»; regla `ids` de `cdu.json`): **5 números, desde el
   10001, en orden y sin ceros a la izquierda** (10001, 10002…): se dicen y se escriben fácil («Escribir ID» pide 5) y su QR
   es el más chico que existe (21×21 cuadritos, sólo números, con la corrección de errores más alta), el que se lee más rápido
   y desde más lejos. Al cargar el Excel del cliente (`Personal::importar`), quien viene sin ID recibe el siguiente; quien ya
   está en la base por su nombre conserva el suyo (así se puede volver a cargar la lista cada vez que llegue con altas); un ID
   nunca se repite, aunque a la persona se le quite de la base; NSS, CURP y lo demás del archivo no se guardan. Al agregar a
   alguien a mano el ID se pone solo. Después, «Imprimir QR» de los nuevos. ATC no cambia: su ID es el de la credencial del
   cliente. Pruebas: `cdu_ids_test.mjs` y `cdu_ids_pantalla_test.js`.
   **La asistencia de AVBA en CDU** (pedido del usuario: «Retomamos lo de asistencias Avba porque cuando esté funcional se va
   a gestionar en Cdu»): el control de asistencia funciona igual en la copia de CDU, con su propia base. El personal de AVBA de
   la base de CDU (empresa con «AVBA») se agrega solo a la planta «CDU» (`plantaDelPersonal` de `cdu.json`) con su ID ligado, y
   lo que la caseta lee de su QR es su asistencia (Pase de lista, Llegadas por turno, Semana y su Excel). Como en CDU los IDs
   los pone AVBA, **a quien no tiene credencial se le da una desde la asistencia** («Darles credencial» en Colaboradores, o
   «Darle credencial» en su renglón; `Asistencia::credencialesNuevas`, acción `ASIS_CREDENCIAL_NUEVA`, NOMINA y ADMIN, sólo
   en la planta con `ids.automaticos`): primero se revisa —quién recibe qué ID (los siguientes, en el orden de sus nombres),
   quién se llama igual o parecido a alguien de la base (`propuestas`: puede ser la misma persona, se liga con «Ligar
   credenciales»; si es otra persona se marca `otra_persona` y recibe la suya después de los demás, así los de la revisión
   reciben justo el ID que se les enseñó) y a quién no se le da (ya tiene, de baja)—; al darla, entra a la base del personal
   (`Personal::agregarConIdsNuevos`: con el candado de los IDs, sube la versión de la base para las tabletas) con su nombre,
   la empresa de AVBA que más se repite en la base (`empresaParaNuevas`; sin nadie de AVBA, `EMPRESA_NUEVAS` «AVBA
   INSPECTIONS») y su puesto, y su credencial queda ligada (origen «nueva», desde el lunes); dos a la vez no dan dos
   credenciales (`GET_LOCK` propio). Después, «Imprimir sus QR» (`qr.html?ids=…`) o «Imprimir QR» de todo su personal
   (`qr.html?quien=asistencia`): **Nómina entra a `qr.html` sólo con «El personal de AVBA» y «Unos IDs»** (`QR_ETIQUETAS` con
   `quien=asistencia` —las credenciales ligadas a colaboradores activos: `Asistencia::clavesDeColaboradores`— o sus IDs; los
   demás van en `no_son` sin decir si están en la base; ni toda la base ni otra empresa). `ASIS_COLABORADORES` responde
   `ids_automaticos` y `qr`. En ATC nada de esto sale. Pruebas: `cdu_asistencia_test.mjs` y `cdu_asistencia_pantalla_test.js`.
   **Lo que no se pudo probar aquí**: la cámara real de las tabletas leyendo QR (distancia, enfoque, luz; la frontal de foco
   fijo ve nítido desde ~30 cm: con la etiqueta grande se lee mejor), la impresión real de las etiquetas, el instalador
   contra la base real del hosting y la app cambiándose sola de planta en una tableta. Pruebas:
   `cdu_qr_pantalla_test.js` y `cdu_instalar_test.mjs` (con `plantas.sh`).
   **Pendiente** (decidir con el usuario): qué trae el QR si las credenciales de CDU ya lo tienen impreso (se ajusta
   `qr.patron` sin tocar código), si Administración AVBA quiere una sola cuenta para las dos plantas, si el control de
   asistencia de AVBA debe juntar las llegadas de CDU con las de ATC (hoy cada planta tiene el suyo) y los horarios de los
   turnos de CDU (hoy los mismos de ATC: 05:30 y 17:30) con su tolerancia para los retardos.

19. **Copia automática de la base desde Drive** (pedido del usuario: «Tengo una base de datos que está en Drive. Esa la actualiza
   el cliente todos los días. Necesito que se verifique cada hora, se descargue una copia y se actualice lo de nosotros… Nosotros
   sólo vamos a consultar»; `api/Drive.php`, tarjeta en `personal.html`). **Quién lee el archivo:** sólo la cuenta de Google que
   tiene acceso (la que usan en la plataforma), así que el trabajo lo hace un **script de Google (Apps Script) de esa cuenta**, que
   arma `personal.html` («Activar», sólo ADMIN) con la dirección de la planta y una clave nueva: cada hora (activador `everyHours(1)`)
   pide los datos del archivo a la API de Drive y, si cambió desde la última copia que llegó bien (`modifiedTime|md5Checksum` en sus
   propiedades), lo baja —una hoja de Google, exportada a .xlsx; un .xlsx o .csv, tal cual— y lo manda a `DRIVE_COPIA`; si no cambió,
   sólo avisa que revisó (así la tarjeta sabe que sigue vivo: «sin noticias» a las 3 h). **Sólo lectura:** el manifiesto pide
   `drive.readonly` (más `script.external_request` y `script.scriptapp`; el servicio avanzado de Drive sólo enciende la API) y todas
   sus llamadas a Drive son lecturas: no puede cambiar ni borrar el archivo. Si la plataforma no acepta la copia (clave equivocada,
   error), el script falla con el motivo y Google le manda un correo a esa cuenta; en pausa no falla (no se recibe nada y lo manda al
   reanudar). La clave se ve una sola vez (en el script) y en la base sólo queda su huella; «Cambiar la clave» deja sin servir la
   anterior. Cada planta tiene su clave, su script y su archivo. **Qué se carga solo** (con las reglas de «Cargar Excel» y nunca se
   quita a nadie): personas nuevas con un ID normal (o el que pone el sistema en CDU) y cambios de empresa o puesto. **Se deja para
   revisar** (tabla en la tarjeta, «Revisar y cargar» abre la revisión de siempre con esa copia y carga todo): otro nombre en un ID
   (puede ser otra persona: el nombre valida cada lectura y liga la asistencia), cómo se escribe un ID, un ID que no parece de
   credencial (un NSS en la columna del ID, letras, o más de 300 arriba del más alto: haría creíbles lecturas imposibles en la
   caseta) y, en CDU, un nombre parecido al de alguien de la base o el mismo nombre con otro puesto (no reciben ID solos: los IDs
   siguen seguidos). **No se carga nada solo** con la base vacía (la primera carga) o con más de 30 personas nuevas de golpe (o el
   10 % de la base: ¿cambiaron las columnas?). Sólo la copia más nueva se carga a mano (una anterior regresaría la base). Las tabletas
   reciben la base nueva en menos de un minuto (la versión sólo sube si se escribió algo). **Lo que no se pudo probar aquí:** el script
   en Google de verdad (se probó corriéndolo con un Google simulado que habla con la plataforma), el archivo real del cliente (sus
   columnas: la primera copia se revisa a mano) y la cuenta de empresa (un administrador de Google puede bloquear los scripts sin
   verificar). **Pendiente**: si el archivo trae varias hojas, se lee la primera.

20. **La ficha de cada persona: su fotografía, sus incidencias y si está vetada** (pedido del usuario: «Todas las personas deberán de
   tener una fotografía. En el primer acceso se les tomará la fotografía para que en los consiguientes se muestre el ingreso y su
   fotografía para validar que sí sea esa persona… solo la pide la primera vez cuando el usuario no tiene foto»; «al ingreso muestre
   claramente si se registró alguna incidencia… que ya no sea verde de acceso normal, sino… amarillo, como de precaución… o rojo si es
   una incidencia mayor, si es que se vetó a la persona… debe también existir la opción de vetar a la persona, negar el acceso»;
   `api/Personas.php`, `accesos.html`, `js/lector-qr.js`). **Fotografía:** la caseta la toma la primera vez que pasa la credencial de
   alguien **de la base** que no tiene (con los botones, la confirmación pide «Tomar su fotografía» o «Ahora no» y, sin tocarla, se quita
   sola —el botón sigue en «Última credencial leída»—; en la lectura continua
   con el lector de QR de la página la cámara pasa sola a tomarla, con un óvalo para la cara; con la app de la credencial —ATC— la
   cámara del teléfono, desde la confirmación, «Última credencial leída» o «Buscar persona»). Va por la misma cola sin señal y se sube
   **una sola vez**: una persona tiene una foto vigente; si dos tabletas la toman a la vez se queda la primera. En las siguientes
   lecturas sale en grande («Verifica que sea la persona»), en «Última credencial leída», en «Buscar persona» y en el panel de la lectura
   continua de la página. Administración y la planta la quitan si se tomó mal (se vuelve a pedir). La regla `fotoPersona` `false`
   (en `api/accesos-tarjeta.json` o sólo en una planta) deja de pedirla, sin tocar código. No es la foto de la credencial (ésa
   nunca sale del teléfono: cuidado 7). **Incidencias:** cada teléfono tiene las de todas las casetas del último año (como las
   observaciones, sólo lo que le falta cada minuto, y sirve sin señal) y en cada lectura de esa persona la pantalla va en **amarillo**
   con «TIENE UNA INCIDENCIA», qué pasó, cuándo y quién (hasta 3); también «Última credencial leída» y el panel de la lectura continua.
   **Vetos:** Administración y la planta (no el guardia) vetan desde «Buscar persona» (motivo obligatorio; «hasta» opcional: sin fecha,
   hasta que se quite) y lo quitan ahí mismo (queda el historial con quién y por qué); la tarjeta «Personas vetadas» los lista. Todas las
   tabletas lo saben en menos de un minuto. Al leer la credencial de alguien vetado en una **ENTRADA**, la pantalla se pone en **rojo**
   «ACCESO NEGADO» con su foto y el motivo, **su entrada no se registra** y el intento queda como incidencia «Intentó entrar estando
   vetado» (una vez cada 2 min por persona); su **SALIDA** sí se registra, en rojo con el veto a la vista. Si un teléfono sin señal
   (sin el veto) lo deja entrar, el servidor lo registra (ya entró) y responde `vetado`: el teléfono lo avisa. **Colores:** entrada
   normal verde, salida normal **azul** (antes roja: el rojo quedó para el veto), con incidencias amarillo, vetada rojo. **Lo que no se
   pudo probar aquí:** la foto con la cámara real (luz, distancia a la cara) y, en ATC con la app, la cámara del teléfono desde la
   página; el panel de la app de ATC en la lectura continua no enseña la foto (es de la app: sólo dice «Falta su fotografía» en un
   renglón, y la incidencia y el veto en renglones con el panel en amarillo o rojo). **Pendiente:** verlos en el tablero y su Excel.

## Cómo probar

- Todo junto: `bash tests/referencia/correr.sh` (crea la base `ca_prueba` en el MariaDB
  local, un `config/config.php` de prueba si no hay, levanta `php -S localhost:8794` y
  corre las pruebas con la base limpia antes de cada una).
- Base local: MariaDB en `127.0.0.1` con una base de prueba creada desde
  `sql/esquema-inicial.sql` (nunca la del servidor).
- Servidor local de PHP sólo en `localhost` (`php -S localhost:8794`) con un
  `config/config.php` de prueba que no se sube.
- Pantallas con Playwright (Chromium ya viene instalado); la app se simula con
  `window.Capacitor.Plugins.LectorTarjeta` (ver `tests/referencia/pantalla/`).
- Las pruebas del lector (`AnalizadorTarjetaTest.java`) corren en cada compilación de la
  app en GitHub.
- Probar antes de publicar y decirle al usuario qué se probó y qué no (p. ej. la cámara
  real sólo se puede probar en el teléfono).
