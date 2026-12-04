package mx.com.avba.caseta;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.util.Base64;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.lang.ref.WeakReference;

/**
 * Lector de tarjetas de identificación para la pantalla del guardia.
 *
 * Desde la página: Capacitor.Plugins.LectorTarjeta.leer({ titulo, subtitulo,
 * simular, minDigitos, maxDigitos, longitud, patron, claves, noNombre,
 * noCodigo, confirmar, camara }) → { codigo, nombre, texto, manual, simulado,
 * ms, camara } o { cancelado: true }. camara: "frontal" o "trasera" (con cuál
 * empieza el lector). La lectura se hace en el teléfono (LectorTarjetaActivity).
 *
 * Capacitor.Plugins.LectorTarjeta.abrir({ url }) abre una dirección https fuera
 * de la app (por ejemplo, el PDF de entradas y salidas en el visor del teléfono).
 *
 * Lectura continua (equipo fijo de entrada o de salida):
 *   LectorTarjeta.addListener('lectura', fn)   cada credencial leída {codigo, nombre, foto, …}
 *   LectorTarjeta.addListener('cerrado', fn)   se salió de la lectura continua
 *   LectorTarjeta.continuo({ tipo: 'entrada'|'salida', titulo, … })   abre la cámara y no la cierra
 *   LectorTarjeta.mostrar({ titulo, nombre, lineas: [], color, segundos, sonido, grande, grandeTexto,
 *                           obsTitulo, obsIconos, obsTexto, obsDetalle })   el resultado en
 *     grande; «grande» son los iconos de los permisos de la persona (herramienta, celular, computadora…), que se pintan
 *     muy a la vista, con su letrero «grandeTexto» (disponible() responde grande: true en las versiones que lo traen);
 *     «obs…» es su observación (lo que se le pidió quitarse: cadena, reloj…), en un recuadro ámbar (disponible()
 *     responde observaciones: true). sonido «aviso»: otro tono al mostrarlo (el pitido normal suena al leer)
 *   LectorTarjeta.detener()
 * disponible() responde continuo: true en las versiones que lo traen, rayas: true en las que leen
 * credenciales con rayas de la impresora (reglas digitosId e ids: los IDs de la base del personal), nombres:
 * true en las que desempatan el ID con el nombre de la base (regla nombres: el nombre de cada ID, en el mismo
 * orden que ids), base: true en las que reciben la base nueva con la lectura continua abierta
 * (LectorTarjeta.base({ ids, nombres })), pitido: true en las que pitan solas al leer cada credencial (con los
 * botones y en la lectura continua; por el volumen de medios) y version (el número de versión de la app; la
 * página pide actualizar si es menor que la regla appMinima). Si el ID se escribe a mano, el resultado trae
 * «leido»: lo que veía la cámara en el recuadro.
 *
 * Actualizar la app desde la propia app (no está en Google Play; ver {@link Actualizador}):
 *   disponible() responde actualiza: true (sabe actualizarse), instala (si Android ya le permite instalar apps),
 *     firma (la huella SHA-256 de su certificado, para saber si la versión publicada se puede instalar encima) y
 *     sdk (la versión de Android)
 *   LectorTarjeta.actualizar()   baja la versión nueva del sitio (de una dirección fija), la comprueba y abre el
 *     instalador de Android, que siempre pide confirmar; si Android aún no le permite instalar apps, primero abre
 *     ese ajuste (en Android 11 el teléfono cierra la app al permitirlo: la página sigue al abrirla otra vez)
 *   LectorTarjeta.addListener('actualizacion', fn)   el avance: { estado: descargando | verificando | instalando |
 *     al_dia | error, porcentaje (-1: no se sabe), mensaje, codigo }
 */
@CapacitorPlugin(
    name = "LectorTarjeta",
    permissions = { @Permission(strings = { Manifest.permission.CAMERA }, alias = "camera") }
)
public class LectorTarjetaPlugin extends Plugin {

    private static WeakReference<LectorTarjetaPlugin> instancia = new WeakReference<>(null);

