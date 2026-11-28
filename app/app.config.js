/**
 * Home Screen widgets. Android sizes are dp; `minResize*` lets them shrink below the
 * default size in the launcher (see plugins/with-android-widget-extras).
 */
const WIDGETS = [
  {
    name: 'TodayWidget',
    displayName: 'Today',
    description: 'What is due today, with anything overdue on top.',
    ios: { supportedFamilies: ['systemSmall', 'systemMedium', 'systemLarge'] },
    android: { minWidth: 180, minHeight: 110, targetCellWidth: 3, targetCellHeight: 3, minResizeWidth: 110, minResizeHeight: 110, initialLayout: './src/widgets/TodayWidget.android.tsx' },
  },
  {
    name: 'UpcomingWidget',
    displayName: 'Upcoming',
    description: 'Overdue, today, tomorrow and later, grouped by day.',
    ios: { supportedFamilies: ['systemMedium', 'systemLarge'] },
    android: { minWidth: 250, minHeight: 180, targetCellWidth: 4, targetCellHeight: 3, minResizeWidth: 180, minResizeHeight: 110, initialLayout: './src/widgets/UpcomingWidget.android.tsx' },
  },
  {
    name: 'WeekWidget',
    displayName: 'Week',
    description: 'The next seven days at a glance, with today\'s schedule.',
    ios: { supportedFamilies: ['systemMedium', 'systemLarge'] },
    android: { minWidth: 250, minHeight: 110, targetCellWidth: 4, targetCellHeight: 3, minResizeWidth: 250, minResizeHeight: 80, initialLayout: './src/widgets/WeekWidget.android.tsx' },
  },
  {
    name: 'GlanceWidget',
    displayName: 'Next up',
    description: 'The date in big type and the next thing on your plate.',
    ios: { supportedFamilies: ['systemSmall', 'systemMedium'] },
    android: { minWidth: 180, minHeight: 110, targetCellWidth: 4, targetCellHeight: 2, minResizeWidth: 110, minResizeHeight: 80, initialLayout: './src/widgets/GlanceWidget.android.tsx' },
  },
  {
    name: 'ProgressWidget',
    displayName: 'Progress',
    description: 'How much of today is done, as a ring.',
    ios: { supportedFamilies: ['systemSmall', 'systemMedium'] },
    android: { minWidth: 110, minHeight: 110, targetCellWidth: 2, targetCellHeight: 2, minResizeWidth: 110, minResizeHeight: 110, initialLayout: './src/widgets/ProgressWidget.android.tsx' },
  },
  {
    name: 'FocusWidget',
    displayName: 'Focus',
    description: 'The focus timer, today\'s focus time and your streak.',
    ios: { supportedFamilies: ['systemSmall', 'systemMedium'] },
    android: { minWidth: 110, minHeight: 110, targetCellWidth: 2, targetCellHeight: 2, minResizeWidth: 110, minResizeHeight: 110, initialLayout: './src/widgets/FocusWidget.android.tsx' },
  },
  {
    name: 'CaptureWidget',
    displayName: 'Quick add',
    description: 'One tap to a new to-do, the brain dump, a focus block or search.',
    ios: { supportedFamilies: ['systemSmall', 'systemMedium'] },
    android: { minWidth: 180, minHeight: 50, targetCellWidth: 4, targetCellHeight: 1, minResizeWidth: 110, minResizeHeight: 50, initialLayout: './src/widgets/CaptureWidget.android.tsx' },
  },
  {
    name: 'ListWidget',
    displayName: 'List',
    description: 'To-dos from the list you opened last.',
    ios: { supportedFamilies: ['systemSmall', 'systemMedium', 'systemLarge'] },
    android: { minWidth: 180, minHeight: 110, targetCellWidth: 3, targetCellHeight: 3, minResizeWidth: 110, minResizeHeight: 110, initialLayout: './src/widgets/ListWidget.android.tsx' },
  },
  {
    name: 'BoardsWidget',
    displayName: 'Board',
    description: 'Columns and cards from the board you opened last.',
    ios: { supportedFamilies: ['systemSmall', 'systemMedium', 'systemLarge'] },
    android: { minWidth: 250, minHeight: 180, targetCellWidth: 4, targetCellHeight: 3, minResizeWidth: 180, minResizeHeight: 110, initialLayout: './src/widgets/BoardsWidget.android.tsx' },
  },
  {
    name: 'LockWidget',
    displayName: 'Quick View',
    description: 'Lock Screen glance for your tasks.',
    ios: { supportedFamilies: ['accessoryCircular', 'accessoryRectangular', 'accessoryInline'] },
    android: null,
  },
];

module.exports = ({ config }) => {
  const isDev = process.env.APP_VARIANT === 'development';
  const iosBundleId = isDev ? 'codes.tashhif.patchwork.dev' : 'codes.tashhif.patchwork';
  const widgetsGroupId = `group.${iosBundleId}`;
  const widgetsBundleId = `${iosBundleId}.ExpoWidgetsTarget`;

  return {
    ...config,
    name: isDev ? 'Patchwork (Dev)' : 'Patchwork',
    ios: {
      ...config.ios,
      bundleIdentifier: iosBundleId,
      deploymentTarget: '16.4',
      infoPlist: {
        ...(config.ios && config.ios.infoPlist),
        ITSAppUsesNonExemptEncryption: false,
      },
      entitlements: {
        ...(config.ios && config.ios.entitlements),
        'com.apple.security.application-groups': [widgetsGroupId],
      },
    },
    android: {
      ...config.android,
      package: iosBundleId,
      // Lets the focus timer notification become a Live Update (status bar chip) on Android 16+.
      permissions: [...((config.android && config.android.permissions) || []), 'android.permission.POST_PROMOTED_NOTIFICATIONS'],
    },
    plugins: [
      ...(config.plugins ?? []),
      'expo-background-task',
      [
        'expo-font',
        {
          // Google Sans Flex cuts for the focus timer (see assets/fonts/OFL.txt).
          fonts: [
            './assets/fonts/PatchworkClock-Stopwatch.ttf',
            './assets/fonts/PatchworkClock-TimerRun.ttf',
            './assets/fonts/PatchworkClock-TimerIdle.ttf',
            './assets/fonts/PatchworkClock-Title.ttf',
            './assets/fonts/PatchworkClock-Label.ttf',
            './assets/fonts/PatchworkClock-Body.ttf',
          ],
        },
      ],
      'expo-image',
      'expo-secure-store',
      // Picker previews, resize limits and icons for the Android widgets. Listed before
      // expo-widgets on purpose: mods run in reverse order, so this edits its XML after it's written.
      ['./plugins/with-android-widget-extras', { widgets: WIDGETS }],
      [
        'expo-widgets',
        {
          bundleIdentifier: widgetsBundleId,
          groupIdentifier: widgetsGroupId,
          enablePushNotifications: true,
          enableAndroid: true,
          widgets: WIDGETS,
        },
      ],
      './plugins/with-android-workmanager-dedupe',
      './plugins/with-android-wallpaper-recreate',
      './plugins/with-android-local-ai',
      // Quick actions, Siri App Shortcuts (see modules/patchwork-shortcuts).
      './plugins/with-shortcuts',
    ],
  };
};
