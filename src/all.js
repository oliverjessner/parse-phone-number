import countries from '../data/all.js';
import { createPhoneParser } from './index.js';

export { PhoneParseError, createPhoneParser } from './index.js';
export const phoneParser = createPhoneParser({ countries });
export const parsePhoneNumber = phoneParser.parse;
export const parsePhoneNumberOrThrow = phoneParser.parseOrThrow;
export const validatePhoneNumber = phoneParser.validate;
export const formatPhoneNumber = phoneParser.format;
export const getMetadataInfo = phoneParser.getMetadataInfo;
