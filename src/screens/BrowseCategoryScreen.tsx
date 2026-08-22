// src/screens/BrowseCategoryScreen.tsx
// Migrated to the Cellar design system.
//
// What changed, and why — this is the pattern for every other screen:
//
// 1. StyleSheet.create moved into makeStyles(theme) at the bottom of the file and
//    is called through useMemo. Module-level styles capture colours once at import
//    and can never respond to a light/dark switch.
// 2. colors.white as a surface became c.surface. In a dark scheme "white" is a
//    text colour, not a background — every screen has a few of these.
// 3. Hand-rolled Image + placeholder URL became <WineImage>, which handles the
//    missing-label case with a designed bin tag instead of a broken-image box.
// 4. Emoji labels (📍 💡) became mono eyebrow text. Emoji are the fastest way to
//    make an app look unconsidered, and they render differently on every OS.
// 5. Vintages and prices set in mono; wine names in the display face.
// 6. The hardcoded typeColors palette now derives from the design tokens.

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
    View,
    Text,
    StyleSheet,
    FlatList,
    TouchableOpacity,
    ActivityIndicator,
    Alert,
    RefreshControl,
} from 'react-native';
import { useRoute, RouteProp } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '@/theme/ThemeProvider';
import { palette } from '@/theme/tokens';
import { WineImage, normalizeWineType } from '@/components/WineImage';
import {
    browseByCategory,
    getTrendingWines,
    getNewArrivals,
    getStaffPicks,
    addToCellar,
    addToWantlist,
} from '@/services/discoverApi';
import type { Wine, RootStackParamList } from '@/types';

type RouteProps = RouteProp<RootStackParamList, 'BrowseCategory'>;
type Styles = ReturnType<typeof makeStyles>;

// Wine type accents, drawn from the token palette rather than invented per screen.
const TYPE_ACCENT: Record<string, string> = {
    Red: palette.rimApproaching,
    White: '#B9BE7A',
    'Rosé': '#C98A93',
    Sparkling: palette.rimPeak,
    Dessert: palette.rimYouthful,
    Fortified: palette.rimPast,
    Other: palette.chalkDim,
};

// ---------------------------------------------------------------------------
// Card
// ---------------------------------------------------------------------------

const WineCard: React.FC<{
    wine: Wine;
    styles: Styles;
    onAddToCellar: () => void;
    onAddToWantlist: () => void;
}> = ({ wine, styles, onAddToCellar, onAddToWantlist }) => {
    const { c, t } = useTheme();
    const wineType = normalizeWineType(wine.type);
    const accent = TYPE_ACCENT[wineType] ?? TYPE_ACCENT.Other;

    return (
        <View style={styles.wineCard}>
            {/* Type accent spine — same device as the maturity edge on BottleTag,
                so the two card families read as one system. */}
            <View style={[styles.cardEdge, { backgroundColor: accent }]} />

            <WineImage
                path={wine.image_url}
                name={wine.name}
                winery={wine.winery}
                type={wine.type}
                width={72}
                height={104}
                radius={4}
                style={styles.wineImage}
            />

            <View style={styles.wineInfo}>
                {wine.winery ? (
                    <Text style={[t.eyebrow, { color: c.textFaint }]} numberOfLines={1}>
                        {wine.winery}
                    </Text>
                ) : null}

                <Text style={styles.wineName} numberOfLines={2}>
                    {wine.name}
                </Text>

                <View style={styles.wineMeta}>
                    {wine.vintage ? <Text style={styles.metaData}>{wine.vintage}</Text> : null}
                    {wine.type ? (
                        <View style={[styles.typeBadge, { borderColor: accent }]}>
                            <Text style={[t.eyebrow, { color: accent, fontSize: 9 }]}>
                                {wineType}
                            </Text>
                        </View>
                    ) : null}
                </View>

                {wine.region ? (
                    <Text style={styles.wineRegion} numberOfLines={1}>
                        {wine.region}
                        {wine.country ? `, ${wine.country}` : ''}
                    </Text>
                ) : null}

                {wine.reason ? (
                    <Text style={styles.wineReason} numberOfLines={2}>
                        {wine.reason}
                    </Text>
                ) : null}

                <View style={styles.cardFooter}>
                    {wine.price ? (
                        <Text style={styles.winePrice}>${Number(wine.price).toFixed(2)}</Text>
                    ) : (
                        <View />
                    )}

                    <View style={styles.actionButtons}>
                        <TouchableOpacity
                            style={styles.actionButton}
                            onPress={onAddToCellar}
                            accessibilityLabel="Add to cellar"
                        >
                            <Ionicons name="add-circle" size={28} color={c.accent} />
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={styles.actionButton}
                            onPress={onAddToWantlist}
                            accessibilityLabel="Add to wantlist"
                        >
                            <Ionicons name="heart-outline" size={26} color={c.textDim} />
                        </TouchableOpacity>
                    </View>
                </View>
            </View>
        </View>
    );
};

