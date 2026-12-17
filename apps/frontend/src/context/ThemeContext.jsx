import { createContext, useContext, useEffect, useState } from 'react';

const THEME_STORAGE_KEY = 'acm_theme';

function readInitialTheme() {
    if (typeof window === 'undefined')
        return 'light';
    try {
        const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
        if (stored === 'dark' || stored === 'light')
            return stored;
    }
    catch {
        // ignore storage restrictions
    }
    return window.document?.documentElement?.classList.contains('dark') ? 'dark' : 'light';
}

const ThemeContext = createContext({
    theme: 'light',
    isDark: false,
    setTheme: () => {},
    toggleTheme: () => {},
});

export function ThemeProvider({ children }) {
    const [theme, setThemeState] = useState(readInitialTheme);

    useEffect(() => {
        const root = document.documentElement;
        const dark = theme === 'dark';
        root.classList.toggle('dark', dark);
        root.style.colorScheme = dark ? 'dark' : 'light';
        try {
            window.localStorage.setItem(THEME_STORAGE_KEY, theme);
        }
        catch {
            // ignore storage quota errors
        }
    }, [theme]);

    const setTheme = (next) => {
        setThemeState(next === 'dark' ? 'dark' : 'light');
    };

    const toggleTheme = () => {
        setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));
    };

    return (
        <ThemeContext.Provider value={{ theme, isDark: theme === 'dark', setTheme, toggleTheme }}>
            {children}
        </ThemeContext.Provider>
    );
}

export function useTheme() {
    return useContext(ThemeContext);
}
