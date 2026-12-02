import type { Role } from "./champions.ts";

export function roleGlyphPath(role: Role, s = 6): string {
  switch (role) {
    case "TOP":
      return `M0,${-s} L${s},${s * 0.8} L${-s},${s * 0.8} Z`;
    case "JNG":
      return `M0,${-s} L${s},0 L0,${s} L${-s},0 Z`;
    case "MID":
      return `M${s},0 A${s},${s} 0 1 0 ${-s},0 A${s},${s} 0 1 0 ${s},0 Z`;
    case "BOT":
      return `M${-s * 0.82},${-s * 0.82} H${s * 0.82} V${s * 0.82} H${-s * 0.82} Z`;
    case "SUP": {
      const a = s * 0.34;
      return `M${-a},${-s} H${a} V${-a} H${s} V${a} H${a} V${s} H${-a} V${a} H${-s} V${-a} H${-a} Z`;
    }
  }
}
