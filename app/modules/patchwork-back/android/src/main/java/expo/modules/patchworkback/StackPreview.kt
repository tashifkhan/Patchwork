package expo.modules.patchworkback

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorFilter
import android.graphics.Outline
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.drawable.Drawable
import android.os.SystemClock
import android.view.View
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.view.animation.PathInterpolator
import com.swmansion.rnscreens.Screen
import kotlin.math.max
import kotlin.math.min

/**
 * One back gesture's preview on a [BackHost]: a stack popping a screen, or
 * tabs going back to the home tab.
 *
 * The screen being left shrinks toward the swipe (Material 3 full-screen
 * predictive back: 90% scale, a width/20 - 8dp shift, rounded corners) and
 * the screen it returns to shows behind it, drawn from a [StackSnapshots]
 * picture set as the container's background. No fragments or views move, so
 * react-native-screens never sees the preview. A screen that was never on
 * screen has no picture (a link that opened a chat straight away), and then
 * the theme's background colour stands in for it.
 *
 * On release the top screen fades out over the picture, then the pop runs
 * with its stack animation turned off. The revealed screen stays hidden behind
 * the picture until JS has rendered the new route ([settled]), because its
 * header reads the route and shows the old one for a few frames. Then it
 * fades in over the picture, which looks the same.
 */
