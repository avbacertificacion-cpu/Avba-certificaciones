package mx.com.avba.caseta;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

import java.util.List;

/**
 * El recuadro azul del ID, con credenciales DIBUJADAS aquí (sin fotos reales): una tarjeta blanca con sus letreros azul
 * marino cruzados por rayas diagonales, la foto, el recuadro azul con «números» blancos (figuras con hueco, como un 0, y
 * barras, como un 1) y las rayas blancas de la impresora que cruzan el recuadro de arriba abajo. Se comprueba que el
 * recuadro se encuentra por su color (también chico, borroso y ladeado), que al prepararlo los números siguen ahí y las
 * rayas no, y que un rectángulo de la imagen derecha se traduce bien a la imagen acostada de la cámara.
 */
public class RecuadroIdTest {

    private static final int AZUL = 0xFF3A6FB0, MARINO = 0xFF1F3A5F, BLANCO = 0xFFFFFFFF, NEGRO = 0xFF202020, PIEL = 0xFFD9A77A;

    /** Una imagen ARGB: ancho × alto. */
    private static final class Imagen {
        final int w, h; final int[] px;
        Imagen(int w, int h, int fondo) { this.w = w; this.h = h; px = new int[w * h]; java.util.Arrays.fill(px, fondo); }
        void rect(int x0, int y0, int x1, int y1, int color) {
            for (int y = Math.max(0, y0); y < Math.min(h, y1); y++) for (int x = Math.max(0, x0); x < Math.min(w, x1); x++) px[y * w + x] = color;
        }
        /** Un rectángulo con las puntas redondas (medio círculo del alto). */
        void pildora(int x0, int y0, int x1, int y1, int color) {
            float r = (y1 - y0) / 2f, cy = y0 + r;
            for (int y = y0; y < y1; y++) for (int x = x0; x < x1; x++) {
                float px_ = x + 0.5f, py = y + 0.5f;
                boolean dentro = true;
                if (px_ < x0 + r) { float dx = px_ - (x0 + r), dy = py - cy; dentro = dx * dx + dy * dy <= r * r; }
                else if (px_ > x1 - r) { float dx = px_ - (x1 - r), dy = py - cy; dentro = dx * dx + dy * dy <= r * r; }
                if (dentro && x >= 0 && x < w && y >= 0 && y < h) px[y * w + x] = color;
            }
        }
        int get(int x, int y) { return px[y * w + x]; }
    }

    /** El recuadro: de x0 a x1, de y0 a y1. Los «números»: tres figuras con hueco y dos barras, blancos; las rayas, blancas
     *  de arriba abajo del recuadro al 57 % y al 83 % de su ancho. */
    private static int[] dibujarRecuadro(Imagen im, int x0, int y0, int x1, int y1, boolean conRayas) {
        im.pildora(x0, y0, x1, y1, AZUL);
        int alto = y1 - y0, grueso = Math.max(2, alto / 9);
        int ty0 = y0 + alto / 4, ty1 = y1 - alto / 4;                    // los números ocupan la mitad de en medio
        int paso = (x1 - x0) / 9, x = x0 + paso * 3;                     // después de «ID:» (que aquí es sólo una barra)
        im.rect(x0 + paso, ty0, x0 + paso + grueso, ty1, BLANCO);        // la «I» de «ID:»
        for (int k = 0; k < 5; k++) {
            int a = x + k * paso + paso / 8, b = x + (k + 1) * paso - paso / 8;
            if (k == 1 || k == 3) im.rect((a + b) / 2 - grueso / 2, ty0, (a + b) / 2 + grueso / 2, ty1, BLANCO);   // una barra: «1»
            else { im.rect(a, ty0, b, ty1, BLANCO); im.rect(a + grueso, ty0 + grueso, b - grueso, ty1 - grueso, AZUL); }   // un aro: «0»
        }
        int r1 = x0 + (x1 - x0) * 57 / 100, r2 = x0 + (x1 - x0) * 83 / 100, gr = Math.max(1, (x1 - x0) / 120);
        if (conRayas) { im.rect(r1 - gr, y0 - 20, r1 + gr + 1, y1 + 20, BLANCO); im.rect(r2 - gr, y0 - 20, r2 + gr + 1, y1 + 20, BLANCO); }
        return new int[] { r1, r2 };
    }

