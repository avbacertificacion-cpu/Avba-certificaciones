package mx.com.avba.caseta;

import java.text.Normalizer;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Deque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.regex.PatternSyntaxException;

/**
 * Encuentra el NOMBRE y el CÓDIGO NUMÉRICO en el texto que el reconocimiento
 * del teléfono leyó de una tarjeta de identificación (gafete).
 *
 * No usa Android: recibe renglones de texto con su tamaño y posición y regresa
 * lo que encontró. Así se puede probar en la computadora y ajustar con reglas
 * (palabras clave, palabras que no son nombre, cuántos dígitos tiene el código
 * o un patrón propio) sin tocar la cámara.
 */
public final class AnalizadorTarjeta {

    private AnalizadorTarjeta() {}

    /** Un renglón leído: texto, posición (arriba, izquierda), alto y ancho en píxeles. */
    public static final class Linea {
        public final String texto;
        public final int arriba, izquierda, alto, ancho;
        /** Cada carácter del texto (sin los espacios) con su caja en la imagen; vacío si el reconocimiento no la da. */
        public final List<Simbolo> simbolos;
        /** Leído dentro del recuadro azul del ID (el recorte aparte, ver RecuadroId): el ID sale de estos renglones y de
         *  ningún otro; los demás renglones de la imagen sólo sirven para el nombre. */
        public final boolean recuadro;
        public Linea(String texto, int arriba, int izquierda, int alto) { this(texto, arriba, izquierda, alto, 0); }
        public Linea(String texto, int arriba, int izquierda, int alto, int ancho) { this(texto, arriba, izquierda, alto, ancho, null); }
        public Linea(String texto, int arriba, int izquierda, int alto, int ancho, List<Simbolo> simbolos) { this(texto, arriba, izquierda, alto, ancho, simbolos, false); }
        public Linea(String texto, int arriba, int izquierda, int alto, int ancho, List<Simbolo> simbolos, boolean recuadro) {
            this.texto = texto == null ? "" : texto;
            this.arriba = arriba; this.izquierda = izquierda; this.alto = Math.max(1, alto); this.ancho = Math.max(0, ancho);
            this.simbolos = simbolos == null ? Collections.<Simbolo>emptyList() : simbolos;
            this.recuadro = recuadro;
        }

        /** La caja de cada carácter del texto, en su misma posición (null en los espacios). Si los caracteres
         *  no coinciden con el texto, ninguna: entonces se decide sólo por el texto. */
        List<Simbolo> cajas() {
            Simbolo[] c = new Simbolo[texto.length()];
            if (simbolos.isEmpty()) return Arrays.asList(c);
            int k = 0;
            for (int i = 0; i < texto.length(); i++) {
                char ch = texto.charAt(i);
                if (Character.isWhitespace(ch)) continue;
                if (k >= simbolos.size() || simbolos.get(k).c != ch) return Arrays.asList(new Simbolo[texto.length()]);
                c[i] = simbolos.get(k++);
            }
            return k == simbolos.size() ? Arrays.asList(c) : Arrays.asList(new Simbolo[texto.length()]);
        }
    }

    /** Un carácter leído con su caja en la imagen (izquierda, arriba, derecha, abajo, en píxeles). Con ella se
     *  reconoce la raya blanca de la impresora en cualquier ID: es mucho más delgada que cualquier número,
     *  también que un «1» (el «1» impreso lleva su bandera y es casi tan ancho como los demás). */
    public static final class Simbolo {
        public final char c;
        public final int izquierda, arriba, derecha, abajo;
        public Simbolo(char c, int izquierda, int arriba, int derecha, int abajo) {
            this.c = c; this.izquierda = izquierda; this.arriba = arriba; this.derecha = derecha; this.abajo = abajo;
        }
        int ancho() { return Math.max(0, derecha - izquierda); }
    }

    /** Lo que se encontró en una lectura. «enRecuadro»: el texto que se leyó junto a «ID:» (para decirle al guardia qué ve).
     *  «opciones»: si el ID quedó en duda (o lo decidió la base entre varios), los números que puede ser; los
     *  desempata el nombre (ver porNombre). «estricto»: la persona verdadera podría no estar entre ellos. */
    public static final class Lectura {
        public final String codigo, nombre, enRecuadro;
        public final int puntaje;
        public final List<String> opciones;
        public final boolean estricto, cualquierDigito;
        /** Lo que dice el nombre del ID ya confirmado (sólo en lo que regresa el Estabilizador, con los nombres de la
         *  base): «nombreConfirma», se leyó su nombre junto con el ID; «nombreAjeno», se leyó junto con el ID un nombre
         *  completo que no cabe en el suyo (basura, o la raya dejó limpio el número de otra persona). El ID se entrega
         *  igual: el servidor lo revisa con su base (cuidado 13). */
        public final boolean nombreConfirma, nombreAjeno;
        public Lectura(String codigo, String nombre, int puntaje) { this(codigo, nombre, puntaje, null); }
        public Lectura(String codigo, String nombre, int puntaje, String enRecuadro) { this(codigo, nombre, puntaje, enRecuadro, null); }
        public Lectura(String codigo, String nombre, int puntaje, String enRecuadro, Dudas d) { this(codigo, nombre, puntaje, enRecuadro, d, false, false); }
        public Lectura(String codigo, String nombre, int puntaje, String enRecuadro, Dudas d, boolean nombreConfirma, boolean nombreAjeno) {
            this.codigo = codigo; this.nombre = nombre; this.puntaje = puntaje; this.enRecuadro = enRecuadro;
            this.opciones = d == null ? Collections.<String>emptyList() : d.opciones;
            this.estricto = d != null && d.estricto;
            this.cualquierDigito = d != null && d.cualquierDigito;
            this.nombreConfirma = nombreConfirma; this.nombreAjeno = nombreAjeno;
        }
        Dudas dudas() {
            Dudas d = new Dudas(); d.opciones.addAll(opciones); d.estricto = estricto; d.cualquierDigito = cualquierDigito; return d;
        }
        @Override public String toString() { return "codigo=" + codigo + " nombre=" + nombre + " puntaje=" + puntaje; }
    }

    /** Los números que puede ser un ID en duda, para desempatarlos con el nombre. «estricto»: la persona verdadera
     *  podría no estar entre ellos (falta un dígito, una raya ocupa el lugar de uno o la opción más probable no está
     *  en la base): entonces el nombre debe ser exactamente el de una sola persona de toda la base.
     *  «cualquierDigito»: una raya ocupa el lugar de un número (puede ser cualquiera): aunque el código con «1» esté
     *  en la base, sin el nombre que lo diga no se da por bueno (la base, con casi todos los números, no decide). */
    public static final class Dudas {
        public final List<String> opciones = new ArrayList<>();
        public boolean estricto, cualquierDigito;
        void agregar(String x) { if (!opciones.contains(x)) opciones.add(x); }
    }

    /** Reglas de la tarjeta. Los valores por omisión sirven para un gafete con nombre y número de empleado. */
    public static final class Reglas {
        public int minDigitos = 4, maxDigitos = 12, longitud = 0;
        public Pattern patron = null;                  // si se da, el código es el grupo 1 (o todo) de este patrón
        public Set<String> claves = conjunto(
            "NO", "NUM", "NUMERO", "N", "ID", "EMPLEADO", "EMP", "FOLIO", "CODIGO", "COD", "CLAVE", "NOMINA",
            "FICHA", "GAFETE", "CREDENCIAL", "MATRICULA", "PERSONAL", "EXPEDIENTE", "NO.", "#");
        public Set<String> noNombre = conjunto(
            "QUANTUM", "ENERGY", "ENERGIA", "POWER", "GAFETE", "CREDENCIAL", "IDENTIFICACION", "EMPLEADO", "EMPLEADA",
            "NOMBRE", "PUESTO", "AREA", "DEPARTAMENTO", "DEPTO", "VIGENCIA", "VIGENTE", "VALIDO", "VALIDA", "VENCE", "EXPIRA",
            "CONTRATISTA", "VISITANTE", "PERSONAL", "FIRMA", "TITULAR", "NUMERO", "CODIGO", "FOLIO", "CLAVE", "TEL",
            "TELEFONO", "EMERGENCIA", "SANGRE", "TIPO", "NSS", "IMSS", "CURP", "RFC", "PLANTA", "SEGURIDAD", "ACCESO",
            "MEXICO", "SA", "CV", "S.A.", "C.V.", "INGENIERO", "INGENIERA", "ING", "TECNICO", "TECNICA", "SUPERVISOR",
            "SUPERVISORA", "OPERADOR", "OPERADORA", "GERENTE", "JEFE", "JEFA", "COORDINADOR", "COORDINADORA", "AUXILIAR",
            "ANALISTA", "ASISTENTE", "ESPECIALISTA", "MANTENIMIENTO", "PRODUCCION", "CALIDAD", "ALMACEN", "ADMINISTRACION",
            "OPERACIONES", "LOGISTICA", "AMBIENTAL", "ELECTRICO", "ELECTRICA", "MECANICO", "MECANICA", "INSTRUMENTACION",
            "PROYECTOS", "COMPRAS", "RECURSOS", "HUMANOS", "DIRECTOR", "DIRECTORA", "GENERAL", "SUBGERENTE", "PROPIEDAD",
            "EMPRESA", "DEVOLVER", "ENCUENTRA", "FAVOR", "INTRANSFERIBLE", "USO", "OBLIGATORIO", "EL",
            // Letreros de identificaciones (INE, licencia, pasaporte, gafetes)
            "NACIONALIDAD", "MEXICANA", "MEXICANO", "MEXICANOS", "ESTADOS", "UNIDOS", "REPUBLICA", "SEXO", "DOMICILIO",
            "FECHA", "NACIMIENTO", "ELECTOR", "ELECTORAL", "INSTITUTO", "NACIONAL", "VOTAR", "LICENCIA", "CONDUCIR",
            "PASAPORTE", "SANGUINEO", "ALERGIAS", "EMISION", "EXPEDICION", "ESTADO", "MUNICIPIO", "LOCALIDAD", "SECCION",
            "REGISTRO", "CARGO", "CATEGORIA", "CONTRATO", "VISITA", "PROVEEDOR", "APELLIDO", "APELLIDOS", "PATERNO",
            "MATERNO", "NOMBRES",
            // Credencial de acceso: empresas contratistas, oficios y la marca de la cámara impresa en la foto
            "SOLUCIONES", "SOLUCION", "INTEGRALES", "INTEGRAL", "SERVICIOS", "CONSTRUCTORA", "CONSTRUCCIONES",
            "INDUSTRIAL", "INDUSTRIALES", "GRUPO", "CORPORATIVO", "COMPANIA", "CONTRATISTAS", "OBRA", "CIVIL",
            "AYUDANTE", "OFICIAL", "SOLDADOR", "ELECTRICISTA", "ALBANIL", "CARPINTERO", "PLOMERO", "MANIOBRISTA",
            "ARMADOR", "TUBERO", "PAILERO", "INSPECTOR", "RESIDENTE", "CHOFER", "VELADOR", "VIGILANTE", "CAPATAZ",
            "SOBRESTANTE", "MONTADOR", "ANDAMIERO", "INSTALADOR", "TOPOGRAFO", "CADENERO", "BRIGADISTA",
            "ALERGIA", "NINGUNA", "NINGUNO", "POSITIVO", "NEGATIVO", "DIRECCION", "CONTACTO", "ESPECIALIDAD",
            "OFICIO", "SHOT", "CAMERA", "THE");
        public Set<String> noCodigo = conjunto(
            "TEL", "TELEFONO", "CEL", "CELULAR", "EMERGENCIA", "NSS", "IMSS", "AFILIACION", "VIGENCIA", "VENCE",
            "EXPIRA", "EXPEDICION", "FECHA", "NACIMIENTO", "CP", "C.P.");
        /** Palabras que no deben contar para descartar un nombre aunque estén en noNombre (p. ej. «DE LA»). */
        public Set<String> particulas = conjunto("DE", "DEL", "LA", "LAS", "LOS", "Y", "MC", "MAC", "VAN", "VON", "DA", "DI", "SAN", "SANTA");
        /** Dígitos que trae impreso el ID de la credencial (5). Con él, si una raya de la impresora se lee
         *  como un «1» de más o parte el número en pedazos, se corrige; y nunca se toma un pedazo del
         *  número (otra persona). 0 = no se sabe (cualquiera entre minDigitos y maxDigitos). */
        public int digitosId = 0;
        /** Los IDs de la base del personal, sin ceros a la izquierda. Si una lectura dudosa puede ser
         *  más de un número, se queda la que está en la base. Vacío = sin base. */
        public Set<String> ids = new HashSet<>();
        /** El ID más alto de la base (0 sin base). Un número mucho más alto (más de MARGEN_NUEVOS) no puede ser de
         *  nadie, ni de alguien que todavía no está en la base: es una lectura equivocada (ver imposible). */
        public long maxId = 0;
        /** Cuántos IDs por encima del más alto de la base pueden ser personas nuevas (la misma regla del servidor). */
        public static final int MARGEN_NUEVOS = 300;

