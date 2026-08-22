import React, { useState, useCallback, useRef, useMemo } from 'react';
import {
    View,
    Text,
    ScrollView,
    StyleSheet,
    TextInput,
    Pressable,
    Alert,
    ActivityIndicator,
    KeyboardAvoidingView,
    Platform,
    Modal,
    FlatList,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';

import { api } from '../services/api';
import { maybePromptForPush } from '../services/notifications';
import { useTheme } from '../theme/ThemeProvider';
import { WineImage } from '../components/WineImage';
import {
    Screen,
    Section,
    Field,
    ChipRow,
    Chip,
    PrimaryButton,
    GhostButton,
    EmptyState,
    useTypeAccent,
} from '../components/ui';
import type { RootStackParamList } from '../types';

type NavigationProp = NativeStackNavigationProp<RootStackParamList>;
type Styles = ReturnType<typeof makeStyles>;

const WINE_TYPES = ['Red', 'White', 'Rosé', 'Sparkling', 'Dessert', 'Fortified'];

interface CatalogWine {
    id: number;
    wine_id: number | null;
    name: string;
    winery: string;
    region: string;
    country: string;
    grapes: string;
    vintage: number | null;
    type: string;
    style: string;
    image_url: string;
    rating: number | null;
    price: number | null;
}

interface AIParseResult {
    ai_parsed: {
        name: string; winery: string; vintage: string; grapes: string;
        region: string; country: string; type: string; style: string;
    };
    image_path: string | null;
    catalog_matches: CatalogWine[];
}

type EntryMode = 'manual' | 'search' | 'camera';

export function AddBottleScreen() {
    const navigation = useNavigation<NavigationProp>();
    const queryClient = useQueryClient();
    const searchDebounceRef = useRef<ReturnType<typeof setTimeout>>();

    const theme = useTheme();
    const { c, t, space } = theme;
    const styles = useMemo(() => makeStyles(theme), [theme]);

    const [entryMode, setEntryMode] = useState<EntryMode>('manual');

    // Form state
    const [name, setName] = useState('');
    const [winery, setWinery] = useState('');
    const [vintage, setVintage] = useState('');
    const [region, setRegion] = useState('');
    const [country, setCountry] = useState('');
    const [grapes, setGrapes] = useState('');
    const [type, setType] = useState('');
    const [pricePaid, setPricePaid] = useState('');
    const [quantity, setQuantity] = useState('1');
    const [catalogWineId, setCatalogWineId] = useState<number | null>(null);
    const [imageUrl, setImageUrl] = useState('');

    // Structured location. Captured inline rather than through LocationPicker,
    // because there's no bottle id to write against until the save succeeds.
    const [locZone, setLocZone] = useState('');
    const [locRack, setLocRack] = useState('');
    const [locShelf, setLocShelf] = useState('');

    // Search state
    const [searchQuery, setSearchQuery] = useState('');
    const [searchResults, setSearchResults] = useState<CatalogWine[]>([]);
    const [isSearching, setIsSearching] = useState(false);
    const [showSearchResults, setShowSearchResults] = useState(false);

    // Scan state
    const [selectedImage, setSelectedImage] = useState<string | null>(null);
    const [isAnalyzing, setIsAnalyzing] = useState(false);
    const [aiMatches, setAiMatches] = useState<CatalogWine[]>([]);
    const [showAiResults, setShowAiResults] = useState(false);

    // -----------------------------------------------------------------------
    // Save
    // -----------------------------------------------------------------------
    const addMutation = useMutation({
        mutationFn: () =>
            api.addBottle({
                name: name.trim(),
                winery: winery.trim(),
                vintage: vintage ? parseInt(vintage, 10) : undefined,
                region: region.trim(),
                country: country.trim(),
                grapes: grapes.trim(),
                type,
                price_paid: pricePaid ? parseFloat(pricePaid) : undefined,
                // Display string for the web app, which reads bottles.location.
                location: [
                    locZone.trim() || null,
                    locRack.trim() ? `Rack ${locRack.trim()}` : null,
                    locShelf.trim() ? `Shelf ${locShelf.trim()}` : null,
                ].filter(Boolean).join(' · '),
                loc_zone: locZone.trim() || undefined,
                loc_rack: locRack.trim() || undefined,
                loc_shelf: locShelf.trim() || undefined,
                quantity: parseInt(quantity, 10) || 1,
                wine_id: catalogWineId || undefined,
                image_url: imageUrl || undefined,
            }),
        onSuccess: (data) => {
            queryClient.invalidateQueries({ queryKey: ['inventory'] });
            queryClient.invalidateQueries({ queryKey: ['cellar-map'] });

            // The endpoint either creates a row or increments an existing one.
            // `added` is how many bottles this request contributed either way.
            const added = data.added ?? parseInt(quantity, 10) ?? 1;
            const merged = data.action === 'incremented';

            Alert.alert(
                'Added to your cellar',
                merged
                    ? `You now have ${data.quantity} of these.`
                    : added > 1
                        ? `${added} bottles saved.`
                        : `${name.trim()} is in your cellar.`,
                [{
                    text: 'Done',
                    onPress: () => {
                        navigation.goBack();
                        // After the Alert is dismissed, never during it — two
                        // stacked modals on iOS and the permission dialog loses
                        // the race. Self-guards, so it only ever asks once.
                        maybePromptForPush();
                    },
                }]
            );
        },
        onError: (error) => {
            Alert.alert('Error', error instanceof Error ? error.message : 'Failed to add bottle');
        },
    });

    const handleSave = useCallback(() => {
        if (!name.trim()) {
            Alert.alert('Required', 'Please enter a wine name.');
            return;
        }
        addMutation.mutate();
    }, [name, addMutation]);

    // -----------------------------------------------------------------------
    // Catalog
    // -----------------------------------------------------------------------
    const prefillFromCatalog = useCallback((wine: CatalogWine) => {
        setName(wine.name || '');
        setWinery(wine.winery || '');
        setVintage(wine.vintage ? String(wine.vintage) : '');
        setRegion(wine.region || '');
        setCountry(wine.country || '');
        setGrapes(wine.grapes || '');
        setType(wine.type || '');
        setCatalogWineId(wine.id);
        setImageUrl(wine.image_url || '');
        setShowSearchResults(false);
        setShowAiResults(false);
        setEntryMode('manual');
    }, []);

    const searchCatalog = useCallback(async (query: string) => {
        if (query.trim().length < 2) {
            setSearchResults([]);
            return;
        }
        setIsSearching(true);
        try {
            const response = await api.searchCatalog(query.trim());
            setSearchResults(response.wines || []);
            setShowSearchResults(true);
        } catch (error) {
            console.error('Search error:', error);
            setSearchResults([]);
        } finally {
            setIsSearching(false);
        }
    }, []);

    const handleSearchChange = useCallback((text: string) => {
        setSearchQuery(text);
        if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
        searchDebounceRef.current = setTimeout(() => searchCatalog(text), 300);
    }, [searchCatalog]);

    // -----------------------------------------------------------------------
    // Label scan
    // -----------------------------------------------------------------------

    /** iPhone HEIC has to become JPEG before the Vision endpoint will read it. */
    const convertImageToJpeg = async (uri: string): Promise<string> => {
        const result = await ImageManipulator.manipulateAsync(
            uri,
            [{ resize: { width: 1200 } }],
            { compress: 0.8, format: ImageManipulator.SaveFormat.JPEG, base64: true }
        );
        return result.base64 || '';
    };

    const analyzeImage = useCallback(async (base64: string) => {
        setShowAiResults(false);
        try {
            const response: AIParseResult = await api.analyzeLabel(
                `data:image/jpeg;base64,${base64}`
            );

            const ai = response.ai_parsed;
            setName(ai.name || '');
            setWinery(ai.winery || '');
            setVintage(ai.vintage || '');
            setRegion(ai.region || '');
            setCountry(ai.country || '');
            setGrapes(ai.grapes || '');
            setType(ai.type || '');
            if (response.image_path) setImageUrl(response.image_path);

            if (response.catalog_matches?.length) {
                setAiMatches(response.catalog_matches);
                setShowAiResults(true);
            } else {
                setEntryMode('manual');
            }
        } catch (error) {
            console.error('Analysis error:', error);
            Alert.alert(
                'Couldn\u2019t read that label',
                'Try filling the frame with the label and holding steady, or enter it by hand.'
            );
            setEntryMode('manual');
        } finally {
            setIsAnalyzing(false);
        }
    }, []);

    const runCapture = useCallback(async (uri: string) => {
        setSelectedImage(uri);
        setIsAnalyzing(true);
        try {
            await analyzeImage(await convertImageToJpeg(uri));
        } catch {
            Alert.alert('Error', 'Failed to process that image.');
            setIsAnalyzing(false);
        }
    }, [analyzeImage]);

    const takePhoto = useCallback(async () => {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
            Alert.alert('Camera access needed', 'Allow camera access to scan a label.');
            return;
        }
        const result = await ImagePicker.launchCameraAsync({ quality: 0.8 });
        if (!result.canceled && result.assets[0]) runCapture(result.assets[0].uri);
    }, [runCapture]);

    const pickImage = useCallback(async () => {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
            Alert.alert('Photo access needed', 'Allow photo access to choose a label image.');
            return;
        }
        const result = await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ImagePicker.MediaTypeOptions.Images,
            quality: 0.8,
        });
        if (!result.canceled && result.assets[0]) runCapture(result.assets[0].uri);
    }, [runCapture]);

    // -----------------------------------------------------------------------
    // Render
    // -----------------------------------------------------------------------

    const renderCatalogRow = useCallback(({ item }: { item: CatalogWine }) => (
        <CatalogRow item={item} styles={styles} onPress={() => prefillFromCatalog(item)} />
    ), [prefillFromCatalog, styles]);

    return (
        <Screen>
            <KeyboardAvoidingView
                style={styles.fill}
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            >
                {/* ---- Header ---- */}
                <View style={styles.header}>
                    <Pressable onPress={() => navigation.goBack()} hitSlop={10}>
                        <Ionicons name="close" size={26} color={c.text} />
                    </Pressable>
                    <Text style={[t.title, { color: c.text }]}>Add bottle</Text>
                    <View style={{ width: 26 }} />
                </View>

                {/* ---- Mode selector ---- */}
                <View style={styles.modeRow}>
                    <ModeButton
                        icon="create-outline" label="Manual" styles={styles}
                        active={entryMode === 'manual'} onPress={() => setEntryMode('manual')}
                    />
                    <ModeButton
                        icon="search-outline" label="Search" styles={styles}
                        active={entryMode === 'search'} onPress={() => setEntryMode('search')}
                    />
                    <ModeButton
                        icon="camera-outline" label="Scan" styles={styles}
                        active={entryMode === 'camera'} onPress={() => setEntryMode('camera')}
                    />
                </View>

                {/* ---- Manual ---- */}
                {entryMode === 'manual' && (
                    <ScrollView
                        contentContainerStyle={{ paddingBottom: space.xxxl }}
                        showsVerticalScrollIndicator={false}
                        keyboardShouldPersistTaps="handled"
                    >
                        {catalogWineId && (
                            <View style={[styles.linkedBar, { marginHorizontal: space.lg, marginTop: space.md }]}>
                                <Ionicons name="link-outline" size={16} color={c.accent} />
                                <Text style={[t.small, { flex: 1, color: c.accent }]}>
                                    Linked to the catalog
                                </Text>
                                <Pressable onPress={() => setCatalogWineId(null)} hitSlop={8}>
                                    <Ionicons name="close-circle" size={18} color={c.textFaint} />
                                </Pressable>
                            </View>
                        )}

                        <Section label="Wine details">
                            <View style={{ gap: space.md }}>
                                <Field
                                    label="Name *" value={name} onChangeText={setName}
                                    placeholder="e.g. Opus One"
                                />
                                <Field
                                    label="Winery" value={winery} onChangeText={setWinery}
                                    placeholder="e.g. Opus One Winery"
                                />

                                <View style={styles.row}>
                                    <Field
                                        label="Vintage" value={vintage} onChangeText={setVintage}
                                        placeholder="2019" keyboardType="numeric" maxLength={4}
                                        mono containerStyle={{ flex: 1 }}
                                    />
                                    <Field
                                        label="Quantity" value={quantity} onChangeText={setQuantity}
                                        placeholder="1" keyboardType="numeric" maxLength={2}
                                        mono containerStyle={{ flex: 1 }}
                                    />
                                </View>

                                <View style={{ gap: 6 }}>
                                    <Text style={[t.eyebrow, { color: c.textFaint }]}>Type</Text>
                                    <ChipRow
                                        options={WINE_TYPES.map((w) => ({ value: w, label: w }))}
                                        selected={type || null}
                                        onSelect={(v) => setType((v as string) ?? '')}
                                        allowDeselect
                                    />
                                </View>

                                <Field
                                    label="Grapes" value={grapes} onChangeText={setGrapes}
                                    placeholder="Cabernet Sauvignon, Merlot"
                                />
                            </View>
                        </Section>

                        <Section label="Origin">
                            <View style={{ gap: space.md }}>
                                <Field label="Region" value={region} onChangeText={setRegion}
                                       placeholder="Napa Valley" />
                                <Field label="Country" value={country} onChangeText={setCountry}
                                       placeholder="USA" />
                            </View>
                        </Section>

                        <Section label="Your collection">
                            <View style={{ gap: space.md }}>
                                <Field
                                    label="Price paid" value={pricePaid} onChangeText={setPricePaid}
                                    placeholder="0.00" keyboardType="decimal-pad" mono
                                />

                                {/* Structured from the start. Filling these here
                                    is the difference between a cellar you can
                                    walk and a list you have to hunt through. */}
                                <View style={styles.row}>
                                    <Field
                                        label="Zone" value={locZone} onChangeText={setLocZone}
                                        placeholder="Cellar" containerStyle={{ flex: 1.6 }}
                                    />
                                    <Field
                                        label="Rack" value={locRack} onChangeText={setLocRack}
                                        placeholder="A" autoCapitalize="characters"
                                        mono containerStyle={{ flex: 1 }}
                                    />
                                    <Field
                                        label="Shelf" value={locShelf} onChangeText={setLocShelf}
                                        placeholder="3" keyboardType="number-pad"
                                        mono containerStyle={{ flex: 1 }}
                                    />
                                </View>
                            </View>
                        </Section>

                        <View style={{ paddingHorizontal: space.lg, paddingTop: space.xl }}>
                            <PrimaryButton
                                label="Add to cellar"
                                onPress={handleSave}
                                loading={addMutation.isPending}
                            />
                        </View>
                    </ScrollView>
                )}

                {/* ---- Search ---- */}
                {entryMode === 'search' && (
                    <View style={styles.fill}>
                        <View style={{ padding: space.lg, gap: space.md }}>
                            <View style={styles.searchField}>
                                <Ionicons name="search" size={18} color={c.textFaint} />
                                <TextInput
                                    style={[t.body, styles.searchInput, { color: c.text }]}
                                    value={searchQuery}
                                    onChangeText={handleSearchChange}
                                    placeholder="Name, winery, or region…"
                                    placeholderTextColor={c.textFaint}
                                    autoFocus
                                    autoCorrect={false}
                                />
                                {isSearching && <ActivityIndicator size="small" color={c.accent} />}
                            </View>
                        </View>

                        {showSearchResults && searchResults.length > 0 && (
                            <FlatList
                                data={searchResults}
                                renderItem={renderCatalogRow}
                                keyExtractor={(item) => String(item.id)}
                                contentContainerStyle={{ paddingHorizontal: space.lg, gap: space.sm }}
                                keyboardShouldPersistTaps="handled"
                            />
                        )}

                        {showSearchResults && searchResults.length === 0 &&
                            searchQuery.length >= 2 && !isSearching && (
                                <EmptyState
                                    icon="search-outline"
                                    title="No matches"
                                    message="Nothing in the catalog matches that."
                                    actionLabel="Enter it by hand"
                                    onAction={() => setEntryMode('manual')}
                                />
                            )}
                    </View>
                )}

                {/* ---- Scan ---- */}
                {entryMode === 'camera' && (
                    <View style={[styles.fill, { padding: space.lg, gap: space.lg }]}>
                        {selectedImage ? (
                            <View style={styles.preview}>
                                <Image
                                    source={{ uri: selectedImage }}
                                    style={StyleSheet.absoluteFill}
                                    contentFit="cover"
                                />
                                {isAnalyzing && (
                                    <View style={styles.analyzing}>
                                        <ActivityIndicator size="large" color={c.accentText} />
                                        <Text style={[t.eyebrow, { color: c.accentText }]}>
                                            Reading the label
                                        </Text>
                                    </View>
                                )}
                            </View>
                        ) : (
                            <View style={styles.scanPlaceholder}>
                                <Ionicons name="scan-outline" size={40} color={c.textFaint} />
                                <Text style={[t.title, { color: c.text, textAlign: 'center' }]}>
                                    Photograph the label
                                </Text>
                                <Text style={[t.body, { color: c.textDim, textAlign: 'center' }]}>
                                    We'll read the producer, vintage, and region, then match it
                                    against the catalog.
                                </Text>
                            </View>
                        )}

                        <View style={{ gap: space.sm }}>
                            <PrimaryButton label="Take photo" onPress={takePhoto} />
                            <GhostButton label="Choose from library" icon="images-outline" onPress={pickImage} />
                        </View>
                    </View>
                )}

                {/* ---- Catalog matches from a scan ---- */}
                <Modal visible={showAiResults} animationType="slide" transparent>
                    <Pressable
                        style={[StyleSheet.absoluteFill, { backgroundColor: c.overlay }]}
                        onPress={() => { setShowAiResults(false); setEntryMode('manual'); }}
                    />
                    <View style={styles.sheetWrap}>
                        <View style={styles.sheet}>
                            <View style={{ gap: 2, marginBottom: space.md }}>
                                <Text style={[t.eyebrow, { color: c.accent }]}>Catalog matches</Text>
                                <Text style={[t.title, { color: c.text }]}>Is it one of these?</Text>
                                <Text style={[t.small, { color: c.textDim }]}>
                                    Linking gives you tasting notes and a drink window.
                                </Text>
                            </View>

                            <FlatList
                                data={aiMatches}
                                renderItem={renderCatalogRow}
                                keyExtractor={(item) => String(item.id)}
                                style={{ maxHeight: 320 }}
                                contentContainerStyle={{ gap: space.sm }}
                            />

                            <GhostButton
                                label="None of these — use what was scanned"
                                onPress={() => { setShowAiResults(false); setEntryMode('manual'); }}
                                style={{ marginTop: space.md }}
                            />
                        </View>
                    </View>
                </Modal>
            </KeyboardAvoidingView>
        </Screen>
    );
}

