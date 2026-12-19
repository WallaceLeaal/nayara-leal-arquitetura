// Individual D1 values remain below its 2,000,000-byte row limit.
export const FULL_MAX=1500000, THUMB_MAX=160000, LEGACY_MAX=700000;
export const PACKED_MAX=4+FULL_MAX+THUMB_MAX;
function isWebP(bytes,max){
  if(bytes.length<30||bytes.length>max)return false;
  const marker=i=>String.fromCharCode(...bytes.slice(i,i+4));
  return new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(4,true)===bytes.length-8
    &&marker(0)==="RIFF"&&marker(8)==="WEBP"&&["VP8 ","VP8L","VP8X"].includes(marker(12));
}
export function unpackPhoto(bytes,variants){
  if(!variants)return isWebP(bytes,LEGACY_MAX)?{full:bytes,thumb:null}:null;
  if(bytes.length<4||bytes.length>PACKED_MAX)return null;
  const size=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(0,true);
  if(size<30||size>FULL_MAX||4+size>=bytes.length)return null;
  const full=bytes.slice(4,4+size),thumb=bytes.slice(4+size);
  return isWebP(full,FULL_MAX)&&isWebP(thumb,THUMB_MAX)?{full,thumb}:null;
}
