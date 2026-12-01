package mx.com.avba.caseta;

import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * El recuadro azul del ID de la credencial de acceso, encontrado por su COLOR, no por el texto.
 *
 * El ID está siempre en el mismo lugar: un recuadro azul con las puntas redondas y el texto en blanco («ID: 00287»).
 * Hasta ahora el lector leía la imagen completa y buscaba la etiqueta «ID:» en el texto; cuando la etiqueta no se
 * leía (borrosa o cruzada por una raya), cualquier número de 5 dígitos de la credencial podía pasar por el ID (un
 * pedazo del NSS). Aquí se hace al revés: primero se encuentra el recuadro por su color, se recorta, se amplía y se
 * pasa a negro sobre blanco (lo que mejor lee el reconocimiento); las rayas blancas de la impresora, que cruzan el
 * recuadro de arriba abajo y siempre caen en el mismo lugar (al 57 % y al 83 % de su ancho en las credenciales
 * reales), se encuentran como columnas claras arriba y abajo del texto y se rellenan con lo que tienen a los lados.
 * El reconocimiento se corre aparte sobre ese recorte: lo que lea ahí es el ID, y nada de fuera del recuadro lo es.
 *
 * No usa Android: recibe los píxeles (ARGB) y regresa píxeles, así se prueba en la computadora con imágenes
 * sintéticas y con fotos reales (éstas nunca van al repositorio).
 */
public final class RecuadroId {
    private RecuadroId() {}

    /** Dónde está el recuadro, en píxeles de la imagen en la que se buscó. */
    public static final class Caja {
        public final int izquierda, arriba, ancho, alto;
        public Caja(int izquierda, int arriba, int ancho, int alto) {
            this.izquierda = izquierda; this.arriba = arriba; this.ancho = Math.max(1, ancho); this.alto = Math.max(1, alto);
        }
        public int derecha() { return izquierda + ancho; }
        public int abajo() { return arriba + alto; }
        public Caja escalada(int k) { return new Caja(izquierda * k, arriba * k, ancho * k, alto * k); }
        public Caja movida(int dx, int dy) { return new Caja(izquierda + dx, arriba + dy, ancho, alto); }
        @Override public String toString() { return izquierda + "," + arriba + " " + ancho + "x" + alto; }
    }

    /** El recorte listo para el reconocimiento: gris (ARGB) con el ID en negro sobre blanco y sin las rayas. */
    public static final class Recorte {
        public final int[] pixeles;
        public final int ancho, alto;
        /** Dónde empieza el recorte en la imagen derecha (para regresar las cajas de lo leído a esa imagen). */
        public final int x0, y0;
        /** Cuántas veces se amplió. */
        public final int escala;
        /** El recuadro dentro del recorte (ya ampliado). */
        public final Caja recuadro;
        /** Las rayas que se quitaron: columnas [inicio, fin] del recorte, como fracción del ancho del recuadro en «%». */
        public final List<int[]> rayas;
        Recorte(int[] pixeles, int ancho, int alto, int x0, int y0, int escala, Caja recuadro, List<int[]> rayas) {
            this.pixeles = pixeles; this.ancho = ancho; this.alto = alto; this.x0 = x0; this.y0 = y0;
            this.escala = escala; this.recuadro = recuadro; this.rayas = rayas;
        }
        /** Una coordenada x del recorte, en la imagen derecha. */
        public int xEnImagen(int x) { return x0 + Math.round(x / (float) escala); }
        public int yEnImagen(int y) { return y0 + Math.round(y / (float) escala); }
    }

    /** Una imagen chica ya derecha (ARGB) con sus medidas. */
    public static final class Imagen {
        public final int[] px;
        public final int ancho, alto;
        Imagen(int[] px, int ancho, int alto) { this.px = px; this.ancho = ancho; this.alto = alto; }
    }

