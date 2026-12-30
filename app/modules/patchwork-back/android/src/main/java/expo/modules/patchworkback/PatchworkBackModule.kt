package expo.modules.patchworkback

import android.graphics.Color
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
 * plays its back-to-home preview, and the app never sees gesture progress.
 * This module swaps that callback for one JS controls:
 *
 * - Disabled when JS has nothing to go back to. The system owns the gesture
 *   and shows the back-to-home preview.
 * - Enabled otherwise. When JS says the press will pop a screen or go back to
 *   the home tab, the gesture drives a [StackPreview]: the top screen shrinks
 *   away from the screen underneath. On release the press goes to React Native as before, so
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
  private var snapshots: StackSnapshots? = null

  /** What JS last asked for. */
  private var wanted = false
  /** Whether the next press navigates, so the gesture should preview it. */
  private var previewPop = false
  /** The theme's screen background, shown behind a preview that has no picture. */
  private var backgroundColor = Color.BLACK

  override fun definition() = ModuleDefinition {
    Name("PatchworkBack")

    OnCreate { main.post { install() } }
    OnActivityEntersForeground { main.post { install() } }
    OnDestroy { main.post { uninstall() } }

    /** Whether the app handles back right now, and whether that back navigates. */
    Function("setIntercept") { enabled: Boolean, previewNavigation: Boolean ->
      main.post {
        wanted = enabled
        previewPop = enabled && previewNavigation
        install()
        callback?.isEnabled = enabled
      }
    }

    /** The theme's screen background. Pictures taken in another theme are dropped. */
    Function("setBackgroundColor") { color: Int ->
      main.post {
        if (color != backgroundColor) snapshots?.clear()
        backgroundColor = color
      }
    }

    /** JS rendered a new route; a preview waiting on its pop can show the screen. */
    Function("screenSettled") {
      main.post { callback?.preview?.settled() }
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
    uninstall()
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
    snapshots = StackSnapshots(activity).also { store ->
      store.onChildAdded = { container, child -> callback?.preview?.onChildAdded(container, child) }
      store.attach()
    }
    Log.i(TAG, "Predictive back installed (intercept=$wanted)")
  }

  private fun uninstall() {
    callback?.let {
      it.preview?.finishNow()
      it.remove()
    }
    callback = null
    snapshots?.detach()
    snapshots = null
    installedOn = null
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
    var preview: StackPreview? = null
      private set
    /** A released preview is fading out; the press has not reached JS yet. */
    private var committing = false

    override fun handleOnBackStarted(backEvent: BackEventCompat) {
      if (committing) return
      preview?.finishNow()
      preview = null
      val activity = activityRef.get() ?: return
      val store = snapshots ?: return
      if (!previewPop) return
      preview = StackPreview.start(
        activity.window.decorView,
        store,
        backgroundColor,
        fromLeftEdge = backEvent.swipeEdge != BackEventCompat.EDGE_RIGHT,
        touchY = backEvent.touchY,
      )
      preview?.update(backEvent.progress, backEvent.touchY)
    }

    override fun handleOnBackProgressed(backEvent: BackEventCompat) {
      if (committing) return
      preview?.update(backEvent.progress, backEvent.touchY)
    }

    override fun handleOnBackCancelled() {
      if (committing) return
      val current = preview ?: return
      current.cancel { if (preview === current) preview = null }
    }

    override fun handleOnBackPressed() {
      // A second press while the first is still fading out would pop twice.
      if (committing) return
      val current = preview
      if (current == null) {
        dispatchToReact()
        return
      }
      committing = true
      current.commit(
        dispatch = {
          committing = false
          dispatchToReact()
        },
        done = { if (preview === current) preview = null },
      )
    }

    @Suppress("DEPRECATION")
    private fun dispatchToReact() {
      val activity = activityRef.get() ?: return
      // ReactActivity.onBackPressed emits hardwareBackPress to JS. With no
      // React context loaded (a dev reload) it falls through to the
      // dispatcher instead, so keep this callback off or it would recurse.
      withCallbackOff { activity.onBackPressed() }
    }
  }

  private companion object {
    const val TAG = "PatchworkBack"
  }
}