        public void ponerIds(String[] lista) {
            ids.clear();
            maxId = 0;
            // Sólo los de números (el de la credencial lo es): uno con letras («C-1204») no se confunde con el 01204
            if (lista != null) for (String x : lista) {
                if (x == null || !soloDigitos(x.trim())) continue;
                String k = sinCeros(x);
                ids.add(k);
                if (k.length() <= 12) maxId = Math.max(maxId, Long.parseLong(k));
            }
        }
        /** Con la base: un número de más de maxId + MARGEN_NUEVOS no existe ni puede ser de alguien nuevo. */
        boolean imposible(String codigo) {
            if (ids.isEmpty() || maxId <= 0 || codigo == null) return false;
            String k = sinCeros(codigo);
            return k.matches("\\d{1,12}") && Long.parseLong(k) > maxId + MARGEN_NUEVOS;
        }
        /** Los nombres de la base (ID sin ceros → el nombre como tira de letras, ver tira) y quién tiene cada tira.
         *  Con ellos se desempata una lectura dudosa del ID: de los números posibles, el que en la base tiene el
         *  nombre que se leyó en la credencial. */
        public Map<String, String> nombres = new HashMap<>();
        Map<String, List<String>> porTira = new HashMap<>();
        /** Lo mismo con la tira sin las letras I y L: la raya, al cruzar el nombre, mete o borra letras delgadas. */
        Map<String, List<String>> porTiraSinIL = new HashMap<>();
        /** Los nombres escritos «APELLIDOS, NOMBRE» en la base, también en el orden de la credencial («NOMBRE APELLIDOS»). */
        public Map<String, String> nombresAlt = new HashMap<>();
        /** Cada tira de la base sin las letras I y L, calculada una vez (al compararla con lo leído en cada imagen ya no se
         *  recalcula: antes eran dos expresiones regulares por nombre de la base, en cada imagen). */
        Map<String, String> sinILDe = new HashMap<>();
        /** Las tiras con que se compara el nombre de ese ID (la de la base y, si la tiene, la del otro orden). */
        List<String> tirasDe(String clave) {
            List<String> l = new ArrayList<>(2);
            String a = nombres.get(clave), b = nombresAlt.get(clave);
            if (a != null) l.add(a);
            if (b != null) l.add(b);
            return l;
        }

        /** «ids» y «noms» van en el mismo orden (el nombre de cada ID). */
        public void ponerNombres(String[] ids, String[] noms) {
            nombres.clear();
            porTira.clear();
            porTiraSinIL.clear();
            nombresAlt.clear();
            sinILDe.clear();
            if (ids == null || noms == null) return;
            for (int i = 0; i < Math.min(ids.length, noms.length); i++) {
                if (ids[i] == null || !soloDigitos(ids[i].trim())) continue;
                String k = sinCeros(ids[i]), t = tira(noms[i]);
                if (k.isEmpty() || t.length() < 6) continue;
                nombres.put(k, t);
                List<String> tiras = new ArrayList<>(); tiras.add(t);
                int coma = noms[i].indexOf(',');
                if (coma > 0) {                                            // «VILLARREAL DUARTE, RAMIRO» → «RAMIRO VILLARREAL DUARTE»
                    String alt = tira(noms[i].substring(coma + 1) + " " + noms[i].substring(0, coma));
                    if (alt.length() >= 6 && !alt.equals(t)) { nombresAlt.put(k, alt); tiras.add(alt); }
                }
                for (String x2 : tiras) {
                    List<String> l = porTira.computeIfAbsent(x2, x -> new ArrayList<>());
                    if (!l.contains(k)) l.add(k);
                    String il = sinIL(x2);
                    sinILDe.put(x2, il);
                    List<String> l2 = porTiraSinIL.computeIfAbsent(il, x -> new ArrayList<>());
                    if (!l2.contains(k)) l2.add(k);
                }
                /* Aquí se revisaba si el nombre de cada persona «se puede leer como nombre» (nombreValido, con expresiones
                   regulares): con la base completa era el 80 % del tiempo de cargarla y el resultado ya no se usaba. */
            }
        }
        boolean enBase(String codigo) { return !ids.isEmpty() && ids.contains(sinCeros(codigo)); }

        public static Set<String> conjunto(String... p) {
            Set<String> s = new HashSet<>();
            for (String x : p) if (x != null && !x.trim().isEmpty()) s.add(sinAcentos(x.trim()).toUpperCase(Locale.ROOT));
            return s;
        }
        public void ponerPatron(String p) {
            if (p == null || p.trim().isEmpty()) { patron = null; return; }
            try { patron = Pattern.compile(p); } catch (PatternSyntaxException e) { patron = null; }
        }
    }

    private static final Locale ES_MX = Locale.forLanguageTag("es-MX");
    private static final Pattern MARCAS = Pattern.compile("\\p{M}+");
    private static final Pattern FECHA = Pattern.compile("\\b\\d{1,2}\\s?[/.\\-]\\s?\\d{1,2}\\s?[/.\\-]\\s?\\d{2,4}\\b");
    private static final Pattern MES = Pattern.compile("\\b(ENE|FEB|MAR|ABR|MAY|JUN|JUL|AGO|SEP|SEPT|OCT|NOV|DIC)[A-Z]*\\b");
    /* Grupos de dígitos que no están pegados a letras (así no se toman pedazos de un CURP o un RFC) */
    private static final Pattern GRUPO = Pattern.compile("(?<![\\p{L}\\d])(\\d+(?:[ \\-]\\d+)*)(?![\\p{L}\\d])");
    private static final Pattern PALABRA = Pattern.compile("[\\p{L}][\\p{L}'\\-.]*");
    /* Los que antes se compilaban en cada llamada (String.replaceAll / matches / split): con la base completa eran miles por
       imagen y, en una tableta, segundos. Mismas expresiones, compiladas una sola vez. */
    private static final Pattern SIGNOS_NOMBRE = Pattern.compile("[|_*•·,;:]+"), ESPACIOS = Pattern.compile("\\s+"),
            NO_LETRA = Pattern.compile("[^\\p{L}]"), PUNTOS_NOMBRE = Pattern.compile("[.'\\-]"), NO_AZ = Pattern.compile("[^A-Z]+"),
            CORTE_ESPACIOS = Pattern.compile("(?<=\\s)|(?=\\s)");

    public static String sinAcentos(String t) {
        return MARCAS.matcher(Normalizer.normalize(t, Normalizer.Form.NFD)).replaceAll("");
    }

    /** «00287» → «287»: así se compara el ID (la llave de cada persona). */
    public static String sinCeros(String c) {
        if (c == null) return "";
        StringBuilder d = new StringBuilder(c.length());                       // sólo los dígitos (como replaceAll("\\D", ""))
        for (int i = 0; i < c.length(); i++) { char ch = c.charAt(i); if (ch >= '0' && ch <= '9') d.append(ch); }
        int i = 0;
        while (i < d.length() && d.charAt(i) == '0') i++;                      // sin los ceros de la izquierda
        if (i == d.length()) return d.length() == 0 ? "" : "0";
        return d.substring(i);
    }

    /** ¿Sólo dígitos (y al menos uno)? Lo mismo que matches("\\d+"), sin compilar la expresión cada vez. */
    static boolean soloDigitos(String t) {
        if (t == null || t.isEmpty()) return false;
        for (int i = 0; i < t.length(); i++) { char ch = t.charAt(i); if (ch < '0' || ch > '9') return false; }
        return true;
    }

    /* ── El renglón del ID («ID: 00287», en el recuadro azul) ──
       Algunas credenciales salen de la impresora con rayas blancas verticales que cruzan el recuadro. Las rayas
       están siempre en el mismo lugar de la credencial, pero los números no (el «1» es más angosto), así que en
       cada ID la raya cae en otro lado: entre dos números, pegada a uno o atravesándolo. El reconocimiento la
       lee como «|», «I», «l» o un «1» de más, o parte el número en dos («0 0287», «0028 7»). Todo lo que sigue
       a «ID:» en esa fila es el número: se juntan los pedazos y, si sobran caracteres, se quita la raya:
        1. Por su forma, si el reconocimiento da la caja de cada carácter: la raya es mucho más delgada que
           cualquier número, también que un «1». Sirve igual para cualquier ID.
        2. Si no, por lo que se leyó: «|» casi siempre es la raya; «I» o «l», casi; un «1» pegado a otro o al
           final, más que uno suelto.
        3. Si aun así quedan dos números posibles, decide la base del personal; sin base, no se adivina. */
    /** Letras que en el recuadro del ID se leen como un dígito (ver codigoDelId). */
    private static final String PARECE_DIGITO = "IliOoQDCSsBZzAGbTgqØøßΦφθΘ";
    /* «ID:», también con la raya pegada a la I o a la D («I|D:», «|ID:», «IID:», «ID|:») */
    private static final Pattern ETIQUETA_ID = Pattern.compile(
            "(?<![\\p{L}\\d])[I1l|!]{1,3}\\s?(?:D(?!\\p{L})[|!]?\\s*[:;.,]?|[0OQ]\\s?[:;])", Pattern.CASE_INSENSITIVE);

    /* Lo que cuesta quitar cada carácter del número (0: es un número, no se quita). Por lo que se leyó: «|» o
       «!» 2; «I», «l» o «i» 4; un «1» 6; pegado a otro «1» o al final, a lo más 4. Por su forma: delgado 1 (es
       la raya); del ancho de un número 8 (es un «1» de verdad). Quitar dos juntos cuesta JUNTOS más. */
    private static final int RAYA_POR_FORMA = 1, UNO_POR_FORMA = 8, JUNTOS = 3;
    /** Una opción gana sola si cuesta al menos DUDA menos que las demás; si no, decide la base (ver elegirOpcion). */
    private static final int DUDA = 3;

    static String codigoDelId(String resto, int objetivo, Reglas r) { return codigoDelId(resto, null, objetivo, r, null); }
    static String codigoDelId(String resto, List<Simbolo> cajas, int objetivo, Reglas r) { return codigoDelId(resto, cajas, objetivo, r, null); }

    /** Los números de la base que salen de «s» poniendo cualquier dígito en el lugar «k». Si alguno no está en la
     *  base, la persona verdadera puede ser alguien que todavía no está: estricto. */
    private static void conCualquierDigito(String s, int k, Reglas r, Dudas dudas) {
        for (char d = '0'; d <= '9'; d++) {
            String x = s.substring(0, k) + d + s.substring(k + 1);
            if (r.enBase(x)) { dudas.agregar(x); if (!x.equals(s)) dudas.cualquierDigito = true; }
            else dudas.estricto = true;
        }
    }

