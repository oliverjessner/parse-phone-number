import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { chromium, firefox, webkit } from 'playwright';
import { startServer } from './serve-playground.js';

const root=fileURLToPath(new URL('../',import.meta.url));
const service=await startServer();
await mkdir(path.join(root,'reports'),{recursive:true});
const results={};
try{
  for(const [name,browserType] of Object.entries({chromium,firefox,webkit})){
    let browser;
    try{
      browser=await browserType.launch({headless:true});
      const page=await browser.newPage({viewport:{width:1280,height:960},colorScheme:'light',...(name==='chromium'?{permissions:['clipboard-write']}: {})});
      const errors=[];
      const externalRequests=[];
      page.on('pageerror',error=>errors.push(error.message));
      page.on('request',request=>{if(!request.url().startsWith(service.url+'/'))externalRequests.push(request.url());});
      page.on('response',response=>{if(response.status()>=400)errors.push(`HTTP ${response.status()}: ${response.url()}`);});
      await page.goto(service.url,{waitUntil:'networkidle'});
      await page.waitForFunction(()=>document.querySelector('#overall')?.textContent==='valid');
      const contract=await page.evaluate(async()=>{
        const {createPhoneParser}=await import('/src/index.js');
        const {default:AT}=await import('/countries/AT.js');
        const {default:IT}=await import('/countries/IT.js');
        const {phoneParser}=await import('/src/all.js');
        const {editPhoneInput}=await import('/src/input.js');
        const {extractPhoneNumbers}=await import('/src/extract.js');
        const phone=createPhoneParser({countries:[AT,IT]});
        const input='+'+AT.callingCode+AT.types.fixedLine.example;
        const parsed=phone.parse(input);
        const italy=phone.parse('+'+IT.callingCode+IT.types.fixedLine.example);
        const text='📞 Office '+input+'; thank you.';
        const matches=extractPhoneNumbers(text,{parser:phone});
        const edits=editPhoneInput(phone,{value:'',selectionStart:0,selectionEnd:0},{inputType:'insertFromPaste',data:input},{defaultCountry:'AT'});
        return {userAgent:navigator.userAgent,mapGetOrInsertComputed:typeof Map.prototype.getOrInsertComputed,
          parse:parsed.ok,strict:phone.validate(input).status,allAgreement:JSON.stringify(parsed)===JSON.stringify(phoneParser.parse(input)),
          italyLeadingZero:italy.ok && italy.value.nationalNumber.startsWith('0'),
          originalPositions:matches.length===1 && text.slice(matches[0].start,matches[0].end)===matches[0].raw,
          edited:typeof edits.value==='string', format:parsed.ok?phone.format(parsed.value,{format:'E.164'}):'',input};
      });
      assert.equal(contract.mapGetOrInsertComputed,'function');
      assert.equal(contract.parse,true);
      assert.equal(contract.strict,'valid');
      assert.equal(contract.allAgreement,true);
      assert.equal(contract.italyLeadingZero,true);
      assert.equal(contract.originalPositions,true);
      assert.equal(contract.edited,true);
      assert.equal(contract.format,contract.input);
      await page.getByRole('button',{name:'Italy',exact:true}).click();
      await page.waitForFunction(()=>document.querySelector('#overall').textContent==='valid');
      assert.match(await page.locator('#identity').textContent(),/^IT/u);
      await page.getByRole('button',{name:'Copy reproduction',exact:true}).click();
      await page.waitForFunction(()=>document.querySelector('#copy-status').textContent==='Copied');
      await page.setViewportSize({width:375,height:850});
      const mobile=await page.evaluate(()=>({width:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth}));
      assert.ok(mobile.scrollWidth<=mobile.width,`${name}: mobile page has horizontal overflow`);
      await page.screenshot({path:path.join(root,'reports',`playground-${name}-mobile.png`),fullPage:true});
      await page.setViewportSize({width:1280,height:960});
      await page.screenshot({path:path.join(root,'reports',`playground-${name}.png`),fullPage:true});
      await page.goto(service.url+'/examples/input.html',{waitUntil:'networkidle'});
      await page.locator('#phone').fill('');
      await page.locator('#phone').pressSequentially('0664123456');
      const editValue=await page.locator('#phone').inputValue();
      assert.ok(editValue.length>0);
      await page.locator('#phone').press('ArrowLeft');
      const before=await page.locator('#phone').evaluate(element=>element.selectionStart);
      await page.locator('#phone').press('Backspace');
      const after=await page.locator('#phone').evaluate(element=>({caret:element.selectionStart,length:element.value.length}));
      assert.ok(after.caret<=before,'backspace must not send cursor to the end');
      assert.deepEqual(errors,[]);
      assert.deepEqual(externalRequests,[],'runtime imports must remain offline');
      results[name]={status:'passed',version:browser.version(),...contract,mobile,copyReproduction:'passed',liveInput:{value:editValue,caretAfterBackspace:after.caret},pageErrors:errors,externalRequests};
      console.log(`${name} ${browser.version()}: passed`);
    }catch(error){
      results[name]={status:'failed',message:error.message};
      process.exitCode=1;
      console.error(`${name}: ${error.message}`);
    }finally{await browser?.close();}
  }
}finally{await service.close();}
const report={generatedAt:new Date().toISOString(),node:process.version,mode:'Native browser ESM, no bundler or polyfills',results};
await writeFile(path.join(root,'reports/browsers.json'),JSON.stringify(report,null,2)+'\n');
