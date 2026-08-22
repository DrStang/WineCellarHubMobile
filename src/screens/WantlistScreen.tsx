import React, { useCallback, useMemo } from 'react';
import { View, Text, FlatList, StyleSheet, RefreshControl, Pressable, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import { api } from '../services/api';
import { useTheme } from '../theme/ThemeProvider';
import { WineImage } from '../components/WineImage';
import {
    Screen,
    ScreenHeader,
    EmptyState,
    LoadingState,
    Chip,
    useTypeAccent,
} from '../components/ui';
import type { WantlistItem } from '../types';

export function WantlistScreen() {
    const queryClient = useQueryClient();
    const theme = useTheme();
    const { c, space } = theme;
    const styles = useMemo(() => makeStyles(theme), [theme]);

    const { data, isLoading, isRefetching, refetch } = useQuery({
        queryKey: ['wantlist'],
        queryFn: () => api.getWantlist(),
    });

    const moveMutation = useMutation({
        mutationFn: (id: number) => api.moveToInventory(id),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['wantlist'] });
            queryClient.invalidateQueries({ queryKey: ['inventory'] });
        },
        onError: (error) => {
            Alert.alert('Error', error instanceof Error ? error.message : 'Failed to move');
        },
    });

    const removeMutation = useMutation({
        mutationFn: (id: number) => api.removeFromWantlist(id),
        onSuccess: () => queryClient.invalidateQueries({ queryKey: ['wantlist'] }),
    });

    const handleMove = useCallback(
        (item: WantlistItem) => {
            Alert.alert('Move to cellar', `Add "${item.name}" to your inventory?`, [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Move', onPress: () => moveMutation.mutate(item.id) },
            ]);
        },
        [moveMutation]
    );

    const handleRemove = useCallback(
        (item: WantlistItem) => {
            Alert.alert('Remove', `Remove "${item.name}" from your wantlist?`, [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Remove',
                    style: 'destructive',
                    onPress: () => removeMutation.mutate(item.id),
                },
            ]);
        },
        [removeMutation]
    );

    const renderItem = useCallback(
        ({ item }: { item: WantlistItem }) => (
            <WantRow
                item={item}
                styles={styles}
                onMove={() => handleMove(item)}
                onRemove={() => handleRemove(item)}
                busy={moveMutation.isPending || removeMutation.isPending}
            />
        ),
        [handleMove, handleRemove, moveMutation.isPending, removeMutation.isPending, styles]
    );

    if (isLoading && !data) {
        return (
            <Screen>
                <LoadingState />
            </Screen>
        );
    }

    return (
        <Screen>
            <ScreenHeader
                title="Wantlist"
                subtitle={data && data.count > 0 ? `${data.count} wines` : undefined}
            />

            <FlatList
                data={data?.items || []}
                renderItem={renderItem}
                keyExtractor={(item) => String(item.id)}
                contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space.xxxl, gap: space.sm }}
                ListEmptyComponent={
                    <EmptyState
                        icon="bookmark-outline"
                        title="Nothing on the wantlist"
                        message="Wines you're hunting for. Add them from Discover, and move them across when a bottle lands."
                    />
                }
                refreshControl={
                    <RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={c.accent} />
                }
            />
        </Screen>
    );
}

// ---------------------------------------------------------------------------

function WantRow({
                     item,
                     styles,
                     onMove,
                     onRemove,
                     busy,
                 }: {
    item: WantlistItem;
    styles: ReturnType<typeof makeStyles>;
    onMove: () => void;
    onRemove: () => void;
    busy: boolean;
}) {
    const { c, t, space } = useTheme();
    const accent = useTypeAccent(item.type);

    // Region data is unreliable in the catalog; country is the safe fallback.
    const place = item.region && item.region.length < 60 ? item.region : (item as any).country;

    return (
        <View style={styles.card}>
            {/* Type accent spine — same device as BottleTag, so the card
                families read as one system. */}
            <View style={[styles.edge, { backgroundColor: accent }]} />

            <WineImage
                path={(item as any).image_url}
                name={item.name}
                winery={item.winery}
                type={item.type}
                width={44}
                height={58}
                style={{ marginLeft: 2 }}
            />

            <View style={styles.body}>
                {item.winery ? (
                    <Text style={[t.eyebrow, { color: c.textFaint }]} numberOfLines={1}>
                        {item.winery}
                    </Text>
                ) : null}

                <Text style={styles.title} numberOfLines={2}>
                    {item.name || 'Untitled'}
                </Text>

                <View style={styles.metaRow}>
                    {item.vintage ? <Text style={[t.data, { color: c.textDim }]}>{item.vintage}</Text> : null}
                    {place ? (
                        <Text style={[t.small, { color: c.textDim, flexShrink: 1 }]} numberOfLines={1}>
                            {place}
                        </Text>
                    ) : null}
                    {item.type ? <Chip small label={item.type} color={accent} active /> : null}
                </View>

                {item.notes ? (
                    <Text style={[t.small, { color: c.textDim, marginTop: 4 }]} numberOfLines={2}>
                        {item.notes}
                    </Text>
                ) : null}
            </View>

            <View style={styles.actions}>
                <Pressable
                    onPress={onMove}
                    disabled={busy}
                    accessibilityLabel="Move to cellar"
                    style={({ pressed }) => [
                        styles.actionBtn,
                        { backgroundColor: c.accent, opacity: pressed || busy ? 0.7 : 1 },
                    ]}
                >
                    <Ionicons name="arrow-forward" size={18} color={c.accentText} />
                </Pressable>

                <Pressable
                    onPress={onRemove}
                    disabled={busy}
                    accessibilityLabel="Remove from wantlist"
                    style={({ pressed }) => [
                        styles.actionBtn,
                        { backgroundColor: c.surfaceRaised, opacity: pressed || busy ? 0.7 : 1 },
                    ]}
                >
                    <Ionicons name="close" size={18} color={c.textDim} />
                </Pressable>
            </View>
        </View>
    );
}

function makeStyles({ c, t, space, radius, elevation }: ReturnType<typeof useTheme>) {
    return StyleSheet.create({
        card: {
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
        edge: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 3 },
        body: { flex: 1, minWidth: 0, gap: 2 },
        title: { ...t.wineName, color: c.text },
        metaRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: 2 },
        actions: { justifyContent: 'center', gap: 6 },
        actionBtn: {
            width: 40,
            height: 34,
            borderRadius: radius.sm,
            alignItems: 'center',
            justifyContent: 'center',
        },
    });
}