    /**
     * El ID que trae «resto» (lo leído a la derecha de «ID:»), o null si no se puede saber. «cajas»: la caja de
     * cada carácter de «resto», en su misma posición (null donde no se sabe). Con «objetivo» (los dígitos del
     * ID) quita lo que sobra. Si queda en duda (null) o lo decide la base entre varios, en «dudas» (si se da)
     * quedan los números que puede ser, para desempatarlos con el nombre (porNombre): los dudosos; si una raya
     * ocupa el lugar de un dígito, los de la base con cualquier dígito ahí; y si falta un dígito (un reflejo lo
     * tapó), los de la base que tienen los demás en orden. En los dos últimos casos, «estricto».
     */
    static String codigoDelId(String resto, List<Simbolo> cajas, int objetivo, Reglas r, Dudas dudas) {
        StringBuilder dig = new StringBuilder();
        List<Integer> costo = new ArrayList<>();               // lo que cuesta quitar cada dígito (0 = no se quita)
        List<Simbolo> caja = new ArrayList<>();
        List<Boolean> palo = new ArrayList<>();                 // se leyó «|» o «!»
        boolean convertido = false;                             // alguna letra se tomó por el número al que se parece (G → 6)
        int i = 0, n = resto.length();
        while (i < n) {
            while (i < n && Character.isWhitespace(resto.charAt(i))) i++;
            int ini = i;
            while (i < n && !Character.isWhitespace(resto.charAt(i))) i++;
            if (ini == i) break;
            String tok = resto.substring(ini, i);
            // Sin ningún dígito, una palabra (más de dos letras, o letras que no se confunden con números) no es
            // parte del ID: ahí acaba. Con dígitos, cada letra se lee como el número al que se parece.
            if (!tok.matches(".*\\d.*")) {
                boolean palabra = tok.replaceAll("[^\\p{L}]", "").length() > 2;
                for (int k = 0; k < tok.length() && !palabra; k++)
                    palabra = Character.isLetter(tok.charAt(k)) && PARECE_DIGITO.indexOf(tok.charAt(k)) < 0;
                if (palabra) {
                    if (dig.length() > 0) break;
                    continue;
                }
            }
            for (int k = ini; k < i; k++) {
                char ch = resto.charAt(k), d; int c;
                if (ch >= '0' && ch <= '9') { d = ch; c = ch == '1' ? 6 : 0; }
                else switch (ch) {
                    case '|': case '!': d = '1'; c = 2; break;              // casi siempre es la raya
                    case 'I': case 'l': case 'i': d = '1'; c = 4; break;
                    // Un número con la raya encima se parece a una letra o a un signo: «0» → C, Ø, ¢; «4» → A;
                    // «5» → $; «6» → G, b; «7» → T; «8» → ß; «9» → g, q
                    case 'O': case 'o': case 'Q': case 'D': case 'C':
                    case 'Ø': case 'ø': case '¢': case 'Φ': case 'φ': case 'θ': case 'Θ': d = '0'; c = 0; break;
                    case 'S': case 's': case '$': d = '5'; c = 0; break;
                    case 'B': case 'ß': d = '8'; c = 0; break;
                    case 'Z': case 'z': d = '2'; c = 0; break;
                    case 'A': d = '4'; c = 0; break;
                    case 'G': case 'b': d = '6'; c = 0; break;
                    case 'T': d = '7'; c = 0; break;
                    case 'g': case 'q': d = '9'; c = 0; break;
                    default: continue;               // signo u otra letra: se salta (si faltan dígitos, no se adivina)
                }
                if (c == 0 && (ch < '0' || ch > '9')) convertido = true;
                dig.append(d); costo.add(c); palo.add(ch == '|' || ch == '!');
                caja.add(cajas != null && k < cajas.size() ? cajas.get(k) : null);
            }
        }
        String s = dig.toString();
        if (s.isEmpty()) return null;
        if (objetivo <= 0) {                                    // sin saber cuántos: sólo se quita «|» y «!»
            StringBuilder t = new StringBuilder();
            for (int k = 0; k < s.length(); k++) if (!palo.get(k)) t.append(s.charAt(k));
            return t.length() == 0 ? null : t.toString();
        }
        boolean[] raya = rayasPorForma(costo, caja);
        boolean porForma = false;                               // se vio al menos una raya por su forma
        for (boolean x : raya) porForma |= x;
        int sobran = s.length() - objetivo;
        boolean conNombres = dudas != null && !r.nombres.isEmpty();
        if (sobran == -1 && conNombres) {
            // Falta un dígito (un reflejo o la raya lo tapó): los de la base que tienen los demás en orden. Sólo
            // sirven si el nombre leído es exactamente el de uno solo de toda la base (estricto).
            for (int k = 0; k <= s.length(); k++)
                for (char d = '0'; d <= '9'; d++) {
                    String x = s.substring(0, k) + d + s.substring(k);
                    if (r.enBase(x)) dudas.agregar(x);
                }
            dudas.estricto = true;
        }
        if (sobran < 0 || sobran > (porForma ? 3 : 2)) return null;    // falta un dígito o es otro número (NSS, teléfono)
        // Una letra tomada por el número al que se parece (un 0 con la raya encima leído «G» vale 6) sólo vale si así
        // el ID está en la base; con la base y sin estar en ella, no se adivina («0G41O»: 06410 por 00416): se vuelve a leer
        boolean letraDudosa = convertido && !r.ids.isEmpty();
        if (sobran == 0) {
            // Una raya que completa los dígitos ocupa el lugar de un número que no se leyó: no es el ID.
            // Un «|» puede ser eso: sólo vale si está en la base. En los dos casos el nombre puede confirmarlo.
            boolean duda = porForma || (palo.contains(true) && !r.enBase(s)) || (letraDudosa && !r.enBase(s));
            // La raya (delgada, o «|») ocupa el lugar de un número: puede ser cualquier dígito ahí. Con los nombres de
            // la base, lo dice el nombre (si con «1» está en la base, sin nombre ya no se da por bueno: en una base
            // con casi todos los números, el de al lado es otra persona); sin ellos, como antes.
            if (conNombres && (porForma || palo.contains(true))) {
                if (!duda) dudas.agregar(s);
                for (int k = 0; k < s.length(); k++) if (porForma ? raya[k] : palo.get(k)) conCualquierDigito(s, k, r, dudas);
            }
            return duda ? null : s;
        }
        for (int k = 0; k < s.length(); k++) {
            if (costo.get(k) == 0) continue;
            if (porForma && caja.get(k) != null) { costo.set(k, raya[k] ? RAYA_POR_FORMA : UNO_POR_FORMA); continue; }
            // Sin la forma: la raya cae pegada a un número; un «1» junto a otro «1» («0|1287» → «011287») o al
            // final, pegado al último número («01287|» → «012871»), es más probablemente la raya que uno suelto.
            boolean pegado = (k > 0 && costo.get(k - 1) > 0) || (k + 1 < s.length() && costo.get(k + 1) > 0);
            if (pegado || k == s.length() - 1) costo.set(k, Math.min(costo.get(k), 4));
        }
        List<Integer> quitables = new ArrayList<>();
        for (int k = 0; k < s.length(); k++) if (costo.get(k) > 0) quitables.add(k);
        Map<String, Integer> opciones = new HashMap<>();        // número posible → lo menos que cuesta llegar a él
        quitar(s, costo, raya, quitables, 0, sobran, new ArrayList<>(), opciones);
        String elegido = elegirOpcion(opciones, r, dudas);
        return elegido != null && letraDudosa && !r.enBase(elegido) ? null : elegido;
    }

    /**
     * Cuáles caracteres son la raya por su forma: los que se leyeron como «1», «|», «I» o «l» y miden menos de
     * la mitad de ancho que los otros números de la misma lectura (un «1» impreso mide cerca de ¾ de un «0»).
     * Si el reconocimiento no dio las cajas, o ninguno es tan delgado, todos en false: se decide por el texto.
     */
    static boolean[] rayasPorForma(List<Integer> costo, List<Simbolo> caja) {
        boolean[] raya = new boolean[costo.size()];
        List<Integer> anchos = new ArrayList<>();
        for (int k = 0; k < costo.size(); k++)
            if (costo.get(k) == 0 && caja.get(k) != null) anchos.add(caja.get(k).ancho());
        if (anchos.isEmpty()) return raya;
        Collections.sort(anchos);
        int ref = anchos.get(anchos.size() / 2);
        if (ref <= 0) return raya;
        for (int k = 0; k < costo.size(); k++)
            raya[k] = costo.get(k) > 0 && caja.get(k) != null && caja.get(k).ancho() * 100 <= ref * 45;
        return raya;
    }

    /**
     * Los dígitos de lo que encontró un patrón (de «ini» a «fin» en el texto), sin la raya de la impresora: lo que no es un
     * dígito («|», «I», «l», «!», espacios) se quita, y un «1» que mide menos de la mitad de ancho que los otros números de
     * la lectura también (es la raya por su forma; un «1» impreso mide cerca de ¾). Sin las cajas, los «1» se quedan y
     * decide la página. Así se lee la credencial temporal («ATC-003» con una raya leída «1» entre los ceros).
     */
    static String digitosSinRayas(String t, List<Simbolo> cajas, int ini, int fin) {
        List<Integer> anchos = new ArrayList<>();
        for (int i = ini; i < fin; i++) {
            char ch = t.charAt(i);
            if (ch >= '0' && ch <= '9' && ch != '1' && cajas.get(i) != null) anchos.add(cajas.get(i).ancho());
        }
        int ref = 0;
        if (!anchos.isEmpty()) { Collections.sort(anchos); ref = anchos.get(anchos.size() / 2); }
        StringBuilder s = new StringBuilder();
        for (int i = ini; i < fin; i++) {
            char ch = t.charAt(i);
            if (ch < '0' || ch > '9') continue;
            if (ch == '1' && ref > 0 && cajas.get(i) != null && cajas.get(i).ancho() * 100 <= ref * 45) continue;   // la raya
            s.append(ch);
        }
        return s.toString();
    }

    /** Todas las formas de quitar «faltan» caracteres de «quitables» (a partir del lugar «desde»), con su costo. */
    private static void quitar(String s, List<Integer> costo, boolean[] raya, List<Integer> quitables, int desde,
                               int faltan, List<Integer> elegidos, Map<String, Integer> opciones) {
        if (faltan == 0) {
            // Una raya delgada (por su forma) que se queda como número ocupa el lugar de un número que no se leyó: esa
            // opción no es el ID (como cuando no sobra nada). Salvo pegada a otra raya delgada que se quita (la raya
            // fundida con un «1» que el teléfono partió en dos).
            for (int k = 0; k < s.length(); k++) {
                if (!raya[k] || elegidos.contains(k)) continue;
                boolean pegada = (k > 0 && raya[k - 1] && elegidos.contains(k - 1)) || (k + 1 < s.length() && raya[k + 1] && elegidos.contains(k + 1));
                if (!pegada) return;
            }
            int c = 0;
            StringBuilder t = new StringBuilder(s);
            for (int j = elegidos.size() - 1; j >= 0; j--) {
                int k = elegidos.get(j);
                c += costo.get(k);
                // Dos rayas juntas en el mismo «11» es poco probable (las de la impresora están a más de dos números
                // una de otra), salvo que las dos se vean delgadas o sean las dos últimas: una raya pasada el
                // número puede leerse como dos caracteres («ll», «|I»)
                if (j > 0 && elegidos.get(j - 1) == k - 1 && !(raya[k] && raya[k - 1]) && k != s.length() - 1) c += JUNTOS;
                t.deleteCharAt(k);
            }
            Integer antes = opciones.get(t.toString());
            if (antes == null || c < antes) opciones.put(t.toString(), c);
            return;
        }
        for (int q = desde; q <= quitables.size() - faltan; q++) {
            elegidos.add(quitables.get(q));
            quitar(s, costo, raya, quitables, q + 1, faltan - 1, elegidos, opciones);
            elegidos.remove(elegidos.size() - 1);
        }
    }

