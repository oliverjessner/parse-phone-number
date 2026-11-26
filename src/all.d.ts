import type { PhoneParser } from './index.js';
export { PhoneParseError, createPhoneParser } from './index.js';
export type * from './index.js';
export const phoneParser: PhoneParser;
export const parsePhoneNumber: PhoneParser['parse'];
export const parsePhoneNumberOrThrow: PhoneParser['parseOrThrow'];
export const validatePhoneNumber: PhoneParser['validate'];
export const formatPhoneNumber: PhoneParser['format'];
export const getMetadataInfo: PhoneParser['getMetadataInfo'];
