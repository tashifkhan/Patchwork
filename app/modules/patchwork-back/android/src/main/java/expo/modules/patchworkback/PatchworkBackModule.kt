package expo.modules.patchworkback

import android.app.Activity
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.activity.BackEventCompat
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import com.facebook.react.ReactActivity
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.lang.ref.WeakReference

/**
 * Android predictive back for a React Native activity.
 *
 * ReactActivity registers an OnBackPressedCallback that is always enabled, so
 * Android believes the app wants every back gesture. The system then never
 * plays its back-to-home or cross-activity preview, and the app never sees
 * gesture progress. This module swaps that callback for one JS controls:
 *
 * - Disabled when JS has nothing to go back to. The system owns the gesture
 *   and shows the back-to-home preview.
 * - Enabled otherwise. It streams start/progress/cancel to JS for an in-app
 *   preview and, on release, hands the press to React Native as before, so
 *   BackHandler listeners and React Navigation run unchanged.
 *
 * A press no JS listener takes ends in BackHandler.exitApp. The JS side routes
 * that to [systemBack], which runs the default back with this callback off.
 * Without that, the default back would go through the dispatcher, find this
 * callback enabled and send the press straight back to JS.
 */
class PatchworkBackModule : Module() {
  private val main = Handler(Looper.getMainLooper())
  private var installedOn: WeakReference<ReactActivity>? = null
  private var callback: InterceptCallback? = null
  /** What JS last asked for. */
  private var wanted = false

  override fun definition() = ModuleDefinition {
    Name("PatchworkBack")

    Events("onBackStart", "onBackProgress", "onBackCancel", "onBackCommit")

    OnCreate { main.post { install() } }
    OnActivityEntersForeground { main.post { install() } }
    OnDestroy {
      main.post {
        callback?.remove()
        callback = null
        installedOn = null
      }
    }

    /** Whether the app handles back right now. */
    Function("setIntercept") { enabled: Boolean ->
      main.post {
        wanted = enabled
        install()
        callback?.isEnabled = enabled
      }
    }

    /** Run the platform's default back (finish, or move the task to the background). */
    Function("systemBack") {
      main.post {
        val activity = installedOn?.get() ?: appContext.currentActivity as? ReactActivity ?: return@post
        withCallbackOff { activity.invokeDefaultOnBackPressed() }
      }
    }
  }

  private fun install() {
    val activity = appContext.currentActivity as? ReactActivity ?: return
    if (installedOn?.get() === activity && callback != null) return
    callback?.remove()
    callback = null
    // Remove React Native's always-on callback. If its field ever moves, stop
    // here and leave the stock behaviour in place.
    val reactCallback = findReactCallback(activity) ?: run {
      Log.w(TAG, "ReactActivity back callback not found; keeping stock back handling")
      return
    }
    reactCallback.remove()
    val ours = InterceptCallback(activity)
    ours.isEnabled = wanted
    (activity as ComponentActivity).onBackPressedDispatcher.addCallback(activity, ours)
    callback = ours
    installedOn = WeakReference(activity)
    Log.i(TAG, "Predictive back installed (intercept=$wanted)")
  }

  /** Matched by type, so it survives R8 renaming the field in release builds. */
  private fun findReactCallback(activity: ReactActivity): OnBackPressedCallback? =
    try {
      val field = ReactActivity::class.java.declaredFields.firstOrNull {
        OnBackPressedCallback::class.java.isAssignableFrom(it.type)
      } ?: return null
      field.isAccessible = true
      field.get(activity) as? OnBackPressedCallback
    } catch (_: Throwable) {
      null
    }

  /**
   * Anything that reaches the dispatcher inside [block] goes to the system.
   * Afterwards the callback goes back to what JS asked for.
   */
  private inline fun withCallbackOff(block: () -> Unit) {
    val ours = callback
    ours?.isEnabled = false
    try {
      block()
    } finally {
      // JS may have swapped the callback inside block; only touch our own.
      if (ours != null && ours === callback) ours.isEnabled = wanted
    }
  }

  private inner class InterceptCallback(activity: ReactActivity) : OnBackPressedCallback(false) {
    private val activityRef = WeakReference(activity)

    override fun handleOnBackStarted(backEvent: BackEventCompat) {
      sendEvent("onBackStart", gesture(backEvent))
    }

    override fun handleOnBackProgressed(backEvent: BackEventCompat) {
      sendEvent("onBackProgress", gesture(backEvent))
    }

    override fun handleOnBackCancelled() {
      sendEvent("onBackCancel", emptyMap<String, Any>())
    }

    @Suppress("DEPRECATION")
    override fun handleOnBackPressed() {
      val activity = activityRef.get() ?: return
      sendEvent("onBackCommit", emptyMap<String, Any>())
      // ReactActivity.onBackPressed emits hardwareBackPress to JS. With no
      // React context loaded (a dev reload) it falls through to the
      // dispatcher instead, so keep this callback off or it would recurse.
      withCallbackOff { activity.onBackPressed() }
    }
  }

  private fun gesture(event: BackEventCompat) = mapOf(
    "edge" to if (event.swipeEdge == BackEventCompat.EDGE_RIGHT) "right" else "left",
    "progress" to event.progress.toDouble(),
  )

  private companion object {
    const val TAG = "PatchworkBack"
  }
}
