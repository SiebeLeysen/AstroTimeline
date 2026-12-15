import type { ReactNode } from "react";

interface Props {
  // Small label above the title. Library pages leave it out: their tabs sit there instead.
  eyebrow?: string;
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
}

// The one header every page uses, so titles and margins line up across the app.
export function PageHeader({ eyebrow, title, subtitle, actions }: Props) {
  return (
    <header className="header">
      <div>
        {eyebrow && <span className="eyebrow">{eyebrow}</span>}
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>

      {actions && <div className="header-actions">{actions}</div>}
    </header>
  );
}
