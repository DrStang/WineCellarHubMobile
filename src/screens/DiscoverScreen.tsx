// src/screens/DiscoverScreen.tsx
// Discover tab: AI search, expert lists, quick discovery, browse by category.
//
// What changed beyond colours:
//
// 1. `typeColors` and `typeIcons` are gone. They were duplicated here, in
//    BrowseCategoryScreen, and in ExpertListDetailScreen — with different hex
//    values each time. Everything now goes through useTypeAccent().
// 2. Emoji section titles (🔎 🏆 🔥 ✨ 👨‍🍳 🗂️ 🌍 💰) are gone. They render
//    differently on every OS and were doing the job of typography.
// 3. Category tiles lost their emoji and gained a count set in mono plus a type
//    accent bar — the count is the actual information.
// 4. Every wine image goes through <WineImage>, which kills the
//    placeholder-bottle.png network round-trip for a placeholder.
// 5. Search is now the top of the screen rather than a boxed widget inside it.

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
    View,
    Text,
    StyleSheet,
    ScrollView,
    TextInput,
    Pressable,
    RefreshControl,
    FlatList,
    Alert,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import { useTheme } from '@/theme/ThemeProvider';
import { WineImage } from '@/components/WineImage';
import {
    Screen,
    ScreenHeader,
    Chip,
    EmptyState,
    LoadingState,
    ErrorState,
    useTypeAccent,
} from '@/components/ui';
import {
    searchNaturalLanguage,
    getExpertListTabs,
    getDiscoverStats,
    addToCellar,
    addToWantlist,
} from '@/services/discoverApi';
import type { Wine, ExpertList, CategoryCount, RootStackParamList } from '@/types';

type NavigationProp = NativeStackNavigationProp<RootStackParamList>;
type Styles = ReturnType<typeof makeStyles>;

const SEARCH_EXAMPLES = [
    'Bold red for steak',
    'Crisp white under $25',
    'Something celebratory',
    'Earthy pinot noir',
];

const PRICE_BANDS = [
    { value: '0-20', label: 'Under $20' },
    { value: '20-50', label: '$20 – $50' },
    { value: '50-100', label: '$50 – $100' },
    { value: '100-99999', label: '$100+' },
];

