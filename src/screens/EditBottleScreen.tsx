import React, { useState, useCallback, useEffect, useMemo } from 'react';
import {
    View,
    Text,
    ScrollView,
    StyleSheet,
    Pressable,
    Alert,
    ActivityIndicator,
    KeyboardAvoidingView,
    Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RouteProp } from '@react-navigation/native';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import { api } from '../services/api';
import { useTheme } from '../theme/ThemeProvider';
import { MaturityBar } from '../components/MaturityBar';
import { LocationPicker } from '../components/LocationPicker';
import { Screen, Section, Field, ChipRow, LoadingState } from '../components/ui';
import type { RootStackParamList } from '../types';

type NavigationProp = NativeStackNavigationProp<RootStackParamList>;
type RouteProps = RouteProp<RootStackParamList, 'EditBottle'>;

const WINE_TYPES = ['Red', 'White', 'Rosé', 'Sparkling', 'Dessert', 'Fortified'];

export function EditBottleScreen() {
    const navigation = useNavigation<NavigationProp>();
    const route = useRoute<RouteProps>();
    const queryClient = useQueryClient();
    const { bottleId } = route.params;

    const theme = useTheme();
    const { c, t, space } = theme;
    const styles = useMemo(() => makeStyles(theme), [theme]);

    const [name, setName] = useState('');
    const [winery, setWinery] = useState('');
    const [vintage, setVintage] = useState('');
    const [region, setRegion] = useState('');
    const [country, setCountry] = useState('');
    const [grapes, setGrapes] = useState('');
    const [type, setType] = useState('');
    const [style, setStyle] = useState('');
    const [pricePaid, setPricePaid] = useState('');
    const [myRating, setMyRating] = useState('');
    const [myReview, setMyReview] = useState('');
    const [drinkFrom, setDrinkFrom] = useState('');
    const [drinkTo, setDrinkTo] = useState('');
    const [pickerOpen, setPickerOpen] = useState(false);

    const { data: bottle, isLoading: isLoadingBottle } = useQuery({
        queryKey: ['bottle', bottleId],
        queryFn: () => api.getBottle(bottleId),
    });

    useEffect(() => {
        if (!bottle) return;
        setName(bottle.name || '');
        setWinery(bottle.winery || '');
        setVintage(bottle.vintage ? String(bottle.vintage) : '');
        setRegion(bottle.region || '');
        setCountry(bottle.country || '');
        setGrapes(bottle.grapes || '');
        setType(bottle.type || '');
        setStyle(bottle.style || '');
        setPricePaid(bottle.price_paid !== null ? String(bottle.price_paid) : '');
        setMyRating(bottle.my_rating !== null ? String(bottle.my_rating) : '');
        setMyReview(bottle.my_review || '');
        setDrinkFrom(bottle.drink_from || '');
        setDrinkTo(bottle.drink_to || '');
    }, [bottle]);

    const updateMutation = useMutation({
        mutationFn: (updates: Record<string, any>) => api.updateBottle(bottleId, updates),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['bottle', bottleId] });
            queryClient.invalidateQueries({ queryKey: ['inventory'] });
            // Editing a drink window changes what the alert cron will fire on.
            queryClient.invalidateQueries({ queryKey: ['alerts'] });
            navigation.goBack();
        },
        onError: (error) => {
            Alert.alert('Error', error instanceof Error ? error.message : 'Failed to update bottle');
        },
    });

    const handleSave = useCallback(() => {
        if (!name.trim()) {
            Alert.alert('Required', 'Please enter a wine name.');
            return;
        }

        updateMutation.mutate({
            name: name.trim(),
            winery: winery.trim(),
            vintage: vintage ? parseInt(vintage, 10) : null,
            region: region.trim(),
            country: country.trim(),
            grapes: grapes.trim(),
            type,
            style: style.trim(),
            price_paid: pricePaid ? parseFloat(pricePaid) : null,
            my_rating: myRating ? parseFloat(myRating) : null,
            my_review: myReview.trim(),
            drink_from: drinkFrom.trim() || null,
            drink_to: drinkTo.trim() || null,
            // location is written by the picker, not this form
        });
    }, [
        name, winery, vintage, region, country, grapes, type, style,
        pricePaid, myRating, myReview, drinkFrom, drinkTo, updateMutation,
    ]);

    if (isLoadingBottle) {
        return (
            <Screen>
                <LoadingState message="Loading bottle…" />
            </Screen>
        );
    }

    const locationDisplay =
        [bottle?.loc_rack, bottle?.loc_shelf, bottle?.loc_bin].filter(Boolean).join(' · ') ||
        bottle?.loc_zone ||
        bottle?.location ||
        '';

    return (
        <Screen>
            <KeyboardAvoidingView
                style={styles.fill}
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            >
                <View style={styles.header}>
                    <Pressable onPress={() => navigation.goBack()} hitSlop={10}>
                        <Ionicons name="close" size={26} color={c.text} />
                    </Pressable>
                    <Text style={[t.title, { color: c.text }]}>Edit bottle</Text>
                    <Pressable onPress={handleSave} disabled={updateMutation.isPending} hitSlop={10}>
                        {updateMutation.isPending ? (
                            <ActivityIndicator color={c.accent} />
                        ) : (
                            <Text style={[t.bodyStrong, { color: c.accent }]}>Save</Text>
                        )}
                    </Pressable>
                </View>

                <ScrollView
                    contentContainerStyle={{ paddingBottom: space.xxxl }}
                    showsVerticalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                >
                    {/* ---- Wine ---- */}
                    <Section label="Wine details">
                        <View style={{ gap: space.md }}>
                            <Field
                                label="Name *"
                                value={name}
                                onChangeText={setName}
                                placeholder="e.g. Opus One"
                                editable={!updateMutation.isPending}
                            />
                            <Field
                                label="Winery"
                                value={winery}
                                onChangeText={setWinery}
                                placeholder="e.g. Opus One Winery"
                                editable={!updateMutation.isPending}
                            />

                            <View style={styles.row}>
                                <Field
                                    label="Vintage"
                                    value={vintage}
                                    onChangeText={setVintage}
                                    placeholder="2019"
                                    keyboardType="numeric"
                                    maxLength={4}
                                    mono
                                    containerStyle={{ flex: 1 }}
                                    editable={!updateMutation.isPending}
                                />
                                <Field
                                    label="Style"
                                    value={style}
                                    onChangeText={setStyle}
                                    placeholder="Full-bodied"
                                    containerStyle={{ flex: 1.4 }}
                                    editable={!updateMutation.isPending}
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
                                label="Grapes"
                                value={grapes}
                                onChangeText={setGrapes}
                                placeholder="Cabernet Sauvignon, Merlot"
                                editable={!updateMutation.isPending}
                            />
                        </View>
                    </Section>

                    {/* ---- Origin ---- */}
                    <Section label="Origin">
                        <View style={{ gap: space.md }}>
                            <Field
                                label="Region"
                                value={region}
                                onChangeText={setRegion}
                                placeholder="Napa Valley"
                                editable={!updateMutation.isPending}
                            />
                            <Field
                                label="Country"
                                value={country}
                                onChangeText={setCountry}
                                placeholder="USA"
                                editable={!updateMutation.isPending}
                            />
                        </View>
                    </Section>

                    {/* ---- Yours ---- */}
                    <Section label="Your collection">
                        <View style={{ gap: space.md }}>
                            <View style={styles.row}>
                                <Field
                                    label="Price paid"
                                    value={pricePaid}
                                    onChangeText={setPricePaid}
                                    placeholder="0.00"
                                    keyboardType="decimal-pad"
                                    mono
                                    containerStyle={{ flex: 1 }}
                                    editable={!updateMutation.isPending}
                                />
                                <Field
                                    label="My rating"
                                    hint="0–5"
                                    value={myRating}
                                    onChangeText={setMyRating}
                                    placeholder="4.5"
                                    keyboardType="decimal-pad"
                                    mono
                                    containerStyle={{ flex: 1 }}
                                    editable={!updateMutation.isPending}
                                />
                            </View>

                            {/* Structured location, not free text. Opens the picker,
                                which writes both loc_* and the display string the
                                web app reads. */}
                            <Pressable onPress={() => setPickerOpen(true)}>
                                <View pointerEvents="none">
                                    <Field
                                        label="Location"
                                        value={locationDisplay}
                                        placeholder="Tap to set rack and shelf"
                                        editable={false}
                                        mono
                                    />
                                </View>
                            </Pressable>

                            <Field
                                label="My notes"
                                value={myReview}
                                onChangeText={setMyReview}
                                placeholder="What did you think?"
                                multiline
                                style={{ minHeight: 100, textAlignVertical: 'top' }}
                                editable={!updateMutation.isPending}
                            />
                        </View>
                    </Section>

                    {/* ---- Drink window ----
                        Live preview: the maturity bar updates as you type, so it's
                        obvious what the dates will mean before you save. These are
                        also the values the push cron prefers over AI estimates. */}
                    <Section label="Drink window">
                        <View style={{ gap: space.md }}>
                            <View style={styles.row}>
                                <Field
                                    label="From"
                                    value={drinkFrom}
                                    onChangeText={setDrinkFrom}
                                    placeholder="2024"
                                    mono
                                    containerStyle={{ flex: 1 }}
                                    editable={!updateMutation.isPending}
                                />
                                <Field
                                    label="To"
                                    value={drinkTo}
                                    onChangeText={setDrinkTo}
                                    placeholder="2034"
                                    mono
                                    containerStyle={{ flex: 1 }}
                                    editable={!updateMutation.isPending}
                                />
                            </View>

                            <MaturityBar
                                drinkFrom={normalizeYear(drinkFrom)}
                                drinkTo={normalizeYear(drinkTo)}
                                variant="full"
                            />

                            <Text style={[t.caption, { color: c.textFaint }]}>
                                Your dates override our cellaring estimate, and drive when you
                                get a notification.
                            </Text>
                        </View>
                    </Section>
                </ScrollView>
            </KeyboardAvoidingView>

            <LocationPicker
                visible={pickerOpen}
                onClose={() => setPickerOpen(false)}
                bottleId={bottleId}
                bottleLabel={[vintage, name].filter(Boolean).join(' ')}
                initial={{
                    zone: bottle?.loc_zone,
                    rack: bottle?.loc_rack,
                    shelf: bottle?.loc_shelf,
                    bin: bottle?.loc_bin,
                }}
            />
        </Screen>
    );
}

/** "2024" is what people type; Date needs something it can parse. */
function normalizeYear(v: string): string | null {
    const s = v.trim();
    if (!s) return null;
    return /^\d{4}$/.test(s) ? `${s}-01-01` : s;
}

function makeStyles({ c, space }: ReturnType<typeof useTheme>) {
    return StyleSheet.create({
        fill: { flex: 1 },
        header: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingHorizontal: space.lg,
            paddingVertical: space.md,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: c.border,
        },
        row: { flexDirection: 'row', gap: space.md },
    });
}