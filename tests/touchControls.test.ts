import { describe, expect, it } from 'vitest';
import { detectTouchFirstDevice } from '../src/ui/touchControls';

describe('iPhone & iPad Touch Controls Detection', () => {
  it('detects iPhone Safari as a touch-first iOS device', () => {
    const res = detectTouchFirstDevice({
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
      maxTouchPoints: 5,
      coarsePointer: true,
      anyCoarsePointer: true,
      hasFinePointer: false,
      search: '',
    });
    expect(res.isTouchDevice).toBe(true);
    expect(res.isIOSOrIPadOS).toBe(true);
    expect(res.forcedByQuery).toBeNull();
  });

  it('detects iPadOS 13+ Safari (Macintosh UA + multi-touch) as a touch-first device', () => {
    const res = detectTouchFirstDevice({
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
      maxTouchPoints: 5,
      coarsePointer: true,
      anyCoarsePointer: true,
      hasFinePointer: false,
      search: '',
    });
    expect(res.isTouchDevice).toBe(true);
    expect(res.isIOSOrIPadOS).toBe(true);
  });

  it('does NOT falsely enable touch controls on desktop Mac or Windows without touch', () => {
    const res = detectTouchFirstDevice({
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      maxTouchPoints: 0,
      coarsePointer: false,
      anyCoarsePointer: false,
      hasFinePointer: true,
      search: '',
    });
    expect(res.isTouchDevice).toBe(false);
    expect(res.isIOSOrIPadOS).toBe(false);
  });

  it('honors ?touch=1 and ?touch=0 query overrides', () => {
    const forcedOn = detectTouchFirstDevice({
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64)',
      maxTouchPoints: 0,
      coarsePointer: false,
      search: '?touch=1',
    });
    expect(forcedOn.forcedByQuery).toBe('on');

    const forcedOff = detectTouchFirstDevice({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)',
      maxTouchPoints: 5,
      coarsePointer: true,
      search: '?touch=0',
    });
    expect(forcedOff.forcedByQuery).toBe('off');
  });
});
