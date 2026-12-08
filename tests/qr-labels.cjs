const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict'),jsQR=require('jsqr');
const ctx={window:{}};vm.runInNewContext(fs.readFileSync('public/vendor/qr-generator.min.js','utf8'),ctx);
for(const origin of ['https://technetus-farm.vercel.app','https://technetus-farm-example-technestus.vercel.app']){
 const url=new URL('/',origin);url.searchParams.set('batch','birds.9007199254740991');
 const qr=ctx.window.qrcode(0,'M');qr.addData(url.href,'Byte');qr.make();
 const n=qr.getModuleCount(),pad=4,scale=5,size=(n+2*pad)*scale,pixels=new Uint8ClampedArray(size*size*4).fill(255);
 for(let y=0;y<n;y++)for(let x=0;x<n;x++)if(qr.isDark(y,x))
  for(let j=0;j<scale;j++)for(let i=0;i<scale;i++){const idx=((y+pad)*scale+j)*size*4+((x+pad)*scale+i)*4;pixels[idx]=pixels[idx+1]=pixels[idx+2]=0;}
 assert.equal(jsQR(pixels,size,size).data,url.href);
 assert.match(qr.createSvgTag({cellSize:4,margin:16,scalable:true}),/viewBox=/);
}
console.log('QR decoding passed for live and preview-length URLs, using the shipped encoder.');
