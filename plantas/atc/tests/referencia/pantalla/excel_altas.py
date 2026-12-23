"""Arma un Excel con la forma de la «base de altas» para las pruebas de la carga de colaboradores (datos INVENTADOS).

Lee por la entrada estándar {"ruta": "...xlsx", "hojas": [{"nombre": "PLANTA NORTE ", "oculta": false, "desde": 1,
"formato": [desde, hasta], "filas": [[celdas desde la columna B], ...]}], "estricto": false} y guarda el libro. Las celdas van desde la columna B, como en el Excel
real; los números de empleado van como texto (conservan sus ceros) y el NSS como número.
"""
import json
import sys

import openpyxl
import openpyxl.styles

d = json.load(sys.stdin)
wb = openpyxl.Workbook()
wb.remove(wb.active)
for h in d["hojas"]:
    ws = wb.create_sheet(h["nombre"])
    if h.get("oculta"):
        ws.sheet_state = "hidden"
    for i, fila in enumerate(h["filas"], h.get("desde", 1)):
        for j, v in enumerate(fila):
            if v is not None:
                ws.cell(row=i, column=j + 2, value=v)
    if h.get("formato"):  # renglones sin datos pero con bordes, de B a J (el Excel real trae cientos)
        borde = openpyxl.styles.Border(left=openpyxl.styles.Side(style="thin"), bottom=openpyxl.styles.Side(style="thin"))
        for i in range(h["formato"][0], h["formato"][1] + 1):
            for c in range(2, 11):
                ws.cell(row=i, column=c).border = borde
wb.save(d["ruta"])

if d.get("estricto"):
    # Como «Hoja de cálculo Open XML estricta» de Excel: los mismos archivos con otras direcciones de espacio de nombres
    import shutil
    import zipfile

    cambios = {
        b"http://schemas.openxmlformats.org/spreadsheetml/2006/main": b"http://purl.oclc.org/ooxml/spreadsheetml/main",
        b"http://schemas.openxmlformats.org/officeDocument/2006/relationships": b"http://purl.oclc.org/ooxml/officeDocument/relationships",
    }
    tmp = d["ruta"] + ".tmp"
    with zipfile.ZipFile(d["ruta"]) as z, zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as o:
        for i in z.infolist():
            datos = z.read(i.filename)
            if i.filename.startswith("xl/") and i.filename.endswith(".xml"):
                for viejo, nuevo in cambios.items():
                    datos = datos.replace(viejo, nuevo)
            o.writestr(i, datos)
    shutil.move(tmp, d["ruta"])
