/**
 * tokens.ts — the "Cellar" design system.
 *
 * Direction: a wine cellar is a dark, cool, subterranean room where bottles are
 * identified by chalk on slate bin tags, not by their photographs. That's both an
 * aesthetic and a practical fit — our label imagery is patchy and inconsistent, so
 * the app leans on typography and encoded colour instead of photos.
 *
 * The one place we spend boldness: the maturity ramp. Colour here is never
 * decorative — it's the rim colour a real wine shows as it ages, from purple in
 * youth through garnet and gold at peak to tawny in decline. It appears on every
 * card, in the detail header, and in push notifications, and it means the same
 * thing everywhere.
 *
 * Everything else stays quiet: one interactive accent (bottle glass green), a
 * three-face type system, and generous negative space.
 */

// ---------------------------------------------------------------------------
// Palette
// ---------------------------------------------------------------------------

export const palette = {
    // Cellar dark — near-black with a cool green cast, like slate in low light.
    slate900: '#0F1412',
    slate800: '#131816',
    slate700: '#1B211E',
    slate600: '#232A26',
    slate500: '#2E3733',

    // Limestone — the light mode ground. Cool and chalky, not warm cream.
    stone50: '#F5F6F2',
    stone100: '#EDEFEA',
    stone200: '#DFE2DB',
    stone300: '#C6CBC2',

    chalk: '#E9ECE6',
    chalkDim: '#9AA49E',
    ink: '#161A18',
    inkDim: '#5C665F',

    // Interactive accent: antique bottle glass.
    bottle: '#3F7A5E',
    bottleBright: '#4E9673',
    bottleDim: '#2C5642',

    // Maturity ramp — the rim colour of wine as it ages.
    rimYouthful: '#6C4A9C', // purple rim, too young
    rimApproaching: '#A02040', // garnet, coming into its window
    rimPeak: '#D0972F', // gold, drink it
    rimPast: '#8A5A3B', // tawny, fading

    // Status
    danger: '#B4342F',
    warning: '#C8862B',
    success: '#3F7A5E',
} as const;

// ---------------------------------------------------------------------------
// Maturity — the one piece of encoded colour in the system
// ---------------------------------------------------------------------------

export type Maturity = 'unknown' | 'youthful' | 'approaching' | 'peak' | 'past';

export const maturity: Record<Maturity, { color: string; label: string; short: string }> = {
    unknown: { color: palette.chalkDim, label: 'No drink window', short: '—' },
    youthful: { color: palette.rimYouthful, label: 'Too young', short: 'Young' },
    approaching: { color: palette.rimApproaching, label: 'Approaching peak', short: 'Soon' },
    peak: { color: palette.rimPeak, label: 'Ready to drink', short: 'Ready' },
    past: { color: palette.rimPast, label: 'Past its window', short: 'Past' },
};

/**
 * Where a bottle sits in its life, from whatever dates we have.
 * `approaching` starts one year out — close enough to plan around, far enough
 * that it isn't yet the same thing as "ready".
 */
export function getMaturity(
    drinkFrom?: string | null,
    drinkTo?: string | null,
    now: Date = new Date()
): Maturity {
    const from = drinkFrom ? new Date(drinkFrom) : null;
    const to = drinkTo ? new Date(drinkTo) : null;
    if (!from && !to) return 'unknown';

    if (to && now > to) return 'past';
    if (from && now >= from) return 'peak';
    if (from) {
        const daysOut = (from.getTime() - now.getTime()) / 86_400_000;
        return daysOut <= 365 ? 'approaching' : 'youthful';
    }
    return 'peak'; // has a drink_to still in the future but no start date
}

/** 0–1 position through the drink window, for the maturity bar's marker. */
export function maturityProgress(
    drinkFrom?: string | null,
    drinkTo?: string | null,
    now: Date = new Date()
): number {
    const from = drinkFrom ? new Date(drinkFrom).getTime() : null;
    const to = drinkTo ? new Date(drinkTo).getTime() : null;
    if (!from || !to || to <= from) return getMaturity(drinkFrom, drinkTo, now) === 'past' ? 1 : 0.5;
    return Math.max(0, Math.min(1, (now.getTime() - from) / (to - from)));
}

// ---------------------------------------------------------------------------
// Schemes
// ---------------------------------------------------------------------------

