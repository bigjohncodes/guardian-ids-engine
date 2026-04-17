import '@testing-library/react';
import { vi } from 'vitest';

// Global mocks for SDK tests
vi.stubGlobal('navigator', {
  onLine: true,
});

vi.stubGlobal('window', {
  parent: {
    postMessage: vi.fn(),
  },
  location: { origin: 'http://localhost' },
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
});
