console.log("=== JEST SETUP LOADED ===");

require('@testing-library/jest-dom');

// Globally mock HTMLVideoElement.prototype.play to return a resolved Promise in JSDOM
Object.defineProperty(HTMLVideoElement.prototype, 'play', {
  value: jest.fn().mockResolvedValue(undefined),
  writable: true,
  configurable: true,
});

// Globally mock HTMLCanvasElement.prototype.getContext to return a stub 2D context to avoid JSDOM canvas exceptions
Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
  value: jest.fn().mockReturnValue({
    drawImage: jest.fn(),
    getImageData: jest.fn().mockReturnValue({
      data: new Uint8ClampedArray(),
      width: 0,
      height: 0,
    }),
    putImageData: jest.fn(),
    createImageData: jest.fn(),
  }),
  writable: true,
  configurable: true,
});

console.log("HTMLCanvasElement getContext is mocked:", HTMLCanvasElement.prototype.getContext !== undefined);