    /**
     * La opción más barata, si cuesta al menos DUDA menos que todas las demás. Si no, entre las dudosas (las que
     * cuestan menos de DUDA más que la más barata) decide la base del personal, pero sólo si una sola está en la
     * base y es de las más baratas: si la más probable no está en la base y otra sí, puede ser alguien que
     * todavía no está en la base, y no se le confunde con otra persona. Si no: null (no se adivina; se vuelve
     * a leer o se escribe el ID). Cuando no se sabe, las dudosas quedan en «dudas» (de la más a la menos
     * probable) para desempatarlas con el nombre.
     */
    private static String elegirOpcion(Map<String, Integer> opciones, Reglas r, Dudas dudas) {
        if (opciones.isEmpty()) return null;
        int min = Integer.MAX_VALUE;
        for (int v : opciones.values()) min = Math.min(min, v);
        List<String> dudosas = new ArrayList<>();
        for (Map.Entry<String, Integer> e : opciones.entrySet()) if (e.getValue() < min + DUDA) dudosas.add(e.getKey());
        if (dudosas.size() == 1) return dudosas.get(0);
        String enBase = null;
        boolean dos = false;
        for (String x : dudosas) {
            if (!r.enBase(x)) continue;
            if (enBase != null) { dos = true; break; }          // dos personas de la base: no se sabe cuál
            enBase = x;
        }
        // Decidió la base o no se sabe: las dudosas quedan en «dudas» (de la más a la menos probable). Si decidió la
        // base, el nombre leído puede rechazarlo: alguien que todavía no está en la base no se confunde con otro.
        if (dudas != null) {
            dudosas.sort((a, b) -> opciones.get(a) != opciones.get(b).intValue() ? Integer.compare(opciones.get(a), opciones.get(b)) : a.compareTo(b));
            for (String x : dudosas) dudas.agregar(x);
            // Si alguna de las dudosas no está en la base (alguien nuevo), la verdadera puede ser ésa: estricto
            for (String x : dudosas) if (!r.enBase(x)) dudas.estricto = true;
        }
        return !dos && enBase != null && opciones.get(enBase) == min ? enBase : null;
    }

    /* ── El nombre desempata el ID ──
       La base del personal es la del cliente, con casi todos los números seguidos: si una raya deja dos números
       posibles, los dos suelen estar en la base y la base sola no decide. Pero en la credencial también se lee el
       NOMBRE: de los números posibles, el bueno es el que en la base tiene ese nombre. Así nunca se le confunde
       con otra persona: el nombre de la otra opción no coincide. */

    /** El nombre como una sola tira de letras (sin acentos, en mayúsculas, sin espacios ni signos): una raya que parte
     *  una palabra («VILLA RREAL», «JO RGE») no cambia nada. */
    static String tira(String t) {
        if (t == null) return "";
        String u = sinAcentos(t).toUpperCase(Locale.ROOT);
        StringBuilder b = new StringBuilder(u.length());                       // sólo A-Z (como replaceAll("[^A-Z]", ""))
        for (int i = 0; i < u.length(); i++) { char c = u.charAt(i); if (c >= 'A' && c <= 'Z') b.append(c); }
        return b.toString();
    }

    /** Las palabras de un nombre (sin partículas): para saber que se leyó más de una. */
    static List<String> palabrasDeNombre(String t, Reglas r) {
        List<String> out = new ArrayList<>();
        if (t == null) return out;
        for (String w : NO_AZ.split(sinAcentos(t).toUpperCase(Locale.ROOT))) {
            if (w.length() < 2 || r.particulas.contains(w)) continue;
            out.add(w);
        }
        return out;
    }

    /** Cuántas letras hay que cambiar, quitar o poner para pasar de «a» a «b» (hasta «tope»; más es tope + 1). */
    static int distancia(String a, String b, int tope) {
        if (Math.abs(a.length() - b.length()) > tope) return tope + 1;
        int[] prev = new int[b.length() + 1], cur = new int[b.length() + 1];
        for (int j = 0; j <= b.length(); j++) prev[j] = j;
        for (int i = 1; i <= a.length(); i++) {
            cur[0] = i;
            int min = cur[0];
            for (int j = 1; j <= b.length(); j++) {
                cur[j] = Math.min(Math.min(cur[j - 1] + 1, prev[j] + 1), prev[j - 1] + (a.charAt(i - 1) == b.charAt(j - 1) ? 0 : 1));
                min = Math.min(min, cur[j]);
            }
            if (min > tope) return tope + 1;
            int[] x = prev; prev = cur; cur = x;
        }
        return Math.min(prev[b.length()], tope + 1);
    }

    /** Cuánto hay que cambiar para encontrar «corta» dentro de «larga» (en cualquier lugar: al principio, como el
     *  primer renglón del nombre; al final, como los apellidos), hasta «tope». */
    static int distanciaDentro(String corta, String larga, int tope) {
        int[] prev = new int[larga.length() + 1], cur = new int[larga.length() + 1];   // empezar en cualquier lugar: 0
        for (int i = 1; i <= corta.length(); i++) {
            cur[0] = i;
            for (int j = 1; j <= larga.length(); j++)
                cur[j] = Math.min(Math.min(cur[j - 1] + 1, prev[j] + 1), prev[j - 1] + (corta.charAt(i - 1) == larga.charAt(j - 1) ? 0 : 1));
            int[] x = prev; prev = cur; cur = x;
        }
        int min = Integer.MAX_VALUE;
        for (int v : prev) min = Math.min(min, v);                                     // terminar en cualquier lugar
        return Math.min(min, tope + 1);
    }

    /** ¿Lo leído puede ser (todo o parte de) ese nombre de la base? Con hasta 2 letras distintas, o una de cada 4 en
     *  los largos: las rayas también parten el nombre y meten o quitan letras («LAURIA SOIA» por «LAURA SOFIA»). El
     *  nombre de otra persona difiere en mucho más. */
    static boolean cabeEn(String leido, String base) {
        String a = tira(leido);
        if (a.isEmpty() || base == null) return true;
        String corta = a.length() <= base.length() ? a : base, larga = a.length() <= base.length() ? base : a;
        int tol = Math.max(2, corta.length() / 4);
        return distanciaDentro(corta, larga, tol) <= tol;
    }

    static boolean cabeEnAlguno(String leido, List<String> tiras) {
        for (String b : tiras) if (cabeEn(leido, b)) return true;
        return false;
    }

    /** ¿Lo leído es el nombre de ese ID (para confirmarlo)? Completo, cabe en el suyo y trae al menos 60 % de sus letras
     *  (no basta un primer renglón suelto, que puede ser el de otra persona). */
    static boolean esSuNombre(String leido, String clave, Reglas r) {
        if (!nombreCompleto(leido, r)) return false;
        int n = tira(leido).length();
        for (String b : r.tirasDe(clave)) if (n * 10 >= b.length() * 6 && cabeEn(leido, b)) return true;
        return false;
    }

    /** El nombre leído completo y legible: dos palabras o más y una tira de 8 letras o más. */
    private static boolean nombreCompleto(String nombre, Reglas r) {
        return nombre != null && palabrasDeNombre(nombre, r).size() >= 2 && tira(nombre).length() >= 8;
    }

    /**
     * De los números posibles del ID, el que en la base tiene el nombre que se leyó, o null si no se puede saber.
     * Se compara el nombre COMPLETO como tira de letras (un nombre a medias, como sólo el primer renglón, no decide):
     * el de esa opción debe ser casi igual (hasta 1 letra distinta; 2 en los largos) y el de las demás opciones
     * debe diferir al menos 2 letras más. «estricto» (la persona verdadera podría no estar entre las opciones):
     * el nombre debe ser exactamente el de esa opción y el de nadie más en toda la base.
     */
    static String porNombre(List<String> opciones, String nombre, Reglas r, boolean estricto) {
        if (opciones == null || opciones.isEmpty() || r.nombres.isEmpty() || !nombreCompleto(nombre, r)) return null;
        String t = tira(nombre), tIL = sinIL(t);
        int tol = estricto ? 0 : (t.length() >= 16 ? 2 : 1);
        String mejor = null; int d1 = Integer.MAX_VALUE, d2 = Integer.MAX_VALUE;
        for (String o : opciones) {
            List<String> bs = r.tirasDe(sinCeros(o));
            if (bs.isEmpty()) continue;
            int d = Integer.MAX_VALUE;
            for (String b : bs) d = Math.min(d, distanciaBase(t, tIL, b, tol + 3, r));
            if (d < d1) { d2 = d1; d1 = d; mejor = o; }
            else if (d < d2) d2 = d;
        }
        if (mejor == null || d1 > tol || d2 < d1 + 2) return null;
        // Nadie más de TODA la base (aunque no esté entre las opciones) puede llamarse igual o casi igual: la persona
        // verdadera podría ser ésa si la raya dejó su número fuera de las opciones (homónimos)
        String suya = sinCeros(mejor);
        for (Map.Entry<String, String> e : r.nombres.entrySet())
            if (!e.getKey().equals(suya) && distanciaBase(t, tIL, e.getValue(), d1, r) <= d1) return null;
        for (Map.Entry<String, String> e : r.nombresAlt.entrySet())
            if (!e.getKey().equals(suya) && distanciaBase(t, tIL, e.getValue(), d1, r) <= d1) return null;
        if (estricto) {                                                    // igual letra por letra (o sin I ni L)
            List<String> mismos = r.porTira.get(t);
            if (mismos == null) mismos = r.porTiraSinIL.get(sinIL(t));
            if (mismos == null || mismos.size() != 1) return null;           // dos personas con ese nombre: no se sabe
        }
        return mejor;
    }

    /** Quién de la base, que no sea «clave», se llama casi exactamente así (a lo más 1 letra distinta; 2 desde 16 letras),
     *  si es uno solo en toda la base. Un nombre leído así junto con un ID es el de OTRA persona: no se confirma ese ID. */
    static String casiDeOtra(String nombre, String clave, Reglas r) {
        if (r.nombres.isEmpty() || !nombreCompleto(nombre, r)) return null;
        String t = tira(nombre), tIL = sinIL(t);
        int tol = t.length() >= 16 ? 2 : 1;
        String quien = null;
        for (Map<String, String> m : Arrays.asList(r.nombres, r.nombresAlt))
            for (Map.Entry<String, String> e : m.entrySet()) {
                if (distanciaBase(t, tIL, e.getValue(), tol, r) > tol) continue;
                if (quien != null && !quien.equals(e.getKey())) return null;        // dos personas con ese nombre: no se sabe
                quien = e.getKey();
            }
        return quien != null && !quien.equals(clave) ? quien : null;
    }

    /** Quién de la base se llama exactamente así (el nombre completo, letra por letra), si es uno solo. */
    static String quienSeLlama(String nombre, Reglas r) {
        if (r.nombres.isEmpty() || !nombreCompleto(nombre, r)) return null;
        List<String> l = r.porTira.get(tira(nombre));
        return l != null && l.size() == 1 ? l.get(0) : null;
    }

    static String sinIL(String tira) {
        StringBuilder b = new StringBuilder(tira.length());                    // como replaceAll("[IL]", "")
        for (int i = 0; i < tira.length(); i++) { char c = tira.charAt(i); if (c != 'I' && c != 'L') b.append(c); }
        return b.toString();
    }

