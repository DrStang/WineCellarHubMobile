// src/screens/ExpertListDetailScreen.tsx
// Wines in a specific expert list (Decanter, Wine Spectator, etc.)

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { View, Text, StyleSheet, FlatList, Pressable, Alert, RefreshControl } from 'react-native';
import { useRoute, RouteProp } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '@/theme/ThemeProvider';
import { palette } from '@/theme/tokens';
import { WineImage } from '@/components/WineImage';
import {
    Screen,
    Chip,
    ChipRow,
    EmptyState,
    LoadingState,
    ErrorState,
    useTypeAccent,
} from '@/components/ui';
import { getExpertListWines, addToCellar, addToWantlist } from '@/services/discoverApi';
import type { Wine, RootStackParamList } from '@/types';

type RouteProps = RouteProp<RootStackParamList, 'ExpertListDetail'>;
type Styles = ReturnType<typeof makeStyles>;

// Medals draw from the token ramp so gold means one thing across the app.
// The old version used 🏆🥇🏅 plus a hardcoded #fbbf24 — emoji render
// differently on every OS and the yellow glares against a dark surface.
const MEDAL_TINT: Record<string, string> = {
    'Best in Show': palette.rimPeak,
    Platinum: palette.chalkDim,
    Gold: palette.rimPeak,
    Silver: palette.chalkDim,
    Bronze: palette.rimPast,
};

const TYPE_FILTERS = ['All', 'Red', 'White', 'Rosé', 'Sparkling'];

