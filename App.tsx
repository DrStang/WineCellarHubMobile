import React from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { ThemeProvider } from './src/theme/ThemeProvider';
import { OfflineProvider } from './src/services/offline';
import { AuthProvider } from './src/context/AuthContext';
import { Navigation } from './src/navigation';

/**
 * The QueryClient that used to live here now comes from OfflineProvider, which
 * needs to own it: persistence requires a gcTime longer than the cache maxAge
 * (7 days), and `networkMode: 'offlineFirst'` has to be set at construction.
 * A 30-minute gcTime would evict entries before they could ever be rehydrated.
 *
 * StatusBar moved into ThemeProvider so it follows the resolved theme rather
 * than the OS scheme.
 */
export default function App() {
    return (
        <SafeAreaProvider>
            <ThemeProvider>
                <OfflineProvider>
                    <AuthProvider>
                        <Navigation />
                    </AuthProvider>
                </OfflineProvider>
            </ThemeProvider>
        </SafeAreaProvider>
    );
}