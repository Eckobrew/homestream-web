// Shared observers bound callback/observer overhead even on long feeds.
const nearby = new Map<Element, (visible: boolean) => void>();
let observer: IntersectionObserver | undefined;
export function observeNearby(element: Element, callback: (visible: boolean) => void) {
  if (typeof IntersectionObserver === 'undefined') { callback(true); return () => {}; }
  observer ||= new IntersectionObserver(entries => entries.forEach(entry => nearby.get(entry.target)?.(entry.isIntersecting)), { rootMargin: '700px 800px' });
  nearby.set(element, callback); observer.observe(element);
  return () => { nearby.delete(element); observer?.unobserve(element); };
}
const visible = new Map<Element, (visible: boolean) => void>();
let exposureObserver: IntersectionObserver | undefined;
export function observeVisible(element: Element, callback: (shown: boolean) => void) {
  if (typeof IntersectionObserver === 'undefined') return () => {};
  exposureObserver ||= new IntersectionObserver(entries => entries.forEach(entry => visible.get(entry.target)?.(entry.isIntersecting && entry.intersectionRatio >= 0.6)), { threshold: [0, 0.6] });
  visible.set(element, callback); exposureObserver.observe(element);
  return () => { visible.delete(element); exposureObserver?.unobserve(element); };
}
