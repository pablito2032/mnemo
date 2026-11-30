// Logo de Mnemo (decisión 0066): la M dibujada como un camino entre cinco
// nodos, la opción B con nodos al pie que eligió Pablo. El mismo dibujo va en
// web/public/favicon.svg.

export function Logo({ size = 24, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className={`shrink-0 ${className}`}>
      <rect width="32" height="32" rx="8" fill="#4f46e5" />
      <path d="M7.5 23 V10 L16 18 L24.5 10 V23" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="7.5" cy="10" r="2.6" fill="#fff" />
      <circle cx="24.5" cy="10" r="2.6" fill="#fff" />
      <circle cx="16" cy="18" r="2.6" fill="#a5b4fc" />
      <circle cx="7.5" cy="23" r="2.6" fill="#fff" />
      <circle cx="24.5" cy="23" r="2.6" fill="#fff" />
    </svg>
  );
}