    /** ¿La pantalla de la app está al frente? Android sólo deja abrir una ventana desde una app que se está viendo. */
    private volatile boolean alFrente = false;
    /** La confirmación de instalar que llegó con la app atrás: se abre al volver a ella. */
    private static volatile Intent ventanaPendiente = null;

    @Override
    public void load() {
        instancia = new WeakReference<>(this);
        Actualizador.limpiar(getContext());
        Vigilante.iniciar(getContext());             // si la pantalla se traba, queda anotado en qué estaba (diagnosticos)
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        alFrente = true;
        Intent ventana = ventanaPendiente;
        ventanaPendiente = null;
        if (ventana != null) {
            try {
                getActivity().startActivity(ventana);
            } catch (Exception ignorada) { }
        }
    }

    @Override
    protected void handleOnPause() {
        alFrente = false;
        super.handleOnPause();
    }

    /** Avisa a la página (lectura continua): «lectura» con cada credencial, «cerrado» al salir. */
    static void emitir(String evento, JSObject datos) {
        LectorTarjetaPlugin p = instancia.get();
        if (p != null) p.notifyListeners(evento, datos, true);
    }

    @PluginMethod
    public void disponible(PluginCall call) {
        JSObject r = new JSObject();
        r.put("disponible", true);
        r.put("local", true);
        r.put("continuo", true);
        r.put("rayas", true);            // lee credenciales con rayas de la impresora (digitosId, ids de la base)
        r.put("nombres", true);          // desempata el ID con el nombre de la base (nombres)
        r.put("base", true);             // la lectura continua recibe la base nueva con la cámara abierta (base)
        r.put("grande", true);           // mostrar() pinta en grande los iconos de los permisos (grande, grandeTexto)
        r.put("observaciones", true);    // mostrar() pinta la observación en su recuadro ámbar (obsTitulo, obsIconos, obsTexto, obsDetalle)
        r.put("pitido", true);           // pita sola al leer cada credencial (la página no tiene que pitar)
        r.put("enfoque", true);          // cámara de foco fijo: zoom (zoomFijo) y aviso; con enfoque: enfoca al centro sola; zoom con dos dedos
        r.put("recuadro", true);         // lee el ID sólo dentro del recuadro azul (por su color, recortado y ampliado); el nombre no frena el ID
        r.put("diagnostico", true);      // guarda qué estaba haciendo cuando la pantalla se traba (diagnosticos, diagnosticosEnviados)
        long version = 0;                // la página avisa si hay una más nueva (regla appMinima)
        try {
            android.content.pm.PackageInfo pi = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            version = androidx.core.content.pm.PackageInfoCompat.getLongVersionCode(pi);
        } catch (Exception ignorada) { }
        r.put("version", version);
        r.put("actualiza", true);        // sabe actualizarse desde la propia app (actualizar, evento «actualizacion»)
        r.put("instala", Actualizador.puedeInstalar(getContext()));   // false: falta que el usuario le permita instalar apps
        r.put("firma", Actualizador.firmaInstalada(getContext()));
        r.put("sdk", Build.VERSION.SDK_INT);
        r.put("app", BuildConfig.PLANTA);   // qué app es: 'atc' (la de siempre) o 'cdu' (la propia de CDU, que lee el QR)
        call.resolve(r);
    }

    /* ══ Diagnóstico: lo que la app anotó cuando la pantalla se trabó o Android la cerró (Vigilante) ══ */

    /** Los reportes que faltan por mandar al servidor: {reportes: [{uid, tipo, version, equipo, pantalla, cuando, texto}]}. */
    @PluginMethod
    public void diagnosticos(PluginCall call) {
        JSObject r = new JSObject();
        r.put("reportes", Vigilante.pendientes(getContext()));
        call.resolve(r);
    }

    /** Ya llegaron al servidor ({uids: [...]}): se borran del teléfono. */
    @PluginMethod
    public void diagnosticosEnviados(PluginCall call) {
        java.util.List<String> uids = new java.util.ArrayList<>();
        JSArray a = call.getArray("uids");
        if (a != null) for (int i = 0; i < a.length(); i++) { try { uids.add(a.getString(i)); } catch (Exception ignorada) { } }
        Vigilante.borrar(getContext(), uids);
        call.resolve();
    }