    /** distanciaNombre(t, b, tope) contra una tira de la base, con «tIL» = sinIL(t) y la de la base ya calculadas. */
    static int distanciaBase(String t, String tIL, String b, int tope, Reglas r) {
        int d = distancia(t, b, tope);
        if (d == 0) return 0;
        String bIL = r.sinILDe.get(b);
        if (bIL == null) bIL = sinIL(b);
        return Math.min(d, distancia(tIL, bIL, tope));
    }

    /** Distancia entre dos nombres (tiras): la menor letra por letra o sin las letras I y L, que la raya de la
     *  impresora mete o borra al cruzar el nombre («JUAN» partido en «JUAII»). */
    static int distanciaNombre(String a, String b, int tope) {
        int d = distancia(a, b, tope);
        return d == 0 ? 0 : Math.min(d, distancia(sinIL(a), sinIL(b), tope));
    }

    /** Quién de la base se llama así: exactamente, o igual sin las letras I y L (que la raya mete o borra), si es uno
     *  solo en toda la base. Sólo con el nombre completo de 3 palabras o más (no un primer renglón suelto). */
    static String quienSeLlamaCasi(String nombre, Reglas r) {
        if (r.nombres.isEmpty() || !nombreCompleto(nombre, r) || palabrasDeNombre(nombre, r).size() < 3) return null;
        String t = tira(nombre);
        List<String> l = r.porTira.get(t);
        if (l != null) return l.size() == 1 ? l.get(0) : null;
        String k = sinIL(t);
        if (k.length() < 8) return null;
        List<String> m = r.porTiraSinIL.get(k);
        return m != null && m.size() == 1 ? m.get(0) : null;
    }

    /**
     * ¿Lo leído en el recuadro puede ser ese ID? Quitando caracteres que pueden ser la raya («1», «|», «I», «l») y, a
     * lo más, poniendo un dígito que no se leyó (un reflejo) o cambiando uno leído como letra o como raya («Z» por
     * el «4» cruzado). Un número bien leído distinto no es compatible.
     */
    static boolean compatible(String resto, String id) {
        StringBuilder dig = new StringBuilder();
        List<Boolean> rayaPosible = new ArrayList<>(), comoLetra = new ArrayList<>();
        for (String tok : resto.trim().split("\\s+")) {
            if (tok.isEmpty()) continue;
            if (!tok.matches(".*\\d.*") && tok.replaceAll("[^\\p{L}]", "").length() > 2) { if (dig.length() > 0) break; continue; }
            for (char ch : tok.toCharArray()) {
                char d; boolean raya = false, letra = false;
                if (ch >= '0' && ch <= '9') { d = ch; raya = ch == '1'; }
                else switch (ch) {
                    case '|': case '!': case 'I': case 'l': case 'i': d = '1'; raya = true; break;
                    case 'O': case 'o': case 'Q': case 'D': case 'C': case 'Ø': case 'ø': case '¢': d = '0'; letra = true; break;
                    case 'S': case 's': case '$': d = '5'; letra = true; break;
                    case 'B': case 'ß': d = '8'; letra = true; break;
                    case 'Z': case 'z': d = '2'; letra = true; break;
                    case 'A': d = '4'; letra = true; break;
                    case 'G': case 'b': d = '6'; letra = true; break;
                    case 'T': d = '7'; letra = true; break;
                    case 'g': case 'q': d = '9'; letra = true; break;
                    default: continue;
                }
                dig.append(d); rayaPosible.add(raya); comoLetra.add(letra);
            }
        }
        String s = dig.toString();
        if (s.length() > 9) return false;
        List<Integer> q = new ArrayList<>();
        for (int k = 0; k < s.length(); k++) if (rayaPosible.get(k)) q.add(k);
        for (int m = 0; m < (1 << q.size()); m++) {
            StringBuilder t = new StringBuilder(); List<Integer> orig = new ArrayList<>();
            for (int k = 0; k < s.length(); k++) {
                int j = q.indexOf(k);
                if (j >= 0 && (m & (1 << j)) != 0) continue;
                t.append(s.charAt(k)); orig.add(k);
            }
            String x = t.toString();
            if (x.equals(id)) return true;
            if (x.length() == id.length() - 1)
                for (int k = 0; k < id.length(); k++) if ((id.substring(0, k) + id.substring(k + 1)).equals(x)) return true;
            if (x.length() == id.length()) {
                int dif = 0, en = -1;
                for (int k = 0; k < x.length(); k++) if (x.charAt(k) != id.charAt(k)) { dif++; en = k; }
                if (dif == 1 && (comoLetra.get(orig.get(en)) || rayaPosible.get(orig.get(en)))) return true;
            }
        }
        return false;
    }

    /**
     * Lo que decidió la base (o una lectura en duda) visto con el nombre leído: el ID que dice el nombre; el mismo
     * código si el nombre no lo contradice; o null si es de otra persona: el nombre es exactamente el de otra de la
     * base, o lo leído (dos palabras o más) no cabe en el nombre de ese ID ni como su primer renglón, ni como sus
     * apellidos, ni partido por la raya (alguien que todavía no está en la base no se confunde con otro).
     */
    static String conElNombre(String codigo, Dudas d, String nombre, Reglas r) {
        String c = porNombre(d.opciones, nombre, r, d.estricto);
        if (c != null) return c;
        if (codigo == null || d.cualquierDigito) return null;        // la raya tapó un número: sólo el nombre lo dice
        String quien = quienSeLlama(nombre, r);
        if (quien != null && !quien.equals(sinCeros(codigo))) return null;
        List<String> suyos = r.tirasDe(sinCeros(codigo));
        if (!suyos.isEmpty() && nombreCompleto(nombre, r) && !cabeEnAlguno(nombre, suyos)) return null;
        return codigo;
    }

    /** Las letras de la etiqueta de un renglón, sin espacios ni signos: «N SS: 123…» → «NSS». */
    static String etiquetaJunta(String t) {
        if (t == null) return "";
        String u = sinAcentos(t).toUpperCase(Locale.ROOT);
        int fin = 0;
        while (fin < u.length() && !Character.isDigit(u.charAt(fin))) fin++;
        return u.substring(0, fin).replaceAll("[^A-Z]", "");
    }

    /* El reconocimiento confunde letras con números dentro de un número: O→0, I/l→1, S→5, B→8, Z→2.
       «ID:0O161» se separa en «ID:» y «0O161» para corregir sólo el número. */
    static String corregirDigitos(String linea) {
        String[] tok = linea.split("(?<=[\\s:])|(?=\\s)");
        StringBuilder sb = new StringBuilder();
        for (String t : tok) {
            int d = 0, l = 0;
            for (int i = 0; i < t.length(); i++) { char c = t.charAt(i); if (Character.isDigit(c)) d++; else if (Character.isLetter(c)) l++; }
            if (d >= 3 && d > l && l <= 2) {
                StringBuilder x = new StringBuilder();
                for (int i = 0; i < t.length(); i++) {
                    char c = t.charAt(i);
                    switch (c) {
                        case 'O': case 'o': case 'Q': x.append('0'); break;
                        case 'I': case 'l': case '|': case 'i': x.append('1'); break;
                        case 'S': case 's': x.append('5'); break;
                        case 'B': x.append('8'); break;
                        case 'Z': case 'z': x.append('2'); break;
                        default: x.append(c);
                    }
                }
                sb.append(x);
            } else sb.append(t);
        }
        return sb.toString();
    }

    static List<String> palabras(String t) {
        List<String> out = new ArrayList<>();
        for (String w : sinAcentos(t).toUpperCase(Locale.ROOT).split("[^A-Z0-9#.]+")) if (!w.isEmpty()) out.add(w.replaceAll("\\.+$", ""));
        return out;
    }
    private static boolean contieneAlguna(String t, Set<String> conj) {
        for (String w : palabras(t)) if (conj.contains(w) || conj.contains(w + ".")) return true;
        return t.contains("#") && conj.contains("#");
    }
    /** Trae una palabra que suele ir junto al ID, y no es la etiqueta de otro número partida («N SS» no es «N»). */
    private static boolean esClave(String t, Reglas r) {
        return contieneAlguna(t, r.claves) && !r.noCodigo.contains(etiquetaJunta(t));
    }

    /* ── Etiquetas de los campos («NOMBRE:», «EMPRESA:», «NSS:»…) ──
       En la credencial de acceso cada dato lleva su etiqueta. El reconocimiento
       puede leer etiqueta y dato en un solo renglón («NOMBRE: JUAN PÉREZ») o
       en dos renglones a la misma altura: se juntan por su posición. */
    static final Set<String> ETIQUETAS = Reglas.conjunto(
        "NOMBRE", "NOMBRES", "EMPRESA", "COMPANIA", "CONTRATISTA", "PROVEEDOR", "CARGO", "PUESTO", "AREA",
        "DEPARTAMENTO", "DEPTO", "CATEGORIA", "ESPECIALIDAD", "OFICIO", "NSS", "IMSS", "CURP", "RFC", "TIPO",
        "SANGRE", "SANGUINEO", "RH", "ALERGIAS", "ALERGIA", "DOMICILIO", "DIRECCION", "TEL", "TELEFONO", "CEL",
        "CELULAR", "EMERGENCIA", "CONTACTO", "VIGENCIA", "VENCE", "EXPEDICION", "EMISION", "FECHA", "NACIMIENTO",
        "SEXO", "NACIONALIDAD", "ID", "FOLIO", "EMPLEADO", "FICHA", "NUMERO", "CLAVE", "CODIGO", "FIRMA");
    private static final Set<String> UNIONES = Reglas.conjunto("DE", "DEL", "LA", "EL", "Y");
    /* Etiquetas de varias palabras, juntas («TIPO DE SANGRE» → «TIPODESANGRE»), para reconocerlas aunque una
       raya de la impresora las parta («T IPO DE SANGRE:», «N SS:», «E VIPRESA:», «CAR(GO:»). */
    private static final Set<String> ETIQUETAS_JUNTAS = new HashSet<>(ETIQUETAS);
    static {
        ETIQUETAS_JUNTAS.addAll(Arrays.asList("TIPODESANGRE", "FECHADENACIMIENTO", "NUMERODEEMPLEADO",
            "TELEFONODEEMERGENCIA", "CONTACTODEEMERGENCIA", "TIPODESANGRERH"));
    }
    /* Una raya entre dos letras: espacio, «|», «!», punto o apóstrofo */
    private static final String RAYA = "[\\s|!.,'`]?";
    /* «NOMBRE:», «NOMBRE(S)», «N0MBRE» (cero en vez de O) al principio del renglón; también partida por una raya
       («N OMBRE:», «NOM|BRE») o con la M leída como «VI» / «IVI» / «RN». */
    private static final Pattern ETIQUETA_NOMBRE = Pattern.compile(
        "^\\s*[|!]?\\s*N" + RAYA + "[O0]" + RAYA + "(?:M|IVI|VI|RN)" + RAYA + "B" + RAYA + "R" + RAYA
            + "E(?:\\(S\\)|S)?(?!\\p{L})\\s*[:;.\\-]*\\s*", Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);

    /** Si el renglón empieza con la etiqueta «NOMBRE», lo que trae después (puede ser ""); si no, null. */
    static String despuesDeNombre(String t) {
        if (t == null) return null;
        Matcher m = ETIQUETA_NOMBRE.matcher(t);
        return m.find() ? t.substring(m.end()).trim() : null;
    }

