/**
 * ThemeProvider.tsx — scheme + font loading for the Cellar design system.
 *
 * Wrap the app once, above the navigator:
 *
 *   <ThemeProvider>
 *     <AppNavigator />
 *   </ThemeProvider>
 *
 * Then anywhere:  const { c, t } = useTheme();
 *   c = colours for the active scheme, t = type styles.
 *
 * Install:
 *   npx expo install expo-font @expo-google-fonts/bodoni-moda \
 *     @expo-google-fonts/ibm-plex-sans @expo-google-fonts/ibm-plex-mono \
 *     @react-native-async-storage/async-storage expo-splash-screen
 */

import React, { createContext, useContext, useEffect, useMemo, useState, useCallback } from 'react';
import { useColorScheme } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SplashScreen from 'expo-splash-screen';
import { useFonts } from 'expo-font';
import { BodoniModa_500Medium_Italic, BodoniModa_600SemiBold } from '@expo-google-fonts/bodoni-moda';
import {
    IBMPlexSans_400Regular,
    IBMPlexSans_500Medium,
    IBMPlexSans_600SemiBold,
} from '@expo-google-fonts/ibm-plex-sans';
import { IBMPlexMono_500Medium } from '@expo-google-fonts/ibm-plex-mono';

import {
    darkScheme,
    lightScheme,
    type,
    space,
    radius,
    elevation,
    motion,
    palette,
    maturity,
    Scheme,
} from './tokens';

SplashScreen.preventAutoHideAsync().catch(() => {});

const PREF_KEY = 'wch.themePreference';

export type ThemePreference = 'system' | 'dark' | 'light';

interface ThemeValue {
    c: Scheme;
    t: typeof type;
    space: typeof space;
    radius: typeof radius;
    elevation: typeof elevation;
    motion: typeof motion;
    palette: typeof palette;
    maturity: typeof maturity;
    preference: ThemePreference;
    setPreference: (p: ThemePreference) => void;
}

const ThemeContext = createContext<ThemeValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
    const system = useColorScheme();
    const [preference, setPreferenceState] = useState<ThemePreference>('system');
    const [prefLoaded, setPrefLoaded] = useState(false);

    const [fontsLoaded, fontError] = useFonts({
        BodoniModa_600SemiBold,
        BodoniModa_500Medium_Italic,
        IBMPlexSans_400Regular,
        IBMPlexSans_500Medium,
        IBMPlexSans_600SemiBold,
        IBMPlexMono_500Medium,
    });

    useEffect(() => {
        AsyncStorage.getItem(PREF_KEY)
            .then((v) => {
                if (v === 'dark' || v === 'light' || v === 'system') setPreferenceState(v);
            })
            .catch(() => {})
            .finally(() => setPrefLoaded(true));
    }, []);

    const setPreference = useCallback((p: ThemePreference) => {
        setPreferenceState(p);
        AsyncStorage.setItem(PREF_KEY, p).catch(() => {});
    }, []);

    // Fonts failing shouldn't strand the user on a splash screen — the system
    // face is an acceptable degradation, an app that never opens is not.
    const ready = prefLoaded && (fontsLoaded || !!fontError);

    useEffect(() => {
        if (ready) SplashScreen.hideAsync().catch(() => {});
    }, [ready]);

    const isDark = preference === 'system' ? system !== 'light' : preference === 'dark';

    const value = useMemo<ThemeValue>(
        () => ({
            c: isDark ? darkScheme : lightScheme,
            t: type,
            space,
            radius,
            elevation,
            motion,
            palette,
            maturity,
            preference,
            setPreference,
        }),
        [isDark, preference, setPreference]
    );

    if (!ready) return null;

    return (
        <ThemeContext.Provider value={value}>
            {/*
        Driven by the resolved theme, not by the system scheme. `style="auto"`
        reads the OS setting, which is wrong the moment someone overrides the
        app to light while their phone is in dark mode.
      */}
            <StatusBar style={isDark ? 'light' : 'dark'} backgroundColor={value.c.bg} />
            {children}
        </ThemeContext.Provider>
    );
}

export function useTheme(): ThemeValue {
    const ctx = useContext(ThemeContext);
    if (!ctx) throw new Error('useTheme must be used inside <ThemeProvider>');
    return ctx;
}