// ---------------------------------------------------------------------------

function ModeButton({
                        icon, label, active, onPress, styles,
                    }: {
    icon: keyof typeof Ionicons.glyphMap;
    label: string;
    active: boolean;
    onPress: () => void;
    styles: Styles;
}) {
    const { c, t } = useTheme();
    return (
        <Pressable
            onPress={onPress}
            style={({ pressed }) => [
                styles.modeButton,
                active && { backgroundColor: c.accentSurface, borderColor: c.accent },
                { opacity: pressed ? 0.75 : 1 },
            ]}
        >
            <Ionicons name={icon} size={18} color={active ? c.accent : c.textDim} />
            <Text style={[t.eyebrow, { color: active ? c.accent : c.textDim }]}>{label}</Text>
        </Pressable>
    );
}

function CatalogRow({
                        item, styles, onPress,
                    }: {
    item: CatalogWine;
    styles: Styles;
    onPress: () => void;
}) {
    const { c, t } = useTheme();
    const accent = useTypeAccent(item.type);
    const place = item.region && item.region.length < 60 ? item.region : item.country;

    return (
        <Pressable
            onPress={onPress}
            style={({ pressed }) => [styles.catalogRow, { opacity: pressed ? 0.8 : 1 }]}
        >
            <View style={[styles.cardEdge, { backgroundColor: accent }]} />
            <WineImage
                path={item.image_url}
                name={item.name}
                winery={item.winery}
                type={item.type}
                width={40}
                height={54}
                style={{ marginLeft: 2 }}
            />
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                {item.winery ? (
                    <Text style={[t.eyebrow, { color: c.textFaint }]} numberOfLines={1}>
                        {item.winery}
                    </Text>
                ) : null}
                <Text style={[t.wineName, { color: c.text, fontSize: 16 }]} numberOfLines={2}>
                    {item.name}
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2 }}>
                    {item.vintage ? (
                        <Text style={[t.data, { color: c.textDim }]}>{item.vintage}</Text>
                    ) : null}
                    {place ? (
                        <Text style={[t.small, { color: c.textDim, flexShrink: 1 }]} numberOfLines={1}>
                            {place}
                        </Text>
                    ) : null}
                </View>
            </View>
            <Ionicons name="chevron-forward" size={18} color={c.textFaint} />
        </Pressable>
    );
}

