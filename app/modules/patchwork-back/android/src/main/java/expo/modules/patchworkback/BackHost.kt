package expo.modules.patchworkback

import android.view.View
import android.view.ViewGroup
import com.swmansion.rnscreens.Screen
import com.swmansion.rnscreens.ScreenContainer
import com.swmansion.rnscreens.ScreenStack
import com.swmansion.rnscreens.gamma.tabs.screen.TabsScreen

/** The Tasks tab's route name. Back on any other tab goes there first, then leaves the app. */
private const val HOME_TAB = "(tasks)"

/**
 * A container whose top screen a back press can leave: a stack popping a
 * screen, or a tab navigator going back to its home tab.
 */
internal sealed class BackHost(val view: ViewGroup) {
  /** The screen showing now. */
  abstract val top: View?

  /** The view that holds [top] and moves with the gesture. */
  abstract val topFrame: View?

  /** Whether back would leave [top] for another screen in here. */
  abstract val canLeaveTop: Boolean

  /** Whether back from here would land on [screen]. */
  abstract fun isBackTarget(screen: View): Boolean

  class Stack(private val stack: ScreenStack) : BackHost(stack) {
    override val top get() = stack.topScreen
    override val topFrame get() = top?.parent as? View
    override val canLeaveTop get() = below != null

    override fun isBackTarget(screen: View) = screen === below

    val goingForward get() = stack.goingForward

    /** The screen a pop would reveal. */
    private val below: Screen?
      get() {
        val top = stack.topScreen ?: return null
        val active = stack.fragments
          .map { it.screen }
          .filter { it.activityState != Screen.ActivityState.INACTIVE }
        val index = active.indexOf(top)
        return if (index > 0) active[index - 1] else null
      }
  }

  /** Expo Router's JS `Tabs`, behind the floating navbar and the navigation rail. */
  class JsTabs(private val tabs: ScreenContainer) : BackHost(tabs) {
    override val top get() = tabs.topScreen
    override val topFrame get() = top?.parent as? View
    override val canLeaveTop get() = top?.let { !isBackTarget(it) } ?: false

    // These screens carry no route name, but they mount in tab order with the
    // focused one last (its zIndex is higher). So away from home, home is first.
    override fun isBackTarget(screen: View) =
      tabs.screenCount > 1 && tabs.getScreenAt(0) === screen && tabs.topScreen !== screen
  }

  /** `NativeTabs`: the Material bottom bar. [content] holds only the selected tab. */
  class NativeTabs(private val content: ViewGroup) : BackHost(content) {
    override val top: TabsScreen?
      get() = (content.childCount - 1 downTo 0).firstNotNullOfOrNull { content.getChildAt(it) as? TabsScreen }
    override val topFrame get() = top
    override val canLeaveTop get() = top?.let { !isBackTarget(it) } ?: false

    override fun isBackTarget(screen: View) = (screen as? TabsScreen)?.screenKey == HOME_TAB
  }

  companion object {
    fun of(view: View): BackHost? = when {
      view is ScreenStack -> Stack(view)
      view is ScreenContainer -> JsTabs(view)
      view is ViewGroup && (0 until view.childCount).any { view.getChildAt(it) is TabsScreen } -> NativeTabs(view)
      else -> null
    }

    /**
     * The innermost visible container a back press would act on. React
     * Navigation hands back to the deepest focused navigator first, and only
     * the focused branch of the tree is attached. Under a sheet the screens
     * below stay attached too, so a stack is only searched through its top.
     */
    fun toLeave(view: View): BackHost? {
      if (view.visibility != View.VISIBLE) return null
      if (view is ScreenStack) {
        view.topScreen?.let { top -> toLeave(top)?.let { return it } }
      } else if (view is ViewGroup) {
        for (i in view.childCount - 1 downTo 0) {
          toLeave(view.getChildAt(i))?.let { return it }
        }
      }
      return of(view)?.takeIf { it.canLeaveTop }
    }
  }
}
