# `api/plantas/lal.json`

Las reglas de esta planta.

Reglas propias de **LAL** (La Laguna, Gómez Palacio, Durango; cuidado 50), copiadas de TMZ el 28/12/2026; cada una se explica en su nota. Lo suyo: `nombre` «LAL»,
`nombreCompleto` «La Laguna», `lugar` «Gómez Palacio, Durango» (`Planta::nombrePublico`: lo que ven las empresas), `plantaDelPersonal` «LA LAGUNA», el carnet
**«LAL-0001»** (`tarjeta.qr.carnet` y `qr.patron`), los IDs del sistema desde el **20001** (`ids.desde`) y las credenciales temporales **«VLAL-0100»**
(`tarjeta.temporal.prefijos`).

**`documental`** es aquí lo principal (cuidados 51 y 61): los documentos deciden quién entra; por eso `sharepoint` va en `false` y `perfiles` no trae al auxiliar (nadie carga un Excel de personal). **`basePorEmpresa`** y **`avbaDeLaBase`** quedan para el personal de AVBA
y el de la planta, que no suben documentos (cuidados 54, 60 y 61).

Como en TMZ: la misma tableta para la entrada y la salida (`tarjeta.entradaSalidaAuto`, `entradaSalidaSeg`: cuidado 52), el resultado sin botones ni fotografías
(`resultadoSimple`, `fotoPersona`, `foto`: cuidado 59), el guardia sencillo (`guardiaSencillo`: 55), Administración también registra (`registraAdministracion`: 56), la
caseta autoriza a la gente de «Personal por empresa» (`guardiaAutoriza`: 57), la casilla «También es la caseta» (`cuentaCaseta`: 58), quien no está en la base no entra
(`ingreso.soloBase`) y entrar con la INE, apagado (`documentoOficial`: 53).

**`actividadPorPuesto`** (29/12/2026, cuidado 64): a quién se le pide el CV por su puesto (segurista, supervisor de seguridad, paramédico, médico, enfermería; no a un guardia).
