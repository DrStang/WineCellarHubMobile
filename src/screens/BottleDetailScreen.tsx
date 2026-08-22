// src/screens/BottleDetailScreen.tsx
// Converted to the Cellar design system.
//
// The structural change: the old screen led with a large contain-fit photo and a
// 🍷 fallback. For a cellar app that's backwards — the photo is frequently
// missing, and the fact the user actually opened this screen for is "should I
// drink this?". So the hero is now name, vintage, and the maturity bar, with the
// label image supporting rather than dominating.
//
// The other change worth knowing: the Location stat is now a button that opens
// the picker. That's the entry point that makes structured locations useful —
// without it people never fill them in.
//
// NOTE: add these to your Bottle type in src/types/index.ts if they're not there:
//   drink_from?: string | null;  drink_to?: string | null;
//   loc_zone?: string | null;  loc_rack?: string | null;
//   loc_shelf?: string | null; loc_bin?: string | null;
// and make sure api/v2/bottle.php selects them (COALESCE with bottle_ai_insights).

import React, { useCallback, useMemo, useState } from 'react';
import {
    View,
    Text,
    ScrollView,
    StyleSheet,
    Pressable,
    Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RouteProp } from '@react-navigation/native';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';

import { api } from '../services/api';
import { useTheme } from '../theme/ThemeProvider';
import { getMaturity } from '../theme/tokens';
import { WineImage } from '../components/WineImage';
import { MaturityBar } from '../components/MaturityBar';
import { LocationPicker } from '../components/LocationPicker';
import {
    Screen,
    Section,
    Card,
    Chip,
    SectionLabel,
    StatRow,
    StatBlock,
    ActionBar,
    ActionButton,
    LoadingState,
    ErrorState,
    useTypeAccent,
} from '../components/ui';
import type { RootStackParamList } from '../types';

type NavigationProp = NativeStackNavigationProp<RootStackParamList>;
type RouteProps = RouteProp<RootStackParamList, 'BottleDetail'>;

