// In an installed application, use '@oliverj/parse-phone-number' and its /input and /countries subpaths.
import { createPhoneParser } from '../src/index.js';
import AT from '../countries/AT.js';
import DE from '../countries/DE.js';
import CH from '../countries/CH.js';
import { editPhoneInput } from '../src/input.js';

const parser=createPhoneParser({countries:[AT,DE,CH]});
const input=document.querySelector('#phone');
const country=document.querySelector('#country');
const result=document.querySelector('#result');
const options=()=>({defaultCountry:country.value,mode:input.value.startsWith('+')?'international':'national'});
const show=()=>{result.textContent=JSON.stringify(parser.validate(input.value,{defaultCountry:country.value}),null,2);};

function edit(operation){
  const next=editPhoneInput(parser,{value:input.value,selectionStart:input.selectionStart,selectionEnd:input.selectionEnd},operation,options());
  input.value=next.value;
  input.setSelectionRange(next.selectionStart,next.selectionEnd);
  show();
}
input.addEventListener('beforeinput',event=>{
  // Let the browser own composition, history, and any unsupported editing operations.
  if(event.isComposing || !event.cancelable || !/^(?:insertText|insertFromPaste|insertReplacementText|deleteContentBackward|deleteContentForward|deleteByCut)$/u.test(event.inputType))return;
  const data=event.data ?? event.dataTransfer?.getData('text/plain') ?? null;
  if(event.inputType==='insertFromPaste' && data===null)return;
  if(data && input.value.length - (input.selectionEnd-input.selectionStart) + data.length>1024)return;
  event.preventDefault();
  edit({inputType:event.inputType,data});
});
input.addEventListener('input',show);
input.addEventListener('compositionend',()=>edit({inputType:'format'}));
country.addEventListener('change',()=>edit({inputType:'format'}));
show();
