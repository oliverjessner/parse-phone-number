export interface Diagnostic { code: string; details: Record<string, unknown> }
export interface ParseError { code: string; details: Record<string, unknown> }
export interface ParseOptions { defaultCountry?: string }
export interface NumberType { status: 'known' | 'ambiguous' | 'unknown'; types: string[]; reason?: 'NO_TYPE_MATCH' | 'TYPE_RULES_UNAVAILABLE' }
/** Strings preserve significant zeroes. `number` excludes any extension. */
export interface PhoneNumber {
  number: string;
  country?: string;
  numberingPlan: string;
  countryCallingCode: string;
  nationalNumber: string;
  extension?: string;
  originalInput: string;
  normalization: Diagnostic[];
  type: NumberType;
}
export type ParseResult =
  | { ok: true; value: PhoneNumber; diagnostics: Diagnostic[] }
  | { ok: false; error: ParseError; diagnostics: Diagnostic[] };
export type CheckStatus = 'valid' | 'invalid' | 'unknown' | 'not_checked';
export interface ValidationCheck { status: CheckStatus; reasons: Diagnostic[] }
export interface PlanCoverage {
  readonly id: string;
  readonly validation: 'full' | 'partial' | 'none';
  readonly types: 'full' | 'partial' | 'none';
}
export interface ValidateOptions extends ParseOptions {
  profile?: 'possible' | 'strict';
  allowedCountries?: string[];
  allowedTypes?: string[];
  /** Require the unchanged original input to equal canonical E.164 without an extension. */
  requireCanonical?: boolean;
}
export interface ValidationResult {
  status: 'valid' | 'invalid' | 'unknown';
  profile: 'possible' | 'strict';
  checks: { syntax: ValidationCheck; length: ValidationCheck; numberingPlan: ValidationCheck; policy: ValidationCheck };
  metadata: { source: string | null; version: string | null; coverage: PlanCoverage | readonly PlanCoverage[] };
  value?: PhoneNumber;
  canonicalInput?: boolean;
  diagnostics: Diagnostic[];
  error?: ParseError;
}
export interface FormatOptions { format?: 'national' | 'international' | 'E.164' | 'tel' }
export interface Provenance {
  readonly source: string;
  readonly version: string;
  readonly commit: string;
  readonly sourceDate: string;
  readonly generatedAt: string;
  readonly schemaVersion: number;
  readonly checksum: string;
  readonly [key: string]: unknown;
}
export interface NumberRule {
  readonly pattern: string;
  readonly possibleLengths: readonly number[];
  readonly localOnlyLengths?: readonly number[];
  readonly example?: string;
}
export interface FormatRule {
  readonly pattern: string;
  readonly leadingDigits: readonly string[];
  readonly format: string;
  readonly internationalFormat?: string;
  readonly nationalPrefixFormattingRule?: string;
  readonly nationalPrefixOptionalWhenFormatting?: boolean;
  readonly carrierCodeFormattingRule?: string;
}
export interface CallingCodeRegion {
  readonly id: string;
  readonly country?: string;
  readonly leadingDigits?: string;
  readonly generalPattern: string;
  readonly typesPattern?: string;
  readonly possibleLengths?: readonly number[];
  readonly mainCountryForCode?: boolean;
}
/** Generated JSON-compatible rules; custom reduced rules must mark coverage honestly. */
export interface CountryMetadata {
  readonly id: string;
  readonly country?: string;
  readonly callingCode: string;
  readonly internationalPrefix?: string;
  readonly preferredInternationalPrefix?: string;
  readonly preferredExtnPrefix?: string;
  readonly nationalPrefix?: string;
  readonly nationalPrefixForParsing?: string;
  readonly nationalPrefixTransformRule?: string;
  readonly leadingDigits?: string;
  readonly mainCountryForCode?: boolean;
  readonly general: NumberRule;
  readonly types: Readonly<Record<string, NumberRule>>;
  readonly formats: readonly FormatRule[];
  readonly formatSource?: string;
  readonly noInternationalDialling?: NumberRule;
  readonly callingCodeRegions: readonly CallingCodeRegion[];
  readonly coverage: { readonly validation: 'full' | 'partial' | 'none'; readonly types: 'full' | 'partial' | 'none' };
  readonly provenance: Provenance;
  readonly [key: string]: unknown;
}
export interface MetadataInfo {
  readonly source: string | null;
  readonly version: string | null;
  readonly commit?: string;
  readonly sourceDate?: string;
  readonly generatedAt?: string;
  readonly schemaVersion?: number;
  readonly checksum?: string;
  readonly supportedCountries: readonly string[];
  readonly countries: readonly string[];
  readonly supportedNumberingPlans: readonly string[];
  readonly snapshots: readonly Provenance[];
  readonly coverage: readonly PlanCoverage[];
  readonly [key: string]: unknown;
}
export interface PhoneParser {
  /** Never throws for ordinary invalid user input. Configuration mistakes can throw. */
  parse(input: unknown, options?: ParseOptions): ParseResult;
  parseOrThrow(input: unknown, options?: ParseOptions): PhoneNumber;
  validate(input: unknown, options?: ValidateOptions): ValidationResult;
  /** Formats parsed data; throws PhoneParseError for an unusable number. */
  format(number: PhoneNumber, options?: FormatOptions): string;
  getMetadataInfo(): MetadataInfo;
  getCountryMetadata(id: string): CountryMetadata | undefined;
}
export class PhoneParseError extends Error {
  readonly code: string;
  readonly details: Record<string, unknown>;
  readonly diagnostics: Diagnostic[];
  constructor(error: ParseError, diagnostics?: Diagnostic[]);
}
export interface ParserConfiguration {
  countries: readonly CountryMetadata[];
  /** Exact RFC 3966 context to explicitly known global prefix. No automatic inference. */
  phoneContexts?: Readonly<Record<string, string>>;
}
export function createPhoneParser(configuration?: ParserConfiguration): PhoneParser;