function makeStyles({ c, space, radius, elevation }: ReturnType<typeof useTheme>) {
    return StyleSheet.create({
        fill: { flex: 1 },
        header: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingHorizontal: space.lg,
            paddingVertical: space.md,
        },
        modeRow: {
            flexDirection: 'row',
            gap: space.sm,
            paddingHorizontal: space.lg,
            paddingBottom: space.md,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: c.border,
        },
        modeButton: {
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            paddingVertical: space.md,
            borderRadius: radius.md,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: c.border,
            backgroundColor: c.surface,
        },
        row: { flexDirection: 'row', gap: space.sm },
        linkedBar: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.sm,
            backgroundColor: c.accentSurface,
            borderRadius: radius.md,
            padding: space.md,
        },
        searchField: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.sm,
            backgroundColor: c.bgSunken,
            borderRadius: radius.md,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: c.border,
            paddingHorizontal: space.md,
            minHeight: 48,
        },
        searchInput: { flex: 1, paddingVertical: space.md },
        cardEdge: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 3 },
        catalogRow: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.md,
            backgroundColor: c.surface,
            borderRadius: radius.lg,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: c.border,
            padding: space.md,
            overflow: 'hidden',
        },
        preview: {
            flex: 1,
            borderRadius: radius.lg,
            overflow: 'hidden',
            backgroundColor: c.surface,
        },
        analyzing: {
            ...StyleSheet.absoluteFillObject,
            backgroundColor: c.overlay,
            alignItems: 'center',
            justifyContent: 'center',
            gap: space.md,
        },
        scanPlaceholder: {
            flex: 1,
            alignItems: 'center',
            justifyContent: 'center',
            gap: space.sm,
            paddingHorizontal: space.xl,
            backgroundColor: c.surface,
            borderRadius: radius.lg,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: c.border,
        },
        sheetWrap: { flex: 1, justifyContent: 'flex-end' },
        sheet: {
            backgroundColor: c.surface,
            borderTopLeftRadius: radius.xl,
            borderTopRightRadius: radius.xl,
            padding: space.lg,
            maxHeight: '82%',
            ...elevation.sheet,
        },
    });
}