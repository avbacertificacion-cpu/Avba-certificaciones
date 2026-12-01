package mx.com.avba.caseta;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

import java.util.ArrayList;
import java.util.List;

/** Casos de tarjetas: qué renglón es el nombre y cuál número es el código. */
public class AnalizadorTarjetaTest {

    private static List<AnalizadorTarjeta.Linea> tarjeta(Object... x) {
        List<AnalizadorTarjeta.Linea> l = new ArrayList<>();
        int y = 10;
        for (int i = 0; i < x.length; i += 2) {
            int alto = (Integer) x[i + 1];
            l.add(new AnalizadorTarjeta.Linea((String) x[i], y, 20, alto));
            y += alto + 12;
        }
        return l;
    }

    private static void ver(List<AnalizadorTarjeta.Linea> l, AnalizadorTarjeta.Reglas r, String codigo, String nombre) {
        AnalizadorTarjeta.Lectura le = AnalizadorTarjeta.analizar(l, r);
        assertEquals("código", codigo, le.codigo);
        assertEquals("nombre", nombre, le.nombre);
    }

    @Test public void gafeteConEtiqueta() {
        ver(tarjeta("QUANTUM ENERGY", 60, "JUAN PÉREZ LÓPEZ", 44, "TÉCNICO DE MANTENIMIENTO", 26, "No. Empleado: 004512", 26, "Vigencia: 31/12/2027", 22),
            new AnalizadorTarjeta.Reglas(), "004512", "Juan Pérez López");
    }

    @Test public void numeroSoloYTelefono() {
        ver(tarjeta("Quantum", 50, "Energy", 30, "MARÍA DE LA LUZ HERNÁNDEZ", 40, "12345678", 38, "TEL. EMERGENCIA 5512345678", 20),
            new AnalizadorTarjeta.Reglas(), "12345678", "María de la Luz Hernández");
    }

    @Test public void erroresDeLectura() {
        ver(tarjeta("QUANTUM ENERGY", 60, "ROBERTO SÁNCHEZ RUIZ", 40, "ID 1O25S", 30), new AnalizadorTarjeta.Reglas(), "10255", "Roberto Sánchez Ruiz");
    }

    @Test public void etiquetaNombreArriba() {
        ver(tarjeta("QUANTUM ENERGY MÉXICO", 50, "NOMBRE", 20, "CARLOS RUIZ ORTEGA", 30, "PUESTO", 20, "SUPERVISOR DE SEGURIDAD", 30, "FICHA", 20, "88231", 34),
            new AnalizadorTarjeta.Reglas(), "88231", "Carlos Ruiz Ortega");
    }

    @Test public void curpNssYFechasNoSonCodigo() {
        ver(tarjeta("QUANTUM", 60, "LUIS FLORES DÍAZ", 40, "CURP PEGJ800101HDFRRN09", 20, "No. 7788", 30), new AnalizadorTarjeta.Reglas(), "7788", "Luis Flores Díaz");
        ver(tarjeta("Quantum Energy", 50, "Ernesto Ramírez Vela", 40, "NSS 12345678901", 20, "CP 76000", 20, "Gafete 31415", 30),
            new AnalizadorTarjeta.Reglas(), "31415", "Ernesto Ramírez Vela");
        ver(tarjeta("QUANTUM ENERGY", 60, "PATRICIA GÓMEZ", 40, "VIGENCIA 2027", 20, "Expedición 12/05/2025", 20, "Empleado 56789", 30),
            new AnalizadorTarjeta.Reglas(), "56789", "Patricia Gómez");
    }

    @Test public void puestoNoEsNombre() {
        ver(tarjeta("QUANTUM ENERGY", 60, "INGENIERO DE PROYECTOS", 44, "No. 2210", 30), new AnalizadorTarjeta.Reglas(), "2210", null);
    }

    @Test public void reglasAjustables() {
        AnalizadorTarjeta.Reglas r6 = new AnalizadorTarjeta.Reglas();
        r6.longitud = 6;
        ver(tarjeta("QUANTUM ENERGY", 60, "SERGIO VEGA CRUZ", 40, "1234", 30, "Empleado 004512", 30, "Tel 4421234567", 20), r6, "004512", "Sergio Vega Cruz");
        AnalizadorTarjeta.Reglas rp = new AnalizadorTarjeta.Reglas();
        rp.ponerPatron("QE-?(\\d{5})");
        ver(tarjeta("QUANTUM ENERGY", 60, "RAÚL PEÑA SOTO", 40, "QE-20481", 30, "4421234567", 20), rp, "20481", "Raúl Peña Soto");
    }

    @Test public void nombreEnDosRenglones() {
        ver(tarjeta("QUANTUM ENERGY", 60, "JUAN CARLOS", 40, "PÉREZ LÓPEZ", 40, "No. 4471", 28), new AnalizadorTarjeta.Reglas(), "4471", "Juan Carlos Pérez López");
        ver(tarjeta("QUANTUM ENERGY", 60, "JUAN PÉREZ LÓPEZ", 40, "SUPERVISOR", 40, "Ficha 9921", 26), new AnalizadorTarjeta.Reglas(), "9921", "Juan Pérez López");
        ver(tarjeta("QUANTUM", 60, "MARÍA FERNANDA", 42, "RÍOS", 42, "Empleado 55120", 26), new AnalizadorTarjeta.Reglas(), "55120", "María Fernanda Ríos");
        ver(tarjeta("QUANTUM ENERGY", 60, "ANA LÓPEZ CRUZ", 40, "PLANTA SAN JUAN", 20, "No. 8080", 26), new AnalizadorTarjeta.Reglas(), "8080", "Ana López Cruz");
    }

    @Test public void letrerosDeIdentificacionNoSonNombre() {
        ver(tarjeta("SERGIO IBARRA MONTES", 36, "NACIONALIDAD", 22, "MEXICANA", 30, "No. 27716004", 28), new AnalizadorTarjeta.Reglas(), "27716004", "Sergio Ibarra Montes");
        ver(tarjeta("MEXICANA NACIONALIDAD", 40, "Juan Pérez", 34, "ID 4471", 28), new AnalizadorTarjeta.Reglas(), "4471", "Juan Pérez");
        ver(tarjeta("FECHA DE NACIMIENTO", 30, "DOMICILIO", 20, "LAURA SOTO RIOS", 30, "Folio 99120", 26), new AnalizadorTarjeta.Reglas(), "99120", "Laura Soto Rios");
    }

    @Test public void estabilizadorPideVariasLecturasIguales() {
        AnalizadorTarjeta.Estabilizador e = new AnalizadorTarjeta.Estabilizador(3, 6);
        assertNull(e.agregar(new AnalizadorTarjeta.Lectura("12345", "Juan Pérez", 50)));
        assertNull(e.agregar(new AnalizadorTarjeta.Lectura(null, null, 0)));
        assertNull(e.agregar(new AnalizadorTarjeta.Lectura("12845", "Juan Pérez", 50)));
        assertNull(e.agregar(new AnalizadorTarjeta.Lectura("12345", null, 50)));
        AnalizadorTarjeta.Lectura ok = e.agregar(new AnalizadorTarjeta.Lectura("12345", "Juan Perez", 50));
        assertNotNull(ok);
        assertEquals("12345", ok.codigo);
    }

    /** La cámara a ratos da imágenes borrosas o con reflejo (sin ID): 3 lecturas iguales entre 10 bastan (antes, entre 6). */
    @Test public void toleraImagenesBorrosasEntreLasBuenas() {
        AnalizadorTarjeta.Estabilizador e = new AnalizadorTarjeta.Estabilizador(3, 10);
        AnalizadorTarjeta.Lectura nada = new AnalizadorTarjeta.Lectura(null, null, 0), buena = new AnalizadorTarjeta.Lectura("01287", null, 60);
        AnalizadorTarjeta.Lectura[] serie = { buena, nada, nada, nada, buena, nada, nada, nada, buena };
        AnalizadorTarjeta.Lectura ok = null;
        for (AnalizadorTarjeta.Lectura l : serie) ok = e.agregar(l);
        assertNotNull("3 buenas entre 9 imágenes", ok);
        assertEquals("01287", ok.codigo);
        AnalizadorTarjeta.Estabilizador seis = new AnalizadorTarjeta.Estabilizador(3, 6);
        ok = null;
        for (AnalizadorTarjeta.Lectura l : serie) ok = seis.agregar(l);
        assertNull("con 6 no alcanzaba", ok);
    }

    @Test public void nombreLeidoSinElCodigoTambienCuenta() {
        AnalizadorTarjeta.Estabilizador e = new AnalizadorTarjeta.Estabilizador(2, 6);
        e.agregar(new AnalizadorTarjeta.Lectura(null, "Juan Pérez López", 0));
        e.agregar(new AnalizadorTarjeta.Lectura("4471", null, 50));
        AnalizadorTarjeta.Lectura ok = e.agregar(new AnalizadorTarjeta.Lectura("4471", null, 50));
        assertNotNull(ok);
        assertNull(ok.nombre);
        assertEquals("Juan Pérez López", e.nombreProbable("4471"));
    }

    /* ── Credencial de acceso (vertical). Datos ficticios con el mismo formato:
          ID en recuadro, «NOMBRE:» con el nombre en dos renglones, EMPRESA, CARGO,
          NSS de 11 dígitos, TIPO DE SANGRE, ALERGIAS y «CREDENCIAL DE ACCESO». ── */
    private static AnalizadorTarjeta.Linea ln(String t, int arriba, int izq, int alto, int ancho) {
        return new AnalizadorTarjeta.Linea(t, arriba, izq, alto, ancho);
    }
    private static final String NOMBRE_CRED = "Ramiro Esteban Villarreal Duarte";

