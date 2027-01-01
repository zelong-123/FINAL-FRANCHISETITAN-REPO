// One lock for every window that stops the page behind it from scrolling.
//
// Windows open on top of each other and can close at the same moment, the outer one first. When each
// remembered the overflow it found, the inner one put "hidden" back and the page stayed locked. Here the
// locks are counted: the first saves the page's own overflow, the last one to close puts it back.
const locks = new WeakMap();

/** Stops `element` from scrolling. Returns the release; calling it twice is harmless. */
export function lockScroll(element = document.body) {
  const lock = locks.get(element) ?? { count: 0, before: '' };
  if (lock.count === 0) {
    lock.before = element.style.overflow;
    element.style.overflow = 'hidden';
  }
  lock.count += 1;
  locks.set(element, lock);
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    lock.count -= 1;
    if (lock.count === 0) element.style.overflow = lock.before;
  };
}
