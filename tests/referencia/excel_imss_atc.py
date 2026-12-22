# El Excel del registro de inducciones de ATC, con PERSONAS INVENTADAS y el MISMO acomodo de sus títulos: en el renglón 1 los títulos y el
# grupo «ALTA DE SEGURO (IMSS)» (de la N a la Q, combinada); en el 2, los de cada columna del grupo («FECHA INIC», «VIGENCIA (MESES)»,
# «FECHA VENC.», «STATUS»), mezclados con una persona. La fecha límite del IMSS es la columna P.
# Uso: python3 excel_imss_atc.py salida.xlsx '[["00287","NOMBRE","EMPRESA","PUESTO","2027-01-20"], …]' [una]
#   la fecha: «AAAA-MM-DD» (fecha de Excel), otro texto (tal cual) o "" (vacía, como la deja su fórmula: un espacio). «una»: los títulos en un
#   solo renglón (ID, NOMBRE, EMPRESA, PUESTO, FECHA LIMITE IMSS)
#   GUARDADO=2026-12-20T15:00:00Z (variable de entorno): cuándo dice el archivo que se guardó en Excel
import sys, os, json, re, datetime, zipfile, openpyxl
sal, filas, una = sys.argv[1], json.loads(sys.argv[2]), len(sys.argv) > 3
wb = openpyxl.Workbook(); ws = wb.active
def celda(c, v):
    if re.match(r'^\d{4}-\d\d-\d\d$', v or ''):
        c.value = datetime.datetime.strptime(v, '%Y-%m-%d'); c.number_format = 'mm-dd-yy'
    else: c.value = v or ' '
if una:
    ws.append(['ID', 'NOMBRE', 'EMPRESA', 'PUESTO', 'FECHA LIMITE IMSS'])
    for f in filas:
        ws.append(f[:4]); celda(ws.cell(ws.max_row, 5), f[4])
else:
    ws.title = 'INDUCCION CONTRATAS'
    for i, t in enumerate(['ID HGP -2026', 'Nombre', 'EMPRESA', 'OCUPACION/PUESTO', 'FECHA INIC.', 'FECHA VENC.', 'TIPO DE INDUCCIÓN', 'ESTATUS', 'RESULTADO', 'VoBo MEDICO']): ws.cell(1, i + 1, t)
    ws['N1'] = 'ALTA DE SEGURO (IMSS)'; ws['R1'] = 'CARTA SINDICAL '
    for r in ('J1:M1', 'N1:Q1', 'R1:U1'): ws.merge_cells(r)
    for c, t in zip('JKLMNOPQRSTU', ['FECHA INICIO2', ' VIGENCIA\n(MESES)3', 'FECHA VENC3', 'STATUS5', 'FECHA INIC3', ' VIGENCIA\n(MESES)2', 'FECHA VENC.5', 'STATUS3', 'FECHA INIC2', 'VIGENCIA\n(MESES)', 'FECHA VENC2', 'STATUS2']): ws[c + '2'] = t
    ws['B2'] = 'PERSONA INVENTADA SIN ID'; ws['G2'] = 'Induccion de seguridad'
    for k, f in enumerate(filas):
        r = k + 3
        for i in range(4): ws.cell(r, i + 1, f[i] or None)
        celda(ws.cell(r, 5), '2026-12-01'); celda(ws.cell(r, 6), '2027-06-01'); ws.cell(r, 7, 'Induccion de seguridad'); ws.cell(r, 8, 'APROBADO'); ws.cell(r, 9, 98)
        ws.cell(r, 15, 1); celda(ws.cell(r, 16), f[4]); ws.cell(r, 17, 'VIGENTE')
    wb.create_sheet('CONCENTRADO')['A1'] = 'Compañía'
wb.save(sal)
if os.environ.get('GUARDADO'):
    with zipfile.ZipFile(sal) as z: partes = [(i, z.read(i.filename)) for i in z.infolist()]
    with zipfile.ZipFile(sal, 'w', zipfile.ZIP_DEFLATED) as z:
        for i, d in partes:
            if i.filename == 'docProps/core.xml': d = re.sub(rb'(<dcterms:modified[^>]*>)[^<]*', lambda m: m.group(1) + os.environ['GUARDADO'].encode(), d)
            z.writestr(i.filename, d)
