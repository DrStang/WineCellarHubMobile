import React, { useCallback, useMemo } from 'react';
import { View, Text, ScrollView, StyleSheet, Alert } from 'react-native';

import { useAuth } from '../context/AuthContext';
import { useTheme } from '../theme/ThemeProvider';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
    Screen,
    Section,
    StatRow,
    StatBlock,
    MenuRow,
} from '../components/ui';
import type { RootStackParamList } from '../types';

type NavigationProp = NativeStackNavigationProp<RootStackParamList>;

export function ProfileScreen() {
    const { user, logout } = useAuth();
    const navigation = useNavigation<NavigationProp>();
    const theme = useTheme();
    const { c, t, space, preference, setPreference } = theme;
    const styles = useMemo(() => makeStyles(theme), [theme]);

    const handleLogout = useCallback(() => {
        Alert.alert('Sign out', 'Sign out of WineCellarHub on this device?', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Sign out', style: 'destructive', onPress: logout },
        ]);
    }, [logout]);

    // Cycles system → dark → light. A three-way toggle doesn't need a whole
    // screen, and the label always names the current state.
    const cycleAppearance = useCallback(() => {
        setPreference(preference === 'system' ? 'dark' : preference === 'dark' ? 'light' : 'system');
    }, [preference, setPreference]);

    const appearanceLabel =
        preference === 'system' ? 'Automatic' : preference === 'dark' ? 'Dark' : 'Light';

    if (!user) return null;

    return (
        <Screen>
            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: space.xxxl }}>
                {/* ---- Identity ---- */}
                <View style={styles.header}>
                    <View style={styles.avatar}>
                        <Text style={styles.avatarText}>{user.username.charAt(0).toUpperCase()}</Text>
                    </View>
                    <Text style={styles.username}>{user.username}</Text>
                    <Text style={[t.small, { color: c.textDim }]}>{user.email}</Text>
                </View>

                {/* ---- Stats: mono numerals, which is what makes it read as an inventory ---- */}
                {user.stats && (
                    <Section>
                        <StatRow>
                            <StatBlock value={user.stats.current_bottles} label="In cellar" />
                            <StatBlock value={user.stats.past_bottles} label="Consumed" />
                            <StatBlock value={user.stats.wantlist_count} label="Wantlist" />
                        </StatRow>
                    </Section>
                )}

                {/* ---- Settings ---- */}
                <Section label="Settings">
                    <View style={{ gap: space.sm }}>
                        <MenuRow icon="person-outline" label="Edit profile" onPress={() => {}} />
                        <MenuRow
                            icon="notifications-outline"
                            label="Notifications"
                            onPress={() => navigation.navigate('NotificationSettings')}
                        />
                        <MenuRow
                            icon={preference === 'light' ? 'sunny-outline' : 'moon-outline'}
                            label="Appearance"
                            value={appearanceLabel}
                            onPress={cycleAppearance}
                        />
                        <MenuRow icon="download-outline" label="Export data" onPress={() => {}} />
                    </View>
                </Section>

                {/* ---- Support ---- */}
                <Section label="Support">
                    <View style={{ gap: space.sm }}>
                        <MenuRow icon="help-circle-outline" label="Help & FAQ" onPress={() => {}} />
                        <MenuRow icon="mail-outline" label="Contact us" onPress={() => {}} />
                        <MenuRow icon="document-text-outline" label="Privacy policy" onPress={() => {}} />
                    </View>
                </Section>

                {/* ---- Account ----
                    The old screen had "Sign Out" and "Sign Out Everywhere" both
                    calling plain logout(). Two rows doing the same thing is worse
                    than one, so the duplicate is gone until there's a real
                    revoke-all endpoint behind it.

                    Delete account is an App Store requirement for any app with
                    accounts — worth wiring before submission, not during review. */}
                <Section label="Account">
                    <View style={{ gap: space.sm }}>
                        <MenuRow icon="log-out-outline" label="Sign out" destructive onPress={handleLogout} />
                    </View>
                </Section>

                <Text style={[t.caption, { color: c.textFaint, textAlign: 'center', marginTop: space.xxl }]}>
                    WineCellarHub v1.0.0
                </Text>
            </ScrollView>
        </Screen>
    );
}

function makeStyles({ c, t, space }: ReturnType<typeof useTheme>) {
    return StyleSheet.create({
        header: {
            alignItems: 'center',
            paddingVertical: space.xl,
            gap: space.xs,
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: c.border,
        },
        avatar: {
            width: 72,
            height: 72,
            borderRadius: 36,
            backgroundColor: c.accentSurface,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: c.accent,
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: space.sm,
        },
        avatarText: {
            ...t.display,
            fontSize: 30,
            lineHeight: 36,
            color: c.accent,
        },
        username: {
            ...t.title,
            color: c.text,
        },
    });
}