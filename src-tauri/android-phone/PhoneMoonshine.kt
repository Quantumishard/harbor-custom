package app.harbor

import ai.moonshine.voice.*
import android.app.Activity
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.Executors
import org.json.JSONArray
import org.json.JSONObject

object PhoneMoonshine {
    private const val ARCH = 2 // Tiny Streaming
    private val executor = Executors.newSingleThreadExecutor()

    fun run(host: Activity, invoke: Invoke) {
        val data = JSONObject(invoke.getRawArgs())
        executor.execute {
            try {
                JNI.ensureLibraryLoaded()
                val lang = data.getString("lang")
                require(lang in setOf("en","ar","de","es","ja","zh","tl","vi"))
                val root = File(host.dataDir,"moonshine")
                val dir = File(root, "models/$lang")
                val spec = ModelSpec.stt(lang, ARCH, false, true)
                val downloader = AssetDownloader()
                val result: Any = if (data.getString("mode") == "transcribe") {
                    val request = File(data.getString("job")).canonicalFile
                    require(request.name=="request.json" && request.parentFile?.parentFile==File(root,"jobs").canonicalFile)
                    transcribe(dir, lang, request)
                } else {
                    when (data.getString("mode")) {
                        "download" -> {
                            dir.mkdirs()
                            downloader.ensureModelPresent(dir,spec,null)
                        }
                        "remove" -> if (dir.exists()) check(dir.deleteRecursively())
                        "status" -> Unit
                        else -> error("Unsupported operation")
                    }
                    JSONObject().put("runtimeInstalled",true).put("supported",true)
                        .put("installed",dir.exists() && downloader.isModelPresent(dir,spec)).put("language",lang)
                }
                invoke.resolve(JSObject().apply { put("result",result) })
            } catch (_: Exception) { invoke.reject("Moonshine operation failed") }
              catch (_: LinkageError) { invoke.reject("Moonshine unavailable for this ABI") }
        }
    }

    private fun transcribe(dir: File, lang: String, request: File): JSONArray {
        val windows = JSONObject(request.readText()).getJSONArray("windows")
        val output = JSONArray()
        val engine = Transcriber(listOf(TranscriberOption("word_timestamps","true")))
        try {
            engine.loadFromFiles(dir.path, ARCH)
            for (i in 0 until windows.length()) {
                val window = windows.getJSONObject(i)
                val start = window.getDouble("start")
                val length = window.getDouble("length")
                val pcm = FloatArray(window.getInt("samples").also { require(it in 16000..560000) })
                val bytes = File(request.parentFile,"$i.f32").readBytes()
                ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer().get(pcm)
                val tokens = JSONArray()
                fun add(text:String, from:Float, to:Float, confidence:Float) {
                    if (text.isBlank() || !(from>=0 && to>from && to<=length+0.5)) return
                    tokens.put(JSONObject().put("text",text).put("t0",start+from).put("t1",start+to)
                        .put("p",if (confidence.isFinite()) confidence.coerceIn(0f,1f).toDouble() else 0.5))
                }
                for (line in engine.transcribeWithoutStreaming(pcm,16000).lines.orEmpty()) {
                    val before = tokens.length()
                    for (word in line.words.orEmpty()) add(word.word,word.start,word.end,word.confidence)
                    if (before == tokens.length()) add(line.text,line.startTime,line.startTime+line.duration,0.5f)
                }
                output.put(JSONObject().put("startSec",start).put("lenSec",length).put("lang",lang).put("tokens",tokens))
            }
        } finally { engine.close() }
        return output
    }
}