export interface Scheme {
    mode: 'dark' | 'light';
    bg: string;
    bgSunken: string;
    surface: string;
    surfaceRaised: string;
    border: string;
    borderStrong: string;
    text: string;
    textDim: string;
    textFaint: string;
    accent: string;
    accentText: string;
    accentSurface: string;
    danger: string;
    overlay: string;
}

export const darkScheme: Scheme = {
    mode: 'dark',
    bg: palette.slate800,
    bgSunken: palette.slate900,
    surface: palette.slate700,
    surfaceRaised: palette.slate600,
    border: 'rgba(233,236,230,0.10)',
    borderStrong: 'rgba(233,236,230,0.20)',
    text: palette.chalk,
    textDim: palette.chalkDim,
    textFaint: 'rgba(233,236,230,0.42)',
    accent: palette.bottleBright,
    accentText: '#08110C',
    accentSurface: 'rgba(78,150,115,0.14)',
    danger: '#E06A63',
    overlay: 'rgba(8,11,10,0.72)',
};

export const lightScheme: Scheme = {
    mode: 'light',
    bg: palette.stone100,
    bgSunken: palette.stone200,
    surface: palette.stone50,
    surfaceRaised: '#FFFFFF',
    border: 'rgba(22,26,24,0.10)',
    borderStrong: 'rgba(22,26,24,0.20)',
    text: palette.ink,
    textDim: palette.inkDim,
    textFaint: 'rgba(22,26,24,0.42)',
    accent: palette.bottle,
    accentText: '#FFFFFF',
    accentSurface: 'rgba(63,122,94,0.10)',
    danger: palette.danger,
    overlay: 'rgba(22,26,24,0.45)',
};

// ---------------------------------------------------------------------------
// Type
// ---------------------------------------------------------------------------
//
// Bodoni Moda for wine and producer names — it's the didone lineage that actual
// Bordeaux label plates were engraved in, and it only appears at large sizes
// where its thin strokes survive.
// IBM Plex Sans carries the interface.
// IBM Plex Mono carries anything that is *data*: vintages, rack codes, prices,
// counts. Setting years in mono is the small move that makes the cellar read
// like an inventory rather than a catalogue.

export const fonts = {
    display: 'BodoniModa_600SemiBold',
    displayItalic: 'BodoniModa_500Medium_Italic',
    body: 'IBMPlexSans_400Regular',
    bodyMedium: 'IBMPlexSans_500Medium',
    bodySemi: 'IBMPlexSans_600SemiBold',
    mono: 'IBMPlexMono_500Medium',
} as const;

export const type = {
    display: { fontFamily: fonts.display, fontSize: 30, lineHeight: 34, letterSpacing: -0.4 },
    title: { fontFamily: fonts.display, fontSize: 22, lineHeight: 27, letterSpacing: -0.2 },
    wineName: { fontFamily: fonts.display, fontSize: 18, lineHeight: 22, letterSpacing: -0.1 },
    body: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22 },
    bodyStrong: { fontFamily: fonts.bodySemi, fontSize: 15, lineHeight: 22 },
    small: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18 },
    caption: { fontFamily: fonts.body, fontSize: 11, lineHeight: 15 },
    /** Section headers and status chips — chalk lettering on a bin tag. */
    eyebrow: {
        fontFamily: fonts.mono,
        fontSize: 10,
        lineHeight: 14,
        letterSpacing: 1.4,
        textTransform: 'uppercase' as const,
    },
    /** Vintages, rack codes, prices. */
    data: { fontFamily: fonts.mono, fontSize: 13, lineHeight: 18, letterSpacing: 0.2 },
    dataLarge: { fontFamily: fonts.mono, fontSize: 16, lineHeight: 20, letterSpacing: 0.4 },
} as const;

// ---------------------------------------------------------------------------
// Space, radius, elevation
// ---------------------------------------------------------------------------

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 } as const;

export const radius = { sm: 4, md: 8, lg: 12, xl: 18, pill: 999 } as const;

/** Cards sit on the surface, they don't float above it. Shadows stay subtle. */
export const elevation = {
    card: {
        shadowColor: '#000',
        shadowOpacity: 0.18,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 3 },
        elevation: 2,
    },
    sheet: {
        shadowColor: '#000',
        shadowOpacity: 0.3,
        shadowRadius: 24,
        shadowOffset: { width: 0, height: -6 },
        elevation: 12,
    },
} as const;

export const motion = {
    fast: 140,
    base: 220,
    slow: 380,
} as const;