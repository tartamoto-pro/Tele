package es.tartamoto.tele

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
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

const val UA = "Mozilla/5.0 (Linux; Android 11; TV) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36"

class MainActivity : Activity() {

    private lateinit var web: WebView
    private val exec = Executors.newFixedThreadPool(4)
    private val ui = Handler(Looper.getMainLooper())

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
        }
        web.addJavascriptInterface(Puente(), "Nativo")
        web.isFocusable = true
        web.isFocusableInTouchMode = true
        web.requestFocus()
        web.loadUrl("https://appassets.androidplatform.net/assets/web/index.html")
    }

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

    private fun descargar(direccion: String): String {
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
            return c.inputStream.use { it.readBytes().toString(Charsets.UTF_8) }
        }
        throw Exception("Demasiadas redirecciones")
    }

    inner class Puente {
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

        @JavascriptInterface
        fun reproducir(json: String) {
            ui.post {
                startActivity(Intent(this@MainActivity, PlayerActivity::class.java).putExtra("datos", json))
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
