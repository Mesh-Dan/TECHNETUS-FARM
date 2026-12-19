document.getElementById('preview-home').onclick=()=>go('dashboard');
document.getElementById('role').onclick=()=>{
 isStaff=!isStaff;
 sessionUser={id:isStaff?'sample-staff':'sample-owner'};
 document.getElementById('role').textContent=isStaff?'Try owner view':'Try staff view';
 page='dashboard';render();
};
render();
