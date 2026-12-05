(() => {
  const $ = id => document.getElementById(id);
  let data={orders:[],map_addresses:[],map_custom_addresses:[],map_address_folders:[{id:"default",name:"Без папки"}],map_routes:[],map_route_folders:[{id:"default",name:"Без папки"}]};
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
  const orderIds=x=>Array.isArray(x?.order_ids)?x.order_ids.map(String):(x?.order_id!=null?[String(x.order_id)]:[]);
  const address=id=>data.map_addresses.find(x=>orderIds(x).includes(String(id)))||null;
  const markerKey=x=>String(x.geo_id||"")+"|"+Number(x.lon).toFixed(7)+"|"+Number(x.lat).toFixed(7)+"|"+String(x.city||"");
  function normalizeAddresses(){
    const grouped=new Map();
    for(const raw of Array.isArray(data.map_addresses)?data.map_addresses:[]){
      if(!raw||!Number.isFinite(Number(raw.lon))||!Number.isFinite(Number(raw.lat)))continue;
      const key=markerKey(raw);let item=grouped.get(key);
      if(!item){item={...raw,id:raw.id||("marker-"+key),order_ids:[],order_id:undefined};grouped.set(key,item)}
      orderIds(raw).forEach(id=>{if(!item.order_ids.includes(id))item.order_ids.push(id)});
    }
    data.map_addresses=[...grouped.values()];
  }
  const routeFolderList=()=>data.map_route_folders.length?data.map_route_folders:[{id:"default",name:"Без папки"}];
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
  async function get(url){const r=await fetch(url,{cache:"no-store"});if(!r.ok)throw new Error("HTTP "+r.status);const value=await r.json();if(typeof value==="string"){try{return JSON.parse(value)}catch{}}return value}
  async function post(url,body){const r=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}),j=await r.json();if(!r.ok||j.ok===false)throw new Error(j.error||("HTTP "+r.status));return j}
  async function save(){
    await post("/api/map-window/state",{map_addresses:data.map_addresses,map_custom_addresses:data.map_custom_addresses,map_address_folders:data.map_address_folders,map_routes:data.map_routes,map_route_folders:data.map_route_folders});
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
  function resolve(id){
    const value=String(id||"");
    if(value==="map:selected")return parse(selectedUrl);
    if(value.startsWith("custom:"))return data.map_custom_addresses.find(x=>x.id===value.slice(7));
    if(value.startsWith("marker:"))return data.map_addresses.find(x=>String(x.id)===value.slice(7));
    return address(value);
  }
  function routeUrl(a,b){
    const point=x=>coord(x)+(x.geo_id?";"+x.geo_id:""),city=String(a.city||b.city||"shakhty").replace(/[^a-z0-9-]/gi,"");
    const x=(Number(a.lon)+Number(b.lon))/2,y=(Number(a.lat)+Number(b.lat))/2;
    return "https://2gis.ru/"+city+"/directions/points/"+encodeURIComponent(point(a)+"|"+point(b))+"?m="+encodeURIComponent(x+","+y+"/15.8");
  }
  function render(){
    normalizeAddresses();
    const q=$("map-order-search").value.trim().toLocaleLowerCase("ru");
    const groups=data.map_addresses.map(x=>({...x,_orders:orderIds(x).map(id=>data.orders.find(o=>String(o.id)===id)).filter(Boolean)})).filter(x=>x._orders.length&&(!q||x._orders.some(o=>title(o).toLocaleLowerCase("ru").includes(q))));
    $("map-order-count").textContent=groups.reduce((n,g)=>n+g._orders.length,0)+" с адресами";
    $("map-orders-list").innerHTML=groups.length?groups.map(g=>{
      const d=coord(g)+(g.geo_id?" · ID "+g.geo_id:"");
      return '<details class="map-group"><summary><strong>'+esc(d)+'</strong><span class="hint">'+g._orders.length+' заказ(а)</span><div class="map-order-route-actions"><button class="btn icon map-route-point" data-route-marker="marker:'+esc(g.id)+'" data-point="A" type="button" data-tip="Поставить адрес в «Откуда»">А</button><button class="btn icon map-route-point" data-route-marker="marker:'+esc(g.id)+'" data-point="B" type="button" data-tip="Поставить адрес в «Куда»">Б</button></div><button class="btn icon" data-show-marker="'+esc(g.id)+'" type="button" data-tip="Показать на карте">⌖</button><button class="btn icon" data-assign-marker="'+esc(g.id)+'" type="button" data-tip="Добавить заказы к адресу">＋</button><button class="btn icon danger" data-remove-marker="'+esc(g.id)+'" type="button" data-tip="Удалить адрес">×</button></summary><div class="map-group-orders">'+g._orders.map(o=>'<div class="map-group-order"><strong>'+esc(title(o))+'</strong><button class="btn icon" data-unlink-order="'+esc(o.id)+'" type="button" data-tip="Отвязать заказ">×</button></div>').join("")+'</div></details>';
    }).join(""):'<div class="empty">Нет заказов с назначенными адресами</div>';
    const folders=data.map_address_folders.length?data.map_address_folders:[{id:"default",name:"Без папки"}];if(!folders.some(f=>f.id==="default"))folders.unshift({id:"default",name:"Без папки"});
    const ff=$("map-custom-folder-filter"),prev=ff.value||"all";ff.innerHTML='<option value="all">Все папки</option>'+folders.map(f=>'<option value="'+esc(f.id)+'">'+esc(f.name)+'</option>').join("");ff.value=folders.some(f=>f.id===prev)?prev:"all";
    const custom=data.map_custom_addresses.filter(x=>ff.value==="all"||x.folder_id===ff.value);
    $("map-custom-addresses").innerHTML=custom.length?custom.map(x=>'<article class="map-custom-row"><button class="map-custom-open" data-custom-open="'+esc(x.id)+'" type="button"><strong>'+esc(x.name)+'</strong><small>'+esc(coord(x))+'</small></button><div class="map-custom-route-actions"><button class="btn icon map-route-point" data-route-marker="custom:'+esc(x.id)+'" data-point="A" type="button" data-tip="Поставить в «Откуда»">А</button><button class="btn icon map-route-point" data-route-marker="custom:'+esc(x.id)+'" data-point="B" type="button" data-tip="Поставить в «Куда»">Б</button></div><select data-move="'+esc(x.id)+'">'+folders.map(f=>'<option value="'+esc(f.id)+'" '+(f.id===x.folder_id?'selected':'')+'>'+esc(f.name)+'</option>').join("")+'</select><button class="btn icon danger" data-custom-delete="'+esc(x.id)+'" type="button" data-tip="Удалить метку">×</button></article>').join(""):'<div class="empty">В этой папке пока нет адресов</div>';
    renderCombo("from");renderCombo("to");
    const rfolders=routeFolderList(),rf=$("map-route-folder-filter"),old=rf.value||"all";rf.innerHTML='<option value="all">Все папки маршрутов</option>'+rfolders.map(f=>'<option value="'+esc(f.id)+'">'+esc(f.name)+'</option>').join("");rf.value=rfolders.some(f=>f.id===old)?old:"all";
    const routes=data.map_routes.filter(r=>rf.value==="all"||(r.folder_id||"default")===rf.value);
    $("map-routes-count").textContent=data.map_routes.length;
    $("map-saved-routes").innerHTML=routes.length?routes.map((r,i)=>'<article class="map-saved-route"><button class="map-saved-route-open" data-route-open="'+esc(r.id)+'" type="button"><strong>'+esc(r.name||("Маршрут "+(i+1)))+'</strong><small>'+esc(r.description||"Сохранённая ссылка 2ГИС")+'</small></button><div class="map-saved-route-actions"><button class="btn icon" data-route-edit="'+esc(r.id)+'" type="button" data-tip="Переименовать">✎</button><select data-route-move="'+esc(r.id)+'">'+rfolders.map(f=>'<option value="'+esc(f.id)+'" '+(f.id===(r.folder_id||"default")?'selected':'')+'>'+esc(f.name)+'</option>').join("")+'</select><button class="btn icon danger" data-route-delete="'+esc(r.id)+'" type="button" data-tip="Удалить">×</button></div></article>').join(""):'<div class="empty">В этой папке пока нет маршрутов</div>';
    updateSelected();$("map-route-build").disabled=!$("map-route-from").value||!$("map-route-to").value||$("map-route-from").value===$("map-route-to").value;
  }
  function comboOptions(){
    const items=[],current=parse(selectedUrl);
    if(current?.type==="address")items.push({id:"map:selected",label:"Текущая метка · "+coord(current)});
    data.map_addresses.forEach(x=>items.push({id:"marker:"+x.id,label:orderIds(x).map(id=>title(data.orders.find(o=>String(o.id)===id)||{number:id})).join(", ")||coord(x)}));
    data.map_custom_addresses.forEach(x=>items.push({id:"custom:"+x.id,label:"★ "+x.name}));
    return items;
  }
  function renderCombo(which){
    const root=$("map-route-"+which+"-picker"),hidden=$("map-route-"+which),trigger=root.querySelector(".map-combo-trigger"),search=root.querySelector(".map-combo-search"),list=root.querySelector(".map-combo-options");
    const items=comboOptions(),selected=items.find(x=>x.id===hidden.value);trigger.textContent=selected?.label||"Выберите адрес";
    const q=search.value.trim().toLocaleLowerCase("ru"),filtered=items.filter(x=>!q||x.label.toLocaleLowerCase("ru").includes(q));
    list.innerHTML=filtered.length?filtered.map(x=>'<button class="map-combo-option '+(x.id===hidden.value?'is-selected':'')+'" type="button" data-combo-value="'+esc(x.id)+'">'+esc(x.label)+'</button>').join(""):'<div class="empty">Ничего не найдено</div>';
  }
  async function refresh(){
    if(busy)return;
    try{
      const [next,current]=await Promise.all([get("/api/map-window/state"),get("/api/map-window/url")]);
      if(next&&typeof next==="object"&&Array.isArray(next.orders)){
        data={...data,...next};
        data.map_addresses=data.map_addresses||[];data.map_custom_addresses=data.map_custom_addresses||[];
        data.map_address_folders=data.map_address_folders||[{id:"default",name:"Без папки"}];data.map_routes=data.map_routes||[];
        data.map_route_folders=data.map_route_folders||[{id:"default",name:"Без папки"}];normalizeAddresses();render();
      }
      if(current.url&&current.url!==selectedUrl){selectedUrl=current.url;updateSelected()}
      $("map-window-status").textContent="Связь с текущим отчётом активна";
    }catch(e){$("map-window-status").textContent="Нет связи с отчётом: "+e.message}
  }
  $("map-side-toggle").addEventListener("click",()=>{const p=$("map-side-panel"),v=p.classList.toggle("is-collapsed");$("map-side-toggle").textContent=v?"‹":"›";$("map-side-toggle").title=v?"Развернуть панель":"Свернуть панель";try{window.chrome?.webview?.postMessage({type:"map-panel-width",collapsed:v})}catch{}});
  $("map-order-search").addEventListener("input",render);
  ["from","to"].forEach(which=>{
    const root=$("map-route-"+which+"-picker"),trigger=root.querySelector(".map-combo-trigger"),menu=root.querySelector(".map-combo-menu"),search=root.querySelector(".map-combo-search"),hidden=$("map-route-"+which);
    trigger.addEventListener("click",()=>{const open=menu.hidden;document.querySelectorAll(".map-combo-menu").forEach(x=>x.hidden=true);document.querySelectorAll(".map-combo-trigger").forEach(x=>x.setAttribute("aria-expanded","false"));menu.hidden=!open;trigger.setAttribute("aria-expanded",String(open));if(open){search.value="";renderCombo(which);search.focus()}});
    search.addEventListener("input",()=>renderCombo(which));
    root.querySelector(".map-combo-options").addEventListener("click",e=>{const b=e.target.closest("[data-combo-value]");if(!b)return;hidden.value=b.dataset.comboValue;menu.hidden=true;trigger.setAttribute("aria-expanded","false");renderCombo(which);$("map-route-build").disabled=!$("map-route-from").value||!$("map-route-to").value||$("map-route-from").value===$("map-route-to").value});
  });
  document.addEventListener("click",e=>{if(!e.target.closest(".map-combo"))document.querySelectorAll(".map-combo-menu").forEach(x=>x.hidden=true)});
  function renderAssignList(){
    const q=$("map-assign-search").value.trim().toLocaleLowerCase("ru"),rows=data.orders.filter(o=>!q||title(o).toLocaleLowerCase("ru").includes(q));
    const selected=new Set([...$("map-assign-list").querySelectorAll('input[type="checkbox"]:checked')].map(x=>String(x.value)));
    $("map-assign-list").innerHTML=rows.length?rows.map(o=>'<label class="map-assign-row"><input type="checkbox" value="'+esc(o.id)+'" '+(selected.has(String(o.id))?'checked':'')+'><span><strong>'+esc(title(o))+'</strong><small>'+(address(o.id)?"Уже привязан к адресу":"Без адреса")+'</small></span></label>').join(""):'<div class="empty">Заказы не найдены</div>';
  }
  function closeAssignModal(){$("map-assign-backdrop").hidden=true}
  function openAssignModal(marker){
    const p=marker||parse(selectedUrl);if(p?.type!=="address")return notify("Сначала выберите точку на карте 2ГИС.");
    $("map-assign-backdrop").dataset.marker=JSON.stringify(p);$("map-assign-search").value="";renderAssignList();$("map-assign-backdrop").hidden=false;$("map-assign-search").focus();
  }
  $("map-assign-unaddressed").addEventListener("click",()=>openAssignModal());
  $("map-assign-confirm").addEventListener("click",async()=>{
    const p=JSON.parse($("map-assign-backdrop").dataset.marker||"null"),ids=[...$("map-assign-list").querySelectorAll('input[type="checkbox"]:checked')].map(x=>String(x.value));
    if(!p||!ids.length)return notify("Выберите хотя бы один заказ.");
    data.map_addresses.forEach(x=>x.order_ids=orderIds(x).filter(id=>!ids.includes(id)));data.map_addresses=data.map_addresses.filter(x=>orderIds(x).length);
    const key=markerKey(p);let target=data.map_addresses.find(x=>markerKey(x)===key);if(!target){target={...p,id:crypto.randomUUID(),order_ids:[]};data.map_addresses.push(target)}
    ids.forEach(id=>{if(!target.order_ids.includes(id))target.order_ids.push(id)});
    busy=true;try{await save();closeAssignModal();render()}catch(err){notify(err.message)}finally{busy=false}
  });
  $("map-assign-search").addEventListener("input",renderAssignList);
  $("map-assign-cancel").addEventListener("click",closeAssignModal);
  $("map-assign-backdrop").addEventListener("click",e=>{if(e.target===$("map-assign-backdrop"))closeAssignModal()});
  $("map-assign-list").addEventListener("change",renderAssignList);
  $("map-orders-list").addEventListener("click",async e=>{
    const point=e.target.closest("[data-route-marker]"),show=e.target.closest("[data-show-marker]"),assign=e.target.closest("[data-assign-marker]"),remove=e.target.closest("[data-remove-marker]"),unlink=e.target.closest("[data-unlink-order]");
    if(point){e.preventDefault();e.stopPropagation();const which=point.dataset.point==="A"?"from":"to";$("map-route-"+which).value=point.dataset.routeMarker;renderCombo(which);return}
    if(show){const x=data.map_addresses.find(a=>String(a.id)===show.dataset.showMarker);if(x)await navigate(x.url);return}
    if(assign){const x=data.map_addresses.find(a=>String(a.id)===assign.dataset.assignMarker);if(x)openAssignModal(x);return}
    if(unlink){const id=String(unlink.dataset.unlinkOrder);data.map_addresses.forEach(x=>x.order_ids=orderIds(x).filter(v=>v!==id));data.map_addresses=data.map_addresses.filter(x=>orderIds(x).length);busy=true;try{await save();render()}catch(err){notify(err.message)}finally{busy=false};return}
    if(remove){data.map_addresses=data.map_addresses.filter(x=>String(x.id)!==remove.dataset.removeMarker);busy=true;try{await save();render()}catch(err){notify(err.message)}finally{busy=false}}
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
  $("map-route-folder-filter").addEventListener("change",render);
  $("map-route-folder-add").addEventListener("click",async()=>{
    const name=await dialog({title:"Новая папка маршрутов",message:"Введите название папки.",input:true,confirm:"Создать"});if(!name?.trim())return;
    data.map_route_folders.push({id:crypto.randomUUID(),name:name.trim()});busy=true;try{await save();render()}catch(e){notify(e.message)}finally{busy=false}
  });
  $("map-saved-routes").addEventListener("change",async e=>{
    const s=e.target.closest("[data-route-move]");if(!s)return;const r=data.map_routes.find(x=>x.id===s.dataset.routeMove);if(!r)return;
    r.folder_id=s.value;busy=true;try{await save();render()}catch(err){notify(err.message)}finally{busy=false}
  });
  $("map-custom-addresses").addEventListener("click",async e=>{
    const o=e.target.closest("[data-custom-open]"),d=e.target.closest("[data-custom-delete]"),p=e.target.closest("[data-route-marker]");
    if(p){const which=p.dataset.point==="A"?"from":"to";$("map-route-"+which).value=p.dataset.routeMarker;renderCombo(which);return}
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
    data.map_routes.push({id:crypto.randomUUID(),name:name.trim(),description:"Сохранённый маршрут 2ГИС",url,from_order_id:a?.order_id||"",to_order_id:b?.order_id||"",folder_id:$("map-route-folder-filter").value==="all"?"default":$("map-route-folder-filter").value});
    busy=true;try{await save();render()}catch(e){notify(e.message)}finally{busy=false}
  });
  $("map-saved-routes").addEventListener("click",async e=>{
    const o=e.target.closest("[data-route-open]"),d=e.target.closest("[data-route-delete]"),edit=e.target.closest("[data-route-edit]");
    if(o){const x=data.map_routes.find(r=>r.id===o.dataset.routeOpen);if(x)await navigate(x.url)}
    if(edit){const x=data.map_routes.find(r=>r.id===edit.dataset.routeEdit);if(!x)return;const name=await dialog({title:"Переименование маршрута",message:"Введите новое название маршрута.",value:x.name||"",input:true,confirm:"Сохранить"});if(!name?.trim())return;x.name=name.trim();busy=true;try{await save();render()}catch(err){notify(err.message)}finally{busy=false}}
    if(d){data.map_routes=data.map_routes.filter(x=>x.id!==d.dataset.routeDelete);busy=true;try{await save();render()}catch(err){notify(err.message)}finally{busy=false}}
  });
  refresh();setInterval(refresh,700);
  document.querySelectorAll("[title]").forEach(el=>{const t=el.getAttribute("title");if(t){el.dataset.tip=t;el.removeAttribute("title")}});
  const tipObserver=new MutationObserver(records=>records.forEach(record=>record.addedNodes.forEach(node=>{if(node.nodeType!==1)return;const all=[...(node.matches?.("[title]")?[node]:[]),...(node.querySelectorAll?.("[title]")||[])];all.forEach(el=>{const t=el.getAttribute("title");if(t){el.dataset.tip=t;el.removeAttribute("title")}})})));
  tipObserver.observe(document.body,{childList:true,subtree:true});
  setInterval(async()=>{try{const r=await get("/api/map-window/theme");const t=r.theme==="dark"?"dark":"light";if(document.documentElement.dataset.theme!==t)document.documentElement.dataset.theme=t}catch{}},1500);
})();