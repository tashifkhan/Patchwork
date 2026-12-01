# The predictive back module looks up ReactActivity's callback by type.
-keepclassmembers class com.facebook.react.ReactActivity {
    private final androidx.activity.OnBackPressedCallback *;
}
