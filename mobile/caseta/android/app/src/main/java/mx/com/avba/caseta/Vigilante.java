package mx.com.avba.caseta;

import android.app.ActivityManager;
import android.app.ApplicationExitInfo;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Arrays;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Diagnóstico de la app. Cuando la pantalla se traba («AVBA Control de Accesos no responde») hay que saber EN QUÉ estaba
 * el hilo principal, y eso sólo se ve desde dentro de la app. Dos fuentes:
 * <ul>
 *   <li>Un vigilante: otro hilo le manda un recado al hilo principal cada segundo; si en 3.5 s no lo atendió, guarda la
 *       pila del hilo principal (y la de los demás hilos) con la memoria del momento. A lo más un reporte por minuto.</li>
 *   <li>Lo que Android anotó de las veces anteriores en que cerró la app por no responder o por un error
 *       (ApplicationExitInfo, Android 11+): el motivo y, de un ANR, la pila que Android guardó.</li>
 * </ul>
 * Los reportes quedan en archivos de la app (filesDir/diagnostico) y la página se los lleva al servidor
 * (LectorTarjeta.diagnosticos → APP_DIAGNOSTICO → LectorTarjeta.diagnosticosEnviados), donde Administración AVBA los lee
 * (diagnostico.html). No llevan datos de personas: sólo pilas de código, versión, modelo del equipo y memoria.
 */
final class Vigilante {

    private static final long CADA_MS = 1000, TRABADO_MS = 3500, ENTRE_REPORTES_MS = 60000;
    private static final int MAX_REPORTES = 30, MAX_TEXTO = 60000, MAX_HILOS = 40, MAX_PILA = 60, MAX_ENVIO = 20;
    private static final String CARPETA = "diagnostico", PREFS = "ca_diagnostico", ULTIMA_SALIDA = "ultima_salida";
    private static volatile boolean corriendo = false;

    private Vigilante() { }

    /** Arranca el vigilante (una sola vez por proceso) y revisa en otro hilo las salidas anteriores que anotó Android. */
    static synchronized void iniciar(Context contexto) {
        if (corriendo) return;
        corriendo = true;
        final Context c = contexto.getApplicationContext();
        Thread t = new Thread(() -> vigilar(c), "vigilante-pantalla");
        t.setDaemon(true);
        t.start();
        Thread s = new Thread(() -> { try { revisarSalidas(c); } catch (Throwable ignorada) { } }, "salidas-anteriores");
        s.setDaemon(true);
        s.start();
    }

    private static void vigilar(Context c) {
        Handler mano = new Handler(Looper.getMainLooper());
        final boolean[] atendido = new boolean[1];
        long ultimoReporte = -ENTRE_REPORTES_MS;
        while (true) {
            try {
                synchronized (atendido) { atendido[0] = false; }
                final long desde = SystemClock.elapsedRealtime();
                mano.post(() -> { synchronized (atendido) { atendido[0] = true; atendido.notifyAll(); } });
                synchronized (atendido) { if (!atendido[0]) atendido.wait(TRABADO_MS); }
                boolean ok;
                synchronized (atendido) { ok = atendido[0]; }
                if (!ok) {
                    if (SystemClock.elapsedRealtime() - ultimoReporte >= ENTRE_REPORTES_MS) {
                        ultimoReporte = SystemClock.elapsedRealtime();
                        guardar(c, "watchdog", texto(c, "La pantalla lleva más de " + (TRABADO_MS / 1000) + " s sin atender al hilo principal (así sale «no responde»).", true));
                    }
                    synchronized (atendido) { while (!atendido[0]) atendido.wait(1000); }      // hasta que se destrabe
                    long duro = SystemClock.elapsedRealtime() - desde;
                    if (duro >= 15000) guardar(c, "watchdog", texto(c, "La pantalla estuvo trabada " + (duro / 1000) + " s y se destrabó sola.", false));
                }
                Thread.sleep(CADA_MS);
            } catch (InterruptedException e) {
                return;
            } catch (Throwable ignorada) { }
        }
    }

