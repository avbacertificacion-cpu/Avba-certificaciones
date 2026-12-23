# ATC) la fecha límite del IMSS

Las piezas de la fecha límite del IMSS (columna P del Excel) en cada archivo.

`Requisitos::limiteImss`, `columnaLimite`, `fechaLimite`, `conLimite`, `imssVencido`, `textoLimite`, `limiteVencidoDe` (`q.vi`; `estado` la pone como `['vi', critico | bien, …]`; `criticos` no la cuenta), `Personal::importar` (`limite`, `columnas_limite`, `mapa.limite`, `solo_limite`), `guardar` (`limite_imss`), `ficha`, `listar` (`limites_imss`: `limitesImss`) y el Excel de la base («Fecha límite IMSS»), `ControlAccesos::INC_IMSS` («Intentó entrar con el IMSS vencido») y `imss_vencido` de `registrar`; en las páginas, `imssVencidoDe`, `mostrarImssVencido`, `htmlImssVencido`, `anotarIntentoImss` y `textoLimite` de `accesos.html`, `htmlLimite` de `js/carga-base.js` (`#imp-limite`, `#imp-col-limite`, `#imp-solo-limite`) y, en `personal.html`, la tarjeta `#c-limite` y el campo `#p-limite`. Cuidado 54.
