# 65 · Las empresas subcontratadas

**Pedido del usuario (29/12/2026):** «Recordemos que las empresas pueden subcontratar empresas… debo subir el REPSE y la documentación del SUA de [la principal], y también la subcontratación debe cumplir con toda esa
documentación para que no haya la discrepancia. La empresa subcontratada tendrá sus empleados y aparecerán en su SUA, y la empresa principal también tendrá a su personal y deben aparecer en su SUA, y así con todos los
documentos que tengan esas coincidencias.»

## Cómo quedó

Cada empresa es una empresa completa: sus documentos, su personal y su cuenta. Sólo se anota **quién la contrató** (`doc_empresas.padre_id`; vacío = la planta, directo). De ahí sale todo (`api/Subcontratos.php`):

| | A su gente se le exige | Dónde se le busca |
|---|---|---|
| La principal | sus documentos y los de la principal | en el SUA y la carta de la principal |
| La subcontratada | sus documentos, los de la subcontratada **y los de la principal** | en el SUA y la carta de la subcontratada |

- **Lo que le falte a la principal detiene a la gente de la subcontratada** («FALTA: REPSE (DE CONSTRUCTORA…)»), en el portal, en la ficha y en la caseta. Al revés no: a la gente de la principal no le afecta la subcontratada.
- **La discrepancia se dice con nombre:** si alguien no viene en el SUA de su empresa pero sí en el de otra de la misma cadena, sale «no viene en éste, pero sí en el de «…»: regístrala con la empresa que la tiene asegurada».
- **Un documento de la otra empresa no sirve** (por el nombre o por el RFC): «Es de «…»: aquí va el de «…». Cada empresa sube el suyo.»
- **Nadie va con las dos:** al registrar a alguien que ya está activo en otra de la cadena, pregunta si es otra persona que se llama igual.
- Si se desactiva a la principal, la gente de las que subcontrató tampoco entra.

## Quién la registra

- **AVBA o el administrador de la planta** (`documental.html`): en «Empresas», «¿La subcontrató otra empresa?»; en la ficha de la principal, «+ Empresa subcontratada»; o en «Invitaciones».
- **La principal, en su portal** (`proveedor.html`, «Empresas que subcontrataste»): nombre y correo. A la otra le llega su propio usuario; a la principal **no se le enseña la contraseña** ni los papeles o los nombres de esa
  gente, sólo el avance. Con su propio correo (si ella va a subir lo de las dos) pregunta antes. Hasta 10 al día. Si la empresa ya está en la planta, la liga AVBA: así nadie se queda con una empresa ajena.

## No olvidar

- **Una empresa tiene una sola que la contrató.** Si trabaja para dos principales en la planta, hoy se elige una. Hasta 4 empresas en una cadena (`NIVELES`), 30 subcontratadas por cada una (`MAX`) y sin círculos (`problema`).
- **Lo de la principal viaja a la caseta copiado en cada persona de la subcontratada** (`personal_requisitos`). Al cambiar un documento o los datos de una empresa, `Documental::alDia` rehace también a las de abajo. Quien escriba en `doc_documentos`
  por fuera de la plataforma tiene que llamarlo.
- Las fechas de vencimiento también viajan: el día que se vence el SUA de la principal, la caseta detiene a las dos aunque esté sin internet. Al personal extranjero de la subcontratada no lo detiene (`menos_ext`; cuidado [74](74-personal-extranjero.md)).
- Guardar los datos de una empresa **sin mandar** `padre_id` no la desliga; mandar 0 sí.
- La gente de la subcontratada no se busca en el SUA de la principal para dejarla entrar: sólo para decir dónde está la discrepancia.

Pruebas: `api/subcontratos` y `pantalla/subcontratos`.

**Si no le llegó su acceso** (30/12/2026): mientras no haya entrado nunca, la empresa que la registró se lo manda otra vez desde su portal, con el correo corregido (`DOC_SUB_REENVIAR`). Después de que entró, ya no: es su cuenta.
