import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';

// Vitest runs without globals, so Testing Library's automatic cleanup must be registered here.
afterEach(() => {
  cleanup();
  sessionStorage.clear();
  localStorage.clear();
});