// ---------------------------------------------------------------------------

type SortOption = 'relevance' | 'price_asc' | 'price_desc' | 'name';

const sortOptions: { value: SortOption; label: string }[] = [
    { value: 'relevance', label: 'Relevance' },
    { value: 'price_asc', label: 'Price: Low to High' },
    { value: 'price_desc', label: 'Price: High to Low' },
    { value: 'name', label: 'Name A-Z' },
];

const BrowseCategoryScreen: React.FC = () => {
    const theme = useTheme();
    const { c } = theme;
    // Rebuilt only when the scheme actually changes — not on every render.
    const styles = useMemo(() => makeStyles(theme), [theme]);

    const route = useRoute<RouteProps>();
    const { category, value } = route.params;

    const [wines, setWines] = useState<Wine[]>([]);
    const [total, setTotal] = useState(0);
    const [page, setPage] = useState(1);
    const [loading, setLoading] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [sortBy, setSortBy] = useState<SortOption>('relevance');
    const [showSortMenu, setShowSortMenu] = useState(false);

    const LIMIT = 20;

    const loadWines = useCallback(
        async (pageNum: number = 1, append: boolean = false) => {
            try {
                setError(null);

                let results: Wine[] = [];
                let totalCount = 0;

                if (category === 'trending') {
                    results = await getTrendingWines(50);
                    totalCount = results.length;
                } else if (category === 'new_arrivals') {
                    results = await getNewArrivals(50);
                    totalCount = results.length;
                } else if (category === 'staff_picks') {
                    results = await getStaffPicks(50);
                    totalCount = results.length;
                } else {
                    const data = await browseByCategory(category, value, {
                        page: pageNum,
                        limit: LIMIT,
                    });
                    results = data.wines;
                    totalCount = data.total;
                }

                if (sortBy !== 'relevance') {
                    results = [...results].sort((a, b) => {
                        switch (sortBy) {
                            case 'price_asc':
                                return (a.price || 0) - (b.price || 0);
                            case 'price_desc':
                                return (b.price || 0) - (a.price || 0);
                            case 'name':
                                return (a.name || '').localeCompare(b.name || '');
                            default:
                                return 0;
                        }
                    });
                }

                if (append) {
                    setWines((prev) => [...prev, ...results]);
                } else {
                    setWines(results);
                }
                setTotal(totalCount);
                setPage(pageNum);
            } catch (err) {
                console.error('Failed to load wines:', err);
                setError('Failed to load wines. Pull to refresh.');
            } finally {
                setLoading(false);
                setLoadingMore(false);
                setRefreshing(false);
            }
        },
        [category, value, sortBy]
    );

    useEffect(() => {
        setLoading(true);
        loadWines(1, false);
    }, [loadWines]);

    const onRefresh = useCallback(() => {
        setRefreshing(true);
        loadWines(1, false);
    }, [loadWines]);

    const onLoadMore = () => {
        if (
            !loadingMore &&
            wines.length < total &&
            !['trending', 'new_arrivals', 'staff_picks'].includes(category)
        ) {
            setLoadingMore(true);
            loadWines(page + 1, true);
        }
    };

    const handleAddToCellar = async (wine: Wine) => {
        try {
            await addToCellar(wine);
            Alert.alert('Added', `${wine.name} is in your cellar.`);
        } catch (err) {
            Alert.alert('Error', 'Could not add to cellar. Please try again.');
        }
    };

    const handleAddToWantlist = async (wine: Wine) => {
        try {
            await addToWantlist(wine);
            Alert.alert('Added', `${wine.name} is on your wantlist.`);
        } catch (err) {
            Alert.alert('Error', 'Could not add to wantlist. Please try again.');
        }
    };

    const handleSortChange = (option: SortOption) => {
        setSortBy(option);
        setShowSortMenu(false);
        setLoading(true);
        loadWines(1, false);
    };

    if (loading) {
        return (
            <View style={styles.loadingContainer}>
                <ActivityIndicator size="large" color={c.accent} />
                <Text style={styles.loadingText}>Loading wines…</Text>
            </View>
        );
    }

    if (error && wines.length === 0) {
        return (
            <View style={styles.errorContainer}>
                <Ionicons name="alert-circle-outline" size={48} color={c.textFaint} />
                <Text style={styles.errorText}>{error}</Text>
                <TouchableOpacity style={styles.retryButton} onPress={() => loadWines(1, false)}>
                    <Text style={styles.retryButtonText}>Retry</Text>
                </TouchableOpacity>
            </View>
        );
    }

    return (
        <View style={styles.container}>
            <View style={styles.header}>
                <Text style={styles.countText}>
                    {wines.length}
                    {total > wines.length ? ` of ${total}` : ''} wines
                </Text>

                <TouchableOpacity
                    style={styles.sortButton}
                    onPress={() => setShowSortMenu(!showSortMenu)}
                >
                    <Ionicons name="swap-vertical" size={16} color={c.textDim} />
                    <Text style={styles.sortButtonText}>
                        {sortOptions.find((o) => o.value === sortBy)?.label || 'Sort'}
                    </Text>
                    <Ionicons
                        name={showSortMenu ? 'chevron-up' : 'chevron-down'}
                        size={14}
                        color={c.textFaint}
                    />
                </TouchableOpacity>
            </View>

            {showSortMenu && (
                <View style={styles.sortMenu}>
                    {sortOptions.map((option) => (
                        <TouchableOpacity
                            key={option.value}
                            style={[
                                styles.sortMenuItem,
                                sortBy === option.value && styles.sortMenuItemActive,
                            ]}
                            onPress={() => handleSortChange(option.value)}
                        >
                            <Text
                                style={[
                                    styles.sortMenuItemText,
                                    sortBy === option.value && styles.sortMenuItemTextActive,
                                ]}
                            >
                                {option.label}
                            </Text>
                            {sortBy === option.value && (
                                <Ionicons name="checkmark" size={18} color={c.accent} />
                            )}
                        </TouchableOpacity>
                    ))}
                </View>
            )}

            <FlatList
                data={wines}
                keyExtractor={(item, index) => `${item.id}-${index}`}
                renderItem={({ item }) => (
                    <WineCard
                        wine={item}
                        styles={styles}
                        onAddToCellar={() => handleAddToCellar(item)}
                        onAddToWantlist={() => handleAddToWantlist(item)}
                    />
                )}
                contentContainerStyle={styles.listContent}
                refreshControl={
                    <RefreshControl
                        refreshing={refreshing}
                        onRefresh={onRefresh}
                        tintColor={c.accent}
                    />
                }
                onEndReached={onLoadMore}
                onEndReachedThreshold={0.5}
                ListFooterComponent={
                    loadingMore ? (
                        <View style={styles.loadingMore}>
                            <ActivityIndicator size="small" color={c.accent} />
                        </View>
                    ) : null
                }
                ListEmptyComponent={
                    <View style={styles.emptyContainer}>
                        <Ionicons name="wine-outline" size={48} color={c.textFaint} />
                        <Text style={styles.emptyText}>No wines found</Text>
                        <Text style={styles.emptyHint}>Try a different category or filter</Text>
                    </View>
                }
            />
        </View>
    );
};

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------
//
// A factory, not a module constant. Everything colour- or type-dependent reads
// from the theme argument; only geometry is hardcoded.

