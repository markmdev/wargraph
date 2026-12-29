import { useEffect, useEffectEvent } from "react";

export function useWindowKey(handler: (event: KeyboardEvent) => void) {
  const dispatch = useEffectEvent(handler);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => dispatch(event);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
