/**
 * notifications.ts — drink-window push.
 *
 * The one thing the mobile app can do that the website structurally cannot:
 * tell someone their 2016 Barolo has come into its window, unprompted.
 *
 * Permission is requested at the *moment of value*, not at launch. Asking on
 * first open gets denied and iOS never asks again — so call
 * `promptForPushPermission()` from the drink-window settings screen, or right
 * after a user saves their first bottle with a drink window.
 *
 * Install:
 *   npx expo install expo-notifications expo-device expo-constants
 *
 * app.json:
 *   "plugins": [["expo-notifications", { "color": "#3F7A5E" }]],
 *   "ios": { "infoPlist": { "UIBackgroundModes": ["remote-notification"] } },
 *   "scheme": "winecellarhub"
 */

import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { api } from './api';
import { API_CONFIG } from '../config/api';

export interface NotificationPrefs {
    drink_window: boolean;
    lead_days: number;
    past_peak: boolean;
    quiet_hour_start: number;
    quiet_hour_end: number;
    max_per_week: number;
}

// Foreground behaviour: show the banner. A cellar alert is never urgent enough
// to interrupt, but it is worth seeing.
Notifications.setNotificationHandler({
    handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: false,
        shouldSetBadge: true,
    }),
});

async function ensureAndroidChannel() {
    if (Platform.OS !== 'android') return;
    await Notifications.setNotificationChannelAsync('drink-window', {
        name: 'Drink window alerts',
        description: 'When a bottle in your cellar is ready to open.',
        importance: Notifications.AndroidImportance.DEFAULT,
        lightColor: '#3F7A5E',
        sound: null,
    });
}

/** Current permission state, without prompting. */
export async function getPushStatus(): Promise<Notifications.PermissionStatus> {
    const { status } = await Notifications.getPermissionsAsync();
    return status;
}

/**
 * Ask for permission and register the token with the backend.
 * Returns the token, or null if the user declined or the device can't receive push.
 */
export async function promptForPushPermission(): Promise<string | null> {
    if (!Device.isDevice) {
        // Simulators can't receive push. Fail quietly rather than showing an error
        // to a developer who already knows.
        return null;
    }

    await ensureAndroidChannel();

    const existing = await Notifications.getPermissionsAsync();
    let status = existing.status;

    if (status !== 'granted') {
        const req = await Notifications.requestPermissionsAsync({
            ios: { allowAlert: true, allowBadge: true, allowSound: false },
        });
        status = req.status;
    }
    if (status !== 'granted') return null;

    const projectId =
        Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;

    const token = (await Notifications.getExpoPushTokenAsync(
        projectId ? { projectId } : undefined
    )).data;

    await registerDevice(token);
    return token;
}

/** Send the token up. Safe to call on every launch — the backend upserts. */
export async function registerDevice(token: string): Promise<void> {
    await api.post(API_CONFIG.ENDPOINTS.DEVICES, {
        action: 'register',
        push_token: token,
        platform: Platform.OS,
        device_name: Device.deviceName ?? undefined,
        app_version: Constants.expoConfig?.version ?? undefined,
        // The server delivers inside the user's local waking hours, so it needs
        // the zone the phone is actually in — not the one the account signed up in.
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
}

export async function unregisterDevice(token: string): Promise<void> {
    await api.post(API_CONFIG.ENDPOINTS.DEVICES, { action: 'unregister', push_token: token });
}

const ASKED_KEY = 'wch.pushAsked';

/**
 * Soft prompt — asks at most once, ever.
 *
 * Use this from moments of value (after saving a bottle, opening a bottle with a
 * drink window). iOS only shows the system dialog once per install: a decline is
 * permanent and can only be undone in Settings, so re-asking is both useless and
 * annoying. Returns null when it decides not to ask.
 *
 * For an explicit request — a toggle on a settings screen — call
 * promptForPushPermission() directly instead. The user asked; don't second-guess it.
 */
export async function maybePromptForPush(): Promise<string | null> {
    const { status } = await Notifications.getPermissionsAsync();
    if (status === 'granted') return null; // already registered elsewhere
    if (await AsyncStorage.getItem(ASKED_KEY)) return null;
    await AsyncStorage.setItem(ASKED_KEY, '1');
    return promptForPushPermission();
}

/**
 * Call on every successful login. Expo rotates tokens, and a stale row in
 * user_devices fails silently until the cron retires it after three strikes.
 * No-op if permission was never granted.
 */
export async function refreshDeviceRegistration(): Promise<void> {
    try {
        const { status } = await Notifications.getPermissionsAsync();
        if (status !== 'granted' || !Device.isDevice) return;

        const projectId =
            Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
        const token = (await Notifications.getExpoPushTokenAsync(
            projectId ? { projectId } : undefined
        )).data;

        await registerDevice(token);
    } catch {
        // Never block sign-in on push plumbing.
    }
}

export async function getPrefs(): Promise<NotificationPrefs> {
    const res = await api.get<{ prefs: NotificationPrefs }>(
        `${API_CONFIG.ENDPOINTS.DEVICES}?action=prefs`
    );
    return res.prefs;
}

export async function savePrefs(patch: Partial<NotificationPrefs>): Promise<NotificationPrefs> {
    const res = await api.post<{ prefs: NotificationPrefs }>(API_CONFIG.ENDPOINTS.DEVICES, {
        action: 'prefs',
        ...patch,
    });
    return res.prefs;
}

/** Alerts for the in-app inbox — the same data that drove the pushes. */
export async function getAlerts() {
    const res = await api.get<{ alerts: any[] }>(`${API_CONFIG.ENDPOINTS.DEVICES}?action=alerts`);
    return res.alerts;
}

export async function dismissAlert(alertId: number) {
    return api.post(API_CONFIG.ENDPOINTS.DEVICES, { action: 'dismiss', alert_id: alertId });
}

// ---------------------------------------------------------------------------
// Routing
// ---------------------------------------------------------------------------

interface RouterLike {
    navigate: (screen: string, params?: object) => void;
}

/**
 * Wire notification taps to navigation. Call once from the navigator.
 *
 *   useNotificationRouting(navigationRef.current);
 *
 * Handles both a tap on a delivered notification and a cold start where the
 * notification is what launched the app.
 */
export function useNotificationRouting(navigation: RouterLike | null) {
    const handled = useRef<string | null>(null);

    useEffect(() => {
        if (!navigation) return;

        const route = (data: any) => {
            if (!data) return;
            if (data.type === 'drink_window') {
                if (data.count > 1 || !data.bottle_id) navigation.navigate('Alerts');
                else navigation.navigate('BottleDetail', { bottleId: Number(data.bottle_id) });
            }
        };

        // Cold start: the app was launched by tapping the notification.
        Notifications.getLastNotificationResponseAsync().then((response) => {
            const id = response?.notification.request.identifier;
            if (!response || !id || handled.current === id) return;
            handled.current = id;
            route(response.notification.request.content.data);
        });

        const sub = Notifications.addNotificationResponseReceivedListener((response) => {
            handled.current = response.notification.request.identifier;
            route(response.notification.request.content.data);
        });

        return () => sub.remove();
    }, [navigation]);
}

/** Clear the app badge — call when the alerts screen is opened. */
export async function clearBadge(): Promise<void> {
    await Notifications.setBadgeCountAsync(0);
}