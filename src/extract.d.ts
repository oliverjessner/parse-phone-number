import type { PhoneParser, PhoneNumber, ValidationResult } from './index.js';

export interface RejectedPhoneCandidate {
  raw: string;
  /** UTF-16 offset in the original text, inclusive. */
  start: number;
  /** UTF-16 offset in the original text, exclusive. */
  end: number;
  reasons: string[];
}

export interface ExtractionOptions {
  parser: PhoneParser;
  defaultCountry?: string;
  /** Validation profile used to accept a candidate; defaults to strict. */
  leniency?: 'strict' | 'possible';
  /** Loose permits adjacent identifier characters and increases false positives. */
  boundary?: 'strict' | 'loose';
  /** Skip date-shaped national candidates such as 2026-11-26; default true. */
  excludeDates?: boolean;
  diagnostics?: boolean;
  onRejected?: (candidate: RejectedPhoneCandidate) => void;
  /** Maximum UTF-16 source length; default 1,000,000. */
  maxTextLength?: number;
  /** Maximum scanned candidates, accepted or rejected; default 10,000. */
  maxCandidates?: number;
  signal?: AbortSignal;
}

export interface PhoneMatch {
  raw: string;
  start: number;
  end: number;
  parsed: PhoneNumber;
  validation: ValidationResult;
}

export function iteratePhoneNumbers(text: string, options: ExtractionOptions): Generator<PhoneMatch, void, unknown>;
export function extractPhoneNumbers(text: string, options: ExtractionOptions): PhoneMatch[];
