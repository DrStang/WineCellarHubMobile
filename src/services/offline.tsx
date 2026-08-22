/**
 * offline.tsx — offline-first data layer.
 *
 * Cellars are basements. Restaurants have bad signal. The app has to be fully
 * readable cold, with no network, and writes made in that state have to survive
 * until there's a connection again.
 *
 * Two halves:
 *   1. Reads   — the query cache is persisted to disk and rehydrated on launch,
 *                so the inventory is on screen before any request goes out.
 *   2. Writes  — mutations made offline are paused, persisted, and replayed in
 *                order once connectivity returns. Mutation defaults are registered
 *                by key so a paused mutation can resume after a cold start, when
 *                the original function is long gone.
 *
 * Replace <QueryClientProvider> in App.tsx with <OfflineProvider>.
 *
 * Install:
 *   npx expo install @react-native-async-storage/async-storage @react-native-community/netinfo
 *   npm i @tanstack/react-query @tanstack/react-query-persist-client \
 *         @tanstack/query-async-storage-persister
 */

import React, { useEffect, useState } from 'react';
import { QueryClient, onlineManager, focusManager } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { AppState, AppStateStatus, Platform } from 'react-native';

import { api } from './api';
import { API_CONFIG } from '../config/api';

const CACHE_KEY = 'wch.queryCache.v1';
const WEEK = 1000 * 60 * 60 * 24 * 7;

// ---------------------------------------------------------------------------
// Connectivity
// ---------------------------------------------------------------------------
// React Query's default browser check doesn't apply on native, so drive it from
// NetInfo. `isInternetReachable` is deliberately preferred over `isConnected`:
// captive-portal wifi in a restaurant reports connected but resolves nothing.

onlineManager.setEventListener((setOnline) =>
    NetInfo.addEventListener((state) => {
        setOnline(!!state.isConnected && state.isInternetReachable !== false);
    })
);

function onAppStateChange(status: AppStateStatus) {
    if (Platform.OS !== 'web') focusManager.setFocused(status === 'active');
}

// ---------------------------------------------------------------------------
// Client
// ---------------------------------------------------------------------------

export function createQueryClient(): QueryClient {
    const client = new QueryClient({
        defaultOptions: {
            queries: {
                // Serve cache instantly, revalidate behind it; never throw offline.
                networkMode: 'offlineFirst',
                gcTime: WEEK, // must exceed the persister maxAge or entries evict before rehydration
                staleTime: 1000 * 60 * 5,
                retry: (failureCount, error: any) => {
                    if (error?.status === 401 || error?.status === 403) return false;
                    return failureCount < 2;
                },
                refetchOnReconnect: true,
                refetchOnWindowFocus: false,
            },
            mutations: {
                networkMode: 'offlineFirst', // pause rather than fail when offline
                retry: 1,
            },
        },
    });

    registerMutationDefaults(client);
    return client;
}

// ---------------------------------------------------------------------------
// Replayable mutations
// ---------------------------------------------------------------------------
//
// A mutation paused offline is serialised to disk with its key and variables but
// NOT its function. On the next cold start the client needs to look the function
// back up — that's what setMutationDefaults is for. Every write the app makes
// while offline must be registered here or it will silently vanish on restart.

export const MutationKeys = {
    markConsumed: ['bottle', 'consume'] as const,
    updateRating: ['bottle', 'rating'] as const,
    setLocation: ['bottle', 'location'] as const,
    addToWantlist: ['wantlist', 'add'] as const,
};

function registerMutationDefaults(client: QueryClient) {
    client.setMutationDefaults(MutationKeys.markConsumed, {
        mutationFn: async (vars: { bottleId: number; rating?: number; note?: string }) =>
            api.post(`${API_CONFIG.ENDPOINTS.BOTTLE}?id=${vars.bottleId}`, {
                action: 'consume',
                my_rating: vars.rating,
                my_review: vars.note,
            }),
        onSettled: () => client.invalidateQueries({ queryKey: ['inventory'] }),
    });

    client.setMutationDefaults(MutationKeys.updateRating, {
        mutationFn: async (vars: { bottleId: number; rating: number; note?: string }) =>
            api.post(`${API_CONFIG.ENDPOINTS.BOTTLE}?id=${vars.bottleId}`, {
                action: 'review',
                my_rating: vars.rating,
                my_review: vars.note,
            }),
        onSettled: (_d, _e, vars: any) =>
            client.invalidateQueries({ queryKey: ['bottle', vars?.bottleId] }),
    });

    client.setMutationDefaults(MutationKeys.setLocation, {
        mutationFn: async (vars: {
            bottleId: number;
            zone?: string | null;
            rack?: string | null;
            shelf?: string | null;
            bin?: string | null;
        }) =>
            api.post(API_CONFIG.ENDPOINTS.LOCATION, {
                action: 'set',
                bottle_id: vars.bottleId,
                zone: vars.zone,
                rack: vars.rack,
                shelf: vars.shelf,
                bin: vars.bin,
            }),
        onSettled: () => {
            client.invalidateQueries({ queryKey: ['cellar-map'] });
            client.invalidateQueries({ queryKey: ['inventory'] });
        },
    });

    client.setMutationDefaults(MutationKeys.addToWantlist, {
        mutationFn: async (vars: { wineId: number }) =>
            api.post(API_CONFIG.ENDPOINTS.WANTLIST, { action: 'add', wine_id: vars.wineId }),
        onSettled: () => client.invalidateQueries({ queryKey: ['wantlist'] }),
    });
}

// ---------------------------------------------------------------------------
// Provider
// ---------------------------------------------------------------------------

const persister = createAsyncStoragePersister({
    storage: AsyncStorage,
    key: CACHE_KEY,
    throttleTime: 2000,
});

export function OfflineProvider({ children }: { children: React.ReactNode }) {
    const [client] = useState(createQueryClient);

    useEffect(() => {
        const sub = AppState.addEventListener('change', onAppStateChange);
        return () => sub.remove();
    }, []);

    return (
        <PersistQueryClientProvider
            client={client}
            persistOptions={{
                persister,
                maxAge: WEEK,
                // Bump this string on any breaking change to cached shapes — it throws
                // away stale caches instead of feeding old data into new components.
                buster: 'v1',
                dehydrateOptions: {
                    shouldDehydrateQuery: (q) => {
                        // Persist the cellar; don't persist volatile or bulky responses.
                        const root = String(q.queryKey?.[0] ?? '');
                        if (['restaurant-scan', 'search', 'nlq'].includes(root)) return false;
                        return q.state.status === 'success';
                    },
                },
            }}
            onSuccess={() => {
                // Rehydration finished — replay anything queued while offline.
                client.resumePausedMutations().then(() => client.invalidateQueries());
            }}
        >
            {children}
        </PersistQueryClientProvider>
    );
}

// ---------------------------------------------------------------------------
// Small helper for UI
// ---------------------------------------------------------------------------

/** True when the app is working from cache. Use it to show an offline strip. */
export function useIsOffline(): boolean {
    const [offline, setOffline] = useState(!onlineManager.isOnline());
    useEffect(() => onlineManager.subscribe(() => setOffline(!onlineManager.isOnline())), []);
    return offline;
}

export default OfflineProvider;