export function BottleDetailScreen() {
    const navigation = useNavigation<NavigationProp>();
    const route = useRoute<RouteProps>();
    const queryClient = useQueryClient();
    const { bottleId } = route.params;

    const theme = useTheme();
    const { c, t, space } = theme;
    const styles = useMemo(() => makeStyles(theme), [theme]);

    const [pickerOpen, setPickerOpen] = useState(false);

    const { data: bottle, isLoading, error } = useQuery({
        queryKey: ['bottle', bottleId],
        queryFn: () => api.getBottle(bottleId),
    });

    const togglePastMutation = useMutation({
        mutationFn: () => api.toggleBottlePast(bottleId),
        onSuccess: () => {
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
            queryClient.invalidateQueries({ queryKey: ['bottle', bottleId] });
            queryClient.invalidateQueries({ queryKey: ['inventory'] });
            queryClient.invalidateQueries({ queryKey: ['cellar-map'] });
        },
    });

    const deleteMutation = useMutation({
        mutationFn: () => api.deleteBottle(bottleId),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['inventory'] });
            queryClient.invalidateQueries({ queryKey: ['cellar-map'] });
            navigation.goBack();
        },
    });

    const handleTogglePast = useCallback(() => {
        const consumed = !!bottle?.past;
        Alert.alert(
            consumed ? 'Restore bottle' : 'Mark as consumed',
            consumed
                ? 'Put this back in your active cellar?'
                : 'Move this to your past bottles? Your notes and rating are kept.',
            [
                { text: 'Cancel', style: 'cancel' },
                { text: consumed ? 'Restore' : 'Consumed', onPress: () => togglePastMutation.mutate() },
            ]
        );
    }, [bottle?.past, togglePastMutation]);

    const handleDelete = useCallback(() => {
        Alert.alert(
            'Delete bottle',
            'This removes the bottle and its notes permanently. Marking it consumed keeps the record instead.',
            [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Delete', style: 'destructive', onPress: () => deleteMutation.mutate() },
            ]
        );
    }, [deleteMutation]);

    const handleEdit = useCallback(() => {
        navigation.navigate('EditBottle', { bottleId });
    }, [navigation, bottleId]);

    // ---- states ----------------------------------------------------------
    if (isLoading) {
        return (
            <Screen>
                <LoadingState />
            </Screen>
        );
    }

    if (error || !bottle) {
        return (
            <Screen>
                <ErrorState
                    message="We couldn't load this bottle."
                    onRetry={() => navigation.goBack()}
                />
            </Screen>
        );
    }

    // A date the user typed beats one the model guessed — same precedence the
    // push cron uses, so the app and the notifications never disagree.
    const drinkFrom = bottle.drink_from ?? bottle.ai_insights?.drink_from ?? null;
    const drinkTo = bottle.drink_to ?? bottle.ai_insights?.drink_to ?? null;
    const state = getMaturity(drinkFrom, drinkTo);

    const locParts = [bottle.loc_rack, bottle.loc_shelf, bottle.loc_bin].filter(Boolean);
    const locationCode =
        locParts.length > 0 ? locParts.join(' · ') : bottle.loc_zone || bottle.location || null;

    const place = bottle.region && bottle.region.length < 60 ? bottle.region : bottle.country;

    return (
        <Screen>
            <ScrollView
                style={styles.scroll}
                contentContainerStyle={{ paddingBottom: space.xxxl }}
                showsVerticalScrollIndicator={false}
            >
                {/* ---- Nav ---- */}
                <View style={styles.navBar}>
                    <Pressable onPress={() => navigation.goBack()} hitSlop={12}>
                        <Ionicons name="arrow-back" size={24} color={c.text} />
                    </Pressable>
                    {bottle.past ? <Chip small label="Consumed" color={c.textDim} /> : null}
                </View>

                {/* ---- Hero ---- */}
                <View style={styles.hero}>
                    <View style={styles.heroRow}>
                        <WineImage
                            path={bottle.thumb}
                            name={bottle.name}
                            winery={bottle.winery}
                            type={bottle.type}
                            width={92}
                            height={124}
                            radius={6}
                        />

                        <View style={styles.heroText}>
                            {bottle.winery ? (
                                <Text style={[t.eyebrow, { color: c.textFaint }]} numberOfLines={1}>
                                    {bottle.winery}
                                </Text>
                            ) : null}

                            <Text style={styles.title}>{bottle.name || 'Untitled'}</Text>

                            <View style={styles.vintageRow}>
                                <Text style={styles.vintage}>{bottle.vintage || 'NV'}</Text>
                                {bottle.type ? <TypeChip type={bottle.type} /> : null}
                            </View>

                            {place ? (
                                <Text style={[t.small, { color: c.textDim }]} numberOfLines={1}>
                                    {place}
                                </Text>
                            ) : null}
                        </View>
                    </View>

                    {/* The reason the screen exists, given top billing. */}
                    <MaturityBar
                        drinkFrom={drinkFrom}
                        drinkTo={drinkTo}
                        variant="full"
                        style={{ marginTop: space.lg }}
                    />
                </View>

                {/* ---- Stats ---- */}
                <Section>
                    <StatRow>
                        {bottle.my_rating != null ? (
                            <StatBlock value={bottle.my_rating.toFixed(1)} label="My rating" />
                        ) : null}
                        {bottle.price_paid != null ? (
                            <StatBlock value={`$${bottle.price_paid.toFixed(0)}`} label="Paid" />
                        ) : null}
                        {bottle.quantity && bottle.quantity > 1 ? (
                            <StatBlock value={`×${bottle.quantity}`} label="On hand" />
                        ) : null}
                        {/* Tappable — this is the entry point for structured locations.
                            Untagged bottles show "Set" in the accent colour so the
                            empty state is an invitation rather than a blank. */}
                        <StatBlock
                            value={locationCode ?? 'Set'}
                            label="Location"
                            tint={locationCode ? undefined : c.accent}
                            onPress={() => setPickerOpen(true)}
                        />
                    </StatRow>
                </Section>

                {/* ---- Details ---- */}
                {bottle.grapes ? (
                    <Section label="Grapes">
                        <Text style={[t.body, { color: c.text }]}>{bottle.grapes}</Text>
                    </Section>
                ) : null}

                {bottle.my_review ? (
                    <Section label="My notes">
                        <Card>
                            <Text style={[t.body, { color: c.text }]}>{bottle.my_review}</Text>
                        </Card>
                    </Section>
                ) : null}

                {/* ---- AI insights ---- */}
                {bottle.ai_insights ? (
                    <Section>
                        <View style={styles.aiHeader}>
                            <Ionicons name="sparkles-outline" size={14} color={c.accent} />
                            <SectionLabel style={{ marginBottom: 0, color: c.accent }}>
                                Cellar notes
                            </SectionLabel>
                        </View>

                        <Card style={{ gap: space.lg }}>
                            {bottle.ai_insights.notes_md ? (
                                <View style={{ gap: 6 }}>
                                    <Text style={[t.eyebrow, { color: c.textFaint }]}>Tasting</Text>
                                    <Text style={[t.body, { color: c.text }]}>{bottle.ai_insights.notes_md}</Text>
                                </View>
                            ) : null}

                            {bottle.ai_insights.pairings?.length ? (
                                <View style={{ gap: space.sm }}>
                                    <Text style={[t.eyebrow, { color: c.textFaint }]}>Pairs with</Text>
                                    <View style={styles.chipWrap}>
                                        {bottle.ai_insights.pairings.map((p, i) => (
                                            <Chip key={i} small label={p} />
                                        ))}
                                    </View>
                                </View>
                            ) : null}

                            {drinkFrom || drinkTo ? (
                                <View style={{ gap: 6 }}>
                                    <Text style={[t.eyebrow, { color: c.textFaint }]}>Drink window</Text>
                                    <Text style={[t.dataLarge, { color: c.text }]}>
                                        {formatYear(drinkFrom) ?? 'Now'} — {formatYear(drinkTo) ?? 'onward'}
                                    </Text>
                                    <Text style={[t.small, { color: theme.maturity[state].color }]}>
                                        {theme.maturity[state].label}
                                    </Text>
                                </View>
                            ) : null}
                        </Card>
                    </Section>
                ) : null}
            </ScrollView>

            {/* ---- Action bar ---- */}
            <ActionBar>
                <ActionButton icon="pencil-outline" label="Edit" onPress={handleEdit} />
                <ActionButton
                    icon={bottle.past ? 'refresh-outline' : 'checkmark-circle-outline'}
                    label={bottle.past ? 'Restore' : 'Consumed'}
                    onPress={handleTogglePast}
                    tint={c.accent}
                    loading={togglePastMutation.isPending}
                />
                <ActionButton
                    icon="trash-outline"
                    label="Delete"
                    onPress={handleDelete}
                    tint={c.danger}
                />
            </ActionBar>

            <LocationPicker
                visible={pickerOpen}
                onClose={() => setPickerOpen(false)}
                bottleId={bottleId}
                bottleLabel={[bottle.vintage, bottle.name].filter(Boolean).join(' ')}
                initial={{
                    zone: bottle.loc_zone,
                    rack: bottle.loc_rack,
                    shelf: bottle.loc_shelf,
                    bin: bottle.loc_bin,
                }}
            />
        </Screen>
    );
}

