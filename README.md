# AVBA · Control de Accesos

Plataforma independiente de AVBA para el control de accesos de planta, en
**https://gestion.avba.com.mx/controlaccesos/**. Separada del Sistema de Gestión como
Extintores: rama propia (`claude/control-accesos`), carpeta propia en el hosting, base
de datos propia y cuentas propias.

- **Instrucciones del proyecto:** [`CLAUDE.md`](CLAUDE.md)
- **Plan por fases (de la maqueta a lo real):** [`docs/PLAN.md`](docs/PLAN.md)
- **Maqueta:** `demo/` · **App Android:** `mobile/caseta/` · **Base:** `sql/esquema-inicial.sql`

**Plantas:** el mismo sistema se publica una vez por planta, cada una en su carpeta con su propia base de datos y sus
cuentas: `controlaccesos/` es **ATC** (lee la credencial con la app) y `controlaccesos-cdu/` es **CDU** (lee el **QR**
de la credencial con la cámara del equipo). La carpeta dice cuál es (`api/Planta.php`, `js/planta.js`); las reglas
propias de cada planta van en `api/plantas/<planta>.json`. Una planta nueva se instala con `instalar.php`.

## Publicar

- Sitio: `.github/workflows/deploy-control-accesos.yml` publica en cada push a esta rama, en la carpeta de cada
  planta (`controlaccesos` y `controlaccesos-cdu`). `config/config.php` vive sólo en el servidor (plantilla:
  `config/config.example.php`; el de una planta nueva lo escribe `instalar.php`).
- App: `.github/workflows/app-caseta.yml` compila cuando cambia `mobile/caseta/` y la
  publica en `gestion.avba.com.mx/controlaccesos/descargas/avba-control-accesos.apk`.
- Pruebas locales: `bash tests/referencia/correr.sh`.
