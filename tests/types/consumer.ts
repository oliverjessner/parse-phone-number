import { createPhoneParser, PhoneParseError, type PhoneNumber, type ParseResult, type ValidationResult } from '@oliverj/parse-phone-number';
import AT from '@oliverj/parse-phone-number/countries/AT';
import DE from '@oliverj/parse-phone-number/countries/DE';
import { parsePhoneNumber, parsePhoneNumberOrThrow, validatePhoneNumber, formatPhoneNumber, phoneParser } from '@oliverj/parse-phone-number/all';
import { editPhoneInput, createPhoneInput } from '@oliverj/parse-phone-number/input';
import { extractPhoneNumbers, iteratePhoneNumbers } from '@oliverj/parse-phone-number/extract';

const phone = createPhoneParser({ countries: [AT, DE] });
const result: ParseResult = phone.parse('+431234567890', {defaultCountry:'AT'});
if (result.ok) {
  const number: PhoneNumber = result.value;
  const formatted: string = phone.format(number, {format:'tel'});
  const validation: ValidationResult = phone.validate(number, {profile:'strict',allowedCountries:['AT'],allowedTypes:['fixedLine']});
  console.log(formatted, validation.checks.length.status);
} else {
  const code: string = result.error.code;
  console.log(code);
}
const parsed = parsePhoneNumberOrThrow('+431234567890');
formatPhoneNumber(parsed, {format:'E.164'});
parsePhoneNumber('123');
validatePhoneNumber('123', {profile:'possible'});
phoneParser.getMetadataInfo();
const editable = createPhoneInput(phone);
editable.edit({value:'',selectionStart:0,selectionEnd:0},{inputType:'insertText',data:'0'},{defaultCountry:'AT'});
editPhoneInput(phone,{value:'0',selectionStart:1,selectionEnd:1},{inputType:'deleteContentBackward'},{mode:'national',defaultCountry:'AT'});
for (const match of iteratePhoneNumbers('Call +431234567890', {parser:phone})) {
  const original: string = match.raw;
  console.log(original, match.parsed.number, match.validation.status);
}
extractPhoneNumbers('Call +431234567890', {parser:phone,diagnostics:true,onRejected: candidate => console.log(candidate.raw)});
try { phone.parseOrThrow('invalid'); } catch (error) { if (error instanceof PhoneParseError) console.log(error.code); }
// Untrusted form values are accepted and receive a typed failure result.
const numericInput: ParseResult = phone.parse(431234567890);
console.log(numericInput.ok);
// @ts-expect-error Validation profiles are a closed union.
phone.validate('123', {profile:'relaxed'});
// @ts-expect-error Formatting modes are a closed union.
phone.format(parsed, {format:'guess'});
