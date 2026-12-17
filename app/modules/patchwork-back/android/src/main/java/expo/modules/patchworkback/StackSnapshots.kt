package expo.modules.patchworkback

import android.app.Activity
import android.graphics.Bitmap
import android.graphics.Rect
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.PixelCopy
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import com.swmansion.rnscreens.Screen
import com.swmansion.rnscreens.ScreenStack
import java.lang.ref.WeakReference
import java.util.WeakHashMap

/**
 * Keeps a picture of each screen that has been covered by a push.
 *
 * react-native-screens removes the fragment of every screen under the top of
 * a stack, and a covered screen that holds a nested navigator cannot be put
 * back on screen without its fragment. So the back preview shows a picture
 * instead, taken at the moment of the push: the new screen's view has just
 * been added but not drawn yet, so the window's last frame is still the
 * screen being covered.
 */
internal class StackSnapshots(private val activity: Activity) {
  private val main = Handler(Looper.getMainLooper())
  private val shots = WeakHashMap<Screen, Bitmap>()
  private val watched = WeakHashMap<ScreenStack, Unit>()
  /** Each stack's top screen as of its last update, to tell a push from a re-attach. */
  private val lastTop = WeakHashMap<ScreenStack, WeakReference<Screen>>()
  private var scanQueued = false

  /** Told about every view a watched stack adds, as it is added (before it draws). */
  var onChildAdded: ((ScreenStack, View) -> Unit)? = null

  // React Native positions its views itself, so mounting a navigator rarely
  // triggers an Android layout pass. It always draws, though. Batch the tree
  // walk so a run of frames (an animation) costs one walk per SCAN_DELAY_MS.
  private val drawListener = ViewTreeObserver.OnPreDrawListener {
    if (!scanQueued) {
      scanQueued = true
      main.postDelayed({
        scanQueued = false
        watchStacks(activity.window.decorView)
      }, SCAN_DELAY_MS)
    }
    true
  }

  fun attach() {
    activity.window.decorView.viewTreeObserver.addOnPreDrawListener(drawListener)
    watchStacks(activity.window.decorView)
  }

  fun detach() {
    val observer = activity.window.decorView.viewTreeObserver
    if (observer.isAlive) observer.removeOnPreDrawListener(drawListener)
    for (stack in watched.keys) stack.setOnHierarchyChangeListener(null)
    watched.clear()
    lastTop.clear()
    shots.clear()
  }

  fun get(screen: Screen): Bitmap? = shots[screen]

  private fun watchStacks(view: View) {
    if (view is ScreenStack && !watched.containsKey(view)) watch(view)
    if (view is ViewGroup) {
      for (i in 0 until view.childCount) watchStacks(view.getChildAt(i))
    }
  }

  private fun watch(stack: ScreenStack) {
    watched[stack] = Unit
    stack.topScreen?.let { lastTop[stack] = WeakReference(it) }
    stack.setOnHierarchyChangeListener(object : ViewGroup.OnHierarchyChangeListener {
      override fun onChildViewAdded(parent: View, child: View) {
        onChildAdded?.invoke(stack, child)
        val top = stack.topScreen ?: return
        val previous = lastTop[stack]?.get()
        lastTop[stack] = WeakReference(top)
        // A stack that comes back on screen (switching tabs) re-adds its top
        // with goingForward set too, but the window still shows the old tab.
        if (previous == null || previous === top) return
        // ScreenStack sets goingForward before it commits the fragment
        // transaction that adds this child.
        if (stack.goingForward) {
          capture(stack)
        } else {
          // Popped back to this screen; its old picture is stale now.
          shots.remove(top)
        }
      }

      override fun onChildViewRemoved(parent: View, child: View) = Unit
    })
  }

  private fun capture(stack: ScreenStack) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val covered = screenBelowTop(stack) ?: return
    if (!stack.isShown || stack.width == 0 || stack.height == 0) return
    val origin = IntArray(2)
    stack.getLocationInWindow(origin)
    val area = Rect(origin[0], origin[1], origin[0] + stack.width, origin[1] + stack.height)
    val bitmap = Bitmap.createBitmap(stack.width, stack.height, Bitmap.Config.ARGB_8888)
    try {
      PixelCopy.request(activity.window, area, bitmap, { result ->
        if (result == PixelCopy.SUCCESS) shots[covered] = bitmap
      }, main)
    } catch (_: IllegalArgumentException) {
      // The window has no surface yet (still starting up).
    }
  }

  private companion object {
    const val SCAN_DELAY_MS = 250L
  }
}

/** The screen a pop on [stack] would reveal, or null when there is none. */
internal fun screenBelowTop(stack: ScreenStack): Screen? {
  val top = stack.topScreen ?: return null
  val active = stack.fragments
    .map { it.screen }
    .filter { it.activityState != Screen.ActivityState.INACTIVE }
  val index = active.indexOf(top)
  return if (index > 0) active[index - 1] else null
}
