/** Exact decimal comparison for textual grading, never a local calculator.
 * Coefficients and decimal scales remain integers; source Number values that
 * have already lost integer precision are unavailable rather than repaired. */
export function unsafeNumericReference(value,seen=new Set()) {
  if(typeof value==='number')return !Number.isFinite(value)||(Number.isInteger(value)&&!Number.isSafeInteger(value));
  if(!value||typeof value!=='object'||seen.has(value))return false;
  seen.add(value);return Object.values(value).some(child=>unsafeNumericReference(child,seen));
}

function decimalParts(value) {
  if(typeof value==='number'&&unsafeNumericReference(value))return null;
  if(!['string','number','bigint'].includes(typeof value))return null;
  const text=String(value).trim().replace(/(?<=\d),(?=\d{3}(?:\D|$))/g,''),match=/^([+-]?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(text);
  if(!match)return null;
  const fraction=match[3]??'',digits=(match[2]+fraction).replace(/^0+(?=\d)/,'');
  if(digits.length>8192)return null;
  const exponent=BigInt(match[4]??'0'),scale=BigInt(fraction.length)-exponent;
  if(scale>8192n||scale< -8192n)return null;
  const coefficient=BigInt(digits)*(match[1]==='-'?-1n:1n);
  return {coefficient,scale:coefficient===0n?0n:scale};
}

export function compareDecimalText(left,right) {
  const a=decimalParts(left),b=decimalParts(right);if(!a||!b)return null;
  const scale=a.scale>b.scale?a.scale:b.scale,difference=a.coefficient*10n**(scale-a.scale)-b.coefficient*10n**(scale-b.scale);
  return difference===0n?0:difference<0n?-1:1;
}

/** Preserve the existing strict absolute <0.005 campaign rubric exactly,
 * including decimal boundary cases, without binary floating-point rounding. */
export function withinDecimalTolerance(left,right,tolerance='0.005') {
  const a=decimalParts(left),b=decimalParts(right),t=decimalParts(tolerance);if(!a||!b||!t||t.coefficient<0n)return false;
  const scale=[a.scale,b.scale,t.scale].reduce((best,value)=>value>best?value:best),difference=a.coefficient*10n**(scale-a.scale)-b.coefficient*10n**(scale-b.scale),absolute=difference<0n?-difference:difference;
  return absolute<t.coefficient*10n**(scale-t.scale);
}
