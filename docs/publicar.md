# Publicar

`.github/workflows/deploy-control-accesos.yml` corre en cada push a `claude/control-accesos`:

1. **Qué plantas** (`herramientas/que-publicar.mjs`): la que cambió en ese push y la que en el sitio no está como aquí. Cada publicación deja
   `<carpeta>/publicado.json` con su huella: así una planta cuya publicación falló sale sola en el siguiente push, aunque sea de otra. Lo que ya está
   igual no se toca. Un cambio sólo en pruebas o documentos no publica nada. La caseta de La Laguna también lee ese archivo cada 10 minutos para
   recargarse sola con la versión nueva: no cambiar su forma (`huella`, «en camino»).
2. **El candado**: el título de cada commit que cambia una planta la nombra («CDU: …», «TODAS: …»). Si no, esa planta queda DETENIDA, en rojo.
   Si era a propósito: `[publicar: cdu]` en el mensaje del siguiente commit.
3. **La revisión** (`herramientas/revisar.mjs`): choques sin resolver, PHP, JavaScript y JSON que no se entienden, la identidad de la planta y que la
   conexión sea igual en todas. Con algo mal, no sube.
4. **Sube** por SCP a su carpeta de `public_html` y **comprueba** que el sitio ya tenga esa versión. Hostinger no le contesta a algunas de las máquinas
   de GitHub (~1 de cada 11) y a ésas esperar no les sirve: hasta tres intentos, cada uno en OTRA máquina (`publicar-planta.yml` → `subir-planta.yml`).
   `config/config.php` vive sólo en el servidor; SCP nunca borra: lo que una planta deja de usar se quita a mano. (Sólo en el servidor también:
   `controlaccesos-cdu/demo/.htaccess`, que manda a la demostración de ATC a quien guardó la liga de antes.)

En el mensaje del commit:

- `[publicar: tmz]`, `[publicar: atc cdu]`, `[publicar: todas]`: SÓLO ésas. Las demás que tengan algo sin publicar quedan **APARTADAS**: no salen con
  ningún push —tampoco con un arreglo suyo ni de otra planta— hasta que un mensaje las nombre. Así un cambio delicado sale primero en una y nada se
  adelanta. (Por eso, a media salida, un arreglo urgente de una apartada lleva también lo delicado: se decide entonces.)
- `[ensayo]`: nada llega al sitio; se sube a `~/avba-ensayo/<carpeta>` para compararlo con `diff -rq` contra la carpeta viva.

Si una planta no se pudo publicar: el siguiente push la publica (si no quedó apartada). Desde una sesión en la nube no se puede volver a lanzar el flujo (403); el usuario sí,
en GitHub → Actions → «Re-run failed jobs». `workflow_dispatch` sólo aparece para flujos que están en `main`.

**Regresar algo:** `git revert <commit>` (el título nombra la planta) y push. Regresar lo que une a las plantas tiene su propio paso antes:
[`conexion/LEEME.md`](../conexion/LEEME.md).

**Después de publicar, dónde se ven los errores:** en el servidor, `~/.logs/error_log_gestion_avba_com_mx` (los de PHP de todas las plantas y del Sistema de
Gestión) y `~/.logs/mysql_connection_limit.log` (las conexiones que rechazó el hosting: acepta 20 nuevas por segundo entre todos). No en `public_html`.

**Horario:** nada delicado en el cambio de turno de las casetas, hora de México: ATC y CDU, de 05:00 a 06:30 y de 17:00 a 18:30; TMZ y LAL, de 06:15 a 07:30 y de 18:15 a 19:30
(ahí se entra desde las 06:30 y las 18:30 y el corte es a las 07:00 y a las 19:00).

**Los respaldos:** el hosting guarda una copia por semana de los archivos y de las bases (los miércoles a las 07:15, hora de México; de los últimos 49 días), en hPanel → Archivos → Copias de seguridad. Una planta recién instalada no está en
ninguna hasta el miércoles siguiente. La Laguna guarda además su base cada día, con su tarea programada: [cómo y cómo regresarla](../plantas/lal/docs/cuidados/71-respaldo-diario.md). Las demás plantas todavía no.

La app se publica aparte: [app-android.md](app-android.md).