    /** El reconocimiento lee cada etiqueta con su dato en un solo renglón. */
    @Test public void credencialEtiquetaYDatoJuntos() {
        List<AnalizadorTarjeta.Linea> l = new ArrayList<>();
        l.add(ln("SHOT ON REDMI NOTE 12", 690, 600, 12, 150));
        l.add(ln("ID: 00287", 825, 560, 70, 370));
        l.add(ln("NOMBRE: RAMIRO ESTEBAN", 970, 190, 42, 860));
        l.add(ln("VILLARREAL DUARTE", 1025, 510, 42, 580));
        l.add(ln("EMPRESA: MONTAJES DEL NORTE", 1105, 190, 42, 1000));
        l.add(ln("CARGO: AYUDANTE", 1210, 190, 42, 540));
        l.add(ln("NSS: 12345678901", 1325, 190, 40, 480));
        l.add(ln("TIPO DE SANGRE: O+", 1440, 190, 42, 580));
        l.add(ln("ALERGIAS: NO", 1550, 190, 42, 420));
        l.add(ln("CREDENCIAL DE ACCESO", 1770, 370, 48, 820));
        ver(l, new AnalizadorTarjeta.Reglas(), "00287", NOMBRE_CRED);
    }

    /** Etiquetas y datos en renglones separados (a la misma altura); el dato a veces queda «arriba» de su etiqueta. */
    @Test public void credencialEtiquetasAparte() {
        List<AnalizadorTarjeta.Linea> l = new ArrayList<>();
        l.add(ln("ID:", 828, 560, 64, 110));
        l.add(ln("00287", 825, 700, 70, 230));
        l.add(ln("NOMBRE:", 972, 190, 40, 270));
        l.add(ln("RAMIRO ESTEBAN", 968, 510, 42, 520));
        l.add(ln("VILLARREAL DUARTE", 1025, 510, 42, 580));
        l.add(ln("EMPRESA:", 1107, 190, 40, 280));
        l.add(ln("MONTAJES DEL NORTE", 1104, 515, 42, 640));
        l.add(ln("CARGO:", 1212, 190, 40, 210));
        l.add(ln("AYUDANTE", 1210, 440, 42, 290));
        l.add(ln("NSS:", 1327, 190, 40, 140));
        l.add(ln("12345678901", 1324, 345, 40, 320));
        l.add(ln("TIPO DE SANGRE:", 1442, 190, 40, 480));
        l.add(ln("O+", 1440, 700, 42, 70));
        l.add(ln("ALERGIAS:", 1552, 190, 40, 290));
        l.add(ln("NO", 1550, 525, 42, 75));
        l.add(ln("CREDENCIAL DE ACCESO", 1770, 370, 48, 820));
        ver(l, new AnalizadorTarjeta.Reglas(), "00287", NOMBRE_CRED);
    }

    /** Errores típicos: «ID:0O287» pegado y con letra O, «N0MBRE» con cero, «0+» en el tipo de sangre. */
    @Test public void credencialConErroresDeLectura() {
        List<AnalizadorTarjeta.Linea> l = new ArrayList<>();
        l.add(ln("ID:0O287", 825, 560, 70, 360));
        l.add(ln("N0MBRE: RAMIRO ESTEBAN", 970, 190, 42, 860));
        l.add(ln("VILLARREAL DUARTE", 1025, 510, 42, 580));
        l.add(ln("EMPRESA: MONTAJES DEL NORTE", 1105, 190, 42, 1000));
        l.add(ln("CARGO: AYUDANTE", 1210, 190, 42, 540));
        l.add(ln("NSS: 12345678901", 1325, 190, 40, 480));
        l.add(ln("TIPO DE SANGRE: 0+", 1440, 190, 42, 580));
        l.add(ln("CREDENCIAL DE ACCESO", 1770, 370, 48, 820));
        ver(l, new AnalizadorTarjeta.Reglas(), "00287", NOMBRE_CRED);
    }

    /** En esa imagen no salió la etiqueta «NOMBRE»: los dos renglones del nombre se juntan igual. */
    @Test public void credencialSinLeerLaEtiqueta() {
        List<AnalizadorTarjeta.Linea> l = new ArrayList<>();
        l.add(ln("ID: 00287", 825, 560, 70, 370));
        l.add(ln("RAMIRO ESTEBAN", 970, 510, 42, 520));
        l.add(ln("VILLARREAL DUARTE", 1025, 510, 42, 580));
        l.add(ln("EMPRESA:", 1107, 190, 40, 280));
        l.add(ln("MONTAJES DEL NORTE", 1104, 515, 42, 640));
        l.add(ln("NSS:", 1327, 190, 40, 140));
        l.add(ln("12345678901", 1324, 345, 40, 320));
        l.add(ln("CREDENCIAL DE ACCESO", 1770, 370, 48, 820));
        ver(l, new AnalizadorTarjeta.Reglas(), "00287", NOMBRE_CRED);
    }

    /** Si en esa imagen no se leyó el ID, el NSS (aunque quede separado de su etiqueta) no se toma como código. */
    @Test public void nssNoEsCodigo() {
        List<AnalizadorTarjeta.Linea> l = new ArrayList<>();
        l.add(ln("NOMBRE:", 972, 190, 40, 270));
        l.add(ln("RAMIRO ESTEBAN", 968, 510, 42, 520));
        l.add(ln("NSS:", 1327, 190, 40, 140));
        l.add(ln("12345678901", 1324, 345, 40, 320));
        AnalizadorTarjeta.Lectura le = AnalizadorTarjeta.analizar(l, new AnalizadorTarjeta.Reglas());
        assertNull("el NSS no es el código", le.codigo);
        assertEquals("Ramiro Esteban", le.nombre);
    }

    /** Nombre de un solo renglón con etiqueta: no se le pega la empresa de abajo. */
    @Test public void credencialNombreDeUnRenglon() {
        List<AnalizadorTarjeta.Linea> l = new ArrayList<>();
        l.add(ln("ID: 00412", 825, 560, 70, 370));
        l.add(ln("NOMBRE: ANA SOFIA RUIZ PAEZ", 970, 190, 42, 960));
        l.add(ln("EMPRESA:", 1052, 190, 40, 280));
        l.add(ln("MONTAJES DEL NORTE", 1050, 515, 42, 640));
        l.add(ln("CARGO: AYUDANTE", 1150, 190, 42, 540));
        ver(l, new AnalizadorTarjeta.Reglas(), "00412", "Ana Sofia Ruiz Paez");
    }

    @Test public void etiquetas() {
        assertEquals("RAMIRO ESTEBAN", AnalizadorTarjeta.despuesDeNombre("NOMBRE: RAMIRO ESTEBAN"));
        assertEquals("", AnalizadorTarjeta.despuesDeNombre("Nombre(s):"));
        assertEquals("RAMIRO", AnalizadorTarjeta.despuesDeNombre("N0MBRE RAMIRO"));
        assertNull(AnalizadorTarjeta.despuesDeNombre("RAMIRO ESTEBAN"));
        assertTrue(AnalizadorTarjeta.esEtiqueta("TIPO DE SANGRE:"));
        assertTrue(AnalizadorTarjeta.esEtiqueta("EMPRESA:"));
        assertTrue(AnalizadorTarjeta.esEtiqueta("1D:"));
        assertFalse(AnalizadorTarjeta.esEtiqueta("CREDENCIAL DE ACCESO"));
        assertFalse(AnalizadorTarjeta.esEtiqueta("NO"));
        assertFalse(AnalizadorTarjeta.esEtiqueta("VILLARREAL DUARTE"));
    }

    /** «VILLARREAL DUART3» / «C0RONA»: un número dentro de una palabra del nombre se lee como letra. */
    @Test public void numeroDentroDelNombre() {
        List<AnalizadorTarjeta.Linea> l = new ArrayList<>();
        l.add(ln("ID: 00287", 825, 560, 70, 370));
        l.add(ln("NOMBRE: RAMIRO E5TEBAN", 970, 190, 42, 860));
        l.add(ln("VILLARREAL DUART3", 1025, 510, 42, 580));
        l.add(ln("EMPRESA: MONTAJES DEL NORTE", 1105, 190, 42, 1000));
        // «3» no es una letra que se confunda: ese renglón no se junta y queda el primero corregido
        ver(l, new AnalizadorTarjeta.Reglas(), "00287", "Ramiro Esteban");
        l.set(2, ln("VILLARREAL DU4RTE C0RONA", 1025, 510, 42, 640));
        ver(l, new AnalizadorTarjeta.Reglas(), "00287", "Ramiro Esteban");          // «4» dentro: no se junta
        l.set(2, ln("V1LLARREAL C0RONA", 1025, 510, 42, 580));
        ver(l, new AnalizadorTarjeta.Reglas(), "00287", "Ramiro Esteban Villarreal Corona");
    }

    /** Un número de 11 dígitos suelto (el NSS sin su etiqueta) no se toma como código. */
    @Test public void onceDigitosSueltosNoSonCodigo() {
        List<AnalizadorTarjeta.Linea> l = new ArrayList<>();
        l.add(ln("NOMBRE: RAMIRO ESTEBAN", 970, 190, 42, 860));
        l.add(ln("12345678901", 1324, 345, 40, 320));
        assertNull(AnalizadorTarjeta.analizar(l, new AnalizadorTarjeta.Reglas()).codigo);
        AnalizadorTarjeta.Reglas r11 = new AnalizadorTarjeta.Reglas();
        r11.longitud = 11;                                                             // si el código sí fuera de 11
        assertEquals("12345678901", AnalizadorTarjeta.analizar(l, r11).codigo);
    }

