/**
 * cellarApi.ts — structured cellar locations.
 *
 * Uses the existing `api` singleton, so auth and refresh are already handled.
 * If your api.ts exposes something other than get<T>/post<T>, adjust the four
 * call sites below — nothing else in this file needs to change.
 */

import { api } from './api';
import { API_CONFIG } from '../config/api';

const EP = API_CONFIG.ENDPOINTS.LOCATION;

export interface CellarRack {
    rack: string;
    bottle_count: number;
    total_quantity: number;
    past_peak_count: number;
}

export interface CellarZone {
    zone: string;
    bottle_count: number;
    racks: CellarRack[];
}

export interface CellarMap {
    zones: CellarZone[];
    /** Bottles with no location set at all — the pile to work through. */
    unassigned: number;
}

export interface BottleLocation {
    zone: string | null;
    rack: string | null;
    shelf: string | null;
    bin: string | null;
    display: string;
}

export interface LocationSuggestions {
    zone: string[];
    rack: string[];
    shelf: string[];
}

export async function getCellarMap(): Promise<CellarMap> {
    const res = await api.get<{ zones: CellarZone[]; unassigned: number }>(`${EP}?action=map`);
    return { zones: res.zones ?? [], unassigned: res.unassigned ?? 0 };
}

export async function getBottlesAt(params: {
    zone?: string | null;
    rack?: string;
    shelf?: string;
}): Promise<any[]> {
    const qs = new URLSearchParams({ action: 'list' });
    // An explicit empty zone means "unassigned", which is different from omitting it.
    if (params.zone !== undefined) qs.set('zone', params.zone ?? '');
    if (params.rack) qs.set('rack', params.rack);
    if (params.shelf) qs.set('shelf', params.shelf);

    const res = await api.get<{ bottles: any[] }>(`${EP}?${qs.toString()}`);
    return res.bottles ?? [];
}

export async function getLocationSuggestions(): Promise<LocationSuggestions> {
    const res = await api.get<{ suggestions: LocationSuggestions }>(`${EP}?action=suggest`);
    return res.suggestions ?? { zone: [], rack: [], shelf: [] };
}

/** "Where is my Barolo?" */
export async function findBottle(q: string): Promise<any[]> {
    const res = await api.get<{ results: any[] }>(
        `${EP}?action=find&q=${encodeURIComponent(q)}`
    );
    return res.results ?? [];
}

export async function setBottleLocation(vars: {
    bottleId: number;
    zone?: string | null;
    rack?: string | null;
    shelf?: string | null;
    bin?: string | null;
}): Promise<BottleLocation> {
    const res = await api.post<{ location: BottleLocation }>(EP, {
        action: 'set',
        bottle_id: vars.bottleId,
        zone: vars.zone,
        rack: vars.rack,
        shelf: vars.shelf,
        bin: vars.bin,
    });
    return res.location;
}

/** Bulk move — a whole rack or shelf at once. Bin numbers are preserved. */
export async function moveLocation(vars: {
    from: { zone?: string; rack?: string; shelf?: string };
    to: { zone?: string; rack?: string; shelf?: string };
}): Promise<number> {
    const res = await api.post<{ moved: number }>(EP, { action: 'move', ...vars });
    return res.moved ?? 0;
}