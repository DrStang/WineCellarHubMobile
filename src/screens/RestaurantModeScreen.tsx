/**
 * RestaurantModeScreen.tsx
 *
 * You're at a table with a wine list you can't read. Photograph it: every wine
 * gets identified against the catalog, described in a line, and priced against
 * what it actually costs. Then type what you're eating and get a ranked answer.
 *
 * Install:
 *   npx expo install expo-image-picker expo-image-manipulator expo-haptics
 */

import React, { useCallback, useMemo, useState } from 'react';
import {
    View,
    Text,
    FlatList,
    Pressable,
    TextInput,
    ActivityIndicator,
    StyleSheet,
    KeyboardAvoidingView,
    Platform,
    Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import * as Haptics from 'expo-haptics';

import { useTheme } from '../theme/ThemeProvider';
import { scanWineList, pairWithDish, ListItem, PairResult } from '../services/restaurantApi';
import { WineImage } from '../components/WineImage';

// Long edge cap and JPEG quality: enough resolution for the model to read small
// print, small enough to upload on restaurant wifi.
const MAX_EDGE = 1600;
const QUALITY = 0.72;

export function RestaurantModeScreen({ navigation }: any) {
    const { c, t, space, radius, elevation, palette } = useTheme();

    const [scanning, setScanning] = useState(false);
    const [items, setItems] = useState<ListItem[] | null>(null);
    const [scanId, setScanId] = useState<number | null>(null);
    const [venue, setVenue] = useState<string | null>(null);

    const [dish, setDish] = useState('');
    const [pairing, setPairing] = useState<PairResult | null>(null);
    const [pairingLoading, setPairingLoading] = useState(false);

    // -------------------------------------------------------------------------
    // Capture
    // -------------------------------------------------------------------------

    const prepare = useCallback(async (uri: string): Promise<string> => {
        // Normalising here does two jobs: it shrinks the upload, and it converts
        // iPhone HEIC to JPEG, which the Vision endpoint expects.
        const out = await ImageManipulator.manipulateAsync(
            uri,
            [{ resize: { width: MAX_EDGE } }],
            { compress: QUALITY, format: ImageManipulator.SaveFormat.JPEG, base64: true }
        );
        return out.base64 ?? '';
    }, []);

    const runScan = useCallback(
        async (uris: string[]) => {
            if (!uris.length) return;
            setScanning(true);
            setPairing(null);
            try {
                const encoded = await Promise.all(uris.map(prepare));
                const res = await scanWineList(encoded.filter(Boolean));
                setItems(res.items);
                setScanId(res.scan_id);
                setVenue(res.venue_name);
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
            } catch (e: any) {
                const msg =
                    e?.status === 422
                        ? "Couldn't find a wine list in that photo. Try filling the frame with the list and holding steady."
                        : 'The scan failed. Check your connection and try again.';
                Alert.alert('Scan failed', msg);
            } finally {
                setScanning(false);
            }
        },
        [prepare]
    );

    const takePhoto = useCallback(async () => {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
            Alert.alert(
                'Camera access needed',
                'Turn on camera access in Settings to photograph a wine list.'
            );
            return;
        }
        const res = await ImagePicker.launchCameraAsync({ quality: 1, allowsEditing: false });
        if (!res.canceled) runScan(res.assets.map((a) => a.uri));
    }, [runScan]);

    const pickPhotos = useCallback(async () => {
        const res = await ImagePicker.launchImageLibraryAsync({
            quality: 1,
            allowsMultipleSelection: true,
            selectionLimit: 4,
        });
        if (!res.canceled) runScan(res.assets.map((a) => a.uri));
    }, [runScan]);

    // -------------------------------------------------------------------------
    // Pairing
    // -------------------------------------------------------------------------

    const runPairing = useCallback(async () => {
        const q = dish.trim();
        if (!q || !items) return;
        setPairingLoading(true);
        try {
            const res = await pairWithDish({ scanId: scanId ?? undefined, items, dish: q });
            setPairing(res);
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
        } catch {
            Alert.alert('Pairing failed', 'Try again in a moment.');
        } finally {
            setPairingLoading(false);
        }
    }, [dish, items, scanId]);

    // Picked wines float to the top, in rank order, with the rest below.
    const ordered = useMemo(() => {
        if (!items) return [];
        if (!pairing?.picks?.length) return items;
        const rankOf = new Map<number, number>();
        pairing.picks.forEach((p) => rankOf.set(p.item.index, p.rank));
        return [...items].sort((a, b) => {
            const ra = rankOf.get(a.index) ?? 99;
            const rb = rankOf.get(b.index) ?? 99;
            return ra !== rb ? ra - rb : a.index - b.index;
        });
    }, [items, pairing]);

    const pickFor = useCallback(
        (index: number) => pairing?.picks.find((p) => p.item.index === index) ?? null,
        [pairing]
    );

    // -------------------------------------------------------------------------
    // Empty state
    // -------------------------------------------------------------------------

    if (!items) {
        return (
            <SafeAreaView style={[styles.fill, { backgroundColor: c.bg }]} edges={['bottom']}>
                <View style={[styles.empty, { padding: space.xl, gap: space.lg }]}>
                    <Text style={[t.eyebrow, { color: palette.rimPeak }]}>Restaurant mode</Text>
                    <Text style={[t.display, { color: c.text }]}>
                        Photograph the list.{'\n'}Know what you're ordering.
                    </Text>
                    <Text style={[t.body, { color: c.textDim, maxWidth: 320 }]}>
                        Every wine gets identified, described, and priced against what it normally
                        costs. Then tell it what you're eating.
                    </Text>

                    {scanning ? (
                        <View style={[styles.scanning, { gap: space.md, marginTop: space.lg }]}>
                            <ActivityIndicator color={c.accent} />
                            <Text style={[t.small, { color: c.textDim }]}>Reading the list…</Text>
                        </View>
                    ) : (
                        <View style={{ gap: space.sm, marginTop: space.lg, width: '100%' }}>
                            <Pressable
                                onPress={takePhoto}
                                style={({ pressed }) => [
                                    styles.btn,
                                    {
                                        backgroundColor: c.accent,
                                        borderRadius: radius.lg,
                                        padding: space.lg,
                                        opacity: pressed ? 0.85 : 1,
                                    },
                                ]}
                            >
                                <Text style={[t.bodyStrong, { color: c.accentText }]}>Photograph the list</Text>
                            </Pressable>
                            <Pressable
                                onPress={pickPhotos}
                                style={({ pressed }) => [
                                    styles.btn,
                                    {
                                        borderRadius: radius.lg,
                                        padding: space.lg,
                                        borderWidth: StyleSheet.hairlineWidth,
                                        borderColor: c.borderStrong,
                                        opacity: pressed ? 0.7 : 1,
                                    },
                                ]}
                            >
                                <Text style={[t.body, { color: c.text }]}>Choose from photos</Text>
                            </Pressable>
                            <Text style={[t.caption, { color: c.textFaint, textAlign: 'center' }]}>
                                Multi-page list? Take up to four photos at once.
                            </Text>
                        </View>
                    )}
                </View>
            </SafeAreaView>
        );
    }

    // -------------------------------------------------------------------------
    // Results
    // -------------------------------------------------------------------------

    return (
        <SafeAreaView style={[styles.fill, { backgroundColor: c.bg }]} edges={['bottom']}>
            <KeyboardAvoidingView
                style={styles.fill}
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                keyboardVerticalOffset={90}
            >
                <FlatList
                    data={ordered}
                    keyExtractor={(item) => String(item.index)}
                    contentContainerStyle={{ padding: space.lg, paddingBottom: space.xxxl, gap: space.sm }}
                    ListHeaderComponent={
                        <View style={{ gap: space.sm, marginBottom: space.md }}>
                            <Text style={[t.eyebrow, { color: c.textFaint }]}>
                                {venue ?? 'Wine list'} · {items.length} wines
                            </Text>
                            {pairing?.note ? (
                                <Text style={[t.small, { color: c.textDim }]}>{pairing.note}</Text>
                            ) : null}
                            {pairing?.value_pick ? (
                                <View
                                    style={{
                                        backgroundColor: c.accentSurface,
                                        borderRadius: radius.md,
                                        padding: space.md,
                                        gap: 4,
                                    }}
                                >
                                    <Text style={[t.eyebrow, { color: c.accent }]}>Best value</Text>
                                    <Text style={[t.bodyStrong, { color: c.text }]}>
                                        {pairing.value_pick.item.as_printed}
                                    </Text>
                                    <Text style={[t.small, { color: c.textDim }]}>
                                        {pairing.value_pick.reason}
                                    </Text>
                                </View>
                            ) : null}
                        </View>
                    }
                    renderItem={({ item }) => (
                        <WineListRow item={item} pick={pickFor(item.index)} />
                    )}
                />

                {/* Dish bar — pinned, because the whole point is asking while seated. */}
                <View
                    style={[
                        styles.dishBar,
                        elevation.sheet,
                        {
                            backgroundColor: c.surface,
                            borderTopColor: c.border,
                            padding: space.md,
                            gap: space.sm,
                        },
                    ]}
                >
                    <TextInput
                        value={dish}
                        onChangeText={setDish}
                        placeholder="What are you eating?"
                        placeholderTextColor={c.textFaint}
                        returnKeyType="search"
                        onSubmitEditing={runPairing}
                        style={[
                            t.body,
                            {
                                flex: 1,
                                color: c.text,
                                backgroundColor: c.bgSunken,
                                borderRadius: radius.md,
                                paddingHorizontal: space.md,
                                paddingVertical: space.md,
                            },
                        ]}
                    />
                    <Pressable
                        onPress={runPairing}
                        disabled={!dish.trim() || pairingLoading}
                        style={({ pressed }) => [
                            styles.pairBtn,
                            {
                                backgroundColor: dish.trim() ? c.accent : c.surfaceRaised,
                                borderRadius: radius.md,
                                paddingHorizontal: space.lg,
                                opacity: pressed ? 0.85 : 1,
                            },
                        ]}
                    >
                        {pairingLoading ? (
                            <ActivityIndicator color={c.accentText} size="small" />
                        ) : (
                            <Text style={[t.bodyStrong, { color: dish.trim() ? c.accentText : c.textFaint }]}>
                                Pair
                            </Text>
                        )}
                    </Pressable>
                </View>
            </KeyboardAvoidingView>
        </SafeAreaView>
    );
}

