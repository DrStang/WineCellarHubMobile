/**
 * NotificationSettingsScreen.tsx
 *
 * The honest place to ask for push permission: the user came here on purpose.
 *
 * Also the only place the delivery rules are visible. Defaults are deliberately
 * quiet — 2 pushes a week, nothing between 21:00 and 09:00 — because alert
 * fatigue is what kills this feature. A 300-bottle cellar could generate a
 * notification a day, and that gets the app muted inside a fortnight.
 *
 * Add to your stack in src/navigation:
 *   <Stack.Screen name="NotificationSettings" component={NotificationSettingsScreen}
 *                 options={{ title: 'Notifications' }} />
 */

import React, { useCallback, useState } from 'react';
import {
    View,
    Text,
    ScrollView,
    Switch,
    Pressable,
    StyleSheet,
    ActivityIndicator,
    Linking,
    Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect } from '@react-navigation/native';

import { useTheme } from '../theme/ThemeProvider';
import {
    getPrefs,
    savePrefs,
    getPushStatus,
    promptForPushPermission,
    NotificationPrefs,
} from '../services/notifications';

const LEAD_OPTIONS = [
    { days: 30, label: '1 month' },
    { days: 60, label: '2 months' },
    { days: 180, label: '6 months' },
    { days: 365, label: '1 year' },
];

const FREQUENCY_OPTIONS = [
    { value: 1, label: 'Weekly' },
    { value: 2, label: 'Twice a week' },
    { value: 5, label: 'Most days' },
];

export function NotificationSettingsScreen() {
    const { c, t, space, radius, palette } = useTheme();
    const queryClient = useQueryClient();

    const [permission, setPermission] = useState<string | null>(null);
    const [requesting, setRequesting] = useState(false);

    // Re-check on focus: the user may have just come back from iOS Settings.
    useFocusEffect(
        useCallback(() => {
            getPushStatus().then(setPermission).catch(() => setPermission(null));
        }, [])
    );

    const { data: prefs, isLoading } = useQuery({
        queryKey: ['notification-prefs'],
        queryFn: getPrefs,
        staleTime: 1000 * 60 * 5,
    });

    const update = useMutation({
        mutationFn: (patch: Partial<NotificationPrefs>) => savePrefs(patch),
        onMutate: async (patch) => {
            // Optimistic — a settings toggle that lags feels broken.
            await queryClient.cancelQueries({ queryKey: ['notification-prefs'] });
            const previous = queryClient.getQueryData<NotificationPrefs>(['notification-prefs']);
            queryClient.setQueryData(['notification-prefs'], (old: any) => ({ ...old, ...patch }));
            return { previous };
        },
        onError: (_e, _patch, ctx) => {
            queryClient.setQueryData(['notification-prefs'], ctx?.previous);
            Alert.alert("Couldn't save", 'Check your connection and try again.');
        },
        onSettled: () => queryClient.invalidateQueries({ queryKey: ['notification-prefs'] }),
    });

    const enablePush = useCallback(async () => {
        setRequesting(true);
        try {
            const token = await promptForPushPermission();
            const status = await getPushStatus();
            setPermission(status);

            if (!token && status !== 'granted') {
                // iOS shows its dialog once per install. After a decline the only route
                // back is Settings, so say that plainly instead of leaving a dead toggle.
                Alert.alert(
                    'Notifications are off',
                    'Turn them on for WineCellarHub in your device settings to get drink-window alerts.',
                    [
                        { text: 'Not now', style: 'cancel' },
                        { text: 'Open Settings', onPress: () => Linking.openSettings() },
                    ]
                );
            }
        } finally {
            setRequesting(false);
        }
    }, []);

    const granted = permission === 'granted';

    if (isLoading || !prefs) {
        return (
            <SafeAreaView style={[styles.fill, styles.center, { backgroundColor: c.bg }]}>
                <ActivityIndicator color={c.accent} />
            </SafeAreaView>
        );
    }

    return (
        <SafeAreaView style={[styles.fill, { backgroundColor: c.bg }]} edges={['bottom']}>
            <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.xl }}>
                {/* ---- Permission gate ---- */}
                {!granted && (
                    <View
                        style={{
                            backgroundColor: c.surface,
                            borderRadius: radius.lg,
                            borderWidth: StyleSheet.hairlineWidth,
                            borderColor: c.border,
                            padding: space.lg,
                            gap: space.md,
                        }}
                    >
                        <Text style={[t.eyebrow, { color: palette.rimPeak }]}>Not enabled</Text>
                        <Text style={[t.title, { color: c.text }]}>
                            Know when a bottle is ready
                        </Text>
                        <Text style={[t.body, { color: c.textDim }]}>
                            We'll tell you when something in your cellar comes into its drink window,
                            and where to find it on the rack.
                        </Text>
                        <Pressable
                            onPress={enablePush}
                            disabled={requesting}
                            style={({ pressed }) => [
                                styles.cta,
                                {
                                    backgroundColor: c.accent,
                                    borderRadius: radius.md,
                                    padding: space.md,
                                    opacity: pressed ? 0.85 : 1,
                                },
                            ]}
                        >
                            {requesting ? (
                                <ActivityIndicator color={c.accentText} />
                            ) : (
                                <Text style={[t.bodyStrong, { color: c.accentText }]}>Turn on alerts</Text>
                            )}
                        </Pressable>
                    </View>
                )}

                {/* ---- What to send ---- */}
                <Section title="What to send">
                    <Row
                        label="Drink window alerts"
                        hint="When a bottle enters or approaches its window"
                        right={
                            <Switch
                                value={prefs.drink_window}
                                onValueChange={(v) => update.mutate({ drink_window: v })}
                                trackColor={{ true: c.accent, false: c.borderStrong }}
                            />
                        }
                    />
                    <Row
                        label="Past-peak warnings"
                        hint="When something has gone beyond its window"
                        right={
                            <Switch
                                value={prefs.past_peak}
                                onValueChange={(v) => update.mutate({ past_peak: v })}
                                trackColor={{ true: c.accent, false: c.borderStrong }}
                            />
                        }
                    />
                </Section>

                {/* ---- How far ahead ---- */}
                <Section
                    title="How far ahead"
                    hint="How much warning you want before a bottle hits its window."
                >
                    <ChoiceRow
                        options={LEAD_OPTIONS.map((o) => ({ value: o.days, label: o.label }))}
                        selected={prefs.lead_days}
                        onSelect={(v) => update.mutate({ lead_days: v })}
                    />
                </Section>

                {/* ---- How often ---- */}
                <Section
                    title="How often"
                    hint="Alerts are grouped into a digest. This caps how many you get."
                >
                    <ChoiceRow
                        options={FREQUENCY_OPTIONS}
                        selected={prefs.max_per_week}
                        onSelect={(v) => update.mutate({ max_per_week: v })}
                    />
                </Section>

                {/* ---- Quiet hours ---- */}
                <Section title="Quiet hours" hint="Nothing arrives during these hours, your local time.">
                    <View style={{ flexDirection: 'row', gap: space.md }}>
                        <HourPicker
                            label="From"
                            value={prefs.quiet_hour_start}
                            onChange={(v) => update.mutate({ quiet_hour_start: v })}
                        />
                        <HourPicker
                            label="Until"
                            value={prefs.quiet_hour_end}
                            onChange={(v) => update.mutate({ quiet_hour_end: v })}
                        />
                    </View>
                </Section>

                <Text style={[t.caption, { color: c.textFaint }]}>
                    Drink windows come from your own dates where you've set them, and from our
                    cellaring estimates otherwise. Bottles with no window never generate alerts.
                </Text>
            </ScrollView>
        </SafeAreaView>
    );
}