    /** Una credencial completa: letreros azul marino arriba y abajo con rayas diagonales, la foto, el recuadro, el NSS. */
    private static Imagen credencial(int w, int h, boolean conRayas) {
        Imagen im = new Imagen(w, h, BLANCO);
        im.rect(0, 0, w, h / 12, MARINO); im.rect(0, h - h / 12, w, h, MARINO);
        for (int x = -h; x < w + h; x += w / 10)                          // rayas diagonales blancas en los letreros
            for (int y = 0; y < h; y++) { int xx = x + y / 2; if (y < h / 12 || y > h - h / 12) for (int d = 0; d < w / 60; d++) if (xx + d >= 0 && xx + d < w) im.px[y * w + xx + d] = BLANCO; }
        im.rect(w / 3, h / 8, 2 * w / 3, h / 8 + h / 4, PIEL);           // la foto (con una camisa azulosa abajo)
        im.rect(w / 3, h / 8 + h / 5, 2 * w / 3, h / 8 + h / 4, 0xFF5A7FB5);
        dibujarRecuadro(im, w / 3, h * 42 / 100, 2 * w / 3, h * 42 / 100 + h / 14, conRayas);
        im.rect(w / 6, h * 70 / 100, w * 5 / 6, h * 70 / 100 + h / 30, NEGRO);   // el NSS (texto negro, aquí una barra)
        return im;
    }

    /** Lo que mide el recuadro en una credencial de w×h (como lo dibuja credencial). */
    private static int[] recuadroDe(int w, int h) { return new int[] { w / 3, h * 42 / 100, 2 * w / 3, h * 42 / 100 + h / 14 }; }

    private static float traslape(RecuadroId.Caja c, int[] r) {
        int x0 = Math.max(c.izquierda, r[0]), y0 = Math.max(c.arriba, r[1]), x1 = Math.min(c.derecha(), r[2]), y1 = Math.min(c.abajo(), r[3]);
        if (x1 <= x0 || y1 <= y0) return 0f;
        float inter = (x1 - x0) * (y1 - y0), union = c.ancho * c.alto + (r[2] - r[0]) * (r[3] - r[1]) - inter;
        return inter / union;
    }

    @Test public void encuentraElRecuadroPorSuColor() {
        for (int[] tam : new int[][] { { 1080, 1440 }, { 720, 960 }, { 480, 640 }, { 360, 480 } }) {
            Imagen im = credencial(tam[0], tam[1], true);
            RecuadroId.Caja c = RecuadroId.buscar(im.px, im.w, im.h);
            assertNotNull("con " + tam[0] + "x" + tam[1], c);
            assertTrue("donde está: " + c + " en " + tam[0] + "x" + tam[1], traslape(c, recuadroDe(im.w, im.h)) >= 0.75f);
        }
    }

    @Test public void sinRecuadroNoInventaUno() {
        Imagen im = credencial(720, 960, false);
        im.rect(0, im.h * 40 / 100, im.w, im.h * 50 / 100, BLANCO);          // sin el recuadro: quedan los letreros y la foto
        assertNull(RecuadroId.buscar(im.px, im.w, im.h));
        Imagen blanca = new Imagen(720, 960, BLANCO);
        blanca.rect(100, 400, 600, 440, NEGRO);                                // texto negro, nada azul
        assertNull(RecuadroId.buscar(blanca.px, blanca.w, blanca.h));
        // Un letrero azul marino ancho y lleno (sin rayas diagonales) pegado a la orilla de abajo tampoco
        Imagen letrero = new Imagen(720, 960, BLANCO);
        letrero.rect(0, 900, 720, 960, MARINO);
        assertNull(RecuadroId.buscar(letrero.px, letrero.w, letrero.h));
    }

