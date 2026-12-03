// Milo's logo: a little sound wave (Milo listens and talks) with the name.

export function LogoMark({ size = 30 }: { size?: number }) {
  const bars = [8, 16, 24, 14, 20, 10];
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      {bars.map((h, i) => (
        <rect key={i} x={2 + i * 5} y={16 - h / 2} width="3" height={h} rx="1.5" fill="currentColor" />
      ))}
    </svg>
  );
}

export default function Logo() {
  return (
    <span className="logo">
      <LogoMark />
      <span className="logo__name">Milo</span>
    </span>
  );
}
