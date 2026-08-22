/**
 * restaurantApi.ts — restaurant mode client.
 *
 * Photograph a wine list, get every wine on it identified and described, then
 * ask what to order with the food.
 */

import { api } from './api';
import { API_CONFIG } from '../config/api';

const EP = API_CONFIG.ENDPOINTS.RESTAURANT;

export interface CatalogMatch {
    wine_id: number;
    name: string | null;
    winery: string | null;
    vintage: number | null;
    region: string | null;
    grapes: string | null;
    type: string | null;
    rating: number | null;
    retail: number | null;
    image_url: string | null;
    pairings: string | null;
    /** 0–1. Below ~0.4 treat the identification as a suggestion, not a fact. */
    confidence: number;
}

export interface ListItem {
    index: number;
    as_printed: string;
    producer: string | null;
    name: string | null;
    vintage: number | null;
    region: string | null;
    type: string | null;
    section: string | null;
    glass_price: number | null;
    bottle_price: number | null;
    match: CatalogMatch | null;
    alternates: Array<{ wine_id: number; name: string | null; winery: string | null; vintage: number | null }>;
    blurb: string | null;
    in_your_cellar: boolean;
    you_have_tried: boolean;
    /** List price ÷ catalog retail, when both are known. */
    markup_x?: number;
}

export interface ScanResult {
    scan_id: number;
    venue_name: string | null;
    items: ListItem[];
    cached: boolean;
}

export interface PairPick {
    rank: number;
    reason: string;
    confidence: 'high' | 'medium' | 'low';
    item: ListItem;
}

export interface PairResult {
    dish: string;
    picks: PairPick[];
    value_pick: { reason: string; item: ListItem } | null;
    note: string | null;
}

/**
 * Send one or more photos of a wine list.
 * Multi-page lists should go in a single call — the model reads them together
 * and section headings from page one carry to page two.
 */
export async function scanWineList(
    imagesBase64: string[],
    venueName?: string
): Promise<ScanResult> {
    return api.post<ScanResult>(EP, {
        action: 'scan',
        images: imagesBase64.slice(0, 4),
        venue_name: venueName,
    });
}

export async function pairWithDish(vars: {
    scanId?: number;
    items?: ListItem[];
    dish: string;
}): Promise<PairResult> {
    return api.post<PairResult>(EP, {
        action: 'pair',
        scan_id: vars.scanId,
        items: vars.scanId ? undefined : vars.items,
        dish: vars.dish,
    });
}

export async function getScanHistory(): Promise<
    Array<{ id: number; venue_name: string | null; item_count: number; created_at: string }>
> {
    const res = await api.get<{ scans: any[] }>(`${EP}?action=history`);
    return res.scans ?? [];
}

export async function getScan(scanId: number): Promise<ScanResult> {
    return api.get<ScanResult>(`${EP}?action=scan_detail&scan_id=${scanId}`);
}