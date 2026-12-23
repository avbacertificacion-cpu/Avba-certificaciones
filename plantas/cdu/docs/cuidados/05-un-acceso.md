# Cuidado 5 · Un solo acceso, varios equipos a la vez; todos ven la lista de todos

**Un solo acceso, varios teléfonos a la vez:** todo se registra en `ACCESO`
(`ControlAccesos::ACCESO`, se muestra «Acceso»). No hay puntos que asignar ni teléfono
ligado: cualquier cuenta de guardia registra desde cualquier teléfono, varias al mismo
tiempo, y cada registro guarda qué cuenta lo capturó: todos ven la lista de todas las cuentas, con quién registró cada
renglón y el filtro «Registró» (cada guardia borra sólo lo suyo). Los
registros de antes conservan su «PUNTO DE CONTROL n»; la tabla `accesos_puntos` de una
base vieja queda sin uso. Con un solo punto, la pantalla esconde el selector de punto.