    /* ══ Actualizar la app desde la propia app ══════════════════════════════ */

    @PluginMethod
    public void actualizar(PluginCall call) {
        if (Actualizador.puedeInstalar(getContext())) {
            empezarActualizacion(call);
            return;
        }
        // Desde Android 8, el usuario le da a cada app el permiso de instalar apps: se abre ese ajuste (una sola vez)
        try {
            Intent ajuste = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()));
            startActivityForResult(call, ajuste, "alPermitirInstalar");
        } catch (Exception e) {
            call.reject("No se pudo abrir el ajuste de Android para permitir que esta app instale su versión nueva. Descárgala con el navegador.", "SIN_PERMISO");
        }
    }

    @ActivityCallback
    private void alPermitirInstalar(PluginCall call, ActivityResult resultado) {
        if (call == null) return;
        if (Actualizador.puedeInstalar(getContext())) empezarActualizacion(call);
        else call.reject("Para actualizar, activa «Permitir de esta fuente» para esta app y vuelve a tocar «Actualizar».", "SIN_PERMISO");
    }

    private void empezarActualizacion(PluginCall call) {
        ventanaPendiente = null;
        boolean empezo = Actualizador.empezar(getContext(), new Actualizador.Aviso() {
            @Override
            public void decir(String estado, int porcentaje, String mensaje, String codigo) {
                avisarActualizacion(estado, porcentaje, mensaje, codigo);
            }
        });
        if (!empezo) {
            call.reject("Ya se está actualizando la app.", "OCUPADO");
            return;
        }
        JSObject r = new JSObject();
        r.put("iniciado", true);
        call.resolve(r);
    }

    /** El avance de la actualización, a la página (evento «actualizacion»). */
    static void avisarActualizacion(String estado, int porcentaje, String mensaje, String codigo) {
        JSObject d = new JSObject();
        d.put("estado", estado);
        d.put("porcentaje", porcentaje);
        if (mensaje != null && !mensaje.isEmpty()) d.put("mensaje", mensaje);
        if (codigo != null && !codigo.isEmpty()) d.put("codigo", codigo);
        emitir("actualizacion", d);
    }

    /**
     * Abre una ventana de Android (la confirmación de instalar) desde la pantalla de la app. Si la app no está al
     * frente (se cambió de app o se apagó la pantalla durante la descarga), Android no deja abrirla: se guarda y se
     * abre al volver a la app.
     */
    static boolean abrirVentana(Context contexto, Intent ventana) {
        try {
            LectorTarjetaPlugin p = instancia.get();
            Activity a = p == null ? null : p.getActivity();
            if (a == null || a.isFinishing()) {
                ventana.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                contexto.startActivity(ventana);
            } else if (p.alFrente) {
                a.startActivity(ventana);
            } else {
                ventanaPendiente = ventana;
            }
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    @PluginMethod
    public void continuo(PluginCall call) {
        if (getPermissionState("camera") != PermissionState.GRANTED) {
            requestPermissionForAlias("camera", call, "alPermisoContinuo");
            return;
        }
        abrirContinuo(call);
    }

    @PermissionCallback
    private void alPermisoContinuo(PluginCall call) {
        if (getPermissionState("camera") == PermissionState.GRANTED) abrirContinuo(call);
        else call.reject("Se necesita permiso de la cámara para leer las credenciales.", "SIN_PERMISO");
    }

    private void abrirContinuo(PluginCall call) {
        Intent i = intentLector(call);
        i.putExtra(LectorTarjetaActivity.EXTRA_CONTINUO, true);
        i.putExtra(LectorTarjetaActivity.EXTRA_TIPO, "salida".equals(call.getString("tipo", "entrada")) ? "salida" : "entrada");
        getActivity().startActivity(i);
        JSObject r = new JSObject();
        r.put("iniciado", true);
        call.resolve(r);
    }

    @PluginMethod
    public void mostrar(PluginCall call) {
        JSObject r = new JSObject();
        r.put("mostrado", LectorTarjetaActivity.mostrarEnPantalla(call.getData()));
        call.resolve(r);
    }

    /** La base del personal cambió (o llegó después) con la lectura continua abierta: la usa desde la siguiente imagen. */
    @PluginMethod
    public void base(PluginCall call) {
        JSObject r = new JSObject();
        r.put("cambiada", LectorTarjetaActivity.cambiarBase(textos(call.getArray("ids")), textos(call.getArray("nombres"))));
        call.resolve(r);
    }

    @PluginMethod
    public void detener(PluginCall call) {
        LectorTarjetaActivity.detenerContinuo();
        call.resolve();
    }

    @PluginMethod
    public void abrir(PluginCall call) {
        String url = call.getString("url", "");
        if (url == null || !url.matches("^https://[^\\s]+$")) { call.reject("Dirección no válida."); return; }
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject("No hay una app para abrirlo en este teléfono.");
        }
    }

    @PluginMethod
    public void leer(PluginCall call) {
        if (getPermissionState("camera") != PermissionState.GRANTED) {
            requestPermissionForAlias("camera", call, "alResponderPermiso");
            return;
        }
        abrirLector(call);
    }

    @PermissionCallback
    private void alResponderPermiso(PluginCall call) {
        if (getPermissionState("camera") == PermissionState.GRANTED) abrirLector(call);
        else call.reject("Se necesita permiso de la cámara para leer la tarjeta.", "SIN_PERMISO");
    }

    private void abrirLector(PluginCall call) {
        startActivityForResult(call, intentLector(call), "alTerminar");
    }

    /** La pantalla del lector con las reglas que manda la página. */
    private Intent intentLector(PluginCall call) {
        Intent i = new Intent(getContext(), LectorTarjetaActivity.class);
        i.putExtra(LectorTarjetaActivity.EXTRA_TITULO, call.getString("titulo", "Leer la tarjeta"));
        i.putExtra(LectorTarjetaActivity.EXTRA_SUBTITULO, call.getString("subtitulo", "Acomoda la credencial dentro del recuadro. Se lee en este teléfono, sin internet."));
        i.putExtra(LectorTarjetaActivity.EXTRA_VERTICAL, !"horizontal".equalsIgnoreCase(call.getString("orientacion", "vertical")));
        i.putExtra(LectorTarjetaActivity.EXTRA_FOTO, !Boolean.FALSE.equals(call.getBoolean("foto", true)));   // evidencia
        i.putExtra(LectorTarjetaActivity.EXTRA_SIMULAR, Boolean.TRUE.equals(call.getBoolean("simular", false)));
        i.putExtra(LectorTarjetaActivity.EXTRA_CAMARA, "frontal".equalsIgnoreCase(call.getString("camara", "trasera")) ? "frontal" : "trasera");
        i.putExtra(LectorTarjetaActivity.EXTRA_MIN, entero(call, "minDigitos", 4));
        i.putExtra(LectorTarjetaActivity.EXTRA_MAX, entero(call, "maxDigitos", 12));
        i.putExtra(LectorTarjetaActivity.EXTRA_LONGITUD, entero(call, "longitud", 0));
        i.putExtra(LectorTarjetaActivity.EXTRA_CONFIRMAR, entero(call, "confirmar", 3));
        String patron = call.getString("patron", "");
        if (patron != null && !patron.isEmpty()) i.putExtra(LectorTarjetaActivity.EXTRA_PATRON, patron);
        i.putExtra(LectorTarjetaActivity.EXTRA_CLAVES, textos(call.getArray("claves")));
        i.putExtra(LectorTarjetaActivity.EXTRA_NO_NOMBRE, textos(call.getArray("noNombre")));
        i.putExtra(LectorTarjetaActivity.EXTRA_NO_CODIGO, textos(call.getArray("noCodigo")));
        i.putExtra(LectorTarjetaActivity.EXTRA_ESPERA_NOMBRE, entero(call, "esperaNombre", 1500));   // 0: sólo el ID (el nombre sale de la base)
        i.putExtra(LectorTarjetaActivity.EXTRA_DIGITOS_ID, entero(call, "digitosId", 5));         // 5: el ID de la credencial de acceso (corrige las rayas); la credencial temporal manda 0 con su patrón
        double zoomFijo = call.getData().optDouble("zoomFijo", 0);                                  // el zoom de una cámara de foco fijo
        i.putExtra(LectorTarjetaActivity.EXTRA_ZOOM_FIJO, Double.isNaN(zoomFijo) ? 0f : (float) zoomFijo);
        // Los IDs de la base (para decidir una lectura dudosa) pueden ser miles: no viajan en el Intent
        LectorTarjetaActivity.idsDeLaBase = textos(call.getArray("ids"));
        LectorTarjetaActivity.nombresDeLaBase = textos(call.getArray("nombres"));
        return i;
    }

    @ActivityCallback
    private void alTerminar(PluginCall call, ActivityResult resultado) {
        if (call == null) return;
        JSObject r = new JSObject();
        Intent d = resultado.getData();
        if (resultado.getResultCode() == Activity.RESULT_OK && d != null) {
            r.put("codigo", texto(d.getStringExtra("codigo")));
            r.put("nombre", texto(d.getStringExtra("nombre")));
            r.put("texto", texto(d.getStringExtra("texto")));
            r.put("manual", d.getBooleanExtra("manual", false));
            r.put("nombreConId", d.getBooleanExtra("nombreConId", false));     // el nombre se leyó junto con el ID
            r.put("nombreConfirma", d.getBooleanExtra("nombreConfirma", false));
            r.put("nombreAjeno", d.getBooleanExtra("nombreAjeno", false));
            r.put("recuadro", d.getIntExtra("recuadro", 0));
            r.put("simulado", d.getBooleanExtra("simulado", false));
            r.put("lecturas", d.getIntExtra("lecturas", 0));
            r.put("ms", d.getLongExtra("ms", 0));
            r.put("camara", texto(d.getStringExtra("camara")));
            if (d.getStringExtra("leido") != null) r.put("leido", d.getStringExtra("leido"));   // ID escrito a mano: qué veía la cámara
            r.put("local", true);
            String foto = fotoEnBase64(d.getStringExtra("foto"));             // foto de la credencial (evidencia)
            if (foto != null) r.put("foto", foto);
        } else {
            r.put("cancelado", true);
            if (d != null && d.getStringExtra("error") != null) r.put("error", d.getStringExtra("error"));
        }
        call.resolve(r);
    }

    private static String texto(String s) { return s == null ? "" : s; }

    /** Lee la foto que dejó el lector en su carpeta temporal, la regresa en base64 y la borra. */
    private String fotoEnBase64(String ruta) {
        if (ruta == null || ruta.isEmpty()) return null;
        File a = new File(ruta);
        try {
            String carpeta = LectorTarjetaActivity.carpetaEvidencia(getContext()).getCanonicalPath() + File.separator;
            if (!a.getCanonicalPath().startsWith(carpeta)) return null;       // sólo de la carpeta del lector
        } catch (Exception e) {
            return null;
        }
        try {
            ByteArrayOutputStream o = new ByteArrayOutputStream((int) Math.max(1024, a.length()));
            try (InputStream in = new FileInputStream(a)) {
                byte[] buf = new byte[16384];
                int n;
                while ((n = in.read(buf)) > 0) o.write(buf, 0, n);
            }
            return o.size() > 0 ? Base64.encodeToString(o.toByteArray(), Base64.NO_WRAP) : null;
        } catch (Exception e) {
            return null;
        } finally {
            a.delete();
        }
    }

    private static int entero(PluginCall call, String clave, int omision) {
        Object v = call.getData().opt(clave);
        if (v instanceof Number) return ((Number) v).intValue();
        if (v instanceof String) { try { return Integer.parseInt(((String) v).trim()); } catch (NumberFormatException e) { return omision; } }
        return omision;
    }

    private static String[] textos(JSArray a) {
        if (a == null) return new String[0];
        String[] r = new String[a.length()];
        for (int i = 0; i < a.length(); i++) r[i] = a.optString(i, "");
        return r;
    }
}