    @Test public void loPreparaSinLasRayasYConLosNumeros() {
        Imagen im = credencial(1080, 1440, true);
        int[] r = recuadroDe(im.w, im.h);
        RecuadroId.Caja c = RecuadroId.buscar(im.px, im.w, im.h);
        int[] rec = RecuadroId.conMargen(c, im.w, im.h);
        int[] px = new int[rec[2] * rec[3]];
        for (int y = 0; y < rec[3]; y++) for (int x = 0; x < rec[2]; x++) px[y * rec[2] + x] = im.get(rec[0] + x, rec[1] + y);
        int escala = RecuadroId.escalaPara(c.alto);
        RecuadroId.Recorte p = RecuadroId.preparar(px, rec[2], rec[3], c.movida(-rec[0], -rec[1]), rec[0], rec[1], escala);
        assertEquals(rec[2] * escala, p.ancho);
        assertEquals(rec[3] * escala, p.alto);
        assertEquals("regresa a la imagen", rec[0] + 10, p.xEnImagen(10 * escala));
        // Las dos rayas, donde se dibujaron
        assertEquals("rayas: " + p.rayas.size(), 2, p.rayas.size());
        int[] donde = dibujarRecuadro(new Imagen(im.w, im.h, BLANCO), r[0], r[1], r[2], r[3], false);
        for (int k = 0; k < 2; k++) {
            int centro = (p.rayas.get(k)[0] + p.rayas.get(k)[1]) / 2;
            assertTrue("raya " + k + " en " + p.xEnImagen(centro) + " vs " + donde[k], Math.abs(p.xEnImagen(centro) - donde[k]) <= 3);
        }
        // Arriba del texto, donde cruzaban las rayas, ya no hay nada oscuro; y en el texto siguen los números (negros)
        RecuadroId.Caja q = p.recuadro;
        int yArriba = q.arriba + q.alto * 15 / 100, yTexto = q.arriba + q.alto / 2;
        for (int[] raya : p.rayas) {
            int x = (raya[0] + raya[1]) / 2;
            assertTrue("sin raya arriba: " + gris(p, x, yArriba), gris(p, x, yArriba) >= 200);
        }
        int oscuros = 0, total = 0;
        for (int x = q.izquierda + q.ancho / 3; x < q.derecha() - q.ancho / 20; x++) { total++; if (gris(p, x, yTexto) < 80) oscuros++; }
        assertTrue("los números siguen (oscuros " + oscuros + " de " + total + ")", oscuros >= total / 6 && oscuros <= total * 2 / 3);
        // Lo de fuera del recuadro (la credencial blanca), en blanco; dentro, el fondo claro
        assertEquals(255, gris(p, 1, 1));
        assertTrue(gris(p, q.izquierda + q.ancho / 2, q.arriba + q.alto * 10 / 100) >= 200);
    }

    private static int gris(RecuadroId.Recorte p, int x, int y) { return p.pixeles[y * p.ancho + x] & 255; }

    /** Chica y borrosa (como la cámara frontal de la tableta) y un poco ladeada: se encuentra igual. */
    @Test public void chicaBorrosaYLadeada() {
        Imagen im = credencial(480, 640, true);
        Imagen borrosa = new Imagen(im.w, im.h, BLANCO);
        for (int y = 0; y < im.h; y++) for (int x = 0; x < im.w; x++) {              // un desenfoque de 5×5
            int r = 0, g = 0, b = 0, n = 0;
            for (int dy = -2; dy <= 2; dy++) for (int dx = -2; dx <= 2; dx++) {
                int xx = x + dx, yy = y + dy;
                if (xx < 0 || yy < 0 || xx >= im.w || yy >= im.h) continue;
                int p = im.get(xx, yy); r += (p >> 16) & 255; g += (p >> 8) & 255; b += p & 255; n++;
            }
            borrosa.px[y * im.w + x] = 0xFF000000 | ((r / n) << 16) | ((g / n) << 8) | (b / n);
        }
        RecuadroId.Caja c = RecuadroId.buscar(borrosa.px, borrosa.w, borrosa.h);
        assertNotNull(c);
        assertTrue(traslape(c, recuadroDe(im.w, im.h)) >= 0.7f);
        int[] rec = RecuadroId.conMargen(c, borrosa.w, borrosa.h);
        int[] px = new int[rec[2] * rec[3]];
        for (int y = 0; y < rec[3]; y++) for (int x = 0; x < rec[2]; x++) px[y * rec[2] + x] = borrosa.get(rec[0] + x, rec[1] + y);
        RecuadroId.Recorte p = RecuadroId.preparar(px, rec[2], rec[3], c.movida(-rec[0], -rec[1]), rec[0], rec[1], RecuadroId.escalaPara(c.alto));
        assertTrue("se amplía", p.escala >= 2);
        int yTexto = p.recuadro.arriba + p.recuadro.alto / 2, oscuros = 0;
        for (int x = p.recuadro.izquierda; x < p.recuadro.derecha(); x++) if (gris(p, x, yTexto) < 100) oscuros++;
        assertTrue("los números siguen aunque esté borrosa: " + oscuros, oscuros >= p.recuadro.ancho / 8);
        // Ladeada 4 grados
        Imagen ladeada = new Imagen(720, 960, BLANCO);
        Imagen recta = credencial(720, 960, true);
        double ang = Math.toRadians(4), cs = Math.cos(ang), sn = Math.sin(ang);
        for (int y = 0; y < ladeada.h; y++) for (int x = 0; x < ladeada.w; x++) {
            double dx = x - 360, dy = y - 480;
            int sx = (int) Math.round(360 + dx * cs + dy * sn), sy = (int) Math.round(480 - dx * sn + dy * cs);
            if (sx >= 0 && sy >= 0 && sx < recta.w && sy < recta.h) ladeada.px[y * ladeada.w + x] = recta.get(sx, sy);
        }
        RecuadroId.Caja cl = RecuadroId.buscar(ladeada.px, ladeada.w, ladeada.h);
        assertNotNull("ladeada", cl);
        assertTrue(traslape(cl, recuadroDe(720, 960)) >= 0.6f);
        int[] rl = RecuadroId.conMargen(cl, ladeada.w, ladeada.h);
        int[] pl = new int[rl[2] * rl[3]];
        for (int y = 0; y < rl[3]; y++) for (int x = 0; x < rl[2]; x++) pl[y * rl[2] + x] = ladeada.get(rl[0] + x, rl[1] + y);
        RecuadroId.Recorte q = RecuadroId.preparar(pl, rl[2], rl[3], cl.movida(-rl[0], -rl[1]), rl[0], rl[1], RecuadroId.escalaPara(cl.alto));
        assertTrue("ladeada: encuentra las rayas", q.rayas.size() >= 1);
    }

