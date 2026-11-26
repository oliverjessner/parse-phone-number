import { phoneParser as phone } from '../src/all.js';
import { editPhoneInput } from '../src/input.js';
import { extractPhoneNumbers } from '../src/extract.js';

const byId = id => document.getElementById(id);
const input = byId('phone');
const country = byId('country');
const profile = byId('profile');
const inputFormat = byId('format-input');
const text = byId('text');
const options = () => ({...(country.value ? {defaultCountry:country.value} : {}),profile:profile.value});
const json = value => JSON.stringify(value,null,2);
const example = id => {
  const data = phone.getCountryMetadata(id);
  const rules = data.types.fixedLine ?? data.types.tollFree ?? Object.values(data.types).find(rule=>rule.example);
  return '+' + data.callingCode + rules.example;
};

function render() {
  const parsed = phone.parse(input.value, options());
  const validation = phone.validate(input.value, options());
  byId('overall').textContent = validation.status;
  byId('overall').dataset.status = validation.status;
  byId('profile-label').textContent = validation.profile;
  byId('input-state').textContent = input.value ? (parsed.ok ? 'parseable' : 'not parsed') : 'empty';
  for (const format of ['E.164','national','international','tel']) byId(format === 'E.164' ? 'e164' : format).textContent = parsed.ok ? phone.format(parsed.value,{format}) : '—';
  byId('identity').textContent = parsed.ok ? `${parsed.value.country ?? 'Non-geographic'} / ${parsed.value.type.types.join(', ') || parsed.value.type.status}` : '—';
  byId('parsed').textContent = json(parsed);
  byId('diagnostics').textContent = json({diagnostics:parsed.diagnostics,...(parsed.ok ? {normalization:parsed.value.normalization} : {error:parsed.error})});
  byId('metadata').textContent = json(phone.getMetadataInfo());
  const checks = byId('checks');
  checks.replaceChildren();
  for (const [name,check] of Object.entries(validation.checks)) {
    const element = document.createElement('div');element.className='check';
    const title = document.createElement('span');title.className='check-title';title.textContent={syntax:'Syntax',length:'Possible length',numberingPlan:'Numbering plan',policy:'Application policy'}[name] ?? name;
    const status = document.createElement('span');status.className='badge';status.dataset.status=check.status;status.textContent=check.status.replaceAll('_',' ');
    element.append(title,status);
    if (check.reasons.length) {const reasons=document.createElement('p');reasons.textContent=check.reasons.map(reason=>typeof reason === 'string' ? reason : json(reason)).join(' · ');element.append(reasons);}
    checks.append(element);
  }
  renderExtraction();
}

function renderExtraction() {
  const rejected=[];
  const matches=extractPhoneNumbers(text.value,{parser:phone,...(country.value?{defaultCountry:country.value}:{}),diagnostics:true,onRejected:candidate=>rejected.push(candidate)});
  byId('matches').replaceChildren();
  for (const match of matches) {
    const row=document.createElement('div');row.className='match';
    const number=document.createElement('span');number.textContent=match.parsed.number;
    const origin=document.createElement('code');origin.textContent=`[${match.start}, ${match.end}) ${JSON.stringify(match.raw)}`;
    row.append(number,origin);byId('matches').append(row);
  }
  const note=document.createElement('p');note.className='empty';note.textContent=`${matches.length} match${matches.length===1?'':'es'} · ${rejected.length} rejected candidate${rejected.length===1?'':'s'}`;byId('matches').append(note);
}

function applyEdit(operation) {
  const result=editPhoneInput(phone,{value:input.value,selectionStart:input.selectionStart,selectionEnd:input.selectionEnd},operation,{...(country.value?{defaultCountry:country.value}:{}),mode:input.value.startsWith('+')?'international':'national'});
  input.value=result.value;
  input.setSelectionRange(result.selectionStart,result.selectionEnd);
  render();
}

input.addEventListener('beforeinput',event=>{
  if(!inputFormat.checked || event.isComposing || !event.cancelable || !/^(?:insertText|insertFromPaste|insertReplacementText|deleteContentBackward|deleteContentForward|deleteByCut)$/u.test(event.inputType))return;
  const data=event.data ?? event.dataTransfer?.getData('text/plain') ?? null;
  if(event.inputType==='insertFromPaste' && data===null)return;
  if(data && input.value.length - (input.selectionEnd-input.selectionStart) + data.length>1024)return;
  event.preventDefault();applyEdit({inputType:event.inputType,data});
});
input.addEventListener('input',render);
input.addEventListener('compositionend',()=>{if(inputFormat.checked)applyEdit({inputType:'format'});else render();});
country.addEventListener('change',()=>{if(inputFormat.checked)applyEdit({inputType:'format'});else render();});
profile.addEventListener('change',render);
inputFormat.addEventListener('change',()=>{if(inputFormat.checked)applyEdit({inputType:'format'});});
text.addEventListener('input',renderExtraction);
for(const button of document.querySelectorAll('[data-example]'))button.addEventListener('click',()=>{input.value=example(button.dataset.example);if(button.dataset.example!=='001-800')country.value=button.dataset.example;render();});
byId('copy').addEventListener('click',async()=>{
  const reproduction=`// Metadata: ${phone.getMetadataInfo().source} ${phone.getMetadataInfo().version}\nimport { parsePhoneNumber, validatePhoneNumber } from '@oliverj/parse-phone-number/all';\n\nconst input = ${json(input.value)};\nconst options = ${json(options())};\nconsole.log(parsePhoneNumber(input, options));\nconsole.log(validatePhoneNumber(input, options));\n`;
  try{await navigator.clipboard.writeText(reproduction);byId('copy-status').textContent='Copied';}catch{byId('copy-status').textContent='Clipboard unavailable';}
});
input.value=example('AT');
text.value=`Austria: ${example('AT')}; Italy: ${example('IT')}.`;
render();
