package mx.com.avba.caseta;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.drawable.GradientDrawable;
import android.hardware.camera2.CameraCharacteristics;
import android.media.AudioManager;
import android.media.ToneGenerator;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.text.InputFilter;
import android.text.InputType;
import android.text.TextUtils;
import android.util.Base64;
import android.util.Size;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.MotionEvent;
import android.view.ScaleGestureDetector;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.annotation.NonNull;
import androidx.annotation.OptIn;
import androidx.appcompat.app.AlertDialog;
import androidx.appcompat.app.AppCompatActivity;
import androidx.camera.camera2.interop.Camera2CameraInfo;
import androidx.camera.camera2.interop.ExperimentalCamera2Interop;
import androidx.camera.core.Camera;
import androidx.camera.core.CameraSelector;
import androidx.camera.core.CameraState;
import androidx.camera.core.ExperimentalGetImage;
import androidx.camera.core.FocusMeteringAction;
import androidx.camera.core.ImageAnalysis;
import androidx.camera.core.ImageProxy;
import androidx.camera.core.MeteringPoint;
import androidx.camera.core.Preview;
import androidx.camera.core.SurfaceOrientedMeteringPointFactory;
import androidx.camera.core.ZoomState;
import androidx.camera.core.resolutionselector.ResolutionSelector;
import androidx.camera.core.resolutionselector.ResolutionStrategy;
import androidx.camera.lifecycle.ProcessCameraProvider;
import androidx.camera.view.PreviewView;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.lifecycle.Lifecycle;

import com.getcapacitor.JSObject;
import com.google.android.gms.tasks.Task;
import com.google.android.gms.tasks.Tasks;
import com.google.common.util.concurrent.ListenableFuture;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.lang.ref.WeakReference;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.Executor;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.TimeUnit;

import org.json.JSONArray;

/**
 * Pantalla de la cámara que lee la tarjeta de identificación.
 *
 * TODO se hace en el teléfono: la imagen nunca sale del equipo. El texto lo
 * reconoce ML Kit con el modelo incluido en la app (funciona sin internet) y
 * AnalizadorTarjeta encuentra el nombre y el código. El código se da por bueno
 * cuando se lee igual en varias imágenes seguidas.
 *
 * Regresa a la app: codigo, nombre, texto (lo que se leyó), manual (si se
 * escribió a mano), simulado (botón de la demo), ms (tiempo de lectura) y
 * camara (la que se usó: frontal o trasera).
 *
 * Cámara: la regla «camara» del servidor dice con cuál empieza (frontal o
 * trasera). El botón «Cambiar cámara» pasa a la otra y este teléfono la
 * recuerda mientras la regla del servidor no cambie.
 *
 * Lectura continua (equipo fijo de entrada o de salida): la pantalla no se
 * cierra. Cada credencial leída se avisa a la página (evento «lectura» del
 * plugin), que la registra y responde qué mostrar (mostrarResultado: nombre,
 * permisos, observaciones, avisos) en grande sobre la cámara. Si la página no
 * responde a tiempo, se muestra «Leída» de todos modos. La misma credencial
 * frente a la cámara no se vuelve a mandar hasta que se retire unos segundos.
 * Para salir hay que mantener presionado «Salir» 3 segundos.
 *
 * Pitido: cada credencial leída (con los botones o en la lectura continua) suena
 * al momento, por el volumen de MEDIOS (el de notificaciones suele estar bajo o
 * en silencio en los teléfonos de la caseta); si la página dice que hay algo que
 * ver (sonido «aviso»: una observación, un permiso vencido, alguien fuera de la
 * base), suena otro tono al mostrarlo.
 *
 * Enfoque: casi todas las cámaras frontales son de FOCO FIJO (sólo ven nítido de unos
 * 30 cm en adelante) y la credencial se acerca de más para que llene el recuadro. En
 * esas se amplía la imagen (zoom digital, regla «zoomFijo»): la credencial llena el
 * recuadro desde más lejos, donde sí se ve nítida, y arriba se le dice al guardia que
 * no la acerque. Las de enfoque automático (la trasera y algunas frontales) se vuelven
 * a enfocar al centro del recuadro cuando no se lee nada, y si no enfocan de cerca
 * (distancia mínima grande) también se amplía un poco. Con dos dedos el guardia cambia
 * el zoom y este teléfono lo recuerda (por cámara, mientras la regla no cambie).
 *
 * Hilos (app 129): todo lo que analiza una imagen —lo que leyó ML Kit, la base del personal con sus nombres, el
 * estabilizador, las fotos de la credencial— corre SÓLO en el hilo del análisis («hilo»); la pantalla (textos, recuadro,
 * panel, pitido, el resultado) SÓLO en el principal. Lo que el análisis le pide a la pantalla viaja en un Paso. Así la
 * pantalla siempre responde, por grande que sea la base: en la 128 y anteriores el análisis corría en el hilo principal y,
 * con la base completa del cliente (más de mil nombres), Android decía «AVBA Control de Accesos no responde» al abrir la
 * cámara y mientras seguía abierta.
 */
public class LectorTarjetaActivity extends AppCompatActivity {

    public static final String EXTRA_TITULO = "titulo", EXTRA_SUBTITULO = "subtitulo", EXTRA_SIMULAR = "simular",
            EXTRA_MIN = "minDigitos", EXTRA_MAX = "maxDigitos", EXTRA_LONGITUD = "longitud", EXTRA_PATRON = "patron",
            EXTRA_CLAVES = "claves", EXTRA_NO_NOMBRE = "noNombre", EXTRA_NO_CODIGO = "noCodigo", EXTRA_CONFIRMAR = "confirmar",
            EXTRA_VERTICAL = "vertical", EXTRA_FOTO = "foto", EXTRA_CAMARA = "camara",
            EXTRA_CONTINUO = "continuo", EXTRA_TIPO = "tipo", EXTRA_ESPERA_NOMBRE = "esperaNombre",
            EXTRA_DIGITOS_ID = "digitosId", EXTRA_ZOOM_FIJO = "zoomFijo";

    /** Los IDs de la base del personal que mandó la página (el plugin los deja aquí antes de abrir el lector) y el
     *  nombre de cada uno, en el mismo orden: con ellos se desempata un ID que una raya dejó en duda. */
    static volatile String[] idsDeLaBase = new String[0];
    static volatile String[] nombresDeLaBase = new String[0];

    private static final int VERDE = Color.rgb(76, 175, 80), AMARILLO = Color.rgb(255, 202, 40), BLANCO = Color.WHITE;

    private PreviewView vista;
    private Marco marco;
    private TextView tEstado, tTexto, tSub;
    private String subtitulo = "";
    private Button bLinterna, bCambiar;
    private Camera camara;
    private boolean linterna = false;

    /* Enfoque y zoom (ver arriba). zoomFijo es la regla para una cámara de foco fijo; zoomAuto, el que le toca a la
       cámara abierta (el que el guardia deja con dos dedos se recuerda mientras éste no cambie). */
    private static final float ZOOM_FIJO = 1.8f;
    private float zoomFijo = ZOOM_FIJO, zoomAuto = 1f;
    private volatile boolean focoFijo = false, conAutoenfoque = false;   // también los lee el hilo del análisis (consejo)
    private boolean escalando = false;
    private float minimoCm = 0f;                       // distancia mínima de enfoque (0: foco fijo o no se sabe)
    private volatile long textoEn = 0;                 // lo último legible (lo anota el hilo del análisis)
    private long enfoqueEn = 0, toqueEn = 0;           // el último enfoque al centro, el último toque
    private Runnable vigilaEnfoque;
    private ScaleGestureDetector pellizco;
    private static final String PREF_ZOOM = "zoom_", PREF_ZOOM_BASE = "zoom_base_";   // + frontal | trasera

    /* Cámara frontal o trasera. La pedida es la regla del servidor; la elegida, la que el guardia
       dejó con «Cambiar cámara» en este teléfono (vale mientras la regla no cambie). */
    private ProcessCameraProvider proveedor;
    private Preview preview;
    private ImageAnalysis analisis;
    private volatile boolean frontal = false;
    private String camaraPedida = "trasera";
    private static final String PREFS = "ca_lector", PREF_PEDIDA = "camara_pedida", PREF_ELEGIDA = "camara_elegida";
    /** El hilo del análisis (ver «Hilos» arriba). Lo de aquí hasta «Lectura continua» (reglas, estab, lo leído, las fotos)
     *  sólo se toca en él, salvo lo que se prepara en onCreate antes de que empiece. */
    private ExecutorService hilo;
    /** Corre lo que se le pasa al momento, en el hilo que lo pide (los avisos de ML Kit, que sólo pasan el trabajo al hilo). */
    private static final Executor DIRECTO = Runnable::run;
    private TextRecognizer lector;
    private final AnalizadorTarjeta.Reglas reglas = new AnalizadorTarjeta.Reglas();
    private AnalizadorTarjeta.Estabilizador estab;
    private int confirmarN = 3;                        // lecturas iguales para confirmar el ID (regla «confirmar»)
    private volatile boolean entregado = false, pausado = false;
    private String ultimoTexto = "";
    /* Lo que se ha leído en el recuadro del ID (los últimos distintos): si el guardia termina escribiéndolo a mano,
       va con el registro para saber qué vio la cámara (y ajustar el lector). */
    private final java.util.LinkedList<String> leidoRecuadro = new java.util.LinkedList<>();
    private AnalizadorTarjeta.Lectura confirmado = null;   // código ya seguro; se espera un momento por el nombre
    private long confirmadoEn = 0;
    private long esperaNombreMs = 1500;     // tras confirmar el ID, cuánto se espera por el nombre (0 con la base del personal)

