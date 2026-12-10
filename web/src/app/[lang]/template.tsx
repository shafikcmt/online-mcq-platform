/** A template remounts on every navigation, so each page eases in (CSS only, honours reduced motion). */
export default function PageTemplate({ children }: { children: React.ReactNode }) {
  return <div className="page-enter">{children}</div>;
}
