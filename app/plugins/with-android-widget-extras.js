const fs = require('fs');
const path = require('path');
const { withDangerousMod } = require('expo/config-plugins');

/**
 * Extras for the expo-widgets Android widgets that its own plugin doesn't write:
 *
 * - `minResizeWidth` / `minResizeHeight`, so a widget can shrink below its default
 *   size in the launcher (every widget already resizes both ways).
 * - `previewLayout`: what the launcher's widget picker shows (Android 12+). Each one is a
 *   plain RemoteViews layout in plugins/widget-android/previews, coloured with the
 *   wallpaper's Material You palette through the `wgp_*` colours below, so the preview
 *   matches what you get on the Home Screen.
 * - The icons the widget layouts draw (`Image source={{ uri: 'wg_add' }}`), from
 *   plugins/widget-android/drawable.
 *
 * Must be listed before `expo-widgets` in app.config.js: dangerous mods run last-added
 * first, so listing it earlier makes it run after expo-widgets has written its XML.
 */
// eslint-disable-next-line no-undef -- a CommonJS config plugin, run by Node
const SOURCE = path.join(__dirname, 'widget-android');

/** `TodayWidget` -> `today_widget`, matching expo-widgets' resource names. */
function resourceName(name) {
  return name
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^A-Za-z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();
}

function copyDir(from, to) {
  if (!fs.existsSync(from)) return;
  fs.mkdirSync(to, { recursive: true });
  for (const file of fs.readdirSync(from)) {
    fs.copyFileSync(path.join(from, file), path.join(to, file));
  }
}

/** Light and dark Material You roles for the previews, from the system palette (API 31+). */
function previewColors(dark) {
  const role = {
    wgp_surface: dark ? 'system_neutral1_900' : 'system_neutral1_50',
    wgp_surface_high: dark ? 'system_neutral1_800' : 'system_neutral1_100',
    wgp_on_surface: dark ? 'system_neutral1_100' : 'system_neutral1_900',
    wgp_on_surface_variant: dark ? 'system_neutral2_200' : 'system_neutral2_700',
    wgp_outline: dark ? 'system_neutral2_400' : 'system_neutral2_500',
    wgp_primary: dark ? 'system_accent1_200' : 'system_accent1_600',
    wgp_on_primary: dark ? 'system_accent1_800' : 'system_accent1_0',
    wgp_primary_container: dark ? 'system_accent1_700' : 'system_accent1_100',
    wgp_on_primary_container: dark ? 'system_accent1_100' : 'system_accent1_900',
    wgp_secondary_container: dark ? 'system_accent2_700' : 'system_accent2_100',
    wgp_on_secondary_container: dark ? 'system_accent2_100' : 'system_accent2_900',
    wgp_tertiary_container: dark ? 'system_accent3_700' : 'system_accent3_100',
    wgp_on_tertiary_container: dark ? 'system_accent3_100' : 'system_accent3_900',
  };
  const items = Object.entries(role).map(([name, system]) => `  <color name="${name}">@android:color/${system}</color>`);
  items.push(`  <color name="wgp_error">${dark ? '#F2B8B5' : '#B3261E'}</color>`);
  return `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n${items.join('\n')}\n</resources>\n`;
}

/** Static fallbacks so the layouts resolve below API 31 (where previews aren't used). */
function fallbackColors() {
  const fixed = {
    wgp_surface: '#F3EDF7',
    wgp_surface_high: '#ECE6F0',
    wgp_on_surface: '#1D1B20',
    wgp_on_surface_variant: '#49454F',
    wgp_outline: '#79747E',
    wgp_primary: '#6750A4',
    wgp_on_primary: '#FFFFFF',
    wgp_primary_container: '#EADDFF',
    wgp_on_primary_container: '#21005D',
    wgp_secondary_container: '#E8DEF8',
    wgp_on_secondary_container: '#1D192B',
    wgp_tertiary_container: '#FFD8E4',
    wgp_on_tertiary_container: '#31111D',
    wgp_error: '#B3261E',
  };
  const items = Object.entries(fixed).map(([name, value]) => `  <color name="${name}">${value}</color>`);
  return `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n${items.join('\n')}\n</resources>\n`;
}

function setAttr(xml, name, value) {
  const attr = `android:${name}="${value}"`;
  const existing = new RegExp(`android:${name}="[^"]*"`);
  if (existing.test(xml)) return xml.replace(existing, attr);
  return xml.replace('<appwidget-provider', `<appwidget-provider\n  ${attr}`);
}

module.exports = function withAndroidWidgetExtras(config, { widgets = [] } = {}) {
  return withDangerousMod(config, [
    'android',
    async (mod) => {
      const res = path.join(mod.modRequest.platformProjectRoot, 'app/src/main/res');
      copyDir(path.join(SOURCE, 'drawable'), path.join(res, 'drawable'));

      const layoutDir = path.join(res, 'layout');
      fs.mkdirSync(layoutDir, { recursive: true });
      for (const dir of ['values', 'values-v31', 'values-night-v31']) fs.mkdirSync(path.join(res, dir), { recursive: true });
      fs.writeFileSync(path.join(res, 'values/widget_preview_colors.xml'), fallbackColors());
      fs.writeFileSync(path.join(res, 'values-v31/widget_preview_colors.xml'), previewColors(false));
      fs.writeFileSync(path.join(res, 'values-night-v31/widget_preview_colors.xml'), previewColors(true));

      for (const widget of widgets) {
        if (!widget.android) continue;
        const name = resourceName(widget.name);
        const infoPath = path.join(res, 'xml', `${name}_info.xml`);
        if (!fs.existsSync(infoPath)) {
          throw new Error(`with-android-widget-extras: ${infoPath} is missing. List this plugin before expo-widgets.`);
        }
        let xml = fs.readFileSync(infoPath, 'utf8');
        const { minResizeWidth, minResizeHeight } = widget.android;
        if (minResizeWidth) xml = setAttr(xml, 'minResizeWidth', `${minResizeWidth}dp`);
        if (minResizeHeight) xml = setAttr(xml, 'minResizeHeight', `${minResizeHeight}dp`);

        const preview = path.join(SOURCE, 'previews', `${name}.xml`);
        if (fs.existsSync(preview)) {
          fs.copyFileSync(preview, path.join(layoutDir, `widget_preview_${name}.xml`));
          xml = setAttr(xml, 'previewLayout', `@layout/widget_preview_${name}`);
        }
        fs.writeFileSync(infoPath, xml);
      }
      return mod;
    },
  ]);
};
