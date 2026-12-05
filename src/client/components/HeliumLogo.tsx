import { useId } from "react";

export interface HeliumLogoProps {
  size?: number;
  className?: string;
  label?: string;
}

export function HeliumLogo({ size = 40, className, label = "Helium" }: HeliumLogoProps) {
  const gradientId = useId();

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      width={size}
      height={size}
      fill="none"
      role="img"
      aria-label={label}
      className={className}
    >
      <defs>
        <linearGradient id={gradientId} x1="18%" y1="8%" x2="86%" y2="94%">
          <stop offset="0%" stopColor="#FF9078" />
          <stop offset="52%" stopColor="#FF7A64" />
          <stop offset="100%" stopColor="#F05A47" />
        </linearGradient>
      </defs>
      <path
        d="M32 50 C32 53.5, 28.4 54.6, 29.5 58 C30.4 60.5, 34.2 60.6, 33.4 62.6"
        stroke="#FF7A64"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M29.4 47.2 L34.6 47.2 L36 50.8 C36.2 51.3, 35.8 51.8, 35.2 51.8 L28.8 51.8 C28.2 51.8, 27.8 51.3, 28 50.8 Z"
        fill="#F05A47"
      />
      <path
        d="M32 3.5 C17.6 3.5, 9.5 13.4, 9.5 24.8 C9.5 36.8, 20.6 46.6, 32 47.6 C43.4 46.6, 54.5 36.8, 54.5 24.8 C54.5 13.4, 46.4 3.5, 32 3.5 Z"
        fill={`url(#${gradientId})`}
      />
      <path
        d="M16.2 20.4 C16.8 13.6, 21.4 9.5, 27.2 8.4"
        stroke="#FFEF6B"
        strokeWidth="3.6"
        strokeLinecap="round"
      />
      <circle cx="16.2" cy="25.6" r="1.8" fill="#FFEF6B" />
      <rect x="28.3" y="46.2" width="7.4" height="2.6" rx="1.3" fill="#FFEF6B" />
      <ellipse cx="20.4" cy="31.4" rx="3.4" ry="2.0" fill="#FF8BB5" opacity="0.85" />
      <ellipse cx="43.6" cy="31.4" rx="3.4" ry="2.0" fill="#FF8BB5" opacity="0.85" />
      <circle cx="24.2" cy="26.4" r="3" fill="#242430" />
      <circle cx="39.8" cy="26.4" r="3" fill="#242430" />
      <circle cx="25.2" cy="25.2" r="1.05" fill="#FFFFFF" />
      <circle cx="40.8" cy="25.2" r="1.05" fill="#FFFFFF" />
      <path
        d="M27.2 31.4 C28.8 35.1, 35.2 35.1, 36.8 31.4"
        stroke="#242430"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
    </svg>
  );
}
