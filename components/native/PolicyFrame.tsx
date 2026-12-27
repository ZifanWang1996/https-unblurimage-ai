import { SiteHeader, SiteFooter } from '@/components/site/SiteChrome';
import { renderCopy } from '@/components/site/renderCopy';
import type { NativeRouteProps } from './registry';

export function PolicyFrame({ route, content, config, kind }: NativeRouteProps & { kind: 'privacy' | 'terms' | 'refund' }) {
  return <><SiteHeader config={config} currentPath={route.path}/><main id="main-content" className={`wrap policy policy-${kind}`}><header className="policy-intro"><h1>{content.h1}</h1><p>{renderCopy(content.heroText)}</p></header><div className="policy-copy">{content.sections.map(section => <section key={section.id} id={section.id} aria-labelledby={`${section.id}-title`}><h2 id={`${section.id}-title`}>{section.title}</h2><p>{renderCopy(section.body)}</p></section>)}</div><div className="policy-actions">{content.ctas.map(cta => <a key={cta.href} href={cta.href}>{cta.label}</a>)}</div></main><SiteFooter config={config}/></>;
}
