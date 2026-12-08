"use strict";
// Synthetic fixture only: never contacts Supabase or stores personal data after a reload.
let page = "preview", sessionUser = null, userProfile = null, supabaseClient = null;
let nav = () => {}, render = () => {};
if (location.hostname === "localhost" || location.hostname === "127.0.0.1" ||
    /^technetus-farm-[a-z0-9-]+-technestus\.vercel\.app$/.test(location.hostname)) {
  const people = [
    {id:"dae76267-1b7e-47d7-98f9-2ebc57f9abe1",full_name:"Amina Wekesa",role:"super_admin",active:true},
    {id:"82a02031-329d-4619-8463-f979325285bf",full_name:"Kevin Otieno",role:"employee",active:true}
  ];
  const photos = new Map(), delivered = new Map();
  const entries = [
    {id:"c4c92ecc-02b8-4992-9c09-b77fc6d036b4",sender_id:people[1].id,channel:"general",message:"Can we get the labels ready for the next pickup?",created_at:new Date(Date.now()-240000).toISOString()},
    {id:"8d505ab1-ebee-44b0-90df-13a846f92994",sender_id:people[0].id,channel:"general",message:"Yes. Please check the batch number before printing.",reply_to:"c4c92ecc-02b8-4992-9c09-b77fc6d036b4",created_at:new Date(Date.now()-120000).toISOString()}
  ];
  const name = id => people.find(p=>p.id===id)?.full_name;
  const handlers = new Set();
  supabaseClient = {
    channel() { const item={on(_a,_b,handler){item.handler=handler;return item;},subscribe(){handlers.add(item.handler);return item;}};return item; },
    removeChannel(item) { handlers.delete(item.handler); },
    async rpc(method, a) {
      const me = sessionUser.id;
      let data = null;
      if (method==="team_chat_history") {
        data=entries.filter(m=>m.channel===a.p_channel).slice(-100).map(m=>{
          const reply=entries.find(e=>e.id===m.reply_to && e.channel===m.channel);
          return {...m,sender_name:name(m.sender_id),reply_name:reply && name(reply.sender_id),reply_message:reply?.message.slice(0,140),
            avatar_revision:photos.get(m.sender_id)?.revision,delivered_at:m.sender_id===me ? delivered.get(m.id) : null};
        });
      } else if (method==="team_chat_send") {
        if (!entries.some(m=>m.id===a.p_id)) {
          const row={id:a.p_id,sender_id:me,channel:a.p_channel,message:a.p_message,reply_to:a.p_reply_to,created_at:new Date().toISOString()};
          entries.push(row);
          setTimeout(()=>handlers.forEach(h=>h({new:row})),0);
        }
        data=a.p_id;
      } else if (method==="team_chat_receive") {
        for (const m of entries) if (m.sender_id!==me && m.channel===a.p_channel && a.p_ids.includes(m.id) && !delivered.has(m.id))
          delivered.set(m.id,new Date().toISOString());
      } else if (method==="team_chat_photos") {
        data=a.p_ids.map(id=>photos.get(id)).filter(Boolean);
      } else if (method==="team_chat_profile") {
        if (a.p_change_photo) {
          if (a.p_jpeg) photos.set(me,{profile_id:me,revision:crypto.randomUUID(),jpeg:a.p_jpeg});
          else photos.delete(me);
        }
        data=name(me);
      } else return {error:{message:"Unexpected preview operation"}};
      return {data,error:null};
    }
  };
  window.technestusDemoStart=()=>{
    const controls=document.getElementById("demoUsers");
    controls.hidden=false;
    function select(i) {
      window.technestusResetChat();
      userProfile=people[i];sessionUser={id:userProfile.id};page="communication";render();
      for (const b of controls.querySelectorAll("[data-demo-index]")) b.setAttribute("aria-pressed",String(+b.dataset.demoIndex===i));
    }
    for(const b of controls.querySelectorAll("[data-demo-index]")) b.addEventListener("click",()=>select(+b.dataset.demoIndex));
    select(0);
  };
} else {
  document.getElementById("demoHelp").textContent="The sample chat is available only on the preview deployment.";
}