    /**
     * Los tres planos de una imagen de la cámara (YUV_420_888), para leer SÓLO los píxeles que hacen falta. Convertir
     * cada imagen completa a mapa de bits (como hacía la versión 126) llenaba la memoria de las tabletas varias veces por
     * segundo y la app dejaba de responder. Los búferes se leen por índice (sin mover su posición), con el paso de fila y
     * de píxel de cada plano (en unos teléfonos U y V vienen entrelazados: paso de píxel 2).
     */
    public static final class Yuv {
        final ByteBuffer y, u, v;
        final int ancho, alto, filaY, pixY, filaU, pixU, filaV, pixV;
        public Yuv(ByteBuffer y, int filaY, int pixY, ByteBuffer u, int filaU, int pixU, ByteBuffer v, int filaV, int pixV, int ancho, int alto) {
            this.y = y; this.u = u; this.v = v; this.ancho = ancho; this.alto = alto;
            this.filaY = filaY; this.pixY = Math.max(1, pixY); this.filaU = filaU; this.pixU = Math.max(1, pixU); this.filaV = filaV; this.pixV = Math.max(1, pixV);
        }
        /** El color (ARGB) del píxel (x, y) de la imagen tal como la da la cámara (acostada). */
        public int argb(int x, int yy) {
            int iy = yy * filaY + x * pixY, iu = (yy >> 1) * filaU + (x >> 1) * pixU, iv = (yy >> 1) * filaV + (x >> 1) * pixV;
            int Y = y.get(Math.min(iy, y.limit() - 1)) & 255;
            int U = (u.get(Math.min(iu, u.limit() - 1)) & 255) - 128, V = (v.get(Math.min(iv, v.limit() - 1)) & 255) - 128;
            // BT.601 de rango limitado (la misma conversión que usa la cámara para dar un mapa de bits)
            int c = 1192 * Math.max(0, Y - 16);
            int r = (c + 1634 * V) >> 10, g = (c - 400 * U - 833 * V) >> 10, b = (c + 2066 * U) >> 10;
            return 0xFF000000 | (clamp(r) << 16) | (clamp(g) << 8) | clamp(b);
        }
        private static int clamp(int v) { return v < 0 ? 0 : (v > 255 ? 255 : v); }
    }

    /** El píxel (x, y) de la imagen DERECHA (girada «rot» grados en el sentido del reloj), en la imagen acostada. */
    static int xAcostada(int x, int y, int rot, int ancho, int alto) {
        switch (rot) { case 90: return y; case 180: return ancho - 1 - x; case 270: return ancho - 1 - y; default: return x; }
    }
    static int yAcostada(int x, int y, int rot, int ancho, int alto) {
        switch (rot) { case 90: return alto - 1 - x; case 180: return alto - 1 - y; case 270: return x; default: return y; }
    }

    /**
     * La imagen derecha, reducida tomando un píxel de cada «paso» (para buscar el recuadro por su color). Reutiliza
     * «buf» si le cabe: así no se reserva memoria en cada imagen.
     */
    public static Imagen reducida(Yuv img, int rot, int paso, int[] buf) {
        boolean girada = rot == 90 || rot == 270;
        int wd = girada ? img.alto : img.ancho, hd = girada ? img.ancho : img.alto;
        paso = Math.max(1, paso);
        int ow = wd / paso, oh = hd / paso, medio = paso / 2;
        int[] out = buf != null && buf.length >= ow * oh ? buf : new int[ow * oh];
        for (int oy = 0; oy < oh; oy++) {
            int yy = oy * paso + medio, fila = oy * ow;
            for (int ox = 0; ox < ow; ox++) {
                int x = ox * paso + medio;
                out[fila + ox] = img.argb(xAcostada(x, yy, rot, img.ancho, img.alto), yAcostada(x, yy, rot, img.ancho, img.alto));
            }
        }
        return new Imagen(out, ow, oh);
    }

    /** Una región de la imagen derecha (x0, y0, ancho, alto) a tamaño real, ARGB. */
    public static int[] region(Yuv img, int rot, int x0, int y0, int w, int h) {
        int[] out = new int[w * h];
        for (int yy = 0; yy < h; yy++) {
            int fila = yy * w;
            for (int x = 0; x < w; x++) out[fila + x] = img.argb(xAcostada(x0 + x, y0 + yy, rot, img.ancho, img.alto), yAcostada(x0 + x, y0 + yy, rot, img.ancho, img.alto));
        }
        return out;
    }

    /** Ancho (en píxeles) al que se reduce la imagen para buscar el recuadro: basta y es rápido. */
    static final int ANCHO_BUSQUEDA = 320;
    /** Margen que se deja alrededor del recuadro al recortarlo: ancho y alto, en centésimas. */
    static final int MARGEN_ANCHO = 4, MARGEN_ALTO = 12;
    /** Alto (en píxeles) que conviene que tenga el recuadro ampliado para que el reconocimiento lo lea bien. */
    static final int ALTO_IDEAL = 140;