    /* Lectura continua (equipo fijo) */
    private boolean continuo = false, cerradoAvisado = false;
    private String tipoContinuo = "entrada";
    private String ultimoEnviado = "";
    private long ultimoEnviadoEn = 0;
    private static final long MISMA_CREDENCIAL_MS = 6000;   // la misma credencial frente a la cámara no se reenvía
    private static final long AVISO_PROPIO_MS = 2500;       // si la página no responde en este tiempo, se muestra «Leída»
    private static WeakReference<LectorTarjetaActivity> actual = new WeakReference<>(null);
    private final Handler mano = new Handler(Looper.getMainLooper());
    private LinearLayout panel;
    private TextView pTitulo, pNombre, pLineas, pGrande, pGrandeTexto;
    private LinearLayout pObs;                                // la observación de la persona, en su recuadro ámbar
    private TextView pObsTitulo, pObsIconos, pObsTexto, pObsDetalle;
    private ToneGenerator pito;                               // el pitido al leer (volumen de medios)
    private Runnable ocultarPanel, avisoPropio;
    private long inicio;
    private int lecturas = 0;
    private int conRecuadro = 0;                               // imágenes en las que el recuadro azul se leyó aparte (RecuadroId)

    /* Foto de la credencial como evidencia: sale de la misma imagen de la cámara en la que se leyó
       el ID (no hace falta otra foto ni más tiempo). Mientras se ve un ID se guarda su imagen (de
       preferencia una en la que también se leyó el nombre); si no, una por segundo, que es la que
       queda si el ID se escribe a mano. */
    private boolean conFoto = true;
    private volatile byte[] fotoReciente = null;
    private volatile boolean leyoId = false, faltaFoto = false;
    private volatile long fotoEn = 0;
    private final Map<String, byte[]> fotoPorId = new HashMap<>();      // sólo en el hilo del análisis
    private byte[] fotoDudosa = null;                                    // la última con el ID en duda (sus opciones)
    private List<String> opcionesFotoDudosa = new ArrayList<>();
    private final Set<String> fotoConNombre = new HashSet<>();
    private static final long CADA_FOTO_MS = 1000, FOTO_ID_MS = 250;

