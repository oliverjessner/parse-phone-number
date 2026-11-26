import type { PhoneParser } from './index.js';

export interface PhoneInputState {
  value: string;
  /** UTF-16 string offset. */
  selectionStart: number;
  /** UTF-16 string offset. */
  selectionEnd: number;
}

export interface PhoneInputOperation {
  /** Native beforeinput type, or format/countryChange/compositionEnd. */
  inputType: string;
  data?: string | null;
  isComposing?: boolean;
}

export interface PhoneInputOptions {
  defaultCountry?: string;
  mode?: 'national' | 'international';
}

export interface PhoneInputResult extends PhoneInputState {
  /** Entered digits and leading plus, with an optional ;ext= suffix. */
  normalized: string;
  state: 'empty' | 'incomplete' | 'complete' | 'invalid';
  composing: boolean;
}

export interface PhoneInput {
  edit(state: PhoneInputState, operation: PhoneInputOperation, options?: PhoneInputOptions): PhoneInputResult;
}

export function editPhoneInput(parser: PhoneParser, state: PhoneInputState, operation: PhoneInputOperation, options?: PhoneInputOptions): PhoneInputResult;
export function createPhoneInput(parser: PhoneParser): Readonly<PhoneInput>;
