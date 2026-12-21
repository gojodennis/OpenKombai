export function Mark({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <path fill="#4434BB" d="M4 13 17 5v30L4 43z"/>
      <path fill="#988AFF" d="M17 21 33 5h12L26 26l-9 9z"/>
      <path fill="#6452EA" d="m17 35 10-11 18 19H30l-8-9-5 5z"/>
    </svg>
  );
}
