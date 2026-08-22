/**
 * BottleTag.tsx — the repeating unit of the cellar.
 *
 * Modelled on a cellar bin tag: a card with a coloured edge (maturity), the wine
 * set in the display face, and everything that is *data* — vintage, rack code,
 * quantity — set in mono. The rack code is right-aligned like a shelf label so
 * the eye can run down the column when you're standing in front of the rack.
 */

import React from 'react';
import { View, Text, Pressable, StyleSheet, ViewStyle } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useTheme } from '../theme/ThemeProvider';
import { getMaturity } from '../theme/tokens';
import { WineImage } from './WineImage';
import { MaturityBar } from './MaturityBar';

export interface BottleTagData {
    /**
     * The inventory endpoint returns `bottle_id`; catalog rows return `id`.
     * Accept either so screens can pass a row straight through without mapping.
     */
    id?: number;
    bottle_id?: number;
    name?: string | null;
    winery?: string | null;
    vintage?: number | string | null;
    type?: string | null;
    region?: string | null;
    country?: string | null;
    quantity?: number | null;
    /** Same story for images: `thumb` from inventory, the others elsewhere. */
    thumb?: string | null;
    photo_path?: string | null;
    image_url?: string | null;
    drink_from?: string | null;
    drink_to?: string | null;
    loc_zone?: string | null;
    loc_rack?: string | null;
    loc_shelf?: string | null;
    loc_bin?: string | null;
}

/** Whichever id field this row actually carries. */
export function bottleTagId(b: BottleTagData): number {
    return b.bottle_id ?? b.id ?? 0;
}

/** First usable image path, most bottle-specific first. */
export function bottleTagImage(b: BottleTagData): string | null | undefined {
    return b.thumb || b.photo_path || b.image_url;
}

interface Props {
    bottle: BottleTagData;
    onPress?: (bottle: BottleTagData) => void;
    onLongPress?: (bottle: BottleTagData) => void;
    /** Hide the rack code when the whole list is already one rack. */
    showLocation?: boolean;
    style?: ViewStyle;
}

/** "A · 3 · 12" from whichever parts exist. Compact enough for the corner. */
export function locationCode(b: BottleTagData): string | null {
    const parts = [b.loc_rack, b.loc_shelf, b.loc_bin].filter(Boolean);
    if (parts.length) return parts.join(' · ');
    return b.loc_zone || null;
}

export function BottleTag({ bottle, onPress, onLongPress, showLocation = true, style }: Props) {
    const { c, t, space, radius, maturity, elevation } = useTheme();

    const state = getMaturity(bottle.drink_from, bottle.drink_to);
    const edge = maturity[state].color;
    const code = showLocation ? locationCode(bottle) : null;

    // Region data is unreliable in the catalog; country is the safe fallback.
    const place =
        bottle.region && bottle.region.length < 60 ? bottle.region : bottle.country || null;
    const qty = Number(bottle.quantity ?? 1);

    return (
        <Pressable
            onPress={() => onPress?.(bottle)}
            onLongPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                onLongPress?.(bottle);
            }}
            accessibilityRole="button"
            accessibilityLabel={[bottle.vintage, bottle.winery, bottle.name].filter(Boolean).join(' ')}
            accessibilityHint={maturity[state].label}
            style={({ pressed }) => [
                styles.card,
                elevation.card,
                {
                    backgroundColor: c.surface,
                    borderRadius: radius.lg,
                    borderColor: c.border,
                    padding: space.md,
                    gap: space.md,
                    opacity: pressed ? 0.82 : 1,
                },
                style,
            ]}
        >
            {/* Maturity edge — the tag's colour-coded spine. */}
            <View style={[styles.edge, { backgroundColor: edge, borderTopLeftRadius: radius.lg, borderBottomLeftRadius: radius.lg }]} />

            <WineImage
                path={bottleTagImage(bottle)}
                name={bottle.name}
                winery={bottle.winery}
                type={bottle.type}
                width={48}
                height={64}
            />

            <View style={styles.body}>
                <View style={styles.topRow}>
                    <Text style={[t.eyebrow, { color: c.textFaint, flex: 1 }]} numberOfLines={1}>
                        {bottle.winery || '—'}
                    </Text>
                    {code && (
                        <Text style={[t.eyebrow, { color: c.textDim }]} numberOfLines={1}>
                            {code}
                        </Text>
                    )}
                </View>

                <Text style={[t.wineName, { color: c.text }]} numberOfLines={2}>
                    {bottle.name || 'Unnamed wine'}
                </Text>

                <View style={styles.metaRow}>
                    <Text style={[t.data, { color: c.textDim }]}>{bottle.vintage || 'NV'}</Text>
                    {place && (
                        <>
                            <Text style={[t.small, { color: c.textFaint }]}>·</Text>
                            <Text style={[t.small, { color: c.textDim, flexShrink: 1 }]} numberOfLines={1}>
                                {place}
                            </Text>
                        </>
                    )}
                    {qty > 1 && (
                        <>
                            <Text style={[t.small, { color: c.textFaint }]}>·</Text>
                            <Text style={[t.data, { color: c.textDim }]}>×{qty}</Text>
                        </>
                    )}
                </View>

                <MaturityBar
                    drinkFrom={bottle.drink_from}
                    drinkTo={bottle.drink_to}
                    style={{ marginTop: space.sm }}
                />
            </View>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    card: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        borderWidth: StyleSheet.hairlineWidth,
        overflow: 'hidden',
    },
    edge: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 3 },
    body: { flex: 1, minWidth: 0 },
    topRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 2 },
    metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
});

export default BottleTag;