    /** El reporte: por qué, la app, el equipo, la memoria, qué pantalla está abierta y la pila de cada hilo (primero el principal). */
    static String texto(Context c, String porque, boolean conHilos) {
        StringBuilder s = new StringBuilder();
        s.append(porque).append('\n');
        s.append("App versión ").append(version(c)).append(" · ").append(equipo()).append('\n');
        s.append("Pantalla: ").append(pantalla()).append('\n');
        try {
            Runtime rt = Runtime.getRuntime();
            s.append("Memoria de la app: ").append((rt.totalMemory() - rt.freeMemory()) / 1048576).append(" MB usados de ")
             .append(rt.maxMemory() / 1048576).append(" MB permitidos\n");
            ActivityManager am = (ActivityManager) c.getSystemService(Context.ACTIVITY_SERVICE);
            if (am != null) {
                ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
                am.getMemoryInfo(mi);
                s.append("Memoria del equipo: ").append(mi.availMem / 1048576).append(" MB libres de ").append(mi.totalMem / 1048576).append(" MB")
                 .append(mi.lowMemory ? " · POCA MEMORIA" : "").append('\n');
            }
        } catch (Throwable ignorada) { }
        if (conHilos) {
            Thread principal = Looper.getMainLooper().getThread();
            s.append("\n— Hilo principal —\n");
            pila(s, principal.getStackTrace(), MAX_PILA);
            try {
                Map<Thread, StackTraceElement[]> todos = Thread.getAllStackTraces();
                int n = 0;
                s.append("\n— Otros hilos (").append(todos.size()).append(") —\n");
                for (Map.Entry<Thread, StackTraceElement[]> e : todos.entrySet()) {
                    Thread t = e.getKey();
                    if (t == principal || t == Thread.currentThread()) continue;
                    if (++n > MAX_HILOS) { s.append("…\n"); break; }
                    s.append('"').append(t.getName()).append("\" ").append(t.getState()).append('\n');
                    pila(s, e.getValue(), 8);
                }
            } catch (Throwable ignorada) { }
        }
        return s.length() > MAX_TEXTO ? s.substring(0, MAX_TEXTO) : s.toString();
    }

    private static void pila(StringBuilder s, StackTraceElement[] st, int max) {
        if (st == null) return;
        for (int i = 0; i < st.length && i < max; i++) s.append("    at ").append(st[i]).append('\n');
        if (st.length > max) s.append("    … ").append(st.length - max).append(" más\n");
    }

    static String equipo() {
        return Build.MANUFACTURER + " " + Build.MODEL + " · Android " + Build.VERSION.RELEASE + " (API " + Build.VERSION.SDK_INT + ")";
    }

    static long version(Context c) { return Actualizador.versionInstalada(c); }

    static String pantalla() {
        try { return LectorTarjetaActivity.camaraAbierta() ? "camara" : "pagina"; } catch (Throwable t) { return "?"; }
    }

