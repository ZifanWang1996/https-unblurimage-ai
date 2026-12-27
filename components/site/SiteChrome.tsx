'use client';

import Image from 'next/image';
import { usePathname } from 'next/navigation';
import type { SiteConfig } from '@/lib/site-config';
import { chromeWords as t } from '@/lib/ui-strings';

type ChromeProps = { config: SiteConfig; currentPath: string };

function Brand({ config }: { config: SiteConfig }) {
  return <a className="chrome-brand" href="/">
    {config.brandLogo && <Image src={config.brandLogo} alt="" width={30} height={30} unoptimized />}
    <span>{config.brandName}</span>
  </a>;
}

export function SiteHeader({ config }: ChromeProps) {
  const currentPath = usePathname() ?? '/';
  const normalize = (path: string) => path.replace(/\/$/, '') || '/';
  const links = config.nav.map(({ label, href }) => <a key={href} href={href} aria-current={normalize(href) === normalize(currentPath) ? 'page' : undefined}>{label}</a>);
  return <header className="site-header">
    <a className="skip-link" href="#main-content">{t.skip}</a>
    <div className="wrap chrome-bar">
      <Brand config={config} />
      <div className="chrome-desktop"><nav aria-label={t.navigation}>{links}</nav></div>
      <details className="chrome-mobile">
        <summary>{t.menu}</summary>
        <div className="chrome-menu"><nav aria-label={t.navigation}>{links}</nav></div>
      </details>
    </div>
  </header>;
}

export function SiteFooter({ config }: { config: SiteConfig }) {
  return <footer className="site-footer">
    <div className="wrap footer-grid">
      <div><Brand config={config} />{config.footerNote && <p>{config.footerNote}</p>}</div>
      {(config.footerGroups ?? []).map(group => <nav key={group.title} aria-label={group.title}><h2>{group.title}</h2><ul>{group.links.map(link => <li key={link.href}><a href={link.href}>{link.label}</a></li>)}</ul></nav>)}
    </div>
  </footer>;
}
