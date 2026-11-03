import {TextDecoder} from 'node:util';

const utf8=new TextDecoder('utf-8',{fatal:true});
const printable=text=>text.length>0&&[...text].filter(char=>/[^\p{C}]/u.test(char)||/\s/.test(char)).length/[...text].length>.9;
// A malformed byte elsewhere must not hide an independently decodable value.
// Keep invalid bytes untouched and expose each valid contiguous UTF-8 run.
function validUrlRuns(value){
  const bytes=[...value.matchAll(/%([0-9a-f]{2})/gi)].map(match=>Number.parseInt(match[1],16)),out=[];let run=-1,index=0;
  const flush=end=>{if(run>=0){const encoded=value.slice(run*3,end*3);out.push({start:run*3,end:end*3,replacement:decodeURIComponent(encoded)});run=-1;}};
  while(index<bytes.length){const byte=bytes[index],width=byte<128?1:byte>=194&&byte<=223?2:byte>=224&&byte<=239?3:byte>=240&&byte<=244?4:0;let valid=false;
    if(width&&index+width<=bytes.length)try{utf8.decode(Uint8Array.from(bytes.slice(index,index+width)));valid=true;}catch{}
    if(valid){if(run<0)run=index;index+=width;}else{flush(index);index++;}
  }flush(index);return out;
}
function remainingEncoding(text){
  if(/(?:base64|hex|rot13)\s*[:=]|%[0-9a-f]{2}|\\u(?:\{[0-9a-f]{1,6}\}|[0-9a-f]{4})|\\x[0-9a-f]{2}|&#(?:x[0-9a-f]+|\d+);|&(commat|period|colon|sol|amp|lt|gt|quot|apos);/i.test(text))return true;
  if(text.normalize('NFKC').replace(/[\u200b-\u200f\u2060\ufeff]/g,'')!==text)return true;
  for(const match of text.matchAll(/[A-Za-z0-9+/_-]{12,}={0,2}/g)){
    const value=match[0];if(!/[0-9+/_=-]/.test(value)&&value.length<24)continue;
    try{const canonical=value.replaceAll('-','+').replaceAll('_','/'),buffer=Buffer.from(canonical,'base64');if(buffer.toString('base64').replace(/=+$/,'')===canonical.replace(/=+$/,'')&&printable(utf8.decode(buffer)))return true;}catch{}
  }
  for(const match of text.matchAll(/(?:0x)?[0-9a-fA-F]{16,}/g)){
    const value=match[0].replace(/^0x/i,'');try{if(value.length%2===0&&printable(utf8.decode(Buffer.from(value,'hex'))))return true;}catch{}
  }
  return false;
}
/** Bounded local decoding. The returned text and spans are private IPC data. */
export function decodeVariants(input,{maxDepth=3,maxVariants=16,maxBytes=65536,maxInputBytes=16384}={}){
  const text=String(input??''),variants=[],issues=[];
  if(Buffer.byteLength(text)>maxInputBytes)return{variants,issues:['INPUT_LIMIT'],limitsExceeded:true,failClosed:true};
  const seen=new Set([text]);let bytes=0;
  const add=(parent,start,end,replacement,encoding)=>{
    if(!printable(replacement))return;
    const value=parent.text.slice(0,start)+replacement+parent.text.slice(end);
    if(seen.has(value))return;
    const size=Buffer.byteLength(value);bytes+=size;
    if(variants.length>=maxVariants||bytes>maxBytes){issues.push('DECODE_LIMIT');return;}
    seen.add(value);variants.push({text:value,encoding,depth:parent.depth+1,originSpan:parent.originSpan??{start,end}});
  };
  const queue=[{text,depth:0,originSpan:null}];
  for(let index=0;index<queue.length;index++){
    const parent=queue[index];if(parent.depth>=maxDepth){if(remainingEncoding(parent.text))issues.push('DECODE_DEPTH_LIMIT');continue;}
    let before=variants.length;
    // Explicit labels provide evidence that a short value is encoded. Keep
    // the longer implicit heuristics below unchanged to avoid decoding normal
    // words and quantities opportunistically.
    for(const match of parent.text.matchAll(/\bbase64\s*[:=]\s*([A-Za-z0-9+/_-]+={0,2})/gi)){
      const value=match[1];if(value.replace(/=+$/,'').length>=12)continue;
      try{const start=match.index+match[0].length-value.length,canonical=value.replaceAll('-','+').replaceAll('_','/'),buffer=Buffer.from(canonical,'base64'),encoded=buffer.toString('base64');if(parent.text[start+value.length]==='='||canonical!==encoded&&canonical!==encoded.replace(/=+$/,''))throw Error();const decoded=utf8.decode(buffer);if(!printable(decoded))throw Error();add(parent,start,start+value.length,decoded,'base64');}catch{issues.push('UNRESOLVED_BASE64');}
    }
    for(const match of parent.text.matchAll(/\bhex\s*[:=]\s*((?:0x)?[0-9a-f]+)/gi)){
      const value=match[1],digits=value.replace(/^0x/i,'');if(digits.length>=16)continue;
      try{if(digits.length%2)throw Error();const decoded=utf8.decode(Buffer.from(digits,'hex'));if(!printable(decoded))throw Error();const start=match.index+match[0].length-value.length;add(parent,start,start+value.length,decoded,'hex');}catch{issues.push('UNRESOLVED_HEX');}
    }
    for(const match of parent.text.matchAll(/(?:[A-Za-z0-9+/_-]{12,}={0,2})/g)){
      const value=match[0],explicit=/base64\s*[:=]\s*$/i.test(parent.text.slice(Math.max(0,match.index-15),match.index));
      if(!explicit&&!/[0-9+/_=-]/.test(value)&&value.length<24)continue;
      try{const canonical=value.replaceAll('-','+').replaceAll('_','/'),buffer=Buffer.from(canonical,'base64');if(buffer.toString('base64').replace(/=+$/,'')!==canonical.replace(/=+$/,''))throw Error();const decoded=utf8.decode(buffer);if(!printable(decoded)){if(explicit)issues.push('UNRESOLVED_BASE64');continue;}add(parent,match.index,match.index+value.length,decoded,'base64');}catch{if(explicit)issues.push('UNRESOLVED_BASE64');}
    }
    for(const match of parent.text.matchAll(/(?:0x)?[0-9a-fA-F]{16,}/g)){
      const value=match[0].replace(/^0x/i,''),explicit=match[0].startsWith('0x')||/hex\s*[:=]\s*$/i.test(parent.text.slice(Math.max(0,match.index-12),match.index));
      try{if(value.length%2)throw Error();const decoded=utf8.decode(Buffer.from(value,'hex'));if(!printable(decoded)){if(explicit)issues.push('UNRESOLVED_HEX');continue;}add(parent,match.index,match.index+match[0].length,decoded,'hex');}catch{if(explicit)issues.push('UNRESOLVED_HEX');}
    }
    if(/%[0-9a-f]{2}/i.test(parent.text))try{add(parent,0,parent.text.length,decodeURIComponent(parent.text),'url');}catch{issues.push('INVALID_URL_ENCODING');for(const match of parent.text.matchAll(/(?:%[0-9a-f]{2})+/gi))for(const run of validUrlRuns(match[0]))add(parent,match.index+run.start,match.index+run.end,run.replacement,'url-valid-run');}
    const entity=parent.text.replace(/&#(x[0-9a-f]+|\d+);|&(commat|period|colon|sol|amp|lt|gt|quot|apos);/gi,(all,number,named)=>{try{return number?String.fromCodePoint(parseInt(number.replace(/^x/i,''),/^x/i.test(number)?16:10)):({commat:'@',period:'.',colon:':',sol:'/',amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"})[named.toLowerCase()];}catch{issues.push('INVALID_HTML_ENTITY');return all;}});
    if(entity!==parent.text)add(parent,0,parent.text.length,entity,'html-entity');
    const unicode=parent.text.replace(/\\u\{([0-9a-f]{1,6})\}|\\u([0-9a-f]{4})|\\x([0-9a-f]{2})/gi,(all,a,b,c)=>{try{return String.fromCodePoint(parseInt(a??b??c,16));}catch{issues.push('INVALID_UNICODE_ESCAPE');return all;}});
    if(unicode!==parent.text)add(parent,0,parent.text.length,unicode,'unicode-escape');
    const normalized=parent.text.normalize('NFKC').replace(/[\u200b-\u200f\u2060\ufeff]/g,'');if(normalized!==parent.text)add(parent,0,parent.text.length,normalized,'unicode-normalization');
    const rot=/\brot13\s*:\s*([^\r\n]+)/i.exec(parent.text);if(rot)add(parent,rot.index,rot.index+rot[0].length,rot[1].replace(/[A-Za-z]/g,char=>String.fromCharCode(char.charCodeAt(0)+(char.toLowerCase()<='m'?13:-13))),'rot13');
    queue.push(...variants.slice(before));
    if(issues.includes('DECODE_LIMIT'))break;
  }
  const uniqueIssues=[...new Set(issues)];
  return{variants,issues:uniqueIssues,limitsExceeded:uniqueIssues.some(issue=>/LIMIT/.test(issue)),failClosed:uniqueIssues.some(issue=>issue==='INPUT_LIMIT'||issue==='DECODE_LIMIT')};
}