// ---------------------------------------------------------------------------
// Row
// ---------------------------------------------------------------------------

function WineListRow({ item, pick }: { item: ListItem; pick: any }) {
    const { c, t, space, radius, palette } = useTheme();

    const price = item.bottle_price ?? item.glass_price;
    const priceLabel = price
        ? `${item.bottle_price ? '' : 'glass '}$${Math.round(price)}`
        : null;

    return (
        <View
            style={{
                backgroundColor: c.surface,
                borderRadius: radius.lg,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: pick ? c.accent : c.border,
                padding: space.md,
                gap: space.sm,
                flexDirection: 'row',
            }}
        >
            <WineImage
                path={item.match?.image_url}
                name={item.name}
                winery={item.producer ?? item.match?.winery}
                type={item.type ?? item.match?.type}
                width={44}
                height={58}
            />

            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                {pick ? (
                    <Text style={[t.eyebrow, { color: c.accent }]}>
                        {pick.rank === 1 ? 'Best with your dish' : `Alternative ${pick.rank}`}
                        {pick.confidence === 'low' ? ' · unsure' : ''}
                    </Text>
                ) : item.section ? (
                    <Text style={[t.eyebrow, { color: c.textFaint }]} numberOfLines={1}>
                        {item.section}
                    </Text>
                ) : null}

                <View style={styles.rowTop}>
                    <Text style={[t.wineName, { color: c.text, flex: 1 }]} numberOfLines={2}>
                        {item.producer ?? item.name ?? item.as_printed}
                    </Text>
                    {priceLabel && (
                        <Text style={[t.data, { color: c.textDim }]}>{priceLabel}</Text>
                    )}
                </View>

                {item.producer && item.name ? (
                    <Text style={[t.small, { color: c.textDim }]} numberOfLines={1}>
                        {item.name}
                        {item.vintage ? ` · ${item.vintage}` : ''}
                    </Text>
                ) : null}

                {pick ? (
                    <Text style={[t.small, { color: c.text, marginTop: 2 }]}>{pick.reason}</Text>
                ) : item.blurb ? (
                    <Text style={[t.small, { color: c.textDim, marginTop: 2 }]}>{item.blurb}</Text>
                ) : null}

                <View style={[styles.chips, { marginTop: 4 }]}>
                    {item.in_your_cellar && (
                        <Chip label="In your cellar" color={palette.rimPeak} />
                    )}
                    {item.you_have_tried && !item.in_your_cellar && (
                        <Chip label="You've had this" color={c.textDim} />
                    )}
                    {item.markup_x && item.markup_x <= 2.2 && (
                        <Chip label={`${item.markup_x}× retail`} color={c.accent} />
                    )}
                    {item.match && item.match.confidence < 0.4 && (
                        <Chip label="Uncertain match" color={c.textFaint} />
                    )}
                </View>
            </View>
        </View>
    );
}

function Chip({ label, color }: { label: string; color: string }) {
    const { t, radius } = useTheme();
    return (
        <View
            style={{
                borderRadius: radius.sm,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: color,
                paddingHorizontal: 6,
                paddingVertical: 2,
            }}
        >
            <Text style={[t.eyebrow, { color, fontSize: 9 }]}>{label}</Text>
        </View>
    );
}

const styles = StyleSheet.create({
    fill: { flex: 1 },
    empty: { flex: 1, justifyContent: 'center' },
    scanning: { flexDirection: 'row', alignItems: 'center' },
    btn: { alignItems: 'center' },
    dishBar: {
        flexDirection: 'row',
        alignItems: 'center',
        borderTopWidth: StyleSheet.hairlineWidth,
    },
    pairBtn: { justifyContent: 'center', alignItems: 'center', alignSelf: 'stretch' },
    rowTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
});