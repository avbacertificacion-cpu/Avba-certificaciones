# 71 · El respaldo diario de la base

**Por qué:** el hosting guarda **una copia por semana** (los miércoles a las 07:15, de los últimos 49 días; hPanel → Archivos → Copias de seguridad). Si la base se daña en martes, se pierden seis días de documentos aprobados, y sin ellos la
caseta no deja pasar a nadie.

- `api/respaldo.sh` saca la base completa y la deja en `~/avba-privado/respaldos-controlaccesos-lal/AAAA-MM-DD.sql.gz`: fuera del sitio, sólo la lee la cuenta del hosting. Guarda los últimos **14 días**; `respaldos.log` dice cuándo y cuánto pesó.
- Lo corre la **tarea programada** del hosting (hPanel → Avanzado → Cron Jobs) todos los días a las 02:40, hora de México (`40 8 * * *`, el servidor va en UTC).
- **Los archivos** (las hojas, en `uploads/accesos`) sólo están en la copia semanal del hosting. Si se pierden, lo aprobado sigue valiendo: la caseta no los necesita.
- Lo que se elimina al terminar un proyecto ([68](68-terminar-el-proyecto.md)) sale de estas copias a los 14 días.

**Para regresar la base a un día** (borra lo que se hizo después: avisar antes a AVBA y a la planta), por SSH o por la terminal del hosting:

```bash
cd ~/avba-privado/respaldos-controlaccesos-lal && ls                    # elegir el día
bash ~/domains/gestion.avba.com.mx/public_html/controlaccesos-lal/api/respaldo.sh   # primero, una copia de cómo está ahora
zcat 2027-01-15.sql.gz | mysql -h HOST -u USUARIO -p BASE              # los datos, en config/config.php
```

Después, abrir la ficha de cada empresa pone al día lo que ve la caseta. **`config/config.php` no está en ningún respaldo del repositorio** (lleva la contraseña): su copia es la semanal del hosting; con otra contraseña de base, la clave del lector guardada
en `ca_ajustes` deja de servir y hay que volver a escribirla en «Lectura automática».

Probado en esta computadora (30/12/2026): hacer la copia, restaurarla en otra base y comparar renglones.
