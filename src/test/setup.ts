import '@testing-library/jest-dom';

/**
 * jsdom implements neither ResizeObserver nor pointer capture, both of which the
 * pane-resizing layout depends on. Stub them so layout components can mount in
 * tests; behaviour that actually depends on measurement is asserted separately.
 */
class ResizeObserverStub implements ResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

globalThis.ResizeObserver ??= ResizeObserverStub;

if (!Element.prototype.setPointerCapture) {
  Element.prototype.setPointerCapture = function setPointerCapture(): void {};
  Element.prototype.releasePointerCapture = function releasePointerCapture(): void {};
  Element.prototype.hasPointerCapture = function hasPointerCapture(): boolean {
    return false;
  };
}
