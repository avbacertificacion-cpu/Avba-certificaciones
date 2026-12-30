# 70 · El correo de lo que está por vencer

**De dónde sale:** el aviso de privacidad promete avisar «si está por vencer» y no se avisaba. Un SUA vale 45 días y es de toda la empresa: al vencer, su gente (y la de las que subcontrató) amanece afuera. En el arranque casi todos vencen
juntos. (Revisión del 30/12/2026.)

## Cómo quedó (`api/Vencimientos.php`)

- **Un correo al día por empresa**, a los correos de su ficha, con todo lo suyo que está por vencer o acaba de vencer. Cada documento se avisa a lo más cuatro veces: al entrar en «por vencer» (los «días antes» de su tipo: 15), a 5 días,
  a 1 día y ya vencido (`doc_avisos_vence`). El correo dice si es de la empresa: «si vence, nadie de tu personal entra» (si es el SUA y tiene personal extranjero, «a tu personal extranjero eso no lo detiene»: cuidado [74](74-personal-extranjero.md)).
- **No se avisa** lo que ya tiene uno nuevo en revisión o aprobado, lo que ya no se pide, lo de quien se dio de baja, ni lo que venció hace más de 3 días.
- **Cuándo:** con la primera petición después de las 8:00 (la tableta pide algo cada minuto; no depende de una tarea programada). Se manda después de contestar, de cuatro en cuatro por petición, y lo de hoy queda anotado en `ca_ajustes.vence_avisos`.
  Cada aviso se anota antes de mandarlo y se borra si no salió: un proceso cortado a la mitad nunca lo repite. Si el correo falla tres veces seguidas espera media hora; a la empresa que no le llegó se le avisa al otro día.
- **En el área de pruebas no sale ninguno.** En las pruebas de esta computadora sólo con `AVISOS_VENCE`.
- Sin correo en la ficha: AVBA y la planta lo ven en Empresas → «Por vencer o vencidos». La empresa, en el encabezado de su portal.
- En Cuentas → «Últimos envíos» salen como «Aviso de vencimientos».

Prueba: `api/vencimientos`.