    /** Las veces anteriores en que Android cerró la app por no responder o por un error (Android 11+), con su pila. */
    static void revisarSalidas(Context c) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return;
        ActivityManager am = (ActivityManager) c.getSystemService(Context.ACTIVITY_SERVICE);
        if (am == null) return;
        SharedPreferences p = c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        long ultima = p.getLong(ULTIMA_SALIDA, 0), masNueva = ultima;
        boolean primera = ultima == 0;
        List<ApplicationExitInfo> salidas = am.getHistoricalProcessExitReasons(c.getPackageName(), 0, 10);
        for (ApplicationExitInfo x : salidas) {
            if (x.getTimestamp() <= ultima) continue;
            masNueva = Math.max(masNueva, x.getTimestamp());
            if (primera && System.currentTimeMillis() - x.getTimestamp() > 3L * 86400000) continue;   // la primera vez: sólo estos 3 días
            int razon = x.getReason();
            String tipo = razon == ApplicationExitInfo.REASON_ANR ? "anr"
                        : (razon == ApplicationExitInfo.REASON_CRASH || razon == ApplicationExitInfo.REASON_CRASH_NATIVE) ? "crash" : null;
            if (tipo == null) continue;
            StringBuilder s = new StringBuilder();
            s.append(tipo.equals("anr") ? "Android cerró la app porque no respondía (ANR)." : "La app se cerró por un error.").append('\n');
            s.append("Cuándo: ").append(fecha(x.getTimestamp())).append(x.getDescription() == null ? "" : " · " + x.getDescription()).append('\n');
            s.append("App versión ").append(version(c)).append(" (la instalada ahora) · ").append(equipo()).append('\n');
            s.append("Memoria al cerrarse: ").append(x.getPss() / 1024).append(" MB (pss) · ").append(x.getRss() / 1024).append(" MB (rss)\n");
            try (InputStream in = x.getTraceInputStream()) {
                if (in != null) s.append('\n').append(pilaPrincipalDe(in));
            } catch (Throwable ignorada) { }
            guardar(c, tipo, s.length() > MAX_TEXTO ? s.substring(0, MAX_TEXTO) : s.toString(), x.getTimestamp());
        }
        if (masNueva != ultima || primera) p.edit().putLong(ULTIMA_SALIDA, Math.max(masNueva, 1)).apply();
    }

    /** De la traza completa que guarda Android, la parte del hilo principal (y un poco del encabezado si no se encuentra). */
    static String pilaPrincipalDe(InputStream in) throws Exception {
        BufferedReader r = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8));
        StringBuilder cab = new StringBuilder(), main = new StringBuilder();
        String l;
        int n = 0, lineasMain = 0;
        boolean enMain = false;
        while ((l = r.readLine()) != null && n++ < 20000) {
            if (!enMain && l.startsWith("\"main\"")) enMain = true;
            if (enMain) {
                main.append(l).append('\n');
                if (++lineasMain > 150 || (l.trim().isEmpty() && lineasMain > 3)) break;
            } else if (cab.length() < 1500) {
                cab.append(l).append('\n');
            }
        }
        return main.length() > 0 ? "— Hilo principal (traza de Android) —\n" + main : "— Traza de Android (no se encontró el hilo principal) —\n" + cab;
    }

    /** Guarda un reporte como archivo JSON (a lo más MAX_REPORTES: se borran los más viejos). */
    static synchronized void guardar(Context c, String tipo, String texto) { guardar(c, tipo, texto, System.currentTimeMillis()); }

    static synchronized void guardar(Context c, String tipo, String texto, long cuando) {
        try {
            File dir = new File(c.getFilesDir(), CARPETA);
            if (!dir.isDirectory() && !dir.mkdirs()) return;
            File[] hay = dir.listFiles();
            if (hay != null && hay.length >= MAX_REPORTES) {
                Arrays.sort(hay);
                for (int i = 0; i <= hay.length - MAX_REPORTES; i++) hay[i].delete();
            }
            String uid = "d-" + cuando + "-" + Long.toHexString(System.nanoTime() & 0xFFFF);
            JSONObject j = new JSONObject();
            j.put("uid", uid);
            j.put("tipo", tipo);
            j.put("version", version(c));
            j.put("equipo", equipo());
            j.put("pantalla", pantalla());
            j.put("cuando", fecha(cuando));
            j.put("texto", texto);
            try (OutputStream out = new FileOutputStream(new File(dir, uid + ".json"))) {
                out.write(j.toString().getBytes(StandardCharsets.UTF_8));
            }
        } catch (Throwable ignorada) { }
    }

    /** Los reportes que todavía no se han mandado al servidor (los más viejos primero, hasta MAX_ENVIO). */
    static synchronized JSONArray pendientes(Context c) {
        JSONArray a = new JSONArray();
        try {
            File[] hay = new File(c.getFilesDir(), CARPETA).listFiles();
            if (hay == null) return a;
            Arrays.sort(hay);
            int n = 0;
            for (File f : hay) {
                if (!f.getName().endsWith(".json")) continue;
                if (++n > MAX_ENVIO) break;
                try (InputStream in = new FileInputStream(f)) {
                    byte[] b = new byte[(int) Math.min(f.length(), MAX_TEXTO + 4096)];
                    int leidos = 0, k;
                    while (leidos < b.length && (k = in.read(b, leidos, b.length - leidos)) > 0) leidos += k;
                    a.put(new JSONObject(new String(b, 0, leidos, StandardCharsets.UTF_8)));
                } catch (Throwable e) {
                    f.delete();                                            // un archivo dañado no estorba a los demás
                }
            }
        } catch (Throwable ignorada) { }
        return a;
    }

    /** Ya llegaron al servidor: se borran del teléfono. */
    static synchronized void borrar(Context c, List<String> uids) {
        File dir = new File(c.getFilesDir(), CARPETA);
        for (String u : uids) if (u != null && u.matches("[A-Za-z0-9._-]{1,64}")) new File(dir, u + ".json").delete();
    }

    private static String fecha(long ms) { return new SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.ROOT).format(new Date(ms)); }
}
