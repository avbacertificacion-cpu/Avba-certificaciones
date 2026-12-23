# Una planta nueva

1. Copiar el proyecto de la planta que más se le parezca (`plantas/tmz` lee QR y trae todo; `plantas/atc`, la credencial del cliente) a `plantas/<clave>`
   (2 a 6 letras minúsculas), sin `demo/`, y cambiar en su copia: `api/plantas/<clave>.json` (nombre, lector, las letras de su carnet y de sus credenciales
   temporales, desde qué número pone sus IDs), `js/planta.js`, su `CLAUDE.md` y sus pruebas. `node herramientas/revisar.mjs <clave>` dice si falta algo.
2. En hPanel, una base de datos nueva y vacía con su usuario.
3. Commit «<CLAVE>: …» y push: se publica sola en `controlaccesos-<clave>`.
4. Abrir `gestion.avba.com.mx/controlaccesos-<clave>/instalar.php` y escribir los datos de la base y la clave de instalación.
