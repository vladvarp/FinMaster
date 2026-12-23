/* bundle-seam */
(() => {
{
  const $ = id => document.getElementById(id);
  let data={orders:[],map_addresses:[],map_custom_addresses:[],map_customer_addresses:[],map_address_folders:[{id:"default",name:"Без папки"}],map_routes:[],map_route_folders:[{id:"default",name:"Без папки"}]};
  let selectedUrl="",builtRoute="",busy=false,addressFolderFilter="all",routeFolderFilter="all",lastDataSignature="";
  let assignSelectedIds=new Set();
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
  const folderIcon='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6.5a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>';
  function folderPickerMarkup(kind,itemId,selected,folders,allLabel=""){
    const options=allLabel?[{id:"all",name:allLabel},...folders]:folders;
    const current=options.find(f=>String(f.id)===String(selected))||options[0];
    const showName=kind==="address-filter"||kind==="route-filter";
    const rows=options.map(f=>{
      const id=String(f.id),managed=id!=="all"&&id!=="default";
      return '<div class="map-folder-option"><button type="button" data-folder-choice="'+esc(f.id)+'" class="map-folder-choice '+(id===String(current?.id)?'is-selected':'')+'">'+folderIcon+'<span>'+esc(f.name)+'</span></button>'+(managed?'<div class="map-folder-option-actions"><button type="button" data-folder-rename="'+kind+'" data-folder-id="'+esc(f.id)+'" aria-label="Переименовать папку" title="Переименовать">✎</button><button type="button" data-folder-delete="'+kind+'" data-folder-id="'+esc(f.id)+'" aria-label="Удалить папку" title="Удалить">×</button></div>':'')+'</div>';
    }).join("");
    return '<div class="map-folder-picker" data-folder-kind="'+kind+'" data-item-id="'+esc(itemId||"")+'"><button class="map-folder-trigger" type="button" data-folder-trigger aria-expanded="false" aria-label="'+esc(current?.name||"Папка")+'" title="'+esc(current?.name||"Папка")+'">'+folderIcon+(showName?'<span>'+esc(current?.name||"Папка")+'</span>':'')+'</button><div class="map-folder-menu" hidden>'+rows+'</div></div>';
  }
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
  function mapPanelClone(value,fallback){try{return JSON.parse(JSON.stringify(value??fallback))}catch{return JSON.parse(JSON.stringify(fallback))}}
  function mapPanelReadDocument(){
    const doc=state.doc;
    data.orders=Array.isArray(doc?.orders)?doc.orders:[];
    data.map_addresses=mapPanelClone(doc?.map_addresses,[]);
    data.map_custom_addresses=mapPanelClone(doc?.map_custom_addresses,[]);
    data.map_customer_addresses=mapPanelClone(doc?.map_customer_addresses,[]);
    data.map_address_folders=mapPanelClone(doc?.map_address_folders,[{id:"default",name:"Без папки"}]);
    data.map_routes=mapPanelClone(doc?.map_routes,[]);
    data.map_route_folders=mapPanelClone(doc?.map_route_folders,[{id:"default",name:"Без папки"}]);
  }
  async function save(){
    if(!state.doc)throw new Error("Сначала откройте отчёт.");
    if(state.preview)throw new Error("Резервная копия доступна только для просмотра.");
    state.doc.map_addresses=mapPanelClone(data.map_addresses,[]);
    state.doc.map_custom_addresses=mapPanelClone(data.map_custom_addresses,[]);
    state.doc.map_customer_addresses=mapPanelClone(data.map_customer_addresses,[]);
    state.doc.map_address_folders=mapPanelClone(data.map_address_folders,[{id:"default",name:"Без папки"}]);
    state.doc.map_routes=mapPanelClone(data.map_routes,[]);
    state.doc.map_route_folders=mapPanelClone(data.map_route_folders,[{id:"default",name:"Без папки"}]);
    markDirty("Изменения карты");
    $("map-window-status").textContent="Изменения добавлены в текущий отчёт";
  }
  async function navigate(url){
    const api=window.pywebview?.api;
    if(!api?.map_navigate)throw new Error("Встроенная карта ещё не готова.");
    const ok=await api.map_navigate(url);
    if(ok===false)throw new Error("Не удалось открыть адрес в 2ГИС.");
    selectedUrl=url;if(parse(url)?.type!=="route")builtRoute="";updateSelected();
  }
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
    if(value.startsWith("customer:"))return data.map_customer_addresses.find(x=>String(x.customer_key)===value.slice(9));
    return address(value);
  }
  function routeUrl(a,b){
    const point=x=>coord(x)+(x.geo_id?";"+x.geo_id:""),city=String(a.city||b.city||"shakhty").replace(/[^a-z0-9-]/gi,"");
    const x=(Number(a.lon)+Number(b.lon))/2,y=(Number(a.lat)+Number(b.lat))/2;
    return "https://2gis.ru/"+city+"/directions/points/"+encodeURIComponent(point(a)+"|"+point(b))+"?m="+encodeURIComponent(x+","+y+"/15.8");
  }
  function routeCoordinates(url){
    try{
      const u=new URL(url),parts=u.pathname.split("/"),index=parts.indexOf("points");
      if(index<0||!parts[index+1])return null;
      const points=decodeURIComponent(parts[index+1]).split("|");
      if(points.length<2)return null;
      return points.slice(0,2).map(value=>{
        const match=value.match(/^\s*(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
        return match?{lon:Number(match[1]),lat:Number(match[2])}:null;
      });
    }catch{return null}
  }
  function routeSuggestedName(url,a,b,fromLabel,toLabel){
    const points=routeCoordinates(url);
    const same=(point,source)=>!!point&&!!source&&Number.isFinite(Number(source.lon))&&Number.isFinite(Number(source.lat))&&Math.abs(point.lon-Number(source.lon))<0.000001&&Math.abs(point.lat-Number(source.lat))<0.000001;
    const fromMatches=same(points?.[0],a),toMatches=same(points?.[1],b);
    return (fromMatches?fromLabel:"Адрес А")+" - "+(toMatches?toLabel:"Адрес Б");
  }
  function render(){
    const openGroups=new Set([...document.querySelectorAll(".map-group[open]")].map(x=>x.dataset.groupId));
    const openFolders=new Set([...document.querySelectorAll(".map-folder-picker")].filter(x=>!x.querySelector(".map-folder-menu")?.hidden).map(x=>x.dataset.folderKind+"|"+(x.dataset.itemId||"")));
    normalizeAddresses();
    const q=$("map-order-search").value.trim().toLocaleLowerCase("ru");
    const groups=data.map_addresses.map(x=>({...x,_orders:orderIds(x).map(id=>data.orders.find(o=>String(o.id)===id)).filter(Boolean)})).filter(x=>x._orders.length&&(!q||x._orders.some(o=>title(o).toLocaleLowerCase("ru").includes(q))));
    if($("map-order-count"))$("map-order-count").textContent=groups.reduce((n,g)=>n+g._orders.length,0)+" с адресами";
    $("map-orders-list").innerHTML=groups.length?groups.map(g=>{
      const first=g._orders[0],groupTitle=g.group_name||title(first),d=coord(g)+(g.geo_id?" · ID "+g.geo_id:"");
      return '<details class="map-group" data-group-id="'+esc(g.id)+'"><summary><span class="map-group-heading"><strong class="map-group-title">'+esc(groupTitle)+'</strong><span class="map-group-count">'+g._orders.length+' заказ(а)</span></span><div class="map-group-meta"><div class="map-order-route-actions"><button class="btn icon map-route-point" data-route-marker="marker:'+esc(g.id)+'" data-point="A" type="button" data-tip="Поставить адрес в «Откуда»">А</button><button class="btn icon map-route-point" data-route-marker="marker:'+esc(g.id)+'" data-point="B" type="button" data-tip="Поставить адрес в «Куда»">Б</button></div><button class="btn icon" data-group-rename="'+esc(g.id)+'" type="button" data-tip="Переименовать группу">✎</button><button class="btn icon" data-group-replace="'+esc(g.id)+'" type="button" data-tip="Заменить адрес группы">↻</button><button class="btn icon" data-show-marker="'+esc(g.id)+'" type="button" data-tip="Открыть метку на карте" aria-label="Открыть метку на карте">◇</button><button class="btn icon" data-assign-marker="'+esc(g.id)+'" type="button" data-tip="Добавить заказы к адресу">＋</button><button class="btn icon danger" data-remove-marker="'+esc(g.id)+'" type="button" data-tip="Удалить адрес">×</button></div></summary><div class="map-group-orders">'+g._orders.map(o=>'<div class="map-group-order"><strong>'+esc(title(o))+'</strong><button class="btn icon" data-unlink-order="'+esc(o.id)+'" type="button" data-tip="Отвязать заказ">×</button></div>').join("")+'</div></details>';
    }).join(""):'<div class="empty">Нет заказов с назначенными адресами</div>';
    const folders=data.map_address_folders.length?data.map_address_folders:[{id:"default",name:"Без папки"}];
    if(!folders.some(f=>f.id==="default"))folders.unshift({id:"default",name:"Без папки"});
    if(!folders.some(f=>String(f.id)===String(addressFolderFilter)))addressFolderFilter="all";
    $("map-custom-folder-filter").innerHTML=folderPickerMarkup("address-filter","",addressFolderFilter,folders,"Все папки");
    const custom=data.map_custom_addresses.filter(x=>addressFolderFilter==="all"||(x.folder_id||"default")===addressFolderFilter);
    $("map-custom-addresses").innerHTML=custom.length?custom.map(x=>'<article class="map-custom-row"><button class="map-custom-open" data-custom-open="'+esc(x.id)+'" type="button"><strong>'+esc(x.name)+'</strong><small>'+esc(coord(x))+'</small></button><div class="map-custom-route-actions"><button class="btn icon map-route-point" data-route-marker="custom:'+esc(x.id)+'" data-point="A" type="button" data-tip="Поставить в «Откуда»">А</button><button class="btn icon map-route-point" data-route-marker="custom:'+esc(x.id)+'" data-point="B" type="button" data-tip="Поставить в «Куда»">Б</button></div>'+folderPickerMarkup("address-move",x.id,x.folder_id||"default",folders)+'<button class="btn icon" data-custom-rename="'+esc(x.id)+'" type="button" data-tip="Переименовать адрес">✎</button><button class="btn icon" data-custom-overwrite="'+esc(x.id)+'" type="button" data-tip="Перезаписать данные текущей точкой">↻</button><button class="btn icon danger" data-custom-delete="'+esc(x.id)+'" type="button" data-tip="Удалить метку">×</button></article>').join(""):'<div class="empty">В этой папке пока нет адресов</div>';
    const customers=new Map();
    const customerInfo=o=>{
      const raw=o.customer??o.customer_name??"Без заказчика";
      const name=String(typeof raw==="object"?(raw.name||raw.title||raw.id||"Без заказчика"):raw).trim()||"Без заказчика";
      const key=String(o.customer_id??(typeof raw==="object"?(raw.id??name):name));
      return {key,name};
    };
    data.orders.forEach(o=>{const c=customerInfo(o);if(!customers.has(c.key))customers.set(c.key,c)});
    const customerRows=[...customers.values()].sort((a,b)=>a.name.localeCompare(b.name,"ru"));
    $("map-customers-list").innerHTML=customerRows.length?customerRows.map(c=>{
      const saved=data.map_customer_addresses.find(x=>String(x.customer_key)===c.key);
      return '<article class="map-customer-row"><div class="map-customer-info"><strong>'+esc(c.name)+'</strong><small>'+(saved?esc(coord(saved)):'Адрес не назначен')+'</small></div><button class="btn icon" type="button" data-customer-assign="'+esc(c.key)+'" data-tip="'+(saved?'Заменить адрес заказчика':'Назначить адрес заказчику')+'">'+(saved?'↻':'＋')+'</button>'+(saved?'<button class="btn icon" type="button" data-customer-show="'+esc(c.key)+'" data-tip="Показать адрес на карте">⌖</button><button class="btn icon danger" type="button" data-customer-delete="'+esc(c.key)+'" data-tip="Удалить адрес заказчика">×</button>':'')+'<button class="btn icon map-route-point" type="button" data-customer-route="'+esc(c.key)+'" data-point="A" data-tip="Поставить адрес в «Откуда»">А</button><button class="btn icon map-route-point" type="button" data-customer-route="'+esc(c.key)+'" data-point="B" data-tip="Поставить адрес в «Куда»">Б</button></article>';
    }).join(""):'<div class="empty">Нет заказчиков в заказах</div>';
    renderCombo("from");renderCombo("to");
    const rfolders=routeFolderList();
    if(!rfolders.some(f=>f.id==="default"))rfolders.unshift({id:"default",name:"Без папки"});
    if(!rfolders.some(f=>String(f.id)===String(routeFolderFilter)))routeFolderFilter="all";
    $("map-route-folder-filter").innerHTML=folderPickerMarkup("route-filter","",routeFolderFilter,rfolders,"Все папки");
    const routes=data.map_routes.filter(r=>routeFolderFilter==="all"||(r.folder_id||"default")===routeFolderFilter);
    $("map-routes-count").textContent=data.map_routes.length;
    $("map-saved-routes").innerHTML=routes.length?routes.map((r,i)=>'<article class="map-saved-route"><button class="map-saved-route-open" data-route-open="'+esc(r.id)+'" type="button"><strong>'+esc(r.name||("Маршрут "+(i+1)))+'</strong><small>'+esc(r.description||"Сохранённая ссылка 2ГИС")+'</small></button><div class="map-saved-route-actions"><button class="btn icon" data-route-edit="'+esc(r.id)+'" type="button" data-tip="Переименовать">✎</button>'+folderPickerMarkup("route-move",r.id,r.folder_id||"default",rfolders)+'<button class="btn icon" data-route-overwrite="'+esc(r.id)+'" type="button" data-tip="Перезаписать данные текущим маршрутом">↻</button><button class="btn icon danger" data-route-delete="'+esc(r.id)+'" type="button" data-tip="Удалить">×</button></div></article>').join(""):'<div class="empty">В этой папке пока нет маршрутов</div>';
    document.querySelectorAll(".map-group").forEach(x=>{x.open=openGroups.has(x.dataset.groupId)});
    document.querySelectorAll(".map-folder-picker").forEach(x=>{if(openFolders.has(x.dataset.folderKind+"|"+(x.dataset.itemId||"")))x.querySelector(".map-folder-menu").hidden=false});
    lastDataSignature=JSON.stringify(data);
    updateSelected();$("map-route-build").disabled=!$("map-route-from").value||!$("map-route-to").value||$("map-route-from").value===$("map-route-to").value;
  }
  function comboOptions(){
    const items=[],current=parse(selectedUrl);
    if(current?.type==="address")items.push({id:"map:selected",label:"Текущая метка · "+coord(current)});
    data.map_addresses.forEach(x=>{const first=data.orders.find(o=>orderIds(x).includes(String(o.id)));items.push({id:"marker:"+x.id,label:x.group_name||title(first||{number:"—"})})});
    data.map_custom_addresses.forEach(x=>items.push({id:"custom:"+x.id,label:"★ "+x.name}));
    data.map_customer_addresses.forEach(x=>items.push({id:"customer:"+x.customer_key,label:"Заказчик · "+(x.customer_name||x.customer_key)}));
    return items;
  }
  function updateRouteBuildState(){
    const from=$("map-route-from").value,to=$("map-route-to").value;
    $("map-route-build").disabled=!from||!to||from===to||!resolve(from)||!resolve(to);
  }
  function renderCombo(which){
    const root=$("map-route-"+which+"-picker"),hidden=$("map-route-"+which),trigger=root.querySelector(".map-combo-trigger"),search=root.querySelector(".map-combo-search"),list=root.querySelector(".map-combo-options");
    const items=comboOptions(),selected=items.find(x=>x.id===hidden.value);trigger.textContent=selected?.label||"Выберите адрес";
    const q=search.value.trim().toLocaleLowerCase("ru"),filtered=items.filter(x=>!q||x.label.toLocaleLowerCase("ru").includes(q));
    list.innerHTML=filtered.length?filtered.map(x=>'<button class="map-combo-option '+(x.id===hidden.value?'is-selected':'')+'" type="button" data-combo-value="'+esc(x.id)+'">'+esc(x.label)+'</button>').join(""):'<div class="empty">Ничего не найдено</div>';
    updateRouteBuildState();
  }
  async function refresh(){
    if(busy||!$("map-dialog-backdrop")?.hidden||!$("map-assign-backdrop")?.hidden)return;
    try{
      if(!state.doc){$("map-window-status").textContent="Откройте отчёт, чтобы работать с адресами.";return}
      mapPanelReadDocument();
      normalizeAddresses();
      if(JSON.stringify(data)!==lastDataSignature)render();
      const api=window.pywebview?.api;
      const current=api?.map_get_url?await api.map_get_url():"";
      if(current&&current!==selectedUrl){selectedUrl=current;if(parse(selectedUrl)?.type!=="route")builtRoute="";updateSelected()}
      $("map-window-status").textContent="Связь с текущим отчётом активна";
    }catch(e){$("map-window-status").textContent="Не удалось обновить данные карты: "+e.message}
  }
  $("map-order-search").addEventListener("input",render);
  $("map-customers-list").addEventListener("click",async e=>{
    const show=e.target.closest("[data-customer-show]"),route=e.target.closest("[data-customer-route]"),remove=e.target.closest("[data-customer-delete]"),button=e.target.closest("[data-customer-assign]");
    if(remove){
      const key=remove.dataset.customerDelete,saved=data.map_customer_addresses.find(x=>String(x.customer_key)===key);
      if(!saved)return;
      const ok=await dialog({title:"Удаление адреса заказчика",message:"Удалить сохранённый адрес заказчика «"+(saved.customer_name||key)+"»?",confirm:"Удалить"});
      if(!ok)return;
      data.map_customer_addresses=data.map_customer_addresses.filter(x=>String(x.customer_key)!==key);
      busy=true;try{await save();render()}catch(err){notify(err.message)}finally{busy=false}
      return;
    }
    if(route){const which=route.dataset.point==="A"?"from":"to";$("map-route-"+which).value="customer:"+route.dataset.customerRoute;renderCombo(which);updateRouteBuildState();return}
    if(show){const saved=data.map_customer_addresses.find(x=>String(x.customer_key)===show.dataset.customerShow);if(saved?.url)await navigate(saved.url);else notify("У заказчика не сохранена ссылка на адрес.");return}
    if(!button)return;
    const point=parse(selectedUrl);if(point?.type!=="address")return notify("Сначала выберите адресную точку на карте 2ГИС.");
    const key=button.dataset.customerAssign;
    const order=data.orders.find(o=>{
      const value=o.customer??o.customer_name??"Без заказчика";
      const identity=String(o.customer_id??(typeof value==="object"?(value.id??value.name??"Без заказчика"):value));
      return identity===key;
    });
    const raw=order?.customer??order?.customer_name??"Без заказчика";
    const name=String(typeof raw==="object"?(raw.name||raw.title||raw.id||"Без заказчика"):raw);
    const old=data.map_customer_addresses.find(x=>String(x.customer_key)===key);
    if(old){const ok=await dialog({title:"Замена адреса заказчика",message:"Заменить сохранённый адрес заказчика «"+name+"» на выбранную точку?",confirm:"Заменить"});if(!ok)return}
    const record={...point,id:old?.id||crypto.randomUUID(),customer_key:key,customer_name:name};
    if(old)data.map_customer_addresses=data.map_customer_addresses.map(x=>String(x.customer_key)===key?record:x);
    else data.map_customer_addresses.push(record);
    busy=true;try{await save();render()}catch(err){notify(err.message)}finally{busy=false}
  });
  document.addEventListener("click",async e=>{
    const renameFolder=e.target.closest("[data-folder-rename]");
    if(renameFolder){
      const kind=renameFolder.dataset.folderRename,id=renameFolder.dataset.folderId;
      const folders=kind==="address-filter"?data.map_address_folders:data.map_route_folders;
      const folder=folders.find(x=>String(x.id)===String(id));if(!folder)return;
      const name=await dialog({title:"Переименование папки",message:"Введите новое название папки.",value:folder.name||"",input:true,confirm:"Сохранить"});
      if(!name?.trim())return;
      folder.name=name.trim();busy=true;try{await save();render()}catch(err){notify(err.message)}finally{busy=false}
      e.stopPropagation();return;
    }
    const deleteFolder=e.target.closest("[data-folder-delete]");
    if(deleteFolder){
      const kind=deleteFolder.dataset.folderDelete,id=deleteFolder.dataset.folderId;
      const folders=kind==="address-filter"?data.map_address_folders:data.map_route_folders;
      const folder=folders.find(x=>String(x.id)===String(id));if(!folder)return;
      const ok=await dialog({title:"Удаление папки",message:"Удалить папку «"+folder.name+"»? Сохранённые элементы останутся и перейдут в «Без папки».",confirm:"Удалить"});
      if(!ok)return;
      if(kind==="address-filter"){
        data.map_custom_addresses.forEach(x=>{if(String(x.folder_id||"default")===String(id))x.folder_id="default"});
        data.map_address_folders=data.map_address_folders.filter(x=>String(x.id)!==String(id));addressFolderFilter="all";
      }else{
        data.map_routes.forEach(x=>{if(String(x.folder_id||"default")===String(id))x.folder_id="default"});
        data.map_route_folders=data.map_route_folders.filter(x=>String(x.id)!==String(id));routeFolderFilter="all";
      }
      busy=true;try{await save();render()}catch(err){notify(err.message)}finally{busy=false}
      e.stopPropagation();return;
    }
    const trigger=e.target.closest("[data-folder-trigger]");
    if(trigger){
      const root=trigger.closest(".map-folder-picker"),menu=root.querySelector(".map-folder-menu"),opening=menu.hidden;
      document.querySelectorAll(".map-folder-menu").forEach(m=>{m.hidden=true;m.style.position="";m.style.left="";m.style.top="";m.style.right="";m.style.maxHeight=""});
      menu.hidden=!opening;trigger.setAttribute("aria-expanded",String(opening));
      if(opening&&(root.dataset.folderKind==="address-move"||root.dataset.folderKind==="route-move")){
        menu.style.position="fixed";menu.style.left="auto";menu.style.right="auto";
        const rect=trigger.getBoundingClientRect(),width=Math.min(250,window.innerWidth-24),gap=6;
        menu.style.width=width+"px";menu.style.maxHeight="min(230px, calc(100dvh - 24px))";
        const below=Math.max(0,window.innerHeight-rect.bottom-gap-12),above=Math.max(0,rect.top-gap-12);
        const openUp=above>below;
        const available=Math.max(80,openUp?above:below);
        menu.style.maxHeight=Math.min(230,available)+"px";
        const measured=menu.getBoundingClientRect(),left=Math.max(12,Math.min(window.innerWidth-measured.width-12,rect.right-measured.width));
        menu.style.left=left+"px";menu.style.top=(openUp?Math.max(12,rect.top-gap):Math.min(window.innerHeight-12,rect.bottom+gap))+"px";
        if(openUp)menu.style.transform="translateY(-100%)";else menu.style.transform="";
      }
      e.stopPropagation();return;
    }
    const choice=e.target.closest("[data-folder-choice]");
    if(choice){
      const root=choice.closest(".map-folder-picker"),kind=root.dataset.folderKind,value=choice.dataset.folderChoice,id=root.dataset.itemId;
      document.querySelectorAll(".map-folder-menu").forEach(m=>m.hidden=true);
      if(kind==="address-filter")addressFolderFilter=value;
      else if(kind==="route-filter")routeFolderFilter=value;
      else if(kind==="address-move"){const item=data.map_custom_addresses.find(x=>String(x.id)===id);if(item)item.folder_id=value}
      else if(kind==="route-move"){const item=data.map_routes.find(x=>String(x.id)===id);if(item)item.folder_id=value}
      busy=true;try{await save();render()}catch(err){notify(err.message)}finally{busy=false}
      e.stopPropagation();return;
    }
    if(!e.target.closest(".map-folder-picker"))document.querySelectorAll(".map-folder-menu").forEach(m=>{m.hidden=true;m.style.position="";m.style.left="";m.style.top="";m.style.right="";m.style.maxHeight="";m.style.transform=""});
  });
  ["from","to"].forEach(which=>{
    const root=$("map-route-"+which+"-picker"),trigger=root.querySelector(".map-combo-trigger"),menu=root.querySelector(".map-combo-menu"),search=root.querySelector(".map-combo-search"),hidden=$("map-route-"+which);
    trigger.addEventListener("click",()=>{const open=menu.hidden;document.querySelectorAll(".map-combo-menu").forEach(x=>x.hidden=true);document.querySelectorAll(".map-combo-trigger").forEach(x=>x.setAttribute("aria-expanded","false"));menu.hidden=!open;trigger.setAttribute("aria-expanded",String(open));if(open){search.value="";renderCombo(which);search.focus()}});
    search.addEventListener("input",()=>renderCombo(which));
    root.querySelector(".map-combo-options").addEventListener("click",e=>{const b=e.target.closest("[data-combo-value]");if(!b)return;hidden.value=b.dataset.comboValue;menu.hidden=true;trigger.setAttribute("aria-expanded","false");renderCombo(which);$("map-route-build").disabled=!$("map-route-from").value||!$("map-route-to").value||$("map-route-from").value===$("map-route-to").value});
  });
  document.addEventListener("click",e=>{if(!e.target.closest(".map-combo"))document.querySelectorAll(".map-combo-menu").forEach(x=>x.hidden=true)});
  function renderAssignList(){
    const q=$("map-assign-search").value.trim().toLocaleLowerCase("ru");
    const addressedIds=new Set(data.map_addresses.flatMap(x=>orderIds(x)));
    const rows=data.orders.filter(o=>!addressedIds.has(String(o.id))&&(!q||title(o).toLocaleLowerCase("ru").includes(q)));
    $("map-assign-list").innerHTML=rows.length?rows.map(o=>'<label class="map-assign-row"><input type="checkbox" value="'+esc(o.id)+'" '+(assignSelectedIds.has(String(o.id))?'checked':'')+'><span><strong>'+esc(title(o))+'</strong></span></label>').join(""):'<div class="empty">Нет заказов без назначенного адреса</div>';
  }
  function closeAssignModal(){$("map-assign-backdrop").hidden=true}
  function openAssignModal(marker){
    const p=marker||parse(selectedUrl);if(p?.type!=="address")return notify("Сначала выберите точку на карте 2ГИС.");
    $("map-assign-backdrop").dataset.marker=JSON.stringify(p);
    const target=data.map_addresses.find(x=>markerKey(x)===markerKey(p));
    assignSelectedIds=new Set(target?orderIds(target):[]);
    $("map-assign-search").value="";$("map-assign-list").innerHTML="";
    renderAssignList();$("map-assign-backdrop").hidden=false;$("map-assign-search").focus();
  }
  $("map-assign-unaddressed").addEventListener("click",()=>openAssignModal());
  $("map-assign-confirm").addEventListener("click",async()=>{
    const p=JSON.parse($("map-assign-backdrop").dataset.marker||"null"),ids=[...$("map-assign-list").querySelectorAll('input[type="checkbox"]:checked')].map(x=>String(x.value));
    if(!p||!ids.length)return notify("Выберите хотя бы один заказ.");
    const moving=ids.filter(id=>{const old=data.map_addresses.find(x=>orderIds(x).includes(id));return old&&markerKey(old)!==markerKey(p)});
    if(moving.length){
      const ok=await dialog({title:"Изменение адреса заказа",message:"У "+moving.length+" выбранных заказов уже есть адрес. Перенести их в новую группу?",confirm:"Перенести"});
      if(!ok)return;
    }
    const key=markerKey(p),targetBefore=data.map_addresses.find(x=>markerKey(x)===key);
    const targetSnapshot=targetBefore?{...targetBefore,order_ids:[]}:null;
    let groupName="";
    const resultingCount=new Set([...orderIds(targetBefore||{}),...ids]).size;
    if(!targetBefore?.group_name&&resultingCount>1){
      const first=data.orders.find(o=>String(o.id)===ids[0]);
      groupName=await dialog({title:"Название группы",message:"Укажите название группы заказов.",value:first?title(first):"Группа заказов",input:true,confirm:"Продолжить"});
      if(!groupName?.trim())return;
    }
    data.map_addresses.forEach(x=>{
      x.order_ids=orderIds(x).filter(id=>!ids.includes(id));
    });
    data.map_addresses=data.map_addresses.filter(x=>orderIds(x).length);
    let target=data.map_addresses.find(x=>markerKey(x)===key);
    if(!target){target=targetSnapshot||{...p,id:crypto.randomUUID(),order_ids:[]};data.map_addresses.push(target)}
    ids.forEach(id=>{if(!target.order_ids.includes(id))target.order_ids.push(id)});
    if(groupName.trim())target.group_name=groupName.trim();
    busy=true;try{await save();closeAssignModal();render()}catch(err){notify(err.message)}finally{busy=false}
  });
  $("map-assign-search").addEventListener("input",renderAssignList);
  $("map-assign-cancel").addEventListener("click",closeAssignModal);
  $("map-assign-backdrop").addEventListener("click",e=>{if(e.target===$("map-assign-backdrop"))closeAssignModal()});
  $("map-assign-list").addEventListener("change",e=>{
    const checkbox=e.target.closest('input[type="checkbox"]');if(!checkbox)return;
    const id=String(checkbox.value);
    if(checkbox.checked)assignSelectedIds.add(id);else assignSelectedIds.delete(id);
    renderAssignList();
  });
  $("map-orders-list").addEventListener("click",async e=>{
    const point=e.target.closest("[data-route-marker]"),show=e.target.closest("[data-show-marker]"),assign=e.target.closest("[data-assign-marker]"),remove=e.target.closest("[data-remove-marker]"),unlink=e.target.closest("[data-unlink-order]"),rename=e.target.closest("[data-group-rename]"),replace=e.target.closest("[data-group-replace]");
    if(point){e.preventDefault();e.stopPropagation();const which=point.dataset.point==="A"?"from":"to";$("map-route-"+which).value=point.dataset.routeMarker;renderCombo(which);updateRouteBuildState();return}
    if(rename){e.preventDefault();e.stopPropagation();const x=data.map_addresses.find(a=>String(a.id)===rename.dataset.groupRename);if(!x)return;const first=data.orders.find(o=>orderIds(x).includes(String(o.id)));const name=await dialog({title:"Переименование группы",message:"Введите новое название группы.",value:x.group_name||title(first||{}),input:true,confirm:"Сохранить"});if(!name?.trim())return;x.group_name=name.trim();busy=true;try{await save();render()}catch(err){notify(err.message)}finally{busy=false}return}
    if(replace){e.preventDefault();e.stopPropagation();const x=data.map_addresses.find(a=>String(a.id)===replace.dataset.groupReplace),pointNow=parse(selectedUrl);if(!x)return;if(pointNow?.type!=="address")return notify("Сначала выберите новую точку на карте 2ГИС.");const ok=await dialog({title:"Замена адреса группы",message:"Перенести группу «"+(x.group_name||"Заказы") +"» на выбранную точку карты?",confirm:"Заменить"});if(!ok)return;const ids=orderIds(x);Object.assign(x,pointNow,{id:x.id,order_ids:ids,group_name:x.group_name});busy=true;try{await save();render()}catch(err){notify(err.message)}finally{busy=false}return}
    if(show){e.preventDefault();e.stopPropagation();const x=data.map_addresses.find(a=>String(a.id)===show.dataset.showMarker);if(!x)return;const city=String(x.city||"shakhty").replace(/[^a-z0-9-]/gi,"");const markerUrl=x.url&&parse(x.url)?.type==="address"?x.url:"https://2gis.ru/"+city+"/geo/"+(x.geo_id?String(x.geo_id)+"/":"")+encodeURIComponent(coord(x));try{await navigate(markerUrl)}catch(err){notify(err.message)}return}
    if(assign){const x=data.map_addresses.find(a=>String(a.id)===assign.dataset.assignMarker);if(x)openAssignModal(x);return}
    if(unlink){const id=String(unlink.dataset.unlinkOrder);data.map_addresses.forEach(x=>x.order_ids=orderIds(x).filter(v=>v!==id));data.map_addresses=data.map_addresses.filter(x=>orderIds(x).length);busy=true;try{await save();render()}catch(err){notify(err.message)}finally{busy=false};return}
    if(remove){data.map_addresses=data.map_addresses.filter(x=>String(x.id)!==remove.dataset.removeMarker);busy=true;try{await save();render()}catch(err){notify(err.message)}finally{busy=false}}
  });
  $("map-save-custom").addEventListener("click",async()=>{
    const p=parse(selectedUrl);if(p?.type!=="address")return;
    const name=await dialog({title:"Новый адрес",message:"Введите название сохранённой метки.",value:"Новый адрес",input:true,confirm:"Сохранить"});if(!name?.trim())return;
    data.map_custom_addresses.push({...p,id:crypto.randomUUID(),name:name.trim(),folder_id:addressFolderFilter==="all"?"default":addressFolderFilter});
    busy=true;try{await save();render()}catch(e){notify(e.message)}finally{busy=false}
  });
  $("map-folder-add").addEventListener("click",async()=>{
    const name=await dialog({title:"Новая папка",message:"Введите название папки.",input:true,confirm:"Создать"});if(!name?.trim())return;
    data.map_address_folders.push({id:crypto.randomUUID(),name:name.trim()});busy=true;try{await save();render()}catch(e){notify(e.message)}finally{busy=false}
  });

  $("map-route-folder-add").addEventListener("click",async()=>{
    const name=await dialog({title:"Новая папка маршрутов",message:"Введите название папки.",input:true,confirm:"Создать"});if(!name?.trim())return;
    data.map_route_folders.push({id:crypto.randomUUID(),name:name.trim()});busy=true;try{await save();render()}catch(e){notify(e.message)}finally{busy=false}
  });

  $("map-custom-addresses").addEventListener("click",async e=>{
    const o=e.target.closest("[data-custom-open]"),d=e.target.closest("[data-custom-delete]"),p=e.target.closest("[data-route-marker]"),overwrite=e.target.closest("[data-custom-overwrite]"),rename=e.target.closest("[data-custom-rename]");
    if(rename){
      const x=data.map_custom_addresses.find(a=>String(a.id)===rename.dataset.customRename);if(!x)return;
      const name=await dialog({title:"Переименование адреса",message:"Введите новое название сохранённой метки.",value:x.name||"",input:true,confirm:"Сохранить"});
      if(!name?.trim())return;
      x.name=name.trim();busy=true;try{await save();render()}catch(err){notify(err.message)}finally{busy=false}
      return;
    }
    if(p){const which=p.dataset.point==="A"?"from":"to";$("map-route-"+which).value=p.dataset.routeMarker;renderCombo(which);updateRouteBuildState();return}
    if(overwrite){
      const x=data.map_custom_addresses.find(a=>a.id===overwrite.dataset.customOverwrite),point=parse(selectedUrl);
      if(!x)return;if(point?.type!=="address")return notify("Сначала выберите новую точку на карте 2ГИС.");
      const ok=await dialog({title:"Перезапись адреса",message:"Заменить координаты и ссылку карточки «"+x.name+"» на текущую точку?",confirm:"Перезаписать"});if(!ok)return;
      Object.assign(x,point,{id:x.id,name:x.name,folder_id:x.folder_id||"default"});busy=true;try{await save();render()}catch(err){notify(err.message)}finally{busy=false}return;
    }
    if(o){const x=data.map_custom_addresses.find(a=>a.id===o.dataset.customOpen);if(x)await navigate(x.url)}
    if(d){data.map_custom_addresses=data.map_custom_addresses.filter(x=>x.id!==d.dataset.customDelete);busy=true;try{await save();render()}catch(err){notify(err.message)}finally{busy=false}}
  });

  $("map-route-build").addEventListener("click",async()=>{
    const a=resolve($("map-route-from").value),b=resolve($("map-route-to").value);if(!a||!b)return;
    builtRoute=routeUrl(a,b);await navigate(builtRoute);
  });
  $("map-route-reverse").addEventListener("click",async()=>{
    const from=$("map-route-from"),to=$("map-route-to");
    const value=from.value;from.value=to.value;to.value=value;
    renderCombo("from");renderCombo("to");
    const a=resolve(from.value),b=resolve(to.value),build=$("map-route-build");
    build.disabled=!a||!b||from.value===to.value;
    if(!a||!b||from.value===to.value)return;
    try{builtRoute=routeUrl(a,b);await navigate(builtRoute)}
    catch(error){notify(error.message)}
  });
  $("map-route-save").addEventListener("click",async()=>{
    const url=parse(selectedUrl)?.type==="route"?selectedUrl:builtRoute;if(!url)return;
    const fromId=$("map-route-from").value,toId=$("map-route-to").value;
    const a=resolve(fromId),b=resolve(toId);
    const fromLabel=comboOptions().find(x=>x.id===fromId)?.label||"Адрес А";
    const toLabel=comboOptions().find(x=>x.id===toId)?.label||"Адрес Б";
    const suggested=routeSuggestedName(url,a,b,fromLabel,toLabel);
    const name=await dialog({title:"Сохранение маршрута",message:"Укажите название для сохранённого маршрута.",value:suggested,input:true,confirm:"Сохранить"});
    if(!name?.trim())return;
    data.map_routes.push({id:crypto.randomUUID(),name:name.trim(),description:"Сохранённый маршрут 2ГИС",url,from_order_id:a?.order_id||"",to_order_id:b?.order_id||"",folder_id:routeFolderFilter==="all"?"default":routeFolderFilter});
    busy=true;try{await save();render()}catch(e){notify(e.message)}finally{busy=false}
  });
  $("map-saved-routes").addEventListener("click",async e=>{
    const o=e.target.closest("[data-route-open]"),d=e.target.closest("[data-route-delete]"),edit=e.target.closest("[data-route-edit]"),overwrite=e.target.closest("[data-route-overwrite]");
    if(o){const x=data.map_routes.find(r=>r.id===o.dataset.routeOpen);if(x)await navigate(x.url)}
    if(edit){const x=data.map_routes.find(r=>r.id===edit.dataset.routeEdit);if(!x)return;const name=await dialog({title:"Переименование маршрута",message:"Введите новое название маршрута.",value:x.name||"",input:true,confirm:"Сохранить"});if(!name?.trim())return;x.name=name.trim();busy=true;try{await save();render()}catch(err){notify(err.message)}finally{busy=false}}
    if(overwrite){
      const x=data.map_routes.find(r=>r.id===overwrite.dataset.routeOverwrite),url=parse(selectedUrl)?.type==="route"?selectedUrl:builtRoute;
      if(!x)return;if(!url)return notify("Сначала откройте или постройте новый маршрут.");
      const ok=await dialog({title:"Перезапись маршрута",message:"Заменить ссылку и данные карточки «"+x.name+"» текущим маршрутом?",confirm:"Перезаписать"});if(!ok)return;
      x.url=url;x.description="Сохранённый маршрут 2ГИС";
      x.from_order_id=resolve($("map-route-from").value)?.order_id||"";x.to_order_id=resolve($("map-route-to").value)?.order_id||"";
      busy=true;try{await save();render()}catch(err){notify(err.message)}finally{busy=false}
    }
    if(d){data.map_routes=data.map_routes.filter(x=>x.id!==d.dataset.routeDelete);busy=true;try{await save();render()}catch(err){notify(err.message)}finally{busy=false}}
  });
  refresh();setInterval(refresh,900);
  const mapPanelElement=$("map-side-panel"),mapPanelResize=$("map-side-resize");
  const mapPanelWidthKey="map_panel_width";
  const clampMapPanelWidth=value=>Math.max(300,Math.min(560,Math.round(Number(value)||358)));
  const applyMapPanelWidth=value=>{
    const width=clampMapPanelWidth(value);
    mapPanelElement?.style.setProperty("--map-side-width",width+"px");
    return width;
  };
  const saveMapPanelWidth=async width=>{
    try{
      const response=await fetch("/api/ui-pref",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({key:mapPanelWidthKey,value:width})});
      if(!response.ok)throw new Error("Не удалось сохранить ширину панели");
    }catch(error){console.warn("FinMaster: map panel preference",error)}
  };
  fetch("/api/bootstrap").then(response=>response.ok?response.json():null).then(payload=>{
    const stored=Number(payload?.ui_prefs?.[mapPanelWidthKey]);
    if(Number.isFinite(stored)&&stored>=300&&stored<=560){
      applyMapPanelWidth(stored);
      requestAnimationFrame(()=>window.updateMapBrowserBounds?.());
    }
  }).catch(()=>{});
  let mapPanelDrag=null;
  mapPanelResize?.addEventListener("pointerdown",e=>{
    if(mapPanelElement?.classList.contains("is-collapsed"))return;
    e.preventDefault();
    mapPanelDrag={pointerId:e.pointerId,x:e.clientX,width:mapPanelElement.getBoundingClientRect().width};
    mapPanelElement.style.transition="none";
    document.body.classList.add("map-panel-resizing");
    try{mapPanelResize.setPointerCapture(e.pointerId)}catch{}
  });
  window.addEventListener("pointermove",e=>{
    if(!mapPanelDrag||e.pointerId!==mapPanelDrag.pointerId)return;
    applyMapPanelWidth(mapPanelDrag.width-(e.clientX-mapPanelDrag.x));
  });
  const finishMapPanelResize=e=>{
    if(!mapPanelDrag||(e&&e.pointerId!==mapPanelDrag.pointerId))return;
    const width=applyMapPanelWidth(mapPanelElement.getBoundingClientRect().width);
    mapPanelDrag=null;
    mapPanelElement.style.transition="";
    document.body.classList.remove("map-panel-resizing");
    saveMapPanelWidth(width);
  };
  window.addEventListener("pointerup",finishMapPanelResize);
  window.addEventListener("pointercancel",finishMapPanelResize);
  mapPanelResize?.addEventListener("lostpointercapture",finishMapPanelResize);
  window.__fmMapPanelRefresh = refresh;
  window.__fmMapOpenOrder = async orderId => {
    mapPanelReadDocument();
    normalizeAddresses();
    const marker = address(orderId);
    if (!marker) return false;
    document.querySelector('nav button[data-view="map"]')?.click();
    const city = String(marker.city || "shakhty").replace(/[^a-z0-9-]/gi, "");
    const markerUrl = marker.url && parse(marker.url)?.type === "address"
      ? marker.url
      : "https://2gis.ru/" + city + "/geo/" + (marker.geo_id ? String(marker.geo_id) + "/" : "") + encodeURIComponent(coord(marker));
    try {
      await navigate(markerUrl);
      return true;
    } catch (error) {
      notify(error.message || "Не удалось открыть метку заказа");
      return false;
    }
  };
  refresh();
}
})();