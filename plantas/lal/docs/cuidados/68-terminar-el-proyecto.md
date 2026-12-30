# 68 · Al terminar el proyecto: se eliminan los documentos y quedan los registros

**De dónde sale:** el aviso de privacidad ([66](66-aviso-de-privacidad.md)) lo promete con las palabras del usuario (29/12/2026): «una vez validada la información y capturados los títulos y vigencias, esta queda en un archivo muerto y
congelado hasta el término del proyecto donde se procede a su eliminación y solo se guardan los registros». No había con qué hacerlo; se construyó ese mismo día, cuando pidió «realiza un análisis de todo lo de la laguna y ajusta todo para
que funcione perfecto».

## Cómo quedó (`api/FinProyecto.php`, `Documental::fin`, `finVer` y `registro`)

- **De una empresa:** Control documental → Empresas → su ficha → «Terminó su proyecto: eliminar sus documentos». **Sólo Administración AVBA**, escribiendo ELIMINAR y su contraseña. Antes dice cuántos documentos son, cuánta gente deja de
  entrar y qué subcontratadas se quedan sin quien las contrató.
- **De una persona** (la cancelación que pide la ley: los derechos ARCO): primero se da de baja; en «Dadas de baja», «Eliminar sus datos». Los documentos de su empresa (el SUA, la carta) no se tocan: su nombre sigue ahí.
- **No se puede deshacer.** Queda anotado quién, cuándo y cuánto (`doc_eliminados`).

| Se elimina | Se queda |
|---|---|
| Las hojas de todos sus documentos y sus miniaturas, también las de los que se reemplazaron (la carpeta completa de la empresa) | De quién era cada documento, su título, su fecha, hasta cuándo valía, quién lo validó y cuándo (`doc_documentos`, estado **E**) |
| Lo que se leyó de ellas, con lo de salud (`doc_analisis`), los nombres del SUA y de la carta (`doc_lista…`), las notas del médico | El nombre, el puesto y el número de cada persona: un QR nunca pasa a otra |
| La CURP y el NSS (también en los renglones que se copiaron del SUA), las notas de la empresa, los motivos, el contacto, el teléfono y los correos, también en la bitácora de envíos («Documento rechazado · Antidoping de…») | Sus entradas y salidas; quién aceptó el aviso de privacidad; sus tomas de presión, sólo los números, sin nombre |

- La empresa queda desactivada y su gente, de baja. **Si regresa**, se reactiva y sube todo otra vez: un documento E es sólo historial, no cuenta como aprobado (`Documental::req`).
- **El orden importa:** primero la base, en una sola transacción; después los archivos. Si un archivo no se pudo borrar, ya nadie lo puede abrir y el mensaje lo dice (`quedan`).
- En el área de pruebas no se ofrece: ahí está «Empezar de nuevo».
- **Los respaldos** (el semanal del hosting y el diario de la base, [71](71-respaldo-diario.md)) guardan copias de días anteriores: lo eliminado desaparece también de ahí cuando esos respaldos se van reemplazando.

## El registro en Excel

«⬇ Excel» en Empresas (todas) y en cada ficha: lo bajan Administración, la planta y la revisión (`DOC_REGISTRO` → `descargar.php?tipo=doc_registro`; el archivo se borra solo al día siguiente). Dos hojas: **Personal** (quién puede entrar hoy y qué
le falta a quien no) y **Documentos validados** (de quién, fecha, vigencia, quién lo validó; también los eliminados). Nunca lleva CURP, NSS ni nada de salud.

## Al cambiar algo

Una tabla o una columna nueva que guarde algo de un documento o de una persona se agrega también a `FinProyecto::eliminar`; si no, el aviso de privacidad deja de ser verdad.

Pruebas: `api/fin_proyecto` y `pantalla/fin_proyecto`.
