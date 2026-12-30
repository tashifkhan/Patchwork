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
import java.lang.ref.WeakReference
import java.util.Collections
import java.util.WeakHashMap

/**
 * Keeps a picture of each screen that back can return to: the ones covered by
 * a push, and the home tab while another tab is open.
 *
 * react-native-screens removes the fragment of every screen under the top of
 * a stack and of every tab but the current one, and a removed screen that
 * holds a nested navigator cannot be put back on screen without its fragment.
 * So the back preview shows a picture instead, taken at the moment of the
 * change: the new screen's view has just been added but not drawn yet, so the
 * window's last frame is still the screen being left.
 */
internal class StackSnapshots(private val activity: Activity) {
  private val main = Handler(Looper.getMainLooper())
  private val shots = WeakHashMap<View, Bitmap>()
  private val watched: MutableSet<ViewGroup> = Collections.newSetFromMap(WeakHashMap())
  /** Each container's top screen as of its last update, to tell a change from a re-attach. */
  private val lastTop = WeakHashMap<ViewGroup, WeakReference<View>>()
  /** Containers that left the window and have not drawn since. */
  private val undrawn: MutableSet<View> = Collections.newSetFromMap(WeakHashMap())
  private var scanQueued = false

  /** Told about every view a watched container adds, as it is added (before it draws). */
  var onChildAdded: ((ViewGroup, View) -> Unit)? = null

  // React Native positions its views itself, so mounting a navigator rarely
  // triggers an Android layout pass. It always draws, though. Batch the tree
  // walk so a run of frames (an animation) costs one walk per SCAN_DELAY_MS.
  private val drawListener = ViewTreeObserver.OnPreDrawListener {
    if (undrawn.isNotEmpty()) undrawn.removeAll { it.isAttachedToWindow }
    if (!scanQueued) {
      scanQueued = true
      main.postDelayed({
        scanQueued = false
        watchContainers(activity.window.decorView)
      }, SCAN_DELAY_MS)
    }
    true
  }

  // Marked on the way out because a stack re-adds its screens before attach
  // listeners run.
  private val detachListener = object : View.OnAttachStateChangeListener {
    override fun onViewAttachedToWindow(view: View) = Unit

    override fun onViewDetachedFromWindow(view: View) {
      undrawn.add(view)
    }
  }

  fun attach() {
    activity.window.decorView.viewTreeObserver.addOnPreDrawListener(drawListener)
    watchContainers(activity.window.decorView)
  }

  fun detach() {
    val observer = activity.window.decorView.viewTreeObserver
    if (observer.isAlive) observer.removeOnPreDrawListener(drawListener)
    for (view in watched) {
      view.setOnHierarchyChangeListener(null)
      view.removeOnAttachStateChangeListener(detachListener)
    }
    watched.clear()
    lastTop.clear()
    undrawn.clear()
    shots.clear()
  }

  /** The picture of the screen back would reveal in [host], if there is a usable one. */
  fun get(host: BackHost): Bitmap? =
    shots.entries.firstOrNull { host.isBackTarget(it.key) }?.value
      ?.takeIf { it.width == host.view.width && it.height == host.view.height }

  /** Drop every picture, for when they no longer look like the app (a theme change). */
  fun clear() = shots.clear()

  private fun watchContainers(view: View) {
    if (view !is ViewGroup) return
    if (view !in watched) BackHost.of(view)?.let(::watch)
    for (i in 0 until view.childCount) watchContainers(view.getChildAt(i))
  }

  private fun watch(host: BackHost) {
    watched.add(host.view)
    host.top?.let { lastTop[host.view] = WeakReference(it) }
    host.view.addOnAttachStateChangeListener(detachListener)
    host.view.setOnHierarchyChangeListener(object : ViewGroup.OnHierarchyChangeListener {
      override fun onChildViewAdded(parent: View, child: View) {
        onChildAdded?.invoke(host.view, child)
        val top = host.top ?: return
        val previous = lastTop[host.view]?.get()
        lastTop[host.view] = WeakReference(top)
        // A stack that comes back on screen (switching tabs) re-adds its top
        // with goingForward set too, but the window still shows the old tab.
        if (previous == null || previous === top) return
        // Showing again, so an older picture of it is stale.
        shots.remove(top)
        // ScreenStack sets goingForward before it commits the fragment
        // transaction that adds this child.
        if (host !is BackHost.Stack || host.goingForward) capture(host, previous)
      }

      override fun onChildViewRemoved(parent: View, child: View) = Unit
    })
  }

  /** Picture [host] while the window still shows [leaving]. */
  private fun capture(host: BackHost, leaving: View) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val view = host.view
    // A push in the same update that brought the container on screen (a
    // notification opening a chat in another tab): the window shows that
    // other tab, not the screen being covered.
    if (view in undrawn) return
    if (!view.isShown || view.width == 0 || view.height == 0) return
    val origin = IntArray(2)
    view.getLocationInWindow(origin)
    val area = Rect(origin[0], origin[1], origin[0] + view.width, origin[1] + view.height)
    val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
    try {
      PixelCopy.request(activity.window, area, bitmap, { result ->
        // Back skips every tab but home. Checked here because tabs settle
        // their order after the child is added.
        val keep = host is BackHost.Stack || host.isBackTarget(leaving)
        if (result == PixelCopy.SUCCESS && keep) shots[leaving] = bitmap
      }, main)
    } catch (_: IllegalArgumentException) {
      // The window has no surface yet (still starting up).
    }
  }

  private companion object {
    const val SCAN_DELAY_MS = 250L
  }
}