    @Override
    protected void onCreate(Bundle guardado) {
        super.onCreate(guardado);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        inicio = SystemClock.elapsedRealtime();
        File[] viejas = carpetaEvidencia(this).listFiles();                 // por si alguna no se recogió
        if (viejas != null) for (File f : viejas) if (System.currentTimeMillis() - f.lastModified() > 3600_000L) f.delete();
        leerReglas(getIntent());
        armarPantalla();
        try { pito = new ToneGenerator(AudioManager.STREAM_MUSIC, 100); } catch (Exception e) { pito = null; }
        if (continuo) {
            actual = new WeakReference<>(this);
            getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
                @Override public void handleOnBackPressed() {
                    Toast.makeText(LectorTarjetaActivity.this, "Para salir, mantén presionado «Mantén para salir» 3 segundos.", Toast.LENGTH_SHORT).show();
                }
            });
        }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            terminarConError("Sin permiso para usar la cámara");
            return;
        }
        lector = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
        hilo = Executors.newSingleThreadExecutor(r -> new Thread(() -> {
            // Un poco menos de prioridad que la pantalla: el guardia siempre puede tocarla
            android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_DEFAULT + android.os.Process.THREAD_PRIORITY_LESS_FAVORABLE);
            r.run();
        }, "lector-analisis"));
        // La base del personal se prepara en el hilo del análisis, antes de la primera imagen (es lo primero en su fila). En
        // el hilo de la pantalla, con más de mil nombres, tardaba segundos en las tabletas y Android decía «no responde»
        final String[] ids = idsDeLaBase, noms = nombresDeLaBase;
        hilo.execute(() -> { reglas.ponerIds(ids); reglas.ponerNombres(ids, noms); });
        iniciarCamara();
    }

    private void leerReglas(Intent i) {
        reglas.minDigitos = Math.max(1, i.getIntExtra(EXTRA_MIN, reglas.minDigitos));
        reglas.maxDigitos = Math.max(reglas.minDigitos, i.getIntExtra(EXTRA_MAX, reglas.maxDigitos));
        reglas.longitud = Math.max(0, i.getIntExtra(EXTRA_LONGITUD, 0));
        reglas.digitosId = Math.max(0, Math.min(12, i.getIntExtra(EXTRA_DIGITOS_ID, 0)));
        // (los IDs y los nombres de la base se ponen en el hilo del análisis: ver onCreate)
        reglas.ponerPatron(i.getStringExtra(EXTRA_PATRON));
        String[] claves = i.getStringArrayExtra(EXTRA_CLAVES);
        if (claves != null && claves.length > 0) reglas.claves.addAll(AnalizadorTarjeta.Reglas.conjunto(claves));
        String[] noNombre = i.getStringArrayExtra(EXTRA_NO_NOMBRE);
        if (noNombre != null && noNombre.length > 0) reglas.noNombre.addAll(AnalizadorTarjeta.Reglas.conjunto(noNombre));
        String[] noCodigo = i.getStringArrayExtra(EXTRA_NO_CODIGO);
        if (noCodigo != null && noCodigo.length > 0) reglas.noCodigo.addAll(AnalizadorTarjeta.Reglas.conjunto(noCodigo));
        conFoto = i.getBooleanExtra(EXTRA_FOTO, true);
        continuo = i.getBooleanExtra(EXTRA_CONTINUO, false);
        tipoContinuo = "salida".equals(i.getStringExtra(EXTRA_TIPO)) ? "salida" : "entrada";
        esperaNombreMs = Math.max(0, Math.min(3000, i.getIntExtra(EXTRA_ESPERA_NOMBRE, 1500)));
        float zf = i.getFloatExtra(EXTRA_ZOOM_FIJO, 0f);                      // 0: la página no lo mandó
        zoomFijo = zf >= 1f ? Math.min(4f, zf) : ZOOM_FIJO;
        camaraPedida = "frontal".equalsIgnoreCase(i.getStringExtra(EXTRA_CAMARA)) ? "frontal" : "trasera";
        SharedPreferences sp = getSharedPreferences(PREFS, MODE_PRIVATE);
        String elegida = camaraPedida.equals(sp.getString(PREF_PEDIDA, "")) ? sp.getString(PREF_ELEGIDA, camaraPedida) : camaraPedida;
        frontal = "frontal".equals(elegida);
        confirmarN = Math.max(1, Math.min(6, i.getIntExtra(EXTRA_CONFIRMAR, 3)));
        estab = new AnalizadorTarjeta.Estabilizador(confirmarN, Math.max(10, confirmarN * 3), reglas);   // tolera imágenes borrosas; desempata con el nombre
    }

    /* ── Pantalla: cámara a todo lo alto, recuadro de la tarjeta, textos y botones ── */
    private int dp(float v) { return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics())); }

    @SuppressLint("ClickableViewAccessibility")
    private void armarPantalla() {
        FrameLayout raiz = new FrameLayout(this);
        raiz.setBackgroundColor(Color.BLACK);

        vista = new PreviewView(this);
        vista.setScaleType(PreviewView.ScaleType.FILL_CENTER);
        raiz.addView(vista, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        marco = new Marco(this);
        marco.vertical = getIntent().getBooleanExtra(EXTRA_VERTICAL, true);     // la credencial de acceso va de pie
        marco.frontal = frontal;
        raiz.addView(marco, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        // Con dos dedos, el zoom (este teléfono lo recuerda); un toque, enfocar ahí
        pellizco = new ScaleGestureDetector(this, new ScaleGestureDetector.SimpleOnScaleGestureListener() {
            @Override public boolean onScaleBegin(@NonNull ScaleGestureDetector d) { escalando = true; return camara != null; }
            @Override public boolean onScale(@NonNull ScaleGestureDetector d) {
                ZoomState z = camara == null ? null : camara.getCameraInfo().getZoomState().getValue();
                if (z == null) return false;
                float r = Math.max(Math.max(1f, z.getMinZoomRatio()), Math.min(z.getMaxZoomRatio(), z.getZoomRatio() * d.getScaleFactor()));
                camara.getCameraControl().setZoomRatio(r);
                return true;
            }
            @Override public void onScaleEnd(@NonNull ScaleGestureDetector d) {
                ZoomState z = camara == null ? null : camara.getCameraInfo().getZoomState().getValue();
                if (z == null) return;
                recordarZoom(z.getZoomRatio());
                Toast.makeText(LectorTarjetaActivity.this, String.format(java.util.Locale.US, "Zoom %.1f× · este teléfono lo recuerda", z.getZoomRatio()), Toast.LENGTH_SHORT).show();
            }
        });
        marco.setOnTouchListener((v, ev) -> {
            pellizco.onTouchEvent(ev);
            if (ev.getActionMasked() == MotionEvent.ACTION_DOWN) escalando = false;
            if (ev.getActionMasked() == MotionEvent.ACTION_UP && !escalando && camara != null) {   // tocar para enfocar
                toqueEn = SystemClock.elapsedRealtime();
                enfocar(ev.getX(), ev.getY());                      // una cámara de foco fijo no enfoca: se ignora
            }
            return true;
        });

        // Arriba: qué hacer
        LinearLayout arriba = new LinearLayout(this);
        arriba.setOrientation(LinearLayout.VERTICAL);
        arriba.setBackgroundColor(continuo ? colorDe("salida".equals(tipoContinuo) ? "azul" : "verde", 235) : Color.argb(150, 11, 37, 69));
        TextView tTitulo = texto(getIntent().getStringExtra(EXTRA_TITULO), continuo ? 30 : 20, true, BLANCO);
        if (continuo) tTitulo.setGravity(Gravity.CENTER_HORIZONTAL);
        subtitulo = getIntent().getStringExtra(EXTRA_SUBTITULO) == null ? "" : getIntent().getStringExtra(EXTRA_SUBTITULO);
        tSub = texto(subtitulo, 14, false, Color.argb(225, 255, 255, 255));
        arriba.addView(tTitulo);
        arriba.addView(tSub);
        FrameLayout.LayoutParams pa = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.TOP);
        raiz.addView(arriba, pa);

        // Abajo: lo que se va leyendo y los botones
        LinearLayout abajo = new LinearLayout(this);
        abajo.setOrientation(LinearLayout.VERTICAL);
        abajo.setBackgroundColor(Color.argb(190, 11, 37, 69));
        tEstado = texto(continuo ? "Acerca tu credencial al recuadro" : "Buscando el nombre y el ID…", 17, true, BLANCO);
        tTexto = texto("", 12, false, Color.argb(190, 255, 255, 255));
        tTexto.setMaxLines(3);
        tTexto.setEllipsize(TextUtils.TruncateAt.END);
        abajo.addView(tEstado);
        abajo.addView(tTexto);

        LinearLayout fila = new LinearLayout(this);
        fila.setOrientation(LinearLayout.HORIZONTAL);
        fila.setPadding(0, dp(10), 0, 0);
        Button bCancelar = boton("Cancelar", Color.argb(60, 255, 255, 255));
        bCancelar.setOnClickListener(v -> { setResult(RESULT_CANCELED); finish(); });
        Button bEscribir = boton("Escribir ID", Color.argb(60, 255, 255, 255));
        bEscribir.setOnClickListener(v -> escribirCodigo());
        bLinterna = boton("Linterna", Color.argb(60, 255, 255, 255));
        bLinterna.setVisibility(View.GONE);
        bLinterna.setOnClickListener(v -> {
            if (camara == null) return;
            linterna = !linterna;
            camara.getCameraControl().enableTorch(linterna);
            bLinterna.setText(linterna ? "Apagar luz" : "Linterna");
        });
        bCambiar = boton("Cambiar cámara", Color.argb(60, 255, 255, 255));
        bCambiar.setVisibility(View.GONE);                          // sólo si el teléfono tiene las dos
        bCambiar.setOnClickListener(v -> cambiarCamara());
        if (continuo) {                                           // equipo fijo: salir manteniendo 3 s
            bCancelar.setText("Mantén para salir");
            bCancelar.setOnClickListener(null);
            salirManteniendo(bCancelar);
            // «Escribir ID» se queda: una credencial dañada (rayas de la impresora) se registra sin cerrar la cámara
        }
        fila.addView(bCancelar, peso());
        fila.addView(bEscribir, peso());
        fila.addView(bLinterna, peso());
        fila.addView(bCambiar, peso());
        abajo.addView(fila);
        if (getIntent().getBooleanExtra(EXTRA_SIMULAR, false)) {
            Button bSimular = boton("Simular lectura (demo)", Color.argb(40, 255, 202, 40));
            bSimular.setOnClickListener(v -> pedirEntrega(null, false, true));
            LinearLayout.LayoutParams ps = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(46));
            ps.topMargin = dp(8);
            abajo.addView(bSimular, ps);
        }
        raiz.addView(abajo, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM));
        if (continuo) armarPanel(raiz);

        // Márgenes para la barra de estado y la de navegación (pantalla de borde a borde)
        ViewCompat.setOnApplyWindowInsetsListener(raiz, (v, insets) -> {
            Insets b = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            arriba.setPadding(dp(18) + b.left, dp(14) + b.top, dp(18) + b.right, dp(14));
            abajo.setPadding(dp(14) + b.left, dp(14), dp(14) + b.right, dp(14) + b.bottom);
            marco.margenes(b.top + dp(96), b.bottom + dp(170));
            return insets;
        });
        setContentView(raiz);
    }

    private TextView texto(String t, float sp, boolean negrita, int color) {
        TextView v = new TextView(this);
        v.setText(t == null ? "" : t);
        v.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        v.setTextColor(color);
        if (negrita) v.setTypeface(v.getTypeface(), android.graphics.Typeface.BOLD);
        v.setPadding(0, dp(2), 0, dp(2));
        return v;
    }
    private Button boton(String t, int fondo) {
        Button b = new Button(this);
        b.setText(t);
        b.setAllCaps(false);
        b.setTextColor(BLANCO);
        b.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        GradientDrawable g = new GradientDrawable();
        g.setColor(fondo);
        g.setCornerRadius(dp(12));
        b.setBackground(g);
        b.setMinHeight(dp(46));
        b.setMinWidth(0);
        b.setMinimumWidth(0);
        b.setPadding(dp(6), dp(2), dp(6), dp(2));
        b.setMaxLines(2);
        return b;
    }
    private LinearLayout.LayoutParams peso() {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, dp(52), 1f);
        p.setMargins(dp(4), 0, dp(4), 0);
        return p;
    }

    /* ── Cámara ── */
    private void iniciarCamara() {
        ListenableFuture<ProcessCameraProvider> futuro = ProcessCameraProvider.getInstance(this);
        futuro.addListener(() -> {
            try {
                proveedor = futuro.get();
                preview = new Preview.Builder().build();
                preview.setSurfaceProvider(vista.getSurfaceProvider());
                ResolutionSelector resolucion = new ResolutionSelector.Builder()
                        .setResolutionStrategy(new ResolutionStrategy(new Size(1920, 1080), ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER))
                        .build();
                analisis = new ImageAnalysis.Builder()
                        .setResolutionSelector(resolucion)
                        .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                        .build();
                analisis.setAnalyzer(hilo, this::analizar);
                enlazarCamara();
            } catch (Exception e) {
                terminarConError("No se pudo abrir la cámara: " + e.getMessage());
            }
        }, ContextCompat.getMainExecutor(this));
    }

    private boolean hayCamara(CameraSelector s) {
        try { return proveedor != null && proveedor.hasCamera(s); } catch (Exception e) { return false; }
    }

    /** Abre la cámara elegida (frontal o trasera); si el teléfono no la tiene, la otra. */
    private void enlazarCamara() {
        boolean hayFrontal = hayCamara(CameraSelector.DEFAULT_FRONT_CAMERA), hayTrasera = hayCamara(CameraSelector.DEFAULT_BACK_CAMERA);
        if (frontal && !hayFrontal) frontal = false;
        else if (!frontal && !hayTrasera && hayFrontal) frontal = true;
        bCambiar.setVisibility(hayFrontal && hayTrasera ? View.VISIBLE : View.GONE);
        if (linterna && camara != null) { try { camara.getCameraControl().enableTorch(false); } catch (Exception ignorada) { } }
        linterna = false;
        bLinterna.setText("Linterna");
        if (camara != null) camara.getCameraInfo().getCameraState().removeObservers(this);   // la que estaba
        proveedor.unbindAll();
        camara = proveedor.bindToLifecycle(this, frontal ? CameraSelector.DEFAULT_FRONT_CAMERA : CameraSelector.DEFAULT_BACK_CAMERA, preview, analisis);
        bLinterna.setVisibility(camara.getCameraInfo().hasFlashUnit() ? View.VISIBLE : View.GONE);   // la frontal no suele tener
        marco.frontal = frontal;
        marco.invalidate();
        // Cada vez que la cámara abre (también al volver a la app: Android le quita el zoom al cerrarla), su zoom y su enfoque
        final Camera esta = camara;
        prepararEnfoque(esta, false);                               // lo que se sabe de la cámara, ya (el aviso de arriba)
        camara.getCameraInfo().getCameraState().observe(this, estado -> {
            if (esta == camara && estado.getType() == CameraState.Type.OPEN) prepararEnfoque(esta, true);
        });
        vigilarEnfoque();
    }

    /* ── Enfoque y zoom ── */

    /**
     * Cómo enfoca la cámara abierta y el zoom que le toca. Foco fijo (no tiene enfoque automático, o su distancia mínima
     * de enfoque es 0): el zoom de la regla zoomFijo y el aviso de no acercar la credencial. Enfoque automático que no
     * enfoca de cerca (más de 11 cm): un poco de zoom, para que la credencial llene el recuadro desde donde sí enfoca
     * (hasta 1.8: con 2 o más algunos teléfonos pasan al lente de acercamiento, que enfoca todavía más lejos).
     */
    @OptIn(markerClass = ExperimentalCamera2Interop.class)
    private void prepararEnfoque(Camera c, boolean aplicar) {
        boolean fijo = false, af = false;
        float minimo = 0f;
        try {
            Camera2CameraInfo info = Camera2CameraInfo.from(c.getCameraInfo());
            int[] modos = info.getCameraCharacteristic(CameraCharacteristics.CONTROL_AF_AVAILABLE_MODES);
            Float dioptrias = info.getCameraCharacteristic(CameraCharacteristics.LENS_INFO_MINIMUM_FOCUS_DISTANCE);
            Integer calibracion = info.getCameraCharacteristic(CameraCharacteristics.LENS_INFO_FOCUS_DISTANCE_CALIBRATION);
            if (modos != null) for (int m : modos) {
                if (m == CameraCharacteristics.CONTROL_AF_MODE_AUTO || m == CameraCharacteristics.CONTROL_AF_MODE_CONTINUOUS_PICTURE
                        || m == CameraCharacteristics.CONTROL_AF_MODE_CONTINUOUS_VIDEO || m == CameraCharacteristics.CONTROL_AF_MODE_MACRO) af = true;
            }
            fijo = !af || (dioptrias != null && dioptrias <= 0f);          // «si el lente es de foco fijo, es 0»
            if (!fijo && dioptrias != null && (calibracion == null || calibracion != CameraCharacteristics.LENS_INFO_FOCUS_DISTANCE_CALIBRATION_UNCALIBRATED))
                minimo = 100f / dioptrias;                                   // en dioptrías (1/m): a centímetros
        } catch (Throwable t) {                                              // sin esos datos: se le pregunta a CameraX
            try {
                MeteringPoint p = new SurfaceOrientedMeteringPointFactory(1f, 1f).createPoint(.5f, .5f);
                af = c.getCameraInfo().isFocusMeteringSupported(new FocusMeteringAction.Builder(p, FocusMeteringAction.FLAG_AF).build());
                fijo = !af;
            } catch (Throwable t2) { fijo = false; af = false; }
        }
        focoFijo = fijo;
        conAutoenfoque = !fijo && af;
        minimoCm = minimo;
        zoomAuto = fijo ? zoomFijo : minimo > 11f ? Math.min(1.8f, (minimo + 3f) / 12f) : 1f;
        if (zoomAuto < 1.05f) zoomAuto = 1f;
        float zoom = zoomRecordado();
        ZoomState z = c.getCameraInfo().getZoomState().getValue();
        if (z != null) zoom = Math.max(Math.max(1f, z.getMinZoomRatio()), Math.min(z.getMaxZoomRatio(), zoom));
        tSub.setText(fijo ? subtitulo + (subtitulo.isEmpty() ? "" : "\n") + "Esta cámara no enfoca de cerca: no acerques la credencial, ponla a unos 30 cm, dentro del recuadro"
                            + (zoom > 1.05f ? " (la imagen ya viene ampliada)." : ".")
                          : subtitulo);
        if (!aplicar) return;
        if (z == null || Math.abs(z.getZoomRatio() - zoom) > 0.01f) {
            try { c.getCameraControl().setZoomRatio(zoom); } catch (Exception ignorada) { }
        }
        enfoqueEn = 0;                                                       // y enfoca al centro en cuanto se pueda
    }

    /** El zoom que el guardia dejó con dos dedos en esta cámara (si la regla no ha cambiado desde entonces); si no, el que le toca. */
    private float zoomRecordado() {
        SharedPreferences sp = getSharedPreferences(PREFS, MODE_PRIVATE);
        String k = frontal ? "frontal" : "trasera";
        if (Math.abs(sp.getFloat(PREF_ZOOM_BASE + k, -1f) - zoomAuto) > 0.01f) return zoomAuto;
        return sp.getFloat(PREF_ZOOM + k, zoomAuto);
    }
    private void recordarZoom(float zoom) {
        String k = frontal ? "frontal" : "trasera";
        getSharedPreferences(PREFS, MODE_PRIVATE).edit().putFloat(PREF_ZOOM + k, zoom).putFloat(PREF_ZOOM_BASE + k, zoomAuto).apply();
    }

    /** Enfoca (y mide la luz) en ese punto de la pantalla; una cámara de foco fijo no puede: se ignora. */
    private void enfocar(float x, float y) {
        if (camara == null || focoFijo) return;
        try {
            MeteringPoint p = vista.getMeteringPointFactory().createPoint(x, y, 0.25f);
            enfoqueEn = SystemClock.elapsedRealtime();
            camara.getCameraControl().startFocusAndMetering(new FocusMeteringAction.Builder(p, FocusMeteringAction.FLAG_AF | FocusMeteringAction.FLAG_AE)
                    .setAutoCancelDuration(3, TimeUnit.SECONDS).build());
        } catch (Exception ignorada) { }
    }

    /**
     * Con enfoque automático: si en casi 2 segundos no se ha leído nada de la credencial (ni el ID ni el nombre), se vuelve
     * a enfocar al centro del recuadro (a lo más cada 2.8 s, y no justo después de que el guardia tocó para enfocar). Así
     * la cámara no se queda enfocando el fondo cuando la credencial llega.
     */
    private void vigilarEnfoque() {
        if (vigilaEnfoque != null) mano.removeCallbacks(vigilaEnfoque);
        vigilaEnfoque = () -> {
            if (isFinishing() || isDestroyed()) return;
            long ahora = SystemClock.elapsedRealtime();
            if (conAutoenfoque && camara != null && !entregado && !pausado && getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.RESUMED)
                    && ahora - textoEn > 1800 && ahora - enfoqueEn > 2800 && ahora - toqueEn > 3500) {
                RectF h = marco.recuadro();
                enfocar(h.width() > 0 ? h.centerX() : vista.getWidth() / 2f, h.height() > 0 ? h.centerY() : vista.getHeight() / 2f);
            }
            mano.postDelayed(vigilaEnfoque, 700);
        };
        mano.postDelayed(vigilaEnfoque, 700);
    }

    /** Qué decirle al guardia cuando la credencial no se lee bien, según cómo enfoca la cámara. */
    private String consejo() {
        if (focoFijo) return "no la acerques tanto (esta cámara no enfoca de cerca), quieta y sin reflejos";
        if (conAutoenfoque) return "mantenla quieta" + (frontal ? ", sin reflejos" : "") + "; si se ve borrosa, tócala en la pantalla para enfocar";
        return frontal ? "mantenla quieta, sin reflejos" : "acércala o enfoca";
    }

    /** Botón «Cambiar cámara»: pasa a la otra y este teléfono la recuerda. */
    private void cambiarCamara() {
        if (proveedor == null || entregado) return;
        boolean antes = frontal;
        frontal = !frontal;
        try {
            enlazarCamara();
        } catch (Exception e) {                                    // si la otra no abre, se queda con la que estaba
            frontal = antes;
            try { enlazarCamara(); } catch (Exception e2) { terminarConError("No se pudo abrir la cámara: " + e2.getMessage()); return; }
        }
        getSharedPreferences(PREFS, MODE_PRIVATE).edit()
                .putString(PREF_PEDIDA, camaraPedida)
                .putString(PREF_ELEGIDA, frontal ? "frontal" : "trasera")
                .apply();
        tEstado.setText(frontal ? "Cámara frontal: muestra la credencial a la pantalla" : "Cámara trasera");
        tEstado.setTextColor(BLANCO);
        marco.color(BLANCO);
    }

    /**
     * Cada imagen de la cámara: el reconocimiento de la imagen completa (el nombre y, si no se ve el recuadro, el ID) y,
     * aparte, el del recuadro azul del ID recortado, ampliado y en negro sobre blanco (RecuadroId): de ahí sale el ID.
     * Los dos corren a la vez; cuando terminan, procesar (en este mismo hilo, el del análisis) junta sus renglones.
     */
    @OptIn(markerClass = ExperimentalGetImage.class)
    private void analizar(@NonNull ImageProxy imagen) {
        if (entregado || pausado || imagen.getImage() == null) { imagen.close(); return; }
        byte[] foto = null;
        RecuadroId.Recorte recorte = null;
        long ahora = SystemClock.elapsedRealtime();
        int rot = imagen.getImageInfo().getRotationDegrees();
        // El recuadro azul se busca leyendo sólo los píxeles necesarios de los planos de la cámara (RecuadroId.Yuv). La
        // versión 126 convertía CADA imagen completa a mapa de bits: en las tabletas llenaba la memoria varias veces por
        // segundo y la app dejaba de responder («AVBA Control de Accesos no responde»)
        try {
            if (reglas.digitosId > 0 && reglas.patron == null) recorte = recorteDelRecuadro(imagen, rot);
        } catch (Throwable t) {
            recorte = null;
        }
        // La foto de la credencial (como evidencia local): a lo más una por segundo, como siempre
        if (conFoto && ((leyoId && faltaFoto && ahora - fotoEn >= FOTO_ID_MS) || ahora - fotoEn >= CADA_FOTO_MS)) {
            try { foto = jpeg(imagen); fotoEn = ahora; } catch (Throwable t) { foto = null; }
        }
        final byte[] f = foto;
        final RecuadroId.Recorte rec = recorte;
        InputImage entrada = InputImage.fromMediaImage(imagen.getImage(), rot);
        Task<Text> completa = lector.process(entrada);
        // Lo leído se analiza en el hilo del análisis, nunca en el de la pantalla (ver «Hilos» arriba), y la imagen se cierra
        // al terminar: la cámara manda la siguiente sólo entonces, así nunca se juntan imágenes por analizar
        if (rec == null) {
            completa.addOnCompleteListener(DIRECTO, t -> analizarEnHilo(imagen, null, () -> {
                if (t.isSuccessful()) procesar(t.getResult(), null, null, f);
            }));
            return;
        }
        final Bitmap listo = Bitmap.createBitmap(rec.pixeles, rec.ancho, rec.alto, Bitmap.Config.ARGB_8888);
        Task<Text> delRecuadro = lector.process(InputImage.fromBitmap(listo, 0));
        Tasks.whenAllComplete(completa, delRecuadro).addOnCompleteListener(DIRECTO, x -> analizarEnHilo(imagen, listo, () -> {
            if (completa.isSuccessful()) procesar(completa.getResult(), delRecuadro.isSuccessful() ? delRecuadro.getResult() : null, rec, f);
        }));
    }

    /**
     * El análisis de lo que ML Kit leyó en una imagen, en el hilo del análisis. Al terminar (o si ese hilo ya no existe: la
     * pantalla se cerró) se cierra la imagen y se suelta el recorte del recuadro. Un error al analizar una imagen no detiene
     * la cámara: queda anotado para el diagnóstico y sigue la siguiente.
     */
    private void analizarEnHilo(ImageProxy imagen, Bitmap recorte, Runnable analisis) {
        Runnable r = () -> {
            try { analisis.run(); }
            catch (RuntimeException e) { anotarFalla(e); }
            finally { if (recorte != null) recorte.recycle(); imagen.close(); }
        };
        if (!alHilo(r)) { if (recorte != null) recorte.recycle(); imagen.close(); }
    }

    /** Lo pasa al hilo del análisis; false si ya no existe (la pantalla se está cerrando). */
    private boolean alHilo(Runnable r) {
        ExecutorService h = hilo;
        if (h == null || h.isShutdown()) return false;
        try { h.execute(r); return true; } catch (RejectedExecutionException e) { return false; }
    }

    private long fallaEn = 0;                                   // la última falla anotada (sólo el hilo del análisis)

    /** Anota para el diagnóstico (diagnostico.html) un error al analizar una imagen: su tipo y en qué parte del código, sin
     *  su mensaje (podría traer algo leído de la credencial). A lo más uno por minuto. */
    private void anotarFalla(Throwable e) {
        long ahora = SystemClock.elapsedRealtime();
        if (fallaEn != 0 && ahora - fallaEn < 60_000) return;
        fallaEn = ahora;
        try {
            StringBuilder s = new StringBuilder("Error al analizar una imagen de la cámara (la lectura siguió con la siguiente): ")
                    .append(e.getClass().getName()).append('\n');
            int n = 0;
            for (StackTraceElement el : e.getStackTrace()) { s.append("    at ").append(el).append('\n'); if (++n >= 30) break; }
            Vigilante.guardar(getApplicationContext(), "otro", s.toString());
        } catch (Throwable ignorada) { }
    }

    /**
     * El recuadro azul del ID en esta imagen (la cámara la da acostada: «rot» grados en el sentido del reloj para verla
     * derecha), recortado, ampliado y listo para el reconocimiento (ver RecuadroId); null si no se ve.
     */
    private int[] bufChico;                                     // la copia reducida, reutilizada imagen tras imagen (sólo el hilo del análisis)

    private RecuadroId.Recorte recorteDelRecuadro(ImageProxy imagen, int rot) {
        ImageProxy.PlaneProxy[] p = imagen.getPlanes();
        if (p == null || p.length < 3) return null;
        RecuadroId.Yuv yuv = new RecuadroId.Yuv(p[0].getBuffer(), p[0].getRowStride(), p[0].getPixelStride(),
                                                p[1].getBuffer(), p[1].getRowStride(), p[1].getPixelStride(),
                                                p[2].getBuffer(), p[2].getRowStride(), p[2].getPixelStride(), imagen.getWidth(), imagen.getHeight());
        boolean girada = rot == 90 || rot == 270;
        int wd = girada ? imagen.getHeight() : imagen.getWidth(), hd = girada ? imagen.getWidth() : imagen.getHeight();   // la imagen derecha
        int paso = Math.max(1, Math.round(Math.max(wd, hd) / 640f));
        RecuadroId.Imagen chica = RecuadroId.reducida(yuv, rot, paso, bufChico);      // reducida y derecha: para buscar el color
        bufChico = chica.px;
        RecuadroId.Caja c = RecuadroId.buscar(chica.px, chica.ancho, chica.alto);
        if (c == null) return null;
        RecuadroId.Caja caja = c.escalada(paso);
        int[] rect = RecuadroId.conMargen(caja, wd, hd);
        if (rect[2] < 4 || rect[3] < 4) return null;
        int[] pp = RecuadroId.region(yuv, rot, rect[0], rect[1], rect[2], rect[3]);   // sólo el recuadro con su margen, a tamaño real
        return RecuadroId.preparar(pp, rect[2], rect[3], caja.movida(-rect[0], -rect[1]), rect[0], rect[1], RecuadroId.escalaPara(caja.alto));
    }

    /**
     * Cada carácter del renglón con su caja en la imagen (Text.Symbol), en orden. Con ella el analizador
     * reconoce la raya de la impresora por su forma (mucho más delgada que cualquier número). Vacío si el
     * reconocimiento no la da: entonces se decide sólo por el texto.
     */
    private static List<AnalizadorTarjeta.Simbolo> simbolos(Text.Line ln) { return simbolos(ln, null); }

    /** Lo mismo para los renglones del recorte del recuadro: las cajas se regresan a la imagen completa (rec). */
    private static List<AnalizadorTarjeta.Simbolo> simbolos(Text.Line ln, RecuadroId.Recorte rec) {
        List<AnalizadorTarjeta.Simbolo> s = new ArrayList<>();
        try {
            for (Text.Element el : ln.getElements()) {
                for (Text.Symbol sim : el.getSymbols()) {
                    String t = sim.getText();
                    Rect b = sim.getBoundingBox();
                    if (t == null || t.length() != 1 || b == null) return new ArrayList<>();
                    if (rec == null) s.add(new AnalizadorTarjeta.Simbolo(t.charAt(0), b.left, b.top, b.right, b.bottom));
                    else s.add(new AnalizadorTarjeta.Simbolo(t.charAt(0), rec.xEnImagen(b.left), rec.yEnImagen(b.top), rec.xEnImagen(b.right), rec.yEnImagen(b.bottom)));
                }
            }
        } catch (RuntimeException e) {
            return new ArrayList<>();
        }
        return s;
    }

    /**
     * Lo que ML Kit leyó en una imagen, EN EL HILO DEL ANÁLISIS: el ID y el nombre (con la base del personal), la foto que le
     * toca y qué decirle al guardia. Lo de la pantalla viaja en un Paso al hilo principal (mostrar → aplicar).
     */
    private void procesar(Text texto, Text enRecuadro, RecuadroId.Recorte rec, byte[] foto) {
        if (entregado || pausado || isFinishing() || isDestroyed()) return;
        if (foto != null) fotoReciente = foto;
        lecturas++;
        List<AnalizadorTarjeta.Linea> lineas = new ArrayList<>();
        // Lo leído en el recorte del recuadro azul, con sus cajas en la imagen completa: de aquí sale el ID
        if (enRecuadro != null && rec != null) {
            for (Text.TextBlock bloque : enRecuadro.getTextBlocks())
                for (Text.Line ln : bloque.getLines()) {
                    Rect r = ln.getBoundingBox();
                    if (r == null) continue;
                    lineas.add(new AnalizadorTarjeta.Linea(ln.getText(), rec.yEnImagen(r.top), rec.xEnImagen(r.left),
                            Math.max(1, Math.round(r.height() / (float) rec.escala)), Math.round(r.width() / (float) rec.escala), simbolos(ln, rec), true));
                }
            if (!lineas.isEmpty()) conRecuadro++;
        }
        for (Text.TextBlock bloque : texto.getTextBlocks()) {
            for (Text.Line ln : bloque.getLines()) {
                Rect r = ln.getBoundingBox();
                if (r == null) continue;
                lineas.add(new AnalizadorTarjeta.Linea(ln.getText(), r.top, r.left, r.height(), r.width(), simbolos(ln)));
            }
        }
        if (!lineas.isEmpty()) ultimoTexto = AnalizadorTarjeta.unir(lineas);
        AnalizadorTarjeta.Lectura l = AnalizadorTarjeta.analizar(lineas, reglas);
        if (l.codigo != null || !l.opciones.isEmpty() || l.nombre != null || l.enRecuadro != null)
            textoEn = SystemClock.elapsedRealtime();                         // algo de la credencial se lee: no hace falta enfocar
        if (l.enRecuadro != null && !l.enRecuadro.isEmpty()) {
            String x = l.enRecuadro.length() > 30 ? l.enRecuadro.substring(0, 30) : l.enRecuadro;
            leidoRecuadro.remove(x);
            leidoRecuadro.addLast(x);
            while (leidoRecuadro.size() > 4) leidoRecuadro.removeFirst();
        }
        if (foto != null && l.codigo != null) {                              // la credencial a la vista, con su ID legible
            boolean conNombre = l.nombre != null;
            if (!fotoPorId.containsKey(l.codigo) || (conNombre && !fotoConNombre.contains(l.codigo))) {
                if (fotoPorId.size() >= 6 && !fotoPorId.containsKey(l.codigo)) { fotoPorId.clear(); fotoConNombre.clear(); }
                fotoPorId.put(l.codigo, foto);
                if (conNombre) fotoConNombre.add(l.codigo);
            }
        }
        if (foto != null && l.codigo == null && !l.opciones.isEmpty()) {   // ID en duda: puede resolverlo otra imagen
            fotoDudosa = foto;
            opcionesFotoDudosa = new ArrayList<>(l.opciones);
        }
        leyoId = l.codigo != null || !l.opciones.isEmpty();
        faltaFoto = l.codigo != null ? !fotoConNombre.contains(l.codigo) : !l.opciones.isEmpty();
        AnalizadorTarjeta.Lectura ok = estab.agregar(l);
        if (confirmado == null && ok != null) { confirmado = ok; confirmadoEn = SystemClock.elapsedRealtime(); }
        Paso p = new Paso();
        p.texto = ultimoTexto.replace("\n", " · ");
        if (confirmado != null) {
            // El código ya es seguro: se entrega en cuanto hay nombre (o tras un momento sin él)
            String nombre = estab.nombreProbable(confirmado.codigo);
            if (nombre != null || SystemClock.elapsedRealtime() - confirmadoEn >= esperaNombreMs) {
                mostrar(paraEntregar(confirmado.codigo, nombre, false, false));
                return;
            }
            mostrar(p.estado("ID " + confirmado.codigo + " — falta leer el nombre…", AMARILLO, AMARILLO));
            return;
        }
        // Lo que se va leyendo, para que el guardia sepa que sí está viendo la tarjeta
        String espera = estab.faltaNombre(), imposible = estab.imposible(), esperando = estab.esperando();
        if (imposible != null) {
            // Un número más alto que el último ID de la base + 300: no es de nadie, es una lectura equivocada
            p.estado("Leo el ID " + imposible + ", que no existe (la base llega al " + String.format(java.util.Locale.ROOT, "%05d", reglas.maxId)
                    + "): vuelve a mostrar el recuadro azul, " + consejo() + ", o toca «Escribir ID».", AMARILLO, AMARILLO);
        } else if (espera != null) {
            // El ID ya se juntó, pero junto con él se leyó exactamente el nombre de OTRA persona de la base (una raya
            // puede dejar limpio el número de otra persona): no se confirma hasta leer el suyo
            p.estado("ID " + espera + " — el NOMBRE leído es de otra persona: deja ver bien el recuadro y el nombre"
                    + (frontal ? ", quieta y sin reflejos" : "") + ", o toca «Escribir ID».", AMARILLO, AMARILLO);
        } else if (esperando != null) {
            // Ya junta las lecturas; unas más porque no está en la base o el nombre leído no es el suyo (se confirma igual)
            p.estado("ID " + esperando + (("fuera".equals(estab.motivoEspera()) ? " — no está en la base del personal" : " — el nombre leído no es el suyo")
                    + ": confirmando…"), AMARILLO, AMARILLO);
        } else if (l.codigo != null) {
            p.estado("ID " + l.codigo + (l.nombre != null ? " · " + l.nombre : "") + " — confirmando…", AMARILLO, AMARILLO);
        } else if (!l.opciones.isEmpty() && l.nombre == null && !reglas.nombres.isEmpty()) {
            // Una raya deja el número en duda y el nombre (que dice cuál es) todavía no se lee
            p.estado((l.opciones.size() <= 3 ? "Puede ser el ID " + TextUtils.join(" o ", l.opciones)
                                             : "Una raya tapa un número del ID")
                    + ": deja ver también el NOMBRE de la credencial" + (frontal ? ", quieta y sin reflejos" : "")
                    + ", o toca «Escribir ID».", AMARILLO, BLANCO);
        } else if (l.enRecuadro != null) {
            // Se ve el recuadro del ID pero el número no es seguro: se dice qué se lee (ayuda a saber qué pasa)
            String c = consejo();
            p.estado("En el recuadro leo «" + l.enRecuadro + "»: no se distingue el ID. "
                    + Character.toUpperCase(c.charAt(0)) + c.substring(1) + ", o toca «Escribir ID».", AMARILLO, BLANCO);
        } else if (l.nombre != null) {
            p.estado(l.nombre + " — falta el ID; " + consejo(), BLANCO, BLANCO);
        } else {
            p.estado(lineas.isEmpty() ? "Buscando el nombre y el ID…"
                    : focoFijo ? "Mantén la credencial quieta dentro del recuadro, sin acercarla de más"
                    : (frontal ? "Mantén la credencial quieta dentro del recuadro" : "Acerca la credencial y mantenla quieta"), BLANCO, BLANCO);
        }
        mostrar(p);
    }

    /** Lo que el hilo del análisis le pide a la pantalla (aplicar, en el hilo principal). */
    private static final class Paso {
        String estado, texto;                   // la línea de estado (con su color y el del recuadro) y lo que se va leyendo; null: no cambian
        int colorEstado = BLANCO, colorMarco = BLANCO;
        Intent resultado;                       // sin lectura continua: la credencial ya leída (o escrita), el resultado de la pantalla
        JSObject lectura;                       // con lectura continua: lo que se le manda a la página
        String codigo, nombre;
        boolean simulado;
        Paso estado(String t, int deTexto, int deRecuadro) { estado = t; colorEstado = deTexto; colorMarco = deRecuadro; return this; }
    }

    /** Del hilo del análisis a la pantalla (en orden: Handler del hilo principal). */
    private void mostrar(Paso p) { if (p != null) mano.post(() -> aplicar(p)); }

    private void escribirCodigo() {
        pausado = true;
        EditText e = new EditText(this);
        e.setInputType(InputType.TYPE_CLASS_NUMBER);
        boolean cinco = reglas.digitosId > 0 && reglas.patron == null;
        e.setHint(cinco ? "Los " + reglas.digitosId + " números del recuadro azul" : "Número del ID");
        if (cinco) e.setFilters(new InputFilter[] { new InputFilter.LengthFilter(reglas.digitosId) });   // ni uno más
        FrameLayout caja = new FrameLayout(this);
        caja.setPadding(dp(22), dp(6), dp(22), 0);
        caja.addView(e);
        AlertDialog d = new AlertDialog.Builder(this)
                .setTitle("Escribir el ID")
                .setMessage(cinco ? "Si la credencial no se lee, escribe el ID tal como está en el recuadro azul (" + reglas.digitosId + " números, con sus ceros)."
                                  : "Si la credencial no se lee, escribe el número del ID (el del recuadro azul).")
                .setView(caja)
                .setPositiveButton("Aceptar", (dlg, w) -> {
                    String c = e.getText().toString().replaceAll("\\D", "");
                    if (c.isEmpty()) pausado = false;
                    else {
                        if (continuo) pausado = false;                     // con lectura continua la cámara sigue abierta
                        pedirEntrega(c, true, false);
                    }
                })
                .setNegativeButton("Cancelar", (dlg, w) -> pausado = false)
                .setOnCancelListener(dlg -> pausado = false)
                .create();
        d.show();
        e.requestFocus();
    }

    /** «Escribir ID» o la lectura simulada de la demo (en el hilo principal): se arma en el hilo del análisis, donde está lo
     *  leído de la credencial (qué veía la cámara, su foto). */
    private void pedirEntrega(String codigo, boolean manual, boolean simulado) {
        alHilo(() -> mostrar(paraEntregar(codigo, null, manual, simulado)));
    }

    /**
     * La credencial ya leída (o el ID escrito a mano, o la lectura simulada), con lo que se juntó de ella, EN EL HILO DEL
     * ANÁLISIS. Sin lectura continua (o simulada), la pantalla queda entregada y la foto va a un archivo; con lectura continua,
     * lo que se manda a la página, y queda lista para la siguiente persona. null: nada que hacer (ya se entregó, o es la misma
     * credencial que sigue frente a la cámara).
     */
    private Paso paraEntregar(String codigo, String nombre, boolean manual, boolean simulado) {
        long ahora = SystemClock.elapsedRealtime();
        // ¿El nombre se leyó junto con ese ID? Si no (lectura continua), es el más leído desde la credencial anterior y puede
        // ser de otra persona. Y lo que dijo la base de él (nombreConfirma / nombreAjeno): evidencia para la página y el
        // servidor, que validan el ID con ella (nunca frenó la lectura)
        boolean conId = !manual && nombre != null && nombre.equals(estab.nombreDe(codigo));
        boolean confirma = !manual && confirmado != null && confirmado.nombreConfirma;
        boolean ajeno = !manual && confirmado != null && confirmado.nombreAjeno;
        String leido = manual && !leidoRecuadro.isEmpty() ? TextUtils.join(" · ", leidoRecuadro) : null;   // qué veía la cámara
        Paso p = new Paso();
        p.codigo = codigo;
        p.nombre = nombre;
        p.simulado = simulado;
        if (!continuo || simulado) {
            if (entregado) return null;
            entregado = true;
            Intent datos = new Intent();
            datos.putExtra("codigo", codigo == null ? "" : codigo);
            datos.putExtra("nombre", nombre == null ? "" : nombre);
            datos.putExtra("nombreConId", conId);
            datos.putExtra("nombreConfirma", confirma);
            datos.putExtra("nombreAjeno", ajeno);
            datos.putExtra("recuadro", conRecuadro);                    // en cuántas imágenes se leyó el recuadro azul aparte
            datos.putExtra("texto", ultimoTexto);
            datos.putExtra("manual", manual);
            datos.putExtra("simulado", simulado);
            datos.putExtra("lecturas", lecturas);
            datos.putExtra("ms", ahora - inicio);
            datos.putExtra("camara", frontal ? "frontal" : "trasera");
            if (leido != null) datos.putExtra("leido", leido);
            if (conFoto && !simulado) {
                String ruta = guardarFoto(fotoDe(codigo));
                if (ruta != null) datos.putExtra("foto", ruta);
            }
            p.resultado = datos;
            return p;
        }
        if (!manual && codigo.equals(ultimoEnviado) && ahora - ultimoEnviadoEn < MISMA_CREDENCIAL_MS) {
            ultimoEnviadoEn = ahora;                                 // sigue frente a la cámara: no se reenvía
            reiniciarLectura();
            return null;
        }
        ultimoEnviado = codigo;
        ultimoEnviadoEn = ahora;
        JSObject d = new JSObject();
        d.put("codigo", codigo);
        d.put("nombre", nombre == null ? "" : nombre);
        d.put("nombreConId", conId);
        d.put("nombreConfirma", confirma);
        d.put("nombreAjeno", ajeno);
        d.put("recuadro", conRecuadro);
        d.put("texto", ultimoTexto);
        d.put("manual", manual);
        d.put("continuo", true);
        d.put("tipo", tipoContinuo);
        d.put("lecturas", lecturas);
        d.put("ms", ahora - inicio);
        d.put("camara", frontal ? "frontal" : "trasera");
        if (leido != null) d.put("leido", leido);
        if (conFoto) {
            byte[] f = fotoDe(codigo);
            if (f != null && f.length > 0) d.put("foto", Base64.encodeToString(f, Base64.NO_WRAP));
        }
        p.lectura = d;
        reiniciarLectura();
        return p;
    }

    /** En el hilo principal: lo que pidió el hilo del análisis (ver Paso). */
    private void aplicar(Paso p) {
        if (isFinishing() || isDestroyed()) return;
        if (p.resultado != null) {                                   // sin lectura continua: ya se leyó
            setResult(RESULT_OK, p.resultado);
            if (p.simulado) { finish(); return; }
            pitar(false);                                              // «ya se leyó»
            marco.color(VERDE);
            tEstado.setTextColor(VERDE);
            tEstado.setText("Leída: " + (p.nombre != null && !p.nombre.isEmpty() ? p.nombre + " · " : "") + "ID " + p.codigo);
            marco.performHapticFeedback(Build.VERSION.SDK_INT >= 30 ? HapticFeedbackConstants.CONFIRM : HapticFeedbackConstants.LONG_PRESS);
            marco.postDelayed(this::finish, 450);
            return;
        }
        if (p.lectura != null) {                                     // lectura continua: a la página, y lista para la siguiente
            LectorTarjetaPlugin.emitir("lectura", p.lectura);
            pitar(false);                                              // «ya se leyó», al momento
            marco.performHapticFeedback(Build.VERSION.SDK_INT >= 30 ? HapticFeedbackConstants.CONFIRM : HapticFeedbackConstants.LONG_PRESS);
            // Si la página no contesta a tiempo (sin señal no importa: registra en el teléfono), se avisa aquí
            final String cod = p.codigo, nom = p.nombre == null ? "" : p.nombre;
            if (avisoPropio != null) mano.removeCallbacks(avisoPropio);
            avisoPropio = () -> pintarPanel(("salida".equals(tipoContinuo) ? "SALIDA" : "ENTRADA") + " LEÍDA", nom, "ID " + cod,
                    "salida".equals(tipoContinuo) ? "azul" : "verde", 2500, "ok", "", "");
            mano.postDelayed(avisoPropio, AVISO_PROPIO_MS);
            tEstado.setText("ID " + p.codigo + " — registrando…");
            tEstado.setTextColor(VERDE);
            marco.color(VERDE);
            return;
        }
        if (p.estado != null) {
            tEstado.setText(p.estado);
            tEstado.setTextColor(p.colorEstado);
            marco.color(p.colorMarco);
        }
        if (p.texto != null) tTexto.setText(p.texto);
    }

    /* ── Foto de evidencia ── */
    static File carpetaEvidencia(android.content.Context c) {
        File d = new File(c.getCacheDir(), "evidencia");
        if (!d.isDirectory()) d.mkdirs();
        return d;
    }

    private static String sinCeros(String c) {
        String x = c == null ? "" : c.trim();
        if (!x.matches("\\d+")) return x;
        x = x.replaceFirst("^0+", "");
        return x.isEmpty() ? "0" : x;
    }

    /** La imagen en la que se leyó ese ID (aunque se haya escrito a mano sin los ceros); si no hay, la más reciente. */
    private byte[] fotoDe(String codigo) {
        if (codigo != null) {
            byte[] f = fotoPorId.get(codigo);
            if (f != null) return f;
            String k = sinCeros(codigo);
            for (Map.Entry<String, byte[]> e : fotoPorId.entrySet()) if (sinCeros(e.getKey()).equals(k)) return e.getValue();
            if (fotoDudosa != null) for (String o : opcionesFotoDudosa) if (sinCeros(o).equals(k)) return fotoDudosa;
        }
        return fotoReciente;
    }

    /** ¿La cámara está abierta? (para el diagnóstico: en qué pantalla se trabó la app). */
    static boolean camaraAbierta() {
        LectorTarjetaActivity a = actual == null ? null : actual.get();
        return a != null && !a.isFinishing() && !a.isDestroyed();
    }

    /** La imagen de la cámara como JPEG de hasta 1440 px, derecha (como la ve el guardia). */
    private static byte[] jpeg(ImageProxy img) {
        Bitmap b = img.toBitmap();
        try { return jpeg(b, img.getImageInfo().getRotationDegrees()); } finally { b.recycle(); }
    }

    /** La imagen de la cámara (ya como Bitmap) como JPEG de hasta 1440 px, derecha (como la ve el guardia). No recicla «b». */
    private static byte[] jpeg(Bitmap b, int rot) {
        float k = Math.min(1f, 1440f / Math.max(b.getWidth(), b.getHeight()));
        Matrix m = new Matrix();
        if (k < 1f) m.postScale(k, k);
        if (rot != 0) m.postRotate(rot);
        Bitmap r = m.isIdentity() ? b : Bitmap.createBitmap(b, 0, 0, b.getWidth(), b.getHeight(), m, true);
        ByteArrayOutputStream o = new ByteArrayOutputStream(220 * 1024);
        r.compress(Bitmap.CompressFormat.JPEG, 80, o);
        if (r != b) r.recycle();
        return o.toByteArray();
    }

    /** Se entrega por un archivo temporal (no cabe con seguridad en el resultado); el plugin lo lee y lo borra. */
    private String guardarFoto(byte[] f) {
        if (f == null || f.length == 0) return null;
        try {
            File a = new File(carpetaEvidencia(this), "credencial-" + System.currentTimeMillis() + ".jpg");
            try (FileOutputStream o = new FileOutputStream(a)) { o.write(f); }
            return a.getAbsolutePath();
        } catch (Exception e) {
            return null;
        }
    }

    private void terminarConError(String mensaje) {
        Intent datos = new Intent();
        datos.putExtra("error", mensaje);
        setResult(RESULT_CANCELED, datos);
        finish();
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        if (vigilaEnfoque != null) mano.removeCallbacks(vigilaEnfoque);
        if (lector != null) lector.close();
        if (hilo != null) hilo.shutdown();
        if (continuo) {
            mano.removeCallbacksAndMessages(null);
            if (actual.get() == this) actual = new WeakReference<>(null);
            avisarCerrado();
        }
        if (pito != null) { pito.release(); pito = null; }
    }

    /* ══ Lectura continua (equipo fijo de entrada o de salida) ══════════════ */

    /* (Cada credencial leída se le manda a la página desde paraEntregar, en el hilo del análisis, y aplicar, en el principal.) */

    /** Lista para la siguiente persona: se olvida lo leído (menos la última credencial enviada). En el hilo del análisis. */
    private void reiniciarLectura() {
        confirmado = null;
        estab = new AnalizadorTarjeta.Estabilizador(confirmarN, Math.max(10, confirmarN * 3), reglas);   // tolera imágenes borrosas; desempata con el nombre
        leidoRecuadro.clear();
        fotoPorId.clear();
        fotoConNombre.clear();
        fotoReciente = null;
        fotoDudosa = null;
        opcionesFotoDudosa = new ArrayList<>();
        fotoEn = 0;                                                  // la siguiente persona: foto desde su primera imagen
        leyoId = false;
        faltaFoto = false;
        inicio = SystemClock.elapsedRealtime();
        lecturas = 0;
        conRecuadro = 0;
    }

    /** La base nueva del personal (desde LectorTarjetaPlugin.base): la lectura continua abierta la usa desde la
     *  siguiente imagen. Se prepara en el hilo del análisis (donde se usa), entre una imagen y otra: nunca en el de la
     *  pantalla, que con la base completa se trababa. */
    static boolean cambiarBase(String[] ids, String[] nombres) {
        idsDeLaBase = ids;
        nombresDeLaBase = nombres;
        LectorTarjetaActivity a = actual.get();
        if (a == null || a.isFinishing()) return false;
        return a.alHilo(() -> { a.reglas.ponerIds(ids); a.reglas.ponerNombres(ids, nombres); });
    }

    /** La página dice qué mostrar de la lectura (desde LectorTarjetaPlugin.mostrar). */
    static boolean mostrarEnPantalla(JSObject d) {
        LectorTarjetaActivity a = actual.get();
        if (a == null || a.isFinishing()) return false;
        a.runOnUiThread(() -> a.mostrarResultado(d));
        return true;
    }
    static void detenerContinuo() {
        LectorTarjetaActivity a = actual.get();
        if (a != null) a.runOnUiThread(a::finish);
    }
    private void mostrarResultado(JSObject d) {
        if (avisoPropio != null) mano.removeCallbacks(avisoPropio);
        StringBuilder lineas = new StringBuilder();
        JSONArray l = d.optJSONArray("lineas");
        if (l != null) for (int i = 0; i < l.length(); i++) { if (lineas.length() > 0) lineas.append('\n'); lineas.append(l.optString(i, "")); }
        long ms = (long) Math.max(800, Math.min(8000, d.optDouble("segundos", 2.5) * 1000));
        // «grande»: los permisos de la persona como iconos MUY a la vista (herramienta, celular, computadora…), con su letrero.
        // «obs…»: su observación (lo que se le pidió quitarse: cadena, reloj…), en un recuadro ámbar
        pintarPanel(d.optString("titulo", ""), d.optString("nombre", ""), lineas.toString(), d.optString("color", "verde"), ms, d.optString("sonido", "ok"),
                d.optString("grande", ""), d.optString("grandeTexto", ""),
                new String[] { d.optString("obsTitulo", ""), d.optString("obsIconos", ""), d.optString("obsTexto", ""), d.optString("obsDetalle", "") });
    }
    private void pintarPanel(String titulo, String nombre, String lineas, String color, long ms, String sonido, String grande, String grandeTexto) {
        pintarPanel(titulo, nombre, lineas, color, ms, sonido, grande, grandeTexto, new String[] { "", "", "", "" });
    }
    private void pintarPanel(String titulo, String nombre, String lineas, String color, long ms, String sonido, String grande, String grandeTexto, String[] obs) {
        if (panel == null) return;
        GradientDrawable g = new GradientDrawable();
        g.setColor(colorDe(color, 242));
        g.setCornerRadius(dp(22));
        panel.setBackground(g);
        pTitulo.setText(titulo);
        pNombre.setText(nombre);
        pNombre.setVisibility(nombre.isEmpty() ? View.GONE : View.VISIBLE);
        pLineas.setText(lineas);
        pLineas.setVisibility(lineas.isEmpty() ? View.GONE : View.VISIBLE);
        pGrande.setText(grande);
        pGrande.setVisibility(grande.isEmpty() ? View.GONE : View.VISIBLE);
        pGrandeTexto.setText(grandeTexto);
        pGrandeTexto.setVisibility(grandeTexto.isEmpty() ? View.GONE : View.VISIBLE);
        TextView[] po = { pObsTitulo, pObsIconos, pObsTexto, pObsDetalle };
        boolean hayObs = false;
        for (int i = 0; i < po.length; i++) {
            String t = obs != null && i < obs.length && obs[i] != null ? obs[i] : "";
            po[i].setText(t);
            po[i].setVisibility(t.isEmpty() ? View.GONE : View.VISIBLE);
            if (!t.isEmpty() && i >= 2) hayObs = true;
        }
        pObs.setVisibility(hayObs ? View.VISIBLE : View.GONE);
        panel.setVisibility(View.VISIBLE);
        if ("aviso".equals(sonido)) pitar(true);                        // el pitido normal ya sonó al leer
        if (ocultarPanel != null) mano.removeCallbacks(ocultarPanel);
        ocultarPanel = () -> {
            panel.setVisibility(View.GONE);
            tEstado.setText("Acerca tu credencial al recuadro");
            tEstado.setTextColor(BLANCO);
            marco.color(BLANCO);
        };
        mano.postDelayed(ocultarPanel, ms);
    }
    /** El pitido: uno corto al leer una credencial; el de «hay algo que ver» (aviso) es otro tono, más largo. */
    private void pitar(boolean aviso) {
        if (pito == null) return;
        try { pito.startTone(aviso ? ToneGenerator.TONE_PROP_NACK : ToneGenerator.TONE_PROP_BEEP, aviso ? 400 : 150); } catch (Exception ignorada) { }
    }
    private static int colorDe(String c, int alfa) {
        switch (c == null ? "" : c) {
            case "azul":     return Color.argb(alfa, 24, 95, 165);
            case "amarillo": return Color.argb(alfa, 180, 83, 9);
            case "rojo":     return Color.argb(alfa, 163, 45, 45);
            default:         return Color.argb(alfa, 47, 107, 30);   // verde
        }
    }
    /** El recuadro grande con el resultado, sobre la cámara. */
    private void armarPanel(FrameLayout raiz) {
        panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setGravity(Gravity.CENTER_HORIZONTAL);
        panel.setPadding(dp(20), dp(22), dp(20), dp(22));
        pTitulo = texto("", 28, true, BLANCO);
        pNombre = texto("", 23, true, BLANCO);
        pLineas = texto("", 18, false, BLANCO);
        pGrande = texto("", 64, false, BLANCO);          // los iconos de los permisos, en grande
        pGrandeTexto = texto("", 20, true, BLANCO);      // y su letrero (HERRAMIENTA · CELULAR…)
        // La observación: recuadro ámbar claro, muy a la vista sobre el color del panel
        pObs = new LinearLayout(this);
        pObs.setOrientation(LinearLayout.VERTICAL);
        pObs.setGravity(Gravity.CENTER_HORIZONTAL);
        pObs.setPadding(dp(14), dp(8), dp(14), dp(10));
        GradientDrawable fo = new GradientDrawable();
        fo.setColor(Color.rgb(255, 244, 219));
        fo.setStroke(dp(3), Color.rgb(240, 168, 37));
        fo.setCornerRadius(dp(16));
        pObs.setBackground(fo);
        int cafe = Color.rgb(92, 58, 0);
        pObsTitulo = texto("", 20, true, Color.rgb(138, 75, 0));      // ⚠ OBSERVACIÓN
        pObsIconos = texto("", 44, false, cafe);                       // 📿 ⌚
        pObsTexto = texto("", 22, true, cafe);                         // CADENA O COLLAR · RELOJ
        pObsDetalle = texto("", 16, false, cafe);                      // «comentario» · anotada hoy 06:10 · quién
        for (TextView t : new TextView[] { pObsTitulo, pObsIconos, pObsTexto, pObsDetalle }) { t.setGravity(Gravity.CENTER_HORIZONTAL); pObs.addView(t); }
        pObs.setVisibility(View.GONE);
        LinearLayout.LayoutParams lo = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lo.setMargins(0, dp(8), 0, dp(6));
        for (TextView t : new TextView[] { pTitulo, pNombre }) { t.setGravity(Gravity.CENTER_HORIZONTAL); panel.addView(t); }
        panel.addView(pObs, lo);
        for (TextView t : new TextView[] { pGrande, pGrandeTexto, pLineas }) { t.setGravity(Gravity.CENTER_HORIZONTAL); panel.addView(t); }
        pGrande.setPadding(0, dp(6), 0, 0);
        pGrande.setVisibility(View.GONE);
        pGrandeTexto.setVisibility(View.GONE);
        pNombre.setPadding(0, dp(10), 0, dp(4));
        pLineas.setLineSpacing(0, 1.15f);
        panel.setVisibility(View.GONE);
        FrameLayout.LayoutParams pp = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.CENTER);
        pp.setMargins(dp(18), 0, dp(18), 0);
        raiz.addView(panel, pp);
    }
    /** «Mantén para salir»: hay que tenerlo presionado 3 segundos (que nadie lo cierre por accidente). */
    @SuppressLint("ClickableViewAccessibility")
    private void salirManteniendo(Button b) {
        final Runnable salir = () -> { avisarCerrado(); finish(); };
        b.setOnTouchListener((v, ev) -> {
            if (ev.getAction() == MotionEvent.ACTION_DOWN) { b.setText("Sigue presionando…"); mano.postDelayed(salir, 3000); }
            else if (ev.getAction() == MotionEvent.ACTION_UP || ev.getAction() == MotionEvent.ACTION_CANCEL) { b.setText("Mantén para salir"); mano.removeCallbacks(salir); }
            return true;
        });
    }
    private void avisarCerrado() {
        if (cerradoAvisado) return;
        cerradoAvisado = true;
        LectorTarjetaPlugin.emitir("cerrado", new JSObject());
    }

    /** Sombra alrededor de un recuadro del tamaño de una tarjeta (85.6 × 54 mm), de pie o acostada.
     *  Con la cámara frontal el recuadro es más chico: la credencial se pone un poco más lejos, donde
     *  esa cámara (casi siempre de foco fijo y más abierta) la ve nítida. */
    static final class Marco extends View {
        private final Paint sombra = new Paint(), borde = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final RectF hueco = new RectF();
        private int arriba = 0, abajo = 0;
        boolean vertical = true, frontal = false;
        Marco(android.content.Context c) {
            super(c);
            sombra.setColor(Color.argb(120, 0, 0, 0));
            borde.setStyle(Paint.Style.STROKE);
            borde.setStrokeWidth(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, 3, c.getResources().getDisplayMetrics()));
            borde.setColor(BLANCO);
        }
        void color(int c) { if (borde.getColor() != c) { borde.setColor(c); invalidate(); } }
        void margenes(int arriba, int abajo) { this.arriba = arriba; this.abajo = abajo; invalidate(); }
        /** El recuadro de la credencial en la pantalla (vacío hasta que se dibuja): ahí se enfoca. */
        RectF recuadro() { return hueco; }
        @Override protected void onDraw(@NonNull Canvas c) {
            int w = getWidth(), h = getHeight();
            if (w == 0 || h == 0) return;
            float libreArriba = arriba, libreAbajo = h - abajo, libre = libreAbajo - libreArriba;
            float ancho, alto;
            if (vertical) {                    // credencial de pie: llena el espacio entre los textos y los botones
                alto = Math.min(w * (frontal ? 0.46f : 0.64f) * 1.586f, libre > 0 ? libre * 0.94f : h * 0.6f);   // trasera ~11 cm: enfoca bien
                ancho = alto / 1.586f;
            } else {
                ancho = w * (frontal ? 0.66f : 0.88f); alto = ancho / 1.586f;
            }
            float centro = libre > alto ? (libreArriba + libreAbajo) / 2f : h / 2f;
            hueco.set((w - ancho) / 2f, centro - alto / 2f, (w + ancho) / 2f, centro + alto / 2f);
            c.drawRect(0, 0, w, hueco.top, sombra);
            c.drawRect(0, hueco.bottom, w, h, sombra);
            c.drawRect(0, hueco.top, hueco.left, hueco.bottom, sombra);
            c.drawRect(hueco.right, hueco.top, w, hueco.bottom, sombra);
            float r = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, 14, getResources().getDisplayMetrics());
            c.drawRoundRect(hueco, r, r, borde);
        }
    }
}
