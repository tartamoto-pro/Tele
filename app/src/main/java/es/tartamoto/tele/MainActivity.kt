package es.tartamoto.tele

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.core.content.FileProvider
import java.io.File
import android.os.Handler
import android.os.Looper
import android.text.InputType
import android.view.KeyEvent
import android.view.inputmethod.EditorInfo
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.EditText
import android.widget.Toast
import androidx.webkit.WebViewAssetLoader
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

const val LOCAL = "https://appassets.androidplatform.net/assets/web/index.html"
const val UA = "Mozilla/5.0 (Linux; Android 11; TV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36"

class MainActivity : Activity() {

    private lateinit var web: WebView
    private val exec = Executors.newFixedThreadPool(4)
    private val ui = Handler(Looper.getMainLooper())
    private val prefs by lazy { getSharedPreferences("datos", MODE_PRIVATE) }
    private var apkPendiente: File? = null

    private fun versionApp(): Long = try {
        val pi = packageManager.getPackageInfo(packageName, 0)
        androidx.core.content.pm.PackageInfoCompat.getLongVersionCode(pi)
    } catch (e: Exception) { 0L }

    // La página es local; ella misma descarga la última versión del código (ver index.html)
    private fun cargarWeb() = web.loadUrl(LOCAL)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        web = WebView(this)
        web.setBackgroundColor(Color.parseColor("#0b1020"))
        setContentView(web)

