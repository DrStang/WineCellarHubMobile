/**
 * ui.tsx — themed primitives.
 *
 * Nine screens were hand-rolling the same header, card, chip, empty state, and
 * form field with slightly different padding each time. That drift is how a
 * design system dies. Everything here reads from the theme; screens compose
 * these instead of writing their own StyleSheet for the tenth time.
 *
 * A screen that uses these needs almost no local styles — usually just layout.
 */

import React, { useMemo } from 'react';
import {
    View,
    Text,
    TextInput,
    Pressable,
    ScrollView,
    ActivityIndicator,
    StyleSheet,
    ViewStyle,
    TextStyle,
    TextInputProps,
} from 'react-native';
import { SafeAreaView, Edge } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';

import { useTheme } from '../theme/ThemeProvider';

// ---------------------------------------------------------------------------
// Screen shell
// ---------------------------------------------------------------------------

export function Screen({
                           children,
                           edges = ['top'],
                           style,
                       }: {
    children: React.ReactNode;
    edges?: Edge[];
    style?: ViewStyle;
}) {
    const { c } = useTheme();
    return (
        <SafeAreaView style={[{ flex: 1, backgroundColor: c.bg }, style]} edges={edges}>
            {children}
        </SafeAreaView>
    );
}

/**
 * Screen title. Set in the display face — this is one of the few places the
 * Bodoni is large enough to actually read as itself.
 */
export function ScreenHeader({
                                 title,
                                 subtitle,
                                 right,
                             }: {
    title: string;
    subtitle?: string;
    right?: React.ReactNode;
}) {
    const { c, t, space } = useTheme();
    return (
        <View
            style={{
                flexDirection: 'row',
                alignItems: 'flex-end',
                justifyContent: 'space-between',
                paddingHorizontal: space.lg,
                paddingTop: space.md,
                paddingBottom: space.md,
                gap: space.md,
            }}
        >
            <View style={{ flex: 1, gap: 2 }}>
                <Text style={[t.display, { color: c.text }]} numberOfLines={1}>
                    {title}
                </Text>
                {subtitle ? <Text style={[t.eyebrow, { color: c.textFaint }]}>{subtitle}</Text> : null}
            </View>
            {right}
        </View>
    );
}

/** Small caps section marker. Replaces the ad-hoc uppercase Text in every screen. */
export function SectionLabel({ children, style }: { children: React.ReactNode; style?: TextStyle }) {
    const { c, t, space } = useTheme();
    return (
        <Text style={[t.eyebrow, { color: c.textFaint, marginBottom: space.sm }, style]}>
            {children}
        </Text>
    );
}

// ---------------------------------------------------------------------------
// Surfaces
// ---------------------------------------------------------------------------

export function Card({
                         children,
                         onPress,
                         edgeColor,
                         padded = true,
                         style,
                     }: {
    children: React.ReactNode;
    onPress?: () => void;
    /** Optional coloured spine — maturity, wine type, whatever the screen encodes. */
    edgeColor?: string;
    padded?: boolean;
    style?: ViewStyle;
}) {
    const { c, space, radius, elevation } = useTheme();

    const body = (
        <>
            {edgeColor ? (
                <View
                    style={{
                        position: 'absolute',
                        left: 0,
                        top: 0,
                        bottom: 0,
                        width: 3,
                        backgroundColor: edgeColor,
                    }}
                />
            ) : null}
            {children}
        </>
    );

    const base: ViewStyle = {
        backgroundColor: c.surface,
        borderRadius: radius.lg,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: c.border,
        padding: padded ? space.md : 0,
        overflow: 'hidden',
        ...elevation.card,
    };

    if (!onPress) return <View style={[base, style]}>{body}</View>;

    return (
        <Pressable style={({ pressed }) => [base, { opacity: pressed ? 0.82 : 1 }, style]} onPress={onPress}>
            {body}
        </Pressable>
    );
}

