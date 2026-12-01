// Shared, server-side implementation extracted from tested P2/P3/pre-P4 candidates.
// Candidate image screening before storage/decoding. Not a full image parser.
export function validatePrivateImage(bytes,mime){
 const bad=()=>{throw new Error('invalid_image')};
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 const size=(w,h)=>{if(!Number.isSafeInteger(w)||!Number.isSafeInteger(h)||w<1||h<1||w*h>12000000)bad()};
 if(mime==='image/png'){
  if(bytes.length<45||![137,80,78,71,13,10,26,10].every((n,i)=>bytes[i]===n))bad();
  let off=8,header=false,data=false,end=false;
  while(off+12<=bytes.length){
   const len=v.getUint32(off),type=String.fromCharCode(...bytes.subarray(off+4,off+8));
   if(len>bytes.length-off-12)bad();
   if(!header){if(type!=='IHDR'||len!==13)bad();size(v.getUint32(off+8),v.getUint32(off+12));header=true}
   else if(type==='IHDR'||['acTL','fcTL','fdAT'].includes(type))bad();
   if(type==='IDAT')data=true;
   off+=12+len;
   if(type==='IEND'){if(len!==0||!data||off!==bytes.length)bad();end=true;break}
  }
  if(!header||!end)bad();
 }else if(mime==='image/jpeg'){
  if(bytes.length<12||bytes[0]!==255||bytes[1]!==216||bytes.at(-2)!==255||bytes.at(-1)!==217)bad();
  let i=2,frame=false,scan=false;
  while(i+4<=bytes.length){
   if(bytes[i++]!==255)bad();while(i<bytes.length&&bytes[i]===255)i++;
   const marker=bytes[i++];if(i+2>bytes.length||marker===217||marker===216||marker===0)bad();
   const len=v.getUint16(i);if(len<2||i+len>bytes.length)bad();
   if([192,193,194].includes(marker)){if(len<8||frame)bad();size(v.getUint16(i+5),v.getUint16(i+3));frame=true}
   if(marker===218){scan=true;break}
   i+=len;
  }
  if(!frame||!scan)bad();
 }else bad();
}
