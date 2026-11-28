// Props the expo-widgets Android runtime reads that `@expo/ui`'s Compose types don't declare.
import '@expo/ui/jetpack-compose';

declare module '@expo/ui/jetpack-compose' {
  interface ButtonProps {
    /**
     * Widgets only: what a tap does. A name calls the widget's `onClick` and merges the props
     * it returns; `open:<url>` opens that deep link in the app (patches/expo-widgets).
     */
    target?: string;
  }
}
