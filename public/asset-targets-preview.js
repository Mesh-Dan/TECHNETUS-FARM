(() => {
 const ui=window.TechnestusAssetTargets.make({active:()=>true,edit:()=>false,post:()=>false,plan:()=>false,
  async read(){return {
   today:'2026-12-09',targets:[{id:'example',name:'New incubator (sample)',supplier:'Sample supplier',cost:100000,paid:10000,target_on:'2027-02-15'}],
   plans:[{target:'example',hatch:'example-batch',label:'Sample hatch batch',units:350,price:100,costs:15000,share:100,collected:0,used:0}],
   events:[{target:'example',day:'2026-12-09',kind:'payment',reference:'SAMPLE-DEPOSIT',amount:10000}]
  };}});
 const node=document.getElementById('sample'); ui.mount(node);
 const open=new MutationObserver(()=>{const b=node.querySelector('[data-at="open"]');if(b){open.disconnect();b.click();}});
 open.observe(node,{childList:true,subtree:true});
})();