    /** «EMPRESA:», «TIPO DE SANGRE:», «NSS», «ID:»: un renglón que sólo trae el nombre de un campo. */
    static boolean esEtiqueta(String t) {
        String u = sinAcentos(t == null ? "" : t).toUpperCase(Locale.ROOT).replace("(S)", "S")
                .replaceAll("(?<=[A-Z])0|0(?=[A-Z])", "O").replaceAll("(?<=[A-Z])[1|]|[1|](?=[A-Z])", "I")
                .replaceAll("[\\s:;.\\-]+$", "").trim();
        if (u.isEmpty()) return false;
        String[] w = u.split("[\\s:;.]+");
        boolean alguna = false, todas = w.length <= 4;
        for (String x : w) {
            if (!todas) break;
            if (ETIQUETAS.contains(x)) alguna = true;
            else if (!UNIONES.contains(x)) todas = false;
        }
        if (todas && alguna) return true;
        // Partida por una raya: se juntan las letras y se compara («N SS» → «NSS», «E VIPRESA» → «EMPRESA»)
        String v = sinAcentos(t).toUpperCase(Locale.ROOT).replace("(S)", "S").replaceAll("[|!]", "")
                .replaceAll("(?<=[A-Z])0|0(?=[A-Z])", "O").replaceAll("(?<=[A-Z])1|1(?=[A-Z])", "I");
        if (v.matches(".*\\d.*")) return false;
        String junta = v.replaceAll("[^A-Z]", "");
        if (junta.length() < 2 || junta.length() > 24) return false;
        for (String x : new String[] { junta, junta.replace("IVI", "M").replace("VI", "M").replace("RN", "M") }) {
            if (ETIQUETAS_JUNTAS.contains(x)) return true;
            if (x.length() >= 6) for (String e : ETIQUETAS_JUNTAS) if (e.length() >= 6 && casiIgual(x, e)) return true;
        }
        return false;
    }

    /** Iguales salvo por una letra de más, de menos o cambiada («ALEFRGIAS» ≈ «ALERGIAS»). */
    static boolean casiIgual(String a, String b) {
        if (Math.abs(a.length() - b.length()) > 1) return false;
        int i = 0, j = 0, dif = 0;
        while (i < a.length() && j < b.length()) {
            if (a.charAt(i) == b.charAt(j)) { i++; j++; continue; }
            if (++dif > 1) return false;
            if (a.length() > b.length()) i++;
            else if (a.length() < b.length()) j++;
            else { i++; j++; }
        }
        return dif + (a.length() - i) + (b.length() - j) <= 1;
    }

    private static float centro(Linea l) { return l.arriba + l.alto / 2f; }

    /** Dos renglones a la misma altura (una etiqueta y su dato leídos por separado). */
    static boolean mismaFila(Linea a, Linea b) {
        return a != b && Math.abs(centro(a) - centro(b)) < 0.5f * Math.max(a.alto, b.alto);
    }

    /** Lo que se leyó a la izquierda en la misma fila: normalmente la etiqueta del dato. */
    private static String aLaIzquierda(List<Linea> orden, Linea x) {
        List<Linea> izq = new ArrayList<>();
        for (Linea y : orden) if (mismaFila(x, y) && y.izquierda < x.izquierda) izq.add(y);
        izq.sort((a, b) -> Integer.compare(a.izquierda, b.izquierda));            // en orden de lectura: «N SS:» y luego «12345»
        StringBuilder sb = new StringBuilder();
        for (Linea y : izq) sb.append(y.texto).append(' ');
        return sb.toString().trim();
    }

    /** El dato de otro campo: a la derecha de una etiqueta que no es «NOMBRE» (EMPRESA:, CARGO:, NSS:…). */
    private static boolean datoDeOtroCampo(List<Linea> orden, Linea x) {
        for (Linea y : orden)
            if (mismaFila(x, y) && y.izquierda < x.izquierda && esEtiqueta(y.texto) && despuesDeNombre(y.texto) == null) return true;
        return false;
    }

    /** El renglón de la fila de abajo más cercano a «xValor» (por si en esa fila hay más de uno). */
    private static Linea abajoDe(List<Linea> orden, Linea x, float xValor) {
        Linea primero = null;
        for (Linea y : orden)
            if (y != x && !mismaFila(x, y) && centro(y) > centro(x) && (primero == null || y.arriba < primero.arriba)) primero = y;
        if (primero == null) return null;
        Linea mejor = primero;
        for (Linea y : orden)
            if (y != primero && mismaFila(primero, y) && centro(y) > centro(x)
                    && Math.abs(y.izquierda - xValor) < Math.abs(mejor.izquierda - xValor)) mejor = y;
        return mejor;
    }

    private static final class Candidato {
        final String nombre; final int puntaje;
        Candidato(String nombre, int puntaje) { this.nombre = nombre; this.puntaje = puntaje; }
    }

    /**
     * El nombre que sigue a la etiqueta «NOMBRE»: en el mismo renglón, a la derecha en la misma fila o, si
     * no hay, en el renglón de abajo. Si el nombre continúa en el renglón de abajo, alineado con él y sin
     * otra etiqueta en esa fila, se junta: «NOMBRE: RAMIRO ESTEBAN» / «VILLARREAL DUARTE».
     */
    private static Candidato nombrePorEtiqueta(List<Linea> orden, Linea et, String resto, Reglas r, int altoMax) {
        Linea valor = null;
        String v;
        float xValor;
        boolean mismoRenglon = !resto.isEmpty();
        if (mismoRenglon) {
            valor = et; v = resto;
            String completo = et.texto.trim();
            xValor = et.ancho > 0
                    ? et.izquierda + et.ancho * (completo.length() - resto.length()) / (float) Math.max(1, completo.length())
                    : et.izquierda + et.alto;
        } else {
            for (Linea y : orden)                                         // a la derecha, en la misma fila
                if (mismaFila(et, y) && y.izquierda > et.izquierda && !esEtiqueta(y.texto)
                        && (valor == null || y.izquierda < valor.izquierda)) valor = y;
            if (valor == null) {                                          // abajo de la etiqueta
                Linea y = abajoDe(orden, et, et.izquierda);
                if (y != null && !esEtiqueta(y.texto)
                        && y.arriba - (et.arriba + et.alto) <= 2f * Math.max(et.alto, y.alto)) valor = y;
            }
            if (valor == null) return null;
            v = valor.texto.trim();
            xValor = valor.izquierda;
        }
        String uno = nombreValido(v, r), dos = null;
        Linea sig = abajoDe(orden, valor, xValor);
        if (sig != null && renglonDeNombre(sig.texto) && !esEtiqueta(sig.texto) && !datoDeOtroCampo(orden, sig)
                && despuesDeNombre(sig.texto) == null) {
            int alto = Math.max(valor.alto, sig.alto);
            boolean cerca = sig.arriba - (valor.arriba + valor.alto) <= 1.2f * alto;
            boolean parecido = Math.abs(valor.alto - sig.alto) <= 0.35f * alto;
            boolean alineado = Math.abs(sig.izquierda - xValor) < 2.5f * alto;
            if (cerca && parecido && alineado) {
                dos = nombreValido(v + " " + sig.texto.trim(), r);
                if (dos != null && dos.split(" ").length > 6) dos = null;
            }
        }
        String nombre = dos != null ? dos : uno;
        if (nombre == null) return null;
        int p = Math.round(40f * valor.alto / altoMax) + 40;
        if (v.equals(v.toUpperCase(Locale.ROOT))) p += 6;
        if (nombre.split(" ").length >= 3) p += 6;
        return new Candidato(nombre, p);
    }

