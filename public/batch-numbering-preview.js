(()=>{
 const labels=[['Egg Batches','TCEG'],['Hatchery','TCHT'],['Brooding','TCBR'],['Bird Stock','TCBS'],['Outsourced batches','TCOS']];
 const body=document.querySelector('tbody');
 for(const [name,prefix] of labels){
  const row=document.createElement('tr');
  row.innerHTML='<th scope="row">'+name+'</th><td><input type="text" maxlength="10" value="'+prefix+'" aria-label="'+name+' prefix"></td><td><input type="number" min="1" max="999999999" value="1" aria-label="'+name+' next number"></td><td><code aria-live="polite"></code></td>';
  const [first,next]=row.querySelectorAll('input');
  const display=()=>{first.value=first.value.toUpperCase();row.querySelector('code').textContent=/^[A-Z][A-Z0-9]{1,9}$/.test(first.value)&&Number.isInteger(next.valueAsNumber)&&next.valueAsNumber>0&&next.valueAsNumber<=999999999?first.value+'-'+String(next.valueAsNumber).padStart(3,'0'):'Check format';};
  row.addEventListener('input',display);body.append(row);display();
 }
})();