    /* ── Credenciales con rayas blancas de la impresora (cabezal con inyectores tapados): rayas verticales que
          cruzan el recuadro del ID y parten las etiquetas («N OMBRE:», «N SS:», «E VIPRESA:»). Datos ficticios. ── */
    private static List<AnalizadorTarjeta.Linea> conRayas(AnalizadorTarjeta.Linea... id) {
        List<AnalizadorTarjeta.Linea> l = new ArrayList<>();
        for (AnalizadorTarjeta.Linea x : id) l.add(x);
        l.add(ln("N OMBRE: RAMIRO ESTEBAN", 970, 190, 42, 860));
        l.add(ln("VILLARREAL DUARTE", 1025, 510, 42, 580));
        l.add(ln("E VIPRESA: MONTAJES DEL NORTE", 1105, 190, 42, 1000));
        l.add(ln("CAR(GO: AYUDANTE GENERAL", 1210, 190, 42, 700));
        l.add(ln("N SS: 12345678901", 1325, 190, 40, 480));
        l.add(ln("T IPO DE SANGRE: O+", 1440, 190, 42, 580));
        l.add(ln("CREDENCIAL DE ACCESO", 1770, 370, 48, 820));
        return l;
    }
    private static AnalizadorTarjeta.Reglas credencial(String... base) {
        AnalizadorTarjeta.Reglas r = new AnalizadorTarjeta.Reglas();
        r.digitosId = 5;
        r.minDigitos = 5;
        r.ponerIds(base);
        return r;
    }

    /** La raya dentro del recuadro: se lee como «|», «I», espacio o un dígito repetido; el ID sale completo. */
    @Test public void idConRayasDeLaImpresora() {
        String[] lecturas = { "ID: 00287", "ID: 0 0287", "ID: 0|0287", "ID: 0I0287", "ID: 0028 7", "ID: 002|87",
                              "ID: 00287 |", "ID:| 00287", "1D: 0 0287", "ID: 010287" };
        for (String t : lecturas) {
            AnalizadorTarjeta.Lectura le = AnalizadorTarjeta.analizar(conRayas(ln(t, 825, 560, 70, 370)), credencial());
            assertEquals("ID leído como «" + t + "»", "00287", le.codigo);
            assertEquals("nombre con «N OMBRE:» partida", NOMBRE_CRED, le.nombre);
        }
        // El número en pedazos, en renglones separados de la misma fila
        ver(conRayas(ln("ID: 0", 825, 560, 70, 150), ln("0287", 826, 760, 68, 200)), credencial(), "00287", NOMBRE_CRED);
        ver(conRayas(ln("ID:", 828, 560, 64, 110), ln("002", 825, 700, 70, 120), ln("87", 825, 850, 70, 80)), credencial(), "00287", NOMBRE_CRED);
        // Sin la etiqueta «ID»: el número solo, partido
        ver(conRayas(ln("0 0287", 825, 700, 70, 230)), credencial(), "00287", NOMBRE_CRED);
    }

    /** La raya también cruza el último dígito: cortado, se parece a una letra («4» → «A», «0» → «C»). Si se pierde, no se adivina. */
    @Test public void ultimoDigitoCortadoPorLaRaya() {
        for (String t : new String[] { "ID: 0|028A", "ID: 0 028 A", "ID: 0028A", "ID: 0I028A" })
            assertEquals("ID leído como «" + t + "»", "00284", AnalizadorTarjeta.analizar(conRayas(ln(t, 825, 560, 70, 370)), credencial()).codigo);
        assertEquals("00280", AnalizadorTarjeta.analizar(conRayas(ln("ID: 0 028C", 825, 560, 70, 370)), credencial()).codigo);
        assertEquals("00287", AnalizadorTarjeta.analizar(conRayas(ln("ID: 0028T", 825, 560, 70, 370)), credencial()).codigo);
        // «4» que quedó como «L»: falta un dígito; aunque 28 esté en la base, no se toma
        assertNull(AnalizadorTarjeta.analizar(conRayas(ln("ID: 0|028L", 825, 560, 70, 370)), credencial("28", "284")).codigo);
    }

    /** La raya sólo agrega una línea blanca: nunca repite un «0». Un «0» de más no se adivina. */
    @Test public void unCeroDeMasNoSeAdivina() {
        assertNull(AnalizadorTarjeta.analizar(conRayas(ln("ID: 000287", 825, 560, 70, 370)), credencial()).codigo);
    }

    /** Como en la credencial real: una raya pegada al «1» (2.º número) y otra pegada a la derecha del último. Leídas
     *  como «1», «l» o «|» de más, sin la base del personal (la persona puede no estar). ID inventado. */
    @Test public void rayasPegadasAlUnoYAlUltimo() {
        for (String t : new String[] { "ID: 01287", "ID: 011287", "ID: 0112871", "ID: 0l12871", "ID: 0|12871",
                                       "ID: 0I1287I", "ID: 01287|", "ID: 0|1287|" }) {
            AnalizadorTarjeta.Lectura le = AnalizadorTarjeta.analizar(conRayas(ln(t, 825, 560, 70, 370)), credencial());
            assertEquals("ID leído como «" + t + "»", "01287", le.codigo);
        }
        // Sólo con la raya del final leída como «1»: sin la forma de cada carácter es una duda (01287 o 02871, con un
        // «1» de verdad al final): sin base no se adivina; decide la base si sólo una de las dos está en ella
        for (String t : new String[] { "ID: 012871", "ID: 0 12871" }) {
            List<AnalizadorTarjeta.Linea> l = conRayas(ln(t, 825, 560, 70, 370));
            assertNull("sin base, «" + t + "»", AnalizadorTarjeta.analizar(l, credencial()).codigo);
            assertEquals("con la base, «" + t + "»", "01287", AnalizadorTarjeta.analizar(l, credencial("287", "1287")).codigo);
            assertNull("las dos en la base, «" + t + "»", AnalizadorTarjeta.analizar(l, credencial("1287", "2871")).codigo);
        }
        // Lo que se leyó en el recuadro queda para decírselo al guardia
        assertEquals("0112871", AnalizadorTarjeta.analizar(conRayas(ln("ID: 0112871", 825, 560, 70, 370)), credencial()).enRecuadro);
        // La etiqueta «ID» mal leída («IO:») con el número partido por la raya
        assertEquals("01287", AnalizadorTarjeta.analizar(conRayas(ln("IO: 0 1287", 825, 560, 70, 370)), credencial()).codigo);
        // Un «1» real al principio no se quita por estar en la orilla: 10213 con un «1» de más en medio sigue en duda
        assertNull(AnalizadorTarjeta.analizar(conRayas(ln("ID: 101213", 825, 560, 70, 370)), credencial()).codigo);
    }

    /** Si la raya se lee como un «1» y no se sabe cuál es, decide la base del personal; sin base no se adivina. */
    @Test public void rayaDudosaLaDecideLaBase() {
        List<AnalizadorTarjeta.Linea> l = conRayas(ln("ID: 101213", 825, 560, 70, 370));   // 10213 con un «1» de más
        assertNull("sin base: podría ser 01213, 10213 o 10123", AnalizadorTarjeta.analizar(l, credencial()).codigo);
        assertEquals("10213", AnalizadorTarjeta.analizar(l, credencial("287", "10213", "4471")).codigo);
        assertNull("ninguna en la base: tampoco se adivina", AnalizadorTarjeta.analizar(l, credencial("287")).codigo);
    }

    /** Si la raya borró un dígito, no se toma el pedazo: «0028» sería otra persona (la 28). */
    @Test public void pedazoDelIdNoEsOtraPersona() {
        assertNull(AnalizadorTarjeta.analizar(conRayas(ln("ID: 0028", 825, 560, 70, 300)), credencial("28", "287")).codigo);
        assertNull(AnalizadorTarjeta.analizar(conRayas(ln("ID: 0028", 825, 560, 70, 150), ln("|", 825, 760, 70, 10)), credencial("28")).codigo);
    }

    /**
     * La credencial temporal («ATC-003» o «ATC-0100», con el patrón que arma la página para INGRESO y SALIDA TEMPORAL): la
     * raya de la impresora leída «1» entre los números se quita por su forma; un «1» de verdad (casi tan ancho como los
     * demás) se queda, y sin las cajas también (decide la página). Números inventados.
     */
    @Test public void credencialTemporalConRaya() {
        AnalizadorTarjeta.Reglas r = new AnalizadorTarjeta.Reglas();
        r.ponerPatron("(?i)(?:A[\\W|]?T[\\W|]?C)\\W{0,3}([0-9|!Il\\s]{3,9})");
        r.minDigitos = 3; r.maxDigitos = 5;
        assertEquals("003", AnalizadorTarjeta.analizar(tmp("ATC-", "0103", " R  "), r).codigo);
        assertEquals("003", AnalizadorTarjeta.analizar(tmp("ATC-", "1003", "R   "), r).codigo);
        assertEquals("0103", AnalizadorTarjeta.analizar(tmp("ATC-", "0103", "    "), r).codigo);
        assertEquals("003", AnalizadorTarjeta.analizar(tmp("ATC-", "0|03", "    "), r).codigo);
        assertEquals("0100", AnalizadorTarjeta.analizar(tmp("ATC-", "0100", "    "), r).codigo);
        assertEquals("0100", AnalizadorTarjeta.analizar(tmp("A|TC-", "01100", "  R  "), r).codigo);
        List<AnalizadorTarjeta.Linea> sinCajas = new ArrayList<>();
        sinCajas.add(ln("ATC-0103", 600, 560, 70, 330));
        assertEquals("0103", AnalizadorTarjeta.analizar(sinCajas, r).codigo);
    }
    private static List<AnalizadorTarjeta.Linea> tmp(String letras, String numero, String rayas) {
        List<AnalizadorTarjeta.Simbolo> s = new ArrayList<>();
        int y = 600, h = 70, x = 560;
        for (char c : letras.toCharArray()) {
            int w = c == '-' ? 20 : c == '|' ? 4 : 40;
            s.add(new AnalizadorTarjeta.Simbolo(c, x, y, x + w, y + h)); x += w + 6;
        }
        for (int i = 0; i < numero.length(); i++) {
            char c = numero.charAt(i);
            int w = rayas.charAt(i) == 'R' ? 4 : "1|Il".indexOf(c) >= 0 ? 26 : 36;
            s.add(new AnalizadorTarjeta.Simbolo(c, x, y, x + w, y + h)); x += w + 6;
        }
        List<AnalizadorTarjeta.Linea> l = new ArrayList<>();
        l.add(new AnalizadorTarjeta.Linea("ID:", 480, 700, 80, 150));
        l.add(new AnalizadorTarjeta.Linea(letras + numero, y, 560, h, x - 560, s));
        l.add(ln("COMEDOR GENERAL", 1100, 600, 45, 400));
        return l;
    }

