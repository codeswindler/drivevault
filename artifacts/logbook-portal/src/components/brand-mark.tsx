import { useId } from "react";
import { cn } from "@/lib/utils";
import "@/brand-mark.css";

/**
 * DriveVault mark: a car wheel whose rim is also the spinner on a vault door.
 * When animated, the wheel turns, four bolts lock into the door frame and the
 * frame turns green for "secured". Motion is skipped under prefers-reduced-motion
 * (see the .dv-* rules in index.css), which leaves the mark in its locked pose.
 */
export function BrandMark({ className, animated = true }: { className?: string; animated?: boolean }) {
  const gid = `dv-g-${useId().replace(/:/g, "")}`;
  const spokes = [0, 72, 144, 216, 288];
  const bolts = [0, 90, 180, 270];
  return (
    <svg viewBox="0 0 48 48" className={cn("dv-mark", animated && "dv-anim", className)} role="img" aria-label="DriveVault">
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#3b82f6" />
          <stop offset="1" stopColor="#4f46e5" />
        </linearGradient>
      </defs>
      <rect width="48" height="48" rx="12" fill={`url(#${gid})`} />
      <circle className="dv-frame" cx="24" cy="24" r="19" fill="none" stroke="#fff" strokeWidth="1.4" />
      <circle className="dv-pulse" cx="24" cy="24" r="13" fill="none" stroke="#6ee7b7" strokeWidth="2" />
      <g fill="#fff">
        {bolts.map((a) => (
          <g key={a} transform={`rotate(${a} 24 24)`}>
            <rect className="dv-bolt" x="22.2" y="5" width="3.6" height="5.4" rx="1.4" />
          </g>
        ))}
      </g>
      <g className="dv-wheel" stroke="#fff" strokeLinecap="round" fill="none">
        <circle cx="24" cy="24" r="12.5" strokeWidth="3" />
        <g strokeWidth="2.2">
          {spokes.map((a) => <path key={a} d="M24 20.4V12.6" transform={`rotate(${a} 24 24)`} />)}
        </g>
        <circle cx="24" cy="24" r="3.4" fill="#fff" stroke="none" />
      </g>
      <circle className="dv-core" cx="24" cy="24" r="1.4" fill="#4f46e5" />
    </svg>
  );
}
