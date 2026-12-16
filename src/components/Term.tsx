import type { ReactNode } from "react";

// Short explanations of the words astrophotographers use, for people new to the hobby.
export const GLOSSARY = {
  sub: "One single exposure (sub-frame). Stacking many subs gives a cleaner image.",
  light: "A light frame is a sub of the sky itself, as opposed to calibration frames (darks, flats, bias).",
  integration: "Total exposure time on a target: number of light frames × exposure length.",
  twilight:
    "How dark the sky is. Astronomical twilight ends when the Sun is 18° below the horizon: the sky is fully dark. Nautical and civil twilight are brighter.",
  stack: "Combining many subs into one image to lower noise; stacking software does this.",
  fov: "Field of view: how much sky your telescope and camera see at once.",
} as const;

export type TermKey = keyof typeof GLOSSARY;

// Underlined word with its explanation on hover or focus.
export function Term({ of, children }: { of: TermKey; children: ReactNode }) {
  return (
    <abbr className="term" title={GLOSSARY[of]} tabIndex={0}>
      {children}
    </abbr>
  );
}
