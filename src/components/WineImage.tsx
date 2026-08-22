/**
 * WineImage.tsx — label image with a designed fallback.
 *
 * Catalog imagery is missing or broken for a large share of the wines, so the
 * fallback isn't an edge case — it's a primary state and gets designed like one.
 * When there's no photo we draw the cellar's own solution: a bin tag with the
 * producer's initials, tinted by wine type. Deterministic, so the same bottle
 * always looks the same, and it never leaves a grey box in the grid.
 *
 * Install: npx expo install expo-image
 */

import React, { useState, useMemo } from 'react';
import { View, Text, StyleSheet, ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { useTheme } from '../theme/ThemeProvider';
import { getImageUrl } from '../config/api';

type WineType = string | null | undefined;

interface Props {
    path?: string | null;
    name?: string | null;
    winery?: string | null;
    type?: WineType;
    /** Fixed frame, so grids never jitter as images resolve at different ratios. */
    width?: number;
    height?: number;
    radius?: number;
    style?: ViewStyle;
}

/**
 * Catalog `type` arrives as things like "argentinian mendoza malbec red".
 * Same normalisation the Discover endpoints use — read from the end, since the
 * colour word is almost always last.
 */
export function normalizeWineType(raw: WineType): string {
    const s = (raw ?? '').toLowerCase();
    if (!s) return 'Other';
    if (/spark|champagne|cremant|prosecco|cava/.test(s)) return 'Sparkling';
    if (/ros[eé]/.test(s)) return 'Rosé';
    if (/dessert|sauternes|ice ?wine|tokaji/.test(s)) return 'Dessert';
    if (/port|sherry|madeira|fortified|marsala/.test(s)) return 'Fortified';
    if (/white|blanc|bianco|blanco/.test(s)) return 'White';
    if (/red|rouge|rosso|tinto/.test(s)) return 'Red';
    return 'Other';
}

const TYPE_TINT: Record<string, [string, string]> = {
    // [panel, ink]
    Red: ['#3A1A22', '#D9A9B2'],
    White: ['#33351F', '#DDDCA8'],
    'Rosé': ['#3B2226', '#E0B3B6'],
    Sparkling: ['#2C3330', '#CFDBD2'],
    Dessert: ['#3A2E19', '#E0C48F'],
    Fortified: ['#33211A', '#D3A98C'],
    Other: ['#262D29', '#B8C2BB'],
};

/** Producer initials — "Château Margaux" -> "CM". Skips noise words. */
function initials(winery?: string | null, name?: string | null): string {
    const src = (winery || name || '').trim();
    if (!src) return '—';
    const skip = new Set(['the', 'de', 'du', 'des', 'di', 'la', 'le', 'el', 'y', 'and', '&']);
    const words = src
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .split(/\s+/)
        .filter((w) => w && !skip.has(w.toLowerCase()));
    if (!words.length) return src.slice(0, 2).toUpperCase();
    return words
        .slice(0, 2)
        .map((w) => w[0])
        .join('')
        .toUpperCase();
}

export function WineImage({
                              path,
                              name,
                              winery,
                              type,
                              width = 56,
                              height = 74,
                              radius = 4,
                              style,
                          }: Props) {
    const { c, t } = useTheme();
    const [failed, setFailed] = useState(false);

    const uri = useMemo(() => getImageUrl(path), [path]);
    const wineType = normalizeWineType(type);
    const [panel, ink] = TYPE_TINT[wineType] ?? TYPE_TINT.Other;

    const frame: ViewStyle = {
        width,
        height,
        borderRadius: radius,
        overflow: 'hidden',
        backgroundColor: c.surfaceRaised,
    };

    if (!uri || failed) {
        return (
            <View
                style={[
                    frame,
                    styles.tag,
                    { backgroundColor: panel, borderColor: 'rgba(255,255,255,0.08)' },
                    style,
                ]}
                accessible
                accessibilityLabel={`${winery || name || 'Wine'}, no label image`}
            >
                <Text style={[t.dataLarge, { color: ink, fontSize: Math.max(12, width * 0.3) }]}>
                    {initials(winery, name)}
                </Text>
                <Text style={[t.eyebrow, { color: ink, opacity: 0.65, fontSize: 8 }]} numberOfLines={1}>
                    {wineType}
                </Text>
            </View>
        );
    }

    return (
        <View style={[frame, style]}>
            <Image
                source={{ uri }}
                style={StyleSheet.absoluteFill}
                contentFit="cover"
                transition={180}
                cachePolicy="disk"
                recyclingKey={uri}
                onError={() => setFailed(true)}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    tag: {
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: StyleSheet.hairlineWidth,
        gap: 2,
    },
});

export default WineImage;