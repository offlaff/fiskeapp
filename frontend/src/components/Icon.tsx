import type { ReactNode } from "react";

const SHAPES = {
  groups: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c.5-4 3-6 6.5-6s6 2 6.5 6M16 5a3.5 3.5 0 0 1 0 6.5M18 14.5c2 .8 3.2 2.7 3.5 5.5" />
    </>
  ),
  me: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c.6-4.5 3.5-7 8-7s7.400 2.5 8 7" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  fish: (
    <path d="M3 12c3-5 9-6 13-2l4-3v10l-4-3c-4 4-10 3-13-2zM7.5 11.5h.01" />
  ),
  down: <path d="m6 9 6 6 6-6" />,
} satisfies Record<string, ReactNode>;

// Decoration only. The text beside it, or an aria-label, says what it means.
export function Icon({ name }: { name: keyof typeof SHAPES }) {
  return (
    <svg
      aria-hidden="true"
      className="icon"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      viewBox="0 0 24 24"
    >
      {SHAPES[name]}
    </svg>
  );
}
