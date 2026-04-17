import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useCamera } from '../hooks/useCamera';

describe('useCamera Hook (Enterprise Ready)', () => {
  it('should initialize in Mock Mode without hardware access', async () => {
    const { result } = renderHook(() => useCamera());
    
    await act(async () => {
      await result.current.startCamera({ mock: true });
    });

    expect(result.current.isLoading).toBe(false);
    expect(result.current.error).toBe(null);
  });

  it('should handle Permission Denied errors gracefully', async () => {
    // Mock navigator.mediaDevices.getUserMedia to throw NotAllowedError
    vi.stubGlobal('navigator', {
      mediaDevices: {
        getUserMedia: vi.fn().mockRejectedValue({ name: 'NotAllowedError', message: 'Permission denied' }),
      },
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 14_0 like Mac OS X)',
    });

    const { result } = renderHook(() => useCamera());

    await act(async () => {
      await result.current.startCamera();
    });

    expect(result.current.error?.code).toBe('CAMERA_PERMISSION_DENIED');
    expect(result.current.error?.retryable).toBe(false);
  });
});
