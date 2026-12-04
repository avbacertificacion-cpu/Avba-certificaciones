package mx.com.avba.caseta;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.os.Build;

import androidx.core.content.pm.PackageInfoCompat;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Collections;
import java.util.Set;
import java.util.TreeSet;

/**
 * La app se actualiza desde la propia app (no está en Google Play): baja la versión nueva del sitio, la comprueba
 * y se la entrega al instalador de Android.
 *
 * <ul>
 *   <li>Las direcciones están fijas en la app ({@link #URL_APK}, {@link #URL_INFO}; cada app las suyas: la de ATC y la de
 *       CDU, de su sabor en build.gradle): la página no puede pedir que se instale otra cosa.</li>
 *   <li>Primero lee el archivo de la versión publicada (versión, tamaño y suma sha256 de la APK): si no hay una más
 *       nueva, no descarga nada. Una descarga que se cortó sigue donde se quedó, y lo descargado se compara con ese
 *       tamaño y esa suma.</li>
 *   <li>Antes de instalar se comprueba que lo descargado sea esta misma app, que sea una versión MÁS NUEVA y que traiga
 *       la misma firma. Android además sólo deja instalar encima una app con la misma firma (es la barrera de verdad:
 *       por eso importa cuidar la llave), y al actualizar conserva todo lo guardado en el teléfono.</li>
 *   <li>Android SIEMPRE pide la confirmación («¿Actualizar esta app?»). A propósito no se pide la instalación sin
 *       confirmación de Android 12+: así nada se instala sin que una persona lo acepte en la ventana de Android, que
 *       la página no controla.</li>
 *   <li>Al instalarse, Android cierra la app: hay que abrirla otra vez.</li>
 * </ul>
 * El avance se avisa a la página con el evento «actualizacion» del plugin (descargando, verificando, instalando,
 * al_dia, error).
 */
final class Actualizador {

    /** La única dirección de la que se baja la app, y la del archivo que dice qué versión es (cada app, la de ATC y la de
        CDU, las suyas: build.gradle, productFlavors). */
    static final String URL_APK = BuildConfig.URL_APK;
    static final String URL_INFO = BuildConfig.URL_INFO;
    /** Acción del aviso con el resultado de la instalación ({@link ActualizacionReceiver}). */
    static final String ACCION_RESULTADO = "mx.com.avba.caseta.ACTUALIZACION";

    private static final long MAX_BYTES = 200L * 1024 * 1024;
    private static final long MIN_BYTES = 1024L * 1024;
    /** Sin noticias en este tiempo, una actualización que se quedó a medias ya no estorba a la siguiente. */
    private static final long CADUCA_MS = 90 * 1000;

    private static final Object CANDADO = new Object();
    private static boolean ocupado = false;
    private static long latido = 0;
    /** La instalación que se entregó a Android en este intento (-1: ninguna). Los avisos de otras no cuentan. */
    private static volatile int sesionActual = -1;

    /** ¿El aviso de Android es de la instalación de este intento? (Al soltar una anterior también llega su aviso.) */
    static boolean esLaSesion(int id) {
        return id != -1 && id == sesionActual;
    }

    /** El avance: estado (descargando, verificando, instalando, al_dia, error), porcentaje (-1: no se sabe), mensaje y código. */
    interface Aviso {
        void decir(String estado, int porcentaje, String mensaje, String codigo);
    }

    /** Un problema con su mensaje para el usuario. */
    static final class Problema extends Exception {
        final String codigo;
        Problema(String mensaje, String codigo) {
            super(mensaje);
            this.codigo = codigo;
        }
    }

    /** Lo que dice el archivo de la versión publicada. */
    private static final class Publicada {
        long version;
        long bytes;
        String sha256;
    }

    private Actualizador() { }

    /** ¿Android deja a esta app instalar apps? Desde Android 8 es un permiso que el usuario le da a cada app. */
    static boolean puedeInstalar(Context c) {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.O || c.getPackageManager().canRequestPackageInstalls();
    }

    static long versionInstalada(Context c) {
        try {
            return PackageInfoCompat.getLongVersionCode(c.getPackageManager().getPackageInfo(c.getPackageName(), 0));
        } catch (Exception e) {
            return 0;
        }
    }

    /** La huella SHA-256 (en hexadecimal) del certificado con el que está firmada la app instalada, o "". */
    static String firmaInstalada(Context c) {
        Set<String> h = huellas(c, null);
        return h.isEmpty() ? "" : h.iterator().next();
    }