const DiscoverScreen: React.FC = () => {
    const navigation = useNavigation<NavigationProp>();
    const theme = useTheme();
    const { c, t, space } = theme;
    const styles = useMemo(() => makeStyles(theme), [theme]);

    const [searchQuery, setSearchQuery] = useState('');
    const [searchResults, setSearchResults] = useState<Wine[]>([]);
    const [isSearching, setIsSearching] = useState(false);
    const [isSearchMode, setIsSearchMode] = useState(false);

    const [expertLists, setExpertLists] = useState<ExpertList[]>([]);
    const [trending, setTrending] = useState<Wine[]>([]);
    const [newArrivals, setNewArrivals] = useState<Wine[]>([]);
    const [staffPicks, setStaffPicks] = useState<Wine[]>([]);
    const [types, setTypes] = useState<CategoryCount[]>([]);
    const [regions, setRegions] = useState<CategoryCount[]>([]);

    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const loadData = useCallback(async () => {
        try {
            setError(null);
            const [tabs, stats] = await Promise.all([
                getExpertListTabs().catch(() => []),
                getDiscoverStats().catch(() => ({
                    trending: [],
                    newArrivals: [],
                    staffPicks: [],
                    types: [],
                    regions: [],
                    priceRanges: [],
                })),
            ]);

            setExpertLists(tabs);
            setTrending(stats.trending);
            setNewArrivals(stats.newArrivals);
            setStaffPicks(stats.staffPicks);
            setTypes(stats.types);
            setRegions(stats.regions);
        } catch (err) {
            console.error('Failed to load discover data:', err);
            setError('We couldn\u2019t load discoveries right now.');
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, []);

    useEffect(() => {
        loadData();
    }, [loadData]);

    const onRefresh = useCallback(() => {
        setRefreshing(true);
        loadData();
    }, [loadData]);

    const handleSearch = useCallback(async (queryOverride?: string) => {
        const q = (queryOverride ?? searchQuery).trim();
        if (!q) return;

        setSearchQuery(q);
        setIsSearching(true);
        setIsSearchMode(true);

        try {
            setSearchResults(await searchNaturalLanguage(q));
        } catch (err) {
            console.error('Search error:', err);
            Alert.alert('Search failed', 'Please try again.');
            setSearchResults([]);
        } finally {
            setIsSearching(false);
        }
    }, [searchQuery]);

    const clearSearch = useCallback(() => {
        setSearchQuery('');
        setSearchResults([]);
        setIsSearchMode(false);
    }, []);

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

    const handleExpertListPress = (list: ExpertList) =>
        navigation.navigate('ExpertListDetail', { listKey: list.key, title: list.label });

    const handleCategoryPress = (
        category: 'type' | 'region' | 'price' | 'trending' | 'new_arrivals' | 'staff_picks',
        value: string,
        label: string
    ) => navigation.navigate('BrowseCategory', { category, value, title: label });

    // ---- states ----------------------------------------------------------
    if (loading) {
        return (
            <Screen>
                <LoadingState message="Loading discoveries…" />
            </Screen>
        );
    }

    if (error && !trending.length && !newArrivals.length) {
        return (
            <Screen>
                <ErrorState message={error} onRetry={loadData} />
            </Screen>
        );
    }

    // ---- search mode -----------------------------------------------------
    if (isSearchMode) {
        return (
            <Screen>
                <View style={styles.searchBarRow}>
                    <View style={styles.searchField}>
                        <Ionicons name="search" size={18} color={c.textFaint} />
                        <TextInput
                            style={[t.body, styles.searchInput, { color: c.text }]}
                            placeholder="Describe what you want…"
                            placeholderTextColor={c.textFaint}
                            value={searchQuery}
                            onChangeText={setSearchQuery}
                            onSubmitEditing={() => handleSearch()}
                            returnKeyType="search"
                            autoFocus
                        />
                        {searchQuery.length > 0 && (
                            <Pressable onPress={() => setSearchQuery('')} hitSlop={8}>
                                <Ionicons name="close-circle" size={18} color={c.textFaint} />
                            </Pressable>
                        )}
                    </View>
                    <Pressable onPress={clearSearch} hitSlop={8}>
                        <Text style={[t.small, { color: c.accent }]}>Cancel</Text>
                    </Pressable>
                </View>

                {isSearching ? (
                    <LoadingState message="Reading your description…" />
                ) : searchResults.length > 0 ? (
                    <FlatList
                        data={searchResults}
                        keyExtractor={(item) => item.id.toString()}
                        renderItem={({ item }) => (
                            <SearchResultCard
                                wine={item}
                                styles={styles}
                                onAddToCellar={() => handleAddToCellar(item)}
                                onAddToWantlist={() => handleAddToWantlist(item)}
                            />
                        )}
                        contentContainerStyle={{ padding: space.lg, gap: space.sm }}
                    />
                ) : (
                    <EmptyState
                        title="No wines found"
                        message={'Try something like "bold red under $50" or "crisp white for seafood".'}
                    />
                )}
            </Screen>
        );
    }

    // ---- main ------------------------------------------------------------
    return (
        <Screen>
            <ScrollView
                contentContainerStyle={{ paddingBottom: space.xxxl }}
                refreshControl={
                    <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={c.accent} />
                }
                showsVerticalScrollIndicator={false}
            >
                <ScreenHeader title="Discover" subtitle="Find your next bottle" />

                {/* ---- AI search ---- */}
                <View style={styles.section}>
                    <Pressable
                        style={styles.searchField}
                        onPress={() => setIsSearchMode(true)}
                        accessibilityRole="search"
                    >
                        <Ionicons name="search" size={18} color={c.textFaint} />
                        <Text style={[t.body, { flex: 1, color: c.textFaint }]} numberOfLines={1}>
                            Peppery syrah under $30 for this autumn
                        </Text>
                    </Pressable>

                    <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={{ gap: space.sm, paddingTop: space.sm, paddingRight: space.lg }}
                    >
                        {SEARCH_EXAMPLES.map((example) => (
                            <Chip key={example} label={example} onPress={() => handleSearch(example)} />
                        ))}
                    </ScrollView>
                </View>

                {/* ---- Expert lists ---- */}
                {expertLists.length > 0 && (
                    <Section title="Expert lists" styles={styles}>
                        <ScrollView
                            horizontal
                            showsHorizontalScrollIndicator={false}
                            contentContainerStyle={styles.hScroll}
                        >
                            {expertLists.map((list) => (
                                <Pressable
                                    key={list.key}
                                    style={styles.expertCard}
                                    onPress={() => handleExpertListPress(list)}
                                >
                                    <Text style={[t.wineName, { color: c.text }]} numberOfLines={3}>
                                        {list.label}
                                    </Text>
                                    <Text style={[t.data, { color: c.textFaint, marginTop: 'auto' }]}>
                                        {list.count.toLocaleString()} wines
                                    </Text>
                                </Pressable>
                            ))}
                        </ScrollView>
                    </Section>
                )}

                {/* ---- Carousels ---- */}
                {trending.length > 0 && (
                    <Section
                        title="Trending"
                        styles={styles}
                        onSeeAll={() => handleCategoryPress('trending', '', 'Trending')}
                    >
                        <Carousel
                            wines={trending}
                            styles={styles}
                            onAddToCellar={handleAddToCellar}
                            onAddToWantlist={handleAddToWantlist}
                        />
                    </Section>
                )}

                {newArrivals.length > 0 && (
                    <Section
                        title="New arrivals"
                        styles={styles}
                        onSeeAll={() => handleCategoryPress('new_arrivals', '', 'New arrivals')}
                    >
                        <Carousel
                            wines={newArrivals}
                            styles={styles}
                            onAddToCellar={handleAddToCellar}
                            onAddToWantlist={handleAddToWantlist}
                        />
                    </Section>
                )}

                {staffPicks.length > 0 && (
                    <Section
                        title="Staff picks"
                        styles={styles}
                        onSeeAll={() => handleCategoryPress('staff_picks', '', 'Staff picks')}
                    >
                        <Carousel
                            wines={staffPicks}
                            styles={styles}
                            showReason
                            onAddToCellar={handleAddToCellar}
                            onAddToWantlist={handleAddToWantlist}
                        />
                    </Section>
                )}

                {/* ---- Browse ---- */}
                {types.length > 0 && (
                    <Section title="By type" styles={styles}>
                        <View style={styles.grid}>
                            {types.map((type) => (
                                <CategoryTile
                                    key={type.name}
                                    label={type.name}
                                    count={type.count}
                                    accentFor={type.name}
                                    styles={styles}
                                    onPress={() => handleCategoryPress('type', type.name, type.name)}
                                />
                            ))}
                        </View>
                    </Section>
                )}

                {regions.length > 0 && (
                    <Section title="Popular regions" styles={styles}>
                        <View style={styles.grid}>
                            {regions.slice(0, 8).map((region) => (
                                <CategoryTile
                                    key={region.name}
                                    label={region.name}
                                    count={region.count}
                                    styles={styles}
                                    onPress={() => handleCategoryPress('region', region.name, region.name)}
                                />
                            ))}
                        </View>
                    </Section>
                )}

                <Section title="By price" styles={styles}>
                    <View style={styles.grid}>
                        {PRICE_BANDS.map((band) => (
                            <CategoryTile
                                key={band.value}
                                label={band.label}
                                styles={styles}
                                onPress={() => handleCategoryPress('price', band.value, band.label)}
                            />
                        ))}
                    </View>
                </Section>
            </ScrollView>
        </Screen>
    );
};

// ---------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------

const Section: React.FC<{
    title: string;
    styles: Styles;
    onSeeAll?: () => void;
    children: React.ReactNode;
}> = ({ title, styles, onSeeAll, children }) => {
    const { c, t } = useTheme();
    return (
        <View style={styles.section}>
            <View style={styles.sectionHeader}>
                <Text style={[t.eyebrow, { color: c.textFaint }]}>{title}</Text>
                {onSeeAll && (
                    <Pressable onPress={onSeeAll} hitSlop={8}>
                        <Text style={[t.eyebrow, { color: c.accent }]}>See all</Text>
                    </Pressable>
                )}
            </View>
            {children}
        </View>
    );
};

const Carousel: React.FC<{
    wines: Wine[];
    styles: Styles;
    showReason?: boolean;
    onAddToCellar: (w: Wine) => void;
    onAddToWantlist: (w: Wine) => void;
}> = ({ wines, styles, showReason, onAddToCellar, onAddToWantlist }) => (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hScroll}>
        {wines.map((wine) => (
            <HorizontalWineCard
                key={wine.id}
                wine={wine}
                styles={styles}
                showReason={showReason}
                onAddToCellar={() => onAddToCellar(wine)}
                onAddToWantlist={() => onAddToWantlist(wine)}
            />
        ))}
    </ScrollView>
);

const HorizontalWineCard: React.FC<{
    wine: Wine;
    styles: Styles;
    showReason?: boolean;
    onAddToCellar: () => void;
    onAddToWantlist: () => void;
}> = ({ wine, styles, showReason, onAddToCellar, onAddToWantlist }) => {
    const { c, t, space } = useTheme();
    const accent = useTypeAccent(wine.type);

    return (
        <View style={styles.hCard}>
            <View style={[styles.cardEdge, { backgroundColor: accent }]} />

            <WineImage
                path={wine.image_url}
                name={wine.name}
                winery={wine.winery}
                type={wine.type}
                width={148}
                height={110}
                radius={6}
                style={{ alignSelf: 'center' }}
            />

            <View style={{ gap: 2, flex: 1 }}>
                {wine.winery ? (
                    <Text style={[t.eyebrow, { color: c.textFaint }]} numberOfLines={1}>
                        {wine.winery}
                    </Text>
                ) : null}
                <Text style={[t.wineName, { color: c.text, fontSize: 16 }]} numberOfLines={2}>
                    {wine.name}
                </Text>
                <View style={styles.metaRow}>
                    {wine.vintage ? (
                        <Text style={[t.data, { color: c.textDim }]}>{wine.vintage}</Text>
                    ) : null}
                    {wine.price ? (
                        <Text style={[t.data, { color: c.text }]}>
                            ${Number(wine.price).toFixed(0)}
                        </Text>
                    ) : null}
                </View>
                {showReason && wine.reason ? (
                    <Text style={[t.caption, { color: c.accent }]} numberOfLines={2}>
                        {wine.reason}
                    </Text>
                ) : null}
            </View>

            <View style={[styles.cardActions, { gap: space.md }]}>
                <Pressable onPress={onAddToCellar} hitSlop={6} accessibilityLabel="Add to cellar">
                    <Ionicons name="add-circle" size={24} color={c.accent} />
                </Pressable>
                <Pressable onPress={onAddToWantlist} hitSlop={6} accessibilityLabel="Add to wantlist">
                    <Ionicons name="bookmark-outline" size={22} color={c.textDim} />
                </Pressable>
            </View>
        </View>
    );
};

const SearchResultCard: React.FC<{
    wine: Wine;
    styles: Styles;
    onAddToCellar: () => void;
    onAddToWantlist: () => void;
}> = ({ wine, styles, onAddToCellar, onAddToWantlist }) => {
    const { c, t, space } = useTheme();
    const accent = useTypeAccent(wine.type);
    const place = wine.region && wine.region.length < 60 ? wine.region : wine.country;

    return (
        <View style={styles.resultCard}>
            <View style={[styles.cardEdge, { backgroundColor: accent }]} />

            <WineImage
                path={wine.image_url}
                name={wine.name}
                winery={wine.winery}
                type={wine.type}
                width={48}
                height={64}
                style={{ marginLeft: 2 }}
            />

            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                {wine.winery ? (
                    <Text style={[t.eyebrow, { color: c.textFaint }]} numberOfLines={1}>
                        {wine.winery}
                    </Text>
                ) : null}
                <Text style={[t.wineName, { color: c.text }]} numberOfLines={2}>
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

                {/* Why the model picked this. It's the whole value of NL search,
                    so it gets the accent colour rather than a 💡. */}
                {wine.reason ? (
                    <Text style={[t.small, { color: c.accent, marginTop: 2 }]} numberOfLines={2}>
                        {wine.reason}
                    </Text>
                ) : null}

                <View style={styles.resultFooter}>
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

const CategoryTile: React.FC<{
    label: string;
    count?: number;
    /** Wine type name, when the tile represents a type. */
    accentFor?: string;
    styles: Styles;
    onPress: () => void;
}> = ({ label, count, accentFor, styles, onPress }) => {
    const { c, t } = useTheme();
    const typeAccent = useTypeAccent(accentFor);
    const accent = accentFor ? typeAccent : c.accent;

    return (
        <Pressable
            style={({ pressed }) => [styles.tile, { opacity: pressed ? 0.75 : 1 }]}
            onPress={onPress}
        >
            <View style={[styles.tileBar, { backgroundColor: accent }]} />
            <Text style={[t.body, { color: c.text }]} numberOfLines={2}>
                {label}
            </Text>
            {count !== undefined ? (
                <Text style={[t.data, { color: c.textFaint }]}>{count.toLocaleString()}</Text>
            ) : null}
        </Pressable>
    );
};

// ---------------------------------------------------------------------------

function makeStyles({ c, space, radius, elevation }: ReturnType<typeof useTheme>) {
    return StyleSheet.create({
        section: {
            paddingHorizontal: space.lg,
            paddingTop: space.xl,
        },
        sectionHeader: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: space.md,
        },
        // Horizontal scrollers break out of the section padding so cards can
        // bleed to the screen edge, which reads as scrollable.
        hScroll: {
            gap: space.sm,
            paddingRight: space.lg,
        },

        searchBarRow: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.md,
            paddingHorizontal: space.lg,
            paddingVertical: space.md,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: c.border,
        },
        searchField: {
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.sm,
            backgroundColor: c.bgSunken,
            borderRadius: radius.md,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: c.border,
            paddingHorizontal: space.md,
            paddingVertical: space.md,
            minHeight: 48,
        },
        searchInput: { flex: 1, padding: 0 },

        cardEdge: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 3 },

        hCard: {
            width: 176,
            backgroundColor: c.surface,
            borderRadius: radius.lg,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: c.border,
            padding: space.md,
            gap: space.sm,
            overflow: 'hidden',
            ...elevation.card,
        },
        cardActions: {
            flexDirection: 'row',
            alignItems: 'center',
            paddingTop: space.sm,
            borderTopWidth: StyleSheet.hairlineWidth,
            borderTopColor: c.border,
        },

        resultCard: {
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
        resultFooter: {
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginTop: space.sm,
        },

        expertCard: {
            width: 150,
            minHeight: 108,
            backgroundColor: c.surface,
            borderRadius: radius.lg,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: c.border,
            padding: space.md,
            gap: space.xs,
        },

        metaRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: 2 },

        grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
        tile: {
            width: '48%',
            minHeight: 72,
            backgroundColor: c.surface,
            borderRadius: radius.md,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: c.border,
            paddingVertical: space.md,
            paddingLeft: space.md + 4,
            paddingRight: space.md,
            gap: 4,
            justifyContent: 'center',
            overflow: 'hidden',
        },
        tileBar: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 3 },
    });
}

export default DiscoverScreen;