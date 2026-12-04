import { SiteHeader, SiteFooter } from '@/components/site/SiteChrome';
import type { NativeRouteProps } from './registry';
import { PhotoTool } from './PhotoTool';
import BatchTool from "./BatchTool";
import { batchStrings } from "@/lib/ui-strings";
import { renderCopy } from '@/components/site/renderCopy';
import { uiStringsFor } from '@/lib/ui-strings';

export default function HomePage({ content, config, route }: NativeRouteProps) {
  return <><SiteHeader config={config} currentPath={route.path} /><main id="main-content"><div className="stage"><div className="wrap"><h1>{content.h1}</h1><p className="lead">{renderCopy(content.heroText)}</p><PhotoTool t={uiStringsFor(config.language)} /></div></div><article className="wrap home-reading"><BatchTool t={batchStrings} />{content.sections.map(section => <section className="inner-section" id={section.id === 'tool' ? 'photo-input-guide' : section.id} key={section.id}><h2>{section.title}</h2><div><p>{renderCopy(section.body)}</p>{section.items && <ul>{section.items.map(item => <li key={item.title}><strong>{item.title}</strong> {renderCopy(item.body)}</li>)}</ul>}{section.steps && <ol>{section.steps.map(step => <li key={step.title}><strong>{step.title}</strong> {renderCopy(step.body)}</li>)}</ol>}{section.id === 'return-to-tool' && <>{content.faq?.map(({question,answer}) => <details key={question}><summary>{question}</summary><p>{renderCopy(answer)}</p></details>)}{content.ctas?.map(cta => <a className="primary" key={cta.href} href={cta.href}>{cta.label}</a>)}</>}</div></section>)}</article></main><SiteFooter config={config} /></>;
}
