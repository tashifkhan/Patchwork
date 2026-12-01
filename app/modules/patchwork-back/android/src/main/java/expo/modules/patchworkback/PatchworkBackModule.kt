package expo.modules.patchworkback

import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.activity.BackEventCompat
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
 */
class PatchworkBackModule : Module() {
  private val main = Handler(Looper.getMainLooper())
  private var installedOn: WeakReference<ReactActivity>? = null
  private var callback: InterceptCallback? = null
  private var reactCallback: OnBackPressedCallback? = null
  /** What JS last asked for. */
  private var wanted = true
  /** A press is on its way to JS; keep the callback off until JS confirms. */
  private var awaitingJs = false

  override fun definition() = ModuleDefinition {
    Name("PatchworkBack")

    Events("onBackStart", "onBackProgress", "onBackCancel", "onBackCommit")

    OnCreate { main.post { install() } }
    OnActivityEntersForeground { main.post { install() } }
    OnDestroy { main.post { uninstall() } }

    /** Whether the app handles back right now. */
    Function("setIntercept") { enabled: Boolean ->
      main.post {
        wanted = enabled
        install()
        if (!awaitingJs) callback?.isEnabled = enabled
      }
    }

    /** JS finished handling a press it was sent. */
    Function("pressHandled") {
      main.post {
        awaitingJs = false
        callback?.isEnabled = wanted
      }
    }
  }

  private fun install() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
    val activity = appContext.currentActivity as? ReactActivity ?: return
    if (installedOn?.get() === activity && callback != null) return
    uninstall()
    // Remove React Native's always-on callback. If its field ever moves, stop
    // here and leave the stock behaviour in place.
    val original = findReactCallback(activity) ?: run {
      Log.w(TAG, "ReactActivity back callback not found; keeping stock back handling")
      return
    }
    original.remove()
    reactCallback = original
    val ours = InterceptCallback(activity)
    ours.isEnabled = wanted && !awaitingJs
    activity.onBackPressedDispatcher.addCallback(activity, ours)
    callback = ours
    installedOn = WeakReference(activity)
  }

  private fun uninstall() {
    callback?.remove()
    callback = null
    val activity = installedOn?.get()
    val original = reactCallback
    if (activity != null && !activity.isDestroyed && original != null) {
      original.isEnabled = true
      activity.onBackPressedDispatcher.addCallback(activity, original)
    }
    installedOn = null
    reactCallback = null
    awaitingJs = false
  }

  private fun findReactCallback(activity: ReactActivity): OnBackPressedCallback? = runCatching {
    ReactActivity::class.java.declaredFields.firstOrNull {
      OnBackPressedCallback::class.java.isAssignableFrom(it.type)
    }?.apply { isAccessible = true }?.get(activity) as? OnBackPressedCallback
  }.getOrNull()

  private inner class InterceptCallback(activity: ReactActivity) : OnBackPressedCallback(false) {
    private val activityRef = WeakReference(activity)

    override fun handleOnBackStarted(backEvent: BackEventCompat) {
      sendEvent("onBackStart", mapOf("edge" to edgeName(backEvent), "progress" to backEvent.progress.toDouble()))
    }

    override fun handleOnBackProgressed(backEvent: BackEventCompat) {
      sendEvent("onBackProgress", mapOf("edge" to edgeName(backEvent), "progress" to backEvent.progress.toDouble()))
    }

    override fun handleOnBackCancelled() {
      sendEvent("onBackCancel", emptyMap<String, Any>())
    }

    override fun handleOnBackPressed() {
      val activity = activityRef.get() ?: return
      sendEvent("onBackCommit", emptyMap<String, Any>())
      // Off until JS answers. If no JS listener takes the press, React Native
      // calls invokeDefaultOnBackPressed, which goes back through the
      // dispatcher; with this callback off it reaches the system instead of
      // looping back here.
      awaitingJs = true
      isEnabled = false
      activity.onBackPressed()
      // Never strand the app without back handling if JS stays silent.
      main.postDelayed({
        if (callback === this && awaitingJs) {
          awaitingJs = false
          isEnabled = wanted
        }
      }, 1_000)
    }
  }

  private fun edgeName(event: BackEventCompat) =
    if (event.swipeEdge == BackEventCompat.EDGE_RIGHT) "right" else "left"

  private companion object {
    const val TAG = "PatchworkBack"
  }
}