internal class StackPreview private constructor(
  private val host: BackHost,
  private val top: View,
  private val topView: View,
  snapshot: Bitmap?,
  backgroundColor: Int,
  private val edgeSign: Float,
  private val startY: Float,
) {
  private val stack = host.view
  /** Set only for a stack, whose pop would play its own transition. */
  private val topScreen = (top as? Screen)?.takeIf { host is BackHost.Stack }
  private val density = stack.resources.displayMetrics.density
  private val maxShiftX = max(stack.width / 20f - 8 * density, 0f)
  private val maxShiftY = max(stack.height / 20f - 8 * density, 0f)
  private val maxRadius = 28 * density

  private val backdrop = Backdrop(snapshot, backgroundColor)
  private val savedBackground: Drawable? = stack.background
  private val savedOutline: ViewOutlineProvider? = topView.outlineProvider
  private val savedClip = topView.clipToOutline
  private var savedAnimation: Screen.StackAnimation? = null

  private var progress = 0f
  private var touchY = startY
  private var radius = 0f
  private var animator: ValueAnimator? = null
  private var finished = false
  /** The press has gone to JS; the next view the stack adds is the revealed screen. */
  private var popping = false
  private var revealed: View? = null
  private var jsSettled = false

  init {
    stack.background = backdrop
    topView.outlineProvider = object : ViewOutlineProvider() {
      override fun getOutline(view: View, outline: Outline) {
        outline.setRoundRect(0, 0, view.width, view.height, radius)
      }
    }
    topView.clipToOutline = true
  }

  fun update(newProgress: Float, newTouchY: Float) {
    if (finished) return
    animator?.cancel()
    progress = GESTURE.getInterpolation(newProgress.coerceIn(0f, 1f))
    touchY = newTouchY
    draw(progress, 1f)
  }

  /** Back to how it was, then [done]. */
  fun cancel(done: () -> Unit) {
    if (finished) return done()
    val from = progress
    animate(SETTLE_MS) { t ->
      progress = from * (1 - t)
      draw(progress, 1f)
    }.onEnd {
      restore()
      done()
    }
  }

  /**
   * Fade the top screen out over the picture, then [dispatch] the back press.
   * [done] runs once the stack has popped, or the preview gave up waiting.
   */
  fun commit(dispatch: () -> Unit, done: () -> Unit) {
    if (finished) {
      dispatch()
      return done()
    }
    // The pop reveals a screen that already looks right; its own transition
    // would slide or fade it in a second time.
    savedAnimation = topScreen?.stackAnimation
    topScreen?.stackAnimation = Screen.StackAnimation.NONE
    val from = progress
    animate(COMMIT_MS) { t ->
      draw(from + (1 - from) * t, 1 - t)
    }.onEnd {
      popping = true
      jsSettled = false
      dispatch()
      waitForPop(SystemClock.uptimeMillis() + POP_TIMEOUT_MS, done)
    }
  }

  /** A container added [child]. During a pop that is the screen coming back: hide it before it draws. */
  fun onChildAdded(from: ViewGroup, child: View) {
    if (finished || !popping || from !== stack || child === topView) return
    child.alpha = 0f
    revealed = child
  }

  /** JS rendered the route the pop went to. */
  fun settled() {
    if (popping) jsSettled = true
  }

  /** Drop the preview at once, for when a new gesture starts mid-animation. */
  fun finishNow() {
    animator?.cancel()
    restore()
  }

  private fun waitForPop(deadline: Long, done: () -> Unit) {
    when {
      finished -> done()
      host.top !== top || !stack.isAttachedToWindow ->
        awaitSettled(SystemClock.uptimeMillis() + SETTLED_TIMEOUT_MS, done)
      SystemClock.uptimeMillis() > deadline -> {
        popping = false
        // Nothing popped (a beforeRemove listener, say). Bring the screen back.
        savedAnimation?.let { topScreen?.stackAnimation = it }
        savedAnimation = null
        val from = progress
        animate(SETTLE_MS) { t ->
          progress = from * (1 - t)
          draw(progress, t)
        }.onEnd {
          restore()
          done()
        }
      }
      else -> stack.postOnAnimation { waitForPop(deadline, done) }
    }
  }

  private fun awaitSettled(deadline: Long, done: () -> Unit) {
    when {
      finished -> done()
      // One more frame so the UI thread has mounted what JS rendered.
      jsSettled || SystemClock.uptimeMillis() > deadline -> stack.postOnAnimation { reveal(done) }
      else -> stack.postOnAnimation { awaitSettled(deadline, done) }
    }
  }

  private fun reveal(done: () -> Unit) {
    val view = revealed
    if (finished || view == null) {
      restore()
      return done()
    }
    animate(REVEAL_MS) { t -> view.alpha = t }.onEnd {
      restore()
      done()
    }
  }

  private fun draw(p: Float, alpha: Float) {
    topView.scaleX = 1 - MAX_SCALE_LOSS * p
    topView.scaleY = 1 - MAX_SCALE_LOSS * p
    topView.translationX = edgeSign * maxShiftX * p
    topView.translationY = (touchY - startY).coerceIn(-maxShiftY, maxShiftY) * p
    topView.alpha = alpha
    radius = maxRadius * min(p * 4, 1f)
    topView.invalidateOutline()
    backdrop.scrim = MAX_SCRIM * (1 - p) * alpha
  }

  private fun restore() {
    if (finished) return
    finished = true
    animator?.cancel()
    topView.scaleX = 1f
    topView.scaleY = 1f
    topView.translationX = 0f
    topView.translationY = 0f
    topView.alpha = 1f
    topView.outlineProvider = savedOutline
    topView.clipToOutline = savedClip
    revealed?.alpha = 1f
    popping = false
    if (stack.background === backdrop) stack.background = savedBackground
    // Only reached without a pop if the press went nowhere; keep the
    // screen's own transition for its next real pop.
    savedAnimation?.let { if (host.top === top) topScreen?.stackAnimation = it }
  }

  private fun animate(duration: Long, frame: (Float) -> Unit): ValueAnimator {
    animator?.cancel()
    return ValueAnimator.ofFloat(0f, 1f).apply {
      this.duration = duration
      interpolator = SETTLE
      addUpdateListener { frame(it.animatedValue as Float) }
      animator = this
      start()
    }
  }

  private fun ValueAnimator.onEnd(block: () -> Unit) {
    addListener(object : AnimatorListenerAdapter() {
      private var cancelled = false

      override fun onAnimationCancel(animation: Animator) {
        cancelled = true
      }

      override fun onAnimationEnd(animation: Animator) {
        if (!cancelled) block()
      }
    })
  }

  /** The covered screen's picture, or a plain colour, plus a scrim that lifts as the gesture goes on. */
  private class Backdrop(private val bitmap: Bitmap?, private val color: Int) : Drawable() {
    private val paint = Paint(Paint.FILTER_BITMAP_FLAG)

    var scrim = 0f
      set(value) {
        if (field != value) {
          field = value
          invalidateSelf()
        }
      }

    override fun draw(canvas: Canvas) {
      if (bitmap != null) canvas.drawBitmap(bitmap, null, bounds, paint) else canvas.drawColor(color)
      if (scrim > 0f) canvas.drawColor(Color.argb((scrim * 255).toInt(), 0, 0, 0))
    }

    override fun setAlpha(alpha: Int) = Unit

    override fun setColorFilter(colorFilter: ColorFilter?) = Unit

    @Deprecated("Deprecated in Java")
    override fun getOpacity() = PixelFormat.OPAQUE
  }

  companion object {
    private const val MAX_SCALE_LOSS = 0.1f
    private const val MAX_SCRIM = 0.2f
    private const val SETTLE_MS = 220L
    private const val COMMIT_MS = 150L
    private const val POP_TIMEOUT_MS = 700L
    private const val SETTLED_TIMEOUT_MS = 500L
    private const val REVEAL_MS = 120L

    /** Material's back-gesture progress curve. */
    private val GESTURE = PathInterpolator(0.1f, 0.1f, 0f, 1f)
    private val SETTLE = PathInterpolator(0.2f, 0f, 0f, 1f)

    /**
     * A preview for what a back press would leave right now, or null when
     * there is nothing to show: nowhere to go back to in here, or a sheet or
     * transparent modal on top.
     */
    fun start(
      root: View,
      snapshots: StackSnapshots,
      backgroundColor: Int,
      fromLeftEdge: Boolean,
      touchY: Float,
    ): StackPreview? {
      val host = BackHost.toLeave(root) ?: return null
      val top = host.top ?: return null
      if (host is BackHost.Stack && (top as Screen).isTranslucent()) return null
      val topView = host.topFrame ?: return null
      return StackPreview(
        host,
        top,
        topView,
        snapshots.get(host),
        backgroundColor,
        if (fromLeftEdge) 1f else -1f,
        touchY,
      )
    }
  }
}
