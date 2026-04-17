import { describe, it, expect, vi, beforeEach } from 'vitest';
import { emitEvent } from '../types/events';

describe('GuardianIds Bridge Protocol', () => {
  beforeEach(() => {
    vi.stubGlobal('window', {
      parent: {
        postMessage: vi.fn(),
      },
      location: { origin: 'http://localhost' },
    });
  });

  it('should emit a READY event through postMessage', () => {
    const event = { type: 'READY' as const, sessionId: 'test', timestamp: 'now' };
    emitEvent(event);
    
    expect(window.parent.postMessage).toHaveBeenCalledWith(
      JSON.stringify(event),
      "*"
    );
  });

  it('should sign and emit a SUCCESS event', () => {
    const event = { 
      type: 'SUCCESS' as const, 
      sessionId: 'test', 
      timestamp: 'now', 
      payload: { id: 'verified' },
      signature: 'mock_sig' 
    };
    emitEvent(event);
    
    expect(window.parent.postMessage).toHaveBeenCalledWith(
      JSON.stringify(event),
      "*"
    );
  });
});
