import { describe, it, expect } from 'vitest';
import fc from 'fast-check';

describe('テスト環境セットアップ確認', () => {
  it('vitest が正常に動作すること', () => {
    expect(1 + 1).toBe(2);
  });

  it('fast-check が正常に動作すること', () => {
    fc.assert(
      fc.property(fc.integer(), fc.integer(), (a, b) => {
        return a + b === b + a;
      })
    );
  });
});