    /**
     * ¿Es el azul del recuadro? Se compara el azul con el rojo y el verde (no el brillo: en la caseta la luz
     * cambia): en las credenciales reales el recuadro sale cerca de (50, 85, 130). Los letreros azul marino de la
     * credencial son del mismo color: los separa la forma (ver buscar).
     */
    static boolean esAzul(int argb) {
        int r = (argb >> 16) & 255, g = (argb >> 8) & 255, b = argb & 255;
        if (b < 50 || b - r < 25 || b - g < 6) return false;
        return (b - Math.min(r, g)) * 100 >= 35 * b;                      // saturado: no es gris ni blanco azulado
    }

    /**
     * Busca el recuadro del ID en una imagen DERECHA (la credencial de pie). Regresa su caja en píxeles de esa
     * imagen, o null si no se ve. Se trabaja sobre una copia reducida; los pedazos en que una raya blanca parte el
     * recuadro se juntan; de lo azul, el recuadro es lo ancho y lleno (los letreros azul marino de arriba y de abajo
     * los cruzan rayas diagonales blancas y quedan en pedazos altos o poco llenos; la foto es cuadrada).
     */
    public static Caja buscar(int[] px, int w, int h) {
        if (px == null || w < 8 || h < 8) return null;
        int k = Math.max(1, Math.round(w / (float) ANCHO_BUSQUEDA));
        int sw = w / k, sh = h / k;
        if (sw < 8 || sh < 8) return null;
        boolean[] m = new boolean[sw * sh];
        for (int y = 0; y < sh; y++) {
            int fila = y * k * w;
            for (int x = 0; x < sw; x++) m[y * sw + x] = esAzul(px[fila + x * k]);
        }
        List<int[]> comps = componentes(m, sw, sh);                        // [area, x0, y0, x1, y1]
        List<int[]> juntas = juntarPedazos(comps);
        int[] mejor = null;
        int minAncho = Math.max(12, sw * 6 / 100);
        for (int[] c : juntas) {
            int bw = c[3] - c[1] + 1, bh = c[4] - c[2] + 1;
            if (bw < minAncho || bh < 4) continue;
            float aspecto = bw / (float) bh, lleno = c[0] / (float) (bw * bh);
            // Ancho, y lleno pero no del todo: los números blancos de dentro le quitan entre un cuarto y la mitad; una
            // franja azul lisa (una camisa, un fondo) está llena por completo y no es el recuadro
            if (aspecto < 2.5f || aspecto > 9f || lleno < 0.45f || lleno > 0.92f) continue;
            if (c[2] <= 0 || c[4] >= sh - 1) continue;                      // pegado al borde: no es el recuadro completo
            if (mejor == null || c[0] > mejor[0]) mejor = c;
        }
        if (mejor == null) return null;
        return new Caja(mejor[1] * k, mejor[2] * k, (mejor[3] - mejor[1] + 1) * k, (mejor[4] - mejor[2] + 1) * k);
    }

    /** Las manchas (4-conexas) de la máscara: [área, x0, y0, x1, y1] cada una. */
    static List<int[]> componentes(boolean[] m, int w, int h) {
        List<int[]> out = new ArrayList<>();
        boolean[] visto = new boolean[w * h];
        int[] pila = new int[w * h];
        for (int i = 0; i < w * h; i++) {
            if (!m[i] || visto[i]) continue;
            int n = 0, top = 0, x0 = i % w, x1 = x0, y0 = i / w, y1 = y0;
            pila[top++] = i; visto[i] = true;
            while (top > 0) {
                int p = pila[--top], x = p % w, y = p / w;
                n++;
                if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
                if (x > 0 && m[p - 1] && !visto[p - 1]) { visto[p - 1] = true; pila[top++] = p - 1; }
                if (x < w - 1 && m[p + 1] && !visto[p + 1]) { visto[p + 1] = true; pila[top++] = p + 1; }
                if (y > 0 && m[p - w] && !visto[p - w]) { visto[p - w] = true; pila[top++] = p - w; }
                if (y < h - 1 && m[p + w] && !visto[p + w]) { visto[p + w] = true; pila[top++] = p + w; }
            }
            if (n >= 6) out.add(new int[] { n, x0, y0, x1, y1 });
        }
        return out;
    }