    /** Analiza los renglones de UNA imagen. */
    public static Lectura analizar(List<Linea> lineas, Reglas r) {
        if (lineas == null || lineas.isEmpty()) return new Lectura(null, null, 0);
        List<Linea> orden = new ArrayList<>(lineas);
        orden.sort((a, b) -> a.arriba != b.arriba ? Integer.compare(a.arriba, b.arriba) : Integer.compare(a.izquierda, b.izquierda));
        int altoMax = 1;
        for (Linea l : orden) altoMax = Math.max(altoMax, l.alto);
        // Con el recorte del recuadro azul (RecuadroId), el ID sale SÓLO de sus renglones: nada de fuera del recuadro
        // (un pedazo del NSS, el cargo) puede ser el ID. Los demás renglones sólo dan el nombre.
        List<Linea> paraId = new ArrayList<>();
        for (Linea l : orden) if (l.recuadro) paraId.add(l);
        boolean conRecuadro = !paraId.isEmpty();
        if (!conRecuadro) paraId = orden;
        // Sin el recorte: en la credencial el recuadro del ID está ARRIBA del nombre; lo que se lea debajo de la
        // etiqueta «NOMBRE» (el NSS, el cargo) no es el ID
        float yNombre = Float.MAX_VALUE;
        for (Linea l : orden) if (despuesDeNombre(l.texto) != null) yNombre = Math.min(yNombre, centro(l));

        // ── Código ──
        // Dígitos exactos del ID: «longitud» o, si no se dio, los de la credencial («digitosId»)
        int objetivo = r.longitud > 0 ? r.longitud : (r.patron == null ? r.digitosId : 0);
        String mejorCodigo = null; int mejorPuntaje = Integer.MIN_VALUE;
        // 1) El renglón del ID: «ID:» y todo lo leído a su derecha en esa fila (el número puede venir en pedazos)
        Set<Linea> filaDelId = new HashSet<>();
        String enRecuadro = null;
        Dudas opcionesId = null;                              // si el ID quedó en duda: los números que puede ser
        Map<String, Dudas> porLaBase = new HashMap<>();       // ID que decidió la base entre varios → esas opciones
        if (r.patron == null) {
            for (Linea l : paraId) {
                if (filaDelId.contains(l)) continue;
                Matcher et = ETIQUETA_ID.matcher(l.texto);
                if (!et.find()) continue;
                StringBuilder resto = new StringBuilder(l.texto.substring(et.end()));
                List<Simbolo> cajas = new ArrayList<>(l.cajas().subList(et.end(), l.texto.length()));
                List<Linea> derecha = new ArrayList<>();
                for (Linea y : paraId) if (mismaFila(l, y) && y.izquierda > l.izquierda) derecha.add(y);
                derecha.sort((a, b) -> Integer.compare(a.izquierda, b.izquierda));
                for (Linea y : derecha) {
                    resto.append(' ').append(y.texto);
                    cajas.add(null);
                    cajas.addAll(y.cajas());
                }
                filaDelId.add(l);
                filaDelId.addAll(derecha);
                if (enRecuadro == null && resto.toString().matches(".*\\d.*")) enRecuadro = resto.toString().trim();
                Dudas dudas = new Dudas();
                String c = codigoDelId(resto.toString(), cajas, objetivo, r, dudas);
                if (c == null) { if (opcionesId == null && !dudas.opciones.isEmpty()) opcionesId = dudas; continue; }
                if (!dudas.opciones.isEmpty()) porLaBase.put(c, dudas);
                int n = c.length();
                if (objetivo > 0 ? n != objetivo : (n < r.minDigitos || n > r.maxDigitos)) continue;
                int p = 52 + Math.round(10f * l.alto / altoMax) + (objetivo > 0 ? 10 : 0) + (r.enBase(c) ? 15 : 0);
                if (p > mejorPuntaje) { mejorPuntaje = p; mejorCodigo = c; }
            }
        }
        // 2) Los demás renglones (el ID sin su etiqueta, o tarjetas de otro formato). Los de la fila del ID ya
        //    se vieron completos: de ahí no se toma un pedazo del número.
        for (int i = 0; i < paraId.size(); i++) {
            Linea l = paraId.get(i);
            if (filaDelId.contains(l)) continue;
            if (!conRecuadro && r.digitosId > 0 && r.longitud <= 0 && centro(l) > yNombre) continue;   // debajo de «NOMBRE»: no es el ID
            String previo = i > 0 ? paraId.get(i - 1).texto : "";
            String izq = aLaIzquierda(paraId, l);                          // «ID:» o «NSS:» leídos aparte
            String tc = r.patron != null ? l.texto : corregirDigitos(l.texto);  // «0O287» → «00287»
            List<String> cands = new ArrayList<>();
            if (r.patron != null) {
                Matcher m = r.patron.matcher(l.texto);
                List<Simbolo> cajasL = l.cajas();
                while (m.find()) {
                    int g = m.groupCount() >= 1 && m.group(1) != null ? 1 : 0;
                    cands.add(digitosSinRayas(l.texto, cajasL, m.start(g), m.end(g)));
                }
            } else {
                if (FECHA.matcher(tc).find()) continue;                                  // es una fecha
                Matcher m = GRUPO.matcher(tc);
                while (m.find()) {
                    String g = m.group(1);
                    String[] partes = g.split("[ \\-]");
                    boolean todosLargos = true;
                    for (String p : partes) if (p.length() < 3) { todosLargos = false; break; }
                    if (todosLargos) cands.add(g.replaceAll("\\D", ""));                  // «0012 3456» es un solo número
                    else for (String p : partes) cands.add(p);
                }
                // Un renglón que sólo trae el número, quizá partido por una raya («0 0287», «0|0287»), o con una etiqueta
                // corta que no se leyó bien («IO: 0 0287»): todo lo que sigue es el número
                String et = etiquetaJunta(l.texto);
                if (objetivo > 0 && et.length() <= 3 && !r.noCodigo.contains(et)) {
                    int ini = 0;
                    while (ini < l.texto.length() && !Character.isDigit(l.texto.charAt(ini))) ini++;
                    if (et.isEmpty()) ini = 0;
                    String c = codigoDelId(l.texto.substring(ini), l.cajas().subList(ini, l.texto.length()), objetivo, r);
                    if (c != null && !cands.contains(c)) cands.add(c);
                }
            }
            // NSS, teléfono, fechas…, aunque una raya parta la etiqueta («N SS:» no es «N.» de número)
            boolean noCod = contieneAlguna(l.texto, r.noCodigo) || contieneAlguna(izq, r.noCodigo)
                    || r.noCodigo.contains(etiquetaJunta(l.texto)) || r.noCodigo.contains(etiquetaJunta(izq));
            for (String c : cands) {
                int n = c.length();
                if (objetivo > 0 ? n != objetivo : (n < r.minDigitos || n > r.maxDigitos)) continue;
                int p = 10;
                boolean clave = esClave(l.texto, r)
                        || ((esClave(previo, r) || esClave(izq, r)) && soloNumero(tc, c));
                if (noCod && !clave) continue;
                if (clave) p += 30;
                if (soloNumero(tc, c)) p += 12;
                if (r.enBase(c)) p += 15;
                String up = sinAcentos(l.texto).toUpperCase(Locale.ROOT);
                if (MES.matcher(up).find()) p -= 25;
                if (n == 4 && c.matches("(19|20)\\d\\d") && !clave) p -= 20;              // parece un año
                if (n == 11 && !clave && r.longitud != 11) p -= 35;                      // 11 dígitos: el NSS
                p += Math.round(10f * l.alto / altoMax);
                if (r.longitud > 0 || r.patron != null) p += 10;
                if (p > mejorPuntaje) { mejorPuntaje = p; mejorCodigo = c; }
            }
        }
        if (mejorCodigo != null && mejorPuntaje < 0) mejorCodigo = null;

        // ── Nombre ──
        String mejorNombre = null; int mejorN = Integer.MIN_VALUE;
        for (Linea l : orden) {
            String resto = despuesDeNombre(l.texto);
            if (resto != null) {                                              // etiqueta «NOMBRE»
                Candidato c = nombrePorEtiqueta(orden, l, resto, r, altoMax);
                if (c != null && c.puntaje > mejorN) { mejorN = c.puntaje; mejorNombre = c.nombre; }
                continue;
            }
            if (esEtiqueta(l.texto) || datoDeOtroCampo(orden, l)) continue;   // EMPRESA:, CARGO: y lo que traen
            String t = l.texto.trim();
            String limpio = nombreValido(t, r);
            if (limpio == null) continue;
            int p = Math.round(40f * l.alto / altoMax);
            if (t.equals(t.toUpperCase(Locale.ROOT))) p += 6;
            if (limpio.split(" ").length >= 3) p += 6;
            if (p > mejorN) { mejorN = p; mejorNombre = limpio; }
        }
        // Nombre en dos renglones sin etiqueta: «JUAN CARLOS» / «PÉREZ LÓPEZ» (mismo tamaño, uno debajo del otro)
        for (int i = 0; i + 1 < orden.size(); i++) {
            Linea a = orden.get(i), b = orden.get(i + 1);
            if (!renglonDeNombre(a.texto) || !renglonDeNombre(b.texto)) continue;
            if (esEtiqueta(a.texto) || esEtiqueta(b.texto) || datoDeOtroCampo(orden, a) || datoDeOtroCampo(orden, b)) continue;
            if (despuesDeNombre(a.texto) != null || despuesDeNombre(b.texto) != null) continue;
            int alto = Math.max(a.alto, b.alto);
            if (Math.abs(a.alto - b.alto) > 0.3f * alto) continue;                      // otra letra: no es el mismo nombre
            if (b.arriba - (a.arriba + a.alto) > 1.5f * alto) continue;                // muy separados
            boolean alineados = Math.abs(a.izquierda - b.izquierda) < 2 * alto
                    || (a.ancho > 0 && b.ancho > 0 && Math.abs((a.izquierda + a.ancho / 2) - (b.izquierda + b.ancho / 2)) < 2 * alto);
            if (!alineados) continue;
            String limpio = nombreValido(a.texto.trim() + " " + b.texto.trim(), r);
            if (limpio == null || limpio.split(" ").length > 5) continue;
            int p = Math.round(40f * (a.alto + b.alto) / 2f / altoMax) + 8;
            if ((a.texto + b.texto).equals((a.texto + b.texto).toUpperCase(Locale.ROOT))) p += 6;
            if (p > mejorN) { mejorN = p; mejorNombre = limpio; }
        }
        // El nombre completo es exactamente el de una sola persona de la base (las credenciales se imprimen desde ella):
        // si lo leído en el recuadro puede ser su ID, es ella; si lo leído es el ID de otra persona, no se adivina.
        if (!r.nombres.isEmpty() && objetivo > 0 && enRecuadro != null && mejorNombre != null) {
            String q = quienSeLlamaCasi(mejorNombre, r);
            if (q != null && q.length() <= objetivo) {
                StringBuilder qid = new StringBuilder(q);
                while (qid.length() < objetivo) qid.insert(0, '0');
                Dudas dd = mejorCodigo != null && porLaBase.get(mejorCodigo) != null ? porLaBase.get(mejorCodigo) : opcionesId;
                // Un número leído limpio (sólo sus 5 dígitos, sin raya ni letras) que no está en la base puede ser alguien
                // nuevo que se llama igual: no se cambia por el del nombre
                boolean limpio = mejorCodigo != null && porLaBase.get(mejorCodigo) == null
                        && enRecuadro.replaceAll("\\s", "").matches("\\d{" + objetivo + "}");
                if (limpio && !sinCeros(mejorCodigo).equals(q) && !r.enBase(mejorCodigo))
                    return new Lectura(null, mejorNombre, 0, enRecuadro, dd);
                if (compatible(enRecuadro, qid.toString()))
                    return new Lectura(qid.toString(), mejorNombre, qid.toString().equals(mejorCodigo) ? mejorPuntaje : 60, enRecuadro, dd);
                // Lo leído es el ID de otra persona de la base: no se adivina. (Si no está en la base, puede ser alguien
                // nuevo que se llama igual: se queda como se leyó y la caseta avisa que no está en la base.)
                if (mejorCodigo != null && !sinCeros(mejorCodigo).equals(q) && r.enBase(mejorCodigo))
                    return new Lectura(null, mejorNombre, 0, enRecuadro, dd);
            }
        }
        // La base decidió entre varios números: el nombre leído completo lo confirma, lo cambia por otra opción
        // o, si es exactamente el de otra persona de la base, lo rechaza. Sin nombre en esta imagen, el código va
        // con sus opciones para que el Estabilizador lo revise con el nombre de las otras imágenes.
        Dudas decidio = mejorCodigo == null ? null : porLaBase.get(mejorCodigo);
        if (decidio != null && !r.nombres.isEmpty()) {
            if (mejorNombre == null)
                return decidio.cualquierDigito ? new Lectura(null, null, 0, enRecuadro, decidio)   // falta el nombre
                                               : new Lectura(mejorCodigo, null, mejorPuntaje, enRecuadro, decidio);
            String c = conElNombre(mejorCodigo, decidio, mejorNombre, r);
            if (c == null) return new Lectura(null, mejorNombre, 0, enRecuadro, decidio);
            return new Lectura(c, mejorNombre, c.equals(mejorCodigo) ? mejorPuntaje : 60, enRecuadro);
        }
        // El ID quedó en duda: lo desempata el nombre de esta misma imagen (si no se leyó, el Estabilizador lo
        // intenta con el que se haya leído en otras)
        if (mejorCodigo == null && opcionesId != null) {
            String c = porNombre(opcionesId.opciones, mejorNombre, r, opcionesId.estricto);
            if (c != null) return new Lectura(c, mejorNombre, 60, enRecuadro, opcionesId);   // con su duda: la huella
            return new Lectura(null, mejorNombre, 0, enRecuadro, opcionesId);
        }
        return new Lectura(mejorCodigo, mejorNombre, mejorCodigo == null ? 0 : mejorPuntaje, enRecuadro);
    }

    /* En una palabra que es casi toda letras, el reconocimiento a veces pone un número: «C0RONA», «MARR0QUIN».
       Un número suelto («12», «00287») no se toca: así un renglón con números sigue sin ser nombre. */
    static String corregirLetras(String t) {
        if (t == null) return "";
        StringBuilder sb = new StringBuilder();
        for (String w : CORTE_ESPACIOS.split(t)) {
            int d = 0, l = 0;
            for (int i = 0; i < w.length(); i++) { char c = w.charAt(i); if (Character.isDigit(c)) d++; else if (Character.isLetter(c)) l++; }
            if (d > 0 && l >= 3 && l >= 2 * d) {
                StringBuilder x = new StringBuilder();
                for (int i = 0; i < w.length(); i++) {
                    char c = w.charAt(i);
                    switch (c) {
                        case '0': x.append('O'); break;
                        case '1': x.append('I'); break;
                        case '5': x.append('S'); break;
                        case '8': x.append('B'); break;
                        default: x.append(c);
                    }
                }
                sb.append(x);
            } else sb.append(w);
        }
        return sb.toString();
    }

    /** Un renglón de 1 a 3 palabras, sólo letras: puede ser parte de un nombre partido en dos. */
    private static boolean renglonDeNombre(String t) {
        String x = corregirLetras(t).trim();
        x = x.replace(',', ' ').trim();                                     // «DUARTE, RAMIRO»: la coma no estorba
        if (x.isEmpty() || x.matches(".*\\d.*") || x.contains(":")) return false;
        String[] w = x.split("\\s+");
        if (w.length > 3) return false;
        for (String p : w) if (!p.matches("[\\p{L}][\\p{L}'.\\-]*")) return false;
        return true;
    }

    private static boolean soloNumero(String linea, String codigo) {
        int dig = 0, otros = 0;
        for (int i = 0; i < linea.length(); i++) {
            char c = linea.charAt(i);
            if (Character.isDigit(c)) dig++; else if (Character.isLetter(c)) otros++;
        }
        return dig >= codigo.length() && otros <= 2;
    }

