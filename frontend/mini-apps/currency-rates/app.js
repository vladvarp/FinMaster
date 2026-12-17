(()=> {
    "use strict";const API="https://api.frankfurter.dev/v2", $=id=>document.getElementById(id);const state= {
        currencies:[], rates: {
        }, previous: {
        }, favorites:["USD", "GBP", "CZK", "RUB"], base:"EUR", filter:"all", search:"", from:"EUR", to:"USD", history:[], historyCode:"USD", busy:false
    };const popular=["USD", "EUR", "GBP", "JPY", "CHF", "CNY", "CZK", "PLN", "RUB", "CAD", "AUD", "TRY", "AED", "INR"];const flags= {
        AED:"ae", AFN:"af", ALL:"al", AMD:"am", ANG:"cw", AOA:"ao", ARS:"ar", AUD:"au", AWG:"aw", AZN:"az", BAM:"ba", BBD:"bb", BDT:"bd", BGN:"bg", BHD:"bh", BIF:"bi", BMD:"bm", BND:"bn", BOB:"bo", BRL:"br", BSD:"bs", BTN:"bt", BWP:"bw", BYN:"by", BZD:"bz", CAD:"ca", CDF:"cd", CHF:"ch", CLP:"cl", CNY:"cn", COP:"co", CRC:"cr", CUP:"cu", CVE:"cv", CZK:"cz", DJF:"dj", DKK:"dk", DOP:"do", DZD:"dz", EGP:"eg", ERN:"er", ETB:"et", EUR:"eu", FJD:"fj", FKP:"fk", GBP:"gb", GEL:"ge", GHS:"gh", GIP:"gi", GMD:"gm", GNF:"gn", GTQ:"gt", GYD:"gy", HKD:"hk", HNL:"hn", HTG:"ht", HUF:"hu", IDR:"id", ILS:"il", INR:"in", IQD:"iq", IRR:"ir", ISK:"is", JMD:"jm", JOD:"jo", JPY:"jp", KES:"ke", KGS:"kg", KHR:"kh", KMF:"km", KPW:"kp", KRW:"kr", KWD:"kw", KYD:"ky", KZT:"kz", LAK:"la", LBP:"lb", LKR:"lk", LRD:"lr", LSL:"ls", LYD:"ly", MAD:"ma", MDL:"md", MGA:"mg", MKD:"mk", MMK:"mm", MNT:"mn", MOP:"mo", MRU:"mr", MUR:"mu", MVR:"mv", MWK:"mw", MXN:"mx", MYR:"my", MZN:"mz", NAD:"na", NGN:"ng", NIO:"ni", NOK:"no", NPR:"np", NZD:"nz", OMR:"om", PAB:"pa", PEN:"pe", PGK:"pg", PHP:"ph", PKR:"pk", PLN:"pl", PYG:"py", QAR:"qa", RON:"ro", RSD:"rs", RUB:"ru", RWF:"rw", SAR:"sa", SBD:"sb", SCR:"sc", SDG:"sd", SEK:"se", SGD:"sg", SHP:"sh", SLE:"sl", SOS:"so", SRD:"sr", SSP:"ss", STN:"st", SYP:"sy", SZL:"sz", THB:"th", TJS:"tj", TMT:"tm", TND:"tn", TOP:"to", TRY:"tr", TTD:"tt", TWD:"tw", TZS:"tz", UAH:"ua", UGX:"ug", USD:"us", UYU:"uy", UZS:"uz", VES:"ve", VND:"vn", VUV:"vu", WST:"ws", XAF:"cm", XCD:"ag", XOF:"sn", XPF:"pf", YER:"ye", ZAR:"za", ZMW:"zm", ZWG:"zw"
    };const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fmt=(n,d=4)=>Number.isFinite(Number(n))?new Intl.NumberFormat("ru-RU",{maximumFractionDigits:d}).format(Number(n)):"—";
const ruNames={USD:"Доллар США",EUR:"Евро",GBP:"Фунт стерлингов",JPY:"Японская иена",CHF:"Швейцарский франк",CNY:"Китайский юань",CZK:"Чешская крона",PLN:"Польский злотый",RUB:"Российский рубль",CAD:"Канадский доллар",AUD:"Австралийский доллар",NZD:"Новозеландский доллар",TRY:"Турецкая лира",AED:"Дирхам ОАЭ",INR:"Индийская рупия",BRL:"Бразильский реал",KRW:"Южнокорейская вона",SEK:"Шведская крона",NOK:"Норвежская крона",DKK:"Датская крона",HUF:"Венгерский форинт",RON:"Румынский лей",BGN:"Болгарский лев",ISK:"Исландская крона",MXN:"Мексиканское песо",ZAR:"Южноафриканский рэнд",SGD:"Сингапурский доллар",HKD:"Гонконгский доллар",THB:"Тайский бат",IDR:"Индонезийская рупия",ILS:"Новый израильский шекель",MYR:"Малайзийский ринггит",PHP:"Филиппинское песо",CLP:"Чилийское песо",COP:"Колумбийское песо",ARS:"Аргентинское песо",UAH:"Украинская гривна",GEL:"Грузинский лари",KZT:"Казахстанский тенге",EGP:"Египетский фунт",MAD:"Марокканский дирхам",TWD:"Новый тайваньский доллар"};
const currency=code=>state.currencies.find(x=>x.iso_code===code), name=code=>ruNames[code]||currency(code)?.name||code;
const flag=code=>{const country=flags[code];return country?'<img loading="lazy" decoding="async" src="https://cdn.jsdelivr.net/gh/lipis/flag-icons/flags/4x3/'+country+'.svg" alt="" onerror="if(this.dataset.fallback){this.remove();this.parentElement.classList.add(\'flag-missing\')}else{this.dataset.fallback=1;this.src=\'https://flagcdn.com/'+country+'.svg\'}">':'<span class="flag-fallback">'+esc(code.slice(0,2))+'</span>'};
    function toast(s) {
        const e=$("toast");e.textContent=s;e.classList.add("show");clearTimeout(toast.timer);toast.timer=setTimeout(()=>e.classList.remove("show"), 1900)
    }
    function status(k, s) {
        $("status").className="fx-status "+k;$("status").innerHTML="<i></i> "+esc(s)
    }
    function postPrefs() {
        try {
            parent.postMessage( {
                type:"finmaster-currency-preferences", favorites:state.favorites, base:state.base
            }, "*")
        }
        catch(e) {
        }
    }
    function renderAll() {
        renderFavorites();renderCatalog();renderConverter();renderPairs()
    }
    function persistFav() {
        try {
            localStorage.setItem("finmaster.currency.favorites", JSON.stringify(state.favorites))
        }
        catch(e) {
        }
        postPrefs();renderAll()
    }
    function toggleFav(code) {
        state.favorites=state.favorites.includes(code)?state.favorites.filter(x=>x!==code):[...state.favorites, code];persistFav();toast(state.favorites.includes(code)?"Добавлено в избранное":"Удалено из избранного")
    }
    window.addEventListener("message", (event) => {
        if (event.source !== parent || event.data?.type !== "finmaster-currency-init") {
            return;
        }

        if (Array.isArray(event.data.favorites)) {
            state.favorites = [...new Set(
                event.data.favorites.filter(code => /^[A-Z]{3}$/.test(code))
            )].slice(0, 80);
        }

        const nextBase = /^[A-Z]{3}$/.test(event.data.base || "")
            ? event.data.base
            : "EUR";
        const baseChanged = nextBase !== state.base;

        if (baseChanged) {
            state.rates = {};
            state.previous = {};
            state.history = [];
        }

        state.base = nextBase;
        state.from = state.base;

        try {
            localStorage.setItem(
                "finmaster.currency.favorites",
                JSON.stringify(state.favorites)
            );
        } catch (error) {
        }

        renderCurrencySelect("base-currency");
        renderSelectors();
        renderAll();
        loadRates();

        if ($("view-history").classList.contains("active")) {
            loadHistory();
        }
    });try {
        const v=JSON.parse(localStorage.getItem("finmaster.currency.favorites")||"null");if(Array.isArray(v)&&v.length)state.favorites=v
    }
    catch(e) {
    }
    async function json(url) {
        const r=await fetch(url,  {
            cache:"no-store", headers: {
                Accept:"application/json"
            }
        });if(!r.ok)throw Error("Сервис курсов ответил: "+r.status);return r.json()
    }
    async function loadCurrencies() {
        state.currencies=(await json(API+"/currencies")).filter(x=>x.iso_code&&x.name).sort((a, b)=>a.name.localeCompare(b.name, "ru"));renderSelectors();$("catalog-count").textContent=state.currencies.length+" валют в каталоге"
    }
    let ratesRequestId = 0;

    async function loadRates() {
        const requestId = ++ratesRequestId;
        const base = state.base;

        state.busy = true;
        status("", "Обновление…");

        try {
            const rows = await json(
                API + "/rates?base=" + encodeURIComponent(base)
            );

            if (requestId !== ratesRequestId || base !== state.base) {
                return;
            }

            const rates = { [base]: 1 };

            rows.forEach(row => {
                if (row.base === base && row.quote) {
                    rates[row.quote] = Number(row.rate);
                }
            });

            state.previous = state.rates;
            state.rates = rates;

            const date = rows[0]?.date || new Date().toISOString().slice(0, 10);
            $("rate-date").textContent = "Дата курса: " +
                new Intl.DateTimeFormat("ru-RU").format(new Date(date + "T12:00:00"));
            $("base-rate-note").textContent = base + " · " + name(base);
            $("updated-at").textContent = new Intl.DateTimeFormat("ru-RU", {
                hour: "2-digit",
                minute: "2-digit"
            }).format(new Date());

            status("ok", "Курсы получены");
            renderAll();
        } catch (error) {
            if (requestId !== ratesRequestId || base !== state.base) {
                return;
            }

            status("error", "Нет соединения");

            if (!Object.keys(state.rates).length) {
                $("favorites").innerHTML =
                    '<div class="empty">Не удалось загрузить курсы. Проверьте подключение и повторите попытку.</div>';
            }

            toast(error.message);
        } finally {
            if (requestId === ratesRequestId) {
                state.busy = false;
            }
        }
    }
    const rate=c=>c===state.base?1:Number(state.rates[c])||null;const pairRate=(a, b)=>rate(a)&&rate(b)?rate(b)/rate(a):null;const delta=c=> {
        const a=rate(c), b=Number(state.previous[c]);return a&&b&&a!==b?(a/b-1)*100:null
    };function renderFavorites() {
        const host=$("favorites"), items=state.favorites.filter(currency);if(!items.length) {
            host.innerHTML='<div class="empty">Пока пусто. Добавьте валюты звёздочкой в каталоге.</div>';return
        }
        host.innerHTML=items.map(c=> {
            const d=delta(c);return '<article class="favorite-card" data-code="'+c+'"><div class="favorite-top"><span class="flag">'+flag(c)+'</span><span class="favorite-code">'+c+'</span><button class="favorite-remove" type="button" data-remove-fav="'+c+'" aria-label="Удалить валюту из избранного" title="Удалить из избранного">×</button></div><div class="favorite-name">'+esc(name(c))+'</div><div class="favorite-rate">'+fmt(rate(c), 5)+'</div><div class="favorite-foot"><span>за 1 '+state.base+'</span><span class="change '+(d>0?"up":d<0?"down":"")+'">'+(d===null?"—":(d>0?"▲ ":"▼ ")+fmt(Math.abs(d), 2)+"%")+'</span></div></article>'
        }).join("");host.querySelectorAll("[data-code]").forEach(e=>e.addEventListener("click", event=> {
            if(event.target.closest("[data-remove-fav]"))return;state.from=state.base;state.to=e.dataset.code;renderCurrencySelect("from-currency");renderCurrencySelect("to-currency");openTab("converter");renderConverter()
        }));host.querySelectorAll("[data-remove-fav]").forEach(b=>b.addEventListener("click", ()=>toggleFav(b.dataset.removeFav)))
    }
    function renderCatalog() {
        const q=state.search.toLocaleLowerCase("ru");let rows=state.currencies.filter(c=>(!q||[c.iso_code, name(c.iso_code), c.name, c.symbol||""].some(v=>String(v).toLocaleLowerCase("ru").includes(q)))&&(state.filter==="all"||(state.filter==="popular"&&popular.includes(c.iso_code))||(state.filter==="favorites"&&state.favorites.includes(c.iso_code))));const sort=$("sort-currencies").value;if(sort==="code")rows.sort((a, b)=>a.iso_code.localeCompare(b.iso_code));else if(sort==="rate")rows.sort((a, b)=>(rate(b.iso_code)||0)-(rate(a.iso_code)||0));else if(sort==="change")rows.sort((a, b)=>Math.abs(delta(b.iso_code)||0)-Math.abs(delta(a.iso_code)||0));else rows.sort((a, b)=>a.name.localeCompare(b.name, "ru"));rows=[...rows.filter(c=>state.favorites.includes(c.iso_code)), ...rows.filter(c=>!state.favorites.includes(c.iso_code))];$("currency-list").innerHTML=rows.length?rows.map(c=> {
            const code=c.iso_code, d=delta(code), fav=state.favorites.includes(code);return '<div class="currency-row"><div class="currency-info"><span class="flag">'+flag(code)+'</span><div><strong>'+esc(code)+' · '+esc(name(code))+'</strong><small>'+esc(c.symbol||"")+(c.symbol?" · ":"")+"1 "+state.base+" = "+fmt(rate(code), 5)+" "+esc(code)+'</small></div></div><div class="currency-price">'+fmt(rate(code), 5)+'<small class="change '+(d>0?"up":d<0?"down":"")+'">'+(d===null?"":(d>0?"▲ ":"▼ ")+fmt(Math.abs(d), 2)+"%")+'</small></div><button class="star-btn '+(fav?"active":"")+'" data-star="'+code+'" aria-label="Избранное">'+(fav?"★":"☆")+'</button></div>'
        }).join(""):'<div class="empty">По вашему запросу ничего не найдено.</div>';$("currency-list").querySelectorAll("[data-star]").forEach(b=>b.addEventListener("click", ()=>toggleFav(b.dataset.star)))
    }
    function renderCurrencySelectOptions(host, query="") {
        const key=host.dataset.select, field=key==="from-currency"?"from":key==="to-currency"?"to":key==="base-currency"?"base":"historyCode", q=String(query||"").trim().toLocaleLowerCase("ru"), filtered=state.currencies.filter(c=>!q||[c.iso_code, name(c.iso_code), c.name].some(v=>String(v||"").toLocaleLowerCase("ru").includes(q))), options=[...state.favorites.map(code=>filtered.find(c=>c.iso_code===code)).filter(Boolean), ...filtered.filter(c=>!state.favorites.includes(c.iso_code))], list=host.querySelector(".fx-select-options");if(!list)return;list.innerHTML=options.length?options.map(c=>'<button type="button" class="fx-select-option" data-value="'+esc(c.iso_code)+'"><span class="flag">'+flag(c.iso_code)+'</span><span class="fx-select-option-text"><b>'+esc(c.iso_code)+'</b><small>'+esc(name(c.iso_code))+'</small></span></button>').join(""):'<div class="fx-select-empty">Ничего не найдено</div>';list.querySelectorAll("[data-value]").forEach(button=>button.addEventListener("click", ()=> {
            const code=button.dataset.value;state[field]=code;renderCurrencySelect(key);if(field==="base") {
                state.from=code;renderCurrencySelect("base-currency");postPrefs();loadRates()
            }
            else if(field==="historyCode")loadHistory();else renderConverter()
        }))
    }
    function renderCurrencySelect(id) {
        const host=document.querySelector('[data-select="'+id+'"]');if(!host)return;const field=id==="from-currency"?"from":id==="to-currency"?"to":id==="base-currency"?"base":"historyCode", code=state[field];host.innerHTML='<button type="button" class="fx-select-trigger" aria-haspopup="listbox" aria-expanded="false"><span class="flag">'+flag(code)+'</span><span class="fx-select-current"><b>'+esc(code)+'</b><small>'+esc(name(code))+'</small></span><span class="fx-select-caret"></span></button><div class="fx-select-menu" role="listbox" hidden><label class="fx-select-search"><span>⌕</span><input type="search" placeholder="Найти валюту…" autocomplete="off"></label><div class="fx-select-options"></div></div>';const trigger=host.querySelector(".fx-select-trigger"), menu=host.querySelector(".fx-select-menu"), search=host.querySelector(".fx-select-search input");trigger.addEventListener("click", ()=> {
            const opening=menu.hidden;document.querySelectorAll(".fx-select-menu").forEach(m=> {
                m.hidden=true;m.parentElement?.querySelector(".fx-select-trigger")?.setAttribute("aria-expanded", "false")
            });menu.hidden=!opening;trigger.setAttribute("aria-expanded", String(opening));if(opening) {
                search.value="";renderCurrencySelectOptions(host);search.focus()
            }
        });search.addEventListener("input", ()=>renderCurrencySelectOptions(host, search.value));renderCurrencySelectOptions(host)
    }
    function renderSelectors() {
        ["from-currency", "to-currency", "history-code", "base-currency"].forEach(renderCurrencySelect)
    }
    function renderConverter() {
        const n=Number($("amount").value), r=pairRate(state.from, state.to), v=Number.isFinite(n)&&r!==null?n*r:null;$("converted").value=v===null?"":String(Number(v.toFixed(6)));$("conversion-rate").textContent=r===null?"Курс для пары пока недоступен":"1 "+state.from+" = "+fmt(r, 7)+" "+state.to;
    }
    function renderPairs() {
        const pairs=[[state.base, "USD"], [state.base, "GBP"], [state.base, "CZK"], ["USD", "JPY"], ["USD", "CHF"], [state.base, "RUB"]];$("quick-pairs").innerHTML=pairs.map(([a, b])=>'<button class="pair" data-pair="'+a+":"+b+'"><span>'+a+" / "+b+'</span><strong>'+(pairRate(a, b)===null?"—":fmt(pairRate(a, b), 5))+'</strong></button>').join("");$("quick-pairs").querySelectorAll("[data-pair]").forEach(e=>e.addEventListener("click", ()=> {
            [state.from, state.to]=e.dataset.pair.split(":");renderCurrencySelect("from-currency");renderCurrencySelect("to-currency");renderConverter()
        }))
    }
    function openTab(tab) {
        document.querySelectorAll(".tab").forEach(e=>e.classList.toggle("active", e.dataset.tab===tab));document.querySelectorAll(".view").forEach(e=>e.classList.toggle("active", e.id==="view-"+tab));if(tab==="history")loadHistory()
    }
    let historyRequestId = 0;

    async function loadHistory() {
        const requestId = ++historyRequestId;
        const base = state.base;
        const code = state.historyCode;
        const days = Number($("history-range").value);
        const end = new Date();
        const start = new Date();
        start.setDate(start.getDate() - days);
        const iso = date => date.toISOString().slice(0, 10);

        $("chart-empty").textContent = "Загружаем историю…";
        $("chart-empty").style.display = "grid";

        try {
            const rows = await json(
                API + "/rates?base=" + encodeURIComponent(base) +
                "&quotes=" + encodeURIComponent(code) +
                "&from=" + iso(start) +
                "&to=" + iso(end)
            );

            if (requestId !== historyRequestId || base !== state.base) {
                return;
            }

            state.history = rows.map(row => ({
                date: row.date,
                value: Number(row.rate)
            }))
                .filter(row => Number.isFinite(row.value))
                .sort((a, b) => a.date.localeCompare(b.date));

            drawHistory();
        } catch (error) {
            if (requestId === historyRequestId && base === state.base) {
                $("chart-empty").textContent = "История временно недоступна";
            }
        }
    }
    function drawHistory() {
        const p=state.history, canvas=$("history-chart"), ctx=canvas.getContext("2d"), box=canvas.getBoundingClientRect(), dpr=Math.max(1, devicePixelRatio||1);canvas.width=Math.max(1, Math.round(box.width*dpr));canvas.height=Math.max(1, Math.round(box.height*dpr));ctx.scale(dpr, dpr);const w=box.width, h=box.height;if(!p.length) {
            $("chart-empty").style.display="grid";return
        }
        $("chart-empty").style.display="none";const vals=p.map(x=>x.value), min=Math.min(...vals), max=Math.max(...vals), span=max-min||Math.max(max*.01, .0001), pad= {
            l:43, r:12, t:13, b:25
        }, cw=w-pad.l-pad.r, ch=h-pad.t-pad.b, css=getComputedStyle(document.documentElement), muted=css.getPropertyValue("--muted").trim(), line=css.getPropertyValue("--line").trim(), accent=css.getPropertyValue("--accent").trim();ctx.font="9px Segoe UI";ctx.fillStyle=muted;ctx.strokeStyle=line;for(let i=0;i<4;i++) {
            const y=pad.t+ch*i/3;ctx.beginPath();ctx.moveTo(pad.l, y);ctx.lineTo(w-pad.r, y);ctx.stroke();ctx.fillText(fmt(max-span*i/3, 4), 2, y+3)
        }
        ctx.beginPath();p.forEach((v, i)=> {
            const x=pad.l+cw*i/Math.max(1, p.length-1), y=pad.t+ch-(v.value-min)/span*ch;i?ctx.lineTo(x, y):ctx.moveTo(x, y)
        });ctx.lineTo(w-pad.r, pad.t+ch);ctx.lineTo(pad.l, pad.t+ch);ctx.closePath();ctx.globalAlpha=.13;ctx.fillStyle=accent;ctx.fill();ctx.globalAlpha=1;ctx.beginPath();p.forEach((v, i)=> {
            const x=pad.l+cw*i/Math.max(1, p.length-1), y=pad.t+ch-(v.value-min)/span*ch;i?ctx.lineTo(x, y):ctx.moveTo(x, y)
        });ctx.strokeStyle=accent;ctx.lineWidth=2;ctx.stroke();ctx.fillStyle=muted;ctx.fillText(p[0].date, pad.l, h-5);ctx.textAlign="right";ctx.fillText(p[p.length-1].date, w-pad.r, h-5);ctx.textAlign="left";const a=p[0].value, b=p[p.length-1].value, d=(b/a-1)*100;$("history-current").textContent=fmt(b, 6)+" "+state.historyCode;$("history-change").textContent=(d>=0?"+":"")+fmt(d, 2)+"%";$("history-change").style.color=d>=0?"var(--good)":"var(--bad)";$("history-range-values").textContent=fmt(max, 5)+" / "+fmt(min, 5)
    }
    function init() {
        parent.postMessage( {
            type:"finmaster-currency-ready"
        }, "*");parent.postMessage( {
            type:"finmaster-currency-request"
        }, "*");$("refresh").addEventListener("click", loadRates);document.querySelectorAll(".tab").forEach(b=>b.addEventListener("click", ()=>openTab(b.dataset.tab)));document.querySelectorAll("[data-open-tab]").forEach(b=>b.addEventListener("click", ()=>openTab(b.dataset.openTab)));document.querySelectorAll("[data-filter]").forEach(b=>b.addEventListener("click", ()=> {
            state.filter=b.dataset.filter;document.querySelectorAll("[data-filter]").forEach(x=>x.classList.toggle("active", x===b));renderCatalog()
        }));$("currency-search").addEventListener("input", e=> {
            state.search=e.target.value;renderCatalog()
        });$("sort-currencies").addEventListener("change", renderCatalog);$("amount").addEventListener("input", renderConverter);$("converted").addEventListener("input", ()=> {
            const value=$("converted").value, target=Number(value), r=pairRate(state.from, state.to);if(value==="") {
                $("amount").value="";return
            }
            if(Number.isFinite(target)&&r) {
                $("amount").value=String(target/r);$("conversion-rate").textContent="1 "+state.from+" = "+fmt(r, 7)+" "+state.to
            }
        });$("swap").addEventListener("click", ()=> {
            [state.from, state.to]=[state.to, state.from];renderCurrencySelect("from-currency");renderCurrencySelect("to-currency");renderConverter()
        });document.querySelectorAll("[data-amount]").forEach(b=>b.addEventListener("click", ()=> {
            $("amount").value=b.dataset.amount;renderConverter()
        }));$("copy-conversion").addEventListener("click", async()=> {
            try {
                await navigator.clipboard.writeText($("converted").value+" "+state.to);toast("Результат скопирован")
            }
            catch(e) {
                toast("Буфер обмена недоступен")
            }
        });$("history-range").addEventListener("change", loadHistory);document.addEventListener("pointerdown", e=> {
            if(!e.target.closest(".fx-select"))document.querySelectorAll(".fx-select-menu").forEach(m=> {
                m.hidden=true;m.parentElement?.querySelector(".fx-select-trigger")?.setAttribute("aria-expanded", "false")
            })
        });window.addEventListener("resize", ()=> {
            if($("view-history").classList.contains("active"))drawHistory()
        });setInterval(loadRates, 15*60*1000);loadCurrencies().then(()=> {
            renderAll();loadRates()
        }).catch(e=> {
            status("error", "Нет каталога");$("catalog-count").textContent="Не удалось загрузить каталог";toast(e.message)
        })
    }
    init();
})();