// ---------------------------------------------------------------------------

function TypeChip({ type }: { type: string }) {
    const accent = useTypeAccent(type);
    return <Chip small label={type} color={accent} active />;
}

function formatYear(d?: string | null): string | null {
    if (!d) return null;
    const y = new Date(d).getFullYear();
    return Number.isFinite(y) ? String(y) : String(d);
}

// ---------------------------------------------------------------------------

function makeStyles({ c, t, space }: ReturnType<typeof useTheme>) {
    return StyleSheet.create({
        scroll: { flex: 1 },
        navBar: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingHorizontal: space.lg,
            paddingVertical: space.md,
        },
        hero: {
            paddingHorizontal: space.lg,
            paddingBottom: space.lg,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: c.border,
        },
        heroRow: { flexDirection: 'row', gap: space.lg },
        heroText: { flex: 1, minWidth: 0, gap: 4, paddingTop: 2 },
        title: {
            ...t.display,
            fontSize: 26,
            lineHeight: 30,
            color: c.text,
        },
        vintageRow: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.sm,
            marginTop: 2,
        },
        vintage: {
            ...t.dataLarge,
            color: c.textDim,
        },
        aiHeader: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            marginBottom: space.sm,
        },
        chipWrap: {
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: 6,
        },
    });
}

export default BottleDetailScreen;