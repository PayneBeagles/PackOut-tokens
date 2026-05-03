// Build script for @packout/tokens.
// Reads tokens/*.json (W3C-ish), runs Style Dictionary v5 with custom
// formats to emit iOS Swift, Tailwind v4 CSS, and Android XML.
//
// PACK-42 Phase 1: scaffold only. Phases 2 (iOS) and 3 (web) wire the
// generated outputs into the consumer repos.

import StyleDictionary from 'style-dictionary';

// ─────────────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────────────

const stripPrefix = (name, prefix) =>
  name.startsWith(prefix) ? name.slice(prefix.length) : name;

const kebabToCamel = (kebab) =>
  kebab.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());

const hexToSwift = (hex) => {
  // #RRGGBB → 0xRRGGBB. 8-digit (#RRGGBBAA) is preserved as 0xRRGGBBAA;
  // the iOS hex helper masks to 0xFF anyway, so the alpha channel needs
  // a separate withAlphaComponent call. We surface 8-digit hex via the
  // alpha-aware helper below.
  return `0x${hex.replace(/^#/, '').toUpperCase()}`;
};

const splitHex8 = (hex8) => {
  // #RRGGBBAA → { rgb: '#RRGGBB', alpha: 0..1 }
  const clean = hex8.replace(/^#/, '');
  const rgb = `#${clean.slice(0, 6)}`;
  const alpha = parseInt(clean.slice(6, 8), 16) / 255;
  return { rgb, alpha };
};

const swiftColorLiteral = (hex) => {
  if (hex.length === 9) {
    // 8-digit hex — emit Color(uiColor: UIColor(...).withAlphaComponent(...))
    const { rgb, alpha } = splitHex8(hex);
    return `Color(uiColor: hex(${hexToSwift(rgb)}).withAlphaComponent(${alpha.toFixed(2)}))`;
  }
  return `Color(uiColor: hex(${hexToSwift(hex)}))`;
};

const swiftDynPair = (light, dark) => {
  const lightHex9 = light.length === 9;
  const darkHex9 = dark.length === 9;

  if (!lightHex9 && !darkHex9) {
    return `dyn(${hexToSwift(light)}, ${hexToSwift(dark)})`;
  }

  const lightExpr = lightHex9
    ? (() => {
        const { rgb, alpha } = splitHex8(light);
        return `UIColor.black.withAlphaComponent(${alpha.toFixed(2)})`.replace(
          'UIColor.black',
          rgb === '#000000'
            ? 'UIColor.black'
            : rgb === '#FFFFFF'
            ? 'UIColor.white'
            : `hex(${hexToSwift(rgb)})`
        );
      })()
    : `hex(${hexToSwift(light)})`;
  const darkExpr = darkHex9
    ? (() => {
        const { rgb, alpha } = splitHex8(dark);
        const base =
          rgb === '#000000'
            ? 'UIColor.black'
            : rgb === '#FFFFFF'
            ? 'UIColor.white'
            : `hex(${hexToSwift(rgb)})`;
        return `${base}.withAlphaComponent(${alpha.toFixed(2)})`;
      })()
    : `hex(${hexToSwift(dark)})`;
  return `dyn(${lightExpr}, ${darkExpr})`;
};

const allowedOnPlatform = (token, platform) => {
  const platforms = token.$extensions?.packout?.platforms;
  return !platforms || platforms.includes(platform);
};

const iosName = (token, fallbackPath) => {
  const explicit = token.$extensions?.packout?.['ios-name'];
  if (explicit) return explicit;
  return fallbackPath;
};

// ─────────────────────────────────────────────────────────────────────────────
// Custom format: iOS Swift
// Emits a single file with extensions on PackOutTheme + PackOutMotion.
// ─────────────────────────────────────────────────────────────────────────────

const formatIosSwift = ({ dictionary }) => {
  const tokens = dictionary.allTokens.filter((t) => allowedOnPlatform(t, 'ios'));

  const colors = tokens.filter((t) => t.$type === 'color' || t.$type === 'color-pair');
  const dimensions = tokens.filter((t) => t.$type === 'dimension');
  const motionDurations = tokens.filter(
    (t) => t.$type === 'duration' && t.path[0] === 'motion'
  );
  const springs = tokens.filter((t) => t.$type === 'spring');

  // Bucket colors by source group: raw palette vs google-brand vs semantic vs chart-cat.
  const isRawPalette = (t) =>
    !['semantic', 'google-brand', 'chart-cat'].includes(t.path[1]);
  const isSemantic = (t) => t.path[1] === 'semantic';
  const isGoogle = (t) => t.path[1] === 'google-brand';
  const isChart = (t) => t.path[1] === 'chart-cat';

  const renderRawColor = (t) => {
    // path: ['color', 'moss', '700'] → 'moss700'
    // path: ['color', 'bone'] → 'bone'
    // path: ['color', 'moss', 'tint', 'dark'] → 'mossTintDark'
    const tail = t.path.slice(1).join('-');
    const name = kebabToCamel(tail);
    return `    static let ${name} = ${swiftColorLiteral(t.$value)}`;
  };

  const renderSemanticColor = (t) => {
    // path: ['color', 'semantic', 'canvas'] → 'canvas'
    // path: ['color', 'semantic', 'text-primary'] → 'textPrimary'
    const tail = t.path.slice(2).join('-');
    const name = kebabToCamel(tail);
    if (t.$type === 'color') {
      return `    static let ${name} = ${swiftColorLiteral(t.$value)}`;
    }
    const { light, dark } = t.$value;
    return `    static let ${name} = ${swiftDynPair(light, dark)}`;
  };

  const renderGoogleColor = (t) => {
    // path: ['color', 'google-brand', 'blue'] → 'googleBrandBlue'
    const tail = ['google', 'brand', ...t.path.slice(2)].join('-');
    const name = kebabToCamel(tail);
    return `    static let ${name} = ${swiftColorLiteral(t.$value)}`;
  };

  const renderChartColor = (t) => {
    // path: ['color', 'chart-cat', '3'] → 'chartCat3'
    const tail = ['chart', 'cat', ...t.path.slice(2)].join('-');
    const name = kebabToCamel(tail);
    return `    static let ${name} = ${swiftColorLiteral(t.$value)}`;
  };

  const renderDimension = (t) => {
    const name = iosName(t, kebabToCamel(t.path.slice(1).join('-')));
    return `    static let ${name}: CGFloat = ${t.$value}`;
  };

  const renderDuration = (t) => {
    // path: ['motion', 'duration', 'fast']
    // ios-name override (e.g. base → medium); seconds via ios-seconds
    const seconds = t.$extensions?.packout?.['ios-seconds'] ?? 0;
    const baseName = t.path[t.path.length - 1];
    const name = iosName(t, baseName);
    return `    static let ${name} = Animation.easeInOut(duration: ${seconds})`;
  };

  const renderSpring = (t) => {
    // path: ['motion', 'spring', 'default'|'snappy']
    const name = iosName(t, kebabToCamel(t.path.slice(2).join('-')));
    const { response, damping } = t.$value;
    return `    static let ${name} = Animation.spring(response: ${response}, dampingFraction: ${damping})`;
  };

  const lines = [];
  lines.push('// AUTO-GENERATED by @packout/tokens — do not edit by hand.');
  lines.push('// Run `pnpm tokens:build` from pack-out/tokens/ to regenerate.');
  lines.push('// Source: pack-out/tokens/tokens/*.json');
  lines.push('');
  lines.push('import SwiftUI');
  lines.push('import UIKit');
  lines.push('');
  lines.push('extension PackOutTheme {');
  lines.push('');
  lines.push('    // MARK: - Generated raw palette');
  lines.push('');
  for (const t of colors.filter(isRawPalette)) {
    lines.push(renderRawColor(t));
  }
  lines.push('');
  lines.push('    // MARK: - Generated chart palette (iOS-only)');
  lines.push('');
  for (const t of colors.filter(isChart)) {
    lines.push(renderChartColor(t));
  }
  lines.push('');
  lines.push('    // MARK: - Generated brand colors (third-party)');
  lines.push('');
  for (const t of colors.filter(isGoogle)) {
    lines.push(renderGoogleColor(t));
  }
  lines.push('');
  lines.push('    // MARK: - Generated semantic surfaces / text / borders / accent / status');
  lines.push('');
  for (const t of colors.filter(isSemantic)) {
    lines.push(renderSemanticColor(t));
  }
  lines.push('');
  lines.push('    // MARK: - Generated spacing');
  lines.push('');
  for (const t of dimensions.filter((t) => t.path[0] === 'spacing')) {
    lines.push(renderDimension(t));
  }
  lines.push('');
  lines.push('    // MARK: - Generated radii');
  lines.push('');
  for (const t of dimensions.filter((t) => t.path[0] === 'radius')) {
    lines.push(renderDimension(t));
  }
  lines.push('');
  lines.push('}');
  lines.push('');
  lines.push('extension PackOutMotion {');
  lines.push('');
  lines.push('    // MARK: - Generated durations');
  lines.push('');
  for (const t of motionDurations) {
    lines.push(renderDuration(t));
  }
  lines.push('');
  lines.push('    // MARK: - Generated spring presets');
  lines.push('');
  for (const t of springs) {
    lines.push(renderSpring(t));
  }
  lines.push('');
  lines.push('}');
  lines.push('');
  return lines.join('\n');
};

// ─────────────────────────────────────────────────────────────────────────────
// Custom format: web Tailwind v4 CSS (@theme block)
// ─────────────────────────────────────────────────────────────────────────────

const formatWebCss = ({ dictionary }) => {
  const tokens = dictionary.allTokens.filter((t) => allowedOnPlatform(t, 'web'));

  const colors = tokens.filter((t) => t.$type === 'color' || t.$type === 'color-pair');
  const durations = tokens.filter((t) => t.$type === 'duration');
  const eases = tokens.filter((t) => t.$type === 'cubicBezier');
  const fontFamilies = tokens.filter((t) => t.$type === 'fontFamily');

  // Web emits raw palette only — semantic light/dark pairs and aliased ring
  // tokens are exposed as `--color-*` from the light side, with dark
  // overrides emitted under `.dark` outside the @theme block.
  //
  // Today's globals.css does NOT have `--color-canvas` / `--color-card` /
  // etc. — those are iOS-only semantic tokens. Web only gets the raw
  // palette + aliased ring + ring-offset. Phase 1 mirrors that exactly.

  const isRawPaletteForWeb = (t) =>
    t.$type === 'color' && t.path[1] !== 'semantic' && t.path[1] !== 'google-brand' && t.path[1] !== 'chart-cat';

  const isRingAlias = (t) =>
    t.$type === 'color-pair' && (t.path[1] === 'ring' || t.path[1] === 'ring-offset');

  const cssVarName = (t) => {
    // path: ['color', 'moss', '700'] → '--color-moss-700'
    // path: ['color', 'moss', 'tint', 'dark'] → '--color-moss-tint-dark'
    // path: ['color', 'bone'] → '--color-bone'
    // path: ['color', 'ring'] → '--color-ring'
    // path: ['color', 'ring-offset'] → '--color-ring-offset'
    return `--color-${t.path.slice(1).join('-')}`;
  };

  const cssDurationName = (t) => `--duration-${t.path[t.path.length - 1]}`;
  const cssEaseName = (t) => `--ease-${t.path[t.path.length - 1]}`;
  const cssFontName = (t) => `--font-${t.path[t.path.length - 1]}`;

  // Resolve ring aliases — when the value references {color.moss.700}, SD
  // already resolved it to the literal value at this stage. We want to
  // emit `var(--color-moss-700)` instead. The `original` field still
  // holds the alias text.
  const resolveAliasValue = (rawValue) => {
    if (typeof rawValue !== 'string') return rawValue;
    const match = rawValue.match(/^\{(.+)\}$/);
    if (!match) return rawValue;
    return `var(--color-${match[1].replace(/^color\./, '').split('.').join('-')})`;
  };

  const lines = [];
  lines.push('/* AUTO-GENERATED by @packout/tokens — do not edit by hand. */');
  lines.push('/* Run `pnpm tokens:build` from pack-out/tokens/ to regenerate. */');
  lines.push('/* Source: pack-out/tokens/tokens/*.json */');
  lines.push('');
  lines.push('@theme {');
  lines.push('  /* warm neutrals (light surfaces) */');
  for (const t of colors.filter((t) => isRawPaletteForWeb(t) && ['bone', 'paper'].includes(t.path[1]))) {
    lines.push(`  ${cssVarName(t)}: ${t.$value};`);
  }
  for (const t of colors.filter((t) => isRawPaletteForWeb(t) && t.path[1] === 'stone')) {
    lines.push(`  ${cssVarName(t)}: ${t.$value};`);
  }
  for (const t of colors.filter((t) => isRawPaletteForWeb(t) && t.path[1] === 'ink')) {
    lines.push(`  ${cssVarName(t)}: ${t.$value};`);
  }
  lines.push('');
  lines.push('  /* dark surfaces */');
  for (const t of colors.filter((t) => isRawPaletteForWeb(t) && t.path[1] === 'ink-bg')) {
    lines.push(`  ${cssVarName(t)}: ${t.$value};`);
  }
  for (const t of colors.filter((t) => isRawPaletteForWeb(t) && (t.path[1] === 'charcoal' || t.path[1] === 'charcoal-elev'))) {
    lines.push(`  ${cssVarName(t)}: ${t.$value};`);
  }
  for (const t of colors.filter((t) => isRawPaletteForWeb(t) && t.path[1] === 'slate')) {
    lines.push(`  ${cssVarName(t)}: ${t.$value};`);
  }
  for (const t of colors.filter((t) => isRawPaletteForWeb(t) && t.path[1] === 'bone-200')) {
    lines.push(`  ${cssVarName(t)}: ${t.$value};`);
  }
  lines.push('');
  lines.push('  /* moss accent */');
  for (const t of colors.filter((t) => isRawPaletteForWeb(t) && t.path[1] === 'moss')) {
    lines.push(`  ${cssVarName(t)}: ${t.$value};`);
  }
  lines.push('');
  lines.push('  /* semantic */');
  for (const t of colors.filter((t) => isRawPaletteForWeb(t) && ['amber', 'amber-dark', 'rust', 'rust-dark', 'rust-800', 'sky', 'sky-dark'].includes(t.path[1]))) {
    lines.push(`  ${cssVarName(t)}: ${t.$value};`);
  }
  lines.push('');
  lines.push('  /* focus ring (light defaults; dark overrides emitted outside @theme) */');
  for (const t of colors.filter(isRingAlias)) {
    const original = t.original.$value.light;
    const lightCss = resolveAliasValue(original);
    lines.push(`  ${cssVarName(t)}: ${lightCss};`);
  }
  lines.push('');
  lines.push('  /* motion tokens — durations + easing curves. Tailwind v4 auto-generates');
  lines.push('     `duration-fast/base/slow` and `ease-out/in-out/spring` utilities from');
  lines.push('     these. Tree-shaken until consumed in source (JIT). Pair with iOS');
  lines.push('     `PackOutMotion` (PACK-33) for cross-platform parity. */');
  for (const t of durations) {
    lines.push(`  ${cssDurationName(t)}: ${t.$value};`);
  }
  for (const t of eases) {
    lines.push(`  ${cssEaseName(t)}: ${t.$value};`);
  }
  lines.push('');
  for (const t of fontFamilies) {
    lines.push(`  ${cssFontName(t)}: ${t.$value};`);
  }
  lines.push('}');
  lines.push('');
  lines.push('/* Dark-mode overrides for ring tokens. Applied via the .dark class set');
  lines.push('   by ThemeScript on <html>; matches the @variant dark rule in globals.css. */');
  lines.push('.dark {');
  for (const t of colors.filter(isRingAlias)) {
    const original = t.original.$value.dark;
    const darkCss = resolveAliasValue(original);
    lines.push(`  ${cssVarName(t)}: ${darkCss};`);
  }
  lines.push('}');
  lines.push('');
  return lines.join('\n');
};

// ─────────────────────────────────────────────────────────────────────────────
// Custom format: Android XML colors (placeholder for PACK-24)
// ─────────────────────────────────────────────────────────────────────────────

const formatAndroidXml = ({ dictionary }) => {
  const tokens = dictionary.allTokens.filter(
    (t) => t.$type === 'color' && allowedOnPlatform(t, 'android')
  );
  const lines = [];
  lines.push('<?xml version="1.0" encoding="utf-8"?>');
  lines.push('<!-- AUTO-GENERATED by @packout/tokens — do not edit by hand. -->');
  lines.push('<!-- Placeholder for PACK-24 (Android port). Phase 1 emits raw palette only. -->');
  lines.push('<resources>');
  for (const t of tokens) {
    if (t.path[1] === 'semantic' || t.path[1] === 'google-brand' || t.path[1] === 'chart-cat') {
      continue;
    }
    const name = t.path.slice(1).join('_').replace(/-/g, '_');
    lines.push(`    <color name="${name}">${t.$value}</color>`);
  }
  lines.push('</resources>');
  lines.push('');
  return lines.join('\n');
};

// ─────────────────────────────────────────────────────────────────────────────
// Build
// ─────────────────────────────────────────────────────────────────────────────

const sd = new StyleDictionary({
  source: ['tokens/**/*.json'],
  hooks: {
    formats: {
      'packout/swift': formatIosSwift,
      'packout/css': formatWebCss,
      'packout/android-xml': formatAndroidXml,
    },
    transforms: {
      // Unique kebab-case `name` derived from the full path. Our custom
      // formats don't rely on `name` (they read `t.path` directly), but
      // SD logs a "token collision" warning when sibling palette tokens
      // (e.g. stone.50 + slate.50) share the same default `name` value.
      // Setting a unique name silences the warning without changing output.
      'packout/name/path': {
        type: 'name',
        transform: (token) => token.path.join('-'),
      },
    },
  },
  log: { warnings: 'warn', verbosity: 'default' },
  platforms: {
    ios: {
      transforms: ['packout/name/path'],
      buildPath: 'dist/ios/',
      files: [
        {
          destination: 'Tokens.swift',
          format: 'packout/swift',
        },
      ],
    },
    web: {
      transforms: ['packout/name/path'],
      buildPath: 'dist/web/',
      files: [
        {
          destination: 'generated-tokens.css',
          format: 'packout/css',
        },
      ],
    },
    android: {
      transforms: ['packout/name/path'],
      buildPath: 'dist/android/values/',
      files: [
        {
          destination: 'colors.xml',
          format: 'packout/android-xml',
        },
      ],
    },
  },
});

await sd.cleanAllPlatforms();
await sd.buildAllPlatforms();
console.log('✓ tokens:build complete — output in dist/');
