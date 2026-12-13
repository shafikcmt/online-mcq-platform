/** A template (unlike a layout) remounts on every navigation, so each panel page eases in. */
export default function PanelTemplate({ children }: { children: React.ReactNode }) {
  return <div className="page-enter">{children}</div>;
}