    /**
     * El renglón «ID: …» con la caja de cada carácter, como la da el teléfono: los marcados con «R» en «rayas» son
     * delgados (la raya); un «1» de verdad mide cerca de ¾ de los demás números.
     */
    private static AnalizadorTarjeta.Linea idConForma(String numero, String rayas) {
        List<AnalizadorTarjeta.Simbolo> s = new ArrayList<>();
        int y = 825, h = 70, x = 560;
        s.add(new AnalizadorTarjeta.Simbolo('I', x, y, x + 12, y + h)); x += 20;
        s.add(new AnalizadorTarjeta.Simbolo('D', x, y, x + 40, y + h)); x += 48;
        s.add(new AnalizadorTarjeta.Simbolo(':', x, y + 20, x + 8, y + h)); x += 30;
        for (int i = 0; i < numero.length(); i++) {
            char c = numero.charAt(i);
            int w = rayas.charAt(i) == 'R' ? 4 : "1|Il".indexOf(c) >= 0 ? 26 : 36;
            s.add(new AnalizadorTarjeta.Simbolo(c, x, rayas.charAt(i) == 'R' ? y - 30 : y, x + w, y + h + (rayas.charAt(i) == 'R' ? 30 : 0)));
            x += w + 6;
        }
        return new AnalizadorTarjeta.Linea("ID: " + numero, y, 560, h, x - 560, s);
    }

    /** Con la caja de cada carácter la raya se reconoce por su forma en cualquier ID, sin base y sin adivinar: la
     *  misma lectura sale distinta según cuál carácter es delgado. IDs inventados. */
    @Test public void rayaPorSuForma() {
        AnalizadorTarjeta.Reglas r = credencial();
        assertEquals("01287", AnalizadorTarjeta.analizar(conRayas(idConForma("0112871", ".R....R")), r).codigo);
        assertEquals("01287", AnalizadorTarjeta.analizar(conRayas(idConForma("012871", ".....R")), r).codigo);
        assertEquals("02871", AnalizadorTarjeta.analizar(conRayas(idConForma("012871", ".R....")), r).codigo);
        assertEquals("00291", AnalizadorTarjeta.analizar(conRayas(idConForma("001291", "..R...")), r).codigo);
        assertEquals("00129", AnalizadorTarjeta.analizar(conRayas(idConForma("001291", ".....R")), r).codigo);
        assertEquals("01111", AnalizadorTarjeta.analizar(conRayas(idConForma("011l11", "...R..")), r).codigo);
        assertEquals("00287", AnalizadorTarjeta.analizar(conRayas(idConForma("0|02|87|", ".R..R..R")), r).codigo);
        // Sin la forma, esa misma lectura es una duda: no se adivina
        assertNull(AnalizadorTarjeta.analizar(conRayas(ln("ID: 001291", 825, 560, 70, 370)), r).codigo);
        // Una raya en el lugar de un número que no se leyó: no es el ID (sería otra persona), aunque esté en la base
        assertNull(AnalizadorTarjeta.analizar(conRayas(idConForma("01287", ".R...")), credencial("1287")).codigo);
        // Las cajas que no coinciden con el texto no se usan
        AnalizadorTarjeta.Linea mal = new AnalizadorTarjeta.Linea("ID: 001291", 825, 560, 70, 370,
                idConForma("0012", "..R.").simbolos);
        assertNull(AnalizadorTarjeta.analizar(conRayas(mal), r).codigo);
    }

    /** La etiqueta «ID» con la raya pegada y números con la raya encima («Ø», «$»). */
    @Test public void etiquetaYNumerosConLaRayaEncima() {
        for (String t : new String[] { "I|D: 00287", "|ID: 00287", "IID: 00287", "ID|: 00287", "I D: 00287", "ID: 0Ø287" })
            assertEquals("«" + t + "»", "00287", AnalizadorTarjeta.analizar(conRayas(ln(t, 825, 560, 70, 370)), credencial()).codigo);
        assertEquals("01285", AnalizadorTarjeta.analizar(conRayas(ln("ID: 0128$", 825, 560, 70, 370)), credencial()).codigo);
    }

    /** Sin la forma, dos números posibles: decide la base sólo si uno solo está en ella y es el más probable. Si el
     *  más probable no está en la base, puede ser alguien que todavía no está: no se le confunde con otra persona. */
    @Test public void dudaSinLaFormaYLaBase() {
        List<AnalizadorTarjeta.Linea> l = conRayas(ln("ID: 0|2871", 825, 560, 70, 370));   // 02871, o 01287 con «1» al final
        assertNull("sin base", AnalizadorTarjeta.analizar(l, credencial()).codigo);
        assertEquals("02871", AnalizadorTarjeta.analizar(l, credencial("2871", "287")).codigo);
        assertNull("la más probable no está en la base", AnalizadorTarjeta.analizar(l, credencial("1287")).codigo);
        assertNull("las dos están en la base", AnalizadorTarjeta.analizar(l, credencial("1287", "2871")).codigo);
    }

    /** «N SS:» partida no es «N.» (número): el NSS nunca es el ID, con o sin la regla de 5 dígitos. */
    @Test public void nssConEtiquetaPartida() {
        assertNull(AnalizadorTarjeta.analizar(conRayas(), new AnalizadorTarjeta.Reglas()).codigo);
        assertNull(AnalizadorTarjeta.analizar(conRayas(), credencial()).codigo);
        List<AnalizadorTarjeta.Linea> l = conRayas(ln("ID: 02 87", 825, 560, 70, 370));
        assertEquals("0287", AnalizadorTarjeta.analizar(l, new AnalizadorTarjeta.Reglas()).codigo);
        List<AnalizadorTarjeta.Linea> aparte = new ArrayList<>();
        aparte.add(ln("N SS:", 1327, 190, 40, 140));
        aparte.add(ln("12345", 1324, 345, 40, 160));                                       // un pedazo del NSS
        aparte.add(ln("678901", 1324, 520, 40, 190));
        assertNull(AnalizadorTarjeta.analizar(aparte, credencial()).codigo);
    }

    @Test public void etiquetasPartidasPorRayas() {
        assertEquals("RAMIRO ESTEBAN", AnalizadorTarjeta.despuesDeNombre("N OMBRE: RAMIRO ESTEBAN"));
        assertEquals("RAMIRO", AnalizadorTarjeta.despuesDeNombre("NOM|BRE: RAMIRO"));
        assertEquals("RAMIRO", AnalizadorTarjeta.despuesDeNombre("NOVIBRE: RAMIRO"));
        assertNull(AnalizadorTarjeta.despuesDeNombre("NORBERTO RUIZ"));
        assertTrue(AnalizadorTarjeta.esEtiqueta("N SS:"));
        assertTrue(AnalizadorTarjeta.esEtiqueta("E VIPRESA:"));
        assertTrue(AnalizadorTarjeta.esEtiqueta("T IPO DE SANGRE:"));
        assertTrue(AnalizadorTarjeta.esEtiqueta("ALEF RGIAS:"));
        assertTrue(AnalizadorTarjeta.esEtiqueta("CAR(GO:"));
        assertFalse(AnalizadorTarjeta.esEtiqueta("VILLARREAL DUARTE"));
        assertFalse(AnalizadorTarjeta.esEtiqueta("MONTAJES DEL NORTE"));
        assertFalse(AnalizadorTarjeta.esEtiqueta("ANA SOFIA"));
        assertEquals("287", AnalizadorTarjeta.sinCeros("00287"));
        assertEquals("0", AnalizadorTarjeta.sinCeros("00000"));
        // Lo que sigue al número en el recuadro no se vuelve número («SOLO» no es «5010»)
        assertEquals("00287", AnalizadorTarjeta.codigoDelId(" 00287 SOLO", 5, new AnalizadorTarjeta.Reglas()));
        assertEquals("00287", AnalizadorTarjeta.codigoDelId(" O 0287", 5, new AnalizadorTarjeta.Reglas()));
        assertNull(AnalizadorTarjeta.codigoDelId(" SOLO", 5, new AnalizadorTarjeta.Reglas()));
    }

    /** Si unas imágenes leyeron sólo el primer renglón del nombre, cuentan a favor del nombre completo. */
    @Test public void nombreCompletoGanaALaLecturaParcial() {
        AnalizadorTarjeta.Estabilizador e = new AnalizadorTarjeta.Estabilizador(3, 6);
        e.agregar(new AnalizadorTarjeta.Lectura("00287", "Ramiro Esteban", 62));
        e.agregar(new AnalizadorTarjeta.Lectura("00287", "Ramiro Esteban", 62));
        AnalizadorTarjeta.Lectura ok = e.agregar(new AnalizadorTarjeta.Lectura("00287", NOMBRE_CRED, 62));
        assertNotNull(ok);
        assertEquals(NOMBRE_CRED, ok.nombre);
        // Dos nombres distintos con los mismos votos: gana el más completo
        AnalizadorTarjeta.Estabilizador e2 = new AnalizadorTarjeta.Estabilizador(2, 6);
        e2.agregar(new AnalizadorTarjeta.Lectura("4471", "Ana Ruiz", 50));
        assertEquals("Ana Ruiz Paez", e2.agregar(new AnalizadorTarjeta.Lectura("4471", "Ana Ruiz Paez", 50)).nombre);
    }

