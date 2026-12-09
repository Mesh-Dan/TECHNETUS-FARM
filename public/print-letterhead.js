(() => {
  'use strict';
  const logo = new URL('./images/technestus-logo.jpeg', location.href).href
    .replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  const css = `
    .tn-letterhead{box-sizing:border-box;display:flex;align-items:center;gap:14px;padding:0 0 10px;margin:0 0 16px;border-bottom:3px solid #C99B24;color:#25351B;break-inside:avoid;break-after:avoid}
    .tn-letterhead img{display:block;flex:none;width:62px;height:62px;object-fit:contain}
    .tn-letterhead strong{display:block;color:#315C26;font:bold 19px/1.2 Arial,sans-serif;letter-spacing:.02em}
    .tn-letterhead span{display:block;font:12px/1.45 Arial,sans-serif;margin-top:2px}
    .tn-letterhead--compact{gap:6px;padding-bottom:3px;margin:0;border-width:1px}
    .tn-letterhead--compact img{width:27px;height:27px}
    .tn-letterhead--compact strong{font-size:11px;letter-spacing:0}
    .tn-letterhead--compact span{font-size:9px;margin-top:0}
    #tn-standard-letterhead{display:none}
    @media print{
      body:has(#erp-dova-credit:not([hidden])) #tn-standard-letterhead{display:block}
      body:has(#modal.show .doc) > .layout{display:none!important}
      body:has(#modal.show .doc) #modal .dialogtop{display:none!important}
      .tn-letterhead{print-color-adjust:exact;-webkit-print-color-adjust:exact}
    }`;
  function markup(variant) {
    const compact = variant === 'compact';
    return '<div class="tn-letterhead'+(compact?' tn-letterhead--compact':'')+'">'+
      '<img src="'+logo+'" alt="" width="'+(compact?27:62)+'" height="'+(compact?27:62)+'">'+
      '<div><strong>Technestus Investment Farm</strong><span>Possibilities Ahead</span>'+
      (compact?'':'<span>Poultry Farming &amp; Hatchery Services · Kisii, Kenya</span><span>Tel: 0755 806 572 / 0720 725 329</span>')+
      '</div></div>';
  }
  const style = document.createElement('style');
  style.textContent = css;
  document.head.append(style);
  const slot = document.getElementById('tn-standard-letterhead');
  if (slot) slot.innerHTML = markup();
  window.TechnestusLetterhead = Object.freeze({markup, css});
})();