/** Outlined pill. Used for filters, tags, and status markers everywhere. */
export function Chip({
                         label,
                         active,
                         color,
                         onPress,
                         small,
                     }: {
    label: string;
    active?: boolean;
    color?: string;
    onPress?: () => void;
    small?: boolean;
}) {
    const { c, t, radius } = useTheme();
    const tint = color ?? (active ? c.accent : c.textDim);

    const inner = (
        <View
            style={{
                borderRadius: radius.pill,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: active ? tint : c.borderStrong,
                backgroundColor: active ? c.accentSurface : 'transparent',
                paddingHorizontal: small ? 8 : 14,
                paddingVertical: small ? 3 : 7,
            }}
        >
            <Text style={[small ? t.eyebrow : t.small, { color: tint }]}>{label}</Text>
        </View>
    );

    return onPress ? <Pressable onPress={onPress}>{inner}</Pressable> : inner;
}

// ---------------------------------------------------------------------------
// Buttons
// ---------------------------------------------------------------------------

export function PrimaryButton({
                                  label,
                                  onPress,
                                  loading,
                                  disabled,
                                  style,
                              }: {
    label: string;
    onPress: () => void;
    loading?: boolean;
    disabled?: boolean;
    style?: ViewStyle;
}) {
    const { c, t, space, radius } = useTheme();
    const off = disabled || loading;

    return (
        <Pressable
            onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                onPress();
            }}
            disabled={off}
            accessibilityRole="button"
            style={({ pressed }) => [
                {
                    backgroundColor: off ? c.surfaceRaised : c.accent,
                    borderRadius: radius.md,
                    padding: space.md,
                    alignItems: 'center',
                    justifyContent: 'center',
                    minHeight: 48,
                    opacity: pressed ? 0.85 : 1,
                },
                style,
            ]}
        >
            {loading ? (
                <ActivityIndicator color={c.accentText} />
            ) : (
                <Text style={[t.bodyStrong, { color: off ? c.textFaint : c.accentText }]}>{label}</Text>
            )}
        </Pressable>
    );
}

export function GhostButton({
                                label,
                                onPress,
                                destructive,
                                icon,
                                style,
                            }: {
    label: string;
    onPress: () => void;
    destructive?: boolean;
    icon?: keyof typeof Ionicons.glyphMap;
    style?: ViewStyle;
}) {
    const { c, t, space, radius } = useTheme();
    const tint = destructive ? c.danger : c.text;

    return (
        <Pressable
            onPress={onPress}
            style={({ pressed }) => [
                {
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: space.sm,
                    borderRadius: radius.md,
                    borderWidth: StyleSheet.hairlineWidth,
                    borderColor: destructive ? c.danger : c.borderStrong,
                    padding: space.md,
                    minHeight: 48,
                    opacity: pressed ? 0.7 : 1,
                },
                style,
            ]}
        >
            {icon ? <Ionicons name={icon} size={18} color={tint} /> : null}
            <Text style={[t.body, { color: tint }]}>{label}</Text>
        </Pressable>
    );
}

// ---------------------------------------------------------------------------
// Forms
// ---------------------------------------------------------------------------

interface FieldProps extends TextInputProps {
    label: string;
    hint?: string;
    /** Vintages, prices, rack codes — anything that reads as data. */
    mono?: boolean;
    containerStyle?: ViewStyle;
}

export function Field({ label, hint, mono, containerStyle, style, ...rest }: FieldProps) {
    const { c, t, space, radius } = useTheme();
    return (
        <View style={[{ gap: 6 }, containerStyle]}>
            <Text style={[t.eyebrow, { color: c.textFaint }]}>{label}</Text>
            <TextInput
                placeholderTextColor={c.textFaint}
                style={[
                    mono ? t.data : t.body,
                    {
                        color: c.text,
                        backgroundColor: c.bgSunken,
                        borderRadius: radius.md,
                        borderWidth: StyleSheet.hairlineWidth,
                        borderColor: c.border,
                        paddingHorizontal: space.md,
                        paddingVertical: space.md,
                        fontSize: 15,
                    },
                    style,
                ]}
                {...rest}
            />
            {hint ? <Text style={[t.caption, { color: c.textFaint }]}>{hint}</Text> : null}
        </View>
    );
}

