import React, { useState, useCallback, useMemo } from 'react';
import { View, Text, FlatList, StyleSheet, RefreshControl, Pressable, TextInput, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery } from '@tanstack/react-query';

import { api } from '../services/api';
import { useTheme } from '../theme/ThemeProvider';
import { BottleTag } from '../components/BottleTag';
import { Screen, ScreenHeader, ChipRow, EmptyState, LoadingState } from '../components/ui';
import { useIsOffline } from '../services/offline';
import type { RootStackParamList, Bottle, InventoryStatus } from '../types';

type NavigationProp = NativeStackNavigationProp<RootStackParamList>;

const STATUS_OPTIONS: { value: InventoryStatus; label: string }[] = [
    { value: 'current', label: 'Current' },
    { value: 'past', label: 'Past' },
    { value: 'all', label: 'All' },
];

export function CellarScreen() {
    const navigation = useNavigation<NavigationProp>();
    const theme = useTheme();
    const { c, t, space } = theme;
    const styles = useMemo(() => makeStyles(theme), [theme]);
    const offline = useIsOffline();

    const [search, setSearch] = useState('');
    const [status, setStatus] = useState<InventoryStatus>('current');
    const [page, setPage] = useState(1);

    const { data, isLoading, isRefetching, refetch, isFetchingNextPage } = useQuery({
        queryKey: ['inventory', page, status, search],
        queryFn: () => api.getInventory(page, { status, search: search.trim() }),
        staleTime: 1000 * 60,
    });

    const handleRefresh = useCallback(() => {
        setPage(1);
        refetch();
    }, [refetch]);

    const handleBottlePress = useCallback(
        (bottle: Bottle) => navigation.navigate('BottleDetail', { bottleId: bottle.bottle_id }),
        [navigation]
    );

    const handleAddPress = useCallback(() => navigation.navigate('AddBottle'), [navigation]);

    // Single column instead of a 2-up grid. A grid cell has no room for the rack
    // code AND the maturity bar AND the producer — and those are exactly what
    // makes this a cellar manager rather than a photo album.
    const renderBottle = useCallback(
        ({ item }: { item: Bottle }) => (
            <BottleTag bottle={item} onPress={() => handleBottlePress(item)} />
        ),
        [handleBottlePress]
    );

    const renderHeader = () => (
        <View style={{ gap: space.md, marginBottom: space.md }}>
            <View style={styles.searchBar}>
                <Ionicons name="search" size={18} color={c.textFaint} />
                <View style={styles.searchInputWrap}>
                    <SearchInput value={search} onChange={setSearch} onSubmit={handleRefresh} />
                </View>
                {search.length > 0 && (
                    <Pressable
                        onPress={() => {
                            setSearch('');
                            handleRefresh();
                        }}
                        hitSlop={8}
                    >
                        <Ionicons name="close-circle" size={18} color={c.textFaint} />
                    </Pressable>
                )}
            </View>

            <ChipRow
                options={STATUS_OPTIONS}
                selected={status}
                onSelect={(v) => {
                    if (!v) return;
                    setStatus(v as InventoryStatus);
                    setPage(1);
                }}
            />
        </View>
    );

    if (isLoading && !data) {
        return (
            <Screen>
                <LoadingState message="Loading your cellar…" />
            </Screen>
        );
    }

    return (
        <Screen>
            <ScreenHeader
                title="Cellar"
                subtitle={
                    data
                        ? `${data.total} ${data.total === 1 ? 'bottle' : 'bottles'}${offline ? ' · offline' : ''}`
                        : undefined
                }
            />

            <FlatList
                data={data?.items || []}
                renderItem={renderBottle}
                keyExtractor={(item) => String(item.bottle_id)}
                contentContainerStyle={styles.listContent}
                ListHeaderComponent={renderHeader}
                ListEmptyComponent={
                    <EmptyState
                        icon="wine-outline"
                        title={search ? 'No wines found' : 'Your cellar is empty'}
                        message={
                            search
                                ? 'Try a different search term.'
                                : 'Add your first bottle and we\u2019ll track when it\u2019s ready to drink.'
                        }
                        actionLabel={search ? undefined : 'Add a bottle'}
                        onAction={search ? undefined : handleAddPress}
                    />
                }
                ListFooterComponent={
                    isFetchingNextPage ? (
                        <View style={{ paddingVertical: space.lg }}>
                            <ActivityIndicator color={c.accent} />
                        </View>
                    ) : null
                }
                refreshControl={
                    <RefreshControl
                        refreshing={isRefetching}
                        onRefresh={handleRefresh}
                        tintColor={c.accent}
                    />
                }
                onEndReached={() => {
                    if (data && page < data.totalPages) setPage(page + 1);
                }}
                onEndReachedThreshold={0.5}
            />

            <Pressable
                onPress={handleAddPress}
                accessibilityLabel="Add bottle"
                style={({ pressed }) => [styles.fab, { opacity: pressed ? 0.85 : 1 }]}
            >
                <Ionicons name="add" size={26} color={c.accentText} />
            </Pressable>
        </Screen>
    );
}

/** Split out so the parent's re-render on each keystroke doesn't lose focus. */
function SearchInput({
                         value,
                         onChange,
                         onSubmit,
                     }: {
    value: string;
    onChange: (v: string) => void;
    onSubmit: () => void;
}) {
    const { c, t } = useTheme();
    return (
        <TextInput
            value={value}
            onChangeText={onChange}
            onSubmitEditing={onSubmit}
            placeholder="Search wines…"
            placeholderTextColor={c.textFaint}
            returnKeyType="search"
            style={[t.body, { color: c.text, paddingVertical: 12 }]}
        />
    );
}

function makeStyles({ c, space, radius }: ReturnType<typeof useTheme>) {
    return StyleSheet.create({
        listContent: {
            paddingHorizontal: space.lg,
            paddingBottom: 100,
            gap: space.sm,
        },
        searchBar: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.sm,
            backgroundColor: c.bgSunken,
            borderRadius: radius.md,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: c.border,
            paddingHorizontal: space.md,
        },
        searchInputWrap: { flex: 1 },
        fab: {
            position: 'absolute',
            bottom: space.xl,
            right: space.lg,
            width: 56,
            height: 56,
            borderRadius: 28,
            backgroundColor: c.accent,
            alignItems: 'center',
            justifyContent: 'center',
            shadowColor: '#000',
            shadowOffset: { width: 0, height: 4 },
            shadowOpacity: 0.3,
            shadowRadius: 8,
            elevation: 6,
        },
    });
}