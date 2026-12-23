# Cuidado 4 · Turnos por cuenta: día 05:30–17:30, noche 17:30–05:30, y el reinicio de las 05:30

**Turnos por cuenta:** lo que registra un guardia va a **su** turno (el de su cuenta), a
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
Administración ve los turnos en curso por reloj.

**Reinicio diario a las 05:30** (`REINICIO`,
`reinicioAntes`/`reinicioDespues`): quien no registró su salida deja de contar como dentro (En
planta, aviso de 16 h, cuadre y gráfica del tablero, «Ya tenía entrada» de la caseta).
