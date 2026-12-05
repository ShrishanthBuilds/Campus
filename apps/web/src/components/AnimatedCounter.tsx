"use client";

import { useCountUp } from "../lib/useCountUp";

export function AnimatedCounter({ value }: { readonly value: number }) {
  const display = useCountUp(value, 700);
  return <>{display}</>;
}
