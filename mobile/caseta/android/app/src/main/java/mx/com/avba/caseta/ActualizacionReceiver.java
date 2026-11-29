package mx.com.avba.caseta;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.os.Build;

/**
 * Recibe de Android cómo va la instalación de la versión nueva ({@link Actualizador}):
 * si hace falta la confirmación del usuario abre la ventana de Android («¿Actualizar esta app?»), y si la
 * instalación falla o se cancela se lo dice a la página. Cuando sale bien, Android cierra la app para
 * cambiarla: no hay nada más que hacer aquí.
 */
public class ActualizacionReceiver extends BroadcastReceiver {

    @Override
    @SuppressWarnings("deprecation")
    public void onReceive(Context contexto, Intent aviso) {
        if (aviso == null || !Actualizador.ACCION_RESULTADO.equals(aviso.getAction())) return;
        // Sólo cuenta la instalación de este intento: al soltar una anterior (o al limpiar al abrir la app) Android
        // también avisa que «se canceló», y eso no es un error de la que está en curso
        if (!Actualizador.esLaSesion(aviso.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1))) return;
        int estado = aviso.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (estado == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirmar = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                    ? aviso.getParcelableExtra(Intent.EXTRA_INTENT, Intent.class)
                    : (Intent) aviso.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirmar == null || !LectorTarjetaPlugin.abrirVentana(contexto, confirmar)) {
                Actualizador.soltar();
                LectorTarjetaPlugin.avisarActualizacion("error", 0, "Android no pudo mostrar la confirmación para instalar. Inténtalo otra vez con la app abierta.", "INSTALAR");
            }
            return;
        }
        Actualizador.soltar();
        if (estado == PackageInstaller.STATUS_SUCCESS) return;
        LectorTarjetaPlugin.avisarActualizacion("error", 0,
                Actualizador.mensajeDe(estado, aviso.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)), Actualizador.codigoDe(estado));
    }
}
