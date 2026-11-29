"""Arma un Excel con la forma de la «base de altas» para las pruebas de la carga de colaboradores (datos INVENTADOS).

Lee por la entrada estándar {"ruta": "...xlsx", "hojas": [{"nombre": "PLANTA NORTE ", "oculta": false, "desde": 1,
"filas": [[celdas desde la columna B], ...]}]} y guarda el libro. Las celdas van desde la columna B, como en el Excel
real; los números de empleado van como texto (conservan sus ceros) y el NSS como número.
"""
import json
import sys

import openpyxl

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
wb.save(d["ruta"])