    /* ── El nombre desempata el ID ── La base del cliente tiene casi todos los números seguidos: si una raya deja
       dos números posibles, los dos están en la base y la base sola no decide. El nombre leído en la credencial sí:
       es el de uno solo de ellos. Personas e IDs inventados. */
    private static AnalizadorTarjeta.Reglas baseContinua(String... idsYNombres) {
        AnalizadorTarjeta.Reglas r = credencial();
        String[] ids = new String[2500];
        for (int k = 1; k <= 2500; k++) ids[k - 1] = String.format("%05d", k);
        r.ponerIds(ids);
        String[] i = new String[idsYNombres.length / 2], n = new String[idsYNombres.length / 2];
        for (int k = 0; k < i.length; k++) { i[k] = idsYNombres[2 * k]; n[k] = idsYNombres[2 * k + 1]; }
        r.ponerNombres(i, n);
        return r;
    }
    private static final String RAMIRO = "RAMIRO ESTEBAN VILLARREAL DUARTE";

    @Test public void elNombreDesempataElId() {
        // 01204 con la raya al final leída como «1», o 02041 (si el primer «1» fuera la raya): los dos en la base
        List<AnalizadorTarjeta.Linea> l = conRayas(ln("ID: 012041", 825, 560, 70, 370));
        AnalizadorTarjeta.Lectura sin = AnalizadorTarjeta.analizar(l, baseContinua());
        assertNull("sin los nombres, la base continua no decide", sin.codigo);
        assertEquals("quedan las dos opciones, la más probable primero", "[01204, 02041]", sin.opciones.toString());
        AnalizadorTarjeta.Lectura le = AnalizadorTarjeta.analizar(l, baseContinua("01204", RAMIRO, "02041", "LUIS MORA DIAZ"));
        assertEquals("el nombre leído es el del 01204", "01204", le.codigo);
        assertEquals(NOMBRE_CRED, le.nombre);
        assertEquals("si fuera el nombre de la otra opción, sería la otra", "02041",
                AnalizadorTarjeta.analizar(l, baseContinua("01204", "LUIS MORA DIAZ", "02041", RAMIRO)).codigo);
        assertNull("ninguna opción tiene ese nombre: no se adivina",
                AnalizadorTarjeta.analizar(l, baseContinua("01204", "LUIS MORA DIAZ", "02041", "ANA SOFIA RUIZ PAEZ")).codigo);
        assertEquals("dos hermanos (mismos apellidos, otro nombre): el que coincide completo", "01204",
                AnalizadorTarjeta.analizar(l, baseContinua("01204", RAMIRO, "02041", "JUAN CARLOS VILLARREAL DUARTE")).codigo);
        assertNull("dos con el mismo nombre: no se sabe cuál",
                AnalizadorTarjeta.analizar(l, baseContinua("01204", RAMIRO, "02041", RAMIRO)).codigo);
        assertEquals("con acentos o una letra mal leída en la base, igual", "01204",
                AnalizadorTarjeta.analizar(l, baseContinua("01204", "Ramiro Estéban Villareal Duarte", "02041", "LUIS MORA DIAZ")).codigo);
    }

