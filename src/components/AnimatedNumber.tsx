import React, { useEffect, useRef } from 'react';

interface AnimatedNumberProps {
    value: number;
    decimals?: number;
    duration?: number;
}

// Eases the displayed number toward `value` (ease-out cubic). Counts up from
// 0 on mount, then glides between values on change. Renders the final value
// immediately when the user prefers reduced motion.
const AnimatedNumber: React.FC<AnimatedNumberProps> = ({ value, decimals = 1, duration = 550 }) => {
    const display = useRef<HTMLSpanElement>(null);
    const fromRef = useRef(0);
    const rafRef = useRef<number | null>(null);

    useEffect(() => {
        const output = display.current!;
        const draw = (n: number) => {
            const text = n.toFixed(decimals);
            if (output.textContent !== text) output.textContent = text;
        };
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
            fromRef.current = value;
            draw(value);
            return;
        }
        const from = fromRef.current;
        const start = performance.now();
        const tick = (now: number) => {
            const p = Math.min((now - start) / duration, 1);
            const eased = 1 - Math.pow(1 - p, 3);
            const current = from + (value - from) * eased;
            fromRef.current = current;
            draw(current);
            if (p < 1) rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
        return () => {
            if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
        };
    }, [value, duration, decimals]);

    return <span className="tabular-nums" ref={display} />;
};

export default AnimatedNumber;
