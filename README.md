# AVBA · Control de Accesos

Plataforma de AVBA para el control de accesos de planta. **Un proyecto por planta**, cada uno con su dirección, su base de datos, sus cuentas y sus
reglas:

| Planta | Proyecto | Dirección |
|---|---|---|
| ATC | [`plantas/atc`](plantas/atc) | https://gestion.avba.com.mx/controlaccesos/ |
| CDU | [`plantas/cdu`](plantas/cdu) | https://gestion.avba.com.mx/controlaccesos-cdu/ |
| TMZ (Quantum Tamazunchale) | [`plantas/tmz`](plantas/tmz) | https://gestion.avba.com.mx/controlaccesos-tmz/ |
| LAL (La Laguna) | [`plantas/lal`](plantas/lal) | https://gestion.avba.com.mx/controlaccesos-lal/ |

- **Instrucciones:** [`CLAUDE.md`](CLAUDE.md) (las de cada planta, en su carpeta).
- **Lo que une a las plantas** (las cuentas de quien ve varias): [`conexion/`](conexion/LEEME.md).
- **Publicar:** cada push a `claude/control-accesos` publica la planta que cambió ([`docs/publicar.md`](docs/publicar.md)).
- **Pruebas:** `bash herramientas/probar.sh cdu` (o `atc`, `tmz`, `conexion`, `todas`).
- **Una planta nueva:** [`docs/planta-nueva.md`](docs/planta-nueva.md).
- **App Android:** `mobile/caseta/` ([`docs/app-android.md`](docs/app-android.md)).
