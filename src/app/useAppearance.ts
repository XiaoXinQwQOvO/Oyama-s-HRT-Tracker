import { useLayoutEffect, useState } from 'react';
import { applyTheme, followSystemTheme, savedTheme, systemDark } from '../utils/appearance';

// 分享页也使用当前设备的外观，无需载入账户或其他本地数据。
export function useAppearance() {
    const [theme, setTheme] = useState(savedTheme);
    const [darkSystem, setDarkSystem] = useState(systemDark);
    const isDarkMode = theme === 'dark' || (theme === 'system' && darkSystem);

    useLayoutEffect(() => followSystemTheme(setDarkSystem), []);
    useLayoutEffect(() => applyTheme(theme, isDarkMode), [theme, isDarkMode]);

    return { theme, setTheme, isDarkMode };
}