const ExpertListDetailScreen: React.FC = () => {
    const route = useRoute<RouteProps>();
    const { listKey } = route.params;

    const theme = useTheme();
    const { c, t, space } = theme;
    const styles = useMemo(() => makeStyles(theme), [theme]);

    const [wines, setWines] = useState<Wine[]>([]);
    const [subtitle, setSubtitle] = useState('');
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [typeFilter, setTypeFilter] = useState<string | null>(null);

    const loadWines = useCallback(async () => {
        try {
            setError(null);
            const data = await getExpertListWines(listKey, {
                type: typeFilter && typeFilter !== 'All' ? typeFilter : undefined,
            });
            setWines(data.wines);
            setSubtitle(data.subtitle);
        } catch (err) {
            console.error('Failed to load expert list wines:', err);
            setError('We couldn\u2019t load this list.');
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, [listKey, typeFilter]);

    useEffect(() => {
        loadWines();
    }, [loadWines]);

    const onRefresh = useCallback(() => {
        setRefreshing(true);
        loadWines();
    }, [loadWines]);

    const handleAddToCellar = async (wine: Wine) => {
        try {
            await addToCellar(wine);
            Alert.alert('Added', `${wine.name} is in your cellar.`);
        } catch {
            Alert.alert('Error', 'Could not add to cellar. Please try again.');
        }
    };

    const handleAddToWantlist = async (wine: Wine) => {
        try {
            await addToWantlist(wine);
            Alert.alert('Added', `${wine.name} is on your wantlist.`);
        } catch {
            Alert.alert('Error', 'Could not add to wantlist. Please try again.');
        }
    };

    if (loading) {
        return (
            <Screen edges={[]}>
                <LoadingState message="Loading wines…" />
            </Screen>
        );
    }

    if (error && wines.length === 0) {
        return (
            <Screen edges={[]}>
                <ErrorState message={error} onRetry={loadWines} />
            </Screen>
        );
    }

    return (
        <Screen edges={[]}>
            <View style={styles.header}>
                <Text style={[t.title, { color: c.text }]}>{subtitle}</Text>
                <Text style={[t.eyebrow, { color: c.textFaint, marginTop: 2 }]}>
                    {wines.length} wines
                </Text>
            </View>

            <View style={styles.filters}>
                <ChipRow
                    options={TYPE_FILTERS.map((f) => ({ value: f, label: f }))}
                    selected={typeFilter ?? 'All'}
                    onSelect={(v) => setTypeFilter(v === 'All' ? null : (v as string))}
                />
            </View>

            <FlatList
                data={wines}
                keyExtractor={(item) => item.id.toString()}
                renderItem={({ item, index }) => (
                    <WineListItem
                        wine={item}
                        rank={item.rank || index + 1}
                        styles={styles}
                        onAddToCellar={() => handleAddToCellar(item)}
                        onAddToWantlist={() => handleAddToWantlist(item)}
                    />
                )}
                contentContainerStyle={{ padding: space.lg, gap: space.sm }}
                refreshControl={
                    <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={c.accent} />
                }
                ListEmptyComponent={
                    <EmptyState
                        title="No wines found"
                        message="Try a different type filter."
                    />
                }
            />
        </Screen>
    );
};

// ---------------------------------------------------------------------------

const WineListItem: React.FC<{
    wine: Wine;
    rank?: number;
    styles: Styles;
    onAddToCellar: () => void;
    onAddToWantlist: () => void;
}> = ({ wine, rank, styles, onAddToCellar, onAddToWantlist }) => {
    const { c, t, space } = useTheme();
    const accent = useTypeAccent(wine.type);

    const place = wine.region && wine.region.length < 60 ? wine.region : wine.country;

    return (
        <View style={styles.wineCard}>
            <View style={[styles.cardEdge, { backgroundColor: accent }]} />

            <View style={{ gap: 6, alignItems: 'center' }}>
                <WineImage
                    path={wine.image_url}
                    name={wine.name}
                    winery={wine.winery}
                    type={wine.type}
                    width={64}
                    height={88}
                    style={{ marginLeft: 2 }}
                />
                {rank ? (
                    <Text style={[t.eyebrow, { color: c.textFaint }]}>#{rank}</Text>
                ) : null}
            </View>

            <View style={styles.wineInfo}>
                {wine.winery ? (
                    <Text style={[t.eyebrow, { color: c.textFaint }]} numberOfLines={1}>
                        {wine.winery}
                    </Text>
                ) : null}

                <Text style={styles.wineName} numberOfLines={2}>
                    {wine.name}
                </Text>

                <View style={styles.metaRow}>
                    {wine.vintage ? (
                        <Text style={[t.data, { color: c.textDim }]}>{wine.vintage}</Text>
                    ) : null}
                    {place ? (
                        <Text style={[t.small, { color: c.textDim, flexShrink: 1 }]} numberOfLines={1}>
                            {place}
                        </Text>
                    ) : null}
                </View>

                {wine.medal ? (
                    <View style={{ alignSelf: 'flex-start', marginTop: 4 }}>
                        <Chip
                            small
                            active
                            label={wine.score ? `${wine.medal} · ${wine.score}pts` : wine.medal}
                            color={MEDAL_TINT[wine.medal] ?? c.textDim}
                        />
                    </View>
                ) : null}

                {wine.notes ? (
                    <Text style={[t.small, { color: c.textDim, marginTop: 4 }]} numberOfLines={2}>
                        {wine.notes}
                    </Text>
                ) : null}

                <View style={styles.cardFooter}>
                    {wine.price ? (
                        <Text style={[t.dataLarge, { color: c.text }]}>
                            ${Number(wine.price).toFixed(2)}
                        </Text>
                    ) : (
                        <View />
                    )}

                    <View style={{ flexDirection: 'row', gap: space.sm }}>
                        <Pressable onPress={onAddToCellar} hitSlop={6} accessibilityLabel="Add to cellar">
                            <Ionicons name="add-circle" size={26} color={c.accent} />
                        </Pressable>
                        <Pressable onPress={onAddToWantlist} hitSlop={6} accessibilityLabel="Add to wantlist">
                            <Ionicons name="bookmark-outline" size={24} color={c.textDim} />
                        </Pressable>
                    </View>
                </View>
            </View>
        </View>
    );
};

function makeStyles({ c, t, space, radius, elevation }: ReturnType<typeof useTheme>) {
    return StyleSheet.create({
        header: {
            paddingHorizontal: space.lg,
            paddingVertical: space.md,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: c.border,
        },
        filters: {
            paddingLeft: space.lg,
            paddingVertical: space.md,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: c.border,
        },
        wineCard: {
            flexDirection: 'row',
            backgroundColor: c.surface,
            borderRadius: radius.lg,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: c.border,
            padding: space.md,
            gap: space.md,
            overflow: 'hidden',
            ...elevation.card,
        },
        cardEdge: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 3 },
        wineInfo: { flex: 1, minWidth: 0, gap: 2 },
        wineName: { ...t.wineName, color: c.text },
        metaRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: 2 },
        cardFooter: {
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginTop: 'auto',
            paddingTop: space.sm,
        },
    });
}

export default ExpertListDetailScreen;