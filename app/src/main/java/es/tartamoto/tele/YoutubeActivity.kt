package es.tartamoto.tele

import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.TextView

/** Reproduce dentro de la app los canales que solo emiten por YouTube. */
class YoutubeActivity : Activity() {

    private lateinit var web: WebView
    private lateinit var banda: TextView
    private var url = ""
    private var fallo = false
    private val ui = Handler(Looper.getMainLooper())
    private val ocultar = Runnable { banda.visibility = View.GONE }

    private fun dp(v: Float) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, resources.displayMetrics)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        val nombre = intent.getStringExtra("nombre") ?: ""
        url = intent.getStringExtra("url") ?: ""

        val raiz = FrameLayout(this)
        raiz.setBackgroundColor(Color.BLACK)
        web = WebView(this)
        web.setBackgroundColor(Color.BLACK)
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.settings.mediaPlaybackRequiresUserGesture = false
        web.webChromeClient = WebChromeClient()
        web.webViewClient = object : WebViewClient() {
            // No dejamos que se vaya a la web de YouTube si se pulsa algo dentro del vídeo
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true
        }
        web.addJavascriptInterface(Puente(), "App")
        web.isFocusable = false
        raiz.addView(web, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))

        val pad = dp(16f).toInt()
        banda = TextView(this)
        banda.setTextColor(Color.WHITE)
        banda.textSize = 22f
        banda.typeface = Typeface.DEFAULT_BOLD
        banda.setPadding(pad * 2, pad, pad * 2, pad)
        val fondo = GradientDrawable()
        fondo.cornerRadius = dp(18f)
        fondo.setColor(Color.parseColor("#E6101830"))
        banda.background = fondo
        banda.text = "$nombre\nOK: pausa · Atrás: volver"
        val lp = FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        lp.gravity = Gravity.BOTTOM or Gravity.START
        lp.setMargins(pad * 3, 0, pad * 3, pad * 3)
        raiz.addView(banda, lp)
        setContentView(raiz)
        ui.postDelayed(ocultar, 5000)

        val canal = Regex("channel/(UC[\\w-]+)").find(url)?.groupValues?.get(1)
        val video = Regex("(?:live/|v=|youtu\\.be/|embed/)([\\w-]{11})").find(url)?.groupValues?.get(1)
        val config = when {
            video != null -> "videoId:'$video',playerVars:{autoplay:1,playsinline:1,rel:0,fs:0,iv_load_policy:3,origin:'https://tartamoto-pro.github.io'}"
            canal != null -> "videoId:'live_stream',playerVars:{channel:'$canal',autoplay:1,playsinline:1,rel:0,fs:0,iv_load_policy:3,origin:'https://tartamoto-pro.github.io'}"
            else -> null
        }
        if (config == null) { abrirFuera(); return }

        val html = """
<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
<style>html,body{margin:0;height:100%;background:#000;overflow:hidden}#p{position:fixed;inset:0;width:100vw;height:100vh}
#m{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;color:#fff;font:26px sans-serif;text-align:center;padding:60px;line-height:1.5}</style>
</head><body><div id="p"></div><div id="m">Cargando…</div>
<script>
var pl, m=document.getElementById('m');
function onYouTubeIframeAPIReady(){
  pl=new YT.Player('p',{width:'100%',height:'100%',$config,
    events:{
      onReady:function(e){ e.target.playVideo(); },
      onStateChange:function(e){ if(e.data==1||e.data==3) m.style.display='none'; },
      onError:function(e){
        m.style.display='flex';
        m.innerHTML=(e.data==150||e.data==101||e.data==153)
          ? 'Este canal no deja verse fuera de YouTube.<br><br>Pulsa OK para abrirlo en YouTube.'
          : 'Este canal no está emitiendo en directo ahora mismo.<br><br>Pulsa OK para abrirlo en YouTube.';
        App.fallo();
      }
    }});
}
function pausa(){ if(!pl||!pl.getPlayerState) return; if(pl.getPlayerState()==1) pl.pauseVideo(); else pl.playVideo(); }
setTimeout(function(){ if(!pl) { m.innerHTML='No se ha podido cargar YouTube.<br><br>Pulsa OK para abrirlo en YouTube.'; App.fallo(); } }, 15000);
</script>
<script src="https://www.youtube.com/iframe_api"></script>
</body></html>"""
        web.loadDataWithBaseURL("https://tartamoto-pro.github.io/", html, "text/html", "utf-8", null)
    }

    private fun abrirFuera() {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
        } catch (e: Exception) {
        }
        finish()
    }

    inner class Puente {
        @JavascriptInterface
        fun fallo() { ui.post { fallo = true; banda.visibility = View.GONE } }
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.action == KeyEvent.ACTION_DOWN) {
            when (event.keyCode) {
                KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE,
                KeyEvent.KEYCODE_MEDIA_PLAY, KeyEvent.KEYCODE_MEDIA_PAUSE -> {
                    if (fallo) abrirFuera() else web.evaluateJavascript("pausa()", null)
                    return true
                }
                KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN, KeyEvent.KEYCODE_DPAD_LEFT,
                KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_INFO -> {
                    if (!fallo) {
                        banda.visibility = View.VISIBLE
                        ui.removeCallbacks(ocultar)
                        ui.postDelayed(ocultar, 5000)
                    }
                    return true
                }
            }
        }
        return super.dispatchKeyEvent(event)
    }

    override fun onPause() {
        super.onPause()
        web.evaluateJavascript("pl&&pl.pauseVideo&&pl.pauseVideo()", null)
    }

    override fun onDestroy() {
        ui.removeCallbacksAndMessages(null)
        web.destroy()
        super.onDestroy()
    }
}