    /** Regresa el nombre limpio («Juan Pérez López») o null si el renglón no parece un nombre. */
    static String nombreValido(String t, Reglas r) {
        if (t == null) return null;
        t = corregirLetras(ESPACIOS.matcher(SIGNOS_NOMBRE.matcher(t).replaceAll(" ")).replaceAll(" ").trim());
        if (t.isEmpty()) return null;
        for (int i = 0; i < t.length(); i++) { char ch = t.charAt(i); if (ch >= '0' && ch <= '9') return null; }   // trae números
        Matcher m = PALABRA.matcher(t);
        List<String> pal = new ArrayList<>();
        int letras = 0, fuera = 0;
        while (m.find()) { pal.add(m.group()); letras += NO_LETRA.matcher(m.group()).replaceAll("").length(); }
        for (String w : pal) fuera += w.length();
        int sinEspacios = t.replace(" ", "").length();
        if (sinEspacios - fuera > 1) return null;                     // trae símbolos raros
        if (pal.size() < 2 || pal.size() > 6 || letras < 6) return null;
        int importantes = 0;
        for (String w : pal) {
            String u = PUNTOS_NOMBRE.matcher(sinAcentos(w).toUpperCase(Locale.ROOT)).replaceAll("");
            if (r.particulas.contains(u)) continue;
            if (r.noNombre.contains(u) || r.noNombre.contains(u + ".")) return null;
            if (u.length() < 2) return null;
            importantes++;
        }
        if (importantes < 2) return null;
        // Nombre propio: cada palabra con mayúscula inicial (las partículas en minúscula)
        StringBuilder sb = new StringBuilder();
        for (String w : pal) {
            String u = PUNTOS_NOMBRE.matcher(sinAcentos(w).toUpperCase(Locale.ROOT)).replaceAll("");
            String x = w.toLowerCase(ES_MX);
            if (!r.particulas.contains(u) || sb.length() == 0) x = Character.toUpperCase(x.charAt(0)) + x.substring(1);
            if (sb.length() > 0) sb.append(' ');
            sb.append(x);
        }
        return sb.toString();
    }

    /**
     * Junta varias imágenes seguidas: un código se da por bueno cuando aparece
     * igual en «necesarias» de las últimas «ventana» lecturas. El nombre es el
     * que más veces se leyó junto con ese código.
     */
    public static final class Estabilizador {
        private final int necesarias, ventana;
        private final Deque<String> ultimas = new ArrayDeque<>();
        private final Map<String, Map<String, Integer>> nombres = new HashMap<>();
        private final Map<String, Integer> nombresSueltos = new HashMap<>();   // nombres leídos aunque no saliera el código
        private final Reglas reglas;                                            // con los nombres de la base: desempata el ID
        /* El nombre de las últimas imágenes junto con lo que esa imagen leyó del ID (su «huella»: las opciones en
           duda o el código). Para revisar un ID con el nombre de OTRA imagen, esa imagen debe haber leído el mismo
           número en duda (la misma credencial): así, en la lectura continua, el nombre de la persona anterior no
           decide el ID de la siguiente. */
        private final Deque<String[]> nombresRecientes = new ArrayDeque<>();
        /* El nombre NUNCA frena el ID (pedido del usuario: el lector se centra en el ID; el nombre lo da la base). Lo
           que se lee del nombre viaja como evidencia (nombreConfirma, nombreAjeno) y el servidor decide con su base.
           Sólo se le dan a la cámara unas lecturas más cuando conviene (no bloquea): */
        /** Lecturas iguales de más para un ID de la base sin haber leído su nombre: ninguna. */
        static final int SIN_NOMBRE_EXTRA = 0;
        /** Lecturas iguales de más cuando junto con el ID se leyó un nombre completo que no cabe en el suyo (basura como
         *  «CAEDENCIAL DE AKEESO», o la raya dejó limpio el número de otra persona): un momento más para leer bien. */
        static final int NOMBRE_AJENO_EXTRA = 2;
        /** Lecturas iguales de más para un ID que no está en la base (alguien nuevo, o un número mal leído). */
        static final int FUERA_DE_BASE_EXTRA = 2;
        /** El ID que ya junta las lecturas pero todavía no se confirma: porque el nombre leído es exactamente el de OTRA
         *  persona de la base (faltaNombre: se espera el suyo o «Escribir ID»), o porque espera las lecturas de más
         *  (esperando, con su motivo: «nombre» o «fuera»), o porque no existe (imposible: más alto que la base + 300). */
        private String faltaNombre = null, esperando = null, motivoEspera = null, imposible = null;
        public String faltaNombre() { return faltaNombre; }
        public String esperando() { return esperando; }
        public String motivoEspera() { return motivoEspera; }
        public String imposible() { return imposible; }

        private static String huella(Lectura l) {
            if (l == null) return "";
            if (!l.opciones.isEmpty()) { List<String> o = new ArrayList<>(l.opciones); Collections.sort(o); return o.toString(); }
            return l.codigo == null ? "" : l.codigo;
        }
        public Estabilizador(int necesarias, int ventana) { this(necesarias, ventana, null); }
        public Estabilizador(int necesarias, int ventana, Reglas reglas) {
            this.necesarias = Math.max(1, necesarias); this.ventana = Math.max(this.necesarias, ventana); this.reglas = reglas;
        }

        /** Agrega una lectura; regresa la confirmada o null si todavía no hay suficientes. */
        public Lectura agregar(Lectura l) {
            faltaNombre = null; esperando = null; motivoEspera = null; imposible = null;
            if (l != null && l.nombre != null) nombresSueltos.put(l.nombre, nombresSueltos.getOrDefault(l.nombre, 0) + 1);
            String h = huella(l);
            nombresRecientes.addLast(new String[] { l == null || l.nombre == null ? "" : l.nombre, h });
            while (nombresRecientes.size() > ventana) nombresRecientes.removeFirst();
            Map<String, Integer> recientes = new HashMap<>();                  // de imágenes con la misma lectura del ID
            for (String[] x : nombresRecientes)
                if (!x[0].isEmpty() && !h.isEmpty() && x[1].equals(h)) recientes.put(x[0], recientes.getOrDefault(x[0], 0) + 1);
            // ID en duda (o decidido por la base) sin nombre en esta imagen: lo revisa el nombre leído en las imágenes
            // recientes, con las mismas reglas que en una sola imagen (conElNombre)
            if (l != null && reglas != null && (l.nombre == null || l.codigo == null) && !l.opciones.isEmpty() && !recientes.isEmpty()) {
                String n = masVotado(recientes);
                String c = conElNombre(l.codigo, l.dudas(), n, reglas);
                if (c != null && !c.equals(l.codigo)) l = new Lectura(c, n, 60, l.enRecuadro);
                else if (c == null && l.codigo != null) l = new Lectura(null, null, 0, l.enRecuadro, l.dudas());
            }
            String c = l == null ? null : l.codigo;
            ultimas.addLast(c == null ? "" : c);
            while (ultimas.size() > ventana) ultimas.removeFirst();
            if (c == null) return null;
            if (l.nombre != null) {
                Map<String, Integer> m = nombres.computeIfAbsent(c, k -> new HashMap<>());
                m.put(l.nombre, m.getOrDefault(l.nombre, 0) + 1);
            }
            int veces = 0;
            for (String x : ultimas) if (x.equals(c)) veces++;
            if (veces < necesarias) return null;
            String k = sinCeros(c);
            int extra = 0;
            // Con la base: un número más alto que el último ID + 300 no existe ni puede ser de alguien nuevo (es una
            // lectura equivocada: se sigue leyendo); uno que no está en la base, unas lecturas más
            if (reglas != null && !reglas.ids.isEmpty()) {
                if (reglas.imposible(c)) { imposible = c; return null; }
                if (!reglas.enBase(c)) extra = FUERA_DE_BASE_EXTRA;
            }
            // Con los nombres de la base: una raya puede dejar limpio el número de OTRA persona («00283» leído «00128»),
            // y el nombre lo delata. Si junto con el ID se leyó EXACTAMENTE el nombre de otra persona de la base (y
            // ninguno suyo), no se confirma: se sigue leyendo o el guardia lo escribe. Si se leyó un nombre completo
            // que no cabe en el suyo (basura, casi siempre), unas lecturas más y se confirma de todos modos, marcado
            // (nombreAjeno): el nombre nunca frena el ID; el servidor lo revisa con su base.
            boolean suyo = false, ajeno = false;
            if (reglas != null && !reglas.nombres.isEmpty() && reglas.enBase(c) && !reglas.tirasDe(k).isEmpty()) {
                boolean exacto = false;
                Map<String, Integer> leidos = nombres.get(c);
                if (leidos != null) for (String n : leidos.keySet()) {
                    if (esSuNombre(n, k, reglas)) suyo = true;
                    else if (nombreCompleto(n, reglas) && !cabeEnAlguno(n, reglas.tirasDe(k))) {
                        ajeno = true;
                        if (casiDeOtra(n, k, reglas) != null) exacto = true;
                    }
                }
                if (!suyo && exacto) { faltaNombre = c; return null; }
                if (!suyo) extra = Math.max(extra, ajeno ? NOMBRE_AJENO_EXTRA : SIN_NOMBRE_EXTRA);
            }
            if (veces < necesarias + extra) {
                esperando = c;
                motivoEspera = !suyo && ajeno ? "nombre" : reglas != null && !reglas.ids.isEmpty() && !reglas.enBase(c) ? "fuera" : "nombre";
                return null;
            }
            return new Lectura(c, nombreDe(c), l.puntaje, null, null, suyo, ajeno && !suyo);
        }
        public String nombreDe(String c) {
            Map<String, Integer> m = nombres.get(c);
            return m == null ? null : masVotado(m);
        }
        /**
         * El nombre con más votos. Una lectura parcial («Juan Carlos», cuando no se alcanzó a leer el
         * segundo renglón) cuenta a favor del nombre completo que empieza igual («Juan Carlos Pérez
         * López»). En empate gana el más completo.
         */
        static String masVotado(Map<String, Integer> m) {
            String mejor = null; int mv = 0;
            for (Map.Entry<String, Integer> e : m.entrySet()) {
                String n = e.getKey(); int v = e.getValue();
                for (Map.Entry<String, Integer> o : m.entrySet()) if (esInicioDe(o.getKey(), n)) v += o.getValue();
                if (mejor == null || v > mv || (v == mv && (n.length() > mejor.length()
                        || (n.length() == mejor.length() && n.compareTo(mejor) < 0)))) { mejor = n; mv = v; }
            }
            return mejor;
        }
        private static boolean esInicioDe(String parte, String todo) {
            String a = sinAcentos(parte).toUpperCase(Locale.ROOT), b = sinAcentos(todo).toUpperCase(Locale.ROOT);
            return b.length() > a.length() && b.startsWith(a + " ");
        }
        public int vecesDe(String c) { int v = 0; for (String x : ultimas) if (x.equals(c)) v++; return v; }
        /** El nombre leído con ese código o, si nunca salieron juntos, el que más se ha leído. */
        public String nombreProbable(String c) {
            String n = nombreDe(c);
            if (n != null) return n;
            return nombresSueltos.isEmpty() ? null : masVotado(nombresSueltos);
        }
    }

    /** Para pruebas y para el registro: el texto de los renglones en orden de lectura. */
    public static String unir(List<Linea> lineas) {
        List<Linea> orden = new ArrayList<>(lineas);
        orden.sort((a, b) -> a.arriba != b.arriba ? Integer.compare(a.arriba, b.arriba) : Integer.compare(a.izquierda, b.izquierda));
        StringBuilder sb = new StringBuilder();
        for (Linea l : orden) { if (sb.length() > 0) sb.append('\n'); sb.append(l.texto); }
        return sb.toString();
    }

    static List<String> lista(String... s) { return Arrays.asList(s); }
}