    /** Junta las manchas que están una junto a otra a la misma altura (el recuadro partido por una raya blanca). */
    static List<int[]> juntarPedazos(List<int[]> comps) {
        List<int[]> l = new ArrayList<>(comps);
        l.sort((a, b) -> Integer.compare(a[1], b[1]));
        List<int[]> juntas = new ArrayList<>();
        for (int[] c : l) {
            boolean unida = false;
            for (int[] j : juntas) {
                int hc = c[4] - c[2] + 1, hj = j[4] - j[2] + 1;
                int solape = Math.min(c[4], j[4]) - Math.max(c[2], j[2]) + 1;
                if (solape < 0.6f * Math.min(hc, hj)) continue;              // no están a la misma altura
                if (Math.abs(hc - hj) > 0.5f * Math.max(hc, hj)) continue;   // de otro alto: otra cosa
                int hueco = c[1] - j[3] - 1;                                  // columnas entre los dos
                if (hueco > 0.3f * Math.max(hc, hj) + 1) continue;
                j[0] += c[0]; j[1] = Math.min(j[1], c[1]); j[2] = Math.min(j[2], c[2]); j[3] = Math.max(j[3], c[3]); j[4] = Math.max(j[4], c[4]);
                unida = true;
                break;
            }
            if (!unida) juntas.add(c.clone());
        }
        return juntas;
    }

