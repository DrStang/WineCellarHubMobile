/**
 * LocationPicker.tsx — assign a bottle to a physical spot.
 *
 * Two things make this worth more than four text inputs:
 *
 * 1. Suggestions come from what this user has already typed, so a cellar doesn't
 *    fragment into "Cellar", "cellar", and "The Cellar" as three separate zones.
 * 2. The save goes through the offline mutation queue. Cellars have no signal —
 *    tagging bottles is exactly the task you do standing in one — so the write
 *    is optimistic and replays when there's a connection.
 */

import React, { useEffect, useState } from 'react';
import {
    Modal,
    View,
    Text,
    TextInput,
    Pressable,
    ScrollView,
    StyleSheet,
    KeyboardAvoidingView,
    Platform,
} from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';

import { useTheme } from '../theme/ThemeProvider';
import { getLocationSuggestions } from '../services/cellarApi';
import { MutationKeys } from '../services/offline';

interface Props {
    visible: boolean;
    onClose: () => void;
    bottleId: number;
    bottleLabel?: string;
    initial?: {
        zone?: string | null;
        rack?: string | null;
        shelf?: string | null;
        bin?: string | null;
    };
}

export function LocationPicker({ visible, onClose, bottleId, bottleLabel, initial }: Props) {
    const { c, t, space, radius, elevation } = useTheme();
    const queryClient = useQueryClient();

    const [zone, setZone] = useState(initial?.zone ?? '');
    const [rack, setRack] = useState(initial?.rack ?? '');
    const [shelf, setShelf] = useState(initial?.shelf ?? '');
    const [bin, setBin] = useState(initial?.bin ?? '');

    useEffect(() => {
        if (visible) {
            setZone(initial?.zone ?? '');
            setRack(initial?.rack ?? '');
            setShelf(initial?.shelf ?? '');
            setBin(initial?.bin ?? '');
        }
    }, [visible, initial?.zone, initial?.rack, initial?.shelf, initial?.bin]);

    const { data: suggestions } = useQuery({
        queryKey: ['location-suggestions'],
        queryFn: getLocationSuggestions,
        staleTime: 1000 * 60 * 30,
        enabled: visible,
    });

    // mutationKey matches the default registered in offline.tsx, which is what
    // lets a save made in a basement survive a cold start and replay later.
    const save = useMutation({
        mutationKey: MutationKeys.setLocation,
        onMutate: async () => {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
            // Optimistic: the sheet closes immediately. The value is already correct
            // on screen whether or not the request has left the building.
            queryClient.setQueryData(['bottle', bottleId], (old: any) =>
                old
                    ? {
                        ...old,
                        loc_zone: zone || null,
                        loc_rack: rack || null,
                        loc_shelf: shelf || null,
                        loc_bin: bin || null,
                    }
                    : old
            );
            onClose();
        },
    });

    const submit = () => {
        save.mutate({
            bottleId,
            zone: zone.trim() || null,
            rack: rack.trim() || null,
            shelf: shelf.trim() || null,
            bin: bin.trim() || null,
        } as any);
    };

    const clear = () => {
        setZone('');
        setRack('');
        setShelf('');
        setBin('');
    };

    return (
        <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
            <Pressable style={[styles.backdrop, { backgroundColor: c.overlay }]} onPress={onClose} />
            <KeyboardAvoidingView
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                style={styles.sheetWrap}
            >
                <View
                    style={[
                        styles.sheet,
                        elevation.sheet,
                        {
                            backgroundColor: c.surface,
                            borderTopLeftRadius: radius.xl,
                            borderTopRightRadius: radius.xl,
                            padding: space.lg,
                            gap: space.lg,
                        },
                    ]}
                >
                    <View style={{ gap: 2 }}>
                        <Text style={[t.eyebrow, { color: c.textFaint }]}>Where does it live</Text>
                        {bottleLabel ? (
                            <Text style={[t.title, { color: c.text }]} numberOfLines={1}>
                                {bottleLabel}
                            </Text>
                        ) : null}
                    </View>

                    <Field
                        label="Zone"
                        placeholder="Cellar"
                        value={zone}
                        onChange={setZone}
                        suggestions={suggestions?.zone}
                    />

                    <View style={{ flexDirection: 'row', gap: space.sm }}>
                        <View style={{ flex: 1.4 }}>
                            <Field
                                label="Rack"
                                placeholder="A"
                                value={rack}
                                onChange={setRack}
                                suggestions={suggestions?.rack}
                                autoCapitalize="characters"
                            />
                        </View>
                        <View style={{ flex: 1 }}>
                            <Field
                                label="Shelf"
                                placeholder="3"
                                value={shelf}
                                onChange={setShelf}
                                keyboardType="number-pad"
                            />
                        </View>
                        <View style={{ flex: 1 }}>
                            <Field
                                label="Bin"
                                placeholder="12"
                                value={bin}
                                onChange={setBin}
                                keyboardType="number-pad"
                            />
                        </View>
                    </View>

                    <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
                        <Pressable onPress={clear} style={{ padding: space.md }}>
                            <Text style={[t.small, { color: c.textDim }]}>Clear</Text>
                        </Pressable>
                        <View style={{ flex: 1 }} />
                        <Pressable onPress={onClose} style={{ padding: space.md }}>
                            <Text style={[t.body, { color: c.textDim }]}>Cancel</Text>
                        </Pressable>
                        <Pressable
                            onPress={submit}
                            style={({ pressed }) => [
                                {
                                    backgroundColor: c.accent,
                                    borderRadius: radius.md,
                                    paddingHorizontal: space.xl,
                                    paddingVertical: space.md,
                                    opacity: pressed ? 0.85 : 1,
                                },
                            ]}
                        >
                            <Text style={[t.bodyStrong, { color: c.accentText }]}>Save location</Text>
                        </Pressable>
                    </View>
                </View>
            </KeyboardAvoidingView>
        </Modal>
    );
}