function makeStyles({ c, t, space, radius, elevation }: ReturnType<typeof useTheme>) {
    return StyleSheet.create({
        container: {
            flex: 1,
            backgroundColor: c.bg,
        },
        loadingContainer: {
            flex: 1,
            justifyContent: 'center',
            alignItems: 'center',
            backgroundColor: c.bg,
        },
        loadingText: {
            ...t.small,
            marginTop: space.md,
            color: c.textDim,
        },
        errorContainer: {
            flex: 1,
            justifyContent: 'center',
            alignItems: 'center',
            backgroundColor: c.bg,
            padding: space.xl,
        },
        errorText: {
            ...t.body,
            marginTop: space.md,
            color: c.text,
            textAlign: 'center',
        },
        retryButton: {
            marginTop: space.lg,
            paddingHorizontal: space.xl,
            paddingVertical: space.md,
            backgroundColor: c.accent,
            borderRadius: radius.md,
        },
        retryButtonText: {
            ...t.bodyStrong,
            color: c.accentText,
        },

        header: {
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            backgroundColor: c.bg, // was colors.white — a surface, not a text colour
            paddingHorizontal: space.lg,
            paddingVertical: space.md,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: c.border,
        },
        countText: {
            ...t.eyebrow,
            color: c.textFaint,
        },
        sortButton: {
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: space.md,
            paddingVertical: space.sm,
            backgroundColor: c.surface,
            borderRadius: radius.md,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: c.border,
        },
        sortButtonText: {
            ...t.small,
            color: c.textDim,
            marginHorizontal: 6,
        },
        sortMenu: {
            ...elevation.card,
            position: 'absolute',
            top: 52,
            right: space.lg,
            backgroundColor: c.surfaceRaised,
            borderRadius: radius.lg,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: c.border,
            zIndex: 100,
            minWidth: 190,
            overflow: 'hidden',
        },
        sortMenuItem: {
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            paddingHorizontal: space.lg,
            paddingVertical: space.md,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: c.border,
        },
        sortMenuItemActive: {
            backgroundColor: c.accentSurface,
        },
        sortMenuItemText: {
            ...t.body,
            color: c.text,
        },
        sortMenuItemTextActive: {
            ...t.bodyStrong,
            color: c.accent,
        },

        listContent: {
            padding: space.lg,
            gap: space.sm,
        },
        wineCard: {
            ...elevation.card,
            flexDirection: 'row',
            backgroundColor: c.surface,
            borderRadius: radius.lg,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: c.border,
            padding: space.md,
            gap: space.md,
            overflow: 'hidden',
        },
        cardEdge: {
            position: 'absolute',
            left: 0,
            top: 0,
            bottom: 0,
            width: 3,
        },
        wineImage: {
            marginLeft: 2, // clears the accent spine
        },
        wineInfo: {
            flex: 1,
            minWidth: 0,
            gap: 2,
        },
        wineName: {
            ...t.wineName,
            color: c.text,
        },
        wineMeta: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.sm,
            marginTop: 2,
        },
        metaData: {
            ...t.data,
            color: c.textDim,
        },
        typeBadge: {
            paddingHorizontal: 6,
            paddingVertical: 2,
            borderRadius: radius.sm,
            borderWidth: StyleSheet.hairlineWidth,
        },
        wineRegion: {
            ...t.small,
            color: c.textDim,
        },
        wineReason: {
            ...t.small,
            color: c.accent,
            marginTop: 2,
        },
        cardFooter: {
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginTop: 'auto',
            paddingTop: space.sm,
        },
        winePrice: {
            ...t.dataLarge,
            color: c.text,
        },
        actionButtons: {
            flexDirection: 'row',
            gap: space.sm,
        },
        actionButton: {
            padding: 4,
        },

        loadingMore: {
            paddingVertical: space.xl,
            alignItems: 'center',
        },
        emptyContainer: {
            flex: 1,
            justifyContent: 'center',
            alignItems: 'center',
            paddingVertical: space.xxxl,
        },
        emptyText: {
            ...t.title,
            marginTop: space.md,
            color: c.text,
        },
        emptyHint: {
            ...t.small,
            marginTop: space.xs,
            color: c.textDim,
        },
    });
}

export default BrowseCategoryScreen;