    private static List<AnalizadorTarjeta.Linea> conNombre(String id, String renglon1, String renglon2) {
        List<AnalizadorTarjeta.Linea> l = new ArrayList<>();
        l.add(ln(id, 825, 560, 70, 370));
        if (renglon1 != null) l.add(ln(renglon1, 970, 190, 42, 37 * renglon1.length()));      // ancho según el texto
        if (renglon2 != null) l.add(ln(renglon2, 1025, 510, 42, 37 * renglon2.length()));
        l.add(ln("N SS: 12345678901", 1325, 190, 40, 480));
        return l;
    }
    /** Base del cliente: 00001 a 01253 (los de más todavía no están), con nombres de relleno y los que se pidan. */
    private static AnalizadorTarjeta.Reglas baseCliente(String... idsYNombres) {
        AnalizadorTarjeta.Reglas r = credencial();
        String[] ids = new String[1253];
        java.util.Map<String, String> m = new java.util.LinkedHashMap<>();
        for (int k = 1; k <= 1253; k++) { ids[k - 1] = String.format("%05d", k); m.put(String.valueOf(k), "PERSONA DE RELLENO " + relleno(k)); }
        for (int k = 0; k < idsYNombres.length / 2; k++) m.put(AnalizadorTarjeta.sinCeros(idsYNombres[2 * k]), idsYNombres[2 * k + 1]);
        r.ponerIds(ids);
        r.ponerNombres(m.keySet().toArray(new String[0]), m.values().toArray(new String[0]));
        return r;
    }
    private static String relleno(int k) { String a = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"; return "" + a.charAt(k % 26) + a.charAt((k / 26) % 26) + a.charAt((k / 676) % 26) + "EZ"; }

    /** Un nombre a medias (sólo el primer renglón) no decide: podría ser de otra persona. Completo, sí. */
    @Test public void nombreParcialNoDecide() {
        AnalizadorTarjeta.Reglas r = baseContinua("01204", RAMIRO, "02041", "LUIS MORA DIAZ");
        assertNull("sólo el primer renglón", AnalizadorTarjeta.analizar(conNombre("ID: 012041", "N OMBRE: RAMIRO ESTEBAN", null), r).codigo);
        assertEquals("completo", "01204", AnalizadorTarjeta.analizar(conNombre("ID: 012041", "N OMBRE: RAMIRO ESTEBAN", "VILLARREAL DUARTE"), r).codigo);
    }

    /** La raya también parte las palabras del nombre («JO RGE», «VILLA RREAL»): el nombre se compara como una
     *  tira de letras, así que sigue sirviendo; y nunca se rechaza un ID por un nombre partido. */
    @Test public void nombrePartidoPorLaRaya() {
        AnalizadorTarjeta.Reglas r = baseCliente("01167", "JORGE SOTO ORTIZ", "01204", RAMIRO);
        // Lo decidía la base (01671 no está): el nombre partido lo confirma, no lo rechaza
        assertEquals("01167", AnalizadorTarjeta.analizar(conNombre("ID: 0116|7", "N OMBRE: JO RGE", "SOTO OR TIZ"), r).codigo);
        assertEquals("01204", AnalizadorTarjeta.analizar(conNombre("ID: 012041", "N OMBRE: RAMIRO ESTE BAN", "VILLA RREAL DUARTE"), r).codigo);
        // Un apellido repetido bien leído no rechaza nada
        AnalizadorTarjeta.Reglas r2 = baseCliente("01130", "SOFIA LOPEZ LOPEZ");
        assertEquals("01130", AnalizadorTarjeta.analizar(conNombre("ID: 01130l", null, "LOPEZ LOPEZ"), r2).codigo);
    }

    /** Lo que encontró la revisión: casos en que la persona verdadera podría no estar entre las opciones. Ahí el
     *  nombre debe ser exactamente el de una sola persona de la base; si no, no se adivina. */
    @Test public void nuncaOtraPersona() {
        // Falta un dígito y quien pasa es nuevo (01262, no está en la base): un parecido no basta
        assertNull("sólo «JOSE LUIS»", AnalizadorTarjeta.analizar(conNombre("ID: 0126", "N OMBRE: JOSE LUIS", null),
                baseCliente("01226", "JOSE LUIS RAMIREZ SOTO")).codigo);
        assertNull("otro segundo apellido", AnalizadorTarjeta.analizar(conNombre("ID: 0126", "N OMBRE: JOSE LUIS", "HERNANDEZ GARCIA"),
                baseCliente("01226", "JOSE LUIS HERNANDEZ LOPEZ")).codigo);
        assertNull("MARIA no es MARIO", AnalizadorTarjeta.analizar(conNombre("ID: 0126", "N OMBRE: MARIA", "PEREZ LOPEZ"),
                baseCliente("01226", "MARIO PEREZ LOPEZ")).codigo);
        assertNull("apellidos al revés", AnalizadorTarjeta.analizar(conNombre("ID: 0126", "N OMBRE: JUAN", "LOPEZ PEREZ"),
                baseCliente("01226", "JUAN PEREZ LOPEZ")).codigo);
        // Pero si el nombre completo es exactamente el de uno de ellos (y de nadie más), ése es
        assertEquals("01226", AnalizadorTarjeta.analizar(conNombre("ID: 0126", "N OMBRE: JUAN", "PEREZ LOPEZ"),
                baseCliente("01226", "JUAN PEREZ LOPEZ")).codigo);
        assertNull("dos con ese nombre en la base", AnalizadorTarjeta.analizar(conNombre("ID: 0126", "N OMBRE: JUAN", "PEREZ LOPEZ"),
                baseCliente("01226", "JUAN PEREZ LOPEZ", "00777", "JUAN PEREZ LOPEZ")).codigo);
        // Dos opciones y la más probable no está en la base (alguien nuevo): MARIA no se confunde con MARIO
        assertNull(AnalizadorTarjeta.analizar(conNombre("ID: 01|271", "N OMBRE: MARIA", "PEREZ LOPEZ"),
                baseCliente("01127", "MARIO PEREZ LOPEZ")).codigo);
        // Nombre abreviado en la base («MA.») y sólo el primer renglón leído: no se decide
        assertNull(AnalizadorTarjeta.analizar(conNombre("ID: 001231", "N OMBRE: MARIA GUADALUPE", null),
                baseCliente("00123", "MA. GUADALUPE HERNANDEZ GARCIA", "00231", "MARIA GUADALUPE RUIZ PAEZ")).codigo);
    }

    /** La raya delgada (por su forma) ocupa el lugar de un número: puede ser cualquier dígito; decide el nombre exacto. */
    @Test public void rayaEnLugarDeUnNumeroYElNombre() {
        List<AnalizadorTarjeta.Simbolo> cajas = new ArrayList<>();
        String t = "ID: 0|204";
        int x = 560;
        for (char c : t.toCharArray()) {
            if (c == ' ') { x += 20; continue; }
            int w = c == '|' ? 4 : 40;
            cajas.add(new AnalizadorTarjeta.Simbolo(c, x, 825, x + w, 895));
            x += w + 6;
        }
        List<AnalizadorTarjeta.Linea> l = new ArrayList<>();
        l.add(new AnalizadorTarjeta.Linea(t, 825, 560, 70, x - 560, cajas));
        l.add(ln("N OMBRE: JOSE LUIS", 970, 190, 42, 37 * 18));
        l.add(ln("HERNANDEZ GARCIA", 1025, 510, 42, 37 * 16));
        AnalizadorTarjeta.Reglas r = baseCliente("00204", "JOSE LUIS HERNANDEZ GARCIA", "01204", "JOSE LUIS HERNANDEZ LOPEZ");
        assertEquals("el dígito bajo la raya era 0 y el nombre es el del 00204", "00204", AnalizadorTarjeta.analizar(l, r).codigo);
        assertNull("sin los nombres no se adivina", AnalizadorTarjeta.analizar(l, credencial()).codigo);
    }

    /** La base decidió, pero el nombre completo es exactamente el de otra persona: no es ese ID. */
    @Test public void elNombreDeOtraPersonaRechaza() {
        // «0|204»: con la base decide 01204. Si el nombre leído es el de 00204, es 00204 (está entre las opciones)
        AnalizadorTarjeta.Reglas r = baseCliente("00204", "JOSE LUIS HERNANDEZ GARCIA", "01204", "ANA SOFIA RUIZ PAEZ");
        assertEquals("00204", AnalizadorTarjeta.analizar(conNombre("ID: 0|204", "N OMBRE: JOSE LUIS", "HERNANDEZ GARCIA"), r).codigo);
        // Si el nombre es el de alguien de la base que no está entre las opciones: no se adivina
        AnalizadorTarjeta.Reglas r2 = baseCliente("00999", "JOSE LUIS HERNANDEZ GARCIA", "01204", "ANA SOFIA RUIZ PAEZ");
        assertNull(AnalizadorTarjeta.analizar(conNombre("ID: 0|204", "N OMBRE: JOSE LUIS", "HERNANDEZ GARCIA"), r2).codigo);
        // Un nombre completo que no cabe en el de 01204 es de alguien que todavía no está en la base: no se adivina
        assertNull(AnalizadorTarjeta.analizar(conNombre("ID: 0|204", "N OMBRE: PEDRO", "NAVA LUNA"), r2).codigo);
        // El «|» ocupa el lugar de un número: puede ser 00204 o 01204 (los dos en la base). Con parte del nombre (el
        // primer renglón o los apellidos), o sin él, no se sabe cuál: no se adivina. Con su nombre completo, sí.
        assertNull(AnalizadorTarjeta.analizar(conNombre("ID: 0|204", "N OMBRE: ANA SOFIA", null), r2).codigo);
        assertNull(AnalizadorTarjeta.analizar(conNombre("ID: 0|204", null, "RUIZ PAEZ"), r2).codigo);
        assertNull(AnalizadorTarjeta.analizar(conNombre("ID: 0|204", null, null), r2).codigo);
        assertEquals("01204", AnalizadorTarjeta.analizar(conNombre("ID: 0|204", "N OMBRE: ANA SOFIA", "RUIZ PAEZ"), r2).codigo);
        // Sin los nombres de la base (la página de antes), como antes: decide la base
        AnalizadorTarjeta.Reglas sinNombres = credencial();
        String[] ids = new String[1253];
        for (int k = 1; k <= 1253; k++) ids[k - 1] = String.format("%05d", k);
        sinNombres.ponerIds(ids);
        assertEquals("01204", AnalizadorTarjeta.analizar(conNombre("ID: 0|204", null, null), sinNombres).codigo);
    }

    /** «ID: 0028|»: la raya tapa el último número y en la base están del 00280 al 00289. Sin el nombre, no se da por
     *  bueno el 00281 (sería otra persona si era el 00287); con el nombre, es quien se llama así. Ni con varias
     *  imágenes sin nombre se confirma. */
    @Test public void rayaTapaUnNumeroYSinNombreNoSeAdivina() {
        AnalizadorTarjeta.Reglas r = baseCliente("00287", "JACINTO ROSENDO JARAMILLO OCHOA", "00286", "ISIDRO QUIRINO JARAMILLO NAVARRETE");
        assertNull(AnalizadorTarjeta.analizar(conNombre("ID: 0028|", null, null), r).codigo);
        AnalizadorTarjeta.Lectura l = AnalizadorTarjeta.analizar(conNombre("ID: 0028|", null, null), r);
        assertTrue("trae las opciones para desempatar con el nombre", l.opciones.contains("00287") && l.opciones.contains("00281"));
        assertEquals("00287", AnalizadorTarjeta.analizar(conNombre("ID: 0028|", "N OMBRE: JACINTO ROSENDO", "JARAMILLO OCHOA"), r).codigo);
        AnalizadorTarjeta.Estabilizador e = new AnalizadorTarjeta.Estabilizador(3, 10, r);
        for (int k = 0; k < 6; k++) assertNull(e.agregar(AnalizadorTarjeta.analizar(conNombre("ID: 0028|", null, null), r)));
        // Un ID con letras en la base no pisa al de números con los mismos dígitos
        AnalizadorTarjeta.Reglas r2 = credencial();
        r2.ponerIds(new String[] { "1204", "1205", "C-1204" });
        r2.ponerNombres(new String[] { "1204", "1205", "C-1204" }, new String[] { "LUIS MORA DIAZ", "ANA SOFIA RUIZ PAEZ", RAMIRO });
        assertEquals("LUISMORADIAZ", r2.nombres.get("1204"));
    }

    /** «ID:» leído con la D como cero («I0:», «10:»): ese 0 no entra al número (saldría otra persona). */
    @Test public void etiquetaConLaDComoCero() {
        AnalizadorTarjeta.Reglas r = baseCliente("01204", RAMIRO);
        for (String t : new String[] { "I0: 012041", "10: 012041", "I0: 01204l", "1O: 01204", "IO: 012041" })
            assertEquals(t, "01204", AnalizadorTarjeta.analizar(conNombre(t, "N OMBRE: RAMIRO ESTEBAN", "VILLARREAL DUARTE"), r).codigo);
        assertEquals("01204", AnalizadorTarjeta.analizar(conNombre("I0: 01204", null, null), r).codigo);
    }

    /** El ID se lee «limpio» pero equivocado (el reflejo borró el 4 y la raya se leyó como «1»): el nombre completo,
     *  exacto y de una sola persona de la base dice quién es si lo leído puede ser su ID; si lo leído es el ID de
     *  otra persona y no puede ser el suyo, no se adivina. */
    @Test public void elNombreExactoCorrigeUnIdLimpioEquivocado() {
        AnalizadorTarjeta.Reglas r = baseCliente("01204", RAMIRO, "02006", "JULIAN ANDRES CASTANEDA OROZCO");
        assertEquals("01204", AnalizadorTarjeta.analizar(conNombre("ID: 0120 1", "N OMBRE: RAMIRO ESTEBAN", "VILLARREAL DUARTE"), r).codigo);
        assertEquals("01204", AnalizadorTarjeta.analizar(conNombre("ID: 01120", "N OMBRE: RAMIRO ESTEBAN", "VILLARREAL DUARTE"), r).codigo);
        assertEquals("02006", AnalizadorTarjeta.analizar(conNombre("ID: 0200C", "N OMBRE: JULIAN ANDRES", "CASTANEDA OROZCO"), r).codigo);
        // La raya también mete «I» y «L» en el nombre: igual es él
        assertEquals("01204", AnalizadorTarjeta.analizar(conNombre("ID: 0120 1", "N OMBRE: RAMIRO ESTlEBAN", "VILLIARREAL DUAIRTE"), r).codigo);
        // Lo leído es el ID limpio de otra persona (00777) y no puede ser 01204: no se adivina
        assertNull(AnalizadorTarjeta.analizar(conNombre("ID: 00777", "N OMBRE: RAMIRO ESTEBAN", "VILLARREAL DUARTE"), r).codigo);
        // Dos personas con ese nombre en la base: el nombre no decide (sale lo que dice el ID, como antes)
        AnalizadorTarjeta.Reglas r2 = baseCliente("01204", RAMIRO, "00777", RAMIRO);
        assertEquals("00777", AnalizadorTarjeta.analizar(conNombre("ID: 00777", "N OMBRE: RAMIRO ESTEBAN", "VILLARREAL DUARTE"), r2).codigo);
        // Sólo el primer renglón (2 palabras): no basta para cambiar el ID
        assertNotEquals("01204", AnalizadorTarjeta.analizar(conNombre("ID: 0120 1", "N OMBRE: RAMIRO ESTEBAN", null), r).codigo);
    }

    /** El nombre completo en una sola imagen y el mismo número en duda en las demás: la credencial se confirma. */
    @Test public void elNombreDeUnaImagenConfirmaLasDemas() {
        AnalizadorTarjeta.Reglas r = baseCliente("01204", RAMIRO);
        AnalizadorTarjeta.Estabilizador e = new AnalizadorTarjeta.Estabilizador(3, 10, r);
        AnalizadorTarjeta.Lectura ok = e.agregar(AnalizadorTarjeta.analizar(conNombre("ID: 012041", "N OMBRE: RAMIRO ESTEBAN", "VILLARREAL DUARTE"), r));
        for (int k = 0; k < 6 && ok == null; k++) ok = e.agregar(AnalizadorTarjeta.analizar(conNombre("ID: 012041", null, null), r));
        assertNotNull(ok);
        assertEquals("01204", ok.codigo);
    }

    /** La raya deja LIMPIO el número de otra persona («00283» leído «00128»). Con su nombre, un ID de la base se confirma
     *  como siempre; con el nombre (casi) exacto de otra persona de la base, no se confirma; con un nombre que no es el
     *  de nadie (basura), se confirma de todos modos con unas lecturas más, marcado; sin nombre, con las 3 de siempre:
     *  el nombre nunca frena el ID. */
    @Test public void unIdDeLaBaseSeConfirmaConSuNombre() {
        AnalizadorTarjeta.Reglas r = baseCliente("00283", RAMIRO, "00128", "PABLO ANDRES GARZA CRUZ");
        // Con el nombre (dañado en una letra) de otra persona de la base: nunca se confirma, aunque sigan llegando
        // lecturas sin nombre (la raya dejó limpio el número de otra persona)
        AnalizadorTarjeta.Estabilizador e = new AnalizadorTarjeta.Estabilizador(3, 10, r);
        assertNull(e.agregar(AnalizadorTarjeta.analizar(conNombre("ID: 00128", "N OMBRE: RAMIRO ESTEBAN", "VILLARREAL DUARTX"), r)));
        for (int k = 0; k < 8; k++) assertNull("el nombre es de otra persona", e.agregar(AnalizadorTarjeta.analizar(conNombre("ID: 00128", null, null), r)));
        assertEquals("y lo dice", "00128", e.faltaNombre());
        // Con su nombre exacto: es quien es (00283)
        AnalizadorTarjeta.Lectura ok = null;
        for (int k = 0; k < 4 && ok == null; k++) ok = e.agregar(AnalizadorTarjeta.analizar(conNombre("ID: 00128", "N OMBRE: RAMIRO ESTEBAN", "VILLARREAL DUARTE"), r));
        assertNotNull(ok);
        assertEquals("con su nombre: 00283 (el número limpio era de otra persona)", "00283", ok.codigo);
        // La credencial de 00128 con su nombre se confirma como siempre (3 lecturas)
        AnalizadorTarjeta.Estabilizador e2 = new AnalizadorTarjeta.Estabilizador(3, 10, r);
        ok = null;
        int n = 0;
        while (ok == null && n < 6) { ok = e2.agregar(AnalizadorTarjeta.analizar(conNombre("ID: 00128", "N OMBRE: PABLO ANDRES", "GARZA CRUZ"), r)); n++; }
        assertEquals("00128", ok.codigo);
        assertEquals("con 3 lecturas", 3, n);
        assertTrue("y dice que el nombre lo confirma", ok.nombreConfirma && !ok.nombreAjeno);
        // Sin ningún nombre (o sólo el primer renglón, que cabe en el suyo): decide el número, con las 3 de siempre
        for (String[] nom : new String[][] { { null, null }, { "N OMBRE: PABLO ANDRES", null } }) {
            AnalizadorTarjeta.Estabilizador e3 = new AnalizadorTarjeta.Estabilizador(3, 10, r);
            ok = null; n = 0;
            while (ok == null && n < 8) { ok = e3.agregar(AnalizadorTarjeta.analizar(conNombre("ID: 00128", nom[0], nom[1]), r)); n++; }
            assertEquals("00128", ok.codigo);
            assertEquals("con 3 lecturas: el nombre no retrasa", 3, n);
            assertFalse(ok.nombreConfirma);
            assertFalse(ok.nombreAjeno);
        }
        // Con «basura» leída como nombre (el pie de la credencial, el cargo): no es de nadie de la base, así que se
        // confirma de todos modos, con 2 lecturas más y marcado (nombreAjeno) para que el servidor lo revise
        for (String[] nom : new String[][] { { "CAEDENCIAL DE AKEESO", null }, { "CARSO AYLOANTE", "DE ANDAMS" } }) {
            AnalizadorTarjeta.Estabilizador e5 = new AnalizadorTarjeta.Estabilizador(3, 10, r);
            ok = null; n = 0;
            while (ok == null && n < 8) {
                ok = e5.agregar(AnalizadorTarjeta.analizar(conNombre("ID: 00128", nom[0], nom[1]), r)); n++;
                if (ok == null && n >= 3) assertEquals("mientras espera, lo dice", "00128", e5.esperando());
            }
            assertEquals(nom[0], "00128", ok.codigo);
            assertEquals("con 5 lecturas", 5, n);
            assertTrue("marcado: el nombre leído no es el suyo", ok.nombreAjeno && !ok.nombreConfirma);
            assertNull("no es el bloqueo por el nombre de otra persona", e5.faltaNombre());
        }
        // Un número que no está en la base (alguien nuevo, hasta 300 arriba del último): 2 lecturas más, y lo dice;
        // uno más alto que eso no existe: nunca se confirma (la base llega al 01253)
        AnalizadorTarjeta.Estabilizador e6 = new AnalizadorTarjeta.Estabilizador(3, 10, r);
        ok = null; n = 0;
        while (ok == null && n < 8) {
            ok = e6.agregar(AnalizadorTarjeta.analizar(conNombre("ID: 01400", null, null), r)); n++;
            if (ok == null && n >= 3) { assertEquals("01400", e6.esperando()); assertEquals("fuera", e6.motivoEspera()); }
        }
        assertEquals("01400", ok.codigo);
        assertEquals("alguien nuevo: con 5 lecturas", 5, n);
        AnalizadorTarjeta.Estabilizador e7 = new AnalizadorTarjeta.Estabilizador(3, 10, r);
        for (int k = 0; k < 10; k++) assertNull("09876 no existe", e7.agregar(AnalizadorTarjeta.analizar(conNombre("ID: 09876", null, null), r)));
        assertEquals("09876", e7.imposible());
        assertTrue(r.imposible("09876") && r.imposible("01554") && !r.imposible("01553") && !r.imposible("00001"));
        assertFalse("sin base no hay imposibles", credencial().imposible("09876"));
        // Sin los nombres de la base (la página de antes), como antes: 3 lecturas
        AnalizadorTarjeta.Reglas sinNombres = credencial();
        sinNombres.ponerIds(new String[] { "00128", "00283" });
        AnalizadorTarjeta.Estabilizador e4 = new AnalizadorTarjeta.Estabilizador(3, 10, sinNombres);
        ok = null; n = 0;
        while (ok == null && n < 6) { ok = e4.agregar(AnalizadorTarjeta.analizar(conNombre("ID: 00128", null, null), sinNombres)); n++; }
        assertEquals("00128", ok.codigo);
        assertEquals(3, n);
    }

    /** La raya también cruza el nombre y parte una letra en trazos delgados («JUAN» → «JUAII»): el nombre se compara
     *  también sin las letras I y L, así sigue diciendo cuál de las dos opciones es. */
    @Test public void elNombrePartidoPorLaRayaEnTrazos() {
        AnalizadorTarjeta.Reglas r = baseCliente("01204", "JUAN SOTO RUIZ", "00204", "PEDRO VEGA CRUZ");
        assertEquals("01204", AnalizadorTarjeta.porNombre(java.util.Arrays.asList("01204", "00204"), "JUAII SOTO RUIZ", r, false));
        assertEquals("00204", AnalizadorTarjeta.porNombre(java.util.Arrays.asList("01204", "00204"), "PEDRO VEGA CIRUZ", r, false));
    }

    /** Dos personas con el mismo nombre en la base: el nombre no decide entre opciones si el otro (aunque no esté entre
     *  ellas) se llama igual. Y una persona nueva con el número limpio no se cambia por quien se llama igual. */
    @Test public void homonimos() {
        AnalizadorTarjeta.Reglas r = baseCliente("00721", RAMIRO, "00739", RAMIRO, "00722", "LUIS MORA DIAZ");
        assertNull(AnalizadorTarjeta.porNombre(java.util.Arrays.asList("00721", "00722"), RAMIRO, r, false));
        AnalizadorTarjeta.Reglas r2 = baseCliente("00721", RAMIRO, "00722", "LUIS MORA DIAZ");
        assertEquals("00721", AnalizadorTarjeta.porNombre(java.util.Arrays.asList("00721", "00722"), RAMIRO, r2, false));
        // 01254 todavía no está en la base y se llama igual que 00254: su número leído limpio no se cambia por 00254
        AnalizadorTarjeta.Reglas r3 = baseCliente("00254", RAMIRO);
        assertNotEquals("00254", AnalizadorTarjeta.analizar(conNombre("ID: 01254", "N OMBRE: RAMIRO ESTEBAN", "VILLARREAL DUARTE"), r3).codigo);
    }

    /** Nombres escritos en la base «APELLIDOS, NOMBRE»: el de la credencial coincide en cualquier orden, y la coma
     *  impresa no estorba. */
    @Test public void nombresConComa() {
        AnalizadorTarjeta.Reglas r = baseCliente("00284", "VILLARREAL DUARTE, RAMIRO ESTEBAN", "00281", "LUIS MORA DIAZ");
        assertEquals("en el orden de la credencial", "00284",
                AnalizadorTarjeta.analizar(conNombre("ID: 0028|", "N OMBRE: RAMIRO ESTEBAN", "VILLARREAL DUARTE"), r).codigo);
        assertEquals("impreso como en la base, con la coma", "00284",
                AnalizadorTarjeta.analizar(conNombre("ID: 0028|", "N OMBRE: VILLARREAL", "DUARTE, RAMIRO ESTEBAN"), r).codigo);
        // Y alguien con el mismo nombre en el otro orden cuenta como homónimo
        AnalizadorTarjeta.Reglas r2 = baseCliente("00284", "VILLARREAL DUARTE, RAMIRO ESTEBAN", "00900", RAMIRO);
        assertNull(AnalizadorTarjeta.quienSeLlama(RAMIRO, r2));
    }

    /** Con la forma: se perdió el último número y la raya quedó en su lugar, y la otra raya también se leyó («00|28|»).
     *  Ninguna raya delgada se queda como número: no se da otro ID. */
    @Test public void rayaDelgadaNoSeQuedaComoNumero() {
        List<AnalizadorTarjeta.Simbolo> cajas = new ArrayList<>();
        String t = "ID: 00|28|";
        int x = 560;
        for (char c : t.toCharArray()) {
            if (c == ' ') { x += 20; continue; }
            int w = c == '|' ? 4 : 40;
            cajas.add(new AnalizadorTarjeta.Simbolo(c, x, 825, x + w, 895));
            x += w + 6;
        }
        List<AnalizadorTarjeta.Linea> l = new ArrayList<>();
        l.add(new AnalizadorTarjeta.Linea(t, 825, 560, 70, x - 560, cajas));
        AnalizadorTarjeta.Reglas r = credencial();
        r.ponerIds(new String[] { "00128" });                   // sólo una de las dos lecturas posibles está en la base
        assertNull(AnalizadorTarjeta.analizar(l, r).codigo);
    }

    /** Un reflejo tapó un dígito: con los otros cuatro y el nombre, sale el de la base que tiene ese nombre. */
    @Test public void faltaUnDigitoYElNombreLoCompleta() {
        List<AnalizadorTarjeta.Linea> l = conRayas(ln("ID: 0120", 825, 560, 70, 370));
        assertNull("sin nombres no se adivina", AnalizadorTarjeta.analizar(l, baseContinua()).codigo);
        assertEquals("01204", AnalizadorTarjeta.analizar(l, baseContinua("01204", RAMIRO, "01205", "LUIS MORA DIAZ")).codigo);
        assertNull("el nombre no es de ninguno con esos dígitos",
                AnalizadorTarjeta.analizar(l, baseContinua("00287", RAMIRO, "01205", "LUIS MORA DIAZ")).codigo);
    }

    /** El ID en duda en una imagen y el nombre leído en otras: el estabilizador los junta. */
    @Test public void elNombreDeOtraImagenDesempata() {
        AnalizadorTarjeta.Reglas r = baseContinua("01204", RAMIRO, "02041", "LUIS MORA DIAZ");
        List<AnalizadorTarjeta.Linea> soloId = new ArrayList<>();
        soloId.add(ln("ID: 012041", 825, 560, 70, 370));
        AnalizadorTarjeta.Estabilizador e = new AnalizadorTarjeta.Estabilizador(3, 10, r);
        assertNull("todavía sin nombre", e.agregar(AnalizadorTarjeta.analizar(soloId, r)));
        // Una imagen de la misma credencial (el mismo número en duda) en la que también se leyó el nombre completo,
        // pero de lejos (el nombre no se juntó con el ID en esa imagen): la siguiente sin nombre ya se decide
        AnalizadorTarjeta.Lectura conSuNombre = AnalizadorTarjeta.analizar(soloId, r);
        assertNull(e.agregar(new AnalizadorTarjeta.Lectura(null, NOMBRE_CRED, 0, null, conSuNombre.dudas())));
        AnalizadorTarjeta.Lectura ok = null;
        for (int k = 0; k < 4 && ok == null; k++) ok = e.agregar(AnalizadorTarjeta.analizar(soloId, r));
        assertNotNull(ok);
        assertEquals("01204", ok.codigo);
        assertEquals(NOMBRE_CRED, ok.nombre);
        // El nombre de otra credencial (la persona anterior, en la lectura continua: otra lectura del ID) no decide
        AnalizadorTarjeta.Estabilizador e2 = new AnalizadorTarjeta.Estabilizador(3, 10, r);
        e2.agregar(new AnalizadorTarjeta.Lectura("01204", NOMBRE_CRED, 70));
        e2.agregar(new AnalizadorTarjeta.Lectura(null, NOMBRE_CRED, 0));
        for (int k = 0; k < 5; k++) assertNull("nombre de otra credencial", e2.agregar(AnalizadorTarjeta.analizar(soloId, r)));
        // Y el de hace muchas imágenes, tampoco
        AnalizadorTarjeta.Estabilizador e3 = new AnalizadorTarjeta.Estabilizador(3, 10, r);
        e3.agregar(new AnalizadorTarjeta.Lectura(null, NOMBRE_CRED, 0, null, conSuNombre.dudas()));
        for (int k = 0; k < 12; k++) e3.agregar(new AnalizadorTarjeta.Lectura(null, null, 0));
        for (int k = 0; k < 3; k++) assertNull("nombre viejo", e3.agregar(AnalizadorTarjeta.analizar(soloId, r)));
        // Sin las reglas (la app de antes) no se desempata
        AnalizadorTarjeta.Estabilizador viejo = new AnalizadorTarjeta.Estabilizador(3, 10);
        viejo.agregar(new AnalizadorTarjeta.Lectura(null, NOMBRE_CRED, 0));
        for (int k = 0; k < 5; k++) assertNull(viejo.agregar(AnalizadorTarjeta.analizar(soloId, r)));
    }

    /** El recorte del recuadro azul (RecuadroId): sus renglones llegan marcados y el ID sale SÓLO de ellos, aunque la
     *  etiqueta «ID:» no se haya leído; un número de cinco dígitos de fuera del recuadro (un pedazo del NSS) nunca es el ID. */
    @Test public void elIdSaleSoloDelRecuadro() {
        AnalizadorTarjeta.Reglas r = credencial("00287");
        // La imagen completa lee mal el recuadro y trae un pedazo del NSS; el recorte lo lee bien
        List<AnalizadorTarjeta.Linea> l = new ArrayList<>();
        l.add(new AnalizadorTarjeta.Linea("ID: 00287", 825, 560, 70, 370, null, true));
        l.add(ln("1D: 0028", 825, 560, 70, 300));
        l.add(ln("N OMBRE: RAMIRO ESTEBAN", 970, 190, 42, 860));
        l.add(ln("VILLARREAL DUARTE", 1025, 510, 42, 580));
        l.add(ln("N55: 12345 67 8901", 1324, 190, 40, 600));
        AnalizadorTarjeta.Lectura x = AnalizadorTarjeta.analizar(l, r);
        assertEquals("00287", x.codigo);
        assertEquals("Ramiro Esteban Villarreal Duarte", x.nombre);
        // Sin la etiqueta en el recorte (borrosa): lo que hay en el recuadro es el número
        l.set(0, new AnalizadorTarjeta.Linea("0 0287", 825, 620, 70, 300, null, true));
        assertEquals("00287", AnalizadorTarjeta.analizar(l, r).codigo);
        // En el recorte no se lee nada útil: NO se toma el pedazo del NSS de la imagen completa (queda sin ID)
        l.set(0, new AnalizadorTarjeta.Linea("ID:", 825, 560, 70, 100, null, true));
        assertNull(AnalizadorTarjeta.analizar(l, r).codigo);
        // Sin el recorte (la imagen completa sola, como antes): lo que está DEBAJO de «NOMBRE» tampoco es el ID…
        l.remove(0);
        assertNull("el pedazo del NSS no es el ID", AnalizadorTarjeta.analizar(l, r).codigo);
        // …y lo que está arriba del nombre, sí
        l.set(0, ln("0 0287", 825, 620, 70, 300));
        assertEquals("00287", AnalizadorTarjeta.analizar(l, r).codigo);
        // Un gafete de otro formato (sin digitosId) sigue como siempre: el número debajo del nombre vale
        AnalizadorTarjeta.Reglas otro = new AnalizadorTarjeta.Reglas();
        List<AnalizadorTarjeta.Linea> g = new ArrayList<>();
        g.add(ln("NOMBRE: RAMIRO ESTEBAN", 970, 190, 42, 860));
        g.add(ln("No. 4521", 1100, 190, 42, 300));
        assertEquals("4521", AnalizadorTarjeta.analizar(g, otro).codigo);
    }

    /** Una letra en el número (el 0 con la raya encima leído «G», que vale 6) sólo se toma por su número si así el ID está
     *  en la base; con la base y sin estar en ella, no se adivina (06410 por 00416). Sin base, como antes. */
    @Test public void unaLetraEnElNumeroNoSeAdivinaConLaBase() {
        AnalizadorTarjeta.Reglas r = baseCliente("00416", RAMIRO, "00410", "LUIS MORA DIAZ");
        assertNull(AnalizadorTarjeta.analizar(conNombre("ID: 0G41O", null, null), r).codigo);
        assertNull(AnalizadorTarjeta.analizar(conNombre("ID: 0G409", null, null), r).codigo);
        assertEquals("con la letra el ID sí está en la base: vale", "00287", AnalizadorTarjeta.analizar(conNombre("ID: 0O287", null, null), r).codigo);
        assertEquals("sin letras, como siempre", "00416", AnalizadorTarjeta.analizar(conNombre("ID: 00416", null, null), r).codigo);
        assertEquals("sin base, como antes", "06410", AnalizadorTarjeta.analizar(conNombre("ID: 0G41O", null, null), credencial()).codigo);
        // Con el nombre completo de la persona se corrige como siempre (número y nombre)
        assertEquals("00416", AnalizadorTarjeta.analizar(conNombre("ID: 0O41O", "N OMBRE: RAMIRO ESTEBAN", "VILLARREAL DUARTE"), r).codigo);
    }
}
