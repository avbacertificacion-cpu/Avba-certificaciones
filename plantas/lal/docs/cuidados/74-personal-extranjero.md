# 74 · El personal extranjero

**Pedido del usuario (30/12/2026):** «Recuerda que puede haber personal extranjero. Ese personal, por lo tanto, no va a aparecer en el SUA ni va a aparecer registrado ante el IMSS o el ISSSTE. Lo que necesitamos es una póliza de seguro vigente
para esa persona en específico, y el documento de identidad pues no va a ser la INE, puede ser un pasaporte, una visa, entre otros. Por eso debe haber una casilla de marcar a alguien como personal extranjero para que no aplique lo mismo que los
demás.» **Sólo en LAL** (y su área de pruebas).

## Qué cambia con la casilla «Es personal extranjero» (`api/Extranjeros.php`)

| | Los demás | El personal extranjero |
|---|---|---|
| **INE** | sí | no: en su lugar, **«Pasaporte o visa»** (también su tarjeta de residente, su licencia o la identificación de su país) |
| **SUA** | debe venir su nombre; si falta o vence, no entra | no se le busca ahí ni lo detiene: ni el de su empresa ni el de la que la contrató |
| **Póliza de seguro** | no | sí: a su nombre, con desde cuándo y hasta cuándo |
| **Carta responsiva** | debe venir su nombre | igual, escrito como en su pasaporte |
| **REPSE, certificado médico, antidoping, DC-3, CV** | sí | igual |
| **NSS** | se pide | no se le pide; la CURP, sólo si tiene |

Dos tablas, porque el hosting no deja agregar columnas: `doc_extranjeros` (quién, desde cuándo, quién lo marcó) y `doc_tipos_quien` (a quién se le pide cada documento de la lista: `''` a todos, `N` a los extranjeros no, `X` sólo a ellos; se cambia
en «Documentos que se piden» → «Editar» → «¿A quién se le pide?»). Si nadie lo ha dicho, la INE y el SUA se reconocen por su nombre.

## Las reglas

1. **La casilla sola no abre la puerta.** Cambia qué se le pide, y sus dos documentos **los aprueba siempre una persona de AVBA**, aunque la lectura esté en «aprueba lo que está bien»: van en lugar de la INE y del SUA.
2. **La marca la pone y la quita la empresa**, AVBA o la planta. La empresa no puede marcar a quien ya tiene su INE aprobada (sólo la tienen los mexicanos). Si con el cambio alguien que hoy entra dejaría de entrar, se pregunta antes
   (`CAMBIA_LO_QUE_SE_PIDE`).
3. **Quien revisa ve lo que hace dudar de la marca:** quién la puso y cuándo, si antes ya se había dicho que no viene en el SUA (`no_estaba`: la casilla pudo ser para brincárselo), si su CURP dice que nació en México y si el pasaporte es mexicano.
4. **La póliza lleva dos fechas.** Una que empieza la semana que entra no asegura a nadie hoy: no se recibe ni se aprueba, salvo que siga sin huecos a la que ya tiene aprobada (así se renueva antes de que venza). La que
   cuenta es **la última aprobada**, igual que en la caseta, no la que vence más tarde (`cubierta`).
5. **«✔ Sí cumple» de estos dos pide su fecha** (sin ella nunca vencerían) y **en bloque no se marcan, ni con una fecha escrita**: la que se pone para todo no es la que dice su póliza.
6. **Si Administración los quita de la lista, un extranjero no entra** («falta que AVBA lo pida»): sin eso no se sabe con qué está asegurado. Al quitarlos se avisa a cuántos deja afuera (`DEJA_FUERA`). «Agregar lo del personal extranjero» los regresa.
7. **Al quitarle la marca** se le vuelve a pedir su INE y venir en el SUA. Si mientras la tuvo se aprobó un SUA, en ése nadie la buscó: queda por buscar desde ese día (`dejo`). Un toque por error no la deja afuera.
8. **Una empresa con puros extranjeros no necesita SUA** (`no_hace_falta`): se dice por qué ya no sale. En cuanto registra a alguien que no lo es, se vuelve a pedir, también a la gente de las que subcontrató.
   Si se queda sin nadie, cuenta quién fue el último (`paraPedir`): al dar de baja a su único extranjero, la gente de la que subcontrató se quedaba afuera por un SUA que ya nadie puede hacer.
