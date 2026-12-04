'use client';
import { useEffect, useRef } from 'react';
import { track } from '@/lib/site-events';

export default function SiteEvents() {
  const last = useRef('');
  useEffect(() => {
    if (last.current === location.pathname) return;
    last.current = location.pathname;
    const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    const external = !document.referrer || new URL(document.referrer).host !== location.host;
    track('page_view', external && navigation?.type !== 'reload' ? { entrance: true } : {});
    if (last.current === '/pricing/') track('price_view');
  }, []);
  return null;
}
