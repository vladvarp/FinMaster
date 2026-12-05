(() => {
  const $ = id => document.getElementById(id);
  let data={orders:[],map_addresses:[],map_custom_addresses:[],map_address_folders:[{id:"default",name:"Без папки"}],map_routes:[]};
  let selectedUrl="",builtRoute="",busy=false;
  const dialog=({title="FinMaster",message="",value="",placeholder="",confirm="Понятно",cancel="Отмена",input=false,showCancel=true}={})=>new Promise(resolve=>{
    const root=$("map-dialog-backdrop"),field=$("map-dialog-input"),ok=$("map-dialog-ok"),no=$("map-dialog-cancel");
    $("map-dialog-title").textContent=title;$("map-dialog-message").textContent=message;
    field.hidden=!input;field.value=value;field.placeholder=placeholder;ok.textContent=confirm;no.textContent=cancel;no.hidden=!showCancel;root.hidden=false;
    const finish=result=>{root.hidden=true;ok.removeEventListener("click",yes);no.removeEventListener("click",abort);root.removeEventListener("click",outside);document.removeEventListener("keydown",key);resolve(result)};
    const yes=()=>finish(input?field.value:true),abort=()=>finish(null),outside=e=>{if(e.target===root)abort()},key=e=>{if(e.key==="Escape")abort();if(e.key==="Enter"&&input)yes()};
    ok.addEventListener("click",yes);no.addEventListener("click",abort);root.addEventListener("click",outside);document.addEventListener("keydown",key);
    if(input){field.focus();field.select()}else ok.focus();
  });
  const notify=message=>dialog({message,showCancel:false});
  const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const title=o=>String(o.number||"—")+(o.name?" · "+o.name:o.customer?" · "+o.customer:"");
  const address=id=>data.map_addresses.find(x=>String(x.order_id)===String(id))||null;
  const coord=a=>Number(a.lon)+","+Number(a.lat);
  const parse=raw=>{
    let u;try{u=new URL(String(raw||""))}catch{return null}
    if(!/(^|\.)2gis\.ru$/i.test(u.hostname))return null;
    const p=u.pathname.split("/").filter(Boolean),city=p[0]||"shakhty";
    if(p.includes("directions"))return {type:"route",city,url:u.href};
    let geo_id="",lon=NaN,lat=NaN;
    if(p.includes("geo")){
      const i=p.indexOf("geo"),x=p[i+1]||"",y=p[i+2]||"",v=/^\d+$/.test(x)?y:x;
      if(/^\d+$/.test(x))geo_id=x;
      const m=decodeURIComponent(v).match(/(-?\d+(?:\.\d+)?)[,%2C]+(-?\d+(?:\.\d+)?)/i);
      if(m){lon=Number(m[1]);lat=Number(m[2])}
    }else{
      const m=(u.searchParams.get("m")||"").match(/(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
      if(m){lon=Number(m[1]);lat=Number(m[2])}
    }
    if(!Number.isFinite(lon)||Math.abs(lon)>180||!Number.isFinite(lat)||Math.abs(lat)>90)return null;
    return {type:"address",city,geo_id,lon,lat,url:u.href};
  };
  async function get(url){const r=await fetch(url);if(!r.ok)throw new Error("HTTP "+r.status);return r.json()}
  async function post(url,body){const r=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}),j=await r.json();if(!r.ok||j.ok===false)throw new Error(j.error||("HTTP "+r.status));return j}
  async function save(){
    await post("/api/map-window/state",{map_addresses:data.map_addresses,map_custom_addresses:data.map_custom_addresses,map_address_folders:data.map_address_folders,map_routes:data.map_routes});
    $("map-window-status").textContent="Изменения синхронизированы с текущим отчётом";
  }
  async function navigate(url){await post("/api/map-window/navigate",{url});selectedUrl=url;updateSelected()}
  function updateSelected(){
    const p=parse(selectedUrl),label=$("map-current-link");
    label.textContent=p?.type==="address"?"Точка выбрана · "+coord(p):p?.type==="route"?"Маршрут открыт в 2ГИС":"Выберите метку на карте 2ГИС";
    label.classList.toggle("is-ready",p?.type==="address");
    $("map-save-custom").disabled=p?.type!=="address";
    $("map-route-save").disabled=p?.type!=="route"&&!builtRoute;
  }
  function resolve(id){return String(id).startsWith("custom:")?data.map_custom_addresses.find(x=>x.id===String(id).slice(7)):address(id)}
  function routeUrl(a,b){
    const point=x=>coord(x)+(x.geo_id?";"+x.geo_id:""),city=String(a.city||b.city||"shakhty").replace(/[^a-z0-9-]/gi,"");
    const x=(Number(a.lon)+Number(b.lon))/2,y=(Number(a.lat)+Number(b.lat))/2;
    return "https://2gis.ru/"+city+"/directions/points/"+encodeURIComponent(point(a)+"|"+point(b))+"?m="+encodeURIComponent(x+","+y+"/15.8");
  }
  function render(){
    const q=$("map-order-search").value.trim().toLocaleLowerCase("ru");
    const orders=data.orders.filter(o=>address(o.id)&&(!q||title(o).toLocaleLowerCase("ru").includes(q)));
    $("map-order-count").textContent=orders.length+" с адресами";
    $("map-orders-list").innerHTML=orders.length?orders.map(o=>{
      const a=address(o.id),d=coord(a)+(a.geo_id?" · ID "+a.geo_id:"");
      return '<article class="map-order-row has-address"><div class="map-order-info"><strong>'+esc(title(o))+'</strong><small>'+esc(d)+'</small></div>'+
        '<div class="map-order-route-actions"><button class="btn icon map-route-point" data-route-point="A" data-order="'+esc(o.id)+'" title="Поставить адрес в «Откуда»">А</button><button class="btn icon map-route-point" data-route-point="B" data-order="'+esc(o.id)+'" title="Поставить адрес в «Куда»">Б</button></div>'+
        '<button class="btn icon" data-show="'+esc(o.id)+'" title="Показать адрес">⌖</button><button class="btn icon" data-assign="'+esc(o.id)+'" title="Заменить адрес">↻</button><button class="btn icon danger" data-remove="'+esc(o.id)+'" title="Удалить адрес">×</button></article>';
    }).join(""):'<div class="empty">Нет заказов с назначенными адресами</div>';
    const folders=data.map_address_folders.length?data.map_address_folders:[{id:"default",name:"Без папки"}];
    if(!folders.some(f=>f.id==="default"))folders.unshift({id:"default",name:"Без папки"});
    const ff=$("map-custom-folder-filter"),prev=ff.value||"all";
    ff.innerHTML='<option value="all">Все папки</option>'+folders.map(f=>'<option value="'+esc(f.id)+'">'+esc(f.name)+'</option>').join("");
    ff.value=folders.some(f=>f.id===prev)?prev:"all";
    const custom=data.map_custom_addresses.filter(x=>ff.value==="all"||x.folder_id===ff.value);
    $("map-custom-addresses").innerHTML=custom.length?custom.map(x=>'<article class="map-custom-row"><button class="map-custom-open" data-custom-open="'+esc(x.id)+'"><strong>'+esc(x.name)+'</strong><small>'+esc(coord(x))+'</small></button><select data-move="'+esc(x.id)+'">'+folders.map(f=>'<option value="'+esc(f.id)+'" '+(f.id===x.folder_id?'selected':'')+'>'+esc(f.name)+'</option>').join("")+'</select><button class="btn icon danger" data-custom-delete="'+esc(x.id)+'">×</button></article>').join(""):'<div class="empty">В этой папке пока нет адресов</div>';
    const opts=[...data.orders.filter(o=>address(o.id)).map(o=>({id:String(o.id),label:title(o)})),...data.map_custom_addresses.map(x=>({id:"custom:"+x.id,label:"★ "+x.name}))];
    for(const [id,searchId] of [["map-route-from","map-route-from-search"],["map-route-to","map-route-to-search"]]){
      const el=$(id),v=el.value,q=$(searchId).value.trim().toLocaleLowerCase("ru");
      const filtered=opts.filter(x=>!q||x.label.toLocaleLowerCase("ru").includes(q));
      el.innerHTML='<option value="">Выберите адрес</option>'+filtered.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.label)+'</option>').join("");
      if(filtered.some(x=>x.id===v))el.value=v;
    }
    $("map-routes-count").textContent=data.map_routes.length;
    $("map-saved-routes").innerHTML=data.map_routes.length?data.map_routes.map((r,i)=>'<article class="map-saved-route"><button class="map-saved-route-open" data-route-open="'+esc(r.id)+'"><strong>'+esc(r.name||("Маршрут "+(i+1)))+'</strong><small>'+esc(r.description||"Сохранённая ссылка 2ГИС")+'</small></button><div class="map-saved-route-actions"><button class="btn icon" data-route-edit="'+esc(r.id)+'" title="Переименовать">✎</button><button class="btn icon danger" data-route-delete="'+esc(r.id)+'" title="Удалить">×</button></div></article>').join(""):'<div class="empty">Пока нет сохранённых маршрутов</div>';
    updateSelected();
    $("map-route-build").disabled=!$("map-route-from").value||!$("map-route-to").value||$("map-route-from").value===$("map-route-to").value;
  }
  async function refresh(){
    if(busy)return;
    try{
      const [next,current]=await Promise.all([get("/api/map-window/state"),get("/api/map-window/url")]);
      if(next&&Array.isArray(next.orders)){
        data={...data,...next};
        data.map_addresses=data.map_addresses||[];data.map_custom_addresses=data.map_custom_addresses||[];
        data.map_address_folders=data.map_address_folders||[{id:"default",name:"Без папки"}];data.map_routes=data.map_routes||[];
        render();
      }
      if(current.url&&current.url!==selectedUrl){selectedUrl=current.url;updateSelected()}
      $("map-window-status").textContent="Связь с текущим отчётом активна";
    }catch(e){$("map-window-status").textContent="Нет связи с отчётом: "+e.message}
  }
  $("map-side-toggle").addEventListener("click",()=>{const p=$("map-side-panel"),v=p.classList.toggle("is-collapsed");$("map-side-toggle").textContent=v?"›":"‹";$("map-side-toggle").title=v?"Развернуть панель":"Свернуть панель";try{window.chrome?.webview?.postMessage({type:"map-panel-width",collapsed:v})}catch{}});
  $("map-order-search").addEventListener("input",render);
  $("map-route-from-search").addEventListener("input",render);
  $("map-route-to-search").addEventListener("input",render);
  function renderAssignList(){
    const q=$("map-assign-search").value.trim().toLocaleLowerCase("ru");
    const rows=data.orders.filter(o=>!address(o.id)&&(!q||title(o).toLocaleLowerCase("ru").includes(q)));
    $("map-assign-list").innerHTML=rows.length?rows.map(o=>'<button class="map-assign-row" type="button" data-assign-order="'+esc(o.id)+'"><span><strong>'+esc(title(o))+'</strong><small>'+esc(o.customer||"Без заказчика")+'</small></span><span class="btn small primary">Назначить</span></button>').join(""):'<div class="empty">Все заказы уже имеют адреса</div>';
  }
  function closeAssignModal(){$("map-assign-backdrop").hidden=true}
  $("map-assign-unaddressed").addEventListener("click",()=>{
    if(parse(selectedUrl)?.type!=="address")return notify("Сначала выберите точку на карте 2ГИС.");
    $("map-assign-search").value="";renderAssignList();$("map-assign-backdrop").hidden=false;$("map-assign-search").focus();
  });
  $("map-assign-search").addEventListener("input",renderAssignList);
  $("map-assign-cancel").addEventListener("click",closeAssignModal);
  $("map-assign-backdrop").addEventListener("click",e=>{if(e.target===$("map-assign-backdrop"))closeAssignModal()});
  $("map-assign-list").addEventListener("click",async e=>{
    const row=e.target.closest("[data-assign-order]");if(!row)return;
    const p=parse(selectedUrl);if(p?.type!=="address")return notify("Выбранная точка больше не доступна.");
    const o=data.orders.find(x=>String(x.id)===String(row.dataset.assignOrder));if(!o)return;
    const item={...p,order_id:String(o.id),order_number:String(o.number||""),title:title(o)};
    const i=data.map_addresses.findIndex(x=>String(x.order_id)===String(o.id));if(i>=0)data.map_addresses[i]=item;else data.map_addresses.push(item);
    busy=true;try{await save();closeAssignModal();render()}catch(err){notify(err.message)}finally{busy=false}
  });
  $("map-orders-list").addEventListener("click",async e=>{
    const a=e.target.closest("[data-assign]"),s=e.target.closest("[data-show]"),r=e.target.closest("[data-remove]"),point=e.target.closest("[data-route-point]");
    if(point){const x=address(point.dataset.order);if(!x)return;const field=$("map-route-"+(point.dataset.routePoint==="A"?"from":"to"));field.value=String(point.dataset.order);render();return}
    if(s){const x=address(s.dataset.show);if(x)await navigate(x.url);return}
    if(a){
      const p=parse(selectedUrl);if(p?.type!=="address")return notify("Сначала выберите точку на карте 2ГИС");
      const o=data.orders.find(x=>String(x.id)===String(a.dataset.assign));if(!o)return;
      const item={...p,order_id:String(o.id),order_number:String(o.number||""),title:title(o)};
      const i=data.map_addresses.findIndex(x=>String(x.order_id)===String(o.id));if(i>=0)data.map_addresses[i]=item;else data.map_addresses.push(item);
      busy=true;try{await save();render()}catch(err){notify(err.message)}finally{busy=false}
    }
    if(r){data.map_addresses=data.map_addresses.filter(x=>String(x.order_id)!==String(r.dataset.remove));busy=true;try{await save();render()}catch(err){notify(err.message)}finally{busy=false}}
  });
  $("map-save-custom").addEventListener("click",async()=>{
    const p=parse(selectedUrl);if(p?.type!=="address")return;
    const name=await dialog({title:"Новый адрес",message:"Введите название сохранённой метки.",value:"Новый адрес",input:true,confirm:"Сохранить"});if(!name?.trim())return;
    data.map_custom_addresses.push({...p,id:crypto.randomUUID(),name:name.trim(),folder_id:$("map-custom-folder-filter").value==="all"?"default":$("map-custom-folder-filter").value});
    busy=true;try{await save();render()}catch(e){notify(e.message)}finally{busy=false}
  });
  $("map-folder-add").addEventListener("click",async()=>{
    const name=await dialog({title:"Новая папка",message:"Введите название папки.",input:true,confirm:"Создать"});if(!name?.trim())return;
    data.map_address_folders.push({id:crypto.randomUUID(),name:name.trim()});busy=true;try{await save();render()}catch(e){notify(e.message)}finally{busy=false}
  });
  $("map-custom-folder-filter").addEventListener("change",render);
  $("map-custom-addresses").addEventListener("click",async e=>{
    const o=e.target.closest("[data-custom-open]"),d=e.target.closest("[data-custom-delete]");
    if(o){const x=data.map_custom_addresses.find(a=>a.id===o.dataset.customOpen);if(x)await navigate(x.url)}
    if(d){data.map_custom_addresses=data.map_custom_addresses.filter(x=>x.id!==d.dataset.customDelete);busy=true;try{await save();render()}catch(err){notify(err.message)}finally{busy=false}}
  });
  $("map-custom-addresses").addEventListener("change",async e=>{
    const s=e.target.closest("[data-move]");if(!s)return;const x=data.map_custom_addresses.find(a=>a.id===s.dataset.move);
    if(x){x.folder_id=s.value;busy=true;try{await save();render()}catch(err){notify(err.message)}finally{busy=false}}
  });
  $("map-route-build").addEventListener("click",async()=>{
    const a=resolve($("map-route-from").value),b=resolve($("map-route-to").value);if(!a||!b)return;
    builtRoute=routeUrl(a,b);await navigate(builtRoute);
  });
  $("map-route-reverse").addEventListener("click",()=>{const a=$("map-route-from"),b=$("map-route-to"),v=a.value;a.value=b.value;b.value=v;$("map-route-build").click()});
  $("map-route-save").addEventListener("click",async()=>{
    const url=parse(selectedUrl)?.type==="route"?selectedUrl:builtRoute;if(!url)return;
    const a=resolve($("map-route-from").value),b=resolve($("map-route-to").value);
    const suggested=a&&b?(a.title||a.name||"Адрес")+" → "+(b.title||b.name||"Адрес"):"Маршрут "+(data.map_routes.length+1);
    const name=await dialog({title:"Сохранение маршрута",message:"Укажите название для сохранённого маршрута.",value:suggested,input:true,confirm:"Сохранить"});
    if(!name?.trim())return;
    data.map_routes.push({id:crypto.randomUUID(),name:name.trim(),description:"Сохранённый маршрут 2ГИС",url,from_order_id:a?.order_id||"",to_order_id:b?.order_id||""});
    busy=true;try{await save();render()}catch(e){notify(e.message)}finally{busy=false}
  });
  $("map-saved-routes").addEventListener("click",async e=>{
    const o=e.target.closest("[data-route-open]"),d=e.target.closest("[data-route-delete]"),edit=e.target.closest("[data-route-edit]");
    if(o){const x=data.map_routes.find(r=>r.id===o.dataset.routeOpen);if(x)await navigate(x.url)}
    if(edit){const x=data.map_routes.find(r=>r.id===edit.dataset.routeEdit);if(!x)return;const name=await dialog({title:"Переименование маршрута",message:"Введите новое название маршрута.",value:x.name||"",input:true,confirm:"Сохранить"});if(!name?.trim())return;x.name=name.trim();busy=true;try{await save();render()}catch(err){notify(err.message)}finally{busy=false}}
    if(d){data.map_routes=data.map_routes.filter(x=>x.id!==d.dataset.routeDelete);busy=true;try{await save();render()}catch(err){notify(err.message)}finally{busy=false}}
  });
  refresh();setInterval(refresh,1200);
  setInterval(async()=>{try{const r=await get("/api/map-window/theme");const t=r.theme==="dark"?"dark":"light";if(document.documentElement.dataset.theme!==t)document.documentElement.dataset.theme=t}catch{}},1500);
})();