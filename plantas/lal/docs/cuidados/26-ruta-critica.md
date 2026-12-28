# Cuidado 26 · Sin IMSS o SUA no entra

**La ruta crítica: sin el IMSS o el SUA no entra** (pedido del usuario: «La validación de la plataforma debe tomar como ruta crítica el
IMSS y el SUA que vienen en las bases… Si no los tienen, ya debe marcar en rojo porque es la ruta crítica»; `api/Requisitos.php`,
`accesos.html`).

**Sólo en CDU** (regla `tarjeta.ingreso.rutaCritica` de `api/plantas/cdu.json`): en ATC no se leen y nada cambia.

**De
dónde sale:** de la misma base de ingreso del cliente (cuidado 21): la columna «N° IMSS» y las del SUA («SUA OCTUBRE 2026»…: una por mes;
cuenta la más reciente que trae algo esa persona).

**Del IMSS nunca se guarda el número** (es el NSS): sólo si lo tiene.

**Las respuestas
del usuario:** sin IMSS o sin SUA, **rojo y NO entra** (como un veto: al leer su credencial en una ENTRADA la caseta se pone en rojo,
«ACCESO NEGADO · RUTA CRÍTICA: NO PUEDE ENTRAR · SIN IMSS / SIN SUA», no registra su entrada y el intento queda en las incidencias
—«Intentó entrar sin IMSS o SUA (ruta crítica)», `RUTA_CRITICA`, una vez cada 2 min por persona, que no lo pone en amarillo después:
`ControlAccesos::INC_RUTA`, fuera de la lista de los teléfonos—; su **salida sí se registra**); la **PRE ALTA** (en el IMSS o en el
SUA) cuenta como que tiene los dos y **entra en verde**; una **póliza de seguro privada** en lugar del IMSS (ACE, «PÓLIZA DE SEGURO»,
«PÓLIZA DE GASTOS MÉDICOS», con «VENCE 01-02-27» en la columna del SUA) **vale mientras no venza** (sin fecha, entra con aviso; 15 días
antes avisa en amarillo que vence; vencida, rojo).

**ACE es la póliza del EXTRANJERO** (respuesta del usuario: «cuando les aparece que es
ACE, es porque es extranjero. Entonces, si tienen esa leyenda, debería de estar correcto. Ellos no cuentan con IMSS ni con SUA»): la leyenda
en la columna del SUA («ACE VENCE 01-02-27») es su póliza con su vencimiento, aunque la columna del IMSS venga vacía (`polizaEnSua`, la MISMA
regla en el servidor y en la caseta). Antes no se leía: con la base 3_24, 25 extranjeros de GE VERNOVA salían en amarillo («Póliza de seguro
sin fecha de vencimiento: revisa que esté vigente») aunque su ACE vence el 01/02/2027 o el 28/02/2027, y uno con el IMSS vacío salía en rojo
(«SIN IMSS»); con la regla, los 26 entran en verde mientras su póliza esté vigente (no podrán entrar: de 115 a 114; «por revisar»: de 27 a
1) y nadie pasó a rojo. Como lo guardado de cada persona ya trae ese texto y su fecha, no hace falta volver a cargar la base (las tabletas,
al volver a abrir la app). «FALTA ALTA» en el SUA es que no lo tiene; «OK», «ALTA 02-12-26» o una fecha, que sí.

**La celda del IMSS vacía con el SUA al corriente, dado de alta o con su fecha** (base 3_37; pedido del usuario: «ajusta el sistema para que acepte eso»): el SUA sólo existe con el IMSS, así que lo tiene y lo que falta es su número en la base: entra, con el aviso «IMSS: la base no trae su número (su SUA sí viene)» (3 personas de la 3_37); «NO», «SIN…» o «CANCELADO» en la celda del IMSS siguen siendo que no lo tiene, y sin nada en las dos, no entra. Un texto que no se entiende (también «NA») entra con aviso.
Lo que dice que no lo tiene gana a la palabra «seguro» («SIN SEGURO», «SIN PÓLIZA»: no entra) y una fecha junto a un texto no es el NSS
(«EN TRÁMITE 05/12/2026»: no entra; «PREALTA 05/12/2026»: entra) —lo encontró la revisión; las bases reales no lo traían—. «CANCELADO» en cualquier parte del IMSS es que no lo tiene y, con una póliza, el SUA «CANCELADO» o «CANCELADA» es «PÓLIZA DE SEGURO CANCELADA»: rojo, no entra (preventivo: ninguna base real lo trae).
**Dónde se ve:** con los botones, en la tableta sola (la pantalla completa en rojo), en «Última credencial leída» y en «Buscar persona» (la
caja de requisitos en rojo, «⛔ NO PUEDE ENTRAR»), también sin internet (viene con la copia de la base; con internet, la del servidor:
cuidado 25). Si un teléfono sin señal y con la base de antes lo deja entrar, el servidor lo registra (ya entró) y responde `ruta_critica`:
la tableta lo avisa. La revisión de «Cargar Excel» dice antes de guardar cuántas personas NO podrán entrar y por qué (`#imp-ruta`). El
tablero cuenta los intentos («Incidencias por tipo»).

**Se aplica al cargar la base**: lo de cada persona se lee del Excel, así que después
de publicar la regla hay que volver a cargar la base (o que llegue sola la copia de Drive).

**Puesta en marcha** (revisión): una tableta con
la página de antes abierta (la tableta sola, un equipo fijo) no conoce la regla y deja entrar en verde a quien no tiene IMSS o SUA (el
servidor lo registra y responde `ruta_critica`, que esa página no enseña): antes de volver a cargar la base, cerrar y abrir la app en cada
tableta de CDU. Medido con las bases reales (sólo en local):
con la 3_15, 182 de 592 personas no podrían entrar (GE 84, EMERSON 68, PARO 30: sin IMSS 172, sin SUA 179, 1 póliza vencida), 32 en pre
alta y 7 con póliza; ningún número del IMSS en lo que se guarda. Quien no tiene requisitos (agregado a mano, fuera de la base de ingreso)
no se revisa.

**El personal de AVBA, sí entra** (cuidado 28): en verde, aunque le falte el IMSS o el SUA. Pruebas: `php/ruta_critica.php`, `api_ruta_critica_test.mjs`, `ruta_critica_pantalla_test.js`.

**Pendiente** (decidir con
el usuario): si un mes nuevo del SUA debe exigirse a todos desde el día 1 (hoy cuenta el más reciente de cada persona) y si «NA» en el IMSS
es «no aplica».