/** Horizontal scrolling chip row — type pickers, filters, sort options. */
export function ChipRow<T extends string | number>({
                                                       options,
                                                       selected,
                                                       onSelect,
                                                       allowDeselect,
                                                   }: {
    options: Array<{ value: T; label: string }>;
    selected: T | null;
    onSelect: (v: T | null) => void;
    allowDeselect?: boolean;
}) {
    const { space } = useTheme();
    return (
        <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: space.sm, paddingRight: space.lg }}
        >
            {options.map((o) => (
                <Chip
                    key={String(o.value)}
                    label={o.label}
                    active={o.value === selected}
                    onPress={() => onSelect(allowDeselect && o.value === selected ? null : o.value)}
                />
            ))}
        </ScrollView>
    );
}

/** Vertical rhythm for a content block. Replaces per-screen `section` styles. */
export function Section({
                            label,
                            children,
                            style,
                        }: {
    label?: string;
    children: React.ReactNode;
    style?: ViewStyle;
}) {
    const { space } = useTheme();
    return (
        <View style={[{ paddingHorizontal: space.lg, paddingTop: space.xl }, style]}>
            {label ? <SectionLabel>{label}</SectionLabel> : null}
            {children}
        </View>
    );
}

/**
 * Pinned bottom action bar with icon buttons. Detail and edit screens both
 * want this; neither should be defining it locally.
 */
export function ActionBar({ children }: { children: React.ReactNode }) {
    const { c, space, elevation } = useTheme();
    return (
        <View
            style={{
                flexDirection: 'row',
                backgroundColor: c.surface,
                borderTopWidth: StyleSheet.hairlineWidth,
                borderTopColor: c.border,
                paddingVertical: space.sm,
                paddingHorizontal: space.sm,
                ...elevation.sheet,
            }}
        >
            {children}
        </View>
    );
}

export function ActionButton({
                                 icon,
                                 label,
                                 onPress,
                                 tint,
                                 loading,
                             }: {
    icon: keyof typeof Ionicons.glyphMap;
    label: string;
    onPress: () => void;
    tint?: string;
    loading?: boolean;
}) {
    const { c, t, space } = useTheme();
    const color = tint ?? c.textDim;

    return (
        <Pressable
            onPress={onPress}
            disabled={loading}
            accessibilityRole="button"
            accessibilityLabel={label}
            style={({ pressed }) => ({
                flex: 1,
                alignItems: 'center',
                gap: 4,
                paddingVertical: space.sm,
                opacity: pressed || loading ? 0.6 : 1,
            })}
        >
            <Ionicons name={icon} size={22} color={color} />
            <Text style={[t.eyebrow, { color }]}>{label}</Text>
        </Pressable>
    );
}

// ---------------------------------------------------------------------------
// States
// ---------------------------------------------------------------------------

/**
 * Empty states get a real message and a real action. The old versions used a
 * 64px emoji, which renders differently on every OS and communicates nothing.
 */
export function EmptyState({
                               icon = 'wine-outline',
                               title,
                               message,
                               actionLabel,
                               onAction,
                           }: {
    icon?: keyof typeof Ionicons.glyphMap;
    title: string;
    message?: string;
    actionLabel?: string;
    onAction?: () => void;
}) {
    const { c, t, space } = useTheme();
    return (
        <View style={{ alignItems: 'center', paddingVertical: space.xxxl, paddingHorizontal: space.xl, gap: space.sm }}>
            <Ionicons name={icon} size={36} color={c.textFaint} />
            <Text style={[t.title, { color: c.text, textAlign: 'center', marginTop: space.sm }]}>{title}</Text>
            {message ? (
                <Text style={[t.body, { color: c.textDim, textAlign: 'center' }]}>{message}</Text>
            ) : null}
            {actionLabel && onAction ? (
                <PrimaryButton
                    label={actionLabel}
                    onPress={onAction}
                    style={{ marginTop: space.md, paddingHorizontal: space.xl }}
                />
            ) : null}
        </View>
    );
}