// ---------------------------------------------------------------------------

function Field({
                   label,
                   placeholder,
                   value,
                   onChange,
                   suggestions,
                   keyboardType,
                   autoCapitalize,
               }: {
    label: string;
    placeholder: string;
    value: string;
    onChange: (v: string) => void;
    suggestions?: string[];
    keyboardType?: 'number-pad';
    autoCapitalize?: 'characters';
}) {
    const { c, t, space, radius } = useTheme();
    const chips = (suggestions ?? []).filter((s) => s && s !== value).slice(0, 8);

    return (
        <View style={{ gap: 6 }}>
            <Text style={[t.eyebrow, { color: c.textFaint }]}>{label}</Text>
            <TextInput
                value={value}
                onChangeText={onChange}
                placeholder={placeholder}
                placeholderTextColor={c.textFaint}
                keyboardType={keyboardType}
                autoCapitalize={autoCapitalize ?? 'words'}
                autoCorrect={false}
                style={[
                    t.data,
                    {
                        color: c.text,
                        backgroundColor: c.bgSunken,
                        borderRadius: radius.md,
                        paddingHorizontal: space.md,
                        paddingVertical: space.md,
                        fontSize: 15,
                    },
                ]}
            />
            {chips.length > 0 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                    {chips.map((s) => (
                        <Pressable
                            key={s}
                            onPress={() => onChange(s)}
                            style={{
                                borderRadius: radius.pill,
                                borderWidth: StyleSheet.hairlineWidth,
                                borderColor: c.borderStrong,
                                paddingHorizontal: 10,
                                paddingVertical: 5,
                            }}
                        >
                            <Text style={[t.caption, { color: c.textDim }]}>{s}</Text>
                        </Pressable>
                    ))}
                </ScrollView>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    backdrop: { ...StyleSheet.absoluteFillObject },
    sheetWrap: { flex: 1, justifyContent: 'flex-end' },
    sheet: { width: '100%' },
});

export default LocationPicker;