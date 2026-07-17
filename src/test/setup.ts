import '@testing-library/jest-dom/vitest';
import { vi } from 'vitest';

Object.defineProperty(URL, 'createObjectURL', {
  value: vi.fn(() => 'blob:test-download'),
  configurable: true,
});

Object.defineProperty(URL, 'revokeObjectURL', {
  value: vi.fn(),
  configurable: true,
});

Object.defineProperty(window, 'scrollTo', {
  value: vi.fn(),
  configurable: true,
});