    /**
     * Empieza a bajar e instalar la versión nueva en otro hilo. Regresa false si ya hay una actualización en curso.
     */
    static boolean empezar(Context contexto, final Aviso aviso) {
        synchronized (CANDADO) {
            long ahora = System.currentTimeMillis();
            if (ocupado && ahora - latido < CADUCA_MS) return false;
            ocupado = true;
            latido = ahora;
        }
        final Context c = contexto.getApplicationContext();
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    trabajar(c, aviso);
                } catch (Problema p) {
                    soltar();
                    aviso.decir("error", 0, p.getMessage(), p.codigo);
                } catch (Exception e) {
                    soltar();
                    aviso.decir("error", 0, "No se pudo actualizar la app. Revisa la conexión e inténtalo otra vez.", "ERROR");
                }
            }
        }, "actualizar-app").start();
        return true;
    }

    /**
     * Al abrir la app: borra la descarga de una actualización anterior y las instalaciones que quedaron a medias
     * (cada una guarda una copia de la APK). No toca nada si hay una actualización en curso.
     */
    static void limpiar(Context contexto) {
        synchronized (CANDADO) {
            if (ocupado && System.currentTimeMillis() - latido < CADUCA_MS) return;
        }
        final Context c = contexto.getApplicationContext();
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    long instalada = versionInstalada(c);
                    File apk = new File(carpeta(c), NOMBRE);
                    PackageInfo descargada = apk.isFile() ? c.getPackageManager().getPackageArchiveInfo(apk.getAbsolutePath(), 0) : null;
                    // Una descarga completa de una versión más nueva se conserva (no hay que bajarla otra vez); lo demás se borra
                    boolean sirve = descargada != null && PackageInfoCompat.getLongVersionCode(descargada) > instalada;
                    File[] viejos = carpeta(c).listFiles();
                    if (viejos != null && !sirve) for (File f : viejos) f.delete();
                } catch (Exception ignorada) { }
                abandonarSesiones(c);
            }
        }, "limpiar-actualizacion").start();
    }

    /** Las instalaciones de esta app que quedaron sin terminar ya no sirven: se sueltan (liberan su espacio). */
    private static void abandonarSesiones(Context c) {
        try {
            PackageInstaller instalador = c.getPackageManager().getPackageInstaller();
            for (PackageInstaller.SessionInfo s : instalador.getMySessions()) {
                try {
                    instalador.abandonSession(s.getSessionId());
                } catch (Exception ignorada) { }
            }
        } catch (Exception ignorada) { }
    }

    /** La instalación terminó (bien o mal) o se canceló: ya se puede intentar otra. */
    static void soltar() {
        synchronized (CANDADO) {
            ocupado = false;
        }
    }

    private static void sigo() {
        synchronized (CANDADO) {
            latido = System.currentTimeMillis();
        }
    }

    private static final String NOMBRE = BuildConfig.NOMBRE_APK;

    private static File carpeta(Context c) {
        return new File(c.getCacheDir(), "actualizacion");
    }

    private static void trabajar(Context c, Aviso aviso) throws Exception {
        File carpeta = carpeta(c);
        if (!carpeta.isDirectory() && !carpeta.mkdirs()) throw new Problema("No se pudo guardar la descarga en este teléfono.", "ESPACIO");
        File apk = new File(carpeta, NOMBRE);
        aviso.decir("descargando", -1, "", "");

        // Qué hay publicado. Si no se puede leer se sigue sin ese dato: lo descargado se comprueba de todos modos
        Publicada pub = publicada();
        sigo();
        if (pub != null && pub.version <= versionInstalada(c)) {
            soltar();
            aviso.decir("al_dia", 100, "", "");
            return;
        }
        if (pub == null || !coincide(apk, pub)) {
            long pesa = pub != null ? pub.bytes : 40L * 1024 * 1024;
            // La descarga, la copia que hace el instalador de Android y la app ya instalada
            if (carpeta.getUsableSpace() < pesa * 3) {
                throw new Problema("No hay espacio suficiente en este teléfono para actualizar (hacen falta unos " + (pesa * 3 / (1024 * 1024)) + " MB libres). Libera espacio e inténtalo otra vez.", "ESPACIO");
            }
            descargar(carpeta, apk, pub, aviso);
        }

        aviso.decir("verificando", 100, "", "");
        sigo();
        if (pub != null && !coincide(apk, pub)) {
            apk.delete();
            throw new Problema("Lo descargado no coincide con la versión publicada. Inténtalo otra vez en unos minutos.", "ARCHIVO");
        }
        PackageManager pm = c.getPackageManager();
        PackageInfo nueva = pm.getPackageArchiveInfo(apk.getAbsolutePath(), 0);
        if (nueva == null || !c.getPackageName().equals(nueva.packageName)) {
            apk.delete();
            throw new Problema("Lo que se descargó no es la app. Inténtalo otra vez con buena señal.", "ARCHIVO");
        }
        if (PackageInfoCompat.getLongVersionCode(nueva) <= versionInstalada(c)) {
            apk.delete();
            soltar();
            aviso.decir("al_dia", 100, "", "");
            return;
        }
        // La firma: si se pueden leer las dos y no coinciden, Android no dejaría instalarla encima. Se avisa antes de
        // intentarlo (y sin sugerir desinstalar: se perdería lo guardado en el teléfono).
        Set<String> instalada = huellas(c, null), descargada = huellas(c, apk);
        if (!instalada.isEmpty() && !descargada.isEmpty() && Collections.disjoint(instalada, descargada)) {
            apk.delete();
            throw new Problema("La versión nueva no se puede instalar encima de ésta (tiene otra firma). Avisa a Administración AVBA y no desinstales la app.", "FIRMA");
        }
        sigo();
        aviso.decir("instalando", 100, "", "");
        instalar(c, apk);
        sigo();
    }

    /** Lee el archivo de la versión publicada; null si no se pudo leer o no trae lo que debe. */
    private static Publicada publicada() {
        HttpURLConnection con = null;
        try {
            con = (HttpURLConnection) new URL(URL_INFO + "?t=" + System.currentTimeMillis()).openConnection();
            con.setConnectTimeout(15000);
            con.setReadTimeout(15000);
            con.setInstanceFollowRedirects(false);
            con.setUseCaches(false);
            if (con.getResponseCode() != HttpURLConnection.HTTP_OK) return null;
            ByteArrayOutputStream texto = new ByteArrayOutputStream();
            try (InputStream in = con.getInputStream()) {
                byte[] buf = new byte[2048];
                int n;
                while ((n = in.read(buf)) > 0 && texto.size() < 16384) texto.write(buf, 0, n);
            }
            JSONObject j = new JSONObject(new String(texto.toByteArray(), StandardCharsets.UTF_8));
            Publicada p = new Publicada();
            p.version = j.optLong("version", 0);
            p.bytes = j.optLong("bytes", 0);
            p.sha256 = j.optString("sha256", "");
            if (p.version <= 0 || p.bytes < MIN_BYTES || p.bytes > MAX_BYTES || !p.sha256.matches("[0-9a-fA-F]{64}")) return null;
            return p;
        } catch (Exception e) {
            return null;
        } finally {
            if (con != null) con.disconnect();
        }
    }

    /** ¿El archivo es exactamente la APK publicada (mismo tamaño y misma suma)? */
    private static boolean coincide(File apk, Publicada pub) {
        try {
            return apk.isFile() && apk.length() == pub.bytes && pub.sha256.equalsIgnoreCase(sha256(apk));
        } catch (Exception e) {
            return false;
        }
    }

    private static String sha256(File f) throws Exception {
        MessageDigest d = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(f)) {
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) > 0) d.update(buf, 0, n);
        }
        return hex(d.digest());
    }

    /**
     * Baja la APK. Con el archivo de la versión publicada, una descarga que se cortó sigue donde se quedó (se guarda
     * de qué APK era el pedazo: si entre tanto se publicó otra, empieza de nuevo).
     */
    private static void descargar(File carpeta, File destino, Publicada pub, Aviso aviso) throws Exception {
        File parcial = new File(carpeta, NOMBRE + ".parcial");
        File marca = new File(carpeta, NOMBRE + ".parcial.txt");
        long desde = 0;
        if (pub != null && parcial.isFile() && parcial.length() > 0 && parcial.length() < pub.bytes && pub.sha256.equalsIgnoreCase(leerTexto(marca))) {
            desde = parcial.length();
        } else {
            parcial.delete();
            marca.delete();
        }
        if (pub != null) escribirTexto(marca, pub.sha256);
        destino.delete();

        boolean completa = false;
        HttpURLConnection con = (HttpURLConnection) new URL(URL_APK + "?t=" + System.currentTimeMillis()).openConnection();
        try {
            con.setConnectTimeout(20000);
            con.setReadTimeout(30000);
            con.setInstanceFollowRedirects(false);             // sólo esa dirección: no se sigue a ninguna otra
            con.setUseCaches(false);
            con.setRequestProperty("Accept-Encoding", "identity");   // así el servidor dice cuánto pesa y se puede mostrar el avance
            if (desde > 0) con.setRequestProperty("Range", "bytes=" + desde + "-");
            int respuesta = con.getResponseCode();
            boolean sigue = desde > 0 && respuesta == HttpURLConnection.HTTP_PARTIAL;
            if (!sigue && respuesta != HttpURLConnection.HTTP_OK) {
                if (desde > 0) parcial.delete();               // el servidor no quiso seguir desde ahí: la próxima empieza de cero
                throw new Problema("No se pudo descargar la versión nueva (respuesta " + respuesta + "). Inténtalo más tarde.", "DESCARGA");
            }
            if (!sigue) desde = 0;
            long resto = con.getContentLengthLong();
            long total = pub != null ? pub.bytes : resto;
            if (total > MAX_BYTES || resto > MAX_BYTES) throw new Problema("La descarga es demasiado grande. Avisa a Administración AVBA.", "DESCARGA");
            long leidos = desde;
            int ultimo = -2;
            try (InputStream in = con.getInputStream(); OutputStream out = new FileOutputStream(parcial, sigue)) {
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) > 0) {
                    out.write(buf, 0, n);
                    leidos += n;
                    if (leidos > MAX_BYTES || (total > 0 && leidos > total)) throw new Problema("La descarga no es la esperada. Inténtalo otra vez en unos minutos.", "DESCARGA");
                    int p = total > 0 ? (int) Math.min(100, leidos * 100 / total) : -1;
                    if (p != ultimo) {
                        ultimo = p;
                        sigo();
                        aviso.decir("descargando", p, "", "");
                    }
                }
            }
            if (leidos < MIN_BYTES || (total > 0 && leidos != total)) {
                throw new Exception("incompleta");            // se trata como una descarga cortada: lo bajado se conserva para seguir
            }
            completa = true;
        } catch (Problema p) {
            parcial.delete();
            marca.delete();
            throw p;
        } catch (Exception e) {
            // Se cortó: con el archivo de la versión, lo bajado sirve para seguir en el siguiente intento
            if (pub == null) parcial.delete();
            throw new Problema("Se cortó la descarga. Revisa la conexión (mejor con Wi-Fi) e inténtalo otra vez" + (pub != null ? ": sigue donde se quedó." : "."), "DESCARGA");
        } finally {
            con.disconnect();
        }
        if (!completa || !parcial.renameTo(destino)) {
            parcial.delete();
            throw new Problema("No se pudo guardar la descarga en este teléfono.", "ESPACIO");
        }
        marca.delete();
    }

    private static String leerTexto(File f) {
        try (InputStream in = new FileInputStream(f)) {
            byte[] buf = new byte[256];
            int n = in.read(buf);
            return n <= 0 ? "" : new String(buf, 0, n, StandardCharsets.UTF_8).trim();
        } catch (Exception e) {
            return "";
        }
    }

    private static void escribirTexto(File f, String texto) {
        try (OutputStream out = new FileOutputStream(f)) {
            out.write(texto.getBytes(StandardCharsets.UTF_8));
        } catch (Exception ignorada) { }
    }

    /** Entrega la APK al instalador de Android; el resultado llega a {@link ActualizacionReceiver}. */
    private static void instalar(Context c, File apk) throws Exception {
        abandonarSesiones(c);                              // un intento anterior que se quedó esperando ya no cuenta
        PackageInstaller instalador = c.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams ps = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        ps.setAppPackageName(c.getPackageName());
        ps.setSize(apk.length());
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) ps.setInstallReason(PackageManager.INSTALL_REASON_USER);
        // No se pide setRequireUserAction(USER_ACTION_NOT_REQUIRED): Android pregunta siempre (ver arriba)
        PackageInstaller.Session sesion = null;
        try {
            int id = instalador.createSession(ps);
            sesionActual = id;
            sesion = instalador.openSession(id);
            try (InputStream in = new FileInputStream(apk); OutputStream out = sesion.openWrite("base.apk", 0, apk.length())) {
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                sesion.fsync(out);
            }
            Intent aviso = new Intent(c, ActualizacionReceiver.class).setAction(ACCION_RESULTADO).setPackage(c.getPackageName());
            // Android llena el resultado en el aviso: por eso debe poder modificarse (FLAG_MUTABLE desde Android 12;
            // con una app para Android 15+ el instalador rechaza uno que no se pueda modificar)
            int banderas = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_MUTABLE : 0);
            sesion.commit(PendingIntent.getBroadcast(c, id, aviso, banderas).getIntentSender());
        } catch (Exception e) {
            try {
                if (sesion != null) sesion.abandon();
            } catch (Exception ignorada) { }
            throw new Problema("Android no dejó empezar la instalación. Inténtalo otra vez o descárgala con el navegador.", "INSTALAR");
        } finally {
            if (sesion != null) sesion.close();
        }
    }

    /** Lo que se le dice al usuario según cómo terminó la instalación. */
    static String mensajeDe(int estado, String detalle) {
        switch (estado) {
            case PackageInstaller.STATUS_FAILURE_ABORTED:
                return "No se actualizó: se canceló la instalación.";
            case PackageInstaller.STATUS_FAILURE_BLOCKED:
                return "Este teléfono bloqueó la instalación. Revisa que la app tenga permiso para instalar apps (y Play Protect), o descárgala con el navegador.";
            case PackageInstaller.STATUS_FAILURE_CONFLICT:
                return "La versión nueva no se puede instalar encima de ésta. Avisa a Administración AVBA y no desinstales la app.";
            case PackageInstaller.STATUS_FAILURE_INCOMPATIBLE:
                return "La versión nueva no es compatible con este teléfono. Avisa a Administración AVBA.";
            case PackageInstaller.STATUS_FAILURE_INVALID:
                return "La descarga llegó dañada. Inténtalo otra vez con buena señal.";
            case PackageInstaller.STATUS_FAILURE_STORAGE:
                return "No hay espacio en el teléfono para instalar la versión nueva. Libera espacio e inténtalo otra vez.";
            default:
                return "No se pudo instalar la versión nueva" + (detalle == null || detalle.isEmpty() ? "." : " (" + detalle + ").");
        }
    }

    static String codigoDe(int estado) {
        switch (estado) {
            case PackageInstaller.STATUS_FAILURE_ABORTED: return "CANCELADA";
            case PackageInstaller.STATUS_FAILURE_BLOCKED: return "BLOQUEADA";
            case PackageInstaller.STATUS_FAILURE_CONFLICT: return "FIRMA";
            case PackageInstaller.STATUS_FAILURE_INCOMPATIBLE: return "INCOMPATIBLE";
            case PackageInstaller.STATUS_FAILURE_INVALID: return "ARCHIVO";
            case PackageInstaller.STATUS_FAILURE_STORAGE: return "ESPACIO";
            default: return "ERROR";
        }
    }

    /** Las huellas SHA-256 de los certificados de firma de la app instalada (apk == null) o de una APK descargada. */
    @SuppressWarnings("deprecation")
    private static Set<String> huellas(Context c, File apk) {
        Set<String> r = new TreeSet<>();
        try {
            PackageManager pm = c.getPackageManager();
            Signature[] firmas = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                PackageInfo pi = apk == null ? pm.getPackageInfo(c.getPackageName(), PackageManager.GET_SIGNING_CERTIFICATES)
                                             : pm.getPackageArchiveInfo(apk.getAbsolutePath(), PackageManager.GET_SIGNING_CERTIFICATES);
                if (pi != null && pi.signingInfo != null) {
                    firmas = pi.signingInfo.hasMultipleSigners() ? pi.signingInfo.getApkContentsSigners() : pi.signingInfo.getSigningCertificateHistory();
                }
            }
            if (firmas == null || firmas.length == 0) {
                PackageInfo pi = apk == null ? pm.getPackageInfo(c.getPackageName(), PackageManager.GET_SIGNATURES)
                                             : pm.getPackageArchiveInfo(apk.getAbsolutePath(), PackageManager.GET_SIGNATURES);
                if (pi != null) firmas = pi.signatures;
            }
            if (firmas != null) {
                for (Signature s : firmas) r.add(hex(MessageDigest.getInstance("SHA-256").digest(s.toByteArray())));
            }
        } catch (Exception ignorada) { }
        return r;
    }

    private static String hex(byte[] b) {
        StringBuilder s = new StringBuilder(b.length * 2);
        for (byte x : b) s.append(String.format("%02X", x));
        return s.toString();
    }
}
