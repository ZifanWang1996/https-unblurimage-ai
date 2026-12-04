import { SiteHeader, SiteFooter } from '@/components/site/SiteChrome';
import { renderCopy } from '@/components/site/renderCopy';
import type { NativeRouteProps } from './registry';
import ContactForm from './ContactForm';

export default function ContactPage({route,content,config}:NativeRouteProps){
 return <><SiteHeader config={config} currentPath={route.path}/><main id="main-content" className="wrap policy contact-page"><header className="policy-intro"><h1>{content.h1}</h1><p>{renderCopy(content.heroText)}</p></header><div className="contact-layout"><ContactForm/><div className="contact-notes">{content.sections.map(s=><section id={s.id} key={s.id}><h2>{s.title}</h2><p>{renderCopy(s.body)}</p></section>)}</div></div></main><SiteFooter config={config}/></>;
}
