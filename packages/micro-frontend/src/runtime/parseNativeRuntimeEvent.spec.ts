import { describe, expect, it } from 'vitest';
import { InvalidNativeRuntimeEventError } from './errors';
import { parseNativeRuntimeEvent } from './parseNativeRuntimeEvent';

describe('parseNativeRuntimeEvent', () => {
  it('parses the public session lifecycle events', () => {
    expect(
      parseNativeRuntimeEvent({
        name: 'openApp',
        params: {
          appName: 'cart',
          scheme: 'granite://cart/products/1',
          sessionId: 'session-1',
        },
      })
    ).toEqual({
      name: 'openApp',
      params: {
        appName: 'cart',
        scheme: 'granite://cart/products/1',
        sessionId: 'session-1',
      },
    });

    expect(
      parseNativeRuntimeEvent({
        name: 'sessionVisibilityChanged',
        params: { isVisible: false, sessionId: 'session-1' },
      })
    ).toEqual({
      name: 'sessionVisibilityChanged',
      params: { isVisible: false, sessionId: 'session-1' },
    });
  });

  it.each([true, false])('keeps the visibility an openApp event carries (%s)', (isVisible) => {
    const params = { appName: 'cart', scheme: 'granite://cart', sessionId: 'session-1', isVisible };

    expect(parseNativeRuntimeEvent({ name: 'openApp', params })).toEqual({ name: 'openApp', params });
  });

  it.each(['true', 1, null])('rejects an openApp visibility that is not a boolean (%s)', (isVisible) => {
    const params = { appName: 'cart', scheme: 'granite://cart', sessionId: 'session-1', isVisible };

    expect(() => parseNativeRuntimeEvent({ name: 'openApp', params: params as never })).toThrow(
      InvalidNativeRuntimeEventError
    );
  });

  it('rejects unknown events and missing required parameters', () => {
    expect(() => parseNativeRuntimeEvent({ name: 'unknown', params: {} })).toThrow(InvalidNativeRuntimeEventError);
    expect(() =>
      parseNativeRuntimeEvent({
        name: 'closeApp',
        params: {},
      })
    ).toThrow(InvalidNativeRuntimeEventError);
  });
});
