/**
 * MaturityBar.tsx — the signature element.
 *
 * A single strip whose colour runs the rim progression of a real wine as it ages:
 * purple in youth, garnet as it comes into its window, gold at peak, tawny in
 * decline. A marker sits where this bottle is today. One glance answers "should I
 * open this?" without reading a date.
 *
 * The same colours drive the card edge, the detail header, and the wording of the
 * push notification, so the vocabulary is consistent everywhere.
 *
 * Install: npx expo install expo-linear-gradient
 */

import React from 'react';
import { View, Text, StyleSheet, ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../theme/ThemeProvider';
import { getMaturity, maturityProgress, palette } from '../theme/tokens';

interface Props {
    drinkFrom?: string | null;
    drinkTo?: string | null;
    /** 'bar' for list rows, 'full' for the detail screen (adds years + label). */
    variant?: 'bar' | 'full';
    style?: ViewStyle;
}

const RAMP = [
    palette.rimYouthful,
    palette.rimApproaching,
    palette.rimPeak,
    palette.rimPast,
] as const;

export function MaturityBar({ drinkFrom, drinkTo, variant = 'bar', style }: Props) {
    const { c, t, space, maturity, radius } = useTheme();

    const state = getMaturity(drinkFrom, drinkTo);
    const meta = maturity[state];

    // No dates means no claim. An empty rail is honest; a guessed position is not.
    if (state === 'unknown') {
        if (variant === 'bar') return null;
        return (
            <View style={style}>
                <View style={[styles.rail, { backgroundColor: c.border, borderRadius: radius.pill }]} />
                <Text style={[t.caption, { color: c.textFaint, marginTop: space.xs }]}>
                    No drink window on file
                </Text>
            </View>
        );
    }

    // Position the marker across the whole ramp, not just inside the window, so
    // "two years early" and "just opened its window" look different.
    const pct =
        state === 'youthful'
            ? 0.08
            : state === 'approaching'
                ? 0.3
                : state === 'past'
                    ? 0.94
                    : 0.45 + maturityProgress(drinkFrom, drinkTo) * 0.4;

    return (
        <View style={style}>
            <View style={styles.railWrap}>
                <LinearGradient
                    colors={RAMP as unknown as string[]}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 0 }}
                    style={[
                        styles.rail,
                        { borderRadius: radius.pill, opacity: c.mode === 'dark' ? 0.85 : 0.9 },
                    ]}
                />
                <View
                    style={[
                        styles.marker,
                        {
                            left: `${pct * 100}%`,
                            backgroundColor: c.text,
                            borderColor: c.bg,
                            transform: [{ translateX: -5 }],
                        },
                    ]}
                />
            </View>

            {variant === 'full' && (
                <View style={[styles.legend, { marginTop: space.sm }]}>
                    <Text style={[t.eyebrow, { color: meta.color }]}>{meta.label}</Text>
                    <Text style={[t.data, { color: c.textFaint }]}>
                        {formatYear(drinkFrom)}–{formatYear(drinkTo)}
                    </Text>
                </View>
            )}
        </View>
    );
}

function formatYear(d?: string | null): string {
    if (!d) return '—';
    const y = new Date(d).getFullYear();
    return Number.isFinite(y) ? String(y) : '—';
}

const styles = StyleSheet.create({
    railWrap: { justifyContent: 'center' },
    rail: { height: 3, width: '100%' },
    marker: {
        position: 'absolute',
        width: 10,
        height: 10,
        borderRadius: 5,
        borderWidth: 2,
    },
    legend: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
});

export default MaturityBar;