    /** El recorte que se le pasa al reconocimiento: el recuadro con un margen, dentro de la imagen de w×h. [x, y, ancho, alto] */
    public static int[] conMargen(Caja c, int w, int h) {
        int mx = Math.max(2, c.ancho * MARGEN_ANCHO / 100), my = Math.max(2, c.alto * MARGEN_ALTO / 100);
        int x0 = Math.max(0, c.izquierda - mx), y0 = Math.max(0, c.arriba - my);
        int x1 = Math.min(w, c.derecha() + mx), y1 = Math.min(h, c.abajo() + my);
        return new int[] { x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0) };
    }

    /** Cuántas veces ampliar un recuadro de ese alto para que el reconocimiento lo lea bien (1 a 4). */
    public static int escalaPara(int altoRecuadro) {
        return Math.max(1, Math.min(4, Math.round(ALTO_IDEAL / (float) Math.max(1, altoRecuadro))));
    }

    /**
     * Un rectángulo [x, y, ancho, alto] de la imagen DERECHA, en la imagen tal como la da la cámara (sin rotar): la
     * cámara entrega la imagen acostada y dice cuántos grados hay que girarla en el sentido del reloj (0, 90, 180 o 270)
     * para verla derecha. wr×hr es el tamaño de la imagen sin rotar.
     */
    public static int[] sinRotar(int[] rect, int rot, int wr, int hr) {
        int x = rect[0], y = rect[1], w = rect[2], h = rect[3];
        switch (((rot % 360) + 360) % 360) {
            case 90: return new int[] { y, hr - x - w, h, w };
            case 180: return new int[] { wr - x - w, hr - y - h, w, h };
            case 270: return new int[] { wr - y - h, x, h, w };
            default: return new int[] { x, y, w, h };
        }
    }

    /** Un píxel (x, y) de la imagen sin rotar (wr×hr), en la imagen derecha (girada «rot» grados en el sentido del reloj). */
    static int[] rotado(int x, int y, int rot, int wr, int hr) {
        switch (((rot % 360) + 360) % 360) {
            case 90: return new int[] { hr - 1 - y, x };
            case 180: return new int[] { wr - 1 - x, hr - 1 - y };
            case 270: return new int[] { y, wr - 1 - x };
            default: return new int[] { x, y };
        }
    }

    /**
     * Prepara el recorte para el reconocimiento. «px» es el recorte (w×h, ARGB) de la imagen derecha, ya con su
     * margen; «c» es el recuadro dentro de ese recorte; «x0»/«y0», dónde empieza el recorte en la imagen derecha.
     * Se amplía «escala» veces (bilineal), se invierte (el texto blanco queda negro y el azul, claro), lo de fuera del
     * recuadro (con sus puntas redondas) se pone blanco, se estira el contraste con lo de dentro y se quitan las rayas.
     */
    public static Recorte preparar(int[] px, int w, int h, Caja c, int x0, int y0, int escala) {
        escala = Math.max(1, Math.min(4, escala));
        int ow = w * escala, oh = h * escala;
        int[] lum = new int[w * h];
        for (int i = 0; i < w * h; i++) {
            int p = px[i];
            lum[i] = (299 * ((p >> 16) & 255) + 587 * ((p >> 8) & 255) + 114 * (p & 255)) / 1000;
        }
        int[] g = new int[ow * oh];
        if (escala == 1) { for (int i = 0; i < w * h; i++) g[i] = 255 - lum[i]; }
        else for (int y = 0; y < oh; y++) {
            float sy = (y + 0.5f) / escala - 0.5f;
            int ya = Math.max(0, Math.min(h - 1, (int) Math.floor(sy))), yb = Math.min(h - 1, ya + 1);
            float fy = Math.max(0f, Math.min(1f, sy - ya));
            for (int x = 0; x < ow; x++) {
                float sx = (x + 0.5f) / escala - 0.5f;
                int xa = Math.max(0, Math.min(w - 1, (int) Math.floor(sx))), xb = Math.min(w - 1, xa + 1);
                float fx = Math.max(0f, Math.min(1f, sx - xa));
                float arriba = lum[ya * w + xa] * (1 - fx) + lum[ya * w + xb] * fx;
                float abajo = lum[yb * w + xa] * (1 - fx) + lum[yb * w + xb] * fx;
                g[y * ow + x] = 255 - Math.round(arriba * (1 - fy) + abajo * fy);
            }
        }
        Caja rc = c.escalada(escala);
        // Lo de fuera del recuadro (la credencial blanca) en blanco, y el contraste con lo de dentro. El recuadro es lo
        // azul «cerrado» (los números blancos de dentro cuentan como recuadro): así sirve aunque salga un poco ladeado
        boolean[] recuadro = mascaraDelRecuadro(px, w, h, c);
        int[] hist = new int[256]; int dentro = 0;
        for (int y = 0; y < oh; y++)
            for (int x = 0; x < ow; x++) {
                int i = y * ow + x;
                if (!recuadro[(y / escala) * w + x / escala]) { g[i] = 255; continue; }
                hist[g[i]]++; dentro++;
            }
        int tinta = percentil(hist, dentro, 2), fondo = percentil(hist, dentro, 75);
        if (fondo - tinta < 40) fondo = tinta + 40;
        for (int i = 0; i < g.length; i++) {
            if (g[i] == 255) continue;
            int v = (g[i] - tinta) * 255 / (fondo - tinta);
            g[i] = v < 0 ? 0 : v > 255 ? 255 : v;
        }
        List<int[]> rayas = rayas(g, ow, oh, rc);
        for (int[] r : rayas) rellenar(g, ow, oh, r, rc);
        int[] out = new int[ow * oh];
        for (int i = 0; i < out.length; i++) out[i] = 0xFF000000 | (g[i] << 16) | (g[i] << 8) | g[i];
        List<int[]> arriba = new ArrayList<>();
        for (int[] r : rayas) arriba.add(new int[] { r[0], r[1] });
        return new Recorte(out, ow, oh, x0, y0, escala, rc, arriba);
    }

    /**
     * Qué píxeles del recorte (w×h) son el recuadro: lo azul dentro de la caja «c», cerrado (se engorda y se vuelve a
     * adelgazar un poco más que el grueso de un número) para que los números y las rayas blancas de dentro cuenten
     * como recuadro y la credencial blanca de fuera, no. Así se respeta la forma real del recuadro (puntas redondas,
     * ladeado) sin suponerla.
     */
    static boolean[] mascaraDelRecuadro(int[] px, int w, int h, Caja c) {
        boolean[] azul = new boolean[w * h];
        for (int y = Math.max(0, c.arriba); y < Math.min(h, c.abajo()); y++)
            for (int x = Math.max(0, c.izquierda); x < Math.min(w, c.derecha()); x++) azul[y * w + x] = esAzul(px[y * w + x]);
        int r = Math.max(2, Math.round(c.alto * 0.14f));
        boolean[] cerrada = engordar(engordar(azul, w, h, r, true), w, h, r, false);
        // Lo que queda ENTRE lo azul: en cada columna, de lo azul más alto a lo más bajo; en cada fila, de lo azul más a
        // la izquierda a lo más a la derecha. Así los números (huecos en lo azul, aunque salgan borrosos y grandes) y
        // las rayas quedan dentro, y la forma real del recuadro (puntas redondas, ladeado) se respeta.
        int[] arriba = new int[w], abajo = new int[w], izq = new int[h], der = new int[h];
        Arrays.fill(arriba, Integer.MAX_VALUE); Arrays.fill(abajo, -1); Arrays.fill(izq, Integer.MAX_VALUE); Arrays.fill(der, -1);
        for (int y = 0; y < h; y++)
            for (int x = 0; x < w; x++) {
                if (!cerrada[y * w + x]) continue;
                if (y < arriba[x]) arriba[x] = y;
                if (y > abajo[x]) abajo[x] = y;
                if (x < izq[y]) izq[y] = x;
                if (x > der[y]) der[y] = x;
            }
        boolean[] dentro = new boolean[w * h];
        for (int y = 0; y < h; y++)
            for (int x = 0; x < w; x++) dentro[y * w + x] = y >= arriba[x] && y <= abajo[x] && x >= izq[y] && x <= der[y];
        return dentro;
    }

    /** Engorda (o adelgaza) una máscara «r» píxeles en cada dirección (un cuadrado), por filas y luego por columnas. */
    static boolean[] engordar(boolean[] m, int w, int h, int r, boolean engordar) {
        boolean[] a = new boolean[w * h], b = new boolean[w * h];
        for (int y = 0; y < h; y++) {
            int fila = y * w;
            for (int x = 0; x < w; x++) {
                boolean v = !engordar;
                for (int k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++) {
                    if (engordar && m[fila + k]) { v = true; break; }
                    if (!engordar && !m[fila + k]) { v = false; break; }
                }
                a[fila + x] = v;
            }
        }
        for (int x = 0; x < w; x++)
            for (int y = 0; y < h; y++) {
                boolean v = !engordar;
                for (int k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++) {
                    if (engordar && a[k * w + x]) { v = true; break; }
                    if (!engordar && !a[k * w + x]) { v = false; break; }
                }
                b[y * w + x] = v;
            }
        return b;
    }

    /** ¿El píxel está dentro del recuadro, con sus puntas redondas (medio círculo del alto del recuadro)? (Para las pruebas.) */
    static boolean dentroDelRecuadro(int x, int y, Caja c) {
        if (x < c.izquierda || x >= c.derecha() || y < c.arriba || y >= c.abajo()) return false;
        float r = c.alto / 2f, cy = c.arriba + r, px = x + 0.5f, py = y + 0.5f;
        if (px < c.izquierda + r) { float dx = px - (c.izquierda + r), dy = py - cy; return dx * dx + dy * dy <= r * r; }
        if (px > c.derecha() - r) { float dx = px - (c.derecha() - r), dy = py - cy; return dx * dx + dy * dy <= r * r; }
        return true;
    }

    private static int percentil(int[] hist, int total, int p) {
        if (total <= 0) return 0;
        long meta = (long) total * p / 100, acum = 0;
        for (int v = 0; v < 256; v++) { acum += hist[v]; if (acum >= meta) return v; }
        return 255;
    }

    /**
     * Las rayas blancas de la impresora dentro del recuadro (ya invertido: columnas OSCURAS en las franjas de arriba y
     * de abajo del texto, donde no hay números), delgadas (hasta 3 % del ancho, con su orilla difuminada hasta 6 %).
     * Como la credencial puede salir un poco ladeada, la raya se busca en cada franja por separado y se juntan las dos
     * partes: [inicio arriba, fin arriba, inicio abajo, fin abajo]. Una raya que sólo se ve arriba va recta hacia abajo;
     * una que sólo se ve abajo no se toma (ahí puede asomar un número).
     */
    static List<int[]> rayas(int[] g, int ow, int oh, Caja c) {
        List<int[]> out = new ArrayList<>();
        int ya0 = c.arriba + c.alto * 8 / 100, ya1 = c.arriba + c.alto * 22 / 100;
        int yb0 = c.arriba + c.alto * 78 / 100, yb1 = c.arriba + c.alto * 92 / 100;
        int xa = c.izquierda + c.ancho * 5 / 100, xb = c.derecha() - c.ancho * 5 / 100;
        if (ya1 <= ya0 || yb1 <= yb0 || xb - xa < 10) return out;
        List<int[]> arriba = rayasEnFranja(g, ow, c, xa, xb, ya0, ya1), abajo = rayasEnFranja(g, ow, c, xa, xb, yb0, yb1);
        int cerca = c.ancho * 4 / 100 + Math.max(4, c.ancho * 6 / 100);
        for (int[] a : arriba) {
            int ca = (a[0] + a[1]) / 2;
            int[] par = null;
            for (int[] b : abajo) {
                int cb = (b[0] + b[1]) / 2;
                if (Math.abs(cb - ca) <= cerca && (par == null || Math.abs(cb - ca) < Math.abs((par[0] + par[1]) / 2 - ca))) par = b;
            }
            out.add(par == null ? new int[] { a[0], a[1], a[0], a[1] } : new int[] { a[0], a[1], par[0], par[1] });
        }
        return out;
    }

    /** Las columnas oscuras y delgadas de una franja horizontal (filas y0..y1) del recuadro: [inicio, fin] de cada una. */
    private static List<int[]> rayasEnFranja(int[] g, int ow, Caja c, int xa, int xb, int y0, int y1) {
        List<int[]> out = new ArrayList<>();
        int[] perfil = new int[ow];
        int[] valores = new int[xb - xa];
        for (int x = xa; x < xb; x++) {
            int s = 0;
            for (int y = y0; y < y1; y++) s += g[y * ow + x];
            perfil[x] = s / (y1 - y0);
            valores[x - xa] = perfil[x];
        }
        Arrays.sort(valores);
        int mediana = valores[valores.length / 2];
        int umbral = Math.min(mediana - 90, 150), orilla = mediana - 25;   // el centro de la raya, y su orilla difuminada
        int maxAncho = Math.max(2, c.ancho * 3 / 100), maxConOrilla = Math.max(4, c.ancho * 6 / 100);
        int ini = -1;
        for (int x = xa; x <= xb; x++) {
            boolean oscura = x < xb && perfil[x] < umbral;
            if (oscura && ini < 0) ini = x;
            else if (!oscura && ini >= 0) {
                if (x - ini <= maxAncho) {
                    // La raya sale difuminada (más ancha que su centro oscuro): se toma hasta donde deja de ser más
                    // oscura que el fondo, sin pasarse
                    int a = ini, b = x - 1;
                    while (a > xa && perfil[a - 1] < orilla && b - a + 2 <= maxConOrilla) a--;
                    while (b < xb - 1 && perfil[b + 1] < orilla && b - a + 2 <= maxConOrilla) b++;
                    int[] ultima = out.isEmpty() ? null : out.get(out.size() - 1);
                    if (ultima != null && a <= ultima[1] + 1) ultima[1] = Math.max(ultima[1], b);
                    else out.add(new int[] { a, b });
                }
                ini = -1;
            }
        }
        return out;
    }

    /** Rellena una raya (de arriba abajo del recorte, quizá ladeada) con lo que hay a sus lados en cada renglón, en línea recta. */
    static void rellenar(int[] g, int ow, int oh, int[] raya, Caja c) {
        float yArriba = c.arriba + c.alto * 15 / 100f, yAbajo = c.arriba + c.alto * 85 / 100f;
        float cArriba = (raya[0] + raya[1]) / 2f, cAbajo = (raya[2] + raya[3]) / 2f;
        int medio = Math.max(raya[1] - raya[0], raya[3] - raya[2]) / 2 + 1;
        for (int y = 0; y < oh; y++) {
            float centro = yAbajo > yArriba ? cArriba + (cAbajo - cArriba) * (y - yArriba) / (yAbajo - yArriba) : cArriba;
            int a = Math.max(0, Math.round(centro) - medio), b = Math.min(ow - 1, Math.round(centro) + medio);
            int izq = a - 1 >= 0 ? a - 1 : b + 1, der = b + 1 < ow ? b + 1 : izq;
            if (izq < 0 || izq >= ow) continue;
            int vi = g[y * ow + izq], vd = g[y * ow + der], n = b - a + 2;
            for (int x = a; x <= b; x++) g[y * ow + x] = vi + (vd - vi) * (x - a + 1) / n;
        }
    }
}