    /** Un rectángulo de la imagen derecha, en la imagen acostada de la cámara (y de vuelta píxel por píxel). */
    @Test public void rectanguloSinRotar() {
        int wr = 64, hr = 40;                                               // la imagen como la da la cámara
        for (int rot : new int[] { 0, 90, 180, 270 }) {
            boolean girada = rot == 90 || rot == 270;
            int wd = girada ? hr : wr, hd = girada ? wr : hr;              // la imagen derecha
            int[] rect = { 5, 7, 11, 9 };                                   // x, y, ancho, alto en la derecha
            int[] sr = RecuadroId.sinRotar(rect, rot, wr, hr);
            assertEquals("área " + rot, rect[2] * rect[3], sr[2] * sr[3]);
            assertTrue("dentro " + rot, sr[0] >= 0 && sr[1] >= 0 && sr[0] + sr[2] <= wr && sr[1] + sr[3] <= hr);
            int dentro = 0;
            for (int y = sr[1]; y < sr[1] + sr[3]; y++) for (int x = sr[0]; x < sr[0] + sr[2]; x++) {
                int[] d = RecuadroId.rotado(x, y, rot, wr, hr);
                assertTrue("en la derecha " + rot, d[0] >= 0 && d[1] >= 0 && d[0] < wd && d[1] < hd);
                if (d[0] >= rect[0] && d[0] < rect[0] + rect[2] && d[1] >= rect[1] && d[1] < rect[1] + rect[3]) dentro++;
            }
            assertEquals("todos los píxeles caen en el rectángulo " + rot, rect[2] * rect[3], dentro);
        }
        // Los pedazos de un recuadro partido por una raya se juntan; dos de distinto alto, no
        List<int[]> juntas = RecuadroId.juntarPedazos(java.util.Arrays.asList(new int[] { 300, 10, 20, 40, 29 }, new int[] { 200, 42, 20, 70, 29 }, new int[] { 50, 72, 5, 90, 60 }));
        assertEquals(2, juntas.size());
        assertEquals(500, juntas.get(0)[0]);
        assertEquals(70, juntas.get(0)[3]);
        assertTrue(RecuadroId.esAzul(AZUL) && RecuadroId.esAzul(MARINO) && !RecuadroId.esAzul(BLANCO) && !RecuadroId.esAzul(NEGRO) && !RecuadroId.esAzul(PIEL));
        assertEquals(1, RecuadroId.escalaPara(140));
        assertEquals(3, RecuadroId.escalaPara(45));
        assertEquals(4, RecuadroId.escalaPara(10));
    }
}