export function LoadingState({ message }: { message?: string }) {
    const { c, t, space } = useTheme();
    return (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md }}>
            <ActivityIndicator size="large" color={c.accent} />
            {message ? <Text style={[t.small, { color: c.textDim }]}>{message}</Text> : null}
        </View>
    );
}

export function ErrorState({
                               message,
                               onRetry,
                           }: {
    message: string;
    onRetry?: () => void;
}) {
    const { c, t, space } = useTheme();
    return (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xl, gap: space.md }}>
            <Ionicons name="alert-circle-outline" size={36} color={c.textFaint} />
            <Text style={[t.body, { color: c.text, textAlign: 'center' }]}>{message}</Text>
            {onRetry ? <GhostButton label="Try again" onPress={onRetry} /> : null}
        </View>
    );
}

// ---------------------------------------------------------------------------
// Data display
// ---------------------------------------------------------------------------

/** Numbers set in mono. Profile stats, bottle detail stats, cellar counts. */
export function StatBlock({
                              value,
                              label,
                              tint,
                              onPress,
                          }: {
    value: string | number;
    label: string;
    tint?: string;
    onPress?: () => void;
}) {
    const { c, t, space } = useTheme();
    const inner = (
        <View style={{ flex: 1, alignItems: 'center', gap: 2, paddingVertical: space.sm }}>
            <Text style={[t.dataLarge, { color: tint ?? c.text, fontSize: 22 }]} numberOfLines={1}>
                {value}
            </Text>
            <Text style={[t.eyebrow, { color: c.textFaint }]}>{label}</Text>
        </View>
    );
    return onPress ? <Pressable style={{ flex: 1 }} onPress={onPress}>{inner}</Pressable> : inner;
}

export function StatRow({ children }: { children: React.ReactNode }) {
    const { c, space, radius } = useTheme();
    return (
        <View
            style={{
                flexDirection: 'row',
                backgroundColor: c.surface,
                borderRadius: radius.lg,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: c.border,
                padding: space.sm,
                gap: space.sm,
            }}
        >
            {children}
        </View>
    );
}

/** Settings / menu row. Replaces the four near-identical versions in Profile. */
export function MenuRow({
                            icon,
                            label,
                            value,
                            destructive,
                            onPress,
                        }: {
    icon: keyof typeof Ionicons.glyphMap;
    label: string;
    value?: string;
    destructive?: boolean;
    onPress?: () => void;
}) {
    const { c, t, space, radius } = useTheme();
    const tint = destructive ? c.danger : c.text;

    return (
        <Pressable
            onPress={onPress}
            style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: space.md,
                backgroundColor: c.surface,
                borderRadius: radius.md,
                padding: space.md,
                minHeight: 52,
                opacity: pressed ? 0.75 : 1,
            })}
        >
            <Ionicons name={icon} size={20} color={destructive ? c.danger : c.textDim} />
            <Text style={[t.body, { flex: 1, color: tint }]}>{label}</Text>
            {value ? <Text style={[t.data, { color: c.textFaint }]}>{value}</Text> : null}
            {onPress && !destructive ? (
                <Ionicons name="chevron-forward" size={18} color={c.textFaint} />
            ) : null}
        </Pressable>
    );
}

/**
 * Wine type accents, in one place. Previously duplicated with different hex
 * values in DiscoverScreen, BrowseCategoryScreen, and ExpertListDetailScreen.
 */
export function useTypeAccent(rawType?: string | null): string {
    const { palette } = useTheme();
    return useMemo(() => {
        const s = (rawType ?? '').toLowerCase();
        if (/spark|champagne|cremant|prosecco|cava/.test(s)) return palette.rimPeak;
        if (/ros[eé]/.test(s)) return '#C98A93';
        if (/dessert|sauternes|tokaji/.test(s)) return palette.rimYouthful;
        if (/port|sherry|madeira|fortified/.test(s)) return palette.rimPast;
        if (/white|blanc|bianco|blanco/.test(s)) return '#B9BE7A';
        if (/red|rouge|rosso|tinto/.test(s)) return palette.rimApproaching;
        return palette.chalkDim;
    }, [rawType, palette]);
}