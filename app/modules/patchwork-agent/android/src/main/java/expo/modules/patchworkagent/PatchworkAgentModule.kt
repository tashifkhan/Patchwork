package expo.modules.patchworkagent

import android.content.Intent
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** What the running assistant is doing, for the notification. */
internal object AgentRun {
  @Volatile var active = false
  @Volatile var serving = false
  @Volatile var title = "Assistant"
  @Volatile var text = "Working on it"
  @Volatile var path = "assistant"
}

/**
 * JS says when an assistant starts and stops. The service starts only when
 * Patchwork leaves the screen mid-run, so there is no notification while the
 * app is open. The start has to happen in onPause: a moment later Android no
 * longer lets the app start a foreground service.
 */
class PatchworkAgentModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PatchworkAgent")

    Function("begin") { title: String, text: String, path: String ->
      AgentRun.title = title
      AgentRun.text = text
      AgentRun.path = path
      AgentRun.active = true
      refresh()
    }

    Function("update") { text: String ->
      AgentRun.text = text
      refresh()
    }

    Function("end") {
      AgentRun.active = false
      stop()
    }

    OnActivityEntersBackground {
      if (AgentRun.active) start()
    }

    OnActivityEntersForeground {
      stop()
    }
  }

  private fun refresh() {
    if (AgentRun.serving) appContext.reactContext?.let(AgentRunService::refresh)
  }

  private fun start() {
    val context = appContext.reactContext ?: return
    try {
      // Not startForegroundService: coming straight back would stop the service
      // before it reached startForeground, which Android punishes with a crash.
      context.startService(Intent(context, AgentRunService::class.java))
      AgentRun.serving = true
    } catch (_: IllegalStateException) {
      // Not allowed right now. The run carries on until Android freezes the app.
    }
  }

  private fun stop() {
    if (!AgentRun.serving) return
    AgentRun.serving = false
    val context = appContext.reactContext ?: return
    context.stopService(Intent(context, AgentRunService::class.java))
  }
}