// ---------------------------------------------------------------------------

function Section({
                     title,
                     hint,
                     children,
                 }: {
    title: string;
    hint?: string;
    children: React.ReactNode;
}) {
    const { c, t, space } = useTheme();
    return (
        <View style={{ gap: space.sm }}>
            <Text style={[t.eyebrow, { color: c.textFaint }]}>{title}</Text>
            {hint ? <Text style={[t.small, { color: c.textDim }]}>{hint}</Text> : null}
            <View style={{ gap: space.sm, marginTop: 2 }}>{children}</View>
        </View>
    );
}

function Row({
                 label,
                 hint,
                 right,
             }: {
    label: string;
    hint?: string;
    right: React.ReactNode;
}) {
    const { c, t, space, radius } = useTheme();
    return (
        <View
            style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: space.md,
                backgroundColor: c.surface,
                borderRadius: radius.md,
                padding: space.md,
            }}
        >
            <View style={{ flex: 1, gap: 2 }}>
                <Text style={[t.body, { color: c.text }]}>{label}</Text>
                {hint ? <Text style={[t.caption, { color: c.textFaint }]}>{hint}</Text> : null}
            </View>
            {right}
        </View>
    );
}

function ChoiceRow({
                       options,
                       selected,
                       onSelect,
                   }: {
    options: Array<{ value: number; label: string }>;
    selected: number;
    onSelect: (v: number) => void;
}) {
    const { c, t, radius } = useTheme();
    return (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {options.map((o) => {
                const active = o.value === selected;
                return (
                    <Pressable
                        key={o.value}
                        onPress={() => onSelect(o.value)}
                        style={{
                            borderRadius: radius.pill,
                            borderWidth: StyleSheet.hairlineWidth,
                            borderColor: active ? c.accent : c.borderStrong,
                            backgroundColor: active ? c.accentSurface : 'transparent',
                            paddingHorizontal: 14,
                            paddingVertical: 8,
                        }}
                    >
                        <Text style={[t.small, { color: active ? c.accent : c.textDim }]}>{o.label}</Text>
                    </Pressable>
                );
            })}
        </View>
    );
}

/** Tap to step through the hours. A full picker is overkill for two values. */
function HourPicker({
                        label,
                        value,
                        onChange,
                    }: {
    label: string;
    value: number;
    onChange: (v: number) => void;
}) {
    const { c, t, radius, space } = useTheme();
    const display = `${String(value).padStart(2, '0')}:00`;

    return (
        <Pressable
            onPress={() => onChange((value + 1) % 24)}
            onLongPress={() => onChange((value + 23) % 24)}
            style={{
                flex: 1,
                backgroundColor: c.surface,
                borderRadius: radius.md,
                padding: space.md,
                gap: 2,
            }}
        >
            <Text style={[t.caption, { color: c.textFaint }]}>{label}</Text>
            <Text style={[t.dataLarge, { color: c.text }]}>{display}</Text>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    fill: { flex: 1 },
    center: { alignItems: 'center', justifyContent: 'center' },
    cta: { alignItems: 'center' },
});

export default NotificationSettingsScreen;