        val loader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.settings.mediaPlaybackRequiresUserGesture = false
        web.settings.userAgentString = web.settings.userAgentString + " TeleApp"
        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                loader.shouldInterceptRequest(request.url)

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
                !request.url.toString().startsWith("https://appassets.androidplatform.net/")
        }
        web.addJavascriptInterface(Puente(), "Nativo")
        web.isFocusable = true
        web.isFocusableInTouchMode = true
        web.requestFocus()
        cargarWeb()
    }

    override fun onResume() {
        super.onResume()
        val f = apkPendiente
        if (f != null && (Build.VERSION.SDK_INT < 26 || packageManager.canRequestPackageInstalls())) {
            apkPendiente = null
            lanzarInstalador(f)
        }
    }

    private fun aviso(t: String) = Toast.makeText(this, t, Toast.LENGTH_LONG).show()

    private fun lanzarInstalador(f: File) {
        if (Build.VERSION.SDK_INT >= 26 && !packageManager.canRequestPackageInstalls()) {
            apkPendiente = f
            try {
                startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:$packageName")))
                aviso("Activa el permiso para Tele y vuelve atrás")
            } catch (e: Exception) {
                aviso("Activa «Instalar apps desconocidas» para Tele en Ajustes y vuelve a pulsar Actualizar")
            }
            return
        }
        try {
            val uri = FileProvider.getUriForFile(this, "$packageName.archivos", f)
            val i = Intent(Intent.ACTION_VIEW)
                .setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            startActivity(i)
        } catch (e: Exception) {
            aviso("No se pudo abrir el instalador: ${e.message}")
        }
    }

    private fun js(codigo: String) = ui.post { web.evaluateJavascript(codigo, null) }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        web.evaluateJavascript("(window.atras ? atras() : false)") { r ->
            if (r != "true") finish()
        }
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        // Botón de menú del mando (Fire TV) -> lo mandamos a la web como "favorito"
        if (event.keyCode == KeyEvent.KEYCODE_MENU) {
            if (event.action == KeyEvent.ACTION_UP) web.evaluateJavascript("window.teclaMenu && teclaMenu()", null)
            return true
        }
        return super.dispatchKeyEvent(event)
    }

    override fun onDestroy() {
        exec.shutdownNow()
        web.destroy()
        super.onDestroy()
    }

    private fun descargar(direccion: String): String = descargarBytes(direccion).toString(Charsets.UTF_8)

    private fun descargarBytes(direccion: String): ByteArray {
        var url = direccion
        repeat(6) {
            val c = URL(url).openConnection() as HttpURLConnection
            c.connectTimeout = 10000
            c.readTimeout = 25000
            c.instanceFollowRedirects = false
            c.setRequestProperty("User-Agent", UA)
            c.setRequestProperty("Accept", "*/*")
            val codigo = c.responseCode
            if (codigo in 300..399) {
                val loc = c.getHeaderField("Location") ?: throw Exception("Redirección sin destino")
                url = URL(URL(url), loc).toString()
                c.disconnect()
                return@repeat
            }
            if (codigo !in 200..299) throw Exception("HTTP $codigo")
            return c.inputStream.use { it.readBytes() }
        }
        throw Exception("Demasiadas redirecciones")
    }

    private fun descargarArchivo(direccion: String, destino: File) {
        var url = direccion
        for (i in 0 until 8) {
            val c = URL(url).openConnection() as HttpURLConnection
            c.connectTimeout = 15000
            c.readTimeout = 30000
            c.instanceFollowRedirects = false
            c.setRequestProperty("User-Agent", UA)
            val codigo = c.responseCode
            if (codigo in 300..399) {
                url = URL(URL(url), c.getHeaderField("Location")).toString(); c.disconnect(); continue
            }
            if (codigo !in 200..299) throw Exception("HTTP $codigo")
            val total = c.contentLengthLong
            var leido = 0L
            var ultimo = -1
            c.inputStream.use { ent ->
                destino.outputStream().use { sal ->
                    val buf = ByteArray(64 * 1024)
                    while (true) {
                        val n = ent.read(buf)
                        if (n < 0) break
                        sal.write(buf, 0, n)
                        leido += n
                        if (total > 0) {
                            val p = (leido * 100 / total).toInt()
                            if (p != ultimo && p % 5 == 0) { ultimo = p; js("window.progresoAct && progresoAct($p)") }
                        }
                    }
                }
            }
            return
        }
        throw Exception("Demasiadas redirecciones")
    }

    inner class Puente {
        @JavascriptInterface
        fun leer(clave: String): String = prefs.getString(clave, "") ?: ""

        @JavascriptInterface
        fun guardar(clave: String, valor: String) { prefs.edit().putString(clave, valor).apply() }

        @JavascriptInterface
        fun version(): String = versionApp().toString()

        @JavascriptInterface
        fun recargar() {
            ui.post { web.clearCache(true); cargarWeb() }
        }

        @JavascriptInterface
        fun instalar(url: String) {
            exec.execute {
                try {
                    val f = File(cacheDir, "actualizacion/Tele.apk")
                    f.parentFile?.mkdirs()
                    if (f.exists()) f.delete()
                    descargarArchivo(url, f)
                    ui.post { lanzarInstalador(f) }
                } catch (e: Exception) {
                    js("window.progresoAct && progresoAct(-1)")
                    ui.post { aviso("No se pudo descargar la actualización") }
                }
            }
        }

        @JavascriptInterface
        fun get(url: String, id: String) {
            exec.execute {
                var ok = false
                val texto = try {
                    val t = descargar(url); ok = true; t
                } catch (e: Exception) {
                    e.toString()
                }
                val js = "window.__resp(${JSONObject.quote(id)},$ok,${JSONObject.quote(texto)})"
                ui.post { web.evaluateJavascript(js, null) }
            }
        }

        // Igual que get() pero devuelve el contenido en base64 (para archivos binarios)
        @JavascriptInterface
        fun getB64(url: String, id: String) {
            exec.execute {
                var ok = false
                val texto = try {
                    val t = android.util.Base64.encodeToString(descargarBytes(url), android.util.Base64.NO_WRAP); ok = true; t
                } catch (e: Exception) {
                    e.toString()
                }
                val js = "window.__resp(${JSONObject.quote(id)},$ok,${JSONObject.quote(texto)})"
                ui.post { web.evaluateJavascript(js, null) }
            }
        }

        @JavascriptInterface
        fun reproducir(json: String) {
            ui.post {
                startActivity(Intent(this@MainActivity, PlayerActivity::class.java).putExtra("datos", json))
            }
        }

        @JavascriptInterface
        fun youtube(nombre: String, url: String) {
            ui.post {
                startActivity(Intent(this@MainActivity, YoutubeActivity::class.java).putExtra("nombre", nombre).putExtra("url", url))
            }
        }

        @JavascriptInterface
        fun abrir(url: String) {
            ui.post {
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                } catch (e: Exception) {
                    Toast.makeText(this@MainActivity, "No hay ninguna app para abrir esto", Toast.LENGTH_LONG).show()
                }
            }
        }

        @JavascriptInterface
        fun pedirTexto(titulo: String, id: String) {
            ui.post {
                val campo = EditText(this@MainActivity)
                campo.inputType = InputType.TYPE_CLASS_TEXT
                campo.imeOptions = EditorInfo.IME_ACTION_SEARCH
                campo.setSingleLine()
                val dialogo = AlertDialog.Builder(this@MainActivity)
                    .setTitle(titulo)
                    .setView(campo)
                    .setPositiveButton("Buscar") { _, _ ->
                        web.evaluateJavascript("window.__resp(${JSONObject.quote(id)},true,${JSONObject.quote(campo.text.toString())})", null)
                    }
                    .setNegativeButton("Cancelar") { _, _ ->
                        web.evaluateJavascript("window.__resp(${JSONObject.quote(id)},false,'')", null)
                    }
                    .setOnCancelListener {
                        web.evaluateJavascript("window.__resp(${JSONObject.quote(id)},false,'')", null)
                    }
                    .create()
                campo.setOnEditorActionListener { _, accion, _ ->
                    if (accion == EditorInfo.IME_ACTION_SEARCH || accion == EditorInfo.IME_ACTION_DONE) {
                        dialogo.getButton(AlertDialog.BUTTON_POSITIVE)?.performClick(); true
                    } else false
                }
                dialogo.show()
                campo.requestFocus()
            }
        }

        @JavascriptInterface
        fun aviso(texto: String) {
            ui.post { Toast.makeText(this@MainActivity, texto, Toast.LENGTH_SHORT).show() }
        }

        @JavascriptInterface
        fun salir() {
            ui.post { finish() }
        }
    }
}