9. **Un extranjero que sí está en el IMSS no se marca:** se le busca en el SUA como a todos, y AVBA o la planta ponen «✔ Sí cumple» en el lugar de la INE después de ver su pasaporte.

**Lo que no se revisa:** si tiene permiso para trabajar en México. Si hace falta, se agrega a la lista como otro documento «Sólo al personal extranjero».

## La lectura

- Sólo a estos dos documentos se les pregunta algo más: a la póliza, **quiénes están asegurados** y desde cuándo; a la identificación, de qué país es la persona. **La pregunta de los demás no cambió ni una letra**: con otro texto, cada hoja ya leída se
  volvería a pagar (cuidado [69](69-cuanto-cuesta-leer.md)).
- **De una póliza de grupo sólo se guarda a la persona que se buscó** y cuántos asegurados son: ni el nombre de los demás ni nada de su salud, aunque el lector lo ponga en
  sus observaciones (`sinAjenos`). Por eso el mismo archivo se lee una vez por cada persona (la clave de lo ya leído lleva de quién se busca).
- El modelo económico primero; si dice que algo está **mal** (no viene entre los asegurados, es de otra persona), lo confirma el preciso antes de decírselo a la empresa (cuidado [73](73-gastar-menos-en-leer.md)). Si
  la póliza no se lee completa o los nombres vienen en otro alfabeto, es duda, no «no viene».
- **Los nombres de otros países** vienen juntos o separados («Al-Fayed», «ALFAYED») y con otras letras («Müller», «MUELLER»; «Ødegård», «OEDEGAARD»): `ListaPersonal::comparar` con `$extranjero`. Juntar dos palabras sólo sirve para decir que es
  **igual**: con el principio de una pegada, «Jan van der Berg» entraba con la carta de «Piet van der Berg». A los demás se les compara como siempre (60,000 parejas inventadas, antes y después: iguales).
- Hay pasaportes con **un solo nombre** («SUPARMAN»): con la casilla se permite y se pregunta (`UN_NOMBRE`).
- **Cuidado con la «Ã» sola:** casi siempre es una Ñ mal convertida («MUÃ OZ»). Al comparar a los de aquí es un hueco; si se vuelve «A», dejan de aparecer en el SUA (lo encontró la revisión antes de publicar). Sólo es «A» al comparar a un extranjero («JOÃO»).
- `letrasLatinas` (`helpers.php`): antes «SØREN ŁUKASZ» se guardaba como «S REN  UKASZ», también en su QR.

## Al probar y al cambiar

- `api/extranjeros` (las reglas, la caseta, subcontratadas y lo que se lee), `pantalla/extranjeros` (la casilla, la tarjeta, la póliza con sus dos fechas, la revisión; `CA_CAPTURAS=<carpeta>` guarda las pantallas) y `php/lectura_casos` (nombres, pólizas y fechas).
- **Una consulta nueva de `doc_personas` que decida algo** lleva `Extranjeros::COLUMNA` y `UNE`; `aplica()` exige decir si es extranjero, para que se note si falta.
- Al eliminar a una persona o terminar un proyecto se borra también su renglón de `doc_extranjeros` ([68](68-terminar-el-proyecto.md)).
- El aviso de privacidad dice que de ellos se guardan su identificación y su póliza ([66](66-aviso-de-privacidad.md), versión `26-12-30`).

**Lo propuso esta plataforma, no el cliente:** que la póliza sea de accidentes o de gastos médicos, que valga en México y que un seguro de viaje se revise con cuidado. Está en la ayuda del documento y se cambia en la lista. **Falta verlo con pólizas y
pasaportes de verdad**: los de las pruebas son inventados.
