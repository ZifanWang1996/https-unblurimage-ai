import { SiteHeader, SiteFooter } from '@/components/site/SiteChrome';
import { renderCopy } from '@/components/site/renderCopy';
import type { NativeRouteProps } from './registry';

export default function PricingPage({route,content,config}: NativeRouteProps) {
 return <><SiteHeader config={config} currentPath={route.path}/><main id="main-content" className="wrap policy pricing"><header className="policy-intro"><h1>{content.h1}</h1><p>{renderCopy(content.heroText)}</p></header>
 <section aria-label="Photo workflows">
   <p><strong>One photo:</strong> Compare before and after, then save a JPEG for free.</p>
   <p><strong>Batch:</strong> Review each photo and save the set in one ZIP. Subscriptions aren’t available to buy yet.</p>
   <p><a href="/#sample-set">Try the two credited sample photos</a> · The demo ZIP includes only the samples, not your own photos.</p>
 </section>
 {content.sections.map(section => <section className="inner-section" id={section.id} key={section.id}><h2>{section.title}</h2><p>{renderCopy(section.body)}</p>{section.items && <div className="plan-grid">{section.items.filter((_,i)=>i===0||i%2===1).map((item,i)=><article key={item.title}><h3>{item.title}</h3><p className="plan-price">{renderCopy(item.body)}</p>{i>0 && <p>{renderCopy(section.items?.[2*i]?.body ?? '')}</p>}{i>0 && <strong>Coming soon</strong>}{i===0 && content.ctas.map(cta=><a className="primary" key={cta.href} href={cta.href}>{cta.label}</a>)}</article>)}</div>}{section.table && <><div className="table-scroll" tabIndex={0} role="region" aria-label={section.table.caption}><table><caption>{section.table.caption}</caption><thead><tr>{section.table.columns.map(col=><th scope="col" key={col}>{col}</th>)}</tr></thead><tbody>{section.table.rows.map((row,i)=><tr key={i}>{row.cells.map((cell,j)=>j===0?<th scope="row" key={j}>{cell}</th>:<td key={j}>{cell}</td>)}</tr>)}</tbody></table></div>{section.table.lastCheckedAt && <time dateTime={section.table.lastCheckedAt}>{section.table.lastCheckedAt}</time>}</>}{section.id==='faq' && content.faq?.map(({question,answer})=><details key={question}><summary>{question}</summary><p>{renderCopy(answer)}</p></details>)}</section>)}</main><SiteFooter config={config}/></>;
}
