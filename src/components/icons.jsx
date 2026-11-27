
export function GanttIcon({ size = 12, color = "currentColor" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" style={{ flexShrink: 0 }} aria-hidden>
      <rect x="0"  y="2"  width="6"  height="2" rx="0.7" fill={color} />
      <rect x="3"  y="6"  width="8"  height="2" rx="0.7" fill={color} />
      <rect x="6"  y="10" width="5"  height="2" rx="0.7" fill={color} />
    </svg>
  );
}

export function JacuzziIcon({ size = 12, color = "currentColor" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" style={{ flexShrink: 0 }} aria-hidden>
      <path d="M3 4 Q4 2.5 5 4 T7 4"  stroke={color} strokeWidth="0.9" fill="none" strokeLinecap="round"/>
      <path d="M7 4 Q8 2.5 9 4 T11 4" stroke={color} strokeWidth="0.9" fill="none" strokeLinecap="round"/>
      <path d="M4 6 Q5 4.5 6 6 T8 6"  stroke={color} strokeWidth="0.9" fill="none" strokeLinecap="round"/>
      <path d="M8 6 Q9 4.5 10 6 T12 6" stroke={color} strokeWidth="0.9" fill="none" strokeLinecap="round"/>
      <path d="M2 8 v3 a1 1 0 0 0 1 1 h8 a1 1 0 0 0 1-1 v-3" stroke={color} strokeWidth="1" fill="none" strokeLinejoin="round" strokeLinecap="round"/>
    </svg>
  );
}

export function GDriveIcon({ size = 14, color = "#E8175D" }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" style={{ flexShrink: 0 }} aria-hidden>
      <path d="M9 2 L2 14 L6.5 14 L13 2 Z"             fill={color} opacity="1"   />
      <path d="M15 2 L9 2 L17 16 L23 16 Z"             fill={color} opacity="0.75"/>
      <path d="M6.5 16 L3 22 L18 22 L21 16 Z"          fill={color} opacity="0.55"/>
    </svg>
  );
}
