package es.tartamoto.tele

import android.app.Activity
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.Tracks
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

@OptIn(UnstableApi::class)
class PlayerActivity : Activity() {

    data class Prog(val ini: Long, val fin: Long, val titulo: String)
    data class Item(val nombre: String, val sub: String, val logo: String, val urls: List<String>, val progs: List<Prog>)

    private lateinit var player: ExoPlayer
    private lateinit var vista: PlayerView
    private lateinit var panelLogo: ImageView
    private lateinit var panelNombre: TextView
    private lateinit var panelSub: TextView
    private lateinit var banda: LinearLayout
    private lateinit var bandaNombre: TextView
    private lateinit var bandaEstado: TextView
    private lateinit var bandaPos: TextView
    private lateinit var bandaProg: TextView

    private var lista = listOf<Item>()
    private var idx = 0
    private var opcion = 0
    private var tipo = "tv"
    private var listo = false
    private val ui = Handler(Looper.getMainLooper())
    private val ocultarBanda = Runnable { banda.visibility = View.GONE }
    private val vigilante = Runnable { if (!listo) probarSiguiente("tarda demasiado") }
    private val prefs by lazy { getSharedPreferences("posiciones", MODE_PRIVATE) }

    private fun dp(v: Float) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, resources.displayMetrics)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        val datos = JSONObject(intent.getStringExtra("datos") ?: "{}")
        tipo = datos.optString("tipo", "tv")
        idx = datos.optInt("indice", 0)
        val arr = datos.optJSONArray("lista")
        val l = mutableListOf<Item>()
        if (arr != null) for (i in 0 until arr.length()) {
            val o = arr.getJSONObject(i)
            val u = o.optJSONArray("urls")
            val urls = mutableListOf<String>()
            if (u != null) for (j in 0 until u.length()) urls.add(u.getString(j))
            val pr = mutableListOf<Prog>()
            val pa = o.optJSONArray("progs")
            if (pa != null) for (j in 0 until pa.length()) {
                val x = pa.optJSONArray(j) ?: continue
                pr.add(Prog(x.optLong(0), x.optLong(1), x.optString(2)))
            }
            l.add(Item(o.optString("nombre"), o.optString("sub"), o.optString("logo"), urls, pr))
        }
        lista = l
        if (lista.isEmpty()) { finish(); return }
        if (idx !in lista.indices) idx = 0

        construirVista()

        val http = DefaultHttpDataSource.Factory()
            .setUserAgent(UA)
            .setAllowCrossProtocolRedirects(true)
            .setConnectTimeoutMs(15000)
            .setReadTimeoutMs(20000)
        val fuente = DefaultDataSource.Factory(this, http)
        player = ExoPlayer.Builder(this)
            .setMediaSourceFactory(DefaultMediaSourceFactory(fuente))
            .setSeekBackIncrementMs(15000)
            .setSeekForwardIncrementMs(30000)
            .build()
        vista.player = player
        if (tipo == "radio") vista.videoSurfaceView?.visibility = View.GONE

        player.addListener(object : Player.Listener {
            override fun onPlaybackStateChanged(estado: Int) {
                when (estado) {
                    Player.STATE_READY -> {
                        listo = true
                        ui.removeCallbacks(vigilante)
                        bandaEstado.text = ""
                    }
                    Player.STATE_BUFFERING -> if (!listo) bandaEstado.text = "Cargando…"
                    Player.STATE_ENDED -> if (tipo == "podcast") {
                        prefs.edit().remove(actual().urls.firstOrNull() ?: "").apply()
                        bandaEstado.text = "Terminado"
                        mostrarBanda(0)
                    }
                    else -> {}
                }
            }

            // Si no hay imagen (radio, podcast de audio) quitamos la capa de vídeo, que si no tapa el logo en negro
            override fun onTracksChanged(tracks: Tracks) {
                if (tracks.isEmpty) return
                val hayVideo = tracks.isTypeSupported(C.TRACK_TYPE_VIDEO)
                vista.videoSurfaceView?.visibility = if (hayVideo) View.VISIBLE else View.GONE
            }

            override fun onPlayerError(error: PlaybackException) {
                probarSiguiente(error.errorCodeName)
            }

            override fun onIsPlayingChanged(isPlaying: Boolean) {
                if (tipo != "tv") panelSub.text = if (isPlaying) actual().sub else "⏸  En pausa · " + actual().sub
            }
        })

        cargar()
    }

    private fun construirVista() {
        val raiz = FrameLayout(this)
        raiz.setBackgroundColor(Color.parseColor("#0b1020"))

        // Panel con logo y nombre (se ve en radio, en podcasts de audio y mientras carga la tele)
        val panel = LinearLayout(this)
        panel.orientation = LinearLayout.VERTICAL
        panel.gravity = Gravity.CENTER
        panelLogo = ImageView(this)
        panelLogo.scaleType = ImageView.ScaleType.FIT_CENTER
        val fondoLogo = GradientDrawable()
        fondoLogo.cornerRadius = dp(24f)
        fondoLogo.setColor(Color.WHITE)
        panelLogo.background = fondoLogo
        val pad = dp(16f).toInt()
        panelLogo.setPadding(pad, pad, pad, pad)
        panel.addView(panelLogo, LinearLayout.LayoutParams(dp(220f).toInt(), dp(220f).toInt()))
        panelNombre = TextView(this)
        panelNombre.setTextColor(Color.WHITE)
        panelNombre.textSize = 34f
        panelNombre.typeface = Typeface.DEFAULT_BOLD
        panelNombre.gravity = Gravity.CENTER
        panelNombre.setPadding(pad * 2, pad * 2, pad * 2, 0)
        panel.addView(panelNombre)
        panelSub = TextView(this)
        panelSub.setTextColor(Color.parseColor("#9fb3d9"))
        panelSub.textSize = 20f
        panelSub.gravity = Gravity.CENTER
        panelSub.setPadding(pad * 2, pad / 2, pad * 2, 0)
        panel.addView(panelSub)
        raiz.addView(panel, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))

        vista = PlayerView(this)
        vista.setShutterBackgroundColor(Color.TRANSPARENT)
        vista.setBackgroundColor(Color.TRANSPARENT)
        vista.resizeMode = AspectRatioFrameLayout.RESIZE_MODE_FIT
        vista.artworkDisplayMode = PlayerView.ARTWORK_DISPLAY_MODE_OFF
        vista.setShowBuffering(PlayerView.SHOW_BUFFERING_NEVER)
        vista.useController = (tipo == "podcast")
        if (tipo == "podcast") {
            vista.controllerShowTimeoutMs = 5000
            vista.setShowNextButton(false)
            vista.setShowPreviousButton(false)
        }
        raiz.addView(vista, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))

        // Banda inferior con el nombre del canal
        banda = LinearLayout(this)
        banda.orientation = LinearLayout.VERTICAL
        val fondoBanda = GradientDrawable()
        fondoBanda.cornerRadius = dp(18f)
        fondoBanda.setColor(Color.parseColor("#E6101830"))
        banda.background = fondoBanda
        banda.setPadding(pad * 2, pad, pad * 2, pad)
        bandaPos = TextView(this)
        bandaPos.setTextColor(Color.parseColor("#ffb347"))
        bandaPos.textSize = 16f
        banda.addView(bandaPos)
        bandaNombre = TextView(this)
        bandaNombre.setTextColor(Color.WHITE)
        bandaNombre.textSize = 28f
        bandaNombre.typeface = Typeface.DEFAULT_BOLD
        banda.addView(bandaNombre)
        bandaProg = TextView(this)
        bandaProg.setTextColor(Color.WHITE)
        bandaProg.textSize = 19f
        bandaProg.setPadding(0, pad / 3, 0, pad / 3)
        bandaProg.maxWidth = (resources.displayMetrics.widthPixels * 0.8).toInt()
        banda.addView(bandaProg)
        bandaEstado = TextView(this)
        bandaEstado.setTextColor(Color.parseColor("#c9d6f0"))
        bandaEstado.textSize = 18f
        banda.addView(bandaEstado)
        val pie = TextView(this)
        pie.setTextColor(Color.parseColor("#7f93bb"))
        pie.textSize = 14f
        pie.text = when (tipo) {
            "podcast" -> "OK: pausa y controles · ◀ ▶: retroceder / avanzar · Atrás: salir"
            else -> "▲ ▼ cambiar de ${if (tipo == "radio") "emisora" else "canal"} · ◀ ▶ retroceder / avanzar · ⏯ pausa · Atrás: volver"
        }
        banda.addView(pie)
        val lp = FrameLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT)
        lp.gravity = Gravity.BOTTOM or Gravity.START
        lp.setMargins(pad * 3, 0, pad * 3, pad * 3)
        raiz.addView(banda, lp)

        setContentView(raiz)
    }

    private fun actual() = lista[idx]

    private fun hora(seg: Long): String {
        val c = java.util.Calendar.getInstance()
        c.timeInMillis = seg * 1000
        return String.format("%02d:%02d", c.get(java.util.Calendar.HOUR_OF_DAY), c.get(java.util.Calendar.MINUTE))
    }

    private fun actualizarProg() {
        val ahora = System.currentTimeMillis() / 1000
        val ps = actual().progs
        val i = ps.indexOfFirst { it.ini <= ahora && it.fin > ahora }
        if (i < 0) { bandaProg.visibility = View.GONE; return }
        val p = ps[i]
        var txt = "▶ Ahora: ${p.titulo}  (hasta las ${hora(p.fin)})"
        ps.getOrNull(i + 1)?.let { txt += "\n${hora(it.ini)}  Después: ${it.titulo}" }
        bandaProg.text = txt
        bandaProg.visibility = View.VISIBLE
    }

    private fun mostrarBanda(ms: Long = 5000) {
        actualizarProg()
        banda.visibility = View.VISIBLE
        ui.removeCallbacks(ocultarBanda)
        if (ms > 0) ui.postDelayed(ocultarBanda, ms)
    }

    private fun cargar() {
        guardarPosicion()
        val it = actual()
        listo = false
        opcion = 0
        panelNombre.text = it.nombre
        panelSub.text = it.sub
        bandaNombre.text = it.nombre
        bandaPos.text = if (lista.size > 1 && tipo != "podcast") "${idx + 1} / ${lista.size}  ·  ${it.sub}" else it.sub
        bandaEstado.text = "Cargando…"
        mostrarBanda(if (tipo == "radio") 0 else 5000)
        cargarLogo(it.logo)
        reproducirOpcion()
    }

    private fun reproducirOpcion() {
        val it = actual()
        ui.removeCallbacks(vigilante)
        if (opcion >= it.urls.size) {
            player.stop()
            bandaEstado.text = "⚠ No funciona ahora mismo. Prueba con otro" + if (tipo == "podcast") " episodio." else " canal (▲ ▼)."
            mostrarBanda(0)
            return
        }
        val url = it.urls[opcion]
        val b = MediaItem.Builder().setUri(url)
            .setMediaMetadata(MediaMetadata.Builder().setTitle(it.nombre).build())
        val minus = url.lowercase()
        when {
            minus.contains(".m3u8") -> b.setMimeType(MimeTypes.APPLICATION_M3U8)
            minus.contains(".mpd") -> b.setMimeType(MimeTypes.APPLICATION_MPD)
        }
        player.setMediaItem(b.build())
        if (tipo == "podcast") {
            val pos = prefs.getLong(url, 0L)
            if (pos > 10000) {
                player.seekTo(pos)
                bandaEstado.text = "Continúa por donde lo dejaste"
            }
        }
        player.prepare()
        player.playWhenReady = true
        if (tipo != "podcast") ui.postDelayed(vigilante, 25000)
    }

    private fun probarSiguiente(motivo: String) {
        opcion++
        if (opcion < actual().urls.size) bandaEstado.text = "Probando otra señal… ($motivo)"
        reproducirOpcion()
    }

    private fun cargarLogo(url: String) {
        panelLogo.setImageBitmap(null)
        panelLogo.visibility = if (url.isBlank()) View.GONE else View.VISIBLE
        if (url.isBlank()) return
        val pedido = idx
        thread {
            val bmp: Bitmap? = try {
                var u = url
                var res: Bitmap? = null
                for (i in 0 until 5) {
                    val c = URL(u).openConnection() as HttpURLConnection
                    c.instanceFollowRedirects = false
                    c.connectTimeout = 8000
                    c.readTimeout = 10000
                    c.setRequestProperty("User-Agent", UA)
                    val code = c.responseCode
                    if (code in 300..399) {
                        u = URL(URL(u), c.getHeaderField("Location")).toString(); c.disconnect(); continue
                    }
                    res = c.inputStream.use { BitmapFactory.decodeStream(it) }
                    break
                }
                res
            } catch (e: Exception) { null }
            ui.post {
                if (pedido == idx && !isFinishing) {
                    if (bmp != null) panelLogo.setImageBitmap(bmp) else panelLogo.visibility = View.GONE
                }
            }
        }
    }

    private fun cambiar(delta: Int) {
        if (lista.size < 2) return
        idx = (idx + delta + lista.size) % lista.size
        cargar()
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (tipo == "podcast") {
            if (event.action == KeyEvent.ACTION_DOWN && !vista.isControllerFullyVisible) {
                when (event.keyCode) {
                    KeyEvent.KEYCODE_DPAD_LEFT -> { player.seekBack(); mostrarBanda(); vista.showController(); return true }
                    KeyEvent.KEYCODE_DPAD_RIGHT -> { player.seekForward(); mostrarBanda(); vista.showController(); return true }
                }
            }
            return super.dispatchKeyEvent(event)
        }
        if (event.action != KeyEvent.ACTION_DOWN) return super.dispatchKeyEvent(event)
        when (event.keyCode) {
            KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_CHANNEL_DOWN -> { cambiar(-1); return true }
            KeyEvent.KEYCODE_DPAD_DOWN, KeyEvent.KEYCODE_CHANNEL_UP -> { cambiar(1); return true }
            KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_MEDIA_REWIND -> { retroceder(); return true }
            KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> { avanzar(); return true }
            KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_INFO -> {
                if (banda.visibility == View.VISIBLE && tipo != "radio") banda.visibility = View.GONE else mostrarBanda(if (tipo == "radio") 0 else 6000)
                return true
            }
            KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_MEDIA_PLAY, KeyEvent.KEYCODE_MEDIA_PAUSE -> {
                if (player.isPlaying) player.pause() else player.play()
                return true
            }
        }
        return super.dispatchKeyEvent(event)
    }

    // ---- Volver atrás en el directo (si la cadena lo permite) ----
    private fun ventana(): Long { val d = player.duration; return if (d == C.TIME_UNSET || d < 0) 0L else d }

    private fun retraso(): Long = (ventana() - player.currentPosition).coerceAtLeast(0L)

    private fun minutos(ms: Long): String {
        val s = ms / 1000
        return if (s >= 3600) "${s / 3600} h ${(s % 3600) / 60} min" else if (s >= 60) "${s / 60} min" else "$s s"
    }

    private fun estadoRetraso() {
        val r = retraso()
        bandaEstado.text = if (r < 40_000) "🔴 En directo · se puede retroceder hasta ${minutos(ventana())}"
        else "⏪ Vas ${minutos(r)} por detrás del directo · ▶ para avanzar"
        mostrarBanda(if (tipo == "radio") 0 else 5000)
    }

    private fun retroceder() {
        if (!listo || !player.isCurrentMediaItemSeekable || ventana() < 90_000) {
            bandaEstado.text = "Este canal no deja retroceder"
            mostrarBanda(if (tipo == "radio") 0 else 4000)
            return
        }
        player.seekTo((player.currentPosition - 30_000).coerceAtLeast(0L))
        estadoRetraso()
    }

    private fun avanzar() {
        if (!listo || !player.isCurrentMediaItemSeekable || ventana() < 90_000) {
            bandaEstado.text = "🔴 En directo"
            mostrarBanda(if (tipo == "radio") 0 else 4000)
            return
        }
        if (retraso() < 70_000) player.seekToDefaultPosition()
        else player.seekTo(player.currentPosition + 30_000)
        ui.postDelayed({ estadoRetraso() }, 300)
    }

    private fun guardarPosicion() {
        if (tipo != "podcast" || !::player.isInitialized) return
        val url = lista.getOrNull(idx)?.urls?.firstOrNull() ?: return
        val pos = player.currentPosition
        val dur = player.duration
        if (pos > 10000 && (dur <= 0 || pos < dur - 30000)) prefs.edit().putLong(url, pos).apply()
    }

    override fun onPause() {
        super.onPause()
        guardarPosicion()
        if (::player.isInitialized) player.pause()
    }

    override fun onResume() {
        super.onResume()
        if (::player.isInitialized && tipo != "podcast") player.play()
    }

    override fun onDestroy() {
        ui.removeCallbacksAndMessages(null)
        if (::player.isInitialized) player.release()
        super.onDestroy()
    }
}
