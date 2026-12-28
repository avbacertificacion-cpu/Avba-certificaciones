# Cuidado 10 · Aviso a las 16 h dentro de la planta

**Aviso de las 16 h en planta** (`ControlAccesos::HORAS_LIMITE` 16, `HORAS_AVISO` 2,
`alerta16`): quien cumple 16 h dentro en menos de 2 h sale con `alerta` «aviso» y quien ya
las cumplió con «limite» (con `limite`, la hora en que las cumple). Franja `#banda-16` en
`accesos.html` para la caseta y Administración (acción `ACCESOS_ALERTAS_16H`, permitida a la
caseta: sólo ID, nombre y horas; se revisa cada minuto); En planta los pone primero y
marcados; el tablero, su Excel y su PDF también.
