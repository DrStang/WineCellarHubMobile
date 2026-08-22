import React, { useState } from 'react';
import {
    View,
    Text,
    StyleSheet,
    KeyboardAvoidingView,
    Platform,
    Pressable,
    Alert,
} from 'react-native';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../theme/ThemeProvider';
import { Screen, Field, PrimaryButton } from '../components/ui';

export function LoginScreen() {
    const { login } = useAuth();
    const { c, t, space } = useTheme();

    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [showPassword, setShowPassword] = useState(false);

    const handleLogin = async () => {
        if (!email.trim() || !password.trim()) {
            Alert.alert('Missing details', 'Enter your email and password.');
            return;
        }

        setIsLoading(true);
        try {
            await login(email.trim(), password);
        } catch (error) {
            Alert.alert(
                'Sign in failed',
                error instanceof Error ? error.message : 'Check your details and try again.'
            );
        } finally {
            setIsLoading(false);
        }
    };

    return (
        <Screen edges={['top', 'bottom']}>
            <KeyboardAvoidingView
                behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
                style={styles.fill}
            >
                <View style={[styles.content, { padding: space.lg }]}>
                    {/* The only screen with room for the display face at full size.
                        A 64px 🍷 was doing the job a wordmark should. */}
                    <View style={[styles.header, { marginBottom: space.xxl, gap: space.xs }]}>
                        <Text style={[t.eyebrow, { color: c.accent }]}>Cellar management</Text>
                        <Text
                            style={{
                                ...t.display,
                                fontSize: 40,
                                lineHeight: 46,
                                color: c.text,
                                textAlign: 'center',
                            }}
                        >
                            WineCellarHub
                        </Text>
                        <Text style={[t.body, { color: c.textDim }]}>
                            Know what you have. Know when to open it.
                        </Text>
                    </View>

                    <View style={{ gap: space.md }}>
                        <Field
                            label="Email or username"
                            value={email}
                            onChangeText={setEmail}
                            placeholder="you@example.com"
                            autoCapitalize="none"
                            autoCorrect={false}
                            autoComplete="username"
                            keyboardType="email-address"
                            editable={!isLoading}
                        />

                        <View>
                            <Field
                                label="Password"
                                value={password}
                                onChangeText={setPassword}
                                placeholder="Your password"
                                secureTextEntry={!showPassword}
                                autoCapitalize="none"
                                autoComplete="current-password"
                                editable={!isLoading}
                                style={{ paddingRight: 68 }}
                            />
                            <Pressable
                                onPress={() => setShowPassword(!showPassword)}
                                hitSlop={8}
                                style={styles.showToggle}
                            >
                                <Text style={[t.eyebrow, { color: c.accent }]}>
                                    {showPassword ? 'Hide' : 'Show'}
                                </Text>
                            </Pressable>
                        </View>

                        <PrimaryButton
                            label="Sign in"
                            onPress={handleLogin}
                            loading={isLoading}
                            style={{ marginTop: space.sm }}
                        />

                        <Pressable style={styles.center} hitSlop={8}>
                            <Text style={[t.small, { color: c.textDim }]}>Forgot password?</Text>
                        </Pressable>
                    </View>

                    <View style={[styles.center, { marginTop: space.xxl }]}>
                        <Text style={[t.small, { color: c.textDim }]}>
                            Don't have an account?{' '}
                            <Text style={{ color: c.accent }}>Sign up</Text>
                        </Text>
                    </View>
                </View>
            </KeyboardAvoidingView>
        </Screen>
    );
}

const styles = StyleSheet.create({
    fill: { flex: 1 },
    content: { flex: 1, justifyContent: 'center' },
    header: { alignItems: 'center' },
    center: { alignItems: 'center' },
    // Sits over the Field's input; 30 clears the eyebrow label above it.
    showToggle: {
        position: 'absolute',
        right: 14,
        top: 30,
        bottom: 0,
        justifyContent: 'center',
    },
});